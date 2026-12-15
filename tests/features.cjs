// Feature checks per roadmap phase, against `wrangler dev` (or SK_URL).
// Usage: node tests/features.cjs [screenshot-dir] [phase...]   e.g. node tests/features.cjs shots 1 2
const { chromium, devices } = require('playwright');
const fs = require('fs');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const OUT = process.argv[2] || 'test-results/features';
const ONLY = process.argv.slice(3).map(Number);
fs.mkdirSync(OUT, { recursive: true });
const run = (n) => !ONLY.length || ONLY.includes(n);
let failures = 0;
const ok = (cond, msg) => { if (cond) console.log('✓', msg); else { failures++; console.log('✗', msg); } };
const shot = (p, name) => p.screenshot({ path: `${OUT}/${name}.png` });
const DAY = 86400000;

async function fresh(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { failures++; console.log('✗ page error:', e.message); });
  await page.goto(URL);
  await page.evaluate(() => localStorage.setItem('sk:test', '1'));
  await page.reload();
  await page.waitForFunction(() => window.__sk && window.__sk.getState().keys);
  return { ctx, page };
}

/** Seed a small vault spread over the last 40 days. */
async function seed(page) {
  return page.evaluate((DAY) => {
    const { createNote } = window.__sk;
    const now = Date.now();
    const audio = { blobId: 'fake-a', kind: 'audio', mime: 'audio/webm', duration: 4, size: 10, createdAt: now, peaks: [0.3, 0.6, 0.4] };
    const ids = {};
    ids.river = createNote('journal', { body: 'Walked along the river this morning. Felt calm. #walk', mood: '🙂', createdAt: now - 2 * DAY }).id;
    ids.cafe = createNote('note', { title: 'Café list', body: 'flat white at the corner place', tags: ['food'], createdAt: now - 10 * DAY }).id;
    ids.calmTitle = createNote('note', { title: 'Calm breathing', body: 'box breathing 4-4-4-4', createdAt: now - 30 * DAY }).id;
    ids.voice = createNote('journal', { body: 'quick voice memo', attachments: [audio], createdAt: now - 1 * DAY }).id;
    ids.tasks = createNote('task', { title: 'Groceries', tasks: [{ id: 't1', text: 'oat milk', done: false }, { id: 't2', text: 'bread', done: true }], tags: ['home'] }).id;
    ids.long = createNote('note', { title: 'Long read', body: 'Lorem ipsum dolor sit amet. '.repeat(20) + 'The hidden needle sits deep in the text.' }).id;
    return ids;
  }, DAY);
}

(async () => {
  const browser = await chromium.launch();
  const { page } = await fresh(browser);
  const ids = await seed(page);
  void ids; void devices;

  if (run(1)) {
    const box = () => page.getByRole('combobox', { name: 'Search' });
    const searchFor = async (q) => {
      await page.goto(URL + '#/search');
      await box().fill(q);
      await page.waitForTimeout(150);
      return page.$$eval('.feed-list .post', (els) => els.map((e) => e.getAttribute('aria-label')));
    };
    let r = await searchFor('calm river');
    ok(r.length === 1, `search: "calm river" finds the entry with both words apart (${r.length})`);
    const marks = await page.$$eval('.post mark', (m) => m.map((x) => x.textContent.toLowerCase()));
    ok(marks.includes('calm') && marks.includes('river'), 'search: both words highlighted');
    r = await searchFor('cafe');
    ok(r.length === 1 && r[0] === 'Café list', 'search: accents ignored (cafe → Café)');
    r = await searchFor('calm');
    ok(r[0] === 'Calm breathing', 'search: title hit ranks first');
    r = await searchFor('"river this"');
    ok(r.length === 1, 'search: exact phrase');
    r = await searchFor('calm -river');
    ok(r.length === 1 && r[0] === 'Calm breathing', 'search: -word excludes');
    r = await searchFor('#walk');
    ok(r.length === 1, 'search: inline #tag found');
    r = await searchFor('is:voice');
    ok(r.length === 1, 'search: is:voice');
    await box().fill('');
    await page.getByRole('button', { name: 'Voice', exact: true }).click();
    await page.waitForTimeout(150);
    ok((await page.$$('.feed-list .post')).length === 1, 'search: Voice chip filters with no text');
    await page.getByRole('button', { name: 'All', exact: true }).click();
    await searchFor('needle');
    ok(await page.locator('.post mark', { hasText: 'needle' }).isVisible(), 'search: deep hit is visible in the clamped card');
    await box().press('Enter');
    await box().fill('');
    await page.waitForTimeout(100);
    ok(await page.locator('.recent', { hasText: 'needle' }).isVisible(), 'search: recent searches listed');
    await shot(page, 'p1-search-empty');
    await searchFor('calm river');
    await shot(page, 'p1-search-results');
    await page.keyboard.press('Control+k');
    await page.keyboard.type('breathing box');
    await page.waitForTimeout(100);
    ok(await page.locator('.pal-item', { hasText: 'Calm breathing' }).isVisible(), '⌘K: two words find the note');
    await page.getByRole('textbox', { name: 'Command menu' }).fill('#');
    await page.waitForTimeout(100);
    ok(await page.locator('.pal-item', { hasText: '#walk' }).isVisible(), '⌘K: # lists tags');
    await page.getByRole('textbox', { name: 'Command menu' }).fill('>sync');
    await page.waitForTimeout(100);
    const labels = await page.$$eval('.pal-item span', (s) => s.map((x) => x.textContent));
    ok(labels.length === 1 && labels[0] === 'Sync now', '⌘K: > shows commands only');
    await shot(page, 'p1-palette');
    await page.keyboard.press('Escape');
  }

  if (run(2)) {
    await page.evaluate(() => window.__sk.createNote('note', { title: 'Kitchen fixes', body: 'tap leaks #home/kitchen' }));
    await page.goto(URL + '#/');
    await page.locator('.post .tag-link', { hasText: '#walk' }).first().click();
    await page.waitForTimeout(150);
    ok(page.url().includes('#/tag/walk') && (await page.$$('.feed-list .post')).length === 1, 'tags: inline #walk opens the tag screen with its entry');
    await page.goto(URL + '#/tags');
    await page.waitForTimeout(150);
    const rows = await page.$$eval('.tag-row', (r) => r.map((x) => [x.querySelector('.tag-name').textContent, x.querySelector('.tag-count').textContent, x.style.paddingLeft]));
    const get = (n) => rows.find((r) => r[0] === n);
    ok(get('home') && get('home')[1] === '1' && get('kitchen') && get('kitchen')[2] === '40px', `tags: list with counts, kitchen nested under home (${JSON.stringify(rows)})`);
    await shot(page, 'p2-tags');
    await page.locator('.tag-row', { hasText: 'home' }).first().click();
    await page.waitForTimeout(150);
    ok((await page.$$('.feed-list .post')).length === 2 && await page.locator('.sub-tags button', { hasText: '#kitchen' }).isVisible(), 'tags: parent tag lists children items and a child chip');
    await shot(page, 'p2-tag-home');
    // rename walk → hike, then undo
    await page.goto(URL + '#/tag/walk');
    page.once('dialog', (d) => d.accept('hike'));
    await page.getByLabel('Tag options').click();
    await page.getByRole('menuitem', { name: 'Rename tag' }).click();
    await page.waitForTimeout(200);
    const bodyAfter = await page.evaluate((id) => window.__sk.getState().notes.find((n) => n.id === id).body, ids.river);
    ok(page.url().includes('#/tag/hike') && bodyAfter.includes('#hike') && !bodyAfter.includes('#walk'), 'tags: rename rewrites inline tags and moves to the new tag');
    await page.locator('.toast button', { hasText: 'Undo' }).click();
    await page.waitForTimeout(150);
    const bodyUndo = await page.evaluate((id) => window.__sk.getState().notes.find((n) => n.id === id).body, ids.river);
    ok(bodyUndo.includes('#walk'), 'tags: undo restores the old tag');
    ok(!(await page.locator('.toast', { hasText: 'Renamed' }).count()), 'tags: toast closes after Undo');
    // delete food
    await page.goto(URL + '#/tag/food');
    page.once('dialog', (d) => d.accept());
    await page.getByLabel('Tag options').click();
    await page.getByRole('menuitem', { name: 'Delete tag' }).click();
    await page.waitForTimeout(200);
    const cafe = await page.evaluate((id) => window.__sk.getState().notes.find((n) => n.id === id), ids.cafe);
    ok(cafe && !cafe.tags.includes('food'), 'tags: delete removes the tag, item stays');
    // detail: suggestions + chips
    await page.goto(URL + `#/item/${ids.cafe}`);
    const opts = await page.$$eval('#sk-tag-list option', (o) => o.map((x) => x.value));
    ok(opts.includes('home') && opts.includes('walk'), 'tags: tag field suggests existing tags');
    await page.getByLabel('Add tag', { exact: true }).fill('coffee');
    await page.getByLabel('Add tag', { exact: true }).press('Enter');
    await page.locator('.d-tags a', { hasText: '#coffee' }).click();
    await page.waitForTimeout(150);
    ok(page.url().includes('#/tag/coffee'), 'tags: chip on detail opens the tag');
    await page.goto(URL + '#/search');
    await page.getByRole('combobox', { name: 'Search' }).fill('river');
    await page.waitForTimeout(150);
    ok(await page.locator('.post mark', { hasText: 'river' }).isVisible() && await page.locator('.post .tag-link').first().isVisible(), 'tags: search highlight and tag links coexist');
    await page.goto(URL + '#/');
    await page.waitForTimeout(400);
    await shot(page, 'p2-journal');
  }

  if (run(3)) {
    const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const state = (id) => page.evaluate((id) => window.__sk.getState().notes.find((n) => n.id === id), id);
    const riverDay = ymd(Date.now() - 2 * DAY);
    await page.goto(URL + `#/calendar?d=${riverDay}`);
    await page.waitForTimeout(300);
    ok((await page.locator(`[data-day="${riverDay}"] .cal-mood`).textContent()) === '🙂', 'calendar: day shows its mood');
    ok(await page.locator(`[data-day="${riverDay}"] .dot-journal`).count() === 1, 'calendar: journal dot on the day');
    ok(await page.locator('.cal-agenda .post', { hasText: 'river' }).isVisible(), 'calendar: picked day lists its entry');
    ok(await page.locator(`[data-day="${ymd(Date.now())}"].today`).count() === 1, 'calendar: today marked');
    const title = () => page.locator('.cal-bar h2').first().textContent();
    const t0 = await title();
    await page.getByLabel('Next month').click();
    const t1 = await title();
    await page.getByRole('button', { name: 'Today' }).click();
    await page.waitForTimeout(150);
    ok(t0 !== t1 && (await title()) === new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date()), 'calendar: next month and back to Today');
    await shot(page, 'p3-month');

    // backdated journal entry
    const past = ymd(Date.now() - 5 * DAY);
    await page.goto(URL + `#/calendar?d=${past}`);
    await page.getByRole('button', { name: 'Add' }).click();
    await page.getByRole('menuitem', { name: 'Journal entry' }).click();
    await page.getByLabel('Body').fill('Backfilled thoughts from that day');
    await page.waitForTimeout(600);
    const backId = page.url().split('/item/')[1];
    ok(ymd((await state(backId)).createdAt) === past, 'calendar: Add → Journal entry lands on the picked day');
    ok(await page.getByLabel('Entry date').inputValue() === past, 'detail: entry date shows the day');

    // note date, set and clear
    await page.goto(URL + `#/item/${ids.cafe}`);
    const noteDay = ymd(Date.now() + 3 * DAY);
    await page.getByLabel('Date', { exact: true }).fill(noteDay);
    await page.waitForTimeout(200);
    ok((await state(ids.cafe)).date === noteDay, 'detail: Add date sets the note date');
    await page.goto(URL + `#/calendar?d=${noteDay}`);
    await page.waitForTimeout(200);
    ok(await page.locator(`[data-day="${noteDay}"] .dot-note`).count() === 1 && await page.locator('.cal-agenda .post', { hasText: 'Café list' }).isVisible(), 'calendar: dated note on its day');
    await page.goto(URL + `#/item/${ids.cafe}`);
    await page.getByLabel('Clear date').click();
    await page.waitForTimeout(200);
    ok(!(await state(ids.cafe)).date, 'detail: clearing the date removes it');

    // reminder due dates → Upcoming / Overdue, tick from calendar
    const soon = ymd(Date.now() + 2 * DAY);
    await page.evaluate(({ id, past, soon }) => {
      const n = window.__sk.getState().notes.find((x) => x.id === id);
      window.__sk.save({ ...n, tasks: [{ ...n.tasks[0], due: past }, ...n.tasks.slice(1), { id: 't9', text: 'book dentist', done: false, due: soon }] });
    }, { id: ids.tasks, past: ymd(Date.now() - 1 * DAY), soon });
    await page.goto(URL + `#/tasks/${ids.tasks}`);
    await page.locator('.tk-title', { hasText: 'book dentist' }).waitFor();
    await shot(page, 'p3-reminders');
    await page.goto(URL + '#/calendar/upcoming');
    await page.waitForTimeout(200);
    ok(await page.locator('.day-sep.overdue').isVisible() && await page.locator('.due-row', { hasText: 'oat milk' }).isVisible(), 'upcoming: past due reminder under Overdue');
    ok(await page.locator('.due-row', { hasText: 'book dentist' }).isVisible(), 'upcoming: future reminder listed');
    await shot(page, 'p3-upcoming');
    await page.goto(URL + `#/calendar?d=${soon}`);
    await page.locator('.due-row', { hasText: 'book dentist' }).getByRole('checkbox').click();
    await page.waitForTimeout(200);
    ok((await state(ids.tasks)).tasks.find((t) => t.text === 'book dentist').done, 'calendar: ticking a due reminder marks it done');

    await page.goto(URL + '#/calendar/year');
    await page.waitForTimeout(200);
    const d = new Date(Date.now() - 2 * DAY);
    const yearPx = page.locator('.year-row').nth(d.getDate() - 1).locator('.px').nth(d.getMonth());
    ok(d.getFullYear() !== new Date().getFullYear() || (await yearPx.getAttribute('class')).includes('m2'), 'year: mood day coloured');
    await shot(page, 'p3-year');

    // phone navigation
    const phone = await browser.newContext({ ...devices['iPhone 13'] });
    const pp = await phone.newPage();
    await pp.addInitScript(() => localStorage.setItem('sk:test', '1'));
    await pp.goto(URL);
    await pp.locator('.feed').waitFor();
    ok(await pp.locator('.tabbar a[aria-label="Calendar"]').isVisible() && !(await pp.locator('.tabbar a[aria-label="Settings"]').count()), 'phone: tab bar has Calendar, Settings moved');
    await pp.locator('.hdr-me').first().click();
    await pp.waitForTimeout(150);
    ok(pp.url().includes('#/settings'), 'phone: avatar opens Settings');
    await pp.goto(URL + '#/calendar');
    await pp.waitForTimeout(300);
    await shot(pp, 'p3-phone-month');
    await phone.close();
  }

  if (run(4)) {
    const state = (id) => page.evaluate((id) => window.__sk.getState().notes.find((n) => n.id === id), id);
    const folders = () => page.evaluate(() => window.__sk.getState().folders.map((f) => ({ id: f.id, title: f.title, parentId: f.parentId })));
    // new folder + subfolder
    await page.goto(URL + '#/notes');
    page.once('dialog', (d) => d.accept('Work'));
    await page.getByRole('button', { name: 'New Folder' }).click();
    await page.waitForTimeout(150);
    const work = (await folders()).find((f) => f.title === 'Work');
    await page.locator('.folder-row', { hasText: 'Work' }).click();
    page.once('dialog', (d) => d.accept('Clients'));
    await page.getByLabel('Folder options').click();
    await page.getByRole('menuitem', { name: 'New subfolder' }).click();
    await page.waitForTimeout(150);
    const clients = (await folders()).find((f) => f.title === 'Clients');
    ok(work && clients && clients.parentId === work.id, 'folders: Work and subfolder Clients created');
    // move a note into Clients via detail menu
    await page.goto(URL + `#/item/${ids.calmTitle}`);
    await page.getByLabel('More').click();
    await page.getByRole('menuitem', { name: 'Move to folder…' }).click();
    await page.locator('.folder-sheet button', { hasText: 'Clients' }).click();
    await page.waitForTimeout(200);
    ok((await state(ids.calmTitle)).folderId === clients.id && await page.locator('.folder-chip', { hasText: 'Work / Clients' }).isVisible(), 'folders: Move to folder files the note, chip shows the path');
    await page.goto(URL + `#/folder/${work.id}`);
    await page.waitForTimeout(150);
    ok(await page.locator('.post', { hasText: 'Calm breathing' }).isVisible() && await page.locator('.folder-row', { hasText: 'Clients' }).isVisible(), 'folders: parent lists subfolder and the note inside it');
    await shot(page, 'p4-folder');
    await page.goto(URL + '#/notes');
    await page.waitForTimeout(150);
    const counts = await page.$$eval('.folder-row', (r) => r.map((x) => x.querySelector('.folder-name').textContent + ':' + x.querySelector('.tag-count').textContent));
    ok(counts.includes('Work:1') && counts.includes('Clients:1'), `folders: counts on Notes (${counts})`);
    // pin
    await page.goto(URL + `#/item/${ids.long}`);
    await page.getByLabel('More').click();
    await page.getByRole('menuitem', { name: 'Pin' }).click();
    await page.goto(URL + '#/notes');
    await page.waitForTimeout(150);
    const firstHead = await page.locator('.feed-list .group-head').nth(1).textContent();
    const firstPost = await page.locator('.feed-list .post').first().getAttribute('aria-label');
    ok(firstHead === 'Pinned' && firstPost === 'Long read', 'pin: pinned note first under Pinned');
    const heads = await page.$$eval('.feed-list .group-head', (h) => h.map((x) => x.textContent));
    ok(heads.some((h) => /Today|Yesterday|Previous/.test(h)), `groups: date sections (${heads})`);
    await page.getByLabel(/^Sort:/).click();
    await page.getByRole('menuitemradio', { name: 'Title' }).click();
    await page.waitForTimeout(150);
    const titles = await page.$$eval('.feed-list section:not([aria-label="Pinned"]) .post', (p) => p.map((x) => x.getAttribute('aria-label')));
    ok(JSON.stringify(titles) === JSON.stringify([...titles].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))), `sort: by title A–Z (${titles})`);
    await shot(page, 'p4-notes');
    await page.getByLabel(/^Sort:/).click();
    await page.getByRole('menuitemradio', { name: 'Date edited' }).click();
    // archive
    await page.goto(URL + `#/item/${ids.cafe}`);
    await page.getByLabel('More').click();
    await page.getByRole('menuitem', { name: 'Archive' }).click();
    await page.waitForTimeout(200);
    await page.goto(URL + '#/notes');
    await page.waitForTimeout(150);
    ok(!(await page.locator('.post', { hasText: 'Café list' }).count()), 'archive: gone from Notes');
    await page.goto(URL + '#/search');
    await page.getByRole('combobox', { name: 'Search' }).fill('cafe');
    await page.waitForTimeout(150);
    ok(!(await page.locator('.feed-list .post').count()), 'archive: gone from Search');
    await page.getByRole('combobox', { name: 'Search' }).fill('cafe is:archived');
    await page.waitForTimeout(150);
    ok((await page.locator('.feed-list .post').count()) === 1, 'archive: is:archived finds it');
    await page.goto(URL + '#/notes/archive');
    await page.waitForTimeout(150);
    ok(await page.locator('.post', { hasText: 'Café list' }).isVisible(), 'archive: listed under Archive');
    await page.locator('.post', { hasText: 'Café list' }).click();
    await page.getByRole('button', { name: 'Unarchive' }).click();
    await page.waitForTimeout(150);
    ok(!(await state(ids.cafe)).archived, 'archive: Unarchive brings it back');
    // search in: + palette /
    await page.goto(URL + '#/search');
    await page.getByRole('combobox', { name: 'Search' }).fill('in:clients');
    await page.waitForTimeout(150);
    let r = await page.$$eval('.feed-list .post', (e) => e.map((x) => x.getAttribute('aria-label')));
    ok(r.length === 1 && r[0] === 'Calm breathing', 'search: in:clients');
    await page.getByRole('combobox', { name: 'Search' }).fill('in:work breathing');
    await page.waitForTimeout(150);
    ok((await page.locator('.feed-list .post').count()) === 1, 'search: in:work includes subfolders');
    await page.keyboard.press('Control+k');
    await page.getByRole('textbox', { name: 'Command menu' }).fill('/cli');
    await page.waitForTimeout(100);
    ok(await page.locator('.pal-item', { hasText: 'Work / Clients' }).isVisible(), '⌘K: / lists folders');
    await page.keyboard.press('Escape');
    // pinned journal entry on top
    await page.evaluate((id) => { const n = window.__sk.getState().notes.find((x) => x.id === id); window.__sk.save({ ...n, pinned: true }); }, ids.river);
    await page.goto(URL + '#/');
    await page.waitForTimeout(400);
    ok(await page.locator('.feed-list > .pinned-post .post', { hasText: 'river' }).isVisible(), 'pin: pinned journal entry on top of the Journal');
    await shot(page, 'p4-journal-pinned');
    // delete Work keeps the note
    await page.goto(URL + `#/folder/${work.id}`);
    page.once('dialog', (d) => d.accept());
    await page.getByLabel('Folder options').click();
    await page.getByRole('menuitem', { name: 'Delete folder' }).click();
    await page.waitForTimeout(300);
    const after = await state(ids.calmTitle);
    ok((await folders()).length === 0 && after && !after.folderId && !after.trashed, 'folders: delete removes folders, keeps the note unfiled');
  }

  if (run(5)) {
    const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    // --- sync of the new data to a second device ---
    const due = ymd(Date.now() + 4 * DAY);
    const travelId = await page.evaluate((due) => {
      const { createFolder, createNote } = window.__sk;
      const f = createFolder('Travel');
      createNote('note', { title: 'Lisbon plan', body: 'pastel de nata #trip/portugal', folderId: f.id, date: due, pinned: true,
        tasks: [{ id: 'x1', text: 'book tram tour', done: false, due }] });
      return f.id;
    }, due);
    await page.evaluate(() => window.__sk.syncNow());
    await page.waitForTimeout(500);
    await page.evaluate(() => window.__sk.syncNow());
    const phrase = await page.evaluate(() => localStorage.getItem('sk:phrase'));
    const d2 = await fresh(browser, { colorScheme: 'dark' });
    d2.page.on('dialog', (d) => (d.type() === 'prompt' ? d.accept(phrase) : d.accept()));
    await d2.page.goto(URL + '#/settings');
    await d2.page.locator('.ios-row', { hasText: 'Open another journal' }).click();
    await d2.page.waitForFunction((id) => window.__sk.getState().folders.some((f) => f.id === id), travelId, { timeout: 20000 });
    const n2 = await d2.page.evaluate(() => window.__sk.getState().notes.find((n) => n.title === 'Lisbon plan'));
    ok(n2 && n2.folderId === travelId && n2.date === due && n2.pinned && n2.tasks[0].due === due, 'sync: folder, date, pin and due date arrive on device 2');
    await d2.page.goto(URL + `#/calendar?d=${due}`);
    await d2.page.waitForTimeout(300);
    ok(await d2.page.locator('.cal-agenda .post', { hasText: 'Lisbon plan' }).isVisible() && await d2.page.locator('.due-row', { hasText: 'book tram tour' }).isVisible(), 'sync: device 2 calendar shows the dated note and reminder');
    await shot(d2.page, 'p5-dark-calendar');
    await d2.page.goto(URL + '#/notes');
    await d2.page.waitForTimeout(300);
    await shot(d2.page, 'p5-dark-notes');
    await d2.page.goto(URL + '#/tag/trip');
    await d2.page.waitForTimeout(300);
    ok(await d2.page.locator('.post', { hasText: 'Lisbon plan' }).isVisible(), 'sync: nested inline tag works on device 2');
    await d2.ctx.close();

    // --- the server holds no readable text of any new feature ---
    const files = [];
    const walk = (dir) => { if (!fs.existsSync(dir)) return; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = `${dir}/${e.name}`; if (e.isDirectory()) walk(p); else files.push(p); } };
    walk('.wrangler/state');
    const blob = Buffer.concat(files.map((f) => fs.readFileSync(f)));
    const leaks = ['Lisbon', 'Travel', 'pastel de nata', 'trip/portugal', 'book tram tour', due, 'Clients', 'Kitchen fixes', 'folderId', 'pinned', 'archived'].filter((w) => blob.includes(Buffer.from(w)));
    ok(files.length > 0 && leaks.length === 0, `server storage: no plaintext of titles, folders, tags, dates or field names (${files.length} files${leaks.length ? `, leaked: ${leaks}` : ''})`);

    // --- 2,000 items ---
    const big = await fresh(browser);
    const seeded = await big.page.evaluate((DAY) => {
      const { createNote, createFolder } = window.__sk;
      const words = ['river', 'coffee', 'meeting', 'calm', 'run', 'garden', 'book', 'train', 'rain', 'family', 'idea', 'budget'];
      const fs = Array.from({ length: 12 }, (_, i) => createFolder('Folder ' + i));
      const t0 = performance.now();
      for (let i = 0; i < 2000; i++) {
        const w = (k) => words[(i * 7 + k * 3) % words.length];
        createNote(i % 3 === 0 ? 'journal' : i % 3 === 1 ? 'note' : 'task', {
          title: i % 3 ? `${w(1)} ${w(2)} ${i}` : '', body: `${w(0)} ${w(3)} ${w(4)} #${w(5)} `.repeat(6),
          createdAt: Date.now() - (i % 400) * DAY, mood: i % 3 === 0 ? ['😄', '🙂', '😐', '😕', '😢'][i % 5] : undefined,
          folderId: i % 5 === 0 ? fs[i % 12].id : undefined,
          tasks: i % 3 === 2 ? [{ id: 'a' + i, text: `${w(6)} task`, done: i % 2 === 0, due: undefined }] : [],
        });
      }
      return performance.now() - t0;
    }, DAY);
    console.log(`  (seeded 2,000 items in ${Math.round(seeded)} ms)`);
    const searchMs = await big.page.evaluate(() => {
      const notes = window.__sk.getState().notes;
      const qs = ['r', 'ri', 'riv', 'rive', 'river', 'river c', 'river co', 'river cof', 'river coffee', '#garden', 'is:task budget'];
      const t0 = performance.now();
      for (const q of qs) window.__sk.search(notes, q);
      return (performance.now() - t0) / qs.length;
    });
    ok(searchMs < 50, `perf: search over 2,000 items ${searchMs.toFixed(1)} ms per keystroke (< 50)`);
    const time = async (hash, sel) => {
      await big.page.goto(URL + '#/settings');
      await big.page.waitForTimeout(200);
      const t0 = Date.now();
      await big.page.goto(URL + hash);
      await big.page.locator(sel).first().waitFor();
      return Date.now() - t0;
    };
    const tNotes = await time('#/notes', '.feed-list .post');
    const tFeed = await time('#/', '.feed-list .post');
    const tCal = await time('#/calendar', '.cal-day');
    const tYear = await time('#/calendar/year', '.px');
    ok(tNotes < 1500 && tFeed < 1500 && tCal < 800 && tYear < 800, `perf: screens open with 2,000 items · Notes ${tNotes} ms · Journal ${tFeed} ms · Month ${tCal} ms · Year ${tYear} ms`);
    await big.page.goto(URL + '#/notes');
    await big.page.locator('.feed-list .post').first().waitFor();
    const first = await big.page.locator('.feed-list .post').count();
    for (let i = 0; i < 4; i++) { await big.page.mouse.wheel(0, 20000); await big.page.waitForTimeout(250); }
    const later = await big.page.locator('.feed-list .post').count();
    ok(first <= 60 && later > first, `perf: long lists load more on scroll (${first} → ${later})`);
    await big.page.goto(URL + '#/calendar/year');
    await big.page.waitForTimeout(300);
    await shot(big.page, 'p5-year-full');
    await big.ctx.close();
  }

  // PHASES

  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
  process.exit(failures ? 1 : 0);
})();
