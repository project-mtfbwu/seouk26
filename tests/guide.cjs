// The /guide page: readable signed out, install steps per device, links both ways, UX in light and dark.
// node tests/guide.cjs   (needs `wrangler dev` on :8787)
const { chromium, devices } = require('playwright');
const { uxCheck } = require('./ux.cjs');
const URL = process.env.SK_URL || 'http://localhost:8787/';
const ok = (m) => console.log('✓', m);
const fail = (m) => { throw new Error(m); };
(async () => {
  const b = await chromium.launch();
  for (const [name, dev, first] of [['iPhone', devices['iPhone 13'], 'Safari'], ['Android', devices['Pixel 7'], 'Chrome'], ['desktop', { viewport: { width: 1280, height: 900 } }, 'Chrome or Edge']]) {
    const c = await b.newContext({ ...dev }); const p = await c.newPage();
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(URL + 'guide');
    await p.getByRole('heading', { name: 'What is seouk26?' }).waitFor();
    const steps = await p.getByRole('tabpanel').innerText();
    if (!steps.includes(first)) fail(`${name}: wrong install steps first: ${steps}`);
    if (name === 'iPhone') {
      await uxCheck(p, 'guide (light)', {}); await p.screenshot({ path: 'test-results/guide-phone.png', fullPage: true });
      await p.emulateMedia({ colorScheme: 'dark' }); await uxCheck(p, 'guide (dark)', {}); await p.screenshot({ path: 'test-results/guide-phone-dark.png' });
      await p.emulateMedia({ colorScheme: 'light' });
      await p.getByRole('tab', { name: 'Android' }).click();
      if (!(await p.getByRole('tabpanel').innerText()).includes('Install app')) fail('tabs do not switch');
      if (await p.getByText(/passkey/i).count()) fail('guide mentions passkeys');
    }
    if (name === 'desktop') await p.screenshot({ path: 'test-results/guide-desktop.png' });
    if (errs.length) fail(`${name}: page errors ${errs.join(' | ')}`);
    ok(`${name}: guide opens signed out, shows the right install steps first`);
    await c.close();
  }
  const c = await b.newContext({ ...devices['iPhone 13'] }); const p = await c.newPage();
  await c.addCookies([{ name: 'dev_access_gate', value: '1', url: URL }]);
  await p.goto(URL); await p.getByRole('heading', { name: 'Your private journal.' }).waitFor();
  await p.getByRole('link', { name: 'How it works' }).click(); await p.getByRole('heading', { name: 'What is seouk26?' }).waitFor();
  ok('front page links to the guide');
  const s = await b.newContext({ ...devices['iPhone 13'] }); const sp = await s.newPage();
  await sp.goto(URL); await sp.getByRole('button', { name: 'Start my journal' }).click(); await sp.getByLabel('New entry').waitFor();
  await sp.goto(URL + '#/settings'); await sp.getByText('How to use seouk26').click(); await sp.waitForURL(/\/guide$/);
  ok('Settings links to the guide');
  await b.close();
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
