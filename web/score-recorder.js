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
  ctl.vocalRecs[line] = group;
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
const SP_VREC = { on: false, starting: false, ctl: null, lineIdx: -1, c: null, src: null, sp: null, mute: null, chunks: [], marks: [], n: 0, T0: 0, endT: 0, R: null, recordedBpm: 100, hadMetro: false };

function spStopVocalRec(saveTake = true) {
  if (!SP_VREC.on) return;
  const { ctl, lineIdx, c, chunks, marks, n, T0, endT, R, recordedBpm, hadMetro } = SP_VREC;
  SP_VREC.on = false;
  try { SP_VREC.sp?.disconnect(); SP_VREC.src?.disconnect(); SP_VREC.mute?.disconnect(); } catch { }
  SP_VREC.sp = null; SP_VREC.src = null; SP_VREC.mute = null;
  if (typeof GR !== 'undefined' && GR.mic && typeof grMicClose === 'function') {
    clearTimeout(GR.mic.idle);
    GR.mic.idle = setTimeout(grMicClose, typeof GR_MIC_IDLE !== 'undefined' ? GR_MIC_IDLE : 120000);
  }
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
    const raw = new Float32Array(n);
    let o = 0;
    for (const a of chunks) { raw.set(a, o); o += a.length; }
    // Map audio-clock time -> sample index using linear regression on (contextTime, sampleEnd)
    let sampleAt = t => (t - (marks[0]?.[1] || T0)) * sr;
    if (marks.length >= 2) {
      let sx = 0, sy = 0, sxx = 0, sxy = 0; const k = marks.length;
      for (const [sm, t] of marks) { sx += t; sy += sm; sxx += t * t; sxy += t * sm; }
      const denom = k * sxx - sx * sx;
      const slope = Math.abs(denom) > 1e-9 ? (k * sxy - sx * sy) / denom : sr;
      const icpt = (sy - slope * sx) / k;
      sampleAt = t => icpt + slope * t;
    }
    const latSec = Math.max(0, Math.min(0.35, spAvDelay()));
    const s0 = Math.max(0, Math.min(raw.length - 1, Math.round(sampleAt(T0 + latSec))));
    const actualEndT = Math.min(c.currentTime, endT || c.currentTime);
    // Playback already calculated the end using the score's tempo changes.
    const expectedSamples = Math.max(1, Math.round((endT - T0) * sr));
    const s1 = Math.max(s0 + 1, Math.min(raw.length, s0 + expectedSamples, Math.round(sampleAt(actualEndT + latSec)) + Math.round(sr * 0.08)));
    const trimmed = raw.slice(s0, s1);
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
  ctl?.updateBar?.();
  ctl?.refreshVoicesUI?.();
}

async function spStartVocalRec(ctl, lineIdx) {
  if (SP_VREC.on && SP_VREC.ctl === ctl && SP_VREC.lineIdx === lineIdx) { spStopVocalRec(true); return; }
  if (SP_VREC.starting) return;
  if (SP_VREC.on) spStopVocalRec(true);
  if (typeof GR !== 'undefined' && GR.on && typeof grStop === 'function') grStop(false);
  if (typeof grStopListen === 'function') grStopListen();
  if (SP_PLAY.ctl) spStop();
  const { sc, st } = ctl;
  if (!sc || !sc.lines[lineIdx]) return;
  if (ctl.vocalLoadError || ctl.loadingVocals) return toast('Reopen the score to load saved recordings before recording.');
  const key = spVocalKey(ctl, lineIdx);
  SP_VREC.starting = true;
  let stream = null;
  try {
    const c = ac();
    await Promise.race([c.resume().catch(() => {}), new Promise(r => setTimeout(r, 1500))]);
    await spPianoReady(sc.events.map(e => e.midi), ctl.root);
    if (typeof grMic === 'function') {
      const m = await grMic();
      stream = m.stream;
      if (typeof grMicReady === 'function') {
        const ok = await grMicReady(m, null);
        if (!ok) { SP_VREC.starting = false; return; }
      }
    } else {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    }
  } catch (e) {
    SP_VREC.starting = false;
    if (typeof grShowMicError === 'function') grShowMicError(ctl.host, e);
    else toast('Microphone not available: ' + (e.message || e));
    return;
  }
  SP_VREC.starting = false;
  if (ctl.sc !== sc || !ctl.root.isConnected || spVocalKey(ctl, lineIdx) !== key) return;
  const c = ac();
  if (typeof srKeepAwake === 'function') srKeepAwake(c);
  const src = c.createMediaStreamSource(stream);
  const sp = c.createScriptProcessor(4096, 1, 1);
  const mute = c.createGain(); mute.gain.value = 0;
  src.connect(sp); sp.connect(mute).connect(c.destination);
  const R = spGradeRange(ctl);
  R.section = st.loop.on || st.loop.a !== st.loop.b;
  R.firstMeasure = R.section ? Math.min(st.loop.a, st.loop.b) : (ctl.startAt || 0);
  R.lastMeasure = R.section ? Math.max(st.loop.a, st.loop.b) : sc.measures.length - 1;
  const recordedBpm = spBpmAt(sc, R.a) * ((Number(st.tempo) || 100) / 100);
  Object.assign(SP_VREC, {
    on: true, ctl, lineIdx, c, src, sp, mute,
    chunks: [], marks: [], n: 0, T0: 0, endT: 0, R, recordedBpm, hadMetro: !!(st.recHeadphones && st.recMetro),
  });
  sp.onaudioprocess = e => {
    if (!SP_VREC.on || SP_VREC.sp !== sp) return;
    const d = e.inputBuffer.getChannelData(0);
    SP_VREC.marks.push([SP_VREC.n + d.length, c.currentTime]);
    SP_VREC.chunks.push(new Float32Array(d));
    SP_VREC.n += d.length;
  };
  ctl.refreshVoicesUI?.();
  ctl.showRecordingInput?.();
  spPlay(ctl, {
    range: R, recordingLine: lineIdx,
    forceCountIn: Math.max(1, Number(st.countIn) || 1),
    noLoop: true,
  });
}
