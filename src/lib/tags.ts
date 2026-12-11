/** Tags: the stored `tags[]` plus `#tags` typed in the text (Bear-style). */

/** `#` + letters/digits/_-/ ; not inside a word or URL fragment; not all digits (#1 is a number, not a tag). */
const INLINE = /(^|[^\p{L}\p{N}_&/#])#([\p{L}\p{N}_][\p{L}\p{N}_\-/]*)/gu;

export const normTag = (t: string) => t.trim().replace(/^#+/, '').replace(/\/+$/, '').toLowerCase();

export function inlineTags(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(INLINE)) {
    const t = normTag(m[2]);
    if (t && !/^\d+$/.test(t)) out.add(t);
  }
  return [...out];
}

export function allTags(n: { tags: string[]; body: string; title?: string }): string[] {
  return [...new Set([...n.tags.map(normTag), ...inlineTags(n.body), ...inlineTags(n.title ?? '')])].filter(Boolean);
}

/** Every tag in the vault with how many items carry it, most used first. */
export function tagCounts(notes: { tags: string[]; body: string; title?: string; trashed?: boolean; archived?: boolean }[]): [string, number][] {
  const m = new Map<string, number>();
  for (const n of notes) if (!n.trashed && !n.archived) for (const t of allTags(n)) m.set(t, (m.get(t) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** [start, end, tag] of each inline `#tag` (start is at the `#`). */
export function inlineTagRanges(text: string): [number, number, string][] {
  const out: [number, number, string][] = [];
  for (const m of text.matchAll(INLINE)) {
    const t = normTag(m[2]);
    if (!t || /^\d+$/.test(t)) continue;
    const start = m.index! + m[1].length;
    const raw = m[2].replace(/\/+$/, '');
    out.push([start, start + 1 + raw.length, t]);
  }
  return out;
}

/** `tag` is `of` or nested below it. */
export const isUnder = (tag: string, of: string) => tag === of || tag.startsWith(of + '/');

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Inline `#from` and `#from/…`, case-insensitive, with the same boundaries as INLINE. */
const inlineRe = (from: string) => new RegExp(`(^|[^\\p{L}\\p{N}_&/#])#(${esc(from)})(?=$|/|[^\\p{L}\\p{N}_\\-/])`, 'giu');

interface Taggable { tags: string[]; body: string; title: string; tasks: { text: string }[] }

function rewrite<T extends Taggable>(n: T, from: string, map: (rest: string) => string | null, inline: (m: string) => string): T | null {
  const f = normTag(from);
  const tags: string[] = [];
  for (const t of n.tags) {
    const nt = normTag(t);
    if (isUnder(nt, f)) { const r = map(nt.slice(f.length)); if (r) tags.push(r); } else tags.push(t);
  }
  const re = inlineRe(f);
  const fix = (s: string) => s.replace(re, (_all, pre: string) => pre + inline(f));
  const next = { ...n, tags: [...new Set(tags)], body: fix(n.body), title: fix(n.title), tasks: n.tasks.map((t) => ({ ...t, text: fix(t.text) })) };
  const same = next.body === n.body && next.title === n.title && JSON.stringify(next.tags) === JSON.stringify(n.tags)
    && next.tasks.every((t, i) => t.text === n.tasks[i].text);
  return same ? null : next;
}

/** Rename a tag (and its children) in one note; null when the note does not have it. */
export function renameTag<T extends Taggable>(n: T, from: string, to: string): T | null {
  const t = normTag(to);
  if (!t) return null;
  return rewrite(n, from, (rest) => t + rest, () => '#' + t);
}

/** Remove a tag (and its children) from one note; inline `#tag` keeps its word. */
export function removeTag<T extends Taggable>(n: T, tag: string): T | null {
  return rewrite(n, tag, () => null, (f) => f.split('/').pop()!);
}

/** Tags as a tree order: parents before children, A–Z, with depth for indentation. */
export function tagTree(counts: [string, number][]): { tag: string; name: string; depth: number; count: number }[] {
  const all = new Map(counts);
  for (const [t] of counts) { const parts = t.split('/'); for (let i = 1; i < parts.length; i++) { const p = parts.slice(0, i).join('/'); if (!all.has(p)) all.set(p, 0); } }
  return [...all.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([tag, count]) => ({ tag, name: tag.split('/').pop()!, depth: tag.split('/').length - 1, count }));
}
