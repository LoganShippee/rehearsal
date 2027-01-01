// Plan lifecycle, read-only grace enforcement, Stripe Billing, and PO license grants.
//
// Plan states:
//   trialing  : auto 30 days on first teacher sign-in, no card required, soft cap 300 students
//   active    : active Stripe subscription
//   po_active : school/district Purchase Order license granted via ADMIN_SECRET
//   past_due  : 7-day grace window (amber banner linking to Stripe Customer Portal)
//   canceled  : graceful Read-Only Mode (view grades, play non-expired audio, export CSV/JSON, delete data)
//   expired   : graceful Read-Only Mode (trial or grace ended)

import { DAY_MS, cleanText, errResponse, getBearerToken, jsonResponse, normalizeEmail, nowMs, originAllowed, readJsonBody } from './util.js';
import { timingSafeEqual, verifyStripeSignature } from './crypto.js';
import { checkRateLimit } from './rate-limit.js';
import { closeOpenCheckouts, stripeRequest, syncPlanFromStripe, teacherForStripeObject } from './stripe-sync.js';

export const TRIAL_DAYS = 30;
export const DEFAULT_STUDENT_SOFT_CAP = 300;
const APP_URL = 'https://app.rehearsalmusic.com/';
// Stripe renews a plan at the moment it ends; this keeps a teacher working if its message arrives late, and until the
// daily cleanup looks at the paid plan behind a license that just ended.
const RENEWAL_SLACK_MS = 3 * DAY_MS;
// The app sends the price it showed. Apps from before v1.4.78 showed $5 and $49 and send none. Same as PRICE in web/hw-billing.js.
const SHOWN_PRICE = { monthly: '$9/month', annual: '$79/year' };

export function getServerCapabilities(env) {
  const googleSignInEnabled = Boolean(env?.GOOGLE_CLIENT_ID && String(env.GOOGLE_CLIENT_ID).trim());
  const billingEnabled = Boolean(
    env?.STRIPE_SECRET_KEY &&
    String(env.STRIPE_SECRET_KEY).trim() &&
    (String(env?.STRIPE_PRICE_ID_MONTHLY || '').trim() || String(env?.STRIPE_PRICE_ID_ANNUAL || '').trim())
  );
  // recipients: this server keeps work for chosen parts or students from everyone else, so the app may offer it.
  // inClass: this server keeps in-class grades out of students' homework and saves a list of scores (marks.js).
  return { googleSignInEnabled, billingEnabled, recipients: true, inClass: true };
}

export function computePlanState(teacher, now = Date.now()) {
  if (!teacher) {
    return { status: 'expired', canWrite: false, readOnly: true, inGrace: false, daysLeft: 0 };
  }
  const raw = teacher.plan_status || 'trialing';
  const softCap = Number(teacher.student_soft_cap || DEFAULT_STUDENT_SOFT_CAP);

  if (raw === 'trialing') {
    const endsAt = Number(teacher.trial_ends_at || 0);
    if (endsAt > now) {
      return {
        status: 'trialing',
        canWrite: true,
        readOnly: false,
        inGrace: false,
        trialEndsAt: endsAt,
        daysLeft: Math.max(1, Math.ceil((endsAt - now) / DAY_MS)),
        studentSoftCap: softCap,
      };
    }
    if (endsAt === 0) {
      // Signed in only to back up settings (browser version); the homework trial starts when they open Online Homework.
      return {
        status: 'expired',
        canWrite: false,
        readOnly: true,
        inGrace: false,
        trialNotStarted: true,
        trialEndsAt: 0,
        daysLeft: 0,
        studentSoftCap: softCap,
        reason: 'Start your 30-day trial to use Online Homework.',
      };
    }
    return {
      status: 'expired',
      canWrite: false,
      readOnly: true,
      inGrace: false,
      trialEndsAt: endsAt,
      daysLeft: 0,
      studentSoftCap: softCap,
      reason: 'Your 30-day trial has ended. Your gradebook is in read-only mode — upgrade to create new assignments or accept submissions.',
    };
  }

  if (raw === 'active' || raw === 'po_active') {
    const endsAt = teacher.plan_ends_at ? Number(teacher.plan_ends_at) : null;
    const slack = teacher.stripe_subscription_id ? RENEWAL_SLACK_MS : 0;
    if (!endsAt || endsAt + slack > now) {
      return {
        status: raw,
        canWrite: true,
        readOnly: false,
        inGrace: false,
        planEndsAt: endsAt,
        poReference: teacher.po_reference || null,
        beta: raw === 'po_active' && !!teacher.beta_code,
        betaEndsAt: raw === 'po_active' && teacher.beta_code ? endsAt : null,
        daysLeft: endsAt ? Math.max(1, Math.ceil((endsAt - now) / DAY_MS)) : null,
        studentSoftCap: softCap,
      };
    }
    return {
      status: 'expired',
      canWrite: false,
      readOnly: true,
      inGrace: false,
      planEndsAt: endsAt,
      daysLeft: 0,
      studentSoftCap: softCap,
      reason: 'Your license has expired. Your gradebook is in read-only mode until renewed.',
    };
  }

  if (raw === 'past_due') {
    const graceEnds = Number(teacher.grace_ends_at || 0);
    if (graceEnds > now) {
      const graceDaysLeft = Math.max(1, Math.ceil((graceEnds - now) / DAY_MS));
      return {
        status: 'past_due',
        canWrite: true,
        readOnly: false,
        inGrace: true,
        graceEndsAt: graceEnds,
        graceDaysLeft,
        studentSoftCap: softCap,
        warning: `Payment issue — ${graceDaysLeft} day${graceDaysLeft === 1 ? '' : 's'} left in your grace period. Update billing to avoid read-only mode.`,
      };
    }
    return {
      status: 'expired',
      canWrite: false,
      readOnly: true,
      inGrace: false,
      graceEndsAt: graceEnds,
      daysLeft: 0,
      studentSoftCap: softCap,
      reason: 'Your payment grace period ended. Your gradebook is in read-only mode until billing is updated.',
    };
  }

  return {
    status: raw === 'canceled' ? 'canceled' : 'expired',
    canWrite: false,
    readOnly: true,
    inGrace: false,
    daysLeft: 0,
    studentSoftCap: softCap,
    reason: 'Your plan is inactive. You can still view grades, play saved audio, export CSVs, and delete data.',
  };
}

export function assertTeacherWritable(teacher, request, env) {
  const plan = computePlanState(teacher, nowMs(env));
  if (plan.canWrite) return null;
  return errResponse(
    plan.reason || 'Your Online Homework plan is in read-only mode.',
    402,
    'PLAN_READ_ONLY',
    request,
    env,
    { plan }
  );
}

export async function assertClassTeacherWritable(classId, request, env) {
  const teacher = await env.DB.prepare(
    `SELECT t.* FROM teachers t
     JOIN classes c ON c.teacher_id = t.id
     WHERE c.id = ?`
  ).bind(classId).first();
  if (!teacher) {
    return { error: errResponse('Class not found', 404, 'CLASS_NOT_FOUND', request, env), teacher: null };
  }
  const plan = computePlanState(teacher, nowMs(env));
  if (!plan.canWrite) {
    return {
      error: errResponse(
        'This class is not accepting new submissions right now. Let your teacher know.',
        402,
        'CLASS_READ_ONLY',
        request,
        env
      ),
      teacher,
    };
  }
  return { error: null, teacher, plan };
}

// Only our own pages may be sent to Stripe as the place to come back to.
function returnAddress(env, raw, fallbackQuery = '') {
  const allowed = String(env?.APP_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  try {
    const url = new URL(cleanText(raw, 500));
    if (originAllowed(url.origin, allowed)) return url.href;
  } catch { }
  return `${APP_URL}${fallbackQuery}`;
}

// One Stripe customer per teacher, made before the first payment, so two open checkout pages can't make two.
async function ensureStripeCustomer(env, teacher) {
  if (teacher.stripe_customer_id) return { ok: true, id: teacher.stripe_customer_id };
  const out = await stripeRequest(env, 'POST', '/customers', { email: teacher.email, 'metadata[teacher_id]': teacher.id },
    { 'Idempotency-Key': `customer-${teacher.id}` });
  if (!out.ok) return out;
  await env.DB.prepare('UPDATE teachers SET stripe_customer_id = ?, updated_at = ? WHERE id = ? AND stripe_customer_id IS NULL')
    .bind(out.data.id, nowMs(env), teacher.id).run();
  return { ok: true, id: out.data.id };
}

export async function handleBillingCheckout(request, env, teacher) {
  const body = await readJsonBody(request);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const interval = body.data.interval === 'annual' ? 'annual' : 'monthly';
  const priceId = String((interval === 'annual' ? env?.STRIPE_PRICE_ID_ANNUAL : env?.STRIPE_PRICE_ID_MONTHLY) || '').trim();
  if (!priceId) return errResponse('Billing plan price is not configured yet.', 503, 'BILLING_UNCONFIGURED', request, env);

  if (body.data.price !== SHOWN_PRICE[interval]) {
    return errResponse('Please update or reload Rehearsal to see the current price, then subscribe.', 409, 'UPDATE_NEEDED', request, env);
  }

  // Never sell a second plan to someone who has one, or leave an older payment page open beside the new one.
  if (teacher.stripe_customer_id) {
    const closed = await closeOpenCheckouts(env, teacher.stripe_customer_id);
    if (!closed.ok) return errResponse(closed.error, closed.status, 'STRIPE_ERROR', request, env);
  }
  const synced = await syncPlanFromStripe(env, teacher);
  if (!synced.ok) return errResponse(synced.error, synced.status, 'STRIPE_ERROR', request, env);
  const plan = computePlanState(synced.teacher, nowMs(env));
  if (['active', 'past_due'].includes(synced.teacher.plan_status) && synced.teacher.stripe_subscription_id) {
    return errResponse('You already have a plan. Use Manage billing to change it.', 409, 'ALREADY_SUBSCRIBED', request, env, { plan });
  }
  if (plan.status === 'po_active') {
    return errResponse('Your current access already covers everything. You can subscribe when it ends.', 409, 'ALREADY_COVERED', request, env, { plan });
  }

  const customer = await ensureStripeCustomer(env, synced.teacher);
  if (!customer.ok) return errResponse(customer.error, customer.status, 'STRIPE_ERROR', request, env);
  const out = await stripeRequest(env, 'POST', '/checkout/sessions', {
    mode: 'subscription',
    customer: customer.id,
    'line_items[0][price]': priceId,
    'line_items[0][quantity]': '1',
    success_url: returnAddress(env, body.data.successUrl, '?billing=success'),
    cancel_url: returnAddress(env, body.data.cancelUrl, '?billing=canceled'),
    client_reference_id: teacher.id,
    allow_promotion_codes: 'true',
    'metadata[teacher_id]': teacher.id,
    'subscription_data[metadata][teacher_id]': teacher.id,
  });
  if (!out.ok) return errResponse(out.error, out.status, 'STRIPE_ERROR', request, env);
  // Two clicks at once each make a page; only the newest stays open.
  const closed = await closeOpenCheckouts(env, customer.id, { keepNewest: true });
  if (!closed.ok) return errResponse(closed.error, closed.status, 'STRIPE_ERROR', request, env);
  return jsonResponse({ ok: true, url: out.data.url, sessionId: out.data.id }, 200, request, env);
}

export async function handleBillingPortal(request, env, teacher) {
  if (!teacher.stripe_customer_id) {
    return errResponse('You don’t have a paid plan to manage yet.', 400, 'NO_STRIPE_CUSTOMER', request, env);
  }
  const body = await readJsonBody(request);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const out = await stripeRequest(env, 'POST', '/billing_portal/sessions', {
    customer: teacher.stripe_customer_id,
    return_url: returnAddress(env, body.data.returnUrl),
  });
  if (!out.ok) return errResponse(out.error, out.status, 'STRIPE_ERROR', request, env);
  return jsonResponse({ ok: true, url: out.data.url }, 200, request, env);
}

// The app asks for this when a teacher comes back from paying, in case Stripe's own message is slow.
export async function handleBillingRefresh(request, env, teacher) {
  const rl = await checkRateLimit(env, `billing:${teacher.id}`, 30, 60 * 60 * 1000);
  if (!rl.allowed) return errResponse('Please wait a bit and try again.', 429, 'RATE_LIMITED', request, env);
  const synced = await syncPlanFromStripe(env, teacher);
  if (!synced.ok) return errResponse(synced.error, synced.status, 'STRIPE_ERROR', request, env);
  return jsonResponse({ ok: true, plan: computePlanState(synced.teacher, nowMs(env)) }, 200, request, env);
}

const PLAN_EVENTS = new Set(['checkout.session.completed', 'invoice.paid', 'invoice.payment_failed',
  'customer.subscription.updated', 'customer.subscription.deleted']);

export async function handleStripeWebhook(request, env) {
  const secret = String(env?.STRIPE_WEBHOOK_SECRET || '').trim();
  if (!secret) return errResponse('Stripe webhook secret is not configured', 503, 'WEBHOOK_UNCONFIGURED', request, env);

  const rawBody = await request.text();
  const valid = await verifyStripeSignature(rawBody, request.headers.get('stripe-signature') || '', secret, nowMs(env));
  if (!valid) return errResponse('Invalid webhook signature', 400, 'INVALID_SIGNATURE', request, env);

  let event;
  try { event = JSON.parse(rawBody); } catch { return errResponse('Malformed JSON', 400, 'BAD_JSON', request, env); }
  const type = event?.type || '';
  const obj = event?.data?.object || {};
  const ignored = reason => jsonResponse({ ok: true, ignored: true, reason }, 200, request, env);
  if (!PLAN_EVENTS.has(type) || !obj.customer) return ignored('not_about_a_plan');
  const teacher = await teacherForStripeObject(env, obj);
  if (!teacher) return ignored('teacher_not_found');

  const synced = await syncPlanFromStripe(env, teacher, String(obj.customer));
  // An error makes Stripe send the message again later.
  if (!synced.ok) return errResponse('Could not read the subscription from Stripe.', 503, 'STRIPE_ERROR', request, env);
  return jsonResponse({ ok: true, handled: type }, 200, request, env);
}

// Beta code: a teacher types a code we gave them and gets free access until the code's end date.
// Stored as 'po_active' (the plan_status list can't be changed without rebuilding the table)
// plus teachers.beta_code, which is what marks it as beta.
export async function handleRedeemBeta(request, env, auth) {
  const teacher = auth.teacher;
  const rl = await checkRateLimit(env, `beta:${teacher.id}`, 10, 60 * 60 * 1000);
  if (!rl.allowed) return errResponse('Too many tries. Please wait a bit and try again.', 429, 'RATE_LIMITED', request, env);

  const body = await readJsonBody(request);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const code = String(body.data.code || '').trim().toUpperCase().replace(/\s+/g, '');
  const invalid = () => errResponse('That beta code isn’t valid.', 400, 'BETA_INVALID', request, env);
  if (!code || code.length > 40) return invalid();

  const now = nowMs(env);
  if (teacher.plan_status === 'active') {
    return errResponse('You already have a paid plan, so you don’t need a beta code.', 400, 'ALREADY_PAID', request, env);
  }

  const row = await env.DB.prepare('SELECT * FROM beta_codes WHERE code = ?').bind(code).first();
  if (!row || Number(row.plan_ends_at) <= now) return invalid();
  const already = await env.DB.prepare(
    'SELECT 1 AS x FROM beta_redemptions WHERE code = ? AND teacher_id = ?'
  ).bind(code, teacher.id).first();
  if (already) return errResponse('You’ve already used that code.', 400, 'BETA_USED', request, env);

  // Claim one use atomically so two people can't both take the last one.
  const claim = await env.DB.prepare(
    'UPDATE beta_codes SET uses = uses + 1 WHERE code = ? AND uses < max_uses'
  ).bind(code).run();
  if (!Number(claim?.meta?.changes || 0)) {
    return errResponse('That beta code has already been used up.', 400, 'BETA_FULL', request, env);
  }
  await env.DB.prepare(
    'INSERT INTO beta_redemptions (code, teacher_id, redeemed_at) VALUES (?, ?, ?)'
  ).bind(code, teacher.id, now).run();

  const endsAt = Math.max(Number(row.plan_ends_at), Number(teacher.plan_ends_at || 0));
  const cap = Math.max(Number(row.student_soft_cap || 0), Number(teacher.student_soft_cap || 0));
  await env.DB.prepare(
    `UPDATE teachers
     SET plan_status = 'po_active', plan_ends_at = ?, grace_ends_at = NULL,
         student_soft_cap = ?, po_reference = ?, beta_code = ?, updated_at = ?
     WHERE id = ?`
  ).bind(endsAt, cap, `Beta: ${row.label || code}`, code, now, teacher.id).run();

  const fresh = await env.DB.prepare('SELECT * FROM teachers WHERE id = ?').bind(teacher.id).first();
  return jsonResponse({ ok: true, plan: computePlanState(fresh, now) }, 200, request, env);
}

// School / District Purchase Order license grant (requires ADMIN_SECRET Bearer token)
export async function handleAdminPoGrant(request, env) {
  const adminSecret = String(env?.ADMIN_SECRET || '').trim();
  if (!adminSecret) return errResponse('Admin PO endpoint not configured', 503, 'ADMIN_UNCONFIGURED', request, env);

  const token = getBearerToken(request);
  if (!token || !timingSafeEqual(token, adminSecret)) {
    return errResponse('Unauthorized', 401, 'UNAUTHORIZED', request, env);
  }

  const body = await readJsonBody(request);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const email = normalizeEmail(body.data.email);
  if (!email) return errResponse('Valid teacher email is required', 400, 'INVALID_EMAIL', request, env);

  const now = nowMs(env);
  const days = Number(body.data.durationDays || 365);
  const planEndsAt = body.data.expiresAt
    ? Number(body.data.expiresAt)
    : now + Math.max(1, Math.min(3650, days)) * DAY_MS;
  const softCap = Math.max(50, Math.min(10000, Number(body.data.studentSoftCap || 500)));
  const poRef = cleanText(body.data.poReference || 'PO', 120);

  let teacher = await env.DB.prepare('SELECT * FROM teachers WHERE email = ?').bind(email).first();
  if (!teacher) {
    const id = `tch_${now.toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    const name = cleanText(body.data.name || email.split('@')[0], 120);
    await env.DB.prepare(
      `INSERT INTO teachers (id, email, name, plan_status, trial_ends_at, plan_ends_at, student_soft_cap, po_reference, created_at, updated_at)
       VALUES (?, ?, ?, 'po_active', ?, ?, ?, ?, ?, ?)`
    ).bind(id, email, name, now + TRIAL_DAYS * DAY_MS, planEndsAt, softCap, poRef, now, now).run();
    teacher = await env.DB.prepare('SELECT * FROM teachers WHERE id = ?').bind(id).first();
  } else {
    await env.DB.prepare(
      `UPDATE teachers
       SET plan_status = 'po_active', plan_ends_at = ?, grace_ends_at = NULL,
           student_soft_cap = ?, po_reference = ?, updated_at = ?
       WHERE id = ?`
    ).bind(planEndsAt, softCap, poRef, now, teacher.id).run();
    teacher = await env.DB.prepare('SELECT * FROM teachers WHERE id = ?').bind(teacher.id).first();
  }

  return jsonResponse({
    ok: true,
    teacher: {
      id: teacher.id,
      email: teacher.email,
      name: teacher.name,
      plan: computePlanState(teacher, now),
    },
  }, 200, request, env);
}
