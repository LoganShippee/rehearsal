'use strict';
/* Present screen extras, loaded after app.js (app.js calls these while it runs):
   - the Text tab (called "board" in the code; not the toolbar's drawing Board): the warm-up tab as a text editor that
     works like Word or Canva (text styles, fonts, a size box, colors, highlight, alignment, lists, undo);
   - the Agenda tab: the current step shown big on the stage (or the whole agenda), which Maximize makes full screen;
   - the side panel's text size: smaller/bigger, and Auto, which grows the text as the panel gets wider. */

// ============================================================ Text tab: what it keeps
// What it keeps is cleaned to a few plain tags, plus a handful of styles (color, highlight, size, font, alignment)
// read back through the browser's own style parser and checked, so pasted or saved text can't carry scripts,
// links or pictures. Anything else is unwrapped to its text.
const BOARD_TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'UL', 'OL', 'LI', 'DIV', 'P', 'BR', 'SPAN', 'H1', 'H2']);
const BOARD_DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'SVG', 'MATH', 'IMG', 'VIDEO', 'AUDIO', 'LINK', 'META', 'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON']);
const BOARD_FONTS = [['', 'Default font'], ['Georgia, "Times New Roman", serif', 'Classic'], ['"Avenir Next", Avenir, "Segoe UI", Arial, sans-serif', 'Clean'],
  ['"Marker Felt", "Comic Sans MS", cursive', 'Marker'], ['"Chalkboard SE", Chalkboard, "Comic Sans MS", cursive', 'Chalk'], ['ui-monospace, Menlo, Consolas, monospace', 'Typewriter']];
const BOARD_COLORS = ['#111827', '#6b7280', '#ffffff', '#dc2626', '#ea580c', '#ca8a04', '#16a34a', '#0891b2', '#2563eb', '#7c3aed', '#db2777', '#92400e'];
const BOARD_MARKS = ['#fef08a', '#bbf7d0', '#bae6fd', '#fbcfe8', '#fed7aa'];
// The fonts above as the browser writes them back, so a saved font can be checked against the list.
let BOARD_FONT_SET = null;
function boardFontNorm(f) { const p = document.createElement('span'); p.style.fontFamily = f; return p.style.fontFamily; }
const boardFontOK = v => (BOARD_FONT_SET ||= new Set(BOARD_FONTS.filter(f => f[0]).map(([f]) => boardFontNorm(f)))).has(v);
const boardColor = v => /^(rgba?\([\d.,\s%]+\)|#[0-9a-f]{3,8})$/i.test(v || '');
function boardStyleOf(n) {
  const s = n.style; if (!s) return '';
  const out = [], fs = /^(\d*\.?\d+)em$/.exec(s.fontSize || '');
  if (boardColor(s.color)) out.push('color:' + s.color);
  if (boardColor(s.backgroundColor)) out.push('background-color:' + s.backgroundColor);
  if (fs && +fs[1] >= 0.2 && +fs[1] <= 8) out.push('font-size:' + s.fontSize);
  if (s.fontFamily && boardFontOK(s.fontFamily)) out.push('font-family:' + s.fontFamily);
  if (/^(left|center|right|justify)$/.test(s.textAlign)) out.push('text-align:' + s.textAlign);
  return out.join(';');
}
function boardClean(html) {
  const t = document.createElement('template'); t.innerHTML = String(html || '');
  const walk = node => [...node.childNodes].forEach(n => {
    if (n.nodeType === 3) return;
    const tag = n.nodeType === 1 ? n.tagName.toUpperCase() : '';
    if (!tag || BOARD_DROP.has(tag)) { n.remove(); return; }
    walk(n);
    const st = BOARD_TAGS.has(tag) ? boardStyleOf(n) : '';
    if (!BOARD_TAGS.has(tag) || (tag === 'SPAN' && !st)) { n.replaceWith(...n.childNodes); return; }
    [...n.attributes].forEach(a => n.removeAttribute(a.name));
    if (st) n.setAttribute('style', st);
  });
  walk(t.content);
  return t.innerHTML.slice(0, 20000);
}
// The formatted text counts only while it still matches the warm-up text. Setup, Edit class's copy/paste and
// automations change cls.warmup as plain text, and then the plain text is what shows.
function boardHTML(cls) {
  if (!cls) return '';
  if (cls.board && cls.boardFor === (cls.warmup || '')) return boardClean(cls.board);
  return esc(cls.warmup || '');
}

// ============================================================ Text tab: toolbar
const BOARD_BASE = 36;   // the number the size box shows for normal-size text, like a font size in Word or Canva
const BOARD_STEPS = [12, 14, 16, 18, 20, 24, 28, 32, 36, 42, 48, 56, 64, 72, 84, 96, 120, 144];
const BOARD_ALIGN = { left: 'M4 6h16M4 12h10M4 18h14', center: 'M4 6h16M7 12h10M5 18h14', right: 'M4 6h16M10 12h10M6 18h14' };
const boardAlignIco = d => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="${d}"/></svg>`;
const boardBtn = (cmd, label, title, val) => `<button data-action="board-cmd" data-cmd="${cmd}"${val ? ` data-val="${val}"` : ''} title="${title}">${label}</button>`;
const boardSwatches = (cmd, list, extra = '') => `<div class="board-pop">${list.map(c => `<button class="board-sw" data-action="board-cmd" data-cmd="${cmd}" data-val="${c}" style="background:${c}" title="${c}"></button>`).join('')}${extra}</div>`;
function boardBarHTML(cls) {
  return `<div class="board-bar">
    <select data-board-style title="Text style">${[['div', 'Normal text'], ['h1', 'Title'], ['h2', 'Heading']].map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
    <select data-board-font title="Font">${BOARD_FONTS.map(([, l], i) => `<option value="${i}">${l}</option>`).join('')}</select>
    <span class="board-size"><button data-action="board-size" data-d="-1" title="Smaller (select words to change just those)">−</button><input data-board-size inputmode="numeric" title="Text size: select words to change just those" value="${Math.round(BOARD_BASE * (cls.boardSize || 1))}"><button data-action="board-size" data-d="1" title="Bigger (select words to change just those)">+</button></span>
    <span class="board-sep"></span>
    <span class="board-popwrap"><button data-action="board-pop" title="Text color"><span class="board-a">A</span></button>${boardSwatches('foreColor', BOARD_COLORS)}</span>
    <span class="board-popwrap"><button data-action="board-pop" title="Highlight">${IC('ico:highlight')}</button>${boardSwatches('hiliteColor', BOARD_MARKS, `<button class="board-sw none" data-action="board-cmd" data-cmd="hiliteColor" data-val="transparent" title="No highlight">✕</button>`)}</span>
    <span class="board-sep"></span>
    ${boardBtn('bold', '<b>B</b>', 'Bold (⌘B / Ctrl+B)')}${boardBtn('italic', '<i>I</i>', 'Italic (⌘I / Ctrl+I)')}${boardBtn('underline', '<u>U</u>', 'Underline (⌘U / Ctrl+U)')}${boardBtn('strikeThrough', '<s>S</s>', 'Strikethrough')}
    <span class="board-sep"></span>
    ${Object.entries(BOARD_ALIGN).map(([k, d]) => boardBtn('justify' + k[0].toUpperCase() + k.slice(1), boardAlignIco(d), 'Align ' + k)).join('')}
    ${boardBtn('insertUnorderedList', IC('ico:list'),'Bulleted list (or type - and a space)')}${boardBtn('insertOrderedList', '1.', 'Numbered list (or type 1. and a space)')}
    <button data-action="board-cols" title="Split into columns (good for word banks)">Columns: ${cls.boardCols || 1}</button>
    <span class="board-sep"></span>
    ${boardBtn('undo', IC('ico:undo'), 'Undo (⌘Z / Ctrl+Z)')}${boardBtn('redo', IC('ico:redo'), 'Redo')}${boardBtn('removeFormat', 'Clear', 'Clear formatting from the selected words')}
  </div>`;
}
function boardStyle(cls) { return `--board-size:${+cls.boardSize || 1};--board-cols:${+cls.boardCols || 1}`; }
// On the stage it can always be typed on; in a floating window it only shows.
function boardStageHTML(cls) {
  return `<div class="warmup board" style="${boardStyle(cls)}">${boardBarHTML(cls)}
    <div class="q board-text" contenteditable="true" data-board spellcheck="true" data-ph="Type here: a warm-up question, a word bank, reminders…" data-ph-off="Welcome! Get ready to learn.">${boardHTML(cls)}</div></div>`;
}
function boardWinHTML(cls) {
  return `<div class="warmup board" style="${cls ? boardStyle(cls) : ''}"><div class="q board-text">${cls ? boardHTML(cls) || 'Welcome!' : 'Welcome!'}</div></div>`;
}

// ============================================================ Text tab: fitting and saving
// Long text shrinks to fit the stage instead of running off the bottom; the size box sets the biggest it gets.
// With columns, extra text runs off to the side instead of the bottom, so both directions are checked.
function boardFit(el) {
  if (!el || !el.isConnected) return;
  let f = 1; el.style.setProperty('--board-fit', 1);
  while ((el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2) && f > 0.3) { f -= 0.06; el.style.setProperty('--board-fit', f.toFixed(2)); }
}
function boardFitAll() { document.querySelectorAll('[data-board]').forEach(boardFit); }
const boardClass = () => context(now()).cls;
// Several text boxes can be open at once (the Text tab and Text windows), so the toolbar works on the one it sits in,
// and the selection and size box follow the one typed in last.
let boardCur = null;
document.addEventListener('focusin', e => { const b = e.target.closest?.('[data-board]'); if (b) boardCur = b; });
const boardBox = el => el?.closest?.('.board')?.querySelector('[data-board]') || (boardCur?.isConnected ? boardCur : document.querySelector('#stage-content [data-board]'));
const boardNoteHost = box => box?.closest('.wg-host[data-wg="note"]');
// A Text window keeps its own words, size and columns; the Text tab keeps them on the class.
const boardOwner = box => { const h = boardNoteHost(box); return h ? noteState(h) : boardClass(); };
// The text is read right away (a class switch could remove the editor any moment); only the saving waits.
// Formatting too long to keep is dropped, and the plain text stays.
let boardTimer = 0;
function boardSave(el) {
  const nh = boardNoteHost(el);
  if (nh) {
    const st = noteState(nh), text = el.innerText.trim(), html = text ? boardClean(el.innerHTML) : '';
    st.html = html.length < 20000 ? html : esc(text).replace(/\n/g, '<br>');
    clearTimeout(boardTimer); boardTimer = setTimeout(save, 300);
    boardFit(el); return;
  }
  const cls = boardClass(); if (!cls) return;
  const text = el.innerText.replace(/ /g, ' ').trim(), html = text ? boardClean(el.innerHTML) : '';
  cls.warmup = text;
  if (html && html.length < 20000) { cls.board = html; cls.boardFor = text; } else { delete cls.board; delete cls.boardFor; }
  clearTimeout(boardTimer); boardTimer = setTimeout(save, 300);
  boardFit(el);
}
// Each tick: the text steps aside while Annotate is drawing (so the pen works over it), and copies of it in floating
// windows are updated in place, so typing never reloads the other windows.
function boardTick(ctx) {
  const inking = !!(P.ink.on && !P.ink.interact);
  document.querySelectorAll('[data-board]').forEach(box => {
    if ((box.contentEditable === 'true') === inking) { box.contentEditable = inking ? 'false' : 'true'; if (inking && document.activeElement === box) box.blur(); }
  });
  const wins = document.querySelectorAll('.win-body .board-text:not([data-board])');   // windows that show the class's Text tab
  const h = wins.length ? (ctx.cls && boardHTML(ctx.cls)) || 'Welcome!' : '';
  wins.forEach(w => { if (w._h !== h) { w.innerHTML = h; w._h = h; } });
  const fs = document.querySelector('.ag-ctl [data-action="stage-max"]'), lbl = P.stageMax ? 'Exit full screen' : 'Full screen';
  if (fs && fs.dataset.lbl !== lbl) { fs.dataset.lbl = lbl; fs.innerHTML = `${IC(P.stageMax ? 'ico:restore' : 'ico:maximize')} ${lbl}`; }
}
function boardSet(k, v, box = boardBox()) {
  const cls = boardOwner(box); if (!cls) return;
  cls[k] = v; save();
  const boards = boardNoteHost(box) ? [box.closest('.board')] : [...document.querySelectorAll('.board')].filter(b => !boardNoteHost(b));
  boards.forEach(b => {
    b.setAttribute('style', boardStyle(cls));
    const n = b.querySelector('[data-action="board-cols"]'); if (n) n.textContent = 'Columns: ' + (cls.boardCols || 1);
  });
  boardFitAll(); boardSync();
}

// ============================================================ Text tab: selection, size and the toolbar's state
// Clicking a menu or the size box takes the focus away from the text, so the last selection in it is kept and
// put back before a change is made.
let boardRange = null, boardSyncQ = 0;
function boardSelEl(box) {
  const s = getSelection(); if (!s.rangeCount) return null;
  let n = s.getRangeAt(0).startContainer; if (n.nodeType === 3) n = n.parentElement;
  return n && box.contains(n) ? n : null;
}
function boardRestore(box) {
  const s = getSelection();
  if (s.rangeCount && box.contains(s.getRangeAt(0).commonAncestorContainer) && document.activeElement === box) return;
  box.focus();
  if (boardRange && box.contains(boardRange.commonAncestorContainer)) { s.removeAllRanges(); s.addRange(boardRange); }
}
function boardSizeNow(box, el) {
  const cls = boardOwner(box), whole = BOARD_BASE * ((cls && cls.boardSize) || 1);
  if (!el || el === box) return Math.round(whole);
  return Math.round(whole * parseFloat(getComputedStyle(el).fontSize) / parseFloat(getComputedStyle(box).fontSize));
}
// With words selected, only they change size; with nothing selected, the whole text does.
function boardSizeTo(n, box = boardBox()) {
  const cls = boardOwner(box); if (!box || !cls) return;
  n = clamp(Math.round(n) || BOARD_BASE, 8, 200);
  boardRestore(box);
  const s = getSelection(), r = s.rangeCount ? s.getRangeAt(0) : null;
  if (!r || r.collapsed || !box.contains(r.commonAncestorContainer)) { boardSet('boardSize', clamp(n / BOARD_BASE, 0.4, 2.5), box); return; }
  const rel = n / (BOARD_BASE * (cls.boardSize || 1));   // compared with the whole text, measured below (shrink-to-fit may run in between)
  // The browser's own size command marks the selected words (size 7); those marks become sizes relative to the text.
  document.execCommand('styleWithCSS', false, false);
  document.execCommand('fontSize', false, '7');
  const spans = [...box.querySelectorAll('font[size="7"], span[style*="xxx-large"]')].map(f => {
    let sp = f;
    if (f.tagName === 'FONT') { sp = document.createElement('span'); while (f.firstChild) sp.appendChild(f.firstChild); f.replaceWith(sp); }
    sp.querySelectorAll('[style]').forEach(c => c.style.removeProperty('font-size'));
    return sp;
  });
  spans.forEach(sp => { sp.style.fontSize = (rel * parseFloat(getComputedStyle(box).fontSize) / parseFloat(getComputedStyle(sp.parentElement).fontSize)).toFixed(3) + 'em'; });
  if (spans.length) {
    const nr = document.createRange(), last = spans[spans.length - 1];
    nr.setStart(spans[0], 0); nr.setEnd(last, last.childNodes.length);
    s.removeAllRanges(); s.addRange(nr); boardRange = nr.cloneRange();
  }
  boardSave(box); boardSync();
}
const boardQ = c => { try { return document.queryCommandState(c); } catch (e) { return false; } };
function boardSync() {
  const box = boardBox(), bar = box && box.closest('.board').querySelector('.board-bar'); if (!bar) return;
  const el = boardSelEl(box), inside = !!el;
  bar.querySelectorAll('[data-action="board-cmd"]:not(.board-sw)').forEach(b => b.classList.toggle('on', inside && !/undo|redo|removeFormat/.test(b.dataset.cmd) && boardQ(b.dataset.cmd)));
  const size = bar.querySelector('[data-board-size]'); if (size && document.activeElement !== size) size.value = boardSizeNow(box, el);
  const sty = bar.querySelector('[data-board-style]'), blk = el && el.closest('h1, h2');
  if (sty && document.activeElement !== sty) sty.value = blk && box.contains(blk) ? blk.tagName.toLowerCase() : 'div';
  const font = bar.querySelector('[data-board-font]');
  if (font && document.activeElement !== font) {
    const fam = el ? getComputedStyle(el).fontFamily : '';
    font.value = String(Math.max(0, BOARD_FONTS.findIndex(([f], i) => i && boardFontNorm(f) === fam)));
  }
}
function boardSyncSoon() { if (!boardSyncQ) boardSyncQ = requestAnimationFrame(() => { boardSyncQ = 0; boardSync(); }); }
const boardClosePops = () => document.querySelectorAll('.board-pop.open').forEach(p => p.classList.remove('open'));

// ============================================================ Text tab: typing like a word processor
document.addEventListener('input', e => { const el = e.target.closest?.('[data-board]'); if (el) boardSave(el); });
document.addEventListener('selectionchange', () => {
  const box = boardBox(), s = getSelection(); if (!box || !s.rangeCount) return;
  const r = s.getRangeAt(0); if (!box.contains(r.commonAncestorContainer)) return;
  boardRange = r.cloneRange(); boardSyncSoon();
});
// Paste as plain text: formatting from web pages and documents would not survive the cleaning anyway.
document.addEventListener('paste', e => {
  const el = e.target.closest?.('[data-board]'); if (!el) return;
  e.preventDefault();
  document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain'));
});
// "- " or "* " at the start of a line starts a bulleted list and "1. " a numbered one, as in Word.
function boardAutoList(box) {
  const s = getSelection(), r = s.rangeCount && s.getRangeAt(0);
  if (!r || !r.collapsed || r.startContainer.nodeType !== 3) return false;
  const node = r.startContainer, before = node.data.slice(0, r.startOffset);
  if (!/^(-|\*|1\.)$/.test(before)) return false;
  const blk = node.parentElement.closest('div, p, h1, h2, li, [data-board]');
  if (!blk || !box.contains(blk) || blk.tagName === 'LI') return false;
  const head = document.createRange(); head.setStart(blk, 0); head.setEnd(node, r.startOffset);
  if (head.toString() !== before) return false;
  s.removeAllRanges(); s.addRange(head);
  document.execCommand('delete');
  document.execCommand(before === '1.' ? 'insertOrderedList' : 'insertUnorderedList');
  return true;
}
document.addEventListener('keydown', e => {
  const box = e.target.closest?.('[data-board]'); if (!box || e.isComposing) return;
  if (e.key === 'Escape') { e.preventDefault(); boardClosePops(); box.blur(); return; }   // done typing: the arrow keys and clicker move the agenda again
  if (e.key === 'Tab') {   // Tab indents list items (Shift+Tab undoes it) and otherwise types a tab, as in Word
    e.preventDefault();
    if (boardQ('insertUnorderedList') || boardQ('insertOrderedList')) document.execCommand(e.shiftKey ? 'outdent' : 'indent');
    else if (!e.shiftKey) document.execCommand('insertText', false, '\t');
  } else if (e.key === ' ' && !e.metaKey && !e.ctrlKey && boardAutoList(box)) e.preventDefault();
});
// Toolbar buttons must not take the focus, or the selection to format is lost. A click anywhere else closes the color menus.
document.addEventListener('mousedown', e => {
  if (e.target.closest('.board-bar button')) e.preventDefault();
  if (!e.target.closest('.board-popwrap')) boardClosePops();
});
document.addEventListener('change', e => {
  const t = e.target; if (!t.closest?.('.board-bar')) return;
  const box = boardBox(t); if (!box) return;
  if (t.matches('[data-board-size]')) { boardSizeTo(+t.value, box); return; }
  boardRestore(box);
  if (t.matches('[data-board-style]')) document.execCommand('formatBlock', false, '<' + t.value + '>');
  if (t.matches('[data-board-font]')) {
    document.execCommand('styleWithCSS', false, true);
    document.execCommand('fontName', false, BOARD_FONTS[+t.value]?.[0] || getComputedStyle(box.parentElement).fontFamily);
    document.execCommand('styleWithCSS', false, false);
  }
  boardSave(box); boardSync();
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches?.('[data-board-size]')) { e.preventDefault(); e.target.blur(); } });
window.addEventListener('resize', () => requestAnimationFrame(boardFitAll));
Object.assign(A, {
  'board-cmd': el => {
    const box = boardBox(el); if (!box) return;
    boardRestore(box);
    const cmd = el.dataset.cmd;
    document.execCommand('styleWithCSS', false, /Color$/.test(cmd));
    document.execCommand(cmd, false, el.dataset.val ?? null);
    document.execCommand('styleWithCSS', false, false);
    boardClosePops(); boardSave(box); boardSync();
  },
  'board-pop': el => {
    const pop = el.parentElement.querySelector('.board-pop'), open = !pop.classList.contains('open');
    boardClosePops(); pop.classList.toggle('open', open);
    if (!open) return;
    pop.style.left = '';
    const pr = pop.getBoundingClientRect(), br = (pop.closest('.board') || document.documentElement).getBoundingClientRect();
    if (pr.right > br.right - 8) pop.style.left = Math.round(Math.max(br.left + 8 - pr.left, br.right - 8 - pr.right)) + 'px';
  },
  'board-size': el => {
    const box = boardBox(el); if (!box) return;
    const cur = boardSizeNow(box, boardSelEl(box) || (boardRange && !boardRange.collapsed && box.contains(boardRange.startContainer) ? boardRange.startContainer.parentElement : null));
    const next = +el.dataset.d > 0 ? BOARD_STEPS.find(v => v > cur) ?? cur + 12 : [...BOARD_STEPS].reverse().find(v => v < cur) ?? Math.max(8, cur - 2);
    boardSizeTo(next, box);
  },
  'board-cols': el => { const box = boardBox(el), c = boardOwner(box); if (c) boardSet('boardCols', (c.boardCols || 1) % 3 + 1, box); },
  'wm-note': () => addWindow({ kind: 'note' }, { w: 0.5, h: 0.5 }),
});

// ============================================================ Text windows
// ＋ Open → Text opens a new text box each time, with its own words, size and columns, kept with the window (or with
// the class tab once it's pinned). It is the same editor as the Text tab.
WIDGETS.note = { title: 'Text', icon: 'ico:warmup' };
function noteState(h) {
  const rid = h.dataset.wgRes, wid = h.dataset.wgWin;
  const holder = rid ? findRes(rid)?.widget : wid ? findWin(wid) : null;
  return holder ? (holder[rid ? 'state' : 'wgState'] ||= {}) : (h.__st ||= {});
}
WG_EXTRA.note = h => {
  const st = noteState(h);
  h.innerHTML = `<div class="warmup board" style="${boardStyle(st)}">${boardBarHTML(st)}
    <div class="q board-text" contenteditable="true" data-board spellcheck="true" data-ph="Type here…" data-ph-off="Click to type">${st.html ? boardClean(st.html) : ''}</div></div>`;
  requestAnimationFrame(boardFitAll);
};

// ============================================================ Agenda on the stage
// A tab the teacher opens with the pin on the side panel's Agenda card; ✕ on the tab puts it away again.
// (Its tab is drawn with the class's other tabs: stageTabsHTML in quick-edit.js.)
// Built once with the stage; the buttons stay put while the step and time left change, so clicks aren't lost.
function agendaStageHTML() {
  return `<div class="ag-stage"><div class="ag-body" id="ag-body"></div>
    <div class="ag-ctl"><button data-action="agenda-prev">‹ Back</button><button data-action="ag-view" id="ag-view">${P.agAll ? 'Just this step' : 'Whole agenda'}</button>
      <button data-action="stage-max" title="Fill the screen (Esc to go back)">${IC('ico:maximize')} Full screen</button><button data-action="agenda-next">Next ›</button></div></div>`;
}
function agendaStageTick(ctx, t, step) {
  const body = $('#ag-body'); if (!body) return;
  const items = ctx.cls.agenda, cur = items[step];
  let html;
  if (!items.length) html = `<div class="ag-k">No agenda yet</div><div class="ag-next">Add steps with Edit class or in App settings.</div>`;
  else if (P.agAll) {
    html = `<ol class="ag-all">${items.map((a, i) => `<li class="${i < step ? 'done' : i === step ? 'cur' : ''}"><span class="n">${i + 1}</span><span>${esc(a.text)}</span>${a.min ? `<span class="m">${a.min} min</span>` : ''}</li>`).join('')}</ol>`;
  } else {
    const tm = stepTiming(ctx, t, step), sec = tm ? Math.ceil(tm.left / 1000) : 0, next = items[step + 1];
    html = `<div class="ag-k">Step ${step + 1} of ${items.length}</div><div class="ag-now">${esc(cur.text)}</div>
      ${tm ? `<div class="ag-left">${sec >= 60 ? Math.ceil(sec / 60) + ' min left' : sec + ' s left'}</div><div class="ag-bar"><i style="width:${(tm.frac * 100).toFixed(1)}%"></i></div>` : cur.min ? `<div class="ag-left">${cur.min} min</div>` : ''}
      ${next ? `<div class="ag-next">Next: ${esc(next.text)}</div>` : ''}`;
  }
  if (body._h !== html) { body.innerHTML = html; body._h = html; }
  const v = $('#ag-view'); if (v) v.textContent = P.agAll ? 'Just this step' : 'Whole agenda';
}
Object.assign(A, {
  'agenda-big': () => {
    const c = context(now()); if (!c.cls) return;
    c.cls.agendaTab = true; P.stageSel[c.key] = 'agenda'; save(); P.stageKey = '';
    if (P.winMenu) { P.winMenu = false; renderWinMenu(); renderDock(); } // picked from ＋ Open
  },
  'agenda-tab-hide': () => {
    const c = context(now()); if (!c.cls) return;
    c.cls.agendaTab = false; if (P.stageSel[c.key] === 'agenda') delete P.stageSel[c.key];
    save(); P.stageKey = '';
  },
  'ag-view': () => { P.agAll = !P.agAll; const b = $('#ag-body'); if (b) b._h = ''; tick(); },
});

// ============================================================ Side panel text size
// One size for every card in the side panel (agenda, today, notes, progress, up next), saved for this computer's
// classes. Auto grows it as the panel is dragged wider (from 420px wide, up to twice the size).
const SIDE_BASE_W = 420;   // about the panel's usual width on a 1920-wide projector, so it only grows when dragged wider
const SIDE_FIT_W = 200;   // the panel width the cards need at 100%: bigger sizes are held back so nothing spills out of a narrow panel
function sideScale() {
  const side = $('#p-side'); if (!side) return;
  const st = S.settings, auto = st.sideAuto !== false, w = side.offsetWidth;
  let f = (st.sideZoom || 1) * (auto && w ? clamp(w / SIDE_BASE_W, 1, 2) : 1);
  if (w) f = Math.min(f, Math.max(0.6, w / SIDE_FIT_W));
  side.style.setProperty('--side-scale', f.toFixed(3));
}
let SIDE_RO = null;
function watchSide() {
  const side = $('#p-side'); if (!side) return;
  if (SIDE_RO) SIDE_RO.disconnect();
  if (typeof ResizeObserver === 'function') { SIDE_RO = new ResizeObserver(() => sideScale()); SIDE_RO.observe(side); }
  sideScale();
}
function sideSizeHTML() {
  const st = S.settings, auto = st.sideAuto !== false;
  return `<div class="side-size" title="Text size for the side panel"><span>Size</span><button data-action="side-text" data-d="-1" title="Smaller">A−</button><b>${Math.round((st.sideZoom || 1) * 100)}%</b><button data-action="side-text" data-d="1" title="Bigger">A+</button><button class="${auto ? 'on' : ''}" data-action="side-text-auto" title="${auto ? 'Text grows as the side panel gets wider. Click to keep it one size.' : 'Make the text grow as the side panel gets wider'}">Auto</button></div>`;
}
Object.assign(A, {
  'side-text': el => { const st = S.settings; st.sideZoom = clamp(Math.round(((st.sideZoom || 1) + 0.1 * +el.dataset.d) * 10) / 10, 0.6, 2.5); save(); sideScale(); P.sideKey = ''; },
  'side-text-auto': () => { const st = S.settings; st.sideAuto = st.sideAuto === false; save(); sideScale(); P.sideKey = ''; },
});
