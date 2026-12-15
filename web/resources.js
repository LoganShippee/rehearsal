'use strict';
/* Setup → Resources: printable charts and reference sheets for band, choir and orchestra in one place.
   Band fingering charts and scale sheets open Band Scales' own print window (band-strip-print.js). The other sheets are
   the Worksheet Builder's diagrams (ws-diagrams.js) plus the string charts, voice ranges, staff paper and practice log in
   res-sheets.js, printed one, two or four to a page through the worksheet printer (ws-print.js). Those load the first
   time the tab opens.
   Exposes window.RESOURCES = { renderTab, mount } (editor.js calls both). */
(() => {
  const ENS = [['band', 'Band'], ['choir', 'Choir'], ['orchestra', 'Orchestra'], ['everyone', 'Everyone']];
  const LS_TAB = 'rehearsal-res-tab', LS_PRINT = 'rehearsal-res-print', LS_INST = 'rehearsal-band-inst';
  // Sheets for each group, by WS.DIAGRAMS or WS.SHEETS (res-sheets.js) name. Band's fingering charts and scales come first (bandHTML).
  const SHEETS = {
    band: [['Reference', ['transposingChart', 'instrumentFamilies', 'circleOfFifths', 'orderOfAccidentals']]],
    choir: [['Singing', ['vocalRanges', 'choirMarks', 'choirScore', 'dynamics']], ['Reading', ['findDoSharps', 'findDoFlats', 'scaleSteps', 'keyboard', 'relativeKeys']]],
    orchestra: [
      ['Fingering charts', ['violinFingers', 'violaFingers', 'celloFingers', 'bassFingers']],
      ['Playing', ['fingerPatterns', 'bowingMarks']],
      ['Reference', ['circleOfFifths', 'scaleStaffs', 'orderOfAccidentals', 'keyboard', 'instrumentFamilies']]],
    everyone: [
      ['Blank pages', ['practiceLog', 'staffPaper']],
      ['Rhythm', ['noteTable', 'restTree', 'rhythmTree', 'countingSteps', 'valueSteps', 'countingGrid']],
      ['Time signatures', ['timeSigs', 'timeSigGuide', 'timeSigAnatomy']],
      ['Markings', ['dynamics', 'tempo', 'articulations', 'roadSigns']],
      ['Pitch and keys', ['keyboard', 'scaleSteps', 'scaleStaffs', 'circleOfFifths', 'orderOfAccidentals', 'enharmonicPairs', 'nameTheKey', 'relativeKeys']],
    ],
  };
  const lsGet = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { } };
  const h = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let ens = ENS.some(e => e[0] === lsGet(LS_TAB, '')) ? lsGet(LS_TAB, '') : 'band';
  let query = '';

  // ---------- loading the diagrams and the worksheet printer (same files Band Scales and the Worksheet Builder use)
  let loading = null;
  function load() {
    const W = window.WS || {};
    if (W.DIAGRAMS && W.SHEETS && W.print?.printWith) return Promise.resolve();
    if (loading) return loading;
    const css = href => (document.querySelector(`link[href="${href}"]`) ? Promise.resolve() : new Promise((ok, no) => {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; l.onload = ok; l.onerror = no; document.head.appendChild(l);
    }));
    const js = src => new Promise((ok, no) => {
      const el = document.createElement('script'); el.src = src; el.onload = ok; el.onerror = no; document.head.appendChild(el);
    });
    const scripts = [...(W.glyph ? [] : ['notation-glyphs.js']), ...(W.DIAGRAMS ? [] : ['ws-diagrams.js']), ...(W.SHEETS ? [] : ['res-sheets.js']), ...(W.print?.printWith ? [] : ['ws-print.js'])];
    loading = Promise.all(['ws.css', 'ws-builder.css', 'ws-print.css'].map(css))
      .then(() => scripts.reduce((p, f) => p.then(() => js(f)), Promise.resolve()))
      .catch(e => { loading = null; throw e; });
    return loading;
  }

  // ---------- cards
  const card = (attrs, thumb, name, meta) => `<button type="button" class="res-card" ${attrs}><span class="res-thumb">${thumb}</span>` +
    `<span class="res-name">${h(name)}</span>${meta ? `<span class="res-meta">${h(meta)}</span>` : ''}</button>`;
  const section = (title, sub, inner, extra = '') => `<section class="res-sec"><div class="res-sec-head"><h3>${h(title)}</h3>${sub ? `<span class="muted small">${h(sub)}</span>` : ''}${extra}</div><div class="res-grid">${inner}</div></section>`;
  // Thumbnails drop the drawing's own size and style from its <svg> tag, so the whole picture shrinks to fit the card.
  const fit = svg => String(svg || '').replace(/<svg\b[^>]*>/, tag => tag.replace(/\s(width|height|style)="[^"]*"/g, ''));
  const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
  const sheet = name => { const W = window.WS || {}; return (own(W.DIAGRAMS, name) && W.DIAGRAMS[name]) || (own(W.SHEETS, name) && W.SHEETS[name]) || null; };
  const diagramSVG = name => { try { return fit(sheet(name).svg()); } catch { return ''; } };
  const sheetCard = name => card(`data-res-sheet="${name}"`, diagramSVG(name), sheet(name)?.title || name, '');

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
    const scales = card(`data-res-band="sheet"`, diagramSVG('scaleStaffs'), 'Scale sheet', 'Any of the 12 keys') +
      card(`data-res-band="strip"`, fingThumb(inst), 'Stand strip', 'Scale and fingerings');
    return section('Fingering charts', 'every note, with alternates', fing) + section('Scales', 'written in each player’s key', scales, pick);
  }

  function listHTML() {
    const q = query.trim().toLowerCase();
    if (q) {
      const seen = new Set(), hits = [];
      for (const groups of Object.values(SHEETS)) for (const [, names] of groups) for (const n of names) {
        if (!seen.has(n) && (sheet(n)?.title || '').toLowerCase().includes(q)) { seen.add(n); hits.push(sheetCard(n)); }
      }
      const fings = (window.BAND_FING?.INSTRUMENTS || []).filter(i => (i.name + ' fingering chart').toLowerCase().includes(q))
        .map(ins => card(`data-res-band="chart" data-inst="${ins.id}"`, fingThumb(ins.id), ins.name, 'Fingering chart'));
      const all = fings.concat(hits);
      return all.length ? section('Results', '', all.join('')) : `<div class="empty">Nothing matches “${h(query)}”.</div>`;
    }
    return (ens === 'band' ? bandHTML() : '') + (SHEETS[ens] || []).map(([t, names]) => section(t, '', names.filter(sheet).map(sheetCard).join(''))).join('');
  }

  function renderTab() {
    return `<div class="card res" id="res-root">
      <div class="card-head"><h2>Resources</h2><input type="search" class="res-search" data-res-search placeholder="Search charts and sheets" value="${h(query)}" aria-label="Search charts and sheets"></div>
      <p class="desc">Charts and reference sheets to print or save as PDF. They work offline.</p>
      <div class="set-tabs" role="tablist">${ENS.map(([k, v]) => `<button type="button" role="tab" class="set-tab ${ens === k ? 'on' : ''}" aria-selected="${ens === k}" data-res-ens="${k}">${v}</button>`).join('')}</div>
      <div class="res-list" id="res-list"><div class="empty">Loading…</div></div></div>`;
  }

  function fillList(root) {
    const list = root.querySelector('#res-list');
    if (list) list.innerHTML = listHTML();
    root.querySelectorAll('[data-res-ens]').forEach(b => { const on = b.dataset.resEns === ens && !query.trim(); b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  }

  function mount(root) {
    if (!root) return;
    root.onclick = e => {
      const t = e.target.closest('[data-res-ens]');
      if (t) { ens = t.dataset.resEns; lsSet(LS_TAB, ens); query = ''; const s = root.querySelector('[data-res-search]'); if (s) s.value = ''; fillList(root); return; }
      const b = e.target.closest('[data-res-band]');
      if (b) { openBand(b.dataset.inst || root.querySelector('[data-res-inst]')?.value || 'clarinet', b.dataset.resBand); return; }
      const sh = e.target.closest('[data-res-sheet]');
      if (sh) openSheet(sh.dataset.resSheet);
    };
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

  // ---------- reference sheets: a preview with copies per page, then the worksheet printer
  function prefs() { try { return { per: 1, name: true, ...JSON.parse(lsGet(LS_PRINT, '{}')) }; } catch { return { per: 1, name: true }; } }
  function pageHTML(name, o) {
    const d = sheet(name);
    const one = `<div class="res-cell"><h1>${h(d.title)}</h1>${o.name ? '<div class="wsp-name">Name <span></span> Date <span></span></div>' : ''}<div class="res-fig">${d.svg()}</div></div>`;
    return `<div class="wsp-page res-page res-per-${o.per}">${Array(o.per).fill(one).join('')}</div>`;
  }
  function openSheet(name) {
    const d = sheet(name);
    if (!d || !window.WS.print?.printWith) return;
    document.querySelector('.res-print-overlay')?.remove();
    const o = prefs();
    const ov = document.createElement('div');
    ov.className = 'wb-overlay res-print-overlay';
    ov.innerHTML = `<div class="wb-modal paper ws-page" role="dialog" aria-label="Print ${h(d.title)}">
      <div class="wb-modal-head"><h2 class="res-pv-title">${h(d.title)}</h2><button type="button" class="ws-btn" data-rp="close">Close</button></div>
      <div class="wsp-opts">
        <label class="wb-f">Copies on a page <select data-rp="per">${[1, 2, 4].map(n => `<option value="${n}" ${o.per === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <label class="wb-f"><input type="checkbox" data-rp="name" ${o.name ? 'checked' : ''}> Name &amp; date</label>
        <button type="button" class="ws-btn primary" data-rp="print">Print / Save PDF</button>
      </div>
      <p class="wb-hint">Choose “Save as PDF” in the print window to keep a copy.</p>
      <div class="wsp-paper wsp-doc"></div></div>`;
    const paper = ov.querySelector('.wsp-paper');
    const draw = () => { paper.innerHTML = pageHTML(name, o); };
    const close = () => { ov.remove(); document.removeEventListener('keydown', onKey, true); };
    const onKey = e => { if (e.key === 'Escape' && !document.body.classList.contains('ws-printing')) { e.stopPropagation(); close(); } };
    ov.onclick = e => {
      if (e.target === ov) return close();
      const a = e.target.closest('[data-rp]')?.dataset.rp;
      if (a === 'close') close();
      else if (a === 'print') window.WS.print.printWith(area => { area.innerHTML = pageHTML(name, o); });
    };
    ov.onchange = e => {
      const a = e.target.dataset.rp;
      if (a === 'per') o.per = Number(e.target.value) || 1;
      else if (a === 'name') o.name = e.target.checked;
      else return;
      lsSet(LS_PRINT, JSON.stringify(o));
      draw();
    };
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(ov);
    draw();
    ov.querySelector('[data-rp="print"]').focus();
  }

  window.RESOURCES = { renderTab, mount };
})();
