import { useEffect, useMemo, useState } from 'react';
import { BookOpen, CornerDownLeft, FileText, Folder, Hash, ListChecks, Search } from 'lucide-react';
import type { Note } from '../lib/types';
import { noteTitle, relLabel } from '../lib/format';
import { fold, search } from '../lib/search';
import { flatTree, folderPath, folderTree } from '../lib/groups';
import { go } from '../lib/router';
import { tagCounts } from '../lib/tags';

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
      })),
    ];
  }, [q, mode, notes, folders, commands, onOpen, onTag]);
  useEffect(() => setI(0), [q]);
  let lastGroup = '';
  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-label="Command menu" onMouseDown={(e) => e.stopPropagation()}>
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
        <ul className="pal-list" role="listbox">
          {items.map((it, idx) => {
            const head = it.group !== lastGroup ? (lastGroup = it.group) : null;
            return (
              <li key={it.key} role="presentation">
                {head && <div className="pal-group">{head}</div>}
                <div role="option" aria-selected={idx === i} className={`pal-item ${idx === i ? 'on' : ''}`} onMouseMove={() => setI(idx)} onClick={() => { it.run(); onClose(); }}>
                  {it.icon}<span>{it.label}</span><small>{it.hint}</small>{idx === i && <CornerDownLeft className="enter" />}
                </div>
              </li>
            );
          })}
          {!items.length && <li className="pal-empty">No results</li>}
        </ul>
      </div>
    </div>
  );
}
