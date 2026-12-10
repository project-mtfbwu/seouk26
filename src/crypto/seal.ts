/** Note payload encryption: XChaCha20-Poly1305, random 24-byte nonce, note id as AAD. */
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';

export const b64 = {
  enc(bytes: Uint8Array) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  },
  dec(str: string) {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  },
};

/** Binding the id as associated data stops the server swapping one note's ciphertext into another's row. */
export function seal(key: Uint8Array, id: string, value: unknown) {
  const nonce = randomBytes(24);
  const ct = xchacha20poly1305(key, nonce, utf8ToBytes(`note:${id}`)).encrypt(utf8ToBytes(JSON.stringify(value)));
  return { ciphertext: b64.enc(ct), nonce: b64.enc(nonce) };
}

export function open<T>(key: Uint8Array, id: string, ciphertext: string, nonce: string): T {
  const pt = xchacha20poly1305(key, b64.dec(nonce), utf8ToBytes(`note:${id}`)).decrypt(b64.dec(ciphertext));
  return JSON.parse(new TextDecoder().decode(pt)) as T;
}
