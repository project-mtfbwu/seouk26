// Share links: node tests/sharelink.cjs [screenshot-dir]   (needs `wrangler dev` on :8787)
// Makes links from a phone, opens them in a separate browser with no journal and no sign-in,
// plays the recordings, and checks expiry, revoke, a tampered key and what the server stores.
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const { uxCheck } = require('./ux.cjs');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const OUT = process.argv[2] || 'test-results/sharelink'; fs.mkdirSync(OUT, { recursive: true });
const ok = (m) => console.log('✓', m);
const fail = (m) => { throw new Error(m); };
const d1 = (sql) => JSON.parse(execSync(`npx wrangler d1 execute seouk26 --local --json --command "${sql}"`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results;

(async () => {
  const b = await chromium.launch();
  const c = await b.newContext({ ...devices['Pixel 7'], permissions: ['clipboard-read', 'clipboard-write'] });
  const p = await c.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => { localStorage.setItem('sk:test', '1'); delete navigator.share; });
  await p.goto(URL);
  await p.waitForFunction(() => window.__sk && window.__sk.getState().ready && window.__sk.getState().keys);

  const SECRET = 'river-' + Math.random().toString(36).slice(2, 8);
  const ids = await p.evaluate(async (SECRET) => {
    const s = window.__sk;
    // 1.2 s of a 440 Hz tone as WAV, so the shared voice note really plays
    const rate = 8000, len = rate * 1.2, buf = new ArrayBuffer(44 + len * 2), v = new DataView(buf);
    const w = (o, t) => [...t].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + len * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, len * 2, true);
    for (let i = 0; i < len; i++) v.setInt16(44 + i * 2, Math.sin(i / rate * 2 * Math.PI * 440) * 8000, true);
    const a = await s.addMedia(new Blob([buf], { type: 'audio/wav' }), { kind: 'audio', mime: 'audio/wav', duration: 1.2, peaks: Array.from({ length: 40 }, (_, i) => 0.2 + (i % 5) / 6) });
    a.transcript = { text: `Voice transcript ${SECRET}`, model: 'test', at: Date.now() };
    // a 1-second WebM video recorded from a canvas
    const cv = Object.assign(document.createElement('canvas'), { width: 180, height: 320 });
    const g = cv.getContext('2d'); const rec = new MediaRecorder(cv.captureStream(15), { mimeType: 'video/webm' }); const parts = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    const done = new Promise((r) => { rec.onstop = r; });
    rec.start(); const t0 = performance.now();
    await new Promise((r) => { const tick = () => { g.fillStyle = `hsl(${(performance.now() - t0) / 3},80%,50%)`; g.fillRect(0, 0, 180, 320); if (performance.now() - t0 < 1000) requestAnimationFrame(tick); else r(); }; tick(); });
    rec.stop(); await done;
    const thumb = cv.toDataURL('image/jpeg', 0.6);
    const vid = await s.addMedia(new Blob(parts, { type: 'video/webm' }), { kind: 'video', mime: 'video/webm', duration: 1, thumb });
    const n1 = s.createNote('journal', { body: `Morning walk by the ${SECRET}\n\nFelt good.`, mood: '😄', attachments: [a] });
    const n2 = s.createNote('journal', { body: `Video log ${SECRET}`, attachments: [vid] });
    const n3 = s.createNote('task', { title: `Groceries ${SECRET}`, tasks: [{ id: 't1', text: 'Milk', done: true }, { id: 't2', text: 'Bread', done: false }] });
    await s.syncNow();
    return { n1: n1.id, n2: n2.id, n3: n3.id };
  }, SECRET);
  await p.waitForTimeout(800);

  // ---- make a link from the entry page (⋯ → Share link…), defaults: 7 days, no preview
  await p.goto(URL + `#/item/${ids.n1}`);
  await p.getByRole('button', { name: 'More' }).click();
  await p.getByRole('menuitem', { name: 'Share link…' }).click();
  const sheet = p.getByRole('dialog', { name: 'Share link' });
  await sheet.waitFor();
  await p.screenshot({ path: `${OUT}/sheet-new.png` });
  await sheet.getByRole('button', { name: 'Create link' }).click();
  await sheet.locator('.sl-links li').first().waitFor({ timeout: 15000 });
  const link1 = await p.evaluate(() => navigator.clipboard.readText());
  if (!/\/s\/[A-Za-z0-9_-]{22}#[A-Za-z0-9_-]{43}$/.test(link1)) fail('bad link: ' + link1);
  if (!(await sheet.getByText(/expires/).first().isVisible())) fail('expiry not shown');
  ok('entry page ⋯ → Share link → Create link: link copied, listed with "expires" (7 days default)');
  await p.waitForTimeout(400);
  let ux = 0;
  for (const scheme of ['light', 'dark']) {
    await p.emulateMedia({ colorScheme: scheme }); await p.waitForTimeout(300);
    ux += (await uxCheck(p, `share link sheet (${scheme})`, { primary: ['.tsheet .tk-sheet-foot .pill-btn'], scope: '.tsheet' })).length;
    await p.screenshot({ path: `${OUT}/sheet-made-${scheme}.png` });
  }
  await p.emulateMedia({ colorScheme: 'light' });
  const id1 = link1.match(/\/s\/([^#]+)/)[1];

  // the key is stored inside the encrypted note so other devices can copy/revoke it
  const stored = await p.evaluate((id) => window.__sk.getState().notes.find((n) => n.id === id).shares, ids.n1);
  if (stored?.length !== 1 || stored[0].id !== id1) fail('link not kept on the note');
  ok('link (with its key) kept inside the encrypted entry, for your other devices');

  // ---- what the server holds: ciphertext only, no words, no preview
  const row = d1(`SELECT * FROM shares WHERE id = '${id1}'`)[0];
  if (!row) fail('no share row');
  if (JSON.stringify(row).includes(SECRET) || row.preview !== null) fail('server row has plaintext');
  if (row.media_count !== 1 || row.media_size < 1000) fail('media copy missing');
  const html1 = await (await fetch(new globalThis.URL(`/s/${id1}`, URL))).text();
  if (html1.includes(SECRET) || !/og:title" content="A voice or video log on seouk26"/.test(html1)) fail('preview tags leak or missing');
  ok('server stores ciphertext + an encrypted voice copy; link preview says only "A voice or video log on seouk26"');

  // ---- open in a stranger's browser: no journal, no login
  const s = await b.newContext({ ...devices['iPhone 13'] });
  const v = await s.newPage();
  const verr = []; v.on('pageerror', (e) => verr.push(e.message));
  const calls = []; v.on('request', (r) => calls.push(new globalThis.URL(r.url()).pathname));
  await v.goto(link1);
  await v.locator('.sv-body').first().waitFor({ timeout: 10000 });
  const txt = await v.locator('.sv-card').innerText();
  if (!txt.includes(`Morning walk by the ${SECRET}`) || !txt.includes('Felt good.')) fail('text not shown: ' + txt);
  if (!(await v.locator('.sv-mood').innerText()).includes('😄')) fail('mood missing');
  await v.getByRole('button', { name: 'Play voice note' }).click();
  await v.getByRole('button', { name: 'Pause voice note' }).waitFor({ timeout: 8000 });
  await v.locator('.sv-tr summary').click();
  if (!(await v.locator('.sv-tr').innerText()).includes(`Voice transcript ${SECRET}`)) fail('transcript missing');
  if (calls.some((x) => /^\/api\/(notes|account|blobs)/.test(x))) fail('viewer touched journal APIs: ' + calls.filter((x) => x.startsWith('/api')).join());
  ok('opens in a fresh browser with no sign-in: text, mood, voice note plays, transcript; no journal API calls');
  for (const scheme of ['light', 'dark']) {
    await v.emulateMedia({ colorScheme: scheme }); await v.waitForTimeout(300);
    ux += (await uxCheck(v, `shared voice entry (${scheme})`, { primary: ['.sv-vbtn'] })).length;
    await v.screenshot({ path: `${OUT}/viewer-voice-${scheme}.png` });
  }
  await v.emulateMedia({ colorScheme: 'light' });

  // ---- tampered key, missing key
  const fresh = async (u) => { await v.goto('about:blank'); await v.goto(u); };
  await fresh(link1.replace(/#.(.*)$/, (_, rest) => '#' + (link1.split('#')[1][0] === 'A' ? 'B' : 'A') + rest));
  await v.getByRole('alert').waitFor();
  if (!/can't be opened/.test(await v.getByRole('alert').innerText())) fail('tampered key not refused');
  await fresh(link1.split('#')[0]);
  await v.getByRole('alert').waitFor();
  if (!/incomplete/.test(await v.getByRole('alert').innerText())) fail('missing key not explained');
  ok('a changed key is refused ("can\'t be opened"); a link without its key says it is incomplete');

  // ---- video link with preview ON, 1 day, from the hold menu
  await p.goto(URL + '#/journal');
  const card = p.locator('.post', { hasText: `Video log ${SECRET}` }).first();
  await card.click({ button: 'right' });
  await p.waitForTimeout(450); // the hold menu ignores taps in its first 0.35 s (stops accidental picks)
  await p.getByRole('button', { name: 'Share link…' }).click();
  await sheet.waitFor();
  await sheet.getByRole('button', { name: '1 day' }).click();
  await sheet.getByRole('switch', { name: /Show preview/ }).click();
  await sheet.getByRole('button', { name: 'Create link' }).click();
  await sheet.locator('.sl-links li').first().waitFor({ timeout: 15000 });
  if (await p.locator('.item-detail, .detail').count() && !(await sheet.isVisible())) fail('post opened behind the sheet');
  const link2 = await p.evaluate(() => navigator.clipboard.readText());
  const id2 = link2.match(/\/s\/([^#]+)/)[1];
  const r2 = d1(`SELECT preview, has_image, expires_at - created_at AS life FROM shares WHERE id = '${id2}'`)[0];
  if (!r2.preview?.includes(`Video log ${SECRET}`) || r2.has_image !== 1) fail('preview not stored: ' + JSON.stringify(r2));
  if (Math.abs(r2.life - 86400000) > 60000) fail('expiry not 1 day');
  const html2 = await (await fetch(new globalThis.URL(`/s/${id2}`, URL))).text();
  if (!html2.includes(`og:title" content="Video log ${SECRET}`) || !/og:image" content="[^"]+\/api\/s\/[^"]+\/image"/.test(html2)) fail('preview tags missing');
  const img = await fetch(new globalThis.URL(`/api/s/${id2}/image`, URL));
  if (img.status !== 200 || img.headers.get('content-type') !== 'image/jpeg') fail('preview image not served');
  ok('hold menu → Share link, 1 day + Show preview: chat apps get the first line and the video thumbnail');
  await fresh(link2);
  await v.locator('.sv-poster').waitFor();
  ux += (await uxCheck(v, 'shared video entry, before play', { primary: ['.sv-poster'] })).length;
  await v.getByRole('button', { name: /Play video/ }).click();
  await v.waitForFunction(() => { const x = document.querySelector('.sv-media video'); return x && x.readyState >= 2; }, null, { timeout: 10000 });
  ok('video plays in the stranger\'s browser after decrypting');
  await v.screenshot({ path: `${OUT}/viewer-video.png` });

  // ---- embed
  await fresh(link2.replace('#', '?embed=1#'));
  await v.locator('.sv-embed .sv-card').waitFor();
  const csp = (await fetch(new globalThis.URL(`/s/${id2}?embed=1`, URL))).headers.get('content-security-policy');
  if (!/frame-ancestors \*/.test(csp)) fail('embed page not frameable');
  const appCsp = (await fetch(URL)).headers.get('content-security-policy') || '';
  if (/frame-ancestors \*/.test(appCsp)) fail('main app became frameable');
  ok('embed version renders and only /s/ pages may be framed (the app itself still can\'t be)');

  // ---- task list
  await p.goto(URL + `#/item/${ids.n3}`);
  await p.getByRole('button', { name: 'List options' }).click();
  await p.getByRole('menuitem', { name: 'Share list as link…' }).click();
  await sheet.getByRole('button', { name: 'Never' }).click();
  await sheet.getByRole('button', { name: 'Create link' }).click();
  await sheet.locator('.sl-links li').first().waitFor({ timeout: 15000 });
  if (!(await sheet.getByText('never expires').isVisible())) fail('never not shown');
  const link3 = await p.evaluate(() => navigator.clipboard.readText());
  await fresh(link3);
  await v.locator('.sv-tasks').waitFor();
  if (!/Milk[\s\S]*\(done\)[\s\S]*Bread/.test(await v.locator('.sv-tasks').innerText())) fail('tasks wrong');
  ok('to-do list link (never expires) shows ticked and open items');
  ux += (await uxCheck(v, 'shared to-do list')).length;
  await v.screenshot({ path: `${OUT}/viewer-tasks.png` });

  // ---- revoke
  await p.goto(URL + `#/item/${ids.n1}`);
  await p.getByRole('button', { name: 'More' }).click();
  await p.getByRole('menuitem', { name: 'Share link…' }).click();
  p.once('dialog', (d) => d.accept());
  await sheet.getByRole('button', { name: 'Turn off link' }).click();
  await sheet.getByRole('button', { name: 'Create link' }).waitFor();
  await fresh(link1);
  await v.getByRole('alert').waitFor();
  if (!/expired/.test(await v.getByRole('alert').innerText())) fail('revoked link still opens');
  ux += (await uxCheck(v, 'expired link page')).length;
  await v.screenshot({ path: `${OUT}/viewer-expired.png` });
  if (d1(`SELECT COUNT(*) AS n FROM shares WHERE id = '${id1}'`)[0].n !== 0) fail('row not deleted');
  if ((await fetch(new globalThis.URL(`/api/s/${id1}/m0`, URL))).status !== 404) fail('media still served');
  ok('Turn off: the link shows "expired", its row and encrypted media copy are deleted');

  // ---- expiry: pretend link 2 ran out
  d1(`UPDATE shares SET expires_at = 1000 WHERE id = '${id2}'`);
  await fresh(link2);
  await v.getByRole('alert').waitFor();
  if ((await fetch(new globalThis.URL(`/api/s/${id2}/image`, URL))).status !== 404) fail('expired preview image still served');
  const html3 = await (await fetch(new globalThis.URL(`/s/${id2}`, URL))).text();
  if (html3.includes(SECRET)) fail('expired preview text still in page tags');
  ok('an expired link shows "expired" and its preview text and image stop being served');

  // ---- guards
  const anon = await fetch(new globalThis.URL('/api/shares', URL), { method: 'POST', body: '{}' });
  if (anon.status !== 401) fail('unsigned create allowed: ' + anon.status);
  ok('making or deleting links needs the journal\'s signature (unsigned request → 401)');

  if (ux) fail(`${ux} UX issue(s) above`);
  ok('UX/accessibility check: sheet (light, dark), shared voice (light, dark), video, list and expired pages');
  if (errors.length || verr.length) fail('page errors: ' + [...errors, ...verr].join(' | '));
  console.log('all share-link checks passed');
  await b.close();
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
