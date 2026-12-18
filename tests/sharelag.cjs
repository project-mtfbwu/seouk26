// Share video smoothness: node tests/sharelag.cjs   (needs `wrangler dev` on :8787)
// Makes the video card with each look, at phone-like CPU speed, and measures the output's frame rate and gaps.
const { chromium, devices } = require('playwright');
const fs = require('fs'); const { execFileSync } = require('child_process');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const OUT = 'test-results/share'; fs.mkdirSync(OUT, { recursive: true });
const SLOW = Number(process.env.CPU_SLOW || 4);
const LOOKS = (process.env.LOOKS || 'None,Vivid').split(',');
const src = `${OUT}/lag-src.mp4`;
if (!fs.existsSync(src)) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1080x1920:rate=30:duration=8', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=8', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-b:v', '4M', '-c:a', 'aac', '-shortest', src]);
function frames(f) {
  const t = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', f]).toString().trim().split('\n').map(Number).filter((x) => !isNaN(x));
  const gaps = t.slice(1).map((x, i) => x - t[i]);
  const dur = t[t.length - 1] - t[0];
  return { n: t.length, fps: +(t.length / Math.max(dur, 0.001)).toFixed(1), maxGapMs: Math.round(Math.max(...gaps) * 1000), over100: gaps.filter((g) => g > 0.1).length };
}
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const res = {};
  for (const look of LOOKS) {
    const c = await b.newContext({ ...devices['Pixel 7'], acceptDownloads: true });
    const p = await c.newPage();
    await p.addInitScript(() => localStorage.setItem('sk:test', '1'));
    await p.goto(URL);
    await p.waitForFunction(() => window.__sk && window.__sk.getState().ready && window.__sk.getState().keys);
    await p.evaluate(() => window.__sk.createNote('journal', { body: 'Day one, showing up.' }));
    await p.waitForTimeout(400);
    await p.getByRole('button', { name: 'Share my day' }).click();
    await p.getByRole('tab', { name: 'Video' }).click();
    await p.locator('.sh-photo-pick input[type=file][accept="video/*"]').setInputFiles(src);
    await p.getByRole('slider', { name: 'Clip end' }).waitFor();
    if (process.env.STYLE) await p.getByRole('radio', { name: process.env.STYLE, exact: true }).click();
    await p.getByRole('radio', { name: look, exact: true }).click();
    await p.waitForTimeout(1500);
    const cdp = await c.newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW });
    const per = await p.evaluate(async () => { // time one card redraw over the video, as the recorder does it
      const cv = document.querySelector('canvas'); const t0 = performance.now(); let n = 0;
      await new Promise((r) => { const end = t0 + 2000; const f = () => { n++; if (performance.now() < end) requestAnimationFrame(f); else r(); }; requestAnimationFrame(f); });
      return { previewFps: +(n / 2).toFixed(1), canvas: cv ? `${cv.width}x${cv.height}` : 'none' };
    });
    const dl = p.waitForEvent('download', { timeout: 120000 });
    const t0 = Date.now();
    await p.getByRole('button', { name: 'Save video' }).click();
    const d = await dl; const f = `${OUT}/lag-${look}.${d.suggestedFilename().split('.').pop()}`; await d.saveAs(f);
    res[look] = { ...frames(f), makeS: +((Date.now() - t0) / 1000).toFixed(1), ...per };
    console.log(process.env.STYLE || 'Frame', look, JSON.stringify(res[look]));
    await c.close();
  }
  await b.close();
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
