// Records the guide's looping demo clips from the real app with sample data:
//   node tests/guide-clips.cjs   (needs `wrangler dev` on :8787, ffmpeg)
// Each clip: Playwright screen recording → trimmed to the action → H.264 MP4 + WebP poster in public/guide/.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const TMP = process.env.CLIP_TMP || path.join(require('os').tmpdir(), 'sk-clips');
const CAM = process.env.CLIP_CAM; // optional .y4m for the fake camera
const OUT = 'public/guide';
fs.mkdirSync(TMP, { recursive: true }); fs.mkdirSync(OUT, { recursive: true });
const W = 390, H = 844;

// A soft circle where the "finger" touches, so viewers can follow the taps.
const FINGER = () => {
  const css = document.createElement('style');
  css.textContent = `.sk-finger{position:fixed;z-index:2147483647;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;background:rgba(0,120,212,.28);border:2px solid rgba(0,120,212,.75);pointer-events:none;transform:scale(.6);opacity:0;transition:transform .18s,opacity .18s}.sk-finger.on{transform:scale(1);opacity:1}`;
  const f = document.createElement('div'); f.className = 'sk-finger';
  const add = () => { document.head.appendChild(css); document.body.appendChild(f); };
  if (document.body) add(); else addEventListener('DOMContentLoaded', add);
  const at = (e) => { f.style.left = e.clientX + 'px'; f.style.top = e.clientY + 'px'; };
  addEventListener('pointerdown', (e) => { at(e); f.classList.add('on'); }, true);
  addEventListener('pointermove', at, true);
  addEventListener('pointerup', () => setTimeout(() => f.classList.remove('on'), 140), true);
};

function seed() {
  const s = window.__sk, now = Date.now(), Hr = 3600e3;
  const peaks = Array.from({ length: 64 }, (_, i) => 0.25 + 0.6 * Math.abs(Math.sin(i * 0.37) * Math.cos(i * 0.11)));
  s.createNote('journal', { body: 'Long walk after work. Finally cracked the onboarding flow 🎉', mood: '😊', createdAt: now - 5 * Hr });
  s.createNote('journal', { attachments: [{ kind: 'audio', blobId: 'demo-a1', mime: 'audio/mp4', duration: 47, size: 1, peaks, createdAt: now - 2 * Hr,
    transcript: { text: 'Quick one before bed. Today felt slow but I showed up.', lang: 'en' } }], createdAt: now - 2 * Hr });
  s.createNote('journal', { body: 'Coffee with Sam. Plans for the weekend trip.', createdAt: now - 40 * 60e3 });
}

async function clip(browser, name, run, o = {}) {
  const w = o.w ?? W, h = o.h ?? H;
  const dir = path.join(TMP, name); fs.rmSync(dir, { recursive: true, force: true });
  const c = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: !o.page, hasTouch: !o.page, colorScheme: 'light',
    permissions: ['camera', 'microphone'], recordVideo: { dir, size: { width: w, height: h } } });
  await c.addInitScript(() => { localStorage.setItem('sk:test', '1'); });
  await c.addInitScript(FINGER);
  const t0 = Date.now();
  const p = await c.newPage();
  if (!o.page) {
    await p.goto(URL);
    await p.waitForFunction(() => window.__sk && window.__sk.getState().ready && window.__sk.getState().keys);
    await p.evaluate(seed);
  }
  let start = 0;
  const mark = async () => { await p.waitForTimeout(400); start = (Date.now() - t0) / 1000; };
  await run(p, mark);
  await p.waitForTimeout(1200);
  const end = (Date.now() - t0) / 1000;
  const video = p.video(); await c.close();
  const src = await video.path();
  const mp4 = `${OUT}/${name}.mp4`, poster = `${TMP}/${name}.png`;
  const len = (end - start).toFixed(2);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', start.toFixed(2), '-i', src, '-t', len, '-vf', 'fps=24,crop=floor(iw/2)*2:floor(ih/2)*2', '-an',
    '-c:v', 'libx264', '-profile:v', 'main', '-pix_fmt', 'yuv420p', '-crf', '26', '-preset', 'slow', '-movflags', '+faststart', mp4]);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', mp4, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '42', '-row-mt', '1', '-deadline', 'good', '-an', `${OUT}/${name}.webm`]);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-sseof', '-0.3', '-i', mp4, '-frames:v', '1', poster]);
  execFileSync('python3', ['-c', `from PIL import Image; Image.open('${poster}').convert('RGB').save('${OUT}/${name}.webp', 'WEBP', quality=72, method=6)`]);
  console.log('✓', name, len + 's', Math.round(fs.statSync(mp4).size / 1024) + ' KB mp4,', Math.round(fs.statSync(`${OUT}/${name}.webm`).size / 1024) + ' KB webm');
}

const tap = async (p, loc) => { await loc.scrollIntoViewIfNeeded(); const b = await loc.boundingBox(); await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await p.mouse.down(); await p.waitForTimeout(120); await p.mouse.up(); await p.waitForTimeout(500); };

(async () => {
  const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(CAM ? [`--use-file-for-fake-video-capture=${CAM}`] : [])];
  const b = await chromium.launch({ channel: 'chromium', args });
  const only = process.argv[2];
  const want = (n) => !only || only === n;

  if (want('voice')) await clip(b, 'voice', async (p, mark) => {
    await p.goto(URL + '#/journal'); await p.waitForTimeout(800); await mark();
    const mic = p.getByLabel('Hold to record a voice note'); const m = await mic.boundingBox();
    await p.mouse.move(m.x + m.width / 2, m.y + m.height / 2); await p.waitForTimeout(400);
    await p.mouse.down(); await p.waitForTimeout(3200); await p.mouse.up();
    await p.waitForFunction(() => document.querySelectorAll('.post .vn').length >= 2, null, { timeout: 10000 });
  });

  if (want('video')) await clip(b, 'video', async (p, mark) => {
    await p.goto(URL + '#/journal'); await p.waitForTimeout(800); await mark();
    await tap(p, p.getByLabel('Record a video journal')); await p.waitForTimeout(900);
    await tap(p, p.getByLabel('Start recording')); await p.waitForTimeout(3500);
    await tap(p, p.getByLabel('Stop recording'));
    await p.locator('.post .media').first().waitFor({ timeout: 15000 }); await p.waitForTimeout(600);
  });

  if (want('notes')) await clip(b, 'notes', async (p, mark) => {
    const id = await p.evaluate(() => window.__sk.createNote('note', {}).id);
    await p.goto(URL + '#/item/' + id); await p.getByRole('textbox', { name: 'Title' }).waitFor(); await mark();
    await p.waitForTimeout(400); await p.keyboard.type('Weekend trip', { delay: 70 }); await p.keyboard.press('Enter');
    await p.keyboard.type('[] Passport', { delay: 70 }); await p.keyboard.press('Enter');
    await p.keyboard.type('Charger', { delay: 70 }); await p.keyboard.press('Enter');
    await p.keyboard.type('Camera', { delay: 70 }); await p.waitForTimeout(500);
    await tap(p, p.getByRole('checkbox', { name: 'Passport' })); await tap(p, p.getByRole('checkbox', { name: 'Charger' }));
  });

  if (want('tasks')) await clip(b, 'tasks', async (p, mark) => {
    await p.goto(URL + '#/tasks'); await p.locator('.tk-fab').waitFor(); await p.waitForTimeout(600); await mark();
    await tap(p, p.locator('.tk-fab')); await p.locator('#tk-new').waitFor();
    for (const t of ['Call the dentist tomorrow 10am', 'Buy milk']) {
      await p.keyboard.type(t, { delay: 60 }); await p.waitForTimeout(500); await p.keyboard.press('Enter'); await p.waitForTimeout(700);
    }
    await p.keyboard.press('Escape'); await p.waitForTimeout(500);
    const done = p.locator('.tk-row', { hasText: 'Buy milk' }).getByRole('checkbox').first();
    if (await done.count()) await tap(p, done);
  });

  if (want('habits')) await clip(b, 'habits', async (p, mark) => {
    await p.evaluate(() => { location.hash = '#/habits'; });
    await p.waitForFunction(() => window.__sk.getState().habits.length >= 2, null, { timeout: 15000 }); await p.waitForTimeout(900); await mark();
    const card = p.locator('.hb-card', { has: p.locator('.hb-title', { hasText: /^Speaking practice$/ }) });
    await tap(p, card.getByRole('button', { name: /steps done/ })); await p.waitForTimeout(500);
    await tap(p, card.getByRole('checkbox').nth(0)); await tap(p, card.getByRole('checkbox').nth(1)); await tap(p, card.getByRole('checkbox').nth(2));
  });

  if (want('share')) await clip(b, 'share', async (p, mark) => {
    await p.goto(URL + '#/journal'); await p.waitForTimeout(800); await mark();
    await tap(p, p.getByRole('button', { name: 'Share my day' })); await p.waitForTimeout(1200);
    for (const s of ['Orbit', 'Poster', 'Signal']) { await tap(p, p.getByRole('radio', { name: s })); await p.waitForTimeout(1100); }
    await p.evaluate(() => { for (const el of document.querySelectorAll('*')) if (el.scrollTop) el.scrollTop = 0; });
  });


  const MEDIA = process.env.CLIP_MEDIA || path.join(TMP, 'media');
  if (want('share-photo')) await clip(b, 'share-photo', async (p, mark) => {
    await p.goto(URL + '#/share'); await p.waitForTimeout(1500); await mark();
    await tap(p, p.getByRole('tab', { name: /Photo/ }));
    await p.locator('.sh-photo input[type=file]').first().setInputFiles(path.join(MEDIA, 'photo.jpg')); await p.waitForTimeout(1500);
    await p.evaluate(() => { for (const el of document.querySelectorAll('*')) if (el.scrollTop) el.scrollTop = 0; }); await p.waitForTimeout(400);
    for (const s of ['Poster', 'Orbit']) { const r = p.getByRole('radio', { name: s }); if (await r.count()) { await tap(p, r); await p.waitForTimeout(1000); } }
    await p.evaluate(() => { for (const el of document.querySelectorAll('*')) if (el.scrollTop) el.scrollTop = 0; });
  });

  if (want('share-video')) await clip(b, 'share-video', async (p, mark) => {
    await p.goto(URL + '#/share'); await p.waitForTimeout(1500); await mark();
    await tap(p, p.getByRole('tab', { name: /Video/ }));
    await p.locator('.sh-photo input[type=file]').first().setInputFiles(path.join(MEDIA, 'walk.mp4'));
    await p.locator('.vt, [class*=trim]').first().waitFor({ timeout: 15000 }).catch(() => {}); await p.waitForTimeout(2500);
    const frame = p.getByRole('slider').first();
    if (await frame.count()) { await frame.focus(); for (let k = 0; k < 6; k++) { await p.keyboard.press('ArrowRight'); await p.waitForTimeout(250); } }
    await p.waitForTimeout(600);
    await p.evaluate(() => { for (const el of document.querySelectorAll('*')) if (el.scrollTop) el.scrollTo({ top: 0, behavior: 'smooth' }); });
    await p.waitForTimeout(2800);
  });

  if (want('share-link')) await clip(b, 'share-link', async (p, mark) => {
    await p.goto(URL + '#/journal'); await p.waitForTimeout(800);
    const id = await p.evaluate(() => window.__sk.getState().notes.find((n) => n.kind === 'journal' && n.body.startsWith('Coffee')).id);
    await p.goto(URL + '#/item/' + id); await p.getByRole('button', { name: 'More' }).waitFor(); await p.waitForTimeout(600); await mark();
    await tap(p, p.getByRole('button', { name: 'More' }));
    await tap(p, p.getByRole('menuitem', { name: /Share link/ })); await p.waitForTimeout(700);
    await tap(p, p.getByRole('button', { name: '7 days' }).first()).catch(() => {});
    await tap(p, p.getByRole('button', { name: /^Create link$/ }));
    await p.getByRole('button', { name: 'Copy embed code' }).first().waitFor({ timeout: 20000 }); await p.waitForTimeout(800);
  });

  if (want('ask')) await clip(b, 'ask', async (p, mark) => {
    const OV = 'A steady week. You started Monday with a plan for three meetings and a catch-up with your developer [1]. The investor call on Tuesday went well, but the demo crashed [2], so Wednesday became a bug day. You fixed the login on Thursday and shipped it [3]. Friday you took the afternoon off to recharge, and called it the best decision of the week [4].';
    const ANS = 'You showed up more this month: 22 days with an entry, up from 15. Speaking practice went from 9 days to 17. Moods were steadier, with fewer low days mid-week. The one thing that slipped was the gym.';
    await p.route('**/api/ai/overview', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: OV }) }));
    await p.route('**/api/ai/chat', async (r) => { await new Promise((x) => setTimeout(x, 700)); r.fulfill({ status: 200, contentType: 'text/event-stream', body: ANS.split(/(?<= )/).map((w) => `data: ${JSON.stringify({ response: w })}\n\n`).join('') + 'data: [DONE]\n\n' }); });
    await p.route('**/api/ai/embed', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ vectors: [], dims: 0 }) }));
    await p.evaluate(() => { window.__sk.setAi({ enabled: true });
      const s = window.__sk, now = Date.now(), D = 864e5;
      const days = ['Office today. Three meetings, then a catch-up with my developer.', 'Investor call went well. Demo crashed though.', 'Bugs all day. Annoying.', 'Fixed the login bug, it was a time zone thing. Shipped!', 'Took the afternoon off to recharge. Best call I made.'];
      days.forEach((t, k) => s.createNote('journal', { body: t, mood: ['🙂', '😊', '😕', '😄', '😊'][k], createdAt: now - (5 - k) * D }));
    });
    await p.goto(URL + '#/ask'); await p.waitForTimeout(900); await mark();
    await tap(p, p.getByRole('group', { name: 'Period' }).getByRole('button', { name: 'This week' }));
    await p.getByText('A steady week', { exact: false }).first().waitFor({ timeout: 15000 }).catch(() => {}); await p.waitForTimeout(3000);
    await p.evaluate(() => { location.hash = '#/ask/chat'; }); await p.waitForTimeout(900);
    const box = p.locator('#ask-q'); await tap(p, box);
    await box.pressSequentially('How did this month compare with last month?', { delay: 45 });
    await tap(p, p.getByRole('button', { name: 'Send' }));
    await p.getByText('22 days', { exact: false }).first().waitFor({ timeout: 15000 }).catch(() => {}); await p.waitForTimeout(2500);
  });

  for (const name of ['key', 'seal']) if (want(name)) await clip(b, name, async (p, mark) => {
    await p.goto('file://' + path.resolve(`tests/explainers/${name}.html`)); await p.waitForLoadState('load'); await mark();
    await p.waitForFunction(() => window.__done, null, { timeout: 30000 });
  }, { page: true, w: 540, h: 540 });

  // A still: the entry as you see it next to the real database row for it (local server).
  if (want('server-view')) {
    const c = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await c.addCookies([{ name: 'dev_access_email', value: encodeURIComponent(`demo-${Date.now()}@example.test`), url: URL }]);
    const p = await c.newPage(); await p.goto(URL);
    await p.getByLabel('New entry').waitFor({ timeout: 20000 });
    const text = 'Coffee with Sam. Felt good today.';
    await p.getByLabel('New entry').fill(text); await p.keyboard.press('Enter');
    await p.getByText(text).first().waitFor();
    const phrase = await p.evaluate(() => localStorage.getItem('sk:phrase'));
    const ed = await import('@noble/ed25519'); const { mnemonicToSeed } = await import('@scure/bip39');
    const { hkdf } = await import('@noble/hashes/hkdf.js'); const { sha256 } = await import('@noble/hashes/sha2.js');
    const pub = Buffer.from(await ed.getPublicKeyAsync(hkdf(sha256, await mnemonicToSeed(phrase), Buffer.from('seouk26/v1'), Buffer.from('sign'), 32))).toString('hex');
    const q = () => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'seouk26', '--local', '-c', 'wrangler.noai.jsonc', '--json', '--command',
      `SELECT id, ciphertext, nonce, updated_at FROM notes WHERE user_pubkey = '${pub}' ORDER BY server_seq DESC LIMIT 1`],
      { env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' }, stdio: ['ignore', 'pipe', 'ignore'] }).toString())[0].results[0];
    let row; for (let t = 0; t < 40 && !(row = q()); t++) await p.waitForTimeout(500);
    if (!row) throw new Error('entry never reached the server');
    const card = await p.locator('.post', { hasText: text }).first().screenshot({ type: 'png' });
    const cut = (x, n) => x.length > n ? x.slice(0, n) + '…' : x;
    const json = JSON.stringify({ id: row.id, ciphertext: cut(row.ciphertext, 180), nonce: row.nonce, updated_at: row.updated_at }, null, 2);
    const v = await b.newContext({ viewport: { width: 540, height: 620 }, deviceScaleFactor: 2 }); const vp = await v.newPage();
    await vp.goto('file://' + path.resolve('tests/explainers/server-view.html'));
    await vp.evaluate(([img, json, text]) => { document.getElementById('card').src = img; document.getElementById('row').textContent = json; document.getElementById('plain').textContent = text; },
      ['data:image/png;base64,' + card.toString('base64'), json, text]);
    await vp.waitForTimeout(400);
    const png = path.join(TMP, 'server-view.png'); await vp.screenshot({ path: png });
    execFileSync('python3', ['-c', `from PIL import Image; Image.open('${png}').convert('RGB').save('${OUT}/server-view.webp', 'WEBP', quality=82, method=6)`]);
    console.log('✓ server-view still', Math.round(fs.statSync(`${OUT}/server-view.webp`).size / 1024) + ' KB');
    await c.close(); await v.close();
  }

  if (want('encryption')) await clip(b, 'encryption', async (p, mark) => {
    await p.goto('file://' + path.resolve('tests/explainers/encryption.html')); await p.waitForLoadState('load'); await mark();
    await p.waitForFunction(() => window.__done, null, { timeout: 30000 });
  }, { page: true, w: 540, h: 540 });

  await b.close();
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
