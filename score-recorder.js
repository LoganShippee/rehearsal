'use strict';
/* Rehearsal score practice: Sung-voice audio recording, WAV encode/decode,
   and IndexedDB persistence. Loaded right before web/score.js. */

// ---------- Crisp inline SVG icons matching Rehearsal's icons.js stroke style
function spSvg(kind) {
  const paths = {
    mic: '<path d="M12 19v3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><rect x="9" y="2" width="6" height="13" rx="3"/>',
    stop: '<rect width="14" height="14" x="5" y="5" rx="2" fill="currentColor"/>',
    trash: '<path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    reload: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  };
  return `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[kind] || ''}</svg>`;
}

// ---------- Sung-Voice Audio Recording & IndexedDB Persistence (16-bit PCM WAV + Float32 AudioBuffer)
const SP_VOCAL_MEM = new Map(); // in-memory cache keyed by `${fileId}:${lineIdx}`
let SP_VOCAL_IDB = null;
function spVocalIdbOpen() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB unavailable'));
  return SP_VOCAL_IDB ||= new Promise((res, rej) => {
    try {
      const r = indexedDB.open('rehearsal-vocals', 1);
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('vocals')) r.result.createObjectStore('vocals'); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    } catch (e) { rej(e); }
  });
}
async function spVocalIdbDo(mode, fn) {
  const db = await spVocalIdbOpen();
  return new Promise((res, rej) => {
    const tx = db.transaction('vocals', mode), req = fn(tx.objectStore('vocals'));
    tx.oncomplete = () => res(req && req.result);
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}
function spEncodeWav(samples, sr) {
  const n = samples.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++, o += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(o, s < 0 ? s * 32768 : s * 32767, true);
  }
  return buf;
}
function spDecodeWavToFloat32(wavBuf) {
  const v = new DataView(wavBuf);
  const sr = v.getUint32(24, true) || 48000;
  const dataBytes = Math.max(0, wavBuf.byteLength - 44);
  const n = dataBytes >> 1;
  const out = new Float32Array(n);
  let o = 44;
  for (let i = 0; i < n; i++, o += 2) out[i] = v.getInt16(o, true) / 32768;
  return { samples: out, sampleRate: sr };
}
function spToAudioBuffer(c, samples, sr) {
  const buf = c.createBuffer(1, Math.max(1, samples.length), sr);
  buf.getChannelData(0).set(samples);
  return buf;
}
// takeKey is only set while practicing a verse other than the usual one (score-verses.js), so each verse keeps its own recording.
const spVocalKey = (ctl, lineIdx) => `${ctl.st.fileId}:${lineIdx}${ctl.sc?.takeKey ? ':' + ctl.sc.takeKey : ''}`;
// Each record retains all takes. The last chosen take wins only where it has audio.
function spRecordedEnd(sc, rec) {
  const { startBeat: start, endBeat: end, durationSec } = rec;
  const factor = rec.recordedTempoPct / 100 || rec.recordedBpm / spBpmAt(sc, start);
  if (spTimeBetweenQ(sc, start, end, factor) <= durationSec + .01) return end;
  let lo = start, hi = end;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    if (spTimeBetweenQ(sc, start, mid, factor) > durationSec) hi = mid;
    else lo = mid;
  }
  return lo;
}

function spTakeGroup(takes, sc) {
  let segments = [];
  for (const rec of takes) {
    const start = rec.startBeat, end = spRecordedEnd(sc, rec);
    const next = [];
    for (const old of segments) {
      if (old.end <= start || old.start >= end) next.push(old);
      else {
        if (old.start < start) next.push({ ...old, end: start });
        if (old.end > end) next.push({ ...old, start: end });
      }
    }
    next.push({ start, end, rec });
    segments = next;
  }
  return { ...takes[takes.length - 1], takes, segments: segments.sort((a, b) => a.start - b.start) };
}

function spVocalAt(ctl, line, beat) {
  if (!spIsLineSung(ctl, line)) return null;
  return ctl.vocalRecs[line].segments.find(s => s.start <= beat && beat < s.end)?.rec;
}

function spStoredTakes(group) {
  return { deletedTakes: group.deletedTakes || [], takes: group.takes.map(({ audioBuffer, ...stored }) => stored) };
}

const SP_VOCAL_WRITES = new Map();
function spSetTakes(ctl, line, takes, removed) {
  const key = spVocalKey(ctl, line);
  const group = spTakeGroup(takes, ctl.sc);
  const deleted = new Set(SP_VOCAL_MEM.get(key)?.deletedTakes);
  if (removed != null) deleted.add(removed);
  group.deletedTakes = [...deleted];
  if (group.takes.length) {
    ctl.vocalRecs[line] = group;
  } else {
    delete ctl.vocalRecs[line];
    if (ctl.st?.parts?.[line]) ctl.st.parts[line].source = 'midi';
  }
  SP_VOCAL_MEM.set(key, group);
  group.saving = true;
  ctl.drawSections?.();
  const write = spVocalIdbDo('readwrite', store => {
    const request = store.get(key);
    request.onsuccess = () => {
      const saved = request.result;
      const existing = saved?.takes || (saved ? [saved] : []);
      for (const id of saved?.deletedTakes || []) deleted.add(id);
      group.deletedTakes = [...deleted];
      // A second window may have saved another take while this one was recording.
      const known = new Set(takes.map(t => t.createdAt));
      const missing = existing.filter(t => !known.has(t.createdAt) && !deleted.has(t.createdAt));
      if (missing.length || takes.some(t => deleted.has(t.createdAt))) {
        for (const rec of missing) {
          const { samples, sampleRate } = spDecodeWavToFloat32(rec.wavBuf);
          rec.audioBuffer = spToAudioBuffer(ac(), samples, sampleRate);
        }
        Object.assign(group, spTakeGroup([...missing, ...takes.filter(t => !deleted.has(t.createdAt))], ctl.sc));
        if (group.takes.length) ctl.vocalRecs[line] = group;
        else {
          delete ctl.vocalRecs[line];
          if (ctl.st?.parts?.[line]) ctl.st.parts[line].source = 'midi';
        }
      }
      store.put(spStoredTakes(group), key);
    };
  });
  SP_VOCAL_WRITES.set(key, write);
  write.catch(() => {
    group.unsaved = true;
    toast('Could not save vocals on this device. Save a project copy before closing.', 8000);
  }).finally(() => {
    group.saving = false;
    if (SP_VOCAL_WRITES.get(key) === write) SP_VOCAL_WRITES.delete(key);
    ctl.drawSections?.();
  });
}

async function spDeleteVocalRec(ctl, lineIdx) {
  const { st } = ctl, key = spVocalKey(ctl, lineIdx), group = ctl.vocalRecs[lineIdx];
  if (ctl.playing) spStop();
  try { await spVocalIdbDo('readwrite', s => s.delete(key)); }
  catch { toast('Could not delete the recording.'); return; }
  if (SP_VOCAL_MEM.get(key) === group) SP_VOCAL_MEM.delete(key);
  if (ctl.vocalRecs[lineIdx] !== group) return;
  delete ctl.vocalRecs[lineIdx];
  if (st.parts[lineIdx]) st.parts[lineIdx].source = 'midi';
  ctl.onChange?.();
  ctl.refreshVoicesUI?.();
  ctl.drawSections?.();
}

async function spLoadVocalRecs(ctl) {
  const { sc, st } = ctl;
  if (!sc || !st?.fileId) return;
  const recs = ctl.vocalRecs ||= {};
  ctl.loadingVocals = true;
  ctl.vocalLoadError = false;
  try {
    for (let i = 0; i < sc.lines.length; i++) {
      const key = spVocalKey(ctl, i);
      let group = SP_VOCAL_MEM.get(key);
      if (!group) {
        const stored = await spVocalIdbDo('readonly', s => s.get(key));
        if (recs !== ctl.vocalRecs) return;
        if (!stored) continue;
        const takes = stored.takes || [stored];
        for (const rec of takes) {
          const { samples, sampleRate } = spDecodeWavToFloat32(rec.wavBuf);
          rec.audioBuffer = spToAudioBuffer(ac(), samples, sampleRate);
          rec.durationSec = samples.length / sampleRate;
        }
        group = spTakeGroup(takes, sc);
        group.deletedTakes = stored.deletedTakes || [];
        SP_VOCAL_MEM.set(key, group);
      }
      if (!group.takes.length) continue;
      recs[i] = group;
      (st.parts[i] ||= {}).source ??= 'sung';
    }
  } catch {
    if (recs === ctl.vocalRecs) {
      ctl.vocalLoadError = true;
      toast('Saved vocals could not be loaded. Reopen this score to try again.');
    }
  } finally {
    if (recs === ctl.vocalRecs) {
      ctl.loadingVocals = false;
      ctl.drawSections?.();
    }
  }
}

function spScheduleSegment(ctl, li, segment, c, passStartBeat, passEndBeat, passStartTime, curFac) {
  const { sc } = ctl, { rec } = segment;
  const segStartBeat = Math.max(passStartBeat, segment.start);
  const segEndBeat = Math.min(passEndBeat, segment.end);
  if (segEndBeat <= segStartBeat + 1e-6) return;
  const recStartBeat = rec.startBeat ?? 0;
  const recBpm = rec.recordedBpm || 100;
  const recFac = Number(rec.recordedTempoPct) / 100 || recBpm / spBpmAt(sc, recStartBeat);
  const playbackRate = Math.max(0.25, Math.min(4, curFac / recFac));
  const delaySec = spTimeBetweenQ(sc, passStartBeat, segStartBeat, curFac);
  let whenSec = passStartTime + delaySec;
  let offsetSec = spTimeBetweenQ(sc, recStartBeat, segStartBeat, recFac);
  let durBufSec = spTimeBetweenQ(sc, segStartBeat, segEndBeat, recFac);
  if (whenSec < c.currentTime) {
    const lateWall = c.currentTime - whenSec;
    offsetSec += lateWall * playbackRate;
    durBufSec -= lateWall * playbackRate;
    whenSec = c.currentTime;
  }
  if (offsetSec < 0) {
    const earlyWall = -offsetSec / playbackRate;
    whenSec += earlyWall;
    durBufSec += offsetSec;
    offsetSec = 0;
  }
  if (durBufSec <= 0.01 || offsetSec >= rec.audioBuffer.duration - 0.01) return;
  durBufSec = Math.min(durBufSec, rec.audioBuffer.duration - offsetSec);
  const wallDur = durBufSec / playbackRate;
  const src = c.createBufferSource(), vg = c.createGain();
  src.buffer = rec.audioBuffer;
  src.playbackRate.setValueAtTime(playbackRate, whenSec);
  vg.gain.setValueAtTime(0.0001, whenSec);
  vg.gain.linearRampToValueAtTime(1, whenSec + Math.min(0.008, wallDur * 0.25));
  if (wallDur > 0.03) {
    vg.gain.setValueAtTime(1, whenSec + wallDur - 0.012);
    vg.gain.linearRampToValueAtTime(0.0001, whenSec + wallDur);
  }
  // Route directly through this voice part's existing GainNode (controlled by volume slider, mute, solo/focus)
  src.connect(vg).connect(ctl.gains[li]);
  src.start(whenSec, offsetSec, durBufSec);
  const node = { src, vg, li };
  ctl.vocalNodes.push(node);
  src.onended = () => {
    const index = ctl.vocalNodes.indexOf(node);
    if (index >= 0) ctl.vocalNodes.splice(index, 1);
    vg.disconnect();
  };
}
function spIsLineSung(ctl, lineIdx) {
  const rec = ctl?.vocalRecs?.[lineIdx];
  if (!rec || !rec.audioBuffer) return false;
  return (ctl.st?.parts?.[lineIdx]?.source ?? 'sung') === 'sung';
}
function spStopVocalNodes(ctl) {
  if (!ctl?.vocalNodes?.length) return;
  for (const n of ctl.vocalNodes) {
    try { n.src.stop(); } catch { }
    try { n.src.disconnect(); n.vg.disconnect(); } catch { }
  }
  ctl.vocalNodes = [];
}

// ---------- Active Vocal Recording State
const SP_VREC = { on: false, starting: false, ctl: null, lineIdx: -1, c: null, src: null, sp: null, mute: null, fallbackStream: null, chunks: [], marks: [], n: 0, T0: 0, endT: 0, R: null, recordedBpm: 100, hadMetro: false };

function spArmMicIdle(mic) {
  if (mic && typeof GR !== 'undefined' && GR.mic === mic && typeof grMicClose === 'function') {
    clearTimeout(mic.idle);
    mic.idle = setTimeout(grMicClose, typeof GR_MIC_IDLE !== 'undefined' ? GR_MIC_IDLE : 120000);
  }
}

async function spResumeAudio(c, host, ms = 1500) {
  if (!c) return false;
  if (c.state === 'running') return true;
  await Promise.race([c.resume?.(host).catch(() => {}), new Promise(r => setTimeout(r, ms))]);
  return c.state === 'running';
}

function spStopVocalRec(saveTake = true) {
  if (!SP_VREC.on) return;
  const { ctl, lineIdx, c, chunks, marks, n, T0, endT, R, recordedBpm, hadMetro, fallbackStream } = SP_VREC;
  SP_VREC.on = false;
  if (SP_VREC.sp) SP_VREC.sp.onaudioprocess = null;
  try { SP_VREC.sp?.disconnect(); SP_VREC.src?.disconnect(); SP_VREC.mute?.disconnect(); } catch { }
  SP_VREC.sp = null; SP_VREC.src = null; SP_VREC.mute = null; SP_VREC.fallbackStream = null;
  if (fallbackStream) try { fallbackStream.getTracks().forEach(t => t.stop()); } catch { }
  if (typeof GR !== 'undefined' && GR.mic) spArmMicIdle(GR.mic);
  if (SP_PLAY.ctl === ctl && ctl?.playing) {
    clearInterval(SP_PLAY.timer); SP_PLAY.timer = null; cancelAnimationFrame(SP_PLAY.raf);
    outKill(SP_PLAY.master);
    spStopVocalNodes(ctl);
    SP_PLAY.master = null; SP_PLAY.ctl = null;
    ctl.playing = false; ctl.hidePlayhead();
  }
  ctl?.hideCountOverlay?.();
  if (saveTake && ctl && c && n > 0 && R && T0 > 0 && c.currentTime > T0) {
    const sr = c.sampleRate;
    const raw = spCapturedSamples(chunks, n);
    const actualEndT = Math.min(c.currentTime, endT || c.currentTime);
    const trimmed = spAlignVocal(raw, marks, sr, T0, actualEndT, SP_VREC.offset);
    if (trimmed.length >= Math.round(sr * 0.15)) {
      let peak = 0;
      for (let i = 0; i < trimmed.length; i++) { const v = Math.abs(trimmed[i]); if (v > peak) peak = v; }
      const normGain = (peak > 0.003 && peak < 0.3) ? Math.min(4.5, 0.42 / peak) : 1;
      const fadeIn = Math.min(Math.round(sr * 0.006), trimmed.length >> 2);
      const fadeOut = Math.min(Math.round(sr * 0.012), trimmed.length >> 2);
      for (let i = 0; i < trimmed.length; i++) {
        let g = normGain;
        if (i < fadeIn) g *= i / (fadeIn || 1);
        else if (i >= trimmed.length - fadeOut) g *= (trimmed.length - 1 - i) / (fadeOut || 1);
        trimmed[i] = Math.max(-1, Math.min(1, trimmed[i] * g));
      }
      const wavBuf = spEncodeWav(trimmed, sr);
      const audioBuffer = spToAudioBuffer(c, trimmed, sr);
      const st = ctl.st;
      const recObj = {
        fileId: st.fileId,
        lineIdx,
        recordedBpm,
        recordedTempoPct: Number(st.tempo) || 100,
        startBeat: R.a,
        endBeat: R.b,
        startMeasure: R.firstMeasure,
        endMeasure: R.lastMeasure,
        loopWasOn: !!st.loop.on,
        hadMetro: !!hadMetro,
        sampleRate: sr,
        durationSec: trimmed.length / sr,
        wavBuf,
        audioBuffer,
        createdAt: Date.now(),
      };
      const previous = SP_VOCAL_MEM.get(spVocalKey(ctl, lineIdx))?.takes || [];
      spSetTakes(ctl, lineIdx, [...previous, recObj]);
      (st.parts[lineIdx] ||= {}).source = 'sung';

      ctl.onChange?.();
      const pName = ctl.sc?.lines[lineIdx]?.name || `Part ${lineIdx + 1}`;
      toast(`Recorded ${pName}. Open Recordings to choose a take.`);
    } else {
      toast('Recording was too short — sing after the count-in.');
    }
  }
  SP_VREC.chunks = []; SP_VREC.marks = []; SP_VREC.n = 0; SP_VREC.ctl = null;
  ctl?.drawSel?.();
  ctl?.updateBar?.();
  ctl?.refreshVoicesUI?.();
}

async function spStartVocalRec(ctl, lineIdx) {
  if (SP_VREC.on && SP_VREC.ctl === ctl && SP_VREC.lineIdx === lineIdx) { spStopVocalRec(true); return; }
  if (SP_VREC.starting || SP_SYNC_BUSY) return;
  if (SP_VREC.on) spStopVocalRec(true);
  if (typeof GR !== 'undefined' && GR.on && typeof grStop === 'function') grStop(false);
  if (typeof grStopListen === 'function') grStopListen();
  if (SP_PLAY.ctl) spStop();
  const { sc, st } = ctl;
  if (!sc || !sc.lines[lineIdx]) return;
  if (ctl.vocalLoadError || ctl.loadingVocals) return toast('Reopen the score to load saved recordings before recording.');
  if (spRecordingOffset() == null) {
    ctl.openRecordingSync?.();
    return toast('Sync audio first so your recording lines up with the score.');
  }
  const key = spVocalKey(ctl, lineIdx);
  SP_VREC.starting = true;
  ctl.drawSections?.();
  let stream = null, mic = null, usedGrMic = false, needsFreshCtx = typeof AC_NEEDS_RESET !== 'undefined' && AC_NEEDS_RESET;
  const bail = () => {
    SP_VREC.starting = false;
    if (usedGrMic) spArmMicIdle(mic);
    else if (stream) try { stream.getTracks().forEach(t => t.stop()); } catch { }
    ctl.drawSections?.();
  };
  try {
    let c = ac();
    await spResumeAudio(c, ctl.root, 1500);
    await spPianoReady(sc.events.map(e => e.midi), ctl.root);
    if (typeof grMic === 'function') {
      usedGrMic = true;
      mic = await grMic();
      stream = mic.stream;
      const wasReady = !!mic.ready;
      if (typeof grMicReady === 'function') {
        const ok = await grMicReady(mic, null);
        if (!ok) { bail(); return; }
      }
      if (!wasReady) needsFreshCtx = true;
    } else {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    }
    if (needsFreshCtx && typeof resetAudioEngine === 'function') {
      c = resetAudioEngine(ctl.root);
      await spResumeAudio(c, ctl.root, 1500);
    }
  } catch (e) {
    bail();
    if (typeof grShowMicError === 'function') grShowMicError(ctl.host, e);
    else toast('Microphone not available: ' + (e.message || e));
    return;
  }
  if (ctl.sc !== sc || !ctl.root.isConnected || spVocalKey(ctl, lineIdx) !== key) { bail(); return; }
  SP_VREC.starting = false;
  const c = ac();
  if (typeof srKeepAwake === 'function') srKeepAwake(c);
  const capture = spVocalCapture(c, stream, (d, time) => {
    if (!SP_VREC.on || SP_VREC.sp !== capture.sp) return;
    SP_VREC.chunks.push(new Float32Array(d));
    SP_VREC.n += d.length;
    SP_VREC.marks.push([SP_VREC.n, time]);
  });
  const R = spGradeRange(ctl);
  R.section = st.loop.on || st.loop.a !== st.loop.b;
  R.firstMeasure = R.section ? Math.min(st.loop.a, st.loop.b) : (ctl.startAt || 0);
  R.lastMeasure = R.section ? Math.max(st.loop.a, st.loop.b) : sc.measures.length - 1;
  const recordedBpm = spBpmAt(sc, R.a) * ((Number(st.tempo) || 100) / 100);
  Object.assign(SP_VREC, capture, {
    on: true, ctl, lineIdx, c, fallbackStream: usedGrMic ? null : stream,
    offset: spRecordingOffset() ?? spEstimatedRecordingOffset(c, stream),
    chunks: [], marks: [], n: 0, T0: 0, endT: 0, R, recordedBpm, hadMetro: !!(st.recHeadphones && st.recMetro),
  });
  ctl.refreshVoicesUI?.();
  ctl.drawSections?.();
  ctl.drawSel?.();
  spPlay(ctl, {
    range: R, recordingLine: lineIdx,
    forceCountIn: Math.max(1, Number(st.countIn) || 1),
    noLoop: true,
  });
}

const SP_OFFSET_KEY = 'rehearsal-score-recording-offset-ms';
let SP_SYNC_BUSY = false;
let SP_SYNC_ABORT = null;
function spAbortRecordingSync() { try { SP_SYNC_ABORT?.(); } catch { } }

function spRecordingOffset() {
  try {
    const raw = localStorage.getItem(SP_OFFSET_KEY);
    if (raw == null || raw.trim() === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n / 1000 : null;
  } catch { return null; }
}

function spSetRecordingOffset(ms) {
  try {
    const raw = String(ms ?? '').trim();
    if (raw === '') localStorage.removeItem(SP_OFFSET_KEY);
    else if (Number.isFinite(Number(raw))) localStorage.setItem(SP_OFFSET_KEY, String(Math.round(Math.max(-120, Math.min(650, Number(raw))))));
  } catch { }
}

function spEstimatedRecordingOffset(c, stream) {
  const input = stream?.getAudioTracks?.()?.[0]?.getSettings?.().latency || 0;
  const output = (c.outputLatency || 0) + (c.baseLatency || 0);
  return Math.min(.65, Math.max(0, input + output + 1024 / c.sampleRate));
}

function spVocalCapture(c, stream, onSamples) {
  const src = c.createMediaStreamSource(stream);
  const sp = c.createScriptProcessor(1024, 1, 1), mute = c.createGain();
  mute.gain.value = 0;
  sp.onaudioprocess = e => onSamples(e.inputBuffer.getChannelData(0), c.currentTime);
  src.connect(sp).connect(mute).connect(c.destination);
  return { src, sp, mute };
}

function spCapturedSamples(chunks, size) {
  const raw = new Float32Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    raw.set(chunk, offset);
    offset += chunk.length;
  }
  return raw;
}

// Anchor sample indices against audio callback times using the median offset of
// clean contiguous callbacks so mid-recording dropouts cannot shift start alignment.
function spCaptureClock(marks, rate) {
  if (!marks || !marks.length) return time => time * rate;
  const blockSamples = marks.length > 1 ? Math.max(256, marks[1][0] - marks[0][0]) : 1024;
  const blockDur = blockSamples / rate;
  const runs = [[marks[0]]];
  for (let i = 1; i < marks.length; i++) {
    const prev = marks[i - 1], cur = marks[i];
    const dt = cur[1] - prev[1], ds = cur[0] - prev[0];
    if (dt > blockDur * 1.65 || dt < 0 || ds > blockSamples * 1.5) runs.push([cur]);
    else runs[runs.length - 1].push(cur);
  }
  const medianOffset = run => {
    const vals = run.map(([s, t]) => s - rate * t).sort((a, b) => a - b);
    return vals[vals.length >> 1];
  };
  const anchors = runs.map(run => ({
    start: run[0][1],
    end: run[run.length - 1][1],
    base: medianOffset(run),
  }));
  return t => {
    let best = anchors[0], bestDist = Infinity;
    for (const a of anchors) {
      const d = t < a.start ? a.start - t : t > a.end ? t - a.end : 0;
      if (d < bestDist) { bestDist = d; best = a; if (d === 0) break; }
    }
    return best.base + rate * t;
  };
}

function spAlignVocal(raw, marks, rate, start, end, offset) {
  const sampleAt = spCaptureClock(marks, rate);
  const first = Math.round(sampleAt(start + offset));
  const usable = Math.min(Math.round((end - start) * rate), raw.length - first);
  if (usable <= 0 || first >= raw.length) return new Float32Array(0);
  const aligned = new Float32Array(usable);
  const copyEnd = first + usable;
  if (copyEnd > 0) aligned.set(raw.subarray(Math.max(0, first), copyEnd), Math.max(0, -first));
  return aligned;
}

const SP_SYNC_PITCH = 2400;
function spSyncClick(c, dest, at) {
  const tone = c.createOscillator(), gain = c.createGain();
  tone.frequency.value = SP_SYNC_PITCH;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(.22, at + .002);
  gain.gain.exponentialRampToValueAtTime(.001, at + .022);
  tone.connect(gain).connect(dest);
  tone.start(at);
  tone.stop(at + .025);
  return { tone, gain };
}

// Find each click's onset independently above its local noise floor, then require
// agreement across all three clicks so speech, room noise, or steady hum are rejected.
function spMeasureRecordingOffset(samples, marks, rate, clicks) {
  const sampleAt = spCaptureClock(marks, rate);
  const window = Math.round(rate * .005), step = Math.round(rate * .002);
  const sine = Float32Array.from({ length: window }, (_, i) => Math.sin(2 * Math.PI * SP_SYNC_PITCH * i / rate));
  const cosine = Float32Array.from({ length: window }, (_, i) => Math.cos(2 * Math.PI * SP_SYNC_PITCH * i / rate));
  const onsets = [];
  for (const click of clicks) {
    const trace = [], center = Math.round(sampleAt(click));
    for (let j = -Math.floor(.12 * rate / step); j <= Math.floor(.65 * rate / step); j++) {
      const start = center + j * step;
      let re = 0, im = 0, energy = 0;
      for (let k = 0; k < window; k++) {
        const value = samples[start + k] || 0;
        re += value * cosine[k];
        im += value * sine[k];
        energy += value * value;
      }
      const power = 2 * (re * re + im * im) / (window * window);
      trace.push({ offset: (j * step + window * .5) / rate, power: power > .2 * energy / window ? power : 0 });
    }
    const powers = trace.map(p => p.power).sort((a, b) => a - b);
    const peak = powers.at(-1), background = powers[Math.floor(powers.length / 2)];
    if (!(peak >= Math.max(1e-6, 8 * background))) return null;
    const thresh = peak * .32;
    if (trace[0].power >= thresh) return null;
    const hit = trace.find(p => p.power >= thresh);
    if (!hit) return null;
    onsets.push(hit.offset);
  }
  onsets.sort((a, b) => a - b);
  if (onsets.at(-1) - onsets[0] > .012) return null;
  return Math.round(1000 * onsets[onsets.length >> 1]) / 1000;
}

async function spCalibrateRecording(onPhase) {
  if (SP_SYNC_BUSY || SP_VREC.on || SP_VREC.starting || (typeof GR !== 'undefined' && (GR.on || GR.starting))) return { reason: 'busy' };
  SP_SYNC_BUSY = true;
  if (SP_PLAY.ctl) spStop();
  if (typeof spHoldStop === 'function') spHoldStop();
  if (typeof grStopListen === 'function') grStopListen();
  let capture, mic, fallbackStream, aborted = false, timer = 0;
  const clickNodes = [];
  let finishWait = null;
  const abort = () => {
    aborted = true;
    clearTimeout(timer);
    for (const n of clickNodes) {
      try { n.tone.stop(); } catch { }
      try { n.tone.disconnect(); n.gain.disconnect(); } catch { }
    }
    finishWait?.();
  };
  SP_SYNC_ABORT = abort;
  try {
    let needsFreshCtx = typeof AC_NEEDS_RESET !== 'undefined' && AC_NEEDS_RESET;
    let c = ac();
    if (!await spResumeAudio(c, null, 1500)) return { reason: 'audio' };
    if (aborted) return { aborted: true };
    onPhase?.('mic');
    let stream;
    if (typeof grMic === 'function') {
      mic = await grMic();
      stream = mic.stream;
      const wasReady = !!mic.ready;
      if (typeof grMicReady === 'function') {
        if (!await grMicReady(mic, null)) return { reason: 'mic-timeout' };
      }
      if (!wasReady) needsFreshCtx = true;
    } else {
      stream = fallbackStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    }
    if (aborted) return { aborted: true };
    if (needsFreshCtx && typeof resetAudioEngine === 'function') {
      c = resetAudioEngine();
      if (!await spResumeAudio(c, null, 1500)) return { reason: 'audio' };
    }
    if (aborted) return { aborted: true };
    onPhase?.('clicks');
    const chunks = [], marks = [];
    let size = 0;
    capture = spVocalCapture(c, stream, (data, time) => {
      chunks.push(new Float32Array(data));
      size += data.length;
      marks.push([size, time]);
    });
    const t0 = c.currentTime + .45, clicks = [t0, t0 + .83, t0 + 1.71];
    for (const at of clicks) clickNodes.push(spSyncClick(c, musicOut(c), at));
    await new Promise(resolve => {
      finishWait = resolve;
      timer = setTimeout(resolve, 3000);
    });
    if (aborted) return { aborted: true };
    const rate = c.sampleRate, samples = spCapturedSamples(chunks, size);
    const offset = spMeasureRecordingOffset(samples, marks, rate, clicks);
    const autoOffset = spEstimatedRecordingOffset(c, stream);
    return { samples, marks, rate, clicks, offset, autoOffset, reason: offset == null ? 'no-clicks' : null };
  } finally {
    clearTimeout(timer);
    if (SP_SYNC_ABORT === abort) SP_SYNC_ABORT = null;
    if (capture?.sp) capture.sp.onaudioprocess = null;
    try { capture?.src?.disconnect(); } catch { }
    try { capture?.sp?.disconnect(); } catch { }
    try { capture?.mute?.disconnect(); } catch { }
    if (fallbackStream) try { fallbackStream.getTracks().forEach(t => t.stop()); } catch { }
    spArmMicIdle(mic);
    SP_SYNC_BUSY = false;
  }
}

async function spPreviewRecordingSync(probe) {
  if (SP_SYNC_BUSY || SP_VREC.on || SP_VREC.starting) return;
  SP_SYNC_BUSY = true;
  if (typeof spHoldStop === 'function') spHoldStop();
  if (typeof grStopListen === 'function') grStopListen();
  let source = null, timer = 0, finishWait = null;
  const clickNodes = [];
  const abort = () => {
    clearTimeout(timer);
    try { source?.stop(); } catch { }
    try { source?.disconnect(); } catch { }
    for (const n of clickNodes) {
      try { n.tone.stop(); } catch { }
      try { n.tone.disconnect(); n.gain.disconnect(); } catch { }
    }
    finishWait?.();
  };
  SP_SYNC_ABORT = abort;
  try {
    const c = (typeof AC_NEEDS_RESET !== 'undefined' && AC_NEEDS_RESET && typeof resetAudioEngine === 'function') ? resetAudioEngine() : ac();
    if (!await spResumeAudio(c, null, 1500)) throw new Error('Audio did not start');
    const on = c.currentTime + .2, reference = probe.clicks[0] - .12;
    const activeOffset = spRecordingOffset() ?? probe.autoOffset ?? probe.offset;
    const samples = spAlignVocal(probe.samples, probe.marks, probe.rate, reference,
      probe.clicks.at(-1) + .12, activeOffset);
    if (!samples.length) return;
    source = c.createBufferSource();
    source.buffer = spToAudioBuffer(c, samples, probe.rate);
    source.connect(musicOut(c));
    const ended = new Promise(resolve => {
      finishWait = resolve;
      source.onended = resolve;
      // A suspended audio context may delay ended until playback resumes.
      timer = setTimeout(resolve, 3000);
    });
    source.start(on);
    for (const click of probe.clicks) clickNodes.push(spSyncClick(c, musicOut(c), on + click - reference));
    await ended;
  } finally {
    clearTimeout(timer);
    if (SP_SYNC_ABORT === abort) SP_SYNC_ABORT = null;
    try { source?.disconnect(); } catch { }
    SP_SYNC_BUSY = false;
  }
}
