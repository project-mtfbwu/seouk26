import { useMemo, useState } from 'react';
import { ArrowLeft, Check, Cloud, Copy, Eye, KeyRound, Loader2, Lock, Mic, Video } from 'lucide-react';
import { isValidPhrase, newPhrase } from '../crypto/keys';
import { unlock } from '../lib/store';

type Step = 'start' | 'create' | 'verify' | 'restore';

/**
 * Wallet-app onboarding (Phantom / Coinbase Wallet): the phrase is blurred until
 * you choose to reveal it, then you prove you saved it by picking three words.
 */
export function Onboarding() {
  const [step, setStep] = useState<Step>('start');
  const [words, setWords] = useState<12 | 24>(12);
  const [phrase, setPhrase] = useState(() => newPhrase(12));
  const [revealed, setRevealed] = useState(false);
  const [input, setInput] = useState('');
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);

  async function go(p: string) {
    setBusy(true); setErr('');
    try { await unlock(p, remember); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(false); }
  }
  const regenerate = (n: 12 | 24) => { setWords(n); setPhrase(newPhrase(n)); setRevealed(false); };

  return (
    <div className="onb">
      <div className="onb-card">
        {step !== 'start' && <button className="onb-back" onClick={() => setStep(step === 'verify' ? 'create' : 'start')} aria-label="Back"><ArrowLeft /></button>}

        {step === 'start' && (
          <>
            <img src="/icon.svg" alt="" className="onb-logo" />
            <h1>seouk26</h1>
            <p className="onb-lede">Your private journal, notes and tasks, with voice notes and video. Encrypted on your device.</p>
            <ul className="onb-points">
              <li><span><KeyRound /></span>No email or password. A recovery phrase is your account.</li>
              <li><span><Mic /></span>Hold-to-record voice notes and video journals.</li>
              <li><span><Cloud /></span>Syncs through Cloudflare, which only ever sees ciphertext.</li>
            </ul>
            <button className="cta" onClick={() => setStep('create')}>Create a new vault</button>
            <button className="cta ghost" onClick={() => setStep('restore')}>I already have a recovery phrase</button>
          </>
        )}

        {step === 'create' && (
          <>
            <h1>Secret recovery phrase</h1>
            <p className="onb-lede">This is the only way into your vault. Write it down in order and keep it somewhere safe and offline.</p>
            <div className="seg center">
              {([12, 24] as const).map((n) => <button key={n} className={words === n ? 'on' : ''} onClick={() => regenerate(n)} aria-pressed={words === n}>{n} words</button>)}
            </div>
            <div className={`phrase ${revealed ? '' : 'blurred'}`}>
              <ol>{phrase.split(' ').map((w, i) => <li key={i}><i>{i + 1}</i>{w}</li>)}</ol>
              {!revealed && (
                <button className="phrase-cover" onClick={() => setRevealed(true)}>
                  <Eye /><b>Tap to reveal your phrase</b><span>Make sure no one is watching your screen.</span>
                </button>
              )}
            </div>
            <button className="link-btn" disabled={!revealed} onClick={() => { void navigator.clipboard.writeText(phrase); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
              {copied ? <><Check /> Copied</> : <><Copy /> Copy to clipboard</>}
            </button>
            <button className="cta" disabled={!revealed} onClick={() => setStep('verify')}>I saved it</button>
          </>
        )}

        {step === 'verify' && <Verify phrase={phrase} remember={remember} setRemember={setRemember} busy={busy} err={err} onDone={() => void go(phrase)} />}

        {step === 'restore' && (
          <>
            <h1>Open your vault</h1>
            <p className="onb-lede">Enter your 12 or 24 words. They are checked and turned into keys on this device and never sent anywhere.</p>
            <textarea className="phrase-input" rows={4} value={input} autoFocus spellCheck={false} autoComplete="off" autoCapitalize="none"
              placeholder="Separate each word with a space" onChange={(e) => setInput(e.target.value)} aria-label="Recovery phrase" />
            <p className={`onb-hint ${input && !isValidPhrase(input) ? 'warn' : ''}`}>
              {input.trim().split(/\s+/).filter(Boolean).length} words{input && (isValidPhrase(input) ? ' · looks good' : '')}
            </p>
            <label className="switch-row"><span>Stay unlocked on this device</span><Switch on={remember} set={setRemember} /></label>
            {err && <p className="onb-err">{err}</p>}
            <button className="cta" disabled={!isValidPhrase(input) || busy} onClick={() => void go(input)}>{busy ? <Loader2 className="spin" /> : <Lock />} Open vault</button>
          </>
        )}
      </div>
      <p className="onb-foot"><Video /> Voice and video are encrypted before upload · XChaCha20-Poly1305</p>
    </div>
  );
}

function Verify({ phrase, remember, setRemember, busy, err, onDone }: {
  phrase: string; remember: boolean; setRemember: (v: boolean) => void; busy: boolean; err: string; onDone: () => void;
}) {
  const ws = phrase.split(' ');
  const quiz = useMemo(() => {
    const idx = [...ws.keys()].sort(() => Math.random() - 0.5).slice(0, 3).sort((a, b) => a - b);
    return idx.map((i) => {
      const decoys = ws.filter((_, j) => j !== i).sort(() => Math.random() - 0.5).slice(0, 2);
      return { i, options: [ws[i], ...decoys].sort(() => Math.random() - 0.5) };
    });
  }, [phrase]); // eslint-disable-line react-hooks/exhaustive-deps
  const [picked, setPicked] = useState<Record<number, string>>({});
  const allRight = quiz.every((q) => picked[q.i] === ws[q.i]);

  return (
    <>
      <h1>Confirm your phrase</h1>
      <p className="onb-lede">Tap the right word for each position.</p>
      {quiz.map((q) => (
        <div key={q.i} className="quiz">
          <span>Word #{q.i + 1}</span>
          <div>
            {q.options.map((o) => {
              const sel = picked[q.i] === o;
              return <button key={o} className={`${sel ? (o === ws[q.i] ? 'right' : 'wrong') : ''}`} onClick={() => setPicked({ ...picked, [q.i]: o })}>{o}</button>;
            })}
          </div>
        </div>
      ))}
      <label className="switch-row"><span>Stay unlocked on this device<small>Only on a device you alone use</small></span><Switch on={remember} set={setRemember} /></label>
      {err && <p className="onb-err">{err}</p>}
      <button className="cta" disabled={!allRight || busy} onClick={onDone}>{busy ? <Loader2 className="spin" /> : <Lock />} Create vault</button>
    </>
  );
}

export function Switch({ on, set }: { on: boolean; set: (v: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={on} className={`switch ${on ? 'on' : ''}`} onClick={() => set(!on)}><span /></button>;
}
