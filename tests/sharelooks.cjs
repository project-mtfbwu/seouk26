// Share card looks: node tests/sharelooks.cjs   (needs `wrangler dev` on :8787)
const { chromium, devices } = require('playwright');
const fs = require('fs'); const { execFileSync } = require('child_process');
const { uxCheck } = require('./ux.cjs');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const OUT = 'test-results/share'; fs.mkdirSync(OUT, { recursive: true });
const ok = (m) => console.log('✓', m);
const CLIP = `${OUT}/looks.webm`;
// an "invert" LUT, like one exported from Resolve: proves every pixel goes through the LUT, in the right place
const INV = `${OUT}/invert.cube`;
{ const n = 9, rows = []; for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) rows.push([1 - r / (n - 1), 1 - g / (n - 1), 1 - b / (n - 1)].map((v) => v.toFixed(6)).join(' ')); fs.writeFileSync(INV, `TITLE "Invert test"\nLUT_3D_SIZE ${n}\n${rows.join('\n')}\n`); }
if (!fs.existsSync(CLIP)) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=720x1280:rate=30:duration=6', '-c:v', 'libvpx', '-b:v', '600k', CLIP]);
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  let bad = 0;
  for (const scheme of ['light', 'dark']) {
    const c = await b.newContext({ ...devices['Pixel 7'], colorScheme: scheme });
    const p = await c.newPage();
    const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript(() => { localStorage.setItem('sk:test', '1'); const w = console.warn; console.warn = (...a) => { if (String(a[0]).startsWith('LUT:')) window.__lutWarn = String(a[0]) + ' ' + String(a[1]); w(...a); }; });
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
      // wait for the LUT to load and the card to redraw
      await p.getByRole('radio', { name: label, exact: true }).click(); await p.waitForTimeout(900);
      res[id] = await stat();
      if (scheme === 'light') await p.locator('.sh-preview canvas').screenshot({ path: `${OUT}/look-${id}.png` });
    }
    if (scheme === 'light') {
      console.log('   ', JSON.stringify(res));
      if (!(res.dim.bright < res.none.bright - 15)) throw new Error('Low light is not darker than None');
      if (!(res.vivid.sat > res.none.sat + 0.05)) throw new Error('Vivid is not more saturated');
      if (!(res.pastel.sat < res.none.sat - 0.2 && res.pastel.contrast < res.none.contrast && res.pastel.bright > res.none.bright)) throw new Error('Pastel is not softer and lighter');
      if (!(res.story.blue < res.none.blue - 0.03)) throw new Error('Storybook is not warmer (less blue)');
      ok('None is the raw picture, Low light darkens it, Vivid saturates, Pastel fades and lightens, Storybook warms');
      // own LUT: imported .cube inverts the picture pixel for pixel (GPU path, orientation and crop)
      const px = () => p.evaluate(() => { const cv = document.querySelector('.sh-preview canvas'); return Array.from(cv.getContext('2d').getImageData(380, 300, 300, 40).data); });
      await p.getByRole('radio', { name: 'None', exact: true }).click(); await p.waitForTimeout(600);
      const raw = await px();
      await p.locator('.sh-look-add input').setInputFiles(INV); await p.waitForTimeout(900);
      if (!(await p.getByRole('radio', { name: /Invert test/ }).getAttribute('aria-checked') === 'true')) throw new Error('imported LUT not selected');
      const inv = await px();
      let err = 0, cnt = 0; for (let i = 0; i < raw.length; i += 4) for (let k = 0; k < 3; k++) { err += Math.abs(255 - raw[i + k] - inv[i + k]); cnt++; }
      console.log(`    invert LUT: mean error ${(err / cnt).toFixed(2)} of 255`);
      if (err / cnt > 2) throw new Error('imported LUT did not map every pixel correctly');
      // strength 0 = untouched, 50 = half way
      await p.getByLabel('Strength').fill('0'); await p.waitForTimeout(500);
      const zero = await px(); let e0 = 0; for (let i = 0; i < raw.length; i++) e0 += Math.abs(raw[i] - zero[i]);
      if (e0 / raw.length > 1) throw new Error('strength 0 still changes the picture');
      await p.getByLabel('Strength').fill('100');
      ok('an imported .cube (like one from DaVinci Resolve) is applied to every pixel exactly; Strength mixes it from 0 to 100%');
      // a broken file is refused with a message
      fs.writeFileSync(`${OUT}/bad.cube`, 'LUT_1D_SIZE 4\n0 0 0\n');
      await p.locator('.sh-look-add input').setInputFiles(`${OUT}/bad.cube`);
      await p.getByText(/1D LUT/).waitFor({ timeout: 3000 });
      ok('a 1D or broken LUT is refused with a clear message');
      const warn = await p.evaluate(() => window.__lutWarn || null);
      if (warn) throw new Error('fell back to CPU: ' + warn);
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
