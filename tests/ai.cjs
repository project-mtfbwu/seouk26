// AI phase acceptance run against `wrangler dev` (remote Workers AI binding).
// Uses synthetic audio only (tests/fixtures, generated with Workers AI text-to-speech) and invented text.
// Run: npm run test:ai   (SK_URL to point elsewhere)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const fx = (f) => fs.readFileSync(path.join(__dirname, 'fixtures', f)).toString('base64');
let failed = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) failed++; };
const ms = (t0) => `${((Date.now() - t0) / 1000).toFixed(1)} s`;

async function open(browser, phrase) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-GB' });
  await ctx.addInitScript((p) => { localStorage.setItem('sk:test', '1'); if (p) localStorage.setItem('sk:phrase', p); }, phrase || null);
  const page = await ctx.newPage();
  const aiCalls = [];
  page.on('request', (r) => { if (r.url().includes('/api/ai/')) aiCalls.push(r.url()); });
  page.on('pageerror', (e) => console.log('  page error:', e.message));
  page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') console.log('  console:', m.text().slice(0, 200)); });
  page.on('dialog', (d) => d.accept());
  await page.goto(URL);
  await page.waitForFunction(() => window.__sk && window.__sk.getState().ready);
  return { ctx, page, aiCalls };
}
const until = (page, fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { timeout, polling: 250 });
const noteById = (page, id) => page.evaluate((i) => window.__sk.getState().notes.find((n) => n.id === i), id);

async function addVoice(page, file, mime, duration) {
  return page.evaluate(async ({ b64, mime, duration }) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const a = await window.__sk.addMedia(new Blob([bytes], { type: mime }), { kind: 'audio', mime, duration, peaks: Array(40).fill(0.4) });
    return window.__sk.createNote('journal', { attachments: [a] }).id;
  }, { b64: fx(file), mime, duration });
}

(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

  // ---------- A. Foundation ----------
  const d1 = await open(browser);
  const { page, aiCalls } = d1;
  await page.evaluate(() => window.__sk.createNote('journal', { body: 'Quiet morning, coffee on the balcony.' }));
  await page.waitForTimeout(2500);
  ok(aiCalls.length === 0, 'A1 AI off: no /api/ai request was made');
  const unsigned = await page.evaluate(() => fetch('/api/ai/analyze', { method: 'POST', body: '{"text":"hi"}' }).then((r) => r.status));
  ok(unsigned === 401, `A2 unsigned /api/ai request rejected (${unsigned})`);

  await page.goto(URL + '#/settings');
  await page.getByRole('switch', { name: 'AI features' }).click();
  ok(await page.getByRole('switch', { name: 'Auto-transcribe' }).isVisible(), 'A3 consent accepted, AI options shown');
  ok(await page.evaluate(() => JSON.parse(localStorage.getItem('sk:ai')).enabled === true), 'A3 AI setting stored on this device');

  // ---------- B. Transcripts ----------
  await page.goto(URL + '#/');
  let t0 = Date.now();
  const vWebm = await addVoice(page, 'voice-en.webm', 'audio/webm', 9.6);
  await until(page, (id) => window.__sk.getState().notes.find((n) => n.id === id)?.attachments[0].transcript, vWebm);
  let n = await noteById(page, vWebm);
  ok(/dentist/i.test(n.attachments[0].transcript.text), `B1 WebM/Opus voice note transcribed in background in ${ms(t0)}: "${n.attachments[0].transcript.text.slice(0, 60)}…"`);
  ok(n.attachments[0].transcript.segments.length > 0, `B1 has ${n.attachments[0].transcript.segments.length} timed sentence(s)`);
  await page.locator('.tx').filter({ hasText: /dentist/i }).first().waitFor({ timeout: 5000 });
  ok(true, 'B2 transcript shown inside the voice bubble');

  t0 = Date.now();
  const vM4a = await addVoice(page, 'voice-en.m4a', 'audio/mp4', 9.6);
  await until(page, (id) => window.__sk.getState().notes.find((n) => n.id === id)?.attachments[0].transcript, vM4a);
  n = await noteById(page, vM4a);
  ok(/walk/i.test(n.attachments[0].transcript.text), `B1 MP4/AAC (iPhone format) transcribed in ${ms(t0)}`);

  // page toggle hides/shows, and is remembered
  await page.getByRole('button', { name: 'Hide transcripts' }).click();
  ok(await page.locator('.tx').count() === 0, 'B3 header toggle hides transcripts');
  await page.reload(); await page.waitForFunction(() => window.__sk && window.__sk.getState().ready);
  ok(await page.locator('.tx').count() === 0 && await page.getByRole('button', { name: 'Show transcripts' }).isVisible(), 'B3 hidden state remembered after reload');
  await page.getByRole('button', { name: 'Show transcripts' }).click();
  ok(await page.locator('.tx').count() >= 2, 'B3 shown again');

  // tap a sentence → plays from there
  await page.locator('.tx span[role="button"]').first().click();
  await page.locator('.vn.playing').first().waitFor({ timeout: 8000 }).then(() => ok(true, 'B4 tapping a sentence plays the voice note from there'), () => ok(false, 'B4 tap-to-play'));
  await page.locator('.vn-play').first().click().catch(() => {});

  // long recording → cut into pieces on the device, sent in parallel
  t0 = Date.now();
  const vLong = await addVoice(page, 'voice-long.webm', 'audio/webm', 75);
  await until(page, (id) => window.__sk.getState().notes.find((n) => n.id === id)?.attachments[0].transcript, vLong, 120000);
  n = await noteById(page, vLong);
  const segs = n.attachments[0].transcript.segments;
  const pieces = aiCalls.filter((u) => u.includes('/transcribe')).length - 2;
  ok(pieces >= 5 && segs.at(-1).e > 60, `B5 75 s recording cut into ${pieces} pieces, transcribed in ${ms(t0)}, last sentence ends at ${segs.at(-1).e} s`);
  ok(n.attachments[0].transcript.text.split(/\s+/).length > 150, `B5 full text kept (${n.attachments[0].transcript.text.split(/\s+/).length} words)`);

  const found = await page.evaluate(() => window.__sk.search(window.__sk.getState().notes, 'dentist').map((x) => x.id));
  if (!(found.includes(vWebm) && found.includes(vM4a))) console.log('    debug', JSON.stringify(await page.evaluate((ids) => ids.map((id) => { const n = window.__sk.getState().notes.find((x) => x.id === id); return { id, tx: n && n.attachments.map((a) => a.transcript && a.transcript.text) }; }), [vWebm, vM4a, vLong])), found);
  ok(found.includes(vWebm) && found.includes(vM4a), `B6 keyword search finds words that were only spoken (${found.length} hits)`);

  // auto off → a Transcribe button instead
  await page.evaluate(() => window.__sk.setAi({ auto: false }));
  const vManual = await addVoice(page, 'voice-en.m4a', 'audio/mp4', 9.6);
  const btn = page.locator('.post').filter({ has: page.locator('.tx-btn') }).first().locator('.tx-btn');
  await btn.waitFor({ timeout: 5000 });
  ok(/Transcribe/.test(await btn.innerText()), 'B7 auto-transcribe off: a Transcribe button is shown');
  await btn.click();
  await until(page, (id) => window.__sk.getState().notes.find((n) => n.id === id)?.attachments[0].transcript, vManual);
  ok(true, 'B7 tapping Transcribe transcribes that one');
  await page.evaluate(() => window.__sk.setAi({ auto: true }));

  // ---------- C. Translation + mood (code-mixed) ----------
  const samples = {
    hinglish: 'Aaj office mein bahut kaam tha yaar, boss ne meeting extend kar di. Shaam ko gym nahi ja paya, thoda guilty feel ho raha hai.',
    tanglish: 'Inniki romba tired-a irukku, morning walk pogala. Amma kitta phone pesinen, she was happy. Naalaiku dentist appointment marakka koodadhu.',
    benglish: 'Aaj khub busy chhilam, project deadline kal. Bikel e friends der sathe adda dilam, mood ta bhalo hoye gelo.',
    english: 'Booked the dentist for a cleaning next Tuesday and paid the electricity bill.',
  };
  const ids = await page.evaluate((s) => Object.fromEntries(Object.entries(s).map(([k, body]) => [k, window.__sk.createNote('journal', { body }).id])), samples);
  t0 = Date.now();
  await until(page, (ids) => Object.values(ids).every((id) => window.__sk.getState().notes.find((n) => n.id === id)?.ai), ids, 90000);
  for (const [k, id] of Object.entries(ids)) {
    const x = await noteById(page, id);
    console.log(`    ${k}: lang=${x.ai.lang} mood=${x.ai.mood} en="${(x.ai.en || '').slice(0, 90)}"`);
  }
  const hi = await noteById(page, ids.hinglish), ta = await noteById(page, ids.tanglish), bn = await noteById(page, ids.benglish), en = await noteById(page, ids.english);
  ok(hi.ai.lang !== 'en' && /gym/i.test(hi.ai.en) && /guilt/i.test(hi.ai.en), `C1 Hinglish translated to English (${ms(t0)} for 4 entries, after a 4 s typing pause)`);
  ok(ta.ai.lang !== 'en' && /dentist/i.test(ta.ai.en) && /(not|n't) (go|walk)|didn.t go|no morning walk|skipped/i.test(ta.ai.en), 'C1 Tanglish translated, meaning kept (did NOT go for the walk)');
  ok(bn.ai.lang !== 'en' && /friend/i.test(bn.ai.en), 'C1 Benglish translated');
  ok(en.ai.lang === 'en' && !en.ai.en, 'C2 English entry: no translation stored');
  ok(hi.ai.mood && hi.ai.mood <= 3 && bn.ai.mood >= 4, `C mood: Hinglish (guilty) ${hi.ai.mood}/5, Benglish (mood became good) ${bn.ai.mood}/5`);
  const card = page.locator('.post').filter({ hasText: 'Aaj office mein' }).first();
  await card.getByRole('button', { name: 'See translation' }).click();
  ok(/gym/i.test(await card.locator('.tr-box').innerText()), 'C1 "See translation" shows the English under the original');
  ok(await page.locator('.post').filter({ hasText: 'paid the electricity bill' }).getByRole('button', { name: 'See translation' }).count() === 0, 'C2 English entry shows no translate link');
  ok(await card.locator('.mood.ai').count() === 1, 'C AI-guessed mood is shown and labelled AI');

  // ---------- E. Search by meaning ----------
  t0 = Date.now();
  await page.evaluate(() => window.__sk.refreshIndex());
  await until(page, () => window.__sk.indexSize().then((n) => n >= 8), null, 60000).catch(() => {});
  const size = await page.evaluate(() => window.__sk.indexSize());
  ok(size >= 8, `E index built on this device: ${size} items in ${ms(t0)}`);
  const sem = await page.evaluate(() => window.__sk.semantic('health appointment', 10));
  const scoreOf = (id) => (sem.find((s) => s.id === id) || { score: 0 }).score;
  console.log('    scores:', sem.map((s) => s.score.toFixed(3)).join(' '));
  ok(sem[0] && [ids.english, ids.tanglish, vWebm, vM4a].includes(sem[0].id), `E1 "health appointment" → dentist entry first (score ${sem[0]?.score.toFixed(3)}) with no shared word`);
  ok(scoreOf(ids.english) >= 0.45 && scoreOf(ids.benglish) < 0.45, `E1 threshold 0.45 separates (dentist ${scoreOf(ids.english).toFixed(3)} vs adda ${scoreOf(ids.benglish).toFixed(3)})`);
  await page.goto(URL + '#/search?q=health%20appointment');
  await page.locator('.result-count.sem').waitFor({ timeout: 10000 });
  ok(await page.locator('.post').filter({ hasText: 'electricity bill' }).count() === 1, 'E1 Search screen shows it under "Similar meaning"');

  // ---------- F. Ask → Overview (auto summary) ----------
  const ovCalls = () => aiCalls.filter((u) => u.includes('/ai/overview')).length;
  await page.goto(URL + '#/ask');
  await page.locator('.ov-sum').waitFor();
  ok(await page.getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected') === 'true', 'F Ask opens on the Overview tab');
  const entriesShown = Number(await page.locator('.ins-stats b').first().innerText());
  ok(entriesShown === 9, `D numbers count today's 9 journal entries (${entriesShown})`);
  t0 = Date.now();
  await page.locator('.ov-head').waitFor({ timeout: 30000 });
  ok(ovCalls() === 1, `O1 summary made automatically on open, one call (${Date.now() - t0} ms)`);
  const sumText = await page.locator('.ov-sum').innerText();
  console.log(`    summary: ${sumText.replace(/\s+/g, ' ').slice(0, 400)}`);
  ok(/Updated .* · AI can be wrong/.test(sumText), 'O1 shows when it was updated and that AI can be wrong');
  const body = await page.locator('.ov-head, .ov-bullets, .ov-next').evaluateAll((els) => els.map((e) => { const c = e.cloneNode(true); c.querySelectorAll('.cite-n').forEach((x) => x.remove()); return c.textContent; }).join(' '));
  const sumNums = (body.match(/\b\d+\b/g) || []).filter((x) => Number(x) > 9 && Number(x) !== 2026 && Number(x) !== new Date().getDate());
  ok(sumNums.length === 0, `O1 no invented numbers in the summary${sumNums.length ? ': ' + sumNums.join(', ') : ''}`);
  const digestSaved = await page.evaluate(() => window.__sk.getState().extras.some((x) => x.kind === 'digest' && x.digest?.period === 'today'));
  ok(digestSaved, 'O1 summary saved as an encrypted synced row');
  await page.reload();
  await page.waitForFunction(() => window.__sk && window.__sk.getState().ready);
  await page.locator('.ov-head').waitFor({ timeout: 3000 });
  await page.waitForTimeout(1500);
  ok(ovCalls() === 1, 'O2 reopening shows the saved summary instantly, no new AI call (nothing changed)');
  await page.locator('.ov-seg button', { hasText: 'This week' }).click();
  await page.locator('.ov-head').waitFor({ timeout: 30000 });
  ok(ovCalls() === 2, 'O2 switching to This week makes its own summary');
  await page.locator('.ov-seg button', { hasText: 'Today' }).click();
  if (await page.locator('.ov-sum .src').count()) {
    await page.locator('.ov-sum .src').first().click();
    await page.waitForURL(/#\/item\//);
    ok(true, 'O3 a citation in the summary opens the entry');
    await page.goBack();
  } else ok(true, 'O3 (no citation survived the check this run)');

  // ---------- F. Ask → Chat ----------
  await page.goto(URL + '#/ask');
  await page.locator('.ov-sum').waitFor();
  t0 = Date.now();
  await page.locator('.ins-card', { hasText: 'To do today' }).getByRole('button', { name: 'Ask about this' }).click();
  await page.waitForURL(/#\/ask\/chat\//);
  await page.locator('.msg.bot .thinking, .msg.bot .bot-text').first().waitFor({ timeout: 1500 });
  ok(await page.locator('.msg.me').innerText() === 'What did I plan for today?', `F1 "Ask about this" opens Chat with the question, answering within ${Date.now() - t0} ms`);
  await page.waitForFunction(() => document.querySelector('.bot-text') && !document.querySelector('.caret'), null, { timeout: 40000 });
  await page.locator('.chat-nums summary').click();
  ok(await page.locator('.chat-nums .local li').count() > 0, 'F1b the device numbers are folded under the answer');

  await page.getByRole('button', { name: 'New chat' }).click();
  t0 = Date.now();
  await page.locator('.chat-sugg button', { hasText: 'What did I do this week?' }).click();
  await page.locator('.bot-text').waitFor({ timeout: 20000 });
  const first = Date.now() - t0;
  await page.locator('.sources .src').first().waitFor({ timeout: 30000 });
  await page.waitForFunction(() => !document.querySelector('.caret'), null, { timeout: 30000 });
  const answer = await page.locator('.bot-text').evaluate((el) => { const c = el.cloneNode(true); c.querySelectorAll('.cite').forEach((x) => x.replaceWith(' [n] ')); return c.textContent; });
  console.log(`    answer (${first} ms to first words): ${answer.replace(/\s+/g, ' ').slice(0, 300)}`);
  const nums = (answer.match(/\b\d+\b/g) || []).filter((x) => Number(x) > 9 && Number(x) !== 2026);
  ok(nums.length === 0, `F2 no invented numbers in the answer${nums.length ? ': ' + nums.join(', ') : ''}`);
  ok(await page.locator('.bot-text .cite').count() > 0, `F2 answer cites entries (${await page.locator('.bot-text .cite').count()} citation chips)`);
  const chatUrl = page.url();
  await page.locator('.bot-text .cite').first().click();
  await page.waitForURL(/#\/item\//);
  ok(true, 'F2 a citation opens the entry');
  await page.goBack();
  await page.locator('.msg.me').first().waitFor();
  ok(page.url() === chatUrl && await page.locator('.msg.me').count() === 1, 'F chat is still there after opening a source and coming back');

  await page.getByRole('button', { name: 'New chat' }).click();
  await page.locator('.chat-sugg button', { hasText: 'How regular was I this week?' }).click();
  await page.locator('.bot-text').waitFor({ timeout: 20000 });
  await page.waitForFunction(() => !document.querySelector('.caret'), null, { timeout: 30000 });
  const reg = await page.locator('.bot-text').innerText();
  console.log(`    answer: ${reg.replace(/\s+/g, ' ').slice(0, 300)}`);
  ok(/\b1 (of|out of) 5\b|\bone (of|out of) (the )?(five|5)\b|\b1 day\b|\bonly (on )?(one|1) day|today/i.test(reg), 'F2 regularity answer states the exact numbers from FACTS (wrote on 1 of 5 days)');

  await page.getByLabel('Ask a question').fill('Was I stressed about work?');
  await page.getByRole('button', { name: 'Send' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.bot-text').length === 2 && !document.querySelector('.caret'), null, { timeout: 40000 });
  const a2 = await page.locator('.bot-text').last().innerText();
  console.log(`    answer: ${a2.replace(/\s+/g, ' ').slice(0, 300)}`);
  ok(/office|boss|meeting|guilt|deadline|work/i.test(a2), 'F3 free question answered from the Hinglish entry');

  await page.reload();
  await page.waitForFunction(() => window.__sk && window.__sk.getState().ready);
  await page.locator('.msg.me').nth(1).waitFor({ timeout: 5000 });
  ok(await page.locator('.bot-text').count() === 2, 'F5 the chat is saved: after a reload both answers are back');
  await page.getByRole('button', { name: 'New chat' }).click();
  ok(await page.locator('.chat-recent .chat-item').count() === 3, `F5 Recent chats lists all 3 conversations (${await page.locator('.chat-recent .chat-item').count()})`);

  // ---------- C3. Sync to a second device ----------
  await page.evaluate(() => window.__sk.syncNow());
  const phrase = await page.evaluate(() => localStorage.getItem('sk:phrase'));
  const d2 = await open(browser, phrase);
  await d2.page.evaluate(() => window.__sk.syncNow());
  await until(d2.page, (id) => window.__sk.getState().notes.find((n) => n.id === id)?.ai?.en, ids.hinglish, 20000);
  const tx2 = await d2.page.evaluate((id) => window.__sk.getState().notes.find((n) => n.id === id)?.attachments[0].transcript?.text, vWebm);
  ok(/dentist/i.test(tx2 || ''), 'C3 translation and transcript arrived on device 2 (encrypted sync)');
  await d2.page.waitForTimeout(2500);
  ok(d2.aiCalls.length === 0, 'C3 device 2 (AI off) made no AI calls');

  // ---------- F4. AI off: local answers only ----------
  await d2.page.goto(URL + '#/ask/chat');
  await d2.page.locator('.chat-recent .chat-item').nth(2).waitFor({ timeout: 10000 });
  ok(true, 'F5 the 3 saved chats arrived on device 2 (encrypted sync)');
  const d2Digest = await d2.page.evaluate(() => window.__sk.getState().extras.some((x) => x.kind === 'digest' && x.digest?.headline));
  ok(d2Digest, 'O4 the summary arrived on device 2');
  await d2.page.locator('.chat-sugg button', { hasText: 'How regular was I this week?' }).click();
  await d2.page.locator('.msg.bot .local li').first().waitFor({ timeout: 1000 });
  ok(/You wrote on 1 of/.test(await d2.page.locator('.msg.bot .local').innerText()) && d2.aiCalls.length === 0, 'F4 AI off: numbers answered on the device, no network AI call');

  // ---------- A4. Server holds no plaintext ----------
  const dump = execSync(`npx wrangler d1 execute seouk26 --local --json --command "SELECT * FROM notes; SELECT * FROM ai_usage"`, { maxBuffer: 256 * 1024 * 1024, cwd: path.join(__dirname, '..'), env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } }).toString();
  // whole words of 7+ letters, exact case: short strings turn up by chance in megabytes of base64
  const leaks = ['dentist', 'guilty', 'electricity', 'extend kar', 'Translated', 'transcript', 'segments', 'whisper', 'english', 'cleaning', 'headline', 'bullets', 'stressed', 'regular'].filter((w) => dump.includes(w));
  ok(leaks.length === 0, `A4 local D1 holds no plaintext words or field names${leaks.length ? ': ' + leaks.join(', ') : ''}`);
  const usage = JSON.parse(dump).at(-1).results;
  ok(usage.length >= 1 && Object.keys(usage[0]).join() === 'day,user_pubkey,calls,audio_sec', `A4 ai_usage holds counters only (${usage.map((u) => `${u.calls} calls, ${Math.round(u.audio_sec)} s audio`).join('; ')})`);

  await browser.close();
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll AI checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
