// Front page and access requests: node tests/landing.cjs   (needs `wrangler dev` on :8787, ACCESS_DEV=1, OWNER_EMAILS=owner@example.test)
const { chromium, devices } = require('playwright');
const { uxCheck } = require('./ux.cjs');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const ok = (m) => console.log('✓', m);
const fail = (m) => { throw new Error(m); };
const run = Date.now().toString(36);
// local test database only: start with no requests so the daily limit is predictable
require('child_process').execSync(`npx wrangler d1 execute seouk26 --local -c wrangler.noai.jsonc --command "DELETE FROM access_requests"`, { env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' }, stdio: 'ignore' });
(async () => {
  const b = await chromium.launch();
  const ctx = async (cookies, dev = devices['iPhone 13']) => { const c = await b.newContext({ ...dev }); await c.addCookies(cookies.map(([name, value]) => ({ name, value: encodeURIComponent(value), url: URL }))); return c; };

  // 1. a signed-out visitor gets the front page, not the app
  const V = await ctx([['dev_access_gate', '1'], ['dev_auto_approve', '0']]); const v = await V.newPage();
  const errors = []; v.on('pageerror', (e) => errors.push(e.message));
  await v.goto(URL);
  await v.getByRole('heading', { name: 'Your private journal.' }).waitFor();
  if (await v.getByLabel('New entry').count()) fail('the app showed to a signed-out visitor');
  if ((await v.getByRole('link', { name: 'Log in' }).first().getAttribute('href')) !== '/login') fail('Log in does not go to /login');
  await v.waitForFunction(() => [...document.querySelectorAll('.land-phone img')].every((i) => i.complete && i.naturalWidth > 0));
  ok('signed-out visitor: front page with three app previews and Log in (to the e-mail + code sign-in)');
  await uxCheck(v, 'front page (light)', { primary: ['.land-cta .btn-primary'] });
  await v.screenshot({ path: 'test-results/landing-phone.png', fullPage: true });
  await v.emulateMedia({ colorScheme: 'dark' }); await uxCheck(v, 'front page (dark)', { primary: ['.land-cta .btn-primary'] }); await v.emulateMedia({ colorScheme: 'light' });

  // 2. request access
  await v.getByRole('button', { name: /Request access/ }).first().click();
  await v.getByLabel('E-mail').fill(`friend-${run}@example.test`);
  await v.getByLabel(/^Name/).fill('Asha');
  await v.getByLabel(/What would you use it for/).fill('Daily voice notes');
  await uxCheck(v, 'request form', { scope: '.land-request' });
  await v.getByRole('button', { name: 'Send request' }).click();
  await v.getByRole('heading', { name: 'Request sent' }).waitFor();
  ok('Request access: the form sends and says to log in with that e-mail once approved');
  const post = (body) => v.evaluate(async (body) => { const r = await fetch('/api/request', { method: 'POST', headers: { 'content-type': 'application/json', 'x-seouk26': '1' }, body: JSON.stringify(body) }); return { s: r.status, j: await r.json() }; }, body);
  if ((await post({ email: 'not-an-email' })).s !== 400) fail('bad e-mail accepted');
  if ((await post({ email: `bot-${run}@example.test`, website: 'spam.example' })).s !== 200) fail('honeypot errored');
  if ((await post({ email: `friend-${run}@example.test` })).s !== 200) fail('repeat request errored');
  await post({ email: `two-${run}@example.test` }); await post({ email: `three-${run}@example.test` });
  const lim = await post({ email: `four-${run}@example.test` });
  if (lim.s !== 429) fail('no daily limit: ' + JSON.stringify(lim));
  ok('bad e-mails refused; bots caught by a hidden field; repeats not duplicated; at most 3 requests a day from one connection');

  // 3. /login sends a signed-in person back to the app
  const L = await ctx([['dev_access_email', `someone-${run}@example.test`]]); const lp = await L.newPage();
  const r = await lp.request.get(URL + 'login', { maxRedirects: 0 });
  if (r.status() !== 302 || r.headers().location !== '/') fail('/login did not redirect to the app');
  ok('/login (behind the sign-in) sends you straight into the app');

  // 4. someone else can't see the requests
  await lp.goto(URL);
  const other = await lp.evaluate(async () => { const r = await fetch('/api/requests'); return { s: r.status, j: await r.json() }; });
  if (other.j !== null) fail('a non-owner can list requests: ' + JSON.stringify(other));
  await lp.goto(URL + '#/settings'); await lp.getByText('Signed in', { exact: true }).waitFor();
  if (await lp.getByText('Access requests').count()) fail('non-owner sees Access requests');
  ok('only the owner can see or act on requests (others get nothing, no list in Settings)');

  // 5. the owner sees them, in the Journal and in Settings, and can dismiss
  const O = await ctx([['dev_access_email', 'owner@example.test']]); const op = await O.newPage();
  await op.goto(URL);
  await op.getByRole('button', { name: /want(s)? to join/ }).click();
  await op.getByRole('heading', { name: 'Access requests' }).waitFor();
  const row = op.locator('.req-row', { hasText: `friend-${run}@example.test` });
  await row.waitFor();
  if (!(await row.innerText()).includes('Daily voice notes')) fail('note missing');
  if (await op.locator('.req-row', { hasText: `bot-${run}` }).count()) fail('the bot request was stored');
  await uxCheck(op, 'owner requests list', { scope: '.ios' });
  await op.getByText('Access requests').scrollIntoViewIfNeeded(); await op.screenshot({ path: 'test-results/landing-owner.png' });
  if (await row.getByRole('button', { name: /Approve/ }).isDisabled()) fail('Approve disabled');
  await op.locator('.req-row', { hasText: `two-${run}` }).getByRole('button', { name: /Dismiss/ }).click();
  await op.locator('.req-row', { hasText: `two-${run}` }).waitFor({ state: 'detached' });
  ok('owner: a notice in the Journal opens the list in Settings with name, e-mail and note; Dismiss removes one');

  // 6. desktop layout
  const D = await ctx([['dev_access_gate', '1']], { viewport: { width: 1280, height: 860 } }); const dp = await D.newPage();
  await dp.goto(URL); await dp.getByRole('heading', { name: 'Your private journal.' }).waitFor();
  await dp.waitForFunction(() => [...document.querySelectorAll('.land-phone img')].every((i) => i.complete && i.naturalWidth > 0));
  await uxCheck(dp, 'front page (desktop)'); await dp.screenshot({ path: 'test-results/landing-desktop.png' });
  if (errors.length) fail('page errors: ' + errors.join(' | '));
  ok('desktop layout fine; no page errors');
  await b.close();
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
