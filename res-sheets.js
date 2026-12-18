'use strict';
/* More printable sheets for Setup → Resources (resources.js): string fingering charts, finger patterns, bowing marks,
   choir voice ranges, staff paper and a practice log. Drawn as plain SVG with the worksheet diagrams' own helpers
   (WS.DRAW from ws-diagrams.js) and music symbols (notation-glyphs.js), so they match those sheets, print sharply,
   follow dark mode and need nothing downloaded.
     WS.SHEETS[name] = { title, svg() }
   resources.js loads this after notation-glyphs.js and ws-diagrams.js. */
var WS = globalThis.WS || (globalThis.WS = {});

(() => {
  const { tint, wrap, text, line, rect, note, card, stext, pitchName } = WS.DRAW;

  // ---------- pitches: 'G3' → a MIDI number, and a MIDI number spelled with sharps or flats
  const LET = 'CDEFGAB', SEMI = [0, 2, 4, 5, 7, 9, 11];
  const SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'], FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
  const midiOf = p => 12 * (Number(p.slice(-1)) + 1) + SEMI[LET.indexOf(p[0])];
  // step = the note's place on the staff counted in letter names (C0 = 0), so ledger lines and clefs can be worked out.
  function spell(m, flat) {
    const name = (flat ? FLAT : SHARP)[m % 12];
    return { name, step: (Math.floor(m / 12) - 1) * 7 + LET.indexOf(name[0]) };
  }
  const stepOf = p => Number(p.slice(-1)) * 7 + LET.indexOf(p[0]);

  // ---------- a staff with its clef, and whole notes on it with their ledger lines and sharps or flats
  // [bottom line's step, clef symbol, the line the clef sits on (steps above the bottom line)]
  const CLEF = { treble: [30, 'gClef', 2], bass: [18, 'fClef', 6], alto: [24, 'cClef', 4] };
  function staffAt(x, top, w, clef, sp = 10) {
    const [bottom, g, on] = CLEF[clef], y = p => top + (bottom + 8 - p) * sp / 2;
    const s = [0, 1, 2, 3, 4].map(i => line(x, top + i * sp, x + w, top + i * sp, 1.2, 0.7)).join('') + WS.glyph(g, x + 6, y(bottom + on), sp);
    return { s, y, bottom, sp };
  }
  function wholeAt(st, x, step, name) {
    const sp = st.sp, hw = WS.GLYPH_W.noteheadWhole * sp, y = st.y(step), ledger = q => line(x - hw / 2 - 5, st.y(q), x + hw / 2 + 5, st.y(q), 1.2, 0.8);
    let s = '';
    for (let q = st.bottom - 2; q >= step; q -= 2) s += ledger(q);
    for (let q = st.bottom + 10; q <= step; q += 2) s += ledger(q);
    s += WS.glyph('noteheadWhole', x - hw / 2, y, sp);
    const a = name[1] === '♯' ? 'accidentalSharp' : name[1] === '♭' ? 'accidentalFlat' : '';
    return a ? s + WS.glyph(a, x - hw / 2 - WS.GLYPH_W[a] * sp - 3, y, sp) : s;
  }
  // A string drawn in pieces so it stops at each finger circle and never runs through a note name.
  function strand(xAt, y0, y1, dots, r, w) {
    let s = '', from = y0;
    for (const d of [...dots].sort((a, b) => a - b)) { if (d - r > from) s += line(xAt(from), from, xAt(d - r), d - r, w, 0.85); from = d + r; }
    return from < y1 ? s + line(xAt(from), from, xAt(y1), y1, w, 0.85) : s;
  }
  const circle = (x, y, r, dashed) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${dashed ? 'none' : tint(0, 0.2)}" stroke="currentColor" stroke-width="1.6"${dashed ? ' stroke-dasharray="4 3"' : ''}/>`;

  // ---------- 1. String fingering charts, first position: the fingerboard with tapes, and each string's notes on its staff
  // spots: [half steps above the open string, finger]. A spot 1 or 3 half steps up is spelled with a flat (B♭, F, C), the rest with sharps.
  const VLN = [[2, '1'], [3, 'low 2'], [4, 'high 2'], [5, '3'], [7, '4']];
  const STR = {
    violin: { name: 'Violin', open: ['G3', 'D4', 'A4', 'E5'], clef: 'treble', spots: VLN, tapes: [2, 4, 5], foot: 'Tapes mark 1, high 2 and 3. Low 2 sits right next to 1.' },
    viola: { name: 'Viola', open: ['C3', 'G3', 'D4', 'A4'], clef: 'alto', spots: VLN, tapes: [2, 4, 5], foot: 'Tapes mark 1, high 2 and 3. Low 2 sits right next to 1.' },
    cello: { name: 'Cello', open: ['C2', 'G2', 'D3', 'A3'], clef: 'bass', spots: [[2, '1'], [3, '2'], [4, '3'], [5, '4']], tapes: [2, 4, 5], foot: 'Tapes mark 1, 3 and 4. Each finger is a half step from the next.' },
    bass: { name: 'String bass', open: ['E1', 'A1', 'D2', 'G2'], written: 12, clef: 'bass', spots: [[2, '1'], [3, '2'], [4, '4']], tapes: [2, 4], foot: 'Tapes mark 1 and 4. Half position puts 1 a half step above the open string. Bass sounds an octave lower than written.' },
  };
  function fingerChart(id) {
    const c = STR[id], W = 760, H = 690, max = c.spots[c.spots.length - 1][0], unit = Math.min(100, 430 / max), nut = 84, bot = nut + unit * max + 40, cx = 225;
    const gap = y => 38 + 14 * (y - nut) / (bot - nut), xAt = i => y => cx + (i - 1.5) * gap(y), edge = (y, side) => cx + side * (1.5 * gap(y) + 24);
    const yAt = k => nut + k * unit, flat = k => k === 1 || k === 3, low = k => c.spots.some(([kk, f]) => kk === k && f === 'low 2');
    let s = text(30, 24, 'First position', { anchor: 'start', bold: true, size: 15 });
    // The fingerboard, its tapes, and the dashed line where low 2 goes.
    s += `<path d="M${edge(nut, -1)} ${nut} L${edge(nut, 1)} ${nut} L${edge(bot, 1)} ${bot} L${edge(bot, -1)} ${bot}Z" fill="${tint(0, 0.12)}"/>`;
    c.tapes.forEach(k => { const y = yAt(k); s += rect(edge(y, -1), y - 4.5, edge(y, 1) - edge(y, -1), 9, tint(0, 0.5), 2); });
    c.spots.forEach(([k]) => { if (low(k)) { const y = yAt(k); s += `<line x1="${edge(y, -1)}" y1="${y}" x2="${edge(y, 1)}" y2="${y}" stroke="currentColor" stroke-width="1.4" stroke-dasharray="6 5" opacity="0.6"/>`; } });
    s += line(edge(nut, -1), nut, edge(nut, 1), nut, 6, 0.9) + text(30, nut - 10, 'open', { anchor: 'start', bold: true, size: 14 });
    c.open.forEach((o, i) => {
      const x = xAt(i), m = midiOf(o);
      s += pitchName(x(nut), nut - 12, o[0], 20) + strand(x, nut, bot, c.spots.map(([k]) => yAt(k)), 17, 2.8 - i * 0.45);
      c.spots.forEach(([k]) => { const y = yAt(k); s += circle(x(y), y, 17, low(k)) + pitchName(x(y), y + 5, spell(m + k, flat(k)).name, 14); });
    });
    c.spots.forEach(([k, f]) => { s += text(30, yAt(k) + 5, f, { anchor: 'start', bold: true, size: 14 }); });
    // Each string's notes on its own staff, open string first, with the finger under each note.
    const x0 = 390, sw = 362, n = c.spots.length + 1, dx = (sw - 76) / n;
    c.open.forEach((o, i) => {
      const by = 46 + i * 150, st = staffAt(x0, by + 52, sw, c.clef), m = midiOf(o) + (c.written || 0);
      s += text(x0, by + 18, o[0] + ' string', { anchor: 'start', bold: true, size: 15 }) + st.s;
      [[0, '0']].concat(c.spots).forEach(([k, f], j) => {
        const x = x0 + 70 + dx * (j + 0.5), p = spell(m + k, flat(k));
        s += wholeAt(st, x, p.step, p.name) + text(x, by + 52 + 92, f, { size: f.length > 1 ? 11 : 13, bold: true, op: 0.85 });
      });
    });
    s += text(W / 2, H - 12, c.foot, { size: c.foot.length > 90 ? 12 : 13, op: 0.85 });
    const label = `${c.name} fingering chart in first position: the ${c.open.map(o => o[0]).join(' ')} strings, with the note each finger plays and those notes on the staff`;
    return wrap(W, H, label, s);
  }

  // ---------- 2. Finger patterns (violin and viola): where the fingers go for each pattern, shown on the A string
  function fingerPatterns() {
    const W = 760, H = 600, nut = 150, unit = 54, pats = [
      ['2 and 3 together', 'high 2', [2, 4, 5, 7]], ['1 and 2 together', 'low 2', [2, 3, 5, 7]],
      ['3 and 4 together', 'high 3', [2, 4, 6, 7]], ['Open and 1 together', 'low 1', [1, 3, 5, 7]]];
    let s = text(W / 2, 22, 'Shown on the A string. Fingers that touch are a half step apart; a gap between fingers is a whole step.', { size: 13, op: 0.85 });
    pats.forEach(([nm, sub, offs], c) => {
      const x = 95 + c * 190, ys = offs.map(k => nut + k * unit), all = [0].concat(offs);
      s += card(x - 88, 40, 176, H - 50, 0.06) + text(x, 68, nm, { bold: true, size: 15 }) + text(x, 88, sub, { size: 13, op: 0.8 });
      // Fingers a half step apart sit together on one shaded strip.
      for (let j = 1; j < all.length; j++) if (all[j] - all[j - 1] === 1) {
        const y0 = all[j - 1] ? nut + all[j - 1] * unit - 24 : nut + 6, y1 = nut + all[j] * unit + 24;   // from the nut when the open string is one of the two
        s += rect(x - 24, y0, 48, y1 - y0, tint(0, 0.3), 24);
      }
      s += pitchName(x, nut - 14, 'A', 18) + line(x - 26, nut, x + 26, nut, 6, 0.9) + strand(() => x, nut, nut + 7 * unit + 40, ys, 17, 2.2);
      offs.forEach((k, j) => { s += circle(x, ys[j], 17) + text(x, ys[j] + 5, String(j + 1), { size: 15, bold: true }) + pitchName(x + 50, ys[j] + 5, spell(69 + k, k === 1 || k === 3).name, 15); });
    });
    return wrap(W, H, 'Four finger patterns on the A string: 2 and 3 together (B, C sharp, D, E), 1 and 2 together (B, C, D, E), 3 and 4 together (B, C sharp, D sharp, E), and open and 1 together (B flat, C, D, E)', s);
  }

  // ---------- 3. Bowing marks, laid out like the Articulations diagram
  function bowingMarks() {
    const W = 760, H = 300, cw = 176, ch = 140, hd = (x, y) => note(x, y, 'q'), dot = (x, y) => `<circle cx="${x}" cy="${y}" r="2.4" fill="currentColor"/>`, cells = [
      ['Down bow', 'from the frog toward the tip', cx => `<path d="M${cx - 15} 84 V44 H${cx + 15} V84" fill="none" stroke="currentColor" stroke-width="3"/>` + rect(cx - 16.5, 42, 33, 9, 'currentColor', 0)],
      ['Up bow', 'from the tip toward the frog', cx => `<path d="M${cx - 14} 42 L${cx} 86 L${cx + 14} 42" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>`],
      ['Slur', 'several notes in one bow', cx => hd(cx - 32, 78) + hd(cx + 32, 66) + `<path d="M${cx - 26} 40 Q${cx} 18 ${cx + 38} 28" fill="none" stroke="currentColor" stroke-width="1.8"/>`],
      ['Hooked bowing', 'one bow, a stop between', cx => note(cx - 28, 68, 'q') + dot(cx - 14, 65) + note(cx + 28, 68, '8') + dot(cx - 28, 82) + dot(cx + 28, 82) + `<path d="M${cx - 30} 90 Q${cx} 106 ${cx + 30} 90" fill="none" stroke="currentColor" stroke-width="1.8"/>`],
      ['Staccato', 'short: stop the bow', cx => hd(cx, 78) + dot(cx, 94)],
      ['Tenuto', 'hold it: keep the bow moving', cx => hd(cx, 78) + line(cx - 7, 94, cx + 7, 94, 2.2, 1)],
      ['Pizzicato', 'pluck the string', cx => stext(cx, 74, 'pizz.', { size: 36 })],
      ['Arco', 'play with the bow again', cx => stext(cx, 74, 'arco', { size: 36 })]];
    let s = '';
    cells.forEach(([nm, mean, draw], i) => { const x = 8 + (i % 4) * 188, y = 8 + (i >> 2) * 150; s += card(x, y, cw, ch, 0.1) + `<g transform="translate(${x} ${y})">${draw(cw / 2)}</g>` + text(x + cw / 2, y + 118, nm, { size: 15, bold: true }) + text(x + cw / 2, y + 134, mean, { size: 11.5, op: 0.8 }); });
    return wrap(W, H, 'Bowing marks: down bow, up bow, slur, hooked bowing, staccato, tenuto, pizzicato and arco', s);
  }

  // ---------- 4. Choir voice ranges on the grand staff, and the same ranges over a keyboard
  // [name, comfortable school low, comfortable school high, full choral low, full choral high]
  const VOICES = [['Soprano', 'C4', 'G5', 'C4', 'A5'], ['Alto', 'G3', 'C5', 'F3', 'D5'], ['Tenor', 'C3', 'G4', 'C3', 'A4'], ['Bass', 'F2', 'C4', 'E2', 'E4']];
  function vocalRanges() {
    const W = 760, H = 600, gx = 90, gw = 650, treble = staffAt(gx, 40, gw, 'treble', 12), bass = staffAt(gx, 170, gw, 'bass', 12);
    // Middle C and above go on the treble staff, the rest on the bass staff.
    const place = n => { const p = stepOf(n), st = p >= 28 ? treble : bass; return { st, p, y: st.y(p) }; };
    const rrect = (x0, y0, x1, y1, rL, rR, rT, rB) => {
      const tl = rL || rT, tr = rR || rT, br = rR || rB, bl = rL || rB;
      return `M${x0 + tl} ${y0} H${x1 - tr} Q${x1} ${y0} ${x1} ${y0 + tr} V${y1 - br} Q${x1} ${y1} ${x1 - br} ${y1} H${x0 + bl} Q${x0} ${y1} ${x0} ${y1 - bl} V${y0 + tl} Q${x0} ${y0} ${x0 + tl} ${y0}Z`;
    };
    let s = treble.s + bass.s + line(gx, 40, gx, 218, 1.8, 0.9) + line(gx + gw, 40, gx + gw, 218, 1.8, 0.9);
    s += `<path d="M${gx - 6} 40 C${gx - 22} 70 ${gx - 6} 112 ${gx - 20} 129 C${gx - 6} 146 ${gx - 22} 188 ${gx - 6} 218" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>`;
    VOICES.forEach(([nm, lo, hi, flo, fhi], i) => {
      const x = gx + 175 + i * 130, a = place(lo), b = place(hi), fa = place(flo), fb = place(fhi);
      const fy0 = fb.y + 8, fy1 = fa.y - 8, y0 = fb.y < b.y ? b.y + 10 : fy0, y1 = fa.y > a.y ? a.y - 10 : fy1, hw = 4.5, t = 0.75;
      s += `<path d="${rrect(x - hw, y0, x + hw, y1, 0, 0, fb.y < b.y ? 0 : 4, fa.y > a.y ? 0 : 4)}" fill="${tint(0, 0.45)}"/>`;
      if (fb.y < b.y) s += `<path d="M${x - hw + t} ${y0} V${fy0 + 4} Q${x - hw + t} ${fy0 + t} ${x} ${fy0 + t} Q${x + hw - t} ${fy0 + t} ${x + hw - t} ${fy0 + 4} V${y0}" fill="none" stroke="currentColor" stroke-width="1.5"/>`;
      if (fa.y > a.y) s += `<path d="M${x - hw + t} ${y1} V${fy1 - 4} Q${x - hw + t} ${fy1 - t} ${x} ${fy1 - t} Q${x + hw - t} ${fy1 - t} ${x + hw - t} ${fy1 - 4} V${y1}" fill="none" stroke="currentColor" stroke-width="1.5"/>`;
      s += wholeAt(fa.st, x, fa.p, flo) + wholeAt(fb.st, x, fb.p, fhi);
      s += text(x, 258, nm, { bold: true, size: 15 }) + text(x, 275, `${lo} to ${hi}`, { size: 13, op: 0.85 }) + text(x, 291, `full: ${flo} to ${fhi}`, { size: 11.5, op: 0.75 });
    });
    // The keyboard from E2 to A5, with one bar above it for each voice.
    const whites = []; for (let m = midiOf('E2'); m <= midiOf('A5'); m++) if (SEMI.includes(m % 12)) whites.push(m);
    const kx = 20, kw = (W - 40) / whites.length, ktop = 432, keyX = m => kx + whites.indexOf(m) * kw;
    VOICES.forEach(([nm, lo, hi, flo, fhi], i) => {
      const y = 314 + i * 28, bh = 22, t = 0.75, x0 = keyX(midiOf(lo)), x1 = keyX(midiOf(hi)) + kw, fx0 = keyX(midiOf(flo)), fx1 = keyX(midiOf(fhi)) + kw;
      s += `<path d="${rrect(x0, y, x1, y + bh, fx0 < x0 ? 0 : 6, fx1 > x1 ? 0 : 6, 0, 0)}" fill="${tint(0, 0.45)}"/>`;
      if (fx0 < x0) s += `<path d="M${x0} ${y + t} H${fx0 + 6} Q${fx0 + t} ${y + t} ${fx0 + t} ${y + 6} V${y + bh - 6} Q${fx0 + t} ${y + bh - t} ${fx0 + 6} ${y + bh - t} H${x0}" fill="none" stroke="currentColor" stroke-width="1.5"/>`;
      if (fx1 > x1) s += `<path d="M${x1} ${y + t} H${fx1 - 6} Q${fx1 - t} ${y + t} ${fx1 - t} ${y + 6} V${y + bh - 6} Q${fx1 - t} ${y + bh - t} ${fx1 - 6} ${y + bh - t} H${x1}" fill="none" stroke="currentColor" stroke-width="1.5"/>`;
      s += text(x0 + 8, y + 16, nm, { anchor: 'start', bold: true, size: 13 });
    });
    whites.forEach((m, i) => {
      const x = kx + i * kw, c = m % 12 === 0;
      s += `<rect x="${x}" y="${ktop}" width="${kw}" height="130" fill="${m === 60 ? tint(45, 0.4) : 'rgba(255,255,255,0.92)'}" stroke="#222" stroke-width="1.2"/>`;
      if (c) s += text(x + kw / 2, ktop + 120, 'C' + (m / 12 - 1), { size: 11, bold: true, fill: '#222' });
    });
    whites.forEach((m, i) => { if (i && !SEMI.includes((m - 1) % 12)) s += `<rect x="${kx + i * kw - kw * 0.3}" y="${ktop}" width="${kw * 0.6}" height="80" rx="2" fill="#222"/>`; });
    s += text(W / 2, H - 12, 'Solid: comfortable for most school singers. Outline: the full choral range. C4 is middle C.', { size: 12.5, op: 0.85 });
    return wrap(W, H, 'Choir voice ranges (comfortable and full choral): soprano C4 to G5 (full C4 to A5), alto G3 to C5 (full F3 to D5), tenor C3 to G4 (full C3 to A4), bass F2 to C4 (full E2 to E4), on the grand staff and over a keyboard', s);
  }

  // ---------- 5. Staff paper: ten empty staves with wide spaces for young writers
  function staffPaper() {
    const W = 760, H = 900, n = 10, gap = H / n, sp = 12;
    let s = '';
    for (let i = 0; i < n; i++) {
      const t = gap * i + (gap - 4 * sp) / 2;
      for (let j = 0; j < 5; j++) s += line(8, t + j * sp, W - 8, t + j * sp, 1.3, 0.8);
      s += line(8, t, 8, t + 4 * sp, 1.5, 0.9) + line(W - 8, t, W - 8, t + 4 * sp, 1.5, 0.9);
    }
    return wrap(W, H, 'Staff paper: ten empty five-line staves', s);
  }

  // ---------- 6. Practice log: a week of minutes, what was practiced and a parent's initials
  function practiceLog() {
    const W = 760, H = 900, x0 = 10, x1 = 750, cols = [x0, 130, 240, 620, x1], top = 60, head = 40, rowH = 86;
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], foot = top + head + days.length * rowH, end = foot + 56;
    let s = text(x0, 30, 'Week of', { anchor: 'start', bold: true, size: 15 }) + line(80, 33, 290, 33, 1.2, 0.7) + text(320, 30, 'My goal', { anchor: 'start', bold: true, size: 15 }) + line(386, 33, x1, 33, 1.2, 0.7);
    s += rect(x0, top, x1 - x0, head, tint(0, 0.16), 0);
    ['Day', 'Minutes', 'What I practiced', 'Parent initials'].forEach((t, i) => { s += text((cols[i] + cols[i + 1]) / 2, top + 26, t, { bold: true, size: 15 }); });
    days.forEach((d, i) => { s += text(x0 + 12, top + head + i * rowH + 50, d, { anchor: 'start', bold: true, size: 15 }); });
    s += text(x0 + 12, foot + 35, 'Total', { anchor: 'start', bold: true, size: 15 }) + text(cols[2] + 12, foot + 35, 'Teacher check', { anchor: 'start', size: 13, op: 0.6 });
    for (let r = 0; r <= days.length + 1; r++) { const y = r === 0 ? top : top + head + (r - 1) * rowH; s += line(x0, y, x1, y, 1.4, 0.6); }
    s += line(x0, foot, x1, foot, 1.4, 0.6) + line(x0, end, x1, end, 1.4, 0.6);
    cols.forEach(x => { s += line(x, top, x, end, 1.4, 0.6); });
    s += text(x0, end + 46, 'One thing that got better this week:', { anchor: 'start', bold: true, size: 15 }) + line(x0, end + 84, x1, end + 84, 1.2, 0.6) + line(x0, end + 124, x1, end + 124, 1.2, 0.6);
    return wrap(W, H, 'Weekly practice log: for each day, the minutes practiced, what was practiced and a parent’s initials, with a total and a line for one thing that got better', s);
  }

  WS.SHEETS = {
    violinFingers: { title: 'Violin fingering chart', svg: () => fingerChart('violin') }, violaFingers: { title: 'Viola fingering chart', svg: () => fingerChart('viola') },
    celloFingers: { title: 'Cello fingering chart', svg: () => fingerChart('cello') }, bassFingers: { title: 'String bass fingering chart', svg: () => fingerChart('bass') },
    fingerPatterns: { title: 'Finger patterns', svg: fingerPatterns }, bowingMarks: { title: 'Bowing marks', svg: bowingMarks },
    vocalRanges: { title: 'Choir voice ranges', svg: vocalRanges }, staffPaper: { title: 'Staff paper', svg: staffPaper }, practiceLog: { title: 'Practice log', svg: practiceLog },
  };
})();
