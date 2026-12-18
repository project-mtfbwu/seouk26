/**
 * HabitStack logic, pure (no React, no storage) so it is unit-tested.
 *
 * A habit repeats on a schedule and is split into small steps you tick off.
 * Ticks live in one encrypted "log" row per habit per month. Each tick is a
 * mark { v, at }: when two devices edit the same month offline, the logs are
 * merged mark by mark (newest `at` wins), so no tick is lost. This is a
 * last-writer-wins map, a basic CRDT (Shapiro et al., SSS 2011).
 *
 * Design choices and their evidence are in docs/HABITS_PLAN.md:
 * - "After …" cues = implementation intentions (Gollwitzer & Sheeran 2006).
 * - Missing one day barely affects habit formation (Lally et al. 2010), so a
 *   planned skip never breaks a streak and the "minimum" version counts as done
 *   (kept apart as a "bad day" so it stays visible).
 */
import { addDays, parseYmd, weekStart, ymd } from './calendar';

export type StepType = 'check' | 'timer' | 'record';
export interface HabitStep { id: string; title: string; min: number; type: StepType }

export type Repeat =
  | { kind: 'daily' }
  | { kind: 'weekdays'; days: number[] } // 0 = Sunday … 6 = Saturday
  | { kind: 'weekly'; times: number } // any days, N times a week
  | { kind: 'interval'; every: number }; // every N days from the start date

export interface Habit {
  id: string;
  kind: 'habit';
  title: string;
  icon: string;
  color: string; // a token name: accent, journal, note, task, video, due
  time?: string; // 'HH:MM'; absent = anytime
  repeat: Repeat;
  start: string; // YYYY-MM-DD
  end?: string;
  after?: { habitId?: string; text?: string };
  steps: HabitStep[];
  minimum?: string;
  remind?: { on: boolean; before: number };
  /** post a check-in to the community when it's done */
  community?: boolean;
  /** a community group routine this habit belongs to (check-ins go to the group too) */
  groupId?: string;
  paused?: boolean;
  archived?: boolean;
  trashed?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Mark { v: unknown; at: number }
export type DayMarks = Record<string, Mark>;
export interface HabitLog {
  id: string;
  kind: 'hlog';
  habitId: string;
  month: string; // YYYY-MM
  days: Record<string, DayMarks>;
  createdAt: number;
  updatedAt: number;
}

// Mark keys inside a day
export const K = {
  step: (id: string) => `s:${id}`,
  done: 'done', // habits without steps
  min: 'min', // the minimum version was done
  skip: 'skip', // v = reason ('' = not skipped)
  snap: 'snap', // copy of the steps that day, so renamed steps keep their history
  rec: (id: string) => `r:${id}`, // v = journal note id of a recording step
} as const;

// ---- day boundary ---------------------------------------------------------------------------
/** "My day ends at 04:00": ticks before 4 am count for the day before. */
export function habitDay(now: number, dayEnds = '00:00') {
  const [h, m] = dayEnds.split(':').map(Number);
  return ymd(now - ((h || 0) * 60 + (m || 0)) * 60000);
}

// ---- schedule ---------------------------------------------------------------------------------
const daysBetween = (a: string, b: string) => Math.round((parseYmd(b).getTime() - parseYmd(a).getTime()) / 86400000);

/** Is this habit due on `day`? Weekly habits are offered every day until the week's count is met (see dueToday). */
export function scheduledOn(h: Habit, day: string): boolean {
  if (h.trashed || h.archived || day < h.start || (h.end && day > h.end)) return false;
  const r = h.repeat;
  switch (r.kind) {
    case 'daily': return true;
    case 'weekdays': return r.days.includes(parseYmd(day).getDay());
    case 'interval': return daysBetween(h.start, day) % Math.max(1, r.every) === 0;
    case 'weekly': return true;
  }
}

export const weekOf = (day: string, first = weekStart()) => { const back = (parseYmd(day).getDay() - first + 7) % 7; return addDays(day, -back); };

export function repeatLabel(r: Repeat): string {
  switch (r.kind) {
    case 'daily': return 'Every day';
    case 'interval': return r.every === 1 ? 'Every day' : `Every ${r.every} days`;
    case 'weekly': return `${r.times}× a week`;
    case 'weekdays': {
      const d = [...r.days].sort();
      if (d.join() === '1,2,3,4,5') return 'Weekdays';
      if (d.join() === '0,6') return 'Weekends';
      if (d.length === 7) return 'Every day';
      return d.map((x) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][x]).join(', ');
    }
  }
}

// ---- marks and status -----------------------------------------------------------------------
export const on = (m: DayMarks | undefined, key: string) => !!m?.[key]?.v;
export const minutesOf = (h: Habit) => h.steps.reduce((s, x) => s + (x.min || 0), 0);

export type Status = 'done' | 'minimum' | 'partial' | 'skipped' | 'open';
export function dayStatus(h: Habit, m: DayMarks | undefined): Status {
  const steps = stepsFor(h, m);
  const full = steps.length ? steps.every((s) => on(m, K.step(s.id))) : on(m, K.done);
  if (full) return 'done';
  if (on(m, K.min)) return 'minimum';
  if (m?.[K.skip]?.v) return 'skipped';
  if (steps.some((s) => on(m, K.step(s.id)))) return 'partial';
  return 'open';
}
/** Steps as they were that day (snapshot), else the habit's current steps. */
export function stepsFor(h: Habit, m: DayMarks | undefined): HabitStep[] {
  const snap = m?.[K.snap]?.v as HabitStep[] | undefined;
  return Array.isArray(snap) && snap.length ? snap : h.steps;
}
export const counts = (s: Status) => s === 'done' || s === 'minimum';
/** 0..1 progress for the ring: minutes of ticked steps over the total. */
export function progress(h: Habit, m: DayMarks | undefined) {
  const st = dayStatus(h, m);
  if (st === 'done') return 1;
  const steps = stepsFor(h, m);
  if (!steps.length) return 0;
  const total = steps.reduce((s, x) => s + Math.max(1, x.min), 0);
  return steps.filter((s) => on(m, K.step(s.id))).reduce((s, x) => s + Math.max(1, x.min), 0) / total;
}
export function minutesDone(h: Habit, m: DayMarks | undefined) {
  const steps = stepsFor(h, m);
  if (!steps.length) return 0;
  return steps.filter((s) => on(m, K.step(s.id))).reduce((s, x) => s + (x.min || 0), 0);
}

// ---- merge (two devices, offline) -------------------------------------------------------------
export function mergeDays(a: Record<string, DayMarks>, b: Record<string, DayMarks>) {
  const out: Record<string, DayMarks> = {};
  for (const day of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[day] ?? {}, y = b[day] ?? {};
    const d: DayMarks = {};
    for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) {
      const p = x[key], q = y[key];
      d[key] = !p ? q : !q ? p : q.at > p.at ? q : p.at > q.at ? p : JSON.stringify(q.v) > JSON.stringify(p.v) ? q : p; // ties: a stable pick on both devices
    }
    out[day] = d;
  }
  return out;
}
export function mergeLog(local: HabitLog, remote: HabitLog): HabitLog {
  return { ...remote, days: mergeDays(local.days, remote.days), createdAt: Math.min(local.createdAt, remote.createdAt) };
}
/** Same marks? (key order ignored) */
export function sameDays(a: Record<string, DayMarks>, b: Record<string, DayMarks>) {
  const canon = (o: Record<string, DayMarks>) => JSON.stringify(Object.keys(o).sort().map((d) => [d, Object.keys(o[d]).sort().map((k) => [k, o[d][k].at, o[d][k].v])]));
  return canon(a) === canon(b);
}

// ---- history and stats ----------------------------------------------------------------------
export type MarksOf = (day: string) => DayMarks | undefined;

/**
 * Streaks count scheduled days only. Skipped days are see-through: they neither
 * add nor break. Today does not break a streak while it is still open.
 * Weekly ("3× a week") habits count streaks in whole weeks.
 */
export function habitStreaks(h: Habit, marks: MarksOf, today: string, first = weekStart()) {
  if (h.repeat.kind === 'weekly') return weeklyStreaks(h, marks, today, first);
  let current = 0, d = today, counting = true, run = 0, best = 0;
  // walk back from today to the start date once; current = first run, best = longest
  for (let guard = 0; d >= h.start && guard < 3700; d = addDays(d, -1), guard++) {
    if (!scheduledOn({ ...h, archived: false }, d)) continue;
    const st = dayStatus(h, marks(d));
    if (counts(st)) { run++; if (counting) current++; }
    else if (st === 'skipped') { /* see-through */ }
    else if (d === today) { /* still open */ }
    else { counting = false; best = Math.max(best, run); run = 0; }
  }
  best = Math.max(best, run);
  return { current, best, unit: 'day' as const };
}

function weeklyStreaks(h: Habit, marks: MarksOf, today: string, first: number) {
  const times = h.repeat.kind === 'weekly' ? h.repeat.times : 1;
  let current = 0, run = 0, best = 0, counting = true;
  const thisWeek = weekOf(today, first);
  for (let w = thisWeek, guard = 0; addDays(w, 6) >= h.start && guard < 530; w = addDays(w, -7), guard++) {
    let done = 0;
    for (let i = 0; i < 7; i++) { const d = addDays(w, i); if (d >= h.start && d <= today && counts(dayStatus(h, marks(d)))) done++; }
    if (done >= times) { run++; if (counting) current++; }
    else if (w === thisWeek) { /* week still open */ }
    else { counting = false; best = Math.max(best, run); run = 0; }
  }
  return { current, best: Math.max(best, run), unit: 'week' as const };
}

export function weekCount(h: Habit, marks: MarksOf, day: string, first = weekStart()) {
  const w = weekOf(day, first);
  let n = 0;
  for (let i = 0; i < 7; i++) if (counts(dayStatus(h, marks(addDays(w, i))))) n++;
  return n;
}

/** Should the habit show in today's list? Weekly habits drop to "Not today" once the week's count is met (unless done today). */
export function dueToday(h: Habit, marks: MarksOf, day: string) {
  if (h.paused || !scheduledOn(h, day)) return false;
  if (h.repeat.kind === 'weekly') return counts(dayStatus(h, marks(day))) || weekCount(h, marks, day) < h.repeat.times;
  return true;
}

export interface HabitStats {
  doneDays: number; badDays: number; skipped: number; missed: number; scheduled: number;
  rate30: number | null; minutes: number; current: number; best: number; unit: 'day' | 'week';
  steps: { id: string; title: string; done: number; of: number }[];
  missedYesterday: boolean;
}
export function habitStats(h: Habit, marks: MarksOf, today: string, first = weekStart()): HabitStats {
  let doneDays = 0, badDays = 0, skipped = 0, missed = 0, scheduled = 0, minutes = 0, s30 = 0, d30 = 0;
  const per = new Map(h.steps.map((s) => [s.id, { id: s.id, title: s.title, done: 0, of: 0 }]));
  const from30 = addDays(today, -29);
  const live = { ...h, archived: false };
  for (let d = h.start, guard = 0; d <= today && guard < 3700; d = addDays(d, 1), guard++) {
    const m = marks(d);
    minutes += minutesDone(h, m);
    if (h.repeat.kind !== 'weekly' && !scheduledOn(live, d)) continue;
    const st = dayStatus(h, m);
    if (h.repeat.kind === 'weekly' && st === 'open') continue; // weekly: open days are not misses
    scheduled++;
    if (st === 'done') doneDays++;
    else if (st === 'minimum') badDays++;
    else if (st === 'skipped') skipped++;
    else if (d !== today) missed++;
    if (d >= from30 && st !== 'skipped' && !(d === today && !counts(st))) { s30++; if (counts(st)) d30++; }
    if (st !== 'skipped' && !(d === today && st === 'open')) for (const s of h.steps) { const p = per.get(s.id)!; p.of++; if (on(m, K.step(s.id))) p.done++; }
  }
  const { current, best, unit } = habitStreaks(h, marks, today, first);
  // "never miss twice": the last scheduled day before today was missed
  let missedYesterday = false;
  if (h.repeat.kind !== 'weekly') {
    for (let d = addDays(today, -1), g = 0; d >= h.start && g < 60; d = addDays(d, -1), g++) {
      if (!scheduledOn(live, d)) continue;
      const st = dayStatus(h, marks(d));
      if (st === 'skipped') continue;
      missedYesterday = !counts(st);
      break;
    }
  }
  return { doneDays, badDays, skipped, missed, scheduled, rate30: s30 ? d30 / s30 : null, minutes, current, best, unit, steps: [...per.values()], missedYesterday };
}

/** Order for the day list: stacked habits right after the habit they follow, otherwise by time, anytime last. */
export function orderForDay(list: Habit[]): { h: Habit; stacked: boolean }[] {
  const byId = new Map(list.map((h) => [h.id, h]));
  const key = (h: Habit) => h.time ?? '99:99';
  const roots = list.filter((h) => !h.after?.habitId || !byId.has(h.after.habitId)).sort((a, b) => key(a).localeCompare(key(b)) || a.createdAt - b.createdAt);
  const kids = (id: string) => list.filter((h) => h.after?.habitId === id).sort((a, b) => key(a).localeCompare(key(b)) || a.createdAt - b.createdAt);
  const out: { h: Habit; stacked: boolean }[] = [];
  const seen = new Set<string>();
  const walk = (h: Habit, stacked: boolean) => { if (seen.has(h.id)) return; seen.add(h.id); out.push({ h, stacked }); for (const k of kids(h.id)) walk(k, true); };
  roots.forEach((r) => walk(r, false));
  list.filter((h) => !seen.has(h.id)).forEach((h) => walk(h, false)); // cycles
  return out;
}

// ---- templates ----------------------------------------------------------------------------------
type T = { title: string; icon: string; color: string; time?: string; minimum?: string; steps: [string, number, StepType?][] };
export const TEMPLATES: T[] = [
  { title: 'Meditation', icon: '🧘', color: 'note', time: '07:00', minimum: 'Three slow breaths', steps: [['Settle in and sit comfortably', 2, 'timer'], ['Breathe and notice the breath', 6, 'timer'], ['Close and set the day’s intention', 2, 'timer']] },
  { title: 'Speaking practice', icon: '🗣️', color: 'journal', time: '07:15', minimum: 'Record yourself for 1 minute', steps: [
    ['Observe and analyse an everyday experience', 5, 'timer'],
    ['Read natural English conversations', 5, 'timer'],
    ['Practise reusable expressions', 5, 'timer'],
    ['Practise business communication situations', 5, 'timer'],
    ['Pronunciation and neutral delivery', 5, 'timer'],
    ['Record yourself speaking spontaneously', 5, 'record'],
  ] },
  { title: 'Reading', icon: '📚', color: 'task', time: '21:30', minimum: 'Read one page', steps: [['Read', 20, 'timer'], ['Note one idea', 5, 'check']] },
  { title: 'Workout', icon: '🏃', color: 'video', time: '18:00', minimum: 'Put on shoes and walk 5 minutes', steps: [['Warm up', 5, 'timer'], ['Main set', 20, 'timer'], ['Stretch', 5, 'timer']] },
  { title: 'Drink water', icon: '💧', color: 'due', steps: [] },
];

// ---- facts for Ask (exact numbers; the chat model only words them) ----------------------------
const fmtD = (d: string) => parseYmd(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
export function habitFacts(habits: Habit[], marksOf: (id: string) => MarksOf, from: string, to: string, today: string): string[] {
  const out: string[] = [];
  for (const h of habits.filter((x) => !x.trashed && !x.archived)) {
    const marks = marksOf(h.id);
    let due = 0, done = 0, bad = 0, skipped = 0, mins = 0;
    const missed: string[] = [];
    for (let d = from < h.start ? h.start : from; d <= to && d <= today; d = addDays(d, 1)) {
      const m = marks(d);
      mins += minutesDone(h, m);
      const st = dayStatus(h, m);
      if (h.repeat.kind === 'weekly') { if (counts(st)) { done++; if (st === 'minimum') bad++; } continue; }
      if (!scheduledOn({ ...h, archived: false }, d)) continue;
      if (st === 'skipped') { skipped++; continue; }
      if (d === today && !counts(st)) continue;
      due++;
      if (counts(st)) { done++; if (st === 'minimum') bad++; } else missed.push(fmtD(d));
    }
    const s = habitStreaks(h, marks, today);
    const when = h.time ? ` at ${h.time}` : '';
    const after = h.after?.habitId ? habits.find((x) => x.id === h.after!.habitId)?.title : h.after?.text;
    const head = `Habit "${h.title}" (${repeatLabel(h.repeat).toLowerCase()}${when}${after ? `, after ${after}` : ''}${h.paused ? ', paused' : ''})`;
    const body = h.repeat.kind === 'weekly'
      ? `done on ${done} day(s) in this period (target ${h.repeat.times} a week)`
      : `done ${done} of ${due} scheduled day(s) so far${bad ? ` (${bad} with only the minimum, a bad day)` : ''}${skipped ? `, ${skipped} skipped` : ''}${missed.length ? `; missed ${missed.join(', ')}` : ''}`;
    const today_ = dueToday(h, marks, today) ? `; today: ${dayStatus(h, marks(today)) === 'open' ? 'not done yet' : dayStatus(h, marks(today))}` : '';
    out.push(`${head}: ${body}; ${mins} min practised; current streak ${s.current} ${s.unit}(s), best ${s.best}${today_}.`);
  }
  return out;
}
