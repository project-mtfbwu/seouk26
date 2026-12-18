/**
 * Community client. What goes through here is shared on purpose with every member and is
 * readable by the server (so it can be moderated). The journal itself never comes here:
 * sharing copies the chosen text/media out, decrypted on this device.
 */
import { useSyncExternalStore } from 'react';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { ApiError, signed } from './api';
import { getState, mediaBytes } from './store';
import type { Attachment } from './types';

export interface About { age?: string; sex?: string; pronouns?: string; city?: string; working?: string }
export interface Profile { handle: string; name: string; bio: string; about: About; photo: string | null; suspended?: boolean; since: number }
export interface PersonCard extends Profile { followed?: boolean; followsMe?: boolean }
export interface PersonPage extends Profile { followers: number; following: number; followed: boolean; checkinsWeek: number; me?: boolean; blocked?: boolean; groups: { id: string; title: string; icon: string }[] }
export interface Media { id: string; kind: 'image' | 'video' | 'audio'; mime: string; w?: number; h?: number; dur?: number }
export interface Author { handle: string; name: string; photo: string | null }
export interface Post {
  id: string; kind: 'post' | 'checkin'; text: string; meta: { habit?: string; icon?: string; minutes?: number; streak?: number; steps?: number };
  media: Media[]; group: { id: string; title: string } | null; day: string | null; at: number; hidden?: boolean; mine?: boolean;
  by: Author; boosts: number; boosted: boolean; comments: number;
}
export interface Comment { id: string; text: string; at: number; hidden?: boolean; mine?: boolean; by: Author }
export interface Notice { id: number; kind: 'boost' | 'comment' | 'follow' | 'join'; post_id: string | null; at: number; seen: number; handle: string; name: string; photo: string | null }
export interface Routine { steps?: { title: string; minutes: number; type?: 'check' | 'timer' | 'record' }[]; repeat?: unknown; time?: string; minimum?: string }
export interface Group { id: string; title: string; icon: string; color: string; minutes: number; routine: Routine; at: number; by: string; members: number; joined: boolean; mine?: boolean }
export interface GroupPage {
  group: Omit<Group, 'members' | 'joined'> & { ended?: boolean };
  members: (Author & { joined: number; me?: boolean })[];
  checkins: { handle: string; day: string; minutes: number }[];
}
export interface Report { id: string; target: 'post' | 'comment' | 'person'; reason: string; at: number; by: string; action: string | null; decided: number | null; item: Record<string, unknown> | null }

const keys = () => { const k = getState().keys; if (!k) throw new ApiError(401, 'Not signed in'); return k; };
const json = (o: unknown) => utf8ToBytes(JSON.stringify(o));
async function get<T>(path: string): Promise<T> { return (await signed(keys(), 'GET', path)).json() as Promise<T>; }
async function post<T>(path: string, body: unknown = {}): Promise<T> { return (await signed(keys(), 'POST', path, json(body))).json() as Promise<T>; }
async function del<T>(path: string): Promise<T> { return (await signed(keys(), 'DELETE', path)).json() as Promise<T>; }

// ---- my profile (a tiny shared store) ------------------------------------------------------------
type MeState = { loaded: boolean; profile: Profile | null; owner: boolean; counts: { followers: number; following: number; unseen: number } | null; error?: string };
let meState: MeState = { loaded: false, profile: null, owner: false, counts: null };
const subs = new Set<() => void>();
const setMe = (s: Partial<MeState>) => { meState = { ...meState, ...s }; subs.forEach((f) => f()); };
let loading: Promise<void> | null = null;
export function loadMe(force = false) {
  if (loading && !force) return loading;
  loading = get<{ profile: Profile | null; owner: boolean; counts: MeState['counts'] }>('/api/c/me')
    .then((r) => setMe({ loaded: true, profile: r.profile, owner: r.owner, counts: r.counts, error: undefined }))
    .catch((e) => setMe({ loaded: true, error: e instanceof Error ? e.message : 'Failed' }))
    .finally(() => { setTimeout(() => { loading = null; }, 0); });
  return loading;
}
export function useMe() {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => meState);
}
export function resetMe() { meState = { loaded: false, profile: null, owner: false, counts: null }; loading = null; subs.forEach((f) => f()); }

/** Fields kept only on this device (the "Only me" ones). */
const PRIVATE_KEY = 'sk:profile-private';
export function privateAbout(): About { try { return JSON.parse(localStorage.getItem(PRIVATE_KEY) ?? '{}') as About; } catch { return {}; } }
export function setPrivateAbout(a: About) { localStorage.setItem(PRIVATE_KEY, JSON.stringify(a)); }

export async function saveProfile(p: { handle: string; name: string; bio: string; about: About; photo: string | null }) {
  const r = await post<{ profile: Profile }>('/api/c/me', p);
  setMe({ profile: r.profile });
  void loadMe(true);
  return r.profile;
}
export const handleFree = (h: string) => get<{ free: boolean }>(`/api/c/handle/${encodeURIComponent(h)}`);
export async function leaveCommunity() { await del('/api/c/me'); setMe({ profile: null, counts: null }); }

// ---- people ---------------------------------------------------------------------------------------
export const searchPeople = (q: string) => get<{ people: PersonCard[] }>(`/api/c/people?q=${encodeURIComponent(q)}`);
export const person = (handle: string) => get<{ profile: PersonPage }>(`/api/c/people/${encodeURIComponent(handle)}`);
export const follow = (handle: string, on: boolean) => post('/api/c/follow', { handle, on });
export const block = (handle: string, on: boolean) => post('/api/c/block', { handle, on });
export const report = (target: 'post' | 'comment' | 'person', id: string, reason: string) => post('/api/c/report', { target, id, reason });

// ---- feed and posts -------------------------------------------------------------------------------
export type Scope = 'following' | 'everyone' | `user:${string}` | `group:${string}`;
export const feed = (scope: Scope, before?: number) => get<{ posts: Post[] }>(`/api/c/feed?scope=${encodeURIComponent(scope)}${before ? `&before=${before}` : ''}`);
export const postDetail = (id: string) => get<{ post: Post; comments: Comment[]; boosters: Author[] }>(`/api/c/posts/${encodeURIComponent(id)}`);
export const deletePost = (id: string) => del(`/api/c/posts/${encodeURIComponent(id)}`);
export const boost = (id: string, on: boolean) => post<{ boosts: number; boosted: boolean }>(`/api/c/posts/${encodeURIComponent(id)}/boost`, { on });
export const addComment = (id: string, text: string) => post<{ id: string }>(`/api/c/posts/${encodeURIComponent(id)}/comments`, { text });
export const deleteComment = (id: string) => del(`/api/c/comments/${encodeURIComponent(id)}`);
export const notices = () => get<{ notices: Notice[] }>('/api/c/notices');
export const seenNotices = () => post('/api/c/notices/seen').then(() => { if (meState.counts) setMe({ counts: { ...meState.counts, unseen: 0 } }); });

export interface NewPost { text: string; media?: Media[]; group?: string }
export const createPost = (p: NewPost) => post<{ id: string }>('/api/c/posts', { kind: 'post', ...p });

/** One check-in per habit per day: the same cid replaces, and undoing deletes it. */
export const checkinId = (habitId: string, day: string) => `ci_${habitId}_${day}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 54);
export async function postCheckin(c: { habitId: string; day: string; habit: string; icon: string; minutes: number; streak: number; steps: number; group?: string }) {
  if (!meState.profile) await loadMe();
  if (!meState.profile) return null;
  return post<{ id: string }>('/api/c/posts', { kind: 'checkin', cid: checkinId(c.habitId, c.day), day: c.day, group: c.group, meta: { habit: c.habit, icon: c.icon, minutes: c.minutes, streak: c.streak, steps: c.steps } });
}
export async function undoCheckin(habitId: string, day: string) {
  if (!meState.profile) return;
  await del(`/api/c/checkins/${checkinId(habitId, day)}`);
}

// ---- media ----------------------------------------------------------------------------------------
const urls = new Map<string, Promise<string>>();
export function cmediaUrl(id: string, mime?: string): Promise<string> {
  let hit = urls.get(id);
  if (!hit) {
    hit = signed(keys(), 'GET', `/api/c/media/${encodeURIComponent(id)}`).then(async (r) => URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: mime ?? r.headers.get('content-type') ?? '' })));
    hit.catch(() => urls.delete(id));
    urls.set(id, hit);
  }
  return hit;
}
const mid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 24);
export async function uploadMedia(data: Blob, mime: string): Promise<string> {
  const id = mid();
  await signed(keys(), 'PUT', `/api/c/media/${id}`, data, undefined, { 'x-mime': mime });
  urls.set(id, Promise.resolve(URL.createObjectURL(data)));
  return id;
}

/** Square-crops and shrinks a photo on this device (JPEG, max side `size`), stripping its metadata. */
export async function shrinkImage(file: Blob, size: number, square: boolean): Promise<{ blob: Blob; w: number; h: number }> {
  const bmp = await createImageBitmap(file);
  let sx = 0, sy = 0, sw = bmp.width, sh = bmp.height;
  if (square) { const s = Math.min(sw, sh); sx = (sw - s) / 2; sy = (sh - s) / 2; sw = sh = s; }
  const k = Math.min(1, size / Math.max(sw, sh));
  const w = Math.round(sw * k), h = Math.round(sh * k);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  cv.getContext('2d')!.drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h);
  bmp.close();
  const blob = await new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('Could not read the photo'))), 'image/jpeg', 0.86));
  return { blob, w, h };
}

/** Copies a journal recording out (decrypted here) and uploads the plain copy to the community. */
export async function shareAttachment(a: Attachment): Promise<Media> {
  const bytes = await mediaBytes(a);
  const mime = a.mime.split(';')[0] || (a.kind === 'video' ? 'video/mp4' : 'audio/mp4');
  const id = await uploadMedia(new Blob([bytes as BlobPart], { type: mime }), mime);
  return { id, kind: a.kind, mime, dur: a.duration || undefined };
}

// ---- groups ---------------------------------------------------------------------------------------
export const groups = () => get<{ groups: Group[] }>('/api/c/groups');
export const groupPage = (id: string) => get<GroupPage>(`/api/c/groups/${encodeURIComponent(id)}`);
export const createGroup = (g: { title: string; icon: string; color: string; minutes: number; routine: Routine }) => post<{ id: string }>('/api/c/groups', g);
export const joinGroup = (id: string, on: boolean) => post(`/api/c/groups/${encodeURIComponent(id)}/join`, { on });
export const endGroup = (id: string) => post(`/api/c/groups/${encodeURIComponent(id)}/end`);

// ---- moderation (owner) ---------------------------------------------------------------------------
export const modReports = (status: 'open' | 'done' = 'open') => get<{ reports: Report[] }>(`/api/c/mod/reports?status=${status}`);
export const modAct = (a: { report?: string; target: string; id: string; action: 'hide' | 'unhide' | 'delete' | 'suspend' | 'unsuspend' | 'dismiss' }) => post('/api/c/mod/act', a);
