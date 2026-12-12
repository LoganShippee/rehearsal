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
  // extra.why (gv 3 only): a function from a wrong choice to a short reason it is wrong. The reasons are kept next to the
  // choices as hints, and the server shows a student only the one for the choice they picked, once marks are showing.
  const { why, ...rest } = extra || {};
  const q = Object.assign({ type: 'choice', prompt, options: order, answer: order.indexOf(right) }, rest);
  if (why) { const hints = order.map(t => (t === right ? '' : String(why(t) || ''))); if (hints.some(Boolean)) q.hints = hints; }
  return q;
}
const wsClefFor = (r, o) => !o.clef || o.clef === 'mixed' ? r.pick(['treble', 'bass']) : o.clef;
const wsCount = (o, d) => Math.max(1, Math.min(30, o.count || d));

// Helpers for worksheets made since gv: 3 (o.gv >= 3). Older sheets never call them, so their questions stay the same.
// A deck hands out every item once, in a shuffled order, before any comes round again, so a short set of
// questions covers different answers instead of rolling the same one two or three times. A new deck never starts
// with the last item of the old one, except for decks of two (that would make the items strictly alternate,
// and a set that alternates two kinds of question would then always give the same answer to the same kind).
const wsDeck = (r, items) => {
  let pile = [], last;
  const next = () => {
    if (!pile.length) { pile = r.shuffle(items); if (pile.length > 2 && pile[pile.length - 1] === last) pile.unshift(pile.pop()); }
    return last = pile.pop();
  };
  // An item whose question couldn't be built goes back to the bottom, so it still gets its turn in this round.
  next.back = x => { pile.unshift(x); };
  return next;
};
// E♯, B♯, F♭ and C♭ are white keys written as black ones: too fiddly for a first worksheet, so they're skipped.
const wsOdd = n => (n.acc > 0 && (n.l === 'E' || n.l === 'B')) || (n.acc < 0 && (n.l === 'F' || n.l === 'C'));
const wsPickAcc = (r, n) => r.pick([-1, 1].filter(a => !wsOdd({ l: n.l, acc: a })));
const wsArt = s => /^[aeiou]/i.test(s) ? 'an ' : 'a ';   // "a half note", "an eighth note"
// Choices in their natural order (numbers, note lengths) rather than shuffled; the right answer follows.
const wsOrder = (q, rank) => {
  const right = q.options[q.answer], was = q.options.slice(), hints = q.hints;
  q.options = was.slice().sort((a, b) => rank(a) - rank(b)); q.answer = q.options.indexOf(right);
  if (hints) q.hints = q.options.map(t => hints[was.indexOf(t)]);   // hints stay with their choices
  return q;
};

// A question answered with a note name: typed, or (o.pick, "Pick from choices") the same question as multiple
// choice. The wrong choices are the right note moved by [letters, sharps or flats] for each entry of `near`.
function wsNoteQ(r, o, q, note, near) {
  if (!o.pick) return q;
  const i = WS.LETTERS.indexOf(note.l), wrongs = near.map(([d, a]) => ({ l: WS.LETTERS[((i + d) % 7 + 7) % 7], acc: note.acc + a, oct: note.oct }))
    .filter(n => Math.abs(n.acc) <= 1 && !wsOdd(n)).map(WS.name);
  const { type, accidentals, prompt, answer, ...rest } = q;
  return wsChoice(r, prompt, answer, wrongs, rest);
}

// ---------- note names: "Name this note."
function wsGenNoteNames(r, o) {
  const out = [], n = wsCount(o, 8), v3 = o.gv >= 3, letter = v3 ? wsDeck(r, WS.LETTERS) : null;
  let last = '';
  for (let tries = 0; out.length < n && tries < n * 20; tries++) {
    const clef = wsClefFor(r, o), [lo, hi] = WS.CLEF_RANGE[clef], bot = wsAbs(lo[0], lo[1]), top = wsAbs(hi[0], hi[1]);
    // "Only off the staff" (practice after a ledger-line lesson) reaches three ledger lines out and skips every note on the staff.
    const pad = o.ledgerOnly ? 6 : o.ledger ? 2 : 0, ok = a => !o.ledgerOnly || a < bot || a > top;
    let note;
    if (v3) {   // every letter once before any repeats, at whatever height fits the staff
      const L = letter(), spots = [];
      for (let a = bot - pad; a <= top + pad; a++) if (wsFromAbs(a).l === L && ok(a)) spots.push(a);
      if (!spots.length) continue;
      note = wsFromAbs(r.pick(spots));
    } else { const all = []; for (let a = bot - pad; a <= top + pad; a++) if (ok(a)) all.push(a); note = wsFromAbs(r.pick(all)); }
    if (o.accidentals && r() < 0.5) note.acc = v3 ? wsPickAcc(r, note) : r.pick([-1, 1]);
    const key = clef + WS.name(note) + note.oct;
    if (key === last) continue;
    last = key;
    out.push(wsNoteQ(r, o, { type: 'noteName', accidentals: !!o.accidentals, prompt: 'Name this note.', notation: { clef, notes: [[note]] },
      answer: WS.name(note), explain: 'It is ' + WS.name(note) + '.' }, note, [-1, 1, -2, 2, 3].map(d => [d, 0])));
  }
  return out;
}

// ---------- key signatures: signature -> key, and key -> how many sharps or flats
function wsGenKeySigs(r, o) {
  const out = [], n = wsCount(o, 6), max = Math.max(1, Math.min(7, o.maxAccidentals || 4)), minor = !!o.minor;
  const word = minor ? 'minor' : 'major', kinds = o.kinds && o.kinds.length ? o.kinds : ['key', 'count'];
  const fDeck = o.gv >= 3 ? wsDeck(r, Array.from({ length: 2 * max + 1 }, (_, k) => k - max)) : null;
  let last = null;
  for (let i = 0; i < n; i++) {
    let f; if (fDeck) f = fDeck(); else do { f = r.int(-max, max); } while (f === last && max > 1);
    last = f;
    const key = WS.keyOf(f, minor), kind = kinds[i % kinds.length];
    const near = [f - 1, f + 1, f - 2, f + 2, -f].filter(x => x >= -7 && x <= 7 && x !== f);
    if (kind === 'key') {
      out.push(wsChoice(r, 'What ' + word + ' key has this key signature?', key, near.map(x => WS.keyOf(x, minor)),
        { notation: { clef: wsClefFor(r, o), keySig: WS.keyOf(f, false) }, explain: WS.sigWords(f) + ' = ' + key + ' ' + word + '.',
          why: o.gv >= 3 ? t => { const x = near.find(y => WS.keyOf(y, minor) === t); return x === undefined ? '' : t + ' ' + word + ' has ' + WS.sigWords(x) + ', but this signature shows ' + WS.sigWords(f) + '.'; } : null }));
    } else {
      out.push(wsChoice(r, 'How many sharps or flats does ' + key + ' ' + word + ' have?', WS.sigWords(f), near.map(WS.sigWords),
        { explain: key + ' ' + word + ' has ' + WS.sigWords(f) + '.',
          why: o.gv >= 3 ? t => { const x = near.find(y => WS.sigWords(y) === t); return x === undefined ? '' : t + ' is the signature of ' + WS.keyOf(x, minor) + ' ' + word + ', not ' + key + ' ' + word + '.'; } : null }));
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
  const v3 = o.gv >= 3, next = v3 ? wsDeck(r, pool) : () => r.pick(pool);   // gv 3: every interval before any repeats
  for (let tries = 0, i = 0; out.length < n && tries < n * 30; tries++) {
    const pick = next(), [num, q] = pick, clef = wsClefFor(r, o), [lo] = WS.CLEF_RANGE[clef];
    const low = wsFromAbs(r.int(wsAbs(lo[0], lo[1]), wsAbs(lo[0], lo[1]) + 7));
    if (r() < 0.3) low.acc = v3 ? wsPickAcc(r, low) : r.pick([-1, 1]);
    const high = WS.above(low, num - 1, WS.ivSemis(num, q));
    if (!high) { if (v3) next.back(pick); continue; }
    const kind = kinds[i % kinds.length], label = WS.ivWords(num, q), mid = label[0].toLowerCase() + label.slice(1);   // "major 3rd" inside a sentence
    if (kind === 'identify') {
      const style = r() < 0.5 ? [[low, high]] : [[low], [high]];   // stacked or one after the other
      out.push(wsChoice(r, 'Name this interval.', label, names.map(p => WS.ivWords(p[0], p[1])),
        { notation: { clef, notes: style }, explain: WS.name(low) + ' up to ' + WS.name(high) + ' is a ' + mid + '.' }));
    } else {
      // (Picking: the wrong notes are a step off, or the right letter with the wrong sharp or flat.)
      out.push(wsNoteQ(r, o, { type: 'noteName', accidentals: true, prompt: 'Write the note a ' + mid + ' above ' + WS.name(low) + '.',
        notation: { clef, notes: [[low]] }, answer: WS.name(high), explain: 'A ' + mid + ' above ' + WS.name(low) + ' is ' + WS.name(high) + '.' }, high, [[0, -1], [0, 1], [-1, 0], [1, 0], [1, -1], [-1, 1]]));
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
  // gv 3: every kind comes up before any repeats, and "what kind" always offers all four, so it is never a coin flip.
  const v3 = o.gv >= 3, nextQ = v3 ? wsDeck(r, quals) : () => r.pick(quals), allKinds = Object.keys(WS.TRIADS);
  for (let tries = 0, i = 0; out.length < n && tries < n * 30; tries++) {
    const clef = wsClefFor(r, o), [lo] = WS.CLEF_RANGE[clef], quality = nextQ();
    const root = wsFromAbs(r.int(wsAbs(lo[0], lo[1]), wsAbs(lo[0], lo[1]) + 5));
    if (r() < 0.3) root.acc = v3 ? wsPickAcc(r, root) : r.pick([-1, 1]);
    const notes = WS.triad(root, quality);
    if (!notes) { if (v3) nextQ.back(quality); continue; }
    if (kinds[i % kinds.length] === 'identify') {
      out.push(wsChoice(r, 'What kind of triad is this?', wsCap(quality), (v3 ? allKinds : quals).map(wsCap),
        { notation: { clef, notes: [notes] }, explain: notes.map(WS.name).join(' ') + ' is ' + wsArt(quality) + quality + ' triad.' }));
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
// Every set whose answers are typed note names offers the same switch to make them multiple choice instead.
const WS_PICK = { k: 'pick', label: 'Pick from choices (instead of typing)' };
WS.GEN_FIELDS = {
  noteNames: [{ k: 'clef', label: 'Clef', choices: WS_CLEFS }, { k: 'accidentals', label: 'Include sharps and flats' }, { k: 'ledger', label: 'Ledger lines' }, { k: 'ledgerOnly', label: 'Only notes off the staff' }, WS_PICK],
  keySigs: [{ k: 'kinds', label: 'Questions', multi: [['key', 'Name the key from the signature'], ['count', 'How many sharps or flats']] },
    { k: 'clef', label: 'Clef', choices: WS_CLEFS }, { k: 'minor', label: 'Minor keys' },
    { k: 'maxAccidentals', label: 'Most sharps or flats', num: true, choices: [[2, '2'], [4, '4'], [7, 'All 7']] }],
  intervals: [{ k: 'kinds', label: 'Questions', multi: [['identify', 'Name the interval'], ['build', 'Write the note above']] },
    { k: 'numbers', label: 'Sizes', num: true, multi: [[2, '2nds'], [3, '3rds'], [4, '4ths'], [5, '5ths'], [6, '6ths'], [7, '7ths'], [8, 'Octaves']] },
    { k: 'qualities', label: 'Major, minor or perfect', multi: [['M', 'Major'], ['m', 'Minor'], ['P', 'Perfect']] },
    { k: 'clef', label: 'Clef', choices: WS_CLEFS }, WS_PICK],
  triads: [{ k: 'kinds', label: 'Questions', multi: [['identify', 'Name the triad'], ['spell', 'Spell the triad']] },
    { k: 'clef', label: 'Clef', choices: WS_CLEFS }, { k: 'qualities', label: 'Include diminished and augmented', on: ['major', 'minor', 'diminished', 'augmented'], off: ['major', 'minor'] }],
};
// Helpers the other question files (ws-gens-*.js) share. On the homework server each file is its own module,
// so they reach these through WS rather than as plain names.
// The kinds of question a set was asked for, keeping only ones it knows (all of them when none are left).
const wsKinds = (o, all) => { const k = (o.kinds || []).filter(x => all.includes(x)); return k.length ? k : all; };
WS.genKit = { choice: wsChoice, abs: wsAbs, fromAbs: wsFromAbs, clefFor: wsClefFor, count: wsCount, cap: wsCap, kinds: wsKinds, CLEFS: WS_CLEFS,
  deck: wsDeck, pickAcc: wsPickAcc, odd: wsOdd, art: wsArt, order: wsOrder };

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
