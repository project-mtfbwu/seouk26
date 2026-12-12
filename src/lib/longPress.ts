import { useRef } from 'react';

/**
 * Press and hold (Messenger / WhatsApp): fires after `ms` if the finger stays put.
 * Right-click does the same on desktop. The click that ends a long press is swallowed,
 * so holding a video does not also play it.
 */
export function useLongPress(onLong: (x: number, y: number) => void, ms = 450) {
  const t = useRef<number | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const el = useRef<HTMLElement | null>(null);
  const clear = () => { window.clearTimeout(t.current); start.current = null; el.current?.classList.remove('pressing'); };
  return {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      fired.current = false;
      start.current = { x: e.clientX, y: e.clientY };
      el.current = e.currentTarget;
      const target = e.currentTarget;
      t.current = window.setTimeout(() => {
        if (!start.current) return;
        fired.current = true;
        target.classList.remove('pressing');
        navigator.vibrate?.(10);
        onLong(start.current.x, start.current.y);
        start.current = null;
      }, ms);
      window.setTimeout(() => { if (start.current) target.classList.add('pressing'); }, 220);
      const onScroll = () => { clear(); window.removeEventListener('scroll', onScroll, true); };
      window.addEventListener('scroll', onScroll, { capture: true, passive: true });
      window.setTimeout(() => window.removeEventListener('scroll', onScroll, true), ms + 50);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) clear();
    },
    onPointerUp: clear,
    onPointerCancel: clear,
    onPointerLeave: clear,
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); if (fired.current || start.current) return; onLong(e.clientX, e.clientY); },
    onClickCapture: (e: React.MouseEvent<HTMLElement>) => {
      // only the click on the held element itself; clicks inside a menu opened in a portal pass
      if (fired.current && e.currentTarget.contains(e.target as Node)) { e.preventDefault(); e.stopPropagation(); }
      fired.current = false;
    },
  };
}
