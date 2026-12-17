'use strict';
/* Interactive worksheets: drawing a worksheet and collecting answers.
   WS.draw(el, notation) engraves one staff (VexFlow). WS.mount(host, opts) shows a whole worksheet.
   opts: { title, blocks (finished questions), practice (true = check as you go, false = turn in at the end), onSubmit(answers, result) } */
var WS = typeof WS === 'undefined' ? {} : WS;

WS.esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Big symbols from the symbol bank, one box each. A stacked time signature (top mark, digits, bottom mark,
// digits) is several characters but one symbol. Bravura Text gives its digits no width (they are made to
// sit over the staff), so the box gets the width of its widest number, or the next symbol would cover it.
WS.symParts = s => String(s || '').match(/[-]+[-]+|[\s\S]/gu) || [];
WS.symWidth = c => c.length > 1 && c[0] === '' ? Math.max(...c.slice(1).split('').map(x => x.length)) * 0.36 : 0;   // in em
WS.symHTML = c => `<span${WS.symWidth(c) ? ` style="min-width:${WS.symWidth(c).toFixed(2)}em"` : ''}>${WS.esc(c)}</span>`;
WS.symsHTML = (s, cls = 'ws-syms') => `<div class="${cls}">${WS.symParts(s).map(WS.symHTML).join('')}</div>`;

// ---------- the staff. notation = { clef, keySig?, time?, notes?: [[note, ...], ...], durs? }
// Each inner list of notes is one note or a stacked chord. durs (optional, same length) gives each one's length:
// 'w' 'h' 'q' '8' '16', with 'd' for a dot and 'r' for a rest ('qd', '8r'). Without durs every note is a whole note
// on one long staff, as the question sets have always drawn. With time ('3/4'), barlines go in and long music wraps.
// (How many beats each length gets, WS.durBeats, is in ws-format.js: the rhythm questions use it on the server too.)

// Split the notes into measures by the time signature (no time = one measure holding everything).
function wsMeasures(nt) {
  const n = (nt.notes || []).length, all = [...Array(n).keys()];
  if (nt.each) return all.map(i => [i]);   // a lesson's chart of note values: one bar each, so a whole note doesn't crowd out the rest
  const m = /^(\d+)\/(\d+)$/.exec(nt.time || '');
  if (!m || !nt.durs) return [all];
  const cap = Number(m[1]) * 4 / Number(m[2]), out = [[]];
  let used = 0;
  all.forEach(i => {
    if (used >= cap - 1e-6) { out.push([]); used = 0; }
    out[out.length - 1].push(i); used += WS.durBeats(nt.durs[i]);
  });
  return out;
}

// A lesson example's labels ("E", "1", "M3") sit in one row centered under their notes: below the staff, or
// lower when a note (or its stem) hangs below it, so middle C's label doesn't sit on top of it.
function wsLabelRow(el, notes, stave, texts) {
  const bottom = sn => { let b = Math.max(...sn.getYs()); if (sn.hasStem()) { const e = sn.getStemExtents(); b = Math.max(b, e.topY, e.baseY); } return b; };
  const y = Math.max(stave.getYForLine(4) + 26, ...notes.map(sn => bottom(sn) + 22));
  notes.forEach((sn, k) => wsLabel(el, sn, y, texts[k]));
}
function wsLabel(el, sn, y, text) {
  const svg = el.querySelector('svg');
  if (!text || !svg) return;
  const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  t.setAttribute('x', (sn.getNoteHeadBeginX() + sn.getNoteHeadEndX()) / 2);
  t.setAttribute('y', y);
  t.setAttribute('text-anchor', 'middle');
  t.setAttribute('font-family', 'Arial, sans-serif'); t.setAttribute('font-size', '13'); t.setAttribute('font-weight', 'bold');
  t.textContent = WS.show(text);
  svg.appendChild(t);
}

// Draws the staff and returns where things landed, so the click-to-place editor can tell what was clicked:
// { staves: [{ x, w, top, gap }], notes: [{ x, staff }] } (top = y of the top line, gap = space between lines).
WS.draw = (el, nt, o = {}) => {
  const VF = window.Vex && Vex.Flow;
  el.innerHTML = '';
  if (!VF) { el.textContent = '(notation not loaded)'; return null; }
  const groups = nt.notes || [], durs = nt.durs;
  // A rhythm staff (rhythm questions) is one line with a percussion clef: just the lengths, no pitches to misread.
  const rhythm = !!nt.rhythm, clef = rhythm ? 'percussion' : nt.clef || 'treble';
  const keyAcc = l => WS.keyAcc(nt.keySig, l);
  const measures = wsMeasures(nt), head = 60 + (nt.keySig ? 14 * 7 : 0), timeW = nt.time ? 30 : 0;
  // How wide each measure wants to be; old-style whole notes keep their roomy spacing.
  // o.fit (lesson pictures) squeezes a long run of notes into that width, so every example comes out the same size.
  const fitW = o.fit ? Math.max(70, o.fit - head - timeW - 6) : Infinity;
  const mw = ms => durs ? 40 + ms.reduce((s, i) => s + (WS.durBeats(durs[i]) >= 2 ? 50 : 36), 0) : Math.min(30 + ms.length * 80, fitW);
  const maxW = o.width || 640;
  const systems = [[]];
  let rowW = head + timeW;
  measures.forEach((ms, k) => {
    // A chart of one note per bar uses equal bars that shrink to share one row, not a lone last bar on a second row.
    const w = nt.each ? Math.max(70, Math.min(90, (maxW - head) / measures.length)) : Math.max(mw(ms), 70);
    if (k && systems[systems.length - 1].length && rowW + w > maxW && durs) { systems.push([]); rowW = head; }
    systems[systems.length - 1].push({ ms, w }); rowW += w;
  });
  const sysW = s => s.reduce((a, m) => a + m.w, 0) + head + (s === systems[0] ? timeW : 0);
  // A short staff stretches to minWidth (the editor wants room to click to the right of the last note).
  const lastRow = systems[systems.length - 1], spare = (o.minWidth || 0) - sysW(lastRow);
  if (spare > 0 && lastRow.length) { const m = lastRow[lastRow.length - 1]; m.fit = m.w; m.w += spare; }   // notes keep their spacing
  // One line needs less height: the row moves up so its line sits where the stems and beams have room.
  // Lesson examples label each note underneath ("E", "1", "M3"), which needs room below the staff.
  const labels = Array.isArray(nt.labels) && nt.labels.some(Boolean) ? nt.labels : null;
  const W = Math.max(o.minWidth || 0, ...systems.map(sysW)) + 6, rowH = (rhythm ? 80 : 120) + (labels ? 40 : 0), top = rhythm ? -15 : 25, H = (rhythm ? 0 : 20) + systems.length * rowH;
  const r = new VF.Renderer(el, VF.Renderer.Backends.SVG);
  r.resize(W, H);
  el.querySelector('svg')?.setAttribute('viewBox', `0 0 ${W} ${H}`);   // so it shrinks to fit narrow screens and paper
  const ctx = r.getContext(), layout = { staves: [], notes: [] }, rendered = [];
  systems.forEach((sys, si) => {
    let x = 2;
    sys.forEach((m, mi) => {
      const first = mi === 0, w = m.w + (first ? head + (si === 0 ? timeW : 0) : 0);
      const stave = new VF.Stave(x, top + si * rowH, w);
      if (rhythm && stave.setConfigForLines) stave.setConfigForLines([0, 1, 2, 3, 4].map(i => ({ visible: i === 2 })));
      if (first) { stave.addClef(clef); if (nt.keySig) stave.addKeySignature(nt.keySig); }
      if (first && si === 0 && nt.time) stave.addTimeSignature(nt.time);
      // A symbol picture (ws-marks.js) adds its marking in three steps: the staff, the notes, then what joins them.
      const mark = nt.mark && WS.drawMark ? (phase, more) => WS.drawMark(phase, nt.mark, Object.assign({ VF, ctx, stave, m: measures.indexOf(m.ms), bars: measures.length }, more)) : () => {};
      mark('stave');
      stave.setContext(ctx).draw();
      layout.staves.push({ x, w, top: stave.getYForLine(0), gap: stave.getSpacingBetweenLines(), row: si });
      // With a key signature, a note shows a sign only when it differs from the key (or from an earlier note
      // on the same line or space in this measure), as in printed music: F♯ in D major needs none, F needs a natural.
      // Without one, every sharp or flat is drawn, as before.
      const inBar = {};
      const accSign = n => {
        const sign = a => a > 0 ? '#'.repeat(a) : a < 0 ? 'b'.repeat(-a) : 'n';
        if (!nt.keySig && !nt.time) return n.acc ? sign(n.acc) : null;
        const spot = n.l + n.oct, now = spot in inBar ? inBar[spot] : keyAcc(n.l);
        inBar[spot] = n.acc;
        return n.acc === now ? null : sign(n.acc);
      };
      const dia = n => n.oct * 7 + WS.LETTERS.indexOf(n.l);
      const arts = Array.isArray(nt.arts) ? nt.arts : null;
      const notes = m.ms.map(i => {
        const d = (durs && durs[i]) || 'w', rest = d.includes('r'), dot = d.includes('d');
        const g = rest ? groups[i] : groups[i].slice().sort((a, b) => dia(a) - dia(b));
        const sn = new VF.StaveNote({ clef, keys: rest && !rhythm ? ['r/4'] : g.map(WS.vexKey), duration: d.replace(/[dr]/g, '') + (rest ? 'r' : ''), dots: dot ? 1 : 0, ...(rhythm ? { stem_direction: 1 } : { auto_stem: true }) });
        if (dot) sn.addDotToAll();
        if (!rest) g.forEach((n, j) => { const a = accSign(n); if (a) sn.addAccidental(j, new VF.Accidental(a)); });
        if (o.selected === i) {
          if (g.length > 1 && Number.isInteger(o.selectedNote) && o.selectedNote >= 0 && o.selectedNote < g.length) {
            sn.setStyle({ fillStyle: '#7da0fa', strokeStyle: '#7da0fa' });
            sn.setKeyStyle(o.selectedNote, { fillStyle: '#1d4ed8', strokeStyle: '#1d4ed8' });
          } else sn.setStyle({ fillStyle: '#3b6cf6', strokeStyle: '#3b6cf6' });
        }
        rendered[i] = { sn, g, rest, sys: si, art: !rest && arts ? arts[i] : '' };
        return sn;
      });
      if (notes.length) {
        mark('notes', { notes });
        const beats = durs ? Math.max(1, m.ms.reduce((s, i) => s + WS.durBeats(durs[i]), 0)) : 4 * notes.length;
        const voice = new VF.Voice({ num_beats: beats * 4, beat_value: 16 }).setMode(VF.Voice.Mode.SOFT).addTickables(notes);
        // In 3/8, 6/8, 9/8 and 12/8 the beat is a dotted quarter, so eighths beam in threes, not pairs (VexFlow's default).
        const compound = /^(3|6|9|12)\/8$/.test(nt.time || '');
        // Beams join only the eighths and sixteenths inside one beat, counted from the start of the bar, so the beat
        // always shows (beat preservation). VexFlow's own grouping loses count after a dotted note and beams across beats.
        const beams = [];
        if (durs) {
          const beat = compound ? 1.5 : 1;
          let at = 0, run = [], runBeat = -1;
          // (Pitched notes let the beam pick one stem direction for the group, as VexFlow's grouping did.)
          const close = () => { if (run.length > 1) beams.push(new VF.Beam(run, !rhythm)); run = []; };
          m.ms.forEach((i, k) => {
            const d = durs[i] || 'w', len = WS.durBeats(d), b = Math.floor(at / beat + 1e-6);
            const short = !d.includes('r') && /^(8|16)/.test(d) && Math.floor((at + len) / beat - 1e-6) === b;
            if (!short || b !== runBeat) close();
            if (short) { run.push(notes[k]); runBeat = b; }
            at += len;
          });
          close();
        }
        // Attach per-note articulations after beaming so stem direction (beamed or unbeamed) is final.
        m.ms.forEach((idx, k) => {
          const info = rendered[idx];
          if (!info || !info.art) return;
          const P = VF.Modifier.Position, down = info.sn.getStemDirection() === VF.Stem.DOWN;
          info.sn.addArticulation(0, new VF.Articulation(info.art).setPosition(info.art === 'a@a' || down ? P.ABOVE : P.BELOW));
        });
        new VF.Formatter().joinVoices([voice]).format([voice], Math.max(20, x + w - (m.fit ? m.w - m.fit : 0) - stave.getNoteStartX() - 20));
        // Engraved bars sit their notes evenly between the barlines: the space before the first note matches the space
        // after the last, so a lone whole note (or one note to a bar) is centered, not pushed against the left barline.
        if (durs) {
          notes.forEach(sn => sn.setStave(stave));   // positions are only known against a staff
          const f = notes[0], l = notes[notes.length - 1], fm = f.getMetrics ? f.getMetrics() : {}, lm = l.getMetrics ? l.getMetrics() : {};
          const left = f.getNoteHeadBeginX() - (fm.modLeftPx || 0) - (fm.leftDisplacedHeadPx || 0) - stave.getNoteStartX();
          const right = stave.getNoteEndX() - (l.getNoteHeadEndX() + (lm.modRightPx || 0) + (lm.rightDisplacedHeadPx || 0));
          const shift = (right - left) / 2;
          // Moved with the note's own position (not setXShift, which leaves its sharps and flats behind on the head).
          if (Math.abs(shift) > 0.5) notes.forEach(sn => { const tc = sn.getTickContext(); tc.setX(tc.getX() + shift); });
        }
        voice.draw(ctx, stave);
        beams.forEach(b => b.setContext(ctx).draw());
        if (labels) wsLabelRow(el, notes, stave, m.ms.map(i => labels[i]));
        mark('after', { notes });
        notes.forEach((sn, k) => { layout.notes[m.ms[k]] = { x: sn.getAbsoluteX() + 6, staff: layout.staves.length - 1 }; });
      }
      x += w;
    });
  });
  // Ties and slurs drawn after all staves so ties/slurs work smoothly across barlines and systems.
  if (Array.isArray(nt.ties)) {
    [...new Set(nt.ties.filter(i => Number.isInteger(i) && i >= 0 && i < rendered.length - 1))].forEach(i => {
      const a = rendered[i], b = rendered[i + 1];
      if (!a || !b || a.rest || b.rest) return;
      const fi = [], li = [];
      a.g.forEach((n, ai) => { const bi = b.g.findIndex(m => m.l === n.l && m.oct === n.oct); if (bi >= 0) { fi.push(ai); li.push(bi); } });
      if (!fi.length) { fi.push(0); li.push(0); }
      if (a.sys === b.sys) new VF.StaveTie({ first_note: a.sn, last_note: b.sn, first_indices: fi, last_indices: li }).setContext(ctx).draw();
      else {
        new VF.StaveTie({ first_note: a.sn, last_note: null, first_indices: fi, last_indices: fi }).setContext(ctx).draw();
        new VF.StaveTie({ first_note: null, last_note: b.sn, first_indices: li, last_indices: li }).setContext(ctx).draw();
      }
    });
  }
  if (Array.isArray(nt.slurs)) {
    const starts = [...new Set(nt.slurs.filter(i => Number.isInteger(i) && i >= 0 && i < rendered.length - 1))].sort((a, b) => a - b);
    const spans = [];
    starts.forEach(i => { const last = spans[spans.length - 1]; if (last && i === last[1]) last[1] = i + 1; else spans.push([i, i + 1]); });
    spans.forEach(([s, e]) => {
      for (let i = s; i <= e;) {
        const sys = rendered[i] && rendered[i].sys;
        let end = i;
        while (end < e && rendered[end + 1] && rendered[end + 1].sys === sys) end++;
        const pts = rendered.slice(i, end + 1).filter(x => x && !x.rest);
        if (pts.length >= 2) new VF.Curve(pts[0].sn, pts[pts.length - 1].sn, { cps: [{ x: 0, y: 12 }, { x: 0, y: 12 }] }).setContext(ctx).draw();
        i = end + 1;
      }
    });
  }
  return layout;
};

// ---------- lessons: the explanation a part opens with, like a page of a theory workbook.
// lead = [{ title, text, examples: [{ notation, caption }] }] (see WS.expand). The words are plain text:
// a blank line starts a new paragraph, and lines starting with "• " or "- " become a list.
WS.lessonText = text => String(text || '').split(/\n\s*\n/).map(p => {
  const lines = p.split('\n').map(s => s.trim()).filter(Boolean), isItem = s => /^[•-]\s+/.test(s);
  // Runs of list lines become a list and the lines between them a paragraph, so "Quality:" can lead into its list.
  const runs = [];
  lines.forEach(s => { const last = runs[runs.length - 1]; if (last && last.list === isItem(s)) last.lines.push(s); else runs.push({ list: isItem(s), lines: [s] }); });
  return runs.map(r => r.list ? '<ul>' + r.lines.map(s => `<li>${WS.esc(WS.show(s.replace(/^[•-]\s+/, '')))}</li>`).join('') + '</ul>'
    : `<p>${r.lines.map(s => WS.esc(WS.show(s))).join('<br>')}</p>`).join('');
}).join('');
// A chart of note values, or more than 5 notes, is too small to read half-width, so it takes the whole row.
// Every staff example takes the whole row and is drawn at one width, so the pictures in a lesson all match.
const wsWideExample = nt => !!nt;
// cls = the box's class; key = what ties each example's staff to its picture (data-lx="key:lesson:example").
// ink = for paper (ws-print.js): pictures in plain black, with no see-through shading.
WS.lessonHTML = (lead, key, cls = 'ws-lesson', ink = false) => (lead || []).map((l, li) => `<div class="${cls}"><div class="ws-lesson-tag">Learn it</div>
  ${l.title ? `<h3>${WS.esc(WS.show(l.title))}</h3>` : ''}${WS.lessonText(l.text)}
  ${(l.examples || []).length ? `<div class="ws-lesson-exs">${l.examples.map((x, xi) => x.diagram ? `<figure class="wide ws-dgfig">${WS.diagramHTML ? WS.diagramHTML(x.diagram, x.caption ? WS.show(x.caption) : '', ink) : ''}</figure>` : `<figure${wsWideExample(x.notation) ? ' class="wide"' : ''}>${x.caption ? `<figcaption>${WS.esc(WS.show(x.caption))}</figcaption>` : ''}<div class="ws-staff" data-lx="${WS.esc(key)}:${li}:${xi}"></div></figure>`).join('')}</div>` : ''}</div>`).join('');
// Draws every lesson example inside box. find(key) gives back the lead the key was made from.
WS.drawLessons = (box, find, width) => box.querySelectorAll('[data-lx]').forEach(el => {
  const [key, li, xi] = el.dataset.lx.split(':'), lead = find(key), x = lead && lead[li] && lead[li].examples[xi];
  if (!x) return;
  // Every example is drawn the same width, so a lesson's pictures match; a chart with one note per bar sizes itself.
  const room = (el.parentElement || el).clientWidth, full = width || Math.min(540, (room || 700) - 24);
  WS.draw(el, x.notation, { width: full, minWidth: x.notation.each ? 0 : full, fit: full });
  // An example has no answer to leave room for, so cut the empty space VexFlow keeps above and below the staff.
  const svg = el.querySelector('svg'); let b;
  try { b = svg && svg.getBBox(); } catch (e) { return; }
  if (!b || !b.width) return;
  // A standard height, with the staff in the middle, so a bass staff is not shorter than a treble one beside it.
  const w = b.width + 12, h = Math.max(b.height + 12, x.notation.rhythm ? 84 : 100), pad = (h - (b.height + 12)) / 2;
  svg.setAttribute('viewBox', `${b.x - 6} ${b.y - 6 - pad} ${w} ${h}`);
  svg.setAttribute('width', w); svg.setAttribute('height', h);
  svg.style.width = svg.style.height = '';   // VexFlow's own fixed size would keep the old height
});

// ---------- a worksheet on screen
const WS_LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
// Short questions (a few notes, a short prompt and short choices) sit two across on a wide screen;
// the rest take the full row. A phone shows one column either way.
const wsWide = b => (b.notation && (b.notation.notes || []).length > 4) || String(b.prompt).length > 70 ||
  (b.options || []).some(o => String(o).length > 22);
function wsInputHTML(b) {
  // Choices sit in a grid (2 or 4 across), wider cells when any choice is long.
  if (b.type === 'choice') return `<div class="ws-choices${b.options.some(o => String(o).length > 12) ? ' long' : ''}">` + b.options.map((o, i) => `<button type="button" class="ws-choice" data-i="${i}">${WS.esc(WS.show(o))}</button>`).join('') + '</div>';
  if (b.type === 'noteName') {
    return '<div class="ws-notepad"><div class="ws-letters">' + WS_LETTERS.map(l => `<button type="button" class="ws-letter" data-l="${l}">${l}</button>`).join('') + '</div>' +
      (b.accidentals ? '<div class="ws-accs">' + [['b', '♭'], ['', '♮'], ['#', '♯']].map(a => `<button type="button" class="ws-acc" data-a="${a[0]}">${a[1]}</button>`).join('') + '</div>' : '') +
      '<div class="ws-yours">Your answer: <b class="ws-ans">—</b></div></div>';
  }
  return '<input type="text" class="ws-text" autocomplete="off" autocapitalize="off" spellcheck="false">';
}

WS.mount = (host, o) => {
  const blocks = o.blocks, tail = Array.isArray(o.trailingLessons) ? o.trailingLessons : [], answers = {}, practice = o.practice !== false;
  host.classList.add('ws-sheet');   // added, not replaced: the homework page's host carries the colors (ws-page ws-embed)
  // A short question with no partner beside it (the next one is wide, or it's the last) takes the full row,
  // so there's no empty gap next to it.
  const wide = [];
  for (let i = 0; i < blocks.length; i++) {
    if (wsWide(blocks[i])) { wide[i] = true; continue; }
    if (i + 1 < blocks.length && !wsWide(blocks[i + 1]) && !blocks[i + 1].lead) { i++; continue; }   // a pair (a lesson starts a new row)
    wide[i] = true;
  }
  const goBtn = !blocks.length && practice ? '' : '<button type="button" class="ws-go">' + (practice ? 'Check all' : !blocks.length && o.server ? 'Mark as read' : 'Turn in') + '</button>';
  host.innerHTML = (o.title ? `<h2 class="ws-title">${WS.esc(o.title)}</h2>` : '') +
    (o.instructions ? `<p class="ws-instr">${WS.esc(WS.show(o.instructions))}</p>` : '') + '<div class="ws-qs">' +
    blocks.map((b, i) => (b.lead ? WS.lessonHTML(b.lead, b.id, 'ws-lesson wide') : '') + `<section class="ws-q${wide[i] ? ' wide' : ''}" data-id="${WS.esc(b.id)}"><div class="ws-qhead"><span class="ws-num">${i + 1}</span><span class="ws-prompt">${WS.esc(WS.show(b.prompt))}</span></div>` +
      (b.symbols ? WS.symsHTML(b.symbols) : '') +
      (b.notation ? '<div class="ws-staff"></div>' : '') + wsInputHTML(b) +
      '<div class="ws-fb" aria-live="polite"></div>' +
      (practice ? '<button type="button" class="ws-check">Check</button>' : '') + '</section>').join('') +
    (tail.length ? WS.lessonHTML(tail, 'tail', 'ws-lesson wide') : '') + '</div>' +
    '<div class="ws-foot">' + goBtn + '<span class="ws-score" aria-live="polite"></span></div>';
  const card = id => host.querySelector(`.ws-q[data-id="${CSS.escape(id)}"]`);
  blocks.forEach(b => { if (b.notation) { const el = card(b.id).querySelector('.ws-staff'); WS.draw(el, b.notation, { width: Math.min(640, (el.clientWidth || 640) - 14) }); } });
  WS.drawLessons(host, id => id === 'tail' ? tail : (blocks.find(b => b.id === id) || {}).lead);

  // Show what the student has picked so far on one question.
  const paint = b => {
    const c = card(b.id), a = answers[b.id];
    c.classList.remove('right', 'wrong'); c.querySelector('.ws-fb').textContent = '';   // a changed answer is not checked yet
    if (b.type === 'choice') c.querySelectorAll('.ws-choice').forEach(x => x.classList.toggle('on', a !== undefined && Number(x.dataset.i) === a));
    if (b.type === 'noteName') {
      const L = a ? a[0] : '', acc = a ? a.slice(1) : '';
      c.querySelectorAll('.ws-letter').forEach(x => x.classList.toggle('on', x.dataset.l === L));
      c.querySelectorAll('.ws-acc').forEach(x => x.classList.toggle('on', x.dataset.a === acc && (acc || a)));
      c.querySelector('.ws-ans').textContent = a ? WS.show(a) : '—';
    }
  };
  const mark = (b, ok) => {
    const c = card(b.id);
    c.classList.toggle('right', ok); c.classList.toggle('wrong', !ok);
    c.querySelector('.ws-fb').textContent = ok ? '✓ Correct!' : '✗ Not quite. ' + (WS.hintFor(b, answers[b.id]) ? WS.show(WS.hintFor(b, answers[b.id])) : 'Try again.');   // the explanation names the answer, so it waits for the answer key
  };
  const checkOne = b => {
    if (answers[b.id] === undefined || answers[b.id] === '') { card(b.id).querySelector('.ws-fb').textContent = 'Pick an answer first.'; return; }
    mark(b, WS.gradeBlock(b, answers[b.id]));
  };
  let locked = false;
  const finish = async () => {
    if (o.server) {   // homework: the server grades it, so there is no answer key here to grade against
      const go = host.querySelector('.ws-go'), sc = host.querySelector('.ws-score');
      if (go.disabled) return;
      go.disabled = true; sc.textContent = 'Turning in…';
      try { await o.onSubmit(answers); } finally { go.disabled = locked; }   // stays off once the last try locked the sheet
      return;
    }
    const res = WS.gradeSheet(blocks, answers);
    if (practice) { blocks.forEach(b => { if (answers[b.id] !== undefined && answers[b.id] !== '') mark(b, res.per[b.id]); }); }
    host.querySelector('.ws-score').textContent = practice ? `${res.earned} of ${res.possible} right (${res.pct}%)` : 'Turned in.';
    if (o.onSubmit) o.onSubmit(answers, res);
  };

  // Homework results from the server: mark each question, show the answers when the server sends them, and optionally lock the sheet.
  // Before the last try the server sends only the score (no per), so nothing is marked right or wrong.
  // hints = { questionId: why the picked choice is wrong }, sent with the marks (never before).
  const showResults = (per, key, text, lock, hints) => {
    if (per) blocks.forEach(b => {
      const ok = !!per[b.id], c = card(b.id), k = key && key[b.id], hint = !ok && hints && hints[b.id];
      c.classList.toggle('right', ok); c.classList.toggle('wrong', !ok);
      c.querySelector('.ws-fb').textContent = ok ? '✓ Correct' : '✗ Not quite.' + (hint ? ' ' + WS.show(hint) : '') + (k ? ' Answer: ' + WS.show(k.answer) + (k.explain ? ' — ' + WS.show(k.explain) : '') : '');
    });
    host.querySelector('.ws-score').textContent = text || '';
    if (lock) { locked = true; host.querySelectorAll('button, input, textarea').forEach(el => { el.disabled = true; }); }
  };

  // Answers the student already had (saved on this device, or their last try) go back in place.
  // o.onChange(answers) hears every change, so homework can keep them if the page closes.
  const changed = () => { if (o.onChange) o.onChange(answers); };
  if (o.initial) blocks.forEach(b => {
    const a = o.initial[b.id];
    if (a === undefined || a === null || a === '') return;
    if (b.type === 'choice') { if (Number.isInteger(a) && a >= 0 && a < b.options.length) { answers[b.id] = a; paint(b); } return; }
    answers[b.id] = String(a);
    if (b.type === 'noteName') paint(b); else { const el = card(b.id).querySelector('.ws-text'); if (el) el.value = answers[b.id]; }
  });

  host.onclick = e => {
    const t = e.target.closest('button'); if (!t) return;
    const c = t.closest('.ws-q'), b = c && blocks.find(x => x.id === c.dataset.id);
    if (b && t.classList.contains('ws-choice')) { answers[b.id] = Number(t.dataset.i); paint(b); changed(); }
    else if (b && t.classList.contains('ws-letter')) { const a = answers[b.id] || ''; answers[b.id] = t.dataset.l + a.slice(1); paint(b); changed(); }
    else if (b && t.classList.contains('ws-acc')) { const L = (answers[b.id] || '')[0]; if (L) { answers[b.id] = L + t.dataset.a; paint(b); changed(); } }
    else if (b && t.classList.contains('ws-check')) checkOne(b);
    else if (t.classList.contains('ws-go')) finish();
  };
  host.oninput = e => {
    const c = e.target.closest('.ws-q'); if (c && e.target.classList.contains('ws-text')) { answers[c.dataset.id] = e.target.value; changed(); }
  };
  // Teacher Preview "Show answers" toggle: highlights the key without modifying the student's picked answers.
  const setShowKey = on => {
    host.querySelectorAll('.ws-key-right').forEach(el => el.classList.remove('ws-key-right'));
    host.querySelectorAll('.ws-key-ans').forEach(el => el.remove());
    if (!on) return;
    blocks.forEach(b => {
      const c = card(b.id); if (!c) return;
      if (b.type === 'choice' && b.answer >= 0) c.querySelector(`.ws-choice[data-i="${b.answer}"]`)?.classList.add('ws-key-right');
      const ansText = b.type === 'choice' ? (b.options[b.answer] || '') : (b.answer || '');
      const div = document.createElement('div'); div.className = 'ws-key-ans';
      div.textContent = 'Answer: ' + WS.show(ansText) + (b.explain ? ' — ' + WS.show(b.explain) : '');
      c.appendChild(div);
    });
  };
  if (o.showKey) setShowKey(true);
  return { answers, finish, showResults, setShowKey };
};
