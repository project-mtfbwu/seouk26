import { useEffect, useRef, useState } from 'react';
import { Check, Mic, Pause, Play, SkipForward, Square, X } from 'lucide-react';
import { addMedia, createNote } from '../lib/store';
import { startAudio, type AudioSession } from '../lib/recorder';
import { K, on, stepsFor, type DayMarks, type Habit, type HabitStep } from '../lib/habits';
import { setMark } from '../lib/habitStore';
import { toast } from '../lib/ui';
import { colorCss, nextUp } from './Habits';
import { getState } from '../lib/store';

const mmss = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const habitTag = (h: Habit) => h.title.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'habit';

/** A soft, low two-note chime (Web Audio, A3 then E4), so the end of a timer is heard without any sound file. */
function chime() {
  try {
    const ac = new AudioContext();
    [220, 330].forEach((f, i) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = f; o.type = 'sine';
      g.gain.setValueAtTime(0.0001, ac.currentTime + i * 0.25);
      g.gain.exponentialRampToValueAtTime(0.3, ac.currentTime + i * 0.25 + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + i * 0.25 + 0.9);
      o.connect(g).connect(ac.destination); o.start(ac.currentTime + i * 0.25); o.stop(ac.currentTime + i * 0.25 + 0.95);
    });
    setTimeout(() => void ac.close(), 1500);
  } catch { /* no audio */ }
  navigator.vibrate?.([80, 60, 80]);
}

/**
 * One step at a time, full screen (routine-player pattern). Timers keep their END
 * time rather than counting ticks, so they are right after the phone was locked
 * (browsers pause background pages). The screen is kept awake where allowed.
 */
export function SessionPlayer({ h, day, marks, onClose }: { h: Habit; day: string; marks: DayMarks | undefined; onClose: () => void }) {
  const steps = stepsFor(h, marks);
  const firstOpen = Math.max(0, steps.findIndex((s) => !on(marks, K.step(s.id))));
  const [i, setI] = useState(firstOpen);
  const [doneIds, setDone] = useState(() => new Set(steps.filter((s) => on(marks, K.step(s.id))).map((s) => s.id)));
  const step: HabitStep | undefined = steps[i];
  const finished = !step;

  useEffect(() => {
    let lock: WakeLockSentinel | undefined;
    navigator.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => undefined);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { void lock?.release().catch(() => undefined); window.removeEventListener('keydown', onKey); };
  }, [onClose]);

  const complete = (s: HabitStep, extra: Record<string, unknown> = {}) => {
    setMark(h, day, { [K.step(s.id)]: 1, [K.skip]: '', ...extra });
    setDone((d) => new Set(d).add(s.id));
    setI((x) => x + 1);
  };

  return (
    <div className="session" role="dialog" aria-modal="true" aria-label={`${h.title} session`} style={{ ['--hb' as string]: colorCss(h.color) }}>
      <div className="session-top">
        <button className="icon-btn" onClick={onClose} aria-label="Close session"><X /></button>
        <span>{h.icon} {h.title}</span>
        <span className="session-count">{Math.min(i + 1, steps.length)}/{steps.length}</span>
      </div>
      <div className="session-dots" aria-hidden>{steps.map((s, j) => <i key={s.id} className={doneIds.has(s.id) ? 'done' : j === i ? 'cur' : ''} />)}</div>
      {finished ? (
        <div className="session-body">
          <span className="session-big done"><Check /></span>
          <h2>All {steps.length} steps done</h2>
          <p className="muted">{steps.reduce((s, x) => s + x.min, 0)} minutes of practice, logged for {day}.</p>
          <button className="pill-btn big" onClick={() => { onClose(); nextUp(h, getState().habits, day); }}>Finish</button>
        </div>
      ) : (
        <div className="session-body" key={step.id}>
          <p className="muted small">Step {i + 1}{step.min ? ` · ${step.min} min` : ''}</p>
          <h2 className="session-title">{step.title}</h2>
          {step.type === 'timer' && <StepTimer minutes={step.min || 1} onDone={() => { chime(); complete(step); }} />}
          {step.type === 'record' && <StepRecord h={h} step={step} onDone={(noteId) => complete(step, { [K.rec(step.id)]: noteId })} />}
          {step.type === 'check' && <button className="session-big" onClick={() => complete(step)} aria-label="Mark step done"><Check /></button>}
          <div className="session-actions">
            {step.type !== 'check' && <button className="pill-btn ghost" onClick={() => complete(step)}><Check /> Mark done</button>}
            <button className="link-btn" onClick={() => setI(i + 1)}><SkipForward /> Skip step</button>
          </div>
        </div>
      )}
    </div>
  );
}

function StepTimer({ minutes, onDone }: { minutes: number; onDone: () => void }) {
  const total = minutes * 60000;
  const [endAt, setEndAt] = useState<number | null>(null); // null = not started
  const [left, setLeft] = useState(total);
  const fired = useRef(false);
  useEffect(() => {
    if (endAt == null) return;
    const tick = () => {
      const l = endAt - Date.now();
      setLeft(l);
      if (l <= 0 && !fired.current) { fired.current = true; onDone(); }
    };
    tick();
    const t = setInterval(tick, 250);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, [endAt, onDone]);
  const running = endAt != null;
  const p = 1 - Math.max(0, left) / total;
  const R = 88, C = 2 * Math.PI * R;
  return (
    <div className="session-timer">
      <svg viewBox="0 0 200 200" aria-hidden>
        <circle cx="100" cy="100" r={R} className="st-bg" />
        <circle cx="100" cy="100" r={R} className="st-fg" strokeDasharray={C} strokeDashoffset={C * (1 - p)} />
      </svg>
      <span className="st-time" role="timer" aria-live="off">{mmss(left)}</span>
      <button className="session-big" onClick={() => {
        if (running) { setLeft(Math.max(0, endAt - Date.now())); setEndAt(null); }
        else setEndAt(Date.now() + left);
      }} aria-label={running ? 'Pause timer' : 'Start timer'}>{running ? <Pause /> : <Play />}</button>
    </div>
  );
}

function StepRecord({ h, step, onDone }: { h: Habit; step: HabitStep; onDone: (noteId: string) => void }) {
  const [rec, setRec] = useState<AudioSession | null>(null);
  const [secs, setSecs] = useState(0);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => setSecs(rec.elapsed()), 200);
    return () => clearInterval(t);
  }, [rec]);
  useEffect(() => () => rec?.cancel(), [rec]);
  async function start() {
    try { setRec(await startAudio()); } catch { toast('Microphone permission is needed to record'); }
  }
  async function stop() {
    if (!rec) return;
    setSaving(true);
    try {
      const take = await rec.stop();
      setRec(null);
      const a = await addMedia(take.blob, { kind: 'audio', mime: take.mime, duration: take.duration, peaks: take.peaks });
      const n = createNote('journal', { body: `${h.title}: ${step.title} #${habitTag(h)}`, attachments: [a], tags: [habitTag(h)] });
      toast('Recording saved to your journal');
      onDone(n.id);
    } finally { setSaving(false); }
  }
  return (
    <div className="session-rec">
      <span className="st-time">{mmss(secs * 1000)}</span>
      {rec
        ? <button className="session-big rec" onClick={() => void stop()} aria-label="Stop and save recording" disabled={saving}><Square fill="currentColor" /></button>
        : <button className="session-big rec" onClick={() => void start()} aria-label="Start recording" disabled={saving}><Mic /></button>}
      <p className="muted small">{rec ? `Speak freely. Aim for about ${step.min || 1} min.` : 'Saved as a voice note in your journal, tagged #' + habitTag(h)}</p>
    </div>
  );
}
