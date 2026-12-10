import { useMemo, useState } from 'react';
import { CheckCircle2, FileText, ListChecks, Plus, Search as SearchIcon, X } from 'lucide-react';
import type { Note } from '../lib/types';
import { createNote } from '../lib/store';
import { go } from '../lib/router';
import { noteTitle, relLabel } from '../lib/format';
import { EntryCard } from './EntryCard';
import { Header } from './Header';

type NotesFilter = 'all' | 'starred' | 'trash';

export function NotesView({ notes, filter = 'all' }: { notes: Note[]; filter?: NotesFilter }) {
  const list = useMemo(() => notes.filter((n) => filter === 'trash' ? n.trashed : !n.trashed && n.kind === 'note' && (filter === 'all' || n.starred))
    .sort((a, b) => b.updatedAt - a.updatedAt), [notes, filter]);
  return (
    <section className="view">
      <Header title="Notes" tab={filter} onTab={(f) => go({ name: 'notes', filter: f }, true)}
        tabs={[{ id: 'all', label: 'All' }, { id: 'starred', label: 'Starred' }, { id: 'trash', label: 'Trash' }]}
        right={<button className="pill-btn" onClick={() => go({ name: 'item', id: createNote('note').id })}><Plus /> New</button>} />
      <div className="feed-list">
        {list.map((n) => <EntryCard key={n.id} n={n} compact onOpen={() => go({ name: 'item', id: n.id })} />)}
        {!list.length && (
          <div className="empty"><FileText />
            <h2>{filter === 'trash' ? 'Trash is empty' : filter === 'starred' ? 'Nothing starred yet' : 'No notes yet'}</h2>
            <p>{filter === 'all' ? 'Notes are encrypted on this device before they sync.' : 'Tap the star on any note to keep it here.'}</p>
            {filter === 'all' && <button className="pill-btn big" onClick={() => go({ name: 'item', id: createNote('note').id })}>Write a note</button>}
          </div>
        )}
      </div>
    </section>
  );
}

/** Apple Reminders' home: list tiles with a count and a progress ring. */
export function TasksView({ notes }: { notes: Note[] }) {
  const lists = notes.filter((n) => n.kind === 'task' && !n.trashed).sort((a, b) => b.updatedAt - a.updatedAt);
  const openCount = lists.reduce((s, n) => s + n.tasks.filter((t) => !t.done).length, 0);
  const doneCount = lists.reduce((s, n) => s + n.tasks.filter((t) => t.done).length, 0);
  return (
    <section className="view">
      <Header title="Tasks" sub={`${openCount} open · ${doneCount} done`}
        right={<button className="pill-btn" onClick={() => go({ name: 'item', id: createNote('task').id })}><Plus /> New list</button>} />
      <div className="rm-grid">
        {lists.map((n) => {
          const total = n.tasks.length, done = n.tasks.filter((t) => t.done).length;
          const p = total ? done / total : 0;
          return (
            <button key={n.id} className="rm-tile" onClick={() => go({ name: 'item', id: n.id })}>
              <span className="ring" style={{ ['--p' as string]: p }} aria-hidden>{p === 1 ? <CheckCircle2 /> : <ListChecks />}</span>
              <span className="rm-count">{total - done}</span>
              <span className="rm-name">{noteTitle(n)}</span>
              <span className="rm-sub">{total ? `${done} of ${total} done` : 'Empty'} · {relLabel(n.updatedAt)}</span>
            </button>
          );
        })}
        <button className="rm-tile add" onClick={() => go({ name: 'item', id: createNote('task').id })}><Plus /><span className="rm-name">New list</span></button>
      </div>
    </section>
  );
}

/** X Explore: pill search field in the header; results as cards. Search runs locally on decrypted data. */
export function SearchView({ notes, q: initial = '' }: { notes: Note[]; q?: string }) {
  const [q, setQ] = useState(initial);
  const term = q.trim().toLowerCase();
  const results = term ? notes.filter((n) => !n.trashed && [n.title, n.body, ...n.tags.map((t) => '#' + t), ...n.tasks.map((t) => t.text)].some((x) => x.toLowerCase().includes(term))) : [];
  const tags = useMemo(() => {
    const m = new Map<string, number>();
    notes.filter((n) => !n.trashed).forEach((n) => n.tags.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1)));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  }, [notes]);
  return (
    <section className="view">
      <div className="hdr"><div className="hdr-row">
        <label className="search-pill">
          <SearchIcon />
          <input autoFocus value={q} placeholder="Search your vault" aria-label="Search"
            onChange={(e) => { setQ(e.target.value); history.replaceState(null, '', `#/search${e.target.value ? `?q=${encodeURIComponent(e.target.value)}` : ''}`); }} />
          {q && <button onClick={() => setQ('')} aria-label="Clear"><X /></button>}
        </label>
      </div></div>
      <div className="feed-list">
        {!term && (
          <div className="explore">
            <p className="muted small">Search happens on this device, over your decrypted notes. Nothing is sent to the server.</p>
            {tags.length > 0 && <>
              <h2>Your tags</h2>
              {tags.map(([t, c]) => <button key={t} className="trend" onClick={() => setQ('#' + t)}><b>#{t}</b><span>{c} item{c > 1 ? 's' : ''}</span></button>)}
            </>}
          </div>
        )}
        {term && results.map((n) => <EntryCard key={n.id} n={n} compact query={q.trim()} onOpen={() => go({ name: 'item', id: n.id })} />)}
        {term && !results.length && <div className="empty"><SearchIcon /><h2>No results for “{q}”</h2><p>Try another word or a #tag.</p></div>}
      </div>
    </section>
  );
}
