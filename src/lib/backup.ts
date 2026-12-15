/** Has the person confirmed they saved this journal's recovery phrase? (per journal, on this device) */
import { useSyncExternalStore } from 'react';

const key = (pub: string) => `sk:saved:${pub.slice(0, 16)}`;
const subs = new Set<() => void>();
export const phraseSaved = (pub: string) => !!pub && localStorage.getItem(key(pub)) === '1';
export function markPhraseSaved(pub: string) { localStorage.setItem(key(pub), '1'); subs.forEach((f) => f()); }
export function usePhraseSaved(pub: string) {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => phraseSaved(pub));
}
