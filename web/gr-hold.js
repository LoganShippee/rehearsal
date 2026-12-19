// Hold long notes (experiment, Rehearsal Test app only, off until turned on in the dev menu): in a Tap
// take, a half note, dotted quarter or longer must be held down, not just tapped. The press is graded
// as before; the release only has to come close to the note's end.
// The key may come up any time in the second half of the note's last beat (never less than 0.2 s,
// the time it takes to lift a finger): students naturally let go "on 2" of a half note, and that
// counts. Letting go on beat 1 of a half note, or beat 3 of a whole note, is short (Logan's call,
// 2026-12-18; a fixed 0.2 s felt finicky on half and whole notes). Holding too long can't happen:
// the key has to come up before the next press, and the press is what times the next note.
// grade.js is not changed: grAnalyze is wrapped here, so the final report and the live colors
// (gr-live.js) both use it. Loaded before grade.js, so its key-up listener runs before grade.js's.
const GR_HOLD_LIFT = 0.2;    // the least time (seconds) before the written end that the key may come up
const GR_HOLD_MIN_Q = 1.5;   // notes this long (in quarter notes) or longer must be held

// Marks long notes let go too early in a tap result (res from grAnalyze, ups = key-up times, end = the
// take's end, or "now" while live). A short note turns orange like a slightly late one and gets half
// rhythm credit; n.short says how long it was held, in beats. A note still held is not judged yet.
function grHoldApply(res, exp, ups, end, beatSec) {
  if (!res?.notes || !ups || res.input !== 'tap') return res;
  const { q, T0 } = res, off = res.offsetSec || 0, lift = Math.max(GR_HOLD_LIFT, 0.5 * beatSec);
  let changed = false;
  res.notes.forEach((n, i) => {
    const e = exp[i];
    if (!e || !n.match || !(e.len >= GR_HOLD_MIN_Q - 1e-6)) return;
    const press = n.match.t, need = T0 + (e.t + e.len) * q + off - lift;
    const up = ups.find(u => u > press);
    if (up == null || up >= need) return;   // held long enough, or still held
    n.short = { held: (up - press) / beatSec, of: e.len * q / beatSec };
    if (n.status === 'ok') { n.status = 'timing'; n.shortOnly = true; }
    changed = true;
  });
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
        grHoldApply(res, exp, H.ups, end, GR.meta?.beatSec || q);
      return res;
    };
  });
  window.grHoldToggle = () => {
    const now = localStorage.getItem('rehearsal-gr-hold') === 'on' ? 'off' : 'on';
    localStorage.setItem('rehearsal-gr-hold', now);
    return now === 'on';
  };
})();
