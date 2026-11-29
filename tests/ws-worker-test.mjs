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

// Every question set the page offers is accepted, and unknown fields are dropped.
for (const gen of Object.keys(WS.GENS)) {
  const r = cleanSheet({ blocks: [{ id: 'g', type: 'gen', gen, opts: { count: 5, junk: 1 }, evil: '<script>' }] });
  ok(!r.error, `question set ${gen} accepted (${r.error || ''})`);
  if (!r.error) { ok(!('evil' in r.sheet.blocks[0]) && !('junk' in r.sheet.blocks[0].opts), `${gen}: unknown fields dropped`); ok(r.questionCount > 0, `${gen}: makes questions`); }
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
