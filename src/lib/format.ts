import { parseLine } from './blocks';
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const shortFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

export const dayKey = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
export function dayLabel(t: number) {
  const today = dayKey(Date.now()), yest = dayKey(Date.now() - 86_400_000);
  const k = dayKey(t);
  return k === today ? 'Today' : k === yest ? 'Yesterday' : dayFmt.format(t);
}
export const timeLabel = (t: number) => timeFmt.format(t);
export function relLabel(t: number) {
  const k = dayKey(t);
  if (k === dayKey(Date.now())) return timeFmt.format(t);
  if (k === dayKey(Date.now() - 86_400_000)) return 'Yesterday';
  return shortFmt.format(t);
}
export const bytes = (n: number) => n < 1024 ? `${n} B` : n < 1 << 20 ? `${(n / 1024).toFixed(0)} KB` : n < 1 << 30 ? `${(n / (1 << 20)).toFixed(1)} MB` : `${(n / (1 << 30)).toFixed(2)} GB`;

export function noteTitle(n: { title: string; body: string; attachments: { kind: string }[]; kind: string }) {
  if (n.title.trim()) return n.title.trim();
  const line = n.body.split('\n').find((l) => l.trim());
  if (line) return parseLine(line).text.slice(0, 80) || line.slice(0, 80);
  const a = n.attachments[0];
  if (a) return a.kind === 'audio' ? 'Voice note' : 'Video journal';
  return n.kind === 'task' ? 'Untitled tasks' : 'Untitled';
}
export function snippet(n: { title: string; body: string }) {
  const lines = n.body.split('\n').map((l) => l.trim()).filter(Boolean);
  return (n.title.trim() ? lines : lines.slice(1)).join(' ').slice(0, 120);
}

/** X-style relative time: "now", "5m", "3h", then "Dec 3", then "Dec 3, 2025". */
export function ago(t: number) {
  const s = (Date.now() - t) / 1000;
  if (s < 45) return 'now';
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  const d = new Date(t);
  return d.getFullYear() === new Date().getFullYear()
    ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

/** "Tue 15 Dec, 06:26 · voice note" → "Tue 15 Dec · 06:26"; older labels lose the year. */
export const srcLabel = (d: string) => d.replace(/ \d{4}$/, '').replace(/, (\d\d:\d\d) · .*$/, ' · $1');
