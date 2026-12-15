/**
 * Sign-in (Cloudflare Access, the same login as the owner's other apps). When signed in, the
 * server keeps this person's journal key, so every signed-in device opens the same journal and
 * no recovery phrase has to be saved or typed. Without Access (local dev) nothing changes.
 */
import { useSyncExternalStore } from 'react';
import { newPhrase } from '../crypto/keys';
import { getState, lock, storedPhrase, unlock } from './store';

export interface Account { signedIn: boolean; email?: string; phrase?: string | null }
let acct: Account | null = null;
let conflict: { account: string; device: string } | null = null;
const ls = new Set<() => void>();
const emit = () => ls.forEach((l) => l());
export const useAccount = () => useSyncExternalStore((l) => { ls.add(l); return () => ls.delete(l); }, () => acct);
export const useAccountConflict = () => useSyncExternalStore((l) => { ls.add(l); return () => ls.delete(l); }, () => conflict);

async function fetchAccount(): Promise<Account | null> {
  try {
    const r = await fetch('/api/account', { headers: { 'x-seouk26': '1' }, cache: 'no-store', credentials: 'same-origin' });
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return null;
    sessionStorage.removeItem('sk:reauth');
    return (await r.json()) as Account;
  } catch {
    // An expired sign-in turns API calls into a cross-site redirect to the login page, which
    // fetch reports as a network error. Online, reload once so the page itself goes through login.
    if (navigator.onLine && !sessionStorage.getItem('sk:reauth')) { sessionStorage.setItem('sk:reauth', '1'); location.reload(); }
    return null;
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
