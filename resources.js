'use strict';
/* Setup → Resources: band, choir and orchestra resources in one place, in three kinds.
     Printables: full pages to print or save as PDF. Band fingering charts and scale sheets open Band Scales' own print
       window (band-strip-print.js); the rest print one, two or four to a page through the worksheet printer (ws-print.js).
     Charts: pictures (PNG) to drag onto a slide or document, copy, or save (res-image.js); they can be printed too.
     Worksheets: the Worksheet Builder's starter worksheets, printed with an answer key (res-worksheets.js).
   The drawings are the Worksheet Builder's (ws-diagrams.js) plus res-sheets.js; they load the first time the tab opens.
   Exposes window.RESOURCES = { renderTab, mount, openTab, openScan, backToScore, pauseScan } (editor.js, app.js and score.js call them). */
(() => {
  const ENS = [['band', 'Band'], ['choir', 'Choir'], ['orchestra', 'Orchestra'], ['everyone', 'Everyone'], ['worksheets', 'Worksheets'], ['scan', 'Scan & Fix'], ['files', 'Files']].filter(([k]) => k !== 'scan' || SHOW_SCAN_FIX);
  const LS_TAB = 'rehearsal-res-tab', LS_PRINT = 'rehearsal-res-print', LS_INST = 'rehearsal-band-inst';
  // Each tab's printables and charts, by WS.DIAGRAMS or WS.SHEETS (res-sheets.js) name. Band's fingering charts and
  // scales come first (bandHTML). [group title, names]; an empty title means no sub-heading.
  const BLANK = ['staffPaper', 'practiceLog'];
  const GROUPS = {
    band: { print: [], charts: [['', ['transposingChart', 'circleOfFifths', 'orderOfAccidentals', 'keyboard']]] },
    choir: { print: [['', BLANK]], charts: [['', ['vocalRanges', 'choirMarks', 'dynamics', 'scaleSteps', 'keyboard']]] },
    orchestra: {
      print: [['Fingering charts', ['violinFingers', 'violaFingers', 'celloFingers', 'bassFingers']], ['Blank pages', BLANK]],
      charts: [['', ['fingerPatterns', 'bowingMarks', 'circleOfFifths', 'scaleStaffs', 'orderOfAccidentals', 'keyboard']]] },
    everyone: {
      print: [['', BLANK]],
      charts: [
        ['Rhythm', ['noteTable', 'restTree', 'rhythmTree', 'countingSteps', 'timeSigGuide']],
        ['Markings', ['dynamics', 'tempo', 'articulations', 'roadSigns']],
        ['Pitch and keys', ['keyboard', 'scaleSteps', 'scaleStaffs', 'circleOfFifths', 'orderOfAccidentals']]] },
  };
  const lsGet = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { } };
  const h = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let ens = ENS.some(e => e[0] === lsGet(LS_TAB, '')) ? lsGet(LS_TAB, '') : 'band';
  let query = '';

  // ---------- loading the diagrams and the worksheet printer (same files Band Scales and the Worksheet Builder use)
  const load = () => loadInOrder(['ws.css', 'ws-builder.css', 'ws-print.css',
    'notation-glyphs.js', 'ws-diagrams.js', 'res-sheets.js', 'ws-print.js', 'res-image.js', 'res-worksheets.js']);

  // ---------- cards
  const card = (attrs, thumb, name, meta) => `<button type="button" class="res-card" ${attrs}><span class="res-thumb">${thumb}</span>` +
    `<span class="res-name">${h(name)}</span>${meta ? `<span class="res-meta">${h(meta)}</span>` : ''}</button>`;
  const section = (title, inner, extra = '', grid = '') => `<section class="res-sec">${title || extra ? `<div class="res-sec-head">${title ? `<h4>${h(title)}</h4>` : ''}${extra}</div>` : ''}<div class="res-grid ${grid}">${inner}</div></section>`;
  const kind = (title, sub, inner, extra = '') => `<div class="res-kind"><div class="res-kind-head"><h3>${h(title)}</h3><span class="muted small">${h(sub)}</span>${extra}</div>${inner}</div>`;
  // Thumbnails drop the drawing's own size and style from its <svg> tag, so the whole picture shrinks to fit the card.
  const fit = svg => String(svg || '').replace(/<svg\b[^>]*>/, tag => tag.replace(/\s(width|height|style)="[^"]*"/g, ''));
  const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
  const sheet = name => { const W = window.WS || {}; return (own(W.DIAGRAMS, name) && W.DIAGRAMS[name]) || (own(W.SHEETS, name) && W.SHEETS[name]) || null; };
  const ink = svg => (window.RES_IMAGE ? window.RES_IMAGE.ink(svg) : svg);
  const svgOf = name => { try { return ink(sheet(name).svg()); } catch { return ''; } };
  const sheetCard = name => card(`data-res-sheet="${name}"`, fit(svgOf(name)), sheet(name)?.title || name, '');
  // A chart card is not a <button>, so its picture can be dragged out of it. Its drawing becomes the PNG once that's made.
  const chartCard = name => `<div class="res-card res-chart" role="button" tabindex="0" data-res-chart="${name}" title="Drag onto a slide, or click to copy or save">` +
    `<span class="res-thumb">${pngs.get(name)?.url ? imgTag(name) : fit(svgOf(name))}</span><span class="res-name">${h(sheet(name)?.title || name)}</span></div>`;

  function fingThumb(id) {
    try {
      const bf = window.BAND_FING, it = bf.scaleFor(id, 'Bb', 'major', 'first5').find(x => x.entry);
      return fit(bf.renderFingeringSVG(id, it.entry.keys, { size: 'md', stick: it.entry.stick || '' }));
    } catch { return ''; }
  }
  // "B♭ (−M2)" → "B♭"; concert-pitch instruments show nothing.
  const transShort = ins => { const t = String(ins.transLabel || '').split(' (')[0]; return t === 'Concert C' ? '' : t; };

  function bandHTML() {
    const bf = window.BAND_FING;
    if (!bf || !window.BAND_SCALES) return '';
    const inst = bf.BY_ID[lsGet(LS_INST, '')] ? lsGet(LS_INST, '') : 'clarinet';
    const fing = bf.INSTRUMENTS.map(ins => card(`data-res-band="chart" data-inst="${ins.id}"`, fingThumb(ins.id), ins.name, transShort(ins))).join('');
    const pick = `<label class="res-inst">For <select data-res-inst>${bf.INSTRUMENTS.map(ins => `<option value="${ins.id}" ${ins.id === inst ? 'selected' : ''}>${h(ins.name)}</option>`).join('')}</select></label>`;
    const scales = card(`data-res-band="sheet"`, fit(svgOf('scaleStaffs')), 'Scale sheet', 'Any of the 12 keys') +
      card(`data-res-band="strip"`, fingThumb(inst), 'Stand strip', 'Scale and fingerings');
    return section('Fingering charts', fing) + section('Scales and blank pages', scales + BLANK.filter(sheet).map(sheetCard).join(''), pick);
  }

  // ---------- worksheets (res-worksheets.js): each card shows its first page, a sample (each print has new questions)
  const wsCounts = new Map();
  const wsCount = k => { if (!wsCounts.has(k)) wsCounts.set(k, window.RES_WS.count(k)); return wsCounts.get(k); };
  const wsThumb = k => (window.RES_WS.hasThumb(k) ? window.RES_WS.thumb(k) : '');
  const wsCard = s => `<button type="button" class="res-card res-ws" data-res-ws="${h(s.k)}"><span class="res-thumb res-ws-thumb" aria-hidden="true">${wsThumb(s.k)}</span><span class="res-name">${h(s.title)}</span>` +
    `<span class="res-meta">${h(s.blurb)}</span><span class="res-meta res-ws-n">${wsCount(s.k) ? wsCount(s.k) + ' questions, with answer key' : 'With answer key'}</span></button>`;
  const WS_SUB = 'Theory worksheets with an answer key. Each print can have new questions.';
  // The Homework worksheet builder (hw-teacher.js), empty or with a starter in it: assign it when signed in, else save and print.
  const WS_NEW = '<button type="button" class="btn small primary res-ws-new" data-res-ws-new>Create a worksheet</button>';
  const buildWorksheet = k => window.HW_TEACHER?.openWorksheetStarter?.(k);
  const wsHTML = (q = '') => window.RES_WS.list(q).map(([g, ss]) => section(q ? '' : g, ss.map(wsCard).join(''), '', 'res-grid-ws')).join('');

  const PRINT_SUB = 'Full pages to print or save as PDF', CHART_SUB = 'Pictures to drag onto a slide or document, or click to copy, save or print';
  function listHTML() {
    const q = query.trim().toLowerCase();
    if (ens === 'files') return '<div id="res-files-host"></div>';
    if (ens === 'scan' && !q) return '<div class="res-scan-host" id="res-scan-host"><div class="empty">Loading Scan &amp; Fix…</div></div>';
    if (ens === 'worksheets' && !q) return window.RES_WS?.ready() ? kind('Worksheets', WS_SUB, wsHTML(), WS_NEW) : '<div class="empty">Loading the worksheets…</div>';
    if (q) {
      const match = n => (sheet(n)?.title || '').toLowerCase().includes(q);
      const names = kindKey => [...new Set(Object.values(GROUPS).flatMap(g => g[kindKey].flatMap(([, ns]) => ns)))].filter(n => sheet(n) && match(n));
      const fings = (window.BAND_FING?.INSTRUMENTS || []).filter(i => (i.name + ' fingering chart').toLowerCase().includes(q))
        .map(ins => card(`data-res-band="chart" data-inst="${ins.id}"`, fingThumb(ins.id), ins.name, 'Fingering chart'));
      const prints = fings.concat(names('print').map(sheetCard)), charts = names('charts').map(chartCard);
      const sheets = window.RES_WS?.ready() ? wsHTML(query) : '';
      if (!prints.length && !charts.length && !sheets) return `<div class="empty">Nothing matches “${h(query)}”.</div>`;
      return (prints.length ? kind('Printables', PRINT_SUB, section('', prints.join(''))) : '') + (charts.length ? kind('Charts', CHART_SUB, section('', charts.join(''))) : '') +
        (sheets ? kind('Worksheets', WS_SUB, sheets) : '');
    }
    const g = GROUPS[ens];
    const prints = (ens === 'band' ? bandHTML() : '') + g.print.map(([t, ns]) => section(t, ns.filter(sheet).map(sheetCard).join(''))).join('');
    const charts = g.charts.map(([t, ns]) => section(t, ns.filter(sheet).map(chartCard).join(''))).join('');
    return kind('Printables', PRINT_SUB, prints) + kind('Charts', CHART_SUB, charts);
  }

  function renderTab() {
    return `<div class="card res${ens === 'scan' && !query.trim() ? ' res-is-scan' : ''}" id="res-root">
      <div class="res-top">
        <div class="set-tabs" role="tablist">${ENS.map(([k, v]) => `<button type="button" role="tab" class="set-tab ${ens === k ? 'on' : ''}" aria-selected="${ens === k}" data-res-ens="${k}">${v}</button>`).join('')}</div>
        <input type="search" class="res-search" data-res-search value="${h(query)}">
      </div>
      <div class="res-list" id="res-list"><div class="empty">Loading…</div></div></div>`;
  }

  // ---------- Scan & Fix: its only home, so students never see a score being fixed. The screen is kept while another tab
  // is showing, so a scan carries on and unsaved fixes are still there on the way back.
  let scanHost = null;
  const pauseScan = () => scanHost?.__sfPause?.();
  function showScan(place) {
    if (scanHost) { place.replaceWith(scanHost); scanHost.__sfResume?.(); return; }
    const host = scanHost = place;
    loadInOrder(SCAN_FIX_FILES).then(() => {
      if (scanHost !== host) return;
      host.innerHTML = '';
      mountScanFix(host, (S.resScan ||= {}), () => save());
    }).catch(() => {
      if (scanHost === host) scanHost = null;   // coming back to the tab tries again
      host.innerHTML = '<div class="empty">Scan &amp; Fix could not load. Reload the page and try again.</div>';
    });
  }
  // Opens a saved score to fix. Unsaved work on another score is asked about first.
  // measure: where to start (0 is the first). fromScore: came from a player on the Present screen, so offer the way back.
  function openScan({ sourceFileId, title, measure = 0, fromScore = false }) {
    window.FILES_MANAGER?.closePreview();
    const showTab = () => { openTab('scan'); TAB = 'resources'; VIEW === 'edit' ? renderEditor() : go('edit'); };
    const replace = () => {
      scanHost?.__sfCleanup?.();
      scanHost = null;
      S.resScan = { sourceFileId, title, openAt: measure, fromScore };
      save();
      showTab();
    };
    if (!scanHost?.__sfRequestClose) { replace(); return; }
    showTab();
    scanHost.__sfRequestClose(replace);
  }

  // Back to the player the score was opened from. Unsaved fixes are asked about first.
  function backToScore() {
    scanHost?.__sfRequestClose?.(() => {
      scanHost.__sfCleanup?.();
      scanHost = null;
      S.resScan = {};
      save();
      go('present');
    });
  }

  function openTab(next) {
    if (!ENS.some(([key]) => key === next)) return;
    ens = next; query = ''; lsSet(LS_TAB, ens);
  }

  function fillList(root) {
    root.classList.toggle('res-is-scan', ens === 'scan' && !query.trim());
    const list = root.querySelector('#res-list');
    if (ens !== 'scan' || query.trim()) pauseScan();
    if (list) { list.innerHTML = listHTML(); makePictures(list); }
    root.querySelectorAll('[data-res-ens]').forEach(b => { const on = b.dataset.resEns === ens && (ens === 'files' || !query.trim()); b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    const search = root.querySelector('[data-res-search]');
    if (search) search.placeholder = search.ariaLabel = ens === 'files' ? 'Search files by name' : 'Search resources';
    if (list && ens === 'files') { window.FILES_MANAGER.mount(list.querySelector('#res-files-host'), query); return; }
    if (list && ens === 'scan' && !query.trim()) {
      showScan(list.querySelector('#res-scan-host'));
      return;
    }
    // The worksheets' question sets load only once the Worksheets tab or a search needs them, then the list redraws.
    const R = window.RES_WS;
    if (list && R && !R.ready() && (ens === 'worksheets' || query.trim())) {
      R.load().then(() => { if (root.isConnected) fillList(root); },
        () => { if (ens === 'worksheets' && !query.trim() && list.isConnected) list.innerHTML = '<div class="empty">The worksheets could not load. Reload the page and try again.</div>'; });
    }
  }

  // ---------- charts as pictures: each is drawn once (one at a time, so the tab stays quick) and kept while the app is open
  const pngs = new Map();   // name → { blob: Promise<Blob>, url }
  const imgTag = name => `<img src="${pngs.get(name).url}" alt="${h(sheet(name)?.title || name)}" draggable="true">`;
  function pictureOf(name) {
    if (!pngs.has(name)) {
      const d = sheet(name), entry = { url: '' };
      entry.blob = window.RES_IMAGE.png(d.svg(), d.title).then(b => { entry.url = URL.createObjectURL(b); return b; });
      entry.blob.catch(() => pngs.delete(name));
      pngs.set(name, entry);
    }
    return pngs.get(name);
  }
  let drawing = 0;
  async function makePictures(list) {
    const run = ++drawing;
    for (const el of [...list.querySelectorAll('[data-res-chart]')]) {
      if (run !== drawing || !el.isConnected) return;   // the list was redrawn: that run takes over
      const name = el.dataset.resChart;
      if (pngs.get(name)?.url) { if (!el.querySelector('img')) el.querySelector('.res-thumb').innerHTML = imgTag(name); continue; }
      try { await pictureOf(name).blob; } catch { continue; }
      if (el.isConnected) el.querySelector('.res-thumb').innerHTML = imgTag(name);
    }
    // Worksheet pages: one at a time, with a pause between, so the tab stays quick while they fill in.
    for (const el of [...list.querySelectorAll('[data-res-ws]')]) {
      const box = el.querySelector('.res-ws-thumb');
      if (box) wsFit.observe(box);
      if (!box || box.firstChild) continue;
      if (!window.RES_WS.hasThumb(el.dataset.resWs)) await new Promise(r => setTimeout(r, 40));
      if (run !== drawing || !el.isConnected) return;
      box.innerHTML = window.RES_WS.thumb(el.dataset.resWs);
    }
  }
  // A worksheet picture is its real page (8.5in = 816px wide) scaled down to the card, whatever the card's width.
  const wsFit = new ResizeObserver(es => es.forEach(e => e.target.style.setProperty('--res-ws-k', e.contentRect.width / 816)));
  // Dragging a chart's picture carries the PNG itself; Chrome and Edge also get its file name for a drop on the desktop.
  function onDragStart(e) {
    const c = e.target.closest?.('[data-res-chart]'), p = c && pngs.get(c.dataset.resChart);
    if (!p?.url || !e.dataTransfer) return;
    try { e.dataTransfer.setData('DownloadURL', `image/png:${window.RES_IMAGE.fileName(sheet(c.dataset.resChart)?.title)}:${p.url}`); } catch { }
  }

  function mount(root) {
    if (!root) return;
    root.onclick = e => {
      const t = e.target.closest('[data-res-ens]');
      if (t) { ens = t.dataset.resEns; lsSet(LS_TAB, ens); query = ''; const s = root.querySelector('[data-res-search]'); if (s) s.value = ''; fillList(root); return; }
      const b = e.target.closest('[data-res-band]');
      if (b) { openBand(b.dataset.inst || root.querySelector('[data-res-inst]')?.value || 'clarinet', b.dataset.resBand); return; }
      const sh = e.target.closest('[data-res-sheet]');
      if (sh) { openSheet(sh.dataset.resSheet); return; }
      const ch = e.target.closest('[data-res-chart]');
      if (ch) { openChart(ch.dataset.resChart); return; }
      const w = e.target.closest('[data-res-ws]');
      if (w && window.RES_WS?.ready()) { window.RES_WS.open(w.dataset.resWs, overlay, buildWorksheet); return; }
      if (e.target.closest('[data-res-ws-new]')) buildWorksheet();
    };
    root.onkeydown = e => {
      const ch = (e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-res-chart]') && e.target;
      if (ch) { e.preventDefault(); openChart(ch.dataset.resChart); }
    };
    root.ondragstart = onDragStart;
    root.oninput = e => { if (e.target.matches('[data-res-search]')) { query = e.target.value; fillList(root); } };
    root.onchange = e => {
      if (!e.target.matches('[data-res-inst]')) return;
      lsSet(LS_INST, e.target.value);   // the same "last instrument" Band Scales opens with
      fillList(root);
    };
    load().then(() => { if (root.isConnected) fillList(root); })
      .catch(() => { const l = root.querySelector('#res-list'); if (l) l.innerHTML = '<div class="empty">The charts could not load. Reload the page and try again.</div>'; });
  }

  // ---------- band: Band Scales' print window, run from an invisible copy of Band Scales that goes away when it closes
  let bandRun = null, bandWatch = null;
  function closeBand() {
    if (bandWatch) { bandWatch.disconnect(); bandWatch = null; }
    if (bandRun) { try { bandRun.stop(); } catch { } bandRun = null; }
    document.getElementById('res-bs-host')?.remove();
  }
  function openBand(instId, print) {
    if (!window.BAND_SCALES?.mount) return;
    closeBand();
    const host = document.createElement('div');
    host.id = 'res-bs-host'; host.hidden = true;
    document.body.appendChild(host);
    bandRun = window.BAND_SCALES.mount(host, { initialInst: instId, initialPrint: print });
    // The print window replaces itself when its Strip / Sheet / Chart tabs are clicked, so wait a moment before deciding it closed.
    let seen = false;
    bandWatch = new MutationObserver(() => setTimeout(() => {
      const open = !!document.querySelector('.bs-print-overlay');
      if (open) seen = true; else if (seen) closeBand();
    }, 0));
    bandWatch.observe(document.body, { childList: true });
  }

  // ---------- one window at a time over the tab: a title, Close (with on.head's buttons before it), then its own
  // body; Escape closes it
  function overlay(title, body, on) {
    document.querySelector('.res-print-overlay')?.remove();
    const ov = document.createElement('div');
    ov.className = 'wb-overlay res-print-overlay';
    ov.innerHTML = `<div class="wb-modal paper ws-page" role="dialog" aria-label="${h(title)}">
      <div class="wb-modal-head"><h2 class="res-pv-title">${h(title)}</h2><span class="res-head-acts">${on.head || ''}<button type="button" class="ws-btn" data-rp="close">Close</button></span></div>${body}</div>`;
    const close = () => { ov.remove(); document.removeEventListener('keydown', onKey, true); };
    const onKey = e => { if (e.key === 'Escape' && !document.body.classList.contains('ws-printing')) { e.stopPropagation(); close(); } };
    ov.onclick = e => {
      if (e.target === ov) return close();
      const a = e.target.closest('[data-rp]')?.dataset.rp;
      if (a === 'close') close(); else if (a) on.action?.(a, close);
    };
    if (on.change) ov.onchange = e => on.change(e.target.dataset.rp, e.target);
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(ov);
    return ov;
  }

  // ---------- printing: a preview with copies per page, then the worksheet printer
  function prefs() { try { return { per: 1, name: true, ...JSON.parse(lsGet(LS_PRINT, '{}')) }; } catch { return { per: 1, name: true }; } }
  function pageHTML(name, o) {
    const d = sheet(name);
    const one = `<div class="res-cell"><h1>${h(d.title)}</h1>${o.name ? '<div class="wsp-name">Name <span></span> Date <span></span></div>' : ''}<div class="res-fig">${svgOf(name)}</div></div>`;
    return `<div class="wsp-page res-page"><div class="res-cells res-per-${o.per}">${Array(o.per).fill(one).join('')}</div>${WS.print.mark()}</div>`;
  }
  function openSheet(name) {
    const d = sheet(name);
    if (!d || !window.WS.print?.printWith) return;
    const o = prefs();
    const ov = overlay('Print ' + d.title, `
      <div class="wsp-opts">
        <label class="wb-f">Copies on a page <select data-rp="per">${[1, 2, 4].map(n => `<option value="${n}" ${o.per === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <label class="wb-f"><input type="checkbox" data-rp="name" ${o.name ? 'checked' : ''}> Name &amp; date</label>
        <button type="button" class="ws-btn primary" data-rp="print">Print / Save PDF</button>
      </div>
      <p class="wb-hint">Choose “Save as PDF” in the print window to keep a copy.</p>
      <div class="wsp-paper wsp-doc"></div>`, {
      action: a => { if (a === 'print') window.WS.print.printWith(area => { area.innerHTML = pageHTML(name, o); }); },
      change: (a, el) => {
        if (a === 'per') o.per = Number(el.value) || 1; else if (a === 'name') o.name = el.checked; else return;
        lsSet(LS_PRINT, JSON.stringify(o));
        draw();
      },
    });
    ov.querySelector('.res-pv-title').textContent = d.title;
    const paper = ov.querySelector('.wsp-paper');
    const draw = () => { paper.innerHTML = pageHTML(name, o); };
    draw();
    ov.querySelector('[data-rp="print"]').focus();
  }

  // ---------- a chart: the picture, with Copy, Save PNG and Print
  function openChart(name) {
    const d = sheet(name);
    if (!d || !window.RES_IMAGE) return;
    const pic = pictureOf(name);
    const ov = overlay(d.title, `
      <div class="wsp-opts res-acts">
        <button type="button" class="ws-btn primary" data-rp="copy">Copy picture</button>
        <button type="button" class="ws-btn" data-rp="save">Save PNG</button>
        <button type="button" class="ws-btn" data-rp="print">Print…</button>
        <span class="res-msg muted small" role="status"></span>
      </div>
      <p class="wb-hint">Or drag the picture straight onto a slide or document.</p>
      <div class="res-big" data-res-chart="${name}"><div class="empty">Drawing…</div></div>`, {
      action: (a, close) => {
        const say = m => { const s = ov.querySelector('.res-msg'); if (s) s.textContent = m; };
        if (a === 'copy') window.RES_IMAGE.copy(pic.blob, d.title).then(say, () => say('That didn’t work. Try Save PNG.'));
        else if (a === 'save') window.RES_IMAGE.save(pic.blob, d.title).then(say, () => say('That didn’t work. Try again.'));
        else if (a === 'print') { close(); openSheet(name); }
      },
    });
    ov.ondragstart = onDragStart;
    pic.blob.then(() => { const big = ov.querySelector('.res-big'); if (big) big.innerHTML = imgTag(name); },
      () => { const big = ov.querySelector('.res-big'); if (big) big.innerHTML = '<div class="empty">The picture could not be made. Try Print instead.</div>'; });
    ov.querySelector('[data-rp="copy"]').focus();
  }

  window.RESOURCES = { renderTab, mount, openTab, openScan, backToScore, pauseScan };
})();
