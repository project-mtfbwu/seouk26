// seouk26.com login: e-mail → 6-digit code → session cookie; wrong codes, resend wait, log out,
// removal ends sessions, /login while signed in goes to the app. UX both steps, light and dark.
// node tests/login.cjs   (needs `wrangler dev` on :8787 without a mail binding: codes come back as devCode)
const { chromium, devices } = require('playwright');
const { uxCheck } = require('./ux.cjs');
const URL = process.env.SK_URL || 'http://localhost:8787/';
const OWNER = 'owner@example.test';
const ok = (m) => console.log('✓', m);
const fail = (m) => { throw new Error(m); };
(async () => {
  const b = await chromium.launch();
  const c = await b.newContext({ ...devices['iPhone 13'] });
  await c.addCookies([{ name: 'dev_access_gate', value: '1', url: URL }, { name: 'dev_auto_approve', value: '1000', url: URL }]);
  const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const email = `login-${Date.now()}@example.test`;

  // front page → Log in stays on this site
  await p.goto(URL); await p.getByRole('heading', { name: 'Your private journal.' }).waitFor();
  await p.getByRole('link', { name: 'Log in' }).first().click();
  await p.getByRole('heading', { name: 'Log in' }).waitFor();
  if (new globalThis.URL(p.url()).host !== new globalThis.URL(URL).host) fail('Log in left the site');
  await uxCheck(p, 'login: e-mail (light)', {}); await p.screenshot({ path: 'test-results/login-email.png' });
  await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(300); await uxCheck(p, 'login: e-mail (dark)', {}); await p.emulateMedia({ colorScheme: 'light' });
  ok('Log in opens seouk26.com/login (no Cloudflare page)');

  // bad e-mail
  await p.getByLabel('E-mail').fill('not-an-email@x'); await p.getByRole('button', { name: 'Send code' }).click();
  await p.waitForTimeout(300);
  await p.getByLabel('E-mail').fill(email); await p.getByRole('button', { name: 'Send code' }).click();
  await p.getByRole('heading', { name: 'Check your e-mail' }).waitFor();
  const code1 = await p.evaluate(() => window.__devCode);
  if (!/^\d{6}$/.test(code1 ?? '')) fail('no 6-digit code was made');
  await uxCheck(p, 'login: code (light)', {}); await p.screenshot({ path: 'test-results/login-code.png' });
  await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(300); await uxCheck(p, 'login: code (dark)', {}); await p.emulateMedia({ colorScheme: 'light' });
  if (!(await p.getByRole('button', { name: /New code in \d+s/ }).isDisabled())) fail('can ask for a new code straight away');
  const again = await p.evaluate(async (email) => (await fetch('/api/login/start', { method: 'POST', headers: { 'content-type': 'application/json', 'x-seouk26': '1' }, body: JSON.stringify({ email }) })).status, email);
  if (again !== 429) fail(`a second code within 30 s was allowed (${again})`);
  ok('code sent; a new one only after 30 s');

  // wrong code, then cross-site POST refused
  const wrong = code1 === '000000' ? '111111' : '000000';
  await p.getByLabel('6-digit code').fill(wrong);
  await p.getByText(/isn’t right\. 4 tries left/).waitFor();
  const csrf = await p.evaluate(async (email) => (await fetch('/api/login/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, code: '123456' }) })).status, email);
  if (csrf !== 400) fail('verify accepted a request without the app header');
  ok('a wrong code is refused and says how many tries are left');

  // right code → in, cookie is HttpOnly
  await p.getByLabel('6-digit code').fill(code1);
  await p.waitForURL((u) => u.pathname === '/');
  const ck = (await c.cookies()).find((x) => x.name === 'sk_session');
  if (!ck || !ck.httpOnly || ck.sameSite !== 'Lax') fail('session cookie missing or not HttpOnly/SameSite=Lax');
  if (ck.expires * 1000 < Date.now() + 300 * 864e5) fail('session does not last');
  const me = await p.evaluate(async () => (await fetch('/api/account', { headers: { 'x-seouk26': '1' } })).json());
  if (!me.signedIn || me.email !== email) fail('signed in as the wrong person: ' + JSON.stringify(me));
  const reuse = await p.evaluate(async ([email, code]) => (await fetch('/api/login/verify', { method: 'POST', headers: { 'content-type': 'application/json', 'x-seouk26': '1' }, body: JSON.stringify({ email, code }) })).status, [email, code1]);
  if (reuse === 200) fail('a code worked twice');
  ok('the right code logs in on seouk26.com; session cookie is HttpOnly, SameSite=Lax, ~400 days; a code works once');

  // /login while signed in → app; reload stays signed in
  await p.goto(URL + 'login'); await p.waitForURL((u) => u.pathname === '/');
  await p.reload(); const still = await p.evaluate(async () => (await fetch('/api/account')).json());
  if (!still.signedIn) fail('not signed in after reload');
  ok('stays logged in; /login goes straight to the app');

  // five wrong tries lock the code
  const e2 = `lock-${Date.now()}@example.test`;
  const api = (path, body) => p.evaluate(async ([path, body]) => { const r = await fetch('/api/login/' + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-seouk26': '1' }, body: JSON.stringify(body), credentials: 'omit' }); return { s: r.status, j: await r.json() }; }, [path, body]);
  const st = await api('start', { email: e2 });
  let last; for (let i = 0; i < 5; i++) last = await api('verify', { email: e2, code: st.j.devCode === '999999' ? '888888' : '999999' });
  const after = await api('verify', { email: e2, code: st.j.devCode });
  if (last.s !== 429 || after.s === 200) fail('the code still worked after 5 wrong tries');
  ok('after 5 wrong tries the code stops working');

  // owner removes them → logged out everywhere
  const o = await b.newContext({ ...devices['iPhone 13'] });
  await o.addCookies([{ name: 'dev_access_email', value: encodeURIComponent(OWNER), url: URL }]);
  const op = await o.newPage(); await op.goto(URL + '#/admin');
  const rm = await op.evaluate(async (email) => (await fetch(`/api/requests/member/${encodeURIComponent(email)}/remove`, { method: 'POST', headers: { 'x-seouk26': '1' } })).status, email);
  if (rm !== 200) fail('owner could not remove: ' + rm);
  const gone = await p.evaluate(async () => (await fetch('/api/account')).json());
  if (gone.signedIn) fail('a removed person is still logged in');
  await op.evaluate(async (email) => fetch(`/api/requests/member/${encodeURIComponent(email)}/restore`, { method: 'POST', headers: { 'x-seouk26': '1' } }), email);
  await o.close();
  ok('removing someone ends their sessions');

  // log out
  await p.getByLabel('E-mail').waitFor({ timeout: 1 }).catch(() => {});
  await p.goto(URL + 'login'); await p.getByLabel('E-mail').fill(email); await p.getByRole('button', { name: 'Send code' }).click().catch(() => {});
  await p.waitForTimeout(31000); await p.getByRole('button', { name: 'Send a new code' }).click();
  await p.waitForFunction(() => window.__devCode); const code2 = await p.evaluate(() => window.__devCode);
  await p.getByLabel('6-digit code').fill(code2); await p.waitForURL((u) => u.pathname === '/');
  await p.waitForTimeout(800);
  await p.evaluate(async () => { const m = await import('/src/lib/account.ts').catch(() => null); return !!m; }).catch(() => {});
  const lo = await p.evaluate(async () => (await fetch('/api/login/logout', { method: 'POST', headers: { 'x-seouk26': '1' } })).status);
  if (lo !== 200) fail('log out failed');
  const out = await p.evaluate(async () => (await fetch('/api/account')).json());
  if (out.signedIn) fail('still signed in after log out');
  if ((await c.cookies()).some((x) => x.name === 'sk_session' && x.value)) fail('session cookie kept after log out');
  ok('log out ends the session on the server and clears the cookie');

  if (errs.length) fail('page errors: ' + errs.join(' | '));
  await b.close();
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
