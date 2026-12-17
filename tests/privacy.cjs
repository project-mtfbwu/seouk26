// Privacy between people: three signed-in people (owner, developer, tester) can't see or touch
// each other's journals, and a passkey-locked journal can't be opened by the server or the owner.
// node tests/privacy.cjs   (needs `wrangler dev` on :8787 with ACCESS_DEV=1)
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const { uxCheck } = require('./ux.cjs');
const URL = process.env.SK_URL || 'http://localhost:8787/'; // localhost: a valid passkey domain (an IP is not)
const ok = (m) => console.log('✓', m);
const fail = (m) => { throw new Error(m); };
const START = Date.now(), run = START.toString(36);
const PEOPLE = ['owner', 'developer', 'tester'].map((who) => ({ who, email: `${who}-${run}@example.test`, mark: `MARK-${who}-${run}` }));
const d1 = (sql) => JSON.parse(execSync(`npx wrangler d1 execute seouk26 --local -c wrangler.noai.jsonc --json --command "${sql}"`,
  { env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' }, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28 }).toString())[0].results;

let ed;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
async function person() { const priv = crypto.randomBytes(32); return { priv, pub: Buffer.from(await ed.getPublicKeyAsync(priv)).toString('hex') }; }
async function call(k, method, path, body, raw) {
  const ts = String(Date.now());
  const bytes = raw ?? (body ? Buffer.from(JSON.stringify(body)) : Buffer.alloc(0));
  const hash = raw ? 'UNSIGNED-PAYLOAD' : sha(bytes);
  const sig = Buffer.from(await ed.signAsync(Buffer.from(`${method}\n${path}\n${ts}\n${hash}`), k.priv)).toString('hex');
  const r = await fetch(new globalThis.URL(path, URL), { method, body: method === 'GET' ? undefined : bytes,
    headers: { 'x-sk-pub': k.pub, 'x-sk-ts': ts, 'x-sk-sig': sig, 'content-type': raw ? 'application/octet-stream' : 'application/json', ...(raw ? { 'content-length': String(raw.length) } : {}) } });
  return { status: r.status, body: await r.text() };
}

(async () => {
  ed = await import('@noble/ed25519');

  // ---------- 1. the server API, attacked directly with signed requests ----------
  const A = await person(), B = await person();
  const noteId = 'n' + crypto.randomBytes(8).toString('hex');
  const ct = crypto.randomBytes(48).toString('base64'), nonce = crypto.randomBytes(24).toString('base64');
  if ((await call(A, 'POST', '/api/notes', { notes: [{ id: noteId, ciphertext: ct, nonce, updated_at: Date.now() }] })).status !== 200) fail('A could not write');
  const pullB = JSON.parse((await call(B, 'GET', '/api/notes?since=0')).body);
  if (pullB.notes.some((n) => n.id === noteId)) fail("B's pull returned A's row");
  await call(B, 'POST', '/api/notes', { notes: [{ id: noteId, ciphertext: crypto.randomBytes(48).toString('base64'), nonce, updated_at: Date.now() + 1e6 }] });
  const row = d1(`SELECT user_pubkey, ciphertext FROM notes WHERE id = '${noteId}'`)[0];
  if (row.user_pubkey !== A.pub || row.ciphertext !== ct) fail("B overwrote A's row");
  ok("API: a person's pull never returns another person's rows, and writing to their row id changes nothing");

  const blobId = 'b' + crypto.randomBytes(8).toString('hex');
  if ((await call(A, 'PUT', `/api/blobs/${blobId}`, null, crypto.randomBytes(2048))).status !== 200) fail('A could not upload');
  if ((await call(B, 'GET', `/api/blobs/${blobId}`)).status !== 404) fail("B could download A's recording");
  if ((await call(B, 'PUT', `/api/blobs/${blobId}`, null, crypto.randomBytes(16))).status !== 409) fail("B could replace A's recording");
  await call(B, 'DELETE', `/api/blobs/${blobId}`);
  if ((await call(A, 'GET', `/api/blobs/${blobId}`)).status !== 200) fail("B deleted A's recording");
  ok("API: another person can't download, replace or delete someone's recording (404 / 409 / no effect)");

  const shareId = crypto.randomBytes(12).toString('base64url');
  const s = await call(A, 'POST', '/api/shares', { id: shareId, kind: 'note', ciphertext: ct, nonce, mediaCount: 0 });
  if (s.status !== 200) fail('A could not make a share link: ' + s.body);
  if (JSON.parse((await call(B, 'GET', '/api/shares')).body).shares.some((x) => x.id === shareId)) fail("B sees A's share links");
  await call(B, 'DELETE', `/api/shares/${shareId}`);
  if (!d1(`SELECT id FROM shares WHERE id = '${shareId}'`).length) fail("B turned off A's share link");
  await call(A, 'DELETE', `/api/shares/${shareId}`);
  ok("API: another person can't list or turn off someone's share links");

  const forged = { ...B, pub: A.pub }; // B's key, claiming to be A
  if ((await call(forged, 'GET', '/api/notes?since=0')).status !== 401) fail('a forged signature was accepted');
  if ((await fetch(new globalThis.URL('/api/notes?since=0', URL))).status !== 401) fail('an unsigned request was accepted');
  ok('API: unsigned requests and requests signed with someone else\'s key are refused (401)');

  // ---------- 2. three people in the real app ----------
  const browser = await chromium.launch();
  for (const p of PEOPLE) {
    p.ctx = await browser.newContext({ ...devices['iPhone 13'] });
    await p.ctx.addCookies([{ name: 'dev_access_email', value: encodeURIComponent(p.email), url: URL }]);
    p.page = await p.ctx.newPage();
    p.cdp = await p.ctx.newCDPSession(p.page);
    await p.cdp.send('WebAuthn.enable');
    await p.cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    p.errors = []; p.page.on('pageerror', (e) => p.errors.push(e.message));
    await p.page.goto(URL);
    await p.page.getByLabel('New entry').fill(`${p.mark} private thoughts`);
    await p.page.keyboard.press('Enter');
    await p.page.getByText(p.mark).first().waitFor();
  }
  await PEOPLE[0].page.waitForTimeout(3500); // let everyone sync
  for (const p of PEOPLE) {
    await p.page.reload(); await p.page.getByText(p.mark).first().waitFor({ timeout: 20000 });
    const text = await p.page.evaluate(() => document.body.innerText);
    for (const o of PEOPLE) if (o !== p && text.includes(o.mark)) fail(`${p.who} can see ${o.who}'s entry`);
    p.phrase = await p.page.evaluate(() => localStorage.getItem('sk:phrase'));
  }
  if (new Set(PEOPLE.map((p) => p.phrase)).size !== 3) fail('two people share a journal key');
  ok('App: owner, developer and tester each see only their own entry; three separate journal keys');

  const rows = d1(`SELECT ciphertext FROM notes WHERE server_seq >= ${START}`), dump = JSON.stringify(rows);
  if (rows.length < 3) fail('entries did not reach the server');
  for (const p of PEOPLE) {
    if (dump.includes(p.mark)) fail('an entry is stored readable');
    for (const r of rows) if (Buffer.from(r.ciphertext, 'base64').toString('latin1').includes(p.mark)) fail('an entry is stored readable (base64)');
  }
  ok('Server: every entry in the database is ciphertext; none of the three entries is readable there');

  // ---------- 3. the developer locks her journal with a passkey ----------
  const dev = PEOPLE[1], owner = PEOPLE[0];
  const nudge = dev.page.getByRole('region', { name: 'Make your journal fully private' });
  await nudge.waitFor();
  await uxCheck(dev.page, 'lock nudge (light)', { scope: '.lock-nudge' });
  await dev.page.screenshot({ path: 'test-results/privacy-nudge.png' });
  const lockBtn = nudge.getByRole('button', { name: /Lock with passkey/ });
  await lockBtn.click();
  const finish = nudge.getByRole('button', { name: /Finish/ });
  await Promise.race([nudge.waitFor({ state: 'detached', timeout: 15000 }), finish.waitFor({ timeout: 15000 }).then(() => finish.click())]);
  await nudge.waitFor({ state: 'detached', timeout: 15000 });
  const accts = d1(`SELECT sealed, passkeys FROM accounts WHERE updated_at >= ${START}`);
  const locked = accts.filter((a) => a.passkeys);
  if (locked.length < 1) fail('no account is locked');
  const lk = locked.map((a) => JSON.parse(a.passkeys)).find((l) => dev.phrase && l.keys.length);
  if (locked.some((a) => a.sealed !== '')) fail('a locked account still has a server-readable copy');
  const all = JSON.stringify(accts);
  for (const p of PEOPLE) if (all.includes(p.email) || all.includes(p.phrase.split(' ').slice(0, 4).join(' '))) fail('accounts table holds an e-mail or phrase in the clear');
  ok("Lock: the developer's passkey lock made the server drop its readable copy (sealed = '', only the passkey-wrapped key remains)");

  const acctRes = await dev.page.evaluate(async () => (await fetch('/api/account', { headers: { 'x-seouk26': '1' } })).json());
  if (acctRes.phrase !== null || !acctRes.lock) fail('server still hands out the phrase');
  const put = await dev.page.evaluate(async (phrase) => (await fetch('/api/account', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-seouk26': '1' }, body: JSON.stringify({ phrase, replace: true }) })).status, dev.phrase);
  if (put !== 423) fail('server accepted a readable copy back after locking: ' + put);
  ok('Lock: the server now answers with no key, and refuses to take a readable copy back (423)');
  if (!lk) fail('lock missing');

  // ---------- 4. the developer on a "new device": passkey, then recovery phrase ----------
  await dev.page.goto(URL + '#/settings');
  await dev.page.getByText('Locked with passkey').waitFor();
  await uxCheck(dev.page, 'settings privacy (locked)', { scope: '.ios' });
  await dev.page.getByText('Locked with passkey').scrollIntoViewIfNeeded();
  await dev.page.screenshot({ path: 'test-results/privacy-settings.png' });
  dev.page.once('dialog', (d) => d.accept());
  await dev.page.getByRole('button', { name: /Log out/ }).click();
  await dev.page.waitForURL(/cdn-cgi\/access\/logout/);
  if (await dev.page.evaluate(() => localStorage.getItem('sk:phrase'))) fail('phrase left behind after log out');
  await dev.page.goto(URL);
  await dev.page.getByRole('heading', { name: 'Open your journal' }).waitFor();
  await uxCheck(dev.page, 'passkey gate (light)', { primary: ['.welcome-actions .btn-primary'] });
  await dev.page.screenshot({ path: 'test-results/privacy-gate.png' });
  await dev.page.emulateMedia({ colorScheme: 'dark' });
  await uxCheck(dev.page, 'passkey gate (dark)', { primary: ['.welcome-actions .btn-primary'] });
  await dev.page.emulateMedia({ colorScheme: 'light' });
  await dev.page.getByRole('button', { name: 'Unlock with passkey' }).click();
  await dev.page.getByText(dev.mark).first().waitFor({ timeout: 20000 });
  ok('New device: the developer signs in, unlocks with her passkey and gets her journal back');

  const other = await browser.newContext({ ...devices['iPhone 13'] });
  await other.addCookies([{ name: 'dev_access_email', value: encodeURIComponent(dev.email), url: URL }]);
  const op = await other.newPage(); await op.goto(URL);
  await op.getByRole('button', { name: 'Use my recovery phrase' }).click();
  await op.getByLabel('Recovery phrase').fill(owner.phrase);
  await op.getByRole('button', { name: 'Open journal' }).click();
  await op.getByText('That phrase opens a different journal.').waitFor();
  await op.getByLabel('Recovery phrase').fill(dev.phrase);
  await op.getByRole('button', { name: 'Open journal' }).click();
  await op.getByText(dev.mark).first().waitFor({ timeout: 20000 });
  ok("New device without the passkey: the owner's phrase is refused; her own recovery phrase opens it");

  // ---------- 5. the owner still can't get in, and isn't affected ----------
  const ownerView = await owner.page.evaluate(async () => (await fetch('/api/account', { headers: { 'x-seouk26': '1' } })).json());
  if (ownerView.email !== owner.email || ownerView.phrase === dev.phrase) fail("the owner's sign-in returned the developer's key");
  await owner.page.reload(); await owner.page.getByText(owner.mark).first().waitFor({ timeout: 20000 });
  if ((await owner.page.evaluate(() => document.body.innerText)).includes(dev.mark)) fail('owner sees developer entry');
  ok("Owner: their sign-in returns only their own key; the developer's journal never appears");

  await owner.page.goto(URL + '#/settings');
  await owner.page.getByText('Key kept by the server').waitFor();
  await uxCheck(owner.page, 'settings privacy (not locked)', { scope: '.ios' });
  for (const p of [...PEOPLE]) if (p.errors.length) fail(`${p.who} page errors: ${p.errors.join(' | ')}`);
  ok('Settings says plainly which journals are locked and which the server can still open; no page errors');
  await browser.close();
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
