/**
 * HabitStack reminders via Web Push. The server is told only opaque ids, local
 * times and weekdays; the names shown in a notification come from a map this
 * device keeps (the service worker reads it when a push arrives).
 */
import { useSyncExternalStore } from 'react';
import { createStore, set } from 'idb-keyval';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { api } from './api';
import { getState, onStoreChange } from './store';
import { minutesOf } from './habits';
import { fmtTime, taskSchedule } from './tasks';
import { getPrefs } from './overviewStore';

const labelsDb = typeof indexedDB !== 'undefined' ? createStore('seouk26-push', 'kv') : (undefined as never);

export function reminderId(habitId: string) {
  const mac = hmac(sha256, getState().keys!.notesKey, utf8ToBytes(`seouk26/push|${habitId}`));
  return 'r' + Array.from(mac.slice(0, 12), (x) => x.toString(36).padStart(2, '0')).join('').slice(0, 20);
}

export { scheduleFor, type PushItem } from './pushSchedule';
import { scheduleFor } from './pushSchedule';

// ---- device status ------------------------------------------------------------------------------
export type PushStatus = 'unsupported' | 'install' | 'denied' | 'off' | 'on';
const listeners = new Set<() => void>();
let status: PushStatus = 'off';
const emit = (s: PushStatus) => { status = s; listeners.forEach((l) => l()); };
export const usePushStatus = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => status);

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

export async function refreshPushStatus() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    emit(isIos() && !standalone() ? 'install' : 'unsupported'); return status;
  }
  if (Notification.permission === 'denied') { emit('denied'); return status; }
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  emit(sub && Notification.permission === 'granted' ? 'on' : 'off');
  return status;
}

const toU8 = (b64u: string) => Uint8Array.from(atob(b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4)), (c) => c.charCodeAt(0));
const toB64u = (buf: ArrayBuffer | null) => (buf ? btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '');

/** Ask permission, subscribe this device, send the schedule. Must run from a tap (browsers require a user gesture). */
export async function enablePush(): Promise<PushStatus> {
  const s = await refreshPushStatus();
  if (s === 'unsupported' || s === 'install') return s;
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { emit(perm === 'denied' ? 'denied' : 'off'); return status; }
  const keys = getState().keys!;
  const { key } = await api.pushKey(keys);
  if (!key) throw new Error('reminders are not set up on the server yet');
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toU8(key) as BufferSource });
  await api.pushSub(keys, { endpoint: sub.endpoint, p256dh: toB64u(sub.getKey('p256dh')), auth: toB64u(sub.getKey('auth')) });
  await syncSchedule(true);
  emit('on');
  return status;
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) { await api.pushUnsub(getState().keys!, sub.endpoint).catch(() => undefined); await sub.unsubscribe(); }
  emit('off');
}

export const testPush = () => api.pushTest(getState().keys!);

// ---- schedule + labels ------------------------------------------------------------------------------
const LAST = () => `sk:push-sent:${getState().keys!.pubkeyHex.slice(0, 16)}`;
export async function syncSchedule(force = false) {
  const st = getState();
  if (!st.keys || !st.ready || st.loading) return;
  const habits = st.habits.filter((h) => !h.trashed);
  const items = scheduleFor(habits, reminderId);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  // names for the notifications: kept on this device only
  const labels: Record<string, { title: string; body: string; url?: string }> = {};
  for (const h of habits) if (h.remind?.on) {
    const after = h.after?.habitId ? habits.find((x) => x.id === h.after!.habitId)?.title : h.after?.text;
    labels[reminderId(h.id)] = { title: `${h.icon} ${h.title}`, body: [h.remind.before ? `In ${h.remind.before} min` : 'Now', minutesOf(h) ? `${minutesOf(h)} min` : '', after ? `after ${after}` : ''].filter(Boolean).join(' · ') };
  }
  // morning review: a daily notification at the chosen time; the review itself is made when the app opens
  const morning = getPrefs().morning;
  if (morning?.on && /^\d\d:\d\d$/.test(morning.time)) {
    const [mh, mm] = morning.time.split(':').map(Number);
    const rid = reminderId('morning-review');
    items.push({ rid, minute: mh * 60 + mm, days: 127 });
    labels[rid] = { title: '☀️ Your morning review is ready', body: 'Today and this week, in one place', url: '/#/ask' };
  }
  // task reminders: one-shot, keyed by list, task and due moment, so a changed time gets a fresh id
  const tasks = taskSchedule(st.notes.filter((n) => n.kind === 'task'), reminderId);
  for (const x of tasks) labels[x.rid] = {
    title: x.t.text || 'Task', url: `/#/task/${x.list.id}/${x.t.id}`,
    body: [x.t.notify ? `Due ${fmtTime(x.t.time!)}` : 'Due now', x.list.title.trim() || 'My Tasks'].join(' · '),
  };
  items.push(...tasks.map(({ rid, minute, days, every, start }) => ({ rid, minute, days, every, start })));
  items.sort((a, b) => a.rid.localeCompare(b.rid));
  await set('labels', labels, labelsDb).catch(() => undefined);
  const payload = JSON.stringify({ tz, items });
  const last = localStorage.getItem(LAST());
  if (!force && (last === payload || (!last && !items.length))) return;
  try {
    await api.pushTimes(st.keys, tz, items);
    localStorage.setItem(LAST(), payload);
  } catch { /* offline: retried on the next change or start-up */ }
}

let timer: ReturnType<typeof setTimeout> | undefined;
let lastHabits: unknown, lastNotes: unknown, lastExtras: unknown;
/** Keep the server schedule in step with habits and tasks, from any device. */
export function startPushSync() {
  void refreshPushStatus().catch(() => undefined);
  onStoreChange(() => {
    const { habits, notes, extras } = getState();
    if (habits === lastHabits && notes === lastNotes && extras === lastExtras) return;
    lastHabits = habits; lastNotes = notes; lastExtras = extras;
    clearTimeout(timer);
    timer = setTimeout(() => void syncSchedule(), 1500);
  });
}
