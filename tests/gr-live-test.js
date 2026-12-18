// Live grading colors (web/gr-live.js): the real practice takes in tests/fixtures/takes/ are played
// back as if live, 0.1 s at a time, and each note's live color is compared with the final grade.
// usage: jsc tests/gr-live-test.js -- web/music.js web/grade.js web/gr-why.js web/gr-live.js gr-live-test
const [MUSIC, GRADE, WHY, LIVE, LABEL] = arguments;
var window = this; var document = { addEventListener(){}, getElementById(){ return null; } };
load(MUSIC); load(GRADE); load(WHY); load(LIVE);
print('==== ' + LABEL);
let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; print('FAIL: ' + msg); } else print('ok   ' + msg); };

const DIR = 'tests/fixtures/takes/', M = JSON.parse(readFile(DIR + 'takes.json'));
const OPTS = { band: false, flute: false, rests: [], writtenKey: false };
let shown = 0, same = 0, changed = 0;
for (const t of M.takes) {
  const L = JSON.parse(readFile(DIR + t.file));
  const fin = grAnalyze(L.frames, L.exp, L.q, L.T0, L.end, L.gradePitch, L.lat, null, M.strictness, OPTS).notes.map(grNoteMark);
  const first = [], last = [], st = {};
  for (let now = L.T0; now <= L.end + 1e-6; now += 0.1) {
    if (!grLiveStep(st, L.frames.filter(f => f.t <= now), L.exp, L.q, L.T0, now, L.gradePitch, L.lat, null, OPTS, M.strictness)) continue;
    st.marks.forEach((m, i) => { if (m == null) return; if (first[i] == null) first[i] = m; last[i] = m; });
  }
  // the last note can finish after the take ends when the singer is far behind: the final report colors it
  ok(first.filter(Boolean).length >= L.exp.length - 1, `${t.file}: every note (but perhaps the last) got a live color (${first.filter(Boolean).length}/${L.exp.length})`);
  const agree = first.filter((m, i) => m === fin[i]).length;
  shown += first.filter(Boolean).length; same += agree; changed += last.filter((m, i) => m !== first[i]).length;
  print(`     live ${first.join(' ')}\n     end  ${fin.join(' ')}`);
  if (/perfect/.test(t.file)) ok(first.every(m => m === 'ok'), `${t.file}: a clean take is all green live`);
}
print(`     first live color = final mark on ${same} of ${shown} notes; ${changed} changed color during the take`);
ok(same / shown >= 0.9, 'live colors match the final grade on at least 90% of notes');

// Taps: exact, so a steady tapper (a little late every time) is all green as each note passes
{
  const exp = [0, 1, 2, 3, 4, 6].map((t, i) => ({ t, len: t === 4 ? 2 : 1, midi: null, bar: 1 + (t >= 4), idx: i + 1 })), q = 0.75, T0 = 10;
  const taps = exp.map(e => T0 + e.t * q + 0.12);
  const st = {}, now = T0 + 3 * q + 0.9;
  grLiveStep(st, [], exp, q, T0, now, false, 0.1, taps.filter(x => x <= now), OPTS);
  ok(st.marks && st.marks.length >= 3 && st.marks.every(m => m === 'ok'), `taps: checked notes are green (${st.marks && st.marks.join(' ')})`);
  ok(grLiveDone(exp, q, T0, T0 + 0.1, 0.1) === 0, 'nothing is checked before the first note has sounded');
}
if (fails) throw new Error(`gr-live-test: ${fails} failure(s)`);
print('gr-live-test: all passed');
