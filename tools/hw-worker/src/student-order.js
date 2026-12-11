// A teacher's own order for the students of one class. Every teacher-facing list (roster, grid, exports,
// activity, worksheet results) sorts by the saved place first, then A to Z for anyone without one.
import { jsonResponse, errResponse, readJsonBody, requireOwnedClass } from './util.js';

// PUT /api/classes/:classId/students/order  { ids: [studentId, ...] }
export async function handleReorderStudents(request, env, auth, classId) {
  const owned = await requireOwnedClass(request, env, classId, auth.teacher.id);
  if (owned.error) return owned.error;

  const body = await readJsonBody(request, 64 * 1024);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const ids = Array.isArray(body.data.ids) ? body.data.ids.map(x => String(x)) : null;
  if (!ids || !ids.length || ids.length > 1000 || new Set(ids).size !== ids.length) {
    return errResponse('Send each student once, in the order you want.', 400, 'INVALID_INPUT', request, env);
  }
  const mine = await env.DB.prepare('SELECT id FROM students WHERE class_id = ?').bind(classId).all();
  const own = new Set((mine?.results || []).map(r => r.id));
  if (!ids.every(id => own.has(id))) {
    return errResponse('One of those students isn’t in this class.', 404, 'STUDENT_NOT_FOUND', request, env);
  }
  await env.DB.batch(ids.map((id, i) =>
    env.DB.prepare('UPDATE students SET sort_order = ? WHERE id = ? AND class_id = ?').bind(i, id, classId)));
  return jsonResponse({ ok: true }, 200, request, env);
}
