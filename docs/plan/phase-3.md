# Phase 3: Calendar (reference: Google Calendar / Apple Calendar month + Schedule, Daylio year in pixels)

## Data
- `note.date` (`YYYY-MM-DD`) puts a note or task list on a day; `TaskItem.due` puts one reminder on a day.
- A journal entry's day is its `createdAt`; "Entry date" moves it, keeping the time.
- Days are local `YYYY-MM-DD` strings, so a stored date never shifts with time zones.

## Build
- `src/lib/calendar.ts` (pure, unit-tested): month grid by locale week start, day index, day mood,
  upcoming + overdue, year of moods, `withDay`, `stampFor`.
- Route `#/calendar[/upcoming|/year]?d=YYYY-MM-DD`.
- **Month**: month title, ‹ › and Today, swipe on phones, arrow keys; each day shows its number,
  the day's mood, and coloured dots (journal, note, list, reminder). Selected day lists its items;
  reminders due that day tick off right there. "Add" on a day makes a backdated journal entry,
  a note, or a task list on that day.
- **Upcoming**: Overdue, then each day ahead (Today, Tomorrow, dates).
- **Year**: 12 × 31 squares coloured by mood, year switcher, legend; tap a day to open it in Month.
- Detail: date chip under the title ("Entry date" for journal, "Add date" for notes and lists, clearable);
  each reminder gets a due-date button and shows "Due …" (amber when overdue).
- Navigation: Calendar in the rail and the phone tab bar (Journal · Calendar · Notes · Tasks · Search);
  Settings moves behind the avatar in the phone header (X).

## Acceptance
1. Month shows the seeded mood on its day and dots on dated days; Today is marked.
2. Picking a day lists exactly that day's items; ticking a due reminder there marks it done.
3. ‹ › change month; Today returns.
4. Add → Journal entry on a past day creates an entry on that day (it appears under that day in the Journal).
5. Setting a note's date in its detail puts it on that calendar day; clearing removes it.
6. A reminder's due date shows it under Upcoming; a past due date shows it under Overdue.
7. Year view colours the seeded mood day.
8. Phone: tab bar has Calendar; avatar in the header opens Settings.
