/**
 * Offline-first store. IndexedDB holds only ciphertext (the same rows the
 * server holds) plus encrypted media; decrypted notes live in memory.
 */
import { useSyncExternalStore } from 'react';
import { createStore, del, get, set, setMany, keys as idbKeys } from 'idb-keyval';
import { deriveKeys, type Keys } from '../crypto/keys';
import { open, seal } from '../crypto/seal';
import { decryptMedia, encryptMedia } from '../crypto/media';
import { attachmentIds, BACKUP_MAX, encodeArchive, decodeArchive } from './archive';
import { api, ApiError } from './api';
import { newId, type Attachment, type Kind, type Note, type Row } from './types';
import { mergeLog, sameDays, type Habit, type HabitLog } from './habits';

const idb = createStore('seouk26', 'kv');
const PHRASE_KEY = 'sk:phrase';

export type SyncState = 'idle' | 'syncing' | 'offline' | 'error';

interface State {
  keys: Keys | null;
  notes: Note[];
  /** folder rows (kind 'folder'), kept apart so no list ever shows them as notes */
  folders: Note[];
  /** HabitStack rows: habit definitions and their monthly tick logs (also encrypted rows) */
  habits: Habit[];
  hlogs: HabitLog[];
  /** AI overviews ('digest') and saved chats ('chat'): encrypted rows that are never listed as notes */
  extras: Note[];
  sync: SyncState;
  syncError?: string;
  pendingUploads: number;
  lastSyncedAt?: number;
  ready: boolean;
  /** true while older rows are still being decrypted in the background after start-up */
  loading?: boolean;
  /** opening the saved journal failed at start-up; the phrase is kept, never replaced */
  bootError?: string;
}

let state: State = { keys: null, notes: [], folders: [], habits: [], hlogs: [], extras: [], sync: 'idle', pendingUploads: 0, ready: false };
const listeners = new Set<() => void>();
const emit = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };

export const useStore = <T,>(sel: (s: State) => T) =>
  useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => sel(state));

// ---- in-memory working set ---------------------------------------------------
let rows: Record<string, Row> = {};
let notes = new Map<string, Note>();
let dirty = new Set<string>();
let pendingBlobs = new Set<string>();
let lastSeq = 0;
let cursor={seq:0,id:""};
const k = (s: string) => `${state.keys!.pubkeyHex.slice(0, 16)}:${s}`;

const isFolder = (n: Note) => (n.kind as string) === 'folder';
const SPECIAL = new Set(['folder', 'habit', 'hlog', 'digest', 'chat']);
const publish = () => {
  const all = [...notes.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  const list: Note[] = [], folders: Note[] = [], habits: Habit[] = [], hlogs: HabitLog[] = [], extras: Note[] = [];
  for (const n of all) {
    const kind = n.kind as string;
    if (!SPECIAL.has(kind)) list.push(n);
    else if (kind === 'folder') folders.push(n);
    else if (kind === 'habit') habits.push(n as unknown as Habit);
    else if (kind === 'hlog') hlogs.push(n as unknown as HabitLog);
    else extras.push(n);
  }
  // keep array identity when nothing in a group changed, so habit screens don't redraw on every note edit
  const same = <T,>(a: T[], b: T[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  emit({
    notes: list, folders,
    habits: same(state.habits, habits) ? state.habits : habits,
    hlogs: same(state.hlogs, hlogs) ? state.hlogs : hlogs,
    extras: same(state.extras, extras) ? state.extras : extras,
    pendingUploads: pendingBlobs.size,
  });
};

let persistTimer: ReturnType<typeof setTimeout> | undefined;
/** Coalesce bursts of saves (typing, bulk tag edits) into one IndexedDB write. */
function schedulePersist() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => { persistTimer = undefined; void persist(); }, 200);
}
function flushPersist() { if (persistTimer && state.keys) { clearTimeout(persistTimer); persistTimer = undefined; void persist(); } }
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushPersist);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushPersist(); });
}

async function persist() {
  if (persistTimer) { clearTimeout(persistTimer); persistTimer = undefined; }
  await setMany([[k('rows'),rows],[k('dirty'),[...dirty]],[k('pending'),[...pendingBlobs]],[k('seq'),lastSeq],[k('cursor-v2'),cursor]],idb);
}

// ---- session -----------------------------------------------------------------
export async function unlock(phrase: string, remember: boolean) {
  const keys = await deriveKeys(phrase);
  (remember ? localStorage : sessionStorage).setItem(PHRASE_KEY, phrase);
  // a second copy in IndexedDB, so losing one store alone does not lose the key to the journal
  if (remember) void set(PHRASE_KEY, phrase, idb).catch(() => undefined);
  // ask the browser not to evict this site's storage under disk pressure (granted for installed apps)
  void navigator.storage?.persist?.().catch(() => undefined);
  // Read this vault's saved rows before the keys go public: nothing may write a note into the
  // in-memory map that the line below would then replace (a note made in that gap was lost).
  const kk = (n: string) => `${keys.pubkeyHex.slice(0, 16)}:${n}`; // same as k(), before state.keys is set
  rows = (await get(kk('rows'), idb)) ?? {};
  dirty = new Set((await get(kk('dirty'), idb)) ?? []);
  pendingBlobs = new Set((await get(kk('pending'), idb)) ?? []);
  lastSeq = (await get(kk('seq'), idb)) ?? 0;
  cursor=(await get<{seq:number;id:string}>(kk('cursor-v2'),idb))??{seq:0,id:''};
  notes = new Map();
  emit({ keys });
  // Newest rows first, so the first screen shows after a small batch; the rest decrypt in
  // short slices between frames instead of one long freeze (2,000 rows ≈ 0.4 s on a mid phone).
  const list = Object.values(rows).sort((a, b) => b.updated_at - a.updated_at);
  const gen = ++unlockGen;
  const FIRST = 80, SLICE = 120;
  for (const r of list.slice(0, FIRST)) decryptRow(r);
  publish();
  emit({ ready: true, loading: list.length > FIRST });
  for (let i = FIRST; i < list.length; i += SLICE) {
    await new Promise((res) => setTimeout(res, 0));
    if (gen !== unlockGen) return; // another vault was opened meanwhile
    for (const r of list.slice(i, i + SLICE)) if (rows[r.id] === r) decryptRow(r); // a newer synced copy wins
  }
  if (list.length > FIRST) { publish(); emit({ loading: false }); }
  void syncNow();
}
let unlockGen = 0;

export async function resume() {
  let phrase = sessionStorage.getItem(PHRASE_KEY) ?? localStorage.getItem(PHRASE_KEY);
  if (!phrase) phrase = (await get<string>(PHRASE_KEY, idb).catch(() => undefined)) ?? null;
  if (!phrase) { emit({ ready: true }); return; }
  // If opening fails (a storage hiccup, say), keep the phrase and say so. Never forget it and
  // never start a new journal over it: that is how a journal would look "gone".
  try { await unlock(phrase, true); emit({ bootError: undefined }); }
  catch (e) { emit({ ready: true, bootError: e instanceof Error ? e.message : String(e) }); }
}

/** The phrase saved on this device, even when the journal could not be opened. */
export async function storedPhrase(): Promise<string> {
  return sessionStorage.getItem(PHRASE_KEY) ?? localStorage.getItem(PHRASE_KEY) ?? (await get<string>(PHRASE_KEY, idb).catch(() => undefined)) ?? '';
}

function clearSession() {
  unlockGen++;
  flushPersist(); // write this vault's pending changes under its own key before forgetting them
  sessionStorage.removeItem(PHRASE_KEY);
  localStorage.removeItem(PHRASE_KEY);
  void del(PHRASE_KEY, idb).catch(() => undefined);
  mediaUrls.forEach((u) => URL.revokeObjectURL(u));
  mediaUrls.clear();
  rows = {}; notes = new Map(); dirty = new Set(); pendingBlobs = new Set(); cursor={seq:0,id:''}; lastSeq=0;
  window.dispatchEvent(new Event('sk:vault')); // local caches keyed to the old vault (AI vectors) let go
}

export function lock() {
  clearSession();
  emit({ keys: null, notes: [], folders: [], habits: [], hlogs: [], extras: [], ready: true, sync: 'idle' });
}

/** Open a different vault in place (keys stay set until the new ones are derived, so the app never shows an empty state). */
export async function switchVault(phrase: string) {
  await deriveKeys(phrase); // throws on a bad phrase before anything is cleared
  clearSession();
  emit({ notes: [], folders: [], habits: [], hlogs: [], extras: [], sync: 'idle' });
  await unlock(phrase, true);
}

export const currentPhrase = () => sessionStorage.getItem(PHRASE_KEY) ?? localStorage.getItem(PHRASE_KEY) ?? '';

function decryptRow(r: Row) {
  if (r.deleted) { notes.delete(r.id); return; }
  try { notes.set(r.id, open<Note>(state.keys!.notesKey, r.id, r.ciphertext, r.nonce)); }
  catch { console.warn('Could not decrypt', r.id); }
}

// ---- mutations -----------------------------------------------------------------
export function createNote(kind: Kind, init: Partial<Note> = {}): Note {
  const now = Date.now();
  const note: Note = {
    id: newId('n'), kind, title: '', body: '', tasks: [], attachments: [], tags: [],
    starred: false, trashed: false, createdAt: now, updatedAt: now, ...init,
  };
  save(note);
  return note;
}

/**
 * Save an edit. `silent` is for machine-written fields (transcripts, AI analysis):
 * the row still gets a fresh sync timestamp, but the note's own "edited" time and
 * so its place in lists stay where they were.
 */
export function save(note: Note, opts: { silent?: boolean; now?: boolean } = {}) {
  const prev = rows[note.id]?.updated_at ?? 0;
  const n = opts.silent ? note : { ...note, updatedAt: Math.max(Date.now(), note.updatedAt + 1) };
  const rowTime = Math.max(Date.now(), n.updatedAt, prev + 1);
  notes.set(n.id, n);
  rows[n.id] = { id: n.id, ...seal(state.keys!.notesKey, n.id, n), deleted: 0, updated_at: rowTime };
  dirty.add(n.id);
  publish();
  schedulePersist();
  if (opts.now) flushPersist(); // paid for with a network round trip (AI answers): to disk now, not 200 ms later
  scheduleSync();
  return n;
}

export const getNote = (id: string) => notes.get(id);

/**
 * Carry machine-written fields (transcripts, AI analysis) from `stored` into an
 * editor's draft, so typing in an open item never wipes a transcript that
 * landed meanwhile. Returns `draft` itself when nothing changed.
 */
export function mergeMachine(draft: Note, stored: Note | undefined): Note {
  if (!stored) return draft;
  let changed = false;
  const attachments = draft.attachments.map((a) => {
    const s = stored.attachments.find((x) => x.blobId === a.blobId);
    if (s?.transcript && s.transcript.at !== a.transcript?.at && (!a.transcript || s.transcript.at > a.transcript.at)) { changed = true; return { ...a, transcript: s.transcript }; }
    return a;
  });
  const ai = stored.ai && (!draft.ai || stored.ai.at > draft.ai.at) ? stored.ai : draft.ai;
  if (ai !== draft.ai) changed = true;
  // share links are only ever written by the share sheet (machine edits): the stored copy is the truth
  const sig = (x?: Note['shares']) => (x ?? []).map((l) => l.id).join();
  const shares = sig(stored.shares) !== sig(draft.shares) ? stored.shares : draft.shares;
  if (shares !== draft.shares) changed = true;
  return changed ? { ...draft, attachments, ai, shares } : draft;
}

/** Apply a machine edit to the newest copy of a note (it may have changed while an AI call ran). */
export function patchNote(id: string, fn: (n: Note) => Note | null) {
  const cur = notes.get(id);
  if (!cur || !state.keys) return;
  const next = fn(cur);
  if (!next) return;
  save(next, { silent: true });
  flushPersist(); // AI results cost a network round trip: write them to disk now, not 200 ms later
}

/** Subscribe to store changes outside React (the AI scheduler uses this). */
export const onStoreChange = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** Per-vault local-only values (never synced): the AI vector index lives here. */
export const localGet = <T,>(name: string) => get<T>(k(name), idb);
export const localSet = (name: string, v: unknown) => set(k(name), v, idb);

// ---- folders (encrypted rows of kind 'folder', synced like notes) ---------------
export function createFolder(name: string, parentId?: string): Note {
  return createNote('folder' as Kind, { title: name.trim() || 'New Folder', parentId });
}
export const renameFolder = (f: Note, name: string) => save({ ...f, title: name.trim() || f.title });
/** Delete a folder and the folders below it; every item inside is unfiled, never deleted. */
export async function deleteFolder(id: string) {
  const ids = new Set([id]);
  let grew = true;
  while (grew) { grew = false; for (const n of notes.values()) if (isFolder(n) && n.parentId && ids.has(n.parentId) && !ids.has(n.id)) { ids.add(n.id); grew = true; } }
  for (const n of [...notes.values()]) if (!isFolder(n) && n.folderId && ids.has(n.folderId)) save({ ...n, folderId: undefined });
  for (const f of ids) await destroy(f);
}

/** Permanent delete: tombstone the row and remove its media everywhere. */
export async function destroy(id: string) {
  const n = notes.get(id);
  notes.delete(id);
  const now = Date.now();
  rows[id] = { id, ...seal(state.keys!.notesKey, id, {}), deleted: 1, updated_at: now };
  dirty.add(id);
  publish();
  await persist();
  for (const a of n?.attachments ?? []) await removeMedia(a.blobId);
  scheduleSync();
}

// ---- media ---------------------------------------------------------------------
const mediaUrls = new Map<string, string>();

/** Encrypts the recording on the device, queues the upload, returns the attachment. */
export async function addMedia(blob: Blob, meta: Omit<Attachment, 'blobId' | 'size' | 'createdAt'>): Promise<Attachment> {
  const blobId = newId('m');
  const plain = new Uint8Array(await blob.arrayBuffer());
  const enc = encryptMedia(state.keys!.mediaKey, blobId, plain);
  await set(k(`blob:${blobId}`), enc, idb);
  mediaUrls.set(blobId, URL.createObjectURL(blob));
  pendingBlobs.add(blobId);
  await persist();
  publish();
  return { ...meta, blobId, size: plain.length, createdAt: Date.now() };
}

/** Object URL of decrypted media: memory, then the local encrypted cache, then R2. */
export async function mediaUrl(a: Attachment): Promise<string> {
  const hit = mediaUrls.get(a.blobId);
  if (hit) return hit;
  let enc: Uint8Array | undefined = await get(k(`blob:${a.blobId}`), idb);
  if (!enc) {
    enc = await api.getBlob(state.keys!, a.blobId);
    await set(k(`blob:${a.blobId}`), enc, idb);
  }
  const plain = decryptMedia(state.keys!.mediaKey, a.blobId, enc);
  const url = URL.createObjectURL(new Blob([plain as BlobPart], { type: a.mime }));
  mediaUrls.set(a.blobId, url);
  return url;
}

/** Decrypted bytes of a recording, for transcription on this device. */
export async function mediaBytes(a: Attachment): Promise<Uint8Array> {
  // Straight from the encrypted cache (or R2): fetch() of a blob: URL is blocked by our CSP.
  let enc: Uint8Array | undefined = await get(k(`blob:${a.blobId}`), idb);
  if (!enc) {
    enc = await api.getBlob(state.keys!, a.blobId);
    await set(k(`blob:${a.blobId}`), enc, idb);
  }
  return decryptMedia(state.keys!.mediaKey, a.blobId, enc);
}

export async function removeMedia(blobId: string) {
  const url = mediaUrls.get(blobId);
  if (url) URL.revokeObjectURL(url);
  mediaUrls.delete(blobId);
  await del(k(`blob:${blobId}`), idb);
  if (pendingBlobs.delete(blobId)) { await persist(); publish(); return; }
  try { await api.deleteBlob(state.keys!, blobId); } catch (e) { console.warn('blob delete failed', e); }
}

// ---- sync ----------------------------------------------------------------------
let timer: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> | null = null;
let restoring=false;
let deleting = false;
export function scheduleSync(delay = 800) {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), delay);
}

export function syncNow(): Promise<void> {
  if (!state.keys||restoring||deleting) return Promise.resolve();
  if (running) return running.then(() => syncNow());
  running = doSync().finally(() => { running = null; });
  return running;
}

async function doSync() {
  const keys = state.keys!, gen=unlockGen;
  const current=()=>gen===unlockGen && state.keys?.pubkeyHex===keys.pubkeyHex;
  if (!navigator.onLine) { emit({ sync: 'offline' }); return; }
  emit({ sync: 'syncing', syncError: undefined });
  try {
    // 1. media first, so no note ever points at a blob the server lacks
    for (const id of [...pendingBlobs]) {
      const enc: Uint8Array | undefined = await get(k(`blob:${id}`), idb);
      if(!current())return;
      if (!enc) throw new Error('A pending recording is missing from local storage.');
      await api.putBlob(keys, id, enc);
      if(!current())return;
      pendingBlobs.delete(id);
      await persist(); if(!current())return;publish();
    }
    // 2. push local edits
    const ids = [...dirty];
    let rejected=false, retained=0;
    for (let i = 0; i < ids.length; i += 50) {
      const batch = ids.slice(i, i + 50).map((id) => rows[id]).filter(Boolean);
      if(!current())return;
      const ack=await api.push(keys, batch);
      if(!current())return;
      if(!ack.accepted)throw new Error('Sync server is updating. Retry shortly.');
      batch.forEach((r) => { if (ack.accepted!.includes(r.id) && rows[r.id]?.updated_at === r.updated_at) dirty.delete(r.id); else if(!ack.accepted!.includes(r.id))rejected=true; });
      await persist();
    }
    if(rejected)cursor={seq:0,id:''}; // reconcile rejected or already-applied writes even if the cursor passed them
    // 3. Pull every page, including rows that share an old server timestamp.
    for (;;) {
      if(!current())return;
      const {notes:remote,next_cursor:next,has_more:more}=await api.pull(keys,cursor.seq,cursor.id);
      if(!current())return;
      if(!next)throw new Error('Sync server is updating. Retry shortly.');
      for (const r of remote) {
        const local = rows[r.id];
        // Habit logs merge tick by tick instead of "newest row wins", so ticks made on two devices offline both survive.
        const mine = notes.get(r.id) as unknown as HabitLog | undefined;
        if (local && !local.deleted && !r.deleted && mine?.kind === 'hlog') {
          let theirs: HabitLog | undefined;
          try { theirs = open<HabitLog>(state.keys!.notesKey, r.id, r.ciphertext, r.nonce); } catch { theirs = undefined; }
          if (theirs?.kind === 'hlog') {
            const merged = mergeLog(mine, theirs);
            const keepLocal = local.updated_at > r.updated_at;
            if (!keepLocal) { rows[r.id] = r; dirty.delete(r.id); notes.set(r.id, theirs as unknown as Note); }
            if (!sameDays(merged.days, (keepLocal ? mine : theirs).days)) save(merged as unknown as Note, { silent: true });
            continue;
          }
        }
        if(local && local.updated_at===r.updated_at && local.ciphertext===r.ciphertext && local.nonce===r.nonce && local.deleted===r.deleted){dirty.delete(r.id);continue;}
        if(local && local.updated_at>r.updated_at)continue;
        if(local && dirty.has(r.id) && !local.deleted){
          const mine=open<Note>(keys.notesKey,r.id,local.ciphertext,local.nonce);
          if(!SPECIAL.has(mine.kind) && !mine.attachments?.length){save({...mine,id:newId('n'),title:(mine.title||'Untitled')+' (sync conflict copy)',shares:undefined});}
          else {await set(k('conflict:'+r.id+':'+local.updated_at),local,idb);if(!current())return;retained++;}
        }
        rows[r.id] = r;
        dirty.delete(r.id);
        decryptRow(r);
      }
      if(more && next.seq===cursor.seq && next.id===cursor.id)throw new Error('Sync cursor did not advance.');
      cursor=next;lastSeq=Math.max(lastSeq,next.seq);
      await persist();
      if(!current())return;
      if(!more)break;
    }
    await persist();
    if(!current())return;
    publish();
    if(retained)emit({sync:'error',syncError:'Conflicting records were saved locally for recovery.'});
    else if(rejected && dirty.size)emit({sync:'error',syncError:'Some local changes still need to sync.'});
    else emit({ sync: 'idle', lastSyncedAt: Date.now() });
  } catch (e) {
    if(!current())return;
    const offline = !navigator.onLine || (e instanceof TypeError);
    emit({ sync: offline ? 'offline' : 'error', syncError: e instanceof ApiError ? e.message : String(e) });
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void syncNow());
  window.addEventListener('offline', () => emit({ sync: 'offline' }));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void syncNow(); });
  setInterval(() => { if (document.visibilityState === 'visible') void syncNow(); }, 30_000);
}

export const getState = () => state;
export const usage = () => api.usage(state.keys!);
export async function eraseAccount() {
  if(deleting || restoring || !state.keys)return;
  const own=state.keys, prefix=own.pubkeyHex.slice(0,16)+':';
  deleting=true;clearTimeout(timer);
  try{
    if(running)await running;
    if(state.keys?.pubkeyHex!==own.pubkeyHex)throw new Error('Journal changed; try again.');
    await api.deleteAccount(own);
    if(persistTimer){clearTimeout(persistTimer);persistTimer=undefined;}
    lock();
    const existing=await idbKeys(idb);
    await Promise.all(existing.filter(key=>typeof key==='string' && (key.startsWith(prefix)||key===PHRASE_KEY)).map(key=>del(key,idb)));
    for(const key of Object.keys(localStorage)){if(key.includes(own.pubkeyHex)||key.includes(own.pubkeyHex.slice(0,16)))localStorage.removeItem(key);}
    localStorage.removeItem('sk:recent-searches');
    await del('labels',createStore('seouk26-push','kv')).catch(()=>undefined);
    const reg=await navigator.serviceWorker?.getRegistration();
    await (await reg?.pushManager.getSubscription())?.unsubscribe().catch(()=>undefined);
    location.href='/';
  }finally{deleting=false;}
}

/** Export the entire authenticated local snapshot after a successful sync. Offline/partial copies require explicit consent. */
export async function exportJournalBackup(allowLocal=false){
 if(!state.keys)throw Error('Open your journal first.');
 const own=state.keys,gen=unlockGen;
 await syncNow();
 if(gen!==unlockGen)throw Error('Journal changed. Try again.');
 if(state.sync!=='idle'&&!allowLocal)throw Error('Full sync did not finish. You may export the device copy instead.');
 const prefix=own.pubkeyHex.slice(0,16)+':',snapshot=Object.values(rows).map(r=>({...r}));
 const conflictKeys=(await idbKeys(idb)).filter(key=>typeof key==='string'&&key.startsWith(prefix+'conflict:'));
 const conflicts=(await Promise.all(conflictKeys.map(key=>get<Row>(key,idb)))).filter((r):r is Row=>!!r);
 const required=attachmentIds(own,[...snapshot,...conflicts]);let total=0;const media=new Map<string,Uint8Array>();
 for(const id of required){
  if(gen!==unlockGen)throw Error('Journal changed. Try again.');
  const data=await get<Uint8Array>(prefix+'blob:'+id,idb)??await api.getBlob(own,id);
  if((total+=data.byteLength)>BACKUP_MAX)throw Error('Backup exceeds the 256 MB device limit.');
  media.set(id,data);
 }
 const file=await encodeArchive(own,snapshot,conflicts,media);
 if(gen!==unlockGen)throw Error('Journal changed. Try again.');
 return {file,rows:snapshot.filter(r=>!r.deleted).length,media:media.size};
}
export async function restoreJournalBackup(file:Blob,confirmRestore:(summary:{rows:number;media:number;conflicts:number})=>boolean){
 if(!state.keys||restoring||deleting)throw Error('Open your journal first.');
 const own=state.keys,gen=unlockGen;
 const data=await decodeArchive(file,own); // authenticate everything before any write
 if(gen!==unlockGen)throw Error('Journal changed. Try again.');
 if(!confirmRestore({rows:data.rows.filter(r=>!r.deleted).length,media:data.media.size,conflicts:data.conflicts.length}))return null;
 restoring=true;
 try{
  if(running)await running;
  if(gen!==unlockGen)throw Error('Journal changed. Try again.');
  const prefix=own.pubkeyHex.slice(0,16)+':';
  // Existing live rows and tombstones always win. Never overwrite or resurrect existing IDs.
  const missing=data.rows.filter(r=>!r.deleted&&!rows[r.id]);
  const mediaIds=attachmentIds(own,missing);
  const conflictMedia=attachmentIds(own,data.conflicts);
  const blobs:[IDBValidKey,unknown][]=[];
  for(const id of new Set([...mediaIds,...conflictMedia])){
    if(!await get(prefix+'blob:'+id,idb))blobs.push([prefix+'blob:'+id,data.media.get(id)!]);
    if(gen!==unlockGen)throw Error('Journal changed. Try again.');
  }
  for(const r of data.conflicts)blobs.push([prefix+'conflict:'+r.id+':'+r.updated_at,r]);
  await setMany(blobs,idb);
  if(gen!==unlockGen)throw Error('Journal changed. Try again.');
  let restored=0;
  for(const r of missing){
   if(rows[r.id])continue;
   rows[r.id]={...r,server_seq:undefined};dirty.add(r.id);decryptRow(r);restored++;
   for(const id of attachmentIds(own,[r]))pendingBlobs.add(id);
  }
  await persist();publish();scheduleSync();
  return {restored,skipped:data.rows.length-restored};
 }finally{restoring=false;}
}
