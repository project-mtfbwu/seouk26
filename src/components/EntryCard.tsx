import { memo, useState } from 'react';
import { previewText } from '../lib/blocks';
import { createPortal } from 'react-dom';
import { Pin, Lock, MessageSquarePlus, Smile, Star, Trash2, CheckCircle2, Circle } from 'lucide-react';
import { useLongPress } from '../lib/longPress';
import { PostMenu } from './PostMenu';
import { ShareLinkSheet } from './ShareLinkSheet';
import type { Note } from '../lib/types';
import { save } from '../lib/store';
import { ago, noteTitle } from '../lib/format';
import { toast } from '../lib/ui';
import { highlightRanges } from '../lib/search';
import { normTag } from '../lib/tags';
import { go } from '../lib/router';
import { RichText } from './RichText';
import { Avatar } from './Avatar';
import { VoiceNote } from './VoiceNote';
import { VideoMedia } from './VideoMedia';
import { Translation } from './Transcript';
import { MOOD_EMOJI } from '../lib/ai';

const KIND_LABEL = { note: 'Note', task: 'Tasks', journal: 'Journal' } as const;

/**
 * A post card in the Threads/X idiom: avatar gutter (with Threads' connector
 * line when entries continue the same day), name · time header, content,
 * media, and a quiet icon action row. Hairline separators, no colour bands.
 */
export const EntryCard = memo(function EntryCard({ n, onOpen, threadDown, threadUp, compact, query }: {
  n: Note; onOpen: () => void; threadDown?: boolean; threadUp?: boolean; compact?: boolean; query?: string;
}) {
  const done = n.tasks.filter((t) => t.done).length;
  const [menu, setMenu] = useState<{ x: number; y: number; held: boolean } | null>(null);
  const [linkSheet, setLinkSheet] = useState(false);
  const press = useLongPress((x, y) => setMenu({ x, y, held: true }));
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const toggleStar = (e: React.MouseEvent) => { stop(e); save({ ...n, starred: !n.starred }); };
  const trash = (e: React.MouseEvent) => {
    stop(e);
    save({ ...n, trashed: true });
    toast('Moved to trash', { label: 'Undo', run: () => save({ ...n, trashed: false }) });
  };
  const title = n.title.trim() || (n.kind !== 'journal' ? noteTitle(n) : '');
  let body = n.title.trim() || n.kind === 'journal' ? n.body : n.body.split('\n').slice(1).join('\n');
  if (n.kind === 'note') body = previewText(body);
  if (query) { // search: start the clamped text near the first hit so it is visible
    const first = highlightRanges(body, query)[0];
    if (first && first[0] > 90) { const cut = body.lastIndexOf(' ', first[0] - 40); body = '…' + body.slice(cut > 0 ? cut + 1 : first[0] - 40); }
  }

  return (
    <article className={`post ${threadUp ? 't-up' : ''} ${compact ? 'compact' : ''} ${menu ? 'held' : ''}`} onClick={onOpen} tabIndex={0} {...press}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(); }} aria-label={title || 'Journal entry'}>
      <div className="post-gutter">
        <Avatar size={40} />
        {threadDown && <span className="thread-line" aria-hidden />}
      </div>
      <div className="post-main">
        <header className="post-head">
          <b>You</b>
          {n.kind !== 'journal' && <span className={`kind kind-${n.kind}`}>{KIND_LABEL[n.kind]}</span>}
          <span className="muted">· {ago(n.createdAt)}</span>
          <Lock className="tiny muted" aria-label="Encrypted" />
          {n.mood ? <span className="mood">{n.mood}</span>
            : n.ai?.mood ? <span className="mood ai" title="Mood guessed by AI" aria-label={`Mood guessed by AI: ${n.ai.mood} of 5`}>{MOOD_EMOJI[n.ai.mood - 1]}<sup>AI</sup></span> : null}
          {n.pinned && <Pin className="tiny muted" aria-label="Pinned" />}
          {n.archived && <span className="kind">Archived</span>}
        </header>
        {title && <h3 className="post-title"><RichText text={title} query={query} /></h3>}
        {body.trim() && <p className={`post-text ${compact ? 'clamp' : ''}`}><RichText text={body.trim()} query={query} /></p>}
        {n.kind === 'task' && n.tasks.length > 0 && (
          <ul className="post-tasks">
            {n.tasks.slice(0, compact ? 3 : 50).map((t) => (
              <li key={t.id} className={t.done ? 'done' : ''}>{t.done ? <CheckCircle2 /> : <Circle />}<span>{t.text}</span></li>
            ))}
            {compact && n.tasks.length > 3 && <li className="more">+{n.tasks.length - 3} more · {done}/{n.tasks.length} done</li>}
          </ul>
        )}
        {n.attachments.length > 0 && (
          <div className="post-media" onClick={stop}>
            {n.attachments.map((a) => <div key={a.blobId}>{a.kind === 'audio' ? <VoiceNote a={a} /> : <VideoMedia a={a} n={n} />}</div>)}
          </div>
        )}
        <Translation n={n} />
        {n.tags.length > 0 && <div className="post-tags">{n.tags.map((t) => <a key={t} href={`#/tag/${encodeURIComponent(normTag(t))}`} onClick={(e) => { e.preventDefault(); stop(e); go({ name: 'tag', tag: normTag(t) }); }}>#{t}</a>)}</div>}
        <footer className="post-actions">
          <button onClick={(e) => { stop(e); onOpen(); }} aria-label="Open and add to this"><MessageSquarePlus /></button>
          <button onClick={(e) => { stop(e); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setMenu({ x: r.left + r.width / 2, y: r.bottom, held: false }); }} aria-label="React or more actions" aria-haspopup="dialog"><Smile /></button>
          <button onClick={toggleStar} className={n.starred ? 'starred' : ''} aria-label={n.starred ? 'Unstar' : 'Star'} aria-pressed={n.starred}>
            <Star fill={n.starred ? 'currentColor' : 'none'} />
          </button>
          {!n.trashed && <button onClick={trash} aria-label="Move to trash"><Trash2 /></button>}
        </footer>
      </div>
      {menu && <PostMenu n={n} at={menu} held={menu.held} onClose={() => setMenu(null)} onOpen={onOpen} onShareLink={() => setLinkSheet(true)} />}
      {linkSheet && createPortal(
        // events from a portal still bubble to the post in React: stop them so the post doesn't open
        <div onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
          <ShareLinkSheet note={n} onClose={() => setLinkSheet(false)} />
        </div>, document.body)}
    </article>
  );
}, (a, b) => a.n === b.n && a.threadDown === b.threadDown && a.threadUp === b.threadUp && a.compact === b.compact && a.query === b.query);
// onOpen is left out on purpose: callers pass a fresh arrow each render that always opens the same item
