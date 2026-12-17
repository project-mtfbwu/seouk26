/**
 * /guide: what seouk26 is and how to start, readable without signing in. Mostly pictures:
 * looping clips recorded from the real app, an animated walk-through of adding it to the
 * Home Screen, and two animated flow charts (getting in; how entries stay private).
 * With reduced motion, nothing moves by itself: clips show their last frame and steps are tapped.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import {
  BadgeCheck, Bookmark, Check, Eye, EyeOff, Hammer, Server, TriangleAlert, Cloud, Copy, Download, EllipsisVertical, KeyRound, Lock, LogIn, Mail, MonitorDown,
  Pause, Play, Share, ShieldCheck, Smartphone, SquarePlus, UserPlus, X,
} from 'lucide-react';

type Platform = 'iphone' | 'android' | 'computer';
const detect = (): Platform => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1) ? 'iphone' : /Android/.test(navigator.userAgent) ? 'android' : 'computer';
const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Cycles 0..n-1 every `ms` while on screen; with reduced motion it only moves when tapped. */
function useCycle(n: number, ms: number) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(still);
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.3 });
    io.observe(el); return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (paused || !seen) return;
    const t = setInterval(() => setI((x) => (x + 1) % n), ms);
    return () => clearInterval(t);
  }, [paused, seen, n, ms]);
  return { i, setI: (x: number) => { setI(x); setPaused(true); }, paused, toggle: () => setPaused((p) => !p), ref };
}

/* ---------------- clips ---------------- */

function Clip({ name, label }: { name: string; label: string }) {
  const v = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [user, setUser] = useState<boolean | null>(still() ? false : null); // null: follow scrolling
  useEffect(() => {
    const el = v.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      if (user === false) return;
      if (e.isIntersecting) { el.preload = 'auto'; void el.play().catch(() => {}); } else el.pause();
    }, { threshold: 0.4 });
    io.observe(el); return () => io.disconnect();
  }, [user]);
  const toggle = () => { const el = v.current; if (!el) return; if (el.paused) { setUser(true); void el.play(); } else { setUser(false); el.pause(); } };
  return (
    <div className="gd-phone">
      <video ref={v} poster={`/guide/${name}.webp`} muted loop playsInline preload="none"
        aria-label={label} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}>
        <source src={`/guide/${name}.webm`} type="video/webm" />
        <source src={`/guide/${name}.mp4`} type="video/mp4" />
      </video>
      <button className="gd-pp" onClick={toggle} aria-label={playing ? `Pause: ${label}` : `Play: ${label}`}>{playing ? <Pause aria-hidden /> : <Play aria-hidden />}</button>
    </div>
  );
}

/* ---------------- flow charts ---------------- */

type Node = { icon: React.ReactNode; title: string; text: string };

function Flow({ nodes, label, ms = 1800, extra }: { nodes: Node[]; label: string; ms?: number; extra?: (i: number) => React.ReactNode }) {
  const c = useCycle(nodes.length, ms);
  return (
    <div className="gd-flow-wrap" ref={c.ref}>
      <ol className="gd-flow" aria-label={label}>
        {nodes.map((n, k) => (
          <li key={n.title} className={k === c.i ? 'on' : k < c.i ? 'done' : ''}>
            <button className="gd-node" onClick={() => c.setI(k)} aria-current={k === c.i ? 'step' : undefined}>
              <span className="gd-node-ico" aria-hidden>{n.icon}</span>
              <b>{n.title}</b>
              <span>{n.text}</span>
            </button>
            {k < nodes.length - 1 && <span className="gd-link" aria-hidden><i /></span>}
          </li>
        ))}
      </ol>
      {extra?.(c.i)}
      <button className="gd-anim-btn" onClick={c.toggle}>{c.paused ? <><Play aria-hidden /> Play</> : <><Pause aria-hidden /> Pause</>}</button>
    </div>
  );
}

const PLAIN = 'Coffee with Sam.';
const CHARS = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ0123456789+/';
function Scramble({ on }: { on: boolean }) {
  const [s, setS] = useState(PLAIN);
  useEffect(() => {
    if (!on) { setS(PLAIN); return; }
    const mix = () => setS(Array.from(PLAIN, () => CHARS[Math.floor(Math.random() * CHARS.length)]).join(''));
    mix(); if (still()) return;
    const t = setInterval(mix, 120); return () => clearInterval(t);
  }, [on]);
  return <code className={on ? 'gd-scr on' : 'gd-scr'} aria-label={on ? 'scrambled text' : PLAIN}>{s}</code>;
}

/* ---------------- install walk-through ---------------- */

const INSTALL: Record<Platform, { label: string; steps: string[] }> = {
  iphone: { label: 'iPhone', steps: ['Open seouk26.com in Safari and tap Share.', 'Tap “Add to Home Screen”.', 'Tap “Add”.', 'Open seouk26 from your Home Screen.'] },
  android: { label: 'Android', steps: ['Open seouk26.com in Chrome and tap ⋮.', 'Tap “Install app”.', 'Tap “Install”.', 'Open seouk26 from your Home screen.'] },
  computer: { label: 'Computer', steps: ['Open seouk26.com in Chrome or Edge.', 'Click the install icon in the address bar.', 'Click “Install”.', 'seouk26 opens in its own window.'] },
};

function HomeGrid() {
  return (
    <div className="mk-home">
      {Array.from({ length: 11 }, (_, k) => <span key={k} className="mk-app" />)}
      <span className="mk-app mk-ours"><img src="/icons/icon-192.png" alt="" /><small>seouk26</small></span>
    </div>
  );
}

function Mock({ p, i }: { p: Platform; i: number }) {
  const page = <div className="mk-page"><img src="/icons/icon-192.png" alt="" /><b>seouk26</b><i /><i /><i /></div>;
  if (p === 'computer') return (
    <div className="mk mk-desk" aria-hidden>
      <div className="mk-bar"><span className="mk-dots"><i /><i /><i /></span><span className="mk-url">seouk26.com<span className={`mk-hot ${i === 1 ? 'tap' : ''}`}><MonitorDown /></span></span></div>
      <div className="mk-body">
        {i < 3 ? page : <div className="mk-standalone"><img src="/icons/icon-192.png" alt="" /><b>seouk26</b><span>in its own window</span></div>}
        {i === 2 && <div className="mk-dialog"><b>Install app?</b><span>seouk26</span><div><span>Cancel</span><span className="mk-btn tap">Install</span></div></div>}
      </div>
    </div>
  );
  const ios = p === 'iphone';
  return (
    <div className={`mk mk-phone ${ios ? 'ios' : 'droid'}`} aria-hidden>
      {i === 3 ? <HomeGrid /> : (
        <>
          {!ios && <div className="mk-top"><span className="mk-url">seouk26.com</span><span className={`mk-hot ${i === 0 ? 'tap' : ''}`}><EllipsisVertical /></span></div>}
          <div className="mk-body">{page}</div>
          {ios && <div className="mk-bottom"><span className="mk-url">seouk26.com</span><span className={`mk-hot ${i === 0 ? 'tap' : ''}`}><Share /></span></div>}
          {i === 1 && (ios
            ? <div className="mk-sheet"><span><Copy /> Copy</span><span className="mk-hl tap"><SquarePlus /> Add to Home Screen</span><span><Bookmark /> Add Bookmark</span></div>
            : <div className="mk-menu"><span>New tab</span><span>Bookmarks</span><span className="mk-hl tap"><Download /> Install app</span><span>Settings</span></div>)}
          {i === 2 && <div className="mk-dialog"><img src="/icons/icon-192.png" alt="" /><b>{ios ? 'Add to Home Screen' : 'Install app?'}</b><span>seouk26</span><div><span>Cancel</span><span className="mk-btn tap">{ios ? 'Add' : 'Install'}</span></div></div>}
        </>
      )}
    </div>
  );
}

function Install() {
  const [tab, setTab] = useState<Platform>(detect);
  const c = useCycle(4, 2200);
  const [prompt, setPrompt] = useState<{ prompt: () => Promise<void> } | null>(null);
  useEffect(() => {
    const f = (e: Event) => { e.preventDefault(); setPrompt(e as unknown as { prompt: () => Promise<void> }); };
    addEventListener('beforeinstallprompt', f); return () => removeEventListener('beforeinstallprompt', f);
  }, []);
  if (installed()) return <p className="guide-done">Already on this device's Home Screen.</p>;
  return (
    <div className="gd-install" ref={c.ref}>
      {prompt && <button className="btn-primary land-btn" onClick={() => void prompt.prompt().then(() => setPrompt(null))}><Download aria-hidden /> Install seouk26</button>}
      <div className="guide-tabs" role="tablist" aria-label="Your device">
        {(Object.keys(INSTALL) as Platform[]).map((p) => (
          <button key={p} role="tab" aria-selected={tab === p} className={tab === p ? 'on' : ''} onClick={() => { setTab(p); c.setI(0); }}>{INSTALL[p].label}</button>
        ))}
      </div>
      <div className="gd-install-row" role="tabpanel" aria-label={`${INSTALL[tab].label} steps`}>
        <Mock p={tab} i={c.i} />
        <div>
          <ol className="gd-steps">
            {INSTALL[tab].steps.map((s, k) => (
              <li key={s} className={k === c.i ? 'on' : ''}><button onClick={() => c.setI(k)} aria-current={k === c.i ? 'step' : undefined}><span>{k + 1}</span>{s}</button></li>
            ))}
          </ol>
          <button className="gd-anim-btn" onClick={c.toggle}>{c.paused ? <><Play aria-hidden /> Play</> : <><Pause aria-hidden /> Pause</>}</button>
        </div>
      </div>
    </div>
  );
}


/* ---------------- encryption 101 ---------------- */

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
/** Real XChaCha20-Poly1305, the same as the app uses, with a throwaway key made on this page. */
function TryIt() {
  const key = useMemo(() => randomBytes(32), []);
  const [text, setText] = useState('Coffee with Sam. Felt good.');
  const [box, setBox] = useState<{ nonce: Uint8Array; ct: Uint8Array } | null>(null);
  const [tampered, setTampered] = useState(false);
  useEffect(() => { const nonce = randomBytes(24); setBox({ nonce, ct: xchacha20poly1305(key, nonce).encrypt(utf8ToBytes(text)) }); setTampered(false); }, [text, key]);
  const opened = useMemo(() => {
    if (!box) return '';
    const ct = box.ct.slice(); if (tampered) ct[0] ^= 1;
    try { return new TextDecoder().decode(xchacha20poly1305(key, box.nonce).decrypt(ct)); } catch { return null; }
  }, [box, tampered, key]);
  return (
    <div className="gd-try">
      <label className="field"><span>Type something</span>
        <input value={text} maxLength={120} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="gd-try-row"><span className="gd-try-tag"><Server aria-hidden /> What the server gets</span><code className="gd-try-ct">{box ? b64(box.ct) : ''}</code></div>
      <div className="gd-try-row"><span className="gd-try-tag"><KeyRound aria-hidden /> Your phone opens it</span>
        {opened === null ? <span className="gd-try-bad"><TriangleAlert aria-hidden /> Refused: someone changed it</span> : <span className="gd-try-ok"><Check aria-hidden /> {opened}</span>}
      </div>
      <button className="btn-ghost land-btn" onClick={() => setTampered((t) => !t)}><Hammer aria-hidden /> {tampered ? 'Undo the change' : 'Change one bit on the server'}</button>
      <p className="land-small">Runs on this page with a key made just now. Type the same thing twice and the scramble still changes: a fresh random number is mixed in every time.</p>
    </div>
  );
}

const WHY = [
  { icon: <Server />, title: 'Servers get hacked', text: 'Leaks happen to big companies too. A stolen scramble is useless without your key.' },
  { icon: <Eye />, title: 'Nosy people', text: 'Other people using seouk26 can’t read your journal.' },
  { icon: <Hammer />, title: 'Tampering', text: 'If anyone changes a stored entry, your phone notices and refuses it.' },
];

function Encryption101() {
  return (
    <section aria-labelledby="enc">
      <h2 id="enc">Encryption 101</h2>
      <p>Encryption turns your words into scrambled letters that only your key can turn back. Think of a locked box: the server keeps the box; you keep the key.</p>

      <h3 className="gd-h3">Why it matters</h3>
      <ul className="gd-why">
        {WHY.map((w) => <li key={w.title}><span className="gd-node-ico" aria-hidden>{w.icon}</span><div><b>{w.title}</b><p>{w.text}</p></div></li>)}
      </ul>

      <h3 className="gd-h3">How it works</h3>
      <ol className="gd-how">
        <li><b>Your key</b><p>When you start, your phone makes a secret key from 12 random words: your recovery phrase.</p></li>
        <li><b>Locked on your phone</b><p>Every entry, voice note and video is scrambled before it leaves your phone.</p></li>
        <li><b>A seal on every box</b><p>Each scramble carries a seal. Change one bit and it won’t open.</p></li>
        <li><b>Opened only on your phones</b><p>Your phones unscramble with your key. Nobody else has it.</p></li>
      </ol>

      <h3 className="gd-h3">Try it yourself</h3>
      <TryIt />

      <h3 className="gd-h3">Who can see what</h3>
      <div className="gd-table" role="table" aria-label="Who can see what">
        <div role="row"><span role="columnheader">Who</span><span role="columnheader">Your entries</span></div>
        <div role="row"><span role="cell">You, logged in</span><span role="cell" className="yes"><Eye aria-hidden /> Yes</span></div>
        <div role="row"><span role="cell">Other people using seouk26</span><span role="cell" className="no"><EyeOff aria-hidden /> No</span></div>
        <div role="row"><span role="cell">The database and storage</span><span role="cell" className="no"><EyeOff aria-hidden /> Scramble only</span></div>
        <div role="row"><span role="cell">AI features you turn on</span><span role="cell">Only the item being worked on, not kept</span></div>
      </div>
      <p className="land-small">To let your e-mail code open your journal on a new phone, the server keeps a sealed copy of your key. The owner of seouk26 doesn’t open journals.</p>

      <details className="gd-src">
        <summary>The science behind it</summary>
        <ul>
          <li>Scrambling: ChaCha20 (Bernstein, SASC 2008). The longer-nonce XChaCha version is an IETF draft.</li>
          <li>Seal: Poly1305 (Bernstein, Fast Software Encryption 2005).</li>
          <li>Key from your words: HKDF (Krawczyk, CRYPTO 2010).</li>
          <li>Proving it’s you to the server: Ed25519 (Bernstein et al., Journal of Cryptographic Engineering 2012).</li>
          <li>Scrambling and seal together are standardised as IETF RFC 8439. The 12 words follow BIP-39, a community standard.</li>
        </ul>
      </details>
    </section>
  );
}

/* ---------------- page ---------------- */

const FEATURES = [
  { clip: 'voice', title: 'Voice notes', text: 'Hold the mic and talk. Let go to save.' },
  { clip: 'video', title: 'Video logs', text: 'Tap the camera, record, stop. It saves by itself.' },
  { clip: 'notes', title: 'Notes', text: 'Type [] for a checklist. Tap a circle to tick it.' },
  { clip: 'tasks', title: 'Tasks', text: 'Tap +, type, Enter. Tick it when it’s done.' },
  { clip: 'habits', title: 'HabitStack', text: 'Small daily steps. Tick them off, keep your streak.' },
  { clip: 'share', title: 'Share your day', text: 'Pick a style, then post the card.' },
];

const GET_IN: Node[] = [
  { icon: <UserPlus />, title: 'Request access', text: 'On the front page' },
  { icon: <BadgeCheck />, title: 'Get approved', text: 'We add your e-mail' },
  { icon: <LogIn />, title: 'Tap Log in', text: 'Type your e-mail' },
  { icon: <Mail />, title: 'Enter the code', text: 'We e-mail it to you' },
  { icon: <Smartphone />, title: 'You’re in', text: 'Stays logged in' },
];

const PRIVATE: Node[] = [
  { icon: <Smartphone />, title: 'You write', text: 'On your phone' },
  { icon: <KeyRound />, title: 'Phone scrambles it', text: 'With your own key' },
  { icon: <Cloud />, title: 'Server keeps the scramble', text: 'It can’t read it' },
  { icon: <ShieldCheck />, title: 'Your phones unscramble', text: 'Only with your key' },
];

export function Guide() {
  const [tab, setTab] = useState<'use' | 'enc'>(() => (location.hash === '#encryption' ? 'enc' : 'use'));
  useEffect(() => {
    document.title = tab === 'enc' ? 'Encryption 101 · seouk26' : 'How to use seouk26';
    const f = () => setTab(location.hash === '#encryption' ? 'enc' : 'use');
    addEventListener('hashchange', f); return () => removeEventListener('hashchange', f);
  }, [tab]);
  const pick = (t: 'use' | 'enc') => { history.replaceState(null, '', t === 'enc' ? '#encryption' : location.pathname); setTab(t); scrollTo(0, 0); };
  return (
    <main className="land guide">
      <header className="land-top">
        <a className="land-brand" href="/"><img src="/icons/icon-192.png" alt="" width={32} height={32} /><b>seouk26</b><span>a.journal.loop</span></a>
        <a className="land-login-link" href="/login">Log in</a>
      </header>
      <div className="gd-tabs" role="tablist" aria-label="Guide">
        <button role="tab" id="t-use" aria-controls="p-use" aria-selected={tab === 'use'} className={tab === 'use' ? 'on' : ''} onClick={() => pick('use')}>How to use</button>
        <button role="tab" id="t-enc" aria-controls="p-enc" aria-selected={tab === 'enc'} className={tab === 'enc' ? 'on' : ''} onClick={() => pick('enc')}><Lock aria-hidden /> Encryption 101</button>
      </div>
      {tab === 'enc' ? (
        <div className="gd-panel" role="tabpanel" id="p-enc" aria-labelledby="t-enc">
          <Encryption101 />
          <section aria-labelledby="priv">
            <h2 id="priv">The journey of one entry</h2>
            <Flow nodes={PRIVATE} label="The journey of one entry" ms={2200} extra={(i) => (
              <div className="gd-packet" aria-live="off">
                <span>What travels:</span> <Scramble on={i === 1 || i === 2} />
                <span className="gd-nope"><X aria-hidden /> Other people can't unscramble it</span>
              </div>
            )} />
          </section>
        </div>
      ) : (
      <div className="gd-panel" role="tabpanel" id="p-use" aria-labelledby="t-use">

      <section className="gd-hero">
        <div>
          <h1>What is seouk26?</h1>
          <p>A private journal for your phone. Talk, record or write about your day, plan tasks and build habits.</p>
          <p className="land-small"><Lock aria-hidden /> Only you can read your entries.</p>
        </div>
        <Clip name="voice" label="A voice note being recorded in the journal" />
      </section>

      <section aria-labelledby="in">
        <h2 id="in">1. Get in</h2>
        <Flow nodes={GET_IN} label="How to get in" />
        <a className="btn-primary land-btn gd-cta" href="/login"><LogIn aria-hidden /> Log in</a>
      </section>

      <section aria-labelledby="home">
        <h2 id="home">2. Add it to your Home Screen</h2>
        <p>It's a web app: no app store. Add it once and it opens full screen.</p>
        <Install />
      </section>

      <section aria-labelledby="allow">
        <h2 id="allow">3. Tap Allow</h2>
        <div className="gd-allow">
          <div className="gd-ask" aria-hidden><b>“seouk26” would like to use the microphone</b><div><span>Don't Allow</span><span className="mk-btn">Allow</span></div></div>
          <p>The first time you record, your phone asks for the microphone and camera. Tap <b>Allow</b>. Do the same for notifications if you want reminders. On iPhone, reminders need the Home Screen app.</p>
        </div>
      </section>

      <section aria-labelledby="what">
        <h2 id="what">What you can do</h2>
        <ul className="gd-features">
          {FEATURES.map((f) => (
            <li key={f.clip}>
              <Clip name={f.clip} label={`${f.title}: ${f.text}`} />
              <b>{f.title}</b>
              <p>{f.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="guide-tips" aria-labelledby="tips">
        <h2 id="tips">Good to know</h2>
        <ul>
          <li>Write down your <b>recovery phrase</b> (Settings → Recovery phrase). It's your spare key.</li>
          <li>Works offline. Your entries sync when you're back online.</li>
          <li>To log out: Settings → Log out.</li>
        </ul>
      </section>

      <section aria-labelledby="safe">
        <h2 id="safe">Is it private?</h2>
        <p>Yes. Your entries are scrambled on your phone before they're saved. <button className="btn-link gd-inline" onClick={() => pick('enc')}>See how encryption works</button></p>
      </section>
      </div>
      )}

      <footer className="land-foot"><a href="/">seouk26</a> · a.journal.loop</footer>
    </main>
  );
}
