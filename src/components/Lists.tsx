import { memo, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, FileText, FolderPlus, Hash, History, ListChecks, Pin, Plus, Search as SearchIcon, X } from 'lucide-react';
import { useStore } from '../lib/store';
import { folderPath } from '../lib/groups';
import { FolderRows, GroupedList, SortMenu, newFolder, useSort } from './Folders';
import { clearRecentSearches, recentSearches, rememberSearch, search } from '../lib/search';
import { useAllTags } from '../lib/savedTags';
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
/**
 * Google-style search: with nothing typed, one big box sits in the middle of the
 * screen with your recent searches and tags under it. Type and the same box moves
 * to the top, with suggestions under it and results below (Google results page).
 */
export function SearchView({ notes, q: initial = '' }: { notes: Note[]; q?: string }) {
  const [q, setQ] = useState(initial);
  const [chip, setChip] = useState('');
  const [recent, setRecent] = useState(recentSearches);
  const [focus, setFocus] = useState(false);
  const [hi, setHi] = useState(-1);
  // a link to #/search?q=… while Search is open (palette, a tag chip) replaces the query
  useEffect(() => { setQ(initial); }, [initial]);
  const typed = `${q} ${chip}`.trim();
  // Results follow the typing at low priority, so keystrokes never wait for a big list to redraw.
  const full = useDeferredValue(typed);
  const dq = useDeferredValue(q);
  const folders = useStore((st) => st.folders);
  const results = useMemo(() => search(notes, full, { folderName: (id) => folderPath(id, folders) || undefined }), [notes, full, folders]);
  const { shown, sentinel } = useIncremental(results, 15);
  const similar = useSimilar(notes, q, results);
  const allTags = useAllTags(notes);
  const home = !q && !chip;
  // suggestions under the box: your past searches that start the same way, then matching tags
  const sugg = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return [] as { kind: 'recent' | 'tag'; text: string; sub?: string }[];
    const last = /(?:^|\s)#?([^\s#]*)$/.exec(q)?.[1].toLowerCase() ?? '';
    const r = recent.filter((x) => x.toLowerCase().startsWith(t) && x.toLowerCase() !== t).slice(0, 4).map((x) => ({ kind: 'recent' as const, text: x }));
    const g = last ? allTags.filter(([x]) => x.startsWith(last) && !q.toLowerCase().includes('#' + x)).slice(0, 5).map(([x, c]) => ({ kind: 'tag' as const, text: q.replace(/#?[^\s#]*$/, `#${x} `), sub: c ? `#${x} · ${c} item${c > 1 ? 's' : ''}` : `#${x}` })) : [];
    return [...r, ...g];
  }, [q, recent, allTags]);
  const open = focus && sugg.length > 0;
  const set = (v: string) => { setQ(v); setHi(-1); history.replaceState(null, '', `#/search${v ? `?q=${encodeURIComponent(v)}` : ''}`); };
  const keep = (v = q) => { rememberSearch(v); setRecent(recentSearches()); };
  const pick = (v: string) => { set(v); if (!v.endsWith(' ')) keep(v); };
  const fine = typeof matchMedia !== 'undefined' && matchMedia('(pointer: fine)').matches;
  return (
    <section className={`view srch ${home ? 'home' : 'results'}`}>
      <div className="srch-top">
        {home && <h1 className="srch-title">Search</h1>}
        <div className="srch-box">
          <label className="search-pill big">
            <SearchIcon />
            <input autoFocus={fine} value={q} placeholder="Search your journal, notes and tasks" aria-label="Search" enterKeyHint="search"
              role="combobox" aria-expanded={open} aria-controls="srch-sugg" aria-autocomplete="list" aria-activedescendant={open && hi >= 0 ? `sg-${hi}` : undefined}
              onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
              onChange={(e) => set(e.target.value)}
              onKeyDown={(e) => {
                if (open && e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => (h + 1) % sugg.length); }
                else if (open && e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => (h <= 0 ? sugg.length : h) - 1); }
                else if (e.key === 'Escape') setFocus(false);
                else if (e.key === 'Enter') { if (open && hi >= 0) { e.preventDefault(); pick(sugg[hi].text); } else { keep(); (e.target as HTMLInputElement).blur(); } }
              }} />
            {q && <button onClick={() => set('')} aria-label="Clear"><X /></button>}
          </label>
          {open && (
            <ul className="srch-sugg" id="srch-sugg" role="listbox" aria-label="Suggestions">
              {sugg.map((x, i) => (
                <li key={x.kind + x.text} id={`sg-${i}`} role="option" aria-selected={i === hi} className={i === hi ? 'on' : ''}
                  onMouseDown={(e) => e.preventDefault()} onClick={() => pick(x.text)}>
                  {x.kind === 'recent' ? <History aria-hidden /> : <Hash aria-hidden />}<span>{x.kind === 'recent' ? x.text : x.sub}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <nav className="chips srch-chips" aria-label="Filter by kind">
          {CHIPS.map((c) => <button key={c.id} className={chip === c.id ? 'on' : ''} aria-pressed={chip === c.id} onClick={() => setChip(c.id)}>{c.label}</button>)}
        </nav>
      </div>
      {home ? (
        <div className="srch-home">
          {recent.length > 0 && (
            <section aria-labelledby="sr-recent">
              <div className="explore-head"><h2 id="sr-recent">Recent</h2><button className="link-btn" onClick={() => { clearRecentSearches(); setRecent([]); }}>Clear all</button></div>
              <ul className="srch-recent">
                {recent.slice(0, 6).map((r) => <li key={r}><button className="recent" onClick={() => set(r)}><History /><span>{r}</span></button></li>)}
              </ul>
            </section>
          )}
          {allTags.length > 0 && (
            <section aria-labelledby="sr-tags">
              <div className="explore-head"><h2 id="sr-tags">Your tags</h2><a className="link-btn" href="#/tags">Manage</a></div>
              <div className="chips wrap">{allTags.slice(0, 16).map(([t, c]) => <button key={t} onClick={() => set(`#${t} `)}>#{t}{c ? <small>{c}</small> : null}</button>)}</div>
            </section>
          )}
          <details className="srch-tips">
            <summary>Search tips</summary>
            <ul className="tips">
              <li><code>calm river</code> every word, any order</li>
              <li><code>"felt calm"</code> exact phrase · <code>-work</code> leave out</li>
              <li><code>#travel</code> tag · <code>in:work</code> folder · <code>is:voice</code> <code>is:video</code> <code>is:open</code> <code>is:starred</code> <code>is:archived</code></li>
            </ul>
          </details>
          <p className="muted small srch-private">Search runs on this device. Nothing is sent to the server.</p>
        </div>
      ) : (
        <div className="feed-list">
          {full && results.length > 0 && <div className="result-count">{results.length} result{results.length > 1 ? 's' : ''}</div>}
          {full && <ResultCards items={shown} query={dq} />}
          {full && sentinel}
          {full && !results.length && !similar.length && <div className="empty"><SearchIcon /><h2>No results{q.trim() ? ` for “${q.trim()}”` : ''}</h2><p>Check the spelling, drop a word, or try a #tag.</p></div>}
          {full && similar.length > 0 && <>
            <div className="result-count sem"><Sparkles /> Similar meaning</div>
            {similar.map((n) => <EntryCard key={n.id} n={n} compact onOpen={() => { keep(); go({ name: 'item', id: n.id }); }} />)}
          </>}
        </div>
      )}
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
