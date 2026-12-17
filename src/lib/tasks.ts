/**
 * Pure task helpers for the Google Tasks–style Tasks tab: repeats, sorting,
 * due labels and the reminder schedule. No React, no store: unit-tested.
 */
import type { Note, TaskItem } from './types';
import { addDays, parseYmd, ymd } from './calendar';
import type { PushItem } from './pushSchedule';

export type TaskRepeat = 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly';
export const REPEATS: { id: TaskRepeat; label: string }[] = [
  { id: 'daily', label: 'Every day' }, { id: 'weekdays', label: 'Every weekday' },
  { id: 'weekly', label: 'Every week' }, { id: 'monthly', label: 'Every month' }, { id: 'yearly', label: 'Every year' },
];
export const repeatLabel = (r?: TaskRepeat) => REPEATS.find((x) => x.id === r)?.label ?? '';

/** Minutes before the due time to notify; null means no notification. */
export const NOTIFY: { v: number | null; label: string }[] = [
  { v: 0, label: 'At the time' }, { v: 10, label: '10 min before' }, { v: 30, label: '30 min before' },
  { v: 60, label: '1 hour before' }, { v: 1440, label: '1 day before' }, { v: null, label: 'No notification' },
];

/** The next due day after `due` for a repeat. Month ends clamp (31 Jan → 28/29 Feb). */
export function nextDue(due: string, r: TaskRepeat): string {
  const d = parseYmd(due);
  switch (r) {
    case 'daily': return addDays(due, 1);
    case 'weekly': return addDays(due, 7);
    case 'weekdays': { let n = addDays(due, 1); while ([0, 6].includes(parseYmd(n).getDay())) n = addDays(n, 1); return n; }
    case 'monthly': case 'yearly': {
      const y = d.getFullYear() + (r === 'yearly' ? 1 : 0), m = d.getMonth() + (r === 'monthly' ? 1 : 0);
      const last = new Date(y, m + 1, 0).getDate();
      return ymd(new Date(y, m, Math.min(d.getDate(), last)));
    }
  }
}

/** Complete a task. A repeating task also gets its next copy, placed right after it. Returns the new list. */
export function completeTask(tasks: TaskItem[], id: string, newId: () => string, now = Date.now(), today = ymd(now)): { tasks: TaskItem[]; next?: TaskItem } {
  const i = tasks.findIndex((t) => t.id === id);
  if (i < 0) return { tasks };
  const t = tasks[i];
  const out = tasks.slice();
  out[i] = { ...t, done: true, doneAt: now };
  if (!t.repeat || t.parentId) return { tasks: out };
  const next: TaskItem = { ...t, id: newId(), done: false, doneAt: undefined, due: nextDue(t.due ?? today, t.repeat) };
  // subtasks are not copied: Google Tasks keeps them with the completed one
  out.splice(i + 1, 0, next);
  return { tasks: out, next };
}

export type SortMode = 'order' | 'date' | 'starred';
const dueKey = (t: TaskItem) => `${t.due ?? '9999-99-99'}T${t.time ?? '99:99'}`;
/** Top-level open tasks in the chosen order; subtasks follow their parent. */
export function orderTasks(tasks: TaskItem[], mode: SortMode): TaskItem[] {
  const top = tasks.filter((t) => !t.parentId);
  const sorted = mode === 'order' ? top
    : mode === 'date' ? [...top].sort((a, b) => dueKey(a).localeCompare(dueKey(b)))
    : [...top].sort((a, b) => Number(!!b.starred) - Number(!!a.starred));
  return sorted;
}
export const subtasksOf = (tasks: TaskItem[], id: string) => tasks.filter((t) => t.parentId === id);

/** Google Tasks–style date groups for "Sort by date". */
export function dateGroup(t: TaskItem, today: string): string {
  if (!t.due) return 'No date';
  if (t.due < today) return 'Past';
  if (t.due === today) return 'Today';
  if (t.due === addDays(today, 1)) return 'Tomorrow';
  return parseYmd(t.due).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: t.due.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' });
}

/** "Today, 18:30", "Tomorrow", "Mon 14 Dec", plus whether it is overdue. */
export function dueLabel(t: Pick<TaskItem, 'due' | 'time'>, today: string, nowMin = new Date().getHours() * 60 + new Date().getMinutes()): { text: string; overdue: boolean } | null {
  if (!t.due) return null;
  const day = t.due === today ? 'Today' : t.due === addDays(today, 1) ? 'Tomorrow' : t.due === addDays(today, -1) ? 'Yesterday'
    : parseYmd(t.due).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: t.due.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' });
  const [h, m] = (t.time ?? '').split(':').map(Number);
  const overdue = t.due < today || (t.due === today && !!t.time && h * 60 + m < nowMin);
  return { text: t.time ? `${day}, ${fmtTime(t.time)}` : day, overdue };
}
export function fmtTime(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** All open starred tasks across lists, for the Starred tab. */
/** The Today view (Microsoft To Do's "My Day"): open tasks due today, plus overdue ones first. */
export function dueToday(lists: Note[], today: string): { overdue: { t: TaskItem; list: Note }[]; today: { t: TaskItem; list: Note }[] } {
  const all = lists.flatMap((l) => l.tasks.filter((t) => !t.done && !t.parentId && t.due && t.due <= today).map((t) => ({ t, list: l })))
    .sort((a, b) => dueKey(a.t).localeCompare(dueKey(b.t)));
  return { overdue: all.filter((x) => x.t.due! < today), today: all.filter((x) => x.t.due === today) };
}
export function starred(lists: Note[]): { t: TaskItem; list: Note }[] {
  return lists.flatMap((l) => l.tasks.filter((t) => t.starred && !t.done).map((t) => ({ t, list: l })))
    .sort((a, b) => dueKey(a.t).localeCompare(dueKey(b.t)));
}

const epochDay = (s: string) => { const [y, m, d] = s.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000); };
/**
 * Pure: one-shot push reminders for open tasks with a date, a time and a notification.
 * The server gets an opaque id, a minute of the day and the day it fires (as a
 * 366-day repeat starting that day); never the task. Past reminders are dropped.
 */
export function taskSchedule(lists: Note[], rid: (key: string) => string, now = Date.now()): (PushItem & { key: string; t: TaskItem; list: Note; at: number })[] {
  const out: (PushItem & { key: string; t: TaskItem; list: Note; at: number })[] = [];
  for (const l of lists) {
    if (l.trashed || l.archived) continue;
    for (const t of l.tasks) {
      if (t.done || !t.due || !t.time || t.notify == null) continue;
      const [h, m] = t.time.split(':').map(Number);
      const at = parseYmd(t.due).setHours(h, m, 0, 0) - t.notify * 60000;
      if (at < now - 60000) continue;
      const when = new Date(at);
      const key = `${l.id}|${t.id}|${t.due}T${t.time}|${t.notify}`;
      out.push({ rid: rid(key), minute: when.getHours() * 60 + when.getMinutes(), days: 127, every: 366, start: epochDay(ymd(when)), key, t, list: l, at });
    }
  }
  return out.sort((a, b) => a.rid.localeCompare(b.rid));
}
