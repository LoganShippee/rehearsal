// Paste classes & times: reading lines, planning what gets added, adding it, and undo.
// usage: jsc tests/setup-paste-test.js -- web/setup-paste.js setup-paste-test
const [SRC, LABEL] = arguments;
var window = this;
load(SRC);
print('==== ' + LABEL);
const { parse, plan, apply, undo } = window.SETUP_PASTE;

let passed = 0, failed = 0;
function check(cond, msg) {
  if (cond) passed++;
  else { failed++; print('FAIL: ' + msg); }
}
const one = line => parse(line)[0];
const same = (got, want, msg) => check(JSON.stringify(got) === JSON.stringify(want), `${msg}: got ${JSON.stringify(got)}`);
const pick = r => r && (r.why ? { why: r.why } : { name: r.name, label: r.label, start: r.start, end: r.end });

// 1. Reading lines in the common formats
same(pick(one('Concert Choir 8:00 - 8:50')), { name: 'Concert Choir', label: '', start: '08:00', end: '08:50' }, 'plain');
same(pick(one('Period 1   Concert Choir   8:00 - 8:50')), { name: 'Concert Choir', label: 'Period 1', start: '08:00', end: '08:50' }, 'Period N first');
same(pick(one('P4\tJazz Band\t10:55\t11:45')), { name: 'Jazz Band', label: 'Period 4', start: '10:55', end: '11:45' }, 'spreadsheet tabs, P4');
same(pick(one('3rd period Orchestra 9:50–10:40')), { name: 'Orchestra', label: 'Period 3', start: '09:50', end: '10:40' }, '3rd period, en dash');
same(pick(one('1st Choir 8:00-8:50')), { name: 'Choir', label: 'Period 1', start: '08:00', end: '08:50' }, '1st');
same(pick(one('2  Treble Choir  8:55 - 9:45')), { name: 'Treble Choir', label: 'Period 2', start: '08:55', end: '09:45' }, 'bare period number column');
same(pick(one('Block A Wind Ensemble 8:00 to 9:30')), { name: 'Wind Ensemble', label: 'Block A', start: '08:00', end: '09:30' }, 'Block A, "to"');
same(pick(one('8:00 - 8:50 Concert Choir')), { name: 'Concert Choir', label: '', start: '08:00', end: '08:50' }, 'times first');
same(pick(one('Room 12 Band 8:00-8:50')), { name: 'Room 12 Band', label: '', start: '08:00', end: '08:50' }, 'room number is not a time');

// 2. AM/PM
same(pick(one('Concert choir 1:15 - 2:05')), { name: 'Concert choir', label: '', start: '13:15', end: '14:05' }, 'afternoon without PM');
same(pick(one('Choir 1:15 PM - 2:05 PM')), { name: 'Choir', label: '', start: '13:15', end: '14:05' }, 'explicit PM');
same(pick(one('Choir 13:15-14:05')), { name: 'Choir', label: '', start: '13:15', end: '14:05' }, '24-hour');
same(pick(one('Lunch choir 11:50 - 12:40pm')), { name: 'Lunch choir', label: '', start: '11:50', end: '12:40' }, 'across noon');
same(pick(one('Jazz 7:00-7:50pm')), { name: 'Jazz', label: '', start: '19:00', end: '19:50' }, 'end PM carries to start');
same(pick(one('Zero hour 7:00am-7:50am')), { name: 'Zero hour', label: '', start: '07:00', end: '07:50' }, 'explicit AM');
same(pick(one('Choir 8am-9am')), { name: 'Choir', label: '', start: '08:00', end: '09:00' }, 'hours with am');
same(pick(one('Advanced Choir 8:00 - 8:50')), { name: 'Advanced Choir', label: '', start: '08:00', end: '08:50' }, 'name starting with A after time not read as AM');
same(pick(one('8:00 - 8:50 Advanced Choir')), { name: 'Advanced Choir', label: '', start: '08:00', end: '08:50' }, 'A-name after times');

// 3. Lines that are skipped, never guessed
same(pick(one('Lunch duty 11:50')), { why: 'Needs an end time' }, 'one time');
same(pick(one('Class Start End')), { why: 'No times found' }, 'header row');
same(pick(one('Choir 9:00 - 8:00')), { why: 'Ends before it starts' }, 'backwards');
same(pick(one('8:00 - 8:50')), { why: 'Needs a class name' }, 'no name');
check(parse('\n\n  \n').length === 0, 'blank lines ignored');

// 4. Planning against what the teacher already has
let n = 0; const mkId = () => 'id' + (++n);
const mkClass = name => ({ id: mkId(), name, subtitle: '' });
const state = () => ({
  classes: [{ id: 'c1', name: 'Treble Choir', subtitle: '' }, { id: 'c2', name: 'Jazz Band', subtitle: 'Room 4' }],
  templates: [{ id: 't1', name: 'A Day', periods: [{ id: 'p1', classId: 'c1', start: '08:55', end: '09:45' }] }],
  weekdays: { 0: '', 1: 't1', 2: '', 3: 't1', 4: '', 5: '', 6: '' },
});
const TEXT = 'Period 1 Concert Choir 8:00 - 8:50\nPeriod 2 treble choir 8:55 - 9:45\nPeriod 4 Jazz Band 10:55-11:45\nPeriod 6 Concert choir 1:15 - 2:05\nPeriod 7 TREBLE CHOIR 2:10-3:00\nLunch duty 11:50';
{
  const s = state(), p = plan(TEXT, s, 't1');
  same(p.rows.map(r => r.status), ['new', 'dup', 'existing', 'second', 'second', 'skip'], 'statuses');
  check(p.newCount === 1 && p.periodCount === 4, `counts ${p.newCount}/${p.periodCount}`);
  check(p.tplName === 'A Day', 'schedule name');

  const before = JSON.stringify(s.templates[0].periods[0]);
  const done = apply(p, s, mkClass, mkId);
  check(s.classes.length === 3, 'one new class made (Concert Choir once, despite two lines)');
  const cc = s.classes.find(c => c.name === 'Concert Choir');
  check(cc && cc.subtitle === 'Period 1', 'new class gets first period label');
  check(s.classes.find(c => c.id === 'c2').subtitle === 'Room 4', 'existing second line kept');
  check(s.classes.find(c => c.id === 'c1').subtitle === 'Period 7', 'blank second line filled on an existing class');
  check(s.templates[0].periods.length === 5, 'four periods added');
  check(JSON.stringify(s.templates[0].periods.find(x => x.id === 'p1')) === before, 'existing period untouched');
  same(s.templates[0].periods.map(x => x.start), ['08:00', '08:55', '10:55', '13:15', '14:10'], 'kept in time order');
  check(s.templates.length === 1 && s.weekdays[2] === '', 'no new schedule, weekdays untouched');

  undo(done, s);
  same(s, state(), 'undo puts everything back');
}

// 5. No bell schedule yet: makes "Regular day" and fills only empty Mon–Fri
{
  const s = state(); s.templates = []; s.weekdays = { 0: '', 1: 'x', 2: '', 3: '', 4: '', 5: '', 6: '' };
  const p = plan('Choir 8:00-8:50', s, '');
  check(p.tplName === 'Regular day' && !p.tpl, 'plans a new Regular day');
  const done = apply(p, s, mkClass, mkId);
  const t = s.templates[0];
  check(t && t.name === 'Regular day' && t.periods.length === 1, 'Regular day made with the period');
  check(s.weekdays[1] === 'x' && s.weekdays[2] === t.id && s.weekdays[5] === t.id && s.weekdays[0] === '' && s.weekdays[6] === '', 'only empty weekdays filled');
  undo(done, s);
  check(s.templates.length === 0 && s.weekdays[2] === '' && s.weekdays[1] === 'x' && s.classes.length === 2, 'undo removes Regular day and its weekdays');
}

// 6. Same time as a different class is pointed out, not blocked
{
  const s = state(), p = plan('Concert Choir 9:00-9:30\nConcert Choir 10:00-10:50\nBand 10:30-11:00', s, 't1');
  same(p.rows.map(r => r.overlap || ''), ['Treble Choir', 'Band', 'Concert Choir'], 'overlaps named');
  check(p.periodCount === 3, 'overlaps still added');
}

// 7. The same line twice in one paste is added once
{
  const s = state(), p = plan('Choir 8:00-8:50\nchoir 8:00-8:50', s, 't1');
  same(p.rows.map(r => r.status), ['new', 'dup'], 'duplicate line in paste');
}

{
  const s = state(), before = { ...s.weekdays };
  const p = plan([{ name: 'Strings', start: '09:00', end: '09:50' }, {},
    { name: 'Strings', start: '09:55', end: '10:45' }, { name: 'Band', start: '11:00' }],
    s, '__new', { newTpl: { name: 'Late start', days: [1, 2] } });
  same(p.rows.map(r => [r.i, r.status]), [[0, 'new'], [2, 'second'], [3, 'skip']], 'typed rows keep their positions');
  const done = apply(p, s, mkClass, mkId);
  check(done.tpl.name === 'Late start' && done.tpl.periods.length === 2, 'two periods on the named schedule');
  same(s.weekdays, { ...before, 1: done.tpl.id, 2: done.tpl.id }, 'only selected days change');
  undo(done, s);
  same(s.weekdays, before, 'undo restores both the previous schedule and a blank day');
}

// 8. A class already on the schedule once gets its new time, and undo puts the old time back
{
  const s = state(), p = plan('Treble Choir 10:00-10:50\nBand 8:55-9:45', s, 't1');
  same(p.rows.map(r => r.status), ['move', 'new'], 'existing class moves');
  same(p.rows[0].was, { start: '08:55', end: '09:45' }, 'move remembers the old time');
  check(!p.rows[1].overlap, 'no overlap with the moved period’s old time');
  check(p.moveCount === 1 && p.periodCount === 2, `move counted ${p.moveCount}/${p.periodCount}`);
  const done = apply(p, s, mkClass, mkId);
  const p1 = s.templates[0].periods.find(x => x.id === 'p1');
  check(p1.start === '10:00' && p1.end === '10:50', 'period gets the new time');
  check(s.templates[0].periods.filter(x => x.classId === 'c1').length === 1, 'no second period added');
  undo(done, s);
  same(s, state(), 'undo restores the old time');
}

// 9. "Keep both" adds a second period instead
{
  const s = state(), p = plan('Treble Choir 10:00-10:50', s, 't1', { keep: ['treble  CHOIR'] });
  same(p.rows.map(r => [r.status, r.canMove]), [['second', true]], 'kept class adds a second period');
  apply(p, s, mkClass, mkId);
  check(s.templates[0].periods.length === 2 && s.templates[0].periods.some(x => x.id === 'p1' && x.start === '08:55'), 'original period untouched');
}

// 10. A pasted time that matches the existing period keeps it; the other time is a second period
{
  const s = state(), p = plan('Treble Choir 13:00-13:50\nTreble Choir 8:55-9:45', s, 't1');
  same(p.rows.map(r => r.status), ['second', 'dup'], 'matching period is never moved');
}

// 11. Undo after the schedule was deleted doesn't throw
{
  const s = state(), done = apply(plan('Treble Choir 10:00-10:50\nBand 11:00-11:50', s, 't1'), s, mkClass, mkId);
  s.templates = [];
  let ok = true;
  try { undo(done, s); } catch (e) { ok = false; }
  check(ok && s.classes.length === 2, 'undo skips what is gone');
}

print(`${passed} passed, ${failed} failed`);
if (failed) throw new Error(LABEL + ' failed');
