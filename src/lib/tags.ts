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
export function tagCounts(notes: { tags: string[]; body: string; title?: string; trashed?: boolean }[]): [string, number][] {
  const m = new Map<string, number>();
  for (const n of notes) if (!n.trashed) for (const t of allTags(n)) m.set(t, (m.get(t) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
