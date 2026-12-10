import { useEffect, useState } from 'react';
import { resume, useStore } from './lib/store';
import { useTheme } from './lib/theme';
import { Onboarding } from './components/Onboarding';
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
  if (!ready) return <div className="boot" aria-busy="true" />;
  return unlocked ? <Shell shareText={shared} /> : <Onboarding />;
}
