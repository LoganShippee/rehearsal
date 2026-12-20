'use strict';
/* Rehearsal Scan & Fix — Pre-scan setup card ("Before we scan"), page range helpers,
   and optional scan hints for PDFs and photos.
   Classic script compatible with both browsers and JSC unit tests (no DOM required for pure helpers). */

const SF_VALID_SETUPS = ['auto', 'choir-piano', 'choir-acappella', 'single-part', 'piano-solo'];
const SF_VALID_KEY_MODES = ['auto', 'single', 'changes'];
const SF_VALID_METER_MODES = ['auto', 'single', 'changes'];

function sfDefaultScanHints() {
  return {
    setup: 'auto',
    voiceCount: null,
    keyMode: 'auto',
    meterMode: 'auto'
  };
}

function sfNormalizeScanHints(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const setup = SF_VALID_SETUPS.includes(src.setup) ? src.setup : 'auto';
  let voiceCount = null;
  if (src.voiceCount !== null && src.voiceCount !== undefined && src.voiceCount !== '') {
    const n = Number(src.voiceCount);
    if (Number.isInteger(n) && n >= 1 && n <= 4) voiceCount = n;
  }
  const keyMode = SF_VALID_KEY_MODES.includes(src.keyMode) ? src.keyMode : 'auto';
  const meterMode = SF_VALID_METER_MODES.includes(src.meterMode) ? src.meterMode : 'auto';
  return { setup, voiceCount, keyMode, meterMode };
}

function sfHasCustomHints(hints) {
  const norm = sfNormalizeScanHints(hints);
  return norm.setup !== 'auto' ||
    norm.voiceCount !== null ||
    norm.keyMode !== 'auto' ||
    norm.meterMode !== 'auto';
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
  let scanMode = ctx.scanMode || 'notes-only';
  if (!allowFullMode && scanMode === 'full') scanMode = 'notes-only';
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
  const keyOptions = [
    ['auto', 'Auto'],
    ['single', 'One key'],
    ['changes', 'Changes key']
  ];
  const meterOptions = [
    ['auto', 'Auto'],
    ['single', 'One meter'],
    ['changes', 'Changes meter']
  ];
  const voiceOptions = [
    ['', 'Auto'],
    ['1', '1'],
    ['2', '2'],
    ['3', '3'],
    ['4', '4']
  ];

  const instOptsHtml = instrumentList.map(([k, label]) =>
    `<option value="${hEsc(k)}" ${instrument === k ? 'selected' : ''}>${hEsc(label)}</option>`
  ).join('');

  const pageRangeVal = isMultiPdf ? sfFormatPageRange(getSortedPages(), totalPages) : '';

  const pagesSectionHtml = isMultiPdf ? `
    <div class="sf-pf-section">
      <div class="sf-pf-sec-head">
        <span class="sf-pf-sec-title">Pages to scan</span>
        <span class="sf-pf-count" id="sf-pf-count">${selectedSet.size} of ${totalPages} selected</span>
      </div>
      <div class="sf-pg-controls">
        <button type="button" class="sf-btn" id="sf-pg-all">All</button>
        <button type="button" class="sf-btn" id="sf-pg-skip-first" aria-pressed="${!selectedSet.has(1)}">Skip first</button>
        <button type="button" class="sf-btn" id="sf-pg-skip-last" aria-pressed="${!selectedSet.has(totalPages)}">Skip last</button>
        <label class="sf-pg-range-wrap">
          <span class="sf-pg-range-lbl">Range</span>
          <input type="text" class="sf-pg-range-in" id="sf-pg-range" value="${hEsc(pageRangeVal)}" placeholder="e.g. 2-11" aria-label="Page range">
        </label>
      </div>
      <div class="sf-pg-grid" id="sf-pg-grid" role="group" aria-label="Page thumbnails">
        ${sfAllPages(totalPages).map((p) => {
          const on = selectedSet.has(p);
          return `<button type="button" class="sf-pg-card ${on ? '' : 'skip'}" data-sf-page="${p}" aria-pressed="${on}">
            <div class="sf-pg-thumb">
              <canvas data-sf-thumb="${p}" width="105" height="136"></canvas>
              <span class="sf-pg-badge">${on ? `${iconHtml('check', '')}<span>Page ${p}</span>` : '<span>Skipped</span>'}</span>
            </div>
            <span class="sf-pg-num">${p}</span>
          </button>`;
        }).join('')}
      </div>
    </div>
  ` : '';

  const showInstField = hints.setup === 'auto' || hints.setup === 'single-part';
  const showVoiceRow = hints.setup === 'choir-piano';

  host.innerHTML = `<div class="sf-root">
    <div class="sf-center">
      <div class="sf-card sf-preflight-card">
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

        ${pagesSectionHtml}

        <div class="sf-pf-section">
          <div class="sf-pf-sec-head">
            <span class="sf-pf-sec-title">What to scan</span>
          </div>
          <div class="sf-mode-seg" role="group" aria-label="What to scan">
            <button type="button" class="sf-mode-btn ${scanMode === 'notes-only' ? 'on' : ''}" data-sf-pf-mode="notes-only">
              <strong>Notes only</strong>
              <span>Fastest — skips OCR &amp; lyrics</span>
            </button>
            <button type="button" class="sf-mode-btn ${scanMode === 'notes-lyrics' ? 'on' : ''}" data-sf-pf-mode="notes-lyrics">
              <strong>Notes &amp; lyrics</strong>
              <span>Skips extra markings</span>
            </button>
            ${allowFullMode ? `<button type="button" class="sf-mode-btn ${scanMode === 'full' ? 'on' : ''}" data-sf-pf-mode="full">
              <strong>Full score</strong>
              <span>Notes, lyrics &amp; markings</span>
            </button>` : ''}
          </div>
        </div>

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
            <span class="sf-hint-lbl">Voices</span>
            <div class="sf-hint-pills" role="group" aria-label="Number of choir voices">
              ${voiceOptions.map(([val, lbl]) => {
                const isOn = (val === '' && hints.voiceCount === null) || (val !== '' && String(hints.voiceCount) === val);
                return `<button type="button" class="sf-hint-pill ${isOn ? 'on' : ''}" data-sf-hint-voices="${val}" aria-pressed="${isOn}">${hEsc(lbl)}</button>`;
              }).join('')}
            </div>
          </div>

          <div class="sf-hint-row">
            <span class="sf-hint-lbl">Key</span>
            <div class="sf-hint-pills" role="group" aria-label="Key signature">
              ${keyOptions.map(([val, lbl]) =>
                `<button type="button" class="sf-hint-pill ${hints.keyMode === val ? 'on' : ''}" data-sf-hint-key="${val}" aria-pressed="${hints.keyMode === val}">${hEsc(lbl)}</button>`
              ).join('')}
            </div>
          </div>

          <div class="sf-hint-row">
            <span class="sf-hint-lbl">Meter</span>
            <div class="sf-hint-pills" role="group" aria-label="Time signature">
              ${meterOptions.map(([val, lbl]) =>
                `<button type="button" class="sf-hint-pill ${hints.meterMode === val ? 'on' : ''}" data-sf-hint-meter="${val}" aria-pressed="${hints.meterMode === val}">${hEsc(lbl)}</button>`
              ).join('')}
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
  </div>`;

  let disposed = false;
  let rafId = null;
  const dispose = () => {
    disposed = true;
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  function syncSelectionUI(updateRangeInput) {
    if (!isMultiPdf) return;
    const countEl = host.querySelector('#sf-pf-count');
    if (countEl) countEl.textContent = `${selectedSet.size} of ${totalPages} selected`;
    const skipFirstBtn = host.querySelector('#sf-pg-skip-first');
    if (skipFirstBtn) {
      const skipped = !selectedSet.has(1);
      skipFirstBtn.setAttribute('aria-pressed', String(skipped));
      skipFirstBtn.classList.toggle('on', skipped);
    }
    const skipLastBtn = host.querySelector('#sf-pg-skip-last');
    if (skipLastBtn) {
      const skipped = !selectedSet.has(totalPages);
      skipLastBtn.setAttribute('aria-pressed', String(skipped));
      skipLastBtn.classList.toggle('on', skipped);
    }
    if (updateRangeInput) {
      const rangeIn = host.querySelector('#sf-pg-range');
      if (rangeIn) rangeIn.value = sfFormatPageRange(getSortedPages(), totalPages);
    }
    host.querySelectorAll('[data-sf-page]').forEach((btn) => {
      const p = Number(btn.dataset.sfPage);
      const on = selectedSet.has(p);
      btn.classList.toggle('skip', !on);
      btn.setAttribute('aria-pressed', String(on));
      const badge = btn.querySelector('.sf-pg-badge');
      if (badge) {
        badge.innerHTML = on
          ? `${iconHtml('check', '')}<span>Page ${p}</span>`
          : '<span>Skipped</span>';
      }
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
    host.querySelectorAll('[data-sf-hint-key]').forEach((b) => {
      const on = b.dataset.sfHintKey === hints.keyMode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    host.querySelectorAll('[data-sf-hint-meter]').forEach((b) => {
      const on = b.dataset.sfHintMeter === hints.meterMode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const voicesRow = host.querySelector('#sf-hint-voices-row');
    if (voicesRow) voicesRow.hidden = hints.setup !== 'choir-piano';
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
    const skipFirstBtn = host.querySelector('#sf-pg-skip-first');
    if (skipFirstBtn) {
      skipFirstBtn.addEventListener('click', () => {
        if (selectedSet.has(1)) selectedSet.delete(1);
        else selectedSet.add(1);
        syncSelectionUI(true);
        emitChange();
      });
    }
    const skipLastBtn = host.querySelector('#sf-pg-skip-last');
    if (skipLastBtn) {
      skipLastBtn.addEventListener('click', () => {
        if (selectedSet.has(totalPages)) selectedSet.delete(totalPages);
        else selectedSet.add(totalPages);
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
    host.querySelectorAll('[data-sf-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = Number(btn.dataset.sfPage);
        if (selectedSet.has(p)) selectedSet.delete(p);
        else selectedSet.add(p);
        syncSelectionUI(true);
        emitChange();
      });
    });
    syncSelectionUI(false);
  }

  host.querySelectorAll('[data-sf-pf-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      scanMode = btn.dataset.sfPfMode || 'notes-only';
      host.querySelectorAll('[data-sf-pf-mode]').forEach(b => b.classList.toggle('on', b === btn));
      emitChange();
    });
  });

  host.querySelectorAll('[data-sf-hint-setup]').forEach((btn) => {
    btn.addEventListener('click', () => {
      hints.setup = btn.dataset.sfHintSetup || 'auto';
      if (hints.setup !== 'choir-piano') hints.voiceCount = null;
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

  host.querySelectorAll('[data-sf-hint-key]').forEach((btn) => {
    btn.addEventListener('click', () => {
      hints.keyMode = btn.dataset.sfHintKey || 'auto';
      syncHintUI();
      emitChange();
    });
  });

  host.querySelectorAll('[data-sf-hint-meter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      hints.meterMode = btn.dataset.sfHintMeter || 'auto';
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

  // Lazy thumbnail rendering (a few pages per rAF batch, cancellable)
  if (isMultiPdf && pdfDoc && typeof requestAnimationFrame === 'function') {
    const queue = Array.from(host.querySelectorAll('canvas[data-sf-thumb]'));
    let nextIdx = 0;
    const BATCH = 2;
    const THUMB_W = 105;

    const renderThumb = async (canvas) => {
      if (disposed || !canvas || !canvas.isConnected) return;
      const pNum = Number(canvas.dataset.sfThumb);
      if (!pNum || pNum < 1 || pNum > totalPages) return;
      try {
        const page = await pdfDoc.getPage(pNum);
        if (disposed || !canvas.isConnected) return;
        const baseVp = page.getViewport({ scale: 1 });
        const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
        const scale = (THUMB_W / Math.max(1, baseVp.width)) * dpr;
        const vp = page.getViewport({ scale });
        canvas.width = Math.max(1, Math.round(vp.width));
        canvas.height = Math.max(1, Math.round(vp.height));
        const c2d = canvas.getContext('2d');
        if (!c2d) return;
        c2d.fillStyle = '#ffffff';
        c2d.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: c2d, viewport: vp }).promise;
      } catch { }
    };

    const step = () => {
      if (disposed || nextIdx >= queue.length) return;
      const batch = queue.slice(nextIdx, nextIdx + BATCH);
      nextIdx += BATCH;
      Promise.all(batch.map(renderThumb)).finally(() => {
        if (!disposed && nextIdx < queue.length) {
          rafId = requestAnimationFrame(step);
        }
      });
    };

    rafId = requestAnimationFrame(step);
  }

  return { dispose };
}

if (typeof window !== 'undefined') {
  window.sfDefaultScanHints = sfDefaultScanHints;
  window.sfNormalizeScanHints = sfNormalizeScanHints;
  window.sfHasCustomHints = sfHasCustomHints;
  window.sfParsePageRange = sfParsePageRange;
  window.sfFormatPageRange = sfFormatPageRange;
  window.sfRenderPreflightScreen = sfRenderPreflightScreen;
}
