'use strict';
/* Rhythm Rush — Web Audio Groove engine, dynamics limiter bus,
   backing styles (electro/funk/lofi/rock/march/chiptune/jazz), and lookahead SFX. */

window.rrCreateAudio = function rrCreateAudio(rrCtx) {
  const { PROG_ROOTS, PROG_CHORDS, ARP_OFFSETS } = window.RR_DATA;
  let audioCtx = null;
  let masterGain = null;
  let masterComp = null;
  let noiseBuffer = null;
  let masterVol = 0.85;

  function nowClockSec() {
    return performance.now() / 1000;
  }

  function toAudioTime(at) {
    if (!audioCtx) return 0;
    if (at == null) return audioCtx.currentTime;
    return audioCtx.currentTime + Math.max(0, at - nowClockSec());
  }

  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        audioCtx = new AC();
        if (typeof trackAudioStartup === 'function') trackAudioStartup(audioCtx);
        masterGain = audioCtx.createGain();
        masterGain.gain.value = masterVol;
        masterComp = audioCtx.createDynamicsCompressor();
        masterComp.threshold.value = -10;
        masterComp.knee.value = 12;
        masterComp.ratio.value = 6;
        masterComp.attack.value = 0.003;
        masterComp.release.value = 0.12;
        masterGain.connect(masterComp);
        masterComp.connect(audioCtx.destination);
      }
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    if (audioCtx && !noiseBuffer) {
      noiseBuffer = audioCtx.createBuffer(1, audioCtx.sampleRate * 0.25, audioCtx.sampleRate);
      const ch = noiseBuffer.getChannelData(0);
      for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    }
  }

  function setMasterVol(v) {
    masterVol = v;
    if (masterGain) masterGain.gain.value = masterVol;
  }

  function audioDest() {
    return masterGain || (audioCtx && audioCtx.destination);
  }

  function playOsc({ type = 'sine', freq, freqEnd = null, freqRampDur = 0, vol = 0.15, dur = 0.15, endVol = 0.001, stopPad = 0.02, stopAt = null, lpFreq = 0, at = null }) {
    if (!audioCtx) return;
    const t0 = toAudioTime(at);
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (freqEnd != null) osc.frequency.exponentialRampToValueAtTime(freqEnd, t0 + (freqRampDur || dur));
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(endVol, t0 + dur);
    if (lpFreq) {
      const lp = audioCtx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = lpFreq;
      osc.connect(lp); lp.connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(audioDest());
    osc.start(t0); osc.stop(t0 + (stopAt != null ? stopAt : dur + stopPad));
  }

  function playNoise({ filterType = 'bandpass', filterFreq = 1850, vol = 0.13, dur = 0.08, stopPad = 0.01, at = null }) {
    if (!audioCtx || !noiseBuffer) return;
    const t0 = toAudioTime(at);
    const src = audioCtx.createBufferSource();
    src.buffer = noiseBuffer;
    const f = audioCtx.createBiquadFilter();
    f.type = filterType; f.frequency.value = filterFreq;
    const g = audioCtx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(audioDest());
    src.start(t0); src.stop(t0 + dur + stopPad);
  }

  function playChord(freqs, opts) {
    if (!audioCtx) return;
    freqs.forEach((f, idx) => {
      const vol = typeof opts.vol === 'function' ? opts.vol(f, idx) : opts.vol;
      playOsc(Object.assign({}, opts, { freq: f, vol }));
    });
  }

  const playKick = (v = 1, at = null) => playOsc({ type: 'sine', freq: 140, freqEnd: 46, freqRampDur: 0.1, vol: 0.25 * v, dur: 0.13, stopPad: 0.01, at });
  const playSnare = (at = null) => playNoise({ filterType: 'bandpass', filterFreq: 1850, vol: 0.13, dur: 0.08, stopPad: 0.01, at });
  const playHiHat = (loud = false, at = null) => playNoise({ filterType: 'highpass', filterFreq: 6000, vol: loud ? 0.06 : 0.028, dur: 0.035, stopPad: 0.005, at });
  const playClick = (accent = false, at = null) => playOsc({ type: 'triangle', freq: accent ? 1140 : 800, freqEnd: accent ? 520 : 390, freqRampDur: 0.04, vol: accent ? 0.17 : 0.09, dur: 0.048, stopPad: 0.002, at });
  const playVoiceNote = (freq, dur = 0.18, type = 'sine', vol = 0.18, at = null) => playOsc({ type, freq, vol, dur, stopPad: 0.02, at });
  function playPortalWarp() {
    if (!audioCtx) return;
    const base = nowClockSec();
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => playVoiceNote(f, 0.18, 'triangle', 0.12, base + i * 0.038));
  }
  const playCrashSfx = () => { playVoiceNote(130, 0.18, 'sawtooth', 0.22); playSnare(); };

  const playBassNote = (freq, dur = 0.24, at = null) => playOsc({ type: 'triangle', freq: freq * 0.5, lpFreq: 380, vol: 0.18, dur, stopPad: 0.02, at });
  const playChordPad = (freqs, dur = 0.34, at = null) => playChord(freqs, { type: 'sine', vol: 0.045, dur, stopPad: 0.02, at });
  const playArpNote = (freq, at = null) => playOsc({ type: 'triangle', freq, vol: 0.055, dur: 0.11, stopPad: 0.01, at });
  const playRide = (accent = false, at = null) => playChord([2480, 3690, 5120], { type: 'triangle', vol: (f, i) => (accent ? 0.024 : 0.014) / (i + 1), dur: accent ? 0.16 : 0.09, endVol: 0.0005, stopAt: 0.18, at });
  const playTom = (freq, at = null) => playOsc({ type: 'sine', freq: freq * 1.25, freqEnd: freq * 0.72, freqRampDur: 0.11, vol: 0.20, dur: 0.14, stopPad: 0.01, at });
  const playRhodes = (freqs, dur = 0.55, at = null) => playChord(freqs, { type: 'sine', vol: 0.048, dur, stopPad: 0.03, at });
  const playPowerGuitar = (freq, dur = 0.18, at = null) => playChord([freq, freq * 1.498], { type: 'sawtooth', lpFreq: 920, vol: (f, i) => (i === 0 ? 0.075 : 0.055), dur, stopPad: 0.02, at });

  function triggerGroove(subIdx, isCountIn, at = null) {
    const { beats, kind, subsPerBar } = rrCtx.meterInfo();
    const grooveStyle = rrCtx.grooveStyle;
    const streak = rrCtx.streak;
    const portalBarOffset = rrCtx.portalBarOffset;
    const stepsPerBar = subsPerBar;
    const macroSub = kind === 'compound' ? 3 : 2;
    const s = ((subIdx % stepsPerBar) + stepsPerBar) % stepsPerBar;
    if (s % macroSub === 0) {
      rrCtx.onBeat(
        s === 0 ? 1.0 : (s === Math.floor(stepsPerBar / 2) ? 0.8 : 0.55),
        Math.floor(s / macroSub),
        Math.max(1, Math.round(stepsPerBar / macroSub))
      );
    }
    if (grooveStyle === 'click' || isCountIn) {
      if (Math.abs(subIdx) % macroSub === 0) playClick(s === 0, at);
    }
    if (grooveStyle === 'click') return;

    const absSub = portalBarOffset * stepsPerBar + subIdx;
    const barIdx = ((Math.floor(absSub / stepsPerBar) % PROG_ROOTS.length) + PROG_ROOTS.length) % PROG_ROOTS.length;
    const root = PROG_ROOTS[barIdx];
    const chord = PROG_CHORDS[barIdx];
    const isStrong = s === 0 || (beats === 4 && s === macroSub * 2);
    const isBackbeat = (beats === 4 && (s === macroSub || s === macroSub * 3))
      || (beats === 3 && s === macroSub * 2)
      || (beats === 2 && s === macroSub);

    if (grooveStyle === 'electro') {
      if (s % macroSub === 0) { playKick(s === 0 ? 1.0 : 0.85, at); if (s === 0) rrCtx.onDownbeat(1.0); }
      if (isBackbeat) playSnare(at);
      if (s % macroSub !== 0) playHiHat(true, at);
      playBassNote(s % macroSub === 0 ? root : root * 2, 0.14, at);
      if (streak >= 5 && isStrong) playChordPad(chord, 0.34, at);
      if (streak >= 10) playArpNote(root * ARP_OFFSETS[s % ARP_OFFSETS.length], at);
      if (streak >= 15 && s % 2 === 0) playVoiceNote(chord[(s / 2) % chord.length] * 2, 0.12, 'sawtooth', 0.04, at);
    } else if (grooveStyle === 'funk') {
      const funkRiff = [146.83, 0, 293.66, 174.61, 196.0, 0, 220.0, 261.63];
      const funkChords = [
        [293.66, 349.23, 440.0, 523.25],
        [196.0,  246.94, 293.66, 349.23]
      ];
      if (s === 0 || s === macroSub + 1 || s === stepsPerBar - 1) { playKick(s === 0 ? 0.95 : 0.72, at); if (s === 0) rrCtx.onDownbeat(1.0); }
      if (isBackbeat) playSnare(at);
      else if (s === stepsPerBar - 2) playClick(false, at);
      playHiHat(s % 2 === 1, at);
      const fNote = funkRiff[s % funkRiff.length];
      if (fNote) playVoiceNote(fNote * 0.5, 0.13, 'sawtooth', 0.10, at);
      if (streak >= 5 && (s === 0 || s === macroSub + 1 || s === stepsPerBar - 1)) {
        playChordPad(funkChords[barIdx % 2], 0.11, at);
      }
      if (streak >= 10 && s === stepsPerBar - 2) playVoiceNote(587.33, 0.12, 'square', 0.05, at);
      if (streak >= 15 && s % 2 === 1) playArpNote(fNote ? fNote * 2 : 440, at);
    } else if (grooveStyle === 'lofi') {
      const lofiChords = [
        [174.61, 220.0, 261.63, 329.63],
        [164.81, 196.0, 246.94, 293.66],
        [146.83, 220.0, 261.63, 329.63],
        [130.81, 196.0, 246.94, 329.63]
      ];
      if (s === 0) { playKick(0.62, at); rrCtx.onDownbeat(0.8); playRhodes(lofiChords[barIdx], 0.75, at); }
      else if (s === stepsPerBar - 1) playKick(0.42, at);
      if (isBackbeat) playVoiceNote(165, 0.10, 'triangle', 0.08, at);
      if (s % 2 === 0) playHiHat(false, at);
      if (streak >= 5 && isStrong) playBassNote(lofiChords[barIdx][0], 0.45, at);
      if (streak >= 10 && s === macroSub + 1) playRhodes(lofiChords[barIdx], 0.45, at);
      if (streak >= 15 && s % 2 === 0) playVoiceNote(lofiChords[barIdx][(s / 2) % 4] * 2, 0.28, 'sine', 0.045, at);
    } else if (grooveStyle === 'rock') {
      const rockRoots = [82.41, 98.0, 110.0, 123.47];
      const rRoot = rockRoots[barIdx];
      if (s === 0) { playKick(1.05, at); rrCtx.onDownbeat(1.0); }
      else if (isStrong || s === stepsPerBar - 1) playKick(0.88, at);
      if (isBackbeat) playSnare(at);
      playHiHat(true, at);
      playPowerGuitar(rRoot, s % 2 === 0 ? 0.16 : 0.10, at);
      if (streak >= 5 && isStrong) playPowerGuitar(rRoot * 2, 0.28, at);
      if (streak >= 10 && s % 2 === 0) playVoiceNote(rRoot * 4, 0.13, 'sawtooth', 0.045, at);
      if (streak >= 15) playVoiceNote(rRoot * 2 * ARP_OFFSETS[s % ARP_OFFSETS.length], 0.10, 'sawtooth', 0.04, at);
    } else if (grooveStyle === 'march') {
      const tenorPitch = [220, 185, 155, 130];
      if (s % macroSub === 0) { playKick(s === 0 ? 1.0 : 0.78, at); if (s === 0) rrCtx.onDownbeat(1.0); }
      if (isBackbeat || s === stepsPerBar - 1) {
        playSnare(at);
        if (at != null) playSnare(at + 0.032);
      } else if (s === 1) {
        playClick(false, at);
      }
      if (s >= stepsPerBar - 3) playTom(tenorPitch[s % tenorPitch.length], at);
      if (streak >= 5 && s % macroSub === 0) playBassNote(root, 0.20, at);
      if (streak >= 10 && s === 0) playChordPad([root * 2, root * 2.996, root * 4], 0.28, at);
      if (streak >= 15 && s % macroSub === 0) playVoiceNote(chord[s % chord.length] * 2, 0.14, 'triangle', 0.06, at);
    } else if (grooveStyle === 'chiptune') {
      const chipNotes = [
        [261.63, 329.63, 392.0, 523.25],
        [220.0,  261.63, 329.63, 440.0],
        [174.61, 220.0,  261.63, 349.23],
        [196.0,  246.94, 293.66, 392.0]
      ][barIdx];
      if (s % macroSub === 0) { playVoiceNote(s === 0 ? 110 : 90, 0.07, 'square', 0.09, at); if (s === 0) rrCtx.onDownbeat(1.0); }
      if (isBackbeat) playSnare(at);
      playVoiceNote(chipNotes[s % 4], 0.08, 'square', 0.055, at);
      if (streak >= 5 && s % 2 === 0) playVoiceNote(chipNotes[0] * 0.5, 0.14, 'triangle', 0.12, at);
      if (streak >= 10 && s % 2 === 1) playVoiceNote(chipNotes[(s + 1) % 4] * 2, 0.07, 'square', 0.04, at);
      if (streak >= 15) playVoiceNote(chipNotes[(s * 2) % 4] * 2, 0.06, 'square', 0.035, at);
    } else if (grooveStyle === 'jazz') {
      const walkScale = [1, 1.122, 1.26, 1.335, 1.498, 1.335, 1.26, 1.122];
      if (s % macroSub === 0) {
        playRide(s === 0, at);
        playBassNote(root * walkScale[(barIdx * 2 + Math.floor(s / macroSub)) % walkScale.length], 0.34, at);
        if (s === 0) rrCtx.onDownbeat(0.85);
      } else if (s % macroSub === macroSub - 1) {
        playRide(false, at);
      }
      if (isBackbeat) playHiHat(true, at);
      if (streak >= 5 && (s === 0 || s === stepsPerBar - 1)) playRhodes([...chord, chord[2] * 1.189], 0.36, at);
      if (streak >= 10 && s === macroSub + 1) playRhodes(chord.map((f) => f * 1.5), 0.22, at);
      if (streak >= 15 && s % 2 === 1) playVoiceNote(chord[s % chord.length] * 2, 0.16, 'sine', 0.05, at);
    }
  }

  return {
    nowClockSec,
    toAudioTime,
    ensureAudio,
    setMasterVol,
    audioDest,
    playOsc,
    playNoise,
    playChord,
    playKick,
    playSnare,
    playHiHat,
    playClick,
    playVoiceNote,
    playPortalWarp,
    playCrashSfx,
    playBassNote,
    playChordPad,
    playArpNote,
    playRide,
    playTom,
    playRhodes,
    playPowerGuitar,
    triggerGroove
  };
};
