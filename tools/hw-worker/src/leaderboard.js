// Weekly category leaderboards and the points that feed the class bank.
// Nothing is stored for the boards: they are worked out from student_activity and turn-in times every time.
// Only first name + last initial and points ever leave the server. Grades and scores are never selected here.
// Zero external dependencies; pure Cloudflare Worker ESM.

import {
  cleanText, errResponse, getOwnedClass, jsonResponse, nowMs, readJsonBody,
} from './util.js';
import { assertTeacherWritable } from './billing.js';

export const DEFAULT_TZ = 'America/Chicago';
export const TOP_COUNT = 5;
export const PRACTICE_CAP_MIN_PER_DAY = 60;
export const GAME_CAP_ROUNDS_PER_DAY = 30;
const ACTIVE_DAY_MIN_SEC = 60;       // a day counts for "Consistency" after a minute of work
const EARN_LOOKBACK_DAYS = 30;
const GAME_TOOLS = new Set(['vocab_games', 'rhythm_rush', 'solfege_rocket']);

export const BOARDS = [
  { key: 'practice',    label: 'Practice time',      unit: 'min' },
  { key: 'sight',       label: 'Sight reading',      unit: 'min' },
  { key: 'games',       label: 'Games',              unit: 'rounds' },
  { key: 'consistency', label: 'Consistency',        unit: 'days' },
];

// ---------- Time zones: the week is Monday 00:00 to Sunday 23:59 where the class is.
const fmtCache = new Map();
function partsFmt(tz) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

export function isValidTimeZone(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return false;
  try { partsFmt(tz); return true; } catch { return false; }
}

function zonedParts(ms, tz) {
  const out = {};
  for (const p of partsFmt(tz).formatToParts(new Date(ms))) if (p.type !== 'literal') out[p.type] = Number(p.value);
  return out;
}

const pad = n => String(n).padStart(2, '0');
const ymdOf = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

export function localYmd(ms, tz) {
  const p = zonedParts(ms, tz);
  return ymdOf(p.year, p.month, p.day);
}

export function addDaysYmd(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return ymdOf(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

// Real time at which this calendar day starts in the zone (handles daylight saving).
export function zonedMidnightMs(ymd, tz) {
  const [y, m, d] = ymd.split('-').map(Number);
  const offsetAt = ms => {
    const p = zonedParts(ms, tz);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
  };
  const guess = Date.UTC(y, m - 1, d);
  let ms = guess - offsetAt(guess);
  ms = guess - offsetAt(ms);
  return ms;
}

// Monday 00:00 up to (not including) the next Monday 00:00. `endYmd` is the Sunday, for showing to people.
export function weekWindow(now, tz) {
  const today = localYmd(now, tz);
  const [y, m, d] = today.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();   // 0 = Sunday
  const startYmd = addDaysYmd(today, -((dow + 6) % 7));
  const nextYmd = addDaysYmd(startYmd, 7);
  const prevYmd = addDaysYmd(startYmd, -7);
  return {
    today,
    startYmd,
    endYmd: addDaysYmd(startYmd, 6),
    startMs: zonedMidnightMs(startYmd, tz),
    endMs: zonedMidnightMs(nextYmd, tz),
    prevStartMs: zonedMidnightMs(prevYmd, tz),
  };
}

// ---------- Names: first name + last initial only.
export function boardName(full) {
  let s = String(full || '').replace(/\s+/g, ' ').trim();
  if (!s) return 'Student';
  const comma = s.indexOf(',');
  if (comma > 0) s = `${s.slice(comma + 1).trim()} ${s.slice(0, comma).trim()}`;   // "Chen, Maya" -> "Maya Chen"
  const parts = s.split(' ').filter(Boolean);
  const first = parts[0].slice(0, 20);
  if (parts.length < 2) return first;
  const initial = [...parts[parts.length - 1]][0].toUpperCase();
  return `${first} ${initial}.`;
}

// Names for a whole class. Still only a first name and a last initial, so two students who would both show as
// "Maya R." get a number ("Maya R.", "Maya R. (2)") so nobody is mistaken for someone else.
export function boardNames(fulls) {
  const seen = new Map();
  return fulls.map(f => {
    const n = boardName(f), k = (seen.get(n) || 0) + 1;
    seen.set(n, k);
    return k > 1 ? `${n} (${k})` : n;
  });
}

// ---------- Day-by-day numbers for each student (the one place that decides what counts).
// activity rows: { student_id, tool, started_at, duration_sec, opens }
// turn-in rows:  { student_id, key, submitted_at, due_at }   (no grades: the SQL never asks for them)
export function dailyStats(activity, turnIns, tz) {
  const byStudent = new Map();
  const day = (sid, ymd) => {
    let days = byStudent.get(sid);
    if (!days) byStudent.set(sid, (days = new Map()));
    let r = days.get(ymd);
    if (!r) days.set(ymd, (r = { sec: 0, sightSec: 0, rounds: 0, onTime: new Set() }));
    return r;
  };
  for (const a of activity) {
    if (!a.student_id) continue;
    const r = day(a.student_id, localYmd(Number(a.started_at), tz));
    const sec = Math.max(0, Number(a.duration_sec) || 0);
    r.sec += sec;
    if (a.tool === 'sight_reading') r.sightSec += sec;
    if (GAME_TOOLS.has(a.tool)) r.rounds += Math.max(0, Number(a.opens) || 0);
  }
  // Earliest first, and each assignment counts once per student (the day they first got it in on time),
  // so turning the same assignment in again tomorrow doesn't earn the homework points again.
  const counted = new Set();
  for (const t of [...turnIns].sort((a, b) => Number(a.submitted_at) - Number(b.submitted_at))) {
    const at = Number(t.submitted_at);
    const due = t.due_at == null ? null : Number(t.due_at);
    if (due != null && at > due) continue;               // late: not counted here
    const once = `${t.student_id}|${t.key}`;
    if (counted.has(once)) continue;
    counted.add(once);
    day(t.student_id, localYmd(at, tz)).onTime.add(t.key);
  }
  return byStudent;
}

const cappedMin = sec => Math.min(PRACTICE_CAP_MIN_PER_DAY, Math.floor(sec / 60));

// Points per student for every board. `win` comes from weekWindow().
export function weeklyPoints(byStudent, studentIds, win, tz) {
  const thisWeek = ymd => ymd >= win.startYmd && ymd <= win.endYmd;
  const out = {};
  for (const b of BOARDS) out[b.key] = new Map();
  for (const sid of studentIds) {
    let practice = 0, sight = 0, games = 0, days = 0;
    for (const [ymd, r] of byStudent.get(sid) || []) {
      if (!thisWeek(ymd)) continue;
      practice += cappedMin(r.sec);
      sight += cappedMin(r.sightSec);
      games += Math.min(GAME_CAP_ROUNDS_PER_DAY, r.rounds);
      if (r.sec >= ACTIVE_DAY_MIN_SEC || r.rounds > 0) days += 1;
    }
    out.practice.set(sid, practice);
    out.sight.set(sid, sight);
    out.games.set(sid, games);
    out.consistency.set(sid, days);
  }
  return out;
}

// Turn one board's points into what the browser gets. Top 5 are numbered by position (the client numbers 1-5);
// everyone else is listed in the teacher's own order (never by points), so nobody below 5th has a rank.
export function shapeBoard(def, points, people, { showFull, meId }) {
  // `people` already comes in the teacher's own order (loadRoster), so ties and the unranked list keep that order.
  const names = boardNames(people.map(p => p.name));
  const rows = people.map((p, order) => ({ id: p.id, name: names[order], points: points.get(p.id) || 0, order }));
  const ranked = rows.filter(r => r.points > 0)
    .sort((a, b) => (b.points - a.points) || (a.order - b.order));
  const topRows = ranked.slice(0, TOP_COUNT);
  const topIds = new Set(topRows.map(r => r.id));
  const clean = r => (r.id === meId ? { name: r.name, points: r.points, isMe: true } : { name: r.name, points: r.points });
  const others = showFull
    ? rows.filter(r => !topIds.has(r.id)).map(clean)
    : [];
  const mine = meId ? rows.find(r => r.id === meId) : null;
  return {
    key: def.key,
    label: def.label,
    unit: def.unit,
    top: topRows.map(clean),
    others,
    me: mine ? { name: mine.name, points: mine.points } : null,
  };
}

export function buildBoards(byStudent, people, win, tz, opts) {
  const pts = weeklyPoints(byStudent, people.map(p => p.id), win, tz);
  return BOARDS.map(def => shapeBoard(def, pts[def.key], people, opts));
}

// ---------- Class points bank: what each finished day adds. Same caps as the boards.
export function earnRowsFor(classId, byStudent, throughYmd, fromYmd, now) {
  const rows = [];
  const add = (sid, ymd, category, points) => {
    if (points > 0) {
      rows.push({
        id: `earn:${classId}:${sid}:${ymd}:${category}`,
        classId, studentId: sid, day: ymd, category, points, createdAt: now,
      });
    }
  };
  for (const [sid, days] of byStudent) {
    for (const [ymd, r] of days) {
      if (ymd > throughYmd || ymd < fromYmd) continue;
      add(sid, ymd, 'practice', cappedMin(r.sec));
      add(sid, ymd, 'homework', Math.min(3, r.onTime.size) * 10);
      add(sid, ymd, 'games', Math.min(20, r.rounds));
    }
  }
  return rows;
}

// ---------- Database reads (only the columns the boards need; no grades or scores).
export async function loadRoster(env, classId) {
  const res = await env.DB.prepare(
    `SELECT id, display_name, leaderboard_hidden
     FROM students
     WHERE class_id = ? AND archived_at IS NULL AND is_test = 0
     ORDER BY sort_order IS NULL ASC, sort_order ASC, LOWER(display_name) ASC, created_at ASC`
  ).bind(classId).all();
  return (res?.results || []).map(r => ({ id: r.id, name: r.display_name, hidden: !!r.leaderboard_hidden }));
}

export async function loadStats(env, classId, tz, sinceMs) {
  const act = await env.DB.prepare(
    `SELECT student_id, tool, started_at, duration_sec, opens
     FROM student_activity
     WHERE class_id = ? AND is_guest = 0 AND student_id IS NOT NULL AND started_at >= ?`
  ).bind(classId, sinceMs).all();
  const hw = await env.DB.prepare(
    `SELECT s.student_id AS student_id, s.assignment_id AS key, s.submitted_at AS submitted_at, a.due_at AS due_at
     FROM submissions s JOIN assignments a ON a.id = s.assignment_id
     WHERE s.class_id = ? AND s.submitted_at >= ?`
  ).bind(classId, sinceMs).all();
  const ws = await env.DB.prepare(
    `SELECT w.student_id AS student_id, w.assignment_id AS key, w.submitted_at AS submitted_at, a.due_at AS due_at
     FROM worksheet_submissions w JOIN worksheet_assignments a ON a.id = w.assignment_id
     WHERE w.class_id = ? AND w.submitted_at >= ?`
  ).bind(classId, sinceMs).all();
  const turnIns = [...(hw?.results || []), ...(ws?.results || [])];
  return dailyStats(act?.results || [], turnIns, tz);
}

// A day is only added to the bank once no practice session that began on it can still be growing: sessions run
// at most 4 hours, so a session that started just before midnight has finished by 4 a.m.
const EARN_SETTLE_MS = 4 * 60 * 60 * 1000;

// Records any finished day that the bank has not seen. Safe to run twice: each row's id is built from class,
// student, day and category, and INSERT OR IGNORE skips ones that already exist.
// "Caught up" is remembered by a zero-point marker row written only AFTER every batch went in, so a run that
// stopped halfway (a failed batch) is finished by the next one instead of being mistaken for done.
export async function ensureEarned(env, classId, tz, now = nowMs(env), stats = null) {
  const today = localYmd(now - EARN_SETTLE_MS, tz);
  const through = addDaysYmd(today, -1);
  const markerId = `earn:${classId}:_:${through}:_caughtup`;
  const done = await env.DB.prepare('SELECT 1 AS ok FROM class_points_ledger WHERE id = ?').bind(markerId).first();
  if (done) return 0;                                           // already caught up
  const fromYmd = addDaysYmd(today, -EARN_LOOKBACK_DAYS);
  const byStudent = stats || await loadStats(env, classId, tz, zonedMidnightMs(fromYmd, tz));
  const roster = new Set((await loadRoster(env, classId)).map(p => p.id));
  const rows = earnRowsFor(classId, byStudent, through, fromYmd, now).filter(r => roster.has(r.studentId));
  const stmt = env.DB.prepare(
    `INSERT OR IGNORE INTO class_points_ledger (id, class_id, kind, student_id, day, category, points, ref, created_at)
     VALUES (?, ?, 'earn', ?, ?, ?, ?, NULL, ?)`
  );
  rows.sort((a, b) => a.day.localeCompare(b.day));              // oldest first
  for (let i = 0; i < rows.length; i += 50) {
    await env.DB.batch(rows.slice(i, i + 50).map(r =>
      stmt.bind(r.id, r.classId, r.studentId, r.day, r.category, r.points, r.createdAt)));
  }
  await env.DB.prepare(
    `INSERT OR IGNORE INTO class_points_ledger (id, class_id, kind, student_id, day, category, points, ref, created_at)
     VALUES (?, ?, 'earn', NULL, ?, '_caughtup', 0, NULL, ?)`
  ).bind(markerId, classId, through, now).run();
  return rows.length;
}

// ---------- Routes
async function buildForClass(env, cls, { forStudentId = null } = {}) {
  const now = nowMs(env);
  const tz = isValidTimeZone(cls.timezone) ? cls.timezone : DEFAULT_TZ;
  const win = weekWindow(now, tz);
  const roster = await loadRoster(env, cls.id);
  const since = zonedMidnightMs(addDaysYmd(win.today, -EARN_LOOKBACK_DAYS), tz);
  const stats = await loadStats(env, cls.id, tz, since);
  await ensureEarned(env, cls.id, tz, now, stats);
  const showFull = !!cls.leaderboard_full;
  const visible = roster.filter(p => !p.hidden);
  return {
    roster,
    body: {
      ok: true,
      enabled: !!cls.leaderboard_enabled,
      showFull,
      weekStart: win.startYmd,
      weekEnd: win.endYmd,
      boards: buildBoards(stats, visible, win, tz, { showFull, meId: forStudentId }),
    },
  };
}

// GET /api/classes/:classId/leaderboard (owning teacher; the preview works even while the switch is off)
export async function handleClassLeaderboard(request, env, auth, classId) {
  const cls = await getOwnedClass(env, classId, auth.teacher.id);
  if (!cls) return errResponse('Class not found', 404, 'CLASS_NOT_FOUND', request, env);
  const { roster, body } = await buildForClass(env, cls);
  body.timezone = isValidTimeZone(cls.timezone) ? cls.timezone : DEFAULT_TZ;
  const shown = boardNames(roster.map(p => p.name));
  body.students = roster.map((p, i) => ({ id: p.id, name: shown[i], hidden: p.hidden }));
  return jsonResponse(body, 200, request, env);
}

// GET /api/student/leaderboard
export async function handleStudentLeaderboard(request, env, auth) {
  const cls = await env.DB.prepare('SELECT * FROM classes WHERE id = ?').bind(auth.student.class_id).first();
  if (!cls) return errResponse('Class not found', 404, 'CLASS_NOT_FOUND', request, env);
  if (!cls.leaderboard_enabled) {
    return jsonResponse({ ok: true, enabled: false, showFull: false, weekStart: '', weekEnd: '', boards: [] }, 200, request, env);
  }
  const { body } = await buildForClass(env, cls, { forStudentId: auth.student.student_id });
  return jsonResponse(body, 200, request, env);
}

// PUT /api/classes/:classId/leaderboard-settings {enabled, showFull, timezone?}
export async function handleLeaderboardSettings(request, env, auth, classId) {
  const cls = await getOwnedClass(env, classId, auth.teacher.id);
  if (!cls) return errResponse('Class not found', 404, 'CLASS_NOT_FOUND', request, env);
  const writableErr = assertTeacherWritable(auth.teacher, request, env);
  if (writableErr) return writableErr;
  const body = await readJsonBody(request);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const d = body.data;
  const enabled = d.enabled === undefined ? !!cls.leaderboard_enabled : !!d.enabled;
  const showFull = d.showFull === undefined ? !!cls.leaderboard_full : !!d.showFull;
  let tz = cls.timezone || DEFAULT_TZ;
  if (d.timezone !== undefined) {
    tz = cleanText(d.timezone, 64);
    if (!isValidTimeZone(tz)) return errResponse('That time zone is not recognized.', 400, 'INVALID_TIMEZONE', request, env);
  }
  await env.DB.prepare(
    'UPDATE classes SET leaderboard_enabled = ?, leaderboard_full = ?, timezone = ?, updated_at = ? WHERE id = ?'
  ).bind(enabled ? 1 : 0, showFull ? 1 : 0, tz, nowMs(env), classId).run();
  return jsonResponse({ ok: true, enabled, showFull, timezone: tz }, 200, request, env);
}

// POST /api/classes/:classId/leaderboard/hide {studentId, hidden}
export async function handleLeaderboardHide(request, env, auth, classId) {
  const cls = await getOwnedClass(env, classId, auth.teacher.id);
  if (!cls) return errResponse('Class not found', 404, 'CLASS_NOT_FOUND', request, env);
  const writableErr = assertTeacherWritable(auth.teacher, request, env);
  if (writableErr) return writableErr;
  const body = await readJsonBody(request);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const studentId = cleanText(body.data.studentId, 80);
  const hidden = body.data.hidden ? 1 : 0;
  const stu = await env.DB.prepare('SELECT id FROM students WHERE id = ? AND class_id = ?').bind(studentId, classId).first();
  if (!stu) return errResponse('Student not found', 404, 'STUDENT_NOT_FOUND', request, env);
  await env.DB.prepare('UPDATE students SET leaderboard_hidden = ?, updated_at = ? WHERE id = ?')
    .bind(hidden, nowMs(env), studentId).run();
  return jsonResponse({ ok: true, studentId, hidden: !!hidden }, 200, request, env);
}
