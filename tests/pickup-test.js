// Score Practice pickup-measure (anacrusis) count-in & beat-grid tests.
// usage: jsc tests/pickup-test.js -- web/score.js pickup-test
const [SCORE, LABEL] = arguments;
var window = this;
var document = {
  addEventListener() {},
  getElementById() { return null; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
};
var setTimeout = () => 0;
var setInterval = () => 0;
load('web/score-parser.js');
load(SCORE);
print('==== ' + LABEL);

let passed = 0, failed = 0;
function check(cond, msg) {
  if (cond) passed++;
  else { failed++; if (failed <= 20) print('FAIL: ' + msg); }
}
const near = (a, b) => Math.abs(a - b) < 1e-6;
const beatsStr = plan => plan.clicks.map(c => c.beatNum).join(',');

// 1. Standard 4/4 full measure (1 bar and 2 bars)
{
  const m = { beats: 4, bt: 4, len: 4, nominal: 4, pickup: false };
  const p1 = spPickupCountInPlan(m, 1, false);
  check(p1.clicks.length === 4 && near(p1.totalQ, 4), '4/4 full 1 bar: 4 clicks, totalQ 4');
  check(beatsStr(p1) === '1,2,3,4', '4/4 full 1 bar beats: ' + beatsStr(p1));
  check(p1.clicks[0].accent && !p1.clicks[1].accent, '4/4 full 1 bar accents beat 1 only');

  const p2 = spPickupCountInPlan(m, 2, false);
  check(p2.clicks.length === 8 && near(p2.totalQ, 8), '4/4 full 2 bars: 8 clicks, totalQ 8');
  check(beatsStr(p2) === '1,2,3,4,1,2,3,4', '4/4 full 2 bars beats: ' + beatsStr(p2));
}

// 2. 4/4 1-beat pickup (beat 4)
{
  const m = { beats: 4, bt: 4, len: 1, nominal: 4, pickup: true };
  const p1 = spPickupCountInPlan(m, 1, true);
  check(p1.clicks.length === 3 && near(p1.totalQ, 3), '4/4 1-beat pickup (1 bar): 3 clicks, totalQ 3');
  check(beatsStr(p1) === '1,2,3', '4/4 1-beat pickup (1 bar) beats: ' + beatsStr(p1));

  const p2 = spPickupCountInPlan(m, 2, true);
  check(p2.clicks.length === 7 && near(p2.totalQ, 7), '4/4 1-beat pickup (2 bars): 7 clicks, totalQ 7');
  check(beatsStr(p2) === '1,2,3,4,1,2,3', '4/4 1-beat pickup (2 bars) beats: ' + beatsStr(p2));

  // Starting from a later measure (atPickupStart = false) uses full-bar count-in
  const pLater = spPickupCountInPlan(m, 1, false);
  check(pLater.clicks.length === 4 && near(pLater.totalQ, 4), '4/4 starting past pickup uses 4 clicks');
}

// 3. 4/4 3-beat pickup (starts on beat 2): 1-bar auto-prepends full bar (< 2 silent beats)
{
  const m = { beats: 4, bt: 4, len: 3, nominal: 4, pickup: true };
  const p1 = spPickupCountInPlan(m, 1, true);
  check(p1.clicks.length === 5 && near(p1.totalQ, 5), '4/4 3-beat pickup (1 bar): 5 clicks, totalQ 5');
  check(beatsStr(p1) === '1,2,3,4,1', '4/4 3-beat pickup (1 bar) beats: ' + beatsStr(p1));
}

// 4. 3/4 1-beat pickup (beat 3)
{
  const m = { beats: 3, bt: 4, len: 1, nominal: 3, pickup: true };
  const p1 = spPickupCountInPlan(m, 1, true);
  check(p1.clicks.length === 2 && near(p1.totalQ, 2), '3/4 1-beat pickup (1 bar): 2 clicks, totalQ 2');
  check(beatsStr(p1) === '1,2', '3/4 1-beat pickup (1 bar) beats: ' + beatsStr(p1));

  const p2 = spPickupCountInPlan(m, 2, true);
  check(p2.clicks.length === 5 && near(p2.totalQ, 5), '3/4 1-beat pickup (2 bars): 5 clicks, totalQ 5');
  check(beatsStr(p2) === '1,2,3,1,2', '3/4 1-beat pickup (2 bars) beats: ' + beatsStr(p2));
}

// 5. 4/4 eighth-note pickup (& of 4)
{
  const m = { beats: 4, bt: 4, len: 0.5, nominal: 4, pickup: true };
  const p1 = spPickupCountInPlan(m, 1, true);
  check(p1.clicks.length === 4 && near(p1.totalQ, 3.5), '4/4 8th-note pickup (1 bar): 4 clicks, totalQ 3.5');
  check(beatsStr(p1) === '1,2,3,4', '4/4 8th-note pickup (1 bar) beats: ' + beatsStr(p1));
}

// 6. 6/8 1-dotted-beat pickup (1.5 quarters of 3): < 2 silent dotted beats -> auto-prepends full bar
{
  const m = { beats: 6, bt: 8, len: 1.5, nominal: 3, pickup: true };
  const p1 = spPickupCountInPlan(m, 1, true);
  check(p1.clicks.length === 3 && near(p1.totalQ, 4.5), '6/8 dotted-quarter pickup (1 bar): 3 clicks, totalQ 4.5');
  check(beatsStr(p1) === '1,2,1', '6/8 dotted-quarter pickup (1 bar) beats: ' + beatsStr(p1));
  check(near(p1.clicks[1].q, 1.5) && near(p1.clicks[2].q, 3), '6/8 dotted-quarter click timing at 0, 1.5, 3');
}

// 7. Zero bars returns empty
{
  const m = { beats: 4, bt: 4, len: 1, nominal: 4, pickup: true };
  const p0 = spPickupCountInPlan(m, 0, true);
  check(p0.clicks.length === 0 && p0.totalQ === 0, '0 bars returns empty plan');
}

// 8. A scan's empty lines hold a full-bar rest in the pickup bar: only lines with notes set its length
{
  const el = (tagName, kids = [], textContent = '') => ({
    tagName, textContent, children: kids,
    querySelector(sel) {
      const name = sel.replace(':scope > ', '');
      for (const k of kids) {
        if (k.tagName === name) return k;
        const deep = sel === name && k.querySelector(sel);
        if (deep) return deep;
      }
      return null;
    }
  });
  const item = (tag, dur, voice, kind) => el(tag, [el('duration', [], String(dur)), ...(voice ? [el('voice', [], voice)] : []), ...(kind ? [el(kind)] : [])]);
  const note = (dur, voice = '1') => item('note', dur, voice, 'pitch');
  const rest = (dur, voice = '1') => item('note', dur, voice, 'rest');
  const part = (...items) => el('part', [el('measure', [el('attributes', [el('divisions', [], '2')]), ...items])]);
  const piano = part(note(2), note(1), note(1), item('backup', 4), rest(4, '5'));
  check(near(spOpeningBarLen([part(rest(8)), part(rest(8)), piano], 4), 2), 'resting voices do not stretch a 2-beat pickup');
  check(near(spOpeningBarLen([part(rest(8)), part(note(4), item('backup', 4), rest(8, '5'))], 4), 2), 'a resting left hand does not either');
  check(spOpeningBarLen([part(rest(8)), part(rest(4), note(4))], 4) === 0, 'rests before the notes make a full bar');
  check(spOpeningBarLen([part(note(2)), part(note(8))], 4) === 0, 'one full line means it is no pickup');
  check(spOpeningBarLen([part(rest(8))], 4) === 0, 'an empty bar is no pickup');
}

print(`pickup-test: ${passed} passed, ${failed} failed`);
if (failed > 0) quit(1);
