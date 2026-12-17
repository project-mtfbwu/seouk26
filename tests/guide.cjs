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
    const steps = await p.getByRole('tabpanel', { name: /steps/ }).innerText();
    if (!steps.includes(first)) fail(`${name}: wrong install steps first: ${steps}`);
    if (name === 'iPhone') {
      await uxCheck(p, 'guide (light)', {}); await p.screenshot({ path: 'test-results/guide-phone.png', fullPage: true });
      await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(500); await uxCheck(p, 'guide (dark)', {}); await p.screenshot({ path: 'test-results/guide-phone-dark.png' });
      await p.emulateMedia({ colorScheme: 'light' });
      await p.getByRole('tab', { name: 'Android' }).click();
      if (!(await p.getByRole('tabpanel', { name: /steps/ }).innerText()).includes('Install app')) fail('tabs do not switch');
      if (await p.getByText(/passkey/i).count()) fail('guide mentions passkeys');
      // clips: the hero plays by itself, has a pause button, and all six feature clips exist
      await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
      await p.waitForFunction(() => { const v = document.querySelector('.gd-hero video'); return v && !v.paused && v.currentTime > 0.3; }, null, { timeout: 15000 });
      await p.getByRole('button', { name: /^Pause: A voice note/ }).click();
      if (!(await p.evaluate(() => document.querySelector('.gd-hero video').paused))) fail('pause button did not pause');
      if (await p.locator('.gd-features video').count() !== 6) fail('expected 6 feature clips');
      const sizes = await p.evaluate(async () => Promise.all([...document.querySelectorAll('video source')].map(async (v) => { const r = await fetch(v.src, { headers: { range: 'bytes=0-99' } }); return [r.status, r.headers.get('content-type')]; })));
      if (sizes.some(([st, ty]) => !(st === 206 || st === 200) || !/video\/(mp4|webm)/.test(ty))) fail('clips not served as video: ' + JSON.stringify(sizes));
      // the flow chart moves on by itself
      const flow = p.locator('.gd-flow').first(); await flow.scrollIntoViewIfNeeded();
      const at = () => flow.locator('li.on .gd-node b').textContent();
      const a0 = await at(); await p.waitForTimeout(2300); if ((await at()) === a0) fail('flow chart did not advance');
      ok('clips play and pause, flow chart animates');
      await p.screenshot({ path: 'test-results/guide-flow.png' });
      // Encryption tab: real scramble, tamper refused, UX both themes
      await p.getByRole('navigation', { name: 'Guide' }).getByRole('link', { name: 'Encryption 101' }).click();
      await p.getByRole('heading', { name: 'Encryption 101' }).waitFor();
      if (!(await p.evaluate(() => location.hash === '#encryption'))) fail('tab not in the URL');
      await p.waitForFunction(() => { const v = document.querySelector('.gd-square video'); return v && !v.paused && v.currentTime > 0.3; }, null, { timeout: 15000 });
      const ct = p.locator('.gd-try-ct'); const c1 = await ct.textContent();
      await p.getByLabel('Type something').fill('Coffee with Sam. Felt great.'); await p.waitForTimeout(200);
      if ((await ct.textContent()) === c1 || /Coffee/.test(await ct.textContent())) fail('scramble does not change or shows the text');
      if (!(await p.locator('.gd-try-ok').textContent()).includes('Coffee with Sam')) fail('phone did not open it');
      await p.getByRole('button', { name: 'Change one bit on the server' }).click();
      await p.getByText('Refused: someone changed it').waitFor();
      for (const n of ['key', 'seal']) if (!(await p.locator(`video source[src="/guide/${n}.mp4"]`).count())) fail(`${n} explainer missing`);
      const img = p.locator('img[src="/guide/server-view.webp"]'); await img.scrollIntoViewIfNeeded();
      await p.waitForFunction(() => { const i = document.querySelector('img[src="/guide/server-view.webp"]'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 10000 });
      if (!/Coffee with Sam/.test(await img.getAttribute('alt'))) fail('server picture alt text missing');
      await uxCheck(p, 'encryption tab (light)', {}); await p.screenshot({ path: 'test-results/guide-encryption.png', fullPage: true });
      await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(500); await uxCheck(p, 'encryption tab (dark)', {}); await p.emulateMedia({ colorScheme: 'light' });
      ok('Encryption 101 tab: live scramble, tamper is refused, key + seal explainers and real server picture, linked by URL');
      // Who it's for tab
      await p.goto(URL + 'guide#who'); await p.getByRole('heading', { name: "Who it's for" }).waitFor();
      for (const h of ['The founder', 'The D2C founder or business owner', 'The developer building an app', 'The artist', 'Preparing for something', 'Just living your life']) await p.getByRole('heading', { name: h }).waitFor();
      if ((await p.getByRole('heading', { name: 'How seouk26 helps' }).count()) !== 6) fail('"How seouk26 helps" missing on a scenario');
      if ((await p.locator('.gd-want').count()) !== 6) fail('"What you want" missing on a scenario');
      await uxCheck(p, 'who tab (light)', {}); await p.screenshot({ path: 'test-results/guide-who.png', fullPage: true });
      await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(500); await uxCheck(p, 'who tab (dark)', {}); await p.emulateMedia({ colorScheme: 'light' });
      await p.goto(URL + 'guide'); await p.getByRole('navigation', { name: 'Guide' }).getByRole('link', { name: "Who it's for" }).click();
      await p.getByRole('heading', { name: 'The founder' }).waitFor();
      if (!(await p.evaluate(() => location.hash === '#who'))) fail('header link did not open Who it’s for');
      if (await p.getByRole('navigation', { name: 'Guide' }).getByRole('link', { name: "Who it's for" }).getAttribute('aria-current') !== 'page') fail('header does not mark the current page');
      ok("Who it's for: six day-in-the-life scenarios with pictures first, opened from the header");
      // Share and Ask pages
      await p.getByRole('navigation', { name: 'Guide' }).getByRole('link', { name: /Share/ }).click();
      await p.getByRole('heading', { name: 'Share your day', level: 1 }).waitFor();
      for (const h of ['1. Make a card', '2. Use your own photo or video', '3. Share one entry as a link', 'What people see']) await p.getByRole('heading', { name: h }).waitFor();
      if ((await p.locator('#p-share video').count()) < 4) fail('Share page is missing clips');
      await uxCheck(p, 'share page (light)', {}); await p.screenshot({ path: 'test-results/guide-share.png', fullPage: true });
      await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(500); await uxCheck(p, 'share page (dark)', {}); await p.emulateMedia({ colorScheme: 'light' });
      await p.getByRole('navigation', { name: 'Guide' }).getByRole('link', { name: 'Ask' }).click();
      await p.getByRole('heading', { name: 'Ask', level: 1 }).waitFor();
      for (const h of ['See it answer', 'What you can ask', 'How to ask well', 'What happens when you ask', 'Questions people like you ask']) await p.getByRole('heading', { name: h }).waitFor();
      await p.getByRole('button', { name: 'How did this month compare with last month?' }).click();
      await p.locator('.gd-bub.me', { hasText: 'How did this month compare' }).waitFor();
      if ((await p.locator('.gd-askwho li').count()) !== 6) fail('Ask: not one row of questions per scenario');
      await uxCheck(p, 'ask page (light)', {}); await p.screenshot({ path: 'test-results/guide-ask.png', fullPage: true });
      await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(500); await uxCheck(p, 'ask page (dark)', {}); await p.emulateMedia({ colorScheme: 'light' });
      if (!(await p.evaluate(() => location.hash === '#ask'))) fail('Ask page has no link of its own');
      ok('Share your day and Ask pages: clips, steps, live chat example, questions per scenario');
      await p.goto(URL + 'guide#encryption'); await p.getByRole('heading', { name: 'Encryption 101' }).waitFor();
      await p.getByRole('navigation', { name: 'Guide' }).getByRole('link', { name: 'How to use' }).click(); await p.getByRole('heading', { name: 'What is seouk26?' }).waitFor();
      const inst = p.locator('.gd-install'); await inst.scrollIntoViewIfNeeded(); await p.waitForTimeout(2400);
      await p.screenshot({ path: 'test-results/guide-install.png' });
    }
    if (name === 'desktop') await p.screenshot({ path: 'test-results/guide-desktop.png' });
    if (errs.length) fail(`${name}: page errors ${errs.join(' | ')}`);
    ok(`${name}: guide opens signed out, shows the right install steps first`);
    await c.close();
  }
  { const c = await b.newContext({ ...devices['iPhone 13'], reducedMotion: 'reduce' }); const p = await c.newPage();
    await p.goto(URL + 'guide'); await p.waitForTimeout(2500);
    if (await p.evaluate(() => [...document.querySelectorAll('video')].some((v) => !v.paused))) fail('a clip plays with reduced motion');
    const f = p.locator('.gd-flow li.on .gd-node b').first(); const t0 = await f.textContent(); await p.waitForTimeout(2300);
    if ((await f.textContent()) !== t0) fail('flow moves with reduced motion');
    await uxCheck(p, 'guide (reduced motion)', {});
    ok('reduced motion: nothing plays or moves by itself'); await c.close(); }
  const c = await b.newContext({ ...devices['iPhone 13'] }); const p = await c.newPage();
  await c.addCookies([{ name: 'dev_access_gate', value: '1', url: URL }]);
  await p.goto(URL); await p.getByRole('heading', { name: 'Your private journal.' }).waitFor();
  await p.getByRole('navigation', { name: 'Guide' }).getByRole('link', { name: 'How to use' }).click(); await p.getByRole('heading', { name: 'What is seouk26?' }).waitFor();
  ok('front page links to the guide');
  const s = await b.newContext({ ...devices['iPhone 13'] }); const sp = await s.newPage();
  await sp.goto(URL); await sp.getByRole('button', { name: 'Start my journal' }).click(); await sp.getByLabel('New entry').waitFor();
  await sp.goto(URL + '#/settings'); await sp.getByText('How to use seouk26').click(); await sp.waitForURL(/\/guide$/);
  ok('Settings links to the guide');
  await s.addCookies([{ name: 'dev_access_email', value: encodeURIComponent(`guide-${Date.now()}@example.test`), url: URL }, { name: 'dev_auto_approve', value: '1000', url: URL }]);
  await sp.goto(URL + 'guide'); await sp.getByRole('link', { name: 'Open app' }).waitFor();
  if (await sp.getByRole('heading', { name: '1. Get in' }).count()) fail('signed in, but the guide still shows "Get in"');
  if (await sp.getByRole('link', { name: 'Log in' }).count()) fail('signed in, but the guide shows Log in');
  ok('signed in: the guide shows Open app, no Log in or Get in steps');
  await b.close();
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
