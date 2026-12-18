const window = {};
load('web/hw-insights.js');
load('web/hw-insights-view.js');
load('web/hw-insights-progress.js');
const { analyze, report, shade } = window.HWT_INSIGHTS;
function check(value, message) {
  if (!value) throw new Error(message);
}
function take(studentId, status, part = '') {
  return {
    studentId, studentPart: part, submittedAt: 100, attemptNum: 1,
    resultsJson: { inputMode: 'mic_pitch_rhythm', rmsPeak: 0.2, notes: [
      { bar: 12, status, errMs: 220 }, { bar: 12, status }, { bar: 13, status: 'ok' },
    ] },
  };
}

const tries = Array.from({ length: 10 }, (_, index) => take(String(index), 'ok'));
for (const count of [1, 2, 4, 6]) {
  const result = analyze(tries.map((item, index) => index < count ? take(item.studentId, 'pitch') : item));
  check(result.findings.length === 1 && result.findings[0].ratio === count / 10, 'Measure ratio ' + count);
  check(result.findings[0].count === count, 'One vote per student per measure');
  check(result.strengths.length === 1 && result.strengths[0].bar === 13, 'Accurate measure');
}
const legacy = tries.slice(0, 3).map(item => take(item.studentId, 'ok'));
for (const item of legacy) Object.assign(item.resultsJson.notes[0], { status: 'wrong', pitch: 'wrong' });
const legacyReport = analyze(legacy);
check(legacyReport.findings.length === 1 && legacyReport.findings[0].kind === 'pitch', 'One finding for a legacy pitch error');
const quiet = take('1', 'ok');
quiet.resultsJson.rmsPeak = 0.001;
quiet.submittedAt = 300;
const group = [
  quiet, { ...take('1', 'timing', 'Alto'), submittedAt: 200 }, take('1', 'ok'),
  take('2', 'timing', 'Alto'), take('3', 'ok', 'Alto'), take('4', 'ok', 'Tenor'),
  { ...take('5', 'missed'), studentIsTest: true },
  { ...take('6', 'missed'), integrityFlags: ['duration_too_short'] },
  { studentId: '7', resultsJson: null },
];
const original = JSON.stringify(group);
const data = analyze(group);
check(data.used === 4 && data.submitted === 6 && data.review.size === 3, 'Warnings, legacy data and test accounts');
check(data.findings[0].part === 'Alto' && data.findings[0].kind === 'late' && data.findings[0].count === 2, 'Latest reliable entrance');
check(data.findings[1].total === 4 && data.findings[1].ratio === 0.5, 'Class denominator');
check(!data.patterns.length && report(data, String).includes('enough students'), 'Two students is not a pattern');

// Patterns: 4 bars of 4 notes; edits mark [bar, idx, changes] on one student's try.
function piece(studentId, part, edits = []) {
  const notes = [];
  for (let bar = 1; bar <= 4; bar++) for (let idx = 0; idx < 4; idx++) {
    notes.push({ bar, idx, status: 'ok', pitch: 'ok', cents: 0, errMs: 0 });
  }
  for (const [bar, idx, change] of edits) Object.assign(notes.find(n => n.bar === bar && n.idx === idx), change);
  return { studentId, studentPart: part, submittedAt: 100, attemptNum: 1,
    resultsJson: { inputMode: 'mic_pitch_rhythm', rmsPeak: 0.2, notes } };
}
const sections = ['Flute', 'Clarinet', 'Trumpet', 'Trombone'];
const band = (edit = () => []) => Array.from({ length: 14 }, (_, i) =>
  piece(String(i), sections[i % 4], edit(i)));
const slips = analyze(band(i => [[1 + i % 4, i % 3, { status: 'pitch', pitch: 'wrong', cents: 100 }]]));
check(!slips.patterns.length, 'Scattered single slips are not patterns');
const flat = { status: 'pitch', pitch: 'wrong', cents: -100 };
const keySig = analyze(band(i => i < 5 ? [[3, 1, flat]] : []));
check(keySig.patterns.length === 1 && !keySig.patterns[0].part && keySig.patterns[0].way === 'low', 'Same note a half step low');
check(report(keySig, String).includes('5 of 14 played the same note a half step low'), 'Half step wording');
const passage = analyze(band(i => i < 5 ? [[3, 1, flat], [4, 0, flat]] : []));
check(passage.patterns.length === 1 && report(passage, String).includes('Measures 3–4'), 'Neighbouring measures join');
// 3 of 10 is a class pattern too, but every one of them is a clarinet, so it's named once, as Clarinet.
const clarinets = analyze(band(i => i % 4 === 1 ? [[2, 2, { status: 'timing', errMs: -150 }]] : []).slice(0, 10));
check(clarinets.patterns.length === 1 && clarinets.patterns[0].part === 'Clarinet' &&
  report(clarinets, String).includes('came in early'), 'Section pattern named once');
const rush = { status: 'timing', errMs: -120 };
const rushing = analyze(band(i => i < 7 ? [[1, 1, rush], [2, 2, rush], [3, 3, rush], [4, 1, rush]] : []));
check(rushing.patterns.some(p => p.habit && p.kind === 'rush' && !p.part), 'Rushing habit');
check(report(rushing, String).includes('Whole class · Whole piece'), 'Habit shown for the whole piece');
check(analyze(band()).going.some(g => !g.part && g.percent === 100), 'Going well by section');
check(JSON.stringify(group) === original, 'No grade changes');
check(report(data, String).includes('Needs review'), 'Review reasons shown');
check(!analyze(group.slice(0, 4)).findings.length, 'Too few students');
const tap = take('8', 'missed');
Object.assign(tap.resultsJson, { inputMode: 'tap', rmsPeak: 0, heard: 0 });
check(analyze([tap]).used === 1, 'Tapping needs no microphone');
check(report(analyze([]), String).includes('No students'), 'No submissions');
const compare = window.HWT_INSIGHTS.compare;
const before = analyze(Array.from({ length: 4 }, (_, i) => take(String(i), 'pitch', 'Alto')));
const after = analyze(Array.from({ length: 4 }, (_, i) => take(String(i), 'ok', 'Alto')));
const trend = compare({ scoreDigest: 'abc' }, before, { scoreDigest: 'abc' }, after);
check(trend.sameMusic && trend.rows.some(row => row.part === '' && row.before === 33 && row.after === 100), 'Matched class accuracy trend');
check(trend.rows.some(row => row.part === 'Alto' && row.count === 4), 'Matched section accuracy trend');
check(!compare({ scoreFilename: 'piece.musicxml' }, before, { scoreFilename: 'piece.musicxml' }, after).sameMusic, 'Music identity requires verified digest');
const repeated = analyze([take('0', 'timing', 'Alto'), take('1', 'timing', 'Alto'), take('2', 'ok', 'Tenor')]);
const repeat = compare({ scoreDigest: 'x' }, repeated, { scoreDigest: 'x' }, repeated);
check(repeat.bars.length === 1 && repeat.bars[0].bar === 12 && repeat.bars[0].after === 67, 'Recurring flags count each student once');
check(repeat.rhythms.length === 1 && repeat.rhythms[0].before === 67, 'Repeated late notes');
const changed = compare({}, before, {}, repeated);
check(changed.rows.length === 1 && changed.rows[0].count === 3 && changed.students.length === 3, 'Exclude unmatched students and section changes');
check(!changed.bars.length && !changed.rhythms.length, 'Different music and one-off timing issues');
check(!shade(null) && !shade({ total: 2, affected: 2 }), 'Shading needs three tries');
check(!shade({ total: 10, affected: 1 }) && shade({ total: 10, affected: 2 }) === 'watch', 'Watch shading from 20%');
check(shade({ total: 10, affected: 6 }) === 'high', 'High shading from 60%');
print('Homework Insights passed');
