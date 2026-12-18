import { DatabaseSync } from 'node:sqlite';
import { readFileSync,readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe,expect,it } from 'vitest';
import { app } from '../worker/index';
import { deriveKeys,newPhrase } from '../src/crypto/keys';
import { bytesToHex } from '@noble/hashes/utils.js';
import * as ed from '@noble/ed25519';
import { canonical,hashBody } from '../worker/auth';

async function fixture(){
 const sql=new DatabaseSync(':memory:');
 for(const name of readdirSync(new URL('../migrations/',import.meta.url)).filter(n=>n.endsWith('.sql')).sort())sql.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 function prepare(statement:string,args:any[]=[]):any{
  return {bind:(...v:any[])=>prepare(statement,v),first:async()=>sql.prepare(statement).get(...args)??null,all:async()=>({results:sql.prepare(statement).all(...args)}),run:async()=>({meta:{changes:Number(sql.prepare(statement).run(...args).changes)}}),exec:()=>/^SELECT/i.test(statement)?{results:sql.prepare(statement).all(...args)}:{results:[],meta:{changes:Number(sql.prepare(statement).run(...args).changes)}}};
 }
 const now=Date.now(), email=crypto.randomUUID()+'@example.test', owner='project.mtfbwu@gmail.com';
 const objects=new Set<string>();let fail=false;
 const env:any={DB:{prepare,batch:async(stmts:any[])=>{sql.exec('BEGIN');try{const r=stmts.map(s=>s.exec());sql.exec('COMMIT');return r;}catch(e){sql.exec('ROLLBACK');throw e;}}},ACCOUNT_SECRET:Buffer.alloc(32,2).toString('base64'),OWNER_EMAILS:owner,ACCESS_DEV:'1',ACCESS_OPEN:'1',MEDIA:{list:async({prefix}:{prefix:string})=>({objects:[...objects].filter(k=>k.startsWith(prefix)).map(key=>({key})),truncated:false}),delete:async(keys:string|string[])=>{if(fail)throw Error('fixture R2 down');for(const key of Array.isArray(keys)?keys:[keys])objects.delete(key);}}};
 function session(e:string,c:string,age=0){const t=c.repeat(43);sql.prepare('INSERT INTO sessions(id_hash,email,created_at,last_seen,expires_at) VALUES(?,?,?,?,?)').run(createHash('sha256').update('seouk26/session|'+t).digest('hex'),e,now-age,now,now+86400000);return 'sk_session='+t;}
 sql.prepare("INSERT INTO members(email,status,via,at) VALUES(?,'approved','seed',?)").run(email,now);
 const cookie=session(email,'a'),stale=session(email,'b',3600000),ownerCookie=session(owner,'c');
 const phrase=newPhrase(12),keys=await deriveKeys(phrase),other=await deriveKeys(newPhrase(12));
 const linked=await app.request('/api/account',{method:'PUT',headers:{cookie,'x-seouk26':'1','content-type':'application/json'},body:JSON.stringify({phrase})},env);expect(linked.status).toBe(200);
 const pub=keys.pubkeyHex,share='share123456789012';
 for(const [id,k] of [['note00001',pub],['note00002',other.pubkeyHex]])sql.prepare("INSERT INTO notes(id,user_pubkey,ciphertext,nonce,updated_at,server_seq) VALUES(?,?,'YQ==','fixture',1,1)").run(id,k);
 sql.prepare("INSERT INTO blobs(id,user_pubkey,size,created_at) VALUES('blob00001',?,4,1)").run(pub);
 sql.prepare("INSERT INTO shares(id,user_pubkey,kind,ciphertext,nonce,media_count,created_at) VALUES(?,?,'note','YQ==','fixture',1,1)").run(share,pub);
 for(const k of [pub+'/blob00001',pub+'/orphan0001',other.pubkeyHex+'/keep00001','shares/'+share+'/m0'])objects.add(k);
 const signed=async(method:string,path:string,k=keys,c=cookie)=>{
  const ts=String(Date.now()),sig=bytesToHex(await ed.signAsync(canonical(method,path,ts,hashBody(new Uint8Array())),k.signKey));
  return app.request(path,{method,headers:{cookie:c,'x-sk-pub':k.pubkeyHex,'x-sk-ts':ts,'x-sk-sig':sig}},env);
 };
 return {sql,env,email,pub,keys,other,objects,signed,cookie,stale,ownerCookie,setFail:(x:boolean)=>{fail=x;}};
}
describe('full account deletion',()=>{
 it('rejects unsigned deletion, stale OTP, another vault, and the owner account',async()=>{
  const f=await fixture();
  expect((await app.request('/api/account',{method:'DELETE',headers:{cookie:f.cookie}},f.env)).status).toBe(401);
  expect((await f.signed('DELETE','/api/account',f.keys,f.stale)).status).toBe(403);
  expect((await f.signed('DELETE','/api/account',f.other)).status).toBe(403);
  expect((await f.signed('DELETE','/api/account',f.keys,f.ownerCookie)).status).toBe(403);
  expect(f.sql.prepare('SELECT count(*) n FROM notes').get()).toEqual({n:2});
 });
 it('deletes only the linked journal and account metadata, revokes old vault and retains unrelated journal',async()=>{
  const f=await fixture();
  expect((await f.signed('DELETE','/api/account')).status).toBe(200);
  expect(f.sql.prepare('SELECT count(*) n FROM accounts').get()).toEqual({n:0});
  expect(f.sql.prepare('SELECT count(*) n FROM members WHERE email=?').get(f.email)).toEqual({n:0});
  expect(f.sql.prepare('SELECT count(*) n FROM sessions WHERE email=?').get(f.email)).toEqual({n:0});
  expect(f.sql.prepare('SELECT user_pubkey FROM notes').all()).toEqual([{user_pubkey:f.other.pubkeyHex}]);
  expect([...f.objects]).toEqual([f.other.pubkeyHex+'/keep00001']);
  expect(f.sql.prepare('SELECT status,account_id FROM deleted_vaults WHERE pubkey=?').get(f.pub)).toEqual({status:'deleted',account_id:null});
  expect(()=>f.sql.prepare("INSERT INTO notes(id,user_pubkey,ciphertext,nonce,updated_at,server_seq) VALUES('newnote001',?,'YQ==','fixture',1,1)").run(f.pub)).toThrow('vault deleted');
 });
 it('blocks writes during partial R2 failure and retries safely',async()=>{
  const f=await fixture();f.setFail(true);
  expect((await f.signed('DELETE','/api/account')).status).toBe(503);
  expect(f.sql.prepare('SELECT status FROM deleted_vaults').get()).toEqual({status:'deleting'});
  expect((await f.signed('GET','/api/notes?since=0')).status).toBe(410);
  expect(f.sql.prepare('SELECT count(*) n FROM accounts').get()).toEqual({n:1});
  f.setFail(false);expect((await f.signed('DELETE','/api/account')).status).toBe(200);
  expect(f.sql.prepare('SELECT status FROM deleted_vaults').get()).toEqual({status:'deleted'});
 });
});
