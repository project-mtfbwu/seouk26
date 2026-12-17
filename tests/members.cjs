// Who gets in: anyone can log in; the first few join automatically, the rest wait for the owner,
// who gets told, approves or removes them in Settings, and sees a log of every decision.
// node tests/members.cjs   (needs `wrangler dev` on :8787 with ACCESS_DEV=1 and OWNER_EMAILS)
const { chromium, devices } = require('playwright');
const fs = require('fs');
const { execSync } = require('child_process');
const { uxCheck } = require('./ux.cjs');
const URL = process.env.SK_URL || 'http://localhost:8787/';
const ok = (m) => console.log('✓', m);
const fail = (m) => { throw new Error(m); };
const run = Date.now().toString(36);
const OWNER = /OWNER_EMAILS=([^\s,]+)/.exec(fs.readFileSync('.dev.vars', 'utf8'))[1].toLowerCase();

(async () => {
  const b = await chromium.launch();
  const person = async (email, limit) => {
    const ctx = await b.newContext({ ...devices['iPhone 13'] });
    const cookies = [{ name: 'dev_access_email', value: encodeURIComponent(email), url: URL }];
    if (limit != null) cookies.push({ name: 'dev_auto_approve', value: String(limit), url: URL });
    await ctx.addCookies(cookies);
    const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    return { ctx, page, errors, email };
  };
  const api = (p, path, method = 'GET') => p.page.evaluate(async ([path, method]) => { const r = await fetch(path, { method, headers: { 'x-seouk26': '1' } }); return { status: r.status, body: await r.json().catch(() => null) }; }, [path, method]);

  // 1. no automatic places left: a new person logs in and waits
  const w = await person(`waiter-${run}@example.test`, 0);
  await w.page.goto(URL);
  await w.page.getByRole('heading', { name: "You're on the list" }).waitFor();
  await uxCheck(w.page, 'waiting screen', {});
  await w.page.screenshot({ path: 'test-results/members-waiting.png' });
  const gated = await api(w, '/api/notes');
  if (gated.status !== 403) fail(`the journal API let a waiting person in (${gated.status})`);
  const put = await w.page.evaluate(async () => (await fetch('/api/account', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-seouk26': '1' }, body: JSON.stringify({ phrase: 'x' }) })).status);
  if (put !== 403) fail(`a waiting person could save an account (${put})`);
  ok('not let in yet: "You\'re on the list" screen; the journal API and account answer 403');

  // 2. the owner sees the request (and the log), approves it in Settings
  const o = await person(OWNER);
  await o.page.goto(URL + '#/admin');
  await o.page.getByRole('heading', { name: 'Admin' }).waitFor();
  const st = await api(o, '/api/requests');
  if (!st.body.requests.some((r) => r.email === w.email)) fail('the request is not in the owner\'s list');
  if (!st.body.log.some((l) => l.email === w.email && l.action === 'requested')) fail('no "requested" log line');
  const notOwner = await api(w, '/api/requests');
  if (notOwner.body !== null) fail('a non-owner could read the requests');
  if ((await api(w, '/api/requests/member/' + encodeURIComponent(OWNER) + '/remove', 'POST')).status !== 404) fail('a non-owner could remove someone');
  { const me = await api(o, '/api/account'); if (me.body.owner !== true) fail('the owner is not told they are the owner');
    const them = await api(w, '/api/account'); if (them.body.owner) fail('a non-owner was told they are the owner');
    if ((await api(w, '/api/requests/member/add', 'POST')).status !== 404) fail('a non-owner could add someone'); }
  ok('only the owner gets the Admin tab flag; add/remove answer 404 for anyone else');
  ok('logging in made one request for the owner (and a log line); only the owner can see it');
  await o.page.getByRole('button', { name: `Approve ${w.email}` }).click();
  await o.page.getByText(`${w.email} can log in now`).waitFor();
  await o.page.locator('.req-log li', { hasText: `${w.email} approved by ${OWNER}` }).first().waitFor();
  await uxCheck(o.page, 'owner: people and log (light)', { scope: '.ios-group' });
  await o.page.emulateMedia({ colorScheme: 'dark' }); await o.page.waitForTimeout(400);
  await uxCheck(o.page, 'owner: people and log (dark)', { scope: '.ios-group' }); await o.page.emulateMedia({ colorScheme: 'light' });
  await o.page.locator('.req-member', { hasText: w.email }).screenshot({ path: 'test-results/members-row.png' }).catch(() => {});
  await o.page.screenshot({ path: 'test-results/members-owner.png', fullPage: true });
  ok('owner approves on the Admin page; the log says who approved and when');
  // 2b. the owner adds someone directly by e-mail
  const direct = `direct-${Date.now()}@example.test`;
  await o.page.getByLabel('E-mail').fill(direct); await o.page.getByRole('button', { name: 'Add', exact: true }).click();
  await o.page.getByText(`${direct} can log in now`).waitFor();
  await o.page.locator('.req-member', { hasText: direct }).waitFor();
  ok('owner adds a person by e-mail on the Admin page (no Cloudflare)');

  // 3. approved: the waiting person gets in
  await w.page.reload();
  await w.page.waitForFunction(() => !document.querySelector('.welcome h1') || !/on the list/.test(document.querySelector('.welcome h1').textContent));
  const after = await api(w, '/api/account');
  if (after.body.waiting) fail('still waiting after approval');
  ok('after approval they get in');

  // 4. removed: back to waiting, and the log says so
  o.page.once('dialog', (d) => d.accept());
  await o.page.getByRole('button', { name: `Remove ${w.email}` }).click();
  await o.page.getByRole('button', { name: `Let ${w.email} back in` }).waitFor();
  const back = await api(w, '/api/account');
  if (!back.body.waiting) fail('a removed person still got in');
  if ((await api(w, '/api/notes')).status !== 403) fail('a removed person can still use the journal API');
  const lg = (await api(o, '/api/requests')).body.log;
  if (!lg.some((l) => l.email === w.email && l.action === 'removed' && l.by_email === OWNER)) fail('no "removed" log line');
  ok('owner removes someone: they wait again; logged with who did it');

  // 5. automatic places left: a new person joins straight away, and that is logged
  const a = await person(`early-${run}@example.test`, 1000000);
  await a.page.goto(URL);
  const acc = await api(a, '/api/account');
  if (acc.body.waiting) fail('with places left, a new person still waited');
  const lg2 = (await api(o, '/api/requests')).body.log;
  if (!lg2.some((l) => l.email === a.email && l.action === 'auto-approved')) fail('no "joined automatically" log line');
  ok('while automatic places are left, people join straight away (logged as "joined automatically")');

  // 6. the Request access form: "log in now" while places are left, otherwise saved for the owner
  const form = (email, limit) => b.newContext().then(async (ctx) => {
    if (limit != null) await ctx.addCookies([{ name: 'dev_auto_approve', value: String(limit), url: URL }]);
    const r = await ctx.request.post(URL + 'api/request', { headers: { 'x-seouk26': '1', 'content-type': 'application/json' }, data: { email, name: 'Test', note: '' } });
    const j = await r.json(); await ctx.close(); return j;
  });
  // earlier local runs use up the 3-per-day form limit for this machine: clear their test rows
  execSync(`npx wrangler d1 execute seouk26 --local -c wrangler.noai.jsonc --command "DELETE FROM access_requests WHERE email LIKE '%@example.test' AND ip_hash != 'login'"`, { stdio: 'ignore' });
  if (!(await form(`form-open-${run}@example.test`, 1000000)).open) fail('form did not say "log in now" with places left');
  const saved = await form(`form-wait-${run}@example.test`, 0);
  if (saved.open) fail('form said "log in now" with no places left');
  const st2 = (await api(o, '/api/requests')).body;
  if (!st2.requests.some((r) => r.email === `form-wait-${run}@example.test`)) fail('form request not saved for the owner');
  ok('Request access form: "you can log in now" while places are left; otherwise saved for the owner');

  for (const p of [w, o, a]) if (p.errors.length) fail('page errors: ' + p.errors.join(' | '));
  ok('no page errors');
  await b.close();
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
