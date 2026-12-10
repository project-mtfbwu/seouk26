import { useEffect, useMemo, useState } from 'react';
import type { Note } from '../lib/types';
import { noteTitle, relLabel } from '../lib/format';
import { Icon } from './Icon';

export interface Command { id: string; label: string; icon: string; keys?: string; run: () => void }

/** Ctrl/Cmd+P quick open; type ">" for commands, like VS Code. */
export function Palette({ notes, commands, initial, onOpen, onClose }: {
  notes: Note[]; commands: Command[]; initial: string; onOpen: (id: string) => void; onClose: () => void;
}) {
  const [q, setQ] = useState(initial);
  const [i, setI] = useState(0);
  const isCmd = q.startsWith('>');
  const term = (isCmd ? q.slice(1) : q).trim().toLowerCase();
  const items = useMemo(() => isCmd
    ? commands.filter((c) => c.label.toLowerCase().includes(term)).map((c) => ({ key: c.id, icon: c.icon, label: c.label, hint: c.keys ?? '', run: c.run }))
    : notes.filter((n) => !n.trashed && noteTitle(n).toLowerCase().includes(term)).slice(0, 50)
      .map((n) => ({ key: n.id, icon: n.kind === 'task' ? 'checklist' : n.kind === 'journal' ? 'book' : 'note', label: noteTitle(n), hint: relLabel(n.updatedAt), run: () => onOpen(n.id) })),
  [isCmd, term, notes, commands, onOpen]);
  useEffect(() => setI(0), [q]);

  return (
    <div className="palette-backdrop" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-label="Command palette" onMouseDown={(e) => e.stopPropagation()}>
        <input autoFocus className="input" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search notes or type > for commands"
          placeholder="Search notes by title, or type > for commands"
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            else if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(items.length - 1, x + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
            else if (e.key === 'Enter' && items[i]) { items[i].run(); onClose(); }
          }} />
        <ul className="palette-list" role="listbox">
          {items.map((it, idx) => (
            <li key={it.key} role="option" aria-selected={idx === i} className={idx === i ? 'on' : ''} onMouseEnter={() => setI(idx)} onClick={() => { it.run(); onClose(); }}>
              <Icon name={it.icon} /><span className="pl-label">{it.label}</span><span className="pl-hint mono">{it.hint}</span>
            </li>
          ))}
          {!items.length && <li className="pl-empty">No matching {isCmd ? 'commands' : 'notes'}</li>}
        </ul>
      </div>
    </div>
  );
}
