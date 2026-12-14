/* Instrument-tailored Web Audio engine + offline soundfont support for Band Scales & Vocab Games.
   Exposes ONLY `window.BAND_AUDIO` via IIFE so there are zero top-level const/let collisions. */
(() => {
  'use strict';

  const GM_MAP = {
    flute: 'flute',
    oboe: 'oboe',
    clarinet: 'clarinet',
    bassclar: 'clarinet',
    bassoon: 'bassoon',
    altosax: 'alto_sax',
    tenorsax: 'tenor_sax',
    barisax: 'baritone_sax',
    trumpet: 'trumpet',
    horn: 'french_horn',
    trombone: 'trombone',
    euph: 'trombone',
    tuba: 'tuba',
    bells: 'glockenspiel',
    bassguitar: 'electric_bass_finger',
  };

  const NOTE_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const KEY_PC = {
    C: 0, 'B#': 0, Db: 1, 'C#': 1, D: 2, Eb: 3, 'D#': 3, E: 4, Fb: 4,
    F: 5, 'E#': 5, Gb: 6, 'F#': 6, G: 7, Ab: 8, 'G#': 8, A: 9, Bb: 10, 'A#': 10, B: 11, Cb: 11,
  };

  // Harmonic profiles: [partials (1-based real coefs), filterType, peakMult, settleMult, q, attackSec, releaseSec, vibratoRate, vibratoCents, breathGain]
  // Cutoffs scale proportionally with note frequency so every register keeps a consistent timbre.
  const SYNTH_PROFILES = {
    flute:     [[0, 1.0, 0.28, 0.06, 0.02],             'lowpass',  4.5, 3.2, 0.8, 0.055, 0.08, 5.2, 7, 0.025],
    oboe:      [[0, 0.42, 0.88, 1.0, 0.72, 0.45, 0.22], 'bandpass', 2.8, 2.5, 1.4, 0.025, 0.07, 5.0, 5, 0],
    clarinet:  [[0, 1.0, 0.08, 0.65, 0.05, 0.34, 0.03, 0.16], 'lowpass', 4.8, 3.4, 0.9, 0.03, 0.07, 0, 0, 0],
    bassclar:  [[0, 1.0, 0.1, 0.7, 0.06, 0.36, 0.04, 0.18],  'lowpass', 4.4, 3.1, 1.0, 0.038, 0.08, 0, 0, 0],
    bassoon:   [[0, 0.58, 0.92, 0.78, 0.54, 0.32, 0.18, 0.08], 'lowpass', 4.6, 3.2, 1.8, 0.035, 0.08, 4.5, 4, 0],
    altosax:   [[0, 0.84, 0.78, 0.62, 0.44, 0.28, 0.16, 0.08], 'lowpass', 5.0, 3.5, 1.2, 0.03, 0.07, 5.0, 6, 0],
    tenorsax:  [[0, 0.86, 0.8, 0.64, 0.44, 0.28, 0.16, 0.08],  'lowpass', 4.8, 3.3, 1.2, 0.032, 0.08, 4.8, 5, 0],
    barisax:   [[0, 0.9, 0.82, 0.64, 0.42, 0.26, 0.14, 0.06],  'lowpass', 4.5, 3.1, 1.2, 0.038, 0.09, 4.4, 4, 0],
    trumpet:   [[0, 0.75, 0.85, 0.76, 0.64, 0.48, 0.34, 0.22, 0.12], 'lowpass', 6.2, 4.0, 1.1, 0.022, 0.06, 0, 0, 0],
    horn:      [[0, 0.88, 0.78, 0.58, 0.38, 0.22, 0.11, 0.04], 'lowpass', 4.2, 2.8, 1.1, 0.045, 0.08, 0, 0, 0],
    trombone:  [[0, 0.82, 0.84, 0.7, 0.54, 0.38, 0.24, 0.13],  'lowpass', 5.2, 3.4, 1.1, 0.03, 0.07, 0, 0, 0],
    euph:      [[0, 0.92, 0.8, 0.58, 0.38, 0.22, 0.11, 0.04],  'lowpass', 4.2, 2.8, 1.1, 0.035, 0.08, 0, 0, 0],
    tuba:      [[0, 1.0, 0.82, 0.58, 0.36, 0.2, 0.09],         'lowpass', 3.8, 2.5, 1.0, 0.045, 0.09, 0, 0, 0],
    bassguitar:[[0, 1.0, 0.72, 0.42, 0.22, 0.11, 0.05, 0.02],  'lowpass', 5.2, 2.1, 0.9, 0.005, 0.12, 0, 0, 0],
    piano:     [[0, 1.0, 0.42, 0.2, 0.1, 0.04],                'lowpass', 5.5, 2.8, 0.7, 0.006, 0.14, 0, 0, 0],
  };

  let timbreMode = 'instrument';
  let localAC = null;
  let localOut = null;
  let playEpoch = 0;
  const scriptPromises = {};
  const soundBuffers = {}; // gmName -> { noteName -> AudioBuffer }
  const decodingNotes = {}; // gmName|noteName -> Promise
  const periodicWaves = new WeakMap(); // AudioContext -> Map<key, PeriodicWave>
  let noiseBuf = null;

  const activeStops = new Set();
  const activeTimers = new Set();
  const droneTimers = new Set(); // drone fade-out timers, which stopNotes must leave alone
  const droneState = { on: false, key: 'Bb', master: null, nodes: [] };

  function getAC() {
    if (typeof window.acForPlayback === 'function') {
      try {
        const shared = window.acForPlayback();
        if (shared) return shared;
      } catch { }
    }
    if (!localAC || localAC.state === 'closed') {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      localAC = new Ctx();
      localOut = null;
    }
    if (localAC.state === 'suspended') {
      localAC.resume().catch(() => { });
    }
    return localAC;
  }

  function getOut(c) {
    if (!c) return null;
    if (typeof window.musicOut === 'function') {
      try { return window.musicOut(c); } catch { }
    }
    if (!localOut || localOut.context !== c) {
      const g = c.createGain();
      const lim = c.createDynamicsCompressor();
      lim.threshold.value = -6;
      lim.knee.value = 4;
      lim.ratio.value = 12;
      lim.attack.value = 0.002;
      lim.release.value = 0.12;
      g.gain.value = 0.9;
      g.connect(lim).connect(c.destination);
      localOut = g;
    }
    return localOut;
  }

  function midiToHz(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function midiToFontNote(midi) {
    const m = Math.max(21, Math.min(108, Math.round(midi)));
    return NOTE_NAMES[m % 12] + (Math.floor(m / 12) - 1);
  }

  function resolveTime(c, when) {
    const w = Number(when) || 0;
    if (w <= 0) return c.currentTime + 0.008;
    // Allow either relative offset (s) or absolute AudioContext timestamp when clearly a live clock value.
    if (c.currentTime > 5 && w >= c.currentTime - 0.05 && w - c.currentTime < 60) {
      return Math.max(c.currentTime + 0.004, w);
    }
    return c.currentTime + Math.max(0.004, w);
  }

  function loadScriptOnce(src) {
    if (scriptPromises[src]) return scriptPromises[src];
    scriptPromises[src] = new Promise((res, rej) => {
      if (typeof document === 'undefined') { rej(new Error('no document')); return; }
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => res();
      s.onerror = () => { delete scriptPromises[src]; rej(new Error('load failed: ' + src)); };
      document.head.appendChild(s);
    });
    return scriptPromises[src];
  }

  async function ensureNoteBuffer(c, gmName, midi) {
    const font = window.MIDI && window.MIDI.Soundfont && window.MIDI.Soundfont[gmName];
    if (!font) return null;
    const name = midiToFontNote(midi);
    const pack = (soundBuffers[gmName] ||= {});
    if (pack[name]) return pack[name];
    const dataUri = font[name];
    if (!dataUri) return null;
    const key = gmName + '|' + name;
    if (decodingNotes[key]) return decodingNotes[key];
    decodingNotes[key] = (async () => {
      try {
        const res = await fetch(dataUri);
        const ab = await res.arrayBuffer();
        const buf = await new Promise((resolve, reject) => c.decodeAudioData(ab, resolve, reject));
        const d = buf.getChannelData(0);
        let i = 0, peak = 0;
        const limit = Math.min(d.length, Math.floor(buf.sampleRate * 0.3));
        for (let k = 0; k < limit; k++) peak = Math.max(peak, Math.abs(d[k]));
        while (i < d.length && Math.abs(d[i]) < peak * 0.05) i++;
        buf.lead = Math.max(0, i / buf.sampleRate - 0.003);
        pack[name] = buf;
        return buf;
      } catch {
        return null;
      } finally {
        delete decodingNotes[key];
      }
    })();
    return decodingNotes[key];
  }

  function playBufferNote(c, dest, buf, midi, dur, gain, t) {
    const src = c.createBufferSource();
    const g = c.createGain();
    src.buffer = buf;
    const clamped = Math.max(21, Math.min(108, Math.round(midi)));
    const shift = midi - clamped;
    if (shift) src.playbackRate.value = Math.pow(2, shift / 12);
    const playDur = Math.max(0.05, dur);
    g.gain.setValueAtTime(Math.max(0.001, gain), t);
    g.gain.setTargetAtTime(0, t + playDur, 0.065);
    src.connect(g).connect(dest);
    const stopAt = t + playDur + 0.55;
    src.start(t, buf.lead || 0);
    src.stop(stopAt);
    trackNode(src, g, stopAt, c);
  }

  function trackNode(node, gainNode, stopAt, c) {
    const stop = () => {
      // Quick fade so cutting a note short doesn't click.
      try {
        const now = c.currentTime;
        gainNode.gain.cancelScheduledValues(now);
        gainNode.gain.setValueAtTime(gainNode.gain.value, now);
        gainNode.gain.linearRampToValueAtTime(0, now + 0.012);
        node.stop(now + 0.02);
      } catch { try { node.stop(); } catch { } }
      setTimeout(() => { try { gainNode.disconnect(); } catch { } }, 60);
      activeStops.delete(stop);
    };
    activeStops.add(stop);
    const ms = Math.max(50, (stopAt - c.currentTime) * 1000 + 80);
    const tid = setTimeout(() => { activeTimers.delete(tid); activeStops.delete(stop); }, ms);
    activeTimers.add(tid);
  }

  function getWave(c, key, coefs) {
    let map = periodicWaves.get(c);
    if (!map) { map = new Map(); periodicWaves.set(c, map); }
    if (map.has(key)) return map.get(key);
    const real = new Float32Array(coefs.length);
    const imag = new Float32Array(coefs.length);
    for (let i = 0; i < coefs.length; i++) imag[i] = coefs[i];
    const wave = c.createPeriodicWave(real, imag, { disableNormalization: false });
    map.set(key, wave);
    return wave;
  }

  function getNoiseBuffer(c) {
    if (noiseBuf && noiseBuf.sampleRate === c.sampleRate) return noiseBuf;
    const len = Math.floor(c.sampleRate * 0.25);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    noiseBuf = buf;
    return buf;
  }

  function octaveGainScale(midi) {
    // Gentle register compensation so low tuba/bassoon aren't thin and high flute/clarinet aren't piercing.
    const octOffset = (midi - 60) / 12;
    return Math.max(0.76, Math.min(1.18, 1 - octOffset * 0.07));
  }

  function playBellsSynth(c, dest, midi, dur, gain, t) {
    const freq = midiToHz(midi);
    const ring = Math.max(0.55, dur + 0.45);
    const regGain = gain * octaveGainScale(midi);
    const master = c.createGain();
    master.gain.setValueAtTime(0.0001, t);
    master.gain.linearRampToValueAtTime(Math.max(0.001, regGain * 0.42), t + 0.004);
    master.gain.exponentialRampToValueAtTime(0.0008, t + ring);
    master.connect(dest);

    const partials = [[1, 1.0, 1.0], [2, 0.35, 0.72], [3, 0.16, 0.45], [5.4, 0.08, 0.2]];
    for (const [ratio, amp, decayScale] of partials) {
      const f = freq * ratio;
      if (f > c.sampleRate * 0.45) continue;
      const osc = c.createOscillator();
      const pg = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      pg.gain.setValueAtTime(amp, t);
      pg.gain.exponentialRampToValueAtTime(0.001, t + ring * decayScale);
      osc.connect(pg).connect(master);
      osc.start(t);
      osc.stop(t + ring + 0.05);
      trackNode(osc, pg, t + ring + 0.05, c);
    }
  }

  function playSynthNote(c, dest, midi, dur, inst, gain, t) {
    if (inst === 'bells') {
      playBellsSynth(c, dest, midi, dur, gain, t);
      return;
    }
    const prof = SYNTH_PROFILES[inst] || SYNTH_PROFILES.clarinet;
    const [coefs, fType, peakMult, settleMult, q, att, rel, vibRate, vibCents, breathGain] = prof;
    const freq = midiToHz(midi);
    const safeDur = Math.max(0.06, dur);
    const relEff = Math.min(rel, Math.max(0.045, safeDur * 0.6));
    const stopAt = t + safeDur + relEff + 0.06;

    const osc = c.createOscillator();
    osc.setPeriodicWave(getWave(c, inst, coefs));
    osc.frequency.setValueAtTime(freq, t);

    const filter = c.createBiquadFilter();
    filter.type = fType;
    filter.Q.value = q;
    const nyquist = c.sampleRate * 0.45;
    if (fType === 'lowpass') {
      const fPeak = Math.min(nyquist, Math.max(40, freq * peakMult));
      const fSettle = Math.min(nyquist, Math.max(40, freq * settleMult));
      const attSweep = Math.min(0.055, att * 1.4, safeDur * 0.4);
      const settleAt = Math.max(t + attSweep + 0.01, t + Math.min(safeDur * 0.7, 0.22));
      filter.frequency.setValueAtTime(Math.max(40, fSettle * 0.55), t);
      filter.frequency.linearRampToValueAtTime(fPeak, t + attSweep);
      filter.frequency.exponentialRampToValueAtTime(fSettle, settleAt);
    } else {
      // Oboe formant filter blends direct + proportional nasal bandpass across registers
      const formantHz = Math.min(nyquist, Math.max(850, Math.min(1800, freq * peakMult)));
      filter.frequency.setValueAtTime(formantHz, t);
    }

    const env = c.createGain();
    const regGain = gain * octaveGainScale(midi);
    const peakAmp = Math.max(0.001, regGain * (inst === 'piano' || inst === 'bassguitar' ? 0.55 : 0.42));
    const attTime = Math.min(att, safeDur * 0.35);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peakAmp, t + attTime);
    if (inst === 'piano' || inst === 'bassguitar') {
      const tailRatio = inst === 'bassguitar' ? 0.32 : 0.22;
      env.gain.exponentialRampToValueAtTime(Math.max(0.0008, peakAmp * tailRatio), t + safeDur);
    } else {
      const sustainAt = Math.max(t + attTime + 0.01, t + safeDur * 0.78);
      env.gain.linearRampToValueAtTime(peakAmp * 0.86, sustainAt);
    }
    env.gain.exponentialRampToValueAtTime(0.0001, t + safeDur + relEff);

    if (fType === 'bandpass') {
      const dry = c.createGain();
      dry.gain.value = 0.45;
      const wet = c.createGain();
      wet.gain.value = 0.85;
      osc.connect(dry).connect(env);
      osc.connect(filter).connect(wet).connect(env);
    } else {
      osc.connect(filter).connect(env);
    }
    env.connect(dest);

    if (vibRate > 0 && safeDur > 0.22) {
      const lfo = c.createOscillator();
      const lfoG = c.createGain();
      const vibRamp = Math.min(0.22, safeDur * 0.45);
      const vibDepth = vibCents * Math.min(1, safeDur / 0.45);
      lfo.frequency.value = vibRate;
      lfoG.gain.setValueAtTime(0, t);
      lfoG.gain.linearRampToValueAtTime(vibDepth, t + vibRamp);
      lfo.connect(lfoG).connect(osc.detune);
      lfo.start(t);
      lfo.stop(stopAt);
      trackNode(lfo, lfoG, stopAt, c);
    }

    if (breathGain > 0) {
      const ns = c.createBufferSource();
      const bf = c.createBiquadFilter();
      const ng = c.createGain();
      ns.buffer = getNoiseBuffer(c);
      ns.loop = true;
      bf.type = 'bandpass';
      bf.frequency.value = Math.min(nyquist, Math.max(700, freq * 2.4));
      bf.Q.value = 1.6;
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.linearRampToValueAtTime(breathGain * regGain, t + Math.min(0.03, safeDur * 0.3));
      ng.gain.exponentialRampToValueAtTime(0.0001, t + Math.min(0.18, safeDur));
      ns.connect(bf).connect(ng).connect(dest);
      ns.start(t);
      ns.stop(t + Math.min(0.2, safeDur + 0.04));
      trackNode(ns, ng, t + Math.min(0.2, safeDur + 0.04), c);
    }

    osc.start(t);
    osc.stop(stopAt);
    trackNode(osc, env, stopAt, c);
  }

  function hasFontLoaded(gmName) {
    return !!(window.MIDI && window.MIDI.Soundfont && window.MIDI.Soundfont[gmName]);
  }

  function hasLocalFontPack(gmName) {
    if (hasFontLoaded(gmName)) return true;
    return Array.isArray(window.BAND_LOCAL_SOUNDFONTS) && window.BAND_LOCAL_SOUNDFONTS.includes(gmName);
  }

  function fontScriptUrl(gmName) {
    return gmName === 'acoustic_grand_piano' ? 'vendor/piano.js' : ('vendor/band/' + gmName + '.js');
  }

  async function ensureFontAndBuffer(c, gmName, midi) {
    if (!hasFontLoaded(gmName)) {
      await loadScriptOnce(fontScriptUrl(gmName));
    }
    return ensureNoteBuffer(c, gmName, midi);
  }

  async function preloadScale(midis, inst = 'clarinet') {
    const c = getAC();
    if (!c) return false;
    const rawList = Array.isArray(midis) ? midis : [midis];
    const uniqueMidis = [];
    const seen = new Set();
    for (const m of rawList) {
      if (!Number.isFinite(m)) continue;
      const key = midiToFontNote(m);
      if (!seen.has(key)) {
        seen.add(key);
        uniqueMidis.push(m);
      }
    }
    if (!uniqueMidis.length) return true;

    const gmName = timbreMode === 'piano' ? 'acoustic_grand_piano' : (GM_MAP[inst] || 'clarinet');
    if (timbreMode !== 'piano' && !hasLocalFontPack(gmName)) {
      return true;
    }

    try {
      if (!hasFontLoaded(gmName)) {
        await loadScriptOnce(fontScriptUrl(gmName));
      }
      if (!hasFontLoaded(gmName)) return false;
      await Promise.all(uniqueMidis.map(m => ensureNoteBuffer(c, gmName, m)));
      return true;
    } catch {
      return false;
    }
  }

  function playNote(midi, opts = {}) {
    if (!Number.isFinite(midi)) return;
    const c = getAC();
    const dest = getOut(c);
    if (!c || !dest) return;

    const dur = Math.max(0.04, Number(opts.dur ?? 0.5));
    const inst = String(opts.inst || 'clarinet');
    const gain = Math.max(0, Math.min(1.5, Number(opts.gain ?? 0.8)));
    // mono: a new note cuts off any note still sounding (drone stays).
    if (opts.mono) stopNotes();
    const t = resolveTime(c, opts.when || 0);
    const epoch = playEpoch;

    if (timbreMode === 'piano') {
      const pack = soundBuffers.acoustic_grand_piano;
      const name = midiToFontNote(midi);
      if (pack && pack[name]) {
        playBufferNote(c, dest, pack[name], midi, dur, gain, t);
        return;
      }
      // Always await FluidR3 Grand Piano decode before playing so consecutive notes never flip between synth and piano.
      ensureFontAndBuffer(c, 'acoustic_grand_piano', midi)
        .then(buf => {
          if (epoch !== playEpoch) return;
          const playAt = Math.max(t, c.currentTime + 0.004);
          if (buf) playBufferNote(c, dest, buf, midi, dur, gain, playAt);
          else playSynthNote(c, dest, midi, dur, 'piano', gain, playAt);
        })
        .catch(() => {
          if (epoch !== playEpoch) return;
          const playAt = Math.max(t, c.currentTime + 0.004);
          playSynthNote(c, dest, midi, dur, 'piano', gain, playAt);
        });
      return;
    }

    const gmName = GM_MAP[inst] || 'clarinet';
    const localPack = soundBuffers[gmName];
    const noteName = midiToFontNote(midi);
    if (localPack && localPack[noteName]) {
      playBufferNote(c, dest, localPack[noteName], midi, dur, gain, t);
      return;
    }
    if (hasLocalFontPack(gmName)) {
      ensureFontAndBuffer(c, gmName, midi)
        .then(buf => {
          if (epoch !== playEpoch) return;
          const playAt = Math.max(t, c.currentTime + 0.004);
          if (buf) playBufferNote(c, dest, buf, midi, dur, gain, playAt);
          else playSynthNote(c, dest, midi, dur, inst, gain, playAt);
        })
        .catch(() => {
          if (epoch !== playEpoch) return;
          const playAt = Math.max(t, c.currentTime + 0.004);
          playSynthNote(c, dest, midi, dur, inst, gain, playAt);
        });
      return;
    }

    playSynthNote(c, dest, midi, dur, inst, gain, t);
  }

  function setTimbre(mode) {
    timbreMode = mode === 'piano' ? 'piano' : 'instrument';
    if (timbreMode === 'piano' && !(window.MIDI && window.MIDI.Soundfont && window.MIDI.Soundfont.acoustic_grand_piano)) {
      loadScriptOnce('vendor/piano.js').catch(() => { });
    }
    return timbreMode;
  }

  function getTimbre() {
    return timbreMode;
  }

  function stopDrone(fadeSec = 0.16) {
    const c = getAC();
    const m = droneState.master;
    if (m && c) {
      try {
        m.gain.cancelScheduledValues(c.currentTime);
        m.gain.setValueAtTime(m.gain.value, c.currentTime);
        m.gain.linearRampToValueAtTime(0, c.currentTime + fadeSec);
      } catch { }
      const nodes = droneState.nodes.slice();
      const tid = setTimeout(() => {
        activeTimers.delete(tid);
        droneTimers.delete(tid);
        nodes.forEach(n => { try { n.stop(); } catch { } });
        try { m.disconnect(); } catch { }
      }, fadeSec * 1000 + 40);
      activeTimers.add(tid);
      droneTimers.add(tid);
    }
    droneState.on = false;
    droneState.master = null;
    droneState.nodes = [];
  }

  function toggleDrone(on, concertKey = 'Bb') {
    const nextOn = on === undefined ? !droneState.on : !!on;
    if (!nextOn) {
      stopDrone();
      return false;
    }
    stopDrone(0.06);
    const c = getAC();
    const dest = getOut(c);
    if (!c || !dest) return false;

    const cleanKey = String(concertKey || 'Bb').replace(/♭/g, 'b').replace(/♯/g, '#').replace(/m$/i, '');
    const pc = KEY_PC[cleanKey] ?? 10;
    // Place root around octave 2-3 (F2..E3, MIDI 41..52) for a warm concert band center
    const rootMidi = pc >= 5 ? 36 + pc : 48 + pc;
    const rootHz = midiToHz(rootMidi);

    const master = c.createGain();
    master.gain.setValueAtTime(0.0001, c.currentTime);
    master.gain.linearRampToValueAtTime(0.24, c.currentTime + 0.22);
    master.connect(dest);

    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1100;
    lp.connect(master);

    const wave = getWave(c, 'drone', [0, 1.0, 0.55, 0.34, 0.22, 0.1, 0.05]);
    const nodes = [];
    // Pure just fifth + fundamental
    for (const [ratio, level] of [[1, 0.72], [1.5, 0.36], [2, 0.28]]) {
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.setPeriodicWave(wave);
      osc.frequency.value = rootHz * ratio;
      g.gain.value = level;
      osc.connect(g).connect(lp);
      osc.start();
      nodes.push(osc);
    }
    droneState.on = true;
    droneState.key = concertKey;
    droneState.master = master;
    droneState.nodes = nodes;
    return true;
  }

  function isDroneOn() {
    return droneState.on;
  }

  function scheduleSeq(items) {
    items.forEach(({ midi, dur, inst, gain, when }) => {
      playNote(midi, { dur, inst: inst || 'clarinet', gain: gain ?? 0.75, when: when || 0 });
    });
  }

  function playVocabDemo(demoId) {
    const id = String(demoId || '').toLowerCase();
    const base = [58, 62, 65, 70]; // Concert Bb major triad + octave

    // Dynamics
    const dynGains = { pp: 0.12, p: 0.26, mp: 0.44, mf: 0.64, f: 0.88, ff: 1.15 };
    if (dynGains[id] !== undefined) {
      const inst = id === 'ff' || id === 'f' ? 'trombone' : 'clarinet';
      scheduleSeq(base.map((m, i) => ({ midi: m, dur: 0.32, inst, gain: dynGains[id], when: i * 0.32 })));
      return;
    }
    if (id === 'cresc') {
      const steps = [58, 60, 62, 63, 65, 70];
      scheduleSeq(steps.map((m, i) => ({ midi: m, dur: 0.26, inst: 'horn', gain: 0.14 + i * 0.18, when: i * 0.26 })));
      return;
    }
    if (id === 'decresc') {
      const steps = [70, 67, 65, 63, 62, 58];
      scheduleSeq(steps.map((m, i) => ({ midi: m, dur: 0.26, inst: 'horn', gain: Math.max(0.1, 1.02 - i * 0.18), when: i * 0.26 })));
      return;
    }
    if (id === 'sfz') {
      scheduleSeq([
        { midi: 70, dur: 0.45, inst: 'trumpet', gain: 1.15, when: 0 },
        { midi: 65, dur: 0.3, inst: 'clarinet', gain: 0.36, when: 0.55 },
        { midi: 62, dur: 0.3, inst: 'clarinet', gain: 0.36, when: 0.9 },
        { midi: 58, dur: 0.4, inst: 'clarinet', gain: 0.36, when: 1.25 },
      ]);
      return;
    }
    if (id === 'fp') {
      // Loud punch followed immediately by a quiet sustained tone
      playNote(70, { dur: 0.14, inst: 'trumpet', gain: 1.1, when: 0 });
      playNote(70, { dur: 1.25, inst: 'horn', gain: 0.18, when: 0.11 });
      return;
    }

    // Tempos
    const bpmMap = { largo: 50, adagio: 66, andante: 88, moderato: 108, allegro: 136, presto: 176 };
    if (bpmMap[id]) {
      const step = 60 / bpmMap[id];
      const seq = [62, 65, 69, 74];
      scheduleSeq(seq.map((m, i) => ({ midi: m, dur: step * 0.78, inst: 'flute', gain: 0.72, when: i * step })));
      return;
    }
    if (id === 'rit') {
      const times = [0, 0.38, 0.82, 1.36, 2.04, 2.88];
      const durs  = [0.32, 0.38, 0.46, 0.58, 0.74, 0.95];
      const notes = [69, 67, 65, 64, 62, 60];
      scheduleSeq(notes.map((m, i) => ({ midi: m, dur: durs[i], inst: 'clarinet', gain: 0.72, when: times[i] })));
      return;
    }
    if (id === 'accel') {
      const times = [0, 0.78, 1.42, 1.92, 2.30, 2.58];
      const durs  = [0.68, 0.54, 0.42, 0.32, 0.24, 0.28];
      const notes = [60, 62, 64, 65, 67, 72];
      scheduleSeq(notes.map((m, i) => ({ midi: m, dur: durs[i], inst: 'clarinet', gain: 0.74, when: times[i] })));
      return;
    }
    if (id === 'atempo') {
      // Steady -> brief hold -> return to original steady pulse
      const times = [0, 0.42, 0.84, 1.56, 1.98, 2.40];
      const durs  = [0.34, 0.34, 0.62, 0.34, 0.34, 0.45];
      const notes = [65, 67, 69, 65, 67, 72];
      scheduleSeq(notes.map((m, i) => ({ midi: m, dur: durs[i], inst: 'flute', gain: 0.74, when: times[i] })));
      return;
    }

    // Articulations
    if (id === 'staccato') {
      scheduleSeq([65, 67, 69, 70].map((m, i) => ({ midi: m, dur: 0.085, inst: 'clarinet', gain: 0.82, when: i * 0.36 })));
      return;
    }
    if (id === 'legato') {
      scheduleSeq([65, 67, 69, 70].map((m, i) => ({ midi: m, dur: 0.44, inst: 'flute', gain: 0.72, when: i * 0.38 })));
      return;
    }
    if (id === 'accent') {
      scheduleSeq([
        { midi: 65, dur: 0.28, inst: 'trumpet', gain: 1.08, when: 0 },
        { midi: 65, dur: 0.28, inst: 'trumpet', gain: 0.46, when: 0.38 },
        { midi: 69, dur: 0.28, inst: 'trumpet', gain: 1.08, when: 0.76 },
        { midi: 65, dur: 0.32, inst: 'trumpet', gain: 0.46, when: 1.14 },
      ]);
      return;
    }
    if (id === 'tenuto') {
      scheduleSeq([65, 67, 69, 70].map((m, i) => ({ midi: m, dur: 0.46, inst: 'horn', gain: 0.76, when: i * 0.48 })));
      return;
    }
    if (id === 'fermata') {
      scheduleSeq([
        { midi: 60, dur: 0.34, inst: 'horn', gain: 0.72, when: 0 },
        { midi: 64, dur: 0.34, inst: 'horn', gain: 0.72, when: 0.38 },
        { midi: 67, dur: 0.34, inst: 'horn', gain: 0.72, when: 0.76 },
        { midi: 72, dur: 1.65, inst: 'horn', gain: 0.84, when: 1.14 },
      ]);
      return;
    }

    // Transpositions: written C5 (72) followed by concert pitch
    if (id === 'trans_bb') {
      playNote(72, { dur: 0.55, inst: 'clarinet', gain: 0.76, when: 0 });
      playNote(70, { dur: 0.85, inst: 'clarinet', gain: 0.82, when: 0.68 });
      return;
    }
    if (id === 'trans_eb') {
      playNote(72, { dur: 0.55, inst: 'altosax', gain: 0.76, when: 0 });
      playNote(63, { dur: 0.85, inst: 'altosax', gain: 0.82, when: 0.68 });
      return;
    }
    if (id === 'trans_f') {
      playNote(72, { dur: 0.55, inst: 'horn', gain: 0.76, when: 0 });
      playNote(65, { dur: 0.85, inst: 'horn', gain: 0.82, when: 0.68 });
    }
  }

  function playFeedback(kind) {
    const c = getAC();
    const dest = getOut(c);
    if (!c || !dest) return;
    const t0 = c.currentTime + 0.008;

    if (kind === 'tick') {
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1650, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.32, t0 + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.032);
      osc.connect(g).connect(dest);
      osc.start(t0);
      osc.stop(t0 + 0.04);
      trackNode(osc, g, t0 + 0.04, c);
      return;
    }
    if (kind === 'ok') {
      playNote(72, { dur: 0.14, inst: 'bells', gain: 0.65, when: 0 });
      playNote(76, { dur: 0.24, inst: 'bells', gain: 0.72, when: 0.09 });
      return;
    }
    if (kind === 'bad') {
      playNote(51, { dur: 0.14, inst: 'trombone', gain: 0.45, when: 0 });
      playNote(49, { dur: 0.22, inst: 'trombone', gain: 0.4, when: 0.1 });
      return;
    }
    if (kind === 'win') {
      [72, 76, 79, 84].forEach((m, i) => {
        playNote(m, { dur: i === 3 ? 0.55 : 0.18, inst: 'bells', gain: 0.78, when: i * 0.1 });
      });
    }
  }

  // Stops every sounding note and pending note timer; the drone keeps going.
  function stopNotes() {
    playEpoch++;
    for (const tid of [...activeTimers]) {
      if (droneTimers.has(tid)) continue;
      clearTimeout(tid);
      activeTimers.delete(tid);
    }
    for (const stop of [...activeStops]) {
      try { stop(); } catch { }
    }
    activeStops.clear();
  }

  function stopAll() {
    playEpoch++;
    stopDrone(0.05);
    for (const tid of activeTimers) clearTimeout(tid);
    activeTimers.clear();
    for (const stop of activeStops) {
      try { stop(); } catch { }
    }
    activeStops.clear();
  }

  window.BAND_AUDIO = {
    playNote,
    stopNotes,
    preloadScale,
    setTimbre,
    getTimbre,
    toggleDrone,
    isDroneOn,
    playVocabDemo,
    playFeedback,
    stopAll,
  };
})();
