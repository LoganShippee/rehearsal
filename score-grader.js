'use strict';
/* Rehearsal score practice: Looper grading on any voice part & measure range
   (Sight-Reading-equivalent grading). Loaded right before web/score.js. */

function spGradeLine(ctl) {
  const { sc, st } = ctl;
  if (!sc || !sc.lines.length) return 0;
  if (st.gradeLine != null && sc.lines[st.gradeLine]) return +st.gradeLine;
  const S0 = spSolo(st).filter(i => sc.lines[i]);
  if (S0.length) {
    const sVocal = S0.find(i => !sc.lines[i].acc);
    return sVocal != null ? sVocal : S0[0];
  }
  const F = spFoc(st).filter(i => sc.lines[i]);
  if (F.length) {
    const fVocal = F.find(i => !sc.lines[i].acc);
    return fVocal != null ? fVocal : F[0];
  }
  const firstVocal = sc.lines.findIndex(L => !L.acc);
  return firstVocal >= 0 ? firstVocal : 0;
}
function spGradeRange(ctl) {
  const { sc, st } = ctl;
  if (!sc) return { a: 0, b: 0, loop: false };
  if (st.loop.on && sc.measures.length) return spRange(ctl);
  // If the user dragged a multi-measure range without Loop on, grade that exact range;
  // otherwise start from the selected measure (ctl.startAt) through the end (and trim cleanly on early Stop).
  if (sc.measures.length && st.loop.a !== st.loop.b) {
    const a = Math.max(0, Math.min(st.loop.a, st.loop.b, sc.measures.length - 1));
    const b = Math.min(sc.measures.length - 1, Math.max(st.loop.a, st.loop.b));
    const P = sc.perf;
    let best = null;
    P.forEach((pa, ja) => {
      if (pa.w !== a) return;
      for (let jb = ja; jb < P.length; jb++) if (P[jb].w === b) { if (!best || jb - ja < best[1] - best[0]) best = [ja, jb]; break; }
    });
    if (best) return { a: P[best[0]].start, b: P[best[1]].start + P[best[1]].len, loop: false };
    return { a: sc.measures[a].start, b: sc.measures[b].start + sc.measures[b].len, loop: false, written: true };
  }
  return spRange(ctl);
}
function spExpectedNotes(ctl, lineIdx, R, shift = 0) {
  const { sc, st } = ctl;
  if (!sc) return [];
  const fac = (Number(st.tempo) || 100) / 100;
  const q0 = 60 / spBpmAt(sc, R.a) / fac;
  const raw = (sc.pevents || sc.events)
    .filter(e => e.line === lineIdx && e.q >= R.a - 1e-6 && e.q < R.b - 1e-6)
    .sort((a, b) => a.q - b.q || b.midi - a.midi);
  // Deduplicate simultaneous chord notes in the same voice line (keep highest note at each attack time)
  const dedup = [];
  for (const e of raw) {
    const prev = dedup[dedup.length - 1];
    if (prev && Math.abs(e.q - prev.q) < 1e-3) continue;
    dedup.push(e);
  }
  const exp = [];
  let lastPm = -1, idxInBar = 0;
  for (const e of dedup) {
    const pm = e.pm ?? e.m;
    idxInBar = pm === lastPm ? idxInBar + 1 : 1;
    lastPm = pm;
    const tSec = spTimeBetweenQ(sc, R.a, e.q, fac);
    const endQ = Math.min(e.q + e.dur, R.b);
    const durSec = Math.max(0.04, spTimeBetweenQ(sc, e.q, endQ, fac));
    const perfM = sc.perf?.[pm];
    const dq = perfM ? (e.q - perfM.start) : (e.q - (sc.measures[e.m]?.start || 0));
    const barNum = Number(sc.measures[e.m]?.num) || (e.m + 1);
    exp.push({
      t: tSec / q0,
      len: durSec / q0,
      midi: e.midi == null ? null : e.midi + shift,
      writtenMidi: e.midi,
      bar: barNum,
      idx: idxInBar,
      m: e.m,
      pm,
      dq,
      pq: e.q,
      dur: e.dur,
      line: lineIdx,
    });
  }
  return exp;
}
async function spGradeStart(ctl, btn, inputOverride = null) {
  if (typeof GR === 'undefined') return toast('Grading engine not loaded.');
  if (GR.on) { grStop(true); return; }
  if (GR.starting) { GR.cancelStart = true; return; }
  if (SP_VREC.on) spStopVocalRec(false);
  if (SP_PLAY.ctl) spStop();
  spHoldStop();
  const { sc, st, host } = ctl;
  if (!sc) return;
  const lineIdx = spGradeLine(ctl);
  const line = sc.lines[lineIdx];
  const R = spGradeRange(ctl);
  const shift = (typeof GR_VOICE_SHIFT !== 'undefined' ? GR_VOICE_SHIFT[st.gradeVoice || 'written'] : 0) || 0;
  const exp = spExpectedNotes(ctl, lineIdx, R, shift);
  if (!exp.length) return toast(`No notes found for ${line?.name || 'this part'} in the selected measure range.`);
  let mode = inputOverride || st.gradeMode || 'mic'; if (mode === 'rhythm') mode = 'tap';
  const tap = mode === 'tap';
  const gradePitch = mode === 'mic';
  GR.starting = true; GR.cancelStart = false;
  const idleBtnHTML = btn ? btn.innerHTML : null;
  let mic = null, c0 = null;
  try {
    c0 = ac();
    await grResume(c0);
    if (c0.state !== 'running') return toast('Sound is not running yet. Press Grade again.');
    if (!tap) {
      try { mic = await grMic(); } catch (e) {
        if (typeof grShowMicError === 'function') grShowMicError(host, e, () => spGradeStart(ctl, btn, 'tap'), () => spGradeStart(ctl, btn, mode));
        else toast('Microphone not available: ' + e.message);
        return;
      }
      const ok = await grMicReady(mic, btn);
      if (!ok) {
        if (btn && idleBtnHTML) { btn.innerHTML = idleBtnHTML; btn.classList.remove('on'); }
        return;
      }
      await grResume(mic.c);
    }
  } finally { GR.starting = false; GR.cancelStart = false; }
  await spPianoReady(sc.events.map(e => e.midi)).catch(() => {});
  const c = tap ? c0 : mic.c;
  document.getElementById('gr-card')?.remove();
  host.__grResult = null;
  ctl.drawGradeMarks?.();
  if (typeof srKeepAwake === 'function') srKeepAwake(c);
  GR.out = playOut(c, 1);

  const fac = (Number(st.tempo) || 100) / 100;
  const q0 = 60 / spBpmAt(sc, R.a) / fac;
  const p0 = sc.perf.find(m => m.start <= R.a + 1e-9 && R.a < m.start + m.len), m0 = (p0 && sc.measures[p0.w]) || sc.measures[0];
  const bars = Math.max(1, Number(st.countIn) || 1);
  const atPickupStart = !!(m0?.pickup && Math.abs(R.a - (p0?.start ?? 0)) < 1e-6);
  const plan = spPickupCountInPlan(m0, bars, atPickupStart);
  const { nb, bu } = plan;
  const beatSec = bu * q0, countBeats = plan.clicks.length;
  const t0 = c.currentTime + 0.3;
  for (const cl of plan.clicks) grClick(c, t0 + cl.q * q0, cl.accent);
  const firstMidi = exp[0].midi;
  const countDur = plan.totalQ * q0;
  if (!tap && firstMidi != null) {
    grTone(c, t0, grCueMidi(firstMidi), Math.max(0.2, countDur - 0.14));
  }
  const T0 = t0 + countDur;
  const last = exp[exp.length - 1];
  const end = T0 + (last.t + last.len) * q0 + 0.8;
  const metroG = c.createGain(); metroG.gain.value = st.metronome ? 0.45 : 0; metroG.connect(GR.out.clk);
  const gradeBeats = [];
  for (const b of sc.pbeats) {
    if (b.q >= R.a - 1e-6 && b.q < R.b - 1e-6) {
      const dt = spTimeBetweenQ(sc, R.a, b.q, fac);
      spClick(metroG, T0 + dt, b.accent);
      const pm = sc.perf.find(m => b.q >= m.start - 1e-9 && b.q < m.start + m.len - 1e-9);
      const mm = (pm && sc.measures[pm.w]) || m0;
      const mNb = (mm.bt === 8 && mm.beats % 3 === 0 && mm.beats > 3) ? mm.beats / 3 : mm.beats;
      gradeBeats.push({ t: T0 + dt, beatNum: b.beatNum || 1, nb: mNb });
    }
  }
  if (st.gradeGuide && !tap) {
    const guideG = c.createGain(); guideG.gain.value = 0.5; guideG.connect(GR.out);
    for (const e of sc.pevents) {
      if (e.line === lineIdx || st.parts[e.line]?.on === false) continue;
      if (e.q < R.a - 1e-6 || e.q >= R.b - 1e-6) continue;
      const dt = spTimeBetweenQ(sc, R.a, e.q, fac);
      const durSec = spTimeBetweenQ(sc, e.q, Math.min(e.q + e.dur, R.b), fac);
      const gv = st.parts[e.line]?.vol ?? 1, pn = SP_PIANO.buffers?.[spNoteName(e.midi)];
      if (pn) spPianoNote(guideG, T0 + dt, e.midi, Math.max(0.05, durSec * 0.9), 0.22 * gv);
    }
  }
  const marks = [{ t: c.currentTime, q: R.a, hold: true }, { t: T0, q: R.a }];
  const stopQs = [...new Set(sc.pevents.filter(e => e.q >= R.a - 1e-6 && e.q <= R.b + 1e-6).map(e => e.q).concat([R.b]))].sort((a, b) => a - b);
  for (const sq of stopQs) marks.push({ t: T0 + spTimeBetweenQ(sc, R.a, sq, fac), q: sq });
  ctl.marks = marks;

  const histKey = `${st.fileId}|${lineIdx}|${R.a.toFixed(2)}-${R.b.toFixed(2)}`;
  ctl.grHistByKey ||= {};
  const tl = exp.map(e => ({ t: e.t, len: e.len, midi: e.midi, rest: false }));
  tl.grHist = (ctl.grHistByKey[histKey] ||= []);

  const mStartNum = exp[0]?.bar ?? (sc.measures[st.loop.on ? Math.min(st.loop.a, st.loop.b) : (ctl.startAt || 0)]?.num || '1');
  const mEndNum = exp[exp.length - 1]?.bar ?? (sc.measures[st.loop.on ? Math.max(st.loop.a, st.loop.b) : sc.measures.length - 1]?.num || String(sc.measures.length));
  const rangeLabel = String(mStartNum) === String(mEndNum) ? `m. ${mStartNum}` : `m. ${mStartNum}–${mEndNum}`;
  const effBpm = Math.round(spBpmAt(sc, R.a) * fac);
  const meta = {
    mode: gradePitch ? 'solfege' : 'rhythm',
    partName: line?.name || 'Score',
    modeLabel: `${line?.name || 'Score'} (${rangeLabel})`,
    fileId: st.fileId,
    lineIdx,
    range: R,
    settings: { ts: `${m0.beats}/${m0.bt}`, tempo: st.tempo, effBpm, gradeVoice: st.gradeVoice || 'written', countIn: bars, metronome: !!st.metronome },
    beatSec, countBeats, t0, avDelay: avDelayMs(),
  };
  let lat = null;
  try {
    const outLat = Math.max(0, c.currentTime - spHeardRaw(c));
    lat = outLat + spAvDelay();
    if (!isFinite(lat)) lat = null;
  } catch { lat = null; }

  const rec = tap ? null : { sr: c.sampleRate, chunks: [], marks: [], n: 0 };
  const idleHTML = idleBtnHTML;
  let gradeRaf = 0;
  const onFinish = () => {
    cancelAnimationFrame(gradeRaf); gradeRaf = 0;
    ctl._paintPlayhead = null;
    ctl.hideCountOverlay?.();
    ctl.hidePlayhead?.();
    ctl.updateBar?.();
  };
  Object.assign(GR, {
    on: true,
    trimEarlyStop: true,
    input: tap ? 'tap' : 'mic',
    c,
    taps: tap ? [] : null,
    an: tap ? null : mic.an,
    rec,
    meta,
    buf: new Float32Array(2048),
    poll: 0,
    frames: [],
    host,
    exp,
    q: q0,
    T0,
    end,
    btn,
    idleHTML,
    onFinish,
    metroGain: metroG,
    lat,
    gradePitch,
    tl,
    retry: () => spGradeStart(ctl, btn, mode),
  });
  if (btn) {
    btn.innerHTML = IC('ico:stop') + (tap ? ' Stop (tapping)' : ' Stop & grade <i class="gr-lvl" aria-hidden="true"></i>');
    btn.classList.add('on');
  }
  if (tap && typeof grMountTapPad === 'function') grMountTapPad(host);
  if (document.activeElement?.tagName === 'BUTTON') document.activeElement.blur();

  const scoreEl = ctl.root?.querySelector('.sp-score');
  const startNoteLbl = firstMidi != null ? grName(firstMidi) : null;
  let lastAnimAt = 0;
  const paintGrade = (rearmRaf = false) => {
    if (!GR.on || GR.host !== host) return false;
    lastAnimAt = performance.now();
    try {
      const heard = spHeardTime(c);
      const inCount = heard < T0;
      ctl.drawPlayhead(heard, inCount);
      if (inCount) {
        let activeCl = plan.clicks[0] || { beatNum: 1 };
        for (const cl of plan.clicks) if (heard >= t0 + cl.q * q0 - 1e-4) activeCl = cl;
        const bNum = activeCl.beatNum;
        if (typeof grUpdateVisualMetro === 'function') grUpdateVisualMetro(scoreEl, nb, bNum, true);
        ctl.showCountOverlay?.(String(bNum), `Grade <b>${esc(line?.name || 'Part')}</b> (${rangeLabel})${!tap && startNoteLbl ? ` · start on <b>${startNoteLbl}</b>` : tap ? ' · tap on each note' : ''}`, bNum === 1);
      } else {
        ctl.hideCountOverlay?.();
        let activeGb = null;
        for (const gb of gradeBeats) if (heard >= gb.t - 1e-4) activeGb = gb;
        if (typeof grUpdateVisualMetro === 'function') grUpdateVisualMetro(scoreEl, activeGb?.nb || nb, activeGb ? activeGb.beatNum : 0, false);
      }
    } catch { }
    if (rearmRaf && !gradeRaf && GR.on && GR.host === host) gradeRaf = requestAnimationFrame(animFrame);
    return true;
  };
  const animFrame = () => {
    gradeRaf = 0;
    if (paintGrade(false)) gradeRaf = requestAnimationFrame(animFrame);
  };
  ctl._paintPlayhead = () => paintGrade(true);
  gradeRaf = requestAnimationFrame(animFrame);

  GR.timer = setInterval(() => {
    const now = c.currentTime;
    if (GR.on && GR.host === host && performance.now() - lastAnimAt > 55) paintGrade(true);
    if (tap) { if (now > GR.end) grStop(true); return; }
    const { an, buf } = GR; if (!an) return;
    if (now > GR.end) { grStop(true); return; }
    an.getFloatTimeDomainData(buf);
    const W = Math.min(buf.length, Math.round(c.sampleRate * 0.02));
    let s = 0; for (let i = buf.length - W; i < buf.length; i++) s += buf[i] * buf[i];
    const rms = Math.sqrt(s / W);
    const f = grPitchDue(now) ? muDetectPitch(buf, c.sampleRate, GR_MIN_RMS, GR_PITCH_OPTS).f : -1;
    if (++GR.poll % 6 === 0) {
      const dot = btn?.querySelector('.gr-lvl');
      if (dot) dot.classList.toggle('hot', rms >= GR_MIN_RMS);
    }
    GR.frames.push({ t: now, rms, f });
  }, 10);
}
function spListenGrade(ctl, tempo, opts) {
  const G = ctl.host?.__grResult;
  if (!ctl.sc || !G) return null;
  const R = G.range || spGradeRange(ctl);
  return spPlay(ctl, {
    range: R,
    tempoPct: tempo || ctl.st.tempo || 100,
    noCountIn: true,
    leadSec: 0.35,
    noMetro: !!opts?.noMetro,
    noLoop: true,
    ignoreVocalRecs: true,
  });
}
