import { describe, expect, it } from 'vitest';
import { readQuick } from '../src/lib/quickdate';

const T = '2026-12-17'; // a Thursday
const r = (s: string) => readQuick(s, T);

describe('readQuick: dates typed in a task', () => {
  it('reads tomorrow and a time, and cleans the title', () => {
    expect(r('Call Sam tomorrow 5pm')).toMatchObject({ due: '2026-12-18', time: '17:00', clean: 'Call Sam' });
    expect(r('Call Sam tomorrow at 5:30 pm')).toMatchObject({ due: '2026-12-18', time: '17:30', clean: 'Call Sam' });
  });
  it('reads Indian words: kal, naalaiku, parso, aaj', () => {
    expect(r('Pay rent kal')).toMatchObject({ due: '2026-12-18', clean: 'Pay rent' });
    expect(r('Gym naalaiku 7am')).toMatchObject({ due: '2026-12-18', time: '07:00', clean: 'Gym' });
    expect(r('Bank parso')).toMatchObject({ due: '2026-12-19' });
    expect(r('Call mom aaj')).toMatchObject({ due: T });
  });
  it('weekdays: full names alone, short names only after on/next/this', () => {
    expect(r('Send deck Friday')).toMatchObject({ due: '2026-12-18', clean: 'Send deck' });
    expect(r('Send deck on fri')).toMatchObject({ due: '2026-12-18', clean: 'Send deck' });
    expect(r('Review next thursday')).toMatchObject({ due: '2026-12-24' });
    expect(r('Review thursday')).toMatchObject({ due: T });
    expect(r('Call mon')).toBeNull(); // a name, not Monday (the false match Microsoft warns about)
  });
  it('day and month, rolling into next year when passed', () => {
    expect(r('Visa 3 Jan')).toMatchObject({ due: '2027-01-03', clean: 'Visa' });
    expect(r('Party Dec 20th')).toMatchObject({ due: '2026-12-20', clean: 'Party' });
    expect(r('Pay 25/12')).toMatchObject({ due: '2026-12-25' });
    expect(r('31/2 nothing')).toBeNull();
  });
  it('repeats', () => {
    expect(r('Water plants every day')).toMatchObject({ repeat: 'daily', due: T, clean: 'Water plants' });
    expect(r('Standup every monday 10am')).toMatchObject({ repeat: 'weekly', due: '2026-12-21', time: '10:00', clean: 'Standup' });
    expect(r('Rent monthly')).toMatchObject({ repeat: 'monthly' });
    expect(r('Stretch weekdays')).toMatchObject({ repeat: 'weekdays', due: T });
  });
  it('a time alone means today; bare "at 5" means evening', () => {
    expect(r('Call dad at 5')).toMatchObject({ due: T, time: '17:00', clean: 'Call dad' });
    expect(r('Lunch at noon')).toMatchObject({ time: '12:00', clean: 'Lunch' });
    expect(r('Meet at 9:15')).toMatchObject({ time: '09:15' });
    expect(r('in 3 days check')).toMatchObject({ due: '2026-12-20', clean: 'check' });
    expect(r('Dinner tonight')).toMatchObject({ due: T, time: '20:00', clean: 'Dinner' });
  });
  it('leaves plain text alone', () => {
    expect(r('Buy 5 apples')).toBeNull();
    expect(r('I may go')).toBeNull();
    expect(r('Read chapter 12')).toBeNull();
  });
});
