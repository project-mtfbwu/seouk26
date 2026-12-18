/**
 * Membership: Cloudflare Access proves who someone is (e-mail code); this decides whether they
 * may use seouk26. Owners always may. The first AUTO_APPROVE people (default 10) who log in are
 * let in automatically; after that they wait for the owner. Every decision is logged.
 */
import { accessEmail, type AccountEnv } from './account';
import { endSessions } from './login';
import type { MailEnv } from './notify';
import { queueMail, deliverMail } from './outbox';

export type MembersEnv = AccountEnv & MailEnv & { OWNER_EMAILS?: string; AUTO_APPROVE?: string };
export type Standing = 'owner' | 'member' | 'none';

export const ownersOf = (env: MembersEnv) => (env.OWNER_EMAILS ?? '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
/** How many people join automatically. Tests (local development only) can change it with a cookie. */
export const autoLimit = (env: MembersEnv, req?: Request) => {
  const dev = env.ACCESS_DEV === '1' && req ? /(?:^|;\s*)dev_auto_approve=(\d+)/.exec(req.headers.get('cookie') ?? '')?.[1] : undefined;
  const n = Number(dev ?? env.AUTO_APPROVE ?? 10); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 10;
};

// a short per-isolate cache so the check costs nothing on most requests
const cache = new Map<string, { s: Standing; exp: number }>();
const forget = (email: string) => cache.delete(email);

export async function standing(env: MembersEnv, email: string): Promise<Standing> {
  if (ownersOf(env).includes(email)) return 'owner';
  const hit = cache.get(email); if (hit && hit.exp > Date.now()) return hit.s;
  const row = await env.DB.prepare("SELECT 1 AS ok FROM members WHERE email = ?1 AND status = 'approved'").bind(email).first();
  const s: Standing = row ? 'member' : 'none';
  if (cache.size > 5000) cache.clear();
  cache.set(email, { s, exp: Date.now() + (s === 'member' ? 60_000 : 10_000) });
  return s;
}

export async function log(env: MembersEnv, email: string, action: string, by: string | null) {
  await env.DB.prepare('INSERT INTO access_log (email, action, by_email, at) VALUES (?1, ?2, ?3, ?4)').bind(email, action, by, Date.now()).run();
}

/** Let someone in: member row, request closed, log line. */
export async function admit(env: MembersEnv, email: string, via: 'auto' | 'owner' | 'seed', by: string | null) {
  const now = Date.now(), mailId='approved:'+crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO members (email, status, via, by_email, at) VALUES (?1, 'approved', ?2, ?3, ?4) ON CONFLICT(email) DO UPDATE SET status = 'approved', via = CASE WHEN members.via = 'auto' THEN 'auto' ELSE excluded.via END, by_email = excluded.by_email, at = excluded.at").bind(email, via, by, now),
    env.DB.prepare("UPDATE access_requests SET status = 'approved', decided_at = ?2 WHERE email = ?1 AND status = 'pending'").bind(email, now),
    env.DB.prepare('INSERT INTO access_log (email, action, by_email, at) VALUES (?1, ?2, ?3, ?4)').bind(email, via === 'auto' ? 'auto-approved' : 'approved', by, now),
    ...(via==='owner'?[queueMail(env,mailId,'approved',email,now)]:[]),
  ]);
  if(via==='owner')await deliverMail(env,mailId).catch(()=>{});
  forget(email);
}

export async function removeMember(env: MembersEnv, email: string, by: string) {
  await env.DB.batch([
    env.DB.prepare("UPDATE members SET status = 'removed', by_email = ?2, at = ?3 WHERE email = ?1").bind(email, by, Date.now()),
    env.DB.prepare("INSERT INTO access_log (email, action, by_email, at) VALUES (?1, 'removed', ?2, ?3)").bind(email, by, Date.now()),
  ]);
  forget(email);
  await endSessions(env, email); // logged out everywhere
}

export async function autoUsed(env: MembersEnv) {
  return ((await env.DB.prepare("SELECT COUNT(*) AS n FROM members WHERE via = 'auto'").first<{ n: number }>())?.n) ?? 0;
}

/**
 * Someone signed in (their e-mail is proven by the login code) but isn't a member yet.
 * Auto-approve while places are left; otherwise record one pending request and tell the owner.
 */
export async function onFirstLogin(env: MembersEnv, email: string, origin: string, wait?: (p: Promise<unknown>) => void, req?: Request): Promise<'member' | 'waiting'> {
  const limit = autoLimit(env, req);
  const now = Date.now(), joinedId='joined:'+crypto.randomUUID();
  // The quota check and insertion are one statement. A D1 batch is transactional,
  // so simultaneous logins cannot reserve the same remaining spot.
  const [insert] = await env.DB.batch([
    env.DB.prepare("INSERT INTO members (email, status, via, by_email, at) SELECT ?1, 'approved', 'auto', NULL, ?2 WHERE (SELECT COUNT(*) FROM members WHERE via = 'auto') < ?3 ON CONFLICT(email) DO NOTHING").bind(email, now, limit),
    env.DB.prepare("INSERT INTO access_log (email, action, by_email, at) SELECT ?1, 'auto-approved', NULL, ?2 WHERE changes() = 1").bind(email, now),
    queueMail(env,joinedId,'joined',email,now,'changes()=1'),
    env.DB.prepare("UPDATE access_requests SET status = 'approved', decided_at = ?2 WHERE email = ?1 AND status = 'pending' AND EXISTS (SELECT 1 FROM members WHERE email = ?1 AND status = 'approved')").bind(email, now),
  ]);
  forget(email);
  if (insert.meta.changes === 1) {
    const p = deliverMail(env,joinedId).catch(() => {});
    wait ? wait(p) : await p;
    return 'member';
  }
  // Another request or an owner may already have approved this person.
  const approved = await env.DB.prepare("SELECT 1 FROM members WHERE email = ?1 AND status = 'approved'").bind(email).first();
  if (approved) return 'member';
  const reqId=crypto.randomUUID(), mailId='request:'+reqId;
  const [request]=await env.DB.batch([
    env.DB.prepare("INSERT INTO access_requests(id,email,name,note,ip_hash,created_at) SELECT ?1,?2,'','Logged in and is waiting for approval.','login',?3 WHERE NOT EXISTS(SELECT 1 FROM access_requests WHERE email=?2 AND status='pending') AND NOT EXISTS(SELECT 1 FROM members WHERE email=?2 AND status='approved')").bind(reqId,email,now),
    env.DB.prepare("INSERT INTO access_log(email,action,by_email,at) SELECT ?1,'requested',NULL,?2 WHERE changes()=1").bind(email,now),
    queueMail(env,mailId,'request',email,now,'changes()=1'),
  ]);
  if(request.meta.changes===1){const p=deliverMail(env,mailId).catch(()=>{});wait?wait(p):await p;}
  return 'waiting';
}

/**
 * Guard for the journal API: the signed-in e-mail must be an owner or member.
 * Local development without a test login cookie is let through.
 */
export async function memberGate(req: Request, env: MembersEnv): Promise<null | { status: 401 | 403; error: string }> {
  const email = await accessEmail(req, env);
  if (!email) return env.ACCESS_DEV === '1' ? null : { status: 401, error: 'not signed in' };
  return (await standing(env, email)) === 'none' ? { status: 403, error: 'waiting for approval' } : null;
}
