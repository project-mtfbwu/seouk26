/**
 * Reads a date, time or repeat typed into a task, the way Microsoft To Do does:
 * "Call Sam tomorrow 5pm" → due tomorrow at 17:00, title "Call Sam".
 * Understands a few words people here actually type: kal / naalaiku / parso.
 * Pure and local: nothing leaves the phone.
 */
import { addDays, parseYmd } from './calendar';
import type { TaskRepeat } from './tasks';

export interface Quick {
  due?: string; time?: string; repeat?: TaskRepeat;
  /** the words that were read, as typed, in order (shown on the chip, removed from the title) */
  matched: string[];
  /** the title with those words taken out */
  clean: string;
}

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY = '(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)';
/** full names stand alone; short ones ("mon", "sat", "wed") need on/next/this, so "call mon" stays a name */
const DAY_FULL = '(sunday|monday|tuesday|wednesday|thursday|friday|saturday)';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const dayIdx = (s: string) => DAYS.indexOf(s.slice(0, 3).toLowerCase());
const pad = (n: number) => String(n).padStart(2, '0');

/** next date that falls on weekday `w`: today counts unless `strict` */
function onWeekday(today: string, w: number, strict: boolean) {
  let d = strict ? addDays(today, 1) : today;
  while (parseYmd(d).getDay() !== w) d = addDays(d, 1);
  return d;
}
function dayMonth(today: string, day: number, mon: number): string | undefined {
  const t = parseYmd(today);
  if (mon < 0 || mon > 11 || day < 1 || day > 31) return;
  let y = t.getFullYear();
  const make = (yy: number) => { const d = new Date(yy, mon, day); return d.getMonth() === mon ? `${yy}-${pad(mon + 1)}-${pad(day)}` : undefined; };
  let s = make(y); if (!s) return;
  if (s < today) { y += 1; s = make(y); }
  return s;
}

type Rule = { re: RegExp; apply: (m: RegExpExecArray, q: Quick, today: string) => boolean | void };
// Order matters: repeats first ("every monday" must not be read as just "monday").
const RULES: Rule[] = [
  { re: /\b(?:every ?day|daily|roz)\b/i, apply: (_m, q, t) => { q.repeat = 'daily'; q.due ??= t; } },
  { re: /\b(?:every weekday|weekdays)\b/i, apply: (_m, q, t) => { q.repeat = 'weekdays'; q.due ??= onWeekday(t, [0, 6].includes(parseYmd(t).getDay()) ? 1 : parseYmd(t).getDay(), false); } },
  { re: new RegExp(`\\bevery ${DAY}\\b`, 'i'), apply: (m, q, t) => { q.repeat = 'weekly'; q.due = onWeekday(t, dayIdx(m[1]), false); } },
  { re: /\b(?:every week|weekly)\b/i, apply: (_m, q, t) => { q.repeat = 'weekly'; q.due ??= t; } },
  { re: /\b(?:every month|monthly)\b/i, apply: (_m, q, t) => { q.repeat = 'monthly'; q.due ??= t; } },
  { re: /\b(?:every year|yearly)\b/i, apply: (_m, q, t) => { q.repeat = 'yearly'; q.due ??= t; } },
  { re: /\b(?:day after tomorrow|parso|parson)\b/i, apply: (_m, q, t) => { q.due = addDays(t, 2); } },
  { re: /\b(?:tomorrow|tmrw|tmr|kal|naalaiku|naalaikku|nalaiku)\b/i, apply: (_m, q, t) => { q.due = addDays(t, 1); } },
  { re: /\btonight\b/i, apply: (_m, q, t) => { q.due = t; q.time ??= '20:00'; } },
  { re: /\b(?:today|aaj|indru|inniku)\b/i, apply: (_m, q, t) => { q.due = t; } },
  { re: /\bin (\d{1,2}) (day|days|week|weeks)\b/i, apply: (m, q, t) => { const n = +m[1] * (m[2].startsWith('week') ? 7 : 1); if (!n) return false; q.due = addDays(t, n); } },
  { re: /\bnext week\b/i, apply: (_m, q, t) => { q.due = onWeekday(t, 1, true); } },
  { re: new RegExp(`\\b(next |this |on )${DAY}\\b`, 'i'), apply: (m, q, t) => { q.due = onWeekday(t, dayIdx(m[2]), /next/i.test(m[1])); } },
  { re: new RegExp(`\\b()${DAY_FULL}\\b`, 'i'), apply: (m, q, t) => { q.due = onWeekday(t, dayIdx(m[2]), false); } },
  { re: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? ${MON}\\b`, 'i'), apply: (m, q, t) => { const d = dayMonth(t, +m[1], MONTHS.indexOf(m[2].slice(0, 3).toLowerCase())); if (!d) return false; q.due = d; } },
  { re: new RegExp(`\\b${MON} (\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i'), apply: (m, q, t) => { const d = dayMonth(t, +m[2], MONTHS.indexOf(m[1].slice(0, 3).toLowerCase())); if (!d) return false; q.due = d; } },
  // 17/12 is day/month, as written in India and the UK
  { re: /\b(\d{1,2})\/(\d{1,2})\b/, apply: (m, q, t) => { const d = dayMonth(t, +m[1], +m[2] - 1); if (!d) return false; q.due = d; } },
  // times: 5pm, 5:30 pm, at 17:00, at 5 (a bare "at 5" before 8 means evening), noon
  { re: /\b(?:at )?(\d{1,2})(?:[:.](\d{2}))? ?(am|pm)\b/i, apply: (m, q) => { let h = +m[1]; const mm = +(m[2] ?? 0); if (h < 1 || h > 12 || mm > 59) return false; if (/pm/i.test(m[3]) && h < 12) h += 12; if (/am/i.test(m[3]) && h === 12) h = 0; q.time = `${pad(h)}:${pad(mm)}`; } },
  { re: /\bat (\d{1,2})[:.](\d{2})\b/i, apply: (m, q) => { const h = +m[1], mm = +m[2]; if (h > 23 || mm > 59) return false; q.time = `${pad(h)}:${pad(mm)}`; } },
  { re: /\bat (\d{1,2})\b(?![:./])/i, apply: (m, q) => { let h = +m[1]; if (h > 23) return false; if (h >= 1 && h < 8) h += 12; q.time = `${pad(h)}:00`; } },
  { re: /\b(?:at )?noon\b/i, apply: (_m, q) => { q.time = '12:00'; } },
];

export function readQuick(text: string, today: string): Quick | null {
  const q: Quick = { matched: [], clean: text };
  let rest = text;
  const spans: [number, number][] = [];
  for (const r of RULES) {
    const m = r.re.exec(rest);
    if (!m) continue;
    if (r.apply(m, q, today) === false) continue;
    q.matched.push(m[0].trim());
    spans.push([m.index, m.index + m[0].length]);
    // blank out what was read so later rules don't read it again
    rest = rest.slice(0, m.index) + ' '.repeat(m[0].length) + rest.slice(m.index + m[0].length);
  }
  if (!q.matched.length) return null;
  if (q.time && !q.due) q.due = today;
  q.clean = rest.replace(/\s+([,.!?])/g, '$1').replace(/\s{2,}/g, ' ').replace(/\s+(?:on|at|by)\s*$/i, '').trim().replace(/^[,\s]+|[,\s]+$/g, '');
  return q;
}
