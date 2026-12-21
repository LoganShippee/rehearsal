// Theory worksheets: a teacher assigns a worksheet to a class, each student gets their own questions
// (rebuilt from a seed), and the server grades every submission itself. Zero external dependencies.

import { cleanText, corsHeaders, csvCell, errResponse, jsonResponse, makeId, nowMs, readJsonBody, requireOwnedClass, safeJsonParse } from './util.js';
import { assertClassTeacherWritable, assertTeacherWritable } from './billing.js';
import { WS } from './worksheets-core.js';
import { studentMarks } from './marks.js';
import {
  GRADE_POLICIES, LATE_POLICIES, SHOW_ANSWERS, answerText, closedReason, feedbackFor, isLate, isPastDue,
  itemAnalysis, keptScore, keptTry, partLabels, partOf,
} from './worksheets-rules.js';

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
const ARTS = ['a.', 'a>', 'a-', 'a@a'];
function cleanNotation(nt) {
  if (!nt || typeof nt !== 'object') return undefined;
  const out = { clef: ['treble', 'bass', 'alto', 'tenor'].includes(nt.clef) ? nt.clef : 'treble' };
  if (typeof nt.keySig === 'string' && WS.MAJOR_KEYS.includes(nt.keySig)) out.keySig = nt.keySig;
  if (nt.rhythm === true) out.rhythm = true;   // drawn on a one-line rhythm staff (a kept rhythm question)
  if (nt.each === true) out.each = true;   // one note per bar (a lesson's chart of note values)
  if (['2/4', '3/4', '4/4', '5/4', '6/8', '2/2', '3/8', '9/8', '12/8'].includes(nt.time)) out.time = nt.time;   // the staff editor's and the time-signature questions'
  if (typeof nt.mark === 'string' && WS.MARKS && Object.hasOwn(WS.MARKS, nt.mark)) out.mark = nt.mark;   // a symbol picture (ws-marks.js)
  if (Array.isArray(nt.notes)) {
    // Up to 32 notes (the click-to-place staff's limit). Lengths, articulations, ties & slurs follow kept notes.
    const durs = Array.isArray(nt.durs) ? nt.durs : null, keptDurs = [];
    const rawArts = Array.isArray(nt.arts) ? nt.arts : null, keptArts = [];
    const groups = [], remap = {};
    nt.notes.slice(0, 32).forEach((g, i) => {
      const notes = Array.isArray(g) ? g.slice(0, 6).map(cleanNote).filter(Boolean) : [];
      if (!notes.length) return;
      remap[i] = groups.length;
      groups.push(notes);
      keptDurs.push(durs && /^(w|h|q|8|16)d?r?$/.test(durs[i]) ? durs[i] : 'w');
      keptArts.push(rawArts && ARTS.includes(rawArts[i]) ? rawArts[i] : '');
    });
    if (groups.length) {
      out.notes = groups;
      if (durs) out.durs = keptDurs;
      if (rawArts && keptArts.some(Boolean)) out.arts = keptArts;
      ['ties', 'slurs'].forEach(k => {
        if (!Array.isArray(nt[k])) return;
        const clean = [...new Set(nt[k].filter(x => Number.isInteger(x) && (x in remap) && ((x + 1) in remap)).map(x => remap[x]))]
          .filter(i => i >= 0 && i < groups.length - 1).sort((a, b) => a - b);
        if (clean.length) out[k] = clean;
      });
    }
  }
  return out;
}

// A lesson part: words that explain the idea, and up to 3 staff examples, each note optionally labeled
// ("E", "1", "M3"). It isn't a question, so it has no answer and no points.
function cleanLesson(raw, id, i) {
  const title = cleanText(raw.title, 100), text = typeof raw.text === 'string' ? raw.text.replace(/\r/g, '').slice(0, 1500).trim() : '';
  if (!title && !text) return { error: `Part ${i + 1} (a lesson) needs some words.` };
  const examples = (Array.isArray(raw.examples) ? raw.examples : []).slice(0, 3).map(x => {
    // A drawn diagram (web/ws-diagrams.js) in place of a staff: only the name of a diagram we have, and a caption.
    if (x && typeof x.diagram === 'string' && WS.DIAGRAMS && Object.hasOwn(WS.DIAGRAMS, x.diagram)) {
      const cap = cleanText(x.caption, 200);
      return cap ? { diagram: x.diagram, caption: cap } : { diagram: x.diagram };
    }
    const notation = cleanNotation(x && x.notation);
    if (!notation) return null;
    // Labels follow the notes cleanNotation kept, so dropping a bad note doesn't shift the rest onto the wrong notes.
    const kept = (Array.isArray(x.notation.notes) ? x.notation.notes.slice(0, 32) : []).map((g, k) => Array.isArray(g) && g.slice(0, 6).some(cleanNote) ? k : -1).filter(k => k >= 0);
    if (Array.isArray(x.notation.labels) && notation.notes) notation.labels = kept.slice(0, notation.notes.length).map(k => cleanText(x.notation.labels[k], 12));
    const caption = cleanText(x.caption, 200);
    return caption ? { notation, caption } : { notation };
  }).filter(Boolean);
  return { block: { id, type: 'lesson', title, text, examples } };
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
  if (raw.type === 'lesson') return cleanLesson(raw, id, i);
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
  // gv 2 = no repeated questions within a set (see WS.noRepeats). gv 3 = answers spread out, bigger pools and fairer
  // choices (see ws-gens*.js, o.gv). Sheets saved before them stay as they were, so assigned homework never changes.
  const sheet = raw.gv === 3 ? { v: 1, gv: 3, blocks } : raw.gv === 2 ? { v: 1, gv: 2, blocks } : { v: 1, blocks };
  const problems = WS.validate(sheet);
  if (problems.length) return { error: problems[0] };
  const made = WS.expand(sheet, 'check');
  if (!made.length && !blocks.some(b => b.type === 'lesson')) return { error: 'These settings make no questions. Try different options.' };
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
  if (b.lead) q.lead = b.lead;   // a lesson shown above this question (teaching, never the answer)
  return q;
}
function formatWorksheet(row, extra = {}) {
  return {
    id: row.id, classId: row.class_id, title: row.title, instructions: row.instructions || '',
    perStudent: !!Number(row.per_student),
    dueAt: row.due_at != null ? Number(row.due_at) : null,
    maxAttempts: row.max_attempts != null ? Number(row.max_attempts) : null,
    showAnswers: SHOW_ANSWERS.includes(row.show_answers) ? row.show_answers : 'last_try',
    latePolicy: LATE_POLICIES.includes(row.late_policy) ? row.late_policy : 'accept',
    gradePolicy: GRADE_POLICIES.includes(row.grade_policy) ? row.grade_policy : 'best',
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
  // Unknown values are refused rather than guessed, so a typo never quietly shows students the answers.
  const pick = (v, list, key, words) => {
    if (v === undefined) return '';
    if (!list.includes(v)) return words;
    out[key] = v; return '';
  };
  const bad = pick(d.showAnswers, SHOW_ANSWERS, 'show_answers', 'Pick when students see the answers.') ||
    pick(d.latePolicy, LATE_POLICIES, 'late_policy', 'Pick what happens after the due date.') ||
    pick(d.gradePolicy, GRADE_POLICIES, 'grade_policy', 'Pick which try counts.');
  if (bad) return { error: bad };
  return { out };
}

// Every try at a worksheet in one class (Test Student left out unless asked), grouped as worksheet -> student -> tries.
async function triesByWorksheet(env, classId, { onlyId = null, withTest = false, withAnswers = false } = {}) {
  const rows = await env.DB.prepare(
    `SELECT s.assignment_id, s.student_id, s.attempt_num, s.score_pct, s.submitted_at${withAnswers ? ', s.answers_json' : ''}
     FROM worksheet_submissions s JOIN students st ON st.id = s.student_id ${withTest ? '' : 'AND st.is_test = 0'}
     WHERE s.class_id = ? ${onlyId ? 'AND s.assignment_id = ?' : ''}
     ORDER BY s.attempt_num`
  ).bind(...(onlyId ? [classId, onlyId] : [classId])).all();
  const out = new Map();
  for (const r of rows?.results || []) {
    let w = out.get(r.assignment_id); if (!w) out.set(r.assignment_id, (w = new Map()));
    let t = w.get(r.student_id); if (!t) w.set(r.student_id, (t = []));
    t.push(r);
  }
  return out;
}

// Each student's counting score, whether they turned it in late, and the class average, for one worksheet.
function summarize(row, byStudent) {
  let sum = 0, n = 0, late = 0;
  const students = new Map();
  for (const [sid, tries] of byStudent || []) {
    const kept = keptScore(tries, row.grade_policy), wasLate = isLate(row, tries[0].submitted_at);
    students.set(sid, { tries, kept, late: wasLate });
    sum += kept; n++; if (wasLate) late++;
  }
  return { students, done: n, late, avgPct: n ? Math.round(sum / n) : null };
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
  const base = { title: '', instructions: '', due_at: null, max_attempts: null, published: 1, show_answers: 'last_try', late_policy: 'accept', grade_policy: 'best' };
  const s = cleanSettings(d, base);
  if (s.error) return errResponse(s.error, 400, 'INVALID_SETTINGS', request, env);
  if (!s.out.title) return errResponse('Give the worksheet a name.', 400, 'INVALID_TITLE', request, env);
  const made = await insertWorksheet(env, classId, auth.teacher.id, { ...s.out, per_student: d.perStudent === false ? 0 : 1, sheet_json: cleaned.json });
  if (made.error) return errResponse(made.error, 409, 'WORKSHEET_LIMIT_REACHED', request, env);
  return jsonResponse({ ok: true, worksheet: formatWorksheet(made.row, { questionCount: cleaned.questionCount }) }, 201, request, env);
}

async function insertWorksheet(env, classId, teacherId, f) {
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM worksheet_assignments WHERE class_id = ?').bind(classId).first();
  if (Number(count?.n || 0) >= MAX_WORKSHEETS_PER_CLASS) return { error: `That class already has ${MAX_WORKSHEETS_PER_CLASS} worksheets. Delete one to add another.` };
  const now = nowMs(env);
  const row = {
    id: makeId('wsa'), class_id: classId, teacher_id: teacherId, title: f.title, instructions: f.instructions || '', sheet_json: f.sheet_json,
    per_student: f.per_student, due_at: f.due_at ?? null, max_attempts: f.max_attempts ?? null, published: f.published ?? 1,
    show_answers: f.show_answers, late_policy: f.late_policy, grade_policy: f.grade_policy, archived_at: null, created_at: now, updated_at: now,
  };
  await env.DB.prepare(
    `INSERT INTO worksheet_assignments (id, class_id, teacher_id, title, instructions, sheet_json, per_student, due_at, max_attempts, published,
       show_answers, late_policy, grade_policy, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(row.id, classId, teacherId, row.title, row.instructions, row.sheet_json, row.per_student, row.due_at, row.max_attempts, row.published,
    row.show_answers, row.late_policy, row.grade_policy, now, now).run();
  return { row };
}

// The whole worksheet, for "Open a copy in the builder" and looking it over (teacher only).
export async function handleGetWorksheet(request, env, auth, id) {
  const row = await getOwnedWorksheet(env, id, auth.teacher.id);
  if (!row) return notFound(request, env);
  const sheet = safeJsonParse(row.sheet_json, null);
  return jsonResponse({ ok: true, worksheet: formatWorksheet(row), sheet }, 200, request, env);
}

// Assign a copy to another of the teacher's classes, with the same questions and settings (and a new due date if given).
export async function handleCopyWorksheet(request, env, auth, id) {
  const blocked = assertTeacherWritable(auth.teacher, request, env);
  if (blocked) return blocked;
  const row = await getOwnedWorksheet(env, id, auth.teacher.id);
  if (!row) return notFound(request, env);
  const body = await readJsonBody(request);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const d = body.data || {};
  const classId = cleanText(d.classId, 64);
  const { error: clsErr } = await requireOwnedClass(request, env, classId, auth.teacher.id, { activeOnly: true });
  if (clsErr) return clsErr;
  const s = cleanSettings({ dueAt: d.dueAt }, { ...row, published: 1 });
  if (s.error) return errResponse(s.error, 400, 'INVALID_SETTINGS', request, env);
  const made = await insertWorksheet(env, classId, auth.teacher.id, s.out);
  if (made.error) return errResponse(made.error, 409, 'WORKSHEET_LIMIT_REACHED', request, env);
  return jsonResponse({ ok: true, worksheet: formatWorksheet(made.row) }, 201, request, env);
}

export async function handleListClassWorksheets(request, env, auth, classId) {
  const { error: clsErr } = await requireOwnedClass(request, env, classId, auth.teacher.id);
  if (clsErr) return clsErr;
  const includeArchived = new URL(request.url).searchParams.get('includeArchived') === '1';
  const rows = await env.DB.prepare(
    `SELECT * FROM worksheet_assignments WHERE class_id = ? ${includeArchived ? '' : 'AND archived_at IS NULL'} ORDER BY created_at DESC`
  ).bind(classId).all();
  // The class average uses each real student's counting score (best, last or average, as the teacher picked).
  const tries = await triesByWorksheet(env, classId);
  const list = (rows?.results || []).map(r => {
    const s = summarize(r, tries.get(r.id));
    return formatWorksheet(r, { studentsDone: s.done, avgPct: s.avgPct, lateCount: s.late });
  });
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
  // A student who used every try may have seen the answers; warn unless the teacher explicitly confirms reopening.
  const oldMax = existing.max_attempts != null ? Number(existing.max_attempts) : null;
  const newMax = s.out.max_attempts != null ? Number(s.out.max_attempts) : null;
  if (oldMax != null && (newMax == null || newMax > oldMax) && !d.allowAfterAnswers) {
    const done = await env.DB.prepare(
      // Test Student doesn't count: a teacher trying it out shouldn't lock the setting for the class.
      `SELECT COUNT(*) AS n FROM (SELECT s.student_id FROM worksheet_submissions s JOIN students st ON st.id = s.student_id AND st.is_test = 0
         WHERE s.assignment_id = ? GROUP BY s.student_id HAVING COUNT(*) >= ?)`
    ).bind(id, oldMax).first();
    if (Number(done?.n || 0) > 0) {
      return errResponse('Some students already used every try and saw the answers. Confirm to raise tries anyway.', 409, 'TRIES_LOCKED', request, env);
    }
  }
  const archivedAt = d.archived !== undefined ? (d.archived ? (existing.archived_at || nowMs(env)) : null) : (existing.archived_at ?? null);
  const now = nowMs(env);
  await env.DB.prepare(
    `UPDATE worksheet_assignments SET title = ?, instructions = ?, due_at = ?, max_attempts = ?, published = ?, archived_at = ?,
       show_answers = ?, late_policy = ?, grade_policy = ?, updated_at = ? WHERE id = ?`
  ).bind(s.out.title, s.out.instructions, s.out.due_at ?? null, s.out.max_attempts ?? null, s.out.published, archivedAt,
    s.out.show_answers || 'last_try', s.out.late_policy || 'accept', s.out.grade_policy || 'best', now, id).run();
  return jsonResponse({ ok: true, worksheet: formatWorksheet({ ...existing, ...s.out, archived_at: archivedAt, updated_at: now }) }, 200, request, env);
}

// Allowed even in read-only mode: a teacher can always delete their own data.
export async function handleDeleteWorksheet(request, env, auth, id) {
  const existing = await getOwnedWorksheet(env, id, auth.teacher.id);
  if (!existing) return notFound(request, env);
  await env.DB.prepare('DELETE FROM worksheet_submissions WHERE assignment_id = ?').bind(id).run();
  await env.DB.prepare('DELETE FROM worksheet_assignments WHERE id = ?').bind(id).run();
  await env.DB.prepare('DELETE FROM grade_marks WHERE item_id = ?').bind(id).run().catch(() => null);   // marks have no foreign key to worksheets
  return jsonResponse({ ok: true, deleted: true, id }, 200, request, env);
}

// The class's results for one worksheet: every student on the roster (so the missing ones show), their counting
// score, tries and whether it was late, plus how the class did on each part (and each question when shared).
async function buildResults(env, row) {
  const roster = await env.DB.prepare(
    `SELECT id, display_name, part, is_test FROM students WHERE class_id = ? AND archived_at IS NULL ORDER BY is_test, sort_order IS NULL, sort_order, LOWER(display_name)`
  ).bind(row.class_id).all();
  const tries = (await triesByWorksheet(env, row.class_id, { onlyId: row.id, withTest: true, withAnswers: true })).get(row.id) || new Map();
  const sheet = safeJsonParse(row.sheet_json, { blocks: [] });
  const graded = [], students = [];
  let sum = 0, n = 0, late = 0;
  for (const st of roster?.results || []) {
    const list = tries.get(st.id) || [];
    const e = { studentId: st.id, name: st.display_name, part: st.part || '', isTest: !!Number(st.is_test), attempts: list.length,
      keptPct: null, bestPct: null, lastPct: null, lastAt: null, late: false, parts: {} };
    if (list.length) {
      const kept = keptTry(list, row.grade_policy), last = list[list.length - 1];
      Object.assign(e, { keptPct: keptScore(list, row.grade_policy), bestPct: keptScore(list, 'best'), lastPct: Number(last.score_pct),
        lastAt: Number(last.submitted_at), late: isLate(row, list[0].submitted_at) });
      const questions = questionsFor(row, st.id), answers = safeJsonParse(kept.answers_json, {}) || {};
      // Each part's score for this student (for the CSV), from the try that counts.
      for (const q of questions) {
        const p = e.parts[partOf(q.id)] || (e.parts[partOf(q.id)] = { right: 0, total: 0 });
        p.total++; if (WS.gradeBlock(q, answers[q.id])) p.right++;
      }
      if (!e.isTest) { graded.push({ questions, answers }); sum += e.keptPct; n++; if (e.late) late++; }
    }
    students.push(e);
  }
  const items = itemAnalysis(sheet, graded, !Number(row.per_student));
  const questionCount = WS.expand(sheet, 'count').length;
  return {
    worksheet: formatWorksheet(row, { questionCount }),
    summary: { students: students.filter(s => !s.isTest).length, done: n, late, avgPct: n ? Math.round(sum / n) : null },
    students, parts: items.parts, questions: items.questions,
  };
}

export async function handleWorksheetResults(request, env, auth, id) {
  const existing = await getOwnedWorksheet(env, id, auth.teacher.id);
  if (!existing) return notFound(request, env);
  return jsonResponse({ ok: true, ...(await buildResults(env, existing)) }, 200, request, env);
}

// One student's questions and every try: what they answered, whether it was right, and the right answer.
export async function handleWorksheetStudent(request, env, auth, id, studentId) {
  const row = await getOwnedWorksheet(env, id, auth.teacher.id);
  if (!row) return notFound(request, env);
  const st = await env.DB.prepare('SELECT id, display_name FROM students WHERE id = ? AND class_id = ?').bind(studentId, row.class_id).first();
  if (!st) return errResponse('Student not found.', 404, 'STUDENT_NOT_FOUND', request, env);
  const rows = await env.DB.prepare(
    'SELECT id, attempt_num, answers_json, earned, possible, score_pct, submitted_at FROM worksheet_submissions WHERE assignment_id = ? AND student_id = ? ORDER BY attempt_num'
  ).bind(id, studentId).all();
  const questions = questionsFor(row, studentId);
  const attempts = (rows?.results || []).map(r => {
    const answers = safeJsonParse(r.answers_json, {}) || {}, per = {};
    for (const q of questions) per[q.id] = WS.gradeBlock(q, answers[q.id]);
    return { id: r.id, attemptNum: Number(r.attempt_num), scorePct: Number(r.score_pct), earned: Number(r.earned), possible: Number(r.possible),
      submittedAt: Number(r.submitted_at), late: isLate(row, r.submitted_at), answers, per };
  });
  return jsonResponse({
    ok: true, worksheet: formatWorksheet(row), student: { id: st.id, name: st.display_name },
    keptPct: keptScore(rows?.results || [], row.grade_policy), parts: partLabels(safeJsonParse(row.sheet_json, { blocks: [] })),
    // The teacher sees the answers (students only get them when the worksheet's settings say so).
    questions: questions.map(q => ({ ...publicQuestion(q), answer: q.answer, answerText: answerText(q), explain: q.explain || '' })),
    attempts,
  }, 200, request, env);
}

// Reset all tries for one student on a worksheet so they can redo it fresh.
// Allowed even in read-only mode (deleting own data).
export async function handleDeleteWorksheetStudentSubmissions(request, env, auth, id, studentId) {
  const row = await getOwnedWorksheet(env, id, auth.teacher.id);
  if (!row) return notFound(request, env);
  const st = await env.DB.prepare('SELECT id FROM students WHERE id = ? AND class_id = ?').bind(studentId, row.class_id).first();
  if (!st) return errResponse('Student not found.', 404, 'STUDENT_NOT_FOUND', request, env);
  const res = await env.DB.prepare('DELETE FROM worksheet_submissions WHERE assignment_id = ? AND student_id = ?').bind(id, studentId).run();
  return jsonResponse({ ok: true, deleted: true, worksheetId: id, studentId, count: Number(res?.meta?.changes || 0) }, 200, request, env);
}

// Delete a single worksheet try (e.g. if a student accidentally submitted early).
export async function handleDeleteWorksheetSubmission(request, env, auth, id, subId) {
  const row = await getOwnedWorksheet(env, id, auth.teacher.id);
  if (!row) return notFound(request, env);
  const existing = await env.DB.prepare(
    'SELECT id FROM worksheet_submissions WHERE id = ? AND assignment_id = ?'
  ).bind(subId, id).first();
  if (!existing) return errResponse('Submission not found.', 404, 'SUBMISSION_NOT_FOUND', request, env);
  await env.DB.prepare('DELETE FROM worksheet_submissions WHERE id = ? AND assignment_id = ?').bind(subId, id).run();
  return jsonResponse({ ok: true, deleted: true, worksheetId: id, submissionId: subId }, 200, request, env);
}

// The results as a spreadsheet: one row per student, with each part's score from the try that counts.
export async function handleWorksheetResultsCsv(request, env, auth, id) {
  const row = await getOwnedWorksheet(env, id, auth.teacher.id);
  if (!row) return notFound(request, env);
  const r = await buildResults(env, row);
  const fmt = ms => (ms ? new Date(ms).toISOString().replace('T', ' ').slice(0, 16) : '');
  const keptWord = { best: 'Best try', last: 'Last try', avg: 'Average of tries' }[r.worksheet.gradePolicy];
  const lines = [['Student', 'Part', 'Status', 'Tries', `Score (%) — ${keptWord}`, 'Best (%)', 'Latest (%)', 'Last turned in (UTC)',
    ...r.parts.map(p => `${p.label} (%)`)].map(csvCell).join(',')];
  for (const s of r.students.filter(x => !x.isTest)) {
    const status = !s.attempts ? 'Not turned in' : s.late ? 'Late' : 'Turned in';
    lines.push([s.name, s.part, status, s.attempts, s.keptPct ?? '', s.bestPct ?? '', s.lastPct ?? '', fmt(s.lastAt),
      ...r.parts.map(p => { const x = s.parts[p.id]; return x && x.total ? Math.round(x.right * 100 / x.total) : ''; })].map(csvCell).join(','));
  }
  lines.push('');
  lines.push(['Class', '', `${r.summary.done} of ${r.summary.students} turned in`, '', r.summary.avgPct ?? '', '', '', '',
    ...r.parts.map(p => (p.total ? Math.round(p.right * 100 / p.total) : ''))].map(csvCell).join(','));
  const safe = String(row.title || 'worksheet').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'worksheet';
  return new Response(`${lines.join('\r\n')}\r\n`, {
    status: 200,
    headers: { ...corsHeaders(request, env), 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${safe}-results.csv"`, 'Cache-Control': 'no-store' },
  });
}

// For the class gradebook: the class's worksheets as columns, and each student's counting score.
// Returns { columns: [...], cell(studentId, worksheetId) -> { score, attempts, late, submittedAt } | null }.
export async function worksheetGradebook(env, classId, onlyId = null) {
  const rows = await env.DB.prepare(
    `SELECT * FROM worksheet_assignments WHERE class_id = ? AND archived_at IS NULL ${onlyId ? 'AND id = ?' : ''} ORDER BY COALESCE(due_at, created_at)`
  ).bind(...(onlyId ? [classId, onlyId] : [classId])).all().catch(() => null);   // an older database without worksheets: none
  const list = rows?.results || [];
  const tries = list.length ? await triesByWorksheet(env, classId, { onlyId }) : new Map();
  const sums = new Map(list.map(r => [r.id, summarize(r, tries.get(r.id))]));
  return {
    columns: list.map(r => ({ id: r.id, title: r.title, type: 'worksheet', mode: null, dueAt: r.due_at, maxAttempts: r.max_attempts,
      gradePolicy: r.grade_policy || 'best', published: !!Number(r.published), sortAt: Number(r.due_at ?? r.created_at) })),
    cell(studentId, wsId) {
      const s = sums.get(wsId)?.students.get(studentId);
      if (!s) return null;
      return { score: s.kept, attempts: s.tries.length, late: s.late, submittedAt: Number(s.tries[s.tries.length - 1].submitted_at) };
    },
  };
}

// ---------- student (the class always comes from the sign-in, never from the URL)
async function getStudentWorksheet(env, id, classId) {
  return env.DB.prepare('SELECT * FROM worksheet_assignments WHERE id = ? AND class_id = ? AND published = 1 AND archived_at IS NULL').bind(id, classId).first();
}
async function attemptsOf(env, assignmentId, studentId) {
  const rows = await env.DB.prepare(
    'SELECT attempt_num, score_pct, submitted_at, answers_json FROM worksheet_submissions WHERE assignment_id = ? AND student_id = ? ORDER BY attempt_num'
  ).bind(assignmentId, studentId).all();
  const list = rows?.results || [];
  const maxAttemptNum = list.length ? Math.max(...list.map(r => Number(r.attempt_num))) : 0;
  return { list, used: list.length, maxAttemptNum, bestPct: keptScore(list, 'best'), last: list[list.length - 1] || null };
}
// null means unlimited, until the MAX_TRIES_EVER safety cap is reached.
const remainingOf = (row, used) => (row.max_attempts != null ? Math.max(0, Number(row.max_attempts) - used) : (used >= MAX_TRIES_EVER ? 0 : null));

// What a student's worksheet card and screen say about their tries: counting score, late, closed and why.
function studentState(row, tries, now) {
  const used = tries.length, remaining = remainingOf(row, used), closed = closedReason(row, used, now, MAX_TRIES_EVER);
  return {
    attemptsUsed: used, attemptsRemaining: remaining, bestPct: keptScore(tries, 'best'), scorePct: keptScore(tries, row.grade_policy),
    late: used ? isLate(row, tries[0].submitted_at) : false, pastDue: isPastDue(row, now), closed: !!closed, closedReason: closed,
    answersShown: used ? feedbackFor(row, remaining, now).key : false,
  };
}

// The last try, marked as far as the settings allow, so a student coming back sees where they stand.
function reviewOf(row, questions, last, remaining, now) {
  if (!last) return null;
  const fb = feedbackFor(row, remaining, now), answers = safeJsonParse(last.answers_json, {}) || {};
  const out = { attemptNum: Number(last.attempt_num), scorePct: Number(last.score_pct), answers };
  if (fb.marks) { out.results = Object.fromEntries(questions.map(q => [q.id, WS.gradeBlock(q, answers[q.id])])); out.hints = WS.hintsFor(questions, answers); }
  if (fb.key) out.answerKey = Object.fromEntries(questions.map(q => [q.id, { answer: answerText(q), explain: q.explain || '' }]));
  return out;
}

export async function handleStudentListWorksheets(request, env, auth) {
  const rows = await env.DB.prepare(
    `SELECT * FROM worksheet_assignments WHERE class_id = ? AND published = 1 AND archived_at IS NULL ORDER BY created_at DESC`
  ).bind(auth.student.class_id).all();
  const subs = await env.DB.prepare(
    `SELECT assignment_id, attempt_num, score_pct, submitted_at FROM worksheet_submissions WHERE student_id = ? ORDER BY attempt_num`
  ).bind(auth.student.student_id).all();
  const mine = new Map();
  for (const r of subs?.results || []) { if (!mine.has(r.assignment_id)) mine.set(r.assignment_id, []); mine.get(r.assignment_id).push(r); }
  const now = nowMs(env);
  const marks = await studentMarks(env, auth.student.student_id, auth.student.class_id);
  const list = (rows?.results || []).map(r => ({
    ...formatWorksheet(r, studentState(r, mine.get(r.id) || [], now)), mark: null, markScorePct: null, ...marks.get(r.id),
  }));
  return jsonResponse({ ok: true, worksheets: list }, 200, request, env);
}

export async function handleStudentGetWorksheet(request, env, auth, id) {
  const row = await getStudentWorksheet(env, id, auth.student.class_id);
  if (!row) return notFound(request, env);
  const sheet = safeJsonParse(row.sheet_json, null);
  const att = await attemptsOf(env, id, auth.student.student_id), now = nowMs(env);
  const state = studentState(row, att.list, now), questions = sheet ? WS.expand(sheet, seedFor(row, auth.student.student_id)) : [];
  return jsonResponse({
    ok: true,
    worksheet: formatWorksheet(row, state),
    questions: questions.map(publicQuestion),
    trailingLessons: WS.trailingLessons ? WS.trailingLessons(sheet) : [],
    review: reviewOf(row, questions, att.last, state.attemptsRemaining, now),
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

  const att = await attemptsOf(env, id, student.student_id), now = nowMs(env);
  const closed = closedReason(row, att.used, now, MAX_TRIES_EVER);
  if (closed) return errResponse(closed, 409, att.used >= MAX_TRIES_EVER || (row.max_attempts != null && att.used >= Number(row.max_attempts)) ? 'NO_TRIES_LEFT' : 'WORKSHEET_CLOSED', request, env);

  const result = questions.length ? WS.gradeSheet(questions, answers) : { earned: 0, possible: 0, pct: 100, per: {} };   // lesson-only handouts mark as 100% completed
  const attemptNum = att.maxAttemptNum + 1, subId = makeId('wss');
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
  const tries = att.list.concat({ attempt_num: attemptNum, score_pct: result.pct, submitted_at: now });
  const out = {
    ok: true,
    submission: { id: subId, attemptNum, scorePct: result.pct, earned: result.earned, possible: result.possible, submittedAt: now, late: isLate(row, now) },
    attemptsRemaining: remaining,
    worksheet: formatWorksheet(row, studentState(row, tries, now)),
  };
  // Which questions were right, and the right answers, follow the teacher's "Show answers" setting (worksheets-rules.js).
  // By default a student sees just the score until their last try, so a retry can't be won by copying answers.
  const fb = feedbackFor(row, remaining, now);
  if (fb.marks) { out.results = result.per; out.hints = WS.hintsFor(questions, answers); }   // why a wrong choice was wrong (gv 3 sets)
  if (fb.key) {
    out.answerKey = {};
    for (const q of questions) out.answerKey[q.id] = { answer: answerText(q), explain: q.explain || '' };
  }
  return jsonResponse(out, 201, request, env);
}
