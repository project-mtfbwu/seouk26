# Hushnote

Notes, tasks, a journal, **WhatsApp-style voice notes** and **video journals**, encrypted on your device and synced through **your own Cloudflare account**.

It follows the PrivacyNotes model, rebuilt Cloudflare-native:

| | PrivacyNotes (original) | Hushnote |
|---|---|---|
| Identity | BIP-39 phrase → Ed25519 key | same |
| Encryption | XChaCha20-Poly1305, on device | same; media is encrypted in 1 MiB chunks |
| Sync backend | Supabase | **Workers + D1** (rows) + **R2** (media) |
| Auth | Supabase session | **Every request is Ed25519-signed**; no sessions, no passwords |
| Client | React + Tauri | React 19 + Vite (web/PWA-ready) |
| Extras | | **Hold-to-record voice notes**, **video journals**, VS Code **Light+/Dark+ design tokens** |

<p>
<img src="docs/screenshots/journal-light.png" width="49%" alt="Journal in Light+">
<img src="docs/screenshots/journal-dark.png" width="49%" alt="Journal in Dark+">
</p>
<p>
<img src="docs/screenshots/hold-to-record.png" width="49%" alt="Hold-to-record voice note">
<img src="docs/screenshots/tasks.png" width="49%" alt="Task list">
</p>
<img src="docs/screenshots/mobile.png" width="260" alt="Mobile layout">

## Features

- **Journal as a chat with yourself.** Type, hold the mic, or tap the camera. Each item becomes its own encrypted entry, grouped by day with sticky date chips.
- **Voice notes (WhatsApp-style).** Hold to record and release to send. Slide **←** to cancel. Slide **↑** to lock for hands-free recording, then tap send. Includes a live level meter, waveform playback with tap/drag to seek, 1× / 1.5× / 2× speed, and one clip playing at a time. Keyboard: Enter/Space on the mic starts a locked recording.
- **Video journals.** Full-screen recorder with front/back camera, a 5-minute cap, a review step (retake or save), and an encrypted poster frame. Playback decrypts inline.
- **Notes and task lists**, with stars, tags, trash/restore, delete forever (which also erases the media), mood on journal entries, and local full-text search over decrypted data.
- **VS Code-style workbench.** Activity bar, sidebar with collapsible sections, tabs, breadcrumbs, status bar (sync state, E2EE, theme, account id), and a command palette (`Ctrl/Cmd+P`; `Ctrl+Shift+P` or `>` for commands). On phones it becomes two panes with a bottom bar.
- **Offline-first.** IndexedDB caches the same ciphertext the server holds. Edits and recordings queue while offline and upload when back online.

## What Cloudflare stores

D1, one row per item:

```json
{ "id": "n6v1e2…", "user_pubkey": "d22ac1…", "ciphertext": "zakAYZK4uOn5…", "nonce": "TwChBfhv…", "deleted": 0, "updated_at": 1796925032768 }
```

R2 holds objects named `<pubkey>/<random id>`, each an `HNM1` container of XChaCha20-Poly1305 chunks. Note type, title, body, tags, tasks, mood, attachment list, durations, waveforms and video posters are **all inside the ciphertext**.

The test suite checks this: after a full run it searches the local D1 and R2 state for every string it typed and for WebM/MP4 signatures, and finds none.

## Cryptography

```
phrase (BIP-39)
 └─ seed = PBKDF2-HMAC-SHA512(phrase, "mnemonic", 2048)               BIP-39
     └─ HKDF-SHA256(seed, salt="hushnote/v1", info=…)                 RFC 5869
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

1. **"Stay unlocked on this device"** keeps the phrase in `localStorage`, readable by anyone with access to that browser profile. By default it is kept only in `sessionStorage` and is gone when the tab closes. PrivacyNotes seals it under a PIN; that is a sensible next step here.
2. **The server sees metadata:** how many items you have, their sizes, when they change, your IP, and your public key.
3. **Conflict resolution is last-writer-wins per item.** Editing the same note on two offline devices keeps the later save.
4. **Replay window.** A captured request can be replayed for up to 5 minutes. Writes are idempotent or last-writer-wins, so the effect is limited, but this is not a nonce-based scheme.
5. **Size limits.** Workers accept request bodies up to 100 MB on the Free and Pro plans. Uploads are capped at 95 MB, and video records at about 1.6 Mbit/s for at most 5 minutes (about 62 MB). Longer videos would need R2 multipart uploads.
6. **Text editing is plain text** (no rich-text/Markdown editor yet).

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
npx wrangler d1 create hushnote            # copy the database_id into wrangler.jsonc
npx wrangler r2 bucket create hushnote-media
npm run deploy                             # build, apply D1 migrations remotely, deploy the Worker
```

Optional: add a custom domain under **Workers & Pages → hushnote → Settings → Domains & Routes**. `public/_headers` sets a strict CSP (`script-src 'self'`, no third-party origins) and allows camera/microphone for the app's own origin only.

To tune the limits, edit the `vars` in `wrangler.jsonc`: `MEDIA_QUOTA_BYTES` is per account (default 1 GiB) and `MAX_BLOB_BYTES` is per upload.

## Layout

```
worker/            Hono API: signed-request auth, notes sync (D1), media (R2), usage, erase account
migrations/        D1 schema
src/crypto/        keys.ts (phrase → keys), seal.ts (notes), media.ts (chunked media)
src/lib/           store.ts (offline-first sync), api.ts (signed fetch), recorder.ts (MediaRecorder)
src/components/    Workbench, Sidebar, Editor, Journal, Composer (hold-to-record), VoiceBubble, VideoRecorder, …
src/design/        tokens.json → tokens.css
tests/             unit tests (vitest) and the end-to-end browser test
```

## License

AGPL-3.0-or-later, the same as PrivacyNotes. See [CREDITS.md](CREDITS.md).
