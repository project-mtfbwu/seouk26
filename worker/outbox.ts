import type { MailEnv } from './notify';
export type OutboxEnv = MailEnv & {DB:D1Database};
type Kind='request'|'joined'|'approved';
type Job={id:string;kind:Kind;email:string;created_at:number;attempts:number};
const MAX_ATTEMPTS=5, LEASE=5*60e3;
export function queueMail(env:OutboxEnv,id:string,kind:Kind,email:string,now:number,condition='1=1'){
  // condition is only an internal constant SQL predicate, never a request value.
  return env.DB.prepare(`INSERT OR IGNORE INTO mail_outbox(id,kind,email,created_at,next_at,updated_at) SELECT ?1,?2,?3,?4,?4,?4 WHERE ${condition}`).bind(id,kind,email,now);
}
export async function deliverMail(env:OutboxEnv,id:string){
  const now=Date.now(),lease=crypto.randomUUID();
  const job=await env.DB.prepare("SELECT id,kind,email,created_at,attempts FROM mail_outbox WHERE id=?1 AND status IN ('queued','retry','sending') AND next_at<=?2").bind(id,now).first<Job>();
  if(!job)return;
  const claim=await env.DB.prepare("UPDATE mail_outbox SET status='sending',lease=?2,next_at=?3,updated_at=?4,attempts=attempts+1 WHERE id=?1 AND status IN ('queued','retry','sending') AND next_at<=?4 AND attempts=?5").bind(id,lease,now+LEASE,now,job.attempts).run();
  if(claim.meta.changes!==1)return;
  let error:string|null=null, recipients:string[]=[];
  try{
    recipients=job.kind==='approved'?[job.email]:(env.NOTIFY_TO||env.OWNER_EMAILS||'').split(',').map(x=>x.trim()).filter(Boolean);
    if(!env.MAILER)throw Object.assign(new Error('not configured'),{code:'MAILER_OFF'});
    if(!recipients.length)throw Object.assign(new Error('no recipients'),{code:'NO_RECIPIENT'});
    const subject=job.kind==='approved'?'Your seouk26 access is approved':job.kind==='joined'?'Joined: '+job.email:'Access request: '+job.email;
    const request=job.kind==='request'?await env.DB.prepare('SELECT name,note FROM access_requests WHERE id=?1').bind(job.id.slice('request:'.length)).first<{name:string;note:string}>():null;
    const text=job.kind==='approved'?'You can now sign in to seouk26 with your email code at https://seouk26.com/login.':`${job.email} ${job.kind==='joined'?'joined':'requested access to'} seouk26. ${request?.name?'Name: '+request.name+'\n':''}${request?.note?'Note: '+request.note+'\n':''}Review at https://seouk26.com/#/admin.`;
    for(const to of recipients)await env.MAILER.send({to,from:{email:env.NOTIFY_FROM||'hey@seouk26.com',name:'seouk26'},subject,text});
  }catch(e){error=String((e as {code?:unknown}).code||'SEND_FAILED').replace(/[^A-Z0-9_]/gi,'').slice(0,60)||'SEND_FAILED';}
  const attempts=job.attempts+1, status=error?(attempts>=MAX_ATTEMPTS?'failed':'retry'):'accepted';
  await env.DB.prepare('UPDATE mail_outbox SET status=?3,recipient=?4,error_code=?5,updated_at=?6,next_at=?7,lease=NULL WHERE id=?1 AND lease=?2')
    .bind(id,lease,status,recipients.join(', '),error,Date.now(),error?Date.now()+Math.min(60,2**attempts)*60e3:0).run();
}
export async function drainMail(env:OutboxEnv){
  const now=Date.now();
  // A worker can die after claiming a job. Stop after the last expired lease, rather than loop indefinitely.
  await env.DB.prepare("UPDATE mail_outbox SET status='failed',error_code='LEASE_EXPIRED',lease=NULL,updated_at=?1 WHERE status='sending' AND attempts>=?2 AND next_at<=?1").bind(now,MAX_ATTEMPTS).run();
  const result=await env.DB.prepare("SELECT id FROM mail_outbox WHERE status IN ('queued','retry','sending') AND next_at<=?1 AND attempts<?2 ORDER BY next_at ASC LIMIT 20").bind(now,MAX_ATTEMPTS).all<{id:string}>();
  for(const job of result.results)await deliverMail(env,job.id);
}
