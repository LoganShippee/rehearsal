'use strict';
/* Sight-reading generator core for Rehearsal: solfege spelling, single-line melody
   generation, multi-part harmony & canon generation, defaults, and preset matching.
   Loaded right before web/sight.js. */

// ---------- rhythm building blocks (SR_SIMPLE, SR_COMPOUND, SR_METERS, srGenRhythm, rhythmSyllable live in web/rhythm-core.js)
const SR_MEL_CELLS = ['w', 'hd', 'h', 'q', 'ee', 'qde', 'qr', 'hr', 'ssss', 'syn'];
const SR_MEL_CELLS_COMPOUND = ['dh', 'dq', 'eee', 'qe', 'eq', 'dqr', 'desse'];   // singable choices in 6/8, 9/8, 12/8
// the rhythm choices offered for this mode and meter (melodies get a shorter, singable list)
function srCellTable(mode, ts) {
  const t = srCellsFor(ts);
  if (mode === 'rhythm') return t;
  const ids = SR_METERS[ts][1] === 'compound' ? SR_MEL_CELLS_COMPOUND : SR_MEL_CELLS;
  return Object.fromEntries(ids.map(k => [k, t[k]]));
}
// the chosen rhythms that fit the current meter (a melody's settings may still hold the other meter's choices)
const srMelAllowed = o => o.cells.filter(id => srCellsFor(o.ts)[id]);

// ---------- solfege
const SR_KEYS = ['C', 'G', 'D', 'A', 'E', 'F', 'Bb', 'Eb', 'Ab'];
const SR_LETTER_PC = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const SR_STEPS = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };
const SR_SYL = { major: ['do', 're', 'mi', 'fa', 'sol', 'la', 'ti'], minor: ['do', 're', 'me', 'fa', 'sol', 'le', 'te'] };
const SR_RANGES = {
  'do-mi': ['do – mi', 0, 2], 'do-sol': ['do – sol', 0, 4], 'do-la': ['do – la', 0, 5], 'octave': ['do – high do', 0, 7],
  'lowsol-sol': ['low sol – sol', -3, 4], 'lowsol-do': ['low sol – high do', -3, 7], 'lowla-mi2': ['low la – high mi', -2, 9],
};
const SR_LEAPS = { step: 'Steps only', third: 'Steps & 3rds', triad: 'Steps & do–mi–sol leaps', fifth: 'Up to a 5th', octave: 'Up to an octave' };

const SR_CUSTOM_DEGREES = Array.from({ length: 21 }, (_, i) => i - 7);
const srDoDegree = scale => scale === 'minor-la' ? 2 : 0;

function srPitchPool(o) {
  const custom = o.range === 'custom' && Array.isArray(o.customPitches)
    ? SR_CUSTOM_DEGREES.filter(d => o.customPitches.includes(d)) : [];
  if (custom.length) return custom;
  const [, lo, hi] = SR_RANGES[o.range] || SR_RANGES['do-sol'];
  return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
}

function srLabel(scale, d) {
  const relative = d - srDoDegree(scale);
  const syllables = scale === 'minor' ? SR_SYL.minor : SR_SYL.major;
  const octave = Math.floor(relative / 7);
  return syllables[srMod7(relative)] + (octave < 0 ? ','.repeat(-octave) : "'".repeat(octave));
}

function srSightPitch(o, d, clef = o.clef) {
  const shift = (Number(o.octaveShift) || 0) + (Number(o.doOctave) || 0);
  return { ...srSpell(o.key, o.scale, d, clef, shift), syl: srLabel(o.scale, d) };
}

function srPitchName(o, d) {
  const [note, octave] = srSightPitch(o, d).key.split('/');
  return note[0].toUpperCase() + note.slice(1).replaceAll('b', '♭').replaceAll('#', '♯') + octave;
}

function srDefaults() {
  return {
    mode: 'solfege', show: false, settingsOpen: false, playhead: 'beat',
    rhythm: { ts: '4/4', measures: 4, tempo: 80, metronome: true, measureNums: true, sound: 'clap', cells: ['q', 'h', 'ee', 'qr', 'w'], showCounts: false },
    solfege: { key: 'C', scale: 'major', clef: 'treble', range: 'do-sol', leap: 'step', ts: '4/4', measures: 4, tempo: 72, metronome: true, measureNums: true, startDo: true, cells: ['q', 'h', 'w'], showCounts: false },
    ex: {},
  };
}
function srSavedPresets() {
  return (typeof S !== 'undefined' && S) ? ((S.settings ||= {}).srPresets ||= []) : [];
}
function srPresetSnapshot(o, mode) {
  const keys = mode === 'rhythm'
    ? ['ts', 'measures', 'tempo', 'metronome', 'sound', 'ties', 'measureNums', 'countIn', 'cells']
    : ['key', 'scale', 'clef', 'range', 'doOctave', 'customPitches', 'melodyStyle', 'leap', 'parts', 'startDo', 'texture', 'canonDelay', 'partRhythm', 'unison', 'clef2', 'clef3', 'ts', 'measures', 'tempo', 'metronome', 'ties', 'measureNums', 'instrument', 'artic', 'countIn', 'countPitch', 'gradeVoice', 'cells'];
  const out = {};
  for (const k of keys) if (o[k] !== undefined) out[k] = Array.isArray(o[k]) ? [...o[k]] : o[k];
  return out;
}
function srPresetMatches(o, p) {
  if (!p?.data) return false;
  for (const [k, v] of Object.entries(p.data)) {
    if (Array.isArray(v)) {
      const cur = Array.isArray(o[k]) ? o[k] : [];
      if (v.length !== cur.length || v.some(x => !cur.includes(x))) return false;
    } else if (String(o[k] ?? '') !== String(v ?? '')) return false;
  }
  return true;
}

// Rhythm generation, seeded RNG, and syllable helpers (srSeed, srGenRhythm, rhythmSyllable) live in web/rhythm-core.js.
// counting label for a note starting at `p` quarter-units into the measure
function srCount(p, kind, rest, val = 1, cellId = null, ei = 0) {
  return rhythmSyllable(p, kind, rest, val, cellId, ei);
}
window.rhythmSyllable = rhythmSyllable;
window.rhythmSys = rhythmSys;
window.RHYTHM_SYSTEMS = RHYTHM_SYSTEMS;
window.RHY_DASHED = RHY_DASHED;

// ---------- solfege melody on top of a rhythm
function srSpell(key, scale, d, clef, octaveShift = 0) {
  d += 7 * octaveShift;
  const tonicLetter = key[0].toLowerCase();
  const acc = key.slice(1) === 'b' ? -1 : key.slice(1) === '#' ? 1 : 0;
  const tonicPc = (SR_LETTER_PC[tonicLetter] + acc + 12) % 12;
  const letters = 'cdefgab', Lt = letters.indexOf(tonicLetter);
  const baseOct = clef === 'bass' ? (Lt <= 2 ? 3 : 2) : clef === 'alto' ? (Lt <= 1 ? 4 : 3) : (Lt <= 4 ? 4 : 3);
  const deg = ((d % 7) + 7) % 7;
  const li = Lt + d, letter = letters[((li % 7) + 7) % 7], oct = baseOct + Math.floor(li / 7);
  const pitchScale = scale === 'minor-la' ? 'minor' : scale;
  const pcTarget = (tonicPc + SR_STEPS[pitchScale][deg]) % 12;
  let diff = (pcTarget - SR_LETTER_PC[letter] + 12) % 12; if (diff > 6) diff -= 12;
  const accStr = diff === 1 ? '#' : diff === 2 ? '##' : diff === -1 ? 'b' : diff === -2 ? 'bb' : '';
  const midi = 12 * (oct + 1) + SR_LETTER_PC[letter] + diff;
  return { key: `${letter}${accStr}/${oct}`, midi, syl: scale === 'minor-la' ? SR_SYL.major[srMod7(d - 2)] : SR_SYL[scale][deg] };
}
function srGenMelody(o) {
  const nM = Math.max(1, Math.min(16, Math.round(Number(o.measures)) || 1));
  const rhythm = srGenRhythm(o.ts, nM, srMelAllowed(o), o.ties);
  const pool = srPitchPool(o), lo = pool[0], hi = pool[pool.length - 1];
  const maxLeap = { step: 1, third: 2, triad: 4, fifth: 4, octave: 7 }[o.leap] || 1;
  const triad = new Set([0, 2, 4, 7, -3, -5, 9]);
  const style = o.melodyStyle || 'mixed';
  const patterns = style !== 'free' && nM >= 3;
  const phraseLen = nM >= 8 ? Math.floor(nM / 2) : nM;
  const plan = new Array(nM).fill(null);
  const clone = cells => cells.map(c => ({ ...c, tie: false, ev: c.ev.map(e => e.slice()) }));
  if (patterns) {
    for (let start = 0; start < nM; start += phraseLen) {
      const end = Math.min(start + phraseLen, nM) - 1;
      const seq = style !== 'mixed' || srRandom() < .5;
      if (start > 0 && (style !== 'mixed' || srRandom() < .5)) plan[start] = { src: 0, echo: true };
      if (seq && start + 1 < end) plan[start + 1] = { src: start };
      if (seq && start + 2 < end && srRandom() < (style === 'mixed' ? .3 : .55)) plan[start + 2] = { src: start };
    }
    for (let m = 0; m < nM - 1; m++) if (plan[m]) rhythm[m] = clone(rhythm[plan[m].src]);
  }
  const slotsByM = rhythm.map(cells => { const a = []; cells.forEach(c => c.ev.forEach(e => { if (!e[2]) a.push(e); })); return a; });
  const total = slotsByM.reduce((n, a) => n + a.length, 0);
  const pitches = [], byM = [];
  const halfCadenceAt = patterns && nM >= 8 ? phraseLen - 1 : -1;
  const stepOnly = maxLeap === 1;
  const homes = pool.filter(d => srMod7(d) === 0);
  const homeDist = d => homes.length ? Math.min(...homes.map(h => Math.abs(h - d))) : 0;
  const endLeap = stepOnly ? 1 : Math.max(maxLeap, 2);
  const next = (cur, goal) => {
    const left = total - 1 - pitches.length;
    let cand = [];
    for (const d of pool) {
      const step = Math.abs(d - cur);
      if (step > maxLeap) continue;
      if (o.leap === 'triad' && step > 1 && !(triad.has(cur) && triad.has(d))) continue;
      if (step === 0 && pitches.length >= 2 && pitches[pitches.length - 1] === cur && pitches[pitches.length - 2] === cur) continue;
      if (homes.length && left <= 3 && homeDist(d) > left + 1) continue;
      if (stepOnly && homeDist(d) > left) continue;
      const p2 = pitches.length >= 2 ? pitches[pitches.length - 2] : null, dir = p2 != null ? Math.sign(cur - p2) : 0, mv = Math.sign(d - cur);
      let w = step === 0 ? .5 : step === 1 ? 4 : step === 2 ? 1.8 : .8;
      if (dir && mv === dir && step <= 2) w *= 1.7;
      if (p2 != null && d === p2 && step > 0) w *= .3;
      if (p2 != null && Math.abs(cur - p2) >= 3 && mv === -Math.sign(cur - p2) && step === 1) w *= 2.2;
      const recent = pitches.slice(-4).filter(x => x === d).length; w *= recent ? 1 / (1 + recent * .7) : 1.3;
      if ((d === lo || d === hi) && mv === dir) w *= .7;
      if (goal && goal.includes(d)) w *= 6;
      for (let k = 0; k < Math.max(1, Math.round(w * 4)); k++) cand.push(d);
    }
    if (left === 0 && homes.length) {
      const reachable = homes.filter(d => Math.abs(d - cur) <= endLeap);
      if (reachable.length) cand = reachable;
      else if (o.range !== 'custom') cand = homes.slice().sort((x, y) => Math.abs(x - cur) - Math.abs(y - cur)).slice(0, 1);
    }
    if (left === 1) { const pen = [1, -1, 6, 4].filter(d => pool.includes(d) && Math.abs(d - cur) <= endLeap && (!stepOnly || homeDist(d) <= 1)); if (pen.length) cand = pen; }
    if (!cand.length) cand = [cur > lo && pool.includes(cur - 1) ? cur - 1 : pool.includes(cur + 1) ? cur + 1 : cur];
    return srRand(cand);
  };
  const starters = pool.filter(d => [0, 2, 4].includes(d));
  let cur = o.startDo && pool.includes(0) ? 0 : srRand(starters.length ? starters : pool);
  let lastDelta = 0;
  for (let m = 0; m < nM; m++) {
    const n = slotsByM[m].length, pl = plan[m];
    let mine = null;
    if (pl && byM[pl.src] && byM[pl.src].length === n && n > 0 && m < nM - 1) {
      const prevLast = pitches.length ? pitches[pitches.length - 1] : null;
      if (pl.echo) {
        const cand = byM[pl.src];
        if (!cand.some(d => !pool.includes(d)) && (prevLast == null || Math.abs(cand[0] - prevLast) <= endLeap)
          && !(stepOnly && homeDist(cand[n - 1]) > total - pitches.length - n)) mine = cand.slice();
      } else {
        const ref = plan[m - 1] && !plan[m - 1].echo && plan[m - 1].src === pl.src ? byM[m - 1] : byM[pl.src];
        const order = lastDelta ? [lastDelta, -lastDelta, 2 * lastDelta] : (srRandom() < .5 ? [1, -1, 2, -2] : [-1, 1, -2, 2]);
        for (const delta of order) {
          const cand = ref.map(d => d + delta);
          if (cand.some(d => !pool.includes(d))) continue;
          if (prevLast != null && Math.abs(cand[0] - prevLast) > endLeap) continue;
          if (o.leap === 'triad' && prevLast != null && Math.abs(cand[0] - prevLast) > 1 && !(triad.has(prevLast) && triad.has(cand[0]))) continue;
          if (stepOnly && homeDist(cand[n - 1]) > total - pitches.length - n) continue;
          mine = cand; lastDelta = delta; break;
        }
      }
    }
    if (mine) { pitches.push(...mine); cur = mine[mine.length - 1]; }
    else {
      lastDelta = 0; mine = [];
      for (let k = 0; k < n; k++) {
        if (pitches.length) {
          const isPhraseEnd = m === halfCadenceAt && k === n - 1;
          cur = next(cur, isPhraseEnd ? [4, 1, -3] : null);
        }
        pitches.push(cur); mine.push(cur);
      }
    }
    byM.push(mine);
  }
  return { rhythm, pitches };
}

// ---------- several solfege parts at once: harmony (over a chord progression) or a canon (round)
const SR_CHORDS = { I: [0, 2, 4], ii: [1, 3, 5], IV: [3, 5, 0], V: [4, 6, 1], vi: [5, 0, 2] };
const srMod7 = d => ((d % 7) + 7) % 7;
function srSlots(rhythm) {
  const out = []; let t = 0;
  rhythm.forEach((cells, m) => { let pos = 0; cells.forEach(c => c.ev.forEach(e => { out.push({ m, pos, t, len: e[1], rest: !!e[2] }); pos += e[1]; t += e[1]; })); });
  return out;
}
function srPartClef(o, p) {
  const c = p > 0 ? o['clef' + (p + 1)] : null;
  if (c) return c;
  if (p === 0) return o.clef;
  return p === 2 || o.clef === 'bass' ? 'bass' : 'treble';
}
function srAbsOff(clef, key = 'C') {
  if (clef !== 'bass' && clef !== 'alto') return 0;
  const Lt = 'cdefgab'.indexOf(key[0].toLowerCase());
  const trebleOct = Lt <= 4 ? 4 : 3;
  const targetOct = clef === 'bass' ? (Lt <= 2 ? 3 : 2) : (Lt <= 1 ? 4 : 3);
  return (targetOct - trebleOct) * 7;
}
function srGenParts(o) {
  const P = Math.max(1, Math.min(3, Number(o.parts) || 1));
  if (P === 1) return srGenMelody(o);
  return o.texture === 'canon' ? srGenCanon(o, P) : srGenHarmony(o, P);
}
function srGenHarmony(o, P) {
  const top = srGenMelody(o), nM = top.rhythm.length;
  const topClef = srPartClef(o, 0);
  const partSlots = [];
  { const ss = srSlots(top.rhythm); let k = 0; ss.forEach(s => { if (!s.rest) s.a = top.pitches[k++] + srAbsOff(topClef, o.key); }); partSlots.push(ss); }
  const chords = [];
  for (let m = 0; m < nM; m++) {
    const ss = partSlots[0].filter(s => s.m === m && !s.rest);
    const names = m === nM - 1 ? ['I'] : Object.keys(SR_CHORDS);
    let best = null;
    for (const n of names) {
      let sc = 0; for (const s of ss) if (SR_CHORDS[n].includes(srMod7(s.a))) sc += s.len * (s.pos === 0 ? 2 : 1);
      sc += ({ I: .6, V: .5, IV: .4, vi: .2, ii: .1 })[n] + srRandom() * .35;
      if (m === nM - 2 && n === 'V') sc += 1.2;
      if (m > 0 && chords[m - 1] === n) sc -= .5;
      if (!best || sc > best.sc) best = { n, sc };
    }
    chords.push(best.n);
  }
  const at = (ss, t) => { const s = ss.find(x => !x.rest && t >= x.t - 1e-6 && t < x.t + x.len - 1e-6); return s ? s.a : null; };
  const allowed = srMelAllowed(o);
  const calm = allowed.filter(id => ['w', 'hd', 'h', 'q', 'qr', 'hr', 'dh', 'dq', 'dqr'].includes(id));
  const parts = [{ rhythm: top.rhythm, pitches: top.pitches, clef: topClef }];
  for (let p = 1; p < P; p++) {
    const clef = srPartClef(o, p), off = srAbsOff(clef, o.key), isBass = p === P - 1 && (P === 3 || clef === 'bass');
    const rhythm = o.partRhythm === 'different' ? srGenRhythm(o.ts, nM, calm.length ? calm : allowed) : top.rhythm;
    const ss = srSlots(rhythm), notes = ss.filter(s => !s.rest);
    const pool = srPitchPool(o).map(d => d + off);
    let prev = null, prevUp = null; const hist = [], uniRun = { n: 0 };
    notes.forEach((s, i) => {
      const up = at(partSlots[p - 1], s.t), chord = SR_CHORDS[chords[s.m]], last = i === notes.length - 1;
      const cands = [];
      for (const a of pool) {
        const uni = up != null && a === up;
        if (up != null && a > up) continue;
        const ct = chord.includes(srMod7(a));
        const third = up != null && [2, 5].includes(srMod7(up - a));
        let clash = false;
        for (let q = 0; q < p; q++) { const u = at(partSlots[q], s.t); if (u != null && ![0, 2, 4, 5].includes(srMod7(u - a))) clash = true; }
        if (isBass && !ct) continue;
        if (!ct && !(o.partRhythm !== 'different' && third) && !uni) continue;
        if (clash && !last) continue;
        let sc = (ct ? 2 : 0) + (third ? 1 : 0) - (clash ? 6 : 0);
        const uw = ({ lots: 1.2, some: -.6, none: -12 })[o.unison || 'lots'];
        if (uni) sc += uw;
        if (up != null && o.unison !== 'none') {
          const L = s.len;
          if (uni) sc += L <= .5 ? 2.6 : L < 1 ? 1.2 : L >= 2 && !last ? -4 : 0;
          else sc += L >= 2 && !last ? 3 : L <= .5 ? -1.8 : 0;
        }
        if (prev != null) {
          const st = Math.abs(a - prev), p2 = hist.length >= 2 ? hist[hist.length - 2] : null;
          sc -= st * (isBass ? .45 : .9);
          if (st === 1) sc += isBass ? .6 : 1.3;
          if (st === 0) sc -= hist.length >= 2 && hist[hist.length - 2] === a ? 3 : (isBass ? .4 : 1.1);
          if (p2 != null && a === p2 && st > 0) sc -= hist.length >= 3 && hist[hist.length - 3] === prev ? 3 : 1.8;
          if (p2 != null && st > 0 && Math.sign(a - prev) === Math.sign(prev - p2)) sc += .5;
          if (hist.slice(-4).includes(a)) sc -= .3; else sc += .3;
        }
        if (uni && uniRun.n >= ({ lots: 3, some: 2, none: 0 })[o.unison || 'lots']) sc -= 4;
        if (!uni && up != null && uniRun.n === 0 && o.unison !== 'none' && hist.length && hist[hist.length - 1] !== prevUp && (o.unison || 'lots') === 'lots') sc -= .4;
        if (isBass && srMod7(a) === chord[0]) sc += s.pos === 0 ? 2.5 : 1;
        if (up != null && up - a === 1) sc -= 3;
        if (prev != null && prevUp != null && up != null) {
          const i1 = srMod7(prevUp - prev), i2 = srMod7(up - a);
          const bothUni = prev === prevUp && a === up;
          if ((i1 === 0 || i1 === 4) && i1 === i2 && (a !== prev || up !== prevUp) && !bothUni) sc -= 4;
        }
        if (last) sc += srMod7(a) === 0 ? 4 : (isBass ? -10 : chord.includes(srMod7(a)) ? 0 : -5);
        sc += srRandom() * .5;
        cands.push({ a, sc });
      }
      cands.sort((x, y) => y.sc - x.sc);
      let a = cands.length ? cands[0].a : null;
      if (a == null) {
        const target = up ?? prev ?? pool[0];
        const nearest = (x, y) => Math.abs(x - target) - Math.abs(y - target);
        a = pool.includes(up) ? up
          : pool.filter(x => chord.includes(srMod7(x))).sort(nearest)[0] ?? pool.slice().sort(nearest)[0];
      }
      s.a = a; prev = a; prevUp = up; hist.push(a); uniRun.n = up != null && a === up ? uniRun.n + 1 : 0;
    });
    partSlots.push(ss);
    parts.push({ rhythm, pitches: notes.map(s => s.a - off), clef });
  }
  return { rhythm: parts[0].rhythm, pitches: parts[0].pitches, parts };
}
function srGenCanon(o, P) {
  const delay = Math.max(1, Math.min(2, Number(o.canonDelay) || 1));
  const custom = o.range === 'custom' ? srGenMelody(o) : null;
  const rhythm = custom?.rhythm ?? srGenRhythm(o.ts, o.measures, srMelAllowed(o));
  const [, lo, hi] = SR_RANGES[o.range] || SR_RANGES['do-sol'];
  const triad = [-7, -5, -3, 0, 2, 4, 7, 9].filter(d => d >= lo && d <= hi);
  const near = c => triad.reduce((a, b) => Math.abs(b - c) < Math.abs(a - c) ? b : a, triad[0] ?? 0);
  const notes = srSlots(rhythm).filter(s => !s.rest), pitches = [];
  const [beats, kind] = SR_METERS[o.ts], beatQ = kind === 'compound' ? 1.5 : 1;
  const isBeat = p => Math.abs(p / beatQ - Math.round(p / beatQ)) < 1e-6;
  let cur = 0;
  if (custom) pitches.push(...custom.pitches);
  else notes.forEach((s, i) => {
    const onBeat = isBeat(s.pos), nextOnBeat = notes[i + 1] && isBeat(notes[i + 1].pos);
    let cand;
    if (i === 0) cand = o.startDo ? [0] : triad.filter(d => [0, 2, 4].includes(d));
    else if (i === notes.length - 1) cand = [0, 7].filter(d => d >= lo && d <= hi);
    else if (onBeat) cand = triad.filter(d => Math.abs(d - cur) <= (o.leap === 'step' ? 2 : 4) && d !== cur || Math.abs(d - cur) === 0 && srRandom() < .3);
    else cand = [cur - 1, cur + 1].filter(d => d >= lo && d <= hi && (!nextOnBeat || triad.some(t => Math.abs(t - d) <= 1)));
    if (!cand || !cand.length) cand = [near(cur)];
    cur = srRand(cand.flatMap(d => Math.abs(d - cur) <= 1 ? [d, d, d] : [d]));
    pitches.push(cur);
  });
  const restM = () => kind === 'compound'
    ? [{ id: 'rest', ev: Array.from({ length: beats }, () => ['qd', 1.5, 1]) }]
    : [{ id: 'rest', ev: [[beats === 4 ? 'w' : beats === 3 ? 'hd' : 'h', beats, 1]] }];
  const total = rhythm.length + delay * (P - 1), parts = [];
  for (let p = 0; p < P; p++) {
    const r = [];
    for (let k = 0; k < delay * p; k++) r.push(restM());
    r.push(...rhythm);
    while (r.length < total) r.push(restM());
    parts.push({ rhythm: r, pitches: pitches.slice(), clef: srPartClef(o, p) });
  }
  return { rhythm: parts[0].rhythm, pitches: parts[0].pitches, parts, canon: delay };
}
window.srDefaults = srDefaults;
