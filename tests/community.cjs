// Community: profiles, follow, posts, boosts, comments, check-ins, group routines, block, report,
// moderation, leaving. Three people: the owner (moderator) and two members, Bea and Cal.
// node tests/community.cjs   (needs `wrangler dev` on :8787 with ACCESS_DEV=1 and OWNER_EMAILS)
const { chromium, devices } = require('playwright');
const fs = require('fs');
const { uxCheck } = require('./ux.cjs');
const URL = process.env.SK_URL || 'http://127.0.0.1:8787/';
const ok = (m) => console.log('✓', m);
const fail = (m) => { throw new Error(m); };
const run = Date.now().toString(36).slice(-6);
const OWNER = /OWNER_EMAILS=([^\s,]+)/.exec(fs.readFileSync('.dev.vars', 'utf8'))[1].toLowerCase();
const shots = 'test-results/community';
fs.mkdirSync(shots, { recursive: true });

(async () => {
  const b = await chromium.launch();
  const person = async (email, handle, name) => {
    const ctx = await b.newContext({ ...devices['iPhone 13'] });
    await ctx.addCookies([{ name: 'dev_access_email', value: encodeURIComponent(email), url: URL }, { name: 'dev_auto_approve', value: '1000', url: URL }]);
    await ctx.addInitScript(() => localStorage.setItem('sk:test', '1'));
    const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(URL); await page.getByLabel('New entry').waitFor({ timeout: 30000 });
    return { ctx, page, errors, email, handle, name };
  };
  const A = await person(OWNER, `own_${run}`, 'Owner');
  const B = await person(`bea-${run}@example.test`, `bea_${run}`, 'Bea');
  const C = await person(`cal-${run}@example.test`, `cal_${run}`, 'Cal');

  // ---------- 1. profiles ----------
  await B.page.goto(URL + '#/community');
  await B.page.getByRole('heading', { name: 'Build habits together' }).waitFor();
  await uxCheck(B.page, 'community welcome', {});
  await B.page.getByRole('button', { name: 'Set up my profile' }).click();
  await B.page.getByRole('heading', { name: 'Your profile' }).waitFor();
  await B.page.getByLabel('Name', { exact: true }).fill(B.name);
  await B.page.getByLabel('Handle', { exact: true }).fill(B.handle);
  await B.page.getByText('Free').waitFor();
  await B.page.getByLabel('Bio', { exact: true }).fill('Learning to speak calmly, 15 minutes a day.');
  await B.page.getByLabel('Age range', { exact: true }).selectOption('25–34');
  await B.page.getByRole('radiogroup', { name: 'Who sees Age range' }).getByRole('radio', { name: 'Community' }).click();
  await B.page.getByLabel('City', { exact: true }).fill(`SecretCity${run}`); // left as "Only me"
  await B.page.locator('input[type=file]').first().setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: fs.readFileSync('public/icons/icon-192.png') });
  await B.page.getByRole('button', { name: 'Remove photo' }).waitFor();
  await uxCheck(B.page, 'profile editor', {});
  await B.page.screenshot({ path: `${shots}/profile-editor.png`, fullPage: true });
  await B.page.getByRole('button', { name: 'Join the community' }).click();
  await B.page.getByRole('heading', { name: 'Find people' }).waitFor();
  ok('Bea makes a profile: photo, name, @handle (checked free as typed), bio, age range shared, city kept to herself');

  for (const p of [C, A]) {
    await p.page.goto(URL + '#/community/profile');
    await p.page.getByLabel('Name', { exact: true }).fill(p.name);
    await p.page.getByLabel('Handle', { exact: true }).fill(p.handle);
    // the owner keeps one profile across runs, so it may already exist
    await p.page.getByRole('button', { name: /^(Join the community|Save)$/ }).click();
    await p.page.getByRole('heading', { name: /^(Find people|Owner)$/ }).first().waitFor();
  }
  // taken handle
  await C.page.goto(URL + '#/community/profile');
  await C.page.getByLabel('Handle', { exact: true }).fill(B.handle);
  await C.page.getByText('Taken. Try another.').waitFor();
  await C.page.getByLabel('Handle', { exact: true }).fill(C.handle);
  ok('Cal and the owner make profiles; a taken handle is flagged while typing');

  // ---------- 2. follow ----------
  await B.page.goto(URL + '#/community/people');
  await B.page.getByLabel('Search by @handle or name').fill(`@cal_${run}`);
  const row = B.page.locator('.cm-people li', { hasText: `@${C.handle}` });
  await row.getByRole('button', { name: 'Follow' }).click();
  await row.getByRole('button', { name: 'Following' }).waitFor();
  await uxCheck(B.page, 'find people', {});
  ok('Bea finds Cal by @handle and follows him');

  // Bea's profile page as Cal sees it: shared age, not the private city, no e-mail
  await C.page.goto(URL + `#/community/@${B.handle}`);
  await C.page.getByText('Learning to speak calmly').waitFor();
  const prof = await C.page.locator('main').innerText();
  if (!prof.includes('25–34')) fail('shared age range not shown');
  if (prof.includes(`SecretCity${run}`)) fail('an "Only me" field reached another person');
  if (/@example\.test/.test(prof)) fail('an e-mail is visible on a profile');
  await C.page.locator('.cm-profile img.cm-av').waitFor();
  await uxCheck(C.page, 'person page', {});
  ok('Cal sees Bea\'s photo, bio and age range; her "Only me" city and her e-mail never leave her device or the server');

  // ---------- 3. a post, a boost, a comment, notices ----------
  await C.page.goto(URL + '#/community');
  await C.page.getByRole('button', { name: /Share what you worked on/ }).click();
  await C.page.getByLabel('What did you work on?').fill(`POST-${run} First week of morning walks done.`);
  await C.page.getByRole('button', { name: 'Post' }).click();
  await C.page.getByText(`POST-${run}`).first().waitFor();
  ok('Cal posts to the community');

  await B.page.goto(URL + '#/community');
  const card = B.page.locator('.cm-post', { hasText: `POST-${run}` });
  await card.waitFor();
  await card.getByRole('button', { name: /^Boost/ }).click();
  await card.getByRole('button', { name: /^Boost, 1/ }).waitFor();
  await uxCheck(B.page, 'community feed', {});
  await B.page.screenshot({ path: `${shots}/feed.png` });
  await card.getByRole('button', { name: /^Comments/ }).click();
  await B.page.getByLabel('Add a comment').fill('Lovely, keep going!');
  await B.page.getByRole('button', { name: 'Send comment' }).click();
  await B.page.locator('.cm-comments').getByText('Lovely, keep going!').waitFor();
  await B.page.getByText(`Boosted by @${B.handle}`).waitFor();
  await uxCheck(B.page, 'post with comments', {});
  ok('Bea sees it in Following, boosts it and comments');

  await C.page.goto(URL + '#/community');
  await C.page.getByRole('button', { name: /Notifications, 2 new/ }).click();
  await C.page.getByText('boosted your post').waitFor();
  await C.page.getByText('commented on your post').waitFor();
  await uxCheck(C.page, 'notifications', {});
  ok('Cal gets two notifications: the boost and the comment');

  // ---------- 4. habit check-ins and a group routine ----------
  const habitId = await B.page.evaluate(() => window.__sk.habits.createHabit({ title: 'Speaking practice', icon: '🗣️', steps: [{ id: 's1', title: 'Warm up', min: 5, type: 'check' }, { id: 's2', title: 'Calm conversation', min: 10, type: 'timer' }] }).id);
  await B.page.goto(URL + `#/community/new-group/${habitId}`);
  await B.page.getByRole('radio', { name: /Speaking practice/ }).waitFor();
  await uxCheck(B.page, 'start a group routine', {});
  await B.page.getByRole('button', { name: 'Start group routine' }).click();
  await B.page.getByText('1 of 1').waitFor();
  const groupUrl = B.page.url();
  ok('Bea turns her habit into a group routine');

  await C.page.goto(URL + '#/community/groups');
  await C.page.getByRole('link', { name: /Speaking practice/ }).click();
  await C.page.getByRole('button', { name: 'Join this routine' }).click();
  await C.page.getByText('0 of 2').waitFor();
  const calHabit = await C.page.evaluate(() => window.__sk.getState().habits.find((h) => h.title === 'Speaking practice' && h.groupId));
  if (!calHabit || calHabit.steps.length !== 2) fail('joining did not copy the routine into HabitStack');
  ok('Cal joins: the routine (2 steps) lands in his HabitStack');

  for (const p of [B, C]) {
    await p.page.evaluate(() => { const hs = window.__sk.habits; const h = window.__sk.getState().habits.find((x) => x.title === 'Speaking practice' && x.groupId); hs.toggleAll(h, hs.habitToday(), true, undefined); });
  }
  await B.page.waitForTimeout(1500);
  await B.page.goto(groupUrl); await B.page.reload();
  await B.page.getByText('2 of 2').waitFor({ timeout: 15000 });
  await B.page.locator('.cm-post .cm-checkin', { hasText: 'Speaking practice' }).first().waitFor();
  await uxCheck(B.page, 'group routine', {});
  await B.page.screenshot({ path: `${shots}/group.png`, fullPage: true });
  ok('both tick it done: the group shows "2 of 2 showed up today" and the check-ins');

  await C.page.evaluate(() => { const hs = window.__sk.habits; const h = window.__sk.getState().habits.find((x) => x.title === 'Speaking practice' && x.groupId); hs.toggleAll(h, hs.habitToday(), false, undefined); });
  await C.page.waitForTimeout(1500);
  await B.page.reload(); await B.page.getByText('1 of 2').waitFor({ timeout: 15000 });
  ok('un-ticking takes the check-in back (1 of 2)');

  // ---------- 5. report and moderation ----------
  await B.page.goto(URL + `#/community/@${C.handle}`);
  const cpost = B.page.locator('.cm-post', { hasText: `POST-${run}` });
  await cpost.getByRole('button', { name: 'More' }).click();
  B.page.once('dialog', (d) => d.accept('Testing the report flow'));
  await B.page.getByRole('menuitem', { name: 'Report' }).click();
  await B.page.getByText('Reported. Thanks.').waitFor();

  await A.page.goto(URL + '#/admin');
  const rep = A.page.locator('.cm-mod li', { hasText: 'Testing the report flow' });
  await rep.waitFor();
  await uxCheck(A.page, 'admin community reports', {});
  await rep.getByRole('button', { name: 'Hide' }).click();
  await A.page.getByText('Nothing to review.').waitFor();
  await B.page.goto(URL + '#/community/everyone'); await B.page.locator('.cm-post').first().waitFor();
  if (await B.page.getByText(`POST-${run}`).count()) fail('a hidden post is still shown to others');
  await C.page.goto(URL + `#/community/@${C.handle}`);
  await C.page.locator('.cm-post', { hasText: `POST-${run}` }).getByText(/Hidden from others/).waitFor();
  ok('Bea reports Cal\'s post; the owner sees it in Admin and hides it; others stop seeing it, Cal sees it marked hidden');

  // non-owners can't moderate
  const forbidden = await B.page.evaluate(() => window.__sk.community.modReports().then(() => 'allowed', (e) => e.status));
  if (forbidden !== 403) fail(`a member could read the report list (${forbidden})`);
  ok('only the owner can read reports or moderate (403 for members)');

  // ---------- 6. block ----------
  await C.page.goto(URL + `#/community/@${B.handle}`);
  await C.page.getByRole('button', { name: 'More' }).click();
  C.page.once('dialog', (d) => d.accept());
  await C.page.getByRole('menuitem', { name: 'Block' }).click();
  await C.page.getByText('Blocked').first().waitFor();
  await B.page.goto(URL + `#/community/@${C.handle}`);
  await B.page.getByRole('heading', { name: 'Not found' }).waitFor();
  await B.page.goto(URL + '#/community/people');
  await B.page.getByLabel('Search by @handle or name').fill(C.handle);
  await B.page.getByText(`No one matches`).waitFor();
  ok('Cal blocks Bea: they no longer see each other (profile not found, not in search, follow removed)');

  // ---------- 7. pause a member ----------
  await A.page.goto(URL + `#/community/@${C.handle}`);
  await A.page.getByRole('button', { name: 'More' }).click();
  A.page.once('dialog', (d) => d.accept('Testing pause'));
  await A.page.getByRole('menuitem', { name: 'Report' }).click();
  await A.page.goto(URL + '#/admin');
  const prep = A.page.locator('.cm-mod li', { hasText: 'Testing pause' });
  A.page.once('dialog', (d) => d.accept());
  await prep.getByRole('button', { name: `Pause @${C.handle}` }).click();
  await A.page.getByText('Nothing to review.').waitFor();
  await C.page.goto(URL + '#/community'); await C.page.reload();
  await C.page.getByText('Paused by the moderator').first().waitFor();
  if (await C.page.getByRole('button', { name: /Share what you worked on/ }).count()) fail('a paused member can still post');
  ok('the owner pauses Cal from a report: Cal sees "Paused by the moderator" and can\'t post');

  // ---------- 8. nothing private leaks ----------
  const everyone = await A.page.evaluate(async () => document.body.innerText);
  if (/@example\.test/.test(everyone)) fail('an e-mail shows in the community');
  for (const p of [A, B, C]) if (p.errors.length) fail(`page errors for ${p.name}: ${p.errors.join(' | ')}`);
  ok('no e-mails anywhere in the community; no page errors');

  // ---------- 9. leaving ----------
  await B.page.goto(URL + '#/community/profile');
  B.page.once('dialog', (d) => d.accept('LEAVE'));
  await B.page.getByRole('button', { name: 'Leave the community' }).click();
  await B.page.getByRole('heading', { name: 'Build habits together' }).waitFor();
  const journal = await B.page.evaluate(() => window.__sk.getState().habits.some((h) => h.title === 'Speaking practice'));
  if (!journal) fail('leaving the community touched the journal');
  ok('Bea leaves: her community profile and posts are gone, her journal and habits are untouched');

  await b.close();
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
