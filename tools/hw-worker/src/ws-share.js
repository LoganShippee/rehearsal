// Worksheets shared between teachers by a short code (shared_worksheets, migration 0019).
//   POST   /api/teacher/worksheet-shares        body {title, instructions, sheet, settings} -> {code, expiresAt}
//   GET    /api/teacher/worksheet-shares        -> the teacher's own active shares (code, title, copies, expiresAt)
//   GET    /api/teacher/worksheet-shares/:code  -> {title, instructions, sheet, settings} to add to the builder
//   DELETE /api/teacher/worksheet-shares/:code  -> stop sharing (owner only)
// A share is a snapshot: nothing about the teacher, their classes or students goes in it, and later edits to the
// original never change it. Any signed-in teacher with the code can add a copy; it stops working after 90 days.

import { errResponse, jsonResponse, nowMs, readJsonBody, cleanText, safeJsonParse } from './util.js';
import { checkRateLimit } from './rate-limit.js';
import { assertTeacherWritable } from './billing.js';
import { cleanSheet, MAX_SHEET_BYTES } from './worksheets.js';
import { SHOW_ANSWERS, LATE_POLICIES, GRADE_POLICIES } from './worksheets-rules.js';

export const SHARE_DAYS = 90;
export const MAX_ACTIVE_SHARES = 30;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // no 0/O or 1/I, so a code read aloud or copied by hand survives

export function newCode() {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return Array.from(b, x => ALPHABET[x % ALPHABET.length]).join('');
}
// What a teacher typed or pasted -> the stored form (ABCD-EFGH, dashes and spaces ignored), or '' when it can't be a code.
export function normalizeCode(raw) {
  const s = String(raw == null ? '' : raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s.length === 8 && [...s].every(ch => ALPHABET.includes(ch)) ? s : '';
}
export const showCode = c => c.slice(0, 4) + '-' + c.slice(4);

// The settings a teacher can suggest along with a worksheet. Never a due date, class or anything about people.
export function cleanShareSettings(raw) {
  const d = raw && typeof raw === 'object' ? raw : {}, out = {};
  if (typeof d.perStudent === 'boolean') out.perStudent = d.perStudent;
  if (d.maxAttempts === null || d.maxAttempts === '') out.maxAttempts = null;
  else if (Number.isInteger(d.maxAttempts) && d.maxAttempts >= 1 && d.maxAttempts <= 99) out.maxAttempts = d.maxAttempts;
  if (SHOW_ANSWERS.includes(d.showAnswers)) out.showAnswers = d.showAnswers;
  if (LATE_POLICIES.includes(d.latePolicy)) out.latePolicy = d.latePolicy;
  if (GRADE_POLICIES.includes(d.gradePolicy)) out.gradePolicy = d.gradePolicy;
  return out;
}

export async function handleCreateShare(request, env, auth) {
  const blocked = assertTeacherWritable(auth.teacher, request, env);
  if (blocked) return blocked;
  const body = await readJsonBody(request, MAX_SHEET_BYTES + 16 * 1024);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const d = body.data || {}, title = cleanText(d.title, 120);
  if (!title) return errResponse('Give the worksheet a name before sharing it.', 400, 'INVALID_TITLE', request, env);
  const cleaned = cleanSheet(d.sheet);
  if (cleaned.error) return errResponse(cleaned.error, 400, 'INVALID_WORKSHEET', request, env);

  const now = nowMs(env), tid = auth.teacher.id;
  const live = await env.DB.prepare('SELECT COUNT(*) AS n FROM shared_worksheets WHERE teacher_id = ? AND expires_at > ?').bind(tid, now).first();
  if (Number(live?.n || 0) >= MAX_ACTIVE_SHARES) return errResponse(`You are sharing ${MAX_ACTIVE_SHARES} worksheets already. Stop sharing one to add another.`, 409, 'SHARE_LIMIT_REACHED', request, env);

  const payload = JSON.stringify({ title, instructions: cleanText(d.instructions, 1000), sheet: cleaned.sheet, settings: cleanShareSettings(d.settings) });
  const expiresAt = now + SHARE_DAYS * 864e5;
  for (let tries = 0; tries < 5; tries++) {
    const code = newCode();
    const r = await env.DB.prepare('INSERT INTO shared_worksheets (code, teacher_id, title, payload_json, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(code) DO NOTHING')
      .bind(code, tid, title, payload, now, expiresAt).run();
    if (r?.meta?.changes) return jsonResponse({ ok: true, code: showCode(code), expiresAt }, 201, request, env);
  }
  return errResponse('Could not make a share code. Try again.', 500, 'SHARE_FAILED', request, env);
}

export async function handleListShares(request, env, auth) {
  const rows = (await env.DB.prepare('SELECT code, title, copies, created_at, expires_at FROM shared_worksheets WHERE teacher_id = ? AND expires_at > ? ORDER BY created_at DESC')
    .bind(auth.teacher.id, nowMs(env)).all())?.results || [];
  return jsonResponse({ ok: true, shares: rows.map(r => ({ code: showCode(r.code), title: r.title, copies: Number(r.copies), createdAt: Number(r.created_at), expiresAt: Number(r.expires_at) })) }, 200, request, env);
}

export async function handleGetShare(request, env, auth, rawCode) {
  // Codes are long enough to be unguessable, and a teacher can only try so many in a row.
  const lim = await checkRateLimit(env, 'wsshare:get:' + auth.teacher.id, 30, 10 * 60 * 1000);
  if (!lim.allowed) return errResponse('Too many tries. Wait a few minutes and try again.', 429, 'RATE_LIMITED', request, env);
  const code = normalizeCode(rawCode), gone = () => errResponse('That code isn’t right, or the sharing has ended.', 404, 'SHARE_NOT_FOUND', request, env);
  if (!code) return gone();
  const row = await env.DB.prepare('SELECT payload_json, expires_at, teacher_id FROM shared_worksheets WHERE code = ?').bind(code).first();
  if (!row || Number(row.expires_at) <= nowMs(env)) return gone();
  const payload = safeJsonParse(row.payload_json, null);
  const cleaned = payload && cleanSheet(payload.sheet);
  if (!cleaned || cleaned.error) return gone();
  if (row.teacher_id !== auth.teacher.id) await env.DB.prepare('UPDATE shared_worksheets SET copies = copies + 1 WHERE code = ?').bind(code).run();   // the owner opening their own code isn't a copy
  return jsonResponse({ ok: true, share: { title: payload.title, instructions: payload.instructions || '', sheet: cleaned.sheet, settings: cleanShareSettings(payload.settings) } }, 200, request, env);
}

export async function handleStopShare(request, env, auth, rawCode) {
  const code = normalizeCode(rawCode);
  const r = code ? await env.DB.prepare('DELETE FROM shared_worksheets WHERE code = ? AND teacher_id = ?').bind(code, auth.teacher.id).run() : null;
  if (!(r?.meta?.changes || 0)) return errResponse('That share was not found.', 404, 'SHARE_NOT_FOUND', request, env);
  return jsonResponse({ ok: true }, 200, request, env);
}
