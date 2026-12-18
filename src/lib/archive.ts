import type { Keys } from '../crypto/keys';
import { seal,open } from '../crypto/seal';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex,utf8ToBytes } from '@noble/hashes/utils.js';
import type { Note,Row } from './types';
import { decryptMedia } from '../crypto/media';

export const BACKUP_MAX=256*1024*1024; // bounded memory on mobile; never silently truncate
const HEADER_MAX=32*1024*1024;
const ID=/^[A-Za-z0-9_-]{8,64}$/;
const digest=(data:Uint8Array)=>bytesToHex(sha256(data));
type Part={id:string;size:number;hash:string};
type Manifest={format:1;createdAt:number;rows:Row[];conflicts:Row[];media:Part[]};
export function attachmentIds(keys:Keys,rows:Row[]){
 const ids=new Set<string>();
 for(const row of rows){
  if(!ID.test(row.id)||!Number.isSafeInteger(row.updated_at)||row.updated_at<0||![0,1].includes(row.deleted))throw Error('Invalid journal row');
  const item=open<Note>(keys.notesKey,row.id,row.ciphertext,row.nonce);
  if(row.deleted)continue;
  if(item.id!==row.id)throw Error('Invalid encrypted journal row');
  for(const a of item.attachments??[]){if(!ID.test(a.blobId))throw Error('Invalid recording id');ids.add(a.blobId);}
 }
 return ids;
}
export async function encodeArchive(keys:Keys,rows:Row[],conflicts:Row[],media:Map<string,Uint8Array>){
 const required=attachmentIds(keys,[...rows,...conflicts]);
 const parts:Part[]=[];let size=0;
 for(const id of required){
  const bytes=media.get(id);if(!bytes)throw Error('A recording is missing. Backup was not created.');
  if((size+=bytes.byteLength)>BACKUP_MAX)throw Error('Backup exceeds the 256 MB device limit.');
  decryptMedia(keys.mediaKey,id,bytes); // reject corrupted source media
  parts.push({id,size:bytes.byteLength,hash:digest(bytes)});
 }
 const manifest:Manifest={format:1,createdAt:Date.now(),rows,conflicts,media:parts};
 const meta=utf8ToBytes(JSON.stringify({pubkey:keys.pubkeyHex,...seal(keys.notesKey,'backup-v1',manifest)}));
 if(meta.length>HEADER_MAX||meta.length+size+8>BACKUP_MAX)throw Error('Backup exceeds the 256 MB device limit.');
 const header=new Uint8Array(8);header.set(utf8ToBytes('SKB1'));new DataView(header.buffer).setUint32(4,meta.length);
 return new Blob([header as BlobPart,meta as BlobPart,...parts.map(p=>media.get(p.id)! as BlobPart)],{type:'application/octet-stream'});
}
export async function decodeArchive(file:Blob,keys:Keys){
 if(file.size<8||file.size>BACKUP_MAX)throw Error('Invalid backup or exceeds the 256 MB device limit.');
 const head=new Uint8Array(await file.slice(0,8).arrayBuffer());if(new TextDecoder().decode(head.slice(0,4))!=='SKB1')throw Error('Not a seouk26 backup.');
 const len=new DataView(head.buffer).getUint32(4);
 if(len<1||len>HEADER_MAX||8+len>file.size)throw Error('Invalid backup header.');
 const meta=JSON.parse(await file.slice(8,8+len).text());
 if(meta.pubkey!==keys.pubkeyHex)throw Error('This backup belongs to a different journal. Open it with its original recovery phrase.');
 const m=open<Manifest>(keys.notesKey,'backup-v1',meta.ciphertext,meta.nonce);
 if(m.format!==1||!Array.isArray(m.rows)||!Array.isArray(m.conflicts)||!Array.isArray(m.media))throw Error('Unsupported backup format.');
 if(new Set(m.rows.map(r=>r.id)).size!==m.rows.length)throw Error('Duplicate backup rows.');
 const needed=attachmentIds(keys,[...m.rows,...m.conflicts]);
 let pos=8+len;const media=new Map<string,Uint8Array>();
 for(const part of m.media){
  if(!needed.has(part.id)||media.has(part.id)||!Number.isSafeInteger(part.size)||part.size<1||pos+part.size>file.size)throw Error('Damaged backup recording.');
  const data=new Uint8Array(await file.slice(pos,pos+part.size).arrayBuffer());pos+=part.size;
  if(digest(data)!==part.hash)throw Error('Backup recording integrity check failed.');
  decryptMedia(keys.mediaKey,part.id,data);media.set(part.id,data);
 }
 if(pos!==file.size||media.size!==needed.size)throw Error('Backup is incomplete.');
 return {rows:m.rows,conflicts:m.conflicts,media,createdAt:m.createdAt};
}
