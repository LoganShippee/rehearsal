'use strict';
/* Rehearsal Band Scales & Fingerings
   Exposes window.BAND_SCALES = { mount, stopAll } and registers WG_EXTRA.bandscales.
   Consumes window.BAND_FING and window.BAND_AUDIO. Print Stand Strip borrows the worksheet builder's
   print window and staff drawing (ws-print.js, ws-render.js), loaded the first time it's opened. */
(function () {
  const STORAGE_INST = 'rehearsal-band-inst';
  const STORAGE_VALVES = 'rehearsal-band-valves';
  const STORAGE_SPELL = 'rehearsal-band-spelling';
  const STORAGE_SPLIT = 'rehearsal-band-split';   // width of the diagram panel, in pixels ('' = the usual size)
  const STORAGE_TRIGGER = 'rehearsal-band-trigger';   // '0' = horn / trombone without a trigger
  const STORAGE_STRINGS = 'rehearsal-band-strings';   // '4' or '5' = bass guitar string count
  const VALVE_CHOICE_IDS = new Set(['euph', 'tuba']);
  const TRIGGER_CHOICE_IDS = new Set(['horn', 'trombone']);
  const STRING_CHOICE_IDS = new Set(['bassguitar']);
  const PATTERN_LABELS = {
    first5: 'First 5 Notes',
    oct1: '1 Octave',
    allstate: 'All-State',
    arp: 'Arpeggio',
    chrom: 'Chromatic',
  };
  const INSTANCES = new Set();
  let KBD_BOUND = false;

  const esc = s => (typeof window.esc === 'function'
    ? window.esc(s)
    : String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const FING = () => window.BAND_FING || null;
  const AUDIO = () => window.BAND_AUDIO || null;

  function ico(name, fallback = '') {
    if (typeof window.IC === 'function') {
      const svg = window.IC('ico:' + name);
      if (svg) return svg;
    }
    return fallback ? `<span aria-hidden="true">${esc(fallback)}</span>` : '';
  }

  function lsGet(k, d = '') {
    try { return localStorage.getItem(k) ?? d; } catch { return d; }
  }
  function lsSet(k, v) {
    try { localStorage.setItem(k, String(v)); } catch { /* ignore */ }
  }

  function midiToConcertName(midi) {
    const names = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
    const m = Math.round(midi);
    return names[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
  }

  function normalizeEntry(raw) {
    const e = raw || {};
    const keys = Array.isArray(e.keys) ? e.keys.filter(Boolean).map(String) : [];
    const rawAlts = Array.isArray(e.alts) ? e.alts : (Array.isArray(e.alternates) ? e.alternates : []);
    const alts = rawAlts.map((a, idx) => ({
      label: a.label || a.name || `Alternate ${idx + 1}`,
      keys: Array.isArray(a.keys) ? a.keys.filter(Boolean).map(String) : [],
      when: a.when || a.use || a.note || a.tip || '',
      cue: a.cue || a.slideCue || '',
    }));
    return {
      keys,
      alts: alts.map(a => ({ ...a, when: plainWords(a.when), cue: plainWords(a.cue) })),
      tendency: plainWords(e.tend || e.tendency || e.pitchTendency || ''),
      cue: plainWords(e.cue || e.slideCue || e.breakCue || ''),
      partial: e.partial || '',
      sticking: e.stick || e.sticking || '',
      info: plainWords(e.info || e.tip || ''),
    };
  }

  // Students don't know "RH", "LH" or "L1": write the hand out ("RH pinky" → "right hand pinky",
  // "LH 1–3" → "Left hand 1–3", "no L1" → "no left hand 1"), keeping a capital at the start of a part.
  function plainWords(text) {
    return String(text || '')
      .replace(/\bRH\b/g, 'right hand').replace(/\bLH\b/g, 'left hand')
      .replace(/\bL([1-3])\b/g, 'left hand $1').replace(/\bR([1-3])\b/g, 'right hand $1')
      .replace(/(^|· |— |: )([a-z])/g, (m, pre, c) => pre + c.toUpperCase());
  }

  // Key names with a sharp or flat in them (the clarinet's G♯ key, a sax's low B♭ key) are named either way
  // in method books. Until the teacher picks ♯ Sharps or ♭ Flats, the usual book names stay; once they pick,
  // every such key name follows their choice (G♯ ↔ A♭), on the diagram, the labels and the printout.
  // Brass and bells are left alone: "B♭ Trig" on the horn names the instrument's B♭ side, not a key.
  const UP = { C: 'D', D: 'E', F: 'G', G: 'A', A: 'B' };
  const DOWN = { D: 'C', E: 'D', G: 'F', A: 'G', B: 'A' };
  let SPELL = '';   // the teacher's choice while drawing: '' (book names), 'sharp' or 'flat'
  function respell(text, instId) {
    const fam = FING()?.BY_ID?.[instId]?.family;
    if (!SPELL || fam === 'brass' || fam === 'strings' || instId === 'bells') return text;
    return String(text).replace(/([A-G])([♯#♭])/g, (m, l, a) => {
      const sharp = a !== '♭';
      if (SPELL === 'flat' && sharp && UP[l]) return UP[l] + '♭';
      if (SPELL === 'sharp' && !sharp && DOWN[l]) return DOWN[l] + '♯';
      return m;
    });
  }

  function formatKeysLabel(instId, keys) {
    return plainWords(respell(formatKeysRaw(instId, keys), instId));
  }

  function formatKeysRaw(instId, keys) {
    const bf = FING();
    if (bf && typeof bf.formatKeysReadable === 'function') {
      return bf.formatKeysReadable(instId, keys || []);
    }
    const arr = (keys || []).filter(Boolean).map(String);
    if (!arr.length) {
      if (instId === 'horn') return 'Open (F side)';
      if (instId === 'trumpet' || instId === 'euph' || instId === 'tuba') return 'Open (no valves)';
      if (instId === 'trombone') return 'None selected';
      return 'Open (no keys)';
    }
    if (instId === 'trombone') {
      const hasT = arr.includes('T');
      const pos = arr.find(k => /^pos\d/i.test(k) || /^[1-7]$/.test(k));
      const posTxt = pos ? `Position ${pos.replace(/^pos/i, '')}` : arr.filter(k => k !== 'T').join(' + ');
      return hasT ? `F-Trigger + ${posTxt}` : posTxt;
    }
    return arr.join(' + ');
  }

  // Options the fingering data takes: valve count (Euphonium / Tuba), trigger or not (Horn / Trombone),
  // string count (Bass guitar), and ♯ / ♭ note names.
  function fingOpts(s, instId) {
    return {
      valves: VALVE_CHOICE_IDS.has(instId) ? s.valves : undefined,
      trigger: TRIGGER_CHOICE_IDS.has(instId) ? s.trigger : undefined,
      strings: STRING_CHOICE_IDS.has(instId) ? s.strings : undefined,
      spelling: s.spelling || '',
    };
  }

  function renderDiffLegend() {
    return `
      <div class="bs-diff-legend" aria-label="Transition color legend">
        <span class="bs-diff-item"><span class="bs-swatch keep"></span> Keep down</span>
        <span class="bs-diff-item"><span class="bs-swatch press"></span> Press down</span>
        <span class="bs-diff-item"><span class="bs-swatch lift"></span> Lift off</span>
      </div>`;
  }

  function keySigLabel(wk) {
    if (!wk) return '';
    const bf = FING();
    const w = String((typeof wk.keySig === 'string' && wk.keySig) ? wk.keySig : (wk.written || ''));
    const map = {
      C: '0♯/♭', Am: '0♯/♭', G: '1♯', Em: '1♯', D: '2♯', Bm: '2♯', A: '3♯', 'F#m': '3♯',
      E: '4♯', 'C#m': '4♯', B: '5♯', 'G#m': '5♯', 'F#': '6♯', 'D#m': '6♯',
      F: '1♭', Dm: '1♭', Bb: '2♭', Gm: '2♭', Eb: '3♭', Cm: '3♭', Ab: '4♭', Fm: '4♭',
      Db: '5♭', Bbm: '5♭', Gb: '6♭', Ebm: '6♭',
    };
    if (map[w]) return map[w];
    return bf?.prettyKey ? bf.prettyKey(w) : w;
  }

  // The current scale (key, mode, pattern from the state) for instId (the main instrument by default).
  function getScaleList(s, instId = s.instId) {
    const bf = FING();
    if (!bf || !bf.scaleFor) return [];
    const list = bf.scaleFor(instId, s.concertKey, s.mode, s.pattern, fingOpts(s, instId)) || [];
    return list.map(n => ({
      ...n,
      norm: normalizeEntry(n.entry),
    }));
  }

  function getAllNotesList(s, instId = s.instId) {
    const bf = FING();
    if (!bf || !bf.allNotesFor) return [];
    const list = bf.allNotesFor(instId, fingOpts(s, instId)) || [];
    return list.map(n => ({
      ...n,
      norm: normalizeEntry(n.entry),
    }));
  }

  function getPatternOptions() {
    const bf = FING();
    const src = bf?.PATTERNS || PATTERN_LABELS;
    return Object.keys(src).map(id => {
      const v = src[id];
      const label = typeof v === 'string' ? v : (v?.label || v?.name || PATTERN_LABELS[id] || id);
      return { id, label };
    });
  }

  function renderStaffSafe(opts) {
    const bf = FING();
    if (!bf || !bf.renderStaffSVG) return '<div class="bs-muted">Staff renderer unavailable.</div>';
    return bf.renderStaffSVG(opts);
  }

  function renderStaffSlot(queue, opts) {
    const bf = FING();
    if (bf && typeof bf.renderVexStaff === 'function' && Array.isArray(queue)) {
      const idx = queue.length;
      queue.push(opts);
      return `<div class="bs-vex-host" data-bs-vex="${idx}"></div>`;
    }
    return renderStaffSafe(opts);
  }

  function hydrateVexStaves(rootEl, queue) {
    const bf = FING();
    if (!rootEl || !bf || typeof bf.renderVexStaff !== 'function' || !queue?.length) return;
    const hosts = rootEl.querySelectorAll('[data-bs-vex]');
    hosts.forEach(el => {
      const idx = Number(el.getAttribute('data-bs-vex'));
      const spec = queue[idx];
      if (!spec) return;
      const boxW = el.clientWidth || el.parentElement?.clientWidth || 0;
      const nCount = Array.isArray(spec.notes) ? spec.notes.length : 1;
      let width = spec.width || 0;
      if (!width && boxW > 200) {
        width = nCount === 1 ? Math.min(boxW - 4, 420) : (boxW - 4);
      }
      bf.renderVexStaff(el, {
        clef: spec.clef,
        keySig: spec.keySig,
        notes: spec.notes,
        activeIdx: spec.activeIdx,
        onClick: spec.onClick,
        width,
        height: spec.height || 138,
      });
    });
  }

  function preloadActiveScale(ctx) {
    const au = AUDIO();
    if (!au || typeof au.preloadScale !== 'function') return;
    const s = ctx.state;
    const timbre = au.getTimbre ? au.getTimbre() : s.timbre;
    const scope = s.tab === 'chart' ? 'all' : 'scale';
    const sig = `${s.instId}|${s.compare2 ? s.inst2Id : ''}|${s.concertKey}|${s.mode}|${s.pattern}|${timbre}|${scope}`;
    if (ctx._lastPreloadSig === sig) return;
    ctx._lastPreloadSig = sig;
    const notes = scope === 'all' ? getAllNotesList(s) : getScaleList(s);
    const midis = [...new Set(notes.map(n => n.soundingMidi).filter(m => Number.isFinite(m)))];
    if (midis.length) au.preloadScale(midis, s.instId);
    if (s.compare2) {
      const notes2 = getScaleList(s, s.inst2Id);
      const midis2 = [...new Set(notes2.map(n => n.soundingMidi).filter(m => Number.isFinite(m)))];
      if (midis2.length) au.preloadScale(midis2, s.inst2Id);
    }
  }

  function renderFingeringSafe(s, instId, keys, opts) {
    const bf = FING();
    if (!bf || !bf.renderFingeringSVG) return '<div class="bs-muted">Fingering diagram unavailable.</div>';
    const fo = fingOpts(s, instId);
    const svg = bf.renderFingeringSVG(instId, keys || [], {
      ...(opts || {}),
      ...(fo.valves ? { valves: fo.valves } : {}),
      ...(fo.trigger === false ? { trigger: false } : {}),
      ...(fo.strings ? { strings: fo.strings } : {}),
    });
    // The key labels (and their hover names) follow the teacher's ♯ / ♭ choice.
    return svg.replace(/>([^<>]*)<\/(text|title)>/g, (m, t, tag) => `>${respell(t, instId)}</${tag}>`);
  }

  // mono (the default): a new note cuts off the one still ringing, so clicking through notes never smears.
  function playNoteSafe(midi, dur, instId, gain = 0.78, mono = true) {
    const au = AUDIO();
    if (au && au.playNote) {
      au.playNote(midi, { dur, inst: instId, gain, mono });
      return;
    }
    if (typeof window.toolPlayNote === 'function') {
      window.toolPlayNote(midi, dur, gain, 'piano');
    }
  }

  function stopBoardPlay(ctx) {
    const s = ctx.state;
    if (s.boardTimer) {
      clearTimeout(s.boardTimer);
      s.boardTimer = 0;
    }
    s.boardPlaying = false;
  }

  function stopInstance(ctx, stopAudio = false) {
    stopBoardPlay(ctx);
    closeStripPrint(ctx);
    ctx.sizeObs?.disconnect();
    ctx.sizeObs = null;
    if (stopAudio) AUDIO()?.stopAll?.();
  }

  // When the window is resized, redraw (shortly after the resizing stops) so the staff is drawn at the new
  // width and both sides fit again.
  function watchSize(ctx) {
    if (typeof ResizeObserver !== 'function') return;
    let lastW = 0, timer = 0;
    ctx.sizeObs = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width);
      if (!lastW) { lastW = w; return; }
      if (Math.abs(w - lastW) < 8) return;
      lastW = w;
      clearTimeout(timer);
      timer = setTimeout(() => { if (ctx.host.isConnected) render(ctx); }, 150);
    });
    ctx.sizeObs.observe(ctx.root);
  }

  function stopAll() {
    AUDIO()?.stopAll?.();
    for (const ctx of [...INSTANCES]) {
      stopInstance(ctx, false);
      ctx.state.droneOn = false;
      if (ctx.host.isConnected) render(ctx);
      else INSTANCES.delete(ctx);
    }
  }

  function cleanupDetached() {
    for (const ctx of [...INSTANCES]) {
      if (!ctx.host.isConnected) {
        stopInstance(ctx, false);
        INSTANCES.delete(ctx);
      }
    }
  }

  // ---------- Keyboard Delegation (Space / ArrowLeft / ArrowRight) ----------
  function findKeyboardRoot() {
    cleanupDetached();
    const roots = [...document.querySelectorAll('.bs-root')].filter(r => r.isConnected && r.offsetWidth > 0);
    if (!roots.length) return null;
    // In the app, keys belong to Scales only while the teacher is working in it (focus inside), so a page-turn
    // pedal or arrow keys still reach a PDF or the agenda when the Scales window is merely open.
    const active = document.activeElement;
    const focusedRoot = active && roots.find(r => r.contains(active) || r === active);
    if (focusedRoot) return focusedRoot;
    // Its own page (stand-alone, or the student homework frame) has nothing else to send keys to.
    if (!document.querySelector('.win') && roots.length === 1) return roots[0];
    return null;
  }

  function ensureKeyboard() {
    if (KBD_BOUND) return;
    KBD_BOUND = true;
    window.addEventListener('keydown', e => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target.closest?.('input, select, textarea, [contenteditable="true"]')) return;
      if (document.querySelector('#bug-modal, #wn-modal, #av-cal, #sr-ws-modal, #gr-card, .bs-print-overlay')) return;
      const targetRoot = findKeyboardRoot();
      if (!targetRoot) return;
      const ctx = [...INSTANCES].find(c => c.root === targetRoot);
      if (!ctx || !ctx.host.isConnected) return;
      const s = ctx.state;
      const step = s.tab === 'chart' ? stepChartNote : stepBoardNote;
      if (e.code === 'Space' && s.tab === 'board') {
        e.preventDefault();
        e.stopPropagation();
        toggleBoardPlay(ctx);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        step(ctx, e.key === 'ArrowLeft' ? -1 : 1);
      }
    }, true);
  }

  // ---------- Shared layout: notes on the left, the fingering diagram on the right ----------
  // Both tabs use it, so the diagram is always in the same place and gets the full height of the window.
  // The bar between the two sides drags to resize, like the home screen's side panel.
  function splitHTML(left, right) {
    return `
      <div class="bs-split">
        <div class="bs-pane-left">${left}</div>
        <div class="bs-split-bar" data-bs-split title="Drag to resize · double-click for the usual size"></div>
        ${right}
      </div>`;
  }

  // One diagram, stretched to fill its box (label = an optional heading above it, already escaped).
  function stageHTML(svg, label = '') {
    return `<div class="bs-fing-stage">${label}<div class="bs-fing-fit">${svg}</div></div>`;
  }

  // The instrument's own choice, right above the diagram it changes: 3 or 4 valves (Euphonium / Tuba),
  // trigger or no trigger (Horn / Trombone), 4 or 5 strings (Bass guitar).
  function instToggle(s) {
    const seg = (label, act, opts) => `
      <div class="bs-pane-opts">
        <div class="bs-seg" role="group" aria-label="${label}">
          ${opts.map(([val, on, text]) => `<button type="button" class="bs-seg-btn ${on ? 'on' : ''}" data-bs-act="${act}" data-val="${val}">${text}</button>`).join('')}
        </div>
      </div>`;
    if (VALVE_CHOICE_IDS.has(s.instId)) return seg('Number of valves', 'valves', [[3, s.valves === 3, '3 valves'], [4, s.valves === 4, '4 valves']]);
    if (TRIGGER_CHOICE_IDS.has(s.instId)) return seg('Trigger', 'trigger', [[1, s.trigger, 'Trigger'], [0, !s.trigger, 'No trigger']]);
    if (STRING_CHOICE_IDS.has(s.instId)) return seg('Number of strings', 'strings', [[4, s.strings === 4, '4 strings'], [5, s.strings === 5, '5 strings']]);
    return '';
  }

  // The right panel: heading and buttons, the diagram(s), then what goes under them (badges, legends).
  function diagramPaneHTML({ s, title, sub, buttons, stages, after }) {
    return `
      <div class="bs-card bs-pane-right">
        <div class="bs-card-head">
          <div>
            <h3 class="bs-card-title bs-pane-note">${title}</h3>
            <div class="bs-muted">${sub}</div>
          </div>
          <div class="bs-pane-btns">${buttons}</div>
        </div>
        ${instToggle(s)}
        <div class="bs-stages">${stages}</div>
        ${after}
      </div>`;
  }

  // Drag the bar: the diagram panel takes whatever is to the right of the pointer (kept on this device).
  function startSplitDrag(ctx, bar, e) {
    const s = ctx.state;
    const split = bar.parentElement;
    e.preventDefault();
    try { bar.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    split.classList.add('resizing');
    const move = ev => {
      const r = split.getBoundingClientRect();
      s.rightW = Math.round(clamp(r.right - ev.clientX - 5, 260, Math.max(260, r.width - 320)));
      ctx.root.style.setProperty('--bs-right-w', s.rightW + 'px');
    };
    const up = () => {
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', up);
      bar.removeEventListener('pointercancel', up);
      split.classList.remove('resizing');
      lsSet(STORAGE_SPLIT, s.rightW || '');
      render(ctx);   // redraws the staff at its new width
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
    bar.addEventListener('pointercancel', up);
  }

  function applySplitWidth(ctx) {
    const w = ctx.state.rightW;
    if (w > 0) ctx.root.style.setProperty('--bs-right-w', w + 'px');
    else ctx.root.style.removeProperty('--bs-right-w');
  }

  // ---------- Tab 1: Classroom Scale Board ----------
  function selectBoardNote(ctx, idx) {
    const s = ctx.state;
    const notes = getScaleList(s);
    if (!Number.isInteger(idx) || !notes[idx]) return;
    stopBoardPlay(ctx);
    s.boardIdx = idx;
    playNoteSafe(notes[idx].soundingMidi, 0.75, s.instId, 0.8);
    render(ctx);
  }

  function stepBoardNote(ctx, delta) {
    const s = ctx.state;
    const notes = getScaleList(s);
    if (!notes.length) return;
    stopBoardPlay(ctx);
    s.boardIdx = (s.boardIdx + delta + notes.length) % notes.length;
    playNoteSafe(notes[s.boardIdx].soundingMidi, 0.75, s.instId, 0.8);
    render(ctx);
  }

  function selectChartNote(ctx, idx) {
    const s = ctx.state;
    const notes = getChartNotes(ctx);
    if (!Number.isInteger(idx) || !notes[idx]) return;
    s.chartIdx = idx;
    s.chartAltIdx = -1;
    playNoteSafe(notes[idx].soundingMidi, 0.75, s.instId, 0.8);
    render(ctx);
  }

  function stepChartNote(ctx, delta) {
    const s = ctx.state;
    const notes = getChartNotes(ctx);
    if (!notes.length) return;
    s.chartIdx = (s.chartIdx + delta + notes.length) % notes.length;
    s.chartAltIdx = -1;
    playNoteSafe(notes[s.chartIdx].soundingMidi, 0.75, s.instId, 0.8);
    render(ctx);
  }

  function toggleBoardPlay(ctx) {
    const s = ctx.state;
    if (s.boardPlaying) {
      stopBoardPlay(ctx);
      AUDIO()?.stopNotes?.();
      render(ctx);
      return;
    }
    const notes = getScaleList(s);
    if (!notes.length) return;
    s.boardPlaying = true;
    const notes2 = s.compare2 ? getScaleList(s, s.inst2Id) : null;
    let idx = clamp(s.boardIdx, 0, notes.length - 1);
    const step = () => {
      if (!ctx.host.isConnected || !s.boardPlaying) { stopBoardPlay(ctx); return; }
      const n = notes[idx];
      s.boardIdx = idx;
      const beatSec = 60 / clamp(s.bpm, 40, 180);
      playNoteSafe(n.soundingMidi, beatSec * 0.92, s.instId, 0.78);
      if (notes2 && notes2[idx] && notes2[idx].soundingMidi !== n.soundingMidi) {
        playNoteSafe(notes2[idx].soundingMidi, beatSec * 0.92, s.inst2Id, 0.45, false);
      }
      render(ctx);
      idx++;
      if (idx >= notes.length) {
        s.boardTimer = setTimeout(() => {
          s.boardPlaying = false;
          s.boardTimer = 0;
          render(ctx);
        }, beatSec * 1000);
      } else {
        s.boardTimer = setTimeout(step, beatSec * 1000);
      }
    };
    step();
  }

  function renderBoardTab(ctx, vexQueue) {
    const bf = FING();
    const s = ctx.state;
    const inst = bf.BY_ID[s.instId] || bf.INSTRUMENTS[0];
    const inst2 = bf.BY_ID[s.inst2Id] || bf.INSTRUMENTS[1];
    const notes = getScaleList(s);
    const notes2 = s.compare2 ? getScaleList(s, s.inst2Id) : [];
    const safeIdx = notes.length ? clamp(s.boardIdx, 0, notes.length - 1) : 0;
    s.boardIdx = safeIdx;
    const active = notes[safeIdx] || null;
    const prev = safeIdx > 0 ? notes[safeIdx - 1] : null;
    const active2 = notes2[safeIdx] || null;
    const wk1 = bf.writtenKeyFor(s.instId, s.concertKey, s.mode);
    const wk2 = s.compare2 ? bf.writtenKeyFor(s.inst2Id, s.concertKey, s.mode) : null;
    const patOpts = getPatternOptions();

    const isConcert = (inst.t % 12) === 0;
    const modeName = bf.scaleLabel ? bf.scaleLabel(s.mode) : (s.mode === 'minor' ? 'Natural Minor' : 'Major');
    const scaleTypes = (Array.isArray(bf.SCALE_TYPES) && bf.SCALE_TYPES.length)
      ? bf.SCALE_TYPES
      : [
          { id: 'major', label: 'Major', group: 'Major & Minor' },
          { id: 'minor', label: 'Natural Minor', group: 'Major & Minor' },
        ];
    const scaleGroups = [];
    const byGroup = new Map();
    scaleTypes.forEach(st => {
      const g = st.group || 'Scales';
      if (!byGroup.has(g)) {
        const arr = [];
        byGroup.set(g, arr);
        scaleGroups.push([g, arr]);
      }
      byGroup.get(g).push(st);
    });
    const scaleOptsHtml = scaleGroups.map(([g, items]) =>
      `<optgroup label="${esc(g)}">${items.map(st =>
        `<option value="${esc(st.id)}" ${s.mode === st.id ? 'selected' : ''}>${esc(st.label)}</option>`
      ).join('')}</optgroup>`
    ).join('');

    const subBar = `
      <div class="bs-sub bs-sub-board">
        <label class="bs-field" title="${esc(inst.name)} written key">
          <span class="bs-field-lbl">Key</span>
          <select class="bs-select" data-bs-chg="key" aria-label="${esc(inst.name)} Key">
            ${bf.CONCERT_KEYS.map(k => {
              const wk = bf.writtenKeyFor(s.instId, k, s.mode);
              const lbl = isConcert
                ? bf.prettyKey(wk.written)
                : `${bf.prettyKey(wk.written)} (Concert ${bf.prettyKey(k)})`;
              return `<option value="${esc(k)}" ${s.concertKey === k ? 'selected' : ''}>${esc(lbl)}</option>`;
            }).join('')}
          </select>
        </label>
        <label class="bs-field" title="Scale type">
          <span class="bs-field-lbl">Scale</span>
          <select class="bs-select" data-bs-chg="mode" aria-label="Scale Type">
            ${scaleOptsHtml}
          </select>
        </label>
        <select class="bs-select" data-bs-chg="pattern" aria-label="Scale Pattern">
          ${patOpts.map(p => `<option value="${esc(p.id)}" ${s.pattern === p.id ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}
        </select>
        <span class="bs-div" aria-hidden="true"></span>
        <div class="bs-stepper" aria-label="Tempo BPM">
          <button type="button" class="bs-step-btn" data-bs-act="bpm" data-val="-5" title="Slower">−</button>
          <span class="bs-step-val bs-num">${s.bpm} BPM</span>
          <button type="button" class="bs-step-btn" data-bs-act="bpm" data-val="5" title="Faster">+</button>
        </div>
        <button type="button" class="bs-btn" data-bs-act="board-prev" title="Previous note (Left arrow)">${ico('chevleft', '‹')}</button>
        <button type="button" class="bs-btn ${s.boardPlaying ? 'danger' : 'primary'}" data-bs-act="board-play" title="Play scale (Space)">
          ${s.boardPlaying ? ico('stop', '■') + ' Stop' : ico('play', '▶') + ' Play'}
        </button>
        <button type="button" class="bs-btn" data-bs-act="board-next" title="Next note (Right arrow)">${ico('chevright', '›')}</button>
        <span class="bs-div" aria-hidden="true"></span>
        <button type="button" class="bs-btn ${s.compare2 ? 'on' : ''}" data-bs-act="toggle-cmp2">${ico('layers', '2x')} Compare 2</button>
        ${s.compare2 ? `
          <select class="bs-select" data-bs-chg="inst2" aria-label="Second Instrument">
            ${bf.INSTRUMENTS.map(i => `<option value="${esc(i.id)}" ${i.id === s.inst2Id ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}
          </select>` : ''}
        <button type="button" class="bs-btn" data-bs-act="print-strip" title="Print this scale with a fingering for every note">${ico('print', '')} Print Stand Strip</button>
      </div>`;

    const staffH = s.compare2 ? 128 : 138;
    const left = `
      <div class="bs-card">
        <div class="bs-card-head">
          <h3 class="bs-card-title">Written ${esc(bf.prettyKey(wk1.written))} ${esc(modeName)} · Concert ${esc(bf.prettyKey(s.concertKey))}</h3>
          <span class="bs-badge">${esc(inst.name)} · ${esc(inst.transLabel || '')} · ${esc(keySigLabel(wk1))}</span>
        </div>
        <div class="bs-staff-box">
          ${renderStaffSlot(vexQueue, {
            clef: inst.clef,
            keySig: wk1.keySig || wk1.written,
            notes,
            activeIdx: safeIdx,
            onClickAttr: 'data-bs-bnote',
            onClick: idx => selectBoardNote(ctx, idx),
            height: staffH,
          })}
        </div>
        ${s.compare2 ? `
          <div class="bs-muted">${esc(inst2.name)} · Written ${esc(bf.prettyKey(wk2.written))}</div>
          <div class="bs-staff-box">
            ${renderStaffSlot(vexQueue, {
              clef: inst2.clef,
              keySig: wk2.keySig || wk2.written,
              notes: notes2,
              activeIdx: safeIdx,
              onClickAttr: 'data-bs-bnote',
              onClick: idx => selectBoardNote(ctx, idx),
              height: staffH,
            })}
          </div>` : ''}
        <div class="bs-note-strip" role="listbox" aria-label="Scale Notes">
          ${notes.map((n, i) => `
            <button type="button" class="bs-note-pill ${i === safeIdx ? 'on' : ''}" data-bs-bnote="${i}">
              <span class="bs-note-main">${esc(bf.prettyNote(n.note))}</span>
              <span class="bs-note-sub bs-num">${esc(midiToConcertName(n.soundingMidi))}</span>
            </button>`).join('')}
        </div>
      </div>`;

    if (!active) {
      return { subBar, body: splitHTML(left, `<div class="bs-card bs-pane-right"><div class="bs-muted">No notes for this pattern.</div></div>`) };
    }

    const norm = active.norm;
    const svg1 = renderFingeringSafe(s, inst.id, norm.keys, {
      fill: true,
      stick: norm.sticking,
    });
    let stages = stageHTML(svg1, s.compare2 ? `<div class="bs-stage-lbl">${esc(inst.name)} · ${esc(formatKeysLabel(inst.id, norm.keys))}</div>` : '');
    if (s.compare2) {
      stages += active2
        ? stageHTML(
          renderFingeringSafe(s, inst2.id, active2.norm.keys, { fill: true, stick: active2.norm.sticking }),
          `<div class="bs-stage-lbl">${esc(inst2.name)} — ${esc(bf.prettyNote(active2.note))} · ${esc(formatKeysLabel(inst2.id, active2.norm.keys))}
            <button type="button" class="bs-btn sm" data-bs-act="hear-midi" data-midi="${active2.soundingMidi}" data-inst="${esc(inst2.id)}">${ico('loud', '♪')} Hear</button></div>`)
        : `<div class="bs-fing-stage"><div class="bs-muted">No matching note for ${esc(inst2.name)}.</div></div>`;
    }

    const right = diagramPaneHTML({
      s,
      title: esc(bf.prettyNote(active.note)),
      sub: `${esc(inst.name)} · Sounds concert ${esc(midiToConcertName(active.soundingMidi))}`,
      buttons: `
        <button type="button" class="bs-btn sm primary" data-bs-act="hear-midi" data-midi="${active.soundingMidi}" data-inst="${esc(inst.id)}">${ico('loud', '♪')} Hear Note</button>`,
      stages,
      after: `
        <div class="bs-fing-meta">
          <span class="bs-badge" title="${esc(formatKeysLabel(inst.id, norm.keys))}">${esc(formatKeysLabel(inst.id, norm.keys))}</span>
          ${norm.tendency ? `<span class="bs-badge warn" title="${esc(norm.tendency)}">${esc(norm.tendency)}</span>` : ''}
          ${norm.cue ? `<span class="bs-badge" title="${esc(norm.cue)}">${esc(norm.cue)}</span>` : ''}
        </div>
`,
    });

    return { subBar, body: splitHTML(left, right) };
  }

  // ---------- Tab 2: Interactive Fingering Chart & Alternates ----------
  // The chart always lists every note the instrument plays.
  function getChartNotes(ctx) {
    return getAllNotesList(ctx.state);
  }

  // "B♭4 / A♯4" for black-key notes, so either spelling a student sees in music is easy to find.
  function noteWithEnharm(n) {
    const bf = FING();
    return bf.prettyNote(n.note) + (n.enharm ? ' / ' + bf.prettyNote(n.enharm) : '');
  }

  // Which spelling is showing: the teacher's choice, or the instrument's usual one until they pick.
  function shownSpelling(ctx) {
    const s = ctx.state;
    if (s.spelling) return s.spelling;
    const black = getAllNotesList(s).find(n => n.enharm);
    return black && /b|♭/.test(black.note.slice(1)) ? 'flat' : 'sharp';
  }

  function renderChartTab(ctx, vexQueue) {
    const bf = FING();
    const s = ctx.state;
    const inst = bf.BY_ID[s.instId] || bf.INSTRUMENTS[0];
    const notes = getChartNotes(ctx);
    const safeIdx = notes.length ? clamp(s.chartIdx, 0, notes.length - 1) : 0;
    s.chartIdx = safeIdx;
    const active = notes[safeIdx] || null;
    const spell = shownSpelling(ctx);

    const subBar = `
      <div class="bs-sub">
        <span class="bs-lbl">Note names</span>
        <div class="bs-seg" role="group" aria-label="Note names">
          <button type="button" class="bs-seg-btn ${spell === 'sharp' ? 'on' : ''}" data-bs-act="spelling" data-val="sharp">♯ Sharps</button>
          <button type="button" class="bs-seg-btn ${spell === 'flat' ? 'on' : ''}" data-bs-act="spelling" data-val="flat">♭ Flats</button>
        </div>
        <span class="bs-muted">Every note ${esc(inst.name)} plays. Use ← and → to step through.</span>
        <button type="button" class="bs-btn" style="margin-left:auto" data-bs-act="print-chart" title="Print a full fingering chart for every note (front and back)">${ico('print', '')} Print Full Chart</button>
      </div>`;

    if (!active) {
      return { subBar, body: `<div class="bs-card"><div class="bs-muted">No notes available for this selection.</div></div>` };
    }

    const norm = active.norm;
    const alts = norm.alts;
    const altIdx = s.chartAltIdx >= 0 && s.chartAltIdx < alts.length ? s.chartAltIdx : -1;
    s.chartAltIdx = altIdx;
    const chosenAlt = altIdx >= 0 ? alts[altIdx] : null;
    const activeKeys = chosenAlt ? chosenAlt.keys : norm.keys;
    const compareAlt = !!s.chartCompareAlt && !!chosenAlt;

    const left = `
      <div class="bs-card">
        <div class="bs-card-head">
          <h3 class="bs-card-title">${esc(inst.name)} — All Notes</h3>
          <span class="bs-badge">${esc(inst.transLabel || '')}</span>
        </div>
        <div class="bs-staff-box">
          ${renderStaffSlot(vexQueue, {
            clef: inst.clef,
            keySig: 'C',
            notes,
            activeIdx: safeIdx,
            onClickAttr: 'data-bs-cnote',
            onClick: idx => selectChartNote(ctx, idx),
            height: 138,
          })}
        </div>
        <div class="bs-note-strip" role="listbox" aria-label="Notes">
          ${notes.map((n, i) => `
            <button type="button" class="bs-note-pill ${i === safeIdx ? 'on' : ''}" data-bs-cnote="${i}" title="${esc(noteWithEnharm(n))} · sounds concert ${esc(midiToConcertName(n.soundingMidi))}">
              <span class="bs-note-main">${esc(bf.prettyNote(n.note))}</span>
              <span class="bs-note-sub">${n.enharm ? esc(bf.prettyNote(n.enharm)) : '&nbsp;'}</span>
            </button>`).join('')}
        </div>
      </div>

      <div class="bs-card">
        <h3 class="bs-card-title">Primary &amp; Alternates</h3>
        <div class="bs-alt-list">
          <button type="button" class="bs-alt-item ${altIdx === -1 ? 'on' : ''}" data-bs-alt="-1">
            <div style="display:flex;align-items:center;justify-content:space-between;width:100%">
              <strong>Primary Fingering</strong>
              <span class="bs-badge">${esc(formatKeysLabel(s.instId, norm.keys))}</span>
            </div>
            <span class="bs-muted">Standard everyday fingering for ${esc(noteWithEnharm(active))}.</span>
          </button>
          ${alts.length ? alts.map((a, i) => `
            <button type="button" class="bs-alt-item ${altIdx === i ? 'on' : ''}" data-bs-alt="${i}">
              <div style="display:flex;align-items:center;justify-content:space-between;width:100%;gap:6px;flex-wrap:wrap">
                <strong>${esc(a.label)}</strong>
                <span class="bs-badge">${esc(formatKeysLabel(s.instId, a.keys))}</span>
              </div>
              ${a.when ? `<span class="bs-muted">When to use: ${esc(a.when)}</span>` : ''}
            </button>`).join('') : `<div class="bs-muted">No other fingerings for this note.</div>`}
        </div>
      </div>
      ${(norm.tendency || norm.cue || chosenAlt?.when || norm.info) ? `
        <div class="bs-cue-box">
          ${norm.tendency ? `<div><strong>Pitch Tendency:</strong> ${esc(norm.tendency)}</div>` : ''}
          ${norm.cue ? `<div><strong>${s.instId === 'bassguitar' ? 'Position / Technique Cue:' : 'Slide / Break Cue:'}</strong> ${esc(norm.cue)}</div>` : ''}
          ${chosenAlt?.when ? `<div><strong>When to use ${esc(chosenAlt.label)}:</strong> ${esc(chosenAlt.when)}</div>` : ''}
          ${!chosenAlt && norm.info ? `<div>${esc(norm.info)}</div>` : ''}
        </div>` : ''}`;

    const stages = compareAlt
      ? `<div class="bs-stage-row">
          ${stageHTML(renderFingeringSafe(s, s.instId, norm.keys, { fill: true }),
            `<div class="bs-stage-lbl">Primary · ${esc(formatKeysLabel(s.instId, norm.keys))}</div>`)}
          ${stageHTML(renderFingeringSafe(s, s.instId, chosenAlt.keys, { fill: true, prevKeys: norm.keys, showDiff: true }),
            `<div class="bs-stage-lbl">${esc(chosenAlt.label)} · ${esc(formatKeysLabel(s.instId, chosenAlt.keys))}</div>`)}
        </div>`
      : stageHTML(renderFingeringSafe(s, s.instId, activeKeys, {
        fill: true,
        prevKeys: chosenAlt ? norm.keys : null,
        showDiff: !!chosenAlt,
        stick: norm.sticking,
      }));

    const right = diagramPaneHTML({
      s,
      title: esc(noteWithEnharm(active)),
      sub: `${chosenAlt ? esc(chosenAlt.label) : 'Primary fingering'} · Sounds concert ${esc(midiToConcertName(active.soundingMidi))}`,
      buttons: `
        ${alts.length ? `<button type="button" class="bs-btn sm ${s.chartCompareAlt ? 'on' : ''}" data-bs-act="chart-cmp-alt">${ico('layers', '⇄')} Side-by-Side Compare</button>` : ''}
        <button type="button" class="bs-btn sm primary" data-bs-act="hear-midi" data-midi="${active.soundingMidi}" data-inst="${esc(s.instId)}">${ico('loud', '♪')} Play Note</button>`,
      stages,
      after: `
        <div class="bs-fing-meta">
          <span class="bs-badge">${esc(formatKeysLabel(s.instId, activeKeys))}</span>
          ${norm.sticking ? `<span class="bs-badge">Sticking: ${esc(norm.sticking)}</span>` : ''}
          ${norm.partial ? `<span class="bs-badge">Partial: ${esc(norm.partial)}</span>` : ''}
        </div>
        ${chosenAlt ? renderDiffLegend() : ''}`,
    });

    return { subBar, body: splitHTML(left, right) };
  }

  // ---------- Print Stand Strip: the worksheet builder's print window ----------
  // Lazy-loads ws-print.js + band-strip-print.js the first time the strip is opened.
  let wsLoading = null;

  function loadWorksheetPrint() {
    if (window.WS?.print?.printWith && window.WS?.draw && window.BAND_STRIP_PRINT?.open) return Promise.resolve();
    if (wsLoading) return wsLoading;
    const css = href => (document.querySelector(`link[href="${href}"]`) ? Promise.resolve() : new Promise((ok, no) => {
      const l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = href; l.onload = ok; l.onerror = no;
      document.head.appendChild(l);
    }));
    const js = src => new Promise((ok, no) => {
      const el = document.createElement('script');
      el.src = src; el.onload = ok; el.onerror = no;
      document.head.appendChild(el);
    });
    const scripts = [
      ...(window.WS?.draw ? [] : ['ws-format.js', 'ws-marks.js', 'ws-render.js']),
      ...(window.WS?.print?.printWith ? [] : ['ws-print.js']),
      ...(window.BAND_STRIP_PRINT?.open ? [] : ['band-strip-print.js']),
    ];
    wsLoading = Promise.all(['ws.css', 'ws-builder.css', 'ws-print.css'].map(css))
      .then(() => scripts.reduce((p, f) => p.then(() => js(f)), Promise.resolve()))
      .catch(e => { wsLoading = null; throw e; });
    return wsLoading;
  }

  function closeStripPrint(ctx) {
    if (window.BAND_STRIP_PRINT?.close) window.BAND_STRIP_PRINT.close(ctx);
    else if (ctx.printEl) { ctx.printEl.remove(); ctx.printEl = null; }
  }

  function stripHelpers() {
    return {
      FING,
      esc,
      plainWords,
      respell,
      fingOpts,
      getScaleList,
      getAllNotesList,
      getPatternOptions,
      formatKeysLabel,
      renderFingeringSafe,
      setSpell: v => { SPELL = v; },
      saveSpell: v => lsSet(STORAGE_SPELL, v),
      rerender: c => render(c),
    };
  }

  function openStripPrint(ctx) {
    closeStripPrint(ctx);
    loadWorksheetPrint().then(() => {
      if (!ctx.host.isConnected || !window.BAND_STRIP_PRINT?.open) return;
      window.BAND_STRIP_PRINT.open(ctx, stripHelpers());
    }).catch(() => {
      alert('The print preview couldn’t open. Check the connection and try again.');
    });
  }

  function openChartPrint(ctx) {
    closeStripPrint(ctx);
    loadWorksheetPrint().then(() => {
      if (!ctx.host.isConnected || !window.BAND_STRIP_PRINT?.openChart) return;
      window.BAND_STRIP_PRINT.openChart(ctx, stripHelpers());
    }).catch(() => {
      alert('The print preview couldn’t open. Check the connection and try again.');
    });
  }

  // ---------- Main Render & Event Wiring ----------
  function render(ctx) {
    if (!ctx.host.isConnected) {
      stopInstance(ctx, false);
      INSTANCES.delete(ctx);
      return;
    }
    const bf = FING();
    if (!bf || !bf.INSTRUMENTS) {
      ctx.host.innerHTML = '<div class="bs-root"><div class="bs-body"><div class="bs-notice err">Band fingering data failed to load.</div></div></div>';
      return;
    }
    const s = ctx.state;
    SPELL = s.spelling;
    const timbre = AUDIO()?.getTimbre ? AUDIO().getTimbre() : s.timbre;
    const droneOn = AUDIO()?.isDroneOn ? AUDIO().isDroneOn() : s.droneOn;
    const vexQueue = [];

    const tabView = s.tab === 'chart' ? renderChartTab(ctx, vexQueue) : renderBoardTab(ctx, vexQueue);

    // Each side scrolls on its own; keep both where they were.
    const keep = sel => ctx.root?.querySelector(sel)?.scrollTop || 0;
    const scrollL = keep('.bs-pane-left');
    const scrollR = keep('.bs-pane-right');

    ctx.root.innerHTML = `
      <div class="bs-top">
        <div class="bs-tabs" role="tablist" aria-label="Scales views">
          <button type="button" class="bs-tab ${s.tab === 'board' ? 'on' : ''}" data-bs-tab="board" role="tab" aria-selected="${s.tab === 'board'}">${ico('board', '')} Scale Board</button>
          <button type="button" class="bs-tab ${s.tab === 'chart' ? 'on' : ''}" data-bs-tab="chart" role="tab" aria-selected="${s.tab === 'chart'}">${ico('sliders', '')} Fingering Chart</button>
        </div>
        <div class="bs-top-right">
          <select class="bs-select" data-bs-chg="inst" aria-label="Instrument">
            ${bf.INSTRUMENTS.map(i => `<option value="${esc(i.id)}" ${i.id === s.instId ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}
          </select>
          <div class="bs-seg" role="group" aria-label="Playback Sound">
            <button type="button" class="bs-seg-btn ${timbre === 'instrument' ? 'on' : ''}" data-bs-act="timbre" data-val="instrument">Instrument</button>
            <button type="button" class="bs-seg-btn ${timbre === 'piano' ? 'on' : ''}" data-bs-act="timbre" data-val="piano">Piano</button>
          </div>
          <button type="button" class="bs-btn ${droneOn ? 'ok-on' : ''}" data-bs-act="drone" title="Toggle tonic drone for Concert ${esc(bf.prettyKey(s.concertKey))}">
            ${droneOn ? ico('loud', '●') + ' Drone On' : ico('tuner', '○') + ' Drone'}
          </button>
        </div>
      </div>
      ${tabView.subBar}
      <div class="bs-body">${tabView.body}</div>`;

    applySplitWidth(ctx);
    hydrateVexStaves(ctx.root, vexQueue);
    preloadActiveScale(ctx);

    const paneL = ctx.root.querySelector('.bs-pane-left');
    const paneR = ctx.root.querySelector('.bs-pane-right');
    if (paneL && scrollL) paneL.scrollTop = scrollL;
    if (paneR && scrollR) paneR.scrollTop = scrollR;
  }

  function switchInstrument(ctx, instId) {
    const bf = FING();
    if (!bf?.BY_ID?.[instId]) return;
    const s = ctx.state;
    stopBoardPlay(ctx);
    AUDIO()?.stopNotes?.();
    s.instId = instId;
    savePrefInst(instId);
    s.boardIdx = 0;
    s.chartIdx = 0;
    s.chartAltIdx = -1;
    render(ctx);
  }

  function savePrefInst(id) {
    lsSet(STORAGE_INST, id);
  }

  function syncDrone(ctx) {
    const au = AUDIO();
    if (!au?.toggleDrone) return;
    if (au.isDroneOn?.() || ctx.state.droneOn) {
      au.toggleDrone(true, ctx.state.concertKey);
    }
  }

  // Key, mode or pattern changed: start the scale over from its first note.
  function changeScale(ctx, field, val) {
    const s = ctx.state;
    stopBoardPlay(ctx);
    s[field] = val;
    s.boardIdx = 0;
    if (field === 'concertKey') syncDrone(ctx);
    render(ctx);
  }

  function bindEvents(ctx) {
    const root = ctx.root;

    root.addEventListener('pointerdown', e => {
      const bar = e.target.closest('[data-bs-split]');
      if (bar && e.button === 0) startSplitDrag(ctx, bar, e);
    });

    root.addEventListener('dblclick', e => {
      if (!e.target.closest('[data-bs-split]')) return;
      ctx.state.rightW = 0;
      lsSet(STORAGE_SPLIT, '');
      render(ctx);
    });

    root.addEventListener('click', e => {
      const s = ctx.state;

      const tabBtn = e.target.closest('[data-bs-tab]');
      if (tabBtn) {
        const nextTab = tabBtn.dataset.bsTab;
        if (nextTab !== s.tab) {
          stopBoardPlay(ctx);
          AUDIO()?.stopNotes?.();
          s.tab = nextTab;
          render(ctx);
        }
        return;
      }

      const bNote = e.target.closest('[data-bs-bnote]');
      if (bNote) {
        selectBoardNote(ctx, Number(bNote.getAttribute('data-bs-bnote')));
        return;
      }

      const cNote = e.target.closest('[data-bs-cnote]');
      if (cNote) {
        selectChartNote(ctx, Number(cNote.getAttribute('data-bs-cnote')));
        return;
      }

      const altBtn = e.target.closest('[data-bs-alt]');
      if (altBtn) {
        s.chartAltIdx = Number(altBtn.dataset.bsAlt);
        if (s.chartAltIdx < 0) s.chartCompareAlt = false;
        render(ctx);
        return;
      }

      const actEl = e.target.closest('[data-bs-act]');
      if (!actEl) return;
      const act = actEl.dataset.bsAct;
      const val = actEl.dataset.val;

      if (act === 'bpm') {
        s.bpm = clamp(s.bpm + Number(val), 40, 180);
        render(ctx);
      } else if (act === 'toggle-cmp2') {
        s.compare2 = !s.compare2;
        render(ctx);
      } else if (act === 'board-prev') {
        stepBoardNote(ctx, -1);
      } else if (act === 'board-next') {
        stepBoardNote(ctx, 1);
      } else if (act === 'board-play') {
        toggleBoardPlay(ctx);
      } else if (act === 'hear-midi') {
        playNoteSafe(Number(actEl.dataset.midi), 0.85, actEl.dataset.inst || s.instId, 0.82);
      } else if (act === 'timbre') {
        s.timbre = val;
        AUDIO()?.setTimbre?.(val);
        render(ctx);
      } else if (act === 'drone') {
        const next = !(AUDIO()?.isDroneOn ? AUDIO().isDroneOn() : s.droneOn);
        s.droneOn = next;
        AUDIO()?.toggleDrone?.(next, s.concertKey);
        render(ctx);
      } else if (act === 'chart-cmp-alt') {
        s.chartCompareAlt = !s.chartCompareAlt;
        render(ctx);
      } else if (act === 'valves') {
        // Euphonium / Tuba: 3-valve or 4-valve (compensating) fingerings; remembered per device.
        s.valves = Number(val) === 3 ? 3 : 4;
        lsSet(STORAGE_VALVES, s.valves);
        s.chartAltIdx = -1;
        render(ctx);
      } else if (act === 'trigger') {
        // Horn / Trombone with or without a trigger (single F horn, straight trombone); remembered per device.
        s.trigger = val !== '0';
        lsSet(STORAGE_TRIGGER, s.trigger ? '1' : '0');
        s.chartAltIdx = -1;
        render(ctx);
      } else if (act === 'strings') {
        // Bass guitar: 4-string (E–A–D–G) or 5-string (B–E–A–D–G); remembered per device.
        s.strings = Number(val) === 5 ? 5 : 4;
        lsSet(STORAGE_STRINGS, s.strings);
        s.chartAltIdx = -1;
        render(ctx);
      } else if (act === 'spelling') {
        s.spelling = val === 'sharp' ? 'sharp' : 'flat';
        lsSet(STORAGE_SPELL, s.spelling);
        render(ctx);
      } else if (act === 'print-strip') {
        openStripPrint(ctx);
      } else if (act === 'print-chart') {
        openChartPrint(ctx);
      }
    });

    root.addEventListener('change', e => {
      const s = ctx.state;
      const chg = e.target.closest('[data-bs-chg]');
      if (!chg) return;
      const k = chg.dataset.bsChg;
      const val = chg.value;
      if (k === 'inst') {
        switchInstrument(ctx, val);
      } else if (k === 'inst2') {
        s.inst2Id = val;
        render(ctx);
      } else if (k === 'key') {
        changeScale(ctx, 'concertKey', val);
      } else if (k === 'mode') {
        changeScale(ctx, 'mode', val);
      } else if (k === 'pattern') {
        changeScale(ctx, 'pattern', val);
      }
    });
  }

  function parseInitialOpts(opts) {
    const bf = FING();
    let qTab = '', qInst = '';
    try {
      if (typeof URLSearchParams === 'function' && typeof location !== 'undefined') {
        const qs = new URLSearchParams(location.search || '');
        qTab = qs.get('tab') || '';
        qInst = qs.get('inst') || '';
      }
    } catch { /* ignore */ }
    const tabParam = opts?.initialTab || qTab || 'board';
    const tabAlias = { scales: 'board', board: 'board', chart: 'chart', fingerings: 'chart' };
    const tab = tabAlias[tabParam] || 'board';
    const instParam = opts?.initialInst || qInst || lsGet(STORAGE_INST, 'clarinet');
    const instId = bf?.BY_ID?.[instParam] ? instParam : (bf?.BY_ID?.clarinet ? 'clarinet' : (bf?.INSTRUMENTS?.[0]?.id || 'clarinet'));
    const inst2Id = instId === 'trumpet' ? 'flute' : 'trumpet';
    return { tab, instId, inst2Id };
  }

  function mount(host, opts = {}) {
    if (!host) return null;
    cleanupDetached();
    if (host.__bsCtx) {
      stopInstance(host.__bsCtx, false);
      INSTANCES.delete(host.__bsCtx);
    }
    const { tab, instId, inst2Id } = parseInitialOpts(opts);
    const savedSpell = lsGet(STORAGE_SPELL, '');
    const root = document.createElement('div');
    root.className = 'bs-root';
    root.tabIndex = 0;
    host.innerHTML = '';
    host.appendChild(root);

    const ctx = {
      host,
      root,
      opts,
      printEl: null,
      state: {
        tab,
        instId,
        inst2Id,
        concertKey: 'Bb',
        mode: 'major',
        pattern: 'oct1',
        bpm: 84,
        compare2: false,
        timbre: AUDIO()?.getTimbre ? AUDIO().getTimbre() : 'instrument',
        droneOn: false,
        boardIdx: 0,
        boardPlaying: false,
        boardTimer: 0,
        valves: Number(lsGet(STORAGE_VALVES, '4')) === 3 ? 3 : 4,
        trigger: lsGet(STORAGE_TRIGGER, '1') !== '0',
        strings: Number(lsGet(STORAGE_STRINGS, '4')) === 5 ? 5 : 4,
        spelling: savedSpell === 'sharp' || savedSpell === 'flat' ? savedSpell : '',
        rightW: Number(lsGet(STORAGE_SPLIT, '')) || 0,
        chartIdx: 0,
        chartAltIdx: -1,
        chartCompareAlt: false,
        printOpts: { cols: 'auto', staff: true, keyText: false, tips: false, name: true, keyChart: true, keyChartText: true, fitOnePage: true },
      },
    };
    host.__bsCtx = ctx;
    INSTANCES.add(ctx);
    bindEvents(ctx);
    ensureKeyboard();
    watchSize(ctx);
    render(ctx);
    return { stop: () => stopInstance(ctx, true) };
  }

  window.BAND_SCALES = { mount, stopAll };
  if (typeof WG_EXTRA !== 'undefined') {
    WG_EXTRA.bandscales = h => window.BAND_SCALES.mount(h, { embedded: true });
  }
})();
