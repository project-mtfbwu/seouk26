/**
 * Admin (the owner only): who wants in, who is in, and the log. Approve or add someone here;
 * the server checks the owner on every call, so hiding the tab is not the protection.
 */
import { useState } from 'react';
import { ShieldCheck, UserPlus } from 'lucide-react';
import { addMember, useAccount } from '../lib/account';
import { toast } from '../lib/ui';
import { RecoveryGroup } from './Recovery';
import { Header } from './Header';
import { RequestsGroup, refreshRequests } from './Requests';

export function AdminView() {
  const acct = useAccount();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  if (!acct?.owner) return (
    <section className="view settings"><Header title="Admin" /><p className="muted" style={{ padding: 16 }}>Only the owner can see this page.</p></section>
  );
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setBusy(true);
    try { await addMember(email); toast(`${email.trim()} can log in now`); setEmail(''); await refreshRequests(); }
    catch (err) { toast(err instanceof Error ? err.message : 'Failed'); }
    setBusy(false);
  };
  return (
    <section className="view settings admin">
      <Header title="Admin" sub="Only you see this" />
      <div className="settings-body">
        <div className="ios-group">
          <h3>Add a person</h3>
          <form className="ios-card adm-add" onSubmit={(e) => void add(e)}>
            <label htmlFor="adm-email" className="sr-only">E-mail</label>
            <input id="adm-email" type="email" inputMode="email" autoComplete="off" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            <button className="btn-primary" disabled={busy || !email.trim()}><UserPlus aria-hidden /> Add</button>
          </form>
          <p>They log in with this e-mail and get their own empty journal. No journal content or recovery phrases are shown here.</p>
        </div>
        <RequestsGroup />
        <RecoveryGroup admin />
        <p className="adm-foot"><ShieldCheck aria-hidden /> Approving and removing happen here. No Cloudflare needed.</p>
      </div>
    </section>
  );
}
