import { describe, expect, it } from 'vitest';
import { ditherPixels, lines, shareStats } from '../src/lib/share';
import type { Note, Attachment } from '../src/lib/types';

const T = '2026-12-15';
const at = (d: string, h = 10) => new Date(`${d}T${String(h).padStart(2, '0')}:00:00`).getTime();
let i = 0;
const note = (p: Partial<Note>): Note => ({ id: `n${i++}`, kind: 'journal', title: '', body: '', tasks: [], attachments: [], tags: [], starred: false, trashed: false, createdAt: at(T), updatedAt: at(T), ...p });
const media = (kind: 'audio' | 'video', duration: number): Attachment => ({ kind, blobId: `b${i++}`, mime: 'x', duration, size: 1 } as Attachment);
const noHabits = { habits: [], marksOf: () => () => undefined };

describe('shareStats', () => {
  const notes = [
    ...Array.from({ length: 24 }, () => note({ attachments: [media('video', 30)] })),
    ...Array.from({ length: 3 }, () => note({ attachments: [media('audio', 60)] })),
    note({ body: 'a text entry' }),
    note({ kind: 'note', title: 'Idea' }), note({ kind: 'note', title: 'Plan' }),
    note({ kind: 'task', title: 'List', tasks: [{ id: 't', text: 'x', done: true, doneAt: at(T, 9) }, { id: 'u', text: 'y', done: false }] }),
    note({ body: 'yesterday', createdAt: at('2026-12-14') }), note({ body: 'two days ago', createdAt: at('2026-12-13') }),
    note({ attachments: [media('video', 30)], trashed: true }),
  ];
  const s = shareStats(notes, noHabits.habits, noHabits.marksOf, 'today', T);
  const n = (id: string) => s.tiles.find((t) => t.id === id)?.n;
  it('counts today by kind, trash excluded', () => {
    expect(n('video')).toBe(24);
    expect(n('voice')).toBe(3);
    expect(n('text')).toBe(1);
    expect(n('notes')).toBe(2);
    expect(n('tasks')).toBe(1);
  });
  it('minutes recorded = voice + video', () => expect(n('minutes')).toBe(15)); // 3×1 min + 24×0.5 min
  it('hides zero tiles and uses singular labels', () => {
    expect(s.tiles.some((t) => t.id === 'habits')).toBe(false);
    expect(s.tiles.find((t) => t.id === 'text')?.label).toBe('journal entry');
    expect(s.tiles.find((t) => t.id === 'video')?.label).toBe('video logs');
  });
  it('streak counts consecutive journal days', () => expect(s.streak).toBe(3));
  it('the week includes earlier days', () => expect(shareStats(notes, [], noHabits.marksOf, 'week', T).tiles.find((t) => t.id === 'text')!.n).toBeGreaterThanOrEqual(1));
});

describe('lines', () => {
  const base = { period: 'today' as const, range: { from: T, to: T, label: '' }, title: '', when: '', tiles: [], habitsAll: false };
  it('a 3-day streak is "on a roll", first', () => expect(lines({ ...base, streak: 3, total: 4 })[0]).toBe("3 days in a row. I'm on a roll."));
  it('a week streak', () => expect(lines({ ...base, streak: 9, total: 4 })[0]).toBe('Day 9 in a row. Unstoppable.'));
  it('nothing yet: a fresh page, never a fake claim', () => {
    const l = lines({ ...base, streak: 0, total: 0 });
    expect(l[0]).toBe('Fresh page. Starting now.');
    expect(l.some((x) => /roll|Unstoppable|Big day/.test(x))).toBe(false);
  });
  it('all habits done shows up', () => expect(lines({ ...base, streak: 1, total: 2, habitsAll: true })).toContain('Every habit, done.'));
  it('no duplicates', () => { const l = lines({ ...base, streak: 1, total: 1 }); expect(new Set(l).size).toBe(l.length); });
});

describe('ditherPixels', () => {
  it('snaps every channel to 4 levels and keeps alpha', () => {
    const w = 8, h = 8, px = new Uint8ClampedArray(w * h * 4);
    for (let k = 0; k < w * h; k++) { px[k * 4] = k * 4; px[k * 4 + 1] = 128; px[k * 4 + 2] = 255 - k * 3; px[k * 4 + 3] = 200; }
    ditherPixels(px, w, h, 4);
    const ok = new Set([0, 85, 170, 255]);
    for (let k = 0; k < w * h; k++) { for (let c = 0; c < 3; c++) expect(ok.has(px[k * 4 + c])).toBe(true); expect(px[k * 4 + 3]).toBe(200); }
  });
  it('a flat mid grey becomes a pattern (that is the dither)', () => {
    const w = 8, h = 8, px = new Uint8ClampedArray(w * h * 4).fill(128);
    ditherPixels(px, w, h, 2);
    const vals = new Set<number>(); for (let k = 0; k < w * h; k++) vals.add(px[k * 4]);
    expect([...vals].sort((a, b) => a - b)).toEqual([0, 255]);
  });
});
