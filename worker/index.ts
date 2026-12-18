import { drainMail } from './outbox';
import { Hono } from 'hono';
import { verifyRequest } from './auth';
import { memberGate } from './members';
import { recoveryRoutes } from './recovery';
import { loginRoutes, type LoginEnv } from './login';
import { aiRoutes, type AiEnv } from './ai';
import { pushRoutes, runReminders, type PushEnv } from './push';
import { accessEmail, accountRoutes, type AccountEnv } from './account';
import { edgeRedirect, requestOwner, requestPublic, type RequestsEnv } from './requests';
import { eraseShares, SHARE_FRAME_CSP, SHARE_PAGE, shareHtml, shareOwnerRoutes, sharePublicRoutes, sweepShares } from './share';

type Env = {
  DB: D1Database;
  MEDIA: R2Bucket;
  ASSETS: Fetcher;
  MEDIA_QUOTA_BYTES: string;
  MAX_BLOB_BYTES: string;
} & AiEnv & PushEnv & AccountEnv & RequestsEnv & LoginEnv;
type Vars = { pubkey: string; body: Uint8Array };

const ID = /^[A-Za-z0-9_-]{8,64}$/;
const B64 = /^[A-Za-z0-9+/=]+$/;
const MAX_NOTE_CIPHERTEXT = 2_000_000; // ~1.5 MB of encrypted JSON per note (thumbnails included)

const app = new Hono<{ Bindings: Env; Variables: Vars }>().basePath('/api');

app.get('/health', (c) => c.json({ ok: true }));
// Sign-in (Cloudflare Access): authenticated by the Access JWT, not the phrase key.
app.route('/account', accountRoutes);
// seouk26.com login: e-mail → 6-digit code → session cookie.
app.route('/login', loginRoutes);
app.route('/recovery', recoveryRoutes);
// The front page's access requests (public) and the owner's list (signed-in owner only).
app.route('/request', requestPublic);
app.route('/requests', requestOwner);
// Share-link viewer: public on purpose. It serves ciphertext; the key is only in the link's #fragment.
app.route('/s', sharePublicRoutes());

// Every other /api route needs a valid Ed25519 signature from the phrase-derived key.
app.use('*', async (c, next) => {
  if (c.req.path === '/api/health' || c.req.path === '/api/account' || c.req.path.startsWith('/api/login/') || c.req.path === '/api/request' || c.req.path.startsWith('/api/requests') || c.req.path.startsWith('/api/s/')) return next();
  // only people who've been let in may use the journal API (anyone can get a login code)
  const gate = await memberGate(c.req.raw, c.env);
  if (gate) return c.json({ error: gate.error }, gate.status);
  const isMediaUpload = c.req.method === 'PUT' && (c.req.path.startsWith('/api/blobs/') || c.req.path.startsWith('/api/shares/'));
  let body: Uint8Array = new Uint8Array();
  if (!isMediaUpload && c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    body = new Uint8Array(await c.req.arrayBuffer());
  }
  const auth = await verifyRequest(c.req.raw, isMediaUpload ? 'UNSIGNED-PAYLOAD' : body);
  if (!auth.ok) return c.json({ error: auth.reason }, 401);
  c.set('pubkey', auth.pubkey);
  c.set('body', body);
  await next();
});

/** Stable cursor: old rows may share a sequence, so use the id as a tie breaker. */
app.get('/notes', async (c) => {
  const since = Number(c.req.query('since') ?? 0);
  const after = c.req.query('after_id');
  if(!Number.isSafeInteger(since)||since<0 || (after && !ID.test(after)))return c.json({error:'invalid cursor'},400);
  const { results } = await c.env.DB.prepare(
    `SELECT id,ciphertext,nonce,deleted,updated_at,server_seq FROM notes WHERE user_pubkey=?1 AND (server_seq>?2 OR (?3 IS NOT NULL AND server_seq=?2 AND id>?3)) ORDER BY server_seq ASC,id ASC LIMIT 1000`
  ).bind(c.get('pubkey'),since,after??null).all<{id:string;server_seq:number}>();
  const last=results.at(-1);
  return c.json({notes:results,now:Date.now(),next_cursor:last?{seq:last.server_seq,id:last.id}:{seq:since,id:after??''},has_more:results.length===1000});
});

/** Push validated rows; allocate a unique monotonic server sequence for each attempted write. */
app.post('/notes', async (c) => {
  let payload:{notes?:unknown};
  try{payload=JSON.parse(new TextDecoder().decode(c.get('body')));}catch{return c.json({error:'invalid json'},400);}
  const rows=Array.isArray(payload.notes)?payload.notes:null;
  if(!rows||rows.length<1||rows.length>200)return c.json({error:'send 1-200 notes'},400);
  const pubkey=c.get('pubkey'), now=Date.now();
  const stmts:D1PreparedStatement[]=[c.env.DB.prepare('UPDATE sync_sequence SET seq=MAX(seq+?1,?2+?1,COALESCE((SELECT MAX(server_seq) FROM notes WHERE user_pubkey=?3),0)+?1) WHERE id=1').bind(rows.length,now,pubkey)];
  for(const [index,r] of (rows as Record<string,unknown>[]).entries()){
    const {id,ciphertext,nonce,deleted,updated_at}=r;
    if(typeof id!=='string'||!ID.test(id))return c.json({error:'bad id'},400);
    if(typeof ciphertext!=='string'||!B64.test(ciphertext)||ciphertext.length>MAX_NOTE_CIPHERTEXT)return c.json({error:'bad ciphertext'},400);
    if(typeof nonce!=='string'||!B64.test(nonce)||nonce.length!==32)return c.json({error:'bad nonce'},400);
    if(typeof updated_at!=='number'||!Number.isSafeInteger(updated_at)||updated_at<0)return c.json({error:'bad updated_at'},400);
    stmts.push(c.env.DB.prepare(`INSERT INTO notes(id,user_pubkey,ciphertext,nonce,deleted,updated_at,server_seq) VALUES(?1,?2,?3,?4,?5,?6,(SELECT seq FROM sync_sequence WHERE id=1)-?7) ON CONFLICT(id) DO UPDATE SET ciphertext=excluded.ciphertext,nonce=excluded.nonce,deleted=excluded.deleted,updated_at=excluded.updated_at,server_seq=excluded.server_seq WHERE notes.user_pubkey=excluded.user_pubkey AND excluded.updated_at>notes.updated_at`).bind(id,pubkey,ciphertext,nonce,deleted?1:0,updated_at,rows.length-1-index));
  }
  stmts.push(c.env.DB.prepare('SELECT seq FROM sync_sequence WHERE id=1'));
  const result=await c.env.DB.batch(stmts);
  const accepted=rows.filter((_,i)=>result[i+1].meta.changes===1).map(r=>r.id);
  return c.json({ok:true,server_seq:(result.at(-1)?.results[0] as {seq:number}).seq,accepted});
});

/** Upload an encrypted media object. The body streams straight into R2. */
app.put('/blobs/:id', async (c) => {
  const id = c.req.param('id');
  if (!ID.test(id)) return c.json({ error: 'bad id' }, 400);
  const size = Number(c.req.header('content-length'));
  if (!Number.isFinite(size) || size <= 0) return c.json({ error: 'content-length required' }, 411);
  if (size > Number(c.env.MAX_BLOB_BYTES)) return c.json({ error: 'too large' }, 413);

  const pubkey = c.get('pubkey');
  const existing = await c.env.DB.prepare('SELECT user_pubkey FROM blobs WHERE id = ?1').bind(id).first<{ user_pubkey: string }>();
  if (existing && existing.user_pubkey !== pubkey) return c.json({ error: 'id taken' }, 409);
  if (existing) return c.json({ ok: true }); // idempotent retry
  const used = await c.env.DB.prepare('SELECT COALESCE(SUM(size),0) AS used FROM blobs WHERE user_pubkey = ?1')
    .bind(pubkey).first<{ used: number }>();
  if ((used?.used ?? 0) + size > Number(c.env.MEDIA_QUOTA_BYTES)) return c.json({ error: 'quota exceeded' }, 413);

  await c.env.MEDIA.put(`${pubkey}/${id}`, c.req.raw.body!, {
    httpMetadata: { contentType: 'application/octet-stream' },
  });
  await c.env.DB.prepare('INSERT INTO blobs (id, user_pubkey, size, created_at) VALUES (?1, ?2, ?3, ?4)')
    .bind(id, pubkey, size, Date.now()).run();
  return c.json({ ok: true });
});

app.get('/blobs/:id', async (c) => {
  const id = c.req.param('id');
  if (!ID.test(id)) return c.json({ error: 'bad id' }, 400);
  const obj = await c.env.MEDIA.get(`${c.get('pubkey')}/${id}`);
  if (!obj) return c.json({ error: 'not found' }, 404);
  return new Response(obj.body, {
    headers: { 'content-type': 'application/octet-stream', 'content-length': String(obj.size), 'cache-control': 'private, max-age=31536000, immutable' },
  });
});

app.delete('/blobs/:id', async (c) => {
  const id = c.req.param('id');
  if (!ID.test(id)) return c.json({ error: 'bad id' }, 400);
  const pubkey = c.get('pubkey');
  await c.env.MEDIA.delete(`${pubkey}/${id}`);
  await c.env.DB.prepare('DELETE FROM blobs WHERE id = ?1 AND user_pubkey = ?2').bind(id, pubkey).run();
  return c.json({ ok: true });
});

app.route('/shares', shareOwnerRoutes());

// Workers AI pass-through (transcribe, analyze, embed, chat). Signed like everything else.
app.route('/ai', aiRoutes());

// HabitStack reminders (Web Push). The server stores opaque reminder ids and times, never habit names.
app.get('/push/key', (c) => c.json({ key: c.env.VAPID_PUBLIC ?? null }));
app.route('/push', pushRoutes());

app.get('/usage', async (c) => {
  const row = await c.env.DB.prepare('SELECT COALESCE(SUM(size),0) AS used, COUNT(*) AS count FROM blobs WHERE user_pubkey = ?1')
    .bind(c.get('pubkey')).first<{ used: number; count: number }>();
  return c.json({ used: row?.used ?? 0, count: row?.count ?? 0, quota: Number(c.env.MEDIA_QUOTA_BYTES) });
});

/** Erase the account: every ciphertext row and media object owned by this key. */
app.delete('/account', async (c) => {
  const pubkey = c.get('pubkey');
  await eraseShares(c.env, pubkey);
  let cursor: string | undefined;
  do {
    const list = await c.env.MEDIA.list({ prefix: `${pubkey}/`, cursor });
    if (list.objects.length) await c.env.MEDIA.delete(list.objects.map((o) => o.key));
    cursor = list.truncated ? list.cursor : undefined;
  } while (cursor);
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM notes WHERE user_pubkey = ?1').bind(pubkey),
    c.env.DB.prepare('DELETE FROM blobs WHERE user_pubkey = ?1').bind(pubkey),
    c.env.DB.prepare('DELETE FROM ai_usage WHERE user_pubkey = ?1').bind(pubkey),
    c.env.DB.prepare('DELETE FROM push_subs WHERE user_pubkey = ?1').bind(pubkey),
    c.env.DB.prepare('DELETE FROM push_times WHERE user_pubkey = ?1').bind(pubkey),
  ]);
  return c.json({ ok: true });
});

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: 'server error' }, 500);
});

export { app };
export const scheduled: ExportedHandlerScheduledHandler<Env> = async (_event, env, ctx) => {
  ctx.waitUntil(drainMail(env).catch(()=>console.error('mail outbox drain failed')));
  // Expired share links: checked every 10 minutes.
  if (new Date(_event.scheduledTime).getUTCMinutes() % 10 === 0) ctx.waitUntil(sweepShares(env).then((n) => { if (n) console.log('expired shares removed', n); }));
  if (!env.VAPID_PRIVATE) return;
  ctx.waitUntil(runReminders(env).then((r) => { if (r.sent) console.log('reminders sent', r); }));
};
export default {
  async fetch(req, env, ctx) {
    const early = await edgeRedirect(req, (r) => accessEmail(r, env)); if (early) return early;
    const url = new URL(req.url);
    const m = url.pathname.match(SHARE_PAGE);
    if (m && req.method === 'GET') {
      const index = await env.ASSETS.fetch(new Request(new URL('/index.html', url)));
      const html = await shareHtml(env, url.origin, m[1], await index.text());
      const headers = new Headers(index.headers);
      headers.set('content-type', 'text/html; charset=utf-8');
      headers.set('cache-control', 'no-store');
      headers.set('content-security-policy', SHARE_FRAME_CSP);
      headers.delete('x-frame-options');
      headers.delete('content-length');
      return new Response(html, { headers });
    }
    if ((url.pathname === '/login' || url.pathname === '/login/') && req.method === 'GET') { // the login page is part of the app
      const index = await env.ASSETS.fetch(new Request(new URL('/index.html', url)));
      const headers = new Headers(index.headers); headers.set('cache-control', 'no-store');
      return new Response(index.body, { status: 200, headers });
    }
    return app.fetch(req, env, ctx);
  },
  scheduled,
} satisfies ExportedHandler<Env>;
