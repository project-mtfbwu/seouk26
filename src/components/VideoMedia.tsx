import { useState } from 'react';
import { Play, Loader2 } from 'lucide-react';
import type { Attachment } from '../lib/types';
import { mediaUrl } from '../lib/store';
import { fmtTime, readyForSeeking } from '../lib/recorder';
import { TranscriptBlock } from './Transcript';

/** X-style media: rounded, hairline border, duration chip; decrypts and plays inline on tap. */
export function VideoMedia({ a }: { a: Attachment }) {
  const [url, setUrl] = useState<string>();
  const [loading, setLoading] = useState(false);
  async function load(e: React.MouseEvent) {
    e.stopPropagation();
    setLoading(true);
    try { setUrl(await mediaUrl(a)); } finally { setLoading(false); }
  }
  const tx = <div className="vid-tx" onClick={(e) => e.stopPropagation()}><TranscriptBlock a={a} /></div>;
  if (url) return (
    <>
      <div className="media" onClick={(e) => e.stopPropagation()}>
        <video src={url} controls autoPlay playsInline poster={a.thumb}
          onLoadedMetadata={(e) => { const v = e.currentTarget; if (v.duration === Infinity) void readyForSeeking(v).then(() => v.play()); }} />
      </div>
      {tx}
    </>
  );
  return (
    <>
      <button className="media poster" onClick={load} aria-label="Play video journal">
        {a.thumb ? <img src={a.thumb} alt="" /> : <div className="poster-blank" />}
        <span className="media-play">{loading ? <Loader2 className="spin" /> : <Play fill="currentColor" />}</span>
        <span className="media-dur">{fmtTime(a.duration)}</span>
      </button>
      {tx}
    </>
  );
}
