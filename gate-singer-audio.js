'use strict';
/* Gate Singer — Web Audio synth, charge-up SFX, harmony clears,
   ambient space backing music, tonic drone, and microphone capture. */

window.gsCreateAudio = function gsCreateAudio(gCtx) {
  const { G, dom } = gCtx;
  const { scaleSel, droneBtn, micErr, micDot, micLabel } = dom;
  let guideBus = null;

  function ensureAudio() {
    const c = muAC();
    if (c.state === 'suspended') c.resume().catch(() => {});
    if (!guideBus) {
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 12;
      comp.ratio.value = 6;
      comp.attack.value = 0.004;
      comp.release.value = 0.12;
      comp.connect(c.destination);
      guideBus = comp;
    }
    return c;
  }

  function midiToHz(midi) {
    const refA = Number(gCtx.CFG.refA) || 440;
    return refA * Math.pow(2, (midi - 69) / 12);
  }

  function playGuideTone(midi, dur = 0.55, startOffset = 0.02, relGain = 1) {
    const CFG = gCtx.CFG;
    if (!CFG.soundMaster) return;
    const vol = (Number(CFG.guideVol) || 0) / 100;
    if (vol <= 0.01) return;
    const c = ensureAudio();
    const t0 = c.currentTime + startOffset;
    const shifted = grCueMidi(midi + (Number(CFG.guideOct) || 0) * 12);
    const hz = midiToHz(shifted);
    const partials = [
      ['triangle', 1, 0.52],
      ['sine',     2, 0.22],
      ['sine',     3, 0.09],
    ];
    for (const [type, mul, amp0] of partials) {
      const osc = c.createOscillator();
      const g = c.createGain();
      const amp = amp0 * vol * relGain;
      osc.type = type;
      osc.frequency.value = hz * mul;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(amp, t0 + 0.014);
      g.gain.exponentialRampToValueAtTime(amp * 0.55, t0 + Math.min(0.35, dur * 0.65));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(guideBus);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    }
  }

  function playTonic() {
    playGuideTone(gCtx.tonicMidi(), 0.78, 0.02, 1.05);
  }

  function playPatternCue(pat) {
    if (!pat) return;
    const stepSec = Math.max(0.15, (Number(gCtx.CFG.echoStepMs) || 360) / 1000);
    pat.gates.forEach((g, i) => {
      playGuideTone(g.info.cueMidi, stepSec * 0.92, 0.04 + i * stepSec, 1.0);
    });
  }

  function playLockChargeSfx(targetMidi, timeToImpactSec = 0.45) {
    const CFG = gCtx.CFG;
    if (!CFG.soundMaster || !CFG.soundCharge) return;
    const vol = (Number(CFG.sfxVol) ?? 110) / 100;
    if (vol <= 0.01) return;
    const c = ensureAudio();
    const now = c.currentTime;
    const dur = Math.max(0.14, Math.min(0.42, timeToImpactSec * 0.75));
    const endHz = midiToHz(grCueMidi(targetMidi + (Number(CFG.guideOct) || 0) * 12));
    const startHz = endHz * 0.75;

    const osc = c.createOscillator();
    const osc2 = c.createOscillator();
    const filt = c.createBiquadFilter();
    const g = c.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(endHz, now + dur);

    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(startHz * 2, now);
    osc2.frequency.exponentialRampToValueAtTime(endHz * 2, now + dur);

    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(endHz * 1.5, now);
    filt.frequency.exponentialRampToValueAtTime(endHz * 4, now + dur);
    filt.Q.value = 1.6;

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.14 * vol, now + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur + 0.04);

    osc.connect(filt);
    const g2 = c.createGain(); g2.gain.value = 0.35;
    osc2.connect(g2); g2.connect(filt);
    filt.connect(g); g.connect(guideBus);

    osc.start(now); osc2.start(now);
    osc.stop(now + dur + 0.06); osc2.stop(now + dur + 0.06);
  }

  function playSmashSfx(targetMidi, scaleDeg = 0) {
    const CFG = gCtx.CFG;
    if (!CFG.soundMaster || !CFG.soundClear) return;
    const vol = (Number(CFG.sfxVol) ?? 110) / 100;
    if (vol <= 0.01) return;
    const c = ensureAudio();
    const now = c.currentTime;
    const baseMidi = grCueMidi(targetMidi + (Number(CFG.guideOct) || 0) * 12);
    const isMinor = scaleSel.value === 'minor';
    const thirdInt = (scaleDeg === 0 || scaleDeg === 3 || scaleDeg === 4) ? (isMinor && scaleDeg !== 4 ? 3 : 4) : 3;
    const chord = G.streak >= 4
      ? [baseMidi, baseMidi + thirdInt, baseMidi + 7, baseMidi + 12]
      : [baseMidi, baseMidi + 7, baseMidi + 12];

    chord.forEach((m, i) => {
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.value = midiToHz(m);
      const t0 = now + i * 0.016;
      const peak = (i === 0 ? 0.24 : 0.14 / i) * vol;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(peak, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(peak * 0.38, t0 + 0.14);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.44);
      osc.connect(g); g.connect(guideBus);
      osc.start(t0);
      osc.stop(t0 + 0.46);
    });
  }

  function playSpaceMusicPulse(step, beatDur) {
    const CFG = gCtx.CFG;
    if (!CFG.soundMaster || !CFG.soundMusic || !G.musicOn) return;
    const vol = (Number(CFG.musicVol) ?? 75) / 100;
    if (vol <= 0.01) return;
    const c = ensureAudio();
    const now = c.currentTime;
    const steps = SR_STEPS[scaleSel.value] || SR_STEPS.major;
    const root = gCtx.tonicMidi() - 12;
    const bassRoot = root < 36 ? root + 12 : root;

    const degCycle = [0, 4, 2, 4];
    const bassDeg = step % 8 < 4 ? 0 : (step % 8 < 6 ? 3 : 4);
    const bassMidi = bassRoot + steps[bassDeg % 7];

    if (step % 2 === 0) {
      const osc = c.createOscillator();
      const filt = c.createBiquadFilter();
      const g = c.createGain();
      osc.type = 'triangle';
      osc.frequency.value = midiToHz(bassMidi);
      filt.type = 'lowpass';
      filt.frequency.value = 340;
      const dur = Math.min(0.45, beatDur * 0.9);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.16 * vol, now + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(filt); filt.connect(g); g.connect(guideBus);
      osc.start(now); osc.stop(now + dur + 0.02);
    }

    const arpMidi = grCueMidi(gCtx.tonicMidi() + steps[degCycle[step % degCycle.length]] + 12);
    const aOsc = c.createOscillator();
    const aFilt = c.createBiquadFilter();
    const aGain = c.createGain();
    aOsc.type = 'sine';
    aOsc.frequency.value = midiToHz(arpMidi);
    aFilt.type = 'lowpass';
    aFilt.frequency.value = 1400;
    const aDur = Math.min(0.32, beatDur * 0.65);
    aGain.gain.setValueAtTime(0.0001, now);
    aGain.gain.linearRampToValueAtTime(0.065 * vol, now + 0.01);
    aGain.gain.exponentialRampToValueAtTime(0.0001, now + aDur);
    aOsc.connect(aFilt); aFilt.connect(aGain); aGain.connect(guideBus);
    aOsc.start(now); aOsc.stop(now + aDur + 0.02);
  }

  function playStarBoostNote(step) {
    const CFG = gCtx.CFG;
    if (!CFG.soundMaster || !CFG.soundMusic) return;
    const vol = Math.max(0.25, ((Number(CFG.musicVol) ?? 75) + (Number(CFG.sfxVol) ?? 110)) / 200);
    const c = ensureAudio();
    const now = c.currentTime;
    const steps = SR_STEPS[scaleSel.value] || SR_STEPS.major;
    const arp = [0, 2, 4, 7, 4, 2, 5, 7];
    const d = arp[step % arp.length];
    const midi = grCueMidi(gCtx.tonicMidi() + steps[d % 7] + (d >= 7 ? 12 : 0) + 12);
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'triangle';
    osc.frequency.value = midiToHz(midi);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.14 * vol, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    osc.connect(g); g.connect(guideBus);
    osc.start(now); osc.stop(now + 0.16);
  }

  function triggerHyperdriveBoost() {
    const dur = Math.max(3, Number(gCtx.CFG.boostDur) || 6);
    G.boostTimer = dur;
    G.boostMax = dur;
    G.boostStreak = 0;
    G.shake = 0.45;
    gCtx.spawnBurst(G.bird.x, G.bird.y, '#fde047', 34);
    gCtx.spawnBurst(G.bird.x, G.bird.y, '#c084fc', 24);
    gCtx.spawnPopup(G.W * 0.5, G.H * 0.24, '⚡ HYPERDRIVE BOOST! NO SINGING NEEDED! ⚡', '#fde047');
    playPatternClearFanfare();
    gCtx.syncHud();
  }

  function playPatternClearFanfare() {
    const CFG = gCtx.CFG;
    if (!CFG.soundMaster || !CFG.soundFanfare) return;
    const root = gCtx.tonicMidi();
    [root, root + 4, root + 7, root + 12].forEach((m, i) => {
      playGuideTone(m, 0.28, i * 0.075, 0.72);
    });
  }

  function playBonkSfx(trueCueMidi) {
    const CFG = gCtx.CFG;
    if (!CFG.soundMaster) return;
    if (CFG.soundClear || CFG.soundCharge) {
      const c = ensureAudio();
      const now = c.currentTime;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(175, now);
      osc.frequency.exponentialRampToValueAtTime(92, now + 0.16);
      g.gain.setValueAtTime(0.14, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      osc.connect(g); g.connect(guideBus);
      osc.start(now); osc.stop(now + 0.2);
    }
    if (CFG.playMissModel) {
      playGuideTone(trueCueMidi, 0.5, 0.2, 0.95);
    }
  }

  function stopDrone() {
    G.droneOn = false;
    droneBtn.classList.remove('active');
    if (G.droneOsc) {
      try {
        const c = muAC();
        G.droneGain.gain.setTargetAtTime(0.0001, c.currentTime, 0.05);
        G.droneOsc.stop(c.currentTime + 0.18);
      } catch (_) {}
      G.droneOsc = null;
      G.droneGain = null;
    }
  }

  function updateDroneGain() {
    if (!G.droneOn || !G.droneGain) return;
    const c = muAC();
    const v = Math.max(0.0001, 0.14 * ((Number(gCtx.CFG.droneVol) || 0) / 100));
    G.droneGain.gain.setTargetAtTime(v, c.currentTime, 0.05);
  }

  function toggleDrone() {
    if (G.droneOn) { stopDrone(); return; }
    const CFG = gCtx.CFG;
    const c = ensureAudio();
    const osc = c.createOscillator();
    const osc2 = c.createOscillator();
    const filt = c.createBiquadFilter();
    const g = c.createGain();
    const hz = midiToHz(grCueMidi(gCtx.tonicMidi() + (Number(CFG.guideOct) || 0) * 12));
    osc.type = 'triangle';
    osc.frequency.value = hz;
    osc2.type = 'sine';
    osc2.frequency.value = hz * 1.5;
    filt.type = 'lowpass';
    filt.frequency.value = 680;
    const targetGain = Math.max(0.0001, 0.14 * ((Number(CFG.droneVol) || 120) / 100));
    g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.linearRampToValueAtTime(targetGain, c.currentTime + 0.25);
    osc.connect(filt);
    const g5 = c.createGain(); g5.gain.value = 0.28;
    osc2.connect(g5); g5.connect(filt);
    filt.connect(g); g.connect(guideBus);
    osc.start(); osc2.start();
    const origStop = osc.stop.bind(osc);
    osc.stop = t => { origStop(t); try { osc2.stop(t); } catch (_) {} };
    G.droneOsc = osc;
    G.droneGain = g;
    G.droneOn = true;
    droneBtn.classList.add('active');
  }

  async function startMic() {
    micErr.classList.remove('show');
    if (G.audio.stream) return true;
    const c = ensureAudio();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      const src = c.createMediaStreamSource(stream);
      const an = c.createAnalyser();
      an.fftSize = 2048;
      src.connect(an);
      G.audio.stream = stream;
      G.audio.an = an;
      G.audio.buf = new Float32Array(2048);
      micDot.classList.add('live');
      micLabel.textContent = 'Mic live';
      return true;
    } catch (e) {
      micErr.textContent = muMicErrMsg(e);
      micErr.classList.add('show');
      return false;
    }
  }

  return {
    ensureAudio,
    midiToHz,
    playGuideTone,
    playTonic,
    playPatternCue,
    playLockChargeSfx,
    playSmashSfx,
    playSpaceMusicPulse,
    playStarBoostNote,
    triggerHyperdriveBoost,
    playPatternClearFanfare,
    playBonkSfx,
    stopDrone,
    updateDroneGain,
    toggleDrone,
    startMic
  };
};
