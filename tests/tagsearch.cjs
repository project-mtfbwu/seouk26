// Tags (add box, suggested tags, quick-add on an item) and Google-style Search.
// node tests/tagsearch.cjs [screenshot-dir]
const { chromium, devices } = require('playwright');
const fs = require('fs');
const { uxCheck } = require('./ux.cjs');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const OUT = process.argv[2] || 'test-results/tagsearch';
fs.mkdirSync(OUT, { recursive: true });
let failed = 0;
const ok = (c, m) => { console.log(`${c ? '✓' : '✗'} ${m}`); if (!c) failed++; };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { failed++; console.log('✗ page error:', e.message); });
  p.on('dialog', (d) => d.accept());
  await p.addInitScript(() => localStorage.setItem('sk:test', '1'));
  await p.goto(URL);
  await p.waitForFunction(() => window.__sk && window.__sk.getState().keys && window.__sk.getState().ready);

  // ---- Tags: empty screen is centred, with an add box and suggestions ----
  await p.evaluate(() => { location.hash = '#/tags'; });
  await p.waitForSelector('.tags-home.centered');
  ok(await p.getByRole('heading', { name: 'Organise with tags' }).isVisible(), 'empty Tags screen invites you to add tags');
  await uxCheck(p, 'tags empty', { primary: ['.big-pill input'] }).then((r) => { failed += r.length; });
  await p.screenshot({ path: `${OUT}/tags-empty.png` });
  await p.getByLabel('New tag name').fill('Work');
  await p.getByRole('button', { name: 'Add', exact: true }).click();
  await p.locator('.tag-row', { hasText: 'work' }).waitFor();
  ok(true, 'typing a tag and Add creates #work (lower-cased)');
  await p.getByLabel('Add tag health').click();
  await p.locator('.tag-row', { hasText: 'health' }).waitFor();
  ok(!(await p.getByLabel('Add tag health').count()), 'tapping a suggested tag adds it and removes it from Suggested');
  await p.getByLabel('New tag name').fill('work');
  ok(await p.getByRole('button', { name: 'Add', exact: true }).isDisabled() && /already exists/.test(await p.locator('.big-hint').innerText()), 'a duplicate tag is refused with a reason');
  await p.getByLabel('New tag name').fill('bad tag!');
  ok(await p.getByRole('button', { name: 'Add', exact: true }).isDisabled(), 'an invalid tag cannot be added');
  await p.getByLabel('New tag name').fill('');
  await p.screenshot({ path: `${OUT}/tags-list.png` });

  // ---- quick-add on an item ----
  const id = await p.evaluate(() => window.__sk.createNote('journal', { body: 'Walked to the market, then a call with the team' }).id);
  await p.evaluate((i) => { location.hash = `#/item/${i}`; }, id);
  await p.getByLabel('Add tag work').click();
  await p.waitForFunction((i) => window.__sk.getState().notes.find((n) => n.id === i)?.tags.includes('work'), id);
  ok(true, 'an item offers your tags as one-tap chips (+ #work)');

  // ---- created tags are stored encrypted, not readable ----
  await p.evaluate(() => window.__sk.syncNow());
  const dump = require('child_process').execSync(`npx wrangler d1 execute seouk26 --local --json --command "SELECT * FROM notes"`, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  ok(dump.length > 1000 && !/health|"work"|market/.test(dump), 'saved tags and text reach the server only encrypted');

  // ---- an unused tag can be deleted from its page ----
  await p.evaluate(() => { location.hash = '#/tag/health'; });
  await p.getByLabel('Tag options').click();
  await p.getByRole('menuitem', { name: 'Delete tag' }).click();
  await p.waitForFunction(() => location.hash === '#/tags');
  ok(!(await p.locator('.tag-row', { hasText: 'health' }).count()), 'deleting an unused tag removes it');

  // ---- Search: centred box at rest, top box with results ----
  await p.evaluate(() => { location.hash = '#/search'; });
  await p.waitForSelector('.srch.home');
  const box = await p.getByRole('combobox', { name: 'Search' }).boundingBox();
  const vh = p.viewportSize().height;
  ok(box.y > vh * 0.12, `at rest the box sits down the screen like Google, not at the top (y=${Math.round(box.y)} of ${vh})`);
  await p.getByRole('combobox', { name: 'Search' }).fill('market');
  await p.waitForSelector('.srch.results .result-count');
  const box2 = await p.getByRole('combobox', { name: 'Search' }).boundingBox();
  ok(box2.y < box.y, 'once you type, the same box moves to the top with results under it');
  ok(await p.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Search'), 'typing keeps focus in the box while it moves');
  await p.screenshot({ path: `${OUT}/search-results.png` });
  await p.getByRole('combobox', { name: 'Search' }).press('Enter');
  await p.getByLabel('Clear').click();
  await p.waitForSelector('.srch.home');
  ok(await p.locator('.srch-recent', { hasText: 'market' }).count() === 1, 'the search is kept under Recent');
  await p.getByRole('combobox', { name: 'Search' }).fill('ma');
  await p.waitForSelector('#srch-sugg');
  await p.getByRole('combobox', { name: 'Search' }).press('ArrowDown');
  await p.getByRole('combobox', { name: 'Search' }).press('Enter');
  ok(await p.getByRole('combobox', { name: 'Search' }).inputValue() === 'market', 'suggestions: arrow down + Enter picks a past search');
  await p.getByRole('combobox', { name: 'Search' }).fill('#wo');
  await p.locator('#srch-sugg li', { hasText: '#work' }).click();
  await p.waitForFunction(() => document.querySelector('.result-count')?.textContent?.startsWith('1 result'));
  ok((await p.getByRole('combobox', { name: 'Search' }).inputValue()).startsWith('#work'), 'typing #wo suggests #work; picking it shows the tagged item');
  await p.screenshot({ path: `${OUT}/search-suggest.png` });

  await browser.close();
  console.log(failed ? `\n${failed} check(s) failed` : '\nall tag and search checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
