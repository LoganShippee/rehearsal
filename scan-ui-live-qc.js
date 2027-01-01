'use strict';
/* Rehearsal Scan & Fix — Live scan quick-check workflow, batch questions,
   direct bar tweaks, and live digital score (OSMD) rendering + overlays. */

window.sfCreateScanLiveQc = function sfCreateScanLiveQc(uiCtx) {
  const { host, state, winState, onChange, LIVE_SCAN_ASKS } = uiCtx;
  const { hEsc } = window.SF_UI_HELPERS;

  function getAnsweredQuickCheckIdSet() {
    return new Set((state.quickCheckDecisions || []).map(d => d && d.id).filter(Boolean));
  }

  function findNextUnansweredQuickCheckIndex(fromIdx) {
    const q = state.quickCheckQueue || [];
    if (!q.length) return 0;
    const answered = getAnsweredQuickCheckIdSet();
    const start = Math.max(0, Math.min(q.length, fromIdx));
    for (let i = start; i < q.length; i++) {
      if (!answered.has(q[i].id)) return i;
    }
    for (let i = 0; i < start && i < q.length; i++) {
      if (!answered.has(q[i].id)) return i;
    }
    return q.length;
  }

  function stepQuickCheck(dir) {
    const q = state.quickCheckQueue || [];
    if (!q.length) return;
    uiCtx.stopLivePreview();
    state.qcOsmd = null;
    state.quickCheckRenderedKey = '';
    const cur = Math.max(0, Math.min(q.length - 1, state.quickCheckIndex || 0));
    const nextIdx = Math.max(0, Math.min(q.length - 1, cur + (dir < 0 ? -1 : 1)));
    if (nextIdx === state.quickCheckIndex) return;
    state.quickCheckIndex = nextIdx;
    const next = uiCtx.getActiveQuickCheckItem();
    if (next && state.liveFollowLatest) {
      state.liveViewPage = next.page;
      state.liveCropCacheKey = '';
    }
    uiCtx.updateScanningDOM();
  }

  function applyBatchQuickCheck(group, actionKind) {
    if (!group || !Array.isArray(group.items) || !group.items.length) return;
    uiCtx.stopLivePreview();
    state.qcOsmd = null;
    state.quickCheckRenderedKey = '';
    if (group.kind === 'tuplet' && actionKind === 'ask') {
      state.liveTupletPref = 'ask';
      updateQuickCheckLiveCounters();
      return;
    }

    let count = 0;
    let toastMsg = '';
    if (group.kind === 'tuplet') {
      const verdict = actionKind === 'keep' ? 'confirmed' : 'needs_fix';
      state.liveTupletPref = actionKind === 'keep' ? 'keep' : 'flag';
      const pageFlagCache = new Map();
      const itemHasBlockingFlag = (c) => {
        const pm = state.liveScan?.pageModels?.get(c.page);
        if (!pm || typeof sfAnalyzeFlags !== 'function') return false;
        if (!pageFlagCache.has(c.page)) {
          const inst = (state.instrument === 'auto' || state.instrument === 'choir')
            ? sfDetectInstrument(pm.parts?.[0]?.name || '')
            : state.instrument;
          pageFlagCache.set(c.page, sfAnalyzeFlags(pm, { instrument: inst }));
        }
        const findings = (pageFlagCache.get(c.page)?.measures?.[c.localMeasureIndex]?.findings || []).filter(f => f && !f.advisory);
        return findings.some(f => f.rule === 'duration_mismatch' || f.severity === 'high');
      };
      for (const c of group.items) {
        if (actionKind === 'keep' && itemHasBlockingFlag(c)) continue;
        state.quickCheckDecisions = (state.quickCheckDecisions || []).filter(d => d.id !== c.id);
        state.quickCheckDecisions.push({
          id: c.id,
          page: c.page,
          localMeasureIndex: c.localMeasureIndex,
          rule: c.rule,
          autoAccepted: true,
          verdict,
          question: c.question,
          actionLabel: actionKind === 'keep' ? 'Keep all tuplets' : 'Flag all tuplets'
        });
        count++;
      }
      toastMsg = actionKind === 'keep'
        ? `Keeping ${count} clean ${group.label} (and any clean ones found later in this piece).`
        : `Flagged all ${count} ${group.label} to fix after scanning.`;
    } else if (group.kind === 'split_measure') {
      const isMerge = actionKind === 'merge';
      for (const c of group.items) {
        const primaryAct = (c.actions || []).find(a => a && a.primary && a.fixOp);
        state.quickCheckDecisions = (state.quickCheckDecisions || []).filter(d => d.id !== c.id);
        state.quickCheckDecisions.push({
          id: c.id,
          page: c.page,
          localMeasureIndex: c.localMeasureIndex,
          rule: c.rule,
          autoAccepted: true,
          verdict: isMerge ? 'apply_fix' : 'confirmed',
          question: c.question,
          actionLabel: isMerge ? 'Merge all split bars' : 'Keep all as 2 bars',
          fixOp: isMerge ? (primaryAct?.fixOp || { op: 'merge_measures', localMeasureIndex: c.localMeasureIndex }) : null
        });
        count++;
      }
      toastMsg = isMerge ? `Queued merge for ${count} split bars.` : `Keeping ${count} pairs as separate bars.`;
    } else if (group.kind === 'time_sig_change') {
      const isApply = actionKind === 'apply';
      for (const c of group.items) {
        const primaryAct = (c.actions || []).find(a => a && a.primary && a.fixOp);
        state.quickCheckDecisions = (state.quickCheckDecisions || []).filter(d => d.id !== c.id);
        state.quickCheckDecisions.push({
          id: c.id,
          page: c.page,
          localMeasureIndex: c.localMeasureIndex,
          rule: c.rule,
          autoAccepted: true,
          verdict: isApply ? 'apply_fix' : 'needs_fix',
          question: c.question,
          actionLabel: isApply ? `Change all to ${group.beats}/${group.beatType}` : 'Flag all meter bars',
          fixOp: isApply ? (primaryAct?.fixOp || null) : null
        });
        count++;
      }
      toastMsg = isApply ? `Changing ${count} bars to ${group.beats}/${group.beatType}.` : `Flagged ${count} meter bars for review.`;
    } else {
      const blockConfirm = group.allowConfirm === false
        || group.kind === 'duration_mismatch'
        || group.kind === 'silent_lower_staff';
      const isConfirm = !blockConfirm && actionKind === 'confirm';
      for (const c of group.items) {
        state.quickCheckDecisions = (state.quickCheckDecisions || []).filter(d => d.id !== c.id);
        state.quickCheckDecisions.push({
          id: c.id,
          page: c.page,
          localMeasureIndex: c.localMeasureIndex,
          rule: c.rule,
          autoAccepted: true,
          verdict: isConfirm ? 'confirmed' : 'needs_fix',
          question: c.question,
          actionLabel: isConfirm ? 'Matches score' : 'Flag all similar'
        });
        count++;
      }
      toastMsg = isConfirm ? `Confirmed ${count} ${group.label}.` : `Flagged ${count} ${group.label} for review.`;
    }

    if (toastMsg) toast(toastMsg);
    state.quickCheckIndex = findNextUnansweredQuickCheckIndex((state.quickCheckIndex || 0) + 1);
    const next = uiCtx.getActiveQuickCheckItem();
    if (next && state.liveFollowLatest) {
      state.liveViewPage = next.page;
      state.liveCropCacheKey = '';
    }
    uiCtx.updateScanningDOM();
  }

  function setSongAnswer(kind, answer) {
    winState.songAnswers = { ...winState.songAnswers, [kind]: answer };
    onChange?.();
  }

  function getLiveUnresolvedQuestionCount() {
    const ls = state.liveScan;
    if (!ls) return 0;
    const pages = [...(ls.pageModels || [])].sort((a, b) => a[0] - b[0])
      .map(([page, model]) => ({ page: uiCtx.getLivePdfPageNumber(page), model }));
    let count = 0;
    if (!LIVE_SCAN_ASKS) {
      const issue = winState.songAnswers?.lines === 'skip' ? null
        : (typeof sfLiveLineIssue === 'function' ? sfLiveLineIssue(pages, ls.lineHints || state.lastJobHints || state.scanHints) : null);
      if (issue) count++;
      if (typeof sfFindSongThings === 'function' && typeof sfCountPendingSongAsks === 'function') {
        count += sfCountPendingSongAsks(sfFindSongThings(pages), winState.songAnswers);
      }
    } else {
      const answeredIds = getAnsweredQuickCheckIdSet();
      count += (state.quickCheckQueue || []).filter(c => c && !answeredIds.has(c.id)).length;
    }
    return count;
  }

  function showLiveSongAskBar(target) {
    if (!target) return;
    const ls = state.liveScan;
    let scanPage = Number(state.liveViewPage) || 1;
    if (target.page != null && ls?.pageModels) {
      for (const [p] of ls.pageModels.entries()) {
        if (uiCtx.getLivePdfPageNumber(p) === Number(target.page)) { scanPage = p; break; }
      }
    }
    state.liveFollowLatest = false;
    state.liveViewPage = scanPage;
    state.liveSpotlight = {
      page: scanPage,
      measureIndex: Number(target.measureIndex) || 0,
      measureNumber: target.measureNumber || String((Number(target.measureIndex) || 0) + 1)
    };
    state.liveCropCacheKey = '';
    uiCtx.updateScanningDOM();
    renderLiveOsmdOverlays(scanPage);
    const spotBtn = host.querySelector('#sf-live-osmd-ov .sf-lo-bar.is-spotlight');
    spotBtn?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }

  function renderQuickCheckBatchBox() {
    const box = host.querySelector('#sf-qc-batch');
    if (!box) return;
    if (!LIVE_SCAN_ASKS) {
      const pages = [...(state.liveScan?.pageModels || [])].sort((a, b) => a[0] - b[0])
        .map(([page, model]) => ({ page: uiCtx.getLivePdfPageNumber(page), model }));
      const ls = state.liveScan;
      const issue = winState.songAnswers?.lines === 'skip' ? null
        : sfLiveLineIssue(pages, ls?.lineHints || state.lastJobHints || state.scanHints);
      const asking = sfRenderLineIssue(box, issue, {
        btn: 'sf-btn sf-qc-batch-btn', text: 'sf-qc-batch-text',
        onSkip: () => { setSongAnswer('lines', 'skip'); renderQuickCheckBatchBox(); uiCtx.updateScanningDOM(); },
        onAnswer: (at, role) => {
          ls.lineHints = sfAnswerLineIssue(ls.lineHints || state.lastJobHints || state.scanHints, at, role);
          renderQuickCheckBatchBox();
          uiCtx.updateScanningDOM();
        }
      });
      if (asking) { delete box.dataset.sfBatchKey; return; }
      sfRenderScanAsk(box, sfFindSongThings(pages), winState.songAnswers, (kind, answer) => {
        setSongAnswer(kind, answer);
        state.liveSpotlight = null;
        renderQuickCheckBatchBox();
        renderLiveOsmdOverlays(Number(state.liveViewPage) || 1);
        uiCtx.renderLivePreviewPage();
        uiCtx.updateScanningDOM();
      }, { onShow: showLiveSongAskBar });
      return;
    }
    const activeItem = uiCtx.getActiveQuickCheckItem();
    const answeredIds = getAnsweredQuickCheckIdSet();
    const effectiveGroup = (typeof sfGroupSimilarQuickChecks === 'function')
      ? sfGroupSimilarQuickChecks(state.quickCheckQueue || [], answeredIds, activeItem, {
          skipKinds: state.liveTupletPref ? ['tuplet'] : []
        })
      : null;

    if (!effectiveGroup) {
      if (state.liveTupletPref === 'keep' || state.liveTupletPref === 'flag') {
        const prefKey = `pref:${state.liveTupletPref}`;
        if (box.dataset.sfBatchKey === prefKey) return;
        box.dataset.sfBatchKey = prefKey;
        box.hidden = false;
        const prefLabel = state.liveTupletPref === 'keep' ? 'keeping all' : 'flagging all';
        const pillHtml = `<div class="sf-qc-batch-pill">
          <span>Tuplets: ${hEsc(prefLabel)}</span>
          <button type="button" class="sf-qc-batch-link" data-sf-batch-reset>Change</button>
        </div>`;
        box.innerHTML = pillHtml;
        box.querySelector('[data-sf-batch-reset]')?.addEventListener('click', () => {
          state.liveTupletPref = 'ask';
          updateQuickCheckLiveCounters();
        });
        return;
      }
      box.dataset.sfBatchKey = '';
      box.hidden = true;
      box.innerHTML = '';
      return;
    }

    const bKey = `${effectiveGroup.groupKey}:${effectiveGroup.count}`;
    if (box.dataset.sfBatchKey === bKey) return;
    box.dataset.sfBatchKey = bKey;
    box.hidden = false;

    const grpCount = Number(effectiveGroup.count) || 0;
    let title = '';
    let btns = '';
    if (effectiveGroup.kind === 'tuplet') {
      title = `This piece uses ${effectiveGroup.label} (${grpCount} clean bars found so far). Keep them all?`;
      btns = `
        <button type="button" class="sf-btn primary sf-qc-batch-btn" data-sf-batch-act="keep">Yes \u2014 keep all ${grpCount}</button>
        <button type="button" class="sf-btn sf-qc-batch-btn" data-sf-batch-act="flag">No \u2014 flag all ${grpCount}</button>
        <button type="button" class="sf-btn sf-qc-batch-btn" data-sf-batch-act="ask">Ask each bar</button>
      `;
    } else if (effectiveGroup.kind === 'split_measure') {
      title = `Found ${grpCount} split bars. Handle them all at once?`;
      btns = `
        <button type="button" class="sf-btn primary sf-qc-batch-btn" data-sf-batch-act="merge">Merge all ${grpCount}</button>
        <button type="button" class="sf-btn sf-qc-batch-btn" data-sf-batch-act="keep">Keep as 2 bars</button>
      `;
    } else if (effectiveGroup.kind === 'time_sig_change') {
      const meterStr = `${Number(effectiveGroup.beats) || 4}/${Number(effectiveGroup.beatType) || 4}`;
      title = `Found ${grpCount} bars that add up to ${meterStr}.`;
      btns = `
        <button type="button" class="sf-btn primary sf-qc-batch-btn" data-sf-batch-act="apply">Change all ${grpCount} to ${hEsc(meterStr)}</button>
        <button type="button" class="sf-btn sf-qc-batch-btn" data-sf-batch-act="flag">Flag all</button>
      `;
    } else {
      title = `Found ${grpCount} ${effectiveGroup.label}.`;
      btns = `
        <button type="button" class="sf-btn primary sf-qc-batch-btn" data-sf-batch-act="flag">Flag all ${grpCount}</button>
      `;
    }

    const batchHtml = `<div class="sf-qc-batch-text">${hEsc(title)}</div><div class="sf-qc-batch-acts">${btns}</div>`;
    box.innerHTML = batchHtml;
    box.querySelectorAll('[data-sf-batch-act]').forEach(btn => {
      btn.addEventListener('click', () => applyBatchQuickCheck(effectiveGroup, btn.dataset.sfBatchAct));
    });
  }

  function updateQuickCheckLiveCounters() {
    const body = host.querySelector('#sf-qc-body');
    if (!body) return;
    const queue = state.quickCheckQueue || [];
    const answeredIds = getAnsweredQuickCheckIdSet();
    const answeredCount = (state.quickCheckDecisions || []).length;
    const remainingCount = queue.filter(c => c && !answeredIds.has(c.id)).length;
    const item = uiCtx.getActiveQuickCheckItem();

    const prog = body.querySelector('.sf-qc-progress');
    if (prog && item) {
      prog.textContent = `${state.quickCheckIndex + 1} of ${queue.length} \u00b7 ${remainingCount} left`;
    }
    const prevBtn = body.querySelector('#sf-qc-prev');
    if (prevBtn) prevBtn.disabled = (state.quickCheckIndex || 0) <= 0;
    const nextBtn = body.querySelector('#sf-qc-next');
    if (nextBtn) nextBtn.disabled = (state.quickCheckIndex || 0) >= queue.length - 1;
    const countEl = body.querySelector('.sf-qc-count');
    if (countEl) {
      countEl.textContent = answeredCount > 0 ? `${answeredCount} check${answeredCount === 1 ? '' : 's'} saved for review.` : '';
      countEl.hidden = answeredCount <= 0;
    }
    renderQuickCheckBatchBox();
  }

  function advanceQuickCheck(decision) {
    uiCtx.stopLivePreview();
    state.qcOsmd = null;
    state.quickCheckRenderedKey = '';
    if (decision) {
      state.quickCheckDecisions = (state.quickCheckDecisions || []).filter(d => d.id !== decision.id);
      state.quickCheckDecisions.push(decision);
    }
    state.quickCheckIndex = findNextUnansweredQuickCheckIndex((state.quickCheckIndex || 0) + 1);
    const next = uiCtx.getActiveQuickCheckItem();
    if (next && state.liveFollowLatest) {
      state.liveViewPage = next.page;
      state.liveCropCacheKey = '';
    }
    uiCtx.updateScanningDOM();
  }

  function applyDirectQuickCheckTweak(item, kind, value) {
    if (!item) return;
    const working = uiCtx.getQuickCheckWorkingModel(item);
    if (!working) return;
    const targetMi = uiCtx.getQuickCheckTargetMeasure(item);
    const barCount = uiCtx.getQuickCheckMeasureCount(working);
    let staged = uiCtx.getQuickCheckStagedOps(item).slice();
    let preview = uiCtx.getQuickCheckPreviewMeasures(item).slice();
    let changed = false;

    if (kind === 'meter') {
      const [bStr, btStr] = String(value || '4/4').split('/');
      const beats = Number(bStr);
      const beatType = Number(btStr);
      if (beats > 0 && beatType > 0 && typeof sfSetMeasureTimeSig === 'function') {
        changed = !!sfSetMeasureTimeSig(working, targetMi, beats, beatType, { thisBarOnly: true });
        if (changed) {
          staged = staged.filter(o => !(o.op === 'set_meter' && o.localMeasureIndex === targetMi));
          staged.push({ op: 'set_meter', localMeasureIndex: targetMi, beats, beatType, thisBarOnly: true });
        }
      }
    } else if (kind === 'merge_prev' && targetMi > 0 && typeof sfMergeMeasures === 'function') {
      const firstMi = targetMi - 1;
      changed = !!sfMergeMeasures(working, firstMi)?.ok;
      if (changed) {
        staged.push({ op: 'merge_measures', localMeasureIndex: firstMi });
        state.quickCheckTargetMeasures[item.id] = firstMi;
        preview = [firstMi];
      }
    } else if (kind === 'merge_next' && targetMi + 1 < barCount && typeof sfMergeMeasures === 'function') {
      changed = !!sfMergeMeasures(working, targetMi)?.ok;
      if (changed) {
        staged.push({ op: 'merge_measures', localMeasureIndex: targetMi });
        preview = [targetMi];
      }
    } else if (kind === 'delete_bar' && barCount > 1 && typeof sfDeleteMeasure === 'function') {
      changed = !!sfDeleteMeasure(working, targetMi)?.ok;
      if (changed) {
        staged.push({ op: 'delete_measure', localMeasureIndex: targetMi });
        const nextMi = Math.min(targetMi, Math.max(0, barCount - 2));
        state.quickCheckTargetMeasures[item.id] = nextMi;
        preview = [nextMi];
      }
    } else if (kind === 'spoken') {
      const res = uiCtx.applySpokenOpToModel(working, targetMi);
      if (res && res.changed) {
        changed = true;
        staged = staged.filter(o => !(o.op === 'mark_spoken' && o.localMeasureIndex === targetMi));
        staged.push({ op: 'mark_spoken', localMeasureIndex: targetMi, spoken: res.spoken });
      }
    } else if (kind === 'repeat') {
      const mode = String(value || 'none');
      changed = uiCtx.applyRepeatOpToModel(working, targetMi, mode);
      if (changed) {
        staged = staged.filter(o => !(o.op === 'set_repeat' && o.localMeasureIndex === targetMi));
        staged.push({ op: 'set_repeat', localMeasureIndex: targetMi, repeatMode: mode });
      }
    }

    if (!changed) return;
    uiCtx.stopLivePreview();
    state.quickCheckStagedOps[item.id] = staged;
    state.quickCheckPreviewMeasures[item.id] = preview;
    state.quickCheckTweakRev[item.id] = (state.quickCheckTweakRev[item.id] || 0) + 1;
    state.quickCheckRenderedKey = '';
    uiCtx.updateQuickCheckCardDOM(true);
  }

  function undoDirectQuickCheckTweak(item) {
    if (!item) return;
    uiCtx.stopLivePreview();
    delete state.quickCheckWorkingModels[item.id];
    delete state.quickCheckStagedOps[item.id];
    delete state.quickCheckPreviewMeasures[item.id];
    delete state.quickCheckTargetMeasures[item.id];
    state.quickCheckTweakRev[item.id] = (state.quickCheckTweakRev[item.id] || 0) + 1;
    state.quickCheckRenderedKey = '';
    uiCtx.updateQuickCheckCardDOM(true);
  }

  function countModelNotes(pm) {
    if (!pm || !Array.isArray(pm.parts)) return 0;
    let total = 0;
    for (const p of pm.parts) {
      for (const m of (p?.measures || [])) {
        for (const e of (m?.entries || [])) {
          if (e && e.kind === 'note' && !e.isRest) total++;
        }
      }
    }
    return total;
  }

  function countModelWords(pm) {
    if (!pm || !Array.isArray(pm.parts)) return 0;
    let total = 0;
    for (const p of pm.parts) {
      for (const m of (p?.measures || [])) {
        for (const e of (m?.entries || [])) {
          if (e && e.kind === 'note' && !e.isRest && Array.isArray(e.lyrics)) {
            if (e.lyrics.some(l => l && l.text && String(l.text).trim())) total++;
          }
        }
      }
    }
    return total;
  }

  function formatKeySignatureLabel(fifths, mode) {
    const f = Number(fifths);
    if (!Number.isFinite(f)) return '';
    const majors = ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯'];
    const minors = ['A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯'];
    const idx = Math.max(0, Math.min(14, Math.round(f) + 7));
    if (String(mode || '').toLowerCase() === 'minor') return `${minors[idx]} minor`;
    return `${majors[idx]} major`;
  }

  function renderLiveOsmdOverlays(viewPage) {
    const osmdHost = host.querySelector('#sf-live-osmd');
    const ov = host.querySelector('#sf-live-osmd-ov');
    if (!osmdHost || !ov || !state.liveOsmd) return;
    const svg = osmdHost.querySelector('svg');
    if (!svg) { ov.innerHTML = ''; return; }
    const sr = svg.getBoundingClientRect();
    const or = ov.getBoundingClientRect();
    if (sr.width <= 0 || sr.height <= 0) return;
    const bx = sr.left - or.left;
    const by = sr.top - or.top;
    const svgWAttr = Number(svg.getAttribute('width')) || (svg.width && svg.width.baseVal ? svg.width.baseVal.value : 0) || sr.width;
    const svgHAttr = Number(svg.getAttribute('height')) || (svg.height && svg.height.baseVal ? svg.height.baseVal.value : 0) || sr.height;
    const fitX = svgWAttr > 0 ? sr.width / svgWAttr : 1;
    const fitY = svgHAttr > 0 ? sr.height / svgHAttr : 1;
    const U = 10 * (state.liveOsmd.zoom || 1);
    const UX = U * fitX;
    const UY = U * fitY;
    const ML = state.liveOsmd.GraphicSheet?.MeasureList || [];
    const ls = state.liveScan;
    const pFlags = ls?.pageFlags?.get(viewPage);
    const flagByMi = new Map((pFlags?.measures || []).map(m => [Number(m.measureIndex), m]));
    const pm = ls?.pageModels?.get(viewPage);
    const p0Measures = pm?.parts?.[0]?.measures || [];

    const html = [];
    for (let mi = 0; mi < ML.length; mi++) {
      const col = ML[mi];
      if (!Array.isArray(col) || !col.length) continue;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const gm of col) {
        const ps = gm?.PositionAndShape;
        if (!ps || !ps.AbsolutePosition) continue;
        const ax = ps.AbsolutePosition.x;
        const ay = ps.AbsolutePosition.y;
        const bl = ps.BorderLeft ?? 0;
        const br = ps.BorderRight ?? (ps.Size?.width || 0);
        const bt = ps.BorderTop ?? 0;
        const bb = ps.BorderBottom ?? (ps.Size?.height || 4);
        const x0 = (ax + bl) * UX;
        const y0 = (ay + Math.min(bt, -0.5)) * UY;
        const x1 = (ax + br) * UX;
        const y1 = (ay + Math.max(bb, 4.5)) * UY;
        if (x0 < minX) minX = x0;
        if (y0 < minY) minY = y0;
        if (x1 > maxX) maxX = x1;
        if (y1 > maxY) maxY = y1;
      }
      if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) continue;
      const left = bx + minX;
      const top = by + minY;
      const width = Math.max(12, maxX - minX);
      const height = Math.max(18, maxY - minY);
      const mNum = p0Measures[mi]?.number != null ? String(p0Measures[mi].number) : String(mi + 1);
      const fm = flagByMi.get(mi);
      const findings = (fm && Array.isArray(fm.findings)) ? fm.findings.filter(f => f && !f.advisory) : [];
      const autoDec = uiCtx.getLiveAutoFlagDecision(viewPage, mi);
      const isCleared = !!(autoDec && autoDec.verdict === 'confirmed');
      const hasFlag = findings.length > 0 && !isCleared;
      const isManual = uiCtx.isManualLiveFlagged(viewPage, mi) || !!(autoDec && autoDec.verdict === 'needs_fix');
      const isSpot = !!(state.liveSpotlight && state.liveSpotlight.page === viewPage && state.liveSpotlight.measureIndex === mi);
      const cls = [isManual ? 'sf-lo-bar user-flag' : (hasFlag ? 'sf-lo-bar warn' : 'sf-lo-bar'), isSpot ? 'is-spotlight' : ''].filter(Boolean).join(' ');
      const tip = isSpot ? `Bar ${mNum} (highlighted for question)` : `Bar ${mNum} — click to see what looks wrong`;
      html.push(`<button type="button" class="${cls}" data-sf-lo-page="${viewPage}" data-sf-lo-mi="${mi}" data-sf-lo-mnum="${hEsc(mNum)}" title="${hEsc(tip)}" aria-label="${hEsc(tip)}" style="left:${left.toFixed(1)}px;top:${top.toFixed(1)}px;width:${width.toFixed(1)}px;height:${height.toFixed(1)}px">${isSpot ? `<span class="sf-lo-spot-tag">Bar ${hEsc(mNum)}</span>` : ''}</button>`);
      const pop = state.liveBarPop;
      if (pop && pop.page === viewPage && pop.mi === mi) {
        html.push(liveBarPopHtml({ viewPage, mi, mNum, findings: hasFlag ? findings : [], notes: (fm?.findings || []).filter(f => f && f.advisory), isManual, left, top, width, height, boxW: or.width, boxH: or.height }));
      }
    }
    ov.innerHTML = html.join('');
  }

  function liveBarPopHtml(o) {
    const msgs = Array.from(new Set(o.findings.map(f => f.message || 'Something in this bar looks off.')));
    const shown = msgs.slice(0, 4);
    const more = msgs.length - shown.length;
    const body = shown.length
      ? `<ul class="sf-lo-pop-list">${shown.map(m => `<li>${hEsc(m)}</li>`).join('')}${more > 0 ? `<li>…and ${more} more</li>` : ''}</ul>
         <p class="sf-lo-pop-note">It stays flagged for the full editor.</p>`
      : (o.notes && o.notes.length
        ? `<ul class="sf-lo-pop-list">${Array.from(new Set(o.notes.map(f => f.message))).slice(0, 3).map(m => `<li>${hEsc(m)}</li>`).join('')}</ul>
           <p class="sf-lo-pop-note">Worth a look, but nothing needs fixing.</p>`
        : `<p class="sf-lo-pop-note">Nothing looked wrong in this bar.</p>`);
    const flagLabel = o.isManual ? 'Remove my flag' : 'Flag for the editor';
    const flagBtn = shown.length && !o.isManual ? '' :
      `<button type="button" class="sf-btn" data-sf-lo-pop-flag>${flagLabel}</button>`;
    const popW = 280;
    const left = Math.max(4, Math.min(o.left, o.boxW - popW - 4));
    const below = o.top + o.height + 6;
    const pos = below + 150 > o.boxH && o.top > 160
      ? `top:${(o.top - 6).toFixed(1)}px;transform:translateY(-100%)`
      : `top:${below.toFixed(1)}px`;
    return `<div class="sf-lo-pop" role="dialog" aria-label="Bar ${hEsc(o.mNum)}" data-sf-lo-page="${o.viewPage}" data-sf-lo-pop-mi="${o.mi}" data-sf-lo-mnum="${hEsc(o.mNum)}" style="left:${left.toFixed(1)}px;${pos};width:${popW}px">
      <div class="sf-lo-pop-head"><strong>Bar ${hEsc(o.mNum)}</strong><button type="button" class="sf-lo-pop-x" data-sf-lo-pop-close aria-label="Close">\u00d7</button></div>
      ${body}
      ${flagBtn}
    </div>`;
  }

  function animateLiveOsmdReveal(svg, animKey) {
    if (!svg) return;
    if (!state.liveOsmdAnimatedPages) state.liveOsmdAnimatedPages = new Set();
    if (state.liveOsmdAnimatedPages.has(animKey)) return;
    state.liveOsmdAnimatedPages.add(animKey);
    try {
      const show = (el, cls, delay) => {
        el.classList.add(cls);
        el.style.animationDelay = `${Math.round(delay)}ms`;
      };
      const staves = Array.from(svg.querySelectorAll('.staffline'));
      const width = svg.viewBox.baseVal?.width || svg.getBBox().width || 1;
      const step = Math.min(150, 1000 / Math.max(1, staves.length));
      const notesFrom = 380 + Math.min(300, staves.length * 45);
      staves.forEach((staff, i) => {
        show(staff, 'sf-osmd-stave-in', Math.min(300, i * 45));
        for (const el of staff.querySelectorAll('.vf-measure > :is(.vf-stavenote, .vf-beam, .vf-stem, .vf-ledgers), :scope > path')) {
          show(el, 'sf-osmd-note-in', notesFrom + i * step + 350 * Math.max(0, Math.min(1, el.getBBox().x / width)));
        }
      });
      for (const el of svg.querySelectorAll(':scope > .vf-text')) show(el, 'sf-osmd-note-in', notesFrom + 300);
      for (const el of svg.querySelectorAll(':scope > .vf-brace')) show(el, 'sf-osmd-stave-in', 0);
    } catch { }
  }

  async function renderLivePageOsmd(viewPage, pm) {
    const container = host.querySelector('#sf-live-osmd');
    if (!container || !pm || typeof sfExportMusicXml !== 'function') return;
    const key = `${state.jobId}:${viewPage}`;
    if (state.liveOsmdKey === key && container.querySelector('svg')) {
      renderLiveOsmdOverlays(viewPage);
      return;
    }
    const mySeq = (state.liveOsmdSeq = (state.liveOsmdSeq || 0) + 1);
    const superseded = () => state.destroyed || state.screen !== 'scanning' || mySeq !== state.liveOsmdSeq || !!uiCtx.getActiveQuickCheckItem();
    const xml = sfExportMusicXml(pm);
    if (!xml) return;
    try {
      if (typeof loadOnce === 'function') await loadOnce('vendor/osmd.min.js');
      if (superseded()) return;
      const liveContainer = host.querySelector('#sf-live-osmd');
      if (!liveContainer) return;
      const O = window.opensheetmusicdisplay;
      if (!O || !O.OpenSheetMusicDisplay) return;
      if (!state.liveOsmd || state.liveOsmd.container !== liveContainer) {
        liveContainer.innerHTML = '';
        state.liveOsmd = new O.OpenSheetMusicDisplay(liveContainer, {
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
        if (state.liveOsmd.EngravingRules) state.liveOsmd.EngravingRules.TupletNumberLimitConsecutiveRepetitions = false;
      }
      await state.liveOsmd.load(xml);
      spDropInventedRepeat(state.liveOsmd, xml);
      if (superseded()) return;
      state.liveOsmd.zoom = 0.62;
      state.liveOsmd.render();
      state.liveOsmdKey = key;
      animateLiveOsmdReveal(liveContainer.querySelector('svg'), key);
      renderLiveOsmdOverlays(viewPage);
    } catch {
      // Keep fallback silently if OSMD fails on a partial page
    }
  }

  return {
    getAnsweredQuickCheckIdSet,
    findNextUnansweredQuickCheckIndex,
    stepQuickCheck,
    applyBatchQuickCheck,
    setSongAnswer,
    getLiveUnresolvedQuestionCount,
    showLiveSongAskBar,
    renderQuickCheckBatchBox,
    updateQuickCheckLiveCounters,
    advanceQuickCheck,
    applyDirectQuickCheckTweak,
    undoDirectQuickCheckTweak,
    countModelNotes,
    countModelWords,
    formatKeySignatureLabel,
    renderLiveOsmdOverlays,
    liveBarPopHtml,
    animateLiveOsmdReveal,
    renderLivePageOsmd
  };
};
