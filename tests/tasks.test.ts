import { describe, expect, it } from 'vitest';
import { completeTask, dueLabel, nextDue, orderTasks, taskSchedule } from '../src/lib/tasks';
import type { Note, TaskItem } from '../src/lib/types';

describe('nextDue', () => {
  it('steps each repeat', () => {
    expect(nextDue('2026-12-11', 'daily')).toBe('2026-12-12');
    expect(nextDue('2026-12-11', 'weekly')).toBe('2026-12-18');
    expect(nextDue('2026-12-11', 'weekdays')).toBe('2026-12-14'); // Fri → Mon
    expect(nextDue('2026-12-11', 'yearly')).toBe('2027-12-11');
  });
  it('clamps month ends', () => {
    expect(nextDue('2027-01-31', 'monthly')).toBe('2027-02-28');
    expect(nextDue('2028-01-31', 'monthly')).toBe('2028-02-29');
    expect(nextDue('2026-12-31', 'monthly')).toBe('2027-01-31');
    expect(nextDue('2028-02-29', 'yearly')).toBe('2029-02-28');
  });
});

describe('completeTask', () => {
  const ts: TaskItem[] = [{ id: 'a', text: 'Pay rent', done: false, due: '2026-12-01', repeat: 'monthly' }, { id: 'b', text: 'Milk', done: false }];
  it('adds the next copy after a repeating task', () => {
    const r = completeTask(ts, 'a', () => 'n', 1);
    expect(r.tasks.map((t) => [t.id, t.done, t.due])).toEqual([['a', true, '2026-12-01'], ['n', false, '2027-01-01'], ['b', false, undefined]]);
  });
  it('just ticks a plain task', () => {
    expect(completeTask(ts, 'b', () => 'n', 1).next).toBeUndefined();
  });
});

describe('ordering and labels', () => {
  it('sorts by date with undated last; subtasks are not top level', () => {
    const ts: TaskItem[] = [{ id: 'x', text: 'x', done: false }, { id: 'y', text: 'y', done: false, due: '2026-12-12', time: '08:00' }, { id: 'z', text: 'z', done: false, due: '2026-12-12' }, { id: 's', text: 's', done: false, parentId: 'y' }];
    expect(orderTasks(ts, 'date').map((t) => t.id)).toEqual(['y', 'z', 'x']);
  });
  it('marks overdue by day and by time', () => {
    expect(dueLabel({ due: '2026-12-10' }, '2026-12-11')!.overdue).toBe(true);
    expect(dueLabel({ due: '2026-12-11', time: '08:00' }, '2026-12-11', 9 * 60)!.overdue).toBe(true);
    expect(dueLabel({ due: '2026-12-11', time: '10:00' }, '2026-12-11', 9 * 60)).toMatchObject({ overdue: false });
    expect(dueLabel({ due: '2026-12-12' }, '2026-12-11')!.text).toBe('Tomorrow');
  });
});

describe('taskSchedule', () => {
  const list = (tasks: TaskItem[]): Note => ({ id: 'L', kind: 'task', title: 'Home', body: '', tasks, attachments: [], tags: [], starred: false, trashed: false, createdAt: 0, updatedAt: 0 });
  const now = new Date(2026, 11, 11, 9, 0).getTime();
  it('schedules a one-shot at the due time minus the notice', () => {
    const [x] = taskSchedule([list([{ id: 't', text: 'Dentist', done: false, due: '2026-12-12', time: '00:20', notify: 30 }])], (k) => 'r' + k.length, now);
    expect(x.minute).toBe(23 * 60 + 50); // the evening before
    expect(x.every).toBeUndefined();
    expect(x.once).toBe(Math.round(Date.UTC(2026, 11, 11) / 86400000));
  });
  it('skips done, past, untimed and silent tasks', () => {
    const out = taskSchedule([list([
      { id: 'a', text: 'a', done: true, due: '2026-12-12', time: '10:00', notify: 0 },
      { id: 'b', text: 'b', done: false, due: '2026-12-10', time: '10:00', notify: 0 },
      { id: 'c', text: 'c', done: false, due: '2026-12-12', notify: 0 },
      { id: 'd', text: 'd', done: false, due: '2026-12-12', time: '10:00' },
    ])], (k) => k, now);
    expect(out).toEqual([]);
  });
});
