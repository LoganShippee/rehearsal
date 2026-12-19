// usage: jsc tests/gr-why-test.js -- web/music.js web/grade.js web/gr-why.js gr-why-test
// Checks the grading card's plain-language feedback (gr-why.js) on hand-made results.
const [MUSIC, GRADE, WHY, LABEL] = arguments;
var window = this; var document = { addEventListener(){}, getElementById(){ return null; } };
load(MUSIC); load(GRADE); load(WHY);
print('==== ' + LABEL);
let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; print('FAIL: ' + msg); } else print('ok   ' + msg); };
const has = (s, frag, msg) => ok(typeof s === 'string' && s.includes(frag), `${msg} — got "${s}"`);

// a note: written midi, bar/idx, and how it went
const N = (bar, idx, written, o = {}) => ({ bar, idx, written, status: 'ok', pitch: 'ok', cents: 0, errMs: 0, match: { t: 0, midi: written }, ...o });
const take = (notes, o = {}) => ({ notes, diag: { heard: notes.filter(n => n.match).length || 1 }, extra: 0, ...o });
const clean = () => [N(1, 1, 60), N(1, 2, 62), N(1, 3, 64), N(1, 4, 65), N(2, 1, 67), N(2, 2, 65), N(2, 3, 64), N(2, 4, 62)];

// 1. nothing heard: no feedback
ok(grWhy(take([N(1, 1, 60, { match: null })], { diag: { heard: 0 } }), true) === null, 'nothing heard gives no why');

// 2. clean take
let w = grWhy(take(clean()), true);
has(w.why, 'every note was on time and in tune', 'clean sung take');
ok(w.tip === '', 'clean take has no tip');
has(grWhy(take(clean(), { input: 'tap' }), false).why, 'every tap was on time', 'clean tapped take');
has(grWhy(take(clean(), { driftCents: -55 }), true).why, 'drifted flat', 'clean take that drifts flat');
ok(grKeyCounts(take(clean()), true).length === 1 && grKeyCounts(take(clean()), true)[0].label === 'right', 'clean take key counts: only "right"');
ok(grFixList(take(clean()), true).length === 0, 'clean take: nothing to find');

// Band feedback uses instrument language while choir and tap wording stays intact.
let bandTake = take(clean(), { band: true });
has(grWhy(bandTake, true).why, 'every note was on time', 'band clean feedback');
let ns = clean(); ns[1] = { ...ns[1], status: 'pitch', pitch: 'wrong', cents: -80, sungAs: 'C♯4', match: { t: 0, midi: 61 } };
has(grWhy(take(ns, { band: true }), true).why, 'played as C♯', 'band wrong-note wording');
has(grWhy(take(ns), true).why, 'came out as C♯', 'choir wording preserved');

// 3. one slip: the first note late gets the breathing tip
ns = clean(); ns[0] = N(1, 1, 60, { status: 'timing', errMs: 180 });
w = grWhy(take(ns), true);
has(w.why, 'only one thing to fix: bar 1, note 1 (C) came late', 'one slip, first note late');
has(w.tip, 'count-in beat', 'first-note timing tip');
ns = clean(); ns[5] = N(2, 2, 65, { match: null, status: 'missed', pitch: null });
w = grWhy(take(ns), true);
has(w.why, 'bar 2, note 2 (F) wasn’t heard', 'one slip, missed note');
ok(grFixList(take(ns), true)[0].text === 'Not heard', 'fix list: missed note says Not heard');

// 4. same written note wrong every time
ns = clean(); [3, 5].forEach(i => { ns[i] = N(ns[i].bar, ns[i].idx, 65, { status: 'pitch', pitch: 'wrong', cents: 90, sungAs: 'F♯4', match: { t: 0, midi: 66 } }); });
w = grWhy(take(ns), true);
has(w.why, 'F came out too high all 2 times (closer to F♯)', 'repeated wrong note');
has(w.tip, 'sing F a little lower', 'repeated wrong note tip');
let fx = grFixList(take(ns), true);
ok(fx.length === 2 && fx[0].text === 'Sang F♯, should be F' && fx[0].where === 'Bar 1, note 4' && fx[0].cls === 'pitch', 'fix list: wrong note row');
ok(grKeyCounts(take(ns), true).some(c => c.cls === 'pitch' && c.k === 2 && c.label === 'wrong notes'), 'key counts: 2 wrong notes');

// 5. timing bunched in one bar
ns = clean(); [4, 5, 6].forEach(i => { ns[i] = { ...ns[i], status: 'timing', errMs: -150 }; });
has(grWhy(take(ns), true).why, 'bar 2 rushed — 3 notes came early', 'bunched early notes');
ns = clean().concat([N(3, 1, 60), N(3, 2, 62)]); [1, 4, 9].forEach(i => { ns[i] = { ...ns[i], status: 'timing', errMs: 160 }; });
w = grWhy(take(ns), true);
has(w.why, '3 notes came late', 'scattered late notes');
has(w.tip, 'tap your foot', 'scattered timing tip');

// 6. mixed slips
ns = clean();
ns[1] = { ...ns[1], status: 'pitch', pitch: 'wrong', cents: -80, sungAs: 'C♯4', match: { t: 0, midi: 61 } };
ns[3] = { ...ns[3], status: 'timing', errMs: 170 };
ns[6] = { ...ns[6], match: null, status: 'missed', pitch: null };
ns[7] = { ...ns[7], status: 'timing', errMs: -170, overRest: false };
ns[2] = { ...ns[2], status: 'pitch', pitch: 'octave', octave: 1, match: { t: 0, midi: 76 } };
w = grWhy(take(ns), true);
has(w.why, 'slipped:', 'mixed slips summary');
has(w.tip, 'listen back to bar', 'mixed slips tip');
fx = grFixList(take(ns), true);
ok(fx.find(r => r.i === 2).text === 'Right note, an octave too high', 'fix list: octave row');
ok(fx.find(r => r.i === 3).text === 'Late' && fx.find(r => r.i === 3).cls === 'timing', 'fix list: late row');
ok(fx.find(r => r.i === 6).cls === 'missed', 'fix list: missed row');

// 7. late and wrong on one note
ns = clean(); ns[2] = { ...ns[2], status: 'timing', errMs: 200, pitch: 'wrong', sungAs: 'F4', cents: 60, match: { t: 0, midi: 65 } };
ok(grFixList(take(ns), true)[0].text === 'Late, and sang F (should be E)', 'fix list: late and wrong in one row');

// 8. whole take in another key (written-key rule)
ns = clean().map(n => ({ ...n, status: 'pitch', pitch: 'wrong', ownOk: true, cents: -300, sungAs: 'A4', match: { t: 0, midi: n.written - 3 } }));
ns[4] = { ...ns[4], ownOk: false, sungAs: 'D4' };
const kt = take(ns, { keyOff: -3, ownKey: { ok: 7, of: 8 }, startMidi: 60 });
w = grWhy(kt, true);
has(w.why, 'about 3 half steps too low', 'wrong key: how far');
has(w.why, '7 of 8 were right in the key you sang in', 'wrong key: own-key praise');
ok(w.hearStart === true, 'wrong key offers the starting pitch');
fx = grFixList(kt, true);
ok(fx[0].i === -1 && fx[0].text === '3 half steps low', 'wrong key: one "all notes" row first');
ok(fx.length === 2 && fx[1].i === 4 && fx[1].text === 'Off even in your own key', 'wrong key: only the note off in its own key is listed');
const kc = grKeyCounts(kt, true);
ok(kc.some(c => c.cls === 'ok' && c.k === 8 && c.label === 'on time') && kc.some(c => c.cls === 'pitch' && c.label === 'too low'), 'wrong key: key counts say on time and too low');
ok(!/half steps/.test(grWhy(take(ns, { keyOff: -3, ownKey: { ok: 7, of: 8 } }), false).why), 'rhythm-only grading ignores the key');

// 9. taps
ns = clean(); [5, 6].forEach(i => { ns[i] = { ...ns[i], match: null, status: 'missed', pitch: null }; });
w = grWhy(take(ns, { input: 'tap' }), false);
has(w.why, '2 taps in bar 2 got no tap', 'taps: missed');
ok(grFixList(take(ns, { input: 'tap' }), false)[0].text === 'No tap', 'taps: fix list says No tap');
ok(grKeyCounts(take(ns, { input: 'tap' }), false).some(c => c.cls === 'missed' && c.label === 'no tap'), 'taps: key counts say no tap');

// 10. sang over a rest
// the rest is the slip (and gets the mark); the note before it keeps its own color
ns = clean(); ns[3] = { ...ns[3], status: 'timing', errMs: 20, overRest: true, restOnly: true };
const overRest = take(ns, { restHits: [{ t: 4, len: 1, bar: 2, beat: 1, i: 3 }] });
has(grWhy(overRest, true).why, 'you sang over the rest in bar 2, beat 1', 'one slip: over a rest');
ok(grFixList(overRest, true).length === 1 && grFixList(overRest, true)[0].where === 'Bar 2, rest' && grFixList(overRest, true)[0].text === 'Sang over it (beat 1)', 'fix list: the rest, not the note');
ok(grNoteMark(ns[3]) === 'ok', 'the note before the rest is not orange');
has(grWhy(take(ns, { band: true, restHits: [{ t: 4.5, len: 0.5, bar: 2, beat: 1.5, i: 3 }] }), true).why, 'you played over the rest in bar 2, the & of 1', 'band: played over, off-beat rest');

// 11. wording found on real takes
const wrongAt = (n, midi, cents, sungAs) => ({ ...n, status: 'pitch', pitch: 'wrong', cents, sungAs, match: { t: 0, midi } });
ns = clean(); ns[1] = { ...ns[1], status: 'timing', errMs: -150 }; ns[7] = wrongAt(ns[7], 61, -100, 'C♯4');
has(grWhy(take(ns), true).why, 'two things to fix: bar 1, note 2 (D) came early, and bar 2, note 4 (D) came out as C♯', 'two different slips are both named');
ns = clean(); ns[2] = { ...ns[2], status: 'timing', errMs: 150, pitch: 'wrong', cents: 100, sungAs: 'F4', match: { t: 0, midi: 65 } };
has(grWhy(take(ns), true).why, 'came late and came out as F', 'two slips on one note read as one sentence');
ns = clean(); ns[1] = wrongAt(ns[1], 61, -100, 'C♯4'); ns[7] = wrongAt(ns[7], 63, 100, 'E♭4'); ns[0] = wrongAt(ns[0], 58, -200, 'B♭3');
w = grWhy(take(ns), true).why;
ok(!/too high .*closer to C♯|too low .*closer to E♭/.test(w), `no contradicting direction — got "${w}"`);
ns = clean(); ns[1] = wrongAt(ns[1], 61, -100, 'C♯4'); ns[5] = wrongAt(ns[5], 66, 100, 'F♯4'); ns[3] = { ...ns[3], status: 'pitch', pitch: 'octave', octave: -1, match: { t: 0, midi: 53 } };
has(grWhy(take(ns), true).why, '3 notes were off pitch (1 in the wrong octave)', 'octave slips counted with wrong notes');
ns = clean(); ns[2] = { ...ns[2], status: 'timing', errMs: -150, pitch: 'octave', octave: -1, match: { t: 0, midi: 52 } };
ok(grFixList(take(ns), true)[0].text === 'Early, and an octave too low', 'fix list: early and an octave too low');
ns = clean(); ns[1] = wrongAt(ns[1], 61, -100, 'C♯4'); ns[6] = wrongAt(ns[6], 65, 100, 'F4');
has(grWhy(take(ns), true).why, '2 notes were off pitch, in bars 1 and 2', 'spread-out wrong notes name their bars');
ns = clean(); [1, 2].forEach(i => { ns[i] = wrongAt(ns[i], ns[i].written - 1, -100, 'X4'); });
has(grWhy(take(ns), true).why, '2 notes in bar 1 were off pitch', 'wrong notes all in one bar');

if (fails) { print(`${fails} gr-why check(s) failed`); throw new Error('gr-why-test failed'); }
print('all gr-why checks passed');
