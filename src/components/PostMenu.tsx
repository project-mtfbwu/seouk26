/**
 * Messenger-style hold menu for a post: a pill of reactions (your mood for the
 * entry) floating over a dimmed screen, with a short action list under it.
 * Opened by press-and-hold, right-click, or the smiley button.
 */
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Copy, ExternalLink, Link2, Pin, PinOff, Star, Trash2 } from 'lucide-react';
import { itemText } from '../lib/text';
import { MOODS } from '../lib/calendar';
import type { Note } from '../lib/types';
import { save } from '../lib/store';
import { toast } from '../lib/ui';

const MOOD_NAME: Record<string, string> = { '😄': 'Great', '🙂': 'Good', '😐': 'Okay', '😕': 'Low', '😢': 'Sad' };

export function PostMenu({ n, at, held, onClose, onOpen, onShareLink }: { n: Note; at: { x: number; y: number }; held: boolean; onClose: () => void; onOpen: () => void; onShareLink?: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  // Opened by holding: the finger is still down and its release can produce a click on whatever
  // is under it. So after a hold, a tap only counts if it began (pointer or key) after the menu opened.
  const armed = useRef(!held);
  const openedAt = useRef(performance.now());
  const ready = () => armed.current && performance.now() - openedAt.current > 350;
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    const root = document.getElementById('root');
    root?.setAttribute('inert', ''); // the page behind a modal is out of reach (and out of the tab order)
    box.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && box.current) { // keep focus inside
        const f = [...box.current.querySelectorAll<HTMLButtonElement>('button')];
        const i = f.indexOf(document.activeElement as HTMLButtonElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      }
    };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); root?.removeAttribute('inert'); back?.focus?.({ preventScroll: true }); };
  }, [onClose]);
  // place it by the finger, kept on screen. The reactions go ABOVE the finger (Messenger), so the
  // emoji row is never right under the thumb where the next tap would pick a mood by accident.
  const W = 300, H = (itemText(n) ? 306 : 260) + 46;
  const left = Math.min(Math.max(12, at.x - W / 2), window.innerWidth - W - 12);
  const top = at.y - H - 24 >= 12 ? at.y - H - 24 : Math.min(at.y + 48, window.innerHeight - H - 12);
  const act = (fn: () => void) => () => { if (!ready()) return; fn(); onClose(); };
  const react = (m: string) => act(() => {
    const prev = n.mood;
    save({ ...n, mood: n.mood === m ? undefined : m });
    if (n.mood !== m) toast(`Mood: ${m}`, { label: 'Undo', run: () => save({ ...n, mood: prev }) });
  });
  return createPortal(
    // React events bubble out of a portal to the post: stop them here so the post neither opens nor starts a new hold
    <div className="pm-back" onClick={(e) => { e.stopPropagation(); if (ready()) onClose(); }} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onClose(); }}
      onPointerDown={(e) => { e.stopPropagation(); armed.current = true; }} onPointerUp={(e) => e.stopPropagation()} onKeyDown={(e) => { e.stopPropagation(); armed.current = true; }}>
      <div ref={box} className="pm" role="dialog" aria-modal="true" aria-label="React and actions" style={{ left, top, width: W }} onClick={(e) => e.stopPropagation()}>
        <div className="pm-react" role="group" aria-label="How did this feel?">
          {MOODS.map((m, i) => (
            <button key={m} className={n.mood === m ? 'on' : ''} style={{ animationDelay: `${i * 30}ms` }} aria-pressed={n.mood === m} aria-label={`${MOOD_NAME[m] ?? 'Mood'} ${m}`} onClick={react(m)}>{m}</button>
          ))}
        </div>
        <div className="pm-list">
          <button onClick={act(onOpen)}><ExternalLink /> Open</button>
          {itemText(n) && <button onClick={act(() => { void navigator.clipboard?.writeText(itemText(n)).then(() => toast('Text copied'), () => toast('Could not copy')); })}><Copy /> Copy text</button>}
          {onShareLink && <button onClick={act(onShareLink)}><Link2 /> Share link…</button>}
          <button onClick={act(() => save({ ...n, starred: !n.starred }))}><Star fill={n.starred ? 'currentColor' : 'none'} /> {n.starred ? 'Unstar' : 'Star'}</button>
          <button onClick={act(() => save({ ...n, pinned: !n.pinned }))}>{n.pinned ? <PinOff /> : <Pin />} {n.pinned ? 'Unpin' : 'Pin to top'}</button>
          <button className="danger" onClick={act(() => { save({ ...n, trashed: true }); toast('Moved to trash', { label: 'Undo', run: () => save({ ...n, trashed: false }) }); })}><Trash2 /> Move to trash</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
