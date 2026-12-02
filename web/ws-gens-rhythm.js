'use strict';
/* Worksheet question sets about rhythm: note and rest values, beats in a measure, counting, time signatures.
   Loaded after ws-gens.js (it uses WS.genKit). Every answer is worked out from the note lengths themselves,
   so the right choice is right by arithmetic, not by a typed-in answer table. Rhythms are drawn on B4 (the
   middle line) because only the lengths matter here. */
var WS = globalThis.WS || (globalThis.WS = {});
(() => {
  const K = WS.genKit, B4 = () => ({ l: 'B', acc: 0, oct: 4 });
  const VALUE = { w: 'Whole', h: 'Half', q: 'Quarter', 8: 'Eighth', 16: 'Sixteenth' };
  // 'hd' -> "Dotted half note", 'qr' -> "Quarter rest"
  const lenName = d => { const m = /^(w|h|q|8|16)(d?)(r?)$/.exec(d); return (m[2] ? 'Dotted ' + VALUE[m[1]].toLowerCase() : VALUE[m[1]]) + (m[3] ? ' rest' : ' note'); };
  const FRAC = { 0.25: '¼', 0.5: '½', 0.75: '¾' };
  const beatWords = b => { const w = Math.floor(b), f = FRAC[b - w] || ''; return (w ? String(w) : '') + f || '0'; };
  // rhythm: drawn on a one-line rhythm staff, since only the lengths matter (the notes stay on B4 underneath).
  const staff = (durs, time) => Object.assign({ clef: 'treble', rhythm: true, notes: durs.map(() => [B4()]), durs: durs.slice() }, time ? { time } : {});
  const beatsOf = durs => durs.reduce((s, d) => s + WS.durBeats(d), 0);

  // One beat (a quarter note's worth) or two, as note lengths plus where each sounding note starts in the beat.
  const ONE = [['q'], ['8', '8'], ['qr'], ['8r', '8'], ['8', '8r']];
  const ONE_16 = [['16', '16', '16', '16'], ['8', '16', '16'], ['16', '16', '8']];
  const TWO = [['h'], ['qd', '8']];
  // A measure of `beats` quarter beats, built a beat at a time. Two-beat pieces start on strong beats only
  // (beat 1 or 3 in 4/4, any beat in 3/4), so the music looks the way students usually see it.
  function measure(r, beats, o) {
    const ones = ONE.filter(p => o.rests || !p.some(d => d.includes('r'))).concat(o.sixteenths ? ONE_16 : []);
    const out = [];
    for (let at = 0; at < beats;) {
      const twoOk = beats - at >= 2 && (beats === 3 || at % 2 === 0) && r() < 0.35;
      const p = twoOk ? r.pick(TWO) : r.pick(ones);
      out.push(p); at += twoOk ? 2 : 1;
    }
    return out;
  }
  // The counts each sounding note starts on: "1 + 2 3 e + a 4" (with whole beats of rests in parentheses: "1 (2) (3) + 4").
  const SUB = { 0: '', 0.25: 'e', 0.5: '+', 0.75: 'a' };
  function counts(pieces) {
    const words = []; let at = 0;
    pieces.flat().forEach(d => {
      const dur = WS.durBeats(d);
      if (d.includes('r')) {
        for (let b = Math.ceil(at - 1e-6); b < at + dur - 1e-6; b++) words.push('(' + (b + 1) + ')');
      } else {
        const beat = Math.floor(at + 1e-9), sub = SUB[Math.round((at - beat) * 4) / 4]; words.push(sub ? sub : String(beat + 1));
      }
      at += dur;
    });
    return words.join(' ');
  }

  // ---------- note and rest values: name the symbol, or say how many beats it gets
  function genValues(r, o) {
    const out = [], n = K.count(o, 6), kinds = K.kinds(o, ['name', 'beats']);
    const pool = ['w', 'h', 'q', '8'].concat(o.sixteenths ? ['16'] : [], o.dots ? ['hd', 'qd'] : [], o.dots && o.sixteenths ? ['8d'] : []);
    const all = pool.concat(o.rests ? pool.filter(d => !d.includes('d')).map(d => d + 'r') : []);
    for (let i = 0; i < n; i++) {
      const d = r.pick(all), kind = kinds[i % kinds.length];
      if (kind === 'name') {
        out.push(K.choice(r, 'What is this called?', lenName(d), all.filter(x => x !== d).map(lenName), { notation: staff([d]), explain: 'It is a ' + lenName(d).toLowerCase() + '.' }));
      } else {
        const right = beatWords(WS.durBeats(d)), wrongs = [4, 3, 2, 1.5, 1, 0.5, 0.25, 6, 0.75].map(beatWords);
        out.push(K.choice(r, 'In 4/4 time, how many beats does this get?', right, wrongs,
          { notation: staff([d], '4/4'), explain: 'In 4/4 the quarter note gets one beat, so a ' + lenName(d).toLowerCase() + ' gets ' + right + (WS.durBeats(d) === 1 ? ' beat.' : ' beats.') }));
      }
    }
    return out;
  }

  // ---------- beats in a measure: which note finishes the measure, or how many beats are shown
  const FILL = { 0.5: '8', 1: 'q', 1.5: 'qd', 2: 'h', 3: 'hd' };
  function genBeats(r, o) {
    const out = [], n = K.count(o, 6), kinds = K.kinds(o, ['finish', 'total']);
    for (let i = 0; i < n; i++) {
      if (kinds[i % kinds.length] === 'finish') {
        const beats = o.time && /^(2|3|4)\/4$/.test(o.time) ? Number(o.time[0]) : r.pick([2, 3, 4]);
        // Disallow off-beat dotted quarters and beat-2 dotted halves crossing 4/4's midpoint.
        const gap = r.pick(Object.keys(FILL).map(Number).filter(g => g < beats && g !== 1.5 && !(beats === 4 && g === 3)));
        const have = beats - gap, durs = measure(r, Math.floor(have), o).flat().concat(have % 1 ? ['8'] : []);
        const right = lenName(FILL[gap]), time = beats + '/4';
        out.push(K.choice(r, 'This measure of ' + time + ' needs one more note at the end. Which note finishes it?', right,
          Object.keys(FILL).filter(g => Number(g) !== gap).map(g => lenName(FILL[g])),
          { notation: staff(durs, time), explain: 'It has ' + beatWords(beats - gap) + ' of ' + beats + ' beats, so it needs ' + beatWords(gap) + ' more: a ' + right.toLowerCase() + '.' }));
      } else {
        const beats = r.int(2, 6), durs = measure(r, beats, o).flat(), right = String(beats);
        // No time signature: the rhythm is any length (often not a full 4/4 measure), so the beat is named instead.
        out.push(K.choice(r, 'How many beats long is this rhythm? (A quarter note gets one beat.)', right, [beats - 2, beats - 1, beats + 1, beats + 2].filter(x => x > 0).map(String),
          { notation: staff(durs), explain: 'A quarter note gets one beat, and these add up to ' + beats + ' beats.' }));
      }
    }
    return out;
  }

  // ---------- counting: which counts do the notes start on?
  function genCounting(r, o) {
    const out = [], n = K.count(o, 6), times = o.time && o.time !== 'mixed' ? [o.time] : ['2/4', '3/4', '4/4'];
    const ones = ONE.filter(p => o.rests || !p.some(d => d.includes('r'))).concat(o.sixteenths ? ONE_16 : []);
    for (let tries = 0; out.length < n && tries < n * 20; tries++) {
      const time = r.pick(times), beats = Number(time[0]), pieces = measure(r, beats, o), right = counts(pieces);
      if (!pieces.flat().some(d => !d.includes('r')) || !right) continue;   // all rests: nothing to count
      // Wrong answers: the same measure with one beat changed, so they look close but count differently.
      const wrongs = [];
      for (let k = 0; k < 12; k++) {
        const at = r.int(0, pieces.length - 1), swap = pieces.slice();
        swap[at] = beatsOf(pieces[at]) === 2 ? r.pick(TWO.concat([['q', 'q'], ['8', '8', 'q']])) : r.pick(ones);
        if (swap.flat().some(d => !d.includes('r'))) wrongs.push(counts(swap));
      }
      const q = K.choice(r, 'Which counts do the notes start on?', right, wrongs.filter(w => w), { notation: staff(pieces.flat(), time), explain: 'The notes start on ' + right + '.' });
      if (q.options.length === 4) out.push(q);
    }
    return out;
  }

  // ---------- time signatures: what the numbers mean, or which one fits a measure
  const BOTTOM = { 2: 'Half note', 4: 'Quarter note', 8: 'Eighth note' };
  function genTime(r, o) {
    const out = [], n = K.count(o, 6), kinds = K.kinds(o, ['meaning', 'which']);
    const sigs = ['2/4', '3/4', '4/4'].concat(o.compound ? ['2/2', '3/8', '6/8', '9/8', '12/8'] : []);
    for (let i = 0; i < n; i++) {
      if (kinds[i % kinds.length] === 'meaning') {
        const time = r.pick(sigs), [top, bot] = time.split('/').map(Number), nt = { clef: 'treble', rhythm: true, time, notes: [] };
        if (r() < 0.5) {
          const compound = /^(6|9|12)\/8$/.test(time);
          out.push(K.choice(r, 'What does the bottom number of ' + time + ' stand for?', BOTTOM[bot], ['Whole note', 'Half note', 'Quarter note', 'Eighth note', 'Sixteenth note'],
            { notation: nt, explain: compound
              ? 'In ' + time + ', the bottom 8 stands for the eighth note (grouped in threes into ' + (top / 3) + ' dotted-quarter beats per measure).'
              : 'A bottom ' + bot + ' means the ' + BOTTOM[bot].toLowerCase() + ' is the counting unit.' }));
        } else {
          const unit = BOTTOM[bot].toLowerCase() + 's';
          out.push(K.choice(r, 'How many ' + unit + ' fill one measure of ' + time + '?', String(top), [top - 1, top + 1, top + 2, top * 2, bot].filter(x => x > 0 && x !== top).map(String),
            { notation: nt, explain: 'The top number, ' + top + ', says how many ' + unit + ' are in each measure.' }));
        }
      } else {
        // 6/8 and 2/2 fill the same time as 3/4 and 4/4, so they are never offered here (both would fit).
        const beats = r.pick([2, 3, 4]), durs = measure(r, beats, o).flat(), right = beats + '/4';
        out.push(K.choice(r, 'Which time signature fits this measure?', right, ['2/4', '3/4', '4/4', '5/4'],
          { notation: staff(durs), explain: 'It adds up to ' + beats + ' quarter-note beats, so ' + right + '.' }));
      }
    }
    return out;
  }

  Object.assign(WS.GENS, { noteValues: genValues, beats: genBeats, counting: genCounting, timeSigs: genTime });
  Object.assign(WS.GEN_INFO, {
    noteValues: { group: 'Rhythm', label: 'Note and rest values', blurb: 'Name notes and rests, and how many beats they get.', opts: { count: 6, rests: true, dots: false, sixteenths: false } },
    beats: { group: 'Rhythm', label: 'Beats in a measure', blurb: 'Finish a measure, or add up the beats.', opts: { count: 6, rests: false, sixteenths: false } },
    counting: { group: 'Rhythm', label: 'Counting rhythms', blurb: 'Match a rhythm to its counts (1 + 2 +).', opts: { count: 6, time: '4/4', rests: false, sixteenths: false } },
    timeSigs: { group: 'Rhythm', label: 'Time signatures', blurb: 'What the numbers mean, and which one fits.', opts: { count: 6, compound: false } },
  });
  const rests = { k: 'rests', label: 'Include rests' }, sixteenths = { k: 'sixteenths', label: 'Sixteenth notes' };
  Object.assign(WS.GEN_FIELDS, {
    noteValues: [{ k: 'kinds', label: 'Questions', multi: [['name', 'Name the note or rest'], ['beats', 'How many beats']] }, rests, { k: 'dots', label: 'Dotted notes' }, sixteenths],
    beats: [{ k: 'kinds', label: 'Questions', multi: [['finish', 'Which note finishes the measure'], ['total', 'How many beats in all']] },
      { k: 'time', label: 'Time signature', choices: [['', 'Mixed (2/4, 3/4, 4/4)'], ['2/4', '2/4'], ['3/4', '3/4'], ['4/4', '4/4']] }, rests, sixteenths],
    counting: [{ k: 'time', label: 'Time signature', choices: [['2/4', '2/4'], ['3/4', '3/4'], ['4/4', '4/4'], ['mixed', 'Mixed']] }, rests, sixteenths],
    timeSigs: [{ k: 'kinds', label: 'Questions', multi: [['meaning', 'What the numbers mean'], ['which', 'Which one fits the measure']] }, { k: 'compound', label: 'Include 2/2, 3/8, 6/8, 9/8, 12/8' }],
  });
})();
