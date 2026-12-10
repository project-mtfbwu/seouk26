const { chromium } = require('playwright');
const URL = process.env.HN_URL || 'http://127.0.0.1:8787/';
const OUT = process.argv[2] || 'test-results';
require('fs').mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log('✓', ...a);

(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 820 }, permissions: ['microphone', 'camera'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto(URL);
  await page.screenshot({ path: `${OUT}/01-welcome.png` });
  await page.getByText('Create a new vault').click();
  const phrase = (await page.locator('.phrase-grid .word').allTextContents()).join(' ');
  if (phrase.split(' ').length !== 12) throw new Error('phrase not shown');
  await page.screenshot({ path: `${OUT}/02-phrase.png` });
  await page.getByLabel('I have written down my recovery phrase').check();
  await page.getByRole('button', { name: 'Create vault' }).click();
  await page.locator('.journal').waitFor();
  log('vault created, phrase:', phrase.split(' ').slice(0, 2).join(' ') + ' …');

  // text entry
  await page.getByLabel('New entry').fill('Walked along the river this morning. Felt calm. 🌊');
  await page.keyboard.press('Enter');
  await page.locator('.bubble-text', { hasText: 'river' }).waitFor();
  log('text entry saved');

  // hold-to-record voice note (2.5 s), release to send
  const mic = page.getByLabel('Hold to record a voice note');
  const box = await mic.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.locator('.rec-bar').waitFor();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/03-recording.png` });
  await page.waitForTimeout(1300);
  await page.mouse.up();
  await page.locator('.bubble .voice').first().waitFor();
  log('voice note recorded (hold + release)');

  // slide-to-cancel must not create an entry
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.locator('.rec-bar').waitFor();
  await page.waitForTimeout(800);
  await page.mouse.move(box.x - 140, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  if ((await page.locator('.bubble .voice').count()) !== 1) throw new Error('cancel created an entry');
  log('slide-left cancel discards');

  // slide-up lock, then tap send
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.locator('.rec-bar').waitFor();
  await page.waitForTimeout(400);
  await page.mouse.move(box.x + box.width / 2, box.y - 100, { steps: 8 });
  await page.mouse.up();
  await page.getByLabel('Send voice note').waitFor();
  await page.waitForTimeout(1500);
  await page.getByLabel('Send voice note').click();
  await page.waitForFunction(() => document.querySelectorAll('.bubble .voice').length === 2);
  log('slide-up lock + send works');

  // play the first voice note
  await page.getByLabel('Play voice note').first().click();
  await page.waitForFunction(() => document.querySelector('.voice[data-playing]'), null, { timeout: 8000 });
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/04-voice-playing.png` });
  log('voice note plays');

  // video journal
  await page.getByLabel('Record a video journal').click();
  await page.getByLabel('Start recording').click();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/05-video-recording.png` });
  await page.getByLabel('Stop recording').click();
  await page.getByRole('button', { name: /Encrypt & save/ }).click();
  await page.locator('.bubble .video-card').waitFor({ timeout: 15000 });
  log('video journal saved');

  // a note and a task list
  await page.getByLabel('Notes').first().click();
  await page.getByTitle('New note (Alt+N)').click();
  await page.getByLabel('Title', { exact: true }).fill('Cloudflare migration plan');
  await page.getByLabel('Body', { exact: true }).fill('Move sync from Supabase to D1.\nMedia goes to R2 — encrypted client-side first.\n\nCheck Worker body limits for long videos.');
  await page.getByLabel('Tasks').first().click();
  await page.getByTitle('New task list').click();
  await page.getByLabel('Title', { exact: true }).fill('This week');
  for (const t of ['Set up D1 database', 'Create R2 bucket', 'Deploy Worker']) { await page.getByLabel('New task', { exact: true }).fill(t); await page.keyboard.press('Enter'); }
  await page.getByRole('checkbox').first().click();
  log('note + task list created');

  // wait for sync
  await page.waitForFunction(() => /Synced/.test(document.querySelector('.statusbar')?.textContent || '') && !/queued/.test(document.querySelector('.statusbar').textContent), null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/06-tasks.png` });
  await page.getByLabel('Journal (Alt+J)').first().click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/07-journal-light.png` });
  log('synced');

  // second device: restore from phrase, media must come from R2 and decrypt
  const ctx2 = await browser.newContext({ viewport: { width: 1360, height: 820 }, colorScheme: 'dark' });
  const p2 = await ctx2.newPage();
  p2.on('pageerror', (e) => errors.push('dev2: ' + e.message));
  await p2.goto(URL);
  await p2.getByText('Open a vault with my recovery phrase').click();
  await p2.getByLabel('Recovery phrase').fill(phrase);
  await p2.getByRole('button', { name: 'Open vault' }).click();
  await p2.locator('.bubble-text', { hasText: 'river' }).waitFor({ timeout: 15000 });
  await p2.waitForFunction(() => document.querySelectorAll('.bubble .voice').length === 2 && document.querySelector('.bubble .video-card'));
  await p2.getByLabel('Play voice note').first().click();
  await p2.waitForFunction(() => document.querySelector('.voice[data-playing]'), null, { timeout: 10000 });
  await p2.getByLabel('Play video journal').click();
  await p2.locator('.video-card video').waitFor();
  await p2.waitForFunction(() => { const v = document.querySelector('.video-card video'); return v && v.currentTime > 0.3; }, null, { timeout: 10000 });
  log('device 2 restored from phrase; voice + video downloaded from R2 and decrypted');
  await p2.waitForTimeout(400);
  await p2.screenshot({ path: `${OUT}/08-journal-dark-device2.png` });
  await p2.getByLabel('Notes').first().click();
  await p2.locator('.list-row', { hasText: 'Cloudflare migration plan' }).click();
  await p2.waitForTimeout(300);
  await p2.screenshot({ path: `${OUT}/09-note-dark.png` });
  await p2.keyboard.press('Control+Shift+P');
  await p2.waitForTimeout(200);
  await p2.screenshot({ path: `${OUT}/10-palette.png` });
  await p2.keyboard.press('Escape');

  // mobile
  const ctx3 = await browser.newContext({ ...require('playwright').devices['iPhone 13'], permissions: ['microphone', 'camera'] });
  const p3 = await ctx3.newPage();
  await p3.goto(URL);
  await p3.getByText('Open a vault with my recovery phrase').click();
  await p3.getByLabel('Recovery phrase').fill(phrase);
  await p3.getByRole('button', { name: 'Open vault' }).click();
  await p3.locator('.bubble .video-card').waitFor({ timeout: 15000 });
  await p3.waitForTimeout(500);
  await p3.screenshot({ path: `${OUT}/11-mobile-journal.png` });
  await p3.locator('.bottombar').getByLabel('Tasks').click();
  await p3.waitForTimeout(300);
  await p3.screenshot({ path: `${OUT}/12-mobile-tasks.png` });
  log('mobile layout ok');

  const real = errors.filter((e) => !/favicon/.test(e));
  if (real.length) { console.log('PAGE ERRORS:\n' + real.join('\n')); process.exitCode = 1; }
  await browser.close();
  console.log('PHRASE=' + phrase);
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
