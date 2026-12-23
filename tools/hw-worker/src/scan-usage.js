// Scan & Fix: who may start a new scan. Teachers with a plan (paid, school license or beta code) scan as much as they
// like; everyone else, trial included, has a few scans included. Scans run on the teacher's own computer, so this
// server only answers "may I?" and is told "one was read". Nothing is limited or counted until billing is switched on.

import { errResponse, jsonResponse, nowMs, readJsonBody } from './util.js';
import { sha256Hex } from './crypto.js';
import { computePlanState, getServerCapabilities } from './billing.js';
import { checkRateLimit } from './rate-limit.js';

export const INCLUDED_SCANS = 2;

// The app sends the file's SHA-256. Mixing in the teacher's id means the stored key can't be matched to a known file
// or to another teacher's.
async function fileKey(teacher, hash) {
  return /^[0-9a-f]{64}$/i.test(String(hash || '')) ? sha256Hex(`${teacher.id}:${String(hash).toLowerCase()}`) : null;
}

export async function scanAccess(env, teacher, key = null) {
  const plan = computePlanState(teacher, nowMs(env));
  const covered = plan.canWrite && plan.status !== 'trialing';
  if (covered || !getServerCapabilities(env).billingEnabled) return { allowed: true, unlimited: true, covered };
  const row = await env.DB.prepare(
    'SELECT COUNT(*) AS used, MAX(file_key = ?) AS known FROM scan_usage WHERE teacher_id = ?'
  ).bind(key || '', teacher.id).first();
  const left = Math.max(0, INCLUDED_SCANS - Number(row?.used || 0));
  const known = !!Number(row?.known || 0);
  return { allowed: left > 0 || known, unlimited: false, covered: false, included: INCLUDED_SCANS, left, known };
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
  if (!(await scanAccess(env, auth.teacher)).unlimited) {
    await env.DB.prepare(
      'INSERT INTO scan_usage (teacher_id, file_key, created_at) VALUES (?, ?, ?) ON CONFLICT(teacher_id, file_key) DO NOTHING'
    ).bind(auth.teacher.id, key, nowMs(env)).run();
  }
  return jsonResponse({ ok: true, scan: await scanAccess(env, auth.teacher, key) }, 200, request, env);
}
