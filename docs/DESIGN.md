# Design: best-in-class reference per feature

seouk26 borrows **interaction patterns** (layout, gestures, motion) from the app that does each job best. It uses no brand assets. Every colour comes from `src/design/tokens.json` (VS Code Default Light+ / Dark+); components read only the semantic layer.

| Feature | Reference | What we took | Where |
|---|---|---|---|
| App frame | **X** | 275 px left rail (icon + label, active = bold), 600 px centre column with hairline borders, 350 px right column with a search pill and cards. The rail collapses to icons ≤1280 px, the aside hides ≤1000 px, and ≤700 px becomes a bottom tab bar plus a floating compose button | `Shell.tsx` |
| Headers | **X** | Sticky translucent header; title 20/800; equal-width tabs with a 4 px rounded accent underline under the active label | `Header.tsx` |
| Timeline cards | **Threads + X** | Avatar gutter; `You · 2h · 🔒` header; plain text; media with 16 px radius and hairline border; a quiet icon action row that tints on hover. Entries from the same day are joined by Threads' connector line. No colour bands or bubbles | `EntryCard.tsx` |
| Voice note playback | **WhatsApp** | Play/pause · waveform bars with a scrub dot (green when unplayed, blue once played) · duration under the wave · avatar with a mic badge that turns into a 1× / 1.5× / 2× pill while playing · one note at a time · the dot moves on `requestAnimationFrame` | `VoiceNote.tsx` |
| Voice note recording | **WhatsApp** | Mic morphs to send when you type · hold to record (button grows 1.55× and follows the thumb) · "‹ Slide to cancel" shimmer that tracks the drag · cancel drops the mic into a bin that pops up and shakes · slide up to lock: the pill shrinks, the chevron bounces · locked bar with live wave, delete, pause/resume, send · gesture locks to one axis · haptics | `Composer.tsx` |
| Composer placement | **WhatsApp** (phone) / **X** (desktop) | Bottom, under the thumb on phones; top of the timeline on desktop | `.feed-composer` |
| Video journal | **Instagram / Snapchat** camera | Full-bleed preview, top gradient with close and timer, shutter with a progress ring toward the 5-minute cap, core morphs from a circle to a red square, flip camera, looping review, Retake / Save | `VideoRecorder.tsx` |
| Video in the feed | **X** | 16:9, radius 16, hairline border, centred play button, duration chip bottom-left; tap to decrypt and play inline | `VideoMedia.tsx` |
| Task lists | **Apple Reminders** | Grid of list tiles (progress ring + open count) · round checkbox fills and pops a tick · completed rows linger, then collapse · inline "New Reminder" · "Show completed (n)" | `Lists.tsx`, `ItemDetail.tsx` |
| Notes | **Apple Notes / Bear** | Full-bleed 28/800 title, chrome-less body, recordings below, tags as chips | `ItemDetail.tsx` |
| Search | **X Explore** | Pill search in the header, "Your tags" list like trends, compact result cards with highlights. Runs locally on decrypted data | `Lists.tsx` |
| Create menu | **Threads** "+" sheet | Bottom sheet with a grabber on phones, centred card on desktop | `Shell.tsx` |
| Quick open | **Linear / Raycast** ⌘K | One box for items and commands, grouped, keyboard first | `Palette.tsx` |
| Recovery phrase | **Phantom / Coinbase Wallet** | Blurred until "Tap to reveal" · numbered 3×4 grid · confirm three random words (green right / red shake) | `Onboarding.tsx` |
| Settings | **iOS Settings** | Grouped inset cards, coloured icon tiles, inset separators, footers, iOS switch and segmented control | `Settings.tsx` |
| Toasts | **X** | Accent pill at the bottom, optional Undo | `lib/ui.ts` |

## Token mapping highlights

- Surfaces: `bg.app = editor.background` (#FFFFFF / #1E1E1E), `bg.surface = editorWidget.background` (#F3F3F3 / #252526), `border.hairline = editorGroup.border` (#E7E7E7 / #444444).
- Accent: `accent = statusBar.background` (#007ACC), used for the New button, tab underline, send/mic, checkboxes and toasts.
- WhatsApp's green → blue voice states map to Light+ syntax colours: `voice.unplayed = comment` (#008000 / #6A9955), `voice.played = constant` (#0070C1 / #4FC1FF).
- Kinds use syntax colours: note = keyword, task = number, journal = control keyword, video = string.

## Motion

`--motion-spring: cubic-bezier(.2,.9,.3,1.3)` handles pops (star, mic → send, checkbox, switch). `--motion-ease` handles slides. Everything respects `prefers-reduced-motion`.
