import { useEffect, useRef, useState } from 'react';
import type { Attachment } from '../lib/types';
import { mediaUrl } from '../lib/store';
import { fmtTime, readyForSeeking } from '../lib/recorder';
import { Icon } from './Icon';

const SPEEDS = [1, 1.5, 2];

/** Voice note player: play/pause, tap-or-drag-to-seek waveform, playback speed. */
export function VoiceBubble({ a }: { a: Attachment }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [t, setT] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [err, setErr] = useState('');

  useEffect(() => () => { audio.current?.pause(); }, []);

  async function ensure() {
    if (audio.current) return audio.current;
    setLoading(true);
    try {
      const el = new Audio(await mediaUrl(a));
      el.preload = 'auto';
      el.playbackRate = speed;
      el.ontimeupdate = () => setT(el.currentTime);
      el.onended = () => { setPlaying(false); setT(0); };
      el.onpause = () => setPlaying(false);
      el.onplay = () => setPlaying(true);
      await readyForSeeking(el);
      audio.current = el;
      return el;
    } catch (e) {
      setErr('Could not load'); console.error(e); return null;
    } finally { setLoading(false); }
  }

  async function toggle() {
    const el = await ensure();
    if (!el) return;
    if (el.paused) { document.dispatchEvent(new CustomEvent('hn:play', { detail: a.blobId })); await el.play(); } else el.pause();
  }

  // Only one voice note plays at a time, like a chat app.
  useEffect(() => {
    const h = (e: Event) => { if ((e as CustomEvent).detail !== a.blobId) audio.current?.pause(); };
    document.addEventListener('hn:play', h);
    return () => document.removeEventListener('hn:play', h);
  }, [a.blobId]);

  async function seek(e: React.PointerEvent<HTMLDivElement>) {
    if (e.type === 'pointermove' && e.buttons !== 1) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const el = await ensure();
    if (!el) return;
    el.currentTime = frac * a.duration;
    setT(el.currentTime);
  }

  function cycleSpeed() {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    if (audio.current) audio.current.playbackRate = next;
  }

  const peaks = a.peaks?.length ? a.peaks : Array(48).fill(0.3);
  const progress = a.duration ? Math.min(1, t / a.duration) : 0;
  return (
    <div className="voice" data-playing={playing || undefined}>
      <button className="voice-play" onClick={toggle} aria-label={playing ? 'Pause voice note' : 'Play voice note'}>
        <Icon name={loading ? 'loading' : playing ? 'debug-pause' : 'play'} spin={loading} />
      </button>
      <div className="voice-main">
        <div className="wave" role="slider" aria-label="Seek" aria-valuemin={0} aria-valuemax={Math.round(a.duration)} aria-valuenow={Math.round(t)}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); void seek(e); }} onPointerMove={seek}>
          {peaks.map((p, i) => (
            <span key={i} className={i / peaks.length < progress ? 'on' : ''} style={{ height: `${Math.round(p * 100)}%` }} />
          ))}
          <b className="wave-knob" style={{ left: `${progress * 100}%` }} />
        </div>
        <div className="voice-meta">
          <span className="mono">{err || fmtTime(playing || t ? t : a.duration)}</span>
          <button className="chip" onClick={cycleSpeed} aria-label="Playback speed">{speed}×</button>
        </div>
      </div>
      <Icon name="mic" className="voice-badge" />
    </div>
  );
}
