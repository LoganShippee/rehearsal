const [MUSIC, GRADE] = arguments;
var window = this; var document = { addEventListener(){}, getElementById(){ return null; } };
load(MUSIC); load(GRADE);
const q = 0.5, T0 = 2.0;
// q q 8 8 q | h q-rest(skip) q
const writ = [[0,1],[1,1],[2,.5],[2.5,.5],[3,1],[4,2],[7,1]];
const exp = writ.map(([t, len], i) => ({ t, len, midi: 60, bar: 1 + Math.floor(t / 4), idx: i + 1 }));
const end = T0 + 8 * q + 0.8;
let seed = 3; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
function run(label, taps) {
  const r = grAnalyze([], exp, q, T0, end, true, null, taps);
  print(`${label.padEnd(40)} R ${String(r.rhythmPct).padStart(3)}  pitch ${r.pitchPct}  offset ${r.offsetMs}ms  extra ${r.extra}  ` + r.notes.map((n, i) => n.status !== 'ok' ? `${i + 1}:${n.status}${n.errMs != null ? '(' + n.errMs + ')' : ''}` : '').filter(Boolean).join(' '));
}
const on = (d = 0, j = 0) => writ.map(([t]) => T0 + t * q + d + j * rnd());
run('perfect', on());
run('steady 90 ms late + 20 ms jitter', on(0.09, 0.04));
run('count-in taps + perfect', [T0 - 2, T0 - 1.5, T0 - 1, T0 - 0.5, ...on()]);
run('note 4 missed', on().filter((_, i) => i !== 3));
run('note 5 tapped 150 ms late', on().map((t, i) => i === 4 ? t + 0.15 : t));
run('extra tap on the rest (beat 7)', [...on(), T0 + 6 * q]);
run('no taps', []);

// One tap per note (2026-12-18): mashing, double taps and taps during a rest cost credit.
let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; print('FAIL: ' + msg); } else print('ok   ' + msg); };
const rests = [{ t: 6, len: 1 }];
const grade = taps => grAnalyze([], exp, q, T0, end, false, null, taps, null, { rests });
let r = grade(on());
ok(r.rhythmPct === 100 && r.notes.every(n => !n.extraTaps), 'clean take: 100%, no extra taps');
const mash = []; for (let t = T0 - 0.2; t < end - 0.3; t += 0.08) mash.push(t);
r = grade(mash);
ok(r.rhythmPct <= 15, `tapping as fast as possible scores near zero (${r.rhythmPct}%)`);
r = grade([...on(), T0 + 1 * q + 0.25]);   // a second tap halfway through note 2
ok(r.notes[1].extraTaps === 1 && r.notes[1].status === 'timing' && r.notes[1].match, 'one extra tap: the note gets half credit');
ok(r.rhythmPct === Math.round(100 * 6.5 / 7), `one extra tap costs half a note (${r.rhythmPct}%)`);
r = grade([...on(), T0 + 1 * q + 0.15, T0 + 1 * q + 0.3]);
ok(r.notes[1].extraTaps === 2 && !r.notes[1].match && r.notes[1].status === 'missed', 'two extra taps: no credit for that note');
r = grade([...on(), T0 + 6.5 * q]);   // in the middle of the rest
ok(r.notes[5].restTaps === 1 && !r.notes[5].extraTaps && r.notes[5].restOnly && r.overRests === 1, 'a tap in the rest is charged to the note before it');
ok(r.restHits.length === 1 && r.restHits[0].t === 6 && r.restHits[0].i === 5, 'the rest itself is listed to be marked');
ok(r.rhythmPct === Math.round(100 * 6.5 / 7), `a tap in the rest costs half a note (${r.rhythmPct}%)`);
r = grade(on().map((t, i) => i === 4 ? t + 0.15 : t));
ok(r.notes.every(n => !n.extraTaps), 'a late tap is late, not an extra tap');
r = grade([...on(), T0 + 6.3 * q, T0 + 6.5 * q, T0 + 6.7 * q]);
ok(r.overRests === 1 && r.restHits.length === 1 && r.notes[5].restTaps === 3 && r.notes[5].lost && r.rhythmPct === Math.round(100 * 6 / 7), `three taps in one rest: one rest marked, the note before loses all its credit (${r.rhythmPct}%)`);
r = grade([...on(), T0 + 1 * q + 0.02].sort((a, b) => a - b));   // a second finger a hair after the real tap
ok(r.rhythmPct === 100, `a touch 20 ms after a tap is not an extra tap (${r.rhythmPct}%)`);
r = grade([...on().filter((_, i) => i !== 5), T0 + 5.4 * q, T0 + 5.8 * q].sort((a, b) => a - b));
ok(r.notes[5].taps === 2 && !r.notes[5].match && r.notes[5].errMs == null, 'a missed note with two stray taps says 2 taps');
print(fails ? `${fails} FAILED` : 'all tap checks passed');
if (fails) throw new Error('tap-test failed');
