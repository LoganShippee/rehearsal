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

// ---- What a student sees after a try, and when a worksheet closes (worksheets-rules.js).
{
  const { feedbackFor, closedReason, keptScore, keptTry, isLate, itemAnalysis } = await import('../tools/hw-worker/src/worksheets-rules.js');
  const T = 1e12, DAY = 864e5, base = { per_student: 1, due_at: null, max_attempts: 2, show_answers: 'last_try', late_policy: 'accept' };
  const fb = (o, remaining, now = T) => feedbackFor({ ...base, ...o }, remaining, now);
  ok(!fb({}, 1).marks && !fb({}, 1).key, 'last_try: nothing shown while tries are left');
  ok(fb({}, 0).marks && fb({}, 0).key, 'last_try: everything after the last try');
  ok(fb({ show_answers: 'marks', max_attempts: null }, null).marks && !fb({ show_answers: 'marks', max_attempts: null }, null).key, 'unlimited tries with marks: right/wrong but no answers');
  ok(fb({ show_answers: 'after_try' }, 1).key, 'after_try shows answers every time');
  ok(!fb({ show_answers: 'never' }, 0).marks, 'never shows nothing');
  // Same questions for everyone with a due date: one student's last try must not hand out the key early.
  ok(!fb({ per_student: 0, due_at: T + DAY, max_attempts: 1 }, 0).key, 'shared questions: no answers before the due date');
  ok(fb({ per_student: 0, due_at: T - DAY, max_attempts: 1 }, 0).key, 'shared questions: answers once it is due');
  ok(fb({ show_answers: 'due', due_at: T + DAY }, 0).key === false && fb({ show_answers: 'due', due_at: T - DAY }, 1).key, 'due: answers only after the due date');

  const row = o => ({ ...base, ...o });
  ok(closedReason(row({}), 2, T, 50).includes('tries'), 'closed when tries run out');
  ok(closedReason(row({}), 1, T, 50) === '', 'open with a try left');
  ok(closedReason(row({ late_policy: 'lock', due_at: T - 1 }), 0, T, 50).includes('due'), 'locked after the due date');
  ok(closedReason(row({ late_policy: 'accept', due_at: T - 1 }), 0, T, 50) === '', 'late work taken when allowed');
  ok(closedReason(row({ max_attempts: null }), 49, T, 50) === '' && closedReason(row({ max_attempts: null }), 50, T, 50) !== '', 'unlimited tries still have a ceiling');
  ok(closedReason(row({ per_student: 0, due_at: T - 1, max_attempts: 3 }), 1, T, 50).includes('answers'), 'closed once answers are showing');
  ok(closedReason(row({ show_answers: 'after_try', max_attempts: 3 }), 1, T, 50) === '', 'after_try keeps it open for more tries');
  // Own questions, past due, late work taken, tries left: keep going, no answers yet (as before these settings).
  ok(!fb({ due_at: T - DAY, max_attempts: 3 }, 2).key && closedReason(row({ due_at: T - DAY, max_attempts: 3 }), 1, T, 50) === '', 'own questions past due with late work taken stay open');
  ok(fb({ due_at: T - DAY, max_attempts: 3, late_policy: 'lock' }, 2).key, 'own questions past due and locked: answers show');
  // Same questions, answers out at the due date: a student who hasn't started can't turn it in and copy them.
  ok(closedReason(row({ per_student: 0, due_at: T - 1, max_attempts: 3 }), 0, T, 50).includes('answers'), 'shared questions: closed to a new student once answers are out');
  ok(closedReason(row({ per_student: 0, due_at: T + DAY, max_attempts: 3 }), 0, T, 50) === '', 'shared questions: open before the due date');

  const tries = [{ score_pct: 60, answers_json: '1' }, { score_pct: 90, answers_json: '2' }, { score_pct: 75, answers_json: '3' }];
  ok(keptScore(tries, 'best') === 90 && keptScore(tries, 'last') === 75 && keptScore(tries, 'avg') === 75, 'score that counts: best, last, average');
  ok(keptScore([], 'best') === null, 'no tries, no score');
  ok(keptTry(tries, 'best').answers_json === '2' && keptTry(tries, 'last').answers_json === '3', 'try that counts');
  ok(isLate({ due_at: T }, T + 1) && !isLate({ due_at: T }, T) && !isLate({ due_at: null }, T), 'late only after a due date');

  // Item analysis: per part, and per question with the most common wrong answer when questions are shared.
  const sheet = { blocks: [{ id: 'q1', type: 'choice', prompt: 'Which?', options: ['A', 'B', 'C'], answer: 1 }, { id: 'q2', type: 'text', prompt: 'Name it', answer: 'forte', accept: [] }] };
  const qs = sheet.blocks;
  const ia = itemAnalysis(sheet, [{ questions: qs, answers: { q1: 1, q2: 'forte' } }, { questions: qs, answers: { q1: 2, q2: 'piano' } }, { questions: qs, answers: { q1: 2 } }], true);
  const p1 = ia.parts.find(p => p.id === 'q1'), i1 = ia.questions.find(q => q.id === 'q1');
  ok(p1 && p1.right === 1 && p1.total === 3, 'part totals counted');
  ok(i1 && i1.topWrong && i1.topWrong.text === 'C' && i1.topWrong.count === 2, 'most common wrong answer found, got ' + JSON.stringify(i1 && i1.topWrong));
  ok(itemAnalysis(sheet, [{ questions: qs, answers: {} }], false).questions.length === 0, 'own questions each: no per-question table');
}

// ---- The teacher's drafts and folders on their account: checked before they're kept.
{
  const { cleanLibrary } = await import('../tools/hw-worker/src/ws-library.js');
  ok(cleanLibrary(null).error && cleanLibrary({ drafts: 'x' }).error, 'a bad library is refused');
  ok(cleanLibrary({ drafts: Array.from({ length: 61 }, (_, i) => ({ id: 'd' + i })) }).error, 'too many drafts refused');
  const c = cleanLibrary({ drafts: [{ id: 'd1', updated: 1, state: { blocks: [] } }, { id: '' }, 5], folders: [] });
  ok(c.text && JSON.parse(c.text).drafts.length === 1, 'damaged items are left out');
}

// ---- Merging two copies of the library: the newer edit of each item wins, and deletions stick.
{
  await import('../web/ws-library.js');
  const L = globalThis.WS.library, t = 10;   // "now", just after the edits below
  const a = { drafts: [{ id: 'x', updated: 5, state: { blocks: [], title: 'old' } }, { id: 'y', updated: 5, state: { blocks: [] } }], folders: [] };
  const b = { drafts: [{ id: 'x', updated: 9, state: { blocks: [], title: 'new' } }, { id: 'y', updated: 7, deleted: true }], folders: [{ id: 'f', updated: 1, name: 'F', qs: [] }] };
  const m = L.merge(a, b, t);
  ok(m.drafts.find(d => d.id === 'x').state.title === 'new', 'newer edit wins');
  ok(m.drafts.find(d => d.id === 'y').deleted, 'a deletion beats an older copy');
  ok(m.folders.length === 1, 'folders from both sides kept');
  ok(L.merge({ drafts: [{ id: 'z', updated: 1, deleted: true }] }, null, 1 + 31 * 864e5).drafts.length === 0, 'old deletions are cleared out');
  ok(L.merge(b, a, t).drafts.find(d => d.id === 'x').state.title === 'new', 'merge order does not matter');
}

// ---- Starter worksheets: each one is a sheet the server accepts, and builds questions for a student.
{
  await import('../web/ws-lessons.js');
  await import('../web/ws-starters.js');
  const st = globalThis.WS.starters, list = st.list();
  ok(list.length >= 20, 'all starters available, got ' + list.length);
  for (const s of list) {
    const one = st.sheet(s.k), r = cleanSheet(one.sheet);
    ok(!r.error, `starter "${s.k}" accepted by the server${r.error ? ': ' + r.error : ''}`);
    if (r.error) continue;
    const qs = questionsFor({ id: 'w_' + s.k, per_student: 1, sheet_json: JSON.stringify(r.sheet) }, 'stu_a');
    ok(qs.length >= 8 && qs.every(q => q.prompt && q.answer !== undefined), `starter "${s.k}" builds questions (${qs.length})`);
    // Every starter opens with a lesson, kept by the server (examples and labels too) and sent with the first question.
    const sent = one.sheet.blocks.filter(b => b.type === 'lesson'), kept = r.sheet.blocks.filter(b => b.type === 'lesson');
    ok(sent.length >= 1 && kept.length === sent.length, `starter "${s.k}" keeps its lessons`);
    const shape = bs => JSON.stringify(bs.map(b => b.examples.map(x => x.diagram ? [x.diagram] : [x.notation.labels || [], !!x.notation.each])));
    ok(shape(kept) === shape(sent), `starter "${s.k}" keeps its example labels and note-value charts`);
    ok(qs[0].lead && qs[0].lead[0].title === sent[0].title && publicQuestion(qs[0]).lead === qs[0].lead, `starter "${s.k}" lesson rides on question 1 and goes to students`);
    ok(qs.filter(q => q.lead).length === sent.length, `starter "${s.k}" each lesson shows once`);
  }
}

// ---- Lesson diagrams (web/ws-diagrams.js): only a diagram we have, by name, with a short caption
{
  const mk = examples => cleanSheet({ v: 1, gv: 3, blocks: [{ id: 'l1', type: 'lesson', title: 'T', text: 'x', examples }, { id: 'b1', type: 'gen', gen: 'noteNames', points: 1, opts: { count: 3 } }] });
  const a = mk([{ diagram: 'rhythmTree', caption: 'A tree', extra: '<script>' }, { diagram: 'nope' }, { diagram: 'circleOfFifths' }, { diagram: '__proto__' }]);
  const ex = a.sheet && a.sheet.blocks[0].examples;
  ok(ex && ex.length === 2 && ex[0].diagram === 'rhythmTree' && ex[0].caption === 'A tree' && !('extra' in ex[0]) && ex[1].diagram === 'circleOfFifths', 'a lesson keeps known diagrams (name and caption only) and drops unknown names');
  ok(Object.keys(globalThis.WS.DIAGRAMS).every(k => /^<svg[\s\S]*<\/svg>$/.test(globalThis.WS.DIAGRAMS[k].svg()) && !/<script|onload|onclick/i.test(globalThis.WS.DIAGRAMS[k].svg())), 'every diagram is plain SVG with no scripts');
  ok(globalThis.WS.diagramHTML('nope', 'x') === '' && globalThis.WS.diagramHTML('__proto__', 'x') === '', 'an unknown diagram name draws nothing');
  ok(/&lt;b&gt;/.test(globalThis.WS.diagramHTML('keyboard', '<b>')), 'a caption is escaped');
}

// ---- Hints for wrong choices stay on the server until marks are shown; students are never sent them with the questions.
{
  const qs = questionsFor({ id: 'w', per_student: 1, sheet_json: JSON.stringify(cleanSheet({ v: 1, gv: 3, blocks: [{ id: 'b1', type: 'gen', gen: 'cadences', points: 1, opts: { count: 6 } }] }).sheet) }, 's1');
  ok(qs.some(q => q.hints), 'gv 3 cadences have hints on the server');
  ok(qs.every(q => !('hints' in publicQuestion(q))), 'hints are not sent with the questions');
  const q = qs[0], wrong = q.options.findIndex((_, i) => i !== q.answer);
  ok(globalThis.WS.hintsFor(qs, { [q.id]: wrong })[q.id] === q.hints[wrong] && !Object.keys(globalThis.WS.hintsFor(qs, { [q.id]: q.answer })).length, 'only a wrong pick gets its hint');
}

// ---- Generator versions: the server keeps the version a worksheet was made with, so assigned homework never changes.
{
  const blocks = [{ id: 'b1', type: 'gen', gen: 'cadences', points: 1, opts: { count: 8 } }];
  const gvOf = raw => { const r = cleanSheet(raw); return r.error ? r.error : r.sheet.gv; };
  ok(gvOf({ v: 1, gv: 3, blocks }) === 3 && gvOf({ v: 1, gv: 2, blocks }) === 2 && gvOf({ v: 1, blocks }) === undefined, 'gv 3, gv 2 and no gv are each kept as they were saved');
  const qs = v => questionsFor({ id: 'w', per_student: 1, sheet_json: JSON.stringify(cleanSheet(v).sheet) }, 's1').map(q => q.options[q.answer]);
  ok(JSON.stringify(qs({ v: 1, gv: 3, blocks })) !== JSON.stringify(qs({ v: 1, gv: 2, blocks })), 'a gv 3 worksheet draws its own questions');
  ok(JSON.stringify(qs({ v: 1, gv: 2, blocks })) === JSON.stringify(qs({ v: 1, gv: 2, blocks })), 'a gv 2 worksheet draws the same questions every time');
}

// ---- Lessons: not questions. Adding one changes no question, id, count or score.
{
  const base = { v: 1, gv: 2, blocks: [{ id: 'b1', type: 'gen', gen: 'noteNames', points: 1, opts: { count: 5 } }] };
  const withLesson = { v: 1, gv: 2, blocks: [{ id: 'b9', type: 'lesson', title: 'Lines', text: 'E G B D F', examples: [] }, base.blocks[0]] };
  const a = cleanSheet(base), b = cleanSheet(withLesson);
  ok(!a.error && !b.error && a.questionCount === b.questionCount, 'a lesson adds no questions');
  const row = s => ({ id: 'w1', per_student: 1, sheet_json: JSON.stringify(s.sheet) });
  const qa = questionsFor(row(a), 's1'), qb = questionsFor(row(b), 's1');
  ok(JSON.stringify(qa.map(q => [q.id, q.prompt, q.answer])) === JSON.stringify(qb.map(q => [q.id, q.prompt, q.answer])), 'same questions with or without a lesson');
  const ans = Object.fromEntries(qa.map(q => [q.id, q.answer]));
  ok(globalThis.WS.gradeSheet(qb, ans).possible === globalThis.WS.gradeSheet(qa, ans).possible, 'a lesson is not scored');
  ok(cleanSheet({ v: 1, gv: 2, blocks: [{ id: 'b1', type: 'lesson', title: '', text: '  ' }, base.blocks[0]] }).error, 'an empty lesson is refused');
  const lessonOnly = cleanSheet({ v: 1, gv: 2, blocks: [{ id: 'b1', type: 'lesson', title: 'Only words' }] });
  ok(!lessonOnly.error && lessonOnly.questionCount === 0 && globalThis.WS.trailingLessons(lessonOnly.sheet).length === 1, 'a lesson-only handout is allowed');
  const big = cleanSheet({ v: 1, gv: 2, blocks: [{ id: 'b9', type: 'lesson', title: 'x'.repeat(500), text: 'y'.repeat(5000), examples: [1, 2, 3, 4, 5].map(() => ({ notation: { clef: 'treble', notes: [[{ l: 'C', acc: 0, oct: 4 }]], labels: ['a very long label here'] }, caption: '<b>hi</b>' })) }, base.blocks[0]] });
  const L = big.sheet && big.sheet.blocks[0];
  ok(L && L.title.length <= 100 && L.text.length <= 1500 && L.examples.length === 3 && L.examples[0].notation.labels[0].length <= 12, 'lesson sizes are capped');
  // A bad note dropped from the middle takes its label with it, so the rest stay under the right notes.
  const C = l => [{ l, acc: 0, oct: 4 }];
  const lab = cleanSheet({ v: 1, gv: 2, blocks: [{ id: 'b9', type: 'lesson', title: 'x', examples: [{ notation: { clef: 'treble', notes: [C('C'), [{ l: 'Z' }], C('E')], labels: ['C', 'bad', 'E'] } }] }, base.blocks[0]] });
  ok(JSON.stringify(lab.sheet && lab.sheet.blocks[0].examples[0].notation.labels) === '["C","E"]', 'labels follow the notes that were kept');
  // Results and the CSV don't list a lesson as a part.
  const { partLabels } = await import('../tools/hw-worker/src/worksheets-rules.js');
  const pl = partLabels(lab.sheet);
  ok(!('b9' in pl) && Object.keys(pl).length === 1 && /^Part 2: /.test(Object.values(pl)[0]), 'a lesson is not a part in results');
}

print(`ws-worker-test: ${pass} passed, ${fail} failed`);
if (fail) throw new Error('ws-worker-test failed');
