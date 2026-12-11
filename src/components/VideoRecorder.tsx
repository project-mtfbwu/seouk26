import { useEffect, useRef, useState } from 'react';
import { Loader2, RotateCcw, SwitchCamera, X, Lock } from 'lucide-react';
import { fmtTime, openCamera, posterFrame, readyForSeeking, recordVideo, VIDEO_MAX_SECONDS } from '../lib/recorder';
import { addMedia } from '../lib/store';
import { getPrefs } from '../lib/overviewStore';
import { VideoHud, useHudOn } from './VideoHud';
import type { Attachment } from '../lib/types';

type Phase = 'camera' | 'recording' | 'review' | 'saving';
type Take = { blob: Blob; mime: string; duration: number; url: string };
const R = 44, C = 2 * Math.PI * R;

/**
 * Instagram/Snapchat camera: full-bleed preview, shutter ring that fills as you
 * record, flip camera, then a looping review with Retake / Save.
 */
export function VideoRecorder({ onClose, onSaved }: { onClose: () => void; onSaved: (a: Attachment) => void }) {
  const live = useRef<HTMLVideoElement>(null);
  const review = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const rec = useRef<ReturnType<typeof recordVideo> | null>(null);
  const thumb = useRef<string | undefined>(undefined);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [phase, setPhase] = useState<Phase>('camera');
  const takeRef = useRef<Take | undefined>(undefined);
  const hud = useHudOn();
  const [elapsed, setElapsed] = useState(0);
  const [take, setTake] = useState<Take>();
  const [err, setErr] = useState('');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (phase !== 'camera') return;
    let cancelled = false;
    setReady(false);
    openCamera(facing).then((s) => {
      if (cancelled) { s.getTracks().forEach((t) => t.stop()); return; }
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = s;
      if (live.current) live.current.srcObject = s;
      setReady(true);
    }).catch((e) => setErr(e?.name === 'NotAllowedError' ? 'Allow camera access to record a video journal.' : 'No camera found.'));
    return () => { cancelled = true; };
  }, [facing, phase]);

  useEffect(() => () => { stream.current?.getTracks().forEach((t) => t.stop()); }, []);
  useEffect(() => () => { if (take) URL.revokeObjectURL(take.url); }, [take]);
  useEffect(() => {
    if (phase !== 'recording') return;
    let id = 0;
    const loop = () => {
      const e = rec.current?.elapsed() ?? 0;
      setElapsed(e);
      if (e >= VIDEO_MAX_SECONDS) void stop(); else id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, [phase]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && (phase === 'camera' || phase === 'review')) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, onClose]);

  function start() {
    if (!stream.current) return;
    rec.current = recordVideo(stream.current);
    thumb.current = undefined;
    // Poster comes from the live camera; seeking a fresh WebM to draw a frame is unreliable.
    setTimeout(() => { if (live.current?.videoWidth) posterFrame(live.current).then((t) => { thumb.current = t; }).catch(() => undefined); }, 700);
    navigator.vibrate?.(20);
    setElapsed(0); setPhase('recording');
  }
  async function stop() {
    const r = rec.current; if (!r) return;
    rec.current = null;
    const t = await r.stop();
    stream.current?.getTracks().forEach((x) => x.stop());
    stream.current = null;
    const next = { ...t, url: URL.createObjectURL(t.blob) };
    setTake(next); takeRef.current = next;
    // Settings → Recording: save straight to the journal (default), or show Retake / Save first
    if (getPrefs().reviewVideo) setPhase('review'); else void save(next);
  }
  async function save(take = takeRef.current) {
    if (!take) return;
    setPhase('saving');
    try {
      const v = review.current;
      v?.pause();
      const poster = thumb.current ?? (v?.videoWidth ? await posterFrame(v).catch(() => undefined) : undefined);
      onSaved(await addMedia(take.blob, { kind: 'video', mime: take.mime, duration: take.duration, thumb: poster }));
    } catch (e) { console.error(e); setErr('Could not save this video.'); setPhase('review'); }
  }

  const progress = Math.min(1, elapsed / VIDEO_MAX_SECONDS);
  return (
    <div className="cam" role="dialog" aria-modal="true" aria-label="Record a video journal">
      {phase === 'camera' || phase === 'recording'
        ? <video ref={live} autoPlay muted playsInline className={`cam-feed ${facing === 'user' ? 'mirror' : ''}`} />
        : <video ref={review} src={take?.url} autoPlay loop playsInline className="cam-feed" onLoadedMetadata={(e) => void readyForSeeking(e.currentTarget).then(() => e.currentTarget?.play())} />}

      {hud && (phase === 'camera' || phase === 'recording') && <VideoHud live duration={phase === 'recording' ? elapsed : 0} state={phase === 'recording' ? 'rec' : 'ready'} />}
      <div className="cam-top">
        <button className="cam-icon" onClick={onClose} disabled={phase === 'recording' || phase === 'saving'} aria-label="Close"><X /></button>
        {phase === 'recording'
          ? <span className="cam-timer"><i /> {fmtTime(elapsed)}</span>
          : <span className="cam-label"><Lock /> Encrypted on this device</span>}
        <span className="cam-icon-spacer" />
      </div>

      {err && <div className="cam-err">{err}</div>}

      <div className="cam-bottom">
        {(phase === 'camera' || phase === 'recording') && (
          <>
            <span className="cam-side" />
            <button className={`shutter ${phase === 'recording' ? 'rec' : ''}`} disabled={!ready || !!err}
              onClick={phase === 'recording' ? () => void stop() : start} aria-label={phase === 'recording' ? 'Stop recording' : 'Start recording'}>
              <svg viewBox="0 0 100 100" aria-hidden>
                <circle cx="50" cy="50" r={R} className="ring-bg" />
                <circle cx="50" cy="50" r={R} className="ring-fg" strokeDasharray={C} strokeDashoffset={C * (1 - progress)} />
              </svg>
              <span className="shutter-core" />
            </button>
            <span className="cam-side">
              {phase === 'camera' && <button className="cam-icon" onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))} aria-label="Switch camera"><SwitchCamera /></button>}
            </span>
          </>
        )}
        {(phase === 'review' || phase === 'saving') && (
          <>
            <button className="cam-ghost" onClick={() => { setTake(undefined); takeRef.current = undefined; setPhase('camera'); }} disabled={phase === 'saving'}><RotateCcw /> Retake</button>
            <button className="cam-save" onClick={() => void save()} disabled={phase === 'saving'}>
              {phase === 'saving' ? <><Loader2 className="spin" /> Encrypting…</> : <>Save to journal</>}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
