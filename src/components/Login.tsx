/**
 * seouk26.com/login: type your e-mail, get a 6-digit code, type it. Stays on seouk26.com.
 * The code box accepts a pasted code and iPhone's "From Mail" suggestion (one-time-code).
 */
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Lock, LogIn, Mail } from 'lucide-react';
import { SiteHeader } from './SiteHeader';

const post = async (path: string, body: object) => {
  const r = await fetch(`/api/login/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-seouk26': '1' }, body: JSON.stringify(body), credentials: 'same-origin' });
  const j = (await r.json().catch(() => ({}))) as { error?: string; wait?: number; devCode?: string };
  if (!r.ok) throw Object.assign(new Error(j.error ?? `Something went wrong (${r.status}).`), { wait: j.wait });
  return j;
};

type TS = { render(el: HTMLElement, o: object): string; reset(id: string): void; getResponse(id: string): string | undefined };
const turnstile = () => (window as unknown as { turnstile?: TS }).turnstile;
const requestedEmail = () => { try { return sessionStorage.getItem('sk:requested-email'); } catch { return null; } };

// Cloudflare Turnstile: a bot check that most people never see.
function useHumanCheck() {
  const box = useRef<HTMLDivElement>(null);
  const id = useRef<string | undefined>(undefined);
  const [need, setNeed] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let gone = false;
    void fetch('/api/login/config').then((r) => r.json()).then((j: { sitekey?: string | null }) => {
      if (gone) return;
      if (!j.sitekey) { setReady(true); return; }
      setNeed(true); setReady(true);
      const draw = () => { if (!gone && box.current && turnstile() && !id.current) id.current = turnstile()!.render(box.current, { sitekey: j.sitekey, action: 'login', appearance: 'interaction-only', theme: 'auto' }); };
      if (turnstile()) return draw();
      const sc = document.createElement('script');
      sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; sc.async = true; sc.onload = draw;
      document.head.appendChild(sc);
    }).catch(() => {});
    return () => { gone = true; };
  }, []);
  const token = async () => {
    if (!need) return undefined;
    for (let i = 0; i < 40; i++) { const t = id.current && turnstile()?.getResponse(id.current); if (t) return t; await new Promise((r) => setTimeout(r, 250)); }
    return undefined;
  };
  const reset = () => { if (id.current) turnstile()?.reset(id.current); };
  return { box, token, reset, ready };
}

export function Login() {
  const human = useHumanCheck();
  const [email, setEmail] = useState(() => requestedEmail() ?? new URLSearchParams(location.search).get('email') ?? localStorage.getItem('sk:last-email') ?? '');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [wait, setWait] = useState(0);
  const codeBox = useRef<HTMLInputElement>(null);
  const autoStarted = useRef(false);
  useEffect(() => { document.title = 'Log in · seouk26'; }, []);
  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait((w) => w - 1), 1000); return () => clearTimeout(t); }, [wait]);
  useEffect(() => { if (step === 'code') codeBox.current?.focus(); }, [step]);

  const send = async () => {
    setBusy(true); setErr('');
    try {
      const j = await post('start', { email, human: await human.token() }).finally(human.reset);
      localStorage.setItem('sk:last-email', email.trim().toLowerCase());
      if (j.devCode) (window as unknown as { __devCode?: string }).__devCode = j.devCode; // local tests only
      setStep('code'); setCode(''); setWait(30);
    } catch (e) { setErr((e as Error).message); if ((e as { wait?: number }).wait) setWait((e as { wait: number }).wait); }
    setBusy(false);
  };
  // Only start automatically after a successful request from this browser tab.
  // Do not send codes merely because someone opened a crafted login URL.
  useEffect(() => {
    if (!human.ready || autoStarted.current || busy || step !== 'email') return;
    const pending = requestedEmail();
    if (!pending) return;
    autoStarted.current = true;
    try { sessionStorage.removeItem('sk:requested-email'); } catch { return; }
    if (pending === email.trim().toLowerCase()) void send();
  }, [human.ready, email, busy, step]);
  const verify = async (c = code) => {
    if (c.length !== 6 || busy) return;
    setBusy(true); setErr('');
    try { await post('verify', { email, code: c }); location.replace('/'); return; }
    catch (e) { setErr((e as Error).message); setCode(''); codeBox.current?.focus(); }
    setBusy(false);
  };

  return (
    <main className="land">
      <SiteHeader page="home" />
      <section className="land-request login-card" aria-labelledby="login-h">
        {step === 'email' ? (
          <form className="land-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <span className="land-sent-ico" aria-hidden><LogIn /></span>
            <h1 id="login-h">Log in</h1>
            <p className="login-lede">We’ll e-mail you a 6-digit code. No password.</p>
            <label className="field"><span>E-mail</span>
              <input type="email" required autoFocus autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
            </label>
            {err && <p className="welcome-err" role="alert">{err}</p>}
            <button className="btn-primary land-btn" disabled={busy || !email.trim()}>{busy ? 'Sending…' : 'Send code'}</button>
            <p className="land-small"><Lock aria-hidden /> New here? <a href="/#request">Request access</a></p>
          </form>
        ) : (
          <form className="land-form" onSubmit={(e) => { e.preventDefault(); void verify(); }}>
            <span className="land-sent-ico" aria-hidden><Mail /></span>
            <h1 id="login-h">Check your e-mail</h1>
            <p className="login-lede">We sent a code to <b>{email}</b>. It works for 10 minutes.</p>
            <label className="field"><span>6-digit code</span>
              <input ref={codeBox} className="login-code" value={code} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} placeholder="••••••"
                onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 6); setCode(v); if (v.length === 6) void verify(v); }} />
            </label>
            {err && <p className="welcome-err" role="alert">{err}</p>}
            <button className="btn-primary land-btn" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Log in'}</button>
            <div className="login-row">
              <button type="button" className="btn-link" onClick={() => { setStep('email'); setErr(''); }}><ArrowLeft aria-hidden /> Change e-mail</button>
              <button type="button" className="btn-link" disabled={busy || wait > 0} onClick={() => void send()}>{wait > 0 ? `New code in ${wait}s` : 'Send a new code'}</button>
            </div>
            <p className="land-small">Not there? Check spam or promotions.</p>
          </form>
        )}
        <div ref={human.box} className="login-human" />
      </section>
      <footer className="land-foot"><a href="/">seouk26</a> · a.journal.loop</footer>
    </main>
  );
}
