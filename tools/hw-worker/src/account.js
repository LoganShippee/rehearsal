// Whole-account deletion for Online Homework teachers.
//   DELETE /api/teacher/account   body {confirm: 'DELETE'}  -> {ok, deleted, deletedR2Objects}
// Also used by the daily cron: teachers whose trial or plan ended more than a year ago are deleted
// (privacy policy: "deleted automatically 365 days after it ended").
//
// Deleting the teacher row cascades in D1 to classes, students, assignments, submissions, sessions,
// practice tracks, worksheets, guest devices, the settings backup and the worksheet library
// (every child table has ON DELETE CASCADE). R2 files are not in D1, so they are deleted first:
// uploaded scores (scores/<teacher>/), practice tracks (practice/<class>/) and student audio
// (audio/<class>/), found both from the D1 rows and by listing those folders, so a file whose row
// is already gone still goes.

import { DAY_MS, errResponse, jsonResponse, nowMs, readJsonBody } from './util.js';
import { computePlanState } from './billing.js';
import { syncPlanFromStripe } from './stripe-sync.js';

export const ACCOUNT_RETENTION_DAYS = 365;
export const DELETE_CONFIRM_WORD = 'DELETE';
const R2_BATCH = 1000;            // R2 deletes up to 1000 keys in one call
const R2_LIST_PAGES = 20;         // per folder; 20k files is far past any real class
const CRON_TEACHERS_PER_RUN = 5;  // keeps one daily run well inside the Worker's limits

// Every R2 key that belongs to a teacher: from D1 rows plus a listing of their folders.
export async function collectTeacherR2Keys(env, teacherId) {
  const classRows = (await env.DB.prepare('SELECT id FROM classes WHERE teacher_id = ?').bind(teacherId).all())?.results || [];
  const classIds = classRows.map(r => r.id);
  const keys = new Set();
  const add = rows => (rows?.results || []).forEach(r => { const k = r.k; if (typeof k === 'string' && k) keys.add(k); });
  add(await env.DB.prepare('SELECT score_r2_key AS k FROM assignments WHERE teacher_id = ? AND score_r2_key IS NOT NULL').bind(teacherId).all());
  add(await env.DB.prepare(
    'SELECT p.score_r2_key AS k FROM practice_tracks p JOIN classes c ON c.id = p.class_id WHERE c.teacher_id = ?'
  ).bind(teacherId).all());
  add(await env.DB.prepare(
    'SELECT s.audio_r2_key AS k FROM submissions s JOIN classes c ON c.id = s.class_id WHERE c.teacher_id = ? AND s.audio_r2_key IS NOT NULL'
  ).bind(teacherId).all());

  const prefixes = [`scores/${teacherId}/`, ...classIds.flatMap(id => [`practice/${id}/`, `audio/${id}/`])];
  for (const prefix of prefixes) {
    for (const k of await listR2Prefix(env, prefix)) keys.add(k);
  }
  return [...keys];
}

async function listR2Prefix(env, prefix) {
  if (!env?.BUCKET || typeof env.BUCKET.list !== 'function') return [];
  const out = [];
  let cursor;
  for (let page = 0; page < R2_LIST_PAGES; page++) {
    let res;
    try {
      res = await env.BUCKET.list({ prefix, cursor, limit: 1000 });
    } catch {
      break;   // listing is the safety net; the D1 keys are still deleted
    }
    for (const o of res?.objects || []) if (o?.key) out.push(o.key);
    if (!res?.truncated || !res.cursor) break;
    cursor = res.cursor;
  }
  return out;
}

// Deletes keys in batches of up to 1000. Returns how many keys were sent for deletion without error.
export async function deleteR2KeysBatched(env, keys) {
  if (!keys.length || !env?.BUCKET || typeof env.BUCKET.delete !== 'function') return 0;
  let deleted = 0;
  for (let i = 0; i < keys.length; i += R2_BATCH) {
    const chunk = keys.slice(i, i + R2_BATCH);
    try {
      await env.BUCKET.delete(chunk);
      deleted += chunk.length;
    } catch {
      // A failed batch is retried key by key so one bad key can't keep the rest.
      for (const k of chunk) {
        try { await env.BUCKET.delete(k); deleted++; } catch { }
      }
    }
  }
  return deleted;
}

// A paid Stripe subscription must stop before the account goes, or billing would keep running.
async function cancelStripeSubscription(env, teacher) {
  const key = String(env?.STRIPE_SECRET_KEY || '').trim();
  if (key && teacher.stripe_customer_id) {
    // They may have paid a moment ago, before Stripe's message reached us.
    const synced = await syncPlanFromStripe(env, teacher);
    if (!synced.ok) return { ok: false };
    teacher = synced.teacher;
  }
  const subId = String(teacher?.stripe_subscription_id || '').trim();
  if (!subId || teacher.plan_status === 'canceled') return { ok: true };
  if (!key) return { ok: false };
  try {
    const res = await fetch(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(subId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${key}` },
    });
    // 404: already gone at Stripe, which is what we want.
    return { ok: res.ok || res.status === 404 };
  } catch {
    return { ok: false };
  }
}

// Removes everything for one teacher. R2 first (D1 rows are how we find the files), then D1.
export async function deleteTeacherEverywhere(env, teacher) {
  const keys = await collectTeacherR2Keys(env, teacher.id);
  const deletedR2Objects = await deleteR2KeysBatched(env, keys);
  // Not linked by a foreign key, so removed by hand: pending sign-in codes and beta code links.
  await env.DB.prepare('DELETE FROM auth_codes WHERE email = ?').bind(teacher.email).run();
  await env.DB.prepare('DELETE FROM beta_redemptions WHERE teacher_id = ?').bind(teacher.id).run();
  await env.DB.prepare('DELETE FROM teachers WHERE id = ?').bind(teacher.id).run();
  return { deletedR2Objects };
}

export async function handleDeleteTeacherAccount(request, env, auth) {
  const parsed = await readJsonBody(request, 4 * 1024);
  if (!parsed.ok) return errResponse(parsed.error || 'Invalid request.', 400, 'INVALID_JSON', request, env);
  if (String(parsed.data?.confirm || '').trim() !== DELETE_CONFIRM_WORD) {
    return errResponse(`Type ${DELETE_CONFIRM_WORD} to confirm.`, 400, 'CONFIRM_REQUIRED', request, env);
  }
  const teacher = await env.DB.prepare('SELECT * FROM teachers WHERE id = ?').bind(auth.teacher.id).first();
  if (!teacher) return errResponse('Account not found.', 404, 'NOT_FOUND', request, env);

  const stripe = await cancelStripeSubscription(env, teacher);
  if (!stripe.ok) {
    return errResponse(
      'We couldn’t cancel your subscription. Cancel it in Manage billing first, then delete your account.',
      409, 'SUBSCRIPTION_ACTIVE', request, env
    );
  }
  const { deletedR2Objects } = await deleteTeacherEverywhere(env, teacher);
  return jsonResponse({ ok: true, deleted: true, deletedR2Objects }, 200, request, env);
}

// The latest moment the teacher's trial, plan or grace period ran until (0 if they never had one).
export function planEndedAt(t) {
  return Math.max(Number(t?.trial_ends_at || 0), Number(t?.plan_ends_at || 0), Number(t?.grace_ends_at || 0));
}

// Daily cron step: delete teachers whose trial or plan ended more than a year ago and who haven't
// renewed. Double-checked in code with the same plan rules the app uses, so a paying or active
// teacher can never be picked, and an account touched within the year is left alone. "Touched"
// includes signing in and the settings backup, which don't change teachers.updated_at.
// More rows are looked at than are deleted, so accounts the code skips can't block the rest.
const PURGE_CANDIDATES_PER_RUN = 50;
export async function purgeLapsedTeachers(env, now = nowMs(env)) {
  const cutoff = now - ACCOUNT_RETENTION_DAYS * DAY_MS;
  const res = await env.DB.prepare(
    `SELECT * FROM teachers
     WHERE plan_status IN ('trialing', 'po_active', 'past_due', 'canceled', 'expired')
       AND NOT (plan_status = 'po_active' AND plan_ends_at IS NULL)
       AND MAX(trial_ends_at, COALESCE(plan_ends_at, 0), COALESCE(grace_ends_at, 0)) BETWEEN 1 AND ?
       AND updated_at <= ?
       AND NOT EXISTS (SELECT 1 FROM teacher_sessions s WHERE s.teacher_id = teachers.id AND s.last_seen_at > ?)
       AND NOT EXISTS (SELECT 1 FROM teacher_data d WHERE d.teacher_id = teachers.id AND d.updated_at > ?)
     ORDER BY updated_at
     LIMIT ?`
  ).bind(cutoff, cutoff, cutoff, cutoff, PURGE_CANDIDATES_PER_RUN).all();
  let teachersDeleted = 0;
  let r2ObjectsDeleted = 0;
  for (const t of res?.results || []) {
    if (teachersDeleted >= CRON_TEACHERS_PER_RUN) break;
    const ended = planEndedAt(t);
    if (!ended || ended > cutoff || Number(t.updated_at || 0) > cutoff) continue;
    if (!computePlanState(t, now).readOnly) continue;
    if (t.stripe_subscription_id && ['active', 'past_due'].includes(t.plan_status)) continue;
    const { deletedR2Objects } = await deleteTeacherEverywhere(env, t);
    teachersDeleted++;
    r2ObjectsDeleted += deletedR2Objects;
  }
  return { teachersDeleted, r2ObjectsDeleted };
}
