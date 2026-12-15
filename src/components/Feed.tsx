import { Fragment, useMemo } from 'react';
import { BookOpen, Captions, CaptionsOff, KeyRound, Pin, Share2 } from 'lucide-react';
import { usePhraseSaved } from '../lib/backup';
import { addMedia, createNote, useStore } from '../lib/store';
import { setAi, useAi } from '../lib/ai';
import type { Attachment, Note } from '../lib/types';
import { dayKey, dayLabel } from '../lib/format';
import { go, type Route } from '../lib/router';
import { toast } from '../lib/ui';
import { useIncremental } from '../lib/useIncremental';
import { Composer } from './Composer';
import { EntryCard } from './EntryCard';
import { Header } from './Header';

type Filter = 'all' | 'text' | 'voice' | 'video';
const TABS: { id: Filter; label: string }[] = [{ id: 'all', label: 'All' }, { id: 'text', label: 'Text' }, { id: 'voice', label: 'Voice' }, { id: 'video', label: 'Video' }];

/** The journal: a private timeline. Newest first like X; a day's entries are threaded like Threads. */
export function Feed({ notes, filter = 'all', onRecordVideo, shareText }: {
  notes: Note[]; filter?: Filter; onRecordVideo: (cb: (a: Attachment) => void) => void; shareText?: string;
}) {
  const entries = useMemo(() => notes
    .filter((n) => n.kind === 'journal' && !n.trashed && !n.archived)
    .filter((n) => filter === 'all'
      || (filter === 'text' && !n.attachments.length)
      || (filter === 'voice' && n.attachments.some((a) => a.kind === 'audio'))
      || (filter === 'video' && n.attachments.some((a) => a.kind === 'video')))
    .sort((a, b) => b.createdAt - a.createdAt), [notes, filter]);

  const timeline = useMemo(() => (filter === 'all' ? entries.filter((n) => !n.pinned) : entries), [entries, filter]);
  const { shown, sentinel } = useIncremental(timeline, 20);
  return (
    <section className="view feed">
      <Header title="Journal" tabs={TABS} tab={filter} onTab={(f) => go({ name: 'journal', filter: f } as Route, true)} right={<><button className="icon-btn hdr-share" aria-label="Share my day" onClick={() => go({ name: 'share' })}><Share2 /></button><TranscriptToggle /></>} />
      <BackupNudge has={entries.length > 0} />
      <div className="feed-composer">
        <Composer
          placeholder="What's on your mind?"
          onText={(text) => { createNote('journal', { body: text }); toast('Saved · encrypted'); }}
          onVoice={async (take) => {
            const a = await addMedia(take.blob, { kind: 'audio', mime: take.mime, duration: take.duration, peaks: take.peaks });
            createNote('journal', { attachments: [a] });
            toast('Voice note saved · encrypted');
          }}
          onVideo={() => onRecordVideo((a) => { createNote('journal', { attachments: [a] }); toast('Video saved · encrypted'); })}
          initialText={shareText}
          key={shareText}
        />
      </div>
      <div className="feed-list" role="feed" aria-label="Journal entries">
        {entries.length === 0 && (
          <div className="empty">
            <BookOpen />
            <h2>{filter === 'all' ? 'Your journal is empty' : `No ${filter} entries yet`}</h2>
            <p>Write a thought, hold the mic for a voice note, or tap the camera for a video entry. Everything is encrypted before it leaves this device.</p>
          </div>
        )}
        {filter === 'all' && entries.filter((n) => n.pinned).map((n) => (
          <div key={'pin' + n.id} className="pinned-post">
            <div className="pinned-label"><Pin /> Pinned</div>
            <EntryCard n={n} onOpen={() => go({ name: 'item', id: n.id })} />
          </div>
        ))}
        {shown.map((n, i, list) => {
          const k = dayKey(n.createdAt);
          const prev = list[i - 1], next = list[i + 1];
          const newDay = !prev || dayKey(prev.createdAt) !== k;
          return (
            <Fragment key={n.id}>
              {newDay && <div className="day-sep" id={`day-${k}`}><span>{dayLabel(n.createdAt)}</span></div>}
              <EntryCard n={n} onOpen={() => go({ name: 'item', id: n.id })}
                threadUp={!newDay} threadDown={!!next && dayKey(next.createdAt) === k} />
            </Fragment>
          );
        })}
        {sentinel}
      </div>
    </section>
  );
}

/** Page-level show/hide for voice and video transcripts (remembered on this device). */
export function TranscriptToggle() {
  const ai = useAi();
  const any = useStore((st) => st.notes.some((n) => n.attachments.some((a) => a.transcript)));
  if (!ai.enabled && !any) return null;
  return (
    <button className={`icon-btn ${ai.show ? 'on' : ''}`} onClick={() => setAi({ show: !ai.show })} aria-pressed={ai.show}
      aria-label={ai.show ? 'Hide transcripts' : 'Show transcripts'} title={ai.show ? 'Hide transcripts' : 'Show transcripts'}>
      {ai.show ? <Captions /> : <CaptionsOff />}
    </button>
  );
}

/** Once there is something to lose: save the recovery phrase (there is no account to recover it from). */
function BackupNudge({ has }: { has: boolean }) {
  const pub = useStore((s) => s.keys?.pubkeyHex ?? '');
  const saved = usePhraseSaved(pub);
  if (!has || saved) return null;
  return (
    <div className="backup-nudge" role="status">
      <KeyRound aria-hidden />
      <p><b>Save your recovery phrase.</b> It's the only way to open this journal on another device, or if this browser's data is cleared.</p>
      <button className="pill-btn" onClick={() => go({ name: 'settings' })}>Save it</button>
    </div>
  );
}
