// Keeps a teacher's plan in step with Stripe. Stripe may send its messages late, twice or out of order, so a message is
// only a nudge: the plan is always set from what Stripe says about the teacher's subscriptions right now.

import { DAY_MS, nowMs } from './util.js';

export const GRACE_DAYS = 7;
// Fixed, so a change to the Stripe account's default can't change the fields read here.
const STRIPE_VERSION = '2025-03-31.basil';
const LIVE = ['active', 'trialing', 'past_due', 'unpaid'];

export async function stripeRequest(env, method, path, params = {}, extraHeaders = {}) {
  const key = String(env?.STRIPE_SECRET_KEY || '').trim();
  if (!key) return { ok: false, status: 503, error: 'Billing is not set up yet.' };
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') form.set(k, String(v));
  const query = method === 'GET' && form.toString() ? `?${form}` : '';
  let res;
  try {
    res = await fetch(`https://api.stripe.com/v1${path}${query}`, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        'Stripe-Version': STRIPE_VERSION,
        ...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        ...extraHeaders,
      },
      body: method === 'POST' ? form.toString() : undefined,
    });
  } catch {
    return { ok: false, status: 502, error: 'Could not reach Stripe. Please try again.' };
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`Stripe ${method} ${path.split('/')[1]} failed: ${res.status} ${data?.error?.code || data?.error?.type || ''}`);
    return { ok: false, status: 502, error: 'Stripe could not do that. Please try again.' };
  }
  return { ok: true, data };
}

// Older versions of Stripe's messages keep the end of the period on the subscription, newer ones on its items.
export function periodEndMs(sub) {
  const ends = [sub?.current_period_end, ...(sub?.items?.data || []).map(i => i?.current_period_end)].map(Number).filter(n => n > 0);
  return ends.length ? Math.max(...ends) * 1000 : null;
}

// How often they pay ('month' or 'year') and when the period they paid for began.
export function billingPeriod(sub) {
  const items = sub?.items?.data || [];
  const start = Math.max(0, ...[sub?.current_period_start, ...items.map(i => i?.current_period_start)].map(Number).filter(n => n > 0));
  return { interval: items[0]?.price?.recurring?.interval || null, start: start ? start * 1000 : null };
}

// The subscriptions to our plan (the same customer may have bought something else).
const oursAmong = (subs, teacher) => subs.filter(s => s.metadata?.teacher_id === teacher.id || s.id === teacher.stripe_subscription_id);

// The teacher's best subscription: a working one before one with a payment problem, then the one that runs longest.
export function currentSubscription(subs, teacher) {
  const rank = s => (['active', 'trialing'].includes(s.status) ? 2 : LIVE.includes(s.status) ? 1 : 0);
  return oursAmong(subs, teacher)
    .filter(s => LIVE.includes(s.status))
    .sort((a, b) => rank(b) - rank(a) || (periodEndMs(b) || 0) - (periodEndMs(a) || 0))[0] || null;
}

// Closes payment pages the customer left open, except the newest when `keepNewest`, so they can't pay on two of them.
// Stripe refuses to close a page that is being paid right now; that comes back as not ok.
export async function closeOpenCheckouts(env, customerId, { keepNewest = false } = {}) {
  const list = await stripeRequest(env, 'GET', '/checkout/sessions', { customer: customerId, status: 'open', limit: 100 });
  if (!list.ok) return list;
  const open = (list.data?.data || []).sort((a, b) => (b.created || 0) - (a.created || 0) || (a.id < b.id ? 1 : -1));
  for (const page of open.slice(keepNewest ? 1 : 0)) {
    const closed = await stripeRequest(env, 'POST', `/checkout/sessions/${encodeURIComponent(page.id)}/expire`);
    if (!closed.ok) return closed;
  }
  return { ok: true };
}

// Ends every subscription to our plan now, also ones waiting for a first payment. For deleting an account.
export async function cancelAllPlans(env, teacher) {
  const closed = await closeOpenCheckouts(env, teacher.stripe_customer_id);
  if (!closed.ok) return closed;
  const list = await stripeRequest(env, 'GET', '/subscriptions', { customer: teacher.stripe_customer_id, status: 'all', limit: 100 });
  if (!list.ok) return list;
  for (const sub of oursAmong(list.data?.data || [], teacher)) {
    if (['canceled', 'incomplete_expired'].includes(sub.status)) continue;
    const ended = await stripeRequest(env, 'DELETE', `/subscriptions/${encodeURIComponent(sub.id)}`);
    if (!ended.ok) return ended;
  }
  return { ok: true };
}

// A school license or beta code that ran out may have been covering for a paid plan: read that plan again.
export async function resumePlansAfterLicense(env, now = nowMs(env)) {
  if (!String(env?.STRIPE_SECRET_KEY || '').trim()) return;
  const res = await env.DB.prepare(
    `SELECT * FROM teachers WHERE plan_status = 'po_active' AND stripe_subscription_id IS NOT NULL
       AND plan_ends_at <= ? AND plan_ends_at > ? LIMIT 50`
  ).bind(now, now - 30 * DAY_MS).all();
  for (const teacher of res?.results || []) await syncPlanFromStripe(env, teacher);
}

// Reads the customer's subscriptions from Stripe and saves the result. Returns {ok, teacher}.
export async function syncPlanFromStripe(env, teacher, customerId = teacher.stripe_customer_id) {
  if (!customerId) return { ok: true, teacher };
  const list = await stripeRequest(env, 'GET', '/subscriptions', { customer: customerId, status: 'all', limit: 100 });
  if (!list.ok) return list;
  const now = nowMs(env);
  const sub = currentSubscription(list.data?.data || [], teacher);
  // A school license or beta code that is still running isn't replaced; the subscription is only noted.
  const licensed = teacher.plan_status === 'po_active' && (!teacher.plan_ends_at || Number(teacher.plan_ends_at) > now);

  if (sub) {
    const ok = ['active', 'trialing'].includes(sub.status);
    // The 7 days start at the first failed payment and aren't restarted by the next one.
    const grace = ok ? null : (teacher.plan_status === 'past_due' && teacher.grace_ends_at) || now + GRACE_DAYS * DAY_MS;
    const period = billingPeriod(sub);
    await env.DB.prepare(
      `UPDATE teachers
       SET stripe_customer_id = ?, stripe_subscription_id = ?, plan_interval = ?, plan_period_start = ?,
           plan_status = CASE WHEN ? THEN plan_status ELSE ? END,
           plan_ends_at = CASE WHEN ? THEN plan_ends_at ELSE ? END,
           grace_ends_at = CASE WHEN ? THEN grace_ends_at ELSE ? END,
           updated_at = ?
       WHERE id = ?`
    ).bind(
      customerId, sub.id, period.interval, period.start, licensed ? 1 : 0, ok ? 'active' : 'past_due', licensed ? 1 : 0, periodEndMs(sub),
      licensed ? 1 : 0, grace, now, teacher.id
    ).run();
  } else if (['active', 'past_due'].includes(teacher.plan_status)) {
    await env.DB.prepare(
      "UPDATE teachers SET plan_status = 'canceled', grace_ends_at = NULL, updated_at = ? WHERE id = ?"
    ).bind(now, teacher.id).run();
  }
  const fresh = await env.DB.prepare('SELECT * FROM teachers WHERE id = ?').bind(teacher.id).first();
  return { ok: true, teacher: fresh || teacher };
}

// Which teacher a Stripe message is about. Never by email: someone could buy something else with that address.
export async function teacherForStripeObject(env, obj) {
  const id = obj?.metadata?.teacher_id || obj?.client_reference_id
    || obj?.parent?.subscription_details?.metadata?.teacher_id || null;
  if (id) {
    const row = await env.DB.prepare('SELECT * FROM teachers WHERE id = ?').bind(String(id)).first();
    if (row) return row;
  }
  if (!obj?.customer) return null;
  return env.DB.prepare('SELECT * FROM teachers WHERE stripe_customer_id = ?').bind(String(obj.customer)).first();
}
