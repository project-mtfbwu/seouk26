/**
 * Apple Notes-style body: one row per line with a real checklist circle, bullet or number in the
 * gutter, Enter continuing the list (Enter on an empty item ends it), Backspace at the start
 * turning a list item back into text, typed shortcuts ("- ", "[] ", "1. ", "# "), and a format
 * bar above the keyboard. The text is stored as plain lines (see lib/blocks).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Heading, List, ListChecks, ListOrdered, ChevronDown } from 'lucide-react';
import { newLine, numbers, parse, parseLine, serialize, shortcut, type Line, type LineKind } from '../lib/blocks';
import { DictateButton } from './Dictate';

const LISTS: LineKind[] = ['ul', 'ol', 'check'];

export function NoteBody({ body, onChange, placeholder, focusRef, titleLine }: {
  /** the first line is the note's title (shown large and bold), as in Bear and Apple Notes */
  titleLine?: boolean;
  body: string; onChange: (body: string) => void; placeholder: string;
  /** lets the title field move the caret into the body */
  focusRef?: React.MutableRefObject<(() => void) | null>;
}) {
  const [lines, setLines] = useState<Line[]>(() => parse(body));
  const last = useRef(body);
  const tas = useRef(new Map<string, HTMLTextAreaElement>());
  const want = useRef<{ id: string; pos: number } | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const blurT = useRef<number | undefined>(undefined);
  const caret = useRef<{ id: string; pos: number } | null>(null); // where spoken text goes
  const [dictating, setDictating] = useState(false);
  const keepCaret = (id: string, ta: HTMLTextAreaElement) => { caret.current = { id, pos: ta.selectionEnd }; };
  /** put spoken text at the caret (or at the end), as if it had been typed or pasted there */
  function insert(text: string) {
    const c = caret.current;
    let i = c ? lines.findIndex((l) => l.id === c.id) : -1;
    if (i < 0) i = lines.length - 1;
    const l = lines[i], pos = c && i >= 0 && lines[i].id === c.id ? Math.min(c.pos, l.text.length) : l.text.length;
    const before = l.text.slice(0, pos), after = l.text.slice(pos);
    const add = (before && !/\s$/.test(before) && !/^\n/.test(text) ? ' ' : '') + text + (after && !/^\s/.test(after) ? ' ' : '');
    change(i, { value: before + add + after, selectionStart: pos + add.length } as HTMLTextAreaElement);
  }

  // another device (or a restore) changed the text: take it, unless we're typing in it
  useEffect(() => { if (body !== last.current && !focused) { last.current = body; setLines(parse(body)); } }, [body, focused]);

  const commit = (next: Line[], focus?: { id: string; pos: number }) => {
    if (focus) want.current = focus;
    setLines(next);
    const s = serialize(next); last.current = s; onChange(s);
  };
  useLayoutEffect(() => {
    for (const ta of tas.current.values()) { ta.style.height = 'auto'; ta.style.height = `${ta.scrollHeight}px`; }
    const w = want.current; if (!w) return;
    const ta = tas.current.get(w.id); if (!ta) return;
    want.current = null; ta.focus(); ta.setSelectionRange(w.pos, w.pos);
  });
  if (focusRef) focusRef.current = () => { const l = lines[0]; want.current = { id: l.id, pos: 0 }; setLines([...lines]); };

  const idx = (id: string) => lines.findIndex((l) => l.id === id);
  const setKind = (id: string, kind: LineKind) => {
    const i = idx(id); if (i < 0) return;
    const l = lines[i], k = l.kind === kind ? 'p' : kind;
    const pos = tas.current.get(id)?.selectionStart ?? l.text.length;
    commit(lines.map((x) => x.id === id ? { ...x, kind: k, done: k === 'check' ? !!x.done : undefined } : x), { id, pos });
  };

  function change(i: number, ta: HTMLTextAreaElement) {
    const l = lines[i], value = ta.value;
    if (value.includes('\n')) {
      // Enter (some phone keyboards send it only as a new line) or a pasted block
      const parts = value.split('\n');
      if (parts.length === 2 && parts[0] === '' && parts[1] === '' && LISTS.includes(l.kind)) { // Enter on an empty item ends the list
        commit(lines.map((x, k) => k === i ? { ...x, kind: 'p', done: undefined } : x), { id: l.id, pos: 0 }); return;
      }
      const afterLen = value.length - ta.selectionStart;
      const head = { ...l, text: parts[0] };
      // a new line continues the list it came from; lines that bring their own mark keep it
      const rest = parts.slice(1).map((s) => {
        const p = parseLine(s);
        return p.kind === 'p' ? newLine(l.kind === 'h' ? 'p' : l.kind, s) : { ...newLine(p.kind, p.text), done: p.done };
      });
      const tail = rest[rest.length - 1];
      commit([...lines.slice(0, i), head, ...rest, ...lines.slice(i + 1)], { id: tail.id, pos: Math.max(0, tail.text.length - afterLen) });
      return;
    }
    const sc = l.kind === 'p' ? shortcut(value) : null;
    if (sc) { commit(lines.map((x, k) => k === i ? { ...x, kind: sc.kind, text: sc.text, done: sc.kind === 'check' ? false : undefined } : x), { id: l.id, pos: Math.max(0, ta.selectionStart - sc.cut) }); return; }
    commit(lines.map((x, k) => k === i ? { ...x, text: value } : x));
  }

  function key(e: React.KeyboardEvent<HTMLTextAreaElement>, i: number) {
    if (e.nativeEvent.isComposing) return;
    const ta = e.currentTarget, l = lines[i], s = ta.selectionStart, end = ta.selectionEnd;
    if (e.key === 'Backspace' && s === 0 && end === 0) {
      if (l.kind !== 'p') { e.preventDefault(); commit(lines.map((x, k) => k === i ? { ...x, kind: 'p', done: undefined } : x), { id: l.id, pos: 0 }); }
      else if (i > 0) {
        e.preventDefault();
        const prev = lines[i - 1], pos = prev.text.length;
        commit([...lines.slice(0, i - 1), { ...prev, text: prev.text + l.text }, ...lines.slice(i + 1)], { id: prev.id, pos });
      }
    } else if (e.key === 'Delete' && s === l.text.length && end === s && i < lines.length - 1) {
      e.preventDefault();
      commit([...lines.slice(0, i), { ...l, text: l.text + lines[i + 1].text }, ...lines.slice(i + 2)], { id: l.id, pos: s });
    } else if (e.key === 'ArrowUp' && s === 0 && end === 0 && i > 0) {
      e.preventDefault(); want.current = { id: lines[i - 1].id, pos: lines[i - 1].text.length }; setLines([...lines]);
    } else if (e.key === 'ArrowDown' && s === l.text.length && i < lines.length - 1) {
      e.preventDefault(); want.current = { id: lines[i + 1].id, pos: 0 }; setLines([...lines]);
    }
  }

  const nums = numbers(lines);
  const empty = lines.length === 1 && !lines[0].text && lines[0].kind === 'p';
  const cur = focused ? lines.find((l) => l.id === focused) : undefined;
  // while speaking, the bar (and its mic) stays up even if the text box lost focus
  const bar = !cur && dictating ? lines.find((l) => l.id === caret.current?.id) ?? lines[lines.length - 1] : undefined;
  return (
    <>
      <div className="nb" role="group" aria-label="Note text">
        {lines.map((l, i) => (
          <div key={l.id} className={`nb-line nb-${l.kind}${l.done ? ' nb-done' : ''}${titleLine && i === 0 && l.kind === 'p' ? ' nb-title' : ''}`}>
            {l.kind === 'check' && (
              <button className="nb-box" role="checkbox" aria-checked={!!l.done} aria-label={l.text || 'Checklist item'}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => commit(lines.map((x) => x.id === l.id ? { ...x, done: !x.done } : x))}>
                {l.done && <Check aria-hidden />}
              </button>
            )}
            {l.kind === 'ul' && <span className="nb-mark" aria-hidden>•</span>}
            {l.kind === 'ol' && <span className="nb-mark nb-num" aria-hidden>{nums[i]}.</span>}
            <textarea rows={1} value={l.text} spellCheck enterKeyHint="enter"
              ref={(el) => { if (el) tas.current.set(l.id, el); else tas.current.delete(l.id); }}
              aria-label={l.kind === 'check' ? 'Checklist item' : l.kind === 'ul' ? 'Bullet' : l.kind === 'ol' ? `Item ${nums[i]}` : l.kind === 'h' ? 'Heading' : i === 0 ? (titleLine ? 'Title' : 'Body') : 'Text'}
              placeholder={empty ? placeholder : undefined}
              onFocus={() => { clearTimeout(blurT.current); setFocused(l.id); }}
              onBlur={(e) => { keepCaret(l.id, e.currentTarget); blurT.current = window.setTimeout(() => setFocused(null), 120); }}
              onSelect={(e) => keepCaret(l.id, e.currentTarget)}
              onChange={(e) => change(i, e.currentTarget)} onKeyDown={(e) => key(e, i)} />
          </div>
        ))}
        {/* tap below the text to keep writing at the end, like a page */}
        <div className="nb-tail" aria-hidden onClick={() => {
          const l = lines[lines.length - 1];
          if (l.text) { const n = newLine(LISTS.includes(l.kind) ? l.kind : 'p'); commit([...lines, n], { id: n.id, pos: 0 }); }
          else { want.current = { id: l.id, pos: 0 }; setLines([...lines]); }
        }} />
      </div>
      {(cur || bar) && <FormatBar kind={(cur ?? bar)!.kind} onKind={(k) => setKind((cur ?? bar)!.id, k)} onDone={() => { const id = (cur ?? bar)!.id; tas.current.get(id)?.blur(); }}
        mic={<DictateButton mode="text" onBusy={setDictating} onResult={(r) => { if (r.text) insert(r.text); }} />} />}
    </>
  );
}

/** Above the keyboard while writing, like the Apple Notes toolbar. */
function FormatBar({ kind, onKind, onDone, mic }: { kind: LineKind; onKind: (k: LineKind) => void; onDone: () => void; mic?: React.ReactNode }) {
  const [lift, setLift] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport; if (!vv) return;
    const on = () => setLift(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
    on(); vv.addEventListener('resize', on); vv.addEventListener('scroll', on);
    return () => { vv.removeEventListener('resize', on); vv.removeEventListener('scroll', on); };
  }, []);
  const B = ({ k, label, icon }: { k: LineKind; label: string; icon: React.ReactNode }) => (
    <button aria-label={label} aria-pressed={kind === k} className={kind === k ? 'on' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => onKind(k)}>{icon}</button>
  );
  return (
    <div className="nb-bar" role="toolbar" aria-label="Format" style={{ bottom: lift }}>
      <B k="check" label="Checklist" icon={<ListChecks />} />
      <B k="ul" label="Bulleted list" icon={<List />} />
      <B k="ol" label="Numbered list" icon={<ListOrdered />} />
      <B k="h" label="Heading" icon={<Heading />} />
      {mic}
      <button className="nb-done-btn" aria-label="Done" onMouseDown={(e) => e.preventDefault()} onClick={onDone}><ChevronDown /></button>
    </div>
  );
}
