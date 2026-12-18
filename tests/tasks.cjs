// Tasks (Google Tasks–style) checks against `wrangler dev` (or SK_URL). Usage: node tests/tasks.cjs [screenshot-dir]
const { chromium, devices } = require('playwright');
const fs = require('fs');
const { uxCheck } = require('./ux.cjs');
const { execSync } = require('child_process');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const OUT = process.argv[2] || 'test-results/tasks';
fs.mkdirSync(OUT, { recursive: true });
let failures = 0;
const ok = (cond, msg) => { if (cond) console.log('✓', msg); else { failures++; console.log('✗', msg); } };
const shot = (p, name) => p.screenshot({ path: `${OUT}/${name}.png` });
const ux = async (p, label, opts) => { const r = await uxCheck(p, label, opts); failures += r.length; };
const row = (p, text) => p.locator('.tk-row', { has: p.locator('.tk-title', { hasText: new RegExp(`^${text}$`) }) });

(async () => {
  const browser = await chromium.launch({ channel: 'chromium' });
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  await ctx.grantPermissions(['notifications'], { origin: new globalThis.URL(URL).origin });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { failures++; console.log('✗ page error:', e.message); });
  await p.addInitScript(() => localStorage.setItem('sk:test', '1'));
  await p.goto(URL + '#/tasks');
  await p.waitForFunction(() => window.__sk && window.__sk.getState().keys);
  await p.waitForSelector('.tasks-v');
  ok(await p.locator('.tk-empty', { hasText: 'No tasks yet' }).isVisible(), 'empty state explains what to do');
  await ux(p, 'tasks empty', { primary: ['.tk-fab'] });
  await shot(p, '1-empty');

  // ---- add with the sheet: Save is explicit ----
  await p.click('.tk-fab');
  const sheet = p.getByRole('dialog', { name: 'Add a task' });
  await sheet.waitFor();
  ok(await p.evaluate(() => document.activeElement?.id === 'tk-new'), 'the title field has focus when the sheet opens');
  ok(await sheet.getByRole('button', { name: 'Save' }).isDisabled(), 'Save is disabled until there is text');
  await p.fill('#tk-new', 'Call the dentist');
  ok(await sheet.getByRole('button', { name: 'Save' }).isEnabled(), 'Save is enabled with text');
  await sheet.getByRole('button', { name: 'Add details' }).click();
  await p.fill('#tk-new-d', 'Ask about the cleaning');
  await ux(p, 'add sheet', { primary: ['.tk-save'], scope: '.tsheet' });
  await shot(p, '2-add-sheet');
  await sheet.getByRole('button', { name: 'Add date and time' }).click();
  const when = p.getByRole('dialog', { name: 'Date and time' });
  await when.waitFor();
  await when.getByRole('button', { name: 'Tomorrow' }).click();
  await when.locator('input[type=time]').fill('09:30');
  ok(await when.locator('select').first().inputValue() === '0', 'setting a time turns on "At the time" notification');
  await when.locator('select').nth(1).selectOption('weekly');
  await ux(p, 'date and time sheet', { primary: ['.tk-when .pill-btn'], scope: '.tk-when' });
  await shot(p, '3-when-sheet');
  await when.getByRole('button', { name: 'Done' }).click();
  ok(await sheet.locator('.tk-chip').textContent().then((t) => /Tomorrow/.test(t)), 'the chosen date shows as a chip in the add sheet');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await p.waitForSelector('.toast >> text=Task added');
  ok(true, 'Save closes the sheet and confirms "Task added"');
  const r1 = row(p, 'Call the dentist');
  ok(await r1.locator('.tk-chip').textContent().then((t) => /Tomorrow, 9:30/.test(t)), 'row shows "Tomorrow, 9:30" with repeat and bell');
  ok(await r1.locator('.tk-details').textContent() === 'Ask about the cleaning', 'row shows the details line');

  // Enter saves and keeps the sheet open for the next one (rapid entry, as in Microsoft To Do)
  await p.click('.tk-fab');
  await p.fill('#tk-new', 'Pay rent');
  await p.keyboard.press('Enter');
  await row(p, 'Pay rent').waitFor();
  ok(await sheet.isVisible() && await p.evaluate(() => document.activeElement?.id === 'tk-new' && !document.activeElement.value), 'Enter saves, the sheet stays open, empty and focused');
  ok(await sheet.getByRole('status').textContent().then((t) => /1 added/.test(t)), 'the sheet counts what was added');
  // dates typed in the text become a chip; the words leave the title
  await p.fill('#tk-new', 'Call Sam tomorrow 5pm');
  ok(await sheet.locator('.tk-chip.typed').textContent().then((t) => /Tomorrow/.test(t) && /5:00/.test(t)), 'typing "tomorrow 5pm" shows a date chip');
  await p.waitForTimeout(400); await ux(p, 'add sheet with a typed date', { primary: ['.tk-save'], scope: '.tsheet' });
  await shot(p, '2b-typed-date');
  await p.keyboard.press('Enter');
  const rs = row(p, 'Call Sam'); await rs.waitFor();
  ok(await rs.locator('.tk-title').textContent() === 'Call Sam' && /Tomorrow, 5:00/.test(await rs.locator('.tk-chip').textContent()), 'saved as "Call Sam", due tomorrow 5:00 PM');
  // the × on the chip keeps the words as plain text
  await p.fill('#tk-new', 'Read Friday Night Lights');
  await sheet.locator('.tk-chip-x').click();
  ok(!(await sheet.locator('.tk-chip').count()), '× removes the typed date');
  ok(await p.evaluate(() => document.activeElement?.id === 'tk-new'), 'after ×, typing carries on in the box');
  await p.keyboard.press('Enter');
  await row(p, 'Read Friday Night Lights').waitFor();
  ok(!(await row(p, 'Read Friday Night Lights').locator('.tk-chip').count()), 'saved with the words kept and no date');
  await p.fill('#tk-new', 'Buy milk');
  await p.keyboard.press('Enter');
  await row(p, 'Buy milk').waitFor();
  ok(await sheet.getByRole('button', { name: 'Done' }).isVisible(), 'with the box empty, the button reads Done');
  await sheet.getByRole('button', { name: 'Done' }).click();
  await p.waitForSelector('.toast >> text=4 tasks added');
  ok(!(await sheet.isVisible()), 'closing reports "4 tasks added"');
  ok(await p.locator('.tk-row .tk-title').first().textContent() === 'Buy milk', 'new tasks go to the top (Google Tasks order)');
  await shot(p, '4-list');
  await ux(p, 'list with tasks', { primary: ['.tk-fab'] });

  // ---- star → Starred tab ----
  await row(p, 'Buy milk').getByRole('button', { name: 'Star' }).click();
  await p.getByRole('tab', { name: 'Starred' }).click();
  ok(await row(p, 'Buy milk').isVisible() && !(await row(p, 'Call the dentist').count()), 'Starred tab shows only starred tasks');
  ok(await row(p, 'Buy milk').locator('.tk-listname').textContent() === 'My Tasks', 'starred rows name their list');
  await p.getByRole('tab', { name: 'My Tasks' }).click();

  // ---- complete a repeating task: next copy + Undo ----
  await r1.getByRole('checkbox').click();
  await p.waitForSelector('.toast >> text=/Completed · next one/');
  ok(true, 'completing a repeating task says when the next one is');
  await p.waitForTimeout(300);
  ok(await row(p, 'Call the dentist').count() === 1, 'the next copy is in the open list');
  ok(await p.locator('.tk-done-toggle').textContent().then((t) => t.includes('Completed (1)')), 'the done one is under Completed (1)');
  await p.click('.toast button:has-text("Undo")');
  await p.waitForTimeout(200);
  ok(await p.locator('.tk-done-toggle').count() === 0 && await row(p, 'Call the dentist').count() === 1, 'Undo puts it back as it was');

  // ---- the task page: details, Saved, subtasks ----
  await row(p, 'Call the dentist').locator('.tk-main').click();
  await p.waitForSelector('.tk-detail');
  await p.fill('.tk-d-row textarea', 'Ask about the cleaning. Bring the card.');
  await p.waitForSelector('.tk-saved >> text=Saved');
  ok(true, 'edits on the task page show "Saved"');
  await p.fill('#tk-subnew', 'Find the insurance card');
  await p.getByRole('button', { name: 'Add', exact: true }).click();
  ok(await p.locator('.tk-subs li').count() === 1, 'subtask added');
  await ux(p, 'task page', { primary: ['.tk-complete'] });
  await shot(p, '5-task-page');
  await p.getByRole('button', { name: 'Back' }).click();
  await p.waitForSelector('.tasks-v');
  ok(await row(p, 'Call the dentist').locator('.tk-subcount').textContent().then((t) => t.startsWith('0/1')), 'row shows 0/1 subtasks');
  ok(await row(p, 'Find the insurance card').isVisible(), 'the subtask is listed under its parent');

  // ---- lists: create, move ----
  await p.click('.tk-tab.new');
  await p.fill('#tk-name', 'Work');
  await p.getByRole('dialog', { name: 'Create new list' }).getByRole('button', { name: 'Save' }).click();
  ok(await p.getByRole('tab', { name: 'Work', selected: true }).isVisible(), 'new list is created and selected');
  await p.getByRole('tab', { name: 'My Tasks' }).click();
  await row(p, 'Buy milk').locator('.tk-main').click();
  await p.locator('.tk-d-row select').selectOption({ label: 'Work' });
  await p.waitForSelector('.toast >> text=Moved to Work');
  await p.getByRole('button', { name: 'Back' }).click();
  await p.getByRole('tab', { name: 'Work' }).click();
  ok(await row(p, 'Buy milk').isVisible(), 'task moved to the other list');

  // ---- sort by date ----
  await p.getByRole('tab', { name: 'My Tasks' }).click();
  await p.getByRole('button', { name: 'Sort by' }).click();
  await p.getByRole('menuitemradio', { name: 'Date' }).click();
  ok(await p.locator('.tk-group', { hasText: 'Tomorrow' }).isVisible(), 'Sort by date groups under "Tomorrow"');

  // ---- keyboard: Escape closes a sheet and focus returns ----
  await p.focus('.tk-fab');
  await p.keyboard.press('Enter');
  await sheet.waitFor();
  await p.keyboard.press('Escape');
  ok(await sheet.count() === 0 && await p.evaluate(() => document.activeElement?.classList.contains('tk-fab')), 'Escape closes the sheet and focus returns');

  // ---- create sheet → Task opens the add sheet ----
  await p.goto(URL + '#/');
  await p.waitForSelector('.feed');
  await p.evaluate(() => { location.hash = '#/notes'; });
  await p.click('.fab');
  await p.click('.sheet button:has-text("Task")');
  ok(await p.getByRole('dialog', { name: 'Add a task' }).isVisible(), 'New → Task opens the add sheet straight away');
  await p.keyboard.press('Escape');

  // ---- reminders: turn on, store only an id + time, notification shows the task ----
  await p.evaluate(() => { location.hash = '#/tasks'; });
  await row(p, 'Call the dentist').locator('.tk-main').click();
  await p.locator('.tk-when-btn').click();
  const w2 = p.getByRole('dialog', { name: 'Date and time' });
  ok(await w2.getByRole('button', { name: 'Turn on notifications' }).isVisible(), 'notifications can be turned on right from the date sheet');
  await w2.getByRole('button', { name: 'Done' }).click();
  await p.getByRole('button', { name: 'Back' }).click();
  await p.evaluate(() => window.__sk.habits.syncSchedule(true));
  const sched = await p.evaluate(() => window.__sk.tasks.taskSchedule(window.__sk.getState().notes.filter((n) => n.kind === 'task'), window.__sk.habits.reminderId).map((x) => ({ rid: x.rid, minute: x.minute, title: x.t.text })));
  const mine = sched.find((x) => x.title === 'Call the dentist');
  ok(mine && mine.minute === 9 * 60 + 30, 'the task reminder is scheduled at 9:30');
  const db = execSync(`npx wrangler d1 execute seouk26 --local --json --command "SELECT * FROM push_times"`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const srow = JSON.parse(db)[0].results.find((r) => r.rid === mine?.rid);
  ok(srow && Number.isInteger(srow.once_day) && srow.minute === 570, 'server stores the reminder as an opaque id, a minute and a day');
  ok(!/dentist/i.test(db), 'server schedule holds no task text');
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('ServiceWorker.enable');
  const regs = await new Promise((res) => { cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => res(e.registrations)); setTimeout(() => res([]), 3000); });
  const reg = regs.find((r) => !r.isDeleted);
  if (reg && mine) {
    await cdp.send('ServiceWorker.deliverPushMessage', { origin: new globalThis.URL(URL).origin, registrationId: reg.registrationId, data: JSON.stringify({ r: [mine.rid] }) });
    await p.waitForTimeout(1500);
    const shown = await p.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ t: n.title, b: n.body, u: n.data && n.data.url })));
    ok(shown.some((n) => n.t === 'Call the dentist' && /My Tasks/.test(n.b) && /#\/task\//.test(n.u)), `the notification shows the task and opens it: ${JSON.stringify(shown)}`);
  } else ok(false, 'service worker registration found for push test');

  // ---- morning review (Ask → Overview): daily push that never says what is in the review ----
  await p.evaluate(() => { location.hash = '#/ask'; });
  await p.getByLabel('Remind me each morning').check();
  await p.getByLabel('At', { exact: true }).fill('07:15');
  await p.waitForTimeout(300);
  await p.evaluate(() => window.__sk.habits.syncSchedule(true));
  const mrid = await p.evaluate(() => window.__sk.habits.reminderId('morning-review'));
  const db2 = execSync(`npx wrangler d1 execute seouk26 --local --json --command "SELECT * FROM push_times"`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const mrow = JSON.parse(db2)[0].results.find((r) => r.rid === mrid);
  ok(mrow && mrow.minute === 7 * 60 + 15 && mrow.days === 127, `morning review scheduled daily at 7:15 as an opaque id (${JSON.stringify(mrow)})`);
  ok(!/morning|review/i.test(db2), 'server schedule does not say what the reminder is');
  if (reg && mrow) {
    await cdp.send('ServiceWorker.deliverPushMessage', { origin: new globalThis.URL(URL).origin, registrationId: reg.registrationId, data: JSON.stringify({ r: [mrid] }) });
    await p.waitForTimeout(1500);
    const shown2 = await p.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ t: n.title, b: n.body, u: n.data && n.data.url })));
    ok(shown2.some((n) => /morning review/.test(n.t) && /#\/ask$/.test(n.u)), `the morning notification only says it is time for the review and opens Ask: ${JSON.stringify(shown2.filter((n) => /morning/.test(n.t)))}`);
  }
  await p.getByLabel('Remind me each morning').uncheck();
  await p.evaluate(() => { location.hash = '#/tasks'; });

  // ---- dark mode ----
  await p.emulateMedia({ colorScheme: 'dark' });
  await p.evaluate(() => { localStorage.setItem('sk:theme', 'dark'); });
  await p.reload();
  await p.waitForSelector('.tasks-v');
  await ux(p, 'tasks dark', { primary: ['.tk-fab'] });
  await shot(p, '6-dark');

  // ---- Today (like My Day): due today and overdue, across lists; adding here means today ----
  await p.evaluate(() => { localStorage.setItem('sk:theme', 'light'); });
  await p.emulateMedia({ colorScheme: 'light' }); await p.reload(); await p.waitForSelector('.tasks-v');
  await p.getByRole('tab', { name: 'Today' }).click();
  await p.click('.tk-fab');
  const ts = p.getByRole('dialog', { name: 'Add a task' });
  ok(await ts.locator('.tk-chip').textContent().then((t) => /Today/.test(t)), 'adding from Today starts with today\'s date');
  await p.fill('#tk-new', 'Morning pages'); await p.keyboard.press('Enter');
  await p.fill('#tk-new', 'Pay the bill tomorrow'); // typed words win over the default
  ok(await ts.locator('.tk-chip').textContent().then((t) => !/^Today/.test(t.trim()) && /Tomorrow/.test(t)), 'typed date replaces the default');
  await p.fill('#tk-new', ''); await ts.getByRole('button', { name: 'Done' }).click();
  // an overdue task from another list
  await p.evaluate(() => { const l = window.__sk.getState().notes.find((n) => n.kind === 'task' && !n.trashed); const d = new Date(Date.now() - 2 * 864e5); const due = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; window.__sk.save({ ...l, tasks: [{ id: 'od-' + Date.now(), text: 'Renew passport', done: false, due }, ...l.tasks] }); });
  await row(p, 'Renew passport').waitFor();
  ok(await p.getByRole('heading', { name: 'Overdue' }).isVisible() && await p.getByRole('heading', { name: 'Today', exact: true }).isVisible(), 'Today shows Overdue first, then Today');
  ok(await row(p, 'Morning pages').isVisible(), 'the task added here is in Today');
  await p.waitForSelector('.toast', { state: 'detached', timeout: 8000 }).catch(() => {});
  await ux(p, 'today view', { primary: ['.tk-fab'] });
  await shot(p, '7-today');

  // ---- data stays in the encrypted row ----
  const plain = await p.evaluate(() => JSON.stringify(window.__sk.getState().rows ?? ''));
  ok(!/dentist|insurance/i.test(plain), 'task text is not in the stored rows in readable form');

  await browser.close();
  console.log(failures ? `\n${failures} failure(s)` : '\nall task checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
