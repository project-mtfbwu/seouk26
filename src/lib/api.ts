import * as ed from '@noble/ed25519';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import type { Keys } from '../crypto/keys';
import type { Row } from './types';

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Signs METHOD \n PATH?QUERY \n TS \n SHA256(BODY) with the phrase-derived Ed25519 key (see worker/auth.ts). */
async function signed(keys: Keys, method: string, path: string, body?: Uint8Array | Blob, signal?: AbortSignal) {
  const ts = String(Date.now());
  const bodyHash = body instanceof Blob ? 'UNSIGNED-PAYLOAD' : bytesToHex(sha256(body ?? new Uint8Array()));
  const msg = utf8ToBytes(`${method}\n${path}\n${ts}\n${bodyHash}`);
  const sig = bytesToHex(await ed.signAsync(msg, keys.signKey));
  const res = await fetch(path, {
    method,
    signal,
    body: body as BodyInit | undefined,
    headers: { 'x-sk-pub': keys.pubkeyHex, 'x-sk-ts': ts, 'x-sk-sig': sig, ...(body && !(body instanceof Blob) ? { 'content-type': 'application/json' } : {}) },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText })) as { error?: string };
    throw new ApiError(res.status, err.error ?? `HTTP ${res.status}`);
  }
  return res;
}

export const api = {
  async pull(keys: Keys, since: number, afterId?:string) {
    const res = await signed(keys, 'GET', `/api/notes?since=${since}${afterId!==undefined?'&after_id='+encodeURIComponent(afterId):''}`);
    return res.json() as Promise<{ notes: Row[]; now: number; next_cursor?: {seq:number;id:string}; has_more?:boolean }>;
  },
  async push(keys: Keys, rows: Row[]) {
    const body = utf8ToBytes(JSON.stringify({ notes: rows.map(({ server_seq: _s, ...r }) => r) }));
    return (await signed(keys, 'POST', '/api/notes', body)).json() as Promise<{ server_seq: number; accepted?:string[] }>;
  },
  async putBlob(keys: Keys, id: string, data: Uint8Array) {
    await signed(keys, 'PUT', `/api/blobs/${id}`, new Blob([data as BlobPart]));
  },
  async getBlob(keys: Keys, id: string) {
    return new Uint8Array(await (await signed(keys, 'GET', `/api/blobs/${id}`)).arrayBuffer());
  },
  async deleteBlob(keys: Keys, id: string) { await signed(keys, 'DELETE', `/api/blobs/${id}`); },
  async createShare(keys: Keys, body: unknown) {
    await signed(keys, 'POST', '/api/shares', utf8ToBytes(JSON.stringify(body)));
  },
  async putSharePart(keys: Keys, id: string, part: string, data: Uint8Array) {
    await signed(keys, 'PUT', `/api/shares/${id}/${part}`, new Blob([data as BlobPart]));
  },
  async deleteShare(keys: Keys, id: string) { await signed(keys, 'DELETE', `/api/shares/${id}`); },
  async usage(keys: Keys) {
    return (await signed(keys, 'GET', '/api/usage')).json() as Promise<{ used: number; count: number; quota: number }>;
  },
  async deleteAccount(keys: Keys) { await signed(keys, 'DELETE', '/api/account'); },

  // ---- Workers AI (only called when the user has switched AI on) ----
  async transcribe(keys: Keys, audio: Uint8Array, sec: number, spoken: string) {
    const res = await signed(keys, 'POST', `/api/ai/transcribe?sec=${Math.ceil(sec)}&spoken=${encodeURIComponent(spoken)}`, audio);
    return res.json() as Promise<{ text: string; lang?: string; segments: { s: number; e: number; t: string }[]; model: string }>;
  },
  async dictate(keys: Keys, audio: Uint8Array, sec: number, spoken: string, mode: 'text' | 'tasks') {
    const res = await signed(keys, 'POST', `/api/ai/dictate?sec=${Math.ceil(sec)}&spoken=${encodeURIComponent(spoken)}&mode=${mode}`, audio);
    return res.json() as Promise<{ text?: string; tasks?: string[]; raw: string }>;
  },
  async analyze(keys: Keys, text: string) {
    const res = await signed(keys, 'POST', '/api/ai/analyze', utf8ToBytes(JSON.stringify({ text })));
    return res.json() as Promise<{ lang?: string; english: string | null; mood: number | null; model: string }>;
  },
  // ---- HabitStack reminders (Web Push) ----
  async pushKey(keys: Keys) { return (await signed(keys, 'GET', '/api/push/key')).json() as Promise<{ key: string | null }>; },
  async pushSub(keys: Keys, sub: { endpoint: string; p256dh: string; auth: string }) {
    return (await signed(keys, 'POST', '/api/push/sub', utf8ToBytes(JSON.stringify(sub)))).json() as Promise<{ ok: boolean; devices: number }>;
  },
  async pushUnsub(keys: Keys, endpoint: string) { await signed(keys, 'POST', '/api/push/unsub', utf8ToBytes(JSON.stringify({ endpoint }))); },
  async pushTimes(keys: Keys, tz: string, items: object[]) {
    return (await signed(keys, 'PUT', '/api/push/times', utf8ToBytes(JSON.stringify({ tz, items })))).json() as Promise<{ ok: boolean; count: number }>;
  },
  async pushStatus(keys: Keys, endpoint: string) { return (await signed(keys, 'POST', '/api/push/status', utf8ToBytes(JSON.stringify({ endpoint })))).json() as Promise<{ registered: boolean }>; },
  async pushTest(keys: Keys, endpoint: string) { return (await signed(keys, 'POST', '/api/push/test', utf8ToBytes(JSON.stringify({ endpoint })))).json() as Promise<{ sent: number; failed: number }>; },
  async steps(keys: Keys, title: string, minutes: number, context: string) {
    const res = await signed(keys, 'POST', '/api/ai/steps', utf8ToBytes(JSON.stringify({ title, minutes, context })));
    return res.json() as Promise<{ steps: { title: string; min: number; type: 'check' | 'timer' | 'record' }[]; model: string }>;
  },
  async embed(keys: Keys, texts: string[]) {
    const res = await signed(keys, 'POST', '/api/ai/embed', utf8ToBytes(JSON.stringify({ texts })));
    return res.json() as Promise<{ vectors: string[]; dims: number; model: string }>;
  },
  /** Streams the answer; calls onText with each new piece. */
  async overview(keys: Keys, payload: object) { return (await signed(keys, 'POST', '/api/ai/overview', utf8ToBytes(JSON.stringify(payload)))).json() as Promise<{ text?: string; error?: string }>; },
  async chat(keys: Keys, payload: object, onText: (piece: string) => void, signal?: AbortSignal) {
    const res = await signed(keys, 'POST', '/api/ai/chat', utf8ToBytes(JSON.stringify(payload)), signal);
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        const l = line.trim();
        if (!l.startsWith('data:') || l.endsWith('[DONE]')) continue;
        try {
          const j = JSON.parse(l.slice(5));
          const piece = typeof j.response === 'string' ? j.response : j.choices?.[0]?.delta?.content;
          if (typeof piece === 'string' && piece) onText(piece);
        } catch { /* keep-alive or partial line */ }
      }
    }
  },
};
