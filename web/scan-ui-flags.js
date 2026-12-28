'use strict';
/* Rehearsal Scan & Fix — Flag strip, save-gate confirmation UI,
   AI measure verification patches, and live fix preview card. */

window.sfCreateScanFlags = function sfCreateScanFlags(uiCtx) {
  const { host, state, client } = uiCtx;
  const { hEsc } = window.SF_UI_HELPERS;

  function applyOctaveDownPart(partIndex, label = 'Shift Tenor down an octave') {
    if (!state.model) return false;
    const working = sfCloneModel(state.model);
    const part = working.parts?.[partIndex];
    if (!part) return false;
    let changed = false;
    for (const m of part.measures || []) {
      for (const e of m.entries || []) {
        if (e.kind === 'note' && !e.isRest && !e.spoken && e.step && isFinite(e.octave)) {
          const res = sfEditPitchOctave(working, e.id, -1);
          if (res?.changed) changed = true;
        }
      }
    }
    if (!changed) return false;
    uiCtx.commitModelChange(label, working, state.activeMeasure, state.selectedNoteId, false);
    return true;
  }

  function parseAiNoteHint(hint) {
    if (!hint || typeof hint !== 'string') return null;
    const m = hint.trim().match(/^([A-Ga-g])([#b♯♭]{0,2})(\d)?/);
    if (!m) return null;
    const step = m[1].toUpperCase();
    const accRaw = m[2] || '';
    const alter = (accRaw === '#' || accRaw === '♯') ? 1
      : (accRaw === '##' ? 2
        : ((accRaw === 'b' || accRaw === '♭') ? -1
          : ((accRaw === 'bb' || accRaw === '♭♭') ? -2 : null)));
    const octave = m[3] != null ? Number(m[3]) : null;
    return { step, alter, octave };
  }

  function aiNoteMatchesHint(entry, hint, exact) {
    if (!hint) return true;
    if (entry.step !== hint.step) return false;
    if (!exact) return true;
    if (hint.octave != null && entry.octave !== hint.octave) return false;
    if (hint.alter != null && (entry.alter || 0) !== hint.alter) return false;
    return true;
  }

  function aiPatchLabel(patch) {
    const hint = patch?.noteHint ? ` (${patch.noteHint})` : '';
    if (patch?.op === 'add_dot') return `Add dot${hint}`;
    if (patch?.op === 'remove_dot') return `Remove dot${hint}`;
    if (patch?.op === 'remove_phantom_chord') return `Remove extra chord${hint}`;
    if (patch?.op === 'octave_down_part') return 'Shift part down an octave';
    return patch?.reason || 'Apply fix';
  }

  function applyAiPatch(patch) {
    if (!patch || !state.model) return false;
    const op = patch.op;
    const pi = Math.max(0, Number(patch.partIndex) || 0);
    const mi = patch.measureIndex != null ? Number(patch.measureIndex) : state.activeMeasure;
    if (op === 'octave_down_part') {
      return applyOctaveDownPart(pi, 'AI fix: shift part down an octave');
    }

    const working = sfCloneModel(state.model);
    const part = working.parts?.[pi];
    const measure = part?.measures?.[mi];
    if (!measure) return false;
    const hint = parseAiNoteHint(patch.noteHint);
    const entries = measure.entries || [];

    if (op === 'add_dot' || op === 'remove_dot') {
      const wantDotted = op === 'add_dot';
      const eligible = entries.filter(e =>
        (e.kind === 'note' || e.kind === 'rest') && !e.isGrace &&
        (wantDotted ? !(e.dots > 0) : (e.dots || 0) > 0)
      );
      const pitched = eligible.filter(e => e.kind === 'note' && !e.isRest);
      const target = pitched.find(e => aiNoteMatchesHint(e, hint, true))
        || pitched.find(e => aiNoteMatchesHint(e, hint, false))
        || pitched[0]
        || eligible[0];
      if (!target) return false;
      const res = sfToggleDot(working, target.id);
      if (!res?.ok || !res?.changed) return false;
      uiCtx.commitModelChange(wantDotted ? 'AI fix: add dot' : 'AI fix: remove dot', working, mi, target.id, false);
      return true;
    }

    if (op === 'remove_phantom_chord') {
      const chordNotes = entries.filter(e => e.kind === 'note' && !e.isRest && e.isChord);
      let target = chordNotes.find(e => aiNoteMatchesHint(e, hint, true))
        || chordNotes.find(e => aiNoteMatchesHint(e, hint, false));
      if (!target && hint) {
        target = entries.find((e, idx) =>
          e.kind === 'note' && !e.isRest && aiNoteMatchesHint(e, hint, true) && sfCollectChordGroup(measure, idx).length > 1
        ) || entries.find((e, idx) =>
          e.kind === 'note' && !e.isRest && aiNoteMatchesHint(e, hint, false) && sfCollectChordGroup(measure, idx).length > 1
        );
      }
      if (!target) target = chordNotes[0];
      if (!target) return false;
      const res = sfDeleteOrMakeRest(working, target.id, 'delete');
      if (!res?.ok || !res?.changed) return false;
      uiCtx.commitModelChange('AI fix: remove phantom chord', working, mi, undefined, false);
      return true;
    }

    return false;
  }

  function clearFixPreview() {
    const had = !!state.fixPreview;
    state.fixPreview = null;
    state.fixPreviewOsmd = null;
    host.querySelector('#sf-fix-preview-card')?.remove();
    host.querySelectorAll('#sf-osmd .sf-note-preview-target').forEach(el => el.classList.remove('sf-note-preview-target'));
    if (had) {
      host.querySelectorAll('[data-sf-fix-preview]').forEach(btn => {
        btn.setAttribute('aria-pressed', 'false');
        btn.classList.remove('on');
        btn.textContent = 'Preview';
      });
    }
  }

  function formatFlagHeadline(activeFlag, measureIndex) {
    const mNum = state.model?.parts?.[0]?.measures?.[measureIndex]?.number || String(measureIndex + 1);
    const nonAdv = [...(activeFlag?.findings || [])]
      .filter(f => f && !f.advisory)
      .sort((a, b) => sfFlagReviewPriority(a) - sfFlagReviewPriority(b));
    const top = nonAdv[0];
    if (!top) return `Bar ${mNum} needs review`;
    if (top.rule === 'duration_mismatch' || top.code === 'duration_mismatch') {
      let actual = Number(top.actualBeats);
      let expected = Number(top.expectedBeats);
      if (!Number.isFinite(actual) || !Number.isFinite(expected)) {
        const m = String(top.message || '').match(/has\s+([\d.]+)\s+beats?\s+instead\s+of\s+([\d.]+)/i);
        if (m) { actual = Number(m[1]); expected = Number(m[2]); }
      }
      if (Number.isFinite(actual) && Number.isFinite(expected) && Math.abs(expected - actual) > 0.001) {
        const diff = Math.round(Math.abs(expected - actual) * 100) / 100;
        const unit = diff === 1 ? 'one beat' : (typeof sfBeatsWord === 'function' ? sfBeatsWord(diff) : `${diff} beats`);
        return actual < expected
          ? `Bar ${mNum} is missing ${unit}`
          : `Bar ${mNum} has ${diff === 1 ? 'one extra beat' : `${unit} too many`}`;
      }
    }
    if (top.rule === 'split_measure' || typeof top.splitMergeWith === 'number') {
      return `Bar ${mNum} looks split into two bars`;
    }
    const clean = String(top.message || '').replace(/\.+\s*$/, '');
    if (clean && new RegExp(`^Bar\\s+${mNum}\\b`, 'i').test(clean)) return clean;
    return clean ? `Bar ${mNum}: ${clean}` : `Bar ${mNum} needs review`;
  }

  async function showFixPreview(spec) {
    if (!spec || !state.model) return;
    if (state.fixPreview && state.fixPreview.key === spec.key) {
      clearFixPreview();
      return;
    }
    clearFixPreview();
    const mi = spec.measureIndex ?? state.activeMeasure;
    const working = sfCloneModel(state.model);
    const built = spec.buildPreview(working);
    if (!built || !built.ok) {
      toast('Could not build a preview for this fix.');
      return;
    }
    const previewMeasures = Array.isArray(built.measures) && built.measures.length ? built.measures : [mi];
    const xml = typeof sfBuildMiniPreviewXml === 'function'
      ? sfBuildMiniPreviewXml(working, previewMeasures)
      : '';
    state.fixPreview = {
      key: spec.key,
      mi,
      label: spec.label,
      summary: built.summary || spec.label,
      noteIds: built.noteIds || [],
      apply: spec.apply
    };
    host.querySelectorAll('[data-sf-fix-preview]').forEach(btn => {
      const on = btn.dataset.sfFixPreview === spec.key;
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.classList.toggle('on', on);
      btn.textContent = on ? 'Hide preview' : 'Preview';
    });
    const osmdHost = host.querySelector('#sf-osmd');
    if (osmdHost) {
      for (const nid of state.fixPreview.noteIds) {
        osmdHost.querySelector(`[data-sf-note="${CSS.escape(nid)}"]`)?.classList.add('sf-note-preview-target');
      }
    }

    const ov = host.querySelector('#sf-ov');
    const stage = host.querySelector('#sf-score-stage');
    if (!ov || !stage) return;
    const barNum = state.model.parts?.[0]?.measures?.[mi]?.number || String(mi + 1);
    const box = state.measureBoxes?.[mi];
    const card = document.createElement('div');
    card.id = 'sf-fix-preview-card';
    card.className = 'sf-fix-preview-card';
    card.setAttribute('role', 'region');
    card.setAttribute('aria-label', `Fix preview for bar ${barNum}`);
    const cardHtml = `
      <div class="sf-fix-preview-head">
        <strong>Preview on bar ${hEsc(barNum)}</strong>
        <button type="button" class="sf-lo-pop-x" id="sf-fix-preview-close" aria-label="Close preview">&times;</button>
      </div>
      <div class="sf-fix-preview-desc">${hEsc(state.fixPreview.summary)}</div>
      <div class="sf-fix-preview-osmd" id="sf-fix-preview-osmd"></div>
      <div class="sf-fix-preview-acts">
        <button type="button" class="sf-btn primary" id="sf-fix-preview-apply">Apply fix</button>
        <button type="button" class="sf-btn" id="sf-fix-preview-cancel">Cancel</button>
      </div>`;
    card.innerHTML = cardHtml;
    const stageW = stage.clientWidth || 640;
    const cardW = Math.min(340, Math.max(240, stageW - 16));
    const left = box ? Math.max(8, Math.min(stageW - cardW - 8, box.x)) : 8;
    const belowTop = box ? box.y + box.h + 8 : 16;
    const aboveTop = box ? Math.max(8, box.y - 190) : 16;
    const stageH = stage.clientHeight || 500;
    const top = belowTop + 185 > stageH && box && box.y > 195 ? aboveTop : belowTop;
    card.style.left = `${Math.round(left)}px`;
    card.style.top = `${Math.round(top)}px`;
    card.style.width = `${Math.round(cardW)}px`;
    ov.appendChild(card);

    card.querySelector('#sf-fix-preview-close')?.addEventListener('click', (ev) => { ev.stopPropagation(); clearFixPreview(); });
    card.querySelector('#sf-fix-preview-cancel')?.addEventListener('click', (ev) => { ev.stopPropagation(); clearFixPreview(); });
    card.querySelector('#sf-fix-preview-apply')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const fn = state.fixPreview?.apply;
      clearFixPreview();
      if (typeof fn === 'function') fn();
    });
    card.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    card.addEventListener('click', (ev) => ev.stopPropagation());

    const osmdBox = card.querySelector('#sf-fix-preview-osmd');
    if (xml && osmdBox) {
      try {
        if (typeof loadOnce === 'function') await loadOnce('vendor/osmd.min.js');
        if (!state.fixPreview || state.fixPreview.key !== spec.key || !osmdBox.isConnected) return;
        const O = window.opensheetmusicdisplay;
        if (O && O.OpenSheetMusicDisplay) {
          const mini = new O.OpenSheetMusicDisplay(osmdBox, {
            autoResize: false, backend: 'svg',
            drawTitle: false, drawSubtitle: false, drawComposer: false,
            drawPartNames: true, drawMeasureNumbers: true, drawMetronomeMarks: false,
            drawCredits: false, renderSingleHorizontalStaffline: false
          });
          await mini.load(xml);
          if (!state.fixPreview || state.fixPreview.key !== spec.key || !osmdBox.isConnected) return;
          mini.zoom = 0.52;
          mini.render();
          state.fixPreviewOsmd = mini;
        }
      } catch {
        osmdBox.innerHTML = '<div class="sf-qc-note">Text preview only for this bar.</div>';
      }
    }
  }

  function renderFlagStrip() {
    const strip = host.querySelector('#sf-flag-strip');
    if (!strip || !state.flagReport) return;

    const isFocus = state.layout === 'focus';
    const allFlagged = (state.saveGate?.exportLog() || []).map(x => x.measureIndex).sort((a, b) => a - b);
    const posInFlagged = allFlagged.indexOf(state.activeMeasure);
    const unresolved = state.saveGate?.getUnresolvedMeasures() || [];
    const flagRec = state.flagReport.measures[state.activeMeasure];
    const gateState = state.saveGate?.getMeasureState(state.activeMeasure);
    const gateHoldsFlag = !!(gateState && (gateState.flagged || gateState.currentlyFlagged));
    const activeFlag = (flagRec?.flagged || !gateHoldsFlag)
      ? flagRec
      : { ...(flagRec || {}), flagged: true, findings: flagRec?.findings || [] };
    const findings = [...(activeFlag?.findings || [])].sort((a, b) => sfFlagReviewPriority(a) - sfFlagReviewPriority(b));
    const advisory = findings.filter(f => f.advisory);
    const advisoryHtml = advisory.length
      ? `<div class="sf-flag-advisory">Optional check · ${hEsc(advisory.map(f => f.message).join(' · '))}</div>`
      : '';
    const focusNavHtml = (isFocus && allFlagged.length > 0)
      ? `<button type="button" class="sf-btn" id="sf-focus-prev" title="Previous flagged measure">‹ Prev</button>
         <button type="button" class="sf-btn" id="sf-focus-next" title="Next flagged measure">Next →</button>`
      : '';

    if (activeFlag?.flagged) {
      const isConfirmed = gateState && (gateState.status === 'confirmed' || gateState.status === 'fixed');
      if (isConfirmed && state.dismissedFlagMeasure === state.activeMeasure) {
        strip.hidden = true;
        return;
      }
      strip.hidden = false;
      const reasons = findings.filter(f => !f.advisory).map(f => `<li>${hEsc(f.message || f.rule || f.code)}</li>`).join('');
      const hasDurMismatch = (activeFlag.findings || []).some(f => (f.rule === 'duration_mismatch' || f.code === 'duration_mismatch'));
      const activeGaps = uiCtx.visibleMeasureGaps(state.model, state.activeMeasure);
      const gapBtnsHtml = activeGaps.length
        ? `<button type="button" class="sf-btn" id="sf-flag-fill-gap" title="Fill hidden gap with rest (undoable with ⌘Z)">Fill gap with rest</button>
           <button type="button" class="sf-btn" id="sf-flag-remove-gap" title="Remove hidden gap (undoable with ⌘Z)">Remove hidden gap</button>`
        : '';
      const tenorFinding = (activeFlag.findings || []).find(f => (f.rule === 'tenor_octave_clef' || f.code === 'tenor_octave_clef'));
      const splitFinding = (activeFlag.findings || []).find(f => f && typeof f.splitMergeWith === 'number');
      const splitMergeBtnHtml = splitFinding
        ? `<div class="sf-fix-row"><button type="button" class="sf-btn primary" data-sf-mergebars="${Number(splitFinding.splitMergeWith)}" title="Combine these two split bars into one measure (undoable with ⌘Z)">Merge into 1 bar</button><button type="button" class="sf-btn sf-fix-prev-btn ${state.fixPreview?.key === 'merge' ? 'on' : ''}" data-sf-fix-preview="merge" aria-pressed="${state.fixPreview?.key === 'merge'}">${state.fixPreview?.key === 'merge' ? 'Hide preview' : 'Preview'}</button></div>`
        : '';
      const pickupCandidate = (state.activeMeasure === 0 && hasDurMismatch && typeof sfDetectPickupCandidate === 'function')
        ? sfDetectPickupCandidate(state.model)
        : null;
      const pickupBtnHtml = pickupCandidate
        ? `<div class="sf-fix-row"><button type="button" class="sf-btn" id="sf-flag-make-pickup" title="Mark bar 1 as a pickup matching its written notes (undoable with ⌘Z)">Possible fix: ${hEsc(pickupCandidate.label)}</button><button type="button" class="sf-btn sf-fix-prev-btn ${state.fixPreview?.key === 'pickup' ? 'on' : ''}" data-sf-fix-preview="pickup" aria-pressed="${state.fixPreview?.key === 'pickup'}">${state.fixPreview?.key === 'pickup' ? 'Hide preview' : 'Preview'}</button></div>`
        : '';
      const suggestions = (hasDurMismatch && typeof sfSuggestRhythmFixes === 'function')
        ? sfSuggestRhythmFixes(state.model, { measures: [activeFlag] }).slice(0, 4)
        : [];
      const fixLabels = window.SF_LAYOUT.formatAutoFixLabels(state.model, suggestions);
      const fixBtns = suggestions.map((s, idx) => {
        const pk = `autofix:${idx}`;
        const isPrev = state.fixPreview?.key === pk;
        return `<div class="sf-fix-row"><button type="button" class="sf-btn" data-sf-autofix="${idx}" title="Check this against the scan first (undoable with ⌘Z)">${hEsc(fixLabels[idx])}</button><button type="button" class="sf-btn sf-fix-prev-btn ${isPrev ? 'on' : ''}" data-sf-fix-preview="${pk}" aria-pressed="${isPrev}">${isPrev ? 'Hide preview' : 'Preview'}</button></div>`;
      }).join('');
      const tenorBtnHtml = tenorFinding
        ? `<button type="button" class="sf-btn" id="sf-fix-tenor-oct" title="Transpose all notes in this part down 12 semitones (undoable with ⌘Z)">Shift Tenor down an octave</button>`
        : '';

      const canAiVerify = !!(state.health?.aiVerifyAvailable && state.jobId && state.fileKind === 'pdf' && client && typeof client.verifyMeasures === 'function');
      const aiState = state.aiChecks?.[state.activeMeasure] || null;
      const aiBtnHtml = canAiVerify
        ? `<button type="button" class="sf-btn" id="sf-ai-verify-btn" ${aiState?.loading ? 'disabled' : ''} title="Check this measure against the original PDF with AI">${aiState?.loading ? 'Checking…' : (aiState && !aiState.error ? 'Re-check with AI' : 'Check with AI')}</button>`
        : '';
      const aiNoteHtml = (aiState && !aiState.loading)
        ? (aiState.error
            ? `<div class="sf-ai-note is-err">AI check: ${hEsc(aiState.error)}</div>`
            : `<div class="sf-ai-note"><b>AI check:</b> ${hEsc(aiState.notes || 'Looks good.')}</div>`)
        : '';
      const allowedPatchOps = new Set(['add_dot', 'remove_dot', 'remove_phantom_chord', 'octave_down_part']);
      const aiPatches = (aiState && !aiState.loading && Array.isArray(aiState.patches))
        ? aiState.patches.filter(p => p && allowedPatchOps.has(p.op) && (p.measureIndex == null || Number(p.measureIndex) === state.activeMeasure))
        : [];
      const aiPatchBtnsHtml = aiPatches.map((p, idx) =>
        `<button type="button" class="sf-btn" data-sf-aipatch="${idx}" title="${hEsc(p.reason || 'Apply AI-suggested fix (undoable with ⌘Z)')}">${hEsc(aiPatchLabel(p))}</button>`
      ).join('');

      const headline = formatFlagHeadline(activeFlag, state.activeMeasure);
      const stripTitle = (isFocus && posInFlagged >= 0)
        ? `Error ${posInFlagged + 1} of ${allFlagged.length} · ${headline}`
        : headline;
      const confidencePct = Math.round((activeFlag.confidence ?? 0.5) * 100);
      const panelTitle = host.querySelector('#sf-flag-panel-title');
      if (panelTitle) panelTitle.textContent = `Measure ${state.activeMeasure + 1}`;

      const errFixes = (typeof sfSuggestErrorFixes === 'function')
        ? sfSuggestErrorFixes(state.model, state.flagReport, state.activeMeasure, state.selectedPartIndex || 0, state.selectedStaff || 1)
        : { templates: [], canClear: false, tip: '' };
      const tplBtnsHtml = (errFixes.templates || []).map((t, idx) => {
        const pk = `tpl:${idx}`;
        const isPrev = state.fixPreview?.key === pk;
        return `<div class="sf-fix-row"><button type="button" class="sf-btn" data-sf-tpl="${idx}" title="Replace this bar's staff with ${hEsc(t.label)} (undoable with ⌘Z)">${hEsc(t.label)}</button><button type="button" class="sf-btn sf-fix-prev-btn ${isPrev ? 'on' : ''}" data-sf-fix-preview="${pk}" aria-pressed="${isPrev}">${isPrev ? 'Hide preview' : 'Preview'}</button></div>`;
      }).join('');
      const clearBarFixHtml = errFixes.canClear
        ? `<div class="sf-fix-row"><button type="button" class="sf-btn" id="sf-flag-clear-bar" title="Clear this bar so you can paste or re-enter notes (undoable with ⌘Z)">Clear bar</button><button type="button" class="sf-btn sf-fix-prev-btn ${state.fixPreview?.key === 'clear' ? 'on' : ''}" data-sf-fix-preview="clear" aria-pressed="${state.fixPreview?.key === 'clear'}">${state.fixPreview?.key === 'clear' ? 'Hide preview' : 'Preview'}</button></div>`
        : '';
      const errTipHtml = errFixes.tip
        ? `<div class="sf-flag-tip">${hEsc(errFixes.tip)}</div>`
        : '';

      strip.className = 'sf-flag-strip';
      const flaggedHtml = `
        <div class="sf-flag-strip-reasons">
          <div class="sf-flag-strip-title">${hEsc(stripTitle)}</div>
          <ul class="sf-flag-strip-list">${reasons}</ul>
          ${advisoryHtml}
          ${errTipHtml}
          ${aiNoteHtml}
          <div class="sf-flag-confidence">Scan confidence: ${confidencePct}%</div>
        </div>
        <div class="sf-banner-acts sf-fix-list">
          ${focusNavHtml}
          ${splitMergeBtnHtml}
          ${pickupBtnHtml}
          ${gapBtnsHtml}
          ${fixBtns}
          ${tplBtnsHtml}
          ${clearBarFixHtml}
          ${tenorBtnHtml}
          ${aiPatchBtnsHtml}
          ${aiBtnHtml}
          <button type="button" class="sf-btn ${isConfirmed ? 'good' : 'primary'}" id="sf-confirm-measure">
            ${isConfirmed ? '✓ Confirmed' : 'Looks right (Confirm)'}
          </button>
          ${isConfirmed ? '<button type="button" class="sf-btn" id="sf-dismiss-flag">Dismiss</button>' : ''}
        </div>`;
      strip.innerHTML = flaggedHtml;

      strip.querySelector('#sf-focus-prev')?.addEventListener('click', () => uiCtx.stepAllFlags(-1));
      strip.querySelector('#sf-focus-next')?.addEventListener('click', () => uiCtx.stepAllFlags(1));
      strip.querySelector('#sf-dismiss-flag')?.addEventListener('click', () => {
        clearFixPreview();
        state.dismissedFlagMeasure = state.activeMeasure;
        strip.hidden = true;
      });

      const applyAutoFixAt = (idx) => {
        const s = suggestions[idx];
        if (!s || typeof sfApplyRhythmFix !== 'function') return;
        clearFixPreview();
        const working = sfCloneModel(state.model);
        const res = sfApplyRhythmFix(working, s);
        if (!res?.ok || !res?.changed) return;
        uiCtx.commitModelChange('Fix rhythm', working, state.activeMeasure, res.entryId || state.selectedNoteId, false);
      };
      const applyTplAt = (idx) => {
        const tpl = (errFixes.templates || [])[idx];
        if (!tpl || typeof sfCopyStaves !== 'function' || typeof sfPasteStaves !== 'function') return;
        clearFixPreview();
        const targetPi = state.selectedPartIndex || 0;
        const targetSt = state.selectedStaff || 1;
        const working = sfCloneModel(state.model);
        const clipData = sfCopyStaves(working, [{ partIndex: tpl.sourcePartIndex, staff: tpl.sourceStaff }], tpl.sourceMeasureIndex, tpl.sourceMeasureIndex, 'all');
        if (!clipData) return;
        const res = sfPasteStaves(working, clipData, [{ partIndex: targetPi, staff: targetSt }], state.activeMeasure);
        if (!res?.ok || !res.changed) return;
        uiCtx.commitModelChange(tpl.label, working, state.activeMeasure, res.firstEntryId || null, false);
        toast(`${tpl.label} — drag notes up/down to adjust pitches (⌘Z to undo).`);
      };
      const applyPickupFix = () => {
        if (!pickupCandidate || typeof sfApplyPickupFix !== 'function') return;
        clearFixPreview();
        const working = sfCloneModel(state.model);
        const res = sfApplyPickupFix(working, pickupCandidate.targetQ);
        if (!res?.ok || !res?.changed) return;
        uiCtx.commitModelChange('Make first bar a pickup', working, 0, state.selectedNoteId, false);
      };

      strip.querySelector('#sf-flag-make-pickup')?.addEventListener('click', applyPickupFix);
      strip.querySelector('#sf-flag-fill-gap')?.addEventListener('click', () => {
        if (activeGaps[0]) uiCtx.fillGapById(activeGaps[0].id);
      });
      strip.querySelector('#sf-flag-remove-gap')?.addEventListener('click', () => {
        if (activeGaps[0]) uiCtx.removeGapById(activeGaps[0].id);
      });
      strip.querySelectorAll('[data-sf-mergebars]').forEach((btn) => {
        btn.addEventListener('click', () => {
          clearFixPreview();
          uiCtx.applyMergeMeasures(Number(btn.dataset.sfMergebars));
        });
      });
      strip.querySelectorAll('[data-sf-autofix]').forEach((btn) => {
        btn.addEventListener('click', () => applyAutoFixAt(Number(btn.dataset.sfAutofix)));
      });
      strip.querySelectorAll('[data-sf-tpl]').forEach((btn) => {
        btn.addEventListener('click', () => applyTplAt(Number(btn.dataset.sfTpl)));
      });
      strip.querySelector('#sf-flag-clear-bar')?.addEventListener('click', () => {
        clearFixPreview();
        uiCtx.applyToolbarEdit('clear-bar');
      });
      strip.querySelectorAll('[data-sf-fix-preview]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const pk = btn.dataset.sfFixPreview;
          if (pk.startsWith('autofix:')) {
            const idx = Number(pk.slice(8));
            const s = suggestions[idx];
            if (!s || typeof sfApplyRhythmFix !== 'function') return;
            showFixPreview({
              key: pk,
              measureIndex: state.activeMeasure,
              label: fixLabels[idx],
              buildPreview: (w) => {
                const r = sfApplyRhythmFix(w, s);
                return { ok: !!(r?.ok && r?.changed), summary: fixLabels[idx], noteIds: s.entryId ? [s.entryId] : [] };
              },
              apply: () => applyAutoFixAt(idx)
            });
          } else if (pk.startsWith('tpl:')) {
            const idx = Number(pk.slice(4));
            const tpl = (errFixes.templates || [])[idx];
            if (!tpl || typeof sfCopyStaves !== 'function' || typeof sfPasteStaves !== 'function') return;
            showFixPreview({
              key: pk,
              measureIndex: state.activeMeasure,
              label: tpl.label,
              buildPreview: (w) => {
                const targetPi = state.selectedPartIndex || 0;
                const targetSt = state.selectedStaff || 1;
                const clipData = sfCopyStaves(w, [{ partIndex: tpl.sourcePartIndex, staff: tpl.sourceStaff }], tpl.sourceMeasureIndex, tpl.sourceMeasureIndex, 'all');
                const r = clipData ? sfPasteStaves(w, clipData, [{ partIndex: targetPi, staff: targetSt }], state.activeMeasure) : null;
                return { ok: !!(r?.ok && r?.changed), summary: tpl.label };
              },
              apply: () => applyTplAt(idx)
            });
          } else if (pk === 'clear') {
            const mi = state.activeMeasure;
            const targets = state.selectedStaves?.length
              ? state.selectedStaves.map(({ partIndex, staff }) => ({ partIndex, staff }))
              : [{ partIndex: state.selectedPartIndex || 0, staff: state.selectedStaff || 1 }];
            showFixPreview({
              key: pk,
              measureIndex: mi,
              label: 'Clear bar',
              buildPreview: (w) => {
                const r = sfClearBars(w, targets, mi, mi);
                return { ok: !!r?.cleared, summary: `Keep bar ${mi + 1} and replace its contents with a whole-bar rest.` };
              },
              apply: () => uiCtx.applyToolbarEdit('clear-bar', { targets, start: mi, end: mi })
            });
          } else if (pk === 'pickup' && pickupCandidate) {
            showFixPreview({
              key: pk,
              measureIndex: 0,
              label: pickupCandidate.label,
              buildPreview: (w) => {
                const r = typeof sfApplyPickupFix === 'function' ? sfApplyPickupFix(w, pickupCandidate.targetQ) : null;
                return { ok: !!(r?.ok && r?.changed), summary: `Mark bar 1 as a pickup (${pickupCandidate.label}).`, measures: [0] };
              },
              apply: applyPickupFix
            });
          } else if (pk === 'merge' && splitFinding) {
            const firstMi = splitFinding.splitMergeWith;
            showFixPreview({
              key: pk,
              measureIndex: firstMi,
              label: 'Merge into 1 bar',
              buildPreview: (w) => {
                const r = typeof sfMergeMeasures === 'function' ? sfMergeMeasures(w, firstMi) : null;
                return { ok: !!(r?.ok), summary: `Combine bars ${firstMi + 1} and ${firstMi + 2} into one measure.`, measures: [firstMi] };
              },
              apply: () => uiCtx.applyMergeMeasures(firstMi)
            });
          }
        });
      });
      strip.querySelector('#sf-fix-tenor-oct')?.addEventListener('click', () => {
        if (tenorFinding) applyOctaveDownPart(tenorFinding.partIndex, 'Shift Tenor down an octave');
      });
      strip.querySelectorAll('[data-sf-aipatch]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const p = aiPatches[Number(btn.dataset.sfAipatch)];
          if (!p) return;
          const applied = applyAiPatch(p);
          if (applied && aiState && Array.isArray(aiState.patches)) {
            aiState.patches = aiState.patches.filter(item => item !== p);
            renderFlagStrip();
          } else if (!applied) {
            toast('Could not locate that note automatically — edit it directly in the score.');
          }
        });
      });
      strip.querySelector('#sf-ai-verify-btn')?.addEventListener('click', async () => {
        const mi = state.activeMeasure;
        state.aiChecks[mi] = { loading: true };
        renderFlagStrip();
        const res = await client.verifyMeasures(state.jobId, [mi]);
        if (state.destroyed || state.screen !== 'review') return;
        if (!res.ok) {
          state.aiChecks[mi] = {
            loading: false,
            error: res.error || 'Could not check this measure with AI.',
            notes: '',
            patches: []
          };
        } else {
          const first = Array.isArray(res.results) ? res.results[0] : null;
          const parsed = first?.result || first || {};
          const patches = Array.isArray(res.patches) && res.patches.length
            ? res.patches
            : (Array.isArray(parsed.patches) ? parsed.patches : []);
          const errMsg = first?.status === 'error' ? (first.error || 'AI check failed.') : '';
          state.aiChecks[mi] = {
            loading: false,
            error: errMsg,
            verdict: parsed.verdict || '',
            notes: parsed.notes || (errMsg ? '' : 'Checked against the original PDF.'),
            patches
          };
        }
        if (state.activeMeasure === mi) renderFlagStrip();
      });
      strip.querySelector('#sf-confirm-measure').addEventListener('click', () => {
        if (!state.saveGate) return;
        state.saveGate.visitMeasure(state.activeMeasure);
        state.saveGate.confirmMeasure(state.activeMeasure);
        uiCtx.updateTopBarState();
        const remaining = state.saveGate.getUnresolvedMeasures() || [];
        if (isFocus && remaining.length > 0) {
          const nextMi = remaining.find(m => m > state.activeMeasure) ?? remaining[0];
          uiCtx.focusMeasure(nextMi);
          return;
        }
        renderFlagStrip();
        uiCtx.updateMeasureOverlays();
      });
      return;
    }

    const panelTitle = host.querySelector('#sf-flag-panel-title');
    if (panelTitle) panelTitle.textContent = 'Review';
    if (unresolved.length > 0) {
      strip.hidden = false;
      strip.className = 'sf-flag-strip';
      const pendingHtml = `
        <div class="sf-flag-strip-reasons">
          <div class="sf-flag-strip-title">${isFocus ? `Measure ${Number(state.activeMeasure) + 1} · Checked` : `${unresolved.length} flagged measure${unresolved.length === 1 ? '' : 's'} need review before saving`}</div>
          <div>${isFocus ? `${unresolved.length} flagged measure${unresolved.length === 1 ? '' : 's'} left.` : 'Select a highlighted measure or choose Next flag.'}</div>
          ${advisoryHtml}
        </div>
        ${focusNavHtml ? `<div class="sf-banner-acts">${focusNavHtml}</div>` : ''}`;
      strip.innerHTML = pendingHtml;
      strip.querySelector('#sf-focus-prev')?.addEventListener('click', () => uiCtx.stepAllFlags(-1));
      strip.querySelector('#sf-focus-next')?.addEventListener('click', () => uiCtx.stepAllFlags(1));
      return;
    }

    strip.className = 'sf-flag-strip clean';
    strip.hidden = false;
    const cleanHtml = `
      <div class="sf-flag-strip-reasons">
        <div class="sf-flag-strip-title">${isFocus ? `Measure ${Number(state.activeMeasure) + 1} · Checked` : 'No flagged bars left to review'}</div>
        ${advisoryHtml}
      </div>
      ${focusNavHtml ? `<div class="sf-banner-acts">${focusNavHtml}</div>` : ''}`;
    strip.innerHTML = cleanHtml;
    strip.querySelector('#sf-focus-prev')?.addEventListener('click', () => uiCtx.stepAllFlags(-1));
    strip.querySelector('#sf-focus-next')?.addEventListener('click', () => uiCtx.stepAllFlags(1));
  }

  return {
    applyOctaveDownPart,
    parseAiNoteHint,
    aiNoteMatchesHint,
    aiPatchLabel,
    applyAiPatch,
    clearFixPreview,
    formatFlagHeadline,
    showFixPreview,
    renderFlagStrip
  };
};
