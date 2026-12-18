'use strict';
/* Click-to-place staff (teacher). WS.staffEdit(host, notation, onChange) shows an empty staff the teacher fills
   by clicking: a click on a line or space adds a note there, a click on a note picks it, and a second click on a
   picked note moves it. Keys work like MuseScore: 3–7 set the length (16th … whole), A–G add a note by name,
   ↑ ↓ move the picked note, ← → pick the next one, . dots it, R makes a rest, Delete removes, ⌘Z undoes.
   onChange(notation) gets the edited copy after every change. */
var WS = globalThis.WS || (globalThis.WS = {});

WS.staffEdit = (() => {
  const MAX = 32;                                                   // notes per question (the server keeps 32)
  const LENS = [['16', '16th', '3'], ['8', '8th', '4'], ['q', 'Qtr', '5'], ['h', 'Half', '6'], ['w', 'Whole', '7']];
  const KEY_LEN = { 1: '16', 2: '16', 3: '16', 4: '8', 5: 'q', 6: 'h', 7: 'w', 8: 'w' };
  const TOP = { treble: 5 * 7 + 3, bass: 3 * 7 + 5, alto: 4 * 7 + 4, tenor: 4 * 7 + 2 };   // the top line's note (F5, A3, G4, E4)
  const LOW = 2 * 7, HIGH = 7 * 7;                                   // C2 … C7
  const B4 = () => ({ l: 'B', acc: 0, oct: 4 });
  const MID = { treble: { l: 'B', acc: 0, oct: 4 }, bass: { l: 'D', acc: 0, oct: 3 }, alto: { l: 'C', acc: 0, oct: 4 }, tenor: { l: 'A', acc: 0, oct: 3 } };
  const KEYS = [['', 'No key signature'], ...WS.MAJOR_KEYS.map(k => [k, WS.show(k) + ' major'])];
  const TIMES = [['', 'No time signature'], ['2/4', '2/4'], ['3/4', '3/4'], ['4/4', '4/4'], ['5/4', '5/4'], ['6/8', '6/8'], ['3/8', '3/8'], ['9/8', '9/8'], ['12/8', '12/8'], ['2/2', '2/2']];
  const ARTS = [['', 'Mark…'], ['a.', '• Staccato'], ['a>', '> Accent'], ['a-', '— Tenuto'], ['a@a', '𝄐 Fermata']];
  const dia = n => n.oct * 7 + WS.LETTERS.indexOf(n.l);
  const natural = d => ({ l: WS.LETTERS[((d % 7) + 7) % 7], acc: 0, oct: Math.floor(d / 7) });
  const opt = (list, v) => list.map(c => `<option value="${c[0]}" ${String(c[0]) === String(v || '') ? 'selected' : ''}>${WS.esc(c[1])}</option>`).join('');
  const cleanMarks = (arr, limit) => [...new Set((arr || []).filter(i => Number.isInteger(i) && i >= 0 && i < limit))].sort((a, b) => a - b);

  return (host, start, onChange) => {
    const nt = JSON.parse(JSON.stringify(start || {}));
    const fromDia = d => { const n = natural(d); n.acc = nt.rhythm ? 0 : WS.keyAcc(nt.keySig, n.l); return n; };
    nt.clef = nt.clef || 'treble'; nt.notes = nt.notes || []; nt.durs = nt.durs || nt.notes.map(() => 'w');
    let sel = nt.notes.length ? nt.notes.length - 1 : -1;
    let selNote = sel >= 0 && !nt.rhythm && nt.notes[sel].length > 1 ? 0 : -1;
    let len = 'q', layout = null;
    const undo = [];

    host.classList.add('se');
    host.innerHTML = `
      <div class="se-bar se-bar-compact">
        <span class="se-grp" role="group" aria-label="Note length">${LENS.map(l => `<button type="button" class="se-b" data-len="${l[0]}" title="${l[1]} (key ${l[2]})">${l[1]}</button>`).join('')}</span>
        <span class="se-grp" role="group" aria-label="Dot or rest"><button type="button" class="se-b" data-do="dot" title="Dot (key .)">.</button><button type="button" class="se-b" data-do="rest" title="Rest (key R)">Rest</button></span>
        <span class="se-grp" data-acc-grp role="group" aria-label="Sharp or flat"><button type="button" class="se-b" data-acc="-1" title="Flat">♭</button><button type="button" class="se-b" data-acc="0" title="Natural">♮</button><button type="button" class="se-b" data-acc="1" title="Sharp">♯</button></span>
        <select data-k="clef" aria-label="Clef">${opt([['treble', 'Treble'], ['bass', 'Bass'], ['alto', 'Alto'], ['tenor', 'Tenor'], ['rhythm', 'Rhythm']], nt.rhythm ? 'rhythm' : nt.clef)}</select>
        <select data-k="keySig" aria-label="Key signature">${opt(KEYS, nt.keySig)}</select>
        <select data-k="time" aria-label="Time signature">${opt(TIMES, nt.time)}</select>
        <span class="se-grp" role="group" aria-label="Ties, slurs and articulations"><button type="button" class="se-b" data-do="tie" title="Tie to next note">Tie</button><button type="button" class="se-b" data-do="slur" title="Slur to next note">Slur</button></span>
        <select class="se-mark" data-do="art" aria-label="Articulation">${opt(ARTS, '')}</select>
        <span class="se-grp" role="group" aria-label="Edit actions"><button type="button" class="se-b" data-do="del" title="Delete (Delete key)">⌫</button><button type="button" class="se-b" data-do="undo" title="Undo (⌘Z)">↶</button><button type="button" class="se-b" data-do="help" title="Keyboard shortcuts" aria-expanded="false">?</button></span>
        <span class="se-meter" data-meter hidden></span>
      </div>
      <div class="wb-hint se-help-pop" hidden>Click staff to add a note. Shift-click to stack a chord. Keys: A–G note · 3–7 length · ↑ ↓ move · . dot · R rest · Delete</div>
      <div class="se-chord" data-chord hidden></div>
      <div class="se-staff ws-staff" tabindex="0" aria-label="Staff. Click a line or space to add a note."></div>`;
    const staff = host.querySelector('.se-staff');

    const isRest = i => i < 0 || !nt.durs[i] || nt.durs[i].includes('r');
    const changed = () => { draw(); onChange(JSON.parse(JSON.stringify(nt))); };
    const keep = () => { undo.push(JSON.stringify({ nt, sel, selNote })); if (undo.length > 50) undo.shift(); };

    // Live beat counter per bar in the bottom number's unit ("Bar 1: 4/4 ✓", "Bar 2: 2.5/4").
    function updateMeter() {
      const el = host.querySelector('[data-meter]');
      const m = /^(\d+)\/(\d+)$/.exec(nt.time || '');
      if (!m) { el.hidden = true; return; }
      const top = Number(m[1]), unit = 4 / Number(m[2]);
      let bar = 1, used = 0;
      nt.durs.forEach(d => {
        if (used >= top - 1e-6) { bar++; used = 0; }
        used += WS.durBeats(d) / unit;
      });
      const fmt = v => String(Math.round(v * 100) / 100);
      el.hidden = false;
      el.className = 'se-meter ' + (Math.abs(used - top) < 1e-4 ? 'ok' : used > top + 1e-4 ? 'over' : 'warn');
      el.textContent = Math.abs(used - top) < 1e-4 ? `Bar ${bar}: ${top}/${top} ✓`
        : used > top + 1e-4 ? `Bar ${bar}: ${fmt(used)}/${top} (over)` : `Bar ${bar}: ${fmt(used)}/${top}`;
    }

    // Contextual chord strip: shown only when a pitched chord is selected.
    function updateChordBar() {
      const box = host.querySelector('[data-chord]');
      const g = sel >= 0 && !nt.rhythm && !isRest(sel) ? nt.notes[sel] : null;
      if (!g || g.length <= 1) { box.hidden = true; box.innerHTML = ''; return; }
      if (selNote >= g.length) selNote = g.length - 1;
      const active = selNote >= 0 ? g[selNote] : null;
      box.hidden = false;
      box.innerHTML = `<span>Chord:</span>` + g.map((n, k) =>
        `<button type="button" class="se-chip${selNote === k ? ' on' : ''}" data-cnote="${k}">${WS.esc(WS.show(WS.name(n)) + n.oct)}</button>`).join('') +
        `<button type="button" class="se-chip${selNote < 0 ? ' on' : ''}" data-cnote="-1">All</button>` +
        (active ? `<button type="button" class="wb-link danger" data-do="del-cnote">Remove ${WS.esc(WS.show(WS.name(active)) + active.oct)}</button>` : '');
    }

    function draw() {
      const gCur = sel >= 0 ? nt.notes[sel] : null;
      if (!gCur || nt.rhythm || isRest(sel) || gCur.length <= 1) selNote = -1;
      else if (selNote >= gCur.length) selNote = gCur.length - 1;

      const w = Math.max(280, Math.min(900, (staff.clientWidth || 640) - 14));
      layout = WS.draw(staff, nt, { width: w, selected: sel, selectedNote: selNote, minWidth: w - 8 });
      host.querySelector('[data-k="clef"]').value = nt.rhythm ? 'rhythm' : (nt.clef || 'treble');
      host.querySelector('[data-k="keySig"]').value = nt.keySig || '';
      host.querySelector('[data-k="time"]').value = nt.time || '';
      host.querySelector('[data-k="keySig"]').hidden = !!nt.rhythm;
      host.querySelector('[data-acc-grp]').hidden = !!nt.rhythm;
      // The length buttons show the picked note's length, and the next note added gets that same length.
      const picked = /^(w|h|q|8|16)/.exec(nt.durs[sel] || '');
      if (picked) len = picked[1];
      host.querySelectorAll('[data-len]').forEach(b => b.classList.toggle('on', b.dataset.len === len));
      const d = nt.durs[sel] || '', restNow = isRest(sel), nextRest = sel < 0 || sel >= nt.notes.length - 1 || isRest(sel + 1);
      host.querySelector('[data-do="rest"]').disabled = sel < 0;
      host.querySelector('[data-do="dot"]').disabled = sel < 0;
      host.querySelector('[data-do="del"]').disabled = sel < 0;
      host.querySelector('[data-do="undo"]').disabled = !undo.length;
      host.querySelector('[data-do="dot"]').classList.toggle('on', d.includes('d'));
      host.querySelector('[data-do="rest"]').classList.toggle('on', d.includes('r'));

      // Accidental active state reflects the active notehead (or single note).
      const targetNote = gCur && !restNow && !nt.rhythm ? (selNote >= 0 ? gCur[selNote] : (gCur.length === 1 ? gCur[0] : null)) : null;
      host.querySelectorAll('[data-acc]').forEach(b => {
        const v = Number(b.dataset.acc);
        const on = !!targetNote && (targetNote.acc === v && (v !== 0 || WS.keyAcc(nt.keySig, targetNote.l) !== 0));
        b.classList.toggle('on', on);
      });

      const tieBtn = host.querySelector('[data-do="tie"]'), slurBtn = host.querySelector('[data-do="slur"]'), artSel = host.querySelector('[data-do="art"]');
      tieBtn.disabled = restNow || nextRest;
      slurBtn.disabled = restNow || nextRest;
      artSel.disabled = restNow;
      tieBtn.classList.toggle('on', !tieBtn.disabled && Array.isArray(nt.ties) && nt.ties.includes(sel));
      slurBtn.classList.toggle('on', !slurBtn.disabled && Array.isArray(nt.slurs) && nt.slurs.includes(sel));
      artSel.value = (!restNow && Array.isArray(nt.arts) && nt.arts[sel]) || '';
      updateMeter();
      updateChordBar();
    }

    // Shift/prune ties, slurs, and articulations when inserting or deleting a column.
    function onInsertCol(at) {
      if (Array.isArray(nt.arts)) nt.arts.splice(at, 0, '');
      // A tie or slur that joined the two notes the new one lands between is no longer between them: drop it.
      ['ties', 'slurs'].forEach(k => {
        if (!Array.isArray(nt[k])) return;
        nt[k] = nt[k].filter(x => x !== at - 1).map(x => x >= at ? x + 1 : x);
        if (!nt[k].length) delete nt[k];
      });
    }
    function clearMarksAt(idx) {
      if (Array.isArray(nt.arts)) { nt.arts[idx] = ''; if (!nt.arts.some(Boolean)) delete nt.arts; }
      ['ties', 'slurs'].forEach(k => {
        if (!Array.isArray(nt[k])) return;
        nt[k] = nt[k].filter(x => x !== idx && x !== idx - 1);
        if (!nt[k].length) delete nt[k];
      });
    }
    function onDeleteCol(at) {
      if (Array.isArray(nt.arts)) { nt.arts.splice(at, 1); if (!nt.arts.some(Boolean)) delete nt.arts; }
      ['ties', 'slurs'].forEach(k => {
        if (!Array.isArray(nt[k])) return;
        nt[k] = cleanMarks(nt[k].filter(x => x !== at && x !== at - 1).map(x => x > at ? x - 1 : x), nt.notes.length - 1);
        if (!nt[k].length) delete nt[k];
      });
    }

    // The note under a point on the staff: which staff row, which line or space, and where in the music.
    function hit(e) {
      const svg = staff.querySelector('svg'); if (!svg || !layout) return null;
      const box = svg.getBoundingClientRect(), k = (svg.viewBox.baseVal && svg.viewBox.baseVal.width ? svg.viewBox.baseVal.width : box.width) / box.width;
      const x = (e.clientX - box.left) * k, y = (e.clientY - box.top) * k;
      let st = layout.staves[0];                                       // the staff row nearest the click
      layout.staves.forEach(s => { if (Math.abs(y - (s.top + 2 * s.gap)) < Math.abs(y - (st.top + 2 * st.gap))) st = s; });
      const row = st.row, d = nt.rhythm ? dia(B4()) : Math.max(LOW, Math.min(HIGH, TOP[nt.clef] - Math.round((y - st.top) / (st.gap / 2))));
      let near = -1, at = 0;
      layout.notes.forEach((n, i) => {
        if (!n || layout.staves[n.staff].row !== row) { if (n && layout.staves[n.staff].row < row) at = i + 1; return; }
        if (Math.abs(n.x - x) < 14) near = i;
        if (n.x < x) at = i + 1;
      });
      return { d, near, at, st, x, svg };
    }
    // Find which notehead inside chord `g` was clicked (within 1 diatonic step).
    function pickChordIndex(g, d) {
      let best = -1, dist = 2;
      g.forEach((n, idx) => { const diff = Math.abs(dia(n) - d); if (diff < dist) { dist = diff; best = idx; } });
      return best;
    }

    // A faint notehead (with ledger lines and its name) where a click would put the note.
    const SVGNS = 'http://www.w3.org/2000/svg';
    const ghostOff = () => staff.querySelector('.se-ghost')?.remove();
    staff.addEventListener('pointermove', e => {
      ghostOff();
      const h = hit(e); if (!h) return;
      const { st, d, x } = h, y = nt.rhythm ? st.top + 2 * st.gap : st.top + (TOP[nt.clef] - d) * st.gap / 2, g = document.createElementNS(SVGNS, 'g');
      g.setAttribute('class', 'se-ghost'); g.setAttribute('pointer-events', 'none');
      const el = (tag, a) => { const n = document.createElementNS(SVGNS, tag); Object.keys(a).forEach(k => n.setAttribute(k, a[k])); g.appendChild(n); return n; };
      if (!nt.rhythm) {
        for (let s = TOP[nt.clef] + 2; s <= d; s += 2) { const ly = st.top + (TOP[nt.clef] - s) * st.gap / 2; el('line', { x1: x - 10, x2: x + 10, y1: ly, y2: ly, stroke: '#3b6cf6', 'stroke-width': 1.2, opacity: 0.6 }); }
        for (let s = TOP[nt.clef] - 10; s >= d; s -= 2) { const ly = st.top + (TOP[nt.clef] - s) * st.gap / 2; el('line', { x1: x - 10, x2: x + 10, y1: ly, y2: ly, stroke: '#3b6cf6', 'stroke-width': 1.2, opacity: 0.6 }); }
      }
      el('ellipse', { cx: x, cy: y, rx: 6, ry: 4.3, transform: `rotate(-20 ${x} ${y})`, fill: '#3b6cf6', opacity: 0.45 });
      if (!nt.rhythm) {
        const n = fromDia(d), label = el('text', { x: x + 11, y: y + 4, 'font-size': 11, 'font-family': 'sans-serif', fill: '#3b6cf6' });
        label.textContent = WS.show(WS.name(n)) + n.oct;
      }
      h.svg.appendChild(g);
    });
    staff.addEventListener('pointerleave', ghostOff);

    staff.addEventListener('click', e => {
      const h = hit(e); if (!h) return;
      staff.focus({ preventScroll: true });
      keep();
      if (h.near >= 0 && e.shiftKey && !nt.rhythm && !isRest(h.near)) {            // shift-click: add/remove chord note
        const g = nt.notes[h.near], exist = g.findIndex(n => dia(n) === h.d);
        if (exist >= 0 && g.length > 1) { g.splice(exist, 1); sel = h.near; selNote = Math.min(exist, g.length - 1); }
        else if (exist < 0 && g.length < 6) { const added = fromDia(h.d); g.push(added); g.sort((a, b) => dia(a) - dia(b)); sel = h.near; selNote = g.indexOf(added); }
        else { undo.pop(); return; }
      } else if (h.near >= 0 && h.near !== sel) {
        undo.pop(); sel = h.near;
        const g = nt.notes[sel], ci = !nt.rhythm && !isRest(sel) && g.length > 1 ? pickChordIndex(g, h.d) : -1;
        selNote = g.length > 1 && !nt.rhythm && !isRest(sel) ? (ci >= 0 ? ci : 0) : -1;
        draw(); return;
      } else if (h.near >= 0) {
        const g = nt.notes[sel];
        if (!nt.rhythm && !isRest(sel) && g.length > 1) {
          const ci = pickChordIndex(g, h.d);
          if (ci >= 0 && ci !== selNote) { undo.pop(); selNote = ci; draw(); return; }
          if (selNote >= 0) {
            const moved = fromDia(h.d);
            if (g.some((n, k) => k !== selNote && dia(n) === h.d)) { undo.pop(); return; }
            g[selNote] = moved; g.sort((a, b) => dia(a) - dia(b)); selNote = g.indexOf(moved);
          } else { nt.notes[sel] = [fromDia(h.d)]; nt.durs[sel] = nt.durs[sel].replace('r', ''); selNote = -1; }
        } else {
          nt.notes[sel] = [nt.rhythm ? B4() : fromDia(h.d)];
          nt.durs[sel] = nt.durs[sel].replace('r', '');
          selNote = -1;
        }
      } else {
        if (nt.notes.length >= MAX) { undo.pop(); return; }
        nt.notes.splice(h.at, 0, [nt.rhythm ? B4() : fromDia(h.d)]);
        nt.durs.splice(h.at, 0, len);
        onInsertCol(h.at);
        sel = h.at; selNote = -1;
      }
      changed();
    });

    // Add a note by letter name, in the octave closest to the note before it.
    function addLetter(L) {
      if (nt.notes.length >= MAX || nt.rhythm) return;
      const prev = nt.notes[sel] ? nt.notes[sel][Math.max(0, selNote)] : MID[nt.clef], p = dia(prev), base = WS.LETTERS.indexOf(L);
      let best = null;
      for (let o = 1; o <= 7; o++) { const d = o * 7 + base; if (best === null || Math.abs(d - p) < Math.abs(best - p)) best = d; }
      keep(); const at = sel + 1;
      nt.notes.splice(at, 0, [fromDia(Math.max(LOW, Math.min(HIGH, best)))]);
      nt.durs.splice(at, 0, len);
      onInsertCol(at);
      sel = at; selNote = -1; changed();
    }
    const setLen = l => { len = l; if (sel >= 0) { keep(); nt.durs[sel] = l + (nt.durs[sel].includes('r') ? 'r' : ''); changed(); } else draw(); };
    const toggle = c => {
      if (sel < 0) return; keep();
      const d = nt.durs[sel], m = /^(w|h|q|8|16)/.exec(d)[1];
      let dot = d.includes('d'), rest = d.includes('r');
      if (c === 'd') dot = !dot && m !== '16'; else rest = !rest;
      nt.durs[sel] = m + (dot ? 'd' : '') + (rest ? 'r' : '');
      if (rest) { nt.notes[sel] = [nt.rhythm ? B4() : MID[nt.clef]]; selNote = -1; clearMarksAt(sel); }
      changed();
    };
    const move = step => {
      if (sel < 0 || nt.rhythm || isRest(sel)) return; keep();
      const g = nt.notes[sel];
      const stepNote = n => {
        const custom = n.acc !== WS.keyAcc(nt.keySig, n.l);
        const next = fromDia(Math.max(LOW, Math.min(HIGH, dia(n) + step)));
        if (custom) next.acc = n.acc;
        return next;
      };
      if (g.length > 1 && selNote >= 0 && g[selNote]) {
        const moved = stepNote(g[selNote]);
        if (g.some((n, k) => k !== selNote && dia(n) === dia(moved))) { undo.pop(); return; }
        g[selNote] = moved; g.sort((a, b) => dia(a) - dia(b)); selNote = g.indexOf(moved);
      } else {
        if (g.some(n => dia(n) + step < LOW || dia(n) + step > HIGH)) { undo.pop(); return; }
        nt.notes[sel] = g.map(stepNote);
      }
      changed();
    };
    const removeNoteHead = () => {
      const g = sel >= 0 ? nt.notes[sel] : null;
      if (!g || g.length <= 1 || selNote < 0) return false;
      keep(); g.splice(selNote, 1); selNote = g.length > 1 ? Math.min(selNote, g.length - 1) : -1; changed();
      return true;
    };
    const del = () => {
      if (sel < 0) return;
      if (removeNoteHead()) return;
      keep();
      nt.notes.splice(sel, 1); nt.durs.splice(sel, 1);
      onDeleteCol(sel);
      sel = Math.min(sel, nt.notes.length - 1);
      selNote = sel >= 0 && !nt.rhythm && !isRest(sel) && nt.notes[sel].length > 1 ? 0 : -1;
      changed();
    };
    const togglePair = k => {
      if (sel < 0 || sel >= nt.notes.length - 1 || isRest(sel) || isRest(sel + 1)) return;
      keep();
      const cur = Array.isArray(nt[k]) ? nt[k].slice() : [];
      const idx = cur.indexOf(sel);
      if (idx >= 0) cur.splice(idx, 1); else cur.push(sel);
      if (cur.length) nt[k] = cleanMarks(cur, nt.notes.length - 1); else delete nt[k];
      changed();
    };
    const back = () => { const u = undo.pop(); if (!u) return; const s = JSON.parse(u); Object.keys(nt).forEach(k => delete nt[k]); Object.assign(nt, s.nt); sel = s.sel; selNote = s.selNote ?? -1; changed(); };

    host.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || !host.contains(b)) return;
      if (b.dataset.len) setLen(b.dataset.len);
      else if (b.dataset.cnote !== undefined) { selNote = Number(b.dataset.cnote); draw(); }
      else if (b.dataset.do === 'del-cnote') removeNoteHead();
      else if (b.dataset.acc !== undefined && sel >= 0 && !nt.rhythm && !isRest(sel)) {
        keep();
        const v = Number(b.dataset.acc), g = nt.notes[sel];
        if (g.length > 1 && selNote >= 0 && g[selNote]) g[selNote].acc = v;
        else g.forEach(n => { n.acc = v; });
        changed();
      }
      else if (b.dataset.do === 'dot') toggle('d');
      else if (b.dataset.do === 'rest') toggle('r');
      else if (b.dataset.do === 'tie') togglePair('ties');
      else if (b.dataset.do === 'slur') togglePair('slurs');
      else if (b.dataset.do === 'del') del();
      else if (b.dataset.do === 'help') {
        const pop = host.querySelector('.se-help-pop');
        if (pop) { pop.hidden = !pop.hidden; b.setAttribute('aria-expanded', String(!pop.hidden)); b.classList.toggle('on', !pop.hidden); }
        return;
      }
      else if (b.dataset.do === 'undo') back();
    });
    host.addEventListener('change', e => {
      if (e.target.dataset.do === 'art') {
        if (sel < 0 || isRest(sel)) return;
        keep();
        const v = e.target.value;
        nt.arts = Array.isArray(nt.arts) ? nt.arts.slice(0, nt.notes.length) : nt.notes.map(() => '');
        while (nt.arts.length < nt.notes.length) nt.arts.push('');
        nt.arts[sel] = v;
        if (!nt.arts.some(Boolean)) delete nt.arts;
        changed(); return;
      }
      const k = e.target.dataset.k; if (!k) return;
      keep();
      if (k === 'clef') {
        if (e.target.value === 'rhythm') {
          nt.rhythm = true; nt.clef = 'treble'; delete nt.keySig; selNote = -1;
          nt.notes = nt.notes.map(() => [B4()]);
        } else {
          delete nt.rhythm; nt.clef = e.target.value;
          nt.notes = nt.notes.map((g, i) => isRest(i) ? [MID[nt.clef]] : g);
        }
      } else {
        if (e.target.value) nt[k] = e.target.value; else delete nt[k];
      }
      changed();
    });
    staff.addEventListener('keydown', e => {
      const k = e.key;
      if ((e.metaKey || e.ctrlKey) && k.toLowerCase() === 'z') back();
      else if (e.metaKey || e.ctrlKey || e.altKey) return;
      else if (k === 'Tab') {
        // Tab walks through the notes of a chord, then lets go so the keyboard can leave the staff.
        const g = sel >= 0 && !nt.rhythm && !isRest(sel) ? nt.notes[sel] : null, n = selNote + (e.shiftKey ? -1 : 1);
        if (!g || g.length < 2 || n < 0 || n >= g.length) return;
        selNote = n; draw();
      }
      else if (KEY_LEN[k]) setLen(KEY_LEN[k]);
      else if (/^[a-g]$/i.test(k)) addLetter(k.toUpperCase());
      else if (k === 'ArrowUp' || k === 'ArrowDown') move(k === 'ArrowUp' ? 1 : -1);
      else if (k === 'ArrowLeft' || k === 'ArrowRight') {
        if (nt.notes.length) {
          sel = Math.max(0, Math.min(nt.notes.length - 1, sel + (k === 'ArrowLeft' ? -1 : 1)));
          selNote = !nt.rhythm && !isRest(sel) && nt.notes[sel].length > 1 ? 0 : -1;
          draw();
        }
      }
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
