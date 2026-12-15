/**
 * The Ask tab's question handling, retrieval-augmented (Lewis et al., NeurIPS 2020):
 *   1. read the time period from the question (on device, instant),
 *   2. compute exact FACTS for it (insights.ts),
 *   3. pick at most 8 relevant entries: keyword + semantic match, else most recent,
 *   4. send only that to the chat model, which writes the answer and cites [n].
 * Short contexts also help accuracy (Liu et al., "Lost in the Middle", TACL 2024).
 */
import { addDays, parseYmd, today as todayYmd, ymd } from './calendar';
import { itemText } from './text';
import { search } from './search';
import { dayOf, weekRange, type Range } from './insights';
import type { Note } from './types';

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** Time period mentioned in a question, or null. Understands common Hinglish words too (aaj, kal, is hafte). */
export function parseRange(q: string, today = todayYmd()): Range | null {
  const s = q.toLowerCase();
  const one = (d: string, label: string): Range => ({ from: d, to: d, label });
  if (/\b(today|tonight|aaj|inniki|indru)\b/.test(s)) return one(today, 'today');
  if (/\byesterday\b|\bkal raat\b|\bnethu\b/.test(s)) return one(addDays(today, -1), 'yesterday');
  if (/\btomorrow\b|\bnaalaiku\b/.test(s)) return one(addDays(today, 1), 'tomorrow');
  if (/\blast week\b|\bpichhle hafte\b|\bprevious week\b/.test(s)) return weekRange(today, -1);
  if (/\bthis week\b|\bis hafte\b|\bthe week\b|\bweekly\b|\bmy week\b/.test(s)) return weekRange(today, 0);
  const n = /\b(?:last|past)\s+(\d{1,3})\s+days?\b/.exec(s);
  if (n) return { from: addDays(today, -(Number(n[1]) - 1)), to: today, label: `the last ${n[1]} days` };
  if (/\blast month\b/.test(s)) {
    const d = parseYmd(today); const from = new Date(d.getFullYear(), d.getMonth() - 1, 1), to = new Date(d.getFullYear(), d.getMonth(), 0);
    return { from: ymd(from), to: ymd(to), label: 'last month' };
  }
  if (/\bthis month\b|\bmonthly\b/.test(s)) return { from: today.slice(0, 8) + '01', to: today, label: 'this month' };
  const mon = MONTHS.findIndex((m) => new RegExp(`\\b${m}\\b`).test(s));
  if (mon >= 0) {
    const d = parseYmd(today); const y = mon > d.getMonth() ? d.getFullYear() - 1 : d.getFullYear();
    return { from: ymd(new Date(y, mon, 1)), to: ymd(new Date(y, mon + 1, 0)), label: MONTHS[mon][0].toUpperCase() + MONTHS[mon].slice(1) };
  }
  const wd = WEEKDAYS.findIndex((w) => new RegExp(`\\b(on |last )?${w}\\b`).test(s));
  if (wd >= 0) {
    const back = (parseYmd(today).getDay() - wd + 7) % 7 || 7; // most recent past one
    const d = addDays(today, -back);
    return one(d, WEEKDAYS[wd][0].toUpperCase() + WEEKDAYS[wd].slice(1));
  }
  return null;
}

export type Intent = 'summary' | 'regular' | 'mood' | 'plan' | 'find';
export function intentOf(q: string): Intent {
  const s = q.toLowerCase();
  if (/\b(regular|consistent|streak|often|habit|miss(ed)?|skip(ped)?|how many days)\b/.test(s)) return 'regular';
  if (/\b(mood|feel|feeling|felt|sentiment|emotion|happy|sad|stress|anxious|mental)\b/.test(s)) return 'mood';
  if (/\b(plan|planned|todo|to-do|to do|due|agenda|schedule|remind|reminders?)\b/.test(s)) return 'plan';
  if (/\b(what did i|what have i|summar|recap|overview|how was|what happened)\b/.test(s)) return 'summary';
  return 'find';
}

export interface Snippet { n: number; id: string; date: string; text: string }

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const dateLabel = (n: Note) => parseYmd(dayOf(n)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/** Readable text of an entry for the model: the original plus its English translation when there is one. */
export function snippetText(n: Note, max = 600): string {
  const kind = n.kind === 'journal' ? (n.attachments[0]?.kind === 'audio' ? 'voice note' : n.attachments[0]?.kind === 'video' ? 'video journal' : 'journal') : n.kind === 'task' ? 'reminder list' : 'note';
  const tasks = n.tasks.length ? ' Tasks: ' + n.tasks.map((t) => `${t.done ? '✓' : '○'} ${t.text}${t.due ? ` (due ${t.due})` : ''}`).join('; ') : '';
  const orig = itemText(n).replace(/\s+/g, ' ');
  const en = n.ai?.en ? ` [English: ${n.ai.en.replace(/\s+/g, ' ')}]` : '';
  return clip(`(${kind}) ${orig}${tasks}${en}`, max);
}

/**
 * Pick the entries to show the model. `semanticIds` (best first) come from the
 * local vector index when AI is on; keyword hits and recency fill the rest.
 */
export function pickEntries(notes: Note[], q: string, range: Range | null, semanticIds: string[] = [], max = 8): Snippet[] {
  const live = notes.filter((n) => !n.trashed && (n.kind as string) !== 'folder' && (itemText(n) || n.tasks.length));
  const pool = range ? live.filter((n) => { const d = dayOf(n); return d >= range.from && d <= range.to; }) : live;
  const poolIds = new Set(pool.map((n) => n.id));
  const chosen: Note[] = [];
  const add = (n?: Note) => { if (n && poolIds.has(n.id) && !chosen.includes(n) && chosen.length < max) chosen.push(n); };
  const byId = new Map(pool.map((n) => [n.id, n]));
  semanticIds.forEach((id) => add(byId.get(id)));
  // keyword hits on the meaningful words of the question
  const words = q.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 3 && !STOP.has(w));
  if (words.length) for (const w of words) search(pool, w).slice(0, 3).forEach((r) => add(r));
  // a time-bounded question: most recent in the period fill the rest
  if (range || !chosen.length) [...pool].sort((a, b) => b.createdAt - a.createdAt).forEach(add);
  return chosen
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((n, i) => ({ n: i + 1, id: n.id, date: dateLabel(n), text: snippetText(n) }));
}

/**
 * Entries for the narrator: the whole period in time order. When there are more than `max`,
 * every day keeps its fullest entries first, so the story spans the period, not just its end.
 */
export function storyEntries(notes: Note[], range: Range, max = 16): Snippet[] {
  const pool = notes.filter((n) => !n.trashed && (n.kind as string) !== 'folder' && (itemText(n) || n.tasks.length))
    .filter((n) => { const d = dayOf(n); return d >= range.from && d <= range.to; });
  let chosen = pool;
  if (pool.length > max) {
    const byDay = new Map<string, Note[]>();
    for (const n of pool) { const d = dayOf(n); byDay.set(d, [...(byDay.get(d) ?? []), n]); }
    const queues = [...byDay.values()].map((q) => [...q].sort((a, b) => itemText(b).length - itemText(a).length));
    chosen = [];
    for (let round = 0; chosen.length < max; round++) {
      let added = false;
      for (const q of queues) if (q[round] && chosen.length < max) { chosen.push(q[round]); added = true; }
      if (!added) break;
    }
  }
  const label = (n: Note) => {
    const d = new Date(n.createdAt);
    const day = parseYmd(dayOf(n)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    const kind = n.kind === 'journal' ? (n.attachments[0]?.kind === 'audio' ? 'voice note' : n.attachments[0]?.kind === 'video' ? 'video log' : 'journal') : n.kind === 'task' ? 'to-do list' : 'note';
    return `${day}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} · ${kind}`;
  };
  return [...chosen].sort((a, b) => a.createdAt - b.createdAt)
    .map((n, i) => ({ n: i + 1, id: n.id, date: label(n), text: snippetText(n, 700).replace(/^\([^)]*\)\s*/, '') }));
}

const STOP = new Set(['what', 'when', 'where', 'which', 'with', 'about', 'have', 'this', 'that', 'week', 'today', 'yesterday', 'month', 'were', 'does', 'show', 'tell', 'much', 'many', 'from', 'into', 'your', 'mine', 'there', 'their', 'been', 'kind', 'like', 'more', 'most', 'some', 'than', 'then', 'they', 'very', 'will', 'would', 'should', 'could', 'regular', 'mood', 'feel', 'feeling', 'plan', 'planned', 'summary', 'happened']);

export const SUGGESTIONS = [
  'What did I do this week?',
  "What's been on my mind lately?",
  'When did I feel really good this week?',
  'What was stressing me lately?',
  'What did I plan for today?',
  'How regular was I this week?',
];

export const today = todayYmd;

import { moodWord, report, streaks, todayPlan } from './insights';

/** The instant, no-AI answer shown first (and the whole answer when AI is off). */
export function localAnswer(notes: Note[], q: string, now = todayYmd()): { range: Range; intent: Intent; lines: string[] } {
  const intent = intentOf(q);
  const range = parseRange(q, now) ?? (intent === 'plan' ? { from: now, to: now, label: 'today' } : weekRange(now, 0));
  const rep = report(notes, range, now);
  const st = streaks(notes, now);
  const day = (d: string) => parseYmd(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const L: string[] = [];
  if (intent === 'plan') {
    const p = range.from === range.to ? todayPlan(notes, range.from) : null;
    if (p) {
      L.push(`${p.due.length} reminder${p.due.length === 1 ? '' : 's'} due ${range.label}${p.due.length ? ': ' + p.due.map(({ t }) => t.text).join(', ') : ''}.`);
      if (p.overdue.length) L.push(`${p.overdue.length} overdue: ${p.overdue.slice(0, 5).map(({ t }) => t.text).join(', ')}.`);
      if (p.dated.length) L.push(`Dated ${range.label}: ${p.dated.map((n) => n.title || 'untitled').join(', ')}.`);
    } else L.push(`${rep.tasksDue.length} reminders due in ${range.label}.`);
  } else if (intent === 'regular') {
    L.push(`You wrote on ${rep.daysWritten.length} of ${rep.daysSoFar} days in ${range.label} (${rep.entries} entr${rep.entries === 1 ? 'y' : 'ies'}).`);
    if (rep.daysMissed.length) L.push(`No entry on ${rep.daysMissed.map(day).join(', ')}.`);
    L.push(`Streak: ${st.current} day${st.current === 1 ? '' : 's'} now · longest ${st.longest}.`);
  } else if (intent === 'mood') {
    const m = rep.mood;
    if (m.avg == null) L.push(`No mood recorded in ${range.label}.`);
    else {
      L.push(`Average mood ${range.label}: ${moodWord(m.avg)} (${m.avg.toFixed(1)} of 5).`);
      if (m.low && m.high && m.low.day !== m.high.day) L.push(`Lowest ${day(m.low.day)}, best ${day(m.high.day)}.`);
      if (m.fromAi) L.push(`${m.fromAi} of ${m.fromAi + m.fromYou} moods were guessed by AI from what you wrote.`);
    }
  } else {
    L.push(`${range.label[0].toUpperCase() + range.label.slice(1)}: ${rep.entries} journal entr${rep.entries === 1 ? 'y' : 'ies'} on ${rep.daysWritten.length} day${rep.daysWritten.length === 1 ? '' : 's'}` +
      `${rep.voiceNotes ? `, ${rep.voiceNotes} voice note${rep.voiceNotes === 1 ? '' : 's'}` : ''}${rep.videos ? `, ${rep.videos} video${rep.videos === 1 ? '' : 's'}` : ''}, ${rep.tasksDone.length} reminder${rep.tasksDone.length === 1 ? '' : 's'} done.`);
    if (rep.mood.avg != null) L.push(`Mood: ${moodWord(rep.mood.avg)} on average.`);
  }
  return { range, intent, lines: L };
}
