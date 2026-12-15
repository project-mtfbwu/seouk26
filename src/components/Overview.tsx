/**
 * Ask → Overview: one glance at a period (Today / This week / This month).
 * Top: an AI summary that refreshes itself in the background (shown from the
 * saved copy, so opening is instant). Below: things you can tick today, then
 * numbers counted on this device. Every section has "Ask about this →".
 */
import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, Loader2, RefreshCw, Share2, Sparkles, Sun } from 'lucide-react';
import { useAi } from '../lib/ai';
import { go } from '../lib/router';
import { heatmap, moodSeries, moodWord, report, streaks, todayPlan } from '../lib/insights';
import { addDays, parseYmd } from '../lib/calendar';
import { counts, dayStatus, dueToday, habitStats } from '../lib/habits';
import { habitToday, toggleAll, useHabitData } from '../lib/habitStore';
import { PERIODS, periodLabel, periodRange, type Digest, type Period } from '../lib/overview';
import { runOverview, setPrefs, useDigest, useOverviewStatus, usePrefs } from '../lib/overviewStore';
import { relLabel } from '../lib/format';
import type { Note } from '../lib/types';
import { setDone } from './Tasks';
import { PushDevice } from './HabitReminder';
import { usePushStatus } from '../lib/push';

let lastPeriod: Period = 'today';
const dayShort = (d: string) => parseYmd(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const ask = (q: string) => go({ name: 'ask', view: 'chat', q });

export function Overview({ notes }: { notes: Note[] }) {
  const [period, setPeriodState] = useState<Period>(lastPeriod);
  const setPeriod = (p: Period) => { lastPeriod = p; setPeriodState(p); };
  const ai = useAi();
  // Auto-refresh: on open and on period change; runOverview itself checks "changed + 30 min old" and the daily cap.
  useEffect(() => { if (ai.enabled) void runOverview(period); }, [period, ai.enabled]);
  const today = habitToday();
  const range = periodRange(period, today);
  return (
    <div className="ov">
      <div className="ov-top">
        <div className="seg ov-seg" role="group" aria-label="Period">
          {PERIODS.map((p) => <button key={p.id} className={p.id === period ? 'on' : ''} aria-pressed={p.id === period} onClick={() => setPeriod(p.id)}>{p.label}</button>)}
        </div>
        <button className="pill-btn ov-share" onClick={() => go({ name: 'share', period: period === 'today' ? 'today' : 'week' })}><Share2 aria-hidden /> Share</button>
      </div>
      <Summary period={period} rangeText={periodLabel(range)} />
      {period === 'today' && <TodayList notes={notes} today={today} />}
      <Numbers notes={notes} period={period} today={today} />
      <MorningSetting />
    </div>
  );
}

// ---- AI summary -------------------------------------------------------------------------------
function Summary({ period, rangeText }: { period: Period; rangeText: string }) {
  const ai = useAi();
  const d = useDigest(period);
  const st = useOverviewStatus(period);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 60_000); return () => clearInterval(t); }, []);
  if (!ai.enabled) {
    return (
      <a className="ai-cta" href="#/settings"><Sparkles /><span><b>Turn on AI for the story of your day</b><small>The numbers below work without it. Off by default.</small></span></a>
    );
  }
  const label = PERIODS.find((p) => p.id === period)!.label;
  return (
    <section className="ins-card ov-sum" aria-labelledby="ov-sum-h" aria-busy={st.busy}>
      <div className="ov-sum-top">
        <h2 id="ov-sum-h"><Sparkles /> {label} <small>{rangeText}</small></h2>
        <button className="icon-btn" onClick={() => runOverview(period, true)} disabled={st.busy} aria-label={`Refresh the ${label.toLowerCase()} summary`}>
          {st.busy ? <Loader2 className="spin" /> : <RefreshCw />}
        </button>
      </div>
      {d ? <DigestBody d={d} /> : st.busy ? <SkeletonLines /> : <p className="ins-empty">Nothing written {period === 'today' ? 'today' : `this ${period}`} yet. Write or record something and your story will appear here.</p>}
      <p className="ov-meta" aria-live="polite">
        {st.busy ? 'Updating…' : st.error ? <span className="danger">Couldn't update: {st.error}</span> : d ? `Updated ${relLabel(d.at)}${d.sources.length ? ` · from ${d.sources.length} entr${d.sources.length === 1 ? 'y' : 'ies'}` : ''} · AI can be wrong` : ''}
      </p>
      <button className="ov-ask" onClick={() => ask(period === 'today' ? 'What did I do today?' : `What did I do ${label.toLowerCase()}?`)}>Ask about this <ArrowRight /></button>
    </section>
  );
}

function DigestBody({ d }: { d: Digest }) {
  const byN = new Map(d.sources.map((s) => [s.n, s]));
  return (
    <>
      {d.paras?.length ? (
        <>
          {d.headline && <h3 className="ov-title">{d.headline}</h3>}
          <div className="ov-story">{d.paras.map((t, i) => <p key={i}>{withCites(t, byN)}</p>)}</div>
          {d.thread && <p className="ov-thread"><b>The thread</b> {d.thread}</p>}
        </>
      ) : (
        <>
          {d.headline && <p className="ov-head">{d.headline}</p>}
          {d.bullets.length > 0 && <ul className="ov-bullets">{d.bullets.map((b, i) => <li key={i}>{withCites(b, byN)}</li>)}</ul>}
        </>
      )}
      {d.next && <p className="ov-next"><b>Next</b> {d.next}</p>}
      {d.sources.length > 0 && (
        <div className="sources" aria-label="Sources">
          {d.sources.map((s) => <button key={s.n} className="src" onClick={() => go({ name: 'item', id: s.id })} title={`Open entry ${s.n}`}><i>{s.n}</i>{s.date.replace(/ \d{4}$/, '')}</button>)}
        </div>
      )}
    </>
  );
}

/** "[1, 3]" → small superscript numbers; the full-size buttons are in the Sources row below. */
function withCites(text: string, byN: Map<number, Digest['sources'][number]>) {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(/\s*\[([\d,\s]+)\]/g)) {
    out.push(text.slice(last, m.index));
    for (const n of m[1].split(/,\s*/).map(Number)) {
      if (byN.has(n)) out.push(<sup key={`${m.index}-${n}`} className="cite-n" aria-label={`source ${n}`}>{n}</sup>);
    }
    last = m.index! + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

const SkeletonLines = () => <div className="ov-skel" aria-hidden><i /><i /><i /></div>;

// ---- today: tick habits and tasks right here ----------------------------------------------------
function TodayList({ notes, today }: { notes: Note[]; today: string }) {
  const { habits, marksOf } = useHabitData();
  const due = habits.filter((h) => !h.archived && dueToday(h, marksOf(h.id), today));
  const plan = useMemo(() => todayPlan(notes, today), [notes, today]);
  const tasks = [...plan.overdue, ...plan.due];
  return (
    <section className="ins-card" aria-labelledby="ov-today-h">
      <h2 id="ov-today-h">To do today <small>{dayShort(today)}</small></h2>
      {due.length + tasks.length === 0
        ? <p className="ins-empty">No habits or tasks due today.</p>
        : <ul className="ov-checks">
            {due.map((h) => {
              const m = marksOf(h.id)(today);
              const done = counts(dayStatus(h, m));
              return (
                <li key={h.id}>
                  <button className={`ov-tick ${done ? 'on' : ''}`} role="checkbox" aria-checked={done} onClick={() => toggleAll(h, today, !done, m)} aria-label={`${h.title}: ${done ? 'done' : 'not done'}`}>{done && <Check />}</button>
                  <a href={`#/habit/${h.id}`} className={done ? 'done' : ''}><span><span aria-hidden>{h.icon}</span> {h.title}</span><small>habit{h.steps.length ? ` · ${h.steps.length} steps` : ''}</small></a>
                </li>
              );
            })}
            {tasks.map(({ t, list }) => (
              <li key={t.id}>
                <button className="ov-tick" role="checkbox" aria-checked={false} onClick={() => setDone(list.id, t.id, true)} aria-label={`Mark "${t.text}" done`} />
                <a href={`#/task/${list.id}/${t.id}`}>{t.text}<small className={t.due! < today ? 'danger' : ''}>{t.due! < today ? `overdue · ${dayShort(t.due!)}` : 'due today'} · {list.title || 'Tasks'}</small></a>
              </li>
            ))}
          </ul>}
      <button className="ov-ask" onClick={() => ask('What did I plan for today?')}>Ask about this <ArrowRight /></button>
    </section>
  );
}

// ---- numbers, counted on the device -------------------------------------------------------------
function Numbers({ notes, period, today }: { notes: Note[]; period: Period; today: string }) {
  const range = periodRange(period, today);
  const rep = useMemo(() => report(notes, range, today), [notes, range.from, range.to, today]);
  const moodRange = period === 'today' ? { from: addDays(today, -6), to: today, label: 'the last 7 days' } : range;
  const mood = useMemo(() => moodSeries(notes, moodRange), [notes, moodRange.from, moodRange.to]);
  const st = useMemo(() => streaks(notes, today), [notes, today]);
  const grid = useMemo(() => heatmap(notes, 12, today), [notes, today]);
  const { habits, marksOf } = useHabitData();
  const hs = useMemo(() => habits.filter((h) => !h.archived && !h.paused).map((h) => ({ h, s: habitStats(h, marksOf(h.id), today) })), [habits, marksOf, today]);
  const when = period === 'today' ? 'today' : `this ${period}`;
  return (
    <>
      <section className="ins-card" aria-labelledby="ov-num-h">
        <h2 id="ov-num-h">In numbers <small>{when}</small></h2>
        <div className="ins-stats">
          <div><b>{rep.entries}</b><small>entries</small></div>
          {period !== 'today' && <div><b>{rep.daysWritten.length}/{rep.daysSoFar}</b><small>days written</small></div>}
          <div><b>{rep.voiceMinutes}</b><small>voice min</small></div>
          <div><b>{rep.tasksDone.length}</b><small>tasks done</small></div>
        </div>
        {rep.topTags.length > 0 && <p className="ov-tags">{rep.topTags.map(([t, n]) => <a key={t} href={`#/tag/${encodeURIComponent(t)}`} className="chip">#{t} <small>{n}</small></a>)}</p>}
      </section>

      <section className="ins-card" aria-labelledby="ov-mood-h">
        <h2 id="ov-mood-h">Mood <small>{moodRange.label === 'the last 7 days' ? 'last 7 days' : when}{mood.avg != null ? ` · ${moodWord(mood.avg)} on average` : ''}</small></h2>
        <MoodLine points={mood.points} />
        {mood.fromAi > 0 && <p className="ins-foot">{mood.fromAi} of {mood.fromAi + mood.fromYou} guessed by AI from what you wrote</p>}
        <button className="ov-ask" onClick={() => ask(`How was my mood ${period === 'today' ? 'this week' : when}?`)}>Ask about this <ArrowRight /></button>
      </section>

      {hs.length > 0 && (
        <section className="ins-card" aria-labelledby="ov-hab-h">
          <h2 id="ov-hab-h">Habits <small>last 30 days</small></h2>
          <ul className="ov-habits">
            {hs.map(({ h, s }) => (
              <li key={h.id}>
                <a href={`#/habit/${h.id}`}><span aria-hidden>{h.icon}</span> {h.title}</a>
                <span className="ov-bar" role="img" aria-label={s.rate30 == null ? 'No days yet' : `${Math.round(s.rate30 * 100)}% of scheduled days`}><i style={{ width: `${Math.round((s.rate30 ?? 0) * 100)}%` }} /></span>
                <small>{s.rate30 == null ? 'New' : `${Math.round(s.rate30 * 100)}% · ${s.current} ${s.unit}${s.current === 1 ? '' : 's'} streak`}{s.badDays ? ` · ${s.badDays} bad day${s.badDays === 1 ? '' : 's'}` : ''}</small>
              </li>
            ))}
          </ul>
          <button className="ov-ask" onClick={() => ask('How consistent was I with my habits this week?')}>Ask about this <ArrowRight /></button>
        </section>
      )}

      <section className="ins-card" aria-labelledby="ov-reg-h">
        <h2 id="ov-reg-h">Regularity <small>{st.current ? `${st.current}-day streak` : st.writtenToday ? 'Wrote today' : 'No streak yet'} · best {st.longest}</small></h2>
        <Heat grid={grid} />
        <button className="ov-ask" onClick={() => ask('How regular was I this week?')}>Ask about this <ArrowRight /></button>
      </section>
    </>
  );
}

// ---- morning review push ----------------------------------------------------------------------
function MorningSetting() {
  const prefs = usePrefs();
  const push = usePushStatus();
  const m = prefs.morning ?? { on: false, time: '07:30' };
  const set = (x: Partial<typeof m>) => setPrefs({ morning: { ...m, ...x } });
  return (
    <section className="ins-card ov-morning" aria-labelledby="ov-morn-h">
      <h2 id="ov-morn-h"><Sun /> Morning review</h2>
      <label className="switch-row"><input type="checkbox" checked={m.on} onChange={(e) => set({ on: e.target.checked })} /> Remind me each morning</label>
      {m.on && (
        <label className="field"><span>At</span><input type="time" value={m.time} onChange={(e) => e.target.value && set({ time: e.target.value })} /></label>
      )}
      <p className="muted small">The notification only says "Your morning review is ready", never what's in it. Opening it brings you here.</p>
      {m.on && push !== 'on' && <PushDevice />}
    </section>
  );
}

// ---- charts (moved from the old Ask tab) ------------------------------------------------------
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
  if (!scored.length) return <p className="ins-empty">No moods yet. Pick an emoji on an entry or turn on AI to estimate it.</p>;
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
