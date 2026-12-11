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
      return { t: createNote('task', { title: 'L', tasks: [{ id: 'a', text: 'do', done: false, due: '2026-12-20' }] }).id, f: f.id }; });
    for (const h of ['#/', '#/calendar', '#/calendar/upcoming', '#/calendar/year', '#/notes', `#/folder/${ids.f}`, '#/tasks', '#/tags', '#/tag/walk', '#/search', '#/settings', `#/item/${ids.t}`]) {
      await p.goto(URL + h); await p.waitForTimeout(400);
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
