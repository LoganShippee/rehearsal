// Chord names printed over the piano are not lyrics (tools/browser-scan/lyric-place.js).
//   jsc -m tests/lyric-chords-test.mjs   (tests/omr-service-test.py checks the Mac scanner with the same lines)
import { withoutChords } from '../tools/browser-scan/lyric-place.js';

let failed = 0;
const cases = JSON.parse(readFile('tests/chord-names.json'));
for (const { line, sung } of cases) {
  const got = withoutChords(line.split(' ').map(text => ({ text }))).map(hit => hit.text).join(' ');
  if (got !== sung) { failed++; print(`FAIL: "${line}" gave "${got}", wanted "${sung}"`); }
}
print(`lyric-chords-test: ${cases.length - failed} passed, ${failed} failed`);
if (failed) quit(1);
