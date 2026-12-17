/**
 * The owner's access requests: a notice in the Journal when someone is waiting, and the list
 * in Settings to approve (adds them to the sign-in list) or dismiss.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Check, UserPlus, X } from 'lucide-react';
import { decideRequest, loadRequests, type AccessRequest } from '../lib/account';
import { toast } from '../lib/ui';
import { go } from '../lib/router';

let state: { requests: AccessRequest[]; canApprove: boolean } | null = null;
const ls = new Set<() => void>();
const emit = () => ls.forEach((l) => l());
let loading: Promise<void> | null = null;
function refresh() { loading ??= loadRequests().then((r) => { state = r; emit(); }).finally(() => { loading = null; }); return loading; }
const useRequests = () => useSyncExternalStore((l) => { ls.add(l); return () => ls.delete(l); }, () => state);

/** Journal: "2 people asked to join". Only the owner ever gets a list back. */
export function RequestsNudge() {
  const s = useRequests();
  useEffect(() => { void refresh(); }, []);
  const n = s?.requests.length ?? 0;
  if (!n) return null;
  return (
    <button className="req-nudge" onClick={() => go({ name: 'settings' })}>
      <UserPlus aria-hidden /><span><b>{n} {n === 1 ? 'person wants' : 'people want'} to join</b> · Review</span>
    </button>
  );
}

const ACCESS_POLICIES = 'https://one.dash.cloudflare.com/?to=/:account/access/policies';

export function RequestsGroup() {
  const s = useRequests();
  const [busy, setBusy] = useState('');
  useEffect(() => { void refresh(); }, []);
  if (!s) return null;
  const act = async (r: AccessRequest, a: 'approve' | 'dismiss') => {
    setBusy(r.id);
    try {
      await decideRequest(r.id, a);
      state = { ...s, requests: s.requests.filter((x) => x.id !== r.id) }; emit();
      if (a === 'dismiss') toast('Dismissed');
      else if (s.canApprove) toast(`${r.email} can log in now. Let them know.`);
      else {
        try { await navigator.clipboard.writeText(r.email); } catch { /* clipboard blocked */ }
        toast('E-mail copied. Add it in Cloudflare to finish.');
        window.open(ACCESS_POLICIES, '_blank', 'noopener');
      }
    } catch (e) { toast(e instanceof Error ? e.message : 'Failed'); }
    setBusy('');
  };
  return (
    <div className="ios-group">
      <h3>Access requests</h3>
      <div className="ios-card">
        {s.requests.length === 0 && <p className="req-empty">No one is waiting.</p>}
        {s.requests.map((r) => (
          <div key={r.id} className="req-row">
            <div className="req-who">
              <b>{r.name || r.email}</b>
              {r.name && <span>{r.email}</span>}
              {r.note && <p>{r.note}</p>}
              <small>{new Date(r.created_at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small>
            </div>
            <div className="req-act">
              <button className="btn-primary" disabled={!!busy} onClick={() => void act(r, 'approve')} aria-label={`Approve ${r.email}`}><Check aria-hidden /> Approve</button>
              <button className="btn-ghost" disabled={!!busy} onClick={() => void act(r, 'dismiss')} aria-label={`Dismiss ${r.email}`}><X aria-hidden /></button>
            </div>
          </div>
        ))}
      </div>
      <p>Approving lets that e-mail log in. They start with an empty journal of their own.</p>
    </div>
  );
}
