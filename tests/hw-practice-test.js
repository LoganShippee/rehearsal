// Homework practice (made-up students): starting and leaving it must never touch the teacher's real sign-in,
// server choice or offline gradebook copy.
// usage: jsc tests/hw-practice-test.js -- web/hw-teacher-demo-ws.js web/hw-teacher-demo.js web/hw-teacher-api.js hw-practice-test
const LABEL = arguments[arguments.length - 1];
var window = this;
function makeStore() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
    keys: () => [...m.keys()],
  };
}
var localStorage = makeStore(), sessionStorage = makeStore();
var navigator = { onLine: false };   // practice must work with no internet
var events = [];
function Event(type) { this.type = type; }
window.dispatchEvent = e => events.push(e.type);
for (let i = 0; i < arguments.length - 1; i++) load(arguments[i]);
print('==== ' + LABEL);

let passed = 0, failed = 0;
function check(cond, msg) { if (cond) passed++; else { failed++; print('FAIL: ' + msg); } }

const api = window.HW_TEACHER_API;
const REAL = 'tok_real_teacher_123';
const realCache = JSON.stringify({ updatedAt: 1, classes: [{ id: 'c1', name: 'Real Choir' }] });
localStorage.setItem('rehearsal-hw-api', 'https://rehearsal-hw-staging.example.dev');
localStorage.setItem('rehearsal-hw-teacher-token', REAL);
localStorage.setItem('rehearsal-hw-teacher-cache-v1', realCache);
const before = () => ({
  api: localStorage.getItem('rehearsal-hw-api'),
  tok: localStorage.getItem('rehearsal-hw-teacher-token'),
  cache: localStorage.getItem('rehearsal-hw-teacher-cache-v1'),
});
const start = JSON.stringify(before());

check(!api.isPractice(), 'not practicing at first');
check(api.getToken() === REAL, 'real token before practice');

let finished = false;
(async () => {
  const r = api.enterPractice();
  check(r && r.ok, 'practice starts');
  check(api.isPractice() && api.isDemoMode(), 'practice uses the made-up data on this device');
  check(api.getToken() !== REAL && /^demo_/.test(api.getToken()), 'practice has its own sign-in');
  check(api.getAccountToken() === REAL, 'real sign-in still there while practicing');
  check(!api.isOffline(), 'practice works with no internet');
  check(events.includes('hw-practice-change'), 'others are told practice started');

  const me = await api.getMe();
  check(me && me.ok, 'signed in to practice: ' + JSON.stringify(me && me.error));
  const cls = await api.listClasses(false);
  check(cls && cls.ok && cls.classes.length > 0, 'practice has made-up classes');
  check(!cls.classes.some(c => c.name === 'Real Choir'), 'practice does not show the real class copy');

  // Things that would sign a teacher out must only touch practice.
  api.setApiBase('');
  api.clearSession();
  check(api.getToken() === '', 'practice sign-out clears only practice');
  check(JSON.stringify(before()) === start, 'real token, server and copy untouched while practicing');

  api.leavePractice();
  check(!api.isPractice(), 'practice ended');
  check(api.getToken() === REAL, 'real sign-in back after leaving');
  check(api.getApiBase() === 'https://rehearsal-hw-staging.example.dev', 'same server after leaving');
  check(JSON.stringify(before()) === start, 'real storage the same as before practice');
  check(!sessionStorage.keys().some(k => /practice/.test(k)), 'nothing from practice left behind');

  // Starting again is fresh, and still leaves the real sign-in alone.
  api.enterPractice();
  check(api.isPractice() && api.getAccountToken() === REAL, 'second practice keeps the real sign-in');
  api.leavePractice();

  finished = true;
})().catch(e => { failed++; print('FAIL: ' + e); });

// jsc ignores a failure inside a promise, so finish the async steps here and fail out loud.
drainMicrotasks();
if (!finished) { failed++; print('FAIL: async steps did not finish'); }
print(`${passed} passed, ${failed} failed`);
if (failed) throw new Error(failed + ' failed');
