/* Concert Band Fingering Charts, Transpositions, Staff & Fingering SVGs.
   Covers all 15 instruments matching gate-instruments.js across all 12 concert keys.
   Exposes ONLY `window.BAND_FING` via IIFE so there are zero top-level const/let collisions. */
(() => {
  'use strict';

  const INSTRUMENTS = [
    { id: 'flute',    name: 'Flute',         family: 'woodwind',   transLabel: 'Concert C',       clef: 'treble', t: 0,   lo: 60, hi: 86 },
    { id: 'oboe',     name: 'Oboe',          family: 'woodwind',   transLabel: 'Concert C',       clef: 'treble', t: 0,   lo: 58, hi: 81 },
    { id: 'clarinet', name: 'Clarinet',      family: 'woodwind',   transLabel: 'B♭ (−M2)',        clef: 'treble', t: -2,  lo: 52, hi: 84 },
    { id: 'bassclar', name: 'Bass clarinet', family: 'woodwind',   transLabel: 'B♭ (−M9)',        clef: 'treble', t: -14, lo: 52, hi: 79 },
    { id: 'bassoon',  name: 'Bassoon',       family: 'woodwind',   transLabel: 'Concert C',       clef: 'bass',   t: 0,   lo: 41, hi: 67 },
    { id: 'altosax',  name: 'Alto sax',      family: 'woodwind',   transLabel: 'E♭ (−M6)',        clef: 'treble', t: -9,  lo: 58, hi: 81 },
    { id: 'tenorsax', name: 'Tenor sax',     family: 'woodwind',   transLabel: 'B♭ (−M9)',        clef: 'treble', t: -14, lo: 58, hi: 81 },
    { id: 'barisax',  name: 'Bari sax',      family: 'woodwind',   transLabel: 'E♭ (−M13)',       clef: 'treble', t: -21, lo: 58, hi: 81 },
    { id: 'trumpet',  name: 'Trumpet',       family: 'brass',      transLabel: 'B♭ (−M2)',        clef: 'treble', t: -2,  lo: 54, hi: 79 },
    { id: 'horn',     name: 'French horn',   family: 'brass',      transLabel: 'F (−P5)',         clef: 'treble', t: -7,  lo: 55, hi: 77 },
    { id: 'trombone', name: 'Trombone',      family: 'brass',      transLabel: 'Concert C',       clef: 'bass',   t: 0,   lo: 40, hi: 65 },
    { id: 'euph',     name: 'Euphonium',     family: 'brass',      transLabel: 'Concert C',       clef: 'bass',   t: 0,   lo: 40, hi: 65 },
    { id: 'tuba',       name: 'Tuba',          family: 'brass',      transLabel: 'Concert C',       clef: 'bass',   t: 0,   lo: 29, hi: 53 },
    { id: 'bells',      name: 'Bells',         family: 'percussion', transLabel: 'Concert C (+2va)', clef: 'treble', t: 24,  lo: 55, hi: 84 },
    { id: 'bassguitar', name: 'Bass guitar',   family: 'strings',    transLabel: 'Concert C (−8va)', clef: 'bass',   t: -12, lo: 40, hi: 63 },
  ];
  const BY_ID = Object.fromEntries(INSTRUMENTS.map(ins => [ins.id, ins]));

  const CONCERT_KEYS = ['Bb', 'Eb', 'F', 'Ab', 'C', 'Db', 'G', 'Gb', 'D', 'A', 'E', 'B'];

  const PATTERNS = {
    first5:   { id: 'first5',   label: 'First 5 Notes', desc: '1–2–3–4–5–4–3–2–1' },
    oct1:     { id: 'oct1',     label: '1 Octave',      desc: 'Full 1-octave scale up & down' },
    oct2:     { id: 'oct2',     label: '2 Octaves',     desc: 'Full 2-octave scale up & down' },
    allstate: { id: 'allstate', label: 'All-State',     desc: '2-octave range (or 1 oct + arpeggio)' },
    arp:      { id: 'arp',      label: 'Arpeggio',      desc: '1–3–5–8–5–3–1' },
    chrom:    { id: 'chrom',    label: 'Chromatic',     desc: '1-octave chromatic up & down' },
  };

  const SCALE_TYPES = [
    { id: 'major',      label: 'Major',                   group: 'Major & Minor' },
    { id: 'minor',      label: 'Natural Minor',           group: 'Major & Minor' },
    { id: 'harmonic',   label: 'Harmonic Minor',          group: 'Major & Minor' },
    { id: 'melodic',    label: 'Melodic Minor',           group: 'Major & Minor' },
    { id: 'dorian',     label: 'Dorian',                  group: 'Modes' },
    { id: 'phrygian',   label: 'Phrygian',                group: 'Modes' },
    { id: 'lydian',     label: 'Lydian',                  group: 'Modes' },
    { id: 'mixolydian', label: 'Mixolydian',              group: 'Modes' },
    { id: 'locrian',    label: 'Locrian',                 group: 'Modes' },
    { id: 'pent_maj',   label: 'Major Pentatonic',        group: 'Jazz & Special' },
    { id: 'pent_min',   label: 'Minor Pentatonic',        group: 'Jazz & Special' },
    { id: 'blues',      label: 'Blues',                   group: 'Jazz & Special' },
    { id: 'wholetone',  label: 'Whole Tone',              group: 'Jazz & Special' },
    { id: 'dim_wh',     label: 'Diminished (Whole–Half)', group: 'Jazz & Special' },
    { id: 'dim_hw',     label: 'Diminished (Half–Whole)', group: 'Jazz & Special' },
    { id: 'chromatic',  label: 'Chromatic',               group: 'Jazz & Special' },
  ];
  const SCALE_BY_ID = Object.fromEntries(SCALE_TYPES.map(s => [s.id, s]));

  function scaleLabel(mode) {
    return (SCALE_BY_ID[mode] && SCALE_BY_ID[mode].label) || 'Major';
  }

  // ==================== PITCH / SPELLING HELPERS ====================
  const LETTER_PC = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
  const LETTERS = 'cdefgab';
  const STEPS = {
    major:      [0, 2, 4, 5, 7, 9, 11],
    minor:      [0, 2, 3, 5, 7, 8, 10],
    harmonic:   [0, 2, 3, 5, 7, 8, 11],
    melodic:    [0, 2, 3, 5, 7, 9, 11],
    dorian:     [0, 2, 3, 5, 7, 9, 10],
    phrygian:   [0, 1, 3, 5, 7, 8, 10],
    lydian:     [0, 2, 4, 6, 7, 9, 11],
    mixolydian: [0, 2, 4, 5, 7, 9, 10],
    locrian:    [0, 1, 3, 5, 6, 8, 10],
    pent_maj:   [0, 2, 4, 7, 9],
    pent_min:   [0, 3, 5, 7, 10],
    blues:      [0, 3, 5, 6, 7, 10],
    wholetone:  [0, 2, 4, 6, 8, 10],
    dim_wh:     [0, 2, 3, 5, 6, 8, 9, 11],
    dim_hw:     [0, 1, 3, 4, 6, 7, 9, 10],
    chromatic:  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  };
  const SCALE_META = {
    major:      { keyTable: 'major',   diatonic: true,  sigMode: 'tonic' },
    minor:      { keyTable: 'minor',   diatonic: true,  sigMode: 'relMinor' },
    harmonic:   { keyTable: 'minor',   diatonic: true,  sigMode: 'relMinor' },
    melodic:    { keyTable: 'minor',   diatonic: true,  sigMode: 'relMinor', descSteps: 'minor' },
    dorian:     { keyTable: 'minor',   diatonic: true,  sigMode: 'modal', parentDeg: 6 },
    phrygian:   { keyTable: 'minor',   diatonic: true,  sigMode: 'modal', parentDeg: 5 },
    lydian:     { keyTable: 'major',   diatonic: true,  sigMode: 'modal', parentDeg: 4 },
    mixolydian: { keyTable: 'major',   diatonic: true,  sigMode: 'modal', parentDeg: 3 },
    locrian:    { keyTable: 'locrian', diatonic: true,  sigMode: 'modal', parentDeg: 1 },
    pent_maj:   { keyTable: 'major',   diatonic: false, sigMode: 'tonic',    baseScale: 'major', diatonicMap: [0, 1, 2, 4, 5], arpIdx: [0, 2, 3, 5, 3, 2, 0] },
    pent_min:   { keyTable: 'minor',   diatonic: false, sigMode: 'relMinor', baseScale: 'minor', diatonicMap: [0, 2, 3, 4, 6], arpIdx: [0, 1, 3, 5, 3, 1, 0] },
    blues:      { keyTable: 'minor',   diatonic: false, sigMode: 'C',        arpIdx: [0, 1, 4, 6, 4, 1, 0] },
    wholetone:  { keyTable: 'major',   diatonic: false, sigMode: 'C',        arpIdx: [0, 2, 4, 6, 4, 2, 0] },
    dim_wh:     { keyTable: 'major',   diatonic: false, sigMode: 'C',        arpIdx: [0, 2, 4, 6, 8, 6, 4, 2, 0] },
    dim_hw:     { keyTable: 'major',   diatonic: false, sigMode: 'C',        arpIdx: [0, 2, 4, 6, 8, 6, 4, 2, 0] },
    chromatic:  { keyTable: 'major',   diatonic: false, sigMode: 'C',        arpIdx: [0, 4, 7, 12, 7, 4, 0], isChromatic: true },
  };
  const KEY_NAMES = {
    major:   ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'],
    minor:   ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'],
    locrian: ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'],
  };
  const REL_MAJOR_FOR_MINOR = {
    C: 'Eb', 'C#': 'E', D: 'F', Eb: 'Gb', E: 'G', F: 'Ab',
    'F#': 'A', G: 'Bb', 'G#': 'B', A: 'C', Bb: 'Db', B: 'D',
  };
  const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const FLAT_NAMES  = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

  const KEY_SIG_SPELLING = {
    C:  { type: 'none', count: 0 },
    G:  { type: 'sharp', count: 1 }, D: { type: 'sharp', count: 2 }, A: { type: 'sharp', count: 3 },
    E:  { type: 'sharp', count: 4 }, B: { type: 'sharp', count: 5 }, 'F#': { type: 'sharp', count: 6 }, 'C#': { type: 'sharp', count: 7 },
    F:  { type: 'flat', count: 1 }, Bb: { type: 'flat', count: 2 }, Eb: { type: 'flat', count: 3 },
    Ab: { type: 'flat', count: 4 }, Db: { type: 'flat', count: 5 }, Gb: { type: 'flat', count: 6 }, Cb: { type: 'flat', count: 7 },
  };
  const ENHARMONIC_MAJOR = {
    'G#': 'Ab', 'D#': 'Eb', 'A#': 'Bb', 'E#': 'F', 'B#': 'C', Fb: 'E',
  };
  const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
  const FLAT_ORDER  = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

  function escSvg(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function prettyNote(noteStr) {
    const s = String(noteStr || '').trim();
    if (!s) return '';
    return s[0].toUpperCase() + s.slice(1).replace(/b/g, '♭').replace(/#/g, '♯');
  }

  function prettyKey(keyStr) {
    const s = String(keyStr || '').trim();
    if (!s) return '';
    return s[0].toUpperCase() + s.slice(1).replace(/b/g, '♭').replace(/#/g, '♯');
  }

  function parseNoteStep(noteStr) {
    const m = /^([A-Ga-g])([#b♯♭♮]{0,2})(-?\d+)$/.exec(String(noteStr || '').trim());
    if (!m) return null;
    const letter = m[1].toUpperCase();
    const rawAcc = m[2].replace(/♭/g, 'b').replace(/♯/g, '#').replace(/♮/g, '');
    let acc = 0;
    for (const ch of rawAcc) acc += ch === '#' ? 1 : ch === 'b' ? -1 : 0;
    const oct = parseInt(m[3], 10);
    const basePc = LETTER_PC[letter.toLowerCase()];
    const midi = 12 * (oct + 1) + basePc + acc;
    const pc = ((basePc + acc) % 12 + 12) % 12;
    const step = oct * 7 + LETTERS.indexOf(letter.toLowerCase());
    return { letter, acc, accStr: rawAcc, oct, midi, pc, step };
  }

  function keyPc(key) {
    const clean = String(key || 'C').replace(/♭/g, 'b').replace(/♯/g, '#').replace(/m$/i, '');
    const acc = clean.slice(1) === 'b' ? -1 : clean.slice(1) === '#' ? 1 : 0;
    return ((LETTER_PC[clean[0].toLowerCase()] ?? 0) + acc + 12) % 12;
  }

  function keyName(pc, mode) {
    const list = KEY_NAMES[mode] || KEY_NAMES.major;
    return list[((pc % 12) + 12) % 12];
  }

  function spellDegree(key, mode, d, clef) {
    const tonicLetter = key[0].toLowerCase();
    const acc = key.slice(1) === 'b' ? -1 : key.slice(1) === '#' ? 1 : 0;
    const tonicPc = (LETTER_PC[tonicLetter] + acc + 12) % 12;
    const Lt = LETTERS.indexOf(tonicLetter);
    const baseOct = clef === 'bass' ? (Lt <= 2 ? 3 : 2) : (Lt <= 4 ? 4 : 3);
    const deg = ((d % 7) + 7) % 7;
    const li = Lt + d;
    const letter = LETTERS[((li % 7) + 7) % 7];
    const oct = baseOct + Math.floor(li / 7);
    const pcTarget = (tonicPc + (STEPS[mode] || STEPS.major)[deg]) % 12;
    let diff = (pcTarget - LETTER_PC[letter] + 12) % 12;
    if (diff > 6) diff -= 12;
    const accStr = diff === 1 ? '#' : diff === 2 ? '##' : diff === -1 ? 'b' : diff === -2 ? 'bb' : '';
    const midi = 12 * (oct + 1) + LETTER_PC[letter] + diff;
    return { note: letter.toUpperCase() + accStr + oct, midi };
  }

  function midiToName(midi, preferFlats) {
    const m = Math.round(midi);
    const pc = ((m % 12) + 12) % 12;
    const oct = Math.floor(m / 12) - 1;
    return (preferFlats ? FLAT_NAMES : SHARP_NAMES)[pc] + oct;
  }

  function keySigFor(written, sc) {
    const meta = SCALE_META[sc] || SCALE_META.major;
    if (meta.sigMode === 'C') return 'C';
    if (meta.sigMode === 'tonic') return KEY_SIG_SPELLING[written] ? written : normalizeVexKeySig(written);
    if (meta.sigMode === 'relMinor') return REL_MAJOR_FOR_MINOR[written] || 'C';
    if (meta.sigMode === 'modal') {
      const sp = spellDegree(written, sc, meta.parentDeg, 'treble');
      const parsed = parseNoteStep(sp.note);
      const raw = parsed ? (parsed.letter + parsed.accStr) : 'C';
      return KEY_SIG_SPELLING[raw] ? raw : normalizeVexKeySig(raw);
    }
    return 'C';
  }

  function writtenKeyFor(instId, concertKey, mode = 'major') {
    const ins = BY_ID[instId];
    if (!ins) throw new Error('Unknown instrument: ' + instId);
    const sc = SCALE_BY_ID[mode] ? mode : 'major';
    const meta = SCALE_META[sc];
    const concert = keyName(keyPc(concertKey), meta.keyTable);
    const written = keyName(keyPc(concertKey) - ins.t, meta.keyTable);
    const base = spellDegree(written, 'major', 0, ins.clef).midi;
    let bestShift = 0, bestCost = Infinity;
    for (let k = -2; k <= 2; k++) {
      const tonic = base + 12 * k;
      const cost = 3 * Math.max(0, ins.lo - tonic)
        + 3 * Math.max(0, tonic + 12 - ins.hi)
        + 0.5 * Math.max(0, ins.lo - (tonic - 5));
      if (cost < bestCost) { bestCost = cost; bestShift = k; }
    }
    const keySig = keySigFor(written, sc);
    return { concert, written, octShift: bestShift, keySig };
  }

  // ==================== FINGERING CHARTS ====================
  const e = (keys, alts = [], tend = '', cue = '') => ({
    keys: keys.slice(),
    alts: alts.map(a => ({ label: a.label, keys: a.keys.slice(), when: a.when })),
    tend,
    cue,
    label: keys.length ? keys.join(' ') : 'Open',
  });
  const alt = (label, keys, when) => ({ label, keys, when });

  const FLUTE = {
    60: e(['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'RC#', 'RC'], [], 'Often flat — roll out slightly or use firm air'),
    61: e(['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'RC#'], [], 'Often sharp — keep embouchure relaxed'),
    62: e(['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3'], [], 'Keep RH pinky OFF Eb key'),
    63: e(['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'REb']),
    64: e(['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'REb']),
    65: e(['T', 'L1', 'L2', 'L3', 'R1', 'REb']),
    66: e(['T', 'L1', 'L2', 'L3', 'R3', 'REb'], [alt('Middle F# (R2)', ['T', 'L1', 'L2', 'L3', 'R2', 'REb'], 'Smooth F#–E or trill; slightly flat/stuffy')]),
    67: e(['T', 'L1', 'L2', 'L3', 'REb']),
    68: e(['T', 'L1', 'L2', 'L3', 'LG#', 'REb']),
    69: e(['T', 'L1', 'L2', 'REb']),
    70: e(['T', 'L1', 'R1', 'REb'], [
      alt('Thumb Bb', ['TBb', 'L1', 'REb'], 'Best in flat keys when no B♮ appears'),
      alt('Bb Lever', ['T', 'L1', 'BbLev', 'REb'], 'Side Bb lever for Bb–B♮ chromatic or trills'),
    ]),
    71: e(['T', 'L1', 'REb']),
    72: e(['L1', 'REb'], [], 'No left thumb! Balance flute cleanly', 'No thumb'),
    73: e(['REb'], [], 'Tends sharp — direct air slightly down, keep RH pinky on Eb'),
    74: e(['T', 'L2', 'L3', 'R1', 'R2', 'R3'], [], 'Keep L1 and RH Eb pinky OFF!', 'No L1 / No Eb'),
    75: e(['T', 'L2', 'L3', 'R1', 'R2', 'R3', 'REb'], [], 'No L1; add RH Eb pinky'),
    76: e(['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'REb']),
    77: e(['T', 'L1', 'L2', 'L3', 'R1', 'REb']),
    78: e(['T', 'L1', 'L2', 'L3', 'R3', 'REb'], [alt('Middle F# (R2)', ['T', 'L1', 'L2', 'L3', 'R2', 'REb'], 'For fast F#–E; standard R3 has clearer tone')]),
    79: e(['T', 'L1', 'L2', 'L3', 'REb']),
    80: e(['T', 'L1', 'L2', 'L3', 'LG#', 'REb']),
    81: e(['T', 'L1', 'L2', 'REb']),
    82: e(['T', 'L1', 'R1', 'REb'], [
      alt('Thumb Bb', ['TBb', 'L1', 'REb'], 'Best in flat keys when no B♮ appears'),
      alt('Bb Lever', ['T', 'L1', 'BbLev', 'REb'], 'Side Bb lever for Bb–B♮ chromatic or trills'),
    ]),
    83: e(['T', 'L1', 'REb']),
    84: e(['L1', 'REb'], [], 'Same fingering as C5 — faster, focused air; no thumb'),
    85: e(['REb'], [alt('Flatter C#6', ['R1', 'R2', 'R3'], 'Helps tame sharp C#6 / Db6')], 'Often sharp — aim air lower'),
    86: e(['T', 'L2', 'L3', 'REb'], [], '3rd octave D: no L1; RH pinky on Eb'),
    87: e(['T', 'L1', 'L2', 'L3', 'LG#', 'R1', 'R2', 'R3', 'REb'], [], '3rd octave Eb: all fingers down + G# + Eb'),
    88: e(['T', 'L1', 'L2', 'R1', 'R2', 'REb'], [], '3rd octave E: split E or firm fast air'),
    89: e(['T', 'L1', 'L3', 'R1', 'REb'], [], '3rd octave F: no L2'),
    90: e(['T', 'L1', 'L3', 'R3', 'REb'], [alt('High F# (R2)', ['T', 'L1', 'L3', 'R2', 'REb'], 'Smoother for fast passages; R3 has clearer pitch')], '3rd octave F#'),
    91: e(['L1', 'L2', 'L3', 'REb'], [], '3rd octave G: no left thumb'),
    92: e(['L2', 'L3', 'LG#', 'REb'], [], '3rd octave Ab/G#: no thumb, no L1'),
    93: e(['T', 'L2', 'R1', 'REb'], [], '3rd octave A'),
    94: e(['T', 'R1', 'Tr1'], [], '3rd octave Bb: 1st trill key'),
    95: e(['T', 'L1', 'L3', 'Tr2'], [], '3rd octave B: 2nd trill key'),
    96: e(['L1', 'L2', 'L3', 'LG#', 'R1'], [alt('With Gizmo', ['L1', 'L2', 'L3', 'LG#', 'R1', 'Giz'], 'B-foot Gizmo key stabilizes high C7')], 'High C7 — no thumb'),
  };

  const OBOE = {
    58: e(['L1', 'L2', 'L3', 'LBb', 'R1', 'R2', 'R3', 'RC'], [], 'Low Bb — firm support, open throat'),
    59: e(['L1', 'L2', 'L3', 'LB', 'R1', 'R2', 'R3', 'RC']),
    60: e(['L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'RC']),
    61: e(['L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'RC#']),
    62: e(['L1', 'L2', 'L3', 'R1', 'R2', 'R3']),
    63: e(['L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'REb'], [alt('Left Eb', ['L1', 'L2', 'L3', 'LEb', 'R1', 'R2', 'R3'], 'Use Left Eb before/after C, C#, or D')]),
    64: e(['L1', 'L2', 'L3', 'R1', 'R2']),
    65: e(['L1', 'L2', 'L3', 'R1', 'R2', 'RF'], [
      alt('Left F', ['L1', 'L2', 'L3', 'LF', 'R1', 'R2'], 'Use Left F before/after D, Eb, or C'),
      alt('Forked F', ['L1', 'L2', 'L3', 'R1', 'R3', 'REb'], 'Use around D/C when instrument lacks Left F'),
    ]),
    66: e(['L1', 'L2', 'L3', 'R1']),
    67: e(['L1', 'L2', 'L3']),
    68: e(['L1', 'L2', 'L3', 'LG#']),
    69: e(['L1', 'L2']),
    70: e(['L1', 'L2', 'R1']),
    71: e(['L1']),
    72: e(['L1', 'R1'], [], 'Standard 1+1 C5'),
    73: e(['L1h', 'L2', 'L3', 'R1', 'R2', 'R3', 'RC#'], [alt('Open C#5', ['R1'], 'Quick alternate in fast passages')], 'Half-hole L1', 'Half-hole L1h'),
    74: e(['L1h', 'L2', 'L3', 'R1', 'R2', 'R3'], [], 'Half-hole L1 — roll index down slightly', 'Half-hole L1h'),
    75: e(['L1h', 'L2', 'L3', 'R1', 'R2', 'R3', 'REb'], [alt('Left Eb', ['L1h', 'L2', 'L3', 'LEb', 'R1', 'R2', 'R3'], 'Use Left Eb around C, C#, or D')], 'Half-hole L1', 'Half-hole L1h'),
    76: e(['I', 'L1', 'L2', 'L3', 'R1', 'R2'], [], 'First octave key I'),
    77: e(['I', 'L1', 'L2', 'L3', 'R1', 'R2', 'RF'], [
      alt('Left F', ['I', 'L1', 'L2', 'L3', 'LF', 'R1', 'R2'], 'Use Left F before/after D5 or Eb5'),
      alt('Forked F', ['I', 'L1', 'L2', 'L3', 'R1', 'R3', 'REb'], 'Use around D5/C#5 if no Left F'),
    ]),
    78: e(['I', 'L1', 'L2', 'L3', 'R1']),
    79: e(['I', 'L1', 'L2', 'L3']),
    80: e(['I', 'L1', 'L2', 'L3', 'LG#']),
    81: e(['II', 'L1', 'L2'], [], 'Second octave key II starts at A5'),
    82: e(['II', 'L1', 'L2', 'R1']),
    83: e(['II', 'L1']),
    84: e(['II', 'L1', 'R1']),
    85: e(['L2', 'L3', 'R1', 'RC'], [alt('Side-octave C#6', ['II', 'R1'], 'Alternate high C#6')], 'High C#6 / Db6'),
    86: e(['L1h', 'L2', 'L3', 'RC'], [alt('With R2', ['L1h', 'L2', 'L3', 'R2', 'RC'], 'WFG Basic alternate with good intonation')], 'High D6 — half-hole L1', 'Half-hole L1h'),
    87: e(['L1h', 'L2', 'L3', 'LB', 'R2', 'R3'], [alt('With RH Eb', ['L1h', 'L2', 'L3', 'R2', 'R3', 'REb'], 'Use in combination with Eb5 or D6')], 'High Eb6 / D#6', 'Half-hole L1h'),
    88: e(['I', 'L1h', 'L2', 'L3', 'LG#', 'R2', 'R3', 'REb'], [alt('Left G#+Eb', ['I', 'L1h', 'L2', 'L3', 'LG#', 'LEb', 'R2', 'R3'], 'WFG Basic alternate using Left Eb')], 'High E6', 'Half-hole L1h'),
    89: e(['I', 'L1h', 'L2', 'LG#', 'R2', 'R3', 'REb'], [alt('Left G#+Eb', ['I', 'L1h', 'L2', 'LG#', 'LEb', 'R2', 'R3'], 'WFG Basic alternate using Left Eb')], 'High F6', 'Half-hole L1h'),
  };

  function buildClarinetChart(isBass) {
    const c = {
      // Left pinky E/B closes the right F/C pad via linkage, so the left-pinky primary shows RF down too; the Right E/B pinky key does not need RF pressed.
      52: e(['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'LE', 'RF'], [alt('Right E pinky', ['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'RE'], 'Alternate when coming from F# or G#')]),
      53: e(['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'RF'], [alt('Left F pinky', ['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'LF'], 'Use Left F before/after E3 or G#3')]),
      54: e(['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'RFs'], [alt('Left F# pinky', ['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'LFs'], 'Use Left F# before/after E3 or F3')]),
      55: e(['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3']),
      56: e(['T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'RAb']),
      57: e(['T', 'L1', 'L2', 'L3', 'R1', 'R2']),
      58: e(['T', 'L1', 'L2', 'L3', 'R1']),
      59: e(['T', 'L1', 'L2', 'L3', 'R2'], [alt('Chromatic B3 (Sliver)', ['T', 'L1', 'L2', 'L3', 'R1', 'RSliv'], 'RH sliver key — smooth Bb–B–C')]),
      60: e(['T', 'L1', 'L2', 'L3']),
      61: e(['T', 'L1', 'L2', 'L3', 'LCs']),
      62: e(['T', 'L1', 'L2']),
      63: e(['T', 'L1', 'L2', 'S4'], [
        alt('LH Sliver Eb4', ['T', 'L1', 'L2', 'Sliv'], 'Chromatic & trill with D4'),
        alt('1+1 Eb4', ['T', 'L1', 'R1'], 'Use with RH 4 passages; tends sharp'),
      ]),
      64: e(['T', 'L1']),
      65: e(['T']),
      66: e(['L1'], [alt('Chromatic F#4', ['T', 'S3', 'S4'], 'T + bottom two side keys: smooth F–F#–G')], 'No thumb on primary F#4'),
      67: e([], [], 'Open G4 — keep fingers close to tone holes'),
      68: e(['Gs'], [], 'Side Ab/G# key with LH index knuckle'),
      69: e(['A'], [], 'Throat A — keep RH down only if tuning stability needed'),
      70: e(['Reg', 'A'], [
        alt('Side Bb4 (A+S2)', ['A', 'S2'], 'Clearer tone and trill with A4'),
        alt('Resonance Bb4', ['Reg', 'A', 'L3', 'R1', 'R3', 'RF'], 'Fuller tone in sustained passages'),
      ], 'Tends airy — consider A+S2 or resonance fingering', 'Break note'),
    };
    // Clarion register = chalumeau (E3..F#4 -> 52..66) + Register key (+19 semitones = B4..C#6)
    const clarionExtras = {
      71: { alts: [alt('Right B pinky', ['Reg', 'T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'RE'], 'Use Right B pinky before/after C#5 or Eb5')], cue: 'Cross the break!' },
      72: { alts: [alt('Left C pinky', ['Reg', 'T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'LF'], 'Use Left C pinky before/after B4 or Eb5')] },
      73: { alts: [alt('Left C# pinky', ['Reg', 'T', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'LFs'], 'Use Left C# pinky before/after B4 or C5')] },
      78: { alts: [alt('Chromatic F#5 (Sliver)', ['Reg', 'T', 'L1', 'L2', 'L3', 'R1', 'RSliv'], 'RH sliver key — smooth F5–F#5–G5')] },
      82: { alts: [
        alt('LH Sliver Bb5', ['Reg', 'T', 'L1', 'L2', 'Sliv'], 'Chromatic & trill with A5'),
        alt('1+1 Bb5', ['Reg', 'T', 'L1', 'R1'], 'Use with RH 4 passages; tends sharp'),
      ] },
    };
    for (let m = 52; m <= 65; m++) {
      const base = c[m];
      const extra = clarionExtras[m + 19] || {};
      c[m + 19] = e(['Reg', ...base.keys], extra.alts || [], base.tend, extra.cue || '');
    }
    // Altissimo C#6..G6 (WFG cl_bas_3.html for soprano; basscl_alt_2.html with half-hole L1h for bass clarinet)
    if (isBass) {
      c[85] = e(['Reg', 'T', 'L1h', 'L2', 'L3', 'R1', 'R2'],
        [alt('With RAb', ['Reg', 'T', 'L1h', 'L2', 'L3', 'R1', 'R2', 'RAb'], 'Alternate altissimo C#6')],
        'Half-hole L1 on Bass Clarinet altissimo', 'Half-hole L1h');
      c[86] = e(['Reg', 'T', 'L1h', 'L2', 'L3', 'R1', 'RAb'], [], 'Half-hole L1 on Bass Clarinet altissimo', 'Half-hole L1h');
      c[87] = e(['Reg', 'T', 'L1h', 'L2', 'L3', 'R1', 'RSliv', 'RAb'],
        [alt('Alt Eb6 (R2)', ['Reg', 'T', 'L1h', 'L2', 'L3', 'R2', 'RAb'], 'Alternate altissimo Eb6')],
        'Half-hole L1 on Bass Clarinet altissimo', 'Half-hole L1h');
      c[88] = e(['Reg', 'T', 'L1h', 'L2', 'L3', 'RAb'], [], 'Half-hole L1 on Bass Clarinet altissimo', 'Half-hole L1h');
      c[89] = e(['Reg', 'T', 'L1h', 'L2', 'L3', 'LCs', 'RAb'],
        [alt('Long F6', ['Reg', 'T', 'L1', 'L2', 'L3', 'LCs', 'R1', 'R2', 'R3'], 'Use for slurs from lower registers and pp')],
        'Altissimo F6 — half-hole L1', 'Half-hole L1h');
      c[90] = e(['Reg', 'T', 'L1h', 'L2', 'RSliv', 'RAb'],
        [alt('Long F#6', ['Reg', 'T', 'L1', 'L2', 'R1', 'R2', 'R3', 'RAb'], 'More stable for slurs, pp, and ff')],
        'Altissimo F#6 / Gb6 — half-hole L1', 'Half-hole L1h');
      c[91] = e(['Reg', 'T', 'L1h', 'L2', 'R1', 'R2', 'RAb'], [], 'Altissimo G6 — half-hole L1', 'Half-hole L1h');
    } else {
      c[85] = e(['Reg', 'T', 'L2', 'L3', 'R1', 'R2'],
        [alt('Trill C#6', ['Reg', 'T', 'S3', 'S4'], 'Quick trill / chromatic from C6')],
        'Altissimo C#6 / Db6');
      c[86] = e(['Reg', 'T', 'L2', 'L3', 'R1', 'RAb'], [], 'Altissimo D6');
      c[87] = e(['Reg', 'T', 'L2', 'L3', 'R1', 'RSliv', 'RAb'], [
        alt('Alt Eb6 (R3)', ['Reg', 'T', 'L2', 'L3', 'R3', 'RAb'], 'Use with lower clarion notes'),
        alt('Alt Eb6 (R2)', ['Reg', 'T', 'L2', 'L3', 'R2', 'RAb'], 'Facility / trill with C#6; tends flat'),
      ], 'Altissimo Eb6 / D#6');
      c[88] = e(['Reg', 'T', 'L2', 'L3', 'RAb'], [], 'Altissimo E6');
      c[89] = e(['Reg', 'T', 'L2', 'L3', 'LCs', 'RAb'],
        [alt('Long F6', ['Reg', 'T', 'L1', 'L2', 'L3', 'LCs', 'R1', 'R2', 'R3'], 'Use for slurs from lower registers and pp')],
        'Altissimo F6');
      c[90] = e(['Reg', 'T', 'L2', 'RAb'], [
        alt('Side F#6', ['Reg', 'T', 'L1', 'L2', 'S4', 'RAb'], 'Accurate pitch; speaks easily at all dynamics'),
        alt('Long F#6', ['Reg', 'T', 'L1', 'L2', 'R1', 'R2', 'R3', 'RAb'], 'More stable for slurs, pp, and ff'),
      ], 'Altissimo F#6 / Gb6');
      c[91] = e(['Reg', 'T', 'L2', 'R1', 'R2', 'RAb'],
        [alt('Slur G6', ['Reg', 'T', 'L1', 'R1', 'R2', 'RAb'], 'Use for slurs from clarion notes')],
        'Altissimo G6');
    }
    return c;
  }

  const CLARINET = buildClarinetChart(false);
  const BASSCLAR = buildClarinetChart(true);

  const BASSOON = {
    34: e(['LBb', 'LB', 'LC', 'LD', 'L1', 'L2', 'L3', 'RE', 'R1', 'R2', 'R3', 'RF'], [], 'Lowest note on bassoon — warm, open air'),
    35: e(['LB', 'LC', 'LD', 'L1', 'L2', 'L3', 'RE', 'R1', 'R2', 'R3', 'RF']),
    36: e(['LC', 'LD', 'L1', 'L2', 'L3', 'RE', 'R1', 'R2', 'R3', 'RF']),
    37: e(['LC', 'LD', 'L1', 'L2', 'L3', 'CsTr', 'RE', 'R1', 'R2', 'R3', 'RF']),
    38: e(['LD', 'L1', 'L2', 'L3', 'RE', 'R1', 'R2', 'R3', 'RF']),
    39: e(['LD', 'L1', 'L2', 'L3', 'LEb', 'RE', 'R1', 'R2', 'R3', 'RF']),
    40: e(['W', 'L1', 'L2', 'L3', 'RE', 'R1', 'R2', 'R3', 'RF']),
    41: e(['W', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'RF']),
    42: e(['W', 'L1', 'L2', 'L3', 'TFs', 'R1', 'R2', 'R3', 'RF'], [alt('Pinky F#', ['W', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'RF', 'RF#'], 'Use with right-thumb passages')]),
    43: e(['W', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3']),
    44: e(['W', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'RAb'], [alt('Thumb Ab', ['W', 'L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'TAb'], 'Use next to F or F# (pinky stays free)')]),
    45: e(['W', 'L1', 'L2', 'L3', 'R1', 'R2']),
    46: e(['W', 'L1', 'L2', 'L3', 'RBb', 'R1', 'R2']),
    47: e(['W', 'L1', 'L2', 'L3', 'R1']),
    48: e(['W', 'L1', 'L2', 'L3']),
    49: e(['LD', 'LCs', 'W', 'L1', 'L2', 'L3']),
    50: e(['W', 'L1', 'L2']),
    51: e(['W', 'L1', 'L3'], [
      alt('Resonant Eb3', ['W', 'L1', 'L3', 'RBb', 'R2'], 'WFG Basic alternate — great for pp & pitch'),
      alt('D–Eb Trill', ['LCs', 'W', 'L1', 'L2'], 'Trill fingering with D3'),
    ]),
    52: e(['W', 'L1']),
    53: e(['W'], [], 'Open F3 — whisper key only'),
    54: e(['W', 'L1h', 'L2', 'L3', 'TFs', 'R1', 'R2', 'R3', 'RF'], [
      alt('Pinky F#', ['W', 'L1h', 'L2', 'L3', 'R1', 'R2', 'R3', 'RF', 'RF#'], 'Use with right-thumb passages'),
      alt('No-whisper F#3', ['L1h', 'L2', 'L3', 'TFs', 'R1', 'R2', 'R3'], 'Alternate without whisper key'),
    ], 'Half-hole L1 (mostly open) + whisper key', 'Half-hole L1h'),
    55: e(['W', 'L1h', 'L2', 'L3', 'LEb', 'R1', 'R2', 'R3'], [], 'Half-hole L1 (half open) + whisper key + Eb resonance', 'Half-hole L1h'),
    56: e(['W', 'L1h', 'L2', 'L3', 'R1', 'R2', 'R3', 'RAb'], [alt('Thumb Ab', ['W', 'L1h', 'L2', 'L3', 'TAb', 'R1', 'R2', 'R3'], 'Use next to F or F#')], 'Half-hole L1 (mostly closed) + whisper key', 'Half-hole L1h'),
    57: e(['a', 'L1', 'L2', 'L3', 'R1', 'R2'], [], 'Flick/touch the A flick key to speak cleanly', 'A flick'),
    58: e(['a', 'L1', 'L2', 'L3', 'RBb', 'R1', 'R2'], [alt('C-flick Bb3', ['b', 'L1', 'L2', 'L3', 'RBb', 'R1', 'R2'], 'Alternative flick key for slurs')], 'Flick the A or C flick key on attack', 'A flick'),
    59: e(['b', 'L1', 'L2', 'L3', 'R1'], [], 'Flick the C flick key on attack', 'C flick'),
    60: e(['b', 'L1', 'L2', 'L3'], [], 'Flick the C flick key on attack', 'C flick'),
    61: e(['LD', 'LCs', 'L1', 'L2', 'L3'], [alt('Slur C#4', ['LCs', 'L1', 'L2', 'L3', 'R2', 'R3', 'RF'], 'For slurs into C#4')]),
    62: e(['d', 'L1', 'L2'], [], 'Flick the D flick key on attack', 'D flick'),
    63: e(['L1', 'L2', 'R1', 'R2', 'R3'], [alt('Slur Eb4', ['L1', 'L2', 'R1', 'R3'], 'Great for slurs from Ab4')]),
    64: e(['L1', 'L3', 'LEb', 'R1', 'R2', 'R3'], [alt('Short E4', ['L1'], 'Simple alternate E4')]),
    65: e(['L1', 'L3', 'LEb', 'R1', 'R2'], [alt('Without Eb', ['L1', 'L3', 'R1', 'R2'], 'Alternate without LH Eb resonance')]),
    66: e(['L2', 'L3', 'LEb', 'RBb', 'R1', 'R2'], [alt('With Low F key', ['L2', 'L3', 'LEb', 'R1', 'R2', 'RF'], 'WFG Basic alternate with RH pinky F')]),
    67: e(['W', 'L1h', 'L2', 'L3', 'LEb', 'R1', 'RF'], [], 'Half-hole L1 + whisper key + Eb resonance', 'Half-hole L1h'),
    68: e(['W', 'L1h', 'L2', 'L3', 'LEb', 'R3'], [], 'Half-hole L1 + whisper key + Eb resonance', 'Half-hole L1h'),
    69: e(['a', 'LCs', 'L1', 'L2', 'L3', 'LEb', 'R3']),
    70: e(['a', 'LCs', 'L1', 'L2', 'L3', 'LEb', 'R1', 'R2', 'RF']),
  };

  function buildSaxChart() {
    const s = {
      58: e(['L1', 'L2', 'L3', 'LBb', 'R1', 'R2', 'R3', 'RC'], [], 'Warm air support — avoid biting'),
      59: e(['L1', 'L2', 'L3', 'LB', 'R1', 'R2', 'R3', 'RC']),
      60: e(['L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'RC']),
      61: e(['L1', 'L2', 'L3', 'LCs', 'R1', 'R2', 'R3', 'RC']),
      62: e(['L1', 'L2', 'L3', 'R1', 'R2', 'R3'], [], 'Often slightly flat in low register; D5 tends sharp'),
      63: e(['L1', 'L2', 'L3', 'R1', 'R2', 'R3', 'REb']),
      64: e(['L1', 'L2', 'L3', 'R1', 'R2']),
      65: e(['L1', 'L2', 'L3', 'R1']),
      66: e(['L1', 'L2', 'L3', 'R2'], [alt('Alternate F# (TF)', ['L1', 'L2', 'L3', 'R1', 'TF'], 'Smooth chromatic F–F#–G & trills')]),
      67: e(['L1', 'L2', 'L3']),
      68: e(['L1', 'L2', 'L3', 'Gs']),
      69: e(['L1', 'L2']),
      70: e(['L1', 'L2', 'SBb'], [
        alt('Bis Bb', ['L1', 'Bis'], 'Best in flat passages without B♮'),
        alt('1 + 1 Bb', ['L1', 'R1'], 'Helpful when moving directly between F/F# and Bb'),
      ]),
      71: e(['L1']),
      72: e(['L2'], [alt('Side C (SC)', ['L1', 'SC'], 'Best for B–C–B trills and chromatic passages')]),
      73: e([], [], 'Open C#5 — often flat; voice up or add Oct+L3 for pitch'),
    };
    // 2nd octave D5..C#6 (62..73 + Oct -> 74..85)
    for (let m = 62; m <= 73; m++) {
      const base = s[m];
      s[m + 12] = e(
        ['Oct', ...base.keys],
        base.alts.map(a => alt(a.label, ['Oct', ...a.keys], a.when)),
        m === 62 ? 'D5 often runs sharp — relax voicing' : base.tend
      );
    }
    // Palm & upper stack D6..F#6
    s[86] = e(['Oct', 'PD'], [], 'Left palm D key');
    s[87] = e(['Oct', 'PD', 'PEb'], [], 'Left palm D + Eb keys');
    s[88] = e(['Oct', 'PD', 'PEb', 'SE'], [alt('Front F E6', ['Oct', 'FF', 'L2', 'L3'], 'Use with C6/C#6; less stable')], 'Left palm D + Eb + RH side high E');
    s[89] = e(['Oct', 'PD', 'PEb', 'PF', 'SE'], [alt('Front F F6', ['Oct', 'FF', 'L2'], 'Use with C6; less stable')], 'All 3 left palm keys + RH side high E');
    s[90] = e(['Oct', 'PD', 'PEb', 'PF', 'SE', 'PF#'], [alt('Front F F#6', ['Oct', 'FF', 'L2', 'SBb'], 'For saxophones without a High F# key')], 'All palm keys + side E + high F# key');
    return s;
  }
  const SAX = buildSaxChart();

  const TRUMPET = {
    54: e(['1', '2', '3'], [], 'Very sharp — kick 3rd slide way out', '3rd slide out!'),
    55: e(['1', '3'], [], 'Sharp — kick 3rd valve slide out', '3rd slide out'),
    56: e(['2', '3']),
    57: e(['1', '2'], [alt('3rd valve', ['3'], 'Slightly flatter — smooth for A–Ab or trills')]),
    58: e(['1']),
    59: e(['2']),
    60: e([]),
    61: e(['1', '2', '3'], [], 'Very sharp — kick 3rd slide out', '3rd slide out!'),
    62: e(['1', '3'], [], 'Sharp — kick 3rd valve slide out', '3rd slide out'),
    63: e(['2', '3']),
    64: e(['1', '2'], [alt('3rd valve', ['3'], 'Useful for E–Eb or trills')]),
    65: e(['1']),
    66: e(['2']),
    67: e([]),
    68: e(['2', '3']),
    69: e(['1', '2'], [alt('3rd valve', ['3'], 'Alternate A4 if 1-2 is sharp')]),
    70: e(['1']),
    71: e(['2']),
    72: e([]),
    73: e(['1', '2'], [alt('3rd valve', ['3'], 'Alternate C#5')]),
    74: e(['1'], [alt('1-3', ['1', '3'], 'Use if D5 runs sharp on your trumpet')], '5th partial — sometimes slightly flat on 1'),
    75: e(['2'], [alt('2-3', ['2', '3'], 'Alternate Eb5 for pitch')]),
    76: e([], [alt('1-2', ['1', '2'], 'Use 1-2 if open E5 runs flat')]),
    77: e(['1']),
    78: e(['2']),
    79: e([], [alt('1-3', ['1', '3'], 'Alternate G5')]),
    80: e(['2', '3']),
    81: e(['1', '2'], [alt('3rd valve', ['3'], 'Alternate A5')]),
    82: e(['1']),
    83: e(['2']),
    84: e([]),
  };

  // French Horn: Single F & Double Horn Bb Trigger (T). Open F-side is ALWAYS [] (never '0').
  const HORN = {
    48: e([], [], 'Low F-horn C3'),
    49: e(['1', '2', '3']),
    50: e(['1', '3']),
    51: e(['2', '3']),
    52: e(['1', '2']),
    53: e(['1'], [alt('Bb trigger', ['T'], '2nd partial on Bb side — big resonant F3')]),
    54: e(['2'], [alt('Bb trigger', ['T', '1', '2', '3'], 'Alternate F#3 on Bb side')]),
    55: e([], [alt('Bb trigger', ['T', '1', '3'], 'Alternate G3 on Bb side')]),
    56: e(['2', '3'], [alt('Bb trigger', ['T', '2', '3'], 'Alternate Ab3 on Bb side')]),
    57: e(['1', '2'], [alt('Bb trigger', ['T', '1', '2'], 'Alternate A3 on Bb side')]),
    58: e(['1'], [alt('Bb trigger', ['T', '1'], 'Alternate Bb3 on Bb side')]),
    59: e(['2'], [alt('Bb trigger', ['T', '2'], 'Alternate B3 on Bb side')]),
    60: e([], [alt('Bb trigger (T+1-3)', ['T', '1', '3'], 'Double-horn Bb-side C4 (or T open)')]),
    61: e(['1', '2'], [alt('Bb trigger (T+2-3)', ['T', '2', '3'], 'Double-horn Bb-side C#4')]),
    62: e(['1'], [alt('Bb trigger (T+1-2)', ['T', '1', '2'], 'Double-horn Bb-side D4')]),
    63: e(['2'], [alt('Bb trigger (T+1)', ['T', '1'], 'Double-horn Bb-side Eb4')]),
    64: e([], [alt('Bb trigger (T+2)', ['T', '2'], 'Double-horn Bb-side E4')]),
    65: e(['1'], [alt('Bb trigger (T)', ['T'], 'Double-horn Bb-side F4 — clean stability')]),
    66: e(['2'], [alt('Bb trigger (T+1-2)', ['T', '1', '2'], 'Check horn tuning between F and Bb sides')]),
    67: e([], [alt('Bb trigger (T+1)', ['T', '1'], 'Double-horn Bb-side G4')]),
    68: e(['T', '2'], [alt('F-side (2-3)', ['2', '3'], 'Single F horn fingering')], 'Bb-side primary above G4'),
    69: e(['T'], [alt('F-side (1-2)', ['1', '2'], 'Single F horn fingering')], '5th partial Bb-side — naturally steady'),
    70: e(['T', '1'], [alt('F-side (1)', ['1'], 'Single F horn fingering')]),
    71: e(['T', '2'], [alt('F-side (2)', ['2'], 'Single F horn fingering')]),
    72: e(['T'], [alt('F-side Open', [], 'Single F horn open C5')]),
    73: e(['T', '2', '3'], [alt('F-side (1-2)', ['1', '2'], 'Single F horn fingering')]),
    74: e(['T', '1', '2'], [alt('F-side (1)', ['1'], 'Single F horn fingering')]),
    75: e(['T', '1'], [alt('F-side (2)', ['2'], 'Single F horn fingering')]),
    76: e(['T', '2'], [alt('F-side Open', [], 'Single F horn open E5')]),
    77: e(['T'], [alt('F-side (1)', ['1'], 'Single F horn fingering')]),
    78: e(['T', '2'], [alt('F-side (2)', ['2'], 'Single F horn fingering')]),
    79: e(['T'], [alt('F-side Open', [], 'Single F horn open G5')]),
    80: e(['T', '2'], [alt('F-side (2-3)', ['2', '3'], 'Single F horn fingering')]),
    81: e(['T'], [alt('F-side (1-2)', ['1', '2'], 'Single F horn fingering')]),
    82: e(['T', '1'], [alt('F-side (1)', ['1'], 'Single F horn fingering')]),
    83: e(['T', '2'], [alt('F-side (2)', ['2'], 'Single F horn fingering')]),
    84: e(['T'], [alt('F-side Open', [], 'Single F horn open C6')]),
  };

  const TROMBONE = {
    40: e(['pos7'], [alt('F-Trigger 2nd (T+2)', ['T', 'pos2'], 'Much shorter reach than 7th; slightly flat 2nd')]),
    41: e(['pos6'], [alt('F-Trigger 1st (T+1)', ['T', 'pos1'], 'F-attachment 1st position — fast & secure')]),
    42: e(['pos5']),
    43: e(['pos4'], [], '4th pos — slide brace just past bell rim', 'Bell rim (3-4)'),
    44: e(['pos3'], [], '3rd pos — slide brace just before bell rim', 'Bell rim (3-4)'),
    45: e(['pos2']),
    46: e(['pos1']),
    47: e(['pos7'], [alt('F-Trigger 2nd (T+2)', ['T', 'pos2'], 'F-attachment flat 2nd — avoids 7th reach')]),
    48: e(['pos6'], [alt('F-Trigger 1st (T+1)', ['T', 'pos1'], 'F-attachment 1st — great for fast C3–D3')]),
    49: e(['pos5']),
    50: e(['pos4'], [], '4th pos — just past bell rim', 'Bell rim (3-4)'),
    51: e(['pos3'], [], '3rd pos — just before bell rim', 'Bell rim (3-4)'),
    52: e(['pos2']),
    53: e(['pos1'], [alt('6th position', ['pos6'], 'Alternate F3 in 6th for legato')]),
    54: e(['pos5']),
    55: e(['pos4'], [alt('F-Trigger 3rd (T+3)', ['T', 'pos3'], 'F-attachment flat 3rd — avoids 4th–1st jump')], 'Bell rim landmark (3-4)', 'Bell rim (3-4)'),
    56: e(['pos3'], [alt('7th position', ['pos7'], 'Alternate Ab3')]),
    57: e(['pos2'], [alt('6th position', ['pos6'], 'Alternate A3')]),
    58: e(['pos1'], [alt('5th position', ['pos5'], 'Alternate Bb3')]),
    59: e(['pos4'], [alt('7th position', ['pos7'], '6th partial alternate')], '5th partial — bring 4th slightly in'),
    60: e(['pos3'], [alt('6th position', ['pos6'], '6th partial alternate')], '5th partial — naturally flat; bring 3rd slightly in', '5th partial'),
    61: e(['pos2'], [alt('5th position', ['pos5'], '6th partial alternate')], '5th partial — bring 2nd slightly in'),
    62: e(['pos1'], [alt('4th position', ['pos4'], '6th partial in 4th — cleaner tuning on sustained D4')], '5th partial — naturally flat on 1st', '5th partial'),
    63: e(['pos3'], [], '6th partial — slightly sharp on 3rd; nudge slightly out', 'Bell rim (3-4)'),
    64: e(['pos2'], [alt('5th position', ['pos5'], '7th partial alternate (flat 5th)')]),
    65: e(['pos1'], [alt('4th position', ['pos4'], '7th partial alternate')]),
    66: e(['pos3'], [alt('5th position', ['pos5'], '8th partial F#4')]),
    67: e(['pos2'], [alt('4th position', ['pos4'], '8th partial G4 — very in tune')]),
    68: e(['pos3'], [alt('1st position', ['pos1'], '7th partial Ab4 — naturally very flat')]),
    69: e(['pos2']),
    70: e(['pos1']),
  };

  function buildEuphChart(octShift) {
    // Base is Euphonium (E2=40 .. Bb4=70). Tuba uses octShift = -12 (E1=28 .. Bb3=58).
    const base = {
      40: e(['1', '2', '3'], [alt('2-4 (Compensating)', ['2', '4'], 'Better intonation than sharp 1-2-3')]),
      41: e(['1', '3'], [alt('4th Valve', ['4'], 'Better intonation than sharp 1-3')]),
      42: e(['2', '3']),
      43: e(['1', '2']),
      44: e(['1']),
      45: e(['2']),
      46: e([]),
      47: e(['1', '2', '3'], [alt('2-4 (Compensating)', ['2', '4'], 'Better intonation than sharp 1-2-3')]),
      48: e(['1', '3'], [alt('4th Valve', ['4'], 'Better intonation than sharp 1-3')]),
      49: e(['2', '3']),
      50: e(['1', '2']),
      51: e(['1']),
      52: e(['2']),
      53: e([]),
      54: e(['2', '3']),
      55: e(['1', '2']),
      56: e(['1']),
      57: e(['2']),
      58: e([]),
      59: e(['1', '2'], [], '5th partial — slightly flat'),
      60: e(['1'], [alt('4th Valve', ['4'], 'Optional 4th valve on some horns')], '5th partial — slightly flat'),
      61: e(['2'], [], '5th partial — slightly flat'),
      62: e([], [alt('1-2', ['1', '2'], 'Use 1-2 if open 5th-partial D/D3 runs flat')], '5th partial — slightly flat'),
      63: e(['1']),
      64: e(['2']),
      65: e([]),
      66: e(['2', '3']),
      67: e(['1', '2']),
      68: e(['1']),
      69: e(['2']),
      70: e([]),
    };
    if (!octShift) return base;
    const out = {};
    for (const [m, val] of Object.entries(base)) out[Number(m) + octShift] = val;
    return out;
  }

  const EUPH = buildEuphChart(0);
  const TUBA = buildEuphChart(-12);

  function buildBellsChart() {
    const b = {};
    for (let m = 55; m <= 84; m++) {
      const n = midiToName(m, true);
      b[m] = e([n], [], 'Strike center of bar; alternate R/L hands');
    }
    return b;
  }
  const BELLS = buildBellsChart();

  // 4-string (E–A–D–G, written E2–G4, MIDI 40–67) and 5-string (B–E–A–D–G, written B1–G4, MIDI 35–67) bass guitar.
  // Primary fingerings stay in open/first position (frets 0–4) then climb the G string (frets 5–12);
  // alternates list closed and higher-position options on lower strings up through fret 12.
  const BASS_STRINGS_4 = [
    { name: 'G', open: 55 },
    { name: 'D', open: 50 },
    { name: 'A', open: 45 },
    { name: 'E', open: 40 },
  ];
  const BASS_STRINGS_5 = [
    ...BASS_STRINGS_4,
    { name: 'B', open: 35 },
  ];
  function buildBassGuitarChart(stringCount) {
    const strings = stringCount === 5 ? BASS_STRINGS_5 : BASS_STRINGS_4;
    const lo = stringCount === 5 ? 35 : 40;
    const hi = 67;
    const out = {};
    for (let m = lo; m <= hi; m++) {
      // Highest-pitched string whose open note <= m gives open/1st-position primary (0–4 on lower strings, 0–12 on G).
      const primStr = strings.find(st => m >= st.open);
      const primFret = m - primStr.open;
      const primKey = primStr.name + primFret;
      const alts = [];
      for (const st of strings) {
        if (st === primStr) continue;
        const fret = m - st.open;
        if (fret < 5 || fret > 12) continue;
        const when = primFret === 0 && fret === 5
          ? 'Closed tone — matches fretted notes and avoids open-string ring'
          : fret === 12
            ? '12th fret octave (also works as a natural harmonic)'
            : fret <= 7
              ? '5th position — warmer tone or smoother shift'
              : 'Upper position — stays on a lower string for smoother phrasing';
        alts.push(alt(`${st.name} string · Fret ${fret}`, [st.name + fret], when));
      }
      const tend = primStr.name === 'B'
        ? 'Low B string — use a light, even pluck so the pitch speaks clearly'
        : '';
      const cue = primFret === 0
        ? 'Open string — mute cleanly when changing notes'
        : m === 60
          ? '5th position — shift index finger to fret 5'
          : m === 67
            ? '12th fret octave (double-dot marker)'
            : '';
      out[m] = e([primKey], alts, tend, cue);
    }
    return out;
  }
  const BASSGUITAR_4 = buildBassGuitarChart(4);
  const BASSGUITAR_5 = buildBassGuitarChart(5);

  const CHARTS = {
    flute: FLUTE,
    oboe: OBOE,
    clarinet: CLARINET,
    bassclar: BASSCLAR,
    bassoon: BASSOON,
    altosax: SAX,
    tenorsax: SAX,
    barisax: SAX,
    trumpet: TRUMPET,
    horn: HORN,
    trombone: TROMBONE,
    euph: EUPH,
    tuba: TUBA,
    bells: BELLS,
    bassguitar: BASSGUITAR_4,
  };

  // Euphonium & tuba come with 3 or 4 valves. The base chart lists the 3-valve fingering first and
  // the 4th-valve one as an alternate; this picks the right set for the chosen valve count.
  // 4 valves: the compensating 4th valve replaces the sharp 1-3 / 1-2-3 combinations.
  // 3 valves: any 4th-valve fingering is dropped and the sharp notes get a slide tip.
  const VALVE_CHARTS = {};
  function valveChart(instId, valves) {
    const key = instId + valves;
    if (VALVE_CHARTS[key]) return VALVE_CHARTS[key];
    const out = {};
    for (const [m, ent] of Object.entries(CHARTS[instId])) {
      const fourAlt = ent.alts.find(a => a.keys.includes('4') && /intonation/i.test(a.when));
      if (valves === 4 && fourAlt) {
        const rest = ent.alts.filter(a => a !== fourAlt);
        out[m] = {
          ...ent,
          keys: fourAlt.keys.slice(),
          label: fourAlt.keys.join(' '),
          alts: [{ label: '3-valve fingering', keys: ent.keys.slice(), when: 'Sharp — use only if the 4th valve is not available' }, ...rest],
          tend: 'Compensating 4th valve keeps this note in tune',
        };
      } else if (valves === 3) {
        const sharp = !!fourAlt;
        out[m] = {
          ...ent,
          alts: ent.alts.filter(a => !a.keys.includes('4')),
          tend: ent.tend || (sharp ? 'Runs sharp on 3 valves — pull the 1st and 3rd valve slides out' : ''),
          cue: ent.cue || (sharp ? 'Pull slides out' : ''),
        };
      } else out[m] = ent;
    }
    VALVE_CHARTS[key] = out;
    return out;
  }

  // Horn and trombone without a trigger (single F horn, straight tenor trombone): a fingering that uses the
  // trigger (T) gives way to its trigger-free alternate, and notes with no trigger-free fingering drop out.
  const TRIGGER_IDS = ['horn', 'trombone'];
  const NO_TRIGGER_CHARTS = {};
  function noTriggerChart(instId) {
    if (NO_TRIGGER_CHARTS[instId]) return NO_TRIGGER_CHARTS[instId];
    const noT = f => !f.keys.includes('T');
    const out = {};
    for (const [m, ent] of Object.entries(CHARTS[instId])) {
      const alts = ent.alts.filter(noT);
      if (noT(ent)) out[m] = { ...ent, alts };
      else if (alts.length) {
        const [first, ...rest] = alts;
        // The tip and cue were written for the trigger fingering, so they go with it.
        out[m] = { ...ent, keys: first.keys.slice(), label: first.keys.length ? first.keys.join(' ') : 'Open', alts: rest, tend: '', cue: '' };
      }
    }
    NO_TRIGGER_CHARTS[instId] = out;
    return out;
  }

  function chartFor(instId, opts) {
    const v = opts && Number(opts.valves);
    if ((instId === 'euph' || instId === 'tuba') && (v === 3 || v === 4)) return valveChart(instId, v);
    if (TRIGGER_IDS.includes(instId) && opts && opts.trigger === false) return noTriggerChart(instId);
    if (instId === 'bassguitar' && opts && Number(opts.strings) === 5) return BASSGUITAR_5;
    return CHARTS[instId];
  }

  const FLAT_PREF_INSTS = ['flute', 'clarinet', 'bassclar', 'bassoon', 'horn', 'trombone', 'euph', 'tuba', 'bells', 'bassguitar'];
  function wantsFlats(instId, opts) {
    const s = opts && opts.spelling;
    if (s === 'sharp') return false;
    if (s === 'flat') return true;
    return FLAT_PREF_INSTS.includes(instId);
  }
  // The other spelling of a black-key note (G♭4 -> F♯4); '' for natural notes.
  function enharmonicName(midi, preferFlats) {
    const pc = ((Math.round(midi) % 12) + 12) % 12;
    return [1, 3, 6, 8, 10].includes(pc) ? midiToName(midi, !preferFlats) : '';
  }

  function chartBounds(instId, opts) {
    const midis = Object.keys(chartFor(instId, opts) || {}).map(Number);
    return { lo: Math.min(...midis), hi: Math.max(...midis) };
  }

  // ==================== SCALE & NOTE BUILDERS ====================
  function upDownSeq(n) {
    const out = [];
    for (let i = 0; i <= n; i++) out.push(i);
    for (let i = n - 1; i >= 0; i--) out.push(i);
    return out;
  }

  function preferFlatsForScale(written, sc, meta) {
    if (meta.keyTable === 'minor') return !['E', 'B', 'F#', 'C#', 'G#'].includes(written);
    if (sc === 'wholetone') return ['F', 'Bb', 'Eb', 'Ab', 'Db'].includes(written);
    return ['C', 'F', 'Bb', 'Eb', 'Ab', 'Db'].includes(written);
  }

  function scaleFor(instId, concertKey, mode = 'major', pattern = 'oct1', opts = null) {
    const ins = BY_ID[instId];
    if (!ins) throw new Error('Unknown instrument: ' + instId);
    const chart = chartFor(instId, opts);
    const bounds = chartBounds(instId, opts);
    const sc = SCALE_BY_ID[mode] ? mode : 'major';
    const meta = SCALE_META[sc];
    const wk = writtenKeyFor(instId, concertKey, sc);
    const userOct = (opts && Number.isFinite(Number(opts.octShift))) ? Math.max(-2, Math.min(2, Math.round(Number(opts.octShift)))) : 0;
    const effOctShift = wk.octShift + userOct;
    const shiftSemi = 12 * effOctShift;

    const makeNote = (note, writtenMidi, degree, seqIdx) => {
      const baseEntry = chart[writtenMidi] || null;
      let entry = baseEntry;
      if (instId === 'bells' && baseEntry) {
        const stick = seqIdx % 2 === 0 ? 'R' : 'L';
        // Name the bar the way the scale spells it (F♯ in G major), not the chart's flat name.
        entry = { ...baseEntry, stick, label: `${note} (${stick})` };
      }
      return {
        note,
        writtenMidi,
        soundingMidi: writtenMidi + ins.t,
        degree,
        entry,
      };
    };

    const tonicMidi = spellDegree(wk.written, 'major', 0, ins.clef).midi + shiftSemi;
    // Chromatic scales: sharps going up, flats coming down, but the tonic keeps its key name (B♭, not A♯).
    const tonicFlat = wk.written[1] === 'b';
    const chromName = (m, flats) => midiToName(m, ((m - tonicMidi) % 12 + 12) % 12 === 0 ? tonicFlat : flats);

    if (pattern === 'chrom') {
      const out = [];
      for (let i = 0; i <= 12; i++) {
        const m = tonicMidi + i;
        out.push(makeNote(chromName(m, false), m, i + 1, out.length));
      }
      for (let i = 11; i >= 0; i--) {
        const m = tonicMidi + i;
        out.push(makeNote(chromName(m, true), m, i + 1, out.length));
      }
      return out;
    }

    if (meta.diatonic) {
      const diatonicItem = (d, octExtra, seqIdx, stepMode) => {
        const sp = spellDegree(wk.written, stepMode, d, ins.clef);
        const writtenMidi = sp.midi + shiftSemi + octExtra * 12;
        const parsed = parseNoteStep(sp.note);
        const noteName = parsed ? (parsed.letter + parsed.accStr + (parsed.oct + effOctShift + octExtra)) : sp.note;
        const degNum = ((d % 7) + 7) % 7 + 1 + (d >= 7 ? 7 * Math.floor(d / 7) : 0);
        return makeNote(noteName, writtenMidi, degNum, seqIdx);
      };

      let degSeq;
      let extraOct = 0;
      if (pattern === 'first5') {
        degSeq = [0, 1, 2, 3, 4, 3, 2, 1, 0];
      } else if (pattern === 'arp') {
        degSeq = [0, 2, 4, 7, 4, 2, 0];
      } else if (pattern === 'oct2') {
        if (tonicMidi >= bounds.lo && tonicMidi + 24 <= bounds.hi && tonicMidi + 24 <= ins.hi + 3) {
          degSeq = upDownSeq(14);
        } else if (tonicMidi - 12 >= bounds.lo && tonicMidi + 12 <= bounds.hi) {
          extraOct = -1;
          degSeq = upDownSeq(14);
        } else {
          degSeq = upDownSeq(7);
        }
      } else if (pattern === 'allstate') {
        if (tonicMidi >= bounds.lo && tonicMidi + 24 <= bounds.hi && tonicMidi + 24 <= ins.hi + 3) {
          degSeq = upDownSeq(14);
        } else if (tonicMidi - 12 >= bounds.lo && tonicMidi + 12 <= bounds.hi) {
          extraOct = -1;
          degSeq = upDownSeq(14);
        } else {
          degSeq = [...upDownSeq(7), 2, 4, 7, 4, 2, 0];
        }
      } else {
        degSeq = upDownSeq(7);
      }

      return degSeq.map((d, idx) => {
        const stepMode = (meta.descSteps && idx > 0 && d < degSeq[idx - 1]) ? meta.descSteps : sc;
        return diatonicItem(d, extraOct, idx, stepMode);
      });
    }

    // Non-7-note scales (pentatonic, blues, whole tone, diminished, chromatic)
    const steps = STEPS[sc];
    const nPerOct = steps.length;
    const prefFlats = preferFlatsForScale(wk.written, sc, meta);
    let idxSeq;
    let extraOct = 0;
    if (pattern === 'first5') {
      idxSeq = [0, 1, 2, 3, 4, 3, 2, 1, 0];
    } else if (pattern === 'arp') {
      idxSeq = meta.arpIdx;
    } else if (pattern === 'oct2') {
      if (tonicMidi >= bounds.lo && tonicMidi + 24 <= bounds.hi && tonicMidi + 24 <= ins.hi + 3) {
        idxSeq = upDownSeq(2 * nPerOct);
      } else if (tonicMidi - 12 >= bounds.lo && tonicMidi + 12 <= bounds.hi) {
        extraOct = -1;
        idxSeq = upDownSeq(2 * nPerOct);
      } else {
        idxSeq = upDownSeq(nPerOct);
      }
    } else if (pattern === 'allstate') {
      if (tonicMidi >= bounds.lo && tonicMidi + 24 <= bounds.hi && tonicMidi + 24 <= ins.hi + 3) {
        idxSeq = upDownSeq(2 * nPerOct);
      } else if (tonicMidi - 12 >= bounds.lo && tonicMidi + 12 <= bounds.hi) {
        extraOct = -1;
        idxSeq = upDownSeq(2 * nPerOct);
      } else {
        idxSeq = [...upDownSeq(nPerOct), ...meta.arpIdx.slice(1)];
      }
    } else {
      idxSeq = upDownSeq(nPerOct);
    }

    return idxSeq.map((degIdx, seqIdx) => {
      const oct = Math.floor(degIdx / nPerOct);
      const rem = ((degIdx % nPerOct) + nPerOct) % nPerOct;
      if (meta.diatonicMap) {
        const diatDeg = oct * 7 + meta.diatonicMap[rem];
        const sp = spellDegree(wk.written, meta.baseScale, diatDeg, ins.clef);
        const writtenMidi = sp.midi + shiftSemi + extraOct * 12;
        const parsed = parseNoteStep(sp.note);
        const noteName = parsed ? (parsed.letter + parsed.accStr + (parsed.oct + effOctShift + extraOct)) : sp.note;
        return makeNote(noteName, writtenMidi, degIdx + 1, seqIdx);
      }
      const writtenMidi = tonicMidi + extraOct * 12 + oct * 12 + steps[rem];
      const useFlats = meta.isChromatic ? (seqIdx > 0 && degIdx < idxSeq[seqIdx - 1]) : prefFlats;
      return makeNote(meta.isChromatic ? chromName(writtenMidi, useFlats) : midiToName(writtenMidi, useFlats), writtenMidi, degIdx + 1, seqIdx);
    });
  }

  // True when the instrument's playable chart supports a full 2-octave scale in this key.
  function canTwoOctave(instId, concertKey, mode = 'major', opts = null) {
    const ins = BY_ID[instId];
    if (!ins) return false;
    const bounds = chartBounds(instId, opts);
    const sc = SCALE_BY_ID[mode] ? mode : 'major';
    const wk = writtenKeyFor(instId, concertKey, sc);
    const tonicMidi = spellDegree(wk.written, 'major', 0, ins.clef).midi + 12 * wk.octShift;
    return (tonicMidi >= bounds.lo && tonicMidi + 24 <= bounds.hi && tonicMidi + 24 <= ins.hi + 3) ||
      (tonicMidi - 12 >= bounds.lo && tonicMidi + 12 <= bounds.hi);
  }

  // Playable octave choices (-1 = lower, 0 = standard, +1 = higher) whose notes all exist in the instrument's chart.
  function octavesFor(instId, concertKey, mode = 'major', pattern = 'oct1', opts = null) {
    const out = [];
    const seen = new Set();
    const names = { '-1': 'Low', 0: 'Standard', 1: 'High' };
    for (const shift of [-1, 0, 1]) {
      const seq = scaleFor(instId, concertKey, mode, pattern, { ...(opts || {}), octShift: shift });
      if (!seq.length || !seq.every(n => n.entry && Array.isArray(n.entry.keys))) continue;
      const loNote = prettyNote(seq[0].note);
      let hiItem = seq[0];
      for (const n of seq) if (n.writtenMidi > hiItem.writtenMidi) hiItem = n;
      const hiNote = prettyNote(hiItem.note);
      const range = `${loNote}–${hiNote}`;
      if (seen.has(range)) continue;
      seen.add(range);
      out.push({ shift, label: `${names[shift]} (${range})`, range });
    }
    return out;
  }

  // Return only the ascending half of an up-and-down scale (so printouts never duplicate descending fingerings).
  function ascendingUnique(notes) {
    if (!Array.isArray(notes) || !notes.length) return [];
    let peakIdx = 0;
    for (let i = 1; i < notes.length; i++) {
      if (notes[i].writtenMidi > notes[peakIdx].writtenMidi) peakIdx = i;
    }
    return notes.slice(0, peakIdx + 1);
  }

  function allNotesFor(instId, opts = null) {
    const ins = BY_ID[instId];
    if (!ins) throw new Error('Unknown instrument: ' + instId);
    const chart = chartFor(instId, opts);
    const preferFlats = wantsFlats(instId, opts);
    return Object.keys(chart)
      .map(Number)
      .sort((a, b) => a - b)
      .map(midi => ({
        note: midiToName(midi, preferFlats),
        enharm: enharmonicName(midi, preferFlats),
        writtenMidi: midi,
        soundingMidi: midi + ins.t,
        entry: chart[midi],
      }));
  }

  // ==================== STAFF RENDERING (VEXFLOW + SVG FALLBACK) ====================
  function normalizeVexKeySig(keySig) {
    if (!keySig) return 'C';
    if (typeof keySig === 'object' && keySig.written) keySig = keySig.written;
    let s = String(keySig).trim().replace(/♭/g, 'b').replace(/♯/g, '#');
    if (!s) return 'C';
    const isMinor = /m$/i.test(s);
    if (isMinor) {
      const root = s.slice(0, -1);
      const norm = root[0].toUpperCase() + root.slice(1);
      s = REL_MAJOR_FOR_MINOR[norm] || (norm === 'D#' ? 'F#' : norm === 'A#' ? 'C#' : norm === 'Ab' ? 'Cb' : 'C');
    } else {
      s = s[0].toUpperCase() + s.slice(1);
    }
    if (ENHARMONIC_MAJOR[s]) s = ENHARMONIC_MAJOR[s];
    return KEY_SIG_SPELLING[s] ? s : 'C';
  }

  function resolveKeySig(keySig) {
    if (!keySig) return { type: 'none', count: 0 };
    if (typeof keySig === 'object' && keySig.type) return keySig;
    return KEY_SIG_SPELLING[normalizeVexKeySig(keySig)] || { type: 'none', count: 0 };
  }

  function keySigLetterMap(ks) {
    const map = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 };
    if (ks.type === 'sharp') SHARP_ORDER.slice(0, ks.count).forEach(l => { map[l] = 1; });
    if (ks.type === 'flat') FLAT_ORDER.slice(0, ks.count).forEach(l => { map[l] = -1; });
    return map;
  }

  function renderVexStaff(el, opts = {}) {
    if (!el) return null;
    const {
      clef = 'treble',
      keySig = 'C',
      notes = [],
      activeIdx = -1,
      marks = null,
      onClick = null,
      width = 0,
      height = 148,
    } = opts || {};

    const VF = typeof window !== 'undefined' && window.Vex && window.Vex.Flow;
    if (!VF) {
      el.innerHTML = renderStaffSVG({
        clef,
        keySig,
        notes,
        activeIdx,
        marks,
        onClickAttr: onClick ? 'data-vnote' : '',
        width,
        height,
      });
      if (typeof onClick === 'function') {
        el.querySelectorAll('[data-vnote]').forEach(node => {
          node.addEventListener('click', () => {
            const idx = Number(node.getAttribute('data-vnote'));
            if (Number.isInteger(idx)) onClick(idx);
          });
        });
      }
      return null;
    }

    el.innerHTML = '';
    const vexKey = normalizeVexKeySig(keySig);
    const ks = resolveKeySig(vexKey);
    const keyBase = keySigLetterMap(ks);

    let headW = 48 + ks.count * 12;
    try {
      const probe = new VF.Stave(0, 0, 320);
      probe.addClef(clef);
      if (vexKey !== 'C') probe.addKeySignature(vexKey);
      const nw = probe.getNoteStartX() - probe.getX();
      if (nw > 20) headW = Math.ceil(nw) + 14;
    } catch { }

    const count = Array.isArray(notes) ? notes.length : 0;
    const noteSlotW = count > 22 ? 28 : count > 15 ? 32 : 40;
    const minStaveW = headW + Math.max(1, count) * noteSlotW + 26;
    const W = Math.max(width || 0, minStaveW, 420);
    const H = height || 148;

    const renderer = new VF.Renderer(el, VF.Renderer.Backends.SVG);
    renderer.resize(W, H);
    const ctx = renderer.getContext();
    const svg = el.querySelector('svg');
    if (svg) {
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      svg.style.width = '100%';
      svg.style.height = 'auto';
      svg.style.maxHeight = H + 'px';
      svg.style.display = 'block';
      svg.style.background = '#ffffff';
      svg.style.borderRadius = '10px';
    }

    const stave = new VF.Stave(8, 16, W - 16);
    stave.addClef(clef);
    if (vexKey !== 'C') stave.addKeySignature(vexKey);
    stave.setContext(ctx).draw();

    const markColors = {
      ok: '#1b7a2a', timing: '#d9822b', amber: '#d9822b',
      pitch: '#7b3fbf', purple: '#7b3fbf', miss: '#c62828', bad: '#c62828', red: '#c62828',
    };
    const inStaff = {};
    const staveNotes = [];
    const noteMeta = [];

    (notes || []).forEach((item, idx) => {
      const noteStr = typeof item === 'string' ? item : item && item.note;
      const parsed = parseNoteStep(noteStr);
      if (!parsed) return;
      const sn = new VF.StaveNote({
        clef,
        keys: [parsed.letter.toLowerCase() + '/' + parsed.oct],
        duration: 'q',
        auto_stem: true,
      });
      const spot = parsed.letter + parsed.oct;
      const prevAcc = spot in inStaff ? inStaff[spot] : keyBase[parsed.letter];
      inStaff[spot] = parsed.acc;
      if (parsed.acc !== prevAcc) {
        const accSym = parsed.acc === 1 ? '#' : parsed.acc === 2 ? '##' : parsed.acc === -1 ? 'b' : parsed.acc === -2 ? 'bb' : 'n';
        sn.addAccidental(0, new VF.Accidental(accSym));
      }
      const mk = marks ? marks[idx] : null;
      const isActive = idx === activeIdx;
      if (isActive) {
        sn.setStyle({ fillStyle: '#e76f51', strokeStyle: '#e76f51' });
      } else if (mk && markColors[mk]) {
        sn.setStyle({ fillStyle: markColors[mk], strokeStyle: markColors[mk] });
      }
      staveNotes.push(sn);
      noteMeta.push({ idx, sn, mk, isActive });
    });

    if (staveNotes.length) {
      const voice = new VF.Voice({ num_beats: staveNotes.length, beat_value: 4 })
        .setMode(VF.Voice.Mode.SOFT)
        .addTickables(staveNotes);
      const formatW = Math.max(40, (W - 16) - (stave.getNoteStartX() - stave.getX()) - 18);
      new VF.Formatter().joinVoices([voice]).format([voice], formatW);
      voice.draw(ctx, stave);
    }

    if (svg && typeof document !== 'undefined' && document.createElementNS) {
      const ns = 'http://www.w3.org/2000/svg';
      const mkEl = (tag, attrs) => {
        const node = document.createElementNS(ns, tag);
        for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
        return node;
      };
      const hasMarks = !!(marks && (Array.isArray(marks) ? marks.some(Boolean) : Object.keys(marks).length > 0));
      const laneY = Math.max(12, stave.getYForLine(0) - 22);
      if (hasMarks) {
        svg.appendChild(mkEl('line', {
          x1: Math.max(12, stave.getNoteStartX() - 6),
          y1: laneY,
          x2: W - 16,
          y2: laneY,
          stroke: '#cbd5e1',
          'stroke-width': 1.25,
          'stroke-dasharray': '3 3',
          'pointer-events': 'none',
        }));
      }

      noteMeta.forEach(({ idx, sn, mk, isActive }) => {
        let cx = 0;
        try {
          cx = (sn.getNoteHeadBeginX && sn.getNoteHeadEndX)
            ? (sn.getNoteHeadBeginX() + sn.getNoteHeadEndX()) / 2
            : (sn.getAbsoluteX() + 6);
        } catch { cx = 80 + idx * 32; }
        let cy = stave.getYForLine(2);
        try {
          const ys = sn.getYs && sn.getYs();
          if (ys && ys.length) cy = ys[0];
        } catch { }

        const g = (sn.getAttribute ? sn.getAttribute('el') : null) || (sn.attrs && sn.attrs.el) || null;
        if (g) {
          g.setAttribute('data-vnote', String(idx));
          g.style.cursor = 'pointer';
        }
        if (isActive) {
          const band = mkEl('rect', {
            x: (cx - 13).toFixed(1),
            y: 6,
            width: 26,
            height: H - 12,
            rx: 6,
            fill: '#e76f51',
            'fill-opacity': 0.13,
            'pointer-events': 'none',
          });
          if (g && g.parentNode === svg) svg.insertBefore(band, g);
          else svg.insertBefore(band, svg.firstChild);
        }
        if (mk && markColors[mk]) {
          if (mk === 'miss' || mk === 'bad' || mk === 'red') {
            svg.appendChild(mkEl('circle', {
              cx: cx.toFixed(1),
              cy: cy.toFixed(1),
              r: 10.5,
              fill: 'none',
              stroke: '#c62828',
              'stroke-width': 1.8,
              'stroke-dasharray': '3 2.5',
              'pointer-events': 'none',
            }));
          }
          if (mk === 'timing' || mk === 'amber') {
            svg.appendChild(mkEl('circle', {
              cx: cx.toFixed(1),
              cy: laneY.toFixed(1),
              r: 4,
              fill: '#d9822b',
              'pointer-events': 'none',
            }));
          }
          svg.appendChild(mkEl('circle', {
            cx: cx.toFixed(1),
            cy: H - 11,
            r: 4,
            fill: markColors[mk],
            'pointer-events': 'none',
          }));
        }

        const hit = mkEl('rect', {
          x: (cx - 14).toFixed(1),
          y: 4,
          width: 28,
          height: H - 8,
          fill: 'transparent',
          style: 'cursor:pointer',
        });
        if (g) hit.setAttribute('data-vnote-col', String(idx));
        else hit.setAttribute('data-vnote', String(idx));
        svg.appendChild(hit);
      });

      if (typeof onClick === 'function') {
        svg.addEventListener('click', ev => {
          const target = ev.target && ev.target.closest ? ev.target.closest('[data-vnote],[data-vnote-col]') : null;
          if (!target) return;
          const attr = target.getAttribute('data-vnote') ?? target.getAttribute('data-vnote-col');
          const idx = Number(attr);
          if (Number.isInteger(idx)) onClick(idx);
        });
      }
    }

    return { svg, width: W, height: H };
  }

  function renderStaffSVG({ clef = 'treble', keySig = 'C', notes = [], activeIdx = -1, marks = null, onClickAttr = '', width = 0, height = 148 } = {}) {
    const isBass = clef === 'bass';
    const bottomStep = isBass ? 18 : 30; // E4=30 (treble), G2=18 (bass)
    const topStep = bottomStep + 8;
    const stepDy = 5;
    const topY = 42;
    const yForStep = step => topY + (topStep - step) * stepDy;

    const ks = resolveKeySig(keySig);
    const sigWidth = ks.count > 0 ? 12 + ks.count * 12 : 6;
    const startX = 54 + sigWidth;
    const stepX = Math.max(30, Math.min(44, notes.length > 18 ? 30 : 40));
    const W = width || Math.max(360, startX + Math.max(1, notes.length) * stepX + 24);
    const H = height || 148;

    const out = [];
    out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px;height:auto;background:#ffffff;border-radius:10px;display:block">`);

    // 5 staff lines
    for (let i = 0; i < 5; i++) {
      const y = topY + i * 10;
      out.push(`<line x1="12" y1="${y}" x2="${W - 12}" y2="${y}" stroke="#1d2330" stroke-width="1.25"/>`);
    }

    // Clef glyph
    if (isBass) {
      out.push(`<text x="16" y="${topY + 32}" font-size="38" font-family="Georgia, 'Times New Roman', serif" fill="#1d2330">𝄢</text>`);
    } else {
      out.push(`<text x="15" y="${topY + 35}" font-size="50" font-family="Georgia, 'Times New Roman', serif" fill="#1d2330">𝄞</text>`);
    }

    // Key signature accidentals
    const trebleSharpSteps = [38, 35, 39, 36, 33, 37, 34];
    const trebleFlatSteps  = [34, 37, 33, 36, 32, 35, 31];
    const sigSteps = ks.type === 'sharp'
      ? trebleSharpSteps.slice(0, ks.count).map(st => isBass ? st - 14 : st)
      : ks.type === 'flat'
        ? trebleFlatSteps.slice(0, ks.count).map(st => isBass ? st - 14 : st)
        : [];
    const sigGlyph = ks.type === 'sharp' ? '♯' : '♭';
    sigSteps.forEach((st, idx) => {
      const sx = 54 + idx * 11;
      const sy = yForStep(st) + (ks.type === 'sharp' ? 5 : 4);
      out.push(`<text x="${sx}" y="${sy}" font-size="16" font-weight="600" font-family="sans-serif" fill="#1d2330">${sigGlyph}</text>`);
    });

    // Track active accidental state per letter
    const letterAcc = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 };
    if (ks.type === 'sharp') SHARP_ORDER.slice(0, ks.count).forEach(l => { letterAcc[l] = 1; });
    if (ks.type === 'flat') FLAT_ORDER.slice(0, ks.count).forEach(l => { letterAcc[l] = -1; });

    const markColors = { ok: '#1b7a2a', timing: '#d9822b', amber: '#d9822b', pitch: '#7b3fbf', purple: '#7b3fbf', miss: '#c62828', bad: '#c62828', red: '#c62828' };

    notes.forEach((item, idx) => {
      const noteStr = typeof item === 'string' ? item : item.note;
      const parsed = parseNoteStep(noteStr);
      if (!parsed) return;
      const cx = startX + idx * stepX + 12;
      const cy = yForStep(parsed.step);
      const isActive = idx === activeIdx;
      const mk = marks ? (Array.isArray(marks) ? marks[idx] : marks[idx]) : null;
      const fill = isActive ? '#e76f51' : (mk && markColors[mk]) ? markColors[mk] : '#1d2330';

      const clickAttr = onClickAttr ? ` ${onClickAttr}="${idx}" style="cursor:pointer"` : '';
      out.push(`<g${clickAttr}>`);
      if (isActive) {
        out.push(`<rect x="${cx - 13}" y="8" width="26" height="${H - 16}" rx="6" fill="#e76f51" fill-opacity="0.13"/>`);
      }

      // Ledger lines
      if (parsed.step <= bottomStep - 2) {
        for (let st = bottomStep - 2; st >= parsed.step; st -= 2) {
          const ly = yForStep(st);
          out.push(`<line x1="${cx - 11}" y1="${ly}" x2="${cx + 11}" y2="${ly}" stroke="#1d2330" stroke-width="1.25"/>`);
        }
      } else if (parsed.step >= topStep + 2) {
        for (let st = topStep + 2; st <= parsed.step; st += 2) {
          const ly = yForStep(st);
          out.push(`<line x1="${cx - 11}" y1="${ly}" x2="${cx + 11}" y2="${ly}" stroke="#1d2330" stroke-width="1.25"/>`);
        }
      }

      // Accidental when differing from active signature/measure state
      if (parsed.acc !== letterAcc[parsed.letter]) {
        const accSym = parsed.acc === 1 ? '♯' : parsed.acc === -1 ? '♭' : parsed.acc === 2 ? '𝄪' : parsed.acc === -2 ? '𝄫' : '♮';
        out.push(`<text x="${cx - 17}" y="${cy + 5}" font-size="15" font-weight="700" font-family="sans-serif" fill="${fill}">${accSym}</text>`);
        letterAcc[parsed.letter] = parsed.acc;
      }

      // Stem
      const stemUp = parsed.step < bottomStep + 4;
      const sx = stemUp ? cx + 5.2 : cx - 5.2;
      const sy2 = stemUp ? cy - 28 : cy + 28;
      out.push(`<line x1="${sx}" y1="${cy}" x2="${sx}" y2="${sy2}" stroke="${fill}" stroke-width="1.5"/>`);

      // Notehead
      out.push(`<ellipse cx="${cx}" cy="${cy}" rx="6.2" ry="4.5" transform="rotate(-18 ${cx} ${cy})" fill="${fill}"/>`);

      // Hit target + grade dot
      if (mk && markColors[mk]) {
        out.push(`<circle cx="${cx}" cy="${H - 13}" r="4" fill="${markColors[mk]}"/>`);
      }
      if (onClickAttr) {
        out.push(`<rect x="${cx - 14}" y="6" width="28" height="${H - 12}" fill="transparent"/>`);
      }
      out.push('</g>');
    });

    out.push('</svg>');
    return out.join('');
  }

  // ==================== VERIFIED KEY NAMES & READABLE LEGEND ====================
  // Verified against Yamaha Woodwind Fingering Guide & wfg.woodwind.org.
  const CLAR_KEY_SPECS = [
    ['Reg',   'Register',    'Register (Speaker) Key',  'Thumb & Throat'],
    ['T',     'Thumb',       'Thumb Hole',              'Thumb & Throat'],
    ['A',     'A',           'Throat A Key',            'Thumb & Throat'],
    ['Gs',    'G♯',          'Throat G♯ Key',           'Thumb & Throat'],
    ['L1',    '1',           'LH 1',                    'Left Hand'],
    ['L2',    '2',           'LH 2',                    'Left Hand'],
    ['L3',    '3',           'LH 3',                    'Left Hand'],
    ['Sliv',  'E♭/B♭ lever', 'LH Sliver Key (E♭/B♭)',   'Left Hand'],
    ['LE',    'E/B',         'LH Pinky E/B',            'LH Pinky'],
    ['LF',    'F/C',         'LH Pinky F/C',            'LH Pinky'],
    ['LFs',   'F♯/C♯',       'LH Pinky F♯/C♯',          'LH Pinky'],
    ['LCs',   'C♯/G♯',       'LH Pinky C♯/G♯',          'LH Pinky'],
    ['R1',    '4',           'RH 4',                    'Right Hand'],
    ['R2',    '5',           'RH 5',                    'Right Hand'],
    ['R3',    '6',           'RH 6',                    'Right Hand'],
    ['RSliv', 'B/F♯ sliver', 'RH Sliver Key (B/F♯)',              'Right Hand'],
    ['S1',    'Side 1',      'RH Side Key 1 (Top / A–B Trill)',   'RH Side Keys'],
    ['S2',    'Side 2',      'RH Side Key 2 (Side B♭)',           'RH Side Keys'],
    ['S3',    'Side 3',      'RH Side Key 3',                     'RH Side Keys'],
    ['S4',    'Side 4',      'RH Side Key 4 (Side E♭/B♭)',        'RH Side Keys'],
    ['RE',    'E/B',         'RH Pinky E/B',            'RH Pinky'],
    ['RF',    'F/C',         'RH Pinky F/C',            'RH Pinky'],
    ['RFs',   'F♯/C♯',       'RH Pinky F♯/C♯',          'RH Pinky'],
    ['RAb',   'A♭/E♭',       'RH Pinky A♭/E♭',          'RH Pinky'],
  ];
  const BASSCLAR_KEY_SPECS = [
    ...CLAR_KEY_SPECS.slice(0, 4),
    ['L1h', '½',   'Half-Hole (LH 1)',       'Left Hand'],
    ...CLAR_KEY_SPECS.slice(4),
  ];
  const FLUTE_KEY_SPECS = [
    ['T',     'Thumb B',  'B♮ Thumb Key',                'Thumb'],
    ['TBb',   'Thumb B♭', 'B♭ Thumb Lever (Briccialdi)', 'Thumb'],
    ['L1',    '1',        'LH 1',                        'Left Hand'],
    ['L2',    '2',        'LH 2',                        'Left Hand'],
    ['L3',    '3',        'LH 3',                        'Left Hand'],
    ['LG#',   'G♯',       'LH Pinky G♯ Lever',           'Left Hand'],
    ['BbLev', 'B♭ lever', 'B♭ Side Lever (B♭ Trill)',    'Right Hand'],
    ['Tr1',   'Trill 1',  '1st Trill Key',               'Right Hand'],
    ['Tr2',   'Trill 2',  '2nd Trill Key',               'Right Hand'],
    ['R1',    '4',        'RH 4',                        'Right Hand'],
    ['R2',    '5',        'RH 5',                        'Right Hand'],
    ['R3',    '6',        'RH 6',                        'Right Hand'],
    ['REb',   'E♭',       'RH Pinky E♭ Key',             'Footjoint & Pinky'],
    ['RC#',   'C♯',       'Low C♯ Roller',               'Footjoint & Pinky'],
    ['RC',    'C',        'Low C Roller',                'Footjoint & Pinky'],
    ['RB',    'Low B',    'Low B Roller (B foot only)',  'Footjoint & Pinky'],
    ['Giz',   'Gizmo',    'Gizmo Key (B foot only)',     'Footjoint & Pinky'],
  ];
  const OBOE_KEY_SPECS = [
    ['I',   'Octave',      '1st Octave Key (Back)', 'Octave Keys'],
    ['II',  'Side octave', '2nd Octave Key (Side)', 'Octave Keys'],
    ['L1h', '½',           'Half-Hole (LH 1)',      'Left Hand'],
    ['L1',  '1',           'LH 1',                  'Left Hand'],
    ['Tr1', 'LH Trill 1',  'LH Trill Key (upper)',  'Left Hand'],
    ['L2',  '2',           'LH 2',                  'Left Hand'],
    ['Tr2', 'LH Trill 2',  'LH Trill Key (lower)',  'Left Hand'],
    ['L3',  '3',           'LH 3',                  'Left Hand'],
    ['LG#', 'G♯',          'LH Pinky G♯',           'LH Pinky'],
    ['LF',  'F',           'Left F Key',            'LH Pinky'],
    ['LEb', 'E♭',          'LH Pinky E♭',           'LH Pinky'],
    ['LB',  'B',           'LH Pinky Low B',        'LH Pinky'],
    ['LBb', 'B♭',          'LH Pinky Low B♭',       'LH Pinky'],
    ['R1',  '4',           'RH 4',                  'Right Hand'],
    ['TrR', 'RH Trill',    'RH Trill Key',          'Right Hand'],
    ['R2',  '5',           'RH 5',                  'Right Hand'],
    ['R3',  '6',           'RH 6',                  'Right Hand'],
    ['RF',  'Side F',      'Right F Key',           'Right Hand'],
    ['REb', 'E♭',  'RH Pinky E♭',           'RH Pinky'],
    ['RC#', 'C♯',  'RH Pinky Low C♯',       'RH Pinky'],
    ['RC',  'C',   'RH Pinky Low C',        'RH Pinky'],
  ];
  const BASSOON_KEY_SPECS = [
    ['W',    'Whisper',  'Whisper Key',          'LH Thumb & Flick'],
    ['a',    'A flick',  'High A Flick Key',     'LH Thumb & Flick'],
    ['b',    'C flick',  'High C Flick Key',     'LH Thumb & Flick'],
    ['d',    'D flick',  'High D Flick Key',     'LH Thumb & Flick'],
    ['LCs',  'C♯',       'LH Thumb C♯',          'LH Thumb & Flick'],
    ['LD',   'D',        'LH Thumb Low D',       'LH Thumb & Flick'],
    ['LC',   'Low C',    'LH Thumb Low C',       'LH Thumb & Flick'],
    ['LB',   'Low B',    'LH Thumb Low B',       'LH Thumb & Flick'],
    ['LBb',  'Low B♭',   'LH Thumb Low B♭',      'LH Thumb & Flick'],
    ['L1h',  '½',        'Half-Hole (LH 1)',     'Left Hand'],
    ['L1',   '1',        'LH 1',                 'Left Hand'],
    ['L2',   '2',        'LH 2',                 'Left Hand'],
    ['L3',   '3',        'LH 3',                 'Left Hand'],
    ['LEb',  'E♭',       'LH Pinky E♭',          'Left Hand'],
    ['CsTr', 'C♯',       'LH Pinky Low C♯ / Trill', 'Left Hand'],
    ['RBb',  'B♭',       'RH Thumb B♭',          'RH Thumb'],
    ['RE',   'E',        'RH Thumb Pancake E',   'RH Thumb'],
    ['TFs',  'Thumb F♯', 'RH Thumb F♯',          'RH Thumb'],
    ['TAb',  'Thumb A♭', 'RH Thumb A♭',          'RH Thumb'],
    ['R1',   '4',        'RH 4',                 'Right Hand'],
    ['R2',   '5',        'RH 5',                 'Right Hand'],
    ['R3',   '6',        'RH 6',                 'Right Hand'],
    ['RAb', 'A♭',  'RH Pinky A♭',           'Right Hand'],
    ['RF',  'F',   'RH Pinky F',            'Right Hand'],
    ['RF#', 'F♯',  'RH Pinky F♯',           'Right Hand'],
  ];
  const SAX_KEY_SPECS = [
    ['Oct', 'Octave',  'Octave Key (Thumb)',    'Thumb & Palm'],
    ['FF',  'Front F', 'Front F Key',           'Thumb & Palm'],
    ['PD',  'Palm D',  'LH Palm D Key',         'Thumb & Palm'],
    ['PEb', 'Palm E♭', 'LH Palm E♭ Key',        'Thumb & Palm'],
    ['PF',  'Palm F',  'LH Palm F Key',         'Thumb & Palm'],
    ['L1',  '1',   'LH 1',                  'Left Hand'],
    ['Bis', 'Bis', 'Bis B♭ Key',            'Left Hand'],
    ['L2',  '2',   'LH 2',                  'Left Hand'],
    ['L3',  '3',   'LH 3',                  'Left Hand'],
    ['Gs',  'G♯',  'LH Pinky G♯',           'LH Pinky Table'],
    ['LCs', 'C♯',  'LH Pinky Low C♯',       'LH Pinky Table'],
    ['LB',  'B',   'LH Pinky Low B',        'LH Pinky Table'],
    ['LBb', 'B♭',  'LH Pinky Low B♭',       'LH Pinky Table'],
    ['SE',  'Side E',  'RH Side High E Key',    'RH Side Keys'],
    ['SC',  'Side C',  'Side C Key',            'RH Side Keys'],
    ['SBb', 'Side B♭', 'Side B♭ Key',           'RH Side Keys'],
    ['R1',  '4',       'RH 4',                  'Right Hand'],
    ['R2',  '5',       'RH 5',                  'Right Hand'],
    ['R3',  '6',       'RH 6',                  'Right Hand'],
    ['TF',  'Side F♯', 'Chromatic F♯ Key',      'Right Hand'],
    ['PF#', 'High F♯', 'High F♯ Key',           'Right Hand'],
    ['REb', 'E♭',  'RH Pinky E♭',           'Right Hand'],
    ['RC',  'C',   'RH Pinky Low C',        'Right Hand'],
  ];
  const BRASS_3_SPECS = [
    ['1', '1', 'Valve 1', 'Valves'],
    ['2', '2', 'Valve 2', 'Valves'],
    ['3', '3', 'Valve 3', 'Valves'],
  ];
  const BRASS_4_SPECS = [
    ...BRASS_3_SPECS,
    ['4', '4', 'Valve 4', 'Valves'],
  ];
  const HORN_SPECS = [
    ['T', 'T', 'B♭ Thumb Trigger', 'Trigger & Valves'],
    ['1', '1', 'Valve 1',          'Trigger & Valves'],
    ['2', '2', 'Valve 2',          'Trigger & Valves'],
    ['3', '3', 'Valve 3',          'Trigger & Valves'],
  ];
  const TROMBONE_SPECS = [
    ['T',    'T', 'F-Attachment Trigger', 'Trigger & Slide'],
    ['pos1', '1', 'Slide Pos 1',          'Trigger & Slide'],
    ['pos2', '2', 'Slide Pos 2',          'Trigger & Slide'],
    ['pos3', '3', 'Slide Pos 3',          'Trigger & Slide'],
    ['pos4', '4', 'Slide Pos 4',          'Trigger & Slide'],
    ['pos5', '5', 'Slide Pos 5',          'Trigger & Slide'],
    ['pos6', '6', 'Slide Pos 6',          'Trigger & Slide'],
    ['pos7', '7', 'Slide Pos 7',          'Trigger & Slide'],
  ];
  const KEY_SPECS = {
    flute: FLUTE_KEY_SPECS,
    oboe: OBOE_KEY_SPECS,
    clarinet: CLAR_KEY_SPECS,
    bassclar: BASSCLAR_KEY_SPECS,
    bassoon: BASSOON_KEY_SPECS,
    altosax: SAX_KEY_SPECS,
    tenorsax: SAX_KEY_SPECS,
    barisax: SAX_KEY_SPECS,
    trumpet: BRASS_3_SPECS,
    horn: HORN_SPECS,
    trombone: TROMBONE_SPECS,
    euph: BRASS_4_SPECS,
    tuba: BRASS_4_SPECS,
    bells: [],
    bassguitar: [],
  };

  const EXTRA_KEY_ALIASES = {
    flute: { Tb: 'B♭ Thumb Lever (Briccialdi)', Gs: 'LH Pinky G♯ Lever', Eb: 'RH Pinky E♭ Key', RCs: 'Low C♯ Roller' },
    oboe: { Fork: 'Forked F', RCs: 'RH Pinky Low C♯' },
    bassoon: { 'LC#': 'LH Thumb Low C♯' },
  };

  const KEY_DISPLAY_NAMES = Object.fromEntries(
    Object.entries(KEY_SPECS).map(([id, specs]) => {
      const map = { ...(EXTRA_KEY_ALIASES[id] || {}) };
      for (const [code, , name] of specs) map[code] = name;
      return [id, map];
    })
  );
  for (let m = 55; m <= 84; m++) {
    const nm = midiToName(m, true);
    KEY_DISPLAY_NAMES.bells[nm] = prettyNote(nm) + ' Bar';
  }
  for (const st of BASS_STRINGS_5) {
    for (let f = 0; f <= 12; f++) {
      KEY_DISPLAY_NAMES.bassguitar[st.name + f] = f === 0 ? `${st.name} string · Open (0)` : `${st.name} string · Fret ${f}`;
    }
  }

  // `code` is exactly the label drawn on the key in the diagram; `keyId` is the key's id in a fingering
  // (so the legend can light up the keys the current note uses).
  function keyLegendFor(instId, opts = null) {
    if (instId === 'bells') {
      return [{ code: 'G3–C6', name: 'Keyboard Percussion Bars (Strike center)', group: 'Bars', keyId: '' }];
    }
    if (instId === 'bassguitar') {
      const is5 = opts && Number(opts.strings) === 5;
      const items = [
        { code: 'G', name: '1st String (High G · written G3)', group: 'Strings (top to bottom)', keyId: '' },
        { code: 'D', name: '2nd String (D · written D3)', group: 'Strings (top to bottom)', keyId: '' },
        { code: 'A', name: '3rd String (A · written A2)', group: 'Strings (top to bottom)', keyId: '' },
        { code: 'E', name: '4th String (Low E · written E2)', group: 'Strings (top to bottom)', keyId: '' },
      ];
      if (is5) items.push({ code: 'B', name: '5th String (Low B · written B1)', group: 'Strings (top to bottom)', keyId: '' });
      items.push(
        { code: '0', name: 'Open String (pluck without fretting)', group: 'Fretboard', keyId: '' },
        { code: '1–12', name: 'Fret Number (dots mark frets 3, 5, 7, 9, and 12)', group: 'Fretboard', keyId: '' },
      );
      return items;
    }
    let specs = KEY_SPECS[instId] || [];
    if ((instId === 'euph' || instId === 'tuba') && opts && Number(opts.valves) === 3) specs = BRASS_3_SPECS;
    return specs.map(([keyId, displayCode, name, group]) => ({ code: displayCode, name, group, keyId }));
  }

  function groupFingerSpan(prefix, set) {
    const f1 = set.has(prefix + '1');
    const f2 = set.has(prefix + '2');
    const f3 = set.has(prefix + '3');
    const tag = prefix === 'L' ? 'LH' : 'RH';
    // The diagrams number the right hand 4–6 (fingers counted down the instrument), so the words do too.
    const n = k => k + (prefix === 'L' ? 0 : 3);
    if (f1 && f2 && f3) return `${tag} ${n(1)}–${n(3)}`;
    if (f1 && f2) return `${tag} ${n(1)}–${n(2)}`;
    if (f2 && f3) return `${tag} ${n(2)}–${n(3)}`;
    if (f1 && f3) return `${tag} ${n(1)} & ${n(3)}`;
    if (f1) return `${tag} ${n(1)}`;
    if (f2) return `${tag} ${n(2)}`;
    if (f3) return `${tag} ${n(3)}`;
    return '';
  }

  function formatKeysReadable(instId, keys) {
    const arr = (Array.isArray(keys) ? keys : []).filter(Boolean).map(String);
    if (!arr.length) {
      if (instId === 'horn') return 'Open (F side)';
      if (instId === 'trumpet' || instId === 'euph' || instId === 'tuba') return 'Open (no valves)';
      if (instId === 'trombone') return 'None selected';
      return 'Open';
    }
    const names = KEY_DISPLAY_NAMES[instId] || {};
    if (instId === 'bells') {
      return arr.map(k => names[k] || (prettyNote(k) + ' Bar')).join(' · ');
    }
    if (instId === 'bassguitar') {
      return arr.map(k => {
        if (names[k]) return names[k];
        const m = /^([EADGB])(\d+)$/.exec(k);
        if (!m) return k;
        return Number(m[2]) === 0 ? `${m[1]} string · Open (0)` : `${m[1]} string · Fret ${m[2]}`;
      }).join(' · ');
    }
    if (instId === 'trumpet' || instId === 'euph' || instId === 'tuba') {
      const valves = arr.filter(k => /^[1-4]$/.test(k)).sort();
      if (valves.length === 1) return 'Valve ' + valves[0];
      if (valves.length > 1) return 'Valves ' + valves.join('–');
    }
    if (instId === 'horn') {
      const parts = [];
      if (arr.includes('T')) parts.push(names.T || 'B♭ Thumb Trigger');
      const valves = arr.filter(k => /^[1-3]$/.test(k)).sort();
      if (valves.length === 1) parts.push('Valve ' + valves[0]);
      else if (valves.length > 1) parts.push('Valves ' + valves.join('–'));
      return parts.join(' · ') || 'Open (F side)';
    }
    if (instId === 'trombone') {
      const parts = [];
      if (arr.includes('T')) parts.push(names.T || 'F-Attachment Trigger');
      arr.filter(k => k !== 'T').forEach(k => parts.push(names[k] || ('Slide Pos ' + k.replace(/^pos/i, ''))));
      return parts.join(' · ');
    }

    const set = new Set(arr);
    // Clarinet: the E/B pinky key closes the F/C pad by itself. The chart draws that pad down,
    // but the written text shouldn't tell students to press a second pinky key.
    if ((instId === 'clarinet' || instId === 'bassclar') && (set.has('LE') || set.has('RE'))) set.delete('RF');
    const consumed = new Set();
    const parts = [];
    const pushCode = k => {
      if (set.has(k) && !consumed.has(k)) {
        consumed.add(k);
        parts.push(names[k] || k);
      }
    };

    // Lead with octave/register/flick/thumb keys in natural playing order
    ['Reg', 'Oct', 'I', 'II', 'W', 'd', 'b', 'a', 'T', 'TBb', 'LCs', 'LD', 'A'].forEach(k => {
      if (k === 'LCs' && (instId === 'clarinet' || instId === 'bassclar' || instId === 'altosax' || instId === 'tenorsax' || instId === 'barisax')) return;
      pushCode(k);
    });
    if ((instId === 'clarinet' || instId === 'bassclar') && set.has('Gs')) pushCode('Gs');

    if (set.has('L1h')) pushCode('L1h');
    const lhSpan = groupFingerSpan('L', set);
    if (lhSpan) parts.push(lhSpan);
    ['L1', 'L2', 'L3'].forEach(k => consumed.add(k));

    const rhSpan = groupFingerSpan('R', set);
    if (rhSpan) parts.push(rhSpan);
    ['R1', 'R2', 'R3'].forEach(k => consumed.add(k));

    // LH palm / table / pinky keys
    ['PD', 'PEb', 'PF', 'Bis', 'Gs', 'LG#', 'LF', 'LEb', 'LE', 'LFs', 'LCs', 'LB', 'LBb'].forEach(pushCode);

    // RH side / thumb / pinky / roller keys
    const specs = KEY_SPECS[instId] || [];
    specs.forEach(([code]) => pushCode(code));
    arr.forEach(pushCode);
    return parts.join(' · ');
  }

  // ==================== FINGERING SVG RENDERING ====================
  // Pressed keys are solid blue (green when newly pressed in "Show transitions"); open keys are a soft gray
  // with a thin outline, so the pressed ones stand out at a glance. shadow = the small drop shadow under each key.
  const MAIN_HOLES = new Set(['L1', 'L2', 'L3', 'R1', 'R2', 'R3', '1', '2', '3', '4', 'T']);
  function svgStyleFor(keyId, activeSet, prevSet, showDiff, printMode) {
    const isNow = activeSet.has(keyId);
    const wasPrev = prevSet && prevSet.has(keyId);
    if (printMode) {
      if (isNow) return { fill: '#000000', stroke: '#000000', text: '#ffffff', dash: '', shadow: 0, sw: 1.7 };
      // Keep main tone holes / valves crisp dark, and unpressed side/pinky keys thinner & softer
      // so solid black pressed keys pop instantly without visual clutter.
      if (MAIN_HOLES.has(keyId)) return { fill: '#ffffff', stroke: '#1e293b', text: '#1e293b', dash: '', shadow: 0, sw: 1.25 };
      return { fill: '#ffffff', stroke: '#64748b', text: '#475569', dash: '', shadow: 0, sw: 0.9 };
    }
    if (showDiff && prevSet) {
      if (isNow && !wasPrev) return { fill: '#16a34a', stroke: '#15803d', text: '#ffffff', dash: '', shadow: 0.22, sw: 1.6 };
      if (!isNow && wasPrev) return { fill: '#ffffff', stroke: '#94a3b8', text: '#64748b', dash: 'stroke-dasharray="4 3"', shadow: 0, sw: 1.6 };
    }
    if (isNow) return { fill: '#3b6cf6', stroke: '#2a55d6', text: '#ffffff', dash: '', shadow: 0.22, sw: 1.6 };
    return { fill: '#ffffff', stroke: '#9aa4b8', text: '#334155', dash: '', shadow: 0.08, sw: 1.4 };
  }
  const SVG_FONT = 'font-family="-apple-system, BlinkMacSystemFont, \'Segoe UI\', Helvetica, Arial, sans-serif"';

  function svgPad(instId, type, coords, keyId, label, activeSet, prevSet, showDiff, interactive, onToggleAttr, printMode) {
    const st = svgStyleFor(keyId, activeSet, prevSet, showDiff, printMode);
    const attr = interactive ? ` ${onToggleAttr}="${keyId}" style="cursor:pointer"` : '';
    const isHalf = (keyId === 'L1' && activeSet.has('L1h'));
    const keyName = (KEY_DISPLAY_NAMES[instId] && KEY_DISPLAY_NAMES[instId][keyId]) || '';
    const titleTag = keyName ? `<title>${escSvg(keyName)}</title>` : '';
    let shape = '';
    let tx = 0, ty = 0;
    const lblStr = String(label || '');
    // Larger, bolder numerals for single-character valve/position/trigger labels so they stay crisp on stands.
    let fs = lblStr.length > 2 ? 11 : (lblStr.length === 1 ? 15 : 12);
    const shadow = st.shadow ? `fill="#0f172a" fill-opacity="${st.shadow}"` : '';

    if (type === 'circle') {
      const [cx, cy, r] = coords;
      fs = Math.min(fs, Math.max(8, Math.round(r * (lblStr.length > 2 ? 0.95 : 1.15))));
      tx = cx; ty = cy + fs * 0.36;
      const under = shadow ? `<circle cx="${cx}" cy="${cy + 1.5}" r="${r}" ${shadow}/>` : '';
      if (isHalf) {
        const halfFill = printMode ? '#000000' : '#3b6cf6';
        shape = (printMode ? '' : `<circle cx="${cx}" cy="${cy + 1.5}" r="${r}" fill="#0f172a" fill-opacity="0.12"/>`)
          + `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#ffffff" stroke="${halfFill}" stroke-width="1.8"/>`
          + `<path d="M ${cx - r} ${cy} A ${r} ${r} 0 0 0 ${cx + r} ${cy} Z" fill="${halfFill}"/>`;
      } else {
        shape = under + `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${st.fill}" stroke="${st.stroke}" stroke-width="${st.sw}" ${st.dash}/>`;
      }
    } else {
      const [x, y, w, h, rx = 6] = coords;
      tx = x + w / 2; ty = y + h / 2 + fs * 0.36;
      const under = shadow ? `<rect x="${x}" y="${y + 1.5}" width="${w}" height="${h}" rx="${rx}" ${shadow}/>` : '';
      shape = under + `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${st.fill}" stroke="${st.stroke}" stroke-width="${st.sw}" ${st.dash}/>`;
    }

    const txtColor = isHalf ? '#000000' : st.text;
    const lbl = label ? `<text x="${tx}" y="${ty}" text-anchor="middle" font-size="${fs}" font-weight="700" ${SVG_FONT} fill="${txtColor}" pointer-events="none">${label}</text>` : '';
    return `<g${attr}>${titleTag}${shape}${lbl}</g>`;
  }

  // fill: grow to fill the box it sits in (both ways, keeping its shape) instead of a fixed pixel size.
  // Band Scales uses it for the big diagram panel, which takes the panel's full height.
  // vb = a viewBox [x, y, w, h] when the drawing doesn't start at 0,0 (W × H is then its size in px).
  function svgOpen(W, H, scalePx, fill, vb) {
    const sizing = fill
      ? 'width="100%" height="100%" style="width:100%;height:100%;'
      : `width="${Math.round(W * scalePx)}" style="height:auto;`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb ? vb.join(' ') : `0 0 ${W} ${H}`}" ${sizing}background:#ffffff;border-radius:10px;display:block">`;
  }

  function renderFingeringSVG(instId, keysArray = [], opts = {}) {
    const {
      fill = false,
      valves: valveCount = 4,
      trigger = true,
      prevKeys = null,
      showDiff = false,
      interactive = false,
      size = 'md',
      onToggleAttr = 'data-key',
      stick = '',
      print = false,
    } = opts || {};

    const activeSet = new Set(Array.isArray(keysArray) ? keysArray : []);
    const prevSet = showDiff && Array.isArray(prevKeys) ? new Set(prevKeys) : null;
    const keyPad = (type, coords, id, lbl) => svgPad(instId, type, coords, id, lbl, activeSet, prevSet, showDiff, interactive, onToggleAttr, print);
    const scalePx = size === 'sm' ? 0.78 : size === 'lg' ? 1.18 : 1;
    // Woodwinds: drawn as the instrument (band-woodwind-art.js). labels: false = hole numbers only, for
    // small printed diagrams.
    const ww = window.BAND_WW_ART;
    if (ww && ww.has(instId)) {
      const specs = KEY_SPECS[instId] || [];
      const spec = id => specs.find(k => k[0] === id);
      const names = KEY_DISPLAY_NAMES[instId] || {};
      return ww.draw(instId, {
        active: activeSet,
        labels: opts && opts.labels,
        print,
        font: SVG_FONT,
        hasKey: id => !!spec(id),
        style: id => svgStyleFor(id, activeSet, prevSet, showDiff, print),
        attr: id => (interactive ? ` ${onToggleAttr}="${id}" style="cursor:pointer"` : ''),
        title: id => (names[id] ? `<title>${escSvg(names[id])}</title>` : ''),
        code: id => escSvg((spec(id) || [])[1] || ''),
        open: (vb, W, H) => svgOpen(W, H, scalePx, fill, vb),
      });
    }
    const hasTrigger = trigger !== false;

    if (instId === 'trumpet' || instId === 'euph' || instId === 'tuba') {
      const has4 = instId !== 'trumpet' && Number(valveCount) !== 3;
      const W = has4 ? 220 : 185, H = 140;
      const valves = has4 ? ['1', '2', '3', '4'] : ['1', '2', '3'];
      const out = [svgOpen(W, H, scalePx, fill)];
      out.push(`<line x1="20" y1="62" x2="${W - 20}" y2="62" stroke="${print ? '#000000' : '#cbd5e1'}" stroke-width="${print ? 2.5 : 4}" stroke-linecap="round"/>`);
      valves.forEach((v, i) => {
        const cx = 44 + i * 44;
        out.push(keyPad('circle', [cx, 62, 17], v, v));
      });
      if (!activeSet.size) {
        out.push(print
          ? `<text x="${W / 2}" y="102" text-anchor="middle" font-size="14" font-weight="800" ${SVG_FONT} fill="#000000">0</text>`
          : `<text x="${W / 2}" y="106" text-anchor="middle" font-size="12" font-weight="600" fill="#475569">Open (no valves)</text>`);
      }
      out.push('</svg>');
      return out.join('');
    }

    // trigger: false = a horn or trombone without one (single F horn, straight trombone): no trigger key drawn.
    if (instId === 'horn') {
      const W = 225, H = 140;
      const bbSide = activeSet.has('T');
      const out = [svgOpen(W, H, scalePx, fill)];
      if (hasTrigger) {
        out.push(keyPad('rect', [16, 40, 36, 36, 8], 'T', 'T'));
        out.push(`<text x="34" y="94" text-anchor="middle" font-size="12" font-weight="${print ? 700 : 500}" ${SVG_FONT} fill="${print ? '#000000' : '#64748b'}">B♭ Trig</text>`);
      }
      ['1', '2', '3'].forEach((v, i) => out.push(keyPad('circle', [(hasTrigger ? 92 : 69) + i * 44, 58, 17], v, v)));
      if (hasTrigger && !print) {
        out.push(`<rect x="44" y="108" width="138" height="22" rx="11" fill="${bbSide ? '#dbeafe' : '#f1f5f9'}"/>`);
        out.push(`<text x="113" y="123" text-anchor="middle" font-size="12" font-weight="700" ${SVG_FONT} fill="${bbSide ? '#1e40af' : '#334155'}">${bbSide ? 'B♭ Side (Trigger)' : 'F Side (Open)'}</text>`);
      }
      out.push('</svg>');
      return out.join('');
    }

    if (instId === 'trombone') {
      const W = 290, H = 145;
      const out = [svgOpen(W, H, scalePx, fill)];
      if (hasTrigger) {
        out.push(keyPad('rect', [12, 16, 42, 28, 7], 'T', 'T'));
        out.push(`<text x="62" y="34" font-size="12" font-weight="${print ? 700 : 600}" ${SVG_FONT} fill="${print ? '#000000' : '#475569'}">F-Trigger</text>`);
      }
      if (print) {
        // Classic trombone slide track (positions 1–7) with bold active block so it reads as a slide, not 7 valves.
        out.push(`<rect x="16" y="68" width="258" height="12" rx="6" fill="#ffffff" stroke="#000000" stroke-width="1.8"/>`);
        out.push(`<line x1="138" y1="48" x2="138" y2="102" stroke="#000000" stroke-width="1.6" stroke-dasharray="3 3"/>`);
        out.push(`<text x="138" y="43" text-anchor="middle" font-size="11" font-weight="700" ${SVG_FONT} fill="#000000">Bell</text>`);
        for (let p = 1; p <= 7; p++) {
          const cx = 28 + (p - 1) * 37;
          const on = activeSet.has('pos' + p);
          if (on) {
            out.push(`<rect x="${cx - 15}" y="58" width="30" height="32" rx="6" fill="#000000" stroke="#000000" stroke-width="1.8"/>`);
            out.push(`<text x="${cx}" y="79" text-anchor="middle" font-size="16" font-weight="800" ${SVG_FONT} fill="#ffffff">${p}</text>`);
          } else {
            out.push(`<line x1="${cx}" y1="62" x2="${cx}" y2="86" stroke="#000000" stroke-width="1.4"/>`);
            out.push(`<text x="${cx}" y="102" text-anchor="middle" font-size="12" font-weight="700" ${SVG_FONT} fill="#000000">${p}</text>`);
          }
        }
      } else {
        out.push(`<line x1="20" y1="74" x2="270" y2="74" stroke="#cbd5e1" stroke-width="5" stroke-linecap="round"/>`);
        // Bell-rim landmark between positions 3 and 4
        out.push(`<line x1="138" y1="48" x2="138" y2="104" stroke="#e76f51" stroke-width="1.6" stroke-dasharray="3 3"/>`);
        out.push(`<text x="138" y="44" text-anchor="middle" font-size="12" font-weight="700" fill="#c2410c">Bell Rim</text>`);
        for (let p = 1; p <= 7; p++) {
          const cx = 28 + (p - 1) * 37;
          out.push(keyPad('circle', [cx, 74, 15], 'pos' + p, String(p)));
        }
      }
      out.push('</svg>');
      return out.join('');
    }

    if (instId === 'bells') {
      const W = 524, H = 138;
      const naturals = [];
      const accidentals = [];
      let wIdx = 0;
      for (let m = 55; m <= 84; m++) {
        const pc = m % 12;
        const name = midiToName(m, true);
        const isBlack = [1, 3, 6, 8, 10].includes(pc);
        if (!isBlack) {
          naturals.push({ midi: m, name, x: 10 + wIdx * 28 });
          wIdx++;
        } else {
          accidentals.push({ midi: m, name, x: 10 + (wIdx - 0.34) * 28 });
        }
      }
      const out = [svgOpen(W, H, scalePx, fill)];
      naturals.forEach(k => {
        const on = activeSet.has(k.name);
        const attr = interactive ? ` ${onToggleAttr}="${k.name}" style="cursor:pointer"` : '';
        out.push(`<g${attr}><title>${escSvg(prettyNote(k.name) + ' Bar')}</title>`);
        out.push(`<rect x="${k.x.toFixed(1)}" y="14" width="25" height="94" rx="3" fill="${on ? (print ? '#000000' : '#2563eb') : (print ? '#ffffff' : '#f8fafc')}" stroke="${print ? '#000000' : '#334155'}" stroke-width="1.3"/>`);
        if (on || k.name[0] === 'C') {
          out.push(`<text x="${(k.x + 12.5).toFixed(1)}" y="101" text-anchor="middle" font-size="12" font-weight="700" fill="${on ? '#ffffff' : (print ? '#000000' : '#64748b')}" pointer-events="none">${prettyNote(k.name)}</text>`);
        }
        if (on && stick) {
          out.push(`<circle cx="${(k.x + 12.5).toFixed(1)}" cy="74" r="9" fill="${print ? '#ffffff' : '#1d2330'}" pointer-events="none"/>`);
          out.push(`<text x="${(k.x + 12.5).toFixed(1)}" y="78" text-anchor="middle" font-size="12" font-weight="800" fill="${print ? '#000000' : '#ffffff'}" pointer-events="none">${stick}</text>`);
        }
        out.push('</g>');
      });
      accidentals.forEach(k => {
        const on = activeSet.has(k.name);
        const attr = interactive ? ` ${onToggleAttr}="${k.name}" style="cursor:pointer"` : '';
        out.push(`<g${attr}><title>${escSvg(prettyNote(k.name) + ' Bar')}</title>`);
        out.push(`<rect x="${k.x.toFixed(1)}" y="14" width="18" height="58" rx="2.5" fill="${on ? (print ? '#000000' : '#2563eb') : (print ? '#1e293b' : '#1e293b')}" stroke="#000000" stroke-width="${on && print ? 2 : 1}"/>`);
        if (on && print) {
          // High-contrast white target marker so active black bars never invert/disappear on B&W copiers.
          out.push(`<circle cx="${(k.x + 9).toFixed(1)}" cy="46" r="6" fill="#ffffff" stroke="#000000" stroke-width="1.2" pointer-events="none"/>`);
        }
        if (on && stick) {
          out.push(`<text x="${(k.x + 9).toFixed(1)}" y="64" text-anchor="middle" font-size="12" font-weight="800" fill="#ffffff" pointer-events="none">${stick}</text>`);
        }
        out.push('</g>');
      });
      out.push(`<text x="${W / 2}" y="128" text-anchor="middle" font-size="12" fill="${print ? '#000000' : '#64748b'}">2.5-Octave Concert Bells (G3–C6)${stick ? ' · Sticking: ' + stick : ''}</text>`);
      out.push('</svg>');
      return out.join('');
    }

    if (instId === 'bassguitar') {
      const hasB = [...activeSet, ...(prevSet || [])].some(k => /^B\d+$/.test(k));
      const is5 = Number(opts?.strings) === 5 || hasB;
      const strNames = is5 ? ['G', 'D', 'A', 'E', 'B'] : ['G', 'D', 'A', 'E'];
      const strWidths = is5 ? [1.2, 1.7, 2.2, 2.8, 3.4] : [1.2, 1.8, 2.4, 3.0];
      const W = 384;
      const H = is5 ? 156 : 138;
      const topY = 20;
      const rowGap = is5 ? 22 : 24;
      const botY = topY + (strNames.length - 1) * rowGap;
      const openX = 34;
      const nutX = 48;
      const nutW = 5;
      const fretStart = nutX + nutW;
      const fretW = 26.5;
      const boardW = fretW * 12;
      const boardEnd = fretStart + boardW;
      const out = [svgOpen(W, H, scalePx, fill)];

      // Fretboard background & nut
      out.push(`<rect x="${fretStart}" y="${topY - 8}" width="${boardW.toFixed(1)}" height="${(botY - topY + 16)}" rx="4" fill="${print ? '#ffffff' : '#f8fafc'}" stroke="${print ? '#000000' : '#cbd5e1'}" stroke-width="1.2"/>`);
      out.push(`<rect x="${nutX}" y="${topY - 8}" width="${nutW}" height="${(botY - topY + 16)}" rx="1.5" fill="${print ? '#000000' : '#334155'}"/>`);

      // Fret wires & inlay markers (3, 5, 7, 9, double dot at 12)
      const midY = (topY + botY) / 2;
      for (let f = 1; f <= 12; f++) {
        const fx = fretStart + f * fretW;
        out.push(`<line x1="${fx.toFixed(1)}" y1="${topY - 8}" x2="${fx.toFixed(1)}" y2="${botY + 8}" stroke="${print ? '#475569' : '#cbd5e1'}" stroke-width="${f === 12 ? 1.8 : 1.2}"/>`);
        const cx = fx - fretW / 2;
        if (f === 3 || f === 5 || f === 7 || f === 9) {
          out.push(`<circle cx="${cx.toFixed(1)}" cy="${midY.toFixed(1)}" r="3.4" fill="${print ? '#94a3b8' : '#cbd5e1'}"/>`);
        } else if (f === 12) {
          out.push(`<circle cx="${cx.toFixed(1)}" cy="${(midY - rowGap * 0.65).toFixed(1)}" r="3.2" fill="${print ? '#94a3b8' : '#cbd5e1'}"/>`);
          out.push(`<circle cx="${cx.toFixed(1)}" cy="${(midY + rowGap * 0.65).toFixed(1)}" r="3.2" fill="${print ? '#94a3b8' : '#cbd5e1'}"/>`);
        }
        const isMark = f === 3 || f === 5 || f === 7 || f === 9 || f === 12;
        out.push(`<text x="${cx.toFixed(1)}" y="${(botY + 24).toFixed(1)}" text-anchor="middle" font-size="12.5" font-weight="${isMark ? 800 : 600}" ${SVG_FONT} fill="${print ? '#000000' : (isMark ? '#334155' : '#94a3b8')}">${f}</text>`);
      }

      // Strings (G–D–A–E[, B] top to bottom, matching bass TAB)
      strNames.forEach((sn, idx) => {
        const sy = topY + idx * rowGap;
        out.push(`<text x="14" y="${(sy + 4.5).toFixed(1)}" text-anchor="middle" font-size="14" font-weight="800" ${SVG_FONT} fill="${print ? '#000000' : '#334155'}">${sn}</text>`);
        out.push(`<line x1="${nutX + nutW}" y1="${sy}" x2="${boardEnd.toFixed(1)}" y2="${sy}" stroke="${print ? '#000000' : '#64748b'}" stroke-width="${strWidths[idx]}"/>`);
      });

      // Active & transition dots (plus clickable positions if interactive)
      const dotR = is5 ? 10.2 : 11.2;
      const shownKeys = new Set([...activeSet, ...(prevSet || [])]);
      strNames.forEach((sn, idx) => {
        const sy = topY + idx * rowGap;
        for (let f = 0; f <= 12; f++) {
          const id = sn + f;
          const isShown = shownKeys.has(id);
          if (!isShown && !interactive) continue;
          const cx = f === 0 ? openX : (fretStart + (f - 0.5) * fretW);
          if (isShown) {
            out.push(keyPad('circle', [cx, sy, dotR], id, String(f)));
          } else {
            const attr = ` ${onToggleAttr}="${id}" style="cursor:pointer"`;
            const title = KEY_DISPLAY_NAMES.bassguitar[id] ? `<title>${escSvg(KEY_DISPLAY_NAMES.bassguitar[id])}</title>` : '';
            out.push(`<g${attr}>${title}<circle cx="${cx.toFixed(1)}" cy="${sy}" r="${dotR}" fill="transparent"/></g>`);
          }
        }
      });

      const label = is5 ? '5-String Bass (B–E–A–D–G)' : '4-String Bass (E–A–D–G)';
      out.push(`<text x="${W / 2}" y="${H - 6}" text-anchor="middle" font-size="11.5" ${SVG_FONT} fill="#64748b">${label}</text>`);
      out.push('</svg>');
      return out.join('');
    }

    return '';
  }

  // ==================== SELF-TEST ====================
  function verifyAll() {
    const errors = [];
    let totalChecks = 0;
    const patternIds = Object.keys(PATTERNS);
    for (const ins of INSTRUMENTS) {
      const notes = allNotesFor(ins.id);
      totalChecks++;
      if (!notes.length) errors.push(`${ins.id}: allNotesFor empty`);
      for (const ck of CONCERT_KEYS) {
        for (const st of SCALE_TYPES) {
          const mode = st.id;
          const wk = writtenKeyFor(ins.id, ck, mode);
          totalChecks++;
          if (!wk || !wk.written || !wk.keySig || !KEY_SIG_SPELLING[wk.keySig]) errors.push(`${ins.id} ${ck} ${mode}: bad writtenKeyFor`);
          for (const pat of patternIds) {
            const seq = scaleFor(ins.id, ck, mode, pat);
            totalChecks++;
            if (!seq.length) {
              errors.push(`${ins.id} ${ck} ${mode} ${pat}: empty scale`);
              continue;
            }
            for (const item of seq) {
              totalChecks++;
              if (!item.entry || !Array.isArray(item.entry.keys)) {
                errors.push(`${ins.id} ${ck} ${mode} ${pat}: missing entry for ${item.note} (${item.writtenMidi})`);
              }
            }
          }
        }
      }
    }
    return { ok: errors.length === 0, totalChecks, errors };
  }

  window.BAND_FING = {
    INSTRUMENTS,
    BY_ID,
    CONCERT_KEYS,
    PATTERNS,
    SCALE_TYPES,
    KEY_NAMES: KEY_DISPLAY_NAMES,
    scaleLabel,
    prettyNote,
    prettyKey,
    parseNoteStep,
    writtenKeyFor,
    scaleFor,
    canTwoOctave,
    octavesFor,
    ascendingUnique,
    allNotesFor,
    formatKeysReadable,
    keyLegendFor,
    renderVexStaff,
    renderStaffSVG,
    renderFingeringSVG,
    enharmonicName,
    verifyAll,
  };
})();
