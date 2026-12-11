import { useEffect, useRef, useState } from 'react';

/**
 * X-style endless list: render the first `step` items, add `step` more whenever
 * the sentinel scrolls near view. Keeps typing and syncing fast in big vaults.
 */
export function useIncremental<T>(items: T[], step = 60): { shown: T[]; sentinel: React.ReactNode } {
  const [count, setCount] = useState(step);
  const ref = useRef<HTMLDivElement>(null);
  const more = count < items.length;
  useEffect(() => {
    if (!more || !ref.current) return;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setCount((c) => c + step); }, { rootMargin: '1200px 0px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [more, step, count]);
  return { shown: more ? items.slice(0, count) : items, sentinel: more ? <div ref={ref} className="sentinel" aria-hidden /> : null };
}
