// Speak instead of typing: notes get cleaned text at the caret; tasks can be several at once, reviewed
// before adding, with dates read from the words. The microphone is simulated and the AI reply is
// stubbed (local dev has no AI); the real prompts are checked against the model separately.
// node tests/dictate.cjs   (needs `wrangler dev` on :8787)
const { chromium, devices } = require('playwright');
const { uxCheck } = require('./ux.cjs');
const URL = process.env.SK_URL || 'http://localhost:8787/';
const ok = (m) => console.log('✓', m);
const fail = (m) => { throw new Error(m); };

(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const c = await b.newContext({ ...devices['iPhone 13'], permissions: ['microphone'] });
  const p = await c.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => { localStorage.setItem('sk:test', '1'); });
  let calls = [];
  await p.route('**/api/ai/dictate**', async (route) => {
    const u = new globalThis.URL(route.request().url()); calls.push(Object.fromEntries(u.searchParams));
    const body = u.searchParams.get('mode') === 'tasks'
      ? { tasks: ['Buy milk', 'Call mom tomorrow 5pm', 'Standup notes every Monday'], raw: 'x' }
      : { text: 'Finish the login bug.\n- Call the investor', raw: 'x' };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await p.goto(URL);
  await p.waitForFunction(() => window.__sk && window.__sk.getState().keys);

  // --- notes: first use asks to turn AI on; hold, talk, let go → text at the caret ---
  const id = await p.evaluate(() => window.__sk.createNote('note', {}).id);
  await p.goto(URL + '#/item/' + id);
  await p.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Title');
  await p.keyboard.type('Today'); await p.keyboard.press('Enter');
  const mic = p.getByRole('button', { name: 'Speak instead of typing' });
  await mic.waitFor();
  p.once('dialog', (d) => { if (!/Speak instead of typing/.test(d.message())) fail('unexpected dialog'); d.accept(); });
  const box = await mic.boundingBox();
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.mouse.down();
  await p.getByRole('button', { name: 'Stop and write it down' }).waitFor();
  await uxCheck(p, 'note: listening', { scope: '.nb-bar' });
  await p.screenshot({ path: 'test-results/dictate-note-listening.png' });
  await p.waitForTimeout(900); await p.mouse.up();
  await p.getByRole('checkbox').or(p.getByText('Call the investor')).first().waitFor({ timeout: 10000 }).catch(() => {});
  await p.waitForTimeout(900);
  const body = await p.evaluate((id) => window.__sk.getState().notes.find((n) => n.id === id).body, id);
  if (body !== 'Today\nFinish the login bug.\n- Call the investor') fail('note text: ' + JSON.stringify(body) + ' calls=' + JSON.stringify(calls) + ' bar=' + await p.locator('.nb-bar').count() + ' btn=' + JSON.stringify(await p.locator('.dict-btn').evaluateAll((e) => e.map((x) => x.className))));
  if (!(await p.evaluate(() => JSON.parse(localStorage.getItem('sk:ai') || '{}').enabled))) fail('AI not turned on after saying yes');
  if (calls[0]?.mode !== 'text') fail('notes did not ask for clean text');
  ok('note: first use asks once; hold, talk, let go → clean text lands at the caret, list lines become bullets');

  // --- tasks: tap to start, tap to stop → three tasks to review; untick one; dates read ---
  await p.goto(URL + '#/tasks'); await p.locator('.tk-fab').click();
  const sheet = p.getByRole('dialog', { name: 'Add a task' });
  await sheet.getByRole('button', { name: 'Speak your tasks' }).click();
  await sheet.getByRole('button', { name: 'Stop and write it down' }).waitFor();
  await p.waitForTimeout(800);
  await sheet.getByRole('button', { name: 'Stop and write it down' }).click();
  await sheet.getByRole('heading', { name: 'You said 3 tasks' }).waitFor();
  if (calls[1]?.mode !== 'tasks') fail('tasks did not ask for a task list');
  const chips = await sheet.locator('.tk-spoken .tk-chip').allTextContents();
  if (!chips.some((t) => /Tomorrow, 5:00/.test(t))) fail('no date read for "tomorrow 5pm": ' + chips);
  await uxCheck(p, 'spoken tasks review', { primary: ['.tk-spoken .tk-save'], scope: '.tsheet' });
  await p.screenshot({ path: 'test-results/dictate-tasks-review.png' });
  await sheet.getByRole('checkbox', { name: /Buy milk/ }).uncheck();
  await sheet.getByRole('button', { name: 'Add 2' }).click();
  await p.waitForSelector('.toast >> text=2 tasks added');
  const row = (t) => p.locator('.tk-row', { has: p.locator('.tk-title', { hasText: new RegExp(`^${t}$`) }) });
  await row('Call mom').waitFor();
  if (!/Tomorrow, 5:00/.test(await row('Call mom').locator('.tk-chip').textContent())) fail('Call mom has no date');
  if (!(await row('Standup notes').locator('.tk-chip [aria-label="Every week"]').count())) fail('Standup notes did not repeat weekly');
  if (await row('Buy milk').count()) fail('an unticked task was added');
  ok('tasks: tap to start, tap to stop → review "You said 3 tasks", untick one, add 2 with dates and repeats read');

  if (errors.length) fail('page errors: ' + errors.join(' | '));
  ok('no page errors');
  await b.close();
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
