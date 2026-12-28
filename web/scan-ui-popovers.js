'use strict';

// Scan & Fix popover shell, note/word/lyric/bar popovers, and bar insert/delete/merge actions.
// Extracted from web/scan-ui.js; loaded before web/scan-ui.js via SCAN_FIX_FILES.

(function () {
  function sfCreateScanPopovers(ctx) {
    const { host, state, client } = ctx;
    const { hEsc, formatNotePitch, getVoicePartTargets } = window.SF_UI_HELPERS;

    function closeBarPopovers(rootEl) {
      if (typeof rootEl?.__sfCloseBarPop === 'function') {
        rootEl.__sfCloseBarPop();
      }
      rootEl?.querySelectorAll('.sf-meter-pop, .sf-tempo-pop, .sf-key-pop, .sf-clef-pop, .sf-staves-pop, .sf-save-pop, .sf-bar-pop, .sf-repeat-pop, .sf-fill-song-pop').forEach(el => el.remove());
    }

    function bindBarPopoverLifecycle(rootEl, pop, anchorBtn, onClose) {
      const closePop = () => {
        document.removeEventListener('mousedown', onDocDown, true);
        document.removeEventListener('keydown', onPopKey, true);
        onClose?.();
        if (pop.parentNode) pop.remove();
        if (rootEl.__sfCloseBarPop === closePop) rootEl.__sfCloseBarPop = null;
      };
      const onDocDown = (e) => {
        if (!pop.contains(e.target) && e.target !== anchorBtn && !anchorBtn.contains(e.target)) closePop();
      };
      const onPopKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(); }
      };
      rootEl.__sfCloseBarPop = closePop;
      document.addEventListener('mousedown', onDocDown, true);
      document.addEventListener('keydown', onPopKey, true);
      return closePop;
    }

    function openBarPopover(anchorBtn, className, maxWidth, html, bind, onClose) {
      const rootEl = host.querySelector('.sf-root') || host;
      const wasOpen = !!rootEl.querySelector(`.${className}`);
      closeBarPopovers(rootEl);
      if (wasOpen) return;
      const pop = document.createElement('div');
      pop.className = className;
      if (typeof html === 'string') pop.innerHTML = html;
      else pop.appendChild(html);
      const rRoot = rootEl.getBoundingClientRect();
      const rBtn = anchorBtn.getBoundingClientRect();
      pop.style.top = `${Math.max(8, rBtn.bottom - rRoot.top + 6)}px`;
      pop.style.left = `${Math.max(8, Math.min(rRoot.width - maxWidth, rBtn.left - rRoot.left))}px`;
      rootEl.appendChild(pop);
      const popRect = pop.getBoundingClientRect();
      const popH = popRect.height || 0;
      const popW = popRect.width || maxWidth;
      const pos = window.SF_LAYOUT.clampPopoverPosition(rRoot, rBtn, popW, popH);
      pop.style.top = `${pos.top}px`;
      pop.style.left = `${pos.left}px`;
      const closePop = bindBarPopoverLifecycle(rootEl, pop, anchorBtn, onClose);
      bind(pop, closePop);
    }

    function applyMeterChange(mi, beats, beatType, thisBarOnly) {
      if (typeof sfSetMeasureTimeSig !== 'function' || !state.model) return;
      const b = Math.max(1, Math.min(32, Math.round(Number(beats) || 4)));
      const btRaw = Math.round(Number(beatType) || 4);
      const bt = [1, 2, 4, 8, 16, 32].includes(btRaw) ? btRaw : 4;
      const working = sfCloneModel(state.model);
      if (!sfSetMeasureTimeSig(working, mi, b, bt, { thisBarOnly: !!thisBarOnly })) return;
      const scopeMsg = thisBarOnly
        ? `Time set to ${b}/${bt} in bar ${mi + 1} only (later bars unchanged).`
        : `Time set to ${b}/${bt} starting at bar ${mi + 1} (affects later bars until the next time change).`;
      state.lastTimeChange = scopeMsg;
      ctx.commitModelChange(`Meter ${b}/${bt}`, working, mi, undefined, false);
      toast(scopeMsg);
    }

    function removeMeterChange(mi) {
      if (typeof sfRemoveMeasureTimeSig !== 'function' || !state.model) return;
      const working = sfCloneModel(state.model);
      if (!sfRemoveMeasureTimeSig(working, mi)) return;
      const scopeMsg = `Removed time change at bar ${mi + 1} (bars from here on follow the earlier time signature).`;
      state.lastTimeChange = scopeMsg;
      ctx.commitModelChange('Remove meter change', working, mi, undefined, false);
      toast(scopeMsg);
    }

    function toggleNotesMorePopover(anchorBtn, opts) {
      if (!state.model) return;
      const html = `
        <div class="sf-meter-head">More note tools</div>
        <div class="sf-bar-pop-lbl">Insert before selection</div>
        <div class="sf-bar-pop-acts">
          <button type="button" class="sf-ebtn" data-sf-nm-ed="ins-note-before" ${opts.canInsertBefore ? '' : 'disabled'}>+ Note before</button>
          <button type="button" class="sf-ebtn" data-sf-nm-ed="ins-rest-before" ${opts.canInsertBefore ? '' : 'disabled'}>+ Rest before</button>
        </div>
        <div class="sf-bar-pop-lbl">Octave &amp; spelling</div>
        <div class="sf-bar-pop-acts">
          <button type="button" class="sf-ebtn" data-sf-nm-ed="oct" data-v="-1" ${opts.canPitch ? '' : 'disabled'}>−8va</button>
          <button type="button" class="sf-ebtn" data-sf-nm-ed="oct" data-v="1" ${opts.canPitch ? '' : 'disabled'}>+8va</button>
          <button type="button" class="sf-ebtn" data-sf-nm-ed="respell" ${opts.canPitch ? '' : 'disabled'}>♯↔♭</button>
        </div>
        <div class="sf-pop-divider"></div>
        <div class="sf-bar-pop-lbl">Insert, tie &amp; tuplets</div>
        <div class="sf-bar-pop-acts">
          <button type="button" class="sf-ebtn" data-sf-nm-ed="ins-note" ${opts.canInsert ? '' : 'disabled'}>+ Note</button>
          <button type="button" class="sf-ebtn" data-sf-nm-ed="ins-rest" ${opts.canInsert ? '' : 'disabled'}>+ Rest</button>
          <button type="button" class="sf-ebtn" data-sf-nm-ed="toggle-rest" ${opts.canToggleRest ? '' : 'disabled'}>${hEsc(opts.restAction)}</button>
          <button type="button" class="sf-ebtn ${opts.tieOn ? 'on' : ''}" data-sf-nm-ed="tie" ${opts.canTie ? '' : 'disabled'}>Tie</button>
          <button type="button" class="sf-ebtn ${opts.dupletOn ? 'on' : ''}" data-sf-nm-ed="tuplet" data-v="duplet" ${opts.canTuplet ? '' : 'disabled'}>Duplet</button>
          <button type="button" class="sf-ebtn ${opts.tripletOn ? 'on' : ''}" data-sf-nm-ed="tuplet" data-v="triplet" ${opts.canTuplet ? '' : 'disabled'}>Triplet</button>
        </div>
        <div class="sf-bar-pop-acts">
          <button type="button" class="sf-ebtn" data-sf-nm-mode="erase">Erase tool</button>
          <button type="button" class="sf-ebtn" data-sf-nm-nav="-1">Previous</button>
          <button type="button" class="sf-ebtn" data-sf-nm-nav="1">Next</button>
        </div>`;
      openBarPopover(anchorBtn, 'sf-notes-more-pop', 286, html, (pop, closePop) => {
        pop.querySelectorAll('[data-sf-nm-ed]').forEach(b => b.addEventListener('click', () => {
          closePop();
          ctx.applyToolbarEdit(b.dataset.sfNmEd, b.dataset.v);
        }));
        pop.querySelectorAll('[data-sf-nm-mode]').forEach(b => b.addEventListener('click', () => {
          closePop();
          ctx.setToolMode(b.dataset.sfNmMode);
        }));
        pop.querySelectorAll('[data-sf-nm-nav]').forEach(b => b.addEventListener('click', () => {
          closePop();
          ctx.stepSelection(Number(b.dataset.sfNmNav));
        }));
      });
    }

    function toggleDeleteBarPopover(anchorBtn, startMi, endMi, clearDesc) {
      if (!state.model) return;
      const count = endMi - startMi + 1;
      const where = count > 1 ? `bars ${startMi + 1}–${endMi + 1}` : `bar ${startMi + 1}`;
      const html = `
        <div class="sf-meter-head">Remove ${hEsc(where)}?</div>
        <p class="sf-clef-note"><strong>Remove ${hEsc(where)}:</strong> deletes ${count > 1 ? 'these bars' : 'this bar'} from every staff and shifts later bars earlier.</p>
        <p class="sf-clef-note"><strong>Clear instead:</strong> ${hEsc(clearDesc)}.</p>
        <div class="sf-save-choice-acts">
          <button type="button" class="sf-btn danger sf-save-choice-btn" id="sf-confirm-del-bar">Remove ${hEsc(where)}</button>
          <button type="button" class="sf-btn sf-save-choice-btn" id="sf-alt-clear-bar">Keep ${hEsc(where)} and clear contents</button>
          <button type="button" class="sf-btn sf-save-choice-btn" id="sf-cancel-del-bar">Cancel</button>
        </div>`;
      openBarPopover(anchorBtn, 'sf-del-bar-pop', 290, html, (pop, closePop) => {
        pop.querySelector('#sf-confirm-del-bar')?.addEventListener('click', () => {
          closePop();
          applyDeleteMeasure(startMi, endMi);
        });
        pop.querySelector('#sf-alt-clear-bar')?.addEventListener('click', () => {
          closePop();
          ctx.applyToolbarEdit('clear-bar');
        });
        pop.querySelector('#sf-cancel-del-bar')?.addEventListener('click', closePop);
      });
    }

    function toggleWordsSongPopover(anchorBtn, opts) {
      if (!state.model) return;
      const html = `
        <div class="sf-meter-head">Whole-song word tools</div>
        <p class="sf-clef-note">These actions run across the whole score (you can undo with ⌘Z).</p>
        <div class="sf-save-choice-acts">
          ${opts.showFillSong ? `<button type="button" class="sf-btn sf-save-choice-btn" id="sf-ws-fill-song" ${opts.canFillSong ? '' : 'disabled'}>Fill whole song…</button>` : ''}
          ${opts.copyPartsLabel ? `<button type="button" class="sf-btn sf-save-choice-btn" id="sf-ws-copy-parts">${hEsc(opts.copyPartsLabel)}</button>` : ''}
          ${opts.hasHeader ? '<button type="button" class="sf-btn danger sf-save-choice-btn" id="sf-ws-clear-header">Clear page headers</button>' : ''}
        </div>`;
      openBarPopover(anchorBtn, 'sf-words-song-pop', 284, html, (pop, closePop) => {
        pop.querySelector('#sf-ws-fill-song')?.addEventListener('click', () => {
          closePop();
          toggleFillSongPopover(anchorBtn);
        });
        pop.querySelector('#sf-ws-copy-parts')?.addEventListener('click', () => {
          closePop();
          ctx.applyToolbarEdit('copy-lyrics-parts');
        });
        pop.querySelector('#sf-ws-clear-header')?.addEventListener('click', () => {
          closePop();
          ctx.applyToolbarEdit('clear-header');
        });
      });
    }

    function toggleClearLyricsPopover(anchorBtn, scope) {
      if (!state.model) return;
      let totalWords = 0;
      for (const p of state.model.parts || []) {
        for (const m of p.measures || []) {
          for (const e of m.entries || []) {
            if (e.kind === 'note' && !e.isRest && Array.isArray(e.lyrics)) {
              for (const l of e.lyrics) if (l?.text?.trim()) totalWords++;
            }
          }
        }
      }
      const hasScoped = !!(scope && scope.verse && scope.count > 0);
      const html = `
        <div class="sf-meter-head">Clear lyrics</div>
        <p class="sf-clef-note">Check what will disappear before clearing (you can undo with ⌘Z).</p>
        <div class="sf-save-choice-acts">
          ${hasScoped ? `<button type="button" class="sf-btn danger sf-save-choice-btn" id="sf-clr-lyr-scope">Clear ${hEsc(scope.label)} (${scope.count} ${scope.count === 1 ? 'word' : 'words'})</button>` : ''}
          <button type="button" class="sf-btn danger sf-save-choice-btn" id="sf-clr-lyr-all">Clear all lyrics in whole song (${totalWords} ${totalWords === 1 ? 'word' : 'words'})</button>
          <button type="button" class="sf-btn sf-save-choice-btn" id="sf-clr-lyr-cancel">Cancel</button>
        </div>`;
      openBarPopover(anchorBtn, 'sf-clear-lyr-pop', 300, html, (pop, closePop) => {
        pop.querySelector('#sf-clr-lyr-scope')?.addEventListener('click', () => {
          closePop();
          if (!scope?.bars || !scope.verse) return;
          const working = sfCloneModel(state.model);
          const { partIndex, staff, start, end } = scope.bars;
          const part = working.parts?.[partIndex];
          if (!part) return;
          let removed = 0;
          for (let mi = start; mi <= end; mi++) {
            const m = part.measures?.[mi];
            if (!m) continue;
            for (const e of m.entries || []) {
              if (e.kind !== 'note' || e.isRest || (e.staff || 1) !== staff || !Array.isArray(e.lyrics)) continue;
              const before = e.lyrics.length;
              e.lyrics = e.lyrics.filter(l => Number(l.number || 1) !== scope.verse);
              removed += before - e.lyrics.length;
            }
          }
          if (removed > 0) {
            ctx.commitModelChange(`Clear ${scope.label}`, working, start, null, false, true);
            toast(`Cleared ${scope.label} (${removed} syllable${removed === 1 ? '' : 's'}) — Undo anytime.`);
          }
        });
        pop.querySelector('#sf-clr-lyr-all')?.addEventListener('click', () => {
          closePop();
          ctx.applyToolbarEdit('clear-lyrics');
        });
        pop.querySelector('#sf-clr-lyr-cancel')?.addEventListener('click', closePop);
      });
    }

    function toggleStackPreviewPopover(anchorBtn) {
      if (!state.model || !state.selectedNoteId || typeof sfStackChordNote !== 'function') return;
      const found = sfFindEntry(state.model, state.selectedNoteId);
      if (!found || found.entry.kind !== 'note' || found.entry.isRest) return;
      let pickedLetter = null;
      const computePreview = (letter) => {
        const currentGroup = sfCollectChordGroup(found.measure, found.entryIndex);
        const beforeNames = currentGroup.map(formatNotePitch).filter(Boolean);
        const clone = sfCloneModel(state.model);
        const res = letter
          ? sfStackChordNote(clone, state.selectedNoteId, { letter })
          : sfStackChordNote(clone, state.selectedNoteId);
        const added = res?.ok && res.entry ? formatNotePitch(res.entry) : '';
        const afterNames = added ? [...beforeNames, added] : beforeNames;
        return { beforeNames, added, afterNames, ok: !!(res?.ok && res.changed) };
      };
      const init = computePreview(null);
      const html = `
        <div class="sf-meter-head">Stack a chord note</div>
        <p class="sf-clef-note">Adds a note of the same length above this note so they sound together as a chord.</p>
        <div class="sf-stack-preview-box" id="sf-stack-preview-box"></div>
        <div class="sf-bar-pop-lbl">Choose pitch (optional)</div>
        <div class="sf-stack-letters">
          <button type="button" class="sf-ebtn on" data-sf-stack-l="">Next 3rd</button>
          ${['C', 'D', 'E', 'F', 'G', 'A', 'B'].map(l => `<button type="button" class="sf-ebtn" data-sf-stack-l="${l}">${l}</button>`).join('')}
        </div>
        <div class="sf-tempo-acts">
          <button type="button" class="sf-btn primary" id="sf-stack-apply">${init.added ? `Add ${hEsc(init.added)}` : 'Add note'}</button>
          <button type="button" class="sf-btn" id="sf-stack-cancel">Cancel</button>
        </div>`;
      openBarPopover(anchorBtn, 'sf-stack-pop', 292, html, (pop, closePop) => {
        const box = pop.querySelector('#sf-stack-preview-box');
        const applyBtn = pop.querySelector('#sf-stack-apply');
        const paint = () => {
          const p = computePreview(pickedLetter);
          box.replaceChildren();
          if (p.ok) {
            const curRow = document.createElement('div');
            const curStrong = document.createElement('strong');
            curStrong.textContent = 'Current:';
            curRow.append(curStrong, ' ' + p.beforeNames.join(' + '));
            const resRow = document.createElement('div');
            const resStrong = document.createElement('strong');
            resStrong.textContent = 'Result:';
            resRow.append(resStrong, ' ' + p.afterNames.join(' + '));
            box.append(curRow, resRow);
          } else {
            const msgRow = document.createElement('div');
            msgRow.textContent = 'Cannot stack another note on this pitch.';
            box.append(msgRow);
          }
          applyBtn.disabled = !p.ok;
          applyBtn.textContent = p.added ? `Add ${p.added} to chord` : 'Add note';
        };
        paint();
        pop.querySelectorAll('[data-sf-stack-l]').forEach(b => b.addEventListener('click', () => {
          pickedLetter = b.dataset.sfStackL || null;
          pop.querySelectorAll('[data-sf-stack-l]').forEach(x => x.classList.toggle('on', x === b));
          paint();
        }));
        applyBtn.addEventListener('click', () => {
          closePop();
          if (pickedLetter) ctx.applyToolbarEdit('stack-letter', pickedLetter);
          else ctx.applyToolbarEdit('stack');
        });
        pop.querySelector('#sf-stack-cancel')?.addEventListener('click', closePop);
      });
    }

    function applyInsertMeasure(afterMi) {
      if (typeof sfInsertMeasure !== 'function' || !state.model) return;
      const working = sfCloneModel(state.model);
      const res = sfInsertMeasure(working, afterMi);
      if (!res?.ok) {
        toast(res?.reason || 'Could not insert a bar here.');
        return;
      }
      ctx.stopPlayback();
      ctx.saveCurrentHistoryUiSnapshot();
      state.saveGate?.insertMeasure(res.measureIndex);
      ctx.shiftPageRangesAndBoxes('insert', afterMi);
      const nextActive = Number.isInteger(res.measureIndex) ? res.measureIndex : afterMi + 1;
      state.activeMeasure = nextActive;
      ctx.updateCopyRange(state.selectedPartIndex || 0, state.selectedStaff || 1, nextActive, false);
      ctx.closeInlineEditor();
      ctx.clearSelection();
      ctx.commitModelChange('Add bar', working, nextActive, null, false);
      toast(`Added bar ${nextActive + 1}. Undo with ⌘Z.`);
    }

    function applyDeleteMeasure(mi, endMi = mi) {
      if (typeof sfDeleteMeasure !== 'function' || !state.model) return;
      const working = sfCloneModel(state.model);
      for (let i = endMi; i >= mi; i--) {
        const res = sfDeleteMeasure(working, i);
        if (!res?.ok) {
          toast(res?.reason || 'Could not delete the selected bars.');
          return;
        }
      }
      ctx.stopPlayback();
      ctx.saveCurrentHistoryUiSnapshot();
      for (let i = endMi; i >= mi; i--) {
        state.saveGate?.removeMeasure(i);
        ctx.shiftPageRangesAndBoxes('delete', i);
      }
      const newLen = Math.max(1, ...(working.parts || []).map(p => (p.measures || []).length));
      const nextActive = Math.min(mi, newLen - 1);
      state.activeMeasure = nextActive;
      ctx.updateCopyRange(state.selectedPartIndex || 0, state.selectedStaff || 1, nextActive, false);
      ctx.closeInlineEditor();
      ctx.clearSelection();
      const bars = mi === endMi ? `bar ${mi + 1}` : `bars ${mi + 1}–${endMi + 1}`;
      ctx.commitModelChange(`Delete ${bars}`, working, nextActive, null, false);
      toast(`Deleted ${bars}. Undo with ⌘Z.`);
    }

    function applyMergeMeasures(firstMi) {
      if (typeof sfMergeMeasures !== 'function' || !state.model) return;
      const working = sfCloneModel(state.model);
      const res = sfMergeMeasures(working, firstMi);
      if (!res?.ok) {
        toast(res?.reason || 'Could not merge those bars.');
        return;
      }
      ctx.saveCurrentHistoryUiSnapshot();
      state.saveGate?.mergeMeasure(firstMi);
      ctx.shiftPageRangesAndBoxes('merge', firstMi);
      const newLen = Math.max(1, ...(working.parts || []).map(p => (p.measures || []).length));
      const nextActive = Math.max(0, Math.min(firstMi, newLen - 1));
      state.activeMeasure = nextActive;
      if (state.copyRange) {
        const s = Math.max(0, Math.min(state.copyRange.start ?? 0, newLen - 1));
        const en = Math.max(s, Math.min(state.copyRange.end ?? s, newLen - 1));
        const an = Math.max(0, Math.min(state.copyRange.anchor ?? s, newLen - 1));
        const pi = state.copyRange.partIndex || 0;
        const st = state.copyRange.staff || 1;
        state.copyRange = {
          partIndex: pi,
          staff: st,
          anchor: an,
          anchorPartIndex: state.copyRange.anchorPartIndex != null ? state.copyRange.anchorPartIndex : pi,
          anchorStaff: state.copyRange.anchorStaff != null ? state.copyRange.anchorStaff : st,
          start: s,
          end: en
        };
      }
      state.selectedNoteId = null;
      state.selectedDirId = null;
      state.selectedTieId = null;
      ctx.commitModelChange(`Merge bars ${firstMi + 1}–${firstMi + 2}`, working, nextActive, null, false);
      toast(`Merged bars ${firstMi + 1}–${firstMi + 2} into one bar.`);
    }

    function toggleBarPopover(anchorBtn) {
      if (!state.model) return;
      const rootEl = host.querySelector('.sf-root') || host;
      const wasOpen = !!rootEl.querySelector('.sf-bar-pop');
      closeBarPopovers(rootEl);
      if (wasOpen) return;
      const mi = state.activeMeasure || 0;
      const totalMeasures = Math.max(1, ...(state.model.parts || []).map(p => (p.measures || []).length));
      const cr = state.copyRange;
      const defFrom = Math.max(1, Math.min(totalMeasures, (cr ? cr.start : mi) + 1));
      const defTo = Math.max(defFrom, Math.min(totalMeasures, (cr ? cr.end : mi) + 1));
      const voiceTargets = getVoicePartTargets(state.model);
      const isPickupNow = !!(state.model.parts?.[0]?.measures?.[0]?.implicit);
      const showAllVoices = voiceTargets.length > 1;
      const curInVoices = voiceTargets.some(t => t.partIndex === (state.selectedPartIndex || 0));
      const allStaves = ctx.getOrderedStaves();
      const totalStaves = allStaves.length;
      const isAllStaves = totalStaves > 1 && (state.selectedStaves?.length || 1) === totalStaves;

      const html = `
        <div class="sf-meter-head">Bar ${hEsc(mi + 1)} of ${hEsc(totalMeasures)}</div>
        <div class="sf-bar-pop-acts">
          <button type="button" class="sf-ebtn" data-sf-bar-goto="${hEsc(mi - 1)}" ${mi === 0 ? 'disabled' : ''}>Prev bar</button>
          <button type="button" class="sf-ebtn" data-sf-bar-goto="${hEsc(mi + 1)}" ${mi >= totalMeasures - 1 ? 'disabled' : ''}>Next bar</button>
        </div>
        <button type="button" class="sf-ebtn" id="sf-bar-merge-prev" ${mi === 0 ? 'disabled' : ''}>Merge with previous bar</button>
        <button type="button" class="sf-ebtn" id="sf-bar-merge-next" ${mi >= totalMeasures - 1 ? 'disabled' : ''}>Merge with next bar</button>
        <button type="button" class="sf-ebtn" id="sf-bar-clear">Keep bar ${hEsc(mi + 1)} and clear contents</button>
        <button type="button" class="sf-ebtn danger" id="sf-bar-delete" ${totalMeasures <= 1 ? 'disabled' : ''}>Remove bar ${hEsc(mi + 1)} from every staff</button>
        ${mi === 0 ? `<button type="button" class="sf-ebtn" id="sf-bar-pickup">${isPickupNow ? 'First bar is full (not pickup)' : 'First bar is a pickup'}</button>` : ''}
        ${totalStaves > 1 ? `<button type="button" class="sf-ebtn ${isAllStaves ? 'on' : ''}" id="sf-bar-scope">${isAllStaves ? `All ${hEsc(totalStaves)} staves selected` : `Select all ${hEsc(totalStaves)} staves`}</button>` : ''}
        ${sfLineMenuHtml(state.model, state.selectedPartIndex || 0, cr ? cr.start : mi, cr ? cr.end : mi)}
        <div class="sf-pop-divider"></div>
        <div class="sf-bar-pop-sec">
          <div class="sf-bar-pop-lbl">Spoken passage</div>
          <div class="sf-bar-pop-range">
            <span>Bars</span>
            <input type="number" class="sf-bar-pop-num" id="sf-spk-from" min="1" max="${hEsc(totalMeasures)}" value="${hEsc(defFrom)}">
            <span>–</span>
            <input type="number" class="sf-bar-pop-num" id="sf-spk-to" min="1" max="${hEsc(totalMeasures)}" value="${hEsc(defTo)}">
          </div>
          ${showAllVoices ? `<label class="sf-bar-pop-chk"><input type="checkbox" id="sf-spk-all-voices" ${curInVoices ? 'checked' : ''}><span>All voice parts</span></label>` : ''}
          <div class="sf-bar-pop-acts">
            <button type="button" class="sf-ebtn" id="sf-spk-mark">Mark Spoken ✕</button>
            <button type="button" class="sf-ebtn" id="sf-spk-sung">Make Sung</button>
          </div>
        </div>
      `;
      const pop = document.createElement('div');
      pop.className = 'sf-meter-pop sf-bar-pop';
      pop.innerHTML = html;
      const rRoot = rootEl.getBoundingClientRect();
      const rBtn = anchorBtn.getBoundingClientRect();
      rootEl.appendChild(pop);
      const popRect = pop.getBoundingClientRect();
      const pos = window.SF_LAYOUT.clampPopoverPosition(rRoot, rBtn, popRect.width, popRect.height);
      pop.style.top = `${pos.top}px`;
      pop.style.left = `${pos.left}px`;
      const closePop = bindBarPopoverLifecycle(rootEl, pop, anchorBtn);
      pop.querySelectorAll('[data-sf-bar-goto]').forEach(btn => {
        btn.addEventListener('click', () => {
          closePop();
          ctx.focusMeasure(Number(btn.dataset.sfBarGoto));
        });
      });
      pop.querySelector('#sf-bar-merge-prev')?.addEventListener('click', () => {
        closePop();
        applyMergeMeasures(mi - 1);
      });
      pop.querySelector('#sf-bar-merge-next')?.addEventListener('click', () => {
        closePop();
        applyMergeMeasures(mi);
      });
      pop.querySelector('#sf-bar-clear')?.addEventListener('click', () => {
        closePop();
        ctx.applyToolbarEdit('clear-bar');
      });
      pop.querySelectorAll('[data-sf-line-role]').forEach(btn => btn.addEventListener('click', () => {
        closePop();
        ctx.setLineRole(btn.dataset.sfLineRole);
      }));
      pop.querySelector('#sf-bar-delete')?.addEventListener('click', () => {
        closePop();
        applyDeleteMeasure(mi);
      });
      pop.querySelector('#sf-bar-scope')?.addEventListener('click', () => {
        if (totalStaves > 1) {
          if (state.selectedStaves.length === totalStaves) {
            state.selectedStaves = [{ partIndex: state.selectedPartIndex || 0, staff: state.selectedStaff || 1 }];
            state.selectedParts = [state.selectedPartIndex || 0];
          } else {
            state.selectedStaves = allStaves;
            state.selectedParts = Array.from({ length: state.model.parts?.length || 1 }, (_, i) => i);
          }
          ctx.renderEditBar();
          ctx.updateMeasureOverlays();
        }
        closePop();
      });
      pop.querySelector('#sf-bar-pickup')?.addEventListener('click', () => {
        closePop();
        if (typeof sfSetPickupBar !== 'function') return;
        const working = sfCloneModel(state.model);
        const res = sfSetPickupBar(working, !isPickupNow);
        if (!res || !res.changed) return;
        ctx.commitModelChange(isPickupNow ? 'Make first bar full' : 'Mark first bar as pickup', working, 0, state.selectedNoteId, false);
      });
      const applySpokenRange = (forceSpoken) => {
        if (typeof sfSetSpokenRange !== 'function') return;
        const fromIn = pop.querySelector('#sf-spk-from');
        const toIn = pop.querySelector('#sf-spk-to');
        const allChk = pop.querySelector('#sf-spk-all-voices');
        let f = Math.max(1, Math.min(totalMeasures, parseInt(fromIn?.value, 10) || (mi + 1)));
        let t = Math.max(1, Math.min(totalMeasures, parseInt(toIn?.value, 10) || f));
        if (f > t) { const tmp = f; f = t; t = tmp; }
        const fromIdx = f - 1;
        const toIdx = t - 1;
        const useVoices = !!(allChk && allChk.checked);
        const targets = useVoices
          ? voiceTargets.slice()
          : (state.selectedStaves?.length ? state.selectedStaves.slice() : [{ partIndex: state.selectedPartIndex || 0, staff: state.selectedStaff || 1 }]);
        const working = sfCloneModel(state.model);
        const res = sfSetSpokenRange(working, targets, fromIdx, toIdx, forceSpoken);
        if (!res || !res.ok) {
          toast('No notes in those measures.');
          return;
        }
        const firstT = targets[0] || { partIndex: 0, staff: 1 };
        state.copyRange = {
          partIndex: firstT.partIndex,
          staff: firstT.staff || 1,
          anchor: fromIdx,
          anchorPartIndex: firstT.partIndex,
          anchorStaff: firstT.staff || 1,
          start: fromIdx,
          end: toIdx
        };
        if (useVoices) {
          state.selectedStaves = targets;
          state.selectedParts = [...new Set(targets.map(x => x.partIndex))].sort((a, b) => a - b);
        }
        closePop();
        const rangeLbl = fromIdx === toIdx ? `m. ${f}` : `m. ${f}–${t}`;
        if (!res.changed) {
          toast(`Notes in ${rangeLbl} are already ${forceSpoken ? 'spoken' : 'sung'}.`);
          ctx.renderEditBar();
          ctx.updateMeasureOverlays();
          return;
        }
        ctx.commitModelChange(forceSpoken ? 'Mark passage spoken' : 'Mark passage sung', working, fromIdx, null, false);
        toast(`Marked ${res.count} note${res.count === 1 ? '' : 's'} in ${rangeLbl} as ${forceSpoken ? 'spoken' : 'sung'}.`);
      };
      pop.querySelector('#sf-spk-mark')?.addEventListener('click', () => applySpokenRange(true));
      pop.querySelector('#sf-spk-sung')?.addEventListener('click', () => applySpokenRange(false));
    }

    function toggleFillSongPopover(anchorBtn) {
      if (!anchorBtn) { ctx.matchReviewLyrics(false); return; }
      const html = `
        <div class="sf-meter-head sf-fill-song-head">Best for simple music only</div>
        <p class="sf-fill-song-copy">Going note by note with <strong>Tab</strong> autocomplete is more accurate — filling the whole song can misalign syllables on busier rhythms. Unsure syllables will be marked in amber to check.</p>
        <div class="sf-fill-song-acts">
          <button type="button" class="sf-btn primary" id="sf-fill-song-go">Fill whole song</button>
          <button type="button" class="sf-btn" id="sf-fill-song-cancel">Use Tab autocomplete</button>
        </div>
      `;
      openBarPopover(anchorBtn, 'sf-fill-song-pop', 308, html, (pop, closePop) => {
        pop.querySelector('#sf-fill-song-go')?.addEventListener('click', () => {
          closePop();
          ctx.matchReviewLyrics(false);
        });
        pop.querySelector('#sf-fill-song-cancel')?.addEventListener('click', () => {
          closePop();
          state.autoSuggestLyrics = true;
          ctx.renderEditBar();
          if (state.jobId && client && !state.lyricPass && !state.lyricSuggestions.size) {
            ctx.matchReviewLyrics(true);
          } else {
            const target = ctx.getLyricStartTarget();
            if (target) ctx.openInlineLyricEditor(target.noteId, target.verse);
            toast('Tip: Press Tab to accept each suggested lyric syllable.');
          }
        });
      });
    }

    return {
      closeBarPopovers,
      bindBarPopoverLifecycle,
      openBarPopover,
      applyMeterChange,
      removeMeterChange,
      toggleNotesMorePopover,
      toggleDeleteBarPopover,
      toggleWordsSongPopover,
      toggleClearLyricsPopover,
      toggleStackPreviewPopover,
      applyInsertMeasure,
      applyDeleteMeasure,
      applyMergeMeasures,
      toggleBarPopover,
      toggleFillSongPopover
    };
  }

  if (typeof window !== 'undefined') window.sfCreateScanPopovers = sfCreateScanPopovers;
  else if (typeof globalThis !== 'undefined') globalThis.sfCreateScanPopovers = sfCreateScanPopovers;
})();
