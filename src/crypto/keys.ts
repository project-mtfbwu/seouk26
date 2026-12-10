/**
 * Identity and key derivation.
 *
 *   phrase (BIP-39, 12 or 24 words)
 *     └─ seed = PBKDF2-HMAC-SHA512(phrase, "mnemonic", 2048)        [BIP-39]
 *          └─ HKDF-SHA256(seed, salt = "hushnote/v1", info = …)      [RFC 5869]
 *               ├─ "sign"  → Ed25519 private key; public key = account id   [RFC 8032]
 *               ├─ "notes" → XChaCha20-Poly1305 key for note payloads
 *               └─ "media" → XChaCha20-Poly1305 key for voice/video chunks
 *
 * The phrase, seed and keys never leave the device.
 */
import { generateMnemonic, mnemonicToSeed, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import * as ed from '@noble/ed25519';

const SALT = utf8ToBytes('hushnote/v1');

export interface Keys {
  pubkeyHex: string;
  signKey: Uint8Array;
  notesKey: Uint8Array;
  mediaKey: Uint8Array;
}

export const normalizePhrase = (p: string) => p.trim().toLowerCase().split(/\s+/).join(' ');
export const newPhrase = (words: 12 | 24 = 12) => generateMnemonic(wordlist, words === 24 ? 256 : 128);
export const isValidPhrase = (p: string) => validateMnemonic(normalizePhrase(p), wordlist);

const branch = (seed: Uint8Array, info: string) => hkdf(sha256, seed, SALT, utf8ToBytes(info), 32);

export async function deriveKeys(phrase: string): Promise<Keys> {
  const norm = normalizePhrase(phrase);
  if (!validateMnemonic(norm, wordlist)) throw new Error('That is not a valid recovery phrase.');
  const seed = await mnemonicToSeed(norm);
  const signKey = branch(seed, 'sign');
  const pub = await ed.getPublicKeyAsync(signKey);
  const keys = { pubkeyHex: bytesToHex(pub), signKey, notesKey: branch(seed, 'notes'), mediaKey: branch(seed, 'media') };
  seed.fill(0);
  return keys;
}
