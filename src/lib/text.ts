/** Pure helpers shared by the AI code, insights and tests (no browser APIs here). */
import type { Note } from './types';

/** Everything a person said or wrote in an item, in reading order. */
export function itemText(n: Note): string {
  return [n.title, n.body, ...n.tasks.map((t) => t.text), ...n.attachments.map((a) => a.transcript?.text ?? '')]
    .map((s) => s.trim()).filter(Boolean).join('\n');
}
/** FNV-1a: cheap change detector for "has this text been analysed already". */
export function textHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + s.length.toString(36);
}

/** Mood emoji by score - 1 (the calendar's MOODS, reversed). */
export const MOOD_EMOJI = ['😢', '😕', '😐', '🙂', '😄'];

/** Mood on the 1–5 scale for an item: your own pick first, the AI guess second. */
export function moodOf(n: Note): { score: number; by: 'you' | 'ai' } | null {
  const own = n.mood ? MOOD_EMOJI.indexOf(n.mood) : -1;
  if (own >= 0) return { score: own + 1, by: 'you' };
  return n.ai?.mood ? { score: n.ai.mood, by: 'ai' } : null;
}
