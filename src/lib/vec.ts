/**
 * Local semantic index. Each item's text is embedded by Workers AI (BGE-M3,
 * multilingual) and the vector is kept ONLY in this device's IndexedDB, never
 * synced and never stored on the server: research shows text can largely be
 * rebuilt from embeddings (Morris et al., EMNLP 2023). Each device builds its own.
 */
import { api } from './api';
import { getState, localGet, localSet } from './store';
import { itemText, textHash, aiSettings } from './ai';
import type { Note } from './types';

const DIMS = 1024;
/** Cosine floor for "similar meaning" results (BGE-M3; calibrated in tests/ai.cjs). */
export const SEM_MIN = 0.45;
type Entry = { h: string; v: Int8Array };
let index: Map<string, Entry> | null = null;
let loading: Promise<Map<string, Entry>> | null = null;
let worker: Worker | null = null;
let workerStale = true;
let refreshing = false;

export function embedText(n: Note): string {
  return [itemText(n), n.ai?.en ?? '', n.tags.map((t) => '#' + t).join(' ')].filter(Boolean).join('\n').slice(0, 2000);
}

const fromB64 = (s: string) => new Int8Array(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer);

async function load() {
  if (index) return index;
  loading ??= localGet<Record<string, Entry>>('vec').then((o) => (index = new Map(Object.entries(o ?? {}))));
  return loading;
}
let saveTimer: ReturnType<typeof setTimeout> | undefined;
const persist = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => void localSet('vec', Object.fromEntries(index!)), 1000); };

/** Embed whatever is new or changed (newest first, 16 per request). */
export async function refreshIndex() {
  if (refreshing || !aiSettings().enabled || !getState().keys || !navigator.onLine) return;
  refreshing = true;
  try {
    const idx = await load();
    const notes = getState().notes.filter((n) => !n.trashed);
    const alive = new Set(notes.map((n) => n.id));
    for (const id of idx.keys()) if (!alive.has(id)) { idx.delete(id); workerStale = true; }
    const todo = notes
      .map((n) => ({ n, t: embedText(n) }))
      .filter(({ n, t }) => t.length >= 3 && idx.get(n.id)?.h !== textHash(t))
      .sort((a, b) => b.n.createdAt - a.n.createdAt);
    for (let i = 0; i < todo.length; i += 16) {
      const batch = todo.slice(i, i + 16);
      const r = await api.embed(getState().keys!, batch.map((b) => b.t));
      batch.forEach((b, j) => { if (r.vectors[j]) idx.set(b.n.id, { h: textHash(b.t), v: fromB64(r.vectors[j]) }); });
      workerStale = true;
      persist();
    }
  } catch (e) { console.warn('vector index', e); }
  finally { refreshing = false; }
}

let qid = 0;
const waiting = new Map<number, (top: { id: string; score: number }[]) => void>();
function ensureWorker(idx: Map<string, Entry>) {
  if (!worker) {
    worker = new Worker(new URL('./vecworker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { waiting.get(e.data.id)?.(e.data.top); waiting.delete(e.data.id); };
  }
  if (workerStale) {
    const ids = [...idx.keys()];
    const data = new Int8Array(ids.length * DIMS);
    ids.forEach((id, i) => data.set(idx.get(id)!.v, i * DIMS));
    worker.postMessage({ type: 'set', ids, data, dims: DIMS }, [data.buffer]);
    workerStale = false;
  }
  return worker;
}

/** Cosine similarity of every item to `text`; best first. Needs AI on and a network for the query vector. */
export async function semantic(text: string, k = 20): Promise<{ id: string; score: number }[]> {
  if (!aiSettings().enabled || !getState().keys) return [];
  const idx = await load();
  if (!idx.size) return [];
  const { vectors } = await api.embed(getState().keys!, [text.slice(0, 1000)]);
  if (!vectors[0]) return [];
  const w = ensureWorker(idx);
  const id = ++qid;
  return new Promise((res) => { waiting.set(id, res); w.postMessage({ type: 'query', id, q: fromB64(vectors[0]), k }); });
}

export const indexSize = async () => (await load()).size;
/** Forget this vault's vectors (vault switch / erase). */
export function resetIndex() { index = null; loading = null; workerStale = true; }

if (typeof window !== 'undefined') window.addEventListener('sk:vault', resetIndex);
