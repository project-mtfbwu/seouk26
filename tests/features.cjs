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

  // PHASES

  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
  process.exit(failures ? 1 : 0);
})();
