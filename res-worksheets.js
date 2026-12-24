'use strict';
/* Setup → Resources → Worksheets: the Worksheet Builder's starter worksheets (ws-starters.js), ready to print with
   an answer key. Each opens in the builder's own print preview (WS.print.paper), where "Save as PDF" makes a PDF,
   and "New questions" draws a fresh set. The question sets load the first time this tab (or a search) needs them.
   Exposes window.RES_WS = { load, ready, list(query), count(k), open(k, overlay, edit), thumb(k), hasThumb(k) }
   for resources.js; thumb(k) is the markup of the starter's first page, for its card's picture. */
(() => {
  // In order: each file uses the ones before it. loadOnce skips one already on the page (index.html has ws-format,
  // ws-marks and ws-render; the Homework tab may have loaded the rest).
  const FILES = ['ws-format.js', 'ws-gens.js', 'ws-gens-rhythm.js', 'ws-gens-pitch.js', 'ws-gens-words.js', 'ws-marks.js', 'ws-render.js', 'ws-lessons.js', 'ws-starters.js'];
  const GROUP_ORDER = ['Beginning', 'Rhythm', 'Keys and scales', 'Intervals and chords', 'Terms and instruments', 'Reviews', 'Choir'];

  const ready = () => !!(window.WS && WS.starters && WS.GEN_INFO && WS.print && WS.print.paper);
  const load = () => (ready() ? Promise.resolve() : loadInOrder(FILES));

  const fold = s => (WS.fold ? WS.fold(s) : String(s || '').toLowerCase());
  // [[group, starters]] in the order a course meets them; a search keeps only the ones that match.
  function list(query = '') {
    const q = fold(query).trim(), groups = {};
    WS.starters.list().filter(s => !q || fold(s.title + ' ' + s.blurb + ' ' + s.group + ' worksheet').includes(q))
      .forEach(s => (groups[s.group] ||= []).push(s));
    const order = GROUP_ORDER.filter(g => groups[g]).concat(Object.keys(groups).filter(g => !GROUP_ORDER.includes(g)));
    return order.map(g => [g, groups[g]]);
  }
  // How many questions a starter prints.
  const count = k => { try { return WS.expand(WS.starters.sheet(k).sheet, 'print-A').length; } catch { return 0; } };

  // The print preview. Each "New questions" gives the parts new ids, which is what picks each part's questions
  // (WS.expand seeds by part id), so the layout the teacher set up stays while the questions change.
  // edit(k), when given, opens the starter in the worksheet builder ("Change this worksheet") in place of this preview.
  function open(k, overlay, edit) {
    const st = WS.starters.sheet(k);
    if (!st || !WS.print.paper) return;
    let round = 0, layout = null;
    const ov = overlay(st.title, '<div class="res-ws-paper"></div>', {
      head: (edit ? '<button type="button" class="ws-btn" data-rp="edit" title="Open it in the worksheet builder to change its questions">Change this worksheet</button>' : '') +
        '<button type="button" class="ws-btn" data-rp="fresh" title="Draw a different set of questions">New questions</button>',
      action: (a, close) => { if (a === 'fresh') { round++; draw(); } else if (a === 'edit') { close(); edit(k); } },
    });
    const box = ov.querySelector('.res-ws-paper');
    const sheet = () => round ? Object.assign({}, st.sheet, { blocks: st.sheet.blocks.map(b => Object.assign({}, b, { id: b.id + 'n' + round })) }) : st.sheet;
    function draw() {
      WS.print.paper(box, { title: st.title, instructions: '', sheet: sheet(), layout, mark: true, grid: st.grid, onLayout: L => { layout = L; } });
    }
    draw();
    ov.querySelector('[data-p="print"]')?.focus();
  }

  // A starter's first page, for its card: the real printout, laid out off screen (its staves are measured, so it
  // can't be hidden), with the editing buttons taken out. Kept while the app is open.
  const thumbs = new Map();
  let stage = null;
  function thumb(k) {
    if (thumbs.has(k)) return thumbs.get(k);
    const st = WS.starters.sheet(k);
    if (!st) return '';
    if (!stage) { stage = document.createElement('div'); stage.className = 'res-ws-stage'; document.body.appendChild(stage); }
    let html = '';
    try {
      WS.print.paper(stage, { title: st.title, instructions: '', sheet: st.sheet, mark: true, grid: st.grid });
      const page = stage.querySelector('.wsp-paper .wsp-page');
      if (page) {
        const c = page.cloneNode(true);
        c.querySelectorAll('button, input, select, .wsp-tools, .wsp-xdel').forEach(x => x.remove());
        c.querySelectorAll('[id], [contenteditable], [draggable], [tabindex]').forEach(x => ['id', 'contenteditable', 'draggable', 'tabindex'].forEach(a => x.removeAttribute(a)));
        html = `<div class="wsp-doc res-ws-page">${c.outerHTML}</div>`;
      }
    } catch (e) { html = ''; }
    stage.innerHTML = '';
    thumbs.set(k, html);
    return html;
  }

  window.RES_WS = { load, ready, list, count, open, thumb, hasThumb: k => thumbs.has(k) };
})();
