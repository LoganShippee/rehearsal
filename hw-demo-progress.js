'use strict';
/* Rehearsal Online Homework, Local Preview only: stand-in for GET/PUT /api/student/progress/:kind.
   Lazy-loaded by hw-progress.js. Same merge rules as tools/hw-worker/src/progress.js. */
(function () {
  const KINDS = ['rhythm_rush', 'sight_reading'];
  const storeKey = (id, kind) => `rehearsal-hw-demo-progress:${id}:${kind}`;
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);

  function maxMap(a, b, pick) {
    const out = {};
    for (const src of [a, b]) {
      if (!isObj(src)) continue;
      for (const k of Object.keys(src)) out[k] = k in out ? pick(out[k], src[k]) : src[k];
    }
    return out;
  }

  function merge(kind, a, b) {
    a = isObj(a) ? a : {};
    b = isObj(b) ? b : {};
    const newer = num(b.savedAt) >= num(a.savedAt) ? b : a;
    const out = { ...(newer === b ? a : b), ...newer };
    if (kind === 'rhythm_rush') {
      out.stars = maxMap(a.stars, b.stars, (x, y) => Math.max(num(x), num(y)));
      out.bestByCat = maxMap(a.bestByCat, b.bestByCat, (x, y) => (num(y?.score) > num(x?.score) ? y : x));
      out.coopPortals = Math.max(num(a.coopPortals), num(b.coopPortals)) || undefined;
    }
    if ('level' in a || 'level' in b) out.level = Math.max(num(a.level), num(b.level));
    for (const k of ['unlocks', 'unlocked']) {
      if (Array.isArray(a[k]) || Array.isArray(b[k])) out[k] = [...new Set([...(a[k] || []), ...(b[k] || [])])];
    }
    out.savedAt = Math.max(num(a.savedAt), num(b.savedAt));
    return out;
  }

  window.HW_DEMO_PROGRESS = {
    merge,
    request(method, kind, studentId, progress) {
      if (!KINDS.includes(kind)) return null;
      let stored = null;
      try { stored = JSON.parse(localStorage.getItem(storeKey(studentId, kind)) || 'null'); } catch { }
      if (method === 'GET') return { ok: true, kind, progress: stored, updatedAt: 0 };
      const merged = merge(kind, stored, progress);
      try { localStorage.setItem(storeKey(studentId, kind), JSON.stringify(merged)); } catch { }
      return { ok: true, kind, progress: merged, updatedAt: Date.now() };
    },
  };
})();
