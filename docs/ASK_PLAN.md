# Ask tab: Overview + separate Chat (plan, not built)

Status: **built and shipped** 11 Dec 2026. All five recommendations were accepted, plus the morning review notification (question 5).

## What exists today
- One screen mixes two jobs: four instant cards (this week, regularity, mood, today) sit above a chat box; asking a question replaces the cards with the conversation.
- Chat history lives only in memory: a reload loses it. The last 4 messages are sent as context.
- Numbers (counts, streaks, mood averages) are computed on the device; the model gets those numbers plus at most 8 entries and is told not to invent numbers.

## Your data (production, counts only — content is encrypted)
| What | Value |
|---|---|
| Vaults | 1 |
| Items (entries, notes, lists, habits, habit logs) | 10, all from 11 Dec |
| Recordings | 5 (6.5 MB) |
| AI calls today | 12 (27 s of audio) — AI is on |
| Devices with notifications on | 0 |

So there is about one day of data. The overview must read well with very little in it ("first entries"), and grow into weekly and monthly views.

## Test: an automatic weekly overview (made-up week, not your data)
Same facts and 5 entries sent to two Workers AI models, asking for a headline, 3–5 bullets and one suggestion.

| | Llama 3.3 70B (used now) | Llama 3.1 8B |
|---|---|---|
| Time | 3.8 s | 0.7 s |
| Cost per overview | 50 neurons ≈ $0.00055 | 6 neurons ≈ $0.00007 |
| Valid JSON | **No** (unquoted text) | Yes |
| Specific and accurate | More specific; **2 of 5 citations pointed at the wrong entry**; called the week "productive" | Vaguer, no citations; one filler bullet |

Pricing: $0.011 per 1,000 neurons (Cloudflare Workers AI pricing page). Even 5 overviews a day with the 70B model is about $0.08 a month.

What the test decides:
1. **Never trust model citations as-is.** Either check each [n] against the entry text on the device and drop the ones that don't match, or show "based on these entries" chips the device picks itself.
2. **Don't ask for JSON.** Ask for fixed plain-text sections and parse them; fall back to showing the plain text.
3. **Numbers stay on the device** (as now). The model writes words around them.
4. **Latency doesn't matter if it runs in the background**: the overview is shown from cache instantly and refreshed quietly.
5. Earlier tests (AI_PLAN.md) found only the 70B model kept the meaning of Hinglish/Tanglish/Benglish. The overview can feed it the English translations the app already stores, which may let the 8B model work, but that is untested on your languages.

## Proposed design
**Ask tab → two sub-tabs** under the header (X-style underline tabs): **Overview** and **Chat**.
The phone tab bar already has 7 icons; Material Design 3 recommends 3–5 bottom destinations, so an 8th tab is not proposed.

### Overview (default)
1. **AI summary card** — "This week" (switch: Today · This week · This month): a one-line headline, 3–5 bullets, one gentle suggestion. Footer: "Updated 12 min ago · from 9 entries · AI can be wrong" and a refresh button.
2. **Today** — habits left today (tickable), tasks due and overdue (tickable).
3. **Numbers** — entries and days written, mood line, habit consistency per habit, regularity grid (the current cards, tidied).
4. Each section has "Ask about this →", which opens Chat with that question.

**When it updates automatically**
- When you open Overview and something changed since the last summary, and the last one is at least 30 min old.
- At most 12 automatic runs a day per vault (on top of the existing AI caps).
- Shown instantly from the saved copy; a small "Updating…" appears while the new one is made.
- Saved as an **encrypted synced item**, so your phone and laptop share it instead of each paying for it.

### Chat (separate)
- Full-screen conversation like ChatGPT: suggested questions when empty, streamed answers, the entries used as tappable chips, Stop, New chat.
- The same rules as now: numbers from the device, at most 8 entries sent per answer.
- **Saved conversations** (encrypted, synced) with a list of past chats, or not saved — your choice (question 3).

## Privacy change to be aware of
Today the AI only reads your entries when you ask. Automatic overviews would send that period's entries (their English translations when available) to Workers AI each time one is made, without you tapping anything, but only while AI is on. Cloudflare says Workers AI keeps nothing; that is the vendor's statement, not something this project can verify.

## Open questions
1. Layout: Overview/Chat sub-tabs inside Ask (recommended), or a separate Chat tab.
2. Auto-update: on open when something changed, at most every 30 min (recommended), or once each morning, or only when you tap refresh.
3. Chat history: saved and synced, encrypted (recommended), or forgotten on reload.
4. Model for the overview: 70B in the background (recommended, best with mixed languages), or 8B (5× faster, cheaper, vaguer, untested on Hinglish).
5. Should a morning overview also arrive as a notification? (It would show only "Your morning overview is ready", never the content.)

## Build phases (after answers)
A. Split the screen: sub-tabs, Chat on its own; UX pass.
B. Overview data on the device: Today / Week / Month facts, per-habit consistency, "Ask about this".
C. AI summary: plain-text sections, citation check, cache as encrypted synced item, auto-update rules, caps.
D. Saved chats (if chosen).
E. Tests, UX and accessibility pass, lag check, deploy, report.

## Sources
- Cloudflare Workers AI pricing: https://developers.cloudflare.com/workers-ai/platform/pricing/
- Cloudflare Workers AI data usage: https://developers.cloudflare.com/workers-ai/platform/data-usage/
- Material Design 3, navigation bar (3–5 destinations): https://m3.material.io/components/navigation-bar/guidelines
- Model comparison and timings above: this project's own test on 11 Dec 2026 (not peer reviewed).
