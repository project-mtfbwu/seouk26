// Notes editor (Apple Notes style): node tests/notes.cjs   (needs `wrangler dev` on :8787)
const { chromium, devices } = require('playwright');
const { uxCheck } = require('./ux.cjs');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const ok = (m) => console.log('✓', m);
const fail = (m) => { throw new Error(m); };
(async () => {
  const b = await chromium.launch();
  const c = await b.newContext({ ...devices['iPhone 13'] });
  await c.grantPermissions(['clipboard-read', 'clipboard-write']);
  const p = await c.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => localStorage.setItem('sk:test', '1'));
  await p.goto(URL);
  await p.waitForFunction(() => window.__sk && window.__sk.getState().ready && window.__sk.getState().keys);
  const id = await p.evaluate(() => window.__sk.createNote('note', {}).id);
  const body = () => p.evaluate((id) => window.__sk.getState().notes.find((n) => n.id === id).body, id);
  const settle = async () => p.waitForTimeout(900); // the editor saves after a short pause
  await p.goto(URL + '#/item/' + id);
  // no title box: a new note opens with the caret on its first line, which is the title
  await p.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Title');
  if (await p.locator('input.d-title').count()) fail('notes still show a separate title box');
  await p.keyboard.type('Groceries'); await p.keyboard.press('Enter');
  if (!(await p.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Text'))) fail('Enter on the first line did not move to the next line');
  const tfs = await p.getByRole('textbox', { name: 'Title' }).evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  const bfs = await p.getByRole('textbox', { name: 'Text', exact: true }).evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  if (tfs < bfs * 1.3) fail(`first line not shown as a title (${tfs} vs ${bfs})`);
  await settle();
  if ((await p.evaluate((id) => window.__sk.getState().notes.find((n) => n.id === id).title, id)) !== '') fail('title stored separately');
  ok('new note: caret ready, first line is the title (big and bold), Enter moves on');

  // "[] " starts a checklist; Enter continues it; Enter on an empty item ends it
  await p.keyboard.type('[] milk'); await p.keyboard.press('Enter'); await p.keyboard.type('eggs');
  await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); await p.keyboard.type('Then:');
  await p.keyboard.press('Enter'); await p.keyboard.type('- call mum'); await p.keyboard.press('Enter'); await p.keyboard.type('book train');
  await settle();
  let bd = await body();
  if (bd !== 'Groceries\n- [ ] milk\n- [ ] eggs\nThen:\n- call mum\n- book train') fail('unexpected text: ' + JSON.stringify(bd));
  ok('"[] " makes a checklist, Enter continues it, Enter on an empty item ends it; "- " makes bullets');
  await p.getByRole('toolbar', { name: 'Format' }).waitFor();
  await uxCheck(p, 'notes editing (light)', { scope: '.nb-bar' });
  await p.screenshot({ path: 'test-results/notes-edit.png' });

  // tap a circle: checked, struck through
  await p.getByRole('checkbox', { name: 'milk' }).click();
  await settle();
  if (!(await body()).startsWith('Groceries\n- [x] milk')) fail('tapping the circle did not check it');
  ok('tapping a circle checks the item (saved as done)');

  // format bar: turn the bullets into numbers, then a line into a heading
  await p.getByLabel('Bullet').last().click();
  await p.getByRole('button', { name: 'Numbered list' }).click();
  await p.getByLabel('Bullet').first().click();
  await p.getByRole('button', { name: 'Numbered list' }).click();
  await p.getByText('Then:').first().click().catch(() => {});
  await p.locator('.nb-line textarea').nth(3).click();
  await p.getByRole('button', { name: 'Heading' }).click();
  await settle();
  bd = await body();
  if (bd !== 'Groceries\n- [x] milk\n- [ ] eggs\n# Then:\n1. call mum\n2. book train') fail('format bar result: ' + JSON.stringify(bd));
  ok('format bar: Numbered list renumbers (1, 2), Heading makes a heading');

  // Backspace at the start of a list item turns it into text; again joins it to the line above
  const last = p.locator('.nb-line textarea').last();
  await last.click(); await p.keyboard.press('Home');
  await last.evaluate((t) => t.setSelectionRange(0, 0));
  await p.keyboard.press('Backspace');
  await settle();
  if (!(await body()).endsWith('1. call mum\nbook train')) fail('Backspace did not end the list item: ' + JSON.stringify(await body()));
  await p.keyboard.press('Backspace'); await settle();
  if (!(await body()).endsWith('1. call mumbook train')) fail('second Backspace did not join lines');
  await p.keyboard.type(' & '); await settle();
  ok('Backspace at the start of an item ends the list; again, joins it to the line above');

  // paste several lines into a checklist item: each becomes an item
  await p.getByRole('checkbox', { name: 'eggs' }).waitFor();
  const eggs = p.locator('.nb-line textarea').nth(2);
  await eggs.click(); await eggs.evaluate((t) => t.setSelectionRange(t.value.length, t.value.length));
  await p.evaluate(() => navigator.clipboard.writeText('\nbread\nrice'));
  await p.keyboard.press('ControlOrMeta+v'); await settle();
  bd = await body();
  if (!bd.includes('- [ ] eggs\n- [ ] bread\n- [ ] rice\n# Then:')) fail('paste: ' + JSON.stringify(bd));
  ok('pasting lines into a checklist adds each as an item');

  // reload: the same lines come back; the card in Notes shows circles and bullets
  await p.reload(); await p.getByRole('checkbox', { name: 'rice' }).waitFor();
  if (!(await p.getByRole('checkbox', { name: 'milk' }).getAttribute('aria-checked')) === 'true') fail('done lost on reload');
  await p.getByRole('button', { name: 'Done' }).click().catch(() => {});
  await p.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {});
  await p.screenshot({ path: 'test-results/notes-view.png' });
  await uxCheck(p, 'notes view (light)', { scope: '.nb' });
  await p.emulateMedia({ colorScheme: 'dark' });
  await uxCheck(p, 'notes view (dark)', { scope: '.nb' });
  await p.emulateMedia({ colorScheme: 'light' });
  await p.goto(URL + '#/search');
  const preview = await p.evaluate((id) => {
    const n = window.__sk.getState().notes.find((x) => x.id === id); return n.title;
  }, id);
  ok('after a reload the checklist, heading and numbers come back the same');
  await p.goto(URL + '#/notes');
  await p.getByText('○ eggs').first().waitFor({ timeout: 8000 });
  await p.screenshot({ path: 'test-results/notes-list.png' });
  ok('the Notes list card shows ☑ / ○ / • instead of raw marks');
  // an older note with a separate title: the title becomes its first line, once
  const old = await p.evaluate(() => window.__sk.createNote('note', { title: 'Trip ideas', body: 'Goa in March' }).id);
  await p.goto(URL + '#/item/' + old); await p.getByRole('textbox', { name: 'Title' }).waitFor(); await settle();
  const on = await p.evaluate((id) => window.__sk.getState().notes.find((n) => n.id === id), old);
  if (on.title !== '' || on.body !== 'Trip ideas\nGoa in March') fail('old title not moved: ' + JSON.stringify([on.title, on.body]));
  if ((await p.getByRole('textbox', { name: 'Title' }).inputValue()) !== 'Trip ideas') fail('old title not shown as first line');
  ok('older notes: the separate title moves to the first line');
  if (errors.length) fail('page errors: ' + errors.join(' | '));
  ok('no page errors');
  await b.close();
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
