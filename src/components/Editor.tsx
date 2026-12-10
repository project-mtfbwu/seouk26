import { useEffect, useRef, useState } from 'react';
import { addMedia, destroy, removeMedia, save } from '../lib/store';
import type { Attachment, Note } from '../lib/types';
import { newId } from '../lib/types';
import { dayLabel, timeLabel, noteTitle } from '../lib/format';
import { Composer } from './Composer';
import { VoiceBubble } from './VoiceBubble';
import { VideoCard } from './VideoCard';
import { Icon } from './Icon';

export const MOODS = ['😄', '🙂', '😐', '😕', '😢'];
const KIND_ICON = { note: 'note', task: 'checklist', journal: 'book' } as const;

export function Editor({ note, onRecordVideo, onClose }: { note: Note; onRecordVideo: (cb: (a: Attachment) => void) => void; onClose: () => void }) {
  // Local draft so typing is instant; saved (sealed + queued) after a short pause.
  const [draft, setDraft] = useState(note);
  const latest = useRef(note);
  const t = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [newTask, setNewTask] = useState('');
  const [tagInput, setTagInput] = useState('');

  const pending = useRef(false);
  // Take remote changes (another device synced) unless we have unsaved typing.
  useEffect(() => { if (!pending.current && note.updatedAt > latest.current.updatedAt) { setDraft(note); latest.current = note; } }, [note]);
  // Flush unsaved typing when the tab closes or the user switches notes (parent keys Editor by id).
  useEffect(() => () => { clearTimeout(t.current); if (pending.current) save(latest.current); }, []);

  function update(patch: Partial<Note>, immediate = false) {
    const next = { ...latest.current, ...patch };
    latest.current = next; setDraft(next);
    clearTimeout(t.current);
    pending.current = true;
    const commit = () => { pending.current = false; latest.current = save(latest.current); };
    if (immediate) commit(); else t.current = setTimeout(commit, 500);
  }
  const attach = (a: Attachment) => update({ attachments: [...latest.current.attachments, a] }, true);
  async function detach(a: Attachment) {
    if (!confirm(`Delete this ${a.kind === 'audio' ? 'voice note' : 'video'}? This cannot be undone.`)) return;
    update({ attachments: latest.current.attachments.filter((x) => x.blobId !== a.blobId) }, true);
    await removeMedia(a.blobId);
  }

  const done = draft.tasks.filter((x) => x.done).length;
  return (
    <div className="editor" data-kind={draft.kind}>
      <div className="breadcrumbs">
        <Icon name={KIND_ICON[draft.kind]} className={`kind-${draft.kind}`} />
        <span>{draft.kind === 'task' ? 'Tasks' : draft.kind === 'journal' ? 'Journal' : 'Notes'}</span>
        <Icon name="chevron-right" />
        <span className="crumb-title">{noteTitle(draft)}</span>
        <span className="spacer" />
        <button className="icon-btn" onClick={() => update({ starred: !draft.starred }, true)} aria-pressed={draft.starred} title={draft.starred ? 'Unstar' : 'Star'}>
          <Icon name={draft.starred ? 'star-full' : 'star-empty'} />
        </button>
        {draft.trashed ? (
          <>
            <button className="icon-btn" onClick={() => update({ trashed: false }, true)} title="Restore"><Icon name="discard" /></button>
            <button className="icon-btn danger" title="Delete forever" onClick={async () => { if (confirm('Delete forever? Its voice notes and videos are erased too.')) { onClose(); await destroy(draft.id); } }}><Icon name="trash" /></button>
          </>
        ) : (
          <button className="icon-btn" onClick={() => { update({ trashed: true }, true); onClose(); }} title="Move to trash"><Icon name="trash" /></button>
        )}
      </div>

      <div className="editor-scroll">
        {draft.trashed && <div className="banner"><Icon name="info" /> This item is in the trash.</div>}
        <input className="title-input" value={draft.title} placeholder={draft.kind === 'task' ? 'Task list name' : draft.kind === 'journal' ? dayLabel(draft.createdAt) : 'Title'}
          onChange={(e) => update({ title: e.target.value })} aria-label="Title" />
        <div className="meta">
          <span className={`kind-chip kind-${draft.kind}`}>{draft.kind}</span>
          <span className="date mono">{dayLabel(draft.createdAt)} · {timeLabel(draft.createdAt)}</span>
          {draft.kind === 'task' && draft.tasks.length > 0 && <span className="mono date">{done}/{draft.tasks.length} done</span>}
          {draft.kind === 'journal' && (
            <span className="moods" role="radiogroup" aria-label="Mood">
              {MOODS.map((m) => <button key={m} role="radio" aria-checked={draft.mood === m} className={draft.mood === m ? 'on' : ''} onClick={() => update({ mood: draft.mood === m ? undefined : m }, true)}>{m}</button>)}
            </span>
          )}
          {draft.tags.map((tag) => (
            <button key={tag} className="tag" onClick={() => update({ tags: draft.tags.filter((x) => x !== tag) }, true)} title="Remove tag">#{tag} <Icon name="close" /></button>
          ))}
          <input className="tag-input" value={tagInput} placeholder="+ tag" aria-label="Add tag" onChange={(e) => setTagInput(e.target.value.replace(/\s/g, ''))}
            onKeyDown={(e) => { if (e.key === 'Enter' && tagInput) { update({ tags: [...new Set([...draft.tags, tagInput.replace(/^#/, '')])] }, true); setTagInput(''); } }} />
        </div>

        {draft.kind === 'task' && (
          <ul className="tasks">
            {draft.tasks.map((task) => (
              <li key={task.id} className={task.done ? 'done' : ''}>
                <button className="check-btn" role="checkbox" aria-checked={task.done} onClick={() => update({ tasks: draft.tasks.map((x) => x.id === task.id ? { ...x, done: !x.done } : x) }, true)}>
                  <Icon name={task.done ? 'pass-filled' : 'circle-large'} />
                </button>
                <input value={task.text} aria-label="Task" onChange={(e) => update({ tasks: draft.tasks.map((x) => x.id === task.id ? { ...x, text: e.target.value } : x) })} />
                <button className="icon-btn ghost" onClick={() => update({ tasks: draft.tasks.filter((x) => x.id !== task.id) }, true)} aria-label="Remove task"><Icon name="close" /></button>
              </li>
            ))}
            <li className="add">
              <Icon name="add" />
              <input value={newTask} placeholder="Add a task and press Enter" aria-label="New task" onChange={(e) => setNewTask(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && newTask.trim()) { update({ tasks: [...draft.tasks, { id: newId('t'), text: newTask.trim(), done: false }] }, true); setNewTask(''); } }} />
            </li>
          </ul>
        )}

        <textarea className="body-input" value={draft.body} aria-label="Body"
          placeholder={draft.kind === 'task' ? 'Notes about this list…' : draft.kind === 'journal' ? 'How was today?' : 'Start writing…'}
          onChange={(e) => update({ body: e.target.value })} />

        {draft.attachments.length > 0 && (
          <div className="attachments">
            <div className="section-label">Recordings</div>
            {draft.attachments.map((a) => (
              <div key={a.blobId} className="attachment">
                {a.kind === 'audio' ? <VoiceBubble a={a} /> : <VideoCard a={a} />}
                <div className="attachment-foot">
                  <span className="mono muted">{timeLabel(a.createdAt)}</span>
                  <button className="icon-btn ghost" onClick={() => void detach(a)} aria-label="Delete recording"><Icon name="trash" /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <Composer
        onVoice={async (take) => attach(await addMedia(take.blob, { kind: 'audio', mime: take.mime, duration: take.duration, peaks: take.peaks }))}
        onVideo={() => onRecordVideo(attach)} />
    </div>
  );
}
