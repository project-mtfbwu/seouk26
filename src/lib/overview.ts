/**
 * Pure helpers for the Ask → Overview AI summary: periods, a change fingerprint,
 * parsing the model's plain-text reply, checking its citations, and when to refresh.
 * No React, no store: unit-tested in tests/overview.test.ts.
 */
import { addDays, parseYmd } from './calendar';
import { weekRange, type Range } from './insights';
import type { Note } from './types';
import type { Snippet } from './ask';

export type Period = 'today' | 'week' | 'month';
export const PERIODS: { id: Period; label: string }[] = [{ id: 'today', label: 'Today' }, { id: 'week', label: 'This week' }, { id: 'month', label: 'This month' }];

export function periodRange(p: Period, today: string): Range {
  if (p === 'today') return { from: today, to: today, label: 'today' };
  if (p === 'week') return { ...weekRange(today, 0), label: 'this week' };
  const d = parseYmd(today);
  const from = `${today.slice(0, 8)}01`;
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return { from, to: `${today.slice(0, 8)}${String(last).padStart(2, '0')}`, label: 'this month' };
}

/** Anything that would change the overview: items and habit ticks touched since the period began. Cheap string. */
export function fingerprint(notes: Note[], hlogUpdated: number[], range: Range, today: string): string {
  const start = parseYmd(range.from).getTime();
  let n = 0, latest = 0;
  for (const x of notes) {
    if (x.trashed) continue;
    if (x.updatedAt >= start || x.createdAt >= start) { n++; if (x.updatedAt > latest) latest = x.updatedAt; }
  }
  const h = hlogUpdated.reduce((a, b) => Math.max(a, b), 0);
  return `${range.from}|${today}|${n}|${latest}|${h}`;
}

export interface Digest {
  period: Period; from: string; to: string; fp: string; at: number;
  headline: string; bullets: string[]; next: string;
  sources: Pick<Snippet, 'n' | 'id' | 'date'>[];
  /** v2: the narrator. The story in paragraphs, and one line on what connects the period. */
  v?: number; paras?: string[]; thread?: string;
}
export const DIGEST_V = 2;

export const STALE_MS = 30 * 60 * 1000;
export const AUTO_CAP = 12;
/** Refresh automatically when there is none for this period, or the data changed and the last one is at least 30 min old. */
export function needsRefresh(d: Digest | undefined, fp: string, range: Range, now: number): boolean {
  if (!d || d.from !== range.from || (d.v ?? 1) < DIGEST_V) return true;
  return d.fp !== fp && now - d.at >= STALE_MS;
}

/** Read "HEADLINE: … / - bullet / NEXT: …". Tolerates bullets with *, •, numbers, and missing sections. */
export function parseOverview(text: string): { headline: string; bullets: string[]; next: string } {
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
  let headline = '', next = '';
  const bullets: string[] = [];
  for (const l of lines) {
    const h = /^\**headline\**\s*:\s*(.+)$/i.exec(l);
    const n = /^\**next\**\s*:\s*(.+)$/i.exec(l);
    const b = /^(?:[-*•]|\d+[.)])\s+(.+)$/.exec(l);
    if (h) headline = h[1];
    else if (n) next = n[1];
    else if (b) bullets.push(b[1]);
    else if (!headline) headline = l;
  }
  const strip = (s: string) => s.replace(/\*\*/g, '').trim();
  return { headline: strip(headline), bullets: bullets.map(strip).slice(0, 5), next: strip(next) };
}

/** Read the narrator's reply: "TITLE: … / STORY: paragraphs / THREAD: … / NEXT: …". */
export function parseStory(text: string): { title: string; paras: string[]; thread: string; next: string } {
  const clean = (s: string) => s.replace(/\*\*/g, '').replace(/^#+\s*/, '').trim();
  let title = '', thread = '', next = '';
  const paras: string[] = [];
  let cur: string[] = [];
  const flush = () => { if (cur.length) { paras.push(clean(cur.join(' '))); cur = []; } };
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const l = raw.trim();
    const tag = /^\**(title|story|thread|next|headline)\**\s*:\s*(.*)$/i.exec(l);
    if (tag) {
      flush();
      const [, k, v] = tag;
      const key = k.toLowerCase();
      if (key === 'title' || key === 'headline') title = clean(v);
      else if (key === 'thread') thread = clean(v);
      else if (key === 'next') next = clean(v);
      else if (v) cur.push(v);
      continue;
    }
    if (!l) { flush(); continue; }
    if (!title && !paras.length && !cur.length && l.length < 70 && !/[.!?]$/.test(l)) { title = clean(l); continue; }
    cur.push(l.replace(/^[-*•]\s+/, ''));
  }
  flush();
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  return { title: cap(title.replace(/[.]$/, '')), paras: paras.filter(Boolean).slice(0, 4), thread, next };
}

/** checkCites for a paragraph: each sentence keeps a citation only if it shares a word with that entry. */
export function checkParagraph(p: string, entries: { n: number; text: string }[]): string {
  return (p.match(/[^.!?]+[.!?]+(?:\s*\[[\d,\s]+\])?["”’)]*\s*|[^.!?]+$/g) ?? [p]).map((s) => checkCites(s.trim(), entries)).filter(Boolean).join(' ');
}

const STOP = new Set(['about', 'after', 'again', 'also', 'been', 'before', 'being', 'could', 'days', 'does', 'done', 'each', 'feel', 'felt', 'from', 'have', 'into', 'just', 'like', 'more', 'most', 'much', 'only', 'over', 'same', 'some', 'still', 'than', 'that', 'their', 'them', 'then', 'there', 'they', 'this', 'today', 'very', 'want', 'week', 'were', 'what', 'when', 'which', 'while', 'will', 'with', 'would', 'your', 'yours', 'you’re', "you're"]);
const words = (s: string) => new Set(s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/)
  .filter((w) => w.length >= 4 && !STOP.has(w)).map((w) => w.replace(/(ing|ed|es|s)$/, '')));

/**
 * Keep a citation [n] only when entry n shares a meaningful word with the bullet
 * (the model cited the wrong entry in about half of our tests). Unknown numbers go too.
 */
export function checkCites(bullet: string, entries: { n: number; text: string }[]): string {
  const byN = new Map(entries.map((e) => [e.n, e.text]));
  const own = words(bullet.replace(/\[[\d,\s]+\]/g, ''));
  return bullet.replace(/\s*\[([\d,\s]+)\]/g, (_m, g: string) => {
    const keep = g.split(/,\s*/).map(Number).filter((n) => {
      const t = byN.get(n);
      if (!t) return false;
      const tw = words(t);
      for (const w of own) if (tw.has(w)) return true;
      return false;
    });
    return keep.length ? ` [${keep.join(', ')}]` : '';
  }).trim();
}

/** "Fri 11 Dec" style label for a period, for headings. */
export function periodLabel(r: Range): string {
  const f = (d: string, o: Intl.DateTimeFormatOptions) => parseYmd(d).toLocaleDateString('en-GB', o);
  if (r.from === r.to) return f(r.from, { weekday: 'short', day: 'numeric', month: 'short' });
  if (r.label === 'this month') return f(r.from, { month: 'long', year: 'numeric' });
  return `${f(r.from, { day: 'numeric', month: 'short' })} – ${f(r.to, { day: 'numeric', month: 'short' })}`;
}

export const yesterday = (d: string) => addDays(d, -1);
