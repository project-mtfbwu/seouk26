# Phase 2: Tags (reference: Bear, X hashtags)

## Build

- `src/lib/tags.ts` (pure, unit-tested)
  - `inlineTagRanges(text)`: where each `#tag` sits, for rendering it as a link.
  - `renameTag(note, from, to)` / `removeTag(note, tag)`: change stored tags and
    inline `#tags` in title, text and reminders; nested tags follow
    (`#work` → `#job` also turns `#work/meetings` into `#job/meetings`).
    Delete keeps the word, drops the `#`. Return null when the note is untouched.
- Routes `#/tags` (all tags) and `#/tag/<name>` (one tag, children included).
- Tags screen: every tag with count, nested by `/` with indentation, sorted A–Z or by count.
- Tag screen: child tags as chips, every item with the tag; ⋯ menu Rename / Delete,
  applied across the vault in one go, with Undo.
- Cards: tag chips and inline `#tags` are links to the tag screen (search highlight still works).
- Detail: tag chips open the tag; × removes; input autocompletes existing tags;
  tags typed in the text are shown as chips too (not removable there).
- Desktop rail gets "Tags"; aside gets a "Your tags" card; Search and ⌘K `#` open the tag screen.

## Acceptance

1. Tapping `#walk` in a journal card opens the tag screen listing that entry.
2. Tags screen lists every tag with the right count, `home/kitchen` indented under `home`.
3. Rename `walk` → `hike`: stored and inline tags change everywhere; `#walk` no longer exists; Undo restores.
4. Delete `food`: tag gone, the item remains.
5. Tag input suggests existing tags.
6. Search still highlights words inside cards that contain tag links.
