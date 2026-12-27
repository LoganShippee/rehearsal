// Hairpins, dynamics and words such as "cresc." that Scan & Fix adds to the notes (tools/browser-scan/marks.js).
//   jsc -m tests/scan-marks-test.mjs
import { findHairpins, markWords, placeMarks } from '../tools/browser-scan/marks.js';

let passed = 0, failed = 0;
function check(label, got, want) {
  if (JSON.stringify(got) === JSON.stringify(want)) passed++;
  else { failed++; print(`FAIL [${label}]: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`); }
}

// A white page with a staff at y 200 (80 tall, so 20 between lines), and one line of ink for each [x0, y0, x1, y1].
const W = 1200, H = 600;
const staff = (y, key = 'P1 1', xs = [200, 400, 600, 800, 1000]) =>
  ({ y, x: 600, height: 80, slope: 0, key, all: xs.map(x => ({ x, note: `${key}@${x}` })) });
function page(lines, tilt = 0) {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  for (const [x0, y0, x1, y1, curve = 0] of lines) {
    for (let x = x0; x <= x1; x++) {
      const t = (x - x0) / (x1 - x0), y = Math.round(y0 + (y1 - y0) * t + curve * 4 * t * (1 - t) + tilt * (x - 600));
      for (let d = 0; d < 2; d++) data[4 * ((y + d) * W + x)] = 0;
    }
  }
  return { data, width: W, height: H };
}
const pins = (lines, tilt = 0) => findHairpins(page(lines, tilt), [{ ...staff(200), slope: tilt }]).map(pin => pin.type);
const cresc = [[300, 300, 500, 288], [300, 302, 500, 314]];

check('crescendo', pins(cresc), ['crescendo']);
check('diminuendo', pins([[300, 288, 500, 300], [300, 314, 500, 302]]), ['diminuendo']);
check('a crooked photo', pins(cresc, 0.03), ['crescendo']);
check('one after the other', pins([...cresc, [540, 288, 740, 300], [540, 314, 740, 302]]), ['crescendo', 'diminuendo']);
check('an accent is not a hairpin', pins([[300, 288, 334, 296], [300, 306, 334, 298]]), []);
check('level lines are not a hairpin', pins([[300, 290, 500, 290], [300, 310, 500, 310]]), []);
check('a slur over a line is not a hairpin', pins([[300, 300, 500, 300, -30], [300, 304, 500, 304]]), []);
check('one line alone is not a hairpin', pins([[300, 300, 500, 288]]), []);

const word = (text, x, more = {}) => ({ text, raw: text, x, y: 300, width: 16 * text.length, height: 30, confidence: 95, ...more });
const read = words => markWords(words, 80).map(mark => `${mark.type}:${mark.text}`);
check('dynamics among sung words', read([word('p', 100), word('Lo', 160), word('cus', 230), word('mf', 400), word('lo', 460)]), ['dynamics:p', 'dynamics:mf']);
check('a capital P is a slanted p', read([word('P', 100), word('PP', 300)]), ['dynamics:p', 'dynamics:pp']);
check('an unsure letter is left out', read([word('p', 100, { confidence: 60 }), word('f', 300, { confidence: 80 })]), []);
check('the same mark read twice counts once', read([word('ff', 100), word('ff', 104)]), ['dynamics:ff']);
check('words and what goes with them', read([word('poco', 100), word('rit.', 180), word('cresc.', 700)]), ['words:poco rit.', 'words:cresc.']);
check('"a tempo"', read([word('a', 100), word('tempo', 160)]), ['words:a tempo']);
check('"grow dim" is sung', read([word('lights', 100), word('grow', 220), word('dim.', 320), word('and', 420)]), []);
check('"dim." on its own is a marking', read([word('dim.', 320)]), ['words:dim.']);
check('ordinary words are not markings', read([word('ever', 100), word('people', 200), word('fair', 320), word('me', 400)]), []);

check('a composer\'s initial', read([word('Philip', 100), word('P', 170, { raw: 'P.' }), word('Bliss', 230)]), []);
check('an initial whose full stop was missed', read([word('Phoebe', 100), word('P', 170), word('Knapp', 230)]), []);
check('a page number', read([word('see', 100), word('p', 150, { raw: 'p.' }), word('2', 180)]), []);
check('letters of a longer word', read([word('f', 100, { hyphen: true }), word('p', 300), word('r', 316), word('a', 332)]), []);
check('"Spi-rit" is sung', read([word('Ho', 100, { hyphen: true }), word('ly', 180), word('Spi', 260, { hyphen: true }), word('rit', 350)]), []);
check('"rit." on its own is a marking', read([word('rit.', 350)]), ['words:rit.']);
check('a page number without its full stop', read([word('see', 100), word('p', 150), word('2', 180)]), []);
check('"cresc." with dashes after it', read([word('cresc.', 100, { hyphen: true })]), ['words:cresc.']);
check('"rit." with other words far along the line', read([word('rit.', 100), word('Slowly', 500)]), ['words:rit.']);
check('"mf." and "p cresc."', read([word('mf', 100, { raw: 'mf.' }), word('p', 300), word('cresc.', 358)]), ['dynamics:mf', 'dynamics:p', 'words:cresc.']);
check('"Andante PP"', read([word('Andante', 100), word('PP', 180)]), ['dynamics:pp']);
check('"Rit-ter" is sung', read([word('Rit', 350, { hyphen: true })]), []);

const at = (marks, staffs) => placeMarks(marks.filter(m => m.x1), marks.filter(m => !m.x1), staffs)
  .map(m => [m.type, m.at, m.after || '', m.below ? 'below' : 'above'].join(' '));
const singers = [staff(200), staff(500, 'P2 1')];
check('a hairpin runs from its first note to its last', at([{ type: 'crescendo', x0: 390, x1: 610, y: 290 }], singers), ['crescendo P1 1@400 P1 1@600 below']);
check('a mark goes with the nearer staff', at([{ type: 'dynamics', text: 'p', x: 590, left: 580, y: 410 }], singers), ['dynamics P2 1@600  above']);
check('a dynamic before a note is that note\'s', at([{ type: 'dynamics', text: 'f', x: 520, left: 510, y: 290 }], singers), ['dynamics P1 1@600  below']);
check('letters on the staff are not dynamics', at([{ type: 'dynamics', text: 'f', x: 600, left: 590, y: 210 }], singers), []);
check('nothing far from any note', at([{ type: 'dynamics', text: 'f', x: 1150, left: 1140, y: 290 }], singers), []);
check('between a piano\'s staffs it is the upper one\'s',
  at([{ type: 'dynamics', text: 'f', x: 600, left: 590, y: 390 }], [staff(200, 'P3 1'), staff(480, 'P3 2')]), ['dynamics P3 1@600  below']);

const pin = (type, x0, x1, y = 290) => ({ type, x0, x1, y });
const spans = pins => placeMarks(pins, [], [staff(200)]).map(m => `${m.type} ${m.at.slice(5)}-${m.before ? 'before ' + m.before.slice(5) : m.after.slice(5)} #${m.number}`);
check('one after the other share a number', spans([pin('crescendo', 200, 400), pin('diminuendo', 600, 800)]), ['crescendo 200-400 #1', 'diminuendo 600-800 #1']);
check('two that meet on a note', spans([pin('crescendo', 200, 595), pin('diminuendo', 605, 800)]), ['crescendo 200-before 600 #1', 'diminuendo 600-800 #1']);
check('two that sound together', spans([pin('crescendo', 200, 600, 110), pin('diminuendo', 400, 800)]), ['crescendo 200-600 #1', 'diminuendo 400-800 #5']);
check('two on one long note are left out', spans([pin('crescendo', 200, 280), pin('diminuendo', 290, 340)]), []);
const twoVoices = staff(200);
twoVoices.all = [...[200, 400, 600].map(x => ({ x, voice: '1', note: `v1@${x}` })), ...[300, 500].map(x => ({ x, voice: '2', note: `v2@${x}` }))].sort((a, b) => a.x - b.x);
check('both ends in one voice', placeMarks([pin('crescendo', 300, 590)], [], [twoVoices]).map(m => [m.at, m.after, m.number].join(' ')), ['v2@300 v2@500 2']);

print(`scan-marks-test: ${passed} passed, ${failed} failed`);
if (failed) quit(1);
