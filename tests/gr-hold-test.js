// usage: jsc tests/gr-hold-test.js -- web/music.js web/grade.js web/gr-why.js web/gr-hold.js gr-hold-test
// Checks "hold long notes" in Tap grading (gr-hold.js) on made-up takes: a half note let go on beat 2 passes,
// one let go during beat 1 turns orange with half credit, and a quick lift before the next press never costs anything.
const [MUSIC, GRADE, WHY, HOLD, LABEL] = arguments;
var window = this; var document = { addEventListener(){}, getElementById(){ return null; } };
load(MUSIC); load(GRADE); load(WHY); load(HOLD);
print('==== ' + LABEL);
let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; print('FAIL: ' + msg); } else print('ok   ' + msg); };
const has = (s, frag, msg) => ok(typeof s === 'string' && s.includes(frag), `${msg} — got "${s}"`);

const q = 0.5, T0 = 2.0, beatSec = 0.5;
// bar 1: h h | bar 2: q q dotted-q 8 | bar 3: whole
const writ = [[0, 2], [2, 2], [4, 1], [5, 1], [6, 1.5], [7.5, 0.5], [8, 4]];
const exp = writ.map(([t, len], i) => ({ t, len, midi: 60, bar: 1 + Math.floor(t / 4), idx: 1 + writ.slice(0, i).filter(([t]) => Math.floor(t / 4) === Math.floor(writ[i][0] / 4)).length }));
const end = T0 + 12 * q + 0.8;
const presses = writ.map(([t]) => T0 + t * q);
const endOf = i => T0 + (writ[i][0] + writ[i][1]) * q;
// key-up times: each note let go `lift` seconds before its written end (the next press)
const ups = lift => writ.map((_, i) => endOf(i) - (typeof lift === 'function' ? lift(i) : lift));
const grade = (u, taps = presses, e = end) => grHoldApply(grAnalyze([], exp, q, T0, e, false, null, taps), exp, u, e, beatSec);

// 1. held to just before the next note: nothing changes
let r = grade(ups(0.08));
ok(r.notes.every(n => n.status === 'ok' && !n.short), 'quick 0.08 s lift before every next note: all on time');
ok(r.rhythmPct === 100, 'quick lift keeps 100% rhythm');

// 2. the key may come up any time in the last beat: letting go right on beat 2 of a half note counts
const halfAndWhole = lift => ups(i => writ[i][1] >= 2 ? lift : 0.05);
r = grade(halfAndWhole(beatSec));
ok(r.notes.every(n => !n.short), 'let go right on the last beat (1 beat early) still counts as held');
r = grade(halfAndWhole(beatSec + 0.1));
ok(r.notes.every(n => !n.short), 'let go 0.1 s before the last beat (a lift a hair early) still counts');
r = grade(ups(i => i === 0 ? beatSec + 0.2 : 0.05));
ok(r.notes[0].short && r.notes[0].status === 'timing', 'half note let go 0.2 s before beat 2 is flagged');
r = grHoldApply(grAnalyze([], exp, q, T0, end, false, null, presses), exp, ups(i => i === 0 ? 0.55 : 0.05), end, 0.3);
ok(r.notes[0].short, 'at a faster beat (0.3 s) a lift 0.55 s early is flagged');

// 3. half note let go during beat 1: orange, half credit, "held ½ of 2 beats"
r = grade(ups(i => i === 1 ? 2 * q - 0.5 * beatSec : 0.05));   // second half note: up half a beat after the press
const n1 = r.notes[1];
ok(n1.status === 'timing' && n1.shortOnly, 'half note let go during beat 1 turns orange');
ok(Math.abs(n1.short.held - 0.5) < 0.1 && n1.short.of === 2, `held about ½ of 2 beats (${n1.short.held.toFixed(2)} of ${n1.short.of})`);
ok(grNoteMark(n1) === 'timing', 'its mark is the orange timing mark');
ok(r.rhythmPct === Math.round(100 * 6.5 / 7), `half rhythm credit for it (${r.rhythmPct}%)`);
has(grWhy(r, false).why, 'bar 1, note 2 was held ½ of 2 beats', 'why names the short hold');
has(grWhy(r, false).tip, 'count every beat of a long note', 'tip for holding');
const fx = grFixList(r, false);
ok(fx.length === 1 && fx[0].text === 'Held ½ of 2 beats' && fx[0].where === 'Bar 1, note 2', `fix list row (${fx[0] && fx[0].text})`);
ok(grKeyCounts(r, false).some(c => c.cls === 'timing' && c.label === 'early, late or let go early'), 'key label mentions letting go early');

// 4. quarter and eighth notes are never judged, even when only tapped
r = grade(ups(i => writ[i][1] < 1.5 ? 0.4 : 0.05));
ok(r.notes.every(n => !n.short), 'quarter and eighth notes tapped short are not judged');

// 5. the dotted quarter (1½ beats) and the whole note are judged
r = grade(ups(i => i === 4 ? 0.6 : i === 6 ? 0.8 : 0.05));
ok(r.notes[4].short && r.notes[6].short, 'dotted quarter let go 0.6 s early and whole note 0.8 s early are flagged');
has(grFixList(r, false).find(x => x.where === 'Bar 2, note 3').text, 'Held ½ of 1½ beats', 'dotted quarter wording in halves');
r = grade(ups(i => i === 4 ? 0.4 : 0.05));
ok(!r.notes[4].short, 'dotted quarter held 0.7 of a beat counts');

// 6. a late press that is also let go early says both
const late = presses.map((t, i) => i === 1 ? t + 0.15 : t);
r = grade(ups(i => i === 1 ? 0.75 : 0.05), late);
ok(r.notes[1].short && !r.notes[1].shortOnly, 'late press + short hold: flagged once, not marked twice');
has(grFixList(r, false)[0].text, 'Late, held', 'fix list says late and the hold');

// 7. live: the whole note is still held (no key-up yet), so it is not judged
const liveEnd = T0 + 10 * q, liveTaps = presses.filter(t => t <= liveEnd);
r = grade(ups(0.05).slice(0, 6), liveTaps, liveEnd);
ok(r.notes.every(n => !n.short), 'note still held while live is not judged');

// 8. sung takes are never touched
const sung = { input: 'mic', notes: [{ status: 'ok', match: { t: 2 } }], q, T0 };
ok(!grHoldApply(sung, exp, [2.1], end, beatSec).notes[0].short, 'sung takes are left alone');

// 9. extra taps (grade.js) get their own words on the card
r = grAnalyze([], exp, q, T0, end, false, null, [...presses, T0 + 4 * q + 0.25].sort((a, b) => a - b));
has(grWhy(r, false).why, 'bar 2, note 1 got 2 taps instead of one', 'why names the double tap');
has(grWhy(r, false).tip, 'tap once at the start of each note', 'tip for extra taps');
has(grFixList(r, false)[0].text, '2 taps, should be one', 'fix list row for a double tap');
const restExp = [{ t: 0, len: 1, bar: 1, idx: 1 }, { t: 2, len: 1, bar: 1, idx: 2 }];
r = grAnalyze([], restExp, q, T0, T0 + 4 * q, false, null, [T0, T0 + 1.5 * q, T0 + 2 * q], null, { rests: [{ t: 1, len: 1 }] });
has(grWhy(r, false).why, 'you tapped during the rest in bar 1', 'why names the rest tapped during');
r = grAnalyze([], restExp, q, T0, T0 + 4 * q, false, null, [T0, T0 + 1.5 * q, T0 + 2 * q], null, { rests: [{ t: 1, len: 1, bar: 1, beat: 2 }] });
has(grWhy(r, false).why, 'you tapped during the rest in bar 1, beat 2', 'why names the rest by bar and beat');
has(grFixList(r, false).map(x => x.where + ': ' + x.text).join(' | '), 'Bar 1, rest: Tapped during it (beat 2)', 'fix list row for the rest');
ok(grFixList(r, false).find(x => x.where === 'Bar 1, rest')?.i === 'r0', 'the rest row picks the rest');
ok(grNoteMark(r.notes[0]) === 'ok', 'the note before the rest keeps its own color');
ok(grKeyCounts(r, false).some(c => c.label === 'rest tapped during' && c.k === 1), 'key counts the rest');
// a note tapped right, then a tap in each of the two rests after it: no credit, but never "No tap"
const twoRests = [{ t: 0, len: 1, bar: 1, idx: 1 }, { t: 3, len: 1, bar: 1, idx: 2 }];
r = grAnalyze([], twoRests, q, T0, T0 + 5 * q, false, null, [T0, T0 + 1.5 * q, T0 + 2.5 * q, T0 + 3 * q], null, { rests: [{ t: 1, len: 1, bar: 1, beat: 2 }, { t: 2, len: 1, bar: 1, beat: 3 }] });
const rows2 = grFixList(r, false).map(x => x.where + ': ' + x.text).join(' | ');
ok(r.notes[0].lost && !/No tap/.test(rows2) && !/no tap/.test(grWhy(r, false).why), `a note lost to taps in rests is not called "no tap" (${rows2} / ${grWhy(r, false).why})`);
has(rows2, 'Bar 1, note 1: No credit: taps in the rest after it', 'fix list says why the note got no credit');
// an extra tap right as the rest begins (inside its forgiving edge) is a tap in the rest, not on the note before
r = grAnalyze([], restExp, q, T0, T0 + 4 * q, false, null, [T0, T0 + 1 * q + 0.03, T0 + 2 * q], null, { rests: [{ t: 1, len: 1, bar: 1, beat: 2 }] });
ok(r.restHits.length === 1 && grNoteMark(r.notes[0]) === 'ok' && !r.notes[0].extraTaps, 'a tap just as the rest begins marks the rest');
ok(r.rhythmPct === 75, `it costs the same half note as before (${r.rhythmPct}%)`);
for (const early of [0, 0.05, 0.12]) {
  r = grAnalyze([], restExp, q, T0, T0 + 4 * q, false, null, [T0, T0 + 1 * q - early, T0 + 2 * q], null, { rests: [{ t: 1, len: 1, bar: 1, beat: 2 }] });
  ok(r.restHits.length === 1 && grNoteMark(r.notes[0]) === 'ok', `a tap on the rest's beat (${early} s early) marks the rest, not the note before`);
}
r = grAnalyze([], restExp, q, T0, T0 + 4 * q, false, null, [T0, T0 + 0.5 * q, T0 + 2 * q], null, { rests: [{ t: 1, len: 1, bar: 1, beat: 2 }] });
ok(!r.restHits.length && r.notes[0].extraTaps === 1, 'a tap on the & of the note before is that note\'s extra tap');

// 10. holding the key past a quarter note into the rest after it (q q-rest q at 0.5 s a beat)
const heldRests = [{ t: 1, len: 1, bar: 1, beat: 2 }];
const heldTaps = [T0, T0 + 2 * q], heldEnd = T0 + 4 * q;
const holdInto = upAt => grHoldApply(grAnalyze([], restExp, q, T0, heldEnd, false, null, heldTaps, null, { rests: heldRests }), restExp, [upAt, T0 + 2.5 * q], heldEnd, beatSec, heldRests);
r = holdInto(T0 + 1.6 * q);   // let go 0.3 s into the rest
ok(r.restHits.length === 1 && r.restHits[0].held && r.restHits[0].i === 0, 'held into the rest: the rest is marked');
ok(grNoteMark(r.notes[0]) === 'ok' && r.notes[0].status === 'timing', 'the note before keeps its color but gets half credit');
ok(r.rhythmPct === 75, `half rhythm credit for it (${r.rhythmPct}%)`);
has(grWhy(r, false).why, 'you held the key into the rest in bar 1, beat 2', 'why names the rest held into');
has(grWhy(r, false).tip, 'let go of the key when a note ends', 'tip for holding into a rest');
has(grFixList(r, false).map(x => x.where + ': ' + x.text).join(' | '), 'Bar 1, rest: Held into it (beat 2)', 'fix list row for the rest held into');
ok(grKeyCounts(r, false).some(c => c.label === 'rest held into' && c.k === 1), 'key counts the rest held into');
r = holdInto(T0 + 1.2 * q);   // let go 0.1 s after the rest starts: a normal lift
ok(!r.restHits.length && r.rhythmPct === 100, 'let go just after the rest starts: not marked');
r = holdInto(T0 + 1.4 * q);   // 0.2 s after: a lift on hearing the rest's beat
ok(!r.restHits.length, 'let go 0.2 s into the rest: not marked');
// presses all 0.06 s early: the offset follows them, but the key-up allowance doesn't move earlier
r = grHoldApply(grAnalyze([], restExp, q, T0, heldEnd, false, null, heldTaps.map(t => t - 0.06), null, { rests: heldRests }), restExp, [T0 + 1.45 * q, T0 + 2.5 * q], heldEnd, beatSec, heldRests);
ok(!r.restHits.length, 'early presses don\'t make a normal lift count as held into the rest');
r = holdInto(T0 + 0.9 * q);
ok(!r.restHits.length, 'let go before the rest: not marked');
// tapped during the rest and also held into it: one mark, one slip
r = grHoldApply(grAnalyze([], restExp, q, T0, heldEnd, false, null, [T0, T0 + 1.5 * q, T0 + 2 * q], null, { rests: heldRests }), restExp, [T0 + 1.8 * q], heldEnd, beatSec, heldRests);
ok(r.restHits.length === 1 && !r.restHits[0].held, 'a rest already tapped in is not marked twice');
// live: still held past the rest's start is marked; not yet past the allowance is not
r = grHoldApply(grAnalyze([], restExp, q, T0, T0 + 1.8 * q, false, null, [T0], null, { rests: heldRests }), restExp, [], T0 + 1.8 * q, beatSec, heldRests);
ok(r.restHits.length === 1 && r.restHits[0].held, 'live: key still down 0.4 s into the rest is marked');
r = grHoldApply(grAnalyze([], restExp, q, T0, T0 + 1.1 * q, false, null, [T0], null, { rests: heldRests }), restExp, [], T0 + 1.1 * q, beatSec, heldRests);
ok(!(r.restHits || []).length, 'live: just reached the rest is not marked yet');

print(fails ? `${fails} FAILED` : 'all passed');
if (fails) throw new Error('gr-hold-test failed');
