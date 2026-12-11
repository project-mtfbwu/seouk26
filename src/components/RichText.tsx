import { go } from '../lib/router';
import { highlightRanges } from '../lib/search';
import { inlineTagRanges } from '../lib/tags';

/**
 * Text with inline `#tags` as links (X hashtags) and search hits marked.
 * Both are ranges over the same string, so segments are cut at every edge.
 */
export function RichText({ text, query }: { text: string; query?: string }) {
  const marks = query ? highlightRanges(text, query) : [];
  const tags = inlineTagRanges(text);
  if (!marks.length && !tags.length) return <>{text}</>;
  const edges = new Set([0, text.length]);
  for (const [a, b] of marks) { edges.add(a); edges.add(b); }
  for (const [a, b] of tags) { edges.add(a); edges.add(b); }
  const cuts = [...edges].sort((a, b) => a - b);
  const out: React.ReactNode[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const [a, b] = [cuts[i], cuts[i + 1]];
    let node: React.ReactNode = text.slice(a, b);
    if (marks.some(([x, y]) => a >= x && b <= y)) node = <mark>{node}</mark>;
    const tag = tags.find(([x, y]) => a >= x && b <= y);
    if (tag) node = <a className="tag-link" href={`#/tag/${encodeURIComponent(tag[2])}`} onClick={(e) => { e.preventDefault(); e.stopPropagation(); go({ name: 'tag', tag: tag[2] }); }}>{node}</a>;
    out.push(<span key={a}>{node}</span>);
  }
  return <>{out}</>;
}
