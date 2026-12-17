/**
 * Share one entry as a link. The phone copies the entry, encrypts the copy (text and recordings)
 * under a fresh random key, and uploads only ciphertext. The key rides in the link after '#',
 * which browsers never send to a server: only people holding the link can open it.
 */
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { previewText } from './blocks';
import { randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { b64 } from '../crypto/seal';
import { decryptMedia, encryptMedia } from '../crypto/media';
import { api } from './api';
import { getNote, getState, mediaBytes, patchNote } from './store';
import type { Note, ShareLink } from './types';

export const b64url = {
  enc: (b: Uint8Array) => b64.enc(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (s: string) => b64.dec(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)),
};

/** What the link's page can show. Tags, folders and AI notes stay in the journal. */
export interface SharedPayload {
  v: 1;
  kind: Note['kind'];
  title: string;
  body: string;
  tasks: { text: string; done: boolean }[];
  mood?: string;
  createdAt: number;
  media: { kind: 'audio' | 'video'; mime: string; duration: number; peaks?: number[]; thumb?: string; transcript?: string }[];
}

const aad = (id: string) => utf8ToBytes(`share:${id}`);
export const partId = (id: string, n: number) => `${id}:${n}`;
export const linkUrl = (l: Pick<ShareLink, 'id' | 'key'>, embed = false) => `${location.origin}/s/${l.id}${embed ? '?embed=1' : ''}#${l.key}`;
export const embedCode = (l: ShareLink, kind?: 'audio' | 'video' | null) =>
  `<iframe src="${linkUrl(l, true)}" width="100%" height="${kind === 'video' ? 560 : kind === 'audio' ? 300 : 360}" style="border:0;border-radius:16px;max-width:560px" allow="fullscreen" loading="lazy" title="seouk26 entry"></iframe>`;
export const isLive = (l: ShareLink, now = Date.now()) => l.expiresAt == null || l.expiresAt > now;

function payloadOf(n: Note): SharedPayload {
  return {
    v: 1, kind: n.kind, title: n.title, body: n.body, mood: n.mood, createdAt: n.createdAt,
    tasks: n.tasks.filter((t) => !t.parentId).map((t) => ({ text: t.text, done: t.done })),
    media: n.attachments.map((a) => ({ kind: a.kind, mime: a.mime, duration: a.duration, peaks: a.peaks, thumb: a.thumb, transcript: a.transcript?.text })),
  };
}

/** The opt-in link preview text: the first line, or the first transcript line. */
export function previewOf(n: Note) {
  const first = (s: string) => s.split('\n').map((x) => x.trim()).find(Boolean) ?? '';
  const body = n.kind === 'note' ? previewText(n.body) : n.body;
  const t = first(n.title) || first(body) || first(n.attachments.find((a) => a.transcript)?.transcript?.text ?? '');
  const rest = [body, ...n.attachments.map((a) => a.transcript?.text ?? '')].join(' ').replace(/\s+/g, ' ').trim();
  return { title: t.slice(0, 100), desc: rest.slice(0, 200) };
}

export async function createLink(n: Note, opts: { expiresIn: number | null; preview: boolean }, onStep?: (done: number, total: number) => void): Promise<ShareLink> {
  const keys = getState().keys!;
  const id = b64url.enc(randomBytes(16));
  const key = randomBytes(32);
  const nonce = randomBytes(24);
  const ct = xchacha20poly1305(key, nonce, aad(id)).encrypt(utf8ToBytes(JSON.stringify(payloadOf(n))));
  const expiresAt = opts.expiresIn == null ? null : Date.now() + opts.expiresIn;
  const thumb = opts.preview ? n.attachments.find((a) => a.kind === 'video' && a.thumb)?.thumb : undefined;
  const total = n.attachments.length + (thumb ? 1 : 0) + 1;
  await api.createShare(keys, {
    id, kind: n.kind, ciphertext: b64.enc(ct), nonce: b64.enc(nonce), expiresAt, mediaCount: n.attachments.length,
    preview: opts.preview ? previewOf(n) : null,
  });
  onStep?.(1, total);
  try {
    for (let i = 0; i < n.attachments.length; i++) {
      const plain = await mediaBytes(n.attachments[i]);
      await api.putSharePart(keys, id, `m${i}`, encryptMedia(key, partId(id, i), plain));
      onStep?.(i + 2, total);
    }
    if (thumb) await api.putSharePart(keys, id, 'image', b64.dec(thumb.slice(thumb.indexOf(',') + 1)));
  } catch (e) {
    await api.deleteShare(keys, id).catch(() => undefined);
    throw e;
  }
  const link: ShareLink = { id, key: b64url.enc(key), createdAt: Date.now(), expiresAt, preview: opts.preview };
  patchNote(n.id, (cur) => ({ ...cur, shares: [link, ...(cur.shares ?? [])] }));
  return link;
}

export async function revokeLink(noteId: string, linkId: string) {
  await api.deleteShare(getState().keys!, linkId);
  patchNote(noteId, (cur) => ({ ...cur, shares: (cur.shares ?? []).filter((l) => l.id !== linkId) }));
}

/** Forget links that have expired (the server already deleted their copies). */
export function pruneExpired(noteId: string) {
  const n = getNote(noteId);
  if (n?.shares?.some((l) => !isLive(l))) patchNote(noteId, (cur) => ({ ...cur, shares: (cur.shares ?? []).filter((l) => isLive(l)) }));
}

// ---- viewer side ----
export type Opened = { payload: SharedPayload; expiresAt: number | null; mediaCount: number; createdAt: number };

export async function openLink(id: string, keyText: string): Promise<Opened> {
  const res = await fetch(`/api/s/${encodeURIComponent(id)}`);
  if (res.status === 404) throw new Error('gone');
  if (!res.ok) throw new Error('network');
  const r = await res.json() as { ciphertext: string; nonce: string; expiresAt: number | null; mediaCount: number; createdAt: number };
  let payload: SharedPayload;
  try {
    const pt = xchacha20poly1305(b64url.dec(keyText), b64.dec(r.nonce), aad(id)).decrypt(b64.dec(r.ciphertext));
    payload = JSON.parse(new TextDecoder().decode(pt));
  } catch { throw new Error('key'); }
  return { payload, expiresAt: r.expiresAt, mediaCount: r.mediaCount, createdAt: r.createdAt };
}

export async function openMedia(id: string, keyText: string, n: number, mime: string) {
  const res = await fetch(`/api/s/${encodeURIComponent(id)}/m${n}`);
  if (!res.ok) throw new Error('gone');
  const plain = decryptMedia(b64url.dec(keyText), partId(id, n), new Uint8Array(await res.arrayBuffer()));
  return URL.createObjectURL(new Blob([plain as BlobPart], { type: mime }));
}
