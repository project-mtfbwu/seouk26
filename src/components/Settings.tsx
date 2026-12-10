import { useEffect, useState } from 'react';
import { currentPhrase, eraseAccount, lock, syncNow, usage, useStore } from '../lib/store';
import { THEME_LABEL, type ThemePref } from '../lib/theme';
import { bytes } from '../lib/format';
import { Icon } from './Icon';

/** Styled after VS Code's Settings editor. */
export function Settings({ theme, setTheme }: { theme: ThemePref; setTheme: (t: ThemePref) => void }) {
  const pub = useStore((s) => s.keys?.pubkeyHex ?? '');
  const count = useStore((s) => s.notes.length);
  const [u, setU] = useState<{ used: number; count: number; quota: number }>();
  const [show, setShow] = useState(false);
  useEffect(() => { usage().then(setU).catch(() => undefined); }, []);

  return (
    <div className="settings">
      <div className="breadcrumbs"><Icon name="settings-gear" /><span>Settings</span></div>
      <div className="settings-scroll">
        <h2>Appearance</h2>
        <div className="setting">
          <div className="setting-label"><b>Color Theme</b><span className="muted">Design tokens from VS Code's Default Light+ and Dark+.</span></div>
          <select className="input" value={theme} onChange={(e) => setTheme(e.target.value as ThemePref)} aria-label="Color theme">
            {(Object.keys(THEME_LABEL) as ThemePref[]).map((t) => <option key={t} value={t}>{THEME_LABEL[t]}</option>)}
          </select>
        </div>

        <h2>Account</h2>
        <div className="setting">
          <div className="setting-label"><b>Account ID</b><span className="muted">Your Ed25519 public key. It is all the server knows about you.</span></div>
          <code className="mono id">{pub}</code>
        </div>
        <div className="setting">
          <div className="setting-label"><b>Recovery phrase</b><span className="muted">Anyone who sees it can read everything. Show it only in private.</span></div>
          {show ? <code className="mono phrase-reveal">{currentPhrase()}</code>
            : <button className="btn secondary" onClick={() => setShow(true)}><Icon name="eye" /> Reveal</button>}
        </div>
        <div className="setting">
          <div className="setting-label"><b>Storage</b><span className="muted">{count} encrypted items · {u ? `${u.count} recordings, ${bytes(u.used)} of ${bytes(u.quota)}` : '…'}</span></div>
          <button className="btn secondary" onClick={() => void syncNow()}><Icon name="sync" /> Sync now</button>
        </div>

        <h2>Session</h2>
        <div className="setting">
          <div className="setting-label"><b>Lock</b><span className="muted">Forget the phrase on this device. Encrypted data stays cached.</span></div>
          <button className="btn secondary" onClick={lock}><Icon name="lock" /> Lock vault</button>
        </div>
        <div className="setting danger-zone">
          <div className="setting-label"><b>Erase account</b><span className="muted">Deletes every encrypted row from D1 and every recording from R2. This cannot be undone.</span></div>
          <button className="btn danger" onClick={() => { if (prompt('Type ERASE to delete everything on the server') === 'ERASE') void eraseAccount(); }}><Icon name="trash" /> Erase…</button>
        </div>
      </div>
    </div>
  );
}
