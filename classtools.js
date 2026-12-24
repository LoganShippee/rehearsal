'use strict';
// Points, Random and Board as windows, like Calendar or Solfege board: drag, resize, tile, maximize, and pin as a
// class tab. Points and Random reuse the old floating tools' contents (toolBody in app.js) and their actions; the
// text grows with the window (classtools.css). Loaded after widgets.js.
Object.assign(WIDGETS, {
  points: { title: 'Points', icon: 'ico:points' },
  random: { title: 'Random', icon: 'ico:random' },
  draw: { title: 'Board', icon: 'ico:board' },
});
WG_EXTRA.points = h => { h.innerHTML = `<div class="ct ct-points">${toolBody('points')}</div>`; };
WG_EXTRA.random = h => { h.innerHTML = `<div class="ct ct-random">${toolBody('random')}</div>`; };

// One Points, Random or Board window at a time; a second click brings it to the front. (Points and Random show the
// current class; pin a Board as a class tab to start a fresh one.)
function ctOpen(kind, size) { const ex = winList().find(w => w.kind === kind); if (ex) return bringToFront(ex); addWindow({ kind }, size); }

// ============================================================ Board: a drawing window with music paper
// The page is drawn at a fixed logical width (DRAW_W) and scaled by fit-width * zoom (50%–300%).
// Wrapping .db-page in .db-stage (sized to the exact scaled pixels) gives accurate 2D scrollbars in .db-view.
const DRAW_W = 1000;
const DRAW_MIN_H = 1400;   // generous scrollable height (8+ staff systems) so resizing smaller never clips strokes
const DRAW_Z_MIN = 0.5, DRAW_Z_MAX = 3.0;
// Marks are saved with the class data (and its cloud backup, which has a size limit), so one board stays under ~70 KB
const DRAW_MAX_PTS = 8000;
const DRAW_PEN = { t: 'pen', c: '#111111', w: 5 };   // shared by every board
const DRAW_COLORS = [['#111111', 'Black'], ['#1d4ed8', 'Blue'], ['#e63946', 'Red'], ['#2a9d8f', 'Green'], ['#f4a261', 'Orange'], ['#7b2cbf', 'Purple']];
const DRAW_SIZES = [[3, 'Thin'], [5, 'Medium'], [10, 'Thick']];
const DRAW_PAPERS = [['blank', 'Blank'], ['staff', 'Music staff'], ['treble', 'Treble staff'], ['bass', 'Bass staff'], ['alto', 'Alto staff'], ['grand', 'Grand staff'], ['grid', 'Grid']];
let DRAW_SPACE = false;   // held Space key temporarily activates Pan mode
const drawEraseR = () => DRAW_PEN.w * 3.5 + 4;

function drawState(h) {
  const rid = h.dataset.wgRes, wid = h.dataset.wgWin;
  const holder = rid ? findRes(rid)?.widget : wid ? findWin(wid) : null;
  const st = holder ? (holder[rid ? 'state' : 'wgState'] ||= {}) : (h.__st ||= {});
  st.paper ||= S.settings.boardPaper || 'staff';
  if (!Array.isArray(st.strokes)) st.strokes = [];
  else if (st.strokes.some(s => !Array.isArray(s?.p) || !s.p.length)) st.strokes = st.strokes.filter(s => Array.isArray(s?.p) && s.p.length);
  return st;
}
const drawNum = v => Math.round(+v) || 0;   // whole page units are fine enough on a 1000-wide page and save space
const drawPts = st => st.strokes.reduce((n, s) => n + s.p.length, 0);
const drawMaxY = st => st.strokes.reduce((m, s) => s.p.reduce((mm, q) => Math.max(mm, +q[1] || 0), m), 0);
function drawPath(s) {
  const p = s.p.length === 1 ? [s.p[0], s.p[0]] : s.p;   // a single tap still leaves a dot
  const hl = s.t === 'hl';
  return `<path d="M${p.map(q => drawNum(q[0]) + ' ' + drawNum(q[1])).join('L')}" stroke="${esc(s.c)}" stroke-width="${drawNum(s.w) * (hl ? 3 : 1)}"${hl ? ' stroke-opacity=".35"' : ''}/>`;
}
function drawBarHTML(st, undoN, z = 1) {
  const b = (k, v, on, title, inner) => `<button data-db="${k}" data-v="${v}" class="${on ? 'on' : ''}" title="${title}" aria-label="${title}">${inner}</button>`;
  return `<div class="db-bar">
    ${b('t', 'pen', DRAW_PEN.t === 'pen', 'Pen', IC('ico:pen'))}${b('t', 'hl', DRAW_PEN.t === 'hl', 'Highlighter', IC('ico:highlight'))}${b('t', 'erase', DRAW_PEN.t === 'erase', 'Eraser (drag to erase; use size dots to resize)', IC('ico:erase'))}${b('t', 'pan', DRAW_PEN.t === 'pan', 'Pan / scroll (or hold Space + drag)', IC('ico:hand'))}
    <span class="db-sep"></span>
    ${DRAW_COLORS.map(([c, n]) => `<button data-db="c" data-v="${c}" class="db-dot ${DRAW_PEN.c === c ? 'on' : ''}" style="background:${c}" title="${n}" aria-label="${n}"></button>`).join('')}
    <span class="db-sep"></span>
    ${DRAW_SIZES.map(([w, n]) => b('w', w, DRAW_PEN.w === w, n, `<i class="db-size" style="width:${w + 3}px;height:${w + 3}px"></i>`)).join('')}
    <span class="db-sep"></span>
    <select data-db-paper title="Paper" aria-label="Paper">${DRAW_PAPERS.map(([v, l]) => `<option value="${v}" ${st.paper === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <span class="db-sep"></span>
    <div class="db-zoom" role="group" aria-label="Zoom">
      <button data-db="zout" title="Zoom out" aria-label="Zoom out">${IC('ico:minus')}</button>
      <button data-db="zreset" class="db-zpct" title="Reset zoom to 100%" aria-label="Reset zoom to 100%">${Math.round(z * 100)}%</button>
      <button data-db="zin" title="Zoom in" aria-label="Zoom in">${IC('ico:plus')}</button>
      <button data-db="zfit" class="db-zfit" title="Fit width to window" aria-label="Fit to window">Fit</button>
    </div>
    <span class="grow"></span>
    <button data-db="undo" title="Undo" aria-label="Undo" ${undoN ? '' : 'disabled'}>${IC('ico:undo')}</button>
    <button data-db="clear" title="Clear the board (can be undone)" aria-label="Clear the board">${IC('ico:trash')}</button>
  </div>`;
}
function renderDraw(h) {
  const st = drawState(h);
  h.__undo ||= [];
  h.__z = clamp(Number(h.__z || st.zoom || 1) || 1, DRAW_Z_MIN, DRAW_Z_MAX);
  h.innerHTML = `<div class="db">${drawBarHTML(st, h.__undo.length, h.__z)}<div class="db-view"><div class="db-stage"><div class="db-page"><svg class="db-ink" xmlns="http://www.w3.org/2000/svg"></svg><div class="db-eraser-ring" hidden></div></div></div><div class="db-more-wrap"><button type="button" class="db-more" data-db="more">${IC('ico:plus')} More space</button></div></div></div>`;
  const dbRoot = h.querySelector('.db');
  // Integration contract with window.__pinch in web/app.js
  dbRoot.__zoomBy = (factor, clientX, clientY) => drawZoomBy(h, factor, clientX, clientY);
  dbRoot.__zoomReset = () => drawZoomTo(h, 1);
  dbRoot.__zoomToggle = (clientX, clientY) => drawZoomTo(h, (h.__z || 1) > 1.05 ? 1 : 1.75, clientX, clientY);
  drawSyncPanClass();
  drawPaint(h, st);
  drawFit(h);
  if (!h.__ro) { h.__ro = new ResizeObserver(() => { if (!h.isConnected) { h.__ro.disconnect(); h.__ro = null; return; } drawFit(h); }); h.__ro.observe(h); }
  if (!h.__wired) { h.__wired = true; drawWire(h); }
}
function drawPaint(h, st = drawState(h)) {
  const page = h.querySelector('.db-page'), svg = h.querySelector('.db-ink'); if (!page) return;
  page.style.background = (st.paper !== 'blank' && boardPaper(st.paper)) || '#ffffff';
  svg.innerHTML = st.strokes.map(drawPath).join('');
}
function drawFit(h) {
  const view = h.querySelector('.db-view'), stage = h.querySelector('.db-stage'), page = h.querySelector('.db-page'), svg = h.querySelector('.db-ink');
  if (!view || !stage || !page || !view.clientWidth) return;
  const st = drawState(h);
  const z = clamp(Number(h.__z) || 1, DRAW_Z_MIN, DRAW_Z_MAX);
  const baseK = view.clientWidth / DRAW_W;
  const k = baseK * z;
  const H = Math.max(DRAW_MIN_H, Number(st.height) || 0, Math.ceil(view.clientHeight / baseK), Math.ceil(drawMaxY(st) + 240));
  h.__baseK = baseK; h.__k = k; h.__H = H;
  stage.style.width = Math.round(DRAW_W * k) + 'px';
  stage.style.height = Math.round(H * k) + 'px';
  page.style.width = DRAW_W + 'px'; page.style.height = H + 'px'; page.style.transform = `scale(${k})`;
  svg.setAttribute('viewBox', `0 0 ${DRAW_W} ${H}`); svg.setAttribute('width', DRAW_W); svg.setAttribute('height', H);
  const pct = h.querySelector('.db-zpct'); if (pct) pct.textContent = Math.round(z * 100) + '%';
  const zout = h.querySelector('[data-db="zout"]'); if (zout) zout.disabled = z <= DRAW_Z_MIN + 0.001;
  const zin = h.querySelector('[data-db="zin"]'); if (zin) zin.disabled = z >= DRAW_Z_MAX - 0.001;
}
function drawZoomTo(h, targetZ, clientX, clientY) {
  const view = h.querySelector('.db-view'), stage = h.querySelector('.db-stage'), page = h.querySelector('.db-page');
  if (!view || !stage || !page) return;
  const oldZ = clamp(Number(h.__z) || 1, DRAW_Z_MIN, DRAW_Z_MAX);
  const nextZ = clamp(Number(targetZ) || 1, DRAW_Z_MIN, DRAW_Z_MAX);
  const oldK = h.__k || (view.clientWidth / DRAW_W) * oldZ;
  const vr = view.getBoundingClientRect(), pr = page.getBoundingClientRect();
  const vx = clientX != null ? clientX - vr.left : view.clientWidth / 2;
  const vy = clientY != null ? clientY - vr.top : view.clientHeight / 2;
  const lx = (vr.left + vx - pr.left) / oldK;
  const ly = (vr.top + vy - pr.top) / oldK;
  h.__z = nextZ;
  const st = drawState(h); st.zoom = +nextZ.toFixed(3);
  drawFit(h);
  const newK = h.__k || oldK;
  view.scrollLeft = Math.max(0, stage.offsetLeft + lx * newK - vx);
  view.scrollTop = Math.max(0, stage.offsetTop + ly * newK - vy);
}
function drawZoomBy(h, factor, clientX, clientY) {
  if (!Number.isFinite(factor) || factor <= 0) return;
  drawZoomTo(h, (h.__z || 1) * factor, clientX, clientY);
}
function drawSyncPanClass() {
  const on = DRAW_PEN.t === 'pan' || DRAW_SPACE;
  const er = DRAW_PEN.t === 'erase' && !DRAW_SPACE;
  for (const db of document.querySelectorAll('.db')) {
    db.classList.toggle('is-pan', on);
    db.classList.toggle('is-erase', er);
    if (!er) {
      const ring = db.querySelector('.db-eraser-ring');
      if (ring) { ring.hidden = true; ring.classList.remove('is-erasing'); }
    }
  }
}
function drawSyncBars() {
  for (const bar of document.querySelectorAll('.db-bar')) for (const b of bar.querySelectorAll('[data-db="t"],[data-db="c"],[data-db="w"]'))
    b.classList.toggle('on', String(DRAW_PEN[b.dataset.db]) === b.dataset.v);
  drawSyncPanClass();
}
function drawUndoBtn(h) { const u = h.querySelector('[data-db="undo"]'); if (u) u.disabled = !h.__undo.length; }
function drawChanged(h) { drawUndoBtn(h); save(); }

// Spacebar temporary Pan mode while a Drawing Board is on screen
document.addEventListener('keydown', e => {
  if (e.code !== 'Space' || e.repeat || DRAW_SPACE) return;
  if (e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
  if (!document.querySelector('.db')) return;
  DRAW_SPACE = true; drawSyncPanClass();
});
document.addEventListener('keyup', e => {
  if (e.code !== 'Space' || !DRAW_SPACE) return;
  DRAW_SPACE = false; drawSyncPanClass();
});
window.addEventListener('blur', () => { if (DRAW_SPACE) { DRAW_SPACE = false; drawSyncPanClass(); } });

function drawWire(h) {
  let cur = null;
  const touches = new Map();
  let pinch = null;
  let gestBase = null;
  const at = e => { const r = h.querySelector('.db-page').getBoundingClientRect(), k = h.__k || 1; return [drawNum((e.clientX - r.left) / k), drawNum((e.clientY - r.top) / k)]; };
  const pushPt = (seg, x, y) => {
    const nx = drawNum(x), ny = drawNum(y);
    const prev = seg[seg.length - 1];
    if (!prev || prev[0] !== nx || prev[1] !== ny) seg.push([nx, ny]);
  };
  const eraseCircle = (strokes, cx, cy, R) => {
    const r2 = R * R, out = [];
    let changed = false;
    for (const s of strokes) {
      const pts = s.p;
      let minX = pts[0][0], maxX = minX, minY = pts[0][1], maxY = minY;
      for (let i = 1; i < pts.length; i++) {
        const px = pts[i][0], py = pts[i][1];
        if (px < minX) minX = px; if (px > maxX) maxX = px;
        if (py < minY) minY = py; if (py > maxY) maxY = py;
      }
      if (cx + R < minX || cx - R > maxX || cy + R < minY || cy - R > maxY) { out.push(s); continue; }
      if (pts.length === 1) {
        if (Math.hypot(pts[0][0] - cx, pts[0][1] - cy) <= R) changed = true;
        else out.push(s);
        continue;
      }
      const pieces = [];
      let seg = [];
      let strokeHit = false;
      const flush = () => { if (seg.length >= 2) pieces.push(seg); else if (seg.length === 1) strokeHit = true; seg = []; };
      for (let i = 0; i < pts.length - 1; i++) {
        const ax = pts[i][0], ay = pts[i][1], bx = pts[i + 1][0], by = pts[i + 1][1];
        const dx = bx - ax, dy = by - ay, fx = ax - cx, fy = ay - cy;
        const a = dx * dx + dy * dy;
        if (a < 1e-6) {
          if (fx * fx + fy * fy <= r2) { strokeHit = true; flush(); }
          else pushPt(seg, ax, ay);
          continue;
        }
        const b = 2 * (fx * dx + fy * dy), c = fx * fx + fy * fy - r2;
        const disc = b * b - 4 * a * c;
        if (disc <= 0) {
          pushPt(seg, ax, ay); pushPt(seg, bx, by);
          continue;
        }
        const sd = Math.sqrt(disc);
        const t1 = (-b - sd) / (2 * a), t2 = (-b + sd) / (2 * a);
        if (t2 <= 0 || t1 >= 1) {
          pushPt(seg, ax, ay); pushPt(seg, bx, by);
        } else if (t1 <= 0 && t2 >= 1) {
          strokeHit = true;
          flush();
        } else {
          strokeHit = true;
          if (t1 > 0 && t1 < 1) {
            pushPt(seg, ax, ay);
            pushPt(seg, ax + t1 * dx, ay + t1 * dy);
            flush();
          } else {
            flush();
          }
          if (t2 > 0 && t2 < 1) {
            pushPt(seg, ax + t2 * dx, ay + t2 * dy);
            pushPt(seg, bx, by);
          }
        }
      }
      flush();
      if (!strokeHit) { out.push(s); continue; }
      changed = true;
      for (const p of pieces) out.push({ t: s.t, c: s.c, w: s.w, p });
    }
    return { strokes: changed ? out : strokes, changed };
  };
  const eraseStroke = (st, from, to) => {
    const R = drawEraseR();
    const dist = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const steps = Math.min(28, Math.max(1, Math.ceil(dist / Math.max(4, R * 0.45))));
    let list = st.strokes, any = false;
    for (let i = 0; i <= steps; i++) {
      const f = steps === 0 ? 1 : i / steps;
      const res = eraseCircle(list, from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f, R);
      if (res.changed) { list = res.strokes; any = true; }
    }
    if (!any) return;
    st.strokes = list;
    drawPaint(h, st);
  };
  const showRing = (p, active) => {
    const ring = h.querySelector('.db-eraser-ring'); if (!ring) return;
    const d = drawEraseR() * 2;
    ring.style.left = p[0] + 'px';
    ring.style.top = p[1] + 'px';
    ring.style.width = d + 'px';
    ring.style.height = d + 'px';
    ring.hidden = false;
    ring.classList.toggle('is-erasing', !!active);
  };
  const hideRing = () => {
    const ring = h.querySelector('.db-eraser-ring'); if (!ring) return;
    ring.hidden = true;
    ring.classList.remove('is-erasing');
  };
  h.addEventListener('click', e => {
    const b = e.target.closest('[data-db]'); if (!b || !h.contains(b)) return;
    const k = b.dataset.db, st = drawState(h);
    if (k === 't' || k === 'c' || k === 'w') {
      DRAW_PEN[k] = k === 'w' ? +b.dataset.v : b.dataset.v;
      if (k === 'c' && (DRAW_PEN.t === 'erase' || DRAW_PEN.t === 'pan')) DRAW_PEN.t = 'pen';
      else if (k === 'w' && DRAW_PEN.t === 'pan') DRAW_PEN.t = 'pen';
      return drawSyncBars();
    }
    if (k === 'zin') { drawZoomBy(h, 1.25); return; }
    if (k === 'zout') { drawZoomBy(h, 0.8); return; }
    if (k === 'zreset' || k === 'zfit') {
      drawZoomTo(h, 1);
      const view = h.querySelector('.db-view'); if (view && k === 'zfit') view.scrollLeft = 0;
      return;
    }
    if (k === 'more') {
      st.height = (h.__H || DRAW_MIN_H) + 672;   // +4 staff systems
      drawFit(h); save();
      return;
    }
    if (k === 'undo') { const prev = h.__undo.pop(); if (prev) { st.strokes = prev; drawPaint(h, st); drawChanged(h); } return; }
    if (k === 'clear') { if (!st.strokes.length) return; h.__undo.push(st.strokes); st.strokes = []; drawPaint(h, st); drawChanged(h); }
  });
  h.addEventListener('change', e => {
    if (!e.target.matches('[data-db-paper]')) return;
    const st = drawState(h); st.paper = e.target.value; S.settings.boardPaper = st.paper;   // new boards start on the same paper
    drawPaint(h, st); save();
  });
  // Ctrl/Cmd + wheel (and browser trackpad pinch) zooms smoothly around cursor without double-zooming
  h.addEventListener('wheel', e => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const view = e.target.closest('.db-view'); if (!view) return;
    e.preventDefault(); e.stopPropagation();
    const factor = Math.exp(-e.deltaY * 0.008);
    drawZoomBy(h, clamp(factor, 0.75, 1.35), e.clientX, e.clientY);
  }, { passive: false });
  // Safari trackpad gesture events fallback (in browser mode)
  h.addEventListener('gesturestart', e => {
    if (!e.target.closest('.db-view')) return;
    e.preventDefault(); gestBase = h.__z || 1;
  });
  h.addEventListener('gesturechange', e => {
    if (gestBase == null || !e.target.closest('.db-view')) return;
    e.preventDefault(); drawZoomTo(h, gestBase * (e.scale || 1), e.clientX, e.clientY);
  });
  h.addEventListener('gestureend', () => { gestBase = null; });

  const startPan = (e, view) => {
    e.preventDefault();
    try { view.setPointerCapture(e.pointerId); } catch { }
    cur = { id: e.pointerId, pan: true, view, sx: e.clientX, sy: e.clientY, sl: view.scrollLeft, st: view.scrollTop };
    h.querySelector('.db')?.classList.add('is-panning');
  };
  h.addEventListener('pointerdown', e => {
    const view = e.target.closest('.db-view'); if (!view || e.target.closest('.db-more')) return;
    // Two-finger touch pinch-zoom & pan on touchscreens (iPad)
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) {
        if (cur && cur.g) { cur.g.remove(); cur = null; }
        else if (cur) { cur = null; }
        const [a, b] = [...touches.values()];
        pinch = { dist: Math.hypot(b.x - a.x, b.y - a.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
        return;
      }
    }
    if (cur || pinch) return;
    // Pan mode: Hand tool, Space+drag, or middle mouse button
    if (DRAW_PEN.t === 'pan' || DRAW_SPACE || e.button === 1) { startPan(e, view); return; }
    const svg = e.target.closest('.db-ink'); if (!svg || e.button > 0) return;   // one pointer at a time: a resting palm or second finger is ignored
    e.preventDefault();
    try { svg.setPointerCapture(e.pointerId); } catch { }
    const st = drawState(h), p = at(e);
    if (DRAW_PEN.t === 'erase') { cur = { id: e.pointerId, erase: true, before: st.strokes, last: p }; showRing(p, true); eraseStroke(st, p, p); return; }
    const room = DRAW_MAX_PTS - drawPts(st);
    if (room < 20) { toast('This board is full. Clear it, or pin it as a tab and open a new board.'); return; }
    const s = { t: DRAW_PEN.t, c: DRAW_PEN.c, w: DRAW_PEN.w, p: [p] };
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); svg.appendChild(g); g.innerHTML = drawPath(s);
    cur = { id: e.pointerId, s, g, before: st.strokes, room };
  });
  h.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && touches.size === 2) {
        e.preventDefault();
        const [a, b] = [...touches.values()];
        const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const view = h.querySelector('.db-view');
        if (view) { view.scrollLeft -= (mx - pinch.mx); view.scrollTop -= (my - pinch.my); }
        drawZoomBy(h, dist / pinch.dist, mx, my);
        pinch = { dist, mx, my };
        return;
      }
    }
    if (!cur && !pinch && DRAW_PEN.t === 'erase' && !DRAW_SPACE && e.target.closest('.db-view') && !e.target.closest('.db-more')) {
      showRing(at(e), false);
    } else if (!cur?.erase) {
      hideRing();
    }
    if (!cur || e.pointerId !== cur.id) return;
    if (cur.pan) {
      cur.view.scrollLeft = cur.sl - (e.clientX - cur.sx);
      cur.view.scrollTop = cur.st - (e.clientY - cur.sy);
      return;
    }
    const st = drawState(h);
    if (cur.erase) { const p = at(e); showRing(p, true); eraseStroke(st, cur.last, p); cur.last = p; return; }
    const evs = e.getCoalescedEvents?.() || [];
    for (const ev of evs.length ? evs : [e]) {
      if (cur.s.p.length >= cur.room) break;   // a single very long stroke stops at the board's limit
      const p = at(ev), last = cur.s.p[cur.s.p.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 2) cur.s.p.push(p);
    }
    cur.g.innerHTML = drawPath(cur.s);
  });
  const up = e => {
    if (e.pointerType === 'touch') {
      touches.delete(e.pointerId);
      if (touches.size < 2) pinch = null;
    }
    if (!cur || e.pointerId !== cur.id) return;
    const c = cur, st = drawState(h); cur = null;
    if (c.pan) { h.querySelector('.db')?.classList.remove('is-panning'); return; }
    if (c.erase) {
      if (e.pointerType === 'touch') hideRing();
      else h.querySelector('.db-eraser-ring')?.classList.remove('is-erasing');
      if (st.strokes !== c.before) { h.__undo.push(c.before); drawChanged(h); }
      return;
    }
    h.__undo.push(c.before); st.strokes = [...c.before, c.s];
    const maxY = c.s.p.reduce((m, q) => Math.max(m, q[1]), 0);
    if (maxY > (h.__H || DRAW_MIN_H) - 120) { st.height = Math.max(st.height || DRAW_MIN_H, maxY + 340); drawFit(h); }
    drawChanged(h);
  };
  h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
  h.addEventListener('pointerleave', () => { if (!cur?.erase) hideRing(); });
}
WG_EXTRA.draw = renderDraw;

Object.assign(A, {
  'wm-points': () => ctOpen('points', { w: 0.3, h: 0.5 }),
  'wm-random': () => ctOpen('random', { w: 0.34, h: 0.56 }),
  'wm-draw': () => ctOpen('draw', { w: 0.62, h: 0.74 }),   // pin it as a class tab to start another one
});
