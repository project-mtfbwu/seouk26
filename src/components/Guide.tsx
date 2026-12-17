/**
 * /guide: what seouk26 is and how to start, readable without signing in. Plain steps:
 * get access, install it on the phone (it's a web app, no app store), allow mic and camera.
 */
import { useEffect, useState } from 'react';
import { Bell, CalendarCheck, Download, ListChecks, Lock, LogIn, Mic, NotebookPen, Share2, Sparkles, Video } from 'lucide-react';

type Platform = 'iphone' | 'android' | 'computer';
const detect = (): Platform => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1) ? 'iphone' : /Android/.test(navigator.userAgent) ? 'android' : 'computer';
const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

const INSTALL: Record<Platform, { label: string; steps: string[] }> = {
  iphone: { label: 'iPhone', steps: ['Open seouk26.com in Safari.', 'Tap the Share button (the square with an arrow).', 'Tap “Add to Home Screen”, then “Add”.', 'Open seouk26 from your Home Screen.'] },
  android: { label: 'Android', steps: ['Open seouk26.com in Chrome.', 'Tap the ⋮ menu.', 'Tap “Install app” or “Add to Home screen”.', 'Open seouk26 from your Home screen.'] },
  computer: { label: 'Computer', steps: ['Open seouk26.com in Chrome or Edge.', 'Click the install icon at the right of the address bar.', 'Click “Install”.'] },
};

const FEATURES = [
  { icon: <Mic />, title: 'Voice notes', text: 'Hold the mic and talk. Let go to save. Turn on transcripts in Settings.' },
  { icon: <Video />, title: 'Video logs', text: 'Tap the camera for a quick video diary.' },
  { icon: <NotebookPen />, title: 'Notes', text: 'Checklists, bullets and headings, like Apple Notes.' },
  { icon: <ListChecks />, title: 'Tasks', text: 'To-dos with dates and reminders.' },
  { icon: <CalendarCheck />, title: 'HabitStack', text: 'Small daily habits in steps. Tick them off and watch your streak.' },
  { icon: <Sparkles />, title: 'Ask', text: 'A summary of your day and week, and a chat about your own entries.' },
  { icon: <Share2 />, title: 'Share your day', text: 'Make a story card with your streak and post it.' },
];

export function Guide() {
  const [tab, setTab] = useState<Platform>(detect);
  const [prompt, setPrompt] = useState<{ prompt: () => Promise<void> } | null>(null);
  useEffect(() => {
    document.title = 'How to use seouk26';
    const f = (e: Event) => { e.preventDefault(); setPrompt(e as unknown as { prompt: () => Promise<void> }); };
    addEventListener('beforeinstallprompt', f);
    return () => removeEventListener('beforeinstallprompt', f);
  }, []);
  return (
    <main className="land guide">
      <header className="land-top">
        <a className="land-brand" href="/"><img src="/icons/icon-192.png" alt="" width={32} height={32} /><b>seouk26</b><span>a.journal.loop</span></a>
        <a className="land-login-link" href="/login">Log in</a>
      </header>

      <section className="guide-intro">
        <h1>What is seouk26?</h1>
        <p>A private journal for your phone. Talk, record or write about your day, plan tasks, build habits, and see how your week went.</p>
        <p className="land-small"><Lock aria-hidden /> Your entries are encrypted on your phone. Other people using seouk26 can't see them.</p>
      </section>

      <section className="guide-steps" aria-labelledby="start">
        <h2 id="start">Get started</h2>
        <ol>
          <li>
            <h3>Get access</h3>
            <p>Ask for an account on the <a href="/#request">front page</a>. Once you're approved, tap <b>Log in</b>, enter your e-mail and type the code we send you. You stay logged in on that phone.</p>
            <a className="btn-ghost land-btn" href="/login"><LogIn aria-hidden /> Log in</a>
          </li>
          <li>
            <h3>Add it to your Home Screen</h3>
            <p>seouk26 is a web app, so there's no app store. Add it once and it opens full screen, like any app.</p>
            {installed() ? <p className="guide-done">Already installed on this device.</p> : (
              <>
                {prompt && <button className="btn-primary land-btn" onClick={() => void prompt.prompt().then(() => setPrompt(null))}><Download aria-hidden /> Install seouk26</button>}
                <div className="guide-tabs" role="tablist" aria-label="Your device">
                  {(Object.keys(INSTALL) as Platform[]).map((p) => (
                    <button key={p} role="tab" aria-selected={tab === p} className={tab === p ? 'on' : ''} onClick={() => setTab(p)}>{INSTALL[p].label}</button>
                  ))}
                </div>
                <div role="tabpanel" aria-label={`${INSTALL[tab].label} steps`}>
                  <ol className="guide-howto">{INSTALL[tab].steps.map((s) => <li key={s}>{s}</li>)}</ol>
                </div>
              </>
            )}
          </li>
          <li>
            <h3>Allow the microphone and camera</h3>
            <p>The first time you record, your phone asks. Tap <b>Allow</b>. For reminders, tap <b>Allow</b> on notifications too. On iPhone, reminders only work from the Home Screen app.</p>
            <p className="land-small"><Bell aria-hidden /> You can change these later in your phone's settings.</p>
          </li>
        </ol>
      </section>

      <section className="guide-features" aria-labelledby="what">
        <h2 id="what">What you can do</h2>
        <ul>
          {FEATURES.map((f) => <li key={f.title}><span className="guide-ico" aria-hidden>{f.icon}</span><div><b>{f.title}</b><p>{f.text}</p></div></li>)}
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

      <footer className="land-foot"><a href="/">seouk26</a> · a.journal.loop</footer>
    </main>
  );
}
