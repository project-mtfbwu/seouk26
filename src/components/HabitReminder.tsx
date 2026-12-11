import { useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { enablePush, refreshPushStatus, testPush, usePushStatus, type PushStatus } from '../lib/push';
import type { Habit } from '../lib/habits';
import { toast } from '../lib/ui';

const BEFORE = [0, 5, 10, 15, 30, 60];

/** Per-habit reminder: on/off and how early. Below it, this device's notification status. */
export function ReminderField({ h, onChange }: { h: Habit; onChange: (r: Habit['remind']) => void }) {
  const r = h.remind ?? { on: false, before: 0 };
  return (
    <fieldset className="hb-field"><legend>Reminder</legend>
      {!h.time
        ? <p className="muted small">Pick a time above to get a reminder.</p>
        : <>
          <label className="switch-row"><input type="checkbox" checked={r.on} onChange={(e) => onChange({ ...r, on: e.target.checked })} /> Remind me</label>
          {r.on && (
            <label className="field"><span>When</span>
              <select value={r.before} onChange={(e) => onChange({ ...r, before: Number(e.target.value) })}>
                {BEFORE.map((b) => <option key={b} value={b}>{b === 0 ? 'At the time' : `${b} min before`}</option>)}
              </select>
            </label>
          )}
          {r.on && <PushDevice />}
        </>}
    </fieldset>
  );
}

const STATUS_TEXT: Record<PushStatus, string> = {
  on: 'Notifications are on for this device.',
  off: 'Notifications are off on this device.',
  denied: 'Notifications are blocked for this site. Allow them in your browser or phone settings.',
  install: 'On iPhone, add seouk26 to your Home Screen first (Share → Add to Home Screen), then open it from there.',
  unsupported: 'This browser cannot show reminders.',
};

export function PushDevice() {
  const status = usePushStatus();
  const [busy, setBusy] = useState(false);
  useEffect(() => { void refreshPushStatus().catch(() => undefined); }, []);
  return (
    <div className={`push-device ${status}`}>
      <p className="small">{status === 'on' ? <Bell /> : <BellOff />} {STATUS_TEXT[status]}</p>
      {status === 'off' && (
        <button className="pill-btn" disabled={busy} onClick={async () => {
          setBusy(true);
          try { const s = await enablePush(); toast(s === 'on' ? 'Reminders on for this device' : STATUS_TEXT[s]); }
          catch (e) { toast(`Couldn't turn on reminders: ${(e as Error).message}`); }
          finally { setBusy(false); }
        }}><Bell /> Turn on notifications</button>
      )}
      {status === 'on' && (
        <button className="link-btn" disabled={busy} onClick={async () => {
          setBusy(true);
          try { const r = await testPush(); toast(r.sent ? 'Test sent' : 'No device is subscribed'); }
          catch (e) { toast(`Test failed: ${(e as Error).message}`); }
          finally { setBusy(false); }
        }}>Send a test</button>
      )}
      <p className="muted small">The server learns only reminder times, never what the reminder says.</p>
    </div>
  );
}
