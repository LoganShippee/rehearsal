'use strict';
// Scan & Fix: noticing that the pages hold more staves than the teacher counted (web/scan-line-check.js).
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/scan-line-check-test.js

let passed = 0, failed = 0;
function check(name, got, want) {
  if (JSON.stringify(got) === JSON.stringify(want)) passed++;
  else { failed++; print(`FAIL: ${name} — got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`); }
}

print('==== scan-line-check-test');
load('tests/load-scan-model.js');
for (const f of ['flags', 'preflight', 'lines', 'line-check']) load(`web/scan-${f}.js`);

// One bar per staff: G or F is a line with a note, g an empty one, P a piano.
const page = staves => sfParseMusicXml(`<score-partwise><part-list>${[...staves].map((s, i) =>
  `<score-part id="P${i}"><part-name>${s === 'P' ? 'Piano' : 'Voice'}</part-name></score-part>`).join('')}</part-list>${[...staves].map((s, i) => {
  const clef = (sign, n = '') => `<clef${n}><sign>${sign}</sign><line>${sign === 'G' ? 2 : 4}</line></clef>`;
  const clefs = s === 'P' ? '<staves>2</staves>' + clef('G', ' number="1"') + clef('F', ' number="2"') : clef(s.toUpperCase());
  const note = s === 'g' ? '<rest/>' : '<pitch><step>C</step><octave>4</octave></pitch>';
  return `<part id="P${i}"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time>${clefs}</attributes><note>${note}<duration>4</duration><voice>1</voice></note></measure></part>`;
}).join('')}</score-partwise>`);
const live = (list, hints) => sfLiveLineIssue(list.map((s, i) => ({ page: i + 1, model: page(s) })), { setup: 'choir-piano', ...hints });

check('counts the staves above the piano', sfPageLineCount(page('GGGFP'), true), 4);
check('an empty staff is not counted', sfPageLineCount(page('GGgFP'), true), 3);
check('a piano with no brace is not singers', sfPageLineCount(page('GGGGF'), true), 3);
check('without a piano, treble and bass are singers', sfPageLineCount(page('GF'), false), 2);

check('one staff too many', live(['GGGFP'], { voiceCount: 3 }), { asked: 3, found: 4, page: 1 });
check('names the first page that differs', live(['GGGP', 'GGGFP'], { voiceCount: 3 }), { asked: 3, found: 4, page: 2 });
check('a page with fewer staves is fine', live(['GGP'], { voiceCount: 3 }), null);
check('nothing to say on Auto', live(['GGGFP'], { voiceCount: null }), null);
check('waits for the finished scan when another line was expected', live(['GGGFP'], { voiceCount: 3, otherLines: 'percussion' }), null);

const kept = page('GGGFP'), short = page('GGGP');
const partialPages = [{ page: 1, parts: ['Voice', 'Voice', 'Voice', 'Voice', 'Piano'] }];
check('uses what the scanner reported', sfFinishedLineIssue({ lineCheck: { asked: 3, found: 4, pages: [{ page: 7, found: 4 }] } }, kept), { asked: 3, found: 4, page: 7 });
check('finds staves an older scan left out', sfFinishedLineIssue({ partialPages }, short, p => p + 1), { asked: 3, found: 4, page: 2 });
check('quiet when every staff is there', sfFinishedLineIssue({ partialPages }, kept), null);
check('never asks about a corrected score', sfFinishedLineIssue({ partialPages, correctedMusicxml: '<x/>' }, short), null);

const issue = { asked: 3, found: 4, page: 1 };
const answer = (role, hints = {}) => { const h = sfAnswerLineIssue({ setup: 'choir-piano', voiceCount: 3, ...hints }, issue, role); return [h.voiceCount, h.otherLines]; };
check('the extra staff sings', answer('voice'), [4, 'auto']);
check('the extra staff is percussion', answer('percussion'), [3, 'percussion']);
check('percussion as well as an instrument', answer('percussion', { otherLines: 'instrument' }), [3, 'both']);
check('keeps "both"', answer('instrument', { otherLines: 'both' }), [3, 'both']);
check('question', sfLineIssueText(issue), 'You set 3 staves, page 1 has 4. The extra is:');

print(`scan-line-check-test: ${passed} passed, ${failed} failed`);
if (failed) throw new Error('scan-line-check-test failed');
