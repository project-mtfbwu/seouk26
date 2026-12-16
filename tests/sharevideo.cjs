// Video share card: node tests/sharevideo.cjs   (needs `wrangler dev` on :8787)
// Records a video log with the fake camera, turns it into a card video, and checks the file.
const { chromium, devices } = require('playwright');
const fs = require('fs'); const { execFileSync } = require('child_process');
const { uxCheck } = require('./ux.cjs');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const OUT = 'test-results/share'; fs.mkdirSync(OUT, { recursive: true });
const ok = (m) => console.log('✓', m);
const probe = (f) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height:format=duration', '-of', 'json', f]).toString());
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  let bad = 0;
  for (const scheme of ['light', 'dark']) {
    const c = await b.newContext({ ...devices['Pixel 7'], colorScheme: scheme, acceptDownloads: true });
    const p = await c.newPage();
    const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript(() => {
      localStorage.setItem('sk:test', '1');
      window.__shared = null;
      navigator.canShare = () => true;
      navigator.share = async (d) => { window.__shared = { n: d.files.length, type: d.files[0].type, size: d.files[0].size, name: d.files[0].name }; };
    });
    await p.goto(URL);
    await p.waitForFunction(() => window.__sk && window.__sk.getState().ready && window.__sk.getState().keys);
    await p.locator('.feed-composer').getByLabel('Record a video journal').click();
    await p.getByLabel('Start recording').click();
    await p.waitForTimeout(4200);
    await p.getByLabel('Stop recording').click();
    await p.locator('.post .media').first().waitFor({ timeout: 15000 });
    await p.waitForTimeout(800);

    await p.getByRole('button', { name: 'Share my day' }).click();
    await p.getByRole('tab', { name: 'Video' }).click();
    const log = p.getByRole('radio', { name: /^Video log/ });
    await log.first().waitFor();
    if (scheme === 'light') ok(`Video tab lists today's video logs (${await log.count()})`);
    await log.first().click();
    await p.waitForFunction(() => document.querySelector('.sh-logs [aria-checked="true"]'));
    // the preview is animated: the card redraws over the playing video
    const hash = () => p.evaluate(() => { const cv = document.querySelector('.sh-preview canvas'); const x = cv.getContext('2d').getImageData(cv.width / 2 - 200, cv.height / 2 - 200, 400, 400).data; let h = 0; for (let i = 0; i < x.length; i += 97) h = (h * 31 + x[i]) | 0; return h; });
    await p.waitForTimeout(700); const h1 = await hash(); await p.waitForTimeout(700); const h2 = await hash();
    if (h1 === h2) throw new Error('preview is not moving');
    if (scheme === 'light') ok('preview plays the video under the card');
    if (await p.getByRole('button', { name: 'Save video' }).count() !== 1) throw new Error('no Save video button');
    bad += (await uxCheck(p, `share video tab (${scheme})`)).length;
    await p.screenshot({ path: `${OUT}/video-${scheme}.png` });

    if (scheme === 'light') {
      // record with sound, via Save
      await p.getByLabel('Include sound').check();
      const dl = p.waitForEvent('download', { timeout: 60000 });
      await p.getByRole('button', { name: 'Save video' }).click();
      await p.locator('.sh-rec').waitFor();
      await p.waitForTimeout(600);
      await p.screenshot({ path: `${OUT}/video-making.png` });
      bad += (await uxCheck(p, 'share video, making it')).length;
      const d = await dl; const f = `${OUT}/card-from-log.${d.suggestedFilename().split('.').pop()}`; await d.saveAs(f);
      const info = probe(f); const v = info.streams.find((s) => s.codec_type === 'video'); const a = info.streams.find((s) => s.codec_type === 'audio');
      const dur = +info.format.duration || 0;
      console.log('   file:', d.suggestedFilename(), fs.statSync(f).size, 'bytes', v && `${v.codec_name} ${v.width}x${v.height}`, a ? `audio ${a.codec_name}` : 'no audio', `${dur.toFixed(1)} s`);
      if (!v || v.width !== 1080 || v.height !== 1920) throw new Error('wrong video size');
      if (!a) throw new Error('sound was asked for but the file has no audio');
      ok('Save video makes a 1080×1920 video of the card over the log, with sound when asked');
      // Share reuses the same video without recording again
      await p.getByRole('button', { name: 'Share', exact: true }).click();
      await p.waitForFunction(() => window.__shared, null, { timeout: 5000 });
      if (await p.locator('.sh-rec').count()) throw new Error('recorded again for Share');
      const sh = await p.evaluate(() => window.__shared);
      if (!/^video\//.test(sh.type)) throw new Error('shared file is not a video: ' + sh.type);
      ok(`Share hands the same video to the share sheet (${sh.type}, ${sh.name})`);

      // a video from the phone, square, no sound, cancel then make
      await p.getByRole('button', { name: 'Square' }).click();
      await p.getByLabel('Include sound').uncheck();
      await p.locator('input[type=file][accept="video/*"]').setInputFiles(`${OUT}/pick.webm`);
      await p.waitForTimeout(900);
      await p.getByRole('button', { name: 'Save video' }).click();
      await p.locator('.sh-rec').waitFor();
      await p.getByRole('button', { name: 'Cancel' }).click();
      await p.locator('.sh-rec').waitFor({ state: 'detached', timeout: 5000 });
      ok('Cancel stops making the video');
      const dl2 = p.waitForEvent('download', { timeout: 60000 });
      await p.getByRole('button', { name: 'Save video' }).click();
      const d2 = await dl2; const f2 = `${OUT}/card-from-pick.${d2.suggestedFilename().split('.').pop()}`; await d2.saveAs(f2);
      const i2 = probe(f2); const v2 = i2.streams.find((s) => s.codec_type === 'video');
      console.log('   file:', fs.statSync(f2).size, 'bytes', `${v2.width}x${v2.height}`, i2.streams.some((s) => s.codec_type === 'audio') ? 'audio' : 'no audio', `${(+i2.format.duration || 0).toFixed(1)} s`);
      if (v2.width !== 1080 || v2.height !== 1080) throw new Error('square video has the wrong size');
      ok('a video picked from the phone works too (square, silent)');
      execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-ss', '1.5', '-i', f, '-frames:v', '1', `${OUT}/video-frame.png`]);
    }
    if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
    await c.close();
  }
  await b.close();
  if (bad) { console.log(`✗ ${bad} UX problem(s)`); process.exit(1); }
  console.log('all video share checks passed');
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
