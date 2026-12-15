import { useEffect, useState } from 'react';
import { resume, unlock, useStore } from './lib/store';
import { newPhrase } from './crypto/keys';
import { BootError, Welcome } from './components/Welcome';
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
  const bootError = useStore((s) => s.bootError);
  const [shared] = useState(takeShared);
  useTheme();
  useEffect(() => { void resume(); }, []);
  // feature test suites only (this browser profile opted in): skip the first-run screen
  useEffect(() => { if (ready && !unlocked && !bootError && localStorage.getItem('sk:test') === '1') void unlock(newPhrase(12), true); }, [ready, unlocked, bootError]);
  if (!ready) return <div className="boot" aria-busy="true" />;
  // A saved journal that failed to open is never replaced by a new one.
  if (bootError && !unlocked) return <BootError message={bootError} />;
  // First run here: start a journal or open an existing one with its phrase (no silent new vaults).
  if (!unlocked) return localStorage.getItem('sk:test') === '1' ? <div className="boot" aria-busy="true" /> : <Welcome />;
  return <Shell shareText={shared} />;
}
