/**
 * First run on a device (no journal saved here): start a new journal, or open an existing one
 * with its recovery phrase. There is no account or e-mail; the phrase is the key.
 * Also the screen shown when a saved journal could not be opened (the phrase is kept).
 */
import { useEffect, useState } from 'react';
import { KeyRound, Lock, Mic, Video } from 'lucide-react';
import { isValidPhrase, newPhrase } from '../crypto/keys';
import { storedPhrase, unlock } from '../lib/store';

const clean = (p: string) => p.trim().toLowerCase().split(/\s+/).filter(Boolean).join(' ');

export function Welcome() {
  const [restoring, setRestoring] = useState(false);
  const [phrase, setPhrase] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const words = clean(phrase).split(' ').filter(Boolean).length;
  async function open() {
    const p = clean(phrase);
    if (!isValidPhrase(p)) { setErr(words === 12 || words === 24 ? 'One of those words is not right. Check the spelling and order.' : `That's ${words} word${words === 1 ? '' : 's'}. A recovery phrase has 12 or 24.`); return; }
    setBusy(true);
    try { await unlock(p, true); } catch (e) { setErr(e instanceof Error ? e.message : 'Could not open that journal.'); setBusy(false); }
  }
  return (
    <main className="welcome">
      <div className="welcome-card">
        <img className="welcome-icon" src="/icons/icon-192.png" alt="" width={72} height={72} />
        <h1>seouk26 <span className="welcome-tag">a.journal.loop</span></h1>
        <p className="welcome-lede">Your private journal: voice notes, video logs, notes, tasks and habits.</p>
        <ul className="welcome-points">
          <li><Lock /> Encrypted on this device. Not even the server can read it.</li>
          <li><Mic /> <Video /> Talk or film instead of typing.</li>
          <li><KeyRound /> No account or e-mail. A recovery phrase is your key.</li>
        </ul>
        {!restoring ? (
          <div className="welcome-actions">
            <button className="btn-primary" disabled={busy} onClick={async () => { setBusy(true); await unlock(newPhrase(12), true); }}>Start my journal</button>
            <button className="btn-ghost" onClick={() => setRestoring(true)}>I already have a journal</button>
          </div>
        ) : (
          <form className="welcome-actions" onSubmit={(e) => { e.preventDefault(); void open(); }}>
            <label className="field">
              <span>Recovery phrase</span>
              <textarea rows={3} value={phrase} autoFocus autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="12 or 24 words, separated by spaces"
                onChange={(e) => { setPhrase(e.target.value); setErr(''); }} aria-invalid={!!err} aria-describedby="welcome-err" />
            </label>
            <p id="welcome-err" className="welcome-err" role="alert">{err}</p>
            <button className="btn-primary" type="submit" disabled={busy || !words}>{busy ? 'Opening…' : 'Open my journal'}</button>
            <button className="btn-ghost" type="button" onClick={() => { setRestoring(false); setErr(''); }}>Back</button>
          </form>
        )}
      </div>
    </main>
  );
}

/** The saved journal could not be opened. Keep the phrase, offer a retry, and let them copy it. */
export function BootError({ message }: { message: string }) {
  const [phrase, setPhrase] = useState('');
  const [show, setShow] = useState(false);
  useEffect(() => { void storedPhrase().then(setPhrase); }, []);
  return (
    <main className="welcome">
      <div className="welcome-card">
        <h1>Couldn't open your journal</h1>
        <p className="welcome-lede">Your journal is safe: its recovery phrase is still saved on this device, and your entries are still on the server.</p>
        <p className="muted small">Details: {message}</p>
        <div className="welcome-actions">
          <button className="btn-primary" onClick={() => location.reload()}>Try again</button>
          {phrase && !show && <button className="btn-ghost" onClick={() => setShow(true)}>Show my recovery phrase</button>}
        </div>
        {show && <div className="ios-phrase">{phrase.split(' ').map((w, i) => <span key={i}><i>{i + 1}</i>{w}</span>)}</div>}
      </div>
    </main>
  );
}
