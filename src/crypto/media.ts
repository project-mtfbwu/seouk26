/**
 * Chunked media encryption for voice notes and video journals.
 *
 * Format:  "HNM1" | u32 chunkSize | chunk 0 | chunk 1 | … | chunk n
 *          chunk = nonce(24) | XChaCha20-Poly1305(plaintext ≤ chunkSize) (+16 tag)
 *          AAD   = "media:<blobId>:<index>:<isLast 0|1>"
 *
 * The index and last-flag in the AAD stop chunks being reordered, dropped or
 * truncated without detection. Chunking keeps peak memory bounded for video.
 */
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';

const MAGIC = utf8ToBytes('HNM1');
export const CHUNK = 1 << 20; // 1 MiB
const OVERHEAD = 24 + 16;

const aad = (id: string, i: number, last: boolean) => utf8ToBytes(`media:${id}:${i}:${last ? 1 : 0}`);

export function encryptMedia(key: Uint8Array, blobId: string, data: Uint8Array, chunk = CHUNK): Uint8Array {
  const n = Math.max(1, Math.ceil(data.length / chunk));
  const out = new Uint8Array(8 + data.length + n * OVERHEAD);
  out.set(MAGIC, 0);
  new DataView(out.buffer).setUint32(4, chunk);
  let w = 8;
  for (let i = 0; i < n; i++) {
    const nonce = randomBytes(24);
    const ct = xchacha20poly1305(key, nonce, aad(blobId, i, i === n - 1)).encrypt(data.subarray(i * chunk, (i + 1) * chunk));
    out.set(nonce, w); out.set(ct, w + 24);
    w += 24 + ct.length;
  }
  return out;
}

export function decryptMedia(key: Uint8Array, blobId: string, enc: Uint8Array): Uint8Array {
  for (let i = 0; i < 4; i++) if (enc[i] !== MAGIC[i]) throw new Error('Not a Hushnote media blob');
  const chunk = new DataView(enc.buffer, enc.byteOffset).getUint32(4);
  const parts: Uint8Array[] = [];
  let r = 8, i = 0, total = 0;
  while (r < enc.length) {
    const len = Math.min(chunk + OVERHEAD, enc.length - r);
    const last = r + len >= enc.length;
    const pt = xchacha20poly1305(key, enc.subarray(r, r + 24), aad(blobId, i, last)).decrypt(enc.subarray(r + 24, r + len));
    parts.push(pt); total += pt.length; r += len; i++;
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
