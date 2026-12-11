/**
 * Local full-text search over decrypted notes. Runs entirely on the device.
 *
 * Every word must match somewhere (any order); a word matches at a word start
 * (strong) or inside a word (weak); accents and case are ignored.
 */
import type { Note } from './types';
import { allTags, normTag } from './tags';

export interface Query {
  words: string[];
  phrases: string[];
  not: string[];
  tags: string[];
  is: string[];
  folder?: string;
  /** true when nothing at all was typed */
  empty: boolean;
}

/** Lower case, accents removed. */
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Fold, keeping a map from each folded char back to its index in the original. */
function foldMap(s: string): { text: string; map: number[] } {
  let text = '';
  const map: number[] = [];
  let i = 0;
  for (const ch of s) {
    const f = fold(ch);
    for (let j = 0; j < f.length; j++) map.push(i);
    text += f;
    i += ch.length;
  }
  map.push(i);
  return { text, map };
}

export const IS_FILTERS = ['journal', 'note', 'task', 'voice', 'video', 'text', 'starred', 'open', 'done', 'pinned', 'archived'] as const;

export function parseQuery(raw: string): Query {
  const q: Query = { words: [], phrases: [], not: [], tags: [], is: [], empty: !raw.trim() };
  for (const m of raw.matchAll(/(-?)(?:"([^"]*)"?|(\S+))/g)) {
    const neg = m[1] === '-';
    const phrase = m[2];
    const tok = m[3];
    if (phrase !== undefined) {
      const p = fold(phrase).trim().replace(/\s+/g, ' ');
      if (p) (neg ? q.not : q.phrases).push(p);
      continue;
    }
    if (!tok) continue;
    if (tok.startsWith('#') && tok.length > 1) { const t = normTag(tok); if (t) q.tags.push(t); continue; }
    const kv = /^(is|in):(.+)$/i.exec(tok);
    if (kv) {
      if (kv[1].toLowerCase() === 'is') q.is.push(kv[2].toLowerCase());
      else q.folder = kv[2].toLowerCase();
      continue;
    }
    const w = fold(tok).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (w) (neg ? q.not : q.words).push(w);
  }
  return q;
}

const isWordStart = (text: string, at: number) => at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1]);

/** 2 = some occurrence starts a word, 1 = only inside words, 0 = absent. */
function wordHit(text: string, w: string): 0 | 1 | 2 {
  let at = text.indexOf(w);
  if (at < 0) return 0;
  while (at >= 0) {
    if (isWordStart(text, at)) return 2;
    at = text.indexOf(w, at + 1);
  }
  return 1;
}

function passesIs(n: Note, f: string): boolean {
  switch (f) {
    case 'journal': case 'entry': return n.kind === 'journal';
    case 'note': return n.kind === 'note';
    case 'task': case 'tasks': case 'list': return n.kind === 'task';
    case 'voice': case 'audio': return n.attachments.some((a) => a.kind === 'audio');
    case 'video': return n.attachments.some((a) => a.kind === 'video');
    case 'text': return !n.attachments.length;
    case 'starred': return n.starred;
    case 'open': return n.tasks.some((t) => !t.done);
    case 'done': return n.tasks.length > 0 && n.tasks.every((t) => t.done);
    case 'pinned': return !!n.pinned;
    case 'archived': return !!n.archived;
    default: return true; // unknown filters are ignored, never hide everything
  }
}

export interface Ctx {
  /** folder id → its path ("Work / Clients"), for `in:`; any level matches */
  folderName?: (id: string) => string | undefined;
}

/** Score of a note for a query, or null when it does not match. */
export function matchNote(n: Note, q: Query, ctx: Ctx = {}): number | null {
  if (q.is.some((f) => !passesIs(n, f))) return null;
  if (q.folder) {
    const name = n.folderId ? ctx.folderName?.(n.folderId) : undefined;
    if (!name || !fold(name).split(' / ').some((seg) => seg.startsWith(q.folder!))) return null;
  }
  const tags = allTags(n);
  if (q.tags.some((t) => !tags.some((x) => x === t || x.startsWith(t)))) return null;

  const title = fold(n.title);
  const body = fold([n.body, ...n.tasks.map((t) => t.text), ...n.attachments.map((a) => a.transcript?.text ?? ''), n.ai?.en ?? ''].join('\n'));
  const tagText = tags.join(' ');
  const all = `${title}\n${body}\n${tagText}`;

  if (q.not.some((w) => all.includes(w))) return null;
  const flat = (s: string) => s.replace(/\s+/g, ' ');
  if (q.phrases.some((p) => !flat(all).includes(p))) return null;

  let score = q.phrases.length * 4 + q.tags.length * 5;
  for (const w of q.words) {
    const t = wordHit(title, w), g = wordHit(tagText, w), b = wordHit(body, w);
    if (!t && !g && !b) return null;
    score += Math.max(t === 2 ? 6 : t === 1 ? 3 : 0, g === 2 ? 5 : g === 1 ? 2 : 0, b === 2 ? 2 : b === 1 ? 1 : 0);
  }
  return score;
}

/** Matching notes, best first, then newest. Trashed items are never searched. */
export function search(notes: Note[], raw: string, ctx: Ctx = {}): Note[] {
  const q = parseQuery(raw);
  if (q.empty) return [];
  const hits: [Note, number][] = [];
  for (const n of notes) {
    if (n.trashed) continue;
    if (n.archived && !q.is.includes('archived')) continue;
    const s = matchNote(n, q, ctx);
    if (s !== null) hits.push([n, s]);
  }
  return hits.sort((a, b) => b[1] - a[1] || b[0].createdAt - a[0].createdAt).map(([n]) => n);
}

/** Merged [start, end) ranges in `text` for every word and phrase of the query. */
export function highlightRanges(text: string, raw: string): [number, number][] {
  const q = parseQuery(raw);
  const terms = [...q.words, ...q.phrases].filter(Boolean);
  if (!terms.length) return [];
  const { text: f, map } = foldMap(text);
  const flatIdx: number[] = []; // phrases match across any whitespace run
  let flat = '';
  for (let i = 0; i < f.length; i++) {
    if (/\s/.test(f[i]) && /\s/.test(flat.at(-1) ?? 'x')) continue;
    flat += /\s/.test(f[i]) ? ' ' : f[i];
    flatIdx.push(i);
  }
  flatIdx.push(f.length);
  const out: [number, number][] = [];
  for (const t of terms) {
    let at = flat.indexOf(t);
    while (at >= 0) {
      out.push([map[flatIdx[at]], map[flatIdx[at + t.length - 1] + 1]]);
      at = flat.indexOf(t, at + t.length);
    }
  }
  out.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const r of out) {
    const last = merged.at(-1);
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  return merged;
}

// ---- recent searches (this device only, never synced) -------------------------
const RECENT = 'sk:recent-searches';
export const recentSearches = (): string[] => { try { return JSON.parse(localStorage.getItem(RECENT) ?? '[]'); } catch { return []; } };
export function rememberSearch(q: string) {
  const t = q.trim();
  if (!t) return;
  localStorage.setItem(RECENT, JSON.stringify([t, ...recentSearches().filter((x) => x !== t)].slice(0, 8)));
}
export const clearRecentSearches = () => localStorage.removeItem(RECENT);
