'use strict';
/* Interactive worksheets: the shared format and music-spelling helpers (pure code, no screen).
   A worksheet is { v:1, title, blocks:[...] }. A block is either a finished question
   (choice / text / noteName, with its answer) or a generator block { type:'gen', gen, opts }
   that WS.expand() turns into finished questions from a seed, so each student can get their own set. */
var WS = globalThis.WS || (globalThis.WS = {});   // shared by the browser and the homework server (which imports this same file)

WS.esc = typeof esc === 'function' ? esc : (s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

// Same small random generator for everyone, so the same seed always gives the same worksheet.
WS.hash = str => {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
};
WS.rng = seed => {
  let s = (typeof seed === 'string' ? WS.hash(seed) : seed) >>> 0;
  const r = () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ s >>> 15, s | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  r.int = (a, b) => a + Math.floor(r() * (b - a + 1));        // whole number from a to b
  r.pick = arr => arr[Math.floor(r() * arr.length)];
  r.shuffle = arr => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  return r;
};

// ---------- note spelling. A note is { l:'C'..'B', acc:-2..2, oct }
WS.LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
WS.LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
WS.pc = n => (((WS.LETTER_PC[n.l] + n.acc) % 12) + 12) % 12;
WS.accStr = acc => acc === 0 ? '' : acc > 0 ? '#'.repeat(acc) : 'b'.repeat(-acc);
WS.name = n => n.l + WS.accStr(n.acc);                       // "F#", "Bb" (ASCII, what answers are stored as)
// "F#" -> "F♯", "Bb" -> "B♭" for display (works on a whole sentence of note names)
WS.show = s => String(s).replace(/\b([A-G])([#b]{1,2})(?![a-zA-Z])/g, (m, l, a) => l + a.replace(/##/g, '𝄪').replace(/#/g, '♯').replace(/b/g, '♭'));
WS.vexKey = n => n.l.toLowerCase() + '/' + n.oct;

// Move a note up by `steps` letters (0 = same letter) and `semis` half steps; the spelling follows the letter.
// Returns null if it would need more than one sharp or flat (too fiddly for a first worksheet).
WS.above = (n, steps, semis) => {
  const abs = n.oct * 7 + WS.LETTERS.indexOf(n.l) + steps;
  const l = WS.LETTERS[((abs % 7) + 7) % 7], oct = Math.floor(abs / 7);
  let acc = (((WS.pc(n) + semis - WS.LETTER_PC[l]) % 12) + 12) % 12;
  if (acc > 6) acc -= 12;
  return Math.abs(acc) > 1 ? null : { l, acc, oct };
};

// Interval names. Number 1..8; quality P, M, m (kept to the ones students meet first).
WS.IV_SEMIS = [0, 2, 4, 5, 7, 9, 11, 12];                    // size of the major / perfect version of each number
WS.IV_PERFECT = [true, false, false, true, true, false, false, true];
WS.ivSemis = (num, q) => WS.IV_SEMIS[num - 1] + (q === 'm' ? -1 : 0);
WS.ivName = (num, q) => q + num;                             // "M3", "P5", "m7"
WS.ivWords = (num, q) => ({ P: 'Perfect', M: 'Major', m: 'Minor' }[q]) + ' ' + ['unison', '2nd', '3rd', '4th', '5th', '6th', '7th', 'octave'][num - 1];

// ---------- note lengths: 'w' 'h' 'q' '8' '16', with 'd' for a dot and 'r' for a rest. Beats count a quarter as 1.
WS.DUR_BEATS = { w: 4, h: 2, q: 1, 8: 0.5, 16: 0.25 };
WS.durBeats = d => { const m = /^(w|h|q|8|16)(d?)/.exec(d || 'w') || ['', 'w', '']; return WS.DUR_BEATS[m[1]] * (m[2] ? 1.5 : 1); };

// ---------- key signatures. fifths: -7 (7 flats) .. +7 (7 sharps)
WS.MAJOR_KEYS = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
WS.MINOR_KEYS = ['Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'G#', 'D#', 'A#'];
WS.keyOf = (fifths, minor) => (minor ? WS.MINOR_KEYS : WS.MAJOR_KEYS)[fifths + 7];
// What a major key signature does to a letter: +1 sharp, -1 flat, 0 nothing (an unknown key does nothing).
WS.keyAcc = (keySig, l) => {
  const f = WS.MAJOR_KEYS.includes(keySig) ? WS.MAJOR_KEYS.indexOf(keySig) - 7 : 0;
  return f > 0 && 'FCGDAEB'.indexOf(l) < f ? 1 : f < 0 && 'BEADGCF'.indexOf(l) < -f ? -1 : 0;
};
WS.sigWords = f => f === 0 ? 'no sharps or flats' : Math.abs(f) + (f > 0 ? ' sharp' : ' flat') + (Math.abs(f) === 1 ? '' : 's');

// ---------- answers. Students type "f#", "F♯", "bb", "B♭"; all become "F#", "Bb".
WS.norm = s => {
  s = String(s == null ? '' : s).trim().replace(/♯/g, '#').replace(/♭/g, 'b').replace(/♮/g, '').replace(/𝄪/g, '##').replace(/𝄫/g, 'bb').replace(/\s+/g, '');
  return s ? s[0].toUpperCase() + s.slice(1).replace(/B/g, 'b') : '';
};
WS.fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// ---------- worksheets
// Worksheets made since gv: 2 never repeat a question within a set. Older ones keep their exact questions
// (the server rebuilds them from the seed to grade, so changing them would change assigned homework).
// gv: 3 also spreads the right answers out (every answer comes up before any repeats), draws from bigger
// pools and leaves out choices that gave the answer away. WS.GV is what new worksheets are saved as.
WS.GV = 3;
// It asks the generator for more until it has enough different questions; if the options allow fewer
// different questions than asked for (say 15 notes from 9 possible), the rest repeat, never back to back.
// Rhythm questions all sit on one pitch, so their note lengths and time signature count too (pitch-only
// questions have neither, so their signatures are unchanged).
const wsSig = q => [q.prompt, q.notation ? q.notation.clef + (q.notation.keySig || '') + (q.notation.notes || []).flat().map(n => WS.name(n) + n.oct).sort().join() : '', q.type === 'choice' ? q.options[q.answer] : q.answer]
  .concat(q.notation && (q.notation.durs || q.notation.time) ? [(q.notation.durs || []).join() + (q.notation.time || '')] : []).join('|');
WS.noRepeats = (gen, r, o) => {
  const want = Math.max(1, Math.min(30, o.count || 6)), out = [], spare = [], seen = new Set();
  for (let round = 0; round < 8 && out.length < want; round++) {
    const got = gen(r, o);
    if (!got.length) break;
    got.forEach(q => { const s = wsSig(q); if (seen.has(s)) spare.push(q); else if (out.length < want) { seen.add(s); out.push(q); } });
  }
  for (const q of spare) {
    if (out.length >= want) break;
    if (wsSig(q) !== wsSig(out[out.length - 1])) out.push(q);
  }
  return out;
};
// Turn generator blocks into finished questions. The seed (e.g. class + student + assignment) decides
// the questions, so the same student always sees the same sheet and the server can rebuild it.
// A lesson part ({ type:'lesson', title, text, examples }) is not a question: it rides along on the first
// question after it as q.lead (a list, in case two lessons sit together), so it shows above that question
// and never changes the questions, their ids, the count or the score.
WS.expand = (sheet, seed) => {
  const out = [];
  let lead = null;
  const take = q => { if (lead) { q = Object.assign({}, q, { lead }); lead = null; } out.push(q); };
  for (const b of sheet.blocks || []) {
    // (id = the lesson part's own id, so the print preview can change that part when a teacher edits it there.)
    if (b.type === 'lesson') { (lead ||= []).push({ id: b.id, title: b.title || '', text: b.text || '', examples: b.examples || [] }); continue; }
    if (b.type !== 'gen') { take(b); continue; }
    const gen = WS.GENS && WS.GENS[b.gen];
    if (!gen) continue;
    const r = WS.rng(String(seed) + ':' + b.id);
    // gv 3 sets get o.gv, which turns on the newer draws (answers spread out, larger pools, fairer choices).
    // Older sheets get the options exactly as saved, so their questions never change.
    const o = sheet.gv >= 3 ? Object.assign({}, b.opts || {}, { gv: sheet.gv }) : (b.opts || {});
    const made = sheet.gv >= 2 ? WS.noRepeats(gen, r, o) : gen(r, o);
    made.forEach((q, i) => take(Object.assign({ points: b.points || 1 }, q, { id: b.id + '.' + (i + 1) })));
  }
  return out;
};

// Lessons after the last question (including a lesson-only sheet) don't ride on a following question,
// so print, online preview, and student screens render them at the bottom via WS.trailingLessons(sheet).
WS.trailingLessons = sheet => {
  const bs = (sheet && sheet.blocks) || [];
  let lastQ = -1;
  bs.forEach((b, i) => { if (b.type !== 'lesson') lastQ = i; });
  return bs.slice(lastQ + 1).filter(b => b.type === 'lesson')
    .map(b => ({ id: b.id, title: b.title || '', text: b.text || '', examples: b.examples || [] }));
};

WS.validate = sheet => {
  const errs = [];
  if (!sheet || sheet.v !== 1 || !Array.isArray(sheet.blocks)) return ['Not a worksheet'];
  const ids = new Set();
  sheet.blocks.forEach((b, i) => {
    if (!b.id || ids.has(b.id)) errs.push('Question ' + (i + 1) + ' needs its own id');
    ids.add(b.id);
    if (b.type === 'gen') { if (!WS.GENS || !WS.GENS[b.gen]) errs.push('Unknown question set: ' + b.gen); return; }
    if (b.type === 'lesson') { if (!String(b.title || '').trim() && !String(b.text || '').trim()) errs.push('Part ' + (i + 1) + ' (a lesson) needs some words'); return; }
    if (!['choice', 'text', 'noteName'].includes(b.type)) errs.push('Question ' + (i + 1) + ' has an unknown type');
    if (b.type === 'choice' && (!Array.isArray(b.options) || b.options.length < 2 || !(b.answer >= 0 && b.answer < b.options.length))) errs.push('Question ' + (i + 1) + ' needs choices and an answer');
    if (b.type !== 'choice' && !b.answer) errs.push('Question ' + (i + 1) + ' needs an answer');
  });
  return errs;
};
