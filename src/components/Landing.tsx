/**
 * The front page for visitors who aren't signed in: what the app is, a peek at it, Log in
 * (Cloudflare Access: e-mail, then a one-time code) and a short form to ask for an account.
 */
import { useState } from 'react';
import { ArrowRight, Check, Lock, LogIn, Mic, NotebookPen, Share2, Sparkles, Video } from 'lucide-react';
import { requestAccess } from '../lib/account';
import { SiteHeader } from './SiteHeader';

/** A mix of moving clips (recorded from the real app) and stills, like an App Store page. */
const SHOTS: { src: string; clip?: string; alt: string; cap: string; icon: React.ReactNode }[] = [
  { src: '/guide/video.webp', clip: 'video', alt: 'Recording a video journal, then it appears in the journal, encrypted', cap: 'Film a video journal', icon: <Video aria-hidden /> },
  { src: '/guide/voice.webp', clip: 'voice', alt: 'Recording a voice note in the journal', cap: 'Talk instead of typing', icon: <Mic aria-hidden /> },
  { src: '/landing/notes.webp', alt: 'A note with a checklist, a heading and bullet points', cap: 'Notes and checklists', icon: <NotebookPen aria-hidden /> },
  { src: '/guide/ask.webp', clip: 'ask', alt: 'Ask: a written summary of the week, then a question answered', cap: 'Ask about your days', icon: <Sparkles aria-hidden /> },
  { src: '/landing/share.webp', alt: 'A share card with a big streak number and a ring of words', cap: 'Share your day', icon: <Share2 aria-hidden /> },
];
const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Landing() {
  const [open, setOpen] = useState(false);
  return (
    <main className="land">
      <SiteHeader page="home" />

      <section className="land-hero">
        <h1>Your private journal.</h1>
        <p>Voice notes, video logs, notes, tasks and habits. Encrypted on your phone.</p>
        <div className="land-cta">
          <a className="btn-primary land-btn" href="/login"><LogIn aria-hidden /> Log in</a>
          <button className="btn-ghost land-btn" onClick={() => { setOpen(true); setTimeout(() => document.getElementById('request')?.scrollIntoView({ behavior: 'smooth' }), 30); }}>Request access <ArrowRight aria-hidden /></button>
        </div>
        <p className="land-small"><Lock aria-hidden /> Log in with your e-mail. We send you a one-time code. New here? Request access below.</p>
      </section>

      <section className="land-shots" aria-label="A look inside" tabIndex={0}>
        {SHOTS.map((s) => (
          <figure key={s.src}>
            <div className="land-phone">{s.clip
              ? <video poster={s.src} muted loop playsInline autoPlay={!calm()} preload={calm() ? 'none' : 'metadata'} aria-label={s.alt} width={390} height={844}>
                  <source src={`/guide/${s.clip}.webm`} type="video/webm" /><source src={`/guide/${s.clip}.mp4`} type="video/mp4" />
                </video>
              : <img src={s.src} alt={s.alt} loading="lazy" width={390} height={844} />}</div>
            <figcaption>{s.icon}{s.cap}</figcaption>
          </figure>
        ))}
      </section>

      <section id="request" className="land-request">
        {open ? <RequestForm /> : (
          <>
            <h2>New here?</h2>
            <p>seouk26 is invite-only for now.</p>
            <button className="btn-primary land-btn" onClick={() => setOpen(true)}>Request access</button>
          </>
        )}
      </section>

      <footer className="land-foot"><a href="/guide">How to use seouk26</a> · <a href="/guide#encryption">Encryption 101</a></footer>
    </main>
  );
}

function RequestForm() {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [website, setWebsite] = useState(''); // honeypot, hidden from people
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState<false | 'sent' | 'open'>(false);
  if (sent === 'open') return (
    <div className="land-sent" role="status">
      <span className="land-sent-ico"><Check aria-hidden /></span>
      <h2>You can log in now</h2>
      <p>Log in with <b>{email}</b>. We'll send you a one-time code.</p>
      <a className="btn-primary land-btn" href="/login">Log in</a>
    </div>
  );
  if (sent) return (
    <div className="land-sent" role="status">
      <span className="land-sent-ico"><Check aria-hidden /></span>
      <h2>Request sent</h2>
      <p>Once you're approved, log in here with <b>{email}</b>.</p>
      <a className="btn-ghost land-btn" href="/login">Log in</a>
    </div>
  );
  return (
    <form className="land-form" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr('');
      try {
        const result = await requestAccess({ email, name, note, website });
        if (result.open) {
          try { sessionStorage.setItem('sk:requested-email', email.trim().toLowerCase()); location.assign('/login'); return; }
          catch { setSent('open'); } // browser storage unavailable: still offer manual login
        } else setSent('sent');
      } catch (x) { setErr(x instanceof Error ? x.message : 'Something went wrong.'); }
      setBusy(false);
    }}>
      <h2>Request access</h2>
      <label className="field"><span>E-mail</span>
        <input type="email" required autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
      </label>
      <label className="field"><span>Name <i>(optional)</i></span>
        <input autoComplete="name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field"><span>What would you use it for? <i>(optional)</i></span>
        <textarea rows={3} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </label>
      <label className="land-hp" aria-hidden>Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
      {err && <p className="welcome-err" role="alert">{err}</p>}
      <button className="btn-primary land-btn" disabled={busy}>{busy ? 'Sending…' : 'Send request'}</button>
    </form>
  );
}
