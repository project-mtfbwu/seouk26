import { describe, expect, it } from 'vitest';
import { deriveKeys, newPhrase, isValidPhrase } from '../src/crypto/keys';
import { seal, open } from '../src/crypto/seal';
import { encryptMedia, decryptMedia } from '../src/crypto/media';
import { canonical, verifyRequest } from '../worker/auth';
import * as ed from '@noble/ed25519';
import { bytesToHex } from '@noble/hashes/utils.js';
import { hashBody } from '../worker/auth';

// BIP-39 reference vector (trezor/python-mnemonic vectors.json, entry 1)
const VECTOR = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

describe('keys', () => {
  it('derives the same keys from the same phrase, regardless of spacing/case', async () => {
    const a = await deriveKeys(VECTOR);
    const b = await deriveKeys('  ABANDON ' + VECTOR.split(' ').slice(1).join('   ') + ' ');
    expect(a.pubkeyHex).toBe(b.pubkeyHex);
    expect(a.notesKey).toEqual(b.notesKey);
    expect(a.notesKey).not.toEqual(a.mediaKey);
  });
  it('rejects a phrase with a bad checksum', async () => {
    expect(isValidPhrase(VECTOR.replace(/about$/, 'abandon'))).toBe(false);
    await expect(deriveKeys('not a phrase')).rejects.toThrow();
  });
  it('generates valid 12 and 24 word phrases', () => {
    expect(newPhrase().split(' ')).toHaveLength(12);
    expect(isValidPhrase(newPhrase(24))).toBe(true);
  });
});

describe('note sealing', () => {
  it('round-trips and binds the note id', async () => {
    const k = await deriveKeys(VECTOR);
    const s = seal(k.notesKey, 'note-aaaa', { title: 'hi', body: 'secret' });
    expect(open(k.notesKey, 'note-aaaa', s.ciphertext, s.nonce)).toEqual({ title: 'hi', body: 'secret' });
    expect(() => open(k.notesKey, 'note-bbbb', s.ciphertext, s.nonce)).toThrow();
  });
});

describe('media', () => {
  const key = new Uint8Array(32).fill(7);
  const data = new Uint8Array(2500).map((_, i) => i % 251);
  it('round-trips across several chunks', () => {
    const enc = encryptMedia(key, 'blob1234', data, 1000);
    expect(decryptMedia(key, 'blob1234', enc)).toEqual(data);
  });
  it('detects truncation and chunk reordering', () => {
    const enc = encryptMedia(key, 'blob1234', data, 1000);
    const truncated = enc.subarray(0, 8 + 2 * (1000 + 40)); // drop final chunk
    expect(() => decryptMedia(key, 'blob1234', truncated)).toThrow();
    const swapped = new Uint8Array(enc);
    swapped.set(enc.subarray(8 + 1040, 8 + 2080), 8);
    swapped.set(enc.subarray(8, 8 + 1040), 8 + 1040);
    expect(() => decryptMedia(key, 'blob1234', swapped)).toThrow();
    expect(() => decryptMedia(key, 'other-id', enc)).toThrow();
  });
});

describe('request signing', () => {
  it('accepts a valid signature and rejects tampering or staleness', async () => {
    const k = await deriveKeys(VECTOR);
    const body = new TextEncoder().encode('{"notes":[]}');
    const ts = String(Date.now());
    const sig = bytesToHex(await ed.signAsync(canonical('POST', '/api/notes', ts, hashBody(body)), k.signKey));
    const mk = (b: Uint8Array, t = ts) => new Request('https://x/api/notes', {
      method: 'POST', headers: { 'x-sk-pub': k.pubkeyHex, 'x-sk-ts': t, 'x-sk-sig': sig },
    });
    expect((await verifyRequest(mk(body), body)).ok).toBe(true);
    const evil = new TextEncoder().encode('{"notes":[1]}');
    expect((await verifyRequest(mk(evil), evil)).ok).toBe(false);
    expect((await verifyRequest(mk(body), body, Date.now() + 10 * 60_000)).ok).toBe(false);
  });
});
