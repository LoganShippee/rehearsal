// Weekly leaderboards, class points bank, shop prices and the classroom (tools/hw-worker/src/leaderboard.js,
// classroom.js, classroom-catalog.js). Runs under macOS JavaScriptCore with a small fake database; the real SQL
// (partial unique index, no-overspend buy) is checked against SQLite by tests/hw-leaderboard-test.py.
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/hw-leaderboard-test.mjs

let passed = 0;
function check(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
  passed++;
}
const eq = (a, b, msg) => check(JSON.stringify(a) === JSON.stringify(b), `${msg} (expected ${JSON.stringify(b)}, got ${JSON.stringify(a)})`);

globalThis.TextEncoder ||= class { encode(s = '') { return Uint8Array.from(String(s), ch => ch.charCodeAt(0) & 0xff); } };
// JavaScriptCore has no fetch classes; these stand-ins cover what the handlers touch.
globalThis.Request ||= class {
  constructor(url, init = {}) { this.url = url; this.method = init.method || 'GET'; this._body = init.body || ''; this.headers = { get: () => '' }; }
  async text() { return this._body; }
};
globalThis.Response ||= class {
  constructor(body, init = {}) { this._body = body; this.status = init.status || 200; this.headers = { get: () => '' }; }
  async text() { return String(this._body); }
};
const lb = await import('../tools/hw-worker/src/leaderboard.js');
const cr = await import('../tools/hw-worker/src/classroom.js');
const cat = await import('../tools/hw-worker/src/classroom-catalog.js');

// ---------- Week window (Monday to Sunday, in the class time zone)
const TZ = 'America/Chicago';
const at = (iso) => Date.parse(iso);
{
  // Wed 2026-03-04 15:00 CST = 21:00Z
  const w = lb.weekWindow(at('2026-03-04T21:00:00Z'), TZ);
  eq([w.startYmd, w.endYmd], ['2026-03-02', '2026-03-08'], 'Week is Monday 2 to Sunday 8');
  eq(new Date(w.startMs).toISOString(), '2026-03-02T06:00:00.000Z', 'Week starts Monday 00:00 Chicago (CST)');
  // DST began Sunday 2026-03-08 at 2am, so the next Monday starts at 05:00Z, not 06:00Z
  eq(new Date(w.endMs).toISOString(), '2026-03-09T05:00:00.000Z', 'Week ends at next Monday 00:00 even across daylight saving');
  // Sunday 23:30 local is still that week; Monday 00:10 local is the next
  const sun = lb.weekWindow(at('2026-03-09T04:30:00Z'), TZ);   // Sunday 2026-03-08 23:30 CDT
  eq(sun.startYmd, '2026-03-02', 'Sunday 11:30pm belongs to the week that is ending');
  const mon = lb.weekWindow(at('2026-03-09T05:10:00Z'), TZ);   // Monday 00:10 CDT
  eq(mon.startYmd, '2026-03-09', 'Monday just after midnight starts a new week');
  eq(lb.localYmd(at('2026-03-09T04:59:00Z'), TZ), '2026-03-08', 'localYmd uses the class zone, not UTC');
  eq(lb.isValidTimeZone('Not/AZone'), false, 'Bad zone rejected');
  eq(lb.isValidTimeZone('America/Denver'), true, 'Good zone accepted');
}

// ---------- Names: first name + last initial only
eq(lb.boardName('Maya Chen'), 'Maya C.', 'First name and last initial');
eq(lb.boardName('Chen, Maya'), 'Maya C.', 'Last, First is flipped');
eq(lb.boardName('Prince'), 'Prince', 'One name stays as is');
eq(lb.boardName('  '), 'Student', 'Blank name has a fallback');
check(!/Chen$/.test(lb.boardName('Maya Rose Chen')), 'Full last name never shown');

// ---------- Points and boards
const win = lb.weekWindow(at('2026-03-04T21:00:00Z'), TZ);
const min = n => n * 60;
const act = (student_id, tool, iso, minutes, opens = 1) => ({ student_id, tool, started_at: at(iso), duration_sec: min(minutes), opens });
const rows = [
  act('a', 'sight_reading', '2026-03-02T20:00:00Z', 90),                   // Mon: 90 min, capped at 60
  act('a', 'band_scales', '2026-03-03T20:00:00Z', 20),                     // Tue
  act('b', 'rhythm_rush', '2026-03-02T20:00:00Z', 5, 50),                  // 50 rounds, capped at 30
  act('b', 'rhythm_rush', '2026-03-03T20:00:00Z', 5, 4),
  act('c', 'band_scales', '2026-03-03T20:00:00Z', 30),                     // this week 30
  act('c', 'band_scales', '2026-02-24T20:00:00Z', 10),                     // last week 10
  act('d', 'band_scales', '2026-03-03T20:00:00Z', 15),                     // new this week, none last week
];
const turn = [
  { student_id: 'a', key: 'asg1', submitted_at: at('2026-03-03T18:00:00Z'), due_at: at('2026-03-04T06:00:00Z') },   // on time
  { student_id: 'b', key: 'asg1', submitted_at: at('2026-03-05T18:00:00Z'), due_at: at('2026-03-04T06:00:00Z') },   // late
  { student_id: 'c', key: 'ws1', submitted_at: at('2026-03-03T18:00:00Z'), due_at: null },                         // no due date
];
const stats = lb.dailyStats(rows, turn, TZ);
const people = ['a', 'b', 'c', 'd'].map(id => ({ id, name: `${id.toUpperCase()}lex Smith` }));
const pts = lb.weeklyPoints(stats, people.map(p => p.id), win, TZ);
eq(pts.practice.get('a'), 60 + 20, 'Practice minutes capped at 60 a day');
eq(pts.sight.get('a'), 60, 'Sight reading counts only that tool and is capped');
eq(pts.games.get('b'), 30 + 4, 'Game rounds are capped per day and count rounds, not scores');
eq(pts.consistency.get('a'), 2, 'Consistency counts days practiced');
check(!('homework' in pts) && !('improved' in pts), 'Homework and Most improved are not boards');

{
  const many = Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, name: `Kid${i} Z` }));
  const points = new Map(many.map((p, i) => [p.id, i * 10]));         // s0 has 0 points
  const b = lb.shapeBoard({ key: 'practice', label: 'Practice time', unit: 'min' }, points, many, { showFull: true, meId: 's2' });
  eq(b.top.map(r => r.points), [80, 70, 60, 50, 40], 'Top 5 by points');
  eq(b.top.length, 5, 'Exactly 5 on top');
  eq(b.others.map(r => r.name), ['Kid0 Z.', 'Kid1 Z.', 'Kid2 Z.', 'Kid3 Z.'], 'Others listed alphabetically, not ranked');
  check(b.others.every(r => !('rank' in r)), 'No rank numbers below 5th');
  check(b.others.find(r => r.name === 'Kid2 Z.').isMe === true, 'Own row is flagged');
  eq(b.me, { name: 'Kid2 Z.', points: 20 }, 'me is returned');
  const small = lb.shapeBoard({ key: 'practice', label: 'x', unit: 'min' }, points, many, { showFull: false, meId: 's2' });
  eq(small.others, [], 'Full list off sends no one below the top 5');
  eq(small.me.points, 20, 'A student still sees their own points');
  const none = lb.shapeBoard({ key: 'practice', label: 'x', unit: 'min' }, new Map(), many, { showFull: true, meId: null });
  eq(none.top, [], 'Nobody with zero points is ranked');
  check(!JSON.stringify(b).includes('"id"'), 'Student ids are never sent');
}

// ---------- Earning: one row per student, day and category
{
  const through = '2026-03-03', from = '2026-02-01';
  const first = lb.earnRowsFor('cls', stats, through, from, 1);
  const again = lb.earnRowsFor('cls', stats, through, from, 999);
  eq(first.map(r => r.id), again.map(r => r.id), 'Same input gives the same row ids');
  check(new Set(first.map(r => r.id)).size === first.length, 'No duplicate earn keys');
  check(first.every(r => r.day <= through), 'Only finished days are earned');
  check(!first.some(r => r.day === '2026-03-04'), 'Today is never earned early');
  eq(first.find(r => r.studentId === 'a' && r.day === '2026-03-02' && r.category === 'practice').points, 60, 'Earn uses the capped minutes');
  eq(first.find(r => r.studentId === 'b' && r.day === '2026-03-02' && r.category === 'games').points, 20, 'Game earnings capped');
}

// ---------- Fake database for the handlers
function makeEnv({ now, students, activity, subs = [], wsubs = [], cls = {}, ledger = new Map(), items = [] }) {
  const sql = [];
  const klass = { id: 'cls1', teacher_id: 't1', timezone: TZ, leaderboard_enabled: 1, leaderboard_full: 1, ...cls };
  const run = (text, args) => {
    sql.push(text);
    if (/FROM classes WHERE id = \? AND teacher_id/.test(text)) return { first: klass };
    if (/FROM classes WHERE id = \?/.test(text)) return { first: klass };
    if (/SELECT 1 AS ok FROM class_points_ledger WHERE id = \?/.test(text)) return { first: ledger.has(args[0]) ? { ok: 1 } : null };
    if (/_caughtup/.test(text)) {   // the zero-point "caught up through this day" marker, written last
      if (!ledger.has(args[0])) ledger.set(args[0], { id: args[0], class_id: args[1], kind: 'earn', student_id: null, day: args[2], category: '_caughtup', points: 0 });
      return { run: true };
    }
    if (/FROM students/.test(text)) return { all: students.map(s => ({ id: s.id, display_name: s.name, leaderboard_hidden: s.hidden ? 1 : 0 })) };
    if (/FROM student_activity/.test(text)) return { all: activity };
    if (/FROM submissions/.test(text)) return { all: subs };
    if (/FROM worksheet_submissions/.test(text)) return { all: wsubs };
    if (/INSERT OR IGNORE INTO class_points_ledger/.test(text)) {
      const [id, class_id, student_id, day, category, points] = args;
      if (!ledger.has(id)) ledger.set(id, { id, class_id, kind: 'earn', student_id, day, category, points });
      return { run: true };
    }
    if (/SUM\(points\)/.test(text) && /AS balance/.test(text)) {
      let b = 0, e = 0;
      for (const r of ledger.values()) { b += r.points; if (r.kind === 'earn') e += r.points; }
      return { first: { balance: b, earned: e } };
    }
    if (/FROM classroom_items/.test(text)) return { all: items };
    return { all: [], first: null };
  };
  const mk = (text) => {
    let args = [];
    const st = {
      bind: (...a) => { args = a; return st; },
      all: async () => ({ results: run(text, args).all || [] }),
      first: async () => run(text, args).first ?? null,
      run: async () => { run(text, args); return { meta: { changes: 1 } }; },
      _exec: () => run(text, args),
    };
    return st;
  };
  return {
    sql, ledger,
    __now: () => now,
    DB: { prepare: mk, batch: async list => list.map(s => { s._exec(); return { meta: { changes: 1 } }; }) },
  };
}

const students = [
  { id: 'a', name: 'Alex Smith' }, { id: 'b', name: 'Bea Jones' }, { id: 'c', name: 'Cy Park' }, { id: 'd', name: 'Di Wu', hidden: true },
];
const subRows = [{ student_id: 'a', key: 'asg1', submitted_at: at('2026-03-03T18:00:00Z'), due_at: null }];
const NOW = at('2026-03-04T21:00:00Z');
const jsonOf = async res => JSON.parse(await res.text());

{
  const env = makeEnv({ now: NOW, students, activity: rows, subs: subRows });
  // first load records the finished days; second load adds nothing more
  const earned1 = await lb.ensureEarned(env, 'cls1', TZ, NOW);
  check(earned1 > 0, 'First load records finished days');
  const count1 = env.ledger.size;
  await lb.ensureEarned(env, 'cls1', TZ, NOW);
  await lb.ensureEarned(env, 'cls1', TZ, NOW + 1000);
  eq(env.ledger.size, count1, 'Retries cannot double-award');
  check([...env.ledger.keys()].every(k => k.startsWith('earn:cls1:')), 'Earn ids are built from class, student, day and category');
  const before = env.ledger.size;
  env.ledger.clear();
  for (let i = 0; i < 2; i++) await lb.ensureEarned(env, 'cls1', TZ, NOW);
  eq(env.ledger.size, before, 'Rebuilding from nothing lands on the same rows');
}

{
  const env = makeEnv({ now: NOW, students, activity: rows, subs: subRows });
  const req = new Request('https://x.test/api/classes/cls1/leaderboard');
  const res = await lb.handleClassLeaderboard(req, env, { teacher: { id: 't1' } }, 'cls1');
  const body = await jsonOf(res);
  eq(body.boards.map(b => b.key), ['practice', 'sight', 'games', 'consistency'], 'Four boards');
  eq([body.weekStart, body.weekEnd], ['2026-03-02', '2026-03-08'], 'Week range reported');
  check(!JSON.stringify(body.boards).includes('Di W'), 'A hidden student is left off every board');
  check(body.students.some(s => s.name === 'Di W.' && s.hidden), 'Teacher still sees the hidden student to un-hide');
  const text = JSON.stringify(body);
  check(!/pct|grade|score|Smith|Jones/i.test(text), 'Response has no grades, scores or full last names');
  check(env.sql.every(q => !/pct|score_pct|teacher_override|results_json|overall/i.test(q)), 'The server never even reads grade columns');
}

{
  const env = makeEnv({ now: NOW, students, activity: rows, subs: subRows, cls: { leaderboard_enabled: 0 } });
  const res = await lb.handleStudentLeaderboard(new Request('https://x.test/api/student/leaderboard'), env, { student: { class_id: 'cls1', student_id: 'a' } });
  const body = await jsonOf(res);
  eq([body.enabled, body.boards.length], [false, 0], 'Switch off: students get nothing');
  const env2 = makeEnv({ now: NOW, students, activity: rows, subs: subRows, cls: { leaderboard_full: 0 } });
  const body2 = await jsonOf(await lb.handleStudentLeaderboard(new Request('https://x.test/api/student/leaderboard'), env2, { student: { class_id: 'cls1', student_id: 'c' } }));
  check(body2.boards.every(b => b.others.length === 0), 'Full list off: no one below the top 5');
  check(body2.boards.find(b => b.key === 'practice').me.name === 'Cy P.', 'A student still sees their own row');
}

// ---------- Shop prices scale with roster size; the catalog is the same on the browser side
{
  const poster = cat.CATALOG.find(c => c.itemId === 'poster-notes');
  eq(cat.itemPrice(poster.base, 12), poster.base * 12, 'Price = base x students');
  check(cat.itemPrice(poster.base, 35) > cat.itemPrice(poster.base, 12), 'Bigger class pays more');
  eq(cat.itemPrice(poster.base, 1), poster.base * cat.MIN_PRICE_STUDENTS, 'Tiny classes pay for a minimum roster');
  check(new Set(cat.CATALOG.map(c => c.itemId)).size === cat.CATALOG.length, 'Item ids are unique');
  globalThis.window = globalThis;
  await import('../web/hw-classroom-catalog.js');
  eq(globalThis.HW_CLASSROOM_CATALOG.map(c => [c.itemId, c.name, c.base, c.art, c.zone, c.size]),
    cat.CATALOG.map(c => [c.itemId, c.name, c.base, c.art, c.zone, c.size]), 'Browser catalog matches the server catalog');
}

// ---------- Classroom: balance is the sum of the ledger; students cannot buy or place
{
  const ledger = new Map([
    ['e1', { id: 'e1', kind: 'earn', points: 500 }],
    ['s1', { id: 's1', kind: 'spend', points: -120 }],
  ]);
  const items = [
    { id: 'i1', item_id: 'plant', x: 0.2, y: 0.8, placed: 1 },
    { id: 'i2', item_id: 'rug', x: 0.5, y: 0.5, placed: 0 },
    { id: 'i3', item_id: 'not-in-shop', x: 0.5, y: 0.5, placed: 1 },
  ];
  const env = makeEnv({ now: NOW, students, activity: [], ledger, items });
  const body = await jsonOf(await cr.handleClassClassroom(new Request('https://x.test/c'), env, { teacher: { id: 't1' } }, 'cls1'));
  eq([body.balance, body.earnedTotal], [380, 500], 'Balance = earned - spent; earned total ignores spending');
  eq(body.items, [{ id: 'i1', itemId: 'plant', x: 0.2, y: 0.8 }], 'Placed items (unknown ones skipped)');
  eq(body.storage, [{ id: 'i2', itemId: 'rug' }], 'Unplaced items are in storage');
  eq(body.catalog.find(c => c.itemId === 'plant').price, cat.itemPrice(20, 4), 'Catalog prices follow the roster size');
  const stu = await jsonOf(await cr.handleStudentClassroom(new Request('https://x.test/s'), env, { student: { class_id: 'cls1', student_id: 'a' } }));
  eq(stu.canEdit, false, 'Students can only look');
  // students have no buy/place routes at all
  const none = cr.routeBoardAndClassroom(new Request('https://x.test/api/student/classroom/buy', { method: 'POST' }), env, 'POST', '/api/student/classroom/buy', {}, x => x);
  eq(none, null, 'No student buy route');
}

// ---------- Fixes: homework points once per assignment, a half-finished run is finished later, the teacher's own order
{
  const turn = (student_id, key, iso, due = null) => ({ student_id, key, submitted_at: at(iso), due_at: due });
  const stats = lb.dailyStats([], [turn('a', 'asg1', '2026-03-03T18:00:00Z'), turn('a', 'asg1', '2026-03-02T18:00:00Z'), turn('a', 'asg2', '2026-03-03T19:00:00Z')], TZ);
  eq([...stats.get('a')].map(([d, r]) => [d, r.onTime.size]), [['2026-03-02', 1], ['2026-03-03', 1]],
    'An assignment counts once, on the first day it was turned in on time (not again when turned in again)');
}
{
  const env = makeEnv({ now: NOW, students, activity: rows, subs: subRows });
  const realBatch = env.DB.batch;
  let fail = true;
  env.DB.batch = async list => { if (fail) throw new Error('database hiccup'); return realBatch(list); };
  let threw = false;
  try { await lb.ensureEarned(env, 'cls1', TZ, NOW); } catch { threw = true; }
  check(threw && ![...env.ledger.keys()].some(k => k.endsWith('_caughtup')), 'A failed batch leaves no "caught up" marker');
  fail = false;
  check(await lb.ensureEarned(env, 'cls1', TZ, NOW) > 0, 'The next run finishes the days that were missed');
  check([...env.ledger.keys()].some(k => k.endsWith('_caughtup')), 'The marker is written once every batch went in');
  eq(await lb.ensureEarned(env, 'cls1', TZ, NOW + 1000), 0, 'And after that it is caught up');
  // A session that began just before midnight may still be growing: that day is not added until it has settled
  const early = at('2026-03-05T05:30:00Z');   // 11:30pm Chicago on the 4th is 05:30Z on the 5th; 12:30am Chicago on the 5th
  const env2 = makeEnv({ now: early, students, activity: rows, subs: subRows });
  await lb.ensureEarned(env2, 'cls1', TZ, early);
  check([...env2.ledger.values()].every(r => r.day < '2026-03-04'), 'Yesterday is held back until about 4am, so a late session is not cut off');
}
{
  const people = [{ id: 'x', name: 'Zed Adams' }, { id: 'y', name: 'Amy Brown' }, { id: 'z', name: 'Bo Clark' }];
  const board = lb.shapeBoard(lb.BOARDS[0], new Map([['z', 5], ['x', 5]]), people, { showFull: true, meId: null });
  eq(board.top.map(r => r.name), ['Zed A.', 'Bo C.'], 'Tied points keep the teacher\'s own order');
  eq(board.others.map(r => r.name), ['Amy B.'], 'The unranked list keeps the teacher\'s order too');
}
{
  const ledger = new Map([['e1', { id: 'e1', kind: 'earn', points: 500 }]]);
  const env = makeEnv({ now: NOW, students, activity: [], ledger });
  const asTeacher = async plan => jsonOf(await cr.handleClassClassroom(new Request('https://x.test/c'), env, { teacher: { id: 't1', plan_status: plan, trial_ends_at: NOW + 864e5 * 5 } }, 'cls1'));
  eq((await asTeacher('active')).canEdit, true, 'A teacher on a paid plan can edit the classroom');
  eq((await asTeacher('expired')).canEdit, false, 'A read-only teacher is not offered edits');
}

(typeof print === 'function' ? print : console.log)(`hw-leaderboard-test: ALL ${passed} assertions passed`);
