/**
 * Web Push reminders for HabitStack.
 *
 * What the server learns: for each reminder an opaque id, a local minute of the
 * day, which weekdays (or every-N-days), and the time zone. It never learns the
 * habit's name: the phone keeps the id → name map and the service worker fills
 * in the notification text on the device.
 *
 * Message encryption: RFC 8291 (aes128gcm, RFC 8188). Sender identity: VAPID,
 * RFC 8292 (ES256 JWT). Everything uses WebCrypto; no libraries.
 */
import { Hono } from 'hono';

export type PushEnv = {
  DB: D1Database;
  VAPID_PUBLIC: string; // base64url, 65-byte uncompressed P-256 point
  VAPID_PRIVATE: string; // base64url, 32-byte private scalar (secret)
  VAPID_SUBJECT: string;
};
type Vars = { pubkey: string; body: Uint8Array };

// ---- base64url ----------------------------------------------------------------------------
export const b64u = (u8: Uint8Array) => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const cat = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const te = new TextEncoder();

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number) {
  const k = await crypto.subtle.importKey('raw', ikm as BufferSource, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: info as BufferSource }, k, len * 8));
}

const jwkFrom = (pub: Uint8Array, d?: Uint8Array): JsonWebKey => ({
  kty: 'EC', crv: 'P-256', x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), ...(d ? { d: b64u(d) } : {}), ext: true,
});

/**
 * RFC 8291 §3–4: encrypt `plain` for a subscription (p256dh = ua_public, auth = auth_secret).
 * `fixed` injects the sender key pair and salt, for the RFC's test vector only.
 */
export async function encryptPush(plain: Uint8Array, uaPublic: Uint8Array, authSecret: Uint8Array, fixed?: { asPrivate: Uint8Array; asPublic: Uint8Array; salt: Uint8Array }) {
  let asPub: Uint8Array, asKey: CryptoKey;
  if (fixed) {
    asPub = fixed.asPublic;
    asKey = await crypto.subtle.importKey('jwk', jwkFrom(fixed.asPublic, fixed.asPrivate), { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  } else {
    const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
    asPub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey) as ArrayBuffer);
    asKey = kp.privateKey;
  }
  const uaKey = await crypto.subtle.importKey('raw', uaPublic as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey } as never, asKey, 256));
  const ikm = await hkdf(authSecret, ecdh, cat(te.encode('WebPush: info\0'), uaPublic, asPub), 32);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek as BufferSource, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce as BufferSource }, key, cat(plain, new Uint8Array([2])) as BufferSource));
  const rs = new Uint8Array([0, 0, 16, 0]); // record size 4096
  return cat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}

/** RFC 8292 VAPID: an ES256 JWT for the push service's origin. */
export async function vapidAuth(endpoint: string, env: Pick<PushEnv, 'VAPID_PUBLIC' | 'VAPID_PRIVATE' | 'VAPID_SUBJECT'>) {
  const pub = unb64u(env.VAPID_PUBLIC);
  const key = await crypto.subtle.importKey('jwk', jwkFrom(pub, unb64u(env.VAPID_PRIVATE)), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64u(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(`${head}.${claims}`)));
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${env.VAPID_PUBLIC}`;
}

interface Sub { id: string; user_pubkey: string; endpoint: string; p256dh: string; auth: string }

/** Only recognized Web Push providers; never follow redirects to arbitrary hosts. */
export function validPushEndpoint(endpoint: string) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port &&
      (['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com', 'push.services.mozilla.com'].includes(u.hostname)
        || u.hostname.endsWith('.push.apple.com') || u.hostname.endsWith('.notify.windows.com'));
  } catch { return false; }
}
/** Provider acceptance is not proof of display on the device. */
async function send(env: PushEnv, sub: Sub, payload: object): Promise<'accepted' | 'gone' | 'failed'> {
  if (!validPushEndpoint(sub.endpoint)) return 'gone';
  const body = await encryptPush(te.encode(JSON.stringify(payload)), unb64u(sub.p256dh), unb64u(sub.auth));
  const res = await fetch(sub.endpoint, {
    method: 'POST', redirect: 'error',
    headers: { Authorization: await vapidAuth(sub.endpoint, env), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '1800', Urgency: 'high' },
    body,
  });
  if (res.status === 404 || res.status === 410) return 'gone';
  if (!res.ok) console.warn('push failed', res.status);
  return res.ok ? 'accepted' : 'failed';
}

async function sendToUser(env: PushEnv, pubkey: string, payload: object, endpoint?: string) {
  const { results } = await env.DB.prepare('SELECT id, user_pubkey, endpoint, p256dh, auth FROM push_subs WHERE user_pubkey = ?1 AND (?2 IS NULL OR endpoint = ?2)').bind(pubkey, endpoint ?? null).all<Sub>();
  let sent = 0, failed = 0;
  for (const sub of results) {
    try {
      const result = await send(env, sub, payload);
      if (result === 'accepted') sent++;
      else if (result === 'gone') await env.DB.prepare('DELETE FROM push_subs WHERE id = ?1 AND user_pubkey = ?2').bind(sub.id, pubkey).run();
      else failed++;
    } catch { failed++; console.warn('push transport error'); }
  }
  return { sent, failed };
}

// ---- time zones -----------------------------------------------------------------------------
/** Local minute of day, weekday (0 = Sun) and day number since 1970 in `tz`. */
export function localNow(tz: string, now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' })
    .formatToParts(now).map((p) => [p.type, p.value]));
  const minute = Number(parts.hour) * 60 + Number(parts.minute);
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  const epochDay = Math.round(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) / 86400000);
  return { minute, weekday, epochDay };
}
const validTz = (tz: unknown): tz is string => { if (typeof tz !== 'string' || tz.length > 64) return false; try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; } };

/** Cron, every minute: find reminders due now in each time zone and push them. */
export async function runReminders(env: PushEnv, now = new Date()) {
  // Look back five minutes for an interrupted cron; a per-device receipt prevents repeats.
  const { results: zones } = await env.DB.prepare('SELECT DISTINCT tz FROM push_times').all<{ tz: string }>();
  const due = new Map<string, { sub: Sub; entries: { rid: string; day: number; minute: number }[] }>();
  for (const { tz } of zones) {
    if (!validTz(tz)) continue;
    for (let offset = 0; offset < 5; offset++) {
      const { minute, weekday, epochDay } = localNow(tz, new Date(now.getTime() - offset * 60000));
      const { results } = await env.DB.prepare(
        `SELECT s.id, s.user_pubkey, s.endpoint, s.p256dh, s.auth, t.rid
         FROM push_times t JOIN push_subs s ON s.user_pubkey=t.user_pubkey
         LEFT JOIN deleted_vaults d ON d.pubkey=t.user_pubkey
         WHERE d.pubkey IS NULL AND t.tz=?1 AND t.minute=?2 AND (t.days & ?3)!=0
         AND ?4>=t.start_day AND (t.end_day IS NULL OR ?4<=t.end_day)
         AND (CASE WHEN t.once_day IS NOT NULL THEN ?4=t.once_day
                   WHEN t.every=366 THEN ?4=t.start_day
                   ELSE t.every<=1 OR (?4-t.start_day)%t.every=0 END)`,
      ).bind(tz, minute, 1 << weekday, epochDay).all<Sub & { rid: string }>();
      for (const r of results) {
        if (!due.has(r.id)) due.set(r.id, { sub: r, entries: [] });
        due.get(r.id)!.entries.push({ rid: r.rid, day: epochDay, minute });
      }
    }
  }
  let sent = 0, failed = 0;
  for (const { sub, entries } of due.values()) {
    const claimed: typeof entries = [];
    for (const e of entries) {
      const claim = await env.DB.prepare(`INSERT OR IGNORE INTO push_receipts(sub_id,rid,local_day,minute,claimed_at)
        SELECT id,?2,?3,?4,?5 FROM push_subs WHERE id=?1 AND user_pubkey=?6
        AND NOT EXISTS(SELECT 1 FROM deleted_vaults WHERE pubkey=?6)
        AND EXISTS(SELECT 1 FROM push_times WHERE user_pubkey=?6 AND rid=?2 AND minute=?4)`)
        .bind(sub.id,e.rid,e.day,e.minute,now.getTime(),sub.user_pubkey).run();
      if (claim.meta.changes === 1) claimed.push(e);
    }
    if (!claimed.length) continue;
    let result: 'accepted' | 'gone' | 'failed' = 'failed';
    try { result = await send(env, sub, { r: [...new Set(claimed.map(e=>e.rid))] }); } catch { console.warn('push transport error'); }
    if (result === 'accepted') sent++;
    else if (result === 'gone') await env.DB.prepare('DELETE FROM push_subs WHERE id=?1 AND user_pubkey=?2').bind(sub.id,sub.user_pubkey).run();
    else {
      failed++;
      // A failed provider request can retry in the look-back window.
      for (const e of claimed) await env.DB.prepare('DELETE FROM push_receipts WHERE sub_id=?1 AND rid=?2 AND local_day=?3 AND minute=?4').bind(sub.id,e.rid,e.day,e.minute).run();
    }
  }
  if (now.getUTCMinutes() === 0) await env.DB.prepare('DELETE FROM push_receipts WHERE claimed_at<?1').bind(now.getTime()-3*86400000).run();
  return { users: new Set([...due.values()].map(x=>x.sub.user_pubkey)).size, sent, failed };
}

// ---- routes (signed, mounted at /api/push) -------------------------------------------------
const dec = new TextDecoder();
const parse = <T,>(b: Uint8Array): T | null => { try { return JSON.parse(dec.decode(b)) as T; } catch { return null; } };
async function subId(endpoint: string) {
  return b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(endpoint)))).slice(0, 32);
}

export function pushRoutes() {
  const r = new Hono<{ Bindings: PushEnv; Variables: Vars }>();

  r.post('/sub', async (c) => {
    const b = parse<{ endpoint?: string; p256dh?: string; auth?: string }>(c.get('body'));
    if (!b?.endpoint || !validPushEndpoint(b.endpoint) || b.endpoint.length > 1024 || !b.p256dh || !b.auth) return c.json({ error: 'bad subscription' }, 400);
    try { if (unb64u(b.p256dh).length !== 65 || unb64u(b.auth).length !== 16) throw Error(); } catch { return c.json({ error: 'bad keys' }, 400); }
    const id = await subId(b.endpoint);
    await c.env.DB.prepare(
      `INSERT INTO push_subs (id, user_pubkey, endpoint, p256dh, auth, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT(id) DO UPDATE SET user_pubkey = excluded.user_pubkey, p256dh = excluded.p256dh, auth = excluded.auth`,
    ).bind(id, c.get('pubkey'), b.endpoint, b.p256dh, b.auth, Date.now()).run();
    const { results } = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM push_subs WHERE user_pubkey = ?1').bind(c.get('pubkey')).all<{ n: number }>();
    return c.json({ ok: true, devices: results[0].n });
  });

  r.post('/unsub', async (c) => {
    const b = parse<{ endpoint?: string }>(c.get('body'));
    if (!b?.endpoint) return c.json({ error: 'endpoint required' }, 400);
    await c.env.DB.prepare('DELETE FROM push_subs WHERE id = ?1 AND user_pubkey = ?2').bind(await subId(b.endpoint), c.get('pubkey')).run();
    return c.json({ ok: true });
  });

  /** Replace this vault's whole reminder schedule. */
  r.put('/times', async (c) => {
    const b = parse<{ tz?: string; items?: { rid: string; minute: number; days: number; every?: number; start?: number; end?: number; once?: number }[] }>(c.get('body'));
    if (!b || !validTz(b.tz) || !Array.isArray(b.items) || b.items.length > 200) return c.json({ error: 'bad schedule' }, 400);
    const ok = b.items.every((i) => i && /^[A-Za-z0-9_-]{8,40}$/.test(i.rid) && Number.isInteger(i.minute) && i.minute >= 0 && i.minute < 1440
      && Number.isInteger(i.days) && i.days > 0 && i.days < 128 && (i.every == null || (Number.isInteger(i.every) && i.every >= 1 && i.every <= 366))
      && (i.start == null || Number.isInteger(i.start)) && (i.end == null || Number.isInteger(i.end)) && (i.once == null || Number.isInteger(i.once)));
    if (!ok || new Set(b.items.map(i=>i.rid)).size !== b.items.length) return c.json({ error: 'bad schedule item' }, 400);
    const pub = c.get('pubkey');
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM push_times WHERE user_pubkey = ?1').bind(pub),
      ...b.items.map((i) => c.env.DB.prepare('INSERT INTO push_times (user_pubkey, rid, minute, days, every, start_day, tz, once_day, end_day) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)')
        .bind(pub, i.rid, i.minute, i.days, i.every ?? 1, i.start ?? 0, b.tz, i.once ?? (i.every===366 ? i.start ?? 0 : null), i.end ?? null)),
    ]);
    return c.json({ ok: true, count: b.items.length });
  });

  r.post('/status', async (c) => {
    const b = parse<{ endpoint?: string }>(c.get('body'));
    if (!b?.endpoint) return c.json({ error: 'endpoint required' }, 400);
    const row = await c.env.DB.prepare('SELECT id FROM push_subs WHERE id=?1 AND user_pubkey=?2').bind(await subId(b.endpoint),c.get('pubkey')).first();
    return c.json({ registered: !!row });
  });
  /** Test the requesting device; older clients without an endpoint still test their vault. */
  r.post('/test', async (c) => {
    const b = parse<{ endpoint?: string }>(c.get('body'));
    return c.json(await sendToUser(c.env, c.get('pubkey'), { test: 1 }, b?.endpoint));
  });

  return r;
}
