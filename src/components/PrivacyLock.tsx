/**
 * The screen for a journal that was locked with the retired passkey feature, on a device that
 * doesn't have it: the recovery phrase opens it once, then the e-mail code is enough everywhere.
 */
import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { logOut, openWithPhrase, useAccount } from '../lib/account';

export function PasskeyGate() {
  const acct = useAccount();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [phrase, setPhrase] = useState('');
  const go = async () => {
    setBusy(true); setErr('');
    try { await openWithPhrase(phrase); } catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong.'); setBusy(false); }
  };
  return (
    <main className="welcome">
      <div className="welcome-card">
        <ShieldCheck className="lock-hero" aria-hidden />
        <h1>Open your journal</h1>
        <p className="welcome-lede">Enter your recovery phrase once. After that, your e-mail code is enough.</p>
        {acct?.email && <p className="muted small">Signed in as {acct.email}</p>}
        <form className="welcome-actions" onSubmit={(e) => { e.preventDefault(); void go(); }}>
          <label className="field">
            <span>Recovery phrase</span>
            <textarea rows={3} value={phrase} onChange={(e) => setPhrase(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="12 or 24 words" />
          </label>
          <button className="btn-primary" disabled={busy || !phrase.trim()}>Open journal</button>
        </form>
        {err && <p className="welcome-err" role="alert">{err}</p>}
        <button className="btn-link" onClick={() => logOut()}>Not you? Log out</button>
      </div>
    </main>
  );
}
