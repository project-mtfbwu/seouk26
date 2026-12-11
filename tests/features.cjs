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
    const box = () => page.getByRole('textbox', { name: 'Search' });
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
    await page.getByLabel('Add tag').fill('coffee');
    await page.getByLabel('Add tag').press('Enter');
    await page.locator('.d-tags a', { hasText: '#coffee' }).click();
    await page.waitForTimeout(150);
    ok(page.url().includes('#/tag/coffee'), 'tags: chip on detail opens the tag');
    await page.goto(URL + '#/search');
    await page.getByRole('textbox', { name: 'Search' }).fill('river');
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
    await page.goto(URL + `#/item/${ids.tasks}`);
    const dues = page.getByLabel('Due date');
    await dues.first().fill(ymd(Date.now() - 1 * DAY));
    await page.getByLabel('New reminder').fill('book dentist');
    await page.getByLabel('New reminder').press('Enter');
    await page.waitForTimeout(150);
    const soon = ymd(Date.now() + 2 * DAY);
    await page.getByLabel('Due date').nth(1).fill(soon);
    await page.waitForTimeout(300);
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

  // PHASES

  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
  process.exit(failures ? 1 : 0);
})();
