// Share card looks: node tests/sharelooks.cjs   (needs `wrangler dev` on :8787)
const { chromium, devices } = require('playwright');
const fs = require('fs'); const { execFileSync } = require('child_process');
const { uxCheck } = require('./ux.cjs');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const OUT = 'test-results/share'; fs.mkdirSync(OUT, { recursive: true });
const ok = (m) => console.log('✓', m);
const CLIP = `${OUT}/looks.webm`;
if (!fs.existsSync(CLIP)) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=720x1280:rate=30:duration=6', '-c:v', 'libvpx', '-b:v', '600k', CLIP]);
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  let bad = 0;
  for (const scheme of ['light', 'dark']) {
    const c = await b.newContext({ ...devices['Pixel 7'], colorScheme: scheme });
    const p = await c.newPage();
    const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript(() => localStorage.setItem('sk:test', '1'));
    await p.goto(URL);
    await p.waitForFunction(() => window.__sk && window.__sk.getState().ready && window.__sk.getState().keys);
    await p.evaluate(() => window.__sk.createNote('journal', { body: 'Day one.' }));
    await p.waitForTimeout(400);
    await p.getByRole('button', { name: 'Share my day' }).click();
    await p.getByRole('tab', { name: 'Photo' }).click();
    await p.locator('.sh-photo-pick input[type=file][accept="image/*"]').first().setInputFiles('public/share/neon-valley.jpg');
    await p.waitForTimeout(600);
    // measure the picture (a band near the top, outside the text): brightness, saturation, contrast
    const stat = () => p.evaluate(() => {
      const cv = document.querySelector('.sh-preview canvas'), x = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      let L = 0, S = 0, L2 = 0, n = 0, warm = 0;
      for (let i = 0; i < x.length; i += 16) { const r = x[i], g = x[i + 1], bl = x[i + 2]; const mx = Math.max(r, g, bl), mn = Math.min(r, g, bl); const l = (r + g + bl) / 3; L += l; L2 += l * l; S += mx ? (mx - mn) / mx : 0; warm += bl / (r + g + bl + 1); n++; }
      L /= n; return { bright: Math.round(L), sat: +(S / n).toFixed(2), contrast: Math.round(Math.sqrt(L2 / n - L * L)), blue: +(warm / n).toFixed(3) };
    });
    const res = {};
    for (const [id, label] of [['none', 'None'], ['dim', 'Low light'], ['vivid', 'Vivid'], ['pastel', 'Pastel'], ['story', 'Storybook']]) {
      await p.getByRole('radio', { name: label }).click(); await p.waitForTimeout(500);
      res[id] = await stat();
      if (scheme === 'light') await p.locator('.sh-preview canvas').screenshot({ path: `${OUT}/look-${id}.png` });
    }
    if (scheme === 'light') {
      console.log('   ', JSON.stringify(res));
      if (!(res.dim.bright < res.none.bright - 15)) throw new Error('Low light is not darker than None');
      if (!(res.vivid.sat > res.none.sat + 0.05)) throw new Error('Vivid is not more saturated');
      if (!(res.pastel.sat < res.none.sat - 0.2 && res.pastel.contrast < res.none.contrast && res.pastel.bright > res.dim.bright + 40)) throw new Error('Pastel is not softer and lighter');
      if (!(res.story.blue < res.none.blue - 0.03)) throw new Error('Storybook is not warmer (less blue)');
      ok('None is the raw picture, Low light darkens it, Vivid saturates, Pastel fades and lightens, Storybook warms');
    }
    bad += (await uxCheck(p, `share looks (${scheme})`)).length;

    if (scheme === 'light') {
      // a video with a look: the preview must keep up (time per drawn frame)
      await p.getByRole('tab', { name: 'Video' }).click();
      await p.locator('.sh-photo-pick input[type=file][accept="video/*"]').setInputFiles(CLIP);
      await p.getByRole('slider', { name: 'Clip end' }).waitFor();
      await p.getByRole('radio', { name: 'Vivid' }).click();
      await p.waitForTimeout(800);
      // the preview keeps redrawing the graded video
      const h = () => p.evaluate(() => { const cv = document.querySelector('.sh-preview canvas'); const x = cv.getContext('2d').getImageData(cv.width / 2 - 150, cv.height / 2 + 300, 300, 200).data; let s = 0; for (let i = 0; i < x.length; i += 53) s = (s * 31 + x[i]) | 0; return s; });
      const h1 = await h(); await p.waitForTimeout(600); if (h1 === await h()) throw new Error('graded video preview is frozen');
      ok('a look works on a video too');
    }
    if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
    await c.close();
  }
  await b.close();
  if (bad) { console.log(`✗ ${bad} UX problem(s)`); process.exit(1); }
  console.log('all look checks passed');
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
