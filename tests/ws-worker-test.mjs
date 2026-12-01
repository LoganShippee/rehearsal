// Theory worksheets on the homework server: what a teacher sends is cleaned, each student always gets the
// same questions, students never see answers before turning in, and the server's grade matches the page's.
// The worker's crypto helpers build a TextEncoder when loaded; JavaScriptCore has none, and nothing here
// encodes text, so a stand-in is enough. It must exist before the imports below run.
globalThis.TextEncoder ||= class { encode(s = '') { return new Uint8Array([...String(s)].map(c => c.charCodeAt(0) & 255)); } };
globalThis.TextDecoder ||= class { decode(b) { return String.fromCharCode(...(b || [])); } };
const { cleanSheet, questionsFor, publicQuestion, seedFor } = await import('../tools/hw-worker/src/worksheets.js');
const { WS } = await import('../tools/hw-worker/src/worksheets-core.js');

let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; print('FAIL: ' + msg); } };

// Bad input is refused in plain words.
ok(cleanSheet(null).error, 'no sheet refused');
ok(cleanSheet({ blocks: [] }).error, 'empty sheet refused');
ok(cleanSheet({ blocks: [{ id: 'a', type: 'gen', gen: 'nope' }] }).error, 'unknown question set refused');
ok(cleanSheet({ blocks: [{ id: 'a', type: 'choice', prompt: 'Q', options: ['x'], answer: 0 }] }).error, 'one-choice question refused');
ok(cleanSheet({ blocks: [{ id: 'a', type: 'choice', prompt: 'Q', options: ['x', 'y'], answer: 5 }] }).error, 'missing right answer refused');
ok(cleanSheet({ blocks: [{ id: 'a', type: 'text', prompt: 'Q', answer: 'x' }, { id: 'a', type: 'text', prompt: 'Q', answer: 'y' }] }).error, 'repeated id refused');

// Big symbols from the symbol bank: only font symbol characters, at most 8, and students get them.
{
  const r = cleanSheet({ blocks: [{ id: 's', type: 'text', prompt: 'Name ', answer: 'forte', symbols: '<b>x' + ''.repeat(10) }] });
  const b = r.sheet && r.sheet.blocks[0];
  ok(b && b.symbols === '' + ''.repeat(6), 'symbols filtered to 8 symbol characters');
  ok(b && b.prompt === 'Name ', 'a symbol inside the question words is kept');
  ok(b && publicQuestion(b).symbols === b.symbols, 'students are sent the symbols');
  ok(!cleanSheet({ blocks: [{ id: 's', type: 'text', prompt: 'Q', answer: 'x', symbols: 42 }] }).sheet.blocks[0].symbols, 'non-text symbols dropped');
  // A stacked time signature (12/8 here) is several characters but counts as one symbol.
  const twelve8 = '', q = '';
  const ts = cleanSheet({ blocks: [{ id: 's', type: 'text', prompt: 'Q', answer: 'x', symbols: q.repeat(7) + twelve8 + q }] }).sheet.blocks[0];
  ok(ts.symbols === q.repeat(7) + twelve8, 'a time signature counts as one symbol and is kept whole');
}

// Music from the click-to-place staff keeps its note lengths and time signature; bad lengths become whole notes.
{
  const n = (l, oct) => ({ l, acc: 0, oct });
  const r = cleanSheet({ blocks: [{ id: 'm', type: 'text', prompt: 'Q', answer: 'x', notation: { clef: 'bass', time: '3/4', notes: [[n('C', 3)], [], [n('D', 3)], [n('E', 3)]], durs: ['qd', 'h', '8r', '<b>'] } }] });
  const nt = r.sheet && r.sheet.blocks[0].notation;
  ok(nt && nt.time === '3/4' && nt.notes.length === 3, 'notation time and notes kept');
  ok(nt && nt.durs.join() === 'qd,8r,w', 'note lengths stay paired with their notes: ' + (nt && nt.durs));
  const big = cleanSheet({ blocks: [{ id: 'm', type: 'text', prompt: 'Q', answer: 'x', notation: { time: '7/9', notes: Array.from({ length: 40 }, () => [n('C', 4)]) } }] }).sheet.blocks[0].notation;
  ok(big.notes.length === 32 && !big.time && !big.durs, 'at most 32 notes, odd time signatures dropped');
}

// Every question set the page offers is accepted, and unknown fields are dropped.
for (const gen of Object.keys(WS.GENS)) {
  const r = cleanSheet({ blocks: [{ id: 'g', type: 'gen', gen, opts: { count: 5, junk: 1 }, evil: '<script>' }] });
  ok(!r.error, `question set ${gen} accepted (${r.error || ''})`);
  if (!r.error) { ok(!('evil' in r.sheet.blocks[0]) && !('junk' in r.sheet.blocks[0].opts), `${gen}: unknown fields dropped`); ok(r.questionCount > 0, `${gen}: makes questions`); }
}

// Every tick-box list the builder's Customize panel offers survives the server, so teachers get what they picked.
for (const gen of Object.keys(WS.GENS)) {
  for (const f of WS.GEN_FIELDS[gen].filter(f => f.multi)) {
    const pick = f.multi.slice(0, Math.max(1, f.multi.length - 1)).map(c => c[0]), opts = { count: 4 };
    WS.fieldSet(f, opts, true, pick[0]);
    f.multi.forEach(c => { if (!pick.includes(c[0])) WS.fieldSet(f, opts, false, c[0]); });
    const r = cleanSheet({ blocks: [{ id: 'g', type: 'gen', gen, opts }] });
    const kept = r.sheet && r.sheet.blocks[0].opts[f.k];
    ok(kept && kept.join() === pick.join(), `${gen}.${f.k}: server keeps ${pick} (got ${kept})`);
  }
}
{
  const f = WS.GEN_FIELDS.intervals.find(f => f.k === 'kinds'), o = {};
  ok(WS.fieldSet(f, o, false, 'build') && o.kinds.join() === 'identify', 'unticking one kind leaves the other');
  ok(!WS.fieldSet(f, o, false, 'identify') && o.kinds.join() === 'identify', 'the last ticked box stays ticked');
}

// Same student, same questions; different students get their own; answers never leak before turning in.
const gen = Object.keys(WS.GENS)[0];
const { json } = cleanSheet({ blocks: [{ id: 'g', type: 'gen', gen, opts: { count: 8 } }] });
const row = { id: 'wsa_1', sheet_json: json, per_student: 1 };
const a1 = questionsFor(row, 'stu_a'), a2 = questionsFor(row, 'stu_a'), b = questionsFor(row, 'stu_b');
ok(JSON.stringify(a1) === JSON.stringify(a2), 'same student gets the same questions');
ok(seedFor(row, 'stu_a') !== seedFor(row, 'stu_b'), 'students have their own seeds');
ok(seedFor({ ...row, per_student: 0 }, 'stu_a') === seedFor({ ...row, per_student: 0 }, 'stu_b'), 'shared sheet uses one seed');
for (const q of a1) {
  const p = publicQuestion(q);
  ok(!('answer' in p) && !('accept' in p) && !('explain' in p), 'public question hides the answer');
}
ok(b.length === a1.length, 'every student gets the same number of questions');

// Right answers score 100, empty answers score 0.
const right = {};
for (const q of a1) right[q.id] = q.answer;
ok(WS.gradeSheet(a1, right).pct === 100, 'answer key scores 100');
ok(WS.gradeSheet(a1, {}).pct === 0, 'no answers scores 0');

print(`ws-worker-test: ${pass} passed, ${fail} failed`);
if (fail) throw new Error('ws-worker-test failed');
