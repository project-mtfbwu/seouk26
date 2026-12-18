import { Hono } from 'hono';
import { accessEmail, recoveryAvailable, type AccountEnv } from './account';
import { freshSessionEmail } from './login';
import { ownersOf } from './members';

const RECOVERY_OWNER = 'project.mtfbwu@gmail.com';
const DAY = 86400_000;
const columns = 'id,email,status,created_at,expires_at,decided_at,decided_by,owner_mail,user_mail';
const isRecoveryOwner = (env: AccountEnv, email: string) => email === RECOVERY_OWNER && ownersOf(env).includes(email);
async function isMember(env: AccountEnv, email: string) {
  return ownersOf(env).includes(email) || !!await env.DB.prepare("SELECT 1 FROM members WHERE email=?1 AND status='approved'").bind(email).first();
}
async function supportMail(env: AccountEnv, to: string, subject: string, text: string) {
  if (!env.MAILER) return 'off';
  try {
    await env.MAILER.send({ to, from: { email: env.NOTIFY_FROM || 'hey@seouk26.com', name: 'seouk26' }, subject, text });
    return 'accepted';
  } catch { return 'failed'; }
}
export const recoveryRoutes = new Hono<{ Bindings: AccountEnv }>();
recoveryRoutes.use('*', async (c,next) => {
  c.header('cache-control','no-store');
  if (c.req.method !== 'GET' && c.req.header('x-seouk26') !== '1') return c.json({error:'bad request'},400);
  await next();
});
recoveryRoutes.get('/', async c => {
  const email = await accessEmail(c.req.raw,c.env);
  if (!email || !await isMember(c.env,email)) return c.json({error:'not signed in'},401);
  const r = await c.env.DB.prepare(`SELECT ${columns} FROM recovery_cases WHERE email=?1 ORDER BY created_at DESC LIMIT 10`).bind(email).all();
  return c.json({ cases:r.results, available:await recoveryAvailable(c.env,email), fresh:await freshSessionEmail(c.req.raw,c.env) === email });
});
recoveryRoutes.post('/',async c => {
  const email = await freshSessionEmail(c.req.raw,c.env);
  if (!email || !await isMember(c.env,email)) return c.json({error:'Sign in again with your e-mail code to request recovery.'},403);
  if (!await recoveryAvailable(c.env,email)) return c.json({error:'No email recovery copy is available. You need your own recovery phrase.'},409);
  if (!isRecoveryOwner(c.env,RECOVERY_OWNER)) return c.json({error:'Recovery support is not configured.'},503);
  const id=crypto.randomUUID(), now=Date.now();
  const [insert] = await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO recovery_cases(id,email,status,created_at,expires_at) SELECT ?1,?2,'pending',?3,?4 WHERE NOT EXISTS(SELECT 1 FROM recovery_cases WHERE email=?2 AND created_at>?5)").bind(id,email,now,now+DAY,now-DAY),
    c.env.DB.prepare("INSERT INTO access_log(email,action,by_email,at) SELECT ?1,'recovery-requested',?1,?2 WHERE changes()=1").bind(email,now),
  ]);
  if (insert.meta.changes!==1) return c.json({error:'A recovery request already exists within the last 24 hours.'},409);
  const status=await supportMail(c.env,RECOVERY_OWNER,'seouk26 recovery request',`${email} requested a session reset after verifying their email. Review at https://seouk26.com/#/admin. No recovery phrase is included.`);
  await c.env.DB.prepare('UPDATE recovery_cases SET owner_mail=?2 WHERE id=?1').bind(id,status).run();
  return c.json({ok:true,id,notification:status});
});
recoveryRoutes.get('/admin',async c => {
  const email=await accessEmail(c.req.raw,c.env);
  if (!email || !isRecoveryOwner(c.env,email)) return c.json({error:'not found'},404);
  const r=await c.env.DB.prepare(`SELECT ${columns} FROM recovery_cases ORDER BY created_at DESC LIMIT 100`).all();
  return c.json({cases:r.results,fresh:await freshSessionEmail(c.req.raw,c.env)===email});
});
recoveryRoutes.post('/:id/:action',async c => {
  const actor=await freshSessionEmail(c.req.raw,c.env);
  if (!actor) return c.json({error:'Sign in again with your e-mail code before taking action.'},403);
  const {id,action}=c.req.param();
  if (!['approve','dismiss','cancel'].includes(action)) return c.json({error:'bad action'},400);
  const row=await c.env.DB.prepare("SELECT email FROM recovery_cases WHERE id=?1 AND status='pending' AND expires_at>?2").bind(id,Date.now()).first<{email:string}>();
  if (!row || (action==='cancel' ? actor!==row.email : !isRecoveryOwner(c.env,actor))) return c.json({error:'not found'},404);
  if (action==='approve' && (!await isMember(c.env,row.email) || !await recoveryAvailable(c.env,row.email))) return c.json({error:'Recovery copy unavailable or membership ended.'},409);
  const now=Date.now(), nonce=crypto.randomUUID();
  const status=action==='approve'?'approved':action==='dismiss'?'dismissed':'cancelled';
  const statements=[
    c.env.DB.prepare("UPDATE recovery_cases SET status=?2,decided_at=?3,decided_by=?4,decision_nonce=?5,user_mail='pending' WHERE id=?1 AND status='pending' AND expires_at>?3").bind(id,status,now,actor,nonce),
    c.env.DB.prepare("INSERT INTO access_log(email,action,by_email,at) SELECT email,?2,?3,?4 FROM recovery_cases WHERE id=?1 AND decision_nonce=?5").bind(id,'recovery-'+status,actor,now,nonce),
  ];
  if(action==='approve') {
    statements.push(c.env.DB.prepare('DELETE FROM sessions WHERE email=?1 AND EXISTS(SELECT 1 FROM recovery_cases WHERE id=?2 AND decision_nonce=?3)').bind(row.email,id,nonce));
    statements.push(c.env.DB.prepare('DELETE FROM login_codes WHERE email=?1 AND EXISTS(SELECT 1 FROM recovery_cases WHERE id=?2 AND decision_nonce=?3)').bind(row.email,id,nonce));
  }
  const [decision]=await c.env.DB.batch(statements);
  if(decision.meta.changes!==1) return c.json({error:'Case already decided or expired.'},409);
  const mail=await supportMail(c.env,row.email,'seouk26 recovery update',`Your recovery request was ${status}. ${action==='approve'?'Your seouk26 login sessions were ended. Sign in again at https://seouk26.com/login to reopen your journal.':'No change was made to your journal or sessions.'} If you did not request this, contact project.mtfbwu@gmail.com.`);
  await c.env.DB.prepare('UPDATE recovery_cases SET user_mail=?2 WHERE id=?1 AND decision_nonce=?3').bind(id,mail,nonce).run();
  return c.json({ok:true,notification:mail});
});
