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
async function spSaveVocalRec(ctl, lineIdx, recObj) {
  const { fileId } = ctl.st;
  if (!fileId) return;
  const key = spVocalKey(ctl, lineIdx);
  const stored = {
    key,
    fileId,
    lineIdx,
    recordedBpm: recObj.recordedBpm,
    recordedTempoPct: recObj.recordedTempoPct,
    startBeat: recObj.startBeat,
    endBeat: recObj.endBeat,
    startMeasure: recObj.startMeasure,
    endMeasure: recObj.endMeasure,
    loopWasOn: !!recObj.loopWasOn,
    hadMetro: !!recObj.hadMetro,
    sampleRate: recObj.sampleRate,
    durationSec: recObj.durationSec,
    wavBuf: recObj.wavBuf,
    createdAt: recObj.createdAt || Date.now(),
  };
  SP_VOCAL_MEM.set(key, { ...stored, audioBuffer: recObj.audioBuffer });
  try { await spVocalIdbDo('readwrite', st => st.put(stored, key)); } catch { }
}
async function spDeleteVocalRec(ctl, lineIdx) {
  const { st } = ctl, key = spVocalKey(ctl, lineIdx);
  if (ctl.vocalRecs) delete ctl.vocalRecs[lineIdx];
  SP_VOCAL_MEM.delete(key);
  try { await spVocalIdbDo('readwrite', s => s.delete(key)); } catch { }
  if (st.parts[lineIdx]) st.parts[lineIdx].source = 'midi';
  ctl.onChange?.();
  ctl.refreshVoicesUI?.();
}
async function spLoadVocalRecs(ctl) {
  const { sc, st } = ctl;
  if (!sc || !st?.fileId) return;
  const recs = ctl.vocalRecs ||= {};   // choosing another verse starts a new set
  let anyLoaded = false;
  for (let i = 0; i < sc.lines.length && recs === ctl.vocalRecs; i++) {
    const key = spVocalKey(ctl, i);
    let rec = SP_VOCAL_MEM.get(key);
    if (!rec) {
      try { rec = await spVocalIdbDo('readonly', s => s.get(key)); } catch { rec = null; }
    }
    if (rec && rec.wavBuf) {
      if (!rec.audioBuffer) {
        try {
          const { samples, sampleRate } = spDecodeWavToFloat32(rec.wavBuf);
          rec.audioBuffer = spToAudioBuffer(ac(), samples, sampleRate);
        } catch { }
      }
      if (rec.audioBuffer) {
        recs[i] = rec;
        SP_VOCAL_MEM.set(key, rec);
        (st.parts[i] ||= {}).source ??= 'sung';
        anyLoaded = true;
      }
    }
  }
  if (anyLoaded) ctl.refreshVoicesUI?.();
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
        startMeasure: st.loop.on ? Math.min(st.loop.a, st.loop.b) : (ctl.startAt || 0),
        endMeasure: st.loop.on ? Math.max(st.loop.a, st.loop.b) : Math.max(0, (ctl.sc?.measures?.length || 1) - 1),
        loopWasOn: !!st.loop.on,
        hadMetro: !!hadMetro,
        sampleRate: sr,
        durationSec: trimmed.length / sr,
        wavBuf,
        audioBuffer,
        createdAt: Date.now(),
      };
      (ctl.vocalRecs ||= {})[lineIdx] = recObj;
      (st.parts[lineIdx] ||= {}).source = 'sung';
      spSaveVocalRec(ctl, lineIdx, recObj);
      ctl.onChange?.();
      const pName = ctl.sc?.lines[lineIdx]?.name || `Part ${lineIdx + 1}`;
      toast(`Recorded ${pName} — now playing your Sung voice instead of MIDI.`);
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
  if (SP_VREC.on) spStopVocalRec(false);
  if (typeof GR !== 'undefined' && GR.on && typeof grStop === 'function') grStop(false);
  if (typeof grStopListen === 'function') grStopListen();
  if (SP_PLAY.ctl) spStop();
  const { sc, st } = ctl;
  if (!sc || !sc.lines[lineIdx]) return;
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
  const c = ac();
  if (typeof srKeepAwake === 'function') srKeepAwake(c);
  const src = c.createMediaStreamSource(stream);
  const sp = c.createScriptProcessor(4096, 1, 1);
  const mute = c.createGain(); mute.gain.value = 0;
  src.connect(sp); sp.connect(mute).connect(c.destination);
  const R = spRange(ctl);
  const recordedBpm = spBpmAt(sc, R.a) * ((Number(st.tempo) || 100) / 100);
  Object.assign(SP_VREC, {
    on: true, ctl, lineIdx, c, src, sp, mute,
    chunks: [], marks: [], n: 0, T0: 0, endT: 0, R, recordedBpm, hadMetro: !!(st.recHeadphones && st.recMetro),
  });
  sp.onaudioprocess = e => {
    if (!SP_VREC.on) return;
    const d = e.inputBuffer.getChannelData(0);
    SP_VREC.marks.push([SP_VREC.n + d.length, c.currentTime]);
    SP_VREC.chunks.push(new Float32Array(d));
    SP_VREC.n += d.length;
  };
  ctl.refreshVoicesUI?.();
  spPlay(ctl, {
    recordingLine: lineIdx,
    forceCountIn: Math.max(1, Number(st.countIn) || 1),
    noLoop: true,
  });
}
