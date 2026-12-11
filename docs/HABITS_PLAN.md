# seouk26: Lag check + Habits plan (logic before code)

Status: **built and deployed 11 Dec 2026** (phases H0–H5). Decisions taken: real Web Push; the minimum version counts as done and bad days are counted; *My day ends at* is a setting; Speaking practice is 6 × 5 min; a separate HabitStack tab that also shows on the Calendar; starter habits plus Duplicate. HabitStack is a to‑do checklist in stack order, not an hour grid.

---

## Part 1: Lag check

### How I measured
- A phone-sized test browser (iPhone 13 size), with the CPU slowed **4×** so it behaves like a mid-range phone.
- I recorded every **"long task"**: a moment where the app freezes for more than 50 ms. Freezes over ~100 ms are what you feel as lag.
- Two vault sizes: **20 items** (close to yours today) and **2,000 items** (a year or two of heavy use).

### Results (freezes in ms, each number is one freeze)

| Action | 20 items | 2,000 items |
|---|---|---|
| Opening the app (cold) | 86, 97, 64 | 80, **428**, 171 |
| Typing in the composer / in a note | none | none |
| Posting an entry | none | **138**, 58 |
| Switch to Ask tab | **130**, 51, 51 | **204, 190** |
| Switch to Calendar | none | 67, **111** |
| Switch to Tasks | none | 89, **296**, 71 |
| Switch to Journal | none | **104, 145**, 51 |
| Typing "dentist" in Search | 90 | **14 freezes, 56–336** (one per key) |
| Scrolling the journal | none | **131, 157**, 52 |
| Opening an item | none | 91 |

**Today, with your data size, only the Ask tab stutters noticeably.** It gets clearly worse as the vault grows, and habits will add more rows, so this should be fixed **before** habits are built.

### Causes and fixes

| Problem | Cause (found in code) | Fix |
|---|---|---|
| Search freezes on every key | Each keystroke re-draws up to 60 result cards | Draw results after typing settles (React `useDeferredValue`), show 15 first, rest on scroll |
| Slow cold start | All rows are decrypted in one go before anything shows | Decrypt the newest ~50 first and show the screen, then decrypt the rest in small idle-time chunks |
| Ask tab freeze | The insight cards each recount all journal days separately, and all render at once | Count once, share the result, cache it until data changes; draw the cards one frame after the chat |
| Tasks tab freeze | Every list and every task is drawn at once | Same incremental loading the Journal already uses |
| Journal / scroll freezes | 60 cards are drawn per step | 20 per step, plus `content-visibility: auto` so off-screen cards cost nothing |
| Post entry | Whole list is re-sorted and redrawn | Insert the new entry at the top instead of re-sorting |

**Target to pass:** at 2,000 items, 4× slower CPU, no freeze over **100 ms** on tab switches, search typing or scrolling, and none over **200 ms** at start-up.

---

## Part 2: Habits

### What you asked for (my reading)
1. A habit that repeats on a schedule (daily, certain days, X times a week), with a time you choose.
2. Each habit is split into small steps (like your speaking table: 6 steps × 5 min).
3. AI writes only the **step headlines**; you do the actual practice yourself.
4. You just tick ✅ each step. Everything is recorded so you can look back.
5. Start small and grow (the "1% better" idea), and chain habits together (habit stacking), e.g. meditation → speaking practice.

### What the evidence says (and what it doesn't)

| Idea | Status | What it means for the design |
|---|---|---|
| "After X, I will do Y" plans (habit stacking) | **Peer reviewed.** Plans with a concrete trigger raise follow-through; meta-analysis of 94 studies found a medium-to-large effect (Gollwitzer, 1999; Gollwitzer & Sheeran, 2006) | Every habit gets an **"After…"** field: another habit or an everyday moment ("after morning tea") |
| Habits form from repeating in the same context | **Peer reviewed** (Wood & Neal, 2007; Gardner, Lally & Wardle, 2012) | Same time + same trigger each day matters more than doing a lot |
| How long it takes | **Peer reviewed.** Median **66 days**, range 18–254, varies a lot by person and habit (Lally et al., 2010) | Show "day 12 of ~66", never promise "21 days" |
| Missing one day | **Peer reviewed.** Missing a single day did not materially hurt habit formation (Lally et al., 2010) | Show "never miss twice"; one miss shouldn't feel like losing everything |
| Tracking progress | **Peer reviewed.** Monitoring progress improves goal attainment, more so when it is recorded (Harkin et al., 2016) | The ✅ log and history grid are the core, not decoration |
| Broken streaks | **Peer reviewed.** Breaking a streak can reduce later effort (Silverman & Barasch, 2023) | Allow planned skips (sick, travel) that don't break the streak |
| Fresh starts | **Peer reviewed.** People start goals more after "temporal landmarks" like a new week/month (Dai, Milkman & Riis, 2014) | Offer "restart Monday" after a bad week instead of a guilt screen |
| "1% better every day", "2-minute rule" | **Not peer reviewed** (Atomic Habits, a popular book). 1.01³⁶⁵ ≈ 37.8 is arithmetic, not evidence | Used as a design idea only (start tiny, grow slowly), labelled as such |

### "GOAT app" to copy per part

| Part | App to copy the behaviour from | What we take |
|---|---|---|
| Habit list + history grid | Streaks (iOS), GitHub contributions | Big round tick per habit, year grid of done days |
| Repeat rules | Apple Reminders / Google Calendar | "Every day / weekdays / Mon-Wed-Fri / 3× a week / every 2 days" + time picker |
| Steps as a routine | Fabulous | Habit = list of steps, "Start session" plays them one by one |
| Step timer | Insight Timer / Headspace | Calm countdown, soft chime at the end, auto-ticks the step |
| Partial completion | Apple Fitness rings | Ring fills as steps get ticked |
| Missed day / skip | Duolingo streak freeze | Planned skips don't break the streak |
| Recording a practice | WhatsApp voice notes (already in seouk26) | "Record" step opens the existing recorder |

### How it would work for you

**Speaking practice** (from your screenshot):

```
Speaking practice              daily · 7:30 am · after: Meditation
◯ Observe and analyse an everyday experience      5 min  [timer]
◯ Read natural English conversations              5 min  [timer]
◯ Practise reusable expressions                   5 min  [timer]
◯ Practise business communication situations      5 min  [timer]
◯ Pronunciation and neutral delivery              5 min  [timer]
◯ Record yourself speaking spontaneously          5 min  [record]
Minimum on a bad day: "Record 1 minute"            ← still counts as showing up
```

**Meditation:** e.g. Settle 2 min → Breathing 6 min → Close 2 min, with "after: wake up".

When you finish Meditation, the app immediately shows **"Next: Speaking practice"**. That's the stack.

### Data design (checked against the current code, not assumed)

What I checked in the code:
- Everything is stored as encrypted rows (`notes` table); the server can't read them.
- Sync rule today: **per row, the newer save wins** (`worker/index.ts`, `store.ts`). So if two devices tick different steps in the same row while offline, one tick would be lost.
- At start-up every row is decrypted, so **more rows = slower start**.

Decisions:

| Decision | Why |
|---|---|
| **Habit** = a new encrypted item type (`kind: 'habit'`), holding title, schedule, time, "after…", steps, minimum version, paused/archived | Same encryption and sync as notes; server sees nothing new |
| **Log** = one encrypted row **per habit per month**, holding each day's ticks with a time per tick | 3 habits × 12 = 36 rows a year instead of ~1,100 daily rows, so start-up stays fast |
| Log row id is derived from a secret key + habit + month | Both devices write to the same row without the server learning which habit or month it is |
| **Merge ticks instead of "newest wins"** for log rows: when a device pulls a log row, it combines both sides' ticks (latest time per step wins) | Ticks from your phone and laptop both survive, even offline |
| Days stored as your **local date** ("2026-12-11"), not a timestamp | Travel/time zones don't move a tick to the wrong day |
| Each log keeps a **copy of the step names** that day | If you rename or change steps later, old history still reads correctly |
| Streaks and stats computed **on the device** | Same as Ask today; the AI never counts |

Rules:
- **Done day** = all steps ticked **or** the minimum version ticked. Otherwise **partial** (ring shows how many minutes you did).
- **Skip** (with a reason: sick, travel, rest) = doesn't count, doesn't break the streak.
- Streaks count **only scheduled days**. For "3× a week" habits, the streak is counted in weeks.
- **Growing 1%:** after 2 full weeks at ≥ 80%, the app *suggests* (never forces) one small step up: +1 min, or a new step. You accept or ignore it.

### AI: step headlines only
- You type: "Speaking practice, 15 min, calm voice and business conversations".
- AI (Llama 3.3 on Cloudflare, same as translation) returns **up to 6 short headlines with minutes that add up to your total**. No content, no scripts.
- You edit, reorder or delete before saving.
- Works without AI too: built-in templates (Speaking, Meditation, Reading, Exercise) you can start from.
- Only the habit title + your short description are sent, and only when AI is on and you tap **"Suggest steps"**.

### Traceability (what you'll be able to see)
- Per habit: year grid, current/best streak, last 30 days %, total minutes.
- Per step: which step you skip most (tells you what to shorten or change).
- In Calendar: a small habit mark on each day.
- In Ask: "How consistent was I with speaking practice this month?" → counted on device, AI only words it.
- For "Record" steps: the recording is saved as a journal voice note tagged `#speaking`; its transcript gives **words per minute** and speaking time per day, so you can watch them change over weeks.

### Gaps found and how to solve them

| # | Gap | Solution |
|---|---|---|
| 1 | **Reminders.** A web app (PWA) can't schedule a phone notification by itself. iPhone only allows notifications for web apps **added to the home screen** (iOS 16.4+) | **A (no server):** "Add to calendar" makes a repeating calendar event with an alert, created on your phone; the server learns nothing. **B (real push):** a Cloudflare scheduled job sends a push at your times; the server would then know *when* you have reminders (not what they're for). Recommend A first, B later if wanted |
| 2 | Two devices ticking offline (newer save wins today) | Merge ticks for log rows (above) |
| 3 | More rows → slower start | Monthly log rows + lag fixes in Phase H0 |
| 4 | Timers while the phone is locked: iPhone pauses web apps in the background | Timer stores its **end time**, not a running count, so it's correct when you come back; keep screen awake during a session where the browser allows it |
| 5 | Changing steps later breaks old history | Step names copied into each day's log |
| 6 | AI step minutes may not add up, or be off-topic | Check the sum on the device, fix rounding, always editable; I'll test 10 sample habits before shipping |
| 7 | Filler words ("um", "like") for speaking practice | Whisper tends to clean these out of transcripts, so filler counts would be unreliable. I'd show words per minute and speaking time only, and say why |
| 8 | Your screenshot totals **30 min** (6 × 5), but you said **15 min daily** | Needs your choice (question 4 below) |
| 9 | Late nights: ticking at 1 am counts for which day? | Setting "my day ends at" (e.g. 4 am) |
| 10 | Server can see *when* rows change (already a known limit) | Unchanged; noted in README |

### Build phases (same loop: plan → code → test → fix → ship)

| Phase | What | Pass checks |
|---|---|---|
| **H0** | Lag fixes from Part 1 | Targets in Part 1 met at 2,000 items |
| **H1** | Habits core: create/edit habit (repeat, time, steps, minimum version, templates), Today checklist, tick, skip, monthly logs with merge, history grid + stats | Two offline devices tick different steps → both survive; streak/skip rules unit-tested with hand-counted fixtures; no plaintext on server |
| **H2** | Session player: step-by-step mode, timers, Record step → voice journal, words-per-minute | Timer correct after locking the phone; recording appears in Journal and in the habit's day |
| **H3** | Stacking ("after…", "Next:" prompt), AI step headlines, "grow 1%" suggestions | AI minutes always sum to the target on 10 test habits; works with AI off |
| **H4** | Reminders: "Add to calendar" (+ push if you choose it) | Event repeats correctly in Apple and Google Calendar |
| **H5** | Calendar marks, Ask habit facts, search | Ask's habit numbers match the device count exactly |

### Questions for you before I build

1. **Reminders:** calendar-event reminders only (private), or also real push notifications (server knows the times)?
2. **What counts as "done"?** All steps, or is the minimum version ("record 1 minute") enough to keep the streak?
3. **When does your day end?** Midnight, or later (e.g. 4 am)?
4. **Speaking practice length:** 15 min (6 steps × 2.5 min, or 3 steps a day rotating through the 6), or the full 30 min from the screenshot?
5. **Where should habits live?** A new **Habits** tab, or inside Today/Tasks?
6. Should I pre-create **Speaking practice** and **Meditation** for you, stacked Meditation → Speaking?

---

### References (peer reviewed unless marked)
- Gollwitzer, P. M. (1999). Implementation intentions: Strong effects of simple plans. *American Psychologist*, 54(7), 493–503.
- Gollwitzer, P. M., & Sheeran, P. (2006). Implementation intentions and goal achievement: A meta-analysis of effects and processes. *Advances in Experimental Social Psychology*, 38, 69–119.
- Lally, P., van Jaarsveld, C. H. M., Potts, H. W. W., & Wardle, J. (2010). How are habits formed: Modelling habit formation in the real world. *European Journal of Social Psychology*, 40(6), 998–1009.
- Wood, W., & Neal, D. T. (2007). A new look at habits and the habit–goal interface. *Psychological Review*, 114(4), 843–863.
- Gardner, B., Lally, P., & Wardle, J. (2012). Making health habitual: The psychology of 'habit-formation' and general practice. *British Journal of General Practice*, 62(605), 664–666.
- Harkin, B., et al. (2016). Does monitoring goal progress promote goal attainment? A meta-analysis of the experimental evidence. *Psychological Bulletin*, 142(2), 198–229.
- Silverman, J., & Barasch, A. (2023). On or off track: How (broken) streaks affect consumer decisions. *Journal of Consumer Research*, 49(6), 1095–1117.
- Dai, H., Milkman, K. L., & Riis, J. (2014). The fresh start effect: Temporal landmarks motivate aspirational behavior. *Management Science*, 60(10), 2563–2582.
- *Not peer reviewed:* Clear, J. (2018). *Atomic Habits*. Avery. Lag measurements and model choices are my own tests.
