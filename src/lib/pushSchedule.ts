/** Pure: turn habits into the reminder schedule the server stores (ids, minutes, weekdays). */
import type { Habit } from './habits';

const epochDay = (ymd: string) => { const [y, m, d] = ymd.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000); };
const rotate = (mask: number, shift: number) => { let out = 0; for (let d = 0; d < 7; d++) if (mask & (1 << d)) out |= 1 << ((d + shift + 7) % 7); return out; };

export interface PushItem { rid: string; minute: number; days: number; every?: number; start?: number; end?: number; once?: number }
/** Pure: the schedule the server needs. A reminder "10 min before 00:05" moves to the evening before. */
export function scheduleFor(habits: Habit[], rid: (id: string) => string): PushItem[] {
  const out: PushItem[] = [];
  for (const h of habits) {
    if (!h.remind?.on || !h.time || h.paused || h.archived || h.trashed) continue;
    const [hh, mm] = h.time.split(':').map(Number);
    let minute = hh * 60 + mm - (h.remind.before || 0);
    const shift = minute < 0 ? -1 : 0;
    minute = (minute + 1440) % 1440;
    const r = h.repeat;
    const bounds = { start: epochDay(h.start) + shift, ...(h.end ? { end: epochDay(h.end) + shift } : {}) };
    if (r.kind === 'weekdays') { const mask = rotate(r.days.reduce((m, d) => m | (1 << d), 0), shift); if (mask) out.push({ rid: rid(h.id), minute, days: mask, ...bounds }); }
    else if (r.kind === 'interval' && r.every > 1) out.push({ rid: rid(h.id), minute, days: 127, every: r.every, ...bounds });
    else out.push({ rid: rid(h.id), minute, days: 127, ...bounds });
  }
  return out.sort((a, b) => a.rid.localeCompare(b.rid));
}

