// Chat UI with a recorded model answer standing in for Workers AI (local dev has no AI).
const { chromium, devices } = require('playwright');
const { uxCheck } = require('./ux.cjs');
const ANSWER = `You had a week with ups and downs, starting with bad sleep and skipped meditation on Monday [1]. On Tuesday you felt stuck, saying in a voice note "yaar aaj kuch kaam nahi hua" [2].

From Wednesday you got back on track, and by Friday you'd shipped the first version and shown it to Karthik [3, 5]. Speaking practice started awkward but felt easier by Sunday [4-7].`;
(async () => {
  const b = await chromium.launch();
  let bad = 0;
  for (const scheme of ['light', 'dark']) {
    const c = await b.newContext({ ...devices['iPhone 13'], colorScheme: scheme }); const p = await c.newPage();
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.addInitScript(() => localStorage.setItem('sk:test', '1'));
    let sent = null;
    await p.route('**/api/ai/embed', (r) => r.fulfill({ status: 503, body: '{}' }));
    await p.route('**/api/ai/chat', async (r) => {
      sent = JSON.parse(r.request().postData());
      const body = ANSWER.match(/.{1,12}/gs).map((t) => `data: ${JSON.stringify({ response: t })}\n\n`).join('') + 'data: [DONE]\n\n';
      await r.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body });
    });
    await p.goto('http://127.0.0.1:8787/');
    await p.waitForFunction(() => window.__sk && window.__sk.getState().keys);
    await p.evaluate(() => {
      const s = window.__sk; const D = 86400000; const now = Date.now();
      ['Bad sleep. Skipped meditation.', 'Yaar aaj kuch kaam nahi hua, just meetings.', 'Did meditation 10 min, app ideas.', 'Speaking practice day 1, awkward.', 'Shipped the first version! Showed Karthik.', 'Cooked pongal, called Amma.', 'Speaking practice day 3, less awkward.']
        .forEach((t, i) => s.createNote('journal', { body: t, createdAt: now - (6 - i) * 3600000 }));
      s.setAi({ enabled: true, consent: true, autoTranscribe: false });
    });
    await p.waitForFunction(() => window.__sk.getState().notes.length >= 7);
    await p.waitForTimeout(700);
    await p.goto('http://127.0.0.1:8787/#/ask/chat');
    await p.locator('.chat-hello').waitFor();
    if (scheme === 'light') { await uxCheck(p, 'chat empty (light)').then((x) => bad += x.length); await p.screenshot({ path: '/tmp/claude-0/s/777382601442/scratchpad/chat-empty.png' }); }
    await p.locator('.chat-sugg button', { hasText: 'What did I do this week?' }).click();
    await p.waitForFunction(() => document.querySelector('.bot-text') && !document.querySelector('.caret'), null, { timeout: 15000 });
    await p.waitForTimeout(400);
    const firstChild = await p.locator('.msg.bot').first().evaluate((el) => el.firstElementChild.className);
    const chips = await p.locator('.msg.bot .bot-text .cite-n').allInnerTexts();
    const srcs = await p.locator('.msg.bot .sources .src').count();
    console.log(scheme, '| first block:', firstChild, '| cite chips:', chips.join(' / '), '| source buttons:', srcs, '| entries sent:', sent.entries.length, sent.entries[0]?.date);
    if (firstChild !== 'bot-text') { console.log('✗ answer is not first'); bad++; }
    if (!chips.includes('4–7')) { console.log('✗ range citation not a chip'); bad++; }
    await p.locator('.chat-nums summary').click();
    bad += (await uxCheck(p, `chat answer (${scheme})`)).length;
    await p.screenshot({ path: `/tmp/claude-0/s/777382601442/scratchpad/chat-${scheme}.png`, fullPage: false });
    if (errs.length) { console.log('✗ page errors', errs); bad++; }
    await c.close();
  }
  console.log(bad ? `✗ ${bad} problem(s)` : 'chat checks passed');
  await b.close();
})();
