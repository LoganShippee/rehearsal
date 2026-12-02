'use strict';
/* Click-to-place staff (teacher). WS.staffEdit(host, notation, onChange) shows an empty staff the teacher fills
   by clicking: a click on a line or space adds a note there, a click on a note picks it, and a second click on a
   picked note moves it. Keys work like MuseScore: 3–7 set the length (16th … whole), A–G add a note by name,
   ↑ ↓ move the picked note, ← → pick the next one, . dots it, R makes a rest, Delete removes, ⌘Z undoes.
   onChange(notation) gets the edited copy after every change. */
var WS = globalThis.WS || (globalThis.WS = {});

WS.staffEdit = (() => {
  const MAX = 32;                                                   // notes per question (the server keeps 32)
  const LENS = [['16', '16th', '3'], ['8', '8th', '4'], ['q', 'Quarter', '5'], ['h', 'Half', '6'], ['w', 'Whole', '7']];
  const KEY_LEN = { 1: '16', 2: '16', 3: '16', 4: '8', 5: 'q', 6: 'h', 7: 'w', 8: 'w' };
  const TOP = { treble: 5 * 7 + 3, bass: 3 * 7 + 5, alto: 4 * 7 + 4, tenor: 4 * 7 + 2 };   // the top line's note (F5, A3, G4, E4)
  const LOW = 2 * 7, HIGH = 7 * 7;                                   // C2 … C7
  const MID = { treble: { l: 'B', acc: 0, oct: 4 }, bass: { l: 'D', acc: 0, oct: 3 }, alto: { l: 'C', acc: 0, oct: 4 }, tenor: { l: 'A', acc: 0, oct: 3 } };
  const KEYS = [['', 'No key signature'], ...WS.MAJOR_KEYS.map(k => [k, WS.show(k) + ' major'])];
  const TIMES = [['', 'No time signature'], ['2/4', '2/4'], ['3/4', '3/4'], ['4/4', '4/4'], ['6/8', '6/8'], ['2/2', '2/2']];
  const dia = n => n.oct * 7 + WS.LETTERS.indexOf(n.l);
  const natural = d => ({ l: WS.LETTERS[((d % 7) + 7) % 7], acc: 0, oct: Math.floor(d / 7) });
  const opt = (list, v) => list.map(c => `<option value="${c[0]}" ${String(c[0]) === String(v || '') ? 'selected' : ''}>${WS.esc(c[1])}</option>`).join('');

  return (host, start, onChange) => {
    const nt = JSON.parse(JSON.stringify(start || {}));
    delete nt.rhythm;   // a kept rhythm question goes back to five lines to edit, so notes can be placed by pitch
    // A placed note follows the key signature (F in D major is F♯), so it draws with no extra sign.
    const fromDia = d => { const n = natural(d); n.acc = WS.keyAcc(nt.keySig, n.l); return n; };
    nt.clef = nt.clef || 'treble'; nt.notes = nt.notes || []; nt.durs = nt.durs || nt.notes.map(() => 'w');
    let sel = nt.notes.length ? nt.notes.length - 1 : -1, len = 'q', layout = null;
    const undo = [];

    host.classList.add('se');
    host.innerHTML = `
      <div class="se-bar">
        <select data-k="clef" aria-label="Clef">${opt([['treble', 'Treble clef'], ['bass', 'Bass clef'], ['alto', 'Alto clef'], ['tenor', 'Tenor clef']], nt.clef)}</select>
        <select data-k="keySig" aria-label="Key signature">${opt(KEYS, nt.keySig)}</select>
        <select data-k="time" aria-label="Time signature">${opt(TIMES, nt.time)}</select>
      </div>
      <div class="se-bar">
        <span class="se-grp" role="group" aria-label="Note length">${LENS.map(l => `<button type="button" class="se-b" data-len="${l[0]}" title="${l[1]} (key ${l[2]})">${l[1]}</button>`).join('')}</span>
        <button type="button" class="se-b" data-do="dot" title="Dot (key .)">Dot</button>
        <button type="button" class="se-b" data-do="rest" title="Rest (key R)">Rest</button>
        <span class="se-grp" role="group" aria-label="Sharp or flat"><button type="button" class="se-b" data-acc="-1" title="Flat">♭</button><button type="button" class="se-b" data-acc="0" title="Natural">♮</button><button type="button" class="se-b" data-acc="1" title="Sharp">♯</button></span>
        <button type="button" class="se-b" data-do="del" title="Delete (Delete key)">Delete</button>
        <button type="button" class="se-b" data-do="undo" title="Undo (⌘Z)">Undo</button>
      </div>
      <div class="se-staff ws-staff" tabindex="0" aria-label="Staff. Click a line or space to add a note."></div>
      <div class="wb-hint se-hint">Click the staff to add a note. Click a note to pick it, click again to move it. Shift-click adds to a chord.
        Keys: 3–7 note length, A–G add a note, ↑ ↓ move, . dot, R rest, Delete remove.</div>`;
    const staff = host.querySelector('.se-staff');

    const changed = () => { draw(); onChange(JSON.parse(JSON.stringify(nt))); };
    const keep = () => { undo.push(JSON.stringify({ nt, sel })); if (undo.length > 50) undo.shift(); };
    function draw() {
      const w = Math.min(640, (staff.clientWidth || 640) - 14);
      layout = WS.draw(staff, nt, { width: w, selected: sel, minWidth: w - 8 });
      host.querySelectorAll('[data-len]').forEach(b => b.classList.toggle('on', b.dataset.len === len));
      const d = nt.durs[sel] || '';
      host.querySelector('[data-do="dot"]').classList.toggle('on', d.includes('d'));
      host.querySelector('[data-do="rest"]').classList.toggle('on', d.includes('r'));
    }

    // The note under a point on the staff: which staff row, which line or space, and where in the music.
    function hit(e) {
      const svg = staff.querySelector('svg'); if (!svg || !layout) return null;
      const box = svg.getBoundingClientRect(), k = (svg.viewBox.baseVal && svg.viewBox.baseVal.width ? svg.viewBox.baseVal.width : box.width) / box.width;
      const x = (e.clientX - box.left) * k, y = (e.clientY - box.top) * k;
      let st = layout.staves[0];                                       // the staff row nearest the click
      layout.staves.forEach(s => { if (Math.abs(y - (s.top + 2 * s.gap)) < Math.abs(y - (st.top + 2 * st.gap))) st = s; });
      const row = st.row, d = Math.max(LOW, Math.min(HIGH, TOP[nt.clef] - Math.round((y - st.top) / (st.gap / 2))));
      let near = -1, at = 0;
      layout.notes.forEach((n, i) => {
        if (!n || layout.staves[n.staff].row !== row) { if (n && layout.staves[n.staff].row < row) at = i + 1; return; }
        if (Math.abs(n.x - x) < 14) near = i;
        if (n.x < x) at = i + 1;
      });
      return { d, near, at, st, x, svg };
    }

    // A faint notehead (with ledger lines and its name) where a click would put the note.
    const SVGNS = 'http://www.w3.org/2000/svg';
    const ghostOff = () => staff.querySelector('.se-ghost')?.remove();
    staff.addEventListener('pointermove', e => {
      ghostOff();
      const h = hit(e); if (!h) return;
      const { st, d, x } = h, y = st.top + (TOP[nt.clef] - d) * st.gap / 2, g = document.createElementNS(SVGNS, 'g');
      g.setAttribute('class', 'se-ghost'); g.setAttribute('pointer-events', 'none');
      const el = (tag, a) => { const n = document.createElementNS(SVGNS, tag); Object.keys(a).forEach(k => n.setAttribute(k, a[k])); g.appendChild(n); return n; };
      // Ledger lines above or below the staff, at every line between the staff and the note.
      for (let s = TOP[nt.clef] + 2; s <= d; s += 2) { const ly = st.top + (TOP[nt.clef] - s) * st.gap / 2; el('line', { x1: x - 10, x2: x + 10, y1: ly, y2: ly, stroke: '#3b6cf6', 'stroke-width': 1.2, opacity: 0.6 }); }
      for (let s = TOP[nt.clef] - 10; s >= d; s -= 2) { const ly = st.top + (TOP[nt.clef] - s) * st.gap / 2; el('line', { x1: x - 10, x2: x + 10, y1: ly, y2: ly, stroke: '#3b6cf6', 'stroke-width': 1.2, opacity: 0.6 }); }
      el('ellipse', { cx: x, cy: y, rx: 6, ry: 4.3, transform: `rotate(-20 ${x} ${y})`, fill: '#3b6cf6', opacity: 0.45 });
      const n = fromDia(d), label = el('text', { x: x + 11, y: y + 4, 'font-size': 11, 'font-family': 'sans-serif', fill: '#3b6cf6' });
      label.textContent = WS.show(WS.name(n)) + n.oct;
      h.svg.appendChild(g);
    });
    staff.addEventListener('pointerleave', ghostOff);

    staff.addEventListener('click', e => {
      const h = hit(e); if (!h) return;
      staff.focus({ preventScroll: true });
      keep();
      if (h.near >= 0 && e.shiftKey && !nt.durs[h.near].includes('r')) {            // shift-click: stack a chord note
        const g = nt.notes[h.near];
        if (g.length < 6 && !g.some(n => dia(n) === h.d)) { g.push(fromDia(h.d)); g.sort((a, b) => dia(a) - dia(b)); }
        sel = h.near;
      } else if (h.near >= 0 && h.near !== sel) { undo.pop(); sel = h.near; draw(); return; }
      else if (h.near >= 0) { nt.notes[sel] = [fromDia(h.d)]; nt.durs[sel] = nt.durs[sel].replace('r', ''); }
      else {
        if (nt.notes.length >= MAX) { undo.pop(); return; }
        nt.notes.splice(h.at, 0, [fromDia(h.d)]); nt.durs.splice(h.at, 0, len); sel = h.at;
      }
      changed();
    });

    // Add a note by letter name, in the octave closest to the note before it.
    function addLetter(L) {
      if (nt.notes.length >= MAX) return;
      const prev = nt.notes[sel] ? nt.notes[sel][0] : MID[nt.clef], p = dia(prev), base = WS.LETTERS.indexOf(L);
      let best = null;
      for (let o = 1; o <= 7; o++) { const d = o * 7 + base; if (best === null || Math.abs(d - p) < Math.abs(best - p)) best = d; }
      keep(); const at = sel + 1;
      nt.notes.splice(at, 0, [fromDia(Math.max(LOW, Math.min(HIGH, best)))]); nt.durs.splice(at, 0, len); sel = at; changed();
    }
    // A new length applies to the picked note too (its dot is dropped, since a dotted 16th isn't offered).
    const setLen = l => { len = l; if (sel >= 0) { keep(); nt.durs[sel] = l + (nt.durs[sel].includes('r') ? 'r' : ''); changed(); } else draw(); };
    const toggle = c => {
      if (sel < 0) return; keep();
      const d = nt.durs[sel], m = /^(w|h|q|8|16)/.exec(d)[1];
      let dot = d.includes('d'), rest = d.includes('r');
      if (c === 'd') dot = !dot && m !== '16'; else rest = !rest;
      nt.durs[sel] = m + (dot ? 'd' : '') + (rest ? 'r' : '');
      if (rest) nt.notes[sel] = [MID[nt.clef]];
      changed();
    };
    const move = step => {
      if (sel < 0 || nt.durs[sel].includes('r')) return; keep();
      nt.notes[sel] = nt.notes[sel].map(n => {
        const custom = n.acc !== WS.keyAcc(nt.keySig, n.l);
        const next = fromDia(Math.max(LOW, Math.min(HIGH, dia(n) + step)));
        if (custom) next.acc = n.acc;
        return next;
      });
      changed();
    };
    const del = () => {
      if (sel < 0) return; keep();
      nt.notes.splice(sel, 1); nt.durs.splice(sel, 1); sel = Math.min(sel, nt.notes.length - 1); changed();
    };
    const back = () => { const u = undo.pop(); if (!u) return; const s = JSON.parse(u); Object.keys(nt).forEach(k => delete nt[k]); Object.assign(nt, s.nt); sel = s.sel; changed(); };

    host.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || !host.contains(b)) return;
      if (b.dataset.len) setLen(b.dataset.len);
      else if (b.dataset.acc !== undefined && sel >= 0 && !nt.durs[sel].includes('r')) { keep(); nt.notes[sel].forEach(n => { n.acc = Number(b.dataset.acc); }); changed(); }
      else if (b.dataset.do === 'dot') toggle('d');
      else if (b.dataset.do === 'rest') toggle('r');
      else if (b.dataset.do === 'del') del();
      else if (b.dataset.do === 'undo') back();
    });
    host.addEventListener('change', e => {
      const k = e.target.dataset.k; if (!k) return;
      keep();
      if (e.target.value) nt[k] = e.target.value; else delete nt[k];
      if (k === 'clef') nt.notes = nt.notes.map((g, i) => nt.durs[i].includes('r') ? [MID[nt.clef]] : g);
      changed();
    });
    staff.addEventListener('keydown', e => {
      const k = e.key;
      if ((e.metaKey || e.ctrlKey) && k.toLowerCase() === 'z') back();
      else if (e.metaKey || e.ctrlKey || e.altKey) return;
      else if (KEY_LEN[k]) setLen(KEY_LEN[k]);
      else if (/^[a-g]$/i.test(k)) addLetter(k.toUpperCase());
      else if (k === 'ArrowUp' || k === 'ArrowDown') move(k === 'ArrowUp' ? 1 : -1);
      else if (k === 'ArrowLeft' || k === 'ArrowRight') { if (nt.notes.length) { sel = Math.max(0, Math.min(nt.notes.length - 1, sel + (k === 'ArrowLeft' ? -1 : 1))); draw(); } }
      else if (k === '.') toggle('d');
      else if (k === 'r' || k === 'R' || k === '0') toggle('r');
      else if (k === 'Backspace' || k === 'Delete') del();
      else return;
      e.preventDefault();
    });

    draw();
    return { notation: () => JSON.parse(JSON.stringify(nt)) };
  };
})();
