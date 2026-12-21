// Live feedback (web/gr-live.js): the real practice takes in tests/fixtures/takes/ are played back as
// if live, 0.1 s at a time. Live shows no grade any more; the live check only finds the singer's steady
// delay (which lines up the pitch line and the sound wave), so that delay is compared with the final
// grade's. Also checks that only completed measures turn gray (current bar stays black).
// usage: jsc tests/gr-live-test.js -- web/music.js web/grade.js web/gr-why.js web/gr-live.js web/gr-wave.js gr-live-test
const [MUSIC, GRADE, WHY, LIVE, WAVE, LABEL] = arguments;
var window = this; var document = { addEventListener(){}, getElementById(){ return null; } };
load(MUSIC); load(GRADE); load(WHY); load(LIVE); load(WAVE);
print('==== ' + LABEL);
let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; print('FAIL: ' + msg); } else print('ok   ' + msg); };

const DIR = 'tests/fixtures/takes/', M = JSON.parse(readFile(DIR + 'takes.json'));
const OPTS = { band: false, flute: false, rests: [], writtenKey: false };
for (const t of M.takes) {
  const L = JSON.parse(readFile(DIR + t.file));
  const fin = grAnalyze(L.frames, L.exp, L.q, L.T0, L.end, L.gradePitch, L.lat, null, M.strictness, OPTS);
  const st = {}; let runs = 0, midOff = null;
  for (let now = L.T0; now <= L.end + 1e-6; now += 0.1) {
    if (!grLiveStep(st, L.frames.filter(f => f.t <= now), L.exp, L.q, L.T0, now, L.gradePitch, L.lat, null, OPTS, M.strictness)) continue;
    runs++;
    if (midOff == null && st.k >= L.exp.length / 2) midOff = st.off;
  }
  ok(runs > 0 && st.marks === undefined, `${t.file}: the live check ran (${runs}x) and keeps no colors`);
  // the delay lines the wave up close to where the final grade puts it: within 70 ms halfway through
  // (about a tenth of a beat here), and within 15 ms by the end
  ok(midOff != null && Math.abs(midOff - fin.offsetSec) <= 0.07, `${t.file}: live delay halfway ${Math.round((midOff ?? NaN) * 1000)} ms vs final ${Math.round(fin.offsetSec * 1000)} ms`);
  ok(Math.abs(st.off - fin.offsetSec) <= 0.015, `${t.file}: live delay at the end ${Math.round(st.off * 1000)} ms`);
}

// Completed measures: the current bar stays black and only finished measures turn gray at the barline
{
  const exp = [0, 1, 2, 3, 4, 6].map((t, i) => ({ t, len: t === 4 ? 2 : 1, midi: null, bar: 1 + (t >= 4), idx: i + 1 })), q = 0.75, T0 = 10;
  const measures = [{ t0: 0, t1: 4 }, { t0: 4, t1: 8 }];
  ok(grLiveBarCut(measures, q, T0, T0 - 0.5) === -Infinity, 'nothing gray during the count-in');
  ok(grLiveBarCut(measures, q, T0, T0) === -Infinity, 'bar 1 stays black on beat 1');
  ok(grLiveBarCut(measures, q, T0, T0 + 3.99 * q) === -Infinity, 'bar 1 stays black right before the barline');
  ok(grLiveBarCut(measures, q, T0, T0 + 4 * q) === 4, 'bar 1 grays out on the downbeat of bar 2');
  ok(grLiveBarCut(measures, q, T0, T0 + 6.5 * q) === 4, 'inside bar 2: only bar 1 is gray');
  ok(grLiveBarCut([{ t0: 0, t1: 3 }, { t0: 3, t1: 6 }], q, T0, T0 + 3 * q) === 3, '3/4 bar 1 grays out at beat 4');
  ok(grLiveBarCut(measures, q, T0, T0 + 99) === 8, 'after the end: every measure is gray');
  ok(grLiveBarCut([], q, T0, T0 + 4 * q) === -Infinity && grLiveBarCut(null, q, T0, T0 + 4 * q) === -Infinity, 'empty or missing measures keep everything black');
  ok(grLiveDone(exp, q, T0, T0 + 0.1, 0.1) === 0, 'nothing is checked before the first note has sounded');
}
// The sound wave (gr-wave.js): quiet is flat, the loudest is full height, and a gap breaks the outline
{
  ok(grWaveLevel(0.001, 0.002, 0.05) === 0 && grWaveLevel(0.08, 0.002, 0.05) === 1, 'wave: room noise is flat, loud is full height');
  ok(grWaveLevel(0.0068, 0.002, 0.05) > 0.25, 'wave: soft sound still shows (square root)');
  const d = grWavePath([{ x: 0, a: 1 }, { x: 5, a: 0.5 }, { x: 40, a: 1 }, { x: 45, a: 1 }], 100, 8);
  ok((d.match(/M/g) || []).length === 2 && d.startsWith('M0.0 92.0L5.0 96.0'), `wave: a gap splits it into two shapes (${d.slice(0, 40)}…)`);
  ok(grWavePath([{ x: 3, a: 1 }], 100, 8) === '', 'wave: a single reading draws nothing');
  const fr = Array.from({ length: 100 }, (_, i) => ({ t: i, rms: i === 50 ? 9 : i / 100 }));
  ok(Math.abs(grWavePeak(fr, 0, 99) - 0.98) < 0.011, 'wave: one loud knock does not set the scale');
}
if (fails) throw new Error(`gr-live-test: ${fails} failure(s)`);
print('gr-live-test: all passed');
