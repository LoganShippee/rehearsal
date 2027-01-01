'use strict';
/* Rehearsal Present Screen — Free Windows & External Companion Apps.
   Loaded right after web/app.js by index.html and embed-classroom.html.
   Windows float over the Present screen: web pages, PDFs/pictures/videos, class resources, warm-up.
   Each class remembers its own arrangement (S.windows[classId]); outside class it's S.windows._free.
   Web windows can be "embedded" (an iframe: drawing/timers on top, but some sites refuse) or
   "full browser" (a real browser view under the page, shown through a hole — every site works). */

const WIN = { key: null, sig: '', drag: null, nav: {}, lastSync: '', cutSig: '' };
const TOUR_SAMPLE_WIN = {
  id: '__tour_win', kind: 'tour', customTitle: 'Sample Window — Pin (📌) to Class or Tile (▦)',
  x: 0.34, y: 0.16, w: 0.48, h: 0.42, z: 999, __tourSample: true,
};
const winKeyOf = ctx => ctx.mode === 'class' ? ctx.cls.id : '_free';
function curWinKey() { return winKeyOf(context(now())); }
function winList(key = curWinKey()) { S.windows ||= {}; return (S.windows[key] ||= []); }
const findWin = id => (P.tourWin && id === '__tour_win') ? TOUR_SAMPLE_WIN : winList().find(w => w.id === id);
const topZ = list => list.reduce((m, w) => Math.max(m, w.z || 0), 0);
function winRes(w) { if (w.kind !== 'res') return null; for (const c of S.classes) { const r = c.resources.find(x => x.id === w.resId); if (r) return r; } return null; }
function winURL(w) { if (w.kind === 'web') return w.url || ''; const r = winRes(w); return r?.url || ''; }
function findRes(id) { if (P.tourSampleCls) { const r = (P.tourSampleCls.resources || []).find(x => x.id === id); if (r) return r; } for (const c of S.classes) { const r = c.resources.find(x => x.id === id); if (r) return r; } return null; }

function mountSightHosts(root = document) {
  if (typeof mountScore === 'function') {
    for (const h of root.querySelectorAll('[data-score-win]')) { const w = findWin(h.dataset.scoreWin); if (w?.score) mountScore(h, w.score, () => save(), 'w' + w.id); }
    for (const h of root.querySelectorAll('[data-score-res]')) { const r = findRes(h.dataset.scoreRes); if (r?.score) mountScore(h, r.score, () => save(), 'r' + r.id + (h.closest('#stage-content') ? 's' : 'w')); }
  }
  if (typeof mountSight !== 'function') return;
  for (const h of root.querySelectorAll('[data-sr-win]')) { const w = findWin(h.dataset.srWin); if (w) { w.sr ||= srDefaults(); mountSight(h, w.sr, () => save()); } }
  for (const h of root.querySelectorAll('[data-sr-res]')) { const r = findRes(h.dataset.srRes); if (r?.sight) mountSight(h, r.sight, () => save()); }
  if (typeof mountPdf === 'function') {
    for (const h of root.querySelectorAll('[data-pdf-res]')) { const r = findRes(h.dataset.pdfRes); if (r?.fileId) mountPdf(h, fileDirectURL(r.fileId), (r.pdf ||= {}), () => save(), pdfInkOpts(r.fileId, { res: r })); }
    for (const h of root.querySelectorAll('[data-pdf-win]')) {
      const w = findWin(h.dataset.pdfWin); if (!w) continue;
      const fid = w.kind === 'file' ? w.fileId : winRes(w)?.fileId; if (fid) mountPdf(h, fileDirectURL(fid), (w.pdf ||= {}), () => save(), pdfInkOpts(fid, { win: w }));
    }
  }
  mountWidgets(root);
  if (typeof mountFilesBrowser === 'function') for (const h of root.querySelectorAll('[data-files-win]')) mountFilesBrowser(h);
  if (typeof mountAudioPlayer === 'function') for (const h of root.querySelectorAll('[data-aud-file]')) mountAudioPlayer(h, h.dataset.audFile);
  if (typeof mountTuner === 'function') for (const h of root.querySelectorAll('[data-mu-win]')) {
    const id = h.dataset.muWin; let kind, st;
    if (h.dataset.muRes) { const r = findRes(h.dataset.muRes); if (!r?.music) continue; kind = r.music.kind; st = (r.music.mu ||= muDefaults(kind)); }   // pinned to a class
    else { const w = findWin(id); if (!w) continue; w.mu ||= muDefaults(w.kind); kind = w.kind; st = w.mu; }
    (kind === 'tuner' ? mountTuner : mountMetronome)(h, st, () => save(), id);
  }
}

function winTitle(w) {
  if (w.customTitle) return w.customTitle;
  if (w.kind === 'sight') return 'Sight reading';
  if (w.kind === 'rush' || w.kind === 'dash') return 'Rhythm Rush';
  if (w.kind === 'rocket') return 'Solfege Rocket';
  if (w.kind === 'theory') return 'Theory practice';
  if (w.kind === 'score') return (w.score?.name || S.files[w.score?.fileId]?.name || 'Score').replace(/\.(mxl|musicxml|xml|mscz|mscx)$/i, '');
  if (w.kind === 'tuner') return 'Tuner & drone';
  if (w.kind === 'metro') return 'Metronome';
  if (w.kind === 'cal') return 'Calendar';
  if (w.kind === 'rec') return 'Recorder';
  if (w.kind === 'yt') return 'YouTube';
  if (w.kind === 'piano') return 'Piano & Warm-up';
  if (w.kind === 'solboard') return 'Solfege board';
  if (w.kind === 'prog') { const c = currentClass(); return 'Progress' + (c ? ' — ' + c.name : ''); }
  if (WIDGETS[w.kind]) return WIDGETS[w.kind].title;
  if (w.kind === 'app') return (w.appName || 'App') + (w.title ? ' — ' + w.title : '');
  if (w.kind === 'warmup') return 'Text';
  if (w.kind === 'files') return 'Files';
  if (w.kind === 'file') return S.files[w.fileId]?.name || 'File';
  if (w.kind === 'res') return winRes(w)?.title || 'Resource';
  if (w.title) return w.title;
  try { return new URL(w.url).hostname.replace(/^www\./, ''); } catch { return 'New window'; }
}
function winIcon(w) {
  if (!iconOn('win')) return '';
  const v = winIcon0(w); return v === '-' ? '' : IC(v);
}
function winIcon0(w) {
  if (w.icon) return w.icon;
  if (w.kind === 'sight') return 'ico:sight';
  if (w.kind === 'rush' || w.kind === 'dash') return 'ico:rush';
  if (w.kind === 'rocket') return 'ico:rocket';
  if (w.kind === 'theory') return 'ico:book';
  if (w.kind === 'score') return 'ico:score';
  if (w.kind === 'tuner') return 'ico:tuner';
  if (w.kind === 'metro') return 'ico:metro';
  if (WIDGETS[w.kind]) return WIDGETS[w.kind].icon;
  if (w.kind === 'app') return 'ico:app';
  if (w.kind === 'warmup') return 'ico:warmup';
  if (w.kind === 'files') return 'ico:folder';
  if (w.kind === 'file') { const r = { fileId: w.fileId }; return kindIcon(resKind(r)); }
  if (w.kind === 'res') { const r = winRes(w); return r ? resIcon(r) : 'ico:warn'; }
  return 'ico:web';
}
function setSpaceTargetForWin(w) {
  if (!w || w.id === '__tour_win') return;
  const r = winRes(w);
  const k = w.kind === 'res'
    ? (r?.sight ? 'sight' : r?.score ? 'score' : r?.widget?.kind || r?.music?.kind || (r?.fileId && resKind(r) === 'audio' ? 'aud' : ''))
    : (w.kind === 'file' && resKind({ fileId: w.fileId }) === 'audio' ? 'aud' : w.kind);
  if (k === 'piano') window.__spaceTarget = 'piano';
  else if (k === 'sight') window.__spaceTarget = 'sr';
  else if (k === 'score') window.__spaceTarget = 'sp';
  else if (k === 'rec') window.__spaceTarget = 'rec';
  else if (k === 'metro') window.__spaceTarget = 'met';
  else if (k === 'rush' || k === 'dash') window.__spaceTarget = 'rush';
  else if (k === 'aud') {
    window.__spaceTarget = 'aud';
    const audEl = $(`.win[data-win="${w.id}"] .aud-host`);
    if (audEl) window.__audActive = audEl;
  }
}
function addWindow(w, size) {
  const list = winList();
  const front = list.length ? list.reduce((a, b) => (b.z || 0) > (a.z || 0) ? b : a) : null;
  const ww = size?.w || 0.56, hh = size?.h || 0.78;
  const stepX = Math.max(0.022, 28 / Math.max(800, innerWidth));
  const stepY = Math.max(0.03, 28 / Math.max(600, innerHeight));
  const maxX = Math.max(0.01, 0.98 - ww), maxY = Math.max(0.01, 0.98 - hh);
  let x = 0.04, y = 0.03;
  if (front && !front.max) {
    x = front.x + stepX; y = front.y + stepY;
  } else if (list.length) {
    const n = list.length;
    x = 0.04 + stepX * (n % 6); y = 0.03 + stepY * (n % 6);
  }
  if (x > maxX) x = 0.02 + (x % Math.max(0.04, maxX));
  if (y > maxY) y = 0.02 + (y % Math.max(0.04, maxY));
  x = clamp(x, 0.01, maxX);
  y = clamp(y, 0.01, maxY);
  for (let tries = 0; tries < 8 && list.some(o => !o.max && Math.abs(o.x - x) < 0.015 && Math.abs(o.y - y) < 0.015); tries++) {
    x = clamp(x + stepX > maxX ? 0.02 + tries * 0.012 : x + stepX, 0.01, maxX);
    y = clamp(y + stepY > maxY ? 0.02 + tries * 0.015 : y + stepY, 0.01, maxY);
  }
  Object.assign(w, { id: uid(), x, y, w: ww, h: hh, z: topZ(list) + 1 });
  setSpaceTargetForWin(w);
  list.push(w); save(); P.winMenu = false; renderWinMenu(); renderDock(); WIN.sig = ''; renderWins(context(now()));
  setSpaceTargetForWin(w);
  return w;
}
function tileWindows() {
  const list = winList(); if (!list.length) return toast('No windows open. Use ＋ Open to open one.');
  const n = list.length, cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols), g = 0.01;
  list.forEach((w, i) => {
    const c = i % cols, r = Math.floor(i / cols);
    const inRow = r === rows - 1 ? n - cols * (rows - 1) : cols;  // last row stretches to fill
    const cw = (1 - g * (inRow - 1)) / inRow, rh = (1 - g * (rows - 1)) / rows;
    w.max = false; w.x = c * (cw + g); w.w = cw; w.y = r * (rh + g); w.h = rh;
  });
  save(); applyWinGeom();
}
function winIsNative(w) {
  if (!IS_NATIVE || !w) return false;
  const target = winRes(w) || w;
  if (target.markupMode) return false;
  const u = winURL(w);
  if (resKind({ url: u }) === 'slides' && target.mode === 'present') return false;
  if (w.native != null) return !!w.native;
  return !!u && autoNativeWeb(u);
}
function winTargetURL(w) {
  const r = winRes(w), u = winURL(w);
  if (!u) return '';
  const target = r || w;
  if (resKind({ url: u }) === 'slides' && target.mode === 'present') return slidesPresentURL(u);
  if (target.mode === 'edit') return editURL(embedURL(u));
  if (winIsNative(w)) return resKind({ url: u }) === 'slides' ? editURL(u) : u;
  return embedURL(u);
}
function winBodyHTML(w) {
  if (w.id === '__tour_win') return `<div class="win-start"><div><b>Floating window preview</b><br><span style="font-size:13px;color:#6b7385">Use <b>Pin</b> (${IC('ico:pin')}) in the top bar to save any tool or web page as a class tab, or <b>Tile</b> (${IC('ico:tile')}) to snap it to part of the screen.</span></div></div>`;
  if (winIsNative(w)) return '';
  if (w.kind === 'sight') return `<div class="sr-host" data-sr-win="${w.id}"></div>`;
  // Games are web-only now: a game window saved in the Mac/Windows app points to the web version instead
  if (IS_NATIVE && (w.kind === 'rush' || w.kind === 'dash' || w.kind === 'rocket')) return `<div style="display:grid;place-items:center;height:100%;padding:20px;text-align:center"><div><p>${esc(winTitle(w))} now plays in the web version, where it runs best.</p><button class="btn" data-action="open-external" data-url="https://app.rehearsalmusic.com/${w.kind === 'rocket' ? 'gate-singer' : 'rhythm-rush'}.html">Open in browser</button></div></div>`;
  if (w.kind === 'rush' || w.kind === 'dash') return `<iframe class="rush-frame" src="rhythm-rush.html" style="width:100%;height:100%;border:0;display:block;background:#0d111d" allow="autoplay"></iframe>`;
  if (w.kind === 'rocket') return `<iframe class="rocket-frame" src="gate-singer.html" style="width:100%;height:100%;border:0;display:block;background:#0b1020" allow="microphone; autoplay"></iframe>`;
  if (w.kind === 'theory') return `<iframe src="worksheet.html" style="width:100%;height:100%;border:0;display:block;background:#f7f8fb"></iframe>`;
  if (w.kind === 'score') return `<div class="score-host" data-score-win="${w.id}"></div>`;
  if (w.kind === 'res' && winRes(w)?.score) return `<div class="score-host" data-score-res="${w.resId}"></div>`;
  if (w.kind === 'tuner' || w.kind === 'metro') return `<div class="mu-host" data-mu-win="${w.id}"></div>`;
  if (WIDGETS[w.kind]) return widgetHost(w.kind, '', `data-wg-win="${w.id}"`);
  if (w.kind === 'res' && winRes(w)?.widget) return widgetHost(winRes(w).widget.kind, '', `data-wg-res="${w.resId}"`);
  if (w.kind === 'res' && winRes(w)?.music) return `<div class="mu-host" data-mu-win="r-${w.resId}-w${w.id}" data-mu-res="${w.resId}"></div>`;
  if (w.kind === 'res' && winRes(w)?.sight) return `<div class="sr-host" data-sr-res="${w.resId}"></div>`;
  if (w.kind === 'warmup') return boardWinHTML(currentClass());
  if (w.kind === 'files') return `<div class="files-host" data-files-win="${w.id}"></div>`;
  if (w.kind === 'res' && winRes(w)?.filesBrowser) return `<div class="files-host" data-files-win="res-${w.resId}-w${w.id}"></div>`;
  if (w.kind === 'file' || (w.kind === 'res' && winRes(w)?.fileId)) {
    const fid = w.kind === 'file' ? w.fileId : winRes(w).fileId, k = resKind({ fileId: fid }), src = fileDirectURL(fid);
    if (k === 'image') return `<img src="${src}">`;
    if (k === 'video') return `<video src="${src}" controls style="background:#000"></video>`;
    if (k === 'audio') return `<div class="aud-host" data-aud-file="${fid}"></div>`;
    if (k === 'missing') return `<div class="win-start">This file is missing.</div>`;
    if (k === 'pdf') return `<div class="pdf-host" data-pdf-win="${w.id}"></div>`;
    return `<iframe src="${src}"></iframe>`;
  }
  const url = winURL(w);
  if (!url) {
    const sq = P.searchNotice?.[w.id];
    if (sq) return `<div class="win-start"><div>${IC('ico:web')}<br><b>Opened Google search in a new tab</b><br><span style="font-size:13px;opacity:.75">Searched for “${esc(sq)}”. Type another web address or search above and press ${IS_MAC_OS ? 'Return' : 'Enter'}.</span></div></div>`;
    return `<div class="win-start"><div>${IC('ico:web')}<br>Type a web address or a search above and press ${IS_MAC_OS ? 'Return' : 'Enter'}.${IS_NATIVE ? '<br><span style="font-size:13px;color:#888">Searches open in full browser mode.</span>' : ''}</div></div>`;
  }
  const src = winTargetURL(w);
  return `<iframe src="${esc(src)}" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
}
function winHTML(w) {
  if (w.kind === 'app') return `<div class="win native" data-win="${w.id}">
    <div class="win-bar" data-wdrag="${w.id}"><span class="wi">${IC('ico:app')}</span><span class="win-title">${esc(winTitle(w))}</span>
      ${w.status === 'editing'
        ? `<button class="mode editing" data-action="app-done" title="Go back to Rehearsal">${IC('ico:annotate')} Editing — click to finish</button>`
        : `<span class="app-hint">Click inside to edit</span>`}
      <button data-action="win-reload" data-id="${w.id}" title="Reconnect">${IC('ico:reload')}</button>
      <button data-action="win-snap" data-id="${w.id}" title="Tile this window">${IC('ico:tile')}</button>
      <button data-action="win-close" data-id="${w.id}" title="Close">${IC('ico:close')}</button></div>
    <div class="win-body"></div></div>`;
  const url = winURL(w), canNative = IS_NATIVE && (w.kind === 'web' || (w.kind === 'res' && !!url));
  const nat = winIsNative(w), isSlides = !!url && resKind({ url }) === 'slides', slideMode = (winRes(w) || w).mode;
  const pinned = ['res', 'warmup'].includes(w.kind);
  const nav = WIN.nav[w.id] || {};
  return `<div class="win ${nat ? 'native' : ''}" data-win="${w.id}">
    <div class="win-bar" data-wdrag="${w.id}">
      <span class="wi">${winIcon(w)}</span>
      ${nat ? `<button data-action="win-back" data-id="${w.id}" ${nav.back ? '' : 'disabled'} title="Back">‹</button><button data-action="win-fwd" data-id="${w.id}" ${nav.forward ? '' : 'disabled'} title="Forward">›</button>` : ''}
      ${w.kind === 'web' ? `<input class="win-url" data-wurl="${w.id}" value="${esc(w.url || '')}" placeholder="Search or type a web address" spellcheck="false">` : `<span class="win-title">${esc(winTitle(w))}</span>`}
      ${url || w.kind === 'file' ? `<button data-action="win-reload" data-id="${w.id}" title="Reload">${IC('ico:reload')}</button>` : ''}
      ${isSlides ? `<button class="mode ${slideMode === 'present' ? 'on' : ''}" data-action="win-slideshow" data-id="${w.id}" title="Play Google Slides as a live slideshow inside Rehearsal">${slideMode === 'present' ? 'Exit slideshow' : 'Slideshow'}</button>` : ''}
      ${canNative && url ? `<button class="mode ${P.webModeMenu?.target === 'win' && P.webModeMenu?.id === w.id ? 'on' : ''}" data-action="web-mode-menu" data-target="win" data-id="${w.id}" title="Switch between Embedded frame and Full browser">${nat ? 'Full browser ▾' : 'Embedded ▾'}</button>` : ''}
      ${!IS_NATIVE && w.kind === 'web' && url ? `<span class="swb-hint" title="Some sites block embedded frames in browser mode">Blocked? Use ↗</span>` : ''}
      ${canNative ? `<button class="mode ${(winRes(w) || w).markupMode ? 'on' : ''}" data-action="web-markup-toggle" data-target="win" data-id="${w.id}" title="${(winRes(w) || w).markupMode ? 'Stop drawing' : 'Draw on this page'}">${IC('ico:pen')} ${(winRes(w) || w).markupMode ? 'Done' : 'Draw'}</button>` : ''}
      ${w.kind === 'web' && w.url ? `<button data-action="bm-star" data-id="${w.id}" title="Bookmark this page">${IC('ico:star')}</button>` : ''}
      ${pinned ? `<span class="win-pinned-tag" title="Saved as a class tab">${IC('ico:pin')} Pinned</span>` : `<button data-action="win-pin" data-id="${w.id}" title="Save to this class's tabs">${IC('ico:pin')}</button>`}
      ${url ? `<button data-action="open-external" data-url="${esc(url)}" title="${IS_NATIVE ? 'Open in your web browser' : 'Open in a new tab'}">${IC('ico:external')}</button>` : ''}
      <button class="zoom-badge" data-action="win-zoom-reset" data-id="${w.id}" title="Pinch to zoom · click to reset" hidden>100%</button>
      <button data-action="win-snap" data-id="${w.id}" title="Tile this window">${IC('ico:tile')}</button>
      <button class="max-btn ${w.max ? 'on' : ''}" data-action="win-max" data-id="${w.id}" title="${w.max ? 'Back to normal size' : 'Maximize'}">${IC(w.max ? 'ico:restore' : 'ico:maximize')}</button>
      <button data-action="win-close" data-id="${w.id}" title="Close">${IC('ico:close')}</button>
    </div>
    ${w.kind === 'web' ? bmBarHTML(w) : ''}
    <div class="win-body">${winBodyHTML(w)}</div>
    <div class="win-rs" data-wresize="${w.id}"></div></div>`;
}
function ensureRushKeyForwarder() {
  if (window.__appRushKeysWired) return;
  window.__appRushKeysWired = true;
  const fwd = (action, e) => {
    if (e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (e.code !== 'Space' && e.key !== ' ' && e.code !== 'ArrowUp') return;
    const frames = [...document.querySelectorAll('.rush-frame')];
    if (!frames.length) return;
    const topFrame = frames.reduce((best, fr) => {
      const bz = Number(best.closest('.win')?.style.zIndex || 0);
      const fz = Number(fr.closest('.win')?.style.zIndex || 0);
      return fz >= bz ? fr : best;
    }, frames[0]);
    const topZAll = Math.max(0, ...[...document.querySelectorAll('#p-wins .win')].map(el => Number(el.style.zIndex || 0)));
    const rushZ = Number(topFrame.closest('.win')?.style.zIndex || 0);
    if ((window.__spaceTarget && window.__spaceTarget !== 'rush') || rushZ < topZAll) return;
    e.preventDefault();
    e.stopPropagation();
    if (action === 'down' && e.repeat) return;
    try { topFrame.contentWindow?.postMessage({ type: 'rd-key', action }, '*'); } catch {}
  };
  window.addEventListener('keydown', e => fwd('down', e), true);
  window.addEventListener('keyup', e => fwd('up', e), true);
}
function renderWins(ctx, force = false, reloadId = '') {
  const host = $('#p-wins'); if (!host) return;
  const key = winKeyOf(ctx), baseList = winList(key);
  const rawList = P.tourWin ? [...baseList, TOUR_SAMPLE_WIN] : baseList;
  const list = rawList.filter(w => w.kind !== 'scan');   // saved before Scan & fix moved to Manage
  // re-render only when the set of windows or their content changes (keeps iframes alive)
  const sig = key + '|' + !!P.tourWin + '|' + JSON.stringify(S.bookmarks || []).length + '|' + JSON.stringify(list.map(w => [w.id, w.kind, winIsNative(w), winIsNative(w) ? '' : winURL(w), w.fileId, w.resId, (winRes(w) || w).mode, winTitle(w)]));
  if (!force && sig === WIN.sig && key === WIN.key) return;
  const keyChanged = key !== WIN.key;
  if (keyChanged) {
    if (typeof boardSave === 'function') host.querySelectorAll('[data-board]').forEach(boardSave);
    host.innerHTML = '';
  }
  const typingWinId = !force && !keyChanged ? (document.activeElement?.dataset?.wurl || '') : '';
  const wantedIds = new Set(list.map(w => w.id));
  const existing = new Map([...host.querySelectorAll(':scope > .win[data-win]')].map(el => [el.dataset.win, el]));
  for (const [id, el] of existing) {
    if (wantedIds.has(id)) continue;
    if (typeof boardSave === 'function') el.querySelectorAll('[data-board]').forEach(boardSave);
    el.remove();
    existing.delete(id);
  }
  const mounted = [];
  let skipped = false;
  for (const w of list) {
    const html = winHTML(w), cur = existing.get(w.id);
    if (cur) {
      if (cur._winHTML === html && reloadId !== w.id) continue;
      if (typingWinId === w.id && reloadId !== w.id) { skipped = true; continue; }
      if (typeof boardSave === 'function') cur.querySelectorAll('[data-board]').forEach(boardSave);
      const t = document.createElement('template'); t.innerHTML = html.trim();
      const next = t.content.firstElementChild;
      if (next) { next._winHTML = html; cur.replaceWith(next); mounted.push([next, w]); }
    } else {
      const t = document.createElement('template'); t.innerHTML = html.trim();
      const next = t.content.firstElementChild;
      if (next) { next._winHTML = html; host.appendChild(next); mounted.push([next, w]); }
    }
  }
  if (!skipped) WIN.sig = sig; WIN.key = key;
  applyWinGeom();
  for (const [el, w] of mounted) {
    mountSightHosts(el);
    if (el.querySelector('.rush-frame')) ensureRushKeyForwarder();
    if ((w.zoom || 1) !== 1) applyZoom(w);
  }
}
function applyWinGeom() {
  const baseList = winList(), list = P.tourWin ? [...baseList, TOUR_SAMPLE_WIN] : baseList, top = topZ(list);
  for (const w of list) {
    const el = $(`.win[data-win="${w.id}"]`); if (!el) continue;
    const g = w.max ? { x: 0, y: 0, w: 1, h: 1 } : w;
    el.style.left = g.x * 100 + '%'; el.style.top = g.y * 100 + '%';
    el.style.width = g.w * 100 + '%'; el.style.height = g.h * 100 + '%';
    el.style.zIndex = w.z || 1;
    el.classList.toggle('front', w.z === top && list.length > 1);
    const mb = el.querySelector('.max-btn');
    if (mb && mb.classList.contains('on') !== !!w.max) { mb.classList.toggle('on', !!w.max); mb.title = w.max ? 'Back to normal size' : 'Maximize'; mb.innerHTML = IC(w.max ? 'ico:restore' : 'ico:maximize'); }
  }
  WIN.cutSig = '';
  // Move real browser/app views in the same frame as the page, not on the next 250 ms tick.
  if (VIEW === 'present') syncNative();
}
function bringToFront(w) {
  if (w.id === '__tour_win') return;
  setSpaceTargetForWin(w);
  const list = winList(); const t = topZ(list);
  if (w.z === t) return;
  w.z = t + 1;
  save(); applyWinGeom();
}
function openWebAddress(w, raw) {
  let q = raw.trim(); if (!q) return;
  const looksURL = /^https?:\/\//i.test(q) || (/^[^\s]+\.[a-z]{2,}([\/?#:].*)?$/i.test(q) && !q.includes(' '));
  let url;
  if (looksURL) url = /^https?:\/\//i.test(q) ? q : 'https://' + q;
  else { url = 'https://www.google.com/search?q=' + encodeURIComponent(q); if (IS_NATIVE && !w.native) w.native = true; }
  if (!IS_NATIVE && !looksURL) {
    native('openExternal', { url }) || window.open(url, '_blank');
    (P.searchNotice ||= {})[w.id] = q;
    document.activeElement?.blur(); WIN.sig = ''; renderWins(context(now()), true);
    toast('Opened Google search in a new tab.');
    return;
  }
  if (P.searchNotice) delete P.searchNotice[w.id];
  w.url = url; w.title = '';
  if (IS_NATIVE && w.native == null) { /* autoNativeWeb(url) decides */ }
  if (winIsNative(w)) native('webCmd', { id: w.id, action: 'load', url });
  save(); WIN.sig = ''; document.activeElement?.blur(); renderWins(context(now()), true);
}
function openStageAddress(resId, raw) {
  const res = findRes(resId); if (!res) return;
  let q = String(raw || '').trim(); if (!q) return;
  const looksURL = /^https?:\/\//i.test(q) || (/^[^\s]+\.[a-z]{2,}([\/?#:].*)?$/i.test(q) && !q.includes(' '));
  let url;
  if (looksURL) url = /^https?:\/\//i.test(q) ? q : 'https://' + q;
  else { url = 'https://www.google.com/search?q=' + encodeURIComponent(q); if (IS_NATIVE && !res.native) res.native = true; }
  if (!IS_NATIVE && !looksURL) {
    native('openExternal', { url }) || window.open(url, '_blank');
    (P.searchNotice ||= {})['stage-' + resId] = q;
    document.activeElement?.blur(); tick();
    toast('Opened Google search in a new tab.');
    return;
  }
  if (P.searchNotice) delete P.searchNotice['stage-' + resId];
  res.url = url;
  if (res.mode === 'present' && resKind(res) !== 'slides') res.mode = 'embed';
  P.forceStageUrl = res.id;
  const targetUrl = resTargetURL(res);
  if (isNativeWeb(res)) native('webCmd', { id: 'stage-' + res.id, action: 'load', url: targetUrl });
  save(); P.stageKey = ''; WIN.sig = ''; WIN.lastSync = ''; document.activeElement?.blur();
  const ifr = $('#stage-content iframe');
  if (ifr && !isNativeWeb(res)) ifr.src = targetUrl;
  tick();
}
function webModeMenuHTML(cfg, nat) {
  return `<div class="wmm-head"><b>Display mode</b><button class="wmm-x" data-action="web-mode-close" title="Close">${IC('ico:close')}</button></div>
    <button class="wmm-opt ${!nat ? 'on' : ''}" data-action="web-mode-set" data-target="${esc(cfg.target)}" data-id="${esc(cfg.id)}" data-native="0">
      <div class="wmm-t"><b>Embedded</b>${!nat ? '<span class="wmm-badge">Active</span>' : ''}</div>
      <div class="wmm-d">Opens inside Rehearsal. You can draw on it.</div>
    </button>
    <button class="wmm-opt ${nat ? 'on' : ''}" data-action="web-mode-set" data-target="${esc(cfg.target)}" data-id="${esc(cfg.id)}" data-native="1">
      <div class="wmm-t"><b>Full browser</b>${nat ? '<span class="wmm-badge">Active</span>' : ''}</div>
      <div class="wmm-d">For Google Docs and sites that won't open in Embedded. Drawing is off.</div>
    </button>`;
}
function renderWebModeMenu() {
  $('#web-mode-menu')?.remove();
  const cfg = P.webModeMenu; if (!cfg || VIEW !== 'present') return;
  let nat = false, btn = null;
  if (cfg.target === 'stage') {
    const r = findRes(cfg.id); if (!r) { P.webModeMenu = null; return; }
    nat = isNativeWeb(r);
    btn = $(`#stage-webbar [data-action="web-mode-menu"][data-id="${cfg.id}"]`);
  } else {
    const w = findWin(cfg.id); if (!w) { P.webModeMenu = null; return; }
    nat = winIsNative(w);
    btn = $(`.win[data-win="${cfg.id}"] [data-action="web-mode-menu"]`);
  }
  if (!btn) { P.webModeMenu = null; return; }
  const r = btn.getBoundingClientRect();
  const m = document.createElement('div');
  m.id = 'web-mode-menu';
  m.className = 'web-mode-menu';
  m.innerHTML = webModeMenuHTML(cfg, nat);
  $('#present').appendChild(m);
  m.style.left = clamp(r.right - m.offsetWidth, 8, innerWidth - m.offsetWidth - 8) + 'px';
  m.style.top = clamp(r.bottom + 6 + m.offsetHeight < innerHeight - 8 ? r.bottom + 6 : r.top - m.offsetHeight - 6, 8, innerHeight - m.offsetHeight - 8) + 'px';
}
window.__webNav = ({ id, url, title, back, forward }) => {
  WIN.nav[id] = { back, forward };
  if (typeof id === 'string' && id.startsWith('stage-')) {
    const rid = id.slice(6), r = findRes(rid);
    const keepSlidesUrl = r && r.mode === 'present' && resKind(r) === 'slides' && (url === slidesPresentURL(r.url) || /\/(embed|present|preview)(\?|$)/.test(url || ''));
    if (r && url && url !== 'about:blank' && !keepSlidesUrl) { r.url = url; save(); }
    const wb = $('#stage-webbar');
    if (wb) {
      const inp = wb.querySelector(`.stage-url[data-surl="${rid}"]`);
      if (inp && document.activeElement !== inp && url && url !== 'about:blank') inp.value = keepSlidesUrl ? r.url : url;
      const b = wb.querySelector('[data-action="stage-back"]'), f = wb.querySelector('[data-action="stage-fwd"]');
      if (b) b.disabled = !back; if (f) f.disabled = !forward;
    }
    return;
  }
  const w = findWin(id); if (!w) return;
  const target = winRes(w) || w;
  const keepWinSlidesUrl = target.mode === 'present' && resKind({ url: winURL(w) }) === 'slides' && (url === slidesPresentURL(winURL(w)) || /\/(embed|present|preview)(\?|$)/.test(url || ''));
  if (url && url !== 'about:blank' && w.kind === 'web' && !keepWinSlidesUrl) w.url = url;
  if (title) w.title = title;
  save();
  const el = $(`.win[data-win="${id}"]`); if (!el) return;
  const inp = el.querySelector('.win-url'); if (inp && document.activeElement !== inp) inp.value = w.url || '';
  const b = el.querySelector('[data-action="win-back"]'), f = el.querySelector('[data-action="win-fwd"]');
  if (b) b.disabled = !back; if (f) f.disabled = !forward;
};

// ---------- other apps' windows & pinned apps with previews (done natively)
const pinnedApps = () => (S.pinnedApps ||= []);
const appKey = a => String(a?.bundleId || a?.app || '').trim().toLowerCase();
const isAppPinned = a => { const k = appKey(a); return !!k && pinnedApps().some(p => appKey(p) === k); };
function syncPinnedAppMeta(wins) {
  let changed = false;
  for (const p of pinnedApps()) {
    const k = appKey(p), live = (wins || []).find(w => appKey(w) === k);
    if (!live) continue;
    if (live.appIcon && live.appIcon !== p.appIcon) { p.appIcon = live.appIcon; changed = true; }
    if (live.preview && live.preview !== p.preview) { p.preview = live.preview; changed = true; }
    if (live.title && live.title !== p.title) { p.title = live.title; changed = true; }
    if (live.app && live.app !== p.app) { p.app = live.app; changed = true; }
  }
  if (changed) save();
}
function togglePinApp(a) {
  const k = appKey(a); if (!k) return;
  const list = pinnedApps(), idx = list.findIndex(p => appKey(p) === k);
  if (idx >= 0) { list.splice(idx, 1); toast(`Unpinned ${a.app || 'app'}`); }
  else {
    list.push({ app: a.app || '', bundleId: a.bundleId || '', title: a.title || '', appIcon: a.appIcon || '', preview: a.preview || '' });
    toast(`Pinned ${a.app || 'app'}`);
  }
  save();
  P.stageKey = '';
  if (P.winMenu) renderWinMenu();
  if (VIEW === 'present') tick();
}
function findStageExternalApp(key) {
  if (!key) return null;
  if (P.dockedApp && appKey(P.dockedApp) === key) {
    const live = (P.lastApps || []).find(w => appKey(w) === key);
    return live ? { ...P.dockedApp, ...live, appIcon: live.appIcon || P.dockedApp.appIcon, preview: live.preview || P.dockedApp.preview } : P.dockedApp;
  }
  const p = pinnedApps().find(x => appKey(x) === key);
  if (p) {
    const live = (P.lastApps || []).find(w => appKey(w) === key);
    return live ? { ...p, ...live, appIcon: live.appIcon || p.appIcon, preview: live.preview || p.preview } : p;
  }
  return (P.lastApps || []).find(w => appKey(w) === key) || null;
}
function stageExternalAppTabsHTML() {
  const seen = new Set(), items = [];
  for (const p of pinnedApps()) {
    const k = appKey(p); if (!k || seen.has(k)) continue;
    seen.add(k); items.push({ ...p, key: k });
  }
  return items.map(a => `<span class="tabwrap tab-ext-app"><button data-action="stage-app" data-key="${esc(a.key)}" title="Switch to ${esc(a.app)} with your agenda on top">${a.appIcon ? `<img class="tab-app-ic" src="${a.appIcon}" alt="">` : IC('ico:app')}${esc(a.app || 'App')}</button><button class="tab-x" data-action="stage-app-close" data-key="${esc(a.key)}" title="Unpin app from workspace tabs">${IC('ico:close')}</button></span>`).join('');
}
function dockedStageHTML() { return ''; }
function dockStageApp(a) { launchCompanionApp(a); }
function syncDockedApp() { }
function undockStageApp() { }
window.__dockAppState = () => { };
function launchCompanionApp(a) {
  if (!a) return;
  const live = (P.lastApps || []).find(w => appKey(w) === appKey(a)) || a;
  const target = {
    app: live.app || a.app || '', bundleId: live.bundleId || a.bundleId || '',
    pid: live.pid || a.pid || 0, hwnd: live.hwnd || a.hwnd || 0,
    title: live.title || a.title || '', appIcon: live.appIcon || a.appIcon || '', preview: live.preview || a.preview || '',
  };
  if (!target.pid && !target.hwnd && target.bundleId) native('launchApp', { bundleId: target.bundleId });
  P.appPick = null; P.winMenu = false; P.compAppsOpen = false; P.compAppsHover = false;
  renderWinMenu(); renderDock();
  P.companion = { appName: target.app, bundleId: target.bundleId, title: target.title, appIcon: target.appIcon, preview: target.preview, pid: target.pid, hwnd: target.hwnd };
  native('companionStart', { app: target.app, bundleId: target.bundleId, pid: target.pid, hwnd: target.hwnd });
  native('listAppWindows');
  tick();
}
function appThumbHTML(a) {
  if (a.appIcon) return `<div class="app-thumb-sm"><img class="app-ic" src="${a.appIcon}" alt=""></div>`;
  if (a.preview) return `<div class="app-thumb-sm has-prev"><img class="app-prev" src="${a.preview}" alt=""></div>`;
  return `<div class="app-thumb-sm"><span class="app-ic-svg">${IC('ico:app')}</span></div>`;
}
function appCardHTML(a, idx, isPinnedList) {
  const pinned = isAppPinned(a), k = appKey(a), sub = a.title && a.title !== a.app ? a.title : '';
  const act = isPinnedList ? `data-action="wm-pin-app" data-key="${esc(k)}"` : `data-action="wm-app" data-i="${idx}"`;
  return `<div class="app-card ${pinned ? 'is-pinned' : ''}">
    <button class="app-card-go" ${act} title="Switch to ${esc(a.app)} with your agenda on top${sub ? ' — ' + esc(sub) : ''}">
      ${appThumbHTML(a)}
      <div class="app-card-meta"><span class="app-card-name">${esc(a.app || 'App')}</span>${sub ? `<span class="app-card-sub">${esc(sub)}</span>` : ''}</div>
    </button>
    <button class="app-pin-btn ${pinned ? 'on' : ''}" data-action="app-pin" data-key="${esc(k)}" ${isPinnedList ? '' : `data-i="${idx}"`} title="${pinned ? 'Unpin from workspace tabs' : 'Pin to workspace tabs'}">${IC('ico:pin')}<span>${pinned ? 'Pinned' : 'Pin'}</span></button>
  </div>`;
}
function appPickerHTML() {
  const pins = pinnedApps(), a = P.appPick;
  const pinSec = pins.length ? `<div class="wm-h">Pinned External Apps (also in workspace tabs)</div><div class="app-cards">${pins.map((p, i) => appCardHTML(p, i, true)).join('')}</div>` : '';
  if (!a) return pinSec;
  if (a === 'loading') return `${pinSec}<div class="wm-h">Looking for External Apps…</div>`;
  const wins = a.windows || [];
  return `${pinSec}<div class="wm-h">Other apps — your agenda floats on top</div>${wins.length ? `<div class="app-cards">${wins.map((w, i) => appCardHTML(w, i, false)).join('')}</div>` : '<div class="wm-note">No other open apps found.</div>'}`;
}
// Hide system helper windows, untitled background windows and exact duplicates.
const APP_SKIP = /^(loginwindow|universalAccessAuthWarn|AutoFill|Window Server|Wallpaper|Spotlight|Notification Center|Control Center|TextInputMenuAgent|CursorUIViewService|Open and Save Panel Service)/i;
window.__appWindows = data => {
  if (data && data.windows) {
    const seen = new Set();
    data.windows = data.windows.filter(w => {
      if (APP_SKIP.test(w.app || '')) return false;
      if (!w.onScreen && !w.title) return false;
      const k = w.app + '|' + w.title + '|' + w.onScreen;
      if (seen.has(k) && !w.title) return false;
      seen.add(k); return true;
    }).sort((a, b) => (b.onScreen - a.onScreen) || a.app.localeCompare(b.app) || a.title.localeCompare(b.title));
    P.lastApps = data.windows;
    syncPinnedAppMeta(data.windows);
    if (P.companion?.appName) {
      const m = data.windows.find(w => appKey(w) === appKey({ app: P.companion.appName, bundleId: P.companion.bundleId }));
      if (m) {
        if (m.appIcon) P.companion.appIcon = m.appIcon;
        if (m.preview) P.companion.preview = m.preview;
        if (m.title) P.companion.title = m.title;
      }
    }
  }
  P.appPick = data;
  if (P.winMenu) renderWinMenu();
  if (P.companion) tick();
};
// Size an app's frame so the real window fits 1:1 (scaled down only if it can't fit the screen).
function fitAppWindow(w) {
  const L = $('#p-wins')?.getBoundingClientRect(); if (!L || !w.realW) return;
  const bar = $(`.win[data-win="${w.id}"] .win-bar`)?.getBoundingClientRect().height || 33;
  let pw = w.realW + 4, ph = w.realH + bar + 4;
  const k = Math.min(1, L.width / pw, L.height / ph);   // too big for the screen → shrink to fit
  pw *= k; ph *= k;
  w.w = pw / L.width; w.h = ph / L.height; w.max = false;
  w.x = clamp(w.x, 0, Math.max(0, 1 - w.w)); w.y = clamp(w.y, 0, Math.max(0, 1 - w.h));
  applyWinGeom(); save();
}
window.addEventListener('resize', () => { for (const w of winList()) if (w.kind === 'app') fitAppWindow(w); });
window.__appWinState = ({ id, status, windowID, title, app, event, width, height }) => {
  for (const list of Object.values(S.windows || {})) {
    const w = list.find(x => x.id === id); if (!w) continue;
    if (event === 'size') { w.realW = width; w.realH = height; fitAppWindow(w); continue; }
    if (w.status !== status) { w.status = status; WIN.sig = ''; }
    if (status === 'ok') {
      const changed = w.windowID !== windowID || (title && w.title !== title);
      w.windowID = windowID; if (title) w.title = title; if (app) w.appName = app;
      if (changed) { save(); WIN.sig = ''; }
    }
    if (status === 'needs-input' && !WIN.inputWarned) { WIN.inputWarned = true; toast('Opening Settings. Turn on Rehearsal under Accessibility to click in other apps.', 6000); native('requestPermission', { which: 'input' }); }
  }
};

// ---------- free-window dragging, resizing, focus, address bar
document.addEventListener('pointerdown', e => {
  if (VIEW !== 'present') return;
  if (P.webModeMenu && !e.target.closest('.web-mode-menu, [data-action="web-mode-menu"]')) { P.webModeMenu = null; renderWebModeMenu(); WIN.sig = ''; renderWins(context(now()), true); tick(); }
  if (P.snapFor && !e.target.closest('.snap-menu, [data-action="win-snap"]')) { P.snapFor = null; renderSnapMenu(); }
  if (BM.open && !e.target.closest('.bm-menu, [data-action="bm-folder"]')) { BM.open = null; renderBmMenu(); }
  if (P.dockCustom && !e.target.closest('.dock-custom, [data-action="dock-custom"]')) { P.dockCustom = false; renderDockCustom(); renderDock(); }
  if (P.winMenu && !e.target.closest('.win-menu, [data-action="win-menu"]')) { P.winMenu = false; P.appPick = null; P.gamesPick = false; renderWinMenu(); renderDock(); }
  const winEl = e.target.closest('.win'); if (!winEl) return;
  const w = findWin(winEl.dataset.win); if (!w) return;
  bringToFront(w);
  const bar = e.target.closest('[data-wdrag]'), rs = e.target.closest('[data-wresize]');
  if ((!bar && !rs) || e.target.closest('button, input')) return;
  e.preventDefault();
  if (w.max) { w.max = false; applyWinGeom(); }
  const L = $('#p-wins').getBoundingClientRect();
  WIN.drag = { w, mode: rs ? 'resize' : 'move', sx: e.clientX, sy: e.clientY, ox: w.x, oy: w.y, ow: w.w, oh: w.h, L };
  $('#p-wins').classList.add('dragging');
});
document.addEventListener('pointermove', e => {
  const d = WIN.drag; if (!d) return;
  const dx = (e.clientX - d.sx) / d.L.width, dy = (e.clientY - d.sy) / d.L.height, w = d.w;
  if (d.mode === 'move') { w.x = clamp(d.ox + dx, -w.w + 0.08, 0.95); w.y = clamp(d.oy + dy, 0, 0.95); }
  else { w.w = clamp(d.ow + dx, 0.15, 1.2 - w.x); w.h = clamp(d.oh + dy, 0.15, 1.05 - w.y); }
  applyWinGeom();
});
document.addEventListener('pointerup', () => {
  if (!WIN.drag) return;
  WIN.drag = null; $('#p-wins')?.classList.remove('dragging'); save();
});
document.addEventListener('keydown', e => {
  const id = e.target?.dataset?.wurl;
  if (id) {
    if (e.key === 'Enter') { const w = findWin(id); if (w) openWebAddress(w, e.target.value); }
    if (e.key === 'Escape') { e.target.value = findWin(id)?.url || ''; e.target.blur(); }
    return;
  }
  const sid = e.target?.dataset?.surl;
  if (sid) {
    if (e.key === 'Enter') { e.preventDefault(); openStageAddress(sid, e.target.value); }
    if (e.key === 'Escape') { e.preventDefault(); e.target.value = findRes(sid)?.url || ''; e.target.blur(); }
  }
});
