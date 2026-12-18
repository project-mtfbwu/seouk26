import { ShareCardView } from './ShareCard';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Layers, Sparkles, CalendarDays, Hash, BookOpen, Camera, Cloud, CloudOff, FileText, ListChecks, Loader2, Lock, Mic, Moon, PenSquare, Plus, RefreshCw, Search, Settings as Gear, AlertCircle, ShieldCheck, Users } from 'lucide-react';
import { createNote, syncNow, useStore } from '../lib/store';
import type { Attachment } from '../lib/types';
import { go, useRoute, type Route } from '../lib/router';
import { dayKey, noteTitle } from '../lib/format';
import { useTheme } from '../lib/theme';
import { dismissToast, toast, useToasts } from '../lib/ui';
import { Avatar } from './Avatar';
import { Feed } from './Feed';
import { ItemDetail } from './ItemDetail';
import { NotesView, SearchView } from './Lists';
import { TaskDetail, TasksView } from './Tasks';
import { Settings } from './Settings';
import { TagView, TagsView } from './Tags';
import { CalendarView } from './Calendar';
import { FolderView } from './Folders';
import { tagCounts } from '../lib/tags';
import { VideoRecorder } from './VideoRecorder';
import { Palette, type Command } from './Palette';
import { AdminView } from './Admin';
import { useAccount } from '../lib/account';
import { VoiceNote } from './VoiceNote';
import { AskView } from './Ask';
import { HabitDetail, HabitStackView } from './Habits';
import { HabitEditor } from './HabitEditor';
import { CommunityView } from './Community';

const NAV: { name: Route['name']; label: string; icon: React.ReactNode; railOnly?: boolean; owner?: boolean }[] = [
  { name: 'journal', label: 'Journal', icon: <BookOpen /> },
  { name: 'habits', label: 'HabitStack', icon: <Layers /> },
  { name: 'community', label: 'Community', icon: <Users /> },
  { name: 'ask', label: 'Ask', icon: <Sparkles /> },
  { name: 'calendar', label: 'Calendar', icon: <CalendarDays /> },
  { name: 'notes', label: 'Notes', icon: <FileText /> },
  { name: 'tasks', label: 'Tasks', icon: <ListChecks /> },
  { name: 'tags', label: 'Tags', icon: <Hash />, railOnly: true },
  { name: 'search', label: 'Search', icon: <Search /> },
  { name: 'settings', label: 'Settings', icon: <Gear />, railOnly: true },
  { name: 'admin', label: 'Admin', icon: <ShieldCheck />, railOnly: true, owner: true },
];

/**
 * X's three-column frame on desktop (rail · 600px column · aside), collapsing to
 * an icon rail on tablets and to a bottom tab bar + floating compose button on phones.
 */
export function Shell({ shareText }: { shareText?: string }) {
  const route = useRoute();
  const notes = useStore((s) => s.notes);
  const folders = useStore((s) => s.folders);
  const sync = useStore((s) => s.sync);
  const pending = useStore((s) => s.pendingUploads);
  const { pref, setPref } = useTheme();
  const [video, setVideo] = useState<((a: Attachment) => void) | null>(null);
  const isOwner = !!useAccount()?.owner;
  const [palette, setPalette] = useState(false);
  const [sheet, setSheet] = useState(false);
  const toasts = useToasts();
  const byId = useMemo(() => new Map(notes.map((n) => [n.id, n])), [notes]);

  const recordVideo = useCallback((cb: (a: Attachment) => void) => setVideo(() => cb), []);
  const newItem = useCallback((kind: 'note' | 'task' | 'journal') => kind === 'task' ? (sessionStorage.setItem('sk:tasks-add', '1'), go({ name: 'tasks' })) : go({ name: 'item', id: createNote(kind).id }), []);
  const newVideo = useCallback(() => { go({ name: 'journal' }); recordVideo((a) => { createNote('journal', { attachments: [a] }); toast('Video saved · encrypted'); }); }, [recordVideo]);

  const commands: Command[] = useMemo(() => [
    { id: 'n', label: 'New note', icon: <FileText />, keys: 'Alt N', run: () => newItem('note') },
    { id: 't', label: 'New task', icon: <ListChecks />, run: () => newItem('task') },
    { id: 'j', label: 'New journal entry', icon: <PenSquare />, run: () => newItem('journal') },
    { id: 'v', label: 'Record video journal', icon: <Camera />, run: newVideo },
    { id: 'gj', label: 'Go to Journal', icon: <BookOpen />, keys: 'Alt J', run: () => go({ name: 'journal' }) },
    { id: 'gh', label: 'Go to HabitStack', icon: <Layers />, run: () => go({ name: 'habits' }) },
    { id: 'gm', label: 'Go to Community', icon: <Users />, run: () => go({ name: 'community' }) },
    { id: 'nh', label: 'New habit', icon: <Layers />, run: () => go({ name: 'habit-edit', id: 'new' }) },
    { id: 'ga', label: 'Ask about your journal', icon: <Sparkles />, run: () => go({ name: 'ask' }) },
    { id: 'gc', label: 'Go to Calendar', icon: <CalendarDays />, run: () => go({ name: 'calendar' }) },
    { id: 'gt', label: 'Go to Tags', icon: <Hash />, run: () => go({ name: 'tags' }) },
    { id: 'gs', label: 'Go to Settings', icon: <Gear />, run: () => go({ name: 'settings' }) },
    { id: 'th', label: `Theme: ${pref === 'dark-plus' ? 'Light+' : 'Dark+'}`, icon: <Moon />, run: () => setPref(pref === 'dark-plus' ? 'light-plus' : 'dark-plus') },
    { id: 'sy', label: 'Sync now', icon: <RefreshCw />, run: () => void syncNow() },
  ], [newItem, newVideo, pref, setPref]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'p')) { e.preventDefault(); setPalette(true); }
      else if (e.altKey && e.code === 'KeyN') { e.preventDefault(); newItem('note'); }
      else if (e.altKey && e.code === 'KeyJ') { e.preventDefault(); go({ name: 'journal' }); }
      else if (e.key === 'Escape') setSheet(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [newItem]);

  const item = route.name === 'item' ? byId.get(route.id) : undefined;
  const loading = useStore((s) => s.loading);
  useEffect(() => { if (route.name === 'item' && notes.length && !item && !loading) go({ name: 'journal' }, true); }, [route, item, notes.length, loading]);
  const active: Route['name'] = item ? (item.kind === 'note' ? 'notes' : item.kind === 'task' ? 'tasks' : 'journal') : route.name === 'tag' ? 'tags' : route.name === 'folder' ? 'notes' : route.name === 'habit' || route.name === 'habit-edit' ? 'habits' : route.name === 'task' ? 'tasks' : route.name;
  const activeTab = active === 'tags' ? 'search' : active;
  // a new screen starts at the top (the back gesture restores the list it came from via the browser)
  const screenKey = location.hash.split('?')[0];
  useEffect(() => { window.scrollTo(0, 0); }, [screenKey]);
  useEffect(() => { document.title = item ? `${noteTitle(item)} · seouk26` : `${NAV.find((n) => n.name === active)?.label ?? ''} · seouk26 — a.journal.loop`; }, [item, active]);

  const syncChip = sync === 'syncing' ? <><Loader2 className="spin" /> Syncing</>
    : sync === 'offline' ? <><CloudOff /> Offline · saved here</>
    : sync === 'error' ? <><AlertCircle /> Sync failed</>
    : <><Cloud /> Synced</>;

  return (
    <div className="app">
      <nav className="rail" aria-label="Primary">
        <a className="rail-logo" href="#/" aria-label="seouk26 home"><img src="/icons/icon-192.png" alt="" /></a>
        {NAV.filter((n) => !n.owner || isOwner).map((n) => (
          <a key={n.name} aria-label={n.label} href={`#/${n.name === 'journal' ? '' : n.name}`} className={`rail-item ${active === n.name ? 'on' : ''}`} aria-current={active === n.name ? 'page' : undefined}>
            {n.icon}<span>{n.label}</span>
          </a>
        ))}
        <button className="rail-new" onClick={() => setSheet(true)} aria-label="New"><Plus className="only-compact" /><span>New</span></button>
        <span className="spacer" />
        <button className="rail-me" onClick={() => go({ name: 'settings' })} title={sync}>
          <Avatar size={40} />
          <span className="rail-me-text"><b>Your vault</b><small>{syncChip}{pending > 0 && ` · ${pending} uploading`}</small></span>
        </button>
      </nav>

      <main className="col" key={route.name === 'item' ? route.id : route.name === 'community' ? `c:${route.view}:${route.id ?? ''}` : route.name === 'tag' ? 'tag:' + route.tag : route.name === 'folder' ? 'f:' + route.id : route.name === 'habit' || route.name === 'habit-edit' ? `${route.name}:${route.id}` : route.name === 'task' ? `task:${route.id}` : route.name}>
        {route.name === 'journal' && <Feed notes={notes} filter={route.filter} onRecordVideo={recordVideo} shareText={shareText} />}
        {route.name === 'notes' && <NotesView notes={notes} filter={route.filter} />}
        {route.name === 'tasks' && <TasksView notes={notes} list={route.list} />}
        {route.name === 'task' && <TaskDetail notes={notes} listId={route.list} id={route.id} />}
        {route.name === 'ask' && <AskView notes={notes} view={route.view} id={route.id} q={route.q} />}
        {route.name === 'habits' && <HabitStackView day={route.day} />}
        {route.name === 'habit' && <HabitDetail id={route.id} />}
        {route.name === 'habit-edit' && <HabitEditor id={route.id} />}
        {route.name === 'search' && <SearchView notes={notes} q={route.q} />}
        {route.name === 'settings' && <Settings theme={pref} setTheme={setPref} />}
        {route.name === 'admin' && <AdminView />}
        {route.name === 'community' && <CommunityView view={route.view} id={route.id} />}
        {route.name === 'share' && <ShareCardView key={route.period} period={route.period} />}
        {route.name === 'tags' && <TagsView notes={notes} />}
        {route.name === 'folder' && <FolderView notes={notes} id={route.id} />}
        {route.name === 'calendar' && <CalendarView notes={notes} view={route.view} day={route.day} />}
        {route.name === 'tag' && <TagView notes={notes} tag={route.tag} />}
        {item && item.kind === 'task' && <TasksView notes={notes} list={item.id} />}
        {item && item.kind !== 'task' && <ItemDetail key={item.id} note={item} onRecordVideo={recordVideo} />}
      </main>

      <Aside notes={notes} onPalette={() => setPalette(true)} sync={syncChip} showSearch={route.name !== 'search'} />

      {route.name === 'habits' && <button className="fab" onClick={() => go({ name: 'habit-edit', id: 'new' })} aria-label="New habit"><Plus /></button>}
      {!['item', 'settings', 'calendar', 'ask', 'community', 'habits', 'habit', 'habit-edit', 'tasks', 'task', 'share'].includes(route.name) && (
        <button className="fab" onClick={() => setSheet(true)} aria-label="New"><Plus /></button>
      )}
      <nav className="tabbar" aria-label="Primary">
        {NAV.filter((n) => !n.railOnly).map((n) => (
          <a key={n.name} href={`#/${n.name === 'journal' ? '' : n.name}`} className={activeTab === n.name ? 'on' : ''} aria-label={n.label} aria-current={activeTab === n.name ? 'page' : undefined}>{n.icon}</a>
        ))}
      </nav>

      {sheet && (
        <div className="scrim sheet-scrim" onClick={() => setSheet(false)}>
          <div className="sheet" role="dialog" aria-label="Create" onClick={(e) => e.stopPropagation()}>
            <span className="grabber" />
            <button onClick={() => { setSheet(false); go({ name: 'journal' }); setTimeout(() => document.querySelector<HTMLTextAreaElement>('.feed-composer textarea')?.focus(), 50); }}><span className="s-ico j"><PenSquare /></span><b>Journal entry</b><small>A thought, in the timeline</small></button>
            <button onClick={() => { setSheet(false); go({ name: 'journal' }); toast('Hold the mic button to record'); }}><span className="s-ico v"><Mic /></span><b>Voice note</b><small>Hold to record, release to send</small></button>
            <button onClick={() => { setSheet(false); newVideo(); }}><span className="s-ico c"><Camera /></span><b>Video journal</b><small>Up to 5 minutes</small></button>
            <button onClick={() => { setSheet(false); newItem('note'); }}><span className="s-ico n"><FileText /></span><b>Note</b><small>Long-form writing</small></button>
            <button onClick={() => { setSheet(false); newItem('task'); }}><span className="s-ico t"><ListChecks /></span><b>Task</b><small>With a date, time and reminder</small></button>
            <button onClick={() => { setSheet(false); go({ name: 'habit-edit', id: 'new' }); }}><span className="s-ico h"><Layers /></span><b>Habit</b><small>Repeat it, tick small steps</small></button>
          </div>
        </div>
      )}

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className="toast">{t.text}{t.action && <button onClick={() => { t.action!.run(); dismissToast(t.id); }}>{t.action.label}</button>}</div>)}
      </div>
      {video && <VideoRecorder onClose={() => setVideo(null)} onSaved={(a) => { video(a); setVideo(null); }} />}
      {palette && <Palette notes={notes} folders={folders} commands={commands} onOpen={(id) => go({ name: 'item', id })} onTag={(t) => go({ name: 'tag', tag: t })} onClose={() => setPalette(false)} />}
    </div>
  );
}

/** X's right column: search pill + cards ("On this day", latest voice note, vault). */
function Aside({ notes, onPalette, sync, showSearch }: { notes: import('../lib/types').Note[]; onPalette: () => void; sync: React.ReactNode; showSearch: boolean }) {
  const live = notes.filter((n) => !n.trashed && !n.archived);
  const today = new Date();
  const onThisDay = live.filter((n) => {
    const d = new Date(n.createdAt);
    return d.getDate() === today.getDate() && d.getMonth() === today.getMonth() && dayKey(n.createdAt) !== dayKey(Date.now());
  }).slice(0, 3);
  const latestVoice = live.filter((n) => n.attachments.some((a) => a.kind === 'audio')).sort((a, b) => b.createdAt - a.createdAt)[0];
  const voiceA = latestVoice?.attachments.find((a) => a.kind === 'audio');
  const open = live.flatMap((n) => n.tasks.filter((t) => !t.done).map((t) => ({ ...t, list: n })));
  const tags = tagCounts(live);
  return (
    <aside className="aside">
      {showSearch && <button className="search-pill fake" onClick={onPalette}><Search /><span>Search</span><kbd>⌘K</kbd></button>}
      {voiceA && (
        <div className="a-card"><h2>Latest voice note</h2><div className="a-pad"><VoiceNote a={voiceA} /></div></div>
      )}
      {open.length > 0 && (
        <div className="a-card"><h2>Up next</h2>
          {open.slice(0, 4).map((t) => <a key={t.id} href={`#/item/${t.list.id}`} className="a-row"><small>{noteTitle(t.list)}</small><span>{t.text}</span></a>)}
          {open.length > 4 && <a href="#/tasks" className="a-more">Show {open.length - 4} more</a>}
        </div>
      )}
      {onThisDay.length > 0 && (
        <div className="a-card"><h2>On this day</h2>
          {onThisDay.map((n) => <a key={n.id} href={`#/item/${n.id}`} className="a-row"><small>{new Date(n.createdAt).getFullYear()}</small><span>{noteTitle(n)}</span></a>)}
        </div>
      )}
      {tags.length > 0 && (
        <div className="a-card"><h2>Your tags</h2>
          {tags.slice(0, 6).map(([t, c]) => <a key={t} href={`#/tag/${encodeURIComponent(t)}`} className="a-row"><span>#{t}</span><small>{c} item{c === 1 ? '' : 's'}</small></a>)}
          {tags.length > 6 && <a href="#/tags" className="a-more">Show all {tags.length}</a>}
        </div>
      )}
      <div className="a-card"><h2>Your vault</h2>
        <div className="a-stats">
          <div><b>{live.filter((n) => n.kind === 'journal').length}</b><small>entries</small></div>
          <div><b>{live.reduce((s, n) => s + n.attachments.filter((a) => a.kind === 'audio').length, 0)}</b><small>voice</small></div>
          <div><b>{live.reduce((s, n) => s + n.attachments.filter((a) => a.kind === 'video').length, 0)}</b><small>video</small></div>
          <div><b>{live.filter((n) => n.kind === 'note').length}</b><small>notes</small></div>
        </div>
        <p className="a-foot"><Lock /> End-to-end encrypted · {sync}</p>
      </div>
    </aside>
  );
}
