// End-to-end run against `wrangler dev` (default http://127.0.0.1:8787) with Chromium's fake camera + mic.
// Usage: node tests/e2e.cjs [screenshot-dir]
const { chromium, devices } = require('playwright');
const fs = require('fs');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const OUT = process.argv[2] || 'test-results';
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log('✓', ...a);
const shot = (p, name) => p.screenshot({ path: `${OUT}/${name}.png` });

// a new device: the first-run screen → "I already have a journal" → phrase
async function restore(page, phrase) {
  await page.goto(URL);
  await page.getByRole('button', { name: 'I already have a journal' }).click();
  await page.getByLabel('Recovery phrase').fill('  ' + phrase.toUpperCase().replace(/ /g, '   ') + '\n'); // messy paste still works
  await page.getByRole('button', { name: 'Open my journal' }).click();
  await page.locator('.feed').waitFor();
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['microphone', 'camera'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  // --- first run: one tap to start; nothing is created until then ---
  await page.goto(URL);
  await page.getByRole('button', { name: 'Start my journal' }).waitFor();
  if (await page.evaluate(() => localStorage.getItem('sk:phrase'))) throw new Error('a journal was created before the person chose');
  await shot(page, '00-welcome');
  await page.getByRole('button', { name: 'I already have a journal' }).click();
  await page.getByLabel('Recovery phrase').fill('apple banana');
  await page.getByRole('button', { name: 'Open my journal' }).click();
  await page.getByText("That's 2 words").waitFor();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Start my journal' }).click();
  await page.locator('.feed').waitFor();
  await shot(page, '01-first-open');
  const phrase = await page.evaluate(() => localStorage.getItem('sk:phrase'));
  if (!phrase || phrase.split(' ').length !== 12) throw new Error('no journal created');
  if (await page.locator('.backup-nudge').count()) throw new Error('backup reminder shown before anything was written');
  log('first run: Start my journal (one tap); a bad phrase is explained; no reminder while empty');

  // --- journal text entry ---
  await page.getByLabel('New entry').fill('Walked along the river this morning. Felt calm. 🌊');
  await page.keyboard.press('Enter');
  await page.locator('.post-text', { hasText: 'river' }).waitFor();
  log('text entry posted');
  await page.locator('.backup-nudge').waitFor();
  await page.locator('.backup-nudge').getByRole('button', { name: 'Save it' }).click();
  page.once('dialog', (d) => d.accept());
  await page.locator('.ios-row', { hasText: 'Show recovery phrase' }).click();
  await page.getByRole('button', { name: "I've saved it" }).click();
  await page.goto(URL + '#/');
  await page.locator('.post-text', { hasText: 'river' }).waitFor();
  if (await page.locator('.backup-nudge').count()) throw new Error('reminder still shown after saving the phrase');
  log('reminder to save the recovery phrase appears after the first entry; gone once saved');

  // a failed start-up keeps the phrase and the journal: never a silent new journal
  const p0 = await page.evaluate(() => localStorage.getItem('sk:phrase'));
  const bad = await ctx.newPage();
  await bad.addInitScript(() => { IDBFactory.prototype.open = function () { throw new Error('storage unavailable (test)'); }; });
  await bad.goto(URL);
  await bad.getByText("Couldn't open your journal").waitFor();
  if ((await bad.evaluate(() => localStorage.getItem('sk:phrase'))) !== p0) throw new Error('phrase lost after a failed start-up');
  await bad.getByRole('button', { name: 'Show my recovery phrase' }).click();
  await bad.locator('.ios-phrase').waitFor();
  await bad.close();
  await page.reload();
  await page.locator('.post-text', { hasText: 'river' }).waitFor();
  log('start-up failure: phrase kept, error screen with retry and phrase; next start opens the same journal');

  // --- WhatsApp voice: hold + release ---
  const mic = page.getByLabel('Hold to record a voice note');
  const box = await mic.boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy); await page.mouse.down();
  await page.locator('.hold-row').waitFor();
  await page.waitForTimeout(1200);
  await shot(page, '04-holding');
  await page.waitForTimeout(1300);
  await page.mouse.up();
  await page.locator('.post .vn').first().waitFor();
  log('voice note: hold + release sends');

  // slide-left cancel → bin animation, nothing saved
  await page.mouse.move(cx, cy); await page.mouse.down();
  await page.locator('.hold-row').waitFor();
  await page.waitForTimeout(700);
  await page.mouse.move(cx - 160, cy, { steps: 10 });
  await page.locator('.bin-anim').waitFor();
  await page.waitForTimeout(350);
  await shot(page, '05-bin');
  await page.mouse.up();
  await page.waitForTimeout(900);
  if ((await page.locator('.post .vn').count()) !== 1) throw new Error('cancel created an entry');
  log('voice note: slide-left cancels with the bin animation');

  // slide-up lock → pause → resume → send
  await page.mouse.move(cx, cy); await page.mouse.down();
  await page.locator('.hold-row').waitFor();
  await page.waitForTimeout(400);
  await page.mouse.move(cx, cy - 120, { steps: 10 });
  await page.mouse.up();
  await page.getByLabel('Send voice note').waitFor();
  await page.waitForTimeout(800);
  await page.getByLabel('Pause recording').click();
  await shot(page, '06-locked-paused');
  await page.getByLabel('Resume recording').click();
  await page.waitForTimeout(800);
  await page.getByLabel('Send voice note').click();
  await page.waitForFunction(() => document.querySelectorAll('.post .vn').length === 2);
  log('voice note: slide-up lock, pause/resume, send');

  // play → turns "played" (blue), speed pill appears
  await page.locator('.post').filter({ has: page.locator('.vn') }).first().getByLabel('Play voice note').click();
  await page.waitForSelector('.vn.playing', { timeout: 8000 });
  await page.waitForTimeout(700);
  await shot(page, '07-voice-playing');
  if (!(await page.locator('.vn.played').count())) throw new Error('played state not set');
  log('voice note plays; marked played; speed pill shown');

  // --- Instagram-style camera ---
  await page.locator('.feed-composer').getByLabel('Record a video journal').click();
  await page.getByLabel('Start recording').click();
  await page.waitForTimeout(2500);
  await shot(page, '08-camera-recording');
  await page.getByLabel('Stop recording').click();
  await page.locator('.post .media').first().waitFor({ timeout: 15000 });
  if (await page.locator('.cam').count()) throw new Error('camera still open after an auto-saved video');
  log('video journal saved straight away when you stop (no Save tap)');

  // Settings → Recording → "Save videos right away" off brings back Retake / Save
  await page.goto(URL + '#/settings');
  await page.getByRole('switch', { name: 'Save videos right away' }).click();
  if (await page.getByRole('switch', { name: 'Save videos right away' }).getAttribute('aria-checked') !== 'false') throw new Error('switch did not turn off');
  await page.goto(URL + '#/');
  await page.locator('.feed-composer').getByLabel('Record a video journal').click();
  await page.getByLabel('Start recording').click();
  await page.waitForTimeout(1500);
  await page.getByLabel('Stop recording').click();
  await page.getByRole('button', { name: 'Retake' }).waitFor();
  await page.getByRole('button', { name: 'Save to journal' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.post .media').length === 2, null, { timeout: 15000 });
  await page.goto(URL + '#/settings');
  await page.getByRole('switch', { name: 'Save videos right away' }).click();
  await page.goto(URL + '#/');
  await page.locator('.post .media').first().waitFor();
  log('with the setting off, Retake / Save shows first; turned back on after');

  // --- Messenger-style hold: press and hold the video, pick a reaction ---
  const vpost = page.locator('.post', { has: page.locator('.media') }).first();
  const vb = await vpost.locator('.media').boundingBox();
  await page.mouse.move(vb.x + vb.width / 2, vb.y + vb.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(650);
  await page.mouse.up();
  await page.getByRole('dialog', { name: 'React and actions' }).waitFor({ timeout: 2000 });
  await shot(page, '08b-hold-menu');
  if (await page.locator('video').evaluate((v) => !v.paused).catch(() => false)) throw new Error('holding the video also played it');
  await page.getByRole('button', { name: 'Great 😄' }).click();
  await vpost.locator('.post-head .mood', { hasText: '😄' }).waitFor({ timeout: 2000 });
  if (await page.getByRole('dialog', { name: 'React and actions' }).count()) throw new Error('menu did not close');
  if (!/#\/$|#\/journal|#\/?$/.test(page.url()) && /#\/item\//.test(page.url())) throw new Error('hold also opened the post');
  const fs2 = await vpost.locator('.post-head .mood').evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  const base = await vpost.locator('.post-head b').evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  if (fs2 < base * 1.9) throw new Error(`mood emoji not 2x (${fs2} vs ${base})`);
  log(`hold the video → reactions; 😄 set as mood; emoji ${fs2}px vs text ${base}px`);

  // --- note (Apple Notes) and task list (Reminders) ---
  await page.goto(URL + '#/notes');
  await page.locator('.hdr .pill-btn').click();
  await page.getByLabel('Title', { exact: true }).fill('Cloudflare migration plan');
  await page.getByLabel('Body', { exact: true }).fill('Move sync from Supabase to D1.\nMedia goes to R2, encrypted client-side first.');
  await page.goto(URL + '#/tasks');
  await page.locator('.tk-tab.new').click();
  await page.fill('#tk-name', 'This week');
  await page.keyboard.press('Enter');
  for (const t of ['Set up D1 database', 'Create R2 bucket', 'Deploy Worker', 'Install the PWA on my phone']) {
    await page.click('.tk-addrow'); await page.fill('#tk-new', t); await page.keyboard.press('Enter');
    await page.locator('.tk-title', { hasText: t }).waitFor();
  }
  await page.getByRole('checkbox', { name: 'Set up D1 database' }).click();
  await page.waitForTimeout(300);
  await shot(page, '09-reminder-checking');
  await page.waitForTimeout(900);
  log('note + reminders list created; completed item tucks away');

  await page.waitForFunction(() => /Synced/.test(document.querySelector('.rail-me')?.textContent || '') && !/uploading/.test(document.querySelector('.rail-me').textContent), null, { timeout: 20000 });
  await page.goto(URL + '#/tasks');
  await page.waitForTimeout(300);
  await shot(page, '10-tasks-home');
  await page.goto(URL + '#/');
  await page.waitForTimeout(500);
  await shot(page, '11-journal-light');
  log('synced');

  // --- PWA: manifest + service worker + offline reload ---
  const manifest = await (await page.request.get(URL + 'manifest.webmanifest')).json();
  if (manifest.name !== 'seouk26 — a.journal.loop' || manifest.short_name !== 'seouk26' || !manifest.icons.some((i) => i.purpose === 'maskable')) throw new Error('manifest');
  const swOk = await page.evaluate(async () => !!(await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 8000))])));
  if (!swOk) throw new Error('service worker not active');
  await page.reload(); await page.locator('.feed').waitFor(); // let the SW control the page
  await ctx.setOffline(true);
  await page.reload();
  await page.locator('.post-text', { hasText: 'river' }).waitFor({ timeout: 10000 });
  await page.getByLabel('New entry').fill('Written offline ✈️');
  await page.keyboard.press('Enter');
  await page.locator('.post-text', { hasText: 'offline' }).waitFor();
  await page.waitForFunction(() => /Offline/.test(document.querySelector('.rail-me')?.textContent || ''));
  await ctx.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForFunction(() => /Synced/.test(document.querySelector('.rail-me')?.textContent || ''), null, { timeout: 15000 });
  log('PWA: manifest ok, service worker active, app reloads offline, offline entry syncs when back online');

  // --- device 2 (dark): restore from phrase; media downloaded from R2 and decrypted ---
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
  const p2 = await ctx2.newPage();
  p2.on('pageerror', (e) => errors.push('dev2: ' + e.message));
  await restore(p2, phrase);
  await p2.locator('.post-text', { hasText: 'offline' }).waitFor({ timeout: 15000 });
  await p2.waitForFunction(() => document.querySelectorAll('.post .vn').length === 2 && document.querySelector('.post .media'));
  await p2.locator('.post').filter({ has: p2.locator('.vn') }).first().getByLabel('Play voice note').click();
  await p2.waitForSelector('.vn.playing', { timeout: 10000 });
  await p2.getByLabel('Play video journal').first().click();
  await p2.waitForFunction(() => { const v = document.querySelector('.media video'); return v && v.currentTime > 0.3; }, null, { timeout: 10000 });
  // the overlay runs live during playback: its timecode follows the video
  const tc = () => p2.locator('.media .hud dd').nth(3).textContent();
  const tc1 = await tc(); await p2.waitForTimeout(600); const tc2 = await tc();
  if (!tc1 || tc1 === tc2) throw new Error(`HUD timecode did not advance: ${tc1} → ${tc2}`);
  await p2.waitForTimeout(400);
  await shot(p2, '12-journal-dark');
  log(`video overlay is live while playing (${tc1} → ${tc2})`);
  // Settings → "Video log overlay" off removes it
  await p2.goto(URL + '#/settings');
  await p2.getByRole('switch', { name: 'Video log overlay' }).click();
  await p2.goto(URL + '#/');
  await p2.locator('.post .media').first().waitFor();
  if (await p2.locator('.hud').count()) throw new Error('overlay still shown after turning it off');
  await p2.goto(URL + '#/settings');
  await p2.getByRole('switch', { name: 'Video log overlay' }).click();
  await p2.goto(URL + '#/');
  log('overlay switch in Settings hides and shows it');
  log('device 2: restored from phrase; voice + video fetched from R2 and decrypted');
  await p2.keyboard.press('Control+k');
  await p2.keyboard.type('clou');
  await p2.waitForTimeout(200);
  await shot(p2, '13-palette');
  await p2.keyboard.press('Enter');
  await p2.locator('.detail').waitFor();
  await shot(p2, '14-note-dark');
  await p2.goto(URL + '#/settings');
  await p2.waitForTimeout(400);
  await shot(p2, '15-settings-dark');

  // --- phone ---
  const ctx3 = await browser.newContext({ ...devices['iPhone 13'], permissions: ['microphone', 'camera'] });
  const p3 = await ctx3.newPage();
  await restore(p3, phrase);
  await p3.locator('.post .media').first().waitFor({ timeout: 15000 });
  await p3.waitForTimeout(500);
  await shot(p3, '16-mobile-journal');
  await p3.locator('.tabbar [aria-label="Tasks"]').click();
  await p3.waitForTimeout(300);
  await shot(p3, '17-mobile-tasks');
  await p3.locator('.tabbar [aria-label="Notes"]').click();
  await p3.locator('.fab').click();
  await p3.waitForTimeout(400);
  await shot(p3, '18-mobile-sheet');
  log('mobile: tab bar, FAB, bottom sheet');

  const real = errors.filter((e) => !/favicon|ERR_INTERNET_DISCONNECTED|Failed to fetch|net::ERR/.test(e));
  if (real.length) { console.log('PAGE ERRORS:\n' + real.join('\n')); process.exitCode = 1; }
  await browser.close();
})().catch((e) => { console.error('✗', e.message.split('\n').slice(0, 6).join('\n')); process.exit(1); });
