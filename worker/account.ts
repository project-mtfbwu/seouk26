/**
 * Sign-in through Cloudflare Access: the same login as the owner's other Access apps (one
 * global session). Access puts a signed JWT on every request; we verify it, then keep the
 * person's recovery phrase sealed under a server secret so every signed-in device opens the
 * same journal. That copy is custodial (whoever holds ACCOUNT_SECRET and the database can open
 * it) until the person locks the journal with a passkey: then the server keeps only the phrase
 * wrapped by a key their passkey derives (WebAuthn PRF), drops its own copy, and refuses to
 * take a readable one again.
 */
import { onFirstLogin, standing, ownersOf } from './members';
import { sessionEmail } from './login';
import { Hono } from 'hono';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { deriveKeys } from '../src/crypto/keys';

export type AccountEnv = {
  OWNER_EMAILS?: string;
  AUTO_APPROVE?: string;
  MAILER?: { send(m: unknown): Promise<void> };
  NOTIFY_TO?: string;
  NOTIFY_FROM?: string;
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
/**
 * Who is signed in: seouk26's own session cookie (seouk26.com login), else a Cloudflare Access
 * token (the old login; still honoured so nobody is thrown out mid-switch).
 */
export async function accessEmail(req: Request, env: AccountEnv): Promise<string | null> {
  const cookie = req.headers.get('cookie') ?? '';
  if (env.ACCESS_DEV === '1') { const m = /(?:^|;\s*)dev_access_email=([^;]+)/.exec(cookie); if (m) return decodeURIComponent(m[1]).toLowerCase(); }
  const mine = await sessionEmail(req, env).catch(() => null);
  if (mine) return mine;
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
/** Resolve the currently linked journal without returning its phrase to a caller. */
export async function linkedVault(env: AccountEnv,email:string):Promise<{id:string;pubkey:string;sealed:string;passkeys:string|null}|null>{
  const k=keys(env),id=k.id(email);
  const row=await env.DB.prepare('SELECT sealed,passkeys FROM accounts WHERE id=?1').bind(id).first<{sealed:string;passkeys:string|null}>();
  if(!row)return null;
  if(row.passkeys){const pubkey=(JSON.parse(row.passkeys) as {pub:string}).pub;return /^[0-9a-f]{64}$/.test(pubkey)?{id,pubkey,sealed:row.sealed,passkeys:row.passkeys}:null;}
  if(!row.sealed)return null;
  const raw=b64u(row.sealed.replace(/=+$/,''));
  const phrase=new TextDecoder().decode(xchacha20poly1305(k.seal,raw.slice(0,24),utf8ToBytes(email)).decrypt(raw.slice(24)));
  return {id,pubkey:(await deriveKeys(phrase)).pubkeyHex,sealed:row.sealed,passkeys:row.passkeys};
}
/** Metadata only: support must never read or return the recovery phrase. */
export async function recoveryAvailable(env: AccountEnv, email: string) {
  const row = await env.DB.prepare('SELECT CASE WHEN sealed IS NOT NULL AND length(sealed) > 0 AND passkeys IS NULL THEN 1 ELSE 0 END AS available FROM accounts WHERE id = ?1')
    .bind(keys(env).id(email)).first<{ available: number }>();
  return row?.available === 1;
}
const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const PHRASE = /^([a-z]+ ){11}[a-z]+$|^([a-z]+ ){23}[a-z]+$/;
export const accountRoutes = new Hono<{ Bindings: AccountEnv }>();
accountRoutes.use('*', async (c, next) => { await next(); c.header('cache-control', 'no-store'); });

accountRoutes.get('/', async (c) => {
  const email = await accessEmail(c.req.raw, c.env);
  // signed out: show the front page (local development keeps a device-only journal unless a test asks for the gate)
  if (!email) return c.json(c.env.ACCESS_DEV === '1' && !/(?:^|;\s*)dev_access_gate=1/.test(c.req.header('cookie') ?? '') ? { signedIn: false } : { signedIn: false, gated: true });
  // signed in, but not let in yet: the first few join automatically, the rest wait for the owner
  if ((await standing(c.env, email)) === 'none') {
    const wait = (p: Promise<unknown>) => { try { c.executionCtx.waitUntil(p); } catch { void p; } };
    if ((await onFirstLogin(c.env, email, new URL(c.req.url).origin, wait, c.req.raw)) === 'waiting') return c.json({ signedIn: true, email, waiting: true });
  }
  const owner = ownersOf(c.env).includes(email) || undefined; // only the owner is told; drives the Admin tab
  const k = keys(c.env);
  const row = await c.env.DB.prepare('SELECT sealed, passkeys FROM accounts WHERE id = ?').bind(k.id(email)).first<{ sealed: string; passkeys: string | null }>();
  let phrase: string | null = null;
  if (row?.passkeys) return c.json({ signedIn: true, email, owner, phrase: null, lock: JSON.parse(row.passkeys) });
  if (row?.sealed) {
    const raw = b64u(row.sealed.replace(/=+$/, ''));
    phrase = new TextDecoder().decode(xchacha20poly1305(k.seal, raw.slice(0, 24), utf8ToBytes(email)).decrypt(raw.slice(24)));
  }
  return c.json({ signedIn: true, email, owner, phrase });
});

accountRoutes.put('/', async (c) => {
  if (c.req.header('x-seouk26') !== '1') return c.json({ error: 'bad request' }, 400); // not a plain cross-site form post
  const email = await accessEmail(c.req.raw, c.env);
  if (!email) return c.json({ error: 'not signed in' }, 401);
  if ((await standing(c.env, email)) === 'none') return c.json({ error: 'waiting for approval' }, 403);
  const body = (await c.req.json().catch(() => ({}))) as { phrase?: string; replace?: boolean; unlock?: boolean };
  const k0 = keys(c.env), id0 = k0.id(email), t0 = Date.now();
  const locked = await c.env.DB.prepare('SELECT passkeys FROM accounts WHERE id = ?').bind(id0).first<{ passkeys: string | null }>();
  const phrase = (body.phrase ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!PHRASE.test(phrase)) return c.json({ error: 'bad phrase' }, 400);
  let pubkey:string;try{pubkey=(await deriveKeys(phrase)).pubkeyHex;}catch{return c.json({error:'invalid phrase'},400);}
  if(await c.env.DB.prepare('SELECT 1 FROM deleted_vaults WHERE pubkey=?1').bind(pubkey).first())return c.json({error:'This journal has been deleted.'},410);
  const linked=await linkedVault(c.env,email);
  if(linked && await c.env.DB.prepare('SELECT 1 FROM deleted_vaults WHERE pubkey=?1').bind(linked.pubkey).first())return c.json({error:'Account deletion in progress.'},409);
  if (locked?.passkeys) {
    // Passkey locks are retired: take the phrase back only from someone who proves they hold it.
    if (!body.unlock) return c.json({ error: 'locked' }, 423);
    const pub = (JSON.parse(locked.passkeys) as { pub: string }).pub;
    let mine = false; try { mine = (await deriveKeys(phrase)).pubkeyHex === pub; } catch { /* invalid words */ }
    if (!mine) return c.json({ error: 'wrong phrase' }, 403);
    body.replace = true;
  }
  const k = keys(c.env), id = k.id(email), now = Date.now();
  const nonce = randomBytes(24);
  const sealed = toB64(new Uint8Array([...nonce, ...xchacha20poly1305(k.seal, nonce, utf8ToBytes(email)).encrypt(utf8ToBytes(phrase))]));
  const exists = await c.env.DB.prepare('SELECT 1 FROM accounts WHERE id = ?').bind(id).first();
  if (exists && !body.replace) return c.json({ error: 'exists' }, 409);
  await c.env.DB.prepare('INSERT INTO accounts (id, sealed, created_at, updated_at) VALUES (?1, ?2, ?3, ?3) ON CONFLICT(id) DO UPDATE SET sealed = ?2, passkeys = NULL, updated_at = ?3').bind(id, sealed, now).run();
  return c.json({ ok: true });
});
