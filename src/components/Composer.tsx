import { useEffect, useRef, useState } from 'react';
import { Camera, ChevronLeft, ChevronUp, Lock, Mic, Pause, SendHorizontal, Trash2 } from 'lucide-react';
import { AUDIO_MAX_SECONDS, fmtTime, startAudio, type AudioSession, type AudioTake } from '../lib/recorder';
import { toast } from '../lib/ui';

const CANCEL_DX = -110; // slide left this far to discard (WhatsApp ≈ a third of the bar)
const LOCK_DY = -80;    // slide up this far to lock
const MIN_SECONDS = 0.7;

type Mode = 'idle' | 'starting' | 'holding' | 'locked' | 'binning';

/**
 * WhatsApp's composer, interaction for interaction:
 *  - the round button is a mic when the field is empty and morphs to send when you type
 *  - hold the mic: it grows and follows your thumb; release to send
 *  - slide left: "‹ Slide to cancel" shimmers and follows; past the threshold the mic drops into a bin
 *  - slide up: the lock pill collapses; you are hands-free with delete / pause / send
 *  - keyboard: Enter or Space on the mic starts a locked recording
 */
export function Composer({ onText, onVoice, onVideo, placeholder = 'Message', initialText = '' }: {
  onText?: (text: string) => void;
  onVoice: (take: AudioTake) => void | Promise<void>;
  onVideo: () => void;
  placeholder?: string;
  initialText?: string;
}) {
  const [text, setText] = useState(initialText);
  const [mode, setMode] = useState<Mode>('idle');
  const [drag, setDrag] = useState({ dx: 0, dy: 0 });
  const [elapsed, setElapsed] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [paused, setPaused] = useState(false);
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
      if (!s.paused()) setLevels((l) => [...l.slice(-59), s.level()]);
      if (e >= AUDIO_MAX_SECONDS) void finish();
    }, 70);
    return () => clearInterval(id);
  }, [mode]);
  useEffect(() => () => session.current?.cancel(), []);

  async function begin(locked: boolean) {
    setLevels([]); setElapsed(0); setPaused(false); setM('starting');
    try {
      const s = await startAudio();
      if (modeRef.current !== 'starting') { s.cancel(); return; } // released before the mic opened
      session.current = s;
      setM(locked ? 'locked' : 'holding');
      navigator.vibrate?.(20);
    } catch (e) {
      setM('idle');
      toast(e instanceof DOMException && e.name === 'NotAllowedError' ? 'Allow microphone access to record voice notes' : 'No microphone found');
    }
  }

  function discard() {
    session.current?.cancel(); session.current = null;
    setDrag({ dx: 0, dy: 0 });
    setM('binning');               // the mic-into-the-bin animation
    navigator.vibrate?.([10, 40, 10]);
    setTimeout(() => modeRef.current === 'binning' && setM('idle'), 950);
  }

  async function finish() {
    const s = session.current; if (!s) { setM('idle'); return; }
    session.current = null;
    setDrag({ dx: 0, dy: 0 });
    if (s.elapsed() < MIN_SECONDS) { s.cancel(); setM('idle'); toast('Hold to record, release to send'); return; }
    setM('idle');
    const take = await s.stop();
    await onVoice(take);
  }

  function togglePause() {
    const s = session.current; if (!s) return;
    if (s.paused()) s.resume(); else s.pause();
    setPaused(s.paused());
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
    const dx = Math.min(0, e.clientX - origin.current.x);
    const dy = Math.min(0, e.clientY - origin.current.y);
    // Like WhatsApp, the gesture commits to one axis.
    const axis = Math.abs(dx) > Math.abs(dy) ? { dx, dy: 0 } : { dx: 0, dy };
    setDrag(axis);
    if (axis.dx < CANCEL_DX) discard();
    else if (axis.dy < LOCK_DY && m === 'holding') { setM('locked'); setDrag({ dx: 0, dy: 0 }); navigator.vibrate?.(15); }
  };
  const onUp = () => {
    const m = modeRef.current;
    if (m === 'starting') { setM('idle'); toast('Hold to record, release to send'); return; }
    if (m === 'holding') void finish();
  };

  const sendText = () => { const t = text.trim(); if (t && onText) { onText(t); setText(''); } };
  const hasText = !!onText && !!text.trim();
  const live = mode === 'holding' || mode === 'starting';
  const lockProgress = Math.min(1, -drag.dy / -LOCK_DY);
  const cancelProgress = Math.min(1, -drag.dx / -CANCEL_DX);

  if (mode === 'locked') {
    return (
      <div className="composer locked" role="group" aria-label="Recording voice note">
        <div className="lk-top">
          <span className={`lk-time ${paused ? '' : 'rec'}`}>{fmtTime(elapsed)}</span>
          <div className="lk-wave" aria-hidden>
            {levels.map((l, i) => <span key={i} style={{ height: `${Math.max(10, l * 100)}%` }} />)}
          </div>
        </div>
        <div className="lk-actions">
          <button className="lk-btn" onClick={discard} aria-label="Delete recording"><Trash2 /></button>
          <button className={`lk-btn ${paused ? 'resume' : 'pause'}`} onClick={togglePause} aria-label={paused ? 'Resume recording' : 'Pause recording'}>
            {paused ? <Mic /> : <Pause fill="currentColor" />}
          </button>
          <button className="round-btn" onClick={() => void finish()} aria-label="Send voice note"><SendHorizontal /></button>
        </div>
      </div>
    );
  }

  return (
    <div className={`composer mode-${mode}`}>
      <div className="pill-field">
        {mode === 'binning' ? (
          <div className="bin-anim" aria-hidden>
            <span className="bin-mic"><Mic /></span>
            <span className="bin"><span className="bin-lid" /><Trash2 /></span>
          </div>
        ) : live ? (
          <div className="hold-row" role="status" aria-live="polite">
            <span className="hold-mic"><Mic /></span>
            <span className="hold-time">{fmtTime(elapsed)}</span>
            <span className="slide-cancel" style={{ transform: `translateX(${drag.dx * 0.8}px)`, opacity: 1 - cancelProgress * 0.7 }}>
              <ChevronLeft /> Slide to cancel
            </span>
          </div>
        ) : (
          <>
            {onText
              ? <textarea rows={1} value={text} placeholder={placeholder} aria-label="New entry"
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); sendText(); } }} />
              : <span className="pill-hint">{placeholder}</span>}
            <button className="pill-icon" onClick={onVideo} aria-label="Record a video journal" title="Video journal"><Camera /></button>
          </>
        )}
      </div>

      <div className="mic-slot">
        {mode === 'holding' && (
          <div className="lock-pill" style={{ height: `${96 - lockProgress * 44}px` }} aria-hidden>
            <Lock className={lockProgress > 0.6 ? 'closing' : ''} />
            <ChevronUp className="bounce" style={{ opacity: 1 - lockProgress }} />
          </div>
        )}
        <button
          className={`round-btn morph ${hasText ? 'is-send' : 'is-mic'} ${live ? 'live' : ''}`}
          style={live ? { transform: `translate(${drag.dx}px, ${drag.dy}px) scale(1.55)` } : undefined}
          aria-label={hasText ? 'Send' : 'Hold to record a voice note'}
          title={hasText ? 'Send' : 'Hold to record · slide ← to cancel · slide ↑ to lock'}
          onClick={hasText ? sendText : undefined}
          onPointerDown={hasText ? undefined : onDown}
          onPointerMove={hasText ? undefined : onMove}
          onPointerUp={hasText ? undefined : onUp}
          onPointerCancel={hasText ? undefined : () => { if (modeRef.current === 'holding') discard(); }}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => { if (!hasText && (e.key === 'Enter' || e.key === ' ') && mode === 'idle') { e.preventDefault(); void begin(true); } }}>
          <span className="morph-icon mic"><Mic /></span>
          <span className="morph-icon send"><SendHorizontal /></span>
        </button>
      </div>
    </div>
  );
}
