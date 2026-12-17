import { describe, expect, it } from 'vitest';
import { checklist, numbers, parse, parseLine, previewText, serialize, shortcut } from '../src/lib/blocks';

describe('note blocks', () => {
  it('parses every kind', () => {
    expect(parseLine('- [ ] milk')).toEqual({ kind: 'check', text: 'milk', done: false });
    expect(parseLine('- [x] eggs')).toEqual({ kind: 'check', text: 'eggs', done: true });
    expect(parseLine('# Plan')).toEqual({ kind: 'h', text: 'Plan' });
    expect(parseLine('- point')).toEqual({ kind: 'ul', text: 'point' });
    expect(parseLine('3. third')).toEqual({ kind: 'ol', text: 'third' });
    expect(parseLine('just text')).toEqual({ kind: 'p', text: 'just text' });
    expect(parseLine('-not a bullet').kind).toBe('p');
  });
  it('round-trips text and renumbers lists', () => {
    const body = '# Trip\nPack:\n- [ ] passport\n- [x] charger\n- socks\n1. book\n1. pay\n\nend';
    const out = serialize(parse(body));
    expect(out).toBe('# Trip\nPack:\n- [ ] passport\n- [x] charger\n- socks\n1. book\n2. pay\n\nend');
    expect(serialize(parse(out))).toBe(out);
    expect(numbers(parse('1. a\n2. b\nx\n1. c'))).toEqual([1, 2, 0, 1]);
  });
  it('keeps empty list items (an empty checklist row survives a save)', () => {
    const l = parse('- [ ] \n- ');
    expect(l.map((x) => x.kind)).toEqual(['check', 'ul']);
    expect(serialize(l)).toBe('- [ ] \n- ');
  });
  it('turns typed starts into lists', () => {
    expect(shortcut('- milk')).toMatchObject({ kind: 'ul', text: 'milk', cut: 2 });
    expect(shortcut('[] milk')).toMatchObject({ kind: 'check', text: 'milk', cut: 3 });
    expect(shortcut('[ ] milk')).toMatchObject({ kind: 'check', text: 'milk', cut: 4 });
    expect(shortcut('1. one')).toMatchObject({ kind: 'ol', text: 'one' });
    expect(shortcut('# Head')).toMatchObject({ kind: 'h', text: 'Head' });
    expect(shortcut('hello - there')).toBeNull();
  });
  it('previews and counts checklists', () => {
    expect(previewText('# T\n- [x] a\n- [ ] b\n- c')).toBe('T\n☑ a\n○ b\n• c');
    expect(checklist('- [x] a\n- [ ] b\ntext')).toEqual({ n: 2, done: 1 });
    expect(checklist('plain')).toBeNull();
  });
});
