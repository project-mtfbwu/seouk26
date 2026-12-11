import { ArrowLeft } from 'lucide-react';
import { Avatar } from './Avatar';

/** X's sticky translucent header, with optional back arrow and underline tabs. */
export function Header<T extends string>({ title, sub, onBack, tabs, tab, onTab, right }: {
  title: string; sub?: string; onBack?: () => void;
  tabs?: { id: T; label: string }[]; tab?: T; onTab?: (t: T) => void; right?: React.ReactNode;
}) {
  return (
    <div className="hdr">
      <div className="hdr-row">
        {onBack ? <button className="hdr-back" onClick={onBack} aria-label="Back"><ArrowLeft /></button>
          : <a className="hdr-me" href="#/settings" aria-label="Settings"><Avatar size={32} /></a>}
        <div className="hdr-title"><h1>{title}</h1>{sub && <span>{sub}</span>}</div>
        <span className="spacer" />
        {right}
      </div>
      {tabs && (
        <nav className="hdr-tabs" role="tablist">
          {tabs.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => onTab?.(t.id)}>
              <span>{t.label}</span>
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
