/* Teacher homework: drag a student row by its ⋮⋮ handle to put the roster in your own order.
   Same feel as the worksheet builder: the row being moved fades, and a blue line shows where it will land.
   The handle also works from the keyboard (focus it, then Up or Down arrow).
   window.HWT_DRAG.bind(root, { move(fromId, toId, after), step(id, dir) }); hw-teacher.js saves the order. */
(function () {
  'use strict';

  const rowOf = el => el?.closest?.('tr[data-stu-id]');

  function bind(root, ctx) {
    let dragId = null;
    const clear = () => root.querySelectorAll('.drop-top, .drop-bottom').forEach(r => r.classList.remove('drop-top', 'drop-bottom'));

    root.addEventListener('dragstart', e => {
      const handle = e.target.closest?.('.hwt-drag'), row = rowOf(handle);
      if (!row) return;
      dragId = row.dataset.stuId;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', dragId);
      try { e.dataTransfer.setDragImage(row, 20, 20); } catch { /* the browser's own drag picture is fine */ }
      row.classList.add('hwt-dragging');
    });
    root.addEventListener('dragover', e => {
      const row = dragId && rowOf(e.target);
      if (!row) return;
      e.preventDefault();
      if (row.dataset.stuId === dragId) { clear(); return; }
      const r = row.getBoundingClientRect(), cls = e.clientY > r.top + r.height / 2 ? 'drop-bottom' : 'drop-top';
      if (!row.classList.contains(cls)) { clear(); row.classList.add(cls); }
    });
    root.addEventListener('dragend', () => {
      dragId = null; clear();
      root.querySelectorAll('.hwt-dragging').forEach(r => r.classList.remove('hwt-dragging'));
    });
    root.addEventListener('drop', e => {
      const row = dragId && rowOf(e.target);
      if (!row) return;
      e.preventDefault();
      const r = row.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2, from = dragId;
      dragId = null; clear();
      if (from !== row.dataset.stuId) ctx.move(from, row.dataset.stuId, after);
    });
    root.addEventListener('keydown', e => {
      const handle = e.target.closest?.('.hwt-drag'), row = rowOf(handle);
      if (!row || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      e.preventDefault();
      const id = row.dataset.stuId;
      ctx.step(id, e.key === 'ArrowUp' ? -1 : 1).then(() => root.querySelector(`tr[data-stu-id="${CSS.escape(id)}"] .hwt-drag`)?.focus());
    });
  }

  window.HWT_DRAG = { bind };
})();
