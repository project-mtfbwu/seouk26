import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Loader2, Sparkles, Square } from 'lucide-react';
import { api } from '../lib/api';
import { getState } from '../lib/store';
import { useAi } from '../lib/ai';
import { semantic } from '../lib/vec';
import { localAnswer, pickEntries, SUGGESTIONS, type Snippet } from '../lib/ask';
import { factsText, heatmap, moodSeries, moodWord, report, streaks, todayPlan, weekRange } from '../lib/insights';
import { addDays, parseYmd, today as todayYmd } from '../lib/calendar';
import { go } from '../lib/router';
import type { Note } from '../lib/types';
import { Header } from './Header';
import { habitFacts } from '../lib/habits';
import { habitData } from '../lib/habitStore';

const HABIT_Q = /habit|practi[cs]e|meditat|speaking|routine|stack|streak|workout|exercise/i;
function habitLines(range: { from: string; to: string }, now: string) {
  const { habits, marksOf } = habitData();
  return habits.length ? habitFacts(habits, marksOf, range.from, range.to, now) : [];
}

type Msg = { role: 'user'; text: string } | { role: 'assistant'; local: string[]; text: string; sources: Snippet[]; state: 'thinking' | 'streaming' | 'done' | 'error' | 'local'; error?: string };

/** The conversation survives tab switches and opening a source (cleared by New chat or a vault switch). */
let kept: Msg[] = [];
if (typeof window !== 'undefined') window.addEventListener('sk:vault', () => { kept = []; });

const dayShort = (d: string) => parseYmd(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

/**
 * One box to ask anything about your own journal (Perplexity/ChatGPT pattern:
 * streamed answer with numbered source chips). Above it, instant cards computed
 * on the device: this week, regularity (GitHub-style grid), mood, today.
 */
export function AskView({ notes }: { notes: Note[] }) {
  const ai = useAi();
  const [msgs, setMsgsState] = useState<Msg[]>(kept);
  const setMsgs = (fn: Msg[] | ((m: Msg[]) => Msg[])) => setMsgsState((m) => (kept = typeof fn === 'function' ? fn(m) : fn));
  const [q, setQ] = useState('');
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const busy = msgs.some((m) => m.role === 'assistant' && (m.state === 'thinking' || m.state === 'streaming'));
  useEffect(() => { end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }); }, [msgs]);

  const patchLast = (fn: (m: Extract<Msg, { role: 'assistant' }>) => Partial<Extract<Msg, { role: 'assistant' }>>) =>
    setMsgs((all) => { const c = all.slice(); const m = c[c.length - 1]; if (m?.role === 'assistant') c[c.length - 1] = { ...m, ...fn(m) }; return c; });

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    setQ('');
    const now = todayYmd();
    const all = getState().notes;
    const local = localAnswer(all, text, now);
    const hLines = habitLines(local.range, now);
    if (HABIT_Q.test(text) && hLines.length) local.lines = [...hLines.map((l) => l.replace(/^Habit /, '')), ...local.lines];
    const history = msgs.flatMap((m) => m.role === 'user' ? [{ role: 'user', content: m.text }] : m.text ? [{ role: 'assistant', content: m.text }] : []).slice(-4);
    setMsgs((m) => [...m, { role: 'user', text }, { role: 'assistant', local: local.lines, text: '', sources: [], state: ai.enabled ? 'thinking' : 'local' }]);
    if (!ai.enabled) return;
    const ctl = new AbortController(); abort.current = ctl;
    try {
      const sem = local.intent === 'find' || local.intent === 'mood' || local.intent === 'summary'
        ? await semantic(text, 12).catch(() => []) : [];
      const entries = pickEntries(all, text, local.intent === 'find' && !/\b(today|yesterday|week|month|days?)\b/i.test(text) ? null : local.range, sem.filter((s) => s.score > 0.35).map((s) => s.id));
      patchLast(() => ({ sources: entries }));
      await api.chat(getState().keys!, {
        question: text,
        today: parseYmd(now).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
        facts: [factsText(all, local.range, now), ...hLines].join('\n'),
        entries: entries.map(({ n, date, text: t }) => ({ n, date, text: t })),
        history,
      }, (piece) => patchLast((m) => ({ text: m.text + piece, state: 'streaming' })), ctl.signal);
      patchLast(() => ({ state: 'done' }));
    } catch (e) {
      if ((e as Error).name === 'AbortError') patchLast(() => ({ state: 'done' }));
      else patchLast(() => ({ state: 'error', error: navigator.onLine ? (e as Error).message : 'You are offline. The numbers above are from this device.' }));
    } finally { abort.current = null; }
  }

  return (
    <section className="view ask">
      <Header title="Ask" sub="About your own journal · private" right={msgs.length ? <button className="link-btn" onClick={() => { abort.current?.abort(); setMsgs([]); }}>New chat</button> : undefined} />
      <div className="ask-scroll">
        {msgs.length === 0 && <LaterInsights notes={notes} onAsk={ask} />}
        {msgs.map((m, i) => m.role === 'user'
          ? <div key={i} className="msg me"><p>{m.text}</p></div>
          : <Answer key={i} m={m} />)}
        <div ref={end} />
      </div>
      <form className="ask-bar" onSubmit={(e) => { e.preventDefault(); void ask(q); }}>
        {msgs.length === 0 && (
          <div className="chips ask-chips" aria-label="Suggestions">
            {SUGGESTIONS.map((s) => <button type="button" key={s} onClick={() => void ask(s)}>{s}</button>)}
          </div>
        )}
        <div className="ask-input">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={ai.enabled ? 'Ask about your days, moods, plans…' : 'Ask (numbers only, AI is off)'} aria-label="Ask a question" enterKeyHint="send" />
          {busy
            ? <button type="button" className="send" onClick={() => abort.current?.abort()} aria-label="Stop"><Square fill="currentColor" /></button>
            : <button className="send" disabled={!q.trim()} aria-label="Send"><ArrowUp /></button>}
        </div>
      </form>
    </section>
  );
}

function Answer({ m }: { m: Extract<Msg, { role: 'assistant' }> }) {
  const byN = new Map(m.sources.map((s) => [s.n, s]));
  return (
    <div className="msg bot">
      <div className="bot-head"><Sparkles /> <b>From this device</b></div>
      <ul className="local">{m.local.map((l, i) => <li key={i}>{l}</li>)}</ul>
      {m.state === 'local' && <p className="muted small">Turn on AI in <a href="#/settings">Settings</a> for written answers that read your entries.</p>}
      {m.state === 'thinking' && <p className="thinking"><Loader2 className="spin" /> Reading your entries…</p>}
      {m.text && <div className="bot-text" aria-live="polite">{render(m.text, byN)}{m.state === 'streaming' && <span className="caret" />}</div>}
      {m.state === 'error' && <p className="danger small">Couldn't get a written answer: {m.error}</p>}
      {m.sources.length > 0 && (m.state === 'done' || m.state === 'streaming') && (
        <div className="sources" aria-label="Sources">
          {m.sources.map((s) => <button key={s.n} className="src" onClick={() => go({ name: 'item', id: s.id })} title={s.text}><i>{s.n}</i>{s.date.replace(/ \d{4}$/, '')}</button>)}
        </div>
      )}
      <p className="ai-note">AI can be wrong. Numbers come from your data; the wording is AI.</p>
    </div>
  );
}

/** Minimal markdown: paragraphs, "- " bullets, **bold**, and [n] citations as chips. */
function render(text: string, byN: Map<number, Snippet>) {
  const inline = (s: string, k: string) => s.split(/(\*\*[^*]+\*\*|\[\d+(?:,\s*\d+)*\])/g).map((part, i) => {
    if (/^\*\*.+\*\*$/.test(part)) return <b key={k + i}>{part.slice(2, -2)}</b>;
    const c = /^\[(\d+(?:,\s*\d+)*)\]$/.exec(part);
    if (c) return <Cites key={k + i} ns={c[1].split(/,\s*/).map(Number)} byN={byN} />;
    return part;
  });
  text = text.replace(/\](\s*)\[(?=\d)/g, ', ').replace(/\[(\d+(?:,\s*\d+)*)\]/g, (_m, g: string) => `[${[...new Set(g.split(/,\s*/))].join(', ')}]`);
  const blocks = text.trim().split(/\n{2,}/);
  return blocks.map((b, bi) => {
    const lines = b.split('\n');
    if (lines.every((l) => /^\s*([-*•]|\d+\.)\s+/.test(l))) return <ul key={bi}>{lines.map((l, li) => <li key={li}>{inline(l.replace(/^\s*([-*•]|\d+\.)\s+/, ''), `${bi}.${li}.`)}</li>)}</ul>;
    return <p key={bi}>{lines.map((l, li) => <span key={li}>{li > 0 && <br />}{inline(l, `${bi}.${li}.`)}</span>)}</p>;
  });
}

/** Citations as one quiet chip: "1–4" opens the first; a single number opens that entry. */
function Cites({ ns, byN }: { ns: number[]; byN: Map<number, Snippet> }) {
  const valid = [...new Set(ns)].filter((n) => byN.has(n)).sort((a, b) => a - b);
  if (!valid.length) return null;
  const parts: string[] = [];
  for (let i = 0; i < valid.length; i++) {
    let j = i; while (j + 1 < valid.length && valid[j + 1] === valid[j] + 1) j++;
    parts.push(j > i + 1 ? `${valid[i]}–${valid[j]}` : j === i + 1 ? `${valid[i]}, ${valid[j]}` : `${valid[i]}`);
    i = j;
  }
  const first = byN.get(valid[0])!;
  return (
    <button className="cite" onClick={() => go({ name: 'item', id: first.id })} aria-label={`Source${valid.length > 1 ? 's' : ''} ${parts.join(', ')}: ${first.date}`}>{parts.join(', ')}</button>
  );
}

// ---- instant cards (no network) -------------------------------------------------------------
/** The tab and its input paint first; the cards follow one frame later, so switching tabs never stalls. */
function LaterInsights(p: { notes: Note[]; onAsk: (q: string) => void }) {
  const [show, setShow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setShow(true), 16); return () => clearTimeout(t); }, []);
  return show ? <Insights {...p} /> : <div className="insights" aria-busy="true" />;
}

/** Results cached per notes array, so revisiting the tab costs nothing until something changes. */
const memo = new WeakMap<Note[], Map<string, unknown>>();
function cached<T>(notes: Note[], key: string, fn: () => T): T {
  let m = memo.get(notes);
  if (!m) memo.set(notes, (m = new Map()));
  if (!m.has(key)) m.set(key, fn());
  return m.get(key) as T;
}
/** Each card computes in its own frame (staggered), so no single frame does all the counting. */
function Stagger({ i, children }: { i: number; children: () => React.ReactNode }) {
  const [on, setOn] = useState(false);
  useEffect(() => { const t = setTimeout(() => setOn(true), i * 20); return () => clearTimeout(t); }, [i]);
  return on ? <>{children()}</> : <section className="ins-card ins-wait" aria-hidden />;
}

function Insights({ notes, onAsk }: { notes: Note[]; onAsk: (q: string) => void }) {
  const ai = useAi();
  return (
    <div className="insights">
      {!ai.enabled && (
        <a className="ai-cta" href="#/settings"><Sparkles /><span><b>Turn on AI</b><small>Transcripts, English translations, mood and written answers. Off by default.</small></span></a>
      )}
      <Stagger i={0}>{() => <WeekCard notes={notes} onAsk={onAsk} />}</Stagger>
      <Stagger i={1}>{() => <RegularCard notes={notes} onAsk={onAsk} />}</Stagger>
      <Stagger i={2}>{() => <MoodCard notes={notes} onAsk={onAsk} />}</Stagger>
      <Stagger i={3}>{() => <TodayCard notes={notes} onAsk={onAsk} />}</Stagger>
    </div>
  );
}

type CardP = { notes: Note[]; onAsk: (q: string) => void };
function WeekCard({ notes, onAsk }: CardP) {
  const now = todayYmd();
  const week = weekRange(now, 0);
  const rep = cached(notes, `rep:${now}`, () => report(notes, week, now));
  const written = new Set(rep.daysWritten);
  const weekMood = new Map(rep.mood.points.map((p) => [p.day, p.score]));
  return (
    <section className="ins-card"><button className="ins-ask" onClick={() => onAsk('What did I do this week?')} aria-label="Ask: What did I do this week?">Ask <ArrowUp /></button>
      <h2>This week <small>{dayShort(week.from)} – {dayShort(week.to)}</small></h2>
      <div className="ins-stats">
        <div><b>{rep.entries}</b><small>entries</small></div>
        <div><b>{rep.daysWritten.length}/{rep.daysSoFar}</b><small>days</small></div>
        <div><b>{rep.voiceMinutes}</b><small>voice min</small></div>
        <div><b>{rep.tasksDone.length}</b><small>done</small></div>
      </div>
      <div className="week-dots" role="list" aria-label="Days written this week">
        {Array.from({ length: 7 }, (_, i) => addDays(week.from, i)).map((d) => {
          const sc = weekMood.get(d);
          return (
            <span key={d} role="listitem" className={`wd ${written.has(d) ? 'on' : ''} ${d > now ? 'future' : ''} ${d === now ? 'today' : ''}`}
              aria-label={`${dayShort(d)}: ${written.has(d) ? 'written' : d > now ? 'ahead' : 'no entry'}${sc != null ? `, mood ${moodWord(sc)}` : ''}`}>
              <i>{parseYmd(d).toLocaleDateString('en-GB', { weekday: 'narrow' })}</i>
            </span>
          );
        })}
      </div>
    </section>
  );
}
function RegularCard({ notes, onAsk }: CardP) {
  const now = todayYmd();
  const st = cached(notes, `st:${now}`, () => streaks(notes, now));
  const grid = cached(notes, `heat:${now}`, () => heatmap(notes, 12, now));
  return (
    <section className="ins-card"><button className="ins-ask" onClick={() => onAsk('How regular was I this week?')} aria-label="Ask: How regular was I this week?">Ask <ArrowUp /></button>
      <h2>Regularity <small>{st.current ? `${st.current}-day streak` : st.writtenToday ? 'Wrote today' : 'No streak yet'} · best {st.longest}</small></h2>
      <Heat grid={grid} />
    </section>
  );
}
function MoodCard({ notes, onAsk }: CardP) {
  const now = todayYmd();
  const ai = useAi();
  const month = cached(notes, `mood:${now}`, () => moodSeries(notes, { from: addDays(now, -29), to: now, label: 'the last 30 days' }));
  const pending = cached(notes, 'pending', () => notes.filter((n) => n.kind === 'journal' && !n.trashed && !n.mood && !n.ai).length);
  return (
    <section className="ins-card"><button className="ins-ask" onClick={() => onAsk('How was my mood this week?')} aria-label="Ask: How was my mood this week?">Ask <ArrowUp /></button>
      <h2>Mood <small>last 30 days{month.avg != null ? ` · ${moodWord(month.avg)} on average` : ''}</small></h2>
      <MoodLine points={month.points} />
      {(month.fromAi > 0 || pending > 0) && <p className="ins-foot">{month.fromAi} of {month.fromAi + month.fromYou} guessed by AI from what you wrote{pending && ai.enabled ? ` · ${pending} still being read` : ''}</p>}
    </section>
  );
}
function TodayCard({ notes, onAsk }: CardP) {
  const now = todayYmd();
  const plan = cached(notes, `plan:${now}`, () => todayPlan(notes, now));
  return (
    <section className="ins-card"><button className="ins-ask" onClick={() => onAsk('What did I plan for today?')} aria-label="Ask: What did I plan for today?">Ask <ArrowUp /></button>
      <h2>Today <small>{dayShort(now)}</small></h2>
      {plan.due.length + plan.overdue.length + plan.dated.length === 0
        ? <p className="ins-empty">Nothing due or dated today.</p>
        : <ul className="ins-list">
            {plan.overdue.slice(0, 3).map(({ t }) => <li key={t.id} className="overdue">{t.text}<small>overdue · {dayShort(t.due!)}</small></li>)}
            {plan.due.slice(0, 5).map(({ t }) => <li key={t.id}>{t.text}<small>due today</small></li>)}
            {plan.dated.slice(0, 3).map((n) => <li key={n.id}>{n.title || 'Untitled'}<small>dated today</small></li>)}
          </ul>}
    </section>
  );
}

/** GitHub contribution grid: one hue, darker = more entries; weeks are columns. */
function Heat({ grid }: { grid: { day: string; count: number; future: boolean }[][] }) {
  const level = (c: number) => (c === 0 ? 0 : c === 1 ? 1 : c === 2 ? 2 : 3);
  return (
    <div className="heat" role="img" aria-label={`Journal entries per day, last ${grid.length} weeks`}>
      {grid.map((col, i) => (
        <div key={i} className="heat-col">
          {col.map((c) => <span key={c.day} className={`hc l${level(c.count)} ${c.future ? 'future' : ''}`} title={`${dayShort(c.day)}: ${c.count} entr${c.count === 1 ? 'y' : 'ies'}`} />)}
        </div>
      ))}
      <span className="heat-legend" aria-hidden><small>Less</small><i className="hc l0" /><i className="hc l1" /><i className="hc l2" /><i className="hc l3" /><small>More</small></span>
    </div>
  );
}

/** One series, so no legend; gaps where no mood was recorded; points carry a tooltip. */
function MoodLine({ points }: { points: { day: string; score: number | null }[] }) {
  const W = 300, H = 72, P = 6;
  const x = (i: number) => P + (i * (W - 2 * P)) / Math.max(1, points.length - 1);
  const y = (s: number) => P + ((5 - s) * (H - 2 * P)) / 4;
  const scored = points.map((p, i) => ({ ...p, i })).filter((p) => p.score != null) as { day: string; score: number; i: number }[];
  if (!scored.length) return <p className="ins-empty">No moods yet. Pick an emoji on an entry{' '}or turn on AI to estimate it.</p>;
  // connect consecutive points only; a missing day breaks the line
  const segs: string[] = [];
  let cur = '';
  points.forEach((p, i) => {
    if (p.score == null) { if (cur) segs.push(cur); cur = ''; return; }
    cur += `${cur ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.score).toFixed(1)}`;
  });
  if (cur) segs.push(cur);
  return (
    <figure className="mood-line">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
        <line x1={P} x2={W - P} y1={y(3)} y2={y(3)} className="mid" />
        {segs.map((d, i) => <path key={i} d={d} />)}
        {scored.map((p) => <circle key={p.day} cx={x(p.i)} cy={y(p.score)} r={3}><title>{`${dayShort(p.day)}: ${moodWord(p.score)}`}</title></circle>)}
      </svg>
      <figcaption className="mood-axis"><span>😄</span><span>😐</span><span>😢</span></figcaption>
      <table className="sr-only"><caption>Mood by day</caption><tbody>{scored.map((p) => <tr key={p.day}><th>{dayShort(p.day)}</th><td>{moodWord(p.score)}</td></tr>)}</tbody></table>
    </figure>
  );
}
