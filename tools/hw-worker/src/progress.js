// Student progress sync (Rhythm Rush, free sight reading): GET/PUT /api/student/progress/:kind.
// The server keeps the best of the stored and the incoming progress so a stale device can never overwrite
// newer progress. Zero external dependencies; pure Cloudflare Worker ESM.

import { cleanText, errResponse, jsonResponse, nowMs, readJsonBody, safeJsonParse } from './util.js';

export const PROGRESS_KINDS = new Set(['rhythm_rush', 'sight_reading']);
const MAX_BODY_BYTES = 32 * 1024;
const MAX_KEYS = 200;

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);

// Whole entries (e.g. one category's best run): the higher score wins.
function betterRun(a, b) {
  if (!isObj(a)) return b;
  if (!isObj(b)) return a;
  return num(b.score) > num(a.score) ? b : a;
}

// Merges two keyed maps. `clean` turns each raw value into what is kept (and drops it by returning undefined), so a
// value that appears on only one side is checked too. Keys are compared as own properties, so a made-up key
// such as "constructor" can't be mistaken for one that is already there.
function maxMap(a, b, pick, clean = v => v) {
  const out = Object.create(null);
  for (const src of [a, b]) {
    if (!isObj(src)) continue;
    for (const k of Object.keys(src).slice(0, MAX_KEYS)) {
      const key = cleanText(k, 40);
      if (!key || key === '__proto__') continue;
      const v = clean(src[k]);
      if (v === undefined) continue;
      out[key] = key in out ? pick(out[key], v) : v;
    }
  }
  return { ...out };
}

const hasNum = v => v != null && v !== '' && typeof v !== 'object' && Number.isFinite(Number(v));
const cleanStars = v => (hasNum(v) ? Math.max(0, Math.min(99, Math.round(Number(v)))) : undefined);
const cleanRun = v => (isObj(v) ? v : undefined);
const FUTURE_SLACK_MS = 5 * 60 * 1000;   // a device clock a few minutes fast is fine; a date far ahead would win forever

// stored/incoming are plain objects. Per field: higher level and best scores win, unlock lists are unioned,
// and plain settings come from whichever side was saved last (savedAt, a client timestamp in ms, never later than now).
export function mergeProgress(kind, stored, incoming, now = Date.now()) {
  const a = isObj(stored) ? stored : {};
  const b = isObj(incoming) ? incoming : {};
  const at = x => Math.min(num(x.savedAt), now + FUTURE_SLACK_MS);
  const newer = at(b) >= at(a) ? b : a;
  const older = newer === b ? a : b;
  const out = { ...older, ...newer };
  if (kind === 'rhythm_rush') {
    out.stars = maxMap(a.stars, b.stars, (x, y) => Math.max(x, y), cleanStars);
    out.bestByCat = maxMap(a.bestByCat, b.bestByCat, betterRun, cleanRun);
    out.coopPortals = Math.max(num(a.coopPortals), num(b.coopPortals)) || undefined;
  }
  // Only a real number counts: a missing or null level must not turn into 0 and beat nothing.
  if (hasNum(a.level) || hasNum(b.level)) out.level = Math.max(hasNum(a.level) ? Number(a.level) : 0, hasNum(b.level) ? Number(b.level) : 0);
  for (const k of ['unlocks', 'unlocked']) {
    if (Array.isArray(a[k]) || Array.isArray(b[k])) {
      out[k] = [...new Set([...(a[k] || []), ...(b[k] || [])].map(x => cleanText(x, 40)).filter(Boolean))].slice(0, MAX_KEYS);
    }
  }
  out.savedAt = Math.max(at(a), at(b));
  return out;
}

function kindOf(request, env, kind) {
  if (PROGRESS_KINDS.has(kind)) return null;
  return errResponse('Unknown progress kind.', 400, 'INVALID_KIND', request, env);
}

async function readStored(env, studentId, kind) {
  const row = await env.DB.prepare('SELECT data, updated_at FROM student_progress WHERE student_id = ? AND kind = ?')
    .bind(studentId, kind).first();
  return row ? { data: safeJsonParse(row.data, null), updatedAt: row.updated_at } : null;
}

// GET /api/student/progress/:kind (signed-in student)
export async function handleGetProgress(request, env, auth, kind) {
  const bad = kindOf(request, env, kind);
  if (bad) return bad;
  const row = await readStored(env, auth.student.student_id, kind);
  return jsonResponse({ ok: true, kind, progress: row?.data || null, updatedAt: row?.updatedAt || 0 }, 200, request, env);
}

// PUT /api/student/progress/:kind body { progress } (signed-in student); returns the merged result
export async function handlePutProgress(request, env, auth, kind) {
  const bad = kindOf(request, env, kind);
  if (bad) return bad;
  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const incoming = body.data?.progress;
  if (!isObj(incoming)) return errResponse('Progress must be an object.', 400, 'INVALID_INPUT', request, env);

  const studentId = auth.student.student_id;
  const stored = await readStored(env, studentId, kind);
  const now = nowMs(env);
  const merged = mergeProgress(kind, stored?.data, incoming, now);
  const json = JSON.stringify(merged);
  if (json.length > MAX_BODY_BYTES) return errResponse('Progress is too large.', 413, 'TOO_LARGE', request, env);
  await env.DB.prepare(
    `INSERT INTO student_progress (student_id, kind, data, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(student_id, kind) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
  ).bind(studentId, kind, json, now).run();
  return jsonResponse({ ok: true, kind, progress: merged, updatedAt: now }, 200, request, env);
}
