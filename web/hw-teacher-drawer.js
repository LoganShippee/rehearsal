'use strict';
/* Rehearsal Online Homework — Assign Homework Slide-Over Drawer.
   Supports creating & editing Sight Reading (Practice & True Sight-Read),
   Score Practice (MusicXML auto-extraction & upload), and Audio-Only
   assignments, with inline teacher sign-in when unauthenticated so
   carried-over Sight Reading / Score Practice payloads are never lost. */

(function () {
  const DRAWER_ID = 'hw-assign-drawer';
  const MAX_SCORE_BYTES = 10 * 1024 * 1024;
  const MUSESCORE_WARN =
    "MuseScore (.mscz) files aren't supported directly online. In MuseScore, choose File -> Export -> MusicXML (.mxl or .musicxml) and upload that file.";

  const RHY_SYSTEMS = RHYTHM_SYSTEMS;
  const SIGHT_KEYS = SR_KEYS;
  const SIGHT_METERS = SR_METERS;
  const SIGHT_RANGES = Object.fromEntries(Object.entries(SR_RANGES).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const SIGHT_LEAPS = SR_LEAPS;
  const SIGHT_SIMPLE = SR_SIMPLE;
  const SIGHT_COMPOUND = SR_COMPOUND;
  const SIGHT_MEL_KEYS = SR_MEL_CELLS;

  let D = null; // Active drawer state; null when closed
  let previewPlaying = false;
  let previewTimeline = [];

  const esc = s => String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const clone = obj => (obj == null ? obj : JSON.parse(JSON.stringify(obj)));
  // Score grading is 'mic' (sing) or 'tap'. Older assignments may say 'rhythm' (clap into the mic),
  // which is tapped now: clapping was too unreliable to grade.
  const hwtGradeMode = m => (m === 'tap' || m === 'rhythm') ? 'tap' : 'mic';

  function notify(msg) {
    if (typeof toast === 'function') toast(msg);
  }

  function api() {
    return window.HW_TEACHER_API || null;
  }

  const getSrDefaults = () => srDefaults();

  function getSavedPresets() {
    return typeof srSavedPresets === 'function' ? srSavedPresets() : [];
  }

  const computeStrictSpec = (rLv, pLv, tempo) => grStrictnessSpec({ rhythm: rLv, pitch: pLv }, tempo);

  function toDateTimeLocal(ms) {
    if (!ms) return '';
    const d = new Date(Number(ms));
    if (!Number.isFinite(d.getTime())) return '';
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function fromDateTimeLocal(str) {
    if (!str || !String(str).trim()) return null;
    const t = new Date(str).getTime();
    return Number.isFinite(t) && t > 0 ? t : null;
  }

  function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (!n) return '';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }

  function sightEffectiveMode(sr) {
    if (!sr) return 'solfege';
    if (sr.mode === 'build') return sr.build?.kind === 'rhythm' ? 'rhythm' : 'solfege';
    if (sr.mode === 'solfege' && sr.solRhythm) return 'rhythm';
    return sr.mode === 'rhythm' ? 'rhythm' : 'solfege';
  }

  function buildSightSummary(sr) {
    if (!sr) return 'Sight Reading';
    const parts = [];
    if (sr.mode === 'build') {
      const b = sr.build || {};
      const kind = b.kind === 'rhythm' ? 'Rhythm' : 'Solfege';
      parts.push(`Mode: Custom Built (${kind})`);
      if (b.kind !== 'rhythm') {
        parts.push(`Key: ${String(b.key || 'C').replace('b', '♭')} ${b.scale || 'major'}`);
        parts.push(`Clef: ${b.clef === 'bass' ? 'Bass' : 'Treble'}`);
      }
      parts.push(`Meter: ${b.ts || '4/4'}`);
      if (b.tempo) parts.push(`Tempo: ${b.tempo} BPM`);
      return parts;
    }
    const eff = sightEffectiveMode(sr);
    const o = sr[sr.mode] || sr.solfege || sr.rhythm || {};
    if (eff === 'rhythm') {
      parts.push('Mode: Rhythm');
      parts.push(`Meter: ${o.ts || '4/4'}`);
      parts.push(`Measures: ${o.measures || 4}`);
      parts.push(`Tempo: ${o.tempo || 80} BPM`);
    } else {
      parts.push('Mode: Solfege');
      parts.push(`Key: ${String(o.key || 'C').replace('b', '♭')} ${o.scale || 'major'}`);
      parts.push(`Clef: ${o.clef === 'bass' ? 'Bass' : 'Treble'}`);
      parts.push(`Meter: ${o.ts || '4/4'}`);
      parts.push(`Measures: ${o.measures || 4}`);
      parts.push(`Tempo: ${o.tempo || 72} BPM`);
      if (o.range) parts.push(`Range: ${SIGHT_RANGES[o.range] || o.range}`);
    }
    return parts;
  }

  function defaultSightTitle(sr) {
    if (!sr) return 'Sight-Reading Practice';
    const eff = sightEffectiveMode(sr);
    if (sr.mode === 'build') {
      return `Custom ${eff === 'rhythm' ? 'Rhythm' : 'Solfege'} Sight-Reading`;
    }
    const o = sr[sr.mode] || {};
    if (eff === 'rhythm') {
      return `Rhythm Sight-Reading (${o.ts || '4/4'}, ${o.measures || 4}m)`;
    }
    const k = String(o.key || 'C').replace('b', '♭');
    return `Solfege Sight-Reading (${k} ${o.scale || 'major'}, ${o.ts || '4/4'})`;
  }

  function currentStrictTempo() {
    if (!D) return 80;
    if (D.type === 'sight') {
      const sr = D.srState || {};
      const o = sr[sr.mode] || sr.solfege || sr.rhythm || {};
      return Number(o.tempo || 80);
    }
    if (D.type === 'score') {
      const pct = Number(D.scoreTempoPct || 100);
      const base = Number(D.scoreOrigBpm || 84);
      return Math.round(base * (pct / 100));
    }
    return Number(D.audioBpm || 84);
  }

  function createBaseState(opts = {}) {
    const rSys = (typeof S !== 'undefined' && S?.settings?.rhythmSystem) || 'numbers';
    return {
      open: true,
      opts: opts || {},
      pickerMode: false,
      editId: null,
      editHasScoreFile: false,
      existingScoreFilename: null,
      type: 'sight', // 'sight' | 'score' | 'audio'
      classId: opts?.classId || '',
      classIds: opts?.classId ? [opts.classId] : [],   // new assignments: every checked class gets its own copy
      classes: [],
      classesLoaded: false,
      plan: null,
      loadingMeta: false,
      submitting: false,
      error: '',
      newClassOpen: false,
      newClassName: '',
      creatingClass: false,

      // Shared assignment metadata
      title: '',
      titleTouched: false,
      instructions: '',
      dueAtStr: '',
      maxAttemptsStr: '',
      gradePolicy: 'best',
      published: true,

      // Sight Reading state
      srState: getSrDefaults(),
      selectedPresetId: '',
      showPreview: false,
      assignMode: 'practice', // 'practice' | 'true_sight_read'
      studySeconds: 30,
      showSolfege: false,
      showCounts: false,
      countingSystem: rSys,
      strictness: { rhythm: 25, pitch: 25 },

      // Score Practice state
      scoreFile: null, // { blob, filename, size, source }
      scoreLoading: false,
      scoreLoadError: '',
      msczWarn: false,
      scoreParts: [], // [{ index, name, acc }]
      scoreMeasuresCount: 0,
      scoreMeasureNums: [],
      scoreOrigBpm: 0,
      scoreFocus: '', // '' for all or String(index)
      scoreFromMeasure: '',
      scoreToMeasure: '',
      scoreTempoPct: 100,
      scoreGradeMode: 'mic',
      scoreSolfege: false,
      scoreCounts: false,
      scoreGuide: false,
      scoreBaseSpState: null,

      // Audio-Only state
      audioPrompt: '',
      audioCountIn: true,
      audioBpm: 84,

      // Inline sign-in state (preserved across auth without losing payload)
      auth: {
        step: 'email', // 'email' | 'code'
        email: '',
        name: '',
        code: '',
        ephemeral: false,
        devCode: '',
        busy: false,
        error: '',
      },
    };
  }

  // ---------- Score Extraction Helpers
  function resetScoreSelection() {
    if (!D) return;
    D.scoreFile = null;
    D.scoreLoadError = '';
    D.msczWarn = false;
    D.scoreParts = [];
    D.scoreMeasuresCount = 0;
    D.scoreMeasureNums = [];
    D.scoreOrigBpm = 0;
    D.scoreFocus = '';
    D.scoreFromMeasure = '';
    D.scoreToMeasure = '';
    D.scoreBaseSpState = null;
  }

  // keepSelection: the drawer was opened from a score that is already on screen, so its chosen
  // part, loop and measures are right; only (re)read the file and keep them.
  async function extractScoreFromFileId(fileId, xmlIdHint, fallbackName, keepSelection) {
    if (!D || !fileId) return;
    const filesMap = (typeof S !== 'undefined' && S?.files) ? S.files : {};
    const fileMeta = filesMap[fileId] || {};
    const origName = fileMeta.name || fallbackName || 'Score.musicxml';
    const isMscz = /\.(mscz|mscx)$/i.test(origName);

    if (keepSelection) {
      D.scoreFile = null;
      D.scoreLoadError = '';
      D.msczWarn = false;
    } else {
      resetScoreSelection();
    }
    D.scoreLoading = true;
    render();

    try {
      let blob = null;
      let outName = origName;

      if (isMscz) {
        const xmlId = xmlIdHint || (typeof S !== 'undefined' && S?.scoreSettings?.[fileId]?.xmlId) || null;
        if (xmlId && filesMap[xmlId]) {
          outName = origName.replace(/\.(mscz|mscx)$/i, '.musicxml');
          if (typeof memBlobs !== 'undefined' && memBlobs[xmlId]) {
            blob = memBlobs[xmlId];
          } else if (typeof fileDirectURL === 'function') {
            const url = fileDirectURL(xmlId);
            if (url) {
              const r = await fetch(url);
              if (r.ok) blob = new Blob([await r.arrayBuffer()], { type: 'application/xml' });
            }
          }
        } else if (typeof SP_XML !== 'undefined' && SP_XML[fileId]) {
          outName = origName.replace(/\.(mscz|mscx)$/i, '.musicxml');
          blob = new Blob([SP_XML[fileId]], { type: 'application/xml' });
        } else {
          D.msczWarn = true;
          D.scoreLoading = false;
          render();
          return;
        }
      } else {
        if (typeof memBlobs !== 'undefined' && memBlobs[fileId]) {
          blob = memBlobs[fileId];
        } else if (typeof fileDirectURL === 'function') {
          const url = fileDirectURL(fileId);
          if (url) {
            const r = await fetch(url);
            if (r.ok) {
              const ab = await r.arrayBuffer();
              const mime = /\.mxl$/i.test(origName) ? 'application/vnd.recordare.musicxml' : 'application/xml';
              blob = new Blob([ab], { type: mime });
            }
          }
        }
      }

      if (!D) return;
      if (!blob || !blob.size) {
        D.scoreLoadError = 'Could not read the active score file. Choose a MusicXML (.mxl or .musicxml) file below.';
      } else if (blob.size > MAX_SCORE_BYTES) {
        D.scoreLoadError = 'Active score file exceeds the 10 MB online limit. Choose a smaller MusicXML file below.';
      } else {
        D.scoreFile = { blob, filename: outName, size: blob.size, source: 'active' };
      }
    } catch (err) {
      if (D) D.scoreLoadError = err?.message || 'Could not read score file.';
    }
    if (D) {
      D.scoreLoading = false;
      render();
    }
  }

  function handleManualScoreFile(file) {
    if (!D || !file) return;
    D.error = '';
    resetScoreSelection();

    const name = String(file.name || '').trim();
    const lower = name.toLowerCase();
    if (lower.endsWith('.mscz') || lower.endsWith('.mscx')) {
      D.scoreFile = null;
      D.msczWarn = true;
      render();
      return;
    }
    if (!/\.(mxl|musicxml|xml)$/i.test(lower)) {
      D.scoreFile = null;
      D.scoreLoadError = 'Please choose a MusicXML file (.mxl, .musicxml, or .xml).';
      render();
      return;
    }
    if (file.size === 0) {
      D.scoreFile = null;
      D.scoreLoadError = 'Selected score file is empty.';
      render();
      return;
    }
    if (file.size > MAX_SCORE_BYTES) {
      D.scoreFile = null;
      D.scoreLoadError = 'Score file is too large (10 MB maximum).';
      render();
      return;
    }

    D.scoreFile = { blob: file, filename: name, size: file.size, source: 'upload' };
    if (!D.titleTouched && !D.editId) {
      D.title = name.replace(/\.(mxl|musicxml|xml)$/i, '').trim() || 'Score Practice';
    }
    render();
  }

  // ---------- Data Loading (Classes & Plan)
  async function loadTeacherContext() {
    const a = api();
    if (!D || !a || !a.getToken()) return;
    D.loadingMeta = true;
    render();
    try {
      const [meRes, clsRes] = await Promise.all([
        a.getMe().catch(() => null),
        a.listClasses(false).catch(() => null),
      ]);
      if (!D) return;
      const planObj = meRes?.ok ? (meRes.teacher?.plan || meRes.plan || null) : null;
      if (planObj) D.plan = planObj;
      if (clsRes?.ok && Array.isArray(clsRes.classes)) {
        D.classes = clsRes.classes.filter(c => !c.archivedAt);
        D.classesLoaded = true;
        if (!D.classId || !D.classes.some(c => c.id === D.classId)) {
          const activeLocal = typeof selClass === 'function' ? selClass() : null;
          const localName = String(activeLocal?.name || '').trim().toLowerCase();
          const localMatch = localName ? D.classes.find(c => {
            const hn = String(c.name || '').toLowerCase();
            return hn === localName || hn.includes(localName) || localName.includes(hn);
          }) : null;
          D.classId = localMatch?.id || D.classes[0]?.id || '';
          if (activeLocal?.name && !localMatch && !D.editId) {
            D.newClassName = activeLocal.subtitle ? `${activeLocal.name} — ${activeLocal.subtitle}` : activeLocal.name;
          }
        }
        D.classIds = (D.classIds || []).filter(id => D.classes.some(c => c.id === id));
        if (!D.classIds.length && D.classId) D.classIds = [D.classId];
        if (!D.classes.length && !D.editId) {
          D.newClassOpen = true;
        }
      }
    } catch {
      // Keep UI usable even if metadata fetch hiccups
    }
    if (D) {
      D.loadingMeta = false;
      render();
    }
  }

  // ---------- Keyboard / Backdrop Lifecycle
  function onDocKeyDownCapture(e) {
    if (!D) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      close();
    }
  }

  function ensureMount() {
    let el = document.getElementById(DRAWER_ID);
    if (el) return el;
    el = document.createElement('div');
    el.id = DRAWER_ID;
    el.className = 'hwt-drawer-backdrop';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Assign Online Homework');

    // Stop key events inside inputs/textareas/selects (and Space/arrows) from triggering
    // Sight Reading, Score Practice, or Present screen shortcuts.
    const stopKeys = e => {
      if (e.key === 'Escape') return;
      if (e.type === 'keydown' && e.key === 'Enter') {
        const inpKey = e.target?.dataset?.hwtInput;
        if (inpKey === 'auth-email' || inpKey === 'auth-name') {
          e.preventDefault(); e.stopPropagation();
          handleAction('auth-send');
          return;
        }
        if (inpKey === 'auth-code') {
          e.preventDefault(); e.stopPropagation();
          handleAction('auth-verify');
          return;
        }
        if (inpKey === 'newClassName') {
          e.preventDefault(); e.stopPropagation();
          handleAction('create-class');
          return;
        }
      }
      const inField = !!e.target?.closest?.('input,textarea,select,[contenteditable="true"]');
      if (inField || e.code === 'Space' || e.key === 'ArrowLeft' || e.key === 'ArrowRight' || (e.key && e.key.length === 1)) {
        e.stopPropagation();
      }
    };
    el.addEventListener('keydown', stopKeys);
    el.addEventListener('keyup', stopKeys);

    el.addEventListener('click', e => {
      if (e.target === el) {
        close();
        return;
      }
      const btn = e.target.closest('[data-hwt]');
      if (!btn) return;
      e.stopPropagation();
      handleAction(btn.dataset.hwt, btn, e);
    });

    el.addEventListener('change', e => {
      const ctl = e.target.closest('[data-hwt-change]');
      if (!ctl) return;
      e.stopPropagation();
      handleChange(ctl.dataset.hwtChange, ctl, e);
    });

    el.addEventListener('input', e => {
      const ctl = e.target.closest('[data-hwt-input]');
      if (!ctl) return;
      e.stopPropagation();
      handleInput(ctl.dataset.hwtInput, ctl, e);
    });

    document.body.appendChild(el);
    document.addEventListener('keydown', onDocKeyDownCapture, true);
    return el;
  }

  function stopPreviewAudio() {
    if (previewPlaying && typeof srStop === 'function') {
      try { srStop(); } catch { }
    }
    previewPlaying = false;
  }

  function ensureSightExcerpt(sr) {
    if (!sr || sr.mode === 'build') return;
    if (sr.mode !== 'rhythm') sr.mode = 'solfege';
    sr.ex ||= {};
    // Sight Reading draws ex.rhythm as { rhythm: [measures] }; older saves stored the bare list (blank page for students).
    if (Array.isArray(sr.ex.rhythm)) sr.ex.rhythm = { rhythm: sr.ex.rhythm };
    if (sr.mode === 'rhythm') {
      if (!sr.ex.rhythm && typeof srGenRhythm === 'function') {
        const o = sr.rhythm || {};
        sr.ex.rhythm = { rhythm: srGenRhythm(o.ts || '4/4', o.measures || 4, o.cells || ['q', 'h', 'ee', 'qr'], !!o.ties) };
      }
    } else if (!sr.ex.solfege && typeof srGenParts === 'function') {
      sr.ex.solfege = srGenParts(sr.solfege || {});
    }
  }

  function regenSightExcerpt(sr) {
    if (!sr) return;
    if (sr.mode === 'build') sr.mode = 'solfege';
    sr.ex ||= {};
    if (sr.mode === 'rhythm') {
      const o = sr.rhythm || {};
      if (o.pattern && typeof PERC_LESSONS !== 'undefined') {   // a drum rudiment: the same sticking pattern, just more or fewer bars
        sr.ex.rhythm = { rhythm: PERC_LESSONS.pattern(o.pattern, o.measures || 4, o.ts || '4/4') };
      } else if (typeof srGenRhythm === 'function') {
        sr.ex.rhythm = { rhythm: srGenRhythm(o.ts || '4/4', o.measures || 4, o.cells || ['q', 'h', 'ee', 'qr'], !!o.ties) };
      } else {
        delete sr.ex.rhythm;
      }
    } else if (typeof srGenParts === 'function') {
      sr.ex.solfege = srGenParts(sr.solfege || {});
    } else {
      delete sr.ex.solfege;
    }
  }

  function buildDrawerSightView() {
    if (!D || !D.srState) return null;
    const sr = clone(D.srState);
    if (sr.mode === 'build') {
      if (typeof srBuildToView === 'function' && sr.build?.items?.length) {
        try { return srBuildToView(sr); } catch { }
      }
      return null;
    }
    ensureSightExcerpt(sr);
    if (sr.mode === 'solfege' && D.srState.ex?.solfege == null && sr.ex?.solfege) {
      D.srState.ex = { ...(D.srState.ex || {}), solfege: clone(sr.ex.solfege) };
    }
    if (sr.mode === 'rhythm' && D.srState.ex?.rhythm == null && sr.ex?.rhythm) {
      D.srState.ex = { ...(D.srState.ex || {}), rhythm: clone(sr.ex.rhythm) };
    }
    sr.show = D.assignMode === 'true_sight_read' ? false : !!D.showSolfege;
    sr.showCounts = !!D.showCounts;
    if (sr[sr.mode]) sr[sr.mode].showCounts = !!D.showCounts;
    return sr;
  }

  function renderSightPreviewStaff() {
    const staffEl = document.getElementById('hwt-drawer-sr-staff');
    if (!staffEl || !D || D.type !== 'sight' || D.pickerMode) return;
    if (typeof srDraw !== 'function') {
      staffEl.innerHTML = `<div class="small muted">${buildSightSummary(D.srState).map(esc).join(' · ')}</div>`;
      return;
    }
    const view = buildDrawerSightView();
    if (!view) {
      staffEl.innerHTML = `<div class="small muted">${buildSightSummary(D.srState).map(esc).join(' · ')}</div>`;
      return;
    }
    const prevRhySys = typeof S !== 'undefined' && S?.settings ? S.settings.rhythmSystem : undefined;
    try {
      if (typeof S !== 'undefined' && S?.settings && D.countingSystem) {
        S.settings.rhythmSystem = D.countingSystem;
      }
      staffEl.__zoom = 1;
      previewTimeline = srDraw(staffEl, view) || [];
    } catch {
      staffEl.innerHTML = `<div class="small muted">${buildSightSummary(D.srState).map(esc).join(' · ')}</div>`;
    } finally {
      if (typeof S !== 'undefined' && S?.settings && prevRhySys !== undefined) {
        S.settings.rhythmSystem = prevRhySys;
      }
    }
  }

  function close() {
    stopPreviewAudio();
    document.removeEventListener('keydown', onDocKeyDownCapture, true);
    document.getElementById(DRAWER_ID)?.remove();
    D = null;
  }

  // ---------- Actions & Form Handlers
  async function handleAction(act, btn) {
    if (!D) return;
    const a = api();

    if (act === 'close') {
      close();
      return;
    }

    if (act === 'auth-send' || act === 'auth-resend') {
      if (!a) {
        D.auth.error = 'Online Homework API is not loaded.';
        render();
        return;
      }
      const email = String(D.auth.email || '').trim();
      if (!email || !email.includes('@')) {
        D.auth.error = 'Enter your teacher email address.';
        render();
        return;
      }
      D.auth.busy = true;
      D.auth.error = '';
      render();
      const res = await a.emailStart({ email });
      if (!D) return;
      D.auth.busy = false;
      if (!res?.ok) {
        D.auth.error = res?.error || 'Could not send sign-in code.';
        render();
        return;
      }
      D.auth.step = 'code';
      D.auth.devCode = res.devCode || '';
      D.auth.code = res.devCode || '';
      if (act === 'auth-resend') notify(`Sent a fresh 6-digit code to ${email}.`);
      render();
      return;
    }

    if (act === 'auth-use-dev') {
      if (D.auth.devCode) {
        D.auth.code = D.auth.devCode;
        await handleAction('auth-verify', btn);
      }
      return;
    }

    if (act === 'auth-back') {
      D.auth.step = 'email';
      D.auth.code = '';
      D.auth.devCode = '';
      D.auth.error = '';
      render();
      return;
    }

    if (act === 'auth-verify') {
      if (!a) return;
      const code = String(D.auth.code || '').replace(/\s+/g, '');
      if (!/^\d{6}$/.test(code)) {
        D.auth.error = 'Enter the 6-digit code.';
        render();
        return;
      }
      D.auth.busy = true;
      D.auth.error = '';
      render();
      const res = await a.emailVerify({
        email: D.auth.email.trim(),
        code,
        ephemeral: !!D.auth.ephemeral,
        name: D.auth.name.trim(),
      });
      if (!D) return;
      D.auth.busy = false;
      if (!res?.ok) {
        D.auth.error = res?.error || 'Invalid or expired code.';
        render();
        return;
      }
      const nextPlan = res.teacher?.plan || res.plan;
      if (nextPlan) D.plan = nextPlan;
      notify('Signed in to Online Homework.');
      await loadTeacherContext();
      return;
    }

    if (act === 'pick-type') {
      const nextType = btn.dataset.type;
      // Worksheets have their own builder (hw-worksheets-teacher.js): close this drawer and hand off.
      if (nextType === 'worksheet' && typeof D.opts?.onWorksheet === 'function') {
        const openBuilder = D.opts.onWorksheet;
        close();
        openBuilder();
        return;
      }
      if (nextType === 'sight' || nextType === 'score' || nextType === 'audio') {
        D.type = nextType;
        D.pickerMode = false;
        D.error = '';
        if (nextType === 'sight') {
          if (!D.titleTouched) D.title = defaultSightTitle(D.srState);
        } else if (nextType === 'score') {
          if (!D.titleTouched) D.title = D.scoreFile?.filename?.replace(/\.(mxl|musicxml|xml)$/i, '') || 'Score Practice';
        } else if (nextType === 'audio') {
          if (!D.titleTouched) D.title = 'Audio Recording Check-In';
        }
        render();
      }
      return;
    }

    if (act === 'back-picker') {
      D.pickerMode = true;
      D.error = '';
      render();
      return;
    }

    if (act === 'toggle-new-class') {
      D.newClassOpen = !D.newClassOpen;
      D.error = '';
      render();
      return;
    }

    if (act === 'create-class') {
      if (!a) return;
      const name = String(D.newClassName || '').trim();
      if (!name) {
        D.error = 'Enter a name for the new class.';
        render();
        return;
      }
      D.creatingClass = true;
      D.error = '';
      render();
      const res = await a.createClass({ name, locked: false });
      if (!D) return;
      D.creatingClass = false;
      if (!res?.ok) {
        D.error = res?.error || 'Could not create class.';
        render();
        return;
      }
      const created = res.class || res.cls;
      if (created) {
        D.classes.unshift(created);
        D.classId = created.id;
        D.classIds = [created.id, ...(D.classIds || []).filter(id => id !== created.id)];
      }
      D.newClassName = '';
      D.newClassOpen = false;
      notify(`Created class “${name}”.`);
      render();
      return;
    }

    if (act === 'assign-mode') {
      const nextMode = btn.dataset.mode === 'true_sight_read' ? 'true_sight_read' : 'practice';
      if (D.assignMode !== nextMode) {
        D.assignMode = nextMode;
        if (nextMode === 'true_sight_read') {
          D.maxAttemptsStr = '1';
          D.showSolfege = false;
          if (D.srState) D.srState.show = false;
        }
        render();
      }
      return;
    }

    if (act === 'study-sec') {
      const sec = Number(btn.dataset.sec || 30);
      D.studySeconds = [15, 30, 45, 60].includes(sec) ? sec : 30;
      render();
      return;
    }

    if (act === 'sr-mode') {
      const next = btn.dataset.srMode === 'rhythm' ? 'rhythm' : 'solfege';
      if (!D.srState) D.srState = getSrDefaults();
      if (D.srState.mode !== next) {
        stopPreviewAudio();
        D.selectedPresetId = '';
        D.srState.mode = next;
        D.srState.solRhythm = false;
        regenSightExcerpt(D.srState);
        if (!D.titleTouched && !D.editId) D.title = defaultSightTitle(D.srState);
        render();
      }
      return;
    }

    if (act === 'sr-regen') {
      if (!D.srState) D.srState = getSrDefaults();
      stopPreviewAudio();
      regenSightExcerpt(D.srState);
      render();
      return;
    }

    if (act === 'sr-preview-play') {
      if (previewPlaying) {
        stopPreviewAudio();
        render();
        return;
      }
      if (typeof srPlay !== 'function') return;
      const view = buildDrawerSightView();
      const staffEl = document.getElementById('hwt-drawer-sr-staff');
      if (!view || !staffEl) return;
      if (!previewTimeline || !previewTimeline.length) {
        renderSightPreviewStaff();
      }
      if (!previewTimeline || !previewTimeline.length) return;
      previewPlaying = true;
      render();
      const onEnd = () => {
        previewPlaying = false;
        const b = document.getElementById(DRAWER_ID)?.querySelector('[data-hwt="sr-preview-play"]');
        if (b) b.textContent = '▶ Listen';
        if (typeof srHidePlayhead === 'function' && staffEl) srHidePlayhead(staffEl);
      };
      try {
        const liveView = { ...view };
        const clock = srPlay(liveView, previewTimeline, onEnd);
        if (typeof srAnimate === 'function') srAnimate(staffEl, liveView, () => previewTimeline, clock);
      } catch {
        onEnd();
      }
      return;
    }

    if (act === 'sr-measures-step') {
      const sr = D.srState || (D.srState = getSrDefaults());
      const m = sr.mode === 'rhythm' ? 'rhythm' : 'solfege';
      const o = sr[m] || (sr[m] = {});
      const cur = Number(o.measures) || 4;
      const delta = Number(btn.dataset.delta) || 0;
      const next = Math.max(1, Math.min(16, cur + delta));
      if (next !== cur) {
        stopPreviewAudio();
        o.measures = next;
        D.selectedPresetId = '';
        regenSightExcerpt(sr);
        if (!D.titleTouched && !D.editId) D.title = defaultSightTitle(sr);
        render();
      }
      return;
    }

    if (act === 'preview-assignment' && D.editId) {
      window.HW_TEACHER?.openAssignmentPreview?.(D.editId);
      return;
    }

    if (act === 'submit') {
      await submitDrawer();
    }
  }

  function applyPresetById(pid) {
    if (!D) return;
    D.selectedPresetId = pid;
    if (!pid) {
      render();
      return;
    }
    const preset = getSavedPresets().find(p => p.id === pid);
    if (!preset?.data) {
      render();
      return;
    }
    const base = getSrDefaults();
    const targetMode = preset.mode === 'rhythm' ? 'rhythm' : 'solfege';
    D.srState = {
      ...base,
      mode: targetMode,
      show: D.assignMode === 'true_sight_read' ? false : !!D.showSolfege,
      solRhythm: false,
      [targetMode]: { ...base[targetMode], ...clone(preset.data) },
      ex: {},
    };
    if (preset.data.showCounts != null) {
      D.showCounts = !!preset.data.showCounts;
    }
    D.srState.showCounts = !!D.showCounts;
    if (D.srState[targetMode]) D.srState[targetMode].showCounts = !!D.showCounts;
    if (!D.titleTouched && !D.editId) {
      D.title = preset.name || defaultSightTitle(D.srState);
    }
    render();
  }

  // Percussion lessons (perc-lessons.js): a ready-made rhythm exercise with its tempo, strictness and instructions.
  function applyPercLesson(id) {
    const L = typeof PERC_LESSONS !== 'undefined' ? PERC_LESSONS.build(id) : null;
    if (!D || !L) return;
    const base = getSrDefaults();
    D.selectedPresetId = '';
    D.percLessonId = id;
    D.srState = { ...base, mode: 'rhythm', show: false, solRhythm: false, rhythm: { ...base.rhythm, ...L.rhythm }, ex: {} };
    regenSightExcerpt(D.srState);
    if (L.rhythm.pattern) D.showPreview = true;      // rudiments: show the music so the teacher sees the sticking
    D.showCounts = L.showCounts;
    D.srState.showCounts = L.showCounts;
    D.strictness.rhythm = L.strictness;
    D.gradePolicy = 'best';
    if (!D.titleTouched && !D.editId) D.title = L.title;
    // fill the instructions unless the teacher wrote their own
    const ins = String(D.instructions || '').trim();
    if (!ins || ins === D.percInstructions) D.instructions = L.instructions;
    D.percInstructions = L.instructions;
    render();
  }

  function handleChange(key, el) {
    if (!D) return;
    if (key === 'auth-ephemeral') {
      D.auth.ephemeral = !!el.checked;
      return;
    }
    if (key === 'classPick' || key === 'classPickAll') {   // the class check marks (new assignments only)
      const ids = key === 'classPickAll'
        ? (el.checked ? D.classes.map(c => c.id) : [])
        : el.checked ? [...new Set([...(D.classIds || []), el.value])] : (D.classIds || []).filter(id => id !== el.value);
      D.classIds = D.classes.map(c => c.id).filter(id => ids.includes(id));   // keep the list order
      D.classId = D.classIds[0] || '';
      render();
      return;
    }
    if (key === 'gradePolicy') {
      D.gradePolicy = el.value === 'last' ? 'last' : 'best';
      return;
    }
    if (key === 'published') {
      D.published = !!el.checked;
      return;
    }
    if (key === 'sr-preset') {
      stopPreviewAudio();
      applyPresetById(el.value);
      return;
    }
    if (key === 'perc-lesson') {
      stopPreviewAudio();
      applyPercLesson(el.value);
      return;
    }
    if (key === 'sr-lefty') {                         // left-hand lead: every R and L in the sticking swaps
      const o = D.srState?.rhythm;
      if (o) o.lefty = !!el.checked;
      renderSightPreviewStaff();
      return;
    }
    if (key === 'sr-toggle-preview') {
      D.showPreview = !!el.checked;
      if (!D.showPreview) stopPreviewAudio();
      render();
      return;
    }
    if (key === 'sr-key' || key === 'sr-scale' || key === 'sr-clef' || key === 'sr-range' ||
        key === 'sr-leap' || key === 'sr-melodyStyle' || key === 'sr-ts' || key === 'sr-countIn' ||
        key === 'sr-startDo' || key === 'sr-ties' || key === 'sr-metronome' || key === 'sr-cell') {
      const sr = D.srState || (D.srState = getSrDefaults());
      const m = sr.mode === 'rhythm' ? 'rhythm' : 'solfege';
      const o = sr[m] || (sr[m] = {});
      stopPreviewAudio();
      let needRegen = false;

      if (key === 'sr-key') o.key = el.value;
      else if (key === 'sr-scale') o.scale = el.value === 'minor' ? 'minor' : 'major';
      else if (key === 'sr-clef') o.clef = el.value === 'bass' ? 'bass' : 'treble';
      else if (key === 'sr-range') { o.range = el.value; needRegen = true; }
      else if (key === 'sr-leap') { o.leap = el.value; needRegen = true; }
      else if (key === 'sr-melodyStyle') { o.melodyStyle = el.value; needRegen = true; }
      else if (key === 'sr-startDo') { o.startDo = !!el.checked; needRegen = true; }
      else if (key === 'sr-ties') { o.ties = !!el.checked; needRegen = true; }
      else if (key === 'sr-metronome') { o.metronome = !!el.checked; }
      else if (key === 'sr-countIn') { o.countIn = Math.max(0, Math.min(2, Number(el.value) || 0)); }
      else if (key === 'sr-ts') {
        o.ts = el.value;
        if (m === 'rhythm') {
          const isComp = SIGHT_METERS[o.ts]?.[1] === 'compound';
          const tbl = isComp ? SIGHT_COMPOUND : SIGHT_SIMPLE;
          const curCells = Array.isArray(o.cells) ? o.cells : [];
          if (!curCells.some(c => tbl[c])) {
            o.cells = isComp ? ['dq', 'eee', 'qe', 'dh'] : ['q', 'h', 'ee', 'qr'];
          }
        } else if (typeof srCellTable === 'function') {   // melodies: swap to choices that fit the new meter
          const tbl = srCellTable('solfege', o.ts);
          if (!(Array.isArray(o.cells) ? o.cells : []).some(c => tbl[c])) o.cells = SIGHT_METERS[o.ts]?.[1] === 'compound' ? ['dq', 'qe', 'dh'] : ['q', 'h', 'w'];
        }
        needRegen = true;
      } else if (key === 'sr-cell') {
        const cellId = el.dataset.cell;
        const set = new Set(Array.isArray(o.cells) ? o.cells : ['q', 'h']);
        if (el.checked) {
          set.add(cellId);
        } else if (set.size > 1) {
          set.delete(cellId);
        } else {
          el.checked = true;
          notify('Keep at least one rhythm value checked.');
          return;
        }
        o.cells = [...set];
        needRegen = true;
      }

      D.selectedPresetId = '';
      if (key === 'sr-ts' || key === 'sr-cell') delete o.pattern;   // a new meter or rhythm choice leaves the drum rudiment
      if (needRegen) regenSightExcerpt(sr);
      if (!D.titleTouched && !D.editId) D.title = defaultSightTitle(sr);
      render();
      return;
    }
    if (key === 'showSolfege') {
      D.showSolfege = !!el.checked;
      if (D.srState) D.srState.show = D.showSolfege;
      renderSightPreviewStaff();
      return;
    }
    if (key === 'showCounts') {
      D.showCounts = !!el.checked;
      if (D.srState) {
        D.srState.showCounts = D.showCounts;
        if (D.srState[D.srState.mode]) D.srState[D.srState.mode].showCounts = D.showCounts;
      }
      renderSightPreviewStaff();
      return;
    }
    if (key === 'countingSystem') {
      D.countingSystem = el.value || 'numbers';
      renderSightPreviewStaff();
      return;
    }
    if (key === 'score-lib-pick') {
      const fid = el.value;
      if (!fid) return;
      const meta = (typeof S !== 'undefined' && S?.files?.[fid]) ? S.files[fid] : null;
      if (!D.titleTouched && !D.editId && meta?.name) {
        D.title = meta.name.replace(/\.(mxl|musicxml|xml|mscz|mscx)$/i, '').trim() || 'Score Practice';
      }
      extractScoreFromFileId(fid, S?.scoreSettings?.[fid]?.xmlId || null, meta?.name || 'Score.musicxml');
      return;
    }
    if (key === 'score-file') {
      const file = el.files?.[0];
      if (file) handleManualScoreFile(file);
      el.value = '';
      return;
    }
    if (key === 'score-focus') {
      D.scoreFocus = el.value;
      return;
    }
    if (key === 'score-gradeMode') {
      D.scoreGradeMode = el.value || 'mic';
      return;
    }
    if (key === 'score-solfege') {
      D.scoreSolfege = !!el.checked;
      return;
    }
    if (key === 'score-counts') {
      D.scoreCounts = !!el.checked;
      return;
    }
    if (key === 'score-guide') {
      D.scoreGuide = !!el.checked;
      return;
    }
    if (key === 'audio-countIn') {
      D.audioCountIn = !!el.checked;
    }
  }

  function updateStrictnessReadout() {
    if (!D) return;
    const tempo = currentStrictTempo();
    const sp = computeStrictSpec(D.strictness.rhythm, D.strictness.pitch, tempo);
    const root = document.getElementById(DRAWER_ID);
    if (!root) return;
    const rLbl = root.querySelector('[data-hwt-strict-r]');
    const pLbl = root.querySelector('[data-hwt-strict-p]');
    if (rLbl) rLbl.textContent = `${sp.rhythmLabel} (±${sp.rhythmMs} ms · ±${sp.beatPct}% beat)`;
    if (pLbl) pLbl.textContent = `${sp.pitchLabel} (±${sp.pitchCents}¢)`;
  }

  function handleInput(key, el) {
    if (!D) return;
    if (key === 'auth-email') { D.auth.email = el.value; return; }
    if (key === 'auth-name') { D.auth.name = el.value; return; }
    if (key === 'auth-code') { D.auth.code = el.value; return; }
    if (key === 'newClassName') { D.newClassName = el.value; return; }
    if (key === 'title') { D.title = el.value; D.titleTouched = true; return; }
    if (key === 'instructions') { D.instructions = el.value; return; }
    if (key === 'dueAt') { D.dueAtStr = el.value; return; }
    if (key === 'maxAttempts') { D.maxAttemptsStr = el.value; return; }
    if (key === 'strict-rhythm') {
      D.strictness.rhythm = Math.max(0, Math.min(100, Number(el.value) || 0));
      updateStrictnessReadout();
      return;
    }
    if (key === 'strict-pitch') {
      D.strictness.pitch = Math.max(0, Math.min(100, Number(el.value) || 0));
      updateStrictnessReadout();
      return;
    }
    if (key === 'sr-tempo') {
      const sr = D.srState || (D.srState = getSrDefaults());
      const m = sr.mode === 'rhythm' ? 'rhythm' : 'solfege';
      const o = sr[m] || (sr[m] = {});
      o.tempo = Math.max(30, Math.min(200, Math.round(Number(el.value) || 80)));
      updateStrictnessReadout();
      return;
    }
    if (key === 'sr-measures') {
      const sr = D.srState || (D.srState = getSrDefaults());
      const m = sr.mode === 'rhythm' ? 'rhythm' : 'solfege';
      const o = sr[m] || (sr[m] = {});
      const val = Math.max(1, Math.min(16, Math.round(Number(el.value) || 4)));
      if (val !== o.measures) {
        stopPreviewAudio();
        o.measures = val;
        D.selectedPresetId = '';
        regenSightExcerpt(sr);
        if (!D.titleTouched && !D.editId) D.title = defaultSightTitle(sr);
        renderSightPreviewStaff();
      }
      return;
    }
    if (key === 'score-from') { D.scoreFromMeasure = el.value; return; }
    if (key === 'score-to') { D.scoreToMeasure = el.value; return; }
    if (key === 'score-tempo-pct') {
      const pct = Math.max(40, Math.min(200, Number(el.value) || 100));
      D.scoreTempoPct = pct;
      const bpmEl = document.getElementById(DRAWER_ID)?.querySelector('[data-hwt-input="score-tempo-bpm"]');
      if (bpmEl && D.scoreOrigBpm > 0) {
        bpmEl.value = String(Math.round(D.scoreOrigBpm * (pct / 100)));
      }
      updateStrictnessReadout();
      return;
    }
    if (key === 'score-tempo-bpm') {
      const bpm = Math.max(20, Math.min(300, Number(el.value) || 84));
      if (D.scoreOrigBpm > 0) {
        D.scoreTempoPct = Math.max(40, Math.min(200, Math.round((bpm / D.scoreOrigBpm) * 100)));
        const pctEl = document.getElementById(DRAWER_ID)?.querySelector('[data-hwt-input="score-tempo-pct"]');
        if (pctEl) pctEl.value = String(D.scoreTempoPct);
      }
      updateStrictnessReadout();
      return;
    }
    if (key === 'audio-prompt') { D.audioPrompt = el.value; return; }
    if (key === 'audio-bpm') { D.audioBpm = Math.max(30, Math.min(240, Number(el.value) || 84)); }
  }

  // ---------- Payload Builders & Save
  function resolveMeasureIndex(numStr, fallbackIdx) {
    const clean = String(numStr || '').trim();
    if (!clean) return fallbackIdx;
    if (Array.isArray(D?.scoreMeasureNums) && D.scoreMeasureNums.length) {
      const found = D.scoreMeasureNums.findIndex(n => String(n) === clean);
      if (found >= 0) return found;
    }
    const parsed = parseInt(clean, 10);
    if (!Number.isFinite(parsed)) return fallbackIdx;
    const maxIdx = D?.scoreMeasuresCount ? D.scoreMeasuresCount - 1 : 9999;
    return Math.max(0, Math.min(maxIdx, parsed - 1));
  }

  function buildAssignmentPayload() {
    const title = String(D.title || '').trim();
    const instructions = String(D.instructions || '').trim();
    const dueAt = fromDateTimeLocal(D.dueAtStr);
    const maxRaw = String(D.maxAttemptsStr || '').trim();
    const maxAttempts = maxRaw === '' ? null : Math.max(1, Math.min(1000, Math.floor(Number(maxRaw))));
    const gradePolicy = D.gradePolicy === 'last' ? 'last' : 'best';
    const published = !!D.published;

    if (D.type === 'sight') {
      const sr = clone(D.srState || getSrDefaults());
      if (sr.build) {
        sr.build.hist = [];
        sr.build.sel = null;
      }
      const mode = D.assignMode === 'true_sight_read' ? 'true_sight_read' : 'practice';
      ensureSightExcerpt(sr);
      sr.show = mode === 'true_sight_read' ? false : !!D.showSolfege;
      sr.showCounts = !!D.showCounts;
      if (sr[sr.mode]) sr[sr.mode].showCounts = !!D.showCounts;
      const config = {
        studySeconds: mode === 'true_sight_read' ? D.studySeconds : 0,
        countingSystem: D.countingSystem || 'numbers',
        strictness: {
          rhythm: Math.round(D.strictness.rhythm),
          pitch: Math.round(D.strictness.pitch),
        },
        srState: sr,
      };
      return { title, instructions, type: 'sight', mode, dueAt, maxAttempts, gradePolicy, published, config };
    }

    if (D.type === 'score') {
      const baseSp = clone(D.scoreBaseSpState || {});
      delete baseSp.fileId;
      delete baseSp.xmlId;
      const fromRaw = String(D.scoreFromMeasure || '').trim();
      const toRaw = String(D.scoreToMeasure || '').trim();
      let loop = { on: false, a: 0, b: 0 };
      if (fromRaw || toRaw) {
        const aIdx = resolveMeasureIndex(fromRaw || toRaw, 0);
        const bIdx = resolveMeasureIndex(toRaw || fromRaw, aIdx);
        loop = { on: true, a: Math.min(aIdx, bIdx), b: Math.max(aIdx, bIdx) };
      }
      const focusVal = D.scoreFocus === '' ? null : Number(D.scoreFocus);
      const tempoPct = Math.max(40, Math.min(200, Math.round(Number(D.scoreTempoPct) || 100)));
      const gradeMode = hwtGradeMode(D.scoreGradeMode);
      const spState = {
        ...baseSp,
        name: title,
        gradeMode,
        tempo: tempoPct,
        origBpm: D.scoreOrigBpm || baseSp.origBpm || 0,
        solfege: !!D.scoreSolfege,
        counts: !!D.scoreCounts,
        guidePiano: !!D.scoreGuide && gradeMode !== 'tap',
        gradeGuide: false,   // never inherit the teacher's own guide setting; students turn it on with the headphones tick
        focus: Number.isFinite(focusVal) ? focusVal : null,
        loop,
        zoom: baseSp.zoom ?? 0.85,
      };
      if (D.scoreParts?.length) spState.partNames = clone(D.scoreParts);
      if (D.scoreMeasuresCount) spState.measuresCount = D.scoreMeasuresCount;
      if (D.scoreMeasureNums?.length) spState.measureNums = clone(D.scoreMeasureNums);

      const config = {
        gradeMode,
        countingSystem: D.countingSystem || 'numbers',
        strictness: {
          rhythm: Math.round(D.strictness.rhythm),
          pitch: Math.round(D.strictness.pitch),
        },
        spState,
      };
      return { title, instructions, type: 'score', mode: 'practice', dueAt, maxAttempts, gradePolicy, published, config };
    }

    // Audio-Only
    const prompt = String(D.audioPrompt || '').trim() || instructions;
    const config = {
      prompt,
      countIn: !!D.audioCountIn,
      bpm: Math.max(30, Math.min(240, Math.round(Number(D.audioBpm) || 84))),
      strictness: { rhythm: 25, pitch: 25 },
    };
    return { title, instructions, type: 'audio', mode: 'practice', dueAt, maxAttempts, gradePolicy, published, config };
  }

  // New assignment for several checked classes: each class gets its own copy (its own grades and student list).
  // Classes that worked are unchecked, so fixing a problem and saving again never makes duplicates.
  async function saveToClasses(a, payload) {
    const nameOf = id => D.classes.find(c => c.id === id)?.name || 'Class';
    const done = [], failed = [], noScore = [];
    let first = null;
    // keep this drawer's own state: if the teacher closes and reopens the drawer mid-save, stop touching it
    const mine = D, file = D.type === 'score' && D.scoreFile?.blob ? D.scoreFile : null;
    for (const cid of D.classIds.slice()) {
      let res = await a.createAssignment(cid, payload);
      let saved = res?.ok ? res.assignment : null;
      if (saved && file) {
        const up = await a.uploadAssignmentScore(saved.id, file.blob, file.filename);
        if (!up?.ok) {
          // the copy exists but has no score: remove it so a retry starts clean
          let del = null;
          try { del = await a.deleteAssignment?.(saved.id); } catch { }
          if (del?.ok) { res = up; saved = null; }
          // if that fails too, the copy stays: it counts as done (so a retry doesn't make a second copy) and the teacher uploads the score to it
          else noScore.push(cid);
        }
      }
      if (saved) { done.push(cid); first ||= saved; } else failed.push({ cid, error: res?.error });
    }
    if (D !== mine) return;
    const names = ids => ids.map(nameOf).join(', ');
    const noScoreNote = noScore.length ? ` ${names(noScore)} has no score file yet — open it there and upload the score.` : '';
    if (failed.length) {
      D.classIds = failed.map(f => f.cid);
      D.classId = D.classIds[0];
      D.submitting = false;
      D.error = `${done.length ? `Assigned to ${names(done)}. ` : ''}Could not assign to ${names(D.classIds)}${failed[0].error ? ` (${failed[0].error})` : ''}. ${failed.length > 1 ? 'Those classes are' : 'That class is'} still checked — try again.${noScoreNote}`;
      render();
      if (first) try { window.HW_TEACHER?.onAssignmentSaved?.(first); } catch { }
      return;
    }
    const onSaved = D.opts?.onSaved;
    close();
    try {
      if (typeof onSaved === 'function') onSaved(first);
      if (typeof window.HW_TEACHER?.onAssignmentSaved === 'function' && onSaved !== window.HW_TEACHER.onAssignmentSaved) window.HW_TEACHER.onAssignmentSaved(first);
    } catch { }
    notify(`Assignment created for ${done.length} classes.${noScoreNote}`);
  }

  async function submitDrawer() {
    const a = api();
    if (!D || !a) return;
    if (a.isOffline() || D.plan?.readOnly) {
      D.error = a.isOffline()
        ? 'You are currently offline. Reconnect to save assignments.'
        : (D.plan?.reason || 'Your plan is in read-only mode.');
      render();
      return;
    }

    const title = String(D.title || '').trim();
    if (!title) {
      D.error = 'Enter an assignment title.';
      render();
      return;
    }
    if (!D.editId && !(D.classIds || []).length) {
      D.error = D.classes.length ? 'Check at least one class.' : 'Choose or create a class first.';
      render();
      return;
    }
    const maxRaw = String(D.maxAttemptsStr || '').trim();
    if (maxRaw !== '') {
      const m = Number(maxRaw);
      if (!Number.isFinite(m) || m < 1 || m > 1000) {
        D.error = 'Max attempts must be blank (unlimited) or between 1 and 1000.';
        render();
        return;
      }
    }
    if (D.type === 'score') {
      if (D.scoreLoading) {
        D.error = 'Still reading the score file — please wait a moment.';
        render();
        return;
      }
      if (D.msczWarn) {
        D.error = MUSESCORE_WARN;
        render();
        return;
      }
      if (!D.scoreFile && !D.editHasScoreFile) {
        D.error = 'Attach a MusicXML (.mxl, .musicxml, or .xml) score file first.';
        render();
        return;
      }
    }

    D.submitting = true;
    D.error = '';
    render();

    const payload = buildAssignmentPayload();
    if (!D.editId && D.classIds.length > 1) return saveToClasses(a, payload);
    if (!D.editId) D.classId = D.classIds[0];
    let res;
    if (D.editId) {
      res = await a.updateAssignment(D.editId, {
        title: payload.title,
        instructions: payload.instructions,
        mode: payload.mode,
        config: payload.config,
        dueAt: payload.dueAt,
        maxAttempts: payload.maxAttempts,
        gradePolicy: payload.gradePolicy,
        published: payload.published,
      });
    } else {
      res = await a.createAssignment(D.classId, payload);
    }

    if (!D) return;
    if (!res?.ok || !res.assignment) {
      D.submitting = false;
      D.error = res?.error || 'Could not save assignment.';
      render();
      return;
    }

    let saved = res.assignment;
    if (D.type === 'score' && D.scoreFile?.blob) {
      const upRes = await a.uploadAssignmentScore(saved.id, D.scoreFile.blob, D.scoreFile.filename);
      if (!D) return;
      if (!upRes?.ok) {
        // Assignment record now exists; switch drawer into edit mode so retry uploads without duplicating.
        D.editId = saved.id;
        D.submitting = false;
        D.error = upRes?.error || 'Assignment created, but uploading the score file failed. Fix the file and click Save Changes.';
        render();
        return;
      }
      if (upRes.assignment) saved = upRes.assignment;
    }

    const onSaved = D.opts?.onSaved;
    const wasEdit = !!D.editId;
    close();

    try {
      if (typeof onSaved === 'function') onSaved(saved);
      if (typeof window.HW_TEACHER?.onAssignmentSaved === 'function' && onSaved !== window.HW_TEACHER.onAssignmentSaved) {
        window.HW_TEACHER.onAssignmentSaved(saved);
      }
    } catch { }
    notify(wasEdit ? 'Assignment updated.' : 'Assignment created.');
  }

  // ---------- Rendering
  function renderSignInBody() {
    const au = D.auth;
    const isDemo = !!api()?.isDemoMode?.();
    const summaryLine = D.type === 'sight'
      ? buildSightSummary(D.srState).join(' · ')
      : D.type === 'score'
        ? `Score Practice${D.scoreFile?.filename ? ` · ${D.scoreFile.filename}` : ''}`
        : 'Audio-Only Recording';

    return `
      <div class="hwt-summary-box">
        <strong>Ready to assign after sign-in</strong>
        <div class="small muted">${esc(summaryLine)}</div>
      </div>
      <div class="hwt-auth-card" style="margin:0;padding:16px">
        <div class="row" style="justify-content:space-between;align-items:center">
          <h3 style="margin:0">Sign in to Online Homework</h3>
          <span class="hwt-pill ok">30-Day Free Trial</span>
        </div>
        <p class="small muted" style="margin:0">Start your free 30-day trial (no credit card) or sign back in — your ${D.type === 'score' ? 'score and settings' : 'exercise and settings'} stay right here. Prefer Google? Sign in with Google from the Online Homework tab, then come back.</p>
        ${au.error ? `<div class="hwt-banner readonly">${escHtml(au.error)}</div>` : ''}
        ${au.step === 'email' ? `
          <div class="hwt-field-grid">
            <label class="fld"><span>School email</span><input type="email" data-hwt-input="auth-email" value="${esc(au.email)}" placeholder="teacher@school.edu" autocomplete="email"></label>
            <label class="fld"><span>Your name (first time)</span><input type="text" data-hwt-input="auth-name" value="${esc(au.name)}" placeholder="Ms. Rivera"></label>
          </div>
          <label class="chk">
            <input type="checkbox" data-hwt-change="auth-ephemeral" ${au.ephemeral ? 'checked' : ''}>
            <span>Shared / classroom computer (sign out when browser closes)</span>
          </label>
          <div class="row">
            <button type="button" class="btn primary" data-hwt="auth-send" ${au.busy ? 'disabled' : ''}>${au.busy ? 'Sending code…' : 'Start Free Trial / Send Sign-In Code'}</button>          </div>
        ` : `
          <p class="small" style="margin:0">Enter the 6-digit code sent to <strong>${esc(au.email)}</strong>.</p>
          ${au.devCode ? `
            <div class="hwt-devcode">
              <span class="small">Preview code: <code>${esc(au.devCode)}</code></span>
              <button type="button" class="btn small" data-hwt="auth-use-dev">Use preview code ${esc(au.devCode)}</button>
            </div>
          ` : ''}
          <div class="hwt-field-grid">
            <label class="fld" style="grid-column:1 / -1"><span>6-digit code</span><input type="text" inputmode="numeric" maxlength="6" data-hwt-input="auth-code" value="${esc(au.code)}" placeholder="123456"></label>
          </div>
          <div class="row">
            <button type="button" class="btn primary" data-hwt="auth-verify" ${au.busy ? 'disabled' : ''}>${au.busy ? 'Signing in…' : 'Verify & Continue'}</button>
            <button type="button" class="btn" data-hwt="auth-resend" ${au.busy ? 'disabled' : ''}>Resend Code</button>
            <button type="button" class="btn ghost" data-hwt="auth-back" ${au.busy ? 'disabled' : ''}>Use different email</button>
          </div>
        `}
      </div>
    `;
  }

  function renderPlanBanners() {
    const a = api();
    const out = [];
    if (a?.isOffline?.()) {
      out.push('<div class="hwt-banner offline">Offline mode — reconnect to the internet to create or edit assignments.</div>');
    } else if (D.plan?.readOnly) {
      out.push(`<div class="hwt-banner readonly">${esc(D.plan.reason || 'Your Online Homework plan is in read-only mode. Upgrade in App settings → Homework → Account & Plan to create or edit assignments.')}</div>`);
    } else if (D.plan?.inGrace && D.plan.warning) {
      out.push(`<div class="hwt-banner warn">${esc(D.plan.warning)}</div>`);
    }
    return out.join('');
  }

  function renderPickerBody() {
    return `
      <p class="small muted">Choose the type of homework assignment to create:</p>
      <div style="display:flex;flex-direction:column;gap:10px">
        <button type="button" class="btn hwt-pick-btn" data-hwt="pick-type" data-type="sight">
          <strong>Sight Reading</strong>
          <span class="small muted">Use your saved Sight-Reading presets or default Solfege / Rhythm settings (Practice or True Sight-Read timer).</span>
        </button>
        <button type="button" class="btn hwt-pick-btn" data-hwt="pick-type" data-type="score">
          <strong>Score Practice</strong>
          <span class="small muted">Upload a MusicXML (.mxl or .musicxml) score or pick one from your Rehearsal library.</span>
        </button>
        <button type="button" class="btn hwt-pick-btn" data-hwt="pick-type" data-type="audio">
          <strong>Audio-Only Recording</strong>
          <span class="small muted">Give students a singing or speaking prompt with optional 4-beat count-in and metronome.</span>
        </button>
        ${typeof D.opts?.onWorksheet === 'function' ? `
        <button type="button" class="btn hwt-pick-btn" data-hwt="pick-type" data-type="worksheet">
          <strong>Theory Worksheet</strong>
          <span class="small muted">Build a worksheet of note names, key signatures, intervals, triads or your own questions. Graded for you.</span>
        </button>` : ''}
      </div>
    `;
  }

  function renderStrictnessSliders(tempo, rhythmOnlyNote) {
    const sp = computeStrictSpec(D.strictness.rhythm, D.strictness.pitch, tempo);
    return `
      <details class="hwt-strict-box">
        <summary class="small" style="cursor:pointer;font-weight:600">Advanced Grading Settings (${esc(sp.label)} · ±${sp.rhythmMs} ms${rhythmOnlyNote ? '' : ` / ±${sp.pitchCents}¢`})</summary>
        <div style="margin-top:10px;display:flex;flex-direction:column;gap:10px">
          <div class="hwt-strict-row">
            <div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline">
              <label for="hwt-sr-r"><strong>Rhythm strictness</strong></label>
              <span class="small muted" data-hwt-strict-r>${esc(sp.rhythmLabel)} (±${sp.rhythmMs} ms · ±${sp.beatPct}% beat)</span>
            </div>
            <input id="hwt-sr-r" type="range" min="0" max="100" step="1" data-hwt-input="strict-rhythm" value="${D.strictness.rhythm}">
          </div>
          <div class="hwt-strict-row">
            <div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline">
              <label for="hwt-sr-p"><strong>Pitch strictness</strong></label>
              <span class="small muted" data-hwt-strict-p>${esc(sp.pitchLabel)} (±${sp.pitchCents}¢)</span>
            </div>
            <input id="hwt-sr-p" type="range" min="0" max="100" step="1" data-hwt-input="strict-pitch" value="${D.strictness.pitch}">
            ${rhythmOnlyNote ? '<div class="small muted">Pitch is not graded in Rhythm-only mode.</div>' : ''}
          </div>
        </div>
      </details>
    `;
  }

  function renderSightSection() {
    const sr = D.srState || (D.srState = getSrDefaults());
    const presets = getSavedPresets();
    const isBuildMode = sr.mode === 'build';
    const curMode = sr.mode === 'rhythm' ? 'rhythm' : 'solfege';
    const eff = sightEffectiveMode(sr);
    const o = sr[curMode] || sr.solfege || sr.rhythm || {};
    const isTrue = D.assignMode === 'true_sight_read';
    const isRhythmOnly = eff === 'rhythm';
    const tempo = Number(o.tempo || (curMode === 'rhythm' ? 80 : 72));
    // melodies can use compound meters too (sight.js srCellTable gives each meter's singable choices)
    const hasMelCompound = typeof srCellTable === 'function';
    const meters = curMode === 'rhythm' || hasMelCompound ? Object.keys(SIGHT_METERS) : ['2/4', '3/4', '4/4'];
    const isComp = SIGHT_METERS[o.ts || '4/4']?.[1] === 'compound';
    const cellTable = curMode === 'rhythm'
      ? (isComp ? SIGHT_COMPOUND : SIGHT_SIMPLE)
      : hasMelCompound ? srCellTable('solfege', o.ts || '4/4')
      : Object.fromEntries(SIGHT_MEL_KEYS.map(k => [k, SIGHT_SIMPLE[k]]).filter(([, v]) => v));
    const activeCells = new Set(Array.isArray(o.cells) ? o.cells : ['q', 'h', 'w']);
    const showPreviewBox = isBuildMode || !!D.showPreview;

    return `
      ${typeof PERC_LESSONS !== 'undefined' ? `
        <label class="fld">
          <span>Percussion lessons</span>
          <select data-hwt-change="perc-lesson">
            <option value="" ${!D.percLessonId ? 'selected' : ''}>Choose a ready-made drum lesson…</option>
            ${PERC_LESSONS.optionsHTML(esc, D.percLessonId || '')}
          </select>
          ${D.percLessonId ? `<span class="small muted">${esc(PERC_LESSONS.hint(D.percLessonId))}</span>` : ''}
        </label>
      ` : ''}
      ${showPreviewBox ? `
        <div class="hwt-sr-preview">
          <div class="hwt-sr-preview-head">
            <div>
              <strong>Exercise preview</strong>
              <span class="small muted">${isTrue ? ' · Hidden until student starts study timer' : ''}</span>
            </div>
            <div class="row">
              ${typeof srPlay === 'function' ? `<button type="button" class="btn small ${previewPlaying ? 'primary' : ''}" data-hwt="sr-preview-play">${previewPlaying ? '■ Stop' : '▶ Listen'}</button>` : ''}
              ${!isBuildMode && !(curMode === 'rhythm' && o.pattern) ? `<button type="button" class="btn small" data-hwt="sr-regen">↻ New Example</button>` : ''}
            </div>
          </div>
          <div class="sr-staff hwt-sr-preview-staff" id="hwt-drawer-sr-staff"></div>
        </div>
      ` : ''}

      <div class="hwt-sr-editor">
        <div class="row" style="justify-content:space-between">
          <strong style="font-size:13px">Exercise settings</strong>
          ${isBuildMode ? `
            <button type="button" class="btn small" data-hwt="sr-mode" data-sr-mode="solfege">Switch to Generated</button>
          ` : `
            <div class="row">
              <button type="button" class="btn small ${curMode === 'solfege' ? 'primary' : ''}" data-hwt="sr-mode" data-sr-mode="solfege">Solfege</button>
              <button type="button" class="btn small ${curMode === 'rhythm' ? 'primary' : ''}" data-hwt="sr-mode" data-sr-mode="rhythm">Rhythm</button>
            </div>
          `}
        </div>

        ${isBuildMode ? `
          <div class="small muted">Custom built excerpt (${buildSightSummary(sr).map(esc).join(' · ')}). Switch to Generated to edit key, range, or random patterns.</div>
        ` : `
          <div class="hwt-field-grid">
            ${curMode === 'solfege' ? `
              <label class="fld">
                <span>Key</span>
                <select data-hwt-change="sr-key">
                  ${SIGHT_KEYS.map(k => `<option value="${esc(k)}" ${(o.key || 'C') === k ? 'selected' : ''}>${esc(k.replace('b', '♭'))}</option>`).join('')}
                </select>
              </label>
              <label class="fld">
                <span>Mode / Scale</span>
                <select data-hwt-change="sr-scale">
                  <option value="major" ${(o.scale || 'major') === 'major' ? 'selected' : ''}>Major</option>
                  <option value="minor" ${o.scale === 'minor' ? 'selected' : ''}>Minor (do-based)</option>
                </select>
              </label>
              <label class="fld">
                <span>Clef</span>
                <select data-hwt-change="sr-clef">
                  <option value="treble" ${(o.clef || 'treble') !== 'bass' ? 'selected' : ''}>Treble</option>
                  <option value="bass" ${o.clef === 'bass' ? 'selected' : ''}>Bass</option>
                </select>
              </label>
              <label class="fld">
                <span>Range</span>
                <select data-hwt-change="sr-range">
                  ${Object.entries(SIGHT_RANGES).map(([k, lbl]) => `<option value="${esc(k)}" ${(o.range || 'do-sol') === k ? 'selected' : ''}>${esc(lbl)}</option>`).join('')}
                </select>
              </label>
              <label class="fld">
                <span>Motion / Leaps</span>
                <select data-hwt-change="sr-leap">
                  ${Object.entries(SIGHT_LEAPS).map(([k, lbl]) => `<option value="${esc(k)}" ${(o.leap || 'step') === k ? 'selected' : ''}>${esc(lbl)}</option>`).join('')}
                </select>
              </label>
              <label class="fld">
                <span>Melody style</span>
                <select data-hwt-change="sr-melodyStyle">
                  <option value="patterns" ${o.melodyStyle === 'patterns' ? 'selected' : ''}>Sequences</option>
                  <option value="mixed" ${(o.melodyStyle || 'mixed') === 'mixed' ? 'selected' : ''}>Mixed</option>
                  <option value="free" ${o.melodyStyle === 'free' ? 'selected' : ''}>Free</option>
                </select>
              </label>
            ` : ''}

            <label class="fld">
              <span>Meter</span>
              <select data-hwt-change="sr-ts">
                ${meters.map(ts => `<option value="${esc(ts)}" ${(o.ts || '4/4') === ts ? 'selected' : ''}>${esc(ts)}</option>`).join('')}
              </select>
            </label>
            <div class="fld">
              <span>Measures</span>
              <div class="hwt-stepper">
                <button type="button" class="btn small" data-hwt="sr-measures-step" data-delta="-1">−</button>
                <input type="number" min="1" max="16" data-hwt-input="sr-measures" value="${esc(o.measures || 4)}">
                <button type="button" class="btn small" data-hwt="sr-measures-step" data-delta="1">+</button>
              </div>
            </div>
            <label class="fld">
              <span>Tempo (BPM)</span>
              <input type="number" min="30" max="200" data-hwt-input="sr-tempo" value="${esc(tempo)}">
            </label>
            <label class="fld">
              <span>Count-in</span>
              <select data-hwt-change="sr-countIn">
                <option value="0" ${Number(o.countIn ?? 1) === 0 ? 'selected' : ''}>None</option>
                <option value="1" ${Number(o.countIn ?? 1) === 1 ? 'selected' : ''}>1 bar</option>
                <option value="2" ${Number(o.countIn ?? 1) === 2 ? 'selected' : ''}>2 bars</option>
              </select>
            </label>
          </div>

          <div class="row" style="gap:14px">
            ${curMode === 'solfege' ? `
              <label class="chk">
                <input type="checkbox" data-hwt-change="sr-startDo" ${o.startDo !== false ? 'checked' : ''}>
                <span>Start on do</span>
              </label>
            ` : ''}
            <label class="chk">
              <input type="checkbox" data-hwt-change="sr-ties" ${o.ties ? 'checked' : ''}>
              <span>Tied notes</span>
            </label>
            <label class="chk">
              <input type="checkbox" data-hwt-change="sr-metronome" ${o.metronome !== false ? 'checked' : ''}>
              <span>Metronome click</span>
            </label>
            ${curMode === 'rhythm' && o.pattern ? `
              <label class="chk" title="Swaps every R and L, for students who lead with the left hand">
                <input type="checkbox" data-hwt-change="sr-lefty" ${o.lefty ? 'checked' : ''}>
                <span>Lefty sticking</span>
              </label>
            ` : ''}
          </div>

          <div class="fld">
            <span>Allowed rhythms</span>
            <div class="hwt-rhy-pills">
              ${Object.entries(cellTable).map(([k, cell]) => {
                const on = activeCells.has(k);
                return `<label class="hwt-rhy-pill ${on ? 'on' : ''}"><input type="checkbox" data-hwt-change="sr-cell" data-cell="${esc(k)}" ${on ? 'checked' : ''}><span>${esc(cell.label || k)}</span></label>`;
              }).join('')}
            </div>
          </div>

          <label class="chk">
            <input type="checkbox" data-hwt-change="sr-toggle-preview" ${D.showPreview ? 'checked' : ''}>
            <span>Preview &amp; lock a specific example</span>
          </label>
        `}
      </div>

      <div class="hwt-field-grid">
        <label class="fld" style="grid-column:1 / -1">
          <span>Saved preset</span>
          <select data-hwt-change="sr-preset">
            <option value="" ${!D.selectedPresetId ? 'selected' : ''}>${presets.length ? 'Current settings (or choose a saved preset…)' : 'Current settings (no saved presets yet)'}</option>
            ${presets.map(p => `<option value="${esc(p.id)}" ${D.selectedPresetId === p.id ? 'selected' : ''}>${esc(p.name)} (${p.mode === 'rhythm' ? 'Rhythm' : 'Solfege'})</option>`).join('')}
          </select>
        </label>

        <div class="fld" style="grid-column:1 / -1">
          <span>Assignment mode</span>
          <div class="row">
            <button type="button" class="btn small ${!isTrue ? 'primary' : ''}" data-hwt="assign-mode" data-mode="practice">Practice</button>
            <button type="button" class="btn small ${isTrue ? 'primary' : ''}" data-hwt="assign-mode" data-mode="true_sight_read">True Sight-Read</button>
          </div>
          <div class="small muted">${isTrue ? 'Excerpt stays hidden until the student starts their study timer, then auto-records at 0:00.' : 'Students can preview the music and practice before submitting.'}</div>
        </div>

        ${isTrue ? `
          <div class="fld" style="grid-column:1 / -1">
            <span>Study timer before auto-record</span>
            <div class="row">
              ${[15, 30, 45, 60].map(sec => `<button type="button" class="btn small ${D.studySeconds === sec ? 'primary' : ''}" data-hwt="study-sec" data-sec="${sec}">${sec}s</button>`).join('')}
            </div>
          </div>
        ` : ''}

        <div class="row" style="grid-column:1 / -1;gap:14px">
          ${!isRhythmOnly ? `
            <label class="chk">
              <input type="checkbox" data-hwt-change="showSolfege" ${D.showSolfege ? 'checked' : ''}>
              <span>Show Solfege syllables</span>
            </label>
          ` : ''}
          <label class="chk">
            <input type="checkbox" data-hwt-change="showCounts" ${D.showCounts ? 'checked' : ''}>
            <span>Show Rhythm counts</span>
          </label>
        </div>

        <label class="fld" style="grid-column:1 / -1">
          <span>Counting system</span>
          <select data-hwt-change="countingSystem">
            ${RHY_SYSTEMS.map(([v, l]) => `<option value="${esc(v)}" ${D.countingSystem === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}
          </select>
        </label>
      </div>

      ${renderStrictnessSliders(tempo, isRhythmOnly)}
    `;
  }

  function renderScoreSection() {
    const lib = typeof spLibrary === 'function' ? spLibrary() : [];
    const origBpm = D.scoreOrigBpm || 0;
    const liveBpm = origBpm > 0 ? Math.round(origBpm * ((Number(D.scoreTempoPct) || 100) / 100)) : '';
    const isTapOrRhy = D.scoreGradeMode === 'rhythm' || D.scoreGradeMode === 'tap';

    return `
      <div class="hwt-summary-box">
        <strong>Score file (.mxl / .musicxml)</strong>
        <div class="small">
          ${D.scoreLoading
            ? 'Reading score file…'
            : D.scoreFile
              ? `${esc(D.scoreFile.filename)} (${formatBytes(D.scoreFile.size)})`
              : D.editHasScoreFile
                ? `Uploaded: ${esc(D.existingScoreFilename || 'Score.musicxml')} (choose a new file below to replace)`
                : 'No MusicXML file selected yet.'}
        </div>
      </div>

      ${D.msczWarn ? `<div class="hwt-mscz-warn">${esc(MUSESCORE_WARN)}</div>` : ''}
      ${D.scoreLoadError ? `<div class="hwt-banner warn">${esc(D.scoreLoadError)}</div>` : ''}

      <div class="hwt-field-grid">
        ${lib.length ? `
          <label class="fld" style="grid-column:1 / -1">
            <span>Use a score from Rehearsal</span>
            <select data-hwt-change="score-lib-pick">
              <option value="">Choose a score…</option>
              ${lib.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}
            </select>
          </label>
        ` : ''}

        <label class="fld" style="grid-column:1 / -1">
          <span>${D.scoreFile || D.editHasScoreFile ? 'Replace MusicXML file (.mxl, .musicxml, .xml)' : 'Upload MusicXML file (.mxl, .musicxml, .xml)'}</span>
          <input type="file" accept=".mxl,.musicxml,.xml" data-hwt-change="score-file">
          <span class="small muted">Max 10 MB. MuseScore (.mscz) files must be exported to MusicXML first.</span>
        </label>

        ${D.scoreParts.length ? `
          <label class="fld" style="grid-column:1 / -1">
            <span>Voice part focus</span>
            <select data-hwt-change="score-focus">
              <option value="" ${D.scoreFocus === '' ? 'selected' : ''}>All parts (student chooses)</option>
              ${D.scoreParts.map(p => `<option value="${p.index}" ${String(D.scoreFocus) === String(p.index) ? 'selected' : ''}>${esc(p.name)}${p.acc ? ' (Accomp.)' : ''}</option>`).join('')}
            </select>
          </label>
        ` : ''}

        <label class="fld">
          <span>From measure (optional)</span>
          <input type="number" min="1" data-hwt-input="score-from" value="${esc(D.scoreFromMeasure)}" placeholder="All">
        </label>
        <label class="fld">
          <span>To measure (optional)</span>
          <input type="number" min="1" data-hwt-input="score-to" value="${esc(D.scoreToMeasure)}" placeholder="End">
        </label>

        <label class="fld">
          <span>Tempo (%)</span>
          <input type="number" min="40" max="200" data-hwt-input="score-tempo-pct" value="${esc(D.scoreTempoPct)}">
        </label>
        <label class="fld">
          <span>Tempo (BPM)${origBpm ? ` · orig ${origBpm}` : ''}</span>
          <input type="number" min="20" max="300" data-hwt-input="score-tempo-bpm" value="${esc(liveBpm)}" placeholder="${origBpm ? '' : 'Score default'}" ${origBpm ? '' : 'disabled'}>
        </label>

        <label class="fld" style="grid-column:1 / -1">
          <span>Grading mode</span>
          <select data-hwt-change="score-gradeMode">
            <option value="mic" ${D.scoreGradeMode === 'mic' ? 'selected' : ''}>Microphone (Pitch + Rhythm)</option>
            <option value="tap" ${D.scoreGradeMode === 'tap' ? 'selected' : ''}>Tap Rhythm (Space / Touch)</option>
          </select>
        </label>

        <div class="row" style="grid-column:1 / -1;gap:14px">
          <label class="chk">
            <input type="checkbox" data-hwt-change="score-solfege" ${D.scoreSolfege ? 'checked' : ''}>
            <span>Show Solfege</span>
          </label>
          <label class="chk">
            <input type="checkbox" data-hwt-change="score-counts" ${D.scoreCounts ? 'checked' : ''}>
            <span>Show Counts</span>
          </label>
          ${D.scoreGradeMode === 'tap' || (D.scoreParts?.length || 2) < 2 ? '' : `<label class="chk">
            <input type="checkbox" data-hwt-change="score-guide" ${D.scoreGuide ? 'checked' : ''}>
            <span>Play the other parts on piano while students sing <small>(students confirm they have headphones)</small></span>
          </label>`}
        </div>

        <label class="fld" style="grid-column:1 / -1">
          <span>Counting system</span>
          <select data-hwt-change="countingSystem">
            ${RHY_SYSTEMS.map(([v, l]) => `<option value="${esc(v)}" ${D.countingSystem === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}
          </select>
        </label>
      </div>

      ${renderStrictnessSliders(liveBpm || 84, isTapOrRhy)}
    `;
  }

  function renderAudioSection() {
    return `
      <div class="hwt-field-grid">
        <label class="fld" style="grid-column:1 / -1">
          <span>Recording prompt</span>
          <textarea rows="3" data-hwt-input="audio-prompt" placeholder="e.g. Sing a 5-note major scale on “ah” with steady breath support.">${esc(D.audioPrompt)}</textarea>
        </label>
        <label class="chk" style="align-self:end;padding-bottom:6px">
          <input type="checkbox" data-hwt-change="audio-countIn" ${D.audioCountIn ? 'checked' : ''}>
          <span>4-beat count-in</span>
        </label>
        <label class="fld">
          <span>Metronome BPM</span>
          <input type="number" min="30" max="240" data-hwt-input="audio-bpm" value="${esc(D.audioBpm)}">
        </label>
      </div>
    `;
  }

  function renderSharedFields(blocked) {
    const clsName = D.classes.find(c => c.id === D.classId)?.name || 'Class';
    return `
      <div class="hwt-field-grid">
        ${D.editId ? `
          <label class="fld" style="grid-column:1 / -1">
            <span>Class</span>
            <input type="text" value="${esc(clsName)}" disabled>
          </label>
        ` : `
          <div class="fld" style="grid-column:1 / -1">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
              <span class="small muted">${D.classes.length > 1 ? 'Classes (check every class that gets this assignment)' : 'Class'}</span>
              <button type="button" class="btn small" data-hwt="toggle-new-class" ${blocked ? 'disabled' : ''}>${D.newClassOpen ? 'Cancel' : '+ New Class'}</button>
            </div>
            ${D.classes.length ? `
              <div class="hwt-class-picks">
                ${D.classes.length > 2 ? `
                  <label class="chk"><input type="checkbox" data-hwt-change="classPickAll" ${D.classIds.length === D.classes.length ? 'checked' : ''}><span><strong>All classes</strong></span></label>
                ` : ''}
                ${D.classes.map(c => `
                  <label class="chk"><input type="checkbox" data-hwt-change="classPick" value="${esc(c.id)}" ${(D.classIds || []).includes(c.id) ? 'checked' : ''}><span>${esc(c.name)} <span class="muted">(${esc(c.joinCode || '')})</span></span></label>
                `).join('')}
              </div>
            ` : `
              <div class="small muted">${D.loadingMeta ? 'Loading classes…' : 'No classes yet — create your first class below.'}</div>
            `}
            ${D.newClassOpen ? `
              <div class="row" style="margin-top:4px">
                <input type="text" class="grow" data-hwt-input="newClassName" value="${esc(D.newClassName)}" placeholder="e.g. Concert Choir — Period 2">
                <button type="button" class="btn small primary" data-hwt="create-class" ${blocked || D.creatingClass ? 'disabled' : ''}>${D.creatingClass ? 'Creating…' : 'Create'}</button>
              </div>
            ` : ''}
          </div>
        `}

        <label class="fld" style="grid-column:1 / -1">
          <span>Title</span>
          <input type="text" data-hwt-input="title" value="${esc(D.title)}" placeholder="Assignment title">
        </label>

        <label class="fld" style="grid-column:1 / -1">
          <span>Instructions (optional)</span>
          <textarea rows="2" data-hwt-input="instructions" placeholder="Guidance for students…">${esc(D.instructions)}</textarea>
        </label>

        <label class="fld">
          <span>Due date (optional)</span>
          <input type="datetime-local" data-hwt-input="dueAt" value="${esc(D.dueAtStr)}">
        </label>
        <label class="fld">
          <span>Max attempts (blank = unlimited)</span>
          <input type="number" min="1" max="1000" data-hwt-input="maxAttempts" value="${esc(D.maxAttemptsStr)}" placeholder="Unlimited">
        </label>

        <label class="fld">
          <span>Grade policy</span>
          <select data-hwt-change="gradePolicy">
            <option value="best" ${D.gradePolicy === 'best' ? 'selected' : ''}>Best attempt</option>
            <option value="last" ${D.gradePolicy === 'last' ? 'selected' : ''}>Most recent attempt</option>
          </select>
        </label>
        <label class="chk" style="align-self:end;padding-bottom:6px">
          <input type="checkbox" data-hwt-change="published" ${D.published ? 'checked' : ''}>
          <span>Published to students</span>
        </label>
      </div>
    `;
  }

  function render() {
    if (!D) return;
    const backdrop = ensureMount();
    const a = api();
    const signedIn = !!a?.getToken?.();
    const offline = !!a?.isOffline?.();
    const readOnly = !!D.plan?.readOnly;
    const blocked = offline || readOnly;

    const headTitle = !signedIn
      ? 'Sign In to Assign Homework'
      : D.editId
        ? 'Edit Homework Assignment'
        : D.pickerMode
          ? 'New Homework Assignment'
          : D.type === 'sight'
            ? 'Assign Sight Reading'
            : D.type === 'score'
              ? 'Assign Score Practice'
              : 'Assign Audio Recording';

    let bodyHTML = '';
    if (!signedIn) {
      bodyHTML = renderSignInBody();
    } else if (D.pickerMode) {
      bodyHTML = renderPlanBanners() + renderPickerBody();
    } else {
      bodyHTML = `
        ${renderPlanBanners()}
        ${D.error ? `<div class="hwt-banner warn">${esc(D.error)}</div>` : ''}
        ${!D.editId && D.opts?.fromPicker ? `<div style="margin-bottom:8px"><button type="button" class="btn small" data-hwt="back-picker">← Change assignment type</button></div>` : ''}
        ${renderSharedFields(blocked)}
        <hr style="border:none;border-top:1px solid var(--e-line);margin:14px 0">
        ${D.type === 'sight' ? renderSightSection() : D.type === 'score' ? renderScoreSection() : renderAudioSection()}
      `;
    }

    const showSubmit = signedIn && !D.pickerMode;
    const footHTML = `
      ${showSubmit && D.editId ? `<button type="button" class="btn" data-hwt="preview-assignment" ${offline || D.submitting ? 'disabled' : ''} title="Open this saved assignment in a Student Sandbox tab">Preview as Student ↗</button>` : ''}
      <span class="grow"></span>
      <button type="button" class="btn" data-hwt="close">${showSubmit ? 'Cancel' : 'Close'}</button>
      ${showSubmit ? `<button type="button" class="btn primary" data-hwt="submit" ${blocked || D.submitting ? 'disabled' : ''}>${D.submitting ? 'Saving…' : D.editId ? 'Save Changes' : 'Create Assignment'}</button>` : ''}
    `;

    const prevScroll = backdrop.querySelector('.hwt-drawer-body')?.scrollTop || 0;

    backdrop.innerHTML = `
      <div class="hwt-drawer">
        <div class="hwt-drawer-head">
          <h3 style="margin:0">${esc(headTitle)}</h3>
          <button type="button" class="iconbtn" data-hwt="close" aria-label="Close">✕</button>
        </div>
        <div class="hwt-drawer-body">${bodyHTML}</div>
        <div class="hwt-drawer-foot">${footHTML}</div>
      </div>
    `;

    if (signedIn && !D.pickerMode && D.type === 'sight' && (D.srState?.mode === 'build' || D.showPreview)) {
      renderSightPreviewStaff();
    }
    const nextBody = backdrop.querySelector('.hwt-drawer-body');
    if (nextBody && prevScroll > 0) {
      nextBody.scrollTop = prevScroll;
    }
  }

  // ---------- Public Openers
  function openFromSight(st, viewObj, opts = {}) {
    D = createBaseState(opts);
    D.type = 'sight';
    const base = getSrDefaults();
    const src = clone(st || viewObj || base);
    if (src.build) {
      src.build.hist = [];
      src.build.sel = null;
    }
    if (viewObj?.mode === 'rhythm' && src.mode === 'solfege') {
      src.solRhythm = true;
    }
    D.srState = {
      ...base,
      ...src,
      rhythm: { ...base.rhythm, ...(src.rhythm || {}) },
      solfege: { ...base.solfege, ...(src.solfege || {}) },
    };
    D.showSolfege = !!D.srState.show;
    D.showCounts = !!(D.srState[D.srState.mode]?.showCounts ?? D.srState.showCounts);
    D.showPreview = D.srState.mode === 'build';
    D.title = defaultSightTitle(D.srState);
    render();
    loadTeacherContext();
  }

  function openFromScore(ctl, opts = {}) {
    D = createBaseState(opts);
    D.type = 'score';
    const st = ctl?.st || {};
    const sc = ctl?.sc || null;
    D.scoreBaseSpState = clone(st);
    D.scoreTempoPct = Math.max(40, Math.min(200, Math.round(Number(st.tempo) || 100)));
    D.scoreGradeMode = hwtGradeMode(st.gradeMode);
    D.scoreSolfege = !!st.solfege;
    D.scoreCounts = !!st.counts;
    D.scoreGuide = false;   // a published guide is a deliberate choice, not the teacher's own practice setting

    if (sc?.lines) {
      D.scoreParts = sc.lines.map((l, i) => ({ index: i, name: l.name || `Part ${i + 1}`, acc: !!l.acc }));
    }
    if (sc?.measures) {
      D.scoreMeasuresCount = sc.measures.length;
      D.scoreMeasureNums = sc.measures.map((m, i) => m.num ?? String(i + 1));
    }
    if (sc) {
      const startIdx = st.loop?.on ? Math.min(st.loop.a, st.loop.b) : (ctl.startAt || 0);
      if (typeof spBpmAt === 'function') {
        D.scoreOrigBpm = Math.round(spBpmAt(sc, sc.measures[startIdx]?.start || 0)) || 0;
      } else if (sc.tempos?.[0]?.bpm) {
        D.scoreOrigBpm = Math.round(Number(sc.tempos[0].bpm)) || 0;
      }
    }
    if (Array.isArray(st.focus)) D.scoreFocus = st.focus.length ? String(st.focus[0]) : '';
    else if (st.focus != null) D.scoreFocus = String(st.focus);

    if (st.loop?.on) {
      const a = Math.min(st.loop.a, st.loop.b);
      const b = Math.max(st.loop.a, st.loop.b);
      D.scoreFromMeasure = D.scoreMeasureNums[a] || String(a + 1);
      D.scoreToMeasure = D.scoreMeasureNums[b] || String(b + 1);
    }

    const fileMeta = (typeof S !== 'undefined' && S?.files?.[st.fileId]) ? S.files[st.fileId] : null;
    const rawName = fileMeta?.name || st.name || 'Score';
    D.title = rawName.replace(/\.(mxl|musicxml|xml|mscz|mscx)$/i, '').trim() || 'Score Practice';

    render();
    if (st.fileId) {
      extractScoreFromFileId(st.fileId, st.xmlId || null, rawName, true);
    }
    loadTeacherContext();
  }

  function openAudio(opts = {}) {
    D = createBaseState(opts);
    D.type = 'audio';
    D.title = 'Audio Recording Check-In';
    D.audioPrompt = '';
    D.audioCountIn = true;
    D.audioBpm = 84;
    render();
    loadTeacherContext();
  }

  function openPicker(opts = {}) {
    D = createBaseState({ ...(opts || {}), fromPicker: true });
    D.pickerMode = true;
    D.type = 'sight';
    D.title = defaultSightTitle(D.srState);
    render();
    loadTeacherContext();
  }

  function openEdit(assignment, opts = {}) {
    if (!assignment) return;
    D = createBaseState({ ...(opts || {}), classId: assignment.classId });
    D.editId = assignment.id;
    D.classId = assignment.classId;
    D.type = assignment.type || 'sight';
    D.title = assignment.title || '';
    D.titleTouched = true;
    D.instructions = assignment.instructions || '';
    D.dueAtStr = toDateTimeLocal(assignment.dueAt);
    D.maxAttemptsStr = assignment.maxAttempts != null ? String(assignment.maxAttempts) : '';
    D.gradePolicy = assignment.gradePolicy === 'last' ? 'last' : 'best';
    D.published = assignment.published !== false;

    const cfg = assignment.config || {};
    D.countingSystem = cfg.countingSystem || D.countingSystem;
    if (cfg.strictness) {
      D.strictness = {
        rhythm: Math.max(0, Math.min(100, Number(cfg.strictness.rhythm ?? 25))),
        pitch: Math.max(0, Math.min(100, Number(cfg.strictness.pitch ?? 25))),
      };
    }

    if (D.type === 'sight') {
      const base = getSrDefaults();
      const incoming = clone(cfg.srState || {});
      const mode = incoming.mode === 'rhythm' ? 'rhythm' : (incoming.mode === 'build' ? 'build' : 'solfege');
      D.srState = {
        ...base,
        ...incoming,
        mode,
        rhythm: { ...base.rhythm, ...(incoming.rhythm || {}) },
        solfege: { ...base.solfege, ...(incoming.solfege || {}) },
      };
      D.assignMode = assignment.mode === 'true_sight_read' ? 'true_sight_read' : 'practice';
      D.studySeconds = [15, 30, 45, 60].includes(Number(cfg.studySeconds)) ? Number(cfg.studySeconds) : 30;
      D.showSolfege = !!D.srState.show;
      D.showCounts = !!(D.srState[D.srState.mode]?.showCounts ?? D.srState.showCounts);
    } else if (D.type === 'score') {
      const sp = clone(cfg.spState || {});
      D.scoreBaseSpState = sp;
      D.editHasScoreFile = !!assignment.hasScoreFile;
      D.existingScoreFilename = assignment.scoreFilename || null;
      D.scoreGradeMode = hwtGradeMode(cfg.gradeMode || sp.gradeMode);
      D.scoreTempoPct = Math.max(40, Math.min(200, Math.round(Number(sp.tempo) || 100)));
      D.scoreOrigBpm = Number(sp.origBpm || 0);
      D.scoreSolfege = !!sp.solfege;
      D.scoreCounts = !!sp.counts;
      D.scoreGuide = !!sp.guidePiano;
      if (Array.isArray(sp.partNames)) D.scoreParts = clone(sp.partNames);
      if (sp.measuresCount) D.scoreMeasuresCount = Number(sp.measuresCount);
      if (Array.isArray(sp.measureNums)) D.scoreMeasureNums = clone(sp.measureNums);
      if (Array.isArray(sp.focus)) D.scoreFocus = sp.focus.length ? String(sp.focus[0]) : '';
      else if (sp.focus != null) D.scoreFocus = String(sp.focus);
      if (sp.loop?.on) {
        const a = Math.min(sp.loop.a, sp.loop.b);
        const b = Math.max(sp.loop.a, sp.loop.b);
        D.scoreFromMeasure = D.scoreMeasureNums[a] || String(a + 1);
        D.scoreToMeasure = D.scoreMeasureNums[b] || String(b + 1);
      }
    } else {
      D.audioPrompt = cfg.prompt || '';
      D.audioCountIn = cfg.countIn !== false;
      D.audioBpm = Math.max(30, Math.min(240, Number(cfg.bpm || 84)));
    }

    render();
    loadTeacherContext();
  }

  window.HW_TEACHER_DRAWER = {
    openFromSight,
    openFromScore,
    openAudio,
    openEdit,
    openPicker,
    close,
  };
})();
