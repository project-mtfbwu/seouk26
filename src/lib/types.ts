export type Kind = 'note' | 'task' | 'journal';
/** Row kinds; a folder is stored and synced like a note but never listed as one. */
export type RowKind = Kind | 'folder';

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
}

export interface TaskItem {
  id: string; text: string; done: boolean;
  /** due day, YYYY-MM-DD (phase 3) */
  due?: string;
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
  createdAt: number;
  updatedAt: number;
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
