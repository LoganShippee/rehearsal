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
// The page is drawn at a fixed width and scaled to fit the window, so the staff lines and the marks on them grow
// and shrink together when the window is resized. Marks are saved with the window (or the class tab, once pinned).
const DRAW_W = 1000;
// Marks are saved with the class data (and its cloud backup, which has a size limit), so one board stays under ~70 KB
const DRAW_MAX_PTS = 8000;
const DRAW_PEN = { t: 'pen', c: '#111111', w: 5 };   // shared by every board
const DRAW_COLORS = [['#111111', 'Black'], ['#1d4ed8', 'Blue'], ['#e63946', 'Red'], ['#2a9d8f', 'Green'], ['#f4a261', 'Orange'], ['#7b2cbf', 'Purple']];
const DRAW_SIZES = [[3, 'Thin'], [5, 'Medium'], [10, 'Thick']];
const DRAW_PAPERS = [['blank', 'Blank'], ['staff', 'Music staff'], ['treble', 'Treble staff'], ['bass', 'Bass staff'], ['grand', 'Grand staff'], ['grid', 'Grid']];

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
function drawPath(s) {
  const p = s.p.length === 1 ? [s.p[0], s.p[0]] : s.p;   // a single tap still leaves a dot
  const hl = s.t === 'hl';
  return `<path d="M${p.map(q => drawNum(q[0]) + ' ' + drawNum(q[1])).join('L')}" stroke="${esc(s.c)}" stroke-width="${drawNum(s.w) * (hl ? 3 : 1)}"${hl ? ' stroke-opacity=".35"' : ''}/>`;
}
function drawBarHTML(st, undoN) {
  const b = (k, v, on, title, inner) => `<button data-db="${k}" data-v="${v}" class="${on ? 'on' : ''}" title="${title}" aria-label="${title}">${inner}</button>`;
  return `<div class="db-bar">
    ${b('t', 'pen', DRAW_PEN.t === 'pen', 'Pen', IC('ico:pen'))}${b('t', 'hl', DRAW_PEN.t === 'hl', 'Highlighter', IC('ico:highlight'))}${b('t', 'erase', DRAW_PEN.t === 'erase', 'Eraser: touch a mark to remove it', IC('ico:erase'))}
    <span class="db-sep"></span>
    ${DRAW_COLORS.map(([c, n]) => `<button data-db="c" data-v="${c}" class="db-dot ${DRAW_PEN.c === c ? 'on' : ''}" style="background:${c}" title="${n}" aria-label="${n}"></button>`).join('')}
    <span class="db-sep"></span>
    ${DRAW_SIZES.map(([w, n]) => b('w', w, DRAW_PEN.w === w, n, `<i class="db-size" style="width:${w + 3}px;height:${w + 3}px"></i>`)).join('')}
    <span class="db-sep"></span>
    <select data-db-paper title="Paper" aria-label="Paper">${DRAW_PAPERS.map(([v, l]) => `<option value="${v}" ${st.paper === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <span class="grow"></span>
    <button data-db="undo" title="Undo" aria-label="Undo" ${undoN ? '' : 'disabled'}>${IC('ico:undo')}</button>
    <button data-db="clear" title="Clear the board (can be undone)" aria-label="Clear the board">${IC('ico:trash')}</button>
  </div>`;
}
function renderDraw(h) {
  const st = drawState(h);
  h.__undo ||= [];
  h.innerHTML = `<div class="db">${drawBarHTML(st, h.__undo.length)}<div class="db-view"><div class="db-page"><svg class="db-ink" xmlns="http://www.w3.org/2000/svg"></svg></div></div></div>`;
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
  const view = h.querySelector('.db-view'), page = h.querySelector('.db-page'), svg = h.querySelector('.db-ink'); if (!view || !view.clientWidth) return;
  const k = view.clientWidth / DRAW_W, H = Math.max(100, Math.round(view.clientHeight / k));
  h.__k = k;
  page.style.width = DRAW_W + 'px'; page.style.height = H + 'px'; page.style.transform = `scale(${k})`;
  svg.setAttribute('viewBox', `0 0 ${DRAW_W} ${H}`); svg.setAttribute('width', DRAW_W); svg.setAttribute('height', H);
}
function drawSyncBars() {
  for (const bar of document.querySelectorAll('.db-bar')) for (const b of bar.querySelectorAll('[data-db="t"],[data-db="c"],[data-db="w"]'))
    b.classList.toggle('on', String(DRAW_PEN[b.dataset.db]) === b.dataset.v);
}
function drawUndoBtn(h) { const u = h.querySelector('[data-db="undo"]'); if (u) u.disabled = !h.__undo.length; }
function drawChanged(h) { drawUndoBtn(h); save(); }
function drawWire(h) {
  let cur = null;
  const at = e => { const r = h.querySelector('.db-page').getBoundingClientRect(), k = h.__k || 1; return [drawNum((e.clientX - r.left) / k), drawNum((e.clientY - r.top) / k)]; };
  const eraseAt = (st, p) => {
    const keep = st.strokes.filter(s => !s.p.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 8 + s.w * (s.t === 'hl' ? 1.5 : 0.5)));
    if (keep.length === st.strokes.length) return;
    st.strokes = keep; drawPaint(h, st);
  };
  h.addEventListener('click', e => {
    const b = e.target.closest('[data-db]'); if (!b || !h.contains(b)) return;
    const k = b.dataset.db, st = drawState(h);
    if (k === 't' || k === 'c' || k === 'w') {
      DRAW_PEN[k] = k === 'w' ? +b.dataset.v : b.dataset.v;
      if (k !== 't' && DRAW_PEN.t === 'erase') DRAW_PEN.t = 'pen';
      return drawSyncBars();
    }
    if (k === 'undo') { const prev = h.__undo.pop(); if (prev) { st.strokes = prev; drawPaint(h, st); drawChanged(h); } return; }
    if (k === 'clear') { if (!st.strokes.length) return; h.__undo.push(st.strokes); st.strokes = []; drawPaint(h, st); drawChanged(h); }
  });
  h.addEventListener('change', e => {
    if (!e.target.matches('[data-db-paper]')) return;
    const st = drawState(h); st.paper = e.target.value; S.settings.boardPaper = st.paper;   // new boards start on the same paper
    drawPaint(h, st); save();
  });
  h.addEventListener('pointerdown', e => {
    const svg = e.target.closest('.db-ink'); if (!svg || e.button > 0 || cur) return;   // one pointer at a time: a resting palm or second finger is ignored
    e.preventDefault();
    try { svg.setPointerCapture(e.pointerId); } catch { }
    const st = drawState(h), p = at(e);
    if (DRAW_PEN.t === 'erase') { cur = { id: e.pointerId, erase: true, before: st.strokes }; eraseAt(st, p); return; }
    const room = DRAW_MAX_PTS - drawPts(st);
    if (room < 20) { toast('This board is full. Clear it, or pin it as a tab and open a new board.'); return; }
    const s = { t: DRAW_PEN.t, c: DRAW_PEN.c, w: DRAW_PEN.w, p: [p] };
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); svg.appendChild(g); g.innerHTML = drawPath(s);
    cur = { id: e.pointerId, s, g, before: st.strokes, room };
  });
  h.addEventListener('pointermove', e => {
    if (!cur || e.pointerId !== cur.id) return;
    const st = drawState(h);
    if (cur.erase) { eraseAt(st, at(e)); return; }
    const evs = e.getCoalescedEvents?.() || [];
    for (const ev of evs.length ? evs : [e]) {
      if (cur.s.p.length >= cur.room) break;   // a single very long stroke stops at the board's limit
      const p = at(ev), last = cur.s.p[cur.s.p.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 2) cur.s.p.push(p);
    }
    cur.g.innerHTML = drawPath(cur.s);
  });
  const up = e => {
    if (!cur || e.pointerId !== cur.id) return;
    const c = cur, st = drawState(h); cur = null;
    if (c.erase) { if (st.strokes !== c.before) { h.__undo.push(c.before); drawChanged(h); } return; }
    h.__undo.push(c.before); st.strokes = [...c.before, c.s]; drawChanged(h);
  };
  h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
}
WG_EXTRA.draw = renderDraw;

Object.assign(A, {
  'wm-points': () => ctOpen('points', { w: 0.3, h: 0.5 }),
  'wm-random': () => ctOpen('random', { w: 0.34, h: 0.56 }),
  'wm-draw': () => ctOpen('draw', { w: 0.62, h: 0.74 }),   // pin it as a class tab to start another one
});
