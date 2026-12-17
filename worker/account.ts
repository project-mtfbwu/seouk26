/**
 * Sign-in through Cloudflare Access: the same login as the owner's other Access apps (one
 * global session). Access puts a signed JWT on every request; we verify it, then keep the
 * person's recovery phrase sealed under a server secret so every signed-in device opens the
 * same journal. That copy is custodial (whoever holds ACCOUNT_SECRET and the database can open
 * it) until the person locks the journal with a passkey: then the server keeps only the phrase
 * wrapped by a key their passkey derives (WebAuthn PRF), drops its own copy, and refuses to
 * take a readable one again.
 */
import { Hono } from 'hono';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';

export type AccountEnv = {
  DB: D1Database;
  ACCESS_TEAM_DOMAIN?: string; // e.g. team.cloudflareaccess.com
  ACCESS_AUD?: string;         // the Access application's audience tag
  ACCOUNT_SECRET?: string;     // base64, 32 random bytes
  ACCESS_DEV?: string;         // "1" only in .dev.vars: trust a dev_access_email cookie (tests)
};

const b64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
let certs: { at: number; team: string; keys: (JsonWebKey & { kid: string })[] } | undefined;
async function accessKey(team: string, kid: string, retry = true): Promise<CryptoKey | null> {
  if (!certs || certs.team !== team || Date.now() - certs.at > 3600_000) {
    const r = await fetch(`https://${team}/cdn-cgi/access/certs`);
    if (!r.ok) return null;
    certs = { at: Date.now(), team, keys: ((await r.json()) as { keys: (JsonWebKey & { kid: string })[] }).keys };
  }
  const jwk = certs.keys.find((k) => k.kid === kid);
  if (!jwk) { if (retry) { certs = undefined; return accessKey(team, kid, false); } return null; }
  return crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
}

/** The signed-in e-mail, or null. Verifies signature, audience, issuer and expiry. */
export async function accessEmail(req: Request, env: AccountEnv): Promise<string | null> {
  const cookie = req.headers.get('cookie') ?? '';
  if (env.ACCESS_DEV === '1') { const m = /(?:^|;\s*)dev_access_email=([^;]+)/.exec(cookie); if (m) return decodeURIComponent(m[1]).toLowerCase(); }
  const team = env.ACCESS_TEAM_DOMAIN, aud = env.ACCESS_AUD;
  const token = req.headers.get('cf-access-jwt-assertion') ?? /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(cookie)?.[1];
  if (!team || !aud || !token) return null;
  try {
    const [h, p, s] = token.split('.');
    const head = JSON.parse(new TextDecoder().decode(b64u(h))) as { kid: string; alg: string };
    if (head.alg !== 'RS256') return null;
    const key = await accessKey(team, head.kid);
    if (!key || !(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u(s), utf8ToBytes(`${h}.${p}`)))) return null;
    const claims = JSON.parse(new TextDecoder().decode(b64u(p))) as { aud: string | string[]; iss: string; exp: number; email?: string };
    const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!auds.includes(aud) || claims.iss !== `https://${team}` || claims.exp * 1000 < Date.now() || !claims.email) return null;
    return claims.email.toLowerCase();
  } catch { return null; }
}

function keys(env: AccountEnv) {
  if (!env.ACCOUNT_SECRET) throw new Error('ACCOUNT_SECRET is not set');
  const secret = b64u(env.ACCOUNT_SECRET.replace(/=+$/, ''));
  return { id: (email: string) => bytesToHex(hmac(sha256, secret, utf8ToBytes(`seouk26/account-id|${email}`))), seal: hmac(sha256, secret, utf8ToBytes('seouk26/account-seal')) };
}
const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const PHRASE = /^([a-z]+ ){11}[a-z]+$|^([a-z]+ ){23}[a-z]+$/;
const B64U = /^[A-Za-z0-9_-]+$/;
/** A passkey lock: the journal's public key and the phrase wrapped once per passkey. */
export function validLock(x: unknown): x is { pub: string; keys: { id: string; salt: string; nonce: string; ct: string }[] } {
  if (!x || typeof x !== 'object') return false;
  const l = x as { pub?: unknown; keys?: unknown };
  if (typeof l.pub !== 'string' || !/^[0-9a-f]{64}$/.test(l.pub) || !Array.isArray(l.keys) || l.keys.length < 1 || l.keys.length > 10) return false;
  return l.keys.every((k: Record<string, unknown>) => k && typeof k === 'object'
    && typeof k.id === 'string' && B64U.test(k.id) && k.id.length <= 1400
    && typeof k.salt === 'string' && B64U.test(k.salt) && k.salt.length === 43
    && typeof k.nonce === 'string' && B64U.test(k.nonce) && k.nonce.length === 32
    && typeof k.ct === 'string' && B64U.test(k.ct) && k.ct.length <= 400);
}

export const accountRoutes = new Hono<{ Bindings: AccountEnv }>();
accountRoutes.use('*', async (c, next) => { await next(); c.header('cache-control', 'no-store'); });

accountRoutes.get('/', async (c) => {
  const email = await accessEmail(c.req.raw, c.env);
  if (!email && c.env.ACCESS_DEV === '1' && /(?:^|;\s*)dev_access_gate=1/.test(c.req.header('cookie') ?? '')) return c.redirect('/cdn-cgi/access/login', 302);
  if (!email) return c.json({ signedIn: false });
  const k = keys(c.env);
  const row = await c.env.DB.prepare('SELECT sealed, passkeys FROM accounts WHERE id = ?').bind(k.id(email)).first<{ sealed: string; passkeys: string | null }>();
  let phrase: string | null = null;
  if (row?.passkeys) return c.json({ signedIn: true, email, phrase: null, lock: JSON.parse(row.passkeys) });
  if (row?.sealed) {
    const raw = b64u(row.sealed.replace(/=+$/, ''));
    phrase = new TextDecoder().decode(xchacha20poly1305(k.seal, raw.slice(0, 24), utf8ToBytes(email)).decrypt(raw.slice(24)));
  }
  return c.json({ signedIn: true, email, phrase });
});

accountRoutes.put('/', async (c) => {
  if (c.req.header('x-seouk26') !== '1') return c.json({ error: 'bad request' }, 400); // not a plain cross-site form post
  const email = await accessEmail(c.req.raw, c.env);
  if (!email) return c.json({ error: 'not signed in' }, 401);
  const body = (await c.req.json().catch(() => ({}))) as { phrase?: string; replace?: boolean; lock?: unknown };
  const k0 = keys(c.env), id0 = k0.id(email), t0 = Date.now();
  if (body.lock !== undefined) {
    // Lock (or re-lock) with passkeys: keep only the wrapped phrase and forget the readable copy.
    if (!validLock(body.lock)) return c.json({ error: 'bad lock' }, 400);
    const json = JSON.stringify({ pub: body.lock.pub, keys: body.lock.keys.map(({ id, salt, nonce, ct }) => ({ id, salt, nonce, ct })) });
    await c.env.DB.prepare("INSERT INTO accounts (id, sealed, passkeys, created_at, updated_at) VALUES (?1, '', ?2, ?3, ?3) ON CONFLICT(id) DO UPDATE SET sealed = '', passkeys = ?2, updated_at = ?3").bind(id0, json, t0).run();
    return c.json({ ok: true });
  }
  const locked = await c.env.DB.prepare('SELECT passkeys FROM accounts WHERE id = ?').bind(id0).first<{ passkeys: string | null }>();
  if (locked?.passkeys) return c.json({ error: 'locked' }, 423); // never take a readable copy back
  const phrase = (body.phrase ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!PHRASE.test(phrase)) return c.json({ error: 'bad phrase' }, 400);
  const k = keys(c.env), id = k.id(email), now = Date.now();
  const nonce = randomBytes(24);
  const sealed = toB64(new Uint8Array([...nonce, ...xchacha20poly1305(k.seal, nonce, utf8ToBytes(email)).encrypt(utf8ToBytes(phrase))]));
  const exists = await c.env.DB.prepare('SELECT 1 FROM accounts WHERE id = ?').bind(id).first();
  if (exists && !body.replace) return c.json({ error: 'exists' }, 409);
  await c.env.DB.prepare('INSERT INTO accounts (id, sealed, created_at, updated_at) VALUES (?1, ?2, ?3, ?3) ON CONFLICT(id) DO UPDATE SET sealed = ?2, updated_at = ?3').bind(id, sealed, now).run();
  return c.json({ ok: true });
});
