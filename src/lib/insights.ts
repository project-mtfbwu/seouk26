/**
 * Exact numbers for the Ask tab, computed on the device with plain code.
 * The chat model is handed these as FACTS and told never to recompute them:
 * language models are unreliable at counting (Ji et al., ACM Computing Surveys 2023).
 */
import { addDays, parseYmd, today as todayYmd, weekStart, ymd } from './calendar';
import { moodOf } from './text';
import { allTags } from './tags';
import type { Note } from './types';

export interface Range { from: string; to: string; label: string } // inclusive YYYY-MM-DD

const isLive = (n: Note) => !n.trashed && (n.kind as string) !== 'folder';
const inRange = (day: string, r: Range) => day >= r.from && day <= r.to;
export const daysIn = (r: Range) => { const out: string[] = []; for (let d = r.from; d <= r.to; d = addDays(d, 1)) out.push(d); return out; };
/** The day an item belongs to: a journal entry's creation day, a note's chosen date, else its creation day. */
export const dayOf = (n: Note) => (n.kind !== 'journal' && n.date) || ymd(n.createdAt);

export function weekRange(ref = todayYmd(), offset = 0, first = weekStart()): Range {
  const d = parseYmd(ref);
  const back = (d.getDay() - first + 7) % 7;
  const from = addDays(ref, -back + offset * 7);
  return { from, to: addDays(from, 6), label: offset === 0 ? 'this week' : offset === -1 ? 'last week' : `week of ${from}` };
}

/** Days with at least one journal entry (text, voice or video). */
const jdCache = new WeakMap<Note[], Map<string, number>>();
export function journalDays(notes: Note[]): Map<string, number> {
  const hit = jdCache.get(notes);
  if (hit) return hit;
  const m = new Map<string, number>();
  jdCache.set(notes, m);
  for (const n of notes) if (isLive(n) && n.kind === 'journal') { const d = ymd(n.createdAt); m.set(d, (m.get(d) ?? 0) + 1); }
  return m;
}

export function streaks(notes: Note[], today = todayYmd()) {
  const days = journalDays(notes);
  // the current streak may end yesterday: today is not over yet
  let d = days.has(today) ? today : addDays(today, -1), current = 0;
  while (days.has(d)) { current++; d = addDays(d, -1); }
  let longest = 0, run = 0, prev = '';
  for (const day of [...days.keys()].sort()) { run = prev && addDays(prev, 1) === day ? run + 1 : 1; longest = Math.max(longest, run); prev = day; }
  return { current, longest, writtenToday: days.has(today), totalDays: days.size };
}

/** GitHub-style grid: `weeks` columns of 7 days ending this week, entries per day. */
export function heatmap(notes: Note[], weeks = 12, today = todayYmd(), first = weekStart()) {
  const days = journalDays(notes);
  const start = weekRange(today, -(weeks - 1), first).from;
  const cols: { day: string; count: number; future: boolean }[][] = [];
  for (let w = 0; w < weeks; w++) {
    cols.push(Array.from({ length: 7 }, (_, i) => { const day = addDays(start, w * 7 + i); return { day, count: days.get(day) ?? 0, future: day > today }; }));
  }
  return cols;
}

export function moodSeries(notes: Note[], r: Range) {
  const by = new Map<string, number[]>();
  let ai = 0, you = 0;
  for (const n of notes) {
    if (!isLive(n) || n.kind !== 'journal') continue;
    const d = ymd(n.createdAt);
    if (!inRange(d, r)) continue;
    const m = moodOf(n);
    if (!m) continue;
    if (m.by === 'ai') ai++; else you++;
    by.set(d, [...(by.get(d) ?? []), m.score]);
  }
  const points = daysIn(r).map((day) => { const v = by.get(day); return { day, score: v ? v.reduce((a, b) => a + b, 0) / v.length : null }; });
  const vals = points.flatMap((p) => (p.score == null ? [] : [p.score]));
  const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  const scored = points.filter((p) => p.score != null) as { day: string; score: number }[];
  const low = scored.length ? scored.reduce((a, b) => (b.score < a.score ? b : a)) : null;
  const high = scored.length ? scored.reduce((a, b) => (b.score > a.score ? b : a)) : null;
  return { points, avg, low, high, fromYou: you, fromAi: ai };
}

export function report(notes: Note[], r: Range, today = todayYmd()) {
  const items = notes.filter((n) => isLive(n) && inRange(dayOf(n), r));
  const journal = items.filter((n) => n.kind === 'journal');
  const jdays = new Set(journal.map((n) => ymd(n.createdAt)));
  const past = daysIn(r).filter((d) => d <= today);
  const audio = journal.flatMap((n) => n.attachments.filter((a) => a.kind === 'audio'));
  const video = journal.flatMap((n) => n.attachments.filter((a) => a.kind === 'video'));
  const allTasks = notes.filter(isLive).flatMap((n) => n.tasks.map((t) => ({ t, list: n })));
  const doneIn = allTasks.filter(({ t }) => t.done && t.doneAt && inRange(ymd(t.doneAt), r));
  const dueIn = allTasks.filter(({ t }) => t.due && inRange(t.due, r));
  const tagCount = new Map<string, number>();
  for (const n of items) for (const t of allTags(n)) tagCount.set(t, (tagCount.get(t) ?? 0) + 1);
  return {
    range: r,
    entries: journal.length,
    daysWritten: [...jdays].sort(),
    daysMissed: past.filter((d) => !jdays.has(d)),
    daysSoFar: past.length,
    voiceNotes: audio.length,
    voiceMinutes: Math.round(audio.reduce((s, a) => s + a.duration, 0) / 6) / 10,
    videos: video.length,
    notes: items.filter((n) => n.kind === 'note').length,
    tasksDone: doneIn.map(({ t, list }) => ({ text: t.text, list: list.title, day: ymd(t.doneAt!) })),
    tasksDue: dueIn.map(({ t, list }) => ({ text: t.text, list: list.title, due: t.due!, done: t.done })),
    topTags: [...tagCount].sort((a, b) => b[1] - a[1]).slice(0, 5),
    mood: moodSeries(notes, r),
  };
}

export function todayPlan(notes: Note[], today = todayYmd()) {
  const live = notes.filter(isLive);
  const open = live.flatMap((n) => n.tasks.filter((t) => !t.done && t.due).map((t) => ({ t, list: n })));
  return {
    due: open.filter(({ t }) => t.due === today),
    overdue: open.filter(({ t }) => t.due! < today).sort((a, b) => a.t.due!.localeCompare(b.t.due!)),
    dated: live.filter((n) => n.kind !== 'journal' && n.date === today),
    written: live.filter((n) => n.kind === 'journal' && ymd(n.createdAt) === today),
    // plans written yesterday about "tomorrow" are found by the Ask search, not here
  };
}

const dayName = (d: string) => parseYmd(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const MOOD_WORD = ['', 'very low', 'low', 'neutral', 'good', 'very good'];
export const moodWord = (s: number) => MOOD_WORD[Math.round(s)];

/** Plain-text FACTS block for the chat model. */
export function factsText(notes: Note[], r: Range, today = todayYmd()): string {
  const rep = report(notes, r, today);
  const st = streaks(notes, today);
  const plan = todayPlan(notes, today);
  const L: string[] = [];
  L.push(`Period: ${r.label} (${dayName(r.from)} to ${dayName(r.to)}).`);
  L.push(`Journal entries: ${rep.entries}, written on ${rep.daysWritten.length} of ${rep.daysSoFar} days so far${rep.daysMissed.length ? `; no entry on ${rep.daysMissed.map(dayName).join(', ')}` : ''}.`);
  if (rep.voiceNotes) L.push(`Voice notes: ${rep.voiceNotes} (${rep.voiceMinutes} min).`);
  if (rep.videos) L.push(`Video journals: ${rep.videos}.`);
  if (rep.notes) L.push(`Notes: ${rep.notes}.`);
  L.push(`Reminders ticked off in this period: ${rep.tasksDone.length}${rep.tasksDone.length ? ` (${rep.tasksDone.slice(0, 8).map((t) => t.text).join('; ')})` : ''}.`);
  if (rep.tasksDue.length) L.push(`Reminders due in this period: ${rep.tasksDue.map((t) => `${t.text} (${dayName(t.due)}, ${t.done ? 'done' : 'open'})`).join('; ')}.`);
  const m = rep.mood;
  if (m.avg != null) L.push(`Mood (1 very low … 5 very good): average ${m.avg.toFixed(1)} (${moodWord(m.avg)}) from ${m.fromYou} self-rated and ${m.fromAi} AI-estimated entries; lowest ${dayName(m.low!.day)} (${moodWord(m.low!.score)}), highest ${dayName(m.high!.day)} (${moodWord(m.high!.score)}).`);
  else L.push('Mood: no mood recorded in this period.');
  if (rep.topTags.length) L.push(`Top tags: ${rep.topTags.map(([t, c]) => `#${t} ×${c}`).join(', ')}.`);
  L.push(`Journaling streak: ${st.current} day(s) now, longest ever ${st.longest}; ${st.writtenToday ? 'already wrote today' : 'nothing written yet today'}.`);
  L.push(`Today (${dayName(today)}): ${plan.due.length} reminder(s) due${plan.due.length ? ` (${plan.due.map(({ t }) => t.text).join('; ')})` : ''}, ${plan.overdue.length} overdue${plan.overdue.length ? ` (${plan.overdue.slice(0, 5).map(({ t }) => `${t.text}, due ${dayName(t.due!)}`).join('; ')})` : ''}, ${plan.dated.length} note(s) dated today.`);
  return L.join('\n');
}
