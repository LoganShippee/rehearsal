// Fill in wrong answers (web/ws-suggest.js): the wrong answers it offers must never include the right answer
// (in any of its names), never repeat, and keep capitals where they carry the meaning (M3 / m3).
// usage: jsc tests/ws-suggest-test.js -- web/ws-format.js web/ws-gens.js web/ws-gens-rhythm.js web/ws-gens-pitch.js web/ws-gens-words.js web/ws-render.js web/ws-symbols.js web/ws-suggest.js ws-suggest-test
var globalThis = this;
for (const f of arguments) if (f.endsWith('.js')) load(f);

let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; print('FAIL: ' + msg); } };
const r = WS.rng('suggest-test');
const wrongs = a => { const g = WS.suggest({ options: [a, '', ''], answer: 0 }, r); return g && g.wrongs; };
const low = s => s.trim().toLowerCase();

// Each right answer, and the other names it goes by that must never come back as a "wrong" answer.
const SAME = {
  'pp': ['pianissimo', 'pp (pianissimo)'], 'mf': ['mezzo forte', 'mf (mezzo forte)'], 'pp (pianissimo)': ['pianissimo', 'pp'],
  'D.S. (dal segno)': ['dal segno', 'd.s.'], 'forte': ['f', 'forte (f)'], 'Forte (f)': ['forte', 'f'],
  'Quarter rest': [], 'F#': ['f#'], 'Bb major': [], 'a minor': [], '3/4 time': [], 'Major': [], '12': [], 'do': [],
  'm3': [], 'M3': [], 'IV': [], 'Treble clef': [],
};
for (const [a, names] of Object.entries(SAME)) {
  const w = wrongs(a);
  ok(w && w.length >= 3, `${a}: has at least 3 wrong answers (${JSON.stringify(w)})`);
  if (!w) continue;
  const caseKey = /^(m|M|P)\d$|^(I|IV|V|ii|iii|vi|vii°)$/.test(a) ? x => x.trim() : low;   // m3 and M3 are different answers
  ok(!w.some(x => caseKey(x) === caseKey(a) || names.includes(low(x))), `${a}: never offers the right answer (${JSON.stringify(w)})`);
  ok(new Set(w.map(caseKey)).size === w.length, `${a}: no choice twice (${JSON.stringify(w)})`);
}
// Intervals keep their capitals: m3 is not M3, and P stays P.
ok(wrongs('m3').every(x => /^[mMP]\d$/.test(x)) && wrongs('m3').includes('M3'), 'm3: intervals keep their capitals');
ok(wrongs('IV').includes('V') && !wrongs('IV').includes('iv'), 'IV: Roman numerals keep their capitals');
// Lower-case answers get lower-case choices.
ok(wrongs('forte').every(x => x === x.toLowerCase()), 'forte: choices in lower case like the answer');
// A key typed in lower case still works.
ok(wrongs('a minor').some(x => /^e minor$/i.test(x)), 'a minor: nearby keys');
// Note letter "F" returns nearby note names (not Forte dynamics), while lowercase "f" or dynamics context returns dynamics.
ok(wrongs('F').every(x => /^[A-G][#b]?$/.test(x)) && !wrongs('F').some(x => /piano|forte/i.test(x)), 'F: suggests note names, not dynamics');
ok(wrongs('f').some(x => /piano/i.test(x)), 'f: lowercase dynamic abbreviation suggests dynamics');
{ const dynF = WS.suggest({ prompt: 'What dynamic is loud?', options: ['F', '', ''], answer: 0 }, r); ok(dynF && dynF.wrongs.some(x => /piano/i.test(x)), 'F in dynamics prompt: suggests dynamics'); }
// No right answer yet: it names the symbol under the question.
const ts = '', got = WS.suggest({ options: ['', '', ''], answer: 0, symbols: ts }, r);
ok(got && got.right === '3/4 time' && got.wrongs.length && !got.wrongs.includes('3/4 time'), 'empty answer: names the 3/4 symbol');
ok(WS.suggest({ options: ['', '', ''], answer: 0 }, r).need === 'answer', 'empty answer, no symbol: asks for the answer');
ok(WS.suggest({ options: ['zzz', '', ''], answer: 0 }, r) === null, 'unknown answer: nothing offered');
// A stacked time signature is one symbol, and its box has width.
ok(WS.symParts('a' + ts + 'b').length === 3 && WS.symWidth(ts) > 0, 'time signature is one symbol with a width');

print(`ws-suggest-test: ${pass} passed, ${fail} failed`);
if (fail) throw new Error('ws-suggest-test failed');
