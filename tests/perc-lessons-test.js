// Percussion lessons: every lesson builds a rhythm exercise Sight Reading can draw and grade.
// usage: jsc tests/perc-lessons-test.js -- web/sight.js web/perc-lessons.js perc-lessons-test
const [SIGHT, PERC, LABEL] = arguments;
var window = this; var document = { addEventListener(){}, getElementById(){ return null; } };
load('web/rhythm-core.js');
load('web/sight-gen.js');
load('web/sight-build.js');
load(SIGHT);
load(PERC);
print('==== ' + LABEL);

let passed = 0, failed = 0;
function check(cond, msg) {
  if (cond) passed++;
  else { failed++; if (failed <= 20) print('FAIL: ' + msg); }
}
const beatsQ = ts => SR_METERS[ts][0] * (SR_METERS[ts][1] === 'compound' ? 1.5 : 1);
const sumM = cells => cells.reduce((n, c) => n + c.ev.reduce((a, e) => a + e[1], 0), 0);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const near = (a, b) => Math.abs(a - b) < 1e-9;

const ids = new Set();
for (const u of PERC_LESSONS.units) {
  check(!ids.has(u.id), `unit id ${u.id} is unique`); ids.add(u.id);
  check(u.tempos.length === 3 && u.tempos.every((t, i) => t >= 30 && t <= 200 && (!i || t > u.tempos[i - 1])), `${u.id} suggests three rising tempos`);
  const L = PERC_LESSONS.build(u.id);
  check(!!L, `${u.id} builds`);
  if (!L) continue;
  const r = L.rhythm, ts = r.ts;
  check(!!SR_METERS[ts], `${u.id}: meter ${ts} is known`);
  const table = SR_METERS[ts][1] === 'compound' ? SR_COMPOUND : SR_SIMPLE;
  check(r.cells.length && r.cells.every(c => table[c]), `${u.id}: every rhythm fits ${ts} (${r.cells})`);
  check(r.tempo === u.tempos[0], `${u.id}: starts at the Start tempo`);
  check(r.measures >= 1 && r.measures <= 16, `${u.id}: measures in range`);
  check(L.strictness >= 0 && L.strictness <= 100 && u.pass > 0, `${u.id}: strictness and goal`);
  check(L.title === u.title && !/BPM/.test(L.title) && /Goal: \d+%/.test(L.instructions), `${u.id}: title has no tempo; instructions have the goal`);
  check(PERC_LESSONS.hint(u.id).includes(u.tempos.join(' → ')), `${u.id}: hint lists the tempos`);
  if (u.pat) {                                   // rudiments: a fixed pattern, every played note has a hand
    check(!!r.pattern && Array.isArray(L.measures) && L.measures.length === r.measures, `${u.id}: pattern builds ${r.measures} bars`);
    (L.measures || []).forEach((m, i) => {
      check(near(sumM(m), beatsQ(ts)), `${u.id} pattern measure ${i + 1} adds up (${sumM(m)})`);
      m.forEach(c => c.ev.forEach(e => check(e[2] ? !e[3] : /^[RL]$/.test(e[3]?.h || '') && /^[rl]{0,2}$/.test(e[3].g || ''), `${u.id}: every note has R or L, rests have none`)));
    });
    continue;
  }
  for (let s = 1; s <= 10; s++) {
    srSeed(s);
    const ex = srGenRhythm(ts, r.measures, r.cells, r.ties);
    check(ex.length === r.measures, `${u.id} seed ${s}: ${r.measures} measures`);
    ex.forEach((m, i) => check(near(sumM(m), beatsQ(ts)), `${u.id} seed ${s} measure ${i + 1} adds up`));
  }
}
srSeed();
check(PERC_LESSONS.build('nope') === null && PERC_LESSONS.build('') === null, 'unknown lessons build nothing');
check(PERC_LESSONS.build('b3-1')?.title === 'Eighth notes', 'older Start/Goal/Stretch picks still open their lesson');
check(PERC_LESSONS.build('b8').rhythm.metronome === false && PERC_LESSONS.build('b1').rhythm.metronome === true, 'tempo control only counts in');
const flat = m => m.flatMap(c => c.ev);
const para = PERC_LESSONS.pattern({ note: '16', stick: 'RLRR LRLL', acc: '>... >...' }, 1);
check(flat(para[0]).map(e => e[3].h).join('') === 'RLRRLRLLRLRRLRLL', 'paradiddle sticking repeats across the bar');
check(flat(para[0]).map(e => e[3].acc ? '>' : '.').join('') === '>...>...>...>...', 'paradiddle accents on each group');
check(para[0].every(c => c.id === 'ssss' && c.ev.length === 4), 'sixteenths are grouped a beat at a time (beamed, counted 1 e & a)');
const buzz = PERC_LESSONS.pattern(PERC_LESSONS.units.find(u => u.id === 'r6').pat, 2);
check(buzz.length === 2 && buzz.every(m => m.length === 4 && m.every(c => c.ev[0][3].roll === 'z')), 'buzz roll: four quarter notes a bar, each marked z');
const U = id => PERC_LESSONS.units.find(u => u.id === id);
check(['b1', 'b2', 'b3', 'r1', 'r6'].every(id => U(id).pass === 80 && U(id).strict === 25), 'first lessons and Tier 1 rudiments pass at 80% with forgiving timing');
check(U('p11').pass === 85 && U('b5').pass === 85, 'later lessons still pass at 85%');
check(U('b34').ts === '3/4' && !U('b34').cells.includes('trip') && U('b34').cells.includes('hd'), 'basic 3/4 lesson: dotted halves, no triplets');
check(U('b6t').ties && !U('b6t').cells.some(c => /d/.test(c)), 'ties lesson has no dotted rhythms');
check(U('b5a').cells.includes('ssss') && !U('b5a').cells.includes('ess'), 'steady sixteenths before the mixed sixteenth patterns');
const order = PERC_LESSONS.units.map(u => u.id);
check(['b3', 'b6t', 'b34', 'b6q', 'b4', 'b5a', 'b5', 'b6', 'b7'].every((id, i, a) => !i || order.indexOf(a[i - 1]) < order.indexOf(id)), 'Basics are listed in teaching order');
const flam = PERC_LESSONS.pattern({ rh: ['e2'], stick: 'lRR rLL' }, 1);
check(flat(flam[0]).map(e => (e[3].g || '') + e[3].h).join(' ') === 'lR R rL L lR R rL L', 'flam tap: grace notes switch hands');
const drag = PERC_LESSONS.pattern({ rh: ['sse'], stick: 'llRLR rrLRL', acc: '..> ..>' }, 1);
check(flat(drag[0]).filter(e => e[3].acc).length === 4 && flat(drag[0])[0][3].g === 'll', 'Lesson 25: drag on the beat, accent on each "&"');
const seven = PERC_LESSONS.pattern(PERC_LESSONS.units.find(u => u.id === 't2').pat, 1);
check(seven[0][0].tup === 6 && seven[0][0].tupOf === 4 && seven[0][0].ev.length === 6, 'stroke seven: a sextuplet (6 in the time of 4)');
check(flat(seven[0]).map(e => e[3].h).join('') === 'RLRLRLRLRLRLRL', 'stroke seven: alternates into the next group');
const four = PERC_LESSONS.pattern(PERC_LESSONS.units.find(u => u.id === 't1').pat, 1);
check(four[0].every(c => c.tup === 3 && c.tupN === 3 && near(c.ev.reduce((a, e) => a + e[1], 0), 1)), 'stroke four: 16th triplet into an eighth, one beat each');
const five = PERC_LESSONS.pattern(PERC_LESSONS.units.find(u => u.id === 't6').pat, 1);
check(flat(five[0]).filter(e => !e[2]).map(e => e[3].h).join('') === 'RRLLRLLRRL' && flat(five[0]).filter(e => e[2]).length === 2, 'five stroke roll: rests skip the sticking');
// counting the new tuplets: "1 la li &"
check(['1', 'la', 'li', '&'].every((s, i) => srCount(i / 6, 'simple', false, 1 / 6, 't16e', i) === s), '16th triplets count 1 la li');
check(srCount(1 / 6, 'simple', false, 1 / 6) === '·', 'Score Practice (no cell) keeps its old counts');
check(srCount(1 / 3, 'simple', false, 1 / 3) === 'trip', 'eighth triplets still count trip-let');
const html = PERC_LESSONS.optionsHTML(esc, 'b3-1');
check((html.match(/<option /g) || []).length === PERC_LESSONS.units.length, 'picker lists each lesson once');
check(html.includes('value="b3" selected'), 'picker marks the chosen lesson');

print(`perc-lessons: ${passed} passed, ${failed} failed`);
if (failed) throw new Error(`${failed} perc-lessons checks failed`);
