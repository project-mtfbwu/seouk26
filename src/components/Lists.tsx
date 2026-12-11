import { memo, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, FileText, FolderPlus, History, ListChecks, Pin, Plus, Search as SearchIcon, X } from 'lucide-react';
import { useStore } from '../lib/store';
import { folderPath } from '../lib/groups';
import { FolderRows, GroupedList, SortMenu, newFolder, useSort } from './Folders';
import { clearRecentSearches, recentSearches, rememberSearch, search } from '../lib/search';
import { tagCounts } from '../lib/tags';
import { useIncremental } from '../lib/useIncremental';
import type { Note } from '../lib/types';
import { createNote } from '../lib/store';
import { go } from '../lib/router';
import { noteTitle, relLabel } from '../lib/format';
import { EntryCard } from './EntryCard';
import { useAi } from '../lib/ai';
import { SEM_MIN, semantic } from '../lib/vec';
import { parseQuery } from '../lib/search';
import { Sparkles } from 'lucide-react';
import { Header } from './Header';

type NotesFilter = 'all' | 'starred' | 'archive' | 'trash';

/** Apple Notes: folders on top, then the notes in date sections; Archive and Trash hold every kind. */
export function NotesView({ notes, filter = 'all' }: { notes: Note[]; filter?: NotesFilter }) {
  const folders = useStore((s) => s.folders);
  const [sort, setSort] = useSort();
  const list = useMemo(() => notes.filter((n) =>
    filter === 'trash' ? n.trashed
      : filter === 'archive' ? !n.trashed && n.archived
        : !n.trashed && !n.archived && n.kind === 'note' && (filter === 'all' || n.starred)), [notes, filter]);
  const liveFolders = folders.filter((f) => !f.trashed);
  return (
    <section className="view">
      <Header title="Notes" tab={filter} onTab={(f) => go({ name: 'notes', filter: f }, true)}
        tabs={[{ id: 'all', label: 'All' }, { id: 'starred', label: 'Starred' }, { id: 'archive', label: 'Archive' }, { id: 'trash', label: 'Trash' }]}
        right={<>
          <SortMenu value={sort} onChange={setSort} />
          <button className="pill-btn" onClick={() => go({ name: 'item', id: createNote('note').id })}><Plus /> New</button>
        </>} />
      <div className="feed-list">
        {filter === 'all' && (
          <div className="folders-block">
            <div className="group-head with-action"><span>Folders</span><button className="link-btn" onClick={() => newFolder()}><FolderPlus /> New Folder</button></div>
            <FolderRows folders={liveFolders} notes={notes} />
            {!liveFolders.length && <p className="folders-empty">Group notes, lists and entries into folders.</p>}
          </div>
        )}
        <GroupedList notes={list} sort={sort} />
        {!list.length && (
          <div className="empty"><FileText />
            <h2>{filter === 'trash' ? 'Trash is empty' : filter === 'starred' ? 'Nothing starred yet' : filter === 'archive' ? 'Nothing archived' : 'No notes yet'}</h2>
            <p>{filter === 'all' ? 'Notes are encrypted on this device before they sync.' : filter === 'archive' ? 'Archive keeps things out of your lists without deleting them. Use ⋯ → Archive.' : 'Tap the star on any note to keep it here.'}</p>
            {filter === 'all' && <button className="pill-btn big" onClick={() => go({ name: 'item', id: createNote('note').id })}>Write a note</button>}
          </div>
        )}
      </div>
    </section>
  );
}

/** Apple Reminders' home: list tiles with a count and a progress ring. */
export function TasksView({ notes }: { notes: Note[] }) {
  const { lists, openCount, doneCount } = useMemo(() => {
    const lists = notes.filter((n) => n.kind === 'task' && !n.trashed && !n.archived).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt);
    let openCount = 0, doneCount = 0;
    for (const n of lists) for (const t of n.tasks) { if (t.done) doneCount++; else openCount++; }
    return { lists, openCount, doneCount };
  }, [notes]);
  const { shown, sentinel } = useIncremental(lists, 24);
  return (
    <section className="view">
      <Header title="Tasks" sub={`${openCount} open · ${doneCount} done`}
        right={<button className="pill-btn" onClick={() => go({ name: 'item', id: createNote('task').id })}><Plus /> New list</button>} />
      <div className="rm-grid">
        {shown.map((n) => {
          const total = n.tasks.length, done = n.tasks.filter((t) => t.done).length;
          const p = total ? done / total : 0;
          return (
            <button key={n.id} className="rm-tile" onClick={() => go({ name: 'item', id: n.id })}>
              <span className="ring" style={{ ['--p' as string]: p }} aria-hidden>{p === 1 ? <CheckCircle2 /> : <ListChecks />}</span>
              <span className="rm-count">{total - done}</span>
              <span className="rm-name">{n.pinned && <Pin className="rm-pin" aria-label="Pinned" />}{noteTitle(n)}</span>
              <span className="rm-sub">{total ? `${done} of ${total} done` : 'Empty'} · {relLabel(n.updatedAt)}</span>
            </button>
          );
        })}
        {sentinel}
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
  const typed = `${q} ${chip}`.trim();
  // Results follow the typing at low priority, so keystrokes never wait for a big list to redraw.
  const full = useDeferredValue(typed);
  const dq = useDeferredValue(q);
  const folders = useStore((st) => st.folders);
  const results = useMemo(() => search(notes, full, { folderName: (id) => folderPath(id, folders) || undefined }), [notes, full, folders]);
  const { shown, sentinel } = useIncremental(results, 15);
  const similar = useSimilar(notes, q, results);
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
              <li><code>#travel</code> tag · <code>in:work</code> folder · <code>is:voice</code> <code>is:video</code> <code>is:open</code> <code>is:starred</code> <code>is:archived</code></li>
            </ul>
            <p className="muted small">Search happens on this device, over your decrypted notes. Nothing is sent to the server.</p>
          </div>
        )}
        {full && results.length > 0 && <div className="result-count">{results.length} result{results.length > 1 ? 's' : ''}</div>}
        {full && <ResultCards items={shown} query={dq} />}
        {full && sentinel}
        {full && !results.length && !similar.length && <div className="empty"><SearchIcon /><h2>No results{q.trim() ? ` for “${q.trim()}”` : ''}</h2><p>Check the spelling, drop a word, or try a #tag.</p></div>}
        {full && similar.length > 0 && <>
          <div className="result-count sem"><Sparkles /> Similar meaning</div>
          {similar.map((n) => <EntryCard key={n.id} n={n} compact onOpen={() => { keep(); go({ name: 'item', id: n.id }); }} />)}
        </>}
      </div>
    </section>
  );
}

/** Memoised so a keystroke redraws the cards only once the deferred query catches up. */
const ResultCards = memo(function ResultCards({ items, query }: { items: Note[]; query: string }) {
  return <>{items.map((n) => <EntryCard key={n.id} n={n} compact query={query} onOpen={() => { rememberSearch(query); go({ name: 'item', id: n.id }); }} />)}</>;
});

/**
 * Search by meaning (AI on): keyword results show instantly; items whose meaning
 * is close to the query but share no words slide in after ~0.4 s.
 */
function useSimilar(notes: Note[], q: string, keyword: Note[]) {
  const ai = useAi();
  const [hits, setHits] = useState<{ id: string; score: number }[]>([]);
  const text = parseQuery(q).words.join(' ');
  useEffect(() => {
    setHits([]);
    if (!ai.enabled || text.length < 3 || !navigator.onLine) return;
    let live = true;
    const t = setTimeout(() => { semantic(text, 12).then((r) => { if (live) setHits(r); }).catch(() => undefined); }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [text, ai.enabled]);
  return useMemo(() => {
    const seen = new Set(keyword.map((n) => n.id));
    const byId = new Map(notes.map((n) => [n.id, n]));
    return hits.filter((h) => h.score >= SEM_MIN && !seen.has(h.id)).map((h) => byId.get(h.id)).filter((n): n is Note => !!n && !n.trashed).slice(0, 8);
  }, [hits, keyword, notes]);
}
