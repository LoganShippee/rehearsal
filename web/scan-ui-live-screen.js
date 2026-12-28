'use strict';
/* Rehearsal Scan & Fix — Live scanning screen shell, activity feed log,
   page strip, quick-check card DOM, and periodic scan progress updates. */

window.sfCreateScanLiveScreen = function sfCreateScanLiveScreen(uiCtx) {
  const { host, state, winState, client, onChange, LIVE_SCAN_ASKS, livePreviewCtl } = uiCtx;
  const { hEsc, iconHtml, formatDurationMs } = window.SF_UI_HELPERS;

  function liveActivityRowHtml(item) {
    const dotCls = item.kind === 'done'
      ? 'done'
      : item.kind === 'fix'
        ? 'fix'
        : item.kind === 'unsure'
          ? 'unsure'
          : 'working';
    const hasJump = item.qcId || (item.page != null && item.localMeasureIndex != null && item.kind === 'unsure');
    const attrs = item.qcId
      ? `data-sf-qc-jump="${hEsc(item.qcId)}"`
      : `data-sf-live-jump-page="${Number(item.page)}" data-sf-live-jump-mi="${Number(item.localMeasureIndex)}"`;
    return `<div class="sf-live-log-row">
      <span class="sf-live-dot ${dotCls}" aria-hidden="true"></span>
      <span class="sf-live-log-text">${hEsc(item.text)}</span>
      ${hasJump ? `<button type="button" class="sf-live-log-jump" ${attrs}>Check</button>` : ''}
    </div>`;
  }

  function updateScanningLogDOM() {
    const logEl = host.querySelector('#sf-scan-log');
    const latestEl = host.querySelector('#sf-scan-log-latest');
    const countEl = host.querySelector('#sf-scan-log-count');
    const dotEl = host.querySelector('#sf-scan-log-dot');
    const ls = state.liveScan;
    const activity = ls?.activity || [];
    const rows = activity.map(item => liveActivityRowHtml(item));
    if (ls && ls.active && ls.stageDetail) {
      rows.push(liveActivityRowHtml({ id: 'active-line', kind: 'working', text: ls.stageDetail }));
    }
    if (latestEl) {
      const latest = (ls && ls.active && ls.stageDetail)
        ? { kind: 'working', text: ls.stageDetail }
        : (activity[activity.length - 1] || { kind: 'working', text: state.scanDetail || 'Preparing scan\u2026' });
      latestEl.textContent = latest.text;
      if (dotEl) {
        dotEl.className = 'sf-live-dot ' + (
          latest.kind === 'done' ? 'done'
            : latest.kind === 'fix' ? 'fix'
              : latest.kind === 'unsure' ? 'unsure' : 'working'
        );
      }
    }
    if (countEl) countEl.textContent = `Activity · ${activity.length} ${activity.length === 1 ? 'event' : 'events'}`;
    if (!logEl) return;
    const wasAtBottom = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 24;
    const prevScroll = logEl.scrollTop;
    logEl.innerHTML = rows.join('');
    if (wasAtBottom) logEl.scrollTop = logEl.scrollHeight;
    else logEl.scrollTop = prevScroll;
  }

  function stopActiveScan(fromPrePage1) {
    const ls = state.liveScan;
    const jobId = state.jobId || (ls && ls.jobId) || '';
    if (ls) ls.stoppedEarly = true;
    uiCtx.stopLivePreview();
    uiCtx.cancelLiveRenderTask();
    if (state.pollAbort) {
      try { state.pollAbort.abort(); } catch { }
      state.pollAbort = null;
    }
    if (jobId && client && typeof client.cancelJob === 'function') {
      client.cancelJob(jobId).catch(() => {});
    }
    if (fromPrePage1) {
      state.jobId = '';
      winState.jobId = null;
      if (typeof onChange === 'function') onChange();
      uiCtx.resetLiveScanState();
      if (state.file && typeof sfRenderPreflightScreen === 'function') {
        uiCtx.openPreflight(state.file, true);
        toast('Scan canceled. Your options were kept.');
      } else {
        state.screen = 'upload';
        uiCtx.renderUpload();
      }
    }
  }

  function buildLiveSummaryHtml(isComplete, queue) {
    const ls = state.liveScan;
    const totalPages = uiCtx.getLiveScanTotal();
    const viewPage = Math.max(1, Math.min(totalPages, Number(state.liveViewPage) || 1));
    const displayPage = uiCtx.getLivePdfPageNumber(viewPage);
    const pagePos = uiCtx.formatLivePagePos(viewPage, totalPages);
    const pagesRead = ls?.loadedPages?.size || 0;
    const pm = ls?.pageModels?.get(viewPage) || null;
    const meta = ls?.pageMetas?.get(viewPage) || null;

    let partNames = [];
    let keyLabel = '';
    let meterLabel = '';
    const firstPm = pm || ls?.pageModels?.get(1) || null;
    const firstMeta = meta || ls?.pageMetas?.get(1) || null;
    if (firstMeta && Array.isArray(firstMeta.parts) && firstMeta.parts.length) partNames = firstMeta.parts;
    else if (firstPm?.parts?.length) partNames = firstPm.parts.map(p => p?.name).filter(Boolean);
    if (firstPm?.parts?.[0]?.measures?.[0]?.attributes?.key) {
      const k = firstPm.parts[0].measures[0].attributes.key;
      keyLabel = uiCtx.formatKeySignatureLabel(k.fifths, k.mode);
    }
    if (firstPm && typeof sfGetEffectiveTimeSig === 'function') {
      const ts = sfGetEffectiveTimeSig(firstPm, 0);
      if (ts && ts.beats && ts.beatType) meterLabel = `${ts.beats}/${ts.beatType}`;
    }
    const metaBits = [];
    if (partNames.length) metaBits.push(partNames.join(', '));
    if (keyLabel) metaBits.push(keyLabel);
    if (meterLabel) metaBits.push(meterLabel);

    let statusLine = '';
    let stageHtml = '';
    let flagsHtml = '';
    if (pm) {
      const bars = (meta && Number(meta.measureCount)) || uiCtx.getQuickCheckMeasureCount(pm);
      const notes = (meta && typeof meta.noteCount === 'number') ? meta.noteCount : uiCtx.countModelNotes(pm);
      const words = (meta && typeof meta.wordCount === 'number' && meta.wordCount > 0) ? meta.wordCount : uiCtx.countModelWords(pm);
      const countBits = [`${bars} bar${bars === 1 ? '' : 's'}`];
      if (notes > 0) countBits.push(`${notes} note${notes === 1 ? '' : 's'}`);
      if (words > 0) countBits.push(`${words} word${words === 1 ? '' : 's'}`);
      statusLine = `Digital score · Page ${displayPage} (${countBits.join(' · ')})`;

      const pageFlagItems = [];
      const pFlags = ls?.pageFlags?.get(viewPage);
      const seenFlagMi = new Set();
      for (const fm of (pFlags?.measures || [])) {
        if (!fm || !Array.isArray(fm.findings)) continue;
        const nonAdv = fm.findings.filter(f => f && !f.advisory);
        if (!nonAdv.length) continue;
        const mi = Number(fm.measureIndex) || 0;
        const mNum = fm.measureNumber != null ? String(fm.measureNumber) : String(mi + 1);
        seenFlagMi.add(mi);
        const mainRule = String(nonAdv[0]?.rule || 'live_flag');
        const reasons = Array.from(new Set(nonAdv.map(f => String(f.message || f.rule || '').replace(/\.+\s*$/, '')).filter(Boolean)));
        const dec = uiCtx.getLiveAutoFlagDecision(viewPage, mi);
        const actsHtml = dec
          ? `<span class="sf-live-flag-state ${dec.verdict === 'confirmed' ? 'cleared' : 'kept'}">${dec.verdict === 'confirmed' ? 'Cleared' : 'Kept for editor'}</span><button type="button" class="sf-live-flag-btn" data-sf-flag-act="undo" data-sf-flag-page="${viewPage}" data-sf-flag-mi="${mi}" data-sf-flag-mnum="${hEsc(mNum)}" data-sf-flag-rule="${hEsc(mainRule)}">Undo</button>`
          : `<button type="button" class="sf-live-flag-btn ok" data-sf-flag-act="confirmed" data-sf-flag-page="${viewPage}" data-sf-flag-mi="${mi}" data-sf-flag-mnum="${hEsc(mNum)}" data-sf-flag-rule="${hEsc(mainRule)}">Looks right</button><button type="button" class="sf-live-flag-btn" data-sf-flag-act="needs_fix" data-sf-flag-page="${viewPage}" data-sf-flag-mi="${mi}" data-sf-flag-mnum="${hEsc(mNum)}" data-sf-flag-rule="${hEsc(mainRule)}">Keep for editor</button>`;
        const itemCls = dec
          ? (dec.verdict === 'confirmed' ? 'sf-live-flag-item cleared' : 'sf-live-flag-item manual')
          : 'sf-live-flag-item auto';
        pageFlagItems.push(`
          <div class="${itemCls}">
            <span class="sf-live-flag-bar">Bar ${hEsc(mNum)}</span>
            <span class="sf-live-flag-msg">${hEsc(reasons.join(' · ') || 'Needs review')}</span>
            <span class="sf-live-flag-acts">${actsHtml}</span>
          </div>
        `);
      }
      for (const d of (state.quickCheckDecisions || [])) {
        if (!d || d.rule !== 'manual_flag' || Number(d.page) !== viewPage) continue;
        const mi = Number(d.localMeasureIndex) || 0;
        const mNum = d.measureNumber != null ? String(d.measureNumber) : String(mi + 1);
        pageFlagItems.push(`
          <div class="sf-live-flag-item manual">
            <span class="sf-live-flag-bar">Bar ${hEsc(mNum)}</span>
            <span class="sf-live-flag-msg">Flagged by you for review</span>
            <button type="button" class="sf-live-flag-rm" data-sf-unflag-page="${viewPage}" data-sf-unflag-mi="${mi}" data-sf-unflag-mnum="${hEsc(mNum)}" title="Remove flag" aria-label="Remove flag on bar ${hEsc(mNum)}">&times;</button>
          </div>
        `);
      }
      if (LIVE_SCAN_ASKS && pageFlagItems.length) {
        flagsHtml = `<div class="sf-live-flags" role="list" aria-label="Flagged bars on page ${displayPage}">${pageFlagItems.join('')}</div>`;
      }
      stageHtml = `<div class="sf-live-build-paper osmd" id="sf-live-osmd-wrap"><div class="sf-live-osmd" id="sf-live-osmd"></div><div class="sf-live-osmd-ov" id="sf-live-osmd-ov"></div></div>`;
    } else {
      statusLine = `Digital score · Page ${displayPage}`;
      const wait = isComplete
        ? 'Open Review score to compare the finished pages.'
        : `The music appears here once ${pagePos} is read.`;
      stageHtml = `<div class="sf-live-build-paper empty"><div class="sf-live-build-empty">${hEsc(wait)}</div></div>`;
    }

    const bgNext = (!isComplete && pm && ls?.currentPage && Number(ls.currentPage) > viewPage)
      ? `Reading page ${uiCtx.getLivePdfPageNumber(Number(ls.currentPage))}…`
      : '';
    const rightCount = bgNext || (isComplete ? 'Ready' : (totalPages > 1 ? `${pagesRead}/${totalPages} pages` : 'Scanning'));
    const subText = metaBits.length
      ? `${metaBits.join(' \u00b7 ')}${pm ? ' \u00b7 Click a bar to see what looks wrong' : ''}`
      : (pm ? 'Click a bar to see what looks wrong' : '');
    return `
      <div class="sf-live-build">
        <div class="sf-live-build-head">
          <div class="sf-live-build-title">${hEsc(statusLine)}</div>
          <span class="sf-live-build-prog">${hEsc(rightCount)}</span>
        </div>
        ${subText ? `<div class="sf-live-build-sub">${hEsc(subText)}</div>` : ''}
        ${flagsHtml}
        ${stageHtml}
      </div>
    `;
  }

  function updateQuickCheckCardDOM(forceRebuild) {
    const body = host.querySelector('#sf-qc-body');
    if (!body) return;
    const queue = state.quickCheckQueue || [];
    const item = uiCtx.getActiveQuickCheckItem();
    const answeredCount = (state.quickCheckDecisions || []).length;
    const isComplete = !!state.liveScan?.completedJob;
    const ls = state.liveScan;
    const totalPages = uiCtx.getLiveScanTotal();
    const viewPage = Math.max(1, Math.min(totalPages, Number(state.liveViewPage) || 1));
    const hasPm = !!ls?.pageModels?.get(viewPage);

    const stateKey = item
      ? `item:${item.id}:${state.quickCheckTweakRev[item.id] || 0}`
      : `empty:${isComplete ? 'done' : (ls?.active ? 'scan' : 'idle')}:${viewPage}:${ls?.loadedPages?.size || 0}:${answeredCount}:pm:${hasPm ? 1 : 0}`;
    if (!forceRebuild && body.dataset.sfQcKey === stateKey) {
      uiCtx.updateQuickCheckLiveCounters();
      return;
    }
    body.dataset.sfQcKey = stateKey;

    if (!item) {
      uiCtx.stopLivePreview();
      state.qcOsmd = null;
      state.quickCheckRenderedKey = '';
      const countLine = answeredCount > 0
        ? `<div class="sf-qc-detail sf-qc-count">${answeredCount} check${answeredCount === 1 ? '' : 's'} saved for review.</div>`
        : `<div class="sf-qc-detail sf-qc-count" hidden></div>`;
      const viewPm = ls?.pageModels?.get(viewPage) || null;
      if (!viewPm) {
        state.liveOsmd = null;
        state.liveOsmdKey = '';
      }
      const summaryHtml = buildLiveSummaryHtml(isComplete, queue);
      const emptyHtml = `<div class="sf-qc-scroll sf-live-build-scroll">${summaryHtml}<div class="sf-qc-batch" id="sf-qc-batch" hidden></div></div>${answeredCount ? `<div class="sf-qc-footer">${countLine}</div>` : ''}`;
      body.innerHTML = emptyHtml;
      body.querySelector('.sf-live-flags')?.addEventListener('click', (e) => {
        const actBtn = e.target.closest('[data-sf-flag-act]');
        if (actBtn) {
          uiCtx.setLiveAutoFlagVerdict(
            Number(actBtn.dataset.sfFlagPage),
            Number(actBtn.dataset.sfFlagMi),
            actBtn.dataset.sfFlagMnum,
            actBtn.dataset.sfFlagRule,
            actBtn.dataset.sfFlagAct
          );
          return;
        }
        const rm = e.target.closest('[data-sf-unflag-mi]');
        if (!rm) return;
        uiCtx.toggleManualLiveFlag(Number(rm.dataset.sfUnflagPage), Number(rm.dataset.sfUnflagMi), rm.dataset.sfUnflagMnum);
      });
      body.querySelector('#sf-live-osmd-ov')?.addEventListener('click', (e) => {
        const popEl = e.target.closest('.sf-lo-pop');
        if (popEl) {
          const pg = Number(popEl.dataset.sfLoPage);
          if (e.target.closest('[data-sf-lo-pop-close]')) {
            state.liveBarPop = null;
            uiCtx.renderLiveOsmdOverlays(pg);
          } else if (e.target.closest('[data-sf-lo-pop-flag]')) {
            uiCtx.toggleManualLiveFlag(pg, Number(popEl.dataset.sfLoPopMi), popEl.dataset.sfLoMnum);
          }
          return;
        }
        const btn = e.target.closest('[data-sf-lo-mi]');
        if (!btn) return;
        const pg = Number(btn.dataset.sfLoPage);
        const mi = Number(btn.dataset.sfLoMi);
        const open = state.liveBarPop;
        state.liveBarPop = (open && open.page === pg && open.mi === mi) ? null : { page: pg, mi };
        uiCtx.renderLiveOsmdOverlays(pg);
      });
      uiCtx.renderQuickCheckBatchBox();
      if (viewPm) {
        state.liveOsmdKey = '';
        uiCtx.renderLivePageOsmd(viewPage, viewPm);
      }
      return;
    }

    const working = uiCtx.getQuickCheckWorkingModel(item);
    const targetMi = uiCtx.getQuickCheckTargetMeasure(item);
    const barCount = uiCtx.getQuickCheckMeasureCount(working);
    const stagedOps = uiCtx.getQuickCheckStagedOps(item);
    const curTime = (typeof sfGetEffectiveTimeSig === 'function' && working)
      ? (() => { const e = sfGetEffectiveTimeSig(working, targetMi); return `${e.beats}/${e.beatType}`; })()
      : '4/4';
    const curRep = uiCtx.getCurrentRepeatMode(working, targetMi);
    const curSpoken = uiCtx.isBarAllSpoken(working, targetMi);
    const meters = uiCtx.QC_METERS || ['4/4', '3/4', '2/4', '6/8', '2/2', '3/8', '9/8', '12/8'];
    const meterOpts = meters.includes(curTime) ? meters : [curTime, ...meters];
    const barLabel = uiCtx.getBarLabelForItem(item);
    const answeredIds = uiCtx.getAnsweredQuickCheckIdSet();
    const remainingCount = queue.filter(c => c && !answeredIds.has(c.id)).length;

    const actsHtml = stagedOps.length > 0
      ? `
        <button type="button" class="sf-btn primary" data-sf-qc-save-tweak>Save fix &amp; next</button>
        <button type="button" class="sf-btn" data-sf-qc-undo-tweak>Undo tweak</button>
      `
      : (Array.isArray(item.actions) ? item.actions : []).map(a =>
        `<button type="button" class="sf-btn ${a.primary ? 'primary' : ''}" data-sf-qc-act="${hEsc(a.id)}">${hEsc(a.label)}</button>`
      ).join('');

    const cardHtml = `
      <div class="sf-qc-scroll">
        <div class="sf-qc-meta">
          <div class="sf-qc-meta-left">
            <button type="button" class="sf-qc-nav-btn" id="sf-qc-prev" title="Previous issue" aria-label="Previous issue" ${(state.quickCheckIndex || 0) <= 0 ? 'disabled' : ''}>\u2039</button>
            <span class="sf-qc-progress">${Number(state.quickCheckIndex) + 1} of ${queue.length} \u00b7 ${remainingCount} left</span>
            <button type="button" class="sf-qc-nav-btn" id="sf-qc-next" title="Next issue" aria-label="Next issue" ${(state.quickCheckIndex || 0) >= queue.length - 1 ? 'disabled' : ''}>\u203a</button>
            <span class="sf-qc-loc">PDF \u00b7 Page ${Number(item.page)}, ${hEsc(barLabel)}</span>
          </div>
          <button type="button" class="sf-btn ${livePreviewCtl.playing ? 'primary' : ''}" id="sf-qc-listen">
            ${livePreviewCtl.playing ? `${iconHtml('stop', '■')}<span>Stop</span>` : `${iconHtml('play', '▶')}<span>Listen</span>`}
          </button>
        </div>

        <div class="sf-qc-batch" id="sf-qc-batch" hidden></div>

        <div class="sf-qc-score-wrap">
          <div class="sf-qc-score-lbl">What Rehearsal read</div>
          <div class="sf-qc-score" id="sf-qc-score"></div>
        </div>

        <p class="sf-qc-q">${hEsc(item.question)}</p>
        ${item.detail ? `<div class="sf-qc-detail">${hEsc(item.detail)}</div>` : ''}

        <div class="sf-qc-tools" role="group" aria-label="Quick fixes for this bar">
          <label class="sf-qc-tool-sel">
            <span class="sf-qc-tool-lbl">Meter</span>
            <select id="sf-qc-meter" class="sf-qc-select" aria-label="Time signature">
              ${meterOpts.map(m => `<option value="${hEsc(m)}" ${m === curTime ? 'selected' : ''}>${hEsc(m)}</option>`).join('')}
            </select>
          </label>
          <button type="button" class="sf-btn sf-qc-tool" id="sf-qc-merge-prev" ${targetMi <= 0 ? 'disabled' : ''} title="Merge with previous bar">Merge \u2190</button>
          <button type="button" class="sf-btn sf-qc-tool" id="sf-qc-merge-next" ${targetMi + 1 >= barCount ? 'disabled' : ''} title="Merge with next bar">Merge \u2192</button>
          <button type="button" class="sf-btn sf-qc-tool" id="sf-qc-del-bar" ${barCount <= 1 ? 'disabled' : ''} title="Delete this bar">Delete bar</button>
          <button type="button" class="sf-btn sf-qc-tool ${curSpoken ? 'on' : ''}" id="sf-qc-spoken" title="Toggle spoken X-noteheads">Spoken \u2715</button>
          <label class="sf-qc-tool-sel">
            <span class="sf-qc-tool-lbl">Repeat</span>
            <select id="sf-qc-repeat" class="sf-qc-select" aria-label="Bar repeat">
              <option value="none" ${curRep === 'none' ? 'selected' : ''}>None</option>
              <option value="fwd" ${curRep === 'fwd' ? 'selected' : ''}>|:</option>
              <option value="back2" ${curRep === 'back2' ? 'selected' : ''}>:|</option>
              <option value="back4" ${curRep === 'back4' ? 'selected' : ''}>4\u00d7</option>
            </select>
          </label>
        </div>
      </div>

      <div class="sf-qc-footer">
        <div class="sf-qc-acts">${actsHtml}</div>
        <div class="sf-qc-detail sf-qc-count" ${answeredCount > 0 ? '' : 'hidden'}>${answeredCount > 0 ? `${answeredCount} check${answeredCount === 1 ? '' : 's'} saved for review.` : ''}</div>
      </div>
    `;
    body.innerHTML = cardHtml;

    body.querySelector('#sf-qc-prev')?.addEventListener('click', () => uiCtx.stepQuickCheck(-1));
    body.querySelector('#sf-qc-next')?.addEventListener('click', () => uiCtx.stepQuickCheck(1));
    body.querySelector('#sf-qc-listen')?.addEventListener('click', () => uiCtx.listenQuickCheckItem(item));
    body.querySelector('#sf-qc-meter')?.addEventListener('change', (e) => uiCtx.applyDirectQuickCheckTweak(item, 'meter', e.target.value));
    body.querySelector('#sf-qc-merge-prev')?.addEventListener('click', () => uiCtx.applyDirectQuickCheckTweak(item, 'merge_prev'));
    body.querySelector('#sf-qc-merge-next')?.addEventListener('click', () => uiCtx.applyDirectQuickCheckTweak(item, 'merge_next'));
    body.querySelector('#sf-qc-del-bar')?.addEventListener('click', () => uiCtx.applyDirectQuickCheckTweak(item, 'delete_bar'));
    body.querySelector('#sf-qc-spoken')?.addEventListener('click', () => uiCtx.applyDirectQuickCheckTweak(item, 'spoken'));
    body.querySelector('#sf-qc-repeat')?.addEventListener('change', (e) => uiCtx.applyDirectQuickCheckTweak(item, 'repeat', e.target.value));

    body.querySelector('[data-sf-qc-save-tweak]')?.addEventListener('click', () => {
      uiCtx.advanceQuickCheck({
        id: item.id,
        page: item.page,
        localMeasureIndex: item.localMeasureIndex,
        rule: item.rule,
        autoAccepted: false,
        verdict: 'apply_fix',
        question: item.question,
        actionLabel: 'Custom fix',
        fixOps: stagedOps.slice()
      });
    });
    body.querySelector('[data-sf-qc-undo-tweak]')?.addEventListener('click', () => uiCtx.undoDirectQuickCheckTweak(item));

    body.querySelectorAll('[data-sf-qc-act]').forEach(btn => {
      btn.addEventListener('click', () => {
        const actId = btn.dataset.sfQcAct;
        const act = (item.actions || []).find(a => a.id === actId);
        if (!act) return;
        uiCtx.advanceQuickCheck({
          id: item.id,
          page: item.page,
          localMeasureIndex: item.localMeasureIndex,
          rule: item.rule,
          autoAccepted: false,
          verdict: act.verdict,
          question: item.question,
          actionLabel: act.label,
          fixOp: act.fixOp || null
        });
      });
    });

    uiCtx.renderQuickCheckBatchBox();
    uiCtx.renderQuickCheckMiniScore(item);
  }

  function updateLiveStripAndCaption() {
    const cap = host.querySelector('#sf-live-caption');
    const followBtn = host.querySelector('#sf-live-follow');
    const strip = host.querySelector('#sf-live-strip');
    const ls = state.liveScan;
    const total = uiCtx.getLiveScanTotal();
    const viewPage = Math.max(1, Math.min(total, Number(state.liveViewPage) || 1));

    if (cap) {
      const meta = ls?.pageMetas?.get(viewPage);
      const pm = ls?.pageModels?.get(viewPage);
      const displayPage = uiCtx.getLivePdfPageNumber(viewPage);
      const pagePos = uiCtx.formatLivePagePos(viewPage, total);
      if (meta || pm) {
        const bCount = (meta && Number(meta.measureCount)) || uiCtx.getQuickCheckMeasureCount(pm);
        const nCount = (meta && typeof meta.noteCount === 'number') ? meta.noteCount : uiCtx.countModelNotes(pm);
        const wCount = (meta && typeof meta.wordCount === 'number' && meta.wordCount > 0) ? meta.wordCount : uiCtx.countModelWords(pm);
        const bits = [`${bCount} bar${bCount === 1 ? '' : 's'}`];
        if (nCount > 0) bits.push(`${nCount} note${nCount === 1 ? '' : 's'}`);
        if (wCount > 0) bits.push(`${wCount} word${wCount === 1 ? '' : 's'}`);
        cap.textContent = `Viewing page ${displayPage}${uiCtx.isSubsetPageScan() ? ` (${viewPage} of ${total})` : (total > 1 ? ` of ${total}` : '')} \u00b7 ${bits.join(' \u00b7 ')}`;
      } else {
        const lp = ls?.livePreview;
        if (lp && Number(lp.page) === viewPage && Number(lp.staffTotal) > 0 && Number(lp.staffIndex) > 0) {
          cap.textContent = `Viewing ${pagePos} \u00b7 reading staff ${lp.staffIndex} of ${lp.staffTotal}\u2026`;
        } else {
          cap.textContent = `Viewing ${pagePos} (scanning\u2026)`;
        }
      }
    }

    if (followBtn) followBtn.hidden = !!state.liveFollowLatest;

    if (strip) {
      if (total <= 1) {
        strip.hidden = true;
        strip.innerHTML = '';
      } else {
        strip.hidden = false;
        const pendingPages = new Set();
        const answeredIds = uiCtx.getAnsweredQuickCheckIdSet();
        (state.quickCheckQueue || []).forEach(c => {
          if (c && !answeredIds.has(c.id)) pendingPages.add(Number(c.page));
        });
        const isComplete = !!ls?.completedJob;
        const scanningPage = !isComplete && (Number(state.scanCurrentPage) || Number(ls?.currentPage) || 0);
        const pills = [];
        for (let p = 1; p <= total; p++) {
          const done = !!ls?.loadedPages?.has(p);
          const cur = p === viewPage;
          const scanning = !done && scanningPage === p;
          const hasChk = pendingPages.has(p);
          const pdfP = uiCtx.getLivePdfPageNumber(p);
          const cls = ['sf-live-pill'];
          if (done) cls.push('done');
          if (scanning) cls.push('scanning');
          if (cur) cls.push('cur');
          if (hasChk) cls.push('has-check');
          const statusText = scanning ? 'scanning now' : (done ? 'scanned' : 'waiting');
          const icon = done ? iconHtml('check', '') : (scanning ? '<span class="sf-live-pill-dot" aria-hidden="true"></span>' : '');
          pills.push(`<button type="button" class="${cls.join(' ')}" data-sf-live-page="${p}" ${cur ? 'aria-current="page"' : ''} title="Page ${pdfP} (${statusText})">${icon}<span>${pdfP}</span></button>`);
        }
        strip.innerHTML = pills.join('');
      }
    }
  }

  function renderScanning() {
    const pagePill = state.scanTotalPages && state.scanTotalPages > 1
      ? `<span class="sf-page-pill" id="sf-scan-pages">${state.scanCurrentPage ? `Scanning page ${Number(state.scanCurrentPage)} of ${Number(state.scanTotalPages)}` : `${Number(state.scanTotalPages)} pages`}</span>`
      : `<span class="sf-page-pill" id="sf-scan-pages" hidden></span>`;
    const isComplete = !!state.liveScan?.completedJob;
    const pctNum = Number(state.scanProgress) || 0;
    const screenHtml = `<div class="sf-root">
      <div class="sf-center sf-scan-center">
        <div class="sf-scan-shell">
          <div class="sf-card sf-scan-prog-card">
            <div class="sf-scan-prog-row">
              <div class="sf-scan-prog-title">
                <h2 id="sf-scan-heading">${isComplete ? hEsc(state.scanStage) : 'Scanning sheet music\u2026'}</h2>
                <span class="sf-scan-file">${hEsc(state.file?.name || 'Uploaded page')}</span>
                <span class="sf-scan-detail-inline" id="sf-scan-detail" role="status">${hEsc(state.scanDetail || state.scanStage)}</span>
              </div>
              <div class="sf-scan-prog-right">
                <span class="sf-prog-nums" id="sf-scan-numbers" ${isComplete ? 'hidden' : ''}>
                  ${pagePill}
                  <span id="sf-scan-pct">${pctNum}%</span>
                  <span>\u00b7</span>
                  <span id="sf-scan-elapsed">${hEsc(formatDurationMs(state.scanElapsedMs))}</span>
                </span>
                <span class="sf-scan-open-note" id="sf-scan-open-note" hidden></span>
                <button type="button" class="sf-btn primary" id="sf-scan-open-editor" ${isComplete ? '' : 'hidden'}>Review score</button>
                <button type="button" class="sf-btn" id="sf-scan-cancel" ${isComplete ? 'hidden' : ''}>Cancel</button>
              </div>
            </div>
            <div class="sf-prog-track sf-scan-track" id="sf-scan-track" role="progressbar" aria-label="Scan progress" aria-valuenow="${pctNum}" ${isComplete ? 'hidden' : ''}><div class="sf-prog-fill" id="sf-scan-fill" style="width:${pctNum}%"></div></div>
          </div>

          <div class="sf-live-grid">
            <section class="sf-live-page" aria-label="PDF scan preview">
              <div class="sf-live-caption-row">
                <span class="sf-live-caption" id="sf-live-caption">Preparing preview\u2026</span>
                <div class="sf-live-cap-acts">
                  <button type="button" class="sf-live-toggle-btn on" id="sf-live-details-btn" aria-pressed="true" hidden>Notes &amp; bars</button>
                  <button type="button" class="sf-live-zoom-btn" id="sf-live-zoom-btn" hidden>Full page</button>
                  <button type="button" class="sf-live-follow" id="sf-live-follow" hidden>Follow live</button>
                </div>
              </div>
              <div class="sf-live-frame" id="sf-live-frame">
                <div class="sf-live-sheet" id="sf-live-sheet">
                  <canvas id="sf-live-canvas"></canvas>
                  <img id="sf-live-img" alt="Scanned sheet music page" hidden>
                  <svg class="sf-live-overlay" id="sf-live-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"></svg>
                  <div class="sf-live-sweep" id="sf-live-sweep" hidden></div>
                </div>
                <span class="sf-live-box-tag" id="sf-live-box-tag" hidden></span>
              </div>
              <div class="sf-live-strip" id="sf-live-strip" hidden></div>
            </section>

            <section class="sf-checkin-card" aria-label="Live activity and quick checks">
              <details class="sf-live-log-fold" id="sf-scan-log-fold">
                <summary class="sf-live-log-sum">
                  <span class="sf-live-dot working" id="sf-scan-log-dot" aria-hidden="true"></span>
                  <span class="sf-live-log-latest" id="sf-scan-log-latest" hidden></span>
                  <span class="sf-live-log-badge" id="sf-scan-log-count">Activity · 0 events</span>
                </summary>
                <div class="sf-live-log" id="sf-scan-log" aria-live="polite"></div>
              </details>
              <div class="sf-qc-body" id="sf-qc-body"></div>
            </section>
          </div>
        </div>
      </div>
    </div>`;
    host.innerHTML = screenHtml;

    host.querySelector('#sf-scan-open-editor')?.addEventListener('click', uiCtx.openFullEditorFromScan);
    host.querySelector('#sf-scan-cancel')?.addEventListener('click', () => stopActiveScan(true));
    host.querySelector('#sf-live-details-btn')?.addEventListener('click', () => {
      state.liveShowDetails = state.liveShowDetails === false;
      uiCtx.renderLivePreviewPage();
    });
    host.querySelector('#sf-live-overlay')?.addEventListener('click', (e) => {
      const qcTarget = e.target.closest('[data-sf-live-qc]');
      if (!qcTarget) return;
      const qcId = qcTarget.getAttribute('data-sf-live-qc');
      const idx = (state.quickCheckQueue || []).findIndex(c => c && c.id === qcId);
      if (idx < 0) return;
      uiCtx.stopLivePreview();
      state.qcOsmd = null;
      state.quickCheckRenderedKey = '';
      state.quickCheckIndex = idx;
      state.liveFollowLatest = true;
      state.liveViewPage = state.quickCheckQueue[idx].page;
      state.liveCropCacheKey = '';
      updateQuickCheckCardDOM(true);
      updateLiveStripAndCaption();
      uiCtx.renderLivePreviewPage();
    });
    host.querySelector('#sf-live-zoom-btn')?.addEventListener('click', () => {
      state.liveZoomToBar = !state.liveZoomToBar;
      state.liveCropCacheKey = '';
      uiCtx.renderLivePreviewPage();
    });
    host.querySelector('#sf-live-follow')?.addEventListener('click', () => {
      state.liveFollowLatest = true;
      const active = uiCtx.getActiveQuickCheckItem();
      if (active) state.liveViewPage = active.page;
      else if (state.liveScan?.currentPage) state.liveViewPage = state.liveScan.currentPage;
      state.liveCropCacheKey = '';
      updateScanningDOM();
    });
    host.querySelector('#sf-live-strip')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-sf-live-page]');
      if (!btn) return;
      state.liveFollowLatest = false;
      state.liveViewPage = Number(btn.dataset.sfLivePage) || 1;
      state.liveCropCacheKey = '';
      updateScanningDOM();
    });
    host.querySelector('#sf-scan-log')?.addEventListener('click', (e) => {
      const qcBtn = e.target.closest('[data-sf-qc-jump]');
      if (!qcBtn) return;
      const qcId = qcBtn.dataset.sfQcJump;
      const idx = (state.quickCheckQueue || []).findIndex(c => c.id === qcId);
      if (idx < 0) return;
      uiCtx.stopLivePreview();
      state.qcOsmd = null;
      state.quickCheckRenderedKey = '';
      state.quickCheckIndex = idx;
      state.liveFollowLatest = true;
      state.liveViewPage = state.quickCheckQueue[idx].page;
      state.liveCropCacheKey = '';
      updateQuickCheckCardDOM(true);
      updateLiveStripAndCaption();
      uiCtx.renderLivePreviewPage();
    });

    if (state.liveResizeObs) {
      try { state.liveResizeObs.disconnect(); } catch { }
      state.liveResizeObs = null;
    }
    const liveFrameEl = host.querySelector('#sf-live-frame');
    if (liveFrameEl && typeof ResizeObserver === 'function') {
      state.liveResizeObs = new ResizeObserver(() => {
        if (state.liveContentDims && !state.destroyed && state.screen === 'scanning') {
          uiCtx.syncLiveSheetBounds(state.liveContentDims.w, state.liveContentDims.h);
        }
      });
      state.liveResizeObs.observe(liveFrameEl);
    }

    updateScanningDOM();
  }

  function updateScanningDOM() {
    const det = host.querySelector('#sf-scan-detail');
    const head = host.querySelector('#sf-scan-heading');
    const fl = host.querySelector('#sf-scan-fill');
    const pct = host.querySelector('#sf-scan-pct');
    const el = host.querySelector('#sf-scan-elapsed');
    const pg = host.querySelector('#sf-scan-pages');
    const openBtn = host.querySelector('#sf-scan-open-editor');
    const openNote = host.querySelector('#sf-scan-open-note');
    const cancelBtn = host.querySelector('#sf-scan-cancel');
    const sweep = host.querySelector('#sf-live-sweep');
    const isComplete = !!state.liveScan?.completedJob;
    if (head) head.textContent = isComplete ? state.scanStage : 'Scanning sheet music\u2026';
    const detail = isComplete ? state.scanDetail : state.scanDetail || state.scanStage;
    if (det && det.textContent !== detail) det.textContent = detail;
    const track = host.querySelector('#sf-scan-track');
    if (track) {
      track.hidden = isComplete;
      track.setAttribute('aria-valuenow', String(state.scanProgress));
    }
    const numbers = host.querySelector('#sf-scan-numbers');
    if (numbers) numbers.hidden = isComplete;
    if (fl) fl.style.width = `${state.scanProgress}%`;
    if (pct) pct.textContent = `${state.scanProgress}%`;
    if (el) el.textContent = formatDurationMs(state.scanElapsedMs);
    if (openBtn) openBtn.hidden = !isComplete;
    if (openNote) {
      const pendingQ = isComplete ? uiCtx.getLiveUnresolvedQuestionCount() : 0;
      openNote.hidden = !isComplete || pendingQ <= 0;
      if (pendingQ > 0) openNote.textContent = `${pendingQ} question${pendingQ === 1 ? '' : 's'} to check`;
    }
    if (cancelBtn) cancelBtn.hidden = isComplete;
    if (sweep && isComplete) sweep.hidden = true;
    if (pg) {
      const scanTot = uiCtx.getLiveScanTotal();
      if (scanTot > 1) {
        pg.hidden = false;
        if (state.scanCurrentPage) {
          const pdfP = uiCtx.getLivePdfPageNumber(Number(state.scanCurrentPage));
          pg.textContent = uiCtx.isSubsetPageScan()
            ? `Scanning page ${pdfP} (${state.scanCurrentPage} of ${scanTot})`
            : `Scanning page ${pdfP} of ${scanTot}`;
        } else {
          pg.textContent = `${scanTot} pages`;
        }
      } else {
        pg.hidden = true;
      }
    }
    if (state.liveFollowLatest && !uiCtx.getActiveQuickCheckItem() && state.liveScan?.currentPage) {
      const ls = state.liveScan;
      const curView = Number(state.liveViewPage) || 1;
      const serverPage = Number(ls.currentPage) || curView;
      if (serverPage !== curView) {
        const nextHasDraft = !!(
          ls.livePreview
          && Number(ls.livePreview.page) === serverPage
          && Array.isArray(ls.livePreview.staffBoxes)
          && ls.livePreview.staffBoxes.length > 0
        );
        const newerLoaded = Array.from(ls.loadedPages || [])
          .map(Number)
          .filter(p => p > curView)
          .sort((a, b) => a - b);
        const nextLoadedPage = newerLoaded.length ? newerLoaded[0] : 0;

        if (ls.loadedPages?.has(curView)) {
          const readyAt = ls.pageReadyAt?.get(curView) || 0;
          const heldMs = Date.now() - readyAt;
          if (heldMs >= 3100) {
            if (nextLoadedPage) {
              state.liveViewPage = nextLoadedPage;
              state.liveCropCacheKey = '';
            } else if (nextHasDraft || heldMs >= 4100) {
              state.liveViewPage = serverPage;
              state.liveCropCacheKey = '';
            }
          }
        } else if (nextLoadedPage) {
          state.liveViewPage = nextLoadedPage;
          state.liveCropCacheKey = '';
        } else if (nextHasDraft || serverPage > curView) {
          state.liveViewPage = serverPage;
          state.liveCropCacheKey = '';
        }
      }
    }
    updateScanningLogDOM();
    updateLiveStripAndCaption();
    updateQuickCheckCardDOM(false);
    uiCtx.renderLivePreviewPage();
  }

  return {
    liveActivityRowHtml,
    updateScanningLogDOM,
    stopActiveScan,
    buildLiveSummaryHtml,
    updateQuickCheckCardDOM,
    updateLiveStripAndCaption,
    renderScanning,
    updateScanningDOM
  };
};
