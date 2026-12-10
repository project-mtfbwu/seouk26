import { useEffect, useRef, useState } from 'react';
import { AUDIO_MAX_SECONDS, fmtTime, startAudio, type AudioSession, type AudioTake } from '../lib/recorder';
import { Icon } from './Icon';

const CANCEL_DX = -90;  // slide left this far to discard
const LOCK_DY = -70;    // slide up this far to go hands-free
const MIN_SECONDS = 0.6;

type Mode = 'idle' | 'starting' | 'holding' | 'locked';

/**
 * Chat-style composer. Hold the mic to record, release to send; slide left
 * to cancel; slide up to lock and keep recording hands-free. Keyboard users
 * press Enter/Space on the mic to start a locked recording.
 */
export function Composer({ onText, onVoice, onVideo, placeholder = 'Write something…' }: {
  onText?: (text: string) => void;
  onVoice: (take: AudioTake) => void | Promise<void>;
  onVideo: () => void;
  placeholder?: string;
}) {
  const [text, setText] = useState('');
  const [mode, setMode] = useState<Mode>('idle');
  const [drag, setDrag] = useState({ dx: 0, dy: 0 });
  const [elapsed, setElapsed] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [hint, setHint] = useState('');
  const session = useRef<AudioSession | null>(null);
  const origin = useRef({ x: 0, y: 0 });
  const modeRef = useRef<Mode>('idle');
  const setM = (m: Mode) => { modeRef.current = m; setMode(m); };

  useEffect(() => {
    if (mode !== 'holding' && mode !== 'locked') return;
    const id = setInterval(() => {
      const s = session.current; if (!s) return;
      const e = s.elapsed();
      setElapsed(e);
      setLevels((l) => [...l.slice(-39), s.level()]);
      if (e >= AUDIO_MAX_SECONDS) void finish();
    }, 80);
    return () => clearInterval(id);
  }, [mode]);

  useEffect(() => () => session.current?.cancel(), []);

  async function begin(locked: boolean) {
    setHint(''); setLevels([]); setElapsed(0); setM('starting');
    try {
      const s = await startAudio();
      if (modeRef.current !== 'starting') { s.cancel(); return; } // released before the mic opened
      session.current = s;
      setM(locked ? 'locked' : 'holding');
      navigator.vibrate?.(15);
    } catch (e) {
      setM('idle');
      setHint(e instanceof DOMException && e.name === 'NotAllowedError' ? 'Microphone permission was denied.' : 'No microphone available.');
    }
  }

  function cancel() {
    session.current?.cancel(); session.current = null;
    setM('idle'); setDrag({ dx: 0, dy: 0 });
  }

  async function finish() {
    const s = session.current; if (!s) return cancel();
    session.current = null;
    if (s.elapsed() < MIN_SECONDS) { s.cancel(); setM('idle'); setHint('Hold to record, release to send'); return; }
    setM('idle'); setDrag({ dx: 0, dy: 0 });
    const take = await s.stop();
    await onVoice(take);
  }

  const onDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || mode !== 'idle') return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    origin.current = { x: e.clientX, y: e.clientY };
    void begin(false);
  };
  const onMove = (e: React.PointerEvent) => {
    const m = modeRef.current;
    if (m !== 'holding' && m !== 'starting') return;
    const dx = Math.min(0, e.clientX - origin.current.x), dy = Math.min(0, e.clientY - origin.current.y);
    setDrag({ dx, dy });
    if (dx < CANCEL_DX) { cancel(); setHint('Recording discarded'); }
    else if (dy < LOCK_DY && m === 'holding') { setM('locked'); setDrag({ dx: 0, dy: 0 }); navigator.vibrate?.(10); }
  };
  const onUp = () => {
    const m = modeRef.current;
    if (m === 'starting') { setM('idle'); setHint('Hold to record, release to send'); return; }
    if (m === 'holding') void finish();
  };

  const sendText = () => { const t = text.trim(); if (t && onText) { onText(t); setText(''); } };
  const recording = mode === 'holding' || mode === 'locked';

  return (
    <div className={`composer mode-${mode}`}>
      {recording ? (
        <div className="rec-bar" role="status" aria-live="polite">
          {mode === 'locked'
            ? <button className="icon-btn danger" onClick={cancel} aria-label="Discard recording"><Icon name="trash" /></button>
            : <span className="rec-dot" />}
          <span className="mono rec-time">{fmtTime(elapsed)}</span>
          <div className="rec-meter" aria-hidden>
            {levels.map((l, i) => <span key={i} style={{ height: `${Math.max(8, l * 100)}%` }} />)}
          </div>
          {mode === 'holding' && (
            <span className="rec-slide" style={{ transform: `translateX(${drag.dx * 0.6}px)`, opacity: 1 + drag.dx / 120 }}>
              <Icon name="chevron-left" /> slide to cancel
            </span>
          )}
        </div>
      ) : (
        <>
          {onText ? (
            <textarea className="composer-input" rows={1} value={text} placeholder={placeholder} aria-label="New entry"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendText(); } }} />
          ) : <span className="composer-hint">{hint || 'Hold the mic to record a voice note'}</span>}
          <button className="icon-btn" onClick={onVideo} aria-label="Record a video journal" title="Record a video journal">
            <Icon name="device-camera-video" />
          </button>
        </>
      )}

      {mode === 'locked' ? (
        <button className="mic-btn send" onClick={() => void finish()} aria-label="Send voice note"><Icon name="send" /></button>
      ) : onText && text.trim() && !recording ? (
        <button className="mic-btn send" onClick={sendText} aria-label="Save entry"><Icon name="send" /></button>
      ) : (
        <div className="mic-wrap">
          {mode === 'holding' && (
            <div className="lock-hint" style={{ transform: `translateY(${Math.max(drag.dy, LOCK_DY)}px)` }} aria-hidden>
              <Icon name={drag.dy < LOCK_DY / 2 ? 'lock' : 'unlock'} /><Icon name="chevron-up" />
            </div>
          )}
          <button className={`mic-btn ${recording || mode === 'starting' ? 'live' : ''}`}
            aria-label="Hold to record a voice note" title="Hold to record · slide ← cancel · slide ↑ lock"
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={cancel}
            onContextMenu={(e) => e.preventDefault()}
            onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && mode === 'idle') { e.preventDefault(); void begin(true); } }}>
            <Icon name="mic" />
          </button>
        </div>
      )}
      {hint && onText && !recording && <div className="composer-toast" role="status">{hint}</div>}
    </div>
  );
}
