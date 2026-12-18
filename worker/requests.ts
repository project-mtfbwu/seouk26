/**
 * The public front page's "Request access" form, and the owner's list to approve or dismiss.
 * Approving adds the e-mail to the Cloudflare Access policy that lets testers sign in, using a
 * token that can only edit Access apps and policies.
 */
import { Hono } from 'hono';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { accessEmail, type AccountEnv } from './account';
import type { MailEnv } from './notify';
import { queueMail, deliverMail } from './outbox';
import { admit, autoLimit, autoUsed, log, ownersOf, removeMember, standing } from './members';

export type RequestsEnv = AccountEnv & MailEnv & {
  AUTO_APPROVE?: string;        // var: how many people are let in automatically (default 10)
  ACCESS_OPEN?: string;         // var: "1" once the Cloudflare sign-in lets anyone get a code
  OWNER_EMAILS?: string;        // secret: comma-separated e-mails that may approve
  ACCESS_ADMIN_TOKEN?: string;  // secret: Cloudflare API token, Access apps & policies edit only
  CF_ACCOUNT_ID?: string;       // secret
  FRIENDS_POLICY_ID?: string;   // secret: the reusable Access policy approved people are added to
};
const EMAIL = /^[^\s@<>()",;:]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;
const clean = (s: unknown, n: number) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n) : '');

/** Mounted at /api/request (public, no sign-in). */
export const requestPublic = new Hono<{ Bindings: RequestsEnv }>();
requestPublic.post('/', async (c) => {
  if (c.req.header('x-seouk26') !== '1') return c.json({ error: 'bad request' }, 400);
  const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  if (clean(b.website, 200)) return c.json({ ok: true }); // honeypot: bots fill every field
  const email = clean(b.email, 254).toLowerCase();
  if (!EMAIL.test(email)) return c.json({ error: 'Please enter a valid e-mail.' }, 400);
  // Existing members can log in directly. New applicants must be recorded even when eligible.
  const st = await standing(c.env, email);
  const anyoneCanLogIn = c.env.ACCESS_OPEN === '1' || c.env.ACCESS_DEV === '1';
  if (st !== 'none' && anyoneCanLogIn) return c.json({ ok: true, open: true });
  const removed = await c.env.DB.prepare("SELECT 1 AS r FROM members WHERE email = ?1 AND status = 'removed'").bind(email).first();
  const eligible = anyoneCanLogIn && !removed && (await autoUsed(c.env)) < autoLimit(c.env, c.req.raw);
  const name = clean(b.name, 80), note = clean(b.note, 500), now = Date.now();
  const secret = c.env.ACCOUNT_SECRET ?? 'dev';
  const ip = bytesToHex(hmac(sha256, utf8ToBytes(secret), utf8ToBytes(`seouk26/request-ip|${c.req.header('cf-connecting-ip') ?? 'local'}`))).slice(0, 32);
  const day = now - 86400_000;
  const [mine, open, dup] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM access_requests WHERE ip_hash = ?1 AND created_at > ?2').bind(ip, day),
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM access_requests WHERE status = 'pending'"),
    c.env.DB.prepare("SELECT id FROM access_requests WHERE email = ?1 AND status = 'pending'").bind(email),
  ]);
  if (dup.results.length) return c.json({ ok: true, open: eligible }); // retry without a second request or alert
  if (((mine.results[0] as { n: number }).n) >= 3) return c.json({ error: 'Too many requests today. Try again tomorrow.' }, 429);
  if (((open.results[0] as { n: number }).n) >= 500) return c.json({ error: 'Requests are closed for now. Try again later.' }, 503);
  const id=crypto.randomUUID(), mailId='request:'+id;
  const [insert]=await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO access_requests (id,email,name,note,ip_hash,created_at) SELECT ?1,?2,?3,?4,?5,?6 WHERE NOT EXISTS(SELECT 1 FROM access_requests WHERE email=?2 AND status='pending') AND (SELECT COUNT(*) FROM access_requests WHERE ip_hash=?5 AND created_at>?7)<3 AND (SELECT COUNT(*) FROM access_requests WHERE status='pending')<500").bind(id,email,name,note,ip,now,day),
    c.env.DB.prepare("INSERT INTO access_log(email,action,by_email,at) SELECT ?1,'requested',NULL,?2 WHERE changes()=1").bind(email,now),
    queueMail(c.env,mailId,'request',email,now,'changes()=1'),
  ]);
  if(insert.meta.changes!==1){
    const duplicate=await c.env.DB.prepare("SELECT 1 FROM access_requests WHERE email=?1 AND status='pending'").bind(email).first();
    return duplicate?c.json({ok:true,open:eligible}):c.json({error:'Request limit reached. Try again later.'},429);
  }
  const mail=deliverMail(c.env,mailId).catch(()=>{});
  try { c.executionCtx.waitUntil(mail); } catch { await mail; }
  return c.json({ ok: true, open: eligible });
});

/** Mounted at /api/requests: the owner only (by the signed-in e-mail). */
export const requestOwner = new Hono<{ Bindings: RequestsEnv }>();
requestOwner.use('*', async (c, next) => {
  const email = await accessEmail(c.req.raw, c.env);
  if (!email || !ownersOf(c.env).includes(email)) {
    if (c.req.method === 'GET' && c.req.path.replace(/\/$/, '') === '/api/requests') return c.json(null); // not the owner: nothing to show
    return c.json({ error: 'not found' }, 404);
  }
  c.set('owner' as never, email as never);
  if (c.req.method !== 'GET' && c.req.header('x-seouk26') !== '1') return c.json({ error: 'bad request' }, 400);
  await next();
  c.header('cache-control', 'no-store');
});
requestOwner.get('/', async (c) => {
  const [req, mem, lg, totals, history, mail] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT id, email, name, note, created_at FROM access_requests WHERE status = 'pending' ORDER BY created_at DESC LIMIT 200"),
    c.env.DB.prepare('SELECT email, status, via, by_email, at FROM members ORDER BY at DESC LIMIT 500'),
    c.env.DB.prepare('SELECT email, action, by_email, at FROM access_log ORDER BY at DESC, id DESC LIMIT 100'),
    c.env.DB.prepare("SELECT (SELECT COUNT(*) FROM access_requests) AS requested, (SELECT COUNT(*) FROM access_requests WHERE status='pending') AS pending, (SELECT COUNT(*) FROM members WHERE status='approved') AS approved, (SELECT COUNT(DISTINCT s.email) FROM sessions s JOIN members m ON m.email=s.email WHERE m.status='approved' AND s.expires_at > ?1) AS signedIn, (SELECT COUNT(*) FROM members WHERE status='removed') AS removed").bind(Date.now()),
    c.env.DB.prepare("SELECT id,email,name,status,created_at,decided_at FROM access_requests ORDER BY created_at DESC LIMIT 200"),
    c.env.DB.prepare("SELECT id,kind,email,recipient,status,attempts,updated_at,error_code,next_at,created_at FROM mail_outbox UNION ALL SELECT id,'otp' AS kind,email,email AS recipient,status,1 AS attempts,updated_at,error_code,0 AS next_at,created_at FROM otp_delivery ORDER BY created_at DESC LIMIT 100"),
  ]);
  return c.json({ requests: req.results, members: mem.results, log: lg.results, totals: totals.results[0], history: history.results, mail: mail.results, auto: { used: await autoUsed(c.env), limit: autoLimit(c.env, c.req.raw) }, canApprove: c.env.ACCESS_OPEN === '1' || c.env.ACCESS_DEV === '1' });
});
requestOwner.post('/member/:email/remove', async (c) => {
  const email = decodeURIComponent(c.req.param('email')).toLowerCase();
  if (ownersOf(c.env).includes(email)) return c.json({ error: "Owners can't be removed" }, 400);
  await removeMember(c.env, email, c.get('owner' as never) as string);
  return c.json({ ok: true });
});
requestOwner.post('/member/:email/restore', async (c) => {
  const email = decodeURIComponent(c.req.param('email')).toLowerCase();
  await admit(c.env, email, 'owner', c.get('owner' as never) as string);
  return c.json({ ok: true });
});

/** The owner adds someone directly, without a request (Admin → Add a person). */
requestOwner.post('/member/add', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { email?: unknown };
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/.test(email)) return c.json({ error: 'That doesn’t look like an e-mail address' }, 400);
  await admit(c.env, email, 'owner', c.get('owner' as never) as string);
  return c.json({ ok: true, email });
});

/** Adds an e-mail to the testers' Access policy (no-op if it is already there). */
export async function allowEmail(env: RequestsEnv, email: string, f: typeof fetch = fetch) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/access/policies/${env.FRIENDS_POLICY_ID}`;
  const auth = { authorization: `Bearer ${env.ACCESS_ADMIN_TOKEN}`, 'content-type': 'application/json' };
  const got = await f(url, { headers: auth });
  if (!got.ok) throw new Error(`read policy ${got.status}`);
  const p = ((await got.json()) as { result: { name: string; decision: string; include: { email?: { email: string } }[]; exclude?: unknown[]; require?: unknown[]; session_duration?: string } }).result;
  if (p.include.some((i) => i.email?.email.toLowerCase() === email)) return;
  const body = { name: p.name, decision: p.decision, include: [...p.include, { email: { email } }], exclude: p.exclude ?? [], require: p.require ?? [], session_duration: p.session_duration };
  const put = await f(url, { method: 'PUT', headers: auth, body: JSON.stringify(body) });
  if (!put.ok) throw new Error(`update policy ${put.status}`);
}
requestOwner.post('/:id/:action', async (c) => {
  const { id, action } = c.req.param();
  if (action !== 'approve' && action !== 'dismiss') return c.json({ error: 'bad action' }, 400);
  const row = await c.env.DB.prepare("SELECT email FROM access_requests WHERE id = ?1 AND status = 'pending'").bind(id).first<{ email: string }>();
  if (!row) return c.json({ error: 'not found' }, 404);
  const by = c.get('owner' as never) as string;
  if (action === 'approve') {
    await admit(c.env, row.email, 'owner', by);
    return c.json({ ok: true, email: row.email, added: true });
  }
  await c.env.DB.prepare('UPDATE access_requests SET status = ?2, decided_at = ?3 WHERE id = ?1').bind(id, 'dismissed', Date.now()).run();
  await log(c.env, row.email, 'dismissed', by);
  return c.json({ ok: true, email: row.email });
});

/** Before the app: www → apex; /login sends someone already signed in straight to the app (else the login page). */
export async function edgeRedirect(req: Request, signedIn: (r: Request) => Promise<string | null>): Promise<Response | null> {
  const url = new URL(req.url);
  if (url.hostname.startsWith('www.')) { url.hostname = url.hostname.slice(4); return Response.redirect(url.toString(), 301); }
  if ((url.pathname === '/login' || url.pathname === '/login/') && await signedIn(req).catch(() => null))
    return new Response(null, { status: 302, headers: { location: '/', 'cache-control': 'no-store' } });
  return null;
}
