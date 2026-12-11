/**
 * Tags you create before using them (Tags → Add a tag, or a ready-made one).
 * Kept in the synced, encrypted prefs row, so phone and laptop share them.
 * Tags typed in text or added to an item still work as before.
 */
import { useMemo } from 'react';
import { getPrefs, setPrefs, usePrefs } from './overviewStore';
import { normTag, tagCounts } from './tags';
import type { Note } from './types';

/** Common journal topics (Day One / Daylio style), offered until you add them. */
export const PREMADE = ['work', 'family', 'friends', 'health', 'fitness', 'gratitude', 'ideas', 'learning', 'money', 'travel', 'goals', 'reading'];

export const validTag = (t: string) => /^[\p{L}\p{N}_][\p{L}\p{N}_\-/]*$/u.test(normTag(t));

export function useSavedTags(): string[] {
  const p = usePrefs();
  return p.tags ?? EMPTY;
}
const EMPTY: string[] = [];

export function addSavedTags(...tags: string[]) {
  const cur = getPrefs().tags ?? [];
  const add = tags.map(normTag).filter((t) => t && validTag(t) && !cur.includes(t));
  if (add.length) setPrefs({ tags: [...cur, ...add] });
  return add;
}
export function removeSavedTag(tag: string) {
  const cur = getPrefs().tags ?? [];
  const t = normTag(tag);
  if (cur.some((x) => x === t || x.startsWith(t + '/'))) setPrefs({ tags: cur.filter((x) => x !== t && !x.startsWith(t + '/')) });
}
export function renameSavedTag(from: string, to: string) {
  const cur = getPrefs().tags ?? [];
  const f = normTag(from), t = normTag(to);
  if (cur.some((x) => x === f || x.startsWith(f + '/'))) setPrefs({ tags: [...new Set(cur.map((x) => (x === f ? t : x.startsWith(f + '/') ? t + x.slice(f.length) : x)))] });
}

/** Every tag with its count: used tags first by count, then saved-but-unused tags (count 0). */
export function useAllTags(notes: Note[]): [string, number][] {
  const saved = useSavedTags();
  return useMemo(() => {
    const used = tagCounts(notes);
    const have = new Set(used.map(([t]) => t));
    return [...used, ...saved.filter((t) => !have.has(t)).sort().map((t) => [t, 0] as [string, number])];
  }, [notes, saved]);
}
