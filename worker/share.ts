/**
 * Share links. The owner's phone encrypts one entry under a fresh random key and uploads it here;
 * the key travels only in the link's #fragment, so this server (and Cloudflare) can't read it.
 * Owner routes are signed like the rest of the API; the /s/ viewer routes are public.
 */
import { Hono } from 'hono';

export type ShareEnv = { DB: D1Database; MEDIA: R2Bucket; MAX_BLOB_BYTES: string; MEDIA_QUOTA_BYTES: string };
type Vars = { pubkey: string; body: Uint8Array };
type ShareRow = {
  id: string; user_pubkey: string; kind: string; ciphertext: string; nonce: string; media_count: number;
  media_size: number; preview: string | null; has_image: number; created_at: number; expires_at: number | null;
};

/** /s/:id pages: index.html plus link-preview tags; may be framed (embed code). */
export const SHARE_PAGE = /^\/s\/([A-Za-z0-9_-]{16,32})\/?$/;
export const SHARE_FRAME_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors *; form-action 'none'";

export const SHARE_ID = /^[A-Za-z0-9_-]{16,32}$/;
const B64 = /^[A-Za-z0-9+/=]+$/;
const KINDS = new Set(['journal', 'note', 'task']);
const MAX_SHARES = 500;
const MAX_MEDIA = 8;
const MAX_IMAGE = 400_000;
const MAX_CIPHERTEXT = 400_000;

const mediaKey = (id: string, n: number) => `shares/${id}/m${n}`;
const imageKey = (id: string) => `shares/${id}/preview`;
const live = (r: ShareRow | null, now = Date.now()): r is ShareRow => !!r && (r.expires_at == null || r.expires_at > now);

async function removeShare(env: ShareEnv, r: Pick<ShareRow, 'id' | 'media_count'>) {
  const keys = [imageKey(r.id), ...Array.from({ length: r.media_count }, (_, i) => mediaKey(r.id, i))];
  await env.MEDIA.delete(keys);
  await env.DB.prepare('DELETE FROM shares WHERE id = ?1').bind(r.id).run();
}

function cleanPreview(p: unknown) {
  if (!p || typeof p !== 'object') return null;
  const o = p as Record<string, unknown>;
  const t = typeof o.title === 'string' ? o.title.slice(0, 120) : '';
  const d = typeof o.desc === 'string' ? o.desc.slice(0, 300) : '';
  return t || d ? JSON.stringify({ title: t, desc: d }) : null;
}

/** Signed routes, mounted at /api/shares behind the signature middleware. */
export function shareOwnerRoutes() {
  const r = new Hono<{ Bindings: ShareEnv; Variables: Vars }>();

  r.get('/', async (c) => {
    const { results } = await c.env.DB.prepare(
      'SELECT id, kind, media_count, media_size, preview IS NOT NULL AS preview, created_at, expires_at FROM shares WHERE user_pubkey = ?1 ORDER BY created_at DESC',
    ).bind(c.get('pubkey')).all();
    return c.json({ shares: results });
  });

  r.post('/', async (c) => {
    let b: Record<string, unknown>;
    try { b = JSON.parse(new TextDecoder().decode(c.get('body'))); } catch { return c.json({ error: 'invalid json' }, 400); }
    const { id, kind, ciphertext, nonce, expiresAt, mediaCount } = b;
    if (typeof id !== 'string' || !SHARE_ID.test(id)) return c.json({ error: 'bad id' }, 400);
    if (typeof kind !== 'string' || !KINDS.has(kind)) return c.json({ error: 'bad kind' }, 400);
    if (typeof ciphertext !== 'string' || !B64.test(ciphertext) || ciphertext.length > MAX_CIPHERTEXT) return c.json({ error: 'bad ciphertext' }, 400);
    if (typeof nonce !== 'string' || !B64.test(nonce) || nonce.length !== 32) return c.json({ error: 'bad nonce' }, 400);
    const exp = expiresAt == null ? null : Number(expiresAt);
    if (exp != null && (!Number.isFinite(exp) || exp <= Date.now() || exp > Date.now() + 400 * 86400_000)) return c.json({ error: 'bad expiry' }, 400);
    const mc = Number(mediaCount ?? 0);
    if (!Number.isInteger(mc) || mc < 0 || mc > MAX_MEDIA) return c.json({ error: 'bad mediaCount' }, 400);
    const pubkey = c.get('pubkey');
    const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM shares WHERE user_pubkey = ?1').bind(pubkey).first<{ n: number }>();
    if ((n?.n ?? 0) >= MAX_SHARES) return c.json({ error: 'too many links; revoke some first' }, 429);
    const res = await c.env.DB.prepare(
      `INSERT INTO shares (id, user_pubkey, kind, ciphertext, nonce, media_count, preview, created_at, expires_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9) ON CONFLICT(id) DO NOTHING`,
    ).bind(id, pubkey, kind, ciphertext, nonce, mc, cleanPreview(b.preview), Date.now(), exp).run();
    if (!res.meta.changes) return c.json({ error: 'id taken' }, 409);
    return c.json({ ok: true });
  });

  // Encrypted media copies (n = 0..mediaCount-1) and the optional preview image: bodies stream to R2.
  r.put('/:id/:part', async (c) => {
    const { id, part } = c.req.param();
    const isImage = part === 'image';
    const n = isImage ? -1 : /^m[0-7]$/.test(part) ? Number(part.slice(1)) : NaN;
    if (!SHARE_ID.test(id) || Number.isNaN(n)) return c.json({ error: 'bad path' }, 400);
    const size = Number(c.req.header('content-length'));
    if (!Number.isFinite(size) || size <= 0) return c.json({ error: 'content-length required' }, 411);
    if (size > (isImage ? MAX_IMAGE : Number(c.env.MAX_BLOB_BYTES))) return c.json({ error: 'too large' }, 413);
    const pubkey = c.get('pubkey');
    const row = await c.env.DB.prepare('SELECT * FROM shares WHERE id = ?1').bind(id).first<ShareRow>();
    if (!row || row.user_pubkey !== pubkey) return c.json({ error: 'not found' }, 404);
    if (isImage && !row.preview) return c.json({ error: 'preview is off for this link' }, 400);
    if (!isImage && n >= row.media_count) return c.json({ error: 'bad part' }, 400);
    if (!isImage) {
      const used = await c.env.DB.prepare(
        'SELECT (SELECT COALESCE(SUM(size),0) FROM blobs WHERE user_pubkey = ?1) + (SELECT COALESCE(SUM(media_size),0) FROM shares WHERE user_pubkey = ?1) AS used',
      ).bind(pubkey).first<{ used: number }>();
      if ((used?.used ?? 0) + size > Number(c.env.MEDIA_QUOTA_BYTES)) return c.json({ error: 'quota exceeded' }, 413);
    }
    await c.env.MEDIA.put(isImage ? imageKey(id) : mediaKey(id, n), c.req.raw.body!, {
      httpMetadata: { contentType: isImage ? 'image/jpeg' : 'application/octet-stream' },
    });
    try {
      const updated=await (isImage
      ? c.env.DB.prepare('UPDATE shares SET has_image = 1 WHERE id = ?1').bind(id)
      : c.env.DB.prepare('UPDATE shares SET media_size = media_size + ?2 WHERE id = ?1').bind(id, size)).run();
      if(!updated.meta.changes){await c.env.MEDIA.delete(isImage?imageKey(id):mediaKey(id,n));return c.json({error:'Share removed'},410);}
    }catch(e){if(await c.env.DB.prepare('SELECT 1 FROM deleted_vaults WHERE pubkey=?1').bind(pubkey).first()){await c.env.MEDIA.delete(isImage?imageKey(id):mediaKey(id,n));return c.json({error:'Journal deleted'},410);}throw e;}
    return c.json({ ok: true });
  });

  r.delete('/:id', async (c) => {
    const id = c.req.param('id');
    if (!SHARE_ID.test(id)) return c.json({ error: 'bad id' }, 400);
    const row = await c.env.DB.prepare('SELECT id, media_count, user_pubkey FROM shares WHERE id = ?1').bind(id).first<ShareRow>();
    if (row && row.user_pubkey === c.get('pubkey')) await removeShare(c.env, row);
    return c.json({ ok: true }); // idempotent: revoking twice, or a link already expired, is fine
  });
  return r;
}

/** Public viewer routes, mounted at /api/s before the signature middleware. */
export function sharePublicRoutes() {
  const r = new Hono<{ Bindings: ShareEnv }>();
  const noStore = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
  r.get('/:id', async (c) => {
    const id = c.req.param('id');
    if (!SHARE_ID.test(id)) return c.json({ error: 'not found' }, 404, noStore);
    const row = await c.env.DB.prepare('SELECT * FROM shares WHERE id = ?1').bind(id).first<ShareRow>();
    if (!live(row)) return c.json({ error: 'This link has expired or was turned off.' }, 404, noStore);
    return c.json({
      kind: row.kind, ciphertext: row.ciphertext, nonce: row.nonce, mediaCount: row.media_count,
      createdAt: row.created_at, expiresAt: row.expires_at,
    }, 200, noStore);
  });
  r.get('/:id/:part', async (c) => {
    const { id, part } = c.req.param();
    const isImage = part === 'image';
    if (!SHARE_ID.test(id) || !(isImage || /^m[0-7]$/.test(part))) return c.json({ error: 'not found' }, 404);
    const row = await c.env.DB.prepare('SELECT id, expires_at, has_image FROM shares WHERE id = ?1').bind(id).first<ShareRow>();
    if (!live(row) || (isImage && !row.has_image)) return c.json({ error: 'not found' }, 404, noStore);
    const obj = await c.env.MEDIA.get(isImage ? imageKey(id) : mediaKey(id, Number(part.slice(1))));
    if (!obj) return c.json({ error: 'not found' }, 404, noStore);
    return new Response(obj.body, {
      headers: { 'content-type': isImage ? 'image/jpeg' : 'application/octet-stream', 'content-length': String(obj.size), 'cache-control': 'private, max-age=300', 'x-robots-tag': 'noindex' },
    });
  });
  return r;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
const KIND_WORD: Record<string, string> = { journal: 'A journal entry', note: 'A note', task: 'A to-do list' };

/**
 * The /s/:id page: index.html with link-preview tags. Without "Show preview" the tags say only
 * what kind of thing it is; the words stay encrypted.
 */
export async function shareHtml(env: ShareEnv, origin: string, id: string, indexHtml: string) {
  const row = SHARE_ID.test(id) ? await env.DB.prepare('SELECT * FROM shares WHERE id = ?1').bind(id).first<ShareRow>() : null;
  let title = 'seouk26 — a.journal.loop', desc = 'This link has expired or was turned off.', image = '';
  if (live(row)) {
    const p = row.preview ? JSON.parse(row.preview) as { title?: string; desc?: string } : null;
    const what = row.media_count ? (row.kind === 'journal' ? 'A voice or video log' : KIND_WORD[row.kind]) : KIND_WORD[row.kind];
    title = p?.title || `${what ?? 'An entry'} on seouk26`;
    desc = p?.desc || 'Shared privately from seouk26 — a.journal.loop. Only people with this link can open it.';
    if (row.has_image) image = `${origin}/api/s/${id}/image`;
  }
  const tags = [
    `<meta property="og:type" content="article">`,
    `<meta property="og:site_name" content="seouk26">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    `<meta name="description" content="${esc(desc)}">`,
    `<meta name="robots" content="noindex">`,
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`,
    `<meta name="twitter:title" content="${esc(title)}">`,
    `<meta name="twitter:description" content="${esc(desc)}">`,
    image ? `<meta property="og:image" content="${esc(image)}"><meta name="twitter:image" content="${esc(image)}">` : '',
  ].join('');
  return indexHtml
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
    .replace('</head>', `${tags}</head>`);
}

/** Hourly-ish cleanup of expired links (called from the minute cron). */
export async function sweepShares(env: ShareEnv) {
  const { results } = await env.DB.prepare('SELECT id, media_count FROM shares WHERE expires_at IS NOT NULL AND expires_at <= ?1 LIMIT 50')
    .bind(Date.now()).all<ShareRow>();
  for (const r of results) await removeShare(env, r);
  return results.length;
}

export async function eraseShares(env: ShareEnv, pubkey: string) {
  const { results } = await env.DB.prepare('SELECT id, media_count FROM shares WHERE user_pubkey = ?1').bind(pubkey).all<ShareRow>();
  for (const r of results) await removeShare(env, r);
}
