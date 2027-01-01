'use strict';

function spSectionPanel(ctl) {
  const { root, st } = ctl;
  const panel = root.querySelector('.sp-sections');
  let view = '', zoom = 0, left = 0, follow = true, expanded = '', syncPopOpen = false;
  const minTrackHeight = 56, maxTrackHeight = 260;
  let trackHeight = 92;
  let followingMeasure = null;
  let probe = null, syncing = false, previewing = false, syncMessage = '';
  const closePopovers = () => {
    root.querySelectorAll('.ss-pop').forEach(el => el.remove());
    if (ctl.__ssPopAway) { document.removeEventListener('pointerdown', ctl.__ssPopAway, true); ctl.__ssPopAway = null; }
  };
  const placePopover = (pop, anchorEl) => {
    closePopovers();
    root.appendChild(pop);
    const rr = root.getBoundingClientRect();
    const ar = anchorEl.getBoundingClientRect();
    const pr = pop.getBoundingClientRect();
    const minL = Math.max(8, rr.left + 8), maxR = Math.min(innerWidth - 8, rr.right - 8);
    const vx = Math.max(minL, Math.min(ar.left, maxR - pr.width));
    const vy = Math.min(innerHeight - pr.height - 8, ar.bottom + 5);
    pop.style.left = Math.round(vx - rr.left) + 'px';
    pop.style.top = Math.round(vy - rr.top) + 'px';
    ctl.__ssPopAway = ev => {
      if (!pop.contains(ev.target) && !anchorEl.contains(ev.target)) {
        syncPopOpen = false;
        expanded = '';
        anchorEl.setAttribute('aria-expanded', 'false');
        closePopovers();
      }
    };
    document.addEventListener('pointerdown', ctl.__ssPopAway, true);
  };
  ctl.followRecordingBeat = beat => {
    if (view !== 'sections' || !follow) return;
    const measure = ctl.sc.perf.find(m => m.start <= beat && beat < m.start + m.len)?.w;
    if (measure === undefined || measure === followingMeasure) return;
    followingMeasure = measure;
    if (zoom && (measure < left || measure >= left + zoom)) ctl.drawSections();
  };
  ctl.inRecordings = () => view === 'sections';
  ctl.openRecordingSync = () => {
    view = 'sections';
    syncPopOpen = true;
    ctl.updateBar?.();
    ctl.drawSel?.();
    const syncBtn = panel.querySelector('[data-section="sync-toggle"]');
    if (syncBtn) openSyncPopover(syncBtn);
  };
  const line = () => ctl.sc.lines[st.recLine] ? Number(st.recLine) : spGradeLine(ctl);
  const takeKey = rec => rec.startBeat + ':' + rec.endBeat;
  const clipGroups = () => {
    const takes = ctl.vocalRecs[line()]?.takes || [];
    const byKey = new Map();
    // Visit highest priority first, then return each section's takes in playback order.
    for (const rec of takes.slice().reverse()) {
      const key = takeKey(rec);
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(rec);
    }
    return Array.from(byKey.values(), group => group.reverse());
  };
  function bindTrackResize(track, handle) {
    let drag;
    handle.setAttribute('aria-valuemin', minTrackHeight);
    handle.setAttribute('aria-valuemax', maxTrackHeight);
    function resize(height) {
      trackHeight = Math.round(clamp(height, minTrackHeight, maxTrackHeight));
      track.style.height = trackHeight + 'px';
      handle.setAttribute('aria-valuenow', trackHeight);
    }
    resize(trackHeight);
    handle.onpointerdown = ev => {
      if (drag || !ev.isPrimary || ev.button !== 0) return;
      ev.preventDefault();
      ev.stopPropagation();
      handle.focus({ preventScroll: true });
      drag = { id: ev.pointerId, y: ev.clientY, height: track.offsetHeight };
      handle.setPointerCapture(ev.pointerId);
      handle.classList.add('dragging');
    };
    handle.onpointermove = ev => {
      if (ev.pointerId === drag?.id) resize(drag.height + ev.clientY - drag.y);
    };
    handle.onlostpointercapture = () => {
      drag = null;
      handle.classList.remove('dragging');
    };
    handle.onclick = ev => ev.stopPropagation();
    handle.onkeydown = ev => {
      const height = track.offsetHeight;
      const targets = { ArrowUp: height - 14, ArrowDown: height + 14, Home: minTrackHeight, End: maxTrackHeight };
      if (!Object.hasOwn(targets, ev.key)) return;
      ev.preventDefault();
      ev.stopPropagation();
      resize(targets[ev.key]);
    };
  }
  function bindTakeDrag(track, rows, part) {
    const lanes = [...track.querySelectorAll('.ss-lane')];
    let drag;
    track.onpointerdown = ev => {
      const clip = ev.target.closest('.ss-clip:enabled');
      if (drag || !ev.isPrimary || ev.button !== 0 || !clip || ev.target.closest('.ss-takes-badge')) return;
      drag = { id: ev.pointerId, origin: ev.target, y: ev.clientY, box: clip.parentElement,
        from: lanes.indexOf(clip.parentElement.parentElement), indicator: null };
      drag.origin.setPointerCapture(drag.id);
    };
    function dropTarget(ev) {
      const bounds = track.getBoundingClientRect();
      const rowHeight = lanes[0].offsetHeight;
      if (ev.clientX < bounds.left || ev.clientX > bounds.right ||
          ev.clientY < bounds.top - rowHeight || ev.clientY > bounds.bottom + rowHeight) return null;
      const y = Math.max(bounds.top, Math.min(ev.clientY, bounds.bottom - 1)) - lanes[0].getBoundingClientRect().top;
      const row = Math.max(0, Math.min(lanes.length - 1, Math.floor(y / rowHeight)));
      if (ev.clientY < bounds.top) return { row, edge: 'top' };
      if (ev.clientY >= bounds.bottom) return { row, edge: 'bottom' };
      if (row === drag.from) return null;
      return { row, edge: row < drag.from ? 'top' : 'bottom', anchor: row < drag.from ? rows[row][0] : rows[row].at(-1) };
    }
    track.onpointermove = ev => {
      if (ev.pointerId !== drag?.id) return;
      if (!drag.active) {
        if (Math.abs(ev.clientY - drag.y) < 5) return;
        drag.active = true;
        // Capture on the track so the ensuing click cannot select the clip or hit a button.
        track.setPointerCapture(drag.id);
        drag.box.classList.add('dragging');
      }
      drag.indicator?.removeAttribute('data-drop');
      const target = dropTarget(ev);
      drag.indicator = target ? lanes[target.row] : null;
      drag.indicator?.setAttribute('data-drop', target.edge);
    };
    function finish(ev, drop) {
      if (ev.pointerId !== drag?.id) return;
      const wasArranging = drag.active;
      const target = drop && wasArranging ? dropTarget(ev) : null;
      const key = drag.box.dataset.clipKey;
      drag.indicator?.removeAttribute('data-drop');
      drag.box.classList.remove('dragging');
      drag = null;
      if (!wasArranging) return;
      if (target) {
        const all = ctl.vocalRecs[part]?.takes || [];
        const moved = all.filter(rec => takeKey(rec) === key);
        const rest = all.filter(rec => takeKey(rec) !== key);
        const anchorKey = target.anchor && takeKey(target.anchor.rec);
        const anchorIndex = rest.findLastIndex(rec => takeKey(rec) === anchorKey);
        // Playback applies takes from lowest to highest priority.
        const at = anchorIndex < 0 ? (target.edge === 'top' ? rest.length : 0)
          : anchorIndex + (target.edge === 'top' ? 1 : 0);
        const reordered = [...rest.slice(0, at), ...moved, ...rest.slice(at)];
        if (moved.length && reordered.some((rec, i) => rec !== all[i])) {
          if (ctl.playing) spStop();
          spSetTakes(ctl, part, reordered);
          ctl.refreshVoicesUI?.();
          return;
        }
      }
      ctl.drawSections();
    }
    track.onpointerup = ev => finish(ev, true);
    track.onpointercancel = ev => finish(ev, false);
    track.onlostpointercapture = ev => {
      if (ev.target === (drag?.active ? track : drag?.origin)) finish(ev, false);
    };
  }
  const rangeLabel = (a, b) => {
    const number = i => ctl.sc.measures[i]?.num ?? i + 1;
    return a === b ? String(number(a)) : number(a) + '–' + number(b);
  };
  const range = () => st.loop.on || st.loop.a !== st.loop.b
    ? [Math.min(st.loop.a, st.loop.b), Math.max(st.loop.a, st.loop.b)]
    : [ctl.startAt || 0, ctl.sc.measures.length - 1];
  const updateSyncUI = () => {
    const msgEl = root.querySelector('[data-section="sync-msg"]');
    if (msgEl) msgEl.textContent = syncMessage;
    const offset = spRecordingOffset(), synced = offset != null;
    const syncBtn = panel.querySelector('[data-section="sync-toggle"]');
    if (syncBtn) {
      syncBtn.classList.toggle('ss-sync-primary', !synced);
      syncBtn.textContent = synced ? `Audio sync · ${Math.round(offset * 1000)} ms ▾` : 'Audio sync ▾';
    }
    const recBtn = panel.querySelector('[data-section="record"]');
    if (recBtn && !(SP_VREC.on || SP_VREC.starting || syncing || previewing)) {
      recBtn.disabled = !synced;
      recBtn.title = synced ? '' : 'Sync audio first';
    }
    const hint = panel.querySelector('.ss-sync-hint');
    if (hint) hint.hidden = synced;
  };
  const commitOffsetInput = () => {
    const inp = root.querySelector('[data-section="offset"]');
    if (!inp) return;
    spSetRecordingOffset(inp.value);
    syncMessage = spRecordingOffset() == null ? 'Sync required' : '';
    updateSyncUI();
  };
  const openSyncPopover = anchorEl => {
    const offset = spRecordingOffset();
    const pop = document.createElement('div');
    pop.className = 'ss-pop ss-sync-pop';
    pop.innerHTML = `<div class="ss-pop-btns">
      <button type="button" class="ss-sync-primary" data-section="tap-sync" ${syncing || previewing ? 'disabled' : ''}>Headphones</button>
      <button type="button" data-section="calibrate" ${syncing || previewing ? 'disabled' : ''}>No headphones</button>
    </div>
    <div class="ss-pop-row">
      <label>Offset <input data-section="offset" type="number" min="-120" max="650" step="1" aria-label="Recording offset" placeholder="—" value="${esc(offset == null ? '' : String(Math.round(offset * 1000)))}"> ms</label>
      ${probe ? `<button type="button" data-section="sync-preview" ${syncing || previewing ? 'disabled' : ''}>Test</button>` : ''}
    </div>
    <span data-section="sync-msg" aria-live="polite">${esc(syncMessage)}</span>`;
    pop.oninput = ev => { if (ev.target.dataset.section === 'offset') { ev.stopPropagation(); commitOffsetInput(); } };
    pop.onchange = ev => {
      if (ev.target.dataset.section !== 'offset') return;
      ev.stopPropagation();
      commitOffsetInput();
      const val = spRecordingOffset();
      ev.target.value = val == null ? '' : String(Math.round(val * 1000));
    };
    pop.onclick = ev => handleSectionClick(ev);
    placePopover(pop, anchorEl);
  };
  const openTakesPopover = (takes, anchorEl) => {
    const active = takes.at(-1);
    const ordered = [active, ...takes.slice(0, -1).sort((x, y) => y.createdAt - x.createdAt)];
    const pop = document.createElement('div');
    pop.className = 'ss-pop ss-takes-pop';
    pop.innerHTML = ordered.map((rec, i) => {
      const index = ctl.vocalRecs[line()].takes.indexOf(rec);
      const { start, end } = spTakeSpan(ctl.sc, rec);
      const label = rangeLabel(Math.floor(start), Math.ceil(end) - 1);
      return `<div class="ss-take">${rec === active ? '<b>Using</b>' : 'Take ' + (ordered.length - i)} · ${esc(label)} · ${rec.durationSec.toFixed(1)} s
        ${rec === active ? '' : `<button type="button" data-section="use" data-index="${index}">Use this take</button>`}
        <button type="button" class="ss-delete" data-section="delete" data-index="${index}" title="Delete take (${esc(label)})" aria-label="Delete take (${esc(label)})">×</button></div>`;
    }).join('');
    pop.onclick = ev => handleSectionClick(ev);
    placePopover(pop, anchorEl);
  };
  function choose(a, b) {
    if (ctl.playing) spStop();
    Object.assign(st.loop, { on: true, a, b });
    ctl.startAt = a;
    ctl.selNote = null;
    ctl.drawSel();
    ctl.updateBar();
    ctl.onChange();
  }
  ctl.toggleSections = name => {
    view = view === name ? '' : name;
    syncPopOpen = false;
    expanded = '';
    closePopovers();
    ctl.updateBar?.();
    ctl.drawSel?.();
  };
  ctl.drawSections = () => {
    if (view === 'sections' && panel.querySelector('.dragging')) return;
    panel.hidden = !view || !ctl.sc;
    for (const name of ['sections', 'project']) {
      const button = root.querySelector('[data-sp="' + name + '"]');
      button?.classList.toggle('on', view === name);
      button?.setAttribute('aria-expanded', String(view === name));
    }
    if (panel.hidden) { closePopovers(); return; }
    if (!ctl.playing) followingMeasure = null;
    const busy = SP_VREC.on || SP_VREC.starting;
    const state = Object.values(ctl.vocalRecs).filter(g => g?.takes?.length || g?.saving || g?.unsaved);
    const saved = ctl.vocalLoadError ? 'Could not load recordings' : ctl.loadingVocals ? 'Loading…'
      : state.some(g => g.unsaved) ? 'Save failed — export a project copy'
      : state.some(g => g.saving) ? 'Saving…' : state.length ? 'Saved on this device' : '';
    if (view === 'project') {
      closePopovers();
      panel.innerHTML = `<div class="ss-row"><strong>${esc(st.name || 'Score project')}</strong>
        <button type="button" data-section="save">Save project…</button><button type="button" data-section="open">Open project…</button>
        <span>Includes the score and all vocal takes. Opens as a new copy.</span></div>`;
      return;
    }
    const [a, b] = range(), clips = clipGroups(), R = spGradeRange(ctl);
    const match = clips.find(takes => takes.at(-1).startBeat === R.a && takes.at(-1).endBeat === R.b);
    const recording = SP_VREC.on && SP_VREC.ctl === ctl;
    const offset = spRecordingOffset(), synced = offset != null;
    const count = ctl.sc.measures.length;
    const width = Math.min(zoom || count, count);
    const anchor = followingMeasure ?? a;
    if (follow && width < count && (anchor < left || anchor >= left + width)) left = Math.floor(anchor / width) * width;
    left = Math.max(0, Math.min(left, count - width));
    const right = left + width;
    const activeSegments = ctl.vocalRecs[line()]?.segments || [];
    // clips is already sorted in priority order (index 0 = top / heard first).
    // Keep a lower-priority clip below every higher-priority clip it overlaps.
    const laneRows = [];
    const positions = clips.map(takes => {
      const rec = takes.at(-1);
      const { start, end } = spTakeSpan(ctl.sc, rec);
      const takeSet = new Set(takes);
      const heardSpans = activeSegments
        .filter(s => takeSet.has(s.rec))
        .map(s => spBeatSpan(ctl.sc, s.start, s.end))
        .filter(sp => Number.isFinite(sp.start) && sp.end > sp.start);
      return { takes, rec, start, end, heardSpans };
    });
    for (const item of positions) {
      if (item.end <= left || item.start >= right) continue;
      const laneIdx = laneRows.findLastIndex(row => row.some(o => o.end > item.start && o.start < item.end)) + 1;
      (laneRows[laneIdx] ||= []).push(item);
    }
    const percent = (n, total = width) => (100 * n / total).toFixed(4) + '%';
    const deleteHTML = (index, label) => `<button type="button" class="ss-delete" data-section="delete" data-index="${index}" title="Delete take (${esc(label)})" aria-label="Delete take (${esc(label)})">×</button>`;
    const lanesHTML = () => laneRows.map((rowItems, laneIdx) => {
      const rowClips = rowItems.map(({ takes, rec, start, end, heardSpans }) => {
        const clipStart = Math.max(start, left), clipEnd = Math.min(end, right);
        const clipLen = Math.max(1e-6, clipEnd - clipStart);
        const heardHTML = heardSpans.map(sp => {
          const hs = Math.max(sp.start, clipStart), he = Math.min(sp.end, clipEnd);
          if (he <= hs) return '';
          const hLeft = (100 * (hs - clipStart) / clipLen).toFixed(3) + '%';
          const hWidth = (100 * (he - hs) / clipLen).toFixed(3) + '%';
          return `<div class="ss-clip-heard" style="left:${hLeft};width:${hWidth}"></div>`;
        }).join('');
        const label = rangeLabel(Math.floor(start), Math.ceil(end) - 1);
        const key = takeKey(rec);
        const index = ctl.vocalRecs[line()].takes.indexOf(rec);
        const isOpen = key === expanded;
        const badge = takes.length > 1
          ? `<span class="ss-takes-badge" data-section="takes-menu" data-key="${key}">${takes.length}<span class="ss-takes-word"> takes</span></span>`
          : '';
        return `<div class="ss-clip-box" data-clip-key="${key}" style="left:min(${percent(clipStart - left)}, calc(100% - 28px));width:${percent(clipEnd - clipStart)}">
          <div class="ss-clip-bg" aria-hidden="true">${heardHTML}</div>
          <button type="button" class="ss-clip" aria-pressed="${takes === match}" aria-expanded="${isOpen}" title="${esc(label)}${takes.length > 1 ? ' · ' + takes.length + ' takes' : ''}" data-section="pick" data-key="${key}" data-a="${rec.startMeasure}" data-b="${rec.endMeasure}"><span class="ss-clip-grip" aria-hidden="true">⋮⋮</span><span class="ss-clip-lbl">${esc(label)}</span>${badge}</button>
          ${takes.length === 1 ? deleteHTML(index, label) : ''}</div>`;
      }).join('');
      return `<div class="ss-lane" data-lane="${laneIdx}">${rowClips}</div>`;
    }).join('');
    const optionsHTML = () => ctl.sc.lines.map((part, i) => `<option value="${i}" ${i === line() ? 'selected' : ''}>${esc(part.name || 'Part ' + (i + 1))}</option>`).join('');
    const overviewHTML = () => positions.map(p => `<i style="left:${percent(p.start, count)};width:${percent(p.end - p.start, count)}"></i>`).join('');
    const ticksHTML = () => {
      const step = Math.max(1, Math.ceil(width / 8));
      return Array.from({ length: Math.ceil(width / step) }, (_, i) => {
        const m = left + i * step;
        return `<button type="button" style="left:${percent(m - left)}" data-section="pick" data-a="${m}" data-b="${m}" title="Select ${esc(rangeLabel(m, m))}">${esc(String(ctl.sc.measures[m].num ?? m + 1))}</button>`;
      }).join('');
    };
    const syncLabel = synced ? `Audio sync · ${Math.round(offset * 1000)} ms ▾` : 'Audio sync ▾';
    const trackScroll = panel.querySelector('.ss-track')?.scrollTop || 0;
    panel.innerHTML = `<div class="ss-row"><select aria-label="Voice part">${optionsHTML()}</select>
      <strong>${esc(rangeLabel(a, b))}</strong>
      <button type="button" data-section="listen">${ctl.playing && !recording ? 'Stop' : 'Listen'}</button>
      <button type="button" class="ss-record" data-section="record" ${!recording && !synced ? 'disabled title="Sync audio first"' : ''}>${recording ? 'Stop recording' : match ? 'Redo section' : 'Record section'}</button>
      <span class="ss-sync-hint" ${synced ? 'hidden' : ''}>To record, set up Audio sync first:</span>
      <button type="button" class="${synced ? '' : 'ss-sync-primary'}" data-section="sync-toggle" aria-expanded="${esc(String(syncPopOpen))}">${esc(syncLabel)}</button>
      <span role="status">${esc(saved)}</span></div>
      <div class="ss-row"><button type="button" data-section="prev" aria-label="Previous measures" ${left === 0 ? 'disabled' : ''}>‹</button>
        <select data-section="zoom" aria-label="Timeline zoom">
          <option value="0" ${!zoom ? 'selected' : ''}>All ${esc(String(count))} measures</option>
          <option value="8" ${zoom === 8 ? 'selected' : ''}>8 measures</option>
          <option value="16" ${zoom === 16 ? 'selected' : ''}>16 measures</option>
          <option value="32" ${zoom === 32 ? 'selected' : ''}>32 measures</option>
        </select>
        <button type="button" data-section="next" aria-label="Next measures" ${right === count ? 'disabled' : ''}>›</button>
        <button type="button" data-section="follow" aria-pressed="${esc(String(follow))}">Follow</button>
        <div class="ss-overview"><div aria-hidden="true">${overviewHTML()}<b style="left:${esc(String(percent(left, count)))};width:${esc(String(percent(width, count)))}"></b></div>
          <input type="range" min="1" max="${esc(String(count))}" value="${esc(String(a + 1))}" aria-label="Jump to measure"></div></div>
      <div class="ss-ruler">${ticksHTML()}</div>
      <div class="ss-track"><div class="ss-lanes" style="height:${esc(String(laneRows.length * 28))}px">${lanesHTML()}</div></div>
      <div class="ss-resize" role="separator" tabindex="0" aria-label="Resize recording tracks"></div>`;
    if (syncing || previewing) panel.querySelectorAll('[data-section=record], [data-section=listen]').forEach(el => { el.disabled = true; });
    if (busy) panel.querySelectorAll('button, select, input').forEach(el => { el.disabled = !recording || el.dataset.section !== 'record'; });
    const track = panel.querySelector('.ss-track');
    bindTrackResize(track, panel.querySelector('.ss-resize'));
    if (trackScroll) track.scrollTop = Math.min(trackScroll, track.scrollHeight - track.clientHeight);
    bindTakeDrag(track, laneRows, line());
    // Restore open popover anchored to the newly rendered button
    if (syncPopOpen) {
      const btn = panel.querySelector('[data-section="sync-toggle"]');
      if (btn) openSyncPopover(btn);
    } else if (expanded) {
      const selected = clips.find(takes => takeKey(takes.at(-1)) === expanded);
      const anchorBtn = panel.querySelector(`.ss-clip[data-key="${CSS.escape(expanded)}"]`);
      if (selected && selected.length > 1 && anchorBtn) openTakesPopover(selected, anchorBtn);
      else { expanded = ''; closePopovers(); }
    } else {
      closePopovers();
    }
  };
  panel.oninput = event => {
    if (event.target.dataset.section !== 'offset') return;
    event.stopPropagation();
    commitOffsetInput();
  };
  panel.onchange = event => {
    event.stopPropagation();
    if (event.target.dataset.section === 'offset') {
      commitOffsetInput();
      const val = spRecordingOffset();
      event.target.value = val == null ? '' : String(Math.round(val * 1000));
      return;
    }
    const value = Number(event.target.value);
    if (event.target.matches('input')) {
      if (!zoom && ctl.sc.measures.length > 32) zoom = 16;
      left = Math.max(0, value - 1 - Math.floor(zoom / 2));
      follow = false;
      choose(value - 1, value - 1);
      return;
    }
    if (event.target.dataset.section === 'zoom') {
      zoom = value;
      left = zoom ? Math.floor(range()[0] / zoom) * zoom : 0;
    } else {
      st.recLine = value;
      expanded = '';
    }
    ctl.drawSections();
    ctl.onChange();
  };
  async function handleSectionClick(event) {
    const button = event.target.closest('[data-section]');
    if (!button) return;
    event.stopPropagation();
    const action = button.dataset.section;
    if (action === 'sync-preview' || action === 'record') commitOffsetInput();
    if (SP_VREC.on || SP_VREC.starting) {
      if (action === 'record' && SP_VREC.ctl === ctl) spStopVocalRec(true);
      else toast('Finish recording first.');
      return;
    }
    if (action === 'sync-toggle') {
      syncPopOpen = !syncPopOpen;
      expanded = '';
      ctl.drawSections();
      return;
    }
    if (action === 'takes-menu') {
      syncPopOpen = false;
      const key = button.dataset.key || '';
      expanded = key === expanded ? '' : key;
      ctl.drawSections();
      return;
    }
    if (action === 'calibrate') {
      if (syncing || SP_SYNC_BUSY) return;
      syncing = true;
      probe = null;
      syncMessage = 'Starting microphone…';
      ctl.drawSections();
      try {
        const measured = await spCalibrateRecording(phase => {
          syncMessage = phase === 'mic' ? 'Starting microphone…' : 'Keep quiet while the clicks play.';
          updateSyncUI();
        });
        if (measured?.aborted) {
          syncMessage = '';
        } else if (measured?.offset != null) {
          probe = measured;
          const ms = Math.round(probe.offset * 1000);
          spSetRecordingOffset(String(ms));
          syncMessage = ms + ' ms';
        } else if (measured?.reason === 'busy') {
          syncMessage = 'Stop other audio first.';
        } else if (measured?.reason === 'audio') {
          syncMessage = 'Audio did not start. Try again.';
        } else if (measured?.reason === 'mic-timeout') {
          syncMessage = 'Mic did not start. Try again.';
        } else {
          syncMessage = 'Did not hear all 3 clicks. Turn up speakers.';
        }
      } catch (e) {
        syncMessage = typeof muMicErrMsg === 'function' ? muMicErrMsg(e) : 'Could not start calibration. Check microphone access and try again.';
      } finally {
        syncing = false;
        ctl.drawSections();
      }
      return;
    }
    if (action === 'tap-sync') {
      if (syncing || SP_SYNC_BUSY) return;
      syncing = true;
      syncPopOpen = false;
      probe = null;
      syncMessage = 'Tap Space on the 8 clicks…';
      ctl.drawSections();
      try {
        const measured = await spTapSyncRecording();
        if (measured?.aborted) {
          syncMessage = '';
        } else if (measured?.offset != null) {
          const ms = Math.round(measured.offset * 1000);
          spSetRecordingOffset(String(ms));
          syncMessage = ms + ' ms';
        } else if (measured?.reason === 'too-few') {
          syncMessage = 'Not enough taps. Try again.';
        } else if (measured?.reason === 'busy') {
          syncMessage = 'Stop other audio first.';
        } else {
          syncMessage = 'Audio did not start. Try again.';
        }
      } catch {
        syncMessage = 'Could not start tap sync. Try again.';
      } finally {
        syncing = false;
        ctl.drawSections();
      }
      return;
    }
    if (action === 'sync-preview' && probe) {
      if (ctl.playing) spStop();
      previewing = true;
      syncMessage = 'You should hear three single clicks, not double clicks.';
      ctl.drawSections();
      try { await spPreviewRecordingSync(probe); }
      catch { syncMessage = 'Could not play the sync check.'; }
      finally { previewing = false; ctl.drawSections(); }
      return;
    }
    if (action === 'pick') {
      syncPopOpen = false;
      expanded = button.dataset.key === expanded ? '' : button.dataset.key || '';
      choose(Number(button.dataset.a), Number(button.dataset.b));
    }
    if (action === 'prev' || action === 'next') {
      follow = false;
      left += (action === 'prev' ? -1 : 1) * zoom;
      ctl.drawSections();
    }
    if (action === 'follow') {
      follow = !follow;
      ctl.drawSections();
    }
    if (action === 'delete') {
      const i = line(), takes = ctl.vocalRecs[i].takes.slice();
      const index = Number(button.dataset.index), rec = takes[index];
      if (!rec || !window.confirm('Delete this vocal take?')) return;
      if (ctl.playing) spStop();
      takes.splice(index, 1);
      spSetTakes(ctl, i, takes, rec.createdAt);
      ctl.refreshVoicesUI();
      ctl.updateBar();
    }
    if (action === 'save') spSaveProject(ctl);
    if (action === 'open') spOpenProject(ctl);
    if (action === 'record') {
      if (spRecordingOffset() == null) {
        ctl.openRecordingSync();
        toast('Sync audio first so your recording lines up with the score.');
        return;
      }
      st.recLine = line();
      ctl.openRecMenu(button);
    }
    if (action === 'listen') {
      if (ctl.playing) spStop();
      else spPlay(ctl, { range: spGradeRange(ctl), noLoop: true });
    }
    if (action === 'use') {
      if (ctl.playing) spStop();
      const i = line(), takes = ctl.vocalRecs[i].takes.slice();
      const [chosen] = takes.splice(Number(button.dataset.index), 1);
      (st.parts[i] ||= {}).source = 'sung';
      expanded = '';
      spSetTakes(ctl, i, [...takes, chosen]);
      ctl.onChange();
      ctl.refreshVoicesUI();
      ctl.updateBar();
    }
  }
  panel.onclick = handleSectionClick;
}

function spBeatSpan(sc, beatStart, beatEnd) {
  let start = Infinity, end = -Infinity;
  for (const m of sc.perf) {
    const a = Math.max(beatStart, m.start), b = Math.min(beatEnd, m.start + m.len);
    if (b - a <= 1e-6) continue;
    start = Math.min(start, m.w + (a - m.start) / m.len);
    end = Math.max(end, m.w + (b - m.start) / m.len);
  }
  return { start, end };
}

// Map the recorded performance back to the printed measure ruler, including repeats.
function spTakeSpan(sc, rec) {
  const sp = spBeatSpan(sc, rec.startBeat, spRecordedEnd(sc, rec));
  return Number.isFinite(sp.start) ? sp : { start: rec.startMeasure, end: rec.startMeasure + 1 };
}

function spClearRecNote(ctl) {
  if (!ctl?.__recLiveEls?.length) return;
  for (const el of ctl.__recLiveEls) el.classList.remove('sp-rec-live');
  ctl.__recLiveEls = [];
  ctl.__recLiveKey = '';
}

function spHighlightRecNote(ctl, lineIdx, mi, dq) {
  const osmd = ctl.osmd, part = ctl.sc?.lines?.[lineIdx];
  const ml = osmd?.GraphicSheet?.MeasureList;
  const staffs = ml?.[mi];
  const inst = osmd?.Sheet?.Instruments?.[part?.part];
  if (!staffs || !inst) { spClearRecNote(ctl); return null; }
  const matching = staffs.filter(gm => gm?.ParentStaff?.ParentInstrument === inst);
  let bestGve = null, bestStart = -1, bestDur = 0;
  for (const gm of matching) {
    for (const se of gm.staffEntries || []) {
      const tq = (se.relInMeasureTimestamp?.RealValue ?? NaN) * 4;
      // Slight visual lead (~0.08 beats) so the blue highlight lands on the audio attack instead of lagging.
      if (!Number.isFinite(tq) || tq > dq + 0.08) continue;
      const gve = se.graphicalVoiceEntries?.find(v => String(v.parentVoiceEntry?.ParentVoice?.VoiceId ?? '1') === part.voice)
        || (!part.voice ? se.graphicalVoiceEntries?.[0] : null);
      if (!gve?.notes?.length) continue;
      const pitched = gve.notes.filter(n => !n.sourceNote?.isRest?.());
      if (!pitched.length) continue;
      const dur = Math.max(...pitched.map(n => (n.sourceNote?.Length?.RealValue ?? 0.25) * 4));
      if (tq >= bestStart) { bestStart = tq; bestDur = dur; bestGve = gve; }
    }
  }
  if (!bestGve || dq > bestStart + bestDur + 0.08) {
    spClearRecNote(ctl);
    return null;
  }
  const ties = new Set(bestGve.notes.map(n => n.sourceNote?.NoteTie).filter(Boolean));
  const key = ties.size ? 'tie:' + mi + ':' + bestStart.toFixed(3) : mi + ':' + bestStart.toFixed(3);
  if (ctl.__recLiveKey !== key) {
    spClearRecNote(ctl);
    const els = [];
    const addGve = gve => {
      for (const n of gve.notes || []) {
        if (n.sourceNote?.isRest?.()) continue;
        const g = n.getSVGGElement?.();
        if (g && !els.includes(g)) { g.classList.add('sp-rec-live'); els.push(g); }
      }
    };
    addGve(bestGve);
    if (ties.size) {
      for (let m = Math.max(0, mi - 1); m <= Math.min(ml.length - 1, mi + 1); m++) {
        for (const gm of (ml[m] || []).filter(gm => gm?.ParentStaff?.ParentInstrument === inst)) {
          for (const se of gm.staffEntries || []) {
            for (const gve of se.graphicalVoiceEntries || []) {
              if ((gve.notes || []).some(n => ties.has(n.sourceNote?.NoteTie))) addGve(gve);
            }
          }
        }
      }
    }
    ctl.__recLiveEls = els;
    ctl.__recLiveKey = key;
  }
  const posX = bestGve.notes[0]?.PositionAndShape?.AbsolutePosition?.x;
  const svg = ctl.root.querySelector('.sp-osmd svg, .sp-osmd canvas');
  const ov = ctl.root.querySelector('.sp-ov');
  if (!Number.isFinite(posX) || !svg || !ov) return null;
  const sr = svg.getBoundingClientRect(), or = ov.getBoundingClientRect();
  return sr.left - or.left + posX * (osmd.zoom || 1) * 10;
}

function spScrollBandIntoView(ctl, sc, r, topY, botY) {
  if (!sc) return;
  let mustTop = topY, mustBot = botY;
  const h = sc.clientHeight;
  if (typeof SP_VREC !== 'undefined' && SP_VREC.on && SP_VREC.ctl === ctl && r.staves?.length) {
    const vocalParts = new Set((ctl.sc?.lines || []).filter(L => !L.acc).map(L => L.part));
    const recPart = ctl.sc?.lines?.[SP_VREC.lineIdx]?.part;
    const recStaves = r.staves.filter(s => s.pi === recPart);
    const vocalStaves = r.staves.filter(s => vocalParts.has(s.pi));
    const vTop = vocalStaves.length ? Math.min(topY, ...vocalStaves.map(s => s.top)) : topY;
    const vBot = vocalStaves.length ? Math.max(...vocalStaves.map(s => s.bot)) + 52 : botY;
    if (botY - topY > h - 20) {
      if (vocalStaves.length && vBot - vTop <= h - 16) { mustTop = vTop; mustBot = vBot; }
      else if (recStaves.length) {
        mustTop = Math.min(...recStaves.map(s => s.top)) - 22;
        mustBot = Math.max(...recStaves.map(s => s.bot)) + 56;
      }
    }
  }
  const bandH = mustBot - mustTop;
  const outOfView = bandH <= h - 16
    ? (mustTop < sc.scrollTop + 6 || mustBot > sc.scrollTop + h - 6)
    : (mustTop < sc.scrollTop + 6 || mustTop > sc.scrollTop + 40);
  if (!outOfView) return;
  const headroom = bandH >= h - 24 ? 10 : Math.min(h * 0.2, Math.max(10, (h - bandH) * 0.3));
  let target = Math.max(0, mustTop - headroom);
  if (bandH <= h - 16 && mustBot > target + h - 10) target = Math.max(0, mustBot - h + 14);
  sc.scrollTop = target;
}

// Reuses the app's .av-cal tap-along-with-clicks flow for headphones:
// 4 count-in clicks, then tap Space (or the circle) on 8 clicks.
async function spTapSyncRecording(opts = {}) {
  if (SP_SYNC_BUSY || SP_VREC.on || SP_VREC.starting || (typeof GR !== 'undefined' && (GR.on || GR.starting))) return { reason: 'busy' };
  SP_SYNC_BUSY = true;
  if (SP_PLAY.ctl) spStop();
  if (typeof spHoldStop === 'function') spHoldStop();
  if (typeof grStopListen === 'function') grStopListen();
  document.querySelector('#av-cal')?.remove();
  let c;
  try {
    c = (typeof AC_NEEDS_RESET !== 'undefined' && AC_NEEDS_RESET && typeof resetAudioEngine === 'function') ? resetAudioEngine() : ac();
    if (!await spResumeAudio(c, null, 1500)) { SP_SYNC_BUSY = false; return { reason: 'audio' }; }
  } catch {
    SP_SYNC_BUSY = false;
    return { reason: 'audio' };
  }
  return new Promise(resolve => {
    const box = document.createElement('div');
    box.id = 'av-cal';
    box.className = 'av-cal';
    box.innerHTML = `<div class="av-card"><h3>Tap Space with the clicks</h3><p>Keep your headphones on. Listen to 4 clicks, then press Space (or tap the circle) on each of the next 8.</p>
      <button type="button" class="av-pad" data-av="tap"><span>Tap</span></button><div class="av-st">Starting…</div><button type="button" class="btn" data-av="close">Cancel</button></div>`;
    document.body.appendChild(box);
    const beat = Number(opts.beatSec) > 0 ? Number(opts.beatSec) : 60 / 90;
    const lead = 4, n = 8, t0 = c.currentTime + Math.min(0.6, beat * 0.9);
    const clickBus = c.createGain();
    clickBus.gain.value = 1;
    clickBus.connect(c.destination);
    const clicks = [], clickNodes = [], timers = [];
    const volScale = typeof metVol === 'function' ? metVol() : 0.8;
    for (let i = 0; i < lead + n; i++) {
      const t = t0 + i * beat;
      const osc = c.createOscillator(), env = c.createGain();
      osc.type = 'triangle';
      osc.frequency.value = i % 4 === 0 ? 1100 : 780;
      const vol = (i % 4 === 0 ? 0.34 : 0.24) * volScale;
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(Math.max(0.001, vol), t + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
      osc.connect(env).connect(clickBus);
      osc.start(t);
      osc.stop(t + 0.06);
      clickNodes.push({ osc, env });
      if (i >= lead) clicks.push(t);
    }
    const diffs = [], used = new Set();
    const st = box.querySelector('.av-st'), pad = box.querySelector('.av-pad');
    let settled = false;
    const cleanup = () => {
      document.removeEventListener('keydown', key, true);
      timers.forEach(clearTimeout);
      for (const nd of clickNodes) {
        try { nd.osc.stop(); } catch { }
        try { nd.osc.disconnect(); nd.env.disconnect(); } catch { }
      }
      try { clickBus.disconnect(); } catch { }
      if (SP_SYNC_ABORT === abort) SP_SYNC_ABORT = null;
      box.remove();
      SP_SYNC_BUSY = false;
    };
    const finish = result => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };
    const abort = () => finish({ aborted: true });
    SP_SYNC_ABORT = abort;
    const tap = e => {
      if (settled) return;
      const t = typeof grTapTime === 'function' ? grTapTime(c, e) : c.currentTime;
      let bestIdx = -1, bestDist = Infinity;
      for (let i = 0; i < clicks.length; i++) {
        const dist = Math.abs(clicks[i] - t);
        if (dist < bestDist) { bestDist = dist; bestIdx = i; }
      }
      if (bestIdx >= 0 && bestDist < beat / 2 && !used.has(bestIdx)) {
        used.add(bestIdx);
        diffs.push(t - clicks[bestIdx]);
      }
      pad.classList.remove('hit'); void pad.offsetWidth; pad.classList.add('hit');
      st.textContent = `${diffs.length} of ${n}`;
    };
    const key = e => {
      if (!box.isConnected) return abort();
      if (e.code === 'Space' && !e.repeat) { e.preventDefault(); e.stopImmediatePropagation(); tap(e); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); abort(); }
    };
    pad.addEventListener('pointerdown', e => { e.preventDefault(); tap(e); });
    box.querySelector('[data-av="close"]').onclick = () => abort();
    document.addEventListener('keydown', key, true);
    timers.push(setTimeout(() => { st.textContent = 'Get ready…'; }, Math.max(0, (t0 - c.currentTime) * 1000)));
    timers.push(setTimeout(() => { st.textContent = 'Press Space now!'; }, Math.max(0, (t0 + lead * beat - 0.15 - c.currentTime) * 1000)));
    timers.push(setTimeout(() => {
      if (diffs.length < 5) return finish({ reason: 'too-few' });
      const medianSec = [...diffs].sort((a, b) => a - b)[Math.floor(diffs.length / 2)];
      const micSec = Math.max(0.02, 1024 / c.sampleRate);
      const totalSec = Math.max(-0.12, Math.min(0.65, medianSec + micSec));
      finish({ offset: totalSec, tapMs: Math.round(medianSec * 1000), micMs: Math.round(micSec * 1000) });
    }, Math.max(0, (t0 + (lead + n) * beat + Math.min(0.55, beat * 0.85) - c.currentTime) * 1000)));
  });
}
