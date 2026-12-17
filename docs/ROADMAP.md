# seouk26 roadmap: closing the gaps with PrivacyNotes

**Status: phases 1–5 done and deployed.** Plans per phase are in `docs/plan/`.
Checks: `npm test` (unit), `npm run test:features` (per-phase browser checks),
`npm run test:e2e` (original end-to-end), `npm run test:a11y` (axe-core, every screen).

Four feature phases and one hardening phase. Each phase runs the same loop and
does not start until the previous one is green and deployed.

## The loop (every phase)

1. **Plan.** Write `docs/plan/phase-N.md`: scope, data-model change, screens,
   reference app per screen, and numbered acceptance checks.
2. **Code.** Pure logic goes in `src/lib/*` with unit tests in `tests/`; UI in
   `src/components/*`. No server change unless the plan says so: every new
   field lives inside the encrypted note, so D1/R2 stay ciphertext-only.
3. **Verify.** `tsc -b`, `vitest`, the Playwright e2e (extended with the
   phase's acceptance checks), and a screenshot review at desktop + phone,
   light + dark.
4. **Fix and repeat 3** until every check passes. A failing check is never
   skipped or deleted to make the run green.
5. **Ship.** Deploy to Cloudflare, smoke-test the live URL, commit.

## Data model (all optional, inside the ciphertext, old notes stay valid)

| Field | On | Phase | Meaning |
|---|---|---|---|
| `date` | note, task list | 3 | Day it sits on in the calendar (`YYYY-MM-DD`). A journal entry's day is its `createdAt`. |
| `TaskItem.due` | reminder | 3 | Due day of one reminder (`YYYY-MM-DD`). |
| `folderId` | any item | 4 | Folder it is filed in. |
| `pinned` | any item | 4 | Shown in a Pinned section on top. |
| `archived` | any item | 4 | Kept but hidden from every list except Archive. |
| kind `folder` | new row kind | 4 | A folder: `title` is its name, `parentId` its parent (one level). Synced like a note. |

Tags keep using `tags[]`; inline `#tags` in the text are derived on read, never stored twice.

## Phase 1: Search (reference: X search, Apple Notes, Linear)

- One search engine in `src/lib/search.ts`, used by Search and by ⌘K.
- Every word must match, in any order, anywhere (title, text, tags, reminders);
  word-start matches; accents and case ignored; `"exact phrase"`; `-word` excludes.
- Filters: `#tag`, `is:voice` `is:video` `is:journal` `is:note` `is:task`
  `is:starred` `is:open` `is:done` (and later `in:folder`, `on:` dates).
- Ranked: title > tags > text; ties go to the newest.
- Every matched word highlighted on the result cards.
- Search screen: filter chips (All · Journal · Notes · Tasks · Voice · Video),
  recent searches, your tags.
- ⌘K: `#` lists tags, `>` commands only.

## Phase 2: Tags (reference: Bear, X hashtags)

- `#tag` typed in any text becomes a tag (letters, digits, `-`, `_`, `/`), shown as a link in cards.
- Tags screen (`#/tags`): every tag with its count, nested by `/`.
- Tag screen (`#/tag/name`): every item with that tag, rename and delete there.
- Rename/delete apply to stored tags and inline `#tags` in the text, across the vault, with Undo.
- Tap a tag anywhere to open its screen; tag field autocompletes existing tags.
- Desktop aside: "Your tags" card.

## Phase 3: Calendar (reference: Google Calendar / Apple Calendar, Daylio)

- New Calendar tab (`#/calendar`). Phone tab bar becomes Journal · Calendar ·
  Notes · Tasks · Search, with Settings behind the avatar in the header (X).
- **Month**: grid with Today, swipe/arrow between months, dots per day by kind,
  the day's mood. Picking a day lists its items below; reminders due that day
  can be ticked there.
- **Upcoming** (Google Calendar "Schedule"): dated items and due reminders from today on.
- **Year**: year in pixels, one square per day coloured by mood.
- Add to a day: journal entry (backdated), note, or task list on that day.
- Detail screen: "Entry date" for journal entries; "Add date" for notes and
  task lists; a due-date button on each reminder.

## Phase 4: Groups (reference: Apple Notes)

- Folders: create, rename, delete (items are unfiled, never deleted), one sub-level.
  Shown at the top of Notes; folder screen lists every item in it.
- "Move to folder…" sheet from the detail menu.
- Pin and Archive from the detail menu. Notes tabs: All · Starred · Archive · Trash.
- Lists grouped like Apple Notes: Pinned, Today, Yesterday, Previous 7 Days,
  Previous 30 Days, then months, then years. Sort: edited / created / title.
- Search `in:folder`; ⌘K `/` lists folders.

## Phase 5: Hardening

- Full regression e2e across all phases, phone + desktop, light + dark.
- Performance with 2,000 seeded items (search under 50 ms a keystroke, calendar month render).
- Accessibility pass (labels, focus order, keyboard), docs, deploy, final report.

## Open gaps (logged 15 Dec 2026, to do later)

1. **Shared users private from the owner (encryption).** A passkey lock was built (Dec 2026) and
   then retired at the owner's request because iPhones without iCloud Keychain showed a QR code
   instead of Face ID. Sign-in again keeps each person's
   recovery phrase sealed under the Worker secret `ACCOUNT_SECRET` (custodial): whoever holds
   that secret plus D1 can open any journal. Fix: wrap the phrase on the device with a passkey
   (WebAuthn PRF) or a password (Argon2id) before upload, so the server stores only a box it
   cannot open. Trade-off: a lost passkey/password with no saved phrase = journal gone.
   Also: per-user Access rule for invited e-mails; in-app note on what AI sends to Cloudflare.
2. ~~**Share one entry as a link (X-style).**~~ Built (Dec 2026): see README "Share links".
   Later: links on the custom domain once seouk26.com is on Cloudflare; stream long videos
   in pieces instead of downloading the whole file first.
3. **Local AI tests behind Access.** `wrangler dev` uses the remote AI binding, which now hits
   Access; needs an Access service token for dev. Until then local runs use `wrangler.noai.jsonc`.
4. **Download everything (export).** Let a person download their whole journal (entries, notes,
   tasks, habits, voice notes and videos) as one file they can keep: decrypted on the device,
   e.g. a ZIP of Markdown + media, plus an encrypted backup option. Logged 17 Dec 2026.


## Track: fast input for notes and tasks (planned)

First line becomes the note title (Bear / Apple Notes), typed dates and rapid entry for tasks (Microsoft To Do), and hold-to-talk dictation with cleanup (Wispr Flow-style). Full plan: [input-track.md](input-track.md).
