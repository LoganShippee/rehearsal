const window = {};
load('web/hw-insights.js');
load('web/hw-insights-view.js');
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
for (const [count, level] of [[1, 'Individual difficulty'], [2, 'Worth watching'], [4, 'Rehearsal focus'], [6, 'High priority']]) {
  const result = analyze(tries.map((item, index) => index < count ? take(item.studentId, 'pitch') : item));
  check(result.findings.length === 1 && result.findings[0].level === level, level);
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
check(data.findings[1].total === 4 && data.findings[1].level === 'Rehearsal focus', 'Class denominator');
const summary = report(data, String).split('</ol>')[0];
check(summary.includes('Alto') && !summary.includes('Whole class'), 'Show each priority measure once');
check(JSON.stringify(group) === original, 'No grade changes');
check(report(data, String).includes('Needs review'), 'Review reasons shown');
check(!analyze(group.slice(0, 4)).findings.length, 'Too few students');
const tap = take('8', 'missed');
Object.assign(tap.resultsJson, { inputMode: 'tap', rmsPeak: 0, heard: 0 });
check(analyze([tap]).used === 1, 'Tapping needs no microphone');
check(report(analyze([]), String).includes('No students'), 'No submissions');
check(!shade(null) && !shade({ total: 2, affected: 2 }), 'Shading needs three tries');
check(!shade({ total: 10, affected: 1 }) && shade({ total: 10, affected: 2 }) === 'watch', 'Watch shading from 20%');
check(shade({ total: 10, affected: 6 }) === 'high', 'High shading from 60%');
print('Homework Insights passed');
