import { describe, expect, it } from 'vitest';
import { dateBucket, folderPath, folderTree, groupNotes, inFolder } from '../src/lib/groups';
import type { Note } from '../src/lib/types';

let seq = 0;
const NOW = new Date(2026, 11, 11, 12).getTime();
const DAY = 86_400_000;
const mk = (p: Partial<Note>): Note => ({
  id: `n${++seq}`, kind: 'note', title: '', body: '', tasks: [], attachments: [], tags: [],
  starred: false, trashed: false, createdAt: NOW, updatedAt: NOW, ...p,
});

describe('dateBucket', () => {
  it('follows Apple Notes sections', () => {
    expect(dateBucket(NOW, NOW)).toBe('Today');
    expect(dateBucket(NOW - DAY, NOW)).toBe('Yesterday');
    expect(dateBucket(NOW - 3 * DAY, NOW)).toBe('Previous 7 Days');
    expect(dateBucket(NOW - 20 * DAY, NOW)).toBe('Previous 30 Days');
    expect(dateBucket(new Date(2026, 2, 3).getTime(), NOW)).toBe(new Intl.DateTimeFormat(undefined, { month: 'long' }).format(new Date(2026, 2, 3)));
    expect(dateBucket(new Date(2024, 5, 1).getTime(), NOW)).toBe('2024');
  });
});

describe('groupNotes', () => {
  const a = mk({ title: 'banana', updatedAt: NOW - 2 * DAY });
  const b = mk({ title: 'apple', updatedAt: NOW, pinned: true });
  const c = mk({ title: 'Cherry', updatedAt: NOW - 40 * DAY });
  it('puts pinned first, then date sections', () => {
    const g = groupNotes([a, b, c], 'edited', NOW);
    expect(g.map((x) => x.label)[0]).toBe('Pinned');
    expect(g[0].items).toEqual([b]);
    expect(g[1]).toEqual({ label: 'Previous 7 Days', items: [a] });
  });
  it('sorts by title A–Z, case-insensitive', () => {
    const g = groupNotes([a, c, mk({ title: 'Apricot' })], 'title', NOW);
    expect(g[0].items.map((n) => n.title)).toEqual(['Apricot', 'banana', 'Cherry']);
  });
});

describe('folders', () => {
  const work = mk({ kind: 'folder' as never, title: 'Work' });
  const clients = mk({ kind: 'folder' as never, title: 'Clients', parentId: work.id });
  const home = mk({ kind: 'folder' as never, title: 'Home' });
  const deep = mk({ kind: 'folder' as never, title: 'Deep', parentId: clients.id });
  const gone = mk({ kind: 'folder' as never, title: 'Gone', trashed: true });
  const folders = [work, clients, home, deep, gone];
  it('builds a one-level tree, A–Z, flattening deeper folders', () => {
    const t = folderTree(folders);
    expect(t.map((n) => n.folder.title)).toEqual(['Home', 'Work']);
    expect(t[1].children.map((n) => n.folder.title)).toEqual(['Clients', 'Deep']);
  });
  it('names a path', () => {
    expect(folderPath(clients.id, folders)).toBe('Work / Clients');
  });
  it('lists items in a folder and its subfolders, skipping archived', () => {
    const x = mk({ folderId: clients.id }), y = mk({ folderId: work.id }), z = mk({ folderId: home.id }), arch = mk({ folderId: work.id, archived: true });
    expect(inFolder([x, y, z, arch], work.id, folders).map((n) => n.id).sort()).toEqual([x.id, y.id].sort());
  });
});
