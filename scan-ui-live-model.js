'use strict';
/* Rehearsal Scan & Fix — Live scan state helpers, partial-page progress,
   quick-check decision replay, and transition into the full review editor. */

window.sfCreateScanLiveModel = function sfCreateScanLiveModel(uiCtx) {
  const { host, state, winState, client, onChange, LIVE_SCAN_ASKS } = uiCtx;
  const { formatSpokenCuesWarning } = window.SF_UI_HELPERS;

  const QC_METERS = ['4/4', '3/4', '2/4', '6/8', '2/2', '3/8', '9/8', '12/8'];

  function addLiveActivity(entry) {
    if (!entry || !entry.id) return;
    const ls = state.liveScan;
    if (!ls) return;
    if (ls.activity.some(x => x.id === entry.id)) return;
    ls.activity.push(Object.assign({ ts: Date.now() }, entry));
    if (ls.activity.length > 60) {
      ls.activity = ls.activity.slice(ls.activity.length - 60);
    }
    if (!state.destroyed && state.screen === 'scanning') {
      uiCtx.updateScanningLogDOM();
    }
  }

  function getLivePdfPageNumber(scanPageNum) {
    const slicedLoaded = !!(state.slicedPdfLoadedJobId && state.slicedPdfLoadedJobId === state.jobId);
    if (!slicedLoaded && Array.isArray(state.selectedPages) && state.selectedPages.length > 0) {
      return state.selectedPages[scanPageNum - 1] || scanPageNum;
    }
    return scanPageNum;
  }

  function getLiveScanTotal() {
    const ls = state.liveScan;
    if (Array.isArray(state.selectedPages) && state.selectedPages.length > 0) {
      return state.selectedPages.length;
    }
    return Math.max(state.scanTotalPages || 0, ls?.totalPages || 0, state.pdfTotalPages || 0, 1);
  }

  function isSubsetPageScan() {
    return !!(
      Array.isArray(state.selectedPages)
      && state.selectedPages.length > 0
      && state.pdfTotalPages
      && state.selectedPages.length < state.pdfTotalPages
    );
  }

  function formatLivePagePos(scanPageNum, scanTotal) {
    const pdfPage = getLivePdfPageNumber(scanPageNum);
    if (isSubsetPageScan()) {
      return `page ${pdfPage} (${scanPageNum} of ${scanTotal})`;
    }
    return scanTotal > 1 ? `page ${pdfPage} of ${scanTotal}` : `page ${pdfPage}`;
  }

  function getActiveQuickCheckItem() {
    if (!LIVE_SCAN_ASKS) return null;
    const q = state.quickCheckQueue || [];
    if (!q.length) return null;
    const idx = state.quickCheckIndex || 0;
    if (idx < 0 || idx >= q.length) return null;
    return q[idx];
  }

  function getQuickCheckWorkingModel(item) {
    if (!item) return null;
    if (state.quickCheckWorkingModels[item.id]) return state.quickCheckWorkingModels[item.id];
    const orig = state.liveScan?.pageModels?.get(item.page);
    if (!orig) return null;
    const clone = sfCloneModel(orig);
    state.quickCheckWorkingModels[item.id] = clone;
    return clone;
  }

  function getQuickCheckPreviewMeasures(item) {
    if (!item) return [];
    const custom = state.quickCheckPreviewMeasures[item.id];
    if (Array.isArray(custom) && custom.length) return custom.slice();
    if (Array.isArray(item.previewMeasures) && item.previewMeasures.length) return item.previewMeasures.slice();
    return [item.localMeasureIndex || 0];
  }

  function getQuickCheckTargetMeasure(item) {
    if (!item) return 0;
    const custom = state.quickCheckTargetMeasures[item.id];
    if (typeof custom === 'number' && Number.isInteger(custom) && custom >= 0) return custom;
    return Number(item.localMeasureIndex) || 0;
  }

  function getQuickCheckStagedOps(item) {
    if (!item) return [];
    const list = state.quickCheckStagedOps[item.id];
    return Array.isArray(list) ? list : [];
  }

  function getQuickCheckMeasureCount(model) {
    if (!model || !Array.isArray(model.parts)) return 0;
    return Math.max(0, ...model.parts.map(p => (p && Array.isArray(p.measures) ? p.measures.length : 0)));
  }

  function computeUnionMeasureBox(pageMeta, measureIndices) {
    if (!pageMeta || !Array.isArray(pageMeta.measureBoxes) || !pageMeta.measureBoxes.length) return null;
    const wanted = new Set((measureIndices || []).map(n => Number(n)).filter(n => Number.isInteger(n) && n >= 0));
    if (!wanted.size) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of pageMeta.measureBoxes) {
      if (!b || !wanted.has(Number(b.measureIndex))) continue;
      const bx = Number(b.x), by = Number(b.y), bw = Number(b.w), bh = Number(b.h);
      if (!isFinite(bx) || !isFinite(by) || !isFinite(bw) || !isFinite(bh) || bw <= 0 || bh <= 0) continue;
      x0 = Math.min(x0, bx);
      y0 = Math.min(y0, by);
      x1 = Math.max(x1, bx + bw);
      y1 = Math.max(y1, by + bh);
    }
    if (!isFinite(x0) || !isFinite(y0) || x1 <= x0 || y1 <= y0) return null;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  function getActiveBoxOnPage(pageNum) {
    const item = getActiveQuickCheckItem();
    if (!item || Number(item.page) !== Number(pageNum)) return null;
    const pageMeta = state.liveScan?.pageMetas?.get(pageNum);
    if (!pageMeta) return null;
    const preview = Array.isArray(item.previewMeasures) && item.previewMeasures.length
      ? item.previewMeasures
      : [Number(item.localMeasureIndex) || 0];
    return computeUnionMeasureBox(pageMeta, preview);
  }

  function getBarLabelForItem(item) {
    if (!item) return '';
    const pm = Array.isArray(item.previewMeasures) && item.previewMeasures.length
      ? item.previewMeasures
      : [Number(item.localMeasureIndex) || 0];
    const pageModel = state.liveScan?.pageModels?.get(item.page);
    const numFor = (mi) => {
      const m = pageModel?.parts?.[0]?.measures?.[mi];
      return (m && m.number != null) ? String(m.number) : String(mi + 1);
    };
    if (pm.length >= 2) {
      return `Bars ${numFor(pm[0])}\u2013${numFor(pm[pm.length - 1])}`;
    }
    return `Bar ${item.measureNumber || numFor(pm[0])}`;
  }

  function buildGlobalMeasureBoxesFromPartialPages(partialPages) {
    const out = [];
    const sorted = (Array.isArray(partialPages) ? partialPages.slice() : [])
      .sort((a, b) => (Number(a && a.page) || 0) - (Number(b && b.page) || 0));
    let running = 0;
    for (const pMeta of sorted) {
      if (!pMeta) continue;
      const pNum = Number(pMeta.page) || 1;
      const pdfPage = getLivePdfPageNumber(pNum);
      const count = Math.max(0, Number(pMeta.measureCount) || 0);
      for (let i = 0; i < count; i++) out[running + i] = { page: pdfPage };
      const boxes = Array.isArray(pMeta.measureBoxes) ? pMeta.measureBoxes : [];
      for (const b of boxes) {
        if (!b || typeof b.measureIndex !== 'number') continue;
        out[running + b.measureIndex] = {
          page: pdfPage,
          x: b.x,
          y: b.y,
          w: b.w,
          h: b.h
        };
      }
      running += count;
    }
    return out;
  }

  function countBars(model) {
    return Math.max(0, ...(model?.parts || []).map(p => p.measures.length));
  }

  function shiftMeasureBoxArray(boxes, kind, index) {
    if (!Array.isArray(boxes) || !boxes.length) return boxes;
    const union = (a, b) => {
      const x0 = Math.min(a.x, b.x);
      const y0 = Math.min(a.y, b.y);
      const x1 = Math.max(a.x + a.w, b.x + b.w);
      const y1 = Math.max(a.y + a.h, b.y + b.h);
      return {
        page: a.page,
        x: x0,
        y: y0,
        w: Math.max(0.02, Math.min(1 - x0, x1 - x0)),
        h: Math.max(0.02, Math.min(1 - y0, y1 - y0))
      };
    };
    if (kind === 'delete') {
      if (index >= 0 && index < boxes.length) boxes.splice(index, 1);
    } else if (kind === 'merge') {
      const removed = index + 1;
      if (removed >= 0 && removed < boxes.length) {
        const a = boxes[index];
        const b = boxes[removed];
        if (a && b && a.page === b.page) {
          if (!Number.isFinite(a.x)) boxes[index] = b;
          else if (Number.isFinite(b.x)) boxes[index] = union(a, b);
        }
        boxes.splice(removed, 1);
      }
    } else if (kind === 'insert') {
      const refPage = boxes[index]?.page || boxes[index + 1]?.page || 1;
      boxes.splice(Math.max(0, Math.min(boxes.length, index + 1)), 0, { page: refPage });
    }
    return boxes;
  }

  function isLikelyVocalPart(part, totalParts) {
    if (!part) return false;
    if (totalParts === 1) return true;
    if (typeof sfDetectChoirPart === 'function') {
      const d = sfDetectChoirPart(part.name || '');
      if (d) return true;
    }
    const name = String(part.name || '').toLowerCase();
    if (/piano|accompan|organ|harp|keys|keyboard|guitar|bass|strings/.test(name)) return false;
    if ((part.staves || 1) > 1) return false;
    const clef = part.measures?.[0]?.clefs?.[0]?.sign || 'G';
    return clef === 'G' || clef === 'C' || /soprano|alto|tenor|voice|vocal|choir|melody|lead|solo/.test(name);
  }

  function applySpokenOpToModel(model, mi, forceSpoken) {
    if (!model || !Array.isArray(model.parts)) return false;
    const totalParts = model.parts.length;
    const targetParts = model.parts.filter(p => isLikelyVocalPart(p, totalParts));
    const useParts = targetParts.length ? targetParts : [model.parts[0]];
    const notes = [];
    for (const part of useParts) {
      const m = part?.measures?.[mi];
      if (!m || !Array.isArray(m.entries)) continue;
      for (const e of m.entries) {
        if (e && e.kind === 'note' && !e.isRest && !e.isGrace) notes.push(e);
      }
    }
    if (!notes.length) return false;
    const nextSpoken = (forceSpoken === true || forceSpoken === false)
      ? forceSpoken
      : notes.some(n => !n.spoken);
    for (const n of notes) {
      if (!!n.spoken !== nextSpoken) {
        if (typeof sfToggleSpoken === 'function') {
          sfToggleSpoken(model, n.id);
        } else {
          n.spoken = nextSpoken;
          n.notehead = nextSpoken ? 'x' : null;
        }
      }
    }
    return { changed: true, spoken: nextSpoken };
  }

  function applyRepeatOpToModel(model, mi, repeatMode) {
    if (!model || typeof sfSetMeasureRepeat !== 'function') return false;
    if (repeatMode === 'fwd') return !!sfSetMeasureRepeat(model, mi, { fwd: true, back: 0 })?.ok;
    if (repeatMode === 'back2') return !!sfSetMeasureRepeat(model, mi, { back: 2 })?.ok;
    if (repeatMode === 'back4') return !!sfSetMeasureRepeat(model, mi, { back: 4 })?.ok;
    return !!sfSetMeasureRepeat(model, mi, { fwd: false, back: 0 })?.ok;
  }

  function getCurrentRepeatMode(model, mi) {
    const m0 = model?.parts?.[0]?.measures?.[mi];
    const rep = m0?.repeats;
    if (!rep) return 'none';
    if (rep.back >= 4) return 'back4';
    if (rep.back >= 2) return 'back2';
    if (rep.fwd) return 'fwd';
    return 'none';
  }

  function isBarAllSpoken(model, mi) {
    if (!model || !Array.isArray(model.parts)) return false;
    const totalParts = model.parts.length;
    const targetParts = model.parts.filter(p => isLikelyVocalPart(p, totalParts));
    const useParts = targetParts.length ? targetParts : [model.parts[0]];
    let count = 0;
    for (const part of useParts) {
      const m = part?.measures?.[mi];
      if (!m || !Array.isArray(m.entries)) continue;
      for (const e of m.entries) {
        if (e && e.kind === 'note' && !e.isRest && !e.isGrace) {
          count++;
          if (!e.spoken) return false;
        }
      }
    }
    return count > 0;
  }

  function applySingleFixOp(model, op, mi) {
    if (!model || !op) return false;
    if (op.op === 'set_meter' && typeof sfSetMeasureTimeSig === 'function') {
      return !!sfSetMeasureTimeSig(model, mi, op.beats, op.beatType, { thisBarOnly: op.thisBarOnly !== false });
    }
    if (op.op === 'mark_spoken') {
      return !!applySpokenOpToModel(model, mi, op.spoken)?.changed;
    }
    if (op.op === 'set_repeat') {
      return applyRepeatOpToModel(model, mi, op.repeatMode || 'none');
    }
    if (op.op === 'merge_measures' && typeof sfMergeMeasures === 'function') {
      return !!sfMergeMeasures(model, mi)?.ok;
    }
    if (op.op === 'delete_measure' && typeof sfDeleteMeasure === 'function') {
      return !!sfDeleteMeasure(model, mi)?.ok;
    }
    return false;
  }

  function handlePartialPagesProgress(job, jobId, signal, effectiveHints, effectiveMode) {
    const ls = state.liveScan;
    if (!ls || ls.jobId !== jobId) return;
    const list = Array.isArray(job?.partialPages) ? job.partialPages : [];
    for (const pageMeta of list) {
      const pNum = Number(pageMeta?.page);
      if (!Number.isFinite(pNum) || pNum < 1) continue;
      ls.pageMetas.set(pNum, pageMeta);
      if (ls.fetchedPages.has(pNum)) continue;
      ls.fetchedPages.add(pNum);
      if (!client || typeof client.fetchPartialPageXml !== 'function') continue;
      ls.inFlightFetches.add(pNum);
      const fetchPromise = (async () => {
        try {
          const res = await client.fetchPartialPageXml(jobId, pNum, signal);
          if (!res || !res.ok || !res.xml) {
            if (!signal?.aborted && !state.destroyed && state.jobId === jobId && state.liveScan === ls) {
              ls.fetchedPages.delete(pNum);
            }
            return;
          }
          if (state.destroyed || signal?.aborted || state.jobId !== jobId || state.liveScan !== ls) return;
          const hints = pNum === 1 ? effectiveHints : { ...effectiveHints, pickupMode: 'auto' };
          const pm = sfParseMusicXml(res.xml, hints ? { hints } : undefined);
          if (typeof sfFilterScoreByMode === 'function' && effectiveMode && effectiveMode !== 'full') {
            sfFilterScoreByMode(pm, effectiveMode);
          }
          const inst = (state.instrument === 'auto' || state.instrument === 'choir')
            ? sfDetectInstrument(pm.parts?.[0]?.name || '')
            : state.instrument;
          const flags = typeof sfAnalyzeFlags === 'function'
            ? sfAnalyzeFlags(pm, { instrument: inst })
            : { measures: [] };
          ls.pageModels.set(pNum, pm);
          ls.pageFlags.set(pNum, flags);
          ls.loadedPages.add(pNum);
          if (!ls.pageReadyAt.has(pNum)) ls.pageReadyAt.set(pNum, Date.now());

          const queuedCards = [];
          if (typeof sfBuildPageQuickChecks === 'function') {
            const built = sfBuildPageQuickChecks(pm, flags, Object.assign({}, pageMeta, { hints: state.scanHints })) || [];
            for (const card of built) {
              if (!card || !card.id || state.quickCheckSeenIds.has(card.id)) continue;
              state.quickCheckSeenIds.add(card.id);
              if (card.rule === 'tuplet' && (state.liveTupletPref === 'keep' || state.liveTupletPref === 'flag')) {
                const cardFindings = (flags?.measures?.[card.localMeasureIndex]?.findings || []).filter(f => f && !f.advisory);
                const hasBlockingFlag = cardFindings.some(f => f.rule === 'duration_mismatch' || f.severity === 'high');
                if (!(state.liveTupletPref === 'keep' && hasBlockingFlag)) {
                  state.quickCheckDecisions = (state.quickCheckDecisions || []).filter(d => d.id !== card.id);
                  state.quickCheckDecisions.push({
                    id: card.id,
                    page: card.page,
                    localMeasureIndex: card.localMeasureIndex,
                    rule: card.rule,
                    autoAccepted: true,
                    verdict: state.liveTupletPref === 'keep' ? 'confirmed' : 'needs_fix',
                    question: card.question,
                    actionLabel: 'Piece preference',
                    fixOp: null
                  });
                  addLiveActivity({
                    id: `qc-auto-${card.id}`,
                    kind: 'done',
                    text: `Page ${card.page}, bar ${card.measureNumber}: ${state.liveTupletPref === 'keep' ? 'Kept tuplets' : 'Flagged tuplets'} (piece setting)`
                  });
                  continue;
                }
              }
              state.quickCheckQueue.push(card);
              queuedCards.push(card);
            }
          }

          if (typeof sfSummarizePageForFeed === 'function') {
            const feed = sfSummarizePageForFeed(pm, flags, pageMeta);
            addLiveActivity({
              id: `p${pNum}-summary`,
              kind: 'done',
              text: feed.summaryText
            });
            feed.autoFixNotes.forEach((note, idx) => {
              addLiveActivity({
                id: `p${pNum}-fix-${idx}`,
                kind: 'fix',
                text: note
              });
            });
          }

          queuedCards.forEach((card) => {
            addLiveActivity({
              id: `qc-log-${card.id}`,
              kind: 'unsure',
              text: card.question,
              qcId: card.id,
              page: card.page,
              localMeasureIndex: card.localMeasureIndex
            });
          });

          if (state.liveFollowLatest) {
            const active = getActiveQuickCheckItem();
            if (active) state.liveViewPage = active.page;
            else if (Number(state.liveViewPage) === pNum || !ls.loadedPages.has(Number(state.liveViewPage))) {
              state.liveViewPage = pNum;
            }
          }
          if (!state.destroyed && state.screen === 'scanning') {
            uiCtx.updateScanningDOM();
          }
        } catch {
          if (!signal?.aborted && !state.destroyed && state.jobId === jobId && state.liveScan === ls) {
            ls.fetchedPages.delete(pNum);
          }
        } finally {
          ls.inFlightFetches.delete(pNum);
          ls.inFlightPromises.delete(fetchPromise);
        }
      })();
      ls.inFlightPromises.add(fetchPromise);
    }
  }

  function applyDecisionsAndShiftBoxes(baseModel, decisions, partialPages, rawXml) {
    const totalMeasures = getQuickCheckMeasureCount(baseModel);
    const mapped = (typeof sfMapPartialDecisionsToGlobal === 'function' && Array.isArray(decisions) && decisions.length)
      ? sfMapPartialDecisionsToGlobal(decisions, partialPages, totalMeasures)
      : [];

    const boxes = buildGlobalMeasureBoxesFromPartialPages(partialPages);
    if (rawXml && typeof sfExtractMeasureBoxes === 'function') {
      const extracted = sfExtractMeasureBoxes(rawXml);
      if (Array.isArray(extracted)) {
        for (let i = 0; i < extracted.length; i++) {
          if (!boxes[i] && extracted[i]) boxes[i] = extracted[i];
        }
      }
    }

    if (!mapped.length) {
      return { working: baseModel, boxes, appliedCount: 0, confirmedIndices: [], confirmedDecisions: [], flaggedItems: [], changedAny: false };
    }

    const working = sfCloneModel(baseModel);
    const seenStruct = new Set();

    const remapThroughApplied = (gi, appliedOps) => {
      let cur = gi;
      for (const op of appliedOps) {
        if (op.op === 'delete_measure') {
          if (cur === op.globalMeasureIndex) return -1;
          if (cur > op.globalMeasureIndex) cur -= 1;
        } else if (op.op === 'merge_measures') {
          if (cur === op.globalMeasureIndex + 1) cur = op.globalMeasureIndex;
          else if (cur > op.globalMeasureIndex + 1) cur -= 1;
        }
      }
      return cur;
    };

    let appliedCount = 0;
    const appliedStruct = [];
    for (const d of mapped) {
      if (d.verdict !== 'apply_fix') continue;
      const ops = [];
      if (d.fixOp) ops.push(d.fixOp);
      if (Array.isArray(d.fixOps)) ops.push(...d.fixOps);
      const appliedBeforeDecision = appliedStruct.slice();
      const decisionStructKeys = [];
      for (const op of ops) {
        if (!op || !op.op) continue;
        const origGi = Number(op.globalMeasureIndex);
        if (!Number.isInteger(origGi) || origGi < 0 || origGi >= totalMeasures) continue;
        const isStruct = op.op === 'merge_measures' || op.op === 'delete_measure';
        if (isStruct) {
          const key = op.op + ':' + origGi;
          if (seenStruct.has(key)) continue;
          decisionStructKeys.push(key);
        }
        const gi = remapThroughApplied(origGi, appliedBeforeDecision);
        if (gi < 0) continue;
        if (applySingleFixOp(working, op, gi)) {
          appliedCount++;
          if (isStruct) {
            appliedStruct.push(Object.assign({}, op, { globalMeasureIndex: gi }));
            shiftMeasureBoxArray(boxes, op.op === 'merge_measures' ? 'merge' : 'delete', gi);
          }
        }
      }
      for (const key of decisionStructKeys) seenStruct.add(key);
    }

    const remapIndex = (gi) => remapThroughApplied(gi, appliedStruct);

    const confirmedIndices = [];
    const confirmedDecisions = [];
    const flaggedItems = [];
    for (const d of mapped) {
      const nextMi = remapIndex(d.globalMeasureIndex);
      if (nextMi < 0) continue;
      if (d.verdict === 'confirmed') {
        confirmedIndices.push(nextMi);
        confirmedDecisions.push({
          measureIndex: nextMi,
          verdict: 'confirmed',
          rule: d.rule || '',
          autoAccepted: !!d.autoAccepted
        });
      } else if (d.verdict === 'needs_fix') {
        flaggedItems.push({ measureIndex: nextMi, reason: d.question || 'Flagged during scan' });
      }
    }

    return {
      working,
      boxes,
      appliedCount,
      confirmedIndices,
      confirmedDecisions,
      flaggedItems,
      changedAny: appliedCount > 0
    };
  }

  function readJobScore(job, fallbackHints) {
    const hints = job.hints || fallbackHints;
    state.lastJobHints = hints || null;
    if (job.correctedMusicxml) return sfParseMusicXml(job.correctedMusicxml, { finished: true });
    const model = sfParseMusicXml(job.rawMusicxml, hints ? { hints } : undefined);
    const mode = job.scanMode || state.scanMode || 'full';
    if (typeof sfFilterScoreByMode === 'function' && mode !== 'full') sfFilterScoreByMode(model, mode);
    return model;
  }

  function lineIssueFor(job, model) {
    const issue = sfFinishedLineIssue(job, model);
    const sliced = state.slicedPdfLoadedJobId === job.jobId;
    if (!issue) return null;
    const at = (state.selectedPages || []).indexOf(issue.page);
    if (job.lineCheck) return sliced && at >= 0 ? { ...issue, page: at + 1 } : issue;
    return { ...issue, page: getLivePdfPageNumber(issue.page) };
  }

  async function answerLineIssue(issue, role) {
    const before = state.lastJobHints || state.scanHints;
    const hints = sfAnswerLineIssue(before, issue, role);
    if (state.relining || !client || !state.jobId) return;
    if (state.history?.canUndo() && !confirm('Put the pages together again with every staff? This starts over from the scan, so the changes you made to this score are lost.')) return;
    state.relining = true;
    const jobId = state.jobId;
    toast('Putting the staves together again…');
    const job = await client.relines(jobId, hints);
    state.relining = false;
    if (state.destroyed || state.jobId !== jobId || state.screen !== 'review') return;
    if (!job?.ok) { toast(job?.error || 'Could not put the staves back. Your score is unchanged.'); return; }
    uiCtx.stopPlayback();
    if (JSON.stringify(sfNormalizeScanHints(before)) === JSON.stringify(hints)) uiCtx.setSongAnswer('lines', 'skip');
    state.dirty = false;
    await uiCtx.finishRestoredJob({ ...job, correctedMusicxml: null });
  }

  async function enterReviewWithLiveDecisions(job, effectiveHints) {
    uiCtx.stopLivePreview();
    uiCtx.cancelLiveRenderTask();
    state.qcOsmd = null;
    const lineHints = state.liveScan?.lineHints;
    if (lineHints && !job.correctedMusicxml) {
      const relined = await client.relines(job.jobId, lineHints);
      if (state.destroyed || state.jobId !== job.jobId) return;
      if (relined?.ok) job = relined;
      else toast('Your answer about the extra staff could not be used. You can answer again in the editor.');
    }

    const xml = job.correctedMusicxml || job.rawMusicxml;
    if (!xml) {
      uiCtx.resetLiveScanState();
      uiCtx.showErrorScreen('No music detected', 'The reader did not find usable notation on the selected pages.', 'scan');
      return;
    }

    const savedDecisions = (state.quickCheckDecisions || []).slice();
    const savedPartialPages = (Array.isArray(job.partialPages) && job.partialPages.length)
      ? job.partialPages
      : Array.from(state.liveScan?.pageMetas?.values() || []);

    try {
      await uiCtx.reloadSlicedPdfPreview(job.jobId);
      const baseModel = readJobScore(job, effectiveHints);

      const rawXml = job.rawMusicxml || xml;
      const applied = applyDecisionsAndShiftBoxes(baseModel, savedDecisions, savedPartialPages, rawXml);
      const preBoxes = buildGlobalMeasureBoxesFromPartialPages(savedPartialPages);
      if (rawXml && typeof sfExtractMeasureBoxes === 'function') {
        const extracted = sfExtractMeasureBoxes(rawXml);
        if (Array.isArray(extracted)) {
          for (let i = 0; i < extracted.length; i++) {
            if (!preBoxes[i] && extracted[i]) preBoxes[i] = extracted[i];
          }
        }
      }

      const banner = job.cacheHit ? 'Instant match — loaded previously verified scan.' : '';
      const warnParts = [];
      if (job.warning) warnParts.push(job.warning);
      else if (Array.isArray(job.skippedPages) && job.skippedPages.length) warnParts.push(`Skipped unreadable page(s): ${job.skippedPages.join(', ')}`);
      const cueWarn = formatSpokenCuesWarning(job.detectedSpokenCues);
      if (cueWarn) warnParts.push(cueWarn);

      uiCtx.resetLiveScanState();
      uiCtx.enterReview(applied.working, banner, warnParts.join(' '), job.correctedMusicxml ? null : job.pdfTextMeta, {
        alternateRuns: job.alternateRuns,
        pdfMeasureBoxes: applied.boxes,
        partialPages: savedPartialPages,
        skippedPages: job.skippedPages,
        lineQuestions: job.lineQuestions,
        lineIssue: lineIssueFor(job, baseModel)
      });

      let confirmedCount = 0;
      let heldBackCount = 0;
      if (state.saveGate) {
        const canConfirmFn = (typeof sfCanLiveDecisionConfirmMeasure === 'function')
          ? sfCanLiveDecisionConfirmMeasure
          : (d, mf) => {
              if (!d || d.verdict !== 'confirmed') return false;
              const fl = ((mf && mf.findings) || []).filter(f => f && !f.advisory);
              if (!fl.length) return true;
              if (d.autoAccepted || d.rule === 'tuplet') return false;
              if (fl.some(f => f.rule === 'duration_mismatch') && d.rule !== 'duration_mismatch') return false;
              return true;
            };
        for (const cd of (applied.confirmedDecisions || [])) {
          const mFlag = state.flagReport?.measures?.[cd.measureIndex];
          if (canConfirmFn(cd, mFlag)) {
            state.saveGate.confirmMeasure(cd.measureIndex);
            confirmedCount++;
          } else {
            heldBackCount++;
          }
        }
        for (const fl of applied.flaggedItems) {
          state.saveGate.flagForReview(fl.measureIndex, fl.reason);
        }
      }

      if (applied.changedAny && typeof SfHistory === 'function') {
        const hist = new SfHistory(baseModel, 100);
        const preGate = new SfSaveGate(sfAnalyzeFlags(baseModel, {
          instrument: (state.instrument === 'auto' || state.instrument === 'choir')
            ? sfDetectInstrument(baseModel.parts?.[0]?.name || '')
            : state.instrument
        }));
        if (hist._stack && hist._stack[0]) {
          hist._stack[0]._uiSnap = {
            saveGateRecords: uiCtx.cloneSaveGateRecords(preGate),
            loadedPages: [],
            pendingPages: [],
            pageRanges: [],
            pdfMeasureBoxes: JSON.parse(JSON.stringify(preBoxes || []))
          };
        }
        hist.push(
          `Applied ${applied.appliedCount} quick fix${applied.appliedCount === 1 ? '' : 'es'} during scan`,
          applied.working
        );
        state.history = hist;
        uiCtx.saveCurrentHistoryUiSnapshot();
      } else {
        uiCtx.saveCurrentHistoryUiSnapshot();
      }

      uiCtx.updateTopBarState();
      uiCtx.renderFlagStrip();
      uiCtx.updateMeasureOverlays();
      uiCtx.renderOriginalPane();
      uiCtx.pollAlternateRunsInBackground(job);

      const summaryParts = [];
      if (applied.appliedCount > 0) summaryParts.push(`Applied ${applied.appliedCount} quick fix${applied.appliedCount === 1 ? '' : 'es'}`);
      if (confirmedCount > 0) summaryParts.push(`${confirmedCount} bar${confirmedCount === 1 ? '' : 's'} checked`);
      if (applied.flaggedItems.length > 0) summaryParts.push(`${applied.flaggedItems.length} flagged to review`);
      if (heldBackCount > 0) summaryParts.push(`${heldBackCount} bar${heldBackCount === 1 ? '' : 's'} with missing beats or errors kept flagged`);
      if (summaryParts.length) toast(summaryParts.join(' · '));
    } catch (err) {
      uiCtx.resetLiveScanState();
      uiCtx.showErrorScreen('Could not open the digital score', err?.message || 'Try scanning a single clear page.', 'scan');
    }
  }

  return {
    QC_METERS,
    addLiveActivity,
    getLivePdfPageNumber,
    getLiveScanTotal,
    isSubsetPageScan,
    formatLivePagePos,
    getActiveQuickCheckItem,
    getQuickCheckWorkingModel,
    getQuickCheckPreviewMeasures,
    getQuickCheckTargetMeasure,
    getQuickCheckStagedOps,
    getQuickCheckMeasureCount,
    computeUnionMeasureBox,
    getActiveBoxOnPage,
    getBarLabelForItem,
    buildGlobalMeasureBoxesFromPartialPages,
    countBars,
    shiftMeasureBoxArray,
    isLikelyVocalPart,
    applySpokenOpToModel,
    applyRepeatOpToModel,
    getCurrentRepeatMode,
    isBarAllSpoken,
    applySingleFixOp,
    handlePartialPagesProgress,
    applyDecisionsAndShiftBoxes,
    readJobScore,
    lineIssueFor,
    answerLineIssue,
    enterReviewWithLiveDecisions
  };
};
