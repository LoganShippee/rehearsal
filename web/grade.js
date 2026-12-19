// ---------- Grading: listen to the microphone while the student performs a sight-reading example,
// then compare what was heard with the written rhythm (and pitch class for solfege).
// Works on one-line examples. Pure analysis (grAnalyze) is separate from the microphone code.

const GR = { on: false, stream: null, an: null, buf: null, poll: 0, frames: [], timer: null, host: null, exp: null, q: 0, T0: 0, end: 0, gradePitch: false, btn: null };
const GR_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
// Pitch reading for singing: sung range only (about E2–C6), and only frames that are clearly a pitch.
const GR_PITCH_OPTS = { minHz: 70, maxHz: 1100, minClarity: 0.6 };
const GR_FLUTE_OPTS = { ...GR_PITCH_OPTS, octaveFix: true };
// Pitch is read at any level the loudness detector would count as singing. A fixed level is wrong
// here: built-in Mac mics often peak around 0.01–0.03, and the tuner's 0.012 hid most of a take.
// Noise is kept out by the clarity check instead.
const GR_MIN_RMS = 0.0015;
const grName = m => m == null ? '' : GR_NAMES[((Math.round(m) % 12) + 12) % 12] + (Math.floor(Math.round(m) / 12) - 1);

// Expected sounding notes from the example's timeline (quarter-note units from bar 1).
// Voice choices for grading: the written pitch is moved by whole octaves so the report names the
// notes the singer actually sings. Pitch is compared by pitch class, so the octave never makes a note wrong.
const GR_VOICES = [['written', 'Soprano / alto (as written)'], ['tenor', 'Tenor (1 octave lower)'], ['bass', 'Bass (1 octave lower)'], ['lowbass', 'Low bass (2 octaves lower)']];
const GR_VOICE_SHIFT = { written: 0, tenor: -12, bass: -12, lowbass: -24 };
// Only for treble clef: bass clef is already written at the pitch a bass sings, and moving it down
// again made the starting tone too low for laptop speakers to play (C2 = 65 Hz).
const grVoiceShift = st => { const o = st[st.mode] || {}; return o.clef === 'bass' ? 0 : GR_VOICE_SHIFT[o.gradeVoice] ?? 0; };
// a starting tone the speakers can actually play: never below G2 (98 Hz)
const grCueMidi = m => { while (m < 43) m += 12; return m; };

function grExpected(timeline, shift = 0) {
  const M = timeline.geo?.measures || [];
  const barOf = t => { let bi = 0; M.forEach((m, i) => { if (m.t0 <= t + 1e-6) bi = i; }); return bi; };
  const exp = []; let lastBar = -1, idxInBar = 0;
  for (const e of timeline) {
    if (e.rest || e.tiedFrom) continue;                        // only attacks are graded
    const bar = barOf(e.t);
    idxInBar = bar === lastBar ? idxInBar + 1 : 1; lastBar = bar;
    exp.push({ t: e.t, len: e.len, midi: e.midi == null ? null : e.midi + shift, bar: bar + 1, idx: idxInBar });
  }
  return exp;
}

// Detection (steps 1–2d): turns microphone readings into heard notes {t, end, midi}.
function grDetect(late, q, end) {
  // Pitch readings far outside the singer's range are not singing (a metronome click that leaks
  // through reads as a high note around A♭5): readings more than 14 semitones from the middle of
  // everything sung are dropped.
  {
    const ms = late.filter(fr => fr.f > 0).map(fr => 69 + 12 * Math.log2(fr.f / 440)).sort((x, y) => x - y);
    if (ms.length >= 5) {
      const c = ms[ms.length >> 1];
      late = late.map(fr => fr.f > 0 && Math.abs(69 + 12 * Math.log2(fr.f / 440) - c) > 14 ? { ...fr, f: -1 } : fr);
    }
    // Octave slips: low voices sometimes read exactly an octave off for a moment (E2 among E3s).
    // A reading 12 semitones from the readings around it (±0.3 s) is moved into their octave.
    const P = late.filter(fr => fr.f > 0).map(fr => ({ t: fr.t, m: 69 + 12 * Math.log2(fr.f / 440) }));
    const fixed = new Map();
    P.forEach(r => {
      const near = P.filter(o => o !== r && Math.abs(o.t - r.t) <= 0.3).map(o => o.m).sort((x, y) => x - y);
      if (near.length < 3) return;
      const c = near[near.length >> 1], k = Math.round((c - r.m) / 12);
      if (k !== 0 && Math.abs(r.m + 12 * k - c) < 0.7) fixed.set(r.t, r.m + 12 * k);
    });
    if (fixed.size) late = late.map(fr => fixed.has(fr.t) ? { ...fr, f: 440 * Math.pow(2, (fixed.get(fr.t) - 69) / 12) } : fr);
  }
  // 1. loudness threshold from the quiet part of the recording
  const sorted = late.map(fr => fr.rms).sort((a, b) => a - b);
  const floor = sorted.length ? sorted[Math.floor(sorted.length * 0.1)] : 0;
  // "loudest" is the 95th percentile, so one cough or bumped mic doesn't raise the threshold for everything
  const peak = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
  // above the room's own noise (twice its quiet level), or a fraction of the singer's loudest moment;
  // never more than half of it, so soft singing in a noisier room still counts
  const thr = Math.min(Math.max(0.002, floor * 2, peak * 0.15), Math.max(0.002, peak * 0.5));
  // 2. onsets and sounding segments (with hysteresis and a short refractory time).
  // Loudness is smoothed over 30 ms so single noisy readings don't start or end notes.
  const env = late.map((fr, i) => { let s = 0, k = 0; for (let j = Math.max(0, i - 1); j <= Math.min(late.length - 1, i + 1); j++) { s += late[j].rms; k++; } return s / k; });
  const det = []; let active = false, onT = 0, quietT = null, lastOn = -1;
  let top = 0, dipMin = Infinity, dipT = null, dipN = 0;       // re-attack tracking while a note sounds
  const close = endT => det.push({ t: onT, end: endT, midi: null });
  late.forEach((fr, i) => {
    const e = env[i];
    const loud = active ? e > thr * 0.5 : e > thr;
    if (!active && loud && fr.t - lastOn > 0.08) { active = true; onT = fr.t; lastOn = fr.t; quietT = null; top = e; dipMin = Infinity; dipT = null; dipN = 0; return; }
    if (!active) return;
    // A repeated note sung without a full stop ("do do", or a short break) still dips in loudness
    // at the consonant and then comes back: at least 20 ms below 70% of the note's average level,
    // then a rise of 1.5×, starts a new note. The average (not the loudest moment) is used so the
    // normal wobble of a held note (tremolo, vibrato) doesn't count as a new note.
    if (e < top * 0.7) { dipN++; if (e < dipMin) { dipMin = e; dipT = fr.t; } }
    else {
      if (dipT !== null && dipN >= 2 && e > thr && e > dipMin * 1.5 && fr.t - lastOn > 0.08) {
        close(dipT); onT = fr.t; lastOn = fr.t; quietT = null; top = e; dipMin = Infinity; dipT = null; dipN = 0; return;
      }
      if (dipT === null || dipN < 2 || fr.t - dipT > 0.08) { dipMin = Infinity; dipT = null; dipN = 0; }
      if (dipT === null) top += (e - top) * 0.15;               // the note's running average level
    }
    if (!loud) { if (quietT === null) quietT = fr.t; else if (fr.t - quietT > 0.05) { active = false; close(quietT); quietT = null; } }
    else quietT = null;
  });
  if (active) close(end);
  // 2b. sung notes usually flow into each other with no quiet gap, so the loudness detector finds
  // only one onset per phrase. Also start a new note when the sung pitch leaves the current note and
  // settles on a new one for about 120 ms (three agreeing readings, 40 ms apart; or two on a short
  // eighth note before moving on). The note starts where the pitch first left, so a scoop into the
  // new note is part of it rather than an extra note.
  const mid = a => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const isScoop = (dt, dm) => (dt < 0.16 && dm < 1.05) || (dt < Math.min(0.28, 0.35 * q) && dm < 0.75);
  const pOn = []; let curMs = [], curTs = [], run = [], departT = null;
  const commitRun = () => {
    const mm = mid(run.map(r => r.m));
    const lastOn = Math.max(-Infinity, ...det.filter(d => d.t <= departT).map(d => d.t), ...pOn.filter(p => p.t <= departT).map(p => p.t));
    const small = isScoop(departT - lastOn, Math.abs(mm - mid(curMs.slice(-12))));
    if (!small) pOn.push({ t: departT, midi: mm, pitchOnly: true });
    curMs = run.map(r => r.m); curTs = run.map(r => r.t); run = []; departT = null;
  };
  for (const fr of late) {
    if (!(fr.f > 0)) continue;
    const m = 69 + 12 * Math.log2(fr.f / 440);
    if (!curMs.length) { curMs.push(m); curTs.push(fr.t); continue; }
    const refM = mid(curMs.length >= 5 ? curMs.slice(-12, -1) : curMs.slice(-12));
    if (Math.abs(m - refM) > 0.5) {   // compared with the note's settled pitch, so a slow glide into the next note still counts
      if (departT === null) departT = fr.t;
      if (run.length && Math.abs(m - mid(run.map(r => r.m))) > 0.5) {
        if (run.length >= 2) { commitRun(); departT = fr.t; }   // a short 2-frame eighth note settled before moving on
        else { if (fr.t - departT > 0.08) departT = fr.t; run = []; }
      }
      run.push({ t: fr.t, m });
      if (run.length >= 3) commitRun();
    } else {
      if (run.length >= 2 && Math.abs(mid(run.map(r => r.m)) - refM) >= 0.75) commitRun();
      run = []; departT = null;
      if (Math.abs(m - refM) <= 0.42 || curMs.length < 3) { curMs.push(m); curTs.push(fr.t); }
    }
  }
  if (run.length >= 2) commitRun();
  for (const p of pOn) {
    const near = det.findIndex(d => Math.abs(d.t - p.t) < 0.1);
    if (near >= 0) det[near].midi = p.midi; else det.push({ t: p.t, end: p.t, midi: p.midi, pitchOnly: true });
  }
  det.sort((a, b) => a.t - b.t);
  // 2c. each heard note's pitch: median of its steady middle, skipping the scoop at the start and the
  // slide into the next note. Short notes fall back to the whole note, then to the reading found above.
  det.forEach((d, i) => {
    const stop = Math.min(i + 1 < det.length ? det[i + 1].t : end, d.end > d.t ? d.end : end);
    const dur = stop - d.t;
    const pick = (a, b) => late.filter(fr => fr.f > 0 && fr.t >= a && fr.t < b).map(fr => 69 + 12 * Math.log2(fr.f / 440));
    let ms = pick(d.t + Math.min(0.12, 0.3 * dur), stop - Math.min(0.04, 0.15 * dur));
    if (ms.length < 2) ms = pick(d.t, stop);
    if (ms.length >= 2 || (ms.length === 1 && d.midi == null)) d.midi = mid(ms);
  });
  // 2d. joins: a note that starts only because the pitch moved (no new attack in the loudness) is
  // joined to the note before it when (a) that note was short and the move was under a semitone (a
  // scoop into the note: it takes the later, settled pitch), or (b) both settle on the same pitch
  // (a wobble in the middle of a held note).
  for (let k = det.length - 1; k > 0; k--) {
    const a = det[k - 1], b = det[k];
    if (!b.pitchOnly) continue;
    // (c) pitch is read only about every 120 ms, so a note's first reading can come more than
    // 0.1 s after it starts (seen on a held high note). Then the note has no pitch and its readings
    // became a separate "pitch-only" piece: if that piece starts while the note still sounds, it
    // is the same note, so the note gets its pitch (otherwise a correct note was marked wrong).
    if (a.midi == null && !a.pitchOnly && b.midi != null && b.t < a.end && b.t - a.t < 0.25) {
      a.midi = b.midi; a.end = Math.max(a.end, b.end); det.splice(k, 1); continue;
    }
    if (a.midi == null || b.midi == null) continue;
    const scoop = isScoop(b.t - a.t, Math.abs(b.midi - a.midi));
    const wobble = Math.abs(b.midi - a.midi) < 0.4;
    if (scoop || wobble) { if (scoop) a.midi = b.midi; a.end = Math.max(a.end, b.end); det.splice(k, 1); }
  }
  return { late, env, floor, peak, thr, det };
}

// Space-bar taps: each tap (audio-clock seconds) is a heard note with no pitch. Taps more than a
// little before the first beat belong to the count-in and are ignored.
function grTapDetect(taps, q, T0, end) {
  const lo = T0 - Math.min(0.25, 0.5 * q);
  const det = taps.filter(t => t >= lo && t <= end).sort((a, b) => a - b).map(t => ({ t, end: t, midi: null, tap: true }));
  return { late: [], env: [], floor: 0, peak: 0, thr: 0, det };
}

// Pure analysis: frames = [{t (seconds), rms, f (Hz or -1)}] from the microphone.
// Grading strictness / forgivingness — independent Rhythm (rushing/dragging) and Pitch (cents) sliders.
// Each runs 0 (Very Forgiving) -> 50 (Standard, exact historical default) -> 100 (Very Strict).
function grStrictLabel(lv) {
  return lv <= 15 ? 'Very Forgiving' : lv <= 38 ? 'Forgiving' : lv <= 62 ? 'Standard' : lv <= 85 ? 'Strict' : 'Very Strict';
}
function grStrictnessValues() {
  const s = (typeof S !== 'undefined' && S?.settings) ? S.settings : null;
  const fallback = (s?.gradeStrictness != null && isFinite(+s.gradeStrictness)) ? +s.gradeStrictness : 50;
  const clamp100 = v => Math.max(0, Math.min(100, isFinite(+v) ? +v : fallback));
  return {
    rhythm: clamp100(s?.gradeStrictRhythm ?? fallback),
    pitch: clamp100(s?.gradeStrictPitch ?? fallback),
  };
}
function grStrictnessValue() {
  const v = grStrictnessValues();
  return Math.round((v.rhythm + v.pitch) / 2);
}
function grStrictnessSpec(level = null, tempo = 80) {
  const cur = grStrictnessValues();
  let rLv, pLv;
  if (level && typeof level === 'object') {
    rLv = Math.max(0, Math.min(100, Number(level.rhythm ?? cur.rhythm)));
    pLv = Math.max(0, Math.min(100, Number(level.pitch ?? cur.pitch)));
  } else if (level != null && isFinite(+level)) {
    rLv = pLv = Math.max(0, Math.min(100, +level));
  } else {
    rLv = cur.rhythm;
    pLv = cur.pitch;
  }
  const bpm = Math.max(30, Math.min(240, Number(tempo) || 80));
  const q = 60 / bpm;
  // Default Standard (50) = ±100 ms rushing/dragging and ±60¢ pitch variance.
  // Scales smoothly from Very Forgiving (0: ±250 ms / ±100¢) to Very Strict (100: ±40 ms / ±25¢).
  // Tuned on real takes (tests/fixtures/takes): correctly sung notes land up to ~60¢ off, real wrong
  // notes 270¢+. The mic is read about every 29 ms and pitch is only that exact, so tighter than
  // ±40 ms / ±25¢ marks good singing wrong.
  const rhythmMs = Math.round(rLv <= 50 ? 250 - (rLv / 50) * 150 : 100 - ((rLv - 50) / 50) * 60);
  const rhythmSec = rhythmMs / 1000;
  const pitchCents = Math.round(pLv <= 50 ? 100 - (pLv / 50) * 40 : 60 - ((pLv - 50) / 50) * 35);
  const pitchSemitones = pitchCents / 100;
  const rhythmLabel = grStrictLabel(rLv);
  const pitchLabel = grStrictLabel(pLv);
  const label = rhythmLabel === pitchLabel ? rhythmLabel : `R: ${rhythmLabel} · P: ${pitchLabel}`;
  const beatPct = Math.round((rhythmSec / q) * 100);
  return {
    level: Math.round((rLv + pLv) / 2),
    rhythmLevel: Math.round(rLv),
    pitchLevel: Math.round(pLv),
    label,
    rhythmLabel,
    pitchLabel,
    rhythmSec,
    pitchSemitones,
    beatPct,
    rhythmMs,
    pitchCents,
  };
}
function grStrictnessRhythmText(sp, tempo = 80) {
  return `Rushing/dragging leeway: ±${sp.rhythmMs} ms (±${sp.beatPct}% of a beat at ${Math.round(Number(tempo) || 80)} BPM)`;
}
function grStrictnessPitchText(sp) {
  return `Pitch variance leeway: ±${sp.pitchCents}¢`;
}
function setGrStrictness(kind, v) {
  // Backward-compatible: setGrStrictness(50) sets both; setGrStrictness('rhythm'|'pitch', 50) sets one.
  if (typeof kind === 'number' || (typeof kind === 'string' && kind !== 'rhythm' && kind !== 'pitch')) {
    const lv = Math.max(0, Math.min(100, Math.round(Number(kind) || 0)));
    setGrStrictness('rhythm', lv);
    setGrStrictness('pitch', lv);
    return lv;
  }
  const lv = Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
  if (typeof S !== 'undefined' && S?.settings) {
    if (kind === 'rhythm') S.settings.gradeStrictRhythm = lv;
    else S.settings.gradeStrictPitch = lv;
    S.settings.gradeStrictness = grStrictnessValue();
    if (typeof save === 'function') save();
  }
  if (typeof document !== 'undefined') {
    document.querySelectorAll('.gr-strict-wrap').forEach(wrap => {
      const tempo = Number(wrap.dataset.tempo) || 80;
      const sp = grStrictnessSpec(null, tempo);
      const rInp = wrap.querySelector('input[data-gr-strict="rhythm"]');
      if (rInp && +rInp.value !== sp.rhythmLevel) rInp.value = sp.rhythmLevel;
      const pInp = wrap.querySelector('input[data-gr-strict="pitch"]');
      if (pInp && +pInp.value !== sp.pitchLevel) pInp.value = sp.pitchLevel;
      const rLbl = wrap.querySelector('.gr-strict-rlbl');
      if (rLbl) rLbl.textContent = sp.rhythmLabel;
      const pLbl = wrap.querySelector('.gr-strict-plbl');
      if (pLbl) pLbl.textContent = sp.pitchLabel;
      const rInfo = wrap.querySelector('.gr-strict-rinfo');
      if (rInfo) rInfo.textContent = grStrictnessRhythmText(sp, tempo);
      const pInfo = wrap.querySelector('.gr-strict-pinfo');
      if (pInfo) pInfo.textContent = grStrictnessPitchText(sp);
    });
    if (typeof window !== 'undefined' && typeof window.__onGrStrictnessChange === 'function') {
      try { window.__onGrStrictnessChange(grStrictnessValues()); } catch { }
    }
  }
  return lv;
}
function grStrictnessSlider(tempo = 80) {
  const bpm = Math.round(Number(tempo) || 80);
  const sp = grStrictnessSpec(null, bpm);
  return `<div class="gr-strict-wrap" data-tempo="${bpm}" style="display:flex;flex-direction:column;gap:8px;width:100%">
    <div style="display:flex;flex-direction:column;gap:2px">
      <label style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><strong>Rhythm strictness</strong>
        <span class="small muted">Forgiving</span>
        <input type="range" min="0" max="100" step="1" value="${sp.rhythmLevel}" data-gr-strict="rhythm" style="flex:1;min-width:110px;max-width:210px">
        <span class="small muted">Strict</span>
        <b class="gr-strict-lbl gr-strict-rlbl">${sp.rhythmLabel}</b>
      </label>
      <div class="small muted gr-strict-info gr-strict-rinfo">${grStrictnessRhythmText(sp, bpm)}</div>
    </div>
    <div style="display:flex;flex-direction:column;gap:2px">
      <label style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><strong>Pitch strictness</strong>
        <span class="small muted">Forgiving</span>
        <input type="range" min="0" max="100" step="1" value="${sp.pitchLevel}" data-gr-strict="pitch" style="flex:1;min-width:110px;max-width:210px">
        <span class="small muted">Strict</span>
        <b class="gr-strict-lbl gr-strict-plbl">${sp.pitchLabel}</b>
      </label>
      <div class="small muted gr-strict-info gr-strict-pinfo">${grStrictnessPitchText(sp)}</div>
    </div>
  </div>`;
}
if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('input', e => {
    const k = e.target.getAttribute?.('data-gr-strict');
    if (k === 'rhythm' || k === 'pitch') {
      e.stopPropagation();
      setGrStrictness(k, e.target.value);
    }
  }, true);
}

// Singing over a written rest counts against the singer (Logan's call, 2026-12-14). Only steady sung
// pitch counts, at least half of the rest away from its edges, so a breath, a consonant or a note let
// go a little late is not marked. The note before the rest (the one held over it) is marked
// 'timing', half rhythm credit like a note sung early or late; the gradebook recounts scores from
// these marks, so it agrees. A note already marked late or missed is not marked twice.
// beat0: the time of beat 0 in the singer's own pulse. Returns how many rests were sung over, and adds
// each rest sung over to hits ({...rest, i: the note charged}) so the rest itself gets the mark.
// n.restOnly: the rest was that note's only slip, so the note keeps its own color on the music.
function grMarkOverRests(late, thr, notes, exp, rests, q, beat0, end, rhythmSec, hits) {
  if (!rests?.length || !late.length || !notes.length) return 0;
  const spans = [];   // rests in a row are one silence
  rests.slice().sort((a, b) => a.t - b.t).forEach(r => {
    const l = spans[spans.length - 1];
    if (l && r.t <= l.end + 1e-6) { l.end = Math.max(l.end, r.t + r.len); l.rests.push(r); } else spans.push({ t: r.t, end: r.t + r.len, rests: [r] });
  });
  const margin = Math.max(0.1, rhythmSec);
  let count = 0;
  for (const s of spans) {
    const a = beat0 + s.t * q + margin, b = beat0 + s.end * q - margin;
    if (b - a < 0.15 || b > end) continue;
    const inRest = late.filter(fr => fr.t >= a && fr.t <= b);
    if (inRest.length < 3) continue;
    if (inRest.filter(fr => fr.f > 0 && fr.rms >= thr).length < 0.5 * inRest.length) continue;
    count++;
    let i = -1; exp.forEach((e, k) => { if (e.t < s.t) i = k; });
    const ni = i >= 0 ? i : 0, n = notes[ni];
    n.overRest = true;
    for (const r of s.rests) hits.push({ bar: n.bar, ...r, i: ni });   // rests from grStart carry their own bar and beat
    if (n.status === 'ok' || n.status === 'pitch') { n.status = 'timing'; n.restOnly = true; }
  }
  return count;
}

// Tap takes: one tap per note (Logan's call, 2026-12-18). Without this, tapping as fast as possible
// put a tap near every note and scored 100%. Each tap that matched no note belongs to the written note
// before it (or the next note, when it lands just before that one, like a double-tap a hair early).
// A tap inside a rest belongs to the rest instead, and the rest gets the mark; the note before the
// rest pays for each tap in it. Each extra tap, in a rest or not, is one
// slip: one costs the note half its credit, like a note a bit early or late; two or more cost all
// of it, and the note is unmatched so every view (student card, teacher review, gradebook) marks it
// the same way. n.extraTaps: extra taps outside rests; n.restTaps: taps inside rests; n.restOnly: a
// tapped rest was the note's only slip, so the note keeps its own color. Adds each tapped rest to
// hits ({...rest, i: the note charged}) and returns how many rests were tapped in.
function grMarkExtraTaps(det, notes, exp, rests, q, beat0, rhythmSec, hits) {
  if (!notes.length || !exp.length) return 0;
  const used = new Set(notes.map(n => n.match).filter(Boolean));
  const near = Math.max(0.15, rhythmSec);   // seconds before a note that still count as that note's
  const margin = Math.max(0.1, rhythmSec);  // a rest's edges, where a late or early tap is forgiven
  const tapped = new Map();   // rest -> { i: the note charged, k: taps in it }
  det.forEach((d, j) => {
    if (used.has(d)) return;
    // a second finger or a palm on the Tap pad lands within a few ms of the real tap: not a tap of its own
    if ((j > 0 && d.t - det[j - 1].t < 0.05) || (det[j + 1] && det[j + 1].t - d.t < 0.05 && used.has(det[j + 1]))) return;
    const t = d.t - beat0;
    // when the note before already has its tap, an extra tap on the rest's beat (or a hair before it, as
    // taps on a beat often are) is in the rest too: a slip either way, but the mark belongs on the rest.
    // Never more than halfway back to that note. Otherwise it may be that note's late tap.
    const restFrom = r => {
      let i = -1; exp.forEach((e, k) => { if (e.t < r.t) i = k; });
      return !notes[i]?.match ? r.t * q + margin : r.t * q - Math.min(near, 0.5 * (r.t - exp[i].t) * q);
    };
    const r = (rests || []).find(r => t >= restFrom(r) && t <= (r.t + r.len) * q - margin);
    if (r) {
      if (!tapped.has(r)) { let i = 0; exp.forEach((e, k) => { if (e.t < r.t) i = k; }); tapped.set(r, { i, k: 0 }); }
      tapped.get(r).k++;
      return;
    }
    let i = 0; exp.forEach((e, k) => { if (e.t * q <= t + near) i = k; });
    notes[i].extraTaps = (notes[i].extraTaps || 0) + 1;
  });
  for (const [r, { i, k }] of tapped) { notes[i].restTaps = (notes[i].restTaps || 0) + k; hits.push({ bar: notes[i].bar, ...r, i }); }
  for (const n of notes) {
    const slips = (n.extraTaps || 0) + (n.restTaps || 0);
    if (n.extraTaps) n.taps = n.extraTaps + (n.match ? 1 : 0);   // how many taps the note got, for the card
    if (!slips || !n.match) continue;
    // n.lost: tapped, but its slips cost all of it (so the card doesn't say "no tap")
    if (slips >= 2) { n.match = null; n.status = 'missed'; n.errMs = null; n.lost = true; }
    else if (n.status === 'ok' || n.status === 'pitch') { n.status = 'timing'; if (!n.extraTaps) n.restOnly = true; }
  }
  return tapped.size;
}
// Whether a note got extra taps worth telling (a missed note with one stray tap nearby is just missed).
const grHasExtraTaps = n => (n.taps || 0) >= 2;
const grExtraTapText = n => `${n.taps} taps, should be one`;

// Returns the rhythm and pitch results, one entry per expected note, and the notes played that were not written.
// lat (seconds, optional): the expected delay between a written beat and hearing it sung on time
// (speaker delay + the Sound / playhead sync setting). Without it, any steady lateness is forgiven.
// taps (optional): space-bar tap times instead of microphone frames (rhythm only).
// opts.writtenKey: the singer heard a starting tone, so they must sing in the written key (any octave).
// opts.rests: the written rests [{t, len}] in beats, so singing over one can be marked.
function grAnalyze(frames, exp, q, T0, end, gradePitch, lat = null, taps = null, strictness = null, opts = {}) {
  if (taps) gradePitch = false;
  const spec = grStrictnessSpec(strictness ?? grStrictnessValues(), q > 0 ? 60 / q : 80);
  let readings = taps ? [] : frames.filter(fr => fr.t >= T0 - 0.1 && fr.t <= end);
  if (opts.flute && gradePitch) {
    // A clear flute tone often trails into a noisy lower pitch. Keep the loudness
    // for timing and keep softer, breathier passages when no clearer pitch is nearby.
    const clear = readings.filter(fr => fr.f > 0 && fr.clarity >= 0.9);
    // Leave the middle of even the shortest written note outside its neighbors' reach.
    const shortest = exp.reduce((len, e) => Math.min(len, e.len), 1);
    const radius = Math.min(0.35, 0.4 * shortest * q);
    let j = 0;
    readings = readings.map(fr => {
      while (j < clear.length && clear[j].t < fr.t - radius) j++;
      return fr.f > 0 && fr.clarity < 0.9 && clear[j]?.t <= fr.t + radius ? { ...fr, f: -1 } : fr;
    });
  }
  const { late, env, floor, peak, thr, det } = taps ? grTapDetect(taps, q, T0, end) : grDetect(readings, q, end);
  const mid = a => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  // 3. timing offset: median gap between each written note and the nearest heard onset
  // Every offset from a little early to well late is tried; the one that lines up the most written
  // notes with a heard onset wins (ties go to the smaller offset). Taking the nearest onset
  // instead can lock onto the note before or after when the singer is steadily late.
  // Timing is always measured against the singer's own steady pulse: speaker and mic delays differ
  // from Mac to Mac and from take to take, so comparing with a fixed delay gave inconsistent scores.
  const base = 0, hit = Math.max(0.05, Math.min(0.08, 0.2 * q));
  const nearest = c => exp.map(e => { let b = null; for (const d of det) { const g = d.t - (T0 + e.t * q + c); if (Math.abs(g) <= hit && (b === null || Math.abs(g) < Math.abs(b))) b = g; } return b; }).filter(g => g !== null);
  // Flute takes use a soft score instead of a hard count. Each written note adds how close its nearest onset
  // lands (full credit when on the offset, none beyond W). A hard count flips between two stretches of a
  // band that drifts (370 ms vs. 580 ms on the same 76 bpm take). The soft score peaks in the middle of
  // the drift, and the offset is then the median of the onsets around that peak. Choir and tap takes keep
  // the hard count.
  const soft = !!opts.flute && gradePitch, W = Math.max(0.1, 0.25 * q);
  const softScore = c => exp.reduce((sum, e) => {
    let s = 0;
    for (const d of det) { const g = Math.abs(d.t - (T0 + e.t * q + c)); if (g < W) s = Math.max(s, 1 - g / W); }
    return sum + s;
  }, 0);
  let bestC = base, bestN = -Infinity;
  for (let c = -0.15; c <= 0.8 + 1e-9; c += 0.01) {
    const k = soft ? softScore(c) : nearest(c).length;
    if (k > bestN + 1e-9 || (Math.abs(k - bestN) <= 1e-9 && Math.abs(c - base) < Math.abs(bestC - base))) { bestN = k; bestC = c; }
  }
  if (soft) {
    // median of every written note's nearest onset within 2W (not cut off at W, so a drift isn't lopsided)
    const near = exp.map(e => { let b = null; for (const d of det) { const g = d.t - (T0 + e.t * q + bestC); if (Math.abs(g) < 2 * W && (b === null || Math.abs(g) < Math.abs(b))) b = g; } return b; }).filter(g => g !== null).sort((x, y) => x - y);
    if (near.length) bestC += near.length % 2 ? near[(near.length - 1) / 2] : (near[near.length / 2 - 1] + near[near.length / 2]) / 2;
  }
  // In a steady scale, a late entrance can line up just as well one beat away.
  // Require several distinct pitches and a clear majority before changing the clock.
  if (opts.band && gradePitch && exp.length >= 6 && exp.every(e => e.len === 1 && e.midi != null)
      && new Set(exp.map(e => e.midi)).size >= 4) {
    const support = c => {
      let count = 0;
      for (const e of exp) {
        const target = T0 + e.t * q + c;
        let closest = null, gap = 0.42 * q;
        for (const d of det) {
          const g = Math.abs(d.t - target);
          if (g < gap) { closest = d; gap = g; }
        }
        if (closest?.midi != null && Math.abs(closest.midi - e.midi) <= 0.75) count++;
      }
      return count;
    };
    const initial = support(bestC);
    if (initial < exp.length / 2) {
      let votes = initial, candidate = bestC;
      for (let c = -0.15; c <= 0.8; c += 0.02) {
        const n = support(c);
        if (n > votes || (n === votes && nearest(c).length > nearest(candidate).length)) {
          candidate = c; votes = n;
        }
      }
      if (votes > exp.length / 2 && votes >= initial + 3 && Math.abs(candidate - bestC) > q * 0.45) bestC = candidate;
    }
  }
  const diffs = nearest(bestC);
  const med = a => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  // Flute takes were already centred above; a second upper-median nudge here would tilt the offset again.
  const heardOffset = bestC + (soft ? 0 : med(diffs));
  const offset = heardOffset, latUsed = false;
  // 4. match each written note to one heard onset, closest first, within a window
  const used = new Set(); const notes = [];
  // The first note gets half again as much room: the singer has no steady beat of their own yet, and a
  // soft start is heard a little after it begins. On 2026-12-14's class takes, first notes 190–240 ms
  // off were all sung fine; real late entrances were 600 ms+.
  const noteTol = e => Math.max(0.01, Math.min(spec.rhythmSec, Math.max(0.035, 0.45 * e.len * q))) * (e === exp[0] ? 1.5 : 1);
  for (let i = 0; i < exp.length; i++) {
    const e = exp[i], target = T0 + e.t * q + offset, tol = noteTol(e);
    const win = Math.max(tol, 0.5 * e.len * q, 0.25 * q);
    const nextE = exp[i + 1], nextTarget = nextE ? T0 + nextE.t * q + offset : Infinity;
    const nextWin = nextE ? Math.max(noteTol(nextE), 0.5 * nextE.len * q, 0.25 * q) : 0;
    let bj = -1, bd = Infinity;
    det.forEach((d, j) => {
      if (used.has(j)) return;
      const g = Math.abs(d.t - target);
      if (g > win || g >= bd) return;
      // Don't let an earlier note steal the only onset that sits closer to the very next written note
      if (nextE && Math.abs(d.t - nextTarget) + 0.01 < g) {
        const otherForNext = det.some((d2, k) => k !== j && !used.has(k) && Math.abs(d2.t - nextTarget) <= nextWin);
        if (!otherForNext) return;
      }
      bd = g; bj = j;
    });
    const n = { bar: e.bar, idx: e.idx, written: e.midi, status: 'missed', errMs: null, cents: null, match: null };
    if (bj >= 0) { used.add(bj); n.match = det[bj]; n.errMs = Math.round((det[bj].t - target) * 1000); n.status = Math.abs(det[bj].t - target) <= tol ? 'ok' : 'timing'; }
    notes.push(n);
  }
  // 4a. rhythm only: spoken syllables ("ti-ka-ti-ka") often run together with no quiet between them.
  // opts.syllables are syllable starts found in the recording (gr-onset.js). A written note that
  // matched nothing (or only loosely), in the middle of a sound that began earlier, takes the syllable
  // start closest to it. Only near written notes, so loudness wobble in a held note is never a note.
  const runSyllableSplit = () => {
    const syl = opts.syllables; if (!syl?.length || taps) return;
    const within = t => det.find(d => d.t < t && d.end > t);
    notes.forEach((n, i) => {
      if (n.match && n.status !== 'timing') return;
      const e = exp[i], target = T0 + e.t * q + offset, tol = noteTol(e), win = Math.max(tol, 0.25 * q);
      let best = null;
      for (const t of syl) {
        if (Math.abs(t - target) > win || !within(t) || det.some(d => Math.abs(d.t - t) < 0.07)) continue;
        if (best === null || Math.abs(t - target) < Math.abs(best - target)) best = t;
      }
      if (best === null || (n.match && Math.abs(best - target) >= Math.abs(n.match.t - target))) return;
      const p = within(best), nd = { t: best, end: p.end, midi: null, syllable: true };
      p.end = best; det.push(nd); det.sort((a, b) => a.t - b.t);
      n.match = nd; n.errMs = Math.round((best - target) * 1000); n.status = Math.abs(best - target) <= tol ? 'ok' : 'timing';
    });
  };
  // 4b. guided split: a written note that matched nothing, while the note before it was still
  // sounding, is looked for inside that note: where the sung pitch moves by the written step
  // (e.g. F down to E), or where a consonant loudness dip re-articulates the note. A smooth glide
  // between close notes has no clear jump to find otherwise, and the two notes were graded as one.
  const runGuidedSplit = () => {
    if (!gradePitch) { runSyllableSplit(); return; }
    const pitched = late.filter(fr => fr.f > 0).map(fr => ({ t: fr.t, m: 69 + 12 * Math.log2(fr.f / 440) }));
    notes.forEach((n, i) => {
      // also retried for a note matched only loosely (outside the on-time margin): a split inside
      // the note before it, closer to where this note is written, is the better match
      if ((n.match && n.status !== 'timing') || i === 0 || exp[i].midi == null || exp[i - 1].midi == null) return;
      const p = notes[i - 1].match; if (!p || p.midi == null || p === n.match) return;
      const e = exp[i], target = T0 + e.t * q + offset, tol = noteTol(e);
      // search up to the next sung note that matched a written one (leftover sounds don't stop it)
      const matchedLater = new Set(notes.slice(i + 1).map(x => x.match).filter(Boolean));
      const win = Math.max(tol, 0.5 * e.len * q, 0.25 * q), nextOn = det.find(d => d.t > p.t + 1e-6 && matchedLater.has(d))?.t ?? end;
      const split = t => {
        if (n.match && Math.abs(t - target) >= Math.abs(n.match.t - target)) return false;   // not better than what it has
        let before = pitched.filter(r => r.t > p.t + 0.04 && r.t < t - 0.01).map(r => r.m);
        if (before.length < 2) before = pitched.filter(r => r.t >= p.t - 0.04 && r.t < t).map(r => r.m);
        let after = pitched.filter(r => r.t >= t + 0.02 && r.t < Math.min(nextOn, t + 0.4)).map(r => r.m);
        if (!after.length) after = pitched.filter(r => r.t >= t && r.t < nextOn).map(r => r.m);
        const nd = { t, end: p.end > t ? p.end : end, midi: after.length ? mid(after) : p.midi, guided: true };
        p.end = t; if (before.length >= 1) p.midi = mid(before);
        det.push(nd); det.sort((a, b) => a.t - b.t);
        n.match = nd; n.errMs = Math.round((t - target) * 1000); n.status = Math.abs(t - target) <= tol ? 'ok' : 'timing';
        return true;
      };
      const tryDip = () => {
        const lo = Math.max(p.t + 0.1, target - win), hi = Math.min(nextOn, target + win);
        const span = late.map((fr, k) => [fr, env[k]]).filter(([fr]) => fr.t >= p.t + 0.06 && fr.t <= hi);
        if (!span.length) return false;
        const level = mid(span.map(([, v]) => v)), inWin = span.filter(([fr]) => fr.t >= lo);
        if (!inWin.length) return false;
        const [dipFr, dipV] = inWin.reduce((a, b) => b[1] < a[1] ? b : a);
        const back = inWin.find(([fr, v]) => fr.t > dipFr.t && v >= dipV + 0.5 * (level - dipV));
        if (dipV <= 0.85 * level && back) return split(back[0].t);
        return false;
      };
      const tryJoined = (markJoined) => {
        const at = pitched.filter(r => Math.abs(r.t - target) <= Math.max(0.12, tol)).map(r => r.m);
        if (at.length >= 2 && Math.abs(mid(at) - p.midi) < 0.5 && (p.end > target || nextOn > target + tol)) {
          const nd = { t: target, end: p.end > target ? p.end : end, midi: mid(at), joined: markJoined };
          p.end = target;
          det.push(nd); det.sort((a, b) => a.t - b.t);
          n.match = nd; n.errMs = 0; n.status = 'ok'; if (markJoined) n.joined = true;
          return true;
        }
        return false;
      };
      if (e.midi === exp[i - 1].midi) {
        if (tryDip()) return;
        tryJoined(true);
        return;
      }
      // where, inside the previous note, the sung pitch moves furthest in the written direction
      // (median of the readings before vs. after). Context readings may sit just outside [lo, hi]
      // so short eighth notes or slightly early/late vowels still have enough readings on both sides.
      const step = e.midi - exp[i - 1].midi, dir = Math.sign(step);
      const lo = Math.max(p.t + 0.06, target - win), hi = Math.min(nextOn - 0.02, target + win);
      const cand = pitched.filter(r => r.t >= p.t - 0.04 && r.t <= nextOn);
      const needMove = Math.min(0.55, Math.max(0.25, 0.3 * Math.abs(step)));
      let bestK = -1, bestMove = 0;
      for (const w of [3, 5, 2]) {
        for (let k = 1; k < cand.length; k++) {
          if (cand[k].t < lo || cand[k].t > hi) continue;
          const bSlice = cand.slice(Math.max(0, k - w), k), aSlice = cand.slice(k, Math.min(cand.length, k + w));
          if (w >= 3 ? (bSlice.length < 2 || aSlice.length < 2) : (bSlice.length < 1 || aSlice.length < 1)) continue;
          const move = (mid(aSlice.map(r => r.m)) - mid(bSlice.map(r => r.m))) * dir;
          if (move > bestMove) { bestMove = move; bestK = k; }
        }
        if (bestK >= 0 && bestMove >= needMove && w >= 3) break;
      }
      if (bestK >= 0 && bestMove >= needMove && split(cand[bestK].t)) return;
      // Fallback: if the singer re-articulated with a consonant dip (e.g. sang the same pitch on two
      // different written notes) or held their voice steadily right through this beat, hear the note
      // and grade the pitch actually sung instead of marking it "not heard".
      if (tryDip()) return;
      if (!n.match) tryJoined(false);
    });
  };
  runGuidedSplit();
  // 4c. a written note still unmatched, with a sung note nearby that matched nothing (up to about
  // a beat and a quarter away, and in order between its neighbours): the note was sung, just early
  // or late. It is marked as a timing error with how far off it was, not as "not heard".
  {
    const used = new Set(notes.filter(n => n.match).map(n => n.match));
    notes.forEach((n, i) => {
      if (n.match) return;
      const e = exp[i], target = T0 + e.t * q + offset, reach = Math.max(1.25 * q, 0.6 * e.len * q);
      const lo = notes.slice(0, i).reverse().find(x => x.match)?.match.t ?? -Infinity;
      const hi = notes.slice(i + 1).find(x => x.match)?.match.t ?? Infinity;
      // prefer a sung note whose pitch fits this written note (by the step from the note before),
      // so an early note isn't confused with the scoop into the next one
      const pi = notes.slice(0, i).map((x, k) => [x, k]).reverse().find(([x, k]) => x.match?.midi != null && exp[k].midi != null);
      const want = pi && e.midi != null ? pi[0].match.midi + (e.midi - exp[pi[1]].midi) : null;
      const fits = d => want == null || d.midi == null ? false : Math.abs(d.midi - want) < 0.6;
      let best = null;
      for (const d of det) {
        if (used.has(d) || d.t <= lo || d.t >= hi || Math.abs(d.t - target) > reach) continue;
        if (!best || fits(d) && !fits(best) || fits(d) === fits(best) && Math.abs(d.t - target) < Math.abs(best.t - target)) best = d;
      }
      if (best) { used.add(best); n.match = best; n.errMs = Math.round((best.t - target) * 1000); n.status = 'timing'; }
    });
    runGuidedSplit();   // second pass: split any still-unmatched note whose predecessor matched in 4c
  }
  // 4d. settling in: a pitch change of under a semitone that matched nothing, in the first half of a
  // written note, is that note settling after a scoop. The note takes the settled pitch.
  {
    const used = new Set(notes.filter(n => n.match).map(n => n.match));
    notes.forEach((n, i) => {
      const a = n.match; if (!a || a.midi == null) return;
      const half = 0.5 * exp[i].len * q;
      const b = det.find(d => !used.has(d) && d.pitchOnly && d.t > a.t && d.t - a.t <= half && d.midi != null && Math.abs(d.midi - a.midi) < 1.0);
      if (b) { a.midi = b.midi; det.splice(det.indexOf(b), 1); }
    });
  }
  // 5. pitch: one common shift (any key, any octave) is allowed, so only the relative pitches count.
  // The shift includes the octave, so a leap sung to the wrong octave is marked, not passed.
  // With opts.writtenKey only the octave is free (see keyOff below).
  let keyOff = 0;
  if (gradePitch) {
    const fold = x => ((x + 6) % 12 + 12) % 12 - 6;
    const raw = [];
    notes.forEach((n, i) => { if (n.match && n.match.midi != null && exp[i].midi != null) raw.push(n.match.midi - exp[i].midi); });
    // not rounded to a whole semitone: singing a whole example 40¢ below the starting tone is a
    // fine key to sing in, and rounding it pushed half the notes past the ±50¢ limit
    // The key the singer used. The first note is sung from the starting tone, so it sets the key,
    // unless clearly more notes agree on another one (2+ more, and at least half of all notes:
    // e.g. a scooped first note). Taking the most common offset alone could pick a key nobody sang
    // in: a melody sung all on C was graded as if sung in D or E.
    let cls = 0;
    if (raw.length) {
      const fr = raw.map(fold), count = c => fr.filter(x => Math.abs(fold(x - c)) <= 0.6).length;
      let best = fr[0], bestN = count(fr[0]);
      const firstN = bestN;
      for (const c of fr) { const k = count(c); if (k > bestN) { bestN = k; best = c; } }
      if (!(bestN >= firstN + 2 && bestN >= fr.length / 2)) best = fr[0];
      const agree = fr.filter(x => Math.abs(fold(x - best)) <= 0.6).map(x => best + fold(x - best));
      cls = med(agree);
    }
    // Given a starting tone, the singer must use the written key (Logan's call, 2026-12-14); any octave
    // is fine. Off overall by no more than the pitch leeway (at least a half step) still counts as that
    // key, so a slightly flat singer isn't marked wrong; further off, every note is heard against the
    // written key instead.
    const ownCls = cls;   // the key the singer actually used (for the card's "right in your own key" count)
    if (opts.writtenKey && raw.length && Math.abs(fold(cls)) > Math.max(0.5, spec.pitchSemitones)) { keyOff = Math.round(fold(cls)); cls = 0; }
    // Which way to call it. By note names alone, 7 half steps low is the same key as 5 high (an octave
    // down), so for a 4th or 5th off, the octave actually sung decides, measured from the starting tone
    // the singer heard (or the octave below it, for voices singing treble an octave down).
    if (Math.abs(keyOff) >= 5) {
      const e0 = exp.find(e => e.midi != null), sung = ownCls + 12 * Math.round((med(raw) - ownCls) / 12);
      const d = sung - (grCueMidi(e0.midi) - e0.midi), t = Math.round(d - 12 * Math.trunc(d / 12));
      if (t && Math.abs(t) < 12) keyOff = t;
    }
    const shift = cls + 12 * (raw.length ? med(raw.map(d => Math.round((d - cls) / 12))) : 0);
    // Singers often sink (or rise) slowly over an example. Each note is heard against where the last
    // few correct notes were, so slow drift isn't counted as wrong notes; it's reported once instead.
    // Only correct notes move the reference, so a wrong note (or a wrong passage) can't pull it along.
    let ref = 0; const okR = [];
    notes.forEach((n, i) => {
      if (!n.match || exp[i].midi == null) return;
      if (n.match.midi == null) { n.pitch = 'none'; if (n.status === 'ok') n.status = 'pitch'; return; }
      const r = n.match.midi - exp[i].midi - shift, rf = fold(r - ref) + ref;   // residual, in semitones
      n.cents = Math.round((rf - ref) * 100);
      n.sungAs = grName(n.match.midi - shift - ref);                  // the note heard, in the written key
      n.octave = Math.round((r - rf) / 12);
      const ignoreOct = typeof S !== 'undefined' && !!S?.settings?.grIgnoreOctave;
      n.pitch = Math.abs(rf - ref) > spec.pitchSemitones ? 'wrong' : (n.octave && !ignoreOct) ? 'octave' : 'ok';   // pitch leeway set by grading strictness (Standard ±60¢, Very Strict ±25¢)
      if (n.pitch !== 'wrong') { okR.push(rf); if (spec.pitchLevel <= 85 && okR.length >= 3) ref = med(okR.slice(-3)); }   // allow gentle drift tracking except on Very Strict (slider above 85), as before
      if (n.status === 'ok' && n.pitch !== 'ok') n.status = 'pitch';
    });
    var driftCents = okR.length >= 4 ? Math.round((med(okR.slice(-3)) - med(okR.slice(0, 3))) * 100) : null;
    // Sung in another key: how many notes were right in the key the singer chose. Only for the card's
    // wording ("your notes moved the right way"); the score stays against the written key.
    if (keyOff) {
      var ownKey = { ok: 0, of: 0 };
      notes.forEach((n, i) => {
        if (!n.match || n.match.midi == null || exp[i].midi == null) return;
        n.ownOk = Math.abs(fold(n.match.midi - exp[i].midi - ownCls)) <= spec.pitchSemitones;
        ownKey.of++; if (n.ownOk) ownKey.ok++;
      });
    }
  }
  const restHits = [];   // the rests sung, played or tapped over, each marked on the music
  const overRests = gradePitch ? grMarkOverRests(late, thr, notes, exp, opts.rests, q, T0 + offset, end, spec.rhythmSec, restHits)
    : taps ? grMarkExtraTaps(det, notes, exp, opts.rests, q, T0 + offset, spec.rhythmSec, restHits) : 0;
  const N = exp.length || 1;
  // Same scoring as Online Homework's gradebook (Logan's call, 2026-11-23): a note a bit early or late
  // ('timing') earns half rhythm credit, and keeps its pitch credit when the pitch was right.
  const rhythmOk = notes.filter(n => n.status === 'ok' || n.status === 'pitch').length
    + 0.5 * notes.filter(n => n.status === 'timing').length;
  const pitchOk = gradePitch ? notes.filter(n => n.status === 'ok' || (n.status === 'timing' && n.pitch === 'ok')).length : null;
  // Rhythm only: a speaking voice rises and falls on its own ("taaa-ah"), so a change of pitch that
  // matched no written note is not an extra sound.
  if (!gradePitch && !taps) {
    const matched = new Set(notes.map(n => n.match));
    for (let k = det.length - 1; k >= 0; k--) if (det[k].pitchOnly && !matched.has(det[k])) det.splice(k, 1);
  }
  const extra = det.length - notes.filter(n => n.match).length;
  const span = taps ? (taps.length ? Math.max(...taps) - Math.min(...taps) : 0) : frames.length ? frames[frames.length - 1].t - frames[0].t : 0;
  return {
    rhythmPct: Math.round(100 * rhythmOk / N),
    pitchPct: gradePitch ? Math.round(100 * pitchOk / N) : null,
    offsetMs: Math.round((latUsed ? heardOffset - lat : offset) * 1000), latUsed, extra, notes, total: N, driftCents: gradePitch ? driftCents : null,
    keyOff, keyRule: !!(gradePitch && opts.writtenKey), overRests, restHits, ownKey: keyOff ? ownKey : null,
    band: !!opts.band, input: taps ? 'tap' : 'mic', T0, q, offsetSec: offset,
    strictness: { level: spec.level, rhythmLevel: spec.rhythmLevel, pitchLevel: spec.pitchLevel, label: spec.label, rhythmLabel: spec.rhythmLabel, pitchLabel: spec.pitchLabel, rhythmMs: spec.rhythmMs, beatPct: spec.beatPct, pitchCents: spec.pitchCents },
    det, diag: { frames: taps ? taps.length : frames.length, span: span.toFixed(1), peak: peak.toFixed(3), floor: floor.toFixed(4), thr: thr.toFixed(3), heard: det.length }
  };
}

// The report card: the two scores, why they came out that way (gr-why.js), the notes to find on the
// music, and the full list of what was graded folded away. hist: every try on this example, this one last.
function grCardHTML(res, gradePitch, hist = []) {
  const word = ms => ms > 0 ? `${ms} ms late` : ms < 0 ? `${-ms} ms early` : 'on time';
  const d = res.diag, tap = res.input === 'tap';
  const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent || '');
  const rangeBadge = res.rangeLabel ? `<span class="gr-sub" style="margin-top:2px;font-weight:600;color:#1f6fd1">Graded ${res.partName ? `${res.partName} · ` : ''}${res.rangeLabel}</span>` : '';
  const peakN = parseFloat(d.peak) || 0, floorN = parseFloat(d.floor) || 0;
  const zeroMicHint = peakN < 0.002
    ? `Mic heard silence — check if your microphone is muted or pick the right input${isMac ? ' in System Settings → Sound' : ' in your sound settings'}.`
    : floorN > 0.015
      ? 'Room noise drowned out individual notes — move closer to the mic or quiet the room.'
      : `${res.band ? 'Play' : 'Clap, sing, or play'} a bit louder, or move closer to the mic${isMac ? ' (check input level in System Settings → Sound)' : ''}.`;
  const showCal = !tap && (d.heard === 0 || Math.abs(res.offsetMs || 0) > 120 || res.rhythmPct < 75);
  const calRow = showCal && typeof openAvCal === 'function' ? `<div class="gr-cal-row"><span>Playhead or timing feel off?</span><button type="button" class="gr-cal-btn">Calibrate sync…</button></div>` : '';
  if (d.heard === 0) return `<div class="gr-head">${tap
    ? `<b>No taps heard.</b>${rangeBadge} <span class="gr-sub">After the count-in, tap the Tap pad or press the space bar at the start of each note.</span>`
    : `<b>No notes heard.</b>${rangeBadge} <span class="gr-sub">${zeroMicHint}</span>`}</div>${calRow}`;
  // this try against the one before (hist ends with this try)
  const tries = hist.length, prev = tries > 1 ? hist[tries - 2] : null;
  const tryLine = prev ? `Try ${tries} · last try was Rhythm ${prev.rhythmPct}%${prev.pitchPct != null && gradePitch ? ` · Pitch ${prev.pitchPct}%` : ''}` : tries === 1 ? 'First try' : '';
  const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
  const w = typeof grWhy === 'function' ? grWhy(res, gradePitch) : null;
  const why = w ? `<div class="gr-why"><p><b>Why:</b> ${cap(w.why)}</p>${w.tip ? `<p><b>Try this:</b> ${cap(w.tip)}</p>` : ''}${w.hearStart ? `<button type="button" class="gr-btn gr-hear">Hear the starting pitch</button>` : ''}</div>` : '';
  // "On the music": the same marks as on the staff, with counts, then the notes worth finding
  const keys = typeof grKeyCounts === 'function' ? grKeyCounts(res, gradePitch) : [];
  const fix = typeof grFixList === 'function' ? grFixList(res, gradePitch) : [];
  const row = r => r.i < 0
    ? `<div class="gr-fix-row all"><i class="gr-dot ${r.cls}"></i><span class="where">${r.where}</span><span>${r.text}</span></div>`
    : `<button type="button" class="gr-fix-row" data-i="${r.i}"><i class="gr-dot ${r.cls}"></i><span class="where">${r.where}</span><span>${r.text}</span></button>`;
  const shown = fix.slice(0, 6), rest = fix.slice(6);
  const onMusic = `<div class="gr-sec">On the music${shown.some(r => r.i !== -1) ? '<small>Pick one to find it</small>' : ''}</div>
    <div class="gr-key">${keys.map(k => `<span><i class="gr-dot ${k.cls}"></i><b>${k.k}</b> ${k.label}</span>`).join('')}</div>
    ${shown.length ? `<div class="gr-fix">${shown.map(row).join('')}${rest.length ? `<details class="gr-fix-more"><summary>${rest.length} more</summary>${rest.map(row).join('')}</details>` : ''}</div>` : ''}`;
  const restsHit = res.restHits ? new Set(res.restHits.map(r => r.t)).size : res.overRests || 0;   // the same count as the marks
  const heardLine = `${d.heard} ${tap ? 'tap' : 'note'}${d.heard > 1 ? 's' : ''} ${tap ? 'counted' : 'heard'}${res.latUsed ? ` · overall ${word(res.offsetMs).replace(/ms late$/, 'ms behind the beat').replace(/ms early$/, 'ms ahead of the beat')}` : ''}${res.extra > 0 ? ` · ${res.extra} extra` : ''}${restsHit > 0 ? ` · ${tap ? 'tapped during' : res.band ? 'played over' : 'sang over'} ${restsHit} rest${restsHit > 1 ? 's' : ''}` : ''}${Math.abs(res.driftCents ?? 0) >= 25 ? ` · went ${Math.abs(res.driftCents)}¢ ${res.driftCents < 0 ? 'flat' : 'sharp'} by the end` : ''}`;
  const rows = res.notes.map(n => {
    const where = `bar ${n.bar}, note ${n.idx}${gradePitch && n.written != null ? ` (${grName(n.written)})` : ''}`;
    const status = n.joined ? (res.band ? '✓ joined (play it again)' : '✓ joined (re-sing it)') : grHasExtraTaps(n) ? grExtraTapText(n) : n.lost ? 'tapped during the rest after it' : (n.overRest || n.restTaps) && n.status === 'timing' ? `${tap ? 'tapped during' : res.band ? 'played over' : 'sang over'} the rest after it` : n.status === 'timing' ? (n.errMs < 0 ? 'early' : 'late') :{ ok: '✓ on time', missed: tap ? 'no tap' : 'not heard', pitch: 'pitch' }[n.status];
    const timing = n.errMs == null ? '—' : word(n.errMs);
    const pitch = !gradePitch || n.written == null ? '—' : n.pitch === 'ok' ? (Math.abs(n.cents) >= 40 ? `✓ ${Math.abs(n.cents)}¢ ${n.cents < 0 ? 'flat' : 'sharp'}` : '✓') : n.pitch === 'none' ? 'no clear pitch' : n.pitch === 'octave' ? `wrong octave (${n.octave > 0 ? 'too high' : 'too low'})` : n.pitch === 'wrong' ? `${res.band ? 'played' : 'sang'} ${n.sungAs.replace(/-?\d+$/, '')} (${n.cents > 0 ? '+' : ''}${n.cents}¢)` : '—';
    return `<tr class="gr-${n.status}"><td>${where}</td><td>${status}</td><td>${timing}</td>${gradePitch ? `<td>${pitch}</td>` : ''}</tr>`;
  }).join('');
  return `<div class="gr-score"><div><span>Rhythm</span><b>${res.rhythmPct}%</b></div>${gradePitch ? `<div><span>Pitch</span><b>${res.pitchPct}%</b></div>` : ''}</div>
    ${rangeBadge}${tryLine ? `<span class="gr-sub">${tryLine}</span>` : ''}
    ${res.clickBleed ? '<span class="gr-sub">The mic picked up the metronome. Use headphones for the best results.</span>' : ''}
    ${why}${onMusic}
    <details class="gr-details"><summary>Every note, with timing in ms</summary>
      <table class="gr-table"><thead><tr><th>Note</th><th>Result</th><th>Timing</th>${gradePitch ? '<th>Pitch</th>' : ''}</tr></thead><tbody>${rows}</tbody></table>
      <div class="gr-sub">${heardLine}</div>
      ${tap ? `<div class="gr-sub">Tap input: ${d.frames} tap${d.frames === 1 ? '' : 's'} (taps during the count-in are not counted).</div>`
        : `<div class="gr-sub">Auto-adjusted speaker/mic offset: ${word(res.offsetMs)} · ${d.frames} readings over ${d.span} s · peak ${d.peak} · room noise ${d.floor}${res.logId ? ` · saved as ${res.logId}` : ''}</div>`}
      <div class="gr-sub">Timing is checked against your own steady beat, so a steady delay from the speakers${tap ? '' : ' or mic'} doesn't count against you.${gradePitch ? (res.keyRule ? ' Sing in the written key; any octave is fine, and melodic octave jumps are checked.' : ' Starting octave is flexible; melodic octave jumps are checked.') : ''}</div>
    </details>
    ${calRow}`;
}
// The card's last line, under the buttons.
const grFootHTML = tap => `<div class="gr-foot">${tap ? 'Tap once at the start of each note (a held or tied note gets one tap). Rests get no tap.' : 'Practice feedback, not a grade. Headphones and a quiet room work best.'}</div>`;

// Session history of recent grading attempts (newest first, up to 15), so closing the report card never loses access.
const GR_RECENT = [];
window.GR_RECENT = GR_RECENT;
function grSyncRecentBtn(host) {
  if (!host) return;
  const gBtn = host.querySelector('[data-sr="grade"], [data-sp="grade"]'); if (!gBtn) return;
  const attr = gBtn.hasAttribute('data-sp') ? 'sp' : 'sr';
  const anchor = gBtn.closest('.sp-grade-ctl') || gBtn;
  let rBtn = host.querySelector(`[data-${attr}="grrecent"]`);
  if (!GR_RECENT.length) { rBtn?.remove(); return; }
  if (!rBtn) {
    rBtn = document.createElement('button');
    rBtn.dataset[attr] = 'grrecent';
    rBtn.title = 'View recent grading attempts';
    anchor.after(rBtn);
  }
  rBtn.innerHTML = `${IC('ico:agenda')} Recent (${GR_RECENT.length})`;
}
function grBindCardEsc(card) {
  if (typeof document === 'undefined' || !card) return;
  if (window.__grCardEsc) document.removeEventListener('keydown', window.__grCardEsc, true);
  window.__grCardEsc = ev => {
    if (ev.key !== 'Escape') return;
    if (!card.isConnected) { document.removeEventListener('keydown', window.__grCardEsc, true); window.__grCardEsc = null; return; }
    ev.preventDefault(); ev.stopPropagation();
    card.remove();
    document.removeEventListener('keydown', window.__grCardEsc, true);
    window.__grCardEsc = null;
  };
  document.addEventListener('keydown', window.__grCardEsc, true);
}

function grShowRecent(host = null) {
  document.getElementById('gr-card')?.remove();
  const card = document.createElement('div');
  card.id = 'gr-card'; card.className = 'gr-card';
  const rows = GR_RECENT.map((it, idx) => {
    const score = it.gradePitch && it.res.pitchPct != null
      ? `Rhythm ${it.res.rhythmPct}% · Pitch ${it.res.pitchPct}%`
      : `Rhythm ${it.res.rhythmPct}%`;
    const meta = [it.modeLabel, it.ts, it.tap ? 'Tap' : 'Mic'].filter(Boolean).join(' · ');
    return `<button type="button" class="gr-rec-item" data-idx="${idx}"><span><b>${score}</b><small>${meta}</small></span><span class="gr-rec-time">${it.time}</span></button>`;
  }).join('');
  card.innerHTML = `<button class="gr-x" title="Close" aria-label="Close">${IC('ico:close')}</button>
    <div class="gr-head"><b>Recent grading attempts</b><span class="gr-sub">${GR_RECENT.length ? 'Click an attempt to inspect its full report.' : 'No grading attempts yet in this session.'}</span></div>
    ${rows ? `<div class="gr-rec-list">${rows}</div>` : ''}`;
  card.querySelector('.gr-x').onclick = () => card.remove();
  card.querySelectorAll('.gr-rec-item').forEach(b => {
    b.onclick = () => {
      const it = GR_RECENT[+b.dataset.idx];
      if (it) grShowCard(it.res, it.gradePitch, it.hist || [], it.host || host, true);
    };
  });
  document.body.appendChild(card);
  grDockCard(card, host || GR.host);
  grBindCardEsc(card);
}
window.grShowRecent = grShowRecent;

// The report sits beside the music it grades, never over it: the music box gives up room on its right
// (or at its bottom, when the side would leave too little music) and redraws to fit. With no music box
// on screen the card floats in the corner as before. Closing the card gives the room back.
const GR_DOCK_W = 340, GR_DOCK_GAP = 12, GR_DOCK_MIN_MUSIC = 440;
let grResizeQueued = false;
function grQueueResize() {   // sight reading and score practice redraw to their new size on this event
  if (grResizeQueued) return;
  grResizeQueued = true;
  requestAnimationFrame(() => { grResizeQueued = false; window.dispatchEvent(new Event('rehearsal-resize')); });
}
function grDockCard(card, host) {
  const find = () => host?.isConnected ? (host.matches('.sr-staff, .sp-score') ? host : host.querySelector('.sr-staff, .sp-score')) : null;
  let box = find();
  if (!box || !box.getBoundingClientRect().width) return;
  const r0 = box.getBoundingClientRect(), side = r0.width - GR_DOCK_W - GR_DOCK_GAP >= GR_DOCK_MIN_MUSIC;
  card.classList.add('docked');
  if (!side) {   // measure the card at the music's width to see how much room it needs below
    Object.assign(card.style, { left: `${r0.left}px`, top: '0px', width: `${r0.width}px`, maxHeight: 'none' });
  }
  const below = side ? 0 : Math.min(card.scrollHeight, Math.max(160, r0.height * 0.5));
  if (!side && r0.height - below < 160) { card.classList.remove('docked'); card.removeAttribute('style'); return; }
  let saved = null, raf = 0;
  const later = () => { if (!raf) raf = requestAnimationFrame(place); };
  const ro = new ResizeObserver(later), mo = new MutationObserver(later);
  const take = () => {   // make room on the (current) music box
    saved = { el: box, r: box.style.marginRight, b: box.style.marginBottom };
    ro.disconnect(); ro.observe(box);
    const cs = getComputedStyle(box);
    if (side) box.style.marginRight = `${(parseFloat(cs.marginRight) || 0) + GR_DOCK_W + GR_DOCK_GAP}px`;
    else box.style.marginBottom = `${(parseFloat(cs.marginBottom) || 0) + below + GR_DOCK_GAP}px`;
    grQueueResize();
  };
  const place = () => {
    raf = 0;
    if (!box.isConnected) {   // the music was rebuilt (same example, new box): make room on the new one
      box = find();
      if (!box) { card.remove(); return; }
      take();
    }
    const r = box.getBoundingClientRect();
    const top = side ? Math.max(8, r.top) : r.bottom + GR_DOCK_GAP;
    const h = side ? Math.min(innerHeight - 8, r.bottom) - top : below;
    Object.assign(card.style, side
      ? { left: `${r.right + GR_DOCK_GAP}px`, top: `${top}px`, width: `${GR_DOCK_W}px`, maxHeight: `${Math.max(120, h)}px` }
      : { left: `${r.left}px`, top: `${top}px`, width: `${r.width}px`, maxHeight: `${h}px` });
  };
  take(); place();
  mo.observe(host, { childList: true, subtree: true });   // notices the music box being rebuilt
  addEventListener('resize', later); addEventListener('scroll', later, true);
  // every close path (×, Esc, Try again, a new report, a closed window) goes through card.remove()
  card.remove = function () {
    ro.disconnect(); mo.disconnect(); cancelAnimationFrame(raf);
    removeEventListener('resize', later); removeEventListener('scroll', later, true);
    if (saved?.el.isConnected) { saved.el.style.marginRight = saved.r; saved.el.style.marginBottom = saved.b; grQueueResize(); }
    Element.prototype.remove.call(this);
  };
}

// Bring a mark into view by scrolling only the music's own scroll box (the staff or score
// scroller), never the page or a window that's partly off screen.
function grRevealInScroller(el) {
  if (!el) return;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (!/(auto|scroll)/.test(cs.overflowY + ' ' + cs.overflowX)) continue;
    const r = el.getBoundingClientRect(), b = p.getBoundingClientRect(), pad = 24;
    const dy = r.top < b.top ? r.top - b.top - pad : r.bottom > b.bottom ? r.bottom - b.bottom + pad : 0;
    const dx = r.left < b.left ? r.left - b.left - pad : r.right > b.right ? r.right - b.right + pad : 0;
    if (dx || dy) p.scrollBy({ left: dx, top: dy, behavior: 'smooth' });
    return;
  }
}

// hist: every attempt on this example so far (kept on the timeline, so a new example starts fresh)
function grShowCard(res, gradePitch, hist = [], host = null, fromRecent = false) {
  document.getElementById('gr-card')?.remove();
  const card = document.createElement('div');
  card.id = 'gr-card'; card.className = 'gr-card';
  const G = host?.__grResult && host.__grResult.res === res ? host.__grResult : null;
  const heard = res.diag.heard > 0, tap = res.input === 'tap';
  const savedMix = G?.mix || window.__grLastMix || 'both';
  // one primary button (Try again), Listen back beside it, then quiet links
  const act = (!fromRecent && G?.retry ? `<button type="button" class="gr-btn primary gr-again">${IC(tap ? 'ico:keyboard' : 'ico:mic')} Try again</button>` : '')
    + (G?.take && heard && host.__listen ? `<button type="button" class="gr-btn gr-listen" title="Hear your ${tap ? 'taps' : 'recording'} lined up with the music, with the playhead and these marks">${IC('ico:play')} Listen back</button>
      <select class="gr-mix" title="What to hear"><option value="both" ${savedMix === 'both' ? 'selected' : ''}>with the example</option><option value="rec" ${savedMix === 'rec' ? 'selected' : ''}>${tap ? 'taps' : 'recording'} only</option></select>` : '');
  const links = (GR_RECENT.length > 1 && !fromRecent ? `<button type="button" class="gr-rec-open">Recent (${GR_RECENT.length})</button>` : '')
    + (G && heard ? `<button type="button" class="gr-marks">${G.hidden ? 'Show marks' : 'Hide marks'}</button>` : '')
    + (G && !fromRecent ? `<button type="button" class="gr-exit" title="Clear grading marks and exit grade mode">Exit grading</button>` : '');
  card.innerHTML = `<button class="gr-x" title="Close (reopen anytime from Report or Recent)" aria-label="Close">${IC('ico:close')}</button>
    ${fromRecent ? `<button type="button" class="gr-back">← Recent attempts</button>` : ''}
    ${grCardHTML(res, gradePitch, hist)}
    ${act ? `<div class="gr-act">${act}</div>` : ''}${links ? `<div class="gr-links">${links}</div>` : ''}${grFootHTML(tap)}`;
  card.querySelector('.gr-x').onclick = () => card.remove();
  // picking a note in the list rings it on the music (only while these marks are the ones shown)
  const picks = card.querySelectorAll('.gr-fix-row[data-i]');
  if (!G) { picks.forEach(b => { b.disabled = true; }); card.querySelector('.gr-sec small')?.remove(); }
  else picks.forEach(b => {
    // a note's index, or 'r' + index for a rest
    const pickOf = v => /^r/.test(v) ? v : +v;
    if (G.pick === pickOf(b.dataset.i)) b.classList.add('sel');
    b.onclick = () => {
      const i = pickOf(b.dataset.i);
      G.pick = G.pick === i ? null : i;
      picks.forEach(x => x.classList.toggle('sel', x === b && G.pick != null));
      if (G.hidden && G.pick != null) { G.hidden = false; const m = card.querySelector('.gr-marks'); if (m) m.textContent = 'Hide marks'; }
      host.__grRedraw?.();
      grRevealInScroller(host.querySelector('.gr-pick'));
    };
  });
  card.querySelector('.gr-hear')?.addEventListener('click', () => {
    if (res.startMidi == null || typeof ac !== 'function') return;
    const c = ac(); c.resume?.();
    grTone(c, c.currentTime + 0.05, grCueMidi(res.startMidi), 1.6);
  });
  card.querySelector('.gr-back')?.addEventListener('click', () => grShowRecent(host));
  card.querySelector('.gr-rec-open')?.addEventListener('click', () => grShowRecent(host));
  card.querySelector('.gr-cal-btn')?.addEventListener('click', () => { card.remove(); if (typeof openAvCal === 'function') openAvCal(); });
  const mixSel = card.querySelector('.gr-mix');
  if (mixSel) mixSel.onchange = () => { window.__grLastMix = mixSel.value; if (G) G.mix = mixSel.value; };
  const mk = card.querySelector('.gr-marks');
  if (mk) mk.onclick = () => { G.hidden = !G.hidden; mk.textContent = G.hidden ? 'Show marks' : 'Hide marks'; host.__grRedraw?.(); };
  const ex = card.querySelector('.gr-exit');
  if (ex) ex.onclick = () => {
    if (typeof grStopListen === 'function') grStopListen();
    if (host?.__listenStop) host.__listenStop();
    else if (typeof srStop === 'function') srStop();
    if (host) { host.__grResult = null; host.__grRedraw?.(); }
    card.remove();
  };
  const againBtn = card.querySelector('.gr-again');
  if (againBtn) againBtn.onclick = () => {
    if (typeof grStopListen === 'function') grStopListen();
    if (host?.__listenStop) host.__listenStop();
    if (typeof srStop === 'function') srStop();
    if (typeof spStop === 'function') spStop();
    card.remove();
    const fn = G?.retry || GR.retry; if (fn) fn();
  };
  const lb = card.querySelector('.gr-listen');
  if (lb) lb.onclick = () => {
    const mv = card.querySelector('.gr-mix')?.value || savedMix || 'both';
    window.__grLastMix = mv; if (G) G.mix = mv;
    grListen(host, mv, lb);
  };
  document.body.appendChild(card);
  grDockCard(card, host);
  grBindCardEsc(card);
}

// Persistent, teacher-friendly inline mic error card with optional Retry & Tap fallback
function grShowMicError(host, err, onTapFallback = null, onRetry = null) {
  document.getElementById('gr-card')?.remove();
  const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent || '');
  const name = err?.name || '';
  const msg = name === 'NotAllowedError' || name === 'PermissionDeniedError'
    ? (isMac ? 'Microphone access is blocked. Allow Rehearsal in System Settings → Privacy & Security → Microphone, then try again.'
      : 'Microphone access is blocked. Allow microphone access in your browser or system privacy settings, then try again.')
    : name === 'NotFoundError' || name === 'DevicesNotFoundError'
      ? 'No microphone was found. Plug in a microphone or check your sound input settings.'
      : name === 'NotReadableError' || name === 'TrackStartError'
        ? 'Your microphone is busy in another app. Close that app or pick a different input.'
        : 'Could not start the microphone. Check your mic connection and permissions.';
  const card = document.createElement('div');
  card.id = 'gr-card'; card.className = 'gr-card';
  const retryFn = onRetry || GR.retry || null;
  card.innerHTML = `<button class="gr-x" title="Close" aria-label="Close">${IC('ico:close')}</button>
    <div class="gr-head"><b>Microphone unavailable</b><span class="gr-sub">${msg}</span></div>
    <div class="gr-again-row">${retryFn ? `<button type="button" class="gr-retry">${IC('ico:mic')} Try Mic Again</button>` : ''}${onTapFallback ? `<button type="button" class="gr-tap-fb">${IC('ico:keyboard')} Tap rhythm instead</button>` : ''}<button type="button" class="gr-exit">Close</button></div>`;
  card.querySelector('.gr-x').onclick = () => card.remove();
  card.querySelector('.gr-exit').onclick = () => card.remove();
  card.querySelector('.gr-retry')?.addEventListener('click', () => { card.remove(); retryFn(); });
  card.querySelector('.gr-tap-fb')?.addEventListener('click', () => { card.remove(); onTapFallback(); });
  document.body.appendChild(card);
  grBindCardEsc(card);
}
window.grShowMicError = grShowMicError;

// Sounds go through GR.out, so stopping early silences clicks that are already scheduled.
const grOut = c => GR.out || c.destination;
function grClick(c, time, accent, gain = 1) {
  gain *= typeof metVol === 'function' ? metVol() : 1; if (gain < 0.002) return;   // the metronome's own volume
  if (Array.isArray(GR.clickLog)) GR.clickLog.push([time, !!accent, gain]);           // so grading can take them out of the mic (gr-onset.js)
  const os = c.createOscillator(), g = c.createGain();
  os.frequency.value = accent ? 3200 : 2500;
  g.gain.setValueAtTime(0.0001, time); g.gain.exponentialRampToValueAtTime(0.22 * gain, time + 0.001); g.gain.exponentialRampToValueAtTime(0.0001, time + 0.03);
  os.connect(g).connect(GR.out?.clk || grOut(c)); os.start(time); os.stop(time + 0.04);
}

// A plain sung-reference tone for the count-in cue (same timbre as the playback tone).
function grTone(c, time, midi, dur, gain = 1) {
  const f = 440 * Math.pow(2, (midi - 69) / 12);
  const gMul = Math.max(0.01, Number(gain) || 1);
  for (const [type, mul, amp0] of [['triangle', 1, .35], ['sine', 2, .08], ['sine', 3, .03]]) {
    const amp = amp0 * gMul;
    const os = c.createOscillator(), g = c.createGain();
    os.type = type; os.frequency.value = f * mul;
    g.gain.setValueAtTime(0.0001, time); g.gain.exponentialRampToValueAtTime(amp, time + 0.01);
    g.gain.exponentialRampToValueAtTime(amp * 0.35, time + Math.min(0.4, dur * 0.6)); g.gain.exponentialRampToValueAtTime(0.0001, time + dur * 0.95);
    os.connect(g).connect(grOut(c)); os.start(time); os.stop(time + dur);
  }
}

// ---------- Troubleshooting log: every attempt saves the raw mic audio (.wav) and what the grader saw
// (.json) into the app's files folder (~/Library/Application Support/Rehearsal/files/grlog…),
// so a take that was graded wrongly can be replayed and the grader fixed against real singing.
function grWav(chunks, sr) {
  const n = chunks.reduce((s, a) => s + a.length, 0), buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
  let o = 44; for (const a of chunks) for (let i = 0; i < a.length; i++, o += 2) v.setInt16(o, Math.max(-1, Math.min(1, a[i])) * 32767, true);
  return new Blob([buf], { type: 'audio/wav' });
}
function grSaveLog(rec, meta, frames, res) {
  try {
    if (typeof HAS_SERVER === 'undefined' || !HAS_SERVER || (!rec && !meta.taps)) return null;
    // only when troubleshooting is on (Settings), or always in the Rehearsal Test app (it sets HW_AUTO_SIGNIN),
    // so "my last try" can be looked at without a screenshot
    if (!window.HW_AUTO_SIGNIN && (typeof S === 'undefined' || !S.settings?.saveGradeRecordings)) return null;
    const d = new Date(), p = x => String(x).padStart(2, '0');
    const id = `grlog${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
    const summary = { input: res.input, rhythmPct: res.rhythmPct, pitchPct: res.pitchPct, offsetMs: res.offsetMs, offsetSec: res.offsetSec, latUsed: res.latUsed, extra: res.extra, driftCents: res.driftCents, diag: res.diag, restHits: res.restHits, clickBleed: res.clickBleed,
      notes: res.notes.map(n => ({ bar: n.bar, idx: n.idx, written: n.written, status: n.status, pitch: n.pitch, cents: n.cents, errMs: n.errMs, heardT: n.match?.t, heardMidi: n.match?.midi,
        extraTaps: n.extraTaps, restTaps: n.restTaps, restOnly: n.restOnly, lost: n.lost, short: n.short })) };
    // the hold experiment's key-up times, when it is on (gr-hold.js)
    const ups = rec ? null : (typeof grHoldLastUps === 'function' ? grHoldLastUps() : null);
    const json = JSON.stringify({ v: 1, when: d.toISOString(), ...meta, ups, sampleRate: rec?.sr, marks: rec?.marks, frames: rec ? frames : undefined, result: summary });
    const post = (suffix, body) => fetch(`/api/file?id=${id}${suffix}`, { method: 'POST', headers: { 'X-Token': TOKEN }, body });
    Promise.all([rec && post('w', grWav(rec.chunks, rec.sr)), post('j', json)])
      .then(() => fetch('/api/purge-grlogs?keep=20', { method: 'POST', headers: { 'X-Token': TOKEN } })).catch(() => { });
    return id;
  } catch { return null; }
}

// ---------- The microphone stays open between takes.
// Opening the Mac's mic makes macOS reset its audio: for about 3.5 s the mic hears almost nothing,
// then the signal drops out for a moment and comes back at full level, and the speakers glitch at
// that moment. Opened per take, that landed in the first measure every time (a deaf first note and
// a stutter). So the mic is opened once, the first count-in waits until it is really listening,
// and it closes after 2 minutes without a take.
const GR_MIC_IDLE = 120000, GR_MIC_MAX_WAIT = 4500;
// iPad / iPhone (iPadOS reports itself as a Mac, but with touch): no macOS mic switch to wait for, and
// a sound engine made away from a tap starts paused there, so grading stays on the app's own engine.
const GR_IOS = typeof navigator !== 'undefined' && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
// Mic graph in a given audio context: low-pass + analyser for grading, and the raw signal for the
// troubleshooting recording (and, while starting, for spotting the moment macOS finishes switching).
function grMicGraph(mic, c) {
  const src = c.createMediaStreamSource(mic.stream), an = c.createAnalyser();
  const lp1 = c.createBiquadFilter(), lp2 = c.createBiquadFilter();
  // low-pass: singing is kept, the high metronome ticks (2.5–3.2 kHz) are turned way down
  for (const f of [lp1, lp2]) { f.type = 'lowpass'; f.frequency.value = 1400; f.Q.value = 0.7; }
  an.fftSize = 2048; src.connect(lp1).connect(lp2).connect(an);
  const sp = c.createScriptProcessor(4096, 1, 1), mute = c.createGain(); mute.gain.value = 0;
  sp.onaudioprocess = e => {
    const d = e.inputBuffer.getChannelData(0);
    if (!mic.liveAt) {
      // the switch: at least 20 ms of exact silence, after the mic has delivered sound for 0.8 s
      // (it also delivers a little silence right when it opens; that is not the switch)
      let run = 0, best = 0, any = false;
      for (let i = 0; i < d.length; i++) { if (d[i] === 0) { run++; if (run > best) best = run; } else { run = 0; any = true; } }
      if (mic.heard >= 0.8 * c.sampleRate && best >= 0.02 * c.sampleRate) mic.liveAt = performance.now() + 300;
      if (any) mic.heard += d.length;
    }
    const rec = GR.rec; if (GR.on && rec && mic.c === c) { rec.marks.push([rec.n, c.currentTime]); rec.chunks.push(new Float32Array(d)); rec.n += d.length; }
  };
  src.connect(sp); sp.connect(mute).connect(c.destination);
  Object.assign(mic, { c, src, an, sp });
}
// Opens the mic (or reuses the open one). The first time, it listens through the app's sound engine
// until macOS has finished switching, then moves grading to a sound engine of its own made after the
// switch: the app's engine plays its next few seconds late and then races to catch up (the first
// measure came out uneven and the first note looked late), a new one starts on time.
async function grMic() {
  const m = GR.mic;
  if (m && m.ready && m.stream.getAudioTracks().every(t => t.readyState === 'live')) { clearTimeout(m.idle); return m; }
  grMicClose();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  const mic = { stream, openedAt: performance.now(), liveAt: null, heard: 0, idle: 0, ready: false, own: false };
  grMicGraph(mic, ac());
  GR.mic = mic;
  return mic;
}
function grMicClose() {
  const m = GR.mic; if (!m) return;
  clearTimeout(m.idle);
  try { m.sp.disconnect(); m.src.disconnect(); } catch { }
  m.stream.getTracks().forEach(t => t.stop());
  if (m.own) try { m.c.close(); } catch { }
  GR.mic = null;
}
// waits until the mic is really listening, then gives grading its own sound engine
// (only the first take after opening the mic waits)
async function grMicReady(m, btn) {
  if (m.ready) return true;
  if (GR_IOS) { m.ready = true; return true; }
  const until = () => m.liveAt ?? m.openedAt + GR_MIC_MAX_WAIT;
  if (btn) { btn.innerHTML = IC('ico:stop') + ' Mic starting… (cancel)'; btn.classList.add('on'); }
  while (performance.now() < until()) {
    if (GR.cancelStart) return false;
    await new Promise(r => setTimeout(r, 50));
  }
  if (GR.cancelStart) return false;
  try {
    const AC = window.AudioContext || window.webkitAudioContext, c = new AC();
    // a sound engine made outside a click may never be allowed to start: give up after 1.5 s
    const started = await Promise.race([c.resume().then(() => c.state === 'running'), new Promise(r => setTimeout(() => r(false), 1500))]);
    if (!started) { try { c.close(); } catch { } throw new Error('new sound engine did not start'); }
    try { m.sp.disconnect(); m.src.disconnect(); } catch { }
    grMicGraph(m, c); m.own = true;
    srKeepAwake(c);
    await new Promise(r => setTimeout(r, 400));                 // let the new engine settle
  } catch { /* keep using the app's sound engine */ }
  m.ready = true;
  return !GR.cancelStart;
}

// When the user stops a long score grading take early (before reaching the end of the piece),
// trim expected notes to ONLY the section actually reached/sung so unreached later measures are never penalized.
function grTrimEarlyExp(frames, exp, q, T0, end, stopTime, taps = null, lat = null) {
  if (!exp || !exp.length || !isFinite(stopTime) || stopTime >= end - 0.5) return { exp, end, trimmed: false };
  const actualEnd = Math.min(end, Math.max(T0 + 0.1, stopTime + 0.1));
  const estLat = Math.max(0, Math.min(0.45, lat ?? 0.18));
  const stoppedAtQ = Math.max(0, (stopTime - T0 - estLat) / q);
  let cutoffQ = stoppedAtQ + 0.25;
  if (taps) {
    const det = (grTapDetect(taps, q, T0, actualEnd).det || []);
    if (det.length > 0) {
      const lastHeardQ = (Math.max(...det.map(d => d.t)) - T0 - estLat) / q;
      cutoffQ = Math.min(stoppedAtQ + 0.25, Math.max(exp[0].t + 0.1, lastHeardQ + 0.4));
    }
  } else {
    const seg = (frames || []).filter(fr => fr.t >= T0 - 0.1 && fr.t <= actualEnd);
    const det = (grDetect(seg, q, actualEnd).det || []);
    const peakRms = seg.reduce((m, fr) => Math.max(m, fr.rms || 0), 0);
    const activeThr = Math.max(0.012, peakRms * 0.18);
    let lastSoundT = -1;
    for (let i = seg.length - 1; i >= 0; i--) {
      if ((seg[i].rms || 0) >= activeThr || (seg[i].hz && seg[i].hz > 0)) { lastSoundT = seg[i].t; break; }
    }
    const lastDetT = det.length > 0 ? Math.max(...det.map(d => d.t)) : -1;
    const lastHeardT = Math.max(lastSoundT, lastDetT);
    if (lastHeardT >= T0 - 0.05) {
      const lastHeardQ = (lastHeardT - T0 - estLat) / q;
      cutoffQ = Math.min(stoppedAtQ + 0.25, Math.max(exp[0].t + 0.1, lastHeardQ + 0.4));
    }
  }
  let trimmedExp = exp.filter(e => e.t <= cutoffQ);
  if (!trimmedExp.length) trimmedExp = exp.slice(0, 1);
  const lastE = trimmedExp[trimmedExp.length - 1];
  const trimmedEnd = Math.min(actualEnd, T0 + (lastE.t + lastE.len) * q + 0.8);
  return { exp: trimmedExp, end: Math.max(T0 + 0.25, trimmedEnd), trimmed: trimmedExp.length < exp.length };
}

function grBtnHTML(input) {
  return input === 'tap'
    ? IC('ico:stop') + ' Stop (tapping)'
    : `<span class="gr-mic-m" aria-hidden="true">${IC('ico:mic')}<span class="gr-lvl"><i></i></span></span> Stop &amp; grade`;
}
window.grBtnHTML = grBtnHTML;

function grStop(show = true) {
  if (GR.starting) GR.cancelStart = true;
  if (!GR.on) return;
  clearInterval(GR.timer);
  grRemoveTapPad();
  outKill(GR.out);
  GR.out = null;
  const stopTime = GR.c ? GR.c.currentTime : GR.end;
  if (GR.mic) { clearTimeout(GR.mic.idle); GR.mic.idle = setTimeout(grMicClose, GR_MIC_IDLE); }
  const frames = GR.frames, rawExp = GR.exp, hostBtn = GR.host?.querySelector('[data-sr="grade"]'), btn = (GR.btn && GR.btn.isConnected) ? GR.btn : hostBtn, rec = GR.rec, tap = GR.input === 'tap', taps = GR.taps, keys = GR.keys, onFinish = GR.onFinish, trimEarly = !!GR.trimEarlyStop;
  // Sight reading's rests and written-key rule belong to this take only, so Score practice never inherits them.
  const ruleOpts = { band: !!GR.meta?.band, flute: GR.meta?.bandInstrument === 'flute', rests: GR.rests || [], writtenKey: !!GR.writtenKey };
  GR.on = false; GR.frames = []; GR.an = null; GR.rec = null; GR.clickLog = null; GR.taps = null; GR.keys = null; GR.onFinish = null; GR.trimEarlyStop = false; GR.rests = null; GR.writtenKey = false;
  GR.quietUntil = performance.now() + 1500;                   // a last tap just after the end doesn't start playback
  const resetHTML = GR.idleHTML || (IC('ico:mic') + (GR.gradeLabelMenu ? ' Grade ▾' : ' Grade'));
  if (btn) { btn.innerHTML = resetHTML; btn.classList.remove('on'); }
  if (hostBtn && hostBtn !== btn) { hostBtn.innerHTML = IC('ico:mic') + (GR.gradeLabelMenu ? ' Grade ▾' : ' Grade'); hostBtn.classList.remove('on'); }
  GR.btn = null;
  GR.idleHTML = null;
  if (typeof onFinish === 'function') try { onFinish(show); } catch { }
  if (!show || !rawExp || !rawExp.length) return;
  let exp = rawExp, endT = GR.end, trimmed = false;
  if (trimEarly) {
    const tr = grTrimEarlyExp(frames, rawExp, GR.q, GR.T0, GR.end, stopTime, tap ? taps : null, GR.lat);
    exp = tr.exp; endT = tr.end; trimmed = tr.trimmed;
  }
  // From the take's own recording: the metronome taken out of the mic, and for rhythm only, syllable
  // starts and loudness every 10 ms (gr-onset.js). If that can't be worked out, grade as before.
  let graded = frames, prep = null;
  if (!tap && rec && typeof grOnsetPrep === 'function') {
    try {
      prep = grOnsetPrep(rec, frames, { clicks: GR.meta?.clicks, t0: GR.meta?.t0, T0: GR.T0, end: endT, q: GR.q, rhythmOnly: !GR.gradePitch });
      if (prep) { graded = prep.frames; if (prep.syllables) ruleOpts.syllables = prep.syllables; }
    } catch { prep = null; }
  }
  const res = grAnalyze(graded, exp, GR.q, GR.T0, endT, GR.gradePitch, GR.lat, tap ? taps : null, null, ruleOpts);
  if (prep?.clickBleed) res.clickBleed = true;
  // the first written note (voice shift included), for the card's "Hear the starting pitch"
  if (ruleOpts.writtenKey) res.startMidi = exp.find(e => e.midi != null)?.midi ?? null;
  let range = GR.meta?.range ? { ...GR.meta.range } : null;
  if (GR.meta?.fileId && exp.length) {
    const firstBar = exp[0].bar, lastBar = exp[exp.length - 1].bar;
    res.rangeLabel = firstBar === lastBar ? `m. ${firstBar}` : `m. ${firstBar}–${lastBar}`;
    res.partName = GR.meta?.partName || '';
    if (trimmed && range) {
      const lastE = exp[exp.length - 1];
      if (lastE.pq != null) range.b = Math.min(range.b, lastE.pq + (lastE.dur || 1));
    }
  }
  res.logId = grSaveLog(tap ? null : rec, { ...GR.meta, exp, q: GR.q, T0: GR.T0, end: endT, lat: GR.lat, gradePitch: GR.gradePitch, ...ruleOpts, ...(tap ? { taps, keys } : {}) }, frames, res);
  const host = GR.host, tl = (host && host.__timeline) || GR.tl;
  if (tl) { tl.grHist = tl.grHist || []; tl.grHist.push({ rhythmPct: res.rhythmPct, pitchPct: res.pitchPct, tap }); }
  // the result is kept on the widget so the marks are drawn again whenever the music is redrawn
  // the take itself (the mic recording, or the taps) is kept for listening back against the example
  const gradePitchNow = GR.gradePitch && !tap;
  // graded: the readings the grade used (metronome taken out), for the sound wave on the result (gr-wave.js)
  const take = { rec: tap ? null : rec, frames, graded, taps: tap ? taps : null, T0: GR.T0, q: GR.q, end: endT, offsetSec: res.offsetSec, tempo: GR.meta?.settings?.tempo, range, lineIdx: GR.meta?.lineIdx };
  const timeStr = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const modeLabel = res.rangeLabel
    ? `${res.partName || 'Score'} (${res.rangeLabel})`
    : (GR.meta?.modeLabel || (GR.meta?.mode === 'solfege' ? 'Solfege' : GR.meta?.mode === 'build' ? 'Build' : 'Rhythm'));
  GR_RECENT.unshift({ res, gradePitch: gradePitchNow, hist: (tl?.grHist || []).slice(), host, tap, time: timeStr, modeLabel, ts: GR.meta?.settings?.ts || '' });
  if (GR_RECENT.length > 15) GR_RECENT.length = 15;
  if (host && tl) {
    host.__grResult = {
      res,
      gradePitch: gradePitchNow,
      hist: tl.grHist || [],
      sig: grSig(tl),
      hidden: false,
      take,
      exp,
      retry: GR.retry,
      fileId: GR.meta?.fileId,
      lineIdx: GR.meta?.lineIdx,
      range,
    };
    host.__grRedraw?.();
  }
  grSyncRecentBtn(host);
  grShowCard(res, gradePitchNow, tl?.grHist || [], host);
}

// Button handler: starts a count-in and records; pressing again stops early and grades what was heard.
// input: 'mic' (sing / clap into the microphone) or 'tap' (space bar, rhythm only, no microphone)
// resume a sound engine, but never wait more than 1.5 s for it (some browsers leave the promise pending)
const grResume = c => Promise.race([c.resume().catch(() => { }), new Promise(r => setTimeout(r, 1500))]);
async function grStart(host, st, timeline, btn, input = 'mic') {
  if (GR.on) { grStop(true); return; }
  if (GR.starting) { GR.cancelStart = true; return; }          // second click while mic is warming up cancels cleanly
  if ((timeline.parts || 1) > 1) return toast('Grading works on one-line examples. Turn off the Harmony or Canon parts first.');
  const exp = grExpected(timeline, grVoiceShift(st));
  if (!exp.length) return toast('There is nothing to grade in this example.');
  const tap = input === 'tap';
  GR.gradeLabelMenu = true;
  GR.starting = true; GR.cancelStart = false;
  const idleHTML = btn ? btn.innerHTML : null;
  let mic, c0;
  try {
    c0 = ac(); await grResume(c0);
    if (c0.state !== 'running') return toast(`Sound is not running yet. Press ${tap ? 'Tap' : 'Grade'} again.`);
    if (!tap) {
      try { mic = await grMic(); } catch (e) {
        grShowMicError(host, e, () => grStart(host, st, timeline, btn, 'tap'), () => grStart(host, st, timeline, btn, 'mic'));
        return;
      }
      const ok = await grMicReady(mic, btn);
      if (!ok) {
        if (btn && idleHTML) { btn.innerHTML = idleHTML; btn.classList.remove('on'); }
        return;
      }
      await grResume(mic.c);
    }
  } finally { GR.starting = false; GR.cancelStart = false; }
  const o = st[st.mode] || {};
  const [beats, kind] = SR_METERS[o.ts] || [4, 'simple'];
  const beatQ = kind === 'compound' ? 1.5 : 1, q = 60 / o.tempo / beatQ, beatSec = q * beatQ;
  const c = tap ? c0 : mic.c;                                  // grading's own sound engine (see grMic); taps use the app's
  document.getElementById('gr-card')?.remove();
  host.__grResult = null; grClearMarks(host);
  if (typeof srStop === 'function') srStop();                  // a running Play (or listen-back) must not play over the take
  srKeepAwake(c);
  GR.out = playOut(c, 1);
  const t0 = c.currentTime + 0.3;
  // Count-in: the Count-in setting (at least 1 bar, so the singer hears the tempo)
  const cueMode = st.mode === 'solfege' ? (o.countPitch ?? 'do') : 'none';
  const bars = Math.max(1, Number(o.countIn ?? 1) || 0), countBeats = beats * bars;
  GR.clickLog = [];                                            // every click of this take, as played (see grClick)
  for (let b = 0; b < countBeats; b++) grClick(c, t0 + b * beatSec, b % beats === 0);
  // Solfege count-in: the same starting-pitch cue as playback ("hear do · start on …")
  let cue = tap ? { tap: true } : null;
  if (st.mode === 'solfege' && st.ex?.solfege && !tap) {
    const sp = d => srSpell(o.key, o.scale, d, o.clef, o.octaveShift);
    const first = sp(st.ex.solfege.pitches[0] ?? 0), barSec = beats * beatSec, shift = grVoiceShift(st) + (Number(o.trans) || 0);
    if (cueMode === 'start') grTone(c, t0, grCueMidi(first.midi + shift), barSec * 0.95);
    else if (cueMode === 'chord') [0, 2, 4].forEach((d, i) => grTone(c, t0 + i * Math.min(beatSec, barSec / 3) * 0.5, grCueMidi(sp(d).midi + shift), barSec * 0.95));
    else if (cueMode !== 'none') grTone(c, t0, grCueMidi(sp(0).midi + shift), barSec * 0.95);
    cue = { heard: cueMode === 'start' ? first.syl : cueMode === 'chord' ? 'do – mi – sol' : cueMode === 'none' ? null : 'do', start: first.syl };
  }
  const T0 = t0 + countBeats * beatSec;
  const last = exp[exp.length - 1];
  const end = T0 + (last.t + last.len) * q + 0.8;
  // Metronome while performing (the Metronome button), softer than the count-in, like playback
  if (o.metronome) {
    const total = last.t + last.len;
    for (let b = 0; b * beatQ < total - 1e-6; b++) grClick(c, T0 + b * beatSec, b % beats === 0, 0.5);
  }
  // The mic goes through a low-pass filter: singing is kept, but the high metronome ticks
  // (2.5–3.2 kHz) are turned way down so they aren't heard as sung notes.
  const an = tap ? null : mic.an;
  // raw (unfiltered) mic audio for the troubleshooting log; marks map sample numbers to audio-clock time
  const rec = tap ? null : { sr: c.sampleRate, chunks: [], marks: [], n: 0 };
  const meta = { mode: st.mode, band: !!o.band, bandInstrument: o.bandInstrument, settings: Object.fromEntries(['ts', 'tempo', 'key', 'scale', 'clef', 'gradeVoice', 'countIn', 'countPitch', 'metronome'].map(k => [k, o[k]])), beatSec, countBeats, t0, avDelay: avDelayMs(), clicks: GR.clickLog };
  // Delay between a scheduled beat and the student hearing it: speaker buffer + Sound / playhead sync setting.
  let lat = null;
  try {
    const outLat = Math.max(0, c.currentTime - srHeard0(c));
    lat = outLat + avDelayMs() / 1000;
    if (!isFinite(lat)) lat = null;
  } catch { lat = null; }
  // written rests (singing over one counts against the singer) and whether a starting tone was played
  // (then the written key is required). Clicks only, or score practice: any key is fine, as before.
  // each rest knows its bar and beat, so the report can name it
  const RM = timeline.geo?.measures || [];
  const rests = timeline.filter(e => e.rest).map(e => {
    const k = RM.reduce((b, m, i) => m.t0 <= e.t + 1e-6 ? i : b, 0);
    return { t: e.t, len: e.len, bar: k + 1, beat: RM[k] ? 1 + (e.t - RM[k].t0) / beatQ : null };
  });
  const writtenKey = !tap && st.mode === 'solfege' && !!st.ex?.solfege && cueMode !== 'none';
  Object.assign(GR, { on: true, input, c, taps: tap ? [] : null, keys: tap ? [] : null, an, rec, meta, rests, writtenKey, buf: new Float32Array(2048), poll: 0, frames: [], host, exp, q, T0, end, btn, lat, gradePitch: !tap && timeline.some(e => e.midi != null), tl: timeline, idleHTML, retry: () => grStart(host, st, host.__timeline || timeline, host.querySelector('[data-sr="grade"]') || btn, input) });
  btn.innerHTML = grBtnHTML(input); btn.classList.add('on');
  if (tap) grMountTapPad(host);
  if (document.activeElement?.tagName === 'BUTTON') document.activeElement.blur();   // so Space taps, not clicks
  // Show the count-in numbers and the playhead while the student performs (same display as playback).
  // Positions are in quarter-note units from bar 1; the count-in sits at negative positions.
  const gClock = {
    anchorT: t0, anchorPos: -countBeats * beatQ, q, beatQ, beats, countBeats, countLen: countBeats * beatQ,
    cue, start: 0, fromM: 0, noNoteLight: true, alive: () => GR.on,
    pos(now) { return this.anchorPos + (now - this.anchorT) / this.q; },
    timeAt(pos) { return this.anchorT + (pos - this.anchorPos) * this.q; },
    // the playhead follows grading's own sound engine
    heard() { return srHeard0(c) - avDelayMs() / 1000; },
  };
  // The Playhead button stays live while grading: Off hides the line (the count-in numbers still show).
  srAnimate(host, new Proxy(st, { get: (t, k) => k === 'playhead' ? (host.__phMode ? host.__phMode() : (t.playhead && t.playhead !== 'off' ? t.playhead : 'beat')) : t[k] }), () => host.__timeline || timeline, gClock);
  GR.timer = setInterval(() => {
    const now = c.currentTime;
    if (tap) { if (now > GR.end) grStop(true); return; }
    const { an, buf } = GR; if (!an) return;
    if (now > GR.end) { grStop(true); return; }
    an.getFloatTimeDomainData(buf);
    // loudness over the newest 20 ms (at least one full cycle of a low voice, so it doesn't flicker)
    const W = Math.min(buf.length, Math.round(c.sampleRate * 0.02));
    let s = 0; for (let i = buf.length - W; i < buf.length; i++) s += buf[i] * buf[i];
    const rms = Math.sqrt(s / W);
    const flute = meta.bandInstrument === 'flute';
    const pitch = grPitchDue(now) ? muDetectPitch(buf, c.sampleRate, GR_MIN_RMS, flute ? GR_FLUTE_OPTS : GR_PITCH_OPTS) : null;
    if (++GR.poll % 4 === 0) {
      const liveBtn = GR.host?.querySelector('[data-sr="grade"]') || GR.btn;
      const m = liveBtn?.querySelector('.gr-mic-m');
      if (m) {
        const hot = rms >= GR_MIN_RMS;
        m.classList.toggle('hot', hot);
        const bar = m.querySelector('.gr-lvl > i');
        if (bar) bar.style.height = Math.min(100, Math.round((rms / 0.075) * 100)) + '%';
      }
    }
    const frame = { t: now, rms, f: pitch?.f ?? -1 };
    if (flute && pitch) frame.clarity = pitch.clarity;
    GR.frames.push(frame);
  }, 10);
}

// Pitch is read by time (at most every 25 ms), not on every Nth timer tick. The 10 ms timer often
// runs only every ~30 ms while the playhead draws, and reading on every 4th tick then gave a pitch
// only every ~120 ms: so few readings per note that one sharp or late reading could turn it red.
const GR_PITCH_GAP = 0.025;
function grPitchDue(now) {
  const last = GR.pitchAt;
  if (last != null && now >= last && now - last < GR_PITCH_GAP) return false;   // now < last: a new audio clock
  GR.pitchAt = now; return true;
}

// ---------- Space-bar & Touch-pad tapping (rhythm only, works on Mac, Windows, and iPad)
// A tap's time on the audio clock: the moment of sound that was coming out of the speakers when the
// key or finger went down, so taps compare with the count-in and metronome clicks the student heard.
function grTapTime(c, e) {
  const nowP = performance.now();
  let p = e && e.timeStamp; if (!(p > nowP - 1000 && p <= nowP + 5)) p = nowP;   // some browsers use another clock
  try { const ts = c.getOutputTimestamp && c.getOutputTimestamp(); if (ts && ts.contextTime > 0 && ts.performanceTime > 0) return ts.contextTime + (p - ts.performanceTime) / 1000; } catch { }
  return c.currentTime - (c.outputLatency || c.baseLatency || 0) - (nowP - p) / 1000;
}
// a short flash where the playhead is, so the student sees each tap land
function grTapFlash() {
  const staff = GR.host?.querySelector('.sr-staff, .sp-score'); if (!staff) return;
  const ph = staff.querySelector('.sr-ph, .sp-ph'), f = document.createElement('div');
  f.className = 'gr-tapflash';
  if (ph && !ph.hidden && ph.style.display !== 'none' && ph.style.left) Object.assign(f.style, { left: ph.style.left, top: ph.style.top, height: ph.style.height });
  else f.classList.add('corner');
  staff.appendChild(f); setTimeout(() => f.remove(), 450);
}
function grRecordTap(e) {
  if (!GR.on || GR.input !== 'tap' || !GR.taps || !GR.c) return;
  const t = grTapTime(GR.c, e);
  if (GR.T0 && t < GR.T0 - Math.min(0.25, (GR.q || 0.5) * 0.4)) return;   // ignore early taps during count-in
  GR.taps.push(t);
  grTapFlash();
}
// Every Space press (d), key-repeat (r), release (u) and Tap pad press (p) in a Tap take, with its
// audio-clock time, for the troubleshooting log: shows whether a tap was lost or added on the way in.
function grLogKey(kind, e) {
  if (GR.on && GR.keys && GR.c) GR.keys.push([kind, +grTapTime(GR.c, e).toFixed(4)]);
}
let grTapEl = null, grTapHandler = null, grTapClickBlocker = null;
function grMountTapPad(host) {
  grRemoveTapPad();
  const wrap = host?.querySelector('.sr-staff, .sp-score'); if (!wrap) return;
  grTapEl = wrap;
  grTapHandler = e => {
    if (e.target.closest?.('button, a, input, select, textarea')) return;
    e.preventDefault(); e.stopPropagation();
    grLogKey('p', e);
    grRecordTap(e);
  };
  grTapClickBlocker = e => {
    if (e.target.closest?.('button, a, input, select, textarea')) return;
    e.preventDefault(); e.stopPropagation();
  };
  wrap.addEventListener('pointerdown', grTapHandler, { capture: true });
  wrap.addEventListener('click', grTapClickBlocker, { capture: true });
}
function grRemoveTapPad() {
  if (grTapEl && grTapHandler) grTapEl.removeEventListener('pointerdown', grTapHandler, { capture: true });
  if (grTapEl && grTapClickBlocker) grTapEl.removeEventListener('click', grTapClickBlocker, { capture: true });
  grTapEl = null; grTapHandler = null; grTapClickBlocker = null;
}
window.grMountTapPad = grMountTapPad;
window.grRemoveTapPad = grRemoveTapPad;
// While grading (mic or tap) is getting ready or running, and for a moment after it ends, Space never
// plays the example: it is caught here before the Play / Stop shortcut. During a Tap take it is the tap.
const grOwnsSpace = () => GR.on || GR.starting || performance.now() < (GR.quietUntil || 0);
if (typeof window !== 'undefined' && window.addEventListener) {
window.addEventListener('keydown', e => {
  if (e.code !== 'Space' || !grOwnsSpace()) return;
  if (e.target.closest?.('input,textarea,select,[contenteditable="true"]')) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (document.activeElement?.tagName === 'BUTTON') document.activeElement.blur();
  grLogKey(e.repeat ? 'r' : 'd', e);
  if (!GR.on || GR.input !== 'tap' || e.repeat || !GR.taps) return;
  grRecordTap(e);
}, true);
window.addEventListener('keyup', e => {
  if (e.code === 'Space' && grOwnsSpace()) { grLogKey('u', e); e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
}

// ---------- The report drawn on the music
// Each written note is coloured by its result. A lane just above the staff shows when each note
// was heard (a dot) against where it is written (a small tick); a line joins them when it was early
// or late. Sounds or taps that match no note are small grey crosses; a missed note gets a red ring.
// Kept on the widget and redrawn with the music; it disappears when the example changes.
const grSig = tl => tl.filter(e => !e.rest && !e.tiedFrom).map(e => e.t.toFixed(3) + ':' + (e.midi ?? '')).join(',');
const GR_MARK_CLS = ['gr-n-ok', 'gr-n-timing', 'gr-n-missed', 'gr-n-pitch'];
function grClearMarks(host) {
  host.querySelectorAll('.gr-ov, .gr-chips').forEach(x => x.remove());
  host.querySelectorAll(GR_MARK_CLS.map(c => '.' + c).join(',')).forEach(x => x.classList.remove(...GR_MARK_CLS));
}
function grDrawMarks(host, tl) {
  grClearMarks(host);
  const G = host.__grResult;
  if (!G || !tl?.geo) return;
  // a different example now: this take can't be listened to any more, so it's thrown away
  if ((tl.parts || 1) > 1 || grSig(tl) !== G.sig) { if (!GR.on) { host.__grResult = null; if (typeof srStop === 'function' && SR_PLAY.extra?.length) srStop(); } return; }
  const staff = host.querySelector('.sr-staff'), svg = staff?.querySelector('svg'); if (!svg) return;
  // a small button on the music to clear (or bring back) the marks, even after the card is closed
  const chip = document.createElement('button');
  chip.className = 'gr-marks-chip'; chip.dataset.grchip = '1';
  chip.innerHTML = G.hidden ? 'Show grading marks' : `${IC('ico:close')} Clear marks`;
  chip.title = G.hidden ? 'Show the last grading on the music' : 'Remove the grading marks from the music';
  chip.onclick = e => { e.stopPropagation(); if (G.hidden) G.hidden = false; else { host.__grResult = null; if (SR_PLAY.extra?.length) srStop(); document.getElementById('gr-card')?.remove(); } grDrawMarks(host, tl); const mk = document.querySelector('#gr-card .gr-marks'); if (mk) mk.textContent = host.__grResult?.hidden === false ? 'Hide marks' : 'Show marks'; };
  const chips = document.createElement('div'); chips.className = 'gr-chips gr-marks-chip-row';
  // Reopen the full report card anytime after closing it
  const rep = document.createElement('button'); rep.className = 'gr-marks-chip'; rep.dataset.grchip = '1';
  rep.innerHTML = `${IC('ico:agenda')} Report`;
  rep.title = 'Reopen the grading report for this attempt';
  rep.onclick = e => { e.stopPropagation(); grShowCard(G.res, !!G.gradePitch, G.hist || tl?.grHist || [], host); };
  chips.appendChild(rep);
  // listen back stays here after the report is closed, for as long as this example is shown
  if (G.take && host.__listen && G.res.diag?.heard > 0) {
    const lb = document.createElement('button'); lb.className = 'gr-marks-chip gr-listen'; lb.dataset.grchip = '1';
    const playing = !!SR_PLAY.extra?.length;
    lb.innerHTML = playing ? IC('ico:stop') + ' Stop' : IC('ico:play') + ' Listen back'; if (playing) { lb.classList.add('on'); lb.dataset.idle = IC('ico:play') + ' Listen back'; }
    lb.onclick = e => { e.stopPropagation(); grListen(host, document.querySelector('#gr-card .gr-mix')?.value || G.mix || window.__grLastMix || 'both', lb); };
    chips.appendChild(lb);
  }
  chips.appendChild(chip); staff.appendChild(chips);
  if (G.hidden) return;
  const res = G.res, geo = tl.geo, NS = 'http://www.w3.org/2000/svg';
  const atk = tl.filter(e => !e.rest && !e.tiedFrom);
  if (atk.length !== res.notes.length || !geo.measures.length) return;
  const mk = (tag, a, parent) => { const n = document.createElementNS(NS, tag); for (const k in a) n.setAttribute(k, a[k]); parent.appendChild(n); return n; };
  // the lane sits above the highest note (stems included), but no more than 30 above the staff
  let up = 0; for (const m of geo.measures) for (const k of m.knots) if (k[2] != null) up = Math.max(up, m.y0 + 18 - k[2]);
  const rise = Math.min(Math.max(up, 4), 30) + 10, laneY = m => m.y0 + 18 - rise;
  const M = geo.measures, last = M[M.length - 1];
  const mAt = pos => M.find(m => pos >= m.t0 - 1e-6 && pos < m.t1 - 1e-6) || (pos < M[0].t0 ? M[0] : last);
  const xAt = (m, pos) => {
    const K = m.knots; let i = 0; while (i < K.length - 2 && pos >= K[i + 1][0]) i++;
    const a = K[i], b = K[i + 1] || a, f = b[0] > a[0] ? (pos - a[0]) / (b[0] - a[0]) : 0;
    return Math.max(m.x0 - 10, Math.min(m.x1 + 10, a[1] + f * (b[1] - a[1])));
  };
  const g = mk('g', { class: 'gr-ov' }, svg);
  let bar1Lbl = false;   // a letter over a first-bar note: the "All N half steps" label then sits above it
  for (const m of M) mk('line', { x1: m.x0 + 6, x2: m.x1 - 6, y1: laneY(m), y2: laneY(m), class: 'gr-lane' }, g);
  res.notes.forEach((n, i) => {
    const e = atk[i], m = mAt(e.t), x = xAt(m, e.t), y = laneY(m);
    const pitchBad = n.pitch && n.pitch !== 'ok';
    const late = n.status === 'timing' && !n.restOnly;   // a rest sung or tapped over is marked on the rest
    const cls = !n.match ? 'missed' : pitchBad ? 'pitch' : late ? 'timing' : 'ok';
    if (e.el?.classList) {
      e.el.classList.add('gr-n-' + cls);
      const bh = e.el.getAttribute?.('data-bh'); if (bh) document.getElementById(bh)?.classList.add('gr-n-' + cls);
    }
    mk('line', { x1: x, x2: x, y1: y - 6, y2: y + 6, class: 'gr-tick' }, g);   // where the note is written
    if (G.pick === i) mk('circle', { cx: x, cy: e.y ?? (m.y0 + m.y1) / 2, r: 15, class: 'gr-pick' }, g);   // the note picked in the report card
    if (!n.match) { mk('circle', { cx: x, cy: e.y ?? (m.y0 + m.y1) / 2, r: 11, class: 'gr-ring' }, g); return; }
    const tcls = late ? 'timing' : 'ok';
    // a little early or late stays on the note's own measure (an early first note of a line must not
    // jump to the end of the line above)
    const hp = e.t + (n.errMs || 0) / 1000 / res.q, hm = hp > m.t0 - 0.75 && hp < m.t1 + 0.75 ? m : mAt(hp), hx = xAt(hm, hp), hy = laneY(hm);
    if (hm === m && Math.abs(hx - x) > 1.5) mk('line', { x1: x, x2: hx, y1: y, y2: y, class: 'gr-off ' + tcls }, g);
    mk('circle', { cx: hx, cy: hy, r: 5, class: 'gr-dot ' + tcls }, g);
    // sung in another key: the key is named once (below), so only notes off even in that key get a letter
    const keyOnly = res.keyOff && n.pitch === 'wrong' && n.ownOk;
    const lbl = keyOnly ? '' : n.pitch === 'wrong' && n.sungAs ? n.sungAs.replace(/-?\d+$/, '') : n.pitch === 'octave' ? (n.octave > 0 ? 'oct ↑' : 'oct ↓') : n.pitch === 'none' ? '?' : n.joined ? 'joined' : '';
    if (lbl) mk('text', { x: hx, y: hy - 9, 'text-anchor': 'middle', class: 'gr-lbl' + (n.joined && !pitchBad ? ' soft' : '') }, g).textContent = lbl;
    if (lbl && hm === M[0]) bar1Lbl = true;
  });
  // rests sung, played or tapped over: the rest itself turns orange (ringed in blue only when picked on the card)
  (res.restHits || []).forEach((r, k) => {
    const e = tl.find(x => x.rest && Math.abs(x.t - r.t) < 1e-6); if (!e) return;
    const m = mAt(e.t);
    let x = xAt(m, e.t), cy = (m.y0 + m.y1) / 2;
    try { const b = e.el?.getBBox?.(); if (b && b.width) { x = b.x + b.width / 2; cy = b.y + b.height / 2; } } catch { }   // centered on the rest itself
    if (e.el?.classList) e.el.classList.add('gr-n-timing');
    if (G.pick === 'r' + k) mk('circle', { cx: x, cy, r: 15, class: 'gr-pick' }, g);
  });
  if (res.keyOff && G.gradePitch) {
    const m0 = M[0], k = Math.abs(res.keyOff);
    mk('text', { x: m0.x0 + 8, y: laneY(m0) - (bar1Lbl ? 27 : 9), 'text-anchor': 'start', class: 'gr-lbl' }, g).textContent = `All ${k} half step${k === 1 ? '' : 's'} ${res.keyOff < 0 ? 'low' : 'high'}`;
  }
  // sounds / taps that belong to no written note
  const used = new Set(res.notes.map(n => n.match).filter(Boolean)), total = last.t1;
  for (const d of res.det || []) {
    if (used.has(d)) continue;
    const p = (d.t - res.T0 - res.offsetSec) / res.q; if (!(p > -1 && p < total + 1)) continue;
    const m = mAt(p), x = xAt(m, p), y = laneY(m);
    mk('path', { d: `M${x - 4} ${y - 4}L${x + 4} ${y + 4}M${x + 4} ${y - 4}L${x - 4} ${y + 4}`, class: 'gr-extra' }, g);
  }
}

// ---------- Listen back: the take played against the example, in sync, with the playhead.
// The singer's steady delay (speakers, mic, reaction) is taken out, so what you hear is how each
// note sat against perfect timing. The mic recording is the raw (unfiltered) audio of the take.
// The recording's sample clock vs. the grader's audio clock: a straight-line fit of the marks, plus
// the small fixed lag between them (about one audio block, ~90 ms), found by lining up the
// recording's loudness with the loudness the grader saw.
function grTakeAudio(take) {
  if (take.audio) return take.audio;
  const rec = take.rec; if (!rec || !rec.chunks.length || rec.marks.length < 2) return null;
  const n = rec.n, x = new Float32Array(n); let o = 0; for (const a of rec.chunks) { x.set(a, o); o += a.length; }
  const M = rec.marks, k = M.length; let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const [sm, t] of M) { sx += t; sy += sm; sxx += t * t; sxy += t * sm; }
  const slope = (k * sxy - sx * sy) / (k * sxx - sx * sx) || rec.sr, icpt = (sy - slope * sx) / k;
  const sq = new Float64Array(n + 1); for (let i = 0; i < n; i++) sq[i + 1] = sq[i] + x[i] * x[i];
  const W = Math.round(rec.sr * 0.02), rmsAt = e => (e < W || e > n) ? 0 : Math.sqrt((sq[e] - sq[e - W]) / W);
  const F = take.frames.filter(f => f.t > take.T0 && f.t < take.end), fr = F.map(f => f.rms);
  const mean = a => a.reduce((p, c) => p + c, 0) / (a.length || 1), mf = mean(fr);
  let lag = 0.09, bestR = -2;
  if (F.length > 20) for (let L = -0.3; L <= 0.3001; L += 0.005) {
    const ar = F.map(f => rmsAt(Math.round(icpt + slope * (f.t + L)))), ma = mean(ar);
    let num = 0, da = 0, db = 0; for (let i = 0; i < F.length; i++) { const p = fr[i] - mf, q = ar[i] - ma; num += p * q; da += p * p; db += q * q; }
    const r = num / Math.sqrt(da * db || 1); if (r > bestR) { bestR = r; lag = L; }
  }
  let peak = 0; for (let i = 0; i < n; i++) { const v = Math.abs(x[i]); if (v > peak) peak = v; }
  take.audio = { x, sr: rec.sr, sampleAt: t => icpt + slope * (t + lag), gain: Math.max(1, Math.min(30, 0.6 / (peak || 1))), lag };
  return take.audio;
}
function grStopListen() {
  for (const n of GR.listenNodes || []) { try { n.stop ? n.stop() : n.disconnect(); } catch { } }
  GR.listenNodes = [];
  if (typeof SR_PLAY !== 'undefined') SR_PLAY.extra = [];
  document.querySelectorAll('.gr-listen.on').forEach(b => { b.classList.remove('on'); if (b.dataset.idle) b.innerHTML = b.dataset.idle; });
}
function grListen(host, mix, btn) {
  const G = host.__grResult, take = G?.take; if (!take || !host.__listen) return;
  if (btn?.classList.contains('on')) {
    grStopListen();
    if (host.__listenStop) host.__listenStop();
    else if (typeof srStop === 'function') srStop();
    return;
  }
  if (GR.on) return;
  const A = take.rec ? grTakeAudio(take) : null;
  if (take.rec && !A) return toast('The recording of this take is not available.');
  const c = ac(); c.resume && c.resume();
  const clock = host.__listen(take.tempo, { noMetro: !!A, mix, take });                       // the example from bar 1, at the tempo you performed (mute synth metronome when mic audio already has it)
  if (!clock) return;
  if (mix === 'rec') {
    // keep the playhead, mute the example (and its clicks, which have their own output)
    const m = clock.master || (typeof SR_PLAY !== 'undefined' ? SR_PLAY.master : null);
    if (m) { m.gain.value = 0; if (m.clk) m.clk.gain.value = 0; }
  }
  const out = c.createGain(); out.connect(musicOut(c));
  const nodes = [out];
  GR.listenNodes = nodes;
  if (typeof SR_PLAY !== 'undefined') SR_PLAY.extra = nodes;
  const when0 = clock.timeAt(0);                                // when bar 1, beat 1 sounds
  if (A) {
    const lead = 0.3, buf = c.createBuffer(1, A.x.length, A.sr); buf.getChannelData(0).set(A.x);
    const src = c.createBufferSource(); src.buffer = buf; out.gain.value = A.gain * (mix === 'rec' ? 1 : 0.85);
    src.connect(out);
    let off = A.sampleAt(take.T0 + take.offsetSec - lead) / A.sr, when = when0 - lead;
    if (off < 0) { when -= off; off = 0; }
    src.start(Math.max(c.currentTime, when), off); nodes.push(src);
  } else if (take.taps) {
    for (const t of take.taps) {                                 // each tap as a short wood click
      const at = when0 + (t - take.T0 - take.offsetSec); if (at < c.currentTime) continue;
      const os = c.createOscillator(), g = c.createGain();
      os.type = 'square'; os.frequency.value = 1800;
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.25, at + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
      os.connect(g).connect(out); os.start(at); os.stop(at + 0.06);
    }
  }
  if (btn) { btn.dataset.idle = btn.innerHTML; btn.innerHTML = IC('ico:stop') + ' Stop'; btn.classList.add('on'); }
}
