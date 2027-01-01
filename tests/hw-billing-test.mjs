// Payment and scan counting, end to end: the real server code on a real SQLite copy of schema.sql, with a pretend Stripe.
//   node --disable-warning=ExperimentalWarning tests/hw-billing-test.mjs
import { DatabaseSync } from 'node:sqlite';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const root = new URL('../tools/hw-worker/', import.meta.url);
const worker = (await import(new URL('src/index.js', root))).default;
const { resumePlansAfterLicense } = await import(new URL('src/stripe-sync.js', root));
const { hashSessionToken } = await import(new URL('src/crypto.js', root));

const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON;');
db.exec(readFileSync(new URL('schema.sql', root), 'utf8'));
const DB = {
  prepare(sql) {
    const st = db.prepare(sql);
    const bound = args => ({
      bind: (...a) => bound(a),
      first: async () => st.get(...args) ?? null,
      all: async () => ({ results: st.all(...args) }),
      run: async () => ({ meta: { changes: Number(st.run(...args).changes) } })
    });
    return bound([]);
  }
};

const DAY = 86400000, now = Date.now(), sec = ms => Math.floor(ms / 1000);
const env = {
  DB, SESSION_PEPPER: 'x'.repeat(64), APP_ORIGINS: 'https://app.rehearsalmusic.com,http://localhost:*',
  STRIPE_SECRET_KEY: 'sk_test_pretend', STRIPE_WEBHOOK_SECRET: 'whsec_pretend', STRIPE_PRICE_ID_MONTHLY: 'price_m', STRIPE_PRICE_ID_ANNUAL: 'price_y'
};

// ---------- pretend Stripe
let subs = [], pages = [], calls = [], stripeDown = false;
globalThis.fetch = async (url, { method, body, headers }) => {
  const u = new URL(url);
  assert.equal(u.origin, 'https://api.stripe.com');
  assert.ok(headers['Stripe-Version'] || method === 'DELETE');
  calls.push({ method, path: u.pathname, form: Object.fromEntries(new URLSearchParams(body || '')) });
  if (stripeDown) return Response.json({ error: { type: 'api_error' } }, { status: 500 });
  if (method === 'GET' && u.pathname === '/v1/subscriptions') return Response.json({ data: subs.filter(s => s.customer === u.searchParams.get('customer')) });
  if (u.pathname === '/v1/customers') return Response.json({ id: 'cus_' + new URLSearchParams(body).get('metadata[teacher_id]') });
  if (method === 'DELETE') { subs.find(s => u.pathname.endsWith(`/${s.id}`)).status = 'canceled'; return Response.json({}); }
  if (method === 'GET' && u.pathname === '/v1/checkout/sessions') return Response.json({ data: pages.filter(p => p.status === 'open' && p.customer === u.searchParams.get('customer')) });
  if (u.pathname.endsWith('/expire')) {
    const page = pages.find(p => u.pathname.includes(`/${p.id}/`));
    if (page.status !== 'open') return Response.json({ error: { type: 'invalid_request_error' } }, { status: 400 });
    page.status = 'expired';
    return Response.json(page);
  }
  if (u.pathname === '/v1/checkout/sessions') pages.push({ id: `sess_${pages.length + 1}`, customer: new URLSearchParams(body).get('customer'), status: 'open', created: pages.length });
  return Response.json({ id: 'sess_1', url: 'https://checkout.stripe.com/pay' });
};
const makeSub = (id, teacher, status, end = now + 30 * DAY, extra = {}) =>
  ({ id, customer: `cus_${teacher}`, status, metadata: { teacher_id: teacher }, items: { data: [{ current_period_end: sec(end) }] }, ...extra });

// ---------- helpers
async function addTeacher(id, fields = {}) {
  const row = { id, email: `${id}@school.test`, name: id, plan_status: 'trialing', trial_ends_at: now + 10 * DAY, created_at: now, updated_at: now, ...fields };
  const cols = Object.keys(row);
  db.prepare(`INSERT INTO teachers (${cols}) VALUES (${cols.map(() => '?')})`).run(...Object.values(row));
  db.prepare('INSERT INTO teacher_sessions (id, teacher_id, token_hash, expires_at, created_at, last_seen_at) VALUES (?,?,?,?,?,?)')
    .run('s_' + id, id, await hashSessionToken('rt_' + id, env), now + DAY, now, now);
}
async function api(method, path, teacher, json, e = env) {
  const r = await worker.fetch(new Request('https://api.test' + path, {
    method, headers: { authorization: `Bearer rt_${teacher}`, 'content-type': 'application/json' }, body: json && JSON.stringify(json)
  }), e, {});
  return { status: r.status, ...await r.json() };
}
async function hook(type, object, secret = env.STRIPE_WEBHOOK_SECRET) {
  const body = JSON.stringify({ id: 'evt', type, data: { object } }), t = sec(Date.now());
  const sig = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  return (await worker.fetch(new Request('https://api.test/api/billing/webhook', { method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${sig}` }, body }), env, {})).status;
}
const row = id => db.prepare('SELECT * FROM teachers WHERE id = ?').get(id);
const status = id => row(id).plan_status;
const file = n => String(n).padStart(64, '0');
const used = (t, n, e) => api('POST', '/api/scan/used', t, { file: file(n) }, e);
const access = (t, n, e) => api('GET', '/api/scan/access' + (n ? `?file=${file(n)}` : ''), t, undefined, e);
let tests = 0;
const test = async (name, fn) => { subs = []; pages = []; calls = []; stripeDown = false; try { await fn(); tests++; } catch (err) { console.error(`FAIL: ${name}`); throw err; } };

// ---------- scans
await test('2 scans are included each month; the same file never counts twice', async () => {
  await addTeacher('trial');
  assert.deepEqual((await access('trial')).scan, { allowed: true, unlimited: false, covered: false, counted: true, plan: 'none', included: 2, left: 2, known: false });
  assert.equal((await used('trial', 1)).scan.left, 1);
  assert.equal((await used('trial', 1)).scan.left, 1);
  assert.equal((await used('trial', 2)).scan.left, 0);
  assert.equal((await access('trial', 3)).scan.allowed, false);
  assert.equal((await access('trial', 1)).scan.allowed, true, 'a file already read can be read again');
  db.prepare("UPDATE scan_usage SET created_at = ? WHERE teacher_id = 'trial'").run(now - 32 * DAY);
  assert.deepEqual([(await access('trial', 3)).scan.left, (await access('trial', 1)).scan.known], [2, true], 'a new month starts at 2, and old files still open');
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM scan_usage').all()).includes(file(1)), 'the file’s own fingerprint is not stored');
  assert.equal((await api('POST', '/api/scan/used', 'trial', { file: 'nope' })).status, 400);
});
await test('one teacher’s scans don’t touch another’s, and an ended trial still has its 2', async () => {
  await addTeacher('ended', { trial_ends_at: now - DAY });
  await addTeacher('backuponly', { trial_ends_at: 0 });
  for (const t of ['ended', 'backuponly']) assert.equal((await access(t, 1)).scan.left, 2);
});
await test('yearly, license, beta and payment-grace teachers are unlimited; only paying ones are recorded', async () => {
  const kinds = {
    paid: { plan_status: 'active', plan_ends_at: now + DAY }, po: { plan_status: 'po_active', plan_ends_at: now + DAY },
    beta: { plan_status: 'po_active', plan_ends_at: now + DAY, beta_code: 'B' }, grace: { plan_status: 'past_due', grace_ends_at: now + DAY }
  };
  for (const [id, f] of Object.entries(kinds)) {
    await addTeacher(id, f);
    for (const n of [1, 2, 3]) assert.equal((await used(id, n)).scan.unlimited, true, id);
    assert.equal((await access(id)).scan.plan, { paid: 'yearly', grace: 'yearly', po: 'school', beta: 'beta' }[id]);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM scan_usage WHERE teacher_id = ?').get(id).n, ['po', 'beta'].includes(id) ? 0 : 3, id);
  }
  await addTeacher('lapsed', { plan_status: 'po_active', plan_ends_at: now - DAY });
  assert.equal((await access('lapsed')).scan.left, 2);
});
await test('the monthly plan has 10 scans in each paid month, and going yearly removes the limit', async () => {
  await addTeacher('monthly', { stripe_customer_id: 'cus_monthly' });
  await used('monthly', 90); await used('monthly', 91);   // the 2 included ones, before paying
  db.prepare("UPDATE scan_usage SET created_at = ? WHERE teacher_id = 'monthly'").run(now - 5 * DAY);
  const plan = (interval, start, end) => [makeSub('sub_m', 'monthly', 'active', end, { items: { data: [{ current_period_start: sec(start), current_period_end: sec(end), price: { recurring: { interval } } }] } })];
  subs = plan('month', now - DAY, now + 29 * DAY);
  await hook('checkout.session.completed', { customer: 'cus_monthly' });
  assert.deepEqual((await access('monthly')).scan, { allowed: true, unlimited: false, covered: true, counted: true, plan: 'monthly', included: 10, left: 10, known: false });
  for (let n = 1; n <= 10; n++) await used('monthly', n);
  await used('monthly', 10);
  assert.deepEqual([(await access('monthly', 11)).scan.allowed, (await access('monthly', 3)).scan.allowed, (await access('monthly', 90)).scan.allowed], [false, true, true]);
  db.prepare("UPDATE scan_usage SET created_at = ? WHERE teacher_id = 'monthly'").run(now - 2 * DAY);
  db.prepare("UPDATE teachers SET plan_period_start = ?, plan_ends_at = ? WHERE id = 'monthly'").run(now - 31 * DAY, now - DAY);
  assert.equal((await access('monthly')).scan.left, 10, 'a new month has begun even if the renewal message is late');
  subs = plan('year', now, now + 365 * DAY);
  await hook('customer.subscription.updated', { customer: 'cus_monthly' });
  assert.equal((await access('monthly', 11)).scan.unlimited, true);
  subs = [];
  await hook('customer.subscription.deleted', { customer: 'cus_monthly' });
  assert.deepEqual([(await access('monthly', 11)).scan.plan, (await access('monthly', 11)).scan.included], ['none', 2], 'after the plan, back to the included 2');
});
await test('nothing is limited or counted while billing is off', async () => {
  const off = { ...env, STRIPE_SECRET_KEY: '' };
  await addTeacher('early');
  for (const n of [1, 2, 3]) assert.equal((await used('early', n, off)).scan.allowed, true);
  assert.equal((await access('early')).scan.left, 2, 'everyone starts from zero when it is switched on');
});
await test('scan routes need a signed-in teacher', async () => {
  assert.equal((await access('nobody')).status, 401);
  assert.equal((await used('nobody', 1)).status, 401);
});

// ---------- buying
await test('checkout: one customer, right price, only our return addresses', async () => {
  await addTeacher('buyer');
  const r = await api('POST', '/api/billing/checkout', 'buyer', { interval: 'annual', price: '$79/year', successUrl: 'https://evil.test/x', cancelUrl: 'https://app.rehearsalmusic.com/?billing=canceled' });
  assert.equal(r.url, 'https://checkout.stripe.com/pay');
  const bought = () => calls.filter(c => c.method === 'POST' && c.path === '/v1/checkout/sessions').at(-1).form;
  const f = bought();
  assert.equal(f.customer, 'cus_buyer');
  assert.equal(f['line_items[0][price]'], 'price_y');
  assert.equal(f.success_url, 'https://app.rehearsalmusic.com/?billing=success');
  assert.equal(f.cancel_url, 'https://app.rehearsalmusic.com/?billing=canceled');
  await api('POST', '/api/billing/checkout', 'buyer', { price: '$9/month' });
  assert.equal(calls.filter(c => c.path === '/v1/customers').length, 1, 'a second visit reuses the customer');
  assert.equal(bought()['line_items[0][price]'], 'price_m');
  assert.deepEqual(pages.map(p => p.status), ['expired', 'open'], 'the first payment page can no longer be paid');
  assert.equal(status('buyer'), 'trialing', 'opening checkout changes nothing yet');
});
await test('paying switches the plan on, and a second plan can’t be bought', async () => {
  subs = [makeSub('sub_1', 'buyer', 'active')];
  assert.equal(await hook('checkout.session.completed', { customer: 'cus_buyer', client_reference_id: 'buyer', subscription: 'sub_1' }), 200);
  assert.equal(status('buyer'), 'active');
  assert.equal(row('buyer').plan_ends_at, sec(now + 30 * DAY) * 1000, 'end date is read from the newer message format');
  assert.equal((await access('buyer')).scan.unlimited, true);
  assert.equal((await api('POST', '/api/billing/checkout', 'buyer', { price: '$9/month' })).code, 'ALREADY_SUBSCRIBED');
  assert.equal((await api('POST', '/api/billing/checkout', 'po', { price: '$9/month' })).code, 'ALREADY_COVERED');
});
await test('a paid plan Stripe hasn’t told us about yet is found before selling another, and on return', async () => {
  await addTeacher('quick', { stripe_customer_id: 'cus_quick' });
  subs = [makeSub('sub_q', 'quick', 'active')];
  assert.equal((await api('POST', '/api/billing/checkout', 'quick', { price: '$9/month' })).code, 'ALREADY_SUBSCRIBED');
  db.prepare("UPDATE teachers SET plan_status = 'trialing', stripe_subscription_id = NULL WHERE id = 'quick'").run();
  assert.equal((await api('POST', '/api/billing/refresh', 'quick')).plan.status, 'active');
});

// ---------- late, repeated and unrelated messages
await test('late or repeated messages can’t cut off a payer or bring back a canceled plan', async () => {
  subs = [makeSub('sub_1', 'buyer', 'active')];
  await hook('invoice.payment_failed', { customer: 'cus_buyer' });
  assert.equal(status('buyer'), 'active', 'an old failed payment');
  subs = [makeSub('sub_1', 'buyer', 'canceled'), makeSub('sub_2', 'buyer', 'active')];
  await hook('customer.subscription.deleted', { id: 'sub_1', customer: 'cus_buyer', metadata: { teacher_id: 'buyer' } });
  assert.equal(status('buyer'), 'active', 'an old plan ending after a new one began');
  assert.equal(row('buyer').stripe_subscription_id, 'sub_2');
  subs = [makeSub('sub_2', 'buyer', 'canceled')];
  await hook('customer.subscription.deleted', { id: 'sub_2', customer: 'cus_buyer' });
  assert.equal(status('buyer'), 'canceled');
  await hook('invoice.paid', { customer: 'cus_buyer' });
  await hook('checkout.session.completed', { customer: 'cus_buyer', client_reference_id: 'buyer' });
  assert.equal(status('buyer'), 'canceled', 'old good news');
});
await test('buying something else, or an unfinished payment, doesn’t switch the plan on', async () => {
  await addTeacher('other', { stripe_customer_id: 'cus_other' });
  subs = [makeSub('sub_x', 'other', 'active', undefined, { metadata: {} }), makeSub('sub_i', 'other', 'incomplete')];
  await hook('checkout.session.completed', { customer: 'cus_other', client_reference_id: 'other', mode: 'payment' });
  assert.equal(status('other'), 'trialing');
  assert.equal(await hook('invoice.paid', { customer: 'cus_stranger', customer_email: 'other@school.test' }), 200);
  assert.equal(status('other'), 'trialing');
});
await test('a failed payment gives 7 days, counted once, and paying clears it', async () => {
  await addTeacher('late', { stripe_customer_id: 'cus_late' });
  subs = [makeSub('sub_l', 'late', 'past_due')];
  await hook('invoice.payment_failed', { customer: 'cus_late' });
  const first = row('late').grace_ends_at;
  assert.ok(first > now + 6.9 * DAY && first < now + 7.1 * DAY);
  db.prepare("UPDATE teachers SET grace_ends_at = grace_ends_at - 1000 WHERE id = 'late'").run();
  await hook('invoice.payment_failed', { customer: 'cus_late' });
  assert.equal(row('late').grace_ends_at, first - 1000);
  subs = [makeSub('sub_l', 'late', 'active')];
  await hook('invoice.paid', { customer: 'cus_late' });
  assert.deepEqual([status('late'), row('late').grace_ends_at], ['active', null]);
});
await test('a renewal message that arrives late doesn’t lock a payer out; a license ends on its day', async () => {
  await addTeacher('renew', { plan_status: 'active', stripe_subscription_id: 'sub_r', plan_ends_at: now - DAY });
  assert.equal((await access('renew')).scan.unlimited, true);
  db.prepare("UPDATE teachers SET plan_ends_at = ? WHERE id = 'renew'").run(now - 4 * DAY);
  assert.equal((await access('renew')).scan.unlimited, false);
});
await test('an app that showed an old price can’t open a payment page', async () => {
  await addTeacher('oldapp');
  assert.equal((await api('POST', '/api/billing/checkout', 'oldapp', { interval: 'annual' })).code, 'UPDATE_NEEDED');
  assert.equal((await api('POST', '/api/billing/checkout', 'oldapp', { interval: 'annual', price: '$9/month' })).code, 'UPDATE_NEEDED');
  assert.equal(calls.length, 0);
});
await test('two clicks at once leave one payment page', async () => {
  await addTeacher('clicky', { stripe_customer_id: 'cus_clicky' });
  await Promise.all([api('POST', '/api/billing/checkout', 'clicky', { price: '$9/month' }), api('POST', '/api/billing/checkout', 'clicky', { interval: 'annual', price: '$79/year' })]);
  assert.equal(pages.filter(p => p.status === 'open').length, 1);
});
await test('a paid plan takes over when a license ends, without a gap', async () => {
  const lapsed = { plan_status: 'po_active', plan_ends_at: now - 1000, stripe_customer_id: 'cus_sch', stripe_subscription_id: 'sub_s', beta_code: 'B' };
  await addTeacher('sch', lapsed);
  assert.equal((await access('sch')).scan.unlimited, true, 'still working before the daily cleanup');
  subs = [makeSub('sub_s', 'sch', 'active', now + 200 * DAY)];
  await resumePlansAfterLicense(env, now);
  assert.deepEqual([status('sch'), row('sch').plan_ends_at], ['active', sec(now + 200 * DAY) * 1000]);
});
await test('a school license outlives a personal plan ending', async () => {
  await addTeacher('both', { plan_status: 'po_active', plan_ends_at: now + 200 * DAY, stripe_customer_id: 'cus_both' });
  subs = [makeSub('sub_b', 'both', 'active')];
  await hook('invoice.paid', { customer: 'cus_both' });
  assert.deepEqual([status('both'), row('both').plan_ends_at, row('both').stripe_subscription_id], ['po_active', now + 200 * DAY, 'sub_b']);
  subs = [];
  await hook('customer.subscription.deleted', { customer: 'cus_both' });
  assert.equal(status('both'), 'po_active');
});
await test('if Stripe can’t be reached nothing changes and it is told to try again', async () => {
  stripeDown = true;
  const quiet = console.error; console.error = () => { };   // the server logs these on purpose
  assert.equal(await hook('customer.subscription.deleted', { customer: 'cus_late' }), 503);
  assert.equal(status('late'), 'active');
  assert.equal((await api('POST', '/api/billing/checkout', 'trial', { price: '$9/month' })).status, 502);
  console.error = quiet;
});
await test('forged messages are refused', async () => {
  assert.equal(await hook('invoice.paid', { customer: 'cus_late' }, 'whsec_wrong'), 400);
});
await test('deleting an account stops its plan, license or not, and removes the scan count', async () => {
  subs = [makeSub('sub_b', 'both', 'active')];
  assert.equal((await api('DELETE', '/api/teacher/account', 'both', { confirm: 'DELETE' })).deleted, true);
  assert.ok(calls.some(c => c.method === 'DELETE' && c.path === '/v1/subscriptions/sub_b'));
  await addTeacher('hasty', { stripe_customer_id: 'cus_hasty' });
  subs = [makeSub('sub_h', 'hasty', 'active')];
  stripeDown = true;
  assert.equal((await api('DELETE', '/api/teacher/account', 'hasty', { confirm: 'DELETE' })).status, 409, 'not deleted while Stripe can’t be asked');
  stripeDown = false;
  assert.equal((await api('DELETE', '/api/teacher/account', 'hasty', { confirm: 'DELETE' })).deleted, true);
  assert.ok(calls.some(c => c.method === 'DELETE' && c.path === '/v1/subscriptions/sub_h'), 'paid a moment ago, message not here yet');
  await addTeacher('twice', { stripe_customer_id: 'cus_twice', stripe_subscription_id: 'sub_t1', plan_status: 'active' });
  subs = [makeSub('sub_t1', 'twice', 'active'), makeSub('sub_t2', 'twice', 'active'), makeSub('sub_else', 'twice', 'active', undefined, { metadata: {} })];
  pages = [{ id: 'sess_o', customer: 'cus_twice', status: 'open', created: 1 }];
  assert.equal((await api('DELETE', '/api/teacher/account', 'twice', { confirm: 'DELETE' })).deleted, true);
  assert.deepEqual([...subs.map(x => x.status), pages[0].status], ['canceled', 'canceled', 'active', 'expired'], 'every plan stops, and nothing is left to pay');
  await api('DELETE', '/api/teacher/account', 'trial', { confirm: 'DELETE' });
  assert.equal(db.prepare("SELECT COUNT(*) n FROM scan_usage WHERE teacher_id = 'trial'").get().n, 0);
});

console.log(`hw-billing-test: all ${tests} checks passed`);
