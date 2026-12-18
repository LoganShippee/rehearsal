// Live grading feedback (experiment, Rehearsal Test app only): while a Sight Reading take is being
// graded, notes take their report color a moment after they are sung, and singers see a soft line of
// the pitch they are singing on the staff. It only shows; the grade still comes from grStop's full
// check at the end, which then replaces these marks with the normal report.
// The colors come from the same grader (grAnalyze) run on the take so far, so they follow the same rules.
// grade.js is not changed: grStart / grStop are wrapped here, as hw-student.js does.

// A note is checked once it has been sung for a moment (at most 0.7 s, so long notes don't wait
// to their end) plus the singer's delay, and only in order, so the notes before it are checked too.
// The delay is the one the grader has found in this take so far (before that, the sync setting).
// Checking too soon counted the start of the slide into the next note as part of this one.
const GR_LIVE_SETTLE = 0.15;
function grLiveDone(exp, q, T0, now, delay) {
  const est = Math.max(0, Math.min(0.8, delay ?? 0.18));
  let k = 0;
  while (k < exp.length && T0 + exp[k].t * q + Math.min(exp[k].len * q, 0.7) + est + GR_LIVE_SETTLE <= now) k++;
  return k;
}

// One step of the live check; st carries over between steps: { k, taps, off, marks, fresh }.
// Returns true when the marks changed. marks[i] is grNoteMark's 'ok' / 'timing' / 'pitch' / 'missed'
// or null (not shown yet); fresh holds the notes shown for the first time in this step.
// What is held back, because the take so far can't tell yet:
//   - singing shows nothing until three notes are checked (the key and pitch are read from the notes so far)
//   - "missed" waits two more notes (a singer a beat behind looks like a missed note at first)
function grLiveStep(st, frames, exp, q, T0, now, gradePitch, lat, taps, opts, strictness = null) {
  const k = grLiveDone(exp, q, T0, now, st.off ?? lat), nTaps = taps ? taps.length : 0;
  if (!k || (k === st.k && nTaps === st.taps)) return false;
  st.k = k; st.taps = nTaps;
  const part = exp.slice(0, k), last = part[k - 1], upTo = last.t + last.len;
  const res = grAnalyze(frames, part, q, T0, now, gradePitch, lat, taps, strictness, { ...opts, rests: (opts.rests || []).filter(r => r.t < upTo) });
  st.off = res.offsetSec;
  const sing = gradePitch && !taps, was = st.marks || [];
  const marks = res.notes.map((n, i) => {
    const m = grNoteMark(n);
    if (sing && k < Math.min(3, exp.length)) return null;
    return m === 'missed' && i >= k - 2 && k < exp.length ? null : m;
  });
  st.fresh = new Set(marks.map((m, i) => m && !was[i] ? i : -1).filter(i => i >= 0));
  st.marks = marks;
  return true;
}

if (typeof document !== 'undefined' && typeof location !== 'undefined') (function () {
  const on = () => (window.HW_AUTO_SIGNIN || new URLSearchParams(location.search).get('dev') === '1')
    && localStorage.getItem('rehearsal-gr-live') !== 'off';
  if (typeof loadOnce === 'function') loadOnce('gr-live.css');
  const NS = 'http://www.w3.org/2000/svg', MARKS = ['gr-n-ok', 'gr-n-timing', 'gr-n-missed', 'gr-n-pitch', 'gr-live-new'];
  let L = null;   // the take being shown: { host, timer, at, gap, st } (st: grLiveStep's state)

  function start(host) {
    stop();
    if (!on() || !GR.on || GR.host !== host) return;
    L = { host, at: -1, gap: 0.4, st: { k: 0, taps: 0, off: null, marks: [], fresh: new Set() } };
    L.timer = setInterval(tick, 100);
  }
  function stop() {
    if (!L) return;
    clearInterval(L.timer);
    paint(L.host, [], new Set());
    L.host.querySelectorAll('.gr-live').forEach(x => x.remove());
    L = null;
  }

  function tick() {
    if (!L || !GR.on || GR.host !== L.host) return stop();
    const host = L.host, tl = host.__timeline || GR.tl, svg = host.querySelector('.sr-staff svg');
    if (!tl?.geo?.measures?.length || !svg) return;
    const now = GR.c.currentTime, tap = GR.input === 'tap';
    // checked again at most every L.gap seconds (grLiveStep skips the work when nothing new is due)
    if (now - L.at >= L.gap) {
      const t0 = performance.now();
      const ruleOpts = { band: !!GR.meta?.band, flute: GR.meta?.bandInstrument === 'flute', rests: GR.rests || [], writtenKey: !!GR.writtenKey };
      let ran = false;
      try { ran = grLiveStep(L.st, GR.frames, GR.exp, GR.q, GR.T0, now, GR.gradePitch, GR.lat, tap ? GR.taps.slice() : null, ruleOpts); } catch { }
      if (ran) {
        L.at = now;
        if (performance.now() - t0 > 60) L.gap = 1.2;   // a slow computer: check less often so the playhead stays smooth
      }
    }
    paint(host, L.st.marks, L.st.fresh);
    if (GR.gradePitch && !tap) pitchLine(host, tl, svg, now);
  }

  // Colors the checked notes (the same classes as the final marks); notes shown for the first time
  // in the latest check stay pale until the next one, since they may still change.
  function paint(host, marks, fresh) {
    const tl = host.__timeline || GR.tl; if (!tl) return;
    const atk = tl.filter(e => !e.rest && !e.tiedFrom);
    atk.forEach((e, i) => {
      const els = [e.el, document.getElementById(e.el?.getAttribute?.('data-bh') || '')].filter(x => x?.classList);
      const want = marks[i] ? ['gr-n-' + marks[i]].concat(fresh.has(i) ? ['gr-live-new'] : []) : [];
      for (const el of els) for (const c of MARKS) el.classList.toggle(c, want.includes(c));
    });
  }

  // The sung pitch as a line on the staff, measured from the written note sounding at that moment:
  // on the note head when in tune, above it when sharp, below when flat (any octave counts).
  function pitchLine(host, tl, svg, now) {
    let g = svg.querySelector('.gr-live');
    if (!g) { g = document.createElementNS(NS, 'g'); g.setAttribute('class', 'gr-live'); svg.appendChild(g); }
    const M = tl.geo.measures, q = GR.q, off = L.st.off ?? Math.max(0, Math.min(0.45, GR.lat ?? 0.18));
    const notes = tl.filter(e => !e.rest && e.midi != null && e.y != null);
    const exp0 = GR.exp.find(e => e.midi != null), atk0 = tl.find(e => !e.rest && !e.tiedFrom && e.midi != null);
    const shift = exp0 && atk0 ? exp0.midi - atk0.midi : 0;   // the grading voice (tenor, bass…)
    const fold = d => d - 12 * Math.round(d / 12);
    // Without a starting tone any key is fine: the line is then measured in the key being sung
    const pts = [], offs = [];
    const fr = GR.frames;
    for (let i = 0; i < fr.length; i++) {
      if (!(fr[i].f > 0)) continue;
      const pos = (fr[i].t - GR.T0 - off) / q;
      if (pos < 0 || fr[i].t > now) continue;
      const e = notes.find(n => pos >= n.t && pos < n.t + n.len); if (!e) continue;
      const m = M.find(mm => pos >= mm.t0 - 1e-6 && pos < mm.t1 - 1e-6); if (!m) continue;
      const d = fold(69 + 12 * Math.log2(fr[i].f / 440) - e.midi - shift);
      offs.push(d);
      pts.push({ t: fr[i].t, m, e, d, x: xAt(m, pos) });
    }
    let key = 0;
    if (!GR.writtenKey && offs.length >= 8) { const s = offs.slice().sort((a, b) => a - b); key = Math.round(s[s.length >> 1]); }
    let d = '', prev = null;
    for (const p of pts) {
      const gap = (p.m.y1 - p.m.y0 - 36) / 4;   // staff line spacing (y0 / y1 sit 18 outside the staff)
      const y = p.e.y - Math.max(-6, Math.min(6, fold(p.d - key))) * gap * 7 / 24;   // a half step ≈ 7/12 of a line-or-space step
      const join = prev && p.t - prev.t < 0.09 && p.m.y0 === prev.m.y0 && p.x >= prev.x;
      d += (join ? 'L' : 'M') + p.x.toFixed(1) + ' ' + y.toFixed(1);
      prev = p;
    }
    let path = g.querySelector('path');
    if (!path) { path = document.createElementNS(NS, 'path'); path.setAttribute('class', 'gr-live-pitch'); g.appendChild(path); }
    path.setAttribute('d', d);
  }
  // x on the music for a time (quarter notes from bar 1), between the playhead's points (as grDrawMarks)
  function xAt(m, pos) {
    const K = m.knots; let i = 0; while (i < K.length - 2 && pos >= K[i + 1][0]) i++;
    const a = K[i], b = K[i + 1] || a, f = b[0] > a[0] ? (pos - a[0]) / (b[0] - a[0]) : 0;
    return a[1] + f * (b[1] - a[1]);
  }

  // Starts with each graded take and gets out of the way before the final marks are drawn.
  const origStart = window.grStart, origStop = window.grStop;
  window.grStart = async function (host, ...rest) {
    const r = await origStart.call(this, host, ...rest);
    if (GR.on && GR.host === host) start(host);
    return r;
  };
  window.grStop = function (...args) { stop(); return origStop.apply(this, args); };
  window.grLiveToggle = () => {
    const off = localStorage.getItem('rehearsal-gr-live') === 'off';
    localStorage.setItem('rehearsal-gr-live', off ? 'on' : 'off');
    return off;
  };
})();
