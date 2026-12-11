# UX and accessibility pass (run at the end of every phase)

Run `node tests/uxpass.cjs` against `wrangler dev`, then look at the screenshots it saves (phone size, light and dark).

## Automated (tests/ux.cjs)
1. Nothing scrolls sideways on a phone.
2. Every control on a touch screen is at least 44 × 44 CSS px: WCAG 2.2 success criterion 2.5.5 (AAA). 2.5.8 (AA) asks for 24 px; 44 matches Apple's Human Interface Guidelines.
3. Each screen's main action (Save, Add, the + button) is on screen and not covered by the tab bar, a button or a sheet.
4. Every control has an accessible name.
5. axe-core finds no serious or critical problems (contrast, roles, labels).

## By eye, on the screenshots
- Does every edit have a visible Save or a visible "Saved"? Is there an Undo after every delete or complete?
- Does a new screen start at the top? Does the keyboard cover the field or its Save button?
- Is the main action where the best app for that job puts it? (Tasks: Google Tasks. Voice: WhatsApp. Feed: Threads/X.)
- Empty states say what to do next.
- Dark mode reads as well as light.

## Keyboard
- Sheets take focus, keep Tab inside, close with Escape and give focus back.
- Menus open with Enter and move with the arrow keys.
