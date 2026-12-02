// migrate(): every saved Rehearsal file goes through it on every start, so a mistake here could damage every
// teacher's classes and schedules. These checks feed it older and damaged saves and make sure it upgrades them,
// keeps the teacher's own data, never throws, and changes nothing the second time.
// usage: jsc tests/migrate-test.js -- web/app.js migrate-test
const [APP, LABEL] = arguments;
print('==== ' + LABEL);

// Run the real code: take app.js's "data" section (THEMES … migrate) rather than a copy that could drift.
// It needs a few helpers from the top of app.js, given here the same way.
const src = readFile(APP);
const START = '// ============================================================ data';
const END = '\nlet S = null;';
const a = src.indexOf(START), b = src.indexOf(END, a);
if (a < 0 || b < 0) throw new Error('migrate-test: could not find the data section in app.js (banner or "let S = null;" moved)');
const uid = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
const pad = n => String(n).padStart(2, '0');
const dateKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// the real toolbar order, read from dock.js (next to app.js) so it can't drift
const dockLine = readFile(APP.replace(/app\.js$/, 'dock.js')).match(/^const DOCK_DEFAULT = (\[[^\]]*\]);/m);
if (!dockLine) throw new Error('migrate-test: could not find DOCK_DEFAULT in dock.js');
const DOCK_DEFAULT = JSON.parse(dockLine[1].replace(/'/g, '"'));
const { migrate, sampleData } = new Function('uid', 'pad', 'dateKey', 'DOCK_DEFAULT',
  src.slice(a, b) + '\nreturn { migrate, sampleData };')(uid, pad, dateKey, DOCK_DEFAULT);

let passed = 0, failed = 0;
function check(cond, msg) {
  if (cond) passed++;
  else { failed++; if (failed <= 30) print('FAIL: ' + msg); }
}
const clone = o => JSON.parse(JSON.stringify(o));
// key order doesn't matter when comparing saves
const stable = v => Array.isArray(v) ? v.map(stable)
  : v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => (o[k] = stable(v[k]), o), {}) : v;
const same = (x, y) => JSON.stringify(stable(x)) === JSON.stringify(stable(y));

function run(name, input) {
  let out = null;
  try { out = migrate(clone(input)); } catch (e) { check(false, `${name}: threw ${e && e.message}`); return null; }
  // shape every other part of the app relies on
  for (const k of ['classes', 'templates', 'routines', 'events', 'recordings', 'pinnedApps']) check(Array.isArray(out[k]), `${name}: ${k} is a list`);
  for (const k of ['weekdays', 'overrides', 'files', 'windows', 'calDays']) check(out[k] && typeof out[k] === 'object', `${name}: ${k} is an object`);
  check(out.settings && typeof out.settings === 'object' && out.settings.sim && typeof out.settings.sim === 'object', `${name}: settings and settings.sim exist`);
  for (const c of out.classes) {
    check(c && typeof c === 'object' && !Array.isArray(c), `${name}: every class is an object`);
    for (const k of ['agenda', 'resources', 'roster', 'automations', 'points', 'progress']) check(Array.isArray(c[k]), `${name}: class ${c.name} has ${k} list`);
    for (const k of ['theme', 'notes', 'screenNotes']) check(c[k] && typeof c[k] === 'object', `${name}: class ${c.name} has ${k}`);
  }
  // running it again must change nothing (it runs on every start)
  let twice = null;
  try { twice = migrate(clone(out)); } catch (e) { check(false, `${name}: second run threw ${e && e.message}`); return out; }
  check(same(out, twice), `${name}: a second run changes nothing`);
  return out;
}

// ---------- a fresh install
run('sample data', sampleData());

// ---------- empty, missing and damaged saves must not throw
run('empty save', {});
run('null settings', { settings: null, classes: null, windows: null });
run('wrong types', { classes: 'oops', templates: {}, events: 7, windows: 'x', files: [], weekdays: null, settings: { sim: 'x' } });
let out = run('damaged class entries', { classes: [null, 5, [], 'x', { id: 'c1', name: 'Choir' }] });
check(out && out.classes.length === 1 && out.classes[0].name === 'Choir', 'damaged entries are dropped, the real class is kept');
run('null windows lists', { windows: { a: null, b: [null].filter(Boolean) } });

// ---------- the teacher's own data is kept exactly
const teacher = {
  version: 1,
  settings: { welcome: 'Hi band!', use24h: true, lastPinned: 'c1', drawnIcons: true, playheadOffDefault: true, gradeStrictness: 40, gradeStrictRhythm: 30, gradeStrictPitch: 50 },
  classes: [{
    id: 'c1', name: 'Concert Band', subtitle: 'Period 2', theme: { name: 'Forest', bg: '#1b4332', accent: '#95d5b2', text: '#ffffff' },
    agenda: [{ text: 'Long tones', min: 5 }], warmup: 'Play your B♭ scale', roster: ['Sam', 'Alex'],
    resources: [
      { id: 'r1', title: 'Slides', url: 'https://example.com/slides', mode: 'embed' },
      { id: 'r2', title: 'March', fileId: 'f1' },
      { id: 'r3', title: 'Solfege', sight: { mode: 'solfege', playhead: 'beat' } },
      { id: 'r4', title: 'Score', score: { fileId: 'f2', playhead: 'beat' } },
      { id: 'r5', title: 'Files', filesBrowser: true },
      { id: 'r6', title: 'Clock', widget: 'clock' },
      { id: 'r7', title: 'Playlist', music: { list: [] } },
    ],
    automations: [{ id: 'a1', enabled: true, anchor: 'start', offset: 0, action: 'sound', sound: 'chime' }],
    points: [{ name: 'Flutes', score: 3 }], notes: { '2026-11-30': 'Collect forms' }, screenNotes: { _sticky: 'Bring your folder' },
    progress: [{ id: 'pg1', title: 'Winter concert', items: [{ text: 'Sleigh Ride', done: true }] }], groups: [{ id: 'g1', name: 'Music' }],
  }],
  templates: [{ id: 't1', name: 'A Day', periods: [{ id: 'p1', classId: 'c1', start: '08:00', end: '08:50' }] }],
  weekdays: { 1: 't1' }, overrides: { '2026-12-24': '' }, calDays: {}, routines: [], recordings: [], pinnedApps: [],
  events: [{ id: 'e1', kind: 'announcement', date: '2026-12-01', title: 'Concert Friday', time: '', yearly: false, classes: [] }],
  files: { f1: { name: 'March.pdf', mime: 'application/pdf', size: 1234, added: 1 }, f2: { name: 'Score.musicxml', size: 9 } },
  windows: {}, someFutureField: { keep: true },
};
out = run('teacher save (already up to date)', teacher);
if (out) {
  check(same(out.classes[0].resources, teacher.classes[0].resources), 'every kind of tab is kept unchanged');
  for (const k of ['templates', 'weekdays', 'overrides', 'events', 'files', 'someFutureField'])
    check(same(out[k], teacher[k]), `${k} kept unchanged`);
  const c = out.classes[0], t = teacher.classes[0];
  for (const k of ['name', 'subtitle', 'theme', 'agenda', 'warmup', 'roster', 'automations', 'points', 'notes', 'screenNotes', 'progress', 'groups'])
    check(same(c[k], t[k]), `class ${k} kept unchanged`);
  check(out.settings.welcome === 'Hi band!' && out.settings.use24h === true, 'teacher settings win over defaults');
  check(out.settings.lastPinned === 'c1', 'a pinned class that exists stays pinned');
  check(out.settings.gradeStrictRhythm === 30 && out.settings.gradeStrictPitch === 50, 'saved grading strictness is kept');
  check(c.resources[2].sight.playhead === 'beat', 'after the one-time playhead switch, a teacher’s own choice of beat stays');
}

// ---------- one-time upgrades from older versions
const old = {
  settings: { icons: { dock: { timer: '⏰', board: 'B' }, kind: { pdf: '📄' }, event: {} } },
  classes: [{
    id: 'c1', name: 'Choir',
    resources: [
      { id: 'r1', title: 'Old sight reading tab' },               // pinned before the fix: became an empty web tab
      { id: 'r2', title: 'Song', icon: '🎵', url: 'https://example.com' },
      { id: 'r3', title: 'Reading', sight: { mode: 'rhythm', playhead: 'beat' } },
      { id: 'r4', title: 'Nothing to show' },                    // empty tab with nothing in it: removed
    ],
  }],
  windows: { main: [
    { id: 'w1', kind: 'res', resId: 'r1', sr: { mode: 'solfege', playhead: 'beat' } },
    { id: 'w2', kind: 'app', status: 'editing' },
    { id: 'w3', kind: 'sight', sight: { playhead: 'beat' } },
  ] },
};
out = run('older save', old);
if (out) {
  const rs = out.classes[0].resources;
  const r1 = rs.find(r => r.id === 'r1');
  check(r1 && r1.sight && r1.sight.mode === 'solfege' && r1.title === 'Solfege reading', 'empty pinned sight-reading tab is repaired from its window');
  check(!out.windows.main.find(w => w.id === 'w1').sr, 'the repaired window drops its old copy');
  check(!rs.find(r => r.id === 'r4'), 'a tab with nothing in it is removed');
  check(!('icon' in rs.find(r => r.id === 'r2')), 'old emoji tab icon is removed');
  check(!out.settings.icons.dock.timer && out.settings.icons.dock.board === 'B' && !out.settings.icons.kind.pdf, 'old emoji icons removed, typed letters kept');
  check(out.settings.drawnIcons === true, 'emoji clean-up is marked done');
  check(!('status' in out.windows.main.find(w => w.id === 'w2')), 'an app window’s live status is cleared');
  check(rs.find(r => r.id === 'r3').sight.playhead === 'off', 'old default playhead (beat) switches to off');
  check(out.windows.main.find(w => w.id === 'w3').sight.playhead === 'off', 'old default playhead in a window switches to off');
  check(out.settings.playheadOffDefault === true, 'playhead switch is marked done');
  check(out.settings.gradeStrictness === 25 && out.settings.gradeStrictRhythm === 25 && out.settings.gradeStrictPitch === 25, 'grading strictness starts at 25');
}
out = run('one overall strictness', { settings: { gradeStrictness: 60 } });
check(out && out.settings.gradeStrictRhythm === 60 && out.settings.gradeStrictPitch === 60, 'an old overall strictness carries to rhythm and pitch');
out = run('emoji typed after the clean-up', { settings: { drawnIcons: true, icons: { dock: { timer: '⏰' } } } });
check(out && out.settings.icons.dock.timer === '⏰', 'an emoji typed back in after the clean-up stays');
out = run('pinned class that was deleted', { settings: { lastPinned: 'gone' }, classes: [{ id: 'c1', name: 'Band' }] });
check(out && out.settings.lastPinned === '', 'a pin pointing at a deleted class is cleared');

print(`${passed} passed, ${failed} failed`);
if (failed) throw new Error(`${LABEL}: ${failed} failed`);
