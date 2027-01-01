// Included scans and paying: the count on the first screen, the stop screen, no internet, the Plan & Usage card and
// coming back from Stripe. The homework server is a stand-in here (tests/hw-billing-test.mjs tests the real one).
import assert from 'node:assert/strict';
import { newPage, dismissModals } from './helpers.mjs';
import { makeScan } from './scan-fixture.mjs';

const API = 'https://api.rehearsalmusic.com';

export async function runFlow24ScanPlan(browser, baseUrl) {
  console.log('Flow 24: included scans are counted and explained, and the plan can be bought…');
  const { ctx, page, errors } = await newPage(browser, { width: 1440, height: 860 });
  const server = { plan: 'trialing', used: new Set(), down: false, billing: true, posts: [] };
  const scan = file => {
    if (server.monthly) return { allowed: server.monthly.left > 0, unlimited: false, counted: true, included: 10, left: server.monthly.left, known: false, plan: 'monthly' };
    if (server.plan === 'active' || !server.billing) return { allowed: true, unlimited: true, counted: server.billing, ...(server.billing && { plan: 'yearly' }) };
    const left = Math.max(0, 2 - server.used.size), known = server.used.has(file);
    return { allowed: left > 0 || known, unlimited: false, counted: true, plan: 'none', included: 2, left, known };
  };
  await ctx.route(`${API}/**`, async route => {
    const req = route.request(), url = new URL(req.url()), body = req.postDataJSON?.() || {};
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (server.down) return route.abort();
    const plan = server.plan === 'active' ? { status: 'active', canWrite: true, planEndsAt: Date.now() + 3e10 }
      : { status: 'trialing', canWrite: true, daysLeft: 9, trialEndsAt: Date.now() + 8e8 };
    if (server.expired && url.pathname !== '/api/health') return route.fulfill({ status: 401, json: { ok: false, error: 'Session expired' }, headers });
    if (req.method() === 'POST') server.posts.push([url.pathname, body]);
    if (url.pathname === '/api/scan/used') server.used.add(body.file);
    const answers = {
      '/api/health': { billingEnabled: server.billing },
      '/api/auth/teacher/me': { teacher: { id: 't', email: 'pat@school.test', name: 'Pat', plan, hasSubscription: server.plan === 'active' }, activeStudentCount: 0, scan: scan('') },
      '/api/scan/access': { scan: scan(url.searchParams.get('file')) },
      '/api/scan/used': { scan: scan(body.file) },
      '/api/classes': { classes: [] },
      '/api/billing/refresh': { plan },
      '/api/billing/checkout': { url: `${baseUrl}/version.json?pretend-stripe` }
    };
    return route.fulfill({ json: { ok: true, ...answers[url.pathname] }, headers });
  });
  page.setDefaultTimeout(8000);
  page.on('dialog', d => d.accept());   // 'this scan isn't saved yet'
  await page.addInitScript(() => {
    localStorage.setItem('rehearsal-hw-teacher-token', 'rt_test');
    if (window.ServiceWorkerContainer) ServiceWorkerContainer.prototype.register = () => new Promise(() => { });
  });
  await page.goto(`${baseUrl}/index.html`, { waitUntil: 'networkidle' });
  await dismissModals(page);
  const shot = name => process.env.SCAN_SHOT ? page.screenshot({ path: `${process.env.SCAN_SHOT}-${name}.png` }) : null;

  const made = makeScan();
  await page.evaluate(async ({ xml, pdf, partialPages }) => {
    await loadInOrder(SCAN_FIX_FILES);
    const job = { ok: true, status: 'completed', jobId: 'j', rawMusicxml: xml, mimeType: 'application/pdf', partialPages, selectedPages: [] };
    window.__fail = false;
    Object.assign(window.SCAN_CLIENT, {
      checkHealth: async () => ({ ok: true, engineAvailable: true }), isMemberSignInRequired: () => false, getLocalCache: () => null,
      cancelJob: async () => ({ ok: true }), createJob: async () => ({ ok: true, jobId: 'j', status: 'queued' }), getJob: async () => job,
      pollJob: async () => window.__fail ? { ok: false, status: 'failed', error: 'No notes were found.' } : job,
      originalUrl: () => '', partialPageImageUrl: () => '', matchLyrics: async () => ({ ok: false }),
      fetchPartialPageXml: async () => ({ ok: true, xml }), fetchOriginal: async () => new Response(new TextEncoder().encode(pdf))
    });
    window.__openScan = () => { RESOURCES.openTab('scan'); TAB = 'resources'; VIEW === 'edit' ? renderEditor() : go('edit'); };
    window.__openScan();
  }, made);
  const note = page.locator('#sf-usage');
  const choose = name => page.locator('#sf-file-in').setInputFiles({ name: `${name}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(`${made.pdf}\n%${name}`) });
  const start = async () => { await page.locator('#sf-pf-start').click(); };

  await note.waitFor();
  assert.match(await note.innerText(), /^2 of 2 scans left this month · No paid plan\s+See plans$/);
  assert.match(await page.locator('.sf-honest').innerText(), /Notes, rhythms and most words[\s\S]*left blank[\s\S]*Sometimes missed/);
  await shot('note');

  // A failed scan isn't counted; one that is read is.
  await page.evaluate(() => { window.__fail = true; });
  await choose('one'); await start();
  await page.locator('#sf-err-back').click();
  assert.equal(server.used.size, 0, 'a failed scan should not count');
  await page.evaluate(() => { window.__fail = false; });
  await choose('one'); await start();
  for (let i = 0; i < 50 && !server.used.size; i++) await page.waitForTimeout(100);
  assert.equal(server.used.size, 1);
  assert.match(server.posts.find(p => p[0] === '/api/scan/used')[1].file, /^[0-9a-f]{64}$/);

  // Out of included scans: the scan doesn't start, the reason is plain, and the same file still opens.
  server.used.add('another');
  await page.evaluate(() => { RESOURCES.openScan({}); });
  await page.waitForFunction(() => /^0 of 2 scans left/.test(document.querySelector('#sf-usage')?.textContent || ''));
  await choose('two');
  await page.locator('#sf-plan-go').waitFor();
  assert.match(await page.locator('.sf-card').innerText(), /You’ve used your 2 scans this month[\s\S]*\$9\/month with 10 scans a month, or \$79\/year with unlimited scans[\s\S]*still open, edit and export/);
  await shot('stop');
  await page.locator('#sf-plan-back').click();
  await choose('one');
  await page.locator('#sf-pf-start').waitFor();
  await page.evaluate(() => RESOURCES.openScan({}));

  // No internet: someone without a plan is asked to connect; Try again carries on where it left off.
  server.down = true;
  await choose('three');
  await page.locator('#sf-plan-go', { hasText: 'Try again' }).waitFor({ timeout: 10000 });
  server.down = false;
  await page.locator('#sf-plan-go').click();
  await page.locator('#sf-plan-go', { hasText: 'See the plan' }).waitFor();

  // See the plan → buy → back in Rehearsal with the plan on.
  await page.locator('#sf-plan-go').click();
  const card = page.locator('.card', { hasText: 'Plan & Usage' }).first();
  await card.locator('[data-hwt="checkout-annual"]').waitFor();
  assert.match(await card.innerText(), /No paid plan[\s\S]*Scans left this month\s*0 of 2/i);
  await shot('plan');
  const [stripe] = await Promise.all([ctx.waitForEvent('page'), card.locator('[data-hwt="checkout-annual"]').click()]);
  await stripe.waitForURL(/pretend-stripe/);
  const checkout = server.posts.find(p => p[0] === '/api/billing/checkout')[1];
  assert.equal(checkout.interval, 'annual');
  assert.equal(checkout.price, '$79/year');
  assert.match(checkout.successUrl, /index\.html\?billing=success$/);
  await stripe.close();
  server.plan = 'active';
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await card.locator('[data-hwt="billing-portal"]').waitFor();
  assert.equal(await card.locator('[data-hwt^="checkout"]').count(), 0, 'a second plan should not be offered');
  await shot('paid');

  // With a plan checked this week, scanning works without internet, and nothing is counted.
  await page.evaluate(() => window.__openScan());
  await page.evaluate(() => window.SCAN_PLAN.check());
  server.down = true;
  assert.equal((await page.evaluate(() => window.SCAN_PLAN.check('f'.repeat(64)))).allowed, true);
  await page.evaluate(() => localStorage.setItem('rehearsal-scan-plan', JSON.stringify({ unlimited: true, counted: true, plan: 'yearly', at: Date.now() - 8 * 864e5 })));
  assert.equal((await page.evaluate(() => window.SCAN_PLAN.check('f'.repeat(64)))).reason, 'offline', 'after a week it asks to connect');

  // The monthly plan: 10 a month, still scans without internet while some are left, and points to yearly when they're gone.
  server.down = false; server.monthly = { left: 7 };
  const say = () => page.evaluate(async () => { const s = await SCAN_PLAN.check('e'.repeat(64)); return [s.allowed, SCAN_PLAN.counter(s).left, s.allowed ? '' : SCAN_PLAN.stopScreen(s).title]; });
  assert.deepEqual(await say(), [true, '7 of 10 scans left this month', '']);
  server.down = true;
  assert.deepEqual(await say(), [true, '7 of 10 scans left this month', ''], 'scans left and checked this week');
  server.down = false; server.monthly.left = 0;
  assert.deepEqual(await say(), [false, '0 of 10 scans left this month', 'You’ve used your 10 scans this month']);
  await page.evaluate(() => window.__openScan());
  await choose('four');
  await page.locator('#sf-plan-go').waitFor();
  await shot('month-stop');
  await page.locator('#sf-plan-go').click();
  await card.getByText('Scans left this month').waitFor();
  assert.match(await card.innerText(), /0 of 10[\s\S]*Switch to yearly/);
  await shot('month-card');
  server.monthly = null; server.down = true;

  // Never checked before and no internet: it may scan, and is counted once connected.
  await page.evaluate(() => localStorage.removeItem('rehearsal-scan-plan'));
  server.plan = 'trialing'; server.used.clear();
  await page.evaluate(async () => { await window.SCAN_PLAN.check('a'.repeat(64)); await window.SCAN_PLAN.used('a'.repeat(64)); });
  server.down = false;
  assert.equal((await page.evaluate(() => window.SCAN_PLAN.check())).left, 1, 'the scan is counted late');

  // Rehearsal closed mid-scan: the scan is counted when it is reopened, once, and an older scan just opens.
  const reopen = win => page.evaluate(w => { const el = document.createElement('div'); document.body.append(el); mountScanFix(el, w); window.__win = w; }, win);
  await reopen({ jobId: 'j' });
  await page.waitForTimeout(800);
  assert.equal(server.used.size, 1, 'reopening an older scan is not a new scan');
  await reopen({ jobId: 'j', countJob: { id: 'j', hash: 'c'.repeat(64) } });
  for (let i = 0; i < 50 && server.used.size < 2; i++) await page.waitForTimeout(100);
  assert.equal(server.used.size, 2, 'a scan that finished after closing is counted');
  assert.equal(await page.evaluate(() => window.__win.countJob), null, 'and only once');

  // The counter keeps up with a plan bought in another tab, and says who has no limit.
  server.plan = 'active';
  await page.evaluate(() => { RESOURCES.openScan({}); });
  await page.waitForFunction(() => document.querySelector('#sf-usage')?.textContent === 'Unlimited scans · Yearly plan');
  await shot('unlimited');
  server.plan = 'trialing';

  // Signing out forgets the saved answer, so the next teacher on this computer starts clean.
  await page.evaluate(() => HW_TEACHER_API.clearSession?.() ?? HW_TEACHER_API.logout());
  assert.equal(await page.evaluate(() => localStorage.getItem('rehearsal-scan-plan')), null);
  assert.deepEqual(await page.evaluate(async () => SCAN_PLAN.counter(await SCAN_PLAN.check())), { left: 'Sign in to scan', plan: '2 scans a month included', label: 'Sign in' });

  // Billing off on the server: no limits and no mention of them.
  server.billing = false;
  assert.deepEqual(await page.evaluate(async () => { localStorage.setItem('rehearsal-hw-teacher-token', 'rt_test'); const s = await window.SCAN_PLAN.check(); return [s.unlimited, window.SCAN_PLAN.counter(s)]; }), [true, null]);
  // ...also when the sign-in has run out, or the server hasn't answered for a week.
  server.expired = true;
  assert.equal((await page.evaluate(async () => { await HW_TEACHER_API.getCapabilities(true); return SCAN_PLAN.check(); })).allowed, true, 'signing in is not asked for');
  server.expired = false; server.down = true;
  assert.equal((await page.evaluate(() => { localStorage.setItem('rehearsal-scan-plan', JSON.stringify({ unlimited: true, counted: false, at: Date.now() - 8 * 864e5 })); return SCAN_PLAN.check(); })).allowed, true);
  server.down = false;

  // ...and no price anywhere: teachers hear it by email before card payment opens.
  const planTexts = () => page.evaluate(async () => {
    await HW_TEACHER_API.getCapabilities(true);
    localStorage.setItem('rehearsal-hw-teacher-token', 'rt_test');
    await HW_TEACHER.openHomeworkTab('account');
  }).then(() => card.innerText());
  await page.reload({ waitUntil: 'networkidle' });
  await dismissModals(page);
  const quiet = await planTexts();
  assert.match(quiet, /opening soon\. We’ll email you the price before anything changes/);
  assert.doesNotMatch(quiet, /\$\d/);
  await shot('no-price');
  await page.addInitScript(() => { if (sessionStorage.getItem('signed-out')) localStorage.removeItem('rehearsal-hw-teacher-token'); });
  await page.evaluate(() => sessionStorage.setItem('signed-out', '1'));
  for (const on of [false, true]) {
    server.billing = on;
    await page.reload({ waitUntil: 'networkidle' });
    await dismissModals(page);
    await page.evaluate(() => HW_TEACHER.openHomeworkTab('account'));
    const trial = page.locator('.hwt-auth-trial').first();
    await trial.waitFor();
    if (on) await page.waitForFunction(() => /\$9\/month or \$79\/year/.test(document.querySelector('.hwt-auth-trial')?.textContent || ''));
    else assert.equal((await trial.innerText()).trim(), 'Try it for 30 days, no card needed.');
    await shot(on ? 'signin-price' : 'signin-no-price');
  }
  await page.evaluate(() => sessionStorage.removeItem('signed-out'));

  // The website's preview with sample classes never shows a price.
  await page.goto(`${baseUrl}/index.html?demo=1`, { waitUntil: 'networkidle' });
  await dismissModals(page);
  await page.evaluate(() => HW_TEACHER.openHomeworkTab('account'));
  await page.locator('.hwt-auth-trial, .card:has-text("Plan & Usage")').first().waitFor();
  assert.doesNotMatch(await page.locator('body').innerText(), /\$(9|79)\b/);
  await shot('demo');

  // Coming back from Stripe in a new tab.
  server.billing = true; server.plan = 'active';
  await page.goto(`${baseUrl}/index.html?billing=success`, { waitUntil: 'networkidle' });
  await page.locator('.card', { hasText: 'Plan & Usage' }).first().waitFor();
  assert.doesNotMatch(page.url(), /billing=/, 'a reload should not say thank you again');

  const real = errors.filter(e => !/Failed to load resource|api\.rehearsalmusic\.com/.test(e));   // the internet was off on purpose
  assert.deepEqual(real, [], `Unexpected browser errors in Flow 24: ${real.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 24');
}
