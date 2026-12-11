/**
 * AI features, all opt-in (Settings → AI). When on, this device sends audio or
 * text to the app's own Worker, which hands it to Workers AI and keeps nothing.
 * Results are written back into the encrypted note and sync like any edit.
 *
 * Background work never blocks the UI: a scheduler looks for recordings without
 * a transcript and journal entries whose analysis is stale, and runs a few jobs
 * at a time. The "queue" is simply that scan, so nothing is lost when the app
 * closes or goes offline: the next scan finds the same work again.
 */
import { useSyncExternalStore } from 'react';
import { api, ApiError } from './api';
import { getNote, getState, mediaBytes, onStoreChange, patchNote } from './store';
import { DIRECT_MAX_SEC, decodeMono16k, split } from './audio';
import type { Attachment, Note } from './types';
import { itemText, textHash } from './text';
export { itemText, textHash, moodOf, MOOD_EMOJI } from './text';
import { toast } from './ui';

// ---- settings (per device; nothing here is synced) ---------------------------------
export type Spoken = 'auto' | 'en' | 'hi-en' | 'ta-en' | 'bn-en';
export const SPOKEN_LABEL: Record<Spoken, string> = { auto: 'Auto', en: 'English', 'hi-en': 'Hinglish', 'ta-en': 'Tanglish', 'bn-en': 'Benglish' };
export interface AiSettings { enabled: boolean; auto: boolean; show: boolean; spoken: Spoken }
const SKEY = 'sk:ai';
const DEFAULTS: AiSettings = { enabled: false, auto: true, show: true, spoken: 'auto' };
let settings: AiSettings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SKEY) ?? '{}') };
const sl = new Set<() => void>();
export const aiSettings = () => settings;
export function setAi(patch: Partial<AiSettings>) {
  settings = { ...settings, ...patch };
  localStorage.setItem(SKEY, JSON.stringify(settings));
  sl.forEach((l) => l());
  if (settings.enabled) kick();
}
export const useAi = () => useSyncExternalStore((l) => (sl.add(l), () => sl.delete(l)), () => settings);

// ---- job status, for the UI ---------------------------------------------------------
export type JobState = 'queued' | 'running' | 'error';
let jobs: Record<string, JobState> = {};
const jl = new Set<() => void>();
const setJob = (key: string, st: JobState | null) => {
  const next = { ...jobs };
  if (st) next[key] = st; else delete next[key];
  jobs = next; jl.forEach((l) => l());
};
export const useJob = (key: string) => useSyncExternalStore((l) => (jl.add(l), () => jl.delete(l)), () => jobs[key]);
export const tKey = (blobId: string) => `t:${blobId}`;
export const aKey = (noteId: string) => `a:${noteId}`;

const failures = new Map<string, number>();
let pausedUntil = 0;

// ---- text helpers ---------------------------------------------------------------------
const live = (n: Note) => !n.trashed && (n.kind as string) !== 'folder';
const needsTranscript = (a: Attachment) => !a.transcript;
const waitingForSpeech = (n: Note) => n.attachments.some((a) => !a.transcript && jobs[tKey(a.blobId)] !== 'error' && settings.auto);
export const analysisStale = (n: Note) => { const t = itemText(n); return t.length >= 3 && n.ai?.hash !== textHash(t); };

// ---- transcription ---------------------------------------------------------------------
async function pool<T, R>(items: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) { const j = i++; out[j] = await fn(items[j]); }
  }));
  return out;
}

async function transcribe(noteId: string, a: Attachment) {
  const keys = getState().keys!;
  const bytes = await mediaBytes(a);
  let text = '', lang: string | undefined, model = '';
  const segments: { s: number; e: number; t: string }[] = [];
  if (a.kind === 'audio' && a.duration <= DIRECT_MAX_SEC) {
    const r = await api.transcribe(keys, bytes, a.duration, settings.spoken);
    ({ text, lang, model } = r); segments.push(...r.segments);
  } else {
    const pcm = await decodeMono16k(bytes);
    const parts = split(pcm);
    const res = await pool(parts, 6, (p) => api.transcribe(keys, p.wav, p.sec, settings.spoken));
    res.forEach((r, i) => {
      const off = parts[i].offset;
      segments.push(...r.segments.map((s) => ({ s: Math.round((s.s + off) * 10) / 10, e: Math.round((s.e + off) * 10) / 10, t: s.t })));
      lang = lang ?? r.lang; model = r.model;
    });
    text = res.map((r) => r.text).filter(Boolean).join(' ');
  }
  patchNote(noteId, (n) => {
    const i = n.attachments.findIndex((x) => x.blobId === a.blobId);
    if (i < 0) return null;
    const attachments = n.attachments.slice();
    attachments[i] = { ...attachments[i], transcript: { text: text.trim(), lang, segments, model, at: Date.now() } };
    return { ...n, attachments };
  });
}

async function analyze(noteId: string) {
  const n = getNote(noteId);
  if (!n) return;
  const text = itemText(n);
  if (text.length < 3) return;
  const r = await api.analyze(getState().keys!, text);
  patchNote(noteId, (cur) => ({
    ...cur,
    ai: { hash: textHash(text), lang: r.lang, en: r.english ?? undefined, mood: r.mood ?? undefined, model: r.model, at: Date.now() },
  }));
}

// ---- runner ------------------------------------------------------------------------------
const running = new Set<string>();
const LIMIT = { t: 1, a: 2 } as const;

async function run(key: string, work: () => Promise<void>, manual = false) {
  if (running.has(key)) return;
  running.add(key);
  setJob(key, 'running');
  try {
    await work();
    failures.delete(key);
    setJob(key, null);
  } catch (e) {
    console.warn('AI job failed', key, e);
    if (e instanceof ApiError && e.status === 429) {
      pausedUntil = Date.now() + 15 * 60_000;
      toast(`AI paused: ${e.message}`);
    } else if (manual) toast(e instanceof ApiError ? `AI: ${e.message}` : 'AI is unreachable right now');
    const f = (failures.get(key) ?? 0) + 1;
    failures.set(key, f);
    setJob(key, f >= 2 || manual ? 'error' : null);
  } finally {
    running.delete(key);
    kick(800);
  }
}

/** Tap "Transcribe" (or Retry) on one recording. */
export function transcribeNow(noteId: string, blobId: string) {
  const a = getNote(noteId)?.attachments.find((x) => x.blobId === blobId);
  if (!a || !settings.enabled) return;
  failures.delete(tKey(blobId));
  void run(tKey(blobId), () => transcribe(noteId, a), true);
}
/** Tap "Translate" on one item. */
export function analyzeNow(noteId: string) {
  if (!settings.enabled) return;
  failures.delete(aKey(noteId));
  void run(aKey(noteId), () => analyze(noteId), true);
}

let scanTimer: ReturnType<typeof setTimeout> | undefined;
export function kick(delay = 1500) {
  clearTimeout(scanTimer);
  scanTimer = setTimeout(scan, delay);
}

function scan() {
  const st = getState();
  if (!settings.enabled || !st.keys || !navigator.onLine || Date.now() < pausedUntil || document.visibilityState === 'hidden') return;
  const busy = (p: 't' | 'a') => [...running].filter((k) => k.startsWith(p + ':')).length;
  const now = Date.now();
  // newest first, so what you just recorded is done before old backfill
  const items = st.notes.filter(live).sort((x, y) => y.createdAt - x.createdAt);
  if (settings.auto) {
    for (const n of items) {
      for (const a of n.attachments) {
        if (busy('t') >= LIMIT.t) break;
        const key = tKey(a.blobId);
        if (!needsTranscript(a) || running.has(key) || jobs[key] === 'error' || (failures.get(key) ?? 0) >= 2) continue;
        void run(key, () => transcribe(n.id, a));
      }
    }
  }
  for (const n of items) {
    if (busy('a') >= LIMIT.a) break;
    const key = aKey(n.id);
    if (n.kind !== 'journal' || !analysisStale(n) || running.has(key) || jobs[key] === 'error' || (failures.get(key) ?? 0) >= 2) continue;
    if (now - n.updatedAt < 4000 || waitingForSpeech(n)) { kick(4000); continue; } // let typing settle, speech land first
    void run(key, () => analyze(n.id));
  }
  void import('./vec').then((v) => v.refreshIndex());
}

if (typeof window !== 'undefined') {
  onStoreChange(() => { if (settings.enabled) kick(); });
  window.addEventListener('online', () => kick(500));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') kick(500); });
}


export const LANG_NAME: Record<string, string> = { hi: 'Hindi', ta: 'Tamil', bn: 'Bengali', en: 'English', ur: 'Urdu', te: 'Telugu', ml: 'Malayalam', kn: 'Kannada', mr: 'Marathi', gu: 'Gujarati', pa: 'Punjabi', es: 'Spanish', fr: 'French', de: 'German' };
export const langName = (code?: string) => (code && LANG_NAME[code]) || (code ? code.toUpperCase() : 'another language');

/** The item a recording belongs to. */
export const ownerOf = (blobId: string) => getState().notes.find((n) => n.attachments.some((a) => a.blobId === blobId));
