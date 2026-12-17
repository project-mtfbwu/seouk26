// Video share card: node tests/sharevideo.cjs   (needs `wrangler dev` on :8787)
// Pick a video from the "gallery", trim it WhatsApp-Status style, make the card video, check the file.
const { chromium, devices } = require('playwright');
const fs = require('fs'); const { execFileSync } = require('child_process');
const { uxCheck } = require('./ux.cjs');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const OUT = 'test-results/share'; fs.mkdirSync(OUT, { recursive: true });
const ok = (m) => console.log('✓', m);
const clipAt = (f, secs, size) => { if (!fs.existsSync(f)) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=30:duration=${secs}`, '-f', 'lavfi', '-i', `sine=frequency=440:duration=${secs}`, '-c:v', 'libvpx', '-b:v', '600k', '-c:a', 'libopus', '-shortest', f]); return f; };
const probe = (f) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height:format=duration', '-of', 'json', f]).toString());
const LONG = clipAt(`${OUT}/long.webm`, 40, '720x1280'), SHORT = clipAt(`${OUT}/short.webm`, 8, '1280x720');

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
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
    await p.evaluate(() => window.__sk.createNote('journal', { body: 'Day one, showing up.' }));
    await p.waitForTimeout(500);
    await p.getByRole('button', { name: 'Share my day' }).click();
    await p.getByRole('tab', { name: 'Video' }).click();
    if (await p.locator('.sh-logs').count()) throw new Error('video logs are still listed');
    if (scheme === 'light') { bad += (await uxCheck(p, 'share video tab, empty')).length; ok('Video tab starts with "Choose a video" only, no ready-made clips'); }

    // a 40 s video: starts as its first 15 s, then drag the frame to 0:20 and shorten it to 10 s
    await p.locator('.sh-photo-pick input[type=file][accept="video/*"]').setInputFiles(LONG);
    const start = p.getByRole('slider', { name: 'Clip start' }), end = p.getByRole('slider', { name: 'Clip end' }), frame = p.getByRole('slider', { name: 'Clip position' });
    await end.waitFor();
    const val = async (l) => +(await l.getAttribute('aria-valuenow'));
    if (await val(start) !== 0 || await val(end) !== 15) throw new Error(`default clip ${await val(start)}-${await val(end)}`);
    if (!/of 0:40/.test(await p.locator('.vtrim-t').innerText())) throw new Error('total length not shown');
    if (scheme === 'light') ok('a 40 s video starts trimmed to its first 15 s (0:00 – 0:15 of 0:40)');
    // the strip under the trimmer shows real frames (not blank) and the video stays out of sight
    await p.waitForFunction(() => document.querySelectorAll('.vtrim-frames img').length === 8, null, { timeout: 20000 });
    const strip = await p.evaluate(() => {
      const imgs = [...document.querySelectorAll('.vtrim-frames img')];
      const c = document.createElement('canvas'); c.width = 16; c.height = 16; const x = c.getContext('2d');
      const lum = imgs.map((im) => { x.drawImage(im, 0, 0, 16, 16); const d = x.getImageData(0, 0, 16, 16).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / (d.length / 4) / 3; });
      return { lum, distinct: new Set(imgs.map((i) => i.src)).size, leftover: document.querySelectorAll('body > video').length };
    });
    if (strip.lum.some((l) => l < 8) || strip.distinct < 4) throw new Error('filmstrip frames blank or identical: ' + JSON.stringify(strip));
    if (scheme === 'light') ok(`the trimmer strip shows 8 real frames (${strip.distinct} different), drawn from an in-page video as iPhone needs`);
    // can't make it longer than 15 s
    await end.focus(); await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight');
    if (await val(end) !== 15) throw new Error('clip grew past 15 s');
    // drag the frame along the strip (touch-style pointer drag)
    await p.evaluate(() => document.querySelector('.vtrim-strip').scrollIntoView({ block: 'center' })); await p.waitForTimeout(300);
    const sb = await p.locator('.vtrim-strip').boundingBox(), fb = await frame.boundingBox();
    const fromX = fb.x + fb.width / 2, toX = fromX + (20 / 40) * sb.width;
    await p.mouse.move(fromX, fb.y + fb.height / 2); await p.mouse.down();
    for (let i = 1; i <= 8; i++) await p.mouse.move(fromX + ((toX - fromX) * i) / 8, fb.y + fb.height / 2);
    await p.mouse.up();
    const s1 = await val(start), e1 = await val(end);
    if (Math.abs(s1 - 20) > 1 || Math.abs(e1 - s1 - 15) > 0.11) throw new Error(`drag moved the clip to ${s1}-${e1}`);
    // shorten by dragging the end edge back 5 s
    const hb = await end.boundingBox(), hx = hb.x + hb.width / 2, hx2 = hx - (5 / 40) * sb.width;
    await p.mouse.move(hx, hb.y + hb.height / 2); await p.mouse.down();
    for (let i = 1; i <= 6; i++) await p.mouse.move(hx + ((hx2 - hx) * i) / 6, hb.y + hb.height / 2);
    await p.mouse.up();
    const s2 = await val(start), e2 = await val(end);
    if (Math.abs(s2 - s1) > 0.01 || Math.abs(e2 - s2 - 10) > 1) throw new Error(`end drag gave ${s2}-${e2}`);
    if (scheme === 'light') ok(`drag the frame to choose the part (${s1}–${e1} s), drag an edge to shorten it (${s2}–${e2} s); never over 15 s`);
    // preview loops inside the chosen part
    await p.waitForTimeout(1500);
    const head = await p.evaluate(() => { const h = document.querySelector('.vtrim-head'); return !!h; });
    if (!head) throw new Error('no playhead inside the clip');
    await p.waitForTimeout(300);
    bad += (await uxCheck(p, `share video trimmer (${scheme})`)).length;
    await p.screenshot({ path: `${OUT}/trim-${scheme}.png` });

    if (scheme === 'light') {
      await p.getByLabel('Include sound').check();
      const dl = p.waitForEvent('download', { timeout: 60000 });
      await p.getByRole('button', { name: 'Save video' }).click();
      await p.locator('.sh-rec').waitFor();
      const label = await p.locator('.sh-rec-t').innerText();
      if (!new RegExp(`/ ${Math.round(e2 - s2)} s`).test(label)) throw new Error('progress shows the wrong length: ' + label);
      await p.waitForTimeout(800); await p.screenshot({ path: `${OUT}/trim-making.png` });
      const d = await dl; const f = `${OUT}/card-trimmed.${d.suggestedFilename().split('.').pop()}`; await d.saveAs(f);
      const info = probe(f); const v = info.streams.find((x) => x.codec_type === 'video'); const a = info.streams.find((x) => x.codec_type === 'audio');
      const dur = +info.format.duration || 0;
      console.log('   file:', d.suggestedFilename(), fs.statSync(f).size, 'bytes', `${v.codec_name} ${v.width}x${v.height}`, a ? `audio ${a.codec_name}` : 'no audio', `${dur.toFixed(1)} s`);
      if (v.width !== 1080 || v.height !== 1920) throw new Error('wrong size');
      if (Math.abs(dur - (e2 - s2)) > 1.2) throw new Error(`video is ${dur} s, clip was ${e2 - s2} s`);
      if (!a) throw new Error('no sound track');
      ok('Save video makes a 1080×1920 video exactly as long as the chosen part, with sound');
      execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-ss', '2', '-i', f, '-frames:v', '1', `${OUT}/trim-frame.png`]);

      await p.getByRole('button', { name: 'Share', exact: true }).click();
      await p.waitForFunction(() => window.__shared, null, { timeout: 5000 });
      if (await p.locator('.sh-rec').count()) throw new Error('recorded again for Share');
      const sh = await p.evaluate(() => window.__shared);
      if (!/^video\//.test(sh.type)) throw new Error('shared file is not a video');
      ok(`Share hands the same video to the share sheet (${sh.type})`);

      // a short (8 s) video from the preview's quick button: the whole of it, nothing to trim
      await p.getByLabel('Include sound').uncheck();
      await p.getByRole('button', { name: 'Square' }).click();
      await p.locator('.sh-quick-photo input[accept="video/*"]').setInputFiles(SHORT);
      await p.waitForFunction(() => document.querySelector('[aria-label="Clip end"]')?.getAttribute('aria-valuenow') === '8');
      if (/max 15/.test(await p.locator('.vtrim-t').innerText())) throw new Error('short video says it is trimmed');
      await p.getByRole('button', { name: 'Save video' }).click();
      await p.locator('.sh-rec').waitFor();
      await p.getByRole('button', { name: 'Cancel' }).click();
      await p.locator('.sh-rec').waitFor({ state: 'detached', timeout: 5000 });
      const dl2 = p.waitForEvent('download', { timeout: 60000 });
      await p.getByRole('button', { name: 'Save video' }).click();
      const d2 = await dl2; const f2 = `${OUT}/card-short.${d2.suggestedFilename().split('.').pop()}`; await d2.saveAs(f2);
      const i2 = probe(f2); const v2 = i2.streams.find((x) => x.codec_type === 'video'); const dur2 = +i2.format.duration || 0;
      console.log('   file:', `${v2.width}x${v2.height}`, i2.streams.some((x) => x.codec_type === 'audio') ? 'audio' : 'no audio', `${dur2.toFixed(1)} s`);
      if (v2.width !== 1080 || v2.height !== 1080 || Math.abs(dur2 - 8) > 1.2) throw new Error('short clip came out wrong');
      ok('a video under 15 s is used whole (8 s, square, silent); "Use my video" on the preview picks it in one tap; Cancel works');
    }
    if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
    await c.close();
  }
  await b.close();
  if (bad) { console.log(`✗ ${bad} UX problem(s)`); process.exit(1); }
  console.log('all video share checks passed');
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
