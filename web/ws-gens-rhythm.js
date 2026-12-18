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
  // Count each attack and mark silent counts, including an eighth rest on the "and".
  const SUB = { 0: '', 0.25: 'e', 0.5: '+', 0.75: 'a' };
  function counts(pieces) {
    const words = []; let at = 0;
    pieces.flat().forEach(d => {
      const dur = WS.durBeats(d);
      if (d.includes('r')) {
        if (at % 1) words.push('(' + SUB[at % 1] + ')');
        for (let b = Math.ceil(at - 1e-6); b < at + dur - 1e-6; b++) words.push('(' + (b + 1) + ')');
      } else {
        const beat = Math.floor(at + 1e-9), sub = SUB[Math.round((at - beat) * 4) / 4]; words.push(sub ? sub : String(beat + 1));
      }
      at += dur;
    });
    return words.join(' ');
  }

  // ---------- note and rest values: name the symbol, or say how many beats it gets
  const beatsText = b => beatWords(b) + (b > 1 ? ' beats' : ' beat');
  // "How many eighth notes equal one half note?" (gv 3): two plain note lengths, a whole number each way.
  function equalQuestion(r, pairs) {
    const [s, b] = pairs(), ratio = Math.round(WS.durBeats(b) / WS.durBeats(s)), small = lenName(s).toLowerCase(), big = lenName(b).toLowerCase();
    const wrongs = [ratio + 1, ratio - 1, ratio * 2, ratio / 2, ratio + 2, 2, 3, 4, 8].filter(x => x > 0 && Number.isInteger(x) && x !== ratio).map(String);
    return K.order(K.choice(r, 'How many ' + small + 's equal one ' + big + '?', String(ratio), wrongs,
      { explain: K.cap(K.art(big) + big) + ' lasts ' + beatsText(WS.durBeats(b)) + ' and ' + K.art(small) + small + ' lasts ' + beatsText(WS.durBeats(s)) + ', so ' + ratio + ' fit.' }), Number);
  }
  const BEAT_VALUES = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6];
  function genValues(r, o) {
    const v3 = o.gv >= 3, out = [], n = K.count(o, 6), kinds = K.kinds(o, v3 ? ['name', 'beats', 'equal'] : ['name', 'beats']);
    const pool = ['w', 'h', 'q', '8'].concat(o.sixteenths ? ['16'] : [], o.dots ? ['hd', 'qd'] : [], o.dots && o.sixteenths ? ['8d'] : []);
    const all = pool.concat(o.rests ? pool.filter(d => !d.includes('d')).map(d => d + 'r') : []);
    // gv 3: every symbol comes up before any repeats; "how many fit" questions run through the plain note pairs.
    const nextD = v3 ? K.deck(r, all) : () => r.pick(all);
    // The pairs are grouped by their answer (2, 4, 8, 16), so each answer comes up before any repeats
    // (otherwise "2" would be right for half of them: half in whole, quarter in half, eighth in quarter).
    const plain = pool.filter(d => !d.includes('d')), byRatio = {};
    plain.forEach(b => plain.forEach(s => { if (WS.durBeats(s) < WS.durBeats(b)) (byRatio[WS.durBeats(b) / WS.durBeats(s)] ||= []).push([s, b]); }));
    const nextRatio = v3 ? K.deck(r, Object.keys(byRatio)) : null, nextPair = v3 ? () => r.pick(byRatio[nextRatio()]) : null;
    const rank = s => { const d = all.find(x => lenName(x) === s); return -WS.durBeats(d) + (d.includes('r') ? 0.001 : 0); };
    for (let i = 0; i < n; i++) {
      const kind = kinds[i % kinds.length];
      if (kind === 'equal') { out.push(equalQuestion(r, nextPair)); continue; }
      const d = nextD();
      if (kind === 'name') {
        const q = K.choice(r, 'Name this note' + (o.rests ? ' or rest' : '') + '.', lenName(d), all.filter(x => x !== d).map(lenName),
          { notation: staff([d]), explain: 'It is ' + K.art(lenName(d)) + lenName(d).toLowerCase() + '.',
            why: v3 ? t => { const x = all.find(y => lenName(y) === t); return x ? t + ' ' + (x.includes('r') ? 'lasts ' : 'gets ') + beatWords(WS.durBeats(x)) + (WS.durBeats(x) > 1 ? ' beats' : ' beat') + ' in 4/4. This one gets ' + beatWords(WS.durBeats(d)) + (WS.durBeats(d) > 1 ? ' beats.' : ' beat.') : ''; } : null });
        out.push(v3 ? K.order(q, rank) : q);
      } else {
        const right = beatWords(WS.durBeats(d)), wrongs = (v3 ? BEAT_VALUES.slice(1, 8).filter(x => x !== 0.75 && x !== 6) : [4, 3, 2, 1.5, 1, 0.5, 0.25, 6, 0.75]).map(beatWords);
        const q = K.choice(r, 'In 4/4 time, how many beats does this get?', right, wrongs,
          { notation: staff([d], '4/4'), explain: 'In 4/4 the quarter note gets one beat, so ' + K.art(lenName(d)) + lenName(d).toLowerCase() + (d.includes('r') ? ' lasts ' : ' gets ') + right + (WS.durBeats(d) === 1 ? ' beat.' : ' beats.') });
        out.push(v3 ? K.order(q, s => BEAT_VALUES.find(b => beatWords(b) === s)) : q);
      }
    }
    return out;
  }

  // ---------- ties and off-the-beat notes (gv 3, in the "beats in a measure" set)
  // Two notes joined by a tie sound as one long note, so their lengths add up.
  const TIES = [['q', 'q'], ['h', 'q'], ['q', 'h'], ['h', 'h'], ['8', '8'], ['q', '8'], ['8', 'q'], ['qd', '8'], ['hd', 'q']];
  function tiedQuestion(r, pair) {
    const total = beatsOf(pair), right = beatWords(total), first = beatWords(WS.durBeats(pair[0])), second = beatWords(WS.durBeats(pair[1]));
    const wrongs = [first, second, total + 1, total - 1, total + 2, total * 2].map(x => (typeof x === 'number' ? (x > 0 ? beatWords(x) : '') : x)).filter(x => x && x !== right);
    const q = K.choice(r, 'These two notes are tied. How many beats do they last together? (A quarter note = 1 beat)', right, wrongs,
      { notation: Object.assign(staff(pair), { ties: [0] }), explain: 'A tie joins two notes into one long note: ' + beatWords(WS.durBeats(pair[0])) + ' + ' + beatWords(WS.durBeats(pair[1])) + ' = ' + right + '.',
        why: () => 'A tie joins the two notes into one, so add their beats together.' });
    return K.order(q, s => { const m = /^(\d*)([¼½¾]?)$/.exec(s); return Number(m[1] || 0) + (FRAC_OF[m[2]] || 0); });
  }
  const FRAC_OF = { '¼': 0.25, '½': 0.5, '¾': 0.75 };
  // An eighth, a quarter, an eighth: the quarter starts halfway through a beat. Starting between the beats is called syncopation.
  function offbeatQuestion(r, k) {
    const durs = Array(k).fill('q').concat(['8', 'q', '8'], Array(2 - k).fill('q')), right = 'Halfway between beats ' + (k + 1) + ' and ' + (k + 2);
    const wrongs = [k, k + 1, k + 2, k + 3].filter(b => b >= 1 && b <= 4).map(b => 'On beat ' + b);
    return K.choice(r, 'In this 4/4 measure, where does the quarter note between the two eighth notes start?', right, wrongs,
      { notation: staff(durs, '4/4'), explain: 'The first eighth note lasts half a beat, so the quarter note starts halfway between beats ' + (k + 1) + ' and ' + (k + 2) + '. Notes that start between the beats make syncopation.',
        why: t => 'That is a beat itself. Here an eighth note comes first, so the next note starts halfway through the beat.' });
  }

  // ---------- beats in a measure: which note finishes the measure, or how many beats are shown
  const FILL ={ 0.5: '8', 1: 'q', 1.5: 'qd', 2: 'h', 3: 'hd' };
  function genBeats(r, o) {
    const v3 = o.gv >= 3, out = [], n = K.count(o, 6), kinds = K.kinds(o, v3 ? ['finish', 'total', 'tied', 'offbeat'] : ['finish', 'total']);
    // gv 3: every possible fill (per time signature) and every total comes up before any repeats.
    const fills = {}, nextTotal = v3 ? K.deck(r, [2, 3, 4, 5, 6]) : null, nextTie = v3 ? K.deck(r, TIES) : null, nextStart = v3 ? K.deck(r, [0, 1, 2]) : null;
    for (let i = 0; i < n; i++) {
      if (kinds[i % kinds.length] === 'tied') { out.push(tiedQuestion(r, nextTie())); continue; }
      if (kinds[i % kinds.length] === 'offbeat') { out.push(offbeatQuestion(r, nextStart())); continue; }
      if (kinds[i % kinds.length] === 'finish') {
        const beats = o.time && /^(2|3|4)\/4$/.test(o.time) ? Number(o.time[0]) : r.pick([2, 3, 4]);
        // Disallow off-beat dotted quarters and beat-2 dotted halves crossing 4/4's midpoint.
        const okGaps = Object.keys(FILL).map(Number).filter(g => g < beats && g !== 1.5 && !(beats === 4 && g === 3));
        const gap = v3 ? (fills[beats] ||= K.deck(r, okGaps))() : r.pick(okGaps);
        const have = beats - gap, durs = measure(r, Math.floor(have), o).flat().concat(have % 1 ? ['8'] : []);
        const rest = v3 && o.rests && r() < 0.4, end = rest ? 'r' : '';   // gv 3: with rests on, sometimes it is a rest that finishes it
        const right = lenName(FILL[gap] + end), time = beats + '/4', length = {};
        Object.keys(FILL).forEach(g => { length[lenName(FILL[g] + end)] = Number(g); });
        const q = K.choice(r, 'Which ' + (rest ? 'rest' : 'note') + ' finishes this ' + time + ' measure?', right,
          Object.keys(FILL).filter(g => Number(g) !== gap).map(g => lenName(FILL[g] + end)),
          { notation: staff(durs, time), explain: 'It has ' + beatWords(beats - gap) + ' of ' + beats + ' beats, so it needs ' + beatWords(gap) + ' more: ' + K.art(right) + right.toLowerCase() + '.' });
        out.push(v3 ? K.order(q, s => length[s]) : q);
      } else {
        const beats = v3 ? nextTotal() : r.int(2, 6), durs = measure(r, beats, o).flat(), right = String(beats);
        // No time signature: the rhythm is any length (often not a full 4/4 measure), so the beat is named instead.
        const q = K.choice(r, 'How many beats is this rhythm? (A quarter note = 1 beat)', right, [beats - 2, beats - 1, beats + 1, beats + 2].filter(x => x > 0).map(String),
          { notation: staff(durs), explain: 'A quarter note gets one beat, and these add up to ' + beats + ' beats.' });
        out.push(v3 ? K.order(q, Number) : q);
      }
    }
    return out;
  }

  // ---------- counting: which counts do the notes start on?
  function genCounting(r, o) {
    const out = [], n = K.count(o, 6), times = o.time && o.time !== 'mixed' ? [o.time] : ['2/4', '3/4', '4/4'];
    const ones = ONE.filter(p => o.rests || !p.some(d => d.includes('r'))).concat(o.sixteenths ? ONE_16 : []);
    const nextTime = o.gv >= 3 ? K.deck(r, times) : () => r.pick(times);   // gv 3: each time signature before any repeats
    for (let tries = 0; out.length < n && tries < n * 20; tries++) {
      const time = nextTime(), beats = Number(time[0]), pieces = measure(r, beats, o), right = counts(pieces);
      if (!pieces.flat().some(d => !d.includes('r')) || !right) continue;   // all rests: nothing to count
      // Wrong answers: the same measure with one beat changed, so they look close but count differently.
      const wrongs = [];
      for (let k = 0; k < 12; k++) {
        const at = r.int(0, pieces.length - 1), swap = pieces.slice();
        swap[at] = beatsOf(pieces[at]) === 2 ? r.pick(TWO.concat([['q', 'q'], ['8', '8', 'q']])) : r.pick(ones);
        if (swap.flat().some(d => !d.includes('r'))) wrongs.push(counts(swap));
      }
      // Shuffle with the original labels so existing students keep the same answer indices.
      // A quarter and an eighth followed by a rest used to share one label. Prefer the actual measure.
      const labels = new Map();
      const key = text => {
        const old = text.replace(/ \(\+\)/g, '');
        if (!labels.has(old)) labels.set(old, text);
        return old;
      };
      const q = K.choice(r, 'How do you count this rhythm?', key(right), wrongs.filter(w => w).map(key),
        { notation: staff(pieces.flat(), time), explain: right.includes('(') ? 'Count ' + right + '. Rest on the counts in parentheses.' : 'The notes start on ' + right + '.' });
      q.options = q.options.map(k => labels.get(k));
      if (q.options.length === 4) out.push(q);
    }
    return out;
  }

  // ---------- time signatures: what the numbers mean, or which one fits a measure
  const BOTTOM = { 2: 'Half note', 4: 'Quarter note', 8: 'Eighth note' };
  function genTime(r, o) {
    const v3 = o.gv >= 3, out = [], n = K.count(o, 6), kinds = K.kinds(o, v3 ? ['meaning', 'which', 'top'].concat(o.compound ? ['pulse'] : []) : ['meaning', 'which']);
    const sigs = ['2/4', '3/4', '4/4'].concat(o.compound ? ['2/2', '3/8', '6/8', '9/8', '12/8'] : []);
    // gv 3: every time signature and every measure length comes up before any repeats. When every signature ends
    // in 4 the bottom number is always "quarter note", so that question is only asked once compound ones are on.
    const nextSig = v3 ? K.deck(r, sigs) : () => r.pick(sigs), nextBeats = v3 ? K.deck(r, [2, 3, 4]) : () => r.pick([2, 3, 4]);
    const nextSimple = v3 ? K.deck(r, ['2/4', '3/4', '4/4']) : null, nextCompound = v3 && o.compound ? K.deck(r, ['6/8', '9/8', '12/8']) : null, varied = sigs.some(s => !s.endsWith('/4'));
    const noteRank = s => ['Whole note', 'Half note', 'Quarter note', 'Eighth note', 'Sixteenth note'].indexOf(s);
    for (let i = 0; i < n; i++) {
      const kind = kinds[i % kinds.length];
      if (kind === 'pulse') {
        // Compound time: 6/8 is felt as 2 big beats of three eighth notes, not 6.
        const time = nextCompound(), top = Number(time.split('/')[0]), right = String(top / 3);
        out.push(K.order(K.choice(r, 'When you count ' + time + ' with the main beats (not every eighth note), how many beats are in a measure?', right, ['2', '3', '4', '6', '9', '12'].filter(x => x !== right),
          { notation: { clef: 'treble', rhythm: true, time, notes: [] }, explain: time + ' has ' + top + ' eighth notes, grouped in threes: ' + right + ' main beats, each a dotted quarter note.',
            why: t => Number(t) === top ? 'That counts every eighth note. In ' + time + ' they are grouped in threes.' : 'Group the ' + top + ' eighth notes in threes to find the main beats.' }), Number));
        continue;
      }
      if (kind === 'top') {
        // What a number tells you: the top one (beats in a measure) or the bottom one (which note gets the beat), so the right answer varies.
        const time = nextSimple(), topNum = r() < 0.5, beatsIn = 'How many beats are in each measure', noteOf = 'Which kind of note gets one beat';
        out.push(K.choice(r, 'What does the ' + (topNum ? 'top' : 'bottom') + ' number of ' + time + ' tell you?', topNum ? beatsIn : noteOf, [topNum ? noteOf : beatsIn, 'How fast to play', 'How loud to play'],
          { notation: { clef: 'treble', rhythm: true, time, notes: [] }, explain: 'The top number says how many beats are in each measure; the bottom number says which note gets one beat.' }));
      } else if (kind === 'meaning') {
        const time = nextSig(), [top, bot] = time.split('/').map(Number), nt = { clef: 'treble', rhythm: true, time, notes: [] };
        if (r() < 0.5 && (!v3 || varied)) {
          const compound = /^(6|9|12)\/8$/.test(time);
          const q = K.choice(r, 'What does the bottom number of ' + time + ' stand for?', BOTTOM[bot], ['Whole note', 'Half note', 'Quarter note', 'Eighth note', 'Sixteenth note'],
            { notation: nt, explain: compound
              ? 'In ' + time + ', the bottom 8 stands for the eighth note (grouped in threes into ' + (top / 3) + ' dotted-quarter beats per measure).'
              : 'A bottom ' + bot + ' means the ' + BOTTOM[bot].toLowerCase() + ' is the counting unit.' });
          out.push(v3 ? K.order(q, noteRank) : q);
        } else {
          const unit = BOTTOM[bot].toLowerCase() + 's';
          const q = K.choice(r, 'How many ' + unit + ' fill one measure of ' + time + '?', String(top), [top - 1, top + 1, top + 2, top * 2, bot].filter(x => x > 0 && x !== top).map(String),
            { notation: nt, explain: 'The top number, ' + top + ', says how many ' + unit + ' are in each measure.' });
          out.push(v3 ? K.order(q, Number) : q);
        }
      } else {
        // 6/8 and 2/2 fill the same time as 3/4 and 4/4, so they are never offered here (both would fit).
        const beats = nextBeats(), durs = measure(r, beats, o).flat(), right = beats + '/4';
        const q = K.choice(r, 'Which time signature fits this measure?', right, ['2/4', '3/4', '4/4', '5/4'],
          { notation: staff(durs), explain: 'It adds up to ' + beats + ' quarter-note beats, so ' + right + '.' });
        out.push(v3 ? K.order(q, parseFloat) : q);
      }
    }
    return out;
  }

  Object.assign(WS.GENS, { noteValues: genValues, beats: genBeats, counting: genCounting, timeSigs: genTime });
  Object.assign(WS.GEN_INFO, {
    noteValues: { group: 'Rhythm', label: 'Note and rest values', blurb: 'Name notes and rests, and how many beats they get.', opts: { count: 6, rests: true, dots: false, sixteenths: false } },
    beats: { group: 'Rhythm', label: 'Beats in a measure', blurb: 'Finish a measure, or add up the beats.', opts: { count: 6, rests: false, sixteenths: false } },
    counting: { group: 'Rhythm', label: 'Counting rhythms', blurb: 'Match a rhythm to its counts (1 + 2 +).', opts: { count: 6, time: '4/4', rests: false, sixteenths: false } },
    timeSigs: { group: 'Rhythm', label: 'Time signatures', blurb: 'What the numbers mean and which one fits.', opts: { count: 6, compound: false } },
  });
  const rests = { k: 'rests', label: 'Include rests' }, sixteenths = { k: 'sixteenths', label: 'Sixteenth notes' };
  Object.assign(WS.GEN_FIELDS, {
    noteValues: [{ k: 'kinds', label: 'Questions', multi: [['name', 'Name the note or rest'], ['beats', 'How many beats'], ['equal', 'How many fit in a longer note']] }, rests, { k: 'dots', label: 'Dotted notes' }, sixteenths],
    beats: [{ k: 'kinds', label: 'Questions', multi: [['finish', 'Which note finishes the measure'], ['total', 'How many beats in all'], ['tied', 'How long are tied notes'], ['offbeat', 'Where an off-the-beat note starts']] },
      { k: 'time', label: 'Time signature', choices: [['', 'Mixed (2/4, 3/4, 4/4)'], ['2/4', '2/4'], ['3/4', '3/4'], ['4/4', '4/4']] }, rests, sixteenths],
    counting: [{ k: 'time', label: 'Time signature', choices: [['2/4', '2/4'], ['3/4', '3/4'], ['4/4', '4/4'], ['mixed', 'Mixed']] }, rests, sixteenths],
    timeSigs: [{ k: 'kinds', label: 'Questions', multi: [['meaning', 'What the numbers mean'], ['which', 'Which one fits the measure'], ['top', 'What each number tells you'], ['pulse', 'Main beats in 6/8, 9/8, 12/8 (needs those on)']] }, { k: 'compound', label: 'Include 2/2, 3/8, 6/8, 9/8, 12/8' }],
  });
})();
