'use strict';
/* Rehearsal Scan & Fix — Upload, OMR job polling, split original/score review,
   docked MuseScore/Flat-style notation bar, 1-click Eraser, inline lyric/text editing,
   pixel-locked re-renders, continuous spPlay() playback, and verified save gate. */

(function () {
  const SCAN_PROTOTYPE = !!(typeof window !== 'undefined' && window.REHEARSAL_RUNTIME && window.REHEARSAL_RUNTIME.scanPrototype);
  const ALLOW_FULL_SCAN_MODE = !SCAN_PROTOTYPE;
  const DEFAULT_INSTRUMENTS = [
    ['auto', 'Auto-detect (all parts)'],
    ['choir', 'Choir / Vocal (SATB)'],
    ['flute', 'Flute'],
    ['piccolo', 'Piccolo'],
    ['oboe', 'Oboe'],
    ['bassoon', 'Bassoon'],
    ['clarinet', 'Bb Clarinet'],
    ['bass_clarinet', 'Bb Bass Clarinet'],
    ['alto_sax', 'Eb Alto Saxophone'],
    ['tenor_sax', 'Bb Tenor Saxophone'],
    ['bari_sax', 'Eb Baritone Saxophone'],
    ['trumpet', 'Bb Trumpet'],
    ['french_horn', 'F Horn'],
    ['trombone', 'Trombone'],
    ['euphonium', 'Euphonium / Baritone'],
    ['tuba', 'Tuba'],
    ['mallets', 'Mallets / Bells']
  ];

  const DURATIONS = [
    ['whole', 'Whole', 0xe1d2],
    ['half', 'Half', 0xe1d3],
    ['quarter', 'Quarter', 0xe1d5],
    ['eighth', 'Eighth', 0xe1d7],
    ['16th', 'Sixteenth', 0xe1d9]
  ];

  const DUR_LABELS = {
    whole: 'Whole',
    half: 'Half',
    quarter: 'Quarter',
    eighth: '8th',
    '16th': '16th',
    '32nd': '32nd'
  };

  const ACCIDENTALS = [
    ['natural', 0xe261],
    ['sharp', 0xe262],
    ['flat', 0xe260]
  ];

  const musicGlyph = code => `<span class="sf-music-glyph" aria-hidden="true">${String.fromCodePoint(code)}</span>`;

  function hEsc(s) {
    if (typeof esc === 'function') return esc(s);
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function iconHtml(name, fallback) {
    if (typeof IC === 'function') {
      const s = IC('ico:' + name);
      if (s) return s;
    }
    return fallback || '';
  }

  function showToast(msg, ms) {
    if (typeof toast === 'function') toast(msg, ms);
  }

  function getInstrumentList() {
    if (typeof SF_INSTRUMENT_RANGES !== 'undefined' && SF_INSTRUMENT_RANGES) {
      return DEFAULT_INSTRUMENTS.map(([k, label]) => [k, SF_INSTRUMENT_RANGES[k]?.label || label]);
    }
    return DEFAULT_INSTRUMENTS;
  }

  function formatSpokenCuesWarning(cues) {
    if (!Array.isArray(cues) || !cues.length) return '';
    const claps = cues.filter(c => c && c.kind === 'percussion');
    const missing = claps.flatMap(c => c.missingPages || []);
    const words = [...new Set(cues.filter(c => !(c && c.missingPages && c.missingPages.length))
      .map(c => c && c.text ? c.text : String(c || '')).filter(Boolean)
      // "clap" says nothing more once "hand claps" is listed or its line is known to be missing.
      .filter(text => !claps.some(c => c.text !== text && c.text.includes(text.replace(/s$/, ''))))
    )].slice(0, 6);
    const out = [];
    if (missing.length) {
      out.push(`A clapping or stomping line may be missing, starting on page ${Math.min(...missing)}. The scan can't read one-line staffs yet, so compare with the original.`);
    }
    if (words.length) {
      out.push(`Some notes may be spoken or clapped, not sung (${words.join(', ')}). Click the first bar, Shift-click the last, then choose Spoken.`);
    }
    return out.join(' ');
  }

  function summarizeAutoRepairs(repairs) {
    if (!Array.isArray(repairs) || !repairs.length) return '';
    let tuplets = 0, keys = 0, times = 0, other = 0;
    for (const r of repairs) {
      const k = String(r?.kind || '');
      if (k === 'tuplet') tuplets++;
      else if (k.startsWith('key_signature')) keys++;
      else if (k.startsWith('time_signature')) times++;
      else other++;
    }
    const parts = [];
    if (tuplets) parts.push(`${tuplets} tuplet group${tuplets === 1 ? '' : 's'}`);
    if (keys) parts.push(`${keys} key signature${keys === 1 ? '' : 's'}`);
    if (times) parts.push(`${times} time signature${times === 1 ? '' : 's'}`);
    if (other) parts.push(`${other} other fix${other === 1 ? '' : 'es'}`);
    return parts.length ? `Auto-fixed ${parts.join(', ')}` : '';
  }

  function formatDurationMs(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m > 0 ? `${m}m ${r}s` : `${r}s`;
  }

  function formatNotePitch(entry) {
    if (!entry) return 'Note';
    if (entry.isRest) return 'Rest';
    const accMap = { '-2': '♭♭', '-1': '♭', '0': '', '1': '♯', '2': '𝄪' };
    const alt = accMap[String(entry.alter || 0)] || '';
    return `${entry.step || ''}${alt}${entry.octave != null ? entry.octave : ''}`;
  }

  function friendlyStage(stage, status) {
    if (status === 'queued') return 'Waiting in line…';
    if (stage === 'preparing') return 'Preparing page…';
    if (stage === 'merging') return 'Combining pages and parts…';
    if (stage === 'lyrics') return 'Matching lyrics to notes…';
    if (stage === 'exporting') return 'Exporting MusicXML…';
    if (stage === 'validating') return 'Checking extracted notes…';
    if (stage === 'completed') return 'Done';
    if (stage === 'omr' || stage === 'scanning' || status === 'processing') return 'Reading music notation…';
    return 'Scanning sheet music…';
  }

  function slugFileName(title) {
    const clean = String(title || 'Scanned Score')
      .replace(/[\/\\:*?"<>|]/g, '-')
      .replace(/\s+/g, ' ')
      .trim();
    return clean || 'Scanned Score';
  }

  function unlockAudioContext() {
    try {
      const c = typeof acForPlayback === 'function' ? acForPlayback() : (typeof ac === 'function' ? ac() : null);
      if (c && c.state !== 'running' && typeof c.resume === 'function') {
        c.resume().catch(() => {});
      }
      return c;
    } catch {
      return null;
    }
  }

  async function previewMidiNote(midi) {
    if (!isFinite(midi) || midi <= 0) return;
    if (typeof spPianoReady !== 'function' || typeof spPianoNote !== 'function' || typeof ac !== 'function') return;
    try {
      const ctx = unlockAudioContext() || ac();
      if (ctx.state === 'suspended' && ctx.resume) await ctx.resume();
      await spPianoReady([midi]);
      const dest = typeof musicOut === 'function' ? musicOut(ctx) : ctx.destination;
      spPianoNote(dest, ctx.currentTime + 0.01, midi, 0.32, 0.72);
    } catch { }
  }

  // Off: the scanning screen only shows the page building; no questions about flagged bars.
  const LIVE_SCAN_ASKS = false;

  function mountScanFix(host, winState = {}, onChange = () => {}) {
    if (!host) return;
    if (host.__sfMounted && host.querySelector('.sf-root')) return;
    if (host.__sfCleanup) {
      try { host.__sfCleanup(); } catch { }
    }
    host.__sfMounted = true;

    const browserScan = typeof SCANS_IN_PAGE !== 'undefined' && SCANS_IN_PAGE;
    const client = browserScan ? window.SCAN_LOCAL_CLIENT : window.SCAN_CLIENT;
    const state = {
      screen: 'upload', // 'upload' | 'scanning' | 'error' | 'review'
      layout: 'split',
      scoreLayout: winState.scoreLayout || 'v',
      mode: 'select', // 'select' | 'erase'
      editMode: 'repair',
      eraserMode: false,
      health: null,
      instrument: winState.instrument || 'auto',
      scanMode: 'notes-only',
      title: winState.title || '',
      file: null,
      fileKind: null, // 'image' | 'pdf'
      fileObjectUrl: '',
      pdfDoc: null,
      pdfPage: 1,
      pdfTotalPages: 0,
      origZoom: 1,
      reviewZoom: 1,            // zoom of the page-by-page view, shared by both sides (1 = whole page)
      pageAspect: 0,            // width / height of the scan page showing now
      pageMapOk: true,          // do we know which measures belong to which scan page?
      pageBoxesExact: false,    // does every measure line up with its own box on the scan?
      pageNoteScale: {},        // by page: keeps note size steady between edits
      pdfStaffBoxes: {},        // by page: where the scanner found each staff
      hiddenStaves: new Set(),  // "bar:staff" left out of the page view, as on the scan (they only rest there)
      restingBars: null,        // which bars had no notes when the scan opened
      showResting: false,       // the teacher asked to see every staff
      origZoomToBar: true,
      origRenderSeq: 0,
      origRenderTask: null,
      origCropCacheKey: '',
      uploadHash: '',
      jobId: '',
      pollAbort: null,
      scanStage: '',
      scanDetail: '',
      scanProgress: 0,
      scanElapsedMs: 0,
      scanCurrentPage: null,
      scanTotalPages: null,
      cacheBanner: '',
      scanWarning: '',
      errorTitle: '',
      errorMsg: '',
      model: null,
      alternateModels: [],
      dirty: false,
      history: null,
      flagReport: null,
      saveGate: null,
      playbackScore: null,
      tapMap: null,
      osmd: null,
      measureBoxes: [],
      pdfMeasureBoxes: [],
      renderedPdfPage: null,
      renderedMeasures: null,
      scoreRenderSeq: 0,
      staffShift: 0,   // Line by line: how far the music is moved to keep its staff still
      spotlightMeasure: null,
      aiChecks: {},
      staffBoxes: [],
      partBoxes: {}, // key `${partIndex}:${measureIndex}` -> { x, y, w, h }
      staffMeasureBoxes: {}, // key `${partIndex}:${staff}:${measureIndex}` -> { x, y, w, h, clefSign }
      selectedNoteId: null,
      noteRangeIds: [],
      noteRangeAnchorId: null,
      selectedDirId: null,
      selectedTieId: null,
      selectedGapId: null,
      selectedLyricNoteId: null,
      selectedLyricVerse: 1,
      selectedHeaderText: null,
      selectedClef: null,
      selectedPartIndex: 0,
      selectedStaff: 1,
      activeVoice: null,
      inputDuration: 'quarter',
      inputDotted: false,
      inputAccidental: null,
      hoverNote: null,
      selectedParts: [0],
      selectedStaves: [{ partIndex: 0, staff: 1 }],
      activeMeasure: 0,
      dismissedFlagMeasure: -1,
      copyRange: null, // { partIndex, staff, anchor, anchorPartIndex, anchorStaff, start, end }
      clipboard: null,
      drawerOpen: false,
      drawerTab: 'flags',
      flagPanelOpen: false,
      paneResizeWatcher: null,
      playingMeasure: -1,
      inlineEditor: null, // { kind: 'lyric' | 'dir', targetId, measureIndex, partIndex }
      saving: false,
      justSaved: false,
      failedSave: null,
      lastLibraryFileId: null,
      lastLibraryFileName: '',
      toolsExpanded: false,
      _expandToolsTimer: 0,
      fixPreview: null,
      fixPreviewOsmd: null,
      lastTimeChange: '',
      singlePane: 'score',
      lyricPass: null,
      lyricSuggestions: new Map(),
      lyricSuggestionsXml: '',
      lyricSuggestionsAttemptedXml: '',
      autoSuggestLyrics: true,
      lyricConflictToasted: new Set(),
      savedFileId: null,
      savedName: '',
      selectedPages: [],
      scanHints: (typeof sfDefaultScanHints === 'function' ? sfDefaultScanHints() : { setup: 'auto', voiceCount: null, keyMode: 'auto', meterMode: 'auto' }),
      preflightDispose: null,
      lastJobHints: null,
      isSlicedPreview: false,
      slicedPdfLoadedJobId: '',
      liveScan: null,
      quickCheckQueue: [],
      quickCheckDecisions: [],
      quickCheckIndex: 0,
      quickCheckSeenIds: new Set(),
      quickCheckWorkingModels: {},
      quickCheckStagedOps: {},
      quickCheckTweakRev: {},
      quickCheckPreviewMeasures: {},
      quickCheckTargetMeasures: {},
      quickCheckRenderedKey: '',
      liveTupletPref: null,
      liveViewPage: 1,
      liveFollowLatest: true,
      liveZoomToBar: true,
      liveSpotlight: null,
      livePreviewToken: 0,
      liveRenderTask: null,
      liveRenderSeq: 0,
      quickCheckRenderSeq: 0,
      liveCropCacheKey: '',
      liveImageFailedKey: '',
      qcOsmd: null,
      destroyed: false
    };

    const livePreviewCtl = {
      host,
      root: null,
      sc: null,
      st: {
        tempo: 100,
        countIn: 0,
        metronome: false,
        pitches: 'none',
        playhead: 'off',
        loop: { on: false, a: 0, b: 0 },
        speed: { on: false, start: 70, step: 5 },
        parts: {}
      },
      playing: false,
      marks: [],
      startAt: 0,
      updateBar() {
        const btn = host.querySelector('#sf-qc-listen');
        if (!btn) return;
        btn.innerHTML = livePreviewCtl.playing
          ? `${iconHtml('stop', '■')}<span>Stop</span>`
          : `${iconHtml('play', '▶')}<span>Listen</span>`;
        btn.classList.toggle('primary', !!livePreviewCtl.playing);
      },
      drawPlayhead() {},
      hidePlayhead() {},
      hideCountOverlay() {}
    };

    function createEmptyLiveScan() {
      return {
        active: false,
        jobId: '',
        totalPages: 0,
        progress: 0,
        stageDetail: '',
        currentPage: 0,
        loadedPages: new Set(),
        fetchedPages: new Set(),
        inFlightFetches: new Set(),
        pendingPages: [],
        pageModels: new Map(),
        pageMetas: new Map(),
        pageFlags: new Map(),
        pageReadyAt: new Map(),
        livePreview: null,
        pageRanges: [],
        activity: [],
        logOpen: false,
        stoppedEarly: false,
        pendingCompletionJob: null,
        inFlightPromises: new Set(),
        completedJob: null,
        completedHints: null,
        openingReview: false
      };
    }
    state.liveScan = createEmptyLiveScan();

    let reviewPlayback = null;
    let pausedPlayback = null;
    let playbackRequest = 0;
    let playbackModel = null;
    const sfCtl = {
      host,
      root: null,
      sc: null,
      st: {
        tempo: 100,
        countIn: 0,
        metronome: false,
        pitches: 'none',
        playhead: 'beat',
        loop: { on: false, a: 0, b: 0 },
        speed: { on: false, start: 70, step: 5 },
        parts: {}
      },
      playing: false,
      marks: [],
      startAt: 0,
      updateBar() {
        const playBtn = host.querySelector('#sf-play-btn');
        if (playBtn) {
          playBtn.innerHTML = sfCtl.playing
            ? `${iconHtml(reviewPlayback ? 'pause' : 'stop', reviewPlayback ? 'Ⅱ' : '■')} ${reviewPlayback ? 'Pause' : 'Stop'}`
            : `${iconHtml('play', '▶')} ${pausedPlayback ? 'Resume' : 'Play'}`;
          playBtn.classList.toggle('primary', sfCtl.playing);
        }
        updateMeasureOverlays();
      },
      drawPlayhead(heard) {
        const M = sfCtl.marks;
        const ph = host.querySelector('#sf-ph');
        const scrollEl = host.querySelector('#sf-score-scroll');
        if (!M.length || !sfCtl.sc || !ph) return;
        let i = M.length - 1;
        while (i > 0 && M[i].t > heard) i--;
        const a = M[i], b = M[i + 1];
        const q = a.hold || !b || b.jump
          ? a.q
          : a.q + (b.q - a.q) * Math.max(0, Math.min(1, (heard - a.t) / ((b.t - a.t) || 1)));
        if (reviewPlayback) reviewPlayback.q = q;
        const P = sfCtl.sc.perf || [];
        const ms = sfCtl.sc.measures || [];
        if (!P.length || !ms.length) { ph.hidden = true; return; }
        let pi = P.findIndex(m => q >= m.start - 1e-9 && q < m.start + m.len - 1e-9);
        if (pi < 0) pi = P.length - 1;
        const mi = P[pi].w;
        const measureChanged = state.playingMeasure !== mi;
        if (measureChanged) {
          state.playingMeasure = mi;
          syncOriginalToMeasure(mi);
        }
        const r = state.measureBoxes[mi];
        if (!r || (isPagedReview() && state.renderedPdfPage !== state.pdfPage)) { ph.hidden = true; return; }
        const m = ms[mi];
        const dq = Math.max(0, Math.min(m.len || 1, q - P[pi].start));
        const pad = Math.min(14, r.w * 0.08);
        const f = Math.max(0, Math.min(1, dq / (m.len || 1)));
        const x = r.x + pad + f * Math.max(8, r.w - pad * 1.5);
        ph.hidden = false;
        ph.style.left = `${x.toFixed(1)}px`;
        ph.style.top = `${Math.max(4, r.y - 4).toFixed(1)}px`;
        ph.style.height = `${Math.max(36, r.h + 8).toFixed(1)}px`;
        if (measureChanged) {
          host.querySelectorAll('.sf-m-wash.sf-m-playing').forEach(el => el.classList.remove('sf-m-playing'));
          host.querySelector(`.sf-m-wash[data-sf-m="${mi}"]`)?.classList.add('sf-m-playing');
          markCurrentBars();
          if (isPagedReview()) {
            pageFit.reveal(r);
          } else if (scrollEl) {
            if (state.scoreLayout === 'h') {
              const viewLeft = scrollEl.scrollLeft;
              const viewRight = viewLeft + scrollEl.clientWidth;
              if (r.x < viewLeft + 36 || r.x + r.w > viewRight - 36) {
                scrollEl.scrollTo({ left: Math.max(0, r.x - 68), behavior: 'smooth' });
              }
            } else {
              const viewTop = scrollEl.scrollTop;
              const viewBot = viewTop + scrollEl.clientHeight;
              if (r.y < viewTop + 36 || r.y + r.h > viewBot - 36) {
                scrollEl.scrollTo({ top: Math.max(0, r.y - 68), behavior: 'smooth' });
              }
            }
          }
        }
      },
      hidePlayhead() {
        reviewPlayback = null;
        if (pausedPlayback) return;
        const ph = host.querySelector('#sf-ph');
        if (ph) ph.hidden = true;
        if (state.playingMeasure >= 0 && state.screen === 'review') syncOriginalToMeasure(state.activeMeasure);
        state.playingMeasure = -1;
        host.querySelectorAll('.sf-m-wash.sf-m-playing').forEach(el => el.classList.remove('sf-m-playing'));
        markCurrentBars();
      },
      hideCountOverlay() {}
    };

    // Full pages only keep the play button on the selected and playing measures.
    function markCurrentBars() {
      host.querySelectorAll('.sf-m-bar').forEach(el => {
        const mi = Number(el.dataset.sfBar);
        el.classList.toggle('is-current', mi === state.activeMeasure || mi === state.playingMeasure);
      });
    }

    host.classList.add('sf-host');

    const pageFit = window.SF_PAGE_FIT.create({
      host,
      state,
      isPaged: isPagedReview,
      beforeResize() {
        state._cancelDragPitch?.();
        clearGhostPreview();
      },
      afterResize() {
        updateMeasureOverlays();
        if (state.inlineEditor) positionInlinePill();
      },
      afterScanDrawn: paintOriginalSpotlight
    });

    function disposePreflight() {
      if (typeof state.preflightDispose === 'function') {
        try { state.preflightDispose(); } catch { }
        state.preflightDispose = null;
      }
    }

    function cancelLiveRenderTask() {
      if (state.liveRenderTask && typeof state.liveRenderTask.cancel === 'function') {
        try { state.liveRenderTask.cancel(); } catch { }
      }
      state.liveRenderTask = null;
    }

    function stopLivePreview() {
      state.livePreviewToken = (state.livePreviewToken || 0) + 1;
      if (livePreviewCtl.playing && typeof spStop === 'function') {
        try { spStop(); } catch { }
      }
      livePreviewCtl.playing = false;
      livePreviewCtl.updateBar();
    }

    function cleanupMedia() {
      cancelLiveRenderTask();
      stopLivePreview();
      state.qcOsmd = null;
      if (state.fileObjectUrl) {
        try { URL.revokeObjectURL(state.fileObjectUrl); } catch { }
        state.fileObjectUrl = '';
      }
      state.pdfDoc = null;
      state.pdfPage = 1;
      state.pdfTotalPages = 0;
      state.slicedPdfLoadedJobId = '';
    }

    function resetLiveScanState() {
      cancelLiveRenderTask();
      stopLivePreview();
      if (state.liveResizeObs) {
        try { state.liveResizeObs.disconnect(); } catch { }
        state.liveResizeObs = null;
      }
      state.liveContentDims = null;
      state.liveOsmd = null;
      state.liveOsmdKey = '';
      state.liveOsmdAnimatedPages = new Set();
      state.qcOsmd = null;
      state.liveScan = createEmptyLiveScan();
      state.quickCheckQueue = [];
      state.quickCheckDecisions = [];
      state.quickCheckIndex = 0;
      state.quickCheckSeenIds = new Set();
      state.quickCheckWorkingModels = {};
      state.quickCheckStagedOps = {};
      state.quickCheckTweakRev = {};
      state.quickCheckPreviewMeasures = {};
      state.quickCheckTargetMeasures = {};
      state.quickCheckRenderedKey = '';
      state.liveTupletPref = null;
      state.liveViewPage = 1;
      state.liveFollowLatest = true;
      state.liveZoomToBar = true;
      state.liveCropCacheKey = '';
      state.liveImageFailedKey = '';
      state.liveRenderSeq = (state.liveRenderSeq || 0) + 1;
      state.quickCheckRenderSeq = (state.quickCheckRenderSeq || 0) + 1;
    }

    function stopPlayback() {
      playbackRequest++;
      pausedPlayback = null;
      reviewPlayback = null;
      stopLivePreview();
      if (sfCtl.playing && typeof spStop === 'function') {
        try { spStop(); } catch { }
      }
      sfCtl.playing = false;
      sfCtl.hidePlayhead();
      sfCtl.updateBar();
    }

    async function refreshHealth() {
      if (!client) return;
      state.health = await client.checkHealth(3000);
      if (!state.destroyed && state.screen === 'upload') renderUpload();
    }

    function healthBadgeHTML() {
      const h = state.health;
      if (!h) return `<span class="sf-health-pill"><span class="sf-health-dot"></span>Checking scan server…</span>`;
      if (h.ok && h.engineAvailable) {
        const ocrHint = h.ocrAvailable === false
          ? `<div class="sf-ocr-hint">Lyrics/text OCR needs Tesseract tessdata</div>`
          : '';
        return `<div class="sf-health-wrap"><span class="sf-health-pill ready"><span class="sf-health-dot"></span>Scan server ready</span>${ocrHint}</div>`;
      }
      if (h.ok && !h.engineAvailable) {
        return `<span class="sf-health-pill warn"><span class="sf-health-dot"></span>Music reader needed</span>`;
      }
      return `<span class="sf-health-pill off"><span class="sf-health-dot"></span>Scan server offline</span>`;
    }

    // ---------- Upload screen
    function renderUpload() {
      disposePreflight();
      cancelLiveRenderTask();
      stopLivePreview();
      state.qcOsmd = null;
      const baseUrl = client ? client.getBaseUrl() : 'http://127.0.0.1:8788';
      // Only offer the download when Audiveris is truly what's missing: a stopped scan
      // service, or one set up with a different music reader, needs something else.
      const h = state.health;
      const isUnavailable = !!(h && !(h.ok && h.engineAvailable));
      const audiverisMissing = !!(h && h.ok && !h.engineAvailable && (!h.engine || String(h.engine).toLowerCase() === 'audiveris'));
      const showAudiverisDownload = !SCAN_PROTOTYPE && audiverisMissing && typeof IS_NATIVE !== 'undefined' && IS_NATIVE;
      const warnText = showAudiverisDownload
        ? 'Scan &amp; Fix needs Audiveris, a free music-reading program, on this Mac. Download it, install it, then check again.'
        : 'Scanning isn’t available right now. You can still open a MusicXML file below, or check again.';
      const srvWarnInline = isUnavailable
        ? `<div class="sf-unavail-inline" id="sf-unavail-notice" role="alert">
            <span>${warnText}</span>
            <div class="sf-banner-acts">
              ${showAudiverisDownload ? '<button type="button" class="sf-btn" id="sf-download-audiveris">Download Audiveris</button>' : ''}
              <button type="button" class="sf-btn" id="sf-recheck-health">Check again</button>
            </div>
          </div>`
        : '';

      host.innerHTML = `<div class="sf-root">
        <div class="sf-center">
          <div class="sf-card">
            <div class="sf-card-head">
              <div>
                <h2>Scan sheet music</h2>
                <p class="sf-sub">Turn a PDF or photo into a score you can check, edit, and play.${browserScan ? ' Your score stays on this device.' : ''}</p>
              </div>
              ${browserScan ? '' : healthBadgeHTML()}
            </div>

            ${srvWarnInline}
            <div class="sf-drop ${isUnavailable ? 'is-unavailable' : ''}" id="sf-drop">
              <div class="sf-drop-cta-row">
                <button type="button" class="sf-btn ${isUnavailable ? '' : 'primary'}" id="sf-choose-file">${iconHtml('scan', '')} Choose PDF or photo</button>
                ${browserScan ? '<span class="sf-drop-notice">First scan downloads ~200 MB</span>' : ''}
              </div>
              <div class="sf-drop-hint">You can also drop a file here. Use a clear PDF or a flat, evenly lit photo.</div>
              <div class="sf-drop-hint">${browserScan ? 'PDF, PNG, JPG, or WebP' : 'PDF, PNG, JPG, WebP, or TIFF'}</div>
            </div>
            <input type="file" id="sf-file-in" accept="${browserScan ? 'application/pdf,image/png,image/jpeg,image/webp,.pdf,.png,.jpg,.jpeg,.webp' : 'application/pdf,image/*'}" hidden>

            <div class="sf-or-row">
              <span class="sf-sub" style="margin:0">Already have a MusicXML file?</span>
              <button type="button" class="sf-btn ${isUnavailable ? 'primary' : ''}" id="sf-open-xml">${iconHtml('file', '')} Open MusicXML to fix…</button>
              <input type="file" id="sf-xml-in" accept=".mxl,.musicxml,.xml,application/xml,text/xml" hidden>
            </div>

            ${browserScan ? `<details class="sf-credits-details"><summary>Credits &amp; licenses</summary><p class="sf-sub">Uses <a href="https://github.com/liebharc/homr" target="_blank" rel="noopener">homr</a>, licensed under AGPL-3.0. <a href="https://github.com/claudiamatosa/homr-web" target="_blank" rel="noopener">Browser port</a>, <a href="scan-runtime/source/homr-web.tar.gz" download>with our changes</a>. homr model weights by the homr contributors, licensed under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>.</p></details>` : (SCAN_PROTOTYPE ? '' : `<details class="sf-srv-details">
              <summary>Scan server address</summary>
              <div class="sf-srv-box">
                <div class="sf-srv-row">
                  <input type="url" id="sf-srv-url" value="${hEsc(baseUrl)}" placeholder="http://127.0.0.1:8788">
                  <button type="button" class="sf-btn" id="sf-srv-save">Save &amp; check</button>
                  <button type="button" class="sf-btn" id="sf-srv-reset">Reset</button>
                </div>
                <div>Runs Audiveris 5.x locally as a separate CLI process. Set <span class="sf-code-hint">?omrApi=…</span> or save an address here.</div>
              </div>
            </details>`)}
          </div>
        </div>
      </div>`;

      host.querySelector('#sf-recheck-health')?.addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        btn.disabled = true;
        btn.textContent = 'Checking…';
        await refreshHealth();
      });

      host.querySelector('#sf-download-audiveris')?.addEventListener('click', () => {
        const url = 'https://github.com/Audiveris/audiveris/releases';
        if (typeof native === 'function' && native('openExternal', { url })) return;
        window.open(url, '_blank');
      });
      const drop = host.querySelector('#sf-drop');
      const fileIn = host.querySelector('#sf-file-in');
      const xmlIn = host.querySelector('#sf-xml-in');
      host.querySelector('#sf-choose-file').addEventListener('click', () => fileIn.click());
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('drag'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('drag'));
      drop.addEventListener('drop', (e) => {
        e.preventDefault();
        drop.classList.remove('drag');
        const f = e.dataTransfer?.files?.[0];
        if (f) handlePickedInput(f);
      });
      fileIn.addEventListener('change', () => {
        const f = fileIn.files?.[0];
        if (f) handlePickedInput(f);
      });

      host.querySelector('#sf-open-xml').addEventListener('click', () => xmlIn.click());
      xmlIn.addEventListener('change', () => {
        const f = xmlIn.files?.[0];
        if (f) openExistingMusicXmlFile(f);
      });

      host.querySelector('#sf-srv-save')?.addEventListener('click', () => {
        if (!client) return;
        const val = host.querySelector('#sf-srv-url').value;
        client.setBaseUrl(val);
        refreshHealth();
      });
      host.querySelector('#sf-srv-reset')?.addEventListener('click', () => {
        if (!client) return;
        client.resetBaseUrl();
        refreshHealth();
      });
    }

    async function handlePickedInput(file) {
      if (/\.(mxl|musicxml|xml)$/i.test(file.name || '')) {
        await openExistingMusicXmlFile(file);
        return;
      }
      await openPreflight(file);
    }

    async function openPreflight(file, resume = false) {
      disposePreflight();
      if (!resume) await loadOriginalFilePreview(file);
      if (state.destroyed) return;
      const isMultiPdf = state.fileKind === 'pdf' && state.pdfDoc && state.pdfTotalPages > 1;
      if (!resume) {
        state.selectedPages = isMultiPdf ? Array.from({ length: state.pdfTotalPages }, (_, i) => i + 1) : [];
        state.scanHints = typeof sfDefaultScanHints === 'function' ? sfDefaultScanHints() : null;
        state.title = (file.name || 'Scanned Score').replace(/\.[^.]+$/, '');
      }
      state.scanMode = 'notes-only';
      state.screen = 'preflight';

      if (typeof sfRenderPreflightScreen !== 'function') {
        await startScanUpload(file, { selectedPages: state.selectedPages, hints: state.scanHints });
        return;
      }

      const handle = sfRenderPreflightScreen(host, {
        file,
        pdfDoc: state.pdfDoc,
        imageUrl: state.fileKind === 'image' ? state.fileObjectUrl : '',
        totalPages: state.pdfTotalPages,
        selectedPages: state.selectedPages,
        scanMode: state.scanMode,
        allowFullMode: ALLOW_FULL_SCAN_MODE,
        hints: state.scanHints,
        instrument: state.instrument,
        instrumentList: getInstrumentList(),
        title: state.title,
        iconHtml,
        hEsc,
        onCancel: () => {
          disposePreflight();
          cleanupMedia();
          state.file = null;
          state.selectedPages = [];
          state.screen = 'upload';
          renderUpload();
        },
        onChange: (next) => {
          state.selectedPages = Array.isArray(next.selectedPages) ? next.selectedPages : [];
          state.scanMode = next.scanMode || state.scanMode;
          winState.scanMode = state.scanMode;
          state.scanHints = next.hints || state.scanHints;
          state.instrument = next.instrument || state.instrument;
          state.title = next.title != null ? next.title : state.title;
        },
        onStart: (next) => {
          state.selectedPages = Array.isArray(next.selectedPages) ? next.selectedPages : [];
          state.scanMode = next.scanMode || state.scanMode;
          winState.scanMode = state.scanMode;
          state.scanHints = next.hints || state.scanHints;
          state.instrument = next.instrument || state.instrument;
          state.title = next.title != null ? next.title : state.title;
          winState.instrument = state.instrument;
          winState.title = state.title;
          if (typeof onChange === 'function') onChange();
          startScanUpload(file, { selectedPages: state.selectedPages, hints: state.scanHints });
        }
      });
      state.preflightDispose = handle && typeof handle.dispose === 'function' ? handle.dispose : null;
    }

    async function reloadSlicedPdfPreview(jobId) {
      if (!state.isSlicedPreview || state.fileKind !== 'pdf' || !window.pdfjsLib || !client || !jobId) return;
      if (state.slicedPdfLoadedJobId === jobId) return;
      try {
        if (!window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
        }
        const resp = await client.fetchOriginal(jobId);
        if (!resp.ok) return;
        const ab = await resp.arrayBuffer();
        const slicedDoc = await window.pdfjsLib.getDocument({ data: ab, isEvalSupported: false }).promise;
        if (state.destroyed) return;
        state.pdfDoc = slicedDoc;
        state.pdfPage = 1;
        state.pdfTotalPages = slicedDoc.numPages || 1;
        state.slicedPdfLoadedJobId = slicedDoc.numPages === state.selectedPages?.length ? jobId : null;
      } catch { /* fallback cleanly to original preview */ }
    }

    async function openExistingMusicXmlFile(file) {
      try {
        cleanupMedia();
        state.file = file;
        state.fileKind = null;
        state.jobId = '';
        state.cacheBanner = '';
        const buf = await file.arrayBuffer();
        state.uploadHash = client ? await client.hashBytes(buf) : '';
        const head = new Uint8Array(buf, 0, 2);
        const input = (head[0] === 0x50 && head[1] === 0x4b)
          ? new Uint8Array(buf)
          : new TextDecoder().decode(buf);
        const model = await sfParseScoreInput(input, { finished: true });
        state.title = model.workTitle || file.name.replace(/\.(mxl|musicxml|xml)$/i, '');
        enterReview(model, '', '');
      } catch (err) {
        showErrorScreen('Could not open MusicXML', err?.message || 'That file does not look like valid MusicXML.');
      }
    }

    async function loadOriginalFilePreview(file) {
      cleanupMedia();
      state.file = file;
      if (!file) return;
      const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
      state.fileKind = isPdf ? 'pdf' : 'image';
      state.origZoom = 1;
      state.origZoomToBar = true;
      state.origCropCacheKey = '';
      state.fileObjectUrl = URL.createObjectURL(file);
      if (isPdf && window.pdfjsLib) {
        try {
          if (!window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
          }
          const ab = await file.arrayBuffer();
          state.pdfDoc = await window.pdfjsLib.getDocument({ data: ab, isEvalSupported: false }).promise;
          state.pdfPage = 1;
          state.pdfTotalPages = state.pdfDoc.numPages || 1;
        } catch {
          state.pdfDoc = null;
        }
      }
    }

    async function startScanUpload(file, opts) {
      disposePreflight();
      if (!client) {
        showErrorScreen('Scan client unavailable', 'Reload the page and try again.');
        return;
      }
      const o = opts || {};
      const invite = state.health?.inviteRequired
        ? (state.scanInvite || window.prompt('Enter your Scan & Fix invite code.') || '').trim()
        : '';
      if (state.health?.inviteRequired && !invite) {
        state.screen = 'upload';
        renderUpload();
        return;
      }
      const selectedPages = Array.isArray(o.selectedPages) ? o.selectedPages : state.selectedPages;
      const hints = o.hints || state.scanHints;
      const hasCustomHints = typeof sfHasCustomHints === 'function' ? sfHasCustomHints(hints) : false;
      const effectiveHints = hasCustomHints
        ? (typeof sfNormalizeScanHints === 'function' ? sfNormalizeScanHints(hints) : hints)
        : null;

      if (!state.fileObjectUrl || state.file !== file) {
        await loadOriginalFilePreview(file);
      }
      if (!state.title) {
        state.title = (file.name || 'Scanned Score').replace(/\.[^.]+$/, '');
      }

      const isMultiPdf = state.fileKind === 'pdf' && state.pdfTotalPages > 1;
      const isSubsetPages = isMultiPdf &&
        Array.isArray(selectedPages) &&
        selectedPages.length > 0 &&
        selectedPages.length < state.pdfTotalPages;

      state.lastJobHints = effectiveHints;
      state.isSlicedPreview = isSubsetPages;

      const buf = await file.arrayBuffer();
      state.uploadHash = await client.hashBytes(buf);

      if (state.health?.authMode !== 'required' && !isSubsetPages && !hasCustomHints) {
        const localHit = client.getLocalCache(state.uploadHash);
        if (localHit && localHit.musicxml) {
          try {
            const model = sfParseMusicXml(localHit.musicxml, { finished: true });
            if (localHit.instrument && state.instrument === 'auto') state.instrument = localHit.instrument;
            if (localHit.title) state.title = localHit.title;
            enterReview(model, 'Loaded your previously verified copy from this browser.', '', null, { rawXml: localHit.musicxml });
            return;
          } catch { }
        }
      }

      resetLiveScanState();
      state.screen = 'scanning';
      state.scanStage = browserScan ? 'Preparing…' : 'Uploading…';
      state.scanDetail = browserScan ? 'Opening your file…' : 'Sending your file to the scan server…';
      state.scanProgress = 5;
      state.scanElapsedMs = 0;
      state.scanCurrentPage = null;
      state.scanTotalPages = isSubsetPages ? selectedPages.length : (state.pdfTotalPages || null);
      state.liveScan.totalPages = state.scanTotalPages || 0;
      state.liveScan.progress = 5;
      state.liveScan.stageDetail = state.scanDetail;
      addLiveActivity({
        id: 'upload-start',
        kind: 'working',
        text: `Starting scan of ${file.name || 'score'}${state.scanTotalPages > 1 ? ` (${state.scanTotalPages} pages)` : ''}…`
      });
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      state.pollAbort = ctrl;
      renderScanning();

      const startAt = Date.now();
      const created = await client.createJob(file, {
        invite,
        instrument: state.instrument,
        title: state.title,
        scanMode: state.scanMode,
        pages: isSubsetPages ? selectedPages : undefined,
        hints: effectiveHints || undefined,
        skipCache: (opts?.skipCache || isSubsetPages || hasCustomHints) ? true : undefined,
        signal: ctrl?.signal
      });

      if (state.destroyed || ctrl?.signal.aborted) {
        if (ctrl?.signal.aborted && created.jobId) client.cancelJob?.(created.jobId)?.catch(() => {});
        return;
      }
      if (!created.ok) {
        if (created.errorCode === 'SCAN_INVITE_REQUIRED') state.scanInvite = '';
        if (created.aborted) {
          resetLiveScanState();
          state.screen = 'upload';
          renderUpload();
          return;
        }
        resetLiveScanState();
        showErrorScreen(
          created.unreachable ? 'Scan server not reachable' : 'Could not start scan',
          created.error || 'Please try starting the scan again.',
          'retry'
        );
        return;
      }

      state.jobId = created.jobId;
      if (invite) state.scanInvite = invite;
      state.liveScan.jobId = created.jobId;
      state.liveScan.active = true;
      winState.jobId = created.jobId;
      winState.songAnswers = null;
      winState.title = state.title;
      winState.instrument = state.instrument;
      if (typeof onChange === 'function') onChange();
      if (created.status === 'completed' && created.cacheHit) {
        if (!confirm('This file was scanned and verified before.\n\nClick OK to load the saved scan, or Cancel to scan it fresh.')) {
          return startScanUpload(file, { ...(opts || {}), skipCache: true });
        }
        const doneJob = await client.getJob(created.jobId, ctrl?.signal);
        if (doneJob.ok && (doneJob.correctedMusicxml || doneJob.rawMusicxml)) {
          resetLiveScanState();
          await reloadSlicedPdfPreview(doneJob.jobId);
          const xml = doneJob.correctedMusicxml || doneJob.rawMusicxml;
          const model = readJobScore(doneJob, effectiveHints);
          const warnParts = [];
          if (doneJob.warning) warnParts.push(doneJob.warning);
          else if (Array.isArray(doneJob.skippedPages) && doneJob.skippedPages.length) warnParts.push(`Skipped unreadable page(s): ${doneJob.skippedPages.join(', ')}`);
          const cueWarn = formatSpokenCuesWarning(doneJob.detectedSpokenCues);
          if (cueWarn) warnParts.push(cueWarn);
          enterReview(model, 'Instant match — loaded previously verified scan from the server.', warnParts.join(' '), doneJob.correctedMusicxml ? null : doneJob.pdfTextMeta, {
            alternateRuns: doneJob.alternateRuns, rawXml: xml, partialPages: doneJob.partialPages,
            skippedPages: doneJob.skippedPages
          });
          pollAlternateRunsInBackground(doneJob);
          return;
        }
      }

      const job = await client.pollJob(created.jobId, {
        intervalMs: 320,
        signal: ctrl?.signal,
        onProgress: (j, elapsed) => {
          if (state.destroyed || ctrl?.signal.aborted) return;
          const rawP = Number(j.progress);
          const pct = Number.isFinite(rawP)
            ? (rawP > 0 && rawP <= 1 ? Math.round(rawP * 100) : Math.round(rawP))
            : (j.status === 'processing' ? 35 : 10);
          state.scanStage = friendlyStage(j.stage, j.status);
          state.scanDetail = j.stageDetail || state.scanStage;
          state.scanProgress = Math.max(5, Math.min(98, pct));
          state.scanElapsedMs = elapsed || (Date.now() - startAt);
          if (j.currentPage != null) state.scanCurrentPage = Number(j.currentPage);
          if (j.totalPages != null) state.scanTotalPages = Number(j.totalPages);
          const ls = state.liveScan;
          ls.progress = state.scanProgress;
          ls.stageDetail = state.scanDetail;
          if (j.currentPage != null) ls.currentPage = Number(j.currentPage);
          if (j.totalPages != null) ls.totalPages = Number(j.totalPages);
          ls.livePreview = (j.livePreview && typeof j.livePreview === 'object') ? j.livePreview : null;
          handlePartialPagesProgress(j, created.jobId, ctrl?.signal, effectiveHints, j.scanMode || state.scanMode || 'full');
          if (!state.destroyed && state.screen === 'scanning') {
            updateScanningDOM();
          }
        }
      });

      if (state.destroyed || ctrl?.signal.aborted) return;
      state.pollAbort = null;
      if (job.status === 'cancelled') {
        winState.jobId = null;
        if (typeof onChange === 'function') onChange();
        resetLiveScanState();
        state.screen = 'upload';
        renderUpload();
        showToast('That scan was cancelled.');
        return;
      }
      if (!job.ok || job.status === 'failed') {
        if (job.aborted) {
          resetLiveScanState();
          state.screen = 'upload';
          renderUpload();
          return;
        }
        resetLiveScanState();
        showErrorScreen(
          'Could not read sheet music from this scan',
          job.error || 'Try another copy of the page.',
          'scan'
        );
        return;
      }

      handlePartialPagesProgress(job, created.jobId, null, job.hints || effectiveHints, job.scanMode || state.scanMode || 'full');
      const lsBefore = state.liveScan;
      await Promise.allSettled(Array.from(lsBefore?.inFlightPromises || []));
      if (state.destroyed || state.screen !== 'scanning' || state.liveScan !== lsBefore || !state.liveScan) return;
      const lsDone = state.liveScan;
      lsDone.active = false;
      lsDone.completedJob = job;
      lsDone.completedHints = effectiveHints;
      const totalPages = Math.max(state.scanTotalPages || 0, lsDone.totalPages || 0, lsDone.loadedPages?.size || 0, 1);
      const answeredIds = getAnsweredQuickCheckIdSet();
      const remainingCount = (state.quickCheckQueue || []).filter(c => c && !answeredIds.has(c.id)).length;
      state.scanProgress = 100;
      const skipped = new Set(job.skippedPages || []).size;
      const scanned = Math.max(0, totalPages - skipped);
      state.scanStage = `${scanned} page${scanned === 1 ? '' : 's'} scanned`;
      state.scanDetail = remainingCount > 0
        ? `${remainingCount} item${remainingCount === 1 ? '' : 's'} to review`
        : '';
      if (skipped) state.scanDetail = `${skipped} page${skipped === 1 ? ' was' : 's were'} skipped.`;
      addLiveActivity({
        id: 'scan-complete',
        kind: 'done',
        text: state.scanStage
      });
      updateScanningDOM();
    }

    async function openFullEditorFromScan() {
      const ls = state.liveScan;
      if (!ls || !ls.completedJob || ls.openingReview) return;
      ls.openingReview = true;
      host.querySelectorAll('#sf-scan-open-editor').forEach(btn => {
        btn.disabled = true;
        btn.textContent = 'Opening editor\u2026';
      });
      try {
        await enterReviewWithLiveDecisions(ls.completedJob, ls.completedHints);
      } finally {
        if (state.liveScan === ls) ls.openingReview = false;
      }
    }

    // ---------- 2-Column Live Scanning Screen, Mini OSMD Preview & Direct Fixes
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
        updateScanningLogDOM();
      }
    }

    function getLivePdfPageNumber(scanPageNum) {
      // During scanning the preview PDF is still the ORIGINAL upload (the
      // sliced replacement only loads at review), so scan page N must map
      // through selectedPages to the original page actually being read.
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
      // Scanning never stops to ask about a bar: the page keeps building on screen and every
      // flagged bar goes to the full editor, which checks the whole score again when it opens.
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
      stopLivePreview();
      cancelLiveRenderTask();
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
        resetLiveScanState();
        if (state.file && typeof sfRenderPreflightScreen === 'function') {
          openPreflight(state.file, true);
          showToast('Scan canceled. Your options were kept.');
        } else {
          state.screen = 'upload';
          renderUpload();
        }
        return;
      }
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
              updateScanningDOM();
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

      // Map an original index through structural edits already applied, in
      // the order they were applied (each recorded index is in the measure
      // space current at its own application time).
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
      // Replay edits in the exact order the teacher answered the cards:
      // later answers were given against earlier ones, so grouping
      // structural edits last can apply a tweak to the wrong bar.
      // Ops staged inside one card were authored against that card's own
      // evolving working model, so each decision remaps through a snapshot
      // of PRIOR decisions' structural ops only — never through its own
      // earlier ops (which its authored indices already account for).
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
            // Dedupe only against prior decisions, never within this one:
            // [delete@10, merge@10] staged on one card is two real edits.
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

    // A job's score: the teacher's corrected copy exactly as saved, or the fresh scan with repairs.
    function readJobScore(job, fallbackHints) {
      const hints = job.hints || fallbackHints;
      state.lastJobHints = hints || null;
      if (job.correctedMusicxml) return sfParseMusicXml(job.correctedMusicxml, { finished: true });
      const model = sfParseMusicXml(job.rawMusicxml, hints ? { hints } : undefined);
      const mode = job.scanMode || state.scanMode || 'full';
      if (typeof sfFilterScoreByMode === 'function' && mode !== 'full') sfFilterScoreByMode(model, mode);
      return model;
    }

    // The scan's own page numbers. Once only the chosen pages are loaded, the viewer counts from 1 again.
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
      showToast('Putting the staves together again…');
      const job = await client.relines(jobId, hints);
      state.relining = false;
      if (state.destroyed || state.jobId !== jobId || state.screen !== 'review') return;
      if (!job?.ok) { showToast(job?.error || 'Could not put the staves back. Your score is unchanged.'); return; }
      stopPlayback();
      // Asking the same thing twice would not help: the teacher has said all there is to say.
      if (JSON.stringify(sfNormalizeScanHints(before)) === JSON.stringify(hints)) setSongAnswer('lines', 'skip');
      state.dirty = false;
      await finishRestoredJob({ ...job, correctedMusicxml: null });
    }

    async function enterReviewWithLiveDecisions(job, effectiveHints) {
      stopLivePreview();
      cancelLiveRenderTask();
      state.qcOsmd = null;
      const lineHints = state.liveScan?.lineHints;
      if (lineHints && !job.correctedMusicxml) {
        const relined = await client.relines(job.jobId, lineHints);
        if (state.destroyed || state.jobId !== job.jobId) return;
        if (relined?.ok) job = relined;
        else showToast('Your answer about the extra staff could not be used. You can answer again in the editor.');
      }

      const xml = job.correctedMusicxml || job.rawMusicxml;
      if (!xml) {
        resetLiveScanState();
        showErrorScreen('No music detected', 'The reader did not find usable notation on the selected pages.', 'scan');
        return;
      }

      const savedDecisions = (state.quickCheckDecisions || []).slice();
      const savedPartialPages = (Array.isArray(job.partialPages) && job.partialPages.length)
        ? job.partialPages
        : Array.from(state.liveScan?.pageMetas?.values() || []);

      try {
        await reloadSlicedPdfPreview(job.jobId);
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

        resetLiveScanState();
        enterReview(applied.working, banner, warnParts.join(' '), job.correctedMusicxml ? null : job.pdfTextMeta, {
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

        // Preserve mid-scan fixes on the Undo stack so Cmd+Z reverts cleanly back to the raw scan
        if (applied.changedAny && typeof SfHistory === 'function') {
          const hist = new SfHistory(baseModel, 100);
          const preGate = new SfSaveGate(sfAnalyzeFlags(baseModel, {
            instrument: (state.instrument === 'auto' || state.instrument === 'choir')
              ? sfDetectInstrument(baseModel.parts?.[0]?.name || '')
              : state.instrument
          }));
          if (hist._stack && hist._stack[0]) {
            hist._stack[0]._uiSnap = {
              saveGateRecords: cloneSaveGateRecords(preGate),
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
          saveCurrentHistoryUiSnapshot();
        } else {
          saveCurrentHistoryUiSnapshot();
        }

        updateTopBarState();
        renderFlagStrip();
        updateMeasureOverlays();
        renderOriginalPane();
        pollAlternateRunsInBackground(job);

        const summaryParts = [];
        if (applied.appliedCount > 0) summaryParts.push(`Applied ${applied.appliedCount} quick fix${applied.appliedCount === 1 ? '' : 'es'}`);
        if (confirmedCount > 0) summaryParts.push(`${confirmedCount} bar${confirmedCount === 1 ? '' : 's'} checked`);
        if (applied.flaggedItems.length > 0) summaryParts.push(`${applied.flaggedItems.length} flagged to review`);
        if (heldBackCount > 0) summaryParts.push(`${heldBackCount} bar${heldBackCount === 1 ? '' : 's'} with missing beats or errors kept flagged`);
        if (summaryParts.length) showToast(summaryParts.join(' · '));
      } catch (err) {
        resetLiveScanState();
        showErrorScreen('Could not open the digital score', err?.message || 'Try scanning a single clear page.', 'scan');
      }
    }

    function getLiveAspectH() {
      const d = state.liveContentDims;
      if (d && d.w > 0 && d.h > 0) return (d.h / d.w) * 100;
      return 129.4;
    }

    function syncLiveSheetBounds(contentW, contentH) {
      const frame = host.querySelector('#sf-live-frame');
      const sheet = host.querySelector('#sf-live-sheet');
      if (!frame || !sheet) return;
      if (!contentW || !contentH) {
        sheet.style.width = '100%';
        sheet.style.height = '100%';
        return;
      }
      const prev = state.liveContentDims;
      const ratioChanged = !prev || Math.abs((prev.h / prev.w) - (contentH / contentW)) > 0.005;
      state.liveContentDims = { w: contentW, h: contentH };
      const fw = frame.clientWidth || 0;
      const fh = frame.clientHeight || 0;
      if (fw <= 0 || fh <= 0) return;
      const scale = Math.min(fw / contentW, fh / contentH);
      sheet.style.width = `${Math.max(1, Math.round(contentW * scale))}px`;
      sheet.style.height = `${Math.max(1, Math.round(contentH * scale))}px`;
      if (ratioChanged && state.screen === 'scanning') {
        const ls = state.liveScan;
        const total = getLiveScanTotal();
        const viewPage = Math.max(1, Math.min(total, Number(state.liveViewPage) || 1));
        const pageMeta = ls?.pageMetas?.get(viewPage) || null;
        const activeBox = getActiveBoxOnPage(viewPage);
        const useZoom = !!activeBox && state.liveZoomToBar;
        const isReading = !!(ls && ls.active && Number(ls.currentPage) === viewPage && !ls.loadedPages.has(viewPage));
        renderLiveOverlaySVG(pageMeta, activeBox, useZoom, viewPage, isReading);
      }
    }

    function getManualFlagId(pageNum, localMi) {
      return `manual-p${Number(pageNum) || 1}-m${Number(localMi) || 0}`;
    }

    function isManualLiveFlagged(pageNum, localMi) {
      const id = getManualFlagId(pageNum, localMi);
      return (state.quickCheckDecisions || []).some(d => d && d.id === id);
    }

    function getLiveAutoFlagId(pageNum, localMi) {
      return `live-flag-p${Number(pageNum) || 1}-m${Number(localMi) || 0}`;
    }

    function getLiveAutoFlagDecision(pageNum, localMi) {
      const id = getLiveAutoFlagId(pageNum, localMi);
      return (state.quickCheckDecisions || []).find(d => d && d.id === id) || null;
    }

    function setLiveAutoFlagVerdict(pageNum, localMi, measureNumber, rule, verdict) {
      const p = Number(pageNum) || 1;
      const mi = Number(localMi) || 0;
      const mNum = measureNumber != null && measureNumber !== '' ? String(measureNumber) : String(mi + 1);
      const id = getLiveAutoFlagId(p, mi);
      const filtered = (state.quickCheckDecisions || []).filter(d => !d || d.id !== id);
      if (verdict === 'undo') {
        state.quickCheckDecisions = filtered;
      } else {
        state.quickCheckDecisions = filtered.concat([{
          id,
          page: p,
          localMeasureIndex: mi,
          measureNumber: mNum,
          rule: rule || 'live_flag',
          autoAccepted: false,
          verdict: verdict === 'confirmed' ? 'confirmed' : 'needs_fix',
          question: `Page ${getLivePdfPageNumber(p)}, bar ${mNum}: Reviewed during scan.`,
          actionLabel: verdict === 'confirmed' ? 'Looks right' : 'Kept for editor',
          fixOp: null
        }]);
        showToast(verdict === 'confirmed'
          ? `Cleared flag on page ${getLivePdfPageNumber(p)}, bar ${mNum}`
          : `Kept page ${getLivePdfPageNumber(p)}, bar ${mNum} flagged for the editor`);
      }
      updateQuickCheckCardDOM(true);
      updateLiveStripAndCaption();
      renderLivePreviewPage();
    }

    function toggleManualLiveFlag(pageNum, localMi, measureNumber) {
      const p = Number(pageNum) || 1;
      const mi = Number(localMi) || 0;
      const mNum = measureNumber != null && measureNumber !== '' ? String(measureNumber) : String(mi + 1);
      const id = getManualFlagId(p, mi);
      const list = state.quickCheckDecisions || [];
      const exists = list.some(d => d && d.id === id);
      if (exists) {
        state.quickCheckDecisions = list.filter(d => !d || d.id !== id);
        showToast(`Unflagged page ${getLivePdfPageNumber(p)}, bar ${mNum}`);
      } else {
        state.quickCheckDecisions = list.concat([{
          id,
          page: p,
          localMeasureIndex: mi,
          measureNumber: mNum,
          rule: 'manual_flag',
          autoAccepted: false,
          verdict: 'needs_fix',
          question: `Page ${getLivePdfPageNumber(p)}, bar ${mNum}: Flagged by you for review.`,
          actionLabel: 'Flagged by you',
          fixOp: null
        }]);
        showToast(`Flagged page ${getLivePdfPageNumber(p)}, bar ${mNum} for review`);
      }
      updateQuickCheckCardDOM(true);
      updateLiveStripAndCaption();
      renderLivePreviewPage();
    }

    function renderLiveOverlaySVG(pageMeta, activeBox, isCropped, viewPage, isReadingThisPage) {
      const overlay = host.querySelector('#sf-live-overlay');
      if (!overlay) return;
      if (isCropped) {
        overlay.innerHTML = '';
        return;
      }
      const aspectH = getLiveAspectH();
      overlay.setAttribute('viewBox', `0 0 100 ${aspectH.toFixed(2)}`);
      overlay.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      const ls = state.liveScan;
      const showDetails = state.liveShowDetails !== false;
      const parts = [];

      if (isReadingThisPage && ls?.livePreview && Number(ls.livePreview.page) === Number(viewPage)) {
        const lp = ls.livePreview;
        const staffBoxes = Array.isArray(lp.staffBoxes) ? lp.staffBoxes : [];
        const staffIdx = Number(lp.staffIndex) || 0;
        const staffDone = Number(lp.staffDone) || 0;
        if (staffBoxes.length > 0) {
          for (let i = 0; i < staffBoxes.length; i++) {
            const sb = staffBoxes[i];
            if (!sb) continue;
            const x = (Number(sb.x) || 0) * 100;
            const y = (Number(sb.y) || 0) * aspectH;
            const w = (Number(sb.w) || 0) * 100;
            const h = (Number(sb.h) || 0) * aspectH;
            if (w <= 0 || h <= 0) continue;
            let cls = 'sf-live-staff queued';
            if (i < staffDone) cls = 'sf-live-staff done';
            else if (staffIdx > 0 && i === staffIdx - 1) cls = 'sf-live-staff active';
            parts.push(`<rect class="${cls}" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="0.6"/>`);
          }
        }
        if (showDetails && Array.isArray(lp.noteDots) && lp.noteDots.length) {
          for (const nd of lp.noteDots) {
            if (!nd) continue;
            const cx = (Number(nd.x) || 0) * 100;
            const cy = (Number(nd.y) || 0) * aspectH;
            parts.push(`<circle class="sf-live-note live" cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="0.62"/>`);
          }
        }
      } else if (pageMeta) {
        const pageFlags = ls?.pageFlags?.get(viewPage) || null;
        const qcByLocal = new Map();
        for (const q of (state.quickCheckQueue || [])) {
          if (q && Number(q.page) === Number(viewPage)) {
            qcByLocal.set(Number(q.localMeasureIndex), q);
          }
        }

        const mBoxes = Array.isArray(pageMeta.measureBoxes) ? pageMeta.measureBoxes : [];
        if (mBoxes.length && showDetails) {
          for (const mb of mBoxes) {
            if (!mb) continue;
            const x = (Number(mb.x) || 0) * 100;
            const y = (Number(mb.y) || 0) * aspectH;
            const w = (Number(mb.w) || 0) * 100;
            const h = (Number(mb.h) || 0) * aspectH;
            if (w <= 0 || h <= 0) continue;
            const mi = Number(mb.measureIndex);
            const mNum = mb.measureNumber != null ? String(mb.measureNumber) : String(mi + 1);
            const fm = pageFlags?.measures?.[mi];
            const findings = (fm && Array.isArray(fm.findings)) ? fm.findings.filter(f => f && !f.advisory) : [];
            const autoDec = getLiveAutoFlagDecision(viewPage, mi);
            const isCleared = !!(autoDec && autoDec.verdict === 'confirmed');
            const hasFlag = findings.length > 0 && !isCleared;
            const isManual = isManualLiveFlagged(viewPage, mi) || !!(autoDec && autoDec.verdict === 'needs_fix');
            const qcItem = qcByLocal.get(mi) || null;
            const cls = isManual
              ? 'sf-live-bar user-flag'
              : ((qcItem || hasFlag) ? 'sf-live-bar warn' : 'sf-live-bar clean');
            const tip = isManual
              ? `Bar ${mNum} — Flagged for review (click to unflag)`
              : (qcItem
                ? `Bar ${mNum} — ${qcItem.question}`
                : (hasFlag
                  ? `Bar ${mNum} — ${findings[0].message || 'Check this bar'} (click to flag)`
                  : `Bar ${mNum} — Click to flag for review`));
            const qcAttr = qcItem ? ` data-sf-live-qc="${hEsc(qcItem.id)}" style="pointer-events:auto;cursor:pointer"` : '';
            parts.push(`<rect class="${cls}" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="0.5"${qcAttr}><title>${hEsc(tip)}</title></rect>`);
            if (state.liveSpotlight && state.liveSpotlight.page === viewPage && state.liveSpotlight.measureIndex === mi) {
              parts.push(`<rect class="sf-live-box" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="0.6"/>`);
            }
          }
        } else if (Array.isArray(pageMeta.staffBoxes)) {
          for (const sb of pageMeta.staffBoxes) {
            if (!sb) continue;
            const x = (Number(sb.x) || 0) * 100;
            const y = (Number(sb.y) || 0) * aspectH;
            const w = (Number(sb.w) || 0) * 100;
            const h = (Number(sb.h) || 0) * aspectH;
            if (w <= 0 || h <= 0) continue;
            parts.push(`<rect class="sf-live-band clean" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="0.8"/>`);
          }
        }

        if (showDetails && Array.isArray(pageMeta.wordBoxes) && pageMeta.wordBoxes.length) {
          for (const wb of pageMeta.wordBoxes) {
            if (!wb) continue;
            const x = (Number(wb.x) || 0) * 100;
            const y = (Number(wb.y) || 0) * aspectH;
            const w = (Number(wb.w) || 0) * 100;
            const h = (Number(wb.h) || 0) * aspectH;
            if (w <= 0 || h <= 0) continue;
            parts.push(`<rect class="sf-live-word" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="0.35"/>`);
          }
        }

        if (showDetails && Array.isArray(pageMeta.noteDots) && pageMeta.noteDots.length) {
          for (const nd of pageMeta.noteDots) {
            if (!nd) continue;
            const cx = (Number(nd.x) || 0) * 100;
            const cy = (Number(nd.y) || 0) * aspectH;
            const pCls = `p${Math.min(3, Math.max(0, Number(nd.p) || 0))}`;
            parts.push(`<circle class="sf-live-note ${pCls}" cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="0.62"/>`);
          }
        }
      }

      if (activeBox) {
        const x = activeBox.x * 100;
        const y = activeBox.y * aspectH;
        const w = activeBox.w * 100;
        const h = activeBox.h * aspectH;
        parts.push(`<rect class="sf-live-box" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="0.8"/>`);
      }
      overlay.innerHTML = parts.join('');
    }

    async function renderLivePreviewPage() {
      const canvas = host.querySelector('#sf-live-canvas');
      const img = host.querySelector('#sf-live-img');
      const sweep = host.querySelector('#sf-live-sweep');
      const tag = host.querySelector('#sf-live-box-tag');
      const zoomBtn = host.querySelector('#sf-live-zoom-btn');
      const detailsBtn = host.querySelector('#sf-live-details-btn');
      if (!canvas || !img) return;
      // Sequence guard: poll ticks and card switches can overlap renders;
      // only the newest call may draw or claim the cache key, otherwise a
      // slow stale render overwrites the current crop and the next tick
      // re-renders it back (visible flapping between bars).
      const mySeq = (state.liveRenderSeq = (state.liveRenderSeq || 0) + 1);
      const superseded = () => state.destroyed || state.screen !== 'scanning' || mySeq !== state.liveRenderSeq;

      const ls = state.liveScan;
      const total = getLiveScanTotal();
      const viewPage = Math.max(1, Math.min(total, Number(state.liveViewPage) || 1));
      const pageMeta = ls?.pageMetas?.get(viewPage) || null;
      const activeItem = getActiveQuickCheckItem();
      const activeBox = getActiveBoxOnPage(viewPage);
      const canZoom = !!activeBox;
      const useZoom = canZoom && state.liveZoomToBar;

      if (zoomBtn) {
        zoomBtn.hidden = !canZoom;
        zoomBtn.textContent = useZoom ? 'Full page' : 'Zoom to bar';
        zoomBtn.setAttribute('aria-pressed', String(useZoom));
      }

      const hasRichOverlay = !!(
        (pageMeta && ((pageMeta.noteDots && pageMeta.noteDots.length) || (pageMeta.wordBoxes && pageMeta.wordBoxes.length) || (pageMeta.measureBoxes && pageMeta.measureBoxes.length)))
        || (ls?.livePreview && Number(ls.livePreview.page) === viewPage && ls.livePreview.noteDots?.length)
      );
      if (detailsBtn) {
        detailsBtn.hidden = !hasRichOverlay || useZoom;
        const on = state.liveShowDetails !== false;
        detailsBtn.classList.toggle('on', on);
        detailsBtn.setAttribute('aria-pressed', String(on));
        const hasWords = !!(pageMeta && pageMeta.wordBoxes && pageMeta.wordBoxes.length);
        detailsBtn.textContent = hasWords ? 'Notes & words' : 'Notes & bars';
      }

      if (tag) {
        if (activeItem && Number(activeItem.page) === viewPage && activeBox) {
          tag.hidden = false;
          tag.textContent = `PDF \u00b7 Page ${getLivePdfPageNumber(viewPage)}, ${getBarLabelForItem(activeItem)}`;
        } else {
          tag.hidden = true;
        }
      }

      const isReadingThisPage = !!(ls && ls.active && Number(ls.currentPage) === viewPage && !ls.loadedPages.has(viewPage));
      renderLiveOverlaySVG(pageMeta, activeBox, useZoom, viewPage, isReadingThisPage);
      if (sweep) sweep.hidden = !isReadingThisPage || useZoom;
      if (state.liveContentDims && !useZoom) {
        syncLiveSheetBounds(state.liveContentDims.w, state.liveContentDims.h);
      }

      // Build cache key so repeated 850ms poll ticks never re-render an unchanged PDF page or crop
      const boxKey = useZoom && activeBox
        ? `${activeBox.x.toFixed(3)},${activeBox.y.toFixed(3)},${activeBox.w.toFixed(3)},${activeBox.h.toFixed(3)}`
        : 'full';
      const srcKind = (state.fileKind === 'pdf' && state.pdfDoc) ? 'pdf' : 'img';
      const renderKey = `${state.jobId}:${srcKind}:${viewPage}:${boxKey}`;

      if (srcKind === 'pdf' && state.pdfDoc) {
        img.hidden = true;
        canvas.hidden = false;
        // Cancel first: a cache-hit supersede must stop any in-flight stale
        // render, or it keeps painting the wrong page under this one.
        cancelLiveRenderTask();
        if (state.liveCropCacheKey === renderKey) return;
        const pdfPageNum = Math.max(1, Math.min(state.pdfDoc.numPages || 1, getLivePdfPageNumber(viewPage)));
        try {
          const page = await state.pdfDoc.getPage(pdfPageNum);
          if (superseded()) return;
          const vp1 = page.getViewport({ scale: 1 });
          if (useZoom && activeBox) {
            const padX = 0.06;
            const padY = 0.08;
            const rx = Math.max(0, activeBox.x - padX);
            const ry = Math.max(0, activeBox.y - padY);
            const rw = Math.min(1 - rx, activeBox.w + padX * 2);
            const rh = Math.min(1 - ry, activeBox.h + padY * 2);
            const desiredScale = Math.min(3.0, Math.max(2.2, 1600 / Math.max(1, vp1.width * rw)));
            const maxDimScale = 2200 / Math.max(1, vp1.width, vp1.height);
            const renderScale = Math.min(desiredScale, Math.max(1.2, maxDimScale));
            const fullVp = page.getViewport({ scale: renderScale });
            const off = document.createElement('canvas');
            off.width = Math.max(1, Math.round(fullVp.width));
            off.height = Math.max(1, Math.round(fullVp.height));
            const offCtx = off.getContext('2d');
            offCtx.fillStyle = '#ffffff';
            offCtx.fillRect(0, 0, off.width, off.height);
            const task = page.render({ canvasContext: offCtx, viewport: fullVp });
            state.liveRenderTask = task;
            await task.promise;
            if (superseded()) return;
            state.liveRenderTask = null;

            const sx = Math.max(0, Math.floor(rx * off.width));
            const sy = Math.max(0, Math.floor(ry * off.height));
            const sw = Math.max(1, Math.min(off.width - sx, Math.ceil(rw * off.width)));
            const sh = Math.max(1, Math.min(off.height - sy, Math.ceil(rh * off.height)));
            canvas.width = sw;
            canvas.height = sh;
            const c2d = canvas.getContext('2d');
            c2d.fillStyle = '#ffffff';
            c2d.fillRect(0, 0, sw, sh);
            c2d.drawImage(off, sx, sy, sw, sh, 0, 0, sw, sh);

            // Draw crisp highlight outline over the exact measure box inside the cropped frame
            const hx = ((activeBox.x * off.width) - sx);
            const hy = ((activeBox.y * off.height) - sy);
            const hw = activeBox.w * off.width;
            const hh = activeBox.h * off.height;
            c2d.save();
            c2d.strokeStyle = '#3b6cf6';
            c2d.lineWidth = Math.max(2, Math.round(Math.min(sw, sh) * 0.008));
            c2d.fillStyle = 'rgba(59, 108, 246, 0.08)';
            c2d.fillRect(hx, hy, hw, hh);
            c2d.strokeRect(hx, hy, hw, hh);
            c2d.restore();
            syncLiveSheetBounds(sw, sh);
            state.liveCropCacheKey = renderKey;
          } else {
            const frame = host.querySelector('#sf-live-frame');
            const targetW = Math.max(300, (frame?.clientWidth || 440) * Math.min(2, window.devicePixelRatio || 1));
            const scale = Math.min(2.2, targetW / Math.max(1, vp1.width));
            const vp = page.getViewport({ scale });
            // Render offscreen like the zoom branch: a stale full-page render
            // must never paint the visible canvas (guards cannot un-paint).
            const off = document.createElement('canvas');
            off.width = Math.max(1, Math.round(vp.width));
            off.height = Math.max(1, Math.round(vp.height));
            const offCtx = off.getContext('2d');
            offCtx.fillStyle = '#ffffff';
            offCtx.fillRect(0, 0, off.width, off.height);
            const task = page.render({ canvasContext: offCtx, viewport: vp });
            state.liveRenderTask = task;
            await task.promise;
            if (superseded()) return;
            state.liveRenderTask = null;
            canvas.width = off.width;
            canvas.height = off.height;
            const c2d = canvas.getContext('2d');
            c2d.fillStyle = '#ffffff';
            c2d.fillRect(0, 0, canvas.width, canvas.height);
            c2d.drawImage(off, 0, 0);
            syncLiveSheetBounds(canvas.width, canvas.height);
            state.liveCropCacheKey = renderKey;
          }
        } catch (err) {
          if (superseded()) return;
          if (err && err.name === 'RenderingCancelledException') return;
          state.liveRenderTask = null;
        }
        return;
      }

      // Image upload fallback
      const imgUrl = (pageMeta && state.jobId && client && typeof client.partialPageImageUrl === 'function' && state.liveImageFailedKey !== `${state.jobId}:${viewPage}`)
        ? client.partialPageImageUrl(state.jobId, viewPage)
        : (state.fileObjectUrl || (state.jobId && client ? client.originalUrl(state.jobId) : ''));

      if (!imgUrl) {
        canvas.hidden = true;
        img.hidden = true;
        return;
      }

      if (useZoom && activeBox) {
        // Draw cropped image onto canvas
        img.hidden = true;
        canvas.hidden = false;
        if (state.liveCropCacheKey === renderKey) return;
        const loader = new Image();
        loader.crossOrigin = 'anonymous';
        loader.onload = () => {
          if (superseded()) return;
          const iw = loader.naturalWidth || 1;
          const ih = loader.naturalHeight || 1;
          const padX = 0.06;
          const padY = 0.08;
          const rx = Math.max(0, activeBox.x - padX);
          const ry = Math.max(0, activeBox.y - padY);
          const rw = Math.min(1 - rx, activeBox.w + padX * 2);
          const rh = Math.min(1 - ry, activeBox.h + padY * 2);
          const sx = Math.floor(rx * iw);
          const sy = Math.floor(ry * ih);
          const sw = Math.max(1, Math.min(iw - sx, Math.ceil(rw * iw)));
          const sh = Math.max(1, Math.min(ih - sy, Math.ceil(rh * ih)));
          canvas.width = sw;
          canvas.height = sh;
          const c2d = canvas.getContext('2d');
          c2d.fillStyle = '#ffffff';
          c2d.fillRect(0, 0, sw, sh);
          c2d.drawImage(loader, sx, sy, sw, sh, 0, 0, sw, sh);
          c2d.strokeStyle = '#3b6cf6';
          c2d.lineWidth = Math.max(2, Math.round(Math.min(sw, sh) * 0.01));
          c2d.fillStyle = 'rgba(59, 108, 246, 0.08)';
          const hx = (activeBox.x * iw) - sx;
          const hy = (activeBox.y * ih) - sy;
          c2d.fillRect(hx, hy, activeBox.w * iw, activeBox.h * ih);
          c2d.strokeRect(hx, hy, activeBox.w * iw, activeBox.h * ih);
          syncLiveSheetBounds(sw, sh);
          state.liveCropCacheKey = renderKey;
        };
        loader.onerror = () => {
          if (superseded()) return;
          if (state.liveImageFailedKey !== `${state.jobId}:${viewPage}`) {
            state.liveImageFailedKey = `${state.jobId}:${viewPage}`;
            state.liveCropCacheKey = '';
          }
        };
        loader.src = imgUrl;
      } else {
        canvas.hidden = true;
        img.hidden = false;
        // Refresh the handler every call: assigning only on src change would
        // leave a stale superseded() closure in place on same-src poll ticks.
        img.onerror = () => {
          if (superseded()) return;
          if (state.liveImageFailedKey !== `${state.jobId}:${viewPage}`) {
            state.liveImageFailedKey = `${state.jobId}:${viewPage}`;
            const fallback = state.fileObjectUrl || (state.jobId && client ? client.originalUrl(state.jobId) : '');
            if (fallback && img.getAttribute('src') !== fallback) img.src = fallback;
          }
        };
        img.onload = () => {
          if (superseded()) return;
          if (img.naturalWidth && img.naturalHeight) {
            syncLiveSheetBounds(img.naturalWidth, img.naturalHeight);
          }
        };
        if (img.getAttribute('src') !== imgUrl) {
          img.src = imgUrl;
        } else if (img.complete && img.naturalWidth && img.naturalHeight) {
          syncLiveSheetBounds(img.naturalWidth, img.naturalHeight);
        }
        state.liveCropCacheKey = renderKey;
      }
    }

    async function renderQuickCheckMiniScore(item) {
      const container = host.querySelector('#sf-qc-score');
      if (!container || !item) return;
      const rev = state.quickCheckTweakRev[item.id] || 0;
      const key = `${item.id}:${rev}`;
      if (state.quickCheckRenderedKey === key && container.querySelector('svg')) return;
      // Sequence guard: a tweak or card switch during the async OSMD load
      // must not let the older render draw over (or cache as) the new one.
      const mySeq = (state.quickCheckRenderSeq = (state.quickCheckRenderSeq || 0) + 1);
      const qcSuperseded = () => {
        if (state.destroyed || state.screen !== 'scanning' || mySeq !== state.quickCheckRenderSeq) return true;
        const cur = getActiveQuickCheckItem();
        return !cur || cur.id !== item.id || (state.quickCheckTweakRev[item.id] || 0) !== rev;
      };

      const working = getQuickCheckWorkingModel(item);
      const previewMeasures = getQuickCheckPreviewMeasures(item);
      if (!working || !previewMeasures.length || typeof sfBuildMiniPreviewXml !== 'function') {
        container.innerHTML = '<div class="sf-qc-note">Preview unavailable for this bar.</div>';
        return;
      }
      const xml = sfBuildMiniPreviewXml(working, previewMeasures);
      if (!xml) {
        container.innerHTML = '<div class="sf-qc-note">Preview unavailable for this bar.</div>';
        return;
      }

      try {
        if (typeof loadOnce === 'function') await loadOnce('vendor/osmd.min.js');
        if (qcSuperseded()) return;
        const liveContainer = host.querySelector('#sf-qc-score');
        if (!liveContainer) return;
        const O = window.opensheetmusicdisplay;
        if (!O || !O.OpenSheetMusicDisplay) {
          liveContainer.innerHTML = '<div class="sf-qc-note">Score preview is not available.</div>';
          return;
        }
        if (!state.qcOsmd || state.qcOsmd.container !== liveContainer) {
          liveContainer.innerHTML = '';
          state.qcOsmd = new O.OpenSheetMusicDisplay(liveContainer, {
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
          if (state.qcOsmd.EngravingRules) state.qcOsmd.EngravingRules.TupletNumberLimitConsecutiveRepetitions = false;
        }
        await state.qcOsmd.load(xml);
        spDropInventedRepeat(state.qcOsmd, xml);
        if (qcSuperseded()) return;
        state.qcOsmd.zoom = 0.72;
        state.qcOsmd.render();
        state.quickCheckRenderedKey = key;
      } catch {
        if (qcSuperseded()) return;
        const liveContainer = host.querySelector('#sf-qc-score');
        if (liveContainer) {
          liveContainer.innerHTML = '<div class="sf-qc-note">Could not render a mini-score preview for this bar.</div>';
        }
      }
    }

    async function listenQuickCheckItem(item) {
      if (!item) return;
      if (livePreviewCtl.playing) {
        stopLivePreview();
        return;
      }
      stopLivePreview();
      const myToken = state.livePreviewToken;
      const working = getQuickCheckWorkingModel(item);
      const previewMeasures = getQuickCheckPreviewMeasures(item);
      if (!working || !previewMeasures.length || typeof sfModelToPlaybackScore !== 'function') {
        showToast('Preview audio is unavailable.');
        return;
      }
      if (typeof spPianoReady !== 'function' || typeof spPlay !== 'function') {
        showToast('Piano playback is unavailable.');
        return;
      }
      const sc = sfModelToPlaybackScore(working);
      const firstMi = previewMeasures[0];
      const lastMi = previewMeasures[previewMeasures.length - 1];
      const firstIdx = sc?.perf?.findIndex(x => x.w === firstMi) ?? -1;
      const pmFirst = firstIdx >= 0 ? sc.perf[firstIdx] : null;
      const pmLast = firstIdx >= 0 ? sc.perf.slice(firstIdx).find(x => x.w === lastMi) : null;
      const mFirst = sc?.measures?.[firstMi];
      const mLast = sc?.measures?.[lastMi];
      if (!mFirst || !mLast) {
        showToast('No notes to play in this bar.');
        return;
      }
      const rStart = pmFirst ? pmFirst.start : mFirst.start;
      const rEnd = pmLast ? (pmLast.start + pmLast.len) : (pmFirst ? (pmFirst.start + pmFirst.len) : (mLast.start + mLast.len));
      const evs = (sc.events || []).filter(e => e.m >= firstMi && e.m <= lastMi);
      const spk = (sc.pspokenEvents || sc.spokenEvents || []).filter(e => e.m >= firstMi && e.m <= lastMi);
      if (!evs.length && !spk.length) {
        showToast('No notes to play in this bar.');
        return;
      }

      const ctx = unlockAudioContext();
      try {
        await spPianoReady(evs.map(e => e.midi));
        if (state.destroyed || state.screen !== 'scanning' || state.livePreviewToken !== myToken) return;
        const cur = getActiveQuickCheckItem();
        if (!cur || cur.id !== item.id) return;
        if (ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
          await ctx.resume().catch(() => {});
        }
        if (state.destroyed || state.screen !== 'scanning' || state.livePreviewToken !== myToken) return;
        livePreviewCtl.sc = sc;
        livePreviewCtl.startAt = firstMi;
        spPlay(livePreviewCtl, { range: { a: rStart, b: rEnd, loop: false }, noCountIn: true, noMetro: true });
      } catch {
        stopLivePreview();
      }
    }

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
      stopLivePreview();
      state.qcOsmd = null;
      state.quickCheckRenderedKey = '';
      const cur = Math.max(0, Math.min(q.length - 1, state.quickCheckIndex || 0));
      const nextIdx = Math.max(0, Math.min(q.length - 1, cur + (dir < 0 ? -1 : 1)));
      if (nextIdx === state.quickCheckIndex) return;
      state.quickCheckIndex = nextIdx;
      const next = getActiveQuickCheckItem();
      if (next && state.liveFollowLatest) {
        state.liveViewPage = next.page;
        state.liveCropCacheKey = '';
      }
      updateScanningDOM();
    }

    function applyBatchQuickCheck(group, actionKind) {
      if (!group || !Array.isArray(group.items) || !group.items.length) return;
      stopLivePreview();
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

      if (toastMsg) showToast(toastMsg);
      state.quickCheckIndex = findNextUnansweredQuickCheckIndex((state.quickCheckIndex || 0) + 1);
      const next = getActiveQuickCheckItem();
      if (next && state.liveFollowLatest) {
        state.liveViewPage = next.page;
        state.liveCropCacheKey = '';
      }
      updateScanningDOM();
    }

    // What the teacher said about the whole song (web/scan-song-asks.js), kept with this window's scan.
    function setSongAnswer(kind, answer) {
      winState.songAnswers = { ...winState.songAnswers, [kind]: answer };
      onChange?.();
    }

    function getLiveUnresolvedQuestionCount() {
      const ls = state.liveScan;
      if (!ls) return 0;
      const pages = [...(ls.pageModels || [])].sort((a, b) => a[0] - b[0])
        .map(([page, model]) => ({ page: getLivePdfPageNumber(page), model }));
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
          if (getLivePdfPageNumber(p) === Number(target.page)) { scanPage = p; break; }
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
      updateScanningDOM();
      renderLiveOsmdOverlays(scanPage);
      const spotBtn = host.querySelector('#sf-live-osmd-ov .sf-lo-bar.is-spotlight');
      spotBtn?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    }

    function renderQuickCheckBatchBox() {
      const box = host.querySelector('#sf-qc-batch');
      if (!box) return;
      if (!LIVE_SCAN_ASKS) {   // one question about the whole song, never about single bars
        const pages = [...(state.liveScan?.pageModels || [])].sort((a, b) => a[0] - b[0])
          .map(([page, model]) => ({ page: getLivePdfPageNumber(page), model }));
        const ls = state.liveScan;
        const issue = winState.songAnswers?.lines === 'skip' ? null
          : sfLiveLineIssue(pages, ls?.lineHints || state.lastJobHints || state.scanHints);
        const asking = sfRenderLineIssue(box, issue, {
          btn: 'sf-btn sf-qc-batch-btn', text: 'sf-qc-batch-text',
          onSkip: () => { setSongAnswer('lines', 'skip'); renderQuickCheckBatchBox(); updateScanningDOM(); },
          onAnswer: (at, role) => {
            ls.lineHints = sfAnswerLineIssue(ls.lineHints || state.lastJobHints || state.scanHints, at, role);
            renderQuickCheckBatchBox();
            updateScanningDOM();
          }
        });
        if (asking) { delete box.dataset.sfBatchKey; return; }
        sfRenderScanAsk(box, sfFindSongThings(pages), winState.songAnswers, (kind, answer) => {
          setSongAnswer(kind, answer);
          state.liveSpotlight = null;
          renderQuickCheckBatchBox();
          renderLiveOsmdOverlays(Number(state.liveViewPage) || 1);
          renderLivePreviewPage();
          updateScanningDOM();
        }, { onShow: showLiveSongAskBar });
        return;
      }
      const activeItem = getActiveQuickCheckItem();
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
          box.innerHTML = `<div class="sf-qc-batch-pill">
            <span>Tuplets: ${state.liveTupletPref === 'keep' ? 'keeping all' : 'flagging all'}</span>
            <button type="button" class="sf-qc-batch-link" data-sf-batch-reset>Change</button>
          </div>`;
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

      let title = '';
      let btns = '';
      if (effectiveGroup.kind === 'tuplet') {
        title = `This piece uses ${effectiveGroup.label} (${effectiveGroup.count} clean bars found so far). Keep them all?`;
        btns = `
          <button type="button" class="sf-btn primary sf-qc-batch-btn" data-sf-batch-act="keep">Yes \u2014 keep all ${effectiveGroup.count}</button>
          <button type="button" class="sf-btn sf-qc-batch-btn" data-sf-batch-act="flag">No \u2014 flag all ${effectiveGroup.count}</button>
          <button type="button" class="sf-btn sf-qc-batch-btn" data-sf-batch-act="ask">Ask each bar</button>
        `;
      } else if (effectiveGroup.kind === 'split_measure') {
        title = `Found ${effectiveGroup.count} split bars. Handle them all at once?`;
        btns = `
          <button type="button" class="sf-btn primary sf-qc-batch-btn" data-sf-batch-act="merge">Merge all ${effectiveGroup.count}</button>
          <button type="button" class="sf-btn sf-qc-batch-btn" data-sf-batch-act="keep">Keep as 2 bars</button>
        `;
      } else if (effectiveGroup.kind === 'time_sig_change') {
        title = `Found ${effectiveGroup.count} bars that add up to ${effectiveGroup.beats}/${effectiveGroup.beatType}.`;
        btns = `
          <button type="button" class="sf-btn primary sf-qc-batch-btn" data-sf-batch-act="apply">Change all ${effectiveGroup.count} to ${effectiveGroup.beats}/${effectiveGroup.beatType}</button>
          <button type="button" class="sf-btn sf-qc-batch-btn" data-sf-batch-act="flag">Flag all</button>
        `;
      } else {
        title = `Found ${effectiveGroup.count} ${effectiveGroup.label}.`;
        btns = `
          <button type="button" class="sf-btn primary sf-qc-batch-btn" data-sf-batch-act="flag">Flag all ${effectiveGroup.count}</button>
        `;
      }

      box.innerHTML = `<div class="sf-qc-batch-text">${hEsc(title)}</div><div class="sf-qc-batch-acts">${btns}</div>`;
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
      const item = getActiveQuickCheckItem();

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
      stopLivePreview();
      state.qcOsmd = null;
      state.quickCheckRenderedKey = '';
      if (decision) {
        state.quickCheckDecisions = (state.quickCheckDecisions || []).filter(d => d.id !== decision.id);
        state.quickCheckDecisions.push(decision);
      }
      state.quickCheckIndex = findNextUnansweredQuickCheckIndex((state.quickCheckIndex || 0) + 1);
      const next = getActiveQuickCheckItem();
      if (next && state.liveFollowLatest) {
        state.liveViewPage = next.page;
        state.liveCropCacheKey = '';
      }
      updateScanningDOM();
    }

    function applyDirectQuickCheckTweak(item, kind, value) {
      if (!item) return;
      const working = getQuickCheckWorkingModel(item);
      if (!working) return;
      const targetMi = getQuickCheckTargetMeasure(item);
      const barCount = getQuickCheckMeasureCount(working);
      let staged = getQuickCheckStagedOps(item).slice();
      let preview = getQuickCheckPreviewMeasures(item).slice();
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
        const res = applySpokenOpToModel(working, targetMi);
        if (res && res.changed) {
          changed = true;
          staged = staged.filter(o => !(o.op === 'mark_spoken' && o.localMeasureIndex === targetMi));
          staged.push({ op: 'mark_spoken', localMeasureIndex: targetMi, spoken: res.spoken });
        }
      } else if (kind === 'repeat') {
        const mode = String(value || 'none');
        changed = applyRepeatOpToModel(working, targetMi, mode);
        if (changed) {
          staged = staged.filter(o => !(o.op === 'set_repeat' && o.localMeasureIndex === targetMi));
          staged.push({ op: 'set_repeat', localMeasureIndex: targetMi, repeatMode: mode });
        }
      }

      if (!changed) return;
      stopLivePreview();
      state.quickCheckStagedOps[item.id] = staged;
      state.quickCheckPreviewMeasures[item.id] = preview;
      state.quickCheckTweakRev[item.id] = (state.quickCheckTweakRev[item.id] || 0) + 1;
      state.quickCheckRenderedKey = '';
      updateQuickCheckCardDOM(true);
    }

    function undoDirectQuickCheckTweak(item) {
      if (!item) return;
      stopLivePreview();
      delete state.quickCheckWorkingModels[item.id];
      delete state.quickCheckStagedOps[item.id];
      delete state.quickCheckPreviewMeasures[item.id];
      delete state.quickCheckTargetMeasures[item.id];
      state.quickCheckTweakRev[item.id] = (state.quickCheckTweakRev[item.id] || 0) + 1;
      state.quickCheckRenderedKey = '';
      updateQuickCheckCardDOM(true);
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
        const autoDec = getLiveAutoFlagDecision(viewPage, mi);
        const isCleared = !!(autoDec && autoDec.verdict === 'confirmed');
        const hasFlag = findings.length > 0 && !isCleared;
        const isManual = isManualLiveFlagged(viewPage, mi) || !!(autoDec && autoDec.verdict === 'needs_fix');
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

    // The small note that opens when a bar is clicked while scanning: it only explains what
    // looks wrong. Nothing is fixed here; every flagged bar goes on to the full editor.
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

    // A finished page draws itself in: the staves first, then the notes staff by staff.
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
        const step = Math.min(150, 1000 / Math.max(1, staves.length));   // a full page still finishes in about 2 seconds
        const notesFrom = 380 + Math.min(300, staves.length * 45);
        staves.forEach((staff, i) => {
          show(staff, 'sf-osmd-stave-in', Math.min(300, i * 45));
          for (const el of staff.querySelectorAll('.vf-measure > :is(.vf-stavenote, .vf-beam, .vf-stem, .vf-ledgers), :scope > path')) {
            show(el, 'sf-osmd-note-in', notesFrom + i * step + 350 * Math.max(0, Math.min(1, el.getBBox().x / width)));
          }
        });
        // Words and braces are drawn beside the staves, not inside them.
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
      const superseded = () => state.destroyed || state.screen !== 'scanning' || mySeq !== state.liveOsmdSeq || !!getActiveQuickCheckItem();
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

    function buildLiveSummaryHtml(isComplete, queue) {
      const ls = state.liveScan;
      const totalPages = getLiveScanTotal();
      const viewPage = Math.max(1, Math.min(totalPages, Number(state.liveViewPage) || 1));
      const displayPage = getLivePdfPageNumber(viewPage);
      const pagePos = formatLivePagePos(viewPage, totalPages);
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
        keyLabel = formatKeySignatureLabel(k.fifths, k.mode);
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
        const bars = (meta && Number(meta.measureCount)) || getQuickCheckMeasureCount(pm);
        const notes = (meta && typeof meta.noteCount === 'number') ? meta.noteCount : countModelNotes(pm);
        const words = (meta && typeof meta.wordCount === 'number' && meta.wordCount > 0) ? meta.wordCount : countModelWords(pm);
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
          const dec = getLiveAutoFlagDecision(viewPage, mi);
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
        // Nothing is drawn until the page is fully read, so teachers never see half-read music.
        statusLine = `Digital score · Page ${displayPage}`;
        const wait = isComplete
          ? 'Open Review score to compare the finished pages.'
          : `The music appears here once ${pagePos} is read.`;
        stageHtml = `<div class="sf-live-build-paper empty"><div class="sf-live-build-empty">${hEsc(wait)}</div></div>`;
      }

      const bgNext = (!isComplete && pm && ls?.currentPage && Number(ls.currentPage) > viewPage)
        ? `Reading page ${getLivePdfPageNumber(Number(ls.currentPage))}…`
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
      const item = getActiveQuickCheckItem();
      const answeredCount = (state.quickCheckDecisions || []).length;
      const isComplete = !!state.liveScan?.completedJob;
      const ls = state.liveScan;
      const totalPages = getLiveScanTotal();
      const viewPage = Math.max(1, Math.min(totalPages, Number(state.liveViewPage) || 1));
      const hasPm = !!ls?.pageModels?.get(viewPage);

      const stateKey = item
        ? `item:${item.id}:${state.quickCheckTweakRev[item.id] || 0}`
        : `empty:${isComplete ? 'done' : (ls?.active ? 'scan' : 'idle')}:${viewPage}:${ls?.loadedPages?.size || 0}:${answeredCount}:pm:${hasPm ? 1 : 0}`;
      if (!forceRebuild && body.dataset.sfQcKey === stateKey) {
        updateQuickCheckLiveCounters();
        return;
      }
      body.dataset.sfQcKey = stateKey;

      if (!item) {
        stopLivePreview();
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
        body.innerHTML = `<div class="sf-qc-scroll sf-live-build-scroll">${summaryHtml}<div class="sf-qc-batch" id="sf-qc-batch" hidden></div></div>${answeredCount ? `<div class="sf-qc-footer">${countLine}</div>` : ''}`;
        body.querySelector('.sf-live-flags')?.addEventListener('click', (e) => {
          const actBtn = e.target.closest('[data-sf-flag-act]');
          if (actBtn) {
            setLiveAutoFlagVerdict(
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
          toggleManualLiveFlag(Number(rm.dataset.sfUnflagPage), Number(rm.dataset.sfUnflagMi), rm.dataset.sfUnflagMnum);
        });
        body.querySelector('#sf-live-osmd-ov')?.addEventListener('click', (e) => {
          const popEl = e.target.closest('.sf-lo-pop');
          if (popEl) {
            const pg = Number(popEl.dataset.sfLoPage);
            if (e.target.closest('[data-sf-lo-pop-close]')) {
              state.liveBarPop = null;
              renderLiveOsmdOverlays(pg);
            } else if (e.target.closest('[data-sf-lo-pop-flag]')) {
              toggleManualLiveFlag(pg, Number(popEl.dataset.sfLoPopMi), popEl.dataset.sfLoMnum);
            }
            return;
          }
          const btn = e.target.closest('[data-sf-lo-mi]');
          if (!btn) return;
          const pg = Number(btn.dataset.sfLoPage);
          const mi = Number(btn.dataset.sfLoMi);
          const open = state.liveBarPop;
          state.liveBarPop = (open && open.page === pg && open.mi === mi) ? null : { page: pg, mi };
          renderLiveOsmdOverlays(pg);
        });
        renderQuickCheckBatchBox();
        if (viewPm) {
          state.liveOsmdKey = '';
          renderLivePageOsmd(viewPage, viewPm);
        }
        return;
      }

      const working = getQuickCheckWorkingModel(item);
      const targetMi = getQuickCheckTargetMeasure(item);
      const barCount = getQuickCheckMeasureCount(working);
      const stagedOps = getQuickCheckStagedOps(item);
      const curTime = (typeof sfGetEffectiveTimeSig === 'function' && working)
        ? (() => { const e = sfGetEffectiveTimeSig(working, targetMi); return `${e.beats}/${e.beatType}`; })()
        : '4/4';
      const curRep = getCurrentRepeatMode(working, targetMi);
      const curSpoken = isBarAllSpoken(working, targetMi);
      const meterOpts = QC_METERS.includes(curTime) ? QC_METERS : [curTime, ...QC_METERS];
      const barLabel = getBarLabelForItem(item);
      const answeredIds = getAnsweredQuickCheckIdSet();
      const remainingCount = queue.filter(c => c && !answeredIds.has(c.id)).length;

      const actsHtml = stagedOps.length > 0
        ? `
          <button type="button" class="sf-btn primary" data-sf-qc-save-tweak>Save fix &amp; next</button>
          <button type="button" class="sf-btn" data-sf-qc-undo-tweak>Undo tweak</button>
        `
        : (Array.isArray(item.actions) ? item.actions : []).map(a =>
          `<button type="button" class="sf-btn ${a.primary ? 'primary' : ''}" data-sf-qc-act="${hEsc(a.id)}">${hEsc(a.label)}</button>`
        ).join('');

      body.innerHTML = `
        <div class="sf-qc-scroll">
          <div class="sf-qc-meta">
            <div class="sf-qc-meta-left">
              <button type="button" class="sf-qc-nav-btn" id="sf-qc-prev" title="Previous issue" aria-label="Previous issue" ${(state.quickCheckIndex || 0) <= 0 ? 'disabled' : ''}>\u2039</button>
              <span class="sf-qc-progress">${state.quickCheckIndex + 1} of ${queue.length} \u00b7 ${remainingCount} left</span>
              <button type="button" class="sf-qc-nav-btn" id="sf-qc-next" title="Next issue" aria-label="Next issue" ${(state.quickCheckIndex || 0) >= queue.length - 1 ? 'disabled' : ''}>\u203a</button>
              <span class="sf-qc-loc">PDF \u00b7 Page ${item.page}, ${hEsc(barLabel)}</span>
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

      body.querySelector('#sf-qc-prev')?.addEventListener('click', () => stepQuickCheck(-1));
      body.querySelector('#sf-qc-next')?.addEventListener('click', () => stepQuickCheck(1));
      body.querySelector('#sf-qc-listen')?.addEventListener('click', () => listenQuickCheckItem(item));
      body.querySelector('#sf-qc-meter')?.addEventListener('change', (e) => applyDirectQuickCheckTweak(item, 'meter', e.target.value));
      body.querySelector('#sf-qc-merge-prev')?.addEventListener('click', () => applyDirectQuickCheckTweak(item, 'merge_prev'));
      body.querySelector('#sf-qc-merge-next')?.addEventListener('click', () => applyDirectQuickCheckTweak(item, 'merge_next'));
      body.querySelector('#sf-qc-del-bar')?.addEventListener('click', () => applyDirectQuickCheckTweak(item, 'delete_bar'));
      body.querySelector('#sf-qc-spoken')?.addEventListener('click', () => applyDirectQuickCheckTweak(item, 'spoken'));
      body.querySelector('#sf-qc-repeat')?.addEventListener('change', (e) => applyDirectQuickCheckTweak(item, 'repeat', e.target.value));

      body.querySelector('[data-sf-qc-save-tweak]')?.addEventListener('click', () => {
        advanceQuickCheck({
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
      body.querySelector('[data-sf-qc-undo-tweak]')?.addEventListener('click', () => undoDirectQuickCheckTweak(item));

      body.querySelectorAll('[data-sf-qc-act]').forEach(btn => {
        btn.addEventListener('click', () => {
          const actId = btn.dataset.sfQcAct;
          const act = (item.actions || []).find(a => a.id === actId);
          if (!act) return;
          advanceQuickCheck({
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

      renderQuickCheckBatchBox();
      renderQuickCheckMiniScore(item);
    }

    function updateLiveStripAndCaption() {
      const cap = host.querySelector('#sf-live-caption');
      const followBtn = host.querySelector('#sf-live-follow');
      const strip = host.querySelector('#sf-live-strip');
      const ls = state.liveScan;
      const total = getLiveScanTotal();
      const viewPage = Math.max(1, Math.min(total, Number(state.liveViewPage) || 1));

      if (cap) {
        const meta = ls?.pageMetas?.get(viewPage);
        const pm = ls?.pageModels?.get(viewPage);
        const displayPage = getLivePdfPageNumber(viewPage);
        const pagePos = formatLivePagePos(viewPage, total);
        if (meta || pm) {
          const bCount = (meta && Number(meta.measureCount)) || getQuickCheckMeasureCount(pm);
          const nCount = (meta && typeof meta.noteCount === 'number') ? meta.noteCount : countModelNotes(pm);
          const wCount = (meta && typeof meta.wordCount === 'number' && meta.wordCount > 0) ? meta.wordCount : countModelWords(pm);
          const bits = [`${bCount} bar${bCount === 1 ? '' : 's'}`];
          if (nCount > 0) bits.push(`${nCount} note${nCount === 1 ? '' : 's'}`);
          if (wCount > 0) bits.push(`${wCount} word${wCount === 1 ? '' : 's'}`);
          cap.textContent = `Viewing page ${displayPage}${isSubsetPageScan() ? ` (${viewPage} of ${total})` : (total > 1 ? ` of ${total}` : '')} \u00b7 ${bits.join(' \u00b7 ')}`;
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
          const answeredIds = getAnsweredQuickCheckIdSet();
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
            const pdfP = getLivePdfPageNumber(p);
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

    // ---------- 2-Column Live Scanning screen
    function renderScanning() {
      const pagePill = state.scanTotalPages && state.scanTotalPages > 1
        ? `<span class="sf-page-pill" id="sf-scan-pages">${state.scanCurrentPage ? `Scanning page ${state.scanCurrentPage} of ${state.scanTotalPages}` : `${state.scanTotalPages} pages`}</span>`
        : `<span class="sf-page-pill" id="sf-scan-pages" hidden></span>`;
      const isComplete = !!state.liveScan?.completedJob;
      host.innerHTML = `<div class="sf-root">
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
                    <span id="sf-scan-pct">${state.scanProgress}%</span>
                    <span>\u00b7</span>
                    <span id="sf-scan-elapsed">${formatDurationMs(state.scanElapsedMs)}</span>
                  </span>
                  <span class="sf-scan-open-note" id="sf-scan-open-note" hidden></span>
                  <button type="button" class="sf-btn primary" id="sf-scan-open-editor" ${isComplete ? '' : 'hidden'}>Review score</button>
                  <button type="button" class="sf-btn" id="sf-scan-cancel" ${isComplete ? 'hidden' : ''}>Cancel</button>
                </div>
              </div>
              <div class="sf-prog-track sf-scan-track" id="sf-scan-track" role="progressbar" aria-label="Scan progress" aria-valuenow="${state.scanProgress}" ${isComplete ? 'hidden' : ''}><div class="sf-prog-fill" id="sf-scan-fill" style="width:${state.scanProgress}%"></div></div>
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

      host.querySelector('#sf-scan-open-editor')?.addEventListener('click', openFullEditorFromScan);
      host.querySelector('#sf-scan-cancel')?.addEventListener('click', () => stopActiveScan(true));
      host.querySelector('#sf-live-details-btn')?.addEventListener('click', () => {
        state.liveShowDetails = state.liveShowDetails === false;
        renderLivePreviewPage();
      });
      host.querySelector('#sf-live-overlay')?.addEventListener('click', (e) => {
        const qcTarget = e.target.closest('[data-sf-live-qc]');
        if (!qcTarget) return;
        const qcId = qcTarget.getAttribute('data-sf-live-qc');
        const idx = (state.quickCheckQueue || []).findIndex(c => c && c.id === qcId);
        if (idx < 0) return;
        stopLivePreview();
        state.qcOsmd = null;
        state.quickCheckRenderedKey = '';
        state.quickCheckIndex = idx;
        state.liveFollowLatest = true;
        state.liveViewPage = state.quickCheckQueue[idx].page;
        state.liveCropCacheKey = '';
        updateQuickCheckCardDOM(true);
        updateLiveStripAndCaption();
        renderLivePreviewPage();
      });
      host.querySelector('#sf-live-zoom-btn')?.addEventListener('click', () => {
        state.liveZoomToBar = !state.liveZoomToBar;
        state.liveCropCacheKey = '';
        renderLivePreviewPage();
      });
      host.querySelector('#sf-live-follow')?.addEventListener('click', () => {
        state.liveFollowLatest = true;
        const active = getActiveQuickCheckItem();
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
        stopLivePreview();
        state.qcOsmd = null;
        state.quickCheckRenderedKey = '';
        state.quickCheckIndex = idx;
        state.liveFollowLatest = true;
        state.liveViewPage = state.quickCheckQueue[idx].page;
        state.liveCropCacheKey = '';
        updateQuickCheckCardDOM(true);
        updateLiveStripAndCaption();
        renderLivePreviewPage();
      });

      if (state.liveResizeObs) {
        try { state.liveResizeObs.disconnect(); } catch { }
        state.liveResizeObs = null;
      }
      const liveFrameEl = host.querySelector('#sf-live-frame');
      if (liveFrameEl && typeof ResizeObserver === 'function') {
        state.liveResizeObs = new ResizeObserver(() => {
          if (state.liveContentDims && !state.destroyed && state.screen === 'scanning') {
            syncLiveSheetBounds(state.liveContentDims.w, state.liveContentDims.h);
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
        const pendingQ = isComplete ? getLiveUnresolvedQuestionCount() : 0;
        openNote.hidden = !isComplete || pendingQ <= 0;
        if (pendingQ > 0) openNote.textContent = `${pendingQ} question${pendingQ === 1 ? '' : 's'} to check`;
      }
      if (cancelBtn) cancelBtn.hidden = isComplete;
      if (sweep && isComplete) sweep.hidden = true;
      if (pg) {
        const scanTot = getLiveScanTotal();
        if (scanTot > 1) {
          pg.hidden = false;
          if (state.scanCurrentPage) {
            const pdfP = getLivePdfPageNumber(Number(state.scanCurrentPage));
            pg.textContent = isSubsetPageScan()
              ? `Scanning page ${pdfP} (${state.scanCurrentPage} of ${scanTot})`
              : `Scanning page ${pdfP} of ${scanTot}`;
          } else {
            pg.textContent = `${scanTot} pages`;
          }
        } else {
          pg.hidden = true;
        }
      }
      if (state.liveFollowLatest && !getActiveQuickCheckItem() && state.liveScan?.currentPage) {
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
      renderLivePreviewPage();
    }

    // ---------- Error screen
    function showErrorScreen(title, msg, kind = 'file') {
      state.screen = 'error';
      state.errorTitle = title;
      state.errorMsg = msg;
      const canRetryLib = kind === 'library' && !!state.lastLibraryFileId;
      const primaryBack = !canRetryLib && (!state.file || kind === 'file');
      host.innerHTML = `<div class="sf-root">
        <div class="sf-center">
          <div class="sf-card sf-err-card">
            <div class="sf-err-title">${iconHtml('warn', '⚠')}<span>${hEsc(title)}</span></div>
            <p class="sf-sub" style="margin:0;color:var(--sf-text)">${hEsc(msg)}</p>
            ${kind === 'scan' ? `<p class="sf-err-tips">${state.fileKind === 'image'
              ? 'Try a straight, evenly lit photo of a flat page.'
              : 'Try one clear page from a higher-resolution PDF.'}</p>` : ''}
            <div class="sf-or-row" style="border-top:none;padding-top:4px">
              ${canRetryLib ? '<button type="button" class="sf-btn primary" id="sf-err-retry-lib">Retry</button>' : ''}
              ${state.file && kind === 'retry' ? '<button type="button" class="sf-btn primary" id="sf-err-retry">Retry scan</button>' : ''}
              ${state.file && kind === 'scan' ? '<button type="button" class="sf-btn primary" id="sf-err-setup">Back to scan setup</button>' : ''}
              <button type="button" class="sf-btn ${primaryBack ? 'primary' : ''}" id="sf-err-back">Choose another file</button>
            </div>
          </div>
        </div>
      </div>`;
      host.querySelector('#sf-err-back').addEventListener('click', () => {
        state.screen = 'upload';
        renderUpload();
      });
      host.querySelector('#sf-err-retry-lib')?.addEventListener('click', () => {
        if (state.lastLibraryFileId) loadFromLibraryFileId(state.lastLibraryFileId);
      });
      host.querySelector('#sf-err-retry')?.addEventListener('click', () => {
        if (state.file) startScanUpload(state.file, { selectedPages: state.selectedPages, hints: state.scanHints });
      });
      host.querySelector('#sf-err-setup')?.addEventListener('click', () => openPreflight(state.file, true));
    }

    function parseAlternateRunModels(alternateRuns) {
      if (!Array.isArray(alternateRuns) || !alternateRuns.length) return [];
      const out = [];
      for (const run of alternateRuns) {
        if (run?.status === 'completed' && run?.rawMusicxml) {
          try {
            const parsed = sfParseMusicXml(run.rawMusicxml);
            if (parsed) out.push(run.page ? { model: parsed, page: run.page || null } : parsed);
          } catch { /* ignore malformed alternate */ }
        }
      }
      return out;
    }

    function pollAlternateRunsInBackground(job) {
      if (!client || !job?.jobId || !job.multiRun || job.multiRun === 'off') return;
      const runs = Array.isArray(job.alternateRuns) ? job.alternateRuns : [];
      if (!runs.some(r => r?.status === 'pending' || r?.status === 'processing')) return;
      const targetJobId = job.jobId;
      let lastCompletedCount = runs.filter(r => r?.status === 'completed').length;
      let attempts = 0;

      const tick = async () => {
        if (state.destroyed || state.jobId !== targetJobId || state.screen !== 'review' || attempts >= 6) return;
        attempts += 1;
        try {
          const updated = await client.getJob(targetJobId);
          if (state.destroyed || state.jobId !== targetJobId || state.screen !== 'review') return;
          if (updated.ok && Array.isArray(updated.alternateRuns)) {
            const completedCount = updated.alternateRuns.filter(r => r?.status === 'completed').length;
            if (completedCount > lastCompletedCount) {
              lastCompletedCount = completedCount;
              state.alternateModels = parseAlternateRunModels(updated.alternateRuns);
              analyzeAndSyncGate(undefined);
              updateTopBarState();
              renderFlagStrip();
              updateMeasureOverlays();
              if (state.drawerOpen) renderDrawer();
            }
            if (!updated.alternateRuns.some(r => r?.status === 'pending' || r?.status === 'processing')) return;
          }
        } catch { /* ignore background poll error */ }
        if (attempts < 6 && !state.destroyed && state.jobId === targetJobId && state.screen === 'review') {
          setTimeout(tick, 3000);
        }
      };
      setTimeout(tick, 3000);
    }

    // ---------- Review & Fix workspace
    function analyzeAndSyncGate(editedMeasureIndex, lyricsOnly = false) {
      const inst = (state.instrument === 'auto' || state.instrument === 'choir')
        ? sfDetectInstrument(state.model.parts?.[0]?.name || '')
        : state.instrument;
      state.flagReport = sfAnalyzeFlags(state.model, { instrument: inst, alternateModels: state.alternateModels || [], songAnswers: winState.songAnswers, scanHints: state.lastJobHints || state.scanHints });
      if (!state.saveGate) {
        state.saveGate = new SfSaveGate(state.flagReport);
      } else {
        state.saveGate.syncFlags(state.flagReport, editedMeasureIndex);
      }
      if (state.model !== playbackModel && (!lyricsOnly || !state.playbackScore)) {
        if (sfCtl.playing || pausedPlayback) stopPlayback();
        state.playbackScore = sfModelToPlaybackScore(state.model);
        sfCtl.sc = state.playbackScore;
      }
      playbackModel = state.model;
    }

    function cloneSaveGateRecords(gate) {
      const out = new Map();
      if (!gate || !(gate._records instanceof Map)) return out;
      for (const [k, rec] of gate._records.entries()) {
        out.set(k, { ...rec, findings: Array.isArray(rec.findings) ? rec.findings.slice() : [] });
      }
      return out;
    }

    function captureUiSnapshot() {
      const ls = state.liveScan;
      return {
        saveGateRecords: cloneSaveGateRecords(state.saveGate),
        loadedPages: ls ? [...ls.loadedPages] : [],
        pendingPages: ls ? [...ls.pendingPages] : [],
        pageRanges: ls && Array.isArray(ls.pageRanges) ? JSON.parse(JSON.stringify(ls.pageRanges)) : [],
        pdfMeasureBoxes: JSON.parse(JSON.stringify(state.pdfMeasureBoxes || []))
      };
    }

    function saveCurrentHistoryUiSnapshot() {
      const h = state.history;
      if (!h || !Array.isArray(h._stack)) return;
      const cur = h._stack[h._index];
      if (cur) cur._uiSnap = captureUiSnapshot();
    }

    function restoreUiSnapshot(snap) {
      if (!snap) return;
      if (state.saveGate && snap.saveGateRecords instanceof Map) {
        const restored = new Map();
        for (const [k, rec] of snap.saveGateRecords.entries()) {
          restored.set(k, { ...rec, findings: Array.isArray(rec.findings) ? rec.findings.slice() : [] });
        }
        state.saveGate._records = restored;
      }
      const ls = state.liveScan;
      if (ls) {
        ls.loadedPages = new Set(Array.isArray(snap.loadedPages) ? snap.loadedPages : []);
        const pendingSet = new Set(Array.isArray(snap.pendingPages) ? snap.pendingPages : []);
        if (ls.pageModels instanceof Map) {
          for (const pNum of ls.pageModels.keys()) {
            if (!ls.loadedPages.has(pNum)) pendingSet.add(pNum);
          }
        }
        ls.pendingPages = Array.from(pendingSet).filter(p => !ls.loadedPages.has(p)).sort((a, b) => a - b);
        ls.pageRanges = Array.isArray(snap.pageRanges) ? JSON.parse(JSON.stringify(snap.pageRanges)) : [];
      }
      state.pdfMeasureBoxes = Array.isArray(snap.pdfMeasureBoxes)
        ? JSON.parse(JSON.stringify(snap.pdfMeasureBoxes))
        : [];
    }

    function shiftPageRangesAndBoxes(kind, index) {
      if (!Array.isArray(state.pdfMeasureBoxes) || !state.pdfMeasureBoxes.length) return;
      shiftMeasureBoxArray(state.pdfMeasureBoxes, kind, index);
    }

    function enterReview(model, cacheBanner, scanWarning, pdfTextMeta, opts) {
      state.lyricPass?.abort();
      state.lyricPass = null;
      state.lyricSuggestions.clear();
      state.lyricSuggestionsXml = '';
      state.lyricSuggestionsAttemptedXml = '';
      state.lyricConflictToasted.clear();
      state.screen = 'review';
      state.model = model;
      state.editMode = 'repair';
      resetLiveScanState();
      state.alternateModels = parseAlternateRunModels(opts?.alternateRuns);
      state.lineQuestions = opts?.lineQuestions || [];
      state.lineIssue = opts?.lineIssue || null;
      const pageBoxes = buildGlobalMeasureBoxesFromPartialPages(opts?.partialPages);
      const xmlBoxes = opts?.rawXml && typeof sfExtractMeasureBoxes === 'function'
        ? sfExtractMeasureBoxes(opts.rawXml) : [];
      if (!pageBoxes.length && xmlBoxes.length && Array.isArray(opts?.skippedPages) && opts.skippedPages.length) {
        const skippedSet = new Set(opts.skippedPages.map(Number).filter(n => n >= 1));
        const pageMap = [];
        const totalP = state.pdfTotalPages || 100;
        for (let p = 1; p <= totalP; p++) {
          if (!skippedSet.has(p)) pageMap.push(p);
        }
        for (const b of xmlBoxes) {
          if (b && b.page >= 1 && pageMap[b.page - 1]) b.page = pageMap[b.page - 1];
        }
      }
      state.pdfMeasureBoxes = opts?.pdfMeasureBoxes || (pageBoxes.length ? pageBoxes : xmlBoxes);
      state.pdfStaffBoxes = {};
      for (const p of opts?.partialPages || []) {
        if (p && Array.isArray(p.staffBoxes)) state.pdfStaffBoxes[getLivePdfPageNumber(Number(p.page) || 1)] = p.staffBoxes;
      }
      state.pageNoteScale = {};
      state.restingBars = sfRestingBars(model);
      state.showResting = false;
      state.pageBoxesExact = state.pdfMeasureBoxes.length === countBars(model);
      // A saved, corrected score forgets its pages and claims every measure is on page 1.
      const scanPages = new Set(state.pdfMeasureBoxes.map(b => b?.page).filter(Boolean));
      state.pageMapOk = state.pdfTotalPages <= 1 || scanPages.size > 1
        || (scanPages.size === 1 && pageBoxes.length > 0 && state.pageBoxesExact);
      state.spotlightMeasure = null;
      state.aiChecks = {};
      state.dirty = !(opts && opts.clean);
      state.justSaved = false;
      state.failedSave = null;
      state.toolsExpanded = false;
      state.fixPreview = null;
      state.fixPreviewOsmd = null;
      state.lastTimeChange = '';
      state.mode = 'select';
      state.eraserMode = false;
      state.drawerOpen = false;
      state.flagPanelOpen = false;
      if (state.paneResizeWatcher) {
        state.paneResizeWatcher.disconnect();
        state.paneResizeWatcher = null;
      }
      if (state.instrument === 'auto' && model.parts?.[0]?.name) {
        const detected = sfDetectInstrument(model.parts[0].name);
        if (detected && detected !== 'auto') state.instrument = detected;
      }
      if (!state.title) state.title = model.workTitle || 'Scanned Score';
      state.openedTitle = state.title;

      const autoNotes = [];
      if (pdfTextMeta?.lyricVocabulary?.length && typeof sfCleanOcrLyrics === 'function') {
        const ocrRes = sfCleanOcrLyrics(model, pdfTextMeta.lyricVocabulary);
        if (ocrRes?.fixedCount > 0) {
          autoNotes.push(`Auto-cleaned ${ocrRes.fixedCount} OCR lyric typo${ocrRes.fixedCount === 1 ? '' : 's'}`);
        }
      }
      if (Array.isArray(model.autoRepairs) && model.autoRepairs.length > 0) {
        const summary = summarizeAutoRepairs(model.autoRepairs);
        if (summary) autoNotes.push(summary);
      }
      const autoToastMsg = autoNotes.length ? autoNotes.join(' · ') + '.' : '';

      state.history = new SfHistory(model, 100);
      state.osmd = null;
      state.saveGate = null;
      state.selectedNoteId = null;
      state.selectedDirId = null;
      state.selectedTieId = null;
      state.selectedLyricNoteId = null;
      state.selectedLyricVerse = 1;
      state.selectedHeaderText = null;
      state.selectedRoadmap = null;
      state.selectedClef = null;
      state.layout = 'split';
      state.singlePane = 'score';
      state.selectedPartIndex = 0;
      state.selectedStaff = 1;
      state.selectedParts = [0];
      state.selectedStaves = [{ partIndex: 0, staff: 1 }];
      state.activeMeasure = 0;
      state.origZoomToBar = true;
      state.origCropCacheKey = '';
      state.copyRange = { partIndex: 0, staff: 1, anchor: 0, anchorPartIndex: 0, anchorStaff: 1, start: 0, end: 0 };
      state.clipboard = null;
      state.inlineEditor = null;
      // Only a score opened from the Library has an original to update, and answers saved with it.
      if (!opts?.clean) winState.sourceFileId = null;
      if (!state.jobId) winState.songAnswers = (opts?.clean && S.files[winState.sourceFileId]?.songAnswers) || null;
      state.savedFileId = state.jobId && winState.saved?.jobId === state.jobId ? winState.saved.fileId : null;
      state.cacheBanner = cacheBanner || '';
      state.scanWarning = scanWarning || '';
      analyzeAndSyncGate(undefined);
      // Opens at the start of the music; the teacher goes to the first flag when ready.
      state.flagsStarted = false;
      if (state.saveGate) state.saveGate.visitMeasure(0);
      saveCurrentHistoryUiSnapshot();
      if (typeof spPianoReady === 'function' && state.playbackScore?.events?.length) {
        spPianoReady(state.playbackScore.events.map(e => e.midi)).catch(() => {});
      }
      renderReviewShell();
      state.spotlightMeasure = 0;
      state.pdfPage = state.pdfMeasureBoxes[0]?.page || 1;
      renderOriginalPane();
      renderOsmdScore(false);
      if (autoToastMsg) showToast(autoToastMsg, 3500);
      if (state.autoSuggestLyrics && state.jobId && client && countVocalLines(model) >= 1 && !allVocalNotesHaveLyrics(model)) {
        const expectedModel = model;
        setTimeout(() => {
          if (!state.destroyed && state.screen === 'review' && state.model === expectedModel && !state.lyricPass) {
            matchReviewLyrics(true, { silent: true });
          }
        }, 120);
      }
    }

    function hasOriginalScan() {
      return !!(state.fileKind || state.jobId);
    }

    function renderReviewShell() {
      const hasOrig = hasOriginalScan();
      const instOpts = getInstrumentList().map(([k, label]) =>
        `<option value="${hEsc(k)}" ${state.instrument === k ? 'selected' : ''}>${hEsc(label)}</option>`
      ).join('');
      const authMissing = client && client.isMemberSignInRequired(state.health) && !client.getMemberAuth().token;
      if (typeof loadOnce === 'function') loadOnce('notation-glyphs.js').catch(() => {});
      if (state.paneResizeWatcher) {
        state.paneResizeWatcher.disconnect();
        state.paneResizeWatcher = null;
      }

      host.innerHTML = `<div class="sf-root sf-review ${state.mode === 'erase' ? 'is-eraser' : ''} ${state.mode === 'input' ? 'is-note-input' : ''}">
        <div class="sf-bar sf-review-bar sf-review-row1" aria-label="Piece and view controls">
          <div class="sf-review-group">
            <button type="button" class="sf-btn" id="sf-new-scan" title="Start over with another file">New scan</button>
            <input type="text" class="sf-title-in" id="sf-rev-title" value="${hEsc(state.title)}" placeholder="Piece title" aria-label="Piece title">
          </div>
          <div class="sf-review-group">
            <details class="sf-review-menu" id="sf-view-menu">
              <summary class="sf-btn">View</summary>
              <div class="sf-review-menu-panel">
                ${hasOrig ? `<div class="sf-review-menu-label" id="sf-view-layout-label">Panes</div>
                <div role="group" aria-labelledby="sf-view-layout-label">
                  <button type="button" class="sf-btn" data-sf-layout="split" aria-pressed="${state.layout === 'split'}">Side by side</button>
                  <button type="button" class="sf-btn" data-sf-layout="single" aria-pressed="${state.layout === 'single'}">One pane (Original / Digital)</button>
                  <button type="button" class="sf-btn" data-sf-layout="focus" aria-pressed="${state.layout === 'focus'}">Focus on flagged bars</button>
                  <button type="button" class="sf-btn" data-sf-layout="score" aria-pressed="${state.layout === 'score'}">Digital score only</button>
                  <button type="button" class="sf-btn" data-sf-layout="original" aria-pressed="${state.layout === 'original'}">Original scan only</button>
                </div>` : ''}
                <div class="sf-review-menu-label" id="sf-view-page-label">Compare by</div>
                <div role="group" aria-labelledby="sf-view-page-label">
                  <button type="button" class="sf-btn" data-sf-view="v" aria-pressed="${state.scoreLayout !== 'h'}">Page</button>
                  <button type="button" class="sf-btn" data-sf-view="h" aria-pressed="${state.scoreLayout === 'h'}">Line</button>
                </div>
              </div>
            </details>
            <details class="sf-review-menu">
              <summary class="sf-btn">Score settings</summary>
              <div class="sf-review-menu-panel">
                <label class="sf-review-menu-label" for="sf-rev-inst">Instrument for range checking</label>
                <select class="sf-inst-sel" id="sf-rev-inst">${instOpts}</select>
              </div>
            </details>
            ${hasOrig ? `<div class="sf-seg sf-pane-switch" id="sf-pane-switch" role="group" aria-label="Show pane">
              <button type="button" class="${state.layout === 'single' && state.singlePane === 'orig' ? 'on' : ''}" data-sf-pane="orig" aria-pressed="${state.layout === 'single' && state.singlePane === 'orig'}">Original</button>
              <button type="button" class="${state.layout === 'single' && state.singlePane === 'score' ? 'on' : ''}" data-sf-pane="score" aria-pressed="${state.layout === 'single' && state.singlePane === 'score'}">Digital</button>
              <button type="button" class="${state.layout === 'split' ? 'on' : ''}" data-sf-pane="split" aria-pressed="${state.layout === 'split'}">Split</button>
            </div>` : ''}
          </div>
          <div class="sf-spacer"></div>
          <div class="sf-review-group sf-review-save-grp">
            <button type="button" class="sf-btn icon" id="sf-undo" aria-label="Undo" title="Undo (Cmd/Ctrl+Z)">${iconHtml('undo', '↶')}</button>
            <button type="button" class="sf-btn icon" id="sf-redo" aria-label="Redo" title="Redo (Cmd/Ctrl+Shift+Z)">${iconHtml('redo', '↷')}</button>
            <button type="button" class="sf-save-gate-hint" id="sf-save-gate-hint" hidden></button>
            <button type="button" class="sf-btn primary" id="sf-save-btn">Save to Library</button>
          </div>
        </div>

        <div class="sf-bar sf-review-bar sf-review-row2" aria-label="Notation editing">
          <div class="sf-editbar-row" id="sf-editbar"></div>
        </div>

        ${state.cacheBanner ? `<div class="sf-banner info" id="sf-cache-banner"><span>${hEsc(state.cacheBanner)}</span><div class="sf-banner-acts">${state.file ? `<button type="button" class="sf-btn" id="sf-rescan-btn">Re-scan fresh</button>` : ''}<button type="button" class="sf-btn" id="sf-cache-dismiss">Dismiss</button></div></div>` : ''}
        ${state.scanWarning ? `<div class="sf-banner warn" id="sf-warn-banner"><span>${hEsc(state.scanWarning)}</span><div class="sf-banner-acts"><button type="button" class="sf-btn" id="sf-warn-dismiss">Dismiss</button></div></div>` : ''}
        ${authMissing ? `<div class="sf-banner auth" id="sf-auth-banner"><span>Sign in as a teacher or student to save verified scores to your Library.</span><div class="sf-banner-acts"><button type="button" class="sf-btn primary" id="sf-signin-btn">Sign in</button></div></div>` : ''}
        <div class="sf-banner success" id="sf-saved-banner" hidden>
          <span id="sf-saved-msg">Saved verified score to Library.</span>
          <div class="sf-banner-acts">
            <button type="button" class="sf-btn primary" id="sf-open-practice">Open in Score Practice</button>
          </div>
        </div>
        <div class="sf-banner warn sf-save-error" id="sf-save-error-banner" role="alert" hidden>
          <span id="sf-save-error-msg">Couldn’t save this score to your Library. Your edits are still open.</span>
          <div class="sf-banner-acts">
            <button type="button" class="sf-btn primary" id="sf-save-retry">Retry save</button>
            <button type="button" class="sf-btn" id="sf-save-download">Download a copy</button>
          </div>
        </div>

        <div class="sf-review-body" id="sf-review-body">
          <div class="sf-workspace" id="sf-workspace" data-layout="${hEsc(state.layout)}" data-active-pane="${hEsc(state.singlePane)}" data-no-orig="${hasOrig ? '0' : '1'}">
            <section class="sf-pane sf-orig-pane" aria-label="Original uploaded scan">
              <div class="sf-pane-head">
                <span>Original scan</span>
              </div>
              <div class="sf-orig-view" id="sf-orig-view"></div>
            </section>

            <section class="sf-pane sf-score-pane" aria-label="Interactive score to fix">
              <div class="sf-pane-head"><span>Digital score</span><div class="sf-line-ask" id="sf-line-ask" hidden></div><div class="sf-pane-note sf-resting-note" id="sf-resting-note" hidden></div>${state.fileKind === 'pdf' && state.pdfDoc && !state.pageMapOk ? '<span class="sf-pane-note">Whole score shown. This saved scan can\'t be matched page by page.</span>' : ''}</div>
              <div class="sf-score-editor">
                <div class="sf-score-scroll" id="sf-score-scroll">
                  <div class="sf-score-stage" id="sf-score-stage">
                    <div class="sf-osmd" id="sf-osmd"></div>
                    <div class="sf-ov" id="sf-ov"></div>
                    <div class="sf-ghost-layer" id="sf-ghost-layer" aria-hidden="true"></div>
                    <div class="sf-ph" id="sf-ph" hidden></div>
                    <div class="sf-inline-pill" id="sf-inline-pill" hidden></div>
                  </div>
                </div>
              </div>
            </section>
          </div>
          <aside class="sf-flag-panel" id="sf-flag-panel" aria-label="Review" ${state.flagPanelOpen ? '' : 'hidden'}>
            <div class="sf-flag-panel-head">
              <span class="sf-flag-panel-title" id="sf-flag-panel-title">Review</span>
              <button type="button" class="sf-btn sf-flag-panel-close" id="sf-flag-panel-close" aria-label="Close review panel">${iconHtml('close', '×')} Close</button>
            </div>
            <div class="sf-flag-panel-body">
              <div class="sf-review-question" id="sf-review-question" hidden>
                <p>There’s a question about the digital score.</p>
                <button type="button" class="sf-btn" id="sf-go-to-question">Go to question</button>
              </div>
              <div class="sf-flag-strip" id="sf-flag-strip"></div>
              <div class="sf-drawer" id="sf-drawer"></div>
            </div>
          </aside>
        </div>
        ${renderReviewBottomBar()}
      </div>`;

      sfCtl.root = host.querySelector('.sf-root');
      if (sfCtl.root) {
        sfCtl.root.addEventListener('pointerdown', (ev) => {
          window.__spaceTarget = 'sf';
          for (const menu of host.querySelectorAll('.sf-review-menu[open]')) {
            if (!menu.contains(ev.target)) menu.open = false;
          }
        });
        for (const menu of host.querySelectorAll('.sf-review-menu')) {
          menu.addEventListener('toggle', () => {
            if (!menu.open) return;
            for (const other of host.querySelectorAll('.sf-review-menu[open]')) {
              if (other !== menu) other.open = false;
            }
          });
        }
        sfCtl.root.addEventListener('keydown', ev => {
          if (ev.key !== 'Escape') return;
          const menu = ev.target.closest?.('.sf-review-menu[open]');
          if (menu) {
            menu.open = false;
            menu.querySelector('summary').focus();
            ev.stopPropagation();
            return;
          }
          if (state.flagPanelOpen && ev.target.closest?.('#sf-flag-panel, .sf-flag-nav')) {
            setFlagPanelOpen(false);
            host.querySelector('#sf-flag-pill')?.focus({ preventScroll: true });
            ev.stopPropagation();
          }
        });
      }
      window.__spaceTarget = 'sf';

      bindReviewEvents();
      state.paneResizeWatcher = window.SF_LAYOUT.createPaneResizeWatcher({
        origPane: host.querySelector('.sf-orig-pane'),
        scorePane: host.querySelector('.sf-score-pane'),
        isActive: () => !state.destroyed && state.screen === 'review',
        onOrigResize: redrawOriginalForWidth,
        onScoreResize: redrawScoreForWidth
      });
      for (const type of ['wheel', 'pointerdown']) {
        host.querySelector('#sf-score-scroll').addEventListener(type, () => { state.pendingScrollMeasure = null; }, { passive: true });
      }
      pageFit.bind();
      host.__zoomBy = pageFit.zoomBy;           // the Mac app's trackpad pinch (app.js → __pinch)
      host.__zoomToggle = pageFit.zoomToggle;
      updateTopBarState();
      renderEditBar();
      renderFlagStrip();
      if (state.flagPanelOpen) renderDrawer();
    }

    function renderReviewBottomBar() {
      return `<div class="sf-bar sf-review-bottom" aria-label="Navigation and flags">
        <div class="sf-review-group" id="sf-orig-ctrls" aria-label="Page navigation"></div>
        <div class="sf-review-group">
          <button type="button" class="sf-btn" id="sf-play-btn" title="Play or pause (Space)">${iconHtml('play', '▶')} Play</button>
        </div>
        <div class="sf-review-group" id="sf-orig-zoom" aria-label="Zoom"></div>
        <div class="sf-spacer"></div>
        <div class="sf-review-group sf-flag-nav" aria-label="Flag review">
          <button type="button" class="sf-btn sf-flag-count ${state.flagPanelOpen ? 'on' : ''}" id="sf-flag-pill" aria-expanded="${state.flagPanelOpen ? 'true' : 'false'}" aria-controls="sf-flag-panel">Review</button>
          <button type="button" class="sf-btn sf-flag-prev" id="sf-flag-prev">Previous flag</button>
          <button type="button" class="sf-btn sf-flag-next" id="sf-flag-next">Next flag</button>
        </div>
      </div>`;
    }

    function setFlagPanelOpen(open) {
      const next = !!open;
      state.flagPanelOpen = next;
      state.drawerOpen = next;
      if (!next) clearFixPreview();
      const panel = host.querySelector('#sf-flag-panel');
      if (panel) panel.hidden = !next;
      const pill = host.querySelector('#sf-flag-pill');
      if (pill) {
        pill.setAttribute('aria-expanded', next ? 'true' : 'false');
        pill.classList.toggle('on', next);
      }
      if (next) {
        renderFlagStrip();
        renderDrawer();
      }
    }

    function openFlagPanel(mi, forceOpen = false) {
      const flagged = !!(state.flagReport?.measures?.[mi]?.flagged);
      if (!forceOpen && !flagged) return;
      if (state.dismissedFlagMeasure === mi) state.dismissedFlagMeasure = -1;
      setFlagPanelOpen(true);
    }

    function findGapById(model, gapId) {
      if (!model || !gapId) return null;
      const found = sfFindEntry(model, gapId);
      if (!found || found.entry.kind !== 'forward') return null;
      if (typeof sfGetMeasureGaps === 'function') {
        const meta = sfGetMeasureGaps(model, found.measureIndex).find(g => g.id === gapId);
        if (meta) return { ...meta, entry: found.entry };
      }
      return {
        id: gapId,
        partIndex: found.partIndex,
        measureIndex: found.measureIndex,
        staff: found.entry.staff || 1,
        voice: String(found.entry.voice || '1'),
        onsetQ: Number(found.entry.onsetQ) || 0,
        durationQ: Number(found.entry.durationQ) || 0,
        beatNumber: Math.round(((Number(found.entry.onsetQ) || 0) + 1) * 100) / 100,
        durationBeats: Math.round((Number(found.entry.durationQ) || 0) * 100) / 100,
        entry: found.entry
      };
    }

    function visibleMeasureGaps(model, measureIndex) {
      if (!model || typeof sfGetMeasureGaps !== 'function') return [];
      const fm = state.flagReport?.measures?.[measureIndex];
      const flaggedGapIds = new Set();
      for (const f of fm?.findings || []) {
        for (const gid of f.gapIds || []) flaggedGapIds.add(gid);
      }
      return sfGetMeasureGaps(model, measureIndex).filter(g => !g.isPolyOffset || flaggedGapIds.has(g.id));
    }

    function renderEditBar() {
      const bar = host.querySelector('#sf-editbar');
      if (!bar || !state.model || bar.querySelector('[data-naming]')) return;

      const noteFound = state.selectedNoteId ? sfFindEntry(state.model, state.selectedNoteId) : null;
      const dirFound = state.selectedDirId ? sfFindEntry(state.model, state.selectedDirId) : null;
      const tieFound = state.selectedTieId ? sfFindEntry(state.model, state.selectedTieId) : null;
      const lyrFound = state.selectedLyricNoteId ? sfFindEntry(state.model, state.selectedLyricNoteId) : null;
      const selGap = state.selectedGapId ? findGapById(state.model, state.selectedGapId) : null;
      const hasHeaderTexts = typeof sfGetHeaderTexts === 'function' && sfGetHeaderTexts(state.model).length > 0;
      const hasLyrics = !!state.model.parts?.some(p =>
        p.measures?.some(m => m.entries?.some(en => en.kind === 'note' && !en.isRest && Array.isArray(en.lyrics) && en.lyrics.length > 0))
      );
      const e = noteFound?.entry || null;
      const d = dirFound?.entry || null;
      const hasNote = !!e;
      const isPitched = !!(e && !e.isRest);
      const isRest = !!(e && e.isRest);

      let selText = `m. ${state.activeMeasure + 1}`;
      const cr = state.copyRange;
      const rangeSpan = cr && cr.end > cr.start ? `m. ${cr.start + 1}–${cr.end + 1}` : null;
      if (state.mode === 'input') {
        const durName = DUR_LABELS[state.inputDuration] || state.inputDuration;
        const accName = state.inputAccidental ? ` ${state.inputAccidental}` : '';
        selText = `Add ${state.inputDotted ? 'dotted ' : ''}${durName.toLowerCase()}${accName} · click staff (Shift stacks chord)`;
      } else if (rangeSpan) {
        selText = `${rangeSpan} (selected)`;
      } else if (selGap) {
        selText = `m. ${selGap.measureIndex + 1} · Hidden gap (Voice ${selGap.voice}, beat ${selGap.beatNumber} · ${selGap.durationBeats} beat${selGap.durationBeats === 1 ? '' : 's'})`;
      } else if (state.selectedClef) {
        selText = `Clef · m. ${state.selectedClef.measureIndex + 1} · ${state.selectedClef.label || 'Clef'}`;
      } else if (state.selectedRoadmap) {
        selText = `Roadmap · m. ${state.selectedRoadmap.measureIndex + 1} · ${state.selectedRoadmap.label}`;
      } else if (state.selectedHeaderText) {
        selText = `Header · ${state.selectedHeaderText}`;
      } else if (tieFound) {
        selText = `Tie · m. ${tieFound.measureIndex + 1} (${formatNotePitch(tieFound.entry)})`;
      } else if (lyrFound) {
        const lyrV = state.selectedLyricVerse || 1;
        const lt = typeof sfGetNoteLyric === 'function' ? sfGetNoteLyric(lyrFound.entry, lyrV) : '';
        const vTag = lyrV > 1 ? ` (V${lyrV})` : '';
        selText = `Lyric${vTag} · m. ${lyrFound.measureIndex + 1}${lt ? ' · ' + lt : ''}`;
      } else if (e) {
        const durName = DUR_LABELS[e.type] || e.type || '';
        const durText = e.isRest && e.measureRest
          ? 'Whole bar'
          : (durName ? (e.dots ? 'Dotted ' + durName.toLowerCase() : durName) : '');
        selText = e.isRest
          ? `m. ${noteFound.measureIndex + 1} · Rest${durText ? ' · ' + durText : ''}`
          : e.spoken
            ? `m. ${noteFound.measureIndex + 1} · Spoken${durText ? ' · ' + durText : ''}`
            : `m. ${noteFound.measureIndex + 1} · ${formatNotePitch(e)}${durText ? ' · ' + durText : ''}`;
      } else if (d) {
        const txt = typeof sfGetDirectionText === 'function' ? sfGetDirectionText(d) : '';
        const kindLbl = d.markingKind === 'dynamic'
          ? `Dynamic${d.markingValue ? ' (' + d.markingValue + ')' : ''}`
          : d.markingKind === 'tempo'
            ? 'Tempo'
            : d.markingKind === 'vocal'
              ? 'Vocal'
              : d.markingKind === 'expression'
                ? 'Marking'
                : 'Text';
        selText = `m. ${dirFound.measureIndex + 1} · ${kindLbl}${txt ? ' · ' + txt : ''}`;
      }

      const isSpoken = !!(isPitched && e.spoken);

      const hasTieStart = !!(isPitched && Array.isArray(e.ties) && e.ties.includes('start'));
      const hasTieStop = !!(isPitched && Array.isArray(e.ties) && e.ties.includes('stop'));
      const nextTieInfo = (isPitched && typeof sfCanTieNext === 'function')
        ? sfCanTieNext(state.model, state.selectedNoteId)
        : null;
      const prevTieInfo = (isPitched && typeof sfCanTiePrev === 'function')
        ? sfCanTiePrev(state.model, state.selectedNoteId)
        : null;
      const isTied = hasTieStart || hasTieStop;
      const canTie = !!(nextTieInfo?.canTie || prevTieInfo?.canTie);
      const tieEnabled = isTied || canTie;
      const tieTitle = tieEnabled
        ? 'Tie or untie with the adjacent note of the same pitch (T)'
        : 'Adjacent note on this staff is a different pitch, accidental, or rest';

      const clip = state.clipboard;
      const curTime = typeof sfGetEffectiveTimeSig === 'function'
        ? sfGetEffectiveTimeSig(state.model, state.activeMeasure || 0)
        : { beats: 4, beatType: 4, explicit: false };
      const curTempo = typeof sfGetMeasureTempo === 'function'
        ? sfGetMeasureTempo(state.model, state.activeMeasure || 0)
        : { bpm: 100, beatUnit: 'quarter', beatUnitDot: false, label: '', explicit: false };
      const tempoSym = (curTempo.beatUnit === 'half' ? '𝅗𝅥' : curTempo.beatUnit === 'eighth' ? '♪' : '♩') + (curTempo.beatUnitDot ? '.' : '');
      const curKey = typeof sfGetEffectiveKeySig === 'function'
        ? sfGetEffectiveKeySig(state.model, state.activeMeasure || 0)
        : { fifths: 0, mode: 'major', explicit: false };
      const keyLbls = { '-7': '7♭ C♭', '-6': '6♭ G♭', '-5': '5♭ D♭', '-4': '4♭ A♭', '-3': '3♭ E♭', '-2': '2♭ B♭', '-1': '1♭ F', '0': '0 C', '1': '1♯ G', '2': '2♯ D', '3': '3♯ A', '4': '4♯ E', '5': '5♯ B', '6': '6♯ F♯', '7': '7♯ C♯' };
      const clipStart = clip ? (clip.startMeasureIndex ?? 0) : 0;
      const clipEnd = clip ? (clip.endMeasureIndex ?? clipStart) : 0;
      const clipRange = clip
        ? (clipEnd > clipStart ? `m. ${clipStart + 1}–${clipEnd + 1}` : `m. ${clipStart + 1}`)
        : '';
      const clipStaffNote = clip && clip.isMultiStaff && Array.isArray(clip.tracks)
        ? ` (${clip.tracks.length} staves)`
        : '';
      const pasteTitle = clip
        ? `Paste ${clip.mode === 'rhythm' ? 'rhythm' : 'all'} from ${clipRange}${clipStaffNote} (⌘V)`
        : 'Copy a measure first (⌘C or ⌘⇧C)';

      const activeMi = state.activeMeasure || 0;
      const activePi = state.selectedPartIndex || 0;
      const activeM0 = state.model.parts?.[0]?.measures?.[activeMi];
      const activeRoadmap = (typeof sfGetMeasureRoadmap === 'function')
        ? sfGetMeasureRoadmap(state.model, activeMi)
        : { fwd: !!(activeM0?.repeats?.fwd), back: Number(activeM0?.repeats?.back) || 0, ending: '', marks: [] };
      const activePassRule = (typeof sfGetPartPassRuleAt === 'function')
        ? sfGetPartPassRuleAt(state.model, activePi, activeMi)
        : null;
      const repeatBtnOn = !!(activeRoadmap.fwd || (activeRoadmap.back || 0) >= 2 || activeRoadmap.ending || (activeRoadmap.marks && activeRoadmap.marks.length) || activePassRule);

      const numParts = state.model.parts?.length || 1;
      const allStaves = [];
      for (let pi = 0; pi < numParts; pi++) {
        const ns = Math.max(1, state.model.parts?.[pi]?.staves || 1);
        for (let s = 1; s <= ns; s++) allStaves.push({ partIndex: pi, staff: s });
      }
      const totalStaves = allStaves.length;
      const selStaves = (state.selectedStaves && state.selectedStaves.length
        ? state.selectedStaves
        : [{ partIndex: state.selectedPartIndex || 0, staff: state.selectedStaff || 1 }])
        .filter(s => s.partIndex >= 0 && s.partIndex < numParts && s.staff >= 1 && s.staff <= Math.max(1, state.model.parts?.[s.partIndex]?.staves || 1));
      if (!selStaves.length) selStaves.push({ partIndex: 0, staff: 1 });

      const partNameOf = (pi) => state.model.parts?.[pi]?.name || `Part ${pi + 1}`;
      const staffLabelOf = (pi, staff) => {
        const ns = Math.max(1, state.model.parts?.[pi]?.staves || 1);
        if (ns <= 1) return partNameOf(pi);
        const box = state.staffMeasureBoxes[`${pi}:${staff}:${state.activeMeasure || 0}`];
        const clef = box?.clefSign || (staff === 2 ? 'F' : 'G');
        const sub = clef === 'F' ? 'Bass' : clef === 'G' ? 'Treble' : `Staff ${staff}`;
        return `${partNameOf(pi)} (${sub})`;
      };
      if (state.model.parts?.length) {
        const partIndex = noteFound?.partIndex ?? selGap?.partIndex ?? activePi;
        const staff = e?.staff || selGap?.staff || state.selectedStaff || 1;
        const measureIdx = noteFound?.measureIndex ?? selGap?.measureIndex ?? activeMi;
        const measure = state.model.parts[partIndex]?.measures[measureIdx];
        const entries = measure?.entries.filter(note =>
          (note.kind === 'note' || note.kind === 'rest') && !note.isGrace &&
          !note.isChord && (note.staff || 1) === staff) || [];
        const staffGaps = visibleMeasureGaps(state.model, measureIdx).filter(g => g.partIndex === partIndex && g.staff === staff);
        const voices = [...new Set([
          ...entries.map(note => String(note.voice || '1')),
          ...staffGaps.map(g => String(g.voice || '1'))
        ])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
        const activeVoiceNow = voices.length
          ? ((e && String(e.voice || '1'))
            || (selGap && String(selGap.voice || '1'))
            || (state.activeVoice && voices.includes(state.activeVoice) ? state.activeVoice : voices[0]))
          : (state.activeVoice || '1');
        const onset = e?.onsetQ ?? selGap?.onsetQ ?? 0;
        const noteDesc = selGap
          ? `Hidden gap · ${selGap.durationBeats} beat${selGap.durationBeats === 1 ? '' : 's'}`
          : e ? `${DUR_LABELS[e.type] || ''} ${isRest ? 'rest' : 'note'}`.trim() : 'Choose a voice to edit';
        var inspVoices = voices;
        var inspEntries = entries;
        var inspPartIndex = partIndex;
        var inspMeasureIndex = measureIdx;
        var inspStaff = staff;
        var inspStaffGaps = staffGaps;
        var inspOnset = onset;
        const otherVoice = activeVoiceNow === '1'
          ? (voices.find(v => v !== '1') || '2')
          : (voices.find(v => v !== activeVoiceNow) || '1');
        const inChord = hasNote && noteFound?.entry.kind === 'note' && sfCollectChordGroup(noteFound.measure, noteFound.entryIndex).length > 1;
        var voicesView = {
          staffLabel: staffLabelOf(partIndex, staff), desc: noteDesc,
          list: voices.map(v => ({ v, on: v === activeVoiceNow })),
          target: otherVoice, canMove: hasNote, inChord
        };
      }

      const isAllStaves = totalStaves > 1 && selStaves.length === totalStaves;
      const isMulti = selStaves.length > 1;
      const uniquePartsInSel = [...new Set(selStaves.map(s => s.partIndex))];
      const scopeLabel = isAllStaves
        ? `All ${totalStaves} staves`
        : selStaves.length === 1
          ? `1 staff: ${staffLabelOf(selStaves[0].partIndex, selStaves[0].staff)}`
          : uniquePartsInSel.length === 1
            ? `${selStaves.length} staves: ${partNameOf(uniquePartsInSel[0])}`
            : `${selStaves.length} staves`;
      const scopeTitle = totalStaves > 1
        ? (isAllStaves ? 'Click to narrow to 1 staff (or Cmd/Ctrl+click staves to toggle)' : 'Click to select all staves (or Cmd/Ctrl+click staves to toggle)')
        : 'Single-staff score';

      const clearRange = state.copyRange && !state.selectedNoteId && state.copyRange.end > state.copyRange.start ? state.copyRange : null;
      const clearWhere = clearRange ? `bars ${clearRange.start + 1}–${clearRange.end + 1}` : `bar ${(state.activeMeasure || 0) + 1}`;
      const clearTitle = isMulti
        ? `Keep ${clearWhere} and clear contents on ${selStaves.length} selected staves`
        : `Keep ${clearWhere} and clear contents on ${staffLabelOf(selStaves[0].partIndex, selStaves[0].staff)}`;

      const noteRange = (state.noteRangeIds || []).filter(id => sfFindEntry(state.model, id));
      const hasNoteRange = noteRange.length > 1;

      const isDuplet = !!(hasNote && !hasNoteRange && e.timeModification && e.timeModification.actualNotes === 2 && e.timeModification.normalNotes === 3);
      const isTriplet = !!(hasNote && !hasNoteRange && e.timeModification && e.timeModification.actualNotes === 3 && e.timeModification.normalNotes === 2);
      if (hasNoteRange) {
        const firstF = sfFindEntry(state.model, noteRange[0]);
        const lastF = sfFindEntry(state.model, noteRange[noteRange.length - 1]);
        const lo = Math.min(firstF.measureIndex, lastF.measureIndex) + 1;
        const hi = Math.max(firstF.measureIndex, lastF.measureIndex) + 1;
        selText = `${noteRange.length} notes selected · m. ${lo}${hi !== lo ? '\u2013' + hi : ''}`;
      }
      // Beat readout: the selected voice's bar total vs the time signature,
      // so hidden extra/missing beats are visible before they are flagged.
      if (!hasNoteRange && !selGap && typeof sfMeasureVoiceSum === 'function' && !dirFound && !tieFound && !lyrFound && !state.selectedHeaderText && !state.selectedClef && state.mode !== 'input') {
        let sumInfo = null;
        if (e && noteFound) {
          sumInfo = sfMeasureVoiceSum(state.model, noteFound.partIndex, noteFound.measureIndex, e.staff || 1, e.voice || '1');
        } else if (selStaves[0]) {
          const s0 = selStaves[0];
          const m0 = state.model.parts?.[s0.partIndex]?.measures?.[activeMi];
          const firstEntry = (m0?.entries || []).find(en => (en.kind === 'note' || en.kind === 'rest') && !en.isChord && !en.isGrace && (en.staff || 1) === s0.staff);
          if (firstEntry) sumInfo = sfMeasureVoiceSum(state.model, s0.partIndex, activeMi, s0.staff, firstEntry.voice || '1');
        }
        if (sumInfo && sumInfo.found) {
          const fmtB = q => String(Math.round(q * 100) / 100);
          const sumBeats = sumInfo.occupiedQ * sumInfo.beatType / 4;
          selText += ` · ${sumInfo.pickup ? 'Pickup' : 'Bar'} ${fmtB(sumBeats)}/${sumInfo.beats} ${sumInfo.beats === 1 ? 'beat' : 'beats'}${sumInfo.complete || sumInfo.pickup ? '' : ' \u2014 does not add up'}`;
        }
      }

      const rStart = cr ? cr.start : (state.activeMeasure || 0);
      const rEnd = cr ? cr.end : (state.activeMeasure || 0);
      const isMultiBarRange = !!(cr && cr.end > cr.start && activeMi >= cr.start && activeMi <= cr.end);
      const rangeSpoken = { hasNotes: false, allSpoken: true, barCount: rEnd - rStart + 1 };
      if (isMultiBarRange || !state.selectedNoteId) {
        for (const s of selStaves) {
          const part = state.model.parts?.[s.partIndex];
          if (!part) continue;
          const isGrand = (part.staves || 1) > 1;
          for (let mi = rStart; mi <= rEnd; mi++) {
            const m = part.measures?.[mi];
            if (!m) continue;
            for (const en of m.entries || []) {
              if (!en || en.kind !== 'note' || en.isRest || en.isGrace) continue;
              if (isGrand && (en.staff || 1) !== s.staff) continue;
              rangeSpoken.hasNotes = true;
              if (!en.spoken) rangeSpoken.allSpoken = false;
            }
          }
        }
      }
      const spokenEnabled = isPitched || rangeSpoken.hasNotes;
      const spokenOn = hasNoteRange
        ? noteRange.every(id => { const f = sfFindEntry(state.model, id); return !!(f && f.entry.spoken); })
        : (isMultiBarRange
          ? (rangeSpoken.hasNotes && rangeSpoken.allSpoken)
          : (isPitched ? isSpoken : (rangeSpoken.hasNotes && rangeSpoken.allSpoken)));
      const spokenLabel = hasNoteRange
        ? `Spoken ✕ (${noteRange.length} notes)`
        : (isMultiBarRange ? `Spoken ✕ (${rangeSpoken.barCount} bars)` : 'Spoken ✕');
      const spokenTitle = isMultiBarRange
        ? `Mark all notes in m. ${rStart + 1}–${rEnd + 1} as spoken (X). Shift+click measures to select a range; Cmd+click staves to add parts.`
        : 'Toggle Spoken / X-notehead (X)';

      const selectedText = d || tieFound || lyrFound || state.selectedHeaderText || state.selectedRoadmap || state.selectedClef;
      const barSelection = !hasNote && !selectedText && !selGap;
      const deleteStart = barSelection && isMultiBarRange ? rStart : activeMi;
      const deleteEnd = barSelection && isMultiBarRange ? rEnd : activeMi;
      const deleteCount = deleteEnd - deleteStart + 1;
      const canDeleteBars = state.model.parts.some(part => part.measures.length > deleteCount);
      const canRemove = !!(hasNote || hasNoteRange || selGap || d || tieFound || lyrFound || state.selectedHeaderText || state.selectedRoadmap || state.selectedClef);
      const clearsBars = barSelection && !hasNoteRange && state.barsPicked;
      const deleteTitle = clearsBars ? clearTitle : selGap
        ? 'Remove hidden gap — shifts later notes earlier so the beat is closed'
        : hasNote
          ? (state.editMode === 'entry'
            ? 'Delete selected note and replace it with a rest — the beat stays occupied'
            : 'Delete selected note and leave an open gap — the beat stays unoccupied until you delete again')
          : (state.editMode === 'entry'
            ? 'Delete selected item — notes become rests so beats stay occupied'
            : 'Delete selected item — notes leave an open beat gap');
      const deleteLabel = clearsBars ? 'Clear bar' : 'Delete';
      const deleteBarsWhere = deleteCount > 1 ? `bars ${deleteStart + 1}–${deleteEnd + 1}` : `bar ${deleteStart + 1}`;
      const deleteBarsTitle = `Remove ${deleteBarsWhere} from every staff (later bars shift left). You can undo this.`;
      const canLyric = !!(isPitched || lyrFound || (barSelection && measureHasPitchedNote(activeMi, selStaves[0]?.partIndex ?? activePi, selStaves[0]?.staff ?? 1)));
      const activeVerse = state.selectedLyricVerse || 1;
      const lyrNoteTarget = lyrFound?.entry || (isPitched ? e : null);
      const lyrPlace = (lyrNoteTarget && typeof sfGetLyricPlacement === 'function') ? sfGetLyricPlacement(lyrNoteTarget, activeVerse) : null;
      const dirPlace = (d && typeof sfGetDirectionPlacement === 'function') ? sfGetDirectionPlacement(d) : null;
      const barPitchedIds = (barSelection && state.mode !== 'input') ? getSelectedBarEntryIds({ pitchedOnly: true }) : [];
      const barEntryIds = (barSelection && state.mode !== 'input') ? getSelectedBarEntryIds({ pitchedOnly: false }) : [];
      const rangeHasPitched = hasNoteRange && noteRange.some(id => {
        const f = sfFindEntry(state.model, id);
        return !!(f && f.entry && f.entry.kind === 'note' && !f.entry.isRest && !f.entry.spoken);
      });
      const canPitchEdit = isPitched || rangeHasPitched || barPitchedIds.length > 0;
      const armInput = state.mode === 'input' || (barSelection && barEntryIds.length === 0);
      const canTieMulti = (isPitched && !hasNoteRange && tieEnabled) || rangeHasPitched || barPitchedIds.length >= 2;

      const vocalLineCount = countVocalLines(state.model);
      const canCopyParts = vocalLineCount >= 2 && hasLyrics;
      const fillablePartBars = (canCopyParts && typeof sfCountMatchingPartFillBars === 'function')
        ? sfCountMatchingPartFillBars(state.model, noteFound?.partIndex ?? activePi, {
            staff: e?.staff || state.selectedStaff || 1,
            voice: e?.voice || state.activeVoice || '1',
            verse: state.inlineEditor?.kind === 'lyric' ? (state.inlineEditor.verse || 1) : (state.selectedLyricVerse || 1),
            lookupVision: lookupVisionLyric,
            requireComplete: true
          })
        : 0;
      const suggestCount = state.lyricSuggestions?.size || 0;
      const suggestBadge = !state.autoSuggestLyrics
        ? 'Off'
        : (state.lyricPass ? 'Reading\u2026' : (suggestCount > 0 ? `On \u00b7 ${suggestCount}` : 'On'));
      const curInlineInput = host.querySelector('#sf-inline-in');
      const curInlineSug = state.inlineEditor?.kind === 'lyric' ? getInlineLyricSuggestion(curInlineInput) : null;
      const editingLyric = state.inlineEditor?.kind === 'lyric';
      const staffRows = sfStaffRows(state.model);
      const activeStaff = staffRows[Math.min(activePi, staffRows.length - 1)];
      const curClefObj = typeof sfClefAt === 'function' ? sfClefAt(state.model, clefPlace()) : null;
      const curClefMatch = curClefObj && typeof SF_CLEF_CHOICES !== 'undefined'
        ? SF_CLEF_CHOICES.find(c => c.sign === curClefObj.sign && Number(c.line) === Number(curClefObj.line) && (Number(c.octaveChange) || 0) === (Number(curClefObj.octaveChange) || 0))
        : null;
      const curClefLabel = curClefMatch
        ? (curClefMatch.id === 'treble8' ? 'Treble 8' : curClefMatch.label)
        : (curClefObj?.sign === 'percussion' ? 'Percussion' : (curClefObj?.sign === 'F' ? 'Bass' : 'Treble'));
      const verseScope = (hasLyrics && typeof sfVerseScopeInfo === 'function')
        ? sfVerseScopeInfo(state.model, verseMoveAt(), lyricVerseNow())
        : null;

      const tab = sfToolTab(state.toolTab);
      bar.innerHTML = sfToolbarHtml({
        mode: state.mode, editMode: state.editMode, selText,
        collapsed: !state.toolsExpanded && state.mode === 'select',
        canCollapse: true,
        notes: {
          durations: DURATIONS.map(([v, label, glyph]) => ({
            v, label, glyph, on: armInput ? state.inputDuration === v : (hasNote && !hasNoteRange && e.type === v)
          })),
          canDuration: hasNote || hasNoteRange || barEntryIds.length > 0 || armInput,
          dotOn: armInput ? state.inputDotted : (hasNote && !hasNoteRange && e.dots),
          accidentals: ACCIDENTALS.map(([v, glyph]) => ({
            v, glyph, on: armInput ? state.inputAccidental === v : (isPitched && !hasNoteRange && e.accidental === v)
          })),
          canAccidental: canPitchEdit || armInput,
          canInsert: hasNote || barSelection,
          canInsertBefore: hasNote && !hasNoteRange || barSelection,
          canToggleRest: hasNote || hasNoteRange || barEntryIds.length > 0 || !!selGap,
          isRest, restAction: selGap ? 'Fill gap with rest' : (isRest ? 'Convert to note' : 'Convert to rest'),
          canTie: canTieMulti, tieOn: isTied, tieTitle,
          canTuplet: hasNote || hasNoteRange || barEntryIds.length >= 2, dupletOn: isDuplet, tripletOn: isTriplet,
          canPitch: canPitchEdit,
          remove: {
            act: clearsBars ? 'clear-bar' : 'del', title: deleteTitle, label: deleteLabel,
            enabled: clearsBars || canRemove && !(state.editMode === 'entry' && isRest && !hasNoteRange && !selGap)
          },
          gap: selGap && {
            removeTitle: selGap.hasFollowingInVoice && !selGap.voiceOverflows
              ? 'Remove this hidden gap (shifts later notes earlier)' : 'Remove this hidden gap'
          }
        },
        bars: {
          canDelete: canDeleteBars, deleteCount, deleteTitle: deleteBarsTitle, clearTitle, canPaste: !!clip, pasteTitle,
          spokenOn, canSpoken: spokenEnabled, spokenTitle: `${spokenLabel} · ${spokenTitle}`,
          scope: totalStaves > 1
            ? { label: scopeLabel, title: scopeTitle, multi: isMulti, interactive: true }
            : { label: staffLabelOf(selStaves[0].partIndex, selStaves[0].staff), title: 'Affected staff', multi: false, interactive: false }
        },
        staves: {
          active: activeStaff.partIndex, count: staffRows.length, name: activeStaff.name,
          others: activeStaff.staves === 1
            ? staffRows.filter(r => r.staves === 1 && r !== activeStaff).map(r => ({ i: r.partIndex, name: r.name })) : []
        },
        time: {
          clef: curClefLabel,
          time: `${curTime.beats}/${curTime.beatType}`, key: keyLbls[String(curKey.fifths)] || '0 C',
          tempo: `${tempoSym}=${curTempo.bpm}`, repeatOn: repeatBtnOn,
          lastChange: state.lastTimeChange
        },
        words: {
          canLyric, hasSelectedLyric: !!lyrFound, hasSelectedText: !!d,
          canPlace: !!(d || lyrPlace), place: dirPlace || lyrPlace,
          canRemove: !!(d || lyrFound || state.selectedHeaderText),
          showUseSuggestion: editingLyric, canUseSuggestion: !!curInlineSug,
          suggestOn: state.autoSuggestLyrics, suggestLabel: suggestBadge,
          showFillBar: editingLyric || (canLyric && state.autoSuggestLyrics && suggestCount > 0),
          showFillSong: !!state.jobId, canFillSong: !state.lyricPass,
          copyPartsLabel: canCopyParts ? `Copy to matching parts${fillablePartBars > 0 ? ` (${fillablePartBars})` : ''}` : '',
          hasHeader: hasHeaderTexts, hasLyrics,
          scopeLabel: verseScope ? verseScope.label : (hasLyrics ? 'Whole song' : ''),
          verseMoveButtonsHtml: verseScope ? verseScope.moveButtonsHtml : '',
          verseMoveHtml: ''
        },
        voices: voicesView ? { ...voicesView, canStack: isPitched && !hasNoteRange } : null
      }, tab, { esc: hEsc, glyph: musicGlyph, icon: iconHtml });

      const openTab = (id, focus) => {
        state.toolsExpanded = true;
        state.toolTab = id;
        closeBarPopovers(host.querySelector('.sf-root'));
        renderEditBar();
        if (focus) bar.querySelector(`#sf-tab-${id}`).focus({ preventScroll: true });
      };
      bar.querySelector('[data-sf-tools-collapse]')?.addEventListener('click', () => {
        state.toolsExpanded = false;
        closeBarPopovers(host.querySelector('.sf-root'));
        renderEditBar();
      });
      bar.querySelectorAll('[data-sf-tab]').forEach(btn => {
        btn.addEventListener('click', () => openTab(btn.dataset.sfTab));
        btn.addEventListener('keydown', ev => {
          const next = sfNextToolTab(tab, ev.key);
          if (!next) return;
          ev.preventDefault();
          ev.stopPropagation();   // the arrows also move between notes
          openTab(next, true);
        });
      });
      bindStaffTools(bar, activeStaff.partIndex);

      bar.querySelector('.sf-edit-mode').onchange = ev => {
        state.toolsExpanded = true;
        state.editMode = ev.target.value;
        if (state.editMode === 'entry' && state.model) {
          analyzeAndSyncGate(undefined);
          let badCount = 0;
          const total = state.flagReport?.measures?.length || 0;
          for (let mi = 0; mi < total; mi++) {
            const hasDur = state.flagReport.measures[mi]?.findings?.some(f => f.rule === 'duration_mismatch');
            const hasGap = visibleMeasureGaps(state.model, mi).length > 0;
            if (hasDur || hasGap) badCount++;
          }
          renderFlagStrip();
          updateMeasureOverlays();
          if (badCount > 0) {
            showToast(`Score Entry on — ${badCount} measure${badCount === 1 ? '' : 's'} ${badCount === 1 ? 'has' : 'have'} open gaps or uneven beats to review.`);
          }
        }
        renderEditBar();
        bar.querySelector('.sf-edit-mode')?.focus();
      };
      const toggleScope = () => {
        if (totalStaves <= 1) return;
        if (state.selectedStaves.length === totalStaves) {
          state.selectedStaves = [{ partIndex: state.selectedPartIndex || 0, staff: state.selectedStaff || 1 }];
          state.selectedParts = [state.selectedPartIndex || 0];
        } else {
          state.selectedStaves = allStaves;
          state.selectedParts = Array.from({ length: numParts }, (_, i) => i);
        }
        renderEditBar();
        updateMeasureOverlays();
      };
      const popMap = {
        meter: toggleMeterPopover,
        bar: toggleBarPopover,
        repeat: toggleRepeatPopover,
        tempo: toggleTempoPopover,
        key: toggleKeyPopover,
        clef: toggleClefPopover,
        'fill-song': toggleFillSongPopover,
        staves: toggleStavesPopover,
        'notes-more': (btn) => toggleNotesMorePopover(btn, {
          canInsert: hasNote || barSelection,
          canInsertBefore: (hasNote && !hasNoteRange) || barSelection,
          canToggleRest: hasNote || hasNoteRange || barEntryIds.length > 0 || !!selGap,
          restAction: selGap ? 'Fill gap with rest' : (isRest ? 'Convert to note' : 'Convert to rest'),
          canTie: canTieMulti,
          tieOn: isTied,
          canTuplet: hasNote || hasNoteRange || barEntryIds.length >= 2,
          dupletOn: isDuplet,
          tripletOn: isTriplet,
          canPitch: canPitchEdit
        }),
        'words-song': (btn) => toggleWordsSongPopover(btn, {
          showFillSong: !!state.jobId,
          canFillSong: !state.lyricPass,
          copyPartsLabel: canCopyParts ? `Copy to matching parts${fillablePartBars > 0 ? ` (${fillablePartBars})` : ''}` : '',
          hasHeader: hasHeaderTexts
        }),
        'clear-lyrics': (btn) => toggleClearLyricsPopover(btn, verseScope),
        'stack-preview': (btn) => toggleStackPreviewPopover(btn)
      };
      const onTool = (sel, run) => bar.querySelectorAll(sel).forEach(btn => btn.addEventListener('click', () => run(btn)));
      onTool('[data-sf-mode]', btn => setToolMode(btn.dataset.sfMode));
      onTool('[data-sf-bar-act="scope"]', toggleScope);
      onTool('[data-sf-bar-act="add-bar"]', () => applyInsertMeasure(state.activeMeasure || 0));
      onTool('[data-sf-bar-act="delete-bar"]', btn => toggleDeleteBarPopover(btn, deleteStart, deleteEnd, clearTitle));
      onTool('[data-sf-nav]', btn => stepSelection(Number(btn.dataset.sfNav)));
      onTool('[data-sf-ed]', btn => applyToolbarEdit(btn.dataset.sfEd, btn.dataset.v));
      onTool('#sf-gap-fill-btn', () => selGap && fillGapById(selGap.id));
      onTool('#sf-gap-remove-btn', () => selGap && removeGapById(selGap.id));
      // Keep the lyric box focused while its suggestion is taken.
      bar.querySelectorAll('[data-sf-ed^="accept-lyric"]').forEach(btn => btn.addEventListener('mousedown', ev => ev.preventDefault()));
      bar.querySelectorAll('[data-sf-pop]').forEach(btn => btn.addEventListener('click', ev => {
        ev.stopPropagation();
        popMap[btn.dataset.sfPop](btn);
      }));
      const voicePanel = bar.querySelector('#sf-voice-panel');
      if (voicePanel) {
        voicePanel.querySelectorAll('[data-voice-index]').forEach(button => {
          button.onclick = () => {
            const targetVoice = inspVoices[Number(button.dataset.voiceIndex)];
            state.activeVoice = targetVoice;
            const target = inspEntries.filter(note => String(note.voice || '1') === targetVoice)
              .reduce((best, note) => !best || Math.abs(note.onsetQ - inspOnset) < Math.abs(best.onsetQ - inspOnset) ? note : best, null);
            if (target) {
              selectNote(target.id);
              scrollNoteIntoView(target.id);
            } else {
              const gapTarget = inspStaffGaps.find(g => String(g.voice || '1') === targetVoice);
              if (gapTarget) {
                clearSelection();
                state.selectedGapId = gapTarget.id;
                state.activeVoice = targetVoice;
                renderEditBar();
                updateMeasureOverlays();
              } else {
                renderEditBar();
              }
            }
            const replacement = bar.querySelector(`[data-voice-index="${button.dataset.voiceIndex}"]`);
            replacement?.focus({ preventScroll: true });
          };
        });
        voicePanel.querySelectorAll('[data-voice-move]').forEach(btn => btn.addEventListener('click', (ev) => {
          const targetV = ev.currentTarget.dataset.targetVoice;
          if (!state.selectedNoteId || !targetV || typeof sfMoveEntryToVoice !== 'function') return;
          const working = sfCloneModel(state.model);
          const res = sfMoveEntryToVoice(working, state.selectedNoteId, targetV, btn.dataset.voiceMove === 'note');
          if (res?.reason === 'overlap') showToast(`Voice ${targetV} already has a note sounding here. Shorten that note first.`);
          else if (res?.reason === 'same-note') showToast(`Voice ${targetV} already has this note.`);
          if (res?.ok && res.changed) {
            state.activeVoice = targetV;
            commitModelChange(`Move to Voice ${targetV}`, working, inspMeasureIndex, res.entry?.id || null, false);
          }
        }));
        voicePanel.querySelector('#sf-voice-swap-btn')?.addEventListener('click', () => {
          if (inspVoices.length < 2 || typeof sfSwapMeasureVoices !== 'function') return;
          const working = sfCloneModel(state.model);
          const res = sfSwapMeasureVoices(working, inspPartIndex, inspMeasureIndex, inspStaff, inspVoices[0], inspVoices[1]);
          if (res?.ok && res.changed) {
            commitModelChange(`Swap Voice ${inspVoices[0]} and Voice ${inspVoices[1]}`, working, inspMeasureIndex, state.selectedNoteId, false);
          }
        });
      }
    }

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
      commitModelChange(`Meter ${b}/${bt}`, working, mi, undefined, false);
      showToast(scopeMsg);
    }

    function removeMeterChange(mi) {
      if (typeof sfRemoveMeasureTimeSig !== 'function' || !state.model) return;
      const working = sfCloneModel(state.model);
      if (!sfRemoveMeasureTimeSig(working, mi)) return;
      const scopeMsg = `Removed time change at bar ${mi + 1} (bars from here on follow the earlier time signature).`;
      state.lastTimeChange = scopeMsg;
      commitModelChange('Remove meter change', working, mi, undefined, false);
      showToast(scopeMsg);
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
          applyToolbarEdit(b.dataset.sfNmEd, b.dataset.v);
        }));
        pop.querySelectorAll('[data-sf-nm-mode]').forEach(b => b.addEventListener('click', () => {
          closePop();
          setToolMode(b.dataset.sfNmMode);
        }));
        pop.querySelectorAll('[data-sf-nm-nav]').forEach(b => b.addEventListener('click', () => {
          closePop();
          stepSelection(Number(b.dataset.sfNmNav));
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
          applyToolbarEdit('clear-bar');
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
          applyToolbarEdit('copy-lyrics-parts');
        });
        pop.querySelector('#sf-ws-clear-header')?.addEventListener('click', () => {
          closePop();
          applyToolbarEdit('clear-header');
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
            commitModelChange(`Clear ${scope.label}`, working, start, null, false, true);
            showToast(`Cleared ${scope.label} (${removed} syllable${removed === 1 ? '' : 's'}) — Undo anytime.`);
          }
        });
        pop.querySelector('#sf-clr-lyr-all')?.addEventListener('click', () => {
          closePop();
          applyToolbarEdit('clear-lyrics');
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
          box.innerHTML = p.ok
            ? `<div><strong>Current:</strong> ${hEsc(p.beforeNames.join(' + '))}</div><div><strong>Result:</strong> ${hEsc(p.afterNames.join(' + '))}</div>`
            : `<div>Cannot stack another note on this pitch.</div>`;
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
          if (pickedLetter) applyToolbarEdit('stack-letter', pickedLetter);
          else applyToolbarEdit('stack');
        });
        pop.querySelector('#sf-stack-cancel')?.addEventListener('click', closePop);
      });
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

    function applyInsertMeasure(afterMi) {
      if (typeof sfInsertMeasure !== 'function' || !state.model) return;
      const working = sfCloneModel(state.model);
      const res = sfInsertMeasure(working, afterMi);
      if (!res?.ok) {
        showToast(res?.reason || 'Could not insert a bar here.');
        return;
      }
      stopPlayback();
      saveCurrentHistoryUiSnapshot();
      state.saveGate?.insertMeasure(res.measureIndex);
      shiftPageRangesAndBoxes('insert', afterMi);
      const nextActive = Number.isInteger(res.measureIndex) ? res.measureIndex : afterMi + 1;
      state.activeMeasure = nextActive;
      updateCopyRange(state.selectedPartIndex || 0, state.selectedStaff || 1, nextActive, false);
      closeInlineEditor();
      clearSelection();
      commitModelChange('Add bar', working, nextActive, null, false);
      showToast(`Added bar ${nextActive + 1}. Undo with ⌘Z.`);
    }

    function applyDeleteMeasure(mi, endMi = mi) {
      if (typeof sfDeleteMeasure !== 'function' || !state.model) return;
      const working = sfCloneModel(state.model);
      for (let i = endMi; i >= mi; i--) {
        const res = sfDeleteMeasure(working, i);
        if (!res?.ok) {
          showToast(res?.reason || 'Could not delete the selected bars.');
          return;
        }
      }
      stopPlayback();
      saveCurrentHistoryUiSnapshot();
      for (let i = endMi; i >= mi; i--) {
        state.saveGate?.removeMeasure(i);
        shiftPageRangesAndBoxes('delete', i);
      }
      const newLen = Math.max(1, ...(working.parts || []).map(p => (p.measures || []).length));
      const nextActive = Math.min(mi, newLen - 1);
      state.activeMeasure = nextActive;
      updateCopyRange(state.selectedPartIndex || 0, state.selectedStaff || 1, nextActive, false);
      closeInlineEditor();
      clearSelection();
      const bars = mi === endMi ? `bar ${mi + 1}` : `bars ${mi + 1}–${endMi + 1}`;
      commitModelChange(`Delete ${bars}`, working, nextActive, null, false);
      showToast(`Deleted ${bars}. Undo with ⌘Z.`);
    }

    function applyMergeMeasures(firstMi) {
      if (typeof sfMergeMeasures !== 'function' || !state.model) return;
      const working = sfCloneModel(state.model);
      const res = sfMergeMeasures(working, firstMi);
      if (!res?.ok) {
        showToast(res?.reason || 'Could not merge those bars.');
        return;
      }
      saveCurrentHistoryUiSnapshot();
      state.saveGate?.mergeMeasure(firstMi);
      shiftPageRangesAndBoxes('merge', firstMi);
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
      commitModelChange(`Merge bars ${firstMi + 1}–${firstMi + 2}`, working, nextActive, null, false);
      showToast(`Merged bars ${firstMi + 1}–${firstMi + 2} into one bar.`);
    }

    function getVoicePartTargets(model) {
      const parts = model?.parts || [];
      const voices = [];
      for (let pi = 0; pi < parts.length; pi++) {
        const p = parts[pi];
        if (!p) continue;
        if ((p.staves || 1) <= 1 && !/piano|accomp|keyboard|organ|harp|perc/i.test(String(p.name || ''))) {
          voices.push({ partIndex: pi, staff: 1 });
        }
      }
      if (voices.length) return voices;
      const all = [];
      for (let pi = 0; pi < parts.length; pi++) {
        const ns = Math.max(1, parts[pi]?.staves || 1);
        for (let s = 1; s <= ns; s++) all.push({ partIndex: pi, staff: s });
      }
      return all;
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
      const allStaves = getOrderedStaves();
      const totalStaves = allStaves.length;
      const isAllStaves = totalStaves > 1 && (state.selectedStaves?.length || 1) === totalStaves;

      const pop = document.createElement('div');
      pop.className = 'sf-meter-pop sf-bar-pop';
      pop.innerHTML = `
        <div class="sf-meter-head">Bar ${mi + 1} of ${totalMeasures}</div>
        <div class="sf-bar-pop-acts">
          <button type="button" class="sf-ebtn" data-sf-bar-goto="${mi - 1}" ${mi === 0 ? 'disabled' : ''}>Prev bar</button>
          <button type="button" class="sf-ebtn" data-sf-bar-goto="${mi + 1}" ${mi >= totalMeasures - 1 ? 'disabled' : ''}>Next bar</button>
        </div>
        <button type="button" class="sf-ebtn" id="sf-bar-merge-prev" ${mi === 0 ? 'disabled' : ''}>Merge with previous bar</button>
        <button type="button" class="sf-ebtn" id="sf-bar-merge-next" ${mi >= totalMeasures - 1 ? 'disabled' : ''}>Merge with next bar</button>
        <button type="button" class="sf-ebtn" id="sf-bar-clear">Keep bar ${mi + 1} and clear contents</button>
        <button type="button" class="sf-ebtn danger" id="sf-bar-delete" ${totalMeasures <= 1 ? 'disabled' : ''}>Remove bar ${mi + 1} from every staff</button>
        ${mi === 0 ? `<button type="button" class="sf-ebtn" id="sf-bar-pickup">${isPickupNow ? 'First bar is full (not pickup)' : 'First bar is a pickup'}</button>` : ''}
        ${totalStaves > 1 ? `<button type="button" class="sf-ebtn ${isAllStaves ? 'on' : ''}" id="sf-bar-scope">${isAllStaves ? `All ${totalStaves} staves selected` : `Select all ${totalStaves} staves`}</button>` : ''}
        ${sfLineMenuHtml(state.model, state.selectedPartIndex || 0, cr ? cr.start : mi, cr ? cr.end : mi)}
        <div class="sf-pop-divider"></div>
        <div class="sf-bar-pop-sec">
          <div class="sf-bar-pop-lbl">Spoken passage</div>
          <div class="sf-bar-pop-range">
            <span>Bars</span>
            <input type="number" class="sf-bar-pop-num" id="sf-spk-from" min="1" max="${totalMeasures}" value="${defFrom}">
            <span>–</span>
            <input type="number" class="sf-bar-pop-num" id="sf-spk-to" min="1" max="${totalMeasures}" value="${defTo}">
          </div>
          ${showAllVoices ? `<label class="sf-bar-pop-chk"><input type="checkbox" id="sf-spk-all-voices" ${curInVoices ? 'checked' : ''}><span>All voice parts</span></label>` : ''}
          <div class="sf-bar-pop-acts">
            <button type="button" class="sf-ebtn" id="sf-spk-mark">Mark Spoken ✕</button>
            <button type="button" class="sf-ebtn" id="sf-spk-sung">Make Sung</button>
          </div>
        </div>
      `;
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
          focusMeasure(Number(btn.dataset.sfBarGoto));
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
        applyToolbarEdit('clear-bar');
      });
      pop.querySelectorAll('[data-sf-line-role]').forEach(btn => btn.addEventListener('click', () => {
        closePop();
        setLineRole(btn.dataset.sfLineRole);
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
          renderEditBar();
          updateMeasureOverlays();
        }
        closePop();
      });
      pop.querySelector('#sf-bar-pickup')?.addEventListener('click', () => {
        closePop();
        if (typeof sfSetPickupBar !== 'function') return;
        const working = sfCloneModel(state.model);
        const res = sfSetPickupBar(working, !isPickupNow);
        if (!res || !res.changed) return;
        commitModelChange(isPickupNow ? 'Make first bar full' : 'Mark first bar as pickup', working, 0, state.selectedNoteId, false);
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
          showToast('No notes in those measures.');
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
          showToast(`Notes in ${rangeLbl} are already ${forceSpoken ? 'spoken' : 'sung'}.`);
          renderEditBar();
          updateMeasureOverlays();
          return;
        }
        commitModelChange(forceSpoken ? 'Mark passage spoken' : 'Mark passage sung', working, fromIdx, null, false);
        showToast(`Marked ${res.count} note${res.count === 1 ? '' : 's'} in ${rangeLbl} as ${forceSpoken ? 'spoken' : 'sung'}.`);
      };
      pop.querySelector('#sf-spk-mark')?.addEventListener('click', () => applySpokenRange(true));
      pop.querySelector('#sf-spk-sung')?.addEventListener('click', () => applySpokenRange(false));
    }

    function getEnclosingRepeatTimes(model, mi) {
      const ms = model?.parts?.[0]?.measures || [];
      let start = 0;
      for (let i = 0; i < ms.length; i++) {
        const rp = ms[i]?.repeats;
        if (rp?.fwd) start = i;
        if ((rp?.back || 0) >= 2) {
          if (mi >= start && mi <= i) return Math.max(4, Math.min(6, Number(rp.back) || 2));
          start = i + 1;
        }
      }
      return 4;
    }

    function toggleRepeatPopover(anchorBtn) {
      if (!state.model || typeof sfSetMeasureRepeat !== 'function') return;
      const rootEl = host.querySelector('.sf-root') || host;
      const wasOpen = !!rootEl.querySelector('.sf-repeat-pop');
      closeBarPopovers(rootEl);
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
      bindBarPopoverLifecycle(rootEl, pop, anchorBtn);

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

        pop.innerHTML = `
          <div class="sf-meter-head">Repeats &amp; Roadmap · m. ${mi + 1}</div>
          <div class="sf-rep-row">
            <div class="sf-rep-lbl">Repeat barlines</div>
            <div class="sf-rep-pills">
              <button type="button" class="sf-ebtn ${roadmap.fwd ? 'on' : ''}" id="sf-rep-fwd" aria-pressed="${!!roadmap.fwd}">|: Start repeat</button>
              <button type="button" class="sf-ebtn danger" id="sf-rep-clear" ${roadmap.fwd || backCount >= 2 ? '' : 'disabled'}>Remove repeat</button>
            </div>
            <div class="sf-rep-lbl">:| End repeat</div>
            <div class="sf-rep-pills">
              ${[[0, 'Off'], [2, '2×'], [3, '3×'], [4, '4×']].map(([n, lbl]) =>
                `<button type="button" class="sf-ebtn ${backCount === n ? 'on' : ''}" data-sf-rtimes="${n}" aria-pressed="${backCount === n}">${lbl}</button>`
              ).join('')}
            </div>
          </div>
          ${typeof sfSetMeasureEnding === 'function' ? `
          <div class="sf-pop-divider"></div>
          <div class="sf-rep-row">
            <div class="sf-rep-lbl">Endings (voltas)</div>
            <div class="sf-rep-pills">
              ${endings.map(([val, lbl]) =>
                `<button type="button" class="sf-ebtn ${curEnding === val ? 'on' : ''}" data-sf-rending="${hEsc(val)}" aria-pressed="${curEnding === val}">${lbl}</button>`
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
                return `<button type="button" class="sf-ebtn ${on ? 'on' : ''}" data-sf-rmark="${kind}" aria-pressed="${on}">${hEsc(lbl)}</button>`;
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
                `<button type="button" class="sf-ebtn ${q.on ? 'on' : ''}" data-sf-rrule="${q.key}">${q.lbl}</button>`
              ).join('')}
            </div>
            <div class="sf-rep-checks">
              ${Array.from({ length: maxTimes }, (_, idx) => {
                const k = idx + 1;
                return `<label class="sf-rep-chk"><input type="checkbox" data-sf-rpass="${k}" ${isPassChecked(k) ? 'checked' : ''}><span>${k}</span></label>`;
              }).join('')}
            </div>
          </div>` : ''}
        `;

        pop.querySelector('#sf-rep-fwd')?.addEventListener('click', () => {
          const working = sfCloneModel(state.model);
          const next = !roadmap.fwd;
          sfSetMeasureRepeat(working, mi, { fwd: next });
          commitModelChange(next ? `Start repeat m. ${mi + 1}` : `Remove start repeat m. ${mi + 1}`, working, mi, undefined, false);
          renderRepeatPop();
        });
        pop.querySelector('#sf-rep-clear')?.addEventListener('click', () => {
          const working = sfCloneModel(state.model);
          sfSetMeasureRepeat(working, mi, { fwd: false, back: 0 });
          if (state.selectedRoadmap?.measureIndex === mi && String(state.selectedRoadmap.type || '').startsWith('repeat-')) {
            state.selectedRoadmap = null;
          }
          commitModelChange(`Remove repeat m. ${mi + 1}`, working, mi, undefined, false);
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
            commitModelChange(n ? `End repeat ${n}× m. ${mi + 1}` : `Remove end repeat m. ${mi + 1}`, working, mi, undefined, false);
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
            commitModelChange(val ? `Ending ${val}. m. ${mi + 1}` : `Remove ending m. ${mi + 1}`, working, mi, undefined, false);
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
            commitModelChange(`${next ? 'Add' : 'Remove'} ${item ? item[1] : kind} m. ${mi + 1}`, working, mi, undefined, false);
            renderRepeatPop();
          });
        });
        pop.querySelector('#sf-rm-erase-bar')?.addEventListener('click', () => {
          if (typeof sfClearMeasureRoadmap !== 'function') return;
          const working = sfCloneModel(state.model);
          if (!sfClearMeasureRoadmap(working, mi, 'bar')) return;
          if (state.selectedRoadmap?.measureIndex === mi) state.selectedRoadmap = null;
          commitModelChange(`Erase roadmap m. ${mi + 1}`, working, mi, undefined, false);
          renderRepeatPop();
        });
        pop.querySelector('#sf-rm-clear-all')?.addEventListener('click', () => {
          if (typeof sfClearMeasureRoadmap !== 'function') return;
          const working = sfCloneModel(state.model);
          if (!sfClearMeasureRoadmap(working, mi, 'all')) {
            showToast('No repeats or roadmap markings to clear.');
            return;
          }
          state.selectedRoadmap = null;
          commitModelChange('Clear all roadmap', working, mi, undefined, false);
          showToast('Cleared all repeats, endings, and roadmap signs. Undo with ⌘Z.');
          renderRepeatPop();
        });
        pop.querySelectorAll('[data-sf-rrule]').forEach((btn) => {
          btn.addEventListener('click', () => {
            if (typeof sfSetPartPassRule !== 'function') return;
            const item = quickRules.find(q => q.key === btn.dataset.sfRrule);
            const working = sfCloneModel(state.model);
            sfSetPartPassRule(working, pi, mi, item && item.rule ? item.rule : null);
            commitModelChange(`${partName} ${item ? item.lbl : 'every time'} m. ${mi + 1}`, working, mi, undefined, false);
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
              showToast('Pick at least one pass.');
              return;
            }
            const working = sfCloneModel(state.model);
            const nextRule = checked.length === maxTimes ? null : { passes: checked };
            sfSetPartPassRule(working, pi, mi, nextRule);
            commitModelChange(`${partName} pass rule m. ${mi + 1}`, working, mi, undefined, false);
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
        <div class="sf-meter-head">Time signature · bar ${mi + 1}</div>
        ${mi > 0 ? `<label class="sf-meter-scope"><input type="checkbox" id="sf-meter-baronly" checked> This bar only (bar ${mi + 1})</label>` : '<p class="sf-clef-note">Starts at bar 1 and affects later bars until the next time change.</p>'}
        <div class="sf-meter-grid">
          ${presets.map(p => {
            const on = p === `${cur.beats}/${cur.beatType}`;
            return `<button type="button" class="sf-ebtn ${on ? 'on' : ''}" data-sf-mp="${p}">${p}</button>`;
          }).join('')}
        </div>
        <div class="sf-meter-custom">
          <input type="number" id="sf-meter-beats" min="1" max="32" value="${cur.beats}" aria-label="Beats per measure">
          <span>/</span>
          <input type="number" id="sf-meter-type" min="1" max="32" value="${cur.beatType}" aria-label="Beat unit">
          <button type="button" class="sf-btn sf-btn-primary" id="sf-meter-apply">Apply</button>
        </div>
        ${mi > 0 && cur.explicit ? '<button type="button" class="sf-btn sf-btn-danger sf-meter-rem" id="sf-meter-remove">Remove change</button>' : ''}
      `;
      openBarPopover(anchorBtn, 'sf-meter-pop', 256, html, (pop, closePop) => {
        const isBarOnly = () => !!(pop.querySelector('#sf-meter-baronly')?.checked);
        pop.querySelectorAll('[data-sf-mp]').forEach((b) => {
          b.addEventListener('click', () => {
            const [bts, bty] = b.dataset.sfMp.split('/').map(Number);
            closePop();
            applyMeterChange(mi, bts, bty, isBarOnly());
          });
        });
        pop.querySelector('#sf-meter-apply')?.addEventListener('click', () => {
          const bts = Number(pop.querySelector('#sf-meter-beats')?.value || 4);
          const bty = Number(pop.querySelector('#sf-meter-type')?.value || 4);
          closePop();
          applyMeterChange(mi, bts, bty, isBarOnly());
        });
        pop.querySelector('#sf-meter-remove')?.addEventListener('click', () => {
          closePop();
          removeMeterChange(mi);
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
        <div class="sf-meter-head">Tempo · bar ${mi + 1}</div>
        <p class="sf-clef-note">Starts at bar ${mi + 1} and affects later bars until the next tempo change.</p>
        <div class="sf-tempo-bpm">
          <button type="button" class="sf-ebtn" data-sf-tbpm="-5">−5</button>
          <input type="number" id="sf-tempo-bpm" min="20" max="300" value="${cur.bpm}" aria-label="Beats per minute">
          <button type="button" class="sf-ebtn" data-sf-tbpm="5">+5</button>
        </div>
        <div class="sf-meter-grid">
          ${presets.map(p => `<button type="button" class="sf-ebtn ${p === cur.bpm ? 'on' : ''}" data-sf-tp="${p}">${p}</button>`).join('')}
        </div>
        <div class="sf-tempo-units">
          ${units.map((u, idx) => {
            const on = u.unit === selUnit && u.dot === selDot;
            return `<button type="button" class="sf-ebtn ${on ? 'on' : ''}" data-sf-tu="${idx}">${u.lbl}</button>`;
          }).join('')}
        </div>
        <input type="text" class="sf-tempo-lbl" id="sf-tempo-lbl" value="${hEsc(cur.label || '')}" placeholder="Optional marking (e.g. Slowly, Allegro)">
        <div class="sf-tempo-chips">
          ${['Slowly', 'Moderato', 'Allegro'].map(c => `<button type="button" class="sf-ebtn" data-sf-tc="${c}">${c}</button>`).join('')}
        </div>
        <div class="sf-tempo-acts">
          <button type="button" class="sf-btn sf-btn-primary" id="sf-tempo-apply">Apply</button>
          ${cur.explicit ? '<button type="button" class="sf-btn sf-btn-danger" id="sf-tempo-remove">Remove tempo</button>' : ''}
        </div>
      `;
      openBarPopover(anchorBtn, 'sf-tempo-pop', 270, html, (pop, closePop) => {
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
            commitModelChange(`Tempo ${bpm} BPM`, working, mi, undefined, false);
            showToast(scopeMsg);
          }
          closePop();
        });
        pop.querySelector('#sf-tempo-remove')?.addEventListener('click', () => {
          if (typeof sfRemoveMeasureTempo !== 'function') return;
          const working = sfCloneModel(state.model);
          if (sfRemoveMeasureTempo(working, mi)) {
            const scopeMsg = `Removed tempo at bar ${mi + 1} (follows earlier tempo).`;
            state.lastTimeChange = scopeMsg;
            commitModelChange('Remove tempo', working, mi, undefined, false);
            showToast(scopeMsg);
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
        <div class="sf-meter-head">Key signature · bar ${mi + 1}</div>
        <p class="sf-clef-note">Starts at bar ${mi + 1} and affects later bars until the next key change.</p>
        <div class="sf-key-grid">
          ${flats.map(([f, lbl]) => `<button type="button" class="sf-ebtn ${cur.fifths === f ? 'on' : ''}" data-sf-kf="${f}">${lbl}</button>`).join('')}
        </div>
        <button type="button" class="sf-ebtn sf-key-zero ${cur.fifths === 0 ? 'on' : ''}" data-sf-kf="0">0 C / Am</button>
        <div class="sf-key-grid">
          ${sharps.map(([f, lbl]) => `<button type="button" class="sf-ebtn ${cur.fifths === f ? 'on' : ''}" data-sf-kf="${f}">${lbl}</button>`).join('')}
        </div>
        <label class="sf-meter-scope"><input type="checkbox" id="sf-key-match" checked> Match unmarked notes to new key</label>
        ${mi > 0 && cur.explicit ? '<button type="button" class="sf-btn sf-btn-danger sf-meter-rem" id="sf-key-remove">Remove change</button>' : ''}
      `;
      openBarPopover(anchorBtn, 'sf-key-pop', 280, html, (pop, closePop) => {
        pop.querySelectorAll('[data-sf-kf]').forEach((b) => {
          b.addEventListener('click', () => {
            if (typeof sfSetMeasureKeySig !== 'function') return;
            const fifths = Number(b.dataset.sfKf);
            const updateUnmarkedPitches = !!pop.querySelector('#sf-key-match')?.checked;
            const working = sfCloneModel(state.model);
            if (sfSetMeasureKeySig(working, mi, fifths, { updateUnmarkedPitches })) {
              const scopeMsg = `Key set to ${b.textContent} starting at bar ${mi + 1} (affects later bars until the next key change).`;
              state.lastTimeChange = scopeMsg;
              commitModelChange(`Key ${b.textContent}`, working, mi, undefined, false);
              showToast(scopeMsg);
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
            commitModelChange('Remove key change', working, mi, undefined, false);
            showToast(scopeMsg);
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

    // Whole staves, for lines the scan missed or split in two (web/scan-staves.js).
    // The Staves tab and its All staves panel share these controls. close shuts the panel first.
    function bindStaffTools(pop, active, close = () => { }) {
      const change = (label, message, edit) => {
        const working = sfCloneModel(state.model);
        const res = edit(working);
        if (!res.ok) { showToast(res.reason); return; }
        if (!res.changed) return;
        stopPlayback();
        closeInlineEditor();
        clearSelection();
        state.selectedPartIndex = res.partIndex;
        state.selectedStaff = 1;
        state.selectedStaves = [{ partIndex: res.partIndex, staff: 1 }];
        updateCopyRange(res.partIndex, 1, state.activeMeasure || 0, false);
        commitModelChange(label, working, undefined, null, false);
        showToast(`${message} Undo with ⌘Z.`);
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
          openBarPopover(anchor, 'sf-del-staff-pop', 290, `
            <div class="sf-meter-head">Delete “${hEsc(staffName)}”?</div>
            <p class="sf-clef-note">Removes the ${hEsc(staffName)} staff across all ${barCount} bar${barCount === 1 ? '' : 's'}. Other staves stay untouched, and you can undo with ⌘Z.</p>
            <div class="sf-save-choice-acts">
              <button type="button" class="sf-btn danger sf-save-choice-btn" data-sf-confirm-del-staff="${idx}">Delete ${hEsc(staffName)}</button>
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

    // Redrawing the toolbar would take the name box away mid-word, so the next letters edited the music,
    // and would take a button away between its press and its click. renderEditBar waits for data-naming to go.
    function keepToolbarWhileNaming(bar, input, rename) {
      let pressed = null;
      input.addEventListener('focus', () => { pressed = null; input.dataset.naming = ''; });
      input.addEventListener('blur', ev => {
        delete input.dataset.naming;
        // A menu being opened, or the next control reached with Tab, has to stay too.
        if (!pressed && !bar.contains(ev.relatedTarget)) renderEditBar();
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

    function toggleStavesPopover(anchor) {
      if (!state.model) return;
      const active = Math.min(state.selectedPartIndex || 0, state.model.parts.length - 1);
      openBarPopover(anchor, 'sf-staves-pop', 340, sfStavesPanelHtml(state.model, active, hEsc),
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
        commitModelChange(label, working, at.measureIndex, undefined, false);
        showToast(message);
      };
      openBarPopover(anchor, 'sf-clef-pop', 280, sfClefPopHtml(state.model, at, where, hEsc), (pop, closePop) => {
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

    function setToolMode(mode) {
      state.mode = mode === 'erase' ? 'erase' : (mode === 'input' ? 'input' : 'select');
      state.eraserMode = state.mode === 'erase';
      if (state.mode !== 'select') state.toolsExpanded = true;
      const root = host.querySelector('.sf-root');
      if (root) {
        root.classList.toggle('is-eraser', state.mode === 'erase');
        root.classList.toggle('is-note-input', state.mode === 'input');
      }
      if (state.mode !== 'select') closeInlineEditor();
      if (state.mode !== 'input') clearGhostPreview();
      renderEditBar();
      updateMeasureOverlays();
    }

    function allVocalNotesHaveLyrics(model) {
      if (!model?.parts?.length) return true;
      let sawSung = false;
      for (const part of model.parts) {
        if (!part || (typeof sfIsKeyboardPart === 'function' && sfIsKeyboardPart(part, 'auto'))) continue;
        for (const m of part.measures || []) {
          for (const e of m.entries || []) {
            if (e.kind !== 'note' || e.isRest || e.isGrace || e.isCue || e.isChord) continue;
            if (Array.isArray(e.ties) && e.ties.includes('stop')) continue;
            sawSung = true;
            if (!Array.isArray(e.lyrics) || !e.lyrics.some(l => l && l.text && l.text.trim())) return false;
          }
        }
      }
      return sawSung;
    }

    async function matchReviewLyrics(suggestOnly = false, opts = {}) {
      const silent = !!(opts && opts.silent);
      if (!client || !state.jobId || !state.model || state.lyricPass) return;
      const model = state.model;
      const jobId = state.jobId;
      const request = new AbortController();
      state.lyricPass = request;
      updateTopBarState();
      renderEditBar();
      try {
        const musicxml = sfExportMusicXml(model);
        if (suggestOnly && silent) state.lyricSuggestionsAttemptedXml = musicxml;
        const sourceBars = model.parts.map(part => part.measures.map(bar => bar.sourceMeasureIndex ?? null));
        const result = await client.matchLyrics(jobId, musicxml, sourceBars, request.signal, sfLineSourceParts(model));
        if (request.signal.aborted) {
          if (suggestOnly && silent && state.lyricSuggestionsAttemptedXml === musicxml) state.lyricSuggestionsAttemptedXml = '';
          return;
        }
        if (state.destroyed || state.jobId !== jobId || state.screen !== 'review') return;
        if (!result.ok) {
          if (!silent) showToast(result.error || 'Could not match lyrics.');
          return;
        }
        if (!suggestOnly && (state.model !== model || sfExportMusicXml(state.model) !== musicxml)) {
          if (!silent) showToast('The score changed while matching lyrics. Click Match lyrics again.');
          return;
        }
        if (suggestOnly) {
          const matches = sfCollectMatchedLyrics(model, musicxml, result.musicxml);
          if (matches === null) {
            if (!silent) showToast('The lyric results could not be lined up with this score.');
            return;
          }
          const rawMap = new Map(matches.map(match => [
            `${match.entry.id}:${match.lyric.number}`,
            { lyric: match.lyric, anchor: sfLyricSuggestionAnchor(match) }
          ]));
          state.lyricSuggestions = (typeof sfEnrichSuggestionsAcrossParts === 'function')
            ? sfEnrichSuggestionsAcrossParts(model, rawMap, sfLyricSuggestionAnchor)
            : rawMap;
          state.lyricSuggestionsXml = musicxml;
          state.lyricConflictToasted.clear();
          const input = host.querySelector('#sf-inline-in');
          if (state.inlineEditor?.kind === 'lyric' && input) {
            resizeLyricInput(input);
            renderEditBar();
            input.focus({ preventScroll: true });
          } else {
            renderEditBar();
            if (!silent && matches.length) {
              const target = getLyricStartTarget();
              if (target) openInlineLyricEditor(target.noteId, target.verse);
            }
          }
          if (!silent) {
            showToast(state.lyricSuggestions.size ? 'Press Tab to accept a suggested lyric.' : 'No additional lyrics could be matched confidently.');
          }
          return;
        }
        const working = sfCloneModel(model);
        const added = sfMergeMatchedLyrics(working, musicxml, result.musicxml);
        if (added === null) {
          showToast('The lyric results could not be lined up with this score.');
        } else if (added === 0) {
          showToast('No additional lyrics could be matched confidently.');
        } else {
          commitModelChange('Fill whole song lyrics', working, undefined, undefined, false, true);
          const unsureCount = (state.flagReport?.measures || []).reduce((acc, m) => (
            acc + (m.findings || []).filter(f => (
              f.rule === 'lyric_uncertain_autofill' || f.rule === 'lyric_unknown_word' || f.rule === 'lyric_broken_hyphen'
            )).length
          ), 0);
          showToast(unsureCount
            ? `Filled ${added} syllable${added === 1 ? '' : 's'} — ${unsureCount} marked in amber to check. You can undo this pass.`
            : `Filled ${added} lyric syllable${added === 1 ? '' : 's'}. You can undo this pass.`);
        }
      } catch {
        if (!silent && !request.signal.aborted && !state.destroyed) showToast('Could not match lyrics. Try again.');
      } finally {
        if (state.lyricPass === request) {
          state.lyricPass = null;
          if (!state.destroyed && state.screen === 'review') {
            updateTopBarState();
            renderEditBar();
          }
        }
      }
    }

    function toggleFillSongPopover(anchorBtn) {
      if (!anchorBtn) { matchReviewLyrics(false); return; }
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
          matchReviewLyrics(false);
        });
        pop.querySelector('#sf-fill-song-cancel')?.addEventListener('click', () => {
          closePop();
          state.autoSuggestLyrics = true;
          renderEditBar();
          if (state.jobId && client && !state.lyricPass && !state.lyricSuggestions.size) {
            matchReviewLyrics(true);
          } else {
            const target = getLyricStartTarget();
            if (target) openInlineLyricEditor(target.noteId, target.verse);
            showToast('Tip: Press Tab to accept each suggested lyric syllable.');
          }
        });
      });
    }

    function bindReviewEvents() {
      host.querySelector('#sf-new-scan').addEventListener('click', () => {
        stopPlayback();
        if (state.pollAbort) {
          try { state.pollAbort.abort(); } catch { }
          state.pollAbort = null;
        }
        state.lyricPass?.abort();
        state.lyricPass = null;
        state.lyricSuggestions.clear();
        resetLiveScanState();
        state.jobId = '';
        winState.jobId = null;
        if (typeof onChange === 'function') onChange();
        state.screen = 'upload';
        renderUpload();
      });

      const titleIn = host.querySelector('#sf-rev-title');
      titleIn.addEventListener('input', () => {
        state.title = titleIn.value;
        state.dirty = true;
        state.justSaved = false;
        const savedBanner = host.querySelector('#sf-saved-banner');
        if (savedBanner) savedBanner.hidden = true;
        winState.title = state.title;
        if (state.model) state.model.workTitle = state.title;
        updateTopBarState();
        if (typeof onChange === 'function') onChange();
      });

      const instSel = host.querySelector('#sf-rev-inst');
      instSel.addEventListener('change', () => {
        state.instrument = instSel.value;
        winState.instrument = state.instrument;
        if (typeof onChange === 'function') onChange();
        analyzeAndSyncGate(undefined);
        updateTopBarState();
        renderFlagStrip();
        updateMeasureOverlays();
      });

      const viewMenu = host.querySelector('#sf-view-menu');
      const closeViewMenu = () => {
        if (!viewMenu.open) return;
        viewMenu.open = false;
        viewMenu.querySelector('summary').focus({ preventScroll: true });
      };
      const syncPaneSwitchUI = () => {
        host.querySelectorAll('[data-sf-layout]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sfLayout === state.layout)));
        host.querySelectorAll('[data-sf-pane]').forEach(b => {
          const mode = b.dataset.sfPane;
          const active = (mode === 'split' && state.layout === 'split')
            || (mode === 'orig' && state.layout === 'single' && state.singlePane === 'orig')
            || (mode === 'score' && state.layout === 'single' && state.singlePane === 'score');
          b.classList.toggle('on', active);
          b.setAttribute('aria-pressed', String(active));
        });
      };
      const applyPaneLayout = (nextLayout, activePane) => {
        const prevLayout = state.layout;
        const wasPaged = isPagedReview();
        state.layout = nextLayout;
        if (activePane) state.singlePane = activePane;
        const ws = host.querySelector('#sf-workspace');
        if (ws) {
          ws.dataset.layout = state.layout;
          ws.dataset.activePane = state.singlePane;
        }
        syncPaneSwitchUI();
        // Switching Original <-> Digital in one-pane mode or between Split and Single in paged mode
        // keeps the exact selected bar, zoom, and scroll without redrawing OSMD.
        if (prevLayout === 'single' && nextLayout === 'single') {
          if (isPagedReview()) pageFit.fit();
          paintOriginalSpotlight();
          return;
        }
        if (wasPaged && isPagedReview() && ((prevLayout === 'split' && nextLayout === 'single') || (prevLayout === 'single' && nextLayout === 'split'))) {
          pageFit.fit();
          paintOriginalSpotlight();
          return;
        }
        state.origCropCacheKey = '';
        state.paneResizeWatcher?.syncNow();
        const open = state.saveGate?.getUnresolvedMeasures() || [];
        if (nextLayout === 'focus' && !state.flagsStarted && open.length && !open.includes(state.activeMeasure)) {
          state.flagsStarted = true;
          focusMeasure(open[0]);
        }
        renderFlagStrip();
        renderOriginalPane();
        setTimeout(() => {
          state.paneResizeWatcher?.syncNow();
          renderOsmdScore(false);
        }, 20);
      };
      host.querySelectorAll('[data-sf-layout]').forEach((btn) => {
        btn.addEventListener('click', () => {
          closeViewMenu();
          const nextLayout = btn.dataset.sfLayout;
          if (!nextLayout || nextLayout === state.layout) return;
          applyPaneLayout(nextLayout, nextLayout === 'single' ? (state.singlePane || 'score') : undefined);
        });
      });
      host.querySelectorAll('[data-sf-pane]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const mode = btn.dataset.sfPane;
          if (mode === 'split') {
            if (state.layout !== 'split') applyPaneLayout('split');
          } else {
            applyPaneLayout('single', mode);
          }
        });
      });

      host.querySelector('#sf-play-btn').addEventListener('click', toggleContinuousPlayback);
      host.querySelectorAll('[data-sf-view]').forEach(btn => {
        btn.addEventListener('click', () => {
          closeViewMenu();
          if (btn.dataset.sfView === state.scoreLayout && state.layout === 'split') return;
          state.scoreLayout = btn.dataset.sfView;
          winState.scoreLayout = state.scoreLayout;
          if (state.layout !== 'split') host.querySelector('[data-sf-layout="split"]').click();
          else {
            renderOriginalPane();   // each view has its own zoom buttons
            renderOsmdScore(false);
          }
          host.querySelectorAll('[data-sf-view]').forEach(b => {
            const selected = b === btn;
            b.setAttribute('aria-pressed', String(selected));
          });
          if (typeof onChange === 'function') onChange();
        });
      });
      host.querySelector('#sf-undo').addEventListener('click', doUndo);
      host.querySelector('#sf-redo').addEventListener('click', doRedo);
      host.querySelector('#sf-flag-pill')?.addEventListener('click', () => {
        setFlagPanelOpen(!state.flagPanelOpen);
      });
      host.querySelector('#sf-flag-panel-close')?.addEventListener('click', () => {
        setFlagPanelOpen(false);
        host.querySelector('#sf-flag-pill')?.focus({ preventScroll: true });
      });
      host.querySelector('#sf-go-to-question').addEventListener('click', () => {
        if (state.layout === 'original') host.querySelector('[data-sf-layout="split"]').click();
        setFlagPanelOpen(false);
        host.querySelector('#sf-line-ask button')?.focus({ preventScroll: true });
      });
      host.querySelector('#sf-flag-prev').addEventListener('click', () => {
        stepAllFlags(-1);
        openFlagPanel(state.activeMeasure, true);
      });
      host.querySelector('#sf-flag-next').addEventListener('click', () => {
        jumpToNextFlagged();
      });
      host.querySelector('#sf-save-gate-hint')?.addEventListener('click', () => {
        jumpToNextFlagged();
      });
      host.querySelector('#sf-save-btn').addEventListener('click', handleSaveClick);

      host.querySelector('#sf-cache-dismiss')?.addEventListener('click', () => {
        const b = host.querySelector('#sf-cache-banner');
        if (b) b.remove();
      });
      host.querySelector('#sf-warn-dismiss')?.addEventListener('click', () => {
        const b = host.querySelector('#sf-warn-banner');
        if (b) b.remove();
      });
      host.querySelector('#sf-rescan-btn')?.addEventListener('click', () => {
        if (!state.file || !client) return;
        client.clearLocalCache();
        startScanUpload(state.file, { skipCache: true });
      });
      host.querySelector('#sf-signin-btn')?.addEventListener('click', () => {
        if (typeof window.HWSYNC?.openSignIn === 'function') window.HWSYNC.openSignIn();
        else if (typeof toast === 'function') toast('Sign in from Settings or the top-right account button.');
      });
      host.querySelector('#sf-open-practice')?.addEventListener('click', () => {
        if (!state.savedFileId || typeof addWindow !== 'function') return;
        stopPlayback();
        addWindow({ kind: 'score', score: { fileId: state.savedFileId, name: state.savedName || 'Scanned Score.mxl' } }, { w: 0.72, h: 0.84 });
        go('present');
      });
      host.querySelector('#sf-save-retry')?.addEventListener('click', () => {
        if (state.failedSave) handleSaveToLibrary(!!state.failedSave.replace);
        else handleSaveClick();
      });
      host.querySelector('#sf-save-download')?.addEventListener('click', () => {
        const failed = state.failedSave;
        let fileObj = failed?.fileObj || null;
        let fileName = failed?.fileName || '';
        if (state.model) {
          const cleanTitle = slugFileName(state.title || state.model.workTitle);
          fileName = `${cleanTitle}.mxl`;
          fileObj = new File([sfExportMxl(state.model)], fileName, { type: 'application/vnd.recordare.musicxml' });
        }
        if (!fileObj) return;
        const url = URL.createObjectURL(fileObj);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName || fileObj.name || 'score.mxl';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        state.failedSave = null;
        const errBanner = host.querySelector('#sf-save-error-banner');
        if (errBanner) errBanner.hidden = true;
        showToast(`Downloaded “${a.download}”.`);
      });

      const scrollEl = host.querySelector('#sf-score-scroll');
      let suppressNextClick = false;
      let dragPitch = null;
      const calcPreviewLabel = (entry, deltaSteps) => {
        const steps = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
        const baseIdx = steps.indexOf(String(entry.step || 'C').toUpperCase());
        if (baseIdx < 0 || !isFinite(entry.octave)) return '';
        const abs = (Number(entry.octave) * 7) + baseIdx + deltaSteps;
        const oct = Math.floor(abs / 7);
        const st = steps[((abs % 7) + 7) % 7];
        return `${st}${oct}`;
      };
      const clearDragUi = () => {
        if (dragPitch?.noteEl) dragPitch.noteEl.style.transform = '';
        const layer = host.querySelector('#sf-ghost-layer');
        if (layer && state.mode !== 'input') layer.innerHTML = '';
        dragPitch = null;
      };
      const onDragMove = (ev) => {
        if (!dragPitch || state.destroyed || state.screen !== 'review') return;
        const dy = dragPitch.startY - ev.clientY;
        if (!dragPitch.active && Math.abs(dy) < Math.max(4, dragPitch.stepPx * 0.6)) return;
        dragPitch.active = true;
        const deltaSteps = Math.max(-21, Math.min(21, Math.round(dy / dragPitch.stepPx)));
        if (deltaSteps === dragPitch.currentSteps) return;
        dragPitch.currentSteps = deltaSteps;
        if (dragPitch.noteEl) {
          const svgDy = (-deltaSteps * dragPitch.halfSpacePx) / (dragPitch.svgScaleY || 1);
          dragPitch.noteEl.style.transform = `translateY(${svgDy.toFixed(1)}px)`;
        }
        const stage = host.querySelector('#sf-score-stage');
        const layer = host.querySelector('#sf-ghost-layer');
        if (stage && layer) {
          const sr = stage.getBoundingClientRect();
          const lbl = calcPreviewLabel(dragPitch.entry, deltaSteps);
          const sign = deltaSteps > 0 ? `+${deltaSteps}` : `${deltaSteps}`;
          layer.innerHTML = `<span class="sf-drag-tag" style="left:${Math.round(ev.clientX - sr.left + 14)}px;top:${Math.round(ev.clientY - sr.top - 26)}px">${hEsc(lbl ? `${lbl} (${deltaSteps === 0 ? '0' : sign})` : sign)}</span>`;
        }
        const steps = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
        const baseIdx = steps.indexOf(String(dragPitch.entry.step || 'C').toUpperCase());
        if (baseIdx >= 0 && isFinite(dragPitch.entry.octave) && typeof sfPitchToMidi === 'function') {
          const abs = (Number(dragPitch.entry.octave) * 7) + baseIdx + deltaSteps;
          const nextOct = Math.floor(abs / 7);
          const nextStep = steps[((abs % 7) + 7) % 7];
          const alter = typeof sfKeyAlterForStep === 'function' ? sfKeyAlterForStep(dragPitch.fifths || 0, nextStep) : 0;
          const midi = sfPitchToMidi(nextStep, nextOct, alter);
          if (midi !== null) previewMidiNote(midi + (dragPitch.transpose || 0));
        }
      };
      const detachDragListeners = () => {
        window.removeEventListener('pointermove', onDragMove);
        window.removeEventListener('pointerup', onDragEnd);
        window.removeEventListener('pointercancel', onDragEnd);
      };
      const cancelDragPitch = () => {
        detachDragListeners();
        clearDragUi();
      };
      const onDragEnd = (ev) => {
        detachDragListeners();
        if (!dragPitch) return;
        const finished = dragPitch;
        clearDragUi();
        const cancelled = !ev || ev.type === 'pointercancel' || state.destroyed || state.screen !== 'review';
        if (finished.active) {
          suppressNextClick = true;
          setTimeout(() => { suppressNextClick = false; }, 120);
          if (!cancelled && finished.currentSteps !== 0 && typeof sfEditPitchDiatonic === 'function') {
            const working = sfCloneModel(state.model);
            const res = sfEditPitchDiatonic(working, finished.noteId, finished.currentSteps);
            if (res?.ok && res.changed) {
              closeInlineEditor();
              commitModelChange('Change pitch', working, finished.measureIndex, finished.noteId, false);
            }
          }
        }
      };
      state._cancelDragPitch = cancelDragPitch;
      scrollEl.addEventListener('pointerdown', (e) => {
        if (state.mode !== 'select' || state.eraserMode || e.button !== 0) return;
        if (e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.target.closest('.sf-m-bar, .sf-inline-pill, .sf-gap-marker, [data-sf-lyric], [data-sf-dir]')) return;
        if (e.target.closest('.vf-clef')) return;
        const noteEl = e.target.closest('[data-sf-note]');
        if (!noteEl || !state.model) return;
        const noteId = noteEl.dataset.sfNote;
        const found = sfFindEntry(state.model, noteId);
        if (!found || found.entry.kind !== 'note' || found.entry.isRest || found.entry.isGrace) return;
        const sb = state.staffMeasureBoxes[`${found.partIndex}:${found.entry.staff || 1}:${found.measureIndex}`];
        const halfSpacePx = (sb?.lineSpacingPx || 10) / 2;
        const stepPx = Math.max(3, halfSpacePx);   // tiny notes still need a deliberate drag
        const transpose = typeof sfTransposeSemis === 'function'
          ? sfTransposeSemis(found.part?.transpose)
          : ((found.part?.transpose?.chromatic || 0) + 12 * (found.part?.transpose?.octaveChange || 0));
        dragPitch = {
          noteId,
          noteEl,
          entry: found.entry,
          measureIndex: found.measureIndex,
          startY: e.clientY,
          stepPx,
          halfSpacePx,
          svgScaleY: sb?.svgScaleY || 1,
          fifths: (found.measure?.key?.fifths) || 0,
          transpose,
          currentSteps: 0,
          active: false
        };
        window.addEventListener('pointermove', onDragMove);
        window.addEventListener('pointerup', onDragEnd);
        window.addEventListener('pointercancel', onDragEnd);
      });
      // Shift-click picks a range of bars or notes, not the page's text.
      scrollEl.addEventListener('mousedown', (e) => {
        if (e.shiftKey && !e.target.closest('input, textarea')) e.preventDefault();
      });
      scrollEl.addEventListener('click', (e) => {
        if (suppressNextClick) { suppressNextClick = false; e.preventDefault(); e.stopPropagation(); return; }
        if (e.target.closest('.sf-m-bar') || e.target.closest('.sf-inline-pill')) return;
        if (e.target.closest('.sf-gap-marker') && state.mode !== 'input') return;
        handleScoreClick(e);
      });
      let hoverRaf = 0;
      let lastPointerEv = null;
      scrollEl.addEventListener('pointermove', (e) => {
        if (state.mode !== 'input' || e.target.closest('.sf-m-bar, .sf-inline-pill, .vf-clef')) {
          if (state.hoverNote) clearGhostPreview();
          return;
        }
        lastPointerEv = { x: e.clientX, y: e.clientY, shiftKey: e.shiftKey, altKey: e.altKey, target: e.target };
        if (hoverRaf) return;
        hoverRaf = requestAnimationFrame(() => {
          hoverRaf = 0;
          if (!lastPointerEv || state.mode !== 'input') return;
          const target = computeHoverNoteTarget(lastPointerEv.x, lastPointerEv.y, lastPointerEv.shiftKey, lastPointerEv.altKey, lastPointerEv.target);
          state.hoverNote = target;
          renderGhostPreview(target);
        });
      });
      scrollEl.addEventListener('pointerleave', () => {
        lastPointerEv = null;
        clearGhostPreview();
      });
      scrollEl.addEventListener('scroll', () => {
        if (state.hoverNote) clearGhostPreview();
      }, { passive: true });
      scrollEl.addEventListener('dblclick', (e) => {
        if (state.eraserMode || e.target.closest('.sf-m-bar') || e.target.closest('.sf-inline-pill')) return;
        const lyrEl = e.target.closest('[data-sf-lyric]');
        if (lyrEl) {
          const verse = Number(lyrEl.dataset.sfLyricVerse) || 1;
          selectLyric(lyrEl.dataset.sfLyric, false, false, verse);
          openInlineLyricEditor(lyrEl.dataset.sfLyric, verse);
          return;
        }
        const dirEl = e.target.closest('[data-sf-dir]');
        if (dirEl) {
          selectDirection(dirEl.dataset.sfDir);
          openInlineTextEditor(dirEl.dataset.sfDir);
        }
      });

      const onKey = (e) => {
        if (state.destroyed || state.screen !== 'review') return;
        if (!host.isConnected) return;
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.closest?.('input,textarea,select,[contenteditable="true"]')) return;
        if (document.querySelector('#bug-modal, #wn-modal, #av-cal, #sr-ws-modal, #gr-card, .modal:not([hidden])')) return;

        if (e.code === 'Space' && !e.repeat && window.__spaceTarget === 'sf' &&
            !document.activeElement?.closest('button, a, summary')) {
          e.preventDefault();
          toggleContinuousPlayback();
          return;
        }

        const mod = e.metaKey || e.ctrlKey;
        if (mod && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          if (e.shiftKey) doRedo();
          else doUndo();
          return;
        }
        if (mod && e.key.toLowerCase() === 'c') {
          const sel = window.getSelection?.();
          if (sel && String(sel).length > 0) return;
          e.preventDefault();
          doCopyMeasures(e.shiftKey ? 'rhythm' : 'all');
          return;
        }
        if (mod && e.key.toLowerCase() === 'v') {
          e.preventDefault();
          doPasteMeasures();
          return;
        }
        if (mod && e.key.toLowerCase() === 'l') {
          e.preventDefault();
          const target = getLyricStartTarget();
          if (target) openInlineLyricEditor(target.noteId, target.verse);
          return;
        }
        if (mod) return;

        if (e.key === 'Escape') {
          if (state.inlineEditor) commitAndCloseInlineEditor();
          else if (state.mode !== 'select') setToolMode('select');
          else clearSelection();
          return;
        }

        const k = e.key.toLowerCase();
        if (k === 'e') { e.preventDefault(); setToolMode(state.mode === 'erase' ? 'select' : 'erase'); return; }
        if (k === 'n') { e.preventDefault(); setToolMode(state.mode === 'input' ? 'select' : 'input'); return; }
        if (e.key === 'ArrowLeft') { e.preventDefault(); stepSelection(-1); return; }
        if (e.key === 'ArrowRight') { e.preventDefault(); stepSelection(1); return; }
        const hasBarSel = !!(state.model && !state.selectedNoteId && !state.selectedGapId && !state.selectedDirId && !state.selectedTieId && !state.selectedLyricNoteId && !state.selectedHeaderText && !state.selectedRoadmap && !state.selectedClef);
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          if (!state.selectedNoteId && !hasBarSel) return;
          e.preventDefault();
          const dir = e.key === 'ArrowUp' ? 1 : -1;
          if (e.shiftKey) applyToolbarEdit('oct', dir);
          else if (e.altKey) applyToolbarEdit('semi', dir);
          else applyToolbarEdit('step', dir);
          return;
        }
        if (/^[a-g]$/.test(k) && !e.altKey) {
          if (!state.selectedNoteId && !(hasBarSel && !e.shiftKey)) return;
          e.preventDefault();
          if (e.shiftKey) applyToolbarEdit('stack-letter', k.toUpperCase());
          else applyToolbarEdit('letter', k.toUpperCase());
          return;
        }
        if (k === 'r' && e.shiftKey) {
          if (state.selectedNoteId || state.model?.parts?.length) {
            e.preventDefault();
            applyToolbarEdit('ins-rest-before');
          }
          return;
        }
        if (k === 'r') {
          if (state.selectedGapId) { e.preventDefault(); fillGapById(state.selectedGapId); }
          else if (state.selectedNoteId || hasBarSel) { e.preventDefault(); applyToolbarEdit('toggle-rest'); }
          return;
        }
        if (k === 'x') { if (state.selectedNoteId || (state.copyRange && state.model)) { e.preventDefault(); applyToolbarEdit('spoken'); } return; }
        if (e.key === 'Backspace' || e.key === 'Delete') {
          e.preventDefault();   // with nothing selected, some browsers go back a page and lose the edits
          if (state.selectedNoteId || state.selectedGapId || state.selectedDirId || state.selectedTieId || state.selectedLyricNoteId || state.selectedHeaderText || state.selectedRoadmap || state.selectedClef) {
            applyToolbarEdit('del');
          } else if (hasBarSel && state.barsPicked) {
            applyToolbarEdit('clear-bar');
          }
          return;
        }
        if (e.code === 'Digit2' || (e.code === 'Digit3' && e.shiftKey)) {
          if (state.selectedNoteId || (state.noteRangeIds || []).length || hasBarSel) {
            e.preventDefault();
            applyToolbarEdit('tuplet', e.shiftKey ? 'triplet' : 'duplet');
          }
          return;
        }
        const numDur = { '7': 'whole', '6': 'half', '5': 'quarter', '4': 'eighth', '3': '16th' }[e.key];
        if (numDur) {
          if (state.mode === 'input') { e.preventDefault(); state.inputDuration = numDur; renderEditBar(); }
          else if (state.selectedNoteId || hasBarSel) { e.preventDefault(); applyToolbarEdit('dur', numDur); }
          return;
        }
        if (e.key === '.') {
          if (state.mode === 'input') { e.preventDefault(); state.inputDotted = !state.inputDotted; renderEditBar(); }
          else if (state.selectedNoteId || hasBarSel) { e.preventDefault(); applyToolbarEdit('dot'); }
          return;
        }
        if (k === 't') { if (state.selectedNoteId || hasBarSel) { e.preventDefault(); applyToolbarEdit('tie'); } return; }
        if (k === 'l') {
          const target = getLyricStartTarget();
          if (target) {
            e.preventDefault();
            openInlineLyricEditor(target.noteId, target.verse);
          }
          return;
        }
      };
      if (state._onKey) {
        document.removeEventListener('keydown', state._onKey);
      }
      state._onKey = onKey;
      document.addEventListener('keydown', onKey);
      host.__sfCleanup = () => {
        state.destroyed = true;
        pageFit.disconnect();
        if (state.paneResizeWatcher) {
          state.paneResizeWatcher.disconnect();
          state.paneResizeWatcher = null;
        }
        state._cancelDragPitch?.();
        state.lyricPass?.abort();
        host.__sfMounted = false;
        disposePreflight();
        stopPlayback();
        if (state.pollAbort) state.pollAbort.abort();
        if (state._onKey) {
          document.removeEventListener('keydown', state._onKey);
          state._onKey = null;
        }
        cleanupMedia();
      };
    }

    // ---------- Original Scan Pane (Image or PDF.js)
    async function renderOriginalPane() {
      const ctrls = host.querySelector('#sf-orig-ctrls');
      const view = host.querySelector('#sf-orig-view');
      const zoom = host.querySelector('#sf-orig-zoom');
      if (!ctrls || !view || !zoom) return;
      zoom.innerHTML = '';
      if (!isPagedReview()) pageFit.fit();

      if (state.origRenderTask) {
        try { state.origRenderTask.cancel(); } catch { }
        state.origRenderTask = null;
      }
      const mySeq = (state.origRenderSeq = (state.origRenderSeq || 0) + 1);
      const superseded = () => state.destroyed || state.screen !== 'review' || mySeq !== state.origRenderSeq;

      if (!state.fileKind && !state.jobId) {
        ctrls.innerHTML = '';
        view.innerHTML = '<div class="sf-orig-empty">This MusicXML file contains the digital score.</div>';
        return;
      }

      if (state.fileKind === 'pdf' && state.pdfDoc) {
        const { pdfDoc, origZoom } = state;
        const activeMi = state.activeMeasure || 0;
        const activeBox = state.pdfMeasureBoxes?.[activeMi];
        const hasBox = !!(activeBox && Number.isFinite(activeBox.x) && Number.isFinite(activeBox.y));
        const isFocus = state.layout === 'focus';
        const useCrop = isFocus && state.origZoomToBar && hasBox;
        const targetPage = (hasBox && activeBox.page >= 1 && activeBox.page <= state.pdfTotalPages && isFocus)
          ? activeBox.page
          : state.pdfPage;
        if (targetPage !== state.pdfPage && isFocus && hasBox) {
          state.pdfPage = targetPage;
        }
        const pdfPage = state.pdfPage;

        if (useCrop) {
          ctrls.innerHTML = `
            <span>Page ${pdfPage} · m. ${activeMi + 1}</span>
            <button type="button" class="sf-btn" id="sf-orig-zoom-toggle" title="Show the full PDF page">Full page</button>
          `;
          view.innerHTML = `<div class="sf-orig-stage sf-orig-stage-crop"><canvas class="sf-orig-media sf-orig-crop-canvas" id="sf-orig-canvas"></canvas></div>`;
          ctrls.querySelector('#sf-orig-zoom-toggle')?.addEventListener('click', () => {
            state.origZoomToBar = false;
            state.origCropCacheKey = '';
            renderOriginalPane();
          });

          const canvas = view.querySelector('#sf-orig-canvas');
          if (!canvas) return;
          try {
            const page = await pdfDoc.getPage(pdfPage);
            if (superseded() || !canvas.isConnected) return;
            const vp1 = page.getViewport({ scale: 1 });
            const padX = 0.06;
            const padY = 0.08;
            const rx = Math.max(0, activeBox.x - padX);
            const ry = Math.max(0, activeBox.y - padY);
            const rw = Math.min(1 - rx, activeBox.w + padX * 2);
            const rh = Math.min(1 - ry, activeBox.h + padY * 2);
            const desiredScale = Math.min(3.0, Math.max(2.2, 1600 / Math.max(1, vp1.width * rw)));
            const maxDimScale = 2200 / Math.max(1, vp1.width, vp1.height);
            const renderScale = Math.min(desiredScale, Math.max(1.2, maxDimScale));
            const fullVp = page.getViewport({ scale: renderScale });
            const off = document.createElement('canvas');
            off.width = Math.max(1, Math.round(fullVp.width));
            off.height = Math.max(1, Math.round(fullVp.height));
            const offCtx = off.getContext('2d');
            offCtx.fillStyle = '#ffffff';
            offCtx.fillRect(0, 0, off.width, off.height);
            const task = page.render({ canvasContext: offCtx, viewport: fullVp });
            state.origRenderTask = task;
            await task.promise;
            if (superseded() || !canvas.isConnected) return;
            state.origRenderTask = null;

            const sx = Math.max(0, Math.floor(rx * off.width));
            const sy = Math.max(0, Math.floor(ry * off.height));
            const sw = Math.max(1, Math.min(off.width - sx, Math.ceil(rw * off.width)));
            const sh = Math.max(1, Math.min(off.height - sy, Math.ceil(rh * off.height)));
            canvas.width = sw;
            canvas.height = sh;
            canvas.style.width = '100%';
            canvas.style.height = 'auto';
            const c2d = canvas.getContext('2d');
            c2d.fillStyle = '#ffffff';
            c2d.fillRect(0, 0, sw, sh);
            c2d.drawImage(off, sx, sy, sw, sh, 0, 0, sw, sh);

            const hx = (activeBox.x * off.width) - sx;
            const hy = (activeBox.y * off.height) - sy;
            const hw = activeBox.w * off.width;
            const hh = activeBox.h * off.height;
            c2d.save();
            c2d.strokeStyle = '#3b6cf6';
            c2d.lineWidth = Math.max(2, Math.round(Math.min(sw, sh) * 0.008));
            c2d.fillStyle = 'rgba(59, 108, 246, 0.08)';
            c2d.fillRect(hx, hy, hw, hh);
            c2d.strokeRect(hx, hy, hw, hh);
            c2d.restore();

            canvas.dataset.pdfPage = String(pdfPage);
            canvas.dataset.cropped = '1';
            state.origCropCacheKey = `${pdfPage}:${activeMi}`;
            renderFlagStrip();
          } catch (err) {
            if (err?.name === 'RenderingCancelledException') return;
            if (!superseded()) view.innerHTML = `<div class="sf-orig-empty">Could not render this PDF measure crop.</div>`;
          }
          return;
        }

        const zoomBackBtn = (isFocus && hasBox)
          ? `<button type="button" class="sf-btn" id="sf-orig-zoom-toggle" title="Zoom back to the active measure">Zoom to bar</button>`
          : '';
        ctrls.innerHTML = `
          ${zoomBackBtn}
          <button type="button" class="sf-btn" id="sf-pdf-prev" aria-label="Previous page" ${state.pdfPage <= 1 ? 'disabled' : ''}>‹</button>
          <span>Page ${state.pdfPage} of ${state.pdfTotalPages}</span>
          <button type="button" class="sf-btn" id="sf-pdf-next" aria-label="Next page" ${state.pdfPage >= state.pdfTotalPages ? 'disabled' : ''}>›</button>
        `;
        const paged = isPagedReview();
        view.innerHTML = `<div class="sf-orig-stage"><canvas class="sf-orig-media" id="sf-orig-canvas"></canvas><div class="sf-orig-spotlight sf-orig-hl" id="sf-orig-spotlight" hidden></div></div>`;
        if (paged) {
          pageFit.renderControls(zoom);
          pageFit.sizeNewScan();
        } else {
          zoom.innerHTML = `
            <button type="button" class="sf-btn" id="sf-orig-zout" aria-label="Zoom out of original scan">−</button>
            <span>${Math.round(state.origZoom * 100)}%</span>
            <button type="button" class="sf-btn" id="sf-orig-zin" aria-label="Zoom in on original scan">+</button>
          `;
        }
        const canvas = view.querySelector('#sf-orig-canvas');
        const isCurrent = () => !superseded() && canvas.isConnected
          && pdfDoc === state.pdfDoc && pdfPage === state.pdfPage;
        ctrls.querySelector('#sf-orig-zoom-toggle')?.addEventListener('click', () => {
          state.origZoomToBar = true;
          state.origCropCacheKey = '';
          renderOriginalPane();
        });
        ctrls.querySelector('#sf-pdf-prev').addEventListener('click', () => turnReviewPage(-1));
        ctrls.querySelector('#sf-pdf-next').addEventListener('click', () => turnReviewPage(1));
        zoom.querySelector('#sf-orig-zout')?.addEventListener('click', () => {
          state.origZoom = Math.max(0.6, +(state.origZoom - 0.2).toFixed(2));
          renderOriginalPane();
        });
        zoom.querySelector('#sf-orig-zin')?.addEventListener('click', () => {
          state.origZoom = Math.min(2.6, +(state.origZoom + 0.2).toFixed(2));
          renderOriginalPane();
        });

        try {
          const page = await pdfDoc.getPage(pdfPage);
          if (!isCurrent()) return;
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          const baseW = Math.max(1, view.clientWidth - 28);
          const vp1 = page.getViewport({ scale: 1 });
          if (paged) {
            state.pageAspect = vp1.width / vp1.height;
            pageFit.fit();
            pageFit.sizeNewScan();
            canvas.dataset.drawing = String(pdfPage);
          }
          const scale = paged ? pageFit.scanPixelWidth() / vp1.width : (baseW / vp1.width) * origZoom * dpr;
          const vp = page.getViewport({ scale });
          canvas.width = Math.round(vp.width);
          canvas.height = Math.round(vp.height);
          if (!paged) {
            canvas.style.width = Math.floor(vp.width / dpr) + 'px';
            canvas.style.height = Math.floor(vp.height / dpr) + 'px';
          }
          const task = page.render({ canvasContext: canvas.getContext('2d'), viewport: vp });
          state.origRenderTask = task;
          await task.promise;
          if (!isCurrent()) return;
          state.origRenderTask = null;
          canvas.dataset.pdfPage = String(pdfPage);
          canvas.dataset.cropped = '0';
          paintOriginalSpotlight();
          renderFlagStrip();
        } catch (err) {
          if (err?.name === 'RenderingCancelledException') return;
          if (isCurrent()) view.innerHTML = `<div class="sf-orig-empty">Could not render this PDF page.</div>`;
        }
        return;
      }

      const src = state.fileObjectUrl || (state.jobId && client ? client.originalUrl(state.jobId) : '');
      ctrls.innerHTML = '<span>Page 1 of 1</span>';
      zoom.innerHTML = `
        <button type="button" class="sf-btn" id="sf-orig-zout" aria-label="Zoom out of original scan">−</button>
        <span>${Math.round(state.origZoom * 100)}%</span>
        <button type="button" class="sf-btn" id="sf-orig-zin" aria-label="Zoom in on original scan">+</button>
      `;
      view.innerHTML = `<img class="sf-orig-media" src="${hEsc(src)}" alt="Original scanned sheet music" style="width:${Math.round(state.origZoom * 100)}%;max-width:none">`;
      zoom.querySelector('#sf-orig-zout').addEventListener('click', () => {
        state.origZoom = Math.max(0.6, +(state.origZoom - 0.2).toFixed(2));
        renderOriginalPane();
      });
      zoom.querySelector('#sf-orig-zin').addEventListener('click', () => {
        state.origZoom = Math.min(2.6, +(state.origZoom + 0.2).toFixed(2));
        renderOriginalPane();
      });
    }

    function isPagedReview() {
      return (state.layout === 'split' || state.layout === 'single') && state.scoreLayout !== 'h' && state.fileKind === 'pdf' && !!state.pdfDoc && state.pageMapOk;
    }

    function measuresOnReviewPage(page) {
      const count = Math.max(0, ...state.model.parts.map(part => part.measures.length));
      let mappedPage = state.pdfMeasureBoxes.find(box => box?.page)?.page || 1;
      const measures = [];
      for (let mi = 0; mi < count; mi++) {
        mappedPage = state.pdfMeasureBoxes[mi]?.page || mappedPage;
        if (mappedPage === page) measures.push(mi);
      }
      return measures;
    }

    function turnReviewPage(dir) {
      const page = state.pdfPage + dir;
      if (page < 1 || page > state.pdfTotalPages) return;
      stopPlayback();
      const firstMeasure = measuresOnReviewPage(page)[0];
      state.pdfPage = page;
      host.querySelector('#sf-orig-view').scrollTop = 0;
      const changeMeasure = firstMeasure != null && (isPagedReview() || state.layout === 'focus');
      const focusWillRender = state.layout === 'focus' && changeMeasure && firstMeasure !== state.activeMeasure;
      if (changeMeasure) {
        focusMeasure(firstMeasure);
      } else {
        state.spotlightMeasure = null;
      }
      if (!focusWillRender) renderOriginalPane();
      if (isPagedReview()) renderOsmdScore(false, firstMeasure);
      const nav = host.querySelector(dir > 0 ? '#sf-pdf-next' : '#sf-pdf-prev');
      const other = host.querySelector(dir > 0 ? '#sf-pdf-prev' : '#sf-pdf-next');
      (nav && !nav.disabled ? nav : other)?.focus({ preventScroll: true });
    }

    // Says when resting staves are left off the page, so one the scanner missed is never lost without a word.
    function renderRestingNote() {
      const note = host.querySelector('#sf-resting-note');
      if (!note) return;
      note.hidden = !state.restingChoice;
      note.innerHTML = state.restingChoice
        ? `<span>${state.showResting ? 'Showing every staff' : 'Resting staves left out'}</span><button type="button" class="sf-ebtn">${state.showResting ? 'Match the scan' : 'Show all'}</button>` : '';
      const btn = note.querySelector('button');
      if (btn) btn.onclick = () => {
        state.showResting = !state.showResting;
        state.pageNoteScale = {};
        renderOsmdScore(false, state.activeMeasure);
      };
    }

    // Draws the digital page to match the scan page. If that fails, the renderer lays it out its own way.
    function drawMatchingPage(osmdHost, page, measures) {
      const boxes = state.pageBoxesExact ? state.pdfMeasureBoxes : [];
      try {
        const plan = sfScanPagePlan(state.model, measures, boxes, state.pdfStaffBoxes[page], state.pageAspect, state.restingBars, state.showResting);
        state.restingChoice = plan.canHide;
        state.pageNoteScale[page] = sfDrawScanPage(state.osmd, osmdHost, plan, state.pageNoteScale[page]).k;
        plan.hide.forEach((staves, i) => staves.forEach(s => plan.lines[i].forEach(mi => state.hiddenStaves.add(`${mi}:${s}`))));
      } catch (err) {
        console.warn('Scan & Fix: could not match the page layout', err);
        if (state.osmd.Sheet) state.osmd.Sheet.MeasureWidthFactor = 1;
        state.osmd.EngravingRules.NewSystemAtXMLNewSystemAttribute = false;
        osmdHost.style.width = '1200px';
        state.osmd.render();
      }
    }

    // ---------- Pixel-Locked OSMD rendering + tap map + measure overlays
    async function renderOsmdScore(preservePixelLock = true, anchorMeasureIdx = null) {
      const osmdHost = host.querySelector('#sf-osmd');
      const scrollEl = host.querySelector('#sf-score-scroll');
      if (!osmdHost || !scrollEl) return;

      const isFocus = state.layout === 'focus';
      const pdfPage = isPagedReview() ? state.pdfPage : null;
      const measures = isFocus ? [state.activeMeasure || 0] : (pdfPage == null ? null : measuresOnReviewPage(pdfPage));
      const drawHeading = !isFocus && (!measures || measures[0] === 0);
      const renderSeq = ++state.scoreRenderSeq;
      const superseded = () => renderSeq !== state.scoreRenderSeq || !osmdHost.isConnected;
      const pageChanged = state.renderedPdfPage !== pdfPage;
      if (pageChanged) preservePixelLock = false;
      if (pdfPage == null) pageFit.fit();
      if (measures?.length === 0) {
        state.renderedPdfPage = pdfPage;
        state.renderedMeasures = measures;
        state.measureBoxes = [];
        state.staffBoxes = [];
        state.tapMap = null;
        state.osmd = null;
        osmdHost.style.minHeight = '';
        osmdHost.style.minWidth = '';
        osmdHost.innerHTML = '<div class="sf-orig-empty">No digital score for this page.</div>';
        host.querySelector('#sf-ov').innerHTML = '';
        return;
      }
      const anchorM = anchorMeasureIdx != null ? anchorMeasureIdx : (state.activeMeasure || 0);
      const holdPlace = preservePixelLock && !isFocus && pdfPage == null;
      let place = null;

      // Keep the empty space open while the new score loads, so the view can't slide.
      // Whole pages don't need it: their page is a fixed size.
      const unlockSize = () => { osmdHost.style.minHeight = osmdHost.style.minWidth = ''; };
      if (holdPlace && osmdHost.offsetHeight > 0) {
        osmdHost.style.minHeight = osmdHost.offsetHeight + 'px';
        osmdHost.style.minWidth = osmdHost.offsetWidth + 'px';
      }

      try {
        await loadOnce('vendor/osmd.min.js');
        if (superseded()) return;
        const O = window.opensheetmusicdisplay;
        if (!O || !O.OpenSheetMusicDisplay) {
          osmdHost.innerHTML = '<div class="sf-orig-empty" style="color:#333">Score renderer is not available.</div>';
          return;
        }
        if (pdfPage != null) {
          const size = (await state.pdfDoc.getPage(pdfPage)).getViewport({ scale: 1 });
          if (superseded()) return;
          state.pageAspect = size.width / size.height;
          // The first look at a page can take half a second, so have the next one ready.
          if (pdfPage < state.pdfTotalPages) state.pdfDoc.getPage(pdfPage + 1).catch(() => { });
        }
        // Matching a page changes the renderer's rules, so start fresh when that view begins or ends.
        if (state.osmdPaged !== (pdfPage != null)) {
          state.osmd = null;
          osmdHost.style.width = '';
        }
        state.osmdPaged = pdfPage != null;
        if (!state.osmd || state.osmd.container !== osmdHost) {
          osmdHost.innerHTML = '';
          state.osmd = new O.OpenSheetMusicDisplay(osmdHost, {
            autoResize: false,
            backend: 'svg',
            drawTitle: drawHeading,
            drawSubtitle: drawHeading,
            drawComposer: drawHeading,
            drawLyricist: drawHeading,
            drawCredits: drawHeading,
            drawPartNames: true,
            drawPartAbbreviations: true,
            drawLyrics: true,
            drawingParameters: 'compacttight',
            followCursor: false,
            renderSingleHorizontalStaffline: !isFocus && state.scoreLayout === 'h'
          });
          if (state.osmd.EngravingRules) {
            state.osmd.EngravingRules.PageTopMargin = 6;
            state.osmd.EngravingRules.TitleTopDistance = 2;
            state.osmd.EngravingRules.MinSkyBottomDistBetweenSystems = 4.5;
            state.osmd.EngravingRules.MinimumDistanceBetweenSystems = 9;
            state.osmd.EngravingRules.TupletNumberLimitConsecutiveRepetitions = false;
          }
        } else {
          state.osmd.setOptions({
            drawTitle: drawHeading,
            drawSubtitle: drawHeading,
            drawComposer: drawHeading,
            drawLyricist: drawHeading,
            drawCredits: drawHeading,
            renderSingleHorizontalStaffline: !isFocus && state.scoreLayout === 'h'
          });
        }
        state.osmd.zoom = isFocus ? 0.98 : 1.0;
        const xml = measures
          ? sfBuildMiniPreviewXml(state.model, measures, drawHeading)
          : sfExportMusicXml(state.model);
        // Joined-up rests would leave measures with nothing to click.
        state.osmd.EngravingRules.AutoGenerateMultipleRestMeasuresFromRestMeasures = pdfPage == null;
        await state.osmd.load(xml);
        spDropInventedRepeat(state.osmd, xml);
        if (superseded()) return;
        if (holdPlace) place = rememberPlace(anchorM);
        else {
          state.staffShift = 0;
          osmdHost.style.marginTop = '';
        }
        unlockSize();   // the renderer draws to this width, so a leftover one would resize the music
        state.hiddenStaves = new Set();
        state.restingChoice = false;
        if (pdfPage != null) drawMatchingPage(osmdHost, pdfPage, measures);
        else state.osmd.render();
        renderRestingNote();
        state.scoreDrawnSeq = renderSeq;
        state.renderedPdfPage = pdfPage;
        state.renderedMeasures = measures;
      } catch (err) {
        if (superseded()) return;
        unlockSize();
        osmdHost.innerHTML = `<div class="sf-orig-empty" style="color:#b91c1c">Could not draw score: ${hEsc(err?.message || 'invalid MusicXML')}</div>`;
        return;
      }

      rebuildTapMapAndOverlays();

      if (pdfPage != null) {
        pageFit.fit(true);
        // Only a page turn moves the view. An edit never does.
        if (pageChanged) {
          pageFit.toTop();
          pageFit.reveal(state.measureBoxes[anchorM]);
        }
        return;
      }

      if (isFocus || pageChanged) {
        scrollEl.scrollTop = isFocus ? 0 : Math.max(0, (state.measureBoxes[anchorM]?.y || 0) - 64);
        scrollEl.scrollLeft = 0;
      } else if (place) {
        restorePlace(place);
      }

      if (state.inlineEditor) positionInlinePill();
    }

    // Where a measure's staff lines sit. Its box won't do: that grows and shrinks with the notes.
    function staffSpot(mi) {
      const staves = state.staffBoxes.filter(b => b.measureIndex === mi);
      const b = staves.find(s => s.partIndex === state.selectedPartIndex && s.staff === state.selectedStaff) || staves[0];
      return b ? { partIndex: b.partIndex, staff: b.staff, x: b.noteStartX, y: b.staffTopY } : null;
    }

    // Remembers one measure on screen (the given one if it can be seen), to put it back after a redraw.
    function rememberPlace(mi) {
      const scrollEl = host.querySelector('#sf-score-scroll');
      const { scrollLeft: left, scrollTop: top, clientWidth: w, clientHeight: h } = scrollEl;
      const b = state.measureBoxes[mi];
      const seen = b && b.x < left + w && b.x + b.w > left && b.y < top + h && b.y + b.h > top;
      const held = seen ? mi : (firstVisibleMeasure() ?? mi);
      return { left, top, mi: held, spot: staffSpot(held) };
    }

    function restorePlace({ left, top, mi, spot }) {
      const scrollEl = host.querySelector('#sf-score-scroll');
      const now = spot && state.staffBoxes.find(b => b.measureIndex === mi && b.partIndex === spot.partIndex && b.staff === spot.staff);
      const across = now && state.scoreLayout === 'h' ? now.noteStartX - spot.x : 0;
      const wantTop = top + (now ? Math.round(now.staffTopY - spot.y) : 0);
      scrollEl.scrollLeft = left + Math.round(across);
      scrollEl.scrollTop = wantTop;
      // With no room to scroll in Line by line, a new high note would push the staff down.
      // Move the music by the difference instead, but never so far up that its top is cut off.
      // The full amount is remembered, so undoing the note brings the staff back exactly.
      const short = Math.round(wantTop - scrollEl.scrollTop);
      if (!short || state.scoreLayout !== 'h') return;
      state.staffShift -= short;
      host.querySelector('#sf-osmd').style.marginTop = `${Math.max(-30, state.staffShift)}px`;
      updateMeasureOverlays();
    }

    function rebuildTapMapAndOverlays() {
      if (!state.osmd || !state.model) return;
      state.measureBoxes = [];
      const osmdHost = host.querySelector('#sf-osmd');
      const ML = state.osmd.GraphicSheet?.MeasureList || [];
      const insts = state.osmd.Sheet?.Instruments || [];
      const measures = state.renderedMeasures;
      const tapModel = measures
        ? {
            ...state.model,
            parts: (state.model.parts || []).map(p => ({
              ...p,
              measures: measures.map(mi => p.measures?.[mi])
            }))
          }
        : state.model;
      state.tapMap = sfBuildTapMap(tapModel, ML, insts, osmdHost);
      if (measures && state.tapMap) {
        for (const entry of state.tapMap.entries || []) {
          entry.measureIndex = measures[entry.measureIndex];
        }
        for (const tie of state.tapMap.ties || []) {
          tie.measureIndex = measures[tie.measureIndex];
        }
        if (state.hiddenStaves.size) {   // their rests lie behind another staff, so they must not take its clicks
          const first = [];
          state.model.parts.reduce((n, p, i) => { first[i] = n; return n + Math.max(1, p.staves || 1); }, 0);
          state.tapMap.entries = (state.tapMap.entries || []).filter(rec =>
            !state.hiddenStaves.has(`${rec.measureIndex}:${first[rec.partIndex] + (rec.entry.staff || 1) - 1}`));
        }
        osmdHost?.querySelectorAll('[data-sf-measure]').forEach((el) => {
          el.setAttribute('data-sf-measure', String(measures[Number(el.dataset.sfMeasure)]));
        });
      }
      applyFlaggedNoteClasses();
      applySelectionHighlight();
      updateMeasureOverlays();
    }

    function applyFlaggedNoteClasses() {
      const osmdHost = host.querySelector('#sf-osmd');
      if (!osmdHost || !state.flagReport) return;
      osmdHost.querySelectorAll('.sf-note-flagged').forEach(el => el.classList.remove('sf-note-flagged'));
      const flaggedIds = new Set();
      for (const m of state.flagReport.measures || []) {
        if (m.flagged) for (const id of m.noteIds || []) flaggedIds.add(id);
      }
      for (const id of flaggedIds) {
        const el = osmdHost.querySelector(`[data-sf-note="${CSS.escape(id)}"]`);
        if (el) el.classList.add('sf-note-flagged');
      }
    }

    function applySelectionHighlight() {
      const osmdHost = host.querySelector('#sf-osmd');
      if (!osmdHost) return;
      osmdHost.querySelectorAll('.sf-note-selected, .sf-lyric-selected, .sf-dir-selected, .sf-tie-selected')
        .forEach(el => el.classList.remove('sf-note-selected', 'sf-lyric-selected', 'sf-dir-selected', 'sf-tie-selected'));
      if (state.selectedNoteId) {
        const el = osmdHost.querySelector(`[data-sf-note="${CSS.escape(state.selectedNoteId)}"]`);
        if (el) el.classList.add('sf-note-selected');
      }
      for (const id of state.noteRangeIds || []) {
        const el = osmdHost.querySelector(`[data-sf-note="${CSS.escape(id)}"]`);
        if (el) el.classList.add('sf-note-selected');
      }
      if (state.selectedDirId) {
        const el = osmdHost.querySelector(`[data-sf-dir="${CSS.escape(state.selectedDirId)}"]`);
        if (el) el.classList.add('sf-dir-selected');
      }
      if (state.selectedTieId) {
        const el = osmdHost.querySelector(`[data-sf-tie="${CSS.escape(state.selectedTieId)}"]`);
        if (el) el.classList.add('sf-tie-selected');
      }
      if (state.selectedLyricNoteId) {
        const vSel = String(state.selectedLyricVerse || 1);
        const el = osmdHost.querySelector(`[data-sf-lyric="${CSS.escape(state.selectedLyricNoteId)}"][data-sf-lyric-verse="${CSS.escape(vSel)}"]`)
          || osmdHost.querySelector(`[data-sf-lyric="${CSS.escape(state.selectedLyricNoteId)}"]`);
        if (el) el.classList.add('sf-lyric-selected');
      }
      if (state.selectedHeaderText) {
        osmdHost.querySelectorAll('[data-sf-header]').forEach((el) => {
          if (el.dataset.sfHeaderText === state.selectedHeaderText) el.classList.add('sf-header-selected');
        });
      }
      if (!state.selectedClef) {
        osmdHost.querySelectorAll('.vf-clef.sf-clef-selected').forEach(el => el.classList.remove('sf-clef-selected'));
      }
      // Highlight any uncertain auto-filled or flagged lyrics right on the score.
      osmdHost.querySelectorAll('.sf-lyric-uncertain').forEach(el => {
        el.classList.remove('sf-lyric-uncertain');
        if (el.getAttribute('data-sf-uncertain-tip')) {
          el.removeAttribute('data-sf-uncertain-tip');
        }
      });
      const uncertainPairs = [];
      const confirmedSet = new Set(
        (state.saveGate?.exportLog?.() || [])
          .filter(item => item.status === 'confirmed')
          .map(item => item.measureIndex)
      );
      for (const part of (state.model?.parts || [])) {
        for (let mi = 0; mi < (part.measures || []).length; mi++) {
          if (confirmedSet.has(mi)) continue;
          for (const e of (part.measures[mi].entries || [])) {
            if (!Array.isArray(e.lyrics)) continue;
            for (const lyr of e.lyrics) {
              if (lyr && lyr.uncertain) uncertainPairs.push([e.id, String(lyr.number || '1')]);
            }
          }
        }
      }
      for (const m of (state.flagReport?.measures || [])) {
        if (confirmedSet.has(m.measureIndex)) continue;
        for (const f of (m.findings || [])) {
          if (f.noteId && (f.rule === 'lyric_uncertain_autofill' || f.rule === 'lyric_unknown_word' || f.rule === 'lyric_broken_hyphen')) {
            uncertainPairs.push([f.noteId, String(f.verse || '1')]);
          }
        }
      }
      for (const [nid, v] of uncertainPairs) {
        const el = osmdHost.querySelector(`[data-sf-lyric="${CSS.escape(nid)}"][data-sf-lyric-verse="${CSS.escape(v)}"]`)
          || osmdHost.querySelector(`[data-sf-lyric="${CSS.escape(nid)}"]`);
        if (el) {
          el.classList.add('sf-lyric-uncertain');
          el.setAttribute('data-sf-uncertain-tip', '1');
        }
      }
    }

    function hitTestNoteId(e) {
      const direct = e.target.closest('[data-sf-note]');
      if (direct) return direct.dataset.sfNote;
      const osmdHost = host.querySelector('#sf-osmd');
      if (!osmdHost) return null;
      const nodes = osmdHost.querySelectorAll('[data-sf-note]');
      let bestId = null;
      const reach = Math.max(8, 24 * Math.min(1, pageFit.scale()));
      let bestEdge = reach;
      let bestCenter = Infinity;
      for (const node of nodes) {
        const target = node.classList.contains('vf-notehead') ? node : (node.querySelector('.vf-notehead') || node);
        const r = target.getBoundingClientRect();
        if (!r.width && !r.height) continue;
        const dx = Math.max(r.left - e.clientX, 0, e.clientX - r.right);
        const dy = Math.max(r.top - e.clientY, 0, e.clientY - r.bottom);
        const edgeDist = Math.hypot(dx, dy);
        const centerDist = Math.hypot((r.left + r.right) / 2 - e.clientX, (r.top + r.bottom) / 2 - e.clientY);
        if (edgeDist <= reach && (edgeDist < bestEdge - 0.5 || (Math.abs(edgeDist - bestEdge) <= 0.5 && centerDist < bestCenter))) {
          bestEdge = edgeDist;
          bestCenter = centerDist;
          bestId = node.dataset.sfNote;
        }
      }
      return bestId;
    }

    function clearGhostPreview() {
      state.hoverNote = null;
      const layer = host.querySelector('#sf-ghost-layer');
      if (layer) layer.innerHTML = '';
    }

    function findClefAtPoint(clientX, clientY, targetEl) {
      const direct = targetEl?.closest?.('.vf-clef');
      if (direct) return direct;
      if (targetEl?.closest?.('[data-sf-note]')) return null;
      const osmdHost = host.querySelector('#sf-osmd');
      if (!osmdHost) return null;
      for (const clefEl of osmdHost.querySelectorAll('.vf-clef')) {
        const r = clefEl.getBoundingClientRect();
        if (!r.width && !r.height) continue;
        if (clientX >= r.left - 2 && clientX <= r.right + 2 && clientY >= r.top - 2 && clientY <= r.bottom + 2) {
          return clefEl;
        }
      }
      return null;
    }

    // Where a bar's beats sit on screen, read from every part's notes: they line up down the page.
    function barBeatPoints(mi, sb) {
      const ov = host.querySelector('#sf-ov').getBoundingClientRect();
      const measure = state.model.parts?.[sb.partIndex]?.measures?.[mi], time = measure?.time;
      let barQ = ((time && time.beats) || 4) * 4 / ((time && time.beatType) || 4);
      if (measure?.implicit) {   // a pickup bar is only as long as its music
        const end = Math.max(...state.model.parts.flatMap(p => p.measures[mi]?.entries || []).filter(e => e.kind !== 'backup').map(e => (Number(e.onsetQ) || 0) + (Number(e.durationQ) || 0)));
        if (end > 0) barQ = Math.min(barQ, end);
      }
      const columns = [];
      for (const rec of state.tapMap?.entries || []) {
        if (rec.measureIndex !== mi || rec.entry.kind !== 'note' || rec.entry.isGrace) continue;
        const el = rec.svgEl || noteElement(rec.noteId);
        const r = (el?.querySelector?.('.vf-notehead') || el)?.getBoundingClientRect();
        if (r?.width) columns.push({ q: Number(rec.onsetQ) || 0, x: r.left + r.width / 2 - ov.left });
      }
      return window.SF_LAYOUT.beatPoints(columns, sb.noteStartX + (sb.lineSpacingPx || 10), sb.noteEndX, barQ);
    }

    // The rest or gap in this voice under px, and the beat clicked inside it. null: not over a silence.
    function silenceAt(sb, px, voice, staffEntries, staffGaps, staffVoices) {
      const points = barBeatPoints(sb.measureIndex, sb);
      const barQ = points[points.length - 1].q;
      const time = state.model.parts[sb.partIndex].measures[sb.measureIndex].time;
      const q = window.SF_LAYOUT.beatAtX(points, px, Math.min(4 / ((time && time.beatType) || 4), SF_TYPE_TO_Q[state.inputDuration] || 1));
      const inside = s => q >= (Number(s.onsetQ) || 0) - 0.01 && q < (Number(s.onsetQ) || 0) + s.durationQ - 0.01;
      const gap = staffGaps.find(g => (staffVoices.length < 2 || String(g.voice || '1') === voice) && inside(g));
      const rest = gap ? null : staffEntries.find(e => e.kind === 'rest' && !e.timeModification && String(e.voice || '1') === voice && inside(e));
      const hit = gap || rest;
      if (!hit) return null;
      const from = Number(hit.onsetQ) || 0;
      // Alone on its staff, an empty bar starts on beat 1 wherever it is clicked.
      const wholeBar = hit.durationQ >= barQ - 0.01;
      const alone = wholeBar && !staffEntries.some(e => e.kind === 'note');
      const at = alone ? from : q;
      const x = window.SF_LAYOUT.xAtBeat(points, at);
      // Between a rest's own beat and the next note, a click still inserts, as it does between notes.
      if (rest && at <= from + 0.01 && !wholeBar && Math.abs(px - x) > 14 * Math.min(1, pageFit.scale())) return null;
      return { targetKind: gap ? 'gap' : 'rest', targetEntryId: hit.id, atQ: at, x };
    }

    // The clefs drawn partway through one staff of a bar, left to right.
    function clefsDrawnInBar(sb) {
      const sr = host.querySelector('#sf-score-stage').getBoundingClientRect();
      const sp = sb.lineSpacingPx || 10;
      return [...host.querySelectorAll('.vf-clef')].map((el) => {
        const r = el.getBoundingClientRect();
        return { el, x: (r.left + r.right) / 2 - sr.left, y: (r.top + r.bottom) / 2 - sr.top };
      }).filter(({ x, y }) => x > (sb.noteStartX ?? sb.x) && x < sb.x + sb.w && Math.abs(y - (sb.staffTopY + 2 * sp)) < 4 * sp)
        .sort((a, b) => a.x - b.x);
    }

    // What a drawn clef stands for: a change partway through the bar, one for the bar after (drawn just
    // before its barline), or the clef this bar opens with, whether or not it changes there.
    function clefTargetAt(sb, clefEl) {
      const changes = mi => sfGetMeasureClefChanges(state.model, mi).filter(c => c.partIndex === sb.partIndex && c.staff === sb.staff);
      const here = changes(sb.measureIndex);
      const at = clefsDrawnInBar(sb).findIndex(c => c.el === clefEl);
      const drawn = here.filter(c => c.kind === 'mid').concat(changes(sb.measureIndex + 1).filter(c => c.kind === 'attr'));
      if (at >= 0 && drawn.length) return drawn[Math.min(at, drawn.length - 1)];
      return here.find(c => c.kind === 'attr')
        || { partIndex: sb.partIndex, measureIndex: sb.measureIndex, staff: sb.staff, kind: 'start', label: 'Clef' };
    }

    // The clef in force at a point in the bar: the opening one, or a change printed to its left.
    function clefBeforePoint(sb, clientX) {
      const opening = sfClefAt(state.model, sb) || { sign: sb.clefSign, line: sb.clefLine };
      const changes = (sfGetMeasureClefChanges(state.model, sb.measureIndex) || [])
        .filter(c => c.kind === 'mid' && c.partIndex === sb.partIndex && c.staff === sb.staff);
      const stage = host.querySelector('#sf-score-stage');
      if (!changes.length || !stage) return opening;
      const measure = state.model.parts[sb.partIndex].measures[sb.measureIndex];
      // In an empty bar a new note goes on beat 1, before any change.
      const onStaff = measure.entries.filter(e => (e.kind === 'note' || e.kind === 'rest') && (e.staff || 1) === sb.staff);
      if (onStaff.every(e => e.kind === 'rest' && (e.measureRest || e.isWholeMeasureRest))) return opening;
      const stageLeft = stage.getBoundingClientRect().left;
      const passed = clefsDrawnInBar(sb).filter(c => c.x < clientX - stageLeft).length;
      // A change with nothing after it is drawn at the barline, but the empty beats before that
      // barline are already in the new clef.
      const waiting = sfTrailingClefEntries(measure).some(t => t.entry.id === changes[changes.length - 1].entryId);
      if (waiting) {
        const ends = onStaff
          .map(e => host.querySelector(`#sf-osmd [data-sf-note="${e.id}"]`)?.getBoundingClientRect().right).filter(Boolean);
        if (!ends.length || clientX > Math.max(...ends)) return changes[changes.length - 1];
      }
      return passed ? changes[Math.min(passed, changes.length) - 1] : opening;
    }

    function computeHoverNoteTarget(clientX, clientY, shiftKey, altKey, targetEl) {
      if (findClefAtPoint(clientX, clientY, targetEl)) return null;
      const stage = host.querySelector('#sf-score-stage');
      if (!stage || !state.staffBoxes.length || !state.model) return null;
      const sr = stage.getBoundingClientRect();
      const px = clientX - sr.left;
      const py = clientY - sr.top;
      const small = Math.min(1, pageFit.scale());

      let sb = null;
      let bestD = Infinity;
      for (const cand of state.staffBoxes) {
        const leftBound = (cand.noteStartX ?? cand.x) - 10 * small;
        const rightBound = (cand.noteEndX ?? (cand.x + cand.w)) + 8 * small;
        if (px < leftBound || px > rightBound) continue;
        const sp = cand.lineSpacingPx || 10;
        if (py < cand.staffTopY - 4.5 * sp || py > cand.staffTopY + 8.5 * sp) continue;
        const d = Math.abs(py - (cand.staffTopY + 2 * sp));
        if (d < bestD) { bestD = d; sb = cand; }
      }
      if (!sb) return null;

      const sp = sb.lineSpacingPx || 10;
      const stepsFromTopLine = Math.max(-8, Math.min(16, Math.round((py - sb.staffTopY) / (sp / 2))));
      const snappedY = sb.staffTopY + stepsFromTopLine * (sp / 2);
      const clef = clefBeforePoint(sb, clientX);
      const pitch = typeof sfStaffStepToPitch === 'function'
        ? sfStaffStepToPitch(clef.sign, clef.line, stepsFromTopLine - 7 * (clef.octaveChange || 0), sb.keyFifths, state.inputAccidental)
        : { step: 'B', octave: 4, alter: 0, accidental: null, label: 'B4' };

      const m = state.model.parts?.[sb.partIndex]?.measures?.[sb.measureIndex];
      const staffEntries = (m?.entries || []).filter(en =>
        (en.kind === 'note' || en.kind === 'rest') && !en.isGrace && !en.isChord && (en.staff || 1) === sb.staff
      );
      const staffGaps = visibleMeasureGaps(state.model, sb.measureIndex).filter(g => g.partIndex === sb.partIndex && g.staff === sb.staff);
      const staffVoices = [...new Set([...staffEntries.map(en => String(en.voice || '1')), ...staffGaps.map(g => String(g.voice || '1'))])];
      const voice = (state.activeVoice && staffVoices.includes(state.activeVoice))
        ? state.activeVoice
        : (staffVoices[0] || (sb.staff === 2 ? '5' : '1'));

      const minX = (sb.noteStartX ?? sb.x) + 4 * small;
      const maxX = Math.max(minX + 12 * small, (sb.noteEndX ?? (sb.x + sb.w)) - 6 * small);
      const clampedPx = Math.max(minX, Math.min(maxX, px));

      const base = {
        partIndex: sb.partIndex,
        measureIndex: sb.measureIndex,
        staff: sb.staff,
        voice,
        space: sp,
        staffTopY: sb.staffTopY,
        stepsFromTopLine,
        snappedY,
        pitch,
        x: clampedPx,
        targetKind: 'append',
        targetEntryId: null,
        insertBeforeId: null,
        guideX: null
      };

      const ov = host.querySelector('#sf-ov');
      if (ov) {
        const or = ov.getBoundingClientRect();
        const matchingGaps = [];
        for (const g of staffGaps) {
          if (String(g.voice || '1') !== voice && staffVoices.length > 1) continue;
          const gEl = ov.querySelector(`[data-sf-gap="${CSS.escape(g.id)}"]`);
          if (!gEl) continue;
          const gr = gEl.getBoundingClientRect();
          const gx = gr.left - or.left;
          matchingGaps.push({ g, gx, gw: gr.width });
        }
        const silence = silenceAt(sb, px, voice, staffEntries, staffGaps, staffVoices);
        if (silence) return { ...base, ...silence };
        for (const { g, gx, gw } of matchingGaps) {
          if (px >= gx - 4 && px <= gx + gw + 4) {
            return { ...base, targetKind: 'gap', targetEntryId: g.id, x: gx + gw / 2 };
          }
        }
        // If this voice has no notes/rests yet in the bar and has a single gap, clicking
        // anywhere in the bar should fill that gap from beat 1 rather than appending after it.
        if (!staffEntries.some(en => String(en.voice || '1') === voice) && matchingGaps.length === 1) {
          const only = matchingGaps[0];
          return { ...base, targetKind: 'gap', targetEntryId: only.g.id, x: only.gx + only.gw / 2 };
        }
      }

      const osmdHost = host.querySelector('#sf-osmd');
      const voiceRecs = [];
      if (osmdHost && state.tapMap) {
        for (const rec of state.tapMap.entries || []) {
          if (rec.partIndex !== sb.partIndex || rec.measureIndex !== sb.measureIndex) continue;
          if ((rec.entry.staff || 1) !== sb.staff || String(rec.voice || '1') !== voice) continue;
          if (rec.entry.isChord) continue;
          const el = rec.svgEl || osmdHost.querySelector(`[data-sf-note="${CSS.escape(rec.noteId)}"]`);
          if (!el) continue;
          const nh = el.classList?.contains('vf-notehead') ? el : (el.querySelector?.('.vf-notehead') || el);
          const r = nh.getBoundingClientRect();
          if (!r.width && !r.height) continue;
          voiceRecs.push({ rec, cx: (r.left + r.right) / 2 - sr.left });
        }
      }
      voiceRecs.sort((a, b) => a.cx - b.cx);

      for (const item of voiceRecs) {
        const thresh = (item.rec.isRest ? 14 : 13) * small;
        if (Math.abs(px - item.cx) <= thresh) {
          let targetKind = item.rec.isRest ? 'rest' : 'replace';
          if (!item.rec.isRest) {
            if (shiftKey) {
              targetKind = 'chord';
            } else if (!altKey && typeof sfCollectChordGroup === 'function') {
              const found = sfFindEntry(state.model, item.rec.noteId);
              if (found && found.measure) {
                const grp = sfCollectChordGroup(found.measure, found.entryIndex);
                const matchesExisting = grp.some(g =>
                  g.step === pitch.step && g.octave === pitch.octave && (Number(g.alter) || 0) === (Number(pitch.alter) || 0)
                );
                if (!matchesExisting) targetKind = 'chord';
              }
            }
          }
          return {
            ...base,
            targetKind,
            targetEntryId: item.rec.noteId,
            x: item.cx
          };
        }
      }
      const nextRec = voiceRecs.find(item => px < item.cx - 11 * small);
      if (nextRec) {
        return {
          ...base,
          targetKind: 'insert',
          insertBeforeId: nextRec.rec.noteId,
          x: clampedPx,
          guideX: clampedPx
        };
      }
      return base;
    }

    function renderGhostPreview(target) {
      const layer = host.querySelector('#sf-ghost-layer');
      if (!layer) return;
      if (!target) { layer.innerHTML = ''; return; }

      const sp = target.space || 10;
      const step = target.stepsFromTopLine;
      const dur = state.inputDuration || 'quarter';
      const dotted = !!state.inputDotted;
      const acc = state.inputAccidental;
      const cx = 30;
      const cy = 44;
      const stemUp = step > 4;
      const glyphFn = globalThis.WS && typeof globalThis.WS.glyph === 'function' ? globalThis.WS.glyph : null;
      const glyphW = globalThis.WS && globalThis.WS.GLYPH_W ? globalThis.WS.GLYPH_W : {};

      const parts = [];
      const ledgers = [];
      if (step <= -2) {
        for (let s = -2; s >= step - (Math.abs(step) % 2); s -= 2) ledgers.push(s);
      } else if (step >= 10) {
        for (let s = 10; s <= step + (step % 2); s += 2) ledgers.push(s);
      }
      for (const ls of ledgers) {
        const ly = cy + (ls - step) * (sp / 2);
        parts.push(`<line x1="${(cx - sp * 1.05).toFixed(1)}" y1="${ly.toFixed(1)}" x2="${(cx + sp * 1.05).toFixed(1)}" y2="${ly.toFixed(1)}" stroke="currentColor" stroke-width="1.3"/>`);
      }

      const nhName = dur === 'whole' ? 'noteheadWhole' : (dur === 'half' ? 'noteheadHalf' : 'noteheadBlack');
      const nhW = (glyphW[nhName] || (dur === 'whole' ? 1.65 : 1.2)) * sp;
      if (glyphFn) {
        parts.push(glyphFn(nhName, cx - nhW / 2, cy, sp));
      } else {
        parts.push(`<ellipse cx="${cx}" cy="${cy}" rx="${(nhW / 2).toFixed(1)}" ry="${(sp * 0.46).toFixed(1)}" fill="${dur === 'whole' || dur === 'half' ? 'none' : 'currentColor'}" stroke="currentColor" stroke-width="1.6" transform="rotate(-14 ${cx} ${cy})"/>`);
      }

      if (dur !== 'whole') {
        const stemLen = sp * 3.5;
        const sx = stemUp ? (cx + nhW * 0.45) : (cx - nhW * 0.45);
        const sy2 = stemUp ? (cy - stemLen) : (cy + stemLen);
        parts.push(`<line x1="${sx.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${sx.toFixed(1)}" y2="${sy2.toFixed(1)}" stroke="currentColor" stroke-width="1.5"/>`);
        if (dur === 'eighth' || dur === '16th') {
          const flName = dur === '16th' ? 'flag16thUp' : 'flag8thUp';
          if (glyphFn) {
            if (stemUp) parts.push(glyphFn(flName, sx, sy2, sp));
            else parts.push(`<g transform="translate(${sx.toFixed(1)},${sy2.toFixed(1)}) scale(1,-1) translate(${(-sx).toFixed(1)},${(-sy2).toFixed(1)})">${glyphFn(flName, sx, sy2, sp)}</g>`);
          }
        }
      }
      if (dotted) {
        const dy = Math.abs(step) % 2 === 0 ? -sp * 0.45 : 0;
        parts.push(`<circle cx="${(cx + nhW * 0.78).toFixed(1)}" cy="${(cy + dy).toFixed(1)}" r="${Math.max(1.8, sp * 0.19).toFixed(1)}" fill="currentColor"/>`);
      }
      if (acc) {
        if (acc === 'sharp' && glyphFn) parts.push(glyphFn('accidentalSharp', cx - nhW * 0.5 - sp * 1.1, cy, sp));
        else if (acc === 'flat' && glyphFn) parts.push(glyphFn('accidentalFlat', cx - nhW * 0.5 - sp * 1.0, cy, sp));
        else {
          const code = acc === 'sharp' ? 0xe262 : (acc === 'flat' ? 0xe260 : 0xe261);
          parts.push(`<text x="${(cx - nhW * 0.5 - sp * 0.65).toFixed(1)}" y="${(cy + sp * 0.05).toFixed(1)}" text-anchor="middle" dominant-baseline="central" fill="currentColor" font-family="Rehearsal Symbols" font-size="${(sp * 2.5).toFixed(1)}">${String.fromCodePoint(code)}</text>`);
        }
      }

      const actionLabel = target.targetKind === 'chord'
        ? `Stack ${target.pitch.label}`
        : target.targetKind === 'gap'
          ? `Fill gap · ${target.pitch.label}`
          : target.targetKind === 'insert'
            ? `Insert ${target.pitch.label}`
            : `${target.pitch.label} · V${target.voice}`;
      const guideHtml = target.guideX != null
        ? `<div class="sf-ghost-guide" style="left:${target.guideX.toFixed(1)}px;top:${(target.staffTopY - sp * 0.5).toFixed(1)}px;height:${(sp * 5).toFixed(1)}px"></div>`
        : '';
      layer.innerHTML = `${guideHtml}<svg class="sf-ghost-svg" width="68" height="88" viewBox="0 0 68 88" style="left:${(target.x - cx).toFixed(1)}px;top:${(target.snappedY - cy).toFixed(1)}px">${parts.join('')}</svg><span class="sf-ghost-tag" style="left:${(target.x + 14).toFixed(1)}px;top:${(target.snappedY - 26).toFixed(1)}px">${hEsc(actionLabel)}</span>`;
    }

    function placeHoverNote(clientX, clientY, shiftKey, altKey, targetEl) {
      const target = computeHoverNoteTarget(clientX, clientY, shiftKey, altKey, targetEl);
      if (!target || !state.model) return;
      const working = sfCloneModel(state.model);
      const dur = state.inputDuration || 'quarter';
      const dots = state.inputDotted ? 1 : 0;
      const acc = state.inputAccidental;
      const before = state.editMode === 'entry'
        ? sfMeasureVoiceSum(working, target.partIndex, target.measureIndex, target.staff, target.voice)
        : null;
      let res;
      if (target.targetKind === 'insert' && target.insertBeforeId && typeof sfInsertBefore === 'function') {
        res = sfInsertBefore(working, target.insertBeforeId, 'note', {
          type: dur, dots, step: target.pitch.step, octave: target.pitch.octave, alter: target.pitch.alter, accidental: acc ?? undefined
        });
      } else {
        res = sfPlaceNoteAt(working, {
          partIndex: target.partIndex,
          measureIndex: target.measureIndex,
          staff: target.staff,
          voice: target.voice,
          targetEntryId: target.targetEntryId || undefined,
          atQ: target.atQ,
          addChord: target.targetKind === 'chord',
          editMode: state.editMode,
          step: target.pitch.step,
          octave: target.pitch.octave,
          alter: target.pitch.alter,
          accidental: acc ?? undefined,
          type: dur,
          dots
        });
      }
      if (!res?.ok) showToast('A note can\u2019t start there. Try the beat before or after.');
      if (!res?.ok || !res.changed || !res.entry) return;
      if (state.editMode === 'entry' && target.targetKind !== 'chord' && before && !sfFitScoreEntry(working, res.entry, before, true)) {
        showToast('This note does not fit in the voice. Choose a shorter duration or switch to Freeform Repair.');
        return;
      }
      state.activeMeasure = target.measureIndex;
      state.selectedPartIndex = target.partIndex;
      state.selectedStaff = target.staff;
      state.activeVoice = target.voice;
      state.selectedGapId = null;
      state.selectedStaves = [{ partIndex: target.partIndex, staff: target.staff }];
      clearGhostPreview();
      commitModelChange(target.targetKind === 'chord' ? 'Stack chord note' : 'Place note', working, target.measureIndex, res.entry.id, true);
    }

    function fillGapById(gapId) {
      if (!gapId || !state.model || typeof sfFillGapWithRests !== 'function') return;
      const gap = findGapById(state.model, gapId);
      if (!gap) return;
      const working = sfCloneModel(state.model);
      const res = sfFillGapWithRests(working, gapId);
      if (!res?.ok || !res.changed) return;
      state.selectedGapId = null;
      state.activeMeasure = gap.measureIndex;
      state.activeVoice = gap.voice;
      commitModelChange('Fill gap with rest', working, gap.measureIndex, res.entry?.id || null, false);
    }

    function removeGapById(gapId) {
      if (!gapId || !state.model || typeof sfRemoveGap !== 'function') return;
      const gap = findGapById(state.model, gapId);
      if (!gap) return;
      const working = sfCloneModel(state.model);
      let res = sfRemoveGap(working, gapId);
      if (res?.needsConfirmShift) {
        if (!confirm(`Removing this gap will pull later notes in Voice ${gap.voice} earlier and change when they play.\n\nUse "Fill rest" to keep the timing, or click OK to shift later notes earlier anyway.`)) {
          return;
        }
        res = sfRemoveGap(working, gapId, { forceShift: true });
      }
      if (!res?.ok || !res.changed) return;
      state.selectedGapId = null;
      state.activeMeasure = gap.measureIndex;
      commitModelChange('Remove hidden gap', working, gap.measureIndex, null, false);
    }

    // A gap sits over its own beats. If another voice has notes there, it becomes a small tag
    // under them (or above, if there are words underneath), so it never hides or blocks the music.
    function gapMarkerBox(gap, sb, small) {
      const points = barBeatPoints(gap.measureIndex, sb);
      const sp = sb.lineSpacingPx || 10, endQ = gap.onsetQ + gap.durationQ;
      const from = window.SF_LAYOUT.xAtBeat(points, gap.onsetQ) - sp;
      const to = endQ >= points[points.length - 1].q - 0.01 ? sb.noteEndX - 2 : window.SF_LAYOUT.xAtBeat(points, endQ) - sp * 1.2;
      const gw = Math.max(28 * small, to - from);
      const gx = Math.min(from, sb.x + sb.w - gw);
      const ov = host.querySelector('#sf-ov').getBoundingClientRect();
      const across = r => r.right - ov.left > gx && r.left - ov.left < gx + gw;
      const notes = (state.tapMap?.entries || [])
        .filter(r => r.partIndex === gap.partIndex && r.measureIndex === gap.measureIndex && (r.entry.staff || 1) === gap.staff)
        .map(r => (r.svgEl || noteElement(r.noteId))?.getBoundingClientRect())
        .filter(r => r && across(r));
      if (!notes.length) return { gx, gw, gy: sb.staffTopY - 2, gh: Math.max(30 * small, sp * 4 + 4), isTag: false };
      const gh = Math.max(11, sp * 1.4);
      const below = Math.max(sb.staffTopY + 4 * sp, ...notes.map(r => r.bottom - ov.top)) + 3;
      const words = [...host.querySelectorAll('#sf-osmd [data-sf-lyric]')].some(el => {
        const r = el.getBoundingClientRect();
        return across(r) && r.top - ov.top < below + gh && r.bottom - ov.top > below;
      });
      const above = Math.min(sb.staffTopY, ...notes.map(r => r.top - ov.top)) - gh - 3;
      return { gx, gw, gy: words ? above : below, gh, isTag: true };
    }

    function updateMeasureOverlays() {
      const ov = host.querySelector('#sf-ov');
      const osmdHost = host.querySelector('#sf-osmd');
      if (!ov || !osmdHost || !state.osmd) return;

      const svg = osmdHost.querySelector('svg');
      if (!svg) { ov.innerHTML = ''; return; }
      const sr = svg.getBoundingClientRect();
      const or = ov.getBoundingClientRect();
      const bx = sr.left - or.left;
      const by = sr.top - or.top;
      const vb = svg.viewBox?.baseVal;
      const sx = vb && vb.width > 0 ? sr.width / vb.width : 1;
      const sy = vb && vb.height > 0 ? sr.height / vb.height : 1;
      const U = 10 * (sx || 1);
      const paged = isPagedReview();
      const small = Math.min(1, pageFit.scale());   // sizes below were chosen for full-size notes
      const ML = state.osmd.GraphicSheet?.MeasureList || [];
      const flagByM = new Map((state.flagReport?.measures || []).map(m => [m.measureIndex, m]));

      const svgInkBoxes = [];
      for (const node of svg.querySelectorAll('text, path, rect, line')) {
        if (node.closest('[data-sf-note], .vf-stavenote')) continue;
        const r = node.getBoundingClientRect();
        if (r.width <= 0 && r.height <= 0) continue;
        svgInkBoxes.push({
          left: r.left - or.left,
          right: r.right - or.left,
          top: r.top - or.top,
          bottom: r.bottom - or.top
        });
      }

      let html = '';
      state.staffBoxes = [];
      state.partBoxes = {};
      state.staffMeasureBoxes = {};
      ML.forEach((staffs, renderMi) => {
        const mi = state.renderedMeasures?.[renderMi] ?? renderMi;
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, pillTop = 1e9;
        let staffIdxInMeasure = 0;
        for (let partIdx = 0; partIdx < (state.model?.parts?.length || 0); partIdx++) {
          const part = state.model.parts[partIdx];
          const numStaves = Math.max(1, part.staves || 1);
          const mModel = part.measures?.[mi];
          let px0 = 1e9, py0 = 1e9, px1 = -1e9, py1 = -1e9;
          for (let s = 1; s <= numStaves; s++) {
            const hidden = state.hiddenStaves.has(`${mi}:${staffIdxInMeasure}`);
            const gm = staffs?.[staffIdxInMeasure++];
            const ps = hidden ? null : gm?.PositionAndShape;
            if (!ps) continue;
            const ax = ps.AbsolutePosition.x, ay = ps.AbsolutePosition.y;
            const bl = ps.BorderLeft ?? 0, br = ps.BorderRight ?? ps.Size.width;
            const bt = ps.BorderTop ?? 0, bb = ps.BorderBottom ?? ps.Size.height;
            px0 = Math.min(px0, ax + bl);
            px1 = Math.max(px1, ax + br);
            py0 = Math.min(py0, ay + Math.min(bt, -1));
            py1 = Math.max(py1, ay + Math.max(bb, 5));
            const clefObj = mModel?.clefs?.find(c => (c.number || c.staff || 1) === s) || mModel?.clefs?.[0];
            const clefSign = clefObj?.sign || (s === 2 && numStaves > 1 ? 'F' : 'G');
            const vfStave = typeof gm.getVFStave === 'function' ? gm.getVFStave() : gm.stave;
            const staffTopY = vfStave && typeof vfStave.getYForLine === 'function'
              ? by + vfStave.getYForLine(0) * sy
              : by + ay * U;
            const lineSpacingPx = vfStave && typeof vfStave.getSpacingBetweenLines === 'function'
              ? vfStave.getSpacingBetweenLines() * sy
              : U;
            const noteStartX = vfStave && typeof vfStave.getNoteStartX === 'function'
              ? bx + vfStave.getNoteStartX() * sx
              : bx + (ax + bl) * U;
            const noteEndX = vfStave && typeof vfStave.getNoteEndX === 'function'
              ? bx + vfStave.getNoteEndX() * sx
              : bx + (ax + br) * U;
            const sBox = {
              x: bx + (ax + bl) * U,
              y: by + (ay + Math.min(bt, -1)) * U,
              w: Math.max(24 * small, (br - bl) * U),
              h: Math.max(36 * small, (Math.max(bb, 5) - Math.min(bt, -1)) * U),
              staffTopY,
              lineSpacingPx,
              svgScaleY: sy || 1,
              noteStartX,
              noteEndX,
              clefSign
            };
            state.staffMeasureBoxes[`${partIdx}:${s}:${mi}`] = sBox;
            state.staffBoxes.push({
              partIndex: partIdx,
              measureIndex: mi,
              staff: s,
              x: sBox.x,
              w: sBox.w,
              staffTopY,
              lineSpacingPx,
              svgScaleY: sy || 1,
              noteStartX,
              noteEndX,
              clefSign,
              clefLine: clefObj?.line || (s === 2 && numStaves > 1 ? 4 : 2),
              keyFifths: mModel?.key?.fifths || 0
            });
          }
          if (px1 > px0) {
            state.partBoxes[`${partIdx}:${mi}`] = {
              x: bx + px0 * U,
              y: by + py0 * U,
              w: Math.max(24 * small, (px1 - px0) * U),
              h: Math.max(36 * small, (py1 - py0) * U)
            };
          }
        }
        for (const [i, gm] of (staffs || []).entries()) {
          const ps = gm?.PositionAndShape;
          if (!ps || state.hiddenStaves.has(`${mi}:${i}`)) continue;
          const ax = ps.AbsolutePosition.x, ay = ps.AbsolutePosition.y;
          const bl = ps.BorderLeft ?? 0, br = ps.BorderRight ?? ps.Size.width;
          const bt = ps.BorderTop ?? 0, bb = ps.BorderBottom ?? ps.Size.height;
          x0 = Math.min(x0, ax + bl);
          x1 = Math.max(x1, ax + br);
          y0 = Math.min(y0, ay + Math.min(bt, -1));
          y1 = Math.max(y1, ay + Math.max(bb, 5));
          pillTop = Math.min(pillTop, ay + Math.min(bt, -1.6));
          const slPs = gm.ParentStaffLine?.PositionAndShape;
          if (slPs) pillTop = Math.min(pillTop, slPs.AbsolutePosition.y + (slPs.BorderTop ?? -2.5));
          const sysPs = gm.ParentMusicSystem?.PositionAndShape;
          if (sysPs) pillTop = Math.min(pillTop, sysPs.AbsolutePosition.y + (sysPs.BorderTop ?? -2.5));
        }
        if (x1 <= x0) return;

        const left = bx + x0 * U;
        const top = by + y0 * U;
        const width = Math.max(24 * small, (x1 - x0) * U);
        const height = Math.max(36 * small, (y1 - y0) * U);
        state.measureBoxes[mi] = { x: left, y: top, w: width, h: height };

        let highestInkY = Math.min(top, by + pillTop * U);
        for (const ib of svgInkBoxes) {
          if (ib.right < left - 4 || ib.left > left + width + 4) continue;
          const reach = paged ? 40 * small : 64;
          if (ib.bottom >= top - reach && ib.top <= top + 6 && ib.top >= top - reach) {
            highestInkY = Math.min(highestInkY, ib.top);
          }
        }

        const fm = flagByM.get(mi);
        const gate = state.saveGate?.getMeasureState(mi);
        const isResolved = fm?.flagged && gate && (gate.status === 'confirmed' || gate.status === 'fixed');
        const clsList = ['sf-m-wash'];
        if (fm?.flagged) {
          if (isResolved) clsList.push('resolved');
          else clsList.push(fm.level === 'high' ? 'high' : 'med');
        }
        if (state.playingMeasure === mi) clsList.push('sf-m-playing');

        html += `<div class="${clsList.join(' ')}" data-sf-m="${mi}" style="left:${left.toFixed(1)}px;top:${top.toFixed(1)}px;width:${width.toFixed(1)}px;height:${height.toFixed(1)}px"></div>`;

        const selStaves = state.selectedStaves && state.selectedStaves.length
          ? state.selectedStaves
          : [{ partIndex: state.selectedPartIndex || 0, staff: state.selectedStaff || 1 }];
        const isActiveM = state.activeMeasure === mi;
        const isRangeM = state.copyRange && mi >= state.copyRange.start && mi <= state.copyRange.end;
        if (isActiveM || isRangeM) {
          for (const s of selStaves) {
            const sb = state.staffMeasureBoxes[`${s.partIndex}:${s.staff}:${mi}`]
              || state.partBoxes[`${s.partIndex}:${mi}`]
              || { x: left, y: top, w: width, h: height };
            const pCls = ['sf-m-wash'];
            if (isRangeM) pCls.push('sf-m-range');
            if (isActiveM) pCls.push('active');
            html += `<div class="${pCls.join(' ')}" style="left:${sb.x.toFixed(1)}px;top:${sb.y.toFixed(1)}px;width:${sb.w.toFixed(1)}px;height:${sb.h.toFixed(1)}px"></div>`;
          }
        }

        let badgeHtml = '';
        if (fm?.flagged) {
          const confPct = Math.round((fm.confidence ?? 0.5) * 100);
          const count = fm.findings?.filter(f => !f.advisory).length || 1;
          const bCls = isResolved ? 'resolved' : (fm.level === 'high' ? 'high' : 'med');
          const full = isResolved ? '✓ Checked' : `⚑ ${count} (${confPct}%)`;
          const txt = paged ? full[0] : full;
          badgeHtml = `<button type="button" class="sf-m-badge ${bCls}" data-sf-badge="${mi}" title="Measure ${mi + 1}: ${isResolved ? 'checked' : `${count} thing${count === 1 ? '' : 's'} to check`}" aria-label="Flag details for measure ${mi + 1}">${txt}</button>`;
        }

        let roadmapHtml = '';
        if (typeof sfGetMeasureRoadmap === 'function' && state.model) {
          const rm = sfGetMeasureRoadmap(state.model, mi);
          const chips = [];
          if (rm.fwd) chips.push({ type: 'repeat-fwd', val: 'fwd', label: '|:' });
          if ((rm.back || 0) >= 2) chips.push({ type: 'repeat-back', val: String(rm.back), label: `:| ${rm.back}×` });
          if (rm.ending) chips.push({ type: 'ending', val: rm.ending, label: `${rm.ending}.` });
          for (const mk of rm.marks || []) {
            chips.push({ type: 'mark', val: mk.kind, label: mk.label || mk.kind });
          }
          if (chips.length) {
            roadmapHtml = chips.map(ch => {
              const isSel = state.selectedRoadmap
                && state.selectedRoadmap.measureIndex === mi
                && state.selectedRoadmap.type === ch.type
                && state.selectedRoadmap.val === ch.val;
              const title = state.mode === 'erase'
                ? `Click to erase ${ch.label} from m. ${mi + 1}`
                : `Select ${ch.label} (press Delete/Backspace to remove)`;
              return `<button type="button" class="sf-roadmap-chip ${isSel ? 'selected' : ''}" data-sf-roadmap-mi="${mi}" data-sf-roadmap-type="${hEsc(ch.type)}" data-sf-roadmap-val="${hEsc(ch.val)}" data-sf-roadmap-lbl="${hEsc(ch.label)}" title="${hEsc(title)}">${hEsc(ch.label)}</button>`;
            }).join('');
          }
        }

        let clefHtml = '';
        if (typeof sfGetMeasureClefChanges === 'function' && state.model) {
          const clefChanges = sfGetMeasureClefChanges(state.model, mi) || [];
          if (clefChanges.length) {
            clefHtml = clefChanges.map(cc => {
              const isSel = sameClefTarget(state.selectedClef, cc);
              const lbl = cc.label || `${cc.sign || ''} clef`;
              const title = state.mode === 'erase'
                ? `Click to erase ${lbl} from m. ${mi + 1}`
                : `Select ${lbl} (press Delete/Backspace to remove)`;
              return `<button type="button" class="sf-roadmap-chip sf-clef-chip ${isSel ? 'selected' : ''}" data-sf-clef-pi="${cc.partIndex}" data-sf-clef-mi="${cc.measureIndex}" data-sf-clef-staff="${cc.staff || 1}" data-sf-clef-kind="${hEsc(cc.kind)}" data-sf-clef-entry="${hEsc(cc.entryId || '')}" data-sf-clef-label="${hEsc(lbl)}" title="${hEsc(title)}">${hEsc(lbl)}</button>`;
            }).join('');
          }
        }

        const isPlaying = sfCtl.playing && state.playingMeasure === mi;
        const barTop = paged ? Math.max(0, highestInkY - 17) : Math.max(4, highestInkY - 26);
        html += `<div class="sf-m-bar ${isActiveM || state.playingMeasure === mi ? 'is-current' : ''}" data-sf-bar="${mi}" style="left:${left.toFixed(1)}px;top:${barTop.toFixed(1)}px">
          <button type="button" class="sf-m-play ${isPlaying ? 'playing' : ''}" data-sf-play="${mi}" title="Play measure ${mi + 1}. Shift-click to select a range.">${isPlaying ? '■' : '▶'} ${mi + 1}</button>
          ${roadmapHtml}
          ${clefHtml}
          ${badgeHtml}
        </div>`;

        const gaps = visibleMeasureGaps(state.model, mi);
        for (const gap of gaps) {
          const sb = state.staffMeasureBoxes[`${gap.partIndex}:${gap.staff}:${mi}`];
          if (!sb) continue;
          const { gx, gw, gy, gh, isTag } = gapMarkerBox(gap, { partIndex: gap.partIndex, ...sb }, small);
          const isSel = state.selectedGapId === gap.id;
          const gLbl = gw >= 78
            ? `Gap · ${gap.durationBeats} beat${gap.durationBeats === 1 ? '' : 's'}`
            : (gw >= 44 ? `Gap ${gap.durationBeats}b` : (gw >= 28 ? 'Gap' : '?'));
          const gTitle = state.mode === 'erase'
            ? `Click to remove hidden ${gap.durationBeats}-beat gap`
            : `Hidden gap in Voice ${gap.voice} at beat ${gap.beatNumber} (${gap.durationBeats} beat${gap.durationBeats === 1 ? '' : 's'}). Click to select, Fill rest, or Remove.`;
          html += `<button type="button" class="sf-gap-marker ${isTag ? 'is-tag' : ''} ${isSel ? 'selected' : ''}" data-sf-gap="${hEsc(gap.id)}" style="left:${gx.toFixed(1)}px;top:${gy.toFixed(1)}px;width:${gw.toFixed(1)}px;height:${gh.toFixed(1)}px" title="${hEsc(gTitle)}" aria-label="${hEsc(gTitle)}"><span>${hEsc(gLbl)}</span></button>`;
        }
      });

      ov.innerHTML = html;
      ov.querySelectorAll('[data-sf-gap]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (state.mode === 'input') return;
          e.stopPropagation();
          const gapId = btn.dataset.sfGap;
          if (state.mode === 'erase') {
            removeGapById(gapId);
            return;
          }
          const gap = findGapById(state.model, gapId);
          if (!gap) return;
          closeInlineEditor();
          clearSelection();
          state.selectedGapId = gapId;
          state.activeMeasure = gap.measureIndex;
          state.selectedPartIndex = gap.partIndex;
          state.selectedStaff = gap.staff;
          state.activeVoice = gap.voice;
          state.selectedStaves = [{ partIndex: gap.partIndex, staff: gap.staff }];
          renderEditBar();
          updateMeasureOverlays();
          syncOriginalToMeasure(gap.measureIndex);
        });
      });
      ov.querySelectorAll('[data-sf-play]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const mi = Number(btn.dataset.sfPlay);
          if (e.shiftKey) {
            focusMeasure(mi, false, true);
            return;
          }
          if ((state.model?.parts?.length || 1) > 1) {
            state.selectedParts = Array.from({ length: state.model.parts.length }, (_, i) => i);
          }
          playSingleMeasure(mi);
        });
      });
      ov.querySelectorAll('[data-sf-roadmap-mi]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const target = {
            measureIndex: Number(btn.dataset.sfRoadmapMi),
            type: btn.dataset.sfRoadmapType,
            val: btn.dataset.sfRoadmapVal,
            label: btn.dataset.sfRoadmapLbl || btn.textContent.trim()
          };
          if (state.mode === 'erase') {
            eraseRoadmapTarget(target);
            return;
          }
          clearSelection();
          state.activeMeasure = target.measureIndex;
          state.selectedRoadmap = target;
          renderEditBar();
          updateMeasureOverlays();
        });
      });
      ov.querySelectorAll('[data-sf-clef-mi]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const target = {
            partIndex: Number(btn.dataset.sfClefPi),
            measureIndex: Number(btn.dataset.sfClefMi),
            staff: Number(btn.dataset.sfClefStaff) || 1,
            kind: btn.dataset.sfClefKind,
            entryId: btn.dataset.sfClefEntry || undefined,
            label: btn.dataset.sfClefLabel || btn.textContent.trim()
          };
          if (state.mode === 'erase') {
            eraseClefTarget(target);
            return;
          }
          clearSelection();
          state.activeMeasure = target.measureIndex;
          state.selectedClef = target;
          renderEditBar();
          updateMeasureOverlays();
          toggleClefPopover(ov.querySelector('.sf-clef-chip.selected') || btn);
        });
      });
      ov.querySelectorAll('[data-sf-badge]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const mi = Number(btn.dataset.sfBadge);
          focusMeasure(mi, false, e.shiftKey, false);
          if (e.shiftKey) return;
          openFlagPanel(mi, true);
          host.querySelector('#sf-flag-strip button')?.focus({ preventScroll: true });
        });
      });
    }

    const pageOfBar = mi => state.pdfMeasureBoxes?.[mi]?.page;

    function syncOriginalToMeasure(measureIndex, renderPage = true) {
      if (state.fileKind !== 'pdf' || !state.pdfDoc) return;
      const box = state.pdfMeasureBoxes?.[measureIndex];
      state.spotlightMeasure = measureIndex;
      if (box?.page >= 1 && box.page <= state.pdfTotalPages && state.pdfPage !== box.page) {
        state.pdfPage = box.page;
        const view = host.querySelector('#sf-orig-view');
        if (view) view.scrollTop = 0;
        renderOriginalPane();
        if (renderPage && isPagedReview()) renderOsmdScore(false, measureIndex);
      } else {
        paintOriginalSpotlight();
      }
    }

    function paintOriginalSpotlight() {
      const view = host.querySelector('#sf-orig-view');
      const sp = view?.querySelector('#sf-orig-spotlight');
      if (!sp) return;
      const canvas = view.querySelector('#sf-orig-canvas');
      if (canvas?.dataset.cropped === '1') { sp.hidden = true; return; }
      const box = state.pdfMeasureBoxes?.[state.spotlightMeasure];
      const page = Number(canvas?.dataset.pdfPage);
      sp.hidden = !box || box.page !== page || !Number.isFinite(box.x);
      if (sp.hidden) return;
      sp.style.left = `${(box.x * 100).toFixed(3)}%`;
      sp.style.top = `${(box.y * 100).toFixed(3)}%`;
      sp.style.width = `${(box.w * 100).toFixed(3)}%`;
      sp.style.height = `${(box.h * 100).toFixed(3)}%`;
      if (isPagedReview()) return;   // the scan follows the score's scrolling there
      const rect = sp.getBoundingClientRect();
      const viewport = view.getBoundingClientRect();
      const left = rect.left < viewport.left || rect.right > viewport.right ? rect.left - viewport.left : 0;
      const top = rect.top < viewport.top || rect.bottom > viewport.bottom ? rect.top - viewport.top - 14 : 0;
      if (left || top) view.scrollBy({ left, top });
    }

    function focusMeasure(mi, selectAllParts = false, extendRange = false, scroll = true) {
      const prevMi = state.activeMeasure;
      if (prevMi !== mi) state.dismissedFlagMeasure = -1;
      state.activeMeasure = mi;
      sfCtl.startAt = mi;
      updateCopyRange(state.selectedPartIndex || 0, state.selectedStaff || 1, mi, extendRange);
      closeInlineEditor();
      clearSelection();
      if (extendRange) {
        state.barsPicked = true;
        renderEditBar();
      }
      if (selectAllParts && (state.model?.parts?.length || 1) > 1) {
        state.selectedParts = Array.from({ length: state.model.parts.length }, (_, i) => i);
      }
      if (state.saveGate) state.saveGate.visitMeasure(mi);
      if (mi !== prevMi) clearFixPreview();
      updateTopBarState();
      renderFlagStrip();
      if (state.layout === 'focus') {
        state.spotlightMeasure = mi;
        const box = state.pdfMeasureBoxes?.[mi];
        if (box?.page >= 1 && box.page <= state.pdfTotalPages) state.pdfPage = box.page;
        if (mi !== prevMi) {
          state.origCropCacheKey = '';
          renderOriginalPane();
          renderOsmdScore(false);
        } else {
          updateMeasureOverlays();
        }
        return;
      }
      updateMeasureOverlays();
      syncOriginalToMeasure(mi);

      if (scroll) scrollScoreToMeasure(mi, 'smooth');
    }

    function scrollScoreToMeasure(mi, behavior) {
      if (isPagedReview()) {
        if (state.renderedPdfPage === state.pdfPage) pageFit.reveal(state.measureBoxes[mi]);
        return;
      }
      const ov = host.querySelector('#sf-ov');
      const scrollEl = host.querySelector('#sf-score-scroll');
      const bar = ov?.querySelector(`[data-sf-play="${mi}"]`)?.closest('.sf-m-bar');
      if (bar && scrollEl) {
        const top = parseFloat(bar.style.top || '0');
        const left = parseFloat(bar.style.left || '0');
        // Opening the flag panel redraws the score mid-scroll, so remember where we were heading.
        state.pendingScrollMeasure = behavior === 'smooth' ? mi : null;
        clearTimeout(state.pendingScrollTimer);
        state.pendingScrollTimer = setTimeout(() => { state.pendingScrollMeasure = null; }, 1200);
        scrollEl.scrollTo(state.scoreLayout === 'h'
          ? { left: Math.max(0, left - 64), behavior }
          : { top: Math.max(0, top - 64), behavior });
      }
    }

    function firstVisibleMeasure() {
      const scrollEl = host.querySelector('#sf-score-scroll');
      if (!scrollEl) return null;
      const across = state.scoreLayout === 'h';
      const from = across ? scrollEl.scrollLeft : scrollEl.scrollTop;
      const to = from + (across ? scrollEl.clientWidth : scrollEl.clientHeight);
      const seen = mi => {
        const b = state.measureBoxes[mi];
        const at = across ? b?.x : b?.y;
        return at >= from && at < to;
      };
      if (seen(state.activeMeasure || 0)) return state.activeMeasure || 0;
      const first = state.measureBoxes.findIndex((_, mi) => seen(mi));
      return first < 0 ? null : first;
    }

    // Redraws after a pane changes width, keeping the teacher's place on both sides.
    async function redrawScoreForWidth() {
      if (!state.model || isPagedReview()) return;   // whole pages are only resized, by pageFit
      const target = state.pendingScrollMeasure;
      await renderOsmdScore(true, target ?? firstVisibleMeasure());
      if (target != null && target === state.activeMeasure) scrollScoreToMeasure(target, 'auto');
    }

    async function redrawOriginalForWidth() {
      if (state.fileKind !== 'pdf' || !state.pdfDoc || isPagedReview()) return;
      const view = host.querySelector('#sf-orig-view');
      if (!view) return;
      const page = state.pdfPage;
      const x = view.scrollLeft / Math.max(1, view.scrollWidth);
      const y = view.scrollTop / Math.max(1, view.scrollHeight);
      await renderOriginalPane();
      if (!view.isConnected || page !== state.pdfPage) return;
      view.scrollLeft = x * view.scrollWidth;
      view.scrollTop = y * view.scrollHeight;
    }

    function stepAllFlags(dir) {
      state.flagsStarted = true;
      const log = state.saveGate?.exportLog() || [];
      const list = log.map(x => x.measureIndex).sort((a, b) => a - b);
      if (!list.length) {
        showToast('No flagged measures in this score.');
        return;
      }
      let target;
      if (dir > 0) {
        const next = list.find(m => m > state.activeMeasure);
        target = next != null ? next : list[0];
      } else {
        const prev = [...list].reverse().find(m => m < state.activeMeasure);
        target = prev != null ? prev : list[list.length - 1];
      }
      focusMeasure(target);
    }

    function renderDrawer() {
      const drawer = host.querySelector('#sf-drawer');
      if (!drawer) return;
      drawer.hidden = !state.drawerOpen;
      if (!state.drawerOpen) return;

      const log = state.saveGate?.exportLog() || [];
      const flagByM = new Map((state.flagReport?.measures || []).map(m => [m.measureIndex, m]));
      const meterSuggs = typeof sfSuggestTimeSigChanges === 'function' ? sfSuggestTimeSigChanges(state.model) : [];
      const meterSuggByM = new Map(meterSuggs.map(s => [s.measureIndex, s]));
      const histStack = state.history?.stack || [];
      const histIdx = state.history?.index ?? 0;

      const flagsHtml = log.length
        ? log.map((entry) => {
            const mi = entry.measureIndex;
            const fm = flagByM.get(mi);
            const ms = meterSuggByM.get(mi);
            const findings = fm?.findings || entry.findings || [];
            const reason = findings.map(f => f.message || f.code).join(' · ') || 'Checked';
            const hints = [...new Set(findings.map(f => f.suggestion).filter(Boolean))];
            const stCls = entry.status === 'fixed' ? 'fixed' : entry.status === 'confirmed' ? 'confirmed' : 'pending';
            const stLbl = entry.status === 'fixed' ? 'Fixed ✓' : entry.status === 'confirmed' ? 'Confirmed ✓' : 'Needs check';
            const msLabel = ms ? (ms.label || `Set m. ${mi + 1} to ${ms.beats}/${ms.beatType}${ms.thisBarOnly ? ' (1 bar)' : ''}`) : '';
            const splitFinding = findings.find(f => f && typeof f.splitMergeWith === 'number');
            return `<div class="sf-drawer-row ${mi === state.activeMeasure ? 'cur' : ''}" data-sf-dfm="${mi}">
              <span><button type="button" class="sf-btn">Measure ${mi + 1}</button> ${hEsc(reason)}${hints.map(h => `<div class="sf-flag-hint">${hEsc(h)}</div>`).join('')}</span>
              <span class="sf-banner-acts">
                ${splitFinding ? `<button type="button" class="sf-btn primary" data-sf-mergebars="${splitFinding.splitMergeWith}">Merge into 1 bar</button>` : ''}
                ${ms ? `<button type="button" class="sf-btn primary" data-sf-setmeter="${mi}" data-beats="${ms.beats}" data-btype="${ms.beatType}" data-baronly="${ms.thisBarOnly ? '1' : '0'}">${hEsc(msLabel)}</button>` : ''}
                <span class="sf-drawer-status ${stCls}">${stLbl}</span>
                ${entry.status === 'confirmed' ? `<button type="button" class="sf-btn" data-sf-recheck="${mi}">Re-check</button>` : ''}
              </span>
            </div>`;
          }).join('')
        : `<div class="sf-drawer-row"><span>No flagged measures in this score.</span></div>`;

      const autoRepairs = Array.isArray(state.model?.autoRepairs) ? state.model.autoRepairs : [];
      const autoFixesHtml = autoRepairs.map((r) => {
        const loc = [r?.measureNumber ? `m. ${r.measureNumber}` : '', r?.partName || ''].filter(Boolean).join(' · ');
        const desc = sfRepairDetail(r);
        const label = loc ? `${loc} — ${desc}` : desc;
        return `<div class="sf-drawer-row">
          <span>${hEsc(label)}</span>
          <span class="sf-drawer-status fixed">Auto</span>
        </div>`;
      }).join('');
      const manualFixesHtml = histStack.map((item, idx) => {
        if (idx === 0) return '';
        const cur = idx === histIdx;
        return `<div class="sf-drawer-row ${cur ? 'cur' : ''}" data-sf-hist="${idx}">
          <button type="button" class="sf-btn">${hEsc(item.label || 'Edit')}</button>
          <span class="sf-drawer-status ${cur ? 'confirmed' : 'fixed'}">${cur ? 'Current' : idx < histIdx ? 'Applied' : 'Undone'}</span>
        </div>`;
      }).join('');
      const totalFixes = autoRepairs.length + Math.max(0, histStack.length - 1);
      const fixesHtml = totalFixes > 0
        ? autoFixesHtml + manualFixesHtml
        : `<div class="sf-drawer-row"><span>No edits made yet in this session.</span></div>`;

      drawer.innerHTML = `
        <div class="sf-drawer-head">
          <div class="sf-seg">
            <button type="button" class="${state.drawerTab === 'flags' ? 'on' : ''}" data-sf-dtab="flags">Flags (${log.length})</button>
            <button type="button" class="${state.drawerTab === 'fixes' ? 'on' : ''}" data-sf-dtab="fixes">Fixes (${totalFixes})</button>
          </div>
        </div>
        <div class="sf-drawer-list">
          ${state.drawerTab === 'flags' ? flagsHtml : fixesHtml}
        </div>
      `;

      drawer.querySelectorAll('[data-sf-dtab]').forEach((b) => {
        b.addEventListener('click', () => { state.drawerTab = b.dataset.sfDtab; renderDrawer(); });
      });
      drawer.querySelectorAll('[data-sf-mergebars]').forEach((b) => {
        b.addEventListener('click', (ev) => {
          ev.stopPropagation();
          applyMergeMeasures(Number(b.dataset.sfMergebars));
          renderDrawer();
        });
      });
      drawer.querySelectorAll('[data-sf-setmeter]').forEach((b) => {
        b.addEventListener('click', (ev) => {
          ev.stopPropagation();
          applyMeterChange(
            Number(b.dataset.sfSetmeter),
            Number(b.dataset.beats),
            Number(b.dataset.btype),
            b.dataset.baronly === '1'
          );
          renderDrawer();
        });
      });
      drawer.querySelectorAll('[data-sf-recheck]').forEach((b) => {
        b.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const mi = Number(b.dataset.sfRecheck);
          state.saveGate?.recheckMeasure?.(mi);
          updateTopBarState();
          renderFlagStrip();
          updateMeasureOverlays();
          renderDrawer();
        });
      });
      drawer.querySelectorAll('[data-sf-dfm]').forEach((row) => {
        row.addEventListener('click', () => focusMeasure(Number(row.dataset.sfDfm)));
      });
      drawer.querySelectorAll('[data-sf-hist]').forEach((row) => {
        row.addEventListener('click', () => {
          const targetIdx = Number(row.dataset.sfHist);
          while ((state.history?.index ?? 0) > targetIdx && state.history?.canUndo()) doUndo();
          while ((state.history?.index ?? 0) < targetIdx && state.history?.canRedo()) doRedo();
          renderDrawer();
        });
      });
    }

    // ---------- Flag & History Drawer Helpers

    // ---------- Continuous & measure-level piano playback (borrows web/score.js spPlay / spStop)
    async function toggleContinuousPlayback() {
      if (reviewPlayback && sfCtl.playing) {
        // Keep the performed beat, since the same written bar can occur on several passes.
        sfCtl._paintPlayhead?.();
        pausedPlayback = { q: reviewPlayback.q, selectedMeasure: state.activeMeasure };
        spStop();
        return;
      }
      const resume = pausedPlayback?.selectedMeasure === state.activeMeasure ? pausedPlayback : null;
      if (!resume) stopPlayback();
      const sc = state.playbackScore || sfCtl.sc;
      if (!sc || (!sc.events?.length && !sc.spokenEvents?.length)) {
        showToast('No notes to play in this score.');
        return;
      }
      if (typeof spPianoReady !== 'function' || typeof spPlay !== 'function') {
        showToast('Piano playback is unavailable.');
        return;
      }
      const request = ++playbackRequest;
      const ctx = unlockAudioContext();
      try {
        await spPianoReady((sc.events || []).map(e => e.midi));
        if (ctx?.state === 'suspended') await ctx.resume().catch(() => {});
        if (state.destroyed || request !== playbackRequest || sc !== state.playbackScore) return;
        sfCtl.sc = sc;
        sfCtl.startAt = Math.max(0, state.activeMeasure || 0);
        const start = sc.perf.find(m => m.w === sfCtl.startAt)?.start ?? 0;
        const canResume = resume && resume.q < sc.ptotal - 1e-6;
        const q = canResume ? resume.q : start;
        pausedPlayback = null;
        reviewPlayback = { q };
        spPlay(sfCtl, { range: { a: q, b: sc.ptotal, loop: false }, resumeNotes: !!canResume, noCountIn: true, noMetro: true });
      } catch (err) {
        if (request !== playbackRequest) return;
        console.error('[scan-fix playback]', err);
        showToast('Could not start piano playback.');
        stopPlayback();
      }
    }

    async function playSingleMeasure(mi) {
      if (sfCtl.playing && state.playingMeasure === mi) {
        stopPlayback();
        return;
      }
      stopPlayback();
      const sc = state.playbackScore;
      if (!sc) return;
      const m = sc.measures?.[mi];
      const evs = (sc.events || []).filter(e => e.m === mi);
      const spk = (sc.pspokenEvents || sc.spokenEvents || []).filter(e => e.m === mi);
      if (!m || (!evs.length && !spk.length)) {
        showToast(`Measure ${mi + 1} has no notes to play.`);
        return;
      }
      if (typeof spPianoReady !== 'function' || typeof spPlay !== 'function') {
        showToast('Piano playback is unavailable.');
        return;
      }

      const request = ++playbackRequest;
      const ctx = unlockAudioContext();
      state.activeMeasure = mi;
      sfCtl.startAt = mi;
      state.playingMeasure = mi;
      syncOriginalToMeasure(mi);
      try {
        await spPianoReady(evs.map(e => e.midi));
        if (ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
          await ctx.resume().catch(() => {});
        }
        if (state.destroyed || request !== playbackRequest || sc !== state.playbackScore) return;
        sfCtl.sc = sc;
        const pm = sc.perf?.find(x => x.w === mi);
        const rStart = pm ? pm.start : m.start;
        const rLen = pm ? pm.len : m.len;
        spPlay(sfCtl, { range: { a: rStart, b: rStart + rLen, loop: false }, noCountIn: true, noMetro: true });
      } catch (err) {
        if (request !== playbackRequest) return;
        console.error('[scan-fix playback]', err);
        showToast('Could not start piano playback.');
        stopPlayback();
      }
    }

    // ---------- Flag strip + Save Gate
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
      commitModelChange(label, working, state.activeMeasure, state.selectedNoteId, false);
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
        commitModelChange(wantDotted ? 'AI fix: add dot' : 'AI fix: remove dot', working, mi, target.id, false);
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
        commitModelChange('AI fix: remove phantom chord', working, mi, undefined, false);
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
        showToast('Could not build a preview for this fix.');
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
      card.innerHTML = `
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
      // The save gate can still hold a measure as flagged after the flag report
      // has cleared it. Show the strip (with Confirm) so the teacher can clear it.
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
        const activeGaps = visibleMeasureGaps(state.model, state.activeMeasure);
        const gapBtnsHtml = activeGaps.length
          ? `<button type="button" class="sf-btn" id="sf-flag-fill-gap" title="Fill hidden gap with rest (undoable with ⌘Z)">Fill gap with rest</button>
             <button type="button" class="sf-btn" id="sf-flag-remove-gap" title="Remove hidden gap (undoable with ⌘Z)">Remove hidden gap</button>`
          : '';
        const tenorFinding = (activeFlag.findings || []).find(f => (f.rule === 'tenor_octave_clef' || f.code === 'tenor_octave_clef'));
        const splitFinding = (activeFlag.findings || []).find(f => f && typeof f.splitMergeWith === 'number');
        const splitMergeBtnHtml = splitFinding
          ? `<div class="sf-fix-row"><button type="button" class="sf-btn primary" data-sf-mergebars="${splitFinding.splitMergeWith}" title="Combine these two split bars into one measure (undoable with ⌘Z)">Merge into 1 bar</button><button type="button" class="sf-btn sf-fix-prev-btn ${state.fixPreview?.key === 'merge' ? 'on' : ''}" data-sf-fix-preview="merge" aria-pressed="${state.fixPreview?.key === 'merge'}">${state.fixPreview?.key === 'merge' ? 'Hide preview' : 'Preview'}</button></div>`
          : '';
        const pickupCandidate = (state.activeMeasure === 0 && hasDurMismatch && typeof sfDetectPickupCandidate === 'function')
          ? sfDetectPickupCandidate(state.model)
          : null;
        const pickupBtnHtml = pickupCandidate
          ? `<div class="sf-fix-row"><button type="button" class="sf-btn" id="sf-flag-make-pickup" title="Mark bar 1 as a pickup matching its written notes (undoable with ⌘Z)">Possible fix: ${hEsc(pickupCandidate.label)}</button><button type="button" class="sf-btn sf-fix-prev-btn ${state.fixPreview?.key === 'pickup' ? 'on' : ''}" data-sf-fix-preview="pickup" aria-pressed="${state.fixPreview?.key === 'pickup'}">${state.fixPreview?.key === 'pickup' ? 'Hide preview' : 'Preview'}</button></div>`
          : '';
        // Only the open bar's flags: every fix is tried on a copy, which is slow for a whole score.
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
        strip.innerHTML = `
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

        strip.querySelector('#sf-focus-prev')?.addEventListener('click', () => stepAllFlags(-1));
        strip.querySelector('#sf-focus-next')?.addEventListener('click', () => stepAllFlags(1));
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
          commitModelChange('Fix rhythm', working, state.activeMeasure, res.entryId || state.selectedNoteId, false);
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
          commitModelChange(tpl.label, working, state.activeMeasure, res.firstEntryId || null, false);
          showToast(`${tpl.label} — drag notes up/down to adjust pitches (⌘Z to undo).`);
        };
        const applyPickupFix = () => {
          if (!pickupCandidate || typeof sfApplyPickupFix !== 'function') return;
          clearFixPreview();
          const working = sfCloneModel(state.model);
          const res = sfApplyPickupFix(working, pickupCandidate.targetQ);
          if (!res?.ok || !res?.changed) return;
          commitModelChange('Make first bar a pickup', working, 0, state.selectedNoteId, false);
        };

        strip.querySelector('#sf-flag-make-pickup')?.addEventListener('click', applyPickupFix);
        strip.querySelector('#sf-flag-fill-gap')?.addEventListener('click', () => {
          if (activeGaps[0]) fillGapById(activeGaps[0].id);
        });
        strip.querySelector('#sf-flag-remove-gap')?.addEventListener('click', () => {
          if (activeGaps[0]) removeGapById(activeGaps[0].id);
        });
        strip.querySelectorAll('[data-sf-mergebars]').forEach((btn) => {
          btn.addEventListener('click', () => {
            clearFixPreview();
            applyMergeMeasures(Number(btn.dataset.sfMergebars));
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
          applyToolbarEdit('clear-bar');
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
                apply: () => applyToolbarEdit('clear-bar', { targets, start: mi, end: mi })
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
                  return { ok: !!r?.ok, summary: `Combine bars ${firstMi + 1} and ${firstMi + 2} into one measure.`, measures: [firstMi] };
                },
                apply: () => applyMergeMeasures(firstMi)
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
              showToast('Could not locate that note automatically — edit it directly in the score.');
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
          updateTopBarState();
          const remaining = state.saveGate.getUnresolvedMeasures() || [];
          if (isFocus && remaining.length > 0) {
            const nextMi = remaining.find(m => m > state.activeMeasure) ?? remaining[0];
            focusMeasure(nextMi);
            return;
          }
          renderFlagStrip();
          updateMeasureOverlays();
        });
        return;
      }

      const panelTitle = host.querySelector('#sf-flag-panel-title');
      if (panelTitle) panelTitle.textContent = 'Review';
      if (unresolved.length > 0) {
        strip.hidden = false;
        strip.className = 'sf-flag-strip';
        strip.innerHTML = `
          <div class="sf-flag-strip-reasons">
            <div class="sf-flag-strip-title">${isFocus ? `Measure ${state.activeMeasure + 1} · Checked` : `${unresolved.length} flagged measure${unresolved.length === 1 ? '' : 's'} need review before saving`}</div>
            <div>${isFocus ? `${unresolved.length} flagged measure${unresolved.length === 1 ? '' : 's'} left.` : 'Select a highlighted measure or choose Next flag.'}</div>
            ${advisoryHtml}
          </div>
          ${focusNavHtml ? `<div class="sf-banner-acts">${focusNavHtml}</div>` : ''}`;
        strip.querySelector('#sf-focus-prev')?.addEventListener('click', () => stepAllFlags(-1));
        strip.querySelector('#sf-focus-next')?.addEventListener('click', () => stepAllFlags(1));
        return;
      }

      strip.className = 'sf-flag-strip clean';
      strip.hidden = false;
      strip.innerHTML = `
        <div class="sf-flag-strip-reasons">
          <div class="sf-flag-strip-title">${isFocus ? `Measure ${state.activeMeasure + 1} · Checked` : 'No flagged bars left to review'}</div>
          ${advisoryHtml}
        </div>
        ${focusNavHtml ? `<div class="sf-banner-acts">${focusNavHtml}</div>` : ''}`;
      strip.querySelector('#sf-focus-prev')?.addEventListener('click', () => stepAllFlags(-1));
      strip.querySelector('#sf-focus-next')?.addEventListener('click', () => stepAllFlags(1));
    }

    function answerLineQuestion(question, role) {
      const working = sfCloneModel(state.model);
      if (sfAnswerLineQuestion(working, question, role).ok) commitModelChange('Set line', working);
    }

    function setLineRole(role) {
      const { start, end } = state.copyRange || { start: state.activeMeasure, end: state.activeMeasure };
      const working = sfCloneModel(state.model);
      const res = sfSetLineRole(working, state.selectedPartIndex || 0, start, end, role);
      if (res.changed) commitModelChange('Set line', working, start);
      else if (res.message) showToast(res.message);
    }

    function lyricVerseNow() {
      return Number(state.inlineEditor?.kind === 'lyric' ? state.inlineEditor.verse : state.selectedLyricVerse) || 1;
    }

    // Where "Move verse" works: around the selected word or note, or on the bars picked together.
    function verseMoveAt() {
      const found = sfFindEntry(state.model, state.selectedLyricNoteId || state.selectedNoteId);
      const range = state.copyRange;
      return {
        partIndex: found?.partIndex ?? (state.selectedPartIndex || 0),
        staff: found?.entry.staff || state.selectedStaff || 1,
        measureIndex: found?.measureIndex ?? (state.activeMeasure || 0),
        picked: !found && range?.end > range?.start ? range : null,
        boxes: state.pdfMeasureBoxes
      };
    }

    function moveVerse(from, to) {
      const working = sfCloneModel(state.model), at = verseMoveAt();
      const bars = sfVerseMoveBars(working, at);
      if (!sfMoveVerse(working, bars, from, to)) return;
      closeInlineEditor();
      state.selectedLyricVerse = to;   // the selection follows its words
      commitModelChange(`Move verse ${from} to ${to}`, working, at.measureIndex);
      showToast(`Verse ${from} in ${sfBarsLabel(working, bars)} is now verse ${to}. Undo brings it back.`);
    }

    // One question at a time, missing staves first: the others are about music that may still move.
    function renderEditorQuestions() {
      const issue = winState.songAnswers?.lines === 'skip' ? null : state.lineIssue;
      if (sfRenderLineIssue(host.querySelector('#sf-line-ask'), issue, {
        onAnswer: answerLineIssue,
        onSkip: () => { setSongAnswer('lines', 'skip'); updateTopBarState(); }
      })) return;
      sfRenderLineQuestion(host.querySelector('#sf-line-ask'), {
        model: state.model, questions: state.lineQuestions,
        onAnswer: answerLineQuestion, onShow: bars => focusMeasure(bars.start)
      });
      const songAsk = {
        model: state.model, answers: winState.songAnswers, hints: state.lastJobHints || state.scanHints,
        shown: () => state.activeMeasure, onShow: mi => focusMeasure(mi),
        onAnswer: (kind, answer) => {
          setSongAnswer(kind, answer);
          analyzeAndSyncGate(undefined);
          updateTopBarState();
          renderFlagStrip();
          updateMeasureOverlays();
        }
      };
      sfRenderEditorAsk(host.querySelector('#sf-line-ask'), songAsk);
      sfRepairRenderAsk(host.querySelector('#sf-line-ask'), songAsk);
      sfRenderVerseAsk(host.querySelector('#sf-line-ask'), {
        model: state.model, answers: winState.songAnswers, boxes: state.pdfMeasureBoxes,
        onShow: mi => focusMeasure(mi), onAdd: openInlineLyricEditor,
        onAnswer: (key, answer) => {
          setSongAnswer(key, answer);
          updateTopBarState();
        }
      });
    }

    function updateTopBarState() {
      renderEditorQuestions();
      const question = host.querySelector('#sf-review-question');
      const hasQuestion = !!host.querySelector('#sf-line-ask:not([hidden]) .sf-line-ask-text');
      if (question) question.hidden = !hasQuestion;
      const undoBtn = host.querySelector('#sf-undo');
      const redoBtn = host.querySelector('#sf-redo');
      const saveBtn = host.querySelector('#sf-save-btn');
      if (undoBtn) undoBtn.disabled = !state.history?.canUndo();
      if (redoBtn) redoBtn.disabled = !state.history?.canRedo();

      const unresolved = state.saveGate?.getUnresolvedMeasures() || [];
      const totalFlags = state.saveGate?.exportLog()?.length || 0;
      const pillBtn = host.querySelector('#sf-flag-pill');
      if (pillBtn) {
        const lbl = window.SF_LAYOUT.formatFlagCountLabel(unresolved.length, totalFlags);
        const pending = [];
        if (unresolved.length) pending.push(`${unresolved.length} flag${unresolved.length === 1 ? '' : 's'}`);
        if (hasQuestion) pending.push('1 question');
        pillBtn.textContent = pending.length
          ? `Review (${pending.join(', ')})`
          : (totalFlags > 0 ? 'All checked' : 'No flags');
        pillBtn.title = hasQuestion ? `${lbl.title}. The score also has a question.` : lbl.title;
        pillBtn.setAttribute('aria-expanded', state.flagPanelOpen ? 'true' : 'false');
        pillBtn.classList.toggle('on', !!state.flagPanelOpen);
      }
      const hasUnresolved = unresolved.length > 0;
      const hasAnyFlags = totalFlags > 0;
      const prevBtn = host.querySelector('#sf-flag-prev');
      const nextBtn = host.querySelector('#sf-flag-next');
      if (prevBtn) {
        prevBtn.classList.toggle('is-done', !hasUnresolved);
        prevBtn.disabled = !hasAnyFlags;
        prevBtn.hidden = !hasAnyFlags;
        prevBtn.title = hasUnresolved ? 'Go to previous flagged measure' : (hasAnyFlags ? 'All flags checked — step through checked measures' : 'No flagged measures');
      }
      if (nextBtn) {
        nextBtn.classList.toggle('is-done', !hasUnresolved);
        nextBtn.disabled = !hasAnyFlags;
        nextBtn.hidden = !hasAnyFlags;
        nextBtn.title = hasUnresolved ? 'Go to next unresolved flag' : (hasAnyFlags ? 'All flags checked — step through checked measures' : 'No flagged measures');
      }
      const gateHint = host.querySelector('#sf-save-gate-hint');
      if (saveBtn) {
        const ls = state.liveScan;
        const isLiveActive = !!(ls && ls.active);
        const hasUnloaded = !!(ls && !ls.active && !ls.stoppedEarly && ls.pendingPages.length > 0);
        const lsLocked = isLiveActive || hasUnloaded;
        const loaded = ls ? ls.loadedPages.size : 0;
        const total = ls ? Math.max(ls.totalPages || 0, loaded, 1) : 1;
        if (gateHint) {
          const showHint = !lsLocked && unresolved.length > 0;
          gateHint.hidden = !showHint;
          if (showHint) {
            gateHint.textContent = unresolved.length === 1
              ? 'Review 1 flag to save'
              : `Review ${unresolved.length} flags to save`;
          }
        }
        if (lsLocked) {
          saveBtn.disabled = true;
          if (isLiveActive) {
            saveBtn.textContent = `Scanning (${loaded}/${total})…`;
            saveBtn.title = 'Wait for scanning to finish, or click Stop scan to save loaded pages';
          } else {
            const pendingCount = ls.pendingPages.length;
            saveBtn.textContent = `Load ${pendingCount} remaining…`;
            saveBtn.title = 'Load remaining scanned pages before saving';
          }
        } else {
          const canSave = !!state.saveGate?.canSave() && !state.saving;
          const showSaved = !!(state.justSaved && !state.dirty && !state.saving && !state.failedSave && canSave);
          saveBtn.disabled = !canSave;
          saveBtn.classList.toggle('primary', !showSaved);
          saveBtn.classList.toggle('is-saved', showSaved);
          saveBtn.textContent = state.saving ? 'Saving…' : (showSaved ? 'Saved' : 'Save to Library');
          saveBtn.title = unresolved.length
            ? `${unresolved.length} flagged measure(s) still need review before saving`
            : (showSaved ? 'Saved to your Library — click to update or save a copy' : 'Save verified score to Library');
        }
      }
      if (state.drawerOpen) renderDrawer();
    }

    function jumpToNextFlagged() {
      const unresolved = state.saveGate?.getUnresolvedMeasures() || [];
      const allFlagged = (state.flagReport?.measures || []).filter(m => m.flagged).map(m => m.measureIndex);
      const list = unresolved.length ? unresolved : allFlagged;
      if (!list.length) {
        showToast('No flagged measures remaining.');
        return;
      }
      const findings = mi => state.flagReport.measures[mi]?.findings || [];
      const priority = mi => findings(mi).some(f => sfFlagReviewPriority(f) === 0) ? 0 : 1;
      list.sort((a, b) => priority(a) - priority(b) || a - b);
      const current = list.indexOf(state.activeMeasure);
      // The first press goes to the earliest flag, unless one is already open.
      const first = !state.flagsStarted && !(state.flagPanelOpen && current >= 0);
      const target = first ? Math.min(...list) : list[(current + 1) % list.length];
      state.flagsStarted = true;
      focusMeasure(target);
      openFlagPanel(target, true);
    }

    // ---------- Selection, 1-click Eraser, & Direct Editing
    function clearSelection() {
      state.barsPicked = false;
      state.selectedNoteId = null;
      state.noteRangeIds = [];
      state.noteRangeAnchorId = null;
      state.selectedDirId = null;
      state.selectedTieId = null;
      state.selectedGapId = null;
      state.selectedHeaderText = null;
      state.selectedLyricNoteId = null;
      state.selectedLyricVerse = 1;
      state.selectedRoadmap = null;
      state.selectedClef = null;
      const osmdHost = host.querySelector('#sf-osmd');
      if (osmdHost) osmdHost.querySelectorAll('.vf-clef.sf-clef-selected').forEach(el => el.classList.remove('sf-clef-selected'));
      applySelectionHighlight();
      renderEditBar();
    }

    function getOrderedStaves() {
      const out = [];
      const parts = state.model?.parts || [];
      for (let pi = 0; pi < parts.length; pi++) {
        const ns = Math.max(1, parts[pi]?.staves || 1);
        for (let s = 1; s <= ns; s++) out.push({ partIndex: pi, staff: s });
      }
      return out;
    }

    function selectStaffSpan(p1, s1, p2, s2) {
      const ordered = getOrderedStaves();
      const idx1 = ordered.findIndex(x => x.partIndex === p1 && x.staff === s1);
      const idx2 = ordered.findIndex(x => x.partIndex === p2 && x.staff === s2);
      if (idx1 < 0 || idx2 < 0) return;
      const lo = Math.min(idx1, idx2);
      const hi = Math.max(idx1, idx2);
      state.selectedStaves = ordered.slice(lo, hi + 1);
      state.selectedParts = [...new Set(state.selectedStaves.map(x => x.partIndex))].sort((a, b) => a - b);
    }

    function updateCopyRange(partIndex, staff, measureIndex, extendShift) {
      const st = staff || 1;
      if (extendShift && state.copyRange) {
        const anchor = state.copyRange.anchor != null ? state.copyRange.anchor : (state.copyRange.start || 0);
        const anchorPi = state.copyRange.anchorPartIndex != null ? state.copyRange.anchorPartIndex : (state.copyRange.partIndex || 0);
        const anchorSt = state.copyRange.anchorStaff != null ? state.copyRange.anchorStaff : (state.copyRange.staff || 1);
        state.copyRange = {
          partIndex,
          staff: st,
          anchor,
          anchorPartIndex: anchorPi,
          anchorStaff: anchorSt,
          start: Math.min(anchor, measureIndex),
          end: Math.max(anchor, measureIndex)
        };
        if (partIndex !== anchorPi || st !== anchorSt) {
          selectStaffSpan(anchorPi, anchorSt, partIndex, st);
        }
      } else {
        state.copyRange = {
          partIndex,
          staff: st,
          anchor: measureIndex,
          anchorPartIndex: partIndex,
          anchorStaff: st,
          start: measureIndex,
          end: measureIndex
        };
      }
    }

    function applyStaffSelection(partIndex, staff, toggleCmd) {
      const n = state.model?.parts?.length || 1;
      const pi = Math.max(0, Math.min(n - 1, partIndex || 0));
      const ns = Math.max(1, state.model?.parts?.[pi]?.staves || 1);
      const st = Math.max(1, Math.min(ns, staff || 1));
      state.selectedPartIndex = pi;
      state.selectedStaff = st;
      if (toggleCmd) {
        const cur = new Map((state.selectedStaves || []).map(x => [`${x.partIndex}:${x.staff}`, x]));
        const k = `${pi}:${st}`;
        if (cur.has(k)) {
          if (cur.size > 1) cur.delete(k);
        } else {
          cur.set(k, { partIndex: pi, staff: st });
        }
        state.selectedStaves = [...cur.values()].sort((a, b) => a.partIndex - b.partIndex || a.staff - b.staff);
      } else {
        state.selectedStaves = [{ partIndex: pi, staff: st }];
      }
      state.selectedParts = [...new Set(state.selectedStaves.map(x => x.partIndex))].sort((a, b) => a - b);
    }

    function syncSelectedTarget(partIndex, staff, shiftKey, cmdKey) {
      const st = staff || 1;
      if (shiftKey && state.copyRange) {
        const n = state.model?.parts?.length || 1;
        const pi = Math.max(0, Math.min(n - 1, partIndex || 0));
        const ns = Math.max(1, state.model?.parts?.[pi]?.staves || 1);
        state.selectedPartIndex = pi;
        state.selectedStaff = Math.max(1, Math.min(ns, st));
      } else {
        applyStaffSelection(partIndex, st, cmdKey);
      }
    }

    function chordBaseEntry(found) {
      if (!found || !found.entry.isChord) return found ? found.entry : null;
      const entries = found.measure.entries || [];
      for (let j = found.entryIndex - 1; j >= 0; j--) {
        const cand = entries[j];
        if ((cand.kind === 'note' || cand.kind === 'rest') && !cand.isChord && !cand.isGrace &&
          (cand.staff || 1) === (found.entry.staff || 1) &&
          String(cand.voice || '1') === String(found.entry.voice || '1')) return cand;
      }
      return found.entry;
    }

    function chordGroupIds(anchorId) {
      const f = sfFindEntry(state.model, anchorId);
      if (!f) return [];
      const ids = [anchorId];
      const entries = f.measure.entries || [];
      for (let j = f.entryIndex + 1; j < entries.length; j++) {
        const en = entries[j];
        if (en.isChord && en.kind === 'note') ids.push(en.id);
        else break;
      }
      return ids;
    }

    function streamAnchorIds(partIndex, staff, voice) {
      const part = state.model?.parts?.[partIndex];
      if (!part) return [];
      const out = [];
      for (const m of part.measures || []) {
        for (const e of m.entries || []) {
          if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord) continue;
          if ((e.staff || 1) !== (staff || 1)) continue;
          if (String(e.voice || '1') !== String(voice || '1')) continue;
          out.push(e.id);
        }
      }
      return out;
    }

    function selectNote(noteId, shiftKey = false, cmdKey = false) {
      const found = sfFindEntry(state.model, noteId);
      if (!found) return;
      state.toolsExpanded = true;
      const st = found.entry.staff || 1;
      if (shiftKey) {
        const baseEntry = chordBaseEntry(found);
        const anchorId = state.noteRangeAnchorId || state.selectedNoteId;
        const anchorFound = anchorId ? sfFindEntry(state.model, anchorId) : null;
        const anchorBase = anchorFound ? chordBaseEntry(anchorFound) : null;
        if (anchorBase && baseEntry && anchorFound.partIndex === found.partIndex &&
          (anchorBase.staff || 1) === (baseEntry.staff || 1) &&
          String(anchorBase.voice || '1') === String(baseEntry.voice || '1')) {
          const stream = streamAnchorIds(found.partIndex, baseEntry.staff || 1, baseEntry.voice || '1');
          const i1 = stream.indexOf(anchorBase.id);
          const i2 = stream.indexOf(baseEntry.id);
          if (i1 >= 0 && i2 >= 0) {
            const ids = [];
            for (let k = Math.min(i1, i2); k <= Math.max(i1, i2); k++) ids.push(...chordGroupIds(stream[k]));
            state.noteRangeIds = ids;
            state.noteRangeAnchorId = anchorBase.id;
            state.selectedNoteId = noteId;
            state.activeVoice = String(baseEntry.voice || '1');
            state.selectedDirId = null;
            state.selectedTieId = null;
            state.selectedGapId = null;
            state.selectedHeaderText = null;
            state.selectedLyricNoteId = null;
            state.selectedLyricVerse = 1;
            state.selectedClef = null;
            applyStaffSelection(found.partIndex, st, false);
            state.copyRange = {
              partIndex: found.partIndex,
              staff: st,
              anchor: anchorFound.measureIndex,
              anchorPartIndex: anchorFound.partIndex,
              anchorStaff: anchorBase.staff || 1,
              start: Math.min(anchorFound.measureIndex, found.measureIndex),
              end: Math.max(anchorFound.measureIndex, found.measureIndex)
            };
            state.activeMeasure = found.measureIndex;
            sfCtl.startAt = found.measureIndex;
            if (state.saveGate) state.saveGate.visitMeasure(found.measureIndex);
            applySelectionHighlight();
            updateTopBarState();
            renderEditBar();
            renderFlagStrip();
            updateMeasureOverlays();
            syncOriginalToMeasure(found.measureIndex);
            return;
          }
        }
      }
      state.noteRangeIds = [];
      state.noteRangeAnchorId = chordBaseEntry(found)?.id || noteId;
      state.selectedNoteId = noteId;
      state.activeVoice = String(found.entry.voice || '1');
      state.selectedDirId = null;
      state.selectedTieId = null;
      state.selectedGapId = null;
      state.selectedHeaderText = null;
      state.selectedLyricNoteId = null;
      state.selectedLyricVerse = 1;
      state.selectedClef = null;
      syncSelectedTarget(found.partIndex, st, shiftKey, cmdKey);
      state.activeMeasure = found.measureIndex;
      sfCtl.startAt = found.measureIndex;
      updateCopyRange(found.partIndex, st, found.measureIndex, shiftKey);
      if (shiftKey && ((state.copyRange && state.copyRange.end > state.copyRange.start) || (state.selectedStaves && state.selectedStaves.length > 1))) {
        state.selectedNoteId = null;
      }
      if (state.saveGate) state.saveGate.visitMeasure(found.measureIndex);
      applySelectionHighlight();
      updateTopBarState();
      renderEditBar();
      renderFlagStrip();
      updateMeasureOverlays();
      syncOriginalToMeasure(found.measureIndex);
    }

    function expandToolsNow() {
      if (state._expandToolsTimer) { clearTimeout(state._expandToolsTimer); state._expandToolsTimer = 0; }
      if (state.toolsExpanded) return;
      state.toolsExpanded = true;
      renderEditBar();
    }

    // Deferring expansion on double-clickable targets (lyrics, text) prevents the first click
    // from shifting the score down before the second click of dblclick lands.
    function scheduleExpandTools() {
      if (state.toolsExpanded) return;
      if (state._expandToolsTimer) clearTimeout(state._expandToolsTimer);
      state._expandToolsTimer = setTimeout(() => {
        state._expandToolsTimer = 0;
        if (!state.destroyed && state.screen === 'review' && !state.toolsExpanded) {
          state.toolsExpanded = true;
          renderEditBar();
        }
      }, 280);
    }

    function selectDirection(dirId, shiftKey = false, cmdKey = false) {
      const found = sfFindEntry(state.model, dirId);
      if (!found) return;
      scheduleExpandTools();
      const st = found.entry.staff || 1;
      state.selectedDirId = dirId;
      state.selectedNoteId = null;
      state.noteRangeIds = [];
      state.noteRangeAnchorId = null;
      state.selectedTieId = null;
      state.selectedGapId = null;
      state.selectedLyricNoteId = null;
      state.selectedLyricVerse = 1;
      state.selectedClef = null;
      syncSelectedTarget(found.partIndex, st, shiftKey, cmdKey);
      state.activeMeasure = found.measureIndex;
      sfCtl.startAt = found.measureIndex;
      updateCopyRange(found.partIndex, st, found.measureIndex, shiftKey);
      if (state.saveGate) state.saveGate.visitMeasure(found.measureIndex);
      applySelectionHighlight();
      updateTopBarState();
      renderEditBar();
      renderFlagStrip();
      updateMeasureOverlays();
      syncOriginalToMeasure(found.measureIndex);
    }

    function selectTie(tieNoteId, shiftKey = false, cmdKey = false) {
      const found = sfFindEntry(state.model, tieNoteId);
      if (!found) return;
      state.toolsExpanded = true;
      const st = found.entry.staff || 1;
      state.selectedTieId = tieNoteId;
      state.selectedNoteId = null;
      state.noteRangeIds = [];
      state.noteRangeAnchorId = null;
      state.selectedDirId = null;
      state.selectedGapId = null;
      state.selectedLyricNoteId = null;
      state.selectedLyricVerse = 1;
      state.selectedClef = null;
      syncSelectedTarget(found.partIndex, st, shiftKey, cmdKey);
      state.activeMeasure = found.measureIndex;
      sfCtl.startAt = found.measureIndex;
      updateCopyRange(found.partIndex, st, found.measureIndex, shiftKey);
      if (state.saveGate) state.saveGate.visitMeasure(found.measureIndex);
      applySelectionHighlight();
      updateTopBarState();
      renderEditBar();
      renderFlagStrip();
      updateMeasureOverlays();
      syncOriginalToMeasure(found.measureIndex);
    }

    function selectLyric(noteId, shiftKey = false, cmdKey = false, verse = 1) {
      const found = sfFindEntry(state.model, noteId);
      if (!found) return;
      scheduleExpandTools();
      const st = found.entry.staff || 1;
      state.selectedLyricNoteId = noteId;
      state.selectedLyricVerse = Math.max(1, Math.trunc(Number(verse) || 1));
      state.selectedNoteId = noteId;
      state.noteRangeIds = [];
      state.noteRangeAnchorId = null;
      state.selectedDirId = null;
      state.selectedTieId = null;
      state.selectedGapId = null;
      state.selectedHeaderText = null;
      state.selectedClef = null;
      state.activeVoice = String(found.entry.voice || '1');
      syncSelectedTarget(found.partIndex, st, shiftKey, cmdKey);
      state.activeMeasure = found.measureIndex;
      sfCtl.startAt = found.measureIndex;
      updateCopyRange(found.partIndex, st, found.measureIndex, shiftKey);
      if (state.saveGate) state.saveGate.visitMeasure(found.measureIndex);
      applySelectionHighlight();
      updateTopBarState();
      renderEditBar();
      renderFlagStrip();
      updateMeasureOverlays();
      syncOriginalToMeasure(found.measureIndex);
    }

    function stepSelection(dir) {
      if (!state.model?.parts?.length) return;
      let targetId = null;
      const fromId = state.selectedNoteId || state.selectedGapId;
      if (fromId && typeof sfGetAdjacentEntryId === 'function') {
        targetId = sfGetAdjacentEntryId(state.model, fromId, dir);
      } else {
        const m = state.model.parts[state.selectedPartIndex]?.measures?.[state.activeMeasure];
        const first = m?.entries?.find(e => e.kind === 'note' || e.kind === 'rest');
        targetId = first?.id || null;
      }
      if (!targetId) return;
      selectNote(targetId);
      scrollNoteIntoView(targetId);
    }

    function selectHeaderText(text) {
      if (!text) return;
      state.selectedNoteId = null;
      state.noteRangeIds = [];
      state.noteRangeAnchorId = null;
      state.selectedDirId = null;
      state.selectedTieId = null;
      state.selectedLyricNoteId = null;
      state.selectedLyricVerse = 1;
      state.selectedClef = null;
      state.selectedHeaderText = text;
      applySelectionHighlight();
      renderEditBar();
    }

    function eraseHeaderText(text) {
      if (!text || typeof sfRemoveHeaderText !== 'function') return;
      const working = sfCloneModel(state.model);
      if (!sfRemoveHeaderText(working, text)) return;
      state.selectedHeaderText = null;
      commitModelChange('Remove header text', working, state.activeMeasure, undefined, false);
      showToast('Removed header text.');
    }

    function clearAllHeaderTexts() {
      if (typeof sfClearHeaderCredits !== 'function' || !state.model) return;
      const working = sfCloneModel(state.model);
      const count = sfClearHeaderCredits(working, { includeTitle: true });
      if (!count) return;
      state.selectedHeaderText = null;
      commitModelChange('Clear header', working, state.activeMeasure, undefined, false);
      showToast('Cleared header text.');
    }

    function handleScoreClick(e) {
      const ae = document.activeElement;
      if (ae && ae !== document.body && typeof ae.blur === 'function' && !ae.closest('.sf-inline-pill')) {
        ae.blur();
      }
      if (state.mode === 'input') {
        placeHoverNote(e.clientX, e.clientY, e.shiftKey, e.altKey, e.target);
        return;
      }
      const cmdKey = !!(e.metaKey || e.ctrlKey);
      const hdrEl = e.target.closest('[data-sf-header]');
      if (hdrEl) {
        const hdrText = hdrEl.dataset.sfHeaderText || hdrEl.textContent?.trim() || '';
        if (state.eraserMode) {
          eraseHeaderText(hdrText);
        } else {
          commitAndCloseInlineEditor();
          selectHeaderText(hdrText);
        }
        return;
      }

      if (typeof sfGetHeaderTexts === 'function') {
        const txtEl = e.target.closest('svg text, svg tspan');
        const osmdEl = host.querySelector('#sf-osmd');
        if (txtEl && osmdEl && !txtEl.closest('[data-sf-lyric], [data-sf-dir]')) {
          const rect = txtEl.getBoundingClientRect();
          const osmdRect = osmdEl.getBoundingClientRect();
          if (rect.top - osmdRect.top < 360) {
            const raw = (txtEl.closest('text')?.textContent || txtEl.textContent || '').replace(/\s+/g, ' ').trim();
            if (raw) {
              const hdrs = sfGetHeaderTexts(state.model);
              const match = hdrs.find(h => {
                const ht = (h.text || '').replace(/\s+/g, ' ').trim();
                return ht && (ht === raw || ht.includes(raw) || raw.includes(ht));
              });
              if (match) {
                if (state.eraserMode) eraseHeaderText(match.text);
                else { commitAndCloseInlineEditor(); selectHeaderText(match.text); }
                return;
              }
            }
          }
        }
      }
      const tieEl = e.target.closest('[data-sf-tie]');
      if (tieEl) {
        const tieId = tieEl.dataset.sfTie;
        if (state.eraserMode) {
          eraseTie(tieId);
        } else {
          commitAndCloseInlineEditor();
          selectTie(tieId, e.shiftKey, cmdKey);
        }
        return;
      }

      const dirEl = e.target.closest('[data-sf-dir]');
      if (dirEl) {
        const dirId = dirEl.dataset.sfDir;
        if (state.eraserMode) {
          eraseDirection(dirId);
        } else {
          commitAndCloseInlineEditor();
          selectDirection(dirId, e.shiftKey, cmdKey);
        }
        return;
      }

      const lyrEl = e.target.closest('[data-sf-lyric]');
      if (lyrEl) {
        const noteId = lyrEl.dataset.sfLyric;
        const verse = Number(lyrEl.dataset.sfLyricVerse) || 1;
        state.selectedLyricVerse = verse;
        if (state.eraserMode) {
          eraseLyric(noteId, verse);
        } else {
          commitAndCloseInlineEditor();
          selectLyric(noteId, e.shiftKey, cmdKey, verse);
        }
        return;
      }

      const clefEl = findClefAtPoint(e.clientX, e.clientY, e.target);
      if (clefEl && state.model && typeof sfGetMeasureClefChanges === 'function') {
        const ov = host.querySelector('#sf-ov') || host.querySelector('#sf-score-stage');
        if (ov && state.staffBoxes.length) {
          const ovRect = ov.getBoundingClientRect();
          const cr = clefEl.getBoundingClientRect();
          const cx = (cr.left + cr.right) / 2 - ovRect.left;
          const cy = (cr.top + cr.bottom) / 2 - ovRect.top;
          let bestBox = null;
          let bestScore = Infinity;
          for (const sb of state.staffBoxes) {
            const dx = Math.max(sb.x - cx, 0, cx - (sb.x + sb.w));
            const midY = sb.staffTopY + 2 * sb.lineSpacingPx;
            const dy = Math.abs(cy - midY);
            const score = dy * 4 + dx;
            if (score < bestScore) {
              bestScore = score;
              bestBox = sb;
            }
          }
          if (bestBox) {
            const target = clefTargetAt(bestBox, clefEl);
            if (state.eraserMode || state.mode === 'erase') {
              eraseClefTarget(target);
            } else {
              commitAndCloseInlineEditor();
              clearSelection();
              state.activeMeasure = target.measureIndex;
              state.selectedClef = target;
              clefEl.classList.add('sf-clef-selected');
              renderEditBar();
              updateMeasureOverlays();
              toggleClefPopover(clefEl);
            }
            return;
          }
        }
      }

      const hitId = hitTestNoteId(e);
      if (hitId) {
        if (state.eraserMode) {
          eraseEntryById(hitId);
        } else {
          commitAndCloseInlineEditor();
          selectNote(hitId, e.shiftKey, cmdKey);
        }
        return;
      }

      const stage = host.querySelector('#sf-score-stage');
      if (stage && state.staffBoxes.length) {
        const sr = stage.getBoundingClientRect();
        const px = e.clientX - sr.left;
        const py = e.clientY - sr.top;
        let hitStaff = null;
        let bestD = 1e9;
        for (const sb of state.staffBoxes) {
          if (px < sb.x - 8 || px > sb.x + sb.w + 8) continue;
          const margin = 4 * sb.lineSpacingPx;
          if (py < sb.staffTopY - margin || py > sb.staffTopY + 4 * sb.lineSpacingPx + margin) continue;
          const d = Math.abs(py - (sb.staffTopY + 2 * sb.lineSpacingPx));
          if (d < bestD) { bestD = d; hitStaff = sb; }
        }
        if (hitStaff) {
          commitAndCloseInlineEditor();
          syncSelectedTarget(hitStaff.partIndex, hitStaff.staff, e.shiftKey, cmdKey);
          state.activeMeasure = hitStaff.measureIndex;
          updateCopyRange(hitStaff.partIndex, hitStaff.staff, hitStaff.measureIndex, e.shiftKey);
          clearSelection();
          state.barsPicked = true;   // Delete may empty these: they were chosen, not just passed through
          renderEditBar();
          updateMeasureOverlays();
          syncOriginalToMeasure(hitStaff.measureIndex);
          if (!e.shiftKey && !cmdKey) {
            state.saveGate?.visitMeasure(hitStaff.measureIndex);
            renderFlagStrip();
            openFlagPanel(hitStaff.measureIndex, false);
          }
          return;
        }
      }

      commitAndCloseInlineEditor();
      clearSelection();
    }

    function commitModelChange(label, working, measureIdx, nextSelectId, shouldPreview, lyricsOnly = false) {
      state._cancelDragPitch?.();
      clearFixPreview();
      state.barsPicked = false;
      state.freshGapIds = null;
      state.history.push(label, working);
      state.model = state.history.current();
      state.dirty = true;
      state.justSaved = false;
      const savedBanner = host.querySelector('#sf-saved-banner');
      if (savedBanner) savedBanner.hidden = true;
      if (nextSelectId !== undefined) state.selectedNoteId = nextSelectId;
      if (state.selectedNoteId && !sfFindEntry(state.model, state.selectedNoteId)) state.selectedNoteId = null;
      if (state.selectedDirId && !sfFindEntry(state.model, state.selectedDirId)) state.selectedDirId = null;
      if (state.selectedGapId && !findGapById(state.model, state.selectedGapId)) state.selectedGapId = null;

      analyzeAndSyncGate(measureIdx, lyricsOnly);
      saveCurrentHistoryUiSnapshot();
      updateTopBarState();
      renderEditBar();
      if (!lyricsOnly || (!sfCtl.playing && !pausedPlayback)) syncOriginalToMeasure(state.activeMeasure, false);
      renderFlagStrip();
      const renderPromise = renderOsmdScore(true, measureIdx);

      if (shouldPreview && state.selectedNoteId) {
        const updated = sfFindEntry(state.model, state.selectedNoteId);
        if (updated && !updated.entry.isRest && updated.entry.soundingMidi) {
          previewMidiNote(updated.entry.soundingMidi);
        }
      }
      return renderPromise;
    }

    function eraseTie(tieNoteId) {
      const found = sfFindEntry(state.model, tieNoteId);
      if (!found || typeof sfRemoveTie !== 'function') return;
      const working = sfCloneModel(state.model);
      const res = sfRemoveTie(working, tieNoteId);
      if (!res?.ok || !res?.changed) return;
      state.selectedTieId = null;
      commitModelChange('Remove tie', working, found.measureIndex, res.entry?.id || tieNoteId, false);
    }

    function eraseDirection(dirId) {
      const found = sfFindEntry(state.model, dirId);
      if (!found) return;
      const working = sfCloneModel(state.model);
      const res = typeof sfEditDirectionText === 'function'
        ? sfEditDirectionText(working, dirId, '')
        : { ok: false, changed: false };
      if (!res.ok || !res.changed) return;
      state.selectedDirId = null;
      commitModelChange('Erase text', working, found.measureIndex, undefined, false);
    }

    function eraseLyric(noteId, verse) {
      const found = sfFindEntry(state.model, noteId);
      if (!found) return;
      const v = Math.max(1, Math.trunc(Number(verse || state.selectedLyricVerse) || 1));
      const previous = getLyricInfoSafe(found.entry, v);
      const working = sfCloneModel(state.model);
      const res = typeof sfSetNoteLyric === 'function'
        ? sfSetNoteLyric(working, noteId, '', { verse: v })
        : { ok: false, changed: false };
      if (!res.ok || !res.changed) return;
      let propRes = null;
      let propagated = null;
      if (typeof sfPropagateMeasureLyricsToMatchingParts === 'function') {
        propagated = sfCloneModel(working);
        propRes = sfPropagateMeasureLyricsToMatchingParts(propagated, found.partIndex, found.measureIndex, {
          staff: found.entry.staff || 1,
          voice: found.entry.voice || '1',
          verse: v,
          lookupVision: lookupVisionLyric,
          requireComplete: false,
          edit: { noteId, previous }
        });
      }
      if (propRes?.changed) {
        state.history.push('Erase lyric', working);
        state.model = state.history.current();
        saveCurrentHistoryUiSnapshot();
        commitModelChange('Update matching parts', propagated, found.measureIndex, noteId, false);
        const names = propRes.filledParts.map(p => p.name).join(', ');
        showToast(`Updated lyrics in ${names}. Undo reverses the copy.`);
      } else {
        commitModelChange('Erase lyric', working, found.measureIndex, noteId, false);
      }
    }

    function eraseEntryById(entryId) {
      const found = sfFindEntry(state.model, entryId);
      if (!found) return;
      const working = sfCloneModel(state.model);
      const afterIds = typeof sfGetNextEntryAfterDelete === 'function'
        ? sfGetNextEntryAfterDelete(working, entryId)
        : { nextId: null, prevId: null };
      const res = sfRemoveEntry(working, entryId, { editMode: state.editMode });
      if (!res.ok || !res.changed) {
        if (state.editMode === 'entry' && found.entry.isRest) showToast('Score Entry keeps the rest. Use Freeform Repair to remove it.');
        return;
      }
      const selectAfter = selectionAfterDelete(working, [entryId], afterIds.nextId, afterIds.prevId);
      const nextFound = selectAfter ? sfFindEntry(working, selectAfter) : null;
      if (nextFound) {
        state.activeMeasure = nextFound.measureIndex;
        state.selectedPartIndex = nextFound.partIndex;
        state.selectedStaff = nextFound.entry.staff || 1;
        state.activeVoice = String(nextFound.entry.voice || '1');
        state.selectedStaves = [{ partIndex: nextFound.partIndex, staff: state.selectedStaff }];
        updateCopyRange(nextFound.partIndex, state.selectedStaff, nextFound.measureIndex, false);
      }
      commitDelete('Remove item', working, nextFound ? nextFound.measureIndex : found.measureIndex, [entryId], selectAfter);
    }

    function doCopyMeasures(mode) {
      if (!state.model) return;
      const cr = state.copyRange || {
        partIndex: state.selectedPartIndex || 0,
        start: state.activeMeasure || 0,
        end: state.activeMeasure || 0
      };
      const selStaves = state.selectedStaves && state.selectedStaves.length
        ? state.selectedStaves
        : [{ partIndex: cr.partIndex, staff: state.selectedStaff || 1 }];
      const clip = typeof sfCopyStaves === 'function'
        ? sfCopyStaves(state.model, selStaves, cr.start, cr.end, mode === 'rhythm' ? 'rhythm' : 'all')
        : (typeof sfCopyMeasures === 'function'
            ? sfCopyMeasures(state.model, selStaves[0].partIndex, cr.start, cr.end, mode === 'rhythm' ? 'rhythm' : 'all', (state.model.parts?.[selStaves[0].partIndex]?.staves || 1) > 1 ? selStaves[0].staff : null)
            : null);
      if (!clip) {
        showToast('Select a measure to copy.');
        return;
      }
      state.clipboard = clip;
      renderEditBar();
      const rangeStr = cr.end > cr.start ? `m. ${cr.start + 1}–${cr.end + 1}` : `m. ${cr.start + 1}`;
      const label = clip.isMultiStaff
        ? `${clip.tracks.length} staves`
        : `${clip.partName}${clip.staffLabel ? ' (' + clip.staffLabel + ')' : ''}`;
      showToast(`Copied ${mode === 'rhythm' ? 'rhythm' : 'all'} from ${rangeStr} (${label})`);
    }

    function doPasteMeasures() {
      if (!state.model || !state.clipboard) return;
      const selStaves = state.selectedStaves && state.selectedStaves.length
        ? state.selectedStaves
        : [{ partIndex: state.selectedPartIndex || 0, staff: state.selectedStaff || 1 }];
      const measureIdx = state.activeMeasure || 0;
      const working = sfCloneModel(state.model);
      const res = typeof sfPasteStaves === 'function'
        ? sfPasteStaves(working, state.clipboard, selStaves, measureIdx)
        : (typeof sfPasteMeasures === 'function'
            ? sfPasteMeasures(working, state.clipboard, selStaves[0].partIndex, measureIdx, (working.parts?.[selStaves[0].partIndex]?.staves || 1) > 1 && selStaves.length === 1 ? selStaves[0].staff : null)
            : null);
      if (!res || !res.ok || !res.changed) {
        showToast('Nothing to paste here.');
        return;
      }
      state.selectedDirId = null;
      state.selectedGapId = null;
      state.activeMeasure = measureIdx;
      const editedMi = (res.pastedCount > 1 || res.staffCount > 1) ? undefined : measureIdx;
      commitModelChange(
        state.clipboard.mode === 'rhythm' ? 'Paste rhythm' : 'Paste measures',
        working,
        editedMi,
        res.firstEntryId || null,
        false
      );
    }

    const TOOLBAR_NOTE_OPS = {
      'toggle-rest': {
        label: (found) => found.entry.isRest ? 'Rest to note' : 'Make rest',
        preview: (found) => !!found.entry.isRest,
        run: (w, id, _v, found) => found.entry.isRest
          ? (typeof sfRestToNote === 'function' ? sfRestToNote(w, id) : { ok: false, changed: false })
          : sfDeleteOrMakeRest(w, id, 'rest')
      },
      'spoken': {
        label: 'Toggle spoken',
        run: (w, id) => typeof sfToggleSpoken === 'function' ? sfToggleSpoken(w, id) : null
      },
      'stack': {
        label: 'Stack chord note', selectResult: true, preview: true,
        run: (w, id) => typeof sfStackChordNote === 'function' ? sfStackChordNote(w, id) : null
      },
      'stack-letter': {
        label: 'Stack chord note', selectResult: true, preview: true,
        run: (w, id, val) => typeof sfStackChordNote === 'function' ? sfStackChordNote(w, id, { letter: val }) : null
      },
      'ins-note': {
        label: 'Insert note', selectResult: true, preview: true,
        run: (w, id) => typeof sfInsertAfter === 'function' ? sfInsertAfter(w, id, 'note') : null
      },
      'ins-note-before': {
        label: 'Insert note before', selectResult: true, preview: true, allowBarSelection: true,
        run: (w, id) => typeof sfInsertBefore === 'function' ? sfInsertBefore(w, id, 'note') : null
      },
      'ins-rest': {
        label: 'Insert rest', selectResult: true,
        run: (w, id) => typeof sfInsertAfter === 'function' ? sfInsertAfter(w, id, 'rest') : null
      },
      'ins-rest-before': {
        label: 'Insert rest before', selectResult: true, allowBarSelection: true,
        run: (w, id) => typeof sfInsertBefore === 'function' ? sfInsertBefore(w, id, 'rest') : null
      },
      'step': { label: 'Change pitch step', preview: true, run: (w, id, val) => sfEditPitchDiatonic(w, id, Number(val)) },
      'semi': { label: 'Change pitch semitone', preview: true, run: (w, id, val) => sfEditPitchSemitone(w, id, Number(val)) },
      'oct': {
        label: 'Change octave', preview: true,
        run: (w, id, val) => typeof sfEditPitchOctave === 'function' ? sfEditPitchOctave(w, id, Number(val)) : null
      },
      'letter': {
        label: 'Set pitch letter', preview: true,
        run: (w, id, val) => typeof sfSetPitchLetter === 'function' ? sfSetPitchLetter(w, id, val) : null
      },
      'acc': { label: 'Change accidental', preview: true, run: (w, id, val) => sfToggleAccidental(w, id, val) },
      'respell': {
        label: 'Respell enharmonic', preview: true,
        run: (w, id) => typeof sfRespellEnharmonic === 'function' ? sfRespellEnharmonic(w, id) : null
      },
      'dur': { label: 'Change duration', run: (w, id, val, found) => sfEditDuration(w, id, val, found.entry.dots > 0) },
      'dot': { label: 'Toggle dot', run: (w, id) => sfToggleDot(w, id) },
      'tuplet': {
        label: (found, val) => {
          const tm = found.entry.timeModification;
          const off = (val === 'duplet' && tm?.actualNotes === 2 && tm?.normalNotes === 3) ||
            (val === 'triplet' && tm?.actualNotes === 3 && tm?.normalNotes === 2);
          return off ? 'Remove tuplet' : (val === 'duplet' ? 'Set duplet' : 'Set triplet');
        },
        onFailToast: 'Select a pair of notes for a duplet (2) or three notes of the same value for a triplet (3).',
        run: (w, id, val, found, availableIds) => {
          if (typeof sfSetTupletGroup !== 'function') return null;
          const tm = found.entry.timeModification;
          const off = (val === 'duplet' && tm?.actualNotes === 2 && tm?.normalNotes === 3) ||
            (val === 'triplet' && tm?.actualNotes === 3 && tm?.normalNotes === 2);
          return sfSetTupletGroup(w, id, off ? 'none' : val, availableIds);
        }
      },
      'tie': {
        label: 'Toggle tie',
        onFailToast: 'Ties connect two adjacent notes of the same pitch (check accidentals or rests between them).',
        run: (w, id) => typeof sfToggleTie === 'function' ? sfToggleTie(w, id) : { ok: false, changed: false }
      }
    };

    function sameClefTarget(a, b) {
      if (!a || !b) return false;
      return a.partIndex === b.partIndex
        && a.measureIndex === b.measureIndex
        && (a.staff || 1) === (b.staff || 1)
        && a.kind === b.kind
        && (a.entryId || '') === (b.entryId || '');
    }

    function eraseClefTarget(target) {
      if (!target || !state.model || typeof sfRemoveMeasureClef !== 'function') return;
      if (target.kind === 'start') {
        showToast('Every staff needs a clef, so this one can’t be erased. Turn the eraser off and click it to change it.');
        return;
      }
      const working = sfCloneModel(state.model);
      const ok = sfRemoveMeasureClef(working, {
        partIndex: target.partIndex,
        measureIndex: target.measureIndex,
        staff: target.staff,
        kind: target.kind,
        entryId: target.entryId
      });
      if (!ok) {
        showToast('Could not remove that clef change.');
        return;
      }
      const label = target.label || 'clef';
      state.selectedClef = null;
      commitModelChange('Remove clef', working, target.measureIndex, null, false);
      showToast(`Removed ${label}.`);
    }

    function eraseRoadmapTarget(target) {
      if (!target || !state.model) return;
      const { measureIndex: mi, type, val, label } = target;
      const working = sfCloneModel(state.model);
      let ok = false;
      if (type === 'repeat-fwd' && typeof sfSetMeasureRepeat === 'function') {
        sfSetMeasureRepeat(working, mi, { fwd: false });
        ok = true;
      } else if (type === 'repeat-back' && typeof sfSetMeasureRepeat === 'function') {
        sfSetMeasureRepeat(working, mi, { back: 0 });
        ok = true;
      } else if (type === 'ending' && typeof sfSetMeasureEnding === 'function') {
        ok = !!sfSetMeasureEnding(working, mi, '');
      } else if (type === 'mark' && typeof sfSetMeasureRoadmapMark === 'function') {
        ok = !!sfSetMeasureRoadmapMark(working, mi, val, false);
      }
      if (!ok) return;
      if (state.selectedRoadmap && state.selectedRoadmap.measureIndex === mi && state.selectedRoadmap.type === type && state.selectedRoadmap.val === val) {
        state.selectedRoadmap = null;
      }
      commitModelChange(`Remove ${label || type} m. ${mi + 1}`, working, mi, null, false);
      showToast(`Removed ${label || type} from m. ${mi + 1}.`);
    }

    function getSelectedBarEntryIds(opts) {
      const o = opts || {};
      const model = state.model;
      if (!model || !Array.isArray(model.parts)) return [];
      const cr = state.copyRange;
      const activeMi = state.activeMeasure || 0;
      const hasRange = !!(cr && cr.end >= cr.start && activeMi >= cr.start && activeMi <= cr.end);
      const rStart = hasRange ? cr.start : activeMi;
      const rEnd = hasRange ? cr.end : activeMi;
      const selStaves = (state.selectedStaves && state.selectedStaves.length)
        ? state.selectedStaves
        : [{ partIndex: state.selectedPartIndex || 0, staff: state.selectedStaff || 1 }];
      const ids = [];
      for (const s of selStaves) {
        const part = model.parts[s.partIndex];
        if (!part) continue;
        const isGrand = (part.staves || 1) > 1;
        for (let mi = rStart; mi <= rEnd; mi++) {
          const m = part.measures && part.measures[mi];
          if (!m || !Array.isArray(m.entries)) continue;
          for (const en of m.entries) {
            if (!en || (en.kind !== 'note' && en.kind !== 'rest') || en.isGrace) continue;
            if (isGrand && (en.staff || 1) !== s.staff) continue;
            if (o.pitchedOnly && (en.isRest || en.spoken)) continue;
            if (!o.includeMeasureRests && en.isRest && en.measureRest) continue;
            ids.push(en.id);
          }
        }
      }
      return ids;
    }

    function applyToolbarEdit(act, val) {
      if (!state.model) return;

      if (act === 'copy-all') { doCopyMeasures('all'); return; }
      if (act === 'copy-rhythm') { doCopyMeasures('rhythm'); return; }
      if (act === 'paste') { doPasteMeasures(); return; }

      if (act === 'spoken' && (state.noteRangeIds || []).length > 1 && typeof sfSetSpokenEntries === 'function') {
        const working = sfCloneModel(state.model);
        const res = sfSetSpokenEntries(working, state.noteRangeIds.slice(), null);
        if (!res || !res.ok || !res.changed) {
          showToast('No sung or spoken notes in the selection.');
          return;
        }
        commitModelChange(res.spoken ? 'Mark selection spoken' : 'Mark selection sung', working, state.activeMeasure, state.selectedNoteId, false);
        showToast(`Marked ${res.count} note${res.count === 1 ? '' : 's'} as ${res.spoken ? 'spoken' : 'sung'}.`);
        return;
      }

      if (act === 'spoken' && ((state.copyRange && state.copyRange.end > state.copyRange.start) || !state.selectedNoteId)) {
        if (typeof sfSetSpokenRange !== 'function') return;
        const cr = state.copyRange;
        const rStart = cr ? cr.start : (state.activeMeasure || 0);
        const rEnd = cr ? cr.end : (state.activeMeasure || 0);
        const targets = state.selectedStaves?.length
          ? state.selectedStaves
          : [{ partIndex: state.selectedPartIndex || 0, staff: state.selectedStaff || 1 }];
        const working = sfCloneModel(state.model);
        const res = sfSetSpokenRange(working, targets, rStart, rEnd);
        if (!res || !res.ok || !res.changed) {
          showToast('No sung or spoken notes found in the selected measures.');
          return;
        }
        commitModelChange(res.spoken ? 'Mark passage spoken' : 'Mark passage sung', working, rStart, null, false);
        const rangeLbl = rStart === rEnd ? `m. ${rStart + 1}` : `m. ${rStart + 1}–${rEnd + 1}`;
        showToast(`Marked ${res.count} note${res.count === 1 ? '' : 's'} in ${rangeLbl} as ${res.spoken ? 'spoken' : 'sung'}.`);
        return;
      }

      if (act === 'clear-bar') {
        const working = sfCloneModel(state.model);
        const targets = val?.targets || (state.selectedStaves && state.selectedStaves.length
          ? state.selectedStaves
          : [{ partIndex: state.selectedPartIndex || 0, staff: state.selectedStaff || 1 }]);
        const bars = val?.targets ? val : state.copyRange && !state.selectedNoteId && state.copyRange.end > state.copyRange.start
          ? state.copyRange
          : { start: state.activeMeasure || 0, end: state.activeMeasure || 0 };
        const count = bars.end - bars.start + 1;
        const { cleared, firstId } = sfClearBars(working, targets, bars.start, bars.end);
        if (!cleared) return;
        const picked = state.barsPicked;
        clearSelection();
        // Bars chosen on the staff stay chosen, so it is clear what was emptied.
        commitModelChange(
          count > 1 ? `Clear ${count} bars` : targets.length > 1 ? `Clear ${targets.length} staves` : 'Clear measure',
          working,
          state.activeMeasure || 0,
          picked || count > 1 ? null : firstId,
          false
        );
        if (count > 1) showToast(`Emptied ${count} bars. Undo brings them back.`);
        return;
      }

      if (act === 'lyric') {
        const target = getLyricStartTarget();
        if (target) openInlineLyricEditor(target.noteId, target.verse);
        return;
      }

      if (act === 'move-verse') {
        moveVerse(...val.split(':').map(Number));
        return;
      }

      if (act === 'suggest-lyrics') {
        matchReviewLyrics(true);
        return;
      }

      if (act === 'toggle-auto-suggest') {
        state.autoSuggestLyrics = !state.autoSuggestLyrics;
        if (state.autoSuggestLyrics && state.jobId && client && !state.lyricPass && !state.lyricSuggestions.size) {
          matchReviewLyrics(true, { silent: true });
        }
        renderEditBar();
        const input = host.querySelector('#sf-inline-in');
        if (input) resizeLyricInput(input);
        showToast(state.autoSuggestLyrics ? 'Auto-suggest lyrics on.' : 'Auto-suggest lyrics off.');
        return;
      }

      if (act === 'accept-lyric-bar') {
        const working = sfCloneModel(state.model);
        const selFound = state.selectedNoteId ? sfFindEntry(working, state.selectedNoteId) : null;
        const pi = state.inlineEditor?.kind === 'lyric' ? state.inlineEditor.partIndex : (selFound?.partIndex ?? (state.selectedPartIndex || 0));
        const mi = state.inlineEditor?.kind === 'lyric' ? state.inlineEditor.measureIndex : (selFound?.measureIndex ?? (state.activeMeasure || 0));
        const staff = selFound ? (selFound.entry.staff || 1) : (state.selectedStaff || 1);
        const voice = selFound ? (selFound.entry.voice || '1') : (state.activeVoice || '1');
        const verse = state.inlineEditor?.kind === 'lyric' ? (state.inlineEditor.verse || 1) : (state.selectedLyricVerse || 1);
        const m = working.parts?.[pi]?.measures?.[mi];
        if (!m || typeof sfMeasureSungNotes !== 'function') return;
        const sung = sfMeasureSungNotes(m, staff, voice);
        let filled = 0;
        for (const n of sung) {
          const info = sfGetNoteLyricInfo(n, verse);
          if ((info.text && info.text.trim()) || info.extend) continue;
          const sug = lookupVisionLyric(n, verse, { part: working.parts[pi], measure: m })
            || (typeof sfSuggestLyricFromScoreContext === 'function' ? sfSuggestLyricFromScoreContext(working, n.id, verse) : null);
          if (!sug || !sug.text || !sug.text.trim()) continue;
          const r = sfSetNoteLyric(working, n.id, sug.text, {
            verse,
            hyphen: ['begin', 'middle'].includes(sug.syllabic),
            extend: !!sug.extend,
            skipNormalize: true
          });
          if (r?.changed) filled++;
        }
        if (!filled) {
          showToast('No suggested lyrics left to fill in this bar.');
          return;
        }
        if (typeof sfNormalizeVerseSyllabics === 'function') sfNormalizeVerseSyllabics(working, pi, staff, voice, verse);
        let propRes = null;
        let propagated = null;
        if (typeof sfPropagateMeasureLyricsToMatchingParts === 'function') {
          propagated = sfCloneModel(working);
          propRes = sfPropagateMeasureLyricsToMatchingParts(propagated, pi, mi, {
            staff, voice, verse, lookupVision: lookupVisionLyric, requireComplete: true
          });
        }
        const fillLabel = `Fill ${filled} lyric syllable${filled === 1 ? '' : 's'}`;
        closeInlineEditor();
        if (propRes?.changed) {
          state.history.push(fillLabel, working);
          state.model = state.history.current();
          saveCurrentHistoryUiSnapshot();
          commitModelChange(`Fill matching parts · m. ${mi + 1}`, propagated, mi, state.selectedNoteId, false);
          showToast(formatPropToast(`m. ${mi + 1}`, propRes.filledParts, propRes.skippedConflict));
        } else {
          commitModelChange(fillLabel, working, mi, state.selectedNoteId, false);
          showToast(propRes?.skippedConflict?.length
            ? formatPropToast(`m. ${mi + 1}`, [], propRes.skippedConflict)
            : `Filled ${filled} suggested syllable${filled === 1 ? '' : 's'} in m. ${mi + 1}.`);
        }
        return;
      }

      if (act === 'accept-lyric') {
        host.querySelector('#sf-inline-in')?.dispatchEvent(new Event('sf-accept-lyric'));
        return;
      }

      if (act === 'text') {
        openInlineTextEditor(state.selectedDirId || null);
        return;
      }

      if (act === 'text-placement' && (val === 'above' || val === 'below')) {
        const working = sfCloneModel(state.model);
        let res = null;
        if (state.selectedDirId && typeof sfSetDirectionPlacement === 'function') {
          res = sfSetDirectionPlacement(working, state.selectedDirId, val);
        } else {
          const targetId = state.selectedLyricNoteId || state.selectedNoteId;
          const v = state.selectedLyricVerse || 1;
          if (targetId && typeof sfSetLyricPlacement === 'function') {
            res = sfSetLyricPlacement(working, targetId, val, { verse: v });
          }
        }
        if (res?.ok && res.changed) {
          commitModelChange(`Place text ${val}`, working, state.activeMeasure, state.selectedNoteId, false);
        }
        return;
      }

      if (act === 'clear-header') {
        clearAllHeaderTexts();
        return;
      }

      if (act === 'clear-lyrics') {
        const working = sfCloneModel(state.model);
        const removed = sfClearAllLyrics(working);
        if (removed > 0) {
          const lbl = `Cleared ${removed} lyric syllable${removed === 1 ? '' : 's'}`;
          commitModelChange(lbl, working, state.activeMeasure, null, false);
          showToast(`${lbl} — Undo anytime`);
        }
        return;
      }

      if (act === 'copy-lyrics-parts') {
        if (typeof sfPropagatePartLyricsToMatchingParts !== 'function') return;
        const verse = state.inlineEditor?.kind === 'lyric'
          ? (state.inlineEditor.verse || 1)
          : (state.selectedLyricVerse || 1);
        if (state.inlineEditor?.kind === 'lyric') commitAndCloseInlineEditor();
        const working = sfCloneModel(state.model);
        const selFound = state.selectedNoteId ? sfFindEntry(working, state.selectedNoteId) : null;
        const pi = selFound ? selFound.partIndex : (state.selectedPartIndex || 0);
        const staff = selFound ? (selFound.entry.staff || 1) : (state.selectedStaff || 1);
        const voice = selFound ? (selFound.entry.voice || '1') : (state.activeVoice || '1');
        const res = sfPropagatePartLyricsToMatchingParts(working, pi, {
          staff,
          voice,
          verse,
          lookupVision: lookupVisionLyric,
          requireComplete: true
        });
        if (!res.ok) {
          showToast('Select a vocal part to copy lyrics to matching parts.');
          return;
        }
        if (res.changed) {
          const mLbl = res.measuresFilled === 1 ? '1 bar of' : `${res.measuresFilled} bars of`;
          commitModelChange('Copy lyrics to matching parts', working, undefined, state.selectedNoteId, false);
          showToast(formatPropToast(mLbl, res.filledParts, res.skippedConflict));
        } else if (res.skippedConflict.length) {
          showToast(formatPropToast('this part', [], res.skippedConflict));
        } else {
          showToast('No matching-rhythm vocal parts needed updating.');
        }
        return;
      }

      if (act === 'del') {
        if (state.selectedGapId) {
          if (state.freshGapIds?.includes(state.selectedGapId)) removeFreshGaps();
          else removeGapById(state.selectedGapId);
        } else if (state.selectedClef) {
          eraseClefTarget(state.selectedClef);
        } else if (state.selectedRoadmap) {
          eraseRoadmapTarget(state.selectedRoadmap);
        } else if (state.selectedHeaderText) {
          eraseHeaderText(state.selectedHeaderText);
        } else if (state.selectedTieId) {
          eraseTie(state.selectedTieId);
        } else if (state.selectedLyricNoteId) {
          eraseLyric(state.selectedLyricNoteId, state.selectedLyricVerse || 1);
          state.selectedLyricNoteId = null;
          state.selectedLyricVerse = 1;
        } else if (state.selectedDirId) {
          eraseDirection(state.selectedDirId);
        } else if ((state.noteRangeIds || []).length > 1) {
          const working = sfCloneModel(state.model);
          const sortedFound = state.noteRangeIds.map(id => sfFindEntry(working, id)).filter(Boolean)
            .sort((a, b) => a.measureIndex - b.measureIndex || (a.entry.onsetQ || 0) - (b.entry.onsetQ || 0));
          const leftEntry = sortedFound[0]?.entry;
          const rightEntry = sortedFound[sortedFound.length - 1]?.entry;
          const nextRight = (rightEntry && typeof sfGetNextEntryAfterDelete === 'function')
            ? sfGetNextEntryAfterDelete(working, rightEntry.id).nextId
            : null;
          const prevLeft = (leftEntry && typeof sfGetNextEntryAfterDelete === 'function')
            ? sfGetNextEntryAfterDelete(working, leftEntry.id).prevId
            : null;
          let removed = 0;
          for (const id of state.noteRangeIds.slice().reverse()) {
            const r = sfRemoveEntry(working, id, { editMode: state.editMode });
            if (r && r.ok && r.changed) removed++;
          }
          if (removed > 0) {
            const deletedIds = state.noteRangeIds;
            const selectAfter = selectionAfterDelete(working, deletedIds, nextRight, prevLeft);
            state.noteRangeIds = [];
            state.noteRangeAnchorId = null;
            const nf = selectAfter ? sfFindEntry(working, selectAfter) : null;
            if (nf) {
              state.activeMeasure = nf.measureIndex;
              state.selectedPartIndex = nf.partIndex;
              state.selectedStaff = nf.entry.staff || 1;
              state.activeVoice = String(nf.entry.voice || '1');
              state.selectedStaves = [{ partIndex: nf.partIndex, staff: state.selectedStaff }];
              updateCopyRange(nf.partIndex, state.selectedStaff, nf.measureIndex, false);
            }
            commitDelete(`Remove ${removed} item${removed === 1 ? '' : 's'}`, working, nf ? nf.measureIndex : state.activeMeasure, deletedIds, selectAfter);
          }
        } else if (state.selectedNoteId) {
          eraseEntryById(state.selectedNoteId);
        }
        return;
      }

      if (act === 'toggle-rest' && state.selectedGapId) {
        fillGapById(state.selectedGapId);
        return;
      }
      const hasBarSelection = !state.selectedNoteId && !state.selectedGapId && !state.selectedDirId &&
        !state.selectedTieId && !state.selectedLyricNoteId && !state.selectedHeaderText &&
        !state.selectedRoadmap && !state.selectedClef;
      const MULTI_NOTE_OPS = new Set(['dur', 'dot', 'step', 'semi', 'oct', 'letter', 'acc', 'respell', 'toggle-rest', 'tuplet', 'tie']);
      const PITCHED_MULTI_OPS = new Set(['step', 'semi', 'oct', 'letter', 'acc', 'respell', 'tie']);
      const barTargetIds = (hasBarSelection && state.mode !== 'input' && MULTI_NOTE_OPS.has(act))
        ? getSelectedBarEntryIds({ pitchedOnly: PITCHED_MULTI_OPS.has(act) })
        : [];
      if ((act === 'dur' || act === 'dot' || act === 'acc') && (state.mode === 'input' || (hasBarSelection && barTargetIds.length === 0))) {
        if (act === 'dur') {
          state.inputDuration = val;
          if (state.mode !== 'input') { setToolMode('input'); return; }
        } else if (act === 'dot') {
          state.inputDotted = !state.inputDotted;
        } else if (act === 'acc') {
          state.inputAccidental = state.inputAccidental === val ? null : val;
        }
        renderEditBar();
        return;
      }

      const op = TOOLBAR_NOTE_OPS[act];
      if (!op) return;
      const batchIds = (MULTI_NOTE_OPS.has(act) && (state.noteRangeIds || []).length > 1)
        ? state.noteRangeIds.slice()
        : (barTargetIds.length > 0 ? barTargetIds : null);
      if (batchIds) {
        const working = sfCloneModel(state.model);
        let changed = 0;
        let firstFound = null;
        const available = new Set(batchIds);
        let label;
        for (const id of batchIds) {
          if (!available.has(id)) continue;
          const f = sfFindEntry(working, id);
          if (!f) continue;
          if ((act === 'dot' || act === 'dur') && f.entry.isChord) continue;
          if (act === 'tie' && !available.has(sfCanTieNext(working, id).nextId)) continue;
          if (!firstFound) firstFound = f;
          const editLabel = typeof op.label === 'function' ? op.label(f, val) : op.label;
          const r = runNotationEdit(working, act, op, val, f, available);
          if (r?.doesNotFit) return;
          if (r && r.ok && r.changed) {
            label ??= editLabel;
            changed += r.groupIds?.length || 1;
            for (const groupId of r.groupIds || []) available.delete(groupId);
          }
        }
        if (!changed || !firstFound) {
          if (op.onFailToast) showToast(op.onFailToast);
          return;
        }
        const shouldPreview = typeof op.preview === 'function' ? op.preview(firstFound) : !!op.preview;
        commitModelChange(`${label} (${changed} note${changed === 1 ? '' : 's'})`, working, firstFound.measureIndex, state.selectedNoteId, shouldPreview);
        return;
      }
      const effectiveNoteId = state.selectedNoteId || (op.allowBarSelection ? resolveBarInsertTarget(state.model) : null);
      if (!effectiveNoteId) {
        if (act.startsWith('ins-')) showToast('Select a note, rest, or voice to choose where to insert.');
        return;
      }
      const found = sfFindEntry(state.model, effectiveNoteId);
      if (!found) return;

      const working = sfCloneModel(state.model);
      const targetId = effectiveNoteId;
      const res = runNotationEdit(working, act, op, val, sfFindEntry(working, targetId));
      if (res?.doesNotFit) return;
      if (!res) return;
      if (!res.ok || !res.changed) {
        if (op.onFailToast) showToast(op.onFailToast);
        return;
      }
      const label = typeof op.label === 'function' ? op.label(found, val) : op.label;
      const nextSelectId = op.selectResult && res.entry?.id ? res.entry.id : targetId;
      const shouldPreview = typeof op.preview === 'function' ? op.preview(found) : !!op.preview;
      commitModelChange(label, working, found.measureIndex, nextSelectId, shouldPreview);
    }

    function runNotationEdit(working, act, op, val, found, available) {
      const { entry, partIndex, measureIndex } = found;
      const insert = act.startsWith('ins-');
      const check = state.editMode === 'entry' && (insert || ['dur', 'dot', 'tuplet'].includes(act));
      const before = check && sfMeasureVoiceSum(working, partIndex, measureIndex, entry.staff, entry.voice);
      const result = check && act === 'ins-note' && entry.isRest
        ? sfRestToNote(working, entry.id)
        : op.run(working, entry.id, val, found, available);
      if (!check || !result?.ok || !result.changed) return result;
      const lastId = result.groupIds?.at(-1);
      const target = (lastId && sfFindEntry(working, lastId)?.entry) || result.entry || entry;
      if (sfFitScoreEntry(working, target, before, true)) return result;
      showToast('This edit does not fit in the voice. Shorten it or switch to Freeform Repair.');
      return { doesNotFit: true };
    }

    // ---------- Inline Lyric & Direction Text Editor
    function measureHasPitchedNote(measureIndex, partIndex, staff) {
      const m = state.model?.parts?.[partIndex]?.measures?.[measureIndex];
      if (!m || !Array.isArray(m.entries)) return false;
      const st = staff || 1;
      return m.entries.some(e =>
        e && e.kind === 'note' && !e.isRest && !e.isChord && !e.isGrace && !e.isCue && (e.staff || 1) === st
      );
    }

    function getLyricStartTarget() {
      if (!state.model) return null;
      if (state.selectedLyricNoteId) {
        const lf = sfFindEntry(state.model, state.selectedLyricNoteId);
        if (lf && lf.entry.kind === 'note' && !lf.entry.isRest) {
          const head = chordBaseEntry(lf) || lf.entry;
          return { noteId: head.id, verse: Math.max(1, Math.trunc(Number(state.selectedLyricVerse) || 1)) };
        }
      }
      if (state.selectedNoteId) {
        const nf = sfFindEntry(state.model, state.selectedNoteId);
        if (nf && nf.entry.kind === 'note' && !nf.entry.isRest) {
          const head = chordBaseEntry(nf) || nf.entry;
          return { noteId: head.id, verse: Math.max(1, Math.trunc(Number(state.selectedLyricVerse) || 1)) };
        }
      }
      const pi = state.selectedPartIndex || 0;
      const st = state.selectedStaff || 1;
      const m = state.model.parts?.[pi]?.measures?.[state.activeMeasure || 0];
      const first = m?.entries?.find(e =>
        e && e.kind === 'note' && !e.isRest && !e.isChord && !e.isGrace && !e.isCue && (e.staff || 1) === st
      );
      if (first) return { noteId: first.id, verse: 1 };
      return null;
    }

    function resolveBarInsertTarget(model) {
      if (!model) return null;
      const pi = state.selectedPartIndex || 0;
      const st = state.selectedStaff || 1;
      const m = model.parts?.[pi]?.measures?.[state.activeMeasure || 0];
      if (!m || !Array.isArray(m.entries)) return null;
      const anchors = m.entries.filter(e =>
        (e.kind === 'note' || e.kind === 'rest') && !e.isGrace && !e.isChord && (e.staff || 1) === st
      );
      const voices = new Set(anchors.map(e => String(e.voice || '1')));
      return voices.size === 1 ? anchors[0].id : null;
    }

    function noteElement(noteId) {
      return noteId ? host.querySelector(`#sf-osmd [data-sf-note="${CSS.escape(noteId)}"]`) : null;
    }

    // Moves the view only as far as it takes to see the note, with room for the word under it.
    // Never centres it: that throws the teacher's place away.
    function scrollNoteIntoView(noteId) {
      const scrollEl = host.querySelector('#sf-score-scroll');
      const noteEl = noteElement(noteId);
      if (!scrollEl || !noteEl) return;
      const view = scrollEl.getBoundingClientRect(), note = noteEl.getBoundingClientRect();
      // slack: how close to the edge still counts as seen.   gap: the room left once it does have to move.
      const move = (start, end, from, to, slack, gap) => {
        if (start >= from + slack && end <= to - slack) return 0;
        return start < from + slack ? start - from - gap : Math.min(end - to + gap, start - from - gap);
      };
      const left = move(note.left, note.right, view.left, view.left + scrollEl.clientWidth, 4, 60);
      const top = move(note.top, note.bottom, view.top, view.top + scrollEl.clientHeight - 50, 4, 40);
      if (left || top) scrollEl.scrollBy({ left, top });
    }

    function noteOnScreen(noteId) {
      const view = host.querySelector('#sf-score-scroll')?.getBoundingClientRect();
      const note = noteElement(noteId)?.getBoundingClientRect();
      if (!view || !note) return false;
      const x = note.left + note.width / 2, y = note.top + note.height / 2;
      return x > view.left && x < view.right && y > view.top && y < view.bottom;
    }

    // What to select after a delete: the next note, or whatever is left on screen, so the view stays still.
    // Never a note somewhere else: that would turn the page. A deleted note that became a rest keeps its id.
    function selectionAfterDelete(working, deletedIds, nextId, prevId) {
      return [nextId, ...deletedIds, prevId].find(id =>
        ['note', 'rest'].includes(sfFindEntry(working, id)?.entry.kind) && noteOnScreen(id)) || null;
    }

    // Selects the hidden gap a delete left (it keeps the note's id), so Delete again closes it up.
    function commitDelete(label, working, measureIdx, deletedIds, selectAfter) {
      const gaps = deletedIds.map(id => findGapById(working, id)).filter(Boolean);
      const gap = gaps[0];
      if (gap) {
        state.selectedGapId = gap.id;
        state.activeMeasure = measureIdx = gap.measureIndex;
        state.selectedPartIndex = gap.partIndex;
        state.selectedStaff = gap.staff;
        state.activeVoice = gap.voice;
        state.selectedStaves = [{ partIndex: gap.partIndex, staff: gap.staff }];
        updateCopyRange(gap.partIndex, gap.staff, gap.measureIndex, false);
      }
      commitModelChange(label, working, measureIdx, gap ? null : selectAfter, false);
      state.freshGapIds = gaps.map(g => g.id);
    }

    // The second Delete: closes every gap the first one left, without asking, and selects what comes next.
    function removeFreshGaps() {
      const working = sfCloneModel(state.model);
      const gaps = state.freshGapIds.map(id => findGapById(working, id)).filter(Boolean)
        .sort((a, b) => a.measureIndex - b.measureIndex || a.entryIndex - b.entryIndex);
      if (!gaps.length) return;
      const [{ partIndex, measureIndex, entryIndex, staff, voice }] = gaps;
      const shifts = gaps.some(g => g.hasFollowingInVoice);
      // Last first: taking one out renumbers the ones after it.
      for (const g of gaps.reverse()) sfRemoveGap(working, g.id, { forceShift: true });
      const next = working.parts[partIndex].measures[measureIndex].entries.slice(entryIndex).find(e =>
        ['note', 'rest'].includes(e.kind) && (e.staff || 1) === staff && String(e.voice || '1') === String(voice));
      state.selectedGapId = null;
      commitModelChange('Remove hidden gap', working, measureIndex, next && noteOnScreen(next.id) ? next.id : null, false);
      if (shifts) showToast('Later notes in this bar moved earlier. Undo with ⌘Z.');
    }

    function getLyricInfoSafe(entry, verse) {
      if (typeof sfGetNoteLyricInfo === 'function') return sfGetNoteLyricInfo(entry, verse);
      const raw = typeof sfGetNoteLyric === 'function' ? sfGetNoteLyric(entry, verse) : '';
      const hasHyphen = raw.length > 1 && raw.endsWith('-');
      return { text: hasHyphen ? raw.slice(0, -1) : raw, syllabic: hasHyphen ? 'begin' : (raw ? 'single' : null), extend: false, hasHyphen };
    }

    function formatLyricForInput(entry, verse) {
      const info = getLyricInfoSafe(entry, verse);
      if (!info.text) return '';
      return info.hasHyphen ? (info.text + '-') : info.text;
    }

    function insertAtCaret(input, ch) {
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? input.value.length;
      const val = input.value;
      input.value = val.slice(0, start) + ch + val.slice(end);
      const pos = start + ch.length;
      input.setSelectionRange(pos, pos);
    }

    function openInlineLyricEditor(noteId, verse) {
      const found = sfFindEntry(state.model, noteId);
      if (!found || found.entry.isRest) return;
      const head = chordBaseEntry(found) || found.entry;
      const v = Math.max(1, Math.trunc(Number(verse || state.selectedLyricVerse) || 1));
      state.selectedLyricNoteId = head.id;
      state.selectedLyricVerse = v;
      state.selectedNoteId = head.id;
      state.activeMeasure = found.measureIndex;
      const info = getLyricInfoSafe(head, v);
      expandToolsNow();
      state.inlineEditor = {
        kind: 'lyric',
        targetId: head.id,
        measureIndex: found.measureIndex,
        partIndex: found.partIndex,
        verse: v,
        initialInfo: Object.assign({}, info)
      };
      renderInlinePill(formatLyricForInput(head, v), '', 'select');
      if (state.autoSuggestLyrics && state.jobId && client && !state.lyricPass) {
        const curXml = sfExportMusicXml(state.model);
        if (curXml !== state.lyricSuggestionsXml && curXml !== state.lyricSuggestionsAttemptedXml) {
          matchReviewLyrics(true, { silent: true });
        }
      }
    }

    function openInlineTextEditor(dirId) {
      const found = dirId ? sfFindEntry(state.model, dirId) : null;
      const initial = found && typeof sfGetDirectionText === 'function' ? sfGetDirectionText(found.entry) : '';
      expandToolsNow();
      state.inlineEditor = {
        kind: 'dir',
        targetId: dirId || null,
        measureIndex: found ? found.measureIndex : (state.activeMeasure || 0),
        partIndex: found ? found.partIndex : (state.selectedPartIndex || 0)
      };
      renderInlinePill(initial, 'e.g. mf, rit., dolce…', 'select');
    }

    function applyCaretMode(input, caretMode) {
      if (!input) return;
      // The lyric box is still at its old spot here; scrollNoteIntoView follows it instead of the browser.
      input.focus({ preventScroll: state.inlineEditor?.kind === 'lyric' });
      const len = input.value.length;
      if (caretMode === 'start') {
        input.setSelectionRange(0, 0);
      } else if (caretMode === 'end') {
        input.setSelectionRange(len, len);
      } else {
        input.setSelectionRange(0, len);
      }
    }

    function syncLyricPillInPlace(nextId, nextVerse, caretMode) {
      const pill = host.querySelector('#sf-inline-pill');
      const input = pill?.querySelector('#sf-inline-in');
      const found = sfFindEntry(state.model, nextId);
      if (!pill || !input || !found) return false;
      sfHideLyricShiftOffer(pill);
      const v = Math.max(1, Math.trunc(Number(nextVerse) || 1));
      const prevMi = state.inlineEditor?.measureIndex;
      const info = getLyricInfoSafe(found.entry, v);
      state.inlineEditor = {
        kind: 'lyric',
        targetId: nextId,
        measureIndex: found.measureIndex,
        partIndex: found.partIndex,
        verse: v,
        initialInfo: Object.assign({}, info)
      };
      state.selectedLyricNoteId = nextId;
      state.selectedLyricVerse = v;
      state.selectedNoteId = nextId;
      state.activeMeasure = found.measureIndex;
      if (state.saveGate) state.saveGate.visitMeasure(found.measureIndex);

      input.setAttribute('aria-label', `Lyric syllable (verse ${v})`);
      input.value = formatLyricForInput(found.entry, v);
      resizeLyricInput(input);
      renderEditBar();
      applyCaretMode(input, caretMode || 'select');
      applySelectionHighlight();
      updateMeasureOverlays();
      if (prevMi !== found.measureIndex) syncOriginalToMeasure(found.measureIndex);
      positionInlinePill();
      scrollNoteIntoView(nextId);
      if (state.autoSuggestLyrics && state.jobId && client && !state.lyricPass && !state.lyricSuggestions.size) {
        const curXml = sfExportMusicXml(state.model);
        if (curXml !== state.lyricSuggestionsXml && curXml !== state.lyricSuggestionsAttemptedXml) {
          matchReviewLyrics(true, { silent: true });
        }
      }
      return true;
    }

    // After a correction, offer to slide the rest of the phrase if it now looks a note early or late.
    function offerLyricShift(pill, noteId, verse, oldLyric, plan, prePropModel) {
      sfShowLyricShiftOffer(pill, plan.count, () => {
        const ed = state.inlineEditor;
        const base = prePropModel || state.model;
        const found = sfFindEntry(base, noteId);
        if (ed?.kind !== 'lyric' || !found) return;
        const working = sfCloneModel(base);
        if (!sfApplyLyricShift(working, noteId, plan, oldLyric, verse)) return;
        const renderPromise = commitModelChange('Shift lyrics', working, found.measureIndex, ed.targetId, false);
        syncLyricPillInPlace(ed.targetId, verse, 'select');
        renderPromise?.then?.(() => positionInlinePill());
      });
    }

    function getInlineLyricSuggestion(input) {
      const ed = state.inlineEditor;
      if (!state.autoSuggestLyrics || ed?.kind !== 'lyric' || !input || input.value || ed.initialInfo.text || ed.initialInfo.extend) return null;
      const suggestion = state.lyricSuggestions.get(`${ed.targetId}:${ed.verse}`);
      if (suggestion) {
        const found = sfFindEntry(state.model, ed.targetId);
        if (found && sfLyricSuggestionAnchor(found) === suggestion.anchor) return suggestion.lyric;
      }
      if (typeof sfSuggestLyricFromScoreContext === 'function') {
        return sfSuggestLyricFromScoreContext(state.model, ed.targetId, ed.verse);
      }
      return null;
    }

    function lookupVisionLyric(entry, verse, ctx) {
      if (!entry) return null;
      const suggestion = state.lyricSuggestions.get(`${entry.id}:${verse}`);
      if (!suggestion) return null;
      let anchor = null;
      if (ctx?.part && ctx?.measure && typeof sfLyricSuggestionAnchor === 'function') {
        anchor = sfLyricSuggestionAnchor({ part: ctx.part, measure: ctx.measure, entry });
      } else {
        const found = sfFindEntry(state.model, entry.id);
        anchor = found && typeof sfLyricSuggestionAnchor === 'function' ? sfLyricSuggestionAnchor(found) : null;
      }
      return anchor === suggestion.anchor ? suggestion.lyric : null;
    }

    function countVocalLines(model) {
      if (!model?.parts?.length) return 0;
      const kbdRe = /\b(piano|pno\.?|keyboard|keys|organ|accomp(?:animent)?|harp|harpsichord|celesta|synth|reduction)\b/i;
      const choirRe = /\b(soprano|alto|tenor|bass|baritone|mezzo|treble|sop\.?|alt\.?|ten\.?|choir|choral|vocal|voice|voices|satb|ssa|ssaa|ttbb|sab|sa|tb|unison|solo|chorus|ensemble|cantor)\b/i;
      let count = 0;
      for (const part of model.parts) {
        if (!part) continue;
        const name = String(part.name || '');
        const isKbd = typeof sfIsKeyboardPart === 'function'
          ? sfIsKeyboardPart(part, 'auto')
          : (kbdRe.test(name) || ((part.staves || 1) >= 2 && !choirRe.test(name)));
        if (!isKbd) count += Math.max(1, part.staves || 1);
      }
      return count;
    }

    function formatPropToast(measureLabel, filledParts, skippedConflict) {
      const fNames = (filledParts || []).map(p => p.name).join(', ');
      const sNames = (skippedConflict || []).map(p => p.name).join(', ');
      if (filledParts?.length && skippedConflict?.length) {
        return `Copied ${measureLabel} lyrics to ${fNames} (kept ${sNames} — scan read different text) — ⌘Z to undo.`;
      }
      if (filledParts?.length) {
        const agreed = filledParts.some(p => p.visionStatus === 'agreed');
        return `Copied ${measureLabel} lyrics to ${fNames} (${agreed ? 'matched rhythm & scan' : 'matching rhythm'}) — ⌘Z to undo.`;
      }
      if (skippedConflict?.length) {
        return `Kept ${sNames} separate in ${measureLabel} — scan read different lyrics.`;
      }
      return '';
    }

    function resizeLyricInput(input) {
      const suggestion = getInlineLyricSuggestion(input);
      const shortcuts = 'Space advances. Dash joins syllables. Underscore holds. Up and Down switch verses. Escape finishes.';
      input.placeholder = suggestion ? suggestion.text + (['begin', 'middle'].includes(suggestion.syllabic) ? '-' : '') : '';
      input.setAttribute('aria-description', suggestion ? `Suggested lyric: ${input.placeholder}. Tab accepts. ${shortcuts}` : shortcuts);
      input.style.setProperty('--sf-lyric-width', `${Math.max(2, Math.min(24, (input.value || input.placeholder).length + 0.7))}ch`);
      host.querySelectorAll('[data-sf-ed="accept-lyric"]').forEach(btn => {
        btn.disabled = !suggestion;
      });
    }

    function renderInlinePill(initialValue, placeholder, caretMode) {
      const pill = host.querySelector('#sf-inline-pill');
      if (!pill || !state.inlineEditor) return;

      if (state.inlineEditor.kind === 'lyric') {
        const v = state.inlineEditor.verse || 1;
        if (pill.dataset.sfKind === 'lyric' && pill.querySelector('#sf-inline-in')) {
          pill.hidden = false;
          syncLyricPillInPlace(state.inlineEditor.targetId, v, caretMode);
          return;
        }
        pill.hidden = false;
        pill.dataset.sfKind = 'lyric';
        pill.classList.add('is-lyric');
        pill.innerHTML = `<input type="text" id="sf-inline-in" value="${hEsc(initialValue)}"
          aria-label="Lyric syllable (verse ${v})" autocomplete="off" spellcheck="false">`;
        const input = pill.querySelector('#sf-inline-in');
        resizeLyricInput(input);
        input.addEventListener('input', () => resizeLyricInput(input));

        const parseInputLyric = (rawVal, overrides) => {
          const ov = overrides || {};
          const str = String(rawVal == null ? '' : rawVal);
          const trimAsciiWs = s => s.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
          const trimmed = trimAsciiWs(str);
          const hasExplicitHyphen = ov.hyphen !== undefined;
          const hasTrailingAsciiHyphen = !hasExplicitHyphen && trimmed.length > 1 && trimmed.endsWith('-');
          const hyphen = hasExplicitHyphen ? !!ov.hyphen : hasTrailingAsciiHyphen;
          const text = hasTrailingAsciiHyphen ? trimAsciiWs(trimmed.slice(0, -1)) : (hyphen && trimmed.length > 1 && trimmed.endsWith('-') ? trimAsciiWs(trimmed.slice(0, -1)) : trimmed);
          const extend = hyphen ? false : (ov.extend !== undefined ? !!ov.extend : (state.inlineEditor?.initialInfo?.extend && text === state.inlineEditor?.initialInfo?.text));
          return { text, hyphen, extend: !!extend };
        };

        const isLyricUnchanged = (parsed) => {
          const init = state.inlineEditor?.initialInfo;
          if (!init) return false;
          return init.text === parsed.text && !!init.hasHyphen === !!parsed.hyphen && !!init.extend === !!parsed.extend;
        };

        const commitLyricMove = (opts) => {
          const o = opts || {};
          const ed = state.inlineEditor;
          if (!ed || ed.kind !== 'lyric') return;

          const parsed = o.melisma ? null : parseInputLyric(input.value, o);
          const nextVerse = o.nextVerse != null ? Math.max(1, Math.trunc(o.nextVerse)) : ed.verse;
          let nextId = ed.targetId;
          if (o.nextId !== undefined) {
            nextId = o.nextId || ed.targetId;
          } else if (o.advanceDir) {
            nextId = sfGetNearbyLyricNoteId(state.model, ed.targetId, o.advanceDir, pageOfBar) || (o.closeIfEnd ? null : ed.targetId);
          }

          if (!o.melisma && isLyricUnchanged(parsed)) {
            if (o.close || !nextId) {
              closeInlineEditor();
              return;
            }
            if (nextId !== ed.targetId || nextVerse !== ed.verse) {
              syncLyricPillInPlace(nextId, nextVerse, o.caretMode || 'select');
            }
            return;
          }

          const oldLyric = (sfFindEntry(state.model, ed.targetId)?.entry.lyrics || [])
            .find(l => String(l.number || '1') === String(ed.verse)) || null;
          const working = sfCloneModel(state.model);
          let res;
          if (o.melisma && typeof sfSetLyricMelisma === 'function') {
            res = sfSetLyricMelisma(working, ed.targetId, ed.verse);
          } else if (typeof sfSetNoteLyric === 'function') {
            res = sfSetNoteLyric(working, ed.targetId, parsed.text, {
              verse: ed.verse,
              hyphen: parsed.hyphen,
              extend: parsed.extend
            });
          }
          const didChange = !!(res && res.changed);
          if (!didChange) {
            if (o.close || !nextId) {
              closeInlineEditor();
              return;
            }
            if (nextId !== ed.targetId || nextVerse !== ed.verse) {
              syncLyricPillInPlace(nextId, nextVerse, o.caretMode || 'select');
            }
            return;
          }

          const destId = o.close ? ed.targetId : (nextId || ed.targetId);
          const editLabel = o.melisma ? 'Set melisma' : 'Edit lyric';
          const shiftPlan = (o.melisma || typeof sfPlanLyricShift !== 'function')
            ? null
            : sfPlanLyricShift(working, ed.targetId, oldLyric?.text || '', ed.verse);
          let propRes = null;
          let propagated = null;
          const { entry, measure } = sfFindEntry(working, ed.targetId);
          const staff = entry.staff || 1;
          const voice = entry.voice || '1';
          const fillAfterMelisma = o.melisma && (
            sfMeasureSungNotes(measure, staff, voice).at(-1)?.id === ed.targetId ||
            (nextId !== ed.targetId && sfFindEntry(working, nextId)?.measureIndex !== ed.measureIndex)
          );
          if ((fillAfterMelisma || !o.melisma) && typeof sfPropagateMeasureLyricsToMatchingParts === 'function') {
            propagated = sfCloneModel(working);
            propRes = sfPropagateMeasureLyricsToMatchingParts(propagated, ed.partIndex, ed.measureIndex, {
              staff,
              voice,
              verse: ed.verse,
              lookupVision: lookupVisionLyric,
              requireComplete: o.melisma === true,
              edit: o.melisma ? null : { noteId: ed.targetId, previous: ed.initialInfo }
            });
          }
          let renderPromise;
          if (propRes?.changed) {
            state.history.push(editLabel, working);
            state.model = state.history.current();
            saveCurrentHistoryUiSnapshot();
            renderPromise = commitModelChange('Update matching parts', propagated, ed.measureIndex, destId, false);
            const names = propRes.filledParts.map(p => p.name).join(', ');
            showToast(`Updated lyrics in ${names}. Undo reverses the copy.`);
          } else {
            renderPromise = commitModelChange(editLabel, working, ed.measureIndex, destId, false);
            if (propRes?.skippedConflict?.length) {
              const cKey = `${ed.measureIndex}:${ed.verse}`;
              if (!state.lyricConflictToasted.has(cKey)) {
                state.lyricConflictToasted.add(cKey);
                showToast(formatPropToast(`m. ${ed.measureIndex + 1}`, [], propRes.skippedConflict));
              }
            }
          }
          if (o.close || !nextId) {
            closeInlineEditor();
            return;
          }
          syncLyricPillInPlace(destId, nextVerse, o.caretMode || 'select');
          if (shiftPlan && nextVerse === ed.verse) {
            offerLyricShift(pill, ed.targetId, ed.verse, oldLyric, shiftPlan, propRes?.changed ? working : null);
          }
          if (renderPromise && typeof renderPromise.then === 'function') {
            renderPromise.then(() => {
              if (state.inlineEditor?.kind === 'lyric') {
                positionInlinePill();
                scrollNoteIntoView(state.inlineEditor.targetId);
              }
            });
          }
        };

        const acceptSuggestion = (lyric) => {
          input.value = lyric.text;
          commitLyricMove({
            hyphen: ['begin', 'middle'].includes(lyric.syllabic),
            extend: lyric.extend,
            advanceDir: 1,
            closeIfEnd: true
          });
        };
        input.addEventListener('sf-accept-lyric', () => {
          const lyric = getInlineLyricSuggestion(input);
          if (lyric) acceptSuggestion(lyric);
        });
        input.addEventListener('sf-commit-close', () => {
          commitLyricMove({ close: true });
        });

        input.addEventListener('keydown', (e) => {
          const ed = state.inlineEditor;
          if (!ed || ed.kind !== 'lyric' || e.isComposing) return;

          if ((e.altKey || e.ctrlKey) && !e.metaKey && (e.code === 'Space' || e.key === ' ' || e.key === '\u00A0')) {
            e.preventDefault();
            e.stopPropagation();
            insertAtCaret(input, '\u00A0');
            resizeLyricInput(input);
            return;
          }
          if ((e.altKey || e.ctrlKey) && !e.metaKey && (e.code === 'Minus' || e.key === '-' || e.key === '\u2013')) {
            e.preventDefault();
            e.stopPropagation();
            insertAtCaret(input, '\u2011');
            resizeLyricInput(input);
            return;
          }
          if (e.metaKey || e.ctrlKey) return;

          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            commitLyricMove({ close: true });
          } else if (e.key === 'Enter' || e.key === 'ArrowDown') {
            e.preventDefault();
            e.stopPropagation();
            commitLyricMove({ nextVerse: ed.verse + 1, caretMode: 'select' });
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            e.stopPropagation();
            commitLyricMove({ nextVerse: Math.max(1, ed.verse - 1), caretMode: 'select' });
          } else if (e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            commitLyricMove({ advanceDir: e.shiftKey ? -1 : 1, caretMode: 'select' });
          } else if (e.key === '-') {
            e.preventDefault();
            e.stopPropagation();
            commitLyricMove({ hyphen: true, extend: false, advanceDir: 1, caretMode: 'select' });
          } else if (e.key === '_') {
            e.preventDefault();
            e.stopPropagation();
            if (input.value.trim() !== '') {
              commitLyricMove({ hyphen: false, extend: true, advanceDir: 1, caretMode: 'select' });
            } else {
              commitLyricMove({ melisma: true, advanceDir: 1, caretMode: 'select' });
            }
          } else if (e.key === 'ArrowLeft' && input.selectionStart === 0 && input.selectionEnd === 0) {
            e.preventDefault();
            e.stopPropagation();
            commitLyricMove({ advanceDir: -1, caretMode: 'end' });
          } else if (e.key === 'ArrowRight' && input.selectionStart === input.value.length && input.selectionEnd === input.value.length) {
            e.preventDefault();
            e.stopPropagation();
            commitLyricMove({ advanceDir: 1, caretMode: 'start' });
          } else if (e.key === 'Tab') {
            e.preventDefault();
            e.stopPropagation();
            const suggestion = !e.shiftKey && !e.altKey && getInlineLyricSuggestion(input);
            if (suggestion && !e.repeat) {
              acceptSuggestion(suggestion);
            }
          }
        });

        input.addEventListener('paste', (e) => {
          const ed = state.inlineEditor;
          if (!ed || ed.kind !== 'lyric' || typeof sfPasteLyricsFromNote !== 'function') return;
          const pasted = e.clipboardData?.getData('text') || '';
          if (!/[\s-]/.test(pasted)) return;
          e.preventDefault();
          e.stopPropagation();
          const working = sfCloneModel(state.model);
          const res = sfPasteLyricsFromNote(working, ed.targetId, pasted, ed.verse);
          if (!res || !res.ok || !res.changed) return;
          const lastId = res.lastEntryId || ed.targetId;
          const destId = (res.nextEntryId && sfGetNearbyLyricNoteId(working, lastId, 1, pageOfBar)) || lastId;
          const pasteLabel = `Paste ${res.count} lyric syllable${res.count === 1 ? '' : 's'}`;
          let propagated = null;
          const filledMap = new Map();
          const conflictMap = new Map();
          let measuresFilled = 0;
          let firstFilledMeasure = ed.measureIndex;
          let firstConflictMeasure = ed.measureIndex;
          let sawFilled = false;
          let sawConflict = false;
          if (typeof sfPropagateMeasureLyricsToMatchingParts === 'function' && typeof sfGetAdjacentLyricNoteId === 'function') {
            const touched = new Set([ed.measureIndex]);
            let walkId = ed.targetId;
            for (let step = 0; step < res.count + 2 && walkId; step++) {
              const wf = sfFindEntry(working, walkId);
              if (wf) touched.add(wf.measureIndex);
              if (walkId === res.lastEntryId) break;
              walkId = sfGetAdjacentLyricNoteId(working, walkId, 1);
            }
            const srcFound = sfFindEntry(working, ed.targetId);
            const srcStaff = srcFound?.entry?.staff || 1;
            const srcVoice = srcFound?.entry?.voice || '1';
            propagated = sfCloneModel(working);
            for (const mi of touched) {
              const pr = sfPropagateMeasureLyricsToMatchingParts(propagated, ed.partIndex, mi, {
                staff: srcStaff,
                voice: srcVoice,
                verse: ed.verse,
                lookupVision: lookupVisionLyric,
                requireComplete: true
              });
              if (pr.changed) {
                if (!sawFilled) { firstFilledMeasure = mi; sawFilled = true; }
                measuresFilled++;
              }
              for (const fp of pr.filledParts) {
                const key = `${fp.partIndex}:${fp.staff}`;
                if (!filledMap.has(key)) filledMap.set(key, fp);
                else if (fp.visionStatus === 'agreed') filledMap.get(key).visionStatus = 'agreed';
              }
              for (const sc of pr.skippedConflict) {
                if (!sawConflict) { firstConflictMeasure = mi; sawConflict = true; }
                const key = `${sc.partIndex}:${sc.staff}`;
                if (!conflictMap.has(key)) conflictMap.set(key, sc);
              }
            }
          }
          const filledParts = Array.from(filledMap.values());
          const skippedConflict = Array.from(conflictMap.values());
          let renderPromise;
          if (filledParts.length) {
            state.history.push(pasteLabel, working);
            state.model = state.history.current();
            saveCurrentHistoryUiSnapshot();
            renderPromise = commitModelChange('Fill matching parts', propagated, ed.measureIndex, destId, false);
            const mLbl = measuresFilled === 1 ? `m. ${firstFilledMeasure + 1}` : `${measuresFilled} bars of`;
            showToast(formatPropToast(mLbl, filledParts, skippedConflict));
          } else {
            renderPromise = commitModelChange(pasteLabel, working, ed.measureIndex, destId, false);
            if (skippedConflict.length) {
              const cKey = `${firstConflictMeasure}:${ed.verse}`;
              if (!state.lyricConflictToasted.has(cKey)) {
                state.lyricConflictToasted.add(cKey);
                showToast(formatPropToast(`m. ${firstConflictMeasure + 1}`, [], skippedConflict));
              }
            }
          }
          syncLyricPillInPlace(destId, ed.verse, 'select');
          if (renderPromise && typeof renderPromise.then === 'function') {
            renderPromise.then(() => {
              if (state.inlineEditor?.kind === 'lyric') {
                positionInlinePill();
                scrollNoteIntoView(state.inlineEditor.targetId);
              }
            });
          }
        });

        syncLyricPillInPlace(state.inlineEditor.targetId, v, caretMode);
        return;
      }

      pill.hidden = false;
      pill.dataset.sfKind = 'dir';
      pill.classList.remove('is-lyric');
      const existingDir = state.inlineEditor?.targetId ? sfFindEntry(state.model, state.inlineEditor.targetId)?.entry : null;
      let dirPlacement = (existingDir && typeof sfGetDirectionPlacement === 'function')
        ? sfGetDirectionPlacement(existingDir)
        : 'above';
      pill.innerHTML = `
        <input type="text" id="sf-inline-in" value="${hEsc(initialValue)}" placeholder="${hEsc(placeholder)}" autocomplete="off" spellcheck="false">
        <button type="button" id="sf-inline-place" title="Toggle above or below the staff">${dirPlacement === 'below' ? 'Below' : 'Above'}</button>
        <button type="button" class="primary" id="sf-inline-ok">OK</button>
        <button type="button" id="sf-inline-cancel">✕</button>
      `;
      positionInlinePill();

      const placeBtn = pill.querySelector('#sf-inline-place');
      placeBtn?.addEventListener('click', () => {
        dirPlacement = dirPlacement === 'above' ? 'below' : 'above';
        placeBtn.textContent = dirPlacement === 'below' ? 'Below' : 'Above';
        input.focus();
      });

      const input = pill.querySelector('#sf-inline-in');
      const commitDir = () => {
        const val = input.value;
        const ed = state.inlineEditor;
        if (!ed || ed.kind !== 'dir') return;
        const working = sfCloneModel(state.model);
        let res;
        if (ed.targetId && typeof sfEditDirectionText === 'function') {
          res = sfEditDirectionText(working, ed.targetId, val, { placement: dirPlacement });
        } else if (val.trim() && typeof sfAddDirectionText === 'function') {
          const noteF = state.selectedNoteId ? sfFindEntry(working, state.selectedNoteId) : null;
          res = sfAddDirectionText(working, ed.partIndex, ed.measureIndex, val, {
            onsetQ: noteF?.entry?.onsetQ ?? 0,
            staff: noteF?.entry?.staff ?? 1,
            placement: dirPlacement
          });
        } else {
          closeInlineEditor();
          return;
        }
        closeInlineEditor();
        if (res?.ok && res?.changed) {
          state.selectedDirId = res.entry?.id || null;
          commitModelChange('Edit text', working, ed.measureIndex, undefined, false);
        }
      };

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          commitDir();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closeInlineEditor();
        }
      });
      pill.querySelector('#sf-inline-ok').addEventListener('click', commitDir);
      pill.querySelector('#sf-inline-cancel').addEventListener('click', closeInlineEditor);

      applyCaretMode(input, 'select');
    }

    function positionInlinePill() {
      const pill = host.querySelector('#sf-inline-pill');
      const stage = host.querySelector('#sf-score-stage');
      if (!pill || !stage || !state.inlineEditor) return;

      const sr = stage.getBoundingClientRect();
      stage.querySelector('.sf-lyric-being-edited')?.classList.remove('sf-lyric-being-edited');
      let left = 24;
      let top = 40;

      if (state.inlineEditor.kind === 'lyric' && state.inlineEditor.targetId) {
        const { targetId, partIndex, measureIndex, verse } = state.inlineEditor;
        const id = CSS.escape(targetId);
        const el = stage.querySelector(`[data-sf-note="${id}"]`);
        if (el) {
          const note = (el.querySelector('.vf-notehead') || el).getBoundingClientRect();
          const lyric = stage.querySelector(`[data-sf-lyric="${id}"][data-sf-lyric-verse="${verse}"]`);
          const reference = lyric || stage.querySelector(`[data-sf-lyric="${id}"]`);
          const staff = sfFindEntry(state.model, targetId)?.entry.staff || 1;
          const box = state.staffBoxes.find(b => b.partIndex === partIndex &&
            b.measureIndex === measureIndex && b.staff === staff);
          const lyricRect = reference?.getBoundingClientRect();
          const staffBottom = box ? box.staffTopY + 4 * box.lineSpacingPx : 0;
          left = note.left + note.width / 2 - sr.left;
          top = lyricRect
            ? lyricRect.top + lyricRect.height / 2 - sr.top +
              (verse - Number(reference.dataset.sfLyricVerse || 1)) * 16 * pageFit.scale()
            : Math.max(note.bottom - sr.top, staffBottom) + (15 + (verse - 1) * 16) * pageFit.scale();
          lyric?.classList.add('sf-lyric-being-edited');
          pill.style.left = `${Math.round(left)}px`;
          pill.style.top = `${Math.round(top)}px`;
          sfShowVerseTip(pill, verse, sfVerseCountNear(state.model, partIndex, measureIndex, staff), 16 * pageFit.scale());
          return;
        }
      } else {
        const dirEl = state.inlineEditor.targetId
          ? host.querySelector(`#sf-osmd [data-sf-dir="${CSS.escape(state.inlineEditor.targetId)}"]`)
          : null;
        if (dirEl) {
          const r = dirEl.getBoundingClientRect();
          left = r.left - sr.left;
          top = Math.max(4, r.top - sr.top - 38);
        } else {
          const box = state.measureBoxes[state.inlineEditor.measureIndex];
          if (box) {
            left = box.x + 8;
            top = Math.max(4, box.y - 34);
          }
        }
      }

      const maxLeft = Math.max(8, stage.clientWidth - (pill.offsetWidth || 260) - 8);
      left = Math.max(8, Math.min(maxLeft, left));
      pill.style.left = `${Math.round(left)}px`;
      pill.style.top = `${Math.round(top)}px`;
    }

    function commitAndCloseInlineEditor() {
      if (state.inlineEditor?.kind === 'lyric') {
        const input = host.querySelector('#sf-inline-in');
        if (input) {
          input.dispatchEvent(new Event('sf-commit-close'));
          return;
        }
      }
      closeInlineEditor();
    }

    function closeInlineEditor() {
      state.inlineEditor = null;
      host.querySelectorAll('[data-sf-ed="accept-lyric"]').forEach(btn => btn.remove());
      host.querySelector('.sf-lyric-being-edited')?.classList.remove('sf-lyric-being-edited');
      const pill = host.querySelector('#sf-inline-pill');
      if (pill) {
        pill.hidden = true;
        pill.dataset.sfKind = '';
        pill.classList.remove('is-lyric');
      }
    }

    function doUndo() {
      if (!state.history?.canUndo()) return;
      clearFixPreview();
      closeInlineEditor();
      state.selectedTieId = null;
      state.model = state.history.undo();
      state.dirty = true;
      state.justSaved = false;
      state.lastTimeChange = '';
      const savedBanner = host.querySelector('#sf-saved-banner');
      if (savedBanner) savedBanner.hidden = true;
      restoreUiSnapshot(state.history._stack?.[state.history._index]?._uiSnap);
      if (state.selectedNoteId && !sfFindEntry(state.model, state.selectedNoteId)) state.selectedNoteId = null;
      if (state.selectedDirId && !sfFindEntry(state.model, state.selectedDirId)) state.selectedDirId = null;
      if (state.selectedGapId && !findGapById(state.model, state.selectedGapId)) state.selectedGapId = null;
      analyzeAndSyncGate(undefined);
      updateTopBarState();
      renderEditBar();
      syncOriginalToMeasure(state.activeMeasure, false);
      renderFlagStrip();
      renderOsmdScore(true, state.activeMeasure);
    }

    function doRedo() {
      if (!state.history?.canRedo()) return;
      clearFixPreview();
      closeInlineEditor();
      state.selectedTieId = null;
      state.model = state.history.redo();
      state.dirty = true;
      state.justSaved = false;
      state.lastTimeChange = '';
      const savedBanner = host.querySelector('#sf-saved-banner');
      if (savedBanner) savedBanner.hidden = true;
      restoreUiSnapshot(state.history._stack?.[state.history._index]?._uiSnap);
      if (state.selectedNoteId && !sfFindEntry(state.model, state.selectedNoteId)) state.selectedNoteId = null;
      if (state.selectedDirId && !sfFindEntry(state.model, state.selectedDirId)) state.selectedDirId = null;
      if (state.selectedGapId && !findGapById(state.model, state.selectedGapId)) state.selectedGapId = null;
      analyzeAndSyncGate(undefined);
      updateTopBarState();
      renderEditBar();
      syncOriginalToMeasure(state.activeMeasure, false);
      renderFlagStrip();
      renderOsmdScore(true, state.activeMeasure);
    }

    // ---------- Verified Save to Library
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
      openBarPopover(host.querySelector('#sf-save-btn'), 'sf-save-pop', 310, `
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
        showToast('Please check and confirm every flagged measure before saving.');
        jumpToNextFlagged();
        return false;
      }
      if (client && client.isMemberSignInRequired(state.health) && !client.getMemberAuth().token) {
        showToast('Please sign in as a teacher or student to save verified scores.');
        if (typeof window.HWSYNC?.openSignIn === 'function') window.HWSYNC.openSignIn();
        return false;
      }
      if (typeof storeFile !== 'function') {
        showToast('Library storage is unavailable.');
        return false;
      }

      const savedBanner = host.querySelector('#sf-saved-banner');
      const errBanner = host.querySelector('#sf-save-error-banner');
      const errMsgEl = host.querySelector('#sf-save-error-msg');
      if (savedBanner) savedBanner.hidden = true;

      state.saving = true;
      updateTopBarState();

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
              showToast('Sign in required to confirm and save this scan.');
              state.saving = false;
              updateTopBarState();
              return false;
            }
            if (confirmRes.errorCode === 'UNRESOLVED_FLAGS') {
              showToast('Some flagged measures still need confirmation.');
              state.saving = false;
              updateTopBarState();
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
        updateTopBarState();
      }
    }

    async function restoreFromJobId(jobId) {
      if (!client || !jobId) { renderUpload(); return; }
      state.screen = 'scanning';
      state.jobId = jobId;
      state.scanStage = 'Restoring scan…';
      state.scanDetail = 'Loading your previous scan…';
      state.scanProgress = 25;
      renderScanning();

      const job = await client.getJob(jobId);
      if (state.destroyed) return;
      if (!job.ok) {
        state.jobId = '';
        winState.jobId = null;
        if (typeof onChange === 'function') onChange();
        state.screen = 'upload';
        renderUpload();
        return;
      }

      if (job.title && !state.title) state.title = job.title;
      if (job.instrument && state.instrument === 'auto') state.instrument = job.instrument;
      if (job.uploadHash) state.uploadHash = job.uploadHash;

      if (job.status === 'queued' || job.status === 'processing') {
        resetLiveScanState();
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
        addLiveActivity({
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
            handlePartialPagesProgress(j, jobId, ctrl?.signal, job.hints || state.lastJobHints, j.scanMode || state.scanMode || 'full');
            if (!state.destroyed && state.screen === 'scanning') {
              updateScanningDOM();
            }
          }
        });
        state.pollAbort = null;
        if (state.destroyed) return;
        if (done.status === 'cancelled') {
          winState.jobId = null;
          if (typeof onChange === 'function') onChange();
          resetLiveScanState();
          state.screen = 'upload';
          renderUpload();
          showToast('That scan was cancelled.');
          return;
        }
        if (!done.ok || done.status === 'failed') {
          if (done.aborted) {
            resetLiveScanState();
            state.screen = 'upload';
            renderUpload();
            return;
          }
          winState.jobId = null;
          if (typeof onChange === 'function') onChange();
          resetLiveScanState();
          showErrorScreen('Could not read sheet music from this scan', done.error || 'Try another copy of the page.', 'scan');
          return;
        }
        handlePartialPagesProgress(done, jobId, null, done.hints || state.lastJobHints, done.scanMode || state.scanMode || 'full');
        await enterReviewWithLiveDecisions(done, done.hints || state.lastJobHints);
        return;
      }

      if (job.status === 'cancelled') {
        winState.jobId = null;
        if (typeof onChange === 'function') onChange();
        resetLiveScanState();
        state.screen = 'upload';
        renderUpload();
        showToast('That scan was cancelled.');
        return;
      }

      if (job.status === 'failed') {
        winState.jobId = null;
        if (typeof onChange === 'function') onChange();
        state.screen = 'upload';
        renderUpload();
        return;
      }

      await finishRestoredJob(job);
    }

    async function finishRestoredJob(job) {
      const xml = job.correctedMusicxml || job.rawMusicxml;
      if (!xml) {
        winState.jobId = null;
        if (typeof onChange === 'function') onChange();
        state.screen = 'upload';
        renderUpload();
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
        const model = readJobScore(job, state.lastJobHints);
        const warnParts = [];
        if (job.warning) warnParts.push(job.warning);
        else if (Array.isArray(job.skippedPages) && job.skippedPages.length) warnParts.push(`Skipped unreadable page(s): ${job.skippedPages.join(', ')}`);
        const cueWarn = formatSpokenCuesWarning(job.detectedSpokenCues);
        if (cueWarn) warnParts.push(cueWarn);
        // Measures may have been added or removed since the scan; then its page data no longer fits.
        const scannedBars = (job.partialPages || []).reduce((n, p) => n + (Number(p?.measureCount) || 0), 0);
        enterReview(model, '', warnParts.join(' '), job.correctedMusicxml ? null : job.pdfTextMeta, {
          alternateRuns: job.alternateRuns,
          rawXml: xml,
          lineQuestions: job.correctedMusicxml ? [] : job.lineQuestions,
          lineIssue: lineIssueFor(job, model),
          partialPages: job.correctedMusicxml && scannedBars !== countBars(model) ? [] : job.partialPages
        });
        pollAlternateRunsInBackground(job);
      } catch {
        winState.jobId = null;
        if (typeof onChange === 'function') onChange();
        state.screen = 'upload';
        renderUpload();
      }
    }

    async function loadFromLibraryFileId(fileId) {
      const fMeta = typeof S !== 'undefined' && S.files?.[fileId];
      const fileName = fMeta?.name || state.title || 'this score';
      state.lastLibraryFileId = fileId;
      state.lastLibraryFileName = fileName;
      try {
        if (!fMeta) { renderUpload(); return; }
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
        enterReview(model, '', '', null, { clean: true });
      } catch (err) {
        const raw = String(err?.message || '').trim();
        const friendly = !raw || /^load failed$/i.test(raw) || /^failed to fetch$/i.test(raw)
          ? `Couldn’t open “${fileName}” from your Library. Try again, or reopen the original MusicXML file from this device.`
          : `Couldn’t open “${fileName}” from your Library (${raw}). Try again, or reopen the original MusicXML file from this device.`;
        showErrorScreen('Could not open score from Library', friendly, 'library');
      }
    }

    function requestClose(onProceedClose) {
      if (typeof onProceedClose !== 'function') return;
      if (state.screen === 'scanning' && state.jobId) {
        if (!confirm('This scan isn\'t saved yet. Stop it and open the other score?')) return;
        stopActiveScan();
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
      modal.innerHTML = `<div class="sf-close-card">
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
          jumpToNextFlagged();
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

    host.__sfRequestClose = requestClose;
    host.__sfPause = stopPlayback;
    // Back on screen: a score that was still being drawn when the teacher left was dropped, so draw it now.
    host.__sfResume = () => {
      if (state.screen === 'review' && state.model && state.scoreDrawnSeq !== state.scoreRenderSeq) renderOsmdScore(false, state.activeMeasure);
    };

    if (winState.sourceFileId && typeof S !== 'undefined' && S.files?.[winState.sourceFileId]) {
      loadFromLibraryFileId(winState.sourceFileId);
    } else if (winState.jobId && client) {
      restoreFromJobId(winState.jobId);
    } else {
      renderUpload();
    }
    refreshHealth();
  }

  if (typeof window !== 'undefined') window.mountScanFix = mountScanFix;
  else if (typeof globalThis !== 'undefined') globalThis.mountScanFix = mountScanFix;
  if (typeof mountSightHosts === 'function') mountSightHosts();
})();
