import { describe, expect, it } from 'vitest';
import { addMonths, dayIndex, dayMood, monthGrid, upcoming, withDay, yearMoods, ymd } from '../src/lib/calendar';
import type { Note } from '../src/lib/types';

let seq = 0;
const mk = (p: Partial<Note>): Note => ({
  id: `n${++seq}`, kind: 'journal', title: '', body: '', tasks: [], attachments: [], tags: [],
  starred: false, trashed: false, createdAt: Date.now(), updatedAt: Date.now(), ...p,
});
const at = (s: string, h = 10) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, h).getTime(); };

describe('monthGrid', () => {
  it('covers Dec 2026 in whole Monday-first weeks', () => {
    const g = monthGrid('2026-12', 1);
    expect(g[0][0]).toEqual({ day: '2026-11-30', inMonth: false }); // Dec 1 2026 is a Tuesday
    expect(g.flat().filter((c) => c.inMonth)).toHaveLength(31);
    expect(g.every((w) => w.length === 7)).toBe(true);
  });
  it('starts on Sunday when asked', () => {
    expect(monthGrid('2026-12', 0)[0][0].day).toBe('2026-11-29');
  });
  it('steps months across years', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
  });
});

describe('dayIndex', () => {
  const j1 = mk({ createdAt: at('2026-12-09', 8), mood: '😐' });
  const j2 = mk({ createdAt: at('2026-12-09', 20), mood: '😄' });
  const note = mk({ kind: 'note', date: '2026-12-12' });
  const undated = mk({ kind: 'note' });
  const list = mk({ kind: 'task', tasks: [{ id: 'a', text: 'pay rent', done: false, due: '2026-12-01' }, { id: 'b', text: 'call', done: true, due: '2026-12-20' }, { id: 'c', text: 'plan', done: false, due: '2026-12-15' }] });
  const gone = mk({ createdAt: at('2026-12-09'), trashed: true });
  const idx = dayIndex([j1, j2, note, undated, list, gone]);

  it('puts journal entries on their day, dated notes on their date, reminders on their due day', () => {
    expect(idx.get('2026-12-09')!.map((i) => i.note.id)).toEqual([j1.id, j2.id]);
    expect(idx.get('2026-12-12')![0].type).toBe('note');
    expect(idx.get('2026-12-15')![0].type).toBe('due');
    expect([...idx.values()].flat().some((i) => i.note.id === undated.id || i.note.id === gone.id)).toBe(false);
  });
  it('takes the latest mood of the day', () => {
    expect(dayMood(idx.get('2026-12-09'))).toBe('😄');
  });
  it('lists upcoming items and overdue open reminders', () => {
    const u = upcoming([j1, note, list], '2026-12-10');
    expect(u.overdue.map((i) => i.type === 'due' && i.task.text)).toEqual(['pay rent']);
    expect(u.days.map(([d]) => d)).toEqual(['2026-12-12', '2026-12-15']); // the done reminder is left out
  });
  it('builds a year of moods', () => {
    const y = yearMoods([j1, j2], 2026);
    expect(y[11][8]).toBe(0);
    expect(y[11][9]).toBe(-1);
    expect(y[1][29]).toBeNull(); // Feb 30
  });
});

describe('withDay', () => {
  it('keeps the time of day', () => {
    const t = withDay(at('2026-12-10', 14), '2026-11-02');
    expect(ymd(t)).toBe('2026-11-02');
    expect(new Date(t).getHours()).toBe(14);
  });
});
