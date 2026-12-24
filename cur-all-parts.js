'use strict';
/* All parts: every instrument's (or voice's) music for one curriculum assignment, in one window.
   Opened from the assign drawer's Exercise preview (hw-teacher-drawer.js), loaded on first use.
   The drawer hands over each part's ready-made view and its own draw function, so what shows here
   is exactly what that part's students will see. Band parts get Octave ↓/↑ buttons (onOctave). */
window.CUR_ALL_PARTS = (() => {
  const ID = 'cur-all-parts';
  const escH = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  const midiName = m => NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
  // "bb/4" -> "B♭4"
  const vexName = k => { const [n, o] = String(k).split('/'); return n[0].toUpperCase() + n.slice(1).replace(/bb/, '𝄫').replace(/b/, '♭').replace(/##/, '𝄪').replace(/#/, '♯') + o; };

  // The first written note, and the pitch it sounds, so a part an octave off stands out.
  function startLine(view) {
    if (!view || view.mode !== 'solfege' || typeof srSpell !== 'function') return '';
    const o = view.solfege || {};
    const first = view.ex?.solfege?.pitches?.[0] ?? 0;
    const n = srSpell(o.key || 'C', o.scale || 'major', first, o.clef || 'treble', o.octaveShift || 0);
    const sounds = n.midi + (Number(o.trans) || 0);
    return `Starts on ${vexName(n.key)}${sounds !== n.midi ? ` · sounds ${midiName(sounds)}` : ''}`;
  }

  function close() {
    document.getElementById(ID)?.remove();
    window.removeEventListener('keydown', onKey, true);
  }
  // On window, capture: runs before the drawer's own Escape (on document), so Escape closes only this.
  function onKey(e) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    close();
  }

  // One part's heading (name, transposition, start note, octave buttons) and an empty staff.
  function sectionHTML(p, i) {
    return `<section data-ap-s="${i}">
        <div class="row" style="margin-bottom:6px;gap:8px;flex-wrap:wrap;align-items:center"><strong>${escH(p.label)}</strong>
          <span class="small muted">${escH(p.adapted?.badge?.replace(/^[^·]*·\s*/, '') || '')}</span>
          <span class="small" style="margin-left:auto">${escH(startLine(p.view))}</span>
          ${p.octaveHTML || ''}</div>
        <div class="sr-staff hwt-sr-preview-staff" data-ap-i="${i}"></div>
      </section>`;
  }

  function open({ title, parts, draw, onOctave }) {
    close();
    const el = document.createElement('div');
    el.id = ID;
    el.className = 'hwt-modal-backdrop';
    el.innerHTML = `<div class="hwt-modal" role="dialog" aria-modal="true" aria-label="All parts">
        <div class="hwt-modal-head">
          <h3>All parts <span class="small muted">· ${escH(title)}</span></h3>
          <button type="button" class="iconbtn" data-ap-close title="Close" aria-label="Close">✕</button>
        </div>
        <div class="hwt-modal-body">${parts.map(sectionHTML).join('')}</div>
      </div>`;
    el.addEventListener('click', e => {
      if (e.target === el || e.target.closest('[data-ap-close]')) { close(); return; }
      const ob = e.target.closest('[data-ap-oct]');
      const sec = ob?.closest('[data-ap-s]');
      if (!ob || !sec || typeof onOctave !== 'function') return;
      const i = Number(sec.dataset.apS);
      const p = onOctave(i, Number(ob.dataset.apOct) || 0);
      if (!p) return;
      parts[i] = p;
      sec.outerHTML = sectionHTML(p, i);
      const staff = el.querySelector(`[data-ap-i="${i}"]`);
      if (staff && p.view) draw(staff, p.view);
      // Keep keyboard focus on the same button after the row is rebuilt.
      el.querySelector(`[data-ap-s="${i}"] [data-ap-oct="${ob.dataset.apOct}"]:not([disabled])`)?.focus();
    });
    document.body.appendChild(el);
    window.addEventListener('keydown', onKey, true);
    el.querySelector('[data-ap-close]')?.focus();
    // One staff per frame keeps a slow Chromebook responsive while 15+ parts draw.
    let i = 0;
    const next = () => {
      if (!el.isConnected || i >= parts.length) return;
      const staff = el.querySelector(`[data-ap-i="${i}"]`);
      if (staff && parts[i].view) draw(staff, parts[i].view);
      i++;
      requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
  }

  return { open, close };
})();
