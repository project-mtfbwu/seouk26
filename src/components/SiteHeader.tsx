/**
 * The public site's header (front page and guide): brand, the three guide pages, Log in.
 * On a phone the three pages sit on a second row so nothing is squeezed.
 */
export type Page = 'home' | 'use' | 'who' | 'enc';
const LINKS: { id: Exclude<Page, 'home'>; href: string; label: string; short?: string }[] = [
  { id: 'use', href: '/guide', label: 'How to use' },
  { id: 'who', href: '/guide#who', label: "Who it's for" },
  { id: 'enc', href: '/guide#encryption', label: 'Encryption 101', short: 'Encryption' },
];

export function SiteHeader({ page, onPick }: { page: Page; onPick?: (p: Exclude<Page, 'home'>) => void }) {
  return (
    <header className="site-top">
      <div className="site-row">
        <a className="land-brand" href="/"><img src="/icons/icon-192.png" alt="" width={32} height={32} /><b>seouk26</b><span>a.journal.loop</span></a>
        <a className="land-login-link" href="/login">Log in</a>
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
