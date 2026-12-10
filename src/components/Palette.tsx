import { useEffect, useMemo, useState } from 'react';
import { BookOpen, CornerDownLeft, FileText, ListChecks, Search } from 'lucide-react';
import type { Note } from '../lib/types';
import { noteTitle, relLabel } from '../lib/format';

export interface Command { id: string; label: string; icon: React.ReactNode; keys?: string; run: () => void }

/** Linear/Raycast-style ⌘K: one box for jumping to items and running commands. */
export function Palette({ notes, commands, onOpen, onClose }: { notes: Note[]; commands: Command[]; onOpen: (id: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const term = q.trim().toLowerCase();
  const items = useMemo(() => [
    ...commands.filter((c) => c.label.toLowerCase().includes(term)).map((c) => ({ key: c.id, icon: c.icon, label: c.label, hint: c.keys ?? '', group: 'Commands', run: c.run })),
    ...notes.filter((n) => !n.trashed && (!term || noteTitle(n).toLowerCase().includes(term) || n.body.toLowerCase().includes(term))).slice(0, 30)
      .map((n) => ({ key: n.id, icon: n.kind === 'task' ? <ListChecks /> : n.kind === 'journal' ? <BookOpen /> : <FileText />, label: noteTitle(n), hint: relLabel(n.updatedAt), group: 'Items', run: () => onOpen(n.id) })),
  ], [term, notes, commands, onOpen]);
  useEffect(() => setI(0), [q]);
  let lastGroup = '';
  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-label="Command menu" onMouseDown={(e) => e.stopPropagation()}>
        <label className="pal-input"><Search />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Jump to anything or run a command…" aria-label="Command menu"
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
