import { useEffect, useRef, useState } from 'react';
import { Play, Pause, Loader2, Maximize, Minimize, Volume2, VolumeX } from 'lucide-react';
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
  // follow the playhead every frame while playing: the overlay's clock and timecode and the seek bar run live
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const loop = () => { if (vid.current) setPos(vid.current.currentTime); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
  const [loading, setLoading] = useState(false);
  // Our own control bar (the browser's controls would take only the bare <video> full screen)
  const [len, setLen] = useState(a.duration);
  const [muted, setMuted] = useState(false);
  const [bar, setBar] = useState(true);
  const hideT = useRef<number | undefined>(undefined);
  const poke = () => { setBar(true); window.clearTimeout(hideT.current); hideT.current = window.setTimeout(() => { if (vid.current && !vid.current.paused) setBar(false); }, 2500); };
  useEffect(() => () => window.clearTimeout(hideT.current), []);
  useEffect(() => { if (!playing) setBar(true); else poke(); }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps
  const togglePlay = () => { const v = vid.current; if (!v) return; if (v.paused) void v.play(); else v.pause(); };
  const seek = (t: number) => { const v = vid.current; if (!v) return; v.currentTime = t; setPos(t); };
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
      <div ref={box} className={`media player${fs ? ' fs' : ''}${bar ? ' bar-on' : ''}`} onClick={(e) => e.stopPropagation()} onPointerMove={poke}
        onKeyDown={(e) => { if (e.key === ' ' || e.key === 'k') { e.preventDefault(); togglePlay(); } else if (e.key === 'f') toggleFs(); }}>
        <video ref={vid} src={url} autoPlay playsInline poster={a.thumb} muted={muted}
          onClick={() => { if (!bar) poke(); else togglePlay(); }} onDoubleClick={toggleFs}
          onSeeked={(e) => setPos(e.currentTarget.currentTime)} onTimeUpdate={(e) => { if (!playing) setPos(e.currentTarget.currentTime); }}
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
          onLoadedMetadata={(e) => { const v = e.currentTarget; if (v.videoWidth) { box.current?.style.setProperty('--ar', `${v.videoWidth} / ${v.videoHeight}`); box.current?.style.setProperty('--arn', String(v.videoWidth / v.videoHeight)); } if (isFinite(v.duration)) setLen(v.duration); else void readyForSeeking(v).then(() => { if (isFinite(v.duration)) setLen(v.duration); void v.play(); }); }} />
        {hud && <VideoHud n={n} duration={len} pos={pos} state={playing ? 'play' : 'paused'} />}
        <div className="vc" onPointerDown={poke} onFocus={poke}>
          <button className="vc-btn" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'}>{playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}</button>
          <span className="vc-time">{fmtTime(pos)} / {fmtTime(len)}</span>
          <input className="vc-seek" type="range" min={0} max={len || 0} step={0.05} value={Math.min(pos, len || 0)} aria-label="Seek" aria-valuetext={`${fmtTime(pos)} of ${fmtTime(len)}`}
            style={{ '--p': `${len ? (pos / len) * 100 : 0}%` } as React.CSSProperties} onChange={(e) => seek(Number(e.currentTarget.value))} />
          <button className="vc-btn" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Unmute' : 'Mute'}>{muted ? <VolumeX /> : <Volume2 />}</button>
          <button className="vc-btn" onClick={toggleFs} aria-label={fs ? 'Exit full screen' : 'Full screen'}>{fs ? <Minimize /> : <Maximize />}</button>
        </div>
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
