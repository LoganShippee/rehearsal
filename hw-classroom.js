'use strict';
/* Online Homework: the decorated classroom, class points bank and teacher-only shop. Exposes window.HW_CLASSROOM:
     studentHTML(room)             read-only room + points (student home card)
     teacherHTML(room, writable)   room you can drag things around in, storage, and the shop
     handle(action, el, ctx)       data-hwb clicks: room-select / room-away / room-place / room-buy (true when handled)
     bindDrag(host, ctx)           drag an item to move it
   room = { balance, earnedTotal, items:[{id,itemId,x,y}], storage:[{id,itemId}], catalog:[{itemId,name,price,art,zone,size}] }.
   ctx  = { call(method, subPath, body), get(), set(room), paint(), toast(msg), writable }.
   Only the teacher buys and places; students only look. Styles: hw-leaderboard.css (.hwc-*). */
(function () {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = n => Number(n || 0).toLocaleString();
  let sel = '', justDragged = false;

  const info = (room, itemId) => (room.catalog || []).find(c => c.itemId === itemId) || { name: 'Item', art: '❓', size: 1, zone: 'floor' };

  // A simple room: wall, floor, a window and a chalkboard with a staff. Colors come from the page tokens.
  const BACKDROP = `<svg class="hwc-bg" viewBox="0 0 160 90" preserveAspectRatio="none" aria-hidden="true">
    <rect class="wall" width="160" height="90"/><rect class="floor" y="60" width="160" height="30"/><rect class="base" y="58" width="160" height="3"/>
    <rect class="board" x="10" y="12" width="56" height="30" rx="1.5"/>
    <g class="staff">${[0, 1, 2, 3, 4].map(i => `<line x1="14" x2="62" y1="${19 + i * 3.4}" y2="${19 + i * 3.4}"/>`).join('')}</g>
    <rect class="win" x="112" y="10" width="38" height="34" rx="1.5"/><path class="mull" d="M131 10v34M112 27h38"/></svg>`;

  function sceneHTML(room, editable) {
    const items = (room.items || []).map(it => {
      const c = info(room, it.itemId);
      const style = `left:${(it.x * 100).toFixed(2)}%;top:${(it.y * 100).toFixed(2)}%;--s:${c.size || 1};z-index:${10 + Math.round(it.y * 100)}`;
      const art = `<span aria-hidden="true">${esc(c.art)}</span>`;
      return editable
        ? `<button type="button" class="hwc-item${sel === it.id ? ' sel' : ''}" data-hwb="room-select" data-id="${esc(it.id)}" data-item="${esc(it.itemId)}" style="${style}" aria-label="${esc(c.name)}">${art}</button>`
        : `<span class="hwc-item" data-item="${esc(it.itemId)}" style="${style}" title="${esc(c.name)}">${art}</span>`;
    }).join('');
    return `<div class="hwc-scene${editable ? ' edit' : ''}">${BACKDROP}${items}</div>`;
  }

  const bank = room => `<div class="hwc-bank"><span><b>${num(room.balance)}</b> class points to spend</span><small>${num(room.earnedTotal)} earned so far</small></div>`;

  function studentHTML(room) {
    return `${sceneHTML(room, false)}${bank(room)}<p class="hwb-hint">Everyone's practice adds class points. Your teacher uses them to decorate our room.</p>`;
  }

  function teacherHTML(room, writable) {
    if (!room) return '<div class="empty">Loading…</div>';
    const picked = (room.items || []).find(i => i.id === sel);
    const storage = (room.storage || []).map(s => {
      const c = info(room, s.itemId);
      return `<button type="button" class="hwc-stored" data-hwb="room-place" data-id="${esc(s.id)}"${writable ? '' : ' disabled'} title="Put ${esc(c.name)} in the room"><span aria-hidden="true">${esc(c.art)}</span>${esc(c.name)}</button>`;
    }).join('');
    const owned = id => (room.items || []).concat(room.storage || []).filter(i => i.itemId === id).length;
    const shop = (room.catalog || []).map(c => {
      const can = writable && room.balance >= c.price;
      return `<div class="hwc-shop-item"><span class="hwc-shop-art" aria-hidden="true">${esc(c.art)}</span>
        <b>${esc(c.name)}</b><small>${num(c.price)} points${owned(c.itemId) ? ` · you have ${owned(c.itemId)}` : ''}</small>
        <button type="button" class="btn small${can ? ' primary' : ''}" data-hwb="room-buy" data-item="${esc(c.itemId)}"${can ? '' : ' disabled'}>${room.balance >= c.price ? 'Buy' : 'Not enough yet'}</button></div>`;
    }).join('');
    return `${bank(room)}${sceneHTML(room, true)}
      <div class="hwc-bar">${picked
        ? `<span><b>${esc(info(room, picked.itemId).name)}</b> is selected. Drag it to move it.</span><button type="button" class="btn small" data-hwb="room-away"${writable ? '' : ' disabled'}>Put away</button>`
        : '<span class="hwb-hint">Drag things to move them. Tap one to put it away.</span>'}</div>
      <h4 class="hwc-h">In storage</h4>
      <div class="hwc-storage">${storage || '<span class="hwb-hint">Nothing here. Things you buy wait here until you place them.</span>'}</div>
      <h4 class="hwc-h">Shop</h4><p class="hwb-hint">Prices go up with the number of students, so every class can earn things. Putting something away does not give points back.</p>
      <div class="hwc-shop">${shop}</div>`;
  }

  async function send(ctx, method, sub, body, okMsg) {
    const res = await ctx.call(method, sub, body);
    if (res.ok) { ctx.set(res); if (okMsg) ctx.toast?.(okMsg); }
    else ctx.toast?.(res.error || 'That did not work. Try again.');
    ctx.paint();
    return res;
  }

  function handle(action, el, ctx) {
    if (!action.startsWith('room-')) return false;
    const room = ctx.get();
    if (action === 'room-select') {
      if (justDragged) { justDragged = false; return true; }
      sel = sel === el.dataset.id ? '' : el.dataset.id;
      ctx.paint();
    } else if (action === 'room-away' && sel) {
      const id = sel; sel = '';
      send(ctx, 'POST', '/place', { id, remove: true }, 'Put away. It is in storage.');
    } else if (action === 'room-place') {
      const s = (room.storage || []).find(x => x.id === el.dataset.id);
      if (!s) return true;
      const c = info(room, s.itemId), n = (room.items || []).length;
      sel = s.id;
      send(ctx, 'POST', '/place', { id: s.id, x: 0.18 + (n * 0.17) % 0.64, y: c.zone === 'wall' ? 0.22 : 0.78 });
    } else if (action === 'room-buy') {
      const item = info(room, el.dataset.item);
      send(ctx, 'POST', '/buy', { itemId: el.dataset.item }, `Bought ${item.name}. Place it from storage.`);
    }
    return true;
  }

  function bindDrag(host, ctx) {
    host.addEventListener('pointerdown', e => {
      const it = e.target.closest('.hwc-scene.edit .hwc-item');
      if (!it || !ctx.writable || e.button > 0) return;
      const scene = it.closest('.hwc-scene'), box = scene.getBoundingClientRect();
      let moved = false, x = parseFloat(it.style.left) / 100, y = parseFloat(it.style.top) / 100;
      const sx = e.clientX, sy = e.clientY;
      it.setPointerCapture?.(e.pointerId);
      const move = ev => {
        if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
        moved = true;
        x = Math.max(0.02, Math.min(0.98, (ev.clientX - box.left) / box.width));
        y = Math.max(0.05, Math.min(0.97, (ev.clientY - box.top) / box.height));
        it.style.left = `${x * 100}%`; it.style.top = `${y * 100}%`;
        it.classList.add('drag');
      };
      const up = () => {
        it.removeEventListener('pointermove', move);
        it.removeEventListener('pointerup', up);
        it.removeEventListener('pointercancel', up);
        it.classList.remove('drag');
        if (!moved) return;
        justDragged = true;
        setTimeout(() => { justDragged = false; }, 300);
        send(ctx, 'POST', '/place', { id: it.dataset.id, x: +x.toFixed(4), y: +y.toFixed(4) });
      };
      it.addEventListener('pointermove', move);
      it.addEventListener('pointerup', up);
      it.addEventListener('pointercancel', up);
    });
  }

  window.HW_CLASSROOM = { studentHTML, teacherHTML, handle, bindDrag };
})();
