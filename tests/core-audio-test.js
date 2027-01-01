// Shared AudioContext recovery tests.
// usage: jsc tests/core-audio-test.js -- web/core.js core-audio-test
const [CORE, LABEL] = arguments;
print('==== ' + LABEL);
const src = readFile(CORE);
const start = src.indexOf('let AC = null');
const end = src.indexOf("if (typeof navigator !== 'undefined' && navigator.mediaDevices)", start);
if (start < 0 || end < 0) throw new Error('core-audio-test: could not find shared audio engine');

let made = 0;
function FakeAudioContext() {
  this.state = 'running';
  this.currentTime = 0;
  this.__music = null;
  this.__clicks = null;
  made++;
}
FakeAudioContext.prototype.resume = function () { this.state = 'running'; return Promise.resolve(); };
FakeAudioContext.prototype.close = function () { this.state = 'closed'; return Promise.resolve(); };
const window = { AudioContext: FakeAudioContext };
const navigator = {};
const engine = new Function('window', 'navigator', 'IS_IOS', 'SP_SYNC_BUSY',
  src.slice(start, end) + '\nreturn { ac, acForPlayback, resetAudioEngine };')(window, navigator, false, false);

let passed = 0, failed = 0;
function check(ok, msg) {
  if (ok) passed++;
  else { failed++; print('FAIL: ' + msg); }
}

const turn = (c, state) => { c.state = state; c.onstatechange(); };
const first = engine.ac();
turn(first, 'interrupted'); turn(first, 'running');
check(engine.acForPlayback() === first, 'the brief interruption while Safari starts sound is not a fault');
turn(first, 'interrupted');
check(engine.ac() === first, 'notes of a playing song never swap the context');
const recovered = engine.acForPlayback();
check(recovered !== first, 'the next Play replaces an interrupted context');
check(first.state === 'closed', 'the unhealthy context is closed');
turn(recovered, 'interrupted'); turn(recovered, 'running');
check(engine.acForPlayback() === recovered && made === 2, 'one fresh context is created for recovery, not one after another');

const recordingEngine = new Function('window', 'navigator', 'IS_IOS', 'SP_SYNC_BUSY',
  src.slice(start, end) + '\nreturn { ac, acForPlayback };')(window, navigator, false, true);
const recordingContext = recordingEngine.ac();
turn(recordingContext, 'running'); turn(recordingContext, 'interrupted');
check(recordingEngine.acForPlayback() === recordingContext, 'recovery waits while synchronized recording is active');

print(`${passed} passed, ${failed} failed`);
if (failed) throw new Error('core-audio-test failed');
