// Grading help from the raw mic recording. Loaded before grade.js; grStop uses grOnsetPrep when it is there.
// 1. The app's own metronome clicks leak from the speakers into the mic. Their sound is learned
//    from the count-in (the student is quiet then) and subtracted from every later click, so a
//    click is not heard as a note, and a note that starts with a click keeps its start.
// 2. Spoken rhythms ("ti-ka-ti-ka") run syllables together with no quiet between them. Like
//    speech tools, a new syllable is counted at each loudness peak that follows a dip of a few dB.
//    That, and loudness every 10 ms, are used for rhythm-only mic grading only.
const GRO_BIN = 0.0025;      // energy bins, seconds

function groLowpass(a, sr) {
  const one = (a, f0, Q) => {
    const w = 2 * Math.PI * f0 / sr, al = Math.sin(w) / (2 * Q), cw = Math.cos(w), a0 = 1 + al;
    const b0 = (1 - cw) / 2 / a0, b1 = (1 - cw) / a0, b2 = b0, a1 = -2 * cw / a0, a2 = (1 - al) / a0;
    const y = new Float32Array(a.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < a.length; i++) { const o = b0 * a[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = a[i]; y2 = y1; y1 = o; y[i] = o; }
    return y;
  };
  return one(one(a, 1400, 0.7), 1400, 0.7);   // same two filters the live mic goes through
}

// Energy in 2.5 ms bins on the frames' clock. rec: { sr, x (Float32Array) or chunks, marks }.
function groBins(rec, frames, from, to) {
  let x = rec.x;
  if (!x) { x = new Float32Array(rec.n); let o = 0; for (const a of rec.chunks) { x.set(a, o); o += a.length; } }
  const sr = rec.sr, n = x.length, M = rec.marks || [], k = M.length;
  if (k < 2 || n < sr) return null;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const [s, t] of M) { sx += t; sy += s; sxx += t * t; sxy += t * s; }
  const slope = (k * sxy - sx * sy) / (k * sxx - sx * sx) || sr, icpt = (sy - slope * sx) / k;
  const y = groLowpass(x, sr), sq = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sq[i + 1] = sq[i] + y[i] * y[i];
  const meanSq = (a, b) => { a = Math.max(0, Math.min(n, Math.round(a))); b = Math.max(0, Math.min(n, Math.round(b))); return b > a ? (sq[b] - sq[a]) / (b - a) : 0; };
  // The recording runs a little behind the frames' clock (the mic's buffer): find the shift that
  // lines up the recording's loudness with the live readings best.
  const W = 0.02, F = frames.filter(f => f.t > from && f.t < to);
  const mean = a => a.reduce((p, c) => p + c, 0) / (a.length || 1);
  const fr = F.map(f => f.rms), mf = mean(fr);
  let lag = 0.09, best = -2;
  if (F.length > 20) for (let L = -0.3; L <= 0.3001; L += 0.0025) {
    const ar = F.map(f => Math.sqrt(meanSq(icpt + slope * (f.t + L - W), icpt + slope * (f.t + L)))), ma = mean(ar);
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < F.length; i++) { const p = fr[i] - mf, q = ar[i] - ma; num += p * q; da += p * p; db += q * q; }
    const r = num / Math.sqrt(da * db || 1); if (r > best) { best = r; lag = L; }
  }
  if (best < 0.8) return null;          // recording and readings don't line up: leave grading as it was
  const nb = Math.ceil((to - from) / GRO_BIN), E = new Float64Array(nb);
  for (let i = 0; i < nb; i++) { const t = from + i * GRO_BIN; E[i] = meanSq(icpt + slope * (t + lag), icpt + slope * (t + GRO_BIN + lag)); }
  return { from, E, lag, r: best };
}

// clicks: [[time, accent, gain]] as scheduled; countEnd: when the count-in ends (T0).
// Returns the click sound per kind ({ d, pre, T: { true: [...], false: [...] } }) or null when no click is heard.
function groClickModel(B, clicks, countEnd) {
  const at = t => Math.round((t - B.from) / GRO_BIN), E = B.E;
  const cin = clicks.filter(c => c[0] < countEnd - 0.05 && at(c[0]) > 0);
  if (cin.length < 2) return null;
  // where each count-in click peaks, 0–0.4 s after it was scheduled
  const peaks = cin.map(([t]) => {
    let bi = -1, bv = 0;
    for (let i = at(t); i < at(t + 0.4) && i < E.length; i++) if (E[i] > bv) { bv = E[i]; bi = i; }
    const bg = [];
    for (let i = at(t); i < at(t + 0.4) && i < E.length; i++) if (Math.abs(i - bi) > 0.04 / GRO_BIN) bg.push(E[i]);
    bg.sort((a, b) => a - b);
    return { d: (bi - at(t)) * GRO_BIN, v: bv, bg: bg[bg.length >> 1] || 0 };
  });
  const good = peaks.filter(p => p.v > 10 * p.bg && p.v > 1e-8);
  if (good.length < 2) return null;
  const ds = good.map(p => p.d).sort((a, b) => a - b), d = ds[ds.length >> 1];
  if (ds[ds.length - 1] - ds[0] > 0.02) return null;       // not one steady echo of the clicks: something else
  // average click shape per kind, at a gain of 1, from 10 ms before to 50 ms after its peak
  const pre = Math.round(0.01 / GRO_BIN), len = Math.round(0.06 / GRO_BIN), T = {};
  for (const acc of [true, false]) {
    const use = cin.filter((c, i) => !!c[1] === acc && peaks[i].v > 10 * peaks[i].bg);
    if (!use.length) continue;
    const sh = new Float64Array(len);
    for (const [t, , g] of use) {
      const p = at(t + d), bg = peaks[cin.findIndex(c => c[0] === t)].bg;
      for (let j = 0; j < len; j++) sh[j] += Math.max(0, (E[p - pre + j] || 0) - bg) / (g * g) / use.length;
    }
    // allow for a bin of timing wobble
    T[acc] = Array.from(sh, (v, j) => Math.max(v, sh[j - 1] || 0, sh[j + 1] || 0));
  }
  if (!T[true] && !T[false]) return null;
  return { d, pre, T };
}

// The click energy (per bin) expected in B's bins.
function groClickEnergy(B, model, clicks) {
  const C = new Float64Array(B.E.length);
  for (const [t, acc, g] of clicks) {
    const T = model.T[!!acc] || model.T[!acc]; if (!T) continue;
    const p = Math.round((t + model.d - B.from) / GRO_BIN) - model.pre;
    for (let j = 0; j < T.length; j++) if (p + j >= 0 && p + j < C.length) C[p + j] += T[j] * g * g;
  }
  return C;
}

// Live readings with the clicks taken out of their loudness (each covers the 20 ms before it).
function groDeclickFrames(frames, B, C) {
  const per = Math.round(0.02 / GRO_BIN);
  return frames.map(fr => {
    const e = Math.round((fr.t - B.from) / GRO_BIN);
    if (e - per < 0 || e > C.length) return fr;
    let c = 0; for (let i = e - per; i < e; i++) c += C[i];
    c /= per; if (c <= 0) return fr;
    const rms = Math.sqrt(Math.max(0, fr.rms * fr.rms - c));
    // a pitch read mostly from the click is not singing
    return { ...fr, rms, f: rms < fr.rms * 0.5 ? -1 : fr.f };
  });
}

// Syllable starts: loudness peaks (5 ms steps, 10 ms windows) that follow a dip of at least dip dB.
function groSyllables(B, C, thr, dip = 3, gap = 0.07) {
  const E = B.E, n = E.length, s = [], tAt = i => B.from + (2 * i + 4) * GRO_BIN;
  for (let i = 0; 2 * i + 4 <= n; i++) {
    let v = 0; for (let j = 2 * i; j < 2 * i + 4; j++) v += Math.max(0, E[j] - (C ? C[j] : 0));
    s.push(v / 4);
  }
  const db = s.map(v => 10 * Math.log10(v + 1e-12)), floor = 20 * Math.log10(thr);
  const out = []; let last = -1, lo = Infinity, loI = -1;
  for (let i = 1; i < db.length - 1; i++) {
    if (db[i] < lo) { lo = db[i]; loI = i; }
    let isPeak = db[i] >= floor;
    for (let j = Math.max(0, i - 4); j <= Math.min(db.length - 1, i + 4) && isPeak; j++) if (db[j] > db[i]) isPeak = false;
    if (!isPeak) continue;
    const okDip = last < 0 ? true : (db[i] - lo >= dip && db[last] - lo >= dip);
    if (okDip) {
      // the syllable starts halfway up its rise from the dip
      const half = lo + (db[i] - lo) / 2; let k = loI < 0 ? i : loI;
      while (k < i && db[k] < half) k++;
      const t = tAt(k);
      if (!out.length || t - out[out.length - 1] >= gap) out.push(t);
      last = i;
    } else if (db[i] > db[last]) last = i;
    lo = Infinity; loI = -1;
  }
  return out;
}

// Loudness every 10 ms from the recording (20 ms windows, clicks taken out), for rhythm-only takes:
// the live readings come only every ~30 ms and can miss a short clap between two of them. The live
// readings stay (with their pitch, loudness from the recording) and the gaps between them are filled.
function groDenseFrames(B, C, frames, from, to) {
  const per = Math.round(0.02 / GRO_BIN);
  const rmsAt = t => {
    const e = Math.round((t - B.from) / GRO_BIN);
    if (e - per < 0 || e > B.E.length) return null;
    let s = 0; for (let i = e - per; i < e; i++) s += Math.max(0, B.E[i] - (C ? C[i] : 0));
    return Math.sqrt(s / per);
  };
  const live = frames.filter(fr => fr.t >= from && fr.t <= to), out = [];
  for (const fr of live) { const r = rmsAt(fr.t); out.push(r == null ? fr : { ...fr, rms: r }); }
  let j = 0;
  for (let t = from; t <= to; t += 0.01) {
    while (j < live.length && live[j].t < t - 0.007) j++;
    if (j < live.length && Math.abs(live[j].t - t) <= 0.007) continue;
    const r = rmsAt(t); if (r != null) out.push({ t, rms: r, f: -1 });
  }
  return out.sort((a, b) => a.t - b.t);
}

// How loud the performance clicks reach the mic, against the student's own sound (95th percentile).
// 0.2 or more: the mic hears a lot of the metronome, so the card suggests headphones.
function groBleed(model, clicks, frames, T0, end) {
  const perf = clicks.filter(c => c[0] >= T0 - 0.01);
  if (!perf.length) return 0;
  const T = model.T[false] || model.T[true];
  let most = 0;
  for (let j = 0; j + 8 <= T.length; j++) { let s = 0; for (let k = j; k < j + 8; k++) s += T[k]; most = Math.max(most, s / 8); }
  const v = frames.filter(f => f.t > T0 && f.t < end).map(f => f.rms).sort((a, b) => a - b);
  const v95 = v[Math.floor(v.length * 0.95)];
  return v95 > 0 ? Math.sqrt(most) * Math.max(...perf.map(c => c[2])) / v95 : 0;
}

// The frames to grade, plus syllable starts for rhythm-only takes, from the take's recording.
// o: { clicks ([[time, accent, gain]] as played, or none), t0 (count-in start), T0, end, q, rhythmOnly }.
// Returns null when the recording can't be lined up with the live readings (grade as before).
function grOnsetPrep(rec, frames, o) {
  const from = Math.min(o.t0 ?? o.T0, o.T0) - 0.2;
  const B = groBins(rec, frames, from, o.end);
  if (!B) return null;
  const model = o.clicks?.length ? groClickModel(B, o.clicks, o.T0) : null;
  const C = model ? groClickEnergy(B, model, o.clicks) : null;
  let out = C ? groDeclickFrames(frames, B, C) : frames;
  const clickBleed = model ? groBleed(model, o.clicks, out, o.T0, o.end) >= 0.2 : false;
  let syllables = null;
  if (o.rhythmOnly) {
    const thr = grDetect(out.filter(fr => fr.t >= o.T0 - 0.1 && fr.t <= o.end), o.q, o.end).thr;
    syllables = groSyllables(B, C, thr, 3);
    // only as far as the take really went (stopped early, the rest is not silence to count)
    out = groDenseFrames(B, C, out, o.T0 - 0.2, Math.min(o.end, frames[frames.length - 1]?.t ?? o.end));
  }
  return { frames: out, syllables, clickBleed };
}
