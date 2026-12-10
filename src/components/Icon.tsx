/** VS Code's Codicons (CC BY 4.0, see CREDITS.md). */
export function Icon({ name, spin, title, className = '' }: { name: string; spin?: boolean; title?: string; className?: string }) {
  return <i aria-hidden={!title} aria-label={title} title={title} className={`codicon codicon-${name}${spin ? ' codicon-modifier-spin' : ''} ${className}`} />;
}
