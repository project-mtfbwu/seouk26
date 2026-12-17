# seouk26

> Working name. Installable PWA. Design references per feature: [docs/DESIGN.md](docs/DESIGN.md).

Notes, tasks, a journal, **WhatsApp-style voice notes** and **video journals**, encrypted on your device and synced through **your own Cloudflare account**.

It follows the PrivacyNotes model, rebuilt Cloudflare-native:

| | PrivacyNotes (original) | seouk26 |
|---|---|---|
| Identity | BIP-39 phrase → Ed25519 key | same |
| Encryption | XChaCha20-Poly1305, on device | same; media is encrypted in 1 MiB chunks |
| Sync backend | Supabase | **Workers + D1** (rows) + **R2** (media) |
| Auth | Supabase session | **Every request is Ed25519-signed**; no sessions, no passwords |
| Client | React + Tauri | React 19 + Vite, **installable PWA** (offline shell, share target, shortcuts) |
| Extras | | **WhatsApp-style voice notes**, **Instagram-style video journals**, Threads/X timeline, VS Code **Light+/Dark+ tokens** |

<p>
<img src="docs/screenshots/journal-light.png" width="49%" alt="Journal timeline, Light+">
<img src="docs/screenshots/journal-dark.png" width="49%" alt="Journal timeline, Dark+">
</p>
<p>
<img src="docs/screenshots/holding.png" width="49%" alt="Hold to record, slide to cancel, lock pill">
<img src="docs/screenshots/locked-paused.png" width="49%" alt="Locked recording with pause and send">
</p>
<p>
<img src="docs/screenshots/mobile-journal.png" width="24%" alt="Phone: timeline">
<img src="docs/screenshots/mobile-sheet.png" width="24%" alt="Phone: create sheet">
<img src="docs/screenshots/phrase-blurred.png" width="49%" alt="Recovery phrase, blurred until revealed">
</p>

## Features

Each feature copies the interaction design of the app that does it best. See [docs/DESIGN.md](docs/DESIGN.md) for the full table.

- **Journal timeline (Threads/X).** Post cards with no colour bands; a day's entries are threaded; filter tabs All · Text · Voice · Video.
- **Voice notes (WhatsApp).** The mic morphs to send. Hold to record and release to send. Slide ← to cancel (the mic drops into a bin). Slide ↑ to lock, then pause/resume and send. Playback has a scrub dot that is green when unplayed and blue once played, a speed pill, and one clip at a time.
- **Video journals (Instagram/Snapchat camera).** Progress-ring shutter, flip camera, saved to the journal the moment you stop (turn off *Settings → Recording → Save videos right away* to get Retake / Save first). Capped at 5 minutes.
- **Video log overlay.** An original sci‑fi style readout drawn over video journals: entry number, date, time, timecode, length, mood. It is a small corner readout, 1.5% of the picture width, so it grows in proportion in full screen. It runs live: the clock ticks while filming, and during playback the time and timecode follow the video. The player has its own control bar (play, time, seek, sound, full screen in the bottom-right), so full screen keeps the overlay on every phone, iPhone included. It is drawn on screen only and never burned into the file. Turn it off in *Settings → Recording*.
- **Share links (X-style).** From an entry's ⋯ menu, the press-and-hold menu, or a task list's *List options*: *Share link…* makes a link to a copy of that one entry, with its voice notes and videos. Pick when it expires (1 day, 7 days, 30 days or never) and whether chat apps get a preview. *Copy*, *Share*, *Copy embed code* (an `<iframe>`) and *Turn off* are in the same sheet, on any of your devices. The link opens a single post with no sign-in; the rest of the app stays behind your login.
- **Natural voice.** Voice notes record at 64 kbit/s mono with echo cancellation and automatic gain off (they thin and brighten speech, and on iPhone switch on the phone‑call voice mode); light noise suppression stays on.
- **Scrolling on a phone.** A swipe that starts on a voice note scrolls the page (it seeks only on a tap or a sideways drag, like WhatsApp). A press‑and‑hold is cancelled the moment the page scrolls. Post text can't be selected on a phone, since holding a post opens its menu; use *Copy text* there, or open the entry, where text selects normally.
- **Tasks (Google Tasks).** Lists as tabs plus a Starred tab; the + button opens an *Add a task* sheet with an explicit **Save** (Enter saves too), *Add details*, date and time, and star. The date sheet has Today / Tomorrow / Next week, a time, a notification (at the time up to 1 day before) and a repeat (daily, weekdays, weekly, monthly, yearly; completing a repeating task makes the next one). Tap a task for its page: details, date, move to another list, subtasks, *Mark completed*, with a "Saved" indicator. Completed tasks go under *Completed (n)*; Undo after every complete or delete; sort by my order, date or starred. Task notifications use the same private Web Push as habits.
- **Notes (Apple Notes)**, with stars, tags, trash with Undo, and delete forever (which erases the media too).
- **Search (Google).** At rest, one big box sits in the middle of the screen with recent searches and your tags under it; type and it moves to the top with suggestions (past searches, matching #tags; arrow keys work) and results below. It runs locally over decrypted data: every word in any order, accents ignored, `"exact phrase"`, `-exclude`, `#tag`, `in:folder`, `is:voice|video|journal|note|task|open|done|starred|archived`; ranked, every hit highlighted; kind chips and recent searches. **⌘K palette** (Linear/Raycast) with `>` commands, `#` tags, `/` folders.
- **Tags (Bear).** `#tags` typed anywhere become links; nested with `/`; Tags screen with counts; rename or delete a tag across the vault with Undo.
- **Tags.** Add a tag before using it, or tap a suggested one (work, family, health, gratitude…); created tags sync encrypted. Every item offers your tags as one‑tap chips.
- **Hold a post (Messenger).** Press and hold any post, including a video (or right‑click, or the smiley button): a row of mood reactions over a dimmed screen, plus Open, Star, Pin and Move to trash. The mood shows at twice the text size on the post.
- **Calendar (Google/Apple Calendar, Daylio).** Month grid with each day's mood and dots; the day's items underneath; add a backdated journal entry, a note or a task list to any day; dates on notes and lists, due dates on reminders; Upcoming with Overdue; a year in pixels of your moods.
- **Folders, pin, archive (Apple Notes).** Folders with one sub-level (stored as encrypted rows, indistinguishable from notes on the server); Move to folder; Pinned section; Archive keeps items out of every list; lists in Today / Yesterday / Previous 7 Days / … sections, sorted by edited, created or title.
- **No account, one tap to start.** A first-run screen offers *Start my journal* or *I already have a journal* (type the recovery phrase). Nothing is created until you choose, so a new browser never silently starts an empty journal over an existing one. After your first entry, a banner asks you to save the recovery phrase (Settings → Recovery phrase → Copy / I've saved it); it is the only key, and nobody can reset it. *Open another journal* in Settings switches with a phrase, and warns if the current journal's phrase was never saved.
- **Start-up safety.** If the saved journal can't be opened (a storage error), the phrase is kept and an error screen offers *Try again* and *Show my recovery phrase*; it never starts a new journal. The phrase is kept in both localStorage and IndexedDB, and the app asks the browser for persistent storage so it is not evicted under disk pressure.
- **AI, opt-in (Settings → AI; off by default).** Runs on Cloudflare Workers AI through the app's own Worker, which stores nothing (see *Known limits* 10–12):
  - **Transcripts (WhatsApp).** Every voice note and the sound of every video journal is transcribed in the background with Whisper. The text sits inside the bubble, and you tap a sentence to play from there. Long recordings are cut on the device at quiet moments into 15 s pieces and sent in parallel: in tests a 4 min 41 s clip took 8.2 s instead of 44 s. With *Auto‑transcribe* off, a *Transcribe* button appears instead. A captions button in each page header shows or hides transcripts. *I usually speak* (Auto · English · Hinglish · Tanglish · Benglish) steers Whisper's spelling.
  - **Translation to English (X "Translate post").** Hinglish, Tanglish, Benglish and native‑script text is translated by Llama 3.3 70B, the only model that kept the meaning in all five of the mixed‑language samples tested. *See translation* shows it under the original.
  - **Mood.** The same call rates each journal entry 1–5. Your own emoji always wins; an AI guess shows a small "AI" mark.
  - **Search by meaning.** BGE‑M3 vectors are kept **only on this device** and are never synced: "health appointment" finds "booked the dentist". Keyword results stay instant, and matches by meaning arrive after about 0.4 s.
  - **Ask tab: Overview and Chat.** *Overview* (Today / This week / This month) opens instantly from a saved copy: a personal narrator: the AI retells the period as a short story in your own words and details, in time order from first entry to last (a chapter-style title, one or two paragraphs with numbered sources, *The thread* that connects the period, one *Next* idea), never a checklist of counts, that refreshes itself in the background when something changed and the last one is at least 30 minutes old (at most 12 automatic runs a day per device; the refresh button always works); *To do today* with habits and tasks you can tick right there; numbers counted on the device (entries, voice minutes, tasks done, top tags, mood line, habit consistency for 30 days, 12‑week regularity grid). Each section has *Ask about this →*. *Chat* is a separate conversation with the same narrator voice: it answers first, in your own words and quotes, in time order ("what did I do this week?" reads up to 14 entries spread across the period; a search-style question reads the 12 entries that match best), says plainly when something isn't in your journal, and cites only the entries it used. The exact numbers counted on the device are folded under the answer (*Numbers from this device*); with AI off they are the answer. Chats are saved as encrypted rows and synced, listed under *Recent chats* (delete with Undo). *Morning review*: an optional daily notification at your chosen time that only says "Your morning review is ready". The narrator is given the device's numbers as background and up to 16 entries spread across the whole period (each day's fullest entries first), and is told never to invent events, feelings or numbers; citations it gets wrong are removed on the device. With AI off, the numbers still answer.
- **HabitStack (a to-do list for habits, not a timetable).** Today's habits as a checklist in the order you stack them ("after Meditation → Speaking practice"), joined by a line. Each habit can have steps with minutes (tick each one, or the round tick for all), a *minimum version* for bad days that still counts as done (bad days are counted), and Skip with a reason, which neither breaks nor adds to a streak. Repeat daily, on chosen weekdays, N× a week, or every N days, at a time or anytime. *Start* plays the steps one at a time with a timer that keeps correct time in the background; a *record* step saves a voice note to the journal (tagged with the habit) and tracks your speaking speed. The detail page has current and best streak, days done, bad days, last‑30‑days %, total minutes, a 26‑week grid and per‑step completion. After steady weeks it suggests growing by one minute. *Suggest step headlines* asks the AI for step titles that add up to your total minutes. Duplicate, pause, archive. Meditation and Speaking practice are pre‑made on a new vault. Habits show on the Calendar (a dot per day, tickable in the day view) and in Ask ("How consistent were my habits this week?"). Settings in HabitStack: *My day ends at* (for late nights).
- **Habit reminders (Web Push).** Per habit: at its time or 5–60 min before. Works with the browser closed; on iPhone only once the app is added to the Home Screen (iOS 16.4+).
- **Big vaults.** Lists load as you scroll; search stays under 10 ms per keystroke with 2,000 items.
- **PWA.** Installable, with an offline app shell (service worker), offline editing synced later, home-screen shortcuts, a Web Share Target (share text into the journal), and iOS home-screen support.

- **Share card:** a picture of your day or week for Stories and posts, with counts only (video logs, voice notes, entries, notes, tasks, habit check-ins, minutes recorded) plus a motivation line from your streak. Five styles: Frame (dot-matrix), Handset (old phone screen), Signal (serif and glitch), Poster (hashtag block) and Classic. Choose a colour, a **look**: a real 3D colour LUT (.cube, 33³) applied to every pixel with tetrahedral interpolation on the GPU (WebGL2, with a CPU fallback using the same maths), the way a grade works in DaVinci Resolve. Built-in looks are None, Low light, Vivid (music-video saturation), Pastel and Storybook (warm pinks, mustard, teal blues); they are generated by `scripts/make_luts.py` in OKLab with gamut mapping. You can also import your own 3D `.cube` LUT and set its Strength (0–100 %). No overlay is painted on top; graded on the device, on photos, scenes and videos alike and one of 8 dithered retro-futurist landscapes, made with FLUX.1 schnell on Workers AI, or your own photo, or make it a **video**: pick a video from your phone and it plays under the card, optionally dithered, with or without its sound. Up to 15 seconds are used: shorter videos whole; for longer ones a WhatsApp-Status-style trimmer starts on the first 15 s, and you drag the frame to choose the part or drag its edges to make it shorter. The clip is recorded on the device as an MP4 where the browser can make one (WebM otherwise). Everything is drawn on the device; nothing is uploaded, and nothing you wrote or said appears on the card (apart from the video's own sound, if you include it).

- **Sign-in:** the app sits behind Cloudflare Access (one-time email code), the same login as the owner's other Access apps, and stays signed in for up to a month. Once signed in, the server keeps your recovery phrase sealed (XChaCha20-Poly1305, key from the `ACCOUNT_SECRET` Worker secret, row id an HMAC of the e-mail), so every signed-in device opens the same journal with nothing to type. **This is custodial:** whoever holds that secret and the database could open the journal. Log out (Settings) clears the journal from the device and ends the Access session.
- **Font:** mono by default (JetBrains Mono, SIL Open Font License), or System in Settings → Appearance.

## What Cloudflare stores

D1, one row per item:

```json
{ "id": "n6v1e2…", "user_pubkey": "d22ac1…", "ciphertext": "zakAYZK4uOn5…", "nonce": "TwChBfhv…", "deleted": 0, "updated_at": 1796925032768 }
```

R2 holds objects named `<pubkey>/<random id>`, each an `SKM1` container of XChaCha20-Poly1305 chunks. Note type, title, body, tags, tasks, mood, attachment list, durations, waveforms and video posters are **all inside the ciphertext**.

**Share links** add a `shares` row: a random id, your public key, the kind (journal/note/task), the ciphertext of the copy, how many recordings and their total size, and the expiry. The copy is encrypted under a fresh random key that exists only in the link after `#`; browsers never send that part to a server, so neither this server nor Cloudflare can read it. Its recordings are re-encrypted under the same link key in R2 as `shares/<id>/m<n>`. Only when you switch on *Show preview* does the row also hold the first line (up to 100 characters) and a 200-character excerpt in plain text, plus the video's thumbnail, so chat apps can draw a card. Turning a link off, or its expiry (swept every 10 minutes), deletes the row and its R2 objects.

The test suite checks this: after a full run it searches the local D1 and R2 state for every string it typed and for WebM/MP4 signatures, and finds none.

## Cryptography

```
phrase (BIP-39)
 └─ seed = PBKDF2-HMAC-SHA512(phrase, "mnemonic", 2048)               BIP-39
     └─ HKDF-SHA256(seed, salt="seouk26/v1", info=…)                 RFC 5869
         ├─ "sign"  → Ed25519; public key = account id                RFC 8032
         ├─ "notes" → XChaCha20-Poly1305, AAD = "note:<id>"           RFC 8439 + draft-irtf-cfrg-xchacha
         └─ "media" → XChaCha20-Poly1305 per 1 MiB chunk,
                      AAD = "media:<blobId>:<index>:<isLast>"
```

- **The AAD binds each ciphertext to its id.** The server can't swap one note's ciphertext into another row. Chunk index plus a last-chunk flag detect reordering and truncation of media.
- **Request auth.** The client signs `METHOD\nPATH?QUERY\nTIMESTAMP\nSHA256(body)`. The Worker rejects bad signatures and timestamps more than 5 minutes off. Media uploads sign `UNSIGNED-PAYLOAD` so the Worker can stream to R2 without buffering. Tampering is still caught, because the body is AEAD ciphertext only the owner can open.
- **Primitives** come from the `@noble` / `@scure` libraries. The underlying constructions are peer-reviewed: HKDF (Krawczyk, CRYPTO 2010), Ed25519 (Bernstein et al., *J. Cryptographic Engineering* 2012), Poly1305 (Bernstein, FSE 2005), and ChaCha20-Poly1305 (RFC 8439). XChaCha20 is specified in an IRTF CFRG draft, not an RFC.

### Known limits

This code has **not been independently audited**. These trade-offs are worth knowing:

1. **The phrase is kept in `localStorage`**, readable by anyone with access to that browser profile, and there is no lock screen. Clearing site data without noting the phrase loses the vault. PrivacyNotes seals it under a PIN; the planned login should do the same.
2. **The server sees metadata:** how many items you have (folders count as items), their sizes, when they change, your IP, and your public key.
3. **Conflict resolution is last-writer-wins per item.** Editing the same note on two offline devices keeps the later save.
4. **Replay window.** A captured request can be replayed for up to 5 minutes. Writes are idempotent or last-writer-wins, so the effect is limited, but this is not a nonce-based scheme.
5. **Size limits.** Workers accept request bodies up to 100 MB on the Free and Pro plans. Uploads are capped at 95 MB, and video records at about 1.6 Mbit/s for at most 5 minutes (about 62 MB). Longer videos would need R2 multipart uploads.
6. **Text editing is plain text** (no rich-text/Markdown editor yet).
7. **Bulk edits are per item.** Renaming a tag or deleting a folder rewrites each affected item; an offline device that edits one of those items at the same time keeps whichever save is later.
8. **Calendar days are local dates.** A date you pick is stored as `YYYY-MM-DD` and stays on that day in any time zone; a journal entry's day follows the device's time zone.
9. **iOS** has no install prompt or Web Share Target for PWAs; install from Safari with Share → Add to Home Screen.
10. **AI sends plaintext to Cloudflare while it is on.** Audio and text go to Workers AI through `/api/ai/*`, unencrypted except by TLS. Cloudflare's [data usage page](https://developers.cloudflare.com/workers-ai/platform/data-usage/) says Workers AI keeps no content and does not train on it. That is the vendor's statement, not something this project can verify. AI Gateway, which logs by default, is not used. Results are encrypted on the device before they are synced.
11. **AI output can be wrong.** Transcripts of code‑mixed speech, translations and mood guesses are machine guesses. The mood estimate is labelled "AI", and the Ask tab says so under every answer. Counts and dates in answers come from the device, not the model.
12. **AI cost caps.** Anyone can create a key pair, so `/api/ai/*` is capped per account and per day (`AI_DAILY_*` in `wrangler.jsonc`). The D1 table `ai_usage` holds only day, public key, call count and audio seconds.

13. **Reminders tell the server when** (habits and tasks). For push, the server stores your push subscription, a random id per reminder, its minute of day, weekdays and time zone. It never gets the habit's name: the notification text comes from a list kept on the device in plain text (IndexedDB `seouk26-push`). Reminders for "N× a week" habits fire every day. The morning review is one more such id and time.
14. **Habit ticks merge per tick, notes do not.** Ticks on two offline devices are combined; editing the same habit's settings on two offline devices keeps the later save.
15. **Speaking stats count words per minute only.** Whisper tends to drop "um" and "like", so filler words are not counted. *Suggest step headlines* sends the habit's name, minutes and your context text to Workers AI.
16. **Automatic summaries send entries without a tap.** While AI is on, opening Ask → Overview can send that period's numbers and up to 16 entries (700 characters each) to Workers AI, at most 12 times a day per device. Turn AI off to stop it. The summary may cite the wrong entry; the device removes a citation unless that sentence shares a word with that entry, which catches most but not all mistakes.
17. **A share link is only as private as the link.** Anyone who has the full link can open that entry, and can save or forward what they see; turning the link off stops new views but can't take back a copy. Without *Show preview*, the server stores ciphertext and the kind of entry, and link-preview tags say only "A journal entry on seouk26". With it, the first line, an excerpt and the video thumbnail are public to anyone with the link and stored unencrypted. Link pages are excluded from Cloudflare Access (the `/s/*` and `/api/s/*` paths, plus the app's script files under `/assets/*`), and they ask search engines not to index them. The visitor's browser downloads the whole recording before it plays.

## Design tokens

`src/design/tokens.json` is the single source. It has three layers:

- `core`: fonts, type scale, spacing, radii, layout sizes, motion.
- `themes.light-plus` / `themes.dark-plus`: **workbench** colours (titleBar, activityBar, sideBar, tab, statusBar, list, button, input…) and **syntax** colours (keyword `#0000FF`, string `#A31515`, comment `#008000`, type `#267F99`, number `#098658`, control `#AF00DB`…) taken from VS Code's Default Light+ and Dark+.
- `semantic`: app roles that reference the theme, e.g. `kind.voice → {syn:type}`, `text.date → {syn:number}`, `waveform.played → {syn:type}`, `bg.status → {wb:statusBar.background}`.

`npm run tokens` generates `src/design/tokens.css`. Light+ is the default, Dark+ follows `prefers-color-scheme`, and both can be forced via `data-theme`. Components use **only** semantic variables, so a new theme (e.g. Solarized, Monokai) is one more block in the JSON. The build fails if a semantic reference is missing from any theme.

## Run it locally

```bash
npm install
npm run db:local            # create the local D1 schema
npm run preview             # build + wrangler dev → http://127.0.0.1:8787
# or, for hot reload: `npm run dev:api` in one terminal and `npm run dev` in another (http://localhost:5173)
npm test                    # crypto + request-signing unit tests
npm run test:e2e            # full browser run against :8787 (fake camera/mic)
```

## Deploy to your Cloudflare account

```bash
npx wrangler login
npx wrangler d1 create seouk26            # copy the database_id into wrangler.jsonc
npx wrangler r2 bucket create seouk26-media
npm run deploy                             # build, apply D1 migrations remotely, deploy the Worker
```

Optional: add a custom domain under **Workers & Pages → seouk26 → Settings → Domains & Routes**. `public/_headers` sets a strict CSP (`script-src 'self'`, no third-party origins) and allows camera/microphone for the app's own origin only.

To tune the limits, edit the `vars` in `wrangler.jsonc`: `MEDIA_QUOTA_BYTES` is per account (default 1 GiB) and `MAX_BLOB_BYTES` is per upload.

## Layout

```
worker/            Hono API: signed-request auth, notes sync (D1), media (R2), usage, erase account
migrations/        D1 schema
public/            manifest.webmanifest, icons, _headers (CSP), theme boot
scripts/           build-tokens.mjs (tokens.json → CSS), build-sw.mjs (service worker), make-icons.cjs
src/crypto/        keys.ts (phrase → keys), seal.ts (notes), media.ts (chunked media)
src/lib/           store.ts (offline-first sync), api.ts (signed fetch), recorder.ts, router.ts, ui.ts (toasts, PWA install)
src/components/    Shell, Feed, EntryCard, Composer, VoiceNote, VideoRecorder, VideoMedia, ItemDetail, Lists, Settings, Palette
src/design/        tokens.json → tokens.css
docs/DESIGN.md     which app each feature follows, and the token mapping
tests/             unit tests (vitest) and the end-to-end browser test
```

## License

AGPL-3.0-or-later, the same as PrivacyNotes. See [CREDITS.md](CREDITS.md).
