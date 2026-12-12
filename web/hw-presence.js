'use strict';
/* Rehearsal Online Homework: "really here" detector for the activity pings.
   Time only counts while the tab is visible AND focused AND there was real input (mouse, key, touch,
   scroll) or sound (mic signal, playing audio) in the last 60 seconds.
   Loaded on the student page, where it counts, and inside tool iframes (Rhythm Rush, Scales, Vocab games,
   Solfege Rocket), where it only tells the parent page "someone is here" with postMessage({type:'hw-presence'}).
   window.HW_PRESENCE = { take(), reset(), mark(), isActive() } */
(function () {
  if (window.HW_PRESENCE) return;
  const IDLE_MS = 60 * 1000;
  const TICK_MS = 2000;
  const IS_CHILD = window.parent && window.parent !== window;
  let lastSignal = 0;
  let activeMs = 0;
  let lastPost = 0;

  function mark() {
    const t = Date.now();
    lastSignal = t;
    if (IS_CHILD && t - lastPost > TICK_MS) {
      lastPost = t;
      try { window.parent.postMessage({ type: 'hw-presence' }, '*'); } catch { }
    }
  }

  function isActive() {
    return document.visibilityState !== 'hidden' && document.hasFocus() && Date.now() - lastSignal < IDLE_MS;
  }

  // ---- Real input
  ['mousedown', 'mousemove', 'keydown', 'touchstart', 'pointerdown', 'wheel', 'input'].forEach(ev =>
    window.addEventListener(ev, mark, { capture: true, passive: true }));
  window.addEventListener('scroll', mark, { capture: true, passive: true });

  // ---- Sound: any mic stream opened through WebAudio is watched for a real signal, and playing <audio>/<video> counts.
  const meters = [];
  const AC = window.AudioContext || window.webkitAudioContext;
  if (AC && AC.prototype.createMediaStreamSource) {
    const orig = AC.prototype.createMediaStreamSource;
    AC.prototype.createMediaStreamSource = function (stream) {
      const src = orig.call(this, stream);
      try {
        const an = this.createAnalyser();
        an.fftSize = 1024;
        src.connect(an);
        meters.push({ ctx: this, an, src, stream, buf: new Float32Array(an.fftSize) });
      } catch { }
      return src;
    };
  }

  function soundNow() {
    for (let i = meters.length - 1; i >= 0; i--) {
      const m = meters[i];
      // A closed context or a stopped mic is done: let go of its analyser so they don't pile up.
      if (m.ctx.state === 'closed' || m.stream?.active === false) {
        try { m.src.disconnect(m.an); } catch { }
        meters.splice(i, 1); continue;
      }
      m.an.getFloatTimeDomainData(m.buf);
      let s = 0;
      for (let j = 0; j < m.buf.length; j++) s += m.buf[j] * m.buf[j];
      if (Math.sqrt(s / m.buf.length) > 0.01) return true;
    }
    return [...document.querySelectorAll('audio,video')].some(el => !el.paused && !el.ended && !el.muted);
  }

  setInterval(() => {
    if (soundNow()) mark();
    if (!IS_CHILD && isActive()) activeMs += TICK_MS;
  }, TICK_MS);

  // A tool iframe tells this page someone is working in it.
  if (!IS_CHILD) window.addEventListener('message', ev => { if (ev.data && ev.data.type === 'hw-presence') mark(); });

  window.HW_PRESENCE = {
    mark,
    isActive,
    // whole seconds of really-present time since the last take() (the caller sends this as deltaSec)
    take() { const s = Math.floor(activeMs / 1000); activeMs -= s * 1000; return s; },
    reset() { activeMs = 0; },
  };
})();
