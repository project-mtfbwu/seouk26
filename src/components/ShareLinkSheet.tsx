/** "Share link" sheet: make a private link to one entry (X-style), copy it, embed it, or turn it off. */
import { useEffect, useState } from 'react';
import { Code2, Copy, Link2, Loader2, Share2, Trash2 } from 'lucide-react';
import { Sheet } from './Tasks';
import { useStore } from '../lib/store';
import { toast } from '../lib/ui';
import { createLink, embedCode, isLive, linkUrl, pruneExpired, revokeLink } from '../lib/shareLink';
import type { Note, ShareLink } from '../lib/types';

const DAY = 86400_000;
const EXPIRY = [
  { label: '1 day', ms: DAY }, { label: '7 days', ms: 7 * DAY }, { label: '30 days', ms: 30 * DAY }, { label: 'Never', ms: null },
] as const;
const when = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

async function copy(text: string, done: string) {
  try { await navigator.clipboard.writeText(text); toast(done); } catch { toast('Could not copy'); }
}

export function ShareLinkSheet({ note, onClose }: { note: Note; onClose: () => void }) {
  const live = useStore((s) => s.notes.find((x) => x.id === note.id)) ?? note;
  const links = (live.shares ?? []).filter((l) => isLive(l));
  const [exp, setExp] = useState<number | null>(7 * DAY);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const firstMedia = live.attachments[0]?.kind ?? null;
  const hasVideo = live.attachments.some((a) => a.kind === 'video' && a.thumb);
  useEffect(() => { pruneExpired(note.id); }, [note.id]);

  async function make() {
    setBusy('Encrypting…');
    try {
      const l = await createLink(live, { expiresIn: exp, preview }, (d, t) => setBusy(t > 1 ? `Uploading ${d} of ${t}…` : 'Uploading…'));
      await copy(linkUrl(l), 'Link created and copied');
    } catch (e) {
      toast(navigator.onLine ? `Couldn't make the link: ${(e as Error).message}` : "You're offline. Try again when you're connected.");
    } finally { setBusy(null); }
  }
  async function share(l: ShareLink) {
    const url = linkUrl(l);
    if (navigator.share) { try { await navigator.share({ url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    await copy(url, 'Link copied');
  }
  async function revoke(l: ShareLink) {
    if (!confirm('Turn off this link? Anyone who has it will see "expired". You can make a new one any time.')) return;
    try { await revokeLink(note.id, l.id); toast('Link turned off'); } catch { toast("Couldn't turn it off. Check your connection."); }
  }

  return (
    <Sheet label="Share link" onClose={onClose} className="sl-sheet">
      <h2 className="tk-sheet-h"><Link2 /> Share link</h2>
      <p className="sl-lede">Anyone with the link can see this {live.kind === 'journal' ? 'entry' : live.kind === 'task' ? 'list' : 'note'}{live.attachments.length ? ' and play its recordings' : ''}. It's encrypted, and the key is inside the link, so the server can't read it.</p>

      {links.length > 0 && (
        <ul className="sl-links" aria-label="Your links">
          {links.map((l) => (
            <li key={l.id}>
              <div className="sl-meta">
                <code>{location.host}/s/{l.id.slice(0, 6)}…</code>
                <span>Made {when(l.createdAt)} · {l.expiresAt ? `expires ${when(l.expiresAt)}` : 'never expires'}{l.preview ? ' · preview on' : ''}</span>
              </div>
              <div className="sl-actions">
                <button className="pill-btn" onClick={() => void copy(linkUrl(l), 'Link copied')}><Copy /> Copy</button>
                <button className="icon-btn" aria-label="Share link" onClick={() => void share(l)}><Share2 /></button>
                <button className="icon-btn" aria-label="Copy embed code" onClick={() => void copy(embedCode(l, firstMedia), 'Embed code copied')}><Code2 /></button>
                <button className="icon-btn danger" aria-label="Turn off link" onClick={() => void revoke(l)}><Trash2 /></button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="sl-new">
        <h3>{links.length ? 'New link' : 'Link settings'}</h3>
        <div className="sl-row">
          <span id="sl-exp">Expires</span>
          <div className="seg" role="group" aria-labelledby="sl-exp">
            {EXPIRY.map((o) => <button key={o.label} className={exp === o.ms ? 'on' : ''} aria-pressed={exp === o.ms} onClick={() => setExp(o.ms)}>{o.label}</button>)}
          </div>
        </div>
        <div className="sl-row">
          <span id="sl-prev">Show preview<small>Chat apps show the first line{hasVideo ? ' and the video thumbnail' : ''} when the link is pasted. That preview is stored unencrypted.</small></span>
          <button role="switch" aria-checked={preview} aria-labelledby="sl-prev" className={`switch ${preview ? 'on' : ''}`} onClick={() => setPreview(!preview)}><i /></button>
        </div>
      </div>
      <div className="tk-sheet-foot">
        <span className="spacer" />
        <button type="button" className="text-btn" onClick={onClose}>Done</button>
        <button className="pill-btn" disabled={!!busy || live.trashed} onClick={() => void make()} data-autofocus>
          {busy ? <><Loader2 className="spin" /> {busy}</> : links.length ? 'Create another link' : 'Create link'}
        </button>
      </div>
    </Sheet>
  );
}
