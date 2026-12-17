import { Waiting } from './components/Waiting';
import { useEffect, useState } from 'react';
import { resume, unlock, useStore } from './lib/store';
import { newPhrase } from './crypto/keys';
import { BootError, Welcome } from './components/Welcome';
import { useTheme } from './lib/theme';
import { Shell } from './components/Shell';
import { resolveConflict, syncAccount, useAccount, useAccountConflict, usePasskeyGate } from './lib/account';
import { Landing } from './components/Landing';
import { PasskeyGate } from './components/PrivacyLock';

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
  const [acctDone, setAcctDone] = useState(false);
  const conflict = useAccountConflict();
  const gate = usePasskeyGate();
  const acct = useAccount();
  useEffect(() => { void resume().then(() => syncAccount()).catch(() => undefined).finally(() => setAcctDone(true)); }, []);
  // feature test suites only (this browser profile opted in): skip the first-run screen
  useEffect(() => { if (ready && !unlocked && !bootError && localStorage.getItem('sk:test') === '1') void unlock(newPhrase(12), true); }, [ready, unlocked, bootError]);
  if (!ready || !acctDone) return <div className="boot" aria-busy="true" />;
  if (acct?.gated) return <Landing />;
  if (acct?.waiting) return <Waiting email={acct.email} />;
  if (gate) return <PasskeyGate />;
  if (conflict) return (
    <main className="welcome"><div className="welcome-card">
      <h1>Which journal?</h1>
      <p className="welcome-lede">This device has a different journal from the one in your account.</p>
      <button className="btn-primary" onClick={() => void resolveConflict('account')}>Open my account's journal</button>
      <button className="btn-ghost" onClick={() => void resolveConflict('device')}>Use this device's journal for my account</button>
      <p className="muted small">The journal you don't pick stays on the server; you can still open it with its recovery phrase.</p>
    </div></main>
  );
  // A saved journal that failed to open is never replaced by a new one.
  if (bootError && !unlocked) return <BootError message={bootError} />;
  // First run here: start a journal or open an existing one with its phrase (no silent new vaults).
  if (!unlocked) return localStorage.getItem('sk:test') === '1' ? <div className="boot" aria-busy="true" /> : <Welcome />;
  return <Shell shareText={shared} />;
}
