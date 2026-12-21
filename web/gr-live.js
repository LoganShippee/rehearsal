// Live feedback (experiment, Rehearsal Test app only): while a Sight Reading take is being graded,
// completed measures turn gray at each barline (never individual notes inside the active bar, so
// notes do not give away the rhythm), a soft wave of what the mic hears draws under each line of
// music (gr-wave.js), and singers see a line of the pitch they are singing on the staff. Nothing
// here grades: the only grade is grStop's full check at the end. Live colors used to be shown here,
// but they were worked out from less than the end check has and could disagree with it, which was
// confusing.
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

// One step of the live check, run on the take so far only to find the singer's steady delay
// (st.off), which lines up the pitch line and the wave. st carries over between steps: { k, taps, off }.
// Returns true when it ran.
function grLiveStep(st, frames, exp, q, T0, now, gradePitch, lat, taps, opts, strictness = null) {
  const k = grLiveDone(exp, q, T0, now, st.off ?? lat), nTaps = taps ? taps.length : 0;
  if (!k || (k === st.k && nTaps === st.taps)) return false;
  st.k = k; st.taps = nTaps;
  const part = exp.slice(0, k), last = part[k - 1], upTo = last.t + last.len;
  // taps for notes not checked yet would read as extra taps on the last checked note
  // (halfway to the next note, moved by the tapper's own steady delay)
  const cut = k < exp.length ? T0 + (last.t + exp[k].t) / 2 * q + (st.off ?? 0) : Infinity;
  const res = grAnalyze(frames, part, q, T0, now, gradePitch, lat, taps && taps.filter(t => t < cut), strictness, { ...opts, rests: (opts.rests || []).filter(r => r.t < upTo) });
  st.off = res.offsetSec;
  return true;
}

// Quarter-note end of the last completed measure (the bar being played stays black so notes
// never give away the rhythm inside a bar). Returns -Infinity before bar 1 ends.
function grLiveBarCut(measures, q, T0, now) {
  if (!measures?.length || !(q > 0)) return -Infinity;
  const pos = (now - T0) / q;
  let cut = -Infinity;
  for (const m of measures) {
    if (m.t1 <= pos + 1e-6) cut = m.t1;
    else break;
  }
  return cut;
}

if (typeof document !== 'undefined' && typeof location !== 'undefined') (function () {
  const on = () => (window.HW_AUTO_SIGNIN || new URLSearchParams(location.search).get('dev') === '1')
    && localStorage.getItem('rehearsal-gr-live') !== 'off';
  if (typeof loadOnce === 'function') loadOnce('gr-live.css');
  const NS = 'http://www.w3.org/2000/svg';
  // the take being shown: { host, raf, at, gap, paintAt, waveAt, st (grLiveStep's state), pl (pitch line),
  // mt (meter), floor (the room's loudness, from the count-in) }
  let L = null;

  function start(host) {
    stop();
    if (!on() || !GR.on || GR.host !== host) return;
    L = { host, at: -1, gap: 0.4, paintAt: -1, barCut: -Infinity, waveAt: -1, st: { k: 0, taps: 0, off: null }, pl: null, mt: meter(host), floor: null };
    L.raf = requestAnimationFrame(loop);
  }
  function stop() {
    if (!L) return;
    cancelAnimationFrame(L.raf);
    paint(L.host, -Infinity);
    L.host.querySelectorAll('.gr-live, .gr-live-w, .gr-live-meter').forEach(x => x.remove());
    L = null;
  }

  // Runs with every screen refresh, so the pitch line and the meter move smoothly;
  // the note check itself still runs only every L.gap seconds.
  function loop() {
    if (!L) return;
    if (!GR.on || GR.host !== L.host) return stop();
    try { frame(); } catch { }
    if (L) L.raf = requestAnimationFrame(loop);
  }
  function frame() {
    const host = L.host, tl = host.__timeline || GR.tl, svg = host.querySelector('.sr-staff svg');
    const now = GR.c.currentTime, tap = GR.input === 'tap';
    showMeter(L.mt, tap);
    if (!tl?.geo?.measures?.length || !svg) return;
    if (now - L.at >= L.gap) {
      const t0 = performance.now();
      const ruleOpts = { band: !!GR.meta?.band, flute: GR.meta?.bandInstrument === 'flute', rests: GR.rests || [], writtenKey: !!GR.writtenKey };
      if (grLiveStep(L.st, GR.frames, GR.exp, GR.q, GR.T0, now, GR.gradePitch, GR.lat, tap ? GR.taps.slice() : null, ruleOpts)) {
        L.at = now;
        if (performance.now() - t0 > 60) L.gap = 1.2;   // a slow computer: check less often so the playhead stays smooth
      }
    }
    // painted on each barline change (synced to the heard audio clock) and refreshed periodically
    // in case the SVG was redrawn mid-take
    const heard = typeof srHeard0 === 'function'
      ? srHeard0(GR.c) - (typeof avDelayMs === 'function' ? avDelayMs() / 1000 : 0)
      : now;
    const cut = grLiveBarCut(tl.geo.measures, GR.q, GR.T0, heard);
    if (cut !== L.barCut || now - L.paintAt >= 0.25) {
      paint(host, cut);
      L.barCut = cut;
      L.paintAt = now;
    }
    if (!tap && now - L.waveAt >= 0.1) { wave(tl, svg, now); L.waveAt = now; }
    if (GR.gradePitch && !tap) pitchLine(tl, svg, now);
  }

  // Every note and rest in a completed measure turns gray; the current bar and upcoming bars stay black.
  function paint(host, cut) {
    const tl = host.__timeline || GR.tl; if (!tl) return;
    for (const e of tl) {
      const els = [e.el, document.getElementById(e.el?.getAttribute?.('data-bh') || '')].filter(x => x?.classList);
      const passed = e.t < cut - 1e-6;
      for (const el of els) el.classList.toggle('gr-n-passed', passed);
    }
  }

  // What the mic hears, as a soft wave under each line of music, lined up with the singer's delay
  // found so far. Quiet (the room's own noise, measured during the count-in) stays flat.
  function wave(tl, svg, now) {
    if (typeof window.grWaveDraw !== 'function' || now < GR.T0) return;
    const fr = GR.frames;
    if (L.floor == null) {
      const pre = fr.filter(f => f.t < GR.T0).map(f => f.rms).sort((a, b) => a - b);
      L.floor = Math.max(GR_MIN_RMS, pre.length ? pre[pre.length >> 1] : 0);
    }
    const floor = L.floor, peak = Math.max(floor + 0.03, grWavePeak(fr, GR.T0, now));
    const off = L.st.off ?? Math.max(0, Math.min(0.45, GR.lat ?? 0.18));
    let g = svg.querySelector('.gr-live-w');
    if (!g) { g = document.createElementNS(NS, 'g'); g.setAttribute('class', 'gr-live-w'); svg.appendChild(g); }
    window.grWaveDraw(svg, g, tl.geo.measures, fr.filter(f => f.t >= GR.T0 && f.t <= now), t => (t - GR.T0 - off) / GR.q, v => grWaveLevel(v, floor, peak), 'gr-wave');
  }

  // A wide level meter along the bottom of the music, so a student sees at a glance that they are heard
  // (the one in the Grade button is small and easy to miss). Taps make it jump.
  function meter(host) {
    const col = host.querySelector('.sr-main-col'); if (!col) return null;
    const el = document.createElement('div');
    el.className = 'gr-live-meter';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = `${typeof IC === 'function' ? IC('ico:mic') : ''}<span class="gr-live-meter-track"><i></i></span>`;
    col.appendChild(el);
    return { el, fill: el.querySelector('i'), lvl: 0, taps: 0 };
  }
  function showMeter(mt, tap) {
    if (!mt) return;
    let target = 0, hot = false;
    if (tap) {
      const n = GR.taps?.length || 0;
      if (n > mt.taps) { mt.lvl = 1; mt.taps = n; }
      hot = mt.lvl > 0.3;
    } else {
      const fr = GR.frames[GR.frames.length - 1], rms = fr ? fr.rms : 0;
      target = Math.min(1, Math.sqrt(rms / 0.06));    // square root so soft singing still shows clearly
      hot = rms >= GR_MIN_RMS;
    }
    mt.lvl += (target - mt.lvl) * (target > mt.lvl ? 0.6 : 0.12);   // rises fast, falls slowly
    mt.fill.style.transform = `scaleX(${mt.lvl.toFixed(3)})`;
    mt.el.classList.toggle('hot', hot);
  }

  // The sung pitch as a line on the staff, measured from the written note sounding at that moment:
  // on the note head when in tune, above it when sharp, below when flat (any octave counts).
  // Readings already placed are kept (L.pl) and only new ones are added each refresh; all are placed
  // again when the singer's delay found by the check changes, since that moves them along the staff.
  const fold = d => d - 12 * Math.round(d / 12);
  function pitchLine(tl, svg, now) {
    let g = svg.querySelector('.gr-live');
    if (!g) {   // first time, or the music was redrawn: the whole line is drawn again
      g = document.createElementNS(NS, 'g'); g.setAttribute('class', 'gr-live'); svg.appendChild(g);
      if (L.pl) L.pl.d = null;
    }
    const off = L.st.off ?? Math.max(0, Math.min(0.45, GR.lat ?? 0.18));
    if (!L.pl || L.pl.tl !== tl || Math.abs(L.pl.off - off) > 0.005) {
      const exp0 = GR.exp.find(e => e.midi != null), atk0 = tl.find(e => !e.rest && !e.tiedFrom && e.midi != null);
      L.pl = {
        tl, off, i: 0, pts: [], key: 0, keyN: 0, d: null,
        notes: tl.filter(e => !e.rest && e.midi != null && e.y != null),
        shift: exp0 && atk0 ? exp0.midi - atk0.midi : 0,   // the grading voice (tenor, bass…)
      };
    }
    const pl = L.pl, M = tl.geo.measures, fr = GR.frames;
    let added = false;
    for (; pl.i < fr.length && fr[pl.i].t <= now; pl.i++) {
      const f = fr[pl.i]; if (!(f.f > 0)) continue;
      const pos = (f.t - GR.T0 - off) / GR.q; if (pos < 0) continue;
      const e = pl.notes.find(n => pos >= n.t && pos < n.t + n.len); if (!e) continue;
      const m = M.find(mm => pos >= mm.t0 - 1e-6 && pos < mm.t1 - 1e-6); if (!m) continue;
      pl.pts.push({ t: f.t, m, e, d: fold(69 + 12 * Math.log2(f.f / 440) - e.midi - pl.shift), x: xAt(m, pos) });
      added = true;
    }
    // Without a starting tone any key is fine: the line is then measured in the key being sung
    // (the middle of the readings so far, worked out again every 20 readings)
    if (!GR.writtenKey && pl.pts.length >= 8 && pl.pts.length - pl.keyN >= 20) {
      const s = pl.pts.map(p => p.d).sort((a, b) => a - b), key = Math.round(s[s.length >> 1]);
      pl.keyN = pl.pts.length;
      if (key !== pl.key) { pl.key = key; added = true; }
    }
    if (!added && pl.d !== null) return;
    let d = '', prev = null, sm = 0;
    for (const p of pl.pts) {
      const join = prev && p.t - prev.t < 0.09 && p.m.y0 === prev.m.y0 && p.x >= prev.x;
      const v = Math.max(-6, Math.min(6, fold(p.d - pl.key)));
      sm = join ? sm + (v - sm) * 0.5 : v;   // lightly smoothed, so one wobbly reading doesn't make a spike
      const gap = (p.m.y1 - p.m.y0 - 36) / 4;   // staff line spacing (y0 / y1 sit 18 outside the staff)
      const y = p.e.y - sm * gap * 7 / 24;      // a half step ≈ 7/12 of a line-or-space step
      d += (join ? 'L' : 'M') + p.x.toFixed(1) + ' ' + y.toFixed(1);
      prev = p;
    }
    pl.d = d;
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
