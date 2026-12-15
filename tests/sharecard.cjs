// Share card: node tests/sharecard.cjs [screenshot-dir]   (needs `wrangler dev` on :8787)
const { chromium, devices } = require('playwright');
const fs = require('fs');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const OUT = process.argv[2] || 'test-results/share'; fs.mkdirSync(OUT, { recursive: true });
const ok = (m) => console.log('✓', m);
(async () => {
  const b = await chromium.launch();
  const c = await b.newContext({ ...devices['Pixel 7'], acceptDownloads: true });
  const p = await c.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => {
    localStorage.setItem('sk:test', '1');
    window.__shared = null;
    navigator.canShare = () => true;
    navigator.share = async (d) => { window.__shared = { n: d.files.length, type: d.files[0].type, size: d.files[0].size, title: d.title }; };
  });
  await p.goto(URL);
  await p.waitForFunction(() => window.__sk && window.__sk.getState().ready && window.__sk.getState().keys);
  await p.evaluate(async () => {
    const s = window.__sk;
    const now = Date.now(), D = 86400000;
    for (let k = 0; k < 3; k++) s.createNote('journal', { body: `day ${k}`, createdAt: now - k * D });
    for (let k = 0; k < 5; k++) s.createNote('journal', { attachments: [{ kind: 'video', blobId: 'v' + k, mime: 'video/webm', duration: 40, size: 1 }] });
    for (let k = 0; k < 2; k++) s.createNote('journal', { attachments: [{ kind: 'audio', blobId: 'a' + k, mime: 'audio/webm', duration: 50, size: 1 }] });
    s.createNote('note', { title: 'Idea' });
  });
  await p.waitForTimeout(1500);
  // entry from the Journal header
  await p.getByRole('button', { name: 'Share my day' }).click();
  await p.locator('.share canvas').waitFor();
  const painted = () => p.evaluate(() => { const cv = document.querySelector('.share canvas'); if (!cv || cv.width < 1000) return false; const d = cv.getContext('2d').getImageData(cv.width / 2, cv.height / 4, 1, 1).data; return d[0] + d[1] + d[2] > 0; });
  await p.waitForFunction(() => { const cv = document.querySelector('.share canvas'); return cv && cv.width === 1080 && cv.height === 1920; }, null, { timeout: 10000 });
  await p.waitForTimeout(600);
  if (!(await painted())) throw new Error('card not drawn');
  const label = await p.locator('.share canvas').getAttribute('aria-label');
  if (!/5 video logs/.test(label) || !/2 voice notes/.test(label) || !/on a roll/.test(label)) throw new Error('card text wrong: ' + label);
  ok(`story card drawn 1080×1920 with today's numbers and a 3-day streak line`);
  await p.screenshot({ path: `${OUT}/share-story.png` });
  // background, size, line, stats toggle
  await p.getByRole('radio', { name: 'Two moons' }).click();
  await p.getByRole('group', { name: 'Size' }).getByRole('button', { name: 'Square' }).click();
  await p.waitForFunction(() => document.querySelector('.share canvas').height === 1080);
  await p.getByLabel('Line', { exact: true }).fill('Shipping it today');
  await p.getByRole('button', { name: /^2 voice notes/ }).click();
  await p.waitForTimeout(400);
  const l2 = await p.locator('.share canvas').getAttribute('aria-label');
  if (!/Shipping it today/.test(l2) || /voice notes/.test(l2)) throw new Error('line or hidden stat not applied: ' + l2);
  ok('square size, another background, own line, a stat hidden');
  await p.screenshot({ path: `${OUT}/share-square.png` });
  // own photo stays local: no request carries it
  const reqs = []; p.on('request', (r) => { if (r.method() !== 'GET') reqs.push(r.url()); });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAHUlEQVR4nGP4z8BAEmIY1TCqYVTDqIZRDcNWAwBbIP8B3ZJ4LgAAAABJRU5ErkJggg==', 'base64');
  await p.getByRole('tab', { name: 'My photo' }).click();
  await p.locator('.sh-photo input').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: png });
  await p.getByLabel('Retro dither my photo').waitFor();
  await p.getByLabel('Retro dither my photo').check();
  await p.waitForTimeout(400);
  if ((await p.getByRole('button', { name: 'Use my photo', pressed: true }).count()) !== 1) throw new Error('photo not selected');
  ok('My photo tab: own photo used, with the optional retro dither');
  await p.getByRole('tab', { name: 'Landscapes' }).click();
  await p.locator('.sh-quick-photo input').setInputFiles({ name: 'me2.png', mimeType: 'image/png', buffer: png });
  if (!(await p.getByRole('tab', { name: 'My photo', selected: true }).count())) throw new Error('quick photo did not open My photo');
  ok('"Use my photo" on the preview picks a photo in one tap');
  // save + share
  const dl = p.waitForEvent('download');
  await p.getByRole('button', { name: 'Save image' }).click();
  const file = await (await dl).path();
  const head = fs.readFileSync(file).subarray(0, 24);
  const w = head.readUInt32BE(16), h = head.readUInt32BE(20);
  if (w !== 1080 || h !== 1080) throw new Error(`saved image is ${w}×${h}`);
  ok(`Save image downloads a 1080×1080 PNG (${fs.statSync(file).size >> 10} KB)`);
  await p.getByRole('button', { name: 'Share', exact: true }).click();
  await p.waitForFunction(() => window.__shared);
  const sh = await p.evaluate(() => window.__shared);
  if (sh.n !== 1 || sh.type !== 'image/png') throw new Error('share payload: ' + JSON.stringify(sh));
  ok(`Share hands one image to the phone's share sheet (${sh.type}, "${sh.title}")`);
  if (reqs.length) throw new Error('requests sent while making the card: ' + reqs.join(', '));
  ok('nothing was uploaded while making or sharing the card');
  // week, from the Ask overview
  await p.goto(URL + '#/ask');
  await p.getByRole('button', { name: 'This week' }).click();
  await p.locator('.ov-share').click();
  await p.waitForFunction(() => /My week/.test(document.querySelector('.share canvas')?.getAttribute('aria-label') || ''));
  ok('Ask → This week → Share opens the week card');
  // iPhone: Save goes to Photos through the share sheet, or press-and-hold when sharing files isn't available
  for (const canShare of [true, false]) {
    const ic = await b.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined });
    const ip = await ic.newPage();
    await ip.addInitScript((cs) => {
      localStorage.setItem('sk:test', '1'); window.__shared = null;
      navigator.canShare = () => cs; navigator.share = async (d) => { window.__shared = { n: d.files.length, type: d.files[0].type }; };
    }, canShare);
    await ip.goto(URL + '#/share'); await ip.locator('.share canvas').waitFor(); await ip.waitForTimeout(500);
    await ip.getByRole('button', { name: 'Save to Photos' }).click();
    if (canShare) { await ip.waitForFunction(() => window.__shared); ok("iPhone: Save to Photos opens the share sheet with the image (its Save Image puts it in Photos)"); }
    else {
      await ip.getByRole('dialog', { name: 'Save to Photos' }).getByRole('img', { name: 'Your share card' }).waitFor();
      await ip.getByRole('button', { name: 'Done' }).click();
      ok('iPhone without file sharing: shows the card to press and hold → Save to Photos');
    }
    await ic.close();
  }
  if (errors.length) throw new Error('page errors: ' + errors.join('; '));
  console.log('all share card checks passed');
  await b.close();
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
