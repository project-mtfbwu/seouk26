import { useCallback, useEffect, useMemo, useState } from 'react';
import { createNote, syncNow, useStore } from '../lib/store';
import type { Attachment } from '../lib/types';
import { noteTitle } from '../lib/format';
import { THEME_LABEL, useTheme } from '../lib/theme';
import { Sidebar, type View } from './Sidebar';
import { Editor } from './Editor';
import { Journal } from './Journal';
import { Settings } from './Settings';
import { VideoRecorder } from './VideoRecorder';
import { Palette, type Command } from './Palette';
import { Icon } from './Icon';

const JOURNAL = '@journal', SETTINGS = '@settings';

export function Workbench() {
  const notes = useStore((s) => s.notes);
  const sync = useStore((s) => s.sync);
  const syncError = useStore((s) => s.syncError);
  const pending = useStore((s) => s.pendingUploads);
  const pub = useStore((s) => s.keys?.pubkeyHex ?? '');
  const { pref, setPref, cycle } = useTheme();

  const [view, setView] = useState<View>('journal');
  const [tabs, setTabs] = useState<string[]>([JOURNAL]);
  const [active, setActive] = useState<string>(JOURNAL);
  const [mobilePane, setMobilePane] = useState<'side' | 'main'>('main');
  const [video, setVideo] = useState<((a: Attachment) => void) | null>(null);
  const [palette, setPalette] = useState<string | null>(null);
  const [focusDay, setFocusDay] = useState<string>();

  const byId = useMemo(() => new Map(notes.map((n) => [n.id, n])), [notes]);
  // Drop tabs whose note was deleted (here or on another device).
  useEffect(() => {
    setTabs((t) => t.filter((id) => id.startsWith('@') || byId.has(id)));
    if (!active.startsWith('@') && !byId.has(active)) setActive(JOURNAL);
  }, [byId, active]);

  const open = useCallback((id: string) => {
    setTabs((t) => (t.includes(id) ? t : [...t, id]));
    setActive(id); setMobilePane('main');
  }, []);
  const close = (id: string) => {
    setTabs((t) => {
      const next = t.filter((x) => x !== id);
      if (active === id) setActive(next[next.length - 1] ?? JOURNAL);
      return next.length ? next : [JOURNAL];
    });
  };
  const newItem = useCallback((kind: 'note' | 'task' | 'journal') => {
    const n = createNote(kind);
    setView(kind === 'note' ? 'notes' : kind === 'task' ? 'tasks' : 'journal');
    open(n.id);
  }, [open]);
  const pickView = (v: View) => {
    if (v === 'settings') { open(SETTINGS); setView(v); return; }
    if (v === view && mobilePane === 'side') { setMobilePane('main'); return; }
    setView(v);
    if (v === 'journal') open(JOURNAL); else setMobilePane('side');
  };

  const commands: Command[] = useMemo(() => [
    { id: 'new-note', label: 'Notes: New Note', icon: 'new-file', keys: 'Alt+N', run: () => newItem('note') },
    { id: 'new-task', label: 'Tasks: New Task List', icon: 'checklist', run: () => newItem('task') },
    { id: 'journal', label: 'Journal: Open', icon: 'book', keys: 'Alt+J', run: () => { setView('journal'); open(JOURNAL); } },
    { id: 'video', label: 'Journal: Record Video Entry', icon: 'device-camera-video', run: () => { setView('journal'); open(JOURNAL); setVideo(() => (a: Attachment) => createNote('journal', { attachments: [a] })); } },
    { id: 'theme-light', label: 'Preferences: Color Theme Light+', icon: 'color-mode', run: () => setPref('light-plus') },
    { id: 'theme-dark', label: 'Preferences: Color Theme Dark+', icon: 'color-mode', run: () => setPref('dark-plus') },
    { id: 'theme-system', label: 'Preferences: Color Theme follow System', icon: 'color-mode', run: () => setPref('system') },
    { id: 'sync', label: 'Sync: Sync Now', icon: 'sync', run: () => void syncNow() },
    { id: 'settings', label: 'Preferences: Open Settings', icon: 'settings-gear', keys: 'Ctrl+,', run: () => open(SETTINGS) },
  ], [newItem, open, setPref]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'p') { e.preventDefault(); setPalette(e.shiftKey ? '>' : ''); }
      else if (mod && e.key === ',') { e.preventDefault(); open(SETTINGS); }
      else if (e.altKey && e.code === 'KeyN') { e.preventDefault(); newItem('note'); }
      else if (e.altKey && e.code === 'KeyJ') { e.preventDefault(); setView('journal'); open(JOURNAL); }
      else if (mod && e.key.toLowerCase() === 'w' && active !== JOURNAL) { e.preventDefault(); close(active); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const activeNote = byId.get(active);
  const tabLabel = (id: string) => id === JOURNAL ? 'Journal' : id === SETTINGS ? 'Settings' : noteTitle(byId.get(id)!);
  const tabIcon = (id: string) => id === JOURNAL ? 'book' : id === SETTINGS ? 'settings-gear' : byId.get(id)!.kind === 'task' ? 'checklist' : byId.get(id)!.kind === 'journal' ? 'book' : 'note';
  const recordVideo = (cb: (a: Attachment) => void) => setVideo(() => cb);
  const syncIcon = sync === 'syncing' ? 'sync' : sync === 'offline' ? 'cloud-offline' : sync === 'error' ? 'error' : 'cloud';
  const syncText = sync === 'syncing' ? 'Syncing' : sync === 'offline' ? 'Offline · saved locally' : sync === 'error' ? 'Sync failed' : 'Synced';
  const activities: [View, string, string][] = [['journal', 'book', 'Journal (Alt+J)'], ['notes', 'files', 'Notes'], ['tasks', 'checklist', 'Tasks'], ['search', 'search', 'Search']];

  return (
    <div className={`wb pane-${mobilePane} ${view === 'journal' || view === 'settings' ? 'no-side-mobile' : ''}`}>
      <header className="titlebar">
        <Icon name="lock" /> <span>{active === JOURNAL ? 'Journal' : active === SETTINGS ? 'Settings' : activeNote ? noteTitle(activeNote) : ''} — Hushnote</span>
        <button className="title-search" onClick={() => setPalette('')}><Icon name="search" /> Search notes <kbd>Ctrl P</kbd></button>
      </header>

      <nav className="activitybar" aria-label="Views">
        {activities.map(([v, icon, label]) => (
          <button key={v} className={view === v ? 'on' : ''} onClick={() => pickView(v)} title={label} aria-label={label} aria-pressed={view === v}><Icon name={icon} /></button>
        ))}
        <span className="spacer" />
        <button onClick={() => pickView('settings')} title="Settings (Ctrl+,)" aria-label="Settings" className={view === 'settings' ? 'on' : ''}><Icon name="settings-gear" /></button>
      </nav>

      {view !== 'settings' && (
        <Sidebar view={view} notes={notes} activeId={active} onOpen={open} onNew={newItem}
          onJumpDay={(d) => { open(JOURNAL); setFocusDay(d); setTimeout(() => setFocusDay(undefined), 800); }} />
      )}

      <main className="main">
        <div className="tabs" role="tablist">
          <button className="mobile-back icon-btn" onClick={() => setMobilePane('side')} aria-label="Back to list"><Icon name="arrow-left" /></button>
          {tabs.map((id) => (
            <div key={id} role="tab" aria-selected={id === active} className={`tab ${id === active ? 'active' : ''}`} onClick={() => setActive(id)}
              onAuxClick={(e) => { if (e.button === 1 && id !== JOURNAL) close(id); }}>
              <Icon name={tabIcon(id)} /><span className={!id.startsWith('@') && byId.get(id)?.title === '' ? 'italic' : ''}>{tabLabel(id)}</span>
              {id !== JOURNAL && <button className="tab-close" onClick={(e) => { e.stopPropagation(); close(id); }} aria-label={`Close ${tabLabel(id)}`}><Icon name="close" /></button>}
            </div>
          ))}
        </div>
        {active === JOURNAL && <Journal notes={notes} onOpen={open} onRecordVideo={recordVideo} focusDay={focusDay} />}
        {active === SETTINGS && <Settings theme={pref} setTheme={setPref} />}
        {activeNote && <Editor key={activeNote.id} note={activeNote} onRecordVideo={recordVideo} onClose={() => close(activeNote.id)} />}
      </main>

      <footer className={`statusbar ${sync === 'offline' || sync === 'error' ? 'offline' : ''}`}>
        <button className="sb-item" onClick={() => void syncNow()} title={syncError || 'Sync now'}><Icon name={syncIcon} spin={sync === 'syncing'} /> {syncText}</button>
        {pending > 0 && <span className="sb-item"><Icon name="cloud-upload" /> {pending} recording{pending > 1 ? 's' : ''} queued</span>}
        <span className="sb-item" title="Encrypted on this device with XChaCha20-Poly1305"><Icon name="shield" /> E2EE</span>
        <span className="spacer" />
        <span className="sb-item hide-sm">{notes.filter((n) => !n.trashed).length} items</span>
        <button className="sb-item" onClick={cycle} title="Change color theme"><Icon name="color-mode" /> {THEME_LABEL[pref]}</button>
        <button className="sb-item hide-sm" onClick={() => open(SETTINGS)} title={pub}><Icon name="key" /> {pub.slice(0, 6)}…{pub.slice(-4)}</button>
      </footer>

      <nav className="bottombar" aria-label="Views">
        {activities.map(([v, icon, label]) => (
          <button key={v} className={view === v ? 'on' : ''} onClick={() => pickView(v)} aria-label={label}><Icon name={icon} /><span>{label.split(' ')[0]}</span></button>
        ))}
        <button onClick={() => pickView('settings')} className={view === 'settings' ? 'on' : ''} aria-label="Settings"><Icon name="settings-gear" /><span>Settings</span></button>
      </nav>

      {video && <VideoRecorder onClose={() => setVideo(null)} onSaved={(a) => { video(a); setVideo(null); }} />}
      {palette !== null && <Palette notes={notes} commands={commands} initial={palette} onOpen={open} onClose={() => setPalette(null)} />}
    </div>
  );
}
