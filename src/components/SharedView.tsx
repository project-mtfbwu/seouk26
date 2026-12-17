/**
 * The page a share link opens (/s/:id#key): one entry, decrypted in the visitor's browser,
 * shown as a single post (X / Threads style). No sign-in, no journal, nothing else loads.
 * ?embed=1 is the compact version for the embed code.
 */
import { useEffect, useRef, useState } from 'react';
import { numbers, parse } from '../lib/blocks';
import { Check, Loader2, Lock, Pause, Play } from 'lucide-react';
import { openLink, openMedia, type Opened, type SharedPayload } from '../lib/shareLink';
import { fmtTime } from '../lib/recorder';

type Media = SharedPayload['media'][number];
const id = location.pathname.split('/')[2] ?? '';
const key = location.hash.slice(1);
const embed = new URLSearchParams(location.search).get('embed') === '1';

const stamp = (t: number) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const MSG: Record<string, [string, string]> = {
  nokey: ['This link is incomplete', 'The end of the link (after #) is its key. Ask for the full link and open it again.'],
  key: ["This link can't be opened", 'Part of the link is missing or changed. Ask for the full link again.'],
  gone: ['This link has expired', 'It was set to expire, or the person who shared it turned it off.'],
  network: ["Couldn't load this", 'Check your connection and try again.'],
};

export function SharedView() {
  const [data, setData] = useState<Opened | null>(null);
  const [err, setErr] = useState<string | null>(key ? null : 'nokey');
  useEffect(() => {
    document.documentElement.classList.toggle('embed', embed);
    if (!key) return;
    openLink(id, key).then(setData, (e: Error) => setErr(MSG[e.message] ? e.message : 'network'));
  }, []);
  // the key is in the address bar: keep it out of this page's history entry text where we can
  useEffect(() => { document.title = data?.payload.title ? `${data.payload.title} — seouk26` : 'seouk26 — a.journal.loop'; }, [data]);

  return (
    <main className={`sv ${embed ? 'sv-embed' : ''}`}>
      {err ? (
        <article className="sv-card sv-empty" role="alert">
          <h1>{MSG[err][0]}</h1>
          <p>{MSG[err][1]}</p>
        </article>
      ) : !data ? (
        <div className="sv-card sv-loading" aria-busy="true"><Loader2 className="spin" aria-label="Opening" /></div>
      ) : <Post d={data} />}
      {!err && <Foot d={data} />}
    </main>
  );
}

function Post({ d }: { d: Opened }) {
  const p = d.payload;
  const paras = p.body.split(/\n{2,}/).map((s) => s.trim()).filter(Boolean);
  return (
    <article className="sv-card">
      <header className="sv-head">
        <img src="/icons/icon-192.png" alt="" width={40} height={40} />
        <div><b>seouk26</b><span>{stamp(p.createdAt)}</span></div>
        {p.mood && <span className="sv-mood" role="img" aria-label="Mood">{p.mood}</span>}
      </header>
      {p.title && <h1 className="sv-title">{p.title}</h1>}
      {p.kind === 'note' ? <NoteLines body={p.body} /> : paras.map((t, i) => <p key={i} className="sv-body">{t}</p>)}
      {p.tasks.length > 0 && (
        <ul className="sv-tasks">
          {p.tasks.map((t, i) => <li key={i} className={t.done ? 'done' : ''}><span className="sv-box" aria-hidden>{t.done && <Check />}</span><span>{t.text}</span><span className="sr-only">{t.done ? ' (done)' : ''}</span></li>)}
        </ul>
      )}
      {p.media.map((m, i) => m.kind === 'video' ? <SharedVideo key={i} m={m} n={i} /> : <SharedVoice key={i} m={m} n={i} />)}
    </article>
  );
}

function Foot({ d }: { d: Opened | null }) {
  return (
    <footer className="sv-foot">
      <p><Lock aria-hidden /> Shared privately from <b>seouk26</b> — a.journal.loop</p>
      <p>Only people with this link can open it. It's decrypted on this device.{d?.expiresAt ? ` The link expires ${new Date(d.expiresAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}.` : ''}</p>
    </footer>
  );
}

function useMedia(m: Media, n: number) {
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
  async function load() {
    if (url) return url;
    setState('loading');
    try { const u = await openMedia(id, key, n, m.mime); setUrl(u); setState('idle'); return u; } catch { setState('error'); return null; }
  }
  return { url, state, load };
}

function Transcript({ text }: { text?: string }) {
  if (!text) return null;
  return <details className="sv-tr"><summary>Transcript</summary><p>{text}</p></details>;
}

function SharedVideo({ m, n }: { m: Media; n: number }) {
  const { url, state, load } = useMedia(m, n);
  const v = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (url) void v.current?.play().catch(() => undefined); }, [url]);
  return (
    <figure className="sv-media">
      {url ? (
        <video ref={v} src={url} controls playsInline poster={m.thumb} />
      ) : (
        <button className="sv-poster" onClick={() => void load()} aria-label={`Play video, ${fmtTime(m.duration)}`} disabled={state === 'loading'}>
          {m.thumb ? <img src={m.thumb} alt="" /> : <span className="sv-poster-blank" />}
          <span className="sv-play">{state === 'loading' ? <Loader2 className="spin" /> : <Play fill="currentColor" />}</span>
          <span className="sv-dur">{fmtTime(m.duration)}</span>
        </button>
      )}
      {state === 'error' && <p className="sv-err" role="alert">Couldn't load the video. Try again.</p>}
      <Transcript text={m.transcript} />
    </figure>
  );
}

function SharedVoice({ m, n }: { m: Media; n: number }) {
  const { state, load } = useMedia(m, n);
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  useEffect(() => () => audio.current?.pause(), []);
  async function toggle() {
    if (!audio.current) {
      const u = await load();
      if (!u) return;
      const a = new Audio(u);
      a.ontimeupdate = () => setPos(a.currentTime);
      a.onplay = () => setPlaying(true);
      a.onpause = () => setPlaying(false);
      a.onended = () => { setPlaying(false); setPos(0); };
      audio.current = a;
    }
    const a = audio.current;
    if (a.paused) void a.play(); else a.pause();
  }
  const bars = (m.peaks?.length ? m.peaks : Array.from({ length: 40 }, () => 0.3)).slice(0, 60);
  const frac = m.duration ? pos / m.duration : 0;
  return (
    <figure className="sv-media">
      <div className="sv-voice">
        <button className="sv-vbtn" onClick={() => void toggle()} aria-label={playing ? 'Pause voice note' : 'Play voice note'} disabled={state === 'loading'}>
          {state === 'loading' ? <Loader2 className="spin" /> : playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        </button>
        <div className="sv-wave" aria-hidden>
          {bars.map((b, i) => <i key={i} className={i / bars.length < frac ? 'on' : ''} style={{ height: `${Math.max(12, b * 100)}%` }} />)}
        </div>
        <span className="sv-time">{fmtTime(playing || pos ? pos : m.duration)}</span>
      </div>
      {state === 'error' && <p className="sv-err" role="alert">Couldn't load the voice note. Try again.</p>}
      <Transcript text={m.transcript} />
    </figure>
  );
}

/** A shared note's lines: headings, bullets, numbers and checklists, read-only. */
function NoteLines({ body }: { body: string }) {
  const lines = parse(body.trim()), nums = numbers(lines);
  return (
    <div className="sv-note">
      {lines.map((l, i) => l.kind === 'h' ? <h2 key={l.id} className="sv-h">{l.text}</h2>
        : l.kind === 'p' ? (l.text.trim() ? <p key={l.id} className="sv-body">{l.text}</p> : <div key={l.id} className="sv-gap" />)
        : <div key={l.id} className={`sv-li sv-${l.kind}${l.done ? ' done' : ''}`}>
            {l.kind === 'check' ? <span className="sv-box" aria-hidden>{l.done && <Check />}</span> : <span className="sv-mark" aria-hidden>{l.kind === 'ol' ? `${nums[i]}.` : '•'}</span>}
            <span>{l.text}</span>{l.kind === 'check' && <span className="sr-only">{l.done ? ' (done)' : ' (not done)'}</span>}
          </div>)}
    </div>
  );
}
