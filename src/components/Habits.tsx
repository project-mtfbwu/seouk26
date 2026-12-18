import { useEffect, useMemo, useState } from 'react';
import {
  Archive, ArchiveRestore, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, Flame, Layers, Link2,
  Mic, MoreHorizontal, Pause, Pencil, Play, Plus, Settings2, SkipForward, Timer, Trash2, Users } from 'lucide-react';
import { addDays, parseYmd, weekStart } from '../lib/calendar';
import { go, back } from '../lib/router';
import { getState, useStore } from '../lib/store';
import { toast } from '../lib/ui';
import {
  counts, dayStatus, dueToday, habitStats, K, minutesDone, minutesOf, on, orderForDay, progress, repeatLabel, scheduledOn,
  stepsFor, TEMPLATES, weekCount, weekOf, type DayMarks, type Habit, type MarksOf, type Status, type StepType,
} from '../lib/habits';
import {
  deleteHabit, duplicateHabit, fromTemplate, habitToday, saveHabit, seedStarterHabits, setHabitPrefs,
  setMinimum, setSkip, toggleAll, toggleStep, useHabitData, useHabitPrefs,
} from '../lib/habitStore';
import { Header } from './Header';
import { SessionPlayer } from './HabitSession';

export const COLORS: { id: string; label: string; css: string }[] = [
  { id: 'accent', label: 'Blue', css: 'var(--accent)' },
  { id: 'journal', label: 'Teal', css: 'var(--kind-journal)' },
  { id: 'note', label: 'Gold', css: 'var(--kind-note)' },
  { id: 'task', label: 'Green', css: 'var(--kind-task)' },
  { id: 'video', label: 'Purple', css: 'var(--kind-video)' },
  { id: 'due', label: 'Orange', css: 'var(--kind-due)' },
];
export const colorCss = (id: string) => COLORS.find((c) => c.id === id)?.css ?? 'var(--accent)';
export const ICONS = ['🧘', '🗣️', '📚', '🏃', '💧', '✍️', '🎧', '🛏️', '🍎', '🎸', '🙏', '💪', '🧠', '☀️', '🌙', '📵'];
export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const fmtDay = (d: string) => parseYmd(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtTime = (t?: string) => {
  if (!t) return 'Anytime';
  const [h, m] = t.split(':').map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};
export const STATUS_WORD: Record<Status, string> = { done: 'Done', minimum: 'Minimum (bad day)', partial: 'Partly done', skipped: 'Skipped', open: 'Not done' };
const STEP_ICON: Record<StepType, React.ReactNode> = { check: null, timer: <Timer aria-label="Timer" />, record: <Mic aria-label="Record" /> };

// =============================================================================================
// The tab: today's habits as a to-do list (not a timetable). Stacked habits are joined by a line.
// =============================================================================================
export function HabitStackView({ day: dayParam }: { day?: string }) {
  const { habits, marksOf } = useHabitData();
  const prefs = useHabitPrefs();
  const today = useMemo(() => habitToday(), [prefs.dayEnds]); // eslint-disable-line react-hooks/exhaustive-deps
  const day = dayParam ?? today;
  const synced = useStore((s) => !!s.lastSyncedAt);
  const [settings, setSettings] = useState(false);
  const [session, setSession] = useState<Habit | null>(null);
  useEffect(() => { if (synced) seedStarterHabits(); }, [synced]);

  const live = habits.filter((h) => !h.archived);
  const due = live.filter((h) => dueToday(h, marksOf(h.id), day));
  const notToday = live.filter((h) => !due.includes(h));
  const ordered = orderForDay(due);
  const doneN = due.filter((h) => counts(dayStatus(h, marksOf(h.id)(day)))).length;
  const minDone = due.reduce((s, h) => s + minutesDone(h, marksOf(h.id)(day)), 0);
  const minTotal = due.reduce((s, h) => s + minutesOf(h), 0);
  const future = day > today;
  const setDay = (d: string) => go({ name: 'habits', day: d === today ? undefined : d }, true);

  return (
    <section className="view habits">
      <Header title="HabitStack" sub={day === today ? `Today · ${fmtDay(day)}` : fmtDay(day)}
        right={<>
          <button className="icon-btn" onClick={() => setSettings(true)} aria-label="HabitStack settings" title="Settings"><Settings2 /></button>
          <button className="pill-btn" onClick={() => go({ name: 'habit-edit', id: 'new' })}><Plus /> New</button>
        </>} />
      <WeekStrip day={day} today={today} habits={live} marksOf={marksOf} onPick={setDay} />
      <div className="hb-list">
        {due.length > 0 && (
          <div className="hb-summary" aria-live="polite">
            <span><b>{doneN}/{due.length}</b> done{minTotal ? <> · <b>{minDone}</b> of {minTotal} min</> : null}</span>
            <span className="hb-bar" aria-hidden><i style={{ width: `${due.length ? (doneN / due.length) * 100 : 0}%` }} /></span>
          </div>
        )}
        {ordered.map(({ h, stacked }, i) => (
          <HabitCard key={h.id} h={h} day={day} today={today} future={future} marks={marksOf(h.id)} stacked={stacked}
            stackNext={!!ordered[i + 1]?.stacked} onStart={() => setSession(h)} habits={habits} />
        ))}
        {!habits.length && <HabitEmpty />}
        {habits.length > 0 && !due.length && <div className="empty small"><Layers /><h2>Nothing scheduled {day === today ? 'today' : 'this day'}</h2><p>Rest day. Habits on other days are below.</p></div>}
        {notToday.length > 0 && <NotToday list={notToday} day={day} marksOf={marksOf} />}
        {habits.length > 0 && <p className="hb-foot muted small">Tick a step when you've done it. The minimum version still counts, and is kept as a “bad day”. A planned skip never breaks a streak.</p>}
      </div>
      {settings && <HabitSettings onClose={() => setSettings(false)} />}
      {session && <SessionPlayer h={session} day={day} marks={marksOf(session.id)(day)} onClose={() => setSession(null)} />}
    </section>
  );
}

function WeekStrip({ day, today, habits, marksOf, onPick }: { day: string; today: string; habits: Habit[]; marksOf: (id: string) => MarksOf; onPick: (d: string) => void }) {
  const first = weekStart();
  const start = weekOf(day, first);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return (
    <div className="hb-week">
      <button className="icon-btn hb-prev" onClick={() => onPick(addDays(day, -7))} aria-label="Previous week"><ChevronLeft /></button>
      <span className="hb-range" aria-hidden>{parseYmd(days[0]).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} – {parseYmd(days[6]).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
      <div className="hb-days" role="list">
        {days.map((d) => {
          const due = habits.filter((h) => dueToday(h, marksOf(h.id), d));
          const done = due.filter((h) => counts(dayStatus(h, marksOf(h.id)(d)))).length;
          const p = due.length ? done / due.length : 0;
          return (
            <button key={d} role="listitem" className={`hb-day ${d === day ? 'on' : ''} ${d === today ? 'today' : ''} ${d > today ? 'future' : ''}`}
              onClick={() => onPick(d)} aria-current={d === day ? 'date' : undefined} aria-label={`${fmtDay(d)}: ${due.length ? `${done} of ${due.length} done` : 'nothing scheduled'}`}>
              <small>{parseYmd(d).toLocaleDateString('en-GB', { weekday: 'narrow' })}</small>
              <b>{parseYmd(d).getDate()}</b>
              <i className={`hb-dot ${p === 1 && due.length ? 'full' : ''}`} style={{ ['--p' as string]: p }} />
            </button>
          );
        })}
      </div>
      <button className="icon-btn hb-next" onClick={() => onPick(addDays(day, 7))} aria-label="Next week"><ChevronRight /></button>
      {day !== today && <button className="link-btn hb-today" onClick={() => onPick(today)}>Today</button>}
    </div>
  );
}

function HabitCard({ h, day, today, future, marks, stacked, stackNext, onStart, habits }: {
  h: Habit; day: string; today: string; future: boolean; marks: MarksOf; stacked: boolean; stackNext: boolean; onStart: () => void; habits: Habit[];
}) {
  const m = marks(day);
  const st = dayStatus(h, m);
  const steps = stepsFor(h, m);
  const doneSteps = steps.filter((s) => on(m, K.step(s.id))).length;
  const [open, setOpen] = useState(false);
  const [skipMenu, setSkipMenu] = useState(false);
  const p = progress(h, m);
  const stats = useMemo(() => (day === today ? habitStats(h, marks, today) : null), [h, marks, day, today]);
  const afterName = h.after?.habitId ? habits.find((x) => x.id === h.after!.habitId)?.title : h.after?.text;
  const weekly = h.repeat.kind === 'weekly' ? `${weekCount(h, marks, day)}/${h.repeat.times} this week` : null;
  const full = st === 'done';
  const tick = () => {
    if (future) { toast('That day hasn’t come yet'); return; }
    toggleAll(h, day, !full, m);
    if (!full) { navigator.vibrate?.(12); nextUp(h, habits, day); }
  };
  return (
    <article className={`hb-card st-${st} ${stacked ? 'stacked' : ''} ${stackNext ? 'stack-next' : ''}`} style={{ ['--hb' as string]: colorCss(h.color) }}>
      <div className="hb-rail" aria-hidden><span className="hb-icon">{h.icon}</span></div>
      <div className="hb-main">
        <div className="hb-meta">
          <span>{fmtTime(h.time)}</span>
          {minutesOf(h) > 0 && <span>{minutesOf(h)} min</span>}
          {afterName && <span className="hb-after"><Link2 /> after {afterName}</span>}
          {weekly && <span>{weekly}</span>}
        </div>
        <button className="hb-title" onClick={() => go({ name: 'habit', id: h.id })}>{h.title}</button>
        <div className="hb-tags">
          {steps.length > 0 && (
            <button className="hb-chip" onClick={() => setOpen(!open)} aria-expanded={open}>
              <Check aria-hidden /> {doneSteps}/{steps.length}<span className="sr-only"> steps done</span> <ChevronDown aria-hidden className={open ? 'up' : ''} />
            </button>
          )}
          {st === 'minimum' && <span className="hb-badge min">Minimum</span>}
          {st === 'skipped' && <span className="hb-badge">Skipped · {String(m?.[K.skip]?.v)}</span>}
          {stats && stats.current > 1 && <span className="hb-badge streak"><Flame /> {stats.current} {stats.unit === 'week' ? 'weeks' : 'days'}</span>}
          {stats?.missedYesterday && !counts(st) && <span className="hb-badge warn">Missed last time · don’t miss twice</span>}
        </div>
        {open && (
          <div className="hb-open">
            <ul className="hb-steps">
              {steps.map((s) => {
                const d = on(m, K.step(s.id));
                return (
                  <li key={s.id} className={d ? 'done' : ''}>
                    <button className="rm-check" role="checkbox" aria-checked={d} aria-label={s.title} disabled={future} onClick={() => toggleStep(h, day, s.id, !d)}><Check /></button>
                    <span className="hb-step-t">{s.title}</span>
                    <small>{STEP_ICON[s.type]}{s.min ? `${s.min} min` : ''}</small>
                  </li>
                );
              })}
            </ul>
            {h.minimum && (
              <label className={`hb-minrow ${on(m, K.min) ? 'done' : ''}`}>
                <button className="rm-check" role="checkbox" aria-checked={on(m, K.min)} aria-label={`Minimum: ${h.minimum}`} disabled={future} onClick={() => setMinimum(h, day, !on(m, K.min))}><Check /></button>
                <span><small>Bad day? Minimum:</small> {h.minimum}</span>
              </label>
            )}
            <div className="hb-actions">
              {!future && steps.length > 0 && !full && <button className="pill-btn" onClick={onStart}><Play /> Start</button>}
              {!future && st !== 'skipped' && !counts(st) && (
                <span className="hb-skipwrap">
                  <button className="link-btn" onClick={() => setSkipMenu(!skipMenu)} aria-expanded={skipMenu}><SkipForward /> Skip</button>
                  {skipMenu && <span className="hb-reasons">{['Sick', 'Travel', 'Rest day', 'Other'].map((r) => <button key={r} onClick={() => { setSkip(h, day, r); setSkipMenu(false); }}>{r}</button>)}</span>}
                </span>
              )}
              {st === 'skipped' && <button className="link-btn" onClick={() => setSkip(h, day, '')}>Undo skip</button>}
              <button className="link-btn" onClick={() => go({ name: 'habit', id: h.id })}>Details</button>
            </div>
          </div>
        )}
      </div>
      <button className={`hb-tick ${full ? 'on' : ''} ${st === 'minimum' ? 'min' : ''}`} role="checkbox" aria-checked={full || st === 'minimum' ? true : p > 0 ? 'mixed' : false}
        aria-label={`${h.title}: ${STATUS_WORD[st]}`} onClick={tick} style={{ ['--p' as string]: st === 'minimum' ? 1 : p }}>
        <Check />
      </button>
    </article>
  );
}

/** Habit stacking: finishing one habit points straight at the next in its stack. */
export function nextUp(h: Habit, habits: Habit[], day: string) {
  const next = habits.find((x) => x.after?.habitId === h.id && !x.archived && !x.paused && scheduledOn(x, day));
  if (next) toast(`Next up: ${next.icon} ${next.title}`, { label: 'Open', run: () => go({ name: 'habits', day: day === habitToday() ? undefined : day }) });
}

function NotToday({ list, day, marksOf }: { list: Habit[]; day: string; marksOf: (id: string) => MarksOf }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="hb-later">
      <button className="group-head with-action" onClick={() => setOpen(!open)} aria-expanded={open}><span>Not today · {list.length}</span><ChevronDown className={open ? 'up' : ''} /></button>
      {open && list.map((h) => (
        <button key={h.id} className="hb-row" onClick={() => go({ name: 'habit', id: h.id })} style={{ ['--hb' as string]: colorCss(h.color) }}>
          <span className="hb-icon sm">{h.icon}</span>
          <span><b>{h.title}</b><small>{h.paused ? 'Paused' : h.repeat.kind === 'weekly' && scheduledOn(h, day) ? `${weekCount(h, marksOf(h.id), day)}/${h.repeat.times} done this week` : repeatLabel(h.repeat)}</small></span>
        </button>
      ))}
    </div>
  );
}

function HabitEmpty() {
  return (
    <div className="empty">
      <Layers />
      <h2>Build habits one small step at a time</h2>
      <p>Pick a starter or make your own. Stack a new habit after one you already do: “after Meditation, Speaking practice”.</p>
      <div className="hb-templates">
        {TEMPLATES.map((t) => <button key={t.title} className="pill-btn" onClick={() => { const h = fromTemplate(t); toast(`${t.title} added`); go({ name: 'habit', id: h.id }); }}>{t.icon} {t.title}</button>)}
      </div>
    </div>
  );
}

function HabitSettings({ onClose }: { onClose: () => void }) {
  const prefs = useHabitPrefs();
  return (
    <div className="scrim sheet-scrim" onClick={onClose}>
      <div className="sheet form-sheet" role="dialog" aria-label="HabitStack settings" onClick={(e) => e.stopPropagation()}>
        <span className="grabber" />
        <h2>HabitStack</h2>
        <label className="field"><span>My day ends at</span>
          <input type="time" value={prefs.dayEnds} onChange={(e) => setHabitPrefs({ dayEnds: e.target.value || '00:00' })} />
        </label>
        <p className="muted small">Ticks made before this time count for the day before. Useful if you practise after midnight. 00:00 = midnight.</p>
        <button className="pill-btn big" onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

// =============================================================================================
// Detail: streaks, bad days, history grid, which steps get skipped.
// =============================================================================================
export function HabitDetail({ id }: { id: string }) {
  const { habits, marksOf } = useHabitData();
  const h = habits.find((x) => x.id === id);
  const today = habitToday();
  const [menu, setMenu] = useState(false);
  const loading = useStore((s) => s.loading);
  useEffect(() => { if (!h && !loading && getState().ready) go({ name: 'habits' }, true); }, [h, loading]);
  const marks = h ? marksOf(h.id) : () => undefined;
  const s = useMemo(() => (h ? habitStats(h, marks, today) : null), [h, marks, today]);
  if (!h || !s) return null;
  const afterName = h.after?.habitId ? habits.find((x) => x.id === h.after!.habitId)?.title : h.after?.text;
  const next = habits.filter((x) => x.after?.habitId === h.id);
  return (
    <section className="view habit-detail" style={{ ['--hb' as string]: colorCss(h.color) }}>
      <Header title={h.title} sub={h.paused ? 'Paused' : repeatLabel(h.repeat)} onBack={() => back({ name: 'habits' })}
        right={<>
          <button className="pill-btn" onClick={() => go({ name: 'habit-edit', id: h.id })}><Pencil /> Edit</button>
          <span className="menu-wrap">
            <button className="icon-btn" onClick={() => setMenu(!menu)} aria-label="More" aria-expanded={menu}><MoreHorizontal /></button>
            {menu && (
              <div className="menu" role="menu" onClick={() => setMenu(false)}>
                <button role="menuitem" onClick={() => { const c = duplicateHabit(h); toast('Duplicated'); go({ name: 'habit-edit', id: c.id }); }}><Copy /> Duplicate</button>
                {h.groupId
                  ? <button role="menuitem" onClick={() => go({ name: 'community', view: 'group', id: h.groupId })}><Users /> Open group routine</button>
                  : <button role="menuitem" onClick={() => go({ name: 'community', view: 'new-group', id: h.id })}><Users /> Start a group routine</button>}
                <button role="menuitem" onClick={() => { saveHabit({ ...h, paused: !h.paused }); toast(h.paused ? 'Resumed' : 'Paused · streak kept'); }}>{h.paused ? <><Play /> Resume</> : <><Pause /> Pause</>}</button>
                <button role="menuitem" onClick={() => { saveHabit({ ...h, archived: !h.archived }); toast(h.archived ? 'Restored' : 'Archived'); }}>{h.archived ? <><ArchiveRestore /> Unarchive</> : <><Archive /> Archive</>}</button>
                <button role="menuitem" className="danger" onClick={async () => { if (confirm(`Delete “${h.title}” and all its history?`)) { await deleteHabit(h.id); toast('Habit deleted'); go({ name: 'habits' }, true); } }}><Trash2 /> Delete</button>
              </div>
            )}
          </span>
        </>} />
      <div className="hb-detail">
        <div className="hb-hero">
          <span className="hb-icon lg">{h.icon}</span>
          <div>
            <p>{fmtTime(h.time)} · {repeatLabel(h.repeat)}{minutesOf(h) ? ` · ${minutesOf(h)} min` : ''}</p>
            {afterName && <p className="muted"><Link2 /> After {afterName}</p>}
            {next.length > 0 && <p className="muted">Then: {next.map((x) => x.title).join(', ')}</p>}
            <p className="muted small">Since {fmtDay(h.start)}</p>
          </div>
        </div>
        {s.missedYesterday && !counts(dayStatus(h, marks(today))) && <p className="hb-nudge">You missed last time. Missing once barely matters; try not to miss twice. Even the minimum counts.</p>}
        <div className="hb-stats">
          <div><b>{s.current}</b><small>current streak ({s.unit}s)</small></div>
          <div><b>{s.best}</b><small>best streak</small></div>
          <div><b>{s.doneDays + s.badDays}</b><small>days done</small></div>
          <div><b>{s.badDays}</b><small>bad days (minimum)</small></div>
          <div><b>{s.rate30 == null ? '–' : `${Math.round(s.rate30 * 100)}%`}</b><small>last 30 days</small></div>
          <div><b>{s.minutes >= 120 ? `${Math.round(s.minutes / 6) / 10} h` : `${s.minutes} min`}</b><small>total practice</small></div>
        </div>
        <GrowCard h={h} marks={marks} today={today} />
        <SpeakingStats h={h} marks={marks} today={today} />
        <h2 className="hb-h">History</h2>
        <HabitGrid h={h} marks={marks} today={today} />
        <p className="muted small hb-count">{s.skipped} skipped · {s.missed} missed · {s.scheduled} scheduled so far</p>
        {s.steps.length > 0 && (
          <>
            <h2 className="hb-h">Steps</h2>
            <ul className="hb-stepstats">
              {s.steps.map((x) => (
                <li key={x.id}><span>{x.title}</span><span className="hb-bar" aria-hidden><i style={{ width: `${x.of ? (x.done / x.of) * 100 : 0}%` }} /></span><small>{x.done}/{x.of}</small></li>
              ))}
            </ul>
            {s.steps.some((x) => x.of >= 7 && x.done / x.of < 0.5) && <p className="muted small">A step you often skip may be too big. Try shortening it.</p>}
          </>
        )}
        <h2 className="hb-h">Last 14 days</h2>
        <ul className="hb-history">
          {Array.from({ length: 14 }, (_, i) => addDays(today, -i)).filter((d) => d >= h.start).map((d) => {
            const st = dayStatus(h, marks(d));
            const sched = scheduledOn({ ...h, archived: false }, d);
            if (!sched && st === 'open') return null;
            return <li key={d} className={`st-${st}`}><span>{fmtDay(d)}</span><b>{d === today && st === 'open' ? 'Today' : STATUS_WORD[st]}</b>{minutesDone(h, marks(d)) > 0 && <small>{minutesDone(h, marks(d))} min</small>}</li>;
          })}
        </ul>
      </div>
    </section>
  );
}

/**
 * "Grow 1%": after two strong weeks, suggest one small step up. Never automatic.
 * Starting tiny and growing slowly is a design idea from popular books (not peer reviewed);
 * consistency in a stable context is what forms habits (Lally et al. 2010).
 */
function GrowCard({ h, marks, today }: { h: Habit; marks: MarksOf; today: string }) {
  const key = `sk:grow:${h.id}`;
  const [hidden, setHidden] = useState(() => (localStorage.getItem(key) ?? '') > addDays(today, -14));
  const ready = useMemo(() => {
    if (!h.steps.length || h.paused || h.repeat.kind === 'weekly') return false;
    let due = 0, full = 0;
    for (let d = addDays(today, -13); d <= today; d = addDays(d, 1)) {
      if (d < h.start || !scheduledOn({ ...h, archived: false }, d)) continue;
      const st = dayStatus(h, marks(d));
      if (st === 'skipped' || (d === today && st !== 'done')) continue;
      due++; if (st === 'done') full++;
    }
    return due >= 8 && full / due >= 0.8;
  }, [h, marks, today]);
  if (!ready || hidden) return null;
  const shortest = h.steps.reduce((a, b) => (b.min < a.min ? b : a));
  const dismiss = () => { localStorage.setItem(key, today); setHidden(true); };
  return (
    <div className="hb-grow">
      <p><b>Ready to grow a little?</b> You did every step on at least 80% of the last two weeks. One small step up keeps it easy:</p>
      <div className="hb-actions">
        <button className="pill-btn" onClick={() => { saveHabit({ ...h, steps: h.steps.map((s) => (s.id === shortest.id ? { ...s, min: s.min + 1 } : s)) }); toast(`“${shortest.title}” is now ${shortest.min + 1} min`); dismiss(); }}>+1 min on “{shortest.title}”</button>
        <button className="link-btn" onClick={() => go({ name: 'habit-edit', id: h.id })}>Add a step</button>
        <button className="link-btn" onClick={dismiss}>Not now</button>
      </div>
    </div>
  );
}

/** For habits with a Record step: speaking time and words per minute from the transcripts (AI on). */
function SpeakingStats({ h, marks, today }: { h: Habit; marks: MarksOf; today: string }) {
  const notes = useStore((s) => s.notes);
  const rows = useMemo(() => {
    const recSteps = h.steps.filter((s) => s.type === 'record');
    if (!recSteps.length) return [];
    const byId = new Map(notes.map((n) => [n.id, n]));
    const out: { day: string; sec: number; wpm: number | null }[] = [];
    for (let d = today, i = 0; i < 60 && d >= h.start; d = addDays(d, -1), i++) {
      const m = marks(d);
      for (const s of recSteps) {
        const n = byId.get(String(m?.[K.rec(s.id)]?.v ?? ''));
        const a = n?.attachments.find((x) => x.kind === 'audio');
        if (!a) continue;
        const words = a.transcript?.text.trim().split(/\s+/).filter(Boolean).length ?? 0;
        out.push({ day: d, sec: a.duration, wpm: a.transcript && a.duration >= 10 ? Math.round(words / (a.duration / 60)) : null });
      }
    }
    return out;
  }, [h, marks, notes, today]);
  if (!rows.length) return null;
  const withWpm = rows.filter((r) => r.wpm != null);
  return (
    <>
      <h2 className="hb-h">Speaking</h2>
      <ul className="hb-history">
        {rows.slice(0, 10).map((r, i) => <li key={i}><span>{fmtDay(r.day)}</span><b>{Math.round(r.sec)} s</b><small>{r.wpm != null ? `${r.wpm} wpm` : '–'}</small></li>)}
      </ul>
      <p className="muted small">{withWpm.length ? 'Words per minute come from the transcript. ' : 'Turn on AI to see words per minute from transcripts. '}Filler words (“um”, “like”) are not counted: speech-to-text tends to leave them out.</p>
    </>
  );
}

/** GitHub-style grid, 26 weeks: full = done, half = minimum, outline = skipped. */
function HabitGrid({ h, marks, today }: { h: Habit; marks: MarksOf; today: string }) {
  const first = weekStart();
  const start = addDays(weekOf(today, first), -7 * 25);
  const cols = Array.from({ length: 26 }, (_, w) => Array.from({ length: 7 }, (_, i) => addDays(start, w * 7 + i)));
  const live = { ...h, archived: false };
  return (
    <div className="heat hb-grid" role="img" aria-label="Habit history, last 26 weeks">
      {cols.map((col, i) => (
        <div key={i} className="heat-col">
          {col.map((d) => {
            const st = dayStatus(h, marks(d));
            const cls = d > today || d < h.start ? 'future' : st === 'done' ? 'l3' : st === 'minimum' ? 'l1 min' : st === 'skipped' ? 'skip' : st === 'partial' ? 'l1' : scheduledOn(live, d) ? 'l0' : 'off';
            return <span key={d} className={`hc ${cls}`} title={`${fmtDay(d)}: ${STATUS_WORD[st]}`} />;
          })}
        </div>
      ))}
      <span className="heat-legend" aria-hidden><i className="hc l3" /><small>Done</small><i className="hc l1 min" /><small>Minimum</small><i className="hc skip" /><small>Skipped</small></span>
    </div>
  );
}

// =============================================================================================
// Editor
// =============================================================================================
/** Would stacking `h` after `candidate` make a loop? */
export function stacksOn(candidate: Habit, id: string, all: Habit[]): boolean {
  let cur: Habit | undefined = candidate;
  for (let i = 0; cur && i < 50; i++) { if (cur.after?.habitId === id) return true; cur = all.find((x) => x.id === cur!.after?.habitId); }
  return false;
}

export type { DayMarks };
