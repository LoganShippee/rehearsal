/* Teacher homework: drag a student row by its ⋮⋮ handle to put the roster in your own order.
   Same feel as the worksheet builder: the row being moved fades, and a blue line shows where it will land.
   Mouse: the browser's own drag and drop. Finger or pen (iPad, Chromebook touch screens): pointer events on the
   handle, because the browser's drag and drop does not start from a touch. Both scroll the page when you
   drag near the top or bottom edge. The handle also works from the keyboard (focus it, then Up or Down arrow).
   window.HWT_DRAG.bind(root, { move(fromId, toId, after), step(id, dir) }); hw-teacher.js saves the order. */
(function () {
  'use strict';

  const EDGE_PX = 70;       // how close to the top or bottom edge starts scrolling
  const MAX_SCROLL_PX = 18; // per frame, at the very edge

  const rowOf = el => el?.closest?.('tr[data-stu-id]');

  // The nearest ancestor that really scrolls up and down, else the page itself.
  function scrollerOf(el) {
    for (let n = el?.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      const o = getComputedStyle(n).overflowY;
      if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight + 1) return n;
    }
    return null;
  }

  // How far to scroll for a pointer at clientY: negative near the top edge, positive near the bottom, else 0.
  function scrollStep(clientY, top, bottom) {
    if (clientY < top + EDGE_PX) return -Math.ceil(MAX_SCROLL_PX * Math.min(1, (top + EDGE_PX - clientY) / EDGE_PX));
    if (clientY > bottom - EDGE_PX) return Math.ceil(MAX_SCROLL_PX * Math.min(1, (clientY - (bottom - EDGE_PX)) / EDGE_PX));
    return 0;
  }

  function bind(root, ctx) {
    let dragId = null;      // the student being moved (either kind of drag)
    let touchId = null;     // pointer id of a finger/pen drag, or null for the mouse
    let lastX = 0, lastY = 0, raf = 0, scroller = null;

    const clear = () => root.querySelectorAll('.drop-top, .drop-bottom').forEach(r => r.classList.remove('drop-top', 'drop-bottom'));
    const unfade = () => root.querySelectorAll('.hwt-dragging').forEach(r => r.classList.remove('hwt-dragging'));
    const reset = () => { dragId = null; touchId = null; scroller = null; cancelAnimationFrame(raf); raf = 0; clear(); unfade(); };

    // Shows the blue line on the row under (x, y); returns { row, after } or null when there is no row to drop on.
    function hover(x, y) {
      const row = rowOf(document.elementFromPoint(x, y));
      if (!row || !root.contains(row)) { clear(); return null; }
      if (row.dataset.stuId === dragId) { clear(); return null; }
      const r = row.getBoundingClientRect(), after = y > r.top + r.height / 2, cls = after ? 'drop-bottom' : 'drop-top';
      if (!row.classList.contains(cls)) { clear(); row.classList.add(cls); }
      return { row, after };
    }

    // Scroll while the pointer sits near an edge. Re-run every frame so holding still keeps scrolling.
    function autoScroll() {
      if (!dragId) return;
      const top = scroller ? scroller.getBoundingClientRect().top : 0;
      const bottom = scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight;
      const dy = scrollStep(lastY, top, bottom);
      if (dy) { if (scroller) scroller.scrollTop += dy; else window.scrollBy(0, dy); if (touchId !== null) hover(lastX, lastY); }
      if (touchId !== null) raf = requestAnimationFrame(autoScroll);
    }

    // ---- Mouse: the browser's own drag and drop
    root.addEventListener('dragstart', e => {
      const handle = e.target.closest?.('.hwt-drag'), row = rowOf(handle);
      if (!row) return;
      dragId = row.dataset.stuId; touchId = null;
      scroller = scrollerOf(row);
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', dragId);
      try { e.dataTransfer.setDragImage(row, 20, 20); } catch { /* the browser's own drag picture is fine */ }
      row.classList.add('hwt-dragging');
    });
    root.addEventListener('dragover', e => {
      if (!dragId || touchId !== null) return;
      lastX = e.clientX; lastY = e.clientY;
      autoScroll();                                   // dragover repeats about every 50ms, which is the scrolling clock here
      const row = rowOf(e.target);
      if (!row) return;
      e.preventDefault();
      hover(e.clientX, e.clientY);
    });
    // Leaving the table (or the window) takes the blue line away instead of leaving it behind.
    root.addEventListener('dragleave', e => {
      if (!dragId) return;
      if (!e.relatedTarget || !root.contains(e.relatedTarget)) clear();
    });
    root.addEventListener('dragend', reset);
    root.addEventListener('drop', e => {
      const row = dragId && rowOf(e.target);
      if (!row) return;
      e.preventDefault();
      const r = row.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2, from = dragId, to = row.dataset.stuId;
      reset();
      if (from !== to) ctx.move(from, to, after);
    });

    // ---- Finger or pen: pointer events on the handle (the mouse keeps the drag above)
    root.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' || (e.button !== undefined && e.button > 0)) return;
      const handle = e.target.closest?.('.hwt-drag[draggable="true"]'), row = rowOf(handle);
      if (!row) return;
      if (dragId && touchId !== null) return;   // another finger is already dragging
      if (dragId) reset();   // a mouse drag that never ended (its row was redrawn) must not block a finger
      e.preventDefault();
      dragId = row.dataset.stuId; touchId = e.pointerId;
      lastX = e.clientX; lastY = e.clientY;
      scroller = scrollerOf(row);
      try { handle.setPointerCapture(e.pointerId); } catch { /* the move events still reach the page */ }
      row.classList.add('hwt-dragging');
      raf = requestAnimationFrame(autoScroll);
    });
    root.addEventListener('pointermove', e => {
      if (touchId === null || e.pointerId !== touchId) return;
      e.preventDefault();
      lastX = e.clientX; lastY = e.clientY;
      hover(lastX, lastY);
    });
    const finish = (e, drop) => {
      if (touchId === null || e.pointerId !== touchId) return;
      const from = dragId, hit = drop ? hover(e.clientX, e.clientY) : null;
      reset();
      if (hit && from !== hit.row.dataset.stuId) ctx.move(from, hit.row.dataset.stuId, hit.after);
    };
    root.addEventListener('pointerup', e => finish(e, true));
    root.addEventListener('pointercancel', e => finish(e, false));
    // A long press can start the browser's own drag on some tablets; if that happens our pointer drag is over.
    root.addEventListener('lostpointercapture', e => { if (touchId !== null && e.pointerId === touchId) finish(e, false); });

    // ---- Keyboard: Up and Down on the focused handle
    root.addEventListener('keydown', e => {
      const handle = e.target.closest?.('.hwt-drag'), row = rowOf(handle);
      if (!row || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      e.preventDefault();
      const id = row.dataset.stuId;
      ctx.step(id, e.key === 'ArrowUp' ? -1 : 1).then(() => root.querySelector(`tr[data-stu-id="${CSS.escape(id)}"] .hwt-drag`)?.focus());
    });
  }

  window.HWT_DRAG = { bind, scrollStep };
})();
