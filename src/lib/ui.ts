import { useSyncExternalStore } from 'react';

// ---- toasts (X-style: a dark pill at the bottom, auto-dismiss) ----
type Toast = { id: number; text: string; action?: { label: string; run: () => void } };
let toasts: Toast[] = [];
const tl = new Set<() => void>();
export function toast(text: string, action?: Toast['action']) {
  const t = { id: Date.now() + Math.random(), text, action };
  toasts = [...toasts.slice(-2), t]; tl.forEach((l) => l());
  setTimeout(() => { toasts = toasts.filter((x) => x.id !== t.id); tl.forEach((l) => l()); }, action ? 5000 : 2600);
}
export function dismissToast(id: number) { toasts = toasts.filter((x) => x.id !== id); tl.forEach((l) => l()); }
export const useToasts = () => useSyncExternalStore((l) => (tl.add(l), () => tl.delete(l)), () => toasts);

// ---- which voice notes were played (WhatsApp turns the mic blue). Random ids only; no content. ----
const KEY = 'sk:played';
let played = new Set<string>(JSON.parse(localStorage.getItem(KEY) ?? '[]'));
const pl = new Set<() => void>();
export function markPlayed(id: string) {
  if (played.has(id)) return;
  played = new Set(played).add(id);
  localStorage.setItem(KEY, JSON.stringify([...played].slice(-2000)));
  pl.forEach((l) => l());
}
export const usePlayed = (id: string) => useSyncExternalStore((l) => (pl.add(l), () => pl.delete(l)), () => played.has(id));

// ---- PWA install prompt ----
type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let installEvt: BIP | null = null;
const il = new Set<() => void>();
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e as BIP; il.forEach((l) => l()); });
window.addEventListener('appinstalled', () => { installEvt = null; il.forEach((l) => l()); toast('seouk26 installed'); });
export const useCanInstall = () => useSyncExternalStore((l) => (il.add(l), () => il.delete(l)), () => !!installEvt);
export async function install() { if (!installEvt) return; await installEvt.prompt(); installEvt = null; il.forEach((l) => l()); }
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
