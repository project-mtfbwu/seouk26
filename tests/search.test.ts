import { describe, expect, it } from 'vitest';
import { highlightRanges, matchNote, parseQuery, search } from '../src/lib/search';
import { allTags, inlineTags } from '../src/lib/tags';
import type { Note } from '../src/lib/types';

let seq = 0;
const mk = (p: Partial<Note>): Note => ({
  id: `n${++seq}`, kind: 'journal', title: '', body: '', tasks: [], attachments: [], tags: [],
  starred: false, trashed: false, createdAt: 1000 + seq, updatedAt: 1000 + seq, ...p,
});
const audio = { blobId: 'b', kind: 'audio' as const, mime: 'audio/webm', duration: 3, size: 10, createdAt: 1 };

describe('search', () => {
  const river = mk({ body: 'Walked along the river this morning. Felt calm.' });
  const cafe = mk({ kind: 'note', title: 'Café list', body: 'flat white' });
  const tagged = mk({ body: 'Long #walk by the sea', tags: ['outdoors'] });
  const voice = mk({ attachments: [audio], body: 'voice memo' });
  const titleHit = mk({ kind: 'note', title: 'Calm', body: 'breathing' });
  const trashed = mk({ body: 'calm river', trashed: true });
  const all = [river, cafe, tagged, voice, titleHit, trashed];

  it('matches every word in any order', () => {
    expect(search(all, 'calm river').map((n) => n.id)).toEqual([river.id]);
    expect(search(all, 'river sea')).toEqual([]);
  });
  it('ignores case and accents', () => {
    expect(search(all, 'cafe')).toEqual([cafe]);
    expect(search(all, 'CALM').map((n) => n.id)).toContain(river.id);
  });
  it('supports phrases and exclusions', () => {
    expect(search(all, '"river this"')).toEqual([river]);
    expect(search(all, '"river morning"')).toEqual([]);
    expect(search(all, 'calm -river')).toEqual([titleHit]);
  });
  it('finds stored and inline tags', () => {
    expect(search(all, '#walk')).toEqual([tagged]);
    expect(search(all, '#outdoors')).toEqual([tagged]);
    expect(search(all, '#wa')).toEqual([tagged]); // still typing
  });
  it('filters with is:', () => {
    expect(search(all, 'is:voice')).toEqual([voice]);
    expect(search(all, 'is:note').map((n) => n.id).sort()).toEqual([cafe.id, titleHit.id].sort());
  });
  it('ranks a title hit above a body hit and never returns trash', () => {
    expect(search(all, 'calm').map((n) => n.id)).toEqual([titleHit.id, river.id]);
  });
  it('word-start beats inside-word', () => {
    const a = mk({ body: 'an email to send' }), b = mk({ body: 'mailbox full' });
    expect(search([a, b], 'mail').map((n) => n.id)).toEqual([b.id, a.id]);
  });
  it('treats unknown is: filters as no-ops', () => {
    expect(matchNote(river, parseQuery('is:whatever river'))).not.toBeNull();
  });
});

describe('highlightRanges', () => {
  it('marks every word, accents folded, merged', () => {
    const t = 'Walked along the river. Felt calm at the Café';
    const r = highlightRanges(t, 'calm river cafe');
    expect(r.map(([a, b]) => t.slice(a, b))).toEqual(['river', 'calm', 'Café']);
  });
  it('matches phrases across extra whitespace', () => {
    const t = 'the river   this morning';
    expect(highlightRanges(t, '"river this"').map(([a, b]) => t.slice(a, b))).toEqual(['river   this']);
  });
});

describe('tags', () => {
  it('reads inline #tags but not numbers, headings or URL anchors', () => {
    expect(inlineTags('Fun #Beach-day and #work/meetings, issue #42, # heading, https://x.com/a#frag, a&#38;b'))
      .toEqual(['beach-day', 'work/meetings']);
  });
  it('unions stored and inline tags', () => {
    expect(allTags({ tags: ['#A'], body: 'x #b #a' }).sort()).toEqual(['a', 'b']);
  });
});

import { inlineTagRanges, removeTag, renameTag, tagTree } from '../src/lib/tags';
describe('tag edits', () => {
  const n = { tags: ['Walk', 'work/meetings', 'food'], title: 'A #walk', body: 'Long #walk, then #walking and #work/meetings. #walk/sub', tasks: [{ text: 'plan #walk' }] };
  it('renames stored + inline tags, children follow, look-alikes untouched', () => {
    const r = renameTag(n, 'walk', 'hike')!;
    expect(r.tags).toEqual(['hike', 'work/meetings', 'food']);
    expect(r.body).toBe('Long #hike, then #walking and #work/meetings. #hike/sub');
    expect(r.title).toBe('A #hike');
    expect(r.tasks[0].text).toBe('plan #hike');
    expect(renameTag(n, 'work', 'job')!.body).toContain('#job/meetings');
  });
  it('removes a tag but keeps the word', () => {
    const r = removeTag(n, 'walk')!;
    expect(r.tags).toEqual(['work/meetings', 'food']);
    expect(r.body).toBe('Long walk, then #walking and #work/meetings. walk/sub');
  });
  it('returns null when nothing changes', () => {
    expect(renameTag(n, 'nope', 'x')).toBeNull();
  });
  it('locates inline tags', () => {
    const t = 'a #one and #two/x.';
    expect(inlineTagRanges(t).map(([a, b, g]) => [t.slice(a, b), g])).toEqual([['#one', 'one'], ['#two/x', 'two/x']]);
  });
  it('builds a tree with implied parents', () => {
    expect(tagTree([['home/kitchen', 2], ['art', 1]])).toEqual([
      { tag: 'art', name: 'art', depth: 0, count: 1 },
      { tag: 'home', name: 'home', depth: 0, count: 0 },
      { tag: 'home/kitchen', name: 'kitchen', depth: 1, count: 2 },
    ]);
  });
});
