import { useMemo, useState } from 'react';
import { CheckCircle2, FileText, History, ListChecks, Plus, Search as SearchIcon, X } from 'lucide-react';
import { clearRecentSearches, recentSearches, rememberSearch, search } from '../lib/search';
import { tagCounts } from '../lib/tags';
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

const CHIPS = [
  { id: '', label: 'All' }, { id: 'is:journal', label: 'Journal' }, { id: 'is:note', label: 'Notes' },
  { id: 'is:task', label: 'Tasks' }, { id: 'is:voice', label: 'Voice' }, { id: 'is:video', label: 'Video' },
];

/**
 * X Explore: pill search field, kind chips, recent searches and your tags.
 * Search runs on this device over decrypted notes (src/lib/search.ts).
 */
export function SearchView({ notes, q: initial = '' }: { notes: Note[]; q?: string }) {
  const [q, setQ] = useState(initial);
  const [chip, setChip] = useState('');
  const [recent, setRecent] = useState(recentSearches);
  const full = `${q} ${chip}`.trim();
  const results = useMemo(() => search(notes, full), [notes, full]);
  const tags = useMemo(() => tagCounts(notes).slice(0, 12), [notes]);
  const typingTag = /(^|\s)#([^\s]*)$/.exec(q);
  const tagSuggest = typingTag ? tagCounts(notes).filter(([t]) => t.startsWith(typingTag[2].toLowerCase())).slice(0, 6) : [];
  const set = (v: string) => { setQ(v); history.replaceState(null, '', `#/search${v ? `?q=${encodeURIComponent(v)}` : ''}`); };
  const keep = () => { rememberSearch(q); setRecent(recentSearches()); };
  return (
    <section className="view">
      <div className="hdr"><div className="hdr-row">
        <label className="search-pill">
          <SearchIcon />
          <input autoFocus value={q} placeholder="Search words, #tags, is:voice" aria-label="Search" enterKeyHint="search"
            onChange={(e) => set(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { keep(); (e.target as HTMLInputElement).blur(); } }} />
          {q && <button onClick={() => set('')} aria-label="Clear"><X /></button>}
        </label>
      </div>
        <nav className="chips" aria-label="Filter by kind">
          {CHIPS.map((c) => <button key={c.id} className={chip === c.id ? 'on' : ''} aria-pressed={chip === c.id} onClick={() => setChip(c.id)}>{c.label}</button>)}
        </nav>
      </div>
      <div className="feed-list">
        {tagSuggest.length > 0 && (
          <div className="explore tight">
            {tagSuggest.map(([t, c]) => <button key={t} className="trend" onClick={() => set(q.replace(/#[^\s]*$/, `#${t} `))}><b>#{t}</b><span>{c} item{c > 1 ? 's' : ''}</span></button>)}
          </div>
        )}
        {!full && (
          <div className="explore">
            {recent.length > 0 && <>
              <div className="explore-head"><h2>Recent</h2><button className="link-btn" onClick={() => { clearRecentSearches(); setRecent([]); }}>Clear all</button></div>
              {recent.map((r) => <button key={r} className="recent" onClick={() => set(r)}><History /><span>{r}</span></button>)}
            </>}
            {tags.length > 0 && <>
              <div className="explore-head"><h2>Your tags</h2><a className="link-btn" href="#/tags">See all</a></div>
              {tags.map(([t, c]) => <button key={t} className="trend" onClick={() => go({ name: 'tag', tag: t })}><b>#{t}</b><span>{c} item{c > 1 ? 's' : ''}</span></button>)}
            </>}
            <h2>Search tips</h2>
            <ul className="tips">
              <li><code>calm river</code> every word, any order</li>
              <li><code>"felt calm"</code> exact phrase · <code>-work</code> leave out</li>
              <li><code>#travel</code> tag · <code>is:voice</code> <code>is:video</code> <code>is:open</code> <code>is:starred</code></li>
            </ul>
            <p className="muted small">Search happens on this device, over your decrypted notes. Nothing is sent to the server.</p>
          </div>
        )}
        {full && results.length > 0 && <div className="result-count">{results.length} result{results.length > 1 ? 's' : ''}</div>}
        {full && results.map((n) => <EntryCard key={n.id} n={n} compact query={q} onOpen={() => { keep(); go({ name: 'item', id: n.id }); }} />)}
        {full && !results.length && <div className="empty"><SearchIcon /><h2>No results{q.trim() ? ` for “${q.trim()}”` : ''}</h2><p>Check the spelling, drop a word, or try a #tag.</p></div>}
      </div>
    </section>
  );
}
