'use strict';
/* Solfege Rocket: band instruments.
   Each instrument reads its own written part: the teacher picks a concert scale, the game shows the
   student's written key, clef and notes, and listens for the concert (sounding) pitch.
   `t` is how far the instrument sounds from what it reads, in semitones (Bb trumpet sounds a step
   lower, so t = -2). `lo`/`hi` are a comfortable written range, used to pick the octave of the scale. */

const GI_INSTRUMENTS = [
  { id: 'flute',    name: 'Flute',          clef: 'treble', t: 0,   lo: 60, hi: 86 },
  { id: 'oboe',     name: 'Oboe',           clef: 'treble', t: 0,   lo: 58, hi: 81 },
  { id: 'clarinet', name: 'Clarinet',       clef: 'treble', t: -2,  lo: 52, hi: 84 },
  { id: 'bassclar', name: 'Bass clarinet',  clef: 'treble', t: -14, lo: 52, hi: 79 },
  { id: 'bassoon',  name: 'Bassoon',        clef: 'bass',   t: 0,   lo: 41, hi: 67 },
  { id: 'altosax',  name: 'Alto sax',       clef: 'treble', t: -9,  lo: 58, hi: 81 },
  { id: 'tenorsax', name: 'Tenor sax',      clef: 'treble', t: -14, lo: 58, hi: 81 },
  { id: 'barisax',  name: 'Bari sax',       clef: 'treble', t: -21, lo: 58, hi: 81 },
  { id: 'trumpet',  name: 'Trumpet',        clef: 'treble', t: -2,  lo: 54, hi: 79 },
  { id: 'horn',     name: 'French horn',    clef: 'treble', t: -7,  lo: 55, hi: 77 },
  { id: 'trombone', name: 'Trombone',       clef: 'bass',   t: 0,   lo: 40, hi: 65 },
  { id: 'euph',     name: 'Euphonium',      clef: 'bass',   t: 0,   lo: 40, hi: 65 },
  { id: 'tuba',       name: 'Tuba',           clef: 'bass',   t: 0,   lo: 29, hi: 53 },
  { id: 'bells',      name: 'Bells',          clef: 'treble', t: 24,  lo: 55, hi: 84 },
  { id: 'bassguitar', name: 'Bass guitar',    clef: 'bass',   t: -12, lo: 40, hi: 63 },
];
const GI_BY_ID = Object.fromEntries(GI_INSTRUMENTS.map(i => [i.id, i]));

// Concert scales in the order band books usually teach them
const GI_CONCERT_KEYS = ['Bb', 'Eb', 'F', 'Ab', 'C', 'Db', 'G', 'Gb', 'D', 'A', 'E', 'B'];

// One spelling per pitch class: the key with the fewest sharps or flats (F# for 6, as band parts write it)
const GI_KEY_NAMES = {
  major: ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'],
  minor: ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'],
};

function giKeyPc(key) {
  const acc = key.slice(1) === 'b' ? -1 : key.slice(1) === '#' ? 1 : 0;
  return (SR_LETTER_PC[key[0].toLowerCase()] + acc + 12) % 12;
}
function giKeyName(pc, scale) {
  return (GI_KEY_NAMES[scale] || GI_KEY_NAMES.major)[((pc % 12) + 12) % 12];
}
// "Bb" -> "B♭", "F#" -> "F♯"
function giPretty(name) {
  return name[0].toUpperCase() + name.slice(1).replace(/b/g, '♭').replace(/#/g, '♯');
}

// The written key and octave an instrument reads a concert scale in.
// The octave is the one where do to high do (and, gently, low sol) fit the instrument's range best.
function giWrittenKey(ins, concertKey, scale) {
  const concert = giKeyName(giKeyPc(concertKey), scale);
  const written = giKeyName(giKeyPc(concertKey) - ins.t, scale);
  const base = srSpell(written, scale, 0, ins.clef).midi;
  let bestShift = 0, bestCost = Infinity;
  for (let k = -2; k <= 2; k++) {
    const tonic = base + 12 * k;
    const cost = 3 * Math.max(0, ins.lo - tonic) + 3 * Math.max(0, tonic + 12 - ins.hi)
      + 0.5 * Math.max(0, ins.lo - (tonic - 5));
    if (cost < bestCost) { bestCost = cost; bestShift = k; }
  }
  return { concert, written, octShift: bestShift };
}

// Spell scale degree d in the instrument's written key: written VexFlow key, written MIDI and
// sounding (concert) MIDI, plus the note name students read.
function giSpell(ins, wk, scale, d) {
  const sp = srSpell(wk.written, scale, d, ins.clef);
  const [letters, oct] = sp.key.split('/');
  const midi = sp.midi + 12 * wk.octShift;
  return {
    key: `${letters}/${Number(oct) + wk.octShift}`,
    midi,
    sounding: midi + ins.t,
    syl: sp.syl,
    name: giPretty(letters),
  };
}

// Name a (written) MIDI note the way the key signature spells it: scale notes use the key's own
// letters (F♯ in G major, B♭ in F major); notes outside the scale use sharps in sharp keys, flats otherwise.
function giNameInKey(key, scale, midi) {
  const m = Math.round(midi), pc = ((m % 12) + 12) % 12;
  const degs = [0, 1, 2, 3, 4, 5, 6].map(d => srSpell(key, scale, d, 'treble').key.split('/')[0]);
  const accOf = s => s.slice(1).split('').reduce((n, c) => n + (c === '#' ? 1 : c === 'b' ? -1 : 0), 0);
  let name = degs.find(s => ((SR_LETTER_PC[s[0]] + accOf(s)) % 12 + 12) % 12 === pc);
  if (!name) {
    const sharpKey = degs.some(s => s.includes('#'));
    name = (sharpKey ? ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b']
      : ['c', 'db', 'd', 'eb', 'e', 'f', 'gb', 'g', 'ab', 'a', 'bb', 'b'])[pc];
  }
  // Octave number follows the letter (C♭5 is the B just below C5)
  const oct = Math.floor((m - accOf(name)) / 12) - 1;
  return giPretty(name) + oct;
}

// Pitch detector limits for the instrument's sounding range (with a little room either side)
function giPitchLimits(ins) {
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  return {
    minHz: Math.max(38, hz(ins.lo + ins.t - 3)),
    maxHz: Math.min(4500, hz(ins.hi + ins.t + 3)),
  };
}
