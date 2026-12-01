// Percussion lessons: every step builds a rhythm exercise Sight Reading can draw and grade.
// usage: jsc tests/perc-lessons-test.js -- web/sight.js web/perc-lessons.js perc-lessons-test
const [SIGHT, PERC, LABEL] = arguments;
var window = this; var document = { addEventListener(){}, getElementById(){ return null; } };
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

const ids = new Set();
for (const u of PERC_LESSONS.units) {
  check(!ids.has(u.id), `unit id ${u.id} is unique`); ids.add(u.id);
  check(u.tempos.length === PERC_LESSONS.steps.length, `${u.id} has a tempo for each step`);
  check(u.tempos.every((t, i) => !i || t > u.tempos[i - 1]), `${u.id} tempos go up`);
  u.tempos.forEach((t, step) => {
    const L = PERC_LESSONS.build(`${u.id}-${step}`);
    check(!!L, `${u.id}-${step} builds`);
    if (!L) return;
    const r = L.rhythm, ts = r.ts;
    check(!!SR_METERS[ts], `${u.id}-${step}: meter ${ts} is known`);
    const table = SR_METERS[ts][1] === 'compound' ? SR_COMPOUND : SR_SIMPLE;
    check(r.cells.every(c => table[c]), `${u.id}-${step}: every rhythm fits ${ts} (${r.cells})`);
    check(r.tempo === t && t >= 30 && t <= 200, `${u.id}-${step}: tempo ${r.tempo} is in the drawer's range`);
    check(r.measures >= 1 && r.measures <= 16, `${u.id}-${step}: measures in range`);
    check(L.strictness >= 0 && L.strictness <= 100, `${u.id}-${step}: strictness in range`);
    check(L.showCounts === (step === 0), `${u.id}-${step}: counts show only on the first step`);
    check(L.title.includes(`${t} BPM`) && /Goal: \d+%/.test(L.instructions), `${u.id}-${step}: title and goal`);
    if (u.pat) {                                   // rudiments: a fixed pattern, every note has a hand
      check(!!r.pattern && Array.isArray(L.measures) && L.measures.length === r.measures, `${u.id}-${step}: pattern builds ${r.measures} bars`);
      (L.measures || []).forEach((m, i) => {
        check(Math.abs(sumM(m) - beatsQ(ts)) < 1e-9, `${u.id}-${step} pattern measure ${i + 1} adds up`);
        m.forEach(c => c.ev.forEach(e => check(/^[RL]$/.test(e[3]?.h || ''), `${u.id}-${step}: every note has R or L`)));
      });
      return;
    }
    for (let s = 1; s <= 10; s++) {
      srSeed(s);
      const ex = srGenRhythm(ts, r.measures, r.cells, r.ties);
      check(ex.length === r.measures, `${u.id}-${step} seed ${s}: ${r.measures} measures`);
      ex.forEach((m, i) => check(Math.abs(sumM(m) - beatsQ(ts)) < 1e-9, `${u.id}-${step} seed ${s} measure ${i + 1} adds up`));
    }
  });
}
srSeed();
check(PERC_LESSONS.build('b1-3') === null && PERC_LESSONS.build('nope-0') === null && PERC_LESSONS.build('') === null, 'unknown steps build nothing');
check(PERC_LESSONS.build('b1-2').rhythm.metronome === false && PERC_LESSONS.build('b1-0').rhythm.metronome === true, 'steady beat Stretch step drops the metronome');
check(PERC_LESSONS.units.find(u => u.id === 'b8').tempos.every((_, s) => PERC_LESSONS.build(`b8-${s}`).rhythm.metronome === false), 'tempo control only counts in');
const para = PERC_LESSONS.pattern({ note: '16', stick: 'RLRR LRLL', acc: '>... >...' }, 1);
check(para[0].flatMap(c => c.ev).map(e => e[3].h).join('') === 'RLRRLRLLRLRRLRLL', 'paradiddle sticking repeats across the bar');
check(para[0].flatMap(c => c.ev).map(e => e[3].acc ? '>' : '.').join('') === '>...>...>...>...', 'paradiddle accents on each group');
check(para[0].every(c => c.id === 'ssss' && c.ev.length === 4), 'sixteenths are grouped a beat at a time (beamed, counted 1 e & a)');
const buzz = PERC_LESSONS.pattern({ note: 'h', stick: 'RL', roll: 'z' }, 2);
check(buzz.length === 2 && buzz.every(m => m.length === 2 && m.every(c => c.ev[0][3].roll === 'z')), 'buzz roll: two half notes a bar, each marked z');
const html = PERC_LESSONS.optionsHTML(esc, 'b3-1');
check((html.match(/<option /g) || []).length === PERC_LESSONS.units.length * 3, 'picker lists every step');
check(html.includes('value="b3-1" selected'), 'picker marks the chosen step');

print(`perc-lessons: ${passed} passed, ${failed} failed`);
if (failed) throw new Error(`${failed} perc-lessons checks failed`);
