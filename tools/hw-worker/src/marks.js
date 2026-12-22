// Gradebook marks: Excused, Absent and a score the teacher typed in (work heard in class, no recording),
// for recordings and worksheets alike. Late and Missing stay automatic; these are the teacher's own calls.
//   Excused  left out of the average and the missing count; the student sees nothing to do.
//   Absent   left open as make-up; left out of the average until something is turned in, then that score counts.
//   Score    the typed-in score counts instead of whatever was turned in.
// The note is private to the teacher and never goes to students.

import { cleanText, errResponse, jsonResponse, nowMs, readJsonBody, requireOwnedClass } from './util.js';
import { assertTeacherWritable } from './billing.js';

const MARKS = new Set(['excused', 'absent', 'score']);
const NOTE_MAX = 500;
const MANY_MAX = 500;

// Every mark in a class, keyed `${studentId}:${itemId}`. A database the migration hasn't reached yet has none.
export async function classMarks(env, classId) {
  const res = await env.DB.prepare(
    'SELECT student_id, item_id, mark, score_pct, note, updated_at FROM grade_marks WHERE class_id = ?'
  ).bind(classId).all().catch(() => null);
  const map = new Map();
  for (const r of res?.results || []) map.set(`${r.student_id}:${r.item_id}`, r);
  return map;
}

// One student's own marks for their homework list, keyed by item id. Never the teacher's note.
export async function studentMarks(env, studentId, classId) {
  const res = await env.DB.prepare(
    'SELECT item_id, mark, score_pct FROM grade_marks WHERE student_id = ? AND class_id = ?'
  ).bind(studentId, classId).all().catch(() => null);
  const map = new Map();
  for (const r of res?.results || []) {
    map.set(r.item_id, { mark: r.mark, markScorePct: r.mark === 'score' ? Number(r.score_pct) : null });
  }
  return map;
}

// Puts a mark on a gradebook cell. A typed-in score replaces the turned-in one; the cell keeps its status
// (missing, submitted, graded) so the teacher can still see what the student actually did.
export function markCell(cell, row) {
  if (!row) return cell;
  cell.mark = row.mark;
  cell.markNote = row.note || '';
  cell.markedAt = Number(row.updated_at);
  if (row.mark === 'score') cell.score = Number(row.score_pct);
  return cell;
}

// The score a cell adds to the average, or null when it is left out (Excused, or nothing to score yet).
export function countingScore(cell) {
  if (!cell || cell.mark === 'excused') return null;
  return cell.score === null || cell.score === undefined ? null : Number(cell.score);
}

export function averageOf(cells) {
  let sum = 0, n = 0;
  for (const c of cells) {
    const s = countingScore(c);
    if (s !== null) { sum += s; n++; }
  }
  return n ? Math.round(sum / n) : null;
}

// A CSV cell: EX, AB while nothing has been turned in, or the counting score.
export function csvScore(score, row) {
  if (row?.mark === 'excused') return 'EX';
  if (row?.mark === 'score') return Number(row.score_pct);
  if (score === null || score === undefined) return row?.mark === 'absent' ? 'AB' : '';
  return score;
}

// Which kind of homework an id is in this class: 'rec' (a recording assignment), 'ws' (a worksheet) or null.
async function itemKind(env, classId, itemId) {
  const rec = await env.DB.prepare(
    'SELECT id FROM assignments WHERE id = ? AND class_id = ? AND archived_at IS NULL'
  ).bind(itemId, classId).first();
  if (rec) return 'rec';
  const ws = await env.DB.prepare(
    'SELECT id FROM worksheet_assignments WHERE id = ? AND class_id = ? AND archived_at IS NULL'
  ).bind(itemId, classId).first().catch(() => null);
  return ws ? 'ws' : null;
}

// The mark and score in a request: { mark, scorePct }, or { error, code } when they don't make sense.
function readMark(d) {
  const mark = d?.mark === null || d?.mark === undefined || d.mark === '' ? null : String(d.mark);
  if (mark !== null && !MARKS.has(mark)) return { error: 'Unknown mark.', code: 'INVALID_MARK' };
  if (mark !== 'score') return { mark, scorePct: null };
  // Only a real number or a string of digits counts; true, ' ' or [50] would otherwise sneak through Number().
  const v = d.scorePct;
  const n = typeof v === 'number' || (typeof v === 'string' && /^\s*\d+\s*$/.test(v)) ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < 0 || n > 100) return { error: 'The score must be a whole number from 0 to 100.', code: 'INVALID_SCORE' };
  return { mark, scorePct: n };
}

// Marks for many students on one assignment, saved together or not at all. entries: [{ studentId, mark, scorePct }].
// Students who aren't in this class (or left it a moment ago) are skipped; count says how many were saved.
// A new mark keeps any private note; clearing deletes it with the mark, as it does for one student.
async function setManyMarks(request, env, classId, itemId, entries) {
  const byStudent = new Map();
  for (const e of entries) {
    const id = typeof e?.studentId === 'string' ? cleanText(e.studentId, 64) : '';
    const m = readMark(e);
    if (m.error) return errResponse(m.error, 400, m.code, request, env);
    if (id) byStudent.set(id, m);
  }
  const ids = [...byStudent.keys()];
  if (!ids.length || ids.length > MANY_MAX) {
    return errResponse(`Choose between 1 and ${MANY_MAX} students.`, 400, 'INVALID_STUDENTS', request, env);
  }
  const kind = itemId ? await itemKind(env, classId, itemId) : null;
  if (!kind) return errResponse('Assignment not found.', 404, 'ASSIGNMENT_NOT_FOUND', request, env);
  const found = await env.DB.prepare(
    `SELECT id FROM students
     WHERE class_id = ? AND archived_at IS NULL AND id IN (SELECT value FROM json_each(?))`
  ).bind(classId, JSON.stringify(ids)).all();
  const here = (found?.results || []).map(r => r.id);
  if (!here.length) return errResponse('None of those students are in this class.', 404, 'STUDENTS_NOT_FOUND', request, env);
  const cleared = here.filter(id => byStudent.get(id).mark === null);
  const marked = here.filter(id => byStudent.get(id).mark !== null).map(id => ({ studentId: id, ...byStudent.get(id) }));

  // A batch is one transaction: if either statement fails, neither is kept.
  const work = [];
  if (cleared.length) {
    work.push(env.DB.prepare('DELETE FROM grade_marks WHERE item_id = ? AND class_id = ? AND student_id IN (SELECT value FROM json_each(?))')
      .bind(itemId, classId, JSON.stringify(cleared)));
  }
  if (marked.length) {
    work.push(env.DB.prepare(
      `INSERT INTO grade_marks (class_id, student_id, item_id, item_kind, mark, score_pct, note, updated_at)
       SELECT ?, json_extract(value, '$.studentId'), ?, ?, json_extract(value, '$.mark'), json_extract(value, '$.scorePct'), '', ?
       FROM json_each(?) WHERE true
       ON CONFLICT(student_id, item_id) DO UPDATE SET
         class_id = excluded.class_id, item_kind = excluded.item_kind, mark = excluded.mark,
         score_pct = excluded.score_pct, updated_at = excluded.updated_at`
    ).bind(classId, itemId, kind, nowMs(env), JSON.stringify(marked)));
  }
  await env.DB.batch(work);
  return jsonResponse({ ok: true, count: here.length }, 200, request, env);
}

// ---------- PUT /api/classes/:classId/marks  { studentId, itemId, mark, scorePct?, note? }
// mark is 'excused', 'absent' or 'score' (with a whole-number scorePct); null clears the mark.
// In place of studentId, two ways to mark many at once (setManyMarks): studentIds, a list who all get this mark,
// or entries, [{ studentId, mark, scorePct }], each with their own.
// Leaving note out keeps the note already saved.
export async function handleSetMark(request, env, auth, classId) {
  const planErr = assertTeacherWritable(auth.teacher, request, env);
  if (planErr) return planErr;
  const { error: clsErr } = await requireOwnedClass(request, env, classId, auth.teacher.id);
  if (clsErr) return clsErr;

  const body = await readJsonBody(request, 64 * 1024);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const d = body.data;
  const studentId = cleanText(d.studentId, 64);
  const itemId = cleanText(d.itemId, 64);
  if (d.entries !== undefined) return setManyMarks(request, env, classId, itemId, Array.isArray(d.entries) ? d.entries : []);

  const { mark, scorePct, error, code } = readMark(d);
  if (error) return errResponse(error, 400, code, request, env);
  if (d.studentIds !== undefined) {
    const ids = Array.isArray(d.studentIds) ? d.studentIds : [];
    return setManyMarks(request, env, classId, itemId, ids.map(id => ({ studentId: id, mark, scorePct })));
  }

  const student = studentId && await env.DB.prepare(
    'SELECT id FROM students WHERE id = ? AND class_id = ? AND archived_at IS NULL'
  ).bind(studentId, classId).first();
  if (!student) return errResponse('Student not found.', 404, 'STUDENT_NOT_FOUND', request, env);
  const kind = itemId ? await itemKind(env, classId, itemId) : null;
  if (!kind) return errResponse('Assignment not found.', 404, 'ASSIGNMENT_NOT_FOUND', request, env);

  if (mark === null) {
    await env.DB.prepare('DELETE FROM grade_marks WHERE student_id = ? AND item_id = ? AND class_id = ?')
      .bind(studentId, itemId, classId).run();
    return jsonResponse({ ok: true, mark: null }, 200, request, env);
  }

  const hasNote = Object.prototype.hasOwnProperty.call(d, 'note');
  const note = hasNote ? cleanText(d.note, NOTE_MAX) : '';
  const now = nowMs(env);
  await env.DB.prepare(
    `INSERT INTO grade_marks (class_id, student_id, item_id, item_kind, mark, score_pct, note, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(student_id, item_id) DO UPDATE SET
       class_id = excluded.class_id, item_kind = excluded.item_kind, mark = excluded.mark,
       score_pct = excluded.score_pct, updated_at = excluded.updated_at,
       note = CASE WHEN ? = 1 THEN excluded.note ELSE grade_marks.note END`
  ).bind(classId, studentId, itemId, kind, mark, scorePct, note, now, hasNote ? 1 : 0).run();
  const saved = await env.DB.prepare(
    'SELECT note FROM grade_marks WHERE student_id = ? AND item_id = ?'
  ).bind(studentId, itemId).first();

  return jsonResponse({
    ok: true,
    mark: { studentId, itemId, mark, scorePct, note: saved?.note ?? note, updatedAt: now },
  }, 200, request, env);
}
