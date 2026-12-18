/**
 * HabitStack reminders via Web Push. The server is told only opaque ids, local
 * times and weekdays; the names shown in a notification come from a map this
 * device keeps (the service worker reads it when a push arrives).
 */
import { useSyncExternalStore } from 'react';
import { createStore, set, del } from 'idb-keyval';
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
export type PushStatus = 'unsupported' | 'install' | 'denied' | 'off' | 'on' | 'unknown';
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
  const keys = getState().keys;
  if (!sub || !keys || Notification.permission !== 'granted') emit('off');
  else {
    const r = await api.pushStatus(keys, sub.endpoint).catch(() => null);
    if (getState().keys !== keys) return status;
    emit(r === null ? 'unknown' : r.registered ? 'on' : 'off');
  }
  return status;
}

const toU8 = (b64u: string) => Uint8Array.from(atob(b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4)), (c) => c.charCodeAt(0));
const toB64u = (buf: ArrayBuffer | null) => (buf ? btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '');

/** Ask permission, subscribe this device, send the schedule. Must run from a tap (browsers require a user gesture). */
export async function enablePush(): Promise<PushStatus> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return refreshPushStatus();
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
  if (sub) { await api.pushUnsub(getState().keys!, sub.endpoint); await sub.unsubscribe(); }
  await del('labels', labelsDb);
  emit('off');
}

export async function testPush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) throw new Error('Turn on notifications first');
  return api.pushTest(getState().keys!, sub.endpoint);
}

// ---- schedule + labels ------------------------------------------------------------------------------
const LAST = () => `sk:push-sent:${getState().keys!.pubkeyHex.slice(0, 16)}`;
let scheduleQueue = Promise.resolve();
export function syncSchedule(force = false) {
  const run = scheduleQueue.then(() => writeSchedule(force));
  scheduleQueue = run.catch(() => undefined);
  return run;
}
async function writeSchedule(force: boolean) {
  const st = getState();
  if (!st.keys || !st.ready || st.loading || st.sync === 'syncing') return;
  const habits = st.habits.filter((h) => !h.trashed);
  const items = scheduleFor(habits, reminderId);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  // names for the notifications: kept on this device only
  const labels: Record<string, { title: string; body: string; url?: string }> = {};
  for (const h of habits) if (h.remind?.on && items.some(i => i.rid === reminderId(h.id))) {
    const after = h.after?.habitId ? habits.find((x) => x.id === h.after!.habitId)?.title : h.after?.text;
    labels[reminderId(h.id)] = { title: `${h.icon} ${h.title}`, url: `/#/habit/${h.id}`, body: [h.remind.before ? `In ${h.remind.before} min` : 'Now', minutesOf(h) ? `${minutesOf(h)} min` : '', after ? `after ${after}` : ''].filter(Boolean).join(' · ') };
  }
  // morning review: a daily notification at the chosen time; the review itself is made when the app opens
  const morning = getPrefs().morning;
  if (morning?.on && /^\d\d:\d\d$/.test(morning.time)) {
    const [mh, mm] = morning.time.split(':').map(Number);
    const rid = reminderId('morning-review');
    items.push({ rid, minute: mh * 60 + mm, days: 127 });
    labels[rid] = { title: '☀️ Time for your morning review', body: 'Today and this week, in one place', url: '/#/ask' };
  }
  // task reminders: one-shot, keyed by list, task and due moment, so a changed time gets a fresh id
  const tasks = taskSchedule(st.notes.filter((n) => n.kind === 'task'), reminderId);
  for (const x of tasks) labels[x.rid] = {
    title: x.t.text || 'Task', url: `/#/task/${x.list.id}/${x.t.id}`,
    body: [x.t.notify ? `Due ${fmtTime(x.t.time!)}` : 'Due now', x.list.title.trim() || 'My Tasks'].join(' · '),
  };
  items.push(...tasks.map(({ rid, minute, days, once }) => ({ rid, minute, days, once })));
  items.sort((a, b) => a.rid.localeCompare(b.rid));
  if (getState().keys !== st.keys) return;
  await set('labels', labels, labelsDb);
  const payload = JSON.stringify({ tz, items });
  const last = localStorage.getItem(LAST());
  if (!force && (last === payload || (!last && !items.length))) return;
  if (getState().keys !== st.keys) return;
  await api.pushTimes(st.keys, tz, items);
  if (getState().keys === st.keys) localStorage.setItem(LAST(), payload);
}

let timer: ReturnType<typeof setTimeout> | undefined;
let lastHabits: unknown, lastNotes: unknown, lastExtras: unknown, lastSync: unknown;
/** Keep the server schedule in step with habits and tasks, from any device. */
export function startPushSync() {
  const reconcile = () => { void refreshPushStatus().catch(() => undefined); void syncSchedule().catch(() => undefined); };
  window.addEventListener('online', reconcile);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reconcile(); });
  window.addEventListener('sk:vault', () => { void del('labels', labelsDb).catch(() => undefined); emit('off'); lastHabits = lastNotes = lastExtras = undefined; });
  void refreshPushStatus().catch(() => undefined);
  onStoreChange(() => {
    const { habits, notes, extras, lastSyncedAt, ready, loading, sync } = getState();
    if (!ready || loading || sync === 'syncing') return;
    if (habits === lastHabits && notes === lastNotes && extras === lastExtras && lastSyncedAt === lastSync) return;
    lastHabits = habits; lastNotes = notes; lastExtras = extras; lastSync = lastSyncedAt;
    clearTimeout(timer);
    timer = setTimeout(() => void syncSchedule().catch(() => undefined), 1500);
  });
}
