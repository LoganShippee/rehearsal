// WebKit UI flows for Online Homework in Local Preview (?demo=1): the Getting-started checklist with a
// worksheet assigned, "Turned in: X of N" with "Who hasn't?" and "Copy link", and a student opening that link.
// Run from smoke.mjs.
import assert from 'node:assert/strict';
import { newPage, dismissModals, openTeacherHomework } from './helpers.mjs';

const DEMO_DB = 'rehearsal-hw-teacher-demo-v1';
const startHead = root => root.locator('.hwt-start .hwt-start-head h3').innerText().catch(() => '');

// Copying in a headless browser has no clipboard to write to, so keep what would be copied.
const catchCopies = page => page.evaluate(() => {
  window.__copied = [];
  try { navigator.clipboard.writeText = async t => { window.__copied.push(t); }; } catch { }
});

// "Mark several": only students given the work are listed, the button says what it will do, and one request goes out.
// Marks need the real server, so its replies are stood in for here.
async function checkMarkSeveral(page, root) {
  await page.evaluate(() => {
    const api = window.HW_TEACHER_API;
    window.__was = [api.isDemoMode, api.liveFetch];
    window.__sent = [];
    window.__reply = { ok: false, code: 'STUDENT_NOT_FOUND', error: 'Student not found.' };
    api.isDemoMode = () => false;
    api.liveFetch = async (path, o) => { window.__sent.push({ path, ...o }); return window.__reply; };
  });
  await root.locator('[data-hwt="gbx-bulk"]').click();
  const win = page.locator('dialog.hwgb-bulk');
  const go = win.locator('[data-b-save]');
  await win.waitFor();
  assert.equal(await win.locator('[data-b-stu]').count(), 2, 'Only the drummer and the flute who did it anyway are listed');
  assert.ok(await go.isDisabled(), 'Nothing to save until someone is checked');
  await win.locator('[data-b="out"]').click();
  assert.equal(await go.innerText(), 'Mark 1 Excused');
  await win.locator('[data-b="all"]').click();
  assert.match(await win.locator('[data-b-note]').innerText(), /1 turned this in; their score won’t count/);
  await win.locator('[data-b-stu]').first().press('Enter');
  assert.equal(await page.evaluate(() => window.__sent.length), 0, 'Enter in the student list never saves');
  await win.locator('input[value="absent"]').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  assert.equal(await go.innerText(), 'Clear 2 marks', 'Arrow keys move past Score to Clear');
  await win.locator('[data-b-score]').fill('85');
  assert.equal(await go.innerText(), 'Give 2 students 85%');
  if (process.env.BULK_SHOT) await page.screenshot({ path: process.env.BULK_SHOT });
  await win.locator('[data-b-score]').fill('850');
  await go.click();
  assert.match(await win.locator('[data-b-note]').innerText(), /whole number from 0 to 100/);
  assert.equal(await page.evaluate(() => window.__sent.length), 0, 'A bad score is never sent');
  await win.locator('[data-b-score]').fill('85');
  await go.click();
  await win.getByText('Nothing was changed').waitFor({ timeout: 5000 });
  await page.evaluate(() => { window.__reply = { ok: true, count: 2 }; });
  await go.click();
  await win.waitFor({ state: 'detached', timeout: 5000 });
  const sent = await page.evaluate(() => window.__sent.at(-1));
  assert.deepEqual([sent.method, sent.json.itemId, sent.json.studentIds.length, sent.json.mark, sent.json.scorePct], ['PUT', 'perc-only', 2, 'score', 85]);
  await root.locator('[data-hwt="gbx-bulk"]').click();
  await page.keyboard.press('Escape');
  await win.waitFor({ state: 'detached', timeout: 5000 });
  // A big class gets a search box; Enter there must not save. Clearing says when it deletes private notes.
  await page.evaluate(() => {
    const open = window.HWT_GB_BULK.open;
    window.HWT_GB_BULK.open = (ctx, reload) => {
      window.HWT_GB_BULK.open = open;
      const kids = ctx.S_STATE.gradebook.students, one = kids.find(k => window.HWT_TO.isAssigned(k, { id: 'perc-only', targetGroup: 'percussion' }, ctx.S_STATE.assignments)) || kids[0];
      const many = Array.from({ length: 14 }, (_, i) => ({ ...one, id: `x${i}`, displayName: `Kid ${i}`, cells: { 'perc-only': { mark: 'absent', markNote: 'n' } } }));
      open({ ...ctx, S_STATE: { ...ctx.S_STATE, gradebook: { ...ctx.S_STATE.gradebook, students: many } } }, reload);
    };
    window.__sent = [];
  });
  await root.locator('[data-hwt="gbx-bulk"]').click();
  await win.locator('[data-b-stu]').first().check();
  await win.locator('[data-b-search]').fill('kid 3');
  await win.locator('[data-b-search]').press('Enter');
  assert.equal(await page.evaluate(() => window.__sent.length), 0, 'Enter in the search never saves');
  await win.locator('input[value="clear"]').check();
  assert.match(await win.locator('[data-b-note]').innerText(), /also deletes 1 private note\./);
  await page.evaluate(() => { window.__reply = { ok: false, networkError: true }; });
  await go.click();
  await win.getByText('may not have saved').waitFor({ timeout: 5000 });
  await win.locator('[data-b="close"]').click();
  await win.waitFor({ state: 'detached', timeout: 5000 });
  await page.evaluate(() => { [window.HW_TEACHER_API.isDemoMode, window.HW_TEACHER_API.liveFetch] = window.__was; });
}

// In-class grade: add a column, type scores down the list, then change the points. A small stand-in keeps what the
// server would (the real one is checked in tests/hw-worker-unit.mjs).
async function checkInClassGrade(page, root) {
  await page.evaluate(() => {
    const api = window.HW_TEACHER_API, gb = window.HWT_GB;
    const names = ['isDemoMode', 'liveFetch', 'createAssignment', 'updateAssignment', 'deleteAssignment', 'listAssignments', 'getGradebook'];
    const was = Object.fromEntries(names.map(n => [n, api[n]])), act = gb.act;
    window.__sent = [];
    window.__marksFail = true;
    let col = null, S = null;
    gb.act = (name, btn, ctx) => { S = ctx.S_STATE; S.capabilities = { recipients: true, inClass: true }; return act(name, btn, ctx); };
    const start = { assignments: null, gradebook: null };
    const keep = () => { start.assignments ||= S.assignments; start.gradebook ||= JSON.parse(JSON.stringify(S.gradebook)); };
    const cells = {};
    Object.assign(api, {
      isDemoMode: () => false,
      createAssignment: async (cls, b) => { keep(); window.__sent.push(['create', b]); col = { ...b, id: 'ic1' }; return { ok: false, networkError: true }; },   // added, but the answer was lost
      updateAssignment: async (id, b) => { keep(); window.__sent.push(['update', b]); Object.assign(col, b); return { ok: true, assignment: col }; },
      deleteAssignment: async id => { window.__sent.push(['delete', id]); col = null; return { ok: true }; },
      listAssignments: async () => ({ ok: true, assignments: col ? [...start.assignments, col] : start.assignments }),
      getGradebook: async () => {
        const g = JSON.parse(JSON.stringify(start.gradebook));
        if (col) g.assignments.push({ id: 'ic1', title: col.title, type: 'audio', inClass: col.config.inClass, dueAt: col.dueAt, published: false });
        if (col) for (const st of g.students) st.cells.ic1 = { status: 'missing', score: null, attempts: 0, ...cells[st.id] };
        return { ok: true, ...g };
      },
      liveFetch: async (path, o) => {
        window.__sent.push(['marks', o.json]);
        if (window.__marksFail) { window.__marksFail = false; return { ok: false, error: 'Busy.' }; }
        for (const m of o.json.entries) cells[m.studentId] = m.mark ? { mark: m.mark, score: m.scorePct ?? null } : {};
        return { ok: true, count: o.json.entries.length };
      },
    });
    window.__undo = async () => { gb.act = act; Object.assign(api, was); };
  });
  const sent = () => page.evaluate(() => window.__sent);
  const win = page.locator('dialog.hwgb-ic');
  const go = win.locator('[data-ic-save]');
  const boxes = win.locator('[data-ic-score]');
  await root.locator('.hwgb-tools [data-hwt="gbx-inclass"]').click();
  await win.waitFor();
  const total = await boxes.count();
  assert.ok(total > 2, 'Everyone in the class is listed');
  await go.click();
  assert.match(await win.locator('[data-b-note]').innerText(), /Give it a name/);
  await win.locator('[data-ic="title"]').fill('Playing test');
  await win.locator('[data-ic="points"]').fill('20');
  await boxes.nth(0).click();
  await page.keyboard.type('18');
  await page.keyboard.press('Enter');
  await page.keyboard.type('ex');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.type('25');
  await go.click();
  assert.match(await win.locator('[data-b-note]').innerText(), /whole numbers from 0 to 20/);
  assert.equal((await sent()).length, 0, 'A score over the points is never sent');
  await boxes.nth(2).fill('');
  await win.locator('[data-ic-act="close"]').waitFor();
  if (process.env.IC_SHOT) await page.screenshot({ path: process.env.IC_SHOT });
  await go.click();
  await win.getByText('won’t be added twice').waitFor({ timeout: 5000 });
  await go.click();   // finds the column that did go in, then the scores are refused once
  await win.getByText('The scores didn’t save').waitFor({ timeout: 5000 });
  await go.click();
  await win.waitFor({ state: 'detached', timeout: 5000 });
  let log = await sent();
  assert.deepEqual(log.map(x => x[0]), ['create', 'update', 'marks', 'marks'], 'Trying again never adds a second column');
  assert.deepEqual([log[0][1].type, log[0][1].published, log[0][1].config.inClass], ['audio', false, { points: 20 }]);
  assert.deepEqual(log[3][1].entries.map(x => [x.mark, x.scorePct]), [['score', 90], ['excused', undefined]], 'Points are saved as a percent; blanks are not sent');

  const head = root.locator('.hwgb-tbl thead th', { hasText: 'Playing test' });
  assert.match(await head.innerText(), /Today · In class/);
  assert.match(await head.innerText(), new RegExp(`1/${total} scored`));
  assert.match(await root.locator('.hwgb-needs').innerText(), /\b1 missing/, 'Still just the drummer: a blank in-class grade is never missing');
  assert.equal(await root.locator('td[data-gb-asgn="ic1"]').nth(2).innerText(), '—');
  if (process.env.IC_GRID_SHOT) await page.screenshot({ path: process.env.IC_GRID_SHOT });

  // Opening it again shows points, not percents. New points re-count every score; nothing else is sent.
  await head.locator('[data-hwt="gbx-inclass"]').click();
  assert.deepEqual([await boxes.nth(0).inputValue(), await boxes.nth(1).inputValue(), await boxes.nth(2).inputValue()], ['18', 'EX', '']);
  await win.locator('[data-ic="points"]').fill('24');
  await page.evaluate(() => { window.__marksFail = true; });
  await go.click();
  await win.getByText('The scores didn’t save').waitFor({ timeout: 5000 });
  page.once('dialog', d => d.dismiss());
  await win.locator('[data-ic-act="close"]').click();
  assert.ok(await win.isVisible(), 'New points without their scores ask before closing');
  await win.locator('[data-hwt-change="target-group"]').selectOption('percussion');
  assert.match(await win.locator('[data-b-note]').innerText(), /^\d+ of \d+ filled in\.$/, 'Students with a score stay listed');
  await win.locator('[data-hwt-change="target-group"]').selectOption('all');
  await go.click();
  await win.waitFor({ state: 'detached', timeout: 5000 });
  log = (await sent()).slice(4);
  assert.deepEqual([log[0][0], log.length, log.at(-1)[1].entries.map(x => x.scorePct)], ['update', 3, [75]]);

  // Half-typed scores ask before closing; the Assignment list leaves in-class grades out.
  await head.locator('[data-hwt="gbx-inclass"]').click();
  await boxes.nth(3).fill('9');   // a flute
  await win.locator('[data-hwt-change="target-group"]').selectOption('percussion');
  assert.match(await win.locator('[data-b-note]').innerText(), /1 score you typed won’t be saved/);
  page.once('dialog', d => d.dismiss());
  await page.keyboard.press('Escape');
  assert.ok(await win.isVisible(), 'Escape keeps the window when the teacher says no');
  page.once('dialog', d => d.accept());
  await win.locator('[data-ic-act="close"]').click();
  await win.waitFor({ state: 'detached', timeout: 5000 });
  await root.locator('.hwt-subtab[data-subtab="assignments"]').click();
  await root.locator('.hwt-arow').first().waitFor();
  assert.equal(await root.locator('.hwt-arow', { hasText: 'Playing test' }).count(), 0);
  await root.locator('.hwt-subtab[data-subtab="gradebook"]').click();

  await head.locator('[data-hwt="gbx-inclass"]').click();
  page.once('dialog', d => d.accept());
  await win.locator('[data-ic-act="delete"]').click();
  await win.waitFor({ state: 'detached', timeout: 5000 });
  await head.waitFor({ state: 'detached', timeout: 5000 });
  await page.evaluate(() => window.__undo());
}

// Edit that assignment to go to chosen parts, then to one student: the form saves it, and the grid follows.
async function checkAssignToPicker(page, root) {
  const saved = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)).assignments.find(a => a.id === 'perc-only').config, DEMO_DB);
  const edit = async () => {
    await root.locator('.hwt-subtab[data-subtab="assignments"]').click();
    await root.locator('.hwt-adetail .hwt-more summary').click();
    await root.locator('.hwt-adetail [data-hwt="edit-asgn"]').click();
    await page.locator('[data-hwt="toggle-optional-fields"]').click();
  };
  const to = page.locator('[data-hwt-change="target-group"]');
  const save = async () => {
    await page.locator('[data-hwt="submit"]:visible').click();
    await to.waitFor({ state: 'detached', timeout: 5000 });
    await root.locator('.hwt-subtab[data-subtab="gradebook"]').click();
  };

  await edit();
  await to.selectOption('parts');
  await page.locator('[data-hwt="submit"]:visible').click();
  await page.getByText('Check at least one part under Assign to.').waitFor({ timeout: 5000 });
  await page.locator('[data-hwt-change="to-part"][value="Flute"]').check();
  assert.equal(await page.locator('#hwt-to-sum').innerText(), 'Flute only');
  await save();
  assert.deepEqual((await saved()).targetParts, ['Flute']);
  const total = await root.locator('.hwgb-tbl tbody tr').count();
  assert.equal(await root.locator('.hwgb-na').count(), 1, 'Only the drummer is left out of flute work');

  await edit();
  assert.equal(await to.inputValue(), 'parts', 'Editing shows who it was for');
  await to.selectOption('students');
  await page.locator('[data-hwt-change="to-student"]').first().check();
  if (process.env.TO_SHOT) { await to.scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.TO_SHOT }); }
  assert.equal(await page.locator('#hwt-to-sum').innerText(), '1 student only');
  await save();
  const cfg = await saved();
  assert.equal(cfg.targetStudents.length, 1);
  assert.equal(cfg.targetParts, undefined);
  const nas = await root.locator('.hwgb-na').count();
  assert.ok(nas >= total - 2 && nas < total, `Everyone but the chosen student (and the one who turned it in) is n/a, got ${nas} of ${total}`);

  // Copy for gradebook: excused is EX even with a score turned in, and typed-in scores are included.
  assert.deepEqual(await page.evaluate(() => [
    { mark: 'excused', score: 70, attempts: 1, status: 'graded' }, { mark: 'score', score: 88, attempts: 0, status: 'missing' },
    { mark: 'absent', score: null, attempts: 1, status: 'submitted' }, { score: 64.4, attempts: 1, status: 'graded' }, undefined,
  ].map(c => window.HWT_GB.copyText(c))), ['EX', 88, 'AB', 64, '']);
}

// A "Percussion only" assignment, past due: the drummer is missing it, the flutes aren't, and a flute who did it
// anyway still counts. The original preview data goes back afterwards.
async function checkPercussionOnly(page) {
  const before = await page.evaluate(key => {
    const raw = localStorage.getItem(key);
    const db = JSON.parse(raw);
    const source = db.assignments.find(a => a.id === 'asgn_true_sr');
    const kids = db.students.filter(s => s.classId === source.classId && !s.archivedAt && !s.isTest);
    kids.forEach((s, i) => { s.part = i === 0 ? 'Percussion' : 'Flute'; });
    const old = Date.now() - 5 * 86400000;
    db.assignments = db.assignments.filter(a => a.classId !== source.classId);
    db.assignments.push({ ...source, id: 'perc-only', title: 'Drum rolls', published: true, dueAt: old, createdAt: old,
      config: { ...source.config, targetGroup: 'percussion' } });
    const take = db.submissions.find(t => t.assignmentId === source.id);
    db.submissions.push({ ...take, id: 'perc-take', assignmentId: 'perc-only', studentId: kids[1].id });
    localStorage.setItem(key, JSON.stringify(db));
    return raw;
  }, DEMO_DB);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await dismissModals(page);
  const root = await openTeacherHomework(page);
  await root.locator('.hwt-subtab[data-subtab="gradebook"]').click();
  const row = part => root.locator('.hwgb-tbl tbody tr', { has: page.locator('.hwgb-part', { hasText: part }) });
  await row('Percussion').waitFor({ timeout: 5000 });
  const total = await root.locator('.hwgb-tbl tbody tr').count();
  assert.ok(total > 2, 'Expected a few students in the preview class');
  if (process.env.GB_SHOT) await page.screenshot({ path: process.env.GB_SHOT });
  assert.match(await row('Percussion').innerText(), /1 missing/);
  assert.equal(await row('Flute').filter({ hasText: /missing/i }).count(), 0, 'Flutes should not be missing percussion work');
  assert.equal(await root.locator('.hwgb-na').count(), total - 2, 'Everyone else gets a "not assigned" cell');
  assert.match(await root.locator('.hwgb-th-sum').innerText(), /1\/2 in/);
  const missing = root.locator('[data-hwt="gbx-needs"][data-val="pastdue"]');
  assert.match(await missing.innerText(), /^1 missing/);
  await missing.click();
  assert.equal(await root.locator('.hwgb-tbl tbody tr').count(), 1, 'The missing filter should show only the drummer');
  await missing.click();
  await checkMarkSeveral(page, root);
  await checkInClassGrade(page, root);
  await checkAssignToPicker(page, root);
  await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [DEMO_DB, before]);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await dismissModals(page);
  await openTeacherHomework(page);
}

// Give the preview class a repeat of the same exercise with known measure results.
async function checkInsightsProgress(page) {
  await page.evaluate(key => {
    const db = JSON.parse(localStorage.getItem(key));
    const source = db.assignments.find(a => a.id === 'asgn_true_sr');
    db.assignments.push({ ...source, id: 'repeat', title: 'Second reading', createdAt: Date.now() });
    for (const take of db.submissions.filter(t => t.assignmentId === source.id)) {
      // Match the grader's one-based attack index within each measure.
      const counts = {};
      for (const note of take.resultsJson.notes) note.idx = counts[note.bar] = (counts[note.bar] || 0) + 1;
      db.submissions.push({ ...take, id: 'repeat-' + take.id, assignmentId: 'repeat' });
    }
    localStorage.setItem(key, JSON.stringify(db));
  }, DEMO_DB);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await dismissModals(page);
  await openTeacherHomework(page);
  await page.click('.e-top [data-tab="classes"]');
  await page.click('[data-action="setup-sub"][data-sub="screens"]');
  await page.click('[data-action="scr-sec"][data-k="more"]');
  await page.click('[data-sc-fold="overview"] summary');
  const overview = page.locator('[data-sc-homework]');
  const linked = overview.locator('select').first();
  await linked.waitFor();
  assert.equal(await linked.inputValue(), '', 'A classroom starts unlinked');
  await linked.selectOption({ index: 1 });
  await overview.getByLabel('Assignment for Insights').selectOption('repeat');
  await overview.getByText('View Insights').click();
  const dialog = page.locator('.hwi-window');
  await dialog.locator('[data-tab="Progress"]').click();
  await dialog.locator('[data-progress-choice]').selectOption('asgn_true_sr');
  const reveal = dialog.locator('[data-progress-private]');
  await reveal.waitFor({ timeout: 5000 });
  assert.match(await dialog.innerText(), /Quarter/);
  assert.doesNotMatch(await dialog.innerText(), /Maya Lin/);
  await reveal.click();
  assert.match(await dialog.innerText(), /Maya Lin/);
  await reveal.click();
  await dialog.locator('[data-progress-bar]').first().click();
  await dialog.locator('[data-practice]').click();
  const title = page.locator('[data-hwt-input="title"]:visible');
  await title.waitFor({ timeout: 5000 });
  assert.equal(await page.locator('[data-hwt-change="published"]').isChecked(), false);
  const publish = page.locator('[data-hwt-change="published"]');
  const submit = page.locator('[data-hwt="submit"]:visible');
  assert.equal(await submit.innerText(), 'Save Draft');
  await publish.check();
  assert.equal(await submit.innerText(), 'Publish Assignment');
  await publish.uncheck();
  const more = page.locator('[data-hwt="toggle-optional-fields"]');
  await more.click();
  await page.locator('[data-hwt-input="instructions"]').fill('Count aloud first.');
  await more.click();
  assert.equal(await more.getAttribute('aria-expanded'), 'false');
  await page.locator('[data-hwt="submit"]:visible').click();
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).assignments
    .some(a => a.title.startsWith('Second reading · Measure') && !a.published &&
      a.mode === 'practice' && a.instructions === 'Count aloud first.' &&
      a.config.srState.ex.solfege.rhythm.length === 1), DEMO_DB, { timeout: 5000 });
  assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).assignments
    .filter(a => a.id === 'repeat' && a.published && a.title === 'Second reading').length, DEMO_DB), 1);
}

export async function runFlow9GettingStarted(browser, baseUrl) {
  console.log('Flow 9: Getting-started checklist, and a theory worksheet assigned in Local Preview…');
  const { ctx, page, errors } = await newPage(browser);
  await page.goto(`${baseUrl}/?demo=1`, { waitUntil: 'domcontentloaded' });
  await dismissModals(page);
  await openTeacherHomework(page);

  // Start this preview teacher over with nothing, like a teacher who just signed up.
  await page.evaluate(key => {
    const db = JSON.parse(localStorage.getItem(key));
    Object.assign(db, { classes: [], students: [], assignments: [], submissions: [], worksheets: [] });
    localStorage.setItem(key, JSON.stringify(db));
  }, DEMO_DB);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await dismissModals(page);
  const root = await openTeacherHomework(page);

  // No class yet: one way to create a class, then the checklist.
  assert.equal(await root.locator('[data-hwt="toggle-new-class"]:visible').count(), 1);
  assert.equal(await root.locator('.hwt-start').count(), 0, 'Checklist should wait until there is a class');

  await root.locator('[data-hwt="toggle-new-class"]').first().click();
  await root.locator('[data-hwt-input="new-class-name"]').fill('Band 3rd period');
  await root.locator('[data-hwt="create-class"]').click();
  await root.locator('.hwt-start').waitFor({ timeout: 5000 });
  assert.match(await startHead(root), /1 of 4 done/, 'Making a class should tick step 1');
  assert.equal(await root.locator('.hwt-ready').count(), 0, 'Only one checklist at a time');

  // Its "Add students" button goes to the add-student box.
  await root.locator('.hwt-start [data-hwt="start-add-students"]').click();
  assert.equal(await page.evaluate(() => document.activeElement?.dataset?.hwtInput), 'stu-name', '"Add students" should put the cursor in the name box');
  await root.locator('[data-hwt-input="stu-name"]').fill('Riley Testpupil');
  await root.locator('[data-hwt="add-single-student"]').click();
  await page.waitForFunction(() => /2 of 4 done/.test(document.querySelector('.hwt-start')?.innerText || ''), null, { timeout: 5000 });
  await root.locator('[data-hwd-summary]').getByText(/Approve new devices/).waitFor({ timeout: 5000 });
  await root.locator('.hwt-start [data-hwt="project-big"]').click();
  const projected = await page.locator('#hw-project-modal').innerText();
  assert.match(projected, /choose your name/);
  assert.match(projected, /I have a student code/);
  assert.doesNotMatch(projected, /Riley|Devices waiting|Approve|\?code=/);
  await page.locator('#hw-project-modal [data-hwt="project-close"]').first().click();

  // Assign a starter worksheet from the checklist's own button (Local Preview can do this now).
  await root.locator('.hwt-start [data-hwt="open-assign-picker"]').click();
  await page.locator('[data-hwt="pick-type"][data-type="worksheet"]').click();
  await page.getByRole('tab', { name: /Starter\s*worksheets/ }).click({ timeout: 15000 });
  await page.locator('[data-pal-q]').fill('treble clef');   // searching opens the matching groups
  await page.locator('[data-a="starter"][data-k="treble-notes"]').click();
  await page.locator('#hwt-ws-modal').getByText('18 questions').first().waitFor({ timeout: 5000 });
  // The catalog stays open so more starters can be stacked; Done closes it.
  await page.locator('.wb-add-overlay').getByText('1 added').waitFor({ timeout: 5000 });
  await page.locator('.wb-add-overlay [data-a="close-add"]').click();
  const builder = page.locator('#hwt-ws-modal');
  await builder.locator('[data-a="mode-preview"]').click();
  const paper = builder.locator('.wb-pv-live');
  const lesson = paper.locator('.wsp-lesson[data-lk-box]').first();
  const lessonSize = () => lesson.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  const originalSize = await lessonSize();
  await lesson.locator('[data-ll="bigger"]').click();
  assert.ok(await lessonSize() > originalSize, 'A+ increases the printed lesson size');
  await lesson.locator('[data-ll="smaller"]').click();
  assert.equal(await lessonSize(), originalSize, 'A− restores the printed lesson size');
  await lesson.locator('[data-ll="edit"]').click();
  await paper.locator('.wsp-lt').first().fill('Read the notes from bottom to top.');
  await paper.locator('[data-lt-save]').click();
  assert.match(await lesson.innerText(), /Read the notes from bottom to top/, 'lesson text saves from print preview');
  await builder.locator('[data-a="undo-content"]').click();
  assert.doesNotMatch(await lesson.innerText(), /Read the notes from bottom to top/, 'Undo restores the printed lesson text');
  await builder.locator('[data-a="menu-toggle"]').click();
  await page.keyboard.press('Escape');
  assert.equal(await builder.locator('.wb-menu').isVisible(), false, 'Escape closes the print and assign menu');
  await page.getByRole('button', { name: /Print or assign/ }).click();
  await page.getByRole('button', { name: 'Assign…', exact: true }).click();
  await page.locator('.wb-assign-overlay').waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Assign worksheet', exact: true }).click();
  await page.locator('#hwt-ws-modal').waitFor({ state: 'detached', timeout: 5000 });
  await page.waitForFunction(() => /3 of 4 done/.test(document.querySelector('.hwt-start')?.innerText || ''), null, { timeout: 5000 });
  assert.match(await root.locator('.hwt-start li.next').innerText(), /first homework turned in/i, 'Last step should be next');

  // The worksheet is listed with "Turned in: 0 of 1" and a Copy link.
  await root.locator('[data-hwt="subtab"][data-subtab="worksheets"]').click();
  const ws = root.locator('.hwt-ws-card').first();
  await ws.waitFor();
  assert.match(await ws.innerText(), /Treble clef note names[\s\S]*Turned in: 0 of 1/, 'Assigned worksheet should be listed with its count');
  await catchCopies(page);
  await ws.locator('.hwt-more summary').click();
  await ws.locator('[data-hwt="copy-asgn-link"]').click();
  const copied = await page.evaluate(() => window.__copied[0] || '');
  assert.match(copied, /hw\.html\?code=[A-Z0-9-]+&hw=wsa_/, `Worksheet link looks wrong: ${copied}`);

  // Share to Google Classroom opens Google's share page carrying that same link.
  await page.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return null; }; });
  await ws.locator('.hwt-more summary').click();
  await ws.locator('[data-hwt="share-asgn-classroom"]').click();
  const shared = await page.evaluate(() => window.__opened[0] || '');
  assert.ok(shared.startsWith('https://classroom.google.com/share?url='), `Classroom share address looks wrong: ${shared}`);
  assert.equal(new URL(shared).searchParams.get('url'), copied, 'Classroom share should carry the same link as Copy link');

  // The Assignments list shows the worksheet too, not only recordings.
  await root.locator('.hwt-subtab[data-subtab="assignments"]').click();
  await root.locator('.hwt-view[data-subtab="assignments"]').click();
  await root.locator('.hwt-arow', { hasText: 'Treble clef note names' }).waitFor({ timeout: 5000 });

  // Results open and say nobody has turned it in.
  await root.locator('.hwt-subtab[data-subtab="worksheets"]').click();
  await ws.locator('[data-hwt="ws-results"]').click();
  await page.locator('#hwt-ws-modal').getByText('turned in').first().waitFor({ timeout: 5000 });
  assert.match(await page.locator('#hwt-ws-modal').innerText(), /0 of 1/, 'Results should show 0 of 1 turned in');
  await page.keyboard.press('Escape');

  // Hide keeps it hidden after a reload.
  await page.locator('#hwt-ws-modal').evaluate(el => el.remove()).catch(() => { });
  await root.locator('.hwt-start [data-hwt="start-hide"]').click();
  assert.equal(await root.locator('.hwt-start').count(), 0, 'Hide should remove the checklist');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await dismissModals(page);
  await openTeacherHomework(page);
  assert.equal(await root.locator('.hwt-start').count(), 0, 'Hidden checklist came back after reload');

  assert.deepEqual(errors, [], `Unexpected browser errors in Flow 9: ${errors.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 9');
}

export async function runFlow10TurnedInAndLinks(browser, baseUrl) {
  console.log('Flow 10: "Turned in: X of N", "Who hasn\'t?", and a student opening a homework link…');
  const { ctx, page, errors } = await newPage(browser);
  await page.goto(`${baseUrl}/?demo=1`, { waitUntil: 'domcontentloaded' });
  await dismissModals(page);
  const root = await openTeacherHomework(page);

  // A class link skips typing. Approve one new device in another tab on this browser.
  const join = await ctx.newPage();
  await join.goto(`${baseUrl}/hw.html?demo=1&code=K7M-4P2`, { waitUntil: 'domcontentloaded' });
  await join.locator('.hw-join-name').first().waitFor({ timeout: 5000 });
  assert.match(await join.locator('#hw-practice-btn').innerText(), /Homework won’t appear/);
  await join.locator('.hw-join-name').first().click();
  await join.locator('.hw-join-wait').waitFor({ timeout: 5000 });
  await page.bringToFront();
  await root.locator('.hwt-subtab[data-subtab="setup"]').click();
  await root.locator('[data-hwd-act="approve"]').first().click({ timeout: 5000 });
  await join.bringToFront();
  await join.locator('.hw-next-btn').waitFor({ timeout: 10000 });
  await join.close();
  await page.bringToFront();

  // The Assignments tab opens on the assignment list (the whole-class grid is the Gradebook tab).
  await root.locator('.hwt-subtab[data-subtab="assignments"]').click();
  await root.locator('.hwt-view.on[data-subtab="assignments"]').waitFor();
  await root.locator('.hwt-view[data-subtab="assignments"]').click();
  // The list is on the left; the chosen assignment is on the right. Pick the first one with someone missing.
  const card = root.locator('.hwt-adetail');
  const rows = root.locator('.hwt-arow');
  await rows.first().waitFor();
  let found = false;
  for (let i = 0, n = await rows.count(); i < n && !found; i++) {
    await rows.nth(i).click();
    found = (await card.locator('[data-hwt="asgn-missing"]').count()) > 0;
  }
  assert.ok(found, 'Expected an assignment with students who have not turned it in');
  const meta = await card.locator('.hwt-adetail-stats').innerText();
  const m = /(\d+) of (\d+) turned in/.exec(meta);
  assert.ok(m && Number(m[1]) < Number(m[2]), `Expected "X of N turned in" with some missing, got: ${meta}`);
  const missing = Number(m[2]) - Number(m[1]);
  const unfinished = card.locator('[data-hwt="asgn-outstanding"]');
  await unfinished.click();
  assert.equal(await card.locator('.hwt-adetail-tbl tr:visible').count(), missing);
  await unfinished.click();
  assert.equal(await card.locator('.hwt-adetail-tbl tr:visible').count(), Number(m[2]));
  const title = (await card.locator('h3').innerText()).trim();

  // Copy link: class code and this assignment.
  await catchCopies(page);
  await card.locator('.hwt-more summary').click();
  await card.locator('[data-hwt="copy-asgn-link"]').click();
  const link = await page.evaluate(() => window.__copied[0] || '');
  const hwId = new URL(link).searchParams.get('hw');
  assert.ok(new URL(link).searchParams.get('code') && hwId, `Homework link looks wrong: ${link}`);

  // Who hasn't? → Gradebook for this assignment, showing only those students.
  await card.locator('.hwt-more summary').click();
  await card.locator('[data-hwt="asgn-missing"]').click();
  await root.locator('.hwt-subtab.on[data-subtab="gradebook"]').waitFor();
  assert.equal(await root.locator('[data-gb-status]').getAttribute('data-gb-status'), 'missing', 'Gradebook should filter to missing');
  await page.waitForTimeout(300);
  assert.equal(await root.locator('table tbody tr').count(), missing, `Gradebook should list the ${missing} students who haven't turned it in`);
  // "Review Submissions" afterwards shows everyone again.
  await root.locator('.hwt-subtab[data-subtab="assignments"]').click();
  await card.locator('[data-hwt="review-asgn"]').click();
  assert.equal(await root.locator('[data-gb-status]').getAttribute('data-gb-status'), 'all', 'Review Submissions should not keep the missing filter');
  await checkPercussionOnly(page);
  await checkInsightsProgress(page);
  await ctx.close();

  // A student opening the link lands on that assignment after signing in (the one-time mic check already done here).
  const stu = await newPage(browser);
  await stu.ctx.addInitScript(() => { try { localStorage.setItem('rehearsal-hw-sync-ok', '1'); } catch { } });
  await stu.page.goto(`${baseUrl}/hw.html?demo=1&hw=${encodeURIComponent(hwId)}`, { waitUntil: 'domcontentloaded' });
  await stu.page.locator('[data-demo-stu="0"]').click();
  await stu.page.locator('#hw-runner-wrap:not([hidden])').waitFor({ timeout: 8000 });
  assert.match(await stu.page.locator('#hw-runner-wrap').innerText(), new RegExp(title.slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'Link opened the wrong homework');

  // A link to homework that isn't there: a short note, and the list.
  await stu.page.goto(`${baseUrl}/hw.html?demo=1&hw=not-a-real-id`, { waitUntil: 'domcontentloaded' });
  await stu.page.getByText("That homework isn't open for your class right now").waitFor({ timeout: 8000 });
  assert.ok(await stu.page.locator('.hw-asgn-card').first().isVisible(), 'The homework list should show under the note');

  const grid = stu.page.locator('#hw-asgn-grid');
  assert.match(await grid.innerText(), /Tap the rhythm on screen or press Space/);
  assert.equal(await grid.locator('.hw-next-btn').innerText(), 'View instructions');
  // Exercise real IndexedDB saves and the demo upload path without recording audio.
  await stu.page.evaluate(async () => {
    const a = HW_STATE.assignments.find(x => x.mode === 'true_sight_read');
    await hwIdbPut({ id: 'offline-test', assignmentId: a.id, studentId: HW_STATE.session.student.id,
      status: 'draft', uploadState: 'draft', resultsJson: { notes: [{ status: 'ok' }] } });
    await hwRefreshTakes();
    HW_API.setDemoOffline(true);
    await hwUploadTake('offline-test');
  });
  assert.match(await grid.innerText(), /Waiting to send/);
  assert.equal(await grid.locator('a[href="#hw-waiting-work"]').innerText(), '1 waiting to send');
  await grid.locator('a[href="#hw-waiting-work"]').click();
  assert.ok(await grid.locator('#hw-waiting-work').isVisible());
  assert.equal(await grid.locator('.hw-next-btn').count(), 1, 'Other work stays available');
  await stu.page.evaluate(async () => {
    HW_STATE.assignments = HW_STATE.assignments.filter(a => a.mode === 'true_sight_read');
    await hwRetryQueuedUploads();
  });
  assert.doesNotMatch(await grid.innerText(), /Completed|caught up|Everything is turned in/);
  assert.equal(await grid.locator('[data-open-asgn]').count(), 0, 'No second one-try performance');
  assert.match(await grid.innerText(), /Saved on this device/);
  const duringRetry = await stu.page.evaluate(async () => {
    const a = HW_STATE.assignments[0];
    a.bestSubmission = { overallPct: 80 };
    const sending = hwUploadTake('offline-test');
    hwRenderAssignmentList();
    const text = document.querySelector('#hw-asgn-grid').innerText;
    await sending;
    return text;
  });
  assert.match(duringRetry, /Earlier take turned in. New take waiting to send/);
  assert.doesNotMatch(duringRetry, /Completed|Everything is turned in/);
  await stu.page.evaluate(() => HW_API.setDemoOffline(false));
  await stu.page.locator('#hw-retry-all').click();
  await grid.locator('.is-done').filter({ hasText: 'True Sight-Reading' }).waitFor({ timeout: 5000 });
  assert.doesNotMatch(await grid.innerText(), /Waiting to send/);
  assert.equal(await grid.locator('a[href="#hw-waiting-work"]').count(), 0);
  assert.equal(await grid.locator('a[href="#hw-finished-work"]').innerText(), '1 completed');
  assert.ok(await stu.page.locator('#hw-offline-banner').isHidden());

  const allErrors = [...errors, ...stu.errors];
  assert.deepEqual(allErrors, [], `Unexpected browser errors in Flow 10: ${allErrors.join(' | ')}`);
  await stu.ctx.close();
  console.log('  PASS Flow 10');
}

// A student's own in-class scores: listed after their homework, nothing to press, gone at sign-out. The local demo
// has none, so the server's answer is stood in for.
async function checkStudentInClass(page, grid) {
  const heading = grid.locator('#hw-inclass-grades');
  const row = name => grid.locator('.hw-due-row').filter({ hasText: name });
  assert.equal(await heading.count(), 0, 'No heading when nothing was graded in class');
  const refresh = homework => page.evaluate(async homework => {
    window.__list ||= HW_API.listAssignments;
    const g = (title, points, mark, markScorePct = null) => ({ id: title, title, points, mark, markScorePct, date: new Date(2026, 11, 22, 12).getTime() });
    HW_API.listAssignments = async () => {
      const res = await window.__list.call(HW_API);
      return { ...res, assignments: homework ? res.assignments : [], inClassGrades: [
        g('Scales <b>test</b>', 20, 'score', 90), g('Etude', 100, 'score', 0), g('Duet', 10, 'absent'), g('Solo', 10, 'excused')] };
    };
    await hwRefreshAssignments();
    hwRenderAssignmentList();
  }, homework);
  await refresh(true);
  assert.equal(await heading.innerText(), 'Graded in class');
  assert.match(await row('Scales <b>test</b>').innerText(), /Dec 22[\s\S]*18 \/ 20 · 90%/);
  assert.match(await row('Etude').innerText(), /(^|\s)0%/, 'A real zero shows; out of 100 is just the percent');
  assert.match(await row('Duet').innerText(), /making it up[\s\S]*Absent/);
  assert.match(await row('Solo').innerText(), /doesn’t count[\s\S]*Excused/);
  assert.equal(await row('Scales').locator('button, a').count(), 0, 'Nothing to open');
  assert.ok(await grid.locator('[data-open-asgn]').count(), 'Homework is still there');
  await refresh(false);
  assert.match(await grid.innerText(), /No homework right now[\s\S]*Graded in class/, 'Shown with no homework too');
  // Signing out clears them, even when a slow reply lands afterwards and the next student's list fails to load.
  const left = await page.evaluate(async () => {
    const answer = HW_API.listAssignments, next = HW_STATE.session;
    let send;
    HW_API.listAssignments = () => new Promise(done => { send = async () => done(await answer()); });
    const slow = hwRefreshAssignments();
    await hwSignOut();
    await send(); await slow;
    const afterReply = HW_STATE.inClassGrades.length + HW_STATE.assignments.length;
    HW_STATE.inClassGrades = [{ title: 'Left over' }];
    HW_API.listAssignments = async () => ({ ok: false, status: 503 });
    await hwEnterAuthenticated({ student: { ...next.student, id: 'someone-else' }, class: next.class });
    return [afterReply, HW_STATE.inClassGrades.length, HW_STATE.assignments.length];
  });
  assert.deepEqual(left, [0, 0, 0], 'The next student on this computer never gets them');
}

// A take saved on the device but never turned in: marked on the list, back at the top when reopened,
// and leaving the assignment asks first (Escape stays, "Leave" leaves, "Turn in" sends it).

export async function runFlow13TurnInReminder(browser, baseUrl) {
  console.log('Flow 13: reminder to turn in a saved take…');
  const { ctx, page, errors } = await newPage(browser);
  await ctx.addInitScript(() => { try { localStorage.setItem('rehearsal-hw-sync-ok', '1'); } catch { } });
  await page.goto(`${baseUrl}/hw.html?demo=1`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-demo-stu="0"]').click();
  const grid = page.locator('#hw-asgn-grid');
  await grid.locator('.hw-asgn-card').first().waitFor({ timeout: 8000 });
  const title = await page.evaluate(async () => {
    const a = HW_STATE.assignments.find(x => x.type === 'sight' && x.mode !== 'true_sight_read' &&
      !x.bestSubmission && !x.latestSubmission && !Number(x.attemptsUsed) && x.attemptsRemaining !== 0 && !window.HW_PGOAL?.isGoal(x));
    window.__aid = a.id;
    for (const [id, pct] of [['unsent-1', 64], ['unsent-2', 72]]) {
      await hwIdbPut({ id, assignmentId: a.id, studentId: HW_STATE.session.student.id, type: 'sight', label: 'Sight Reading',
        createdAt: Date.now(), status: 'draft', uploadState: 'draft', overallPct: pct, rhythmPct: pct, resultsJson: { notes: [{ status: 'ok' }] } });
    }
    await hwRefreshTakes();
    hwRenderAssignmentList();
    return a.title;
  });
  const card = grid.locator('.hw-asgn-card').filter({ hasText: title });
  assert.match(await card.innerText(), /Not turned in/);
  assert.match(await card.innerText(), /can’t hear it until you turn it in/);

  const open = () => page.evaluate(() => hwOpenAssignment(window.__aid));
  const dialog = page.locator('[aria-labelledby="hw-leave-title"]');
  await open();
  await page.locator('#hw-runner-wrap:not([hidden])').waitFor({ timeout: 8000 });
  assert.match(await page.locator('#hw-latest-banner').innerText(), /Not turned in · 72%/, 'The best unsent take should be at the top');

  await page.locator('#hw-back-list').click();
  await dialog.waitFor({ timeout: 3000 });
  assert.match(await dialog.innerText(), /2 takes/);
  assert.equal(await dialog.locator('[data-leave="send"]').innerText(), 'Turn in my best take (72%)');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  assert.ok(await page.locator('#hw-runner-wrap').isVisible(), 'Escape keeps the student on the assignment');

  await page.locator('#hw-back-list').click();
  await dialog.locator('[data-leave="go"]').click();
  await page.locator('#hw-list-view:not([hidden])').waitFor({ timeout: 5000 });
  assert.equal(await page.evaluate(() => HW_STATE.takes.filter(t => t.status === 'submitted').length), 0, 'Leaving must not send anything');

  await open();
  await page.locator('#hw-runner-wrap:not([hidden])').waitFor({ timeout: 8000 });
  await page.locator('#hw-back-list').click();
  await dialog.locator('[data-leave="send"]').click();
  await page.locator('#hw-list-view:not([hidden])').waitFor({ timeout: 8000 });
  assert.equal(await page.evaluate(() => HW_STATE.takes.find(t => t.id === 'unsent-2')?.status), 'submitted', 'The best take is turned in');
  assert.doesNotMatch(await card.innerText(), /Not turned in/);

  // Once something is turned in, leaving again doesn't ask.
  await open();
  await page.locator('#hw-runner-wrap:not([hidden])').waitFor({ timeout: 8000 });
  await page.locator('#hw-back-list').click();
  await page.locator('#hw-list-view:not([hidden])').waitFor({ timeout: 5000 });
  assert.equal(await dialog.count(), 0);
  await checkStudentInClass(page, grid);

  assert.deepEqual(errors, [], `Unexpected browser errors in Flow 13: ${errors.join(' | ')}`);
  await ctx.close();
  console.log('  PASS Flow 13');
}
