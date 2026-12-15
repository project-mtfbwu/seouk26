/**
 * Ask → Overview: makes the AI summary for a period, keeps it as an encrypted
 * synced row (so phone and laptop share it), refreshes it automatically when
 * the data changed and it is at least 30 minutes old, and holds the synced
 * "morning review" setting. Saved chats live here too (kind 'chat').
 */
import { useMemo, useSyncExternalStore } from 'react';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { api } from './api';
import { getState, save, useStore } from './store';
import { aiSettings } from './ai';
import { today as todayYmd, parseYmd } from './calendar';
import { factsText } from './insights';
import { storyEntries, type Snippet } from './ask';
import { habitFacts } from './habits';
import { habitData } from './habitStore';
import { AUTO_CAP, DIGEST_V, checkParagraph, fingerprint, needsRefresh, parseStory, periodRange, type Digest, type Period } from './overview';
import type { Note } from './types';

/** Same id on every device for the same name, unreadable to the server. */
const idCache = new Map<string, string>();
export function extraId(name: string) {
  const k = getState().keys!.pubkeyHex + '|' + name;
  const hit = idCache.get(k);
  if (hit) return hit;
  const mac = hmac(sha256, getState().keys!.notesKey, utf8ToBytes(`seouk26/extra|${name}`));
  const id = 'n' + Array.from(mac.slice(0, 12), (x) => x.toString(36).padStart(2, '0')).join('').slice(0, 20);
  idCache.set(k, id);
  return id;
}
const blank = (id: string, kind: string): Note => ({ id, kind: kind as Note['kind'], title: '', body: '', tasks: [], attachments: [], tags: [], starred: false, trashed: false, createdAt: Date.now(), updatedAt: Date.now() });
type DigestRow = Note & { digest?: Digest; prefs?: Prefs };

// ---- status per period (updating / error), for the UI ------------------------------------------
type Status = { busy: boolean; error?: string };
let status: Record<string, Status> = {};
const sl = new Set<() => void>();
const setStatus = (p: Period, s: Status) => { status = { ...status, [p]: s }; sl.forEach((l) => l()); };
export const useOverviewStatus = (p: Period) => useSyncExternalStore((l) => (sl.add(l), () => sl.delete(l)), () => status[p] ?? IDLE);
const IDLE: Status = { busy: false };

export function useDigest(p: Period): Digest | undefined {
  return useStore((s) => {
    if (!s.keys) return undefined;
    const id = extraId(`digest|${p}`);
    return (s.extras.find((x) => x.id === id) as DigestRow | undefined)?.digest;
  });
}

function inputs(p: Period) {
  const now = todayYmd();
  const range = periodRange(p, now);
  const st = getState();
  const { habits, marksOf } = habitData();
  const hLines = habits.length ? habitFacts(habits, marksOf, range.from, range.to, now) : [];
  const entries = storyEntries(st.notes, range, 16);
  const fp = fingerprint(st.notes, st.hlogs.map((l) => (l as unknown as { updatedAt: number }).updatedAt ?? 0), range, now);
  return { now, range, facts: [factsText(st.notes, range, now), ...hLines].join('\n'), entries, hasData: entries.length > 0 || hLines.length > 0, fp };
}

const AUTO_KEY = () => `sk:ov-auto:${getState().keys!.pubkeyHex.slice(0, 16)}`;
function takeAuto(): boolean {
  const day = todayYmd();
  const v = JSON.parse(localStorage.getItem(AUTO_KEY()) || '{}') as { day?: string; n?: number };
  const n = v.day === day ? v.n ?? 0 : 0;
  if (n >= AUTO_CAP) return false;
  localStorage.setItem(AUTO_KEY(), JSON.stringify({ day, n: n + 1 }));
  return true;
}

const inflight = new Set<Period>();
/** Make (or remake) the summary for a period. `manual` skips the 30-minute rule and the daily auto cap. */
export async function runOverview(p: Period, manual = false): Promise<void> {
  const st = getState();
  if (!st.keys || !aiSettings().enabled || inflight.has(p)) return;
  const x = inputs(p);
  if (!x.hasData) return;
  if (!manual) {
    const cur = (st.extras.find((r) => r.id === extraId(`digest|${p}`)) as DigestRow | undefined)?.digest;
    if (!needsRefresh(cur, x.fp, x.range, Date.now()) || !takeAuto()) return;
  }
  inflight.add(p); setStatus(p, { busy: true });
  try {
    const res = await api.overview(st.keys, {
      period: x.range.label,
      today: parseYmd(x.now).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      facts: x.facts,
      entries: x.entries.map(({ n, date, text }) => ({ n, date, text })),
    });
    if (!res.text) throw new Error(res.error || 'no reply');
    const o = parseStory(res.text);
    if (!o.paras.length) throw new Error('reply unreadable');
    const paras = o.paras.map((t) => checkParagraph(t, x.entries)).filter(Boolean);
    // on a thin day the model pads a "thread" anyway: only keep it when there are 3+ entries to connect
    const thread = x.entries.length >= 3 ? o.thread.replace(/\s*\[[\d,\s]+\]/g, '') : '';
    const used = new Set(paras.flatMap((b) => [...b.matchAll(/\[([\d,\s]+)\]/g)].flatMap((m) => m[1].split(/,\s*/).map(Number))));
    const digest: Digest = {
      period: p, from: x.range.from, to: x.range.to, fp: x.fp, at: Date.now(), headline: o.title, bullets: [], next: o.next,
      v: DIGEST_V, paras, thread,
      sources: x.entries.filter((e: Snippet) => used.has(e.n)).map(({ n, id, date }) => ({ n, id, date })),
    };
    const id = extraId(`digest|${p}`);
    const row = (getState().extras.find((r) => r.id === id) as DigestRow | undefined) ?? blank(id, 'digest');
    save({ ...row, digest } as Note, { silent: true, now: true });
    setStatus(p, { busy: false });
  } catch (e) {
    setStatus(p, { busy: false, error: navigator.onLine ? (e as Error).message : 'You are offline' });
  } finally { inflight.delete(p); }
}

// ---- morning review (synced setting; the reminder itself goes through push.ts) ----------------
export interface Prefs { morning?: { on: boolean; time: string }; tags?: string[]; reviewVideo?: boolean; hideHud?: boolean }
export function usePrefs(): Prefs {
  return useStore((s) => (s.keys ? ((s.extras.find((x) => x.id === extraId('prefs')) as DigestRow | undefined)?.prefs ?? NONE) : NONE));
}
const NONE: Prefs = {};
export function getPrefs(): Prefs {
  const st = getState();
  if (!st.keys) return {};
  return (st.extras.find((x) => x.id === extraId('prefs')) as DigestRow | undefined)?.prefs ?? {};
}
export function setPrefs(p: Prefs) {
  const id = extraId('prefs');
  const row = (getState().extras.find((r) => r.id === id) as DigestRow | undefined) ?? (blank(id, 'digest') as DigestRow);
  save({ ...row, prefs: { ...row.prefs, ...p } } as Note);
}

// ---- saved chats --------------------------------------------------------------------------------
export type SavedMsg = { role: 'user'; text: string } | { role: 'assistant'; text: string; local: string[]; sources: Snippet[]; error?: string };
export type ChatRow = Note & { msgs: SavedMsg[] };
export function useChats(): ChatRow[] {
  const extras = useStore((s) => s.extras);
  return useMemo(() => extras.filter((x) => (x.kind as string) === 'chat' && !x.trashed).sort((a, b) => b.updatedAt - a.updatedAt) as ChatRow[], [extras]);
}
