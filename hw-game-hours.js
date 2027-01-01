'use strict';
/* Student homework page: the teacher's game hours (Rhythm Rush, Solfege Rocket).
   class.gameHours is null (any time), { mode: 'off' }, or { mode: 'times', days (0 = Sun), from, to, tz }.
   Times follow the teacher's time zone. The games are static pages, so this page is what keeps them closed:
   the buttons say when games open, and a game left open closes when time is up.
   Uses hw-student.js / hw-shim.js helpers ($, toast, HW_STATE, HW_API, hwCleanupMediaAndMic). */

const HW_GAME_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HW_GAME_FRAMES = '#hw-rush-frame, #hw-rocket-frame';

// Day of week and minutes since midnight on the teacher's clock (falls back to this device's clock).
function hwGameClock(date, tz) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
    const get = type => parts.find(p => p.type === type)?.value;
    const day = HW_GAME_DAYS.indexOf(get('weekday'));
    if (day >= 0) return { day, min: (Number(get('hour')) % 24) * 60 + Number(get('minute')) };
  } catch {}
  return { day: date.getDay(), min: date.getHours() * 60 + date.getMinutes() };
}

function hwGameMinutes(hhmm) {
  const m = /^(\d\d):(\d\d)$/.exec(hhmm || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

// Pure check, so it is easy to reason about: are games open at this moment?
function hwGamesOpenAt(gh, date) {
  if (!gh || (gh.mode !== 'off' && gh.mode !== 'times')) return true;
  if (gh.mode === 'off') return false;
  const from = hwGameMinutes(gh.from), to = hwGameMinutes(gh.to);
  const days = Array.isArray(gh.days) ? gh.days : [];
  if (from === null || to === null || !days.length) return true;   // unreadable hours never lock students out
  const { day, min } = hwGameClock(date, gh.tz);
  if (from === to) return days.includes(day);                       // same start and end: all day
  if (from < to) return days.includes(day) && min >= from && min < to;
  // past midnight: the evening part belongs to today, the early-morning part to yesterday's setting
  return (days.includes(day) && min >= from) || (days.includes((day + 6) % 7) && min < to);
}

function hwGameTimeLabel(hhmm) {
  const m = hwGameMinutes(hhmm);
  if (m === null) return '';
  const h = Math.floor(m / 60), mm = String(m % 60).padStart(2, '0');
  return `${h % 12 || 12}:${mm} ${h < 12 ? 'AM' : 'PM'}`;
}

// "Mon–Fri", "Mon, Wed, Fri", "every day"
function hwGameDaysLabel(days) {
  const set = [...new Set(days)].sort((a, b) => a - b);
  if (set.length === 7) return 'every day';
  const runs = [];
  for (const d of set) {
    const last = runs[runs.length - 1];
    if (last && d === last[1] + 1) last[1] = d; else runs.push([d, d]);
  }
  return runs.map(([a, b]) => b - a >= 2 ? `${HW_GAME_DAYS[a]}–${HW_GAME_DAYS[b]}` : (a === b ? HW_GAME_DAYS[a] : `${HW_GAME_DAYS[a]}, ${HW_GAME_DAYS[b]}`)).join(', ');
}

// Plain words for a closed game: what the teacher set.
function hwGamesClosedMsg(gh) {
  if (!gh || gh.mode === 'off') return 'Your teacher turned games off for now.';
  const days = hwGameDaysLabel(gh.days || []);
  const when = gh.from === gh.to ? days : `${days}, ${hwGameTimeLabel(gh.from)} to ${hwGameTimeLabel(gh.to)}`;
  return `Games are open ${when}.`;
}

function hwGameHours() {
  return HW_STATE.session?.class?.gameHours || null;
}

function hwGamesOpenNow() {
  return hwGamesOpenAt(hwGameHours(), new Date());
}

// Shows each game button as open or closed (with when it opens).
function hwDecorateGameButtons() {
  const open = hwGamesOpenNow();
  const note = open ? '' : hwGamesClosedMsg(hwGameHours());
  document.querySelectorAll('#hw-practice-rush, #hw-practice-rocket').forEach(btn => {
    btn.classList.toggle('is-closed', !open);
    btn.setAttribute('aria-disabled', open ? 'false' : 'true');
    let sub = btn.querySelector('.hw-practice-note');
    if (!open && !sub) { sub = document.createElement('span'); sub.className = 'hw-practice-note'; btn.appendChild(sub); }
    if (sub) { sub.textContent = note; sub.hidden = open; }
  });
}

// The teacher may have changed the hours since this page loaded: ask the server again (at most every 2 minutes).
let hwGameHoursCheckedAt = 0;
async function hwRefreshGameHours() {
  if (!HW_STATE.session || Date.now() - hwGameHoursCheckedAt < 120000) return;
  hwGameHoursCheckedAt = Date.now();
  const session = HW_STATE.session;
  try {
    // a slow school network must not leave the game button doing nothing: give up after 3 seconds
    const ask = session.guest ? HW_API.getGuestMe() : HW_API.getMe();
    const res = await Promise.race([ask, new Promise(r => setTimeout(() => r(null), 3000))]);
    if (res?.ok && res.class && HW_STATE.session === session) session.class.gameHours = res.class.gameHours ?? null;
  } catch {}
}

// Called by the game buttons. Resolves true when the game may open.
async function hwGamesGate() {
  await hwRefreshGameHours();
  hwDecorateGameButtons();
  if (hwGamesOpenNow()) return true;
  toast(hwGamesClosedMsg(hwGameHours()), 4200);
  return false;
}

// A game left open past the end time (or after the teacher turns games off) closes.
// The iframe goes, so any mic or sound stops with it.
async function hwCloseGameIfOver() {
  // Ask the server only while a signed-in student is looking at a game. Guests skip this: their check renews
  // their sign-in, which must not happen behind their back (say, just after "Sign in for homework").
  if (document.querySelector(HW_GAME_FRAMES) && HW_STATE.view === 'runner' && !HW_STATE.session?.guest) await hwRefreshGameHours();
  hwDecorateGameButtons();
  if (!document.querySelector(HW_GAME_FRAMES) || hwGamesOpenNow()) return;
  try { hwCleanupMediaAndMic(); } catch {}
  const body = $('#hw-runner-body');
  if (!body) return;
  body.innerHTML = `
    <div class="hw-card hw-games-over">
      <h3>Game time is over</h3>
      <p class="hw-submeta"></p>
    </div>`;
  body.querySelector('.hw-submeta').textContent = hwGamesClosedMsg(hwGameHours());
}

setInterval(hwCloseGameIfOver, 30000);
