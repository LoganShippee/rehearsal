// Daily visit counts for rehearsalmusic.com, so the owner can see whether a promo video brought anyone.
// Only rehearsalmusic.com's own server (site/_worker.js) calls this, with the shared VISIT_KEY secret;
// browsers never do, so the site still runs no tracking script. Stored: day, page, link source and a
// count. Nothing about the visitor. Without VISIT_KEY set the route doesn't exist.

import { timingSafeEqual } from './crypto.js';
import { errResponse, jsonResponse, nowMs } from './util.js';

// Short, plain values only, so the table stays small however the route is called.
const PAGE_RE = /^\/[a-z0-9\-/]{0,40}$/;
const SRC_RE = /^[a-z0-9-]{0,20}$/;

export async function handleVisit(request, env) {
  const key = String(env.VISIT_KEY || '');
  if (!key) return errResponse('Not found', 404, 'NOT_FOUND', request, env);
  if (!timingSafeEqual(request.headers.get('X-Visit-Key') || '', key)) {
    return errResponse('Forbidden', 403, 'FORBIDDEN', request, env);
  }
  let body = null;
  try { body = await request.json(); } catch { /* checked below */ }
  const page = String(body?.page || ''), src = String(body?.src || '');
  if (!PAGE_RE.test(page) || !SRC_RE.test(src)) return errResponse('Bad visit', 400, 'BAD_REQUEST', request, env);
  const day = new Date(nowMs(env)).toISOString().slice(0, 10);
  await env.DB.prepare(
    `INSERT INTO visit_counts (day, page, src, n) VALUES (?, ?, ?, 1)
     ON CONFLICT(day, page, src) DO UPDATE SET n = n + 1`
  ).bind(day, page, src).run();
  return jsonResponse({ ok: true }, 200, request, env);
}
