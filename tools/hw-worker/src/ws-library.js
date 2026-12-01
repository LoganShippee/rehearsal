// The worksheet builder's named drafts and saved-question folders, kept on the teacher's account so they
// follow the teacher to every device. One row per teacher (worksheet_library, migration 0010).
//   GET /api/teacher/worksheet-library -> {data, rev, updatedAt}   (data null / rev 0 when nothing saved yet)
//   PUT /api/teacher/worksheet-library body {data, baseRev} -> {rev, updatedAt}; stale baseRev -> 409 {error:'conflict', rev, data}
// The page merges on a conflict (web/ws-library.js), the same way the settings backup does (teacherdata.js).

import { errResponse, jsonResponse, nowMs, readJsonBody, safeJsonParse } from './util.js';

const MAX_BODY = 1024 * 1024;
const MAX_STORED = 900 * 1024;
export const MAX_DRAFTS = 60;        // tombstones (deleted: true) count too, so a list can't grow forever
export const MAX_FOLDERS = 60;

const isPlain = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// Only the two known lists survive, each item needing a short text id.
export function cleanLibrary(data) {
  if (!isPlain(data)) return { error: 'Expected a library object.' };
  const list = (v, max, what) => {
    if (v === undefined) return [];
    if (!Array.isArray(v)) return null;
    if (v.length > max) return { tooMany: what };
    return v.filter(x => isPlain(x) && typeof x.id === 'string' && x.id.length > 0 && x.id.length <= 40);
  };
  const drafts = list(data.drafts, MAX_DRAFTS, 'drafts'), folders = list(data.folders, MAX_FOLDERS, 'folders');
  if (drafts === null || folders === null) return { error: 'That does not look like a worksheet library.' };
  if (drafts.tooMany || folders.tooMany) return { error: `Too many ${(drafts.tooMany || folders.tooMany)} saved. Delete a few first.` };
  const text = JSON.stringify({ drafts, folders });
  if (text.length > MAX_STORED) return { error: 'Your saved worksheets are too big to keep online. Delete a few first.' };
  return { text };
}

export async function handleGetWsLibrary(request, env, auth) {
  const row = await env.DB.prepare('SELECT data, rev, updated_at FROM worksheet_library WHERE teacher_id = ?').bind(auth.teacher.id).first();
  if (!row) return jsonResponse({ ok: true, data: null, rev: 0, updatedAt: 0 }, 200, request, env);
  return jsonResponse({ ok: true, data: safeJsonParse(row.data, null), rev: Number(row.rev), updatedAt: Number(row.updated_at) }, 200, request, env);
}

export async function handlePutWsLibrary(request, env, auth) {
  const body = await readJsonBody(request, MAX_BODY);
  if (!body.ok) return errResponse(body.error, body.status, 'BAD_REQUEST', request, env);
  const { data, baseRev } = body.data || {};
  if (!Number.isInteger(baseRev) || baseRev < 0) return errResponse('baseRev must be a whole number', 400, 'INVALID_INPUT', request, env);
  const c = cleanLibrary(data);
  if (c.error) return errResponse(c.error, c.error.startsWith('Your saved') ? 413 : 400, 'INVALID_INPUT', request, env);

  const now = nowMs(env), id = auth.teacher.id;
  const r = baseRev === 0
    ? await env.DB.prepare('INSERT INTO worksheet_library (teacher_id, data, rev, updated_at) VALUES (?, ?, 1, ?) ON CONFLICT(teacher_id) DO NOTHING').bind(id, c.text, now).run()
    : await env.DB.prepare('UPDATE worksheet_library SET data = ?, rev = rev + 1, updated_at = ? WHERE teacher_id = ? AND rev = ?').bind(c.text, now, id, baseRev).run();
  if (!(r?.meta?.changes || 0)) {
    const cur = await env.DB.prepare('SELECT data, rev FROM worksheet_library WHERE teacher_id = ?').bind(id).first();
    return jsonResponse({ ok: false, error: 'conflict', code: 'CONFLICT', rev: Number(cur?.rev || 0), data: safeJsonParse(cur?.data, null) }, 409, request, env);
  }
  const row = await env.DB.prepare('SELECT rev, updated_at FROM worksheet_library WHERE teacher_id = ?').bind(id).first();
  return jsonResponse({ ok: true, rev: Number(row.rev), updatedAt: Number(row.updated_at) }, 200, request, env);
}
