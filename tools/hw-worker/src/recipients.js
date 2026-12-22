// Who a recording assignment is for, kept in its config:
//   targetGroup 'all' | 'winds' | 'percussion' | 'parts' (targetParts: names) | 'students' (targetStudents: ids)
// The server enforces the last two: nobody else can list, open or turn in the work. Winds and percussion are
// still sorted by the student page (it knows which instruments are percussion), as before.
// Students never receive the lists themselves (publicConfig), so no one sees who else was chosen.

import { cleanText, safeJsonParse } from './util.js';

const MAX_PARTS = 60;
const MAX_STUDENTS = 500;
const norm = s => String(s || '').trim().toLowerCase();

// Tidies the lists on a config being saved (changes cfg). Returns an error message, or '' when fine.
export function cleanRecipients(cfg) {
  const group = cfg.targetGroup;
  const list = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string') : []);
  const parts = [...new Map(list(cfg.targetParts).map(p => cleanText(p, 80)).filter(Boolean).map(p => [norm(p), p])).values()];
  const students = [...new Set(list(cfg.targetStudents).map(s => cleanText(s, 64)).filter(Boolean))];
  delete cfg.targetParts;
  delete cfg.targetStudents;
  if (group === 'parts') {
    if (!parts.length || parts.length > MAX_PARTS) return 'Choose at least one part for this assignment.';
    cfg.targetParts = parts;
  }
  if (group === 'students') {
    if (!students.length || students.length > MAX_STUDENTS) return 'Choose at least one student for this assignment.';
    cfg.targetStudents = students;
  }
  return '';
}

// Keeps only chosen students who are in this class. Returns { config } or { error }.
export async function keepClassStudents(env, config, classId) {
  if (config.targetGroup !== 'students') return { config };
  const res = await env.DB.prepare('SELECT id FROM students WHERE class_id = ?').bind(classId).all();
  const inClass = new Set((res?.results || []).map(r => r.id));
  const targetStudents = config.targetStudents.filter(id => inClass.has(id));
  if (!targetStudents.length) return { error: 'None of the chosen students are in this class.' };
  return { config: { ...config, targetStudents } };
}

// An app from before this feature turns "chosen parts/students" into "everyone" when it saves an edit. Newer apps
// send knowsRecipients; without it, an assignment that was private keeps its list.
export function keepOldAppRecipients(newConfig, savedConfig, knowsRecipients) {
  const { targetGroup, targetParts, targetStudents } = savedConfig || {};
  if (knowsRecipients || !['parts', 'students'].includes(targetGroup)) return newConfig;
  return { ...newConfig, targetGroup, targetParts, targetStudents };
}

// student is the signed-in student's row. The built-in Test Student sees everything the teacher made.
export function isRecipient(config, student) {
  const group = config?.targetGroup;
  if (Number(student?.is_test)) return true;
  if (group === 'students') return (config.targetStudents || []).includes(student.student_id);
  if (group === 'parts') return !!norm(student.part) && (config.targetParts || []).some(p => norm(p) === norm(student.part));
  return true;
}

// Someone taken off the list keeps work they already started, turned in, or were marked on.
export async function mayOpen(env, assignment, student) {
  if (isRecipient(safeJsonParse(assignment.config_json, {}), student)) return true;
  for (const sql of [
    'SELECT 1 AS n FROM submissions WHERE assignment_id = ? AND student_id = ? LIMIT 1',
    'SELECT 1 AS n FROM attempt_starts WHERE assignment_id = ? AND student_id = ? LIMIT 1',
    'SELECT 1 AS n FROM grade_marks WHERE item_id = ? AND student_id = ? LIMIT 1',
  ]) {
    if (await env.DB.prepare(sql).bind(assignment.id, student.student_id).first().catch(() => null)) return true;
  }
  return false;
}

export function publicConfig(config) {
  if (!config || typeof config !== 'object') return config;
  const { targetParts, targetStudents, ...rest } = config;
  return rest;
}
