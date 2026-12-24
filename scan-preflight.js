'use strict';
/* Rehearsal Scan & Fix — Pre-scan setup card ("Before we scan"), page range helpers,
   and optional scan hints for PDFs and photos.
   Classic script compatible with both browsers and JSC unit tests (no DOM required for pure helpers). */

const SF_VALID_SETUPS = ['auto', 'choir-piano', 'choir-acappella', 'single-part', 'piano-solo'];
const SF_VALID_KEY_MODES = ['auto', 'single', 'changes'];
const SF_VALID_METER_MODES = ['auto', 'single', 'changes'];
const SF_VALID_PICKUP_MODES = ['auto', 'pickup', 'full'];
const SF_VALID_OTHER_LINES = ['auto', 'none', 'instrument', 'percussion', 'both'];
const SF_VALID_PICKUP_QS = [0.5, 1, 1.5, 2, 3];
const SF_VALID_TIME_SIGS = ['2/4', '3/4', '4/4', '5/4', '6/4', '2/2', '3/2', '3/8', '6/8', '9/8', '12/8'];

function sfDefaultScanHints() {
  return {
    setup: 'auto',
    voiceCount: null,
    keyMode: 'auto',
    keyFifths: null,
    meterMode: 'auto',
    timeSig: null,
    pickupMode: 'auto',
    pickupQ: null,
    otherLines: 'auto'
  };
}

// A lone part or a piano piece has no line that could be mistaken for the singers.
function sfAsksOtherLines(setup) {
  return setup !== 'single-part' && setup !== 'piano-solo';
}

function sfNormalizeScanHints(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const setup = SF_VALID_SETUPS.includes(src.setup) ? src.setup : 'auto';
  let voiceCount = null;
  if (src.voiceCount !== null && src.voiceCount !== undefined && src.voiceCount !== '') {
    const n = Number(src.voiceCount);
    if (Number.isInteger(n) && n >= 1 && n <= 8) voiceCount = n;
  }
  let keyMode = SF_VALID_KEY_MODES.includes(src.keyMode) ? src.keyMode : 'auto';
  let keyFifths = null;
  if (keyMode !== 'changes' && src.keyFifths !== null && src.keyFifths !== undefined && src.keyFifths !== '' && src.keyFifths !== 'auto') {
    const f = Number(src.keyFifths);
    if (Number.isInteger(f) && f >= -7 && f <= 7) {
      keyFifths = f;
      if (keyMode === 'auto') keyMode = 'single';
    }
  }
  let meterMode = SF_VALID_METER_MODES.includes(src.meterMode) ? src.meterMode : 'auto';
  let timeSig = null;
  if (meterMode !== 'changes' && src.timeSig !== null && src.timeSig !== undefined && src.timeSig !== '' && src.timeSig !== 'auto') {
    const ts = String(src.timeSig).trim();
    if (SF_VALID_TIME_SIGS.includes(ts)) {
      timeSig = ts;
      if (meterMode === 'auto') meterMode = 'single';
    }
  }
  const pickupMode = SF_VALID_PICKUP_MODES.includes(src.pickupMode) ? src.pickupMode : 'auto';
  let pickupQ = null;
  if (pickupMode === 'pickup' && src.pickupQ !== null && src.pickupQ !== undefined && src.pickupQ !== '') {
    const q = Number(src.pickupQ);
    if (SF_VALID_PICKUP_QS.includes(q)) pickupQ = q;
  }
  const otherLines = sfAsksOtherLines(setup) && SF_VALID_OTHER_LINES.includes(src.otherLines) ? src.otherLines : 'auto';
  return { setup, voiceCount, keyMode, keyFifths, meterMode, timeSig, pickupMode, pickupQ, otherLines };
}

function sfHasCustomHints(hints) {
  const norm = sfNormalizeScanHints(hints);
  return norm.setup !== 'auto' ||
    norm.voiceCount !== null ||
    norm.keyMode !== 'auto' ||
    norm.keyFifths !== null ||
    norm.meterMode !== 'auto' ||
    norm.timeSig !== null ||
    norm.pickupMode !== 'auto' ||
    norm.pickupQ !== null ||
    norm.otherLines !== 'auto';
}

function sfAllPages(totalPages) {
  const total = Math.max(0, Math.floor(Number(totalPages) || 0));
  const out = [];
  for (let i = 1; i <= total; i++) out.push(i);
  return out;
}

function sfClampPage(n, total) {
  return Math.max(1, Math.min(total, n));
}

function sfParsePageRange(str, totalPages) {
  const total = Math.max(0, Math.floor(Number(totalPages) || 0));
  if (total === 0) return [];
  const raw = str == null ? '' : String(str).trim();
  if (!raw || /^all$/i.test(raw)) return sfAllPages(total);

  const picked = new Set();
  const tokens = raw.split(/[,;]+/);
  for (const tok of tokens) {
    const t = tok.trim();
    if (!t) continue;
    const rangeMatch = t.match(/^(\d+)\s*[-–—]\s*(\d+)$/);
    if (rangeMatch) {
      const a = Number(rangeMatch[1]);
      const b = Number(rangeMatch[2]);
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      const lo = sfClampPage(Math.min(a, b), total);
      const hi = sfClampPage(Math.max(a, b), total);
      for (let p = lo; p <= hi; p++) picked.add(p);
      continue;
    }
    const singleMatch = t.match(/^(\d+)$/);
    if (singleMatch) {
      const n = Number(singleMatch[1]);
      if (!Number.isFinite(n)) continue;
      picked.add(sfClampPage(n, total));
    }
  }
  return Array.from(picked).sort((a, b) => a - b);
}

function sfFormatPageRange(pages, totalPages) {
  const total = Math.max(0, Math.floor(Number(totalPages) || 0));
  if (!Array.isArray(pages) || !pages.length) return '';
  const unique = new Set();
  for (const raw of pages) {
    const n = Math.floor(Number(raw));
    if (!Number.isFinite(n) || n < 1) continue;
    if (total > 0 && n > total) continue;
    unique.add(n);
  }
  const sorted = Array.from(unique).sort((a, b) => a - b);
  if (!sorted.length) return '';
  if (total > 0 && sorted.length === total) return 'All';

  const parts = [];
  let start = sorted[0];
  let end = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    const p = sorted[i];
    if (p === end + 1) {
      end = p;
    } else {
      parts.push(start === end ? String(start) : `${start}\u2013${end}`);
      start = p;
      end = p;
    }
  }
  parts.push(start === end ? String(start) : `${start}\u2013${end}`);
  return parts.join(', ');
}

function sfDefaultEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function sfRenderPreflightScreen(host, ctx) {
  if (!host || !ctx) return { dispose() {} };
  const hEsc = typeof ctx.hEsc === 'function' ? ctx.hEsc : sfDefaultEsc;
  const iconHtml = typeof ctx.iconHtml === 'function' ? ctx.iconHtml : () => '';
  const pdfDoc = ctx.pdfDoc || null;
  const totalPages = Math.max(0, Math.floor(Number(ctx.totalPages) || 0));
  const isMultiPdf = !!(pdfDoc && totalPages > 1);
  const allowFullMode = ctx.allowFullMode !== false;
  const instrumentList = Array.isArray(ctx.instrumentList) ? ctx.instrumentList : [];

  const fileName = (ctx.file && ctx.file.name) ? ctx.file.name : 'Selected score';
  const fileMeta = isMultiPdf
    ? `${totalPages} pages`
    : (pdfDoc ? '1 page' : 'Image');

  let selectedSet = new Set(
    isMultiPdf
      ? (Array.isArray(ctx.selectedPages) ? ctx.selectedPages.filter(p => p >= 1 && p <= totalPages) : sfAllPages(totalPages))
      : []
  );
  const scanMode = 'notes-only';
  let hints = sfNormalizeScanHints(ctx.hints);
  let instrument = ctx.instrument || 'auto';
  let title = ctx.title || '';

  const getSortedPages = () => Array.from(selectedSet).sort((a, b) => a - b);

  const emitChange = () => {
    if (typeof ctx.onChange === 'function') {
      ctx.onChange({
        selectedPages: getSortedPages(),
        scanMode,
        hints: sfNormalizeScanHints(hints),
        instrument,
        title
      });
    }
  };

  const primaryLabel = () => {
    if (!isMultiPdf) return 'Scan score';
    const n = selectedSet.size;
    if (n === 0) return 'Select at least 1 page';
    return n === 1 ? 'Scan 1 page' : `Scan ${n} pages`;
  };

  const setupOptions = [
    ['auto', 'Auto'],
    ['choir-piano', 'Choir + Piano'],
    ['choir-acappella', 'Choir (no piano)'],
    ['single-part', 'Single part'],
    ['piano-solo', 'Piano solo']
  ];
  const otherLineOptions = [
    ['none', 'None'],
    ['instrument', 'Instrument'],
    ['percussion', 'Body percussion'],
    ['both', 'Both'],
    ['auto', 'Not sure']
  ];
  const keyOptions = [
    ['auto', 'Auto'],
    ['single', 'One key'],
    ['changes', 'Changes key']
  ];
  const keySigOptions = [
    ['', 'Auto'],
    ['0', '0 (C / Am)'],
    ['1', '1♯ (G / Em)'],
    ['2', '2♯ (D / Bm)'],
    ['3', '3♯ (A / F♯m)'],
    ['4', '4♯ (E / C♯m)'],
    ['5', '5♯ (B / G♯m)'],
    ['6', '6♯ (F♯ / D♯m)'],
    ['7', '7♯ (C♯ / A♯m)'],
    ['-1', '1♭ (F / Dm)'],
    ['-2', '2♭ (B♭ / Gm)'],
    ['-3', '3♭ (E♭ / Cm)'],
    ['-4', '4♭ (A♭ / Fm)'],
    ['-5', '5♭ (D♭ / B♭m)'],
    ['-6', '6♭ (G♭ / E♭m)'],
    ['-7', '7♭ (C♭ / A♭m)']
  ];
  const meterOptions = [
    ['auto', 'Auto'],
    ['single', 'One meter'],
    ['changes', 'Changes meter']
  ];
  const timeSigOptions = [
    ['', 'Auto'],
    ['4/4', '4/4 (Common)'],
    ['3/4', '3/4'],
    ['2/4', '2/4'],
    ['2/2', '2/2 (Cut time)'],
    ['6/8', '6/8'],
    ['3/8', '3/8'],
    ['9/8', '9/8'],
    ['12/8', '12/8'],
    ['3/2', '3/2'],
    ['5/4', '5/4'],
    ['6/4', '6/4']
  ];
  const pickupOptions = [
    ['auto', 'Auto'],
    ['pickup', 'Pickup bar first'],
    ['full', 'Full bar first']
  ];
  const pickupLengthOptions = [
    ['', 'Auto'],
    ['0.5', 'Eighth'],
    ['1', 'Quarter'],
    ['1.5', 'Dotted quarter'],
    ['2', 'Half'],
    ['3', 'Dotted half']
  ];
  const voiceOptions = [
    ['', 'Auto'],
    ['1', '1'],
    ['2', '2'],
    ['3', '3'],
    ['4', '4'],
    ['5', '5'],
    ['6', '6']
  ];

  const instOptsHtml = instrumentList.map(([k, label]) =>
    `<option value="${hEsc(k)}" ${instrument === k ? 'selected' : ''}>${hEsc(label)}</option>`
  ).join('');

  const pageRangeVal = isMultiPdf ? sfFormatPageRange(getSortedPages(), totalPages) : '';
  let previewPage = getSortedPages()[0] || 1;
  let previewZoom = 1;
  const previewHtml = pdfDoc ? `
    <section class="sf-pf-preview" aria-label="Original PDF preview">
      <div class="sf-pf-preview-bar">
        <button type="button" class="sf-btn" id="sf-pf-prev" aria-label="Previous PDF page">‹</button>
        <span id="sf-pf-preview-page" aria-live="polite"></span>
        <button type="button" class="sf-btn" id="sf-pf-next" aria-label="Next PDF page">›</button>
        <button type="button" class="sf-btn" id="sf-pf-zoom-out" aria-label="Zoom out of PDF">−</button>
        <button type="button" class="sf-btn" id="sf-pf-zoom-in" aria-label="Zoom in on PDF">+</button>
      </div>
      <div class="sf-pf-preview-view" id="sf-pf-preview-view" tabindex="0" aria-label="Scroll PDF preview"></div>
    </section>` : '';

  const pagesSectionHtml = isMultiPdf ? `
    <div class="sf-pf-section">
      <div class="sf-pf-sec-head">
        <span class="sf-pf-sec-title">Pages to scan</span>
        <span class="sf-pf-count" id="sf-pf-count">${selectedSet.size} of ${totalPages} selected</span>
      </div>
      <div class="sf-pf-quiet">Only select pages with music — skip covers, blank pages, and text-only pages.</div>
      <div class="sf-pg-controls">
        <button type="button" class="sf-btn" id="sf-pg-all">Select all</button>
        <label class="sf-pg-range-wrap">
          <span class="sf-pg-range-lbl">Range</span>
          <input type="text" class="sf-pg-range-in" id="sf-pg-range" value="${hEsc(pageRangeVal)}" placeholder="e.g. 2-11" aria-label="Page range">
        </label>
      </div>
      <div class="sf-pg-grid" role="group" aria-label="Include PDF pages">
        ${sfAllPages(totalPages).map(p => `
          <div class="sf-pg-choice">
            <input type="checkbox" data-sf-page="${p}" aria-label="Scan page ${p}" ${selectedSet.has(p) ? 'checked' : ''}>
            <button type="button" class="sf-btn" data-sf-preview-page="${p}" aria-label="Preview page ${p}">Page ${p}</button>
          </div>`).join('')}
      </div>
    </div>
  ` : '';

  const showInstField = hints.setup === 'auto' || hints.setup === 'single-part';
  const showVoiceRow = hints.setup === 'choir-piano' || hints.setup === 'choir-acappella';
  const showPickupLenRow = hints.pickupMode === 'pickup';

  host.innerHTML = `<div class="sf-root">
    <div class="sf-center">
      <div class="sf-card sf-preflight-card ${pdfDoc ? 'has-pdf' : ''}">
        <div class="sf-pf-head">
          <div class="sf-pf-file">
            <h2>Before we scan</h2>
            <div class="sf-pf-meta">
              <span class="sf-pf-fname" title="${hEsc(fileName)}">${iconHtml('file', '')}<span>${hEsc(fileName)}</span></span>
              <span class="sf-pf-sep">·</span>
              <span class="sf-pf-pages-lbl">${hEsc(fileMeta)}</span>
            </div>
          </div>
          <button type="button" class="sf-btn" id="sf-pf-cancel">Choose another file</button>
        </div>

        ${previewHtml}
        <div class="sf-pf-options">
        ${pagesSectionHtml}

        <div class="sf-pf-section sf-hint-section">
          <div class="sf-pf-sec-head">
            <span class="sf-pf-sec-title">Quick hints</span>
            <span class="sf-pf-quiet">Optional — leave on Auto if unsure</span>
          </div>

          <div class="sf-hint-row">
            <span class="sf-hint-lbl">Score setup</span>
            <div class="sf-hint-pills" role="group" aria-label="Score setup">
              ${setupOptions.map(([val, lbl]) =>
                `<button type="button" class="sf-hint-pill ${hints.setup === val ? 'on' : ''}" data-sf-hint-setup="${val}" aria-pressed="${hints.setup === val}">${hEsc(lbl)}</button>`
              ).join('')}
            </div>
          </div>

          <div class="sf-hint-row sf-hint-subrow" id="sf-hint-voices-row" ${showVoiceRow ? '' : 'hidden'}>
            <span class="sf-hint-lbl">Choir staves</span>
            <div class="sf-hint-pills" role="group" aria-label="Number of choir staves">
              ${voiceOptions.map(([val, lbl]) => {
                const isOn = (val === '' && hints.voiceCount === null) || (val !== '' && String(hints.voiceCount) === val);
                return `<button type="button" class="sf-hint-pill ${isOn ? 'on' : ''}" data-sf-hint-voices="${val}" aria-pressed="${isOn}">${hEsc(lbl)}</button>`;
              }).join('')}
              <span class="sf-pf-quiet">Use the page with the most singing staves</span>
            </div>
          </div>

          <div class="sf-hint-row" id="sf-hint-lines-row" ${sfAsksOtherLines(hints.setup) ? '' : 'hidden'}>
            <span class="sf-hint-lbl">Other lines</span>
            <div class="sf-hint-pills" role="group" aria-label="Other lines besides singers and piano?">
              ${otherLineOptions.map(([val, lbl]) =>
                `<button type="button" class="sf-hint-pill ${hints.otherLines === val ? 'on' : ''}" data-sf-hint-lines="${val}" aria-pressed="${hints.otherLines === val}">${hEsc(lbl)}</button>`
              ).join('')}
              <span class="sf-pf-quiet">Any lines besides singers and piano?</span>
            </div>
          </div>

          <div class="sf-hint-row">
            <span class="sf-hint-lbl">Key</span>
            <div class="sf-hint-pills" role="group" aria-label="Key signature">
              ${keyOptions.map(([val, lbl]) =>
                `<button type="button" class="sf-hint-pill ${hints.keyMode === val ? 'on' : ''}" data-sf-hint-key="${val}" aria-pressed="${hints.keyMode === val}">${hEsc(lbl)}</button>`
              ).join('')}
              <select class="sf-hint-select" id="sf-hint-key-sig" aria-label="Specific key signature" ${hints.keyMode === 'changes' ? 'hidden' : ''}>
                ${keySigOptions.map(([val, lbl]) => {
                  const sel = (val === '' && hints.keyFifths === null) || (val !== '' && String(hints.keyFifths) === val);
                  return `<option value="${val}" ${sel ? 'selected' : ''}>${hEsc(lbl)}</option>`;
                }).join('')}
              </select>
            </div>
          </div>

          <div class="sf-hint-row">
            <span class="sf-hint-lbl">Meter</span>
            <div class="sf-hint-pills" role="group" aria-label="Time signature">
              ${meterOptions.map(([val, lbl]) =>
                `<button type="button" class="sf-hint-pill ${hints.meterMode === val ? 'on' : ''}" data-sf-hint-meter="${val}" aria-pressed="${hints.meterMode === val}">${hEsc(lbl)}</button>`
              ).join('')}
              <select class="sf-hint-select" id="sf-hint-time-sig" aria-label="Specific time signature" ${hints.meterMode === 'changes' ? 'hidden' : ''}>
                ${timeSigOptions.map(([val, lbl]) => {
                  const sel = (val === '' && hints.timeSig === null) || (val !== '' && hints.timeSig === val);
                  return `<option value="${val}" ${sel ? 'selected' : ''}>${hEsc(lbl)}</option>`;
                }).join('')}
              </select>
            </div>
          </div>

          <div class="sf-hint-row">
            <span class="sf-hint-lbl">First bar</span>
            <div class="sf-hint-pills" role="group" aria-label="First bar">
              ${pickupOptions.map(([val, lbl]) =>
                `<button type="button" class="sf-hint-pill ${hints.pickupMode === val ? 'on' : ''}" data-sf-hint-pickup="${val}" aria-pressed="${hints.pickupMode === val}">${hEsc(lbl)}</button>`
              ).join('')}
            </div>
          </div>

          <div class="sf-hint-row sf-hint-subrow" id="sf-hint-pickup-len-row" ${showPickupLenRow ? '' : 'hidden'}>
            <span class="sf-hint-lbl">Pickup length</span>
            <div class="sf-hint-pills" role="group" aria-label="Pickup length">
              ${pickupLengthOptions.map(([val, lbl]) => {
                const isOn = (val === '' && hints.pickupQ === null) || (val !== '' && String(hints.pickupQ) === val);
                return `<button type="button" class="sf-hint-pill ${isOn ? 'on' : ''}" data-sf-hint-pickup-q="${val}" aria-pressed="${isOn}">${hEsc(lbl)}</button>`;
              }).join('')}
            </div>
          </div>
        </div>

        <div class="sf-form-row">
          <label class="sf-field">
            <span>Piece title (optional)</span>
            <input type="text" id="sf-pf-title" placeholder="e.g. Stars &amp; Stripes — Trumpet 1" value="${hEsc(title)}">
          </label>
          <label class="sf-field" id="sf-pf-inst-wrap" ${showInstField ? '' : 'hidden'}>
            <span>Instrument (for range check)</span>
            <select id="sf-pf-inst">${instOptsHtml}</select>
          </label>
        </div>

        <div class="sf-pf-actions">
          <span class="sf-pf-warn" id="sf-pf-warn" ${(!isMultiPdf || selectedSet.size > 0) ? 'hidden' : ''}>Select at least 1 page</span>
          <button type="button" class="sf-btn primary sf-pf-start" id="sf-pf-start" ${(isMultiPdf && selectedSet.size === 0) ? 'disabled' : ''}>
            ${iconHtml('scan', '')}<span id="sf-pf-start-lbl">${hEsc(primaryLabel())}</span>
          </button>
        </div>
        </div>
      </div>
    </div>
  </div>`;

  let disposed = false;
  let previewTask = null;
  let previewObserver = null;
  const dispose = () => {
    disposed = true;
    previewObserver?.disconnect();
    previewTask?.cancel();
  };

  function syncSelectionUI(updateRangeInput) {
    if (!isMultiPdf) return;
    const countEl = host.querySelector('#sf-pf-count');
    if (countEl) countEl.textContent = `${selectedSet.size} of ${totalPages} selected`;
    if (updateRangeInput) {
      const rangeIn = host.querySelector('#sf-pg-range');
      if (rangeIn) rangeIn.value = sfFormatPageRange(getSortedPages(), totalPages);
    }
    host.querySelectorAll('[data-sf-page]').forEach(input => {
      input.checked = selectedSet.has(Number(input.dataset.sfPage));
    });
    const startBtn = host.querySelector('#sf-pf-start');
    const startLbl = host.querySelector('#sf-pf-start-lbl');
    const warnEl = host.querySelector('#sf-pf-warn');
    if (startBtn) startBtn.disabled = selectedSet.size === 0;
    if (startLbl) startLbl.textContent = primaryLabel();
    if (warnEl) warnEl.hidden = selectedSet.size > 0;
  }

  function syncHintUI() {
    host.querySelectorAll('[data-sf-hint-setup]').forEach((b) => {
      const on = b.dataset.sfHintSetup === hints.setup;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    host.querySelectorAll('[data-sf-hint-voices]').forEach((b) => {
      const v = b.dataset.sfHintVoices;
      const on = (v === '' && hints.voiceCount === null) || (v !== '' && String(hints.voiceCount) === v);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    host.querySelectorAll('[data-sf-hint-lines]').forEach((b) => {
      const on = b.dataset.sfHintLines === hints.otherLines;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const linesRow = host.querySelector('#sf-hint-lines-row');
    if (linesRow) linesRow.hidden = !sfAsksOtherLines(hints.setup);
    host.querySelectorAll('[data-sf-hint-key]').forEach((b) => {
      const on = b.dataset.sfHintKey === hints.keyMode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const keySigSel = host.querySelector('#sf-hint-key-sig');
    if (keySigSel) {
      keySigSel.hidden = hints.keyMode === 'changes';
      keySigSel.value = hints.keyFifths === null ? '' : String(hints.keyFifths);
      keySigSel.classList.toggle('on', hints.keyFifths !== null);
    }
    host.querySelectorAll('[data-sf-hint-meter]').forEach((b) => {
      const on = b.dataset.sfHintMeter === hints.meterMode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const timeSigSel = host.querySelector('#sf-hint-time-sig');
    if (timeSigSel) {
      timeSigSel.hidden = hints.meterMode === 'changes';
      timeSigSel.value = hints.timeSig || '';
      timeSigSel.classList.toggle('on', hints.timeSig !== null);
    }
    host.querySelectorAll('[data-sf-hint-pickup]').forEach((b) => {
      const on = b.dataset.sfHintPickup === hints.pickupMode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    host.querySelectorAll('[data-sf-hint-pickup-q]').forEach((b) => {
      const v = b.dataset.sfHintPickupQ;
      const on = (v === '' && hints.pickupQ === null) || (v !== '' && String(hints.pickupQ) === v);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const voicesRow = host.querySelector('#sf-hint-voices-row');
    if (voicesRow) voicesRow.hidden = hints.setup !== 'choir-piano' && hints.setup !== 'choir-acappella';
    const pickupLenRow = host.querySelector('#sf-hint-pickup-len-row');
    if (pickupLenRow) pickupLenRow.hidden = hints.pickupMode !== 'pickup';
    const instWrap = host.querySelector('#sf-pf-inst-wrap');
    if (instWrap) instWrap.hidden = !(hints.setup === 'auto' || hints.setup === 'single-part');
  }

  // Event wiring
  const cancelBtn = host.querySelector('#sf-pf-cancel');
  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      dispose();
      if (typeof ctx.onCancel === 'function') ctx.onCancel();
    });
  }

  if (isMultiPdf) {
    const allBtn = host.querySelector('#sf-pg-all');
    if (allBtn) {
      allBtn.addEventListener('click', () => {
        selectedSet = new Set(sfAllPages(totalPages));
        syncSelectionUI(true);
        emitChange();
      });
    }
    const rangeIn = host.querySelector('#sf-pg-range');
    if (rangeIn) {
      rangeIn.addEventListener('input', () => {
        const val = rangeIn.value.trim();
        if (!val) {
          selectedSet = new Set();
          syncSelectionUI(false);
          emitChange();
          return;
        }
        if (/^(all|\d[\d\s,;\-–—]*)$/i.test(val)) {
          selectedSet = new Set(sfParsePageRange(val, totalPages));
          syncSelectionUI(false);
          emitChange();
        }
      });
      rangeIn.addEventListener('change', () => {
        const val = rangeIn.value.trim();
        selectedSet = new Set(sfParsePageRange(val, totalPages));
        syncSelectionUI(true);
        emitChange();
      });
    }
    host.querySelectorAll('[data-sf-page]').forEach(input => {
      input.addEventListener('change', () => {
        const p = Number(input.dataset.sfPage);
        if (input.checked) selectedSet.add(p);
        else selectedSet.delete(p);
        syncSelectionUI(true);
        emitChange();
      });
    });
    syncSelectionUI(false);
  }

  host.querySelectorAll('[data-sf-hint-setup]').forEach((btn) => {
    btn.addEventListener('click', () => {
      hints.setup = btn.dataset.sfHintSetup || 'auto';
      if (hints.setup !== 'choir-piano' && hints.setup !== 'choir-acappella') hints.voiceCount = null;
      if (!sfAsksOtherLines(hints.setup)) hints.otherLines = 'auto';
      syncHintUI();
      emitChange();
    });
  });

  host.querySelectorAll('[data-sf-hint-voices]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const v = btn.dataset.sfHintVoices;
      hints.voiceCount = v ? Number(v) : null;
      syncHintUI();
      emitChange();
    });
  });

  host.querySelectorAll('[data-sf-hint-lines]').forEach((btn) => {
    btn.addEventListener('click', () => {
      hints.otherLines = btn.dataset.sfHintLines || 'auto';
      syncHintUI();
      emitChange();
    });
  });

  host.querySelectorAll('[data-sf-hint-key]').forEach((btn) => {
    btn.addEventListener('click', () => {
      hints.keyMode = btn.dataset.sfHintKey || 'auto';
      if (hints.keyMode !== 'single') hints.keyFifths = null;
      syncHintUI();
      emitChange();
    });
  });

  const keySigSelEl = host.querySelector('#sf-hint-key-sig');
  if (keySigSelEl) {
    keySigSelEl.addEventListener('change', () => {
      const v = keySigSelEl.value;
      if (v === '') {
        hints.keyFifths = null;
      } else {
        hints.keyFifths = Number(v);
        if (hints.keyMode === 'auto') hints.keyMode = 'single';
      }
      syncHintUI();
      emitChange();
    });
  }

  host.querySelectorAll('[data-sf-hint-meter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      hints.meterMode = btn.dataset.sfHintMeter || 'auto';
      if (hints.meterMode !== 'single') hints.timeSig = null;
      syncHintUI();
      emitChange();
    });
  });

  const timeSigSelEl = host.querySelector('#sf-hint-time-sig');
  if (timeSigSelEl) {
    timeSigSelEl.addEventListener('change', () => {
      const v = timeSigSelEl.value;
      if (!v) {
        hints.timeSig = null;
      } else {
        hints.timeSig = v;
        if (hints.meterMode === 'auto') hints.meterMode = 'single';
      }
      syncHintUI();
      emitChange();
    });
  }

  host.querySelectorAll('[data-sf-hint-pickup]').forEach((btn) => {
    btn.addEventListener('click', () => {
      hints.pickupMode = btn.dataset.sfHintPickup || 'auto';
      if (hints.pickupMode !== 'pickup') hints.pickupQ = null;
      syncHintUI();
      emitChange();
    });
  });

  host.querySelectorAll('[data-sf-hint-pickup-q]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const v = btn.dataset.sfHintPickupQ;
      hints.pickupQ = v ? Number(v) : null;
      syncHintUI();
      emitChange();
    });
  });

  const titleIn = host.querySelector('#sf-pf-title');
  if (titleIn) {
    titleIn.addEventListener('input', () => {
      title = titleIn.value;
      emitChange();
    });
  }

  const instIn = host.querySelector('#sf-pf-inst');
  if (instIn) {
    instIn.addEventListener('change', () => {
      instrument = instIn.value;
      emitChange();
    });
  }

  const startBtn = host.querySelector('#sf-pf-start');
  if (startBtn) {
    startBtn.addEventListener('click', () => {
      if (isMultiPdf && selectedSet.size === 0) return;
      dispose();
      if (typeof ctx.onStart === 'function') {
        ctx.onStart({
          selectedPages: getSortedPages(),
          scanMode,
          hints: sfNormalizeScanHints(hints),
          instrument,
          title
        });
      }
    });
  }

  if (pdfDoc) {
    const view = host.querySelector('#sf-pf-preview-view');
    const pageLabel = host.querySelector('#sf-pf-preview-page');
    const prev = host.querySelector('#sf-pf-prev');
    const next = host.querySelector('#sf-pf-next');
    const zoomOut = host.querySelector('#sf-pf-zoom-out');
    const zoomIn = host.querySelector('#sf-pf-zoom-in');
    const pageButtons = [...host.querySelectorAll('[data-sf-preview-page]')];
    let renderId = 0;
    let lastWidth = 0;

    const renderPreview = async () => {
      const id = ++renderId;
      const pageNum = previewPage;
      const current = () => !disposed && id === renderId && view.isConnected;
      previewTask?.cancel();
      pageLabel.textContent = `Page ${pageNum} / ${totalPages}`;
      prev.disabled = pageNum <= 1;
      next.disabled = pageNum >= totalPages;
      zoomOut.disabled = previewZoom <= 1;
      zoomIn.disabled = previewZoom >= 3;
      for (const btn of pageButtons) {
        btn.setAttribute('aria-current', Number(btn.dataset.sfPreviewPage) === pageNum ? 'page' : 'false');
      }
      view.setAttribute('aria-busy', 'true');
      view.querySelector('canvas')?.setAttribute('aria-hidden', 'true');
      view.classList.add('is-loading');
      try {
        const page = await pdfDoc.getPage(pageNum);
        if (!current()) return;
        const baseVp = page.getViewport({ scale: 1 });
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        lastWidth = view.clientWidth;
        const scale = Math.max(1, lastWidth - 12) * previewZoom / baseVp.width;
        const vp = page.getViewport({ scale: scale * dpr });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(vp.width));
        canvas.height = Math.max(1, Math.round(vp.height));
        canvas.style.width = Math.round(vp.width / dpr) + 'px';
        canvas.style.height = Math.round(vp.height / dpr) + 'px';
        previewTask = page.render({ canvasContext: canvas.getContext('2d'), viewport: vp });
        await previewTask.promise;
        if (!current()) return;
        canvas.dataset.sfPdfPage = String(pageNum);
        view.replaceChildren(canvas);
      } catch {
        if (current()) view.textContent = 'Could not open this PDF page.';
      } finally {
        if (current()) {
          view.removeAttribute('aria-busy');
          view.classList.remove('is-loading');
          previewTask = null;
        }
      }
    };
    const go = page => {
      previewPage = sfClampPage(page, totalPages);
      view.scrollTo(0, 0);
      renderPreview();
    };
    prev.addEventListener('click', () => go(previewPage - 1));
    next.addEventListener('click', () => go(previewPage + 1));
    for (const btn of pageButtons) btn.addEventListener('click', () => go(Number(btn.dataset.sfPreviewPage)));
    zoomOut.addEventListener('click', () => {
      previewZoom = Math.max(1, previewZoom - 0.5);
      renderPreview();
    });
    zoomIn.addEventListener('click', () => {
      previewZoom = Math.min(3, previewZoom + 0.5);
      renderPreview();
    });
    lastWidth = view.clientWidth;
    if (typeof ResizeObserver === 'function') {
      previewObserver = new ResizeObserver(() => {
        if (!disposed && view.clientWidth !== lastWidth) {
          lastWidth = view.clientWidth;
          renderPreview();
        }
      });
      previewObserver.observe(view);
    }
    renderPreview();
  }

  return { dispose };
}

function sfGetMeasureTimeLabel(pageModel, measureIndex) {
  if (typeof sfGetEffectiveTimeSig === 'function') {
    const eff = sfGetEffectiveTimeSig(pageModel, measureIndex);
    if (eff && eff.beats && eff.beatType) return eff.beats + '/' + eff.beatType;
  }
  const m = pageModel && pageModel.parts && pageModel.parts[0] &&
    pageModel.parts[0].measures && pageModel.parts[0].measures[measureIndex];
  if (m && m.time && m.time.beats && m.time.beatType) {
    return m.time.beats + '/' + m.time.beatType;
  }
  return '4/4';
}

function sfBuildMiniPreviewXml(pageModel, measureIndices, keepHeading = false) {
  if (!pageModel || !Array.isArray(pageModel.parts) || !pageModel.parts.length) return '';
  if (typeof sfExportMusicXml !== 'function') return '';
  if (!Array.isArray(measureIndices) || !measureIndices.length) return '';

  let maxMeasures = 0;
  for (const p of pageModel.parts) {
    if (p && Array.isArray(p.measures) && p.measures.length > maxMeasures) {
      maxMeasures = p.measures.length;
    }
  }
  if (maxMeasures === 0) return '';

  const validSet = new Set();
  for (const raw of measureIndices) {
    const n = Math.floor(Number(raw));
    if (Number.isInteger(n) && n >= 0 && n < maxMeasures) validSet.add(n);
  }
  const sorted = Array.from(validSet).sort((a, b) => a - b);
  if (!sorted.length) return '';

  const cloned = typeof sfCloneModel === 'function'
    ? sfCloneModel(pageModel)
    : JSON.parse(JSON.stringify(pageModel));

  const stripPrintBreaks = (entry) => {
    if (!entry || entry.kind !== 'other') return entry;
    if (entry.tag === 'print' || (entry.rawXml && /^<print[\s/>]/i.test(entry.rawXml.trim()))) {
      const cleaned = String(entry.rawXml || '')
        .replace(/\s+new-system="[^"]*"/gi, '')
        .replace(/\s+new-page="[^"]*"/gi, '');
      if (/<print\s*\/>/i.test(cleaned.trim()) || /<print\s*>\s*<\/print>/i.test(cleaned.trim())) {
        return null;
      }
      return Object.assign({}, entry, { rawXml: cleaned });
    }
    return entry;
  };

  const parts = (cloned.parts || []).map((part) => {
    const srcMeasures = Array.isArray(part.measures) ? part.measures : [];
    const picked = [];
    for (let i = 0; i < sorted.length; i++) {
      const srcIdx = sorted[i];
      const srcM = srcMeasures[srcIdx];
      if (!srcM) continue;
      const m = srcM;
      const nextEntries = [];
      for (const e of (Array.isArray(m.entries) ? m.entries : [])) {
        if (i === 0 && e && e.isAttributesSlot) continue;
        const kept = stripPrintBreaks(e);
        if (kept) nextEntries.push(kept);
      }
      m.entries = nextEntries;
      if (i === 0) {
        m.hasDivisionsAttr = true;
        m.hasKeyAttr = true;
        m.hasTimeAttr = true;
        m.hasClefAttr = true;
        m.stavesAttr = (part.staves > 1 ? part.staves : null);
        if (!m.divisions || !Number.isFinite(m.divisions)) m.divisions = 4;
        if (!m.key) {
          for (let k = srcIdx - 1; k >= 0; k--) {
            if (srcMeasures[k] && srcMeasures[k].key) { m.key = srcMeasures[k].key; break; }
          }
          if (!m.key) m.key = { fifths: 0, mode: 'major', modeGiven: false };
        }
        if (!m.time) {
          for (let k = srcIdx - 1; k >= 0; k--) {
            if (srcMeasures[k] && srcMeasures[k].time) { m.time = srcMeasures[k].time; break; }
          }
          if (!m.time) m.time = { beats: 4, beatType: 4, symbol: null };
        }
        if (!Array.isArray(m.clefs) || !m.clefs.length) {
          for (let k = srcIdx - 1; k >= 0; k--) {
            if (srcMeasures[k] && Array.isArray(srcMeasures[k].clefs) && srcMeasures[k].clefs.length) {
              m.clefs = srcMeasures[k].clefs;
              break;
            }
          }
        }
        m.entries.unshift({ isAttributesSlot: true });
      }
      picked.push(m);
    }
    return Object.assign({}, part, { measures: picked });
  });

  const mini = Object.assign({}, cloned, {
    workTitle: keepHeading ? cloned.workTitle : '',
    composer: keepHeading ? cloned.composer : '',
    parts
  });
  return sfExportMusicXml(mini) || '';
}

function sfBuildPageQuickChecks(pageModel, flagReport, pageMeta) {
  const page = pageMeta && pageMeta.page != null ? Number(pageMeta.page) : 1;
  const items = [];
  const usedMeasures = new Set();

  // 1. Split measures (highest priority — single concrete Merge action)
  if (pageModel && typeof sfDetectSplitMeasures === 'function') {
    const splits = sfDetectSplitMeasures(pageModel) || [];
    for (const s of splits) {
      if (items.length >= 3) break;
      if (!s) continue;
      const miA = Number(s.firstMeasureIndex);
      const miB = Number(s.secondMeasureIndex);
      if (!Number.isInteger(miA) || !Number.isInteger(miB)) continue;
      if (usedMeasures.has(miA) || usedMeasures.has(miB)) continue;
      usedMeasures.add(miA);
      usedMeasures.add(miB);
      const mA = (s.measureNumbers && s.measureNumbers[0]) || String(miA + 1);
      const mB = (s.measureNumbers && s.measureNumbers[1]) || String(miB + 1);
      items.push({
        id: 'p' + page + '-split-' + miA + '-' + miB,
        page,
        localMeasureIndex: miA,
        measureNumber: String(mA),
        previewMeasures: [miA, miB],
        rule: 'split_measure',
        kind: 'split_measure',
        question: 'Page ' + page + ', bars ' + mA + '\u2013' + mB + ' look like one ' + s.beats + '/' + s.beatType + ' bar split into two.',
        detail: '',
        actions: [
          {
            id: 'merge',
            label: 'Merge into 1 bar',
            primary: true,
            verdict: 'apply_fix',
            fixOp: { op: 'merge_measures', localMeasureIndex: miA }
          },
          { id: 'keep', label: 'Keep as 2 bars', verdict: 'confirmed' },
          { id: 'defer', label: 'Fix later', verdict: 'defer' }
        ]
      });
    }
  }

  // 2. Meter suggestions (skip when user already locked a single meter or specific time sig)
  const lockedMeter = !!(pageMeta && pageMeta.hints && (pageMeta.hints.meterMode === 'single' || pageMeta.hints.timeSig));
  if (!lockedMeter && items.length < 3 && pageModel && typeof sfSuggestTimeSigChanges === 'function') {
    const suggs = sfSuggestTimeSigChanges(pageModel) || [];
    for (const ms of suggs) {
      if (items.length >= 3) break;
      if (!ms) continue;
      const mi = Number(ms.measureIndex);
      if (!Number.isInteger(mi) || usedMeasures.has(mi)) continue;
      usedMeasures.add(mi);
      const p0m = pageModel.parts && pageModel.parts[0] && pageModel.parts[0].measures && pageModel.parts[0].measures[mi];
      const mNum = (p0m && p0m.number != null) ? String(p0m.number) : String(mi + 1);
      const curTime = sfGetMeasureTimeLabel(pageModel, mi);
      items.push({
        id: 'p' + page + '-meter-' + mi,
        page,
        localMeasureIndex: mi,
        measureNumber: mNum,
        previewMeasures: [mi],
        rule: 'time_sig_change',
        kind: 'time_sig_change',
        question: 'Page ' + page + ', bar ' + mNum + ' adds up to ' + ms.beats + '/' + ms.beatType + ' instead of ' + curTime + '.',
        detail: '',
        actions: [
          {
            id: 'meter',
            label: 'Change bar to ' + ms.beats + '/' + ms.beatType,
            primary: true,
            verdict: 'apply_fix',
            fixOp: {
              op: 'set_meter',
              localMeasureIndex: mi,
              beats: ms.beats,
              beatType: ms.beatType,
              thisBarOnly: !!ms.thisBarOnly
            }
          },
          { id: 'flag', label: 'Keep ' + curTime + ' & flag', verdict: 'needs_fix' },
          { id: 'defer', label: 'Fix later', verdict: 'defer' }
        ]
      });
    }
  }

  // 3. Short/overfull bar or silent lower staff (high severity, non-advisory).
  // Always surface these BEFORE auto-adjusted tuplets so a missing/extra-beats
  // bar is never masked as a tuplet card or crowded out of the 3-card cap.
  const flagMeasures = (flagReport && Array.isArray(flagReport.measures)) ? flagReport.measures : [];
  const blockingFlagMeasures = new Set();
  const flagCandidates = [];
  for (const m of flagMeasures) {
    if (!m || !Array.isArray(m.findings)) continue;
    const mi = Number(m.measureIndex) || 0;
    const mNum = m.measureNumber != null ? String(m.measureNumber) : String(mi + 1);
    for (const f of m.findings) {
      if (!f || f.advisory || f.severity !== 'high') continue;
      if (f.rule !== 'silent_lower_staff' && f.rule !== 'duration_mismatch') continue;
      blockingFlagMeasures.add(mi);
      flagCandidates.push({
        localMeasureIndex: mi,
        measureNumber: mNum,
        rule: f.rule,
        priority: f.rule === 'silent_lower_staff' ? 0 : 1,
        message: String(f.message || '').replace(/\.+\s*$/, '')
      });
    }
  }
  if (items.length < 3) {
    flagCandidates.sort((a, b) => (a.priority - b.priority) || (a.localMeasureIndex - b.localMeasureIndex));
    for (const c of flagCandidates) {
      if (items.length >= 3) break;
      if (usedMeasures.has(c.localMeasureIndex)) continue;
      usedMeasures.add(c.localMeasureIndex);
      items.push({
        id: 'p' + page + '-f-' + c.localMeasureIndex + '-' + c.rule,
        page,
        localMeasureIndex: c.localMeasureIndex,
        measureNumber: c.measureNumber,
        previewMeasures: [c.localMeasureIndex],
        rule: c.rule,
        kind: 'flag',
        question: 'Page ' + page + ', bar ' + c.measureNumber + ': ' + c.message + '.',
        detail: '',
        actions: [
          { id: 'ok', label: 'Matches my score', verdict: 'confirmed' },
          { id: 'flag', label: 'Flag to fix after', primary: true, verdict: 'needs_fix' },
          { id: 'defer', label: 'Fix later', verdict: 'defer' }
        ]
      });
    }
  }

  // 4. Auto-adjusted tuplets (skip bars that still have high-severity beat/staff errors)
  if (items.length < 3) {
    const repairs = (pageModel && Array.isArray(pageModel.autoRepairs)) ? pageModel.autoRepairs : [];
    for (const r of repairs) {
      if (items.length >= 3) break;
      if (!r || String(r.kind || '') !== 'tuplet') continue;
      // autoRepairs carry the printed (global) measure number, which on
      // page 2+ is NOT the local index. Resolve against this page's actual
      // measures and skip anything that does not land on this page.
      const pageMeasures = (pageModel && pageModel.parts && pageModel.parts[0] && Array.isArray(pageModel.parts[0].measures))
        ? pageModel.parts[0].measures : null;
      let mi;
      if (pageMeasures && pageMeasures.length) {
        mi = r.measureNumber != null
          ? pageMeasures.findIndex(m => String(m && m.number) === String(r.measureNumber))
          : -1;
        if (mi < 0 && typeof r.measureIndex === 'number') mi = r.measureIndex;
        if (mi < 0 || mi >= pageMeasures.length) continue;
      } else {
        mi = typeof r.measureIndex === 'number'
          ? r.measureIndex
          : (r.measureNumber != null ? Math.max(0, (parseInt(r.measureNumber, 10) || 1) - 1) : 0);
      }
      if (usedMeasures.has(mi) || blockingFlagMeasures.has(mi)) continue;
      usedMeasures.add(mi);
      const mNum = r.measureNumber != null ? String(r.measureNumber) : String(mi + 1);
      const curTime = sfGetMeasureTimeLabel(pageModel, mi);
      let sawDuplet = false;
      let sawTriplet = false;
      let sawOther = false;
      for (const p of (pageModel && Array.isArray(pageModel.parts) ? pageModel.parts : [])) {
        const pm = p && Array.isArray(p.measures) ? p.measures[mi] : null;
        if (!pm || !Array.isArray(pm.entries)) continue;
        for (const en of pm.entries) {
          const tm = en && en.timeModification;
          if (!tm) continue;
          if (tm.actualNotes === 2 && tm.normalNotes === 3) sawDuplet = true;
          else if (tm.actualNotes === 3 && tm.normalNotes === 2) sawTriplet = true;
          else sawOther = true;
        }
      }
      const tupletType = (sawDuplet && !sawTriplet && !sawOther)
        ? 'duplet'
        : ((sawTriplet && !sawDuplet && !sawOther) ? 'triplet' : 'tuplet');
      items.push({
        id: 'p' + page + '-r-' + mi + '-tuplet',
        page,
        localMeasureIndex: mi,
        measureNumber: mNum,
        previewMeasures: [mi],
        rule: 'tuplet',
        tupletType,
        kind: 'auto_repair',
        question: 'Page ' + page + ', bar ' + mNum + ': Adjusted rhythm to tuplets so ' + curTime + ' adds up.',
        detail: r.detail ? String(r.detail) : '',
        actions: [
          { id: 'keep', label: 'Keep tuplets', primary: true, verdict: 'confirmed' },
          { id: 'flag', label: 'Flag to fix after', verdict: 'needs_fix' },
          { id: 'defer', label: 'Fix later', verdict: 'defer' }
        ]
      });
    }
  }

  return items.slice(0, 3);
}

function sfGroupSimilarQuickChecks(queue, answeredIds, activeItem, opts) {
  const answeredSet = answeredIds instanceof Set ? answeredIds : new Set(answeredIds || []);
  const skipKinds = new Set((opts && Array.isArray(opts.skipKinds)) ? opts.skipKinds : []);
  const remaining = (Array.isArray(queue) ? queue : []).filter(c => c && !answeredSet.has(c.id));
  if (!remaining.length) return null;

  if (!skipKinds.has('tuplet')) {
    const tupletItems = remaining.filter(c => c.rule === 'tuplet');
    if (tupletItems.length >= 2 && (!activeItem || activeItem.rule === 'tuplet' || tupletItems.length >= 3)) {
      const allDuplet = tupletItems.every(c => c.tupletType === 'duplet');
      const allTriplet = tupletItems.every(c => c.tupletType === 'triplet');
      const label = allDuplet
        ? 'duplets (2 against 3)'
        : (allTriplet ? 'triplets' : 'tuplets or triplets');
      return {
        groupKey: 'tuplet',
        kind: 'tuplet',
        label,
        count: tupletItems.length,
        items: tupletItems,
        supportsFuturePref: true
      };
    }
  }

  if (!activeItem) return null;
  if (activeItem.rule === 'split_measure') {
    const same = remaining.filter(c => c.rule === 'split_measure');
    if (same.length >= 2) {
      return { groupKey: 'split_measure', kind: 'split_measure', label: 'split bars', count: same.length, items: same };
    }
  } else if (activeItem.rule === 'time_sig_change') {
    const primaryOp = (activeItem.actions || []).find(a => a && a.primary && a.fixOp)?.fixOp;
    if (primaryOp && primaryOp.beats && primaryOp.beatType) {
      const same = remaining.filter(c => {
        if (c.rule !== 'time_sig_change') return false;
        const op = (c.actions || []).find(a => a && a.primary && a.fixOp)?.fixOp;
        return !!(op && op.beats === primaryOp.beats && op.beatType === primaryOp.beatType);
      });
      if (same.length >= 2) {
        return {
          groupKey: 'meter:' + primaryOp.beats + '/' + primaryOp.beatType,
          kind: 'time_sig_change',
          label: primaryOp.beats + '/' + primaryOp.beatType + ' bars',
          beats: primaryOp.beats,
          beatType: primaryOp.beatType,
          count: same.length,
          items: same
        };
      }
    }
  } else if (activeItem.rule === 'silent_lower_staff' || activeItem.rule === 'duration_mismatch') {
    const same = remaining.filter(c => c.rule === activeItem.rule);
    if (same.length >= 3) {
      return {
        groupKey: activeItem.rule,
        kind: activeItem.rule,
        label: activeItem.rule === 'silent_lower_staff' ? 'missing lower-staff bars' : 'uneven-beat bars',
        count: same.length,
        items: same,
        allowConfirm: false
      };
    }
  }
  return null;
}

function sfMapPartialDecisionsToGlobal(decisions, partialPages, totalModelMeasures) {
  if (!Array.isArray(decisions) || !Array.isArray(partialPages)) return [];
  const sorted = partialPages.slice().sort((a, b) => (Number(a && a.page) || 0) - (Number(b && b.page) || 0));
  const offsets = new Map();
  let running = 0;
  for (const p of sorted) {
    const pNum = Number(p && p.page);
    if (!Number.isFinite(pNum)) continue;
    if (!offsets.has(pNum)) offsets.set(pNum, running);
    running += Math.max(0, Number(p && p.measureCount) || 0);
  }
  const hasCap = typeof totalModelMeasures === 'number' && totalModelMeasures > 0;
  const out = [];
  for (const d of decisions) {
    if (!d) continue;
    const pNum = Number(d.page);
    if (!offsets.has(pNum)) continue;
    const pageOffset = offsets.get(pNum);
    const localIdx = Number(d.localMeasureIndex) || 0;
    const globalMeasureIndex = pageOffset + localIdx;
    if (globalMeasureIndex < 0) continue;
    if (hasCap && globalMeasureIndex >= totalModelMeasures) continue;
    const mapped = {
      globalMeasureIndex,
      verdict: d.verdict,
      question: d.question,
      page: pNum,
      localMeasureIndex: localIdx
    };
    if (d.rule) mapped.rule = String(d.rule);
    if (d.autoAccepted) mapped.autoAccepted = true;
    if (d.actionLabel) mapped.actionLabel = d.actionLabel;
    if (d.fixOp && typeof d.fixOp === 'object') {
      const fixLocal = d.fixOp.localMeasureIndex != null ? Number(d.fixOp.localMeasureIndex) : localIdx;
      const fixGlobal = pageOffset + fixLocal;
      if (fixGlobal >= 0 && (!hasCap || fixGlobal < totalModelMeasures)) {
        mapped.fixOp = Object.assign({}, d.fixOp, { globalMeasureIndex: fixGlobal });
      }
    }
    if (Array.isArray(d.fixOps) && d.fixOps.length) {
      mapped.fixOps = d.fixOps
        .filter(op => op && typeof op === 'object')
        .map(op => {
          const fixLocal = op.localMeasureIndex != null ? Number(op.localMeasureIndex) : localIdx;
          const fixGlobal = pageOffset + fixLocal;
          if (fixGlobal < 0 || (hasCap && fixGlobal >= totalModelMeasures)) return null;
          return Object.assign({}, op, { globalMeasureIndex: fixGlobal });
        })
        .filter(Boolean);
    }
    out.push(mapped);
  }
  return out;
}

function sfCanLiveDecisionConfirmMeasure(decision, flagMeasure) {
  if (!decision || decision.verdict !== 'confirmed') return false;
  const findings = ((flagMeasure && flagMeasure.findings) || []).filter(f => f && !f.advisory);
  if (!findings.length) return true;
  const hasDurationMismatch = findings.some(f => f.rule === 'duration_mismatch');
  // Never let piece-wide or batch auto-accept confirm a measure that still has any unresolved error.
  if (decision.autoAccepted) return false;
  // Never let a non-duration check (e.g. tuplets or split bars) silence a missing/extra-beats error.
  if (hasDurationMismatch && decision.rule !== 'duration_mismatch') return false;
  // Confirming a tuplet repair must not silence any remaining unresolved error on that bar.
  if (decision.rule === 'tuplet') return false;
  return true;
}

function sfSummarizePageForFeed(pageModel, flagReport, pageMeta) {
  const page = Number(pageMeta && pageMeta.page) || 1;
  const rawMetaParts = pageMeta && Array.isArray(pageMeta.parts) ? pageMeta.parts : [];
  const rawModelParts = (pageModel && Array.isArray(pageModel.parts))
    ? pageModel.parts.map(p => p && p.name)
    : [];
  const partNames = (rawMetaParts.length ? rawMetaParts : rawModelParts).filter(Boolean);
  const modelMaxBars = Math.max(
    ...(pageModel && Array.isArray(pageModel.parts)
      ? pageModel.parts.map(p => (p && Array.isArray(p.measures) ? p.measures.length : 0))
      : []),
    0
  );
  const barCount = Number(pageMeta && pageMeta.measureCount) || modelMaxBars;
  const summaryText = 'Page ' + page + ' read: ' + partNames.length + ' part' +
    (partNames.length === 1 ? '' : 's') +
    (partNames.length ? ' (' + partNames.join(', ') + ')' : '') +
    ' · ' + barCount + ' bar' + (barCount === 1 ? '' : 's');

  const autoFixNotes = [];
  const repairs = (pageModel && Array.isArray(pageModel.autoRepairs)) ? pageModel.autoRepairs : [];
  for (const r of repairs) {
    if (autoFixNotes.length >= 3) break;
    if (!r) continue;
    const kind = String(r.kind || '');
    const mi = typeof r.measureIndex === 'number'
      ? r.measureIndex
      : (r.measureNumber != null ? Math.max(0, (parseInt(r.measureNumber, 10) || 1) - 1) : 0);
    const mNum = r.measureNumber != null ? String(r.measureNumber) : String(mi + 1);
    let desc;
    if (kind === 'tuplet') desc = 'tuplets so the bar adds up';
    else if (kind.startsWith('key_signature')) desc = 'the key signature';
    else if (kind.startsWith('time_signature')) desc = 'the time signature';
    else desc = r.detail ? String(r.detail) : 'rhythm so the bar adds up';
    autoFixNotes.push('Page ' + page + ', bar ' + mNum + ': Auto-fixed ' + desc);
  }

  const unsureItems = [];
  const seenMi = new Set();

  if (pageModel && typeof sfDetectSplitMeasures === 'function') {
    const splits = sfDetectSplitMeasures(pageModel) || [];
    for (const s of splits) {
      if (unsureItems.length >= 4) break;
      if (!s || seenMi.has(s.firstMeasureIndex)) continue;
      seenMi.add(s.firstMeasureIndex);
      const mA = (s.measureNumbers && s.measureNumbers[0]) || String(s.firstMeasureIndex + 1);
      const mB = (s.measureNumbers && s.measureNumbers[1]) || String(s.secondMeasureIndex + 1);
      unsureItems.push({
        localMeasureIndex: s.firstMeasureIndex,
        measureNumber: String(mA),
        rule: 'split_measure',
        label: 'Bars ' + mA + '–' + mB + ' look like one ' + s.beats + '/' + s.beatType + ' bar split in two'
      });
    }
  }

  if (unsureItems.length < 4 && pageModel && typeof sfSuggestTimeSigChanges === 'function') {
    const suggs = sfSuggestTimeSigChanges(pageModel) || [];
    for (const ms of suggs) {
      if (unsureItems.length >= 4) break;
      if (!ms || seenMi.has(ms.measureIndex)) continue;
      const mi = ms.measureIndex;
      const mNum = (pageModel.parts && pageModel.parts[0] && pageModel.parts[0].measures && pageModel.parts[0].measures[mi] && pageModel.parts[0].measures[mi].number)
        ? String(pageModel.parts[0].measures[mi].number)
        : String(mi + 1);
      let curTime = '4/4';
      if (typeof sfGetEffectiveTimeSig === 'function') {
        const eff = sfGetEffectiveTimeSig(pageModel, mi);
        if (eff && eff.beats && eff.beatType) curTime = eff.beats + '/' + eff.beatType;
      } else {
        const tm = pageModel.parts && pageModel.parts[0] && pageModel.parts[0].measures && pageModel.parts[0].measures[mi] && pageModel.parts[0].measures[mi].time;
        if (tm && tm.beats && tm.beatType) curTime = tm.beats + '/' + tm.beatType;
      }
      seenMi.add(mi);
      unsureItems.push({
        localMeasureIndex: mi,
        measureNumber: mNum,
        rule: 'time_sig_change',
        label: 'Bar ' + mNum + ' adds up to ' + ms.beats + '/' + ms.beatType + ' instead of ' + curTime
      });
    }
  }

  if (unsureItems.length < 4) {
    const flagMeasures = (flagReport && Array.isArray(flagReport.measures)) ? flagReport.measures : [];
    const candidates = [];
    for (const m of flagMeasures) {
      if (!m || !Array.isArray(m.findings)) continue;
      const mi = Number(m.measureIndex) || 0;
      const mNum = m.measureNumber != null ? String(m.measureNumber) : String(mi + 1);
      for (const f of m.findings) {
        if (!f || f.severity !== 'high') continue;
        if (f.rule !== 'silent_lower_staff' && f.rule !== 'duration_mismatch') continue;
        candidates.push({
          localMeasureIndex: mi,
          measureNumber: mNum,
          rule: f.rule,
          priority: f.rule === 'silent_lower_staff' ? 0 : 1,
          message: String(f.message || '').replace(/\.+\s*$/, '')
        });
      }
    }
    candidates.sort((a, b) => (a.priority - b.priority) || (a.localMeasureIndex - b.localMeasureIndex));
    for (const c of candidates) {
      if (unsureItems.length >= 4) break;
      if (seenMi.has(c.localMeasureIndex)) continue;
      seenMi.add(c.localMeasureIndex);
      unsureItems.push({
        localMeasureIndex: c.localMeasureIndex,
        measureNumber: c.measureNumber,
        rule: c.rule,
        label: 'Bar ' + c.measureNumber + ': ' + c.message
      });
    }
  }

  return { page, barCount, summaryText, autoFixNotes, unsureItems };
}

if (typeof window !== 'undefined') {
  window.sfDefaultScanHints = sfDefaultScanHints;
  window.sfNormalizeScanHints = sfNormalizeScanHints;
  window.sfHasCustomHints = sfHasCustomHints;
  window.sfParsePageRange = sfParsePageRange;
  window.sfFormatPageRange = sfFormatPageRange;
  window.sfRenderPreflightScreen = sfRenderPreflightScreen;
  window.sfBuildMiniPreviewXml = sfBuildMiniPreviewXml;
  window.sfBuildPageQuickChecks = sfBuildPageQuickChecks;
  window.sfGroupSimilarQuickChecks = sfGroupSimilarQuickChecks;
  window.sfMapPartialDecisionsToGlobal = sfMapPartialDecisionsToGlobal;
  window.sfCanLiveDecisionConfirmMeasure = sfCanLiveDecisionConfirmMeasure;
  window.sfSummarizePageForFeed = sfSummarizePageForFeed;
}
