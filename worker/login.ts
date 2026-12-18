/**
 * seouk26's own login, on seouk26.com: type your e-mail, get a 6-digit code, type it, stay logged in.
 *  - Codes: random, 10 minutes, 5 tries, stored as an HMAC (never in plain text).
 *  - Limits: a new code at most every 30 s, 5 an hour per e-mail, 20 an hour per connection.
 *  - Session: a random 256-bit token in an HttpOnly, Secure, SameSite=Lax cookie; the server keeps
 *    only its SHA-256, so Log out (or removing someone) really ends it. 400 days, renewed as you use it.
 *  - The answer to "send me a code" never says whether an e-mail is known.
 */
import { Hono } from 'hono';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';

export type LoginEnv = {
  DB: D1Database;
  ACCOUNT_SECRET?: string;
  ACCESS_DEV?: string;
  NOTIFY_FROM?: string;
  TURNSTILE_SITEKEY?: string;
  TURNSTILE_SECRET?: string;
  MAILER?: { send(m: unknown): Promise<unknown> };
};

export const SESSION_COOKIE = 'sk_session';
const CODE_MS = 10 * 60e3, MAX_TRIES = 5, RESEND_MS = 30e3, PER_EMAIL_HOUR = 5, PER_IP_HOUR = 20;
const SESSION_MS = 400 * 864e5, RENEW_MS = 864e5;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/;
const B64U = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const secret = (env: LoginEnv) => { if (!env.ACCOUNT_SECRET) throw new Error('ACCOUNT_SECRET is not set'); return utf8ToBytes(env.ACCOUNT_SECRET); };
const codeHash = (env: LoginEnv, email: string, code: string) => bytesToHex(hmac(sha256, secret(env), utf8ToBytes(`seouk26/login-code|${email}|${code}`)));
const ipHash = (env: LoginEnv, req: Request) => bytesToHex(hmac(sha256, secret(env), utf8ToBytes(`seouk26/login-ip|${req.headers.get('cf-connecting-ip') ?? 'local'}`))).slice(0, 32);
const tokenHash = (t: string) => bytesToHex(sha256(utf8ToBytes(`seouk26/session|${t}`)));
/** Constant-time compare of two hex strings. */
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

/** A uniformly random 6-digit code (rejection sampling, no modulo bias). */
export function newCode(): string {
  const lim = Math.floor(0x100000000 / 1e6) * 1e6;
  for (;;) { const v = new DataView(randomBytes(4).buffer).getUint32(0); if (v < lim) return String(v % 1e6).padStart(6, '0'); }
}

export function codeMail(code: string) {
  const subject = `${code} is your seouk26 login code`;
  const text = `Your seouk26 login code is ${code}\n\nType it on seouk26.com within 10 minutes.\nIf you didn't ask for it, ignore this e-mail: nobody can log in without the code.\n\nseouk26 · a.journal.loop`;
  const html = `<div style="font-family:ui-monospace,Menlo,monospace;max-width:420px;margin:auto;padding:24px;color:#111">
<p style="margin:0 0 8px">Your seouk26 login code</p>
<p style="font-size:34px;font-weight:700;letter-spacing:8px;margin:0 0 16px">${code}</p>
<p style="margin:0 0 8px;color:#555">Type it on seouk26.com within 10 minutes.</p>
<p style="margin:0;color:#555">If you didn't ask for it, ignore this e-mail: nobody can log in without the code.</p>
<p style="margin:24px 0 0;color:#888;font-size:12px">seouk26 · a.journal.loop</p></div>`;
  return { subject, text, html };
}

/** The signed-in e-mail from seouk26's own session cookie, or null. Renews the session once a day. */
export async function sessionEmail(req: Request, env: LoginEnv, wait?: (p: Promise<unknown>) => void): Promise<string | null> {
  const t = new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([A-Za-z0-9_-]{43})`).exec(req.headers.get('cookie') ?? '')?.[1];
  if (!t) return null;
  const id = tokenHash(t), now = Date.now();
  const row = await env.DB.prepare('SELECT email, last_seen, expires_at FROM sessions WHERE id_hash = ?1').bind(id).first<{ email: string; last_seen: number; expires_at: number }>();
  if (!row || row.expires_at < now) return null;
  if (now - row.last_seen > RENEW_MS) {
    const p = env.DB.prepare('UPDATE sessions SET last_seen = ?2, expires_at = ?3 WHERE id_hash = ?1').bind(id, now, now + SESSION_MS).run();
    if (wait) wait(p); else await p;
  }
  return row.email;
}

/** Fresh proof of mailbox control; never accepts a legacy Access or test identity cookie. */
export async function freshSessionEmail(req: Request, env: LoginEnv): Promise<string | null> {
  const t = /(?:^|;\s*)sk_session=([A-Za-z0-9_-]{43})/.exec(req.headers.get('cookie') ?? '')?.[1];
  if (!t) return null;
  const now = Date.now();
  const row = await env.DB.prepare('SELECT email FROM sessions WHERE id_hash = ?1 AND created_at >= ?2 AND expires_at > ?3')
    .bind(tokenHash(t), now - 10 * 60e3, now).first<{ email: string }>();
  return row?.email ?? null;
}

/** Ends every session of one person (used when the owner removes someone). */
export async function endSessions(env: LoginEnv, email: string) {
  await env.DB.prepare('DELETE FROM sessions WHERE email = ?1').bind(email).run();
}

const cookie = (req: Request, value: string, maxAge: number) => {
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
};

export const loginRoutes = new Hono<{ Bindings: LoginEnv }>();
loginRoutes.use('*', async (c, next) => {
  if (c.req.method !== 'GET' && c.req.header('x-seouk26') !== '1') return c.json({ error: 'bad request' }, 400); // not a cross-site form post
  await next();
  c.header('cache-control', 'no-store');
});

/** Step 1: send a code. Always answers the same way, known e-mail or not. */
// Cloudflare Turnstile: proves a person (not a script) asked for the code.
// https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
async function humanCheck(env: LoginEnv, req: Request, token: unknown): Promise<boolean> {
  if (!env.TURNSTILE_SECRET) return env.ACCESS_DEV === '1'; // only local tests skip it
  if (typeof token !== 'string' || !token || token.length > 2048) return false;
  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET);
  form.append('response', token);
  const ip = req.headers.get('cf-connecting-ip'); if (ip) form.append('remoteip', ip);
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
    const j = (await r.json()) as { success?: boolean; hostname?: string; action?: string };
    if (!j.success) console.warn('turnstile said no', JSON.stringify((j as { 'error-codes'?: string[] })['error-codes'] ?? []));
    return j.success === true && (j.action ?? 'login') === 'login';
  } catch (e) { console.error('turnstile verify failed', (e as Error).message); return false; }
}

loginRoutes.get('/config', (c) => c.json({ sitekey: c.env.TURNSTILE_SECRET ? c.env.TURNSTILE_SITEKEY ?? null : null }));

loginRoutes.post('/start', async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as { email?: unknown; human?: unknown };
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  if (!EMAIL.test(email)) return c.json({ error: 'That doesn’t look like an e-mail address.' }, 400);
  if (!(await humanCheck(c.env, c.req.raw, b.human))) return c.json({ error: 'Couldn’t check you’re a person. Try again.', human: true }, 403);
  const now = Date.now(), hour = now - 3600e3, ip = ipHash(c.env, c.req.raw);
  const [last, byEmail, byIp] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT sent_at FROM login_codes WHERE email = ?1').bind(email),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM login_sends WHERE email = ?1 AND at > ?2').bind(email, hour),
    c.env.DB.prepare('SELECT COUNT(*) AS n FROM login_sends WHERE ip_hash = ?1 AND at > ?2').bind(ip, hour),
  ]);
  const sentAt = (last.results[0] as { sent_at?: number } | undefined)?.sent_at ?? 0;
  if (now - sentAt < RESEND_MS) return c.json({ error: 'A code is on its way. Wait a few seconds before asking for another.', wait: Math.ceil((RESEND_MS - (now - sentAt)) / 1000) }, 429);
  if (((byEmail.results[0] as { n: number }).n) >= PER_EMAIL_HOUR || ((byIp.results[0] as { n: number }).n) >= PER_IP_HOUR) return c.json({ error: 'Too many codes asked for. Try again in an hour.' }, 429);
  const code = newCode(), deliveryId=crypto.randomUUID();
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO login_codes (email, code_hash, expires_at, tries, sent_at) VALUES (?1, ?2, ?3, 0, ?4) ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, tries = 0, sent_at = excluded.sent_at')
      .bind(email, codeHash(c.env, email, code), now + CODE_MS, now),
    c.env.DB.prepare('INSERT INTO login_sends (email, ip_hash, at) VALUES (?1, ?2, ?3)').bind(email, ip, now),
    c.env.DB.prepare('DELETE FROM login_sends WHERE at < ?1').bind(now - 864e5),
    c.env.DB.prepare("INSERT INTO otp_delivery(id,email,status,created_at,updated_at) VALUES(?1,?2,'attempting',?3,?3)").bind(deliveryId,email,now),
    c.env.DB.prepare('DELETE FROM otp_delivery WHERE created_at<?1').bind(now-30*864e5),
  ]);
  const record=async(status:string,error:string|null=null)=>{await c.env.DB.prepare('UPDATE otp_delivery SET status=?2,error_code=?3,updated_at=?4 WHERE id=?1').bind(deliveryId,status,error,Date.now()).run();};
  if (c.env.ACCESS_DEV === '1' && !c.env.MAILER) {await record('local-test');return c.json({ ok: true, devCode: code });}
  if (!c.env.MAILER) {await record('failed','MAILER_OFF');return c.json({ error: 'E-mail isn’t set up yet.' }, 503);}
  const m = codeMail(code);
  try {
    await c.env.MAILER.send({ to: email, from: { email: c.env.NOTIFY_FROM || 'hey@seouk26.com', name: 'seouk26' }, subject: m.subject, text: m.text, html: m.html });
  } catch (e) {
    console.error('login code mail failed', (e as { code?: string }).code ?? (e as Error).message);
    await c.env.DB.prepare('DELETE FROM login_codes WHERE email = ?1 AND code_hash=?2').bind(email,codeHash(c.env,email,code)).run();
    const why = String((e as { code?: string }).code ?? '').replace(/[^A-Z_]/g, '').slice(0, 40); // e.g. E_SENDER_DOMAIN_NOT_AVAILABLE
    await record('failed',why||'SEND_FAILED');
    return c.json({ error: 'We couldn’t send the code. Try again in a minute.', why }, 502);
  }
  await record('accepted');
  return c.json({ ok: true, ...(c.env.ACCESS_DEV === '1' ? { devCode: code } : {}) });
});

/** Step 2: check the code; on success start a session. */
loginRoutes.post('/verify', async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as { email?: unknown; code?: unknown };
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  const code = typeof b.code === 'string' ? b.code.replace(/\D/g, '') : '';
  const bad = (error: string, status: 400 | 401 | 429 = 401) => c.json({ error }, status);
  if (!EMAIL.test(email) || code.length !== 6) return bad('Type the 6 digits from the e-mail.', 400);
  const row = await c.env.DB.prepare('SELECT code_hash, expires_at, tries FROM login_codes WHERE email = ?1').bind(email).first<{ code_hash: string; expires_at: number; tries: number }>();
  const now = Date.now();
  if (!row || row.expires_at < now) return bad('That code has expired. Ask for a new one.');
  if (row.tries >= MAX_TRIES) return bad('Too many wrong tries. Ask for a new code.', 429);
  if (!same(row.code_hash, codeHash(c.env, email, code))) {
    await c.env.DB.prepare('UPDATE login_codes SET tries = tries + 1 WHERE email = ?1').bind(email).run();
    const left = MAX_TRIES - row.tries - 1;
    return bad(left > 0 ? `That code isn’t right. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong tries. Ask for a new code.', left > 0 ? 401 : 429);
  }
  const token = B64U(randomBytes(32));
  const ua = (c.req.header('user-agent') ?? '').slice(0, 160);
  const [consumed] = await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM login_codes WHERE email = ?1 AND code_hash = ?2 AND expires_at >= ?3 AND tries < ?4').bind(email, row.code_hash, now, MAX_TRIES),
    c.env.DB.prepare('INSERT INTO sessions (id_hash, email, created_at, last_seen, expires_at, device) SELECT ?1, ?2, ?3, ?3, ?4, ?5 WHERE changes() = 1').bind(tokenHash(token), email, now, now + SESSION_MS, ua),
    c.env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?1').bind(now),
  ]);
  if (consumed.meta.changes !== 1) return bad('That code has already been used or expired. Ask for a new one.');
  c.header('set-cookie', cookie(c.req.raw, token, SESSION_MS / 1000));
  return c.json({ ok: true, email });
});

/** Log out: this device's session ends on the server too. */
loginRoutes.post('/logout', async (c) => {
  const t = new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([A-Za-z0-9_-]{43})`).exec(c.req.header('cookie') ?? '')?.[1];
  if (t) await c.env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?1').bind(tokenHash(t)).run();
  c.header('set-cookie', cookie(c.req.raw, '', 0));
  // the old Cloudflare Access login cookie too, so Log out really logs out during the switch
  const host = new URL(c.req.url).hostname;
  c.header('set-cookie', 'CF_Authorization=; Path=/; Max-Age=0; Secure; SameSite=Lax', { append: true });
  c.header('set-cookie', `CF_Authorization=; Path=/; Domain=${host}; Max-Age=0; Secure; SameSite=Lax`, { append: true });
  return c.json({ ok: true });
});
