# Community: plan and gaps (not built yet)

Status: plan only. Nothing here is built. Written 18 Dec 2026.

## What exists today (checked in the live database, read-only)

| | Count |
|---|---|
| Approved members | 2 |
| Journals (key pairs with data) | 4 |
| Saved sign-ins (accounts) | 3 |
| Share links | 1 |

- Every journal, habit and habit log is encrypted on the device (XChaCha20-Poly1305). The server stores only ciphertext under the person's Ed25519 public key.
- There is **no profile, no name, no photo and no handle**. People are known to the server only by e-mail (members, sessions) and public key (notes). The two are deliberately not linked in one table.
- Sharing today: one-off share links (key after the #) and share cards. No group key, no follower list, no comments.
- Web Push reminders exist (can carry "X boosted you" later).
- Ask/Overview: the device decrypts entries and sends the picked ones to Workers AI.

## The big gap: privacy vs community

The server can't read anyone's journal, so it can't show it to friends either. A community needs something people **choose** to share. Two ways:

| | A. Circles (recommended) | B. Open community |
|---|---|---|
| What | Small invite-only groups (e.g. up to 50) | One public feed for all members |
| Privacy | Circle posts are encrypted with a circle key that only members hold; the server still can't read them | Server can read shared posts |
| Adding people | By @handle or invite link | Follow anyone |
| Fits seouk26's promise | Yes | Breaks it |
| Work | More (keys per member, key change when someone leaves) | Less |

Recommendation: **A, Circles**. "Follow" inside a circle works like Strava's feed, but only people you let in can see it.

## Phases

### C0. Profile
- @handle (unique, chosen; the only id others see; e-mail never shown).
- Name, photo (cropped and shrunk on the device), short bio, "what I'm working on".
- About: age range (not birth date), pronouns or sex (optional), city (never exact location).
- Each field: Only me / My circles. Default Only me, except handle and name.
- Stored encrypted; a copy is shared to each circle you're in.

### C1. Circles and keys
- Each person gets an X25519 key pair for sharing (separate from the signing key).
- Create a circle; invite by @handle or a one-time invite link; accept or decline.
- Circle key is sealed separately for each member. Leave or remove → new key for future posts.
- Owner can remove; anyone can leave or block someone.

### C2. Circle feed
- **Check-ins**: per habit, a switch "Share check-ins with …". Ticking a habit done posts "Meditation · 15 min · day 12". Off by default.
- **Posts**: share a journal entry, note, voice or video on purpose (never automatic).
- **Boost** (one tap, like kudos) and **comments**. Push notification: "Sam boosted your check-in".
- Feed refreshes on open and on pull; no live connection needed at this size.

### C3. Group habits (community, not solo achievement)
- Start a shared routine from a HabitStack habit; members join and it's copied into their own habits.
- Group numbers, not leaderboards: "4 of 5 showed up today", "circle streak 9 days", "together: 6 h this week".
- Gentle nudges: "2 people haven't checked in yet" (to the circle, no names unless they choose).

### C4. Circle Ask
- Same two parts as personal Ask:
  - **Overview** (auto narrator): "This week the circle met its goal 5 of 7 days. Sam is on a 12-day roll."
  - **Chat**: "who kept up meditation this month?", "how are we doing vs last week?"
- Uses only what's shared to the circle, decrypted on your device, like personal Ask.

### C5. Safety and finish
- Block, leave, remove, report to the app owner.
- Delete everything I shared; export.
- Tests (privacy: a non-member can't read a circle; a removed member can't read new posts), UX pass, deploy.

## Other gaps found
1. **No identity layer**: need handles before anything else.
2. **ASL is sensitive personal data**: age range not birth date, city not location, all optional, hidden by default.
3. **Key change on leave**: someone removed keeps what they already saw (true for every app); only new posts are protected.
4. **Photos and video in circles**: reuse the encrypted media upload, sealed under the circle key.
5. **Who can join**: the app is invite-only, so circles are only among approved members. Inviting someone new = they request access first.
6. **Cost**: small. Posts are a few KB; media reuses R2. At 2 members, negligible.

## Evidence (peer reviewed)
- Friends together do better: people who joined a weight-loss programme with friends, plus social support, were more likely to finish (95% vs 76%) and to keep the weight off 6 months later (66% vs 24%) than those who joined alone with no support. Wing & Jeffery, *J Consult Clin Psychol* 1999;67(1):132–138.
- Tracking progress helps reach goals, more so when progress is reported publicly or physically recorded. Harkin et al., meta-analysis of 138 studies, *Psychological Bulletin* 2016;142(2):198–229.
- Caveat: in one randomised trial, competitive peer groups raised exercise more than purely supportive ones. Zhang et al., *Preventive Medicine Reports* 2016;4:453–458. Group goals ("circle streak") keep some friendly pressure without ranking people.
- Habits take time: median 66 days to plateau in automaticity, wide range 18–254. Lally et al., *Eur J Soc Psychol* 2010;40(6):998–1009.
