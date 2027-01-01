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

const first = engine.ac();
first.state = 'interrupted';
first.onstatechange();
const recovered = engine.ac();
check(recovered !== first, 'a later sound request replaces an interrupted context');
check(first.state === 'closed', 'the unhealthy context is closed');
check(made === 2, 'one fresh context is created for recovery');

const recordingEngine = new Function('window', 'navigator', 'IS_IOS', 'SP_SYNC_BUSY',
  src.slice(start, end) + '\nreturn { ac };')(window, navigator, false, true);
const recordingContext = recordingEngine.ac();
recordingContext.state = 'interrupted';
recordingContext.onstatechange();
check(recordingEngine.ac() === recordingContext, 'recovery waits while synchronized recording is active');

print(`${passed} passed, ${failed} failed`);
if (failed) throw new Error('core-audio-test failed');
