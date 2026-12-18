// Are the worksheet questions right? This re-works every answer a second, independent way (plain semitone
// and sixteenth-note arithmetic written here, not the generators' own helpers) across many seeds and every
// setting, and checks that exactly one choice is right: the marked one passes, every other choice fails.
// Golden answers a music teacher would know by heart are checked too.
// usage: jsc tests/ws-accuracy-test.js -- web/ws-format.js web/ws-gens.js web/ws-gens-rhythm.js web/ws-gens-pitch.js web/ws-gens-words.js web/ws-marks.js web/ws-grade.js ws-accuracy-test
for (const f of arguments) if (f.endsWith('.js')) load(f);

let pass = 0, fail = 0;
const fails = {};
const ok = (c, msg) => { if (c) pass++; else { fail++; if (!fails[msg.split(':')[0]]) { fails[msg.split(':')[0]] = 1; print('FAIL: ' + msg); } } };

// ---------- independent music arithmetic
const LET = 'CDEFGAB', PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const mod = (a, m) => ((a % m) + m) % m;
const parse = s => { const m = /^([A-G])(#|b)?$/.exec(s); return m && { l: m[1], acc: m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0 }; };
const pcOf = n => mod(PC[n.l] + n.acc, 12);
const midi = n => (n.oct + 1) * 12 + PC[n.l] + n.acc;
const step = (a, b) => mod(LET.indexOf(b.l) - LET.indexOf(a.l), 7);       // letters from a up to b
const nm = n => n.l + (n.acc > 0 ? '#'.repeat(n.acc) : 'b'.repeat(-n.acc));
// Spell a scale from its tonic and half-step pattern: one letter per degree, accidental from the pattern.
const spellScale = (t, pat) => pat.map((s, i) => { const l = LET[(LET.indexOf(t.l) + i) % 7]; let acc = mod(pcOf(t) + s - PC[l], 12); if (acc > 6) acc -= 12; return { l, acc }; });
const PAT = { major: [0, 2, 4, 5, 7, 9, 11], 'natural minor': [0, 2, 3, 5, 7, 8, 10], minor: [0, 2, 3, 5, 7, 8, 10], 'harmonic minor': [0, 2, 3, 5, 7, 8, 11], 'melodic minor': [0, 2, 3, 5, 7, 9, 11] };
const right = q => q.options[q.answer];
const wrongs = q => q.options.filter((_, i) => i !== q.answer);
const onlyRight = (q, test, label) => { ok(test(right(q)), label + ': marked answer fails the check: ' + q.prompt + ' -> ' + right(q)); wrongs(q).forEach(w => ok(!test(w), label + ': a wrong choice also passes: ' + q.prompt + ' -> ' + w)); };
const notesOf = q => q.notation.notes.flat();
const keyOfPrompt = p => { const m = /In ([A-G][#b]?) (major|minor)/.exec(p) || /in ([A-G][#b]?) (major)/.exec(p); return m && { t: parse(m[1]), mode: m[2] }; };

// ---------- independent rhythm arithmetic, in sixteenths
const SIXT = { w: 16, h: 8, q: 4, 8: 2, 16: 1 };
const len16 = d => { const m = /^(w|h|q|8|16)(d?)/.exec(d); return SIXT[m[1]] * (m[2] ? 1.5 : 1); };
const total16 = durs => durs.reduce((s, d) => s + len16(d), 0);
const NAME16 = { 'Whole note': 16, 'Half note': 8, 'Quarter note': 4, 'Eighth note': 2, 'Sixteenth note': 1, 'Dotted half note': 12, 'Dotted quarter note': 6, 'Dotted eighth note': 3 };
const nameToDur = s => { const m = /^(Dotted )?(\w+) (note|rest)$/.exec(s); const base = { Whole: 'w', Half: 'h', Quarter: 'q', Eighth: '8', Sixteenth: '16' }[m[2][0].toUpperCase() + m[2].slice(1)]; return base + (m[1] ? 'd' : '') + (m[3] === 'rest' ? 'r' : ''); };
const fracNum = s => { const m = /^(\d*)([¼½¾]?)$/.exec(s); return m ? Number(m[1] || 0) + ({ '¼': 0.25, '½': 0.5, '¾': 0.75 }[m[2]] || 0) : NaN; };

// One check per question set. Each gets a finished question and its options; throws nothing, just counts.
const CHECK = {
  noteValues(q) {
    if (!q.notation) {   // gv 3: "How many eighth notes equal one half note?"
      const m = /^How many (\w+) notes equal one (\w+) note\?$/.exec(q.prompt), up = s => s[0].toUpperCase() + s.slice(1);
      ok(!!m, 'noteValues equal: prompt parses: ' + q.prompt);
      if (m) onlyRight(q, s => Number(s) * NAME16[up(m[1]) + ' note'] === NAME16[up(m[2]) + ' note'], 'noteValues equal');
      return;
    }
    const d = q.notation.durs[0];
    if (/^Name this/.test(q.prompt)) onlyRight(q, s => nameToDur(s) === d, 'noteValues name');
    else onlyRight(q, s => fracNum(s) * 4 === len16(d), 'noteValues beats');
  },
  beats(q) {
    const have = total16(q.notation.durs);
    if (/^These two notes are tied/.test(q.prompt)) {   // gv 3: tied notes add up
      ok(q.notation.ties && q.notation.ties.length === 1 && q.notation.ties[0] === 0 && q.notation.durs.length === 2, 'beats tied: one tie joining two notes');
      onlyRight(q, s => { const m = /^(\d*)([¼½¾]?)$/.exec(s); return (Number(m[1] || 0) + ({ '¼': 0.25, '½': 0.5, '¾': 0.75 }[m[2]] || 0)) * 4 === have; }, 'beats tied');
      return;
    }
    if (/where does the quarter note between the two eighth notes start/.test(q.prompt)) {   // gv 3: the quarter starts half a beat after the eighth
      const d = q.notation.durs, at = d.indexOf('8'), startsAt = total16(d.slice(0, at + 1)) / 4;   // beats from the start of the measure
      ok(d[at + 1] === 'q' && d[at + 2] === '8' && have === 16, 'beats offbeat: shape ' + d);
      onlyRight(q, s => s === 'Halfway between beats ' + (Math.floor(startsAt) + 1) + ' and ' + (Math.floor(startsAt) + 2), 'beats offbeat');
      return;
    }
    if (q.notation.time) { const top = Number(q.notation.time.split('/')[0]); onlyRight(q, s => have + NAME16[s.replace(' rest', ' note')] === top * 4, 'beats finish'); }
    else onlyRight(q, s => Number(s) * 4 === have, 'beats total');
  },
  counting(q) {
    const durs = q.notation.durs, top = Number(q.notation.time.split('/')[0]);
    ok(total16(durs) === top * 4, 'counting: measure is not full: ' + durs);
    const words = []; let at = 0;
    durs.forEach(d => {
      const len = len16(d);
      if (d.includes('r')) {
        if (at % 4 === 2) words.push('(+)');
        for (let b = Math.ceil((at - 1e-6) / 4); b < (at + len - 1e-6) / 4; b++) words.push('(' + (b + 1) + ')');
      } else {
        words.push(at % 4 ? ['', 'e', '+', 'a'][at % 4] : String(at / 4 + 1));
      }
      at += len;
    });
    onlyRight(q, s => s === words.join(' '), 'counting');
  },
  timeSigs(q) {
    const pulse = /^When you count (\d+)\/8 with the main beats/.exec(q.prompt);   // gv 3: compound time is felt in threes
    if (pulse) { onlyRight(q, s => Number(s) * 3 === Number(pulse[1]), 'timeSigs pulse'); return; }
    const tell = /^What does the (top|bottom) number of .* tell you\?$/.exec(q.prompt);   // gv 3
    if (tell) onlyRight(q, s => s === (tell[1] === 'top' ? 'How many beats are in each measure' : 'Which kind of note gets one beat'), 'timeSigs what a number tells you');
    else if (/bottom number of (\d+)\/(\d+)/.test(q.prompt)) { const b = Number(RegExp.$2); onlyRight(q, s => NAME16[s] === 16 / b, 'timeSigs bottom'); }
    else if (/fill one measure of (\d+)\/(\d+)/.test(q.prompt)) { const t = Number(RegExp.$1); onlyRight(q, s => Number(s) === t, 'timeSigs top'); }
    else { const have = total16(q.notation.durs); onlyRight(q, s => { const [t, b] = s.split('/').map(Number); return t * 16 / b === have; }, 'timeSigs which'); }
  },
  scaleDegrees(q) {
    const k = keyOfPrompt(q.prompt), sc = spellScale(k.t, PAT[k.mode]).map(nm);
    if (/scale degree (\d)/.test(q.prompt)) { const d = Number(RegExp.$1); onlyRight(q, s => s === sc[d - 1], 'scaleDegrees note'); return; }
    const shown = nm(notesOf(q)[0]), d = sc.indexOf(shown);
    ok(d >= 0, 'scaleDegrees: shown note is not in the key: ' + q.prompt + ' ' + shown);
    onlyRight(q, s => /^\d$/.test(s) ? Number(s) === d + 1 : ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Ti'][d] === s, 'scaleDegrees which');
  },
  scales(q) {
    const fits = (s, notes) => { const m = /^([A-G][#b]?) (.+)$/.exec(s), t = parse(m[1]), sc = spellScale(t, PAT[m[2]]); return notes.length >= 7 && notes.slice(0, 7).every((n, i) => n.l === sc[i].l && n.acc === sc[i].acc); };
    if (q.notation) {
      const ns = notesOf(q);
      ok(ns.length === 8 && midi(ns[7]) - midi(ns[0]) === 12, 'scales: not one octave: ' + q.prompt);
      onlyRight(q, s => fits(s, ns), 'scales identify');
    } else {
      const m = /the (.+) scale/.exec(q.prompt);
      onlyRight(q, s => fits(m[1], s.split(' ').map(parse)), 'scales spell');
    }
  },
  relKeys(q) {
    const m = /(relative|parallel) (major|minor) of ([A-G][#b]?) (major|minor)/.exec(q.prompt), from = parse(m[3]);
    onlyRight(q, s => {
      const [t, mode] = s.split(' '), to = parse(t);
      if (mode !== m[2]) return false;
      if (m[1] === 'parallel') return to.l === from.l && to.acc === from.acc;
      // relative minor: down a minor 3rd (6th letter up); relative major: up a minor 3rd (3rd letter up)
      return m[2] === 'minor' ? pcOf(to) === mod(pcOf(from) + 9, 12) && step(from, to) === 5 : pcOf(to) === mod(pcOf(from) + 3, 12) && step(from, to) === 2;
    }, 'relKeys ' + m[1]);
  },
  circle(q) {
    if (/order of (sharps|flats), which \w+ comes (\w+)/.test(q.prompt)) {
      const list = RegExp.$1 === 'sharps' ? ['F#', 'C#', 'G#', 'D#', 'A#', 'E#', 'B#'] : ['Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb', 'Fb'];
      const k = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh'].indexOf(RegExp.$2);
      onlyRight(q, s => s === list[k], 'circle order');
      return;
    }
    const cw = /^Going clockwise/.test(q.prompt), from = parse(/after ([A-G][#b]?) major/.exec(q.prompt)[1]);
    onlyRight(q, s => { const to = parse(s.split(' ')[0]); return cw ? pcOf(to) === mod(pcOf(from) + 7, 12) && step(from, to) === 4 : pcOf(to) === mod(pcOf(from) + 5, 12) && step(from, to) === 3; }, 'circle next');
  },
  enharmonics(q) {
    const n = notesOf(q)[0];
    onlyRight(q, s => { const x = parse(s); return x.l !== n.l && pcOf(x) === pcOf(n); }, 'enharmonics');
  },
  clefReading(q) {
    if (/middle C/.test(q.prompt) && !/octave/.test(q.prompt)) {
      // Steps from the bottom line up to middle C, from each clef's bottom line.
      const bottom = { treble: ['E', 4], bass: ['G', 2], alto: ['F', 3], tenor: ['D', 3] }[q.notation.clef];
      const steps = 4 * 7 - (bottom[1] * 7 + LET.indexOf(bottom[0]));
      const where = { '-2': 'One ledger line below the staff', 10: 'One ledger line above the staff', 4: 'The middle line', 6: 'The 4th line from the bottom', 0: 'The bottom line', 8: 'The top line' }[steps];
      onlyRight(q, s => s === where, 'clefReading middleC');
      return;
    }
    const n = notesOf(q)[0];
    onlyRight(q, s => s === n.l + n.oct, 'clefReading octave');
  },
  inversions(q) {
    const ns = notesOf(q).slice().sort((a, b) => midi(a) - midi(b)), bass = ns[0];
    // The root is the note the other two sit a 3rd and a 5th above (by letter).
    const root = ns.find(r => ns.every(n => [0, 2, 4].includes(step(r, n))));
    ok(!!root, 'inversions: not a triad: ' + ns.map(nm));
    if (!root) return;
    const inv = [0, 2, 4].indexOf(step(root, bass));
    if (/position/.test(q.prompt)) onlyRight(q, s => s === ['Root position', '1st inversion', '2nd inversion'][inv], 'inversions position');
    else if (/figured/.test(q.prompt)) onlyRight(q, s => s === ['5/3', '6', '6/4'][inv], 'inversions figure');
    else onlyRight(q, s => s === nm(root), 'inversions root');
  },
  sevenths(q) {
    const QUAL = { '4,7,11': 'Major 7th', '4,7,10': 'Dominant 7th', '3,7,10': 'Minor 7th', '3,6,10': 'Half-diminished 7th', '3,6,9': 'Diminished 7th' };
    const label = ns => { const r = ns[0]; return ns.every((n, i) => step(r, n) === i * 2) ? QUAL[ns.slice(1).map(n => mod(pcOf(n) - pcOf(r), 12)).join()] : null; };
    if (q.notation) onlyRight(q, s => s === label(notesOf(q)), 'sevenths identify');
    else { const m = /spell ([A-G][#b]?) (.+)\?/.exec(q.prompt); onlyRight(q, s => { const ns = s.split(' ').map(parse); return ns[0].l === parse(m[1]).l && ns[0].acc === parse(m[1]).acc && (label(ns) || '').toLowerCase() === m[2]; }, 'sevenths spell'); }
  },
  roman(q) {
    const k = keyOfPrompt(q.prompt), DIA = { major: ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'], minor: ['i', 'ii°', 'III', 'iv', 'V', 'VI', 'vii°'] }[k.mode];
    // A numeral from what the chord really is: its degree (by letter) and its quality (by half steps).
    const numeral = ns => {
      const r = ns[0], third = mod(pcOf(ns[1]) - pcOf(r), 12), fifth = mod(pcOf(ns[2]) - pcOf(r), 12);
      if (step(r, ns[1]) !== 2 || step(r, ns[2]) !== 4) return null;
      const base = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii'][step(k.t, r)];
      return third === 4 && fifth === 7 ? base.toUpperCase() : third === 3 && fifth === 7 ? base : third === 3 && fifth === 6 ? base + '°' : third === 4 && fifth === 8 ? base.toUpperCase() + '+' : null;
    };
    if (q.notation) {
      const ns = notesOf(q).slice().sort((a, b) => midi(a) - midi(b)), n = numeral(ns);
      ok(DIA.includes(n), 'roman: chord is not one the key uses: ' + q.prompt + ' ' + ns.map(nm) + ' = ' + n);
      onlyRight(q, s => s === n, 'roman name');
    } else {
      const want = /make the (\S+) chord/.exec(q.prompt)[1];
      onlyRight(q, s => numeral(s.split(' ').map(parse)) === want, 'roman build');
    }
  },
  cadences(q) {
    const type = (a, b) => b === 'I' ? (a === 'V' ? 'Authentic' : a === 'IV' ? 'Plagal' : null) : b === 'V' ? 'Half' : a === 'V' && b === 'vi' ? 'Deceptive' : null;
    if (!q.notation) { const m = /chords (\S+) → (\S+)\./.exec(q.prompt); onlyRight(q, s => s === type(m[1], m[2]), 'cadences numerals'); return; }
    const t = parse(/in ([A-G][#b]?) major/.exec(q.prompt)[1]);
    const rn = ch => { const ns = ch.slice().sort((a, b) => midi(a) - midi(b)), r = ns[0], third = mod(pcOf(ns[1]) - pcOf(r), 12), base = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii'][step(t, r)]; return third === 4 ? base.toUpperCase() : base; };
    const [a, b] = q.notation.notes.map(rn);
    onlyRight(q, s => s === type(a, b), 'cadences chords');
  },
  transposition(q) {
    // Half steps each instrument sounds below what it reads (by note name), and letters.
    const name = /(B♭ clarinet|B♭ trumpet|tenor saxophone|alto saxophone|baritone saxophone|French horn)/.exec(q.prompt)[1];
    const [semis, letters] = /B♭|tenor/.test(name) ? [2, 1] : /alto|baritone/.test(name) ? [9, 5] : [7, 4];
    if (/key is/.test(q.prompt)) {
      const c = parse(/concert ([A-G][#b]?) major/.exec(q.prompt)[1]);
      onlyRight(q, s => { const w = parse(s.split(' ')[0]); return pcOf(w) === mod(pcOf(c) + semis, 12) && step(c, w) === letters && WS.MAJOR_KEYS.includes(s.split(' ')[0]); }, 'transposition key');
      return;
    }
    const n = notesOf(q)[0], written = /want to hear/.test(q.prompt);   // "This is the note you want to hear. Which note name does the … read?"
    onlyRight(q, s => { const x = parse(s); return written ? pcOf(x) === mod(pcOf(n) + semis, 12) && step(n, x) === letters : pcOf(x) === mod(pcOf(n) - semis, 12) && step(x, n) === letters; }, 'transposition note');
  },
};

// ---------- every set, every setting, many seeds
const SEEDS = 150;
function settings(gen) {
  const base = Object.assign({}, WS.GEN_INFO[gen].opts), out = [base];
  for (const f of WS.GEN_FIELDS[gen]) {
    if (f.multi) f.multi.forEach(c => out.push(Object.assign({}, base, { [f.k]: [c[0]] })));
    else if (f.choices) f.choices.forEach(c => out.push(Object.assign({}, base, { [f.k]: c[0] })));
    else if (f.on) out.push(Object.assign({}, base, { [f.k]: f.on.slice() }));
    else out.push(Object.assign({}, base, { [f.k]: !base[f.k] }));
  }
  const all = Object.assign({}, base);   // everything switched on at once
  WS.GEN_FIELDS[gen].forEach(f => { if (f.on) all[f.k] = f.on.slice(); else if (!f.multi && !f.choices) all[f.k] = true; else if (f.num && f.choices) all[f.k] = f.choices[f.choices.length - 1][0]; });
  return out.concat([all]);
}
const seen = {};
// Both generations: gv 2 (sheets already out with students) and gv 3 (new draws: decks, bigger pools, fairer choices).
for (const gv of [2, 3]) for (const gen of Object.keys(WS.GENS)) {
  for (const opts of settings(gen)) for (let s = 1; s <= SEEDS; s++) {
    const want = Math.max(1, opts.count || 6);
    const sheet = { v: 1, gv, title: 't', blocks: [{ id: 'g', type: 'gen', gen, opts: Object.assign({}, opts) }] };
    const qs = WS.expand(sheet, 'seed' + s);
    ok(qs.length === want, gen + ': asked for ' + want + ' questions, got ' + qs.length + ' with ' + JSON.stringify(opts));
    for (const q of qs) {
      ok(q.prompt && q.explain, gen + ': every question has a prompt and an explanation');
      if (q.type === 'choice') {
        ok(q.options.length >= 2 && q.answer >= 0 && q.answer < q.options.length, gen + ': choice has options and an answer');
        ok(new Set(q.options.map(o => WS.show(o).toLowerCase())).size === q.options.length, gen + ': choices are all different: ' + q.options);
        ok(q.options.length >= 3 || ['keySigs', 'intervals', 'triads'].includes(gen), gen + ': at least three choices: ' + q.prompt + ' ' + q.options);
      }
      if (q.notation && q.notation.durs) ok(q.notation.durs.length === q.notation.notes.length, gen + ': every note has a length');
      if (CHECK[gen]) { CHECK[gen](q); seen[gen] = (seen[gen] || 0) + 1; }
      // Grading agrees: the marked answer scores full marks, a wrong one scores nothing.
      const g = WS.gradeSheet([q], { [q.id]: q.answer });
      ok(g.pct === 100, gen + ': the right answer grades as right');
      if (q.type === 'choice') ok(WS.gradeSheet([q], { [q.id]: (q.answer + 1) % q.options.length }).pct === 0, gen + ': a wrong choice grades as wrong');
    }
  }
}
// The original four sets have their own checks in ws-test.js; the rest must all be checked here.
Object.keys(WS.GENS).filter(g => !['noteNames', 'keySigs', 'intervals', 'triads', 'terms', 'instruments', 'voices'].includes(g)).forEach(g => ok(seen[g] > 100, g + ': independent check ran (' + (seen[g] || 0) + ' questions)'));

// ---------- golden answers: facts a music teacher knows by heart
const find = (gen, re, opts, tries = 4000) => {
  for (let s = 0; s < tries; s++) for (const q of WS.GENS[gen](WS.rng('gold' + s), Object.assign({}, WS.GEN_INFO[gen].opts, { count: 10 }, opts))) if (re.test(q.prompt)) return q;
  return null;
};
const gold = (gen, re, answer, opts) => { const q = find(gen, re, opts); ok(q && WS.show(right(q)) === answer, 'golden: ' + re + ' should be ' + answer + ' (got ' + (q ? WS.show(right(q)) : 'no question') + ')'); };
gold('scaleDegrees', /^In D major, which note is scale degree 5/, 'A', { kinds: ['note'] });
gold('scaleDegrees', /^In Bb major, which note is scale degree 4/, 'E♭', { kinds: ['note'] });
gold('relKeys', /relative minor of Eb major/, 'C minor', { kinds: ['relative'] });
gold('relKeys', /relative major of E minor/, 'G major', { kinds: ['relative'] });
gold('relKeys', /parallel minor of D major/, 'D minor', { kinds: ['parallel'] });
gold('circle', /order of sharps, which sharp comes third/, 'G♯', { kinds: ['order'] });
gold('circle', /order of flats, which flat comes first/, 'B♭', { kinds: ['order'] });
gold('circle', /^Going clockwise.*after G major/, 'D major', { kinds: ['next'] });
gold('circle', /^Going counterclockwise.*after C major/, 'F major', { kinds: ['next'] });
gold('scales', /spell the D major scale/, 'D E F♯ G A B C♯', { kinds: ['spell'], forms: ['major'] });
gold('scales', /spell the A harmonic minor scale/, 'A B C D E F G♯', { kinds: ['spell'], forms: ['harmonic'] });
gold('roman', /In C major, which notes make the V chord/, 'G B D', { kinds: ['build'] });
gold('roman', /In A minor, which notes make the V chord/, 'E G♯ B', { kinds: ['build'], minor: true });
gold('roman', /In C major, which notes make the vii° chord/, 'B D F', { kinds: ['build'] });
gold('sevenths', /spell G dominant 7th/, 'G B D F', { kinds: ['spell'] });
gold('sevenths', /spell B half-diminished 7th/, 'B D F A', { kinds: ['spell'], sevenths: ['half', 'dom7'], clef: 'bass' });
gold('cadences', /chords V → I\./, 'Authentic', { kinds: ['numerals'] });
gold('cadences', /chords IV → I\./, 'Plagal', { kinds: ['numerals'] });
gold('cadences', /chords V → vi\./, 'Deceptive', { kinds: ['numerals'] });
gold('terms', /What does Mezzo forte \(mf\) mean/, 'Medium loud', { kinds: ['dynamics'] });
gold('terms', /What does Allegro mean/, 'Fast and lively', { kinds: ['tempo'] });
gold('terms', /What does Da capo \(D\.C\.\) mean/, 'Go back to the beginning', { kinds: ['signs'] });
gold('terms', /What does Staccato mean/, 'Short and separated', { kinds: ['articulation'] });
gold('instruments', /Which clef does the viola/, 'Alto', { kinds: ['clef'] });
gold('instruments', /Which clef does the cello/, 'Bass', { kinds: ['clef'] });
gold('instruments', /family is the saxophone|family is the alto saxophone/, 'Woodwind', { kinds: ['family'] });
gold('instruments', /family is the French horn/, 'Brass', { kinds: ['family'] });
gold('voices', /clef does the bass part/, 'Bass clef', { kinds: ['parts'] });
gold('voices', /closed score.*stems-down notes on the treble/, 'Alto', { kinds: ['parts'] });
gold('voices', /between alto and baritone/, 'Tenor', { kinds: ['range'] });
gold('voices', /What does A cappella mean/, 'Singing with no instruments', { kinds: ['terms'] });
gold('scaleDegrees', /^In G major, which note is scale degree 5/, 'D', { kinds: ['note'], upTo: 5 });
gold('scaleDegrees', /^In E minor, which note is scale degree 3 \(do\)/, 'G', { kinds: ['note'], minorOnly: true, minorSol: 'la' });
gold('scaleDegrees', /^In A minor, which note is scale degree 6 \(fa\)/, 'F', { kinds: ['note'], minorOnly: true, minorSol: 'la', key: 'C' });
gold('timeSigs', /bottom number of 6\/8/, 'Eighth note', { kinds: ['meaning'], compound: true });
gold('timeSigs', /How many quarter notes fill one measure of 3\/4/, '3', { kinds: ['meaning'] });
{
  // A B♭ clarinet reading a written D sounds concert C; an alto sax reading A sounds C; a horn reading G sounds C.
  const sound = (inst, wrote) => { for (let s = 0; s < 6000; s++) for (const q of WS.GENS.transposition(WS.rng('t' + s), { count: 10, kinds: ['concert'], insts: [inst] })) if (WS.name(notesOf(q)[0]) === wrote) return q; return null; };
  [['bb', 'D', 'C'], ['eb', 'A', 'C'], ['f', 'G', 'C'], ['bb', 'C', 'Bb']].forEach(([inst, wrote, hear]) => { const q = sound(inst, wrote); ok(q && right(q) === hear, 'golden: ' + inst + ' written ' + wrote + ' sounds ' + hear + ' (got ' + (q && right(q)) + ')'); });
}

print(`ws-accuracy-test: ${pass} passed, ${fail} failed`);
if (fail) throw new Error('ws-accuracy-test failed');
