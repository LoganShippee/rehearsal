// Score Practice by verse: which verses a song has, what plays for each choice, and which words stay dark.
// usage: jsc tests/score-verses-test.js -- web/score.js web/score-verses.js score-verses-test
const [SCORE, VERSES, LABEL] = arguments;
var window = this;
var document = { addEventListener() {}, getElementById() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; } };
var setTimeout = () => 0;
var setInterval = () => 0;
load('web/score-parser.js');
load(SCORE);
load(VERSES);
print('==== ' + LABEL);

let passed = 0, failed = 0;
const is = (name, got, want) => {
  if (String(got) === String(want)) passed++;
  else { failed++; print(`FAIL: ${name}: got "${got}", want "${want}"`); }
};

// Each bar is its verses ('12'), then any signs: '|:' starts a repeat, ':|' ends one, '[1' is an ending.
const song = text => {
  const words = [], measures = text.split(' ').map((bar, mi) => {
    const verses = /\d+/.exec(bar.replace(/\[\d/, ''))?.[0];
    if (verses) words[mi] = Object.fromEntries([...verses].map(v => [v, 4]));
    const ending = /\[(\d)/.exec(bar)?.[1];
    return { repFwd: bar.includes('|:'), repBack: bar.includes(':|') ? 2 : 0, ending: ending ? [+ending] : null };
  });
  return { measures, words: { '0:1': words } };
};
const plays = (text, choice) => {
  const { measures, words } = song(text);
  return spVerseOrder(measures, words, spFindVerses(words), choice).order.map(b => `${b.w + 1}v${b.verse}`).join(' ');
};
const verses = text => spFindVerses(song(text).words);

is('Verse labels are read however they are written', ['2', 'part1verse6', 'part1verse0', null].map(spVerseNumber), '2,6,0,1');
is('Stacked verses are found', verses('123 123 1'), '1,2,3');
is('One verse gives no choice', verses('1 1 1'), '');
is('A short echo is not a verse', spFindVerses({ '0:1': [{ 1: 40, 2: 5 }] }), '');

is('A hymn plays once for one verse', plays('12 12 1', 2), '1v2 2v2 3v2');
is('All plays the hymn once per verse', plays('12 1', 'all'), '1v1 2v1 1v2 2v2');
is('Repeat signs bring in the next verse', plays('12 12:| 1', 'all'), '1v1 2v1 1v2 2v2 3v1');
is('One verse of a repeated song plays that time only', plays('|: 12 12:| 1', 2), '1v2 2v2 3v2 4v2');
is('Each verse takes its own ending', plays('12 12[1:| 12[2 1', 1) + ' / ' + plays('12 12[1:| 12[2 1', 2), '1v1 2v1 4v1 / 1v2 3v2 4v2');
is('Three verses over one repeat sign go through three times', plays('123 123:|', 'all'), '1v1 2v1 1v2 2v2 1v3 2v3');
is('A verse past the printed endings takes the last one', plays('123 123[1:| 123[2', 3), '1v3 3v3');
is('An intro plays once and a repeated chorus still repeats', plays('- |:12:| |:1:|', 2), '1v2 2v2 3v2 3v2');
is('A repeated chorus alone does not count as the verses repeating', plays('12 12 |:1:|', 'all'), '1v1 2v1 3v1 3v1 1v2 2v2 3v2 3v2');

const shared = (text, verse) => [...spSharedBars(song(text).words['0:1'], verse)].map(mi => mi + 1);
is('The chorus is for every verse', shared('12 12 1 1', 2), '3,4');
is('A chorus between verses too', shared('12 1 - 1 12', 2), '2,4');
is('One bar where this verse holds a note is not a chorus', shared('12 1 12', 2), '');
is('Verse 1 has nothing to share', shared('12 1 1', 1), '');

print(`${LABEL}: ${passed} passed, ${failed} failed`);
if (failed > 0) quit(1);
