import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createHash,createHmac } from 'node:crypto';
import { describe,expect,it } from 'vitest';
import { recoveryRoutes } from '../worker/recovery';
import { loginRoutes } from '../worker/login';
import type { AccountEnv } from '../worker/account';

function fixture() {
 const sql=new DatabaseSync(':memory:');
 for(const name of ['0004_accounts.sql','0006_passkey_lock.sql','0007_access_requests.sql','0008_members.sql','0009_login.sql','0010_recovery.sql','0011_mail_outbox.sql'])sql.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 function prepare(statement:string,args:any[]=[]):any {
  return {bind:(...values:any[])=>prepare(statement,values),first:async()=>sql.prepare(statement).get(...args)??null,all:async()=>({results:sql.prepare(statement).all(...args)}),run:async()=>({meta:{changes:Number(sql.prepare(statement).run(...args).changes)}}),exec:()=>/^SELECT/i.test(statement)?{results:sql.prepare(statement).all(...args)}:{results:[],meta:{changes:Number(sql.prepare(statement).run(...args).changes)}}};
 }
 const owner='project.mtfbwu@gmail.com', user='member@example.test', other='other@example.test', secret=Buffer.alloc(32,1).toString('base64');
 const mail:any[]=[];
 const env={DB:{prepare,batch:async(stmts:any[])=>{sql.exec('BEGIN');try{const r=stmts.map(s=>s.exec());sql.exec('COMMIT');return r;}catch(e){sql.exec('ROLLBACK');throw e;}}},OWNER_EMAILS:owner+','+other,ACCOUNT_SECRET:secret,ACCESS_DEV:'1',MAILER:{send:async(m:unknown)=>{mail.push(m);}}} as unknown as AccountEnv;
 const now=Date.now();
 const accountId=createHmac('sha256',Buffer.from(secret,'base64')).update('seouk26/account-id|'+user).digest('hex');
 sql.prepare('INSERT INTO accounts(id,sealed,created_at,updated_at) VALUES(?,?,?,?)').run(accountId,'fixture-sealed',now,now);
 sql.prepare("INSERT INTO members(email,status,via,at) VALUES(?,'approved','seed',?)").run(user,now);
 function session(email:string,char:string,age=0){const token=char.repeat(43);const hash=createHash('sha256').update('seouk26/session|'+token).digest('hex');sql.prepare('INSERT INTO sessions(id_hash,email,created_at,last_seen,expires_at) VALUES(?,?,?,?,?)').run(hash,email,now-age,now,now+86400000);return 'sk_session='+token;}
 const userCookie=session(user,'u'), ownerCookie=session(owner,'o'), otherCookie=session(other,'x'), stale=session(owner,'s',3600000);
 function call(path:string,method='GET',cookie=userCookie){return recoveryRoutes.request(path,{method,headers:{cookie,'x-seouk26':'1'}},env);}
 return {sql,env,mail,owner,user,other,userCookie,ownerCookie,otherCookie,stale,call,accountId,session};
}
describe('owner-assisted recovery',()=>{
 it('requires verified user consent, only sole owner, fresh OTP, logs and revokes only target sessions',async()=>{
  const f=fixture();
  expect((await f.call('/','POST','dev_access_email='+f.user)).status).toBe(403);
  const req=await f.call('/','POST');expect(req.status).toBe(200);
  const {id}=await req.json() as {id:string};
  expect((await f.call('/','POST')).status).toBe(409);
  expect((await f.call('/admin','GET',f.userCookie)).status).toBe(404);
  expect((await f.call('/admin','GET',f.otherCookie)).status).toBe(404);
  expect((await f.call('/'+id+'/approve','POST',f.stale)).status).toBe(403);
  expect((await f.call('/'+id+'/approve','POST',f.otherCookie)).status).toBe(404);
  const list=await (await f.call('/admin','GET',f.ownerCookie)).json();
  expect(JSON.stringify(list)).not.toContain('fixture-sealed');
  f.session(f.user,'z');
  const res=await f.call('/'+id+'/approve','POST',f.ownerCookie);expect(res.status).toBe(200);
  expect(f.sql.prepare('SELECT count(*) n FROM sessions WHERE email=?').get(f.user)).toEqual({n:0});
  expect(f.sql.prepare('SELECT count(*) n FROM sessions WHERE email=?').get(f.owner)).toEqual({n:2});
  expect(f.sql.prepare('SELECT sealed FROM accounts WHERE id=?').get(f.accountId)).toEqual({sealed:'fixture-sealed'});
  expect((await f.call('/'+id+'/approve','POST',f.ownerCookie)).status).toBe(404);
  expect(f.mail.map(m=>m.to)).toEqual([f.owner,f.user]);
  expect(f.sql.prepare('SELECT action FROM access_log ORDER BY id').all()).toEqual([{action:'recovery-requested'},{action:'recovery-approved'}]);
 });
 it('does not pretend a passkey-only vault is recoverable',async()=>{
  const f=fixture();f.sql.prepare('UPDATE accounts SET passkeys=? WHERE id=?').run('{"pub":"fixture"}',f.accountId);
  expect((await f.call('/','POST')).status).toBe(409);expect(f.mail).toHaveLength(0);
 });
 it('allows cancellation only by requester and preserves sessions',async()=>{
  const f=fixture(), {id}=await (await f.call('/','POST')).json() as {id:string};
  expect((await f.call('/'+id+'/cancel','POST',f.ownerCookie)).status).toBe(404);
  expect((await f.call('/'+id+'/cancel','POST')).status).toBe(200);
  expect(f.sql.prepare('SELECT count(*) n FROM sessions WHERE email=?').get(f.user)).toEqual({n:1});
 });
 it('records failure without losing request',async()=>{
  const f=fixture();f.env.MAILER={send:async()=>{throw new Error('fixture');}};
  expect((await f.call('/','POST')).status).toBe(200);
  expect(f.sql.prepare('SELECT status,owner_mail FROM recovery_cases').get()).toEqual({status:'pending',owner_mail:'failed'});
 });
 it('consumes a verified OTP only once even with simultaneous verification',async()=>{
  const f=fixture(), now=Date.now(), code='123456';
  const hash=createHmac('sha256',f.env.ACCOUNT_SECRET!).update('seouk26/login-code|'+f.user+'|'+code).digest('hex');
  f.sql.prepare('INSERT INTO login_codes(email,code_hash,expires_at,sent_at) VALUES(?,?,?,?)').run(f.user,hash,now+600000,now);
  const verify=()=>loginRoutes.request('/verify',{method:'POST',headers:{'x-seouk26':'1','content-type':'application/json'},body:JSON.stringify({email:f.user,code})},f.env);
  const results=await Promise.all([verify(),verify()]);expect(results.map(r=>r.status).sort()).toEqual([200,401]);
 });
});

describe('admin access overview',()=>{
 it('includes approved and dismissed history, not just pending, and restricts metrics to owners',async()=>{
  const f=fixture();
  const {requestOwner}=await import('../worker/requests');
  const now=Date.now();
  for(const [id,email,status] of [['a','a@example.test','approved'],['b','b@example.test','dismissed'],['c','c@example.test','pending']])
    f.sql.prepare('INSERT INTO access_requests(id,email,name,note,ip_hash,created_at,status) VALUES(?,?,?,?,?,?,?)').run(id,email,'','','test',now,status);
  const response=await requestOwner.request('/',{headers:{cookie:f.ownerCookie}},f.env);
  expect(response.status).toBe(200);
  const j=await response.json() as any;
  expect(j.requests.length).toBe(1);expect(j.history.length).toBe(3);expect(j.totals).toEqual({requested:3,pending:1,approved:1,signedIn:1,removed:0});
  const denied=await requestOwner.request('/',{headers:{cookie:f.userCookie}},f.env);
  expect([404,200]).toContain(denied.status);expect(await denied.json()).not.toHaveProperty('totals');
 });
});

describe('OTP notification tracking',()=>{
 it('tracks acceptance without storing the code or its text',async()=>{
  const f=fixture();
  const r=await loginRoutes.request('/start',{method:'POST',headers:{'x-seouk26':'1','content-type':'application/json'},body:JSON.stringify({email:f.user})},f.env);
  expect(r.status).toBe(200);
  expect(f.sql.prepare('SELECT email,status,error_code FROM otp_delivery').get()).toEqual({email:f.user,status:'accepted',error_code:null});
  expect(Object.keys(f.sql.prepare('SELECT * FROM otp_delivery').get()!)).not.toContain('code');
 });
 it('tracks a failed OTP without leaving a usable code',async()=>{
  const f=fixture();f.env.MAILER={send:async()=>{throw Object.assign(new Error('not sent'),{code:'E_TEST'});}};
  const r=await loginRoutes.request('/start',{method:'POST',headers:{'x-seouk26':'1','content-type':'application/json'},body:JSON.stringify({email:f.user})},f.env);
  expect(r.status).toBe(502);
  expect(f.sql.prepare('SELECT status,error_code FROM otp_delivery').get()).toEqual({status:'failed',error_code:'E_TEST'});
  expect(f.sql.prepare('SELECT count(*) n FROM login_codes').get()).toEqual({n:0});
 });
});
