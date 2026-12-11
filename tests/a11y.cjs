// Accessibility scan (axe-core) of every screen, desktop light + phone dark. Fails on serious/critical issues.
// The test browser bypasses the app's CSP only so axe can be injected.
const { chromium, devices } = require('playwright');
const axe = require('axe-core');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
let bad = 0;
(async () => {
  const b = await chromium.launch();
  for (const [label, opts] of [['desktop', { viewport: { width: 1440, height: 900 } }], ['phone-dark', { ...devices['iPhone 13'], colorScheme: 'dark' }]]) {
    const c = await b.newContext({ ...opts, bypassCSP: true }); const p = await c.newPage();
    await p.goto(URL); await p.evaluate(() => localStorage.setItem('sk:test', '1')); await p.reload();
    await p.waitForFunction(() => window.__sk && window.__sk.getState().keys);
    const ids = await p.evaluate(() => { const { createNote, createFolder } = window.__sk; const f = createFolder('Work');
      createNote('journal', { body: 'hello #walk', mood: '🙂' }); createNote('note', { title: 'N', body: 'x', folderId: f.id, pinned: true });
      // AI-shaped data (no network): a transcript, a translation and an AI mood
      createNote('journal', { body: 'Aaj bahut kaam tha', ai: { hash: 'x', lang: 'hi', en: 'Lots of work today', mood: 2, model: 'm', at: 1 },
        attachments: [{ blobId: 'fake-tx', kind: 'audio', mime: 'audio/webm', duration: 6, size: 1, createdAt: 1, peaks: [0.4, 0.6],
          transcript: { text: 'Went for a walk. Then called mum.', segments: [{ s: 0, e: 2, t: 'Went for a walk.' }, { s: 2, e: 5, t: 'Then called mum.' }], model: 'm', at: 1 } }] });
      const H = window.__sk.habits; const med = H.fromTemplate(H.TEMPLATES[0]); const sp = H.fromTemplate(H.TEMPLATES[1], { after: { habitId: med.id } });
      H.toggleStep(sp, H.habitDay(Date.now()), sp.steps[0].id, true); H.setMinimum(med, H.habitDay(Date.now()), true);
      return { t: createNote('task', { title: 'L', tasks: [{ id: 'a', text: 'do', done: false, due: '2026-12-20' }] }).id, f: f.id, h: sp.id }; });
    p.on('dialog', (d) => d.accept());
    for (const h of ['#/', '#/calendar', '#/calendar/upcoming', '#/calendar/year', '#/notes', `#/folder/${ids.f}`, '#/tasks', '#/tags', '#/tag/walk', '#/search', '#/settings', `#/item/${ids.t}`, '#/ask', '#/ask/chat', '#/ask/chat?q=How%20regular%20was%20I%20this%20week%3F', '#/settings?ai', '#/habits', '#/habits?open', `#/habit/${ids.h}`, '#/habit-edit/new']) {
      await p.goto(URL + (h.includes('?q=') ? h : h.replace(/\?.*$/, ''))); await p.waitForTimeout(400);
      if (h === '#/' && !(await p.locator('.tr-box').count())) await p.getByRole('button', { name: 'See translation' }).first().click();
      if (h.includes('?q=')) await p.locator('.msg.bot .local li').first().waitFor();
      if (h === '#/habits?open') { await p.getByRole('button', { name: /1\/6 steps done/ }).click(); await p.waitForTimeout(200); }
      if (h === '#/settings?ai') { await p.evaluate(() => window.__sk.setAi({ enabled: true, auto: false })); await p.waitForTimeout(300); }
      await p.addScriptTag({ content: axe.source });
      const r = await p.evaluate(() => window.axe.run(document, { resultTypes: ['violations'] }));
      const serious = r.violations.filter((v) => ['serious', 'critical'].includes(v.impact));
      bad += serious.length;
      for (const v of serious) console.log(label, h, v.impact, v.id, v.nodes.length, '|', v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' ; '));
    }
    await c.close();
  }
  await b.close();
  console.log(bad ? `${bad} serious accessibility issue(s)` : 'a11y: no serious or critical issues');
  process.exit(bad ? 1 : 0);
})();
