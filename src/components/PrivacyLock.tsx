/**
 * Passkey lock UI: the screen that opens a locked journal on a new device, the nudge that
 * offers the lock to signed-in people whose journal key the server still keeps, and the
 * Settings group that shows which of the two a journal is.
 */
import { useEffect, useState } from 'react';
import { Fingerprint, KeyRound, ShieldCheck, ShieldAlert, X } from 'lucide-react';
import { lockPending, lockWithPasskey, logOut, openWithPasskey, openWithPhrase, useAccount } from '../lib/account';
import { passkeysAvailable } from '../crypto/passkey';
import { toast } from '../lib/ui';

const msg = (e: unknown) => {
  if (e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'AbortError')) return 'Cancelled. Nothing was changed.';
  return e instanceof Error ? e.message : 'Something went wrong.';
};

/** Shown instead of the app when the account is locked and this device hasn't opened it. */
export function PasskeyGate() {
  const acct = useAccount();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [phraseMode, setPhraseMode] = useState(false);
  const [phrase, setPhrase] = useState('');
  const run = async (f: () => Promise<void>) => { setBusy(true); setErr(''); try { await f(); } catch (e) { setErr(msg(e)); setBusy(false); } };
  return (
    <main className="welcome">
      <div className="welcome-card">
        <ShieldCheck className="lock-hero" aria-hidden />
        <h1>Open your journal</h1>
        <p className="welcome-lede">Your journal is locked.</p>
        {acct?.email && <p className="muted small">Signed in as {acct.email}</p>}
        {!phraseMode ? (
          <div className="welcome-actions">
            <button className="btn-primary" disabled={busy} onClick={() => void run(openWithPasskey)}><Fingerprint aria-hidden /> Unlock with passkey</button>
            <button className="btn-ghost" onClick={() => { setPhraseMode(true); setErr(''); }}>Use my recovery phrase</button>
          </div>
        ) : (
          <form className="welcome-actions" onSubmit={(e) => { e.preventDefault(); void run(() => openWithPhrase(phrase)); }}>
            <label className="field">
              <span>Recovery phrase</span>
              <textarea rows={3} value={phrase} onChange={(e) => setPhrase(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="12 or 24 words" />
            </label>
            <button className="btn-primary" disabled={busy || !phrase.trim()}>Open journal</button>
            <button type="button" className="btn-ghost" onClick={() => { setPhraseMode(false); setErr(''); }}>Back</button>
          </form>
        )}
        {err && <p className="welcome-err" role="alert">{err}</p>}
        <button className="btn-link" onClick={() => logOut()}>Not you? Log out</button>
      </div>
    </main>
  );
}

function useLockAction() {
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(lockPending());
  const go = async () => {
    setBusy(true);
    try {
      const r = await lockWithPasskey();
      if (r === 'confirm') { setConfirm(true); toast('Passkey made. Tap once more to finish.'); }
      else { setConfirm(false); toast('Locked with your passkey.'); }
    } catch (e) { toast(msg(e)); }
    setBusy(false);
  };
  return { busy, confirm, go, label: confirm ? 'Finish: confirm with passkey' : 'Lock with passkey' };
}

/** Feed card for signed-in people whose key the server still keeps. Dismissable for a week. */
export function LockNudge() {
  const acct = useAccount();
  const [ok, setOk] = useState(false);
  const [hidden, setHidden] = useState(() => Number(localStorage.getItem('sk:locknudge') ?? 0) > Date.now());
  const a = useLockAction();
  useEffect(() => { void passkeysAvailable().then(setOk); }, []);
  if (!acct?.signedIn || acct.lock || !ok || hidden) return null;
  return (
    <div className="lock-nudge" role="region" aria-label="Lock your journal">
      <ShieldAlert aria-hidden />
      <div>
        <strong>Lock your journal</strong>
        <p>Add a passkey to keep it private.</p>
        <button className="btn-primary" disabled={a.busy} onClick={() => void a.go()}><Fingerprint aria-hidden /> {a.label}</button>
      </div>
      <button className="icon-btn" aria-label="Not now" onClick={() => { localStorage.setItem('sk:locknudge', String(Date.now() + 7 * 864e5)); setHidden(true); }}><X /></button>
    </div>
  );
}

/** Settings → Privacy. */
export function LockGroup({ Group, Row }: {
  Group: (p: { title?: string; foot?: string; children: React.ReactNode }) => React.ReactNode;
  Row: (p: { icon: React.ReactNode; tone: string; label: React.ReactNode; detail?: string; onClick?: () => void; chevron?: boolean }) => React.ReactNode;
}) {
  const acct = useAccount();
  const [ok, setOk] = useState(true);
  const a = useLockAction();
  useEffect(() => { void passkeysAvailable().then(setOk); }, []);
  if (!acct?.signedIn) return null;
  const n = acct.lock?.keys.length ?? 0;
  return acct.lock ? (
    <Group title="Privacy" foot="Keep your recovery phrase safe too.">
      <Row icon={<ShieldCheck />} tone="green" label="Locked with passkey" detail={`${n} passkey${n === 1 ? '' : 's'}`} />
      <Row icon={<KeyRound />} tone="gray" label={a.confirm ? a.label : 'Add another passkey'} onClick={() => void a.go()} chevron />
    </Group>
  ) : (
    <Group title="Privacy" foot={ok ? 'Add a passkey to keep your journal private.' : "This browser can't add a passkey. Try Safari or Chrome."}>
      <Row icon={<ShieldAlert />} tone="orange" label="Not locked yet" />
      {ok && <Row icon={<Fingerprint />} tone="green" label={a.label} detail="Face ID / Touch ID" onClick={() => void a.go()} chevron />}
    </Group>
  );
}
