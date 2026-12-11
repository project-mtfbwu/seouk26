# Phase 1: Search

**Problem today:** `includes(wholeQuery)` over each field. "river calm" finds nothing
unless the two words are adjacent; no ranking; only the first hit highlighted;
⌘K uses a second, weaker matcher; voice/video can't be filtered.

## Build

- `src/lib/search.ts` (pure, unit-tested)
  - `fold()`: lower case, accents stripped (NFD minus marks), per-char index map for highlights.
  - `parseQuery()`: words, `"phrases"`, `-exclusions`, `#tag`, `is:` filters.
  - `matchNote()`: every word and phrase must match some field; score
    title-word-start 6 > tag 5 > title-inside 3 > text-word-start 2 > text-inside 1.
  - `search()`: filter + sort by score, then newest.
  - `highlightRanges()`: merged ranges of every word/phrase in the original text.
- `src/lib/tags.ts`: `inlineTags(body)` and `allTags(note)` so `#tag` search
  sees tags typed in text (phase 2 builds the UI on this).
- Search screen (X Explore): kind chips, result count, recent searches (local only), tags.
- ⌘K: same engine; `#` lists tags, `>` commands only.
- Cards highlight every matched word.

## Acceptance

1. "calm river" finds an entry containing "…river… Felt calm." (any order).
2. "cafe" finds "Café"; "CALM" finds "calm".
3. `"river this"` (phrase) matches only the adjacent run; `-river` excludes.
4. `#walk` finds an item tagged walk and an item with `#walk` in its text.
5. `is:voice` lists only items with a voice note; the Voice chip does the same.
6. A title hit ranks above a body-only hit.
7. Both matched words are highlighted on the card.
8. ⌘K: typing two words finds the item; `#` shows tags; `>` shows commands only.
9. Recent searches appear when the box is empty and can be cleared.
