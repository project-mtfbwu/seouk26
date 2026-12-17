/**
 * Passkey lock: the recovery phrase wrapped by a key that only the person's passkey can make.
 *
 * WebAuthn's PRF extension (built on CTAP2 hmac-secret) gives a 32-byte secret that depends on
 * the passkey and a salt we choose; it never leaves the device except as that output, and the
 * server never sees it. We stretch it with HKDF-SHA256 and use it with XChaCha20-Poly1305 to
 * wrap the phrase. The passkey is NOT used to sign in (Cloudflare Access does that), only as a
 * key, so no server-side WebAuthn verification is involved.
 */
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';

export interface PasskeyEntry { id: string; salt: string; nonce: string; ct: string }
export interface Lock { pub: string; keys: PasskeyEntry[] }

export const toB64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

const wrapKey = (prf: Uint8Array, id: string) => hkdf(sha256, prf, utf8ToBytes('seouk26/passkey-wrap/v1'), utf8ToBytes(id), 32);
const ad = (email: string, id: string) => utf8ToBytes(`seouk26|${email}|${id}`);

export function wrap(phrase: string, prf: Uint8Array, id: string, salt: Uint8Array, email: string): PasskeyEntry {
  const nonce = randomBytes(24);
  const ct = xchacha20poly1305(wrapKey(prf, id), nonce, ad(email, id)).encrypt(utf8ToBytes(phrase));
  return { id, salt: toB64u(salt), nonce: toB64u(nonce), ct: toB64u(ct) };
}
export function unwrap(e: PasskeyEntry, prf: Uint8Array, email: string): string {
  return new TextDecoder().decode(xchacha20poly1305(wrapKey(prf, e.id), fromB64u(e.nonce), ad(email, e.id)).decrypt(fromB64u(e.ct)));
}

type PrfResults = { enabled?: boolean; results?: { first?: ArrayBuffer } };
const prfOf = (c: PublicKeyCredential) => (c.getClientExtensionResults() as { prf?: PrfResults }).prf;

/** false when this browser says outright it can't do PRF; true when it can or doesn't say. */
export async function passkeysAvailable(): Promise<boolean> {
  if (!window.isSecureContext || !window.PublicKeyCredential || !navigator.credentials?.create) return false;
  const pk = PublicKeyCredential as unknown as { getClientCapabilities?: () => Promise<Record<string, boolean>> };
  const caps = await pk.getClientCapabilities?.().catch(() => undefined);
  if (caps && 'extension:prf' in caps) return !!caps['extension:prf'];
  return true;
}

export class NoPrf extends Error {
  constructor() { super("This passkey can't lock a journal. Use a passkey saved in iCloud Keychain, Google Password Manager or a recent security key."); }
}

/** Step 1: make a new passkey. Returns its id, and the PRF output when the browser gives it at creation. */
export async function createPasskey(email: string): Promise<{ id: string; salt: Uint8Array; prf?: Uint8Array }> {
  const salt = randomBytes(32);
  const cred = (await navigator.credentials.create({
    publicKey: {
      rp: { name: 'seouk26', id: location.hostname },
      user: { id: randomBytes(16), name: email, displayName: `seouk26 · ${email}` },
      challenge: randomBytes(32),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      timeout: 120_000,
      extensions: { prf: { eval: { first: salt } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error('No passkey was made.');
  const p = prfOf(cred);
  if (p?.enabled === false) throw new NoPrf();
  const first = p?.results?.first;
  return { id: toB64u(new Uint8Array(cred.rawId)), salt, prf: first ? new Uint8Array(first) : undefined };
}

/** Ask one of these passkeys for its PRF output (the person picks it; Face ID / Touch ID). */
export async function usePasskey(entries: { id: string; salt: string | Uint8Array }[]): Promise<{ id: string; prf: Uint8Array }> {
  const salts = Object.fromEntries(entries.map((e) => [e.id, { first: typeof e.salt === 'string' ? fromB64u(e.salt) : e.salt }]));
  const cred = (await navigator.credentials.get({
    publicKey: {
      challenge: randomBytes(32),
      rpId: location.hostname,
      allowCredentials: entries.map((e) => ({ type: 'public-key' as const, id: fromB64u(e.id) })),
      userVerification: 'required',
      timeout: 120_000,
      extensions: { prf: { evalByCredential: salts } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error('No passkey was used.');
  const first = prfOf(cred)?.results?.first;
  if (!first) throw new NoPrf();
  return { id: toB64u(new Uint8Array(cred.rawId)), prf: new Uint8Array(first) };
}
