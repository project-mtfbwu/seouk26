/**
 * The owner's access requests: a notice in the Journal when someone is waiting, and the lists
 * on the Admin page to approve, dismiss, remove, with a log.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Check, RotateCcw, UserMinus, UserPlus, X } from 'lucide-react';
import { decideRequest, loadRequests, memberAction, type AccessRequest, type Member, type RequestsState } from '../lib/account';
import { toast } from '../lib/ui';
import { go } from '../lib/router';

let state: RequestsState | null = null;
const ls = new Set<() => void>();
const emit = () => ls.forEach((l) => l());
let loading: Promise<void> | null = null;
export function refreshRequests() { return refresh(); }
function refresh() { loading ??= loadRequests().then((r) => { state = r; emit(); }).finally(() => { loading = null; }); return loading; }
const useRequests = () => useSyncExternalStore((l) => { ls.add(l); return () => ls.delete(l); }, () => state);

/** Journal: "2 people asked to join". Only the owner ever gets a list back. */
export function RequestsNudge() {
  const s = useRequests();
  useEffect(() => { void refresh(); }, []);
  const n = s?.requests.length ?? 0;
  if (!n) return null;
  return (
    <button className="req-nudge" onClick={() => go({ name: 'admin' })}>
      <UserPlus aria-hidden /><span><b>{n} {n === 1 ? 'person wants' : 'people want'} to join</b> · Review</span>
    </button>
  );
}

const when = (t: number) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const ACTION: Record<string, string> = { requested: 'asked to join', 'auto-approved': 'joined automatically', approved: 'approved', dismissed: 'dismissed', removed: 'removed' };
const VIA: Record<string, string> = { auto: 'joined automatically', owner: 'approved by you', seed: 'added at the start' };

export function RequestsGroup() {
  const s = useRequests();
  const [busy, setBusy] = useState('');
  const [filter, setFilter] = useState('');
  useEffect(() => { void refresh(); }, []);
  if (!s) return <div className="ios-group"><h3>Access overview</h3><p>Could not load access information. <button className="btn-ghost" onClick={()=>void refresh()}>Retry</button></p></div>;
  const act = async (r: AccessRequest, a: 'approve' | 'dismiss') => {
    setBusy(r.id);
    try {
      await decideRequest(r.id, a);
      state = { ...s, requests: s.requests.filter((x) => x.id !== r.id) }; emit();
      if (a === 'dismiss') toast('Dismissed');
      else if (s.canApprove) toast(`${r.email} can log in now. Approval email queued.`);
      else { // the Cloudflare sign-in list is still closed: they also need to be added there
        try { await navigator.clipboard.writeText(r.email); } catch { /* clipboard blocked */ }
        toast('Approved. E-mail copied: add it in Cloudflare so they get a login code.');
        window.open('https://one.dash.cloudflare.com/?to=/:account/access/policies', '_blank', 'noopener');
      }
      void refresh();
    } catch (e) { toast(e instanceof Error ? e.message : 'Failed'); }
    setBusy('');
  };
  const member = async (m: Member, a: 'remove' | 'restore') => {
    if (a === 'remove' && !confirm(`Remove ${m.email}? They won't be able to open seouk26. Their journal stays, locked.`)) return;
    setBusy(m.email);
    try { await memberAction(m.email, a); toast(a === 'remove' ? 'Removed' : 'Let back in'); await refresh(); }
    catch (e) { toast(e instanceof Error ? e.message : 'Failed'); }
    setBusy('');
  };
  const left = Math.max(0, s.auto.limit - s.auto.used);
  return (<>
    {s.totals && <div className="ios-group"><h3>Access overview</h3><div className="ios-card">
      <div className="req-row"><div className="req-who"><b>{s.totals.requested} requests · {s.totals.pending} waiting</b><small>{s.totals.approved} approved · {s.totals.signedIn} with active app sessions · {s.totals.removed} removed</small><small>{left} automatic places remaining</small></div><button className="btn-ghost" onClick={()=>void refresh()}>Refresh</button></div>
    </div><p>Active app sessions are not a count of people who have written in their journals.</p></div>}
    <div className="ios-group"><h3>Request history</h3><div className="ios-card">
    <div className="req-row"><input type="search" aria-label="Search request history" placeholder="Search email or status" value={filter} onChange={e=>setFilter(e.target.value)}/></div>
    {(s.history??[]).filter(r=>(r.email+' '+r.status+' '+r.name).toLowerCase().includes(filter.toLowerCase())).map(r=><div className="req-row" key={r.id}><div className="req-who"><b>{r.email}</b><small>{r.status} · {when(r.created_at)}{r.decided_at?' · decided '+when(r.decided_at):''}</small></div></div>)}
    </div><p>Latest 200 requests, including completed requests.</p></div>
    <div className="ios-group"><h3>Notification history</h3><div className="ios-card">
      {!(s.mail??[]).length && <p className="req-empty">No tracked notifications yet.</p>}
      {(s.mail??[]).map(m=><div className="req-row" key={m.id}><div className="req-who"><b>{m.kind} · {m.status}</b><span>{m.email}</span><small>To: {m.recipient??'Not sent yet'} · {m.attempts} attempts · {when(m.updated_at)}</small>{m.error_code&&<small>{m.error_code}{m.status==='retry'?' · retry '+when(m.next_at):''}</small>}</div></div>)}
    </div><p>Latest 100 access and OTP notifications. Accepted means the mail provider accepted it, not inbox delivery. Access notifications retry up to five attempts. OTP codes are never retained for retry; users request a new code.</p></div>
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
              <small>{when(r.created_at)}</small>
            </div>
            <div className="req-act">
              <button className="btn-primary" disabled={!!busy} onClick={() => void act(r, 'approve')} aria-label={`Approve ${r.email}`}><Check aria-hidden /> Approve</button>
              <button className="btn-ghost" disabled={!!busy} onClick={() => void act(r, 'dismiss')} aria-label={`Dismiss ${r.email}`}><X aria-hidden /></button>
            </div>
          </div>
        ))}
      </div>
      <p>{left > 0 ? `The next ${left} ${left === 1 ? 'person who logs in joins' : 'people who log in join'} automatically (${s.auto.used} of ${s.auto.limit} used). You get an e-mail each time.` : `All ${s.auto.limit} automatic places are used. New people wait here for you, and you get an e-mail.`} Everyone starts with an empty journal of their own.</p>

    </div>
    <div className="ios-group">
      <h3>People ({s.members.filter((m) => m.status === 'approved').length})</h3>
      <div className="ios-card">
        {s.members.length === 0 && <p className="req-empty">No one yet besides you.</p>}
        {s.members.map((m) => (
          <div key={m.email} className="req-row req-member">
            <div className="req-who">
              <b>{m.email}</b>
              <small>{m.status === 'removed' ? `removed ${when(m.at)}` : `${VIA[m.via] ?? m.via} · ${when(m.at)}`}</small>
            </div>
            {m.status === 'approved'
              ? <button className="btn-ghost req-icon" disabled={!!busy} onClick={() => void member(m, 'remove')} aria-label={`Remove ${m.email}`}><UserMinus aria-hidden /></button>
              : <button className="btn-ghost req-icon" disabled={!!busy} onClick={() => void member(m, 'restore')} aria-label={`Let ${m.email} back in`}><RotateCcw aria-hidden /></button>}
          </div>
        ))}
      </div>

    </div>
    <div className="ios-group">
      <h3>Access log</h3>
      <div className="ios-card">
        {s.log.length === 0 && <p className="req-empty">Nothing yet.</p>}
        <ul className="req-log">
          {s.log.map((l, i) => (
            <li key={i}><span>{l.email} <b>{ACTION[l.action] ?? l.action}</b>{l.by_email ? ` by ${l.by_email}` : ''}</span><small>{when(l.at)}</small></li>
          ))}
        </ul>
      </div>
    </div>
  </>);
}
