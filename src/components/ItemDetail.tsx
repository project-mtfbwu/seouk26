import { useEffect, useMemo, useRef, useState } from 'react';
import { NoteBody } from './NoteBody';
import { Check, MoreHorizontal, Plus, RotateCcw, Star, Trash2, X, Link2, Users } from 'lucide-react';
import { addMedia, destroy, getNote, mergeMachine, removeMedia, save, useStore } from '../lib/store';
import { inlineTags, normTag, tagCounts } from '../lib/tags';
import { useSavedTags } from '../lib/savedTags';
import { MOODS, isYmd, today, withDay, ymd } from '../lib/calendar';
import { dayTitle, shortDay } from './Calendar';
import { Archive, ArchiveRestore, CalendarDays, Folder, FolderInput, Pin, PinOff } from 'lucide-react';
import { folderPath } from '../lib/groups';
import { FolderPicker } from './Folders';
import { ShareLinkSheet } from './ShareLinkSheet';
import { getState } from '../lib/store';
const currentFolders = () => getState().folders;
import type { Attachment, Note } from '../lib/types';
import { newId } from '../lib/types';
import { dayLabel, timeLabel } from '../lib/format';
import { back, go } from '../lib/router';
import { toast } from '../lib/ui';
import { Composer } from './Composer';
import { Header } from './Header';
import { VoiceNote } from './VoiceNote';
import { VideoMedia } from './VideoMedia';
import { Translation } from './Transcript';
import { TranscriptToggle } from './Feed';

export { MOODS };
const TITLE = { note: 'Note', task: 'Reminders', journal: 'Entry' } as const;

/**
 * Detail screen. Notes follow Apple Notes / Bear (full-bleed title and body,
 * no chrome); task lists follow Apple Reminders (round checkboxes, inline
 * "New Reminder" row, completed items tucked away); journal entries add a mood.
 */
export function ItemDetail({ note, onRecordVideo }: { note: Note; onRecordVideo: (cb: (a: Attachment) => void) => void }) {
  const [draft, setDraft] = useState(note);
  const latest = useRef(note);
  const pending = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [newTask, setNewTask] = useState('');
  const [showDone, setShowDone] = useState(false);
  const [justDone, setJustDone] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [picker, setPicker] = useState(false);
  const [linkSheet, setLinkSheet] = useState(false);
  const folders = useStore((st) => st.folders);
  const folderName = draft.folderId ? folderPath(draft.folderId, folders) : '';
  const everyNote = useStore((st) => st.notes);
  const stored = draft.tags.map(normTag);
  const textTags = [...new Set([...inlineTags(draft.body), ...inlineTags(draft.title), ...draft.tasks.flatMap((t) => inlineTags(t.text))])].filter((t) => !stored.includes(t));
  const savedTags = useSavedTags();
  const suggest = useMemo(() => [...new Set([...tagCounts(everyNote).map(([t]) => t), ...savedTags])].filter((t) => !stored.includes(t)).slice(0, 50), [everyNote, stored.join(), savedTags]);
  const quick = suggest.filter((t) => !textTags.includes(t)).slice(0, 8);

  // Take changes synced from another device unless we have unsaved typing.
  // Transcripts and AI results arrive as silent edits; fold them in even while typing.
  useEffect(() => {
    if (!pending.current && note.updatedAt > latest.current.updatedAt) { setDraft(note); latest.current = note; return; }
    const merged = mergeMachine(latest.current, note);
    if (merged !== latest.current) { latest.current = merged; setDraft(merged); }
  }, [note]);
  useEffect(() => () => { clearTimeout(timer.current); if (pending.current) save(mergeMachine(latest.current, getNote(latest.current.id))); }, []);

  const bodyFocus = useRef<(() => void) | null>(null);
  // Notes have no title box: the first line is the title (Bear, Apple Notes). An older note with
  // a separate title gets it moved to its first line, once. A new, empty note opens ready to type.
  useEffect(() => {
    const n = latest.current; if (n.kind !== 'note') return;
    if (n.title.trim()) update({ title: '', body: n.body.trim() ? `${n.title.trim()}\n${n.body}` : n.title.trim() }, true);
    else if (!n.body.trim() && !n.attachments.length) requestAnimationFrame(() => bodyFocus.current?.());
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  function update(patch: Partial<Note>, now = false) {
    const next = { ...latest.current, ...patch };
    latest.current = next; setDraft(next);
    clearTimeout(timer.current);
    pending.current = true;
    const commit = () => { pending.current = false; latest.current = save(mergeMachine(latest.current, getNote(latest.current.id))); };
    if (now) commit(); else timer.current = setTimeout(commit, 450);
  }
  const attach = (a: Attachment) => { update({ attachments: [...latest.current.attachments, a] }, true); toast(a.kind === 'audio' ? 'Voice note added' : 'Video added'); };
  async function detach(a: Attachment) {
    if (!confirm(`Delete this ${a.kind === 'audio' ? 'voice note' : 'video'}? This can't be undone.`)) return;
    update({ attachments: latest.current.attachments.filter((x) => x.blobId !== a.blobId) }, true);
    await removeMedia(a.blobId);
  }
  function toggleTask(id: string) {
    const t = draft.tasks.find((x) => x.id === id)!;
    if (!t.done) { // Reminders: the circle fills, then the row slides away a beat later
      setJustDone((s) => new Set(s).add(id));
      setTimeout(() => setJustDone((s) => { const n = new Set(s); n.delete(id); return n; }), 900);
      navigator.vibrate?.(10);
    }
    update({ tasks: draft.tasks.map((x) => x.id === id ? { ...x, done: !x.done, doneAt: x.done ? undefined : Date.now() } : x) }, true);
  }
  function archive() {
    if (draft.archived) { update({ archived: false }, true); toast('Back in your lists'); return; }
    update({ archived: true }, true);
    toast('Archived', { label: 'Undo', run: () => save({ ...latest.current, archived: false }) });
    back(fallback);
  }
  function trash() {
    update({ trashed: true }, true);
    toast('Moved to trash', { label: 'Undo', run: () => save({ ...latest.current, trashed: false }) });
    back({ name: draft.kind === 'note' ? 'notes' : draft.kind === 'task' ? 'tasks' : 'journal' });
  }

  const open = draft.tasks.filter((t) => !t.done || justDone.has(t.id));
  const done = draft.tasks.filter((t) => t.done && !justDone.has(t.id));
  const fallback = draft.kind === 'note' ? { name: 'notes' as const } : draft.kind === 'task' ? { name: 'tasks' as const } : { name: 'journal' as const };

  return (
    <section className={`view detail detail-${draft.kind}`}>
      <Header title={TITLE[draft.kind]} sub={`${dayLabel(draft.createdAt)} · ${timeLabel(draft.createdAt)}`} onBack={() => back(fallback)}
        right={<>
          {draft.attachments.length > 0 && <TranscriptToggle />}
          <button className={`icon-btn ${draft.starred ? 'starred' : ''}`} onClick={() => update({ starred: !draft.starred }, true)} aria-label={draft.starred ? 'Unstar' : 'Star'} aria-pressed={draft.starred}>
            <Star fill={draft.starred ? 'currentColor' : 'none'} />
          </button>
          <div className="menu-wrap">
            <button className="icon-btn" onClick={() => setMenu(!menu)} aria-label="More" aria-expanded={menu}><MoreHorizontal /></button>
            {menu && (
              <div className="menu" role="menu" onClick={() => setMenu(false)}>
                {draft.trashed ? (
                  <>
                    <button role="menuitem" onClick={() => update({ trashed: false }, true)}><RotateCcw /> Restore</button>
                    <button role="menuitem" className="danger" onClick={async () => { if (confirm('Delete forever? Its voice notes and videos are erased too.')) { back(fallback); await destroy(draft.id); toast('Deleted forever'); } }}><Trash2 /> Delete forever</button>
                  </>
                ) : <>
                  <button role="menuitem" onClick={() => update({ pinned: !draft.pinned }, true)}>{draft.pinned ? <PinOff /> : <Pin />} {draft.pinned ? 'Unpin' : 'Pin'}</button>
                  <button role="menuitem" onClick={() => setLinkSheet(true)}><Link2 /> Share link…</button>
                  <button role="menuitem" onClick={() => go({ name: 'community', view: 'compose', id: draft.id })}><Users /> Share to community…</button>
                  <button role="menuitem" onClick={() => setPicker(true)}><FolderInput /> Move to folder…</button>
                  <button role="menuitem" onClick={archive}>{draft.archived ? <ArchiveRestore /> : <Archive />} {draft.archived ? 'Unarchive' : 'Archive'}</button>
                  <button role="menuitem" className="danger" onClick={trash}><Trash2 /> Move to trash</button>
                </>}
              </div>
            )}
          </div>
        </>} />

      <div className="detail-scroll">
        {draft.trashed && <div className="notice">This is in the trash. Restore it from the ⋯ menu.</div>}
        {draft.archived && !draft.trashed && <div className="notice">Archived · hidden from your lists. <button className="link-btn" onClick={archive}>Unarchive</button></div>}
        {draft.kind !== 'note' && <input className="d-title" value={draft.title} aria-label="Title"
          placeholder={draft.kind === 'task' ? 'List name' : draft.kind === 'journal' ? 'Title (optional)' : 'Title'}
          onChange={(e) => update({ title: e.target.value })}
          onKeyDown={(e) => { if (e.key === 'Enter' && draft.kind === 'note' && !e.nativeEvent.isComposing) { e.preventDefault(); bodyFocus.current?.(); } }} />}

        <div className="d-when">
          {folderName && <a className="date-chip folder-chip" href={`#/folder/${draft.folderId}`}><Folder /><span>{folderName}</span></a>}
          {draft.kind === 'journal' ? (
            <DateChip label={`${dayTitle(ymd(draft.createdAt))} · ${timeLabel(draft.createdAt)}`} value={ymd(draft.createdAt)} aria="Entry date"
              onChange={(d) => d && update({ createdAt: withDay(draft.createdAt, d) }, true)} />
          ) : (
            <DateChip label={isYmd(draft.date) ? dayTitle(draft.date) : 'Add date'} value={draft.date ?? ''} aria="Date" muted={!isYmd(draft.date)}
              onChange={(d) => update({ date: d || undefined }, true)} onClear={isYmd(draft.date) ? () => update({ date: undefined }, true) : undefined} />
          )}
        </div>

        {draft.kind === 'journal' && (
          <div className="moods" role="radiogroup" aria-label="Mood">
            {MOODS.map((m) => <button key={m} role="radio" aria-checked={draft.mood === m} className={draft.mood === m ? 'on' : ''} onClick={() => update({ mood: draft.mood === m ? undefined : m }, true)}>{m}</button>)}
          </div>
        )}

        {draft.kind === 'task' && (
          <ul className="reminders">
            {open.map((t) => (
              <li key={t.id} className={`${t.done ? 'done' : ''} ${justDone.has(t.id) ? 'leaving' : ''}`}>
                <button className="rm-check" role="checkbox" aria-checked={t.done} aria-label={t.text} onClick={() => toggleTask(t.id)}><Check /></button>
                <input value={t.text} aria-label="Reminder" onChange={(e) => update({ tasks: draft.tasks.map((x) => x.id === t.id ? { ...x, text: e.target.value } : x) })} />
                <DueButton due={t.due} onChange={(due) => update({ tasks: draft.tasks.map((x) => x.id === t.id ? { ...x, due } : x) }, true)} />
                <button className="rm-del" onClick={() => update({ tasks: draft.tasks.filter((x) => x.id !== t.id) }, true)} aria-label="Delete reminder"><X /></button>
              </li>
            ))}
            <li className="rm-new">
              <span className="rm-plus"><Plus /></span>
              <input value={newTask} placeholder="New Reminder" aria-label="New reminder" onChange={(e) => setNewTask(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && newTask.trim()) { update({ tasks: [...draft.tasks, { id: newId('t'), text: newTask.trim(), done: false }] }, true); setNewTask(''); } }} />
            </li>
            {done.length > 0 && (
              <li className="rm-toggle"><button onClick={() => setShowDone(!showDone)}>{showDone ? 'Hide' : 'Show'} completed ({done.length})</button></li>
            )}
            {showDone && done.map((t) => (
              <li key={t.id} className="done">
                <button className="rm-check" role="checkbox" aria-checked aria-label={t.text} onClick={() => toggleTask(t.id)}><Check /></button>
                <input value={t.text} aria-label="Reminder" readOnly />
                <button className="rm-del" onClick={() => update({ tasks: draft.tasks.filter((x) => x.id !== t.id) }, true)} aria-label="Delete reminder"><X /></button>
              </li>
            ))}
          </ul>
        )}

        {draft.kind === 'note'
          ? <NoteBody titleLine body={draft.body} placeholder="Start writing" focusRef={bodyFocus} onChange={(body) => update({ body })} />
          : <textarea className="d-body" value={draft.body} aria-label="Body"
              placeholder={draft.kind === 'task' ? 'Notes' : 'How was today?'}
              onChange={(e) => update({ body: e.target.value })} />}

        <Translation n={draft} offer />

        {draft.attachments.length > 0 && (
          <div className="d-media">
            {draft.attachments.map((a) => (
              <div key={a.blobId} className="d-media-item">
                {a.kind === 'audio' ? <VoiceNote a={a} /> : <VideoMedia a={a} n={draft} />}
                <div className="d-media-meta"><span>{timeLabel(a.createdAt)}</span><button onClick={() => void detach(a)} aria-label="Delete recording"><Trash2 /></button></div>
              </div>
            ))}
          </div>
        )}

        <div className="d-tags">
          {draft.tags.map((t) => (
            <span key={t} className="tag">
              <a href={`#/tag/${encodeURIComponent(normTag(t))}`}>#{t}</a>
              <button onClick={() => update({ tags: draft.tags.filter((x) => x !== t) }, true)} aria-label={`Remove tag ${t}`}><X /></button>
            </span>
          ))}
          {textTags.map((t) => <a key={t} className="tag from-text" href={`#/tag/${encodeURIComponent(t)}`} title="Tagged in the text">#{t}</a>)}
          <input value={tagInput} placeholder="Add tag" aria-label="Add tag" list="sk-tag-list" onChange={(e) => setTagInput(e.target.value.replace(/\s/g, ''))}
            onKeyDown={(e) => { if (e.key === 'Enter' && normTag(tagInput)) { update({ tags: [...new Set([...draft.tags, normTag(tagInput)])] }, true); setTagInput(''); } }} />
          <datalist id="sk-tag-list">{suggest.map((t) => <option key={t} value={t} />)}</datalist>
        </div>
        {quick.length > 0 && (
          <div className="d-quick" aria-label="Add one of your tags">
            {quick.map((t) => <button key={t} className="chip" onClick={() => update({ tags: [...new Set([...draft.tags, t])] }, true)} aria-label={`Add tag ${t}`}>+ #{t}</button>)}
            <a className="chip ghost" href="#/tags">Manage tags</a>
          </div>
        )}
      </div>

      {linkSheet && <ShareLinkSheet note={draft} onClose={() => setLinkSheet(false)} />}
      {picker && <FolderPicker current={draft.folderId} onClose={() => setPicker(false)}
        onPick={(id) => { setPicker(false); update({ folderId: id }, true); toast(id ? `Moved to ${folderPath(id, currentFolders())}` : 'Removed from folder'); }} />}
      <div className="detail-composer">
        <Composer placeholder="Hold the mic to add a voice note"
          onVoice={async (take) => attach(await addMedia(take.blob, { kind: 'audio', mime: take.mime, duration: take.duration, peaks: take.peaks }))}
          onVideo={() => onRecordVideo(attach)} />
      </div>
    </section>
  );
}

/** A chip that opens the native date picker (a transparent date input sits on top of it). */
function DateChip({ label, value, aria, onChange, onClear, muted }: { label: string; value: string; aria: string; onChange: (d: string) => void; onClear?: () => void; muted?: boolean }) {
  return (
    <span className={`date-chip ${muted ? 'muted' : ''}`}>
      <CalendarDays />
      <span>{label}</span>
      <input type="date" value={value} aria-label={aria} onChange={(e) => onChange(e.target.value)} />
      {onClear && <button onClick={onClear} aria-label={`Clear ${aria.toLowerCase()}`}><X /></button>}
    </span>
  );
}

/** Apple Reminders: a small calendar button per reminder; once set, "Due …" (amber when overdue). */
function DueButton({ due, onChange }: { due?: string; onChange: (d: string | undefined) => void }) {
  const late = isYmd(due) && due < today();
  return (
    <span className={`due-btn ${isYmd(due) ? 'set' : ''} ${late ? 'late' : ''}`}>
      {isYmd(due) ? <span>{shortDay(due)}</span> : <CalendarDays />}
      <input type="date" value={due ?? ''} aria-label="Due date" onChange={(e) => onChange(e.target.value || undefined)} />
    </span>
  );
}

