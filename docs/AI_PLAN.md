# seouk26 — AI uplift plan

**Status:** built and shipped on 11 Dec 2026. Your answers to section 7: English, Tamil‑English, Hindi‑English and Bengali‑English, translated into English; Cloudflare Workers AI with Whisper; Auto‑transcribe switch plus a show/hide button on each page; Workers Paid. The build decisions and test results are in [plan/ai.md](plan/ai.md).
**Date:** 11 Dec 2026

Every statement below is marked as one of:
- ✅ **Checked**: I tested it or read it from your data or your Cloudflare account today.
- 📄 **Vendor doc**: Cloudflare's own documentation. Not independently verified.
- 🔶 **Assumption**: not verified. It is tested again during the build.

---

## 1. What you asked for → what it becomes

| You said | Feature | Model / "GOAT app" pattern |
|---|---|---|
| Translation of voice notes | **Translate** button under any voice note or text, result saved with the note | Telegram / Google Translate inline "Translate" |
| Transcribe | **Auto‑transcript** under every voice note and video, searchable | WhatsApp voice‑message transcripts |
| Sentiment analysis, if required | **Mood line**: your own mood emoji first, AI guess where you didn't pick one, clearly labelled "AI guess" | Daylio / Apple Journal mood charts |
| What did I do this week | **Week card**: entries, tasks done, places in time, short written summary | Apple Journal "this week" + ChatGPT summary |
| How regular was I | **Streak + heat‑map** of days you journaled | GitHub contribution graph / Streaks app |
| What I planned for the day | **Today card**: due reminders, dated notes, plans you wrote | Things / Todoist "Today" |
| Search overall, semantic, "what is going on" | **Ask tab**: one chat box. Answers cite the entries they came from (tap to open) | Perplexity / ChatGPT with source chips |

---

## 2. What I checked (facts)

### Your data
- ✅ Production holds **1 vault, 2 items, 2 media files** (20 KB and 2.8 MB), all created today between 04:17 and 04:58 UTC.
- ✅ **I cannot read any of it**, by design: it is encrypted with your key. I can see only counts, sizes and times. So I can't tell whether the 2.8 MB file is about 14 s of video or about 11 min of voice.
- ✅ What the app records today (code check):

| Data | What's stored |
|---|---|
| Voice | WebM/Opus (Chrome/Android) or MP4/AAC (iPhone), 32 kbps, max 15 min |
| Video | max 5 min, 1.6 Mbps |
| Each item has | kind, title, body, tags, folder, pinned/archived, `date`, `createdAt`, `updatedAt` |
| Journal | optional **self‑picked mood** (1–5) |
| Reminders | text, done, optional due date |
| Voice files | duration, waveform peaks. **No transcript, no language, no translation, no sentiment, no embedding.** |

### Your Cloudflare account
- ✅ Workers AI is available. There are 0 Vectorize indexes and no AI binding in the app yet.
- ✅ Test calls on **made-up** audio and text (none of yours). The made-up voices were generated with Cloudflare's text‑to‑speech.

| Test | Result |
|---|---|
| Whisper large‑v3‑turbo, 10 s WebM/Opus | ✅ correct text, 1.5–2.7 s |
| Same, MP4/AAC (iPhone format) | ✅ correct text, 0.9–1.5 s |
| Same, **4 min 41 s** WebM in one request | ✅ full 720‑word transcript with timestamps, but took **44 s** |
| Spanish clip, transcribe | ✅ correct, language detected as `es` |
| Spanish clip, Whisper "translate" mode | ❌ **returned Spanish, not English.** Whisper‑turbo can't be used to translate. |
| M2M‑100 text translation es→en, en→hi | ✅ works, 1–2.3 s. Hindi output is understandable but literal. |
| DistilBERT sentiment, "tired but happy" (English) | 81 % positive ✅ |
| DistilBERT, "a bit worried about the meeting" English vs Spanish | 99.7 % negative in English, only **67 %** in Spanish → **English‑only in practice** |
| BGE‑M3 embeddings | ✅ 1024 numbers per text, 0.4 s. English question vs. Spanish question similarity **0.92**, so it is multilingual. |
| Chat, Mistral Small 3.1 24B | first word in **0.34 s**, full answer 1.9 s, accurate to the facts given ✅ |
| Chat, Llama 3.3 70B fast | first word 0.28 s, total 3.8 s ✅ |
| Chat, Granite micro | fast (0.5 s) but drifted into inventing a plan detail ❌ |
| Gemma 4 / gpt‑oss | "thinking" models, 2.6–10 s, ❌ too slow for chat |
| Searching vectors on device | 2,000 items **3.9 ms**, 10,000 items **17.5 ms**, 50,000 items 83 ms (server CPU, 1‑byte numbers) |

### Cost
- 📄 Free allowance is **10,000 "neurons"/day**, shared by all models. Beyond that $0.011 per 1,000 neurons, which needs the Workers Paid plan. ([pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/))
- 📄 Whisper‑turbo ≈ 46.6 neurons per audio minute, so about **214 min of audio a day free** if nothing else uses the pool. (My arithmetic.)
- ✅ Embedding a paragraph measured **0.17 neurons**, and translating a sentence 1–2.7 neurons. Both are effectively free.

### Privacy
- 📄 Cloudflare says Workers AI **does not train on your content and keeps none of it** (zero retention), *unless* you turn on AI Gateway logging, which is on by default when Gateway is used. ([data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/)) So the plan **does not use AI Gateway**.
- 📄 iPhone Safari 26 has WebGPU on by default, so running models on the phone is technically possible later. ([status](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status))

---

## 3. Gaps, and the database decision for each

| # | Gap | Decision |
|---|---|---|
| G1 | **Plaintext must leave the device for any AI.** The server only ever sees ciphertext today. | AI is **opt‑in** (Settings → AI). When on, the phone sends audio or text straight to a signed `/ai/*` endpoint on your Worker. The Worker passes it to Workers AI and **stores nothing**. Results come back to the phone, are encrypted there, and sync like everything else. README "known limits" gets a new line. |
| G2 | **Nowhere to keep a transcript or translation.** | Add to each voice/video attachment, *inside the encrypted note*: `transcript {text, lang, segments, model, at}` and `translations {<lang>: text}`. **No D1 change**, because the server still sees one opaque blob per note. |
| G3 | **Nowhere to keep sentiment.** | Note‑level `aiMood {score 1–5, model, at}`, kept separate from your own `mood`. Your own pick always wins. |
| G4 | **Embeddings (for semantic search) are big and sensitive.** 1024 numbers per item, and research shows text can largely be reconstructed from them (Morris et al., EMNLP 2023). | **Never synced, never on the server.** Kept only in this device's local database, as 1‑byte numbers (1 KB per item). Each device rebuilds its own: 2,000 items ≈ 350 neurons, a few cents at most. **No Vectorize.** |
| G5 | **"What I completed this week" can't be answered.** Reminders have `done` but no *when*. | Add `doneAt` to reminders from now on. Older completed ones count as "done, date unknown". |
| G6 | **Only journals have mood**, and it's optional. | Sentiment for every journal entry and voice note: your emoji if set, otherwise the AI guess, marked as a guess. |
| G7 | **Your 2 existing recordings have no transcript.** | One‑time background **backfill** when you switch AI on. |
| G8 | **Search ignores spoken words.** | Search also covers transcript and translation text, keyword and semantic. |
| G9 | **Long audio is slow** (44 s for 4.7 min). | The phone cuts long recordings into ~30 s pieces and sends them in parallel. 🔶 Target under 10 s for 5 min; not yet measured. |
| G10 | **No job queue.** Offline or failed AI calls would be lost. | Small local queue in IndexedDB: retries when back online, survives closing the app. |
| G11 | **Free daily allowance.** | The Worker counts neurons per day and refuses politely near the limit, so there is never a surprise bill. 🔶 I don't know whether your account is on Free or Paid. |
| G12 | **Your languages are unknown.** | Question 1 in section 7. |
| G13 | **Video journals** | 🔶 Untested with Whisper. Plan: extract the audio track on the phone, then use the same pipeline. |

The D1 schema doesn't change. One new binding, `AI`, is added to `wrangler.jsonc`.

---

## 4. How the Ask tab answers (and why it won't make up numbers)

1. **Pick the question type on the phone** (instant): week summary · regularity · mood · today/plans · "find/what about X".
2. **Compute the facts on the phone** with plain code: counts, streaks, days missed, mood average, due items. These numbers are exact; **the AI never calculates them.** Language models get counting wrong (Ji et al., *ACM Computing Surveys* 2023).
3. **Find the relevant entries**: keyword search + semantic search, top 8 snippets.
4. Send **only those facts and snippets** to the chat model. It writes a short answer with dates, and each source shows as a tappable chip. This is "retrieval‑augmented generation" (Lewis et al., *NeurIPS* 2020). Keeping the context short also helps accuracy (Liu et al., "Lost in the Middle", *TACL* 2024).

Model: **Mistral Small 3.1** (fastest accurate in the tests), with Llama 3.3 70B as fallback.

---

## 5. Lag‑free design

| Moment | What you see | Time |
|---|---|---|
| Stop recording | Voice note appears instantly, as today | 0 ms wait |
| Seconds later | "Transcribing…" shimmer under the bubble, then the text fades in | ~1–3 s for short notes ✅; long notes 🔶 <10 s target |
| Tap Translate | Text swaps in place, then cached forever | ~1–2 s ✅, next time instant |
| Type in search | Keyword results instantly (as today, ~6 ms); semantic matches slide in after | ~0.4 s ✅ |
| Open Ask tab | Week/streak/mood/today cards from local data | <50 ms 🔶 |
| Ask a question | Answer starts streaming | ~0.3 s first word ✅ |
| Offline | Cards and keyword search still work; AI jobs wait in the queue | — |

All heavy work runs off the main screen thread (a Web Worker does vector search), so scrolling never stutters. 🔶 Phones are slower than the test server; I expect 2–4× the vector‑search times above, which is still under 70 ms for 10,000 items.

---

## 6. Build phases (same loop as last time: plan → code → test → fix → ship, per phase)

| Phase | Delivers | Done when |
|---|---|---|
| **A. Foundation** | AI on/off in Settings with plain‑language consent; signed `/ai/*` endpoints; daily neuron counter; local job queue; new fields (`transcript`, `translations`, `aiMood`, `doneAt`) | Server stores zero plaintext (scan test); queue survives reload and offline |
| **B. Transcripts** | Auto‑transcribe voice and video in the background; text under the bubble; tap a word to jump the audio there; backfill | Made‑up EN + ES clips transcribe on Chrome and iPhone formats; long clip under target |
| **C. Translate** | Translate button; target language in Settings; cached per language | Round‑trip test; cached result syncs to second device |
| **D. Insights (no AI)** | Ask tab home: Week card, streak heat‑map, mood line, Today card | Numbers match hand‑counted test data exactly |
| **E. Semantic search** | Local embeddings, hybrid results in Search and Ask | Finds "dentist" when asked "health appointments"; 10k items under budget |
| **F. Ask chat** | Chat box, question router, streaming answer, source chips | 20 scripted questions: every number correct, every claim cites an entry |
| **G. Hardening** | Speed with 2,000 items, offline, a11y scan, README limits | All previous tests still green; deploy |

---

## 7. Decisions I need from you

1. **Languages.** Which languages do you speak or record in, and which language should translations go *into*? (M2M‑100 covers 100 languages. For Indian languages the IndicTrans2 model is also on your account.)
2. **Is it OK that, with AI switched on, audio and text are sent to Cloudflare Workers AI** to be processed and not stored? The alternative is on‑phone models: fully private, but large downloads and slower. I'd suggest cloud now, on‑device as a later option.
3. **Auto‑transcribe every voice note**, or only when you tap "Transcribe"?
4. **Free plan limit OK** (about 3.5 h of audio a day), or are you on / moving to Workers Paid?

---

## References (peer‑reviewed unless marked)
- Radford et al., "Robust Speech Recognition via Large‑Scale Weak Supervision" (Whisper), *ICML* 2023.
- Fan et al., "Beyond English‑Centric Multilingual Machine Translation" (M2M‑100), *JMLR* 22, 2021.
- Socher et al., "Recursive Deep Models for Semantic Compositionality Over a Sentiment Treebank" (SST‑2), *EMNLP* 2013.
- Sanh et al., "DistilBERT" (2019): NeurIPS workshop paper, **not** full peer review.
- Chen et al., "M3‑Embedding" (BGE‑M3), *Findings of ACL* 2024.
- Morris et al., "Text Embeddings Reveal (Almost) As Much As Text", *EMNLP* 2023.
- Lewis et al., "Retrieval‑Augmented Generation for Knowledge‑Intensive NLP Tasks", *NeurIPS* 2020.
- Liu et al., "Lost in the Middle: How Language Models Use Long Contexts", *TACL* 2024.
- Ji et al., "Survey of Hallucination in Natural Language Generation", *ACM Computing Surveys* 2023.
- Mistral Small 3.1, Llama 3.3, Whisper‑turbo speeds and prices: vendor docs and my own tests, **not** peer reviewed.
