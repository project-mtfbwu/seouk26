// HabitStack rules, with hand-counted fixtures. Today = Fri 11 Dec 2026; weeks start Monday.
import { describe, expect, it } from 'vitest';
import {
  dayStatus, dueToday, habitDay, habitStats, habitStreaks, K, mergeDays, mergeLog, orderForDay, progress, repeatLabel, sameDays, scheduledOn,
  type DayMarks, type Habit, type HabitLog,
} from '../src/lib/habits';
import { scheduleFor } from '../src/lib/pushSchedule';

const TODAY = '2026-12-11';
const steps = [{ id: 'a', title: 'A', min: 5, type: 'timer' as const }, { id: 'b', title: 'B', min: 10, type: 'check' as const }];
const habit = (p: Partial<Habit> = {}): Habit => ({ id: 'h1', kind: 'habit', title: 'Speak', icon: '🗣️', color: 'accent', repeat: { kind: 'daily' }, start: '2026-12-01', steps, createdAt: 1, updatedAt: 1, ...p });
const m = (v: Record<string, unknown>, at = 1): DayMarks => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, { v: x, at }]));
const full = m({ 's:a': 1, 's:b': 1 });
const book = (days: Record<string, DayMarks>) => (d: string) => days[d];

describe('schedule', () => {
  it('weekdays, interval, start and end', () => {
    const wd = habit({ repeat: { kind: 'weekdays', days: [1, 3, 5] } });
    expect(scheduledOn(wd, '2026-12-11')).toBe(true); // Fri
    expect(scheduledOn(wd, '2026-12-10')).toBe(false); // Thu
    const iv = habit({ repeat: { kind: 'interval', every: 3 } });
    expect(['2026-12-01', '2026-12-04', '2026-12-07', '2026-12-10'].every((d) => scheduledOn(iv, d))).toBe(true);
    expect(scheduledOn(iv, '2026-12-11')).toBe(false);
    expect(scheduledOn(habit(), '2026-11-30')).toBe(false);
    expect(scheduledOn(habit({ end: '2026-12-05' }), '2026-12-06')).toBe(false);
    expect(repeatLabel({ kind: 'weekdays', days: [1, 2, 3, 4, 5] })).toBe('Weekdays');
  });
  it('the day boundary moves late-night ticks to the day before', () => {
    const t = new Date(2026, 11, 12, 1, 30).getTime(); // 01:30 on the 12th
    expect(habitDay(t, '00:00')).toBe('2026-12-12');
    expect(habitDay(t, '04:00')).toBe('2026-12-11');
  });
});

describe('status', () => {
  const h = habit();
  it('done, minimum (bad day), partial, skipped, open', () => {
    expect(dayStatus(h, full)).toBe('done');
    expect(dayStatus(h, m({ min: 1 }))).toBe('minimum');
    expect(dayStatus(h, m({ 's:a': 1 }))).toBe('partial');
    expect(dayStatus(h, m({ skip: 'Sick' }))).toBe('skipped');
    expect(dayStatus(h, undefined)).toBe('open');
    expect(progress(h, m({ 's:a': 1 }))).toBeCloseTo(5 / 15);
  });
  it('uses the steps as they were that day', () => {
    const snap = m({ snap: [{ id: 'old', title: 'Old', min: 5, type: 'check' }], 's:old': 1 });
    expect(dayStatus(h, snap)).toBe('done');
  });
  it('a habit with no steps is ticked as a whole', () => {
    expect(dayStatus(habit({ steps: [] }), m({ done: 1 }))).toBe('done');
  });
});

describe('streaks and stats', () => {
  // Dec 1–11 daily. Done: 1,2,3 | missed 4 | done 5,6 | skipped 7 | minimum 8 | done 9,10 | today open
  const days: Record<string, DayMarks> = {
    '2026-12-01': full, '2026-12-02': full, '2026-12-03': full, '2026-12-05': full, '2026-12-06': full,
    '2026-12-07': m({ skip: 'Travel' }), '2026-12-08': m({ min: 1 }), '2026-12-09': full, '2026-12-10': full,
  };
  it('skip is see-through, minimum counts, open today does not break', () => {
    const s = habitStreaks(habit(), book(days), TODAY);
    expect(s.current).toBe(5); // 5,6,(7 skip),8,9,10
    expect(s.best).toBe(5);
  });
  it('counts done days, bad days, misses and minutes', () => {
    const s = habitStats(habit(), book(days), TODAY, 1);
    expect(s.doneDays).toBe(7);
    expect(s.badDays).toBe(1);
    expect(s.skipped).toBe(1);
    expect(s.missed).toBe(1); // the 4th; today is still open
    expect(s.minutes).toBe(7 * 15);
    expect(s.rate30).toBeCloseTo(8 / 9); // 10 past days − 1 skip = 9 counted, 8 done
    expect(s.missedYesterday).toBe(false);
    expect(s.steps.find((x) => x.id === 'a')).toEqual({ id: 'a', title: 'A', done: 7, of: 9 });
  });
  it('flags "never miss twice" after a miss', () => {
    const s = habitStats(habit(), book({ ...days, '2026-12-10': {} }), TODAY, 1);
    expect(s.missedYesterday).toBe(true);
    expect(s.current).toBe(0);
  });
  it('weekly habits count whole weeks and leave the list once the week is met', () => {
    const h = habit({ repeat: { kind: 'weekly', times: 2 } });
    // weeks (Mon start): 30 Nov–6 Dec: done 1st, 3rd → met. 7–13 Dec: done 8th, 9th → met
    const d = book({ '2026-12-01': full, '2026-12-03': full, '2026-12-08': full, '2026-12-09': full });
    expect(habitStreaks(h, d, TODAY, 1)).toMatchObject({ current: 2, unit: 'week' });
    expect(dueToday(h, d, TODAY)).toBe(false);
    expect(dueToday(h, book({ '2026-12-08': full }), TODAY)).toBe(true);
  });
});

describe('two devices, offline', () => {
  it('merges tick by tick: newest mark wins, nothing is lost', () => {
    const phone = { '2026-12-11': { 's:a': { v: 1, at: 100 }, 's:b': { v: 0, at: 50 } } };
    const laptop = { '2026-12-11': { 's:b': { v: 1, at: 120 } }, '2026-12-10': { 's:a': { v: 1, at: 90 } } };
    const out = mergeDays(phone, laptop);
    expect(out['2026-12-11']['s:a'].v).toBe(1);
    expect(out['2026-12-11']['s:b'].v).toBe(1);
    expect(out['2026-12-10']['s:a'].v).toBe(1);
    expect(sameDays(mergeDays(phone, laptop), mergeDays(laptop, phone))).toBe(true); // same result on both devices
    const un = mergeDays(out, { '2026-12-11': { 's:a': { v: 0, at: 200 } } });
    expect(un['2026-12-11']['s:a'].v).toBe(0); // an un-tick later wins
  });
  it('mergeLog keeps the habit and month', () => {
    const a: HabitLog = { id: 'x', kind: 'hlog', habitId: 'h1', month: '2026-12', days: { '2026-12-01': full }, createdAt: 5, updatedAt: 5 };
    const b: HabitLog = { ...a, days: { '2026-12-02': full }, createdAt: 3, updatedAt: 9 };
    const r = mergeLog(a, b);
    expect(Object.keys(r.days).sort()).toEqual(['2026-12-01', '2026-12-02']);
    expect(r.createdAt).toBe(3);
  });
});

describe('stacking order', () => {
  it('puts a stacked habit right after the one it follows', () => {
    const med = habit({ id: 'med', time: '07:00' });
    const speak = habit({ id: 'sp', time: '07:15', after: { habitId: 'med' } });
    const read = habit({ id: 'rd', time: '06:00' });
    const any = habit({ id: 'any', time: undefined });
    expect(orderForDay([speak, any, med, read]).map((x) => [x.h.id, x.stacked])).toEqual([['rd', false], ['med', false], ['sp', true], ['any', false]]);
  });
});

describe('reminder schedule (what the server learns)', () => {
  const rid = (id: string) => `r-${id}-xxxxxxxx`;
  it('minutes, weekday masks and every-N-days', () => {
    const items = scheduleFor([
      habit({ id: 'a', time: '07:30', remind: { on: true, before: 10 } }),
      habit({ id: 'b', time: '00:05', remind: { on: true, before: 10 }, repeat: { kind: 'weekdays', days: [1] } }), // Mon 00:05 − 10 → Sun 23:55
      habit({ id: 'c', time: '09:00', remind: { on: true, before: 0 }, repeat: { kind: 'interval', every: 2 } }),
      habit({ id: 'd', time: '09:00', remind: { on: false, before: 0 } }),
      habit({ id: 'e', remind: { on: true, before: 0 } }), // no time
      habit({ id: 'f', time: '09:00', remind: { on: true, before: 0 }, paused: true }),
    ], rid);
    expect(items).toEqual([
      { rid: rid('a'), minute: 440, days: 127, start: Math.round(Date.UTC(2026, 11, 1) / 86400000) },
      { rid: rid('b'), minute: 1435, days: 1, start: Math.round(Date.UTC(2026, 10, 30) / 86400000) },
      { rid: rid('c'), minute: 540, days: 127, every: 2, start: Math.round(Date.UTC(2026, 11, 1) / 86400000) },
    ]);
  });
});
