import { useMemo } from 'react';
import { useStore } from '../lib/store';

/** Deterministic gradient avatar from the account's public key (no photo ever leaves the device). */
export function Avatar({ size = 40, badge }: { size?: number; badge?: React.ReactNode }) {
  const pub = useStore((s) => s.keys?.pubkeyHex ?? '00');
  const { a, b, angle } = useMemo(() => {
    const n = (i: number) => parseInt(pub.slice(i, i + 2) || '0', 16);
    const pal = ['--avatar-a', '--avatar-b', '--avatar-c', '--avatar-d'];
    return { a: pal[n(0) % 4], b: pal[(n(0) % 4 + 1 + (n(2) % 3)) % 4], angle: (n(4) / 255) * 360 };
  }, [pub]);
  return (
    <span className="avatar" style={{ width: size, height: size, background: `linear-gradient(${angle}deg, var(${a}), var(${b}))` }} aria-hidden>
      {badge}
    </span>
  );
}
