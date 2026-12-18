/**
 * Sign-in (Cloudflare Access, the same login as the owner's other apps). When signed in, the
 * server keeps this person's journal key, so every signed-in device opens the same journal and
 * no recovery phrase has to be saved or typed. Without Access (local dev) nothing changes.
 */
import { useSyncExternalStore } from 'react';
import { deriveKeys, isValidPhrase, newPhrase, normalizePhrase } from '../crypto/keys';
import { getState, lock, storedPhrase, unlock } from './store';

/** An old passkey lock (retired): the journal's public key. Unlocked again with the recovery phrase. */
export interface Lock { pub: string }
/** phrase: the server's copy of the journal key. lock: only on journals locked with the retired passkey feature. */
export interface Account { signedIn: boolean; email?: string; /** the owner: sees the Admin tab */ owner?: boolean; /** signed in but not let in yet */ waiting?: boolean; phrase?: string | null; lock?: Lock | null; /** sign-in exists but this visitor isn't signed in: show the front page */ gated?: boolean }
let acct: Account | null = null;
let conflict: { account: string; device: string } | null = null;
let gate = false; // an old passkey-locked account that this device can't open by itself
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
async function unlockAccount(phrase: string) {
  const r = await fetch('/api/account', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-seouk26': '1' }, body: JSON.stringify({ phrase, unlock: true }) });
  if (!r.ok) throw new Error(`Could not update your account (${r.status})`);
}
async function savePhrase(phrase: string, replace = false) {
  const r = await fetch('/api/account', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-seouk26': '1' }, body: JSON.stringify({ phrase, replace }) });
  if (!r.ok && r.status !== 409) throw new Error(`Could not save your journal to your account (${r.status})`);
}

/** Runs after resume(): opens or links the account's journal. Returns once the app may render. */
export async function syncAccount() {
  const a = await fetchAccount();
  acct = a; emit();
  if (!a?.signedIn || a.waiting) return;
  if (a.lock) {
    // Locked: the server can't give us the phrase. A device that already has this journal
    // opens it and hands the key back; any other needs the recovery phrase once.
    if (getState().keys?.pubkeyHex !== a.lock.pub) { gate = true; emit(); return; }
    // This device has the journal: hand its key back so other devices open with just the e-mail code.
    const local = (await storedPhrase()).trim();
    try { await unlockAccount(local); acct = { ...a, phrase: local, lock: null }; emit(); } catch { /* try again next time */ }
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

/** Forget the journal on this device and end the sign-in on the server too. */
export async function logOut() {
  // Unsubscribe on sign-out: this device must not keep receiving the old journal's reminders.
  const keys = getState().keys;
  if (keys && 'serviceWorker' in navigator) {
    try {
      const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
      if (sub) { await sub.unsubscribe(); void import('./api').then(({api}) => api.pushUnsub(keys, sub.endpoint)).catch(() => undefined); }
    } catch { /* device labels are still cleared on vault lock */ }
  }
  lock();
  try { await fetch('/api/login/logout', { method: 'POST', headers: { 'x-seouk26': '1' }, credentials: 'same-origin' }); } catch { /* offline: the cookie is gone next time */ }
  location.href = '/';
}

/** Open an old passkey-locked journal with its recovery phrase; after that, the e-mail code is enough. */
export async function openWithPhrase(input: string) {
  const l = acct?.lock;
  const phrase = normalizePhrase(input);
  if (!l || !isValidPhrase(phrase)) throw new Error("Those aren't valid recovery words.");
  if ((await deriveKeys(phrase)).pubkeyHex !== l.pub) throw new Error('That phrase opens a different journal.');
  if (getState().keys) lock();
  await unlock(phrase, true);
  await unlockAccount(phrase);
  acct = { ...acct!, phrase, lock: null };
  gate = false; emit();
}

/** The owner's pending access requests; null for anyone else. */
export interface AccessRequest { id: string; email: string; name: string; note: string; created_at: number }
export interface Member { email: string; status: 'approved' | 'removed'; via: 'auto' | 'owner' | 'seed'; by_email: string | null; at: number }
export interface LogLine { email: string; action: string; by_email: string | null; at: number }
export interface RequestsState { mail?: {id:string;kind:string;email:string;recipient:string|null;status:string;attempts:number;updated_at:number;error_code:string|null;next_at:number}[]; totals?: { requested:number; pending:number; approved:number; signedIn:number; removed:number }; history?: (Omit<AccessRequest, "note"> & {status:string;decided_at:number|null})[]; requests: AccessRequest[]; members: Member[]; log: LogLine[]; auto: { used: number; limit: number }; canApprove: boolean }
export async function memberAction(email: string, action: 'remove' | 'restore') {
  const r = await fetch(`/api/requests/member/${encodeURIComponent(email)}/${action}`, { method: 'POST', headers: { 'x-seouk26': '1' } });
  const j = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new Error(j.error ?? `Failed (${r.status})`);
}
export async function addMember(email: string) {
  const r = await fetch('/api/requests/member/add', { method: 'POST', headers: { 'content-type': 'application/json', 'x-seouk26': '1' }, body: JSON.stringify({ email }) });
  const j = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new Error(j.error ?? `Failed (${r.status})`);
}
export async function loadRequests(): Promise<RequestsState | null> {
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
  const j = (await r.json().catch(() => ({}))) as { error?: string; open?: boolean };
  if (!r.ok) throw new Error(j.error ?? 'Something went wrong. Try again.');
  return j;
}
