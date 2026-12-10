import { useMemo, useState } from 'react';
import type { Note } from '../lib/types';
import { dayKey, dayLabel, noteTitle, relLabel, snippet } from '../lib/format';
import { Icon } from './Icon';

export type View = 'notes' | 'tasks' | 'journal' | 'search' | 'settings';

function Row({ n, active, onOpen, query }: { n: Note; active: boolean; onOpen: () => void; query?: string }) {
  const audio = n.attachments.filter((a) => a.kind === 'audio').length;
  const video = n.attachments.filter((a) => a.kind === 'video').length;
  const done = n.tasks.filter((t) => t.done).length;
  return (
    <button className={`list-row ${active ? 'active' : ''}`} onClick={onOpen} aria-current={active || undefined}>
      <div className="row-top">
        <Icon name={n.kind === 'task' ? 'checklist' : n.kind === 'journal' ? 'book' : 'note'} className={`kind-${n.kind}`} />
        <span className="row-title">{highlight(noteTitle(n), query)}</span>
        {n.starred && <Icon name="star-full" className="star" />}
        <span className="row-date mono">{relLabel(n.updatedAt)}</span>
      </div>
      <div className="row-sub">
        {n.kind === 'task' && n.tasks.length > 0 && <span className="mono progress">{done}/{n.tasks.length}</span>}
        {audio > 0 && <span className="pill pill-voice"><Icon name="mic" />{audio}</span>}
        {video > 0 && <span className="pill pill-video"><Icon name="device-camera-video" />{video}</span>}
        <span className="row-snippet">{highlight(snippet(n), query) || ' '}</span>
      </div>
    </button>
  );
}

function highlight(text: string, q?: string) {
  if (!q) return text;
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return text;
  return <>{text.slice(0, i)}<mark>{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length)}</>;
}

function Section({ title, count, children, initiallyOpen = true }: { title: string; count: number; children: React.ReactNode; initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  if (!count) return null;
  return (
    <div className="section">
      <button className="section-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Icon name={open ? 'chevron-down' : 'chevron-right'} /> {title} <span className="badge">{count}</span>
      </button>
      {open && children}
    </div>
  );
}

export function Sidebar({ view, notes, activeId, onOpen, onNew, onJumpDay }: {
  view: View; notes: Note[]; activeId?: string;
  onOpen: (id: string) => void; onNew: (kind: 'note' | 'task' | 'journal') => void; onJumpDay: (day: string) => void;
}) {
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const live = notes.filter((n) => !n.trashed);
  const match = (n: Note, q: string) => {
    const s = q.toLowerCase();
    return !s || [n.title, n.body, ...n.tags.map((t) => '#' + t), ...n.tasks.map((t) => t.text)].some((x) => x.toLowerCase().includes(s));
  };

  const days = useMemo(() => {
    const m = new Map<string, { t: number; n: number; audio: number; video: number; mood?: string }>();
    for (const n of live.filter((x) => x.kind === 'journal')) {
      const k = dayKey(n.createdAt);
      const d = m.get(k) ?? { t: n.createdAt, n: 0, audio: 0, video: 0 };
      d.n++; d.audio += n.attachments.filter((a) => a.kind === 'audio').length; d.video += n.attachments.filter((a) => a.kind === 'video').length;
      d.mood = n.mood ?? d.mood;
      m.set(k, d);
    }
    return [...m.entries()].sort((a, b) => b[1].t - a[1].t);
  }, [live]);

  const header = (title: string, actions: React.ReactNode) => (
    <div className="side-head"><span>{title}</span><span className="spacer" />{actions}</div>
  );
  const filterBox = (
    <div className="filter"><Icon name="filter" /><input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter" aria-label="Filter list" /></div>
  );

  if (view === 'notes') {
    const list = live.filter((n) => n.kind === 'note' && match(n, filter));
    const trash = notes.filter((n) => n.trashed && match(n, filter));
    return (
      <aside className="sidebar">
        {header('NOTES', <button className="icon-btn" onClick={() => onNew('note')} title="New note (Alt+N)"><Icon name="new-file" /></button>)}
        {filterBox}
        <div className="list">
          <Section title="STARRED" count={list.filter((n) => n.starred).length}>{list.filter((n) => n.starred).map((n) => <Row key={n.id} n={n} active={n.id === activeId} onOpen={() => onOpen(n.id)} />)}</Section>
          <Section title="ALL NOTES" count={list.length}>{list.map((n) => <Row key={n.id} n={n} active={n.id === activeId} onOpen={() => onOpen(n.id)} />)}</Section>
          <Section title="TRASH" count={trash.length} initiallyOpen={false}>{trash.map((n) => <Row key={n.id} n={n} active={n.id === activeId} onOpen={() => onOpen(n.id)} />)}</Section>
          {!list.length && !trash.length && <p className="side-empty">No notes yet. <button className="link" onClick={() => onNew('note')}>Create one</button></p>}
        </div>
      </aside>
    );
  }
  if (view === 'tasks') {
    const list = live.filter((n) => n.kind === 'task' && match(n, filter));
    const open = list.filter((n) => !n.tasks.length || n.tasks.some((t) => !t.done));
    const finished = list.filter((n) => n.tasks.length && n.tasks.every((t) => t.done));
    return (
      <aside className="sidebar">
        {header('TASKS', <button className="icon-btn" onClick={() => onNew('task')} title="New task list"><Icon name="add" /></button>)}
        {filterBox}
        <div className="list">
          <Section title="OPEN" count={open.length}>{open.map((n) => <Row key={n.id} n={n} active={n.id === activeId} onOpen={() => onOpen(n.id)} />)}</Section>
          <Section title="COMPLETED" count={finished.length} initiallyOpen={false}>{finished.map((n) => <Row key={n.id} n={n} active={n.id === activeId} onOpen={() => onOpen(n.id)} />)}</Section>
          {!list.length && <p className="side-empty">No task lists. <button className="link" onClick={() => onNew('task')}>Make one</button></p>}
        </div>
      </aside>
    );
  }
  if (view === 'journal') {
    return (
      <aside className="sidebar">
        {header('JOURNAL', <button className="icon-btn" onClick={() => onNew('journal')} title="New long-form entry"><Icon name="edit" /></button>)}
        <div className="list">
          <Section title="DAYS" count={days.length}>
            {days.map(([k, d]) => (
              <button key={k} className="list-row day" onClick={() => onJumpDay(k)}>
                <div className="row-top"><Icon name="calendar" className="kind-journal" /><span className="row-title">{dayLabel(d.t)}</span>{d.mood && <span>{d.mood}</span>}</div>
                <div className="row-sub">
                  <span className="mono progress">{d.n} {d.n === 1 ? 'entry' : 'entries'}</span>
                  {d.audio > 0 && <span className="pill pill-voice"><Icon name="mic" />{d.audio}</span>}
                  {d.video > 0 && <span className="pill pill-video"><Icon name="device-camera-video" />{d.video}</span>}
                </div>
              </button>
            ))}
          </Section>
          {!days.length && <p className="side-empty">Entries you send appear here by day.</p>}
        </div>
      </aside>
    );
  }
  if (view === 'search') {
    const results = query.trim() ? notes.filter((n) => match(n, query.trim())) : [];
    return (
      <aside className="sidebar">
        {header('SEARCH', null)}
        <div className="filter search"><input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search (runs locally, on decrypted notes)" aria-label="Search" /></div>
        <div className="list">
          {query && <p className="side-meta">{results.length} result{results.length === 1 ? '' : 's'}</p>}
          {results.map((n) => <Row key={n.id} n={n} active={n.id === activeId} onOpen={() => onOpen(n.id)} query={query.trim()} />)}
        </div>
      </aside>
    );
  }
  return null;
}
