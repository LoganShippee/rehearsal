// Practice-time goal homework (POST /api/student/assignments/:id/practice-progress in
// tools/hw-worker/src/submissions.js). Runs under macOS JavaScriptCore with a small fake database
// that keeps one submissions row in memory, and checks that practice time:
//   - adds up across chunks and turns into a percent of the goal,
//   - is never credited faster than the real clock (no spamming chunks, no two-tab doubling),
//   - does not crash or double-count when two saves collide,
//   - is refused for assignments without a goal.
// The real SQL (ON CONFLICT, conditional UPDATE) is checked against SQLite by tests/hw-practice-goal-test.py.
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/hw-practice-goal-test.mjs

let passed = 0;
function check(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
  passed++;
}
const eq = (a, b, msg) => check(JSON.stringify(a) === JSON.stringify(b), `${msg} (expected ${JSON.stringify(b)}, got ${JSON.stringify(a)})`);

globalThis.TextEncoder ||= class { encode(s = '') { return Uint8Array.from(String(s), ch => ch.charCodeAt(0) & 0xff); } };
globalThis.crypto ||= { getRandomValues: a => { for (let i = 0; i < a.length; i++) a[i] = (i * 37 + 11) & 0xff; return a; } };
// JavaScriptCore has no fetch classes; these stand-ins cover what the handler touches.
globalThis.Request ||= class {
  constructor(url, init = {}) { this.url = url; this.method = init.method || 'GET'; this._body = init.body || ''; this.headers = { get: () => '' }; }
  async text() { return this._body; }
};
globalThis.Response ||= class {
  constructor(body, init = {}) { this._body = body; this.status = init.status || 200; this.headers = { get: () => '' }; }
  async text() { return String(this._body); }
};
const subs = await import('../tools/hw-worker/src/submissions.js');

const T0 = 1_800_000_000_000;
const GOAL_CFG = JSON.stringify({ practiceGoal: { goalMinutes: 10, trackId: 'pt_1', trackKind: 'audio' } });

// Fake D1 holding at most one practice row. `collideNext` makes the next write lose a race:
// another tab saves first (row changes underneath), so the conditional write changes nothing.
function makeEnv({ config = GOAL_CFG } = {}) {
  const st = { now: T0, row: null, collideNext: false, writes: 0 };
  const DB = {
    prepare(sql) {
      const q = sql.replace(/\s+/g, ' ').trim();
      let p = [];
      const stmt = {
        bind(...a) { p = a; return stmt; },
        async first() {
          if (q.includes('FROM teachers t JOIN classes c')) return { id: 'tch_1', plan_status: 'active' };
          if (q.startsWith('SELECT * FROM assignments')) {
            return p[0] === 'asgn_1' && p[1] === 'cls_1'
              ? { id: 'asgn_1', class_id: 'cls_1', type: 'audio', config_json: config, published: 1 }
              : null;
          }
          if (q.includes('FROM submissions') && q.includes('attempt_num = 1')) {
            check(q.includes(`LIKE '{"practiceGoal"%'`), 'Reads practice time through the practice-row filter');
            if (!st.row) return null;
            const rj = st.row.results_json;
            return {
              id: st.row.id,
              practice_json: rj && rj.startsWith('{"practiceGoal"') ? rj : null,
              has_results: rj != null ? 1 : 0,
              audio_r2_key: st.row.audio_r2_key || null,
              submitted_at: st.row.submitted_at,
            };
          }
          return null;
        },
        async run() {
          if (st.collideNext) {
            st.collideNext = false;
            // The other tab's save: 30s more, stamped now.
            const d = JSON.parse(st.row?.results_json || '{"practiceGoal":{"practicedSec":0}}');
            d.practiceGoal.practicedSec += 30;
            st.row = { id: st.row?.id || 'sub_other', results_json: JSON.stringify(d), submitted_at: st.now };
            return { meta: { changes: 0 } };
          }
          if (q.startsWith('UPDATE submissions')) {
            const [pct, detail, now, id, , prevAt] = p;
            if (!st.row || st.row.id !== id || st.row.submitted_at !== prevAt) return { meta: { changes: 0 } };
            st.row = { ...st.row, overall_pct: pct, results_json: detail, submitted_at: now };
            st.writes++;
            return { meta: { changes: 1 } };
          }
          if (q.startsWith('INSERT INTO submissions')) {
            if (st.row) return { meta: { changes: 0 } };
            const [id, , , , pct, detail, now] = p;
            st.row = { id, overall_pct: pct, results_json: detail, submitted_at: now };
            st.writes++;
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        },
      };
      return stmt;
    },
  };
  return { st, env: { DB, __now: () => st.now } };
}
const auth = { student: { student_id: 'stu_1', class_id: 'cls_1' } };
async function send(t, deltaSec, asgn = 'asgn_1') {
  const req = new Request('https://hw.example.com/x', { method: 'POST', body: JSON.stringify({ deltaSec }) });
  const res = await subs.handleLogPracticeGoalProgress(req, t.env, auth, asgn);
  return { status: res.status, body: JSON.parse(await res.text()) };
}

// 1. Normal practice: chunks every 30s add up; percent follows the 10-minute goal.
{
  const t = makeEnv();
  let r = await send(t, 30);
  eq([r.status, r.body.practicedSec, r.body.goalSec, r.body.overallPct], [200, 30, 600, 5], 'First 30s chunk is saved as 5% of 10 minutes');
  t.st.now += 30_000;
  r = await send(t, 30);
  eq([r.body.practicedSec, r.body.countedSec, r.body.completed], [60, 30, false], 'Second chunk 30s later adds 30s');
  check(t.st.writes === 2, 'Each chunk is one database write');
}

// 2. Clock cap: asking for more time than has passed only counts the time that passed (+5s slack).
{
  const t = makeEnv();
  await send(t, 30);
  t.st.now += 10_000;
  let r = await send(t, 180);
  eq([r.body.practicedSec, r.body.countedSec], [45, 15], 'Asking for 180s after 10s counts only 10s + 5s slack');
  r = await send(t, 180);
  eq(r.body.countedSec, 5, 'Spamming chunks with no time passing counts only the slack');
  t.st.now += 600_000;
  r = await send(t, 999);
  eq(r.body.countedSec, 180, 'One chunk never counts more than 3 minutes, even after a long gap');
  r = await send(t, -50);
  eq(r.body.countedSec, 0, 'Negative time counts nothing');
}

// 3. First chunk has no earlier save to measure from, so it is capped at 60s.
{
  const t = makeEnv();
  const r = await send(t, 180);
  eq(r.body.practicedSec, 60, 'First chunk counts at most 60s');
}

// 4. Two tabs: the losing save counts nothing and the page gets the real total back (no crash).
{
  const t = makeEnv();
  await send(t, 30);
  t.st.now += 30_000;
  t.st.collideNext = true;
  const r = await send(t, 30);
  eq([r.status, r.body.countedSec, r.body.practicedSec], [200, 0, 60], 'Losing a race counts nothing and reports the saved total');
  // First-ever chunk colliding with another tab's insert: the unique row is not duplicated.
  const u = makeEnv();
  u.st.collideNext = true;
  const r2 = await send(u, 30);
  eq([r2.status, r2.body.countedSec, r2.body.practicedSec], [200, 0, 30], 'Colliding first insert reports the other tab\'s total');
}

// 5. Reaching the goal: 100% and completed, and the percent never goes above 100.
{
  const t = makeEnv();
  await send(t, 60);
  for (let i = 0; i < 6; i++) { t.st.now += 180_000; await send(t, 180); }
  t.st.now += 180_000;
  const r = await send(t, 180);
  eq([r.body.overallPct, r.body.completed], [100, true], 'Past the goal shows 100% and completed');
  const d = JSON.parse(t.st.row.results_json).practiceGoal;
  check(d.completedAt != null && d.completedAt <= t.st.now, 'Completion time is recorded');
  eq([d.goalSec, d.trackId, d.trackKind], [600, 'pt_1', 'audio'], 'Goal and linked track are kept with the progress');
}

// 6. Refusals: no goal on the assignment, or an assignment from another class.
{
  const t = makeEnv({ config: JSON.stringify({ strictness: { rhythm: 25, pitch: 25 } }) });
  const r = await send(t, 30);
  eq([r.status, r.body.code], [400, 'NOT_PRACTICE_GOAL'], 'Assignment without a goal is refused');
  const u = makeEnv();
  const r2 = await send(u, 30, 'asgn_other');
  eq(r2.status, 404, 'Assignment from another class is not found');
  check(u.st.row === null, 'Nothing is written for a refused chunk');
  // A recorded take already in attempt 1 is never overwritten with practice time.
  const v = makeEnv();
  v.st.row = { id: 'sub_rec', results_json: '{"notes":[{"s":"ok"}]}', audio_r2_key: 'audio/x.webm', submitted_at: T0 - 60_000 };
  const r3 = await send(v, 30);
  eq([r3.status, r3.body.code], [409, 'NOT_PRACTICE_ROW'], 'A recorded take is not turned into practice time');
  eq(v.st.row.results_json, '{"notes":[{"s":"ok"}]}', 'The recorded take\'s results are untouched');
  // ...even a take saved without any results.
  const w = makeEnv();
  w.st.row = { id: 'sub_plain', results_json: null, submitted_at: T0 - 60_000 };
  const r4 = await send(w, 30);
  eq([r4.status, w.st.row.results_json], [409, null], 'A take with no results is not overwritten either');
  // Opening the page without practicing doesn't create a "turned in" row.
  const z = makeEnv();
  const r5 = await send(z, 0);
  eq([r5.status, r5.body.countedSec, z.st.row], [200, 0, null], 'A 0-second first save writes nothing');
}

// 7. Lists (Gradebook, student homework) read practice time with the shared helper.
{
  const asg = await import('../tools/hw-worker/src/assignments.js');
  eq(asg.practiceGoalOf('{"practiceGoal":{"practicedSec":90,"goalSec":600}}'), { practicedSec: 90, goalSec: 600 }, 'Practice row is read back');
  eq([asg.practiceGoalOf(null), asg.practiceGoalOf('not json')], [null, null], 'Missing or broken data reads as no practice');
  const sum = asg.buildStudentAssignmentSummary(
    { id: 'asgn_1', class_id: 'cls_1', type: 'audio', config_json: GOAL_CFG, published: 1, created_at: T0 },
    [{ id: 'sub_1', attempt_num: 1, overall_pct: 15, submitted_at: T0, practice_json: '{"practiceGoal":{"practicedSec":90,"goalSec":600}}' }],
    [], T0,
  );
  const s0 = sum.latestSubmission || {};
  eq([s0.practicedSec, s0.goalSec], [90, 600], 'Student homework list shows practiced and goal seconds');
}

print(`hw-practice-goal-test: ALL ${passed} assertions passed`);
