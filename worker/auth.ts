import * as ed from '@noble/ed25519';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';

/** Requests older or newer than this are rejected, which bounds replay. */
export const MAX_SKEW_MS = 5 * 60 * 1000;

/**
 * The exact bytes a client signs. Must match src/lib/api.ts.
 *   METHOD \n PATH?QUERY \n TIMESTAMP \n SHA256(BODY) hex   (or UNSIGNED-PAYLOAD for media)
 * Media bodies are not hashed: they are AEAD ciphertext, so any tampering
 * fails authentication when the owner decrypts it.
 */
export function canonical(method: string, pathAndQuery: string, ts: string, bodyHash: string) {
  return utf8ToBytes(`${method.toUpperCase()}\n${pathAndQuery}\n${ts}\n${bodyHash}`);
}

export const hashBody = (body: Uint8Array) => bytesToHex(sha256(body));

export type AuthResult = { ok: true; pubkey: string } | { ok: false; reason: string };

export async function verifyRequest(
  req: Request,
  body: Uint8Array | 'UNSIGNED-PAYLOAD',
  now = Date.now(),
): Promise<AuthResult> {
  const pubkey = req.headers.get('x-hn-pub') ?? '';
  const ts = req.headers.get('x-hn-ts') ?? '';
  const sig = req.headers.get('x-hn-sig') ?? '';
  if (!/^[0-9a-f]{64}$/.test(pubkey)) return { ok: false, reason: 'bad public key' };
  if (!/^[0-9a-f]{128}$/.test(sig)) return { ok: false, reason: 'bad signature' };
  const t = Number(ts);
  if (!Number.isFinite(t) || Math.abs(now - t) > MAX_SKEW_MS) return { ok: false, reason: 'stale request' };

  const url = new URL(req.url);
  const bodyHash = body === 'UNSIGNED-PAYLOAD' ? body : hashBody(body);
  const msg = canonical(req.method, url.pathname + url.search, ts, bodyHash);
  try {
    const valid = await ed.verifyAsync(hexToBytes(sig), msg, hexToBytes(pubkey));
    return valid ? { ok: true, pubkey } : { ok: false, reason: 'signature mismatch' };
  } catch {
    return { ok: false, reason: 'signature mismatch' };
  }
}
