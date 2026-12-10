import * as ed from '@noble/ed25519';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import type { Keys } from '../crypto/keys';
import type { Row } from './types';

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Signs METHOD \n PATH?QUERY \n TS \n SHA256(BODY) with the phrase-derived Ed25519 key (see worker/auth.ts). */
async function signed(keys: Keys, method: string, path: string, body?: Uint8Array | Blob) {
  const ts = String(Date.now());
  const bodyHash = body instanceof Blob ? 'UNSIGNED-PAYLOAD' : bytesToHex(sha256(body ?? new Uint8Array()));
  const msg = utf8ToBytes(`${method}\n${path}\n${ts}\n${bodyHash}`);
  const sig = bytesToHex(await ed.signAsync(msg, keys.signKey));
  const res = await fetch(path, {
    method,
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
  async pull(keys: Keys, since: number) {
    const res = await signed(keys, 'GET', `/api/notes?since=${since}`);
    return res.json() as Promise<{ notes: Row[]; now: number }>;
  },
  async push(keys: Keys, rows: Row[]) {
    const body = utf8ToBytes(JSON.stringify({ notes: rows.map(({ server_seq: _s, ...r }) => r) }));
    return (await signed(keys, 'POST', '/api/notes', body)).json() as Promise<{ server_seq: number }>;
  },
  async putBlob(keys: Keys, id: string, data: Uint8Array) {
    await signed(keys, 'PUT', `/api/blobs/${id}`, new Blob([data as BlobPart]));
  },
  async getBlob(keys: Keys, id: string) {
    return new Uint8Array(await (await signed(keys, 'GET', `/api/blobs/${id}`)).arrayBuffer());
  },
  async deleteBlob(keys: Keys, id: string) { await signed(keys, 'DELETE', `/api/blobs/${id}`); },
  async usage(keys: Keys) {
    return (await signed(keys, 'GET', '/api/usage')).json() as Promise<{ used: number; count: number; quota: number }>;
  },
  async deleteAccount(keys: Keys) { await signed(keys, 'DELETE', '/api/account'); },
};
