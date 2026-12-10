import { Fragment, useEffect, useMemo, useRef } from 'react';
import { addMedia, createNote, save } from '../lib/store';
import type { Attachment, Note } from '../lib/types';
import { dayKey, dayLabel, timeLabel } from '../lib/format';
import { Composer } from './Composer';
import { VoiceBubble } from './VoiceBubble';
import { VideoCard } from './VideoCard';
import { Icon } from './Icon';

/**
 * The journal as a private chat with yourself: every text, voice note or video
 * you send becomes its own encrypted journal entry, grouped by day.
 */
export function Journal({ notes, onOpen, onRecordVideo, focusDay }: {
  notes: Note[];
  onOpen: (id: string) => void;
  onRecordVideo: (cb: (a: Attachment) => void) => void;
  focusDay?: string;
}) {
  const entries = useMemo(() => notes.filter((n) => n.kind === 'journal' && !n.trashed).sort((a, b) => a.createdAt - b.createdAt), [notes]);
  const end = useRef<HTMLDivElement>(null);
  const count = entries.length;
  useEffect(() => { if (!focusDay) end.current?.scrollIntoView({ block: 'end' }); }, [count, focusDay]);
  useEffect(() => { if (focusDay) document.getElementById(`day-${focusDay}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [focusDay]);

  let lastDay = '';
  return (
    <div className="journal">
      <div className="breadcrumbs"><Icon name="book" className="kind-journal" /><span>Journal</span><span className="spacer" /><span className="muted small"><Icon name="lock" /> end-to-end encrypted</span></div>
      <div className="chat" role="log" aria-label="Journal entries">
        {entries.length === 0 && (
          <div className="empty">
            <Icon name="book" />
            <p>Your journal is empty.</p>
            <p className="muted">Type a thought, hold <Icon name="mic" /> for a voice note, or tap <Icon name="device-camera-video" /> for a video entry.</p>
          </div>
        )}
        {entries.map((n) => {
          const k = dayKey(n.createdAt);
          const header = k !== lastDay;
          lastDay = k;
          return (
            <Fragment key={n.id}>
              {header && <div className="day-chip" id={`day-${k}`}><span>{dayLabel(n.createdAt)}</span></div>}
              <article className="bubble" onDoubleClick={() => onOpen(n.id)}>
                {n.title && <h3>{n.title}</h3>}
                {n.body && <p className="bubble-text">{n.body}</p>}
                {n.attachments.map((a) => <div key={a.blobId} className="bubble-media">{a.kind === 'audio' ? <VoiceBubble a={a} /> : <VideoCard a={a} />}</div>)}
                <footer>
                  {n.mood && <span aria-label="mood">{n.mood}</span>}
                  {n.tags.map((t) => <span key={t} className="tag-text">#{t}</span>)}
                  <span className="mono">{timeLabel(n.createdAt)}</span>
                  <Icon name="lock" title="Encrypted" />
                  <button className="icon-btn ghost" onClick={() => onOpen(n.id)} aria-label="Open entry"><Icon name="go-to-file" /></button>
                  <button className="icon-btn ghost" onClick={() => save({ ...n, starred: !n.starred })} aria-label={n.starred ? 'Unstar' : 'Star'}><Icon name={n.starred ? 'star-full' : 'star-empty'} /></button>
                </footer>
              </article>
            </Fragment>
          );
        })}
        <div ref={end} />
      </div>
      <Composer
        placeholder="Write to your journal…  (Enter to save)"
        onText={(text) => createNote('journal', { body: text })}
        onVoice={async (take) => {
          const a = await addMedia(take.blob, { kind: 'audio', mime: take.mime, duration: take.duration, peaks: take.peaks });
          createNote('journal', { attachments: [a] });
        }}
        onVideo={() => onRecordVideo((a) => createNote('journal', { attachments: [a] }))} />
    </div>
  );
}
