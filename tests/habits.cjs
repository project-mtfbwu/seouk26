// HabitStack checks against `wrangler dev` (or SK_URL). Usage: node tests/habits.cjs [screenshot-dir]
const { chromium, devices } = require('playwright');
const fs = require('fs');
const { execSync } = require('child_process');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const OUT = process.argv[2] || 'test-results/habits';
fs.mkdirSync(OUT, { recursive: true });
let failures = 0;
const ok = (cond, msg) => { if (cond) console.log('✓', msg); else { failures++; console.log('✗', msg); } };
const shot = (p, name) => p.screenshot({ path: `${OUT}/${name}.png` });

async function open(browser, phrase, opts = {}) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], ...opts });
  await ctx.grantPermissions(['microphone', 'notifications'], { origin: new globalThis.URL(URL).origin });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { failures++; console.log('✗ page error:', e.message); });
  await page.addInitScript((phrase) => { localStorage.setItem('sk:test', '1'); if (phrase) localStorage.setItem('sk:phrase', phrase); }, phrase);
  await page.goto(URL);
  await page.waitForFunction(() => window.__sk && window.__sk.getState().keys);
  return { ctx, page };
}
const card = (p, title) => p.locator('.hb-card', { has: p.locator('.hb-title', { hasText: new RegExp(`^${title}$`) }) });

(async () => {
  // the new headless mode ('chromium' channel) supports notifications; the old headless shell denies them
  const browser = await chromium.launch({ channel: 'chromium', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const { ctx, page: p } = await open(browser);

  // ---- 1. starter habits, stacked ----
  await p.evaluate(() => { location.hash = '#/habits'; });
  await p.waitForFunction(() => window.__sk.getState().habits.length === 2, null, { timeout: 15000 });
  const hs = await p.evaluate(() => window.__sk.getState().habits.map((h) => ({ t: h.title, after: h.after?.habitId, n: h.steps.length, id: h.id })));
  const med = hs.find((h) => h.t === 'Meditation'), sp = hs.find((h) => h.t === 'Speaking practice');
  ok(med && sp && sp.after === med.id && sp.n === 6, 'starter habits: Meditation, then Speaking practice stacked after it (6 steps, 30 min)');
  await card(p, 'Speaking practice').waitFor();
  ok(await card(p, 'Speaking practice').evaluate((e) => e.classList.contains('stacked')), 'stacked habit is drawn joined to the one before');
  ok((await p.locator('.hb-card').first().locator('.hb-title').textContent()) === 'Meditation', 'list order: Meditation first, then its stack');
  ok(await p.locator('.hb-day[aria-current="date"]').count() === 1, 'week strip shows the selected day');
  await shot(p, '1-habitstack');

  // ---- 2. tick steps, circle, minimum ----
  const spc = card(p, 'Speaking practice');
  await spc.getByRole('button', { name: /0\/6 steps done/ }).click();
  await spc.getByRole('checkbox', { name: 'Observe and analyse an everyday experience' }).click();
  await spc.getByRole('checkbox', { name: 'Read natural English conversations' }).click();
  ok(await spc.getByRole('button', { name: /2\/6 steps done/ }).count() === 1, 'ticking steps updates the 2/6 chip');
  ok(await spc.locator('.hb-tick[aria-checked="mixed"]').count() === 1, 'ring shows partial progress');
  await shot(p, '2-steps');
  await spc.locator('.hb-tick').click();
  ok(await spc.locator('.hb-tick[aria-checked="true"]').count() === 1 && await spc.evaluate((e) => e.classList.contains('st-done')), 'the round tick completes every step');
  const mc = card(p, 'Meditation');
  await mc.getByRole('button', { name: /steps done/ }).click();
  await mc.getByRole('checkbox', { name: /^Minimum:/ }).click();
  ok(await mc.locator('.hb-badge.min').count() === 1, 'minimum version marks a bad day');
  ok((await p.locator('.hb-summary').textContent()).includes('2/2'), 'minimum still counts as done (2/2 today)');
  await shot(p, '3-done');

  // ---- 3. detail ----
  await mc.locator('.hb-title').click();
  await p.locator('.hb-stats').waitFor();
  const stats = await p.locator('.hb-stats').textContent();
  ok(/1\s*days done/.test(stats) && /1\s*bad days/.test(stats), 'detail: 1 day done, 1 bad day');
  ok(await p.locator('.hb-grid .heat-col .hc').count() === 26 * 7, 'detail: 26-week history grid');
  await shot(p, '4-detail');

  // ---- 4. editor: new weekday habit with steps; duplicate ----
  await p.evaluate(() => { location.hash = '#/habit-edit/new'; });
  await p.getByRole('textbox', { name: 'Habit name' }).fill('Evening walk');
  await p.locator('.he-row', { hasText: 'Repeat' }).click();
  await p.getByRole('radio', { name: 'On certain days' }).click();
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date().getDay()];
  const pressed = await p.getByRole('button', { name: dow, exact: true }).getAttribute('aria-pressed');
  if (pressed !== 'true') await p.getByRole('button', { name: dow, exact: true }).click();
  await p.getByRole('dialog', { name: 'Repeat' }).getByRole('button', { name: 'Done' }).click();
  await p.getByRole('button', { name: 'Add step' }).click();
  await p.fill('#he-step-t', 'Walk around the block');
  await p.getByRole('dialog', { name: 'Add step' }).getByRole('button', { name: 'Add', exact: true }).click();
  await p.getByRole('button', { name: 'Add step' }).click();
  await p.fill('#he-step-t', 'Note one thing you saw');
  await p.getByRole('radio', { name: /^Tick/ }).click();
  await p.getByRole('dialog', { name: 'Add step' }).getByRole('button', { name: 'Add', exact: true }).click();
  ok(await p.locator('.he-step').count() === 2, 'editor: steps added from the step sheet show as rows');
  await p.getByPlaceholder('e.g. Record yourself for 1 minute').fill('Step outside for 2 minutes');
  await shot(p, '5-editor');
  await p.getByRole('button', { name: 'Add habit' }).click();
  await p.waitForFunction(() => location.hash.startsWith('#/habit/'));
  const walk = await p.evaluate(() => window.__sk.getState().habits.find((h) => h.title === 'Evening walk'));
  ok(walk && walk.repeat.kind === 'weekdays' && walk.steps.length === 2 && walk.steps[1].type === 'check' && walk.minimum, 'editor saves repeat days, steps, step kind and minimum');
  await p.getByRole('button', { name: 'More' }).click();
  await p.getByRole('menuitem', { name: 'Duplicate' }).click();
  await p.waitForFunction(() => window.__sk.getState().habits.some((h) => h.title === 'Evening walk copy'));
  ok(true, 'duplicate makes an editable copy');

  // ---- 5. skip keeps streak ----
  await p.evaluate(() => { location.hash = '#/habits'; });
  const wc = card(p, 'Evening walk');
  await wc.getByRole('button', { name: /steps done/ }).click();
  await wc.getByRole('button', { name: 'Skip' }).click();
  await wc.getByRole('button', { name: 'Travel' }).click();
  ok((await wc.locator('.hb-badge').first().textContent()).includes('Travel'), 'skip with a reason shows on the card');

  // ---- 6. session player: timer end time survives, auto-ticks; record step saves a voice note ----
  const timerId = await p.evaluate(() => window.__sk.habits.createHabit({ title: 'Timer test', steps: [{ id: 'q1', title: 'Quick breath', min: 1, type: 'timer' }, { id: 'q2', title: 'Say it out loud', min: 1, type: 'record' }] }).id);
  await card(p, 'Timer test').getByRole('button', { name: /steps done/ }).click();
  await card(p, 'Timer test').getByRole('button', { name: 'Start' }).click();
  await p.locator('.session').waitFor();
  await p.getByRole('button', { name: 'Start timer' }).click();
  // jump the end time forward instead of waiting a minute: the timer reads Date.now()
  await p.evaluate(() => { const real = Date.now; const off = 61000; Date.now = () => real() + off; });
  await p.getByRole('heading', { name: 'Say it out loud' }).waitFor({ timeout: 5000 });
  ok(true, 'timer finishes by its end time and moves to the next step');
  await p.getByRole('button', { name: 'Start recording' }).click();
  await p.waitForTimeout(1500);
  await p.getByRole('button', { name: 'Stop and save recording' }).click();
  await p.getByRole('heading', { name: /All 2 steps done/ }).waitFor();
  const rec = await p.evaluate(() => window.__sk.getState().notes.find((n) => n.tags.includes('timer-test')));
  ok(rec && rec.attachments.length === 1 && rec.attachments[0].kind === 'audio', 'record step saves a voice note in the journal, tagged #timer-test');
  await shot(p, '6-session-done');
  await p.getByRole('button', { name: 'Finish' }).click();
  await p.reload();
  await p.waitForFunction(() => window.__sk && window.__sk.getState().habits.length >= 4);
  ok(await card(p, 'Timer test').evaluate((e) => e.classList.contains('st-done')), 'session result is saved (done after reload)');
  void timerId;

  // ---- 7. two devices offline: ticks merge, none lost ----
  await p.evaluate(() => window.__sk.syncNow());
  const phrase = await p.evaluate(() => localStorage.getItem('sk:phrase'));
  const B = await open(browser, phrase);
  await B.page.waitForFunction(() => window.__sk.getState().habits.length >= 4, null, { timeout: 15000 }).catch(async (e) => {
    console.log('B state', await B.page.evaluate(() => { const s = window.__sk.getState(); return { pub: s.keys?.pubkeyHex.slice(0, 8), habits: s.habits.length, notes: s.notes.length, sync: s.sync, err: s.syncError }; }));
    console.log('A state', await p.evaluate(() => { const s = window.__sk.getState(); return { pub: s.keys?.pubkeyHex.slice(0, 8), habits: s.habits.length, sync: s.sync, err: s.syncError, phrase: !!localStorage.getItem('sk:phrase') }; }));
    throw e;
  });
  const walkId = walk.id;
  const day = await p.evaluate(() => window.__sk.habits.habitDay(Date.now()));
  await ctx.setOffline(true); await B.ctx.setOffline(true);
  await p.evaluate(({ walkId, day }) => { const h = window.__sk.habits.getHabit(walkId); window.__sk.habits.toggleStep(h, day, h.steps[0].id, true); }, { walkId, day });
  await B.page.evaluate(({ walkId, day }) => { const h = window.__sk.habits.getHabit(walkId); window.__sk.habits.toggleStep(h, day, h.steps[1].id, true); }, { walkId, day });
  await ctx.setOffline(false); await B.ctx.setOffline(false);
  for (let i = 0; i < 3; i++) { await p.evaluate(() => window.__sk.syncNow()); await B.page.evaluate(() => window.__sk.syncNow()); await p.waitForTimeout(1000); }
  const ticks = async (pg) => pg.evaluate(({ walkId, day }) => {
    const h = window.__sk.habits.getHabit(walkId); const st = window.__sk.getState();
    const l = st.hlogs.find((x) => x.habitId === walkId && x.month === day.slice(0, 7));
    return h.steps.map((s) => !!l?.days[day]?.['s:' + s.id]?.v);
  }, { walkId, day });
  const [ta, tb] = [await ticks(p), await ticks(B.page)];
  ok(ta.every(Boolean) && tb.every(Boolean), `offline ticks from both devices survive the merge (A ${ta}, B ${tb})`);

  // ---- 8. reminders: server stores only ids and times ----
  await p.evaluate(({ walkId }) => { const h = window.__sk.habits.getHabit(walkId); window.__sk.habits.saveHabit({ ...h, time: '19:30', remind: { on: true, before: 10 } }); }, { walkId });
  await p.evaluate(() => window.__sk.habits.syncSchedule(true));
  const rid = await p.evaluate(({ walkId }) => window.__sk.habits.reminderId(walkId), { walkId });
  const db = execSync(`npx wrangler d1 execute seouk26 --local --json --command "SELECT * FROM push_times"`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const rows = JSON.parse(db)[0].results;
  const mine = rows.find((r) => r.rid === rid);
  ok(mine && mine.minute === 19 * 60 + 20 && mine.days > 0, 'reminder time stored as an opaque id + minute (19:20) + weekdays');
  ok(!db.includes('Evening walk') && !db.includes('walk'), 'server schedule holds no habit names');

  // ---- 9. notification text comes from this device (service worker) ----
  const sw = await p.evaluate(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; });
  if (sw) {
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('ServiceWorker.enable');
    const regs = await new Promise((res) => { cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => res(e.registrations)); setTimeout(() => res([]), 3000); });
    const reg = regs.find((r) => !r.isDeleted);
    if (reg) {
      await cdp.send('ServiceWorker.deliverPushMessage', { origin: new globalThis.URL(URL).origin, registrationId: reg.registrationId, data: JSON.stringify({ r: [rid] }) });
      await p.waitForTimeout(1500);
      const notes = await p.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ t: n.title, b: n.body })));
      ok(notes.some((n) => n.t.includes('Evening walk') && n.b.includes('In 10 min')), `push shows the habit name from this device: ${JSON.stringify(notes)}`);
    } else ok(false, 'service worker registration found for push test');
  } else ok(false, 'service worker active for push test');

  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nall habit checks passed');
  process.exit(failures ? 1 : 0);
})();
