import { useEffect, useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, Circle, CornerDownLeft, FileText, Folder, Hash, ListChecks, Mic, Search, Video } from 'lucide-react';
import type { Note } from '../lib/types';
import { noteTitle, relLabel } from '../lib/format';
import { fold, search } from '../lib/search';
import { flatTree, folderPath, folderTree } from '../lib/groups';
import { go } from '../lib/router';
import { tagCounts } from '../lib/tags';

/** The words of an entry worth previewing: body without its title line, else transcript, else its tasks. */
function previewText(n: Note): string {
  const lines = n.body.split('\n').map((l) => l.trim()).filter(Boolean);
  const body = (n.title.trim() || n.kind !== 'note' ? lines : lines.slice(1)).join(' ');
  if (body && (n.title.trim() || n.kind !== 'journal')) return body;
  const said = n.attachments.map((a) => a.transcript?.text ?? '').filter(Boolean).join(' ');
  return [body, said].filter(Boolean).join(' ') || n.tasks.map((t) => t.text).join(' · ');
}
/** A short window of text around the first searched word, so you can see why it matched. */
function around(text: string, term: string, n = 110): string {
  const w = term.split(/\s+/).find(Boolean);
  const at = w ? fold(text).indexOf(fold(w)) : -1;
  if (at < 40) return text.length > n ? text.slice(0, n - 1) + '…' : text;
  const from = Math.max(0, at - 30);
  return '…' + text.slice(from, from + n - 1) + (from + n - 1 < text.length ? '…' : '');
}
/** Bold the searched words (Google-style). */
function Marked({ text, term }: { text: string; term: string }) {
  const words = term.split(/\s+/).filter((w) => w.length > 1).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${words.join('|')})`, 'gi'));
  return <>{parts.map((p, k) => (k % 2 ? <mark key={k}>{p}</mark> : p))}</>;
}
const kindLabel = (n: Note) => n.kind === 'task' ? 'Tasks' : n.kind === 'note' ? 'Note' : n.attachments[0]?.kind === 'audio' ? 'Voice note' : n.attachments[0]?.kind === 'video' ? 'Video' : 'Journal';
const fmtLen = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/** Right-hand preview of the highlighted entry (Raycast / Spotlight style). */
function Preview({ n, term }: { n: Note; term: string }) {
  const a = n.attachments[0];
  const t0 = previewText(n);
  const title = noteTitle(n);
  const text = t0.trim() === title || (t0.startsWith(title) && t0.length - title.length < 3) ? '' : t0; // don't say it twice
  const d = new Date(n.kind === 'journal' ? n.createdAt : n.updatedAt);
  return (
    <aside className="pal-preview" aria-label="Preview">
      {a?.thumb ? <div className="pal-thumb"><img src={a.thumb} alt="" /><span><Video aria-hidden /> {fmtLen(a.duration)}</span></div>
        : a?.kind === 'audio' ? <div className="pal-wave" aria-hidden>{(a.peaks ?? []).filter((_, k) => k % 2 === 0).slice(0, 32).map((v, k) => <i key={k} style={{ height: `${Math.max(12, v * 100)}%` }} />)}<span><Mic /> {fmtLen(a.duration)}</span></div>
        : null}
      <div className="pal-pv-meta">{kindLabel(n)} · {d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}, {d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}{n.mood ? ` · ${n.mood}` : ''}</div>
      <h3><Marked text={noteTitle(n)} term={term} /></h3>
      {text && <p><Marked text={text.length > 420 ? text.slice(0, 419) + '…' : text} term={term} /></p>}
      {n.tasks.length > 0 && (
        <ul className="pal-pv-tasks">
          {n.tasks.slice(0, 6).map((t) => <li key={t.id} className={t.done ? 'done' : ''}>{t.done ? <CheckCircle2 aria-label="Done" /> : <Circle aria-label="Not done" />}<span>{t.text}</span></li>)}
          {n.tasks.length > 6 && <li className="more">+{n.tasks.length - 6} more</li>}
        </ul>
      )}
      {n.tags.length > 0 && <div className="pal-pv-tags">{n.tags.slice(0, 6).map((t) => <span key={t}>#{t}</span>)}</div>}
    </aside>
  );
}

export interface Command { id: string; label: string; icon: React.ReactNode; keys?: string; run: () => void }

/**
 * Linear/Raycast-style ⌘K: one box for jumping to items and running commands.
 * Prefixes (Linear/VS Code): `>` commands only, `#` tags, `/` folders.
 */
export function Palette({ notes, folders, commands, onOpen, onTag, onClose }: {
  notes: Note[]; folders: Note[]; commands: Command[]; onOpen: (id: string) => void; onTag: (tag: string) => void; onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const mode = q.startsWith('>') ? 'cmd' : q.startsWith('#') && !q.includes(' ') ? 'tag' : q.startsWith('/') ? 'folder' : 'all';
  const items = useMemo(() => {
    const term = (mode === 'cmd' ? q.slice(1) : q).trim().toLowerCase();
    const cmds = commands.filter((c) => term.split(/\s+/).every((w) => c.label.toLowerCase().includes(w)))
      .map((c) => ({ key: c.id, icon: c.icon, label: c.label, hint: c.keys ?? '', group: 'Commands', run: c.run }));
    if (mode === 'cmd') return cmds;
    if (mode === 'tag') {
      const t = q.slice(1).toLowerCase();
      return tagCounts(notes).filter(([x]) => x.startsWith(t)).slice(0, 30)
        .map(([x, c]) => ({ key: '#' + x, icon: <Hash />, label: '#' + x, hint: `${c}`, group: 'Tags', run: () => onTag(x) }));
    }
    if (mode === 'folder') {
      const t = fold(q.slice(1).trim());
      return flatTree(folderTree(folders)).filter(({ folder }) => fold(folderPath(folder.id, folders)).includes(t)).slice(0, 30)
        .map(({ folder }) => ({ key: folder.id, icon: <Folder />, label: folderPath(folder.id, folders), hint: '', group: 'Folders', run: () => go({ name: 'folder', id: folder.id }) }));
    }
    const ctx = { folderName: (id: string) => folderPath(id, folders) || undefined };
    const found = term ? search(notes, q, ctx) : notes.filter((n) => !n.trashed && !n.archived).sort((a, b) => b.updatedAt - a.updatedAt);
    return [
      ...(term ? cmds.slice(0, 4) : cmds),
      ...found.slice(0, 30).map((n) => ({
        key: n.id, icon: n.kind === 'task' ? <ListChecks /> : n.kind === 'journal' ? <BookOpen /> : <FileText />,
        label: noteTitle(n), hint: relLabel(n.updatedAt), group: term ? 'Items' : 'Recent', run: () => onOpen(n.id),
        note: n, sub: around(previewText(n), term) || kindLabel(n),
      })),
    ];
  }, [q, mode, notes, folders, commands, onOpen, onTag]);
  useEffect(() => setI(0), [q]);
  const term = (mode === 'all' ? q : '').trim();
  const cur = items[i] as (typeof items)[number] & { note?: Note; sub?: string } | undefined;
  let lastGroup = '';
  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className={`palette${mode === 'all' ? ' has-preview' : ''}`} role="dialog" aria-label="Command menu" onMouseDown={(e) => e.stopPropagation()}>
        <label className="pal-input"><Search />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Jump to anything · > commands · # tags · / folders" aria-label="Command menu"
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(items.length - 1, x + 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
              else if (e.key === 'Enter' && items[i]) { items[i].run(); onClose(); }
            }} />
          <kbd>esc</kbd>
        </label>
        <div className="pal-body">
        <ul className="pal-list" role="listbox" aria-label="Results">
          {items.map((it, idx) => {
            const head = it.group !== lastGroup ? (lastGroup = it.group) : null;
            const x = it as typeof it & { note?: Note; sub?: string };
            return (
              <li key={it.key} role="presentation">
                {head && <div className="pal-group">{head}</div>}
                <div role="option" aria-selected={idx === i} className={`pal-item ${idx === i ? 'on' : ''}`} onMouseMove={() => setI(idx)} onClick={() => { it.run(); onClose(); }}>
                  {x.note?.attachments[0]?.thumb ? <img className="pal-mini" src={x.note.attachments[0].thumb} alt="" /> : it.icon}
                  {x.sub !== undefined
                    ? <span className="pal-two"><b><Marked text={it.label} term={term} /></b><em><Marked text={x.sub} term={term} /></em></span>
                    : <span>{it.label}</span>}
                  <small>{x.note?.mood ? `${x.note.mood} ` : ''}{it.hint}</small>{idx === i && <CornerDownLeft className="enter" />}
                </div>
              </li>
            );
          })}
          {!items.length && <li className="pal-empty">No results</li>}
        </ul>
        {mode === 'all' && (cur?.note ? <Preview n={cur.note} term={term} /> : <aside className="pal-preview empty" aria-hidden><Search /><p>Move through the results to see a preview.</p></aside>)}
        </div>
      </div>
    </div>
  );
}
