# AI uplift: build plan (approved answers, 11 Dec 2026)

Your answers:
- **Languages:** English, Tamil‑English, Hindi‑English, Bengali‑English, translated into **English**.
- **Processing:** Cloudflare Workers AI. Whisper for speech.
- **Settings:** an *Auto‑transcribe* switch, plus a show/hide‑transcripts button on each page.
- **Plan:** Workers Paid.

## Decisions taken from tests (11 Dec, made‑up audio and text only)

| Choice | Picked | Why (measured) |
|---|---|---|
| Speech → text | `@cf/openai/whisper-large-v3-turbo`, VAD on | WebM/Opus and MP4/AAC both work. Spanish detected correctly. |
| Long audio | Phone decodes, cuts **15 s pieces** at the quietest point, 8‑bit µ‑law WAV 16 kHz, all sent in parallel | 4 min 41 s clip: one request **44 s** → 15 s pieces **8.2 s**. µ‑law accepted; half the upload of 16‑bit. |
| Translation + mood | `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, one call returns `{lang, english, mood}` | Only model that got all 5 mixed‑language samples right. Mistral Small reversed meanings twice; M2M‑100 left romanized text untranslated. |
| Sentiment | Same Llama call, 1–5 scale | DistilBERT‑SST2 is English‑only and binary. |
| Embeddings | `@cf/baai/bge-m3`, int8, **on device only** | Multilingual (EN vs ES question 0.92). 2k items 3.9 ms. |
| Chat | Llama 3.3 70B, streamed | First byte 0.28 s. More accurate than the faster models on code‑mixed text. |

## Abuse / cost guard (new D1 table, counters only, never content)
Anyone can create a key pair, so `/api/ai/*` is rate‑limited:
- per key per day: `AI_DAILY_CALLS_PER_KEY` (800) and `AI_DAILY_AUDIO_MIN_PER_KEY` (240);
- whole app per day: `AI_DAILY_CALLS_TOTAL` (4000).

All are configurable in `wrangler.jsonc`.

## Acceptance checks
**A Foundation**
1. With AI off, no `/api/ai` request is ever made.
2. `/api/ai/*` rejects unsigned requests (401).
3. Over‑limit requests get 429.
4. A D1 scan after the full AI flow finds no plaintext.

**B Transcripts**
1. The English clip (WebM and MP4) is transcribed in the background.
2. The text appears under the bubble.
3. Show/hide from the page header persists.
4. Tapping a sentence seeks the audio there.
5. A long clip is chunked.
6. Search finds spoken words.
7. With auto off, a *Transcribe* button appears; with auto on, existing notes are backfilled.

**C Translate**
1. Hinglish text → English, with *See translation* toggling it.
2. English text shows no translate link.
3. The translation syncs to device 2.

**D Insights**
1. Week, streak, 12‑week grid, mood and Today numbers equal hand‑counted seed data exactly.
2. Reminders set `doneAt` when ticked.

**E Semantic**
1. "health appointment" finds the "dentist" entry with no shared words.
2. Vectors are never in D1 or R2.

**F Ask**
1. Suggestion chips answer from local facts.
2. The streamed answer cites entries as chips that open the item.
3. AI off → local cards still work, with no network call.

**G Hardening**
1. All earlier tests stay green.
2. a11y passes with 0 serious issues.
3. 2k‑item timings hold.
4. Live smoke test passes.
