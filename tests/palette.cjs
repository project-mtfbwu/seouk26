// ⌘K: results show a second line with the matching words, and a preview of the highlighted entry.
// node tests/palette.cjs   (needs `wrangler dev` on :8787)
const { chromium, devices } = require('playwright');
const { uxCheck } = require('./ux.cjs');
const URL = process.env.SK_URL || 'http://localhost:8787/';
const ok = (m) => console.log('✓', m);
const fail = (m) => { throw new Error(m); };
(async () => {
  const b = await chromium.launch();
  for (const [name, dev] of [['desktop', { viewport: { width: 1280, height: 900 } }], ['phone', devices['iPhone 13']]]) {
    const c = await b.newContext({ ...dev }); await c.addInitScript(() => localStorage.setItem('sk:test', '1'));
    const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(URL); await p.waitForFunction(() => window.__sk && window.__sk.getState().keys);
    await p.evaluate(() => {
      const s = window.__sk;
      s.createNote('journal', { body: 'Long walk by the river after the supplier call. Felt calm.', mood: '😊' });
      s.createNote('note', { body: 'Packing list\nPassport\nCharger', tags: ['travel'] });
      s.createNote('task', { title: 'Supplier follow-ups', tasks: [{ id: 'a', text: 'Call supplier Friday', done: false }, { id: 'b', text: 'Reorder boxes', done: true }] });
    });
    if (name === 'desktop') await p.keyboard.press('Control+k'); else await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true })));
    const box = p.getByRole('combobox', { name: 'Command menu' }).or(p.getByRole('textbox', { name: 'Command menu' }));
    await box.waitFor(); await box.fill('supplier');
    const first = p.getByRole('option').filter({ has: p.locator('.pal-two') }).first(); await first.waitFor();
    const marks = await p.locator('.pal-item mark').count();
    if (!marks) fail(`${name}: matching words are not highlighted in results`);
    const sub = await p.locator('.pal-two em').first().textContent();
    if (!sub || !/supplier/i.test(sub)) fail(`${name}: second line does not show the match: ${sub}`);
    if (name === 'desktop') {
      const pv = p.getByRole('complementary', { name: 'Preview' }); await pv.waitFor();
      await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(200);
      const t = await pv.textContent();
      if (!/supplier/i.test(t ?? '')) fail('preview does not follow the highlighted result');
      await uxCheck(p, 'palette (light)', { scope: '.palette' }); await p.screenshot({ path: 'test-results/palette-desktop.png' });
      await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(300); await uxCheck(p, 'palette (dark)', { scope: '.palette' });
      ok('desktop: two-line results with highlights, preview pane follows the arrow keys');
    } else {
      if (await p.getByRole('complementary', { name: 'Preview' }).isVisible().catch(() => false)) fail('phone: preview pane squeezes the list');
      await uxCheck(p, 'palette (phone)', { scope: '.palette' }); await p.screenshot({ path: 'test-results/palette-phone.png' });
      ok('phone: two-line results with highlights, no side pane');
    }
    if (errs.length) fail(`${name}: page errors ${errs.join(' | ')}`);
    await c.close();
  }
  await b.close();
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
