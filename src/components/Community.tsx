/**
 * Community: a Strava-style feed of what members chose to share. Open to every member,
 * moderated by the owner. Nothing from the journal comes here unless you share it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Flag, Flame, ImagePlus, Loader2, MessageCircle, MoreHorizontal, Search, Send, Ban, Trash2, Users, X, Zap, EyeOff, UserPlus, UserCheck, Sparkles } from 'lucide-react';
import { go, type CView } from '../lib/router';
import { ago } from '../lib/format';
import { toast } from '../lib/ui';
import { getNote } from '../lib/store';
import { noteTitle } from '../lib/format';
import {
  addComment, block, boost, cmediaUrl, createPost, deleteComment, deletePost, feed, follow, loadMe, notices, person, postDetail, report, searchPeople, seenNotices,
  shareAttachment, shrinkImage, uploadMedia, useMe, type Author, type Comment, type Media, type Notice, type PersonCard, type PersonPage, type Post, type Scope,
} from '../lib/community';
import { Header } from './Header';
import { ProfileEditor } from './CommunityProfile';
import { GroupsView, GroupView, NewGroup } from './CommunityGroups';
import { CommunityAsk } from './CommunityAsk';

const TABS: { id: CView; label: string }[] = [
  { id: 'following', label: 'Following' },
  { id: 'everyone', label: 'Everyone' },
  { id: 'groups', label: 'Groups' },
  { id: 'ask', label: 'Ask' },
];

export function CommunityView({ view = 'following', id }: { view?: CView; id?: string }) {
  const me = useMe();
  useEffect(() => { void loadMe(); }, []);

  if (view === 'profile') return <ProfileEditor />;
  if (!me.loaded) return <section className="view"><Header title="Community" /><p className="muted cm-pad"><Loader2 className="spin" aria-hidden /> Loading…</p></section>;
  if (me.error && !me.profile) return <section className="view"><Header title="Community" /><p className="muted cm-pad">Couldn’t reach the community. {me.error}</p></section>;
  if (!me.profile) return <Welcome />;

  if (view === 'person' && id) return <PersonView handle={id} />;
  if (view === 'post' && id) return <PostView id={id} />;
  if (view === 'group' && id) return <GroupView id={id} />;
  if (view === 'new-group') return <NewGroup habitId={id} />;
  if (view === 'people') return <PeopleView />;
  if (view === 'notices') return <NoticesView />;
  if (view === 'compose') return <Compose fromNote={id} />;

  const tab = TABS.some((t) => t.id === view) ? view : 'following';
  const unseen = me.counts?.unseen ?? 0;
  return (
    <section className="view community">
      <Header title="Community" sub={me.profile.suspended ? 'Paused by the moderator' : undefined}
        tabs={TABS} tab={tab} onTab={(t) => go({ name: 'community', view: t })}
        right={<>
          <button className="icon-btn" onClick={() => go({ name: 'community', view: 'people' })} aria-label="Find people"><Search /></button>
          <button className="icon-btn cm-bell" onClick={() => go({ name: 'community', view: 'notices' })} aria-label={unseen ? `Notifications, ${unseen} new` : 'Notifications'}>
            <Bell />{unseen > 0 && <span className="cm-dot">{unseen > 9 ? '9+' : unseen}</span>}
          </button>
          <a className="cm-me" href={`#/community/@${me.profile.handle}`} aria-label="My profile"><PersonAvatar p={me.profile} size={32} /></a>
        </>} />
      {tab === 'groups' ? <GroupsView /> : tab === 'ask' ? <CommunityAsk /> : <>
        <QuickPost />
        <FeedList key={tab} scope={tab === 'everyone' ? 'everyone' : 'following'} empty={tab === 'following'
          ? <div className="empty"><Users aria-hidden /><h2>Your people show up here</h2><p>Follow members to see their check-ins and posts, or look at Everyone.</p>
              <button className="pill-btn big" onClick={() => go({ name: 'community', view: 'people' })}><UserPlus aria-hidden /> Find people</button></div>
          : <div className="empty"><Users aria-hidden /><h2>Quiet so far</h2><p>Be the first to share a check-in or a post.</p></div>} />
      </>}
    </section>
  );
}

function Welcome() {
  return (
    <section className="view community">
      <Header title="Community" />
      <div className="empty cm-welcome">
        <Users aria-hidden />
        <h2>Build habits together</h2>
        <p>Follow people, boost their check-ins, start group routines. Your journal stays private: only what you choose to share shows up here.</p>
        <button className="pill-btn big" onClick={() => go({ name: 'community', view: 'profile' })}>Set up my profile</button>
      </div>
    </section>
  );
}

// ---- avatars ----------------------------------------------------------------------------------------
export function PersonAvatar({ p, size = 40 }: { p: { handle: string; name?: string; photo: string | null }; size?: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true; setUrl(null);
    if (p.photo) cmediaUrl(p.photo).then((u) => live && setUrl(u), () => {});
    return () => { live = false; };
  }, [p.photo]);
  const letter = (p.name || p.handle).trim().charAt(0).toUpperCase() || '?';
  const hue = [...p.handle].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
  return url
    ? <img className="cm-av" src={url} alt="" width={size} height={size} style={{ width: size, height: size }} />
    : <span className="cm-av letter" aria-hidden style={{ width: size, height: size, fontSize: size * 0.42, background: `hsl(${hue} 55% 45%)` }}>{letter}</span>;
}

// ---- feed -------------------------------------------------------------------------------------------
const feedBus = new Set<() => void>();
export const refreshFeeds = () => feedBus.forEach((f) => f());

export function FeedList({ scope, empty }: { scope: Scope; empty?: React.ReactNode }) {
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [more, setMore] = useState(true);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (before?: number) => {
    setBusy(true);
    try {
      const r = await feed(scope, before);
      setPosts((cur) => before && cur ? [...cur, ...r.posts] : r.posts);
      setMore(r.posts.length >= 20);
    } catch (e) { toast(e instanceof Error ? e.message : 'Couldn’t load'); setPosts((c) => c ?? []); }
    setBusy(false);
  }, [scope]);
  useEffect(() => { void load(); const f = () => void load(); feedBus.add(f); return () => { feedBus.delete(f); }; }, [load]);
  if (!posts) return <p className="muted cm-pad"><Loader2 className="spin" aria-hidden /> Loading…</p>;
  if (!posts.length) return <>{empty ?? <p className="muted cm-pad">Nothing yet.</p>}</>;
  return (
    <div className="cm-feed">
      {posts.map((p) => <PostCard key={p.id} post={p} onGone={() => setPosts((c) => c?.filter((x) => x.id !== p.id) ?? null)} />)}
      {more && <button className="btn-link cm-more" disabled={busy} onClick={() => void load(posts[posts.length - 1].at)}>{busy ? 'Loading…' : 'Show more'}</button>}
    </div>
  );
}

function MediaView({ m }: { m: Media }) {
  const [url, setUrl] = useState<string | null>(null);
  const [want, setWant] = useState(m.kind === 'image');
  useEffect(() => { if (!want) return; let live = true; cmediaUrl(m.id, m.mime).then((u) => live && setUrl(u), () => live && setUrl('')); return () => { live = false; }; }, [m.id, m.mime, want]);
  if (!want) return <button className="cm-media-load" onClick={(e) => { e.stopPropagation(); setWant(true); }}>{m.kind === 'video' ? '▶ Play video' : '▶ Play voice note'}{m.dur ? ` · ${Math.round(m.dur)}s` : ''}</button>;
  if (url === null) return <div className="cm-media-wait"><Loader2 className="spin" aria-hidden /></div>;
  if (!url) return <p className="muted">Couldn’t load this.</p>;
  if (m.kind === 'image') return <img className="cm-img" src={url} alt="" loading="lazy" style={m.w && m.h ? { aspectRatio: `${m.w} / ${m.h}` } : undefined} onClick={(e) => e.stopPropagation()} />;
  if (m.kind === 'video') return <video className="cm-video" src={url} controls playsInline autoPlay onClick={(e) => e.stopPropagation()} />;
  return <audio className="cm-audio" src={url} controls autoPlay onClick={(e) => e.stopPropagation()} />;
}

export function PostCard({ post, onGone, full }: { post: Post; onGone?: () => void; full?: boolean }) {
  const me = useMe();
  const [p, setP] = useState(post);
  const [menu, setMenu] = useState(false);
  useEffect(() => setP(post), [post]);
  const doBoost = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const on = !p.boosted;
    setP({ ...p, boosted: on, boosts: p.boosts + (on ? 1 : -1) });
    try { const r = await boost(p.id, on); setP((x) => ({ ...x, boosts: r.boosts, boosted: r.boosted })); }
    catch (err) { setP(post); toast(err instanceof Error ? err.message : 'Failed'); }
  };
  const open = () => { if (!full) go({ name: 'community', view: 'post', id: p.id }); };
  const c = p.meta;
  return (
    <article className={`post cm-post${p.hidden ? ' cm-hidden' : ''}`} onClick={open} aria-label={`${p.by.name || p.by.handle}: ${p.kind === 'checkin' ? `checked in ${c.habit}` : p.text.slice(0, 80)}`}>
      <a className="post-gutter" href={`#/community/@${p.by.handle}`} onClick={(e) => e.stopPropagation()} aria-label={`@${p.by.handle}`}><PersonAvatar p={p.by} /></a>
      <div className="post-main">
        <div className="post-head">
          <b className="cm-name">{p.by.name || p.by.handle}</b><span className="muted cm-handle">@{p.by.handle} · {ago(p.at)}</span>
          <span className="spacer" />
          <button className="cm-more-btn" aria-label="More" aria-haspopup="menu" aria-expanded={menu} onClick={(e) => { e.stopPropagation(); setMenu(!menu); }}><MoreHorizontal /></button>
        </div>
        {menu && <PostMenu p={p} owner={me.owner} onClose={() => setMenu(false)} onGone={onGone} />}
        {p.hidden && <p className="cm-hidden-note"><EyeOff aria-hidden /> Hidden from others by the moderator or the safety check.</p>}
        {p.group && <a className="cm-group-chip" href={`#/community/group/${p.group.id}`} onClick={(e) => e.stopPropagation()}><Users aria-hidden /> {p.group.title}</a>}
        {p.kind === 'checkin' && (
          <div className="cm-checkin">
            <span className="cm-ci-icon" aria-hidden>{c.icon || '✓'}</span>
            <div><b>{c.habit}</b><small>{[c.minutes ? `${c.minutes} min` : '', c.streak && c.streak > 1 ? `day ${c.streak} in a row` : ''].filter(Boolean).join(' · ') || 'Done'}</small></div>
            {c.streak && c.streak > 1 ? <span className="cm-ci-streak" aria-hidden><Flame /> {c.streak}</span> : null}
          </div>
        )}
        {p.text && <p className={`post-text${full ? '' : ' clamp'}`}>{p.text}</p>}
        {p.media.length > 0 && <div className="post-media">{p.media.map((m) => <MediaView key={m.id} m={m} />)}</div>}
        <div className="cm-actions">
          <button className={p.boosted ? 'on' : ''} onClick={(e) => void doBoost(e)} aria-pressed={p.boosted} aria-label={`Boost${p.boosts ? `, ${p.boosts}` : ''}`} disabled={!!p.mine}>
            <Zap aria-hidden /> <span>{p.boosts || ''}</span> <span className="cm-act-label">{p.mine ? (p.boosts === 1 ? 'boost' : 'boosts') : p.boosted ? 'Boosted' : 'Boost'}</span>
          </button>
          <button onClick={(e) => { e.stopPropagation(); go({ name: 'community', view: 'post', id: p.id }); }} aria-label={`Comments${p.comments ? `, ${p.comments}` : ''}`}>
            <MessageCircle aria-hidden /> <span>{p.comments || ''}</span> <span className="cm-act-label">Comment</span>
          </button>
        </div>
      </div>
    </article>
  );
}

function PostMenu({ p, owner, onClose, onGone }: { p: Post; owner: boolean; onClose: () => void; onGone?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector('button')?.focus();
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    setTimeout(() => document.addEventListener('click', off), 0); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('click', off); document.removeEventListener('keydown', esc); };
  }, [onClose]);
  const run = (f: () => Promise<unknown>, done: string, gone = false) => async (e: React.MouseEvent) => {
    e.stopPropagation(); onClose();
    try { await f(); toast(done); if (gone) { onGone?.(); refreshFeeds(); } } catch (err) { toast(err instanceof Error ? err.message : 'Failed'); }
  };
  return (
    <div className="cm-menu" role="menu" ref={ref} onClick={(e) => e.stopPropagation()}>
      {(p.mine || owner) && <button role="menuitem" className="danger" onClick={(e) => { if (confirm('Delete this from the community? Your journal keeps its copy.')) void run(() => deletePost(p.id), 'Deleted', true)(e); }}><Trash2 aria-hidden /> Delete</button>}
      {!p.mine && <button role="menuitem" onClick={(e) => { const why = prompt('What’s wrong with this post? The moderator will look at it.'); if (why !== null) void run(() => report('post', p.id, why), 'Reported. Thanks.')(e); }}><Flag aria-hidden /> Report</button>}
      {!p.mine && <button role="menuitem" onClick={(e) => { if (confirm(`Block @${p.by.handle}? You won’t see each other here.`)) void run(() => block(p.by.handle, true), `Blocked @${p.by.handle}`, true)(e); }}><Ban aria-hidden /> Block @{p.by.handle}</button>}
    </div>
  );
}

// ---- composing ----------------------------------------------------------------------------------------
function QuickPost() {
  const me = useMe();
  if (!me.profile || me.profile.suspended) return null;
  return (
    <button className="cm-quick" onClick={() => go({ name: 'community', view: 'compose' })}>
      <PersonAvatar p={me.profile} size={36} /><span>Share what you worked on…</span><ImagePlus aria-hidden />
    </button>
  );
}

interface Pick { key: string; label: string; make: () => Promise<Media>; preview?: string }
function Compose({ fromNote }: { fromNote?: string }) {
  const note = fromNote ? getNote(fromNote) : undefined;
  const [text, setText] = useState(() => note ? [note.kind !== 'journal' ? noteTitle(note) : '', note.body].filter(Boolean).join('\n').trim().slice(0, 2000) : '');
  const [picks, setPicks] = useState<Pick[]>(() => (note?.attachments ?? []).map((a) => ({ key: a.blobId, label: a.kind === 'video' ? `Video · ${Math.round(a.duration)}s` : `Voice note · ${Math.round(a.duration)}s`, make: () => shareAttachment(a), preview: a.thumb })));
  const [busy, setBusy] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const addFiles = (files: FileList | null) => {
    for (const f of Array.from(files ?? []).slice(0, 4 - picks.length)) {
      const url = URL.createObjectURL(f);
      if (f.type.startsWith('image/')) setPicks((p) => [...p, { key: url, label: 'Photo', preview: url, make: async () => { const s = await shrinkImage(f, 1600, false); return { id: await uploadMedia(s.blob, 'image/jpeg'), kind: 'image', mime: 'image/jpeg', w: s.w, h: s.h }; } }]);
      else if (f.type.startsWith('video/')) setPicks((p) => [...p, { key: url, label: `Video · ${Math.round(f.size / 1e6)} MB`, make: async () => ({ id: await uploadMedia(f, f.type), kind: 'video', mime: f.type }) }]);
      else toast('Photos and videos only');
    }
  };
  const send = async () => {
    if (!text.trim() && !picks.length) return;
    setBusy('Uploading…');
    try {
      const media: Media[] = [];
      for (const [i, p] of picks.entries()) { setBusy(`Uploading ${i + 1} of ${picks.length}…`); media.push(await p.make()); }
      setBusy('Posting…');
      await createPost({ text: text.trim(), media });
      toast('Shared with the community');
      refreshFeeds();
      go({ name: 'community', view: 'following' }, true);
    } catch (e) { toast(e instanceof Error ? e.message : 'Failed'); setBusy(null); }
  };
  return (
    <section className="view community">
      <Header title="New post" onBack={() => history.back()} right={<button className="pill-btn" disabled={!!busy || (!text.trim() && !picks.length)} onClick={() => void send()}><Send aria-hidden /> Post</button>} />
      <div className="cm-compose">
        <label htmlFor="cm-text" className="sr-only">What did you work on?</label>
        <textarea id="cm-text" autoFocus rows={6} maxLength={2000} placeholder="What did you work on? How did it go?" value={text} onChange={(e) => setText(e.target.value)} />
        {picks.length > 0 && (
          <ul className="cm-picks">
            {picks.map((p) => (
              <li key={p.key}>
                {p.preview ? <img src={p.preview} alt="" /> : <span className="cm-pick-ico" aria-hidden>▶</span>}
                <span>{p.label}</span>
                <button aria-label={`Remove ${p.label}`} onClick={() => setPicks((x) => x.filter((y) => y.key !== p.key))}><X /></button>
              </li>
            ))}
          </ul>
        )}
        <div className="cm-compose-bar">
          <button className="btn-ghost" onClick={() => file.current?.click()} disabled={picks.length >= 4}><ImagePlus aria-hidden /> Photo or video</button>
          <input ref={file} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
          <span className="muted cm-count">{text.length}/2000</span>
        </div>
        <p className="cm-note">Everyone in the seouk26 community can see this, and the moderator can remove it. Your journal stays private.</p>
        {busy && <p className="muted" role="status"><Loader2 className="spin" aria-hidden /> {busy}</p>}
      </div>
    </section>
  );
}

// ---- a post with its comments ---------------------------------------------------------------------------
function PostView({ id }: { id: string }) {
  const [d, setD] = useState<{ post: Post; comments: Comment[]; boosters: Author[] } | null | 'gone'>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const me = useMe();
  const load = useCallback(() => postDetail(id).then(setD, () => setD('gone')), [id]);
  useEffect(() => { void load(); }, [load]);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    try { await addComment(id, text.trim()); setText(''); await load(); } catch (err) { toast(err instanceof Error ? err.message : 'Failed'); }
    setBusy(false);
  };
  return (
    <section className="view community">
      <Header title="Post" onBack={() => history.length > 1 ? history.back() : go({ name: 'community' })} />
      {d === null ? <p className="muted cm-pad"><Loader2 className="spin" aria-hidden /> Loading…</p>
        : d === 'gone' ? <div className="empty"><h2>Not here anymore</h2><p>It was deleted or hidden.</p></div>
        : <>
          <PostCard post={d.post} full onGone={() => go({ name: 'community' }, true)} />
          {d.boosters.length > 0 && (
            <div className="cm-boosters"><Zap aria-hidden /> Boosted by {d.boosters.slice(0, 3).map((b, i) => <span key={b.handle}>{i ? ', ' : ''}<a href={`#/community/@${b.handle}`}>@{b.handle}</a></span>)}{d.boosters.length > 3 ? ` and ${d.boosters.length - 3} more` : ''}</div>
          )}
          <h2 className="sr-only">Comments</h2>
          <ul className="cm-comments">
            {d.comments.map((c) => (
              <li key={c.id} className={c.hidden ? 'cm-hidden' : ''}>
                <a href={`#/community/@${c.by.handle}`} aria-label={`@${c.by.handle}`}><PersonAvatar p={c.by} size={32} /></a>
                <div>
                  <div className="post-head"><b className="cm-name">{c.by.name || c.by.handle}</b><span className="muted cm-handle">@{c.by.handle} · {ago(c.at)}</span></div>
                  {c.hidden && <p className="cm-hidden-note"><EyeOff aria-hidden /> Hidden from others.</p>}
                  <p className="post-text">{c.text}</p>
                </div>
                {(c.mine || d.post.mine || me.owner)
                  ? <button className="cm-more-btn" aria-label="Delete comment" onClick={() => { if (confirm('Delete this comment?')) void deleteComment(c.id).then(load); }}><Trash2 /></button>
                  : <button className="cm-more-btn" aria-label="Report comment" onClick={() => { const why = prompt('What’s wrong with this comment?'); if (why !== null) void report('comment', c.id, why).then(() => toast('Reported. Thanks.')); }}><Flag /></button>}
              </li>
            ))}
          </ul>
          {!me.profile?.suspended && (
            <form className="cm-reply" onSubmit={(e) => void send(e)}>
              <label htmlFor="cm-reply" className="sr-only">Add a comment</label>
              <input id="cm-reply" placeholder="Add a comment…" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
              <button className="pill-btn" disabled={busy || !text.trim()} aria-label="Send comment"><Send aria-hidden /></button>
            </form>
          )}
        </>}
    </section>
  );
}

// ---- people ---------------------------------------------------------------------------------------------
function FollowButton({ handle, on, onChange }: { handle: string; on: boolean; onChange?: (on: boolean) => void }) {
  const [v, setV] = useState(on);
  const [busy, setBusy] = useState(false);
  useEffect(() => setV(on), [on]);
  return (
    <button className={`cm-follow${v ? ' on' : ''}`} disabled={busy} aria-pressed={v} onClick={async (e) => {
      e.stopPropagation(); e.preventDefault(); setBusy(true);
      try { await follow(handle, !v); setV(!v); onChange?.(!v); refreshFeeds(); void loadMe(true); } catch (err) { toast(err instanceof Error ? err.message : 'Failed'); }
      setBusy(false);
    }}>{v ? <><UserCheck aria-hidden /> Following</> : <><UserPlus aria-hidden /> Follow</>}</button>
  );
}

function PeopleView() {
  const [q, setQ] = useState('');
  const [people, setPeople] = useState<PersonCard[] | null>(null);
  useEffect(() => {
    const t = setTimeout(() => void searchPeople(q).then((r) => setPeople(r.people), () => setPeople([])), q ? 250 : 0);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <section className="view community">
      <Header title="Find people" onBack={() => history.back()} />
      <div className="cm-search">
        <Search aria-hidden />
        <label htmlFor="cm-q" className="sr-only">Search by @handle or name</label>
        <input id="cm-q" type="search" autoFocus autoCapitalize="none" placeholder="@handle or name" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {people === null ? <p className="muted cm-pad"><Loader2 className="spin" aria-hidden /> Loading…</p>
        : !people.length ? <p className="muted cm-pad">{q ? `No one matches “${q}”.` : 'No other members have a profile yet.'}</p>
        : <ul className="cm-people">
            {people.map((p) => (
              <li key={p.handle}>
                <a href={`#/community/@${p.handle}`}>
                  <PersonAvatar p={p} />
                  <span className="cm-person-text"><b>{p.name || p.handle}</b><small>@{p.handle}{p.followsMe ? ' · follows you' : ''}</small>{p.bio && <small className="cm-bio-line">{p.bio}</small>}</span>
                </a>
                <FollowButton handle={p.handle} on={!!p.followed} />
              </li>
            ))}
          </ul>}
    </section>
  );
}

const ABOUT_LABEL: Record<string, string> = { working: 'Working on', age: 'Age', sex: 'Sex', pronouns: 'Pronouns', city: 'City' };

function PersonView({ handle }: { handle: string }) {
  const [p, setP] = useState<PersonPage | null | 'gone'>(null);
  const [menu, setMenu] = useState(false);
  const load = useCallback(() => person(handle).then((r) => setP(r.profile), () => setP('gone')), [handle]);
  useEffect(() => { void load(); }, [load]);
  if (p === null) return <section className="view community"><Header title={`@${handle}`} onBack={() => history.back()} /><p className="muted cm-pad"><Loader2 className="spin" aria-hidden /> Loading…</p></section>;
  if (p === 'gone') return <section className="view community"><Header title={`@${handle}`} onBack={() => history.back()} /><div className="empty"><h2>Not found</h2><p>No member has this handle.</p></div></section>;
  const about = Object.entries(p.about).filter(([, v]) => v);
  return (
    <section className="view community">
      <Header title={p.name || `@${p.handle}`} sub={`@${p.handle}`} onBack={() => history.length > 1 ? history.back() : go({ name: 'community' })}
        right={!p.me && <div className="cm-menu-wrap">
          <button className="icon-btn" aria-label="More" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><MoreHorizontal /></button>
          {menu && <div className="cm-menu" role="menu">
            <button role="menuitem" onClick={() => { setMenu(false); const why = prompt(`What’s wrong with @${p.handle}’s profile?`); if (why !== null) void report('person', p.handle, why).then(() => toast('Reported. Thanks.')); }}><Flag aria-hidden /> Report</button>
            <button role="menuitem" onClick={() => { setMenu(false); const on = !p.blocked; if (!on || confirm(`Block @${p.handle}? You won’t see each other here.`)) void block(p.handle, on).then(() => { toast(on ? 'Blocked' : 'Unblocked'); refreshFeeds(); void load(); }); }}><Ban aria-hidden /> {p.blocked ? 'Unblock' : 'Block'}</button>
          </div>}
        </div>} />
      <div className="cm-profile">
        <PersonAvatar p={p} size={84} />
        <div className="cm-profile-text">
          <h2>{p.name || `@${p.handle}`}</h2>
          <span className="muted">@{p.handle}</span>
          {p.suspended && <span className="cm-badge">Paused by the moderator</span>}
        </div>
        {p.me ? <button className="btn-ghost cm-edit" onClick={() => go({ name: 'community', view: 'profile' })}>Edit profile</button>
          : !p.blocked && <FollowButton handle={p.handle} on={p.followed} onChange={() => void load()} />}
      </div>
      {p.bio && <p className="cm-bio">{p.bio}</p>}
      {about.length > 0 && <dl className="cm-about">{about.map(([k, v]) => <div key={k}><dt>{ABOUT_LABEL[k] ?? k}</dt><dd>{v}</dd></div>)}</dl>}
      <div className="cm-stats">
        <div><b>{p.followers}</b><small>followers</small></div>
        <div><b>{p.following}</b><small>following</small></div>
        <div><b>{p.checkinsWeek}</b><small>check-ins this week</small></div>
      </div>
      {p.groups.length > 0 && <div className="cm-chips">{p.groups.map((g) => <a key={g.id} className="cm-group-chip" href={`#/community/group/${g.id}`}><span aria-hidden>{g.icon}</span> {g.title}</a>)}</div>}
      {!p.blocked && <FeedList scope={`user:${p.handle}`} empty={<p className="muted cm-pad">No posts yet.</p>} />}
    </section>
  );
}

// ---- notifications ----------------------------------------------------------------------------------------
const NOTICE_TEXT: Record<Notice['kind'], string> = { boost: 'boosted your post', comment: 'commented on your post', follow: 'started following you', join: 'joined your group routine' };
function NoticesView() {
  const [list, setList] = useState<Notice[] | null>(null);
  useEffect(() => { void notices().then((r) => { setList(r.notices); void seenNotices(); }, () => setList([])); }, []);
  return (
    <section className="view community">
      <Header title="Notifications" onBack={() => history.back()} />
      {list === null ? <p className="muted cm-pad"><Loader2 className="spin" aria-hidden /> Loading…</p>
        : !list.length ? <div className="empty"><Bell aria-hidden /><h2>Nothing yet</h2><p>Boosts, comments and new followers show up here.</p></div>
        : <ul className="cm-people cm-notices">
            {list.map((n) => (
              <li key={n.id} className={n.seen ? '' : 'new'}>
                <a href={n.post_id ? `#/community/post/${n.post_id}` : `#/community/@${n.handle}`}>
                  <PersonAvatar p={n} size={36} />
                  <span className="cm-person-text"><span><b>@{n.handle}</b> {NOTICE_TEXT[n.kind]}</span><small>{ago(n.at)}</small></span>
                  {n.kind === 'boost' ? <Zap className="cm-n-ico" aria-hidden /> : n.kind === 'comment' ? <MessageCircle className="cm-n-ico" aria-hidden /> : n.kind === 'join' ? <Sparkles className="cm-n-ico" aria-hidden /> : <UserPlus className="cm-n-ico" aria-hidden />}
                </a>
              </li>
            ))}
          </ul>}
    </section>
  );
}
