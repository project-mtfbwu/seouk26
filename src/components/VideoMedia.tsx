import { useEffect, useRef, useState } from 'react';
import { Play, Loader2, Maximize, Minimize } from 'lucide-react';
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
  // Our own fullscreen: the whole player (video + overlay) goes fullscreen, not the bare <video>,
  // so the overlay stays. Where the Fullscreen API is missing (iPhone) it fills the screen with CSS.
  const box = useRef<HTMLDivElement>(null);
  const [fs, setFs] = useState(false);
  useEffect(() => {
    const on = () => setFs(document.fullscreenElement === box.current && !!box.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  useEffect(() => {
    if (!fs || document.fullscreenElement) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setFs(false); };
    document.documentElement.classList.add('media-fs-open');
    window.addEventListener('keydown', esc);
    return () => { document.documentElement.classList.remove('media-fs-open'); window.removeEventListener('keydown', esc); };
  }, [fs]);
  function toggleFs(e?: React.SyntheticEvent) {
    e?.preventDefault(); e?.stopPropagation();
    const el = box.current; if (!el) return;
    if (document.fullscreenElement) { void document.exitFullscreen(); return; }
    if (fs) { setFs(false); return; }
    if (el.requestFullscreen) el.requestFullscreen().then(() => setFs(true), () => setFs(true));
    else setFs(true);
  }
  async function load(e: React.MouseEvent) {
    e.stopPropagation();
    setLoading(true);
    try { setUrl(await mediaUrl(a)); } finally { setLoading(false); }
  }
  const tx = <div className="vid-tx" onClick={(e) => e.stopPropagation()}><TranscriptBlock a={a} /></div>;
  if (url) return (
    <>
      <div ref={box} className={`media${fs ? ' fs' : ''}`} onClick={(e) => e.stopPropagation()}>
        <video ref={vid} src={url} controls controlsList="nofullscreen" autoPlay playsInline onDoubleClick={toggleFs} poster={a.thumb} onSeeked={(e) => setPos(e.currentTarget.currentTime)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
          onLoadedMetadata={(e) => { const v = e.currentTarget; if (v.videoWidth) { box.current?.style.setProperty('--ar', `${v.videoWidth} / ${v.videoHeight}`); box.current?.style.setProperty('--arn', String(v.videoWidth / v.videoHeight)); } if (v.duration === Infinity) void readyForSeeking(v).then(() => v.play()); }} />
        {hud && <VideoHud n={n} duration={a.duration} pos={pos} state={playing ? 'play' : 'paused'} />}
        <button className="media-fs-btn" onClick={toggleFs} aria-label={fs ? 'Exit full screen' : 'Full screen'}>{fs ? <Minimize /> : <Maximize />}</button>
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
