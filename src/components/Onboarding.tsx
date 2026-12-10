import { useState } from 'react';
import { isValidPhrase, newPhrase } from '../crypto/keys';
import { unlock } from '../lib/store';
import { Icon } from './Icon';

/** Styled after VS Code's Welcome page. */
export function Onboarding() {
  const [step, setStep] = useState<'start' | 'create' | 'restore'>('start');
  const [words, setWords] = useState<12 | 24>(12);
  const [phrase, setPhrase] = useState(() => newPhrase(12));
  const [input, setInput] = useState('');
  const [saved, setSaved] = useState(false);
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function go(p: string) {
    setBusy(true); setErr('');
    try { await unlock(p, remember); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(false); }
  }

  return (
    <div className="welcome">
      <div className="welcome-inner">
        <h1 className="welcome-title">Hushnote</h1>
        <p className="welcome-sub">Notes, tasks, voice notes and video journals, encrypted on your device.</p>

        {step === 'start' && (
          <div className="welcome-cols">
            <section>
              <h2>Start</h2>
              <button className="link-row" onClick={() => setStep('create')}><Icon name="new-file" /> Create a new vault…</button>
              <button className="link-row" onClick={() => setStep('restore')}><Icon name="key" /> Open a vault with my recovery phrase…</button>
            </section>
            <section>
              <h2>How it works</h2>
              <ul className="walk">
                <li><Icon name="key" /><div><b>Your phrase is your account.</b><span>No email, no password. 12 or 24 words, made on this device.</span></div></li>
                <li><Icon name="lock" /><div><b>Everything is encrypted before it leaves.</b><span>Text, tasks, voice and video: XChaCha20-Poly1305.</span></div></li>
                <li><Icon name="cloud" /><div><b>Cloudflare only stores ciphertext.</b><span>D1 holds encrypted rows, R2 holds encrypted media.</span></div></li>
              </ul>
            </section>
          </div>
        )}

        {step === 'create' && (
          <section className="phrase-step">
            <h2>Your recovery phrase</h2>
            <p className="muted">Write these words down in order and keep them offline. They are the only way into your vault. Nobody, including the server, can reset them.</p>
            <div className="seg" role="radiogroup" aria-label="Phrase length">
              {([12, 24] as const).map((n) => (
                <button key={n} role="radio" aria-checked={words === n} className={words === n ? 'on' : ''} onClick={() => { setWords(n); setPhrase(newPhrase(n)); setSaved(false); }}>{n} words</button>
              ))}
            </div>
            <ol className="phrase-grid">
              {phrase.split(' ').map((w, i) => <li key={i}><span className="num mono">{String(i + 1).padStart(2, '0')}</span><span className="mono word">{w}</span></li>)}
            </ol>
            <div className="row gap">
              <button className="btn secondary" onClick={() => void navigator.clipboard.writeText(phrase)}><Icon name="copy" /> Copy</button>
              <button className="btn secondary" onClick={() => { setPhrase(newPhrase(words)); setSaved(false); }}><Icon name="refresh" /> New phrase</button>
            </div>
            <label className="check"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I have written down my recovery phrase</label>
            <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Stay unlocked on this device <span className="muted">(only on a device you alone use)</span></label>
            {err && <p className="error">{err}</p>}
            <div className="row gap">
              <button className="btn secondary" onClick={() => setStep('start')}>Back</button>
              <button className="btn" disabled={!saved || busy} onClick={() => void go(phrase)}>{busy ? <Icon name="loading" spin /> : <Icon name="lock" />} Create vault</button>
            </div>
          </section>
        )}

        {step === 'restore' && (
          <section className="phrase-step">
            <h2>Open your vault</h2>
            <p className="muted">Type your 12 or 24 words. They are checked and turned into keys here; they are never sent anywhere.</p>
            <textarea className="input mono phrase-input" rows={3} value={input} autoFocus spellCheck={false} autoComplete="off" autoCapitalize="none"
              placeholder="word word word …" onChange={(e) => setInput(e.target.value)} aria-label="Recovery phrase" />
            <p className={`muted small ${input && !isValidPhrase(input) ? 'warn' : ''}`}>
              {input.trim().split(/\s+/).filter(Boolean).length} words{input && (isValidPhrase(input) ? ' · checksum OK' : ' · not a valid phrase yet')}
            </p>
            <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Stay unlocked on this device</label>
            {err && <p className="error">{err}</p>}
            <div className="row gap">
              <button className="btn secondary" onClick={() => setStep('start')}>Back</button>
              <button className="btn" disabled={!isValidPhrase(input) || busy} onClick={() => void go(input)}>{busy ? <Icon name="loading" spin /> : <Icon name="unlock" />} Open vault</button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
