export type Kind = 'note' | 'task' | 'journal';
/** Row kinds; a folder is stored and synced like a note but never listed as one. */
export type RowKind = Kind | 'folder';

/** Speech-to-text for one recording (Workers AI Whisper). Encrypted inside the note like everything else. */
export interface Transcript {
  text: string;
  /** language Whisper detected, ISO 639-1 */
  lang?: string;
  /** sentences with start/end seconds, for tap-to-seek */
  segments?: { s: number; e: number; t: string }[];
  model: string;
  at: number;
}

/** AI reading of the whole item (text + transcripts): English translation and mood. */
export interface Analysis {
  /** hash of the text that was analysed; a different hash means it is stale */
  hash: string;
  lang?: string;
  /** English translation, or absent when the text is already English */
  en?: string;
  /** 1 very low … 5 very good; absent when no feeling is expressed */
  mood?: number;
  model: string;
  at: number;
}

export interface Attachment {
  blobId: string;
  kind: 'audio' | 'video';
  mime: string;
  /** seconds; MediaRecorder WebM files carry no duration header, so we keep our own */
  duration: number;
  size: number;
  /** 0..1 loudness bars for the voice-note waveform */
  peaks?: number[];
  /** small JPEG data URL for video cards */
  thumb?: string;
  createdAt: number;
  transcript?: Transcript;
}

export interface TaskItem {
  id: string; text: string; done: boolean;
  /** due day, YYYY-MM-DD (phase 3) */
  due?: string;
  /** when it was ticked, ms (AI phase); older ticks have none */
  doneAt?: number;
  /** due time HH:MM (needs due) */
  time?: string;
  /** longer text under the title (Google Tasks "details") */
  details?: string;
  starred?: boolean;
  repeat?: import('./tasks').TaskRepeat;
  /** minutes before the due time to notify; undefined = no notification */
  notify?: number;
  /** a subtask's parent task id (one level, as in Google Tasks) */
  parentId?: string;
}

/** The decrypted shape. Every field here is inside the ciphertext; the server sees none of it. */
export interface Note {
  id: string;
  kind: Kind;
  /** folders only: the parent folder */
  parentId?: string;
  title: string;
  body: string;
  tasks: TaskItem[];
  attachments: Attachment[];
  tags: string[];
  mood?: string;
  starred: boolean;
  trashed: boolean;
  /** calendar day for notes and task lists, YYYY-MM-DD; a journal entry's day is its createdAt */
  date?: string;
  folderId?: string;
  pinned?: boolean;
  archived?: boolean;
  ai?: Analysis;
  /** share links made from this entry; the key lives here (encrypted) so any of your devices can copy or revoke them */
  shares?: ShareLink[];
  createdAt: number;
  updatedAt: number;
}

/** One public link to a copy of an entry, encrypted under its own key (the part after # in the URL). */
export interface ShareLink {
  id: string;
  /** base64url 32-byte key */
  key: string;
  createdAt: number;
  expiresAt: number | null;
  preview: boolean;
}

/** The stored shape: what IndexedDB and D1 hold. */
export interface Row {
  id: string;
  ciphertext: string;
  nonce: string;
  deleted: number;
  updated_at: number;
  server_seq?: number;
}

export const newId = (prefix = '') => {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return prefix + Array.from(b, (x) => x.toString(36).padStart(2, '0')).join('').slice(0, 20);
};
