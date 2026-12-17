/** Signed in, but not let in yet: the owner has been told. */
import { Clock, LogOut, RefreshCw } from 'lucide-react';
import { logOut } from '../lib/account';

export function Waiting({ email }: { email?: string }) {
  return (
    <main className="welcome"><div className="welcome-card">
      <span className="land-sent-ico" aria-hidden><Clock /></span>
      <h1>You're on the list</h1>
      <p className="welcome-lede">You're logged in{email ? <> as <b>{email}</b></> : null}. The owner has been told and will let you in soon.</p>
      <button className="btn-primary" onClick={() => location.reload()}><RefreshCw aria-hidden /> Check again</button>
      <button className="btn-ghost" onClick={() => logOut()}><LogOut aria-hidden /> Log out</button>
    </div></main>
  );
}
