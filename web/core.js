'use strict';
/* Rehearsal Core — shared DOM, string, toast, and Web Audio engine primitives.
   Loaded first on every Rehearsal page (classroom, homework, embeds, worksheets, games)
   so all tools share one source of truth without duplicating helpers or audio recovery. */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
function uid() { return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6); }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function pad(n) { return String(n).padStart(2, '0'); }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

const QS = typeof URLSearchParams !== 'undefined'
  ? new URLSearchParams(typeof location !== 'undefined' ? location.search : '')
  : { get: () => null, has: () => false };
const IS_IOS = typeof navigator !== 'undefined' && (
  /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1 && !(typeof window !== 'undefined' && window.webkit?.messageHandlers?.native))
);

function toast(msg, ms = 2600) {
  if (!msg || typeof document === 'undefined' || !document.body) return null;
  const t = document.createElement('div'); t.className = 'toast';
  const span = document.createElement('span'); span.textContent = msg; t.appendChild(span);
  const x = document.createElement('button'); x.type = 'button'; x.className = 'toast-x'; x.setAttribute('aria-label', 'Dismiss'); x.title = 'Dismiss'; x.textContent = '×';
  x.onclick = () => t.remove();
  t.appendChild(x);
  document.body.appendChild(t); setTimeout(() => t.remove(), ms);
  return t;
}

function undoToast(msg, onUndo, ms = 4500) {
  const el = toast(msg, ms);
  if (!el) return null;
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = 'Undo';
  b.style.cssText = 'margin-left:10px;border:1px solid rgba(255,255,255,.35);background:rgba(255,255,255,.15);color:#fff;border-radius:6px;padding:2px 8px;cursor:pointer;font-weight:700';
  b.onclick = () => { onUndo(); el.remove(); };
  el.insertBefore(b, el.querySelector('.toast-x'));
  return el;
}

// ============================================================ shared Web Audio engine
let AC = null, AC_NEEDS_RESET = false, AC_LIVE_MICS = 0, AC_HIDDEN_AT = 0;
const MUSIC_OUTS = new Set();

// iPad / iPhone: Safari plays web audio in a quiet "ambient" mode, and after the microphone has been used
// it stays in a record mode that makes everything quieter. Ask for normal playback, switch to record mode
// only while a microphone is actually on, and switch back when the last one stops.
function audioSession(type) {
  if (!IS_IOS) return;
  try { if (navigator.audioSession && navigator.audioSession.type !== type) navigator.audioSession.type = type; } catch { }
}

function ac() {
  if (AC && AC_NEEDS_RESET) {
    const busyRec = (typeof GR !== 'undefined' && GR.on)
      || (typeof SP_VREC !== 'undefined' && (SP_VREC.on || SP_VREC.starting))
      || (typeof SP_SYNC_BUSY !== 'undefined' && SP_SYNC_BUSY)
      || (typeof REC !== 'undefined' && (REC.state === 'rec' || REC.state === 'countin'))
      || (typeof MU_TUNER !== 'undefined' && !!MU_TUNER.stream);
    if (!busyRec) return resetAudioEngine();
  }
  if (!AC || AC.state === 'closed') {
    audioSession('playback');
    const audio = new (window.AudioContext || window.webkitAudioContext)();
    const c = typeof trackAudioStartup === 'function' ? trackAudioStartup(audio) : audio;
    c.onstatechange = () => {
      if (AC !== c) return;
      if (c.state === 'closed') AC = null;
      else if (c.state === 'interrupted') AC_NEEDS_RESET = true;
    };
    AC = c;
    AC_NEEDS_RESET = false;
  }
  return AC;
}

function resetAudioEngine(host) {
  try { if (typeof spHoldStop === 'function') spHoldStop(); } catch { }
  try { if (typeof muDroneStop === 'function') muDroneStop(0); } catch { }
  try { if (typeof GR !== 'undefined' && GR.mic && !GR.mic.own && typeof grMicClose === 'function') grMicClose(); } catch { }
  const old = AC;
  AC = null;
  AC_NEEDS_RESET = false;
  if (old) {
    if (old.__music) MUSIC_OUTS.delete(old.__music);
    if (old.__clicks) MUSIC_OUTS.delete(old.__clicks);
    try { if (old.state !== 'closed') old.close(); } catch { }
  }
  const fresh = ac();
  fresh.resume?.(host).catch(() => {});
  return fresh;
}

function acForPlayback(host) {
  const busyRec = (typeof GR !== 'undefined' && GR.on)
    || (typeof SP_VREC !== 'undefined' && (SP_VREC.on || SP_VREC.starting))
    || (typeof SP_SYNC_BUSY !== 'undefined' && SP_SYNC_BUSY)
    || (typeof REC !== 'undefined' && (REC.state === 'rec' || REC.state === 'countin'))
    || (typeof MU_TUNER !== 'undefined' && !!MU_TUNER.stream);
  const needsReset = AC_NEEDS_RESET && !busyRec;
  const c = needsReset ? resetAudioEngine(host) : ac();
  if (!AC_LIVE_MICS) audioSession('playback');
  if (!needsReset && c.state !== 'running') c.resume?.(host).catch(() => {});
  return c;
}

// Detect a frozen or time-dilated AudioContext (common after OS sleep, HDMI/Bluetooth switch, or mic use)
// and automatically recreate AC so playback recovers without restarting the program.
function watchPlaybackClock(c, isAlive, onBroken) {
  const t0 = c.currentTime, p0 = performance.now();
  setTimeout(() => {
    if (!isAlive() || AC !== c) return;
    const dtWall = (performance.now() - p0) / 1000;
    const dtAudio = c.currentTime - t0;
    if (c.state !== 'running' || dtAudio < 0.05 || (dtWall > 0.25 && dtAudio > dtWall * 1.75)) {
      console.warn(`[audio] unhealthy AudioContext (state=${c.state}, dtAudio=${dtAudio.toFixed(3)}s / ${dtWall.toFixed(3)}s) — resetting`);
      resetAudioEngine();
      try { onBroken && onBroken(); } catch { }
    }
  }, 550);
}

if (typeof window !== 'undefined') {
  window.resetAudioEngine = resetAudioEngine;
  window.acForPlayback = acForPlayback;
  window.watchPlaybackClock = watchPlaybackClock;
}

if (typeof navigator !== 'undefined' && navigator.mediaDevices) {
  (() => {
    const md = navigator.mediaDevices;
    try { md.addEventListener?.('devicechange', () => { AC_NEEDS_RESET = true; }); } catch { }
    if (!md.getUserMedia) return;
    const live = new Set(), gum = md.getUserMedia.bind(md);
    md.getUserMedia = async c => {
      const done = c?.audio && typeof beginAudioStatus === 'function' ? beginAudioStatus('Starting microphone…') : null;
      try {
        if (c?.audio) audioSession('play-and-record');
        let s;
        try { s = await gum(c); }
        catch (e) {
          // "AudioSession category is not compatible with audio capture": the audio mode is stuck on playback
          // (it is shared by the whole app, so it can outlast a page reload). Ask for record mode and try again.
          if (!c?.audio || !/AudioSession|category/i.test(e?.message || '')) throw e;
          try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch { }
          s = await gum(c);
        }
        s.getAudioTracks().forEach(t => live.add(t));
        AC_LIVE_MICS = live.size;
        if (AC && AC.state !== 'running' && AC.state !== 'closed') AC.resume().catch(() => { });
        return s;
      } finally { done?.(); }
    };
    const stop = MediaStreamTrack.prototype.stop;
    MediaStreamTrack.prototype.stop = function () {
      stop.call(this);
      if (live.delete(this)) {
        AC_LIVE_MICS = live.size;
        if (![...live].some(t => t.readyState === 'live')) {
          live.clear(); AC_LIVE_MICS = 0;
          AC_NEEDS_RESET = true;
          setTimeout(() => {
            if (live.size) return;
            if (IS_IOS) audioSession('playback');
            else try { if (navigator.audioSession && navigator.audioSession.type !== 'auto') navigator.audioSession.type = 'auto'; } catch { }
            if (AC && AC.state !== 'running' && AC.state !== 'closed') AC.resume().catch(() => { });
          }, 50);
        }
      }
    };
  })();
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { AC_HIDDEN_AT = Date.now(); return; }
    if (AC_HIDDEN_AT && Date.now() - AC_HIDDEN_AT > 15000) AC_NEEDS_RESET = true;
    if (!AC_LIVE_MICS) audioSession('playback');
    if (AC && AC.state !== 'running' && AC.state !== 'closed') AC.resume().catch(() => { });
  });
  document.addEventListener('pointerdown', () => audioSession(
    document.hidden ? 'auto' : (navigator.audioSession?.type === 'play-and-record' ? 'play-and-record' : 'playback')
  ), { once: true, capture: true });
  document.addEventListener('input', e => {
    if (e.target.matches?.('input[data-metvol]')) { e.stopPropagation(); setMetVol(e.target.value); }
  }, true);
}

// Sound / playhead sync: extra delay (ms) between the audio clock and what you hear. Kept per device.
const AV_KEY = 'rehearsal-avdelay';
function avDelayMs() {
  try { const v = localStorage.getItem(AV_KEY); if (v != null && v !== '' && isFinite(+v)) return +v; } catch { }
  if (typeof IS_NATIVE !== 'undefined' && IS_NATIVE) {
    const s = Number(typeof S !== 'undefined' ? S?.settings?.avDelay : NaN);
    return isFinite(s) && S?.settings?.avDelay != null ? s : 150;
  }
  return AC && AC.outputLatency > 0 ? 0 : 60;
}
function setAvDelay(ms) {
  ms = Math.round(Math.max(-200, Math.min(600, ms)) / 10) * 10;
  try { localStorage.setItem(AV_KEY, String(ms)); } catch { }
  if (typeof S !== 'undefined' && S?.settings) S.settings.avDelay = ms;
  if (typeof save === 'function') save();
  return ms;
}

// Music playback (sight reading, scores, grading) goes through one volume control with a limiter. Kept per device.
const VOL_KEY = 'rehearsal-volume';
function musicVol() {
  try { const v = +localStorage.getItem(VOL_KEY); if (v > 0) return v; } catch { }
  return (typeof IS_NATIVE !== 'undefined' && IS_NATIVE) ? 1 : 1.8;
}
function musicOut(c = ac()) {
  if (!c.__music) {
    const g = c.createGain(), lim = c.createDynamicsCompressor();
    lim.threshold.value = -6; lim.knee.value = 4; lim.ratio.value = 12; lim.attack.value = 0.002; lim.release.value = 0.12;
    g.gain.value = musicVol(); g.connect(lim).connect(c.destination); c.__music = g; MUSIC_OUTS.add(g);
  }
  return c.__music;
}
function setMusicVol(v) {
  try { localStorage.setItem(VOL_KEY, String(v)); } catch { }
  for (const g of MUSIC_OUTS) try { g.gain.setTargetAtTime(v, g.context.currentTime, 0.03); } catch { }
}

// Metronome / count-in clicks have their own volume (0–200%), separate from the music. Kept per device.
const MET_VOL_KEY = 'rehearsal-metvol';
function metVol() {
  try { const s = localStorage.getItem(MET_VOL_KEY); if (s != null && s !== '' && isFinite(+s)) return Math.max(0, +s); } catch { }
  return 1;
}
function setMetVol(v) {
  v = Math.max(0, Math.min(2, +v || 0));
  try { localStorage.setItem(MET_VOL_KEY, String(v)); } catch { }
  document.querySelectorAll('input[data-metvol]').forEach(i => {
    if (+i.value !== v) i.value = v;
    const b = i.parentElement?.querySelector('.mv-v');
    if (b) b.textContent = Math.round(v * 100) + '%';
  });
}
const metVolSlider = (label = 'Metronome volume') => `<label class="metvol" title="Volume of the metronome and count-in clicks only (the music keeps its own volume)">${label} <input type="range" min="0" max="2" step="0.05" value="${metVol()}" data-metvol><b class="mv-v">${Math.round(metVol() * 100)}%</b></label>`;

function tone(freq, start, dur, type = 'sine', gain = 0.2) {
  const c = ac(), t0 = c.currentTime + start;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(c.destination); o.start(t0); o.stop(t0 + dur + 0.05);
}
