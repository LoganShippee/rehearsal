'use strict';   // same as app.js, where this code used to live
// ============================================================ toolbar (dock): customizable + movable
// Moved out of app.js unchanged (loaded right after it). Everything here runs at click/render time,
// after boot, so app.js can call these functions; tick() in app.js reads DOCKDRAG.
const SCAN_FIX_ENABLED = !!(typeof window !== 'undefined' && window.REHEARSAL_RUNTIME && window.REHEARSAL_RUNTIME.scanPrototype);
const BROWSER_SCAN_ENABLED = false;
// The Mac app scans the way the website does. Not the Windows app yet: it hasn't been tried there. The two private
// builds with their own scan server keep using it.
const SCANS_IN_PAGE = BROWSER_SCAN_ENABLED && !SCAN_FIX_ENABLED && (!IS_NATIVE || (DEVICE === 'Mac' && !window.REHEARSAL_DEV_TOOLS));
const SHOW_SCAN_FIX = SCAN_FIX_ENABLED || SCANS_IN_PAGE || (IS_NATIVE && !!window.REHEARSAL_DEV_TOOLS) || (!IS_NATIVE && (
  /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) &&
  new URLSearchParams(location.search).get('scanTest') === '1'));
const DOCK_ITEMS = {
  timer: { icon: 'ico:timer', label: 'Timer', act: 'tool', tool: 'timer' },
  points: { icon: 'ico:points', label: 'Points', act: 'wm-points', on: () => winList().some(w => w.kind === 'points') },
  noise: { icon: 'ico:noise', label: 'Noise', act: 'tool', tool: 'noise' },
  random: { icon: 'ico:random', label: 'Random', act: 'wm-random', on: () => winList().some(w => w.kind === 'random') },
  signal: { icon: 'ico:signal', label: 'Signal', act: 'tool', tool: 'signal' },
  annotate: { icon: 'ico:annotate', label: 'Annotate', act: 'ink-toggle', on: () => P.ink.on },
  board: { icon: 'ico:board', label: 'Board', act: 'wm-draw', on: () => winList().some(w => w.kind === 'draw') },
  tuner: { icon: 'ico:tuner', label: 'Tuner & drone', act: 'open-music', kind: 'tuner', on: () => winList().some(w => w.kind === 'tuner') },
  metro: { icon: 'ico:metro', label: 'Metronome', act: 'open-music', kind: 'metro', on: () => winList().some(w => w.kind === 'metro') },
  sight: { icon: 'ico:sight', label: 'Sight reading', act: 'wm-sight' },
  cal: { icon: 'ico:events', label: 'Calendar', act: 'wm-cal', on: () => winList().some(w => w.kind === 'cal') },
  prog: { icon: 'ico:gauge', label: 'Progress', act: 'wm-prog', on: () => winList().some(w => w.kind === 'prog') },
  yt: { icon: 'ico:youtube', label: 'YouTube', act: 'wm-yt', on: () => winList().some(w => w.kind === 'yt') },
  rec: { icon: 'ico:mic', label: 'Recorder', act: 'wm-rec', on: () => winList().some(w => w.kind === 'rec') || REC.state === 'rec' },
  piano: { icon: 'ico:piano', label: 'Piano', act: 'wm-piano', on: () => winList().some(w => w.kind === 'piano') },
  solboard: { icon: 'ico:ladder', label: 'Solfege board', act: 'wm-solboard', on: () => winList().some(w => w.kind === 'solboard') },
  bandscales: { icon: 'ico:bandscales', label: 'Scales', act: 'wm-bandscales', on: () => winList().some(w => w.kind === 'bandscales') },
  games: { icon: 'ico:games', label: 'Games & review', act: 'games-menu', on: () => !!P.gamesMenu },
  score: { icon: 'ico:score', label: 'Score practice', act: 'wm-score', on: () => winList().some(w => w.kind === 'score') },
  clip: { icon: 'ico:clip', label: 'Copy/paste', act: 'clip-open', on: () => !!P.clipOpen },
  window: { icon: 'ico:plus', label: 'Open', act: 'win-menu', on: () => P.winMenu },
  tile: { icon: 'ico:tile', label: 'Tile', act: 'win-tile' },
  classpick: { icon: 'ico:pin', label: 'Class picker', special: 'classpick' },
  fullscreen: { icon: 'ico:fullscreen', label: 'Full screen', act: 'fullscreen', on: () => !IS_NATIVE && isWebFullscreen() },
  edit: { icon: 'ico:logo', label: 'Manage', act: 'edit', locked: true },
  sep1: { sep: true, label: '— divider —' }, sep2: { sep: true, label: '— divider —' }, sep3: { sep: true, label: '— divider —' },
};
// Tools that ＋ Open always lists: on the bar or off, never repeated in ⋯ (unless they don't fit on the bar)
const DOCK_LAUNCHERS = ['sight', 'score', 'tuner', 'metro', 'cal', 'prog', 'rec', 'yt', 'piano', 'solboard', 'bandscales', 'games'];
const DOCK_GROUP = { tile: 'screen', fullscreen: 'screen', classpick: 'screen', clip: 'cls', edit: 'setup' };
const DOCK_DEFAULT = ['timer', 'annotate', 'board', 'sep1', 'tuner', 'metro', 'rec', 'piano', 'window', 'sep2', 'classpick', 'sep3', 'edit'];
function dockCfg() {
  const d = (S.settings.dock ||= {});
  d.order ||= [...DOCK_DEFAULT];
  d.hidden ||= ['sight', 'score', 'cal', 'prog', 'yt', 'solboard', 'bandscales', 'games'];
  d.inOpen ||= ['points', 'noise', 'random', 'signal', 'clip', 'tile', 'fullscreen']; // extra toolbar buttons placed in ＋ Open
  for (const id of Object.keys(DOCK_ITEMS)) if (!d.order.includes(id) && ['cal', 'prog', 'rec', 'yt', 'piano', 'solboard', 'bandscales', 'games'].includes(id) && !d.hidden.includes(id)) d.hidden.push(id);   // new tools start in ＋ Open
  for (const id of Object.keys(DOCK_ITEMS)) if (!d.order.includes(id)) d.order.push(id);   // new tools appear at the end
  if (Array.isArray(d.menu) && d.menu.length) {
    for (const id of d.menu) {
      if (DOCK_LAUNCHERS.includes(id)) {
        if (!d.hidden.includes(id)) d.hidden.push(id);
      } else if (id !== 'window' && id !== 'classpick' && id !== 'edit' && !DOCK_ITEMS[id]?.sep) {
        if (!d.hidden.includes(id) && !d.inOpen.includes(id)) d.inOpen.push(id);
      }
    }
  }
  d.menu = [];
  if (d.labels == null) d.labels = true;
  d.size ||= 'm';
  d.color ||= 'light';
  if (d.alpha == null) d.alpha = 90;
  d.pos ||= { mode: 'header' };
  return d;
}
// Manage shows the existing app icon in monochrome by default (via .dock-logo-mono); Customize can switch it to full color.
const DOCK_LOGO_COLOUR = '<img class="ico dock-logo" src="icon-192.png" alt="" width="18" height="18">';
const DOCK_LOGO_MONO = '<img class="ico dock-logo dock-logo-mono" src="icon-192.png" alt="" width="18" height="18">';
function dockIconFor(id, it, v) { if (id !== 'edit') return IC(v); if (v === 'ico:logo' || v === 'ico:edit') return DOCK_LOGO_MONO; if (v === 'logo-colour') return DOCK_LOGO_COLOUR; return IC(v); }
function dockIcon(id, it) { if (!iconOn('dock')) return ''; const v = icoCfg().dock?.[id] ?? it.icon; return v === '-' ? '' : dockIconFor(id, it, v); }
function renderDock() {
  const d = $('#p-dock'); if (!d) return;
  const cfg = dockCfg();
  const btn = (id, it) => `<button data-dock-id="${id}" data-action="${it.act}" ${it.tool ? `data-tool="${it.tool}"` : ''} ${it.kind ? `data-kind="${it.kind}"` : ''}
      class="${(it.tool ? !!P.tools[it.tool] : it.on?.()) ? 'on' : ''}${id === 'edit' ? ' dock-manage' : ''}" title="${esc(it.label)}">${dockIcon(id, it) ? `<span class="i">${dockIcon(id, it)}</span>` : ''}${cfg.labels || !dockIcon(id, it) ? it.label : ''}</button>`;
  const parts = cfg.order.filter(id => !cfg.hidden.includes(id) && !cfg.menu.includes(id) && !(cfg.inOpen || []).includes(id) && DOCK_ITEMS[id]).map(id => {
    const it = DOCK_ITEMS[id];
    if (it.sep) return '<span class="sep"></span>';
    if (it.special === 'classpick') return dockClassPick();
    return btn(id, it);
  });
  if (P.music) parts.push(btn('music', { icon: 'ico:stop', label: 'Music', act: 'music-stop' }));
  if (FB_AUDIO) parts.push(btn('fb-audio', { icon: 'ico:stop', label: 'Preview', act: 'fb-audio-stop' }));
  d.innerHTML = `<span class="dock-idle-ic" aria-hidden="true">${IC('ico:menu')}</span><span class="dock-grip" title="Drag to move the toolbar">⋮⋮</span>${parts.join('').replace(/^(<span class="sep"><\/span>)+|(<span class="sep"><\/span>)+$/g, '')}
    <button data-action="dock-more" class="dock-more ${P.dockCustom || P.dockMore ? 'on' : ''}" title="Toolbar settings and help" aria-label="Toolbar settings and help">⋯</button>`;
  d.classList.toggle('nolabels', !cfg.labels);
  applyDockLook();
  placeDock();
  fitDock();
  if (P.dockMore) renderDockMore();
  if (P.gamesMenu) renderGamesMenu();
}
function dockClassPick(id = 'classpick') {
  const list = P.tourSampleCls && !S.classes.some(c => c.id === P.tourSampleCls.id) ? [P.tourSampleCls, ...S.classes] : S.classes;
  return `<select ${id === 'classpick' ? 'id="p-cls" ' : ''}data-dock-id="${id}" data-action-change="pin" title="Show a class now, ignoring the schedule">
      <option value="">Follow schedule</option>
      ${list.map(c => `<option value="${c.id}" ${P.pinned === c.id ? 'selected' : ''}>${esc(c.name)}${c.subtitle ? ' · ' + esc(c.subtitle) : ''}</option>`).join('')}</select>`;
}
/** When the bar doesn't fit (small screens, iPad), tuck buttons from the end into the ⋯ menu. ＋ Open, Manage, and Class picker go last (Class picker very last) so teachers can always switch classes and reach ＋ Open / ⋯. */
function fitDock() {
  const d = $('#p-dock'); if (!d) return;
  P.dockOverflow = [];
  const kids = [...d.children];
  requestAnimationFrame(() => { d.style.setProperty('--dock-h', d.offsetHeight + 'px'); d.style.setProperty('--dock-w', d.offsetWidth + 'px'); });
  kids.forEach(k => { if (!k.classList.contains('dock-idle-ic')) k.style.display = ''; });
  const more = d.querySelector('.dock-more');
  const over = () => {
    if (d.classList.contains('vertical')) return d.scrollHeight > d.clientHeight + 1;
    if (d.scrollWidth > d.clientWidth + 1) return true;
    return !!(more && more.getBoundingClientRect().right > d.getBoundingClientRect().right + 1);
  };
  if (!over()) { if (P.tour != null) positionTour(); return; }
  // ＋ Open, Manage, and Class picker go last (Class picker very last) so teachers can always switch classes and reach ＋ Open / ⋯
  // Buttons that are switched on (Annotate…) go after inactive ones, so you can always switch them off
  const tuck = kids.filter(k => k.dataset.dockId && k.dataset.dockId !== 'edit' && k.dataset.dockId !== 'classpick' && k.dataset.dockId !== 'window').reverse();
  const items = [
    ...tuck.filter(k => !k.classList.contains('on')),
    ...tuck.filter(k => k.classList.contains('on')),
    ...kids.filter(k => k.dataset.dockId === 'window'),
    ...kids.filter(k => k.dataset.dockId === 'edit'),
    ...kids.filter(k => k.dataset.dockId === 'classpick'),
  ];
  for (const k of items) {
    if (!over()) break;
    k.style.display = 'none'; P.dockOverflow.unshift(k.dataset.dockId);
  }
  // drop dividers that now sit next to each other or at an end
  let prevSep = true;
  for (const k of [...d.children]) {
    if (k.style.display === 'none' || k.classList.contains('dock-grip') || k.classList.contains('dock-idle-ic')) continue;
    if (k.classList.contains('sep')) { if (prevSep) k.style.display = 'none'; prevSep = true; } else prevSep = k.classList.contains('dock-more');
  }
  if (P.tour != null) positionTour();
}
/** The ⋯ menu: toolbar customization, help/bug report, and any buttons that physically didn't fit on a narrow screen. */
function renderDockMore() {
  $('#dock-more-menu')?.remove();
  if (!P.dockMore) return;
  const over = P.dockOverflow || [];
  const ids = [...new Set(over)].filter(id => DOCK_ITEMS[id] && !DOCK_ITEMS[id].sep);
  const m = document.createElement('div'); m.id = 'dock-more-menu'; m.className = 'dock-more-menu';
  const row = id => { const it = DOCK_ITEMS[id];
    if (it.special === 'classpick') return `<div class="dm-row">${IC('ico:pin')} <span class="dm-lbl">Showing</span> ${dockClassPick('classpick-menu')}</div>`;
    const on = it.tool ? !!P.tools[it.tool] : it.on?.();
    return `<button class="dm-item ${on ? 'on' : ''}" data-action="${it.act}" ${it.tool ? `data-tool="${it.tool}"` : ''} ${it.kind ? `data-kind="${it.kind}"` : ''}><span class="i">${dockIconFor(id, it, icoCfg().dock?.[id] && icoCfg().dock[id] !== '-' ? icoCfg().dock[id] : it.icon)}</span>${esc(it.label)}</button>`; };
  const groups = [['tools', over.length ? "Didn't fit on the bar" : 'More tools'], ['screen', 'Screen'], ['cls', 'This class'], ['setup', '']]
    .map(([g, title]) => [title, ids.filter(id => (DOCK_GROUP[id] || 'tools') === g)]).filter(([, list]) => list.length);
  m.innerHTML = groups.map(([title, list]) => `${title ? `<div class="dm-head">${title}</div>` : ''}${list.map(row).join('')}`).join('<div class="dm-sep"></div>')
    + `${groups.length ? '<div class="dm-sep"></div>' : ''}<button class="dm-item" data-action="dock-custom"><span class="i">⋯</span>Customize toolbar…</button>
    <button class="dm-item" data-action="help-open"><span class="i">${IC('ico:agenda')}</span>Help &amp; feature guide…</button>
    <button class="dm-item" data-action="bug-report"><span class="i">${IC('ico:warn')}</span>Report a bug (screenshot)…</button>`;
  $('#present').appendChild(m);
  const r = $('#p-dock .dock-more').getBoundingClientRect();
  m.style.left = clamp(r.right - m.offsetWidth, 8, innerWidth - m.offsetWidth - 8) + 'px';
  m.style.top = clamp(r.bottom + 8 < innerHeight - m.offsetHeight ? r.bottom + 8 : r.top - m.offsetHeight - 8, 8, innerHeight - m.offsetHeight - 8) + 'px';
  m.addEventListener('click', e => { if (e.target.closest('button')) setTimeout(() => { P.dockMore = false; renderDockMore(); renderDock(); }); });
}
document.addEventListener('pointerdown', e => {
  if (P.dockMore && !e.target.closest('#dock-more-menu, #p-dock .dock-more')) { P.dockMore = false; renderDockMore(); renderDock(); }
  if (P.gamesMenu && !e.target.closest('#games-menu, [data-action="games-menu"]')) { P.gamesMenu = false; renderGamesMenu(); renderDock(); }
});
/** Floating Games & review launcher popover anchored near the Games & review toolbar button. */
function renderGamesMenu() {
  $('#games-menu')?.remove();
  if (!P.gamesMenu) return;
  const btn = $('#p-dock [data-action="games-menu"]');
  const anchor = (btn && btn.offsetWidth) ? btn : $('#p-dock .dock-more');
  if (!anchor) return;
  const m = document.createElement('div'); m.id = 'games-menu'; m.className = 'dock-more-menu';
  const item = (act, icon, label, on = false) =>
    `<button class="dm-item ${on ? 'on' : ''}" data-action="${act}"><span class="i">${IC(icon)}</span>${label}</button>`;
  m.innerHTML = `<div class="dm-head">Games &amp; review</div>`
    + item('wm-vocabgames', 'ico:vocab', 'Vocab games', winList().some(w => w.kind === 'vocabgames'))
    + (IS_NATIVE ? '' : item('wm-rush', 'ico:rush', 'Rhythm Rush', winList().some(w => w.kind === 'rush' || w.kind === 'dash'))
      + item('wm-rocket', 'ico:rocket', 'Solfege Rocket', winList().some(w => w.kind === 'rocket')))
    + item('wm-theory', 'ico:book', 'Theory practice', winList().some(w => w.kind === 'theory'));
  $('#present').appendChild(m);
  const r = anchor.getBoundingClientRect(), vert = $('#p-dock')?.classList.contains('vertical');
  if (vert) {
    m.style.left = (r.left < innerWidth / 2 ? r.right + 8 : r.left - m.offsetWidth - 8) + 'px';
    m.style.top = clamp(r.top + r.height / 2 - m.offsetHeight / 2, 8, innerHeight - m.offsetHeight - 8) + 'px';
  } else {
    m.style.left = clamp(r.left + r.width / 2 - m.offsetWidth / 2, 8, innerWidth - m.offsetWidth - 8) + 'px';
    m.style.top = clamp(r.top < innerHeight / 2 ? r.bottom + 8 : r.top - m.offsetHeight - 8, 8, innerHeight - m.offsetHeight - 8) + 'px';
  }
  m.addEventListener('click', e => { if (e.target.closest('button')) setTimeout(() => { P.gamesMenu = false; renderGamesMenu(); renderDock(); }); });
}
/** Put the toolbar where it was left: tucked into the header, or floating (horizontal / vertical). */
function applyDockLook() {
  const d = $('#p-dock'); if (!d) return;
  const cfg = dockCfg();
  d.classList.toggle('dock-sm', cfg.size === 's'); d.classList.toggle('dock-lg', cfg.size === 'l');
  d.classList.toggle('dock-light', cfg.color === 'light'); d.classList.toggle('dock-class', cfg.color === 'class');
  d.style.setProperty('--dock-a', ((cfg.alpha ?? 90) / 100).toFixed(2));
}
function placeDock() {
  const d = $('#p-dock'); if (!d) return;
  const pos = dockCfg().pos;
  const float = pos.mode === 'float';
  d.classList.toggle('floating', float);
  d.classList.toggle('vertical', float && !!pos.vertical);
  if (!float) { d.style.left = d.style.top = ''; return; }
  const w = d.offsetWidth, h = d.offsetHeight;
  d.style.left = clamp(pos.x * innerWidth - w / 2, 4, innerWidth - w - 4) + 'px';
  d.style.top = clamp(pos.y * innerHeight - h / 2, 4, innerHeight - h - 4) + 'px';
}
window.addEventListener('resize', () => { placeDock(); fitDock(); if (P.tour != null) positionTour(); });
let DOCKDRAG = null;
// Keep the grip handle exactly under the pointer, even when the toolbar flips between horizontal and vertical.
function dockFollow(px, py) {
  const d = $('#p-dock'), cfg = dockCfg();
  const vertical = px < 110 || px > innerWidth - 110;               // near a side edge → stand it up
  cfg.pos = { mode: 'float', x: cfg.pos.x ?? .5, y: cfg.pos.y ?? .1, vertical };
  placeDock();
  const g = d.querySelector('.dock-grip').getBoundingClientRect(), r = d.getBoundingClientRect();
  const nx = r.left + (px - (g.left + g.width / 2)), ny = r.top + (py - (g.top + g.height / 2));
  cfg.pos.x = (nx + r.width / 2) / innerWidth; cfg.pos.y = (ny + r.height / 2) / innerHeight;
  placeDock();
  d.classList.toggle('snap-home', py < 80 && Math.abs(px - innerWidth / 2) < innerWidth * 0.22);   // back into the header
}
document.addEventListener('pointerdown', e => {
  const g = e.target.closest('.dock-grip'); if (!g || VIEW !== 'present') return;
  e.preventDefault();
  DOCKDRAG = true; document.body.classList.add('dock-dragging');
  dockFollow(e.clientX, e.clientY);
});
document.addEventListener('pointermove', e => {
  if (!DOCKDRAG) return;
  P.lastMove = Date.now();
  dockFollow(e.clientX, e.clientY);
});
document.addEventListener('pointerup', () => {
  if (!DOCKDRAG) return;
  DOCKDRAG = null; document.body.classList.remove('dock-dragging');
  const d = $('#p-dock');
  if (d.classList.contains('snap-home')) dockCfg().pos = { mode: 'header' };
  d.classList.remove('snap-home');
  placeDock(); save();
});
// ---------- customize panel: checklist + drag to reorder
/** A labelled row of segmented buttons for the Customize toolbar panel. */
function dcSeg(label, key, opts, cur) {
  return `<div class="dc-lrow"><span>${label}</span><span class="dc-seg" role="group" aria-label="${label}">${opts.map(([v, l]) => `<button type="button" data-dc-opt="${key}" data-v="${v}" aria-pressed="${String(v) === String(cur)}">${l}</button>`).join('')}</span></div>`;
}
function renderDockCustom() {
  $('#dock-custom')?.remove();
  if (!P.dockCustom) return;
  const cfg = dockCfg();
  const panel = document.createElement('div'); panel.id = 'dock-custom'; panel.className = 'dock-custom';
  panel.innerHTML = `<div class="dc-head"><b>Toolbar</b><span class="grow"></span><button class="iconbtn pop-x" data-action="dock-custom" title="Close" aria-label="Close">${IC('ico:close')}</button></div>
    <div class="dc-note">Choose where each button goes: on the <b>Bar</b>, in <b>Open</b> (＋ Open menu), or <b>Hidden</b>. Drag ≡ to reorder.</div>
    <div class="dc-list">${cfg.order.filter(id => DOCK_ITEMS[id]).map(id => { const it = DOCK_ITEMS[id];
      const inOpen = (cfg.inOpen || []).includes(id);
      const launcher = DOCK_LAUNCHERS.includes(id);
      const place = cfg.hidden.includes(id) ? 'off' : inOpen ? 'open' : 'bar';
      const canOpen = !it.locked && !it.sep && !launcher && id !== 'window' && !it.special;
      const opts = it.locked ? [['bar', 'Bar']] : launcher ? [['bar', 'Bar'], ['off', 'Open']] : it.sep ? [['bar', 'Bar'], ['off', 'Hidden']] : canOpen ? [['bar', 'Bar'], ['open', 'Open'], ['off', 'Hidden']] : [['bar', 'Bar'], ['off', 'Hidden']];
      return `<div class="dc-row ${it.sep ? 'sep' : ''} ${place === 'off' && !launcher ? 'is-off' : ''}" draggable="true" data-id="${id}">
      <span class="dc-grip">≡</span>
      <span class="dc-ico">${it.sep ? '' : dockIcon(id, it) || ''}</span>
      <span class="dc-name" title="${esc(it.label)}">${esc(it.label)}</span>
      <span class="dc-seg" role="group" aria-label="Where ${esc(it.label)} goes">${opts.map(([v, l]) => `<button type="button" data-dock-place="${id}" data-v="${v}" aria-pressed="${place === v}" ${v === 'open' ? 'title="Show in ＋ Open menu"' : ''}>${l}</button>`).join('')}</span></div>`; }).join('')}</div>
    <div class="dc-look">
      ${dcSeg('Size', 'size', [['s', 'S'], ['m', 'M'], ['l', 'L']], cfg.size || 'm')}
      ${dcSeg('Color', 'color', [['dark', 'Dark'], ['light', 'Light'], ['class', 'Class']], cfg.color || 'light')}
      ${dcSeg('Shrink when idle', 'hide', (() => { const cur = Number(S.settings.hideDockAfter ?? 0), o = [[0, 'Never'], [3, '3 s'], [10, '10 s'], [30, '30 s']]; if (!o.some(([v]) => v === cur)) o.push([cur, `${cur} s`]); return o.sort((a, b) => a[0] - b[0]); })(), Number(S.settings.hideDockAfter ?? 0))}
      <div class="dc-lrow"><span>See-through</span><input type="range" min="25" max="100" step="5" data-dock-opt="alpha" value="${cfg.alpha ?? 90}"></div>
      <label class="dc-lrow"><span>Labels under icons</span><input type="checkbox" class="dc-sw" role="switch" data-dock-labels ${cfg.labels ? 'checked' : ''}></label>
      <label class="dc-lrow"><span>Icons</span><input type="checkbox" class="dc-sw" role="switch" data-dock-emoji ${iconOn('dock') ? 'checked' : ''}></label>
      <div class="dc-lrow"><span>Icon for each button</span><button data-action="icons-open">${IC('ico:icons')} Icons…</button></div>
      ${dcSeg('Manage logo', 'logo', [['ico:logo', 'Mono'], ['logo-colour', 'Color'], ['-', 'None']], icoCfg().dock?.edit === 'ico:edit' ? 'ico:logo' : (icoCfg().dock?.edit ?? 'ico:logo'))}
      <div class="dc-lrow"><span>Position</span><span class="dc-seg" role="group" aria-label="Toolbar position">${(() => { const dp = cfg.pos || { mode: 'header' }; const spot = dp.mode === 'header' ? 'top' : dp.vertical ? ((dp.x ?? 0.5) < 0.5 ? 'left' : 'right') : ((dp.y ?? 0.5) < 0.5 ? 'top' : 'bottom'); return [['top', 'Top'], ['bottom', 'Bottom'], ['left', 'Left'], ['right', 'Right']].map(([v, l]) => `<button type="button" data-action="dock-spot" data-spot="${v}" aria-pressed="${spot === v}">${l}</button>`).join(''); })()}</span></div>
    </div>
    <div class="dc-btns"><button data-action="dock-reset">Reset toolbar</button></div>`;
  $('#present').appendChild(panel);
  const r = $('#p-dock').getBoundingClientRect();
  panel.style.left = clamp(r.left + r.width / 2 - panel.offsetWidth / 2, 8, innerWidth - panel.offsetWidth - 8) + 'px';
  panel.style.top = clamp(r.bottom + 8 < innerHeight - panel.offsetHeight ? r.bottom + 8 : r.top - panel.offsetHeight - 8, 8, innerHeight - panel.offsetHeight - 8) + 'px';
  // drag to reorder (native drag & drop)
  let dragId = null;
  panel.addEventListener('dragstart', e => { const row = e.target.closest('.dc-row'); dragId = row?.dataset.id; row?.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId || ''); });
  panel.addEventListener('dragend', () => { dragId = null; renderDockCustom(); });
  panel.addEventListener('dragover', e => {
    const row = e.target.closest('.dc-row'); if (!row || !dragId || row.dataset.id === dragId) return;
    e.preventDefault();
    const order = cfg.order, from = order.indexOf(dragId);
    const r2 = row.getBoundingClientRect(), after = e.clientY > r2.top + r2.height / 2;
    order.splice(from, 1);
    let to = order.indexOf(row.dataset.id) + (after ? 1 : 0);
    order.splice(to, 0, dragId);
    const list = panel.querySelector('.dc-list'), moving = list.querySelector(`[data-id="${dragId}"]`);
    after ? row.after(moving) : row.before(moving);
    save(); renderDock();
  });
  panel.addEventListener('input', e => { if (e.target.dataset.dockOpt === 'alpha') { cfg.alpha = Number(e.target.value); applyDockLook(); } });
  // Bar / ⋯ / Off for each button, and the segmented look options
  panel.addEventListener('click', e => {
    const b = e.target.closest('button[data-dock-place], button[data-dc-opt]'); if (!b) return;
    if (b.dataset.dockPlace) {
      const id = b.dataset.dockPlace, v = b.dataset.v, hid = new Set(cfg.hidden), inOp = new Set(cfg.inOpen || []);
      hid.delete(id); inOp.delete(id);
      if (v === 'off') hid.add(id); if (v === 'open') inOp.add(id);
      cfg.hidden = [...hid]; cfg.menu = []; cfg.inOpen = [...inOp];
    } else if (b.dataset.dcOpt === 'hide') S.settings.hideDockAfter = Number(b.dataset.v);
    else if (b.dataset.dcOpt === 'logo') { const g = (icoCfg().dock ||= {}); if (b.dataset.v === 'ico:logo') delete g.edit; else g.edit = b.dataset.v; }   // Mono = the default, so nothing stored
    else cfg[b.dataset.dcOpt] = b.dataset.v;
    const keep = panel.querySelector('.dc-list')?.scrollTop || 0, keepP = panel.scrollTop;
    save(); renderDock(); renderDockCustom();
    const np = $('#dock-custom'); if (np) { np.scrollTop = keepP; const l = np.querySelector('.dc-list'); if (l) l.scrollTop = keep; }
  });
  panel.addEventListener('change', e => {
    const el = e.target;
    if (el.dataset.dockShow) { const set = new Set(cfg.hidden); el.checked ? set.delete(el.dataset.dockShow) : set.add(el.dataset.dockShow); cfg.hidden = [...set]; }
    if (el.dataset.dockMenu) { const set = new Set(cfg.menu); el.checked ? set.add(el.dataset.dockMenu) : set.delete(el.dataset.dockMenu); cfg.menu = [...set]; }
    if (el.dataset.dockLabels !== undefined) cfg.labels = el.checked;
    if (el.dataset.dockEmoji !== undefined) (icoCfg().show ||= {}).dock = el.checked;
    if (el.dataset.dockIcon) { const g = (icoCfg().dock ||= {}), v = el.value.trim(); if (v) g[el.dataset.dockIcon] = v; else delete g[el.dataset.dockIcon]; }
    if (el.dataset.dockOpt) cfg[el.dataset.dockOpt] = el.dataset.dockOpt === 'alpha' ? Number(el.value) : el.value;
    if (el.dataset.dockHide !== undefined) S.settings.hideDockAfter = Number(el.value);
    save(); renderDock();
  });
}
