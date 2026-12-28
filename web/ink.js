'use strict';
/* Rehearsal Present Screen — Annotation (Ink) Layer & Board Paper.
   Loaded right after web/app.js by index.html and embed-classroom.html.
   Owns the drawing canvas, floating/docked ink toolbar, INK_UI pass-through,
   undo stack, shape preview, and music-staff / grid board backgrounds. */

let inkCanvas = null, inkCtx = null, inkDrawing = null, inkUndo = [], inkLoaded = false;
function inkPushUndo() {
  if (!inkCanvas || !inkCanvas.width || !inkCanvas.height) return;
  const c = document.createElement('canvas'); c.width = inkCanvas.width; c.height = inkCanvas.height;
  c.getContext('2d').drawImage(inkCanvas, 0, 0);
  inkUndo.push(c); if (inkUndo.length > 20) inkUndo.shift();
  const ub = $('#ink-bar [data-action="ink-undo"]'); if (ub) ub.disabled = false;
}
function inkDoUndo() {
  if (!inkCanvas || !inkUndo.length) return;
  const prev = inkUndo.pop();
  inkCtx.save(); inkCtx.setTransform(1, 0, 0, 1, 0, 0);
  inkCtx.clearRect(0, 0, inkCanvas.width, inkCanvas.height);
  inkCtx.drawImage(prev, 0, 0, inkCanvas.width, inkCanvas.height);
  inkCtx.restore(); saveInk();
  const ub = $('#ink-bar [data-action="ink-undo"]'); if (ub) ub.disabled = !inkUndo.length;
}
// Things the pen should never draw over — clicks there go to the control instead.
const INK_UI = 'button, a, input, select, textarea, label, [contenteditable="true"], [data-action], [data-sr], [data-mu], [data-pdf], .win-bar, .win-rs, .stage-tabs, .stage-webbar, .web-mode-menu, .tool, .pdfv-bar, .sr-top, .sr-sub, .sr-settings, .sp-top, .sp-sub, .me-controls, .p-dock, .ink-bar, .dock-custom, .look-panel, .win-menu, .snap-menu, .bm-menu, .win-bm, .p-signal.on, .p-timer, .sound-chip';
function inkUnder(x, y) {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el === inkCanvas || el.id === 'ink' || el.classList.contains('ink-cursor')) continue;
    return el.closest(INK_UI);
  }
  return null;
}
function inkPreview(e) {
  const cur = $('#ink-cursor'); if (!cur || !inkCanvas) return;
  const host = $('#ink'), hr = host.getBoundingClientRect();
  const inside = e.clientX >= hr.left && e.clientX <= hr.right && e.clientY >= hr.top && e.clientY <= hr.bottom;
  const overUI = inside && !inkDrawing && !!inkUnder(e.clientX, e.clientY);
  inkCanvas.style.pointerEvents = overUI ? 'none' : '';
  const show = P.ink.on && !P.ink.interact && inside && !overUI;
  cur.hidden = !show; inkCanvas.style.cursor = show ? 'none' : '';
  if (!show) return;
  const k = P.ink, t = k.tool;
  const size = t === 'hl' ? k.size * 4 : t === 'erase' ? k.size * 5 : t === 'pen' ? k.size : 6;
  cur.className = 'ink-cursor t-' + t;
  cur.textContent = t === 'text' ? 'T' : t === 'line' || t === 'arrow' || t === 'rect' || t === 'circle' ? '+' : '';
  Object.assign(cur.style, {
    left: '0px', top: '0px', transform: `translate(${e.clientX - hr.left}px, ${e.clientY - hr.top}px) translate(-50%, -50%)`,
    width: Math.max(6, size) + 'px', height: Math.max(6, size) + 'px',
    fontSize: 14 + k.size * 2 + 'px',
  });
  cur.style.setProperty('--c', k.color);
}
let inkPrevRaf = 0, inkPrevEv = null;
document.addEventListener('pointermove', e => {
  if (VIEW !== 'present' || !P.ink.on) return;
  const cur = $('#ink-cursor');
  if (inkDrawing && cur && !cur.hidden) {           // while drawing just move the brush dot (cheap)
    const r = INKRECT || inkCanvas.getBoundingClientRect();
    cur.style.transform = `translate(${e.clientX - r.left}px, ${e.clientY - r.top}px) translate(-50%, -50%)`;
    return;
  }
  inkPrevEv = e;
  if (!inkPrevRaf) inkPrevRaf = requestAnimationFrame(() => { inkPrevRaf = 0; if (inkPrevEv) inkPreview(inkPrevEv); });
}, true);
document.addEventListener('pointerdown', e => { if (VIEW === 'present' && P.ink.on) inkPreview(e); }, true);
// The drawing layer steps aside (pointer-events: none) while the pointer is over a button, so it can be
// clicked. A fast move can leave a button and land on embedded slides or a web page before the next
// check runs; that page then gets every mouse event and the pen never came back. Two guards:
const inkArmed = () => VIEW === 'present' && P.ink.on && !P.ink.interact && inkCanvas && !inkDrawing;
const inkInside = e => { const r = $('#ink')?.getBoundingClientRect(); return r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };
// 1) as soon as the pointer enters something that isn't a control (an iframe included), the pen is back
document.addEventListener('pointerover', e => {
  if (!inkArmed() || inkCanvas.style.pointerEvents !== 'none' || e.target === inkCanvas) return;
  if (!e.target.closest?.(INK_UI) && inkInside(e)) { inkCanvas.style.pointerEvents = ''; inkPreview(e); }
}, true);
// 2) a press that still slipped past the drawing layer onto the page below starts drawing anyway
document.addEventListener('pointerdown', e => {
  if (!inkArmed() || e.target === inkCanvas || e.button > 0 || !inkInside(e)) return;
  if (e.target.closest?.(INK_UI) || e.target.closest?.('#ink-bar')) return;
  e.preventDefault(); e.stopPropagation();
  inkCanvas.style.pointerEvents = '';
  inkDown(e);
}, true);
// 3) leaving the window / switching apps mid-stroke never leaves the pen stuck "off"
window.addEventListener('blur', () => { if (inkCanvas && P.ink.on && !P.ink.interact) inkCanvas.style.pointerEvents = ''; });
let inkWheelT = 0;
document.addEventListener('wheel', e => {
  if (!inkCanvas || e.target !== inkCanvas || !P.ink.on || P.ink.interact) return;
  inkCanvas.style.pointerEvents = 'none';               // let this scroll gesture reach the page/PDF below
  clearTimeout(inkWheelT); inkWheelT = setTimeout(() => { if (inkCanvas) inkCanvas.style.pointerEvents = ''; }, 350);
}, { capture: true, passive: true });
function setupInk() {
  const host = $('#ink'); if (!host) return;
  document.querySelectorAll('#ink-bar').forEach(b => b.remove());   // a moved (floating) bar from the last screen
  host.innerHTML = `<canvas></canvas><div class="ink-cursor" id="ink-cursor" hidden></div><div class="ink-bar" id="ink-bar"></div>`;
  inkPrev = null; inkPrevCtx = null; inkLoaded = false;
  inkCanvas = host.querySelector('canvas'); inkCtx = inkCanvas.getContext('2d');
  const ro = new ResizeObserver(() => resizeInk()); ro.observe(host);
  inkCanvas.addEventListener('pointerdown', inkDown);
  inkCanvas.addEventListener('pointermove', inkMove);
  window.addEventListener('pointerup', inkUp);
  updateInkUI();
}
// make sure the drawing layer's pixels match its on-screen size (cheap check; resizes only if needed)
function inkFit() {
  if (!inkCanvas) return;
  const r = inkCanvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  if (r.width && (Math.abs(inkCanvas.width - Math.round(r.width * dpr)) > 1 || Math.abs(inkCanvas.height - Math.round(r.height * dpr)) > 1)) resizeInk();
}
function resizeInk() {
  if (!inkCanvas) return;
  const r = inkCanvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  if (!r.width) return;
  let copy = null, cw = 0, ch = 0;
  if (inkCanvas.width && inkCanvas.height) {
    copy = document.createElement('canvas'); copy.width = inkCanvas.width; copy.height = inkCanvas.height;
    copy.getContext('2d').drawImage(inkCanvas, 0, 0); cw = inkCanvas.width / dpr; ch = inkCanvas.height / dpr;
  }
  inkCanvas.width = Math.round(r.width * dpr); inkCanvas.height = Math.round(r.height * dpr);
  inkCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (copy) inkCtx.drawImage(copy, 0, 0, cw, ch);   // same size as before, anchored top-left — never stretched
}
// Clef outlines from the engraving font bundled in vendor/vexflow.js (y flipped for SVG).
// Units: 360 per staff space; each glyph's origin sits on its clef line (G line / F line).
const CLEF_G = 'M524 363C557 363 595 360 624 354C639 351 642 350 645 367C662 464 684 589 684 657C684 870 540 896 455 896C377 896 340 873 340 854C340 844 353 840 386 829C431 816 482 778 482 694C482 615 432 547 344 547C248 547 190 624 190 713C190 806 246 948 464 948C560 948 747 904 747 660C747 577 721 441 706 351C703 334 704 336 724 327C870 269 966 147 966 -16C966 -200 831 -363 619 -363C582 -363 582 -363 577 -389L541 -598C539 -615 541 -616 550 -625C706 -770 824 -953 824 -1174C824 -1299 789 -1423 730 -1509C708 -1541 671 -1581 655 -1581C635 -1581 590 -1544 562 -1512C455 -1394 420 -1214 420 -1064C420 -981 431 -887 441 -828C444 -811 445 -808 428 -793C220 -622 0 -416 0 -125C0 125 171 363 524 363ZM115 -29C115 -114 130 -228 249 -363C336 -459 402 -513 469 -567C484 -579 487 -577 490 -562L520 -377C524 -350 524 -351 498 -343C372 -300 289 -186 289 -63C289 66 357 158 455 192C467 196 484 200 494 200C505 200 511 193 511 184C511 174 500 170 490 166C429 140 386 78 386 12C386 -71 442 -132 530 -157C553 -163 556 -161 559 -145L631 284C634 300 632 300 611 304C588 308 559 311 530 311C278 311 115 171 115 -29ZM677 -1358C724 -1358 763 -1319 763 -1240C763 -1080 626 -950 513 -851C503 -842 497 -844 494 -863C488 -900 485 -949 485 -995C485 -1220 589 -1358 677 -1358ZM635 -168C752 -158 848 -60 848 66C848 157 793 230 713 271C696 279 693 279 690 262L619 -148C616 -166 618 -170 635 -168Z';
const CLEF_F = 'M12 914C19 914 27 912 36 907C390 734 765 478 765 40C765 -210 612 -377 363 -377C112 -377 0 -194 0 -56C0 59 60 158 177 158C268 158 330 95 330 6C330 -86 262 -144 192 -144C153 -144 138 -134 120 -134C101 -134 96 -145 96 -160C96 -217 183 -323 330 -323C482 -323 549 -173 549 53C549 455 350 680 14 871C1 878 -7 886 -7 897C-7 906 -1 914 12 914ZM906 -101C950 -101 985 -135 985 -180C985 -225 950 -259 906 -259C861 -259 827 -225 827 -180C827 -135 861 -101 906 -101ZM907 258C952 258 985 225 985 180C985 135 952 102 907 102C863 102 829 135 829 180C829 225 863 258 907 258Z';
const CLEF_C = 'M269 694C269 714 279 724 300 724L301 724C321 724 331 714 331 694L331 63C331 52 338 53 344 55C382 65 442 102 472 265C477 288 485 301 500 301C516 301 523 287 530 262C549 199 582 128 684 128C778 128 804 220 804 409C804 598 770 683 651 683C631 683 528 674 528 644C528 636 552 628 567 622C596 612 625 583 625 528C625 465 583 429 527 429C465 429 416 471 416 547C416 638 495 729 667 729C903 729 1007 563 1007 413C1007 215 897 76 706 76C664 76 636 84 618 89C603 94 589 96 576 88C556 75 524 29 524 0C524 -29 556 -75 576 -88C589 -96 603 -94 618 -89C636 -84 664 -76 706 -76C897 -76 1007 -215 1007 -413C1007 -563 903 -729 667 -729C495 -729 416 -638 416 -547C416 -471 465 -429 527 -429C583 -429 625 -465 625 -528C625 -583 596 -612 567 -622C552 -628 528 -636 528 -644C528 -674 631 -683 651 -683C770 -683 804 -598 804 -409C804 -220 778 -128 684 -128C582 -128 549 -199 530 -262C523 -287 516 -301 500 -301C485 -301 477 -288 472 -265C442 -102 382 -65 344 -55C338 -53 331 -52 331 -63L331 -694C331 -714 321 -724 301 -724L300 -724C279 -724 269 -714 269 -694ZM30 724L154 724C174 724 184 714 184 694L184 -694C184 -714 174 -724 154 -724L30 -724C10 -724 0 -714 0 -694L0 694C0 714 10 724 30 724Z';
// Board paper: staff lines (or a grid) drawn as a repeating background, so Clear never erases them.
// Returns the full CSS background. Grand staff adds a second layer (repeating down the left edge only)
// with a brace, the barline joining both staves, a treble clef and a bass clef.
function boardPaper(kind) {
  const svg = (w, h, body) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'>${body}</svg>`)}")`;
  const lines = (ys, w = 10) => ys.map(y => `<rect x='0' y='${y}' width='${w}' height='1.6' fill='#6b7385'/>`).join('');
  const sp = 18;                                              // space between staff lines
  const tiled = url => `${url} 0 0 / auto repeat content-box, #ffffff`;
  if (kind === 'staff') return tiled(svg(10, 4 * sp + 96, lines([0, 1, 2, 3, 4].map(i => 40 + i * sp))));
  if (kind === 'treble' || kind === 'bass' || kind === 'alto') {
    const a = [0, 1, 2, 3, 4].map(i => 40 + i * sp), H = 4 * sp + 96, W = 6000, L = 20, s = sp / 360, ink = '#3d4452';
    const bar = `<rect x='${L}' y='${a[0]}' width='2' height='${a[4] - a[0] + 1.6}' fill='${ink}'/>`;
    const clef = kind === 'treble'
      ? `<path fill='${ink}' transform='translate(${L + 12} ${a[3] + 0.8}) scale(${s})' d='${CLEF_G}'/>`
      : kind === 'bass'
        ? `<path fill='${ink}' transform='translate(${L + 12} ${a[1] + 0.8}) scale(${s})' d='${CLEF_F}'/>`
        : `<path fill='${ink}' transform='translate(${L + 12} ${a[2] + 0.8}) scale(${s})' d='${CLEF_C}'/>`;
    const staffLines = a.map(y => `<rect x='${L}' y='${y}' width='${W - L}' height='1.6' fill='#6b7385'/>`).join('');
    return `${svg(W, H, staffLines + bar + clef)} 0 0 / auto repeat-y content-box, #ffffff`;
  }
  if (kind === 'grand') {
    // One wide tile repeated downward only (the right side is clipped at the paper's edge), so the
    // brace and clefs stay inside the paper and never peek out above the first system.
    const a = [0, 1, 2, 3, 4].map(i => 40 + i * sp), b = a.map(y => y + 4 * sp + 64), H = 2 * 4 * sp + 64 + 110, W = 6000;
    const top = a[0], bot = b[4] + 1.6, mid = (top + bot) / 2, h = bot - top;
    const L = 24;                                             // the left barline: where both staves start
    const s = sp / 360, ink = '#3d4452';
    // brace: two thick curves meeting in a point at the middle, thin at both ends
    const bx = 4, bw = 14, X = f => (bx + f * bw).toFixed(1), Y = v => v.toFixed(1);
    const brace = `<path fill='${ink}' d='M${X(1)} ${Y(top)}C${X(0.1)} ${Y(top + h * 0.05)} ${X(1.05)} ${Y(mid - h * 0.14)} ${X(0)} ${Y(mid)}C${X(1.05)} ${Y(mid + h * 0.14)} ${X(0.1)} ${Y(bot - h * 0.05)} ${X(1)} ${Y(bot)}C${X(0.55)} ${Y(bot - h * 0.07)} ${X(1.5)} ${Y(mid + h * 0.1)} ${X(0)} ${Y(mid)}C${X(1.5)} ${Y(mid - h * 0.1)} ${X(0.55)} ${Y(top + h * 0.07)} ${X(1)} ${Y(top)}Z'/>`;
    const bar = `<rect x='${L}' y='${top}' width='2' height='${bot - top}' fill='${ink}'/>`;
    const clefX = L + 12;
    const gClef = `<path fill='${ink}' transform='translate(${clefX} ${a[3] + 0.8}) scale(${s})' d='${CLEF_G}'/>`;   // curl on the G line
    const fClef = `<path fill='${ink}' transform='translate(${clefX} ${b[1] + 0.8}) scale(${s})' d='${CLEF_F}'/>`;   // dots either side of the F line
    const staffLines = [...a, ...b].map(y => `<rect x='${L}' y='${y}' width='${W - L}' height='1.6' fill='#6b7385'/>`).join('');
    return `${svg(W, H, staffLines + brace + bar + gClef + fClef)} 0 0 / auto repeat-y content-box, #ffffff`;
  }
  if (kind === 'grid') return tiled(svg(32, 32, `<path d='M32 0H0V32' fill='none' stroke='#c9ced8' stroke-width='1'/>`));
  return '';
}
function inkBarHTML() {
  const colors = [['#e63946', 'Red'], ['#1d3557', 'Navy'], ['#2a9d8f', 'Teal'], ['#f4a261', 'Orange'], ['#7b2cbf', 'Purple'], ['#111111', 'Black'], ['#ffffff', 'White'], ['#ffd60a', 'Yellow']];
  const drawingActive = !P.ink.interact;
  const tb = (t, label, title = '') => `<button class="${drawingActive && P.ink.tool === t ? 'on' : ''}" data-action="ink-tool" data-t="${t}" ${title ? `title="${title}"` : ''} style="${drawingActive ? '' : 'opacity:.5'}">${label}</button>`;
  const shapes = [['line', 'ico:line', 'Line'], ['arrow', 'ico:arrow', 'Arrow'], ['rect', 'ico:box', 'Box'], ['circle', 'ico:circle', 'Circle']];
  const curShape = shapes.find(([t]) => t === P.ink.tool);
  return `<span class="ink-grip" title="Drag to move this toolbar">⋮⋮</span>
    <span class="ink-mode-seg" role="group" aria-label="Drawing mode"><button class="${drawingActive ? 'on' : ''}" data-action="ink-mode" data-m="draw" title="Draw on top of the screen">${IC('ico:pen')} Draw</button><button class="${!drawingActive ? 'on' : ''}" data-action="ink-mode" data-m="interact" title="Interact with slides/tools underneath (drawings stay visible)">${IC('ico:pointer')} Interact</button></span>
    ${tb('pen', IC('ico:pen'), 'Pen')}${tb('hl', IC('ico:highlight'), 'Highlight')}<span class="ink-shapes-wrap"><button class="${drawingActive && curShape ? 'on' : ''}" data-action="ink-shapes" title="Shapes (Line, Arrow, Box, Circle)" style="${drawingActive ? '' : 'opacity:.5'}">${IC(curShape ? curShape[1] : 'ico:box')} ▾</button>${P.ink.shapesOpen ? `<div class="ink-shapes-pop">${shapes.map(([t, ic, lbl]) => tb(t, `${IC(ic)} ${lbl}`, lbl)).join('')}</div>` : ''}</span>${tb('text', 'T', 'Text')}${tb('erase', IC('ico:erase'), 'Erase')}
    <span class="ink-sep"></span>
    ${colors.map(([c, nm]) => `<button class="dot ${P.ink.color === c ? 'on' : ''}" style="background:${c}" data-action="ink-color" data-c="${c}" title="${nm}" aria-label="${nm}"></button>`).join('')}
    <select data-action-change="ink-size" aria-label="Brush size" style="background:transparent;color:#fff;border:1px solid #555;border-radius:6px;padding:2px">
      ${[2, 4, 8, 14].map(s => `<option value="${s}" ${P.ink.size === s ? 'selected' : ''} style="color:#000">${s}px</option>`).join('')}</select>
    <span class="ink-sep"></span>
    <button data-action="ink-undo" title="Undo (${IS_MAC_OS ? '⌘Z' : 'Ctrl+Z'})" aria-label="Undo" ${inkUndo.length ? '' : 'disabled'}>${IC('ico:undo')}</button>
    <button data-action="ink-clear" title="Clear board (can be undone)" aria-label="Clear">${IC('ico:trash')}</button>
    <button data-action="ink-close" title="Close drawing (Esc)" aria-label="Close drawing">${IC('ico:close')}</button>`;
}
function updateInkUI() {
  const host = $('#ink'); if (!host) return;
  host.classList.toggle('on', P.ink.on);
  if (P.ink.on) requestAnimationFrame(inkFit), setTimeout(inkFit, 50);
  host.classList.toggle('passive', P.ink.interact);
  $('#ink-bar').innerHTML = inkBarHTML();
  placeInkBar();
  host.querySelector('#ink-paused-pill')?.remove();
  if (P.ink.on && P.ink.interact) {
    const pill = document.createElement('div');
    pill.id = 'ink-paused-pill';
    pill.className = 'ink-paused-pill';
    pill.innerHTML = `<span>Drawing paused</span><button type="button" data-action="ink-mode" data-m="draw">Resume</button>`;
    host.appendChild(pill);
  }
}
window.closeGlobalAnnotate = () => {
  if (!P.ink.on) return;
  saveInk();
  P.ink.on = false; P.ink.interact = false; P.ink.shapesOpen = false;
  updateInkUI(); renderDock();
};
// Same behaviour as the main toolbar: drag the grip anywhere; near a side it stands up; drop it at
// the top middle to put it back. Remembered.
function placeInkBar() {
  const b = $('#ink-bar'); if (!b) return;
  const pos = (S.settings.inkBar ||= { mode: 'home' });
  const float = pos.mode === 'float';
  // A moved bar lives on the Present screen itself, above the main toolbar: inside the drawing layer it
  // could never rise above the header (the layer is stacked under it), so the toolbar covered it.
  const home = $('#ink'), top = $('#present');
  if (float && top && b.parentElement !== top) top.appendChild(b);
  if (!float && home && b.parentElement !== home) home.appendChild(b);
  b.style.display = float && !P.ink.on ? 'none' : '';
  b.classList.toggle('floating', float); b.classList.toggle('vertical', float && !!pos.vertical);
  if (!float) { b.style.left = b.style.top = ''; return; }
  const w = b.offsetWidth, h = b.offsetHeight;
  let x = clamp(pos.x * innerWidth - w / 2, 4, innerWidth - w - 4), y = clamp(pos.y * innerHeight - h / 2, 4, innerHeight - h - 4);
  // left on top of the main toolbar? sit just below it (or above it, if there's no room below)
  const d = $('.p-dock'), dr = d && !INKDRAG ? d.getBoundingClientRect() : null;
  if (dr && dr.width && x < dr.right && x + w > dr.left && y < dr.bottom && y + h > dr.top) {
    y = dr.bottom + 8 + h <= innerHeight - 4 ? dr.bottom + 8 : Math.max(4, dr.top - 8 - h);
  }
  b.style.left = x + 'px'; b.style.top = y + 'px';
}
let INKDRAG = false;
function inkBarFollow(px, py) {
  const b = $('#ink-bar'), pos = S.settings.inkBar;
  const vertical = px < 110 || px > innerWidth - 110;
  Object.assign(pos, { mode: 'float', vertical, x: pos.x ?? .5, y: pos.y ?? .15 });
  placeInkBar();
  const g = b.querySelector('.ink-grip').getBoundingClientRect(), r = b.getBoundingClientRect();
  pos.x = (r.left + (px - (g.left + g.width / 2)) + r.width / 2) / innerWidth;
  pos.y = (r.top + (py - (g.top + g.height / 2)) + r.height / 2) / innerHeight;
  placeInkBar();
  const ink = $('#ink').getBoundingClientRect();
  b.classList.toggle('snap-home', py < ink.top + 70 && Math.abs(px - (ink.left + ink.width / 2)) < ink.width * 0.22);
}
document.addEventListener('pointerdown', e => {
  if (!e.target.closest('.ink-grip')) return;
  e.preventDefault(); e.stopPropagation(); INKDRAG = true; inkBarFollow(e.clientX, e.clientY);
}, true);
document.addEventListener('pointermove', e => { if (INKDRAG) { P.lastMove = Date.now(); inkBarFollow(e.clientX, e.clientY); } });
document.addEventListener('pointerup', () => {
  if (!INKDRAG) return; INKDRAG = false;
  const b = $('#ink-bar');
  if (b.classList.contains('snap-home')) S.settings.inkBar = { mode: 'home' };
  b.classList.remove('snap-home'); placeInkBar(); save();
});
window.addEventListener('resize', () => placeInkBar());
function inkPos(e) { const r = INKRECT || (INKRECT = inkCanvas.getBoundingClientRect()); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
let INKRECT = null;                       // cached during a stroke (reading layout every move is slow)
let inkPrev = null, inkPrevCtx = null;    // light preview layer for shapes / highlighter while dragging
function inkStyleOn(c) {
  const k = P.ink;
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.globalCompositeOperation = k.tool === 'erase' ? 'destination-out' : 'source-over';
  c.strokeStyle = k.color; c.fillStyle = k.color;
  c.globalAlpha = k.tool === 'hl' ? 0.35 : 1;
  c.lineWidth = k.tool === 'hl' ? k.size * 4 : k.tool === 'erase' ? k.size * 5 : k.size;
}
function inkStyle() { inkStyleOn(inkCtx); }
function inkEnsurePreview() {
  if (!inkPrev) {
    inkPrev = document.createElement('canvas'); inkPrev.className = 'ink-preview';
    inkCanvas.after(inkPrev); inkPrevCtx = inkPrev.getContext('2d');
  }
  const dpr = window.devicePixelRatio || 1;
  if (inkPrev.width !== inkCanvas.width || inkPrev.height !== inkCanvas.height) { inkPrev.width = inkCanvas.width; inkPrev.height = inkCanvas.height; }
  inkPrevCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
function inkShape(c, t, s, p, pts) {
  inkStyleOn(c); c.beginPath();
  if (t === 'hl') { c.moveTo(pts[0].x, pts[0].y); for (const q of pts) c.lineTo(q.x, q.y); c.stroke(); }
  else if (t === 'line' || t === 'arrow') {
    c.moveTo(s.x, s.y); c.lineTo(p.x, p.y); c.stroke();
    if (t === 'arrow') {
      const a = Math.atan2(p.y - s.y, p.x - s.x), L = 14 + P.ink.size * 2;
      c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - L * Math.cos(a - 0.45), p.y - L * Math.sin(a - 0.45));
      c.moveTo(p.x, p.y); c.lineTo(p.x - L * Math.cos(a + 0.45), p.y - L * Math.sin(a + 0.45)); c.stroke();
    }
  } else if (t === 'rect') c.strokeRect(s.x, s.y, p.x - s.x, p.y - s.y);
  else if (t === 'circle') { c.ellipse((s.x + p.x) / 2, (s.y + p.y) / 2, Math.abs(p.x - s.x) / 2, Math.abs(p.y - s.y) / 2, 0, 0, Math.PI * 2); c.stroke(); }
}
let INKTAP = null, inkRaf = 0, inkPending = null;
function inkDown(e) {
  if (!P.ink.on || P.ink.interact) return;
  const ui = inkUnder(e.clientX, e.clientY);
  if (ui) { INKTAP = { ui, x: e.clientX, y: e.clientY }; return; }
  INKRECT = inkCanvas.getBoundingClientRect();
  inkFit();                                             // never draw into a wrongly-sized layer (that stretches marks)
  const p = inkPos(e);
  if (P.ink.tool === 'text') return inkText(p);
  try { inkCanvas.setPointerCapture(e.pointerId); } catch { }
  inkDrawing = { start: p, last: p, pts: [p], tool: P.ink.tool, started: false, cx: e.clientX, cy: e.clientY, at: performance.now() };
  if (!['pen', 'erase'].includes(P.ink.tool)) inkEnsurePreview();
}
function inkBegin() {
  const d = inkDrawing; d.started = true;
  inkPushUndo();
  if (d.tool === 'pen' || d.tool === 'erase') { inkStyle(); inkCtx.beginPath(); inkCtx.moveTo(d.start.x, d.start.y); inkCtx.lineTo(d.start.x + 0.01, d.start.y); inkCtx.stroke(); }
}
// the element under the pen, ignoring the drawing layer itself
function inkTarget(x, y) {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el === inkCanvas || el === inkPrev || el.id === 'ink' || el.classList.contains('ink-cursor')) continue;
    return el;
  }
  return null;
}
function inkMove(e) {
  if (!inkDrawing) return;
  if (!inkDrawing.started) {
    if (Math.hypot(e.clientX - inkDrawing.cx, e.clientY - inkDrawing.cy) < 4) return;
    inkBegin();
  }
  const t = inkDrawing.tool;
  // use every intermediate point the trackpad/pen reported, so fast strokes stay smooth
  const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  if (t === 'pen' || t === 'erase') {
    // collect points; draw them together once per screen frame (much cheaper than per mouse event)
    (inkDrawing.q ||= []).push(...(evs.length ? evs : [e]).map(inkPos));
    if (!inkDrawing.raf) inkDrawing.raf = requestAnimationFrame(() => inkFlushPen(inkDrawing));
    return;
  }
  for (const ev of (evs.length ? evs : [e])) inkDrawing.pts.push(inkPos(ev));
  inkPending = inkPos(e);
  if (inkRaf) return;                                  // redraw the preview at most once per frame
  inkRaf = requestAnimationFrame(() => {
    inkRaf = 0; if (!inkDrawing || !inkPrevCtx) return;
    inkPrevCtx.save(); inkPrevCtx.setTransform(1, 0, 0, 1, 0, 0); inkPrevCtx.clearRect(0, 0, inkPrev.width, inkPrev.height); inkPrevCtx.restore();
    inkShape(inkPrevCtx, t, inkDrawing.start, inkPending, inkDrawing.pts);
  });
}
function inkFlushPen(d) {
  if (!d) return; d.raf = 0;
  const q = d.q; if (!q || !q.length) return; d.q = [];
  const c = inkCtx; inkStyleOn(c); c.beginPath(); c.moveTo(d.last.x, d.last.y);
  for (const p of q) c.lineTo(p.x, p.y);
  c.stroke(); d.last = q[q.length - 1];
}
function inkUp(e) {
  if (INKTAP) {
    const t = INKTAP; INKTAP = null;
    if (e && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 8) { if (/INPUT|TEXTAREA|SELECT/.test(t.ui.tagName)) t.ui.focus(); else t.ui.click(); }
    return;
  }
  if (!inkDrawing) return;
  const d = inkDrawing; inkDrawing = null;
  if (d.raf) { cancelAnimationFrame(d.raf); inkFlushPen(d); }
  if (!d.started) {
    // a tap, not a stroke: click what's underneath (links, buttons, checkboxes, notes…)
    INKRECT = null;
    if (d.tool === 'pen' && performance.now() - d.at > 450) { inkDrawing = d; inkBegin(); inkDrawing = null; return; }   // long press = a dot
    const el = inkTarget(d.cx, d.cy);
    if (el && el.tagName !== 'IFRAME') { if (/INPUT|TEXTAREA|SELECT/.test(el.tagName)) el.focus(); else el.click(); }
    else if (el && el.tagName === 'IFRAME') toast('To click inside slides or web pages, use “Interact” on the drawing toolbar (your drawings stay).', 3500);
    return;
  }
  if (d.tool !== 'pen' && d.tool !== 'erase') {
    // stamp the finished shape onto the drawing, then clear the preview layer
    const end = e ? inkPos(e) : (inkPending || d.start);
    if (d.tool === 'hl' && e) d.pts.push(end);
    inkShape(inkCtx, d.tool, d.start, end, d.pts);
    if (inkPrevCtx) { inkPrevCtx.save(); inkPrevCtx.setTransform(1, 0, 0, 1, 0, 0); inkPrevCtx.clearRect(0, 0, inkPrev.width, inkPrev.height); inkPrevCtx.restore(); }
  }
  INKRECT = null;
  // (the drawing is saved when you switch tab/class — not after every stroke, which caused hitches)
}
function inkText(p) {
  const host = $('#ink');
  const inp = document.createElement('input'); inp.className = 'ink-text';
  inp.style.left = p.x + 'px'; inp.style.top = p.y - 14 + 'px'; inp.style.color = P.ink.color;
  inp.style.fontSize = 14 + P.ink.size * 3 + 'px';
  host.appendChild(inp); setTimeout(() => inp.focus(), 0);
  const commit = () => {
    if (inp.value.trim()) {
      inkPushUndo();
      const c = inkCtx; c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.fillStyle = P.ink.color;
      c.font = `700 ${14 + P.ink.size * 3}px -apple-system, sans-serif`; c.textBaseline = 'middle'; c.fillText(inp.value, p.x, p.y);
      saveInk();
    }
    inp.remove();
  };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.value = ''; inp.blur(); } });
  inp.addEventListener('blur', commit);
}
function saveInk() {
  if (!inkCanvas || !P.inkKey || !inkCanvas.width || !inkLoaded) return;
  const dpr = window.devicePixelRatio || 1;
  P.inkStore[P.inkKey] = { d: inkCanvas.toDataURL(), w: inkCanvas.width / dpr, h: inkCanvas.height / dpr };
}
function restoreInk() {
  if (!inkCanvas) return;
  inkLoaded = true;
  inkUndo = [];
  const ub = $('#ink-bar [data-action="ink-undo"]'); if (ub) ub.disabled = true;
  inkCtx.save(); inkCtx.setTransform(1, 0, 0, 1, 0, 0); inkCtx.clearRect(0, 0, inkCanvas.width, inkCanvas.height); inkCtx.restore();
  const st = P.inkStore[P.inkKey]; if (!st) return;
  const r = inkCanvas.getBoundingClientRect();
  const src = typeof st === 'string' ? st : st.d, w = st.w || r.width, h = st.h || r.height;
  const img = new Image(); img.onload = () => inkCtx.drawImage(img, 0, 0, w, h); img.src = src;
}
