// Theory worksheets: a teacher assigns a worksheet to a class, each student gets their own questions
// (rebuilt from a seed), and the server grades every submission itself. Zero external dependencies.

import { cleanText, errResponse, jsonResponse, makeId, nowMs, readJsonBody, requireOwnedClass, safeJsonParse } from './util.js';
import { assertClassTeacherWritable, assertTeacherWritable } from './billing.js';
import { WS } from './worksheets-core.js';

export const MAX_SHEET_BYTES = 64 * 1024;
export const MAX_SHEET_BLOCKS = 40;        // blocks a teacher can add (a question set counts as one)
export const MAX_SHEET_QUESTIONS = 60;     // finished questions a student ends up with
export const MAX_WORKSHEETS_PER_CLASS = 100;
export const MAX_TRIES_EVER = 99;          // even "unlimited" stops here, so one student can't fill the database

// ---------- cleaning what a teacher sends. Only known fields survive; nothing is trusted as it arrives.
const CLEFS = ['treble', 'bass', 'alto', 'tenor', 'mixed'];
const QUALITIES = ['major', 'minor', 'diminished', 'augmented'];
const IV_QUALITIES = ['M', 'm', 'P'];
const KINDS = ['identify', 'build', 'spell', 'key', 'count'];
const intIn = (v, lo, hi, d) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const listOf = (v, allowed) => Array.isArray(v) ? [...new Set(v.filter(x => allowed.includes(x)))] : undefined;

// Each set's own options, checked against the same field list the page builds its settings from
// (WS.GEN_FIELDS): tick-box lists keep only offered values, drop-downs only offered choices, tick boxes become
// true/false. This runs after the older rules below, so newer sets' options survive without a list here.
function cleanFieldOpts(o, gen, out) {
  for (const f of (WS.GEN_FIELDS && WS.GEN_FIELDS[gen]) || []) {
    const v = o[f.k];
    if (v === undefined) continue;
    if (f.multi) { const keep = listOf(v, f.multi.map(c => c[0])); if (keep && keep.length) out[f.k] = f.multi.map(c => c[0]).filter(x => keep.includes(x)); }
    else if (f.choices) { const c = f.choices.find(c => String(c[0]) === String(v)); if (c) out[f.k] = c[0]; }
    else if (f.on) { if (Array.isArray(v) && out[f.k] === undefined) out[f.k] = v.length > f.off.length ? f.on.slice() : f.off.slice(); }
    else out[f.k] = !!v;
  }
  return out;
}

function cleanGenOpts(o, gen) {
  o = o && typeof o === 'object' ? o : {};
  return cleanFieldOpts(o, gen, cleanOldOpts(o));
}
function cleanOldOpts(o) {
  const out = { count: intIn(o.count, 1, 30, 6) };
  if (CLEFS.includes(o.clef)) out.clef = o.clef;
  for (const k of ['accidentals', 'ledger', 'minor']) if (o[k] !== undefined) out[k] = !!o[k];
  if (o.maxAccidentals !== undefined) out.maxAccidentals = intIn(o.maxAccidentals, 1, 7, 4);
  const quals = listOf(o.qualities, QUALITIES); if (quals && quals.length >= 2) out.qualities = quals;
  const ivq = listOf(o.qualities, IV_QUALITIES); if (ivq && ivq.length) out.qualities = ivq;
  const kinds = listOf(o.kinds, KINDS); if (kinds && kinds.length) out.kinds = kinds;
  if (Array.isArray(o.numbers)) { const ns = [...new Set(o.numbers.map(Number).filter(n => Number.isInteger(n) && n >= 2 && n <= 8))]; if (ns.length) out.numbers = ns; }
  return out;
}

function cleanNote(n) {
  if (!n || !WS.LETTERS.includes(n.l)) return null;
  return { l: n.l, acc: intIn(n.acc, -2, 2, 0), oct: intIn(n.oct, 0, 8, 4) };
}
function cleanNotation(nt) {
  if (!nt || typeof nt !== 'object') return undefined;
  const out = { clef: ['treble', 'bass', 'alto', 'tenor'].includes(nt.clef) ? nt.clef : 'treble' };
  if (typeof nt.keySig === 'string' && WS.MAJOR_KEYS.includes(nt.keySig)) out.keySig = nt.keySig;
  if (nt.rhythm === true) out.rhythm = true;   // drawn on a one-line rhythm staff (a kept rhythm question)
  if (['2/4', '3/4', '4/4', '6/8', '2/2', '3/8', '9/8', '12/8'].includes(nt.time)) out.time = nt.time;   // the staff editor's and the time-signature questions'
  if (typeof nt.mark === 'string' && WS.MARKS && Object.hasOwn(WS.MARKS, nt.mark)) out.mark = nt.mark;   // a symbol picture (ws-marks.js)
  if (Array.isArray(nt.notes)) {
    // Up to 32 notes (the click-to-place staff's limit). Lengths stay paired with their notes, so a dropped
    // empty group drops its length too.
    const durs = Array.isArray(nt.durs) ? nt.durs : null, keptDurs = [];
    const groups = [];
    nt.notes.slice(0, 32).forEach((g, i) => {
      const notes = Array.isArray(g) ? g.slice(0, 6).map(cleanNote).filter(Boolean) : [];
      if (!notes.length) return;
      groups.push(notes);
      keptDurs.push(durs && /^(w|h|q|8|16)d?r?$/.test(durs[i]) ? durs[i] : 'w');
    });
    if (groups.length) { out.notes = groups; if (durs) out.durs = keptDurs; }
  }
  return out;
}

// One block from a teacher. Returns the clean block, or { error } in plain words.
function cleanBlock(raw, i) {
  const at = `Question ${i + 1}`;
  if (!raw || typeof raw !== 'object') return { error: `${at} is not valid.` };
  const id = cleanText(raw.id, 24).replace(/[^A-Za-z0-9_-]/g, '');
  if (!id) return { error: `${at} needs an id.` };
  const points = intIn(raw.points, 1, 10, 1);
  if (raw.type === 'gen') {
    if (typeof raw.gen !== 'string' || !Object.prototype.hasOwnProperty.call(WS.GENS, raw.gen)) return { error: `${at} uses an unknown question set.` };
    return { block: { id, type: 'gen', gen: raw.gen, points, opts: cleanGenOpts(raw.opts, raw.gen) } };
  }
  if (!['choice', 'text', 'noteName'].includes(raw.type)) return { error: `${at} has an unknown type.` };
  const prompt = cleanText(raw.prompt, 300);
  if (!prompt) return { error: `${at} needs its question text.` };
  const b = { id, type: raw.type, points, prompt };
  const notation = cleanNotation(raw.notation); if (notation) b.notation = notation;
  if (raw.explain) b.explain = cleanText(raw.explain, 300);
  // Big music symbols from the symbol bank (web/ws-symbols.js): only font symbol characters, up to 8.
  // A stacked time signature (top mark, digits, bottom mark, digits) counts as one symbol, as in the builder.
  const symParts = (typeof raw.symbols === 'string' ? raw.symbols.slice(0, 200) : '').match(/[-]+[-]+|[\s\S]/gu) || [];
  const symbols = symParts.filter(c => { const n = c.codePointAt(0); return n >= 0xE000 && n <= 0xF8FF; }).slice(0, 8).join('');
  if (symbols) b.symbols = symbols;
  if (raw.type === 'choice') {
    const options = Array.isArray(raw.options) ? raw.options.slice(0, 6).map(o => cleanText(o, 100)).filter(Boolean) : [];
    const answer = Number(raw.answer);
    if (options.length < 2) return { error: `${at} needs at least 2 choices.` };
    if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) return { error: `${at} needs a right answer picked.` };
    b.options = options; b.answer = answer;
  } else {
    const answer = cleanText(raw.answer, 100);
    if (!answer) return { error: `${at} needs an answer.` };
    b.answer = answer;
    const accept = Array.isArray(raw.accept) ? raw.accept.slice(0, 10).map(a => cleanText(a, 100)).filter(Boolean) : [];
    if (accept.length) b.accept = accept;
    if (raw.type === 'noteName') b.accidentals = !!raw.accidentals;
  }
  return { block: b };
}

export function cleanSheet(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.blocks)) return { error: 'Add at least one question.' };
  if (raw.blocks.length < 1) return { error: 'Add at least one question.' };
  if (raw.blocks.length > MAX_SHEET_BLOCKS) return { error: `A worksheet can have up to ${MAX_SHEET_BLOCKS} parts.` };
  const blocks = [], seen = new Set();
  for (let i = 0; i < raw.blocks.length; i++) {
    const r = cleanBlock(raw.blocks[i], i);
    if (r.error) return { error: r.error };
    if (seen.has(r.block.id)) return { error: `Question ${i + 1} repeats an id.` };
    seen.add(r.block.id); blocks.push(r.block);
  }
  // gv 2 = no repeated questions within a set (see WS.noRepeats). Sheets saved before it stay as they were.
  const sheet = raw.gv === 2 ? { v: 1, gv: 2, blocks } : { v: 1, blocks };
  const problems = WS.validate(sheet);
  if (problems.length) return { error: problems[0] };
  const made = WS.expand(sheet, 'check');
  if (!made.length) return { error: 'These settings make no questions. Try different options.' };
  if (made.length > MAX_SHEET_QUESTIONS) return { error: `A worksheet can have up to ${MAX_SHEET_QUESTIONS} questions in all.` };
  const json = JSON.stringify(sheet);
  if (json.length > MAX_SHEET_BYTES) return { error: 'This worksheet is too big.' };
  return { sheet, json, questionCount: made.length };
}

// ---------- shapes
// Each student's questions: the same student always gets the same ones (seed = assignment + student).
export function seedFor(row, studentId) {
  return Number(row.per_student) ? `${row.id}:${studentId}` : String(row.id);
}
export function questionsFor(row, studentId) {
  const sheet = safeJsonParse(row.sheet_json, null);
  return sheet ? WS.expand(sheet, seedFor(row, studentId)) : [];
}
// What a student may see before turning in: never the answer, the accepted spellings or the explanation.
export function publicQuestion(b) {
  const q = { id: b.id, type: b.type, points: b.points || 1, prompt: b.prompt };
  if (b.notation) q.notation = b.notation;
  if (b.symbols) q.symbols = b.symbols;
  if (b.options) q.options = b.options;
  if (b.accidentals) q.accidentals = true;
  return q;
}
const answerText = b => (b.type === 'choice' ? b.options[b.answer] : b.answer);

function formatWorksheet(row, extra = {}) {
  return {
    id: row.id, classId: row.class_id, title: row.title, instructions: row.instructions || '',
    perStudent: !!Number(row.per_student),
    dueAt: row.due_at != null ? Number(row.due_at) : null,
    maxAttempts: row.max_attempts != null ? Number(row.max_attempts) : null,
    published: !!Number(row.published), archivedAt: row.archived_at != null ? Number(row.archived_at) : null,
    createdAt: Number(row.created_at), updatedAt: Number(row.updated_at), ...extra,
  };
}

async function getOwnedWorksheet(env, id, teacherId) {
  return env.DB.prepare('SELECT * FROM worksheet_assignments WHERE id = ? AND teacher_id = ?').bind(id, teacherId).first();
}
const notFound = (request, env) => errResponse('Worksheet not found.', 404, 'WORKSHEET_NOT_FOUND', request, env);

function cleanSettings(d, base) {
  const out = { ...base };
  if (d.title !== undefined) { out.title = cleanText(d.title, 120); if (!out.title) return { error: 'Give the worksheet a name.' }; }
  if (d.instructions !== undefined) out.instructions = cleanText(d.instructions, 1000);
  if (d.dueAt !== undefined) {
    if (d.dueAt === null) out.due_at = null;
    else { const n = Number(d.dueAt); if (!Number.isFinite(n) || n <= 0) return { error: 'That due date is not valid.' }; out.due_at = Math.floor(n); }
  }
  if (d.maxAttempts !== undefined) {
    if (d.maxAttempts === null) out.max_attempts = null;
    else { const n = Math.floor(Number(d.maxAttempts)); if (!Number.isFinite(n) || n < 1 || n > 99) return { error: 'Tries must be between 1 and 99.' }; out.max_attempts = n; }
  }
  if (d.published !== undefined) out.published = d.published ? 1 : 0;
  return { out };
}

// ---------- teacher
export async function handleCreateWorksheet(request, env, auth, classId) {
  const blocked = assertTeacherWritable(auth.teacher, request, env);
  if (blocked) return blocked;
  const { error: clsErr } = await requireOwnedClass(request, env, classId, auth.teacher.id, { activeOnly: true });
  if (clsErr) return clsErr;

  const body = await readJsonBody(request, MAX_SHEET_BYTES + 8 * 1024);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const d = body.data || {};

  const cleaned = cleanSheet(d.sheet);
  if (cleaned.error) return errResponse(cleaned.error, 400, 'INVALID_WORKSHEET', request, env);
  const now = nowMs(env);
  const base = { title: '', instructions: '', due_at: null, max_attempts: null, published: 1 };
  const s = cleanSettings(d, base);
  if (s.error) return errResponse(s.error, 400, 'INVALID_SETTINGS', request, env);
  if (!s.out.title) return errResponse('Give the worksheet a name.', 400, 'INVALID_TITLE', request, env);

  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM worksheet_assignments WHERE class_id = ?').bind(classId).first();
  if (Number(count?.n || 0) >= MAX_WORKSHEETS_PER_CLASS) {
    return errResponse(`This class already has ${MAX_WORKSHEETS_PER_CLASS} worksheets. Delete one to add another.`, 409, 'WORKSHEET_LIMIT_REACHED', request, env);
  }

  const id = makeId('wsa');
  const perStudent = d.perStudent === false ? 0 : 1;
  await env.DB.prepare(
    `INSERT INTO worksheet_assignments (id, class_id, teacher_id, title, instructions, sheet_json, per_student, due_at, max_attempts, published, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, classId, auth.teacher.id, s.out.title, s.out.instructions, cleaned.json, perStudent, s.out.due_at, s.out.max_attempts, s.out.published, now, now).run();

  return jsonResponse({
    ok: true,
    worksheet: formatWorksheet({ id, class_id: classId, title: s.out.title, instructions: s.out.instructions, per_student: perStudent, due_at: s.out.due_at,
      max_attempts: s.out.max_attempts, published: s.out.published, archived_at: null, created_at: now, updated_at: now }, { questionCount: cleaned.questionCount }),
  }, 201, request, env);
}

export async function handleListClassWorksheets(request, env, auth, classId) {
  const { error: clsErr } = await requireOwnedClass(request, env, classId, auth.teacher.id);
  if (clsErr) return clsErr;
  const includeArchived = new URL(request.url).searchParams.get('includeArchived') === '1';
  const rows = await env.DB.prepare(
    // The class average is of each real student's best score (Test Student left out), read for this class only.
    `SELECT w.*, COUNT(b.student_id) AS students_done, AVG(b.best) AS avg_pct
     FROM worksheet_assignments w
     LEFT JOIN (SELECT s.assignment_id, s.student_id, MAX(s.score_pct) AS best
                FROM worksheet_submissions s JOIN students st ON st.id = s.student_id AND st.is_test = 0
                WHERE s.class_id = ?
                GROUP BY s.assignment_id, s.student_id) b ON b.assignment_id = w.id
     WHERE w.class_id = ? ${includeArchived ? '' : 'AND w.archived_at IS NULL'}
     GROUP BY w.id ORDER BY w.created_at DESC`
  ).bind(classId, classId).all();
  const list = (rows?.results || []).map(r => formatWorksheet(r, {
    studentsDone: Number(r.students_done || 0), avgPct: r.avg_pct != null ? Math.round(Number(r.avg_pct)) : null,
  }));
  return jsonResponse({ ok: true, worksheets: list }, 200, request, env);
}

export async function handleUpdateWorksheet(request, env, auth, id) {
  const blocked = assertTeacherWritable(auth.teacher, request, env);
  if (blocked) return blocked;
  const existing = await getOwnedWorksheet(env, id, auth.teacher.id);
  if (!existing) return notFound(request, env);
  const body = await readJsonBody(request);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const d = body.data || {};
  const s = cleanSettings(d, existing);
  if (s.error) return errResponse(s.error, 400, 'INVALID_SETTINGS', request, env);
  // A student who used every try was shown the answers. Giving them more tries now would let them copy those.
  const oldMax = existing.max_attempts != null ? Number(existing.max_attempts) : null;
  const newMax = s.out.max_attempts != null ? Number(s.out.max_attempts) : null;
  if (oldMax != null && (newMax == null || newMax > oldMax)) {
    const done = await env.DB.prepare(
      // Test Student doesn't count: a teacher trying it out shouldn't lock the setting for the class.
      `SELECT COUNT(*) AS n FROM (SELECT s.student_id FROM worksheet_submissions s JOIN students st ON st.id = s.student_id AND st.is_test = 0
         WHERE s.assignment_id = ? GROUP BY s.student_id HAVING COUNT(*) >= ?)`
    ).bind(id, oldMax).first();
    if (Number(done?.n || 0) > 0) {
      return errResponse('Some students already used every try and saw the answers, so tries can’t be raised. Make a new worksheet instead.', 409, 'TRIES_LOCKED', request, env);
    }
  }
  const archivedAt = d.archived !== undefined ? (d.archived ? (existing.archived_at || nowMs(env)) : null) : (existing.archived_at ?? null);
  const now = nowMs(env);
  await env.DB.prepare(
    `UPDATE worksheet_assignments SET title = ?, instructions = ?, due_at = ?, max_attempts = ?, published = ?, archived_at = ?, updated_at = ? WHERE id = ?`
  ).bind(s.out.title, s.out.instructions, s.out.due_at ?? null, s.out.max_attempts ?? null, s.out.published, archivedAt, now, id).run();
  return jsonResponse({ ok: true, worksheet: formatWorksheet({ ...existing, ...s.out, archived_at: archivedAt, updated_at: now }) }, 200, request, env);
}

// Allowed even in read-only mode: a teacher can always delete their own data.
export async function handleDeleteWorksheet(request, env, auth, id) {
  const existing = await getOwnedWorksheet(env, id, auth.teacher.id);
  if (!existing) return notFound(request, env);
  await env.DB.prepare('DELETE FROM worksheet_submissions WHERE assignment_id = ?').bind(id).run();
  await env.DB.prepare('DELETE FROM worksheet_assignments WHERE id = ?').bind(id).run();
  return jsonResponse({ ok: true, deleted: true, id }, 200, request, env);
}

// Who has turned it in: one line per student with their best and latest score.
export async function handleWorksheetResults(request, env, auth, id) {
  const existing = await getOwnedWorksheet(env, id, auth.teacher.id);
  if (!existing) return notFound(request, env);
  const rows = await env.DB.prepare(
    `SELECT st.id AS student_id, st.display_name, s.attempt_num, s.score_pct, s.submitted_at
     FROM worksheet_submissions s JOIN students st ON st.id = s.student_id
     WHERE s.assignment_id = ? ORDER BY st.display_name, s.attempt_num`
  ).bind(id).all();
  const byStudent = new Map();
  for (const r of rows?.results || []) {
    const e = byStudent.get(r.student_id) || { studentId: r.student_id, name: r.display_name, attempts: 0, bestPct: 0, lastPct: 0, lastAt: 0 };
    e.attempts += 1; e.bestPct = Math.max(e.bestPct, Number(r.score_pct)); e.lastPct = Number(r.score_pct); e.lastAt = Number(r.submitted_at);
    byStudent.set(r.student_id, e);
  }
  return jsonResponse({ ok: true, worksheet: formatWorksheet(existing), students: [...byStudent.values()] }, 200, request, env);
}

// ---------- student (the class always comes from the sign-in, never from the URL)
async function getStudentWorksheet(env, id, classId) {
  return env.DB.prepare('SELECT * FROM worksheet_assignments WHERE id = ? AND class_id = ? AND published = 1 AND archived_at IS NULL').bind(id, classId).first();
}
async function attemptsOf(env, assignmentId, studentId) {
  const rows = await env.DB.prepare(
    'SELECT attempt_num, score_pct, submitted_at FROM worksheet_submissions WHERE assignment_id = ? AND student_id = ? ORDER BY attempt_num'
  ).bind(assignmentId, studentId).all();
  const list = rows?.results || [];
  const best = list.reduce((m, r) => Math.max(m, Number(r.score_pct)), -1);
  return { used: list.length, bestPct: best >= 0 ? best : null, lastPct: list.length ? Number(list[list.length - 1].score_pct) : null };
}
// null means unlimited, until the MAX_TRIES_EVER safety cap is reached.
const remainingOf = (row, used) => (row.max_attempts != null ? Math.max(0, Number(row.max_attempts) - used) : (used >= MAX_TRIES_EVER ? 0 : null));

export async function handleStudentListWorksheets(request, env, auth) {
  const rows = await env.DB.prepare(
    `SELECT * FROM worksheet_assignments WHERE class_id = ? AND published = 1 AND archived_at IS NULL ORDER BY created_at DESC`
  ).bind(auth.student.class_id).all();
  const subs = await env.DB.prepare(
    `SELECT assignment_id, COUNT(*) AS n, MAX(score_pct) AS best FROM worksheet_submissions WHERE student_id = ? GROUP BY assignment_id`
  ).bind(auth.student.student_id).all();
  const mine = new Map((subs?.results || []).map(r => [r.assignment_id, r]));
  const list = (rows?.results || []).map(r => {
    const m = mine.get(r.id), used = Number(m?.n || 0);
    return formatWorksheet(r, { attemptsUsed: used, attemptsRemaining: remainingOf(r, used), bestPct: m ? Number(m.best) : null });
  });
  return jsonResponse({ ok: true, worksheets: list }, 200, request, env);
}

export async function handleStudentGetWorksheet(request, env, auth, id) {
  const row = await getStudentWorksheet(env, id, auth.student.class_id);
  if (!row) return notFound(request, env);
  const att = await attemptsOf(env, id, auth.student.student_id);
  return jsonResponse({
    ok: true,
    worksheet: formatWorksheet(row, { attemptsUsed: att.used, attemptsRemaining: remainingOf(row, att.used), bestPct: att.bestPct }),
    questions: questionsFor(row, auth.student.student_id).map(publicQuestion),
  }, 200, request, env);
}

export async function handleStudentSubmitWorksheet(request, env, auth, id) {
  const student = auth.student;
  const row = await getStudentWorksheet(env, id, student.class_id);
  if (!row) return notFound(request, env);
  const writable = await assertClassTeacherWritable(student.class_id, request, env);
  if (writable.error) return writable.error;

  const body = await readJsonBody(request, 64 * 1024);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const raw = body.data?.answers;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return errResponse('No answers were sent.', 400, 'INVALID_ANSWERS', request, env);

  const questions = questionsFor(row, student.student_id);
  const answers = {};
  for (const q of questions) {
    const v = raw[q.id];
    if (typeof v === 'number' && Number.isFinite(v)) answers[q.id] = v;
    else if (typeof v === 'string') answers[q.id] = v.slice(0, 100);
  }

  const att = await attemptsOf(env, id, student.student_id);
  if (att.used >= MAX_TRIES_EVER) {
    return errResponse('You have used all your tries on this worksheet.', 409, 'NO_TRIES_LEFT', request, env);
  }
  if (row.max_attempts != null && att.used >= Number(row.max_attempts)) {
    return errResponse('You have used all your tries on this worksheet.', 409, 'NO_TRIES_LEFT', request, env);
  }

  const result = WS.gradeSheet(questions, answers);   // graded here, from the server's own copy of the questions
  const attemptNum = att.used + 1, now = nowMs(env), subId = makeId('wss');
  try {
    await env.DB.prepare(
      `INSERT INTO worksheet_submissions (id, assignment_id, class_id, student_id, attempt_num, answers_json, earned, possible, score_pct, submitted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(subId, id, student.class_id, student.student_id, attemptNum, JSON.stringify(answers), result.earned, result.possible, result.pct, now).run();
  } catch (err) {
    // Two taps at once land on the same try number; the second is refused rather than counted twice.
    if (/UNIQUE/i.test(String(err?.message || err))) return errResponse('That try was already turned in.', 409, 'DUPLICATE_SUBMISSION', request, env);
    throw err;
  }

  const remaining = remainingOf(row, attemptNum);
  const out = {
    ok: true,
    submission: { id: subId, attemptNum, scorePct: result.pct, earned: result.earned, possible: result.possible, submittedAt: now },
    attemptsRemaining: remaining,
  };
  // Which questions were right, and the right answers, are shown only once no tries are left. Before that a
  // student sees just the score, so a retry can't be won by flipping through the choices or copying answers.
  if (remaining === 0) {
    out.results = result.per;
    out.answerKey = {};
    for (const q of questions) out.answerKey[q.id] = { answer: answerText(q), explain: q.explain || '' };
  }
  return jsonResponse(out, 201, request, env);
}
