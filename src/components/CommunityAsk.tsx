/**
 * Community Ask: a narrated overview of what the people you follow (and your group routines)
 * shared, and a chat about it. Uses only community posts, which are already shared on purpose.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw, Send, Sparkles } from 'lucide-react';
import { api } from '../lib/api';
import { getState } from '../lib/store';
import { today as todayYmd } from '../lib/calendar';
import { parseStory, periodRange, PERIODS, type Period } from '../lib/overview';
import { feed, groups, groupPage, useMe, type Post } from '../lib/community';
import { groupStats } from './CommunityGroups';
import { toast } from '../lib/ui';

interface Entry { n: number; date: string; text: string; post: Post }
const dayOf = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Pull community posts for the period (following + my groups), newest first, until the period's start. */
async function gather(from: string): Promise<Post[]> {
  const out: Post[] = [];
  let before: number | undefined;
  for (let i = 0; i < 6; i++) {
    const r = await feed('following', before);
    out.push(...r.posts);
    const last = r.posts[r.posts.length - 1];
    if (!last || r.posts.length < 20 || dayOf(last.at) < from) break;
    before = last.at;
  }
  return out.filter((p) => dayOf(p.at) >= from && !p.hidden);
}

function toEntries(posts: Post[]): Entry[] {
  return [...posts].sort((a, b) => a.at - b.at).slice(-40).map((p, i) => {
    const who = `@${p.by.handle}`;
    const c = p.meta;
    const text = p.kind === 'checkin'
      ? `${who} checked in: ${c.habit}${c.minutes ? `, ${c.minutes} min` : ''}${c.streak && c.streak > 1 ? `, day ${c.streak} in a row` : ''}${p.group ? ` (group routine “${p.group.title}”)` : ''}. ${p.boosts ? `${p.boosts} boost(s).` : ''}${p.text ? ` Note: ${p.text}` : ''}`
      : `${who} posted: ${p.text || '(a photo or video)'}${p.media.length ? ` [${p.media.map((m) => m.kind).join(', ')}]` : ''}. ${p.boosts ? `${p.boosts} boost(s), ` : ''}${p.comments ? `${p.comments} comment(s).` : ''}`;
    return { n: i + 1, date: new Date(p.at).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }), text: text.trim(), post: p };
  });
}

async function facts(me: string, posts: Post[], from: string, today: string): Promise<string> {
  const people = new Map<string, { checkins: number; minutes: number; posts: number; days: Set<string> }>();
  for (const p of posts) {
    const s = people.get(p.by.handle) ?? { checkins: 0, minutes: 0, posts: 0, days: new Set<string>() };
    if (p.kind === 'checkin') { s.checkins++; s.minutes += p.meta.minutes ?? 0; s.days.add(p.day ?? dayOf(p.at)); } else s.posts++;
    people.set(p.by.handle, s);
  }
  const lines = [`The reader is @${me}. Period: ${from} to ${today}.`];
  for (const [h, s] of people) lines.push(`@${h}: ${s.checkins} check-ins on ${s.days.size} day(s), ${s.minutes} min, ${s.posts} post(s).`);
  try {
    const gs = (await groups()).groups.filter((g) => g.joined).slice(0, 5);
    for (const g of gs) {
      const page = await groupPage(g.id);
      const st = groupStats(page, today);
      lines.push(`Group routine “${g.title}”: ${st.n} members, ${st.showed} showed up today, ${st.streak} day(s) in a row most showed up, ${st.minutes} min together in the last 7 days.`);
    }
  } catch { /* groups are a bonus */ }
  return lines.join('\n');
}

const cacheKey = (p: Period, today: string) => `sk:cm-ov:${p}:${today}`;

export function CommunityAsk() {
  const me = useMe();
  const [period, setPeriod] = useState<Period>('week');
  const [story, setStory] = useState<{ title: string; paras: string[]; thread: string; next: string; entries: Entry[]; at: number } | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'empty' | 'error'>('idle');
  const [q, setQ] = useState('');
  const [chat, setChat] = useState<{ role: 'user' | 'assistant'; content: string }[]>([]);
  const [asking, setAsking] = useState(false);
  const ctx = useRef<{ entries: Entry[]; facts: string; from: string } | null>(null);
  const today = todayYmd();

  const context = useCallback(async (p: Period) => {
    const r = periodRange(p, today);
    const posts = await gather(r.from);
    const entries = toEntries(posts);
    const f = await facts(me.profile?.handle ?? 'me', posts, r.from, today);
    ctx.current = { entries, facts: f, from: r.from };
    return { entries, facts: f, label: r.label };
  }, [me.profile?.handle, today]);

  const run = useCallback(async (p: Period, force = false) => {
    const cached = !force && sessionStorage.getItem(cacheKey(p, today));
    if (cached) { try { const c = JSON.parse(cached); setStory(c); setState('idle'); return; } catch { /* stale */ } }
    setState('loading'); setStory(null);
    try {
      const { entries, facts: f, label } = await context(p);
      if (!entries.length) { setState('empty'); return; }
      const keys = getState().keys!;
      const r = await api.overview(keys, { scope: 'community', period: label, today: new Date().toDateString(), facts: f, entries: entries.slice(-16).map(({ n, date, text }) => ({ n, date, text })) });
      if (!r.text) throw new Error(r.error ?? 'No answer');
      const s = { ...parseStory(r.text), entries, at: Date.now() };
      sessionStorage.setItem(cacheKey(p, today), JSON.stringify(s));
      setStory(s); setState('idle');
    } catch (e) { setState('error'); toast(e instanceof Error ? e.message : 'Failed'); }
  }, [context, today]);

  useEffect(() => { void run(period); }, [period, run]);

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    const question = q.trim();
    if (!question || asking) return;
    setQ(''); setAsking(true);
    const history = chat.slice(-4);
    setChat((c) => [...c, { role: 'user', content: question }, { role: 'assistant', content: '' }]);
    try {
      if (!ctx.current) await context(period);
      const c = ctx.current!;
      await api.chat(getState().keys!, { scope: 'community', question, today: new Date().toDateString(), facts: c.facts, entries: c.entries.slice(-14).map(({ n, date, text }) => ({ n, date, text })), history }, (piece) => {
        setChat((cur) => { const out = [...cur]; out[out.length - 1] = { role: 'assistant', content: out[out.length - 1].content + piece }; return out; });
      });
    } catch (err) {
      setChat((cur) => { const out = [...cur]; out[out.length - 1] = { role: 'assistant', content: err instanceof Error ? `Couldn’t answer: ${err.message}` : 'Couldn’t answer' }; return out; });
    }
    setAsking(false);
  };

  const cite = (s: string, entries: Entry[]) => s.split(/(\[[\d,\s]+\])/g).map((part, i) => {
    const m = /^\[([\d,\s]+)\]$/.exec(part);
    if (!m) return <span key={i}>{part}</span>;
    const ns = m[1].split(',').map((x) => Number(x.trim())).filter((n) => entries[n - 1]);
    return <span key={i} className="cm-cites">{ns.map((n) => <a key={n} href={`#/community/post/${entries[n - 1].post.id}`} aria-label={`Source ${n}`}>{n}</a>)}</span>;
  });

  return (
    <div className="cm-ask">
      <div className="cm-ask-bar">
        <div className="seg" role="radiogroup" aria-label="Period">
          {PERIODS.map((p) => <button key={p.id} role="radio" aria-checked={period === p.id} className={period === p.id ? 'on' : ''} onClick={() => setPeriod(p.id)}>{p.label}</button>)}
        </div>
        <button className="icon-btn" aria-label="Write it again" disabled={state === 'loading'} onClick={() => void run(period, true)}><RefreshCw /></button>
      </div>
      <article className="cm-story" aria-live="polite" aria-busy={state === 'loading'}>
        {state === 'loading' && <p className="muted"><Loader2 className="spin" aria-hidden /> Reading what everyone shared…</p>}
        {state === 'empty' && <p className="muted">Nothing shared by you or the people you follow yet. Follow people or join a group routine, and this fills in.</p>}
        {state === 'error' && <p className="muted">Couldn’t write the overview. Try again.</p>}
        {story && <>
          <h2><Sparkles aria-hidden /> {story.title || 'The community'}</h2>
          {story.paras.map((p, i) => <p key={i}>{cite(p, story.entries)}</p>)}
          {story.thread && <p className="cm-thread">{cite(story.thread, story.entries)}</p>}
          {story.next && <p className="cm-next"><b>Next:</b> {story.next}</p>}
        </>}
      </article>

      <h2 className="cm-sub">Ask about the community</h2>
      <div className="cm-chat" aria-live="polite">
        {!chat.length && <div className="cm-suggest">
          {['Who kept their streak this week?', 'What did people share today?', 'How is my group routine going?'].map((s) => <button key={s} className="chip" onClick={() => setQ(s)}>{s}</button>)}
        </div>}
        {chat.map((m, i) => <p key={i} className={`cm-msg ${m.role}`}>{m.role === 'assistant' ? (m.content ? cite(m.content, ctx.current?.entries ?? []) : <Loader2 className="spin" aria-label="Thinking" />) : m.content}</p>)}
      </div>
      <form className="cm-reply" onSubmit={(e) => void ask(e)}>
        <label htmlFor="cm-ask" className="sr-only">Ask about the community</label>
        <input id="cm-ask" placeholder="Ask about the community…" maxLength={500} value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="pill-btn" disabled={asking || !q.trim()} aria-label="Ask"><Send aria-hidden /></button>
      </form>
      <p className="cm-note cm-pad">Uses only what members shared with the community. Answers come from Cloudflare Workers AI, which keeps nothing.</p>
    </div>
  );
}
