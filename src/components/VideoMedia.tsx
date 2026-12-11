import { useEffect, useRef, useState } from 'react';
import { Play, Loader2 } from 'lucide-react';
import type { Attachment } from '../lib/types';
import { mediaUrl } from '../lib/store';
import { fmtTime, readyForSeeking } from '../lib/recorder';
import { TranscriptBlock } from './Transcript';
import { VideoHud, useHudOn } from './VideoHud';
import type { Note } from '../lib/types';

/** X-style media: rounded, hairline border, duration chip; decrypts and plays inline on tap. */
export function VideoMedia({ a, n }: { a: Attachment; n?: Note }) {
  const [url, setUrl] = useState<string>();
  const [playing, setPlaying] = useState(false);
  const hud = useHudOn();
  const vid = useRef<HTMLVideoElement>(null);
  const [pos, setPos] = useState(0);
  // follow the playhead every frame while playing, so the overlay's clock and timecode run live
  useEffect(() => {
    if (!playing || !hud) return;
    let raf = 0;
    const loop = () => { if (vid.current) setPos(vid.current.currentTime); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, hud]);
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
        <video ref={vid} src={url} controls autoPlay playsInline poster={a.thumb} onSeeked={(e) => setPos(e.currentTarget.currentTime)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
          onLoadedMetadata={(e) => { const v = e.currentTarget; if (v.duration === Infinity) void readyForSeeking(v).then(() => v.play()); }} />
        {hud && <VideoHud n={n} duration={a.duration} pos={pos} state={playing ? 'play' : 'paused'} />}
      </div>
      {tx}
    </>
  );
  return (
    <>
      {/* the overlay sits beside the button, not in it, so the button's name stays "Play video journal, …" */}
      <div className="media poster">
        <button className="poster-hit" onClick={load} aria-label={`Play video journal, ${fmtTime(a.duration)}`}>
          {a.thumb ? <img src={a.thumb} alt="" /> : <div className="poster-blank" />}
          <span className="media-play">{loading ? <Loader2 className="spin" /> : <Play fill="currentColor" />}</span>
          {!hud && <span className="media-dur">{fmtTime(a.duration)}</span>}
        </button>
        {hud && <VideoHud n={n} duration={a.duration} state="ready" />}
      </div>
      {tx}
    </>
  );
}
