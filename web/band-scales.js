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
  const VALVE_CHOICE_IDS = new Set(['euph', 'tuba']);
  const TRIGGER_CHOICE_IDS = new Set(['horn', 'trombone']);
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
    if (!SPELL || fam === 'brass' || instId === 'bells') return text;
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

  // Options the fingering data takes: valve count (Euphonium / Tuba), trigger or not (Horn / Trombone)
  // and ♯ / ♭ note names.
  function fingOpts(s, instId) {
    return {
      valves: VALVE_CHOICE_IDS.has(instId) ? s.valves : undefined,
      trigger: TRIGGER_CHOICE_IDS.has(instId) ? s.trigger : undefined,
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
  // trigger or no trigger (Horn / Trombone).
  function instToggle(s) {
    const seg = (label, act, opts) => `
      <div class="bs-pane-opts">
        <div class="bs-seg" role="group" aria-label="${label}">
          ${opts.map(([val, on, text]) => `<button type="button" class="bs-seg-btn ${on ? 'on' : ''}" data-bs-act="${act}" data-val="${val}">${text}</button>`).join('')}
        </div>
      </div>`;
    if (VALVE_CHOICE_IDS.has(s.instId)) return seg('Number of valves', 'valves', [[3, s.valves === 3, '3 valves'], [4, s.valves === 4, '4 valves']]);
    if (TRIGGER_CHOICE_IDS.has(s.instId)) return seg('Trigger', 'trigger', [[1, s.trigger, 'Trigger'], [0, !s.trigger, 'No trigger']]);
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

    const subBar = `
      <div class="bs-sub">
        <div class="bs-sub-keys">
          <span class="bs-lbl">${esc(inst.name)} Scale (written)</span>
          <div class="bs-keys-strip" role="group" aria-label="${esc(inst.name)} Written Scale Key">
            ${bf.CONCERT_KEYS.map(k => {
              const wk = bf.writtenKeyFor(s.instId, k, s.mode);
              return `<button type="button" class="bs-key-pill ${s.concertKey === k ? 'on' : ''}" data-bs-act="key" data-val="${esc(k)}" title="Written ${esc(bf.prettyKey(wk.written))} · Concert ${esc(bf.prettyKey(k))}">
                <span class="bs-kp-w">${esc(bf.prettyKey(wk.written))}</span>
                <span class="bs-kp-c">c.${esc(bf.prettyKey(k))}</span>
              </button>`;
            }).join('')}
          </div>
        </div>
        <div class="bs-sub-ctls">
          <div class="bs-seg" role="group" aria-label="Mode">
            <button type="button" class="bs-seg-btn ${s.mode === 'major' ? 'on' : ''}" data-bs-act="mode" data-val="major">Major</button>
            <button type="button" class="bs-seg-btn ${s.mode === 'minor' ? 'on' : ''}" data-bs-act="mode" data-val="minor">Minor</button>
          </div>
          <select class="bs-select" data-bs-chg="pattern" aria-label="Scale Pattern">
            ${patOpts.map(p => `<option value="${esc(p.id)}" ${s.pattern === p.id ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}
          </select>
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
          <button type="button" class="bs-btn ${s.compare2 ? 'on' : ''}" data-bs-act="toggle-cmp2">${ico('layers', '2x')} Compare 2</button>
          ${s.compare2 ? `
            <select class="bs-select" data-bs-chg="inst2" aria-label="Second Instrument">
              ${bf.INSTRUMENTS.map(i => `<option value="${esc(i.id)}" ${i.id === s.inst2Id ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}
            </select>` : ''}
          <button type="button" class="bs-btn" data-bs-act="print-strip" title="Print this scale with a fingering for every note">${ico('print', '')} Print Stand Strip</button>
        </div>
      </div>`;

    const staffH = s.compare2 ? 128 : 138;
    const left = `
      <div class="bs-card">
        <div class="bs-card-head">
          <h3 class="bs-card-title">Written ${esc(bf.prettyKey(wk1.written))} ${s.mode === 'minor' ? 'Natural Minor' : 'Major'} · Concert ${esc(bf.prettyKey(s.concertKey))}</h3>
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
            </button>`).join('') : `<div class="bs-muted">No named alternates for this note — primary is standard across passages.</div>`}
        </div>
      </div>
      ${(norm.tendency || norm.cue || chosenAlt?.when || norm.info) ? `
        <div class="bs-cue-box">
          ${norm.tendency ? `<div><strong>Pitch Tendency:</strong> ${esc(norm.tendency)}</div>` : ''}
          ${norm.cue ? `<div><strong>Slide / Break Cue:</strong> ${esc(norm.cue)}</div>` : ''}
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
  // Options on top, the page as it will print below, the same staff drawing and fonts as printed worksheets.
  const STRIP_SIZES = { sm: 'Small', md: 'Medium', lg: 'Large' };
  let wsLoading = null;

  // The worksheet print code and styles load the first time the strip is opened (the main app already
  // has the staff drawing; the stand-alone page loads that too).
  function loadWorksheetPrint() {
    if (window.WS?.print?.printWith && window.WS?.draw) return Promise.resolve();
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
    const scripts = [...(window.WS?.draw ? [] : ['ws-format.js', 'ws-marks.js', 'ws-render.js']), 'ws-print.js'];
    wsLoading = Promise.all(['ws.css', 'ws-builder.css', 'ws-print.css'].map(css))
      .then(() => scripts.reduce((p, f) => p.then(() => js(f)), Promise.resolve()))
      .catch(e => { wsLoading = null; throw e; });
    return wsLoading;
  }

  // "F#4" → { l: 'F', acc: 1, oct: 4 }, the note shape the worksheet staff (WS.draw) takes.
  function wsNote(name) {
    const m = /^([A-G])(#{1,2}|b{1,2})?(-?\d+)$/.exec(String(name || '').replace(/♯/g, '#').replace(/♭/g, 'b'));
    if (!m) return null;
    const a = m[2] || '';
    return { l: m[1], acc: a[0] === '#' ? a.length : a ? -a.length : 0, oct: Number(m[3]) };
  }

  // The key chart under the fingerings: each label drawn on the diagram next to the key's full name,
  // grouped the way the diagram is (left hand, right hand, …), so students can look up any shorthand.
  function stripKeyChartHTML(s) {
    const bf = FING();
    const fo = fingOpts(s, s.instId);
    const items = (bf?.keyLegendFor?.(s.instId, fo) || []).filter(it => !(fo.trigger === false && it.keyId === 'T'));
    if (!items.length) return '';
    const groups = [];
    items.forEach(it => {
      const g = plainWords(it.group || 'Keys');
      let grp = groups.find(x => x.name === g);
      if (!grp) groups.push(grp = { name: g, list: [] });
      grp.list.push(it);
    });
    // The printed woodwind diagrams show only hole numbers (no room for names), so the chart starts with a
    // map: the same diagram with every key's name beside it, to match against the list.
    const map = window.BAND_WW_ART?.has(s.instId) ? `<div class="bs-kc-map">${renderFingeringSafe(s, s.instId, [], { labels: true })}</div>` : '';
    return `<div class="bs-strip-keychart">
      <h2>What the key labels mean</h2>
      <div class="bs-kc-body">${map}<div class="bs-kc-list">
      ${groups.map(g => `<div class="bs-kc-group"><h3>${esc(g.name)}</h3><div class="bs-kc-items">${g.list.map(it =>
        `<div class="bs-kc-item"><span class="bs-kc-code">${esc(respell(it.code, s.instId))}</span> ${esc(plainWords(respell(it.name, s.instId)))}</div>`).join('')}</div></div>`).join('')}
      </div></div>
    </div>`;
  }

  function stripPageHTML(s) {
    const bf = FING();
    const o = s.printOpts;
    const inst = bf.BY_ID[s.instId] || bf.INSTRUMENTS[0];
    const notes = getScaleList(s);
    const wk = bf.writtenKeyFor(s.instId, s.concertKey, s.mode);
    const pattern = getPatternOptions().find(p => p.id === s.pattern)?.label || '';
    // Each note is shown on its own little staff with its letter name (no octave number, which students
    // don't read); the staff is drawn after the page is in place (drawStripStaves).
    const cells = notes.map((n, i) => `
      <div class="bs-strip-cell">
        <div class="bs-strip-nstaff" data-i="${i}"></div>
        <div class="bs-strip-note">${esc(bf.prettyNote(n.note).replace(/-?\d+$/, ''))}</div>
        ${renderFingeringSafe(s, s.instId, n.norm.keys, { size: o.size, labels: false })}
        <div class="bs-strip-keys">${esc(formatKeysLabel(s.instId, n.norm.keys))}</div>
        ${o.tips && (n.norm.cue || n.norm.tendency) ? `<div class="bs-strip-tip">${esc(n.norm.cue || n.norm.tendency)}</div>` : ''}
      </div>`).join('');
    return `<section class="wsp-page"><div class="bs-strip-fit">
      <div class="wsp-head">
        <h1>${esc(inst.name)} — Written ${esc(bf.prettyKey(wk.written))} ${s.mode === 'minor' ? 'Minor' : 'Major'} <small>${esc(pattern)} · Concert ${esc(bf.prettyKey(s.concertKey))}</small></h1>
        ${o.name ? '<div class="wsp-name">Name <span></span> Date <span></span></div>' : ''}
      </div>
      ${o.staff ? '<div class="wsp-staff bs-strip-staff"></div>' : ''}
      <div class="bs-strip-grid sz-${esc(o.size)}" style="grid-template-columns:repeat(${clamp(Number(o.cols) || 5, 2, 8)}, minmax(0, 1fr))">${cells}</div>
      ${o.keyChart ? stripKeyChartHTML(s) : ''}
    </div></section>`;
  }

  // The staves: the whole scale in quarter notes across the top (centered, full width), and each note
  // alone on its own staff in its box. Then the sheet shrinks, if needed, so it always fits on one page.
  function drawStripStaves(box, s) {
    if (!window.WS?.draw) return;
    const bf = FING();
    const inst = bf.BY_ID[s.instId] || bf.INSTRUMENTS[0];
    const wk = bf.writtenKeyFor(s.instId, s.concertKey, s.mode);
    const ks = wk.keySig || wk.written;
    const clef = inst.clef === 'bass' ? 'bass' : 'treble';
    const keySig = ks && ks !== 'C' ? ks : undefined;
    const ns = getScaleList(s).map(n => wsNote(n.note));
    const draw = (el, nt, width) => {
      WS.draw(el, nt, { width });
      const svg = el.querySelector('svg');
      WS.print.trim?.(svg);
      if (svg) svg.style.width = '100%';   // fill the space it's given; the box below sets the size
    };
    const top = box.querySelector('.bs-strip-staff');
    const ok = ns.filter(Boolean);
    if (top && ok.length) draw(top, { clef, keySig, notes: ok.map(n => [n]), durs: ok.map(() => 'q') }, 690);
    // A lone note shows its own sharp or flat (no key signature), as it's read on its own.
    box.querySelectorAll('.bs-strip-nstaff').forEach(el => {
      const n = ns[Number(el.dataset.i)];
      if (n) draw(el, { clef, notes: [[n]] }, 120);
    });
    fitOnePage(box, s.printOpts.cols);
  }

  // Letter paper less the half-inch margins is 7.5in × 10in; shrink the sheet's contents to fit that.
  // cols = the teacher's column count, or 'auto' (Best fit): try each count and keep the one that needs the
  // least shrinking, so the diagrams print as big as one page allows.
  function fitOnePage(box, cols) {
    // Every size on the sheet follows its font size (see .bs-strip-fit in band-scales.css), so shrinking that
    // one size shrinks everything evenly. It's ordinary layout, not zoom or a transform: the print window
    // then splits pages exactly as the preview shows, in every browser.
    const fit = box.querySelector('.bs-strip-fit');
    const grid = box.querySelector('.bs-strip-grid');
    if (!fit || !grid) return;
    // The same page height printed worksheets fill to (PAGE_H in ws-print.js: the Mac app's print window fits
    // 900 CSS pixels on a page, so pages stop at 880).
    const max = 880;
    const fits = k => { fit.style.fontSize = (12 * k).toFixed(2) + 'pt'; return fit.scrollHeight <= max; };
    // The biggest size (from full size down to 30%) that fits, found by halving the gap a few times.
    const sizeFor = c => {
      grid.style.gridTemplateColumns = `repeat(${c}, minmax(0, 1fr))`;
      if (fits(1)) return 1;
      let lo = 0.3, hi = 1;
      for (let i = 0; i < 8; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
      return lo;
    };
    let best = clamp(Number(cols) || 4, 2, 8);
    if (cols === 'auto') {
      let bestK = 0;
      for (let c = 3; c <= 8; c++) { const k = sizeFor(c); if (k > bestK + 0.01) { bestK = k; best = c; } }
    }
    fits(sizeFor(best));
  }

  function closeStripPrint(ctx) {
    if (ctx.printEl) { ctx.printEl.remove(); ctx.printEl = null; }
  }

  function openStripPrint(ctx) {
    closeStripPrint(ctx);
    loadWorksheetPrint().then(() => {
      if (!ctx.host.isConnected) return;
      const s = ctx.state;
      const o = s.printOpts;
      const sel = (k, opts) => `<select data-sp="${k}">${opts.map(([v, l]) => `<option value="${v}" ${String(v) === String(o[k]) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
      const box = (k, label) => `<label class="wb-f"><input type="checkbox" data-sp="${k}" ${o[k] ? 'checked' : ''}> ${label}</label>`;
      const ov = document.createElement('div');
      ov.className = 'wb-overlay bs-print-overlay';
      ov.innerHTML = `<div class="wb-modal paper ws-page" role="dialog" aria-label="Print Stand Strip">
        <div class="wb-modal-head"><b>Print Stand Strip</b><button type="button" class="ws-btn" data-sp="close">Close</button></div>
        <div class="wsp-opts">
          <label class="wb-f">Columns ${sel('cols', [['auto', 'Best fit'], ...[3, 4, 5, 6, 7, 8].map(c => [c, c])])}</label>
          <label class="wb-f">Diagram size ${sel('size', Object.entries(STRIP_SIZES))}</label>
          <label class="wb-f">Key names <select data-sp="spelling">${[['', 'Usual names'], ['sharp', '♯ Sharps (G♯)'], ['flat', '♭ Flats (A♭)']].map(([v, l]) => `<option value="${v}" ${v === (s.spelling || '') ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          ${box('staff', 'Scale on a staff')}
          ${box('tips', 'Tuning tips')}
          ${box('keyChart', 'Key names chart')}
          ${box('name', 'Name and date lines')}
          <button type="button" class="ws-btn primary" data-sp="print">Print…</button>
        </div>
        <p class="wb-hint">This is the page as it will print. To make a PDF, choose “Save as PDF” in the print window.</p>
        <div class="wsp-paper wsp-doc"></div>
      </div>`;
      document.body.appendChild(ov);
      ctx.printEl = ov;
      const paper = ov.querySelector('.wsp-paper');
      const show = () => { SPELL = s.spelling; paper.innerHTML = stripPageHTML(s); drawStripStaves(paper, s); };
      show();
      ov.addEventListener('change', e => {
        const k = e.target.dataset.sp;
        if (!k) return;
        if (k === 'spelling') {
          // The same choice as the Fingering Chart's ♯ Sharps / ♭ Flats, remembered on this device.
          s.spelling = e.target.value;
          lsSet(STORAGE_SPELL, s.spelling);
          render(ctx);
        } else o[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
        show();
      });
      ov.addEventListener('click', e => {
        if (e.target === ov || e.target.closest('[data-sp="close"]')) closeStripPrint(ctx);
        // Prints a copy of the preview, so the staff is already drawn and sized exactly as shown.
        else if (e.target.closest('[data-sp="print"]')) WS.print.printWith(area => { area.innerHTML = paper.innerHTML; });
      });
      ov.addEventListener('keydown', e => { if (e.key === 'Escape') closeStripPrint(ctx); });
      ov.querySelector('[data-sp="close"]').focus();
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

      if (act === 'key') {
        changeScale(ctx, 'concertKey', val);
      } else if (act === 'mode') {
        changeScale(ctx, 'mode', val);
      } else if (act === 'bpm') {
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
      } else if (act === 'spelling') {
        s.spelling = val === 'sharp' ? 'sharp' : 'flat';
        lsSet(STORAGE_SPELL, s.spelling);
        render(ctx);
      } else if (act === 'print-strip') {
        openStripPrint(ctx);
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
        spelling: savedSpell === 'sharp' || savedSpell === 'flat' ? savedSpell : '',
        rightW: Number(lsGet(STORAGE_SPLIT, '')) || 0,
        chartIdx: 0,
        chartAltIdx: -1,
        chartCompareAlt: false,
        printOpts: { cols: 'auto', size: 'md', staff: true, tips: true, name: true, keyChart: true },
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
