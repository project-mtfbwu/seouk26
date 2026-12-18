import { describe,expect,it } from 'vitest';
import { deriveKeys,newPhrase } from '../src/crypto/keys';
import { seal } from '../src/crypto/seal';
import { encryptMedia } from '../src/crypto/media';
import { encodeArchive,decodeArchive } from '../src/lib/archive';

async function fixture(){
 const keys=await deriveKeys(newPhrase(12)),id='note00001',blobId='media0001';
 const row={id,...seal(keys.notesKey,id,{id,title:'private title',body:'private body',attachments:[{blobId}]}),updated_at:1,deleted:0};
 const data=encryptMedia(keys.mediaKey,blobId,new Uint8Array([1,2,3,4]));
 return {keys,row,blobId,data};
}
describe('encrypted backup',()=>{
 it('round trips notes and recordings without plaintext or recovery key',async()=>{
  const f=await fixture(),file=await encodeArchive(f.keys,[f.row],[],new Map([[f.blobId,f.data]]));
  expect(await file.text()).not.toContain('private body');expect(await file.text()).not.toContain('private title');
  const restored=await decodeArchive(file,f.keys);
  expect(restored.rows).toEqual([f.row]);expect(restored.media.get(f.blobId)).toEqual(f.data);
 });
 it('rejects a different journal key',async()=>{
  const f=await fixture(),file=await encodeArchive(f.keys,[f.row],[],new Map([[f.blobId,f.data]]));
  await expect(decodeArchive(file,await deriveKeys(newPhrase(12)))).rejects.toThrow('different journal');
 });
 it('rejects tampering and incomplete backups before restore',async()=>{
  const f=await fixture(),file=await encodeArchive(f.keys,[f.row],[],new Map([[f.blobId,f.data]]));
  const bytes=new Uint8Array(await file.arrayBuffer());bytes[bytes.length-1]^=1;
  await expect(decodeArchive(new Blob([bytes]),f.keys)).rejects.toThrow('integrity');
  await expect(decodeArchive(file.slice(0,file.size-1),f.keys)).rejects.toThrow();
  await expect(encodeArchive(f.keys,[f.row],[],new Map())).rejects.toThrow('missing');
 });
});
