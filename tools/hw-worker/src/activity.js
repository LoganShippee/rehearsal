// Student usage & activity tracking across practice tools, games, worksheets, and homework.
// Zero external dependencies; pure Cloudflare Worker ESM.

import {
  DAY_MS, clamp, cleanText, errResponse, jsonResponse, makeId, nowMs,
  readJsonBody, requireOwnedClass,
} from './util.js';
import { DEFAULT_TZ, isValidTimeZone, localYmd, zonedMidnightMs } from './leaderboard.js';

export const VALID_TOOLS = new Set([
  'band_scales',
  'vocab_games',
  'sight_reading',
  'rhythm_rush',
  'solfege_rocket',
  'practice_track',
  'assignment',
  'worksheet',
]);

const TOOL_LIST = [...VALID_TOOLS];
const SESSION_MERGE_WINDOW_MS = 30 * 60 * 1000;
const MAX_SESSION_DURATION_SEC = 14400; // 4 hours max per session row
const MAX_DELTA_SEC = 180;
const DAILY_CAP_SEC = 60 * 60; // 60 counted minutes per student per day (the class's own day, see dayStartFor)
const PING_SLACK_SEC = 10; // network and timer jitter
const FIRST_PING_MAX_SEC = 60; // no earlier ping to measure against
const ACTIVE_NOW_MS = 5 * 60 * 1000;
const MIN_REOPEN_MS = 30 * 1000; // pings closer together than this don't count as another "open"

// How many seconds a ping may add: never more than the 180s clamp, never more than the time that has really
// passed since this student's last ping for the tool, and never past the daily cap.
// `roomSec` (optional) is what is left of the session's own allowance (time since it started + one slack), so
// sending pings every second can't collect the 10 seconds of slack over and over.
export function limitDelta({ claimedSec, lastSeenAt, now, usedTodaySec, roomSec = Infinity }) {
  let sec = clamp(Number.isFinite(claimedSec) ? Math.round(claimedSec) : 0, 0, MAX_DELTA_SEC);
  const passed = lastSeenAt ? Math.max(0, Math.floor((now - lastSeenAt) / 1000)) + PING_SLACK_SEC : FIRST_PING_MAX_SEC;
  sec = Math.min(sec, passed, Math.max(0, roomSec));
  return Math.max(0, Math.min(sec, DAILY_CAP_SEC - Math.max(0, usedTodaySec || 0)));
}

// When "today" began for this class (its own time zone, like the leaderboards), so the 60-minute cap resets at
// the teacher's midnight and not at UTC midnight (which is the middle of the afternoon in the US Pacific zone).
export async function dayStartFor(env, classId, now) {
  const row = await env.DB.prepare('SELECT timezone FROM classes WHERE id = ?').bind(classId).first();
  const tz = isValidTimeZone(row?.timezone) ? row.timezone : DEFAULT_TZ;
  return zonedMidnightMs(localYmd(now, tz), tz);
}

// POST /api/student/activity (signed-in student OR Class Code guest)
export async function handleStudentActivityPing(request, env, actor) {
  const isGuest = actor?.isGuest ? 1 : 0;
  const classId = actor?.classId ?? actor?.student?.class_id ?? null;
  const studentId = isGuest ? null : (actor?.studentId ?? actor?.student?.student_id ?? null);
  if (!classId || (!isGuest && !studentId)) {
    return errResponse('Sign in required', 401, 'UNAUTHORIZED', request, env);
  }

  const body = await readJsonBody(request, 16 * 1024);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const d = body.data || {};

  const tool = typeof d.tool === 'string' ? d.tool.trim() : '';
  if (!VALID_TOOLS.has(tool)) {
    return errResponse('Invalid activity tool.', 400, 'INVALID_TOOL', request, env);
  }

  const detail = cleanText(d.detail ?? '', 80);
  const claimedSec = Number(d.deltaSec);
  const isOpen = d.isOpen ? 1 : 0;
  const reqSessionId = typeof d.sessionId === 'string' ? cleanText(d.sessionId, 80) : '';

  const now = nowMs(env);
  const cutoff = now - SESSION_MERGE_WINDOW_MS;

  // Time already counted today and this student's last ping for the tool (signed-in students only; guests have no id)
  let usedTodaySec = 0;
  let lastPingAt = 0;
  if (!isGuest) {
    const dayStart = await dayStartFor(env, classId, now);
    const used = await env.DB.prepare(
      `SELECT COALESCE(SUM(duration_sec), 0) AS sec FROM student_activity
       WHERE student_id = ? AND is_guest = 0 AND last_seen_at >= ?`
    ).bind(studentId, dayStart).first();
    usedTodaySec = Number(used?.sec || 0);
    const last = await env.DB.prepare(
      `SELECT MAX(last_seen_at) AS at FROM student_activity WHERE student_id = ? AND is_guest = 0 AND tool = ?`
    ).bind(studentId, tool).first();
    lastPingAt = Number(last?.at || 0);
  }

  if (reqSessionId) {
    const existing = await env.DB.prepare(
      isGuest
        ? `SELECT id, started_at, last_seen_at, duration_sec, opens, detail
           FROM student_activity
           WHERE id = ? AND class_id = ? AND student_id IS NULL AND is_guest = 1 AND tool = ? AND last_seen_at >= ?`
        : `SELECT id, started_at, last_seen_at, duration_sec, opens, detail
           FROM student_activity
           WHERE id = ? AND class_id = ? AND student_id = ? AND is_guest = 0 AND tool = ? AND last_seen_at >= ?`
    ).bind(...(isGuest ? [reqSessionId, classId, tool, cutoff] : [reqSessionId, classId, studentId, tool, cutoff])).first();

    if (existing) {
      const lastSeen = Math.max(existing.last_seen_at || 0, lastPingAt);
      // The whole session can never hold more than the time since it started plus ONE slack and one first-ping
      // allowance (not a slack on every ping, which is what let rapid pings pile up extra seconds).
      const roomSec = existing.started_at
        ? Math.floor((now - existing.started_at) / 1000) + PING_SLACK_SEC + FIRST_PING_MAX_SEC - Number(existing.duration_sec || 0)
        : Infinity;
      const deltaSec = limitDelta({ claimedSec, lastSeenAt: lastSeen, now, usedTodaySec, roomSec });
      const nextDetail = detail || existing.detail || '';
      // Another "open" only counts if the last ping was a while ago (a page reload), not a burst of pings.
      const addOpen = isOpen && now - Number(existing.last_seen_at || 0) >= MIN_REOPEN_MS ? 1 : 0;
      await env.DB.prepare(
        `UPDATE student_activity
         SET last_seen_at = ?,
             duration_sec = MIN(duration_sec + ?, ?),
             opens = opens + ?,
             detail = ?
         WHERE id = ?`
      ).bind(now, deltaSec, MAX_SESSION_DURATION_SEC, addOpen, nextDetail, existing.id).run();
      return jsonResponse({ ok: true, sessionId: existing.id }, 200, request, env);
    }
  }

  const deltaSec = limitDelta({ claimedSec, lastSeenAt: lastPingAt, now, usedTodaySec });
  const sessionId = makeId('act');
  await env.DB.prepare(
    `INSERT INTO student_activity
       (id, class_id, student_id, is_guest, tool, detail, started_at, last_seen_at, duration_sec, opens)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
  ).bind(sessionId, classId, studentId, isGuest, tool, detail, now, now, deltaSec).run();

  return jsonResponse({ ok: true, sessionId }, 200, request, env);
}

// GET /api/classes/:classId/activity?days=7 (owning teacher; read-only allowed)
export async function handleClassActivity(request, env, auth, classId) {
  const { error: clsErr } = await requireOwnedClass(request, env, classId, auth.teacher.id);
  if (clsErr) return clsErr;

  const url = new URL(request.url);
  const rawDays = url.searchParams.get('days');
  let days = 7;
  if (rawDays !== null && rawDays !== '') {
    const parsed = Number(rawDays);
    if (Number.isFinite(parsed)) days = clamp(Math.round(parsed), 1, 90);
  }

  const now = nowMs(env);
  const windowStart = now - days * DAY_MS;
  const activeCutoff = now - ACTIVE_NOW_MS;

  const studentsRes = await env.DB.prepare(
    `SELECT id, display_name
     FROM students
     WHERE class_id = ? AND archived_at IS NULL AND is_test = 0
     ORDER BY sort_order IS NULL ASC, sort_order ASC, LOWER(display_name) ASC, created_at ASC`
  ).bind(classId).all();
  const students = studentsRes?.results || [];

  const actRes = await env.DB.prepare(
    `SELECT id, student_id, is_guest, tool, detail, started_at, last_seen_at, duration_sec, opens
     FROM student_activity
     WHERE class_id = ? AND last_seen_at >= ?
     ORDER BY last_seen_at DESC`
  ).bind(classId, windowStart).all();
  const rows = actRes?.results || [];

  const studentMap = new Map();
  for (const s of students) {
    studentMap.set(s.id, {
      studentId: s.id,
      name: s.display_name,
      lastSeenAt: null,
      totalOpens: 0,
      totalDurationSec: 0,
      activeNow: false,
      toolMap: new Map(),
    });
  }

  const toolMap = new Map();
  for (const tool of TOOL_LIST) {
    toolMap.set(tool, {
      tool,
      opens: 0,
      durationSec: 0,
      studentIds: new Set(),
      guestOpens: 0,
    });
  }

  const activeNowMap = new Map();
  let totalOpens = 0;
  let totalDurationSec = 0;
  let guestOpens = 0;
  let guestDurationSec = 0;

  for (const r of rows) {
    if (!VALID_TOOLS.has(r.tool)) continue;
    const isGuest = !!r.is_guest || !r.student_id;
    let st = null;
    if (!isGuest) {
      st = studentMap.get(r.student_id);
      if (!st) continue; // excludes Test Student (is_test = 1) and archived students
    }

    const opens = Number(r.opens || 0);
    const durationSec = Number(r.duration_sec || 0);
    const lastSeenAt = Number(r.last_seen_at || 0);
    const detail = r.detail || '';

    totalOpens += opens;
    totalDurationSec += durationSec;

    const tAgg = toolMap.get(r.tool);
    tAgg.opens += opens;
    tAgg.durationSec += durationSec;

    if (isGuest) {
      guestOpens += opens;
      guestDurationSec += durationSec;
      tAgg.guestOpens += opens;
    } else {
      tAgg.studentIds.add(r.student_id);
      st.totalOpens += opens;
      st.totalDurationSec += durationSec;
      if (st.lastSeenAt === null || lastSeenAt > st.lastSeenAt) {
        st.lastSeenAt = lastSeenAt;
      }
      if (lastSeenAt >= activeCutoff) {
        st.activeNow = true;
        if (!activeNowMap.has(st.studentId)) {
          activeNowMap.set(st.studentId, {
            studentId: st.studentId,
            name: st.name,
            tool: r.tool,
            detail,
            lastSeenAt,
          });
        }
      }
      let stTool = st.toolMap.get(r.tool);
      if (!stTool) {
        stTool = { tool: r.tool, opens: 0, durationSec: 0, lastSeenAt: 0, lastDetail: '' };
        st.toolMap.set(r.tool, stTool);
      }
      stTool.opens += opens;
      stTool.durationSec += durationSec;
      if (lastSeenAt >= stTool.lastSeenAt) {
        stTool.lastSeenAt = lastSeenAt;
        if (detail) stTool.lastDetail = detail;
      } else if (!stTool.lastDetail && detail) {
        stTool.lastDetail = detail;
      }
    }
  }

  const byTool = TOOL_LIST.map(tool => {
    const a = toolMap.get(tool);
    return {
      tool: a.tool,
      opens: a.opens,
      durationSec: a.durationSec,
      uniqueStudents: a.studentIds.size,
      guestOpens: a.guestOpens,
    };
  }).sort((a, b) => (b.durationSec - a.durationSec) || (b.opens - a.opens));

  const topTool = byTool.length && byTool[0].opens > 0 ? byTool[0].tool : null;
  const activeNow = [...activeNowMap.values()].sort((a, b) => b.lastSeenAt - a.lastSeenAt);

  const byStudent = [...studentMap.values()].map(st => ({
    studentId: st.studentId,
    name: st.name,
    lastSeenAt: st.lastSeenAt,
    totalOpens: st.totalOpens,
    totalDurationSec: st.totalDurationSec,
    activeNow: st.activeNow,
    tools: [...st.toolMap.values()].sort((a, b) => (b.lastSeenAt - a.lastSeenAt) || (b.durationSec - a.durationSec)),
  })).sort((a, b) => {
    // Most recently active first; ties (and everyone who hasn't been on) stay in the teacher's own order from the SQL.
    if (a.lastSeenAt === null && b.lastSeenAt === null) return 0;
    if (a.lastSeenAt === null) return 1;
    if (b.lastSeenAt === null) return -1;
    return b.lastSeenAt - a.lastSeenAt;
  });

  const rosterCount = students.length;
  const activeStudentCount = byStudent.filter(s => s.totalOpens > 0).length;
  const inactiveStudentCount = rosterCount - activeStudentCount;

  return jsonResponse({
    ok: true,
    classId,
    windowDays: days,
    generatedAt: now,
    summary: {
      rosterCount,
      activeStudentCount,
      inactiveStudentCount,
      totalOpens,
      totalDurationSec,
      guestOpens,
      guestDurationSec,
      topTool,
    },
    activeNow,
    byTool,
    byStudent,
  }, 200, request, env);
}
