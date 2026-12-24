// Hold long notes (experiment, Rehearsal Test app only, off until turned on in the dev menu): in a Tap
// take, a half note, dotted quarter or longer must be held down, not just tapped. The press is graded
// as before; the release only has to come close to the note's end.
// The key may come up any time in the note's last beat, plus a little slack (GR_HOLD_SLACK) for a lift
// right on that beat: students naturally let go "on 2" of a half note, and that counts. Letting go
// during beat 1 of a half note, or beat 3 of a whole note, is short (Logan's call, 2026-12-18; a fixed
// 0.2 s, then the last half beat, both felt unforgiving). A dotted quarter must be held at least 0.6 of
// a beat, so it isn't just tapped. Holding into the next note can't
// happen (the key has to come up before the next press), but holding into a rest is marked on the rest.
// grade.js is not changed: grAnalyze is wrapped here, so the final report and the live colors
// (gr-live.js) both use it. Loaded before grade.js, so its key-up listener runs before grade.js's.
const GR_HOLD_LIFT = 0.2;    // the least time (seconds) before the written end that the key may come up
const GR_HOLD_SLACK = 0.12;  // seconds before the last beat that still count as letting go on it
const GR_HOLD_MIN_Q = 1.5;   // notes this long (in quarter notes) or longer must be held

// Holding the key past a note's end into the rest after it is wrong too (Logan's call, 2026-12-18): the
// rest turns orange like a rest tapped during, and the note before keeps its own color but gets half
// rhythm credit (once, even if it was also tapped in). A key-up after the rest starts still counts for
// half a beat (at least 0.25 s), but never more than half the rest (a quarter beat felt too strict:
// natural lifts on the rest's beat were marked, 2026-12-19). Adds each rest held into
// to res.restHits with held: true. A note still held while live is judged once it passes that point.
function grHoldIntoRests(res, exp, ups, end, beatSec, rests) {
  if (!rests?.length) return false;
  const { q, T0 } = res, off = res.offsetSec || 0;
  res.restHits ||= [];
  let changed = false;
  for (const r of rests.slice().sort((a, b) => a.t - b.t)) {
    let i = -1; exp.forEach((e, k) => { if (e.t < r.t) i = k; });
    const n = res.notes[i];
    // one hold is one slip: only the first rest after a note (rests in a row), and not a rest already tapped in
    if (!n?.match || res.restHits.some(h => h.t === r.t || (h.held && h.i === i))) continue;
    // presses usually come a little early and the offset follows them, but a key-up isn't anticipated:
    // students let go on hearing the rest's beat, so an early offset must not pull this point earlier
    const late = T0 + r.t * q + Math.max(0, off) + Math.min(Math.max(0.25, 0.5 * beatSec), 0.5 * r.len * q);
    const up = ups.find(u => u > n.match.t);
    if ((up ?? end) <= late) continue;   // let go in time (or, live, not yet past that point)
    res.restHits.push({ bar: n.bar, ...r, i, held: true });
    if (n.status === 'ok' || n.status === 'pitch') { n.status = 'timing'; n.restOnly = true; }
    changed = true;
  }
  return changed;
}

// Marks long notes let go too early in a tap result (res from grAnalyze, ups = key-up times, end = the
// take's end, or "now" while live), and rests held into (above). A short note turns orange like a
// slightly late one and gets half rhythm credit; n.short says how long it was held, in beats. A note
// still held is not judged yet.
function grHoldApply(res, exp, ups, end, beatSec, rests) {
  if (!res?.notes || !ups || res.input !== 'tap') return res;
  const { q, T0 } = res, off = res.offsetSec || 0;
  let changed = false;
  res.notes.forEach((n, i) => {
    const e = exp[i];
    if (!e || !n.match || !(e.len >= GR_HOLD_MIN_Q - 1e-6)) return;
    const lift = Math.max(GR_HOLD_LIFT, Math.min(beatSec + GR_HOLD_SLACK, e.len * q - 0.6 * beatSec));
    const press = n.match.t, need = T0 + (e.t + e.len) * q + off - lift;
    const up = ups.find(u => u > press);
    if (up == null || up >= need) return;   // held long enough, or still held
    n.short = { held: (up - press) / beatSec, of: e.len * q / beatSec };
    if (n.status === 'ok') { n.status = 'timing'; n.shortOnly = true; }
    changed = true;
  });
  if (grHoldIntoRests(res, exp, ups, end, beatSec, rests)) changed = true;
  if (changed) {
    const N = res.notes.length || 1;
    res.rhythmPct = Math.round(100 * (res.notes.filter(n => n.status === 'ok' || n.status === 'pitch').length
      + 0.5 * res.notes.filter(n => n.status === 'timing').length) / N);
  }
  return res;
}

if (typeof window !== 'undefined' && window.addEventListener && typeof location !== 'undefined') (function () {
  const on = () => (window.HW_AUTO_SIGNIN || new URLSearchParams(location.search).get('dev') === '1')
    && localStorage.getItem('rehearsal-gr-hold') === 'on';
  // key-up times for the Tap take running now (a new take has a new GR.taps list)
  let H = { taps: null, ups: [] };
  const record = e => {
    if (typeof GR === 'undefined' || !GR.on || GR.input !== 'tap' || !GR.taps || !GR.c || !on()) return;
    if (H.taps !== GR.taps) H = { taps: GR.taps, ups: [] };
    H.ups.push(grTapTime(GR.c, e));
  };
  window.addEventListener('keyup', e => { if (e.code === 'Space') record(e); }, true);
  window.addEventListener('pointerup', record, true);   // the Tap pad (touch or mouse on the music)

  // grAnalyze is defined by grade.js, which loads after this file
  addEventListener('DOMContentLoaded', () => {
    const orig = window.grAnalyze; if (typeof orig !== 'function') return;
    window.grAnalyze = function (frames, exp, q, T0, end, gradePitch, lat, taps, ...rest) {
      const res = orig.call(this, frames, exp, q, T0, end, gradePitch, lat, taps, ...rest);
      // the taps passed in are this take's (the live check passes a copy, so compare the first tap)
      if (taps?.length && H.taps?.length && H.taps[0] === taps[0] && on())
        grHoldApply(res, exp, H.ups, end, GR.meta?.beatSec || q, rest[1]?.rests);
      return res;
    };
  });
  window.grHoldLastUps = () => (on() ? H.ups.slice() : null);   // for grade.js's troubleshooting log
  window.grHoldToggle = () => {
    const now = localStorage.getItem('rehearsal-gr-hold') === 'on' ? 'off' : 'on';
    localStorage.setItem('rehearsal-gr-hold', now);
    return now === 'on';
  };
})();
