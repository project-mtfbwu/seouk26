# Track: Fast input for notes and tasks

Logged 17 Dec 2026. Status: planned, not built.

The goal is how things go **in** and how they **get organized**, not new features.
The rule is the owner's two-step test: if it takes more than two steps, it won't be used.

## What we do today (checked in the code)

| | seouk26 now | Where |
|---|---|---|
| New note | A separate **Title** box, then the body | `src/components/ItemDetail.tsx` (Title placeholder) |
| Tags in a note | `#tag` and `#parent/child` typed in the text already work, as in Bear | `src/lib/tags.ts` |
| New task | A sheet with title, then buttons for details, date and star. **The sheet closes after every save.** | `src/components/Tasks.tsx` `AddTaskSheet` |
| Dates on a task | Only by tapping the calendar button. Typing "tomorrow 5pm" does nothing. | same |
| Voice | Voice notes and video, with transcripts, in the feed. **No dictation into a note or a task.** | `src/components/Composer.tsx` |

## What Bear and Apple Notes do that we don't

1. **The first line is the title.** You open a note and type. Whatever is on the first line becomes its title; there's no separate title box. ([Bear forum, staff reply](https://community.bear.app/t/note-title-in-header-for-bear-2-0/3495); Apple Notes works the same way.)
2. **The note opens with the cursor already in the text.** There's nothing to tap first.

**For us:**
- Remove the Title box from notes.
- Show the first line in bold as the heading. The list and search use the first non-empty line as the name.
- Keep `title` in storage for old notes. When an old note opens, its title becomes its first line, once.
- Journal entries keep their optional title. Task lists keep their name.

## What Microsoft To Do does that we don't

1. **Dates typed in the task.** "Call Sam tomorrow 5pm" sets the due date and reminder. "every Monday" sets a repeat. The matched words are highlighted, and you can undo them before saving. ([Microsoft support](https://support.microsoft.com/en-us/ToDo/smart-due-date-reminder-recognition-in-microsoft-to-do))
   - Microsoft notes false matches, for example "April" as a pet's name. That's why the highlight-and-undo step matters.
2. **Rapid entry.** Enter saves the task and leaves the box empty and focused for the next one. Ours closes the sheet.
3. **My Day.** One list just for today, which you fill on purpose each morning. This is an organizing habit, not a feature: it fits our "Morning: say your plan" rhythm.

**For us:**
- Read dates as you type: today, tomorrow, weekdays, "17 Dec", times, "every …". Include a few Hinglish and Tamil words the Ask search already understands, such as *kal* and *naalaiku*.
- Show the date as a chip you can remove with one tap.
- Enter keeps the sheet open for the next task; swipe down or Done closes it.
- Add a **Today** view: tasks due today, plus any you star for today.

## Voice input, like Wispr Flow

Wispr Flow's pattern: hold, talk, let go, and clean text lands where your cursor is. Filler words are removed, and lists become lists. (This is from the product's own description, not research.)

**For us** (Whisper on Workers AI is already wired up):
- **A mic button in the note editor and the task sheet.** Hold, speak, let go. The text appears where the cursor is.
- **Cleanup on (default):**
  - remove "um" and "like";
  - fix punctuation;
  - "new line" and "bullet" become structure;
  - English, Tanglish, Hinglish and Bengali-English are kept as spoken.
- **Tasks from one breath.** "Buy milk, call mom tomorrow, send the deck Friday" becomes three tasks, each with its date, shown for review before saving.
- **Privacy:** the same as transcripts today. The audio is sent for transcription only and isn't kept. The text is encrypted on the phone like everything else.

## Order of work

1. **Notes: first line is the title.** This is the biggest win and the smallest change.
2. **Tasks: rapid entry, plus typed dates with a removable chip.**
3. **Voice dictation** into notes and tasks, with cleanup.
4. **Voice to several tasks**, with review.
5. **Today view** for tasks.

Each step ends the same way as before: UX pass, tests, deploy, report.

## Evidence note

The owner asked for peer-reviewed answers. The behaviour above comes from vendor documentation and staff replies, not peer-reviewed studies. We found no peer-reviewed study comparing "title first" with "first line is title". The case for it is the two-step rule plus counting taps.
