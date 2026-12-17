/** Speak instead of type: record, send to Workers AI, get clean text (or a list of tasks) back. */
import { api } from './api';
import { aiSettings } from './ai';
import { getState } from './store';

export async function dictate(blob: Blob, sec: number, mode: 'text' | 'tasks') {
  const keys = getState().keys;
  if (!keys) throw new Error('Your journal is locked');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return api.dictate(keys, bytes, sec, aiSettings().spoken, mode);
}
