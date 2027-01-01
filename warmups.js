'use strict';
// ============================================================ PIANO WARM-UP PRESETS, CUSTOM BUILDER & OPTIONS
// Loaded right before web/tools.js; uses esc(), IC(), S, save(), toolMidiName(), TOOL_SOL_SHARP at runtime.

const WARMUP_GROUPS = [
  ['resonance', 'Resonance & Vowels'],
  ['range', 'Range & Registers'],
  ['agility', 'Agility & Flexibility'],
  ['diction', 'Diction & Tongue Twisters'],
  ['intervals', 'Intervals & Ear Training'],
];

const WARMUP_PRESETS = {
  // Resonance & Vowels
  scale5: {
    group: 'resonance', name: '5-Note Scale', tip: 'Vowels: nee–neh–nah–noh–noo',
    steps: [[0, 1], [2, 1], [4, 1], [5, 1], [7, 1], [5, 1], [4, 1], [2, 1], [0, 2]],
    syl: ['do', 're', 'mi', 'fa', 'sol', 'fa', 'mi', 're', 'do'],
    words: ['nee', 'neh', 'nah', 'noh', 'noo', 'noh', 'nah', 'neh', 'nee'],
  },
  sigh5: {
    group: 'resonance', name: '5-4-3-2-1 Sigh', tip: 'Gentle descending release (Moo–oh)',
    steps: [[7, 1], [5, 1], [4, 1], [2, 1], [0, 2]],
    syl: ['sol', 'fa', 'mi', 're', 'do'],
    words: ['moo', '—', '—', '—', 'oh'],
  },
  vowels5: {
    group: 'resonance', name: 'Mee–Meh–Mah–Moh–Moo', tip: 'Pure, matched vowels (no "ay" diphthong)',
    steps: [[7, 1], [5, 1], [4, 1], [2, 1], [0, 2]],
    syl: ['sol', 'fa', 'mi', 're', 'do'],
    words: ['mee', 'meh', 'mah', 'moh', 'moo'],
  },
  mingoh: {
    group: 'resonance', name: 'Ming–Oh Resonance', tip: 'Forward mask buzz → tall "oh"',
    steps: [[0, 1], [4, 1], [7, 1], [12, 1], [7, 1], [4, 1], [0, 2]],
    syl: ['do', 'mi', 'sol', "do'", 'sol', 'mi', 'do'],
    words: ['ming', '—', '—', 'oh', '—', '—', '—'],
  },
  chrom: {
    group: 'resonance', name: 'Chromatic Hum', tip: 'Half-step tuning & blend',
    steps: [[0, 1], [1, 1], [2, 1], [1, 1], [0, 2]],
    syl: ['do', 'di', 're', 'ra', 'do'],
    words: ['hm', '—', '—', '—', '—'],
  },

  // Range & Registers
  triad: {
    group: 'range', name: 'Major Triad', tip: 'Legato 1–3–5–3–1',
    steps: [[0, 1], [4, 1], [7, 1], [4, 1], [0, 2]],
    syl: ['do', 'mi', 'sol', 'mi', 'do'],
    words: ['mah', '—', '—', '—', '—'],
  },
  octarp: {
    group: 'range', name: 'Octave Arpeggio (1–3–5–8–5–3–1)', tip: 'Smooth register connection',
    steps: [[0, 1], [4, 1], [7, 1], [12, 1], [7, 1], [4, 1], [0, 2]],
    syl: ['do', 'mi', 'sol', "do'", 'sol', 'mi', 'do'],
    words: ['ah', '—', '—', '—', '—', '—', '—'],
  },
  octstretch: {
    group: 'range', name: 'Octave Stretch (1–3–5–8–7–6–5–4–3–2–1)', tip: 'Smooth through the break, going up and coming down',
    steps: [[0, .5], [4, .5], [7, .5], [12, .5], [11, .5], [9, .5], [7, .5], [5, .5], [4, .5], [2, .5], [0, 2]],
    syl: ['do', 'mi', 'sol', "do'", 'ti', 'la', 'sol', 'fa', 'mi', 're', 'do'],
    words: ['ah', '—', '—', '—', '—', '—', '—', '—', '—', '—', '—'],
  },
  siren: {
    group: 'range', name: '1–5–8–5–1 Siren', tip: 'Lip trill ("brrr") or ng hum',
    steps: [[0, 1], [7, 1], [12, 1], [7, 1], [0, 2]],
    syl: ['do', 'sol', "do'", 'sol', 'do'],
    words: ['brrr', '—', '—', '—', '—'],
  },
  desc8: {
    group: 'range', name: 'Descending Octave (Head Voice)', tip: 'Start light on top & glide down',
    steps: [[12, 1], [11, .5], [9, .5], [7, .5], [5, .5], [4, .5], [2, .5], [0, 2]],
    syl: ["do'", 'ti', 'la', 'sol', 'fa', 'mi', 're', 'do'],
    words: ['oo', '—', '—', '—', '—', '—', '—', '—'],
  },
  octleap: {
    group: 'range', name: 'Octave Leap & Descend (1–8–7–6–5–4–3–2–1)', tip: 'Relaxed octave jump & scale down',
    steps: [[0, 1], [12, 1], [11, .5], [9, .5], [7, .5], [5, .5], [4, .5], [2, .5], [0, 2]],
    syl: ['do', "do'", 'ti', 'la', 'sol', 'fa', 'mi', 're', 'do'],
    words: ['ah', '—', '—', '—', '—', '—', '—', '—', '—'],
  },
  zing: {
    group: 'range', name: 'Zing-a-Mama', tip: 'High-do descending cascade',
    steps: [[12, 1], [7, .5], [4, .5], [0, 1], [7, .5], [4, .5], [0, 2]],
    syl: ["do'", 'sol', 'mi', 'do', 'sol', 'mi', 'do'],
    words: ['zing', 'a', 'ma', 'ma', 'zing', 'a', 'ma'],
  },

  // Agility & Flexibility
  staccato: {
    group: 'agility', name: 'Staccato Triad ("Ha-Ha")', tip: 'Light, crisp belly pulses', staccato: true,
    steps: [[0, 1], [4, 1], [7, 1], [4, 1], [0, 1]],
    syl: ['do', 'mi', 'sol', 'mi', 'do'],
    words: ['ha', 'ha', 'ha', 'ha', 'ha'],
  },
  stacc5: {
    group: 'agility', name: 'Staccato 5-Note Bounce', tip: 'Light abdominal pulses', staccato: true,
    steps: [[0, .5], [2, .5], [4, .5], [5, .5], [7, .5], [5, .5], [4, .5], [2, .5], [0, 1]],
    syl: ['do', 're', 'mi', 'fa', 'sol', 'fa', 'mi', 're', 'do'],
    words: ['ha', 'ha', 'ha', 'ha', 'ha', 'ha', 'ha', 'ha', 'ha'],
  },
  octrepeat: {
    group: 'agility', name: 'Octave Repeat (1–3–5–8–8–8–8–5–3–1)', tip: 'Repeated top note energy',
    steps: [[0, .5], [4, .5], [7, .5], [12, .5], [12, .5], [12, .5], [12, .5], [7, .5], [4, .5], [0, 2]],
    syl: ['do', 'mi', 'sol', "do'", "do'", "do'", "do'", 'sol', 'mi', 'do'],
    words: ['yah', 'yah', 'yah', 'yah', 'yah', 'yah', 'yah', 'yah', 'yah', 'yah'],
  },
  rossini: {
    group: 'agility', name: 'Rossini 9-Note Scale', tip: 'Classic 1–9–1 agility',
    steps: [[0, .5], [2, .5], [4, .5], [5, .5], [7, .5], [9, .5], [11, .5], [12, .5], [14, .5], [12, .5], [11, .5], [9, .5], [7, .5], [5, .5], [4, .5], [2, .5], [0, 2]],
    syl: ['do', 're', 'mi', 'fa', 'sol', 'la', 'ti', "do'", "re'", "do'", 'ti', 'la', 'sol', 'fa', 'mi', 're', 'do'],
    words: ['ah'],
  },
  scale8: {
    group: 'agility', name: 'Full Octave Scale', tip: 'Smooth 1–8–1 legato',
    steps: [[0, .5], [2, .5], [4, .5], [5, .5], [7, .5], [9, .5], [11, .5], [12, .5], [11, .5], [9, .5], [7, .5], [5, .5], [4, .5], [2, .5], [0, 2]],
    syl: ['do', 're', 'mi', 'fa', 'sol', 'la', 'ti', "do'", 'ti', 'la', 'sol', 'fa', 'mi', 're', 'do'],
  },
  descthirds: {
    group: 'agility', name: 'Descending Thirds', tip: '5–3–4–2–3–1–2–7–1',
    steps: [[7, .5], [4, .5], [5, .5], [2, .5], [4, .5], [0, .5], [2, .5], [-1, .5], [0, 2]],
    syl: ['sol', 'mi', 'fa', 're', 'mi', 'do', 're', 'ti,', 'do'],
    words: ['yah'],
  },
  pedal5: {
    group: 'agility', name: 'Agility Anchor (1–5–4–5–3–5–2–5–1)', tip: 'Keep returning cleanly to sol',
    steps: [[0, .5], [7, .5], [5, .5], [7, .5], [4, .5], [7, .5], [2, .5], [7, .5], [0, 2]],
    syl: ['do', 'sol', 'fa', 'sol', 'mi', 'sol', 're', 'sol', 'do'],
    words: ['yah'],
  },

  // Diction & Tongue Twisters
  thirds: {
    group: 'diction', name: 'Mommy Made Me Mash My M&Ms', tip: 'Thirds agility + crisp "M" placement',
    steps: [[0, .5], [4, .5], [2, .5], [5, .5], [4, .5], [7, .5], [5, .5], [2, .5], [0, 2]],
    syl: ['do', 'mi', 're', 'fa', 'mi', 'sol', 'fa', 're', 'do'],
    words: ['Mom-', 'my', 'made', 'me', 'mash', 'my', 'M', '&', 'Ms'],
  },
  mice: {
    group: 'diction', name: 'Many Mumbling Mice', tip: '5-note tongue & lip clarity',
    steps: [[0, .5], [2, .5], [4, .5], [5, .5], [7, .5], [5, .5], [4, .5], [2, .5], [0, 2]],
    syl: ['do', 're', 'mi', 'fa', 'sol', 'fa', 'mi', 're', 'do'],
    words: ['Ma-', 'ny', 'mum-', 'bling', 'mice', 'make', 'mid-', 'night', 'nice'],
  },
  bubblegum: {
    group: 'diction', name: 'Bubblegum, Bubblegum', tip: 'Bouncy arpeggio + crisp plosives', staccato: true,
    steps: [[0, .5], [4, .5], [7, .5], [12, .5], [7, .5], [4, .5], [0, 1]],
    syl: ['do', 'mi', 'sol', "do'", 'sol', 'mi', 'do'],
    words: ['Bub-', 'ble-', 'gum', 'bub-', 'ble-', 'gum', 'pop!'],
  },
  veeyah: {
    group: 'diction', name: 'Vee–Yah Staccato', tip: 'Fast triad with clean consonant attack', staccato: true,
    steps: [[0, .5], [4, .5], [7, .5], [4, .5], [0, 1]],
    syl: ['do', 'mi', 'sol', 'mi', 'do'],
    words: ['vee', 'yah', 'vee', 'yah', 'vee'],
  },

  // Intervals & Ear Training
  intervals: {
    group: 'intervals', name: 'Interval Ladder (1–2–1–3–1–4–1–5–1)', tip: 'Lock tuning against tonic do',
    steps: [[0, .5], [2, .5], [0, .5], [4, .5], [0, .5], [5, .5], [0, .5], [7, .5], [0, 2]],
    syl: ['do', 're', 'do', 'mi', 'do', 'fa', 'do', 'sol', 'do'],
  },
  minor5: {
    group: 'intervals', name: 'Minor 5-Note Scale', tip: 'Natural minor blend (do–re–me–fa–sol)',
    steps: [[0, 1], [2, 1], [3, 1], [5, 1], [7, 1], [5, 1], [3, 1], [2, 1], [0, 2]],
    syl: ['do', 're', 'me', 'fa', 'sol', 'fa', 'me', 're', 'do'],
    words: ['nee', 'neh', 'nah', 'noh', 'noo', 'noh', 'nah', 'neh', 'nee'],
  },
  maj7: {
    group: 'intervals', name: 'Broken Seventh (1–3–5–7–8–7–5–3–1)', tip: 'Tune leading-tone ti into do',
    steps: [[0, .5], [4, .5], [7, .5], [11, .5], [12, .5], [11, .5], [7, .5], [4, .5], [0, 2]],
    syl: ['do', 'mi', 'sol', 'ti', "do'", 'ti', 'sol', 'mi', 'do'],
  },
};

const PIANO_PATTERNS = WARMUP_PRESETS;

const WARMUP_SOLFEGE_LOW = [['sol', -5], ['la', -3], ['ti', -1]];
const WARMUP_SOLFEGE_MID = [['do', 0], ['re', 2], ['mi', 4], ['fa', 5], ['sol', 7], ['la', 9], ['ti', 11]];
const WARMUP_SOLFEGE_HIGH = [['do', 12], ['re', 14], ['mi', 16]];

const WARMUP_DUR_OPTS = [
  ['e8', 0.5, 'Eighth'],
  ['q', 1, 'Quarter'],
  ['qd', 1.5, 'Dotted quarter'],
  ['h', 2, 'Half'],
  ['hd', 3, 'Dotted half'],
  ['w', 4, 'Whole'],
];

const WARMUPS = {
  semitoneToSolfege(semi) {
    const names = typeof TOOL_SOL_SHARP !== 'undefined' ? TOOL_SOL_SHARP : ['do', 'di', 're', 'ri', 'mi', 'fa', 'fi', 'sol', 'si', 'la', 'li', 'ti'];
    const rel = ((semi % 12) + 12) % 12;
    const oct = Math.floor(semi / 12);
    return names[rel] + (oct > 0 ? "'".repeat(oct) : oct < 0 ? ','.repeat(-oct) : '');
  },

  customList() {
    return (typeof S !== 'undefined' && Array.isArray(S?.customWarmups)) ? S.customWarmups : [];
  },

  savedPresets() {
    return typeof S !== 'undefined' && S ? (S.warmupPresets ||= []) : [];
  },

  presetSnapshot(st) {
    return {
      pattern: st.pattern || 'scale5',
      startMidi: Number(st.startMidi) || 60,
      peakMidi: Number(st.peakMidi) || 67,
      dir: st.dir || 'updown',
      clef: st.clef || 'treble',
      tempo: Number(st.tempo) || 116,
      transition: st.transition || (st.chordBetween === false ? 'none' : 'quick'),
      autoStep: st.autoStep !== false,
      lyricMode: st.lyricMode || 'words',
      showCounts: !!st.showCounts,
      customWords: st.customWords || '',
    };
  },

  presetMatches(st, p) {
    const d = p?.data;
    if (!d) return false;
    const cur = this.presetSnapshot(st);
    return Object.keys(cur).every(k => cur[k] === d[k]);
  },

  get(id) {
    const cust = this.customList().find(x => x && x.id === id);
    if (cust) return cust;
    return WARMUP_PRESETS[id] || WARMUP_PRESETS.scale5;
  },

  isCustom(id) {
    return this.customList().some(x => x && x.id === id);
  },

  saveCustom(item) {
    if (typeof S === 'undefined' || !S) return null;
    const list = (S.customWarmups ||= []);
    const steps = Array.isArray(item.steps) && item.steps.length ? item.steps.map(([s, b]) => [Number(s) || 0, Number(b) || 1]) : [[0, 1]];
    const words = typeof item.words === 'string'
      ? item.words.trim().split(/\s+/).filter(Boolean)
      : (Array.isArray(item.words) ? item.words.filter(Boolean) : []);
    const clean = {
      id: item.id || ('cw_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)),
      name: (item.name || '').trim() || 'Custom warm-up',
      tip: words.length ? words.join(' ') : 'Custom pattern',
      staccato: !!item.staccato,
      steps,
      syl: steps.map(([s]) => this.semitoneToSolfege(s)),
      words,
    };
    const idx = list.findIndex(x => x && x.id === clean.id);
    if (idx >= 0) list[idx] = clean;
    else list.push(clean);
    if (typeof save === 'function') save();
    return clean;
  },

  draftPattern(draft) {
    const steps = (draft?.steps || []).map(([s, b]) => [Number(s) || 0, Number(b) || 1]);
    const words = (draft?.words || '').trim() ? draft.words.trim().split(/\s+/) : [];
    return {
      name: (draft?.name || '').trim() || 'Custom warm-up',
      tip: words.length ? words.join(' ') : 'Custom pattern',
      staccato: !!draft?.staccato,
      steps: steps.length ? steps : [[0, 1]],
      syl: steps.length ? steps.map(([s]) => this.semitoneToSolfege(s)) : ['do'],
      words,
    };
  },

  deleteCustom(id) {
    if (typeof S === 'undefined' || !S || !Array.isArray(S.customWarmups)) return;
    S.customWarmups = S.customWarmups.filter(x => x && x.id !== id);
    if (typeof save === 'function') save();
  },

  optionsHTML(selectedId) {
    const cust = this.customList();
    const groups = [];
    if (cust.length) {
      groups.push(`<optgroup label="My Custom Warm-ups">${cust.map(p => `<option value="${esc(p.id)}" ${selectedId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup>`);
    }
    for (const [gk, gl] of WARMUP_GROUPS) {
      const items = Object.entries(WARMUP_PRESETS).filter(([, p]) => p.group === gk);
      if (!items.length) continue;
      groups.push(`<optgroup label="${esc(gl)}">${items.map(([k, p]) => `<option value="${k}" ${selectedId === k ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup>`);
    }
    return groups.join('');
  },

  syllablesFor(pat, st) {
    const mode = st?.lyricMode || 'words';
    if (mode === 'off') return [];
    if (mode === 'solfege') return pat?.syl || [];
    const cw = (st?.customWords || '').trim();
    if (cw) return cw.split(/\s+/);
    return (pat?.words && pat.words.length) ? pat.words : (pat?.syl || []);
  },

  settingsHTML(st, keyRangeOpts, host = null) {
    const peakLbl = st.dir === 'down' ? 'Low' : st.peakMidi < st.startMidi ? 'Turnaround' : 'Peak';
    const tr = st.transition || (st.chordBetween === false ? 'none' : 'quick');
    const lm = st.lyricMode || 'words';
    const presets = this.savedPresets();
    const savingPreset = !!host?.__savingPreset;
    const presetsCard = `<div class="sr-scard sr-scard-pre">
      <div class="sr-scard-bd sr-pre-row">
        <span class="sr-scard-inl">Presets</span>
        ${presets.map(p => `<span class="sr-pre-pill ${this.presetMatches(st, p) ? 'on' : ''}"><button type="button" data-pn="preset-load" data-pid="${esc(p.id)}" title="Apply preset “${esc(p.name)}”">${esc(p.name)}</button><button type="button" class="x" data-pn="preset-del" data-pid="${esc(p.id)}" title="Delete preset" aria-label="Delete preset">${IC('ico:close')}</button></span>`).join('')}
        ${savingPreset
          ? `<span class="sr-pre-form"><input type="text" class="sr-pre-inp pq-pre-inp" placeholder="Preset name (e.g. Choir Warm-up 1)" maxlength="40"><button type="button" class="sr-pre-ok" data-pn="preset-save-ok">Save</button><button type="button" data-pn="preset-save-cancel">Cancel</button></span>`
          : `<button type="button" class="sr-pre-add" data-pn="preset-save" title="Save all current warm-up settings below as a named preset">${IC('ico:plus')} Save preset…</button>`}
        ${!presets.length && !savingPreset ? `<span class="sr-pre-empty">Save your favorite pattern, key range, tempo &amp; words to switch in one click.</span>` : ''}
      </div>
    </div>`;
    const seg = (k, opts, cur) => `<div class="pq-seg" role="group">${opts.map(([v, l, t]) => `<button type="button" data-pn="seg" data-k="${k}" data-v="${v}" class="${cur === v ? 'on' : ''}" ${t ? `title="${esc(t)}"` : ''}>${l}</button>`).join('')}</div>`;
    return `<div class="pq-settings">
      ${presetsCard}
      <div class="pq-scards">
        <div class="pq-scard">
          <div class="pq-scard-hd">Range &amp; Clef</div>
          <div class="pq-scard-bd">
            <label>Start <select data-pn-k="startMidi">${keyRangeOpts.map(m => `<option value="${m}" ${st.startMidi === m ? 'selected' : ''}>${toolMidiName(m)}</option>`).join('')}</select></label>
            <label title="Highest (or turnaround/lowest) key the warm-up reaches before turning back"><span class="pq-peak-lbl">${peakLbl}</span> <select data-pn-k="peakMidi">${keyRangeOpts.map(m => `<option value="${m}" ${st.peakMidi === m ? 'selected' : ''}>${toolMidiName(m)}</option>`).join('')}</select></label>
            <label>Move ${seg('dir', [['updown', 'Up & down'], ['up', 'Up'], ['down', 'Down']], st.dir || 'updown')}</label>
            <label>Clef ${seg('clef', [['treble', 'Treble'], ['alto', 'Alto'], ['bass', 'Bass']], st.clef || 'treble')}</label>
          </div>
        </div>
        <div class="pq-scard">
          <div class="pq-scard-hd">Key Change &amp; Playback</div>
          <div class="pq-scard-bd">
            <label>Key change ${seg('transition', [['quick', 'Quick (1)', '1-beat tonic chord into each new key'], ['v7i_fast', 'V7–I (1)', 'V7 on "and" of 3 → new key I on beat 4 (sing on beat 1)'], ['v7i', 'V7–I (2)', 'Quarter-note V7 → I over 2 beats'], ['none', 'None', 'Jump straight to the next key']], tr)}</label>
            <label class="pn-chk" title="Automatically advance to the next key after each pattern"><input type="checkbox" data-pn-k="autoStep" ${st.autoStep ? 'checked' : ''}> Auto-advance keys</label>
          </div>
        </div>
        <div class="pq-scard">
          <div class="pq-scard-hd">Lyrics &amp; Display</div>
          <div class="pq-scard-bd">
            <label>Under notes ${seg('lyricMode', [['words', 'Words'], ['solfege', 'Solfege'], ['off', 'Off']], lm)}</label>
            <label class="pn-chk" title="Show rhythm counting syllables under the warm-up staff"><input type="checkbox" data-pn-k="showCounts" ${st.showCounts ? 'checked' : ''}> Counts</label>
            <label class="pq-cw-lbl">Custom words <input type="text" class="pq-cw-inp" data-pn-k="customWords" value="${esc(st.customWords || '')}" placeholder="e.g. Mom- my made me mash…"><button type="button" class="pq-cw-clr" data-pn="clear-words" title="Clear custom words" ${st.customWords ? '' : 'hidden'}>Clear</button></label>
          </div>
        </div>
      </div>
    </div>`;
  },

  builderHTML(draft) {
    const dur = draft.dur || 1;
    const steps = draft.steps || [];
    const wordList = (draft.words || '').trim() ? draft.words.trim().split(/\s+/) : [];
    const isEdit = !!draft.id;
    const hasHist = Array.isArray(draft.hist) && draft.hist.length > 0;
    const cellIcon = (id, lbl) => (typeof srCellIcon === 'function' && typeof SR_BUILD_SIMPLE !== 'undefined' && SR_BUILD_SIMPLE[id]) ? srCellIcon(id, SR_BUILD_SIMPLE) : esc(lbl);
    const sylBtn = ([lbl, semi], extraCls = '') => `<button type="button" data-pn="wb-add" data-s="${semi}" class="${semi === 0 || semi === 12 ? 'do ' : ''}${extraCls}" title="${esc(extraCls.includes('low') ? 'low ' + lbl : extraCls.includes('high') ? 'high ' + lbl : lbl)}">${esc(lbl)}</button>`;
    return `<div class="pq-builder sr-build is-dock">
      <div class="sb-bar">
        <b>${isEdit ? 'Edit Warm-up' : 'Create Warm-up'}</b>
        <input type="text" class="pq-b-name" data-wb="name" value="${esc(draft.name || '')}" placeholder="Warm-up name (e.g. Lip Trill 5-Note)">
        <label class="pn-chk"><input type="checkbox" data-wb="staccato" ${draft.staccato ? 'checked' : ''}> Staccato</label>
        <span class="sr-sp"></span>
        <div class="sb-acts">
          <button type="button" data-pn="wb-undo" ${hasHist ? '' : 'disabled'} title="Undo">${IC('ico:undo')} Undo</button>
          <button type="button" data-pn="wb-del-sel" ${steps.length ? '' : 'disabled'} title="${draft.sel != null ? 'Delete selected note' : 'Delete last note'}">${IC('ico:erase')} Delete</button>
          <button type="button" data-pn="wb-clear" ${steps.length ? '' : 'disabled'} title="Clear all notes">Clear</button>
          <button type="button" data-pn="wb-preview" ${!steps.length ? 'disabled' : ''}>${IC('ico:play')} Preview</button>
          <button type="button" class="pn-primary" data-pn="wb-save" ${!steps.length ? 'disabled' : ''}>Save</button>
          ${isEdit ? `<button type="button" class="pq-b-delbtn" data-pn="wb-delete" title="Delete this custom warm-up">Delete warm-up</button>` : ''}
          <button type="button" data-pn="wb-cancel" class="sb-tog-dock">Cancel</button>
        </div>
      </div>
      <div class="sb-row sb-cells">
        ${WARMUP_DUR_OPTS.map(([id, d, lbl]) => `<button type="button" data-pn="wb-dur" data-d="${d}" class="sb-note ${dur === d ? 'current' : ''}" title="${esc(lbl)}">${cellIcon(id, lbl)}</button>`).join('')}
      </div>
      <div class="sb-row sb-syl">
        <span class="sb-oct">Low</span>${WARMUP_SOLFEGE_LOW.map(x => sylBtn(x, 'sb-syl-low')).join('')}<span class="sb-oct-div" aria-hidden="true"></span>${WARMUP_SOLFEGE_MID.map(x => sylBtn(x)).join('')}<span class="sb-oct-div" aria-hidden="true"></span><span class="sb-oct">High</span>${WARMUP_SOLFEGE_HIGH.map(x => sylBtn(x, 'sb-syl-high')).join('')}
      </div>
      <div class="pq-b-foot">
        <label class="pq-b-wlbl">Custom words <input type="text" class="pq-b-words" data-wb="words" value="${esc(draft.words || '')}" placeholder="Space-separated words/syllables (e.g. mee may mah moh moo)"></label>
        <span class="pq-b-cnt">${wordList.length} ${wordList.length === 1 ? 'word' : 'words'} / ${steps.length} ${steps.length === 1 ? 'note' : 'notes'}</span>
        <span class="sb-hint">Click a note on the staff to select it · click a syllable to add or re-pitch</span>
      </div>
    </div>`;
  },
};

window.WARMUPS = WARMUPS;
