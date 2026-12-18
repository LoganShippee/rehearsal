(() => {
  const root = document.querySelector('.metro');
  const bpm = root.querySelector('#metro-bpm');
  const slider = root.querySelector('.metro-slider');
  const meter = root.querySelector('#metro-beats');
  const status = root.querySelector('.metro-status');
  const label = root.querySelector('.metro-beat-label');
  const toggle = root.querySelector('.metro-start');
  let context, timer, flash, clearFlash, next, pending, beat = 0, taps = [];

  function setTempo(value) {
    bpm.value = slider.value = Math.max(30, Math.min(240, Math.round(value)));
  }

  // Schedule on the audio clock so small main-thread delays don't accumulate.
  function schedule() {
    const now = context.currentTime;
    if (next > now + 0.08) return;
    if (next < now) next = now;
    const osc = context.createOscillator();
    const gain = context.createGain();
    pending = osc;
    osc.frequency.value = beat === 0 ? 1200 : 850;
    gain.gain.setValueAtTime(0.0001, next);
    gain.gain.exponentialRampToValueAtTime(beat === 0 ? 0.22 : 0.13, next + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, next + 0.045);
    osc.connect(gain).connect(context.destination);
    osc.start(next);
    osc.stop(next + 0.05);
    const text = 'Beat ' + (beat + 1) + ' of ' + meter.value;
    flash = setTimeout(() => {
      label.textContent = text;
      root.classList.add('is-beating');
      clearFlash = setTimeout(() => root.classList.remove('is-beating'), 90);
    }, (next - now) * 1000);
    beat = (beat + 1) % Number(meter.value);
    next += 60 / Number(slider.value);
  }

  function stop() {
    clearInterval(timer);
    clearTimeout(flash);
    clearTimeout(clearFlash);
    pending?.stop();
    timer = null;
    root.classList.remove('is-beating');
    label.textContent = 'Ready';
    toggle.textContent = 'Start';
    status.textContent = 'Stopped';
  }

  toggle.onclick = async () => {
    if (timer) return stop();
    toggle.disabled = true;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      context ||= new Audio();
      await context.resume();
      next = context.currentTime;
      beat = 0;
      schedule();
      timer = setInterval(schedule, 25);
      toggle.textContent = 'Stop';
      status.textContent = 'Playing';
    } catch {
      status.textContent = 'Audio is unavailable in this browser.';
    } finally {
      toggle.disabled = false;
    }
  };
  window.addEventListener('pagehide', stop);
  root.querySelector('[data-metro="faster"]').onclick = () => setTempo(Number(slider.value) + 1);
  root.querySelector('[data-metro="slower"]').onclick = () => setTempo(Number(slider.value) - 1);
  root.querySelector('[data-metro="tap"]').onclick = () => {
    const now = performance.now();
    if (now - taps[taps.length - 1] > 2300) taps = [];
    taps.push(now);
    if (taps.length > 6) taps.shift();
    if (taps.length === 1) {
      status.textContent = 'Tap again to set tempo';
      return;
    }
    setTempo(60000 * (taps.length - 1) / (now - taps[0]));
    status.textContent = 'Tempo set to ' + slider.value + ' BPM';
  };
  bpm.onchange = () => setTempo(bpm.value || slider.value);
  slider.oninput = () => setTempo(slider.value);
  meter.onchange = () => { beat = 0; };
})();
