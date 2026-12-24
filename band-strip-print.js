'use strict';
/* Rehearsal Band Scales — Print Stand Strip Editor
   Lazy-loaded alongside ws-print.js when "Print Stand Strip" is opened.
   Provides Worksheet-Editor-style page customization: drag-to-reorder sections,
   per-section A−/A+ sizing and ⋯ choices, direct edge/corner drag-to-reshape
   handles (on every section and the key chart diagram), and editable text boxes. */
(function () {
  const STEP = { '-2': 0.75, '-1': 0.87, 0: 1, 1: 1.15, 2: 1.35, 3: 1.6 };
  const BASE_ORDER = ['staff', 'grid', 'keyChart'];
  const isText = k => typeof k === 'string' && /^t\d+$/.test(k);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  // "Made with rehearsalmusic.com" (WS.print.mark) goes once, at the foot of the last page. Pages that fill
  // themselves to the sheet's height leave MARK_H for it, so it never pushes a page onto another sheet.
  const MARK_H = () => window.WS?.print?.MARK_H || 0;
  const addMarks = box => {
    const pages = box.querySelectorAll('.wsp-page'), last = pages[pages.length - 1];
    if (!last || !window.WS?.print?.mark || box.querySelector('.wsp-mark')) return;
    // A Scale Sheet page spreads its scales down the whole sheet (band-scales.css); on the last page they leave room.
    const spread = last.querySelector('.bs-sh-page-body.spread');
    if (spread) spread.style.minHeight = (920 - MARK_H()) + 'px';
    last.insertAdjacentHTML('beforeend', WS.print.mark());
  };

  let pressed = false;
  if (typeof document !== 'undefined') {
    document.addEventListener('pointerdown', () => { pressed = true; }, true);
    document.addEventListener('pointerup', () => { pressed = false; }, true);
    document.addEventListener('pointercancel', () => { pressed = false; }, true);
  }

  function defaultLayout(keepTexts) {
    const texts = {};
    const order = [];
    if (keepTexts) {
      Object.keys(keepTexts).filter(isText).forEach(k => {
        texts[k] = String(keepTexts[k] || '').slice(0, 1000);
        order.push(k);
      });
    }
    BASE_ORDER.forEach(k => order.push(k));
    return { order, texts, fs: {}, w: {}, hidden: {}, kcMapW: 0, kcMapH: 0, kcCols: 2 };
  }

  function ensureLayout(s) {
    if (!s.stripLayout) s.stripLayout = defaultLayout();
    const L = s.stripLayout;
    if (!Array.isArray(L.order)) L.order = [...BASE_ORDER];
    if (!L.texts || typeof L.texts !== 'object') L.texts = {};
    if (!L.fs || typeof L.fs !== 'object') L.fs = {};
    if (!L.w || typeof L.w !== 'object') L.w = {};
    if (!L.hidden || typeof L.hidden !== 'object') L.hidden = {};
    BASE_ORDER.forEach(k => { if (!L.order.includes(k)) L.order.push(k); });
    L.order = L.order.filter(k => BASE_ORDER.includes(k) || (isText(k) && L.texts[k] !== undefined));
    if (![1, 2, 3].includes(L.kcCols)) L.kcCols = 2;
    return L;
  }

  // A+ (step > 0) reduces columns so each card box + diagram grows noticeably larger;
  // A− (step < 0) adds columns so everything shrinks to fit more across.
  function gridColsFor(s, L, baseCols) {
    const step = Number(L.fs?.grid || 0);
    const wPct = (L.w?.grid && L.w.grid < 100) ? L.w.grid : 100;
    let c = baseCols - step;
    if (wPct < 98) {
      c = Math.max(1, Math.round(c * (wPct / 100)));
    }
    return clamp(c, 1, 8);
  }
  function wsNote(name) {
    const m = /^([A-G])(#{1,2}|b{1,2})?(-?\d+)$/.exec(String(name || '').replace(/♯/g, '#').replace(/♭/g, 'b'));
    if (!m) return null;
    const a = m[2] || '';
    return { l: m[1], acc: a[0] === '#' ? a.length : a ? -a.length : 0, oct: Number(m[3]) };
  }

  function activeBlocks(s, edit) {
    const o = s.printOpts;
    const L = ensureLayout(s);
    return L.order.filter(k => {
      if (L.hidden?.[k]) return false;
      if (k === 'staff') return !!o.staff;
      if (k === 'grid') return true;
      if (k === 'keyChart') return !!o.keyChart;
      if (isText(k)) return edit || String(L.texts[k] || '').trim().length > 0;
      return false;
    });
  }

  function toolsHTML(k, at, count, L, o, instId) {
    const step = Number(L.fs[k] || 0);
    const isHead = k === 'head';
    const hasMap = !!window.BAND_WW_ART?.has(instId);
    const hasCustom = !!(L.fs[k] || L.w[k] || (k === 'keyChart' && (L.kcMapW || L.kcMapH || L.kcCols !== 2)));
    const narrow = L.w[k] && L.w[k] < 95;
    const btn = (act, label, on = true, aria = '') =>
      `<button type="button" data-sl="${act}" ${on ? '' : 'disabled'}${aria ? ` aria-label="${aria}" title="${aria}"` : ''}>${label}</button>`;
    let more = btn('width', narrow ? 'Make full width' : 'Make narrower (75%)');
    if (k === 'keyChart') {
      const showText = o.keyChartText !== false || !hasMap;
      if (hasMap) more += btn('kc-text', showText ? 'Diagram only (hide text)' : 'Show key explanations');
      if (showText) {
        const nextCols = L.kcCols === 2 ? 3 : L.kcCols === 3 ? 1 : 2;
        more += btn('kc-cols', `Key list: ${nextCols} col${nextCols === 1 ? '' : 's'}`);
      }
      if (hasMap) {
        more += btn('map-bigger', 'Bigger key diagram');
        more += btn('map-smaller', 'Smaller key diagram');
      }
    }
    if (hasCustom) more += btn('reset-one', 'Reset size');
    if (!isHead && !isText(k)) more += btn('add-text', 'Add text above');
    const moveBtns = isHead ? '' : btn('up', '↑', at > 0, 'Move earlier') + btn('down', '↓', at < count - 1, 'Move later');
    // Only text/heading/keyChart blocks use A+/A−; staff fills full width and grid is sized via Columns / Fit on 1 page.
    const sizeBtns = (k === 'staff' || k === 'grid') ? '' :
      btn('smaller', 'A−', STEP[step - 1] !== undefined, 'Smaller') +
      btn('bigger', 'A+', STEP[step + 1] !== undefined, 'Bigger');
    return `<span class="wsp-tools">` +
      moveBtns +
      sizeBtns +
      (k === 'grid' ? '' : btn('more', '⋯', true, 'More choices') + `<span class="wsp-more" hidden>${more}</span>`) +
      (k === 'grid' ? '' : btn('remove', '×', true, 'Delete this section')) + `</span>`;
  }

  function blockStyle(L, k) {
    const parts = [];
    const scale = STEP[Number(L.fs[k] || 0)] || 1;
    if (scale !== 1) parts.push(`font-size:${(scale * 100).toFixed(0)}%`);
    if (L.w[k] && L.w[k] < 100) parts.push(`width:${clamp(Math.round(L.w[k]), 30, 100)}%`);
    return parts.length ? ` style="${parts.join(';')}"` : '';
  }

  function keyChartInnerHTML(s, L, edit, h) {
    const bf = h.FING();
    const fo = h.fingOpts(s, s.instId);
    const items = (bf?.keyLegendFor?.(s.instId, fo) || []).filter(it => !(fo.trigger === false && it.keyId === 'T'));
    if (!items.length) return '';
    const groups = [];
    items.forEach(it => {
      const g = h.plainWords(it.group || 'Keys');
      let grp = groups.find(x => x.name === g);
      if (!grp) groups.push(grp = { name: g, list: [] });
      grp.list.push(it);
    });
    const hasMap = !!window.BAND_WW_ART?.has(s.instId);
    const showText = s.printOpts.keyChartText !== false || !hasMap;
    const mapW = L.kcMapW || 14;
    const mapH = L.kcMapH || 22;
    const mapStyle = ` style="width:${mapW.toFixed(1)}em;height:${mapH.toFixed(1)}em"`;
    const map = hasMap
      ? `<div class="bs-kc-map"${mapStyle}>${h.renderFingeringSafe(s, s.instId, [], { labels: true, fill: true })}</div>`
      : '';
    const colsStyle = L.kcCols !== 2 ? ` style="grid-template-columns:repeat(${L.kcCols}, minmax(0, 1fr))"` : '';
    const listHTML = showText
      ? `<div class="bs-kc-list">
      ${groups.map(g => `<div class="bs-kc-group"><h3>${h.esc(g.name)}</h3><div class="bs-kc-items"${colsStyle}>${g.list.map(it =>
        `<div class="bs-kc-item"><span class="bs-kc-code">${h.esc(h.respell(it.code, s.instId))}</span> ${h.esc(h.plainWords(h.respell(it.name, s.instId)))}</div>`).join('')}</div></div>`).join('')}
      </div>`
      : '';
    return `<div class="bs-strip-keychart${showText ? '' : ' diagram-only'}">
      <h2>${showText ? 'What the key labels mean' : 'Key diagram'}</h2>
      <div class="bs-kc-body">${map}${listHTML}</div>
    </div>`;
  }

  function stripPageHTML(s, edit, h) {
    const bf = h.FING();
    const o = s.printOpts;
    const L = ensureLayout(s);
    const inst = bf.BY_ID[s.instId] || bf.INSTRUMENTS[0];
    const notes = h.getScaleList(s);
    const wk = bf.writtenKeyFor(s.instId, s.concertKey, s.mode);
    const pattern = h.getPatternOptions().find(p => p.id === s.pattern)?.label || '';
    const list = activeBlocks(s, edit);

    const wrap = (k, at, inner, extraCls = '') => {
      if (!inner) return '';
      const cls = `bs-sp-block${extraCls ? ' ' + extraCls : ''}${edit ? ' editable' : ''}`;
      return `<div class="${cls}" data-sk="${k}"${blockStyle(L, k)}${edit ? ' draggable="true"' : ''}>` +
        `${edit ? toolsHTML(k, at, list.length, L, o, s.instId) : ''}${inner}</div>`;
    };

    const blocksHTML = list.map((k, at) => {
      if (k === 'staff') {
        return wrap(k, at, '<div class="wsp-staff bs-strip-staff"></div>');
      }
      if (k === 'grid') {
        const ascNotes = bf.ascendingUnique ? bf.ascendingUnique(notes) : notes;
        const maxPerRow = (s.instId === 'bells' || s.instId === 'bassguitar') ? 2 : 4;
        const autoCols = ascNotes.length <= maxPerRow ? ascNotes.length : maxPerRow;
        const cols = clamp(Number(o.cols) || autoCols, 2, 8);
        const cells = ascNotes.map((n, i) => {
          const alt0 = o.alts && n.norm.alts && n.norm.alts[0];
          const altText = alt0 ? (alt0.label || h.formatKeysLabel(s.instId, alt0.keys)) : '';
          return `
          <div class="bs-strip-cell" style="border:none;border-bottom:1px solid #cbd5e1;border-radius:0;padding:2px 2px 4px">
            ${o.noteStaff !== false ? `<div class="bs-strip-nstaff" data-i="${i}"></div>` : ''}
            <div class="bs-strip-note" style="color:#000000;font-weight:800">${h.esc(bf.prettyNote(n.note).replace(/-?\d+$/, ''))}</div>
            ${h.renderFingeringSafe(s, s.instId, n.norm.keys, { size: 'md', labels: false, print: true })}
            ${altText ? `<div class="bs-strip-alt">Alt: ${h.esc(altText)}</div>` : ''}
            ${o.keyText ? `<div class="bs-strip-keys" style="color:#000000">${h.esc(h.formatKeysLabel(s.instId, n.norm.keys))}</div>` : ''}
            ${o.tips && (n.norm.cue || n.norm.tendency) ? `<div class="bs-strip-tip" style="color:#000000">${h.esc(n.norm.cue || n.norm.tendency)}</div>` : ''}
          </div>`;
        }).join('');
        return wrap(k, at, `<div class="bs-strip-grid" style="grid-template-columns:repeat(${cols}, minmax(0, 1fr));gap:6px 4px">${cells}</div>`);
      }
      if (k === 'keyChart') {
        return wrap(k, at, keyChartInnerHTML(s, L, edit, h));
      }
      if (isText(k)) {
        const inner = `<div class="wsp-tb"${edit ? ` contenteditable="plaintext-only" data-stb="${k}" data-ph="Type here: directions, practice goals, a heading…"` : ''}>${h.esc(L.texts[k] || '')}</div>`;
        return wrap(k, at, inner, 'bs-sp-text');
      }
      return '';
    }).join('');

    const modeName = bf.scaleLabel ? bf.scaleLabel(s.mode) : (s.mode === 'minor' ? 'Minor' : 'Major');
    const showEnh = s.prefs ? !!s.prefs.showEnharmonicKeys : true;
    const wKeyLbl = h.keyDisplay ? h.keyDisplay(bf, wk.written, showEnh) : bf.prettyKey(wk.written);
    const cKeyLbl = h.keyDisplay ? h.keyDisplay(bf, s.concertKey, showEnh) : bf.prettyKey(s.concertKey);
    const headInner = `<div class="wsp-head">
        <h1>${h.esc(inst.name)} — Written ${h.esc(wKeyLbl)} ${h.esc(modeName)} <small>${h.esc(pattern)} · Concert ${h.esc(cKeyLbl)}</small></h1>
        ${o.name ? '<div class="wsp-name">Name <span></span> Date <span></span></div>' : ''}
      </div>`;
    const headHTML = L.hidden?.head ? '' : `<div class="bs-sp-block bs-sp-head${edit ? ' editable' : ''}" data-sk="head"${blockStyle(L, 'head')}>${edit ? toolsHTML('head', 0, 1, L, o, s.instId) : ''}${headInner}</div>`;

    return `<section class="wsp-page bs-tight-page"><div class="bs-strip-fit">
      ${headHTML}
      <div class="bs-sp-blocks">${blocksHTML}</div>
    </div></section>`;
  }

  // Draw 1 note (or 2 enharmonic notes side-by-side, e.g. F♯ and G♭) on a tight VexFlow mini-staff.
  // fixedW: when set, keeps the exact same horizontal viewBox width for 1-note and 2-note staves so
  // every clef, staff line, and notehead renders at the exact same size across all cards.
  function drawMiniStaff(el, clef, notesList, fixedW) {
    const VF = window.Vex && Vex.Flow;
    if (!VF || !window.WS?.vexKey || !notesList.length) return false;
    el.innerHTML = '';
    const W = fixedW || (notesList.length > 1 ? 124 : 102);
    const H = 136;
    const r = new VF.Renderer(el, VF.Renderer.Backends.SVG);
    r.resize(W, H);
    const ctx = r.getContext();
    const stave = new VF.Stave(2, 24, W - 4).addClef(clef);
    stave.setContext(ctx).draw();
    const sns = notesList.map(n => {
      const sn = new VF.StaveNote({ clef, keys: [WS.vexKey(n)], duration: 'w' });
      if (n.acc) sn.addAccidental(0, new VF.Accidental(n.acc > 0 ? '#'.repeat(n.acc) : 'b'.repeat(-n.acc)));
      return sn;
    });
    VF.Formatter.FormatAndDraw(ctx, stave, sns);
    const svg = el.querySelector('svg');
    if (svg) {
      let b;
      try { b = svg.getBBox(); } catch { b = null; }
      if (b && b.height) {
        const pad = 4;
        const vx = fixedW ? 0 : (b.x - pad);
        const vw = fixedW ? W : (b.width + 2 * pad);
        const vy = fixedW ? Math.min(18, b.y - pad) : (b.y - pad);
        const vbot = fixedW ? Math.max(114, b.y + b.height + pad) : (b.y + b.height + pad);
        svg.setAttribute('viewBox', `${vx} ${vy} ${vw} ${vbot - vy}`);
        svg.removeAttribute('width');
        svg.removeAttribute('height');
      } else {
        WS.print.trim?.(svg);
      }
      svg.style.width = '100%';
      svg.style.height = 'auto';
    }
    return true;
  }

  // Apply optional Repeat Top Note and Arpeggio toggles to a scale sequence for printed staves.
  function applyPrintScaleOpts(seq, bf, instId, ck, mode, fo, opts) {
    if (!Array.isArray(seq) || !seq.length) return [];
    let out = seq.slice();
    if (opts?.repeatTop && out.length > 2) {
      let peakIdx = 0;
      for (let i = 1; i < out.length; i++) {
        if (out[i].writtenMidi > out[peakIdx].writtenMidi) peakIdx = i;
      }
      if (out[peakIdx + 1]?.writtenMidi !== out[peakIdx].writtenMidi) {
        out.splice(peakIdx + 1, 0, out[peakIdx]);
      }
    }
    if (opts?.arpeggio && bf?.scaleFor) {
      const arp = bf.scaleFor(instId, ck, mode, 'arp', fo);
      if (arp && arp.length > 1) out = out.concat(arp.slice(1));
    }
    return out;
  }

  // Build quarter-note durations that close the final bar cleanly for the chosen time signature.
  function scaleDursFor(count, time) {
    const durs = Array.from({ length: count }, () => 'q');
    const bpb = time === '3/4' ? 3 : (time === '2/4' ? 2 : (time === '4/4' ? 4 : 0));
    if (!bpb || !count) return durs;
    const rem = count % bpb;
    if (rem === 0) return durs;
    const need = bpb - rem + 1; // total beats the final note should hold to complete the bar
    durs[count - 1] = need === 4 ? 'w' : (need === 3 ? 'hd' : (need === 2 ? 'h' : 'q'));
    return durs;
  }

  function drawStripStaves(box, s, h) {
    if (!window.WS?.draw) return;
    const bf = h.FING();
    const inst = bf.BY_ID[s.instId] || bf.INSTRUMENTS[0];
    const wk = bf.writtenKeyFor(s.instId, s.concertKey, s.mode);
    const ks = wk.keySig || wk.written;
    const clef = inst.clef === 'bass' ? 'bass' : 'treble';
    const keySig = ks && ks !== 'C' ? ks : undefined;
    const time = (!s.printOpts.timeSig || s.printOpts.timeSig === 'none') ? undefined : s.printOpts.timeSig;
    const rawScale = h.getScaleList(s);
    const staffScale = applyPrintScaleOpts(rawScale, bf, s.instId, s.concertKey, s.mode, h.fingOpts(s, s.instId), s.printOpts);
    const ns = staffScale.map(n => wsNote(n.note));
    const ascNs = (bf.ascendingUnique ? bf.ascendingUnique(rawScale) : rawScale).map(n => wsNote(n.note));
    const draw = (el, nt, width) => {
      WS.draw(el, nt, { width });
      const svg = el.querySelector('svg');
      WS.print.trim?.(svg);
      if (svg) { svg.style.width = '100%'; svg.style.height = 'auto'; }
    };
    const top = box.querySelector('.bs-strip-staff');
    const ok = ns.filter(Boolean);
    if (top && ok.length) draw(top, { clef, keySig, time, notes: ok.map(n => [n]), durs: scaleDursFor(ok.length, time) }, Math.max(1400, ok.length * 64 + 340));
    box.querySelectorAll('.bs-strip-nstaff').forEach(el => {
      const n = ascNs[Number(el.dataset.i)];
      if (!n) return;
      if (!drawMiniStaff(el, clef, [n], 102)) draw(el, { clef, notes: [[n]] }, 120);
    });
    // Crop empty padding from all fingering SVGs so all 8 diagrams fit cleanly on Page 1 without blank gaps.
    const isWideInst = ['trumpet', 'euph', 'tuba', 'horn', 'trombone', 'bells', 'bassguitar'].includes(s.instId);
    const diagMaxH = s.instId === 'bells' ? 110 : (s.instId === 'bassguitar' ? 185 : (isWideInst ? 150 : (s.printOpts.keyChart ? 190 : 225)));
    box.querySelectorAll('.bs-strip-cell > svg').forEach(svg => {
      trimChartDiagramSvg(svg, s.instId, diagMaxH);
      // For woodwinds, tighten any leftover SVG margin via getBBox() and keep width:auto so tall diagrams
      // don't stretch to 340px tall and push Row 2 off Page 1.
      if (!isWideInst) {
        try {
          const b = svg.getBBox();
          if (b && b.width > 0 && b.height > 0) {
            const p = 2;
            svg.setAttribute('viewBox', `${(b.x - p).toFixed(1)} ${(b.y - p).toFixed(1)} ${(b.width + 2 * p).toFixed(1)} ${(b.height + 2 * p).toFixed(1)}`);
          }
        } catch {}
        svg.style.width = 'auto';
        svg.style.maxWidth = '100%';
      } else {
        svg.style.width = '100%';
        svg.style.maxWidth = '100%';
      }
    });
    fitOrPaginate(box, s);
    addMarks(box);
  }

  // Split trailing sections (and overflowing rows of the fingering grid) onto a new letter page whenever
  // content exceeds 880px (same PAGE_H as ws-print.js), so Page 1 stays full instead of leaving a big gap.
  function paginateStrip(box) {
    const PAGE_H = (box.querySelector('.bs-tight-page') ? 960 : 880) - MARK_H();
    let page = box.querySelector('.wsp-page');
    while (page) {
      const fit = page.querySelector('.bs-strip-fit');
      const blocksWrap = page.querySelector('.bs-sp-blocks');
      if (!fit || !blocksWrap || fit.scrollHeight <= PAGE_H) { page = page.nextElementSibling; continue; }
      const blocks = [...blocksWrap.children];
      const topY = fit.getBoundingClientRect().top;
      let cut = blocks.findIndex(el => el.getBoundingClientRect().bottom - topY > PAGE_H);
      if (cut < 0) { page = page.nextElementSibling; continue; }
      const hit = blocks[cut];
      const grid = hit.querySelector('.bs-strip-grid');
      const cells = grid ? [...grid.children] : [];
      const firstOver = cells.findIndex(c => c.getBoundingClientRect().bottom - topY > PAGE_H);
      const spill = [];
      if (grid && firstOver > 0) {
        const contBlock = document.createElement('div');
        contBlock.className = 'bs-sp-block bs-sp-grid-cont';
        if (hit.style.cssText) contBlock.style.cssText = hit.style.cssText;
        const contGrid = grid.cloneNode(false);
        cells.slice(firstOver).forEach(c => contGrid.appendChild(c));
        contBlock.appendChild(contGrid);
        spill.push(contBlock, ...blocks.slice(cut + 1));
      } else {
        if (cut === 0 && blocks.length < 2) { page = page.nextElementSibling; continue; }
        if (cut === 0) cut = 1;
        spill.push(...blocks.slice(cut));
      }
      if (!spill.length) { page = page.nextElementSibling; continue; }
      const next = document.createElement('section');
      next.className = page.classList.contains('bs-tight-page') ? 'wsp-page bs-tight-page' : 'wsp-page';
      const nextFit = document.createElement('div');
      nextFit.className = 'bs-strip-fit';
      nextFit.style.fontSize = fit.style.fontSize || '12pt';
      const nextWrap = document.createElement('div');
      nextWrap.className = 'bs-sp-blocks';
      spill.forEach(el => nextWrap.appendChild(el));
      nextFit.appendChild(nextWrap);
      next.appendChild(nextFit);
      page.after(next);
      page = next;
    }
  }

  function fitOrPaginate(box, s) {
    const fit = box.querySelector('.bs-strip-fit');
    const grid = box.querySelector('.bs-strip-grid');
    if (!fit || !grid) return;
    const L = ensureLayout(s);
    const cols = s.printOpts.cols;
    const lockOne = s.printOpts.fitOnePage !== false;
    const step = Number(L.fs?.grid || 0);
    const isWide = s.instId === 'bells' || s.instId === 'bassguitar';
    const isWW = !!window.BAND_WW_ART?.has(s.instId);
    const cellCount = grid.children.length;
    const maxPerRow = isWide ? 2 : (cellCount === 5 ? 5 : (cellCount >= 12 ? 5 : 4));
    const defaultCols = cols === 'auto' ? maxPerRow : clamp(Number(cols) || maxPerRow, 1, 8);
    // When "Fit on 1 page" is on, pick a balanced column count (never 6+2 orphans or squished 4-col bass/bells)
    // and maximize diagram size inside the 960px printable height.
    if (lockOne && step === 0) {
      const max = (box.querySelector('.bs-tight-page') ? 960 : 880) - MARK_H();
      const fits = k => { fit.style.fontSize = (12 * k).toFixed(2) + 'pt'; return fit.scrollHeight <= max; };
      const sizeFor = c => {
        grid.style.gridTemplateColumns = `repeat(${c}, minmax(0, 1fr))`;
        if (fits(1)) return 1;
        let lo = 0.6, hi = 1;   // 0.6, not 0.65: bells' strip plus the mark still fits one sheet
        for (let i = 0; i < 8; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
        return lo;
      };
      let best = defaultCols;
      if (cols === 'auto') {
        const candidates = isWide
          ? [2]
          : (cellCount === 8 ? (isWW ? [4, 8] : [4]) : (cellCount <= 5 ? [cellCount] : [4, 5]));
        let bestK = 0;
        for (const c of candidates) {
          const k = sizeFor(c);
          if (k > bestK + 0.02) { bestK = k; best = c; }
        }
      }
      L._baseCols = best;
      fits(sizeFor(best));
      if (fit.scrollHeight > max) paginateStrip(box);
      return;
    }
    // User scaled with A+/A− or turned off Fit on 1 page: honor their exact column/size choice.
    fit.style.fontSize = '12pt';
    const baseCols = cols === 'auto' ? (L._baseCols || maxPerRow) : defaultCols;
    grid.style.gridTemplateColumns = `repeat(${gridColsFor(s, L, baseCols)}, minmax(0, 1fr))`;
    paginateStrip(box);
  }

  function close(ctx) {
    if (ctx.printEl) { ctx.printEl.remove(); ctx.printEl = null; }
  }

  function printTabsHTML(active, hasAlts = true, studentMode = false) {
    const tab = (id, lbl) => `<button type="button" class="bs-pm-tab${active === id ? ' on' : ''}" data-pm-tab="${id}">${lbl}</button>`;
    return `<div class="bs-pm-tabs" role="tablist" aria-label="Print layout">
      ${tab('strip', 'Stand Strip')}
      ${studentMode ? '' : tab('sheet', 'Scale Sheet')}
      ${tab('chart', 'Full Chart')}
      ${hasAlts ? tab('alts', 'Alternates') : ''}
    </div>`;
  }

  function instHasAlts(ctx, h) {
    const notes = h.getAllNotesList ? h.getAllNotesList(ctx.state) : [];
    return notes.some(n => n.norm?.alts?.length > 0);
  }

  function handlePrintTabClick(e, ctx, h) {
    const t = e.target.closest('[data-pm-tab]')?.dataset.pmTab;
    if (!t) return false;
    if (t === 'strip') open(ctx, h);
    else if (t === 'sheet') openScaleSheet(ctx, h);
    else if (t === 'chart') openChart(ctx, h);
    else if (t === 'alts') openAlternatesPrint(ctx, h);
    return true;
  }

  function open(ctx, h) {
    close(ctx);
    const s = ctx.state;
    const o = s.printOpts;
    if (o.noteStaff === undefined) o.noteStaff = true;
    ensureLayout(s);
    const sel = (k, opts) => `<select data-sp="${k}">${opts.map(([v, l]) => `<option value="${v}" ${String(v) === String(o[k]) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const chk = (k, label) => `<label class="wb-f"><input type="checkbox" data-sp="${k}" ${o[k] ? 'checked' : ''}> ${label}</label>`;
    const hasKeyMap = !!window.BAND_WW_ART?.has(s.instId);
    const ov = document.createElement('div');
    ov.className = 'wb-overlay bs-print-overlay';
    ov.innerHTML = `<div class="wb-modal paper ws-page" role="dialog" aria-label="Print Stand Strip">
      <div class="wb-modal-head">
        ${printTabsHTML('strip', instHasAlts(ctx, h), !!s.studentMode)}
        <div class="bs-sp-head-btns">
          <button type="button" class="ws-btn" data-sp="undo" title="Undo (⌘Z / Ctrl+Z)" disabled>Undo</button>
          <button type="button" class="ws-btn" data-sp="redo" title="Redo (⇧⌘Z / Ctrl+Y)" disabled>Redo</button>
          <button type="button" class="ws-btn" data-sp="reset" title="Reset layout to defaults">Reset</button>
          <button type="button" class="ws-btn" data-sp="close">Close</button>
        </div>
      </div>
      <div class="wsp-opts">
        <label class="wb-f">Columns ${sel('cols', [['auto', 'Auto'], ...[2, 3, 4, 5, 6, 8].map(c => [c, c])])}</label>
        ${chk('noteStaff', 'Note on each card')}
        ${chk('fitOnePage', 'Fit on 1 page')}
        <details class="bs-pm-more">
          <summary>Options ▾</summary>
          <div class="bs-pm-more-body">
            <label class="wb-f">Time ${sel('timeSig', [['none', 'None'], ['4/4', '4/4'], ['3/4', '3/4'], ['2/4', '2/4']])}</label>
            ${chk('staff', 'Scale staff')}
            ${chk('repeatTop', 'Repeat top note')}
            ${chk('arpeggio', 'Arpeggio')}
            ${chk('alts', 'Alternates')}
            ${chk('keyText', 'Fingering text')}
            ${chk('tips', 'Tuning tips')}
            ${chk('keyChart', 'Key guide')}
            ${hasKeyMap ? `<label class="wb-f" data-sp-dep="keyChart"${o.keyChart ? '' : ' hidden'}><input type="checkbox" data-sp="keyChartText" ${o.keyChartText ? 'checked' : ''}> Key guide text</label>` : ''}
            ${chk('name', 'Name & date')}
            <button type="button" class="ws-btn" data-sp="add-text">+ Add note box</button>
          </div>
        </details>
        <button type="button" class="ws-btn primary" data-sp="print">Print / Save PDF</button>
      </div>
      <p class="wb-hint">Drag a section to reorder it, or click it to adjust. Choose “Save as PDF” in the print window to export.</p>
      <div class="wsp-paper wsp-doc"></div>
    </div>`;
    document.body.appendChild(ov);
    ctx.printEl = ov;
    const paper = ov.querySelector('.wsp-paper');
    const undoBtn = ov.querySelector('[data-sp="undo"]');
    const redoBtn = ov.querySelector('[data-sp="redo"]');
    const past = [];
    const future = [];
    let typed = false;
    let typedBase = null;
    let flash = null;

    const snap = () => JSON.stringify({ opts: s.printOpts, layout: ensureLayout(s) });
    const syncHistoryBtns = () => {
      if (undoBtn) undoBtn.disabled = past.length === 0;
      if (redoBtn) redoBtn.disabled = future.length === 0;
    };
    const pushSnap = before => {
      const cur = before || snap();
      if (past[past.length - 1] !== cur) {
        past.push(cur);
        if (past.length > 50) past.shift();
      }
      future.length = 0;
      syncHistoryBtns();
    };
    const syncControls = () => {
      ov.querySelectorAll('[data-sp]').forEach(el => {
        const k = el.dataset.sp;
        if (el.tagName === 'INPUT' && el.type === 'checkbox' && k in s.printOpts) el.checked = !!s.printOpts[k];
        else if (el.tagName === 'SELECT' && k in s.printOpts) el.value = String(s.printOpts[k]);
      });
      ov.querySelectorAll('[data-sp-dep="keyChart"]').forEach(el => { el.hidden = !s.printOpts.keyChart; });
    };
    const restore = json => {
      const data = JSON.parse(json);
      Object.assign(s.printOpts, data.opts);
      s.stripLayout = data.layout;
      ensureLayout(s);
      syncControls();
      syncHistoryBtns();
      show();
    };
    const doUndo = () => {
      if (!past.length) return;
      future.push(snap());
      restore(past.pop());
    };
    const doRedo = () => {
      if (!future.length) return;
      past.push(snap());
      restore(future.pop());
    };

    const show = () => {
      typed = false;
      const y = ov.scrollTop;
      h.setSpell(s.spelling);
      paper.innerHTML = stripPageHTML(s, true, h);
      drawStripStaves(paper, s, h);
      ov.scrollTop = y;
      if (flash !== null) {
        const el = paper.querySelector(`.bs-sp-block[data-sk="${flash}"]`);
        flash = null;
        el?.classList.add('moved');
        el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    };

    const addText = beforeKey => {
      const L = ensureLayout(s);
      if (Object.keys(L.texts).length >= 20) return;
      pushSnap();
      const nextNum = Math.max(0, ...Object.keys(L.texts).map(t => Number(t.slice(1)))) + 1;
      const k = 't' + nextNum;
      L.texts[k] = '';
      if (beforeKey && L.order.includes(beforeKey)) {
        L.order.splice(L.order.indexOf(beforeKey), 0, k);
      } else {
        L.order.push(k);
      }
      show();
      paper.querySelector(`[data-stb="${k}"]`)?.focus();
    };

    const moveBlock = (k, targetKey, after) => {
      const L = ensureLayout(s);
      if (k === targetKey) return;
      const from = L.order.indexOf(k);
      if (from < 0) return;
      pushSnap();
      L.order.splice(from, 1);
      const to = L.order.indexOf(targetKey);
      if (to < 0) L.order.push(k);
      else L.order.splice(to + (after ? 1 : 0), 0, k);
      flash = k;
      show();
    };

    const keepToolsOpen = k => {
      setTimeout(() => {
        const el = paper.querySelector(`.bs-sp-block[data-sk="${k}"]`);
        if (!el) return;
        el.classList.add('tools-on');
        el.addEventListener('mouseleave', () => el.classList.remove('tools-on'), { once: true });
      });
    };

    show();

    ov.addEventListener('change', e => {
      const k = e.target.dataset.sp;
      if (!k) return;
      pushSnap();
      o[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
      if (['timeSig', 'noteStaff', 'repeatTop', 'arpeggio', 'name'].includes(k)) {
        h.savePrintPref?.(ctx, k, o[k]);
        if (s.sheetOpts && k !== 'noteStaff') s.sheetOpts[k] = o[k];
        if (s.altPrintOpts && k === 'name') s.altPrintOpts.name = o[k];
        if (s.chartPrintOpts && k === 'name') s.chartPrintOpts.name = o[k];
      }
      syncControls();
      show();
    });

    ov.addEventListener('click', e => {
      if (handlePrintTabClick(e, ctx, h)) return;
      if (e.target === ov || e.target.closest('[data-sp="close"]')) { close(ctx); return; }
      if (e.target.closest('[data-sp="undo"]')) { doUndo(); return; }
      if (e.target.closest('[data-sp="redo"]')) { doRedo(); return; }
      if (e.target.closest('[data-sp="print"]')) {
        WS.print.printWith(area => {
          h.setSpell(s.spelling);
          area.innerHTML = stripPageHTML(s, false, h);
          drawStripStaves(area, s, h);
        });
        return;
      }
      if (e.target.closest('[data-sp="add-text"]')) { addText(); return; }
      if (e.target.closest('[data-sp="reset"]')) {
        pushSnap();
        s.stripLayout = defaultLayout();
        Object.assign(o, { cols: 'auto', timeSig: 'none', staff: true, noteStaff: true, repeatTop: false, arpeggio: false, alts: false, keyText: false, tips: false, name: true, keyChart: true, keyChartText: true, fitOnePage: true });
        syncControls();
        show();
        return;
      }
      const btn = e.target.closest('[data-sl]');
      if (!btn) {
        const hitBlock = e.target.closest('.bs-sp-block.editable');
        paper.querySelectorAll('.bs-sp-block.tools-on').forEach(x => { if (x !== hitBlock) x.classList.remove('tools-on'); });
        if (hitBlock) hitBlock.classList.add('tools-on');
        return;
      }
      const block = btn.closest('.bs-sp-block');
      const k = block?.dataset.sk;
      if (!k) return;
      const L = ensureLayout(s);
      const act = btn.dataset.sl;
      if (act === 'more') {
        const m = btn.nextElementSibling;
        const willOpen = m.hidden;
        paper.querySelectorAll('.wsp-more').forEach(x => { x.hidden = true; });
        m.hidden = !willOpen;
        if (willOpen) block.addEventListener('mouseleave', () => { m.hidden = true; }, { once: true });
        return;
      }
      if (act === 'add-text') { addText(k); return; }
      if (act === 'remove' || act === 'del-text') {
        pushSnap();
        if (isText(k)) {
          L.order = L.order.filter(x => x !== k);
          delete L.texts[k];
          delete L.fs[k];
          delete L.w[k];
        } else if (k === 'staff') {
          o.staff = false;
          syncControls();
        } else if (k === 'keyChart') {
          o.keyChart = false;
          syncControls();
        } else {
          L.hidden[k] = true;
        }
        show();
        return;
      }
      keepToolsOpen(k);
      if (act === 'up' || act === 'down') {
        const vis = activeBlocks(s, true);
        const pos = vis.indexOf(k);
        const swap = vis[pos + (act === 'up' ? -1 : 1)];
        if (swap) moveBlock(k, swap, act === 'down');
      } else if (act === 'smaller' || act === 'bigger') {
        const next = Number(L.fs[k] || 0) + (act === 'bigger' ? 1 : -1);
        if (STEP[next] !== undefined) {
          pushSnap();
          if (next === 0) delete L.fs[k];
          else L.fs[k] = next;
          // Enlarging the fingering grid unlocks multi-page spilling so diagrams actually grow.
          if (k === 'grid' && next > 0 && o.fitOnePage !== false) {
            o.fitOnePage = false;
            syncControls();
          }
          show();
        }
      } else if (act === 'width') {
        pushSnap();
        if (L.w[k] && L.w[k] < 95) delete L.w[k];
        else L.w[k] = 75;
        show();
      } else if (act === 'kc-text') {
        pushSnap();
        o.keyChartText = o.keyChartText === false;
        syncControls();
        show();
      } else if (act === 'kc-cols') {
        pushSnap();
        L.kcCols = L.kcCols === 2 ? 3 : L.kcCols === 3 ? 1 : 2;
        show();
      } else if (act === 'map-bigger' || act === 'map-smaller') {
        pushSnap();
        const delta = act === 'map-bigger' ? 2 : -2;
        L.kcMapW = clamp((L.kcMapW || 14) + delta * 0.65, 8, 22);
        L.kcMapH = clamp((L.kcMapH || 22) + delta, 10, 34);
        show();
      } else if (act === 'reset-one') {
        pushSnap();
        delete L.fs[k];
        delete L.w[k];
        if (k === 'keyChart') { L.kcMapW = 0; L.kcMapH = 0; L.kcCols = 2; }
        show();
      }
    });

    // Drag-to-reorder blocks (same drop-line feel as Worksheet Editor).
    let dragK = null;
    const DROPS = ['drop-top', 'drop-bottom'];
    const clearMarks = () => paper.querySelectorAll('.drop-top, .drop-bottom').forEach(x => x.classList.remove(...DROPS));
    paper.addEventListener('dragstart', e => {
      if (e.target.closest?.('[data-stb]')) { e.preventDefault(); return; }
      const b = e.target.closest?.('.bs-sp-block');
      if (!b || !b.dataset.sk || b.classList.contains('bs-sp-head')) return;
      dragK = b.dataset.sk;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', dragK);
      b.classList.add('dragging');
    });
    paper.addEventListener('dragover', e => {
      if (!dragK) return;
      const b = e.target.closest?.('.bs-sp-block');
      if (!b || !b.dataset.sk || b.dataset.sk === 'head' || b.dataset.sk === dragK) return;
      e.preventDefault();
      const r = b.getBoundingClientRect();
      const mark = e.clientY > r.top + r.height / 2 ? 'drop-bottom' : 'drop-top';
      if (b.classList.contains(mark)) return;
      clearMarks();
      b.classList.add(mark);
    });
    paper.addEventListener('dragleave', e => { if (!paper.contains(e.relatedTarget)) clearMarks(); });
    paper.addEventListener('dragend', () => {
      dragK = null;
      clearMarks();
      paper.querySelectorAll('.dragging').forEach(x => x.classList.remove('dragging'));
    });
    paper.addEventListener('drop', e => {
      const b = e.target.closest?.('.bs-sp-block');
      if (!dragK || !b || !b.dataset.sk || b.dataset.sk === 'head' || b.dataset.sk === dragK) return;
      e.preventDefault();
      const k = dragK;
      dragK = null;
      clearMarks();
      const r = b.getBoundingClientRect();
      moveBlock(k, b.dataset.sk, e.clientY > r.top + r.height / 2);
    });

    // Selecting text inside a text box must not start a section drag.
    paper.addEventListener('pointerdown', e => {
      const block = e.target.closest('.bs-sp-block');
      if (block && !block.classList.contains('bs-sp-head')) block.draggable = !e.target.closest('[data-stb]');
    });

    // Live typing in custom text boxes; re-fits the page once the teacher clicks away.
    paper.addEventListener('input', e => {
      const tb = e.target.closest('[data-stb]');
      if (!tb) return;
      if (!typed) typedBase = snap();
      typed = true;
      ensureLayout(s).texts[tb.dataset.stb] = tb.innerText.replace(/\n$/, '').slice(0, 1000);
    });
    paper.addEventListener('focusout', e => {
      if (!e.target.closest('[data-stb]') || !typed) return;
      const later = () => setTimeout(() => {
        if (typed && !document.activeElement?.closest?.('[data-stb]')) {
          if (typedBase && snap() !== typedBase) pushSnap(typedBase);
          typedBase = null;
          show();
        }
      });
      if (pressed) document.addEventListener('pointerup', later, { once: true, capture: true });
      else later();
    });

    ov.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        const openOpt = ov.querySelector('details.bs-pm-more[open]');
        if (openOpt) { openOpt.open = false; return; }
        close(ctx);
        return;
      }
      if (e.target.closest?.('[data-stb]')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && !e.target.closest?.('input, select, textarea')) {
        const pinned = paper.querySelector('.bs-sp-block.tools-on');
        const rm = pinned?.querySelector('[data-sl="remove"]');
        if (rm) { e.preventDefault(); rm.click(); return; }
      }
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); doUndo(); }
      else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); doRedo(); }
    });
    ov.querySelector('[data-sp="close"]').focus();
  }

  // ---------- Print Full Fingering Chart (Front & Back + Optional Page 3 Key Guide) ----------
  // Standard borderless, diagram-first layout per instrument so every note in chromatic range
  // fits cleanly on one Front & Back sheet, with uniform staves/labels and an optional Page 3
  // Key Reference Guide (unchecked by default).
  const CHART_PRESETS = {
    clarinet: { cols: 7, maxH: 152 },
    bassclar: { cols: 7, maxH: 152 },
    flute:    { cols: 7, maxH: 152 },
    oboe:     { cols: 6, maxH: 158 },
    altosax:  { cols: 6, maxH: 158 },
    tenorsax: { cols: 6, maxH: 158 },
    barisax:  { cols: 6, maxH: 158 },
    bassoon:  { cols: 5, maxH: 100 },
    trumpet:  { cols: 4, maxH: 88 },
    euph:     { cols: 4, maxH: 88 },
    tuba:     { cols: 4, maxH: 88 },
    trombone: { cols: 4, maxH: 88 },
    horn:       { cols: 4, maxH: 88 },
    bells:      { cols: 2, maxH: 42 },
    bassguitar: { cols: 2, maxH: 105 },
  };

  const CHART_DEFAULTS = () => ({
    cols: 'auto',
    spelling: 'both',
    keyText: false,
    keyChart: false,
    keyChartText: true,
    name: true,
  });

  function chartBaseOrder(twoPages, instId) {
    const list = [];
    if (instId === 'bells') list.push('bellsGuide');
    if (instId === 'bassguitar') list.push('bassGuide');
    list.push('grid1');
    if (twoPages) list.push('grid2');
    list.push('keyChart');
    return list;
  }

  function defaultChartLayout(twoPages, instId) {
    return {
      order: chartBaseOrder(twoPages, instId),
      texts: {},
      fs: {},
      w: {},
      hidden: {},
      kcMapW: 14,
      kcMapH: 22,
      kcCols: 2,
    };
  }

  function ensureChartLayout(s, twoPages) {
    if (!s.chartLayout) s.chartLayout = defaultChartLayout(twoPages, s.instId);
    const L = s.chartLayout;
    const base = chartBaseOrder(twoPages, s.instId);
    if (!Array.isArray(L.order)) L.order = [...base];
    if (!L.texts || typeof L.texts !== 'object') L.texts = {};
    if (!L.fs || typeof L.fs !== 'object') L.fs = {};
    if (!L.w || typeof L.w !== 'object') L.w = {};
    if (!L.hidden || typeof L.hidden !== 'object') L.hidden = {};
    base.forEach(k => {
      if (L.order.includes(k)) return;
      if ((k === 'bellsGuide' || k === 'bassGuide') && L.order.includes('grid1')) L.order.splice(L.order.indexOf('grid1'), 0, k);
      else L.order.push(k);
    });
    L.order = L.order.filter(k => base.includes(k) || (isText(k) && L.texts[k] !== undefined));
    if (![1, 2, 3].includes(L.kcCols)) L.kcCols = 2;
    return L;
  }

  function chartNotePair(n, spelling) {
    const a = n.note;
    const b = n.enharm || '';
    if (!b) return [a];
    const isSharp = x => /#|♯/.test(x);
    const sharp = isSharp(a) ? a : b;
    const flat = isSharp(a) ? b : a;
    if (spelling === 'sharp') return [sharp];
    if (spelling === 'flat') return [flat];
    return [sharp, flat];
  }

  function chartToolsHTML(k, at, count, L, co, instId) {
    const step = Number(L.fs[k] || 0);
    const isHead = k === 'head1' || k === 'head2' || k === 'head3';
    const hasMap = !!window.BAND_WW_ART?.has(instId);
    const hasCustom = !!(L.fs[k] || L.w[k] || (k === 'keyChart' && (L.kcMapW !== 14 || L.kcMapH !== 22 || L.kcCols !== 2)));
    const narrow = L.w[k] && L.w[k] < 95;
    const btn = (act, label, on = true, aria = '') =>
      `<button type="button" data-sl="${act}" ${on ? '' : 'disabled'}${aria ? ` aria-label="${aria}" title="${aria}"` : ''}>${label}</button>`;
    let more = btn('width', narrow ? 'Make full width' : 'Make narrower (75%)');
    if (k === 'keyChart') {
      const showText = !!co.keyChartText || !hasMap;
      if (hasMap) more += btn('kc-text', showText ? 'Diagram only (hide text)' : 'Show key explanations');
      if (showText) {
        const nextCols = L.kcCols === 2 ? 3 : L.kcCols === 3 ? 1 : 2;
        more += btn('kc-cols', `Key list: ${nextCols} col${nextCols === 1 ? '' : 's'}`);
      }
      if (hasMap) {
        more += btn('map-bigger', 'Bigger key diagram');
        more += btn('map-smaller', 'Smaller key diagram');
      }
    }
    if (hasCustom) more += btn('reset-one', 'Reset size');
    if (!isHead && !isText(k)) more += btn('add-text', 'Add text above');
    const moveBtns = (isHead || k === 'keyChart') ? '' : btn('up', '↑', at > 0, 'Move earlier') + btn('down', '↓', at < count - 1, 'Move later');
    // Grids are sized via Columns in Options; keep A−/A+ for text, headings, and key guide blocks.
    const sizeBtns = (k === 'grid1' || k === 'grid2') ? '' :
      btn('smaller', 'A−', STEP[step - 1] !== undefined, 'Smaller') +
      btn('bigger', 'A+', STEP[step + 1] !== undefined, 'Bigger');
    return `<span class="wsp-tools">` +
      moveBtns +
      sizeBtns +
      btn('more', '⋯', true, 'More choices') +
      `<span class="wsp-more" hidden>${more}</span>` +
      btn('remove', '×', true, 'Delete this section') + `</span>`;
  }

  // Draw a Full Chart note staff with a fixed 114x134 viewBox (shifted vertically for low vs high
  // registers) and proportional em height so every clef, staff line, and notehead is identical
  // across Front & Back and scales together with labels and diagrams when resized.
  function drawChartStaff(el, clef, notesList, reg, isBells) {
    const VF = window.Vex && Vex.Flow;
    if (!VF || !window.WS?.vexKey || !notesList.length) return false;
    el.innerHTML = '';
    const W = 114, H = 180;
    const r = new VF.Renderer(el, VF.Renderer.Backends.SVG);
    r.resize(W, H);
    const ctx = r.getContext();
    const stave = new VF.Stave(2, 36, 110).addClef(clef);
    stave.setContext(ctx).draw();
    const sns = notesList.map(n => {
      const sn = new VF.StaveNote({ clef, keys: [WS.vexKey(n)], duration: 'w' });
      if (n.acc) sn.addAccidental(0, new VF.Accidental(n.acc > 0 ? '#'.repeat(n.acc) : 'b'.repeat(-n.acc)));
      return sn;
    });
    VF.Formatter.FormatAndDraw(ctx, stave, sns);
    const svg = el.querySelector('svg');
    if (svg) {
      const vy = reg === 'low' ? 38 : 6;
      const vh = reg === 'all' ? 166 : 134;
      svg.setAttribute('viewBox', `0 ${vy} ${W} ${vh}`);
      svg.removeAttribute('width');
      svg.removeAttribute('height');
      svg.style.width = 'auto';
      svg.style.height = isBells ? '3.25em' : reg === 'all' ? '3.9em' : '4.75em';
      svg.style.display = 'block';
    }
    return true;
  }

  // Crop excess vertical margins from brass/bells SVGs on the Full Chart so notation and diagrams
  // sit tightly together without shrinking the diagram itself.
  function trimChartDiagramSvg(svg, instId, maxHpx) {
    if (!svg) return;
    if (instId === 'trumpet' || instId === 'euph' || instId === 'tuba') {
      const vb = (svg.getAttribute('viewBox') || '0 0 185 140').trim().split(/\s+/).map(Number);
      const w = (vb[2] && !Number.isNaN(vb[2])) ? vb[2] : 185;
      svg.setAttribute('viewBox', `12 36 ${w - 24} 78`);
    } else if (instId === 'horn') {
      svg.setAttribute('viewBox', '10 34 205 66');
    } else if (instId === 'trombone') {
      svg.setAttribute('viewBox', '8 14 274 94');
    } else if (instId === 'bells') {
      svg.setAttribute('viewBox', '6 10 512 102');
    } else if (instId === 'bassguitar') {
      const vb = (svg.getAttribute('viewBox') || '0 0 384 138').trim().split(/\s+/).map(Number);
      const h = (vb[3] && !Number.isNaN(vb[3])) ? vb[3] : 138;
      svg.setAttribute('viewBox', `4 8 372 ${h - 24}`);
    }
    svg.removeAttribute('width');
    svg.removeAttribute('height');
    const fullW = instId === 'bells' || instId === 'bassguitar';
    svg.style.width = fullW ? '100%' : 'auto';
    svg.style.height = 'auto';
    svg.style.maxWidth = fullW ? '100%' : '96%';
    svg.style.maxHeight = (maxHpx / 16).toFixed(2) + 'em';
  }

  function bellsGuideHTML() {
    const names = [
      ['G', ''], ['A', 'G♯/A♭'], ['B', 'A♯/B♭'],
      ['C', ''], ['D', 'C♯/D♭'], ['E', 'D♯/E♭'],
      ['F', ''], ['G', 'F♯/G♭'], ['A', 'G♯/A♭'], ['B', 'A♯/B♭'],
      ['C', ''], ['D', 'C♯/D♭'], ['E', 'D♯/E♭'],
      ['F', ''], ['G', 'F♯/G♭'], ['A', 'G♯/A♭'], ['B', 'A♯/B♭'],
      ['C', ''],
    ];
    const whites = [];
    const blacks = [];
    names.forEach(([wLbl, bLbl], idx) => {
      const x = 10 + idx * 28;
      whites.push(`<rect x="${x}" y="22" width="25" height="92" rx="3" fill="#ffffff" stroke="#334155" stroke-width="1.2"/>`);
      whites.push(`<text x="${(x + 12.5).toFixed(1)}" y="106" text-anchor="middle" font-size="11" font-weight="700" fill="${wLbl === 'C' || wLbl === 'F' ? '#1e40af' : '#334155'}">${wLbl}</text>`);
      if (bLbl) {
        const bx = x - 11;
        const [sh, fl] = bLbl.split('/');
        blacks.push(`<rect x="${bx}" y="22" width="19" height="58" rx="2.5" fill="#1e293b" stroke="#0f172a" stroke-width="1"/>`);
        blacks.push(`<text x="${(bx + 9.5).toFixed(1)}" y="44" text-anchor="middle" font-size="8" font-weight="700" fill="#f8fafc">${sh}</text>`);
        blacks.push(`<text x="${(bx + 9.5).toFixed(1)}" y="55" text-anchor="middle" font-size="8" font-weight="700" fill="#cbd5e1">${fl}</text>`);
      }
    });
    const groups = [
      [92, 142, '2 black (C–D–E)'],
      [176, 254, '3 black (F–G–A–B)'],
      [288, 338, '2 black (C–D–E)'],
      [372, 450, '3 black (F–G–A–B)'],
    ].map(([x1, x2, lbl]) =>
      `<path d="M${x1} 18V14H${x2}V18" fill="none" stroke="#475569" stroke-width="1.2"/>` +
      `<text x="${((x1 + x2) / 2).toFixed(1)}" y="10.5" text-anchor="middle" font-size="8.5" font-weight="700" fill="#334155">${lbl}</text>`
    ).join('');
    const kbSvg = `<svg viewBox="0 0 524 120" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Labeled 2.5-octave keyboard from G3 to C6">${groups}${whites.join('')}${blacks.join('')}</svg>`;
    return `<div class="bs-fc-bells-guide">
      <h2>How to Find Any Note on Mallets or Piano</h2>
      <div class="bs-fc-bells-kb">${kbSvg}</div>
      <div class="bs-fc-bells-tips">
        <div><b>Find the 2 black keys:</b> the white bar just to their left is always <b>C</b> (followed by <b>D</b> and <b>E</b>).</div>
        <div><b>Find the 3 black keys:</b> the white bar just to their left is always <b>F</b> (followed by <b>G</b>, <b>A</b>, <b>B</b>).</div>
        <div><b>Sharps (♯) &amp; Flats (♭):</b> sharp = move 1 bar <b>right</b> (higher); flat = move 1 bar <b>left</b> (lower).</div>
      </div>
    </div>`;
  }

  function bassGuideHTML(is5) {
    const rows = is5
      ? [['G', 'A♭', 'A', 'B♭', 'B', 'C'], ['D', 'E♭', 'E', 'F', 'F♯', 'G'], ['A', 'B♭', 'B', 'C', 'C♯', 'D'], ['E', 'F', 'F♯', 'G', 'A♭', 'A'], ['B', 'C', 'C♯', 'D', 'E♭', 'E']]
      : [['G', 'A♭', 'A', 'B♭', 'B', 'C'], ['D', 'E♭', 'E', 'F', 'F♯', 'G'], ['A', 'B♭', 'B', 'C', 'C♯', 'D'], ['E', 'F', 'F♯', 'G', 'A♭', 'A']];
    const W = 500;
    const rowGap = is5 ? 20 : 22;
    const topY = 22;
    const botY = topY + (rows.length - 1) * rowGap;
    const H = botY + 22;
    const nutX = 64, fretW = 82;
    const parts = [
      `<rect x="${nutX + 5}" y="${topY - 9}" width="${fretW * 5}" height="${botY - topY + 18}" rx="4" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.2"/>`,
      `<rect x="${nutX}" y="${topY - 9}" width="5" height="${botY - topY + 18}" rx="1.5" fill="#334155"/>`,
      `<text x="36" y="10" text-anchor="middle" font-size="8.5" font-weight="700" fill="#475569">Open (0)</text>`,
    ];
    for (let f = 1; f <= 5; f++) {
      const fx = nutX + 5 + f * fretW;
      parts.push(`<line x1="${fx}" y1="${topY - 9}" x2="${fx}" y2="${botY + 9}" stroke="#cbd5e1" stroke-width="1.2"/>`);
      parts.push(`<text x="${fx - fretW / 2}" y="10" text-anchor="middle" font-size="8.5" font-weight="700" fill="${f === 3 || f === 5 ? '#1e40af' : '#475569'}">Fret ${f}</text>`);
    }
    rows.forEach((notes, rIdx) => {
      const y = topY + rIdx * rowGap;
      parts.push(`<line x1="${nutX + 5}" y1="${y}" x2="${nutX + 5 + fretW * 5}" y2="${y}" stroke="#94a3b8" stroke-width="${(1.1 + rIdx * 0.45).toFixed(1)}"/>`);
      notes.forEach((nm, f) => {
        const cx = f === 0 ? 36 : (nutX + 5 + (f - 0.5) * fretW);
        const isOpen = f === 0;
        const isAnchor = f === 5;
        parts.push(`<rect x="${(cx - 17).toFixed(1)}" y="${(y - 8).toFixed(1)}" width="34" height="16" rx="8" fill="${isOpen ? '#1e293b' : isAnchor ? '#dbeafe' : '#ffffff'}" stroke="${isAnchor ? '#2563eb' : '#cbd5e1'}" stroke-width="1"/>`);
        parts.push(`<text x="${cx.toFixed(1)}" y="${(y + 3.5).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${isOpen ? '#ffffff' : isAnchor ? '#1e40af' : '#1e293b'}">${nm}</text>`);
      });
    });
    const svg = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="First 5 frets on ${is5 ? '5' : '4'}-string bass guitar">${parts.join('')}</svg>`;
    return `<div class="bs-fc-bells-guide">
      <h2>How to Read the ${is5 ? '5' : '4'}-String Bass Fretboard (First Position)</h2>
      <div class="bs-fc-bells-kb">${svg}</div>
      <div class="bs-fc-bells-tips">
        <div><b>One finger per fret (frets 1–4):</b> Index = 1, Middle = 2, Ring = 3, Pinky = 4; <b>0</b> = open string.</div>
        <div><b>5th-fret anchor:</b> Fret 5 on any string plays the same pitch as the next open string above it (great for tuning &amp; closed tones).</div>
        <div><b>Octave notation:</b> Bass guitar reads bass clef and sounds <b>one octave lower</b> than written.</div>
      </div>
    </div>`;
  }

  function chartPagesHTML(s, co, edit, h) {
    const bf = h.FING();
    const inst = bf.BY_ID[s.instId] || bf.INSTRUMENTS[0];
    const isBells = s.instId === 'bells';
    const isBass = s.instId === 'bassguitar';
    const notes = h.getAllNotesList(s);
    const twoPages = co.cols === 'auto';
    const L = ensureChartLayout(s, twoPages);
    const splitAt = twoPages
      ? (isBells ? Math.min(16, Math.ceil(notes.length / 2) + 1) : Math.ceil(notes.length / 2))
      : notes.length;

    let keyChartHTML = '';
    if (co.keyChart && !L.hidden?.keyChart) {
      const prevKeyText = s.printOpts.keyChartText;
      s.printOpts.keyChartText = !!co.keyChartText;
      try {
        keyChartHTML = keyChartInnerHTML(s, L, edit, h);
      } finally {
        s.printOpts.keyChartText = prevKeyText;
      }
    }

    const active = L.order.filter(k => {
      if (L.hidden?.[k] || k === 'keyChart') return false;
      if (k === 'bellsGuide') return isBells;
      if (k === 'bassGuide') return isBass;
      if (k === 'grid1') return true;
      if (k === 'grid2') return twoPages;
      if (isText(k)) return edit || String(L.texts[k] || '').trim().length > 0;
      return false;
    });

    const g2Idx = twoPages ? active.indexOf('grid2') : -1;
    const p1Blocks = twoPages && g2Idx > 0 ? active.slice(0, g2Idx) : active;
    const p2Blocks = twoPages && g2Idx > 0 ? active.slice(g2Idx) : [];
    const notePages = p2Blocks.length ? 2 : 1;
    const hasKeyPage = !!keyChartHTML;
    const totalPages = notePages + (hasKeyPage ? 1 : 0);

    const pagesSpec = [];
    if (p2Blocks.length) {
      pagesSpec.push({
        blocks: p1Blocks,
        reg: 'low',
        hk: 'head1',
        title: `${inst.name} — Complete Fingering Chart`,
        sub: `Low & Middle Register · Front (Page 1 of ${totalPages})`,
      });
      pagesSpec.push({
        blocks: p2Blocks,
        reg: 'high',
        hk: 'head2',
        title: `${inst.name} — Complete Fingering Chart`,
        sub: `Upper Register · Back (Page 2 of ${totalPages})`,
      });
    } else {
      pagesSpec.push({
        blocks: p1Blocks,
        reg: 'all',
        hk: 'head1',
        title: `${inst.name} — Complete Fingering Chart`,
        sub: totalPages > 1 ? `All Notes · Page 1 of ${totalPages}` : 'All Notes',
      });
    }
    if (hasKeyPage) {
      pagesSpec.push({
        blocks: ['keyChart'],
        reg: 'key',
        isKeyPage: true,
        hk: 'head3',
        title: `${inst.name} — Key Reference Guide`,
        sub: `Page ${totalPages} of ${totalPages}`,
      });
    }

    const presetCols = (CHART_PRESETS[s.instId] || { cols: 6 }).cols;
    const initCols = co.cols === 'auto' ? presetCols : clamp(Number(co.cols) || presetCols, 2, 10);

    const renderGrid = (list, offset, reg) => {
      const cells = list.map((n, j) => {
        const pair = chartNotePair(n, co.spelling);
        const lbl = pair.map(x => bf.prettyNote(x).replace(/-?\d+$/, '')).join(' / ');
        const diag = h.renderFingeringSafe(s, s.instId, n.norm.keys, { size: 'md', labels: false, print: true });
        if (isBells) {
          return `<div class="bs-strip-cell bs-fc-cell bs-fc-bells-row">
            <div class="bs-fc-nstaff" data-ci="${offset + j}" data-reg="${reg}"></div>
            <div class="bs-fc-note">${h.esc(lbl)}</div>
            <div class="bs-fc-bdiag">${diag}</div>
            ${co.keyText ? `<div class="bs-strip-keys">${h.esc(h.formatKeysLabel(s.instId, n.norm.keys))}</div>` : ''}
          </div>`;
        }
        return `<div class="bs-strip-cell bs-fc-cell">
          <div class="bs-fc-nstaff" data-ci="${offset + j}" data-reg="${reg}"></div>
          <div class="bs-fc-note">${h.esc(lbl)}</div>
          ${diag}
          ${co.keyText ? `<div class="bs-strip-keys">${h.esc(h.formatKeysLabel(s.instId, n.norm.keys))}</div>` : ''}
        </div>`;
      }).join('');
      return `<div class="bs-strip-grid bs-fc-grid${isBells ? ' bs-fc-bells-grid' : ''}" style="grid-template-columns:repeat(${initCols}, minmax(0, 1fr))">${cells}</div>`;
    };

    const renderBlock = (k, reg) => {
      const at = active.indexOf(k);
      let inner = '';
      let extraCls = '';
      if (k === 'bellsGuide') inner = bellsGuideHTML();
      else if (k === 'bassGuide') inner = bassGuideHTML(Number(s.strings) === 5);
      else if (k === 'grid1') inner = renderGrid(notes.slice(0, splitAt), 0, reg);
      else if (k === 'grid2') inner = renderGrid(notes.slice(splitAt), splitAt, reg);
      else if (k === 'keyChart') inner = keyChartHTML;
      else if (isText(k)) {
        extraCls = 'bs-sp-text';
        inner = `<div class="wsp-tb"${edit ? ` contenteditable="plaintext-only" data-stb="${k}" data-ph="Type here: directions, practice goals, a heading…"` : ''}>${h.esc(L.texts[k] || '')}</div>`;
      }
      if (!inner) return '';
      const cls = `bs-sp-block${extraCls ? ' ' + extraCls : ''}${edit ? ' editable' : ''}`;
      return `<div class="${cls}" data-sk="${k}"${blockStyle(L, k)}${edit && k !== 'keyChart' ? ' draggable="true"' : ''}>` +
        `${edit ? chartToolsHTML(k, at, active.length, L, co, s.instId) : ''}${inner}</div>`;
    };

    return pagesSpec.map((pg, pageIdx) => {
      const headInner = `<div class="wsp-head bs-fc-head">
        <h1>${h.esc(pg.title)} <small>${h.esc(pg.sub)}</small></h1>
        ${co.name && pageIdx === 0 ? '<div class="wsp-name">Name <span></span> Date <span></span></div>' : ''}
      </div>`;
      const headHTML = L.hidden?.[pg.hk] ? '' : `<div class="bs-sp-block bs-sp-head${edit ? ' editable' : ''}" data-sk="${pg.hk}"${blockStyle(L, pg.hk)}>${edit ? chartToolsHTML(pg.hk, 0, 1, L, co, s.instId) : ''}${headInner}</div>`;
      const pageCls = `wsp-page bs-tight-page bs-fc-page${pg.isKeyPage ? ' bs-fc-keypage' : ''}`;
      return `<section class="${pageCls}"><div class="bs-strip-fit bs-fc-fit">
        ${headHTML}
        <div class="bs-sp-blocks">${pg.blocks.map(k => renderBlock(k, pg.reg)).join('')}</div>
      </div></section>`;
    }).join('');
  }

  function drawChartPages(box, s, co, h) {
    const bf = h.FING();
    const inst = bf.BY_ID[s.instId] || bf.INSTRUMENTS[0];
    const isBells = s.instId === 'bells';
    const clef = inst.clef === 'bass' ? 'bass' : 'treble';
    const notes = h.getAllNotesList(s);
    const twoPages = co.cols === 'auto';
    const L = ensureChartLayout(s, twoPages);
    const preset = CHART_PRESETS[s.instId] || { cols: 6, maxH: 150 };
    const baseCols = co.cols === 'auto' ? preset.cols : clamp(Number(co.cols) || preset.cols, 2, 10);
    // Scale diagrams and mini-staves up proportionally when the teacher chooses fewer columns.
    const colScale = co.cols === 'auto' ? 1 : clamp(preset.cols / baseCols, 0.85, 1.95);
    const maxH = Math.round(preset.maxH * colScale);

    box.querySelectorAll('.bs-fc-nstaff').forEach(el => {
      const n = notes[Number(el.dataset.ci)];
      if (!n) return;
      const pair = chartNotePair(n, co.spelling).map(wsNote).filter(Boolean);
      if (pair.length) drawChartStaff(el, clef, pair, el.dataset.reg || 'all', isBells);
    });
    box.querySelectorAll('.bs-fc-cell > svg, .bs-fc-bdiag > svg').forEach(svg => {
      trimChartDiagramSvg(svg, s.instId, maxH);
    });

    const grids = [...box.querySelectorAll('.bs-fc-grid')];
    grids.forEach(g => {
      const gk = g.closest('.bs-sp-block')?.dataset.sk || 'grid1';
      const wPct = (L.w?.[gk] && L.w[gk] < 100) ? L.w[gk] : 100;
      let gc = baseCols;
      if (wPct < 98) gc = Math.max(isBells ? 1 : 2, Math.round(gc * (wPct / 100)));
      g.style.gridTemplateColumns = `repeat(${clamp(gc, isBells ? 1 : 2, 10)}, minmax(0, 1fr))`;
    });

    // When Columns is Auto, scale Front & Back identically from 12pt down only if needed to fit 960px.
    // When the teacher chooses fewer columns explicitly, scale font/staves up and let pages flow naturally.
    const max = 960 - MARK_H();
    const fitGroup = els => {
      if (!els.length) return;
      const allFit = k => {
        els.forEach(f => { f.style.fontSize = (12 * k).toFixed(2) + 'pt'; });
        return els.every(f => f.scrollHeight <= max);
      };
      if (allFit(1)) return;
      let lo = 0.72, hi = 1;
      for (let i = 0; i < 8; i++) { const mid = (lo + hi) / 2; if (allFit(mid)) lo = mid; else hi = mid; }
      allFit(lo);
    };
    const noteFits = [...box.querySelectorAll('.bs-fc-page:not(.bs-fc-keypage) .bs-fc-fit')];
    const keyFits = [...box.querySelectorAll('.bs-fc-keypage .bs-fc-fit')];
    if (co.cols === 'auto') {
      fitGroup(noteFits);
    } else {
      const fsPt = (12 * clamp(Math.sqrt(colScale), 0.9, 1.45)).toFixed(2) + 'pt';
      noteFits.forEach(f => { f.style.fontSize = fsPt; });
    }
    fitGroup(keyFits);

    if ([...noteFits, ...keyFits].some(f => f.scrollHeight > max)) paginateStrip(box);
    addMarks(box);
  }

  function openChart(ctx, h) {
    close(ctx);
    const s = ctx.state;
    const co = s.chartPrintOpts || (s.chartPrintOpts = CHART_DEFAULTS());
    if (!co.cols) co.cols = 'auto';
    ensureChartLayout(s, co.cols === 'auto');
    const sel = (k, opts) => `<select data-fc="${k}">${opts.map(([v, l]) => `<option value="${v}" ${String(v) === String(co[k]) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const chk = (k, label) => `<label class="wb-f"><input type="checkbox" data-fc="${k}" ${co[k] ? 'checked' : ''}> ${label}</label>`;
    const ov = document.createElement('div');
    ov.className = 'wb-overlay bs-print-overlay';
    ov.innerHTML = `<div class="wb-modal paper ws-page" role="dialog" aria-label="Print Full Fingering Chart">
      <div class="wb-modal-head">
        ${printTabsHTML('chart', instHasAlts(ctx, h), !!s.studentMode)}
        <div class="bs-sp-head-btns">
          <button type="button" class="ws-btn" data-fc="undo" title="Undo (⌘Z / Ctrl+Z)" disabled>Undo</button>
          <button type="button" class="ws-btn" data-fc="redo" title="Redo (⇧⌘Z / Ctrl+Y)" disabled>Redo</button>
          <button type="button" class="ws-btn" data-fc="reset" title="Reset layout to defaults">Reset</button>
          <button type="button" class="ws-btn" data-fc="close">Close</button>
        </div>
      </div>
      <div class="wsp-opts">
        <label class="wb-f">Columns ${sel('cols', [['auto', 'Auto (2 pages)'], ...[2, 3, 4, 5, 6, 7, 8, 9, 10].map(c => [c, c])])}</label>
        <label class="wb-f">Accidentals ${sel('spelling', [['both', 'Both (♯ / ♭)'], ['sharp', '♯ Only'], ['flat', '♭ Only']])}</label>
        <details class="bs-pm-more">
          <summary>Options ▾</summary>
          <div class="bs-pm-more-body">
            ${chk('keyText', 'Fingering text')}
            ${chk('keyChart', 'Key guide page')}
            ${window.BAND_WW_ART?.has(s.instId) ? `<label class="wb-f" data-fc-dep="keyChart"${co.keyChart ? '' : ' hidden'}><input type="checkbox" data-fc="keyChartText" ${co.keyChartText ? 'checked' : ''}> Key guide text</label>` : ''}
            ${chk('name', 'Name & date')}
            <button type="button" class="ws-btn" data-fc="add-text">+ Add note box</button>
          </div>
        </details>
        <button type="button" class="ws-btn primary" data-fc="print">Print / Save PDF</button>
      </div>
      <p class="wb-hint">Auto fits every note on 2 pages (front &amp; back). Choose fewer columns for larger diagrams across more pages. Check “Key guide page” in Options to add a key diagram page.</p>
      <div class="wsp-paper wsp-doc"></div>
    </div>`;
    document.body.appendChild(ov);
    ctx.printEl = ov;
    const paper = ov.querySelector('.wsp-paper');
    const undoBtn = ov.querySelector('[data-fc="undo"]');
    const redoBtn = ov.querySelector('[data-fc="redo"]');
    const past = [];
    const future = [];
    let typed = false;
    let typedBase = null;
    let flash = null;

    const snap = () => JSON.stringify({ opts: co, layout: ensureChartLayout(s, co.cols === 'auto') });
    const syncHistoryBtns = () => {
      if (undoBtn) undoBtn.disabled = past.length === 0;
      if (redoBtn) redoBtn.disabled = future.length === 0;
    };
    const pushSnap = before => {
      const cur = before || snap();
      if (past[past.length - 1] !== cur) {
        past.push(cur);
        if (past.length > 50) past.shift();
      }
      future.length = 0;
      syncHistoryBtns();
    };
    const syncControls = () => {
      ov.querySelectorAll('[data-fc]').forEach(el => {
        const k = el.dataset.fc;
        if (el.tagName === 'INPUT' && el.type === 'checkbox' && k in co) el.checked = !!co[k];
        else if (el.tagName === 'SELECT' && k in co) el.value = String(co[k]);
      });
      ov.querySelectorAll('[data-fc-dep="keyChart"]').forEach(el => { el.hidden = !co.keyChart; });
    };
    const show = () => {
      typed = false;
      const y = ov.scrollTop;
      h.setSpell(co.spelling === 'both' ? (s.spelling || '') : co.spelling);
      paper.innerHTML = chartPagesHTML(s, co, true, h);
      drawChartPages(paper, s, co, h);
      ov.scrollTop = y;
      if (flash !== null) {
        const el = paper.querySelector(`.bs-sp-block[data-sk="${flash}"]`);
        flash = null;
        el?.classList.add('moved');
        el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    };
    const restore = json => {
      const data = JSON.parse(json);
      Object.assign(co, data.opts);
      s.chartLayout = data.layout;
      ensureChartLayout(s, co.cols === 'auto');
      syncControls();
      syncHistoryBtns();
      show();
    };
    const doUndo = () => { if (past.length) { future.push(snap()); restore(past.pop()); } };
    const doRedo = () => { if (future.length) { past.push(snap()); restore(future.pop()); } };

    const addText = beforeKey => {
      const L = ensureChartLayout(s, co.cols === 'auto');
      if (Object.keys(L.texts).length >= 20) return;
      pushSnap();
      const k = 't' + (Math.max(0, ...Object.keys(L.texts).map(t => Number(t.slice(1)))) + 1);
      L.texts[k] = '';
      if (beforeKey && L.order.includes(beforeKey)) L.order.splice(L.order.indexOf(beforeKey), 0, k);
      else L.order.push(k);
      show();
      paper.querySelector(`[data-stb="${k}"]`)?.focus();
    };
    const moveBlock = (k, targetKey, after) => {
      const L = ensureChartLayout(s, co.cols === 'auto');
      if (k === targetKey) return;
      const from = L.order.indexOf(k);
      if (from < 0) return;
      pushSnap();
      L.order.splice(from, 1);
      const to = L.order.indexOf(targetKey);
      if (to < 0) L.order.push(k);
      else L.order.splice(to + (after ? 1 : 0), 0, k);
      flash = k;
      show();
    };
    const keepToolsOpen = k => {
      setTimeout(() => {
        const el = paper.querySelector(`.bs-sp-block[data-sk="${k}"]`);
        if (!el) return;
        el.classList.add('tools-on');
        el.addEventListener('mouseleave', () => el.classList.remove('tools-on'), { once: true });
      });
    };

    show();

    ov.addEventListener('change', e => {
      const k = e.target.dataset.fc;
      if (!k) return;
      pushSnap();
      co[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
      if (k === 'name') {
        h.savePrintPref?.(ctx, 'name', co.name);
        if (s.printOpts) s.printOpts.name = co.name;
        if (s.sheetOpts) s.sheetOpts.name = co.name;
        if (s.altPrintOpts) s.altPrintOpts.name = co.name;
      }
      syncControls();
      show();
    });

    ov.addEventListener('click', e => {
      if (handlePrintTabClick(e, ctx, h)) return;
      if (e.target === ov || e.target.closest('[data-fc="close"]')) { close(ctx); return; }
      if (e.target.closest('[data-fc="undo"]')) { doUndo(); return; }
      if (e.target.closest('[data-fc="redo"]')) { doRedo(); return; }
      if (e.target.closest('[data-fc="add-text"]')) { addText(); return; }
      if (e.target.closest('[data-fc="reset"]')) {
        pushSnap();
        Object.assign(co, CHART_DEFAULTS());
        s.chartLayout = defaultChartLayout(co.cols === 'auto', s.instId);
        syncControls();
        show();
        return;
      }
      if (e.target.closest('[data-fc="print"]')) {
        WS.print.printWith(area => {
          h.setSpell(co.spelling === 'both' ? (s.spelling || '') : co.spelling);
          area.innerHTML = chartPagesHTML(s, co, false, h);
          drawChartPages(area, s, co, h);
        });
        return;
      }
      const btn = e.target.closest('[data-sl]');
      if (!btn) {
        const hitBlock = e.target.closest('.bs-sp-block.editable');
        paper.querySelectorAll('.bs-sp-block.tools-on').forEach(x => { if (x !== hitBlock) x.classList.remove('tools-on'); });
        if (hitBlock) hitBlock.classList.add('tools-on');
        return;
      }
      const block = btn.closest('.bs-sp-block');
      const k = block?.dataset.sk;
      if (!k) return;
      const L = ensureChartLayout(s, co.cols === 'auto');
      const act = btn.dataset.sl;
      if (act === 'more') {
        const m = btn.nextElementSibling;
        const willOpen = m.hidden;
        paper.querySelectorAll('.wsp-more').forEach(x => { x.hidden = true; });
        m.hidden = !willOpen;
        if (willOpen) block.addEventListener('mouseleave', () => { m.hidden = true; }, { once: true });
        return;
      }
      if (act === 'add-text') { addText(k); return; }
      if (act === 'remove' || act === 'del-text') {
        pushSnap();
        if (isText(k)) {
          L.order = L.order.filter(x => x !== k);
          delete L.texts[k]; delete L.fs[k]; delete L.w[k];
        } else if (k === 'keyChart') {
          co.keyChart = false;
          syncControls();
        } else {
          L.hidden[k] = true;
        }
        show();
        return;
      }
      keepToolsOpen(k);
      if (act === 'up' || act === 'down') {
        const vis = L.order.filter(x => x !== 'keyChart' && !L.hidden?.[x] && (co.cols === 'auto' || x !== 'grid2') && (s.instId === 'bells' || x !== 'bellsGuide') && (s.instId === 'bassguitar' || x !== 'bassGuide'));
        const pos = vis.indexOf(k);
        const swap = vis[pos + (act === 'up' ? -1 : 1)];
        if (swap) moveBlock(k, swap, act === 'down');
      } else if (act === 'smaller' || act === 'bigger') {
        const next = Number(L.fs[k] || 0) + (act === 'bigger' ? 1 : -1);
        if (STEP[next] !== undefined) {
          pushSnap();
          if (next === 0) delete L.fs[k]; else L.fs[k] = next;
          show();
        }
      } else if (act === 'width') {
        pushSnap();
        if (L.w[k] && L.w[k] < 95) delete L.w[k]; else L.w[k] = 75;
        show();
      } else if (act === 'kc-text') {
        pushSnap();
        co.keyChartText = !co.keyChartText;
        syncControls();
        show();
      } else if (act === 'kc-cols') {
        pushSnap();
        L.kcCols = L.kcCols === 2 ? 3 : L.kcCols === 3 ? 1 : 2;
        show();
      } else if (act === 'map-bigger' || act === 'map-smaller') {
        pushSnap();
        const delta = act === 'map-bigger' ? 2 : -2;
        L.kcMapW = clamp((L.kcMapW || 14) + delta * 0.65, 7, 22);
        L.kcMapH = clamp((L.kcMapH || 22) + delta, 9, 32);
        show();
      } else if (act === 'reset-one') {
        pushSnap();
        delete L.fs[k]; delete L.w[k];
        if (k === 'keyChart') { L.kcMapW = 14; L.kcMapH = 22; L.kcCols = 2; }
        show();
      }
    });

    // Drag-to-reorder sections
    let dragK = null;
    const DROPS = ['drop-top', 'drop-bottom'];
    const clearMarks = () => paper.querySelectorAll('.drop-top, .drop-bottom').forEach(x => x.classList.remove(...DROPS));
    paper.addEventListener('dragstart', e => {
      if (e.target.closest?.('[data-stb]')) { e.preventDefault(); return; }
      const b = e.target.closest?.('.bs-sp-block');
      if (!b || !b.dataset.sk || b.classList.contains('bs-sp-head')) return;
      dragK = b.dataset.sk;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', dragK);
      b.classList.add('dragging');
    });
    paper.addEventListener('dragover', e => {
      if (!dragK) return;
      const b = e.target.closest?.('.bs-sp-block');
      if (!b || !b.dataset.sk || b.classList.contains('bs-sp-head') || b.dataset.sk === dragK) return;
      e.preventDefault();
      const r = b.getBoundingClientRect();
      const mark = e.clientY > r.top + r.height / 2 ? 'drop-bottom' : 'drop-top';
      if (b.classList.contains(mark)) return;
      clearMarks();
      b.classList.add(mark);
    });
    paper.addEventListener('dragleave', e => { if (!paper.contains(e.relatedTarget)) clearMarks(); });
    paper.addEventListener('dragend', () => {
      dragK = null; clearMarks();
      paper.querySelectorAll('.dragging').forEach(x => x.classList.remove('dragging'));
    });
    paper.addEventListener('drop', e => {
      const b = e.target.closest?.('.bs-sp-block');
      if (!dragK || !b || !b.dataset.sk || b.classList.contains('bs-sp-head') || b.dataset.sk === dragK) return;
      e.preventDefault();
      const k = dragK; dragK = null; clearMarks();
      const r = b.getBoundingClientRect();
      moveBlock(k, b.dataset.sk, e.clientY > r.top + r.height / 2);
    });

    paper.addEventListener('pointerdown', e => {
      const block = e.target.closest('.bs-sp-block');
      if (block && !block.classList.contains('bs-sp-head')) block.draggable = !e.target.closest('[data-stb]');
    });

    paper.addEventListener('input', e => {
      const tb = e.target.closest('[data-stb]');
      if (!tb) return;
      if (!typed) typedBase = snap();
      typed = true;
      ensureChartLayout(s, co.cols === 'auto').texts[tb.dataset.stb] = tb.innerText.replace(/\n$/, '').slice(0, 1000);
    });
    paper.addEventListener('focusout', e => {
      if (!e.target.closest('[data-stb]') || !typed) return;
      const later = () => setTimeout(() => {
        if (typed && !document.activeElement?.closest?.('[data-stb]')) {
          if (typedBase && snap() !== typedBase) pushSnap(typedBase);
          typedBase = null;
          show();
        }
      });
      if (pressed) document.addEventListener('pointerup', later, { once: true, capture: true });
      else later();
    });

    ov.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        const openOpt = ov.querySelector('details.bs-pm-more[open]');
        if (openOpt) { openOpt.open = false; return; }
        close(ctx);
        return;
      }
      if (e.target.closest?.('[data-stb]')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && !e.target.closest?.('input, select, textarea')) {
        const pinned = paper.querySelector('.bs-sp-block.tools-on');
        const rm = pinned?.querySelector('[data-sl="remove"]');
        if (rm) { e.preventDefault(); rm.click(); return; }
      }
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); doUndo(); }
      else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); doRedo(); }
    });
    ov.querySelector('[data-fc="close"]').focus();
  }

  // ---------- Multi-Scale Printable Scale Sheets (5, 7, or 12 Concert Scales) ----------
  const SHEET_SETS = {
    5:  { label: 'Beginner 5 (B♭, E♭, F, A♭, C)', keys: ['Bb', 'Eb', 'F', 'Ab', 'C'] },
    7:  { label: 'Intermediate 7 (+ D♭, G)',      keys: ['Bb', 'Eb', 'F', 'Ab', 'C', 'Db', 'G'] },
    12: { label: 'All-State 12 Scales',           keys: ['Bb', 'Eb', 'F', 'Ab', 'C', 'Db', 'G', 'Gb', 'D', 'A', 'E', 'B'] },
  };

  function openScaleSheet(ctx, h) {
    close(ctx);
    const s = ctx.state;
    const bf = h.FING();
    if (!bf) return;
    const so = (s.sheetOpts ||= { set: '5', mode: s.mode === 'minor' ? 'minor' : 'major', pattern: s.pattern || 'oct1', timeSig: s.printOpts?.timeSig || 'none', fingerings: 'none', noteNames: false, repeatTop: !!s.printOpts?.repeatTop, arpeggio: !!s.printOpts?.arpeggio, name: s.printOpts?.name !== false, title: '', notes: '' });
    if (s.mode === 'minor' || s.mode === 'major') so.mode = s.mode;
    const sheetPatOpts = h.getPatternOptions ? h.getPatternOptions() : [
      { id: 'first5', label: 'First 5 Notes' },
      { id: 'oct1', label: '1 Octave' },
      { id: 'oct2', label: '2 Octaves' },
      { id: 'allstate', label: 'All-State' },
      { id: 'arp', label: 'Arpeggio' },
      { id: 'chrom', label: 'Chromatic' },
    ];

    const ov = document.createElement('div');
    ov.className = 'wb-overlay bs-print-overlay';
    ov.innerHTML = `<div class="wb-modal paper ws-page" role="dialog" aria-modal="true" aria-label="Print Scale Sheet">
      <div class="wb-modal-head">
        ${printTabsHTML('sheet', instHasAlts(ctx, h), !!s.studentMode)}
        <div class="bs-sp-head-btns">
          <button type="button" class="ws-btn" data-sh="close">Close</button>
        </div>
      </div>
      <div class="wsp-opts">
        <label class="wb-f">Scales
          <select data-sh="set">
            ${Object.entries(SHEET_SETS).map(([k, v]) => `<option value="${k}" ${so.set === k ? 'selected' : ''}>${h.esc(v.label)}</option>`).join('')}
          </select>
        </label>
        <label class="wb-f">Mode
          <select data-sh="mode">
            <option value="major" ${so.mode !== 'minor' ? 'selected' : ''}>Major</option>
            <option value="minor" ${so.mode === 'minor' ? 'selected' : ''}>Minor</option>
          </select>
        </label>
        <label class="wb-f">Pattern
          <select data-sh="pattern">
            ${sheetPatOpts.map(p => `<option value="${h.esc(p.id)}" ${so.pattern === p.id ? 'selected' : ''}>${h.esc(p.label)}</option>`).join('')}
          </select>
        </label>
        <label class="wb-f">Fingerings
          <select data-sh="fingerings">
            <option value="none" ${so.fingerings === 'none' ? 'selected' : ''}>None</option>
            <option value="asc" ${so.fingerings === 'asc' ? 'selected' : ''}>Ascending (1 → 8)</option>
          </select>
        </label>
        <details class="bs-pm-more">
          <summary>Options ▾</summary>
          <div class="bs-pm-more-body">
            <label class="wb-f">Time
              <select data-sh="timeSig">
                <option value="none" ${(!so.timeSig || so.timeSig === 'none') ? 'selected' : ''}>None</option>
                <option value="4/4" ${so.timeSig === '4/4' ? 'selected' : ''}>4/4</option>
                <option value="3/4" ${so.timeSig === '3/4' ? 'selected' : ''}>3/4</option>
                <option value="2/4" ${so.timeSig === '2/4' ? 'selected' : ''}>2/4</option>
              </select>
            </label>
            <label class="wb-f"><input type="checkbox" data-sh="repeatTop" ${so.repeatTop ? 'checked' : ''}> Repeat top note</label>
            <label class="wb-f"><input type="checkbox" data-sh="arpeggio" ${so.arpeggio ? 'checked' : ''}> Arpeggio</label>
            <label class="wb-f"><input type="checkbox" data-sh="noteNames" ${so.noteNames ? 'checked' : ''}> Letter names</label>
            <label class="wb-f"><input type="checkbox" data-sh="name" ${so.name !== false ? 'checked' : ''}> Name &amp; date</label>
          </div>
        </details>
        <button type="button" class="ws-btn primary" data-sh="print">Print / Save PDF</button>
      </div>
      <p class="wb-hint">Click the title to rename it. Choose “Save as PDF” in the print window to export.</p>
      <div class="wsp-paper wsp-doc"></div>
    </div>`;
    document.body.appendChild(ov);
    ctx.printEl = ov;
    const paper = ov.querySelector('.wsp-paper');

    const buildSheetHTML = (forPrint = false) => {
      const inst = bf.BY_ID[s.instId] || bf.INSTRUMENTS[0];
      const set = SHEET_SETS[so.set] || SHEET_SETS[5];
      const mode = so.mode === 'minor' ? 'minor' : 'major';
      const modeName = mode === 'minor' ? 'Natural Minor' : 'Major';
      const fo = { ...h.fingOpts(s, s.instId), octShift: 0 };
      const isWide = s.instId === 'bells' || s.instId === 'bassguitar';
      const isWW = !!window.BAND_WW_ART?.has(s.instId);
      const setCount = set.keys.length;
      // Maximize printable area cleanly without half-empty pages or overflow:
      // - Notation only: 5 -> 5/pg (1 pg), 7 -> 7/pg (1 pg), 12 -> 6/pg (2 balanced pgs)
      // - With fingerings: All-State (2 oct) -> 1/pg; Bells/Bass -> 1/pg (2/pg for first5);
      //   Woodwinds (1 row of 8) & Brass (4x2) -> 3/pg!
      const isLongPat = so.pattern === 'allstate' || so.pattern === 'oct2' || so.pattern === 'chrom';
      let perPage;
      if (so.fingerings === 'asc') {
        if (isLongPat) perPage = 1;
        else if (isWide) perPage = so.pattern === 'first5' ? 2 : 1;
        else perPage = 3;
      } else {
        perPage = setCount <= 7 ? setCount : 6;
      }
      const pages = [];
      for (let i = 0; i < setCount; i += perPage) {
        pages.push(set.keys.slice(i, i + perPage));
      }
      const defaultTitle = `${inst.name} — ${modeName} Scale Sheet`;
      const shownTitle = (so.title || '').trim() || defaultTitle;
      const editTitleAttr = forPrint ? '' : ' contenteditable="plaintext-only" data-sh-edit="title" title="Click to edit title"';
      return pages.map((chunk, pIdx) => {
        const rows = chunk.map((ck, j) => {
          const num = pIdx * perPage + j + 1;
          const wk = bf.writtenKeyFor(s.instId, ck, mode);
          const seq = bf.scaleFor(s.instId, ck, mode, so.pattern, fo);
          const asc = bf.ascendingUnique ? bf.ascendingUnique(seq) : seq;
          const noteNamesHTML = so.noteNames ? `
            <div style="font-size:10.5pt;font-weight:700;color:#000000;letter-spacing:0.04em;margin-top:2px">
              ${asc.map(n => h.esc(bf.prettyNote(n.note).replace(/-?\d+$/, ''))).join('  ·  ')}
            </div>` : '';
          // Woodwinds fit all 8 ascending diagrams in 1 row; 2-octave / All-State (15 notes) uses a balanced 5x3 grid;
          // brass uses 4x2 (or 5x3 for 15); bells/bass use 2 columns.
          const isLongScale = asc.length > 8;
          const fingCols = isWide ? 2 : (isLongScale ? 5 : (isWW && asc.length <= 8 ? asc.length : 4));
          const fingGap = isLongScale ? '14px 8px' : '6px 6px';
          const fingHTML = so.fingerings === 'asc' ? `
            <div class="bs-sh-fings" style="display:grid;grid-template-columns:repeat(${Math.min(fingCols, Math.max(2, asc.length))}, minmax(0, 1fr));gap:${fingGap};margin-top:${isLongScale ? '10px' : '4px'}">
              ${asc.map(n => `
                <div class="bs-strip-cell" style="border:none;padding:1px 1px">
                  <div style="font-size:10.5pt;font-weight:800;color:#000000;margin-bottom:1px">${h.esc(bf.prettyNote(n.note).replace(/-?\d+$/, ''))}</div>
                  ${h.renderFingeringSafe(s, s.instId, n.entry?.keys || [], { size: 'md', labels: false, print: true })}
                </div>`).join('')}
            </div>` : '';
          const showEnh = s.prefs ? !!s.prefs.showEnharmonicKeys : true;
          const ckLbl = h.keyDisplay ? h.keyDisplay(bf, ck, showEnh) : bf.prettyKey(ck);
          const wkLbl = h.keyDisplay ? h.keyDisplay(bf, wk.written, showEnh) : bf.prettyKey(wk.written);
          return `
            <div class="bs-sh-row">
              <div style="font-size:11.5pt;font-weight:800;color:#000000;margin-bottom:2px">
                ${num}. Concert ${h.esc(ckLbl)}
                ${wk.written !== ck ? `<span style="font-size:10.5pt;font-weight:600;margin-left:6px">(Written ${h.esc(wkLbl)})</span>` : ''}
              </div>
              <div class="bs-sh-staff" data-ck="${h.esc(ck)}"></div>
              ${noteNamesHTML}
              ${fingHTML}
            </div>`;
        }).join('');
        const spreadCls = (so.fingerings !== 'asc' && chunk.length >= 4) ? ' spread' : '';
        const headHTML = pIdx === 0
          ? `<div class="wsp-head">
              <h1><span${editTitleAttr}>${h.esc(shownTitle)}</span></h1>
              ${so.name !== false ? '<div class="wsp-name">Name <span></span> Date <span></span></div>' : ''}
            </div>`
          : `<div class="wsp-head">
              <h1 style="font-size:12.5pt">${h.esc(shownTitle)} <small>Page ${pIdx + 1} of ${pages.length}</small></h1>
            </div>`;
        return `<section class="wsp-page bs-tight-page" style="color:#000000">
          ${headHTML}
          <div class="bs-sh-page-body${spreadCls}">${rows}</div>
        </section>`;
      }).join('');
    };

    const drawSheetStaves = box => {
      if (!window.WS?.draw) return;
      const inst = bf.BY_ID[s.instId] || bf.INSTRUMENTS[0];
      const clef = inst.clef === 'bass' ? 'bass' : 'treble';
      const fo = { ...h.fingOpts(s, s.instId), octShift: 0 };
      const time = (!so.timeSig || so.timeSig === 'none') ? undefined : so.timeSig;
      box.querySelectorAll('.bs-sh-staff').forEach(el => {
        const ck = el.dataset.ck;
        const wk = bf.writtenKeyFor(s.instId, ck, so.mode);
        const ks = wk.keySig || wk.written;
        const keySig = ks && ks !== 'C' ? ks : undefined;
        const seq = applyPrintScaleOpts(bf.scaleFor(s.instId, ck, so.mode, so.pattern, fo), bf, s.instId, ck, so.mode, fo, so);
        const ns = seq.map(n => wsNote(n.note)).filter(Boolean);
        if (!ns.length) return;
        WS.draw(el, { clef, keySig, time, notes: ns.map(n => [n]), durs: scaleDursFor(ns.length, time) }, { width: Math.max(1400, ns.length * 64 + 340) });
        const svg = el.querySelector('svg');
        WS.print.trim?.(svg);
        if (svg) { svg.style.width = '100%'; svg.style.height = 'auto'; }
      });
      const isWideInst = ['trumpet', 'euph', 'tuba', 'horn', 'trombone', 'bells', 'bassguitar'].includes(s.instId);
      const isLongPat = so.pattern === 'allstate' || so.pattern === 'oct2' || so.pattern === 'chrom';
      const maxH = s.instId === 'bells' ? 110 : (s.instId === 'bassguitar' ? 165 : (isWideInst ? (isLongPat ? 120 : 78) : (isLongPat ? 228 : 168)));
      box.querySelectorAll('.bs-sh-fings .bs-strip-cell > svg').forEach(svg => {
        trimChartDiagramSvg(svg, s.instId, maxH);
      });
      addMarks(box);
    };

    const show = () => {
      paper.innerHTML = buildSheetHTML();
      drawSheetStaves(paper);
    };
    show();

    paper.addEventListener('input', e => {
      const ed = e.target.closest?.('[data-sh-edit]');
      if (!ed) return;
      so[ed.dataset.shEdit] = ed.innerText.replace(/\n$/, '').slice(0, 600);
    });
    ov.addEventListener('change', e => {
      const el = e.target.closest('[data-sh]');
      if (!el) return;
      const k = el.dataset.sh;
      so[k] = el.type === 'checkbox' ? el.checked : el.value;
      if (['timeSig', 'repeatTop', 'arpeggio', 'name'].includes(k)) {
        if (s.printOpts) s.printOpts[k] = so[k];
        if (k === 'name' && s.chartPrintOpts) s.chartPrintOpts.name = so[k];
        if (k === 'name' && s.altPrintOpts) s.altPrintOpts.name = so[k];
        h.savePrintPref?.(ctx, k, so[k]);
      }
      show();
    });
    ov.addEventListener('click', e => {
      if (handlePrintTabClick(e, ctx, h)) return;
      if (e.target === ov) { close(ctx); return; }
      const act = e.target.closest('[data-sh]')?.dataset.sh;
      if (act === 'close') close(ctx);
      else if (act === 'print') {
        window.WS.print.printWith(area => {
          area.innerHTML = buildSheetHTML(true);
          drawSheetStaves(area);
        });
      }
    });
    ov.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !e.target.closest?.('[data-sh-edit]')) {
        const openOpt = ov.querySelector('details.bs-pm-more[open]');
        if (openOpt) { openOpt.open = false; return; }
        close(ctx);
      }
    });
    ov.querySelector('[data-sh="close"]').focus();
  }

  // ---------- Printable Alternate Fingerings Guide (every alternate fingering + when to use it) ----------
  function openAlternatesPrint(ctx, h) {
    close(ctx);
    const s = ctx.state;
    const bf = h.FING();
    if (!bf) return;
    const ao = (s.altPrintOpts ||= { spelling: 'both', showKeys: false, name: s.printOpts?.name !== false, title: '' });

    const ov = document.createElement('div');
    ov.className = 'wb-overlay bs-print-overlay';
    ov.innerHTML = `<div class="wb-modal paper ws-page" role="dialog" aria-modal="true" aria-label="Print Alternate Fingerings">
      <div class="wb-modal-head">
        ${printTabsHTML('alts', true, !!s.studentMode)}
        <div class="bs-sp-head-btns">
          <button type="button" class="ws-btn" data-ap="close">Close</button>
        </div>
      </div>
      <div class="wsp-opts">
        <label class="wb-f">Accidentals
          <select data-ap="spelling">
            <option value="both" ${ao.spelling === 'both' ? 'selected' : ''}>Both (♯ / ♭)</option>
            <option value="sharp" ${ao.spelling === 'sharp' ? 'selected' : ''}>♯ Only</option>
            <option value="flat" ${ao.spelling === 'flat' ? 'selected' : ''}>♭ Only</option>
          </select>
        </label>
        <details class="bs-pm-more">
          <summary>Options ▾</summary>
          <div class="bs-pm-more-body">
            <label class="wb-f"><input type="checkbox" data-ap="showKeys" ${ao.showKeys ? 'checked' : ''}> Fingering text</label>
            <label class="wb-f"><input type="checkbox" data-ap="name" ${ao.name !== false ? 'checked' : ''}> Name &amp; date</label>
          </div>
        </details>
        <button type="button" class="ws-btn primary" data-ap="print">Print / Save PDF</button>
      </div>
      <p class="wb-hint">Click the title to rename it. Choose “Save as PDF” in the print window to export.</p>
      <div class="wsp-paper wsp-doc"></div>
    </div>`;
    document.body.appendChild(ov);
    ctx.printEl = ov;
    const paper = ov.querySelector('.wsp-paper');

    const getAltRows = () => {
      const notes = h.getAllNotesList ? h.getAllNotesList(s) : [];
      const rows = [];
      notes.forEach(n => {
        (n.norm?.alts || []).forEach(a => {
          rows.push({ note: n, alt: a });
        });
      });
      return rows;
    };

    const buildAltsHTML = (forPrint = false) => {
      const inst = bf.BY_ID[s.instId] || bf.INSTRUMENTS[0];
      const rows = getAltRows();
      const isWide = ['trumpet', 'euph', 'tuba', 'horn', 'trombone', 'bells', 'bassguitar'].includes(s.instId);
      const defaultTitle = `${inst.name} — Alternate Fingerings`;
      const shownTitle = (ao.title || '').trim() || defaultTitle;
      const editTitleAttr = forPrint ? '' : ' contenteditable="plaintext-only" data-ap-edit="title" title="Click to edit title"';
      if (!rows.length) {
        return `<section class="wsp-page bs-tight-page" style="color:#000000">
          <div class="wsp-head"><h1>${h.esc(shownTitle)}</h1></div>
          <p style="margin-top:16px">No alternate fingerings are listed for ${h.esc(inst.name)}.</p>
        </section>`;
      }
      // 12 compact cards per page (2 cols × 6 rows) fits comfortably inside 994px usable height.
      const perPage = isWide ? 10 : 12;
      const pages = [];
      for (let i = 0; i < rows.length; i += perPage) pages.push(rows.slice(i, i + perPage));
      return pages.map((chunk, pIdx) => {
        const cards = chunk.map((item, j) => {
          const idx = pIdx * perPage + j;
          const pair = chartNotePair(item.note, ao.spelling);
          const lbl = pair.map(x => bf.prettyNote(x).replace(/-?\d+$/, '')).join(' / ');
          const diag = h.renderFingeringSafe(s, s.instId, item.alt.keys || [], { size: 'md', labels: false, print: true });
          const keysLbl = ao.showKeys ? h.formatKeysLabel(s.instId, item.alt.keys || []) : '';
          return `
            <div class="bs-alt-card">
              <div class="bs-alt-note-col">
                <div class="bs-alt-nstaff" data-ai="${idx}"></div>
                <div class="bs-alt-note-lbl">${h.esc(lbl)}</div>
              </div>
              <div class="bs-alt-diag${isWide ? ' wide' : ''}">${diag}</div>
              <div class="bs-alt-info">
                <div class="bs-alt-title">${h.esc(item.alt.label || 'Alternate')}</div>
                ${item.alt.when ? `<div class="bs-alt-when">${h.esc(item.alt.when)}</div>` : ''}
                ${keysLbl ? `<div class="bs-alt-keys">${h.esc(keysLbl)}</div>` : ''}
              </div>
            </div>`;
        }).join('');
        const headHTML = pIdx === 0
          ? `<div class="wsp-head">
              <h1><span${editTitleAttr}>${h.esc(shownTitle)}</span></h1>
              ${ao.name !== false ? '<div class="wsp-name">Name <span></span> Date <span></span></div>' : ''}
            </div>`
          : `<div class="wsp-head">
              <h1 style="font-size:12.5pt">${h.esc(shownTitle)} <small>Page ${pIdx + 1} of ${pages.length}</small></h1>
            </div>`;
        return `<section class="wsp-page bs-tight-page" style="color:#000000">
          ${headHTML}
          <div class="bs-alt-grid">${cards}</div>
        </section>`;
      }).join('');
    };

    const drawAltsStaves = box => {
      const inst = bf.BY_ID[s.instId] || bf.INSTRUMENTS[0];
      const clef = inst.clef === 'bass' ? 'bass' : 'treble';
      const rows = getAltRows();
      const isWide = ['trumpet', 'euph', 'tuba', 'horn', 'trombone', 'bells', 'bassguitar'].includes(s.instId);
      box.querySelectorAll('.bs-alt-nstaff').forEach(el => {
        const item = rows[Number(el.dataset.ai)];
        if (!item) return;
        const pair = chartNotePair(item.note, ao.spelling).map(wsNote).filter(Boolean);
        if (!pair.length) return;
        drawMiniStaff(el, clef, pair, pair.length > 1 ? 124 : 102);
      });
      const maxH = isWide ? 78 : 118;
      box.querySelectorAll('.bs-alt-diag svg').forEach(svg => {
        trimChartDiagramSvg(svg, s.instId, maxH);
        if (!isWide) {
          try {
            const b = svg.getBBox();
            if (b && b.width > 0 && b.height > 0) {
              const p = 2;
              svg.setAttribute('viewBox', `${(b.x - p).toFixed(1)} ${(b.y - p).toFixed(1)} ${(b.width + 2 * p).toFixed(1)} ${(b.height + 2 * p).toFixed(1)}`);
            }
          } catch {}
          svg.style.height = '118px';
          svg.style.width = 'auto';
        } else {
          svg.style.width = '134px';
          svg.style.height = 'auto';
        }
      });
      addMarks(box);
    };

    const show = () => {
      paper.innerHTML = buildAltsHTML(false);
      drawAltsStaves(paper);
    };
    show();

    paper.addEventListener('input', e => {
      const ed = e.target.closest?.('[data-ap-edit="title"]');
      if (ed) ao.title = ed.innerText.replace(/\n$/, '').slice(0, 120);
    });
    ov.addEventListener('change', e => {
      const el = e.target.closest('[data-ap]');
      if (!el) return;
      const k = el.dataset.ap;
      ao[k] = el.type === 'checkbox' ? el.checked : el.value;
      if (k === 'name') {
        if (s.printOpts) s.printOpts.name = ao.name;
        if (s.sheetOpts) s.sheetOpts.name = ao.name;
        if (s.chartPrintOpts) s.chartPrintOpts.name = ao.name;
        h.savePrintPref?.(ctx, 'name', ao.name);
      }
      show();
    });
    ov.addEventListener('click', e => {
      if (handlePrintTabClick(e, ctx, h)) return;
      if (e.target === ov || e.target.closest('[data-ap="close"]')) { close(ctx); return; }
      if (e.target.closest('[data-ap="print"]')) {
        window.WS.print.printWith(area => {
          area.innerHTML = buildAltsHTML(true);
          drawAltsStaves(area);
        });
      }
    });
    ov.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !e.target.closest?.('[data-ap-edit]')) {
        const openOpt = ov.querySelector('details.bs-pm-more[open]');
        if (openOpt) { openOpt.open = false; return; }
        close(ctx);
      }
    });
    ov.querySelector('[data-ap="close"]').focus();
  }

  window.BAND_STRIP_PRINT = { open, openChart, openScaleSheet, openAlternatesPrint, close };
})();
