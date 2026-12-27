'use strict';
/* Rehearsal Rhythm Core — shared rhythm building blocks, seeded meter/rhythm generator,
   and counting syllable systems (Numbers, Kodály, Takadimi, Gordon).
   Shared by Sight Reading (web/sight.js) and Rhythm Rush (web/rhythm-rush.js) so rhythm
   rules and counting syllables stay in sync from a single source of truth. */

// ---------- rhythm building blocks. Units: quarter note = 1. `len` is in beats of the meter.
const SR_SIMPLE = {
  w: { label: 'Whole note', len: 4, ev: [['w', 4]] },
  hd: { label: 'Dotted half', len: 3, ev: [['hd', 3]] },
  h: { label: 'Half note', len: 2, ev: [['h', 2]] },
  q: { label: 'Quarter', len: 1, ev: [['q', 1]] },
  ee: { label: 'Two eighths', len: 1, ev: [['8', .5], ['8', .5]] },
  qr: { label: 'Quarter rest', len: 1, ev: [['q', 1, 1]] },
  hr: { label: 'Half rest', len: 2, ev: [['h', 2, 1]] },
  qde: { label: 'Dotted quarter + eighth', len: 2, ev: [['qd', 1.5], ['8', .5]] },
  ssss: { label: 'Four sixteenths', len: 1, ev: [['16', .25], ['16', .25], ['16', .25], ['16', .25]] },
  er: { label: 'Eighth rest + eighth', len: 1, ev: [['8', .5, 1], ['8', .5]] },
  syn: { label: 'Syncopation (8–q–8)', len: 2, ev: [['8', .5], ['q', 1], ['8', .5]] },
  ess: { label: 'Eighth + two 16ths', len: 1, ev: [['8', .5], ['16', .25], ['16', .25]] },
  sse: { label: 'Two 16ths + eighth', len: 1, ev: [['16', .25], ['16', .25], ['8', .5]] },
  des: { label: 'Dotted eighth + 16th', len: 1, ev: [['8d', .75], ['16', .25]] },
  trip: { label: 'Eighth-note triplet', len: 1, ev: [['8', 1 / 3], ['8', 1 / 3], ['8', 1 / 3]], tup: 3 },
};
const SR_COMPOUND = {
  dq: { label: 'Dotted quarter', len: 1, ev: [['qd', 1.5]] },
  eee: { label: 'Three eighths', len: 1, ev: [['8', .5], ['8', .5], ['8', .5]] },
  qe: { label: 'Quarter + eighth', len: 1, ev: [['q', 1], ['8', .5]] },
  eq: { label: 'Eighth + quarter', len: 1, ev: [['8', .5], ['q', 1]] },
  dh: { label: 'Dotted half', len: 2, ev: [['hd', 3]] },
  dqr: { label: 'Dotted quarter rest', len: 1, ev: [['qd', 1.5, 1]] },
  desse: { label: 'Dotted 8th–16th–8th', len: 1, ev: [['8d', .75], ['16', .25], ['8', .5]] },
  ssse: { label: 'Four 16ths + eighth', len: 1, ev: [['16', .25], ['16', .25], ['16', .25], ['16', .25], ['8', .5]] },
  six: { label: 'Six sixteenths', len: 1, ev: Array(6).fill(['16', .25]) },
};
const SR_METERS = { '2/4': [2, 'simple'], '3/4': [3, 'simple'], '4/4': [4, 'simple'], '6/8': [2, 'compound'], '9/8': [3, 'compound'], '12/8': [4, 'compound'] };

// Random source for the exercise generator. In the app it is always Math.random, so every
// exercise is new. Only tests and seeded modes call srSeed(n): the same number rebuilds the same
// exercise. srSeed() with no number goes back to Math.random.
let srRandom = Math.random;
function srSeed(n) {
  if (n == null) { srRandom = Math.random; return; }
  let s = n >>> 0;
  srRandom = () => {   // mulberry32: small, fast, same sequence on every browser
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ s >>> 15, s | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const srRand = a => a[Math.floor(srRandom() * a.length)];
const srCellsFor = ts => SR_METERS[ts][1] === 'compound' ? SR_COMPOUND : SR_SIMPLE;

// ---------- generate rhythm (array of measures; each = array of cells {id, ev})
function srGenRhythm(ts, measures, allowed, ties) {
  measures = Math.max(1, Math.min(16, Math.round(Number(measures)) || 1));   // a stored 2.5 must not make half a bar
  const [beats, kind] = SR_METERS[ts];
  const table = kind === 'compound' ? SR_COMPOUND : SR_SIMPLE;
  let ids = allowed.filter(id => table[id]);
  if (!ids.length) ids = [kind === 'compound' ? 'dq' : 'q'];
  const out = [];
  for (let m = 0; m < measures; m++) {
    const cells = []; let pos = 0;
    const last = m === measures - 1;
    while (pos < beats) {
      const left = beats - pos;
      let cand = ids.filter(id => {
        const c = table[id]; if (c.len > left) return false;
        if (c.len >= 2 && kind === 'simple' && pos % 2 !== 0) return false;          // long values start on strong beats
        if (c.len === 3 && pos !== 0) return false;
        if (id === 'w' && (pos !== 0 || beats !== 4)) return false;
        if (m === 0 && pos === 0 && c.ev[0][2]) return false;                         // don't open with a rest
        if (last && c.ev.some(e => e[2])) return false;                               // or rest right before the end
        return true;
      });
      // finish the exercise on a long, non-rest value when possible
      if (last && left <= 2) { const end = cand.filter(id => table[id].ev.length === 1 && !table[id].ev[0][2] && table[id].len === left); if (end.length) cand = end; }
      if (!cand.length) cand = [kind === 'compound' ? 'dq' : 'q'];
      const id = srRand(cand); cells.push({ id, ev: table[id].ev, tup: table[id].tup }); pos += table[id].len;
    }
    out.push(cells);
  }
  // tied notes: now and then hold the last note of a measure into the next one
  if (ties) for (let m = 0; m < out.length - 1; m++) {
    const a = out[m][out[m].length - 1], b = out[m + 1][0];
    const aLast = a.ev[a.ev.length - 1], bFirst = b.ev[0];
    if (!aLast[2] && !bFirst[2] && srRandom() < .4) a.tie = true;
  }
  return out;
}

// Rhythm syllable systems: 'numbers' (1 e & a), 'kodaly' (ta ti-ti / tika-tika / syn-co-pa),
// 'takadimi' (ta ta-di / ta-ka-di-mi / ta-ki-da), 'gordon' (du du-de / du-ta-de-ta / du-da-di)
const RHYTHM_SYSTEMS = [
  ['numbers', 'Numbers (1 e & a)'],
  ['kodaly', 'Kodály (ta ti-ti)'],
  ['takadimi', 'Takadimi (ta ta-di)'],
  ['gordon', 'Gordon (du du-de)'],
];
// Systems that name each sound by where it falls in the beat, so a beat's syllables are joined with dashes.
const RHY_DASHED = new Set(['kodaly', 'takadimi', 'gordon']);
// Gordon (Music Learning Theory): every beat is "du". In 2/4, 3/4 and 4/4 the half beat is "de" and the
// quarter beats are "ta"; in 6/8, 9/8 and 12/8 the beat splits into "du da di", with "ta" between them.
// Rests are silent, and a long note just keeps its "du".
function gordonSyllable(p, kind) {
  const r = x => Math.round(x * 12) / 12;
  if (kind === 'simple') {
    const f = r(p - Math.floor(r(p) + 1e-9));
    return f === 0 ? 'du' : f === .5 ? 'de' : f === .25 || f === .75 ? 'ta'
      : Math.abs(f - 1 / 3) < .02 ? 'da' : Math.abs(f - 2 / 3) < .02 ? 'di' : '·';
  }
  const sub = r(r(p / .5) % 3);
  return sub === 0 ? 'du' : sub === 1 ? 'da' : sub === 2 ? 'di' : sub === .5 || sub === 1.5 || sub === 2.5 ? 'ta' : '·';
}
const RHY_KODALY_SIMPLE = {
  w: ['ta-a-a-a'], hd: ['ta-a-a'], h: ['ta-a'], q: ['ta'],
  ee: ['ti', 'ti'], qr: ['(sh)'], hr: ['(sh-h)'],
  qde: ['tam', 'ti'], ssss: ['ti', 'ka', 'ti', 'ka'],
  er: ['(ti)', 'ti'], syn: ['syn', 'co', 'pa'],
  ess: ['ti', 'ti', 'ka'], sse: ['ti', 'ka', 'ti'],
  des: ['tim', 'ka'], trip: ['tri', 'o', 'la'],
};
const RHY_KODALY_COMP = {
  dq: ['tam'], dh: ['tam-a'], dqr: ['(sh)'],
  eee: ['ti', 'ti', 'ti'], qe: ['ta', 'ti'], eq: ['ti', 'ta'],
  desse: ['tim', 'ka', 'ti'], ssse: ['ti', 'ka', 'ti', 'ka', 'ti'],
  six: ['ti', 'ka', 'ti', 'ka', 'ti', 'ka'],
};
function rhythmSys() { return (typeof S !== 'undefined' && S.settings?.rhythmSystem) || 'numbers'; }
function rhythmSyllable(p, kind, rest, val = 1, cellId = null, ei = 0, sys = rhythmSys()) {
  const r = x => Math.round(x * 12) / 12;
  if (sys === 'kodaly') {
    const map = kind === 'compound' ? RHY_KODALY_COMP : RHY_KODALY_SIMPLE;
    if (cellId && map[cellId] && map[cellId][ei] != null) return map[cellId][ei];
    if (rest) return val >= 1.9 ? '(sh-h)' : '(sh)';
    if (kind === 'simple') {
      const b = Math.floor(r(p) + 1e-9), f = r(p - b);
      if (f === 0) {
        if (val >= 3.9) return 'ta-a-a-a';
        if (val >= 2.9) return 'ta-a-a';
        if (val >= 1.9) return 'ta-a';
        if (val >= 1.4) return 'tam';
        if (val >= 0.9) return 'ta';
        if (val >= 0.7) return 'tim';
        if (Math.abs(val - 1 / 3) < 0.04) return 'tri';
        return 'ti';
      }
      if (f === .25 || f === .75) return 'ka';
      if (f === .5) return val >= 0.9 ? 'co' : 'ti';
      if (Math.abs(f - 1 / 3) < .02) return 'o';
      if (Math.abs(f - 2 / 3) < .02) return 'la';
      return 'ti';
    } else {
      const e = r(p / .5), sub = r(e % 3);
      if (sub === 0) return val >= 2.8 ? 'tam-a' : val >= 1.4 ? 'tam' : val >= 0.9 ? 'ta' : val >= 0.7 ? 'tim' : 'ti';
      if (sub === 1 || sub === 2) return val >= 0.9 ? 'ta' : 'ti';
      return 'ka';
    }
  }
  if (sys === 'gordon') return rest ? '' : gordonSyllable(p, kind);
  if (sys === 'takadimi') {
    if (rest) return '';
    let s;
    if (kind === 'simple') {
      const b = Math.floor(r(p) + 1e-9), f = r(p - b);
      s = f === 0 ? 'ta' : f === .25 ? 'ka' : f === .5 ? 'di' : f === .75 ? 'mi'
        : Math.abs(f - 1 / 3) < .02 ? 'ki' : Math.abs(f - 2 / 3) < .02 ? 'da' : '·';
    } else {
      const e = r(p / .5), sub = r(e % 3);
      s = sub === 0 ? 'ta' : sub === .5 ? 'va' : sub === 1 ? 'ki' : sub === 1.5 ? 'di' : sub === 2 ? 'da' : sub === 2.5 ? 'ma' : '·';
    }
    return s;
  }
  // default: traditional numbers (1 e & a)
  let s;
  if (kind === 'simple') {
    const b = Math.floor(r(p) + 1e-9), f = r(p - b);
    s = f === 0 ? String(b + 1) : f === .5 ? '&' : f === .25 ? 'e' : f === .75 ? 'a' : Math.abs(f - 1 / 3) < .01 ? 'trip' : Math.abs(f - 2 / 3) < .01 ? 'let' : '·';
    // 16th triplets and sextuplets (drum rudiments): "1 la li & la li"
    if (cellId && val < .2 && Math.abs(f * 6 - Math.round(f * 6)) < .02) s = [String(b + 1), 'la', 'li', '&', 'la', 'li'][Math.round(f * 6) % 6];
  } else {
    const e = r(p / .5), ei2 = Math.floor(e + 1e-9), beat = Math.floor(ei2 / 3) + 1, sub = ei2 % 3, half = r(e - ei2) > 0;
    s = half ? 'ta' : sub === 0 ? String(beat) : sub === 1 ? '&' : 'a';
  }
  return rest ? `(${s})` : s;
}
