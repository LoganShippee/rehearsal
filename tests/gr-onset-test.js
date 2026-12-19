// gr-onset.js on made-up recordings: metronome clicks taken out of the mic, spoken 16ths found as
// syllables, sung takes left alone, and the headphones tip only when the clicks are loud.
// usage: jsc tests/gr-onset-test.js -- web/music.js web/grade.js web/gr-onset.js gr-onset-test
const [MUSIC, GRADE, ONSET, LABEL] = arguments;
var window = this; var document = { addEventListener(){}, getElementById(){ return null; } };
load(MUSIC); load(GRADE); load(ONSET);
print('==== ' + LABEL);
let fails = 0;
const check = (name, ok, info = '') => { print(`${ok ? 'ok  ' : 'FAIL'} ${name}${info ? '  (' + info + ')' : ''}`); if (!ok) fails++; };

const SR = 16000, q = 0.5, t0 = 0.5, countBeats = 4, T0 = t0 + countBeats * q;
let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
const mk = w => w.map(([t, len, midi = null], i) => ({ t, len, midi, bar: 1, idx: i + 1 }));
// a quarter, two beats of 16ths, a quarter
const SIXTEENTHS = mk([[0, 1], [1, .25], [1.25, .25], [1.5, .25], [1.75, .25], [2, .25], [2.25, .25], [2.5, .25], [2.75, .25], [3, 1]]);
const SUNG = mk([[0, 1, 60], [1, 1, 62], [2, 1, 64], [3, 1, 65]]);

// Builds the raw recording and the live readings (every 29 ms, loudness of the newest 20 ms after
// the same low-pass as the live mic), like grStart does.
// voice: 'speak' (syllables that dip only `dip` of their peak between them) or 'sing' (pitched, steady)
function take(exp, { voice = 'speak', dip = 0.6, vol = 0.3, clickVol = 0.6, metronome = true } = {}) {
  const end = T0 + (exp.at(-1).t + exp.at(-1).len) * q + 0.8, n = Math.ceil((end + 0.3) * SR), x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = 0.0005 * rnd();
  for (const e of exp) {
    const a = T0 + e.t * q + 0.05, b = a + e.len * q, hz = e.midi != null ? 440 * Math.pow(2, (e.midi - 69) / 12) : 180;
    for (let i = Math.round(a * SR); i < Math.round(b * SR) && i < n; i++) {
      const into = i / SR - a;
      // speech: a fast rise, then down to `dip` by the next syllable, which starts with no gap
      const env = voice === 'speak' ? Math.min(1, into / 0.01) * (1 - (1 - dip) * Math.min(1, into / (b - a))) : Math.min(1, into / 0.02);
      x[i] += vol * env * (Math.sin(2 * Math.PI * hz * i / SR) + 0.5 * Math.sin(4 * Math.PI * hz * i / SR));
    }
    // a sung note stops a little before the next one
    if (voice === 'sing') for (let i = Math.round((b - 0.04) * SR); i < Math.round(b * SR) && i < n; i++) x[i] *= 0.02;
  }
  const clicks = [];
  for (let k = 0; k < countBeats; k++) clicks.push([t0 + k * q, k % 4 === 0, 1]);
  if (metronome) for (let k = 0; k * q < exp.at(-1).t + exp.at(-1).len - 1e-6; k++) clicks.push([T0 + k * q, k % 4 === 0, 0.5]);
  // each click reaches the mic 0.115 s after it was scheduled (speaker and mic buffers)
  for (const [t, acc, g] of clicks) {
    const hz = acc ? 3200 : 2500, s0 = Math.round((t + 0.115) * SR);
    for (let j = 0; j < 0.03 * SR && s0 + j < n; j++) x[s0 + j] += clickVol * g * Math.exp(-j / SR / 0.006) * Math.sin(2 * Math.PI * hz * j / SR);
  }
  const y = groLowpass(x, SR), frames = [];
  for (let t = 0.3; t <= end; t += 0.029) {
    const e = Math.round(t * SR), w = Math.round(0.02 * SR);
    let s = 0; for (let i = e - w; i < e; i++) s += y[i] * y[i];
    const rms = Math.sqrt(s / w), pos = (t - T0 - 0.05) / q, on = exp.find(ex => pos >= ex.t && pos < ex.t + ex.len);
    frames.push({ t, rms, f: voice === 'sing' && on && rms > 0.01 ? 440 * Math.pow(2, (on.midi - 69) / 12) : -1 });
  }
  const marks = []; for (let s = 0; s < n; s += 2048) marks.push([s, s / SR]);
  return { rec: { sr: SR, x, marks }, frames, clicks, end };
}
const grade = (tk, exp, pitch, prep) => grAnalyze(prep ? prep.frames : tk.frames, exp, q, T0, tk.end, pitch, 0.05, null, null, prep?.syllables ? { syllables: prep.syllables } : {});
const prepOf = (tk, rhythmOnly) => grOnsetPrep(tk.rec, tk.frames, { clicks: tk.clicks, t0, T0, end: tk.end, q, rhythmOnly });

// 1. Clicks only (the student is silent): no notes heard once the clicks are taken out.
{
  const tk = take(mk([[0, 4]]), { vol: 0 }), p = prepOf(tk, true);
  check('clicks in silence: recording lines up', !!p);
  const loud = fr => Math.max(...fr.filter(f => f.t > T0).map(f => f.rms));
  check('clicks in silence: clicks taken out of the loudness', p && loud(p.frames) < loud(tk.frames) * 0.3, p && `${loud(tk.frames).toFixed(4)} -> ${loud(p.frames).toFixed(4)}`);
  // a spoken quarter-note rhythm with the metronome on: the clicks between the notes are not extras
  const Q = mk([[0, 1], [1, 1], [2, 1], [3, 1]]), tq = take(Q, { vol: 0.05, clickVol: 1 }), r = grade(tq, Q, false, prepOf(tq, true));
  check('spoken quarters with loud clicks: no extras', r.rhythmPct === 100 && r.extra === 0, `${r.rhythmPct}% x${r.extra}`);
}

// 2. Spoken 16ths that run together (only a shallow dip between syllables), metronome on.
for (const dip of [0.6, 0.5]) {
  const tk = take(SIXTEENTHS, { dip }), p = prepOf(tk, true), before = grade(tk, SIXTEENTHS, false), after = grade(tk, SIXTEENTHS, false, p);
  check(`spoken 16ths (dip to ${dip}): every note found`, after.rhythmPct === 100 && after.extra === 0 && before.rhythmPct < 100, `before ${before.rhythmPct}% x${before.extra}, after ${after.rhythmPct}% x${after.extra}`);
}

// 3. Sung, metronome off: the count-in clicks come out, but the grade is exactly the same, with no
//    syllables and the same readings (only their loudness changes).
{
  const tk = take(SUNG, { voice: 'sing', metronome: false }), p = prepOf(tk, false);
  const before = grade(tk, SUNG, true), after = grade(tk, SUNG, true, p);
  check('sung: no syllables, same number of readings', p && p.syllables === null && p.frames.length === tk.frames.length);
  check('sung: same grade', before.rhythmPct === after.rhythmPct && before.pitchPct === after.pitchPct && before.extra === after.extra,
    `rhythm ${before.rhythmPct}/${after.rhythmPct} pitch ${before.pitchPct}/${after.pitchPct}`);
  const tm = take(SUNG, { voice: 'sing' }), pm = prepOf(tm, false), bm = grade(tm, SUNG, true), am = grade(tm, SUNG, true, pm);
  check('sung with the metronome on: same grade', bm.rhythmPct === am.rhythmPct && bm.pitchPct === am.pitchPct && am.extra <= bm.extra,
    `rhythm ${bm.rhythmPct}/${am.rhythmPct} pitch ${bm.pitchPct}/${am.pitchPct} extra ${bm.extra}/${am.extra}`);
}

// 3b. Stopped early: the 10 ms readings end where the take ended, not padded with silence to the end.
{
  const tk = take(SIXTEENTHS), stop = T0 + 1.6, cut = { ...tk, frames: tk.frames.filter(f => f.t <= stop) };
  cut.rec = { ...tk.rec, x: tk.rec.x.slice(0, Math.round(stop * SR)) };
  const p = prepOf(cut, true);
  check('stopped early: no readings after the stop', p && Math.max(...p.frames.map(f => f.t)) <= stop + 0.011);
}

// 4. The headphones tip: loud clicks against a soft voice, yes; soft clicks against a strong voice, no.
{
  const loud = prepOf(take(SIXTEENTHS, { vol: 0.08, clickVol: 1.5 }), true), soft = prepOf(take(SIXTEENTHS, { vol: 0.3, clickVol: 0.1 }), true);
  check('headphones tip when the clicks are loud', loud?.clickBleed === true);
  check('no headphones tip when the clicks are soft', soft?.clickBleed === false);
  const none = prepOf(take(SIXTEENTHS, { metronome: false }), true);
  check('no headphones tip with the metronome off', none?.clickBleed === false);
}

// 5. A recording that doesn't line up with the readings: grade as before.
{
  const tk = take(SIXTEENTHS), bad = { ...tk.rec, x: new Float32Array(tk.rec.x.length).map(() => rnd()) };
  check('unmatched recording is ignored', grOnsetPrep(bad, tk.frames, { clicks: tk.clicks, t0, T0, end: tk.end, q, rhythmOnly: true }) === null);
}

if (fails) throw new Error(`gr-onset-test: ${fails} failed`);
print('gr-onset-test: all passed');
