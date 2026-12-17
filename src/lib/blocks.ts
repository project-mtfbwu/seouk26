/**
 * Note text as lines, Apple Notes style: paragraphs, headings, bullets, numbers and checklists.
 * Stored as plain Markdown-like text (`# `, `- `, `1. `, `- [ ] `, `- [x] `) so search, AI,
 * sync and share links keep working on the same string.
 */
export type LineKind = 'p' | 'h' | 'ul' | 'ol' | 'check';
export interface Line { id: string; kind: LineKind; text: string; done?: boolean }

let seq = 0;
const lid = () => `l${Date.now().toString(36)}${(seq++).toString(36)}`;

export function parseLine(s: string): Omit<Line, 'id'> {
  let m;
  if ((m = /^\s*[-*] \[( |x|X)\]\s?(.*)$/.exec(s))) return { kind: 'check', text: m[2], done: m[1] !== ' ' };
  if ((m = /^#{1,3} (.*)$/.exec(s))) return { kind: 'h', text: m[1] };
  if ((m = /^\s*[-*•] (.*)$/.exec(s))) return { kind: 'ul', text: m[1] };
  if ((m = /^\s*\d+[.)] (.*)$/.exec(s))) return { kind: 'ol', text: m[1] };
  return { kind: 'p', text: s };
}
export const parse = (body: string): Line[] => body.split('\n').map((s) => ({ id: lid(), ...parseLine(s) }));
export const newLine = (kind: LineKind = 'p', text = ''): Line => ({ id: lid(), kind, text, done: kind === 'check' ? false : undefined });

/** Number of each numbered line within its run (1, 2, 3 … restarting after any other line). */
export function numbers(lines: Pick<Line, 'kind'>[]) {
  let n = 0; return lines.map((l) => (l.kind === 'ol' ? ++n : (n = 0)));
}
export function serialize(lines: Omit<Line, 'id'>[]): string {
  const nums = numbers(lines);
  return lines.map((l, i) => l.kind === 'check' ? `- [${l.done ? 'x' : ' '}] ${l.text}`
    : l.kind === 'h' ? `# ${l.text}` : l.kind === 'ul' ? `- ${l.text}` : l.kind === 'ol' ? `${nums[i]}. ${l.text}` : l.text).join('\n');
}

/** Typing a Markdown start on a plain line turns it into that kind (Apple Notes turns "- " into a bullet). */
export function shortcut(text: string): { kind: LineKind; text: string; cut: number } | null {
  let m;
  if ((m = /^\[ ?\] (.*)$/s.exec(text)) || (m = /^- \[ ?\] (.*)$/s.exec(text))) return { kind: 'check', text: m[1], cut: text.length - m[1].length };
  if ((m = /^[-*•] (.*)$/s.exec(text))) return { kind: 'ul', text: m[1], cut: 2 };
  if ((m = /^1[.)] (.*)$/s.exec(text))) return { kind: 'ol', text: m[1], cut: 3 };
  if ((m = /^# (.*)$/s.exec(text))) return { kind: 'h', text: m[1], cut: 2 };
  return null;
}

/** Text for previews: list marks as symbols, headings without #. */
export function previewText(body: string): string {
  return body.split('\n').map((s) => {
    const l = parseLine(s);
    return l.kind === 'check' ? `${l.done ? '☑' : '○'} ${l.text}` : l.kind === 'ul' ? `• ${l.text}` : l.kind === 'h' ? l.text : s;
  }).join('\n');
}
/** Checklist progress, for list badges: null when the text has no checklist. */
export function checklist(body: string) {
  let n = 0, done = 0;
  for (const s of body.split('\n')) { const l = parseLine(s); if (l.kind === 'check') { n++; if (l.done) done++; } }
  return n ? { n, done } : null;
}
