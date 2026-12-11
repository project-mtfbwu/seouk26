import { useEffect, useState } from 'react';
import { newPhrase } from './crypto/keys';
import { resume, unlock, useStore } from './lib/store';
import { useTheme } from './lib/theme';
import { Shell } from './components/Shell';

/** Text shared into the installed PWA (Web Share Target) arrives as ?text=… and pre-fills the composer. */
function takeShared() {
  const q = new URLSearchParams(location.search);
  const text = [q.get('title'), q.get('text'), q.get('url')].filter(Boolean).join('\n');
  if (text) history.replaceState(null, '', '/' + location.hash);
  return text || undefined;
}

export function App() {
  const ready = useStore((s) => s.ready);
  const unlocked = useStore((s) => !!s.keys);
  const [shared] = useState(takeShared);
  useTheme();
  useEffect(() => { void resume(); }, []);
  // No sign-up screen for now (real login comes later): first visit silently creates
  // a vault on this device. The phrase stays viewable in Settings → Security.
  useEffect(() => { if (ready && !unlocked) void unlock(newPhrase(12), true); }, [ready, unlocked]);
  if (!ready || !unlocked) return <div className="boot" aria-busy="true" />;
  return <Shell shareText={shared} />;
}
