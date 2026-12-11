import { useEffect, useRef, useState } from 'react';
import { Mic, Pause, Play, Loader2 } from 'lucide-react';
import type { Attachment } from '../lib/types';
import { mediaUrl } from '../lib/store';
import { fmtTime, readyForSeeking } from '../lib/recorder';
import { markPlayed, usePlayed } from '../lib/ui';
import { Avatar } from './Avatar';
import { TranscriptBlock } from './Transcript';

const SPEEDS = [1, 1.5, 2];

/**
 * WhatsApp-style voice note: play button, scrubbable waveform with a dot,
 * duration under it, avatar with a mic badge that is green until you have
 * listened and blue after; while playing the avatar becomes a speed pill.
 */
export function VoiceNote({ a }: { a: Attachment }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [t, setT] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [err, setErr] = useState(false);
  const played = usePlayed(a.blobId);
  const raf = useRef(0);

  useEffect(() => () => { audio.current?.pause(); cancelAnimationFrame(raf.current); }, []);
  useEffect(() => {
    const h = (e: Event) => { if ((e as CustomEvent).detail !== a.blobId) audio.current?.pause(); };
    document.addEventListener('sk:play', h);
    return () => document.removeEventListener('sk:play', h);
  }, [a.blobId]);

  async function ensure() {
    if (audio.current) return audio.current;
    setLoading(true);
    try {
      const el = new Audio(await mediaUrl(a));
      el.preload = 'auto';
      await readyForSeeking(el);
      el.onended = () => { setPlaying(false); setT(0); cancelAnimationFrame(raf.current); };
      el.onpause = () => { setPlaying(false); cancelAnimationFrame(raf.current); };
      el.onplay = () => {
        setPlaying(true);
        const loop = () => { setT(el.currentTime); raf.current = requestAnimationFrame(loop); }; // smooth dot, like WhatsApp
        loop();
      };
      audio.current = el;
      return el;
    } catch (e) { console.error(e); setErr(true); return null; }
    finally { setLoading(false); }
  }

  async function toggle() {
    const el = await ensure(); if (!el) return;
    if (el.paused) {
      document.dispatchEvent(new CustomEvent('sk:play', { detail: a.blobId }));
      el.playbackRate = speed;
      await el.play(); markPlayed(a.blobId);
    } else el.pause();
  }

  async function seek(e: React.PointerEvent<HTMLDivElement>) {
    if (e.type === 'pointermove' && !(e.buttons & 1)) return;
    const r = e.currentTarget.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const el = await ensure(); if (!el) return;
    el.currentTime = frac * a.duration; setT(el.currentTime);
  }

  const cycle = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next); if (audio.current) audio.current.playbackRate = next;
  };

  const peaks = a.peaks?.length ? a.peaks : Array(48).fill(0.3);
  const p = a.duration ? Math.min(1, t / a.duration) : 0;
  const started = playing || t > 0;
  const seekTo = async (sec: number) => {
    const el = await ensure(); if (!el) return;
    el.currentTime = Math.min(a.duration, sec); setT(el.currentTime);
    if (el.paused) void toggle();
  };
  return (
    <div className="vn-box">
    <div className={`vn ${played ? 'played' : ''} ${playing ? 'playing' : ''}`}>
      <button className="vn-play" onClick={toggle} aria-label={playing ? 'Pause voice note' : 'Play voice note'}>
        {loading ? <Loader2 className="spin" /> : playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
      </button>
      <div className="vn-body">
        <div className="vn-wave" role="slider" tabIndex={0} aria-label="Seek" aria-valuemin={0} aria-valuemax={Math.round(a.duration)} aria-valuenow={Math.round(t)}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); void seek(e); }} onPointerMove={seek}
          onKeyDown={async (e) => { const el = await ensure(); if (!el) return; if (e.key === 'ArrowRight') el.currentTime = Math.min(a.duration, el.currentTime + 5); if (e.key === 'ArrowLeft') el.currentTime = Math.max(0, el.currentTime - 5); setT(el.currentTime); }}>
          {peaks.map((v, i) => <span key={i} className={i / peaks.length < p ? 'on' : ''} style={{ height: `${Math.round(v * 100)}%` }} />)}
          <b className="vn-dot" style={{ left: `${p * 100}%` }} />
        </div>
        <div className="vn-meta">{err ? 'Could not load' : fmtTime(started ? t : a.duration)}</div>
      </div>
      {playing || t > 0
        ? <button className="vn-speed" onClick={cycle} aria-label={`Playback speed ${speed}×`}>{speed}×</button>
        : <Avatar size={44} badge={<span className="vn-badge"><Mic /></span>} />}
    </div>
    <TranscriptBlock a={a} time={started ? t : undefined} onSeek={seekTo} />
    </div>
  );
}
