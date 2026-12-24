'use strict';
/* Teaching diagrams for worksheet lessons, drawn as plain SVG from code (no images to load, so they work offline,
   print sharply and follow dark mode). Colors come from currentColor and soft tints, never fixed black or white.
     WS.DIAGRAMS[name] = { title, svg() }      svg() returns the markup for one diagram
     WS.diagramHTML(name, caption, ink)        the diagram as a figure, '' for a name that doesn't exist (ink: for paper)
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
  // A rest: whole and half rests hang from or sit on a short staff line; the others stand on their own.
  const REST = { w: ['restWhole', 0], h: ['restHalf', 0], q: ['restQuarter', 0], 8: ['rest8th', 4], 16: ['rest16th', 6] };
  const rest = (x, y, kind) => {
    const [g, dy] = REST[kind], w = WS.GLYPH_W[g] * SP;
    return (kind === 'w' || kind === 'h' ? line(x - 13, y, x + 13, y, 1.2, 0.7) : '') + WS.glyph(g, x - w / 2, y + dy, SP);
  };
  const rhythmTree = () => tree(false), restTree = () => tree(true);
  function tree(rests) {
    const W = 780, H = 420, left = 190, slot = (W - left - 20) / 16, what = rests ? 'rest' : 'note', rows = [
      { k: 'w', y: 52, n: 1, name: 'Whole ' + what, beats: '4 beats', h: 210 }, { k: 'h', y: 132, n: 2, name: 'Half ' + what + 's', beats: '2 beats each', h: 150 },
      { k: 'q', y: 212, n: 4, name: 'Quarter ' + what + 's', beats: '1 beat each', h: 95 }, { k: '8', y: 292, n: 8, name: 'Eighth ' + what + 's', beats: '½ beat each', h: 45 },
      { k: '16', y: 372, n: 16, name: 'Sixteenth ' + what + 's', beats: '¼ beat each', h: 330 }];
    const xAt = (r, i) => left + slot * (16 / r.n) * (i + 0.5);
    let s = '';
    rows.forEach((r, ri) => {
      s += rect(8, r.y - 40, 166, 70, tint(r.h, 0.1), 8);   // the label chip only: the tree's lines never cross a box
      s += text(18, r.y - 8, r.name, { anchor: 'start', bold: true, size: 15 }) + text(18, r.y + 12, r.beats, { anchor: 'start', size: 13, op: 0.75 });
      if (ri) for (let i = 0; i < r.n; i++) { const px = xAt(rows[ri - 1], i >> 1), cx = xAt(r, i); s += line(px, rows[ri - 1].y + (rests ? 20 : 9), cx, r.y - (rests ? 20 : 36), 1.4, 0.45); }
      if (rests) for (let i = 0; i < r.n; i++) s += rest(xAt(r, i), r.y, r.k);
      else if (r.k === '8' || r.k === '16') {
        const per = r.k === '8' ? 2 : 4;
        for (let g = 0; g < r.n; g += per) s += beamed(Array.from({ length: per }, (_, j) => xAt(r, g + j)), r.y, r.k === '8' ? 1 : 2);
      } else for (let i = 0; i < r.n; i++) s += note(xAt(r, i), r.y, r.k);
    });
    return wrap(W, H, rests ? 'Rest tree: one whole rest lasts as long as 2 half rests, 4 quarter rests, 8 eighth rests or 16 sixteenth rests' : 'Rhythm tree: one whole note equals 2 half notes, 4 quarter notes, 8 eighth notes or 16 sixteenth notes', s);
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
      minor = ['Am', 'Em', 'Bm', 'F♯m', 'C♯m', 'G♯m', 'D♯m / E♭m', 'B♭m', 'Fm', 'Cm', 'Gm', 'Dm'],
      sig = ['0', '1♯', '2♯', '3♯', '4♯', '5♯', '6♯ / 6♭', '5♭', '4♭', '3♭', '2♭', '1♭'];
    let s = '';
    for (let i = 0; i < 12; i++) {
      const a0 = (i - 0.5) * Math.PI / 6, a1 = (i + 0.5) * Math.PI / 6, am = i * Math.PI / 6, sharp = i > 0 && i < 6, flat = i > 6, hue = sharp ? 210 : flat ? 20 : i === 0 ? 120 : 280;
      s += `<path d="${sector(cx, cy, 120, 190, a0, a1)}" fill="${tint(hue, 0.3)}" stroke="currentColor" stroke-width="1.4" opacity="1"/>`;
      s += `<path d="${sector(cx, cy, 62, 120, a0, a1)}" fill="${tint(hue, 0.14)}" stroke="currentColor" stroke-width="1.4"/>`;
      const [mx, my] = polar(cx, cy, 155, am), [nx, ny] = polar(cx, cy, 91, am), [kx, ky] = polar(cx, cy, 224, am);
      s += text(mx, my + 6, major[i], { size: i === 6 ? 13 : 20, bold: true }) + (i === 6 ? minor[i].split(' / ').map((m, k) => text(nx, ny - 2 + k * 15, k ? m : m + ' /', { size: 13 })).join('') : text(nx, ny + 5, minor[i], { size: 15 })) + text(kx, ky + 5, sig[i], { size: 14, op: 0.8 });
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
    // Where two white keys touch with no black key between (E–F and B–C) they are only a half step apart.
    [3, 7, 10].forEach(i => { const x = 10 + i * kw; s += rect(x - 9, 168, 18, 52, tint(215, 0.45), 3) + text(x, 236, 'half step', { size: 11, bold: true }); });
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
      // The sign is drawn from the staff's own sharp and flat, so the two match in size and weight (a ♯ and ♭ in text never do).
      s += rect(10 + i * 100, 34, 90, 46, tint(210, 0.28), 8, true) + text(46 + i * 100, 66, sharps[i], { size: 24, bold: true }) + WS.glyph('accidentalSharp', 59 + i * 100, 58, 7) + text(16 + i * 100, 48, String(i + 1), { size: 11, anchor: 'start', op: 0.6 });
      s += rect(10 + i * 100, 114, 90, 46, tint(20, 0.28), 8, true) + text(46 + i * 100, 146, flats[i], { size: 24, bold: true }) + WS.glyph('accidentalFlat', 59 + i * 100, 141, 7);
    }
    s += text(W / 2, 182, 'The flats are the sharps backwards.', { size: 13, op: 0.8 });
    return wrap(W, H, 'Order of sharps F C G D A E B and order of flats B E A D G C F', s);
  }

  // ---------- helpers for the labelled pictures below
  const SERIF = 'font-family="Georgia,\'Times New Roman\',serif"';
  const stext = (x, y, s, o = {}) => `<text x="${x}" y="${y}" ${SERIF} font-size="${o.size || 24}" text-anchor="${o.anchor || 'middle'}"${o.italic === false ? '' : ' font-style="italic"'} font-weight="700"${o.op ? ` opacity="${o.op}"` : ''}>${s}</text>`;
  const staff5 = (x, y, w) => [0, 1, 2, 3, 4].map(i => line(x, y + i * 10, x + w, y + i * 10, 1.2, 0.7)).join('');
  const card = (x, y, w, h, a = 0.14) => rect(x, y, w, h, tint(215, a), 10, true);
  // A note name with its sharp or flat drawn from the staff's own signs, so ♯ and ♭ match in size ("B♭"): centred on x.
  function pitchName(x, y, name, size = 16, o = {}) {
    const a = name[1], lw = size * 0.68, sp = size * 0.29, g = a === '♯' ? 'accidentalSharp' : a === '♭' ? 'accidentalFlat' : '';
    const aw = g ? WS.GLYPH_W[g] * sp + 1.5 : 0, x0 = o.anchor === 'start' ? x : x - (lw + aw) / 2;
    return text(x0 + lw / 2, y, name[0], { size, bold: true }) + (g ? WS.glyph(g, x0 + lw + 1, y - size * (a === '♯' ? 0.33 : 0.2), sp) : '');
  }
  const wrap2 = str => { const w = str.split(' '), m = Math.ceil(w.length / 2); return w.length < 3 ? [str] : [w.slice(0, m).join(' '), w.slice(m).join(' ')]; };

  // ---------- 10. Enharmonic pairs: two names for one key
  function enharmonicPairs() {
    const W = 760, H = 262, black = [['C♯', 'D♭'], ['D♯', 'E♭'], ['F♯', 'G♭'], ['G♯', 'A♭'], ['A♯', 'B♭']], white = [['E♯', 'F'], ['F♭', 'E'], ['B♯', 'C'], ['C♭', 'B']];
    let s = text(W / 2, 20, 'Black keys have two names', { bold: true, size: 15 });
    black.forEach(([a, b], i) => { const x = 10 + i * 150; s += card(x, 32, 140, 62) + pitchName(x + 36, 74, a, 24) + text(x + 70, 72, '=', { size: 22 }) + pitchName(x + 104, 74, b, 24); });
    s += text(W / 2, 132, 'White keys can have a second name too', { bold: true, size: 15 }) + text(W / 2, 150, 'There is no black key between E and F, or between B and C.', { size: 13, op: 0.8 });
    white.forEach(([a, b], i) => { const x = 10 + i * 190; s += card(x, 162, 170, 62) + pitchName(x + 48, 204, a, 24) + text(x + 85, 202, '=', { size: 22 }) + pitchName(x + 122, 204, b, 24); });
    s += text(W / 2, 250, 'Enharmonic notes sound the same but are spelled differently.', { size: 13, op: 0.8 });
    return wrap(W, H, 'Enharmonic pairs: C sharp equals D flat, D sharp equals E flat, F sharp equals G flat, G sharp equals A flat, A sharp equals B flat, E sharp equals F, F flat equals E, B sharp equals C, C flat equals B', s);
  }

  // ---------- 11. The two numbers of a time signature, labelled
  function timeSigAnatomy() {
    const W = 720, H = 270, sx = 20, sy = 56;
    let s = staff5(sx, sy, 150) + WS.glyph('gClef', sx + 6, sy + 30, 10) + line(sx, sy, sx, sy + 40, 1.5, 0.9) + line(sx + 150, sy, sx + 150, sy + 40, 1.5, 0.9);
    s += `<text x="${sx + 72}" y="${sy + 20}" ${SERIF} font-size="40" font-weight="700" text-anchor="middle">4</text><text x="${sx + 72}" y="${sy + 40}" ${SERIF} font-size="40" font-weight="700" text-anchor="middle">4</text>`;
    s += line(sx + 92, sy + 10, 300, sy - 6, 1.4, 0.7) + text(310, sy - 10, 'Top number: how many beats are in each measure', { anchor: 'start', bold: true, size: 15 }) + text(310, sy + 8, 'Here, 4 beats.', { anchor: 'start', size: 13, op: 0.8 });
    s += line(sx + 92, sy + 32, 300, sy + 70, 1.4, 0.7) + text(310, sy + 66, 'Bottom number: which kind of note gets one beat', { anchor: 'start', bold: true, size: 15 }) + text(310, sy + 84, 'Here, the quarter note.', { anchor: 'start', size: 13, op: 0.8 });
    [['q', 4, 'quarter note'], ['8', 8, 'eighth note'], ['h', 2, 'half note']].forEach(([k, n, nm], i) => {
      const x = 40 + i * 230; s += card(x, 170, 210, 70) + text(x + 24, 214, String(n), { size: 28, bold: true }) + text(x + 50, 214, '=', { size: 20 }) + note(x + 80, 220, k) + text(x + 100, 214, nm, { anchor: 'start', size: 16 });
    });
    return wrap(W, H, 'A time signature of 4 over 4: the top number is how many beats are in each measure, the bottom number is which note gets one beat (4 is a quarter note, 8 an eighth note, 2 a half note)', s);
  }

  // ---------- 12. Dynamics, softest to loudest, with the real italic markings
  function dynamics() {
    const W = 760, H = 330, items = [['ppp', 'pianississimo', 'as soft as possible'], ['pp', 'pianissimo', 'very soft'], ['p', 'piano', 'soft'], ['mp', 'mezzo piano', 'medium soft'], ['mf', 'mezzo forte', 'medium loud'], ['f', 'forte', 'loud'], ['ff', 'fortissimo', 'very loud'], ['fff', 'fortississimo', 'as loud as possible']];
    let s = text(W / 2, 18, 'softer  →  louder', { size: 13, op: 0.7 });
    items.forEach(([m, name, mean], i) => {
      const x = 8 + i * 94, h = 14 + i * 9;
      s += card(x, 28, 88, 188, 0.1) + rect(x + 30, 118 - h, 28, h, tint(215, 0.45), 4) + stext(x + 44, 160, m, { size: 30 }) + text(x + 44, 182, name, { size: 11.5, bold: true });
      wrap2(mean).forEach((ln, j) => { s += text(x + 44, 198 + j * 12, ln, { size: 10.5, op: 0.8 }); });
    });
    const hair = (x, y, open) => line(x, y - (open ? 0 : 9), x + 90, y - (open ? 9 : 0), 2, 0.9) + line(x, y + (open ? 0 : 9), x + 90, y + (open ? 9 : 0), 2, 0.9);
    s += card(8, 232, 362, 90) + hair(24, 266, true) + stext(190, 262, 'cresc.', { size: 20 }) + text(24, 304, 'crescendo: gradually louder', { anchor: 'start', size: 13 });
    s += card(380, 232, 372, 90) + hair(396, 266, false) + stext(560, 262, 'dim.', { size: 20 }) + text(396, 304, 'decrescendo or diminuendo: gradually softer', { anchor: 'start', size: 13 });
    s += stext(716, 262, 'sfz', { size: 22 }) + text(716, 284, 'sudden', { size: 11, op: 0.8 }) + text(716, 297, 'accent', { size: 11, op: 0.8 });
    return wrap(W, H, 'Dynamics from softest to loudest: ppp pp p mp mf f ff fff, with crescendo and decrescendo', s);
  }

  // ---------- 13. Tempo words, slow to fast, and words that change the speed
  function tempo() {
    const W = 760, H = 250, items = [['Largo', '40–60', 'very slow'], ['Adagio', '66–76', 'slow'], ['Andante', '76–108', 'a walking pace'], ['Moderato', '108–120', 'medium'], ['Allegro', '120–168', 'fast'], ['Presto', '168–200', 'very fast']];
    let s = text(W / 2, 18, 'slower  →  faster', { size: 13, op: 0.7 }) + text(W / 2, 130, 'The numbers are beats per minute (a rough guide).', { size: 12, op: 0.7 });
    items.forEach(([nm, bpm, mean], i) => { const x = 8 + i * 125; s += card(x, 28, 117, 90, 0.1 + i * 0.04) + stext(x + 58, 62, nm, { size: 19 }) + text(x + 58, 84, bpm, { size: 14, bold: true }) + text(x + 58, 104, mean, { size: 12, op: 0.8 }); });
    [['rit.', 'ritardando: gradually slower'], ['accel.', 'accelerando: gradually faster'], ['a tempo', 'back to the original speed'], ['rubato', 'flexible, speeding up and slowing down']].forEach(([w, m], i) => {
      const x = 8 + i * 188; s += card(x, 148, 180, 90) + stext(x + 90, 184, w, { size: 22 });
      wrap2(m).forEach((ln, j) => { s += text(x + 90, 208 + j * 15, ln, { size: 12, op: 0.85 }); });
    });
    return wrap(W, H, 'Tempo words from slow to fast: largo, adagio, andante, moderato, allegro, presto, and words that change the speed', s);
  }

  // ---------- 14. Articulations drawn the way they appear on a note
  function articulations() {
    const W = 760, H = 300, cw = 176, ch = 140, hd = (x, y) => note(x, y, 'q'), cells = [
      ['Staccato', 'short and separated', cx => hd(cx, 78) + `<circle cx="${cx}" cy="94" r="2.4" fill="currentColor"/>`],
      ['Tenuto', 'hold its full value', cx => hd(cx, 78) + line(cx - 7, 94, cx + 7, 94, 2.2, 1)],
      ['Accent', 'play with emphasis', cx => hd(cx, 78) + `<path d="M${cx - 8} 89 L${cx + 8} 94 L${cx - 8} 99" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`],
      ['Fermata', 'hold longer than written', cx => hd(cx, 82) + WS.glyph('fermataAbove', cx - 12, 36, 10)],
      ['Slur (legato)', 'smooth and connected', cx => hd(cx - 32, 78) + hd(cx + 32, 66) + `<path d="M${cx - 26} 40 Q${cx} 18 ${cx + 38} 28" fill="none" stroke="currentColor" stroke-width="1.8"/>`],
      ['Tie', 'two notes, one long sound', cx => hd(cx - 32, 70) + hd(cx + 32, 70) + `<path d="M${cx - 28} 82 Q${cx} 100 ${cx + 36} 82" fill="none" stroke="currentColor" stroke-width="1.8"/>`],
      ['Trill', 'alternate with the note above', cx => hd(cx - 20, 82) + stext(cx - 12, 38, 'tr', { size: 20 }) + `<path d="M${cx + 8} 33 q3 -7 6 0 t6 0 t6 0 t6 0 t6 0 t6 0" fill="none" stroke="currentColor" stroke-width="1.6"/>`],
      ['Glissando', 'slide from note to note', cx => hd(cx - 44, 92) + hd(cx + 44, 62) + line(cx - 36, 90, cx + 36, 64, 1.6, 0.9) + stext(cx - 4, 62, 'gliss.', { size: 15 })]];
    let s = '';
    cells.forEach(([nm, mean, draw], i) => { const x = 8 + (i % 4) * 188, y = 8 + (i >> 2) * 150; s += card(x, y, cw, ch, 0.1) + `<g transform="translate(${x} ${y})">${draw(cw / 2)}</g>` + text(x + cw / 2, y + 118, nm, { size: 15, bold: true }) + text(x + cw / 2, y + 134, mean, { size: 11.5, op: 0.8 }); });
    return wrap(W, H, 'Articulation marks on a note: staccato, tenuto, accent, fermata, slur, tie, trill and glissando', s);
  }

  // ---------- 15. Road signs: repeats, endings, da capo, segno, coda, bar lines
  function roadSigns() {
    const W = 760, H = 300, cw = 176, ch = 140, st = (cx) => staff5(cx - 62, 40, 124), cells = [
      ['Repeat sign', 'play the section again', cx => st(cx) + rect(cx + 26, 40, 4, 40, 'currentColor', 0) + line(cx + 20, 40, cx + 20, 80, 1.4, 1) + `<circle cx="${cx + 12}" cy="55" r="2.4"/><circle cx="${cx + 12}" cy="65" r="2.4"/>`],
      ['1st and 2nd endings', 'skip the 1st the second time', cx => st(cx) + `<path d="M${cx - 60} 34 V24 H${cx - 4} M${cx + 4} 34 V24 H${cx + 60}" fill="none" stroke="currentColor" stroke-width="1.5"/>` + text(cx - 54, 22, '1.', { size: 12, anchor: 'start', bold: true }) + text(cx + 10, 22, '2.', { size: 12, anchor: 'start', bold: true })],
      ['D.C. (da capo)', 'go back to the beginning', cx => stext(cx, 66, 'D.C.', { size: 34 })],
      ['D.S. (dal segno)', 'go back to the sign', cx => stext(cx - 26, 66, 'D.S.', { size: 30 }) + WS.glyph('segno', cx + 22, 76, 8)],
      ['Fine', 'the end', cx => stext(cx, 66, 'Fine', { size: 34 })],
      ['Coda', 'jump to the separate ending', cx => WS.glyph('coda', cx - 17, 84, 9)],
      ['Double bar line', 'end of a section', cx => st(cx) + line(cx + 14, 40, cx + 14, 80, 1.5, 1) + line(cx + 22, 40, cx + 22, 80, 1.5, 1)],
      ['Final bar line', 'end of the piece', cx => st(cx) + line(cx + 14, 40, cx + 14, 80, 1.5, 1) + rect(cx + 20, 40, 4.5, 40, 'currentColor', 0)]];
    let s = '';
    cells.forEach(([nm, mean, draw], i) => { const x = 8 + (i % 4) * 188, y = 8 + (i >> 2) * 150; s += card(x, y, cw, ch, 0.1) + `<g transform="translate(${x} ${y})">${draw(cw / 2)}</g>` + text(x + cw / 2, y + 118, nm, { size: 15, bold: true }) + text(x + cw / 2, y + 134, mean, { size: 11.5, op: 0.8 }); });
    return wrap(W, H, 'Road signs in music: repeat sign, first and second endings, D.C., D.S. with the segno, Fine, coda, double bar line and final bar line', s);
  }

  // ---------- 16. Transposing instruments in one chart
  function transposingChart() {
    const W = 760, H = 330, cols = [['Key', 44], ['Instruments', 100], ['Written C sounds', 330], ['How far lower', 480], ['To write the part from concert pitch', 640]], rows = [
      ['B♭', 'Clarinet, trumpet', 'B♭', 'a major 2nd', 'go up a major 2nd'], ['B♭', 'Tenor sax', 'B♭', 'a major 9th (an octave more)', 'go up a major 9th'],
      ['E♭', 'Alto sax', 'E♭', 'a major 6th', 'go up a major 6th'], ['E♭', 'Baritone sax', 'E♭', 'a major 13th (an octave more)', 'go up a major 13th'], ['F', 'French horn', 'F', 'a perfect 5th', 'go up a perfect 5th']];
    let s = '';
    cols.forEach(([t, x], i) => { wrap2(t).forEach((ln, j) => { s += text(x, 24 + j * 14, ln, { size: 13, bold: true, anchor: i === 1 ? 'start' : 'middle' }); }); });
    rows.forEach(([k, inst, snd, far, wr], i) => {
      const y = 50 + i * 56; s += card(8, y, W - 16, 48, i % 2 ? 0.08 : 0.16) + pitchName(44, y + 33, k, 24) + text(100, y + 30, inst, { anchor: 'start', size: 16 }) + pitchName(330, y + 33, snd, 24);
      wrap2(far).forEach((ln, j, a) => { s += text(480, y + (a.length > 1 ? 21 : 30) + j * 15, ln, { size: 13.5 }); });
      s += text(640, y + 30, wr, { size: 14, bold: true });
    });
    return wrap(W, H, 'Transposing instruments: B flat clarinet and trumpet sound a major 2nd lower, tenor sax a major 9th, E flat alto sax a major 6th, baritone sax a major 13th, F horn a perfect 5th, with how to write each part', s);
  }

  // ---------- 17. A choir score with its parts labelled
  const treb = d => 38 - d, bass = d => 26 - d;   // steps down from the top line: F5 on a treble staff, A3 on a bass staff
  function choirScore() {
    const W = 780, H = 480, x0 = 130, sw = 330, tops = [56, 156, 256, 356], nx = [x0 + 100, x0 + 180, x0 + 260], parts = [
      ['Soprano', 'g', [35, 36, 37]], ['Alto', 'g', [32, 33, 34]], ['Tenor', 't', [30, 31, 32]], ['Bass', 'f', [21, 22, 23]]], words = ['Glo', 'ri', 'a'];
    let s = text(x0 + sw / 2, 16, 'Open score: one staff for each voice', { bold: true, size: 14 });
    parts.forEach(([nm, c, ds], i) => {
      const t = tops[i];
      s += staff5(x0, t, sw) + line(x0 + sw, t, x0 + sw, t + 40, 1.5, 0.9) + text(8, t + 24, nm, { anchor: 'start', size: 15, bold: true });
      s += c === 'f' ? WS.glyph('fClef', x0 + 8, t + 10, 10) : WS.glyph('gClef', x0 + 8, t + 30, 10) + (c === 't' ? text(x0 + 16, t + 64, '8', { size: 13, bold: true }) : '');
      ds.forEach((d, j) => { const y = t + (c === 'f' ? bass(d) : treb(d)) * 5; s += note(nx[j], y, 'q') + text(nx[j], t + 62, words[j], { size: 14 }); });
      nx.slice(1).forEach((x, j) => { s += text((nx[j] + x) / 2, t + 62, '-', { size: 14 }); });
    });
    s += line(x0, tops[0], x0, tops[3] + 40, 1.5, 0.9) + rect(x0 - 12, tops[0], 4, tops[3] + 40 - tops[0], 'currentColor', 2) + `<path d="M${x0 - 8} ${tops[0]} q10 -2 14 -6 M${x0 - 8} ${tops[3] + 40} q10 2 14 6" fill="none" stroke="currentColor" stroke-width="2.5"/>`;
    const call = (y, ty, a, b) => line(x0 + sw + 8, y, 488, ty, 1.2, 0.5) + text(496, ty + 4, a, { anchor: 'start', bold: true, size: 14 }) + text(496, ty + 21, b, { anchor: 'start', size: 12.5, op: 0.85 });
    s += call(tops[0] + 20, tops[0] + 20, 'Treble clef', 'sopranos and altos') + call(tops[1] + 60, tops[1] + 60, 'Words under the notes', 'one syllable for each note') + call(tops[2] + 20, tops[2] + 20, 'Treble clef with a small 8', 'tenors sing an octave lower than written') + call(tops[3] + 20, tops[3] + 20, 'Bass clef', 'basses');
    s += text(x0 - 22, H - 8, 'The bracket joins the staves: read them together', { anchor: 'start', size: 12.5, op: 0.85 });
    return wrap(W, H, 'A choir score in open score: soprano, alto, tenor and bass each on their own staff, joined by a bracket, with clefs and the words under the notes', s);
  }

  // ---------- 18-19. Finding do from a key signature, with each step marked
  const SHARPS_Y = { F: 0, C: 15, G: -5, D: 10 }, FLATS_Y = { B: 20, E: 5, A: 25 };
  function findDo(sharps, bare) {
    const W = 760, H = 230, sx = 14, sy = 56, sw = 330;
    // bare = inside the key-signature lesson, which names the key with letters; the choir lesson uses solfège (do, ti, fa).
    const home = bare ? 'the key' : 'do';
    let s = text(sx, 20, sharps ? `Sharp keys: ${home} is a half step above the last sharp` : `Flat keys: ${home} is the second-to-last flat`, { anchor: 'start', bold: true, size: 15 });
    s += staff5(sx, sy, sw) + WS.glyph('gClef', sx + 8, sy + 30, 10) + line(sx + sw, sy, sx + sw, sy + 40, 1.5, 0.9);
    const sigs = sharps ? [['F', 0], ['C', 15]] : [['B', 20], ['E', 5], ['A', 25]], ring = (i, label, dy, anchor) => { const cx = sx + 62 + i * 20 + 4; return `<ellipse cx="${cx}" cy="${sy + sigs[i][1]}" rx="9" ry="16" fill="none" stroke="currentColor" stroke-width="1.6"/>` + line(cx, sy + sigs[i][1] + 16, cx, sy + 76 + dy, 1.2, 0.6) + text(cx + (anchor === 'end' ? 4 : -4), sy + 92 + dy, label, { size: 12.5, bold: true, anchor }); };
    sigs.forEach(([, y], i) => { s += WS.glyph(sharps ? 'accidentalSharp' : 'accidentalFlat', sx + 62 + i * 20, sy + y, 10); });
    const syl = sharps ? ['ti', 'do'] : ['fa', 'mi', 're', 'do'], letters = sharps ? ['C♯', 'D'] : ['A♭', 'G', 'F', 'E♭'];
    const ex = sharps ? [[215, 15], [275, 10]] : [[215, 25], [245, 30], [275, 35], [305, 40]];
    ex.forEach(([x, y], i) => {
      const last = i === ex.length - 1;
      s += note(x, sy + y, 'q') + (bare ? pitchName(x, sy + 96, letters[i], last ? 18 : 15) : text(x, sy + 96, syl[i], { size: last ? 18 : 15, bold: true }));
    });
    s += sharps ? ring(1, 'last sharp (C♯)', 0, 'start') : ring(2, 'last flat (A♭)', 0, 'start') + ring(1, bare ? 'the key (E♭)' : 'do (E♭)', 22, 'end');
    const steps = bare
      ? (sharps ? [['1', 'Find the last sharp: C♯.', ''], ['2', 'Go up a half step: D.', 'That is the key.'], ['', 'D major', '']] : [['1', 'Find the last flat: A♭.', ''], ['2', 'The key is the flat before it: E♭.', 'That is, the second-to-last flat.'], ['', 'E♭ major', '']])
      : (sharps ? [['1', 'Find the last sharp: C♯.', 'It is ti.'], ['2', 'Go up a half step: D.', 'That is do.'], ['', 'D major: do is D.', '']] : [['1', 'Find the last flat: A♭. It is fa.', 'Count down: fa mi re do.'], ['2', 'Do is E♭, the second-to-last flat.', ''], ['', 'E♭ major: do is E♭.', '']]);
    steps.forEach(([n, a, b], i) => { const y = 64 + i * 46; s += (n ? `<circle cx="394" cy="${y - 5}" r="11" fill="${tint(215, 0.3)}" stroke="currentColor" stroke-width="1.4"/>` + text(394, y, n, { size: 14, bold: true }) : '') + text(414, y, a, { anchor: 'start', size: 15, bold: !n }) + (b ? text(414, y + 18, b, { anchor: 'start', size: 13, op: 0.85 }) : ''); });
    if (bare) return s;
    return wrap(W, H, sharps ? 'Finding do in D major: the last sharp C sharp is ti, so do is D, a half step up' : 'Finding do in E flat major: the last flat A flat is fa, count down fa mi re do, so do is E flat, the second-to-last flat', s);
  }

  // ---------- A short choir score with the choir markings numbered (breath mark, caesura, div., unis., solo, sotto voce, ostinato)
  function choirMarks() {
    const W = 780, H = 440, x0 = 70, sw = 340, tops = [80, 160, 240, 320], nx = i => x0 + 70 + i * 44;
    const parts = [['Soprano', 'g', [35, 36, 37, 36, 35, 34]], ['Alto', 'g', [32, 33, 34, 33, 32, 31]], ['Tenor', 't', [30, 31, 32, 31, 30, 29]], ['Bass', 'f', [21, 22, 21, 22, 21, 22]]];
    const badge = (n, x, y) => `<circle cx="${x}" cy="${y}" r="9" fill="${tint(215, 0.35)}" stroke="currentColor" stroke-width="1.4"/>` + text(x, y + 4.5, String(n), { size: 12, bold: true });
    let s = '';
    parts.forEach(([nm, c, ds], i) => {
      const t = tops[i];
      s += staff5(x0, t, sw) + line(x0 + sw, t, x0 + sw, t + 40, 1.5, 0.9) + text(2, t + 24, nm, { anchor: 'start', size: 12, bold: true });
      s += c === 'f' ? WS.glyph('fClef', x0 + 8, t + 10, 10) : WS.glyph('gClef', x0 + 8, t + 30, 10) + (c === 't' ? text(x0 + 16, t + 64, '8', { size: 13, bold: true }) : '');
      ds.forEach((d, j) => { s += note(nx(j), t + (c === 'f' ? bass(d) : treb(d)) * 5, 'q'); });
    });
    s += line(x0, tops[0], x0, tops[3] + 40, 1.5, 0.9) + rect(x0 - 12, tops[0], 4, tops[3] + 40 - tops[0], 'currentColor', 2);
    const bx = (nx(1) + nx(2)) / 2, cxm = (nx(4) + nx(5)) / 2, t0 = tops[0];
    // The soprano's stems rise well above its staff, so its markings sit higher than the others.
    s += stext(nx(0), t0 - 36, 'solo', { size: 15 }) + badge(5, nx(0) + 30, t0 - 41);
    s += `<path d="M${bx} ${t0 - 44} q4 0 4 5 q0 5 -5 9" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>` + badge(1, bx + 18, t0 - 41);
    s += line(cxm - 5, t0 - 32, cxm + 1, t0 - 46, 2.2, 1) + line(cxm + 2, t0 - 32, cxm + 8, t0 - 46, 2.2, 1) + badge(2, cxm + 24, t0 - 41);
    s += stext(nx(0), tops[1] - 8, 'div.', { size: 15 }) + badge(3, nx(0) + 28, tops[1] - 13);
    s += stext(nx(0), tops[2] - 8, 'unis.', { size: 15 }) + badge(4, nx(0) + 34, tops[2] - 13);
    s += stext(nx(0) + 10, tops[3] - 8, 'sotto voce', { size: 15 }) + badge(6, nx(0) + 76, tops[3] - 13);
    const ob = tops[3] + 52;
    s += `<path d="M${nx(0) - 12} ${ob - 8} V${ob} H${nx(5) + 12} V${ob - 8}" fill="none" stroke="currentColor" stroke-width="1.6"/>` + badge(7, (nx(0) + nx(5)) / 2, ob + 18);
    [['Breath mark', 'Breathe here, then go on.'], ['Caesura', 'Everyone stops together for a short silence.'], ['Divisi (div.)', 'One part splits into two or more parts.'], ['Unison (unis.)', 'Everyone sings the same melody.'],
      ['Solo and tutti', 'Solo: one singer alone. Tutti: everyone together.'], ['Sotto voce', 'Very softly, in a hushed voice.'], ['Ostinato', 'A short pattern repeated over and over.']].forEach(([a, b], i) => {
      const y = 44 + i * 54; s += badge(i + 1, 462, y) + text(482, y + 1, a, { anchor: 'start', bold: true, size: 14 });
      wrapWords(b, 40).forEach((ln, j) => { s += text(482, y + 18 + j * 14, ln, { anchor: 'start', size: 12.5, op: 0.85 }); });
    });
    return wrap(W, H, 'A choir score with numbered markings: 1 breath mark, 2 caesura, 3 divisi, 4 unison, 5 solo, 6 sotto voce, 7 ostinato', s);
  }

  // Naming a major key from its signature: the sharp rule and the flat rule together.
  const nameTheKey = () => wrap(760, 470, 'Naming a major key from its key signature: with sharps, go up a half step from the last sharp; with flats, the second-to-last flat is the key',
    findDo(true, true) + `<g transform="translate(0 235)">${findDo(false, true)}</g>`);

  // ---------- Rows of one bar each, with a note on the left saying what the bar shows (counting, note values, time signatures).
  const wrapWords = (str, n) => { const out = []; let cur = ''; str.split(' ').forEach(w => { if ((cur + ' ' + w).trim().length > n) { out.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }); if (cur) out.push(cur); return out; };
  // A count that is held or silent goes in brackets and lighter: "1 (2)".
  // The number sits under its note; the bracketed part follows it to the right.
  const countText = (cx, y, label, size) => {
    const i = label.indexOf('('), main = (i < 0 ? label : label.slice(0, i)).trim(), held = i < 0 ? '' : label.slice(i);
    return (main ? text(cx, y, main, { size, bold: true }) : '') + (held ? text(main ? cx + 5 + main.length * size * 0.32 : cx, y, held, { size, op: 0.55, anchor: main ? 'start' : 'middle' }) : '');
  };
  // items: { b: beat it starts on, k: w h q 8 16, label, dot, rest, tie (joined to the next), beam (group number) }
  function rowBar(x0, y, w, span, items) {
    const pad = 20, px = b => x0 + pad + (b / span) * (w - 2 * pad - 10), groups = {};
    let s = line(x0, y, x0 + w, y, 1.2, 0.7) + line(x0, y - 18, x0, y + 18, 1.4, 0.8) + line(x0 + w, y - 18, x0 + w, y + 18, 1.4, 0.8);
    items.forEach((it, i) => {
      const cx = px(it.b);
      if (it.beam != null) (groups[it.beam] = groups[it.beam] || { k: it.k, xs: [] }).xs.push(cx);
      else s += it.rest ? rest(cx, y, it.k) : note(cx, y, it.k);
      if (it.dot) s += `<circle cx="${cx + headW(it.k) / 2 + 5}" cy="${y - 4}" r="2.2"/>`;
      if (it.tie) { const nx = px(items[i + 1].b); s += `<path d="M${cx} ${y + 9} Q${(cx + nx) / 2} ${y + 24} ${nx} ${y + 9}" fill="none" stroke="currentColor" stroke-width="1.6"/>`; }
      s += countText(cx, y + 40, it.label, it.k === '16' ? 11.5 : 15);
    });
    Object.values(groups).forEach(g => { s += beamed(g.xs, y, g.k === '16' ? 2 : 1); });
    return s;
  }
  function stepRows(rows, label) {
    const W = 780, rowH = 96, textW = 270, H = rows.length * rowH + 8;
    let s = '';
    rows.forEach((r, i) => {
      const y0 = 4 + i * rowH, tx = r.sig ? 74 : 18, bw = (W - textW - 30) * (r.span ? r.span / 4 : 1);
      s += rect(4, y0, W - 8, rowH - 8, tint(215, i % 2 ? 0.07 : 0.13), 10);
      if (r.sig) s += [0, 1].map(j => `<text x="40" y="${y0 + 38 + j * 26}" ${SERIF} font-size="30" font-weight="700" text-anchor="middle">${r.sig[j]}</text>`).join('');
      s += text(tx, y0 + 26, r.title, { anchor: 'start', bold: true, size: 15 });
      wrapWords(r.body, r.sig ? 28 : 36).forEach((ln, j) => { s += text(tx, y0 + 46 + j * 15, ln, { anchor: 'start', size: 12.5, op: 0.85 }); });
      s += rowBar(textW + 10, y0 + 40, bw, r.span || 4, r.items);
    });
    return wrap(W, H, label, s);
  }
  const at = (list, k, labels, o = {}) => labels.split(' ').map((l, i) => Object.assign({ b: i * list, k, label: l }, o));
  const beamedRun = (k, step, labels) => labels.split(' ').map((l, i) => ({ b: i * step, k, label: l, beam: Math.floor(i * step) }));
  const countingSteps = () => stepRows([
    { title: 'Quarter notes', body: 'Each quarter note gets one number.', items: at(1, 'q', '1 2 3 4') },
    { title: 'Eighth notes', body: 'Two eighths share a beat. Say "and" (+) between the numbers.', items: beamedRun('8', 0.5, '1 + 2 + 3 + 4 +') },
    { title: 'Sixteenth notes', body: 'Four sixteenths share a beat: 1 e + a.', items: beamedRun('16', 0.25, '1 e + a 2 e + a 3 e + a 4 e + a') },
    { title: 'Half note', body: 'A half note lasts 2 beats. Say its number once; the held beat is silent.', items: [{ b: 0, k: 'h', label: '1 (2)' }, { b: 2, k: 'q', label: '3' }, { b: 3, k: 'q', label: '4' }] },
    { title: 'Dotted half note', body: 'The dot adds half its value: 2 + 1 = 3 beats.', items: [{ b: 0, k: 'h', dot: 1, label: '1 (2 3)' }, { b: 3, k: 'q', label: '4' }] },
    { title: 'Tied notes', body: 'A tie joins notes of the same pitch into one sound. Say only the first number.', items: [{ b: 0, k: 'h', tie: 1, label: '1 (2)' }, { b: 2, k: 'q', label: '(3)' }, { b: 3, k: 'q', label: '4' }] },
    { title: 'Rests', body: 'A rest is silence, but it keeps its number.', items: [{ b: 0, k: 'q', label: '1' }, { b: 1, k: 'q', rest: 1, label: '(2)' }, { b: 2, k: 'q', label: '3' }, { b: 3, k: 'q', label: '4' }] }],
    'Counting in 4/4, one kind of note at a time: quarters, eighths, sixteenths, a half note, a dotted half note, a tie and a rest, each with its count');
  const valueSteps = () => stepRows([
    { title: 'Dotted note', body: 'A dot adds half of the note\'s value: a dotted half is 2 + 1 = 3 beats.', items: [{ b: 0, k: 'h', dot: 1, label: '1 (2 3)' }, { b: 3, k: 'q', label: '4' }] },
    { title: 'Tied notes', body: 'A tie joins two notes of the same pitch: half + quarter = 3 beats.', items: [{ b: 0, k: 'h', tie: 1, label: '1 (2)' }, { b: 2, k: 'q', label: '(3)' }, { b: 3, k: 'q', label: '4' }] },
    { title: 'Syncopation', body: 'Some notes start between the beats, on the "+".', items: [{ b: 0, k: 'q', label: '1' }, { b: 1, k: '8', label: '2' }, { b: 1.5, k: 'q', label: '+ (3)' }, { b: 2.5, k: '8', label: '+' }, { b: 3, k: 'q', label: '4' }] }],
    'A dotted half note, a half note tied to a quarter note, and a syncopated bar, each with its count');
  const timeSigGuide = () => stepRows([
    { sig: [4, 4], title: 'Common time', body: '4 quarter-note beats. Sometimes written C.', items: at(1, 'q', '1 2 3 4') },
    { sig: [3, 4], title: 'Waltz time', body: '3 quarter-note beats.', span: 3, items: at(1, 'q', '1 2 3') },
    { sig: [2, 4], title: 'March time', body: '2 quarter-note beats.', span: 2, items: at(1, 'q', '1 2') },
    { sig: [6, 8], title: 'Six-eight time', body: '6 eighth notes, felt as 2 big beats of 3.', span: 3, items: beamedRun('8', 0.5, '1 2 3 4 5 6').map((it, i) => Object.assign(it, { beam: Math.floor(i / 3) })) }],
    'Common time signatures with a bar of each: 4/4, 3/4, 2/4 and 6/8, with the counts');

  // ---------- Major scales on the staff, each step marked whole (W) or half (H)
  function scaleStaffs() {
    const W = 700, H = 392, nx = i => 120 + i * 68, solf = 'do re mi fa sol la ti do'.split(' ');
    const scales = [
      { name: 'C major: no sharps or flats', y0: 74, steps: [50, 45, 40, 35, 30, 25, 20, 15], names: 'C D E F G A B C' },
      { name: 'G major: one sharp, F♯ (F is raised to keep the pattern)', y0: 270, steps: [30, 25, 20, 15, 10, 5, 0, -5], names: 'G A B C D E F♯ G' }];
    let s = '';
    scales.forEach(sc => {
      const { y0 } = sc, names = sc.names.split(' ');
      s += text(20, y0 - 52, sc.name, { anchor: 'start', bold: true, size: 15 }) + staff5(20, y0, 600) + WS.glyph('gClef', 30, y0 + 30, 10);
      if (sc.steps[0] === 50) s += line(nx(0) - 12, y0 + 50, nx(0) + 12, y0 + 50, 1.2, 0.8);
      sc.steps.forEach((dy, i) => {
        if (names[i] === 'F♯') s += WS.glyph('accidentalSharp', nx(i) - 24, y0 + dy, 10);
        s += head(nx(i), y0 + dy, 'w') + pitchName(nx(i), y0 + 76, names[i], 16) + text(nx(i), y0 + 94, String(i + 1), { size: 13, op: 0.75 }) + text(nx(i), y0 + 111, solf[i], { size: 13, bold: true, op: 0.9 });
        if (i < 7) {
          const half = i === 2 || i === 6, mx = (nx(i) + nx(i + 1)) / 2;
          s += `<path d="M${nx(i)} ${y0 - 14} Q${mx} ${y0 - 30} ${nx(i + 1)} ${y0 - 14}" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.6"/>`;
          s += (half ? rect(mx - 11, y0 - 42, 22, 18, tint(215, 0.55), 5) : '') + text(mx, y0 - 28, half ? 'H' : 'W', { size: 14, bold: true });
        }
      });
    });
    return wrap(W, H, 'Two major scales on the staff with each step marked whole or half: C major has half steps from E to F and from B to C; G major has half steps from B to C and from F sharp to G', s);
  }

  // ---------- Relative minor and major: la is the 6th note of the major scale
  function relativeKeys() {
    const W = 700, H = 372, cw = 76, cx = i => 30 + i * 83 + cw / 2, names = 'C D E F G A B C'.split(' '), solf = 'do re mi fa sol la ti do'.split(' ');
    let s = '';
    names.forEach((n, i) => {
      const hi = i === 0 || i === 5;
      s += rect(cx(i) - cw / 2, 46, cw, 60, tint(215, hi ? 0.5 : 0.12), 10, true) + pitchName(cx(i), 76, n, 24) + text(cx(i), 98, solf[i], { size: 14, bold: true });
    });
    s += text(cx(0), 30, 'major key: do', { bold: true, size: 14 }) + text(cx(5), 30, 'relative minor: la', { bold: true, size: 14 });
    s += `<path d="M${cx(5)} 116 V128 H${cx(7)} V116" fill="none" stroke="currentColor" stroke-width="1.6"/>` + text((cx(5) + cx(7)) / 2, 148, 'la, ti, do: 3 half steps', { size: 13, bold: true });
    s += text(30, 176, 'Major to minor: count down 3 half steps from do (or go to the 6th note).', { anchor: 'start', size: 14 }) + text(30, 198, 'Minor to major: count up 3 half steps from la.', { anchor: 'start', size: 14 });
    [['C major', 'A minor', 'no sharps or flats'], ['G major', 'E minor', '1 sharp'], ['D major', 'B minor', '2 sharps'], ['F major', 'D minor', '1 flat']].forEach(([a, b, k], i) => {
      const x = 10 + i * 172; s += card(x, 216, 164, 70) + text(x + 82, 244, a + ' = ' + b, { bold: true, size: 15 }) + text(x + 82, 268, k, { size: 13, op: 0.85 });
    });
    s += card(10, 302, 680, 56, 0.1) + text(350, 336, 'Parallel keys start on the same note: C major and C minor.', { size: 14 });
    return wrap(W, H, 'Finding the relative minor: it starts on la, the 6th note of the major scale, 3 half steps below do. C major and A minor share no sharps or flats; G major and E minor share one sharp', s);
  }

  WS.DIAGRAMS = {
    countingSteps: { title: 'Counting each kind of note', svg: countingSteps }, valueSteps: { title: 'Dots, ties and syncopation', svg: valueSteps }, timeSigGuide: { title: 'Common time signatures', svg: timeSigGuide },
    choirMarks: { title: 'Choir markings', svg: choirMarks }, scaleStaffs: { title: 'Major scales on the staff', svg: scaleStaffs }, relativeKeys: { title: 'Relative minor and major', svg: relativeKeys }, nameTheKey: { title: 'Naming a major key', svg: nameTheKey },
    restTree: { title: 'Rest tree', svg: restTree }, enharmonicPairs: { title: 'Enharmonic pairs', svg: enharmonicPairs }, timeSigAnatomy: { title: 'Parts of a time signature', svg: timeSigAnatomy },
    dynamics: { title: 'Dynamics', svg: dynamics }, tempo: { title: 'Tempo words', svg: tempo }, articulations: { title: 'Articulations', svg: articulations }, roadSigns: { title: 'Road signs', svg: roadSigns },
    transposingChart: { title: 'Transposing instruments', svg: transposingChart }, choirScore: { title: 'A choir score', svg: choirScore }, findDoSharps: { title: 'Finding do: sharp keys', svg: () => findDo(true) }, findDoFlats: { title: 'Finding do: flat keys', svg: () => findDo(false) },
    rhythmTree: { title: 'Rhythm tree', svg: rhythmTree }, countingGrid: { title: 'Counting grid', svg: countingGrid }, noteTable: { title: 'Note values', svg: noteTable },
    circleOfFifths: { title: 'Circle of fifths', svg: circleOfFifths }, keyboard: { title: 'Piano keyboard', svg: keyboard }, scaleSteps: { title: 'Major scale steps', svg: scaleSteps },
    instrumentFamilies: { title: 'Instrument families', svg: instrumentFamilies }, timeSigs: { title: 'Time signatures', svg: timeSigs }, orderOfAccidentals: { title: 'Order of sharps and flats', svg: orderOfAccidentals },
  };
  // The drawing helpers, so other printable sheets (res-sheets.js) look the same as these.
  WS.DRAW = { tint, wrap, text, line, rect, note, card, stext, staff5, pitchName };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // On paper (ink): no see-through shading or faded lines, which print grey and fuzzy. Text and lines print
  // solid black, light shading becomes a white box with a thin outline, and strong shading (what a picture
  // points out) a flat light grey.
  const inked = s => s.replace(/ opacity="0?\.\d+"/g, '').replace(/fill="hsla\(215,14%,55%,([\d.]+)\)"/g,
    (m, a) => Number(a) >= 0.25 ? 'fill="#dcdcdc"' : 'fill="#fff" stroke="#000" stroke-width="0.8"');
  WS.diagramHTML = (name, caption, ink) => {
    const d = Object.prototype.hasOwnProperty.call(WS.DIAGRAMS, name) && WS.DIAGRAMS[name];
    // The caption explains the picture, so it comes first.
    return d ? `${caption ? `<figcaption>${esc(caption)}</figcaption>` : ''}<div class="ws-diagram">${ink ? inked(d.svg()) : d.svg()}</div>` : '';
  };
})();
