/**
 * Share card ("Strava for your day"): highlight counts only, never what you wrote or said.
 * Pure helpers here (stats, motivation lines, ordered dithering); drawing lives in ShareCard.tsx.
 */
import { addDays, parseYmd, today as todayYmd } from './calendar';
import { report, streaks, weekRange, type Range } from './insights';
import { counts, dayStatus, scheduledOn, type Habit, type MarksOf } from './habits';
import type { Note } from './types';

export type SharePeriod = 'today' | 'week';
export interface Tile { id: string; n: number; label: string }
export interface ShareStats { period: SharePeriod; range: Range; title: string; when: string; tiles: Tile[]; streak: number; total: number; habitsAll: boolean }

const plural = (n: number, one: string, many = one + 's') => (n === 1 ? one : many);

export function shareRange(p: SharePeriod, today = todayYmd()): Range {
  return p === 'today' ? { from: today, to: today, label: 'Today' } : weekRange(today);
}

/** Habit check-ins that count (done or the minimum) in the range, and whether today's are all done. */
export function habitCount(habits: Habit[], marksOf: (id: string) => MarksOf, r: Range, today = todayYmd()) {
  let done = 0, dueToday = 0, doneToday = 0;
  for (const h of habits.filter((x) => !x.trashed && !x.archived)) {
    const marks = marksOf(h.id);
    for (let d = r.from; d <= r.to && d <= today; d = addDays(d, 1)) if (counts(dayStatus(h, marks(d)))) done++;
    if (!h.paused && h.repeat.kind !== 'weekly' && scheduledOn(h, today)) { dueToday++; if (counts(dayStatus(h, marks(today)))) doneToday++; }
  }
  return { done, allToday: dueToday > 0 && doneToday === dueToday };
}

export function shareStats(notes: Note[], habits: Habit[], marksOf: (id: string) => MarksOf, period: SharePeriod, today = todayYmd()): ShareStats {
  const range = shareRange(period, today);
  const rep = report(notes, range, today);
  const texts = rep.entries - rep.voiceNotes - rep.videos; // journal entries with no recording (approx.; one entry holds one recording)
  const hc = habitCount(habits, marksOf, range, today);
  const mins = Math.round(rep.voiceMinutes + notes.filter((n) => n.kind === 'journal' && !n.trashed && n.createdAt >= parseYmd(range.from).getTime() && n.createdAt < parseYmd(addDays(range.to, 1)).getTime())
    .flatMap((n) => n.attachments.filter((a) => a.kind === 'video')).reduce((s, a) => s + a.duration / 60, 0));
  const all: Tile[] = [
    { id: 'video', n: rep.videos, label: plural(rep.videos, 'video log') },
    { id: 'voice', n: rep.voiceNotes, label: plural(rep.voiceNotes, 'voice note') },
    { id: 'text', n: Math.max(0, texts), label: plural(texts, 'journal entry', 'journal entries') },
    { id: 'notes', n: rep.notes, label: plural(rep.notes, 'note') },
    { id: 'tasks', n: rep.tasksDone.length, label: plural(rep.tasksDone.length, 'task done', 'tasks done') },
    { id: 'habits', n: hc.done, label: plural(hc.done, 'habit check-in') },
    { id: 'minutes', n: mins, label: plural(mins, 'minute recorded', 'minutes recorded') },
  ];
  const tiles = all.filter((t) => t.n > 0);
  const s = streaks(notes, today);
  const d = parseYmd(today);
  return {
    period, range, tiles, streak: s.current, habitsAll: hc.allToday,
    total: rep.entries + rep.notes + rep.tasksDone.length + hc.done,
    title: period === 'today' ? 'My day' : 'My week',
    when: period === 'today'
      ? d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
      : `${parseYmd(range.from).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} – ${parseYmd(range.to).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`,
  };
}

/** Motivation lines from the numbers (no AI: instant, private, never made up). Best first. */
export function lines(s: ShareStats): string[] {
  const out: string[] = [];
  if (s.streak >= 30) out.push(`${s.streak} days straight. This is who I am now.`);
  else if (s.streak >= 7) out.push(`Day ${s.streak} in a row. Unstoppable.`);
  else if (s.streak >= 3) out.push(`${s.streak} days in a row. I'm on a roll.`);
  if (s.period === 'today' && s.habitsAll) out.push('Every habit, done.');
  if (s.total >= 10) out.push(s.period === 'today' ? 'Big day. All of it on the record.' : 'Big week. All of it on the record.');
  if (s.streak === 1 && s.period === 'today') out.push('Day one. Showing up.');
  if (!s.total) out.push(s.period === 'today' ? 'Fresh page. Starting now.' : 'A fresh week starts now.');
  out.push(s.period === 'today' ? 'Showed up today. That counts.' : 'Showed up this week. That counts.', '1% better than yesterday.', 'Small steps, every day.');
  return [...new Set(out)];
}

// ---- ordered (Bayer) dithering: the retro look ----
const BAYER8 = (() => {
  const m = [[0, 2], [3, 1]];
  let b = m;
  while (b.length < 8) {
    const n = b.length, out: number[][] = Array.from({ length: n * 2 }, () => Array(n * 2).fill(0));
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const v = 4 * b[y][x];
      out[y][x] = v; out[y][x + n] = v + 2; out[y + n][x] = v + 3; out[y + n][x + n] = v + 1;
    }
    b = out;
  }
  return b.map((r) => r.map((v) => (v + 0.5) / 64 - 0.5));
})();

/** In place: each channel snapped to `levels` steps, with an 8×8 Bayer threshold so tones become pixel patterns. */
export function ditherPixels(px: Uint8ClampedArray, w: number, h: number, levels = 4) {
  const k = levels - 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = BAYER8[y & 7][x & 7], i = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) {
      const v = Math.round((px[i + c] / 255) * k + t);
      px[i + c] = Math.max(0, Math.min(k, v)) * (255 / k);
    }
  }
}

/** Colour looks for the share card background, as per-pixel grades (a small "LUT" in code). */
export type Look = 'none' | 'dim' | 'vivid' | 'pastel' | 'story';
export const LOOKS: { id: Look; label: string; hint: string }[] = [
  { id: 'none', label: 'None', hint: 'The picture as it is, no overlay' },
  { id: 'dim', label: 'Low light', hint: 'Darkened so the words stand out' },
  { id: 'vivid', label: 'Vivid', hint: 'Punchy, oversaturated, music-video colour' },
  { id: 'pastel', label: 'Pastel', hint: 'Soft, faded, candy colours' },
  { id: 'story', label: 'Storybook', hint: 'Warm pinks and mustard, flat and symmetrical-film style' },
];
const clamp8 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
const curve = (f: (x: number) => number) => Uint8ClampedArray.from({ length: 256 }, (_, i) => clamp8(Math.round(f(i / 255) * 255)));
const GRADES: Partial<Record<Look, { sat: number; r: Uint8ClampedArray; g: Uint8ClampedArray; b: Uint8ClampedArray; tint?: [number, number, number, number] }>> = (() => {
  const vivid = (x: number) => 0.5 + (x - 0.5) * 1.22 + 0.04; // contrast around mid-grey, a little brighter
  return {
    // music video: strong saturation, contrast, a little lift in the mids
    vivid: { sat: 1.75, r: curve(vivid), g: curve(vivid), b: curve((x) => vivid(x) + 0.02) },
    // pastel: lifted blacks, low contrast, desaturated, washed pink-mint
    pastel: { sat: 0.55, r: curve((x) => 0.40 + x * 0.60), g: curve((x) => 0.38 + x * 0.58), b: curve((x) => 0.40 + x * 0.58), tint: [255, 200, 220, 0.16] },
    // storybook: warm salmon highlights, mustard mids, blue pulled down, slightly faded
    story: { sat: 1.05, r: curve((x) => 0.14 + x * 0.90), g: curve((x) => 0.09 + x * 0.80), b: curve((x) => 0.10 + x * 0.42), tint: [238, 168, 124, 0.20] },
  };
})();
/** How much of the darkening overlay each look keeps, so the words stay readable. */
export const SCRIM: Record<Look, number> = { none: 0, dim: 1, vivid: 0.45, pastel: 0.28, story: 0.38 };
/** Applies a look to RGBA pixels in place. 'none' and 'dim' leave the colours alone. */
export function gradePixels(px: Uint8ClampedArray, look: Look) {
  const g = GRADES[look]; if (!g) return;
  const { sat, r: R, g: G, b: B, tint } = g;
  const [tr, tg, tb, ta] = tint ?? [0, 0, 0, 0];
  for (let i = 0; i < px.length; i += 4) {
    let r = px[i], gg = px[i + 1], b = px[i + 2];
    const l = 0.299 * r + 0.587 * gg + 0.114 * b;
    r = l + (r - l) * sat; gg = l + (gg - l) * sat; b = l + (b - l) * sat;
    r = R[clamp8(r | 0)]; gg = G[clamp8(gg | 0)]; b = B[clamp8(b | 0)];
    if (ta) { r += (tr - r) * ta; gg += (tg - gg) * ta; b += (tb - b) * ta; }
    px[i] = r; px[i + 1] = gg; px[i + 2] = b;
  }
}
