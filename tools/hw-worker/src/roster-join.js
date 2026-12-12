// Roster-pick join: a student types only the Class Code, then picks their own name from the class list.
// A device the teacher has not seen before waits for approval (join_mode 'approval', the default) or walks
// straight in (join_mode 'open', for younger grades). The device is stored only as a keyed hash of a random ID
// the browser made, never a name or an email.
//
// The same approval rule decides when a Google account may attach to an unclaimed roster student, so a
// stranger who knows the Class Code can't take over someone's row.

import { DAY_MS, cleanText, errResponse, getClientIp, jsonResponse, nowMs, readJsonBody, requireOwnedClass } from './util.js';
import { formatCode, hmacSha256Hex, getPepper, getPreviousPeppers, sha256Hex, verifyGoogleIdToken } from './crypto.js';
import { assertTeacherWritable } from './billing.js';
import { checkRateLimit } from './rate-limit.js';
import { createStudentSession, enrollGoogleStudent, releaseArchivedGoogleSub } from './auth.js';
import { publicGameHours } from './game-hours.js';
import { boardName, boardNames } from './leaderboard.js';

export const ROSTER_SESSION_TTL_MS = 7 * DAY_MS;   // renewed each time the student comes back
const IP_FAIL_LIMIT = 20;                           // wrong codes per connection per 15 minutes
const IP_WINDOW_MS = 15 * 60 * 1000;
const MAX_PENDING_PER_STUDENT = 5;                  // stops one name from filling the teacher's list
const NEW_PENDING_PER_IP = 120;                     // new waiting devices per connection per class per hour
const NEW_PENDING_WINDOW_MS = 60 * 60 * 1000;
const JOIN_MODES = ['approval', 'open'];

function cleanDeviceId(raw) {
  const s = String(raw || '');
  return /^[A-Za-z0-9_-]{16,64}$/.test(s) ? s : '';
}

// The keyed hash a device is stored under. After SESSION_PEPPER is rotated (old ones kept in
// PREVIOUS_SESSION_PEPPERS), a device saved under an old pepper is moved to the new hash the first time it comes
// back, so approved devices stay approved instead of all waiting for the teacher again.
async function deviceHash(env, classId, deviceId, studentId = '') {
  const msg = `hw-roster-dev:${classId}:${deviceId}`;
  const primary = await hmacSha256Hex(getPepper(env), msg);
  const olds = getPreviousPeppers(env);
  if (!studentId || !olds.length) return primary;
  const find = h => env.DB.prepare('SELECT 1 AS ok FROM student_devices WHERE student_id = ? AND device_hash = ?').bind(studentId, h).first();
  if (await find(primary)) return primary;
  for (const pepper of olds) {
    const old = await hmacSha256Hex(pepper, msg);
    if (!(await find(old))) continue;
    await env.DB.prepare('UPDATE student_devices SET device_hash = ? WHERE student_id = ? AND device_hash = ?').bind(primary, studentId, old).run();
    await env.DB.prepare('UPDATE student_sessions SET device_hash = ? WHERE student_id = ? AND device_hash = ?').bind(primary, studentId, old).run();
    break;
  }
  return primary;
}

// "Maya Rivera" or "Rivera, Maya" -> "Maya R."  (classmates see this on the picker, so no full names).
// Same rule as the leaderboards, so a roster typed "Last, First" never shows a last name to strangers.
export const shortName = boardName;

// Students nobody has claimed with Google yet. Used by the Google flow and the roster picker.
export async function listUnclaimedRoster(env, classId, { onlyUnclaimed = true } = {}) {
  const rows = await env.DB.prepare(
    `SELECT id, display_name FROM students
     WHERE class_id = ? AND archived_at IS NULL AND is_test = 0 ${onlyUnclaimed ? 'AND google_sub IS NULL' : ''}
     ORDER BY LOWER(display_name) ASC LIMIT 500`
  ).bind(classId).all();
  const list = rows?.results || [];
  const names = boardNames(list.map(r => r.display_name));   // two "Maya R."s are told apart
  return list.map((r, i) => ({ id: r.id, name: names[i] }));
}

async function ipGate(request, env) {
  const ipKey = `roster_ip:${await sha256Hex(getClientIp(request))}`;
  // Only wrong codes use up the budget, so a whole class on one school network is fine.
  const lim = await checkRateLimit(env, ipKey, IP_FAIL_LIMIT, IP_WINDOW_MS, { increment: false });
  if (!lim.allowed) {
    return { error: errResponse('Too many tries from this connection. Wait 15 minutes or ask your teacher.', 429, 'RATE_LIMITED', request, env, { retryAfterSec: lim.retryAfterSec }) };
  }
  return { ipKey };
}

async function findClass(request, env, ipKey, joinCode) {
  const cls = await env.DB.prepare('SELECT * FROM classes WHERE join_code = ? AND archived_at IS NULL').bind(joinCode).first();
  if (!cls) {
    await checkRateLimit(env, ipKey, IP_FAIL_LIMIT, IP_WINDOW_MS);
    return { error: errResponse('That Class Code didn’t match. Check for typos or ask your teacher.', 401, 'INVALID_CODE', request, env) };
  }
  return { cls };
}

async function loadRosterStudent(env, classId, studentId) {
  return env.DB.prepare(
    'SELECT * FROM students WHERE id = ? AND class_id = ? AND archived_at IS NULL AND is_test = 0'
  ).bind(studentId, classId).first();
}

// Decides whether this device may be this student right now: 'approved', 'pending' or 'denied'.
// Approved devices keep getting in with no prompt; an 'open' class approves every device on first use.
export async function admitRosterDevice(env, cls, studentId, devHash, now, ipKey = '') {
  const row = await env.DB.prepare(
    'SELECT status FROM student_devices WHERE student_id = ? AND device_hash = ?'
  ).bind(studentId, devHash).first();
  const open = cls.join_mode === 'open';

  if (row?.status === 'approved') {
    await env.DB.prepare('UPDATE student_devices SET last_seen_at = ? WHERE student_id = ? AND device_hash = ?').bind(now, studentId, devHash).run();
    return 'approved';
  }
  if (row?.status === 'revoked') return 'denied';
  if (open) {
    await env.DB.prepare(
      `INSERT INTO student_devices (student_id, device_hash, status, first_seen_at, last_seen_at, approved_at)
       VALUES (?, ?, 'approved', ?, ?, ?)
       ON CONFLICT(student_id, device_hash) DO UPDATE SET status = 'approved', last_seen_at = excluded.last_seen_at, approved_at = excluded.approved_at`
    ).bind(studentId, devHash, now, now, now).run();
    return 'approved';
  }
  if (row) {
    await env.DB.prepare('UPDATE student_devices SET last_seen_at = ? WHERE student_id = ? AND device_hash = ?').bind(now, studentId, devHash).run();
    return 'pending';
  }
  // Someone who knows the Class Code could send made-up device IDs. Two guards: a generous cap on new waiting
  // devices per connection per class (a whole class on one school network is well under it), and when a name
  // already has too many waiting, the oldest one is dropped instead of locking the real student out
  // (a real device that was dropped just asks again while it waits).
  const lim = await checkRateLimit(env, `roster_new:${ipKey}:${cls.id}`, NEW_PENDING_PER_IP, NEW_PENDING_WINDOW_MS);
  if (!lim.allowed) return 'busy';
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM student_devices WHERE student_id = ? AND status = 'pending'").bind(studentId).first();
  if (Number(n?.n || 0) >= MAX_PENDING_PER_STUDENT) {
    await env.DB.prepare(
      `DELETE FROM student_devices WHERE student_id = ? AND status = 'pending' AND device_hash = (
         SELECT device_hash FROM student_devices WHERE student_id = ? AND status = 'pending' ORDER BY first_seen_at ASC LIMIT 1)`
    ).bind(studentId, studentId).run();
  }
  // Two quick taps from the same device both reach here: the second must not fail on the primary key.
  await env.DB.prepare(
    `INSERT INTO student_devices (student_id, device_hash, status, first_seen_at, last_seen_at)
     VALUES (?, ?, 'pending', ?, ?)
     ON CONFLICT(student_id, device_hash) DO UPDATE SET last_seen_at = excluded.last_seen_at`
  ).bind(studentId, devHash, now, now).run();
  return 'pending';
}

function admitError(request, env, status) {
  if (status === 'denied') return errResponse('Your teacher didn’t approve this device. Ask your teacher.', 403, 'DEVICE_DENIED', request, env);
  return errResponse('Lots of new devices are trying to join from this connection. Wait a few minutes or ask your teacher.', 429, 'DEVICES_BUSY', request, env);
}

// Roster sessions are stored as 'code' sessions (the table only allows 'google' or 'code') and last a week.
async function rosterSessionResponse(request, env, cls, student, devHash, authMethod, now) {
  const session = await createStudentSession(env, student.id, cls.id, authMethod === 'google' ? 'google' : 'code');
  const expiresAt = now + ROSTER_SESSION_TTL_MS;
  await env.DB.prepare('UPDATE student_sessions SET expires_at = ?, renew_ms = ?, device_hash = ? WHERE id = ?')
    .bind(expiresAt, ROSTER_SESSION_TTL_MS, devHash, session.sessionId).run();
  return jsonResponse({
    ok: true,
    token: session.token,
    expiresAt,
    authMethod,
    student: { id: student.id, displayName: student.display_name, part: student.part || '', hasGoogle: !!student.google_sub },
    class: { id: cls.id, name: cls.name, joinCode: cls.join_code, gameHours: publicGameHours(cls.game_hours) },
  }, 200, request, env);
}

// POST /api/auth/student/roster/list { joinCode }
export async function handleRosterList(request, env) {
  const gate = await ipGate(request, env);
  if (gate.error) return gate.error;
  const body = await readJsonBody(request, 4 * 1024);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const joinCode = formatCode(cleanText(body.data.joinCode || '', 20));
  if (!joinCode) return errResponse('Enter the Class Code from your teacher.', 400, 'INVALID_INPUT', request, env);
  const found = await findClass(request, env, gate.ipKey, joinCode);
  if (found.error) return found.error;
  const students = await listUnclaimedRoster(env, found.cls.id, { onlyUnclaimed: false });
  return jsonResponse({ ok: true, className: found.cls.name, students }, 200, request, env);
}

// POST /api/auth/student/roster/claim { joinCode, studentId, deviceId }
// Safe to call again while waiting: it returns { pending: true } until the teacher approves.
export async function handleRosterClaim(request, env) {
  const gate = await ipGate(request, env);
  if (gate.error) return gate.error;
  const body = await readJsonBody(request, 4 * 1024);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const joinCode = formatCode(cleanText(body.data.joinCode || '', 20));
  const deviceId = cleanDeviceId(body.data.deviceId);
  const studentId = cleanText(body.data.studentId || '', 64);
  if (!joinCode || !deviceId || !studentId) return errResponse('Pick your name from the list.', 400, 'INVALID_INPUT', request, env);

  const found = await findClass(request, env, gate.ipKey, joinCode);
  if (found.error) return found.error;
  const cls = found.cls;
  const student = await loadRosterStudent(env, cls.id, studentId);
  if (!student) return errResponse('That name isn’t on the list any more. Pick again or ask your teacher.', 404, 'STUDENT_NOT_FOUND', request, env);

  const now = nowMs(env);
  const devHash = await deviceHash(env, cls.id, deviceId, student.id);
  const status = await admitRosterDevice(env, cls, student.id, devHash, now, gate.ipKey);
  if (status === 'pending') return jsonResponse({ ok: true, pending: true }, 200, request, env);
  if (status !== 'approved') return admitError(request, env, status);
  return rosterSessionResponse(request, env, cls, student, devHash, 'roster', now);
}

// POST /api/auth/student/google/claim { idToken, joinCode, studentId | 'none', deviceId }
// Attaches the Google account to the roster student the person picked (after the same approval rule), or
// enrolls a new student when they pick "none of these" and the class is unlocked.
export async function handleGoogleClaim(request, env) {
  const gate = await ipGate(request, env);
  if (gate.error) return gate.error;
  const body = await readJsonBody(request, 8 * 1024);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const verified = await verifyGoogleIdToken(body.data.idToken, env);
  if (!verified.ok) return errResponse(verified.error, 401, 'GOOGLE_AUTH_FAILED', request, env);

  const joinCode = formatCode(cleanText(body.data.joinCode || '', 20));
  const deviceId = cleanDeviceId(body.data.deviceId);
  const studentId = cleanText(body.data.studentId || '', 64);
  if (!joinCode || !studentId) return errResponse('Pick your name from the list.', 400, 'INVALID_INPUT', request, env);
  const found = await findClass(request, env, gate.ipKey, joinCode);
  if (found.error) return found.error;
  const cls = found.cls;
  const now = nowMs(env);

  const mine = await env.DB.prepare(
    'SELECT * FROM students WHERE class_id = ? AND google_sub = ? AND archived_at IS NULL'
  ).bind(cls.id, verified.sub).first();
  if (mine) {
    // already attached earlier (for example while waiting for approval): just sign in
    return googleSession(request, env, cls, mine, now);
  }

  if (studentId === 'none') {
    const made = await enrollGoogleStudent(request, env, cls, verified, now);
    if (made.error) return made.error;
    return googleSession(request, env, cls, made.student, now);
  }

  if (!deviceId) return errResponse('Pick your name from the list.', 400, 'INVALID_INPUT', request, env);
  const student = await loadRosterStudent(env, cls.id, studentId);
  if (!student || student.google_sub) {
    return errResponse('That name was already taken or isn’t on the list. Pick again or ask your teacher.', 409, 'STUDENT_TAKEN', request, env);
  }
  const devHash = await deviceHash(env, cls.id, deviceId, student.id);
  const status = await admitRosterDevice(env, cls, student.id, devHash, now, gate.ipKey);
  if (status === 'pending') return jsonResponse({ ok: true, pending: true }, 200, request, env);
  if (status !== 'approved') return admitError(request, env, status);

  await releaseArchivedGoogleSub(env, cls.id, verified.sub);
  const bound = await env.DB.prepare(
    'UPDATE students SET google_sub = ?, email = COALESCE(email, ?), updated_at = ? WHERE id = ? AND google_sub IS NULL'
  ).bind(verified.sub, verified.email || null, now, student.id).run();
  if (!bound?.meta?.changes) {
    return errResponse('That name was already taken. Pick again or ask your teacher.', 409, 'STUDENT_TAKEN', request, env);
  }
  return googleSession(request, env, cls, { ...student, google_sub: verified.sub }, now, devHash);
}

async function googleSession(request, env, cls, student, now, devHash = '') {
  if (devHash) return rosterSessionResponse(request, env, cls, student, devHash, 'google', now);
  const session = await createStudentSession(env, student.id, cls.id, 'google');
  return jsonResponse({
    ok: true,
    token: session.token,
    expiresAt: session.expiresAt,
    authMethod: 'google',
    student: { id: student.id, displayName: student.display_name, part: student.part || '' },
    class: { id: cls.id, name: cls.name, joinCode: cls.join_code, gameHours: publicGameHours(cls.game_hours) },
  }, 200, request, env);
}

// ---------- Teacher side

// GET /api/classes/:id/devices: devices waiting and approved ones, plus the class's join mode.
export async function handleListDevices(request, env, auth, classId) {
  const owned = await requireOwnedClass(request, env, classId, auth.teacher.id);
  if (owned.error) return owned.error;
  const rows = await env.DB.prepare(
    `SELECT d.student_id, d.status, d.first_seen_at, d.last_seen_at, substr(d.device_hash, 1, 16) AS device_key, s.display_name
     FROM student_devices d JOIN students s ON s.id = d.student_id
     WHERE s.class_id = ? AND d.status IN ('pending', 'approved') AND s.archived_at IS NULL
     ORDER BY CASE d.status WHEN 'pending' THEN 0 ELSE 1 END ASC, d.first_seen_at DESC LIMIT 400`
  ).bind(classId).all();
  const toItem = r => ({ studentId: r.student_id, deviceKey: r.device_key, name: r.display_name, firstSeenAt: r.first_seen_at, lastSeenAt: r.last_seen_at });
  const all = rows?.results || [];
  return jsonResponse({
    ok: true,
    joinMode: owned.cls.join_mode === 'open' ? 'open' : 'approval',
    pending: all.filter(r => r.status === 'pending').map(toItem),
    approved: all.filter(r => r.status === 'approved').map(toItem),
  }, 200, request, env);
}

// POST /api/classes/:id/devices { studentId, deviceKey, action: 'approve' | 'deny' | 'revoke' }
export async function handleDecideDevice(request, env, auth, classId) {
  const owned = await requireOwnedClass(request, env, classId, auth.teacher.id);
  if (owned.error) return owned.error;
  const readOnly = assertTeacherWritable(auth.teacher, request, env);
  if (readOnly) return readOnly;
  const body = await readJsonBody(request, 4 * 1024);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const studentId = cleanText(body.data.studentId || '', 64);
  const deviceKey = String(body.data.deviceKey || '');
  const action = String(body.data.action || '');
  if (!studentId || !/^[0-9a-f]{16}$/.test(deviceKey) || !['approve', 'deny', 'revoke'].includes(action)) {
    return errResponse('Pick a device to approve or remove.', 400, 'INVALID_INPUT', request, env);
  }
  const row = await env.DB.prepare(
    `SELECT d.device_hash FROM student_devices d JOIN students s ON s.id = d.student_id
     WHERE d.student_id = ? AND s.class_id = ? AND substr(d.device_hash, 1, 16) = ?`
  ).bind(studentId, classId, deviceKey).first();
  if (!row) return errResponse('That device isn’t in the list any more.', 404, 'NOT_FOUND', request, env);

  const now = nowMs(env);
  if (action === 'approve') {
    await env.DB.prepare("UPDATE student_devices SET status = 'approved', approved_at = ?, last_seen_at = ? WHERE student_id = ? AND device_hash = ?")
      .bind(now, now, studentId, row.device_hash).run();
  } else {
    // Deny and remove both close the door; removing also signs that device out right away.
    await env.DB.prepare("UPDATE student_devices SET status = 'revoked' WHERE student_id = ? AND device_hash = ?").bind(studentId, row.device_hash).run();
    await env.DB.prepare('UPDATE student_sessions SET revoked_at = ? WHERE student_id = ? AND device_hash = ? AND revoked_at IS NULL')
      .bind(now, studentId, row.device_hash).run();
  }
  return jsonResponse({ ok: true }, 200, request, env);
}

// PUT /api/classes/:id/join-mode { joinMode: 'approval' | 'open' }
export async function handleSetJoinMode(request, env, auth, classId) {
  const owned = await requireOwnedClass(request, env, classId, auth.teacher.id);
  if (owned.error) return owned.error;
  const readOnly = assertTeacherWritable(auth.teacher, request, env);
  if (readOnly) return readOnly;
  const body = await readJsonBody(request, 1024);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const joinMode = String(body.data.joinMode || '');
  if (!JOIN_MODES.includes(joinMode)) return errResponse('Choose “Ask me” or “Open”.', 400, 'INVALID_INPUT', request, env);
  await env.DB.prepare('UPDATE classes SET join_mode = ?, updated_at = ? WHERE id = ?').bind(joinMode, nowMs(env), classId).run();
  return jsonResponse({ ok: true, joinMode }, 200, request, env);
}
