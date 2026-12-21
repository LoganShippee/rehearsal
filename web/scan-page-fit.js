'use strict';
/* Rehearsal Scan & Fix — whole page beside whole page.
   Gives the scan and the digital page the same size on screen, zooms and scrolls them together,
   and keeps them fitted when the window or the flag panel changes. The score is never redrawn
   here: its finished picture is only made larger or smaller, so nothing being edited is lost. */

(function () {
  const PAD = 14;
  const ZOOMS = [1, 1.25, 1.5, 2, 2.5, 3, 4];
  const MAX_PIXELS = 12e6;

  // isPaged(): is the page-by-page view showing?   beforeResize(), afterResize(): redraw what sits on the score
  // afterScanDrawn(): the scan has been redrawn sharply
  function create({ host, state, isPaged, beforeResize, afterResize, afterScanDrawn }) {
    const $ = sel => host.querySelector(sel);
    const echo = new WeakMap();   // scroll positions set by us, so the two panes don't chase each other
    let view = null, scroller = null, observer = null, frame = 0, sharpTimer = 0, size = null, scale = 1;

    function mirror(from, to) {
      if (Math.abs(to.scrollLeft - from.scrollLeft) < 1 && Math.abs(to.scrollTop - from.scrollTop) < 1) return;
      to.scrollLeft = from.scrollLeft;
      to.scrollTop = from.scrollTop;
      echo.set(to, [to.scrollLeft, to.scrollTop]);
    }

    function onScroll(from, to) {
      if (!isPaged()) return;
      const mine = echo.get(from);
      echo.delete(from);
      if (mine && Math.abs(mine[0] - from.scrollLeft) < 1 && Math.abs(mine[1] - from.scrollTop) < 1) return;
      mirror(from, to);
    }

    function updateControls() {
      const label = $('#sf-page-zoom');
      if (!label) return;
      label.textContent = `${Math.round(state.reviewZoom * 100)}%`;
      $('#sf-page-zout').disabled = $('#sf-page-zfit').disabled = state.reviewZoom <= 1;
      $('#sf-page-zin').disabled = state.reviewZoom >= ZOOMS[ZOOMS.length - 1];
    }

    function fit(force) {
      const root = $('.sf-root'), stage = $('#sf-score-stage');
      if (!root || !stage || !view) return;
      const paged = isPaged();
      root.classList.toggle('is-paged', paged);
      if (!paged) {
        if (size) stage.style.width = stage.style.height = '';
        size = null;
        scale = 1;
        return;
      }
      if (!state.pageAspect) return;
      const roomW = Math.min(view.offsetWidth, scroller.offsetWidth) - 2 * PAD;
      const roomH = Math.min(view.offsetHeight, scroller.offsetHeight) - 2 * PAD;
      if (roomW < 40 || roomH < 40) return;
      const w = Math.floor(Math.min(roomW, roomH * state.pageAspect) * state.reviewZoom);
      const h = Math.floor(w / state.pageAspect);
      const old = size;
      if (!force && old && old.w === w && old.h === h) return;
      const mid = old && old.w !== w
        ? { x: (scroller.scrollLeft + scroller.clientWidth / 2 - PAD) / old.w, y: (scroller.scrollTop + scroller.clientHeight / 2 - PAD) / old.h }
        : null;
      beforeResize();
      size = { w, h };
      const media = $('#sf-orig-canvas');
      if (media) { media.style.width = `${w}px`; media.style.height = `${h}px`; }
      stage.style.width = `${w}px`;
      stage.style.height = `${h}px`;
      const osmdHost = $('#sf-osmd'), svg = osmdHost.querySelector('svg');
      osmdHost.style.width = `${w}px`;
      if (svg) {
        const box = svg.viewBox.baseVal;
        scale = Math.min(w / box.width, h / box.height);
        svg.style.width = `${box.width * scale}px`;
        svg.style.height = `${box.height * scale}px`;
        stage.style.setProperty('--sf-lyric-size', `${Math.max(12, 16 * scale).toFixed(1)}px`);
        afterResize();
      }
      if (mid) {
        scroller.scrollLeft = mid.x * w + PAD - scroller.clientWidth / 2;
        scroller.scrollTop = mid.y * h + PAD - scroller.clientHeight / 2;
        mirror(scroller, view);
      }
      updateControls();
      clearTimeout(sharpTimer);
      sharpTimer = setTimeout(drawSharp, 140);
    }

    // A rebuilt scan pane starts at the current size, so it doesn't lose its scroll position.
    function sizeNewScan() {
      const media = $('#sf-orig-canvas');
      if (!size || !media) return;
      media.style.width = `${size.w}px`;
      media.style.height = `${size.h}px`;
      mirror(scroller, view);
    }

    function scanPixelWidth() {
      if (!size) return 800;   // the window is too small to show a page yet; fit() redraws it later
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      return Math.min(Math.round(size.w * dpr), Math.floor(Math.sqrt(MAX_PIXELS * state.pageAspect)));
    }

    // Redraws the scan at the size it is now shown, off screen, then swaps it in.
    async function drawSharp() {
      const old = $('#sf-orig-canvas');
      if (state.destroyed || !old || !size || !isPaged() || !state.pdfDoc) return;
      const pageNo = state.pdfPage, width = scanPixelWidth();
      if (old.width === width && old.dataset.drawing === String(pageNo)) return;
      const seq = (state.origRenderSeq = (state.origRenderSeq || 0) + 1);
      const stale = () => state.destroyed || seq !== state.origRenderSeq || !old.isConnected;
      try { state.origRenderTask?.cancel(); } catch { }
      try {
        const page = await state.pdfDoc.getPage(pageNo);
        if (stale()) return;
        const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
        const canvas = old.cloneNode(false);
        canvas.width = width;
        canvas.height = Math.round(viewport.height);
        const task = page.render({ canvasContext: canvas.getContext('2d'), viewport });
        state.origRenderTask = task;
        await task.promise;
        if (stale()) return;
        state.origRenderTask = null;
        canvas.style.cssText = old.style.cssText;
        canvas.dataset.pdfPage = canvas.dataset.drawing = String(pageNo);
        canvas.dataset.cropped = '0';
        old.replaceWith(canvas);
        afterScanDrawn();
      } catch (err) {
        if (err?.name !== 'RenderingCancelledException') console.warn('Scan & Fix: could not redraw the scan', err);
      }
    }

    function setZoom(zoom) {
      state.reviewZoom = Math.max(1, Math.min(ZOOMS[ZOOMS.length - 1], zoom));
      fit();
    }

    function renderControls(box) {
      box.innerHTML = `
        <button type="button" class="sf-btn" id="sf-page-zout" aria-label="Zoom out of both pages">−</button>
        <span id="sf-page-zoom"></span>
        <button type="button" class="sf-btn" id="sf-page-zin" aria-label="Zoom in on both pages">+</button>
        <button type="button" class="sf-btn" id="sf-page-zfit" title="Show the whole page on both sides">Fit page</button>`;
      $('#sf-page-zout').onclick = () => setZoom(ZOOMS.filter(z => z < state.reviewZoom).pop() || 1);
      $('#sf-page-zin').onclick = () => setZoom(ZOOMS.find(z => z > state.reviewZoom) || state.reviewZoom);
      $('#sf-page-zfit').onclick = () => setZoom(1);
      updateControls();
    }

    // Brings part of the score into view on both sides. box is measured from the page's top-left corner.
    // onlyIfHidden: leave the view alone when any of it can already be seen.
    function reveal(box, onlyIfHidden) {
      if (!size || !box || state.reviewZoom <= 1) return;
      const stage = $('#sf-score-stage');
      if (onlyIfHidden) {
        const x = stage.offsetLeft + box.x - scroller.scrollLeft, y = stage.offsetTop + box.y - scroller.scrollTop;
        if (x < scroller.clientWidth && x + box.w > 0 && y < scroller.clientHeight && y + box.h > 0) return;
      }
      const next = (start, length, from, room) => {
        const gap = Math.min(28, room * 0.06);
        if (start - gap >= from && start + length + gap <= from + room) return from;
        return length + 2 * gap > room ? start - gap : start + length / 2 - room / 2;
      };
      scroller.scrollTo({
        left: next(stage.offsetLeft + box.x, box.w, scroller.scrollLeft, scroller.clientWidth),
        top: next(stage.offsetTop + box.y, box.h, scroller.scrollTop, scroller.clientHeight)
      });
      mirror(scroller, view);
    }

    function toTop() {
      scroller.scrollTo({ left: 0, top: 0 });
      mirror(scroller, view);
    }

    // Play buttons would cover the line above, so only the measure under the pointer shows one.
    function onHover(e) {
      if (!isPaged()) return;
      const over = e.target.closest?.('.sf-m-bar');
      let mi = over ? Number(over.dataset.sfBar) : -1;
      if (!over) {
        const r = $('#sf-score-stage').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
        mi = state.measureBoxes.findIndex(b => b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
      }
      const now = $('.sf-m-bar.is-hover');
      if (now && Number(now.dataset.sfBar) === mi) return;
      now?.classList.remove('is-hover');
      if (mi >= 0) $(`.sf-m-bar[data-sf-bar="${mi}"]`)?.classList.add('is-hover');
    }

    function disconnect() {
      observer?.disconnect();
      observer = null;
      cancelAnimationFrame(frame);
      frame = 0;
      clearTimeout(sharpTimer);
    }

    // Call each time the review screen is rebuilt.
    function bind() {
      disconnect();
      view = $('#sf-orig-view');
      scroller = $('#sf-score-scroll');
      size = null;
      view.addEventListener('scroll', () => onScroll(view, scroller), { passive: true });
      scroller.addEventListener('scroll', () => onScroll(scroller, view), { passive: true });
      scroller.addEventListener('pointermove', onHover, { passive: true });
      scroller.addEventListener('pointerleave', () => $('.sf-m-bar.is-hover')?.classList.remove('is-hover'));
      observer = new ResizeObserver(() => {
        if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (!state.destroyed) fit(); });
      });
      observer.observe(view);
      observer.observe(scroller);
      fit();
    }

    return { bind, disconnect, fit, reveal, toTop, renderControls, sizeNewScan, scanPixelWidth, scale: () => (isPaged() ? scale : 1) };
  }

  window.SF_PAGE_FIT = { create };
})();
