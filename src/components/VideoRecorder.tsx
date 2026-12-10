import { useEffect, useRef, useState } from 'react';
import { fmtTime, openCamera, posterFrame, readyForSeeking, recordVideo, VIDEO_MAX_SECONDS } from '../lib/recorder';
import { addMedia } from '../lib/store';
import type { Attachment } from '../lib/types';
import { Icon } from './Icon';

type Phase = 'camera' | 'recording' | 'review' | 'saving';

/** Full-screen video journal recorder: preview, record, review, then encrypt and save. */
export function VideoRecorder({ onClose, onSaved }: { onClose: () => void; onSaved: (a: Attachment) => void }) {
  const live = useRef<HTMLVideoElement>(null);
  const review = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const rec = useRef<ReturnType<typeof recordVideo> | null>(null);
  const thumb = useRef<string | undefined>(undefined);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [phase, setPhase] = useState<Phase>('camera');
  const [elapsed, setElapsed] = useState(0);
  const [take, setTake] = useState<{ blob: Blob; mime: string; duration: number; url: string }>();
  const [err, setErr] = useState('');
  const [camReady, setCamReady] = useState(false);

  useEffect(() => {
    if (phase !== 'camera') return;
    let cancelled = false;
    setCamReady(false);
    openCamera(facing).then((s) => {
      if (cancelled) { s.getTracks().forEach((t) => t.stop()); return; }
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = s;
      if (live.current) live.current.srcObject = s;
      setCamReady(true);
    }).catch((e) => setErr(e?.name === 'NotAllowedError' ? 'Camera permission was denied.' : 'No camera available.'));
    return () => { cancelled = true; };
  }, [facing, phase]);

  useEffect(() => () => { stream.current?.getTracks().forEach((t) => t.stop()); }, []);
  useEffect(() => () => { if (take) URL.revokeObjectURL(take.url); }, [take]);

  useEffect(() => {
    if (phase !== 'recording') return;
    const id = setInterval(() => {
      const e = rec.current?.elapsed() ?? 0;
      setElapsed(e);
      if (e >= VIDEO_MAX_SECONDS) void stop();
    }, 200);
    return () => clearInterval(id);
  }, [phase]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && phase !== 'recording' && phase !== 'saving') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, onClose]);

  function start() {
    if (!stream.current) return;
    rec.current = recordVideo(stream.current);
    thumb.current = undefined;
    // Grab the poster from the live camera; seeking a fresh WebM to draw a frame is unreliable.
    setTimeout(() => { if (live.current?.videoWidth) posterFrame(live.current).then((t) => { thumb.current = t; }).catch(() => undefined); }, 700);
    setElapsed(0); setPhase('recording');
  }
  async function stop() {
    const r = rec.current; if (!r) return;
    rec.current = null;
    const t = await r.stop();
    stream.current?.getTracks().forEach((x) => x.stop());
    stream.current = null;
    setTake({ ...t, url: URL.createObjectURL(t.blob) });
    setPhase('review');
  }
  async function save() {
    if (!take || !review.current) return;
    setPhase('saving');
    try {
      const v = review.current;
      v.pause();
      const poster = thumb.current ?? (v.videoWidth ? await posterFrame(v).catch(() => undefined) : undefined);
      const a = await addMedia(take.blob, { kind: 'video', mime: take.mime, duration: take.duration, thumb: poster });
      onSaved(a);
    } catch (e) { console.error(e); setErr('Could not save this video.'); setPhase('review'); }
  }

  return (
    <div className="vr" role="dialog" aria-modal="true" aria-label="Record a video journal">
      <div className="vr-top">
        <button className="icon-btn on-dark" onClick={onClose} disabled={phase === 'recording' || phase === 'saving'} aria-label="Close"><Icon name="close" /></button>
        <span className="vr-title"><Icon name="lock" /> Video journal · encrypted on this device</span>
        {phase === 'camera' && <button className="icon-btn on-dark" onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))} aria-label="Switch camera"><Icon name="refresh" /></button>}
      </div>
      <div className="vr-stage">
        {err && <div className="vr-err"><Icon name="warning" /> {err}</div>}
        {phase === 'camera' || phase === 'recording'
          ? <video ref={live} autoPlay muted playsInline className={facing === 'user' ? 'mirror' : ''} />
          : <video ref={review} src={take?.url} controls playsInline autoPlay onLoadedMetadata={(e) => void readyForSeeking(e.currentTarget)} />}
        {phase === 'recording' && (
          <div className="vr-timer mono"><span className="rec-dot" /> {fmtTime(elapsed)} / {fmtTime(VIDEO_MAX_SECONDS)}</div>
        )}
      </div>
      <div className="vr-controls">
        {phase === 'camera' && <button className="shutter" onClick={start} aria-label="Start recording" disabled={!!err || !camReady}><span /></button>}
        {phase === 'recording' && <button className="shutter stop" onClick={() => void stop()} aria-label="Stop recording"><span /></button>}
        {(phase === 'review' || phase === 'saving') && (
          <>
            <button className="btn secondary" onClick={() => { setTake(undefined); setPhase('camera'); }} disabled={phase === 'saving'}><Icon name="debug-restart" /> Retake</button>
            <button className="btn" onClick={() => void save()} disabled={phase === 'saving'}>
              <Icon name={phase === 'saving' ? 'loading' : 'lock'} spin={phase === 'saving'} /> {phase === 'saving' ? 'Encrypting…' : 'Encrypt & save'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
