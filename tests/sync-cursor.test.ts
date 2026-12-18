import { DatabaseSync } from 'node:sqlite';
import { readFileSync,readdirSync } from 'node:fs';
import { describe,expect,it } from 'vitest';
import { app } from '../worker/index';
import { deriveKeys,newPhrase } from '../src/crypto/keys';
import { bytesToHex,utf8ToBytes } from '@noble/hashes/utils.js';
import * as ed from '@noble/ed25519';
import { canonical,hashBody } from '../worker/auth';

async function fixture(){
 const sql=new DatabaseSync(':memory:');
 for(const name of readdirSync(new URL('../migrations/',import.meta.url)).filter(n=>n.endsWith('.sql')).sort())sql.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 function prepare(statement:string,args:any[]=[]):any{
  return {bind:(...v:any[])=>prepare(statement,v),first:async()=>sql.prepare(statement).get(...args)??null,all:async()=>({results:sql.prepare(statement).all(...args)}),exec:()=>/^SELECT/i.test(statement)?{results:sql.prepare(statement).all(...args)}:{results:[],meta:{changes:Number(sql.prepare(statement).run(...args).changes)}}};
 }
 const env:any={ACCESS_DEV:'1',DB:{prepare,batch:async(stmts:any[])=>{sql.exec('BEGIN');try{const r=stmts.map(s=>s.exec());sql.exec('COMMIT');return r;}catch(e){sql.exec('ROLLBACK');throw e;}}}};
 const keys=await deriveKeys(newPhrase(12));
 async function call(path:string,body?:any){
  const method=body?'POST':'GET',ts=String(Date.now()),data=body?utf8ToBytes(JSON.stringify(body)):new Uint8Array();
  const sig=bytesToHex(await ed.signAsync(canonical(method,path,ts,hashBody(data)),keys.signKey));
  return app.request(path,{method,headers:{'x-sk-pub':keys.pubkeyHex,'x-sk-ts':ts,'x-sk-sig':sig},...(body?{body:data as BodyInit}:{})},env);
 }
 return {sql,keys,call};
}
describe('sync cursor',()=>{
 it('paginates over 1200 legacy rows with the same sequence without gaps',async()=>{
  const f=await fixture(),ins=f.sql.prepare("INSERT INTO notes(id,user_pubkey,ciphertext,nonce,updated_at,server_seq) VALUES(?,?,'YQ==','fixture',1,42)");
  for(let i=0;i<1200;i++)ins.run('note'+String(i).padStart(6,'0'),f.keys.pubkeyHex);
  const one=await (await f.call('/api/notes?since=0&after_id=')).json() as any;
  expect(one.notes.length).toBe(1000);expect(one.has_more).toBe(true);
  const two=await (await f.call('/api/notes?since='+one.next_cursor.seq+'&after_id='+one.next_cursor.id)).json() as any;
  expect(two.notes.length).toBe(200);expect(two.has_more).toBe(false);
  expect(new Set([...one.notes,...two.notes].map(r=>r.id)).size).toBe(1200);
 });
 it('allocates unique sequences and acknowledges only applied rows',async()=>{
  const f=await fixture();const row={id:'note00001',ciphertext:'YQ==',nonce:'A'.repeat(32),deleted:0,updated_at:2};
  const batch=await (await f.call('/api/notes',{notes:[row,{...row,id:'note00002'}]})).json() as any;
  expect(batch.accepted).toEqual(['note00001','note00002']);
  const next=await (await f.call('/api/notes',{notes:[{...row,updated_at:1},{...row,id:'note00003'}]})).json() as any;
  expect(next.accepted).toEqual(['note00003']);expect(next.server_seq).toBeGreaterThan(batch.server_seq);
  const seqs=f.sql.prepare('SELECT server_seq FROM notes').all().map(r=>r.server_seq);
  expect(new Set(seqs).size).toBe(3);
 });
});
