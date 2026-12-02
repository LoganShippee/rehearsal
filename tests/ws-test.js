// Interactive worksheet tests: spelling, generators and grading (pure code, no screen needed).
// usage: jsc tests/ws-test.js -- web/ws-format.js web/ws-gens.js web/ws-grade.js ws-test
const files = Array.from(arguments), LABEL = files.pop();
var window = this;
files.forEach(f => load(f));
print('==== ' + LABEL);

let passed = 0, failed = 0;
function check(cond, msg) { if (cond) passed++; else { failed++; if (failed <= 25) print('FAIL: ' + msg); } }
const J = x => JSON.stringify(x);
const N = (l, acc, oct) => ({ l, acc, oct });
// absolute pitch in half steps (C4 = 48): letters carry the octave, so B#3 and Cb4 come out right
const abs = n => n.oct * 12 + WS.LETTER_PC[n.l] + n.acc;

// ---- 1. Seeded random: same seed same numbers, different seeds differ
check(WS.rng('a')() === WS.rng('a')(), 'same seed gives the same number');
check(WS.rng('a')() !== WS.rng('b')(), 'different seeds give different numbers');
{ const r = WS.rng(5); let ok = true; for (let i = 0; i < 500; i++) { const v = r.int(3, 7); if (v < 3 || v > 7 || v !== Math.floor(v)) ok = false; } check(ok, 'r.int stays in range'); }

// ---- 2. Spelling
check(J(WS.above(N('D', 0, 4), 2, 4)) === J(N('F', 1, 4)), 'D up a major 3rd is F#');
check(J(WS.above(N('B', -1, 3), 2, 4)) === J(N('D', 0, 4)), 'Bb up a major 3rd is D (next octave)');
check(J(WS.above(N('E', 0, 4), 4, 7)) === J(N('B', 0, 4)), 'E up a perfect 5th is B');
check(J(WS.above(N('F', 0, 4), 3, 6)) === J(N('B', 0, 4)), 'F up an augmented 4th is B');
check(J(WS.above(N('B', 0, 4), 4, 7)) === J(N('F', 1, 5)), 'B up a perfect 5th is F# (next octave)');
check(WS.above(N('D', 1, 4), 2, 4) === null, 'D# up a major 3rd (F##) is skipped');
check(WS.name(N('B', -1, 4)) === 'Bb' && WS.name(N('F', 1, 4)) === 'F#', 'note names');
check(WS.show('F# Bb C') === 'F♯ B♭ C', 'display turns # and b into ♯ and ♭, got ' + WS.show('F# Bb C'));
check(WS.show('Be a Bad idea') === 'Be a Bad idea', 'display leaves ordinary words alone');
check(WS.norm('f#') === 'F#' && WS.norm(' B♭ ') === 'Bb' && WS.norm('bb') === 'Bb' && WS.norm('b') === 'B' && WS.norm('F♯') === 'F#', 'typed answers are tidied');

// ---- 3. Key signature tables agree with the circle of fifths
for (let f = -7; f <= 7; f++) {
  const maj = WS.MAJOR_KEYS[f + 7], min = WS.MINOR_KEYS[f + 7];
  const pcOf = name => (WS.LETTER_PC[name[0]] + (name[1] === '#' ? 1 : name[1] === 'b' ? -1 : 0) + 12) % 12;
  check(pcOf(maj) === (((f * 7) % 12) + 12) % 12, `major key for ${f} fifths is ${maj}`);
  check(pcOf(min) === ((((f * 7) + 9) % 12) + 12) % 12, `minor key for ${f} fifths is ${min}`);
}

// ---- 4. Every generator, many seeds
const SEEDS = 150;
const inRange = (n, clef, pad) => { const [lo, hi] = WS.CLEF_RANGE[clef]; const a = n.oct * 7 + WS.LETTERS.indexOf(n.l); return a >= lo[1] * 7 + WS.LETTERS.indexOf(lo[0]) - pad && a <= hi[1] * 7 + WS.LETTERS.indexOf(hi[0]) + pad; };
for (const gen of Object.keys(WS.GENS)) {
  let made = 0;
  for (let s = 1; s <= SEEDS; s++) {
    const sheet = { v: 1, title: 't', blocks: [{ id: 'g', type: 'gen', gen, opts: Object.assign({}, WS.GEN_INFO[gen].opts, { count: 8 }) }] };
    check(WS.validate(sheet).length === 0, `${gen}: sheet is valid`);
    const qs = WS.expand(sheet, 'seed' + s);
    check(qs.length >= 6, `${gen} seed ${s}: made ${qs.length} questions`);
    check(WS.validate({ v: 1, blocks: qs }).length === 0, `${gen} seed ${s}: finished questions are valid: ${WS.validate({ v: 1, blocks: qs })}`);
    check(J(qs) === J(WS.expand(sheet, 'seed' + s)), `${gen} seed ${s}: same seed gives the same questions`);
    made += qs.length;
    for (const q of qs) {
      check(!q.options || new Set(q.options).size === q.options.length, `${gen} ${q.id}: no repeated choices (${q.options})`);
      check(WS.gradeBlock(q, q.type === 'choice' ? q.answer : q.answer), `${gen} ${q.id}: the answer key is marked right`);
      if (q.type === 'choice') check(q.options.length >= 2, `${gen} ${q.id}: at least 2 choices`);
    }
  }
  check(made > SEEDS * 6, `${gen}: made plenty of questions`);
}
{ const sheet = { v: 1, blocks: [{ id: 'g', type: 'gen', gen: 'intervals', opts: { count: 6 } }] };
  const a = J(WS.expand(sheet, 'ann')), b = J(WS.expand(sheet, 'ben'));
  check(a !== b, 'different students get different questions'); }

// ---- 5. Intervals: the written answer really is the interval asked for
for (let s = 1; s <= SEEDS; s++) {
  const qs = WS.expand({ v: 1, blocks: [{ id: 'i', type: 'gen', gen: 'intervals', opts: { count: 8, clef: 'mixed' } }] }, 'iv' + s);
  for (const q of qs) {
    if (q.type === 'noteName') {
      const m = q.prompt.match(/Write the note a (.+) above ([A-G][#b]*)\./);
      check(!!m, `interval build prompt parses: ${q.prompt}`);
      if (!m) continue;
      const low = q.notation.notes[0][0];
      const [num, quality] = (() => { for (let n = 1; n <= 8; n++) for (const ql of ['P', 'M', 'm']) if (WS.ivWords(n, ql) === m[1]) return [n, ql]; return [0, '']; })();
      // answer letter is the right number of letters up, and the pitch is the right size
      const aL = q.answer[0], aAcc = q.answer.length === 1 ? 0 : q.answer[1] === '#' ? 1 : -1;
      check(((WS.LETTERS.indexOf(aL) - WS.LETTERS.indexOf(low.l) + 7) % 7) === (num - 1) % 7, `${q.id}: answer ${q.answer} is a ${num}th above ${WS.name(low)}`);
      const aPc = (WS.LETTER_PC[aL] + aAcc + 12) % 12;
      check(((aPc - WS.pc(low) + 12) % 12) === WS.ivSemis(num, quality) % 12, `${q.id}: ${q.answer} is ${WS.ivSemis(num, quality)} half steps above ${WS.name(low)}`);
    } else {
      const ns = q.notation.notes.flat(), [a, b] = ns;
      const gaps = abs(b) - abs(a), letters = (b.oct * 7 + WS.LETTERS.indexOf(b.l)) - (a.oct * 7 + WS.LETTERS.indexOf(a.l));
      const right = q.options[q.answer];
      let found = false;
      for (let n = 1; n <= 8; n++) for (const ql of ['P', 'M', 'm']) if (WS.ivWords(n, ql) === right && WS.ivSemis(n, ql) === gaps && n - 1 === letters) found = true;
      check(found, `${q.id}: shown notes ${WS.name(a)}${a.oct}-${WS.name(b)}${b.oct} really are a ${right} (${gaps} half steps, ${letters} letters)`);
    }
  }
}

// ---- 6. Triads: shown/spelled notes have the right shape
const SHAPES = { Major: [4, 7], Minor: [3, 7], Diminished: [3, 6], Augmented: [4, 8] };
for (let s = 1; s <= SEEDS; s++) {
  const qs = WS.expand({ v: 1, blocks: [{ id: 't', type: 'gen', gen: 'triads', opts: { count: 8, clef: 'mixed', qualities: ['major', 'minor', 'diminished', 'augmented'] } }] }, 'tr' + s);
  for (const q of qs) {
    if (q.notation) {
      const [r0, t, f] = q.notation.notes[0], right = q.options[q.answer];
      check(J([abs(t) - abs(r0), abs(f) - abs(r0)]) === J(SHAPES[right]), `${q.id}: ${[r0, t, f].map(WS.name)} is ${right}`);
      check(WS.LETTERS.indexOf(t.l) === (WS.LETTERS.indexOf(r0.l) + 2) % 7 && WS.LETTERS.indexOf(f.l) === (WS.LETTERS.indexOf(r0.l) + 4) % 7, `${q.id}: triad is stacked in thirds`);
    } else {
      const m = q.prompt.match(/spell ([A-G][#b]*) (\w+)\?/);
      check(!!m, `triad spell prompt parses: ${q.prompt}`);
      if (!m) continue;
      const ans = q.options[q.answer].split(' '), root = ans[0];
      check(root === m[1], `${q.id}: spelling starts on the root`);
      const pcs = ans.map(x => (WS.LETTER_PC[x[0]] + (x[1] === '#' ? 1 : x[1] === 'b' ? -1 : 0) + 12) % 12);
      const up = x => (pcs[x] - pcs[0] + 12) % 12;
      check(J([up(1), up(2)]) === J(WS.TRIADS[m[2]]), `${q.id}: ${ans} is ${m[1]} ${m[2]}`);
    }
  }
}

// ---- 7. Key signatures: the answer matches the circle of fifths
for (let s = 1; s <= SEEDS; s++) for (const minor of [false, true]) {
  const qs = WS.expand({ v: 1, blocks: [{ id: 'k', type: 'gen', gen: 'keySigs', opts: { count: 8, minor, maxAccidentals: 7 } }] }, 'ks' + s);
  for (const q of qs) {
    const right = q.options[q.answer];
    if (q.notation) {
      const f = WS.MAJOR_KEYS.indexOf(q.notation.keySig) - 7;
      check(right === WS.keyOf(f, minor), `${q.id}: ${q.notation.keySig} signature is ${WS.keyOf(f, minor)} ${minor ? 'minor' : 'major'}, not ${right}`);
    } else {
      const m = q.prompt.match(/does ([A-G][#b]*) (\w+) have/), f = (minor ? WS.MINOR_KEYS : WS.MAJOR_KEYS).indexOf(m[1]) - 7;
      check(right === WS.sigWords(f), `${q.id}: ${m[1]} ${m[2]} has ${WS.sigWords(f)}, not ${right}`);
    }
  }
}

// ---- 8. Grading
{
  const blocks = [
    { id: 'a', type: 'choice', options: ['x', 'y', 'z'], answer: 2, points: 2 },
    { id: 'b', type: 'noteName', answer: 'F#' },
    { id: 'c', type: 'text', answer: 'Allegro', accept: ['allegro'] },
  ];
  check(WS.gradeBlock(blocks[0], 2) && WS.gradeBlock(blocks[0], '2') && !WS.gradeBlock(blocks[0], 1) && !WS.gradeBlock(blocks[0], null), 'choice grading');
  check(!WS.gradeBlock({ type: 'choice', options: ['a', 'b'], answer: 0 }, '   '), 'blank whitespace does not grade as choice 0');
  check(WS.norm('F♮') === 'F' && WS.norm('B𝄫') === 'Bbb', 'WS.norm handles natural and double-flat glyphs');
  check(WS.gradeBlock({ type: 'text', answer: 'F♯ major' }, 'F# major'), 'text grading normalizes sharp/flat glyphs');
  check(WS.gradeBlock(blocks[1], 'f#') && WS.gradeBlock(blocks[1], 'F♯') && !WS.gradeBlock(blocks[1], 'Gb') && !WS.gradeBlock(blocks[1], 'F'), 'spelling matters: F# is not Gb');
  const g = WS.gradeSheet(blocks, { a: 2, b: 'Gb', c: 'ALLEGRO' });
  check(g.earned === 3 && g.possible === 4 && g.pct === 75, 'sheet score uses points: ' + J(g));
  check(WS.gradeSheet(blocks, {}).pct === 0, 'blank sheet scores 0');
}

// ---- Frozen questions. Assigned worksheets are never stored: the server rebuilds each student's questions
// from the seed every time. If a generator change alters what a seed makes, every worksheet already out
// with students changes under them, and their saved answers stop matching. So a changed fingerprint here
// means: leave the old generator alone and add the change as a new option or a new generator instead.
{
  const FROZEN = { noteNames: 3050977729, keySigs: 3689496778, intervals: 1314274857, triads: 378611258,
    // The rhythm sets changed in wording and staff only (4/4 wording, one-line rhythm staff), and scale degrees, Roman
    // numerals and cadences gained a key signature on the staff; prompts, options and answers are unchanged.
    // Beats "total" then dropped "In 4/4 time"; next, beats excluded off-beat qd/mid-bar hd fills, and instruments fixed "a string instrument".
    noteValues: 1926631835, beats: 4270860794, counting: 733423524, timeSigs: 125609586, scaleDegrees: 859070369, scales: 1603052108,
    relKeys: 939017036, circle: 2047834617, enharmonics: 4059832564, clefReading: 1560152703, inversions: 181264871, sevenths: 2260942752,
    roman: 4273337555, cadences: 3844912044, terms: 3439160929, instruments: 2030131176, transposition: 1763455214, voices: 1672155580 };
  for (const g of Object.keys(WS.GENS)) {
    const got = WS.hash(J(WS.expand({ v: 1, blocks: [{ id: 'g', type: 'gen', gen: g, opts: { count: 12 } }] }, 'frozen-1')));
    check(FROZEN[g] !== undefined, `generator ${g} has a frozen fingerprint (add it to FROZEN)`);
    check(FROZEN[g] === undefined || got === FROZEN[g], `generator ${g} still makes the same questions from the same seed (got ${got})`);
  }
  // Again with every option turned on, so a change to how options are handled is caught too.
  const ALL = { count: 12, clef: 'alto', accidentals: true, ledger: true, minor: true, maxAccidentals: 7, kinds: ['identify', 'build', 'spell', 'key', 'count'], numbers: [2, 3, 4, 5, 6, 7, 8], pics: true };
  // scaleDegrees updated its minor-key explanation to omit major-mode solfege syllables when la-based minor is off.
  const FROZEN_ALL = { noteNames: 3485584687, keySigs: 4098247467, intervals: 1162536164, triads: 1538186339,
    noteValues: 1503810392, beats: 2709565072, counting: 1415112509, timeSigs: 3876395130, scaleDegrees: 2904835596, scales: 798317830,
    relKeys: 3145513418, circle: 830338280, enharmonics: 2617282085, clefReading: 1626681991, inversions: 2168660989, sevenths: 1150234468,
    roman: 1607390177, cadences: 3923755583, terms: 181768671, instruments: 2223130147, transposition: 901654794, voices: 909322957 };
  for (const g of Object.keys(WS.GENS)) {
    const got = WS.hash(J(WS.expand({ v: 1, blocks: [{ id: 'g', type: 'gen', gen: g, opts: ALL }] }, 'frozen-2')));
    check(FROZEN_ALL[g] === got, `generator ${g} with all options still makes the same questions (got ${got})`);
  }
}

// ---- Choir options: do–sol only, singer wording, and the voices set's facts
{
  const run = (gen, opts, seed) => WS.expand({ v: 1, blocks: [{ id: 'g', type: 'gen', gen, opts }] }, seed);
  const DO_SOL = ['Do', 'Re', 'Mi', 'Fa', 'Sol'];
  for (let s = 1; s <= 60; s++) {
    for (const q of run('scaleDegrees', { count: 9, kinds: ['note', 'number', 'solfege'], upTo: 5 }, 'ds' + s)) {
      const right = q.options[q.answer];
      if (/solfège/.test(q.prompt)) check(q.options.every(x => DO_SOL.includes(x)), `do–sol only: syllables stay do to sol (${q.options})`);
      else if (/which scale degree/.test(q.prompt)) check(+right >= 1 && +right <= 5 && q.options.every(x => +x <= 5), `do–sol only: degrees stay 1 to 5 (${q.options})`);
      else check(/degree [2-5] /.test(q.prompt), `do–sol only: asks for degrees 2 to 5 (${q.prompt})`);
    }
    // La-based minor: every key is minor, and the home note of the key is la.
    for (const q of run('scaleDegrees', { count: 8, kinds: ['solfege', 'note'], minorOnly: true, minorSol: 'la' }, 'la' + s)) {
      check(/minor/.test(q.prompt), `la-based minor: minor keys only (${q.prompt})`);
      if (/solfège/.test(q.prompt)) check(q.options.every(x => ['La', 'Ti', 'Do', 'Re', 'Mi', 'Fa', 'Sol'].includes(x)), `la-based minor: syllables (${q.options})`);
    }
    for (const q of run('terms', { count: 12, sing: true }, 'sing' + s)) check(!/\bplay\b/i.test(J(q)), `singer wording never says play: ${q.prompt}`);
    const vs = run('voices', { count: 9 }, 'vo' + s);
    check(new Set(vs.map(q => q.prompt + '|' + q.options[q.answer])).size === vs.length, 'voices: no question asked twice in a set');
    const ts = run('voices', { count: 6, kinds: ['terms'] }, 'vt' + s);
    check(new Set(ts.map(q => q.explain)).size === ts.length, 'voices: no choir word asked twice in a set, either way round');
    for (const q of vs) {
      const right = q.options[q.answer];
      if (/sings (highest|lowest)/.test(q.prompt)) {
        const V = ['Soprano', 'Mezzo-soprano', 'Alto', 'Tenor', 'Baritone', 'Bass'], ix = q.options.map(x => V.indexOf(x));
        check(V.indexOf(right) === (/highest/.test(q.prompt) ? Math.min(...ix) : Math.max(...ix)), `voices: ${q.prompt} ${right} of ${q.options}`);
      }
    }
  }
  const tenor = run('voices', { count: 30, kinds: ['parts'] }, 'tenor').find(q => /clef does the tenor/.test(q.prompt));
  check(!tenor || /8 below/.test(tenor.options[tenor.answer]), 'tenors read treble clef with an 8 in open score');
  check(J(run('terms', { count: 12 }, 'same')).replace(/Play/g, 'Sing').replace(/\bplay\b/g, 'sing') === J(run('terms', { count: 12, sing: true }, 'same')),
    'singer wording changes only the words, not which questions come up');
}

// ---- 9. Builder: what counts as a finished worksheet, and how answers are remapped
{
  const C = state => WS.builder.clean(Object.assign({ blocks: [] }, state));
  const own = o => Object.assign({ id: 'b1', type: 'choice', points: 1, prompt: 'Q?', options: ['a', 'b', 'c'], answer: 1 }, o);
  check(C({}).blocks.length === 0 && C({}).errors.length === 0, 'empty worksheet has no parts and no problems');
  let r = C({ blocks: [own({ prompt: '  ' })] });
  check(r.blocks.length === 0 && /Part 1 needs its question text/.test(r.errors[0]), 'a blank question is flagged: ' + J(r.errors));
  r = C({ blocks: [own({ options: ['only', '', ''] })] });
  check(/at least 2 choices/.test(r.errors[0]), 'one choice is flagged: ' + J(r.errors));
  r = C({ blocks: [own({ options: ['a', '', 'c'], answer: 1 })] });
  check(/pick which choice is right/.test(r.errors[0]), 'right answer on a blank choice is flagged: ' + J(r.errors));
  r = C({ blocks: [own({ options: ['a', '', 'c', 'd'], answer: 2 })] });
  check(r.errors.length === 0 && J(r.blocks[0].options) === J(['a', 'c', 'd']) && r.blocks[0].answer === 1, 'blank choices are dropped and the right answer follows: ' + J(r.blocks));
  r = C({ blocks: [{ id: 'b2', type: 'text', prompt: 'Fast?', answer: ' Allegro ', accept: 'allegro con brio, , presto ' }] });
  check(r.blocks[0].answer === 'Allegro' && J(r.blocks[0].accept) === J(['allegro con brio', 'presto']), 'typed answers are trimmed and alternates split: ' + J(r.blocks));
  check(WS.gradeBlock(r.blocks[0], 'PRESTO'), 'an accepted alternate is marked right');
  r = C({ blocks: [{ id: 'b3', type: 'gen', gen: 'triads', points: 99, opts: { count: 4 } }, own({ id: 'b4' })] });
  check(r.blocks[0].points === 10, 'points are capped at 10');
  check(WS.validate({ v: 1, blocks: r.blocks }).length === 0, 'a builder worksheet passes the same check the server uses');
  const field = (gen, k) => WS.GEN_FIELDS[gen].find(x => x.k === k);
  const o = { count: 6, qualities: ['major', 'minor'] }, f = field('triads', 'qualities');
  check(WS.fieldGet(f, o) === false, 'diminished/augmented starts off');
  WS.fieldSet(f, o, true); check(WS.fieldGet(f, o) === true && o.qualities.length === 4, 'tick turns on all four triad kinds');
  WS.fieldSet(f, o, false); check(WS.fieldGet(f, o) === false && o.qualities.length === 2, 'untick goes back to major and minor');
  const ka = {}; WS.fieldSet(field('keySigs', 'maxAccidentals'), ka, '7'); check(ka.maxAccidentals === 7, 'drop-down numbers are stored as numbers');
}

print(`${passed} passed, ${failed} failed`);
if (failed) throw new Error('ws-test failed');
