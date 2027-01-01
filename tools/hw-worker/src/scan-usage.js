// Scan & Fix: who may start a new scan. The yearly plan, school licenses and beta codes have no limit; the monthly plan
// has 10 in each month paid for; everyone else signed in, trial included, has 2 each calendar month. Scans run on the teacher's own computer, so this
// server only answers "may I?" and is told "one was read". Nothing is limited or counted until billing is switched on.

import { errResponse, jsonResponse, nowMs, readJsonBody } from './util.js';
import { sha256Hex } from './crypto.js';
import { computePlanState, getServerCapabilities } from './billing.js';
import { checkRateLimit } from './rate-limit.js';

export const INCLUDED_SCANS = 2;
export const MONTHLY_SCANS = 10;

// The app sends the file's SHA-256. Mixing in the teacher's id means the stored key can't be matched to a known file
// or to another teacher's.
async function fileKey(teacher, hash) {
  return /^[0-9a-f]{64}$/i.test(String(hash || '')) ? sha256Hex(`${teacher.id}:${String(hash).toLowerCase()}`) : null;
}

export async function scanAccess(env, teacher, key = null) {
  const plan = computePlanState(teacher, nowMs(env));
  const covered = plan.canWrite && plan.status !== 'trialing';
  if (!getServerCapabilities(env).billingEnabled) return { allowed: true, unlimited: true, covered, counted: false };
  const paying = covered && plan.status !== 'po_active';
  const monthly = paying && teacher.plan_interval === 'month';
  const name = monthly ? 'monthly' : paying ? 'yearly' : !covered ? 'none' : teacher.beta_code ? 'beta' : 'school';
  // Yearly scans are counted too, only for the refund rule (site/terms.html).
  if (covered && !monthly) return { allowed: true, unlimited: true, covered, counted: paying, plan: name };

  // The month they paid for. If Stripe's renewal message is late, the new month has begun anyway.
  const now = new Date(nowMs(env)), ends = Number(teacher.plan_ends_at || 0);
  const since = !monthly ? Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) : ends && ends < nowMs(env) ? ends : Number(teacher.plan_period_start || 0);
  const row = await env.DB.prepare(
    'SELECT SUM(created_at >= ?) AS used, MAX(file_key = ?) AS known FROM scan_usage WHERE teacher_id = ?'
  ).bind(since, key || '', teacher.id).first();
  const included = monthly ? MONTHLY_SCANS : INCLUDED_SCANS;
  const left = Math.max(0, included - Number(row?.used || 0));
  const known = !!Number(row?.known || 0);
  return { allowed: left > 0 || known, unlimited: false, covered, counted: true, plan: name, included, left, known };
}

// GET /api/scan/access?file=<sha-256>
export async function handleScanAccess(request, env, auth) {
  const key = await fileKey(auth.teacher, new URL(request.url).searchParams.get('file'));
  return jsonResponse({ ok: true, scan: await scanAccess(env, auth.teacher, key) }, 200, request, env);
}

// POST /api/scan/used {file}: a file was read. Safe to send twice.
export async function handleScanUsed(request, env, auth) {
  const rl = await checkRateLimit(env, `scan:${auth.teacher.id}`, 60, 60 * 60 * 1000);
  if (!rl.allowed) return errResponse('Too many scans at once. Please wait a bit.', 429, 'RATE_LIMITED', request, env);
  const body = await readJsonBody(request);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const key = await fileKey(auth.teacher, body.data.file);
  if (!key) return errResponse('Missing file fingerprint.', 400, 'BAD_FILE', request, env);
  if ((await scanAccess(env, auth.teacher)).counted) {
    await env.DB.prepare(
      'INSERT INTO scan_usage (teacher_id, file_key, created_at) VALUES (?, ?, ?) ON CONFLICT(teacher_id, file_key) DO NOTHING'
    ).bind(auth.teacher.id, key, nowMs(env)).run();
  }
  return jsonResponse({ ok: true, scan: await scanAccess(env, auth.teacher, key) }, 200, request, env);
}
