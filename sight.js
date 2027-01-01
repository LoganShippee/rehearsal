'use strict';
/* Sight-reading generator for Rehearsal: rhythm (1 e & a counting) and solfege melodies
   (movable do), engraved with VexFlow, with playback and presets. */

const SR_VF = window.Vex && Vex.Flow;

// Solfege melody/harmony/canon generation, defaults, and preset helpers live in web/sight-gen.js.

// ---------- engraving
// exact centre of a note's head (falls back to its left edge + half width)
function srHeadX(n) {
  try { if (n.getNoteHeadBeginX && n.getNoteHeadEndX) return (n.getNoteHeadBeginX() + n.getNoteHeadEndX()) / 2; } catch { }
  return n.getAbsoluteX() + ((n.getMetrics ? n.getMetrics().noteWidth : 10) || 10) / 2;
}
// how far a note reaches up and down (stem, beam end, head) so the playhead can stop short of it
// Each beamed note gets its own half of the beam (up to halfway to its neighbours), copied into the
// note's group and clipped. It's invisible normally (drawn over the real beam) and lights up with the note.
let SR_CLIP = 0;
function srLight(el, on) {
  if (!el?.classList) return;
  el.classList.toggle('sr-cur', on);
  const bh = el.getAttribute('data-bh'); if (bh) el.ownerDocument.getElementById(bh)?.classList.toggle('sr-cur', on);
}
function srBeamHalves(beam, beamEls) {
  if (!beamEls.length) return;
  const ns = beam.notes || beam.getNotes?.() || [], NS = 'http://www.w3.org/2000/svg';
  const svg = beamEls[0].ownerSVGElement || beamEls[0].closest?.('svg'); if (!svg) return;
  let defs = svg.querySelector('defs'); if (!defs) { defs = document.createElementNS(NS, 'defs'); svg.prepend(defs); }
  ns.forEach((n, i) => {
    const g = n.attrs && n.attrs.el; if (!g) return;
    const x = n.getStemX(), L = i > 0 ? (x + ns[i - 1].getStemX()) / 2 : x - 1, R = i < ns.length - 1 ? (x + ns[i + 1].getStemX()) / 2 : x + 1;
    const id = 'srbh' + (++SR_CLIP), cp = document.createElementNS(NS, 'clipPath'), r = document.createElementNS(NS, 'rect');
    cp.id = id; r.setAttribute('x', L); r.setAttribute('y', -1000); r.setAttribute('width', Math.max(0, R - L)); r.setAttribute('height', 4000);
    cp.appendChild(r); defs.appendChild(cp);
    const wrap = document.createElementNS(NS, 'g'); wrap.setAttribute('clip-path', `url(#${id})`); wrap.setAttribute('class', 'sr-beamhalf');
    beamEls.forEach(b => wrap.appendChild(b.cloneNode(true)));
    wrap.id = id + 'w'; g.setAttribute('data-bh', wrap.id);
    beamEls[beamEls.length - 1].after(wrap);              // on top of the real beam so its colour shows
  });
}
function srNoteExtent(n, stave) {
  try {
    const bb = n.getBoundingBox && n.getBoundingBox();
    if (bb && bb.getH() > 0) return [bb.getY(), bb.getY() + bb.getH()];
  } catch { }
  const y = srHeadY(n, stave);
  return [y - 36, y + 8];
}
function srHeadY(n, stave) {
  try { const ys = n.getYs(); if (ys && ys.length) return ys.reduce((a, b) => a + b, 0) / ys.length; } catch { }
  return stave.getYForLine(2);
}
// ---------- drum marks
// A rhythm note can carry a 4th item: { h: 'R' | 'L', g: 'l' | 'll', acc: 1, roll: 'z' } (percussion lessons,
// web/perc-lessons.js); g = grace notes before it (one = flam, two = drag), played but not tapped.
// Accents and grace notes go on as VexFlow modifiers before the notes are placed; the hand letters and the buzz "z"
// are drawn after, inside each note's own group, so they light up with the note during playback.
const SR_LEFTY = { R: 'L', L: 'R', r: 'l', l: 'r' };
function srMarkNote(n, mk, list, stave) {
  const VF = SR_VF, e = { n, mk, stave, graces: [] };
  if (mk.acc && VF.Articulation) {
    try { n.addArticulation(0, new VF.Articulation('a>').setPosition(VF.Modifier.Position.ABOVE)); } catch { }
  }
  if (mk.g && VF.GraceNote && VF.GraceNoteGroup) {
    try {
      const k = String(mk.g).length, flam = k === 1;
      e.graces = Array.from({ length: k }, () => new VF.GraceNote({ keys: ['b/4'], duration: flam ? '8' : '16', slash: flam, clef: 'percussion', stem_direction: 1 }));
      const grp = new VF.GraceNoteGroup(e.graces, false);
      if (!flam) grp.beamNotes();
      n.addModifier(0, grp);
      e.grp = grp;
    } catch { e.graces = []; e.grp = null; }
  }
  if (mk.h || mk.roll) list.push(e);
}
function srDrawStickMarks(list, lefty, tups = []) {
  const NS = 'http://www.w3.org/2000/svg';
  // sticking sits on one even line per staff row, just above the highest note, beam, accent or tuplet number in that row
  const rowY = new Map();
  for (const { n, stave } of list) {
    const top = stave.getYForLine(0);
    let y = rowY.has(top) ? rowY.get(top) : top - 22;
    try { const bb = n.getBoundingBox(); if (bb) y = Math.min(y, bb.getY() - 8); } catch { }
    // the drawn group includes the accent, which VexFlow's bounding box leaves out
    try { const gb = n.attrs.el.getBBox(); if (gb && gb.height) y = Math.min(y, gb.y - 6); } catch { }
    rowY.set(top, y);
  }
  for (const tp of tups) {
    try {
      const top = tp.notes[0].getStave().getYForLine(0);
      if (rowY.has(top) && tp.y_pos != null) rowY.set(top, Math.min(rowY.get(top), tp.y_pos - 20));
    } catch { }
  }
  for (const { n, mk, stave, graces } of list) {
    const g = n.attrs && n.attrs.el; if (!g) continue;
    const x = srHeadX(n), top = stave.getYForLine(0);
    const text = (s, tx, ty, size, cls) => {
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('x', tx); t.setAttribute('y', ty); t.setAttribute('text-anchor', 'middle'); t.setAttribute('class', cls);
      t.setAttribute('font-family', 'Georgia, "Times New Roman", serif'); t.setAttribute('font-size', size); t.setAttribute('font-weight', 'bold');
      t.textContent = s; g.appendChild(t);
    };
    if (mk.h) {
      const h = String(mk.h).split('').map(c => lefty ? (SR_LEFTY[c] || c) : c).join('');
      text(h, x, rowY.get(top), 17, 'sr-stick');
      // grace-note hands: small lowercase letters over each grace note
      const gh = String(mk.g || '').split('').map(c => lefty ? (SR_LEFTY[c] || c) : c);
      graces.forEach((gn, i) => {
        let gx = null; try { gx = gn.getAbsoluteX() + 3; } catch { }     // middle of the small notehead
        if (gx != null && gh[i]) text(gh[i], gx, rowY.get(top), 12, 'sr-stick sr-grace');
      });
    }
    if (mk.roll === 'z') {
      let sx = x, sy = top - 6;                    // no stem (whole note): above the head
      try { if (n.hasStem && n.hasStem()) { sx = n.getStemX(); const ext = n.getStemExtents(); sy = (ext.topY + ext.baseY) / 2 - 2; } } catch { }
      text('z', sx, sy, 15, 'sr-buzz');
    }
  }
}
function srDraw(el, st) {
  el.innerHTML = '';
  if (!SR_VF) { el.innerHTML = '<div class="sr-msg">Music notation library missing.</div>'; return []; }
  const VF = SR_VF;
  const mode = st.mode, o = st[mode], ex = st.ex[mode]; if (!ex) return [];
  const [beats, kind] = SR_METERS[o.ts]; const [num, den] = o.ts.split('/').map(Number);
  // one or more parts, each on its own staff (solfege can have 2–3 parts)
  const parts = mode === 'solfege' && ex.parts && ex.parts.length > 1 ? ex.parts : [{ rhythm: ex.rhythm, pitches: ex.pitches || [], clef: mode === 'rhythm' ? 'percussion' : o.clef }];
  const P = parts.length, measures = parts[0].rhythm, nM = Math.max(...parts.map(p => p.rhythm.length));
  const keySig = mode === 'solfege' ? (o.scale === 'major' ? o.key : o.key + 'm') : null;
  // Measure exact header widths: row 0 has clef + key + time; rows 1+ have clef + key (no blank hole after clef).
  let firstW = 90 + (keySig ? 50 : 0) + (P > 1 ? 20 : 0);
  let firstWR = 48 + (keySig ? 50 : 0) + (P > 1 ? 20 : 0);
  try {
    const clef0 = mode === 'rhythm' ? 'percussion' : (parts[0].clef || o.clef);
    const p0 = new VF.Stave(0, 0, 320); p0.addClef(clef0); if (keySig) p0.addKeySignature(keySig); p0.addTimeSignature(o.ts);
    const h0 = p0.getNoteStartX() - p0.getX(); if (h0 > 20) firstW = Math.ceil(h0) + (P > 1 ? 10 : 4);
    const pR = new VF.Stave(0, 0, 320); pR.addClef(clef0); if (keySig) pR.addKeySignature(keySig);
    const hR = pR.getNoteStartX() - pR.getX(); if (hR > 16) firstWR = Math.ceil(hR) + (P > 1 ? 10 : 4);
  } catch { }
  // Natural printed-music measure width (busy measures get enough room for labels)
  let maxNotes = 0;
  for (let i = 0; i < nM; i++) maxNotes = Math.max(maxNotes, ...parts.map(p => (p.rhythm[i] || []).reduce((n, c) => n + c.ev.length, 0)));
  const showLbl = mode === 'rhythm' ? !!st.showCounts : !!st.show;   // rhythm lines show counts; staves show syllables
  const showBlanks = !!st.answerBlanks && !showLbl && !(mode !== 'rhythm' && st.showCounts);
  const needPerNote = (showLbl || st.showCounts || showBlanks) ? (mode === 'solfege' ? 40 : 36) : 26;
  const pOpts = st.__printOpts || null;
  const restW = pOpts?.restW || Math.max(150, maxNotes * needPerNote + 30);
  const extraC = st.showCounts && mode !== 'rhythm' ? (showLbl ? 34 : 20) : 0;
  const extraB = showBlanks ? 26 : 0;
  const partH = (P > 1 ? (showLbl ? 140 : 100) : (showLbl ? 175 : 125)) + extraC + extraB;
  // drum sticking printed above the staff (percussion lessons) needs a little more room at the top of each row
  const stickPad = mode === 'rhythm' && measures.some(m => (m || []).some(c => c.ev.some(e => e[3]))) ? 16 : 0;
  const rowH = P * partH + (P > 1 ? 24 : 0) + (o.measureNums ? 6 : 0) + stickPad;
  // Try 1..6 measures per line and keep the layout that can be drawn biggest in the space we have (or use uniform worksheet layout).
  const CW = Math.max(280, (el.offsetWidth || el.clientWidth) - 24), CH = Math.max(140, (el.offsetHeight || el.clientHeight) - 30);
  let best = null;
  if (pOpts?.per) {
    const p = Math.min(nM, pOpts.per), r = Math.ceil(nM / p), w = firstW + p * restW + 10, h = r * rowH + 20;
    best = { p, w, h, sc: CW / w };
  } else {
    for (let p = 1; p <= Math.min(nM, 6); p++) {
      const r = Math.ceil(nM / p), w = firstW + p * restW + 10, h = r * rowH + 20;
      const sc = Math.min(CW / w, CH / h);
      if (!best || sc > best.sc * 1.02) best = { p, w, h, sc };
    }
  }
  const per = best.p, W = best.w, rows = Math.ceil(nM / per), H = rows * rowH + 20;
  const baseScale = Math.max(0.5, Math.min(best.sc, 3.5));
  el.__baseScale = baseScale; el.__vbW = W; el.__vbH = H;
  const scale = baseScale * (el.__zoom || 1);   // Zoom − / + or trackpad pinch
  const renderer = new VF.Renderer(el, VF.Renderer.Backends.SVG);
  renderer.resize(W, H);
  const ctx = renderer.getContext();
  const timeline = [];                       // playback events (all parts)
  const geo = { W, measures: [] };           // positions for the playhead
  const rowLabels = {};                      // labels per (line of music, part)
  const rowBlanks = {};                      // blank student answer lines per (line of music, part)
  let grpSeq = 0;                            // unique id per multi-note rhythm cell (for Kodály dashes)
  const pIdx = parts.map(() => 0);           // next pitch for each part
  const tieOpen = parts.map(() => null), tieList = [];   // a tie waiting for its second note, per part
  const stickMarks = [];                     // drum sticking / buzz marks to draw once the measure's notes are placed
  let t = 0;
  for (let i = 0; i < nM; i++) {
    const mStart = t, firstEv = timeline.length;
    const col = i % per, row = Math.floor(i / per);
    const rowFirstW = row === 0 ? firstW : firstWR;
    const rowRestW = row === 0 ? restW : (firstW + per * restW - firstWR) / per;
    const sx = col === 0 ? 5 : 5 + rowFirstW + col * rowRestW;
    const staves = [], voices = [], allNotes = [], beamsAll = [], tupsAll = [];
    let mLen = 0;
    parts.forEach((part, p) => {
      const clef = mode === 'rhythm' ? 'percussion' : (part.clef || o.clef);
      const stave = new VF.Stave(sx, row * rowH + 10 + stickPad + p * partH, col === 0 ? rowFirstW + rowRestW : rowRestW);
      if (col === 0) {
        stave.addClef(clef);
        if (keySig) stave.addKeySignature(keySig);
      }
      if (i === 0) stave.addTimeSignature(o.ts);
      if (i === nM - 1) stave.setEndBarType(VF.Barline.type.END);
      stave.setContext(ctx).draw();
      staves.push(stave);
      if (o.measureNums && p === 0) {
        ctx.save(); ctx.setFont('Arial', 13, 'bold'); ctx.setFillStyle('#555b6e');
        const label = String(i + 1);
        let tw = label.length * 7.5; try { const mw = ctx.measureText(label).width; if (mw > 0) tw = mw; } catch { }
        ctx.fillText(label, Math.max(2, stave.getX() - tw / 2), stave.getYForLine(0) - 9);
        ctx.restore();
      }
      const notes = [];
      let pos = 0, tt = mStart;
      for (const c of (part.rhythm[i] || [])) {
        const group = [];
        const cellGrp = c.ev.length > 1 ? ++grpSeq : 0;
        for (let ei = 0; ei < c.ev.length; ei++) {
          const [dur, val, rest, mk] = c.ev[ei];
          let keys = ['b/4'], label = srCount(pos, kind, rest, val, c.id, ei), info = null;
          const tiedIn = !rest && tieOpen[p];                  // the held-over half of a tied note
          if (mode === 'rhythm') keys = ['b/4'];
          else if (!rest) { info = srSightPitch(o, part.pitches[pIdx[p]++], clef); if (tiedIn) info = tieOpen[p].info; keys = [info.key]; label = info.syl; }
          else keys = [clef === 'bass' ? 'd/3' : clef === 'alto' ? 'c/4' : 'b/4'];
          if (tiedIn) label = mode === 'rhythm' ? `(${srCount(pos, kind, false, val, c.id, ei)})` : '';
          const n = new VF.StaveNote({ keys, duration: dur.replace('d', '') + (rest ? 'r' : ''), clef, dots: dur.includes('d') ? 1 : 0, auto_stem: mode !== 'rhythm' });
          if (dur.includes('d')) { if (VF.Dot && VF.Dot.buildAndAttach) VF.Dot.buildAndAttach([n], { all: true }); else n.addDotToAll(); }
          if (mk && !rest) srMarkNote(n, mk, stickMarks, stave);
          const lk = row + '|' + p;
          const grp = (!rest && !tiedIn && cellGrp) ? cellGrp : 0;
          if (showLbl && (!rest || mode === 'rhythm') && label) (rowLabels[lk] ||= []).push({ n, text: label, rest: !!rest || !!tiedIn, stave, grp, isRhy: mode === 'rhythm' });
          if (st.showCounts && mode !== 'rhythm') {
            const ct = tiedIn ? `(${srCount(pos, kind, false, val, c.id, ei)})` : srCount(pos, kind, rest, val, c.id, ei);
            if (ct) (rowLabels[lk + '|c'] ||= []).push({ n, text: ct, rest: !!rest || !!tiedIn, stave, counts: true, grp, isRhy: true });
          }
          if (showBlanks && (!rest || st.answerBlanksRests) && !tiedIn) {
            (rowBlanks[lk] ||= []).push({ n, stave, rest: !!rest });
          }
          notes.push(n); group.push({ n, dur, rest });
          allNotes.push({ n, pos, val, dotted: dur.includes('d'), grace: !rest && mk?.g ? String(mk.g).length : 0, text: (showLbl && (!rest || mode === 'rhythm') ? label : '') || (st.showCounts && mode !== 'rhythm' ? srCount(pos, kind, rest, val, c.id, ei) : '') });
          const tev = { t: tt, len: val, rest: !!rest, midi: info ? info.midi + (Number(o.trans) || 0) : null, n, part: p, stave, mk: mk || null };
          if (tiedIn) { tev.tiedFrom = true; const h = tieOpen[p].head; h.sound = (h.sound || h.len) + val; tieList.push({ a: tieOpen[p].n, b: n, rowA: tieOpen[p].row, rowB: row }); }
          timeline.push(tev);
          // this note is held into the next one: remember it (a chain of ties keeps the first note as the sound)
          tieOpen[p] = c.tie && ei === c.ev.length - 1 && !rest ? { n, info, row, head: tiedIn ? tieOpen[p].head : tev } : null;
          pos += val; tt += val;
        }
        // beam only runs of neighbouring eighths/16ths (8–q–8 must not be beamed over the quarter)
        let run = [];
        const flush = () => { if (run.length >= 2) beamsAll.push(new VF.Beam(run, mode !== 'rhythm')); run = []; };
        for (const g of group) { if (!g.rest && /^(8|16)/.test(g.dur)) run.push(g.n); else flush(); }
        flush();
        // tupN: only the first notes of the cell are in the tuplet (16th triplet + eighth); tupOf: sextuplet = 6 in the time of 4
        if (c.tup) tupsAll.push(new VF.Tuplet(group.slice(0, c.tupN || group.length).map(g => g.n), c.tupOf ? { num_notes: c.tup, notes_occupied: c.tupOf, ratioed: false } : undefined));
      }
      mLen = Math.max(mLen, pos);
      const voice = new VF.Voice({ num_beats: num, beat_value: den }).setMode(VF.Voice.Mode.SOFT);
      voice.addTickables(notes);
      if (keySig && VF.Accidental.applyAccidentals) VF.Accidental.applyAccidentals([voice], keySig);
      voices.push(voice);
    });
    const stave0 = staves[0];
    if (P > 1) {                                                     // join the staves into one system
      const top = staves[0], bot = staves[staves.length - 1], C = VF.StaveConnector;
      const con = type => { try { new C(top, bot).setType(type).setContext(ctx).draw(); } catch { } };
      if (col === 0) { con(C.type.BRACKET); con(C.type.SINGLE_LEFT); }
      con(i === nM - 1 ? C.type.BOLD_DOUBLE_RIGHT : C.type.SINGLE_RIGHT);
    }
    // all parts formatted together, so notes at the same moment line up across the staves
    // grace notes (flams, drags) are only placed when their voice is joined; other voices stay as they always were
    const fmt = new VF.Formatter();
    for (const v of voices) if (v.getTickables().some(n => (n.modifiers || []).some(m => m.getCategory && m.getCategory() === 'gracenotegroups'))) fmt.joinVoices([v]);
    fmt.format(voices, stave0.getNoteEndX() - stave0.getNoteStartX() - 12);
    // Natural printed-quality optical spacing: every moment gets room for its label,
    // then remaining space is distributed with a gentle engraving curve (val^0.75).
    {
      const avail = stave0.getNoteEndX() - stave0.getNoteStartX() - 16;
      const byPos = new Map();
      for (const it of allNotes) {
        const k = Math.round(it.pos * 1000);
        const g = byPos.get(k) || { pos: it.pos, need: 0, pre: 0, tcs: new Set() };
        g.need = Math.max(g.need, Math.max(showLbl ? 30 : 24, it.text ? it.text.length * 9 + 14 : 0) + (it.dotted ? 8 : 0));
        if (it.grace) g.pre = Math.max(g.pre, 8 + it.grace * 10);   // room just before the note for its grace notes
        const tc = it.n.getTickContext && it.n.getTickContext(); if (tc) g.tcs.add(tc);
        byPos.set(k, g);
      }
      const groups = [...byPos.values()].sort((a, b) => a.pos - b.pos);
      groups.forEach((g, j) => { g.val = Math.pow(Math.max(0.125, (groups[j + 1]?.pos ?? mLen) - g.pos), 0.75); g.need += groups[j + 1]?.pre || 0; });
      const pre0 = groups[0]?.pre || 0;
      const totalNeed = groups.reduce((a, g) => a + g.need, pre0), dsum = groups.reduce((a, g) => a + g.val, 0) || 1;
      const extra = Math.max(0, avail - totalNeed), squeeze = totalNeed > avail ? avail / totalNeed : 1;
      let x = 8 + pre0 * squeeze;
      for (const g of groups) { for (const tc of g.tcs) if (tc.setX) tc.setX(x); x += g.need * squeeze + extra * g.val / dsum; }
    }
    // VexFlow leaves a grace group a whole modifier-width left of its note; pull it in to sit just before the head
    for (const sm of stickMarks) {
      if (!sm.grp) continue;
      try { const m = sm.n.getTickContext().getMetrics(); sm.grp.setSpacingFromNextModifier(m.modLeftPx + m.modRightPx - sm.grp.getWidth() - 1); } catch { }
    }
    voices.forEach((v, p) => v.draw(ctx, staves[p]));
    beamsAll.forEach(b => {
      const root = ctx.svg || el.querySelector('svg'), before = root.childNodes.length;
      b.setContext(ctx).draw();
      srBeamHalves(b, [...root.childNodes].slice(before));
    });
    tupsAll.forEach(tp => tp.setContext(ctx).draw());
    srDrawStickMarks(stickMarks.splice(0), !!o.lefty, tupsAll);
    t = mStart + mLen;
    // playhead knots: (time, x, top, bottom) at every moment, across all parts, plus the end of the measure
    const evs = timeline.slice(firstEv);
    const sLast = staves[staves.length - 1], mid = (stave0.getYForLine(0) + sLast.getYForLine(4)) / 2;
    const kmap = new Map();
    for (const e of evs) {
      e.y = srHeadY(e.n, e.stave);
      const [a, b] = srNoteExtent(e.n, e.stave), k = Math.round(e.t * 1000), x = srHeadX(e.n);
      const cur = kmap.get(k);
      if (!cur) kmap.set(k, [e.t, x, a, b]); else { cur[2] = Math.min(cur[2], a); cur[3] = Math.max(cur[3], b); }
    }
    const knots = [...kmap.values()].sort((p, q) => p[0] - q[0]);
    if (knots[0] && knots[0][0] > mStart) knots.unshift([mStart, stave0.getNoteStartX() + 8, mid, mid]);
    knots.push([t, stave0.getNoteEndX() - 4, mid, mid]);
    // Precompute Fritsch-Carlson monotone cubic Hermite tangents for smooth, non-jerky playhead glide across optical engraving
    const knN = knots.length, slopes = new Array(knN).fill(0);
    if (knN >= 2) {
      const ds = [];
      for (let j = 0; j < knN - 1; j++) {
        const dt = knots[j + 1][0] - knots[j][0];
        ds.push(dt > 1e-6 ? Math.max(0, (knots[j + 1][1] - knots[j][1]) / dt) : 0);
      }
      slopes[0] = ds[0]; slopes[knN - 1] = ds[knN - 2];
      for (let j = 1; j < knN - 1; j++) slopes[j] = (ds[j - 1] > 0 && ds[j] > 0) ? (ds[j - 1] + ds[j]) / 2 : 0;
      for (let j = 0; j < knN - 1; j++) {
        if (ds[j] <= 1e-6) { slopes[j] = 0; slopes[j + 1] = 0; continue; }
        const a = slopes[j] / ds[j], b = slopes[j + 1] / ds[j], h = Math.hypot(a, b);
        if (h > 3) { const s = 3 / h; slopes[j] = s * a * ds[j]; slopes[j + 1] = s * b * ds[j]; }
      }
    }
    geo.measures.push({ t0: mStart, t1: t, y0: stave0.getYForLine(0) - 18, y1: sLast.getYForLine(4) + 18, knots, slopes, x0: stave0.getX(), x1: stave0.getX() + stave0.getWidth() });
  }
  // Stitch measures on the same horizontal staff row so the playhead glides smoothly across barlines
  // (no stall before the barline and no +40px teleport onto beat 1 of the next measure).
  {
    const rows = [];
    for (const mm of geo.measures) {
      const lastRow = rows[rows.length - 1];
      if (lastRow && Math.abs(lastRow[0].y0 - mm.y0) < 5) lastRow.push(mm);
      else rows.push([mm]);
    }
    for (const row of rows) {
      for (let r = 0; r < row.length - 1; r++) {
        const cur = row[r], nxt = row[r + 1];
        if (cur.knots.length && nxt.knots.length) cur.knots[cur.knots.length - 1][1] = nxt.knots[0][1];
      }
      // Build one continuous knot sequence across the whole row to compute C1-smooth Fritsch-Carlson tangents
      const seq = [];
      const refs = []; // [measure, knotIdx]
      row.forEach((mm, ri) => {
        const startK = ri === 0 ? 0 : 1; // boundary knot is shared with previous measure's end knot
        if (ri > 0 && mm.knots.length) refs.push({ mm, ki: 0, si: seq.length - 1 });
        for (let ki = startK; ki < mm.knots.length; ki++) {
          seq.push(mm.knots[ki]);
          refs.push({ mm, ki, si: seq.length - 1 });
        }
      });
      const n = seq.length;
      if (n >= 2) {
        const ds = [], sl = new Array(n).fill(0);
        for (let j = 0; j < n - 1; j++) {
          const dt = seq[j + 1][0] - seq[j][0];
          ds.push(dt > 1e-6 ? Math.max(0, (seq[j + 1][1] - seq[j][1]) / dt) : 0);
        }
        sl[0] = ds[0]; sl[n - 1] = ds[n - 2];
        for (let j = 1; j < n - 1; j++) sl[j] = (ds[j - 1] > 0 && ds[j] > 0) ? (ds[j - 1] + ds[j]) / 2 : 0;
        for (let j = 0; j < n - 1; j++) {
          if (ds[j] <= 1e-6) { sl[j] = 0; sl[j + 1] = 0; continue; }
          const a = sl[j] / ds[j], b = sl[j + 1] / ds[j], h = Math.hypot(a, b);
          if (h > 3) { const sc = 3 / h; sl[j] = sc * a * ds[j]; sl[j + 1] = sc * b * ds[j]; }
        }
        for (const mm of row) mm.slopes = new Array(mm.knots.length).fill(0);
        for (const { mm, ki, si } of refs) mm.slopes[ki] = sl[si];
      }
    }
  }
  for (const tl of tieList) {
    try {
      if (tl.rowA === tl.rowB) new VF.StaveTie({ first_note: tl.a, last_note: tl.b, first_indices: [0], last_indices: [0] }).setContext(ctx).draw();
      else {                                                         // across a line break: two half ties
        new VF.StaveTie({ first_note: tl.a, last_note: null, first_indices: [0], last_indices: [0] }).setContext(ctx).draw();
        new VF.StaveTie({ first_note: null, last_note: tl.b, first_indices: [0], last_indices: [0] }).setContext(ctx).draw();
      }
    } catch { }
  }
  timeline.forEach(e => { e.el = e.n.getAttribute ? e.n.getAttribute('el') : (e.n.attrs && e.n.attrs.el); delete e.n; delete e.stave; });
  timeline.sort((a, b) => a.t - b.t || a.part - b.part);
  timeline.geo = geo;
  timeline.parts = P;
  // Counting / solfege under each staff: keep every syllable aligned on ONE crisp horizontal baseline.
  // If a tight 16th-note run gets crowded, gently scale the font size for that label instead of dropping it to a lower line.
  // In Kodály, Takadimi and Gordon modes, draw clean hyphens (-) centered between grouped syllables (ti - ti, ti - ka - ti - ka, syn - co - pa).
  const measureText = (txt, sz = 14) => { try { const w = ctx.measureText(txt).width; if (w > 0) return w; } catch { } return txt.length * (sz * 0.54); };
  const useDashes = RHY_DASHED.has(rhythmSys());
  Object.entries(rowLabels).forEach(([lkey, items]) => {
    const below = lkey.endsWith('|c') && rowLabels[lkey.slice(0, -2)] ? 24 : 0;   // counts go cleanly under syllables
    if (!items.length) return;
    let bottom = items[0].stave.getYForLine(4) + 14;
    for (const { n } of items) {
      const ys = n.getYs ? n.getYs() : [];
      const down = n.getStemDirection && n.getStemDirection() === -1 && !n.isRest?.();
      if (ys.length) bottom = Math.max(bottom, Math.max(...ys) + (down ? 36 : 10));
    }
    const baseY = bottom + 16 + below;
    const cxs = items.map(it => srHeadX(it.n));
    const placed = [];
    for (let idx = 0; idx < items.length; idx++) {
      const it = items[idx], cx = cxs[idx];
      const leftGap = idx > 0 ? cx - cxs[idx - 1] : 999;
      const rightGap = idx < items.length - 1 ? cxs[idx + 1] - cx : 999;
      const needDash = useDashes && it.isRhy && it.grp && (
        (idx > 0 && items[idx - 1].grp === it.grp) || (idx < items.length - 1 && items[idx + 1].grp === it.grp)
      );
      const maxW = Math.max(14, Math.min(leftGap, rightGap) - (needDash ? 7 : 3));
      let sz = 14;
      ctx.save();
      ctx.setFont('Arial', sz, it.rest ? 'italic' : 'bold');
      let w = measureText(it.text, sz);
      if (w > maxW) {
        sz = Math.max(9.5, Math.floor((sz * (maxW / w)) * 2) / 2);
        ctx.setFont('Arial', sz, it.rest ? 'italic' : 'bold');
        w = measureText(it.text, sz);
      }
      const x = cx - w / 2;
      ctx.setFillStyle(it.counts ? (it.rest ? '#9aa0b0' : '#5a6072') : it.rest ? '#7a8194' : '#1d2330');
      ctx.fillText(it.text, x, baseY);
      ctx.restore();
      placed.push({ it, cx, x, w, sz });
    }
    // Draw group dashes (-) centered between adjacent syllables in the same rhythmic group (Kodály, Takadimi & Gordon)
    if (useDashes) {
      for (let idx = 1; idx < placed.length; idx++) {
        const a = placed[idx - 1], b = placed[idx];
        if (!a.it.isRhy || !b.it.isRhy || !a.it.grp || a.it.grp !== b.it.grp) continue;
        const aRight = a.x + a.w, bLeft = b.x;
        const midX = (aRight + bLeft) / 2;
        const dsz = Math.min(a.sz, b.sz);
        ctx.save();
        ctx.setFont('Arial', dsz, 'bold');
        ctx.setFillStyle(a.it.counts ? '#5a6072' : '#1d2330');
        const dw = measureText('-', dsz);
        ctx.fillText('-', midX - dw / 2, baseY);
        ctx.restore();
      }
    }
  });
  // Blank student answer lines underneath each note (for printable worksheets when answers are hidden)
  const svg = el.querySelector('svg');
  if (showBlanks && svg) {
    const NS = 'http://www.w3.org/2000/svg';
    Object.values(rowBlanks).forEach(items => {
      if (!items.length) return;
      let bottom = items[0].stave.getYForLine(4) + 14;
      for (const { n } of items) {
        const ys = n.getYs ? n.getYs() : [];
        const down = n.getStemDirection && n.getStemDirection() === -1 && !n.isRest?.();
        if (ys.length) bottom = Math.max(bottom, Math.max(...ys) + (down ? 36 : 10));
      }
      const lineY = bottom + 22;
      const cxs = items.map(it => srHeadX(it.n));
      items.forEach((it, idx) => {
        const cx = cxs[idx];
        const leftGap = idx > 0 ? cx - cxs[idx - 1] : 999;
        const rightGap = idx < items.length - 1 ? cxs[idx + 1] - cx : 999;
        const half = Math.max(6, Math.min(13, Math.min(leftGap, rightGap) * 0.38));
        const ln = document.createElementNS(NS, 'line');
        ln.setAttribute('x1', (cx - half).toFixed(1));
        ln.setAttribute('x2', (cx + half).toFixed(1));
        ln.setAttribute('y1', lineY.toFixed(1));
        ln.setAttribute('y2', lineY.toFixed(1));
        ln.setAttribute('stroke', it.rest ? '#9aa2b4' : '#3a4252');
        ln.setAttribute('stroke-width', '1.4');
        ln.setAttribute('stroke-linecap', 'round');
        svg.appendChild(ln);
      });
    });
  }
  if (svg) {
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    Object.assign(svg.style, { width: Math.floor(W * scale) + 'px', height: Math.floor(H * scale) + 'px', display: 'block', margin: '0 auto' });
  }
  return timeline;
}

// ---------- playback
const SR_PLAY = { stopAt: 0, nodes: [], master: null, timer: null };
// ---------- playback instruments
const SR_INSTRUMENTS = [['soft', 'Soft tone'], ['piano', 'Piano'], ['organ', 'Organ'], ['mallet', 'Marimba'], ['none', 'Playhead only (no sound)']];
// partials [wave, multiple, level], attack, envelope ('hold' sustains for the note; 'decay' rings and fades
// like a struck string or bar), sustain level, decay time, vibrato depth, low-pass (× pitch)
const SR_INS = {
  soft: { p: [['triangle', 1, .35], ['sine', 2, .08], ['sine', 3, .03]], atk: .012, env: 'hold', sus: .7 },
  piano: { p: [['sine', 1, .42], ['sine', 2, .12], ['sine', 3, .04], ['sine', 4, .015]], atk: .014, env: 'decay', tc: .6 },
  organ: { p: [['sine', 1, .22], ['sine', 2, .14], ['sine', 3, .07], ['sine', 4, .05], ['sine', 6, .02]], atk: .015, env: 'hold', sus: 1 },
  mallet: { p: [['sine', 1, .45], ['sine', 3.93, .07], ['sine', 9.4, .015]], atk: .002, env: 'decay', tc: .22 },
};
function srVoice(c, dest, time, midi, dur, ins = 'soft', cue = false) {
  if (!isFinite(midi) || !isFinite(time) || !isFinite(dur) || dur <= 0) return;
  const I = SR_INS[ins] || SR_INS.soft, f = 440 * Math.pow(2, (midi - 69) / 12);
  if (!isFinite(f) || f <= 0) return;
  const safeDur = Math.max(0.04, dur), end = time + safeDur;
  // count-in pitches always ring and fade (never a held note); slow attacks are kept short there
  const env = cue ? 'decay' : I.env, atk = Math.min(cue ? Math.min(I.atk, 0.02) : I.atk, safeDur * 0.35);
  const rel = Math.min(0.08, safeDur * 0.25), hold = Math.min(end - 0.005, Math.max(time + atk + 0.005, end - rel));
  let out = dest, lp = null;
  if (I.lp) { lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.min(12000, f * I.lp); lp.Q.value = 0.5; lp.connect(dest); out = lp; }
  let lfo = null, lfoG = null;
  if (I.vib && safeDur > 0.35 && !cue) {   // vibrato fades in after the start, like a player would
    lfo = c.createOscillator(); lfoG = c.createGain(); lfo.frequency.value = 5.2;
    lfoG.gain.setValueAtTime(0, time); lfoG.gain.setValueAtTime(0, time + 0.2); lfoG.gain.linearRampToValueAtTime(f * I.vib, time + 0.6);
    lfo.connect(lfoG); lfo.start(time); lfo.stop(end + 0.1);
  }
  for (const [type, mul, amp0] of I.p) {
    const os = c.createOscillator(), g = c.createGain(), amp = amp0 * (cue && env !== I.env ? 0.9 : 1);
    os.type = type; os.frequency.value = f * mul;
    if (lfoG) lfoG.connect(os.frequency);
    g.gain.setValueAtTime(0.0001, time); g.gain.exponentialRampToValueAtTime(amp, time + atk);
    if (env === 'hold') {
      g.gain.setTargetAtTime(amp * I.sus, time + atk, 0.08);
      g.gain.setValueAtTime(amp * I.sus, hold); g.gain.exponentialRampToValueAtTime(0.0001, end);
    } else {
      // upper partials die away faster; low notes ring longer; long piano notes sustain past beat 4
      const tcBase = (ins === 'piano' && !cue) ? Math.max(I.tc || 0.6, safeDur * 0.55) : (I.tc || 0.35);
      const tc = tcBase * (cue ? 0.7 : 1) * Math.min(1.6, Math.max(0.6, 300 / f)) / Math.sqrt(mul);
      g.gain.setTargetAtTime(0.0001, time + atk, tc);
      g.gain.setTargetAtTime(0.0001, hold, rel / 3 + 0.005);
    }
    os.connect(g).connect(out); os.start(time); os.stop(end + 0.1);
  }
  if (I.breath && !cue && SR_PLAY.noise && SR_PLAY.noise.sampleRate === c.sampleRate) {   // a little air at the start
    const src = c.createBufferSource(), bf = c.createBiquadFilter(), g = c.createGain();
    src.buffer = SR_PLAY.noise; bf.type = 'bandpass'; bf.frequency.value = Math.min(9000, f * 3); bf.Q.value = 1.2;
    g.gain.setValueAtTime(0.0001, time); g.gain.exponentialRampToValueAtTime(0.05, time + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, time + 0.18);
    src.connect(bf).connect(g).connect(dest); src.start(time, Math.random() * 0.5); src.stop(time + 0.2);
  }
}
function srStop() {
  outKill(SR_PLAY.master);
  SR_PLAY.master = null; SR_PLAY.host = null; clearInterval(SR_PLAY.timer); SR_PLAY.timer = null;
  for (const n of SR_PLAY.extra || []) { try { n.stop ? n.stop() : n.disconnect(); } catch { } }   // a take being listened back
  SR_PLAY.extra = [];
  document.querySelectorAll('.gr-listen.on').forEach(b => { b.classList.remove('on'); if (b.dataset.idle) b.innerHTML = b.dataset.idle; });
  document.querySelectorAll('.sr [data-sr="play"]').forEach(b => b.innerHTML = IC('ico:play') + ' Play');
}
// macOS puts the sound output to sleep after a short silence, and waking it swallows or bunches up
// the first sounds. After the first Play, a silent sound keeps the output awake while the app is open.
function srKeepAwake(c) {
  if (c.__awake) return;
  try {
    const os = c.createOscillator(), g = c.createGain();
    g.gain.value = 0; os.frequency.value = 20; os.connect(g).connect(c.destination); os.start();
    c.__awake = true;
  } catch { }
}
// Metronome and count-in clicks get their own way to the speakers, beside the music's limiter.
// Sharing it, the limiter squashed louder clicks, so the Metronome volume slider barely did anything.
// It follows the music volume (setMusicVol), so at 100% the clicks sit where they always did.
function clickOut(c) {
  if (!c.__clicks) {
    const g = c.createGain(), lim = c.createDynamicsCompressor();
    lim.threshold.value = -2; lim.knee.value = 2; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08;
    g.gain.value = musicVol(); g.connect(lim).connect(c.destination); c.__clicks = g;
    if (typeof MUSIC_OUTS !== 'undefined') MUSIC_OUTS.add(g);
  }
  return c.__clicks;
}
// One playback's output: music goes into the shared limiter, clicks go to .clk beside it.
// Stop it with outKill so both are cut.
function playOut(c, gain) {
  const m = c.createGain(); m.gain.value = gain; m.connect(musicOut(c));
  m.clk = c.createGain(); m.clk.gain.value = gain; m.clk.connect(clickOut(c));
  return m;
}
function outKill(m) { try { m?.disconnect(); } catch { } try { m?.clk?.disconnect(); } catch { } }
function srPlay(st, timeline, onEnd) {
  srStop();
  let c = typeof acForPlayback === 'function' ? acForPlayback() : ac();
  c.resume && c.resume(); srKeepAwake(c);
  const makeMaster = ctx => playOut(ctx, (timeline.parts || 1) > 1 ? 0.55 : 0.9);
  let master = makeMaster(c); SR_PLAY.master = master;
  const o = st[st.mode]; const [beats, kind] = SR_METERS[o.ts];
  const beatQ = kind === 'compound' ? 1.5 : 1;                  // tempo counts the beat (dotted quarter in compound)
  const q = 60 / o.tempo / beatQ;                              // seconds per quarter-note unit
  const ensureNoise = () => {
    if (!SR_PLAY.noise || SR_PLAY.noise.sampleRate !== c.sampleRate) {
      const b = c.createBuffer(1, c.sampleRate, c.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      SR_PLAY.noise = b;
    }
  };
  ensureNoise();
  // count-in & metronome: a light, high electronic tick (accent on beat 1)
  const click = (time, accent, gain = 1) => {
    gain *= metVol(); if (gain < 0.002) return;                 // the metronome's own volume
    const os = c.createOscillator(), g = c.createGain();
    os.type = 'sine'; os.frequency.value = accent ? 3200 : 2500;
    g.gain.setValueAtTime(0.0001, time); g.gain.exponentialRampToValueAtTime(0.22 * gain, time + 0.001); g.gain.exponentialRampToValueAtTime(0.0001, time + 0.03);
    os.connect(g).connect(master.clk); os.start(time); os.stop(time + 0.04);
  };
  const noise = (time, dur, type, freq, q, peak) => {
    ensureNoise();
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = SR_PLAY.noise; f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(0.0001, time); g.gain.exponentialRampToValueAtTime(peak, time + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    src.connect(f).connect(g).connect(master); src.start(time, Math.random() * 0.5); src.stop(time + dur + 0.02);
  };
  // v = loudness (1 = normal); drum lessons play unaccented notes softer so the accents stand out
  const clap = (time, v = 1) => {   // hand clap: three quick bursts + a short room tail
    for (const dt of [0, 0.011, 0.022]) noise(time + dt, 0.02, 'bandpass', 1200, 0.9, 1.0 * v);
    noise(time + 0.03, 0.14, 'bandpass', 1100, 0.7, 0.55 * v);
  };
  const drum = (time, v = 1) => {   // snare-ish: noise crack + low body
    noise(time, 0.16, 'highpass', 1500, 0.7, 0.7 * v);
    const os = c.createOscillator(), g = c.createGain();
    os.type = 'triangle'; os.frequency.setValueAtTime(220, time); os.frequency.exponentialRampToValueAtTime(140, time + 0.1);
    g.gain.setValueAtTime(0.0001, time); g.gain.exponentialRampToValueAtTime(0.9 * v, time + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);
    os.connect(g).connect(master); os.start(time); os.stop(time + 0.16);
  };
  const block = (time, v = 1) => {   // woodblock-ish
    const os = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
    os.type = 'triangle'; os.frequency.setValueAtTime(900, time); os.frequency.exponentialRampToValueAtTime(600, time + 0.08);
    f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 3;
    g.gain.setValueAtTime(0.0001, time); g.gain.exponentialRampToValueAtTime(0.9 * v, time + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, time + 0.12);
    os.connect(f).connect(g).connect(master); os.start(time); os.stop(time + 0.14);
  };
  // notes use the chosen instrument and note length (read each time, so changes apply right away);
  // count-in pitches are short and fade, so they never ring into the music
  const tone = (time, midi, dur, cue = false) => {
    const oo = st[st.mode] || o;
    if (!cue && oo.instrument === 'none') return;               // "Playhead only": the music is silent, the playhead still moves
    if (!cue && oo.artic === 'detached') dur = Math.max(0.06, Math.min(dur * 0.6, dur - 0.05));
    srVoice(c, master, time, midi, cue ? Math.min(dur, 0.9) : dur, oo.instrument || 'soft', cue);
  };
  // count-in: 0, 1 or 2 bars of clicks (beat 1 accented)
  // Solfege can sound a reference during the count-in: do, the starting note, or the do chord.
  // start at the measure you clicked (count-in and starting pitch are for that measure)
  const M = timeline.geo?.measures || [], fromM = Math.max(0, Math.min(Number(st.startM) || 0, M.length - 1));
  const tStart = M[fromM]?.t0 || 0;
  const firstPitchIdx = timeline.filter(e => !e.rest && !e.part && e.t < tStart - 1e-6).length;   // notes before the start
  const cuePitch = st.mode === 'solfege' ? (o.countPitch ?? 'do') : 'none';
  const bars = Number(o.countIn ?? 1) || (cuePitch !== 'none' ? 1 : 0);   // a pitch cue needs at least one bar
  const beatSec = q * beatQ, countBeats = beats * bars;
  let cue = null;
  const scheduleCountIn = tStartAudio => {
    for (let b = 0; b < countBeats; b++) click(tStartAudio + b * beatSec, b % beats === 0, 1.2);
    if (cuePitch !== 'none' && st.ex.solfege) {
      const sp = d => srSightPitch(o, d), trans = Number(o.trans) || 0;
      const doDegree = srDoDegree(o.scale), chord = [doDegree, doDegree + 2, doDegree + 4];
      const first = sp(st.ex.solfege.pitches[firstPitchIdx] ?? st.ex.solfege.pitches[0] ?? 0), barSec = beats * beatSec;
      if (cuePitch === 'start') {
        if ((timeline.parts || 1) > 1) {                         // each part hears its own first note
          for (let pp = 0; pp < timeline.parts; pp++) { const e = timeline.find(x => x.part === pp && !x.rest && x.t >= tStart - 1e-6); if (e) tone(tStartAudio + pp * 0.12, e.midi, beatSec, true); }
        } else tone(tStartAudio, first.midi + trans, beatSec, true);
      }
      else if (cuePitch === 'chord') { chord.forEach((d, i) => tone(tStartAudio + i * Math.min(beatSec, barSec / 3) * 0.5, sp(d).midi + trans, beatSec * 1.5, true)); }
      else tone(tStartAudio, sp(doDegree).midi + trans, beatSec, true);
      cue = { heard: cuePitch === 'start' ? first.syl : cuePitch === 'chord' ? chord.map(d => sp(d).syl).join(' – ') : 'do', start: first.syl };
    } else if (st.mode === 'solfege' && st.ex.solfege) {
      cue = { heard: null, start: srSightPitch(o, st.ex.solfege.pitches[firstPitchIdx] ?? st.ex.solfege.pitches[0] ?? 0).syl };
    }
  };
  const t0 = c.currentTime + (c.state === 'running' ? 0.25 : 0.4);   // room for the output to start
  scheduleCountIn(t0);
  const total = timeline.reduce((m, e) => Math.max(m, e.t + e.len), 0);
  const countLen = countBeats * beatQ;                          // count-in length in quarter-note units
  // The clock maps "position in quarter notes" (count-in is negative) to audio time. When the tempo
  // changes mid-play we re-anchor it, so the music speeds up/slows down from where it is.
  const clock = {
    anchorT: t0, anchorPos: tStart - countLen, q, total, beatQ, beats, countBeats, countLen, cue, start: tStart, fromM,
    pos(now) { return this.anchorPos + (now - this.anchorT) / this.q; },
    timeAt(pos) { return this.anchorT + (pos - this.anchorPos) * this.q; },
  };
  const evs = timeline.map(e => ({ t: e.t, len: e.sound || e.len, rest: e.rest || !!e.tiedFrom, midi: e.midi, mk: e.mk }));
  const hasAcc = evs.some(e => e.mk?.acc);
  let nextBeat = Math.ceil(tStart / beatQ - 1e-6), nextEv = evs.findIndex(e => e.t >= tStart - 1e-6);   // count-in clicks were scheduled above
  if (nextEv < 0) nextEv = evs.length;
  // Look ~300 ms ahead every 25 ms, reading the current settings each time: metronome on/off,
  // rhythm sound and tempo all take effect on the next beat — no restart needed. (The look-ahead is
  // long enough that a short pause while the page redraws can't make a note late.)
  SR_PLAY.timer = setInterval(() => {
    if (SR_PLAY.master !== master) return;
    const now = c.currentTime, oo = st[st.mode] || o;
    const nq = 60 / (Number(oo.tempo) || 80) / beatQ;
    if (Math.abs(nq - clock.q) > 1e-9 && clock.pos(now) > tStart) { const pnow = clock.pos(now); clock.anchorT = now; clock.anchorPos = pnow; clock.q = nq; }
    const horizon = now + 0.3;
    while (nextBeat * beatQ < total - 1e-6 && clock.timeAt(nextBeat * beatQ) < horizon) {
      const bt = clock.timeAt(nextBeat * beatQ);
      if (oo.metronome && bt >= now - 0.12) click(Math.max(now, bt), nextBeat % beats === 0, 0.5);
      nextBeat++;
    }
    while (nextEv < evs.length && clock.timeAt(evs[nextEv].t) < horizon) {
      const e = evs[nextEv++]; if (e.rest) continue;
      const et = clock.timeAt(e.t);
      if (et < now - 0.12) continue;   // don't fire a stale burst of missed notes after a resize/pause
      const at = Math.max(now, et);
      if (st.mode === 'rhythm') {
        if (oo.sound !== 'none') {
          const v = hasAcc && !e.mk?.acc ? 0.5 : 1, hit = { clap, drum, woodblock: block }[oo.sound] || clap;
          // flam / drag: soft grace hits just before the main note (about 30 ms apart)
          const ng = String(e.mk?.g || '').length;
          for (let k = ng; k > 0; k--) hit(Math.max(now, at - 0.03 * k), 0.35);
          hit(at, v);
          if (e.mk?.roll === 'z') noise(at + 0.02, Math.max(0.05, e.len * clock.q - 0.04), 'highpass', 2500, 0.7, 0.3 * v);   // buzz roll: a held press
        }
      } else tone(at, e.midi, e.len * clock.q);
    }
    if (nextEv >= evs.length && clock.pos(now) > total + 0.4) { srStop(); onEnd && onEnd(); }
  }, 25);
  // If AudioContext turns out frozen/time-dilated (sleep, device change, post-mic glitch),
  // swap in the fresh AudioContext and cleanly re-anchor this exact playback + playhead.
  if (typeof watchPlaybackClock === 'function') {
    watchPlaybackClock(c, () => SR_PLAY.master === master, () => {
      if (SR_PLAY.master !== master) return;
      outKill(master);
      c = ac(); c.resume && c.resume(); srKeepAwake(c);
      master = makeMaster(c); SR_PLAY.master = master;
      ensureNoise();
      const freshT0 = c.currentTime + 0.35;
      clock.anchorT = freshT0; clock.anchorPos = tStart - countLen; clock.q = q;
      nextBeat = Math.ceil(tStart / beatQ - 1e-6);
      nextEv = evs.findIndex(e => e.t >= tStart - 1e-6); if (nextEv < 0) nextEv = evs.length;
      scheduleCountIn(freshT0);
    });
  }
  return clock;
}

// ---------- playhead
// the audio-clock time of what you're hearing now (speakers/Bluetooth add delay)
function srHeard() {
  const c = ac(), dl = avDelayMs() / 1000;
  return srHeard0(c) - dl;
}
function srHeard0(c) {
  const cur = c.currentTime;
  const lat = Math.max(0, Math.min(0.6, Number(c.outputLatency || c.baseLatency) || 0));
  try {
    const ts = c.getOutputTimestamp && c.getOutputTimestamp();
    if (ts && isFinite(ts.contextTime) && isFinite(ts.performanceTime) && ts.contextTime > 0 && ts.performanceTime > 0) {
      const dt = (performance.now() - ts.performanceTime) / 1000;
      const est = ts.contextTime + dt;
      // Only trust getOutputTimestamp() when performanceTime is live in performance.now() ms and
      // the estimate is physically plausible (iPadOS WebKit can return stale/mismatched timestamps
      // that jump far ahead of currentTime, skipping count-in and pinning the playhead to the end).
      if (Math.abs(dt) < 1 && isFinite(est) && est <= cur + 0.05 && est >= cur - 0.8) return est;
    }
  } catch { }
  return cur - lat;
}
function srHidePlayhead(host) {
  host.querySelector('.sr-ph')?.remove();
  host.querySelector('.sr-mhl')?.remove();
  if (typeof grClearVisualMetro === 'function') grClearVisualMetro(host.querySelector('.sr-staff'));
  else host.querySelector('.gr-metro-wrap')?.remove();
  host.querySelector('.sr-count')?.remove();
  host.querySelectorAll('.sr-cur').forEach(e => e.classList.remove('sr-cur'));
}
function srAnimate(host, st, getTimeline, clock) {
  // Runs for the whole playback and looks things up fresh every frame, so redrawing the music
  // (toggling counts, measure numbers or the playhead itself) never interrupts it.
  let lastEl = null, lastBeat = -1, prevTq = null, lastTickAt = 0, rafId = 0, fallback = 0;
  const myRun = SR_PLAY.run = (SR_PLAY.run || 0) + 1;        // a restarted playback replaces this loop
  const stopLoop = () => {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (fallback) { clearInterval(fallback); fallback = 0; }
    if (host.__srRepaint === repaintNow) host.__srRepaint = null;
  };
  const stepFrame = () => {
    if (SR_PLAY.run !== myRun) { stopLoop(); return false; }
    if (!(clock.alive ? clock.alive() : SR_PLAY.master)) { stopLoop(); srHidePlayhead(host); return false; }
    lastTickAt = performance.now();
    try {
      const staff = host.querySelector('.sr-staff'), svg = staff?.querySelector('svg');
      const tl = getTimeline(), geo = tl && tl.geo;
      if (!staff || !svg || !geo) return true;
      let bar = staff.querySelector('.sr-ph');
      if (!bar) { bar = document.createElement('div'); bar.className = 'sr-ph'; staff.appendChild(bar); lastEl = null; }
      const nowT = clock.heard ? clock.heard() : srHeard();
      const tq = clock.pos(nowT);                     // quarter-notes since bar 1
      if (clock.noNoteLight && typeof grUpdateVisualMetro === 'function' && clock.beats) {
        const inCnt = !!(clock.countBeats && tq < (clock.start || 0));
        let bNum = 0;
        if (inCnt) {
          const bi = Math.max(0, Math.floor((tq - (clock.start || 0) + clock.countLen) / clock.beatQ + 1e-6));
          bNum = (bi % clock.beats) + 1;
        } else if (tq >= (clock.start || 0)) {
          const bi = Math.max(0, Math.floor((tq - (clock.start || 0)) / clock.beatQ + 1e-6));
          bNum = (bi % clock.beats) + 1;
        }
        grUpdateVisualMetro(staff, clock.beats, bNum, inCnt);
      }
      let cnt = staff.querySelector('.sr-count');
      if (clock.countBeats && tq < (clock.start || 0)) {
        if (!cnt) { cnt = document.createElement('div'); cnt.className = 'sr-count'; staff.appendChild(cnt); }
        const bi = Math.max(0, Math.floor((tq - (clock.start || 0) + clock.countLen) / clock.beatQ + 1e-6));
        const txt = String((bi % clock.beats) + 1);
        if (cnt.dataset.n !== txt) {
          cnt.dataset.n = txt;
          const c = clock.cue;
          const cueLine = c?.tap
            ? `<div class="sr-count-cue">Wait for count-in, then <b>press Space or tap screen</b></div>`
            : c ? `<div class="sr-count-cue">${c.heard ? `hear <b>${c.heard}</b> · ` : ''}start on <b>${c.start}</b></div>` : '';
          cnt.innerHTML = `<div class="sr-count-n">${txt}</div>${cueLine}`;
          cnt.classList.toggle('one', txt === '1'); cnt.classList.remove('hit'); void cnt.offsetWidth; cnt.classList.add('hit');
        }
      } else if (cnt) cnt.remove();
      const mode = clock.noNoteLight ? (st.gradePlayhead ?? 'off') : (st.playhead ?? 'beat');
      if (mode === 'off') {
        bar.style.display = 'none';
        const mhl0 = staff.querySelector('.sr-mhl'); if (mhl0) mhl0.style.display = 'none';
        staff.querySelectorAll('.sr-cur').forEach(e => e.classList.remove('sr-cur'));
        lastEl = null;
        return true;
      }
      bar.classList.toggle('glide', mode === 'notes');
      const sr = svg.getBoundingClientRect(), fr = staff.getBoundingClientRect();
      if (!sr.width || !geo.W) return true;
      const k = sr.width / geo.W, ox = sr.left - fr.left + staff.scrollLeft, oy = sr.top - fr.top + staff.scrollTop;
      if (mode === 'measure') {
        bar.style.display = 'none';
        const inCnt = tq < (clock.start || 0);
        const m = inCnt
          ? (geo.measures[clock.fromM || 0] || geo.measures[0])
          : (geo.measures.find(mm => tq >= mm.t0 && tq < mm.t1) || geo.measures[geo.measures.length - 1]);
        let mhl = staff.querySelector('.sr-mhl');
        if (!mhl) { mhl = document.createElement('div'); mhl.className = 'sr-mhl'; staff.appendChild(mhl); }
        const mx0 = m.x0 ?? m.knots[0]?.[1] ?? 0, mx1 = m.x1 ?? m.knots[m.knots.length - 1]?.[1] ?? mx0;
        mhl.style.display = 'block';
        mhl.classList.toggle('in-count', inCnt);
        mhl.style.left = (ox + mx0 * k) + 'px';
        mhl.style.top = (oy + (m.y0 + 10) * k) + 'px';
        mhl.style.width = Math.max(16, (mx1 - mx0) * k) + 'px';
        mhl.style.height = Math.max(24, (m.y1 - m.y0 - 20) * k) + 'px';
        staff.querySelectorAll('.sr-cur').forEach(e => e.classList.remove('sr-cur'));
        lastEl = null;
        return true;
      } else {
        const mhl = staff.querySelector('.sr-mhl'); if (mhl) mhl.style.display = 'none';
      }
      if (!bar.firstChild) bar.innerHTML = '<i class="seg top"></i><i class="seg bot"></i>';
      // Steady playhead: one short mark above and one below, outside the staff and clear of every
      // note in the example, so it never moves up and down (it only travels left to right).
      if (!geo.gap) {
        let up = 0, dn = 0;                                  // how far notes reach past the staff lines
        for (const mm of geo.measures) {
          const lt = mm.y0 + 18, lb = mm.y1 - 18;
          for (const kk of mm.knots) { if (kk[2] != null) up = Math.max(up, lt - kk[2]); if (kk[3] != null) dn = Math.max(dn, kk[3] - lb); }
        }
        dn = Math.min(dn, 40);
        // drum sticking (R / L) printed above the staff: the upper mark goes above it
        let stick = 0;
        for (const tx of svg.querySelectorAll('text.sr-stick')) {
          let bb; try { bb = tx.getBBox(); } catch { continue; }
          const lt = Math.min(...geo.measures.map(mm => mm.y0 + 18).filter(t => t > bb.y), Infinity);
          if (lt < Infinity) stick = Math.max(stick, lt - bb.y + 2);
        }
        up = Math.max(Math.min(up, 40), Math.min(stick, 70));
        // solfege syllables / counts printed under the staff: the lower mark goes beneath them
        const lines = [...new Set(geo.measures.map(mm => mm.y1 - 18))];
        for (const tx of svg.querySelectorAll('text')) {
          let bb; try { bb = tx.getBBox(); } catch { continue; }
          const cy = bb.y + bb.height / 2;
          // only text that belongs under THIS line — not the next line's measure numbers
          const tops = [...new Set(geo.measures.map(mm => mm.y0 + 18))];
          for (const lb of lines) {
            const nextTop = Math.min(...tops.filter(t => t > lb + 1), Infinity);
            if (cy > lb && cy < Math.min(lb + 70, nextTop - 14)) dn = Math.max(dn, bb.y + bb.height - lb + 2);
          }
        }
        geo.gap = { up, dn };
      }
      const place = (m, x) => {
        const pad = 6, len = 22;
        const a = m.y0 + 18 - geo.gap.up - pad, b = m.y1 - 18 + geo.gap.dn + pad;   // the clear band
        const y0 = a - len, y1 = b + len;
        bar.style.display = 'block';
        bar.style.left = ox + x * k + 'px';
        bar.style.top = oy + y0 * k + 'px';
        bar.style.height = (y1 - y0) * k + 'px';
        const t = bar.children[0], bt = bar.children[1];
        t.style.height = len * k + 'px';
        bt.style.top = (b - y0) * k + 'px';
        bt.style.height = len * k + 'px';
      };
      if (mode !== 'measure') {
        if (tq < (clock.start || 0)) {                                                 // count-in: wait at the first note, breathing
          const m0 = geo.measures[clock.fromM || 0] || geo.measures[0], k0 = m0.knots[0]; bar.classList.add('pulse'); place(m0, k0[1], k0[2], k0[3]);
          return true;
        }
        bar.classList.remove('pulse');
        const m = geo.measures.find(mm => tq >= mm.t0 && tq < mm.t1) || geo.measures[geo.measures.length - 1];
        let x, top, bot;
        if (mode === 'notes') {
          let j = 0; while (j < m.knots.length - 2 && tq >= m.knots[j + 1][0] - 1e-6) j++;
          const kn0 = m.knots[j];                                         // the newest note start in any part
          x = kn0[1]; top = kn0[2]; bot = kn0[3];                         // glides (CSS) onto each note
        } else {
          let i = 0; while (i < m.knots.length - 2 && tq >= m.knots[i + 1][0]) i++;
          const [ta, xa] = m.knots[i], [tb, xb] = m.knots[i + 1] || m.knots[i];
          const dt = tb - ta;
          if (dt > 1e-6) {
            const f = Math.max(0, Math.min(1, (tq - ta) / dt)), f2 = f * f, f3 = f2 * f;
            const ma = m.slopes ? m.slopes[i] : (xb - xa) / dt, mb = m.slopes ? m.slopes[i + 1] : (xb - xa) / dt;
            x = (2 * f3 - 3 * f2 + 1) * xa + (f3 - 2 * f2 + f) * dt * ma + (-2 * f3 + 3 * f2) * xb + (f3 - f2) * dt * mb;
          } else x = xa;
          const beat = Math.floor(tq / clock.beatQ + 1e-6);
          if (beat !== lastBeat) { lastBeat = beat; bar.classList.remove('beat'); void bar.offsetWidth; bar.classList.add('beat'); }
        }
        place(m, x, top, bot);
      }
      if (clock.noNoteLight) return true;
      // each note lights up as it sounds, with a soft ring on the notehead
      if (prevTq == null || tq < prevTq - 0.05) prevTq = Math.min(tq, clock.start || 0) - 0.05;   // first frame (include first note!), or a jump back
      for (const ev of tl) {
        if (ev.rest || ev.tiedFrom || ev.t > tq + 1e-6 || ev.t <= prevTq + 1e-6) continue;
        const mm = geo.measures.find(q => ev.t >= q.t0 - 1e-6 && ev.t < q.t1 - 1e-6), kn = mm?.knots.find(kk => Math.abs(kk[0] - ev.t) < 1e-6);
        if (!kn) continue;
        const ring = document.createElement('div'); ring.className = 'sr-ring';
        ring.style.left = ox + kn[1] * k + 'px'; ring.style.top = oy + (ev.y ?? (mm.y0 + mm.y1) / 2) * k + 'px';
        staff.appendChild(ring); setTimeout(() => ring.remove(), 600);
      }
      prevTq = tq;
      // light every note sounding now (all parts)
      const actI = [], act = [];
      tl.forEach((ev, i) => { if (!ev.rest && tq >= ev.t - 1e-6 && tq < ev.t + ev.len - 1e-6) { actI.push(i); act.push(ev.el); } });
      const akey = actI.join();
      if (akey !== lastEl) { staff.querySelectorAll('.sr-cur').forEach(x => srLight(x, false)); act.forEach(x => srLight(x, true)); lastEl = akey; }
    } catch { }
    return true;
  };
  const frame = () => {
    rafId = 0;
    if (stepFrame()) rafId = requestAnimationFrame(frame);
  };
  const repaintNow = () => {
    if (stepFrame() && !rafId) rafId = requestAnimationFrame(frame);
  };
  host.__srRepaint = repaintNow;
  rafId = requestAnimationFrame(frame);
  // Keep playhead alive if Windows WebView2 throttles or drops rAF during window resize / fullscreen.
  fallback = setInterval(() => {
    if (SR_PLAY.run !== myRun || !(clock.alive ? clock.alive() : SR_PLAY.master)) { stopLoop(); return; }
    if (performance.now() - lastTickAt > 55) repaintNow();
  }, 40);
}

// ---------- UI
function srSettingsHTML(st, host = null) {
  const o = st[st.mode], m = st.mode;
  const opt = (v, cur, label = v) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${label}</option>`;
  const meters = Object.keys(SR_METERS);
  const table = srCellTable(m, o.ts);
  const presets = srSavedPresets().filter(p => p.mode === m);
  const savingPreset = !!host?.__savingPreset;
  const presetsCard = `<div class="sr-scard sr-scard-pre">
      <div class="sr-scard-bd sr-pre-row">
        <span class="sr-scard-inl">Presets</span>
        ${presets.map(p => `<span class="sr-pre-pill ${srPresetMatches(o, p) ? 'on' : ''}"><button type="button" data-sr="preset-load" data-pid="${esc(p.id)}" title="Apply preset “${esc(p.name)}”">${esc(p.name)}</button><button type="button" class="x" data-sr="preset-del" data-pid="${esc(p.id)}" title="Delete preset" aria-label="Delete preset">${IC('ico:close')}</button></span>`).join('')}
        ${savingPreset
          ? `<span class="sr-pre-form"><input type="text" class="sr-pre-inp" placeholder="Preset name (e.g. Choir Level 1)" maxlength="40"><button type="button" class="sr-pre-ok" data-sr="preset-save-ok">Save</button><button type="button" data-sr="preset-save-cancel">Cancel</button></span>`
          : `<button type="button" class="sr-pre-add" data-sr="preset-save" title="Save all current settings below as a named preset">${IC('ico:plus')} Save preset…</button>`}
        ${!presets.length && !savingPreset ? `<span class="sr-pre-empty">Save your favorite key, meter &amp; rhythm combinations to switch in one click.</span>` : ''}
      </div>
    </div>`;
  const accOpen = k => !!(host?.__accOpen && host.__accOpen[k]);
  const soundLbl = m === 'solfege' ? (SR_INSTRUMENTS.find(([v]) => v === (o.instrument || 'soft'))?.[1] || 'Soft tone') : ({ clap: 'Clap', drum: 'Drum', woodblock: 'Woodblock', none: 'No sound' }[o.sound || 'clap'] || 'Clap');
  const ciLbl = (o.countIn ?? 1) === 0 ? 'No count-in' : (o.countIn ?? 1) === 1 ? '1 bar' : '2 bars';
  const drawerHd = `<div class="sr-drawer-hd"><span>Settings</span><button type="button" class="sr-drawer-x" data-sr="settings" title="Close settings" aria-label="Close settings">${IC('ico:close')}</button></div>`;
  const pitchCard = m === 'solfege' ? `<div class="sr-scard">
      <div class="sr-scard-hd">Pitch &amp; Melody</div>
      <div class="sr-scard-bd">
        <label>Key <select data-k="key">${SR_KEYS.map(k => opt(k, o.key, k.replace('b', '♭'))).join('')}</select></label>
        <label>Mode <select data-k="scale">${opt('major', o.scale, 'Major')}${opt('minor', o.scale, 'Minor (do-based)')}${opt('minor-la', o.scale, 'Minor (la-based)')}</select></label>
        <label>Clef <select data-k="clef">${opt('treble', o.clef, 'Treble')}${opt('alto', o.clef, 'Alto')}${opt('bass', o.clef, 'Bass')}</select></label>
        <label>Reference Do <select data-k="doOctave">${[-1, 0, 1].map(shift => opt(shift, o.doOctave ?? 0, srPitchName({ ...o, doOctave: shift }, srDoDegree(o.scale)))).join('')}</select></label>
        <label>Range <select data-k="range">${Object.entries(SR_RANGES).map(([k, [, lo, hi]]) => opt(k, o.range, srLabel(o.scale, lo) + ' – ' + srLabel(o.scale, hi))).join('')}${opt('custom', o.range, 'Custom pitches')}</select></label>
        ${o.range === 'custom' ? `<fieldset class="sr-custom-pitches"><legend>Allowed pitches</legend>${SR_CUSTOM_DEGREES.map(d => `<label class="sr-rhy-pill"><input type="checkbox" data-pitch="${d}" ${srPitchPool(o).includes(d) ? 'checked' : ''}> ${srLabel(o.scale, d)} <small>${srPitchName(o, d)}</small></label>`).join('')}</fieldset>` : ''}
        <label title="Sequences: a short idea repeated a step higher or lower, then a cadence. Mixed: some phrases use a sequence, others are written freely. Free: no sequences.">Melody <select data-k="melodyStyle">${opt('patterns', o.melodyStyle || 'mixed', 'Sequences')}${opt('mixed', o.melodyStyle || 'mixed', 'Mixed')}${opt('free', o.melodyStyle || 'mixed', 'Free')}</select></label>
        <label>Motion <select data-k="leap">${Object.entries(SR_LEAPS).map(([k, v]) => opt(k, o.leap, v)).join('')}</select></label>
        <label>Parts <select data-k="parts">${opt(1, o.parts || 1, '1 line')}${opt(2, o.parts || 1, '2 parts')}${opt(3, o.parts || 1, '3 parts')}</select></label>
        <label class="srchk"><input type="checkbox" data-k="startDo" ${o.startDo ? 'checked' : ''}> Start on ${srLabel(o.scale, 0)}</label>
        ${(o.parts || 1) > 1 ? `<label>Type <select data-k="texture">${opt('harmony', o.texture || 'harmony', 'Harmony')}${opt('canon', o.texture || 'harmony', 'Canon (round)')}</select></label>
          ${(o.texture || 'harmony') === 'canon' ? `<label>Next part enters after <select data-k="canonDelay">${opt(1, o.canonDelay || 1, '1 measure')}${opt(2, o.canonDelay || 1, '2 measures')}</select></label>`
            : `<label>Rhythm <select data-k="partRhythm">${opt('same', o.partRhythm || 'same', 'Same in every part')}${opt('different', o.partRhythm || 'same', 'Different per part')}</select></label>
               <label>Unison <select data-k="unison">${opt('lots', o.unison || 'lots', 'Lots')}${opt('some', o.unison || 'lots', 'Some')}${opt('none', o.unison || 'lots', 'None')}</select></label>`}
          ${[2, 3].filter(n => n <= o.parts).map(n => `<label>Part ${n} clef <select data-k="clef${n}">${opt('treble', srPartClef(o, n - 1), 'Treble')}${opt('alto', srPartClef(o, n - 1), 'Alto')}${opt('bass', srPartClef(o, n - 1), 'Bass')}</select></label>`).join('')}` : ''}
      </div>
    </div>` : '';
  const meterCard = `<div class="sr-scard">
      <div class="sr-scard-hd">Meter &amp; Counting</div>
      <div class="sr-scard-bd">
        <label>Time <select data-k="ts">${meters.map(v => opt(v, o.ts)).join('')}</select></label>
        <label>Measures <span class="sr-step sr-mstep"><button type="button" data-sr="step" data-f="measures" data-d="-1" title="Fewer" aria-label="Fewer measures">${IC('ico:minus')}</button><input type="number" min="1" max="16" data-k="measures" value="${o.measures}"><button type="button" data-sr="step" data-f="measures" data-d="1" title="More" aria-label="More measures">${IC('ico:plus')}</button></span></label>
        <label title="Syllables used for rhythm counting across Sight Reading, Score Practice, and Warm-ups">Rhythm counts <select data-k="rhythmSystem">${RHYTHM_SYSTEMS.map(([v, l]) => opt(v, rhythmSys(), l)).join('')}</select></label>
        <label class="srchk" title="Sometimes hold a note over the bar line with a tie"><input type="checkbox" data-k="ties" ${o.ties ? 'checked' : ''}> Tied notes</label>
        <label class="srchk" title="Show measure numbers above the staff"><input type="checkbox" data-k="measureNums" ${o.measureNums ? 'checked' : ''}> Measure #</label>
      </div>
      <div class="sr-scard-hd sr-scard-sub">Rhythms</div>
      <div class="sr-scard-bd sr-cells">
        ${Object.entries(table).map(([k, c]) => {
          const on = o.cells.includes(k);
          return `<label class="srchk sr-rhy-pill ${on ? 'on' : ''}"><input type="checkbox" data-cell="${k}" ${on ? 'checked' : ''}> ${c.label}</label>`;
        }).join('')}
      </div>
    </div>`;
  const audioAcc = `<details class="sr-scard sr-acc" data-acc="audio" ${accOpen('audio') ? 'open' : ''}>
      <summary class="sr-acc-sum"><span>Playback &amp; Audio</span><small>${esc(soundLbl)} · ${esc(ciLbl)}</small></summary>
      <div class="sr-scard-bd">
        ${m === 'solfege' ? `<label>Sound <select data-k="instrument">${SR_INSTRUMENTS.map(([v, l]) => opt(v, o.instrument || 'soft', l)).join('')}</select></label>
          <label title="Full: each note lasts its whole value. Detached: notes are shorter, with a little space between them.">Note length <select data-k="artic">${opt('full', o.artic || 'full', 'Full')}${opt('detached', o.artic || 'full', 'Detached')}</select></label>`
          : `<label>Sound <select data-k="sound">${opt('clap', o.sound || 'clap', 'Clap')}${opt('drum', o.sound, 'Drum')}${opt('woodblock', o.sound, 'Woodblock')}${opt('none', o.sound, 'Playhead only (no sound)')}</select></label>`}
        <label>Count-in <select data-k="countIn">${[[0, 'None'], [1, '1 bar'], [2, '2 bars']].map(([v, l]) => opt(v, o.countIn ?? 1, l)).join('')}</select></label>
        ${m === 'solfege' ? `<label>Count-in pitch <select data-k="countPitch">${[['none', 'Clicks only'], ['do', 'do'], ['start', 'Starting note'], ['chord', 'do–mi–sol']].map(([v, l]) => opt(v, o.countPitch ?? 'do', l)).join('')}</select></label>` : ''}
        ${metVolSlider()}
      </div>
    </details>`;
  const gradeAcc = `<details class="sr-scard sr-acc" data-acc="grading" ${accOpen('grading') ? 'open' : ''}>
      <summary class="sr-acc-sum"><span>Grading &amp; Sync</span><small>${avDelayMs()} ms</small></summary>
      <div class="sr-scard-bd">
        ${m === 'solfege' ? `<label title="Treble clef only (bass and alto clefs already match their written register)">Voice / octave for grading <select data-k="gradeVoice">${GR_VOICES.map(([v, l]) => opt(v, o.gradeVoice ?? 'written', l)).join('')}</select></label>` : ''}
        ${typeof grStrictnessSlider === 'function' ? grStrictnessSlider(o.tempo) : ''}
        <div class="sr-sync" title="If the playhead is ahead of or behind the sound on this device, slide this, or press Calibrate and tap along with 8 clicks.">Playhead sync <span><input type="range" min="-200" max="600" step="10" value="${avDelayMs()}" data-action-input="av-delay"><b class="av-v">${avDelayMs()} ms</b><button type="button" data-action="av-cal">Calibrate…</button></span></div>
      </div>
    </details>`;
  // the Rhythms choices live inside the Meter & Counting card (they depend on the time signature)
  return `${drawerHd}${presetsCard}<div class="sr-scards ${m === 'rhythm' ? 'is-two' : ''}">${pitchCard}${meterCard}${audioAcc}${gradeAcc}</div>`;
}

// ---------- a rhythm block drawn as music (for buttons and choices), cached
const SR_ICON = {};
function srCellIcon(id, table) {
  const c = table[id]; if (!c || !SR_VF) return '';
  const key = Object.keys(SR_COMPOUND).includes(id) && table === SR_COMPOUND ? 'c:' + id : id;
  if (SR_ICON[key]) return SR_ICON[key];
  try {
    const VF = SR_VF, div = document.createElement('div');
    const dotted = c.ev.some(e => e[0].includes('d'));
    const w = 24 + c.ev.length * 20 + (dotted ? 8 : 0) + (c.ev.length === 1 && c.ev[0][0] === 'w' ? 6 : 0);
    const r = new VF.Renderer(div, VF.Renderer.Backends.SVG); r.resize(w, 66);
    const ctx = r.getContext();
    const stave = new VF.Stave(0, -22, w);
    if (stave.setConfigForLines) stave.setConfigForLines([0, 1, 2, 3, 4].map(i => ({ visible: i === 2 })));   // just one line
    stave.setContext(ctx).draw();
    const notes = c.ev.map(([dur, , rest]) => {
      const n = new VF.StaveNote({ keys: ['b/4'], duration: dur.replace('d', '') + (rest ? 'r' : ''), dots: dur.includes('d') ? 1 : 0, clef: 'percussion', stem_direction: 1 });
      if (dur.includes('d')) { if (VF.Dot && VF.Dot.buildAndAttach) VF.Dot.buildAndAttach([n], { all: true }); else n.addDotToAll(); }
      return n;
    });
    const beams = []; let run = [];
    c.ev.forEach((e, i) => { if (!e[2] && /^(8|16)/.test(e[0])) run.push(notes[i]); else { if (run.length >= 2) beams.push(new VF.Beam(run)); run = []; } });
    if (run.length >= 2) beams.push(new VF.Beam(run));
    const voice = new VF.Voice({ num_beats: 4, beat_value: 4 }).setMode(VF.Voice.Mode.SOFT);
    voice.addTickables(notes);
    new VF.Formatter().joinVoices([voice]).format([voice], w - 22);
    voice.draw(ctx, stave);
    beams.forEach(b => b.setContext(ctx).draw());
    if (c.tup) new VF.Tuplet(notes).setContext(ctx).draw();
    const svg = div.querySelector('svg');
    svg.setAttribute('viewBox', `0 0 ${w} 66`); svg.setAttribute('class', 'sr-icon');
    svg.removeAttribute('width'); svg.removeAttribute('height');
    return (SR_ICON[key] = svg.outerHTML);
  } catch { return ''; }
}
// Build mode and shared movable button bar (mbar*) live in web/sight-build.js.

// Standard layout for both players, left to right: what's on the page → playing it → what's written on the music → tools.
const SR_BARCFG = {
  key: 'srBar',
  defaults: ['tabs', 'new', 'play', 'tempo', 'metro', 'nums', 'show', 'counts', 'rhyonly', 'playhead', 'grade', 'gap', 'save', 'print', 'zoom', 'settings'],
  groups: ['play', 'nums', 'grade'],
  breaks: ['nums'],
};
const SR_BAR_DEFAULT = SR_BARCFG.defaults;
const srBarOrder = () => mbarOrder(SR_BARCFG);
const srBarPos = () => mbarPos(SR_BARCFG);
const srBarLayout = bar => mbarLayout(bar, SR_BARCFG);
const srBarHTML = items => mbarHTML(SR_BARCFG, items);
// a button label that always takes the width of its widest wording, so the bar never jumps
const srTog = (labels, i) => `<span class="sr-tog">${labels.map((l, k) => `<span class="${k === i ? '' : 'h'}">${l}</span>`).join('')}</span>`;
// Which window (or class tab) a host belongs to, so a rebuilt copy can be matched to the old one.
const srHostKey = h => (h.dataset.srWin || '') + '|' + (h.dataset.srRes || '') + '|' + h.classList.contains('stage-sr');
function mountSight(host, st, onChange) {
  host.__cleanupResize?.();   // mounting twice must not stack resize listeners
  // The windows were rebuilt while this view was playing or grading: carry playback over, drop a take.
  let carryPlay = false;
  if (SR_PLAY.master && SR_PLAY.host && SR_PLAY.host !== host && !SR_PLAY.host.isConnected && srHostKey(SR_PLAY.host) === srHostKey(host)) { SR_PLAY.host = host; carryPlay = true; }
  if (typeof GR !== 'undefined' && (GR.on || GR.starting) && GR.host && GR.host !== host && !GR.host.isConnected && GR.host.dataset && srHostKey(GR.host) === srHostKey(host)) grStop(false);
  if (!st || !st.rhythm) Object.assign(st, srDefaults());
  for (const m of ['rhythm', 'solfege']) {
    if (st[m] && st[m].measureNums === undefined) st[m].measureNums = true;
    if (!st.ex[m]) st.ex[m] = m === 'rhythm' ? { rhythm: srGenRhythm(st.rhythm.ts, st.rhythm.measures, st.rhythm.cells, st.rhythm.ties) } : srGenParts(st.solfege);
  }
  if (st.showCounts === undefined) st.showCounts = st.mode === 'rhythm' ? !!st.show : false;   // older saves
  let timeline = [];
  const curShowCounts = () => {
    const o = st[st.mode];
    return o && o.showCounts != null ? !!o.showCounts : !!st.showCounts;
  };
  const setCurShowCounts = v => {
    if (st[st.mode]) st[st.mode].showCounts = v;
    else st.showCounts = v;
  };
  // what gets drawn / played: the built example, the solfege melody as rhythm only, or the example itself
  const V = () => {
    const sc = curShowCounts();
    if (st.mode === 'build') { const bv = srBuildView(st); bv.showCounts = sc; return bv; }
    if (st.mode === 'solfege' && st.solRhythm && st.ex.solfege) return { mode: 'rhythm', show: st.show, showCounts: sc, playhead: st.playhead ?? 'beat', startM: st.startM || 0, rhythm: st.solfege, ex: { rhythm: { rhythm: (st.ex.solfege.parts?.[0] || st.ex.solfege).rhythm } } };
    return { ...st, showCounts: sc, playhead: st.playhead ?? 'beat' };
  };
  const isBuild = () => st.mode === 'build';
  const clefLbl = c => c === 'bass' ? 'Bass' : c === 'alto' ? 'Alto' : 'Treble';
  const summaryChip = () => {
    if (isBuild()) {
      const b = st.build;
      return b.kind === 'rhythm' ? `${b.ts} · Rhythm` : `${b.key.replace('b', '♭')} ${b.scale} · ${clefLbl(b.clef)} · ${b.ts}`;
    }
    const o = st[st.mode];
    if (st.mode === 'rhythm') return `${o.ts} · ${o.measures}m`;
    const rng = o.range === 'custom' ? 'Custom pitches' : SR_RANGES[o.range]?.[0] || o.range;
    return `${o.key.replace('b', '♭')} ${o.scale === 'major' ? 'major' : 'minor'} · ${clefLbl(o.clef)} · ${o.ts} · ${rng}`;
  };
  // Create outer .sr shell once on mount so setting changes never wipe .sr-settings scroll or .sr-staff scroll
  host.innerHTML = `<div class="sr">
    <div class="sr-top"></div>
    <div class="sr-sub"></div>
    <div class="sr-body-wrap">
      <div class="sr-main-col">
        <div class="sr-staff" title="Click any measure to start playback from there"></div>
        <div class="sr-build-wrap" hidden></div>
      </div>
      <div class="sr-settings" hidden></div>
    </div>
  </div>`;
  const srRoot = host.querySelector('.sr');
  const topEl = host.querySelector('.sr-top');
  const subEl = host.querySelector('.sr-sub');
  const buildWrap = host.querySelector('.sr-build-wrap');
  const staffEl = host.querySelector('.sr-staff');
  const settingsEl = host.querySelector('.sr-settings');
  host.__accOpen ||= {};
  const renderTop = () => {
    const multiPart = st.mode === 'solfege' && !st.solRhythm && (st.solfege?.parts || 1) > 1;
    const gradingHere = typeof GR !== 'undefined' && (GR.on || GR.starting) && GR.host === host;
    const prevAct = document.activeElement && topEl.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    topEl.innerHTML = `<div class="sr-tabs"><button data-sr="mode" data-v="rhythm" class="${st.mode === 'rhythm' ? 'on' : ''}">Rhythm</button><button data-sr="mode" data-v="solfege" class="${st.mode === 'solfege' ? 'on' : ''}">Solfege</button><button data-sr="mode" data-v="build" class="${isBuild() ? 'on' : ''}" title="Build your own example by clicking">Build</button></div>
      <button data-sr="new" ${isBuild() ? 'disabled title="Not used when building"' : ''}>New</button>
      ${!isBuild() && host.__prevEx ? `<button data-sr="undo-ex" title="Return to previous example" aria-label="Return to previous example">${IC('ico:undo')}</button>` : ''}
      <span class="sr-sp"></span>
      <button data-sr="play" class="sr-primary">${SR_PLAY.master && SR_PLAY.host === host ? IC('ico:stop') + ' Stop' : IC('ico:play') + ' Play'}</button>
      <span class="sr-step sr-tempo" title="Tempo (beats per minute): type a number or use − / +"><button type="button" data-sr="step" data-f="tempo" data-d="-5" title="Slower" aria-label="Slower">${IC('ico:minus')}</button><label><input type="number" min="30" max="200" data-k="tempo" value="${st[st.mode].tempo}"><small>BPM</small></label><button type="button" data-sr="step" data-f="tempo" data-d="5" title="Faster" aria-label="Faster">${IC('ico:plus')}</button></span>
      <button data-sr="metro" class="${st[st.mode].metronome ? 'on' : ''}" title="Count-in and beat click for this example">Metronome</button>
      <span class="sr-sp"></span>
      <button data-sr="grade" class="${gradingHere ? 'on' : 'sp-drop-btn'}" ${!gradingHere && multiPart ? 'disabled title="Grading works on 1-line examples — switch Parts to 1 line in Settings"' : 'title="Grade a performance of this example: sing into the microphone, or tap the rhythm (Space / touch)"'}>${gradingHere && typeof grBtnHTML === 'function' ? grBtnHTML(GR.input) : 'Grade <span class="sp-caret" aria-hidden="true">▾</span>'}</button>
      ${typeof GR_RECENT !== 'undefined' && GR_RECENT.length ? `<button data-sr="grrecent" title="View recent grading attempts">Recent (${GR_RECENT.length})</button>` : ''}
      <details class="sr-menu"><summary data-sr-menu="1" title="Save to class, assign as homework, or print worksheet">Save <span class="sp-caret" aria-hidden="true">▾</span></summary><div class="sr-menu-pop">${typeof currentClass === 'function' ? `<button type="button" data-sr="save" title="Save this example to the current class as a tab">Save to class</button>` : ''}${typeof window.HW_TEACHER?.openAssignFromSight === 'function' ? `<button type="button" data-sr="assign" title="Assign this exercise as Online Homework">Assign as homework</button>` : ''}<button type="button" data-sr="print" title="Print this example or make a worksheet with an answer key">Print worksheet</button></div></details>
      <button data-sr="settings" class="sp-drop-btn${st.settingsOpen ? ' on' : ''}" title="Show or hide settings">Settings <span class="sp-caret" aria-hidden="true">▾</span></button>`;
    if (prevAct) topEl.querySelector(`[data-k="${prevAct}"]`)?.focus({ preventScroll: true });
  };
  const renderSub = () => {
    const kindNow = isBuild() ? st.build.kind : st.mode === 'solfege' && st.solRhythm ? 'rhythm' : st.mode;
    const zoomPct = Math.round((st.zoom || 1) * 100);
    subEl.innerHTML = `<button type="button" class="sr-sumchip" data-sr="settings" title="Current settings — click to open Settings">${esc(summaryChip())}</button>
      <span class="tb-div" aria-hidden="true"></span>
      <span class="tb-lbl">Show</span>
      ${st.mode === 'rhythm' ? '' : `<button data-sr="show" class="${st.show && kindNow !== 'rhythm' ? 'on' : ''}" ${kindNow === 'rhythm' ? 'disabled title="Turn off Rhythm only to show solfege syllables"' : 'title="Write the solfege syllables under the notes"'}>Syllables</button>`}
      <button data-sr="counts" class="${curShowCounts() ? 'on' : ''}" title="Write the rhythm counts under the notes">Counts</button>
      ${st.mode === 'rhythm' ? '' : `<button data-sr="rhyonly" class="${kindNow === 'rhythm' ? 'on' : ''}" title="Show and play just the rhythm (one line)">Rhythm only</button>`}
      <span class="tb-div" aria-hidden="true"></span>
      <span class="tb-lbl">Playhead</span>
      <button data-sr="playhead" class="sr-phbtn ${st.playhead && st.playhead !== 'off' ? 'on' : ''}" title="Playhead: moves with the beat, highlights the measure, jumps from note to note, or is off. Click to switch.">${srTog(['<b>Beat</b>', '<b>Measure</b>', '<b>Note</b>', '<b>Off</b>'], ({ beat: 0, measure: 1, notes: 2 })[st.playhead] ?? 3)}</button>
      <span class="sr-zoom-grp"><span class="tb-lbl">Zoom</span><span class="sr-zoom" title="Make the music bigger or smaller (${zoomPct}%) — pinch on trackpad or click % to reset"><button data-sr="zoom" data-d="-1" title="Smaller" ${(st.zoom || 1) <= 0.5 ? 'disabled' : ''}>${IC('ico:minus')}</button><button type="button" class="tb-zpct" data-sr="zoom-reset" title="Reset zoom to 100%">${zoomPct}%</button><button data-sr="zoom" data-d="1" title="Bigger" ${(st.zoom || 1) >= 2.5 ? 'disabled' : ''}>${IC('ico:plus')}</button></span>${typeof window.toggleNotationFS === 'function' ? `<button type="button" class="sr-fs-btn" data-sr="fullscreen" title="Classroom Fullscreen Notation (F)" aria-label="Fullscreen notation">${IC('ico:fullscreen')}</button>` : ''}</span>`;
  };
  const syncSettingsInPlace = () => {
    const o = st[st.mode];
    if (!o || settingsEl.hidden) return;
    settingsEl.querySelectorAll('.sr-rhy-pill input[data-cell]').forEach(cb => {
      const on = Array.isArray(o.cells) && o.cells.includes(cb.dataset.cell);
      cb.checked = on;
      cb.closest('.sr-rhy-pill')?.classList.toggle('on', on);
    });
    const mInp = settingsEl.querySelector('input[data-k="measures"]');
    if (mInp && document.activeElement !== mInp && o.measures != null) mInp.value = o.measures;
    const rSel = settingsEl.querySelector('select[data-k="rhythmSystem"]');
    if (rSel && document.activeElement !== rSel) rSel.value = rhythmSys();
    if (!isBuild()) {
      const presets = srSavedPresets().filter(p => p.mode === st.mode);
      settingsEl.querySelectorAll('.sr-pre-pill').forEach(pill => {
        const pid = pill.querySelector('[data-pid]')?.dataset.pid;
        const p = presets.find(x => x.id === pid);
        pill.classList.toggle('on', !!(p && srPresetMatches(o, p)));
      });
    }
  };
  const renderSettings = (force = false) => {
    srRoot.classList.toggle('has-settings', !!st.settingsOpen);
    if (!st.settingsOpen) {
      settingsEl.hidden = true;
      return;
    }
    const o = st[st.mode];
    const presetsSig = isBuild() ? '' : srSavedPresets().filter(p => p.mode === st.mode).map(p => p.id + ':' + p.name).join(',');
    const structKey = [st.mode, SR_METERS[o.ts]?.[1] || '', o.parts || 1, o.texture || 'harmony', !!host.__savingPreset, o.key, o.scale, o.clef, o.range, o.doOctave, presetsSig].join('|');
    if (!force && !settingsEl.hidden && settingsEl.dataset.skey === structKey) {
      syncSettingsInPlace();
      return;
    }
    // Preserve scroll, accordion open state, and keyboard focus across structural rebuilds
    const prevScroll = settingsEl.scrollTop;
    settingsEl.querySelectorAll('details[data-acc]').forEach(d => { host.__accOpen[d.dataset.acc] = d.open; });
    const act = document.activeElement;
    const actSel = act && settingsEl.contains(act)
      ? (act.dataset.k ? `[data-k="${act.dataset.k}"]` : act.dataset.cell ? `[data-cell="${act.dataset.cell}"]` : act.dataset.sr ? `[data-sr="${act.dataset.sr}"]${act.dataset.f ? `[data-f="${act.dataset.f}"]` : ''}${act.dataset.d ? `[data-d="${act.dataset.d}"]` : ''}` : null)
      : null;
    settingsEl.innerHTML = isBuild() ? srBuildSettingsHTML(st, host) : srSettingsHTML(st, host);
    settingsEl.dataset.skey = structKey;
    settingsEl.hidden = false;
    settingsEl.querySelectorAll('details[data-acc]').forEach(d => {
      d.addEventListener('toggle', () => { host.__accOpen[d.dataset.acc] = d.open; });
    });
    settingsEl.scrollTop = prevScroll;
    if (host.__savingPreset) {
      const inp = settingsEl.querySelector('.sr-pre-inp');
      if (inp) {
        inp.focus({ preventScroll: true });
        inp.onkeydown = ev => {
          ev.stopPropagation();
          if (ev.key === 'Enter') { ev.preventDefault(); settingsEl.querySelector('[data-sr="preset-save-ok"]')?.click(); }
          if (ev.key === 'Escape') { ev.preventDefault(); host.__savingPreset = false; render(true); }
        };
      }
    } else if (actSel) {
      settingsEl.querySelector(actSel)?.focus({ preventScroll: true });
    }
  };
  const renderBuild = () => {
    const showB = isBuild();
    buildWrap.hidden = !showB;
    if (showB) buildWrap.innerHTML = srBuildPanelHTML(st, host);
    else if (host.__bClearAway || host.__buildClearOpen) closeBuildClear();
  };
  const redrawStaff = () => {
    const prevSL = staffEl.scrollLeft, prevST = staffEl.scrollTop;
    staffEl.style.zoom = '';
    if (isBuild() && !st.build.items.length) {
      staffEl.innerHTML = `<div class="sr-msg">${host.__buildCollapsed ? 'Your example will appear here — press Show builder below to add notes.' : 'Your example will appear here. Click a note or rest below to start.'}</div>`;
      timeline = []; host.__timeline = timeline;
      return;
    }
    staffEl.__zoom = st.zoom || 1;
    timeline = srDraw(staffEl, V()); host.__timeline = timeline;
    staffEl.scrollLeft = prevSL; staffEl.scrollTop = prevST;
    drawFrom(); markSel(); host.__grRedraw();
  };
  host.__srRedraw = () => { renderSub(); syncSettingsInPlace(); redrawStaff(); };
  host.__srState = () => ({ st, V, playing: !!(SR_PLAY.master && SR_PLAY.host === host), zoom: st.zoom || 1 });
  const render = (forceSettings = false) => {
    if (isBuild()) st.build ||= srBuildDefaults();
    if (st.playhead == null) st.playhead = 'beat';
    const gradingHere = typeof GR !== 'undefined' && (GR.on || GR.starting) && GR.host === host;
    renderTop();
    renderSub();
    renderSettings(forceSettings);
    renderBuild();
    redrawStaff();
    if (gradingHere) {
      GR.btn = host.querySelector('[data-sr="grade"]');
      if (GR.on && GR.input === 'tap' && typeof grMountTapPad === 'function') grMountTapPad(host);
    }
  };
  let zSaveT = null;
  const applyLiveZoom = nextZ => {
    const z = Math.max(0.5, Math.min(2.5, Math.round(nextZ * 100) / 100));
    if (Math.abs(z - (st.zoom || 1)) < 1e-3) return;
    st.zoom = z;
    const pct = Math.round(z * 100);
    const staffEl = host.querySelector('.sr-staff'), svg = staffEl?.querySelector('svg');
    if (staffEl) {
      staffEl.style.zoom = '';
      staffEl.__zoom = z;
      if (svg && staffEl.__baseScale && staffEl.__vbW && staffEl.__vbH) {
        const sc = staffEl.__baseScale * z;
        svg.style.width = Math.floor(staffEl.__vbW * sc) + 'px';
        svg.style.height = Math.floor(staffEl.__vbH * sc) + 'px';
      }
    }
    const zBox = host.querySelector('.sr-zoom');
    if (zBox) {
      zBox.title = `Make the music bigger or smaller (${pct}%) — pinch on trackpad or click % to reset`;
      const lbl = zBox.querySelector('.tb-zpct'); if (lbl) lbl.textContent = `${pct}%`;
      const minus = zBox.querySelector('[data-d="-1"]'), plus = zBox.querySelector('[data-d="1"]');
      if (minus) minus.disabled = z <= 0.5;
      if (plus) plus.disabled = z >= 2.5;
    }
    drawFrom(); host.__grRedraw?.();
    clearTimeout(zSaveT); zSaveT = setTimeout(() => { onChange && onChange(st); }, 140);
  };
  host.__zoomBy = factor => applyLiveZoom((st.zoom || 1) * factor);
  host.__zoomReset = () => applyLiveZoom(1);
  host.__zoomToggle = () => applyLiveZoom(Math.abs((st.zoom || 1) - 1) > 0.03 ? 1 : 1.5);
  if (!host.__pinchWired) {
    host.__pinchWired = true;
    host.addEventListener('wheel', e => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault(); e.stopPropagation();
      host.__zoomBy(Math.exp(-e.deltaY * 0.01));
    }, { passive: false });
    let gs = 1;
    host.addEventListener('gesturestart', e => { e.preventDefault(); gs = 1; });
    host.addEventListener('gesturechange', e => { e.preventDefault(); host.__zoomBy(e.scale / gs); gs = e.scale; });
    host.addEventListener('gestureend', e => e.preventDefault());
  }
  host.__phMode = () => 'off';    // no moving playhead while a take is graded (it would give the rhythm away); play and listen-back still use the button's setting
  // Listen back (from the grade report): the example from bar 1 at the tempo that was performed,
  // with the playhead. Returns the clock so the take can be lined up with it.
  host.__listen = (tempo, opts) => {
    if (!timeline.length) return null;
    const live = new Proxy({}, { get: (_, key) => {
      const v = V();
      if (key === 'startM') return 0;
      if (key === 'playhead') return v.playhead && v.playhead !== 'off' ? v.playhead : 'beat';
      if (key === v.mode) return { ...v[v.mode], ...(tempo ? { tempo } : {}), ...(opts?.noMetro ? { metronome: false } : {}) };
      return v[key];
    } });
    const clock = srPlay(live, timeline, () => srHidePlayhead(host));
    SR_PLAY.host = host; SR_PLAY.live = live; SR_PLAY.clock = clock;
    const pb = host.querySelector('[data-sr="play"]'); if (pb) pb.innerHTML = IC('ico:stop') + ' Stop';
    srAnimate(host, live, () => timeline, clock);
    return clock;
  };
  // the last grading, drawn on the music (only while the example is the one that was graded)
  host.__grRedraw = () => { if (typeof grDrawMarks === 'function') grDrawMarks(host, timeline); };
  // Build: the selected note glows
  const markSel = () => {
    if (!isBuild()) return;
    const k = st.build.sel; if (k == null) return;
    const ev = timeline[k]; ev?.el?.classList?.add('sr-sel');
  };
  // the measure playback starts from: clean blue start bracket (no wash; shows on m. 1 when clicked)
  const drawFrom = () => {
    const staff = host.querySelector('.sr-staff'), svg = staff?.querySelector('svg'), geo = timeline.geo;
    staff?.querySelectorAll('.sr-from').forEach(el => el.remove());
    svg?.querySelectorAll('text[data-sr-hidemnum]').forEach(t => { t.style.opacity = ''; t.removeAttribute('data-sr-hidemnum'); });
    if (!staff || !svg || !geo) return;
    if (st.startM == null || st.startM === '') return;
    const i = Math.max(0, Math.min(Number(st.startM) || 0, geo.measures.length - 1));
    const m0 = geo.measures[i]; if (!m0) return;
    const sr = svg.getBoundingClientRect(), fr = staff.getBoundingClientRect(), k = sr.width / geo.W;
    const ox = sr.left - fr.left + staff.scrollLeft, oy = sr.top - fr.top + staff.scrollTop;
    const f = document.createElement('div');
    f.className = 'sr-from';
    f.innerHTML = `<b>m. ${i + 1}</b>`;
    const topY = oy + (m0.y0 + 6) * k, h = Math.max(24, (m0.y1 - m0.y0 - 12) * k);
    Object.assign(f.style, { left: ox + m0.x0 * k - 1 + 'px', top: topY + 'px', height: h + 'px' });
    staff.appendChild(f);
    // Hide the printed measure number right where the start bracket sits
    const startNum = String(i + 1);
    for (const tx of svg.querySelectorAll('text')) {
      if (tx.textContent.trim() !== startNum) continue;
      let bb; try { bb = tx.getBBox(); } catch { continue; }
      if (Math.abs((bb.x + bb.width / 2) - m0.x0) < 28 && bb.y >= m0.y0 - 20 && bb.y <= m0.y0 + 30) {
        tx.style.opacity = '0'; tx.setAttribute('data-sr-hidemnum', '1');
      }
    }
  };
  const measureAtClick = e => {
    const staff = host.querySelector('.sr-staff'), svg = staff?.querySelector('svg'), geo = timeline.geo; if (!svg || !geo) return -1;
    const sr = svg.getBoundingClientRect(), k = sr.width / geo.W, x = (e.clientX - sr.left) / k, y = (e.clientY - sr.top) / k;
    return geo.measures.findIndex(m => x >= m.x0 && x <= m.x1 && y >= m.y0 - 25 && y <= m.y1 + 45);
  };
  const regen = () => {
    if (isBuild()) return;
    const m = st.mode, o = st[m];
    if (st.ex[m]) host.__prevEx = { mode: m, ex: JSON.parse(JSON.stringify(st.ex[m])) };
    st.startM = null;
    st.ex[m] = m === 'rhythm' ? { rhythm: srGenRhythm(o.ts, o.measures, o.cells, o.ties) } : srGenParts(o);
  };
  const delSel = () => {
    const B = st.build; if (B.sel == null) return;
    const evs = srBuildEvents(B), it = evs[B.sel]?.item; if (it == null) return;
    srBuildPush(B);
    B.pitches = B.pitches.filter((_, pi) => !evs.some(x => x.p === pi && x.item === it));
    if (it > 0) B.items[it - 1] = srCid(B.items[it - 1]);          // nothing to tie into any more
    const len = srBuildTable(B)[srCid(B.items[it])].len, rests = it === B.items.length - 1 ? [] : srBuildRests(B, len);
    B.items.splice(it, 1, ...(rests || []));
    B.sel = Math.min(B.sel, srBuildEvents(B).length - 1); if (B.sel < 0) B.sel = null;
  };
  const closeBuildClear = () => {
    if (host.__bClearAway) { document.removeEventListener('pointerdown', host.__bClearAway, true); host.__bClearAway = null; }
    if (!host.__buildClearOpen) return false;
    host.__buildClearOpen = false;
    buildWrap.querySelector('.sb-clear-pop')?.remove();
    const cm = buildWrap.querySelector('[data-sr="bclear-menu"]');
    if (cm) { cm.classList.remove('on'); cm.setAttribute('aria-expanded', 'false'); }
    return true;
  };
  host.__buildKey = e => {
    if (!isBuild()) return false;
    const B = st.build, evs = srBuildEvents(B);
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { if (!evs.length) return true; B.sel = B.sel == null ? 0 : Math.max(0, Math.min(evs.length - 1, B.sel + (e.key === 'ArrowRight' ? 1 : -1))); }
    else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && B.sel != null && evs[B.sel] && !evs[B.sel].rest) { srBuildPush(B); const p = evs[B.sel].p; B.pitches[p] = Math.max(-3, Math.min(9, B.pitches[p] + (e.key === 'ArrowUp' ? 1 : -1))); }
    else if (e.key === 'Delete' || e.key === 'Backspace') delSel();
    else if (e.key === 'Escape') {
      if (closeBuildClear()) return true;
      if (B.sel == null) return false;
      B.sel = null;
    }
    else if (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'r' || e.key === 'R')) {
      if (buildWrap.hidden || host.__buildCollapsed) return false;
      closeBuildClear();
      host.__buildTab = 'notes'; host.__buildRest = !host.__buildRest;
      renderBuild(); return true;
    }
    else if ((e.metaKey || e.ctrlKey) && e.key === 'z') { const h = B.hist.pop(); if (h) Object.assign(B, JSON.parse(h)); }
    else return false;
    onChange && onChange(st); render(); return true;
  };
  host.onpointerdown = () => { SR_ACTIVE = host; window.__spaceTarget = 'sr'; };
  // Grade opens a small menu: microphone (rhythm + pitch) or the space bar (rhythm only)
  const srCanSing = () => timeline.some(e => e.midi != null);   // a rhythm-only example has no pitches
  const closeGradeMenu = () => { host.querySelector('.sr-grmenu')?.remove(); document.removeEventListener('pointerdown', host.__grMenuAway, true); };
  const openGradeMenu = btn => {
    closeGradeMenu();
    const sing = srCanSing();
    const last = sing ? ((typeof S !== 'undefined' && S.settings?.gradeInput) || 'mic') : 'tap';
    const r = btn.getBoundingClientRect(), m = document.createElement('div');
    m.className = 'sr-grmenu';
    m.innerHTML = `<button data-sr="gradego" data-v="mic" class="${last === 'mic' ? 'last' : ''}">${IC('ico:mic')}<span><b>${sing ? 'Microphone' : 'Microphone (Percussion)'}</b><small>${sing ? (st.solfege?.band ? 'Play for rhythm and pitch' : 'Sing it: rhythm and pitch') : 'Play pad, snare, or drum: rhythm only'}</small></span></button>
      <button data-sr="gradego" data-v="tap" class="${last === 'tap' ? 'last' : ''}">${IC('ico:keyboard')}<span><b>Tap rhythm (Space / Touch)</b><small>Tap each note: rhythm only, no mic needed</small></span></button>
      ${typeof openAvCal === 'function' ? `<button data-sr="gradecal" class="sr-grm-cal">${IC('ico:settings')}<span><b>Check mic / speaker sync…</b><small>Calibrate if timing feels early or late</small></span></button>` : ''}`;
    Object.assign(m.style, { left: Math.max(8, Math.min(r.left, innerWidth - 268)) + 'px', top: r.bottom + 6 + 'px' });
    host.appendChild(m);
    m.querySelector('.last')?.focus();
    m.onkeydown = ev => { if (ev.key === 'Escape') { ev.stopPropagation(); closeGradeMenu(); btn.focus(); } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); ev.stopPropagation(); const bs = [...m.querySelectorAll('button')]; bs[(bs.indexOf(document.activeElement) + 1) % bs.length].focus(); } };
    host.__grMenuAway = ev => { if (!m.contains(ev.target) && !btn.contains(ev.target)) closeGradeMenu(); };
    document.addEventListener('pointerdown', host.__grMenuAway, true);
  };
  const closeSrMenu = () => {
    topEl.querySelectorAll('.sr-menu[open]').forEach(d => { d.open = false; });
  };
  const onDocMenuDown = ev => {
    const openMenu = topEl.querySelector('.sr-menu[open]');
    if (openMenu && !openMenu.contains(ev.target)) openMenu.open = false;
  };
  document.addEventListener('pointerdown', onDocMenuDown, true);
  topEl.addEventListener('keydown', ev => {
    if (ev.key !== 'Escape') return;
    const openMenu = topEl.querySelector('.sr-menu[open]');
    if (!openMenu) return;
    ev.stopPropagation();
    openMenu.open = false;
    openMenu.querySelector('summary')?.focus();
  });
  host.onclick = e => {
    if (host.__buildClearOpen && !e.target.closest('.sb-clear-wrap')) closeBuildClear();
    const b = e.target.closest('[data-sr]');
    if (!b) {                                                     // clicked the music: start from that measure
      if (!e.target.closest('.sr-menu')) closeSrMenu();
      if (!e.target.closest('.sr-staff')) return;
      if (typeof GR !== 'undefined' && (GR.on || GR.starting || performance.now() < (GR.quietUntil || 0))) return;
      if (isBuild()) {
        const k = timeline.findIndex(ev => ev.el && ev.el.contains && ev.el.contains(e.target));
        e.stopPropagation();
        if (k >= 0) { st.build.sel = k; st.build.pick = true; onChange && onChange(st); render(); return; }   // a note: select it
        // empty space in a measure: play from there (like the other tabs)
        const mi = measureAtClick(e); if (mi < 0) { st.build.sel = null; st.build.pick = false; render(); return; }
        st.startM = st.startM === mi ? null : mi;
        onChange && onChange(st); drawFrom();
        if (SR_PLAY.master) { srStop(); host.querySelector('[data-sr="play"]')?.click(); }
        return;
      }
      const i = measureAtClick(e); if (i < 0) return;
      e.stopPropagation();
      st.startM = st.startM === i ? null : i;          // click any measure (including m. 1) to place start bracket; click again to clear
      onChange && onChange(st); drawFrom();
      if (SR_PLAY.master) { srStop(); host.querySelector('[data-sr="play"]')?.click(); }
      return;
    }
    e.stopPropagation();
    closeSrMenu();
    const k = b.dataset.sr;
    if (k !== 'grade' && k !== 'gradego' && k !== 'playhead' && typeof GR !== 'undefined' && (GR.on || GR.starting)) grStop(false);
    const B = st.build;
    if (k !== 'bclear-menu') closeBuildClear();
    if (k === 'mode') { srStop(); st.mode = b.dataset.v; st.startM = null; if (st.mode === 'build') { host.__buildCollapsed = false; } }
    else if (k === 'bkind') { srStop(); B.kind = b.dataset.v; }
    else if (k === 'btab') { host.__buildTab = b.dataset.v === 'groups' ? 'groups' : 'notes'; if (host.__buildTab === 'groups') host.__buildRest = false; renderBuild(); return; }
    else if (k === 'brest') { host.__buildTab = 'notes'; host.__buildRest = !host.__buildRest; renderBuild(); return; }
    else if (k === 'bclear-menu') {
      if (host.__buildClearOpen) closeBuildClear();
      else {
        host.__buildClearOpen = true;
        renderBuild();
        host.__bClearAway = ev => { if (!buildWrap.querySelector('.sb-clear-wrap')?.contains(ev.target)) closeBuildClear(); };
        document.addEventListener('pointerdown', host.__bClearAway, true);
      }
      return;
    }
    else if (k === 'bhelp') { host.__buildHelp = !host.__buildHelp; renderBuild(); return; }
    else if (k === 'bcollapse') { host.__buildCollapsed = !host.__buildCollapsed; renderBuild(); redrawStaff(); return; }

    else if (k === 'badd') { srStop(); B.lastRhythm = b.dataset.id; srBuildPush(B); if (!srBuildInsert(B, [b.dataset.id])) { B.hist.pop(); toast(B.pick ? 'That doesn’t fit there without moving the bar lines — try at the end, or delete a note first.' : 'That’s longer than what’s left of this measure.'); } }
    else if (k === 'bpat') {
      srStop(); srBuildPush(B);
      const pat = SR_PATTERNS[+b.dataset.i];
      if (!srBuildInsert(B, pat.map(() => 'q'), pat)) { B.hist.pop(); toast('That pattern doesn’t fit there without moving the bar lines.'); }
    }
    else if (k === 'bsyl') {
      srStop(); srBuildPush(B);
      const d = Number(b.dataset.d), evs = srBuildEvents(B);
      const ev = B.sel != null ? evs[B.sel] : null;
      if (ev && !ev.rest) {
        B.pitches[ev.p] = d;
        const nx = evs.findIndex((x, i) => i > B.sel && !x.rest);   // on to the next note
        B.sel = nx >= 0 ? nx : null;
      } else {
        let id = srBuildRhythm(B); const t = srBuildTable(B);
        if (t[id].ev.every(e => e[2])) { const pair = SR_BUILD_PAIRS[SR_METERS[B.ts][1]].find(pp => pp[1] === id); id = pair ? pair[0] : (SR_METERS[B.ts][1] === 'compound' ? 'dq' : 'q'); }
        if (!srBuildInsert(B, [id], [d])) { B.hist.pop(); toast('That rhythm doesn’t fit in what’s left of this measure — pick a shorter one.'); }
      }
    }
    else if (k === 'bundo') { const h = B.hist.pop(); if (h) Object.assign(B, JSON.parse(h)); }
    else if (k === 'bdel') delSel();
    else if (k === 'btie') {
      const evs = srBuildEvents(B), ev = evs[B.sel], nx = evs[B.sel + 1];
      const lastOfBlock = ev && (!nx || nx.item !== ev.item);
      if (!ev || ev.rest || !lastOfBlock || !nx || nx.rest) { toast('A tie joins a note to the very next note (the last note of a block to the first of the next).'); return; }
      srBuildPush(B);
      const raw = B.items[ev.item];
      B.items[ev.item] = srTied(raw) ? srCid(raw) : srCid(raw) + '~';
      if (!srTied(raw)) B.pitches[nx.p] = B.pitches[ev.p];
    }
    else if (k === 'bclearm') {
      srBuildPush(B);
      const ms = srBuildMeasures(B), evs = srBuildEvents(B), selItem = B.sel != null ? evs[B.sel]?.item : null;
      const m = ms.find(cells => cells.some(c => c.item === selItem)) || ms[ms.length - 1];
      const drop = new Set(m.map(c => c.item));
      B.pitches = B.pitches.filter((_, pi) => !evs.some(x => x.p === pi && drop.has(x.item)));
      const lastM = m === ms[ms.length - 1], first = Math.min(...drop);
      const rests = lastM ? [] : srBuildRests(B, SR_METERS[B.ts][0]) || [];
      const kept = B.items.filter((_, ii) => !drop.has(ii)); kept.splice(first, 0, ...rests);
      if (first > 0 && kept[first - 1]) kept[first - 1] = srCid(kept[first - 1]);
      B.items = kept; B.sel = null;
    }
    else if (k === 'bclear') { if (!confirm('Clear the whole example?')) return; srBuildPush(B); B.items = []; B.pitches = []; B.sel = null; }
    else if (k === 'preset-save') { host.__savingPreset = true; render(); return; }
    else if (k === 'preset-save-cancel') { host.__savingPreset = false; render(); return; }
    else if (k === 'preset-save-ok') {
      const name = host.querySelector('.sr-pre-inp')?.value.trim();
      if (!name) { host.querySelector('.sr-pre-inp')?.focus(); return; }
      const list = srSavedPresets();
      const existing = list.find(p => p.mode === st.mode && p.name.toLowerCase() === name.toLowerCase());
      const snap = srPresetSnapshot(st[st.mode], st.mode);
      if (existing) existing.data = snap;
      else list.push({ id: typeof uid === 'function' ? uid() : String(Date.now()), name, mode: st.mode, data: snap });
      host.__savingPreset = false;
      if (typeof save === 'function') save();
      if (typeof toast === 'function') toast(`Saved preset “${name}”.`);
    }
    else if (k === 'preset-load') {
      const p = srSavedPresets().find(x => x.id === b.dataset.pid);
      if (p?.data) {
        srStop();
        const o = st[st.mode];
        if (st.mode === 'solfege') { delete o.doOctave; delete o.customPitches; }
        for (const [pk, pv] of Object.entries(p.data)) o[pk] = Array.isArray(pv) ? [...pv] : pv;
        regen();
        onChange && onChange(st); render(true); return;
      }
    }
    else if (k === 'preset-del') {
      const list = srSavedPresets(), idx = list.findIndex(x => x.id === b.dataset.pid);
      if (idx >= 0 && confirm(`Delete preset “${list[idx].name}”?`)) {
        list.splice(idx, 1);
        if (typeof save === 'function') save();
      }
    }
    else if (k === 'undo-ex') {
      if (host.__prevEx && host.__prevEx.mode === st.mode) {
        srStop();
        st.ex[st.mode] = host.__prevEx.ex;
        host.__prevEx = null;
      }
    }
    else if (k === 'new') { srStop(); regen(); }
    else if (k === 'counts') setCurShowCounts(!curShowCounts());
    else if (k === 'zoom') { applyLiveZoom(Math.round(((st.zoom || 1) + 0.1 * Number(b.dataset.d)) * 10) / 10); return; }
    else if (k === 'zoom-reset') { applyLiveZoom(1); return; }
    else if (k === 'rhyonly') { if (st.mode === 'solfege') st.solRhythm = !st.solRhythm; else if (isBuild()) B.kind = B.kind === 'rhythm' ? 'solfege' : 'rhythm'; }
    else if (k === 'barreset') mbarReset(SR_BARCFG);
    else if (k === 'metro') st[st.mode].metronome = !st[st.mode].metronome;   // live: the next beat follows
    else if (k === 'show') st.show = !st.show;
    else if (k === 'nums') st[st.mode].measureNums = !st[st.mode].measureNums;
    else if (k === 'step') {
      const o = st[st.mode], f = b.dataset.f, lim = f === 'measures' ? [1, 16] : [30, 200];
      o[f] = Math.max(lim[0], Math.min(lim[1], (Number(o[f]) || 0) + Number(b.dataset.d)));
      if (f === 'measures') { srStop(); regen(); }
    }
    else if (k === 'playhead') st.playhead = ({ beat: 'measure', measure: 'notes', notes: 'off', off: 'beat' })[st.playhead ?? 'beat'];   // Beat → Measure → Note → Off
    else if (k === 'grrecent') { if (typeof grShowRecent === 'function') grShowRecent(host); return; }
    else if (k === 'grade') {                                   // a take running: this stops and grades it
      if (GR.on || GR.starting) { closeGradeMenu(); grStart(host, V(), timeline, b); return; }
      host.querySelector('.sr-grmenu') ? closeGradeMenu() : openGradeMenu(b); return;
    }
    else if (k === 'gradego') {                                 // what's on screen (the built example, or rhythm only)
      const v = b.dataset.v === 'mic' ? 'mic' : 'tap', gb = host.querySelector('[data-sr="grade"]'); closeGradeMenu();
      if (typeof S !== 'undefined' && S.settings && S.settings.gradeInput !== v) { S.settings.gradeInput = v; save(); }
      if (gb) grStart(host, V(), timeline, gb, v); return;
    }
    else if (k === 'gradecal') { closeGradeMenu(); if (typeof openAvCal === 'function') openAvCal(); return; }
    else if (k === 'settings') st.settingsOpen = !st.settingsOpen;
    else if (k === 'fullscreen') { window.toggleNotationFS?.(host, 'sr'); return; }
    else if (k === 'play') {
      if (SR_PLAY.master) { const same = SR_PLAY.host === host; if (!same && SR_PLAY.host) srHidePlayhead(SR_PLAY.host); srStop(); if (same) return; }   // Play here while another view plays: switch to this one
      if (!timeline.length) return;
      const live = new Proxy({}, { get: (_, key) => V()[key] });   // always the current view
      const clock = srPlay(live, timeline, () => srHidePlayhead(host)); SR_PLAY.host = host; SR_PLAY.live = live; SR_PLAY.clock = clock; b.innerHTML = IC('ico:stop') + ' Stop';
      srAnimate(host, live, () => timeline, clock); return;
    } else if (k === 'save') {
      const cls = currentClass(); if (!cls) return toast('Show a class first (Class picker in the dock) to save this to it.');
      const copy = JSON.parse(JSON.stringify(st)); copy.settingsOpen = false; copy.show = false;
      if (copy.build) { copy.build.hist = []; copy.build.sel = null; }
      cls.resources.push({ id: uid(), title: isBuild() ? 'My ' + (st.build.kind === 'rhythm' ? 'rhythm' : 'solfege') + ' example' : st.mode === 'rhythm' ? 'Rhythm reading' : 'Solfege reading', sight: copy });
      save(); P.stageKey = ''; toast(`Saved to ${cls.name} — it's now a tab on the class screen.`); return;
    } else if (k === 'print') {
      srOpenWorksheet(st, V()); return;
    } else if (k === 'assign') {
      if (typeof window.HW_TEACHER?.openAssignFromSight === 'function') window.HW_TEACHER.openAssignFromSight(st, V()); return;
    }
    onChange && onChange(st); render();
  };
  host.onchange = e => {
    if (typeof GR !== 'undefined' && (GR.on || GR.starting)) grStop(false);
    const el = e.target, o = st[st.mode];
    if (el.dataset.pitch != null) {
      const pitches = new Set(srPitchPool(o)), pitch = Number(el.dataset.pitch);
      if (!el.checked && pitches.size === 1) {
        el.checked = true;
        toast('Keep at least one pitch checked.');
        return;
      }
      if (el.checked) pitches.add(pitch); else pitches.delete(pitch);
      o.customPitches = [...pitches];
    } else if (el.dataset.cell) {
      const set = new Set(o.cells); el.checked ? set.add(el.dataset.cell) : set.delete(el.dataset.cell); o.cells = [...set];
    } else if (el.dataset.k) {
      const k = el.dataset.k;
      if (k === 'rhythmSystem') {
        if (typeof S !== 'undefined') { (S.settings ||= {}).rhythmSystem = el.value; save(); }
        if (typeof refreshRhythmCounts === 'function') refreshRhythmCounts();
        render(); return;
      }
      if (k === 'range' && el.value === 'custom' && !o.customPitches?.length) o.customPitches = srPitchPool(o);
      o[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? clamp(k === 'measures' ? Math.round(Number(el.value) || 1) : Number(el.value) || 1, Number(el.min), Number(el.max)) : k === 'countIn' ? Number(el.value) : el.value;
      if (k === 'countIn' && o.countIn === 0 && st.mode === 'solfege') o.countPitch = 'none';
      if (k === 'ts' && (st.mode === 'rhythm' || st.mode === 'solfege')) {   // switching simple ↔ compound swaps the note choices
        const table = srCellTable(st.mode, o.ts);
        if (!o.cells.some(c => table[c])) o.cells = SR_METERS[o.ts][1] === 'compound' ? (st.mode === 'rhythm' ? ['dq', 'eee', 'qe', 'dh'] : ['dq', 'qe', 'dh'])
          : (st.mode === 'rhythm' ? ['q', 'h', 'ee', 'qr'] : ['q', 'h', 'w']);
      }
    } else return;
    if (isBuild()) {
      if (el.dataset.k === 'ts' && SR_METERS[o.ts][1] !== (o.__kindTs || SR_METERS['4/4'][1]) && o.items.length) { srBuildPush(o); o.items = []; o.pitches = []; o.sel = null; toast('The blocks are different in this meter, so the example was cleared (Undo brings it back).'); }
      o.__kindTs = SR_METERS[o.ts][1];
      srStop(); onChange && onChange(st); render(); return;
    }
    if (!['key', 'scale', 'clef', 'tempo', 'metronome', 'sound', 'measureNums', 'countIn', 'countPitch', 'gradeVoice', 'instrument', 'artic'].includes(el.dataset.k)) { srStop(); regen(); }
    onChange && onChange(st); render();
  };
  // redraw notation when the window is resized
  let rt = null;
  const doResizeRedraw = () => {
    if (!host.isConnected) { cleanupResize(); return; }
    const sv = host.querySelector('.sr-staff');
    if (sv && (!isBuild() || st.build?.items.length)) {
      timeline = srDraw(sv, V());
      host.__timeline = timeline;
      drawFrom(); markSel(); host.__grRedraw();
      host.__srRepaint?.();
    }
  };
  const scheduleResizeRedraw = (delay = 120) => {
    clearTimeout(rt);
    if (!delay) { doResizeRedraw(); return; }
    rt = setTimeout(doResizeRedraw, delay);
  };
  const onWinResize = () => scheduleResizeRedraw(120);
  const onNativeResize = () => scheduleResizeRedraw(0);
  const ro = new ResizeObserver(() => scheduleResizeRedraw(120));
  const cleanupResize = () => {
    clearTimeout(rt);
    closeBuildClear();
    document.removeEventListener('pointerdown', onDocMenuDown, true);
    ro.disconnect();
    window.removeEventListener('resize', onWinResize);
    window.removeEventListener('rehearsal-resize', onNativeResize);
  };
  host.__cleanupResize = cleanupResize;
  ro.observe(host);
  window.addEventListener('resize', onWinResize);
  window.addEventListener('rehearsal-resize', onNativeResize);
  render();
  if (carryPlay && SR_PLAY.master && SR_PLAY.live && SR_PLAY.clock) srAnimate(host, SR_PLAY.live, () => timeline, SR_PLAY.clock);   // playhead on the new copy
  return st;
}
// Space bar plays / stops the sight-reading example you used last (unless you're typing,
// or you used the score player more recently — then Space is the score player's).
let SR_ACTIVE = null;
// while building: arrows move / re-pitch the selected note, Delete removes it, ⌘Z undoes
// (caught first, so they don't also move the agenda)
document.addEventListener('keydown', e => {
  if (e.code === 'Space' || !SR_ACTIVE || !SR_ACTIVE.isConnected || !SR_ACTIVE.__buildKey || (window.__spaceTarget && window.__spaceTarget !== 'sr')) return;
  if (document.body.classList.contains('notation-fs-active')) return;
  if (SR_ACTIVE.closest?.('.hw-student-view') || e.target.closest?.('.sb')) return;
  if (document.querySelector('.sr-grmenu, #bug-modal, #wn-modal, #av-cal, #sr-ws-modal, #gr-card, .modal:not([hidden])')) return;
  if (e.target.closest?.('input,textarea,select,[contenteditable="true"]')) return;
  if (SR_ACTIVE.__buildKey(e)) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
document.addEventListener('keydown', e => {
  if (e.code !== 'Space' || e.repeat || e.target.closest?.('input,textarea,select,[contenteditable="true"]')) return;
  if (window.__spaceTarget && window.__spaceTarget !== 'sr') return;
  if (document.querySelector('.sr-grmenu, #bug-modal, #wn-modal, #av-cal, #sr-ws-modal, #gr-card, .modal:not([hidden])')) return;            // modal / Grade menu is open
  let h = SR_ACTIVE && SR_ACTIVE.isConnected ? SR_ACTIVE : null;
  if (!h) h = [...document.querySelectorAll('.sr-host')].find(x => x.offsetParent);   // the one on screen
  if (!h) return;
  const b = h.querySelector('[data-sr="play"]'); if (!b) return;
  e.preventDefault(); if (document.activeElement?.tagName === 'BUTTON') document.activeElement.blur();   // a focused button would also click
  SR_ACTIVE = h; b.click();
});
window.mountSight = mountSight;
// Printable Sight-Reading Worksheets & Teacher Answer Keys live in web/sight-print.js.

// If the main app drew windows before this file loaded, mount them now.
if (typeof mountSightHosts === "function") mountSightHosts();
