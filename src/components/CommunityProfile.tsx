/** My community profile: photo, name, @handle, bio and an optional "about me", field by field. */
import { useEffect, useRef, useState } from 'react';
import { Camera, Check, Loader2, Lock, Trash2, Users } from 'lucide-react';
import { go } from '../lib/router';
import { toast } from '../lib/ui';
import { handleFree, leaveCommunity, loadMe, privateAbout, saveProfile, setPrivateAbout, shrinkImage, uploadMedia, useMe, type About } from '../lib/community';
import { Header } from './Header';
import { PersonAvatar } from './Community';

const AGES = ['', 'Under 18', '18–24', '25–34', '35–44', '45–54', '55–64', '65+'];
const SEXES = ['', 'Female', 'Male', 'Non-binary', 'Prefer not to say'];
type Key = keyof About;
const FIELDS: { key: Key; label: string; hint?: string }[] = [
  { key: 'working', label: 'Working on', hint: 'e.g. 15 min speaking practice a day' },
  { key: 'age', label: 'Age range' },
  { key: 'sex', label: 'Sex' },
  { key: 'pronouns', label: 'Pronouns', hint: 'e.g. she/her' },
  { key: 'city', label: 'City', hint: 'City only, never your address' },
];
const HANDLE = /^[a-z0-9_]{3,20}$/;

export function ProfileEditor() {
  const me = useMe();
  useEffect(() => { void loadMe(); }, []);
  const p = me.profile;
  const [handle, setHandle] = useState('');
  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [about, setAbout] = useState<About>({});
  const [shown, setShown] = useState<Record<Key, boolean>>({ working: true, age: false, sex: false, pronouns: false, city: false });
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [free, setFree] = useState<boolean | null>(null);
  const filled = useRef(false);
  const file = useRef<HTMLInputElement>(null);

  // fill the form once, from the server copy (shared fields) and this device (the "Only me" ones)
  useEffect(() => {
    if (filled.current || !me.loaded) return;
    filled.current = true;
    const priv = privateAbout();
    if (p) {
      setHandle(p.handle); setName(p.name); setBio(p.bio); setPhoto(p.photo);
      setAbout({ ...priv, ...p.about });
      setShown({ working: !!p.about.working || !priv.working, age: !!p.about.age, sex: !!p.about.sex, pronouns: !!p.about.pronouns, city: !!p.about.city });
    } else setAbout(priv);
  }, [me.loaded, p]);

  useEffect(() => {
    if (!HANDLE.test(handle) || handle === p?.handle) { setFree(null); return; }
    const t = setTimeout(() => void handleFree(handle).then((r) => setFree(r.free), () => setFree(null)), 300);
    return () => clearTimeout(t);
  }, [handle, p?.handle]);

  const pickPhoto = async (f: File | undefined) => {
    if (!f) return;
    setBusy('Uploading photo…');
    try { const s = await shrinkImage(f, 512, true); setPhoto(await uploadMedia(s.blob, 'image/jpeg')); }
    catch (e) { toast(e instanceof Error ? e.message : 'Couldn’t use that photo'); }
    setBusy(null);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!HANDLE.test(handle)) { toast('Handle: 3–20 lowercase letters, numbers or _'); return; }
    setBusy('Saving…');
    const pub: About = {}; const priv: About = {};
    for (const f of FIELDS) { const v = about[f.key]?.trim(); if (!v) continue; (shown[f.key] ? pub : priv)[f.key] = v; }
    try {
      await saveProfile({ handle, name: name.trim(), bio: bio.trim(), about: pub, photo });
      setPrivateAbout(priv);
      toast(p ? 'Profile saved' : 'Welcome to the community');
      go(p ? { name: 'community', view: 'person', id: handle } : { name: 'community', view: 'people' }, true);
    } catch (err) { toast(err instanceof Error ? err.message : 'Failed'); }
    setBusy(null);
  };

  const leave = async () => {
    if (prompt('This deletes your profile, posts, comments and boosts from the community. Your journal is not touched.\n\nType LEAVE to confirm') !== 'LEAVE') return;
    setBusy('Leaving…');
    try { await leaveCommunity(); toast('You left the community'); go({ name: 'community' }, true); } catch (e) { toast(e instanceof Error ? e.message : 'Failed'); }
    setBusy(null);
  };

  if (!me.loaded) return <section className="view"><Header title="Profile" onBack={() => history.back()} /><p className="muted cm-pad"><Loader2 className="spin" aria-hidden /> Loading…</p></section>;
  return (
    <section className="view settings community">
      <Header title={p ? 'Edit profile' : 'Your profile'} onBack={() => history.length > 1 ? history.back() : go({ name: 'community' })} />
      <form className="settings-body cm-pform" onSubmit={(e) => void save(e)}>
        <div className="cm-photo">
          <button type="button" className="cm-photo-btn" onClick={() => file.current?.click()} aria-label={photo ? 'Change photo' : 'Add a photo'}>
            <PersonAvatar p={{ handle: handle || 'you', name, photo }} size={96} />
            <span className="cm-photo-cam" aria-hidden><Camera /></span>
          </button>
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { void pickPhoto(e.target.files?.[0]); e.target.value = ''; }} />
          {photo && <button type="button" className="btn-link" onClick={() => setPhoto(null)}>Remove photo</button>}
        </div>

        <div className="ios-group">
          <h3>Who you are</h3>
          <div className="ios-card cm-fields">
            <label className="field"><span>Name</span><input value={name} maxLength={60} autoComplete="name" onChange={(e) => setName(e.target.value)} placeholder="How people know you" /></label>
            <label className="field">
              <span>Handle</span>
              <div className="cm-handle-in"><b aria-hidden>@</b><input aria-label="Handle" value={handle} maxLength={20} required autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-describedby="cm-handle-hint"
                onChange={(e) => setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))} placeholder="yourname" /></div>
              <small id="cm-handle-hint" className={free === false ? 'danger' : 'muted'} aria-live="polite">
                {free === false ? 'Taken. Try another.' : free ? <><Check aria-hidden /> Free</> : 'People find and add you by this. 3–20 letters, numbers or _.'}
              </small>
            </label>
            <label className="field"><span>Bio</span><textarea value={bio} maxLength={300} rows={3} onChange={(e) => setBio(e.target.value)} placeholder="A line or two about you" /></label>
          </div>
        </div>

        <div className="ios-group">
          <h3>About you (optional)</h3>
          <div className="ios-card cm-fields">
            {FIELDS.map((f) => (
              <div key={f.key} className="cm-about-row">
                <label className="field">
                  <span>{f.label}</span>
                  {f.key === 'age' ? <select aria-label={f.label} value={about.age ?? ''} onChange={(e) => setAbout({ ...about, age: e.target.value })}>{AGES.map((a) => <option key={a} value={a}>{a || 'Not set'}</option>)}</select>
                    : f.key === 'sex' ? <select aria-label={f.label} value={about.sex ?? ''} onChange={(e) => setAbout({ ...about, sex: e.target.value })}>{SEXES.map((a) => <option key={a} value={a}>{a || 'Not set'}</option>)}</select>
                    : <input aria-label={f.label} value={about[f.key] ?? ''} maxLength={80} placeholder={f.hint} onChange={(e) => setAbout({ ...about, [f.key]: e.target.value })} />}
                </label>
                <div className="seg cm-vis" role="radiogroup" aria-label={`Who sees ${f.label}`}>
                  <button type="button" role="radio" aria-checked={shown[f.key]} className={shown[f.key] ? 'on' : ''} onClick={() => setShown({ ...shown, [f.key]: true })}><Users aria-hidden /> Community</button>
                  <button type="button" role="radio" aria-checked={!shown[f.key]} className={!shown[f.key] ? 'on' : ''} onClick={() => setShown({ ...shown, [f.key]: false })}><Lock aria-hidden /> Only me</button>
                </div>
              </div>
            ))}
          </div>
          <p>“Only me” stays on this device. Everything set to Community is visible to every member, and the moderator.</p>
        </div>

        <button className="btn-primary cm-save" disabled={!!busy || !HANDLE.test(handle) || free === false}>{busy ?? (p ? 'Save' : 'Join the community')}</button>
        {p && <button type="button" className="btn-link danger cm-leave" onClick={() => void leave()}><Trash2 aria-hidden /> Leave the community</button>}
      </form>
    </section>
  );
}
