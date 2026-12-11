/**
 * Calendar logic, pure and in local time. Days are 'YYYY-MM-DD' strings so
 * they compare as strings and never shift across time zones once stored.
 */
import type { Note, TaskItem } from './types';

export const MOODS = ['😄', '🙂', '😐', '😕', '😢'];
const pad = (n: number) => String(n).padStart(2, '0');

const fmtYmd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Day strings for timestamps are cached per minute (every time zone offset is a whole number of minutes, so a minute never spans two days). */
const ymdCache = new Map<number, string>();
export const ymd = (t: number | Date) => {
  if (typeof t !== 'number') return fmtYmd(t);
  const m = Math.floor(t / 60000);
  let s = ymdCache.get(m);
  if (s === undefined) { if (ymdCache.size > 50000) ymdCache.clear(); s = fmtYmd(new Date(t)); ymdCache.set(m, s); }
  return s;
};
export const parseYmd = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const today = () => ymd(Date.now());
export const addDays = (s: string, n: number) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
export const monthOf = (s: string) => s.slice(0, 7);
export const addMonths = (month: string, n: number) => { const [y, m] = month.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
export const isYmd = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** First day of the week for the user's locale (0 = Sunday, 1 = Monday). */
export function weekStart(locale = typeof navigator !== 'undefined' ? navigator.language : 'en-US'): number {
  try {
    const l = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    const first = (l.getWeekInfo?.() ?? l.weekInfo)?.firstDay;
    if (first) return first % 7;
  } catch { /* old engines */ }
  return /^en-(US|CA)|^ja|^ko|^zh-TW|^he|^pt-BR/.test(locale) ? 0 : 1;
}

/** Weeks of a month view: whole weeks covering the month, leading/trailing days from the neighbours. */
export function monthGrid(month: string, firstDay = 1): { day: string; inMonth: boolean }[][] {
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const lead = (first.getDay() - firstDay + 7) % 7;
  const start = new Date(y, m - 1, 1 - lead);
  const days = new Date(y, m, 0).getDate();
  const weeks = Math.ceil((lead + days) / 7);
  const out: { day: string; inMonth: boolean }[][] = [];
  for (let w = 0; w < weeks; w++) {
    const row = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + i);
      row.push({ day: ymd(d), inMonth: d.getMonth() === m - 1 });
    }
    out.push(row);
  }
  return out;
}

export type DayItem =
  | { type: 'journal' | 'note' | 'task'; note: Note }
  | { type: 'due'; note: Note; task: TaskItem };

const live = (n: Note) => !n.trashed && !n.archived;

/** The day an item sits on, if any: a journal entry's creation day; a note's or list's chosen date. */
export function itemDay(n: Note): string | undefined {
  if (n.kind === 'journal') return ymd(n.createdAt);
  return isYmd(n.date) ? n.date : undefined;
}

/** Everything on the calendar, by day. */
export function dayIndex(notes: Note[]): Map<string, DayItem[]> {
  const m = new Map<string, DayItem[]>();
  const add = (d: string, it: DayItem) => { const a = m.get(d); if (a) a.push(it); else m.set(d, [it]); };
  for (const n of notes) {
    if (!live(n)) continue;
    const d = itemDay(n);
    if (d) add(d, { type: n.kind, note: n } as DayItem);
    for (const t of n.tasks) if (isYmd(t.due)) add(t.due, { type: 'due', note: n, task: t });
  }
  for (const a of m.values()) a.sort((x, y) => x.note.createdAt - y.note.createdAt);
  return m;
}

/** The mood of a day: the latest journal entry's mood that day. */
export function dayMood(items: DayItem[] | undefined): string | undefined {
  return items?.filter((i) => i.type === 'journal' && i.note.mood).at(-1)?.note.mood;
}

/** Google Calendar's Schedule: dated notes/lists and open reminders from `from` on; overdue open reminders first. */
export function upcoming(notes: Note[], from = today(), days = 90): { overdue: DayItem[]; days: [string, DayItem[]][] } {
  const idx = dayIndex(notes);
  const until = addDays(from, days);
  const overdue: DayItem[] = [];
  const out: [string, DayItem[]][] = [];
  for (const [d, items] of [...idx.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const future = items.filter((i) => i.type !== 'journal' && !(i.type === 'due' && i.task.done));
    if (d < from) overdue.push(...future.filter((i) => i.type === 'due'));
    else if (d <= until && future.length) out.push([d, future]);
  }
  return { overdue, days: out };
}

/** Year in pixels: [month 0..11][day 0..30] → mood index 0..4, -1 for no mood, null past the month's end. */
export function yearMoods(notes: Note[], year: number): (number | null)[][] {
  const idx = dayIndex(notes);
  return Array.from({ length: 12 }, (_, m) => {
    const len = new Date(year, m + 1, 0).getDate();
    return Array.from({ length: 31 }, (_, d) => {
      if (d >= len) return null;
      const mood = dayMood(idx.get(`${year}-${pad(m + 1)}-${pad(d + 1)}`));
      return mood ? MOODS.indexOf(mood) : -1;
    });
  });
}

/** Move a timestamp to another day, keeping its time of day. */
export function withDay(t: number, day: string): number {
  const src = new Date(t), d = parseYmd(day);
  d.setHours(src.getHours(), src.getMinutes(), src.getSeconds(), src.getMilliseconds());
  return d.getTime();
}

/** Timestamp for a new entry written "on" a day: now if it is today, else that day at the current time. */
export const stampFor = (day: string) => day === today() ? Date.now() : withDay(Date.now(), day);
