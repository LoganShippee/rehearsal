// The class points bank, the teacher-only shop and the decorated classroom.
// Points are earned by students (see leaderboard.js ensureEarned) and spent only by the teacher.
// Spending never touches the weekly boards. Zero external dependencies; pure Cloudflare Worker ESM.

import {
  cleanText, errResponse, getOwnedClass, jsonResponse, makeId, nowMs, readJsonBody,
} from './util.js';
import { assertTeacherWritable } from './billing.js';
import { CATALOG_BY_ID, itemPrice, publicCatalog } from './classroom-catalog.js';
import {
  DEFAULT_TZ, ensureEarned, handleClassLeaderboard, handleLeaderboardHide, handleLeaderboardSettings,
  handleStudentLeaderboard, isValidTimeZone, loadRoster,
} from './leaderboard.js';

export const MAX_ITEMS_OWNED = 60;      // things placed in the room
export const MAX_ITEMS_STORED = 200;    // everything bought, placed or in storage

async function classroomBody(env, cls, canEdit) {
  const tz = isValidTimeZone(cls.timezone) ? cls.timezone : DEFAULT_TZ;
  await ensureEarned(env, cls.id, tz);
  const sums = await env.DB.prepare(
    `SELECT COALESCE(SUM(points), 0) AS balance,
            COALESCE(SUM(CASE WHEN kind = 'earn' THEN points ELSE 0 END), 0) AS earned
     FROM class_points_ledger WHERE class_id = ?`
  ).bind(cls.id).first();
  const rows = await env.DB.prepare(
    'SELECT id, item_id, x, y, placed FROM classroom_items WHERE class_id = ? ORDER BY created_at ASC, id ASC'
  ).bind(cls.id).all();
  const owned = (rows?.results || []).filter(r => CATALOG_BY_ID.has(r.item_id));
  const students = (await loadRoster(env, cls.id)).length;
  return {
    ok: true,
    canEdit,
    balance: Number(sums?.balance || 0),
    earnedTotal: Number(sums?.earned || 0),
    items: owned.filter(r => r.placed).map(r => ({ id: r.id, itemId: r.item_id, x: Number(r.x), y: Number(r.y) })),
    storage: owned.filter(r => !r.placed).map(r => ({ id: r.id, itemId: r.item_id })),
    catalog: publicCatalog(students),
  };
}

// GET /api/classes/:classId/classroom
export async function handleClassClassroom(request, env, auth, classId) {
  const cls = await getOwnedClass(env, classId, auth.teacher.id);
  if (!cls) return errResponse('Class not found', 404, 'CLASS_NOT_FOUND', request, env);
  // A read-only (expired plan) teacher can look but not buy or place, so the page shouldn't offer to.
  const canEdit = !assertTeacherWritable(auth.teacher, request, env);
  return jsonResponse(await classroomBody(env, cls, canEdit), 200, request, env);
}

// GET /api/student/classroom (students only look)
export async function handleStudentClassroom(request, env, auth) {
  const cls = await env.DB.prepare('SELECT * FROM classes WHERE id = ?').bind(auth.student.class_id).first();
  if (!cls) return errResponse('Class not found', 404, 'CLASS_NOT_FOUND', request, env);
  return jsonResponse(await classroomBody(env, cls, false), 200, request, env);
}

// POST /api/classes/:classId/classroom/buy {itemId}
export async function handleClassroomBuy(request, env, auth, classId) {
  const cls = await getOwnedClass(env, classId, auth.teacher.id);
  if (!cls) return errResponse('Class not found', 404, 'CLASS_NOT_FOUND', request, env);
  const writableErr = assertTeacherWritable(auth.teacher, request, env);
  if (writableErr) return writableErr;
  const body = await readJsonBody(request);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);

  const item = CATALOG_BY_ID.get(cleanText(body.data.itemId, 60));
  if (!item) return errResponse('That item is not in the shop.', 404, 'ITEM_NOT_FOUND', request, env);

  const tz = isValidTimeZone(cls.timezone) ? cls.timezone : DEFAULT_TZ;
  await ensureEarned(env, classId, tz);
  // "Full" means 60 things in the room. Items put back into storage free up a spot, so removing one really does help;
  // storage has its own (bigger) limit so it can't grow without end.
  const count = await env.DB.prepare(
    'SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN placed = 1 THEN 1 ELSE 0 END), 0) AS placed FROM classroom_items WHERE class_id = ?'
  ).bind(classId).first();
  if (Number(count?.placed || 0) >= MAX_ITEMS_OWNED) {
    return errResponse('Your classroom is full. Remove something first.', 400, 'CLASSROOM_FULL', request, env);
  }
  if (Number(count?.n || 0) >= MAX_ITEMS_STORED) {
    return errResponse('Your storage is full. Place an item in the room or ask for help.', 400, 'STORAGE_FULL', request, env);
  }

  const price = itemPrice(item.base, (await loadRoster(env, classId)).length);
  const now = nowMs(env);
  const spendId = makeId('spend');
  const itemRowId = makeId('ci');
  // One all-or-nothing step: the spend row is only added if the bank can cover it, and the item only
  // appears if the spend row did. Two quick clicks cannot overspend.
  const results = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO class_points_ledger (id, class_id, kind, student_id, day, category, points, ref, created_at)
       SELECT ?, ?, 'spend', NULL, NULL, 'shop', ?, ?, ?
       WHERE (SELECT COALESCE(SUM(points), 0) FROM class_points_ledger WHERE class_id = ?) >= ?`
    ).bind(spendId, classId, -price, item.itemId, now, classId, price),
    env.DB.prepare(
      `INSERT INTO classroom_items (id, class_id, item_id, x, y, placed, price_paid, created_at, updated_at)
       SELECT ?, ?, ?, 0.5, 0.5, 0, ?, ?, ?
       WHERE EXISTS (SELECT 1 FROM class_points_ledger WHERE id = ?)`
    ).bind(itemRowId, classId, item.itemId, price, now, now, spendId),
  ]);
  if (!Number(results?.[1]?.meta?.changes || 0)) {
    return errResponse('Not enough class points yet.', 400, 'NOT_ENOUGH_POINTS', request, env, { price });
  }
  return jsonResponse({ ...(await classroomBody(env, cls, true)), boughtId: itemRowId }, 200, request, env);
}

const clamp01 = n => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0.5));

// POST /api/classes/:classId/classroom/place {id, x, y} or {id, remove: true}
// Removing puts the item back in storage. There is no refund.
export async function handleClassroomPlace(request, env, auth, classId) {
  const cls = await getOwnedClass(env, classId, auth.teacher.id);
  if (!cls) return errResponse('Class not found', 404, 'CLASS_NOT_FOUND', request, env);
  const writableErr = assertTeacherWritable(auth.teacher, request, env);
  if (writableErr) return writableErr;
  const body = await readJsonBody(request);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);

  const id = cleanText(body.data.id, 80);
  const row = await env.DB.prepare('SELECT id FROM classroom_items WHERE id = ? AND class_id = ?').bind(id, classId).first();
  if (!row) return errResponse('Item not found.', 404, 'ITEM_NOT_FOUND', request, env);

  const now = nowMs(env);
  if (body.data.remove) {
    await env.DB.prepare('UPDATE classroom_items SET placed = 0, updated_at = ? WHERE id = ?').bind(now, id).run();
  } else {
    const x = clamp01(Number(body.data.x)), y = clamp01(Number(body.data.y));
    // Moving an item already in the room is always fine; bringing one out of storage needs a free spot.
    const placedNow = await env.DB.prepare('SELECT placed FROM classroom_items WHERE id = ?').bind(id).first();
    if (!Number(placedNow?.placed || 0)) {
      const inRoom = await env.DB.prepare('SELECT COUNT(*) AS n FROM classroom_items WHERE class_id = ? AND placed = 1').bind(classId).first();
      if (Number(inRoom?.n || 0) >= MAX_ITEMS_OWNED) return errResponse('Your classroom is full. Remove something first.', 400, 'CLASSROOM_FULL', request, env);
    }
    await env.DB.prepare('UPDATE classroom_items SET placed = 1, x = ?, y = ?, updated_at = ? WHERE id = ?')
      .bind(x, y, now, id).run();
  }
  return jsonResponse(await classroomBody(env, cls, true), 200, request, env);
}

// One entry point for every leaderboard and classroom route, so index.js needs a single hook.
// `withTeacher` / `withStudent` are index.js's auth wrappers. Returns null when the path is not ours.
export function routeBoardAndClassroom(request, env, method, path, { withTeacher, withStudent }, decodeSeg) {
  if (path === '/api/student/leaderboard' && method === 'GET') {
    return withStudent(request, env, auth => handleStudentLeaderboard(request, env, auth));
  }
  if (path === '/api/student/classroom' && method === 'GET') {
    return withStudent(request, env, auth => handleStudentClassroom(request, env, auth));
  }
  const m = path.match(/^\/api\/classes\/([^/]+)\/(leaderboard|leaderboard-settings|leaderboard\/hide|classroom|classroom\/buy|classroom\/place)$/);
  if (!m) return null;
  const classId = decodeSeg(m[1]);
  const table = {
    'GET leaderboard': handleClassLeaderboard,
    'PUT leaderboard-settings': handleLeaderboardSettings,
    'POST leaderboard/hide': handleLeaderboardHide,
    'GET classroom': handleClassClassroom,
    'POST classroom/buy': handleClassroomBuy,
    'POST classroom/place': handleClassroomPlace,
  };
  const fn = table[`${method} ${m[2]}`];
  return fn ? withTeacher(request, env, auth => fn(request, env, auth, classId)) : null;
}
