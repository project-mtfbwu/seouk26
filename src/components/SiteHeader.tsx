/**
 * The public site's header (front page and guide): brand, the guide pages, Log in (Open app when signed in).
 * On a phone the three pages sit on a second row so nothing is squeezed.
 */
import { useEffect, useState } from 'react';

export type Page = 'home' | 'use' | 'who' | 'share' | 'ask' | 'enc';
let signedIn: Promise<boolean> | null = null;
/** Is this visitor signed in? Asked once per page; Cloudflare answers a signed-out visitor with a redirect. */
export function useSignedIn(): boolean | null {
  const [v, setV] = useState<boolean | null>(null);
  useEffect(() => {
    signedIn ??= fetch('/api/account', { headers: { 'x-seouk26': '1' }, cache: 'no-store', credentials: 'same-origin', redirect: 'manual' })
      .then(async (r) => r.ok && (r.headers.get('content-type') ?? '').includes('json') && !!((await r.json()) as { signedIn?: boolean }).signedIn)
      .catch(() => false);
    let live = true; void signedIn.then((x) => { if (live) setV(x); });
    return () => { live = false; };
  }, []);
  return v;
}
const LINKS: { id: Exclude<Page, 'home'>; href: string; label: string; short?: string }[] = [
  { id: 'use', href: '/guide', label: 'How to use', short: 'How to' },
  { id: 'who', href: '/guide#who', label: "Who it's for", short: 'Who' },
  { id: 'share', href: '/guide#share', label: 'Share your day', short: 'Share' },
  { id: 'ask', href: '/guide#ask', label: 'Ask', },
  { id: 'enc', href: '/guide#encryption', label: 'Encryption 101', short: 'Encryption' },
];

export function SiteHeader({ page, onPick }: { page: Page; onPick?: (p: Exclude<Page, 'home'>) => void }) {
  const inside = useSignedIn();
  return (
    <header className="site-top">
      <div className="site-row">
        <a className="land-brand" href="/"><img src="/icons/icon-192.png" alt="" width={32} height={32} /><b>seouk26</b><span>a.journal.loop</span></a>
        {inside ? <a className="land-login-link" href="/">Open app</a> : <a className="land-login-link" href="/login" style={inside === null ? { visibility: 'hidden' } : undefined}>Log in</a>}
      </div>
      <nav className="site-nav" aria-label="Guide">
        {LINKS.map((l) => (
          <a key={l.id} href={l.href} aria-current={page === l.id ? 'page' : undefined} className={page === l.id ? 'on' : ''}
            aria-label={l.short ? l.label : undefined}
            onClick={onPick ? (e) => { e.preventDefault(); onPick(l.id); } : undefined}>{l.short ? <><span className="nav-long">{l.label}</span><span className="nav-short" aria-hidden>{l.short}</span></> : l.label}</a>
        ))}
      </nav>
    </header>
  );
}
