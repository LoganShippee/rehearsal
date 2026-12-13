// Classroom Fullscreen Notation Mode for Sight Reading, Score Practice, and Piano Warm-up.
// Expands the active notation canvas to fill the viewport while keeping .ink (z-index: 20)
// above the music so teachers can still annotate live, with a floating auto-hiding playback pill.
(() => {
  let NFS = null; // { host, kind, extra, container, pill, timer, idleT, weEnteredFS, hiddenControls }

  const ic = (name, fallback = '') => (typeof IC === 'function' ? IC(name) : fallback);
  const escHtml = s => (typeof esc === 'function' ? esc(s) : String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

  function isBrowserFS() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }

  function isPlayingNow() {
    if (!NFS) return false;
    if (NFS.kind === 'sr') return !!(NFS.host.__srState?.().playing);
    if (NFS.kind === 'sp') return !!(NFS.extra?.playing || NFS.host.__spCtl?.playing);
    if (NFS.kind === 'piano') return !!(NFS.host.__pianoState?.().playing);
    return false;
  }

  function clearIdle() {
    if (!NFS) return;
    clearTimeout(NFS.idleT);
    NFS.pill?.classList.remove('is-idle');
  }

  function bumpIdle() {
    if (!NFS || !NFS.pill) return;
    clearTimeout(NFS.idleT);
    NFS.pill.classList.remove('is-idle');
    if (isPlayingNow()) {
      NFS.idleT = setTimeout(() => {
        if (NFS && NFS.pill && isPlayingNow()) NFS.pill.classList.add('is-idle');
      }, 3500);
    }
  }

  function pillHTML() {
    if (!NFS) return '';
    const { host, kind } = NFS;
    if (kind === 'sr') {
      const info = host.__srState?.() || {};
      const st = info.st || {};
      const o = st[st.mode] || {};
      const playing = !!info.playing;
      const zoomPct = Math.round((info.zoom || 1) * 100);
      const isRhy = st.mode === 'rhythm' || (st.mode === 'solfege' && st.solRhythm);
      const lblOn = isRhy ? !!o.showCounts : !!st.show;
      const lblTitle = isRhy ? 'Toggle rhythm counts (S)' : 'Toggle solfege syllables (S)';
      const lblText = isRhy ? 'Counts' : 'Syllables';
      return `
        <button type="button" class="nfs-primary" data-nfs="play" title="Play / Stop (Space)">${playing ? ic('ico:stop') + ' Stop' : ic('ico:play') + ' Play'}</button>
        <span class="nfs-sep" aria-hidden="true"></span>
        <span class="nfs-lbl">Tempo</span><span class="nfs-grp" title="Tempo (BPM)">
          <button type="button" data-nfs="bpm" data-d="-5" aria-label="Slower">${ic('ico:minus')}</button>
          <span class="nfs-val">${o.tempo || 72} <small>BPM</small></span>
          <button type="button" data-nfs="bpm" data-d="5" aria-label="Faster">${ic('ico:plus')}</button>
        </span>
        <button type="button" class="${o.metronome ? 'on' : ''}" data-nfs="metro" title="Metronome (M)">${ic('ico:metro')}</button>
        ${st.mode !== 'build' ? `<button type="button" data-nfs="new" title="New example (N)">${ic('ico:random')} New</button>` : ''}
        <button type="button" class="${lblOn ? 'on' : ''}" data-nfs="lbl" title="${lblTitle}">${ic('ico:music')} ${lblText}</button>
        <span class="nfs-sep" aria-hidden="true"></span>
        <span class="nfs-lbl">Zoom</span><span class="nfs-grp" title="Zoom (+ / − / 0)">
          <button type="button" data-nfs="zoom" data-d="-1" aria-label="Zoom out">${ic('ico:minus')}</button>
          <button type="button" class="nfs-zpct" data-nfs="zoom-reset" title="Reset zoom (0)">${zoomPct}%</button>
          <button type="button" data-nfs="zoom" data-d="1" aria-label="Zoom in">${ic('ico:plus')}</button>
        </span>
        <button type="button" class="nfs-exit" data-nfs="exit" title="Exit Fullscreen Notation (Esc)">${ic('ico:close')} Exit</button>`;
    }
    if (kind === 'sp') {
      const ctl = NFS.extra || host.__spCtl;
      const st = ctl?.st || {};
      const playing = !!ctl?.playing;
      const zoomPct = Math.round((st.zoom || 1) * 100);
      const loopOn = !!st.loop?.on;
      const la = Math.min(st.loop?.a ?? 0, st.loop?.b ?? 0);
      const lb = Math.max(st.loop?.a ?? 0, st.loop?.b ?? 0);
      const mNum = i => ctl?.sc?.measures?.[i]?.num ?? String(i + 1);
      const loopLbl = loopOn ? (la === lb ? `m.${mNum(la)}` : `m.${mNum(la)}–${mNum(lb)}`) : 'Loop';
      return `
        <button type="button" class="nfs-primary" data-nfs="play" title="Play / Stop (Space)">${playing ? ic('ico:stop') + ' Stop' : ic('ico:play') + ' Play'}</button>
        <span class="nfs-sep" aria-hidden="true"></span>
        <span class="nfs-lbl">Tempo</span><span class="nfs-grp" title="Tempo (%)">
          <button type="button" data-nfs="tempo" data-d="-5" aria-label="Slower">${ic('ico:minus')}</button>
          <span class="nfs-val">${st.tempo || 100}%</span>
          <button type="button" data-nfs="tempo" data-d="5" aria-label="Faster">${ic('ico:plus')}</button>
        </span>
        <button type="button" class="${st.metronome ? 'on' : ''}" data-nfs="metro" title="Metronome (M)">${ic('ico:metro')}</button>
        <button type="button" class="${loopOn ? 'on' : ''}" data-nfs="loop" title="Toggle loop (L)">${ic('ico:repeat')} ${escHtml(loopLbl)}</button>
        <button type="button" data-nfs="pitch" title="Play starting pitches">${ic('ico:bell')}</button>
        <span class="nfs-sep" aria-hidden="true"></span>
        <span class="nfs-lbl">Zoom</span><span class="nfs-grp" title="Zoom (+ / − / 0)">
          <button type="button" data-nfs="zoom" data-d="-1" aria-label="Zoom out">${ic('ico:minus')}</button>
          <button type="button" class="nfs-zpct" data-nfs="zoom-reset" title="Reset zoom (0)">${zoomPct}%</button>
          <button type="button" data-nfs="zoom" data-d="1" aria-label="Zoom in">${ic('ico:plus')}</button>
        </span>
        <button type="button" class="nfs-exit" data-nfs="exit" title="Exit Fullscreen Notation (Esc)">${ic('ico:close')} Exit</button>`;
    }
    if (kind === 'piano') {
      const info = host.__pianoState?.() || {};
      const st = info.st || {};
      const playing = !!info.playing;
      const zoomPct = Math.round((info.zoom || 1) * 100);
      return `
        <button type="button" class="nfs-primary" data-nfs="play" title="Start / Stop warm-up (Space)">${playing ? ic('ico:stop') + ' Stop' : ic('ico:play') + ' Start'}</button>
        <button type="button" data-nfs="next" title="Next key (N)" ${playing ? '' : 'disabled'}>Next key ${ic('ico:chevright')}</button>
        <span class="nfs-badge">${escHtml(info.keyLabel || 'C Maj')}</span>
        <span class="nfs-sep" aria-hidden="true"></span>
        <span class="nfs-lbl">Tempo</span><span class="nfs-grp" title="Tempo (BPM)">
          <button type="button" data-nfs="bpm" data-d="-4" aria-label="Slower">${ic('ico:minus')}</button>
          <span class="nfs-val">${st.tempo || 104} <small>BPM</small></span>
          <button type="button" data-nfs="bpm" data-d="4" aria-label="Faster">${ic('ico:plus')}</button>
        </span>
        <span class="nfs-sep" aria-hidden="true"></span>
        <span class="nfs-lbl">Zoom</span><span class="nfs-grp" title="Zoom (+ / − / 0)">
          <button type="button" data-nfs="zoom" data-d="-1" aria-label="Zoom out">${ic('ico:minus')}</button>
          <button type="button" class="nfs-zpct" data-nfs="zoom-reset" title="Reset zoom (0)">${zoomPct}%</button>
          <button type="button" data-nfs="zoom" data-d="1" aria-label="Zoom in">${ic('ico:plus')}</button>
        </span>
        <button type="button" class="nfs-exit" data-nfs="exit" title="Exit Fullscreen Notation (Esc)">${ic('ico:close')} Exit</button>`;
    }
    return '';
  }

  function syncPill() {
    if (!NFS || !NFS.pill) return;
    if (!NFS.host.isConnected) { exitNotationFS(); return; }
    const html = pillHTML();
    if (NFS.pill.__last !== html) {
      NFS.pill.__last = html;
      NFS.pill.innerHTML = html;
    }
    if (!isPlayingNow()) clearIdle();
  }

  function triggerAction(act, d = 0) {
    if (!NFS) return;
    const { host, kind } = NFS;
    bumpIdle();
    if (act === 'exit') { exitNotationFS(); return; }
    if (kind === 'sr') {
      if (act === 'play') host.querySelector('[data-sr="play"]')?.click();
      else if (act === 'bpm') host.querySelector(`[data-sr="step"][data-f="tempo"][data-d="${d > 0 ? 5 : -5}"]`)?.click();
      else if (act === 'metro') host.querySelector('[data-sr="metro"]')?.click();
      else if (act === 'new') host.querySelector('[data-sr="new"]')?.click();
      else if (act === 'lbl') {
        const info = host.__srState?.() || {};
        const st = info.st || {};
        const isRhy = st.mode === 'rhythm' || (st.mode === 'solfege' && st.solRhythm);
        host.querySelector(isRhy ? '[data-sr="counts"]' : '[data-sr="show"]')?.click();
      }
      else if (act === 'zoom') host.querySelector(`[data-sr="zoom"][data-d="${d > 0 ? 1 : -1}"]`)?.click();
      else if (act === 'zoom-reset') host.__zoomReset?.();
    } else if (kind === 'sp') {
      if (act === 'play') host.querySelector('[data-sp="play"]')?.click();
      else if (act === 'tempo') host.querySelector(`[data-sp="tempo-step"][data-d="${d > 0 ? 5 : -5}"]`)?.click();
      else if (act === 'metro') host.querySelector('[data-sp="metro"]')?.click();
      else if (act === 'loop') host.querySelector('[data-sp="loop"]')?.click();
      else if (act === 'pitch') {
        const ctl = NFS.extra || host.__spCtl;
        if (typeof spGivePitch === 'function' && ctl) spGivePitch(ctl, 'together');
      }
      else if (act === 'zoom') host.querySelector(`[data-sp="zoom"][data-d="${d > 0 ? '0.1' : '-0.1'}"]`)?.click();
      else if (act === 'zoom-reset') host.querySelector('[data-sp="zoom-reset"]')?.click();
      else if (act === 'lbl') host.querySelector('[data-sp="lbl"][data-v="solfege"]')?.click();
    } else if (kind === 'piano') {
      if (act === 'play') host.querySelector('[data-pn="seq-play"]')?.click();
      else if (act === 'next') {
        const btn = host.querySelector('[data-pn="seq-next"]');
        if (btn) btn.click();
        else if (typeof PIANO_SEQ !== 'undefined' && PIANO_SEQ.playing && PIANO_SEQ.host === host && typeof pianoPlayStep === 'function') {
          const st = host.__pianoState?.()?.st;
          if (st) pianoPlayStep(host, st, PIANO_SEQ.stepIdx + 1);
        }
      }
      else if (act === 'bpm') {
        const inp = host.querySelector('input[data-pn-k="tempo"]');
        if (inp) {
          const next = Math.max(50, Math.min(200, (Number(inp.value) || 104) + d));
          inp.value = String(next);
          inp.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
      else if (act === 'zoom') host.querySelector(`[data-pn="zoom"][data-d="${d > 0 ? 1 : -1}"]`)?.click();
      else if (act === 'zoom-reset') host.querySelector('[data-pn="zoom-reset"]')?.click();
    }
    setTimeout(syncPill, 30);
  }

  function onPointerWake() {
    if (NFS) bumpIdle();
  }

  function onKeyDown(e) {
    if (e.target.closest?.('input,textarea,select,[contenteditable="true"]')) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const key = e.key;
    if (NFS) {
      if (key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); exitNotationFS(); return; }
      if (e.code === 'Space') { e.preventDefault(); e.stopImmediatePropagation(); triggerAction('play'); return; }
      if (key === 'f' || key === 'F') { e.preventDefault(); e.stopImmediatePropagation(); exitNotationFS(); return; }
      if (key === 'n' || key === 'N') { e.preventDefault(); e.stopImmediatePropagation(); triggerAction(NFS.kind === 'piano' ? 'next' : 'new'); return; }
      if ((key === 'l' || key === 'L') && NFS.kind === 'sp') { e.preventDefault(); e.stopImmediatePropagation(); triggerAction('loop'); return; }
      if ((key === 'm' || key === 'M') && (NFS.kind === 'sr' || NFS.kind === 'sp')) { e.preventDefault(); e.stopImmediatePropagation(); triggerAction('metro'); return; }
      if ((key === 's' || key === 'S') && (NFS.kind === 'sr' || NFS.kind === 'sp')) { e.preventDefault(); e.stopImmediatePropagation(); triggerAction('lbl'); return; }
      if (key === '+' || key === '=') { e.preventDefault(); e.stopImmediatePropagation(); triggerAction('zoom', 1); return; }
      if (key === '-' || key === '_') { e.preventDefault(); e.stopImmediatePropagation(); triggerAction('zoom', -1); return; }
      if (key === '0') { e.preventDefault(); e.stopImmediatePropagation(); triggerAction('zoom-reset'); return; }
      return;
    }
    // Pressing F while a notation tool is active enters Classroom Fullscreen Notation
    if (key === 'f' || key === 'F') {
      const target = window.__spaceTarget;
      if (target === 'sr' && typeof SR_ACTIVE !== 'undefined' && SR_ACTIVE?.isConnected) {
        e.preventDefault(); e.stopImmediatePropagation();
        toggleNotationFS(SR_ACTIVE, 'sr');
      } else if (target === 'sp' && typeof SP_ACTIVE !== 'undefined' && SP_ACTIVE?.root?.isConnected) {
        e.preventDefault(); e.stopImmediatePropagation();
        toggleNotationFS(SP_ACTIVE.root, 'sp', SP_ACTIVE);
      } else if (target === 'piano' && window.__pianoActiveHost?.isConnected && window.__pianoActiveHost.querySelector('.pn-seq')) {
        e.preventDefault(); e.stopImmediatePropagation();
        toggleNotationFS(window.__pianoActiveHost, 'piano');
      }
    }
  }

  function onFSChange() {
    if (NFS && NFS.weEnteredFS && !isBrowserFS()) {
      NFS.weEnteredFS = false;
      exitNotationFS();
    }
  }

  function enterNotationFS(host, kind, extra) {
    if (!host || !host.isConnected) return;
    if (NFS) exitNotationFS();
    const container = host.closest('.win') || host.closest('.p-stage');
    const pill = document.createElement('div');
    pill.className = 'nfs-pill';
    pill.setAttribute('role', 'toolbar');
    pill.setAttribute('aria-label', 'Fullscreen notation controls');
    pill.addEventListener('click', e => {
      const btn = e.target.closest('[data-nfs]');
      if (!btn) return;
      e.stopPropagation();
      triggerAction(btn.dataset.nfs, Number(btn.dataset.d) || 0);
    });
    document.body.appendChild(pill);

    let weEnteredFS = false;
    if (!isBrowserFS()) {
      const el = document.documentElement;
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (typeof req === 'function') {
        try {
          const res = req.call(el);
          weEnteredFS = true;
          if (res && typeof res.catch === 'function') res.catch(() => { if (NFS) NFS.weEnteredFS = false; });
        } catch { weEnteredFS = false; }
      }
    }

    NFS = { host, kind, extra, container, pill, timer: null, idleT: null, weEnteredFS };
    document.body.classList.add('notation-fs-active');
    host.classList.add('is-nfs-host');
    if (container) container.classList.add('is-nfs');
    syncPill();
    bumpIdle();
    NFS.timer = setInterval(syncPill, 300);
    window.addEventListener('pointermove', onPointerWake, { passive: true });
    window.addEventListener('pointerdown', onPointerWake, { passive: true });
    // Trigger relayout for OSMD / VexFlow after transition
    setTimeout(() => {
      if (kind === 'sp') (extra || host.__spCtl)?.relayout?.();
      window.dispatchEvent(new Event('resize'));
    }, 60);
  }

  function exitNotationFS() {
    if (!NFS) return;
    const cur = NFS;
    NFS = null;
    clearInterval(cur.timer);
    clearTimeout(cur.idleT);
    window.removeEventListener('pointermove', onPointerWake);
    window.removeEventListener('pointerdown', onPointerWake);
    document.body.classList.remove('notation-fs-active');
    cur.host?.classList.remove('is-nfs-host');
    cur.container?.classList.remove('is-nfs');
    cur.pill?.remove();
    if (cur.weEnteredFS && isBrowserFS()) {
      const ex = document.exitFullscreen || document.webkitExitFullscreen;
      try { ex?.call(document)?.catch?.(() => {}); } catch { }
    }
    setTimeout(() => {
      if (cur.kind === 'sp') (cur.extra || cur.host?.__spCtl)?.relayout?.();
      window.dispatchEvent(new Event('resize'));
    }, 60);
  }

  function toggleNotationFS(host, kind, extra) {
    if (NFS && NFS.host === host) exitNotationFS();
    else enterNotationFS(host, kind, extra);
  }

  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('fullscreenchange', onFSChange);
  document.addEventListener('webkitfullscreenchange', onFSChange);

  window.toggleNotationFS = toggleNotationFS;
  window.exitNotationFS = exitNotationFS;
  window.isNotationFS = () => !!NFS;
})();
