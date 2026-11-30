// Guest practice: a student types only the Class Code to use games, sight reading and practice tracks.
// Guests can't see or turn in homework, and nothing about them is stored except a keyed hash of a random
// device ID (so the teacher can see how many devices use the code, and cap it).
//
// Guest tokens are signed, not stored. Each one carries a fingerprint of the class's current join code,
// so "Make new code" (rotating join_code) ends every guest token for that class at once.

import { DAY_MS, cleanText, errResponse, getBearerToken, getClientIp, jsonResponse, nowMs, readJsonBody } from './util.js';
import { bytesToBase64Url, formatCode, getPepper, hmacSha256Hex, sha256Hex, timingSafeEqual } from './crypto.js';
import { checkRateLimit } from './rate-limit.js';
import { publicGameHours } from './game-hours.js';

export const GUEST_TOKEN_TTL_MS = 7 * DAY_MS;    // renewed each visit, so a student who practices weekly stays in
export const GUEST_WINDOW_MS = 7 * DAY_MS;       // the seat cap counts devices seen in the last 7 days
export const MAX_GUEST_SEAT_CAP = 500;
export const DEFAULT_GUEST_SEAT_CAP = 40;        // matches the column default in migration 0008
const GUEST_IP_FAIL_LIMIT = 20;                  // wrong codes per connection per 15 minutes
const GUEST_IP_WINDOW_MS = 15 * 60 * 1000;
const TOUCH_EVERY_MS = 60 * 60 * 1000;           // only write last_seen once an hour per device
const TOKEN_PREFIX = 'rg_';
const enc = new TextEncoder();
const dec = new TextDecoder();

function base64UrlToJson(b64u) {
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return JSON.parse(dec.decode(bytes));
}

export function isGuestToken(token) {
  return String(token || '').startsWith(TOKEN_PREFIX);
}

async function joinCodeFingerprint(env, joinCode) {
  return (await hmacSha256Hex(getPepper(env), `hw-guest-jc:${joinCode}`)).slice(0, 24);
}

async function deviceHash(env, classId, deviceId) {
  return hmacSha256Hex(getPepper(env), `hw-guest-dev:${classId}:${deviceId}`);
}

export async function signGuestToken(env, { classId, joinCode, devHash, expiresAt }) {
  const payload = { cid: classId, jc: await joinCodeFingerprint(env, joinCode), dev: devHash, exp: expiresAt };
  const body = bytesToBase64Url(enc.encode(JSON.stringify(payload)));
  const sig = await hmacSha256Hex(getPepper(env), `hw-guest:${body}`);
  return `${TOKEN_PREFIX}${body}.${sig}`;
}

// Returns the payload, or null for anything forged, malformed or expired.
export async function verifyGuestToken(env, token, now = nowMs(env)) {
  const raw = String(token || '');
  if (!raw.startsWith(TOKEN_PREFIX)) return null;
  const parts = raw.slice(TOKEN_PREFIX.length).split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const expected = await hmacSha256Hex(getPepper(env), `hw-guest:${parts[0]}`);
  if (!timingSafeEqual(parts[1], expected)) return null;
  let data;
  try { data = base64UrlToJson(parts[0]); } catch { return null; }
  if (!data || typeof data.cid !== 'string' || typeof data.jc !== 'string' || typeof data.dev !== 'string') return null;
  if (!Number.isFinite(data.exp) || data.exp <= now) return null;
  return data;
}

function guestOff(request, env) {
  return errResponse('Practice with just the Class Code is turned off for this class. Ask your teacher.', 403, 'GUEST_OFF', request, env);
}

function classFull(request, env) {
  return errResponse('This class is full for practice right now. Ask your teacher.', 429, 'GUEST_CLASS_FULL', request, env);
}

// Lets a device in if it's already counted this week, or if there's still a free seat.
async function admitDevice(request, env, cls, devHash, now) {
  const cap = Number(cls.guest_seat_cap || 0);
  if (cap <= 0) return { error: guestOff(request, env) };
  const since = now - GUEST_WINDOW_MS;
  const row = await env.DB.prepare(
    'SELECT last_seen_at FROM guest_devices WHERE class_id = ? AND device_hash = ?'
  ).bind(cls.id, devHash).first();

  if (row && row.last_seen_at > since) {
    if (now - row.last_seen_at > TOUCH_EVERY_MS) {
      await env.DB.prepare('UPDATE guest_devices SET last_seen_at = ? WHERE class_id = ? AND device_hash = ?')
        .bind(now, cls.id, devHash).run();
    }
    return { ok: true };
  }

  const countRow = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM guest_devices WHERE class_id = ? AND last_seen_at > ?'
  ).bind(cls.id, since).first();
  if (Number(countRow?.n || 0) >= cap) return { error: classFull(request, env) };

  await env.DB.prepare(
    `INSERT INTO guest_devices (class_id, device_hash, first_seen_at, last_seen_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(class_id, device_hash) DO UPDATE SET last_seen_at = excluded.last_seen_at`
  ).bind(cls.id, devHash, now, now).run();
  return { ok: true };
}

async function guestSessionResponse(request, env, cls, devHash, now) {
  const expiresAt = now + GUEST_TOKEN_TTL_MS;
  const token = await signGuestToken(env, { classId: cls.id, joinCode: cls.join_code, devHash, expiresAt });
  const teacher = await env.DB.prepare('SELECT name FROM teachers WHERE id = ?').bind(cls.teacher_id).first();
  return jsonResponse({
    ok: true,
    guest: true,
    token,
    expiresAt,
    // joinCode lets "Sign in for homework" fill in the Class Code (the guest already typed it)
    class: { id: cls.id, name: cls.name, joinCode: cls.join_code, teacherName: teacher?.name || '', gameHours: publicGameHours(cls.game_hours) },
  }, 200, request, env);
}

function cleanDeviceId(raw) {
  const s = String(raw || '');
  return /^[A-Za-z0-9_-]{16,64}$/.test(s) ? s : '';
}

// POST /api/auth/guest/join { joinCode, deviceId }
export async function handleGuestJoin(request, env) {
  const ipKey = `guest_ip:${await sha256Hex(getClientIp(request))}`;
  // Only wrong codes use up the connection's budget, so a whole class joining from one school network is fine.
  const ipLimit = await checkRateLimit(env, ipKey, GUEST_IP_FAIL_LIMIT, GUEST_IP_WINDOW_MS, { increment: false });
  if (!ipLimit.allowed) {
    return errResponse('Too many tries from this connection. Wait 15 minutes or ask your teacher.', 429, 'RATE_LIMITED', request, env, { retryAfterSec: ipLimit.retryAfterSec });
  }

  const body = await readJsonBody(request, 4 * 1024);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const joinCode = formatCode(cleanText(body.data.joinCode || '', 20));
  const deviceId = cleanDeviceId(body.data.deviceId);
  if (!joinCode || !deviceId) {
    return errResponse('Enter the Class Code from your teacher.', 400, 'INVALID_INPUT', request, env);
  }

  const cls = await env.DB.prepare('SELECT * FROM classes WHERE join_code = ? AND archived_at IS NULL').bind(joinCode).first();
  if (!cls) {
    await checkRateLimit(env, ipKey, GUEST_IP_FAIL_LIMIT, GUEST_IP_WINDOW_MS);
    return errResponse('That Class Code didn’t match. Check for typos or ask your teacher.', 401, 'INVALID_CODE', request, env);
  }

  const now = nowMs(env);
  const devHash = await deviceHash(env, cls.id, deviceId);
  const admitted = await admitDevice(request, env, cls, devHash, now);
  if (admitted.error) return admitted.error;
  return guestSessionResponse(request, env, cls, devHash, now);
}

// Checks a guest token against the class as it is now: archived, guest access off, or a new join code all end it.
export async function requireGuest(request, env) {
  const invalid = () => ({ error: errResponse('Enter your Class Code again.', 401, 'SESSION_INVALID', request, env) });
  const token = getBearerToken(request);
  const data = await verifyGuestToken(env, token);
  if (!data) return invalid();
  const cls = await env.DB.prepare('SELECT * FROM classes WHERE id = ? AND archived_at IS NULL').bind(data.cid).first();
  if (!cls) return invalid();
  if (!timingSafeEqual(data.jc, await joinCodeFingerprint(env, cls.join_code))) return invalid();
  if (Number(cls.guest_seat_cap || 0) <= 0) return { error: guestOff(request, env) };
  return { guest: { class_id: cls.id, device_hash: data.dev }, cls };
}

// GET /api/auth/guest/me: confirms the token still works and hands back a fresh one (7 more days).
export async function handleGuestMe(request, env) {
  const auth = await requireGuest(request, env);
  if (auth.error) return auth.error;
  const now = nowMs(env);
  const admitted = await admitDevice(request, env, auth.cls, auth.guest.device_hash, now);
  if (admitted.error) return admitted.error;
  return guestSessionResponse(request, env, auth.cls, auth.guest.device_hash, now);
}

// Teacher view: how many guest devices used this class's code this week.
export async function countGuestDevices(env, classId, now = nowMs(env)) {
  const row = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM guest_devices WHERE class_id = ? AND last_seen_at > ?'
  ).bind(classId, now - GUEST_WINDOW_MS).first();
  return Number(row?.n || 0);
}
