'use strict';

// Scan & Fix repeat/roadmap, meter, tempo, key, staves, and clef popovers.
// Extracted from web/scan-ui.js; loaded before web/scan-ui.js via SCAN_FIX_FILES.

(function () {
  function sfCreateScanBarPopovers(ctx) {
    const { host, state } = ctx;
    const { hEsc, getEnclosingRepeatTimes } = window.SF_UI_HELPERS;

    function toggleRepeatPopover(anchorBtn) {
      if (!state.model || typeof sfSetMeasureRepeat !== 'function') return;
      const rootEl = host.querySelector('.sf-root') || host;
      const wasOpen = !!rootEl.querySelector('.sf-repeat-pop');
      ctx.closeBarPopovers(rootEl);
      if (wasOpen) return;

      const mi = state.activeMeasure || 0;
      const pi = state.selectedPartIndex || 0;
      const pop = document.createElement('div');
      pop.className = 'sf-meter-pop sf-repeat-pop';

      const rRoot = rootEl.getBoundingClientRect();
      const rBtn = anchorBtn.getBoundingClientRect();
      rootEl.appendChild(pop);
      const placeRepeatPop = () => {
        const popRect = pop.getBoundingClientRect();
        const pos = window.SF_LAYOUT.clampPopoverPosition(rRoot, rBtn, popRect.width, popRect.height);
        pop.style.top = `${pos.top}px`;
        pop.style.left = `${pos.left}px`;
      };
      ctx.bindBarPopoverLifecycle(rootEl, pop, anchorBtn);

      const ROADMAP_ITEMS = [
        ['segno', 'Segno'],
        ['coda', 'Coda'],
        ['dc_fine', 'D.C. al Fine'],
        ['dc_coda', 'D.C. al Coda'],
        ['ds_fine', 'D.S. al Fine'],
        ['ds_coda', 'D.S. al Coda'],
        ['to_coda', 'To Coda'],
        ['fine', 'Fine']
      ];

      const renderRepeatPop = () => {
        if (!state.model) return;
        const m0 = state.model.parts?.[0]?.measures?.[mi];
        const roadmap = typeof sfGetMeasureRoadmap === 'function'
          ? sfGetMeasureRoadmap(state.model, mi)
          : { fwd: !!(m0?.repeats?.fwd), back: Number(m0?.repeats?.back) || 0, ending: '', marks: [] };
        const backCount = Number(roadmap.back) || 0;
        const curEnding = roadmap.ending || '';
        const activeMarks = new Set((roadmap.marks || []).map(mk => mk.kind));
        const hasBarRoadmap = !!(roadmap.fwd || backCount >= 2 || curEnding || activeMarks.size > 0);
        const partName = state.model.parts?.[pi]?.name || `Part ${pi + 1}`;
        const numParts = state.model.parts?.length || 1;
        const rule = typeof sfGetPartPassRuleAt === 'function'
          ? sfGetPartPassRuleAt(state.model, pi, mi)
          : null;
        const maxTimes = Math.max(4, Math.min(6, Math.max(getEnclosingRepeatTimes(state.model, mi), backCount >= 2 ? backCount : 0)));
        const isPassChecked = (k) => {
          if (!rule || rule.resetPasses) return true;
          if (Array.isArray(rule.passes)) return rule.passes.includes(k);
          if (rule.fromPass) return k >= rule.fromPass;
          return true;
        };

        const quickRules = [
          { key: 'every', lbl: 'Every time', on: !rule },
          { key: 'p1', lbl: '1st time only', on: !!(rule?.passes?.length === 1 && rule.passes[0] === 1), rule: { passes: [1] } },
          { key: 'p2', lbl: '2nd time only', on: !!(rule?.passes?.length === 1 && rule.passes[0] === 2), rule: { passes: [2] } },
          { key: 'f2', lbl: '2nd time+', on: rule?.fromPass === 2, rule: { fromPass: 2 } },
          { key: 'f3', lbl: '3rd time+', on: rule?.fromPass === 3, rule: { fromPass: 3 } },
          { key: 'all', lbl: 'All voices', on: !!rule?.resetPasses, rule: { resetPasses: true } }
        ];

        const endings = [
          ['', 'None'],
          ['1', '1.'],
          ['2', '2.'],
          ['1, 2', '1., 2.']
        ];

        const repeatHtml = `
          <div class="sf-meter-head">Repeats &amp; Roadmap · m. ${hEsc(mi + 1)}</div>
          <div class="sf-rep-row">
            <div class="sf-rep-lbl">Repeat barlines</div>
            <div class="sf-rep-pills">
              <button type="button" class="sf-ebtn ${roadmap.fwd ? 'on' : ''}" id="sf-rep-fwd" aria-pressed="${!!roadmap.fwd}">|: Start repeat</button>
              <button type="button" class="sf-ebtn danger" id="sf-rep-clear" ${roadmap.fwd || backCount >= 2 ? '' : 'disabled'}>Remove repeat</button>
            </div>
            <div class="sf-rep-lbl">:| End repeat</div>
            <div class="sf-rep-pills">
              ${[[0, 'Off'], [2, '2×'], [3, '3×'], [4, '4×']].map(([n, lbl]) =>
                `<button type="button" class="sf-ebtn ${backCount === n ? 'on' : ''}" data-sf-rtimes="${hEsc(n)}" aria-pressed="${backCount === n}">${hEsc(lbl)}</button>`
              ).join('')}
            </div>
          </div>
          ${typeof sfSetMeasureEnding === 'function' ? `
          <div class="sf-pop-divider"></div>
          <div class="sf-rep-row">
            <div class="sf-rep-lbl">Endings (voltas)</div>
            <div class="sf-rep-pills">
              ${endings.map(([val, lbl]) =>
                `<button type="button" class="sf-ebtn ${curEnding === val ? 'on' : ''}" data-sf-rending="${hEsc(val)}" aria-pressed="${curEnding === val}">${hEsc(lbl)}</button>`
              ).join('')}
            </div>
          </div>` : ''}
          ${typeof sfSetMeasureRoadmapMark === 'function' ? `
          <div class="sf-pop-divider"></div>
          <div class="sf-rep-row">
            <div class="sf-rep-lbl">Roadmap jumps &amp; signs</div>
            <div class="sf-rep-grid">
              ${ROADMAP_ITEMS.map(([kind, lbl]) => {
                const on = activeMarks.has(kind);
                return `<button type="button" class="sf-ebtn ${on ? 'on' : ''}" data-sf-rmark="${hEsc(kind)}" aria-pressed="${on}">${hEsc(lbl)}</button>`;
              }).join('')}
            </div>
          </div>` : ''}
          ${typeof sfClearMeasureRoadmap === 'function' ? `
          <div class="sf-pop-divider"></div>
          <div class="sf-bar-pop-acts">
            <button type="button" class="sf-ebtn danger" id="sf-rm-erase-bar" ${hasBarRoadmap ? '' : 'disabled'}>Erase roadmap in bar</button>
            <button type="button" class="sf-ebtn danger" id="sf-rm-clear-all">Clear all roadmap</button>
          </div>` : ''}
          ${numParts > 1 ? `
          <div class="sf-pop-divider"></div>
          <div class="sf-rep-row">
            <div class="sf-rep-lbl">${hEsc(partName)} plays on</div>
            <div class="sf-rep-pills">
              ${quickRules.map(q =>
                `<button type="button" class="sf-ebtn ${q.on ? 'on' : ''}" data-sf-rrule="${hEsc(q.key)}">${hEsc(q.lbl)}</button>`
              ).join('')}
            </div>
            <div class="sf-rep-checks">
              ${Array.from({ length: maxTimes }, (_, idx) => {
                const k = idx + 1;
                return `<label class="sf-rep-chk"><input type="checkbox" data-sf-rpass="${hEsc(k)}" ${isPassChecked(k) ? 'checked' : ''}><span>${hEsc(k)}</span></label>`;
              }).join('')}
            </div>
          </div>` : ''}
        `;
        pop.innerHTML = repeatHtml;

        pop.querySelector('#sf-rep-fwd')?.addEventListener('click', () => {
          const working = sfCloneModel(state.model);
          const next = !roadmap.fwd;
          sfSetMeasureRepeat(working, mi, { fwd: next });
          ctx.commitModelChange(next ? `Start repeat m. ${mi + 1}` : `Remove start repeat m. ${mi + 1}`, working, mi, undefined, false);
          renderRepeatPop();
        });
        pop.querySelector('#sf-rep-clear')?.addEventListener('click', () => {
          const working = sfCloneModel(state.model);
          sfSetMeasureRepeat(working, mi, { fwd: false, back: 0 });
          if (state.selectedRoadmap?.measureIndex === mi && String(state.selectedRoadmap.type || '').startsWith('repeat-')) {
            state.selectedRoadmap = null;
          }
          ctx.commitModelChange(`Remove repeat m. ${mi + 1}`, working, mi, undefined, false);
          renderRepeatPop();
        });
        pop.querySelectorAll('[data-sf-rtimes]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const n = Number(btn.dataset.sfRtimes) || 0;
            const working = sfCloneModel(state.model);
            sfSetMeasureRepeat(working, mi, { back: n });
            if (!n && state.selectedRoadmap?.measureIndex === mi && state.selectedRoadmap.type === 'repeat-back') {
              state.selectedRoadmap = null;
            }
            ctx.commitModelChange(n ? `End repeat ${n}× m. ${mi + 1}` : `Remove end repeat m. ${mi + 1}`, working, mi, undefined, false);
            renderRepeatPop();
          });
        });
        pop.querySelectorAll('[data-sf-rending]').forEach((btn) => {
          btn.addEventListener('click', () => {
            if (typeof sfSetMeasureEnding !== 'function') return;
            const val = btn.dataset.sfRending || '';
            const working = sfCloneModel(state.model);
            if (!sfSetMeasureEnding(working, mi, val)) return;
            if (!val && state.selectedRoadmap?.measureIndex === mi && state.selectedRoadmap.type === 'ending') {
              state.selectedRoadmap = null;
            }
            ctx.commitModelChange(val ? `Ending ${val}. m. ${mi + 1}` : `Remove ending m. ${mi + 1}`, working, mi, undefined, false);
            renderRepeatPop();
          });
        });
        pop.querySelectorAll('[data-sf-rmark]').forEach((btn) => {
          btn.addEventListener('click', () => {
            if (typeof sfSetMeasureRoadmapMark !== 'function') return;
            const kind = btn.dataset.sfRmark;
            const next = !activeMarks.has(kind);
            const item = ROADMAP_ITEMS.find(([k]) => k === kind);
            const working = sfCloneModel(state.model);
            if (!sfSetMeasureRoadmapMark(working, mi, kind, next)) return;
            if (!next && state.selectedRoadmap?.measureIndex === mi && state.selectedRoadmap.type === 'mark' && state.selectedRoadmap.val === kind) {
              state.selectedRoadmap = null;
            }
            ctx.commitModelChange(`${next ? 'Add' : 'Remove'} ${item ? item[1] : kind} m. ${mi + 1}`, working, mi, undefined, false);
            renderRepeatPop();
          });
        });
        pop.querySelector('#sf-rm-erase-bar')?.addEventListener('click', () => {
          if (typeof sfClearMeasureRoadmap !== 'function') return;
          const working = sfCloneModel(state.model);
          if (!sfClearMeasureRoadmap(working, mi, 'bar')) return;
          if (state.selectedRoadmap?.measureIndex === mi) state.selectedRoadmap = null;
          ctx.commitModelChange(`Erase roadmap m. ${mi + 1}`, working, mi, undefined, false);
          renderRepeatPop();
        });
        pop.querySelector('#sf-rm-clear-all')?.addEventListener('click', () => {
          if (typeof sfClearMeasureRoadmap !== 'function') return;
          const working = sfCloneModel(state.model);
          if (!sfClearMeasureRoadmap(working, mi, 'all')) {
            toast('No repeats or roadmap markings to clear.');
            return;
          }
          state.selectedRoadmap = null;
          ctx.commitModelChange('Clear all roadmap', working, mi, undefined, false);
          toast('Cleared all repeats, endings, and roadmap signs. Undo with ⌘Z.');
          renderRepeatPop();
        });
        pop.querySelectorAll('[data-sf-rrule]').forEach((btn) => {
          btn.addEventListener('click', () => {
            if (typeof sfSetPartPassRule !== 'function') return;
            const item = quickRules.find(q => q.key === btn.dataset.sfRrule);
            const working = sfCloneModel(state.model);
            sfSetPartPassRule(working, pi, mi, item && item.rule ? item.rule : null);
            ctx.commitModelChange(`${partName} ${item ? item.lbl : 'every time'} m. ${mi + 1}`, working, mi, undefined, false);
            renderRepeatPop();
          });
        });
        pop.querySelectorAll('[data-sf-rpass]').forEach((chk) => {
          chk.addEventListener('change', () => {
            if (typeof sfSetPartPassRule !== 'function') return;
            const checked = Array.from(pop.querySelectorAll('[data-sf-rpass]'))
              .filter(el => el.checked)
              .map(el => Number(el.dataset.sfRpass))
              .sort((a, b) => a - b);
            if (!checked.length) {
              chk.checked = true;
              toast('Pick at least one pass.');
              return;
            }
            const working = sfCloneModel(state.model);
            const nextRule = checked.length === maxTimes ? null : { passes: checked };
            sfSetPartPassRule(working, pi, mi, nextRule);
            ctx.commitModelChange(`${partName} pass rule m. ${mi + 1}`, working, mi, undefined, false);
            renderRepeatPop();
          });
        });
      };

      renderRepeatPop();
      placeRepeatPop();
    }

    function toggleMeterPopover(anchorBtn) {
      if (!state.model || typeof sfGetEffectiveTimeSig !== 'function') return;
      const mi = state.activeMeasure || 0;
      const cur = sfGetEffectiveTimeSig(state.model, mi);
      const presets = ['2/4', '3/4', '4/4', '5/4', '6/4', '2/2', '3/2', '3/8', '6/8', '9/8', '12/8'];
      const html = `
        <div class="sf-meter-head">Time signature · bar ${hEsc(mi + 1)}</div>
        ${mi > 0 ? `<label class="sf-meter-scope"><input type="checkbox" id="sf-meter-baronly" checked> This bar only (bar ${hEsc(mi + 1)})</label>` : '<p class="sf-clef-note">Starts at bar 1 and affects later bars until the next time change.</p>'}
        <div class="sf-meter-grid">
          ${presets.map(p => {
            const on = p === `${cur.beats}/${cur.beatType}`;
            return `<button type="button" class="sf-ebtn ${on ? 'on' : ''}" data-sf-mp="${hEsc(p)}">${hEsc(p)}</button>`;
          }).join('')}
        </div>
        <div class="sf-meter-custom">
          <input type="number" id="sf-meter-beats" min="1" max="32" value="${hEsc(cur.beats)}" aria-label="Beats per measure">
          <span>/</span>
          <input type="number" id="sf-meter-type" min="1" max="32" value="${hEsc(cur.beatType)}" aria-label="Beat unit">
          <button type="button" class="sf-btn sf-btn-primary" id="sf-meter-apply">Apply</button>
        </div>
        ${mi > 0 && cur.explicit ? '<button type="button" class="sf-btn sf-btn-danger sf-meter-rem" id="sf-meter-remove">Remove change</button>' : ''}
      `;
      ctx.openBarPopover(anchorBtn, 'sf-meter-pop', 256, html, (pop, closePop) => {
        const isBarOnly = () => !!(pop.querySelector('#sf-meter-baronly')?.checked);
        pop.querySelectorAll('[data-sf-mp]').forEach((b) => {
          b.addEventListener('click', () => {
            const [bts, bty] = b.dataset.sfMp.split('/').map(Number);
            closePop();
            ctx.applyMeterChange(mi, bts, bty, isBarOnly());
          });
        });
        pop.querySelector('#sf-meter-apply')?.addEventListener('click', () => {
          const bts = Number(pop.querySelector('#sf-meter-beats')?.value || 4);
          const bty = Number(pop.querySelector('#sf-meter-type')?.value || 4);
          closePop();
          ctx.applyMeterChange(mi, bts, bty, isBarOnly());
        });
        pop.querySelector('#sf-meter-remove')?.addEventListener('click', () => {
          closePop();
          ctx.removeMeterChange(mi);
        });
      });
    }

    function toggleTempoPopover(anchorBtn) {
      if (!state.model || typeof sfGetMeasureTempo !== 'function') return;
      const mi = state.activeMeasure || 0;
      const cur = sfGetMeasureTempo(state.model, mi);
      let selUnit = cur.beatUnit || 'quarter';
      let selDot = !!cur.beatUnitDot;
      const presets = [60, 72, 84, 96, 108, 120, 132, 144];
      const units = [
        { unit: 'quarter', dot: false, lbl: '♩' },
        { unit: 'quarter', dot: true, lbl: '♩.' },
        { unit: 'half', dot: false, lbl: '𝅗𝅥' },
        { unit: 'eighth', dot: false, lbl: '♪' }
      ];
      const html = `
        <div class="sf-meter-head">Tempo · bar ${hEsc(mi + 1)}</div>
        <p class="sf-clef-note">Starts at bar ${hEsc(mi + 1)} and affects later bars until the next tempo change.</p>
        <div class="sf-tempo-bpm">
          <button type="button" class="sf-ebtn" data-sf-tbpm="-5">−5</button>
          <input type="number" id="sf-tempo-bpm" min="20" max="300" value="${hEsc(cur.bpm)}" aria-label="Beats per minute">
          <button type="button" class="sf-ebtn" data-sf-tbpm="5">+5</button>
        </div>
        <div class="sf-meter-grid">
          ${presets.map(p => `<button type="button" class="sf-ebtn ${p === cur.bpm ? 'on' : ''}" data-sf-tp="${hEsc(p)}">${hEsc(p)}</button>`).join('')}
        </div>
        <div class="sf-tempo-units">
          ${units.map((u, idx) => {
            const on = u.unit === selUnit && u.dot === selDot;
            return `<button type="button" class="sf-ebtn ${on ? 'on' : ''}" data-sf-tu="${hEsc(idx)}">${hEsc(u.lbl)}</button>`;
          }).join('')}
        </div>
        <input type="text" class="sf-tempo-lbl" id="sf-tempo-lbl" value="${hEsc(cur.label || '')}" placeholder="Optional marking (e.g. Slowly, Allegro)">
        <div class="sf-tempo-chips">
          ${['Slowly', 'Moderato', 'Allegro'].map(c => `<button type="button" class="sf-ebtn" data-sf-tc="${hEsc(c)}">${hEsc(c)}</button>`).join('')}
        </div>
        <div class="sf-tempo-acts">
          <button type="button" class="sf-btn sf-btn-primary" id="sf-tempo-apply">Apply</button>
          ${cur.explicit ? '<button type="button" class="sf-btn sf-btn-danger" id="sf-tempo-remove">Remove tempo</button>' : ''}
        </div>
      `;
      ctx.openBarPopover(anchorBtn, 'sf-tempo-pop', 270, html, (pop, closePop) => {
        const bpmIn = pop.querySelector('#sf-tempo-bpm');
        const lblIn = pop.querySelector('#sf-tempo-lbl');
        pop.querySelectorAll('[data-sf-tbpm]').forEach((b) => {
          b.addEventListener('click', () => {
            const next = Math.max(20, Math.min(300, Math.round(Number(bpmIn.value || 100) + Number(b.dataset.sfTbpm))));
            bpmIn.value = String(next);
          });
        });
        pop.querySelectorAll('[data-sf-tp]').forEach((b) => {
          b.addEventListener('click', () => {
            bpmIn.value = b.dataset.sfTp;
            pop.querySelectorAll('[data-sf-tp]').forEach(x => x.classList.toggle('on', x === b));
          });
        });
        pop.querySelectorAll('[data-sf-tu]').forEach((b) => {
          b.addEventListener('click', () => {
            const u = units[Number(b.dataset.sfTu)];
            if (!u) return;
            selUnit = u.unit;
            selDot = u.dot;
            pop.querySelectorAll('[data-sf-tu]').forEach(x => x.classList.toggle('on', x === b));
          });
        });
        pop.querySelectorAll('[data-sf-tc]').forEach((b) => {
          b.addEventListener('click', () => { lblIn.value = b.dataset.sfTc; });
        });
        pop.querySelector('#sf-tempo-apply')?.addEventListener('click', () => {
          if (typeof sfSetMeasureTempo !== 'function') return;
          const bpm = Math.max(20, Math.min(300, Math.round(Number(bpmIn.value) || 100)));
          const label = (lblIn.value || '').trim();
          const working = sfCloneModel(state.model);
          if (sfSetMeasureTempo(working, mi, bpm, { beatUnit: selUnit, beatUnitDot: selDot, label })) {
            const scopeMsg = `Tempo set to ${bpm} BPM starting at bar ${mi + 1} (affects later bars until the next tempo change).`;
            state.lastTimeChange = scopeMsg;
            ctx.commitModelChange(`Tempo ${bpm} BPM`, working, mi, undefined, false);
            toast(scopeMsg);
          }
          closePop();
        });
        pop.querySelector('#sf-tempo-remove')?.addEventListener('click', () => {
          if (typeof sfRemoveMeasureTempo !== 'function') return;
          const working = sfCloneModel(state.model);
          if (sfRemoveMeasureTempo(working, mi)) {
            const scopeMsg = `Removed tempo at bar ${mi + 1} (follows earlier tempo).`;
            state.lastTimeChange = scopeMsg;
            ctx.commitModelChange('Remove tempo', working, mi, undefined, false);
            toast(scopeMsg);
          }
          closePop();
        });
      });
    }

    function toggleKeyPopover(anchorBtn) {
      if (!state.model || typeof sfGetEffectiveKeySig !== 'function') return;
      const mi = state.activeMeasure || 0;
      const cur = sfGetEffectiveKeySig(state.model, mi);
      const flats = [[-7, '7♭ C♭'], [-6, '6♭ G♭'], [-5, '5♭ D♭'], [-4, '4♭ A♭'], [-3, '3♭ E♭'], [-2, '2♭ B♭'], [-1, '1♭ F']];
      const sharps = [[1, '1♯ G'], [2, '2♯ D'], [3, '3♯ A'], [4, '4♯ E'], [5, '5♯ B'], [6, '6♯ F♯'], [7, '7♯ C♯']];
      const html = `
        <div class="sf-meter-head">Key signature · bar ${hEsc(mi + 1)}</div>
        <p class="sf-clef-note">Starts at bar ${hEsc(mi + 1)} and affects later bars until the next key change.</p>
        <div class="sf-key-grid">
          ${flats.map(([f, lbl]) => `<button type="button" class="sf-ebtn ${cur.fifths === f ? 'on' : ''}" data-sf-kf="${hEsc(f)}">${hEsc(lbl)}</button>`).join('')}
        </div>
        <button type="button" class="sf-ebtn sf-key-zero ${cur.fifths === 0 ? 'on' : ''}" data-sf-kf="0">0 C / Am</button>
        <div class="sf-key-grid">
          ${sharps.map(([f, lbl]) => `<button type="button" class="sf-ebtn ${cur.fifths === f ? 'on' : ''}" data-sf-kf="${hEsc(f)}">${hEsc(lbl)}</button>`).join('')}
        </div>
        <label class="sf-meter-scope"><input type="checkbox" id="sf-key-match" checked> Match unmarked notes to new key</label>
        ${mi > 0 && cur.explicit ? '<button type="button" class="sf-btn sf-btn-danger sf-meter-rem" id="sf-key-remove">Remove change</button>' : ''}
      `;
      ctx.openBarPopover(anchorBtn, 'sf-key-pop', 280, html, (pop, closePop) => {
        pop.querySelectorAll('[data-sf-kf]').forEach((b) => {
          b.addEventListener('click', () => {
            if (typeof sfSetMeasureKeySig !== 'function') return;
            const fifths = Number(b.dataset.sfKf);
            const updateUnmarkedPitches = !!pop.querySelector('#sf-key-match')?.checked;
            const working = sfCloneModel(state.model);
            if (sfSetMeasureKeySig(working, mi, fifths, { updateUnmarkedPitches })) {
              const scopeMsg = `Key set to ${b.textContent} starting at bar ${mi + 1} (affects later bars until the next key change).`;
              state.lastTimeChange = scopeMsg;
              ctx.commitModelChange(`Key ${b.textContent}`, working, mi, undefined, false);
              toast(scopeMsg);
            }
            closePop();
          });
        });
        pop.querySelector('#sf-key-remove')?.addEventListener('click', () => {
          if (typeof sfRemoveMeasureKeySig !== 'function') return;
          const working = sfCloneModel(state.model);
          if (sfRemoveMeasureKeySig(working, mi)) {
            const scopeMsg = `Removed key change at bar ${mi + 1} (follows earlier key).`;
            state.lastTimeChange = scopeMsg;
            ctx.commitModelChange('Remove key change', working, mi, undefined, false);
            toast(scopeMsg);
          }
          closePop();
        });
      });
    }

    // Where a new clef would start: the clef that is selected, the selected note, or the current bar.
    function clefPlace() {
      const c = state.selectedClef;
      if (c) return sfClefPlace(state.model, { ...c, entryId: c.kind === 'mid' ? c.entryId : undefined });
      const found = state.selectedNoteId && sfFindEntry(state.model, state.selectedNoteId);
      if (found) return sfClefPlace(state.model, { partIndex: found.partIndex, measureIndex: found.measureIndex, staff: found.entry.staff, noteId: found.entry.id });
      return sfClefPlace(state.model, { partIndex: state.selectedPartIndex || 0, measureIndex: state.activeMeasure || 0, staff: state.selectedStaff || 1 });
    }

    // Redrawing the toolbar would take the name box away mid-word, so the next letters edited the music,
    // and would take a button away between its press and its click. renderEditBar waits for data-naming to go.
    function keepToolbarWhileNaming(bar, input, rename) {
      let pressed = null;
      input.addEventListener('focus', () => { pressed = null; input.dataset.naming = ''; });
      input.addEventListener('blur', ev => {
        delete input.dataset.naming;
        // A menu being opened, or the next control reached with Tab, has to stay too.
        if (!pressed && !bar.contains(ev.relatedTarget)) ctx.renderEditBar();
      });
      bar.onmousedown = ev => {
        if (!('naming' in input.dataset)) return;
        pressed = ev.target.closest('select');
        if (!ev.target.closest('button')) return;
        ev.preventDefault();
        rename();
        window.addEventListener('mouseup', () => setTimeout(() => input.blur()), { once: true, capture: true });
      };
    }

    // Whole staves, for lines the scan missed or split in two (web/scan-staves.js).
    // The Staves tab and its All staves panel share these controls. close shuts the panel first.
    function bindStaffTools(pop, active, close = () => { }) {
      const change = (label, message, edit) => {
        const working = sfCloneModel(state.model);
        const res = edit(working);
        if (!res.ok) { toast(res.reason); return; }
        if (!res.changed) return;
        ctx.stopPlayback();
        ctx.closeInlineEditor();
        ctx.clearSelection();
        state.selectedPartIndex = res.partIndex;
        state.selectedStaff = 1;
        state.selectedStaves = [{ partIndex: res.partIndex, staff: 1 }];
        ctx.updateCopyRange(res.partIndex, 1, state.activeMeasure || 0, false);
        ctx.commitModelChange(label, working, undefined, null, false);
        toast(`${message} Undo with ⌘Z.`);
      };
      const nameOf = i => state.model.parts[i].name || 'staff';
      const acts = {
        up: i => change('Move staff', `Moved ${nameOf(i)} up.`, w => sfMoveStaff(w, i, -1)),
        down: i => change('Move staff', `Moved ${nameOf(i)} down.`, w => sfMoveStaff(w, i, 1)),
        delete: i => change('Delete staff', `Deleted ${nameOf(i)}.`, w => sfDeleteStaff(w, i)),
        'add-above': (i, clef) => change('Add staff', 'Added an empty staff.', w => sfAddStaff(w, active, { clef })),
        'add-below': (i, clef) => change('Add staff', 'Added an empty staff.', w => sfAddStaff(w, active + 1, { clef })),
        combine: (i, clef, into) => change('Combine staves', `Combined ${nameOf(active)} with ${nameOf(into)}.`, w => sfCombineStaves(w, active, into))
      };
      const clefBox = pop.querySelector('[data-sf-staff-clef]');
      if (!clefBox) return;   // another tab is open
      clefBox.value = state.newStaffClef || 'treble';
      clefBox.addEventListener('change', () => { state.newStaffClef = clefBox.value; });
      const intoSel = pop.querySelector('[data-sf-staff-into]');
      const combineBtn = pop.querySelector('[data-sf-staff-act="combine"]');
      if (intoSel && combineBtn) {
        const syncCombineLabel = () => {
          const targetName = intoSel.selectedOptions?.[0]?.textContent?.trim() || 'staff';
          const srcName = nameOf(active);
          combineBtn.textContent = `Combine ${srcName} with ${targetName}`;
          combineBtn.setAttribute('aria-label', `Combine ${srcName} with ${targetName}`);
        };
        intoSel.addEventListener('change', syncCombineLabel);
        syncCombineLabel();
      }
      pop.querySelectorAll('[data-sf-staff-act]').forEach(b => b.addEventListener('click', (ev) => {
        const act = b.dataset.sfStaffAct;
        const idx = Number(b.dataset.i);
        if (act === 'delete') {
          ev.stopPropagation();
          const staffName = nameOf(idx);
          const barCount = state.model.parts?.[idx]?.measures?.length || 0;
          close();
          const anchor = pop.id === 'sf-editbar' ? b : (host.querySelector('[data-sf-pop="staves"]') || host.querySelector('#sf-editbar'));
          ctx.openBarPopover(anchor, 'sf-del-staff-pop', 290, `
            <div class="sf-meter-head">Delete “${hEsc(staffName)}”?</div>
            <p class="sf-clef-note">Removes the ${hEsc(staffName)} staff across all ${hEsc(barCount)} bar${barCount === 1 ? '' : 's'}. Other staves stay untouched, and you can undo with ⌘Z.</p>
            <div class="sf-save-choice-acts">
              <button type="button" class="sf-btn danger sf-save-choice-btn" data-sf-confirm-del-staff="${hEsc(idx)}">Delete ${hEsc(staffName)}</button>
              <button type="button" class="sf-btn sf-save-choice-btn" id="sf-cancel-del-staff">Cancel</button>
            </div>`, (cPop, closeConfirm) => {
            cPop.querySelector('[data-sf-confirm-del-staff]')?.addEventListener('click', () => {
              closeConfirm();
              acts.delete(idx);
            });
            cPop.querySelector('#sf-cancel-del-staff')?.addEventListener('click', closeConfirm);
            cPop.querySelector('[data-sf-confirm-del-staff]')?.focus({ preventScroll: true });
          });
          return;
        }
        const clef = clefBox.value;
        const into = Number(pop.querySelector('[data-sf-staff-into]')?.value);
        close();
        acts[act](idx, clef, into);
      }));
      pop.querySelectorAll('[data-sf-staff-name]').forEach(input => {
        let saved = input.value;
        const rename = () => {
          if (input.value === saved) return;
          saved = input.value;
          const i = Number(input.dataset.sfStaffName);
          change('Rename staff', `Renamed ${nameOf(i)}.`, w => sfRenameStaff(w, i, input.value));
        };
        input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
        input.addEventListener('change', rename);
        if (pop.id === 'sf-editbar') keepToolbarWhileNaming(pop, input, rename);
      });
    }

    function toggleStavesPopover(anchor) {
      if (!state.model) return;
      const active = Math.min(state.selectedPartIndex || 0, state.model.parts.length - 1);
      ctx.openBarPopover(anchor, 'sf-staves-pop', 340, sfStavesPanelHtml(state.model, active, hEsc),
        (pop, closePop) => bindStaffTools(pop, active, closePop));
    }

    function toggleClefPopover(anchor) {
      if (!state.model) return;
      const at = clefPlace();
      const part = state.model.parts[at.partIndex];
      const hand = (part.staves || 1) === 2 ? (at.staff === 2 ? ', lower staff' : ', upper staff') : '';
      const where = `m. ${at.measureIndex + 1}${at.noteId ? ', from the selected note' : ''} · ${part.name || 'Part'}${hand}`;
      const change = (label, message, edit) => {
        const working = sfCloneModel(state.model);
        if (!edit(working)) return;
        state.selectedClef = null;
        ctx.commitModelChange(label, working, at.measureIndex, undefined, false);
        toast(message);
      };
      ctx.openBarPopover(anchor, 'sf-clef-pop', 280, sfClefPopHtml(state.model, at, where, hEsc), (pop, closePop) => {
        pop.querySelectorAll('[data-sf-clef]').forEach((b) => {
          b.addEventListener('click', () => {
            const clef = SF_CLEF_CHOICES.find(c => c.id === b.dataset.sfClef);
            const keepNames = !pop.querySelector('#sf-clef-lines').checked;
            closePop();
            const scopeMsg = `Clef set to ${clef.label} starting at bar ${at.measureIndex + 1} (affects later bars until the next clef change).`;
            state.lastTimeChange = scopeMsg;
            change(`Clef ${clef.label}`, `${scopeMsg} Undo with ⌘Z.`,
              w => sfSetClef(w, at, clef, keepNames).changed);
          });
        });
        pop.querySelector('#sf-clef-remove')?.addEventListener('click', () => {
          closePop();
          const scopeMsg = `Removed clef change at bar ${at.measureIndex + 1} (follows earlier clef).`;
          state.lastTimeChange = scopeMsg;
          change('Remove clef', scopeMsg,
            w => sfRemoveMeasureClef(w, { ...at, kind: at.entryId ? 'mid' : 'attr' }));
        });
      });
    }

    return {
      toggleRepeatPopover,
      toggleMeterPopover,
      toggleTempoPopover,
      toggleKeyPopover,
      clefPlace,
      bindStaffTools,
      keepToolbarWhileNaming,
      toggleStavesPopover,
      toggleClefPopover
    };
  }

  if (typeof window !== 'undefined') window.sfCreateScanBarPopovers = sfCreateScanBarPopovers;
  else if (typeof globalThis !== 'undefined') globalThis.sfCreateScanBarPopovers = sfCreateScanBarPopovers;
})();
