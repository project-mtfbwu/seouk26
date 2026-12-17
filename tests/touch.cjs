// Touch behaviour on a phone: scrolling must never seek, select text or open the hold menu.
// node tests/touch.cjs   (needs `wrangler dev` on :8787)
const { chromium, devices } = require('playwright');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const ok = (m) => console.log('✓', m);
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const c = await b.newContext({ ...devices['Pixel 7'], permissions: ['camera', 'microphone'] });
  const p = await c.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => localStorage.setItem('sk:test', '1'));
  await p.goto(URL);
  await p.waitForFunction(() => window.__sk && window.__sk.getState().ready);
  const start = p.getByRole('button', { name: 'Start my journal' });
  if (await start.isVisible().catch(() => false)) await start.click();
  await p.waitForFunction(() => window.__sk.getState().keys);
  // a long feed: text posts, then a voice note in the middle of the screen
  await p.evaluate(() => { for (let i = 0; i < 12; i++) window.__sk.createNote('journal', { body: `Entry ${i}: a positive mindset, I think I got my flow back` }); });
  const mic = p.getByLabel('Hold to record a voice note');
  const mb = await mic.boundingBox();
  await p.mouse.move(mb.x + mb.width / 2, mb.y + mb.height / 2); await p.mouse.down(); await p.waitForTimeout(1500); await p.mouse.up();
  await p.waitForFunction(() => document.querySelectorAll('.post .vn').length === 1, null, { timeout: 10000 });
  await p.evaluate(() => { window.scrollTo(0, 0); });
  const cdp = await c.newCDPSession(p);
  const swipe = async (x, y, dy, rest = 0) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    if (rest) await p.waitForTimeout(rest);
    for (let i = 1; i <= 15; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (i % 2), y: y + (dy * i) / 15 }] }); await p.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await p.waitForTimeout(500);
  };
  const wave = p.locator('.vn-wave').first();
  await wave.evaluate((e) => e.scrollIntoView({ block: 'center' })); await p.waitForTimeout(300);
  const wb = await wave.boundingBox();
  const y0 = await p.evaluate(() => scrollY);
  const dot0 = await p.locator('.vn-dot').first().getAttribute('style');
  // 1) swipe up starting ON the waveform → the page scrolls; nothing seeks; no menu; no selection
  await swipe(wb.x + wb.width / 2, wb.y + wb.height / 2, -250);
  const y1 = await p.evaluate(() => scrollY);
  if (y1 <= y0 + 50) throw new Error(`page did not scroll from the waveform (${y0} → ${y1})`);
  if ((await p.locator('.vn-dot').first().getAttribute('style')) !== dot0) throw new Error('swipe seeked the voice note');
  if (await p.locator('.pm').count()) throw new Error('hold menu opened while scrolling');
  if (await p.evaluate(() => String(getSelection()))) throw new Error('text got selected while scrolling');
  ok(`swipe starting on a voice note scrolls the page (${y0} → ${y1}), no seek, no menu, no selection`);
  // 2) a slow swipe that rests ~300 ms first (finger lands, then scrolls) → still no menu
  const pb = await p.locator('.post .post-text').nth(4).boundingBox();
  const yb = await p.evaluate(() => scrollY);
  await swipe(pb.x + 40, pb.y + 10, -200, 300);
  if ((await p.evaluate(() => scrollY)) <= yb + 50) throw new Error('slow swipe did not scroll');
  if (await p.locator('.pm').count()) throw new Error('hold menu opened on a slow scroll');
  if (await p.evaluate(() => String(getSelection()))) throw new Error('text got selected on a slow scroll');
  ok('finger rests then scrolls: no hold menu, no text selection');
  // 3) posts are not selectable on a phone; the entry page still is
  const sel = await p.locator('.post .post-text').first().evaluate((e) => getComputedStyle(e).userSelect);
  if (sel !== 'none') throw new Error(`post text selectable on phone (${sel})`);
  ok('post text is not selectable on a phone (hold opens the menu instead)');
  // 4) a tap on the waveform seeks; a sideways drag seeks
  await wave.scrollIntoViewIfNeeded(); await p.waitForTimeout(200);
  const wb2 = await wave.boundingBox();
  await p.touchscreen.tap(wb2.x + wb2.width * 0.6, wb2.y + wb2.height / 2);
  await p.waitForFunction(() => /left: [1-9]/.test(document.querySelector('.vn-dot').getAttribute('style')), null, { timeout: 5000 });
  ok('tap on the waveform seeks');
  // 5) hold → menu with Copy text (on a post that is on screen now)
  const tp = p.locator('.post .post-text').nth(2); await tp.evaluate((e) => e.scrollIntoView({ block: 'center' })); await p.waitForTimeout(300);
  const hb = await tp.boundingBox();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: hb.x + 30, y: hb.y + hb.height / 2 }] });
  await p.waitForTimeout(700);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.locator('.pm').waitFor({ timeout: 3000 });
  await p.waitForTimeout(400);
  await p.getByRole('button', { name: 'Copy text' }).waitFor();
  ok('hold still opens the menu, with Copy text');
  if (errors.length) throw new Error('page errors: ' + errors.join('; '));
  console.log('all touch checks passed');
  await b.close();
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
