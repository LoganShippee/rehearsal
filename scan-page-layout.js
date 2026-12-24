'use strict';
/* Rehearsal Scan & Fix — draws one digital page to match one scan page: the same bars on
   each line, at the same heights. The score renderer (OpenSheetMusicDisplay) has no setting
   for this, so sfDrawScanPage steps into its layout while it draws, then steps back out. */

// Pure: works out which bars share a printed line on one scan page.
// Every bar passed in comes back exactly once, in order. lines === null means
// "not sure, let the score renderer choose its own lines".
//   measures: bar indices on this page   boxes: state.pdfMeasureBoxes
//   starts:   Set of bar indices the scan marked as starting a new line on this page
function sfGroupPageLines(measures, boxes, starts) {
  const order = (measures || []).slice();
  const none = (reason) => ({ lines: null, measures: order, source: 'none', sure: false, reason });
  if (!order.length) return none('no-music');
  const ok = b => !!b && [b.x, b.y, b.w, b.h].every(Number.isFinite) &&
    b.x >= 0 && b.y >= 0 && b.w > 0 && b.h > 0 && b.x + b.w <= 1.001 && b.y + b.h <= 1.001;
  const at = mi => (boxes || [])[mi];
  const marked = !!(starts && starts.size);
  // One odd box must not throw away the scan's own line marks; it is just ignored.
  if (!marked && order.some(mi => at(mi) && Number.isFinite(at(mi).x) && !ok(at(mi)))) return none('bad-boxes');
  const known = order.filter(mi => ok(at(mi)));
  if (!marked && known.length < Math.max(1, order.length / 2)) return none('too-few-boxes');
  const mid = b => b.y + b.h / 2;
  // Score files with no page layout give every line the same height, which a real
  // page never does. Their page numbers can't be trusted either.
  if (known.some((mi, i) => i && at(mi).x <= at(known[i - 1]).x) &&
      known.every(mi => at(mi).y === at(known[0]).y && at(mi).h === at(known[0]).h)) return none('flat-boxes');
  const cut = new Set();                 // positions in `order` where a line starts
  let sure = true, last = -1, addedByBox = false;
  if (marked) order.forEach((mi, p) => { if (p && starts.has(mi)) cut.add(p); });
  order.forEach((mi, p) => {
    const b = at(mi);
    if (!ok(b)) return;
    if (last >= 0) {
      const a = at(order[last]);
      const back = b.x <= a.x + 0.005;   // the next bar on a line always sits further right
      const below = b.y >= a.y + a.h - 0.005;
      if (back && mid(b) < mid(a) - 0.05) sure = false; // moved up the page: data out of order
      const has = [...cut].some(c => c > last && c <= p);
      if (!has && (marked ? (a.x - b.x > 0.1 && mid(b) > mid(a) + 0.005) : (back || below))) {
        // Bars with no box between the two lines: share them out by the room left.
        const gap = p - last - 1;
        const roomA = Math.max(0, 0.93 - (a.x + a.w)), roomB = Math.max(0, b.x - 0.1);
        const onA = gap === 0 || roomA + roomB < 0.08 ? gap : Math.round(gap * roomA / (roomA + roomB));
        if (gap) sure = false;
        cut.add(last + 1 + onA);
        addedByBox = true;
      }
    }
    last = p;
  });
  if (!marked && (known[0] !== order[0] || known[known.length - 1] !== order[order.length - 1])) sure = false;
  const lines = [];
  order.forEach((mi, p) => { if (!p || cut.has(p)) lines.push([]); lines[lines.length - 1].push(mi); });
  if (lines.some(l => l.length > 16)) return none('line-too-long');
  if (!sure && !marked && known.some((mi, i) => i && at(mi).x <= at(known[i - 1]).x && mid(at(mi)) < mid(at(known[i - 1])) - 0.05)) {
    return none('out-of-order');
  }
  return { lines, measures: order, source: marked ? (addedByBox ? 'marks+boxes' : 'marks') : 'boxes', sure, reason: '' };
}

// Vertical place of each line, 0..1 of the page. Staff boxes are exact; bar
// boxes can reach into the neighbouring line, so they are only second choice.
function sfLineBands(lines, boxes, staffBoxes) {
  const s = (staffBoxes || []).slice().sort((a, b) => a.y - b.y), n = lines.length;
  if (n && s.length && s.length % n === 0) {
    const k = s.length / n;
    return { source: 'staffs', bands: lines.map((_, i) => {
      const g = s.slice(i * k, i * k + k);
      return { top: g[0].y, bottom: Math.max(...g.map(b => b.y + b.h)) };
    }) };
  }
  const raw = lines.map(l => {
    const b = l.map(mi => (boxes || [])[mi]).filter(b => b && Number.isFinite(b.y));
    if (!b.length) return null;
    const ys = b.map(q => q.y + q.h / 2).sort((x, y) => x - y);
    return ys[Math.floor(ys.length / 2)];
  });
  if (raw.every((v, i) => v != null && (!i || v > raw[i - 1] + 0.02))) {
    return { source: 'boxes', bands: raw.map(c => ({ centre: c })) };
  }
  return { source: 'even', bands: null };
}

// Size of one staff space on the scan, as a fraction of the page height, or null.
// The scanner reports a piano's two staves as ONE tall box, so only boxes that
// belong to single-staff parts can be measured directly.
function sfStaffSpaceFrac(lines, staffBoxes, parts) {
  const n = lines ? lines.length : 0, s = (staffBoxes || []).slice().sort((a, b) => a.y - b.y);
  if (!n || !s.length || s.length % n) return null;
  const k = s.length / n, staves = (parts || []).map(p => Math.max(1, p.staves || 1));
  if (k !== staves.length) {                     // one box per staff
    if (k !== staves.reduce((a, b) => a + b, 0)) return null;
    staves.length = 0; for (let i = 0; i < k; i++) staves.push(1);
  }
  const hs = s.map((b, i) => staves[i % k] === 1 ? b.h / 4 : b.h / 15).filter((_, i) => staves[i % k] === 1 || !staves.includes(1));
  hs.sort((a, b) => a - b);
  return hs[Math.floor(hs.length / 4)] || null;  // a tilted scan only ever makes boxes taller
}

// Choir scores leave out the staves that rest for a whole line, so lines can have different numbers of staves.
// Works out which staves each line shows, or null when every line shows them all (or it can't be sure).
//   boxes: the scan's staves on that line   shown: part indices printed there   hide: staves to leave out,
//   counted down through all the parts   printed: does the count of staves shown match the scan?
//   resting: sfRestingBars from when the scan opened. A staff emptied by hand since then stays on the page.
const sfHasNotes = m => (m?.entries || []).some(e => e.kind === 'note' && !e.isRest);
const sfRestingBars = model => new Set((model?.parts || []).flatMap(p =>
  (p.measures || []).filter(m => m.sourceMeasureIndex != null && !sfHasNotes(m)).map(m => `${p.id}:${m.sourceMeasureIndex}`)));
function sfPrintedStaves(lines, boxes, staffBoxes, parts, resting) {
  const s = (staffBoxes || []).slice().sort((a, b) => a.y - b.y), all = parts || [];
  if (!lines || !s.length || s.length === lines.length * all.length) return null;
  const mid = a => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
  const spans = lines.map(l => {
    const b = l.map(mi => (boxes || [])[mi]).filter(b => b && Number.isFinite(b.y));
    return b.length ? { top: mid(b.map(q => q.y)), bottom: mid(b.map(q => q.y + q.h)) } : null;
  });
  if (spans.includes(null)) return null;
  const rows = lines.map(() => ({ boxes: [], shown: [], hide: new Set() }));
  let last = 0;
  for (const b of s) {
    const y = b.y + b.h / 2;
    const away = spans.map(p => Math.max(0, p.top - y, y - p.bottom) + Math.abs(y - (p.top + p.bottom) / 2) / 1000);
    const i = away.indexOf(Math.min(...away));
    if (i < last) return null;
    rows[last = i].boxes.push(b);
  }
  if (rows.some(r => !r.boxes.length || r.boxes.length > all.length)) return null;
  // Room for a whole staff between two others: the scanner probably missed one there, so that line leaves nothing out.
  const usual = mid(rows.flatMap(r => r.boxes.slice(1).map((b, i) => b.y - r.boxes[i].y - r.boxes[i].h))) ?? 0;
  const tall = Math.min(...s.map(b => b.h));
  const roomBetween = (a, b) => b.y - a.y - a.h > 1.7 * Math.max(usual, tall) + tall;
  rows.forEach((row, i) => {
    const missed = row.boxes.some((b, j) => j && roomBetween(row.boxes[j - 1], b));
    const sings = all.map(p => lines[i].some(mi => {
      const m = p.measures?.[mi];
      return sfHasNotes(m) || (resting && m?.sourceMeasureIndex != null && !resting.has(`${p.id}:${m.sourceMeasureIndex}`));
    }));
    const quiet = sings.filter(x => !x).length, missing = all.length - row.boxes.length;
    // More resting staves than missing ones: no telling which were printed, so show them all.
    const leaveOut = !missed && quiet <= missing && quiet < all.length;
    let staff = 0;
    all.forEach((p, pi) => {
      const hidden = leaveOut && !sings[pi];
      if (!hidden) row.shown.push(pi);
      for (let n = Math.max(1, p.staves || 1); n > 0; n--, staff++) if (hidden) row.hide.add(staff);
    });
    row.printed = row.shown.length === row.boxes.length;
  });
  return rows;
}

// Left and right edges of the printed staves, 0..1 of the page width.
function sfPageSides(lines, staffBoxes) {
  const s = (staffBoxes || []).filter(b => b.w > 0.4);
  if (!lines || !s.length) return null;
  const mid = a => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
  const left = mid(s.map(b => b.x)), right = mid(s.map(b => b.x + b.w));
  // A photocopy can have a wide blank strip down one side. Past this, it is a staff only partly found.
  return left < 0.4 && right > 0.6 && right - left > 0.5 ? { left, right: 1 - right } : null;
}

// Everything the drawing needs to know about one scan page.
//   resting: see sfPrintedStaves   showAll: the teacher asked to see the resting staves too
function sfScanPagePlan(model, measures, boxes, staffBoxes, aspect, resting, showAll) {
  const g = sfGroupPageLines(measures, boxes, sfLineStartsFromModel(model, measures));
  const found = sfPrintedStaves(g.lines, boxes, staffBoxes, model.parts, resting);
  // One line that doesn't add up means the staves can't be placed exactly, so the bars' own boxes are used instead.
  const rows = !showAll && found?.every(r => r.printed) ? found : null;
  const full = rows?.[0];
  const space = full ? sfStaffSpaceFrac([0], full.boxes, full.shown.map(pi => model.parts[pi])) : sfStaffSpaceFrac(g.lines, staffBoxes, model.parts);
  const width = Math.max(95, Math.min(210, space ? aspect / space : 140));
  const b = rows ? { source: 'printed', bands: rows.map(r => ({ top: r.boxes[0].y, bottom: Math.max(...r.boxes.map(q => q.y + q.h)) })) }
    : g.lines ? sfLineBands(g.lines, boxes, staffBoxes) : { source: 'none', bands: null };
  return { lines: g.lines, why: g.reason || g.source, margins: sfPageSides(g.lines, staffBoxes), bands: b.bands, bandSource: b.source, width, aspect,
    hide: found && !showAll ? found.map(r => r.hide) : [], canHide: !!found?.some(r => r.hide.size),
    starts: new Set((g.lines || []).map(l => measures.indexOf(l[0]))) };
}

// Draws the loaded score as one page: the plan's lines, at the plan's heights.
// Synchronous. The builder hook is only in place while this function runs.
function sfDrawScanPage(osmd, hostEl, plan, scale) {
  const B = window.opensheetmusicdisplay.MusicSystemBuilder.prototype, r = osmd.EngravingRules, g = osmd.GraphicSheet;
  const K = 0.05, spread = B.optimizeDistanceBetweenStaffLines, calc = g.reCalculate;
  const forced = !!plan.lines;
  r.NewSystemAtXMLNewSystemAttribute = forced;
  r.NewSystemAtXMLNewPageAttribute = false;
  r.StretchLastSystemLine = forced;
  r.PageTopMargin = 5; r.PageBottomMargin = 0;
  osmd.Sheet.MeasureWidthFactor = forced ? K : 1;
  osmd.Sheet.SourceMeasures.forEach((m, i) => { m.printNewPageXml = false; m.printNewSystemXml = forced && i > 0 && plan.starts.has(i); });
  let k = scale || 1, out;
  try {
    for (let pass = 1; ; pass++) {
      const W = plan.width * k, H = W / plan.aspect;
      r.PageLeftMargin = plan.margins ? Math.max(2, plan.margins.left * W) : 5;
      r.PageRightMargin = plan.margins ? Math.max(1, plan.margins.right * W) : 5;
      const want = plan.bands ? plan.bands.map(b => b.centre != null ? { centre: b.centre * H } : { top: b.top * H, bottom: b.bottom * H }) : null;
      B.optimizeDistanceBetweenStaffLines = function (sys) {
        spread.call(this, sys);
        const line = this.musicSystems.indexOf(sys), t = want && want[line], L = sys.StaffLines, n = L.length;
        const hide = (forced && plan.hide[line]) || new Set();
        if (n < 2 || (!hide.size && (!t || t.top == null))) return;
        const y = L.map(s => s.PositionAndShape.RelativePosition.y), seen = L.map((_, i) => i).filter(i => !hide.has(i));
        // Close up the room of the staves left out.
        const at = [y[0]];
        for (let j = 1; j < seen.length; j++) at.push(at[j - 1] + Math.max(y[seen[j - 1] + 1] - y[seen[j - 1]], y[seen[j]] - y[seen[j] - 1]));
        const extra = t && t.top != null ? (t.bottom - t.top) - (at[at.length - 1] - at[0] + 4) : 0;
        if (extra <= 0 && !hide.size) return;
        if (extra > 0) at.forEach((v, j) => { if (j) at[j] = v + extra * j / (at.length - 1); });
        // A staff left out sits behind the next one shown, so the lines joining the staves still meet.
        for (let i = 0, j = 0; i < n; i++) {
          this.updateStaffLinesRelativePosition(sys, i, at[Math.min(j, at.length - 1)]);
          if (i === seen[j]) j++;
          else sys.labels.remove(L[i].ParentStaff.ParentInstrument);
        }
        const a = L[seen[0]].PositionAndShape, z = L[seen[seen.length - 1]].PositionAndShape;
        sys.PositionAndShape.BorderTop = a.RelativePosition.y + a.BorderTop;
        sys.PositionAndShape.BorderBottom = z.RelativePosition.y + z.BorderBottom;
      };
      g.reCalculate = function () {
        calc.call(g);
        const page = g.MusicPages[0]; let end = 0; const moved = [];
        page.MusicSystems.forEach((s, i) => {
          const p = s.PositionAndShape, first = s.StaffLines[0].PositionAndShape.RelativePosition.y;
          const last = s.StaffLines[s.StaffLines.length - 1].PositionAndShape.RelativePosition.y + 4, t = want && want[i];
          let y = p.RelativePosition.y;
          if (t) y = t.top != null ? t.top - first : t.centre - (first + last) / 2;
          const free = Math.max(y, end + 0.5 - p.BorderTop);
          if (t) moved.push(+(free - y).toFixed(2));
          p.RelativePosition.y = free; end = free + p.BorderBottom;
        });
        const over = Math.max(0, end - H), full = r.RenderTitle ? r.TitleTopDistance : 0;
        page.PositionAndShape.BorderTop = 0;
        page.PositionAndShape.BorderBottom = Math.max(H, end) - r.PageBottomMargin - full;
        page.PositionAndShape.calculateAbsolutePositionsRecursiveWithoutTopelement();
        const f = page.MusicSystems.map(s => s.StaffLines[0].Measures[0].staffEntriesScaleFactor * K);
        out = { over, moved, squeeze: forced ? Math.min(...f) : 1, systems: page.MusicSystems.length };
      };
      hostEl.style.width = W * 10 + 'px';
      osmd.zoom = 1;                             // load() resets it anyway; the page is sized by CSS
      osmd.render();
      Object.assign(out, { k, W, H, pass });
      if (pass >= 7 || (out.over < 0.5 && out.squeeze >= 0.8)) {
        hostEl.querySelectorAll('.staffline').forEach((el, i) => {
          const n = g.MusicPages[0].MusicSystems[0].StaffLines.length;
          el.classList.toggle('sf-staff-out', !!(forced && plan.hide[Math.floor(i / n)]?.has(i % n)));
        });
        return out;
      }
      k *= Math.max(1.06, Math.min(1.35, Math.max((H + out.over) / H, 0.85 / out.squeeze)));
    }
  } finally { B.optimizeDistanceBetweenStaffLines = spread; delete g.reCalculate; }
}
