'use strict';
/* Step-by-step coach card for the Homework and classroom guides.
   Looks like the Present-screen tour (.tour-ring / .tour-card in styles.css) but never blocks the page, so the
   teacher can press the real buttons. The card follows what is on screen: when a window opens over the thing it
   points at, the step can point at that window instead and say something else.
   Step fields (any of title, text, note, target can be a function of the step's own state object `st`,
   which starts empty each time the step is shown):
     title, text, note     trusted HTML; note is a smaller second line
     target                selector, element, array of elements (one ring around all), or a function returning one
     open(st)              runs when the step is shown (open the right page)
     update(st)            runs on every check, to notice things (a window opened and closed)
     watch(e, st)          sees every click on the page
     done(st)              true = this step's job is done: it moves on by itself, and is passed over when already true
     skip()                true = pass over this step (checked when arriving)
     section, page         a name shown at the top ("Students · 2 of 3"); page: true adds "page 4 of 6" and Skip this page
     nextLabel             the Next button's word ("Skip" on a step that waits for the teacher)
     buttons               [{ label, primary, run }] in place of Back/Next (used on the last step) */
(function () {
  let steps = [], at = -1, st = {}, timer = 0, card = null, ring = null, onEnd = null, sig = '', scrolledTo = null;

  const val = (v, ...args) => typeof v === 'function' ? v(...args) : v;
  const shown = el => !!(el && el.isConnected && el.offsetWidth > 0 && el.offsetHeight > 0);
  // Something else (a window or popup) sits on top of it. The card and ring don't count; off screen isn't covered.
  function covered(el) {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + Math.min(r.height / 2, 20);
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
    const hit = document.elementFromPoint(x, y);
    if (!hit || el.contains(hit) || hit.contains(el)) return false;
    return !(card && card.contains(hit)) && !(ring && ring.contains(hit));
  }
  function findTargets(step) {
    if (!step || !step.target) return [];
    let t = null;
    try { t = typeof step.target === 'string' ? document.querySelector(step.target) : val(step.target, st); } catch { }
    if (typeof t === 'string') t = document.querySelector(t);
    return (Array.isArray(t) ? t : [t]).filter(el => shown(el) && !covered(el));
  }
  const truthy = fn => { try { return !!(fn && fn(st)); } catch { return false; } };

  function clear() {
    card?.remove(); ring?.remove();
    card = ring = null; sig = '';
  }

  function stop() {
    if (at < 0) return;
    clearInterval(timer); timer = 0;
    window.removeEventListener('resize', place);
    document.removeEventListener('scroll', place, true);
    document.removeEventListener('click', onDocClick, true);
    clear();
    at = -1; steps = []; st = {};
    const cb = onEnd; onEnd = null;
    if (cb) try { cb(); } catch { }
  }

  // Move to step i, passing over steps that are already done or don't apply, in the direction of travel.
  // Going back past the first step that applies stays put.
  function go(i, dir = 1) {
    const passOver = s => { try { return !!((s.skip && s.skip()) || (s.done && s.done({}))); } catch { return false; } };
    while (i >= 0 && i < steps.length && passOver(steps[i])) i += dir;
    if (i >= steps.length) { stop(); return; }
    if (i < 0) { if (dir < 0) return; stop(); return; }
    at = i; st = {}; scrolledTo = null;
    const step = steps[i];
    if (step.open) try { step.open(st); } catch { }
    paint();
  }

  // Where this step sits: "Students · 2 of 3 · page 4 of 6", or "Step 3 of 9" when it has no section.
  function label(step) {
    if (!step.section) {
      const plain = steps.filter(s => !s.section && !s.buttons);
      return plain.includes(step) ? `Step ${plain.indexOf(step) + 1} of ${plain.length}` : '';
    }
    const same = steps.filter(s => s.section === step.section);
    let text = `${step.section}${same.length > 1 ? ` · ${same.indexOf(step) + 1} of ${same.length}` : ''}`;
    if (step.page) {
      const pages = [...new Set(steps.filter(s => s.page).map(s => s.section))];
      text += ` · page ${pages.indexOf(step.section) + 1} of ${pages.length}`;
    }
    return text;
  }

  function content(step) {
    let t = '', x = '', n = '';
    try { t = val(step.title, st) || ''; x = val(step.text, st) || ''; n = val(step.note, st) || ''; } catch { }
    return { t, x, n };
  }

  function paint() {
    clear();
    const step = steps[at]; if (!step) return;
    const { t, x, n } = content(step);
    const last = at === steps.length - 1;
    card = document.createElement('div');
    card.className = 'tour-card tg-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', t.replace(/<[^>]+>/g, ''));
    const foot = step.buttons
      ? `<div class="tour-foot" style="justify-content:flex-end">${step.buttons.map((b, k) => `<button type="button" data-tg-btn="${k}" class="${b.primary ? 'primary' : ''}">${b.label}</button>`).join('')}</div>`
      : `<div class="tour-foot"><button type="button" data-tg="back" ${at === 0 ? 'disabled' : ''}>Back</button>
          ${step.section ? '<span style="margin:0 auto"></span>' : `<div class="tour-dots">${steps.map((_, k) => `<i class="${k === at ? 'on' : ''}"></i>`).join('')}</div>`}
          ${step.page ? '<button type="button" data-tg="skip-page">Skip this page</button>' : ''}
          <button type="button" class="primary" data-tg="next">${step.nextLabel || (last ? 'Done' : 'Next')}</button></div>`;
    card.innerHTML = `<div class="tour-top"><span>${label(step)}</span><button type="button" data-tg="close">Close</button></div>
      <h3>${t}</h3><p>${x}</p>${n ? `<p class="small">${n}</p>` : ''}${foot}`;
    card.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.tg === 'close') stop();
      else if (b.dataset.tg === 'back') go(at - 1, -1);
      else if (b.dataset.tg === 'next') go(at + 1);
      else if (b.dataset.tg === 'skip-page') {
        let i = at; while (i < steps.length && steps[i].section === step.section) i++;
        go(i);
      }
      else if (b.dataset.tgBtn != null) { const run = step.buttons[+b.dataset.tgBtn]?.run; stop(); if (run) run(); }
    });
    sig = t + x + n;
    document.body.appendChild(card);
    place();
  }

  // Ring around the target(s). The card goes below, else above, else beside it, else in the corner away from it.
  function place() {
    if (!card) return;
    const els = findTargets(steps[at]);
    let r = null;
    for (const el of els) {
      const b = el.getBoundingClientRect();
      r = r ? { left: Math.min(r.left, b.left), top: Math.min(r.top, b.top), right: Math.max(r.right, b.right), bottom: Math.max(r.bottom, b.bottom) } : { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
    }
    if (r) { r.width = r.right - r.left; r.height = r.bottom - r.top; }
    const W = innerWidth, H = innerHeight;
    // Bring a target that is off screen into view, once per target.
    if (r && els[0] !== scrolledTo && (r.top < 0 || r.bottom > H)) {
      scrolledTo = els[0];
      els[0].scrollIntoView({ block: r.height > H * 0.6 ? 'start' : 'center', behavior: 'smooth' });
    }
    if (r && !ring) { ring = document.createElement('div'); ring.className = 'tour-ring tg-ring'; document.body.insertBefore(ring, card); }
    if (!r && ring) { ring.remove(); ring = null; }
    if (r) Object.assign(ring.style, { left: (r.left - 6) + 'px', top: (r.top - 6) + 'px', width: (r.width + 12) + 'px', height: (r.height + 12) + 'px' });
    const cw = card.offsetWidth, ch = card.offsetHeight;
    let left = W - cw - 20, top = H - ch - 20;
    const clampX = v => Math.min(Math.max(12, v), W - cw - 12), clampY = v => Math.min(Math.max(12, v), H - ch - 12);
    if (r && !(r.width > W * 0.7 && r.height > H * 0.6)) {
      const below = r.bottom + 14, above = r.top - ch - 14;
      if (below + ch < H - 12) { left = clampX(r.left + r.width / 2 - cw / 2); top = below; }
      else if (above >= 12) { left = clampX(r.left + r.width / 2 - cw / 2); top = above; }
      else if (r.left - cw - 14 >= 12) { left = r.left - cw - 14; top = clampY(r.top + r.height / 2 - ch / 2); }
      else if (r.right + 14 + cw <= W - 12) { left = r.right + 14; top = clampY(r.top + r.height / 2 - ch / 2); }
      else if (r.left + r.width / 2 > W / 2) left = 20;
    }
    card.style.left = left + 'px'; card.style.top = top + 'px';
  }

  // Pages re-render under the card (homework refreshes, tab switches, windows opening), so keep checking.
  function poll() {
    const step = steps[at]; if (!step) return;
    if (step.update) try { step.update(st); } catch { }
    if (truthy(step.done)) { go(at + 1); return; }
    const { t, x, n } = content(step);
    if (t + x + n !== sig) { paint(); return; }
    place();
  }

  function onDocClick(e) {
    const step = steps[at];
    if (!step?.watch || (card && card.contains(e.target))) return;
    try { step.watch(e, st); } catch { }
    setTimeout(poll, 60);   // follow a window that just opened without waiting for the next check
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
    document.addEventListener('click', onDocClick, true);
    at = 0;   // so stop() works if every step is passed over
    go(0);
  }

  window.TOUR_GUIDE = { start, stop, next: () => go(at + 1), active: () => at >= 0, step: () => at };
})();
