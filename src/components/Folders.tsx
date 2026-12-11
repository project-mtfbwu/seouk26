import { useMemo, useState } from 'react';
import { ArrowUpDown, Check, ChevronRight, Folder, FolderInput, FolderPlus, MoreHorizontal, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { Note } from '../lib/types';
import { createFolder, createNote, deleteFolder, renameFolder, useStore } from '../lib/store';
import { back, go } from '../lib/router';
import { toast } from '../lib/ui';
import { SORT_LABEL, flatTree, folderAndBelow, folderPath, folderTree, groupNotes, inFolder, type SortKey } from '../lib/groups';
import { EntryCard } from './EntryCard';
import { useIncremental } from '../lib/useIncremental';
import { Header } from './Header';

// ---- list sort, kept on this device ------------------------------------------------
const SORT = 'sk:sort';
export function useSort(): [SortKey, (k: SortKey) => void] {
  const [k, setK] = useState<SortKey>(() => (localStorage.getItem(SORT) as SortKey) || 'edited');
  return [k, (v) => { localStorage.setItem(SORT, v); setK(v); }];
}

export function SortMenu({ value, onChange }: { value: SortKey; onChange: (k: SortKey) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="menu-wrap">
      <button className="icon-btn" onClick={() => setOpen(!open)} aria-label={`Sort: ${SORT_LABEL[value]}`} aria-expanded={open}><ArrowUpDown /></button>
      {open && (
        <div className="menu" role="menu" onClick={() => setOpen(false)}>
          <div className="menu-label">Sort by</div>
          {(Object.keys(SORT_LABEL) as SortKey[]).map((k) => (
            <button key={k} role="menuitemradio" aria-checked={value === k} onClick={() => onChange(k)}>
              {value === k ? <Check /> : <span className="menu-gap" />} {SORT_LABEL[k]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Apple Notes: sections with small grey headers. */
export function GroupedList({ notes, sort }: { notes: Note[]; sort: SortKey }) {
  const all = useMemo(() => groupNotes(notes, sort), [notes, sort]);
  const flat = useMemo(() => all.flatMap((g) => g.items), [all]);
  const { shown, sentinel } = useIncremental(flat);
  const groups = useMemo(() => {
    let left = shown.length;
    return all.map((g) => { const items = g.items.slice(0, Math.max(0, left)); left -= g.items.length; return { ...g, items }; }).filter((g) => g.items.length);
  }, [all, shown.length]);
  return (
    <>
      {groups.map((g) => (
        <section key={g.label || 'all'} aria-label={g.label || 'Items'}>
          {g.label && <div className="group-head">{g.label}</div>}
          {g.items.map((n) => <EntryCard key={n.id} n={n} compact onOpen={() => go({ name: 'item', id: n.id })} />)}
        </section>
      ))}
      {sentinel}
    </>
  );
}

export function newFolder(parentId?: string) {
  const name = prompt(parentId ? 'New subfolder name' : 'New folder name', 'New Folder')?.trim();
  if (!name) return undefined;
  const f = createFolder(name, parentId);
  toast(`Folder “${f.title}” created`);
  return f;
}

/** Apple Notes' folder rows: icon, name, count, chevron; subfolders indented. */
export function FolderRows({ folders, notes, within }: { folders: Note[]; notes: Note[]; within?: string }) {
  const rows = useMemo(() => {
    const tree = folderTree(folders);
    return within ? (tree.find((n) => n.folder.id === within)?.children ?? []) : flatTree(tree);
  }, [folders, within]);
  if (!rows.length) return null;
  return (
    <div className="folder-rows">
      {rows.map(({ folder, depth }) => (
        <button key={folder.id} className="folder-row" style={{ paddingLeft: 16 + depth * 28 }} onClick={() => go({ name: 'folder', id: folder.id })}>
          <Folder className="folder-ico" />
          <span className="folder-name">{folder.title || 'Untitled folder'}</span>
          <span className="tag-count">{inFolder(notes, folder.id, folders).length}</span>
          <ChevronRight className="tag-chev" />
        </button>
      ))}
    </div>
  );
}

export function FolderView({ notes, id }: { notes: Note[]; id: string }) {
  const folders = useStore((s) => s.folders);
  const folder = folders.find((f) => f.id === id && !f.trashed);
  const [sort, setSort] = useSort();
  const [menu, setMenu] = useState(false);
  const items = useMemo(() => inFolder(notes, id, folders), [notes, folders, id]);
  if (!folder) {
    return <section className="view"><Header title="Folder" onBack={() => back({ name: 'notes' })} /><div className="empty"><Folder /><h2>This folder was deleted</h2></div></section>;
  }
  const isRoot = !folder.parentId || !folders.some((f) => f.id === folder.parentId && !f.trashed);
  const subCount = folderAndBelow(id, folders).size - 1;

  function rename() { const name = prompt('Rename folder', folder!.title)?.trim(); if (name) renameFolder(folder!, name); }
  async function remove() {
    const what = `Delete “${folder!.title}”${subCount ? ` and its ${subCount} subfolder${subCount > 1 ? 's' : ''}` : ''}?`;
    if (!confirm(`${what}\n\nThe ${items.length} item${items.length === 1 ? '' : 's'} inside will stay, just without a folder.`)) return;
    back({ name: 'notes' });
    await deleteFolder(id);
    toast('Folder deleted · items kept');
  }

  return (
    <section className="view">
      <Header title={folder.title || 'Untitled folder'} sub={`${items.length} item${items.length === 1 ? '' : 's'}${folder.parentId ? ` · in ${folderPath(folder.parentId, folders)}` : ''}`}
        onBack={() => back({ name: 'notes' })}
        right={<>
          <SortMenu value={sort} onChange={setSort} />
          <div className="menu-wrap">
            <button className="icon-btn" onClick={() => setMenu(!menu)} aria-label="Folder options" aria-expanded={menu}><MoreHorizontal /></button>
            {menu && (
              <div className="menu" role="menu" onClick={() => setMenu(false)}>
                <button role="menuitem" onClick={() => go({ name: 'item', id: createNote('note', { folderId: id }).id })}><Plus /> New note here</button>
                <button role="menuitem" onClick={rename}><Pencil /> Rename folder</button>
                {isRoot && <button role="menuitem" onClick={() => newFolder(id)}><FolderPlus /> New subfolder</button>}
                <button role="menuitem" className="danger" onClick={() => void remove()}><Trash2 /> Delete folder</button>
              </div>
            )}
          </div>
        </>} />
      <div className="feed-list">
        {isRoot && <FolderRows folders={folders} notes={notes} within={id} />}
        <GroupedList notes={items} sort={sort} />
        {!items.length && (
          <div className="empty"><Folder /><h2>Nothing in here yet</h2><p>Use “Move to folder” in any item's ⋯ menu, or start a note here.</p>
            <button className="pill-btn big" onClick={() => go({ name: 'item', id: createNote('note', { folderId: id }).id })}>New note here</button>
          </div>
        )}
      </div>
    </section>
  );
}

/** Apple Notes' "Move to folder" sheet. */
export function FolderPicker({ current, onPick, onClose }: { current?: string; onPick: (id: string | undefined) => void; onClose: () => void }) {
  const folders = useStore((s) => s.folders);
  const rows = useMemo(() => flatTree(folderTree(folders)), [folders]);
  return (
    <div className="scrim sheet-scrim" onClick={onClose}>
      <div className="sheet folder-sheet" role="dialog" aria-label="Move to folder" onClick={(e) => e.stopPropagation()}>
        <span className="grabber" />
        <div className="sheet-head"><b>Move to folder</b><button className="icon-btn" onClick={onClose} aria-label="Close"><X /></button></div>
        <button className={!current ? 'on' : ''} onClick={() => onPick(undefined)}><span className="s-ico f0"><FolderInput /></span><b>No folder</b>{!current && <Check className="pick" />}</button>
        {rows.map(({ folder, depth }) => (
          <button key={folder.id} className={current === folder.id ? 'on' : ''} style={{ paddingLeft: 12 + depth * 28 }} onClick={() => onPick(folder.id)}>
            <span className="s-ico f1"><Folder /></span><b>{folder.title || 'Untitled folder'}</b>{current === folder.id && <Check className="pick" />}
          </button>
        ))}
        <button onClick={() => { const f = newFolder(); if (f) onPick(f.id); }}><span className="s-ico f2"><FolderPlus /></span><b>New folder…</b></button>
      </div>
    </div>
  );
}
