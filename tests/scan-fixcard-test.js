'use strict';
// Tests for the Scan & Fix "Fix card" helpers (web/scan-fixcard.js): beat totals, one-click suggestions,
// note/rest edits, and the saved bar snapshot. Run:
//   jsc tests/scan-fixcard-test.js
let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) passed++; else { failed++; print(`FAIL: ${name}${detail ? ' — ' + detail : ''}`); }
}
load('web/scan-model.js');
load('web/scan-fixcard.js');

const note = (step, type, dur) => `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${dur}</duration><voice>1</voice><type>${type}</type></note>`;
const rest = (type, dur) => `<note><rest/><duration>${dur}</duration><voice>1</voice><type>${type}</type></note>`;
// Bar 1 is short (3 quarters in 4/4), bar 2 is fine, bar 3 is long (a quarter rest too many).
const xml = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Flute</part-name></score-part></part-list>
<part id="P1">
<measure number="1"><attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${note('C', 'quarter', 2)}${note('D', 'quarter', 2)}${note('E', 'quarter', 2)}</measure>
<measure number="2">${note('C', 'half', 4)}${note('D', 'half', 4)}</measure>
<measure number="3">${note('C', 'half', 4)}${note('D', 'half', 4)}${rest('quarter', 2)}</measure>
</part></score-partwise>`;

const fresh = () => sfParseMusicXml(xml);
const total = (m, mi) => SfFix.voices(m, mi)[0];

let m = fresh();
check('short bar: 3 of 4 beats', total(m, 0).sumQ === 3 && !total(m, 0).ok, JSON.stringify(total(m, 0).sumQ));
check('good bar adds up', total(m, 1).ok);
check('good bar has no suggestions', SfFix.suggestions(m, 1).length === 0);

let sugg = SfFix.suggestions(m, 0);
check('short bar: first suggestion makes last note a half', /last note a half/.test(sugg[0] && sugg[0].label), sugg.map(s => s.label).join(' | '));
check('short bar: offers a quarter rest', sugg.some(s => /quarter rest/.test(s.label)));
check('short bar: offers 3/4', sugg.some(s => s.meter === '3/4'));
check('suggestion 1 fixes the bar', sugg[0].run(m) && total(m, 0).ok);

m = fresh();
SfFix.suggestions(m, 0).find(s => /quarter rest/.test(s.label)).run(m);
const v0 = total(m, 0);
check('add-rest fixes the bar', v0.ok && v0.items.length === 4 && v0.items[3].isRest);
check('new rest has a unique id', new Set(m.parts[0].measures[0].entries.map(e => e.id)).size === m.parts[0].measures[0].entries.length);

m = fresh();
sugg = SfFix.suggestions(m, 2);
check('long bar: delete last rest offered', sugg[0] && /Delete the last rest/.test(sugg[0].label), sugg.map(s => s.label).join(' | '));
check('delete last rest fixes the bar', sugg[0].run(m) && total(m, 2).ok);

// Hand edits: make the last quarter a half.
m = fresh();
const lastId = total(m, 0).items[2].id;
check('edit len changes', SfFix.edit(m, lastId, 'len', 'half'));
check('hand edit fixes the bar', total(m, 0).ok);
check('make rest', SfFix.edit(m, lastId, 'rest') && sfFindEntry(m, lastId).entry.isRest);
check('dot toggles', SfFix.edit(m, total(m, 0).items[0].id, 'dot') && total(m, 0).sumQ === 4.5);

// Snapshot replays the edited bar into a different copy (as on save).
const page = fresh();
SfFix.edit(page, total(page, 0).items[2].id, 'len', 'half');
const op = SfFix.snapshotOp(page, 0);
check('snapshot op shape', op.op === 'replace_measure' && op.localMeasureIndex === 0 && op.parts.length === 1);
const full = fresh();
check('applySnapshot changes the score', SfFix.applySnapshot(full, 0, op));
check('score bar now adds up', total(full, 0).ok);
check('snapshot ids renumbered', full.parts[0].measures[0].entries.every((e, k) => !e.id || e.id === `p0_m0_e${k}`));
check('other bars untouched', total(full, 2).sumQ === 5);
check('mismatched parts refused', !SfFix.applySnapshot(full, 0, { op: 'replace_measure', parts: [] }));

const html = SfFix.cardHtml(fresh(), 0, null);
check('card html shows beats and suggestions', /3 of 4 beats/.test(html) && /data-sf-fx-sugg/.test(html) && /disabled/.test(html));

print(`scan-fixcard-test: ${passed} passed, ${failed} failed`);
if (failed) throw new Error('scan-fixcard-test failed');
