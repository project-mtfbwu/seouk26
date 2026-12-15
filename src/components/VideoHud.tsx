/**
 * Video log HUD: a sci-fi "personal log" frame drawn over a video journal
 * (tab strip top-left, REC/PLAY, a data block bottom-left). It is an overlay
 * only: the recording itself stays clean. Settings → Recording turns it off.
 */
import { useEffect, useState } from 'react';
import { usePrefs } from '../lib/overviewStore';
import { useStore } from '../lib/store';
import type { Note } from '../lib/types';

const MOOD_WORD: Record<string, string> = { '😄': 'GREAT', '🙂': 'GOOD', '😐': 'OKAY', '😕': 'LOW', '😢': 'SAD' };
const pad = (n: number, w = 2) => String(n).padStart(w, '0');
const date = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase();
const clock = (t: number) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
/** hh:mm:ss:ff at 30 fps */
const tc = (s: number) => `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(Math.floor(s) % 60)}:${pad(Math.floor((s % 1) * 30))}`;
const len = (s: number) => `${pad(Math.floor(s / 60))}:${pad(Math.floor(s % 60))}`;

export const useHudOn = () => !usePrefs().hideHud;

/** Number of this video entry among all video entries, oldest = 1. */
function useLogNo(n?: Note) {
  return useStore((s) => (n ? s.notes.filter((x) => !x.trashed && x.attachments.some((a) => a.kind === 'video') && x.createdAt <= n.createdAt).length : 0));
}

/**
 * Live readouts: while filming, the clock is now and the timecode is the take's length;
 * while playing, the clock is when that moment was filmed and the timecode follows the video.
 */
export function VideoHud({ n, duration, pos, live, state }: { n?: Note; duration: number; pos?: number; live?: boolean; state: 'rec' | 'ready' | 'play' | 'paused' }) {
  const no = useLogNo(n);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!live) return;
    let raf = 0;
    const loop = () => { setNow(Date.now()); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [live]);
  // a saved entry's createdAt is when filming stopped, so the take began `duration` seconds earlier
  const start = (n?.createdAt ?? now) - duration * 1000;
  const t = live ? duration : pos ?? 0;
  const at = live ? now : start + t * 1000;
  const entry = live ? 'NEW' : pad(no || 1, 3);
  return (
    <div className={`hud ${state}`} aria-hidden>
      <div className="hud-tabs"><b>VIDEO LOG</b><span>ENTRY {entry}</span><span>PRIVATE</span><i className={state === 'rec' ? 'on' : ''}>{state === 'rec' ? 'REC' : state === 'play' ? 'PLAY' : 'STBY'}</i></div>
      {state === 'rec' && <div className="hud-rec">● REC</div>}
      <div className="hud-data">
        <div className="hud-mark"><svg viewBox="0 0 24 24" width="1em" height="1em"><rect x="5" y="10" width="14" height="10" rx="2" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" strokeWidth="2" /></svg><b>seouk26</b><small>A.JOURNAL.LOOP</small></div>
        <dl>
          <dt className="x">LOG ENTRY:</dt><dd className="x">{entry}</dd>
          <dt>DATE:</dt><dd>{date(at)}</dd>
          <dt>TIME:</dt><dd>{clock(at)}</dd>
          <dt>TC:</dt><dd>{tc(t)}</dd>
          <dt>LENGTH:</dt><dd>{live ? len(duration) : `${len(t)} / ${len(duration)}`}</dd>
          {n?.mood && <><dt className="x">MOOD:</dt><dd className="x">{MOOD_WORD[n.mood] ?? '—'}</dd></>}
          <dt className="x">SEAL:</dt><dd className="x">XCHACHA20 · E2E</dd>
        </dl>
      </div>
    </div>
  );
}
