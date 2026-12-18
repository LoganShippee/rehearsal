// usage: jsc grader-rules-test.js -- <music.js> <grade.js> <label>
// Checks the grading rules Logan chose on 2026-12-14, on made-up mic readings:
// the first note gets a little more timing room, the written key is required when a starting tone
// was played (any octave), and singing over a written rest counts against the singer.
const [MUSIC, GRADE, LABEL] = arguments;
var window = this; var document = { addEventListener(){}, getElementById(){ return null; } };
load(MUSIC); load(GRADE);
print('==== ' + LABEL);
let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
const q = 0.5, T0 = 1.0, STRICT = { rhythm: 50, pitch: 50 };   // Standard: ±100 ms, ±60¢
const mk = w => w.map(([t, len, midi], i) => ({ t, len, midi, bar: 1 + Math.floor(t / 4), idx: i + 1 }));
const STEPS = mk([[0,1,60],[1,1,62],[2,1,64],[3,1,65],[4,1,67],[5,1,65],[6,1,64],[7,1,60]]);
// two quarter notes, a half rest, four quarter notes, a half note
const WITH_REST = mk([[0,1,60],[1,1,62],[4,1,64],[5,1,65],[6,1,64],[7,1,62],[8,2,60]]);
const RESTS = [{ t: 2, len: 2 }];

// Mic readings every 10 ms, so each case lands where it is meant to (the live grader reads about every 30 ms).
// firstLate / secondLate: seconds that note starts late. transpose: semitones off the written pitch.
// restFill: 'sing' holds the note before the rest right through it, 'breath' is a loud unpitched breath
// in the middle of the rest, 'letgo' holds the note 80 ms into the rest.
function perform(exp, { delay = 0.15, firstLate = 0, secondLate = 0, transpose = 0, restFill = null } = {}) {
  const fr = [], end = T0 + (exp.at(-1).t + exp.at(-1).len) * q + 0.8;
  const restAt = RESTS[0], restA = T0 + delay + restAt.t * q, restB = restA + restAt.len * q;
  for (let t = T0 - 0.3; t <= end; t += 0.01) {
    let rms = 0.0015 + 0.0005 * Math.abs(rnd()), f = -1;
    const k = exp.findIndex((e, i) => {
      const a = T0 + delay + e.t * q + (i === 0 ? firstLate : i === 1 ? secondLate : 0);
      return t >= a && t < T0 + delay + (e.t + e.len) * q - 0.02;
    });
    let m = k >= 0 ? exp[k].midi : null;
    if (m == null && exp === WITH_REST && t >= restA && t < restB) {
      const into = t - restA;
      if (restFill === 'sing' || (restFill === 'letgo' && into < 0.08)) m = exp[1].midi;
      if (restFill === 'breath' && into > 0.3 && into < 0.6) rms = 0.03;
    }
    if (m != null) { rms = 0.08 * (1 + 0.1 * rnd()); f = 440 * Math.pow(2, (m + transpose - 69 + 0.08 * rnd()) / 12); }
    fr.push({ t, rms, f });
  }
  return { fr, end };
}
let fails = 0;
function check(name, ok, detail) { print(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(52)} ${detail}`); if (!ok) fails++; }
function grade(exp, p, opts) { const { fr, end } = perform(exp, p); return grAnalyze(fr, exp, q, T0, end, true, null, null, STRICT, opts); }
const sum = r => `R ${r.rhythmPct} P ${r.pitchPct} · ${r.notes.map(n => n.status[0]).join('')}${r.keyOff ? ` · key off ${r.keyOff}` : ''}${r.overRests ? ` · over ${r.overRests} rest` : ''}`;

// 1. first note: 130 ms late (allowance 100 ms, 150 ms for the first note) is on time; 400 ms is not
let r = grade(STEPS, { firstLate: 0.13 });
check('first note 130 ms late counts as on time', r.notes[0].status === 'ok' && r.rhythmPct === 100, sum(r));
r = grade(STEPS, { secondLate: 0.13 });
check('second note 130 ms late is still marked', r.notes[1].status === 'timing', sum(r));
r = grade(STEPS, { firstLate: 0.4 });
check('first note 400 ms late is still marked', r.notes[0].status !== 'ok', sum(r));

// 2. written key, when a starting tone was played
const KEY = { writtenKey: true };
r = grade(STEPS, {}, KEY);
check('written key: sung in key gets full pitch', r.pitchPct === 100 && !r.keyOff, sum(r));
r = grade(STEPS, { transpose: -12 }, KEY);
check('written key: an octave low is fine', r.pitchPct === 100 && !r.keyOff, sum(r));
r = grade(STEPS, { transpose: -0.3 }, KEY);
check('written key: 30 cents flat overall is fine', r.pitchPct === 100 && !r.keyOff, sum(r));
r = grade(STEPS, { transpose: 2 }, KEY);
check('written key: two half steps high is wrong', r.pitchPct === 0 && r.keyOff === 2 && r.rhythmPct === 100, sum(r));
// a 4th or 5th off is called by the octave actually sung (7 low is the same key as 5 high)
[[-7, -7, 'a 5th low is "7 low", not "5 high"'], [7, 7, 'a 5th high is "7 high"'], [-5, -5, 'a 4th low is "5 low"'],
 [5, 5, 'a 4th high is "5 high"'], [-19, -7, 'an octave down, then a 5th low, is "7 low"'],
 [-17, -5, 'an octave down, then a 4th low, is "5 low"'], [-10, 2, 'an octave down, 2 high, is "2 high"']].forEach(([tr, want, name]) => {
  r = grade(STEPS, { transpose: tr }, KEY);
  check('written key: ' + name, r.keyOff === want && r.pitchPct === 0, sum(r));
});
r = grade(STEPS, { transpose: 2 });
check('no starting tone: any key still fine', r.pitchPct === 100 && !r.keyOff && !r.keyRule, sum(r));

// 3. singing over a rest
const REST = { rests: RESTS };
r = grade(WITH_REST, {}, REST);
check('rest: silent rest is not marked', r.overRests === 0 && r.rhythmPct === 100, sum(r));
r = grade(WITH_REST, { restFill: 'sing' }, REST);
check('rest: held right through the rest is marked', r.overRests === 1 && r.notes[1].status === 'timing' && r.notes[1].overRest && r.pitchPct === 100, sum(r));
r = grade(WITH_REST, { restFill: 'breath' }, REST);
check('rest: a breath in the rest is not marked', r.overRests === 0, sum(r));
r = grade(WITH_REST, { restFill: 'letgo' }, REST);
check('rest: note let go 80 ms into the rest is not marked', r.overRests === 0, sum(r));
r = grade(WITH_REST, { restFill: 'sing' });
check('rest: no rests given (old saved takes) changes nothing', r.overRests === 0, sum(r));

const band = { band: true, writtenKey: true };
r = grade(STEPS, { delay: 0.55 }, band);
check('band: steady late scale stays on its own notes', r.pitchPct === 100 && r.offsetMs > 450, sum(r));
r = grade(STEPS, { delay: 0.55, transpose: 3 }, band);
check('band: a wrong key still loses pitch credit', r.pitchPct < 50, sum(r));
const skipped = perform(STEPS.slice(1));
r = grAnalyze(skipped.fr, STEPS, q, T0, skipped.end, true, null, null, STRICT, band);
check('band: a missing first note stays missing', r.notes[0].status === 'missed' && r.pitchPct === 88, sum(r));

const flute = { ...band, flute: true };
const fluteScale = STEPS.map(e => ({ ...e, midi: e.midi + 10 }));
const take = perform(fluteScale);
const fluteGrade = frames => grAnalyze(frames, fluteScale, q, T0, take.end, true, null, null, STRICT, flute);
const airy = take.fr.map(f => ({ ...f, clarity: 0.72 }));
r = fluteGrade(airy);
check('flute: consistently breathy notes still count', r.pitchPct === 100, sum(r));
const noisy = airy.map(f => {
  if (f.f <= 0) return f;
  const phase = (f.t - T0 - 0.15) % q;
  return phase < 0.2 ? { ...f, clarity: 0.96 } : { ...f, f: f.f * 0.7 };
});
r = fluteGrade(noisy);
check('flute: lower noisy tails do not replace clear notes', r.pitchPct === 100, sum(r));
r = fluteGrade(noisy.map(f => f.t > T0 + 1.14 && f.t < T0 + 1.64 ? { ...f, f: f.f * 1.2 } : f));
check('flute: clear wrong pitch still loses credit', r.notes[2].pitch === 'wrong', sum(r));
r = fluteGrade(airy.map(f => f.t > T0 + 1.14 && f.t < T0 + 1.64
  ? { ...f, f: f.f * 1.2 } : { ...f, clarity: 0.96 }));
check('flute: breathy wrong note between clear notes loses credit', r.notes[2].pitch === 'wrong', sum(r));
r = fluteGrade(airy.map(f => f.t > T0 + 1.14 && f.t < T0 + 1.64 ? f : { ...f, clarity: 0.96 }));
check('flute: breathy correct note between clear notes counts', r.pitchPct === 100, sum(r));

// 5. band at 76 bpm, with the band drifting: starts 0.7 s late and ends 0.35 s late (the replay that flipped
// the single offset between 370 and 580 ms). One steady offset can't fit every note, but the middle notes
// are still on time, the offset sits between the two ends, and a note that is really late still shows.
const Q76 = 60 / 76;
function performAt(exp, qq, lateAt) {
  const fr = [], end = T0 + (exp.at(-1).t + exp.at(-1).len) * qq + 0.8;
  const starts = exp.map((e, i) => T0 + 0.15 + e.t * qq + lateAt(i));
  for (let t = T0 - 0.3; t <= end; t += 0.01) {
    let rms = 0.0015 + 0.0005 * Math.abs(rnd()), f = -1;
    const k = exp.findIndex((e, i) => t >= starts[i] && t < starts[i] + e.len * qq - 0.02);
    if (k >= 0) { rms = 0.08 * (1 + 0.1 * rnd()); f = 440 * Math.pow(2, (exp[k].midi - 69 + 0.08 * rnd()) / 12); }
    fr.push({ t, rms, f });
  }
  return { fr, end };
}
const drift = i => 0.7 - 0.35 * i / (STEPS.length - 1);
let dp = performAt(STEPS, Q76, drift);
r = grAnalyze(dp.fr, STEPS, Q76, T0, dp.end, true, null, null, STRICT, flute);
check('band drift: offset sits between the two ends', r.offsetMs >= 600 && r.offsetMs <= 750, sum(r) + ` offset ${r.offsetMs}`);
check('band drift: middle notes are on time', r.notes.slice(2, 6).every(n => n.status === 'ok'), sum(r));
check('band drift: pitch still fully credited', r.pitchPct === 100, sum(r));
dp = performAt(STEPS, Q76, i => drift(i) + (i === 4 ? 0.3 : 0));
r = grAnalyze(dp.fr, STEPS, Q76, T0, dp.end, true, null, null, STRICT, flute);
check('band drift: a really late note still shows', r.notes[4].status === 'timing' && r.notes[3].status === 'ok', sum(r) + ` offset ${r.offsetMs}`);
dp = performAt(STEPS, Q76, () => 0.5);
r = grAnalyze(dp.fr, STEPS, Q76, T0, dp.end, true, null, null, STRICT, flute);
check('band 76 bpm steady 0.5 s late: all on time', r.rhythmPct === 100 && r.pitchPct === 100, sum(r) + ` offset ${r.offsetMs}`);

if (fails) throw new Error(`grader-rules-test: ${fails} failed`);
print('grader-rules-test: all passed');
