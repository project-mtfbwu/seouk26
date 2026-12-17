/**
 * The speak button (like Wispr Flow): hold to talk and let go, or tap to start and tap again to
 * finish. The words come back cleaned up (no "um"s, punctuation fixed, your language mix kept).
 * Uses the AI features: the first time, it asks to turn them on.
 */
import { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square } from 'lucide-react';
import { startAudio, type AudioSession } from '../lib/recorder';
import { dictate } from '../lib/dictate';
import { aiSettings, setAi } from '../lib/ai';
import { toast } from '../lib/ui';

type Result = { text?: string; tasks?: string[]; raw: string };
const HOLD_MS = 350;

export function DictateButton({ mode, onResult, className = '', onBusy }: { mode: 'text' | 'tasks'; onResult: (r: Result) => void; className?: string; /** true while listening or writing */ onBusy?: (busy: boolean) => void }) {
  const [st, setSt] = useState<'idle' | 'starting' | 'listening' | 'working'>('idle');
  const busyRef = useRef(onBusy); busyRef.current = onBusy;
  useEffect(() => { busyRef.current?.(st !== 'idle'); }, [st]);
  const [lvl, setLvl] = useState(0);
  const sess = useRef<AudioSession | null>(null);
  const downAt = useRef(0);
  const raf = useRef(0);
  const wasListening = useRef(false);
  const releaseWanted = useRef(false); // let go before the mic was ready
  useEffect(() => () => { cancelAnimationFrame(raf.current); sess.current?.cancel(); }, []);

  async function start() {
    if (!aiSettings().enabled) {
      if (!confirm('Speak instead of typing?\n\nYour voice is sent to Cloudflare AI only to turn it into text, and nothing is kept. This turns on AI features (you can turn them off in Settings).')) return false;
      setAi({ enabled: true });
    }
    setSt('starting');
    try {
      sess.current = await startAudio();
      setSt('listening'); navigator.vibrate?.(10);
      const tick = () => { setLvl(sess.current?.level() ?? 0); raf.current = requestAnimationFrame(tick); };
      tick();
      if (releaseWanted.current) { releaseWanted.current = false; void finish(); }
      return true;
    } catch {
      setSt('idle'); toast('Allow the microphone to speak instead of typing');
      return false;
    }
  }
  async function finish() {
    const s = sess.current; if (!s) return;
    sess.current = null; cancelAnimationFrame(raf.current);
    setSt('working');
    try {
      const take = await s.stop();
      if (take.duration < 0.4) { setSt('idle'); return; }
      const r = await dictate(take.blob, take.duration, mode);
      if (!(r.text || r.tasks?.length)) toast("Didn't catch that. Try again a little closer.");
      else onResult(r);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't turn that into text. Try again.");
    }
    setSt('idle');
  }

  const label = st === 'listening' ? 'Listening… Stop and write it down' : st === 'working' ? 'Writing it down' : mode === 'tasks' ? 'Speak your tasks' : 'Speak instead of typing';
  return (
    <button type="button" className={`dict-btn ${st} ${className}`} aria-label={label} aria-pressed={st === 'listening'} disabled={st === 'working' || st === 'starting'}
      style={{ ['--lvl' as never]: String(Math.min(1, lvl * 3)) }}
      onMouseDown={(e) => e.preventDefault()} // keep the keyboard and caret where they are
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        downAt.current = Date.now(); wasListening.current = st === 'listening'; releaseWanted.current = false;
        if (st === 'idle') void start();
      }}
      onPointerUp={() => {
        if (wasListening.current) { void finish(); return; } // tapped again: done
        // held down and let go: done; a quick tap keeps listening until tapped again
        if (Date.now() - downAt.current > HOLD_MS) { if (sess.current) void finish(); else releaseWanted.current = true; }
      }}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (st === 'idle') void start(); else if (st === 'listening') void finish(); } }}>
      {st === 'working' || st === 'starting' ? <Loader2 className="spin" aria-hidden /> : st === 'listening' ? <Square aria-hidden /> : <Mic aria-hidden />}
      {st === 'listening' && <span className="dict-live" aria-hidden>Listening…</span>}
    </button>
  );
}
