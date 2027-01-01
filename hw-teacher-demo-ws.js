'use strict';
/* Local Preview (?demo=1) theory worksheets for the teacher Homework tab, so the preview can build, assign,
   change, copy and delete a worksheet like the real thing. Answers follow tools/hw-worker/src/worksheets.js
   in shape. The sample students never take worksheets here, so results always show nobody has turned one in.
   Exposes window.HW_TEACHER_DEMO_WS.create(env); hw-teacher-demo.js adds what it returns to its own methods.
   env = { loadDemoDb, saveDemoDb, requireDemoSession, assertDemoWritable, demoErr, makeId, clone, isOffline, offlineErr }. */
(() => {
  const SHOW_ANSWERS = ['after_try', 'marks', 'last_try', 'due', 'never'];
  const LATE_POLICIES = ['accept', 'lock'];
  const GRADE_POLICIES = ['best', 'last', 'avg'];

  function create(env) {
    const { loadDemoDb, saveDemoDb, requireDemoSession, assertDemoWritable, demoErr, makeId, clone, isOffline, offlineErr } = env;
    const notFound = () => demoErr(404, 'WORKSHEET_NOT_FOUND', 'Worksheet not found.');
    // The question counter only exists once the builder's files have loaded; the count is just for show.
    const countOf = sheet => { try { return globalThis.WS?.expand ? globalThis.WS.expand(sheet, 'count').length : undefined; } catch { return undefined; } };

    function format(w, extra = {}) {
      return {
        id: w.id, classId: w.classId, title: w.title, instructions: w.instructions || '', perStudent: w.perStudent !== false,
        dueAt: w.dueAt ?? null, maxAttempts: w.maxAttempts ?? null, showAnswers: w.showAnswers, latePolicy: w.latePolicy,
        gradePolicy: w.gradePolicy, published: w.published !== false, archivedAt: w.archivedAt ?? null,
        createdAt: w.createdAt, updatedAt: w.updatedAt, ...extra,
      };
    }

    // The same checks the server makes on a worksheet's settings, with the same words.
    function cleanSettings(d, base) {
      const out = { ...base };
      if (d.title !== undefined) { out.title = String(d.title || '').trim().slice(0, 120); if (!out.title) return { error: 'Give the worksheet a name.' }; }
      if (d.instructions !== undefined) out.instructions = String(d.instructions || '').trim().slice(0, 1000);
      if (d.dueAt !== undefined) {
        const n = Number(d.dueAt);
        if (d.dueAt !== null && (!Number.isFinite(n) || n <= 0)) return { error: 'That due date is not valid.' };
        out.dueAt = d.dueAt === null ? null : Math.floor(n);
      }
      if (d.maxAttempts !== undefined) {
        const n = Math.floor(Number(d.maxAttempts));
        if (d.maxAttempts !== null && (!Number.isFinite(n) || n < 1 || n > 99)) return { error: 'Tries must be between 1 and 99.' };
        out.maxAttempts = d.maxAttempts === null ? null : n;
      }
      if (d.published !== undefined) out.published = !!d.published;
      const pick = (v, list, key, words) => { if (v === undefined) return ''; if (!list.includes(v)) return words; out[key] = v; return ''; };
      const bad = pick(d.showAnswers, SHOW_ANSWERS, 'showAnswers', 'Pick when students see the answers.') ||
        pick(d.latePolicy, LATE_POLICIES, 'latePolicy', 'Pick what happens after the due date.') ||
        pick(d.gradePolicy, GRADE_POLICIES, 'gradePolicy', 'Pick which try counts.');
      return bad ? { error: bad } : { out };
    }

    // Signed in, online and (for changes) allowed to write; returns { db } or { err }.
    function open({ write = false } = {}) {
      if (isOffline()) return { err: offlineErr() };
      const db = loadDemoDb();
      const { auth, err } = requireDemoSession(db);
      if (err) return { err };
      if (write) { const blocked = assertDemoWritable(auth); if (blocked) return { err: blocked }; }
      db.worksheets ||= [];
      return { db };
    }
    const activeClass = (db, id) => db.classes.find(c => c.id === id && !c.archivedAt);

    function insert(db, classId, fields) {
      const now = Date.now();
      const w = { id: makeId('wsa'), classId, tries: [], archivedAt: null, createdAt: now, updatedAt: now, ...fields };
      db.worksheets.push(w);
      saveDemoDb();
      return w;
    }

    return {
      async listWorksheets(classId, includeArchived = false) {
        const { db, err } = open(); if (err) return err;
        const list = db.worksheets.filter(w => w.classId === classId && (includeArchived || !w.archivedAt))
          .sort((a, b) => b.createdAt - a.createdAt)
          .map(w => format(w, { studentsDone: 0, avgPct: null, lateCount: 0 }));
        return { ok: true, worksheets: list };
      },

      async createWorksheet(classId, body) {
        const { db, err } = open({ write: true }); if (err) return err;
        if (!activeClass(db, classId)) return demoErr(404, 'CLASS_NOT_FOUND', 'Class not found or archived.');
        const d = body || {};
        if (!d.sheet || !Array.isArray(d.sheet.blocks) || !d.sheet.blocks.length) return demoErr(400, 'INVALID_WORKSHEET', 'Add at least one question.');
        const base = { title: '', instructions: '', dueAt: null, maxAttempts: null, published: true, showAnswers: 'last_try', latePolicy: 'accept', gradePolicy: 'best' };
        const s = cleanSettings(d, base);
        if (s.error) return demoErr(400, 'INVALID_SETTINGS', s.error);
        if (!s.out.title) return demoErr(400, 'INVALID_TITLE', 'Give the worksheet a name.');
        const w = insert(db, classId, { ...s.out, perStudent: d.perStudent !== false, sheet: clone(d.sheet) });
        return { ok: true, worksheet: format(w, { questionCount: countOf(w.sheet) }) };
      },

      async updateWorksheet(id, patch) {
        const { db, err } = open({ write: true }); if (err) return err;
        const w = db.worksheets.find(x => x.id === id); if (!w) return notFound();
        const s = cleanSettings(patch || {}, w);
        if (s.error) return demoErr(400, 'INVALID_SETTINGS', s.error);
        Object.assign(w, s.out, { updatedAt: Date.now() });
        if (patch?.archived !== undefined) w.archivedAt = patch.archived ? (w.archivedAt || Date.now()) : null;
        saveDemoDb();
        return { ok: true, worksheet: format(w) };
      },

      async deleteWorksheet(id) {
        const { db, err } = open(); if (err) return err;
        const i = db.worksheets.findIndex(x => x.id === id); if (i < 0) return notFound();
        db.worksheets.splice(i, 1);
        saveDemoDb();
        return { ok: true, deleted: true, id };
      },

      async getWorksheet(id) {
        const { db, err } = open(); if (err) return err;
        const w = db.worksheets.find(x => x.id === id); if (!w) return notFound();
        return { ok: true, worksheet: format(w), sheet: clone(w.sheet) };
      },

      async copyWorksheet(id, body) {
        const { db, err } = open({ write: true }); if (err) return err;
        const w = db.worksheets.find(x => x.id === id); if (!w) return notFound();
        const classId = String(body?.classId || '');
        if (!activeClass(db, classId)) return demoErr(404, 'CLASS_NOT_FOUND', 'Class not found or archived.');
        const s = cleanSettings({ dueAt: body?.dueAt }, { ...w, published: true });
        if (s.error) return demoErr(400, 'INVALID_SETTINGS', s.error);
        const { id: _id, classId: _k, sheet: _s, tries: _t, createdAt: _c, updatedAt: _u, archivedAt: _a, ...fields } = s.out;
        return { ok: true, worksheet: format(insert(db, classId, { ...fields, sheet: clone(w.sheet) })) };
      },

      // Every student on the roster, none of whom has turned it in (the preview's sample students don't take worksheets).
      async worksheetResults(id) {
        const { db, err } = open(); if (err) return err;
        const w = db.worksheets.find(x => x.id === id); if (!w) return notFound();
        const roster = db.students.filter(s => s.classId === w.classId && !s.archivedAt)
          .sort((a, b) => (a.isTest ? 0 : 1) - (b.isTest ? 0 : 1) || String(a.displayName).localeCompare(String(b.displayName)));
        const students = roster.map(s => ({ studentId: s.id, name: s.displayName, part: s.part || '', isTest: !!s.isTest, attempts: 0,
          keptPct: null, bestPct: null, lastPct: null, lastAt: null, late: false, parts: {} }));
        return {
          ok: true, worksheet: format(w, { questionCount: countOf(w.sheet) }),
          summary: { students: students.filter(s => !s.isTest).length, done: 0, late: 0, avgPct: null },
          students, parts: [], questions: [],
        };
      },

      async worksheetStudent() {
        return demoErr(404, 'NO_TRIES', 'This student hasn’t turned it in yet.');
      },

      async deleteWorksheetStudentSubmissions(id, studentId) {
        const { db, err } = open(); if (err) return err;
        const w = db.worksheets.find(x => x.id === id); if (!w) return notFound();
        return { ok: true, deleted: true, worksheetId: id, studentId, count: 0 };
      },

      async deleteWorksheetSubmission(id, subId) {
        const { db, err } = open(); if (err) return err;
        const w = db.worksheets.find(x => x.id === id); if (!w) return notFound();
        return { ok: true, deleted: true, worksheetId: id, submissionId: subId };
      },

      async downloadWorksheetCsv() {
        return demoErr(404, 'NO_TRIES', 'Nothing to download yet: no student has turned this worksheet in.');
      },
    };
  }

  window.HW_TEACHER_DEMO_WS = { create };
})();
