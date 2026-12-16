'use strict';
/* Step-by-step coach card for the Homework and classroom tours.
   Looks like the Present-screen tour (.tour-ring / .tour-card in styles.css) but never blocks the page, so the
   teacher can press the real buttons. Each step can point at something, open the right page first, and move on
   by itself once its job is done (done()); Next always works too.
   Step: { title, text (trusted HTML), target: selector or () => element, open: () => void, done: () => bool,
           buttons: [{ label, primary, run }] in place of Back/Next (used on the last step) } */
(function () {
  let steps = [], at = -1, timer = 0, card = null, ring = null, onEnd = null;

  const visible = el => !!(el && el.offsetWidth > 0 && el.offsetHeight > 0);
  function findTarget(step) {
    if (!step || !step.target) return null;
    let el = null;
    try { el = typeof step.target === 'function' ? step.target() : document.querySelector(step.target); } catch { }
    return visible(el) ? el : null;
  }

  function clear() {
    card?.remove(); ring?.remove();
    card = ring = null;
  }

  function stop() {
    if (at < 0) return;
    clearInterval(timer); timer = 0;
    window.removeEventListener('resize', place);
    document.removeEventListener('scroll', place, true);
    clear();
    at = -1; steps = [];
    const cb = onEnd; onEnd = null;
    if (cb) try { cb(); } catch { }
  }

  function go(i) {
    if (i < 0 || i >= steps.length) { stop(); return; }
    at = i;
    const step = steps[i];
    if (step.open) try { step.open(); } catch { }
    paint();
  }

  function paint() {
    clear();
    const step = steps[at]; if (!step) return;
    const last = at === steps.length - 1;
    card = document.createElement('div');
    card.className = 'tour-card tg-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', step.title);
    const foot = step.buttons
      ? `<div class="tour-foot" style="justify-content:flex-end">${step.buttons.map((b, n) => `<button type="button" data-tg-btn="${n}" class="${b.primary ? 'primary' : ''}">${b.label}</button>`).join('')}</div>`
      : `<div class="tour-foot"><button type="button" data-tg="back" ${at === 0 ? 'disabled' : ''}>Back</button>
          <div class="tour-dots">${steps.map((_, n) => `<i class="${n === at ? 'on' : ''}"></i>`).join('')}</div>
          <button type="button" class="primary" data-tg="next">${last ? 'Done' : 'Next'}</button></div>`;
    card.innerHTML = `<div class="tour-top"><span>Step ${at + 1} of ${steps.length}</span><button type="button" data-tg="close">Close</button></div>
      <h3>${step.title}</h3><p>${step.text}</p>${foot}`;
    card.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.tg === 'close') stop();
      else if (b.dataset.tg === 'back') go(at - 1);
      else if (b.dataset.tg === 'next') go(at + 1);
      else if (b.dataset.tgBtn != null) { const run = step.buttons[+b.dataset.tgBtn]?.run; stop(); if (run) run(); }
    });
    document.body.appendChild(card);
    place();
  }

  // Ring around the target; card below it, else above it, else in the bottom corner (big targets, or none on screen).
  function place() {
    if (!card) return;
    const target = findTarget(steps[at]);
    const r = target ? target.getBoundingClientRect() : null;
    if (r && !ring) { ring = document.createElement('div'); ring.className = 'tour-ring tg-ring'; document.body.insertBefore(ring, card); }
    if (!r && ring) { ring.remove(); ring = null; }
    if (r) Object.assign(ring.style, { left: (r.left - 6) + 'px', top: (r.top - 6) + 'px', width: (r.width + 12) + 'px', height: (r.height + 12) + 'px' });
    const cw = card.offsetWidth, ch = card.offsetHeight, W = innerWidth, H = innerHeight;
    let left = W - cw - 20, top = H - ch - 20;
    if (r && !(r.width > W * 0.7 && r.height > H * 0.6)) {
      const below = r.bottom + 14, above = r.top - ch - 14;
      if (below + ch < H - 12 || above >= 12) {
        left = Math.min(Math.max(12, r.left + r.width / 2 - cw / 2), W - cw - 12);
        top = below + ch < H - 12 ? below : above;
      }
    }
    card.style.left = left + 'px'; card.style.top = top + 'px';
  }

  // Pages re-render under the card (homework refreshes, tab switches), so keep finding the target.
  function poll() {
    const step = steps[at]; if (!step) return;
    if (step.done) { let ok = false; try { ok = step.done(); } catch { } if (ok) { go(at + 1); return; } }
    place();
  }

  function start(list, opts = {}) {
    stop();
    // The Present-screen tour uses the same look; only one card at a time.
    if (typeof P !== 'undefined' && P && P.tour != null && typeof endTour === 'function') endTour(true);
    steps = (list || []).filter(Boolean); onEnd = opts.onEnd || null;
    if (!steps.length) return;
    timer = setInterval(poll, 400);
    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, true);
    go(0);
  }

  window.TOUR_GUIDE = { start, stop, next: () => go(at + 1), active: () => at >= 0, step: () => at };
})();
