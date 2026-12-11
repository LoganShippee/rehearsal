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

function maxMap(a, b, pick) {
  const out = {};
  for (const src of [a, b]) {
    if (!isObj(src)) continue;
    for (const k of Object.keys(src).slice(0, MAX_KEYS)) {
      const key = cleanText(k, 40);
      if (!key) continue;
      out[key] = key in out ? pick(out[key], src[k]) : src[k];
    }
  }
  return out;
}

// stored/incoming are plain objects. Per field: higher level and best scores win, unlock lists are unioned,
// and plain settings come from whichever side was saved last (savedAt, a client timestamp in ms).
export function mergeProgress(kind, stored, incoming) {
  const a = isObj(stored) ? stored : {};
  const b = isObj(incoming) ? incoming : {};
  const newer = num(b.savedAt) >= num(a.savedAt) ? b : a;
  const older = newer === b ? a : b;
  const out = { ...older, ...newer };
  if (kind === 'rhythm_rush') {
    out.stars = maxMap(a.stars, b.stars, (x, y) => Math.max(num(x), num(y)));
    out.bestByCat = maxMap(a.bestByCat, b.bestByCat, betterRun);
    out.coopPortals = Math.max(num(a.coopPortals), num(b.coopPortals)) || undefined;
  }
  if (Number.isFinite(Number(a.level)) || Number.isFinite(Number(b.level))) out.level = Math.max(num(a.level), num(b.level));
  for (const k of ['unlocks', 'unlocked']) {
    if (Array.isArray(a[k]) || Array.isArray(b[k])) {
      out[k] = [...new Set([...(a[k] || []), ...(b[k] || [])].map(x => cleanText(x, 40)).filter(Boolean))].slice(0, MAX_KEYS);
    }
  }
  out.savedAt = Math.max(num(a.savedAt), num(b.savedAt));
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
  const merged = mergeProgress(kind, stored?.data, incoming);
  const json = JSON.stringify(merged);
  if (json.length > MAX_BODY_BYTES) return errResponse('Progress is too large.', 413, 'TOO_LARGE', request, env);
  const now = nowMs(env);
  await env.DB.prepare(
    `INSERT INTO student_progress (student_id, kind, data, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(student_id, kind) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
  ).bind(studentId, kind, json, now).run();
  return jsonResponse({ ok: true, kind, progress: merged, updatedAt: now }, 200, request, env);
}
