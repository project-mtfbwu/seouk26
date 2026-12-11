import { useMemo, useState } from 'react';
import { ChevronRight, Hash, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import type { Note } from '../lib/types';
import { save } from '../lib/store';
import { back, go } from '../lib/router';
import { toast } from '../lib/ui';
import { allTags, isUnder, normTag, removeTag, renameTag, tagCounts, tagTree } from '../lib/tags';
import { EntryCard } from './EntryCard';
import { useIncremental } from '../lib/useIncremental';
import { Header } from './Header';

/** Apply an edit to every note it touches, as one undoable step. */
function bulk(notes: Note[], edit: (n: Note) => Note | null, done: string) {
  const before: Note[] = [];
  for (const n of notes) { const next = edit(n); if (next) { before.push(n); save(next); } }
  toast(`${done} · ${before.length} item${before.length === 1 ? '' : 's'}`, { label: 'Undo', run: () => before.forEach((n) => save(n)) });
  return before.length;
}

export function renameEverywhere(notes: Note[], from: string, to: string) {
  return bulk(notes, (n) => renameTag(n, from, to), `Renamed #${from} to #${normTag(to)}`);
}
export function deleteEverywhere(notes: Note[], tag: string) {
  return bulk(notes, (n) => removeTag(n, tag), `Removed #${tag}`);
}

/** Bear's tag sidebar as a screen: every tag, nested by "/", with counts. */
export function TagsView({ notes }: { notes: Note[] }) {
  const [sort, setSort] = useState<'name' | 'count'>('name');
  const counts = useMemo(() => tagCounts(notes), [notes]);
  const rows = useMemo(() => sort === 'name' ? tagTree(counts) : counts.map(([tag, count]) => ({ tag, name: tag, depth: 0, count })), [counts, sort]);
  return (
    <section className="view">
      <Header title="Tags" sub={`${counts.length} tag${counts.length === 1 ? '' : 's'}`} tabs={[{ id: 'name', label: 'A–Z' }, { id: 'count', label: 'Most used' }]} tab={sort} onTab={setSort} />
      <div className="feed-list">
        {rows.map((r) => (
          <button key={r.tag} className="tag-row" style={{ paddingLeft: 16 + r.depth * 24 }} onClick={() => go({ name: 'tag', tag: r.tag })}>
            <span className="tag-ico"><Hash /></span>
            <span className="tag-name">{r.name}</span>
            <span className="tag-count">{r.count || ''}</span>
            <ChevronRight className="tag-chev" />
          </button>
        ))}
        {!rows.length && <div className="empty"><Hash /><h2>No tags yet</h2><p>Type <code>#something</code> in any entry or note, or add a tag on its screen.</p></div>}
      </div>
    </section>
  );
}

/** One tag (X hashtag page): child tags as chips, then every item carrying it. */
export function TagView({ notes, tag }: { notes: Note[]; tag: string }) {
  const t = normTag(tag);
  const [menu, setMenu] = useState(false);
  const items = useMemo(() => notes.filter((n) => !n.trashed && !n.archived && allTags(n).some((x) => isUnder(x, t))).sort((a, b) => b.createdAt - a.createdAt), [notes, t]);
  const children = useMemo(() => tagCounts(notes).filter(([x]) => x.startsWith(t + '/')), [notes, t]);
  const { shown, sentinel } = useIncremental(items);
  const parent = t.includes('/') ? t.slice(0, t.lastIndexOf('/')) : null;

  function rename() {
    const to = prompt(`Rename #${t} to`, t)?.trim();
    if (!to || normTag(to) === t) return;
    if (!/^[\p{L}\p{N}_][\p{L}\p{N}_\-/]*$/u.test(normTag(to))) return alert('Tags can use letters, numbers, - _ and / (for nesting).');
    renameEverywhere(notes, t, to);
    go({ name: 'tag', tag: normTag(to) }, true);
  }
  function remove() {
    if (!confirm(`Remove #${t} from ${items.length} item${items.length === 1 ? '' : 's'}? The items stay; only the tag goes.`)) return;
    deleteEverywhere(notes, t);
    back({ name: 'tags' });
  }

  return (
    <section className="view">
      <Header title={`#${t}`} sub={`${items.length} item${items.length === 1 ? '' : 's'}`} onBack={() => back({ name: 'tags' })}
        right={items.length > 0 && (
          <div className="menu-wrap">
            <button className="icon-btn" onClick={() => setMenu(!menu)} aria-label="Tag options" aria-expanded={menu}><MoreHorizontal /></button>
            {menu && (
              <div className="menu" role="menu" onClick={() => setMenu(false)}>
                <button role="menuitem" onClick={rename}><Pencil /> Rename tag</button>
                <button role="menuitem" className="danger" onClick={remove}><Trash2 /> Delete tag</button>
              </div>
            )}
          </div>
        )} />
      {(children.length > 0 || parent) && (
        <nav className="chips sub-tags" aria-label="Related tags">
          {parent && <button onClick={() => go({ name: 'tag', tag: parent })}>↑ #{parent}</button>}
          {children.map(([c, n]) => <button key={c} onClick={() => go({ name: 'tag', tag: c })}>#{c.slice(t.length + 1)} <small>{n}</small></button>)}
        </nav>
      )}
      <div className="feed-list">
        {shown.map((n) => <EntryCard key={n.id} n={n} compact onOpen={() => go({ name: 'item', id: n.id })} />)}
        {sentinel}
        {!items.length && <div className="empty"><Hash /><h2>Nothing tagged #{t}</h2><p>Add the tag to an entry or note, or type #{t} in its text.</p></div>}
      </div>
    </section>
  );
}
