// Makes the front page's preview pictures from sample data: node tests/landing-shots.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const { execFileSync } = require('child_process');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
(async () => {
  const b = await chromium.launch();
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'light' });
  const p = await c.newPage();
  await p.addInitScript(() => { localStorage.setItem('sk:test', '1'); localStorage.setItem('sk:locknudge', String(Date.now() + 9e9)); });
  await p.goto(URL);
  await p.waitForFunction(() => window.__sk && window.__sk.getState().ready && window.__sk.getState().keys);
  const ids = await p.evaluate(() => {
    const s = window.__sk, now = Date.now(), H = 3600e3, D = 24 * H;
    const peaks = Array.from({ length: 64 }, (_, i) => 0.25 + 0.6 * Math.abs(Math.sin(i * 0.37) * Math.cos(i * 0.11)));
    for (let k = 1; k <= 4; k++) s.createNote('journal', { body: 'Morning pages done.', createdAt: now - k * D });
    s.createNote('journal', { body: 'Long walk after work. Finally cracked the onboarding flow 🎉', mood: '😊', createdAt: now - 5 * H });
    s.createNote('journal', { attachments: [{ kind: 'audio', blobId: 'demo-a1', mime: 'audio/mp4', duration: 47, size: 1, peaks, createdAt: now - 2 * H,
      transcript: { text: 'Quick one before bed. Today felt slow but I showed up, three pages and a short run.', lang: 'en' } }], createdAt: now - 2 * H });
    s.createNote('journal', { body: 'Coffee with Sam. Plans for the weekend trip.', createdAt: now - 40 * 60e3 });
    const note = s.createNote('note', { title: 'Weekend trip', body: '# Pack\n- [x] Passport\n- [x] Charger\n- [ ] Camera\n- [ ] Snacks\n# To do\n1. Book train\n2. Message Sam\n- Check the weather' });
    return { note: note.id };
  });
  await p.waitForTimeout(1200);
  const shot = async (name) => { await p.waitForTimeout(500); await p.screenshot({ path: `/tmp/claude-0/s/777382601442/scratchpad/${name}.png` }); execFileSync('python3', ['-c', `from PIL import Image; Image.open('/tmp/claude-0/s/777382601442/scratchpad/${name}.png').convert('RGB').save('public/landing/${name}.webp', 'WEBP', quality=78, method=6)`]); };
  await p.goto(URL + '#/journal'); await shot('journal');
  await p.goto(URL + '#/item/' + ids.note); await p.getByText('Passport').first().waitFor().catch(() => {}); await shot('notes');
  await p.goto(URL + '#/journal'); await p.getByRole('button', { name: 'Share my day' }).click();
  await p.getByRole('radio', { name: 'Orbit' }).click(); await p.waitForTimeout(800);
  await p.evaluate(() => { for (const el of document.querySelectorAll('*')) if (el.scrollTop) el.scrollTop = 0; window.scrollTo(0, 0); }); await shot('share');
  await b.close();
  for (const f of fs.readdirSync('public/landing')) console.log(f, fs.statSync('public/landing/' + f).size);
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
