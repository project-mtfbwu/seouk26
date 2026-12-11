/** Folders, pin/archive and Apple Notes list grouping. Pure. */
import type { Note } from './types';

export type SortKey = 'edited' | 'created' | 'title';
export const SORT_LABEL: Record<SortKey, string> = { edited: 'Date edited', created: 'Date created', title: 'Title' };

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const titleOf = (n: Note) => (n.title.trim() || n.body.trim().split('\n')[0] || '').replace(/^#+\s*/, '');

export function sortNotes(notes: Note[], key: SortKey): Note[] {
  const a = [...notes];
  if (key === 'title') return a.sort((x, y) => collator.compare(titleOf(x), titleOf(y)) || y.updatedAt - x.updatedAt);
  if (key === 'created') return a.sort((x, y) => y.createdAt - x.createdAt);
  return a.sort((x, y) => y.updatedAt - x.updatedAt);
}

const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const monthName = new Intl.DateTimeFormat(undefined, { month: 'long' });

/** Apple Notes' date sections. */
export function dateBucket(t: number, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(t)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return 'Previous 7 Days';
  if (days < 30) return 'Previous 30 Days';
  const d = new Date(t);
  return d.getFullYear() === new Date(now).getFullYear() ? monthName.format(d) : String(d.getFullYear());
}

/** Sections in display order: Pinned first, then date buckets (or one A–Z section when sorted by title). */
export function groupNotes(notes: Note[], key: SortKey, now = Date.now()): { label: string; items: Note[] }[] {
  const sorted = sortNotes(notes, key);
  const out: { label: string; items: Note[] }[] = [];
  const pinned = sorted.filter((n) => n.pinned);
  if (pinned.length) out.push({ label: 'Pinned', items: pinned });
  const rest = sorted.filter((n) => !n.pinned);
  if (key === 'title') { if (rest.length) out.push({ label: pinned.length ? 'Notes' : '', items: rest }); return out; }
  for (const n of rest) {
    const label = dateBucket(key === 'created' ? n.createdAt : n.updatedAt, now);
    const last = out.at(-1);
    if (last && last.label === label) last.items.push(n); else out.push({ label, items: [n] });
  }
  return out;
}

export interface FolderNode { folder: Note; depth: number; children: FolderNode[] }

/** Folders as a tree (one sub-level; deeper parents are flattened onto their nearest live ancestor), A–Z. */
export function folderTree(folders: Note[]): FolderNode[] {
  const live = folders.filter((f) => !f.trashed);
  const ids = new Set(live.map((f) => f.id));
  const byName = (a: Note, b: Note) => collator.compare(a.title, b.title);
  const roots = live.filter((f) => !f.parentId || !ids.has(f.parentId)).sort(byName);
  const rootIds = new Set(roots.map((r) => r.id));
  const rootOf = (f: Note): string | undefined => {
    let p = f.parentId, guard = 0;
    while (p && !rootIds.has(p) && guard++ < 20) p = live.find((x) => x.id === p)?.parentId;
    return p && rootIds.has(p) ? p : undefined;
  };
  return roots.map((r) => ({
    folder: r, depth: 0,
    children: live.filter((f) => !rootIds.has(f.id) && rootOf(f) === r.id).sort(byName).map((f) => ({ folder: f, depth: 1, children: [] })),
  }));
}

export const flatTree = (tree: FolderNode[]): FolderNode[] => tree.flatMap((n) => [n, ...n.children]);

/** The folder and every folder below it. */
export function folderAndBelow(id: string, folders: Note[]): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) { grew = false; for (const f of folders) if (!f.trashed && f.parentId && out.has(f.parentId) && !out.has(f.id)) { out.add(f.id); grew = true; } }
  return out;
}

export function folderPath(id: string | undefined, folders: Note[]): string {
  const parts: string[] = [];
  let f = folders.find((x) => x.id === id && !x.trashed), guard = 0;
  while (f && guard++ < 20) { parts.unshift(f.title || 'Untitled folder'); f = folders.find((x) => x.id === f!.parentId && !x.trashed); }
  return parts.join(' / ');
}

/** Items filed in a folder or its subfolders (live, not archived). */
export function inFolder(notes: Note[], id: string, folders: Note[]): Note[] {
  const ids = folderAndBelow(id, folders);
  return notes.filter((n) => !n.trashed && !n.archived && n.folderId && ids.has(n.folderId));
}

/** Items that are visible in ordinary lists. */
export const isLive = (n: Note) => !n.trashed && !n.archived;
