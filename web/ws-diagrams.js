'use strict';
/* Teaching diagrams for worksheet lessons, drawn as plain SVG from code (no images to load, so they work offline,
   print sharply and follow dark mode). Colors come from currentColor and soft tints, never fixed black or white.
     WS.DIAGRAMS[name] = { title, svg() }      svg() returns the markup for one diagram
     WS.diagramHTML(name, caption)             the diagram as a figure, '' for a name that doesn't exist
   A lesson example can be { diagram: 'rhythmTree', caption } in place of a staff (ws-render.js draws it). */
var WS = globalThis.WS || (globalThis.WS = {});

(() => {
  // One soft grey-blue for every shaded shape (the hue argument is kept so the drawings read the same; only strength differs).
  const tint = (h, a = 0.22) => `hsla(215,14%,55%,${a})`;
  const FONT = 'font-family="system-ui,-apple-system,Segoe UI,sans-serif"';
  const wrap = (w, h, label, inner) => `<svg class="ws-dg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${label}" xmlns="http://www.w3.org/2000/svg" ${FONT} fill="currentColor" stroke="none" style="max-width:100%;height:auto">${inner}</svg>`;
  const text = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.size || 14}" text-anchor="${o.anchor || 'middle'}"${o.bold ? ' font-weight="700"' : ''}${o.fill ? ` fill="${o.fill}"` : ''}${o.op ? ` opacity="${o.op}"` : ''}>${s}</text>`;
  const line = (x1, y1, x2, y2, w = 1.5, op = 0.55) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="currentColor" stroke-width="${w}" opacity="${op}" stroke-linecap="round"/>`;
  const rect = (x, y, w, h, fill, r = 6, stroke) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"${stroke ? ` stroke="currentColor" stroke-width="1.5" opacity="1"` : ''}/>`;

  // ---------- a note: head, stem, and a flag when it stands alone. kind: w h q 8 16. stem = false to leave it off (beamed groups add their own).
  // The shapes come from the staff's own font (notation-glyphs.js), so a note here matches a note on a worksheet.
  const HEAD = { w: 'noteheadWhole', h: 'noteheadHalf' }, SP = 10;
  const headW = kind => (WS.GLYPH_W[HEAD[kind] || 'noteheadBlack'] || 1.2) * SP;
  const stemTop = (y, len = 32) => y - len;
  const head = (x, y, kind) => WS.glyph(HEAD[kind] || 'noteheadBlack', x - headW(kind) / 2, y, SP);
  const stemX = (x, kind) => x + headW(kind) / 2 - 0.7;   // the stem stands on the right edge of the head
  function note(x, y, kind, o = {}) {
    let s = head(x, y, kind);
    if (kind !== 'w' && o.stem !== false) s += line(stemX(x, kind), y - 1, stemX(x, kind), stemTop(y), 1.4, 1);
    if (!o.beamed && (kind === '8' || kind === '16')) s += WS.glyph(kind === '16' ? 'flag16thUp' : 'flag8thUp', stemX(x, kind) - 0.7, stemTop(y), SP);
    return s;
  }
  // Notes joined by beams: xs = their x positions, beams = 1 (eighths) or 2 (sixteenths).
  function beamed(xs, y, beams) {
    const top = stemTop(y), x0 = stemX(xs[0], 'q'), x1 = stemX(xs[xs.length - 1], 'q');
    let s = xs.map(x => note(x, y, '8', { beamed: true })).join('');
    for (let b = 0; b < beams; b++) s += `<rect x="${x0 - 0.8}" y="${top + b * 6}" width="${x1 - x0 + 1.6}" height="3.4" fill="currentColor"/>`;
    return s;
  }

  // ---------- 1. Rhythm tree: every note splits into two of the next shorter kind
  function rhythmTree() {
    const W = 780, H = 420, left = 190, slot = (W - left - 20) / 16, rows = [
      { k: 'w', y: 52, n: 1, name: 'Whole note', beats: '4 beats', h: 210 }, { k: 'h', y: 132, n: 2, name: 'Half notes', beats: '2 beats each', h: 150 },
      { k: 'q', y: 212, n: 4, name: 'Quarter notes', beats: '1 beat each', h: 95 }, { k: '8', y: 292, n: 8, name: 'Eighth notes', beats: '½ beat each', h: 45 },
      { k: '16', y: 372, n: 16, name: 'Sixteenth notes', beats: '¼ beat each', h: 330 }];
    const xAt = (r, i) => left + slot * (16 / r.n) * (i + 0.5);
    let s = '';
    rows.forEach((r, ri) => {
      s += rect(8, r.y - 40, 166, 70, tint(r.h, 0.1), 8);   // the label chip only: the tree's lines never cross a box
      s += text(18, r.y - 8, r.name, { anchor: 'start', bold: true, size: 15 }) + text(18, r.y + 12, r.beats, { anchor: 'start', size: 13, op: 0.75 });
      if (ri) for (let i = 0; i < r.n; i++) { const px = xAt(rows[ri - 1], i >> 1), cx = xAt(r, i); s += line(px, rows[ri - 1].y + 9, cx, r.y - 36, 1.4, 0.45); }
      if (r.k === '8' || r.k === '16') {
        const per = r.k === '8' ? 2 : 4;
        for (let g = 0; g < r.n; g += per) s += beamed(Array.from({ length: per }, (_, j) => xAt(r, g + j)), r.y, r.k === '8' ? 1 : 2);
      } else for (let i = 0; i < r.n; i++) s += note(xAt(r, i), r.y, r.k);
    });
    return wrap(W, H, 'Rhythm tree: one whole note equals 2 half notes, 4 quarter notes, 8 eighth notes or 16 sixteenth notes', s);
  }

  // ---------- 2. Counting grid: where each note starts across four beats of 4/4
  function countingGrid() {
    const W = 780, left = 150, bw = (W - left - 16) / 4, rowH = 96, top = 44;
    const rows = [{ k: 'w', name: 'Whole note', len: 4, cnt: ['1'], h: 210 }, { k: 'h', name: 'Half note', len: 2, cnt: ['1', '3'], h: 150 },
      { k: 'q', name: 'Quarter note', len: 1, cnt: ['1', '2', '3', '4'], h: 95 }, { k: '8', name: 'Eighth note', len: 0.5, cnt: '1 + 2 + 3 + 4 +'.split(' '), h: 45 },
      { k: '16', name: 'Sixteenth note', len: 0.25, cnt: '1 e + a 2 e + a 3 e + a 4 e + a'.split(' '), h: 330 }];
    const H = top + rows.length * rowH + 14;
    let s = '';
    // Each cell shows the real note (stem, and beams joining the eighths and sixteenths of one beat) with its count underneath.
    const drawRow = (r, y) => {
      const w = r.len * bw, cx = i => left + i * w + (w - 4) / 2, hy = y + 56;
      if (r.k === '8' || r.k === '16') {
        const per = r.k === '8' ? 2 : 4;
        for (let g = 0; g < r.cnt.length; g += per) s += beamed(Array.from({ length: per }, (_, j) => cx(g + j)), hy, r.k === '8' ? 1 : 2);
      } else r.cnt.forEach((c, i) => { s += note(cx(i), hy, r.k); });
      r.cnt.forEach((c, i) => { s += text(cx(i), y + 84, c, { size: w < 70 ? 14 : 17, bold: true }); });
    };
    for (let b = 0; b < 4; b++) s += rect(left + b * bw, 8, bw - 4, 28, tint(260, 0.16), 6) + text(left + b * bw + (bw - 4) / 2, 28, 'Beat ' + (b + 1), { size: 14, bold: true });
    rows.forEach((r, ri) => {
      const y = top + ri * rowH, w = r.len * bw;
      s += text(14, y + 52, r.name, { anchor: 'start', bold: true, size: 14 });
      // Eighths and sixteenths share one box per beat, so the beam joining them never crosses a border.
      const per = r.k === '8' ? 2 : r.k === '16' ? 4 : 1;
      for (let i = 0; i < r.cnt.length; i += per) s += rect(left + i * w, y + 4, w * per - 4, rowH - 8, tint(r.h, 0.16), 6, true);
      drawRow(r, y);
    });
    return wrap(W, H, 'Counting grid: where whole, half, quarter, eighth and sixteenth notes start across the four beats of a 4/4 measure', s);
  }

  // ---------- 3. Note values table: name, how it looks, beats, how many make a whole note
  function noteTable() {
    const W = 640, H = 330, rows = [['w', 'Whole note', '4 beats', '1'], ['h', 'Half note', '2 beats', '2'], ['q', 'Quarter note', '1 beat', '4'], ['8', 'Eighth note', '½ beat', '8'], ['16', 'Sixteenth note', '¼ beat', '16']];
    let s = [['Note', 70], ['Name', 160], ['Beats in 4/4', 370], ['Fit in a whole note', 555]].map(([t, x]) => text(x, 26, t, { bold: true, size: 14 })).join('');
    rows.forEach((r, i) => {
      const y = 40 + i * 56, hue = [210, 150, 95, 45, 330][i];
      s += rect(8, y, W - 16, 48, tint(hue, 0.16), 8) + note(70, y + 33, r[0]);
      s += text(110, y + 29, r[1], { anchor: 'start', size: 16 }) + text(370, y + 29, r[2], { size: 16, bold: true }) + text(555, y + 29, r[3], { size: 16 });
    });
    return wrap(W, H, 'Note values: whole 4 beats, half 2, quarter 1, eighth one half, sixteenth one quarter', s);
  }

  // ---------- 4. Circle of fifths: major keys outside, minor keys inside, sharps and flats counted
  const polar = (cx, cy, r, a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  function sector(cx, cy, r0, r1, a0, a1) {
    const [x0, y0] = polar(cx, cy, r1, a0), [x1, y1] = polar(cx, cy, r1, a1), [x2, y2] = polar(cx, cy, r0, a1), [x3, y3] = polar(cx, cy, r0, a0);
    return `M${x0} ${y0} A${r1} ${r1} 0 0 1 ${x1} ${y1} L${x2} ${y2} A${r0} ${r0} 0 0 0 ${x3} ${y3}Z`;
  }
  function circleOfFifths() {
    const W = 520, H = 520, cx = 260, cy = 260, major = ['C', 'G', 'D', 'A', 'E', 'B', 'F♯ / G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F'],
      minor = ['Am', 'Em', 'Bm', 'F♯m', 'C♯m', 'G♯m', 'E♭m', 'B♭m', 'Fm', 'Cm', 'Gm', 'Dm'],
      sig = ['0', '1♯', '2♯', '3♯', '4♯', '5♯', '6', '5♭', '4♭', '3♭', '2♭', '1♭'];
    let s = '';
    for (let i = 0; i < 12; i++) {
      const a0 = (i - 0.5) * Math.PI / 6, a1 = (i + 0.5) * Math.PI / 6, am = i * Math.PI / 6, sharp = i > 0 && i < 6, flat = i > 6, hue = sharp ? 210 : flat ? 20 : i === 0 ? 120 : 280;
      s += `<path d="${sector(cx, cy, 120, 190, a0, a1)}" fill="${tint(hue, 0.3)}" stroke="currentColor" stroke-width="1.4" opacity="1"/>`;
      s += `<path d="${sector(cx, cy, 62, 120, a0, a1)}" fill="${tint(hue, 0.14)}" stroke="currentColor" stroke-width="1.4"/>`;
      const [mx, my] = polar(cx, cy, 155, am), [nx, ny] = polar(cx, cy, 91, am), [kx, ky] = polar(cx, cy, 224, am);
      s += text(mx, my + 6, major[i], { size: i === 6 ? 13 : 20, bold: true }) + text(nx, ny + 5, minor[i], { size: 15 }) + text(kx, ky + 5, sig[i], { size: 14, op: 0.8 });
    }
    s += text(cx, cy - 4, 'Circle of', { size: 13, op: 0.75 }) + text(cx, cy + 14, 'fifths', { size: 13, op: 0.75 });
    return wrap(W, H, 'Circle of fifths: C major at the top, one more sharp for each step clockwise and one more flat for each step counterclockwise', s);
  }

  // ---------- 5. Keyboard: two octaves from middle C, with note names
  function keyboard() {
    const kw = 46, n = 14, W = kw * n + 20, H = 250, names = ['C', 'D', 'E', 'F', 'G', 'A', 'B'], blackAt = { 0: 'C♯ D♭', 1: 'D♯ E♭', 3: 'F♯ G♭', 4: 'G♯ A♭', 5: 'A♯ B♭' };
    let s = '';
    for (let i = 0; i < n; i++) {
      const x = 10 + i * kw, mid = i === 0;
      s += `<rect x="${x}" y="20" width="${kw}" height="200" fill="${mid ? tint(45, 0.4) : 'rgba(255,255,255,0.92)'}" stroke="#222" stroke-width="1.4"/>`;
      s += text(x + kw / 2, 208, names[i % 7], { size: 16, bold: true, fill: '#222' });
      if (mid) s += text(x + kw / 2, 240, 'middle C', { size: 12 });
    }
    for (let i = 0; i < n - 1; i++) {
      const k = i % 7; if (!(k in blackAt)) continue;
      const x = 10 + (i + 1) * kw - 14, [a, b] = blackAt[k].split(' ');
      s += `<rect x="${x}" y="20" width="28" height="124" rx="3" fill="#222"/>` + text(x + 14, 96, a, { size: 10, fill: '#fff' }) + text(x + 14, 110, b, { size: 10, fill: '#fff' });
    }
    return wrap(W, H, 'Two octaves of a piano keyboard with the white keys named C D E F G A B and the black keys named with sharps and flats', s);
  }

  // ---------- 6. Major scale steps: whole and half steps
  function scaleSteps() {
    const W = 700, H = 170, xs = Array.from({ length: 8 }, (_, i) => 50 + i * 86), notes = ['C', 'D', 'E', 'F', 'G', 'A', 'B', 'C'], steps = ['W', 'W', 'H', 'W', 'W', 'W', 'H'];
    let s = '';
    steps.forEach((st, i) => {
      const half = st === 'H', x0 = xs[i], x1 = xs[i + 1];
      s += `<path d="M${x0} 60 Q${(x0 + x1) / 2} ${half ? 18 : 6} ${x1} 60" fill="none" stroke="currentColor" stroke-width="2" opacity="0.7"/>` + text((x0 + x1) / 2, half ? 34 : 24, st, { size: 17, bold: true });
    });
    notes.forEach((n, i) => { s += `<circle cx="${xs[i]}" cy="95" r="26" fill="${tint(i % 7 === 0 ? 120 : 210, 0.3)}" stroke="currentColor" stroke-width="1.6"/>` + text(xs[i], 102, n, { size: 22, bold: true }) + text(xs[i], 148, String(i + 1), { size: 14, op: 0.7 }); });
    s += text(W / 2, 168, 'W = whole step (two keys)    H = half step (the next key)', { size: 13, op: 0.8 });
    return wrap(W, H + 8, 'Major scale: whole step, whole step, half step, whole, whole, whole, half step', s);
  }

  // ---------- 7. Instrument families
  function instrumentFamilies() {
    const W = 760, H = 260, cols = [['Woodwinds', 210, ['Flute', 'Oboe', 'Clarinet', 'Bassoon', 'Saxophone'], 'Air across a reed or an edge'],
      ['Brass', 45, ['Trumpet', 'French horn', 'Trombone', 'Tuba'], 'Buzzing lips in a mouthpiece'], ['Strings', 15, ['Violin', 'Viola', 'Cello', 'Double bass'], 'Bowed or plucked strings'],
      ['Percussion', 150, ['Timpani', 'Snare drum', 'Xylophone', 'Cymbals'], 'Struck, shaken or scraped']];
    let s = '';
    cols.forEach(([t, h, items, how], i) => {
      const x = 8 + i * 188;
      s += rect(x, 8, 176, 244, tint(h, 0.16), 10) + rect(x, 8, 176, 40, tint(h, 0.42), 10) + text(x + 88, 35, t, { bold: true, size: 18 });
      items.forEach((it, j) => { s += text(x + 88, 78 + j * 28, it, { size: 16 }); });
      s += text(x + 88, 236, how, { size: 12, op: 0.8 });
    });
    return wrap(W, H, 'The four instrument families: woodwinds, brass, strings and percussion, with examples of each', s);
  }

  // ---------- 8. Time signatures: how the beats group
  function timeSigs() {
    const W = 720, H = 250, rowsDef = [['2/4', [1, 0], 'strong weak'], ['3/4', [1, 0, 0], 'strong weak weak'], ['4/4', [1, 0, 0.5, 0], 'strong weak medium weak']];
    let s = '';
    rowsDef.forEach(([ts, strengths, words], i) => {
      const y = 36 + i * 58;
      s += text(50, y + 8, ts, { size: 26, bold: true });
      strengths.forEach((v, j) => { const x = 160 + j * 64, r = v === 1 ? 18 : v ? 14 : 10; s += `<circle cx="${x}" cy="${y}" r="${r}" fill="${v === 1 ? tint(210, 0.55) : tint(210, 0.2)}" stroke="currentColor" stroke-width="1.5"/>` + text(x, y + 5, String(j + 1), { size: 13, bold: true }); });
      s += text(460, y + 5, words, { anchor: 'start', size: 14, op: 0.8 });
    });
    const y = 36 + 3 * 58;
    s += text(50, y + 8, '6/8', { size: 26, bold: true });
    for (let j = 0; j < 6; j++) { const x = 160 + j * 50 + (j > 2 ? 18 : 0), big = j % 3 === 0; s += `<circle cx="${x}" cy="${y}" r="${big ? 16 : 11}" fill="${big ? tint(20, 0.5) : tint(20, 0.18)}" stroke="currentColor" stroke-width="1.5"/>` + text(x, y + 5, String(j + 1), { size: 12, bold: true }); }
    s += text(490, y + 5, '6 eighth notes, felt as 2 big beats', { anchor: 'start', size: 14, op: 0.8 });
    return wrap(W, H + 20, 'Time signatures: 2/4 has strong, weak; 3/4 strong, weak, weak; 4/4 strong, weak, medium, weak; 6/8 is felt in two groups of three', s);
  }

  // ---------- 9. Order of sharps and flats on a strip
  function orderOfAccidentals() {
    const W = 720, H = 190, sharps = 'FCGDAEB', flats = 'BEADGCF';
    let s = text(8, 24, 'Order of sharps', { anchor: 'start', bold: true, size: 15 }) + text(8, 104, 'Order of flats', { anchor: 'start', bold: true, size: 15 });
    for (let i = 0; i < 7; i++) {
      s += rect(10 + i * 100, 34, 90, 46, tint(210, 0.28), 8, true) + text(55 + i * 100, 66, sharps[i] + '♯', { size: 24, bold: true }) + text(16 + i * 100, 48, String(i + 1), { size: 11, anchor: 'start', op: 0.6 });
      s += rect(10 + i * 100, 114, 90, 46, tint(20, 0.28), 8, true) + text(55 + i * 100, 146, flats[i] + '♭', { size: 24, bold: true });
    }
    s += text(W / 2, 182, 'The flats are the sharps backwards.', { size: 13, op: 0.8 });
    return wrap(W, H, 'Order of sharps F C G D A E B and order of flats B E A D G C F', s);
  }

  WS.DIAGRAMS = {
    rhythmTree: { title: 'Rhythm tree', svg: rhythmTree }, countingGrid: { title: 'Counting grid', svg: countingGrid }, noteTable: { title: 'Note values', svg: noteTable },
    circleOfFifths: { title: 'Circle of fifths', svg: circleOfFifths }, keyboard: { title: 'Piano keyboard', svg: keyboard }, scaleSteps: { title: 'Major scale steps', svg: scaleSteps },
    instrumentFamilies: { title: 'Instrument families', svg: instrumentFamilies }, timeSigs: { title: 'Time signatures', svg: timeSigs }, orderOfAccidentals: { title: 'Order of sharps and flats', svg: orderOfAccidentals },
  };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  WS.diagramHTML = (name, caption) => {
    const d = Object.prototype.hasOwnProperty.call(WS.DIAGRAMS, name) && WS.DIAGRAMS[name];
    return d ? `<div class="ws-diagram">${d.svg()}</div>${caption ? `<figcaption>${esc(caption)}</figcaption>` : ''}` : '';
  };
})();
