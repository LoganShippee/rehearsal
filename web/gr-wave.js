// The sound the grader heard, drawn as a soft wave under each line of music (experiment, Rehearsal
// Test app only). gr-live.js draws it as the take is recorded; on the result it is drawn again from
// the cleaned-up readings the grade used (metronome clicks taken out), lined up with the singer's
// steady delay removed, so a bump with no note above it is the extra sound and a note with no bump
// under it was not heard. "Hide marks" hides it with the other marks.
// grade.js only keeps the readings it graded (take.graded); the drawing is added here by wrapping
// grDrawMarks, as gr-live.js wraps grStart.

// How loud a reading is, from 0 (the room's own noise) to 1 (the loudest part of the take).
// Square root, so soft singing and quiet claps still show.
function grWaveLevel(rms, floor, peak) {
  return Math.sqrt(Math.max(0, Math.min(1, (rms - floor) / Math.max(1e-4, peak - floor))));
}

// The wave's outline for one row: pts are { x, a } (a from grWaveLevel) in order along the row.
// It is mirrored above and below the middle line, and broken where there is a gap in the readings
// (more than `gap` apart on the page, or going backwards), so a stop never draws a long ramp.
function grWavePath(pts, mid, h, gap = 12) {
  let d = '', seg = [];
  const close = () => {
    if (seg.length > 1) {
      const f = v => v.toFixed(1);
      d += 'M' + seg.map(p => f(p.x) + ' ' + f(mid - p.a * h)).join('L')
        + 'L' + seg.slice().reverse().map(p => f(p.x) + ' ' + f(mid + p.a * h)).join('L') + 'Z';
    }
    seg = [];
  };
  for (const p of pts) {
    const prev = seg[seg.length - 1];
    if (prev && (p.x < prev.x - 0.5 || p.x - prev.x > gap)) close();
    seg.push(p);
  }
  close();
  return d;
}

// The 98th-percentile loudness: the loudest part of a take, without one bump or knock setting the scale.
function grWavePeak(frames, from, to) {
  const v = frames.filter(f => f.t >= from && f.t <= to).map(f => f.rms).sort((a, b) => a - b);
  return v.length ? v[Math.min(v.length - 1, Math.floor(v.length * 0.98))] : 0;
}

if (typeof document !== 'undefined' && typeof location !== 'undefined') (function () {
  const NS = 'http://www.w3.org/2000/svg';
  const on = () => window.HW_AUTO_SIGNIN || new URLSearchParams(location.search).get('dev') === '1';

  // Where the wave goes on each line of music: under the lowest note, the staff, and any counts or
  // syllables printed below it, and above the next line. Returns a Map from a row's top (m.y0) to
  // { mid, h }; rows are the measures that share a top.
  function rows(svg, M) {
    const tops = [...new Set(M.map(m => m.y0))].sort((a, b) => a - b);
    const vb = svg.viewBox?.baseVal, H = vb && vb.height ? vb.height : 1e9;
    const texts = [...svg.querySelectorAll('text')].filter(t => !t.closest('.gr-ov, .gr-live')).map(t => { try { return t.getBBox(); } catch { return null; } }).filter(b => b && b.height);
    const out = new Map();
    tops.forEach((top, i) => {
      const row = M.filter(m => m.y0 === top), staffBot = Math.max(...row.map(m => m.y1 - 18));
      const limit = i + 1 < tops.length ? tops[i + 1] : H;
      let low = staffBot;
      for (const m of row) for (const k of m.knots) if (k[3] != null) low = Math.max(low, k[3]);
      for (const b of texts) { const c = b.y + b.height / 2; if (c > staffBot && c < limit) low = Math.max(low, b.y + b.height); }
      const room = limit - low;
      const h = Math.max(3, Math.min(8, (room - 6) / 2 - 2));
      out.set(top, { mid: Math.min(low + 4 + h, limit - h - 2), h });
    });
    return out;
  }
  // x on the music for a time (quarter notes from bar 1), between the playhead's points (as grDrawMarks)
  function xAt(m, pos) {
    const K = m.knots; let i = 0; while (i < K.length - 2 && pos >= K[i + 1][0]) i++;
    const a = K[i], b = K[i + 1] || a, f = b[0] > a[0] ? (pos - a[0]) / (b[0] - a[0]) : 0;
    return a[1] + f * (b[1] - a[1]);
  }

  // Draws (or redraws) the wave into the group g. frames: the readings; toPos turns a reading's time
  // into quarter notes from bar 1; lvl turns its loudness into 0..1. One path per line of music.
  function draw(svg, g, M, frames, toPos, lvl, cls) {
    const R = rows(svg, M), by = new Map();
    let mi = 0;
    for (const f of frames) {
      const pos = toPos(f.t);
      if (pos < M[0].t0 || pos >= M[M.length - 1].t1) continue;
      if (!(pos >= M[mi].t0 - 1e-6 && pos < M[mi].t1 - 1e-6)) { mi = M.findIndex(m => pos >= m.t0 - 1e-6 && pos < m.t1 - 1e-6); if (mi < 0) { mi = 0; continue; } }
      const m = M[mi];
      if (!by.has(m.y0)) by.set(m.y0, []);
      by.get(m.y0).push({ x: xAt(m, pos), a: lvl(f.rms) });
    }
    const have = new Set();
    for (const [top, pts] of by) {
      const r = R.get(top); if (!r) continue;
      have.add(String(top));
      let p = g.querySelector(`path[data-row="${top}"]`);
      if (!p) { p = document.createElementNS(NS, 'path'); p.setAttribute('class', cls); p.setAttribute('data-row', top); g.appendChild(p); }
      p.setAttribute('d', grWavePath(pts, r.mid, r.h));
    }
    g.querySelectorAll('path[data-row]').forEach(p => { if (!have.has(p.getAttribute('data-row'))) p.remove(); });
  }
  window.grWaveDraw = draw;

  // On the result: after the marks are drawn, the wave goes in the same group (so Hide marks and
  // Clear marks take it away too).
  const orig = window.grDrawMarks;
  if (typeof orig !== 'function') return;
  window.grDrawMarks = function (host, tl) {
    const r = orig.apply(this, arguments);
    try {
      const G = host?.__grResult, take = G?.take, res = G?.res;
      const g = host?.querySelector('.sr-staff svg .gr-ov'), svg = g?.ownerSVGElement;
      if (on() && G && !G.hidden && take && !take.taps && g && tl?.geo?.measures?.length) {
        const frames = take.graded || take.frames, floor = parseFloat(res.diag?.floor) || 0;
        const peak = Math.max(floor + 0.005, grWavePeak(frames, take.T0, take.end));
        draw(svg, g, tl.geo.measures, frames, t => (t - take.T0 - res.offsetSec) / take.q, v => grWaveLevel(v, floor, peak), 'gr-wave');
      }
    } catch { }
    return r;
  };
})();
