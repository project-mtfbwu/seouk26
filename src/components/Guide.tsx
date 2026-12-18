/**
 * /guide: what seouk26 is and how to start, readable without signing in. Mostly pictures:
 * looping clips recorded from the real app, an animated walk-through of adding it to the
 * Home Screen, and two animated flow charts (getting in; how entries stay private).
 * With reduced motion, nothing moves by itself: clips show their last frame and steps are tapped.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { SiteHeader, useSignedIn } from './SiteHeader';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import {
  BadgeCheck, Bookmark, Briefcase, Store, Link2, Image as ImageIcon, Film, Mountain, CalendarRange, TrendingUp, Smile, ListChecks, Search, BookOpen, MessageCircle, Send, Clock, Check, Code, Heart, Palette, Sun, Target, Eye, EyeOff, Hammer, Server, TriangleAlert, Cloud, Copy, Download, EllipsisVertical, KeyRound, Lock, LogIn, Mail, MonitorDown,
  Mic, Pause, Play, Share, Sparkles, Type, Video, ShieldCheck, Smartphone, SquarePlus, UserPlus, X,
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

function Clip({ name, label, square }: { name: string; label: string; square?: boolean }) {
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
    <div className={square ? 'gd-phone gd-square' : 'gd-phone'}>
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
      <p>Encryption turns your words into scrambled letters that require your journal key to open. Your device encrypts entries before sync; email-assisted recovery separately keeps a sealed copy of your key on the server.</p>
      <Clip square name="encryption" label="Explainer: your phone scrambles an entry with your key, the server stores only the scramble, someone else can't open it, and your other phone opens it with your key" />

      <h3 className="gd-h3">Why it matters</h3>
      <ul className="gd-why">
        {WHY.map((w) => <li key={w.title}><span className="gd-node-ico" aria-hidden>{w.icon}</span><div><b>{w.title}</b><p>{w.text}</p></div></li>)}
      </ul>

      <h3 className="gd-h3">How it works</h3>
      <ol className="gd-how">
        <li><b>Your key</b><p>When you start, your phone makes a secret key from 12 random words: your recovery phrase.</p></li>
        <li><b>Locked on your phone</b><p>Every entry, voice note and video is scrambled before it leaves your phone.</p></li>
        <li><b>A seal on every box</b><p>Each scramble carries a seal. Change one bit and it won’t open.</p></li>
        <li><b>Opened on your devices</b><p>Your devices use your key to read your journal. Email-assisted recovery lets you regain that key when signing in on a new device.</p></li>
      </ol>

      <h3 className="gd-h3">Your key, in 15 seconds</h3>
      <p>Your 12 words make one master key. From it come separate keys for entries, for voice and video, and for proving it’s you.</p>
      <Clip square name="key" label="Explainer: 12 random words make one master key, which makes a separate key for entries, for voice and video, and for proving it's you. Same words, same keys on any phone." />

      <h3 className="gd-h3">The seal</h3>
      <p>If anyone changes even one letter on the server, your phone notices and refuses it.</p>
      <Clip square name="seal" label="Explainer: every scrambled entry carries a seal. Someone changes one letter on the server, the seal breaks, and your phone refuses it." />

      <h3 className="gd-h3">What the server really stores</h3>
      <p>This is a real entry, written in seouk26 and then read straight from the database.</p>
      <figure className="gd-shot">
        <img src="/guide/server-view.webp" width="540" loading="lazy" alt="Top: the entry as you see it, 'Coffee with Sam. Felt good today.' Bottom: the same entry as the server stores it, a long string of random letters and numbers. Searching the server for the sentence finds nothing." />
        <figcaption>Top: what you see. Bottom: the same entry on the server.</figcaption>
      </figure>

      <h3 className="gd-h3">Try it yourself</h3>
      <TryIt />

      <h3 className="gd-h3">Who can see what</h3>
      <div className="gd-table" role="table" aria-label="Who can see what">
        <div role="row"><span role="columnheader">Who</span><span role="columnheader">Your entries</span></div>
        <div role="row"><span role="cell">You, logged in</span><span role="cell" className="yes"><Eye aria-hidden /> Yes</span></div>
        <div role="row"><span role="cell">Other people using seouk26</span><span role="cell" className="no"><EyeOff aria-hidden /> No</span></div>
        <div role="row"><span role="cell">The database and storage</span><span role="cell" className="no"><EyeOff aria-hidden /> Scramble only</span></div>
        <div role="row"><span role="cell">AI features you turn on</span><span role="cell">Selected text or audio sent for AI processing when enabled</span></div>
      </div>
      <p className="land-small">For email-assisted recovery, the server keeps a sealed copy of your journal key. Someone with both the server recovery secret and the database could unlock that copy. This is not zero-knowledge encryption. The recovery secret is kept server-side; routine support does not need to read your entries.</p>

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


/* ---------------- who it's for ---------------- */

type How = 'voice' | 'text' | 'video';
type Moment = { when: string; how: How; say: string };
type Case = { id: string; icon: React.ReactNode; who: string; pain: string; want: string; helps: string[]; secret: string; day: Moment[]; ask: string; asks: string[]; clip?: string; clipLabel?: string };
const HOW: Record<How, { icon: React.ReactNode; label: string }> = {
  voice: { icon: <Mic aria-hidden />, label: 'Voice note' },
  text: { icon: <Type aria-hidden />, label: 'Typed' },
  video: { icon: <Video aria-hidden />, label: 'Video' },
};
const CASES: Case[] = [
  { id: 'founder', icon: <Briefcase />, who: 'The founder',
    pain: 'You finish a packed week, but when someone asks what actually moved the business forward, you struggle to remember.',
    want: 'Walk into Monday knowing what you achieved, what went wrong, and what deserves your attention next.',
    helps: ['Talk through meetings, decisions and setbacks as they happen. No end-of-day report to write.', 'Ask AI what you accomplished this week. Get a recap based on your own entries, with links back to the details.', 'Turn the loose ends into dated tasks and build a routine for reviewing your progress. Start Monday with a plan, not a blank page.'],
    secret: 'Your doubts and plans aren’t for your team or investors.',
    day: [
      { when: 'Morning', how: 'voice', say: 'Office today. Two or three meetings, then a catch-up with my developer. If it’s calm, Avengers tonight.' },
      { when: 'Lunch', how: 'text', say: 'Investor call went well. Demo crashed though.' },
      { when: 'Evening', how: 'voice', say: 'Plan fell apart: bugs all day. Left after half an hour and went out to recharge. Best call I made. Happy today.' },
    ], ask: 'What did I do this week?', asks: ['What did I get done this week, for Monday’s stand-up?', 'Which days drained me this month, and why?'], clip: 'voice', clipLabel: 'Recording a quick voice note' },
  { id: 'd2c', icon: <Store />, who: 'The D2C founder or business owner',
    pain: 'You know sales dipped, but the reasons are scattered across chats, calls and your memory. Follow-ups slip through the cracks.',
    want: 'Stay on top of decisions, learn from experiments and stop carrying your entire business in your head.',
    helps: ['Record a quick update after a supplier call or ad test, including what you tried and the results you saw.', 'Ask AI to compare the experiments you logged this month. Recall why you changed direction without scrolling through old chats.', 'Save the next supplier call as a task and stack a daily sales-review habit. Your observations become a plan you can follow.'],
    secret: 'Your margins and worries aren’t for staff, suppliers or rivals.',
    day: [
      { when: 'Morning', how: 'voice', say: 'Sales dipped yesterday. Testing the new ad today, and chasing the packaging supplier.' },
      { when: 'Afternoon', how: 'text', say: 'Call supplier Friday 11am. Reorder 200 boxes.' },
      { when: 'Evening', how: 'video', say: '15 seconds of the new product shoot. Looks premium.' },
    ], ask: 'What did I try for ads this month, and what worked?', asks: ['What did I try for ads this month, and what worked?', 'How did this month compare with last month?'], clip: 'tasks', clipLabel: 'Adding tasks with dates in one line' },
  { id: 'maker', icon: <Code />, who: 'The developer building an app',
    pain: 'You fix bugs and ship features all week. A month later, you can remember the code but not the reasoning behind it.',
    want: 'See how far you’ve come, remember your decisions and pick up where you left off.',
    helps: ['Film a working feature, talk through a bug or jot down the next idea. Each update becomes part of your build journal.', 'Ask AI why you changed the login screen or what you shipped last month. Revisit the entries behind the answer.', 'Keep your next fixes in a checklist and review your progress each week. Slow days no longer erase your sense of momentum.'],
    secret: 'Half-built ideas and dead ends stay yours.',
    day: [
      { when: 'Morning', how: 'text', say: 'Today: fix the login bug, then the share card.' },
      { when: 'Afternoon', how: 'video', say: '20 seconds of the new screen working.' },
      { when: 'Night', how: 'voice', say: 'Login bug was a time zone thing. Shipped. Tired but proud.' },
    ], ask: 'What did I ship this month?', asks: ['What did I ship this month?', 'Why did I change the login screen?'], clip: 'video', clipLabel: 'Recording a short video log' },
  { id: 'artist', icon: <Palette />, who: 'The artist',
    pain: 'Your best ideas arrive when you’re away from your desk. By the time you sit down to create, half of them are gone.',
    want: 'Keep your inspiration alive and turn more of your ideas into finished work.',
    helps: ['Say the idea, film the light or write a quick note before the moment passes. Keep the unfinished work, too.', 'Ask AI what ideas you captured this week, then revisit the recordings or notes that sparked them.', 'Make a checklist for the next shoot, sketch or design session. When you sit down to create, you already have somewhere to start.'],
    secret: 'Unfinished work and doubts aren’t for an audience.',
    day: [
      { when: 'Morning', how: 'voice', say: 'Want to paint the market at sunrise. The orange on the stalls.' },
      { when: 'Midday', how: 'video', say: 'The street, right now. This light!' },
      { when: 'Evening', how: 'text', say: 'Sketch didn’t work. Trying a wider frame tomorrow.' },
    ], ask: 'What ideas did I have this week?', asks: ['What ideas did I have this week?', 'How has my work changed since last month?'], clip: 'share', clipLabel: 'Making a share card' },
  { id: 'prep', icon: <Target />, who: 'Preparing for something',
    pain: 'You start preparing for an exam, interview or big presentation with enthusiasm. Then life gets busy and practice becomes hit-or-miss.',
    want: 'Build a routine you can actually stick to and see evidence that you’re getting better.',
    helps: ['Use HabitStack to break practice into small daily steps, with a minimum version for busy days.', 'Record your speaking practice or study reflections. Listen back to hear the progress you might not notice day to day.', 'Ask AI about your consistency and review your habit history. Know what to practice tomorrow instead of guessing where you stand.'],
    secret: 'Practice is messy. Nobody needs to see the bad takes.',
    day: [
      { when: 'Morning', how: 'text', say: '15 minutes of speaking practice before work. Ticked.' },
      { when: 'Lunch', how: 'voice', say: 'Practised my intro out loud. Better than Monday.' },
      { when: 'Evening', how: 'text', say: 'Skipped the mock test. Doing it first thing tomorrow.' },
    ], ask: 'How regular was I this week?', asks: ['How regular was I this week?', 'Am I doing better than last month?'], clip: 'habits', clipLabel: 'Ticking off habit steps' },
  { id: 'life', icon: <Sun />, who: 'Just living your life',
    pain: 'Another week goes by. You know you were busy, but can barely remember the little moments, conversations or promises that filled it.',
    want: 'Remember the life you’re actually living, spot what matters to you and feel more organized every day.',
    helps: ['Talk, film or type whenever something happens. Your day builds itself into a journal without a nightly writing ritual.', 'Ask AI what you did last weekend or what you wrote about on your happiest days. Revisit the ordinary moments you would have forgotten.', 'Keep shopping lists, reminders and daily habits alongside your memories. End the day knowing what happened and what comes next.'],
    secret: 'No likes, no followers, no posting. Just you.',
    day: [
      { when: 'Morning', how: 'voice', say: 'Slept badly. Coffee, then a slow start.' },
      { when: 'Afternoon', how: 'text', say: 'Lunch with mum. She laughed at my old photos.' },
      { when: 'Night', how: 'voice', say: 'Good day in the end. Grateful for small things.' },
    ], ask: 'When did I feel really good this month?', asks: ['When did I feel really good this month?', 'What did I do last weekend?'] },
];

function WeekMood() {
  const days = [['M', '🙂'], ['T', '😐'], ['W', '😔'], ['T', '😔'], ['F', '🙂'], ['S', '😊'], ['S', '😊']];
  return <div className="gd-mood" role="img" aria-label="A week of moods: a dip mid-week, better by the weekend">{days.map(([d, e], k) => <span key={k}><b>{e}</b><small>{d}</small></span>)}</div>;
}

function WhoFor({ inside }: { inside: boolean | null }) {
  return (
    <>
      <section className="gd-two" aria-labelledby="two">
        <h1 id="two">Who it's for</h1>
        <p><b>Your life, in a journal you can talk to.</b> Ever reach the end of a busy day and wonder what you actually did? Ideas, memories and things you meant to do slip away when they live only in your head.</p>
        <p>With seouk26, capture your day in voice notes, videos or text whenever something happens. Later, turn on AI and chat with your journal about what you did, learned or planned. Keep notes, tasks and HabitStack in the same place, so remembering your life helps you organize the next day.</p>
        <ul className="gd-chips" aria-label="Ways to capture your day">
          <li><Mic aria-hidden /> Hold, talk, let go</li>
          <li><Type aria-hidden /> Type, Enter</li>
          <li><Video aria-hidden /> Tap camera, record</li>
        </ul>
        <ol className="gd-rhythm" aria-label="A day with seouk26">
          <li><b>Morning</b><span>Set your plan</span></li>
          <li><b>During the day</b><span>Capture moments as they happen</span></li>
          <li><b>Evening</b><span>Reflect on your day</span></li>
          <li><b>Later</b><span>Ask AI, recall and plan ahead</span></li>
        </ol>
      </section>
      {CASES.map((c) => (
        <section key={c.id} className="gd-case" aria-labelledby={`c-${c.id}`}>
          <div className="gd-case-vis">
            {c.clip ? <Clip name={c.clip} label={c.clipLabel ?? c.who} /> : <WeekMood />}
            <ol className="gd-day" aria-label={`A day: ${c.who}`}>
              {c.day.map((m) => (
                <li key={m.when}>
                  <span className="gd-day-when">{m.when}</span>
                  <span className="gd-day-how" aria-label={HOW[m.how].label} role="img">{HOW[m.how].icon}</span>
                  <q>{m.say}</q>
                </li>
              ))}
            </ol>
          </div>
          <div className="gd-case-text">
            <div className="gd-case-head">
              <span className="gd-node-ico" aria-hidden>{c.icon}</span>
              <h2 id={`c-${c.id}`}>{c.who}</h2>
            </div>
            <p className="gd-pain">{c.pain}</p>
            <p className="gd-want"><Heart aria-hidden /> <span><b>What you want:</b> {c.want}</span></p>
            <h3>How seouk26 helps</h3>
            <ul className="gd-helps">{c.helps.map((h) => <li key={h}><Check aria-hidden /><span>{h}</span></li>)}</ul>
            <p className="gd-askline"><Sparkles aria-hidden /> <span>Later, ask: <b>“{c.ask}”</b></span></p>
            <p className="gd-secret"><Lock aria-hidden /> {c.secret}</p>
          </div>
        </section>
      ))}
      <section aria-labelledby="yours">
        <h2 id="yours">Not on the list?</h2>
        <p>Whether you’re a student, parent, freelancer or simply trying to get your days together, start with one update. Over time, it becomes a record you can return to, learn from and use to plan what’s next.</p>
        {inside ? <a className="btn-primary land-btn" href="/">Open my journal</a> : <a className="btn-primary land-btn" href="/#request">Request access</a>}
      </section>
    </>
  );
}


/* ---------------- share your day ---------------- */

const SHARE_STEPS: Node[] = [
  { icon: <BookOpen />, title: 'Journal', text: 'Tap the share icon at the top' },
  { icon: <CalendarRange />, title: 'Today or This week', text: 'Pick what to sum up' },
  { icon: <Mountain />, title: 'Pick a background', text: 'Scene, your photo or video' },
  { icon: <Palette />, title: 'Pick a style', text: 'And a colour' },
  { icon: <Share />, title: 'Share or Save', text: 'Story, post or square' },
];
const LINK_STEPS: Node[] = [
  { icon: <BookOpen />, title: 'Open an entry', text: 'Any note, voice note or video' },
  { icon: <EllipsisVertical />, title: 'Tap ··· ', text: 'Then Share link…' },
  { icon: <Clock />, title: 'Choose how long', text: '1 day, 7 days or forever' },
  { icon: <Link2 />, title: 'Create link', text: 'Copy it or send it' },
];

function ShareGuide({ inside }: { inside: boolean | null }) {
  return (
    <>
      <section className="gd-hero">
        <div>
          <h1>Share your day</h1>
          <p>Post a card of what you did, like a run on Strava, but for your day. Your entries stay private: only the numbers and one line go on the card.</p>
          <ul className="gd-chips" aria-label="Ways to share">
            <li><Mountain aria-hidden /> A day or week card</li>
            <li><ImageIcon aria-hidden /> Your own photo</li>
            <li><Film aria-hidden /> Your own video</li>
            <li><Link2 aria-hidden /> A link to one entry</li>
          </ul>
          {inside && <a className="btn-primary land-btn gd-cta" href="/#/share"><Share aria-hidden /> Make a card now</a>}
        </div>
        <Clip name="share" label="Making a share card: picking styles" />
      </section>

      <section aria-labelledby="sh-card">
        <h2 id="sh-card">1. Make a card</h2>
        <Flow nodes={SHARE_STEPS} label="How to make a share card" />
        <div className="gd-sizes" aria-label="Sizes">
          <span><i className="r-story" aria-hidden /> <b>Story</b> 9:16</span>
          <span><i className="r-post" aria-hidden /> <b>Post</b> 4:5</span>
          <span><i className="r-square" aria-hidden /> <b>Square</b> 1:1</span>
        </div>
      </section>

      <section aria-labelledby="sh-own">
        <h2 id="sh-own">2. Use your own photo or video</h2>
        <div className="gd-pair">
          <figure>
            <Clip name="share-photo" label="Choosing my own photo as the card background" />
            <figcaption><b>Photo</b> Tap <b>Photo</b>, then choose one or take one.</figcaption>
          </figure>
          <figure>
            <Clip name="share-video" label="Choosing a video and picking the 15 seconds to keep" />
            <figcaption><b>Video</b> Tap <b>Video</b>, choose one, then drag the frame to pick up to 15 seconds, like a WhatsApp status.</figcaption>
          </figure>
        </div>
        <ul className="gd-ticks">
          <li><Check aria-hidden /> Your photo or video stays on your phone. It’s only drawn into the card.</li>
          <li><Check aria-hidden /> Video cards save as a video you can post to stories.</li>
          <li><Check aria-hidden /> Add a look (filter) and turn sound on or off.</li>
        </ul>
      </section>

      <section aria-labelledby="sh-link">
        <h2 id="sh-link">3. Share one entry as a link</h2>
        <div className="gd-hero gd-flip">
          <Clip name="share-link" label="Making a private link to one entry" />
          <div>
            <p>Like sharing a post from X: send one entry to one person, and nothing else.</p>
            <Flow nodes={LINK_STEPS} label="How to share a link" />
            <ul className="gd-ticks">
              <li><Lock aria-hidden /> The link is the key. Only people with the link can open it.</li>
              <li><Clock aria-hidden /> Make it expire, or turn it off any time.</li>
              <li><EyeOff aria-hidden /> No preview in chat apps unless you switch it on.</li>
            </ul>
          </div>
        </div>
      </section>

      <section aria-labelledby="sh-see">
        <h2 id="sh-see">What people see</h2>
        <div className="gd-see">
          <div className="gd-see-yes"><h3><Eye aria-hidden /> On the card</h3><ul><li>Counts: entries, voice notes, videos, tasks done</li><li>Your streak</li><li>One line you choose</li><li>Your background</li></ul></div>
          <div className="gd-see-no"><h3><EyeOff aria-hidden /> Never on the card</h3><ul><li>What you said or wrote</li><li>Your recordings</li><li>Your moods</li><li>Anything else in your journal</li></ul></div>
        </div>
      </section>
    </>
  );
}

/* ---------------- ask ---------------- */

const DEMO: { q: string; a: string }[] = [
  { q: 'What did I do last week?', a: 'A busy one. Monday and Tuesday were meetings and the investor call, which went well. Wednesday the demo crashed and you spent the day on bugs. You fixed the login on Thursday and shipped it. Friday you took the afternoon off to recharge, and said it was the best call you made.' },
  { q: 'How did this month compare with last month?', a: 'You showed up more: 22 days with an entry, up from 15. Speaking practice went from 9 days to 17. Moods were steadier too: fewer low days mid-week. The one thing that slipped was the gym, from 8 days to 3.' },
  { q: 'When did I feel really good this month?', a: 'Three days stand out: the 4th, after lunch with your mum; the 12th, when the new screen worked; and the 20th, a long walk after you shipped. All three were days with time outside.' },
  { q: 'What did I plan for today?', a: 'This morning you said: office, two or three meetings, a catch-up with your developer, and Avengers tonight if it’s calm. Two tasks are due today: send the deck, and call the supplier at 11.' },
];

function ChatDemo() {
  const c = useCycle(DEMO.length, 9000);
  const [n, setN] = useState(0);
  const d = DEMO[c.i];
  useEffect(() => {
    if (still()) { setN(d.a.length); return; }
    setN(0);
    const t = setInterval(() => setN((x) => (x >= d.a.length ? x : x + 4)), 30);
    return () => clearInterval(t);
  }, [c.i, d.a.length]);
  return (
    <div className="gd-chat-wrap" ref={c.ref}>
      <div className="gd-chat" role="group" aria-label={`Example: you ask “${d.q}”`}>
        <div className="gd-chat-top"><Sparkles aria-hidden /> Ask · Chat <small>Example</small></div>
        <div className="gd-bub me">{d.q}</div>
        <div className="gd-bub ai" aria-live="off"><span aria-hidden>{d.a.slice(0, n)}</span><span className="sr-only">{d.a}</span>{n < d.a.length && <i className="gd-caret" aria-hidden />}</div>
        <div className="gd-chat-in" aria-hidden><span>Ask about your journal…</span><Send /></div>
      </div>
      <div className="gd-chat-picks" role="group" aria-label="Example questions">
        {DEMO.map((x, k) => <button key={x.q} className={k === c.i ? 'on' : ''} aria-pressed={k === c.i} onClick={() => c.setI(k)}>{x.q}</button>)}
      </div>
    </div>
  );
}

const ASK_FLOW: Node[] = [
  { icon: <MessageCircle />, title: 'You ask', text: 'In your own words' },
  { icon: <Search />, title: 'Your phone finds', text: 'The entries that match' },
  { icon: <Cloud />, title: 'AI reads just those', text: 'Only for this answer' },
  { icon: <Sparkles />, title: 'You get the story', text: 'With links to the entries' },
  { icon: <Lock />, title: 'Saved, encrypted', text: 'In your chats' },
];
const KINDS = [
  { icon: <CalendarRange />, title: 'Look back', qs: ['What did I do last week?', 'What happened in March?'] },
  { icon: <TrendingUp />, title: 'Compare', qs: ['How did this month compare with last month?', 'Am I more regular than before?'] },
  { icon: <Smile />, title: 'Feelings', qs: ['When did I feel really good this month?', 'What made last week hard?'] },
  { icon: <ListChecks />, title: 'Plans and tasks', qs: ['What did I plan for today?', 'What’s still open from last week?'] },
  { icon: <Target />, title: 'Habits', qs: ['How regular was I with practice?', 'Which days do I skip most?'] },
  { icon: <Search />, title: 'Find', qs: ['When did I talk about the supplier?', 'Why did I change the login?'] },
];

function AskGuide({ inside }: { inside: boolean | null }) {
  return (
    <>
      <section className="gd-hero">
        <div>
          <h1>Ask</h1>
          <p>Your journal, as a conversation. Ask in plain words, and get the story of your days back, like a friend who remembers everything you told them.</p>
          <div className="gd-two-tabs">
            <div><b><Sparkles aria-hidden /> Overview</b><span>Opens with your day or week already written up. Nothing to type.</span></div>
            <div><b><MessageCircle aria-hidden /> Chat</b><span>Ask anything about your past, then follow up.</span></div>
          </div>
          {inside && <a className="btn-primary land-btn gd-cta" href="/#/ask/chat"><Sparkles aria-hidden /> Open Ask</a>}
        </div>
        <Clip name="ask" label="Ask: the overview of the week, then a question in Chat" />
      </section>

      <section aria-labelledby="ask-try">
        <h2 id="ask-try">See it answer</h2>
        <ChatDemo />
      </section>

      <section aria-labelledby="ask-what">
        <h2 id="ask-what">What you can ask</h2>
        <ul className="gd-kinds">
          {KINDS.map((k) => (
            <li key={k.title}><span className="gd-node-ico" aria-hidden>{k.icon}</span><b>{k.title}</b>{k.qs.map((q) => <q key={q}>{q}</q>)}</li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="ask-how">
        <h2 id="ask-how">How to ask well</h2>
        <ol className="gd-tips">
          <li><Clock aria-hidden /><span><b>Name a time.</b> “last week”, “in March”, “this month vs last month”.</span></li>
          <li><Target aria-hidden /><span><b>One thing at a time.</b> “What did I try for ads?” beats “tell me everything”.</span></li>
          <li><MessageCircle aria-hidden /><span><b>Follow up.</b> “And the week before?” It remembers the chat.</span></li>
          <li><BookOpen aria-hidden /><span><b>Tap the sources.</b> Each answer links to the entries it used.</span></li>
          <li><Mic aria-hidden /><span><b>Talk more, get more.</b> Ask only knows what you recorded or wrote.</span></li>
        </ol>
      </section>

      <section aria-labelledby="ask-flow">
        <h2 id="ask-flow">What happens when you ask</h2>
        <Flow nodes={ASK_FLOW} label="What happens when you ask" ms={2000} />
        <p className="land-small"><Lock aria-hidden /> Ask is off until you turn it on. Then selected entries may be sent to Cloudflare Workers AI for answers and automatic summaries. Other AI features may send your recordings or text for processing.</p>
      </section>

      <section aria-labelledby="ask-who">
        <h2 id="ask-who">Questions people like you ask</h2>
        <ul className="gd-askwho">
          {CASES.map((c) => (
            <li key={c.id}><span className="gd-node-ico" aria-hidden>{c.icon}</span><div><b>{c.who}</b>{c.asks.map((q) => <q key={q}>{q}</q>)}</div></li>
          ))}
        </ul>
      </section>
    </>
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
  { icon: <Cloud />, title: 'Server keeps the scramble', text: 'Encrypted content at rest' },
  { icon: <ShieldCheck />, title: 'Your phones unscramble', text: 'Only with your key' },
];

export function Guide() {
  type Tab = 'use' | 'who' | 'share' | 'ask' | 'enc';
  const HASH: Record<Tab, string> = { use: '', who: '#who', share: '#share', ask: '#ask', enc: '#encryption' };
  const fromHash = (): Tab => ((Object.keys(HASH) as Tab[]).find((t) => HASH[t] && HASH[t] === location.hash) ?? 'use');
  const inside = useSignedIn();
  const [tab, setTab] = useState<Tab>(fromHash);
  useEffect(() => {
    document.title = { enc: 'Encryption 101 · seouk26', who: 'Who seouk26 is for', share: 'Share your day · seouk26', ask: 'How to use Ask · seouk26', use: 'How to use seouk26' }[tab];
    const f = () => setTab(fromHash());
    addEventListener('hashchange', f); return () => removeEventListener('hashchange', f);
  }, [tab]);
  const pick = (t: Tab) => { history.replaceState(null, '', HASH[t] || location.pathname); setTab(t); scrollTo(0, 0); };
  return (
    <main className="land guide">
      <SiteHeader page={tab} onPick={pick} />
      {tab === 'who' ? (
        <div className="gd-panel" id="p-who"><WhoFor inside={inside} /></div>
      ) : tab === 'share' ? (
        <div className="gd-panel" id="p-share"><ShareGuide inside={inside} /></div>
      ) : tab === 'ask' ? (
        <div className="gd-panel" id="p-ask"><AskGuide inside={inside} /></div>
      ) : tab === 'enc' ? (
        <div className="gd-panel" id="p-enc">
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
      <div className="gd-panel" id="p-use">

      <section className="gd-hero">
        <div>
          <h1>What is seouk26?</h1>
          <p>A private journal for your phone. Talk, record or write about your day, plan tasks and build habits.</p>
          <p className="land-small"><Lock aria-hidden /> Encrypted on your device, with email-assisted recovery.</p>
        </div>
        <Clip name="voice" label="A voice note being recorded in the journal" />
      </section>

      {inside === false && (
      <section aria-labelledby="in">
        <h2 id="in">1. Get in</h2>
        <Flow nodes={GET_IN} label="How to get in" />
        <a className="btn-primary land-btn gd-cta" href="/login"><LogIn aria-hidden /> Log in</a>
      </section>
      )}

      <section aria-labelledby="home">
        <h2 id="home">{inside === false ? '2. ' : '1. '}Add it to your Home Screen</h2>
        <p>It's a web app: no app store. Add it once and it opens full screen.</p>
        <Install />
      </section>

      <section aria-labelledby="allow">
        <h2 id="allow">{inside === false ? '3. ' : '2. '}Tap Allow</h2>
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
