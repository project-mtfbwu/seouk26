/**
 * Sign-in (Cloudflare Access, the same login as the owner's other apps). When signed in, the
 * server keeps this person's journal key, so every signed-in device opens the same journal and
 * no recovery phrase has to be saved or typed. Without Access (local dev) nothing changes.
 */
import { useSyncExternalStore } from 'react';
import { deriveKeys, isValidPhrase, newPhrase, normalizePhrase } from '../crypto/keys';
import { createPasskey, type Lock, usePasskey, unwrap, wrap } from '../crypto/passkey';
import { getState, lock, storedPhrase, unlock } from './store';

/** phrase: the server's readable copy (custodial). lock: set once locked with a passkey; then phrase is null. */
export interface Account { signedIn: boolean; email?: string; phrase?: string | null; lock?: Lock | null; /** sign-in exists but this visitor isn't signed in: show the front page */ gated?: boolean }
let acct: Account | null = null;
let conflict: { account: string; device: string } | null = null;
let gate = false; // a passkey-locked account that this device hasn't opened yet
const ls = new Set<() => void>();
const emit = () => ls.forEach((l) => l());
export const useAccount = () => useSyncExternalStore((l) => { ls.add(l); return () => ls.delete(l); }, () => acct);
export const useAccountConflict = () => useSyncExternalStore((l) => { ls.add(l); return () => ls.delete(l); }, () => conflict);
export const usePasskeyGate = () => useSyncExternalStore((l) => { ls.add(l); return () => ls.delete(l); }, () => gate);

async function fetchAccount(): Promise<Account | null> {
  try {
    // Cloudflare Access answers a signed-out visitor with a redirect to its login page.
    const r = await fetch('/api/account', { headers: { 'x-seouk26': '1' }, cache: 'no-store', credentials: 'same-origin', redirect: 'manual' });
    if (r.type === 'opaqueredirect' || (r.status >= 300 && r.status < 400)) return { signedIn: false, gated: true };
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return null;
    return (await r.json()) as Account;
  } catch {
    return null; // offline: open what this device has
  }
}
async function savePhrase(phrase: string, replace = false) {
  const r = await fetch('/api/account', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-seouk26': '1' }, body: JSON.stringify({ phrase, replace }) });
  if (!r.ok && r.status !== 409) throw new Error(`Could not save your journal to your account (${r.status})`);
}

/** Runs after resume(): opens or links the account's journal. Returns once the app may render. */
export async function syncAccount() {
  const a = await fetchAccount();
  acct = a; emit();
  if (!a?.signedIn) return;
  if (a.lock) {
    // Locked: the server can't give us the phrase. A device that already has this journal
    // opens it; any other needs the passkey (or the recovery phrase).
    if (getState().keys?.pubkeyHex !== a.lock.pub) { gate = true; emit(); }
    return;
  }
  const local = getState().keys ? (await storedPhrase()).trim() : '';
  if (a.phrase) {
    if (!local) await unlock(a.phrase, true);
    else if (local !== a.phrase) { conflict = { account: a.phrase, device: local }; emit(); }
  } else {
    const phrase = local || newPhrase(12);
    if (!local) await unlock(phrase, true);
    await savePhrase(phrase);
    acct = { ...a, phrase }; emit();
  }
}

/** This device had a different journal from the account's: keep one. */
export async function resolveConflict(keep: 'account' | 'device') {
  if (!conflict) return;
  const c = conflict;
  if (keep === 'account') { lock(); await unlock(c.account, true); }
  else { await savePhrase(c.device, true); acct = acct && { ...acct, phrase: c.device }; }
  conflict = null; emit();
}

/** Forget the journal on this device and end the sign-in (for all Access apps). */
export function logOut() {
  lock();
  location.href = '/cdn-cgi/access/logout';
}

async function putLock(l: Lock) {
  const r = await fetch('/api/account', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-seouk26': '1' }, body: JSON.stringify({ lock: l }) });
  if (!r.ok) throw new Error(`Could not lock your journal (${r.status})`);
}

/** Pending second step when the browser made the passkey but didn't return its key yet (Safari). */
let pending: { id: string; salt: Uint8Array } | null = null;

/**
 * Lock this journal with a new passkey: wrap the phrase with the passkey's key, store only that,
 * and make the server drop its readable copy. Returns 'confirm' when one more tap is needed.
 */
export async function lockWithPasskey(): Promise<'done' | 'confirm'> {
  const email = acct?.email; const keys = getState().keys;
  if (!email || !keys) throw new Error('Sign in first.');
  let prf: Uint8Array | undefined; let id: string; let salt: Uint8Array;
  if (pending) { ({ id, salt } = pending); prf = (await usePasskey([{ id, salt }])).prf; }
  else {
    const made = await createPasskey(email);
    ({ id, salt, prf } = made);
    if (!prf) { pending = { id, salt }; return 'confirm'; }
  }
  pending = null;
  const phrase = normalizePhrase(await storedPhrase());
  if ((await deriveKeys(phrase)).pubkeyHex !== keys.pubkeyHex) throw new Error('This device lost track of its phrase. Open the journal again first.');
  const entry = wrap(phrase, prf!, id, salt, email);
  if (unwrap(entry, prf!, email) !== phrase) throw new Error('Self-check failed; nothing was changed.');
  const l: Lock = { pub: keys.pubkeyHex, keys: [...(acct?.lock?.keys ?? []).filter((k) => k.id !== id), entry] };
  await putLock(l);
  acct = { ...acct!, phrase: null, lock: l }; emit();
  return 'done';
}
export const lockPending = () => !!pending;

/** Open a passkey-locked journal on this device. */
export async function openWithPasskey() {
  const l = acct?.lock; const email = acct?.email;
  if (!l || !email) throw new Error('Nothing to open.');
  const { id, prf } = await usePasskey(l.keys);
  const e = l.keys.find((k) => k.id === id);
  if (!e) throw new Error("That passkey isn't one of this journal's.");
  let phrase: string;
  try { phrase = unwrap(e, prf, email); } catch { throw new Error("That passkey couldn't open this journal."); }
  if (getState().keys) lock();
  await unlock(phrase, true);
  gate = false; emit();
}

/** Open a passkey-locked journal with its recovery phrase instead (lost passkey, other browser). */
export async function openWithPhrase(input: string) {
  const l = acct?.lock;
  const phrase = normalizePhrase(input);
  if (!l || !isValidPhrase(phrase)) throw new Error("Those aren't valid recovery words.");
  if ((await deriveKeys(phrase)).pubkeyHex !== l.pub) throw new Error('That phrase opens a different journal.');
  if (getState().keys) lock();
  await unlock(phrase, true);
  gate = false; emit();
}

/** The owner's pending access requests; null for anyone else. */
export interface AccessRequest { id: string; email: string; name: string; note: string; created_at: number }
export async function loadRequests(): Promise<{ requests: AccessRequest[]; canApprove: boolean } | null> {
  try {
    const r = await fetch('/api/requests', { headers: { 'x-seouk26': '1' }, cache: 'no-store', redirect: 'manual' });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
export async function decideRequest(id: string, action: 'approve' | 'dismiss') {
  const r = await fetch(`/api/requests/${encodeURIComponent(id)}/${action}`, { method: 'POST', headers: { 'x-seouk26': '1' } });
  const j = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new Error(j.error ?? `Failed (${r.status})`);
}
export async function requestAccess(f: { email: string; name: string; note: string; website: string }) {
  const r = await fetch('/api/request', { method: 'POST', headers: { 'content-type': 'application/json', 'x-seouk26': '1' }, body: JSON.stringify(f) });
  const j = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new Error(j.error ?? 'Something went wrong. Try again.');
}
