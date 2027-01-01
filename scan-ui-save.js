'use strict';

// Scan & Fix verified save-to-Library, job restoration, Library score loading, and close prompt.
// Extracted from web/scan-ui.js; loaded before web/scan-ui.js via SCAN_FIX_FILES.

(function () {
  function sfCreateScanSave(ctx) {
    const { host, state, winState, client, onChange } = ctx;
    const { hEsc, slugFileName, friendlyStage, formatSpokenCuesWarning } = window.SF_UI_HELPERS;

    // The Library score this one was opened from or last saved as, when it is a kind that can be written.
    function savedOriginal() {
      const id = state.savedFileId || winState.sourceFileId;
      const file = typeof S !== 'undefined' && id ? S.files?.[id] : null;
      return file && /\.(mxl|musicxml|xml)$/i.test(file.name) ? { id, file, title: file.name.replace(/\.[^.]+$/, '') } : null;
    }

    // Save: a score that is already in the Library asks whether to update it or keep both.
    function handleSaveClick() {
      const original = savedOriginal();
      if (!original || !state.saveGate?.canSave()) return handleSaveToLibrary();
      ctx.openBarPopover(host.querySelector('#sf-save-btn'), 'sf-save-pop', 310, `
        <div class="sf-meter-head">Save to Library</div>
        <div class="sf-save-fname" title="${hEsc(original.file.name)}">${hEsc(original.file.name)}</div>
        <p class="sf-clef-note">Updating replaces this score everywhere it is used in your Library. Saving a copy leaves the original untouched.</p>
        <div class="sf-save-choice-acts">
          <button type="button" class="sf-btn sf-save-choice-btn" data-sf-save="update">Update Library score</button>
          <button type="button" class="sf-btn sf-save-choice-btn" data-sf-save="copy">Save a copy</button>
        </div>`, (pop, closePop) => {
        pop.querySelectorAll('[data-sf-save]').forEach((b) => {
          b.addEventListener('click', () => { closePop(); handleSaveToLibrary(b.dataset.sfSave === 'update'); });
        });
        pop.querySelector('button').focus({ preventScroll: true });
      });
    }

    // A name no other Library score has: "Song", then "Song (copy)", "Song (copy 2)".
    function unusedTitle(title) {
      const used = new Set(Object.values(S.files || {}).map(f => String(f?.name || '').replace(/\.[^.]+$/, '').toLowerCase()));
      let name = title;
      for (let n = 1; used.has(name.toLowerCase()); n++) name = `${title} (copy${n > 1 ? ` ${n}` : ''})`;
      return name;
    }

    // replace: write over the score this one came from, instead of adding another.
    async function handleSaveToLibrary(replace = false) {
      const original = savedOriginal();
      if (!state.saveGate?.canSave()) {
        toast('Please check and confirm every flagged measure before saving.');
        ctx.jumpToNextFlagged();
        return false;
      }
      if (client && client.isMemberSignInRequired(state.health) && !client.getMemberAuth().token) {
        toast('Please sign in as a teacher or student to save verified scores.');
        if (typeof window.HWSYNC?.openSignIn === 'function') window.HWSYNC.openSignIn();
        return false;
      }
      if (typeof storeFile !== 'function') {
        toast('Library storage is unavailable.');
        return false;
      }

      const savedBanner = host.querySelector('#sf-saved-banner');
      const errBanner = host.querySelector('#sf-save-error-banner');
      const errMsgEl = host.querySelector('#sf-save-error-msg');
      if (savedBanner) savedBanner.hidden = true;

      state.saving = true;
      ctx.updateTopBarState();

      let pendingFileObj = null;
      let pendingFileName = '';
      try {
        const typed = slugFileName(state.title || state.model.workTitle);
        // An update only renames the Library score if the title was changed here.
        const cleanTitle = !original ? typed
          : !replace ? unusedTitle(typed)
            : typed === slugFileName(state.openedTitle) ? original.title : typed;
        state.model.workTitle = cleanTitle;
        const correctedXml = sfExportMusicXml(state.model);
        const mxlBytes = sfExportMxl(state.model);
        const flaggedLog = state.saveGate.exportLog();
        const confirmedAt = new Date().toISOString();

        // An update keeps the file's kind: plain MusicXML stays readable by whatever else opens it.
        const ext = replace && original ? original.file.name.split('.').pop() : 'mxl';
        const fileName = `${cleanTitle}.${ext}`;
        const fileObj = /^mxl$/i.test(ext)
          ? new File([mxlBytes], fileName, { type: 'application/vnd.recordare.musicxml' })
          : new File([correctedXml], fileName, { type: 'application/xml' });
        pendingFileObj = fileObj;
        pendingFileName = fileName;

        if (state.jobId && client) {
          const confirmRes = await client.confirmJob(state.jobId, {
            correctedXml,
            correctedMxlBase64: client.uint8ToBase64(mxlBytes),
            title: cleanTitle,
            instrument: state.instrument,
            flaggedLog,
            confirmedAt
          });
          if (!confirmRes.ok && !confirmRes.unreachable) {
            if (confirmRes.status === 401) {
              toast('Sign in required to confirm and save this scan.');
              state.saving = false;
              ctx.updateTopBarState();
              return false;
            }
            if (confirmRes.errorCode === 'UNRESOLVED_FLAGS') {
              toast('Some flagged measures still need confirmation.');
              state.saving = false;
              ctx.updateTopBarState();
              return false;
            }
          }
        }

        const metadata = { scanVerified: true, scanInstrument: state.instrument, scanConfirmedAt: confirmedAt };
        if (winState.songAnswers) metadata.songAnswers = winState.songAnswers;
        const fileId = await storeFile(fileObj, replace && original ? original.id : undefined, {
          requirePersistent: true, silentError: true, metadata
        });
        if (!fileId) throw new Error('Could not save this score to your Library on this device.');

        if (state.health?.authMode !== 'required' && state.uploadHash && client && !state.isSlicedPreview && !state.lastJobHints) {
          client.setLocalCache(state.uploadHash, {
            title: cleanTitle,
            instrument: state.instrument,
            musicxml: correctedXml,
            confirmedAt
          });
        }

        if (replace && typeof spScoreChanged === 'function') spScoreChanged(fileId);
        state.savedFileId = fileId;
        state.savedName = fileName;
        if (state.jobId) winState.saved = { jobId: state.jobId, fileId };
        state.title = state.openedTitle = cleanTitle;
        winState.title = cleanTitle;
        const titleIn = host.querySelector('#sf-rev-title');
        if (titleIn) titleIn.value = cleanTitle;
        state.dirty = false;
        state.justSaved = true;
        state.failedSave = null;
        if (errBanner) errBanner.hidden = true;
        const msg = host.querySelector('#sf-saved-msg');
        const said = replace && original ? `Updated "${fileName}" in your Library.` : `Saved "${fileName}" to your Library.`;
        if (msg) msg.textContent = said;
        if (savedBanner) savedBanner.hidden = false;
        onChange();
        return true;
      } catch (err) {
        state.justSaved = false;
        state.dirty = true;
        if (savedBanner) savedBanner.hidden = true;
        const labelName = pendingFileName || slugFileName(state.title || state.model?.workTitle || 'Score') + '.mxl';
        state.failedSave = { replace: !!replace, fileName: labelName, fileObj: pendingFileObj };
        if (errMsgEl) {
          errMsgEl.textContent = `Couldn’t save “${labelName}” to your Library on this device. Your edits are still open — retry or download a copy.`;
        }
        if (errBanner) errBanner.hidden = false;
        return false;
      } finally {
        state.saving = false;
        ctx.updateTopBarState();
      }
    }

    async function restoreFromJobId(jobId) {
      if (!client || !jobId) { ctx.renderUpload(); return; }
      state.screen = 'scanning';
      state.jobId = jobId;
      state.scanStage = 'Restoring scan…';
      state.scanDetail = 'Loading your previous scan…';
      state.scanProgress = 25;
      ctx.renderScanning();

      const job = await client.getJob(jobId);
      if (state.destroyed) return;
      if (!job.ok) {
        state.jobId = '';
        winState.jobId = null;
        if (typeof onChange === 'function') onChange();
        state.screen = 'upload';
        ctx.renderUpload();
        return;
      }

      if (job.title && !state.title) state.title = job.title;
      if (job.instrument && state.instrument === 'auto') state.instrument = job.instrument;
      if (job.uploadHash) state.uploadHash = job.uploadHash;

      if (job.status === 'queued' || job.status === 'processing') {
        ctx.resetLiveScanState();
        state.liveScan.active = true;
        state.liveScan.jobId = jobId;
        if (job.currentPage != null) {
          state.scanCurrentPage = Number(job.currentPage);
          state.liveScan.currentPage = Number(job.currentPage);
        }
        if (job.totalPages != null) {
          state.scanTotalPages = Number(job.totalPages);
          state.liveScan.totalPages = Number(job.totalPages);
        }
        ctx.addLiveActivity({
          id: 'restore-start-' + jobId,
          kind: 'working',
          text: `Resuming scan${state.scanTotalPages > 1 ? ` (${state.scanTotalPages} pages)` : ''}…`
        });
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        state.pollAbort = ctrl;
        const startAt = Date.now();
        const done = await client.pollJob(jobId, {
          signal: ctrl?.signal,
          onProgress: (j, elapsed) => {
            const rawP = Number(j.progress);
            const pct = Number.isFinite(rawP)
              ? (rawP > 0 && rawP <= 1 ? Math.round(rawP * 100) : Math.round(rawP))
              : 35;
            state.scanStage = friendlyStage(j.stage, j.status);
            state.scanDetail = j.stageDetail || state.scanStage;
            state.scanProgress = Math.max(5, Math.min(98, pct));
            state.scanElapsedMs = elapsed || (Date.now() - startAt);
            if (j.currentPage != null) state.scanCurrentPage = Number(j.currentPage);
            if (j.totalPages != null) state.scanTotalPages = Number(j.totalPages);
            state.liveScan.progress = state.scanProgress;
            state.liveScan.stageDetail = state.scanDetail;
            if (j.currentPage != null) state.liveScan.currentPage = Number(j.currentPage);
            if (j.totalPages != null) state.liveScan.totalPages = Number(j.totalPages);
            ctx.handlePartialPagesProgress(j, jobId, ctrl?.signal, job.hints || state.lastJobHints, j.scanMode || state.scanMode || 'full');
            if (!state.destroyed && state.screen === 'scanning') {
              ctx.updateScanningDOM();
            }
          }
        });
        state.pollAbort = null;
        if (state.destroyed) return;
        if (done.status === 'cancelled') {
          winState.jobId = null;
          if (typeof onChange === 'function') onChange();
          ctx.resetLiveScanState();
          state.screen = 'upload';
          ctx.renderUpload();
          toast('That scan was cancelled.');
          return;
        }
        if (!done.ok || done.status === 'failed') {
          if (done.aborted) {
            ctx.resetLiveScanState();
            state.screen = 'upload';
            ctx.renderUpload();
            return;
          }
          winState.jobId = null;
          if (typeof onChange === 'function') onChange();
          ctx.resetLiveScanState();
          ctx.showErrorScreen('Could not read sheet music from this scan', done.error || 'Try another copy of the page.', 'scan');
          return;
        }
        ctx.countScan(jobId);
        ctx.handlePartialPagesProgress(done, jobId, null, done.hints || state.lastJobHints, done.scanMode || state.scanMode || 'full');
        await ctx.enterReviewWithLiveDecisions(done, done.hints || state.lastJobHints);
        return;
      }

      if (job.status === 'cancelled') {
        winState.jobId = null;
        if (typeof onChange === 'function') onChange();
        ctx.resetLiveScanState();
        state.screen = 'upload';
        ctx.renderUpload();
        toast('That scan was cancelled.');
        return;
      }

      if (job.status === 'failed') {
        winState.jobId = null;
        if (typeof onChange === 'function') onChange();
        state.screen = 'upload';
        ctx.renderUpload();
        return;
      }

      ctx.countScan(jobId);
      await finishRestoredJob(job);
    }

    async function finishRestoredJob(job) {
      const xml = job.correctedMusicxml || job.rawMusicxml;
      if (!xml) {
        winState.jobId = null;
        if (typeof onChange === 'function') onChange();
        state.screen = 'upload';
        ctx.renderUpload();
        return;
      }
      if (job.mimeType === 'application/pdf' && window.pdfjsLib && client) {
        state.fileKind = 'pdf';
        state.selectedPages = job.selectedPages || [];
        try {
          if (!window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
          }
          const resp = await client.fetchOriginal(job.jobId);
          if (resp.ok) {
            const ab = await resp.arrayBuffer();
            state.pdfDoc = await window.pdfjsLib.getDocument({ data: ab, isEvalSupported: false }).promise;
            state.pdfPage = 1;
            state.pdfTotalPages = state.pdfDoc.numPages || 1;
            state.slicedPdfLoadedJobId = state.pdfTotalPages === state.selectedPages.length ? job.jobId : null;
          }
        } catch { state.pdfDoc = null; }
      } else {
        state.fileKind = 'image';
      }
      try {
        const model = ctx.readJobScore(job, state.lastJobHints);
        const warnParts = [];
        if (job.warning) warnParts.push(job.warning);
        else if (Array.isArray(job.skippedPages) && job.skippedPages.length) warnParts.push(`Skipped unreadable page(s): ${job.skippedPages.join(', ')}`);
        const cueWarn = formatSpokenCuesWarning(job.detectedSpokenCues);
        if (cueWarn) warnParts.push(cueWarn);
        // Measures may have been added or removed since the scan; then its page data no longer fits.
        const scannedBars = (job.partialPages || []).reduce((n, p) => n + (Number(p?.measureCount) || 0), 0);
        ctx.enterReview(model, '', warnParts.join(' '), job.correctedMusicxml ? null : job.pdfTextMeta, {
          alternateRuns: job.alternateRuns,
          rawXml: xml,
          lineQuestions: job.correctedMusicxml ? [] : job.lineQuestions,
          lineIssue: ctx.lineIssueFor(job, model),
          partialPages: job.correctedMusicxml && scannedBars !== ctx.countBars(model) ? [] : job.partialPages
        });
        ctx.pollAlternateRunsInBackground(job);
      } catch {
        winState.jobId = null;
        if (typeof onChange === 'function') onChange();
        state.screen = 'upload';
        ctx.renderUpload();
      }
    }

    async function loadFromLibraryFileId(fileId) {
      const fMeta = typeof S !== 'undefined' && S.files?.[fileId];
      const fileName = fMeta?.name || state.title || 'this score';
      state.lastLibraryFileId = fileId;
      state.lastLibraryFileName = fileName;
      try {
        if (!fMeta) { ctx.renderUpload(); return; }
        let input;
        if (typeof spGetXml === 'function') {
          input = await spGetXml({ fileId, name: fMeta.name }, () => {});
        } else if (typeof fileDirectURL === 'function') {
          const url = fileDirectURL(fileId);
          const resp = await fetch(url);
          if (!resp.ok) throw new Error('Could not load score file');
          const ab = await resp.arrayBuffer();
          const head = new Uint8Array(ab, 0, 2);
          input = (head[0] === 0x50 && head[1] === 0x4b) ? new Uint8Array(ab) : new TextDecoder().decode(ab);
        }
        const model = await sfParseScoreInput(input, { finished: true });
        if (!state.title) state.title = model.workTitle || (fMeta.name || 'Score').replace(/\.(mxl|musicxml|xml|mscz|mscx)$/i, '');
        const openAt = Math.min(Number(winState.openAt) || 0, model.parts[0].measures.length - 1);
        delete winState.openAt;   // once: a reload starts at the top as usual
        ctx.enterReview(model, '', '', null, { clean: true });
        if (openAt > 0) {
          ctx.focusMeasure(openAt, false, false, false);
          await ctx.renderOsmdScore(false, openAt);
          if (!state.destroyed) ctx.scrollScoreToMeasure(openAt, 'auto');
        }
      } catch (err) {
        const raw = String(err?.message || '').trim();
        const friendly = !raw || /^load failed$/i.test(raw) || /^failed to fetch$/i.test(raw)
          ? `Couldn’t open “${fileName}” from your Library. Try again, or reopen the original MusicXML file from this device.`
          : `Couldn’t open “${fileName}” from your Library (${raw}). Try again, or reopen the original MusicXML file from this device.`;
        ctx.showErrorScreen('Could not open score from Library', friendly, 'library');
      }
    }

    function requestClose(onProceedClose) {
      if (typeof onProceedClose !== 'function') return;
      if (state.screen === 'scanning' && state.jobId) {
        if (!confirm('This scan isn\'t saved yet. Stop it and open the other score?')) return;
        ctx.stopActiveScan();
        onProceedClose();
        return;
      }
      if (!state.dirty || state.screen !== 'review' || !state.model) {
        onProceedClose();
        return;
      }
      const rootEl = host.querySelector('.sf-root') || host;
      const existing = rootEl.querySelector('.sf-close-modal');
      if (existing) existing.remove();

      const canSave = !!state.saveGate?.canSave();
      const remaining = state.saveGate?.remainingCount?.() || 0;
      const title = state.title || state.model.workTitle || 'this score';
      const msgText = canSave
        ? `You have unsaved changes to "${title}". Save to your Library before closing?`
        : `You have unsaved changes to "${title}" (${remaining} flagged measure${remaining === 1 ? '' : 's'} still need a quick check before saving).`;

      const modal = document.createElement('div');
      modal.className = 'sf-close-modal';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'sf-close-title');
      const cardHtml = `<div class="sf-close-card">
        <h3 id="sf-close-title">Save before closing?</h3>
        <p class="sf-close-msg">${hEsc(msgText)}</p>
        <div class="sf-close-actions">
          ${canSave
            ? (savedOriginal()
              ? '<button type="button" class="sf-btn primary" data-sf-close="update">Update &amp; close</button><button type="button" class="sf-btn" data-sf-close="save">Save a copy &amp; close</button>'
              : '<button type="button" class="sf-btn primary" data-sf-close="save">Save &amp; close</button>')
            : '<button type="button" class="sf-btn primary" data-sf-close="review">Review flags</button>'}
          <button type="button" class="sf-btn danger" data-sf-close="discard">Close without saving</button>
          <button type="button" class="sf-btn" data-sf-close="cancel">Cancel</button>
        </div>
      </div>`;
      modal.innerHTML = cardHtml;

      const dismiss = () => {
        document.removeEventListener('keydown', onKey, true);
        if (modal.parentNode) modal.remove();
      };
      const onKey = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          dismiss();
        }
      };
      document.addEventListener('keydown', onKey, true);

      modal.addEventListener('click', async (e) => {
        if (e.target === modal) { dismiss(); return; }
        const btn = e.target.closest('[data-sf-close]');
        if (!btn) return;
        const act = btn.dataset.sfClose;
        if (act === 'cancel') {
          dismiss();
        } else if (act === 'discard') {
          dismiss();
          onProceedClose();
        } else if (act === 'review') {
          dismiss();
          ctx.jumpToNextFlagged();
        } else if (act === 'save' || act === 'update') {
          modal.querySelectorAll('button').forEach(b => { b.disabled = true; });
          const ok = await handleSaveToLibrary(act === 'update');
          dismiss();
          if (ok) onProceedClose();
        }
      });

      rootEl.appendChild(modal);
      const primaryBtn = modal.querySelector('.sf-btn.primary');
      if (primaryBtn) primaryBtn.focus();
    }

    return {
      savedOriginal,
      handleSaveClick,
      unusedTitle,
      handleSaveToLibrary,
      restoreFromJobId,
      finishRestoredJob,
      loadFromLibraryFileId,
      requestClose
    };
  }

  if (typeof window !== 'undefined') window.sfCreateScanSave = sfCreateScanSave;
  else if (typeof globalThis !== 'undefined') globalThis.sfCreateScanSave = sfCreateScanSave;
})();
