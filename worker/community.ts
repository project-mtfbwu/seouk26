/**
 * Community: open to every member and moderated by the owner. Only what a person chooses to
 * share lands here (posts, check-ins, comments, their public profile). It is readable by the
 * server on purpose, so it can be moderated. Journals stay end-to-end encrypted elsewhere.
 *
 * Mounted at /api/c behind the signed-request and member gate in index.ts.
 * People are identified by uid = HMAC(e-mail) (accountId), never by e-mail.
 */
import { Hono, type Context } from 'hono';
import { accessEmail, accountId, type AccountEnv } from './account';
import { ownersOf } from './members';
import { sendToUser, type PushEnv } from './push';

export type CommunityEnv = AccountEnv & PushEnv & {
  DB: D1Database;
  MEDIA: R2Bucket;
  AI?: { run(model: string, input: unknown): Promise<unknown> };
};
type Vars = { pubkey: string; body: Uint8Array };
type C = Context<{ Bindings: CommunityEnv; Variables: Vars }>;

export const HANDLE = /^[a-z0-9_]{3,20}$/;
const RESERVED = new Set(['admin', 'owner', 'mod', 'moderator', 'seouk26', 'support', 'help', 'team', 'staff', 'everyone', 'me', 'system', 'auto']);
const ID = /^[A-Za-z0-9_-]{8,64}$/;
const ABOUT_KEYS = ['age', 'sex', 'city', 'working', 'pronouns'] as const;
const MAX_MEDIA = 60_000_000;
const MEDIA_QUOTA = 2_000_000_000;
const GUARD = '@cf/meta/llama-guard-3-8b';

const dec = new TextDecoder();
const body = <T,>(c: C): T | null => { try { return JSON.parse(dec.decode(c.get('body'))) as T; } catch { return null; } };
const str = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const rid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 20);

interface Me { uid: string; email: string | null; owner: boolean }
async function who(c: C): Promise<Me | null> {
  const email = await accessEmail(c.req.raw, c.env);
  if (email) return { uid: accountId(c.env, email).slice(0, 40), email, owner: ownersOf(c.env).includes(email) };
  if (c.env.ACCESS_DEV === '1') return { uid: 'dev' + c.get('pubkey').slice(0, 37), email: null, owner: false };
  return null;
}

type ProfileRow = { uid: string; pubkey: string; handle: string; name: string; bio: string; about: string; photo: string | null; status: string; created_at: number };
const profileOf = (env: CommunityEnv, uid: string) => env.DB.prepare('SELECT * FROM profiles WHERE uid = ?1').bind(uid).first<ProfileRow>();
const publicProfile = (p: ProfileRow) => ({ handle: p.handle, name: p.name, bio: p.bio, about: safeJson(p.about, {}), photo: p.photo, suspended: p.status !== 'active' || undefined, since: p.created_at });
function safeJson<T>(s: string | null | undefined, d: T): T { try { return s ? JSON.parse(s) as T : d; } catch { return d; } }

/** Hidden from each other: either one blocked the other. */
const NOT_BLOCKED = (col: string) => `${col} NOT IN (SELECT blocked FROM blocks WHERE uid = ?1) AND ${col} NOT IN (SELECT uid FROM blocks WHERE blocked = ?1)`;

async function notify(c: C, to: string, kind: 'boost' | 'comment' | 'follow' | 'join', actor: string, postId: string | null, text: string) {
  if (to === actor) return;
  const blocked = await c.env.DB.prepare('SELECT 1 FROM blocks WHERE (uid = ?1 AND blocked = ?2) OR (uid = ?2 AND blocked = ?1)').bind(to, actor).first();
  if (blocked) return;
  await c.env.DB.prepare('INSERT INTO notices (uid, kind, actor, post_id, at) VALUES (?1, ?2, ?3, ?4, ?5)').bind(to, kind, actor, postId, Date.now()).run();
  const target = await c.env.DB.prepare('SELECT pubkey FROM profiles WHERE uid = ?1').bind(to).first<{ pubkey: string }>();
  if (!target || !c.env.VAPID_PRIVATE) return;
  const url = postId ? `/#/community/post/${postId}` : '/#/community/notices';
  const send = sendToUser(c.env, target.pubkey, { c: { title: 'seouk26 community', body: text, url } }).catch(() => 0);
  try { c.executionCtx.waitUntil(send); } catch { await send; }
}

/** The safety check: Llama Guard reads the text; anything unsafe is hidden and goes to the owner. */
async function screen(c: C, target: 'post' | 'comment', id: string, text: string) {
  if (!c.env.AI || !text.trim()) return;
  const run = (async () => {
    try {
      const r = await c.env.AI!.run(GUARD, { messages: [{ role: 'user', content: text.slice(0, 4000) }] }) as { response?: unknown };
      const res = r.response;
      let unsafe = false; let cats = '';
      if (typeof res === 'string') { unsafe = /^\s*unsafe/i.test(res); cats = res.replace(/^\s*unsafe\s*/i, '').trim(); }
      else if (res && typeof res === 'object') { const o = res as { safe?: boolean; categories?: string[] }; unsafe = o.safe === false; cats = (o.categories ?? []).join(','); }
      if (!unsafe) return;
      const table = target === 'post' ? 'posts' : 'comments';
      await c.env.DB.batch([
        c.env.DB.prepare(`UPDATE ${table} SET hidden = 1, flagged = ?2 WHERE id = ?1`).bind(id, cats || 'unsafe'),
        c.env.DB.prepare('INSERT INTO reports (id, by_uid, target, target_id, reason, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)').bind(rid(), 'auto', target, id, `Safety check: ${cats || 'unsafe'}`, Date.now()),
      ]);
    } catch (e) { console.warn('safety check failed', String(e)); }
  })();
  try { c.executionCtx.waitUntil(run); } catch { await run; }
}

const FEED_COLS = `p.id, p.uid, p.kind, p.text, p.meta, p.media, p.group_id, p.day, p.created_at, p.hidden,
  pr.handle, pr.name, pr.photo,
  (SELECT COUNT(*) FROM boosts b WHERE b.post_id = p.id) AS boosts,
  EXISTS (SELECT 1 FROM boosts b WHERE b.post_id = p.id AND b.uid = ?1) AS boosted,
  (SELECT COUNT(*) FROM comments cm WHERE cm.post_id = p.id AND cm.hidden = 0) AS comments,
  (SELECT g.title FROM groups g WHERE g.id = p.group_id) AS group_title`;
type FeedRow = { id: string; uid: string; kind: string; text: string; meta: string; media: string; group_id: string | null; day: string | null; created_at: number; hidden: number; handle: string; name: string; photo: string | null; boosts: number; boosted: number; comments: number; group_title: string | null };
const shapePost = (r: FeedRow, me: string) => ({
  id: r.id, kind: r.kind, text: r.text, meta: safeJson(r.meta, {}), media: safeJson(r.media, []), group: r.group_id ? { id: r.group_id, title: r.group_title ?? '' } : null,
  day: r.day, at: r.created_at, hidden: !!r.hidden || undefined, mine: r.uid === me || undefined,
  by: { handle: r.handle, name: r.name, photo: r.photo }, boosts: r.boosts, boosted: !!r.boosted, comments: r.comments,
});
/** Others see a post only if it isn't hidden and its author isn't suspended; authors always see their own. */
const VISIBLE = `(p.uid = ?1 OR (p.hidden = 0 AND pr.status = 'active')) AND ${NOT_BLOCKED('p.uid')}`;

async function deletePost(env: CommunityEnv, id: string) {
  const p = await env.DB.prepare('SELECT media FROM posts WHERE id = ?1').bind(id).first<{ media: string }>();
  if (!p) return;
  const media = safeJson<{ id: string }[]>(p.media, []);
  for (const m of media) { await env.MEDIA.delete(`c/${m.id}`).catch(() => {}); }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM posts WHERE id = ?1').bind(id),
    env.DB.prepare('DELETE FROM boosts WHERE post_id = ?1').bind(id),
    env.DB.prepare('DELETE FROM comments WHERE post_id = ?1').bind(id),
    env.DB.prepare('DELETE FROM notices WHERE post_id = ?1').bind(id),
    ...media.map((m) => env.DB.prepare('DELETE FROM cmedia WHERE id = ?1').bind(m.id)),
  ]);
}

export function communityRoutes() {
  const r = new Hono<{ Bindings: CommunityEnv; Variables: Vars }>();
  const meOf = new WeakMap<Request, Me>();

  r.use('*', async (c, next) => {
    const me = await who(c);
    if (!me) return c.json({ error: 'not signed in' }, 401);
    meOf.set(c.req.raw, me);
    await next();
  });
  const me = (c: C) => meOf.get(c.req.raw)!;
  /** Most actions need a profile, and a suspended person can read but not post. */
  const actor = async (c: C) => {
    const m = me(c); const p = await profileOf(c.env, m.uid);
    if (!p) return { error: c.json({ error: 'Set up your profile first.', profile: true }, 409) };
    if (p.status !== 'active') return { error: c.json({ error: 'Your community access is paused by the moderator.' }, 403) };
    if (p.pubkey !== c.get('pubkey')) await c.env.DB.prepare('UPDATE profiles SET pubkey = ?2 WHERE uid = ?1').bind(m.uid, c.get('pubkey')).run();
    return { m, p };
  };

  // ---- profile ------------------------------------------------------------------------------
  r.get('/me', async (c) => {
    const m = me(c); const p = await profileOf(c.env, m.uid);
    if (p && p.pubkey !== c.get('pubkey')) await c.env.DB.prepare('UPDATE profiles SET pubkey = ?2 WHERE uid = ?1').bind(m.uid, c.get('pubkey')).run();
    const counts = p ? await c.env.DB.prepare(`SELECT (SELECT COUNT(*) FROM follows WHERE follows = ?1) AS followers, (SELECT COUNT(*) FROM follows WHERE uid = ?1) AS following,
      (SELECT COUNT(*) FROM notices WHERE uid = ?1 AND seen = 0) AS unseen`).bind(m.uid).first<{ followers: number; following: number; unseen: number }>() : null;
    return c.json({ profile: p ? publicProfile(p) : null, owner: m.owner, counts });
  });

  r.post('/me', async (c) => {
    const m = me(c);
    const b = body<{ handle?: string; name?: string; bio?: string; about?: Record<string, unknown>; photo?: string | null }>(c);
    if (!b) return c.json({ error: 'bad request' }, 400);
    const handle = str(b.handle, 30).toLowerCase().replace(/^@/, '');
    if (!HANDLE.test(handle)) return c.json({ error: 'Handle: 3–20 letters, numbers or _' }, 400);
    if (RESERVED.has(handle)) return c.json({ error: 'That handle is taken.' }, 409);
    const taken = await c.env.DB.prepare('SELECT uid FROM profiles WHERE handle = ?1').bind(handle).first<{ uid: string }>();
    if (taken && taken.uid !== m.uid) return c.json({ error: 'That handle is taken.' }, 409);
    const about: Record<string, string> = {};
    for (const k of ABOUT_KEYS) { const v = str(b.about?.[k], 80); if (v) about[k] = v; }
    const photo = b.photo && ID.test(b.photo) ? b.photo : null;
    if (photo) {
      const own = await c.env.DB.prepare('SELECT 1 FROM cmedia WHERE id = ?1 AND uid = ?2').bind(photo, m.uid).first();
      if (!own) return c.json({ error: 'photo not found' }, 400);
    }
    const now = Date.now();
    const old = await profileOf(c.env, m.uid);
    if (old?.status === 'suspended') return c.json({ error: 'Your community access is paused by the moderator.' }, 403);
    await c.env.DB.prepare(`INSERT INTO profiles (uid, pubkey, handle, name, bio, about, photo, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
      ON CONFLICT (uid) DO UPDATE SET pubkey = ?2, handle = ?3, name = ?4, bio = ?5, about = ?6, photo = ?7, updated_at = ?8`)
      .bind(m.uid, c.get('pubkey'), handle, str(b.name, 60), str(b.bio, 300), JSON.stringify(about), photo, now).run();
    if (old?.photo && old.photo !== photo) { await c.env.MEDIA.delete(`c/${old.photo}`).catch(() => {}); await c.env.DB.prepare('DELETE FROM cmedia WHERE id = ?1').bind(old.photo).run(); }
    const text = [str(b.name, 60), str(b.bio, 300), about.working ?? ''].join('\n');
    if (text.trim()) await screenProfile(c, m.uid, text);
    return c.json({ profile: publicProfile((await profileOf(c.env, m.uid))!) });
  });

  async function screenProfile(c: C, uid: string, text: string) {
    if (!c.env.AI) return;
    const run = (async () => {
      try {
        const r = await c.env.AI!.run(GUARD, { messages: [{ role: 'user', content: text }] }) as { response?: unknown };
        const res = r.response; const unsafe = typeof res === 'string' ? /^\s*unsafe/i.test(res) : (res as { safe?: boolean } | undefined)?.safe === false;
        if (unsafe) await c.env.DB.prepare('INSERT INTO reports (id, by_uid, target, target_id, reason, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)').bind(rid(), 'auto', 'person', uid, 'Safety check: profile text', Date.now()).run();
      } catch { /* the owner can still review by hand */ }
    })();
    try { c.executionCtx.waitUntil(run); } catch { await run; }
  }

  r.get('/handle/:h', async (c) => {
    const h = c.req.param('h').toLowerCase();
    if (!HANDLE.test(h) || RESERVED.has(h)) return c.json({ free: false });
    const row = await c.env.DB.prepare('SELECT uid FROM profiles WHERE handle = ?1').bind(h).first<{ uid: string }>();
    return c.json({ free: !row || row.uid === me(c).uid });
  });

  /** Leave the community: everything I shared here is deleted. My journal is untouched. */
  r.delete('/me', async (c) => {
    const m = me(c);
    const { results: mine } = await c.env.DB.prepare('SELECT id FROM posts WHERE uid = ?1').bind(m.uid).all<{ id: string }>();
    for (const p of mine) await deletePost(c.env, p.id);
    const { results: media } = await c.env.DB.prepare('SELECT id FROM cmedia WHERE uid = ?1').bind(m.uid).all<{ id: string }>();
    for (const x of media) await c.env.MEDIA.delete(`c/${x.id}`).catch(() => {});
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM cmedia WHERE uid = ?1').bind(m.uid),
      c.env.DB.prepare('DELETE FROM comments WHERE uid = ?1').bind(m.uid),
      c.env.DB.prepare('DELETE FROM boosts WHERE uid = ?1').bind(m.uid),
      c.env.DB.prepare('DELETE FROM follows WHERE uid = ?1 OR follows = ?1').bind(m.uid),
      c.env.DB.prepare('DELETE FROM group_members WHERE uid = ?1').bind(m.uid),
      c.env.DB.prepare('DELETE FROM notices WHERE uid = ?1 OR actor = ?1').bind(m.uid),
      c.env.DB.prepare("DELETE FROM profiles WHERE uid = ?1 AND status = 'active'").bind(m.uid),
    ]);
    return c.json({ ok: true });
  });

  // ---- people ---------------------------------------------------------------------------------
  r.get('/people', async (c) => {
    const m = me(c);
    const q = str(c.req.query('q'), 40).toLowerCase().replace(/^@/, '').replace(/[\\%_]/g, (ch) => '\\' + ch);
    const { results } = await c.env.DB.prepare(`SELECT pr.*, EXISTS (SELECT 1 FROM follows f WHERE f.uid = ?1 AND f.follows = pr.uid) AS followed,
        EXISTS (SELECT 1 FROM follows f WHERE f.uid = pr.uid AND f.follows = ?1) AS follows_me
      FROM profiles pr WHERE pr.uid != ?1 AND pr.status = 'active' AND ${NOT_BLOCKED('pr.uid')}
        AND (?2 = '' OR pr.handle LIKE ?2 || '%' ESCAPE '\\' OR lower(pr.name) LIKE '%' || ?2 || '%' ESCAPE '\\')
      ORDER BY followed DESC, pr.updated_at DESC LIMIT 50`).bind(m.uid, q).all<ProfileRow & { followed: number; follows_me: number }>();
    return c.json({ people: results.map((p) => ({ ...publicProfile(p), followed: !!p.followed, followsMe: !!p.follows_me })) });
  });

  r.get('/people/:h', async (c) => {
    const m = me(c);
    const h = c.req.param('h').toLowerCase().replace(/^@/, '');
    const p = await c.env.DB.prepare('SELECT * FROM profiles WHERE handle = ?1').bind(h).first<ProfileRow>();
    if (!p || (p.uid !== m.uid && p.status !== 'active' && !m.owner)) return c.json({ error: 'not found' }, 404);
    const blocked = await c.env.DB.prepare('SELECT uid FROM blocks WHERE (uid = ?1 AND blocked = ?2) OR (uid = ?2 AND blocked = ?1)').bind(m.uid, p.uid).first<{ uid: string }>();
    if (blocked && blocked.uid !== m.uid) return c.json({ error: 'not found' }, 404);
    const s = await c.env.DB.prepare(`SELECT (SELECT COUNT(*) FROM follows WHERE follows = ?1) AS followers, (SELECT COUNT(*) FROM follows WHERE uid = ?1) AS following,
        EXISTS (SELECT 1 FROM follows WHERE uid = ?2 AND follows = ?1) AS followed,
        (SELECT COUNT(*) FROM posts WHERE uid = ?1 AND kind = 'checkin' AND created_at > ?3) AS checkins_week`).bind(p.uid, m.uid, Date.now() - 7 * 864e5)
      .first<{ followers: number; following: number; followed: number; checkins_week: number }>();
    const { results: groups } = await c.env.DB.prepare('SELECT g.id, g.title, g.icon FROM group_members gm JOIN groups g ON g.id = gm.group_id WHERE gm.uid = ?1 AND g.ended = 0').bind(p.uid).all();
    return c.json({ profile: { ...publicProfile(p), followers: s?.followers ?? 0, following: s?.following ?? 0, followed: !!s?.followed, checkinsWeek: s?.checkins_week ?? 0, me: p.uid === m.uid || undefined, blocked: !!blocked || undefined, groups } });
  });

  r.post('/follow', async (c) => {
    const a = await actor(c); if ('error' in a) return a.error;
    const b = body<{ handle?: string; on?: boolean }>(c);
    const t = await c.env.DB.prepare("SELECT uid, handle FROM profiles WHERE handle = ?1 AND status = 'active'").bind(str(b?.handle, 30).toLowerCase().replace(/^@/, '')).first<{ uid: string; handle: string }>();
    if (!t || t.uid === a.m.uid) return c.json({ error: 'not found' }, 404);
    if (b?.on === false) await c.env.DB.prepare('DELETE FROM follows WHERE uid = ?1 AND follows = ?2').bind(a.m.uid, t.uid).run();
    else {
      const r2 = await c.env.DB.prepare('INSERT OR IGNORE INTO follows (uid, follows, at) VALUES (?1, ?2, ?3)').bind(a.m.uid, t.uid, Date.now()).run();
      if (r2.meta.changes) await notify(c, t.uid, 'follow', a.m.uid, null, `@${a.p.handle} started following you`);
    }
    return c.json({ ok: true });
  });

  r.post('/block', async (c) => {
    const m = me(c);
    const b = body<{ handle?: string; on?: boolean }>(c);
    const t = await c.env.DB.prepare('SELECT uid FROM profiles WHERE handle = ?1').bind(str(b?.handle, 30).toLowerCase().replace(/^@/, '')).first<{ uid: string }>();
    if (!t || t.uid === m.uid) return c.json({ error: 'not found' }, 404);
    if (b?.on === false) await c.env.DB.prepare('DELETE FROM blocks WHERE uid = ?1 AND blocked = ?2').bind(m.uid, t.uid).run();
    else await c.env.DB.batch([
      c.env.DB.prepare('INSERT OR IGNORE INTO blocks (uid, blocked, at) VALUES (?1, ?2, ?3)').bind(m.uid, t.uid, Date.now()),
      c.env.DB.prepare('DELETE FROM follows WHERE (uid = ?1 AND follows = ?2) OR (uid = ?2 AND follows = ?1)').bind(m.uid, t.uid),
    ]);
    return c.json({ ok: true });
  });

  r.post('/report', async (c) => {
    const m = me(c);
    const b = body<{ target?: string; id?: string; reason?: string }>(c);
    const target = ['post', 'comment', 'person'].includes(String(b?.target)) ? String(b!.target) : '';
    const id = str(b?.id, 64);
    if (!target || !id) return c.json({ error: 'bad request' }, 400);
    let targetId = id;
    if (target === 'person') {
      const t = await c.env.DB.prepare('SELECT uid FROM profiles WHERE handle = ?1').bind(id.toLowerCase().replace(/^@/, '')).first<{ uid: string }>();
      if (!t) return c.json({ error: 'not found' }, 404);
      targetId = t.uid;
    }
    const dup = await c.env.DB.prepare("SELECT 1 FROM reports WHERE by_uid = ?1 AND target_id = ?2 AND status = 'open'").bind(m.uid, targetId).first();
    if (!dup) await c.env.DB.prepare('INSERT INTO reports (id, by_uid, target, target_id, reason, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)').bind(rid(), m.uid, target, targetId, str(b?.reason, 300), Date.now()).run();
    return c.json({ ok: true });
  });

  // ---- media (plain, shared on purpose) -------------------------------------------------------
  r.put('/media/:id', async (c) => {
    // a profile photo is uploaded before the profile exists, so only a paused member is refused here
    const prof = await profileOf(c.env, me(c).uid);
    if (prof && prof.status !== 'active') return c.json({ error: 'Your community access is paused by the moderator.' }, 403);
    const a = { m: me(c) };
    const id = c.req.param('id');
    if (!ID.test(id)) return c.json({ error: 'bad id' }, 400);
    const mime = (c.req.header('x-mime') ?? '').toLowerCase();
    if (!/^(image\/(jpeg|png|webp)|video\/(mp4|webm|quicktime)|audio\/(mp4|webm|mpeg|ogg|aac|x-m4a))(;.*)?$/.test(mime)) return c.json({ error: 'type not allowed' }, 415);
    const len = Number(c.req.header('content-length') ?? 0);
    if (!len || len > MAX_MEDIA) return c.json({ error: 'too large' }, 413);
    const used = await c.env.DB.prepare('SELECT COALESCE(SUM(size), 0) AS s FROM cmedia WHERE uid = ?1').bind(a.m.uid).first<{ s: number }>();
    if ((used?.s ?? 0) + len > MEDIA_QUOTA) return c.json({ error: 'community storage full' }, 413);
    const exists = await c.env.DB.prepare('SELECT uid FROM cmedia WHERE id = ?1').bind(id).first<{ uid: string }>();
    if (exists && exists.uid !== a.m.uid) return c.json({ error: 'taken' }, 409);
    if (!c.req.raw.body) return c.json({ error: 'empty' }, 400);
    const obj = await c.env.MEDIA.put(`c/${id}`, c.req.raw.body, { httpMetadata: { contentType: mime.split(';')[0] } });
    if (!obj || obj.size > MAX_MEDIA) { await c.env.MEDIA.delete(`c/${id}`); return c.json({ error: 'too large' }, 413); }
    await c.env.DB.prepare('INSERT OR REPLACE INTO cmedia (id, uid, mime, size, created_at) VALUES (?1, ?2, ?3, ?4, ?5)').bind(id, a.m.uid, mime.split(';')[0], obj.size, Date.now()).run();
    return c.json({ ok: true, size: obj.size });
  });

  r.get('/media/:id', async (c) => {
    const id = c.req.param('id');
    if (!ID.test(id)) return c.json({ error: 'bad id' }, 400);
    const row = await c.env.DB.prepare('SELECT uid, mime FROM cmedia WHERE id = ?1').bind(id).first<{ uid: string; mime: string }>();
    if (!row) return c.json({ error: 'not found' }, 404);
    const m = me(c);
    if (row.uid !== m.uid && !m.owner) {
      const blocked = await c.env.DB.prepare('SELECT 1 FROM blocks WHERE (uid = ?1 AND blocked = ?2) OR (uid = ?2 AND blocked = ?1)').bind(m.uid, row.uid).first();
      if (blocked) return c.json({ error: 'not found' }, 404);
    }
    const obj = await c.env.MEDIA.get(`c/${id}`);
    if (!obj) return c.json({ error: 'not found' }, 404);
    return new Response(obj.body, { headers: { 'content-type': row.mime, 'content-length': String(obj.size), 'cache-control': 'private, max-age=86400' } });
  });

  // ---- posts ----------------------------------------------------------------------------------
  r.get('/feed', async (c) => {
    const m = me(c);
    const scope = c.req.query('scope') ?? 'following';
    const before = Number(c.req.query('before')) || Date.now() + 60_000;
    const limit = Math.min(Number(c.req.query('limit')) || 20, 50);
    let where = '';
    const binds: unknown[] = [m.uid, before, limit];
    if (scope === 'following') where = 'AND (p.uid = ?1 OR p.uid IN (SELECT follows FROM follows WHERE uid = ?1) OR p.group_id IN (SELECT group_id FROM group_members WHERE uid = ?1))';
    else if (scope.startsWith('user:')) { where = 'AND pr.handle = ?4'; binds.push(scope.slice(5).toLowerCase()); }
    else if (scope.startsWith('group:')) { where = 'AND p.group_id = ?4'; binds.push(scope.slice(6)); }
    else if (scope !== 'everyone') return c.json({ error: 'bad scope' }, 400);
    const { results } = await c.env.DB.prepare(`SELECT ${FEED_COLS} FROM posts p JOIN profiles pr ON pr.uid = p.uid
      WHERE p.created_at < ?2 AND ${VISIBLE} ${where} ORDER BY p.created_at DESC LIMIT ?3`).bind(...binds).all<FeedRow>();
    return c.json({ posts: results.map((x) => shapePost(x, m.uid)) });
  });

  r.post('/posts', async (c) => {
    const a = await actor(c); if ('error' in a) return a.error;
    const b = body<{ kind?: string; text?: string; meta?: Record<string, unknown>; media?: { id: string; kind: string; mime: string; w?: number; h?: number; dur?: number }[]; group?: string; cid?: string; day?: string }>(c);
    const kind = b?.kind === 'checkin' ? 'checkin' : 'post';
    const text = str(b?.text, 2000);
    const day = /^\d{4}-\d{2}-\d{2}$/.test(String(b?.day)) ? String(b!.day) : null;
    const media = (Array.isArray(b?.media) ? b!.media : []).slice(0, 4).filter((x) => ID.test(String(x?.id)) && ['image', 'video', 'audio'].includes(String(x?.kind)))
      .map((x) => ({ id: x.id, kind: x.kind, mime: str(x.mime, 60), w: Number(x.w) || undefined, h: Number(x.h) || undefined, dur: Number(x.dur) || undefined }));
    for (const x of media) {
      const own = await c.env.DB.prepare('SELECT 1 FROM cmedia WHERE id = ?1 AND uid = ?2').bind(x.id, a.m.uid).first();
      if (!own) return c.json({ error: 'media not uploaded' }, 400);
    }
    let meta: Record<string, unknown> = {};
    if (kind === 'checkin') {
      if (!day) return c.json({ error: 'day required' }, 400);
      meta = { habit: str(b?.meta?.habit, 80), icon: str(b?.meta?.icon, 8), minutes: Math.max(0, Math.min(Number(b?.meta?.minutes) || 0, 1440)), streak: Math.max(0, Math.min(Number(b?.meta?.streak) || 0, 10000)), steps: Math.max(0, Math.min(Number(b?.meta?.steps) || 0, 100)) };
      if (!meta.habit) return c.json({ error: 'habit required' }, 400);
    } else if (!text && !media.length) return c.json({ error: 'empty post' }, 400);
    let group: string | null = null;
    if (b?.group) {
      const g = await c.env.DB.prepare('SELECT 1 FROM group_members WHERE group_id = ?1 AND uid = ?2').bind(str(b.group, 40), a.m.uid).first();
      if (!g) return c.json({ error: 'not in that group' }, 403);
      group = str(b.group, 40);
    }
    const cid = str(b?.cid, 64);
    const id = cid && ID.test(cid) ? `${a.m.uid.slice(0, 10)}-${cid}`.slice(0, 64) : rid();
    const now = Date.now();
    const res = await c.env.DB.prepare(`INSERT INTO posts (id, uid, kind, text, meta, media, group_id, day, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
      ON CONFLICT (id) DO UPDATE SET text = ?4, meta = ?5, group_id = ?7 WHERE posts.uid = ?2`)
      .bind(id, a.m.uid, kind, text, JSON.stringify(meta), JSON.stringify(media), group, day, now).run();
    if (!res.meta.changes) return c.json({ error: 'conflict' }, 409);
    await screen(c, 'post', id, text);
    return c.json({ id });
  });

  r.get('/posts/:id', async (c) => {
    const m = me(c);
    const row = await c.env.DB.prepare(`SELECT ${FEED_COLS} FROM posts p JOIN profiles pr ON pr.uid = p.uid WHERE p.id = ?2 AND (${VISIBLE} OR ?3 = 1)`)
      .bind(m.uid, c.req.param('id'), m.owner ? 1 : 0).first<FeedRow>();
    if (!row) return c.json({ error: 'not found' }, 404);
    const { results } = await c.env.DB.prepare(`SELECT cm.id, cm.uid, cm.text, cm.created_at, cm.hidden, pr.handle, pr.name, pr.photo FROM comments cm JOIN profiles pr ON pr.uid = cm.uid
      WHERE cm.post_id = ?2 AND (cm.uid = ?1 OR (cm.hidden = 0 AND pr.status = 'active')) AND ${NOT_BLOCKED('cm.uid')} ORDER BY cm.created_at`).bind(m.uid, row.id)
      .all<{ id: string; uid: string; text: string; created_at: number; hidden: number; handle: string; name: string; photo: string | null }>();
    const { results: boosters } = await c.env.DB.prepare(`SELECT pr.handle, pr.name, pr.photo FROM boosts b JOIN profiles pr ON pr.uid = b.uid WHERE b.post_id = ?2 AND pr.status = 'active' AND ${NOT_BLOCKED('b.uid')} ORDER BY b.at DESC LIMIT 30`).bind(m.uid, row.id).all();
    return c.json({
      post: shapePost(row, m.uid), boosters,
      comments: results.map((x) => ({ id: x.id, text: x.text, at: x.created_at, hidden: !!x.hidden || undefined, mine: x.uid === m.uid || undefined, by: { handle: x.handle, name: x.name, photo: x.photo } })),
    });
  });

  r.delete('/posts/:id', async (c) => {
    const m = me(c);
    const p = await c.env.DB.prepare('SELECT uid FROM posts WHERE id = ?1').bind(c.req.param('id')).first<{ uid: string }>();
    if (!p) return c.json({ ok: true });
    if (p.uid !== m.uid && !m.owner) return c.json({ error: 'not yours' }, 403);
    await deletePost(c.env, c.req.param('id'));
    return c.json({ ok: true });
  });

  /** Undo today's check-in (the client knows only its own cid). */
  r.delete('/checkins/:cid', async (c) => {
    const m = me(c);
    const cid = c.req.param('cid');
    if (!ID.test(cid)) return c.json({ error: 'bad id' }, 400);
    await deletePost(c.env, `${m.uid.slice(0, 10)}-${cid}`.slice(0, 64));
    return c.json({ ok: true });
  });

  r.post('/posts/:id/boost', async (c) => {
    const a = await actor(c); if ('error' in a) return a.error;
    const id = c.req.param('id');
    const p = await c.env.DB.prepare(`SELECT p.uid, p.kind, p.meta, p.text FROM posts p JOIN profiles pr ON pr.uid = p.uid WHERE p.id = ?2 AND ${VISIBLE}`).bind(a.m.uid, id).first<{ uid: string; kind: string; meta: string; text: string }>();
    if (!p) return c.json({ error: 'not found' }, 404);
    const on = body<{ on?: boolean }>(c)?.on !== false;
    if (!on) await c.env.DB.prepare('DELETE FROM boosts WHERE post_id = ?1 AND uid = ?2').bind(id, a.m.uid).run();
    else {
      const r2 = await c.env.DB.prepare('INSERT OR IGNORE INTO boosts (post_id, uid, at) VALUES (?1, ?2, ?3)').bind(id, a.m.uid, Date.now()).run();
      const what = p.kind === 'checkin' ? `your ${safeJson<{ habit?: string }>(p.meta, {}).habit ?? ''} check-in` : 'your post';
      if (r2.meta.changes) await notify(c, p.uid, 'boost', a.m.uid, id, `@${a.p.handle} boosted ${what}`);
    }
    const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM boosts WHERE post_id = ?1').bind(id).first<{ n: number }>();
    return c.json({ boosts: n?.n ?? 0, boosted: on });
  });

  r.post('/posts/:id/comments', async (c) => {
    const a = await actor(c); if ('error' in a) return a.error;
    const id = c.req.param('id');
    const p = await c.env.DB.prepare(`SELECT p.uid FROM posts p JOIN profiles pr ON pr.uid = p.uid WHERE p.id = ?2 AND ${VISIBLE}`).bind(a.m.uid, id).first<{ uid: string }>();
    if (!p) return c.json({ error: 'not found' }, 404);
    const text = str(body<{ text?: string }>(c)?.text, 500);
    if (!text) return c.json({ error: 'empty' }, 400);
    const cid = rid();
    await c.env.DB.prepare('INSERT INTO comments (id, post_id, uid, text, created_at) VALUES (?1, ?2, ?3, ?4, ?5)').bind(cid, id, a.m.uid, text, Date.now()).run();
    await screen(c, 'comment', cid, text);
    await notify(c, p.uid, 'comment', a.m.uid, id, `@${a.p.handle}: ${text.slice(0, 80)}`);
    return c.json({ id: cid });
  });

  r.delete('/comments/:id', async (c) => {
    const m = me(c);
    const row = await c.env.DB.prepare('SELECT cm.uid, p.uid AS owner FROM comments cm LEFT JOIN posts p ON p.id = cm.post_id WHERE cm.id = ?1').bind(c.req.param('id')).first<{ uid: string; owner: string }>();
    if (!row) return c.json({ ok: true });
    if (row.uid !== m.uid && row.owner !== m.uid && !m.owner) return c.json({ error: 'not yours' }, 403);
    await c.env.DB.prepare('DELETE FROM comments WHERE id = ?1').bind(c.req.param('id')).run();
    return c.json({ ok: true });
  });

  // ---- notices --------------------------------------------------------------------------------
  r.get('/notices', async (c) => {
    const m = me(c);
    const { results } = await c.env.DB.prepare(`SELECT n.id, n.kind, n.post_id, n.at, n.seen, pr.handle, pr.name, pr.photo FROM notices n JOIN profiles pr ON pr.uid = n.actor
      WHERE n.uid = ?1 AND ${NOT_BLOCKED('n.actor')} ORDER BY n.at DESC LIMIT 60`).bind(m.uid).all();
    return c.json({ notices: results });
  });
  r.post('/notices/seen', async (c) => {
    await c.env.DB.prepare('UPDATE notices SET seen = 1 WHERE uid = ?1 AND seen = 0').bind(me(c).uid).run();
    return c.json({ ok: true });
  });

  // ---- group routines -------------------------------------------------------------------------
  r.get('/groups', async (c) => {
    const m = me(c);
    const { results } = await c.env.DB.prepare(`SELECT g.*, pr.handle AS owner_handle,
        (SELECT COUNT(*) FROM group_members gm JOIN profiles p2 ON p2.uid = gm.uid AND p2.status = 'active' WHERE gm.group_id = g.id) AS members,
        EXISTS (SELECT 1 FROM group_members gm WHERE gm.group_id = g.id AND gm.uid = ?1) AS joined
      FROM groups g JOIN profiles pr ON pr.uid = g.owner_uid WHERE g.ended = 0 AND ${NOT_BLOCKED('g.owner_uid')} ORDER BY joined DESC, members DESC, g.created_at DESC LIMIT 100`)
      .bind(m.uid).all<{ id: string; title: string; icon: string; color: string; minutes: number; routine: string; created_at: number; owner_uid: string; owner_handle: string; members: number; joined: number }>();
    return c.json({ groups: results.map((g) => ({ id: g.id, title: g.title, icon: g.icon, color: g.color, minutes: g.minutes, routine: safeJson(g.routine, {}), at: g.created_at, by: g.owner_handle, members: g.members, joined: !!g.joined, mine: g.owner_uid === m.uid || undefined })) });
  });

  r.post('/groups', async (c) => {
    const a = await actor(c); if ('error' in a) return a.error;
    const b = body<{ title?: string; icon?: string; color?: string; minutes?: number; routine?: { steps?: { title?: string; minutes?: number }[]; repeat?: unknown; time?: string; minimum?: string } }>(c);
    const title = str(b?.title, 80);
    if (!title) return c.json({ error: 'title required' }, 400);
    const steps = (Array.isArray(b?.routine?.steps) ? b!.routine!.steps! : []).slice(0, 20).map((s) => ({ title: str(s?.title, 120), minutes: Math.max(0, Math.min(Number(s?.minutes) || 0, 600)), type: ['check', 'timer', 'record'].includes(String((s as { type?: string })?.type)) ? (s as { type: string }).type : 'check' })).filter((s) => s.title);
    const routine = { steps, repeat: b?.routine?.repeat ?? null, time: /^\d{2}:\d{2}$/.test(String(b?.routine?.time)) ? b!.routine!.time : undefined, minimum: str(b?.routine?.minimum, 120) || undefined };
    const id = rid();
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO groups (id, owner_uid, title, icon, color, minutes, routine, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)')
        .bind(id, a.m.uid, title, str(b?.icon, 8), str(b?.color, 20) || 'accent', Math.max(0, Math.min(Number(b?.minutes) || 0, 1440)), JSON.stringify(routine), Date.now()),
      c.env.DB.prepare('INSERT INTO group_members (group_id, uid, joined_at) VALUES (?1, ?2, ?3)').bind(id, a.m.uid, Date.now()),
    ]);
    return c.json({ id });
  });

  r.get('/groups/:id', async (c) => {
    const m = me(c);
    const g = await c.env.DB.prepare('SELECT g.*, pr.handle AS owner_handle FROM groups g JOIN profiles pr ON pr.uid = g.owner_uid WHERE g.id = ?1').bind(c.req.param('id'))
      .first<{ id: string; title: string; icon: string; color: string; minutes: number; routine: string; created_at: number; owner_uid: string; owner_handle: string; ended: number }>();
    if (!g) return c.json({ error: 'not found' }, 404);
    const { results: members } = await c.env.DB.prepare(`SELECT pr.handle, pr.name, pr.photo, gm.joined_at, gm.uid = ?1 AS me FROM group_members gm JOIN profiles pr ON pr.uid = gm.uid
      WHERE gm.group_id = ?2 AND pr.status = 'active' AND ${NOT_BLOCKED('gm.uid')} ORDER BY gm.joined_at`).bind(m.uid, g.id).all<{ handle: string; name: string; photo: string | null; joined_at: number; me: number }>();
    const since = Number(c.req.query('since')) || Date.now() - 62 * 864e5;
    const { results: checkins } = await c.env.DB.prepare(`SELECT pr.handle, p.day, p.meta FROM posts p JOIN profiles pr ON pr.uid = p.uid
      WHERE p.group_id = ?2 AND p.kind = 'checkin' AND p.created_at > ?3 AND pr.status = 'active' AND ${NOT_BLOCKED('p.uid')}`).bind(m.uid, g.id, since)
      .all<{ handle: string; day: string; meta: string }>();
    return c.json({
      group: { id: g.id, title: g.title, icon: g.icon, color: g.color, minutes: g.minutes, routine: safeJson(g.routine, {}), at: g.created_at, by: g.owner_handle, mine: g.owner_uid === m.uid || undefined, ended: !!g.ended || undefined },
      members: members.map((x) => ({ handle: x.handle, name: x.name, photo: x.photo, joined: x.joined_at, me: !!x.me || undefined })),
      checkins: checkins.map((x) => ({ handle: x.handle, day: x.day, minutes: safeJson<{ minutes?: number }>(x.meta, {}).minutes ?? 0 })),
    });
  });

  r.post('/groups/:id/join', async (c) => {
    const a = await actor(c); if ('error' in a) return a.error;
    const g = await c.env.DB.prepare('SELECT id, owner_uid, title FROM groups WHERE id = ?1 AND ended = 0').bind(c.req.param('id')).first<{ id: string; owner_uid: string; title: string }>();
    if (!g) return c.json({ error: 'not found' }, 404);
    if (body<{ on?: boolean }>(c)?.on === false) {
      await c.env.DB.prepare('DELETE FROM group_members WHERE group_id = ?1 AND uid = ?2').bind(g.id, a.m.uid).run();
      return c.json({ ok: true });
    }
    const r2 = await c.env.DB.prepare('INSERT OR IGNORE INTO group_members (group_id, uid, joined_at) VALUES (?1, ?2, ?3)').bind(g.id, a.m.uid, Date.now()).run();
    if (r2.meta.changes) await notify(c, g.owner_uid, 'join', a.m.uid, null, `@${a.p.handle} joined ${g.title}`);
    return c.json({ ok: true });
  });

  r.post('/groups/:id/end', async (c) => {
    const m = me(c);
    const g = await c.env.DB.prepare('SELECT owner_uid FROM groups WHERE id = ?1').bind(c.req.param('id')).first<{ owner_uid: string }>();
    if (!g) return c.json({ error: 'not found' }, 404);
    if (g.owner_uid !== m.uid && !m.owner) return c.json({ error: 'not yours' }, 403);
    await c.env.DB.prepare('UPDATE groups SET ended = 1 WHERE id = ?1').bind(c.req.param('id')).run();
    return c.json({ ok: true });
  });

  // ---- moderation (the owner only; checked on every call) -------------------------------------
  r.get('/mod/reports', async (c) => {
    const m = me(c);
    if (!m.owner) return c.json({ error: 'owner only' }, 403);
    const status = c.req.query('status') === 'done' ? 'done' : 'open';
    const { results } = await c.env.DB.prepare('SELECT * FROM reports WHERE status = ?1 ORDER BY created_at DESC LIMIT 100').bind(status)
      .all<{ id: string; by_uid: string; target: string; target_id: string; reason: string; status: string; action: string | null; created_at: number; decided_at: number | null }>();
    const out = [];
    for (const rp of results) {
      const by = rp.by_uid === 'auto' ? { handle: 'safety check' } : await c.env.DB.prepare('SELECT handle FROM profiles WHERE uid = ?1').bind(rp.by_uid).first<{ handle: string }>();
      let item: Record<string, unknown> | null = null;
      if (rp.target === 'post') item = await c.env.DB.prepare('SELECT p.id, p.kind, p.text, p.meta, p.media, p.hidden, p.flagged, p.created_at, pr.handle, pr.status FROM posts p JOIN profiles pr ON pr.uid = p.uid WHERE p.id = ?1').bind(rp.target_id).first();
      else if (rp.target === 'comment') item = await c.env.DB.prepare('SELECT cm.id, cm.post_id, cm.text, cm.hidden, cm.flagged, cm.created_at, pr.handle, pr.status FROM comments cm JOIN profiles pr ON pr.uid = cm.uid WHERE cm.id = ?1').bind(rp.target_id).first();
      else item = await c.env.DB.prepare('SELECT handle, name, bio, about, photo, status FROM profiles WHERE uid = ?1').bind(rp.target_id).first();
      out.push({ id: rp.id, target: rp.target, reason: rp.reason, at: rp.created_at, by: by?.handle ?? '?', action: rp.action, decided: rp.decided_at, item: item ? { ...item, media: item.media ? safeJson(String(item.media), []) : undefined, meta: item.meta ? safeJson(String(item.meta), {}) : undefined } : null });
    }
    return c.json({ reports: out });
  });

  r.post('/mod/act', async (c) => {
    const m = me(c);
    if (!m.owner) return c.json({ error: 'owner only' }, 403);
    const b = body<{ report?: string; target?: string; id?: string; action?: string }>(c);
    const action = String(b?.action);
    const target = String(b?.target);
    let id = str(b?.id, 64);
    if (target === 'person' && id && !/^[0-9a-f]{40}$|^dev/.test(id)) {
      const t = await c.env.DB.prepare('SELECT uid FROM profiles WHERE handle = ?1').bind(id.toLowerCase().replace(/^@/, '')).first<{ uid: string }>();
      if (t) id = t.uid;
    }
    const authorOf = async () => target === 'post' ? (await c.env.DB.prepare('SELECT uid FROM posts WHERE id = ?1').bind(id).first<{ uid: string }>())?.uid
      : target === 'comment' ? (await c.env.DB.prepare('SELECT uid FROM comments WHERE id = ?1').bind(id).first<{ uid: string }>())?.uid : id;
    switch (action) {
      case 'hide': case 'unhide': {
        if (target !== 'post' && target !== 'comment') return c.json({ error: 'bad target' }, 400);
        await c.env.DB.prepare(`UPDATE ${target === 'post' ? 'posts' : 'comments'} SET hidden = ?2 WHERE id = ?1`).bind(id, action === 'hide' ? 1 : 0).run();
        break;
      }
      case 'delete': {
        if (target === 'post') await deletePost(c.env, id);
        else if (target === 'comment') await c.env.DB.prepare('DELETE FROM comments WHERE id = ?1').bind(id).run();
        else return c.json({ error: 'bad target' }, 400);
        break;
      }
      case 'suspend': case 'unsuspend': {
        const uid = await authorOf();
        if (!uid) return c.json({ error: 'not found' }, 404);
        await c.env.DB.prepare('UPDATE profiles SET status = ?2 WHERE uid = ?1').bind(uid, action === 'suspend' ? 'suspended' : 'active').run();
        break;
      }
      case 'dismiss': break;
      default: return c.json({ error: 'bad action' }, 400);
    }
    if (b?.report) await c.env.DB.prepare("UPDATE reports SET status = 'done', action = ?2, decided_at = ?3 WHERE id = ?1").bind(str(b.report, 40), action, Date.now()).run();
    return c.json({ ok: true });
  });

  return r;
}
