/** HabitStack storage: habits and their monthly logs are encrypted rows like notes. */
import { useMemo, useSyncExternalStore } from 'react';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { createNote, destroy, getNote, getState, save, useStore } from './store';
import { newId, type Kind, type Note } from './types';
import { today as todayYmd } from './calendar';
import { counts, dayStatus, habitDay, habitStreaks, K, minutesDone, stepsFor, TEMPLATES, type DayMarks, type Habit, type HabitLog, type HabitStep, type MarksOf } from './habits';

// ---- device settings (not synced) ---------------------------------------------------------------
export interface HabitPrefs { dayEnds: string }
const PREFS = 'sk:habits';
const prefListeners = new Set<() => void>();
let prefs: HabitPrefs = { dayEnds: '00:00', ...(typeof localStorage !== 'undefined' ? JSON.parse(localStorage.getItem(PREFS) ?? '{}') : {}) };
export const getHabitPrefs = () => prefs;
export function setHabitPrefs(p: Partial<HabitPrefs>) { prefs = { ...prefs, ...p }; localStorage.setItem(PREFS, JSON.stringify(prefs)); prefListeners.forEach((l) => l()); }
export const useHabitPrefs = () => useSyncExternalStore((l) => (prefListeners.add(l), () => prefListeners.delete(l)), () => prefs);
/** Today, by the "my day ends at" setting. */
export const habitToday = () => habitDay(Date.now(), prefs.dayEnds);

// ---- ids --------------------------------------------------------------------------------------
/**
 * A month's log has the same row id on every device (so both write the same row),
 * derived with a key only this vault has: the server can't tell which habit or month it is.
 */
export function logId(habitId: string, month: string) {
  const mac = hmac(sha256, getState().keys!.notesKey, utf8ToBytes(`seouk26/hlog|${habitId}|${month}`));
  return 'n' + Array.from(mac.slice(0, 12), (x) => x.toString(36).padStart(2, '0')).join('').slice(0, 20);
}

// ---- habits -----------------------------------------------------------------------------------
export function createHabit(input: Partial<Habit>): Habit {
  // a copied habit must never carry its source's id or timestamps (createNote's own fresh ones apply)
  const { id: _i, createdAt: _c, updatedAt: _u, kind: _k, ...init } = input;
  const n = createNote('habit' as Kind, {
    title: 'New habit', icon: '✨', color: 'accent', repeat: { kind: 'daily' }, start: habitToday(), steps: [],
    remind: { on: false, before: 0 }, ...init,
  } as unknown as Partial<Note>);
  return n as unknown as Habit;
}
export const saveHabit = (h: Habit) => save(h as unknown as Note) as unknown as Habit;
export const getHabit = (id: string) => getNote(id) as unknown as Habit | undefined;

export function duplicateHabit(h: Habit): Habit {
  return createHabit({
    ...h, title: `${h.title} copy`, start: habitToday(),
    steps: h.steps.map((s) => ({ ...s, id: newId('s') })), after: h.after, paused: false, archived: false,
  });
}

/** Delete a habit and all its history. Habits stacked after it are kept and unstacked. */
export async function deleteHabit(id: string) {
  const { habits, hlogs } = getState();
  for (const h of habits) if (h.after?.habitId === id) saveHabit({ ...h, after: undefined });
  for (const l of hlogs) if (l.habitId === id) await destroy(l.id);
  await destroy(id);
}

export function fromTemplate(t: (typeof TEMPLATES)[number], extra: Partial<Habit> = {}): Habit {
  return createHabit({
    title: t.title, icon: t.icon, color: t.color, time: t.time, minimum: t.minimum,
    steps: t.steps.map(([title, min, type]) => ({ id: newId('s'), title, min, type: type ?? 'check' })), ...extra,
  });
}

/** Speaking practice stacked after Meditation, created once per vault after the first sync finds no habits. */
export function seedStarterHabits() {
  const key = `sk:habits-seeded:${getState().keys!.pubkeyHex.slice(0, 16)}`;
  if (localStorage.getItem(key) || getState().habits.length) { localStorage.setItem(key, '1'); return; }
  localStorage.setItem(key, '1');
  const med = fromTemplate(TEMPLATES[0]);
  fromTemplate(TEMPLATES[1], { after: { habitId: med.id } });
}

// ---- ticks ------------------------------------------------------------------------------------
export function setMark(h: Habit, day: string, patch: Record<string, unknown>) {
  const month = day.slice(0, 7);
  const id = logId(h.id, month);
  const cur = getNote(id) as unknown as HabitLog | undefined;
  const now = Date.now();
  const log: HabitLog = cur ?? { id, kind: 'hlog', habitId: h.id, month, days: {}, createdAt: now, updatedAt: now };
  const marks: DayMarks = { ...(log.days[day] ?? {}) };
  for (const [k, v] of Object.entries(patch)) marks[k] = { v, at: now };
  // keep a copy of the steps the first time anything is marked that day
  if (!marks[K.snap] && h.steps.length) marks[K.snap] = { v: h.steps.map(({ id, title, min, type }) => ({ id, title, min, type })) as HabitStep[], at: now };
  const before = counts(dayStatus(h, log.days[day]));
  save({ ...log, days: { ...log.days, [day]: marks } } as unknown as Note);
  const after = counts(dayStatus(h, marks));
  if ((h.community || h.groupId) && before !== after) shareCheckin(h, day, marks, after);
}

/** A shared habit posts (or takes back) the day's check-in. Only today and yesterday, so old ticks never flood the feed. */
function shareCheckin(h: Habit, day: string, marks: DayMarks, done: boolean) {
  const today = habitToday();
  const yesterday = new Date(Date.parse(today + 'T12:00:00') - 864e5).toISOString().slice(0, 10);
  if (day !== today && day !== yesterday) return;
  void import('./community').then(async (c) => {
    try {
      if (!done) { await c.undoCheckin(h.id, day); return; }
      const streak = habitStreaks(h, habitData().marksOf(h.id), today).current;
      await c.postCheckin({ habitId: h.id, day, habit: h.title, icon: h.icon, minutes: minutesDone(h, marks), streak, steps: stepsFor(h, marks).length, group: h.groupId });
    } catch (e) { console.warn('check-in not shared', e); }
  });
}

export const toggleStep = (h: Habit, day: string, stepId: string, v: boolean) => setMark(h, day, { [K.step(stepId)]: v ? 1 : 0, ...(v ? { [K.skip]: '' } : {}) });
/** The round tick: ticks every step (or un-ticks them all). */
export function toggleAll(h: Habit, day: string, v: boolean, m: DayMarks | undefined) {
  const steps = (m?.[K.snap]?.v as HabitStep[] | undefined) ?? h.steps;
  const patch: Record<string, unknown> = { [K.done]: v ? 1 : 0, [K.skip]: '' };
  for (const s of steps) patch[K.step(s.id)] = v ? 1 : 0;
  if (!v) patch[K.min] = 0;
  setMark(h, day, patch);
}
export const setMinimum = (h: Habit, day: string, v: boolean) => setMark(h, day, { [K.min]: v ? 1 : 0, ...(v ? { [K.skip]: '' } : {}) });
export const setSkip = (h: Habit, day: string, reason: string) => setMark(h, day, { [K.skip]: reason });

// ---- reading logs ---------------------------------------------------------------------------------
/** Day → marks for every habit, rebuilt only when a log changes. */
export function useHabitData() {
  const habits = useStore((s) => s.habits);
  const hlogs = useStore((s) => s.hlogs);
  return useMemo(() => {
    const by = new Map<string, Map<string, DayMarks>>();
    for (const l of hlogs) {
      let m = by.get(l.habitId);
      if (!m) by.set(l.habitId, (m = new Map()));
      for (const [d, marks] of Object.entries(l.days)) m.set(d, marks);
    }
    const marksOf = (habitId: string): MarksOf => (day) => by.get(habitId)?.get(day);
    const live = habits.filter((h) => !h.trashed);
    return { habits: live, marksOf };
  }, [habits, hlogs]);
}

/** Plain (non-React) version, for Ask facts and the calendar. */
export function habitData() {
  const { habits, hlogs } = getState();
  const by = new Map<string, Map<string, DayMarks>>();
  for (const l of hlogs) {
    let m = by.get(l.habitId);
    if (!m) by.set(l.habitId, (m = new Map()));
    for (const [d, marks] of Object.entries(l.days)) m.set(d, marks);
  }
  return { habits: habits.filter((h) => !h.trashed), marksOf: (id: string): MarksOf => (day) => by.get(id)?.get(day) };
}

export { todayYmd };
