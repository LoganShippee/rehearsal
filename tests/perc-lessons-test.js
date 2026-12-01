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
const html = PERC_LESSONS.optionsHTML(esc, 'b3-1');
check((html.match(/<option /g) || []).length === PERC_LESSONS.units.length * 3, 'picker lists every step');
check(html.includes('value="b3-1" selected'), 'picker marks the chosen step');

print(`perc-lessons: ${passed} passed, ${failed} failed`);
if (failed) throw new Error(`${failed} perc-lessons checks failed`);
