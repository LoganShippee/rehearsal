'use strict';
/* Rehearsal Online Homework — Student Audio, Offline Takes, Mic Sync & Engine Hooks.
   Loaded right before web/hw-student.js by hw.html and embed-hw-student.html.
   Shares HW_STATE and helpers with hw-student.js (classic script scope). */

const HW_MAX_AUDIO_BYTES = 15 * 1024 * 1024;
const HW_DB_NAME = 'rehearsal-hw-takes';
const HW_STORE = 'takes';
const HW_SYNC_SESSION_KEY = 'rehearsal-hw-sync-ok';
const HW_ROSTER_KEY = 'rehearsal-hw-roster-id';   // the student who last signed in by picking their name

// ---------- Audio codec detection & 16 kHz mono WAV fallback
function hwPickAudioMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const m of candidates) {
    try { if (MediaRecorder.isTypeSupported(m)) return m; } catch { }
  }
  return '';
}

function hwDownsampleTo16kWav(chunks, srcSr) {
  const total = chunks.reduce((s, a) => s + a.length, 0);
  if (!total) return new Blob([], { type: 'audio/wav' });
  const targetSr = Math.min(16000, srcSr || 44100);
  const ratio = (srcSr || 44100) / targetSr;
  const outLen = Math.max(1, Math.floor(total / ratio));
  const merged = new Float32Array(total);
  let off = 0;
  for (const c of chunks) { merged.set(c, off); off += c.length; }

  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(total, Math.max(start + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = start; j < end; j++) sum += merged[j];
    const v = Math.max(-1, Math.min(1, sum / (end - start)));
    out[i] = v < 0 ? v * 32768 : v * 32767;
  }

  const buf = new ArrayBuffer(44 + out.length * 2);
  const view = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); view.setUint32(4, 36 + out.length * 2, true);
  str(8, 'WAVE'); str(12, 'fmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, targetSr, true); view.setUint32(28, targetSr * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  str(36, 'data'); view.setUint32(40, out.length * 2, true);
  new Int16Array(buf, 44).set(out);
  return new Blob([buf], { type: 'audio/wav' });
}

// ---------- IndexedDB offline take store
function hwIdbOpen() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(HW_DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(HW_STORE)) {
        req.result.createObjectStore(HW_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function hwIdbPut(take) {
  const db = await hwIdbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(HW_STORE, 'readwrite');
    tx.objectStore(HW_STORE).put(take);
    tx.oncomplete = () => resolve(take);
    tx.onerror = () => reject(tx.error);
  });
}
async function hwIdbAll() {
  const db = await hwIdbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(HW_STORE, 'readonly');
    const req = tx.objectStore(HW_STORE).getAll();
    req.onsuccess = () => resolve((req.result || []).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)));
    req.onerror = () => reject(req.error);
  });
}
async function hwIdbDelete(id) {
  const db = await hwIdbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(HW_STORE, 'readwrite');
    tx.objectStore(HW_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
async function hwIdbClear() {
  const db = await hwIdbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(HW_STORE, 'readwrite');
    tx.objectStore(HW_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ---------- Warm pitch-reference playback helpers (Starting Pitch, Tonic Chord, Full Scale, Tempo)
function hwPlayMidi(c, time, midi, dur, gain = 0.9) {
  if (typeof grTone === 'function') { grTone(c, time, midi, dur, gain); return; }
  const f = 440 * Math.pow(2, (midi - 69) / 12);
  tone(f, Math.max(0, time - c.currentTime), dur, 'triangle', 0.25 * gain);
}
function hwMidiLabel(midi) {
  const names = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  return `${names[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}
function hwSightPitchInfo(st) {
  const o = st?.solfege || {};
  const firstDeg = st?.ex?.solfege?.pitches?.[0] ?? st?.ex?.solfege?.parts?.[0]?.pitches?.[0] ?? 0;
  const shift = (typeof grVoiceShift === 'function' ? grVoiceShift(st) : 0) + (Number(o.trans) || 0);
  const sp = d => srSpell(o.key || 'C', o.scale || 'major', d, o.clef || 'treble', o.octaveShift);
  const start = sp(firstDeg);
  const startMidi = start.midi + shift;
  return { sp, shift, startSyl: start.syl, startMidi, startName: hwMidiLabel(startMidi) };
}
async function hwPlayStartingPitch(st) {
  const c = ac(); await c.resume();
  const info = hwSightPitchInfo(st);
  hwPlayMidi(c, c.currentTime + 0.04, info.startMidi, 1.2, 0.95);
}
async function hwPlayTonicChord(st) {
  const c = ac(); await c.resume();
  const info = hwSightPitchInfo(st);
  const t0 = c.currentTime + 0.04;
  [0, 2, 4, 7].forEach((d, i) => hwPlayMidi(c, t0 + i * 0.14, info.sp(d).midi + info.shift, 1.15 - i * 0.1, 0.72));
}
async function hwPlayScale(st) {
  const c = ac(); await c.resume();
  const info = hwSightPitchInfo(st);
  const t0 = c.currentTime + 0.04;
  [0, 1, 2, 3, 4, 5, 6, 7].forEach((d, i) => hwPlayMidi(c, t0 + i * 0.24, info.sp(d).midi + info.shift, i === 7 ? 0.65 : 0.26, 0.8));
}
async function hwPlayTempoPulse(bpm = 84) {
  const c = ac(); await c.resume();
  const beat = 60 / clamp(Number(bpm) || 84, 30, 200);
  const t0 = c.currentTime + 0.05;
  for (let i = 0; i < 4; i++) {
    if (typeof grClick === 'function') grClick(c, t0 + i * beat, i === 0, 0.85);
    else tone(i === 0 ? 1100 : 780, 0.05 + i * beat, 0.05, 'triangle', 0.22 * metVol());
  }
}

// ---------- Mandatory Session Audio Sync Check
const HW_SYNC = { running: false, timers: [], keyHandler: null, mandatory: true, gain: null, onComplete: null };
// a 4-click count-in, then 6 taps; 4 good taps are enough for a steady median
const HW_SYNC_LEAD = 4, HW_SYNC_TAPS = 6, HW_SYNC_MIN_TAPS = 4;
function hwSyncSpaceSuppression() {
  try {
    const syncOpen = !$('#hw-sync-overlay')?.hidden;
    const studyCover = !!$('#hw-study-cover');
    window.__hwSuppressSpace = (HW_STATE.view !== 'runner') || syncOpen || studyCover || !!HW_STATE.srStudying;
  } catch { window.__hwSuppressSpace = false; }
}
function hwSyncIsDone() {
  // once per Chromebook (the measured delay is already saved per device); Sign Out asks again
  try { return localStorage.getItem(HW_SYNC_SESSION_KEY) === '1' || sessionStorage.getItem(HW_SYNC_SESSION_KEY) === '1'; } catch { return false; }
}
function hwClearSyncTimers() {
  HW_SYNC.timers.forEach(id => clearTimeout(id));
  HW_SYNC.timers = [];
  if (HW_SYNC.gain) {
    try { HW_SYNC.gain.gain.value = 0; HW_SYNC.gain.disconnect(); } catch { }
    HW_SYNC.gain = null;
  }
  if (HW_SYNC.keyHandler) { document.removeEventListener('keydown', HW_SYNC.keyHandler, true); HW_SYNC.keyHandler = null; }
  HW_SYNC.running = false;
}
function hwCloseSyncModal(force = false) {
  const overlay = $('#hw-sync-overlay');
  hwClearSyncTimers();
  hwSyncMicStop();
  if (overlay) overlay.hidden = true;
  const cb = HW_SYNC.onComplete;
  HW_SYNC.onComplete = null;
  hwSyncSpaceSuppression();
  if (cb && force) cb();
}
function hwNeedMicSyncGate() {
  return !HW_STATE.previewMode && !HW_STATE.teacherOpen && !hwSyncIsDone();
}
function hwOpenSyncModal(mandatory = false, onComplete = null) {
  hwClearSyncTimers();
  HW_SYNC.mandatory = mandatory;
  HW_SYNC.onComplete = typeof onComplete === 'function' ? onComplete : null;
  const overlay = $('#hw-sync-overlay'), dotsEl = $('#hw-sync-dots'), padBtn = $('#hw-sync-pad'),
    statusEl = $('#hw-sync-status'), startBtn = $('#hw-sync-start'), cancelBtn = $('#hw-sync-cancel'),
    xBtn = $('#hw-sync-x'), titleEl = $('#hw-sync-title');
  if (!overlay) return;
  if (titleEl) titleEl.textContent = 'Mic check';
  dotsEl.innerHTML = Array.from({ length: HW_SYNC_LEAD + HW_SYNC_TAPS }, (_, i) => `<span class="hw-sync-dot ${i < HW_SYNC_LEAD ? 'lead' : 'tap'}" data-sdot="${i}"></span>`).join('');
  padBtn.disabled = true;
  startBtn.disabled = false;
  startBtn.textContent = 'Start';
  startBtn.onclick = () => hwRunSyncTest();
  hwSyncMicStart();
  cancelBtn.hidden = true;
  statusEl.textContent = 'Wait for the 4 yellow clicks, then press Space.';
  overlay.hidden = false;
  hwSyncSpaceSuppression();
  if (xBtn) xBtn.onclick = () => hwCloseSyncModal(false);
  cancelBtn.onclick = () => hwCloseSyncModal(false);
  overlay.onclick = e => { if (e.target === overlay) hwCloseSyncModal(false); };
  HW_SYNC.keyHandler = e => {
    if (overlay.hidden) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      hwCloseSyncModal(false);
    }
  };
  document.addEventListener('keydown', HW_SYNC.keyHandler, true);
}

// Step 1 of "Get ready": turn the mic on right away (so Chrome asks now, not mid-homework) and show a live
// level bar. Its own short-lived stream, closed with the dialog; grading opens the mic itself later.
const HW_SYNC_MIC = { stream: null, raf: 0, ctx: null, heard: false };
async function hwSyncMicStart() {
  const msg = $('#hw-sync-mic-msg'), fill = $('#hw-sync-meter');
  if (!msg || !fill || HW_SYNC_MIC.stream) return;
  HW_SYNC_MIC.heard = false;
  fill.style.width = '0%'; fill.classList.remove('ok');
  msg.innerHTML = 'When Chrome asks, click <strong>Allow while visiting the site</strong>.';
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    msg.innerHTML = err?.name === 'NotAllowedError'
      ? 'Mic is blocked. Click the icon left of the web address, set <strong>Microphone</strong> to <strong>Allow</strong>, then reload.'
      : 'No microphone found. Plug one in, or ask your teacher.';
    return;
  }
  if ($('#hw-sync-overlay')?.hidden) { stream.getTracks().forEach(t => t.stop()); return; }
  HW_SYNC_MIC.stream = stream;
  msg.innerHTML = 'Say <strong>“ah”</strong>. The bar should move.';
  const c = ac();
  const resume = () => { try { c.resume(); } catch { } };
  resume();
  $('#hw-sync-overlay')?.addEventListener('pointerdown', resume, { once: true });
  const src = c.createMediaStreamSource(stream), an = c.createAnalyser();
  an.fftSize = 1024; src.connect(an);
  HW_SYNC_MIC.ctx = { src, an };
  const buf = new Float32Array(an.fftSize);
  const tickMeter = () => {
    if (!HW_SYNC_MIC.stream) return;
    an.getFloatTimeDomainData(buf);
    let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    const rms = Math.sqrt(sum / buf.length), pct = Math.min(100, Math.round(rms * 400));
    fill.style.width = pct + '%';
    if (!HW_SYNC_MIC.heard && rms > 0.04) {
      HW_SYNC_MIC.heard = true;
      fill.classList.add('ok');
      msg.textContent = 'Your mic works.';
    }
    HW_SYNC_MIC.raf = requestAnimationFrame(tickMeter);
  };
  tickMeter();
}
function hwSyncMicStop() {
  cancelAnimationFrame(HW_SYNC_MIC.raf); HW_SYNC_MIC.raf = 0;
  try { HW_SYNC_MIC.ctx?.src.disconnect(); } catch { }
  HW_SYNC_MIC.ctx = null;
  HW_SYNC_MIC.stream?.getTracks().forEach(t => t.stop());
  HW_SYNC_MIC.stream = null;
}
async function hwRunSyncTest() {
  if (HW_SYNC.running) return;
  hwClearSyncTimers();
  HW_SYNC.running = true;
  try { sessionStorage.removeItem(HW_SYNC_SESSION_KEY); localStorage.removeItem(HW_SYNC_SESSION_KEY); } catch { }
  const overlay = $('#hw-sync-overlay'), dots = $$('#hw-sync-dots .hw-sync-dot'),
    padBtn = $('#hw-sync-pad'), statusEl = $('#hw-sync-status'), startBtn = $('#hw-sync-start');
  dots.forEach(d => d.classList.remove('active', 'done'));
  startBtn.disabled = true; padBtn.disabled = false;

  const c = ac(); await c.resume();
  const clickBus = c.createGain();
  clickBus.gain.value = 1.0;
  clickBus.connect(c.destination);
  HW_SYNC.gain = clickBus;

  const beat = 60 / 90, t0 = c.currentTime + 0.5, lead = HW_SYNC_LEAD, n = HW_SYNC_TAPS, clicks = [];
  for (let i = 0; i < lead + n; i++) {
    const t = t0 + i * beat;
    const osc = c.createOscillator(), env = c.createGain();
    osc.type = 'triangle';
    osc.frequency.value = i % 4 === 0 ? 1100 : 780;
    const vol = (i % 4 === 0 ? 0.34 : 0.24) * metVol();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(Math.max(0.001, vol), t + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
    osc.connect(env).connect(clickBus);
    osc.start(t);
    osc.stop(t + 0.06);
    if (i >= lead) clicks.push(t);
    const msUntil = Math.max(0, (t - c.currentTime) * 1000);
    HW_SYNC.timers.push(setTimeout(() => {
      dots.forEach(d => d.classList.remove('active'));
      if (dots[i]) dots[i].classList.add('active');
      if (i < lead) statusEl.textContent = `Listen… ${i + 1}`;
      else if (i === lead) statusEl.textContent = 'Press Space now!';
    }, msUntil));
  }

  const diffs = [], usedClicks = new Set();
  const recordTap = e => {
    if (!HW_SYNC.running) return;
    const t = typeof grTapTime === 'function' ? grTapTime(c, e) : c.currentTime;
    let bestIdx = -1, bestDist = Infinity;
    for (let i = 0; i < clicks.length; i++) {
      const dist = Math.abs(clicks[i] - t);
      if (dist < bestDist) { bestDist = dist; bestIdx = i; }
    }
    if (bestIdx >= 0 && bestDist < beat / 2 && !usedClicks.has(bestIdx)) {
      usedClicks.add(bestIdx);
      diffs.push(t - clicks[bestIdx]);
      if (dots[lead + bestIdx]) dots[lead + bestIdx].classList.add('done');
    }
    padBtn.classList.remove('hit'); void padBtn.offsetWidth; padBtn.classList.add('hit');
    setTimeout(() => padBtn.classList.remove('hit'), 110);
    statusEl.textContent = `${diffs.length} of ${n}`;
  };

  padBtn.onpointerdown = e => { e.preventDefault(); recordTap(e); };
  HW_SYNC.keyHandler = e => {
    if (overlay.hidden) return;
    if (e.code === 'Space' && !e.repeat) { e.preventDefault(); e.stopImmediatePropagation(); recordTap(e); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); hwCloseSyncModal(false); }
  };
  document.addEventListener('keydown', HW_SYNC.keyHandler, true);

  const totalMs = Math.max(0, (t0 + (lead + n) * beat + 0.55 - c.currentTime) * 1000);
  HW_SYNC.timers.push(setTimeout(() => {
    hwClearSyncTimers(); padBtn.disabled = true; dots.forEach(d => d.classList.remove('active'));
    if (diffs.length < HW_SYNC_MIN_TAPS) {
      statusEl.textContent = 'Not enough taps. Try again.';
      startBtn.disabled = false; startBtn.textContent = 'Try again';
      return;
    }
    const medianSec = [...diffs].sort((a, b) => a - b)[Math.floor(diffs.length / 2)];
    const ms = setAvDelay(medianSec * 1000);
    try { sessionStorage.setItem(HW_SYNC_SESSION_KEY, '1'); localStorage.setItem(HW_SYNC_SESSION_KEY, '1'); } catch { }
    hwRenderHeaderChips();
    statusEl.textContent = 'Done. You’re ready!';
    statusEl.title = `${ms} ms on this ${DEVICE}`;
    startBtn.disabled = false; startBtn.textContent = 'Continue';
    startBtn.onclick = () => hwCloseSyncModal(true);
  }, totalMs));
}
window.openAvCal = () => hwOpenSyncModal(false);

// ---------- Local summary builder before uploading to Worker
// Overall = rhythm and pitch mixed by the teacher's "Score counts" choice (pitchWeight = % from right notes,
// 50 when unset). Must match validateAndRecomputeSubmission in tools/hw-worker/src/submissions.js.
function hwOverallPct(rhythmPct, pitchPct, pitchWeight) {
  const n = Number(pitchWeight);
  const w = Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 50;
  return Math.max(0, Math.min(100, Math.round((rhythmPct * (100 - w) + pitchPct * w) / 100)));
}
function hwBuildSubmissionSummary(type, label, gradeResult, audioBlob, durationSec, expectedSec, meta = {}, autoSubmit = false) {
  const flags = [];
  let overallPct = null, rhythmPct = null, pitchPct = null, resultsJson = null;

  if (gradeResult?.res) {
    const res = gradeResult.res;
    const notes = Array.isArray(res.notes) ? res.notes : [];
    const total = notes.length;
    const rOk = notes.filter(n => n.status === 'ok' || n.status === 'pitch').length;
    const rHalf = notes.filter(n => n.status === 'timing').length;
    rhythmPct = total ? Math.round(((rOk + 0.5 * rHalf) / total) * 100) : Math.round(res.rhythmPct || 0);
    if (gradeResult.gradePitch && total) {
      const pOk = notes.filter(n => n.status === 'ok' || (n.status === 'timing' && n.pitch === 'ok')).length;
      pitchPct = Math.round((pOk / total) * 100);
      overallPct = hwOverallPct(rhythmPct, pitchPct, HW_STATE.activeAssignment?.config?.pitchWeight);
    } else {
      overallPct = rhythmPct;
    }

    const frames = gradeResult.take?.frames || [];
    const rmsPeak = frames.reduce((m, f) => Math.max(m, f.rms || 0), 0);
    if (!gradeResult.take?.taps) {
      if (rmsPeak < 0.008 && overallPct >= 50) flags.push('low_rms_high_score');
      if (!audioBlob || audioBlob.size === 0) flags.push('missing_audio');
    }
    if (expectedSec > 1 && durationSec > 0 && durationSec < expectedSec * 0.5) flags.push('duration_too_short');

    resultsJson = {
      engineRhythmPct: Math.round(res.rhythmPct || 0),
      enginePitchPct: res.pitchPct == null ? null : Math.round(res.pitchPct),
      recomputedOverallPct: overallPct,
      strictness: res.strictness || null,
      offsetMs: res.offsetMs ?? null,
      driftCents: res.driftCents ?? null,
      extra: res.extra ?? 0,
      rmsPeak: +rmsPeak.toFixed(4),
      inputMode: gradeResult.take?.taps ? 'tap' : (gradeResult.gradePitch ? 'mic_pitch_rhythm' : 'mic_rhythm'),
      noteCount: total,
      notes: notes.map((n, i) => ({
        bar: n.bar, idx: n.idx, status: n.status, pitch: n.pitch || null, cents: n.cents ?? null, errMs: n.errMs ?? null,
        written: n.written ?? null, sungAs: n.sungAs || null, octave: n.octave || null, joined: n.joined || null,
        t: Number.isFinite(gradeResult.exp?.[i]?.t) ? +gradeResult.exp[i].t.toFixed(4) : null,
      })),
      // so the teacher's review can draw the same marks on the music as the student's grade card
      q: res.q || null,
      lineIdx: gradeResult.lineIdx ?? null,
      // the server keeps only a few text fields, so "guide used" rides along on the range label
      rangeLabel: meta.guide ? ((res.rangeLabel ? res.rangeLabel + ' · ' : '') + 'with piano guide').slice(0, 40) : (res.rangeLabel || null),
      guide: !!meta.guide,
      partName: res.partName || null,
      heard: res.diag?.heard ?? null,
      extraAt: (() => {
        const used = new Set(notes.map(n => n.match).filter(Boolean));
        return (res.det || []).filter(d => !used.has(d) && res.q).map(d => +((d.t - res.T0 - (res.offsetSec || 0)) / res.q).toFixed(3)).filter(Number.isFinite);
      })(),
    };
  } else if (!audioBlob || audioBlob.size === 0) {
    flags.push('missing_audio');
  }

  if (audioBlob && audioBlob.size > HW_MAX_AUDIO_BYTES) flags.push('audio_over_15mb');

  return {
    id: 'take_' + uid(),
    assignmentId: HW_STATE.activeAssignment?.id || `preview_${type}`,
    assignmentTitle: HW_STATE.activeAssignment?.title || label,
    studentId: HW_STATE.previewMode ? 'teacher_preview' : (HW_STATE.session?.student?.id || 'local'),
    attemptStartId: meta.attemptStartId || null,
    createdAt: Date.now(),
    status: 'draft',
    uploadState: 'draft', // 'draft' | 'uploading' | 'queued_offline' | 'submitted'
    serverSubmissionId: null,
    lastUploadError: null,
    autoSubmitted: !!autoSubmit,
    submittedAt: null,
    type, label, overallPct, rhythmPct, pitchPct,
    durationSec: +Number(durationSec || 0).toFixed(2),
    expectedSec: expectedSec ? +Number(expectedSec).toFixed(2) : null,
    audioMime: audioBlob?.type || null,
    audioBytes: audioBlob?.size || 0,
    audioBlob: audioBlob || null,
    integrityFlags: flags,
    resultsJson,
    meta,
  };
}

// ---------- Zero-touch MediaRecorder hook around web/grade.js
const HW_GRADE_CAP = { mr: null, chunks: [], mime: '', startedAt: 0, activeContext: null };

function hwStartParallelRecorder(stream) {
  hwAbortParallelRecorder();
  const mime = hwPickAudioMime();
  HW_GRADE_CAP.chunks = []; HW_GRADE_CAP.mime = mime; HW_GRADE_CAP.startedAt = performance.now();
  if (!stream || !mime) return;
  try {
    const mr = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 48000 });
    mr.ondataavailable = e => { if (e.data && e.data.size > 0) HW_GRADE_CAP.chunks.push(e.data); };
    // No timeslice: avoids 4x/sec encoder-flush stalls that stutter metronome/playback on school laptops.
    mr.start(); HW_GRADE_CAP.mr = mr;
  } catch { HW_GRADE_CAP.mr = null; }
}
function hwAbortParallelRecorder() {
  if (HW_GRADE_CAP.mr && HW_GRADE_CAP.mr.state !== 'inactive') { try { HW_GRADE_CAP.mr.stop(); } catch { } }
  HW_GRADE_CAP.mr = null; HW_GRADE_CAP.chunks = [];
}
function hwFinishParallelRecorder(recFallback) {
  const mr = HW_GRADE_CAP.mr, mime = HW_GRADE_CAP.mime || 'audio/webm';
  const elapsed = HW_GRADE_CAP.startedAt ? (performance.now() - HW_GRADE_CAP.startedAt) / 1000 : 0;
  HW_GRADE_CAP.mr = null;
  const buildFallbackWav = () => {
    if (recFallback && Array.isArray(recFallback.chunks) && recFallback.chunks.length) {
      const totalSamples = recFallback.chunks.reduce((s, a) => s + a.length, 0);
      return { blob: hwDownsampleTo16kWav(recFallback.chunks, recFallback.sr || 44100), durationSec: recFallback.sr ? totalSamples / recFallback.sr : elapsed };
    }
    return { blob: null, durationSec: elapsed };
  };
  if (!mr) return Promise.resolve(buildFallbackWav());
  return new Promise(resolve => {
    const finalize = () => {
      if (HW_GRADE_CAP.chunks.length) {
        const blob = new Blob(HW_GRADE_CAP.chunks, { type: mr.mimeType || mime });
        if (blob.size > 0) { resolve({ blob, durationSec: elapsed }); return; }
      }
      resolve(buildFallbackWav());
    };
    if (mr.state === 'inactive') { finalize(); return; }
    mr.addEventListener('stop', finalize, { once: true });
    try { mr.stop(); } catch { resolve(buildFallbackWav()); }
  });
}

function hwInstallEngineHooks(onTakeSaved) {
  if (window.__hwHooksInstalled) return;
  window.__hwHooksInstalled = true;

  if (typeof grStart === 'function') {
    const origGrStart = window.grStart;
    window.grStart = async function (host, st, timeline, btn, input = 'mic') {
      const wasRunning = typeof GR !== 'undefined' && (GR.on || GR.starting);
      const res = await origGrStart.call(this, host, st, timeline, btn, input);
      if (!wasRunning && typeof GR !== 'undefined' && GR.on) {
        const autoSubmit = HW_STATE.tab === 'sight' && HW_STATE.srTrueMode && !HW_STATE.teacherOpen;
        HW_GRADE_CAP.activeContext = {
          type: 'sight',
          label: `Sight Reading (${st.mode === 'solfege' ? 'Solfege · Mic' : 'Rhythm · ' + (input === 'tap' ? 'Spacebar/Tap' : 'Mic')})`,
          host,
          autoSubmit,
          expectedSec: Math.max(0, (GR.end || 0) - (GR.T0 || 0) - 0.8),
          meta: {
            mode: st.mode, input, ts: st[st.mode]?.ts, tempo: st[st.mode]?.tempo, key: st[st.mode]?.key,
            trueSightRead: !!HW_STATE.srTrueMode, studySeconds: HW_STATE.srTrueMode ? HW_STATE.srStudySec : 0,
            attemptStartId: HW_STATE.activeAttemptStart?.id || null,
            syncMs: avDelayMs(), strictness: typeof grStrictnessValues === 'function' ? grStrictnessValues() : { rhythm: 25, pitch: 25 },
          },
        };
        if (input !== 'tap' && GR.mic?.stream) hwStartParallelRecorder(GR.mic.stream);
        else hwAbortParallelRecorder();
      } else if (!wasRunning && typeof GR !== 'undefined' && !GR.on && !GR.starting) hwMicCloseSoon(0);   // cancelled while the mic was starting: don't leave it open
      return res;
    };
  }

  // score.js loads later (hw-notation.js), so this hook is also run again once it arrives.
  window.hwInstallScoreHook = () => {
    if (window.__hwScoreHookInstalled || typeof spGradeStart !== 'function') return;
    window.__hwScoreHookInstalled = true;
    const origSpGradeStart = window.spGradeStart;
    window.spGradeStart = async function (ctl, btn, inputOverride = null) {
      const wasRunning = typeof GR !== 'undefined' && (GR.on || GR.starting);
      const res = await origSpGradeStart.call(this, ctl, btn, inputOverride);
      if (!wasRunning && typeof GR !== 'undefined' && GR.on) {
        let mode = inputOverride || ctl?.st?.gradeMode || 'mic'; if (mode === 'rhythm') mode = 'tap';
        HW_GRADE_CAP.activeContext = {
          type: 'score',
          label: `Score Practice (${ctl?.st?.name || HW_STATE.activeAssignment?.title || 'Score Check-In'})`,
          host: ctl?.host,
          autoSubmit: false,
          expectedSec: Math.max(0, (GR.end || 0) - (GR.T0 || 0) - 0.8),
          meta: {
            scoreName: ctl?.st?.name || 'Score Check-In', gradeMode: mode, tempo: ctl?.st?.tempo || null,
            attemptStartId: null, guide: !!ctl?.st?.gradeGuide && mode !== 'tap',
            syncMs: avDelayMs(), strictness: typeof grStrictnessValues === 'function' ? grStrictnessValues() : { rhythm: 25, pitch: 25 },
          },
        };
        if (mode !== 'tap' && GR.mic?.stream) hwStartParallelRecorder(GR.mic.stream);
        else hwAbortParallelRecorder();
      } else if (!wasRunning && typeof GR !== 'undefined' && !GR.on && !GR.starting) hwMicCloseSoon(0);   // cancelled while the mic was starting: don't leave it open
      return res;
    };
  };
  hwInstallScoreHook();

  if (typeof grShowCard === 'function') {
    const origGrShowCard = window.grShowCard;
    const seen = new WeakSet();   // Report reopens the same result without recording another take.
    window.grShowCard = function (res, gradePitch, hist, host, fromRecent) {
      const out = origGrShowCard.call(this, res, gradePitch, hist, host, fromRecent);
      if (HW_STATE.freePractice) { HW_GRADE_CAP.activeContext = null; hwAbortParallelRecorder(); return out; }   // just practice: the card is the result, nothing saved
      if (!fromRecent && host?.__grResult) {
        if (seen.has(host.__grResult)) return out;
        seen.add(host.__grResult);
        const ctx = HW_GRADE_CAP.activeContext || {
          type: host.classList?.contains('score-host') ? 'score' : 'sight',
          label: host.classList?.contains('score-host') ? 'Score Practice' : 'Sight Reading',
          autoSubmit: false, expectedSec: 0, meta: {},
        };
        HW_GRADE_CAP.activeContext = null;
        const studyBar = $('#hw-study-bar');
        if (studyBar && ctx.autoSubmit) {
          studyBar.classList.remove('live');
          studyBar.classList.add('done');
          const timerEl = $('#hw-study-timer');
          if (timerEl) timerEl.textContent = 'DONE';
          const msgEl = $('#hw-study-msg');
          if (msgEl) {
            msgEl.innerHTML = HW_STATE.previewMode
              ? '<strong>Completed!</strong> Grading your preview take locally…'
              : '<strong>Done!</strong> Turning in your take…';
          }
          const pWrap = $('#hw-study-pitches');
          if (pWrap) pWrap.innerHTML = `<span class="hw-pill draft">${esc(HW_STATE.previewMode ? 'Grading…' : 'Uploading…')}</span>`;
        }
        const grObj = host.__grResult;
        hwFinishParallelRecorder(grObj.take?.rec).then(async ({ blob, durationSec }) => {
          const take = hwBuildSubmissionSummary(
            ctx.type, ctx.label, grObj, grObj.take?.taps ? null : blob, durationSec, ctx.expectedSec, ctx.meta, ctx.autoSubmit
          );
          if (hwTakeIsEmpty(take, grObj)) { toast('Nothing was heard, so that take wasn’t saved.'); return; }
          await hwIdbPut(take);
          await hwPruneTakes(take);
          HW_STATE.latestTakeId = take.id;
          if (!HW_STATE.previewMode && !HW_STATE.teacherOpen && host.isConnected) {
            $('#hw-takes-card').open = false;
          }
          await onTakeSaved(take);
          if (!HW_STATE.previewMode && !HW_STATE.teacherOpen) $('#hw-latest-banner')?.scrollIntoView({ block: 'nearest' });
          if (HW_STATE.previewMode) {
            if (ctx.autoSubmit) {
              const msgEl = $('#hw-study-msg'), pWrap = $('#hw-study-pitches');
              const scoreBit = take.overallPct != null ? ` Score: ${take.overallPct}% —` : '';
              if (msgEl) {
                msgEl.innerHTML = `<strong>Preview complete!</strong>${esc(scoreBit)} Nothing was saved to your Gradebook. Click <strong>Reset Preview</strong> above to try again.`;
              }
              if (pWrap) pWrap.innerHTML = `<span class="hw-pill submitted">Preview Complete</span>`;
            }
            toast(`Preview take graded (${take.overallPct != null ? take.overallPct + '%' : 'audio'}) — sandbox only, not saved to Gradebook`);
          } else if (ctx.autoSubmit && HW_STATE.session && !HW_STATE.teacherOpen) {
            await hwUploadTake(take.id);
          }
        }).catch(err => console.error('Failed saving graded take:', err));
      }
      return out;
    };
  }

  // When a take ends, close the mic soon instead of 2 minutes later (the app keeps it open between takes
  // for Macs; on a student's Chromebook the browser's mic light staying on looks like it's still recording).
  // A cancelled take also stops the background recorder, so it can't turn into an empty take later.
  if (typeof grStop === 'function') {
    const origGrStop = window.grStop;
    window.grStop = function (show = true) {
      const wasOn = typeof GR !== 'undefined' && GR.on;
      const out = origGrStop.call(this, show);
      if (wasOn) {
        if (!show) { HW_GRADE_CAP.activeContext = null; hwAbortParallelRecorder(); }
        hwMicCloseSoon(show ? HW_MIC_IDLE_MS : 0);
      }
      return out;
    };
  }
}
const HW_MIC_IDLE_MS = 20000;
function hwMicCloseSoon(ms) {
  if (typeof GR === 'undefined' || !GR.mic || typeof grMicClose !== 'function') return;
  clearTimeout(GR.mic.idle);
  GR.mic.idle = setTimeout(grMicClose, ms);
}
