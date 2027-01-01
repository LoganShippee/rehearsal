'use strict';
/* Rehearsal Scan & Fix — Live scan PDF/image preview, SVG overlays,
   manual flag markers, mini-score preview, and preview audio playback. */

window.sfCreateScanLivePreview = function sfCreateScanLivePreview(uiCtx) {
  const { host, state, client, livePreviewCtl } = uiCtx;
  const { hEsc, unlockAudioContext } = window.SF_UI_HELPERS;

  function getLiveAspectH() {
    const d = state.liveContentDims;
    if (d && d.w > 0 && d.h > 0) return (d.h / d.w) * 100;
    return 129.4;
  }

  function syncLiveSheetBounds(contentW, contentH) {
    const frame = host.querySelector('#sf-live-frame');
    const sheet = host.querySelector('#sf-live-sheet');
    if (!frame || !sheet) return;
    if (!contentW || !contentH) {
      sheet.style.width = '100%';
      sheet.style.height = '100%';
      return;
    }
    const prev = state.liveContentDims;
    const ratioChanged = !prev || Math.abs((prev.h / prev.w) - (contentH / contentW)) > 0.005;
    state.liveContentDims = { w: contentW, h: contentH };
    const fw = frame.clientWidth || 0;
    const fh = frame.clientHeight || 0;
    if (fw <= 0 || fh <= 0) return;
    const scale = Math.min(fw / contentW, fh / contentH);
    sheet.style.width = `${Math.max(1, Math.round(contentW * scale))}px`;
    sheet.style.height = `${Math.max(1, Math.round(contentH * scale))}px`;
    if (ratioChanged && state.screen === 'scanning') {
      const ls = state.liveScan;
      const total = uiCtx.getLiveScanTotal();
      const viewPage = Math.max(1, Math.min(total, Number(state.liveViewPage) || 1));
      const pageMeta = ls?.pageMetas?.get(viewPage) || null;
      const activeBox = uiCtx.getActiveBoxOnPage(viewPage);
      const useZoom = !!activeBox && state.liveZoomToBar;
      const isReading = !!(ls && ls.active && Number(ls.currentPage) === viewPage && !ls.loadedPages.has(viewPage));
      renderLiveOverlaySVG(pageMeta, activeBox, useZoom, viewPage, isReading);
    }
  }

  function getManualFlagId(pageNum, localMi) {
    return `manual-p${Number(pageNum) || 1}-m${Number(localMi) || 0}`;
  }

  function isManualLiveFlagged(pageNum, localMi) {
    const id = getManualFlagId(pageNum, localMi);
    return (state.quickCheckDecisions || []).some(d => d && d.id === id);
  }

  function getLiveAutoFlagId(pageNum, localMi) {
    return `live-flag-p${Number(pageNum) || 1}-m${Number(localMi) || 0}`;
  }

  function getLiveAutoFlagDecision(pageNum, localMi) {
    const id = getLiveAutoFlagId(pageNum, localMi);
    return (state.quickCheckDecisions || []).find(d => d && d.id === id) || null;
  }

  function setLiveAutoFlagVerdict(pageNum, localMi, measureNumber, rule, verdict) {
    const p = Number(pageNum) || 1;
    const mi = Number(localMi) || 0;
    const mNum = measureNumber != null && measureNumber !== '' ? String(measureNumber) : String(mi + 1);
    const id = getLiveAutoFlagId(p, mi);
    const filtered = (state.quickCheckDecisions || []).filter(d => !d || d.id !== id);
    if (verdict === 'undo') {
      state.quickCheckDecisions = filtered;
    } else {
      state.quickCheckDecisions = filtered.concat([{
        id,
        page: p,
        localMeasureIndex: mi,
        measureNumber: mNum,
        rule: rule || 'live_flag',
        autoAccepted: false,
        verdict: verdict === 'confirmed' ? 'confirmed' : 'needs_fix',
        question: `Page ${uiCtx.getLivePdfPageNumber(p)}, bar ${mNum}: Reviewed during scan.`,
        actionLabel: verdict === 'confirmed' ? 'Looks right' : 'Kept for editor',
        fixOp: null
      }]);
      toast(verdict === 'confirmed'
        ? `Cleared flag on page ${uiCtx.getLivePdfPageNumber(p)}, bar ${mNum}`
        : `Kept page ${uiCtx.getLivePdfPageNumber(p)}, bar ${mNum} flagged for the editor`);
    }
    uiCtx.updateQuickCheckCardDOM(true);
    uiCtx.updateLiveStripAndCaption();
    renderLivePreviewPage();
  }

  function toggleManualLiveFlag(pageNum, localMi, measureNumber) {
    const p = Number(pageNum) || 1;
    const mi = Number(localMi) || 0;
    const mNum = measureNumber != null && measureNumber !== '' ? String(measureNumber) : String(mi + 1);
    const id = getManualFlagId(p, mi);
    const list = state.quickCheckDecisions || [];
    const exists = list.some(d => d && d.id === id);
    if (exists) {
      state.quickCheckDecisions = list.filter(d => !d || d.id !== id);
      toast(`Unflagged page ${uiCtx.getLivePdfPageNumber(p)}, bar ${mNum}`);
    } else {
      state.quickCheckDecisions = list.concat([{
        id,
        page: p,
        localMeasureIndex: mi,
        measureNumber: mNum,
        rule: 'manual_flag',
        autoAccepted: false,
        verdict: 'needs_fix',
        question: `Page ${uiCtx.getLivePdfPageNumber(p)}, bar ${mNum}: Flagged by you for review.`,
        actionLabel: 'Flagged by you',
        fixOp: null
      }]);
      toast(`Flagged page ${uiCtx.getLivePdfPageNumber(p)}, bar ${mNum} for review`);
    }
    uiCtx.updateQuickCheckCardDOM(true);
    uiCtx.updateLiveStripAndCaption();
    renderLivePreviewPage();
  }

  function renderLiveOverlaySVG(pageMeta, activeBox, isCropped, viewPage, isReadingThisPage) {
    const overlay = host.querySelector('#sf-live-overlay');
    if (!overlay) return;
    if (isCropped) {
      overlay.innerHTML = '';
      return;
    }
    const aspectH = getLiveAspectH();
    overlay.setAttribute('viewBox', `0 0 100 ${aspectH.toFixed(2)}`);
    overlay.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    const ls = state.liveScan;
    const showDetails = state.liveShowDetails !== false;
    const parts = [];

    if (isReadingThisPage && ls?.livePreview && Number(ls.livePreview.page) === Number(viewPage)) {
      const lp = ls.livePreview;
      const staffBoxes = Array.isArray(lp.staffBoxes) ? lp.staffBoxes : [];
      const staffIdx = Number(lp.staffIndex) || 0;
      const staffDone = Number(lp.staffDone) || 0;
      if (staffBoxes.length > 0) {
        for (let i = 0; i < staffBoxes.length; i++) {
          const sb = staffBoxes[i];
          if (!sb) continue;
          const x = (Number(sb.x) || 0) * 100;
          const y = (Number(sb.y) || 0) * aspectH;
          const w = (Number(sb.w) || 0) * 100;
          const h = (Number(sb.h) || 0) * aspectH;
          if (w <= 0 || h <= 0) continue;
          let cls = 'sf-live-staff queued';
          if (i < staffDone) cls = 'sf-live-staff done';
          else if (staffIdx > 0 && i === staffIdx - 1) cls = 'sf-live-staff active';
          parts.push(`<rect class="${cls}" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="0.6"/>`);
        }
      }
      if (showDetails && Array.isArray(lp.noteDots) && lp.noteDots.length) {
        for (const nd of lp.noteDots) {
          if (!nd) continue;
          const cx = (Number(nd.x) || 0) * 100;
          const cy = (Number(nd.y) || 0) * aspectH;
          parts.push(`<circle class="sf-live-note live" cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="0.62"/>`);
        }
      }
    } else if (pageMeta) {
      const pageFlags = ls?.pageFlags?.get(viewPage) || null;
      const qcByLocal = new Map();
      for (const q of (state.quickCheckQueue || [])) {
        if (q && Number(q.page) === Number(viewPage)) {
          qcByLocal.set(Number(q.localMeasureIndex), q);
        }
      }

      const mBoxes = Array.isArray(pageMeta.measureBoxes) ? pageMeta.measureBoxes : [];
      if (mBoxes.length && showDetails) {
        for (const mb of mBoxes) {
          if (!mb) continue;
          const x = (Number(mb.x) || 0) * 100;
          const y = (Number(mb.y) || 0) * aspectH;
          const w = (Number(mb.w) || 0) * 100;
          const h = (Number(mb.h) || 0) * aspectH;
          if (w <= 0 || h <= 0) continue;
          const mi = Number(mb.measureIndex);
          const mNum = mb.measureNumber != null ? String(mb.measureNumber) : String(mi + 1);
          const fm = pageFlags?.measures?.[mi];
          const findings = (fm && Array.isArray(fm.findings)) ? fm.findings.filter(f => f && !f.advisory) : [];
          const autoDec = getLiveAutoFlagDecision(viewPage, mi);
          const isCleared = !!(autoDec && autoDec.verdict === 'confirmed');
          const hasFlag = findings.length > 0 && !isCleared;
          const isManual = isManualLiveFlagged(viewPage, mi) || !!(autoDec && autoDec.verdict === 'needs_fix');
          const qcItem = qcByLocal.get(mi) || null;
          const cls = isManual
            ? 'sf-live-bar user-flag'
            : ((qcItem || hasFlag) ? 'sf-live-bar warn' : 'sf-live-bar clean');
          const tip = isManual
            ? `Bar ${mNum} — Flagged for review (click to unflag)`
            : (qcItem
              ? `Bar ${mNum} — ${qcItem.question}`
              : (hasFlag
                ? `Bar ${mNum} — ${findings[0].message || 'Check this bar'} (click to flag)`
                : `Bar ${mNum} — Click to flag for review`));
          const qcAttr = qcItem ? ` data-sf-live-qc="${hEsc(qcItem.id)}" style="pointer-events:auto;cursor:pointer"` : '';
          parts.push(`<rect class="${cls}" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="0.5"${qcAttr}><title>${hEsc(tip)}</title></rect>`);
          if (state.liveSpotlight && state.liveSpotlight.page === viewPage && state.liveSpotlight.measureIndex === mi) {
            parts.push(`<rect class="sf-live-box" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="0.6"/>`);
          }
        }
      } else if (Array.isArray(pageMeta.staffBoxes)) {
        for (const sb of pageMeta.staffBoxes) {
          if (!sb) continue;
          const x = (Number(sb.x) || 0) * 100;
          const y = (Number(sb.y) || 0) * aspectH;
          const w = (Number(sb.w) || 0) * 100;
          const h = (Number(sb.h) || 0) * aspectH;
          if (w <= 0 || h <= 0) continue;
          parts.push(`<rect class="sf-live-band clean" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="0.8"/>`);
        }
      }

      if (showDetails && Array.isArray(pageMeta.wordBoxes) && pageMeta.wordBoxes.length) {
        for (const wb of pageMeta.wordBoxes) {
          if (!wb) continue;
          const x = (Number(wb.x) || 0) * 100;
          const y = (Number(wb.y) || 0) * aspectH;
          const w = (Number(wb.w) || 0) * 100;
          const h = (Number(wb.h) || 0) * aspectH;
          if (w <= 0 || h <= 0) continue;
          parts.push(`<rect class="sf-live-word" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="0.35"/>`);
        }
      }

      if (showDetails && Array.isArray(pageMeta.noteDots) && pageMeta.noteDots.length) {
        for (const nd of pageMeta.noteDots) {
          if (!nd) continue;
          const cx = (Number(nd.x) || 0) * 100;
          const cy = (Number(nd.y) || 0) * aspectH;
          const pCls = `p${Math.min(3, Math.max(0, Number(nd.p) || 0))}`;
          parts.push(`<circle class="sf-live-note ${pCls}" cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="0.62"/>`);
        }
      }
    }

    if (activeBox) {
      const x = activeBox.x * 100;
      const y = activeBox.y * aspectH;
      const w = activeBox.w * 100;
      const h = activeBox.h * aspectH;
      parts.push(`<rect class="sf-live-box" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="0.8"/>`);
    }
    overlay.innerHTML = parts.join('');
  }

  async function renderLivePreviewPage() {
    const canvas = host.querySelector('#sf-live-canvas');
    const img = host.querySelector('#sf-live-img');
    const sweep = host.querySelector('#sf-live-sweep');
    const tag = host.querySelector('#sf-live-box-tag');
    const zoomBtn = host.querySelector('#sf-live-zoom-btn');
    const detailsBtn = host.querySelector('#sf-live-details-btn');
    if (!canvas || !img) return;
    const mySeq = (state.liveRenderSeq = (state.liveRenderSeq || 0) + 1);
    const superseded = () => state.destroyed || state.screen !== 'scanning' || mySeq !== state.liveRenderSeq;

    const ls = state.liveScan;
    const total = uiCtx.getLiveScanTotal();
    const viewPage = Math.max(1, Math.min(total, Number(state.liveViewPage) || 1));
    const pageMeta = ls?.pageMetas?.get(viewPage) || null;
    const activeItem = uiCtx.getActiveQuickCheckItem();
    const activeBox = uiCtx.getActiveBoxOnPage(viewPage);
    const canZoom = !!activeBox;
    const useZoom = canZoom && state.liveZoomToBar;

    if (zoomBtn) {
      zoomBtn.hidden = !canZoom;
      zoomBtn.textContent = useZoom ? 'Full page' : 'Zoom to bar';
      zoomBtn.setAttribute('aria-pressed', String(useZoom));
    }

    const hasRichOverlay = !!(
      (pageMeta && ((pageMeta.noteDots && pageMeta.noteDots.length) || (pageMeta.wordBoxes && pageMeta.wordBoxes.length) || (pageMeta.measureBoxes && pageMeta.measureBoxes.length)))
      || (ls?.livePreview && Number(ls.livePreview.page) === viewPage && ls.livePreview.noteDots?.length)
    );
    if (detailsBtn) {
      detailsBtn.hidden = !hasRichOverlay || useZoom;
      const on = state.liveShowDetails !== false;
      detailsBtn.classList.toggle('on', on);
      detailsBtn.setAttribute('aria-pressed', String(on));
      const hasWords = !!(pageMeta && pageMeta.wordBoxes && pageMeta.wordBoxes.length);
      detailsBtn.textContent = hasWords ? 'Notes & words' : 'Notes & bars';
    }

    if (tag) {
      if (activeItem && Number(activeItem.page) === viewPage && activeBox) {
        tag.hidden = false;
        tag.textContent = `PDF \u00b7 Page ${uiCtx.getLivePdfPageNumber(viewPage)}, ${uiCtx.getBarLabelForItem(activeItem)}`;
      } else {
        tag.hidden = true;
      }
    }

    const isReadingThisPage = !!(ls && ls.active && Number(ls.currentPage) === viewPage && !ls.loadedPages.has(viewPage));
    renderLiveOverlaySVG(pageMeta, activeBox, useZoom, viewPage, isReadingThisPage);
    if (sweep) sweep.hidden = !isReadingThisPage || useZoom;
    if (state.liveContentDims && !useZoom) {
      syncLiveSheetBounds(state.liveContentDims.w, state.liveContentDims.h);
    }

    const boxKey = useZoom && activeBox
      ? `${activeBox.x.toFixed(3)},${activeBox.y.toFixed(3)},${activeBox.w.toFixed(3)},${activeBox.h.toFixed(3)}`
      : 'full';
    const srcKind = (state.fileKind === 'pdf' && state.pdfDoc) ? 'pdf' : 'img';
    const renderKey = `${state.jobId}:${srcKind}:${viewPage}:${boxKey}`;

    if (srcKind === 'pdf' && state.pdfDoc) {
      img.hidden = true;
      canvas.hidden = false;
      uiCtx.cancelLiveRenderTask();
      if (state.liveCropCacheKey === renderKey) return;
      const pdfPageNum = Math.max(1, Math.min(state.pdfDoc.numPages || 1, uiCtx.getLivePdfPageNumber(viewPage)));
      try {
        const page = await state.pdfDoc.getPage(pdfPageNum);
        if (superseded()) return;
        const vp1 = page.getViewport({ scale: 1 });
        if (useZoom && activeBox) {
          const padX = 0.06;
          const padY = 0.08;
          const rx = Math.max(0, activeBox.x - padX);
          const ry = Math.max(0, activeBox.y - padY);
          const rw = Math.min(1 - rx, activeBox.w + padX * 2);
          const rh = Math.min(1 - ry, activeBox.h + padY * 2);
          const desiredScale = Math.min(3.0, Math.max(2.2, 1600 / Math.max(1, vp1.width * rw)));
          const maxDimScale = 2200 / Math.max(1, vp1.width, vp1.height);
          const renderScale = Math.min(desiredScale, Math.max(1.2, maxDimScale));
          const fullVp = page.getViewport({ scale: renderScale });
          const off = document.createElement('canvas');
          off.width = Math.max(1, Math.round(fullVp.width));
          off.height = Math.max(1, Math.round(fullVp.height));
          const offCtx = off.getContext('2d');
          offCtx.fillStyle = '#ffffff';
          offCtx.fillRect(0, 0, off.width, off.height);
          const task = page.render({ canvasContext: offCtx, viewport: fullVp });
          state.liveRenderTask = task;
          await task.promise;
          if (superseded()) return;
          state.liveRenderTask = null;

          const sx = Math.max(0, Math.floor(rx * off.width));
          const sy = Math.max(0, Math.floor(ry * off.height));
          const sw = Math.max(1, Math.min(off.width - sx, Math.ceil(rw * off.width)));
          const sh = Math.max(1, Math.min(off.height - sy, Math.ceil(rh * off.height)));
          canvas.width = sw;
          canvas.height = sh;
          const c2d = canvas.getContext('2d');
          c2d.fillStyle = '#ffffff';
          c2d.fillRect(0, 0, sw, sh);
          c2d.drawImage(off, sx, sy, sw, sh, 0, 0, sw, sh);

          const hx = ((activeBox.x * off.width) - sx);
          const hy = ((activeBox.y * off.height) - sy);
          const hw = activeBox.w * off.width;
          const hh = activeBox.h * off.height;
          c2d.save();
          c2d.strokeStyle = '#3b6cf6';
          c2d.lineWidth = Math.max(2, Math.round(Math.min(sw, sh) * 0.008));
          c2d.fillStyle = 'rgba(59, 108, 246, 0.08)';
          c2d.fillRect(hx, hy, hw, hh);
          c2d.strokeRect(hx, hy, hw, hh);
          c2d.restore();
          syncLiveSheetBounds(sw, sh);
          state.liveCropCacheKey = renderKey;
        } else {
          const frame = host.querySelector('#sf-live-frame');
          const targetW = Math.max(300, (frame?.clientWidth || 440) * Math.min(2, window.devicePixelRatio || 1));
          const scale = Math.min(2.2, targetW / Math.max(1, vp1.width));
          const vp = page.getViewport({ scale });
          const off = document.createElement('canvas');
          off.width = Math.max(1, Math.round(vp.width));
          off.height = Math.max(1, Math.round(vp.height));
          const offCtx = off.getContext('2d');
          offCtx.fillStyle = '#ffffff';
          offCtx.fillRect(0, 0, off.width, off.height);
          const task = page.render({ canvasContext: offCtx, viewport: vp });
          state.liveRenderTask = task;
          await task.promise;
          if (superseded()) return;
          state.liveRenderTask = null;
          canvas.width = off.width;
          canvas.height = off.height;
          const c2d = canvas.getContext('2d');
          c2d.fillStyle = '#ffffff';
          c2d.fillRect(0, 0, canvas.width, canvas.height);
          c2d.drawImage(off, 0, 0);
          syncLiveSheetBounds(canvas.width, canvas.height);
          state.liveCropCacheKey = renderKey;
        }
      } catch (err) {
        if (superseded()) return;
        if (err && err.name === 'RenderingCancelledException') return;
        state.liveRenderTask = null;
      }
      return;
    }

    const imgUrl = (pageMeta && state.jobId && client && typeof client.partialPageImageUrl === 'function' && state.liveImageFailedKey !== `${state.jobId}:${viewPage}`)
      ? client.partialPageImageUrl(state.jobId, viewPage)
      : (state.fileObjectUrl || (state.jobId && client ? client.originalUrl(state.jobId) : ''));

    if (!imgUrl) {
      canvas.hidden = true;
      img.hidden = true;
      return;
    }

    if (useZoom && activeBox) {
      img.hidden = true;
      canvas.hidden = false;
      if (state.liveCropCacheKey === renderKey) return;
      const loader = new Image();
      loader.crossOrigin = 'anonymous';
      loader.onload = () => {
        if (superseded()) return;
        const iw = loader.naturalWidth || 1;
        const ih = loader.naturalHeight || 1;
        const padX = 0.06;
        const padY = 0.08;
        const rx = Math.max(0, activeBox.x - padX);
        const ry = Math.max(0, activeBox.y - padY);
        const rw = Math.min(1 - rx, activeBox.w + padX * 2);
        const rh = Math.min(1 - ry, activeBox.h + padY * 2);
        const sx = Math.floor(rx * iw);
        const sy = Math.floor(ry * ih);
        const sw = Math.max(1, Math.min(iw - sx, Math.ceil(rw * iw)));
        const sh = Math.max(1, Math.min(ih - sy, Math.ceil(rh * ih)));
        canvas.width = sw;
        canvas.height = sh;
        const c2d = canvas.getContext('2d');
        c2d.fillStyle = '#ffffff';
        c2d.fillRect(0, 0, sw, sh);
        c2d.drawImage(loader, sx, sy, sw, sh, 0, 0, sw, sh);
        c2d.strokeStyle = '#3b6cf6';
        c2d.lineWidth = Math.max(2, Math.round(Math.min(sw, sh) * 0.01));
        c2d.fillStyle = 'rgba(59, 108, 246, 0.08)';
        const hx = (activeBox.x * iw) - sx;
        const hy = (activeBox.y * ih) - sy;
        c2d.fillRect(hx, hy, activeBox.w * iw, activeBox.h * ih);
        c2d.strokeRect(hx, hy, activeBox.w * iw, activeBox.h * ih);
        syncLiveSheetBounds(sw, sh);
        state.liveCropCacheKey = renderKey;
      };
      loader.onerror = () => {
        if (superseded()) return;
        if (state.liveImageFailedKey !== `${state.jobId}:${viewPage}`) {
          state.liveImageFailedKey = `${state.jobId}:${viewPage}`;
          state.liveCropCacheKey = '';
        }
      };
      loader.src = imgUrl;
    } else {
      canvas.hidden = true;
      img.hidden = false;
      img.onerror = () => {
        if (superseded()) return;
        if (state.liveImageFailedKey !== `${state.jobId}:${viewPage}`) {
          state.liveImageFailedKey = `${state.jobId}:${viewPage}`;
          const fallback = state.fileObjectUrl || (state.jobId && client ? client.originalUrl(state.jobId) : '');
          if (fallback && img.getAttribute('src') !== fallback) img.src = fallback;
        }
      };
      img.onload = () => {
        if (superseded()) return;
        if (img.naturalWidth && img.naturalHeight) {
          syncLiveSheetBounds(img.naturalWidth, img.naturalHeight);
        }
      };
      if (img.getAttribute('src') !== imgUrl) {
        img.src = imgUrl;
      } else if (img.complete && img.naturalWidth && img.naturalHeight) {
        syncLiveSheetBounds(img.naturalWidth, img.naturalHeight);
      }
      state.liveCropCacheKey = renderKey;
    }
  }

  async function renderQuickCheckMiniScore(item) {
    const container = host.querySelector('#sf-qc-score');
    if (!container || !item) return;
    const rev = state.quickCheckTweakRev[item.id] || 0;
    const key = `${item.id}:${rev}`;
    if (state.quickCheckRenderedKey === key && container.querySelector('svg')) return;
    const mySeq = (state.quickCheckRenderSeq = (state.quickCheckRenderSeq || 0) + 1);
    const qcSuperseded = () => {
      if (state.destroyed || state.screen !== 'scanning' || mySeq !== state.quickCheckRenderSeq) return true;
      const cur = uiCtx.getActiveQuickCheckItem();
      return !cur || cur.id !== item.id || (state.quickCheckTweakRev[item.id] || 0) !== rev;
    };

    const working = uiCtx.getQuickCheckWorkingModel(item);
    const previewMeasures = uiCtx.getQuickCheckPreviewMeasures(item);
    if (!working || !previewMeasures.length || typeof sfBuildMiniPreviewXml !== 'function') {
      container.innerHTML = '<div class="sf-qc-note">Preview unavailable for this bar.</div>';
      return;
    }
    const xml = sfBuildMiniPreviewXml(working, previewMeasures);
    if (!xml) {
      container.innerHTML = '<div class="sf-qc-note">Preview unavailable for this bar.</div>';
      return;
    }

    try {
      if (typeof loadOnce === 'function') await loadOnce('vendor/osmd.min.js');
      if (qcSuperseded()) return;
      const liveContainer = host.querySelector('#sf-qc-score');
      if (!liveContainer) return;
      const O = window.opensheetmusicdisplay;
      if (!O || !O.OpenSheetMusicDisplay) {
        liveContainer.innerHTML = '<div class="sf-qc-note">Score preview is not available.</div>';
        return;
      }
      if (!state.qcOsmd || state.qcOsmd.container !== liveContainer) {
        liveContainer.innerHTML = '';
        state.qcOsmd = new O.OpenSheetMusicDisplay(liveContainer, {
          autoResize: false,
          backend: 'svg',
          drawTitle: false,
          drawSubtitle: false,
          drawComposer: false,
          drawPartNames: true,
          drawMeasureNumbers: true,
          drawMetronomeMarks: false,
          drawCredits: false,
          renderSingleHorizontalStaffline: false
        });
        if (state.qcOsmd.EngravingRules) state.qcOsmd.EngravingRules.TupletNumberLimitConsecutiveRepetitions = false;
      }
      await state.qcOsmd.load(xml);
      spDropInventedRepeat(state.qcOsmd, xml);
      if (qcSuperseded()) return;
      state.qcOsmd.zoom = 0.72;
      state.qcOsmd.render();
      state.quickCheckRenderedKey = key;
    } catch {
      if (qcSuperseded()) return;
      const liveContainer = host.querySelector('#sf-qc-score');
      if (liveContainer) {
        liveContainer.innerHTML = '<div class="sf-qc-note">Could not render a mini-score preview for this bar.</div>';
      }
    }
  }

  async function listenQuickCheckItem(item) {
    if (!item) return;
    if (livePreviewCtl.playing) {
      uiCtx.stopLivePreview();
      return;
    }
    uiCtx.stopLivePreview();
    const myToken = state.livePreviewToken;
    const working = uiCtx.getQuickCheckWorkingModel(item);
    const previewMeasures = uiCtx.getQuickCheckPreviewMeasures(item);
    if (!working || !previewMeasures.length || typeof sfModelToPlaybackScore !== 'function') {
      toast('Preview audio is unavailable.');
      return;
    }
    if (typeof spPianoReady !== 'function' || typeof spPlay !== 'function') {
      toast('Piano playback is unavailable.');
      return;
    }
    const sc = sfModelToPlaybackScore(working);
    const firstMi = previewMeasures[0];
    const lastMi = previewMeasures[previewMeasures.length - 1];
    const firstIdx = sc?.perf?.findIndex(x => x.w === firstMi) ?? -1;
    const pmFirst = firstIdx >= 0 ? sc.perf[firstIdx] : null;
    const pmLast = firstIdx >= 0 ? sc.perf.slice(firstIdx).find(x => x.w === lastMi) : null;
    const mFirst = sc?.measures?.[firstMi];
    const mLast = sc?.measures?.[lastMi];
    if (!mFirst || !mLast) {
      toast('No notes to play in this bar.');
      return;
    }
    const rStart = pmFirst ? pmFirst.start : mFirst.start;
    const rEnd = pmLast ? (pmLast.start + pmLast.len) : (pmFirst ? (pmFirst.start + pmFirst.len) : (mLast.start + mLast.len));
    const evs = (sc.events || []).filter(e => e.m >= firstMi && e.m <= lastMi);
    const spk = (sc.pspokenEvents || sc.spokenEvents || []).filter(e => e.m >= firstMi && e.m <= lastMi);
    if (!evs.length && !spk.length) {
      toast('No notes to play in this bar.');
      return;
    }

    const ctx = unlockAudioContext();
    try {
      await spPianoReady(evs.map(e => e.midi));
      if (state.destroyed || state.screen !== 'scanning' || state.livePreviewToken !== myToken) return;
      const cur = uiCtx.getActiveQuickCheckItem();
      if (!cur || cur.id !== item.id) return;
      if (ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        await ctx.resume().catch(() => {});
      }
      if (state.destroyed || state.screen !== 'scanning' || state.livePreviewToken !== myToken) return;
      livePreviewCtl.sc = sc;
      livePreviewCtl.startAt = firstMi;
      spPlay(livePreviewCtl, { range: { a: rStart, b: rEnd, loop: false }, noCountIn: true, noMetro: true });
    } catch {
      uiCtx.stopLivePreview();
    }
  }

  return {
    getLiveAspectH,
    syncLiveSheetBounds,
    getManualFlagId,
    isManualLiveFlagged,
    getLiveAutoFlagId,
    getLiveAutoFlagDecision,
    setLiveAutoFlagVerdict,
    toggleManualLiveFlag,
    renderLiveOverlaySVG,
    renderLivePreviewPage,
    renderQuickCheckMiniScore,
    listenQuickCheckItem
  };
};
