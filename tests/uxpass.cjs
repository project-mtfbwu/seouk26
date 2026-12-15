// App-wide UX pass: every main screen on a phone, light and dark, through tests/ux.cjs.
// Run at the end of every phase: node tests/uxpass.cjs [screenshot-dir]
const { chromium, devices } = require('playwright');
const fs = require('fs');
const { uxCheck } = require('./ux.cjs');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const OUT = process.argv[2] || 'test-results/uxpass';
fs.mkdirSync(OUT, { recursive: true });

const SCREENS = [
  ['journal', '#/', '.feed', []],
  ['habits', '#/habits', '.hb-card', ['.fab']],
  ['habit editor', '#/habit-edit/new', '.he-body', ['.hdr .tk-save', '.he-bar .pill-btn']],
  ['habit editor, bottom', '#/habit-edit/new', '.he-body', ['.he-bar .pill-btn'], 'bottom'],
  ['habit editor, existing', 'HABITEDIT', '.he-step', ['.hdr .tk-save', '.he-bar .pill-btn']],
  ['habit detail', 'HABIT', '.hb-hero, .hb-stats', []],
  ['calendar', '#/calendar', '.cal-day', []],
  ['ask overview', '#/ask', '.ov .ins-card', []],
  ['ask overview, bottom', '#/ask', '.ov-morning', [], 'bottom'],
  ['ask chat', '#/ask/chat', '.chat-empty', ['.ask-bar .ask-input']],
  ['notes', '#/notes', '.view', ['.fab']],
  ['tasks', '#/tasks', '.tasks-v', ['.tk-fab']],
  ['search', '#/search', '.srch.home .search-pill', []],
  ['search results', '#/search?q=market', '.srch.results .result-count', []],
  ['tags', '#/tags', '.tags-home', ['.big-pill input']],
  ['settings', '#/settings', '.view', []],
];

(async () => {
  const browser = await chromium.launch({ channel: 'chromium', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  let total = 0;
  // first run (no test mode): the welcome screen and its restore form
  for (const scheme of ['light', 'dark']) {
    const wc = await browser.newContext({ ...devices['iPhone 13'], colorScheme: scheme });
    const w = await wc.newPage();
    await w.goto(URL);
    await w.getByRole('button', { name: 'Start my journal' }).waitFor();
    total += (await uxCheck(w, `welcome (${scheme})`, { primary: ['.welcome .btn-primary'] })).length;
    await w.screenshot({ path: `${OUT}/${scheme}-welcome.png` });
    await w.getByRole('button', { name: 'I already have a journal' }).click();
    total += (await uxCheck(w, `welcome, restore (${scheme})`, { primary: ['.welcome .btn-primary'] })).length;
    await w.screenshot({ path: `${OUT}/${scheme}-welcome-restore.png` });
    await wc.close();
  }
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ ...devices['iPhone 13'], colorScheme: scheme, permissions: ['camera', 'microphone'] });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => { total++; console.log('✗ page error:', e.message); });
    await p.addInitScript((scheme) => { localStorage.setItem('sk:test', '1'); localStorage.setItem('sk:theme', scheme); }, scheme);
    await p.goto(URL);
    await p.waitForFunction(() => window.__sk && window.__sk.getState().keys && window.__sk.getState().ready);
    await p.waitForFunction(() => window.__sk.getState().habits.length > 0, null, { timeout: 8000 }).catch(() => p.evaluate(() => window.__sk.habits.seedStarterHabits()));
    await p.waitForFunction(() => window.__sk.getState().habits.length > 0, null, { timeout: 8000 });
    await p.evaluate(() => {
      const s = window.__sk;
      s.createNote('journal', { body: 'Walked to the market #errands' });
      s.createNote('note', { title: 'Ideas', body: 'Short list of ideas' });
      s.createNote('task', { title: 'My Tasks', tasks: [{ id: 't1', text: 'Book flights', done: false, due: new Date().toISOString().slice(0, 10), time: '18:00', notify: 0 }, { id: 't2', text: 'Water plants', done: false, starred: true }] });
    });
    const habitId = await p.evaluate(() => window.__sk.getState().habits[0].id);
    for (const [name, hash, wait, primary, where] of SCREENS) {
      await p.evaluate((h) => { location.hash = h; }, hash === 'HABIT' ? `#/habit/${habitId}` : hash === 'HABITEDIT' ? `#/habit-edit/${habitId}` : hash);
      await p.waitForSelector(wait, { timeout: 10000 });
      await p.waitForTimeout(400);
      if (where === 'bottom') { await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(300); }
      total += (await uxCheck(p, `${name} (${scheme})`, { primary })).length;
      await p.screenshot({ path: `${OUT}/${scheme}-${name.replace(/\W+/g, '-')}.png` });
    }
    // the editor's sheets
    await p.evaluate((id) => { location.hash = `#/habit-edit/${id}`; }, habitId);
    await p.waitForSelector('.he-step');
    for (const [name, open, sel] of [['step sheet', () => p.locator('.he-step').first().click(), '.tsheet'], ['time sheet', () => p.locator('.he-row', { hasText: 'Time' }).click(), '.tsheet'], ['repeat sheet', () => p.locator('.he-row', { hasText: 'Repeat' }).click(), '.tsheet']]) {
      await open(); await p.waitForSelector(sel); await p.waitForTimeout(350);
      total += (await uxCheck(p, `${name} (${scheme})`, { primary: ['.tsheet .pill-btn'], scope: '.tsheet' })).length;
      await p.screenshot({ path: `${OUT}/${scheme}-${name.replace(/\W+/g, '-')}.png` });
      await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    }
    // the reminder to save the recovery phrase, and the revealed phrase in Settings
    await p.evaluate(() => { location.hash = '#/'; });
    await p.locator('.backup-nudge').waitFor(); await p.waitForTimeout(500);
    total += (await uxCheck(p, `backup reminder (${scheme})`, { primary: ['.backup-nudge .pill-btn'] })).length;
    await p.screenshot({ path: `${OUT}/${scheme}-backup-nudge.png` });
    await p.locator('.backup-nudge .pill-btn').click();
    p.once('dialog', (d) => d.accept());
    await p.locator('.ios-row', { hasText: 'Show recovery phrase' }).click();
    await p.locator('.phrase-actions').scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
    total += (await uxCheck(p, `recovery phrase (${scheme})`, { primary: ['.phrase-actions .btn-primary'] })).length;
    await p.screenshot({ path: `${OUT}/${scheme}-phrase.png` });
    // share card: every style
    await p.evaluate(() => { location.hash = '#/share'; }); await p.locator('.share canvas').waitFor();
    for (const st of ['Frame', 'Handset', 'Signal', 'Poster', 'Classic']) {
      await p.getByRole('radio', { name: st }).click(); await p.waitForTimeout(500);
      if (st === 'Frame' || st === 'Signal') { total += (await uxCheck(p, `share card ${st} (${scheme})`, { primary: ['.sh-bar .btn-primary'] })).length; await p.screenshot({ path: `${OUT}/${scheme}-share-${st}.png` }); }
    }
    // camera with the live video-log overlay, then the saved video post with it
    await p.evaluate(() => { location.hash = '#/'; });
    await p.locator('.feed-composer').getByLabel('Record a video journal').click();
    await p.getByLabel('Start recording').click();
    await p.waitForSelector('.cam .hud'); await p.waitForTimeout(1500);
    total += (await uxCheck(p, `camera recording (${scheme})`, { primary: ['.cam [aria-label="Stop recording"]'], scope: '.cam' })).length;
    await p.screenshot({ path: `${OUT}/${scheme}-camera-recording.png` });
    await p.getByLabel('Stop recording').click();
    await p.locator('.post .media .hud').first().waitFor({ timeout: 15000 });
    await p.locator('.post .media').first().scrollIntoViewIfNeeded(); await p.waitForTimeout(400);
    total += (await uxCheck(p, `video post with overlay (${scheme})`, { primary: [] })).length;
    await p.screenshot({ path: `${OUT}/${scheme}-video-post.png` });
    await p.locator('.post .media').first().click();
    await p.waitForFunction(() => { const v = document.querySelector('.media video'); return v && v.currentTime > 0.5; }, null, { timeout: 10000 });
    await p.screenshot({ path: `${OUT}/${scheme}-video-playing.png` });
    // our full screen keeps the overlay (the browser's own full screen shows the bare video)
    await p.getByRole('button', { name: 'Full screen' }).click();
    await p.waitForFunction(() => { const m = document.querySelector('.media.fs, .media:fullscreen'); return m && m.querySelector('.hud') && m.getBoundingClientRect().height >= window.innerHeight - 2; }, null, { timeout: 5000 });
    await p.waitForTimeout(300);
    await p.screenshot({ path: `${OUT}/${scheme}-video-fullscreen.png` });
    await p.getByRole('button', { name: 'Exit full screen' }).click();
    await p.waitForFunction(() => !document.querySelector('.media.fs') && !document.fullscreenElement);
    // hold a post (Messenger): reactions + actions
    await p.evaluate(() => { location.hash = '#/'; });
    await p.waitForSelector('.post');
    const pb = await p.locator('.post').first().boundingBox();
    await p.mouse.move(pb.x + pb.width / 2, pb.y + 30); await p.mouse.down(); await p.waitForTimeout(650); await p.mouse.up();
    await p.waitForSelector('.pm'); await p.waitForTimeout(350);
    total += (await uxCheck(p, `hold menu (${scheme})`, { primary: ['.pm-react button'], scope: '.pm' })).length;
    await p.screenshot({ path: `${OUT}/${scheme}-hold-menu.png` });
    await p.keyboard.press('Escape');
    // Ask → Overview with AI on: the written summary card (one real AI call on made-up entries)
    await p.evaluate(() => { window.__sk.createNote('journal', { body: 'Meditated ten minutes, then a calm walk by the lake. Felt good.', mood: 4 }); window.__sk.setAi({ enabled: true, auto: false }); });
    await p.evaluate(() => { location.hash = '#/ask'; });
    await p.waitForSelector('.ov-head', { timeout: 30000 });
    await p.waitForTimeout(400);
    total += (await uxCheck(p, `ask overview, AI summary (${scheme})`, { primary: [] })).length;
    await p.screenshot({ path: `${OUT}/${scheme}-ask-overview-ai.png` });
    await p.evaluate(() => window.__sk.setAi({ enabled: false }));
    await ctx.close();
  }
  await browser.close();
  console.log(total ? `\n${total} UX issue(s)` : '\nUX pass: no issues');
  process.exit(total ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
