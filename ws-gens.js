'use strict';
/* Interactive worksheets: question generators, one per concept. Each is gen(r, opts) -> list of finished
   questions, where r is the seeded random helper from WS.rng. Add a concept by adding one entry to WS.GENS.
   Answers for typed questions are stored in plain letters ("F#", "Bb"); the screen shows ♯ and ♭. */
var WS = globalThis.WS || (globalThis.WS = {});

// Where each clef's staff sits, as [lowest, highest] note (letter + octave), used to pick readable notes.
WS.CLEF_RANGE = { treble: [['E', 4], ['F', 5]], bass: [['G', 2], ['A', 3]], alto: [['F', 3], ['G', 4]], tenor: [['D', 3], ['E', 4]] };
const wsAbs = (l, oct) => oct * 7 + WS.LETTERS.indexOf(l);
const wsFromAbs = a => ({ l: WS.LETTERS[((a % 7) + 7) % 7], acc: 0, oct: Math.floor(a / 7) });

// A choice question. The wrong answers are de-duplicated and shuffled; the right one lands anywhere.
function wsChoice(r, prompt, right, wrongs, extra) {
  const seen = new Set([right]), opts = [right];
  for (const w of r.shuffle(wrongs)) if (!seen.has(w) && opts.length < 4) { seen.add(w); opts.push(w); }
  const order = r.shuffle(opts);
  return Object.assign({ type: 'choice', prompt, options: order, answer: order.indexOf(right) }, extra);
}
const wsClefFor = (r, o) => !o.clef || o.clef === 'mixed' ? r.pick(['treble', 'bass']) : o.clef;
const wsCount = (o, d) => Math.max(1, Math.min(30, o.count || d));

// ---------- note names: "Name this note."
function wsGenNoteNames(r, o) {
  const out = [], n = wsCount(o, 8);
  let last = '';
  for (let tries = 0; out.length < n && tries < n * 20; tries++) {
    const clef = wsClefFor(r, o), [lo, hi] = WS.CLEF_RANGE[clef], pad = o.ledger ? 2 : 0;
    const note = wsFromAbs(r.int(wsAbs(lo[0], lo[1]) - pad, wsAbs(hi[0], hi[1]) + pad));
    if (o.accidentals && r() < 0.5) note.acc = r.pick([-1, 1]);
    const key = clef + WS.name(note) + note.oct;
    if (key === last) continue;
    last = key;
    out.push({ type: 'noteName', accidentals: !!o.accidentals, prompt: 'Name this note.', notation: { clef, notes: [[note]] },
      answer: WS.name(note), explain: 'It is ' + WS.name(note) + '.' });
  }
  return out;
}

// ---------- key signatures: signature -> key, and key -> how many sharps or flats
function wsGenKeySigs(r, o) {
  const out = [], n = wsCount(o, 6), max = Math.max(1, Math.min(7, o.maxAccidentals || 4)), minor = !!o.minor;
  const word = minor ? 'minor' : 'major', kinds = o.kinds && o.kinds.length ? o.kinds : ['key', 'count'];
  let last = null;
  for (let i = 0; i < n; i++) {
    let f; do { f = r.int(-max, max); } while (f === last && max > 1);
    last = f;
    const key = WS.keyOf(f, minor), kind = kinds[i % kinds.length];
    const near = [f - 1, f + 1, f - 2, f + 2, -f].filter(x => x >= -7 && x <= 7 && x !== f);
    if (kind === 'key') {
      out.push(wsChoice(r, 'What ' + word + ' key has this key signature?', key, near.map(x => WS.keyOf(x, minor)),
        { notation: { clef: wsClefFor(r, o), keySig: WS.keyOf(f, false) }, explain: WS.sigWords(f) + ' = ' + key + ' ' + word + '.' }));
    } else {
      out.push(wsChoice(r, 'How many sharps or flats does ' + key + ' ' + word + ' have?', WS.sigWords(f), near.map(WS.sigWords),
        { explain: key + ' ' + word + ' has ' + WS.sigWords(f) + '.' }));
    }
  }
  return out;
}

// ---------- intervals: name the interval, or write the note above
function wsIntervalPool(o) {
  const qs = o.qualities && o.qualities.length ? o.qualities : ['M', 'm', 'P'], nums = o.numbers && o.numbers.length ? o.numbers : [2, 3, 4, 5, 6, 7, 8];
  const pool = [];
  for (const num of nums) for (const q of qs) if (WS.IV_PERFECT[num - 1] ? q === 'P' : q !== 'P') pool.push([num, q]);
  return pool;
}
function wsGenIntervals(r, o) {
  const out = [], n = wsCount(o, 6), pool = wsIntervalPool(o), kinds = o.kinds && o.kinds.length ? o.kinds : ['identify', 'build'];
  if (!pool.length) return out;
  // Only one interval ticked (say just 4ths): wrong answers come from all the intervals instead.
  const names = pool.length > 1 ? pool : wsIntervalPool({ numbers: [2, 3, 4, 5, 6, 7, 8] });
  for (let tries = 0, i = 0; out.length < n && tries < n * 30; tries++) {
    const [num, q] = r.pick(pool), clef = wsClefFor(r, o), [lo] = WS.CLEF_RANGE[clef];
    const low = wsFromAbs(r.int(wsAbs(lo[0], lo[1]), wsAbs(lo[0], lo[1]) + 7));
    if (r() < 0.3) low.acc = r.pick([-1, 1]);
    const high = WS.above(low, num - 1, WS.ivSemis(num, q));
    if (!high) continue;
    const kind = kinds[i % kinds.length], label = WS.ivWords(num, q);
    if (kind === 'identify') {
      const style = r() < 0.5 ? [[low, high]] : [[low], [high]];   // stacked or one after the other
      out.push(wsChoice(r, 'Name this interval.', label, names.map(p => WS.ivWords(p[0], p[1])),
        { notation: { clef, notes: style }, explain: WS.name(low) + ' up to ' + WS.name(high) + ' is a ' + label + '.' }));
    } else {
      out.push({ type: 'noteName', accidentals: true, prompt: 'Write the note a ' + label + ' above ' + WS.name(low) + '.',
        notation: { clef, notes: [[low]] }, answer: WS.name(high), explain: 'A ' + label + ' above ' + WS.name(low) + ' is ' + WS.name(high) + '.' });
    }
    i++;
  }
  return out;
}

// ---------- triads: kind of triad from notation, or which notes spell it
WS.TRIADS = { major: [4, 7], minor: [3, 7], diminished: [3, 6], augmented: [4, 8] };
WS.triad = (root, quality) => {
  const [a, b] = WS.TRIADS[quality], third = WS.above(root, 2, a), fifth = WS.above(root, 4, b);
  return third && fifth ? [root, third, fifth] : null;
};
const wsCap = s => s[0].toUpperCase() + s.slice(1);
function wsGenTriads(r, o) {
  const out = [], n = wsCount(o, 6), quals = o.qualities && o.qualities.length > 1 ? o.qualities : ['major', 'minor'];
  const kinds = o.kinds && o.kinds.length ? o.kinds : ['identify', 'spell'];
  for (let tries = 0, i = 0; out.length < n && tries < n * 30; tries++) {
    const clef = wsClefFor(r, o), [lo] = WS.CLEF_RANGE[clef], quality = r.pick(quals);
    const root = wsFromAbs(r.int(wsAbs(lo[0], lo[1]), wsAbs(lo[0], lo[1]) + 5));
    if (r() < 0.3) root.acc = r.pick([-1, 1]);
    const notes = WS.triad(root, quality);
    if (!notes) continue;
    if (kinds[i % kinds.length] === 'identify') {
      out.push(wsChoice(r, 'What kind of triad is this?', wsCap(quality), quals.map(wsCap),
        { notation: { clef, notes: [notes] }, explain: notes.map(WS.name).join(' ') + ' is a ' + quality + ' triad.' }));
    } else {
      const spell = q => { const t = WS.triad(root, q); return t && t.map(WS.name).join(' '); };
      const right = spell(quality), wrongs = Object.keys(WS.TRIADS).filter(q => q !== quality).map(spell).filter(Boolean);
      if (wrongs.length < 2) continue;
      out.push(wsChoice(r, 'Which notes spell ' + WS.name(root) + ' ' + quality + '?', right, wrongs, { explain: WS.name(root) + ' ' + quality + ' = ' + right + '.' }));
    }
    i++;
  }
  return out;
}

WS.GENS = { noteNames: wsGenNoteNames, keySigs: wsGenKeySigs, intervals: wsGenIntervals, triads: wsGenTriads };

// What a teacher sees when picking a question set (also used for the practice screen).
WS.GEN_INFO = {
  noteNames: { group: 'Notes and keys', label: 'Note names', blurb: 'Name notes on the staff.', opts: { count: 8, clef: 'treble', accidentals: false, ledger: false } },
  keySigs: { group: 'Notes and keys', label: 'Key signatures', blurb: 'Find the key, or count the sharps and flats.', opts: { count: 6, clef: 'mixed', minor: false, maxAccidentals: 4 } },
  intervals: { group: 'Intervals and chords', label: 'Intervals', blurb: 'Name an interval, or write the note above.', opts: { count: 6, clef: 'treble' } },
  triads: { group: 'Intervals and chords', label: 'Triads', blurb: 'Name the kind of triad, or spell it.', opts: { count: 6, clef: 'treble', qualities: ['major', 'minor'] } },
};

// The options each topic offers, as data so the practice page and the builder share one list.
// choices = drop-down of [value, label]; no choices = tick box. A tick box with on/off swaps a whole list.
const WS_CLEFS = [['treble', 'Treble'], ['bass', 'Bass'], ['alto', 'Alto'], ['tenor', 'Tenor'], ['mixed', 'Treble + bass']];
// multi = several tick boxes that make one list (at least one stays ticked).
WS.GEN_FIELDS = {
  noteNames: [{ k: 'clef', label: 'Clef', choices: WS_CLEFS }, { k: 'accidentals', label: 'Include sharps and flats' }, { k: 'ledger', label: 'Ledger lines' }],
  keySigs: [{ k: 'kinds', label: 'Questions', multi: [['key', 'Name the key from the signature'], ['count', 'How many sharps or flats']] },
    { k: 'clef', label: 'Clef', choices: WS_CLEFS }, { k: 'minor', label: 'Minor keys' },
    { k: 'maxAccidentals', label: 'Most sharps or flats', num: true, choices: [[2, '2'], [4, '4'], [7, 'All 7']] }],
  intervals: [{ k: 'kinds', label: 'Questions', multi: [['identify', 'Name the interval'], ['build', 'Write the note above']] },
    { k: 'numbers', label: 'Intervals', num: true, multi: [[2, '2nds'], [3, '3rds'], [4, '4ths'], [5, '5ths'], [6, '6ths'], [7, '7ths'], [8, 'Octaves']] },
    { k: 'qualities', label: 'Kinds', multi: [['M', 'Major'], ['m', 'Minor'], ['P', 'Perfect']] },
    { k: 'clef', label: 'Clef', choices: WS_CLEFS }],
  triads: [{ k: 'kinds', label: 'Questions', multi: [['identify', 'Name the triad'], ['spell', 'Spell the triad']] },
    { k: 'clef', label: 'Clef', choices: WS_CLEFS }, { k: 'qualities', label: 'Include diminished and augmented', on: ['major', 'minor', 'diminished', 'augmented'], off: ['major', 'minor'] }],
};
// Helpers the other question files (ws-gens-*.js) share. On the homework server each file is its own module,
// so they reach these through WS rather than as plain names.
// The kinds of question a set was asked for, keeping only ones it knows (all of them when none are left).
const wsKinds = (o, all) => { const k = (o.kinds || []).filter(x => all.includes(x)); return k.length ? k : all; };
WS.genKit = { choice: wsChoice, abs: wsAbs, fromAbs: wsFromAbs, clefFor: wsClefFor, count: wsCount, cap: wsCap, kinds: wsKinds, CLEFS: WS_CLEFS };

// Read and write one option on an opts object (handles the on/off lists, tick-box lists and numbers).
// For a multi field, v is whether the box is ticked and val is its value; it answers false if that would
// untick the last one (the caller ticks it again).
WS.fieldGet = (f, o) => f.multi ? (o[f.k] && o[f.k].length ? o[f.k] : f.multi.map(c => c[0])) : f.on ? (o[f.k] || f.off).length > f.off.length : o[f.k];
WS.fieldSet = (f, o, v, val) => {
  if (f.multi) {
    const x = f.num ? Number(val) : val, cur = WS.fieldGet(f, o).filter(y => y !== x);
    if (!v && !cur.length) return false;
    o[f.k] = f.multi.map(c => c[0]).filter(y => y === x ? v : cur.includes(y)); // keep the list's own order
    return true;
  }
  o[f.k] = f.on ? (v ? f.on.slice() : f.off.slice()) : f.num ? Number(v) : v;
  return true;
};
