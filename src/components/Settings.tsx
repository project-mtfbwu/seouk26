import { logOut, useAccount } from '../lib/account';

import { useEffect, useState } from 'react';
import { ShieldCheck, BookOpen, ScanLine, Video, AudioLines, Captions, ChevronRight, Cloud, Download, Eye, KeyRound, Languages, LogIn, LogOut, Moon, UserRound, RefreshCw, Share, Sparkles, Trash2, Type, Users } from 'lucide-react';
import { SPOKEN_LABEL, setAi, useAi, type Spoken } from '../lib/ai';
import { currentPhrase, eraseAccount, switchVault, syncNow, usage, useStore } from '../lib/store';
import { isValidPhrase } from '../crypto/keys';
import { markPhraseSaved, usePhraseSaved } from '../lib/backup';
import { toast } from '../lib/ui';
import { loadMe, useMe } from '../lib/community';
import { PersonAvatar } from './Community';

async function openVault(saved: boolean) {
  const p = prompt('Recovery phrase (12 or 24 words)')?.trim().toLowerCase().split(/\s+/).join(' ');
  if (!p) return;
  if (!isValidPhrase(p)) return alert('That phrase is not valid. Check the spelling and the order of the words.');
  if (p === currentPhrase()) return alert('That journal is already open.');
  if (!confirm(saved ? 'Open that journal on this device? This one stays on the server; open it again later with its phrase.'
    : "Open that journal? You haven't saved THIS journal's recovery phrase yet. Without it you can't come back to this journal. Continue anyway?")) return;
  await switchVault(p);
  location.hash = '#/journal';
}
import { THEME_LABEL, type ThemePref } from '../lib/theme';
import { bytes } from '../lib/format';
import { install, isIOS, isStandalone, useCanInstall } from '../lib/ui';
import { Header } from './Header';
import { setPrefs, usePrefs } from '../lib/overviewStore';
import { back, go } from '../lib/router';

/** iOS Settings: grouped inset lists with leading icon tiles. */
export function Settings({ theme, setTheme }: { theme: ThemePref; setTheme: (t: ThemePref) => void }) {
  const pub = useStore((s) => s.keys?.pubkeyHex ?? '');
  const acct = useAccount();
  const [font, setFontState] = useState<'mono' | 'system'>(() => (localStorage.getItem('sk:font') === 'system' ? 'system' : 'mono'));
  const setFont = (f: 'mono' | 'system') => { setFontState(f); localStorage.setItem('sk:font', f); document.documentElement.classList.toggle('font-system', f === 'system'); };
  const count = useStore((s) => s.notes.length);
  const sync = useStore((s) => s.sync);
  const last = useStore((s) => s.lastSyncedAt);
  const canInstall = useCanInstall();
  const [u, setU] = useState<{ used: number; count: number; quota: number }>();
  const [reveal, setReveal] = useState(false);
  const saved = usePhraseSaved(pub);
  useEffect(() => { usage().then(setU).catch(() => undefined); }, []);

  return (
    <section className="view">
      <Header title="Settings" onBack={() => back({ name: 'journal' })} />
      <div className="ios">
        <ProfileGroup />
        <Group title="Account" foot="Your journal stays in your account. Log in again with your e-mail code.">
          <Row icon={<UserRound />} tone="blue" label={acct?.signedIn ? 'Signed in' : 'Account'} detail={acct?.email ?? (acct === null ? 'Offline: can’t check right now' : undefined)} />
          <Row icon={<LogOut />} tone="red" label="Log out" onClick={() => { if (confirm('Log out of seouk26 on this device?')) logOut(); }} chevron />
        </Group>
        <Group title="App">
          {!isStandalone() && (canInstall
            ? <Row icon={<Download />} tone="blue" label="Install seouk26" detail="Works offline, opens like an app" onClick={() => void install()} chevron />
            : <Row icon={<Share />} tone="blue" label="Add to Home Screen" detail={isIOS() ? 'In Safari: Share → Add to Home Screen' : 'Use your browser menu → Install app'} />)}
          <Row icon={<BookOpen />} tone="gray" label="How to use seouk26" onClick={() => { location.href = '/guide'; }} chevron />
        </Group>
        <Group title="Appearance" foot="Colours come from VS Code's Default Light+ and Dark+ themes. Mono uses JetBrains Mono (SIL Open Font License).">
          <Row icon={<Moon />} tone="purple" label="Theme">
            <div className="seg">
              {(Object.keys(THEME_LABEL) as ThemePref[]).map((t) => <button key={t} className={theme === t ? 'on' : ''} onClick={() => setTheme(t)} aria-pressed={theme === t}>{THEME_LABEL[t]}</button>)}
            </div>
          </Row>
          <Row icon={<Type />} tone="gray" label="Font">
            <div className="seg">
              {(['mono', 'system'] as const).map((f) => <button key={f} className={font === f ? 'on' : ''} onClick={() => setFont(f)} aria-pressed={font === f}>{f === 'mono' ? 'Mono' : 'System'}</button>)}
            </div>
          </Row>
        </Group>
        <RecordingGroup />
        <AiGroup />
        <Group title="Sync" foot="Everything is encrypted before it leaves your phone.">
          <Row icon={<Cloud />} tone="green" label="Status" detail={sync === 'syncing' ? 'Syncing…' : sync === 'offline' ? 'Offline · changes saved on device' : sync === 'error' ? 'Sync failed' : last ? `Up to date · ${new Date(last).toLocaleTimeString()}` : 'Up to date'} />
          <Row icon={<RefreshCw />} tone="blue" label="Sync now" onClick={() => void syncNow()} chevron />
          <Row icon={<Cloud />} tone="gray" label="Storage" detail={`${count} items${u ? ` · ${u.count} recordings · ${bytes(u.used)} of ${bytes(u.quota)}` : ''}`} />
        </Group>
        {acct?.owner && (
          <Group title="Admin" foot="Only you see this.">
            <Row icon={<ShieldCheck />} tone="blue" label="People and access requests" onClick={() => go({ name: 'admin' })} chevron />
          </Group>
        )}
        <Group title="Recovery phrase" foot="Your spare key. Write it down and keep it safe.">
          <Row icon={<KeyRound />} tone="orange" label="Journal ID" detail={`${pub.slice(0, 10)}…${pub.slice(-6)}`} />
          {reveal
            ? <>
                <div className="ios-phrase">{currentPhrase().split(' ').map((w, i) => <span key={i}><i>{i + 1}</i>{w}</span>)}</div>
                <div className="phrase-actions">
                  <button className="btn-ghost" onClick={() => void navigator.clipboard?.writeText(currentPhrase()).then(() => toast('Phrase copied. Paste it somewhere safe, then clear your clipboard.'), () => toast('Could not copy'))}>Copy</button>
                  <button className="btn-primary" onClick={() => { markPhraseSaved(pub); setReveal(false); toast('Thanks. Keep it somewhere safe.'); }}>{saved ? 'Hide' : "I've saved it"}</button>
                </div>
              </>
            : <Row icon={<Eye />} tone="orange" label="Show recovery phrase" detail={saved ? 'Saved' : 'Not saved yet'} onClick={() => confirm('Make sure nobody can see your screen.') && setReveal(true)} chevron />}
          <Row icon={<LogIn />} tone="gray" label="Open another journal" detail="With the recovery phrase from another device" onClick={() => void openVault(saved)} chevron />
        </Group>
        <Group>
          <Row icon={<Trash2 />} tone="red" label={<span className="danger">Erase account</span>} detail="Deletes every encrypted row and recording from Cloudflare"
            onClick={() => { if (prompt('Type ERASE to delete everything on the server') === 'ERASE') void eraseAccount(); }} chevron />
        </Group>
        <p className="ios-foot">seouk26 — a.journal.loop · end-to-end encrypted · XChaCha20-Poly1305</p>
      </div>
    </section>
  );
}

const CONSENT = 'Turn on AI?\n\nWhen AI is on, this device sends the audio of your recordings and the text of your entries to Cloudflare Workers AI (through this app\'s own server) to transcribe, translate, read the mood and answer your questions.\n\nNothing is stored there: Cloudflare says Workers AI keeps no content and does not train on it. The results are encrypted on this device and synced like everything else.';

function AiGroup() {
  const ai = useAi();
  return (
    <Group title="AI" foot={ai.enabled
      ? 'Speech: Whisper. Translation, mood and answers: Llama 3.3. Search by meaning: BGE-M3, index kept on this device only. All run on Cloudflare Workers AI and keep nothing.'
      : 'Off. Nothing leaves this device unencrypted. Turn on for transcripts, translation to English, mood, search by meaning and the Ask tab.'}>
      <Row icon={<Sparkles />} tone="purple" label="AI features" detail={ai.enabled ? 'On · audio and text go to Cloudflare Workers AI' : 'Off'}>
        <Switch on={ai.enabled} label="AI features" onChange={(v) => { if (!v || confirm(CONSENT)) setAi({ enabled: v }); }} />
      </Row>
      {ai.enabled && <>
        <Row icon={<AudioLines />} tone="green" label="Auto-transcribe" detail={ai.auto ? 'Every voice note and video, in the background' : 'Only when you tap Transcribe'}>
          <Switch on={ai.auto} label="Auto-transcribe" onChange={(v) => setAi({ auto: v })} />
        </Row>
        <Row icon={<Captions />} tone="blue" label="Show transcripts" detail="Also on each page's header">
          <Switch on={ai.show} label="Show transcripts" onChange={(v) => setAi({ show: v })} />
        </Row>
        <div className="ios-row col">
          <span className="ios-ico orange"><Languages /></span>
          <span className="ios-text"><span>I usually speak</span><small>Helps spelling; Hinglish, Tanglish and Benglish stay in English letters</small></span>
          <div className="seg wrap" role="radiogroup" aria-label="Spoken language">
            {(Object.keys(SPOKEN_LABEL) as Spoken[]).map((k) => <button key={k} role="radio" aria-checked={ai.spoken === k} className={ai.spoken === k ? 'on' : ''} onClick={() => setAi({ spoken: k })}>{SPOKEN_LABEL[k]}</button>)}
          </div>
        </div>
      </>}
    </Group>
  );
}

/** iOS switch. */
/** Recording: how a new video reaches the journal (synced, so phone and laptop behave the same). */
function RecordingGroup() {
  const prefs = usePrefs();
  const review = !!prefs.reviewVideo;
  return (
    <Group title="Recording" foot="The overlay is drawn on screen only; the saved video stays clean. Voice notes always send when you let go, like WhatsApp.">
      <Row icon={<Video />} tone="red" label="Save videos right away" detail={review ? 'Off: you see Retake / Save first' : 'On: a video goes to the journal when you stop'}>
        <Switch on={!review} label="Save videos right away" onChange={(v) => setPrefs({ reviewVideo: !v })} />
      </Row>
      <Row icon={<ScanLine />} tone="blue" label="Video log overlay" detail={prefs.hideHud ? 'Off: plain video' : 'On: log number, date, time and length over your videos'}>
        <Switch on={!prefs.hideHud} label="Video log overlay" onChange={(v) => setPrefs({ hideHud: !v })} />
      </Row>
    </Group>
  );
}

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button role="switch" aria-checked={on} aria-label={label} className={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)}><i /></button>;
}

export function Group({ title, foot, children }: { title?: string; foot?: string; children: React.ReactNode }) {
  return <div className="ios-group">{title && <h3>{title}</h3>}<div className="ios-card">{children}</div>{foot && <p>{foot}</p>}</div>;
}
export function Row({ icon, tone, label, detail, onClick, chevron, children }: {
  icon: React.ReactNode; tone: string; label: React.ReactNode; detail?: string; onClick?: () => void; chevron?: boolean; children?: React.ReactNode;
}) {
  const inner = <>
    <span className={`ios-ico ${tone}`}>{icon}</span>
    <span className="ios-text"><span>{label}</span>{detail && <small>{detail}</small>}</span>
    {children}
    {chevron && <ChevronRight className="ios-chev" />}
  </>;
  return onClick ? <button className="ios-row" onClick={onClick}>{inner}</button> : <div className="ios-row">{inner}</div>;
}

/** The community profile, right at the top: photo, name and @handle, or a prompt to make one. */
function ProfileGroup() {
  const me = useMe();
  useEffect(() => { void loadMe(); }, []);
  const p = me.profile;
  return (
    <Group title="Profile" foot={p ? 'What the community sees. Your journal stays private.' : 'Make a profile to follow people, boost check-ins and join group routines.'}>
      <button className="ios-row cm-prow" onClick={() => go({ name: 'community', view: 'profile' })}>
        {p ? <PersonAvatar p={p} size={44} /> : <span className="ios-ico blue"><Users /></span>}
        <span className="ios-text"><span>{p ? (p.name || `@${p.handle}`) : 'Set up your profile'}</span>{p && <small>@{p.handle}{p.bio ? ` · ${p.bio}` : ''}</small>}</span>
        <ChevronRight className="ios-chev" />
      </button>
    </Group>
  );
}
