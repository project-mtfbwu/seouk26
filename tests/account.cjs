// Sign-in (Cloudflare Access, simulated locally with ACCESS_DEV=1 + a dev_access_email cookie).
// node tests/account.cjs   (needs `wrangler dev` on :8787)
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const ok = (m) => console.log('✓', m);
const EMAIL = `tester-${Date.now()}@example.test`;
(async () => {
  const b = await chromium.launch();
  const ctx = async (signedIn) => {
    const c = await b.newContext({ ...devices['Pixel 7'] });
    if (signedIn) await c.addCookies([{ name: 'dev_access_email', value: encodeURIComponent(EMAIL), url: URL }]);
    return c;
  };
  // 1. first signed-in device: straight into the journal, no phrase screens, no banner
  const A = await ctx(true); const a = await A.newPage();
  await a.goto(URL);
  await a.getByLabel('New entry').waitFor();
  if (await a.getByText('Save your recovery phrase').count()) throw new Error('recovery banner still shown');
  if (await a.getByRole('button', { name: 'Start my journal' }).count()) throw new Error('welcome shown while signed in');
  ok('signed in: opens straight into a new journal, no phrase screens, no recovery banner');
  await a.getByLabel('New entry').fill('hello from device A');
  await a.keyboard.press('Enter');
  await a.getByText('hello from device A').first().waitFor();
  await a.waitForFunction(() => document.body.innerText.includes('hello from device A'));
  await a.waitForTimeout(3000);
  // 2. second device, same login: same journal, nothing typed
  const B = await ctx(true); const bp = await B.newPage();
  await bp.goto(URL);
  await bp.getByText('hello from device A').first().waitFor({ timeout: 20000 });
  ok('second device with the same login opens the same journal and shows device A\'s entry');
  // 3. a device that already had its own journal, then signs in: asked which to keep
  const C = await ctx(false); const cp = await C.newPage();
  await cp.goto(URL);
  await cp.getByRole('button', { name: 'Start my journal' }).click();
  await cp.getByLabel('New entry').waitFor();
  await C.addCookies([{ name: 'dev_access_email', value: encodeURIComponent(EMAIL), url: URL }]);
  await cp.reload();
  await cp.getByRole('heading', { name: 'Which journal?' }).waitFor();
  await cp.getByRole('button', { name: "Open my account's journal" }).click();
  await cp.getByText('hello from device A').first().waitFor({ timeout: 20000 });
  ok('a device with its own journal is asked which to keep; picking the account opens it');
  // 4. Settings shows the account; Log out clears the journal from the device
  await bp.goto(URL + '#/settings');
  await bp.getByText(EMAIL).waitFor();
  bp.once('dialog', (d) => d.accept());
  const nav = bp.waitForURL(/cdn-cgi\/access\/logout/);
  await bp.getByRole('button', { name: /Log out/ }).click();
  await nav;
  const left = await bp.evaluate(() => localStorage.getItem('sk:phrase'));
  if (left) throw new Error('phrase left on device after log out');
  ok('Settings shows who is signed in; Log out removes the journal from the device and ends the sign-in');
  // 5. not signed in (no Access): unchanged first-run screen
  const D = await ctx(false); const dp = await D.newPage();
  await dp.goto(URL); await dp.getByRole('button', { name: 'Start my journal' }).waitFor();
  ok('without a sign-in the app still shows its own first-run screen');
  // 6. the server keeps no e-mail and no readable phrase
  const dump = execSync(`npx wrangler d1 execute seouk26 --local --json --command "SELECT * FROM accounts"`, { env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } }).toString();
  const phrase = await a.evaluate(() => localStorage.getItem('sk:phrase'));
  if (dump.includes(EMAIL) || dump.includes(phrase.split(' ').slice(0, 3).join(' '))) throw new Error('accounts table holds the e-mail or phrase in the clear');
  ok('accounts table holds neither the e-mail nor the phrase in readable form');
  // 7. the account API refuses a forged request without the app header and without sign-in
  const r1 = await bp.request.put(URL + 'api/account', { data: { phrase: phrase } });
  const r2 = await D.request.put(URL + 'api/account', { data: { phrase }, headers: { 'x-seouk26': '1' } });
  if (r1.status() !== 400 || r2.status() !== 401) throw new Error(`api guards: ${r1.status()} ${r2.status()}`);
  ok('account API: 400 without the app header, 401 when not signed in');
  console.log('all account checks passed');
  await b.close();
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
