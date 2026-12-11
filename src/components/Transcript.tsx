import { useState } from 'react';
import { Languages, RotateCcw, Type } from 'lucide-react';
import type { Attachment, Note } from '../lib/types';
import { analyzeNow, aKey, langName, ownerOf, tKey, transcribeNow, useAi, useJob } from '../lib/ai';

/**
 * WhatsApp-style transcript inside the voice bubble: shimmer while it is being
 * written, then the text; tap a sentence to play from there. Hidden when the
 * page-level "transcripts" toggle is off.
 */
export function TranscriptBlock({ a, time, onSeek }: { a: Attachment; time?: number; onSeek?: (s: number) => void }) {
  const ai = useAi();
  const job = useJob(tKey(a.blobId));
  const [more, setMore] = useState(false);
  const tx = a.transcript;
  if (!ai.show) return null;
  if (tx) {
    if (!tx.text) return <p className="tx tx-empty">No speech detected</p>;
    const segs = tx.segments?.length ? tx.segments : [{ s: 0, e: Infinity, t: tx.text }];
    const long = tx.text.length > 280;
    return (
      <div className={`tx ${long && !more ? 'clamp' : ''}`}>
        <p>
          {segs.map((s, i) => {
            const on = time != null && time > 0 && time >= s.s && time < s.e;
            return onSeek
              ? <span key={i} role="button" tabIndex={0} className={on ? 'on' : ''} onClick={(e) => { e.stopPropagation(); onSeek(s.s); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') onSeek(s.s); }} title={`Play from ${Math.floor(s.s)} s`}>{s.t} </span>
              : <span key={i}>{s.t} </span>;
          })}
        </p>
        {long && <button className="tx-more" onClick={(e) => { e.stopPropagation(); setMore(!more); }}>{more ? 'Show less' : 'Read more'}</button>}
      </div>
    );
  }
  if (!ai.enabled) return null;
  if (job === 'running' || job === 'queued' || (ai.auto && job !== 'error')) {
    return <div className="tx tx-wait" aria-live="polite"><span className="sr-only">Transcribing</span><i /><i /></div>;
  }
  const owner = ownerOf(a.blobId);
  return owner ? (
    <button className="tx-btn" onClick={(e) => { e.stopPropagation(); transcribeNow(owner.id, a.blobId); }}>
      {job === 'error' ? <><RotateCcw /> Couldn't transcribe · Retry</> : <><Type /> Transcribe</>}
    </button>
  ) : null;
}

/** X's "Translate post": a quiet link, the English text appears under the original. */
export function Translation({ n, offer }: { n: Note; offer?: boolean }) {
  const ai = useAi();
  const job = useJob(aKey(n.id));
  const [open, setOpen] = useState(false);
  const en = n.ai?.en && n.ai.lang !== 'en' ? n.ai.en : '';
  if (en) {
    return (
      <div className="tr" onClick={(e) => e.stopPropagation()}>
        <button className="link-btn" onClick={() => setOpen(!open)} aria-expanded={open}><Languages /> {open ? 'Hide translation' : 'See translation'}</button>
        {open && <div className="tr-box"><small>Translated from {langName(n.ai!.lang)} by AI</small><p>{en}</p></div>}
      </div>
    );
  }
  if (!offer || !ai.enabled || n.ai?.lang === 'en') return null;
  return (
    <div className="tr" onClick={(e) => e.stopPropagation()}>
      <button className="link-btn" onClick={() => { setOpen(true); analyzeNow(n.id); }} disabled={job === 'running'}>
        <Languages /> {job === 'running' ? 'Translating…' : job === 'error' ? 'Translation failed · Retry' : 'Translate'}
      </button>
    </div>
  );
}
