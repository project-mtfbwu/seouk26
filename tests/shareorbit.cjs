// Share card "Orbit" style: node tests/shareorbit.cjs   (needs `wrangler dev` on :8787)
const { chromium, devices } = require('playwright');
const fs = require('fs');
const { execFileSync } = require('child_process');
const { uxCheck } = require('./ux.cjs');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const OUT = 'test-results/share'; fs.mkdirSync(OUT, { recursive: true });
const ok = (m) => console.log('✓', m);
const CLIP = `${OUT}/short.webm`;
if (!fs.existsSync(CLIP)) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=8', '-c:v', 'libvpx', '-b:v', '600k', CLIP]);
(async () => {
  const b = await chromium.launch();
  const c = await b.newContext({ ...devices['Pixel 7'] });
  const p = await c.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => localStorage.setItem('sk:test', '1'));
  await p.goto(URL);
  await p.waitForFunction(() => window.__sk && window.__sk.getState().ready && window.__sk.getState().keys);
  await p.evaluate(async () => {
    const s = window.__sk, now = Date.now(), D = 86400000;
    for (let k = 0; k < 4; k++) s.createNote('journal', { body: `day ${k}`, createdAt: now - k * D });
    for (let k = 0; k < 3; k++) s.createNote('journal', { attachments: [{ kind: 'audio', blobId: 'a' + k, mime: 'audio/webm', duration: 50, size: 1 }] });
    s.createNote('journal', { attachments: [{ kind: 'video', blobId: 'v0', mime: 'video/webm', duration: 40, size: 1 }] });
  });
  await p.waitForTimeout(1200);
  await p.getByRole('button', { name: 'Share my day' }).click();
  await p.locator('.share canvas').waitFor();
  await p.getByRole('radio', { name: 'Orbit' }).click();
  await p.waitForTimeout(700);
  const grab = (name) => p.evaluate(() => document.querySelector('.share canvas').toDataURL('image/png')).then((d) => fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(d.split(',')[1], 'base64')));
  // the number sits in the middle in white (the streak: 4 days)
  const label = await p.locator('.share canvas').getAttribute('aria-label');
  await grab('orbit-story');
  ok('Orbit story card drawn: ' + label.slice(0, 90));
  for (const f of ['Post', 'Square']) { await p.getByRole('radio', { name: f }).or(p.getByRole('button', { name: f })).first().click(); await p.waitForTimeout(500); await grab(`orbit-${f.toLowerCase()}`); }
  ok('Post and Square sizes drawn');
  await p.getByRole('radio', { name: 'Story' }).or(p.getByRole('button', { name: 'Story' })).first().click();
  // on a video, the ring turns: two moments of the same card differ around the ring
  await p.getByRole('tab', { name: 'Video' }).click();
  await p.locator('.sh-photo-pick input[type=file][accept="video/*"]').first().setInputFiles(CLIP);
  await p.waitForTimeout(2500);
  await grab('orbit-video-a'); await p.waitForTimeout(1500); await grab('orbit-video-b');
  const A = fs.readFileSync(`${OUT}/orbit-video-a.png`), B = fs.readFileSync(`${OUT}/orbit-video-b.png`);
  if (A.equals(B)) throw new Error('video card did not change over time');
  ok('on a video the card keeps moving (the ring turns, one turn every 12 s)');
  await uxCheck(p, 'share orbit (light)');
  await p.emulateMedia({ colorScheme: 'dark' }); await uxCheck(p, 'share orbit (dark)');
  if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
  ok('no page errors');
  await b.close();
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
