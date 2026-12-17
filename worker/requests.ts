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

export type RequestsEnv = AccountEnv & {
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
  const name = clean(b.name, 80), note = clean(b.note, 500), now = Date.now();
  const secret = c.env.ACCOUNT_SECRET ?? 'dev';
  const ip = bytesToHex(hmac(sha256, utf8ToBytes(secret), utf8ToBytes(`seouk26/request-ip|${c.req.header('cf-connecting-ip') ?? 'local'}`))).slice(0, 32);
  const day = now - 86400_000;
  const [mine, open, dup] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM access_requests WHERE ip_hash = ?1 AND created_at > ?2').bind(ip, day),
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM access_requests WHERE status = 'pending'"),
    c.env.DB.prepare("SELECT id FROM access_requests WHERE email = ?1 AND status = 'pending'").bind(email),
  ]);
  if (((mine.results[0] as { n: number }).n) >= 3) return c.json({ error: 'Too many requests today. Try again tomorrow.' }, 429);
  if (dup.results.length) return c.json({ ok: true }); // already asked: same answer, no duplicate
  if (((open.results[0] as { n: number }).n) >= 500) return c.json({ error: 'Requests are closed for now. Try again later.' }, 503);
  await c.env.DB.prepare('INSERT INTO access_requests (id, email, name, note, ip_hash, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(crypto.randomUUID(), email, name, note, ip, now).run();
  return c.json({ ok: true });
});

/** Mounted at /api/requests: the owner only (by the signed-in e-mail). */
export const requestOwner = new Hono<{ Bindings: RequestsEnv }>();
requestOwner.use('*', async (c, next) => {
  const email = await accessEmail(c.req.raw, c.env);
  const owners = (c.env.OWNER_EMAILS ?? '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
  if (!email || !owners.includes(email)) return c.json({ error: 'not found' }, 404);
  if (c.req.method !== 'GET' && c.req.header('x-seouk26') !== '1') return c.json({ error: 'bad request' }, 400);
  await next();
  c.header('cache-control', 'no-store');
});
requestOwner.get('/', async (c) => {
  const { results } = await c.env.DB.prepare("SELECT id, email, name, note, created_at FROM access_requests WHERE status = 'pending' ORDER BY created_at DESC LIMIT 200").all();
  return c.json({ requests: results, canApprove: !!(c.env.ACCESS_ADMIN_TOKEN && c.env.CF_ACCOUNT_ID && c.env.FRIENDS_POLICY_ID) });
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
  if (action === 'approve') {
    const auto = !!(c.env.ACCESS_ADMIN_TOKEN && c.env.CF_ACCOUNT_ID && c.env.FRIENDS_POLICY_ID);
    if (auto) { try { await allowEmail(c.env, row.email); } catch (e) { console.error(e); return c.json({ error: "Couldn't add them to the sign-in list. Try again." }, 502); } }
    await c.env.DB.prepare("UPDATE access_requests SET status = 'approved', decided_at = ?2 WHERE id = ?1").bind(id, Date.now()).run();
    return c.json({ ok: true, email: row.email, added: auto });
  }
  await c.env.DB.prepare('UPDATE access_requests SET status = ?2, decided_at = ?3 WHERE id = ?1').bind(id, 'dismissed', Date.now()).run();
  return c.json({ ok: true, email: row.email });
});

/** Before the app: www → apex, and /login (behind Cloudflare Access) back to the app once signed in. */
export function edgeRedirect(req: Request): Response | null {
  const url = new URL(req.url);
  if (url.hostname.startsWith('www.')) { url.hostname = url.hostname.slice(4); return Response.redirect(url.toString(), 301); }
  if (url.pathname === '/login' || url.pathname === '/login/') return new Response(null, { status: 302, headers: { location: '/', 'cache-control': 'no-store' } });
  return null;
}
