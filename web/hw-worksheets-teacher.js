'use strict';
/* Teacher Homework tab: theory worksheets. Exposes window.HWT_WS for hw-teacher.js:
     HWT_WS.cardHTML(list, ctx)   the "Theory worksheets" card under Assignments
     HWT_WS.act(name, btn, ctx)   open the builder, see results, archive, delete
   ctx = { api, S_STATE, escHtml, formatDateTimeShort, showToast, reload(), writable, online }.
   The builder (and the drawing code it needs) loads only when a teacher opens it. */
(() => {
  const SCRIPTS = ['ws-format.js', 'ws-gens.js', 'ws-gens-rhythm.js', 'ws-gens-pitch.js', 'ws-gens-words.js', 'ws-marks.js', 'ws-grade.js', 'ws-render.js', 'ws-staff-edit.js','ws-print.js', 'ws-saved.js', 'ws-symbols.js', 'ws-suggest.js', 'ws-builder.js'];
  let loading = null;

  function loadAssets() {
    if (loading) return loading;
    const add = href => new Promise((ok, no) => {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; l.onload = ok; l.onerror = no; document.head.appendChild(l);
    });
    const script = src => new Promise((ok, no) => {
      const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s);
    });
    // In order: each file uses the one before it.
    loading = Promise.all([add('ws.css'), add('ws-builder.css'), add('ws-print.css')]).then(() => SCRIPTS.reduce((p, f) => p.then(() => script(f)), Promise.resolve()))
      .catch(e => { loading = null; throw e; });
    return loading;
  }

  function overlay(inner, onClose) {
    document.getElementById('hwt-ws-modal')?.remove();
    const el = document.createElement('div');
    el.id = 'hwt-ws-modal';
    el.className = 'hwt-ws-modal';
    el.innerHTML = `<div class="hwt-ws-box ws-page"><button type="button" class="btn small hwt-ws-close" aria-label="Close">Close</button><div class="hwt-ws-body"></div></div>`;
    document.body.appendChild(el);
    const close = () => { el.remove(); if (onClose) onClose(); };
    el.querySelector('.hwt-ws-close').onclick = close;
    el.addEventListener('click', e => { if (e.target === el) close(); });
    if (inner) el.querySelector('.hwt-ws-body').innerHTML = inner;
    return { el, body: el.querySelector('.hwt-ws-body'), close };
  }

  function cardHTML(list, c) {
    const e = c.escHtml;
    const row = w => {
      const due = w.dueAt ? `Due ${c.formatDateTimeShort(w.dueAt)}` : 'No due date';
      const tries = w.maxAttempts ? `${w.maxAttempts} ${w.maxAttempts === 1 ? 'try' : 'tries'} max` : 'Unlimited tries';
      const done = w.studentsDone ? `${w.studentsDone} turned in · Avg ${w.avgPct}%` : 'Nobody has turned it in yet';
      return `<div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;padding:8px 0;border-top:1px solid rgba(128,128,128,.25)">
        <div><b>${e(w.title)}</b>${w.archivedAt ? ' <span class="muted small">(archived)</span>' : ''}
          <div class="muted small">${e(due)} · ${e(tries)} · ${w.perStudent ? 'Own questions each' : 'Same for everyone'}</div>
          <div class="muted small">${e(done)}</div></div>
        <div class="row">
          <button type="button" class="btn small" data-hwt="ws-results" data-id="${e(w.id)}" ${c.online ? '' : 'disabled'}>Results</button>
          <button type="button" class="btn small" data-hwt="${w.archivedAt ? 'ws-restore' : 'ws-archive'}" data-id="${e(w.id)}" ${c.writable ? '' : 'disabled'}>${w.archivedAt ? 'Restore' : 'Archive'}</button>
          <button type="button" class="btn small danger" data-hwt="ws-delete" data-id="${e(w.id)}" ${c.online ? '' : 'disabled'}>Delete</button>
        </div></div>`;
    };
    return `<div class="card hwt-ws-card">
      <div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
        <h3 style="margin:0">Theory worksheets</h3>
        <button type="button" class="btn small primary" data-hwt="ws-build" ${c.writable ? '' : 'disabled'}>+ Build a worksheet</button>
      </div>
      <div class="muted small">Note names, key signatures, intervals, triads or your own questions. Students answer online and it is graded for them.</div>
      ${list.length ? list.map(row).join('') : '<div class="empty" style="padding:12px 0">No worksheets yet.</div>'}
    </div>`;
  }

  async function openBuilder(c) {
    const cls = c.S_STATE.classes.find(x => x.id === c.S_STATE.selectedClassId);
    const m = overlay('<div class="muted" style="padding:20px">Opening the builder…</div>');
    try { await loadAssets(); } catch (e) { m.body.innerHTML = '<div class="muted" style="padding:20px">Could not load the worksheet builder. Check your connection and try again.</div>'; return; }
    m.body.innerHTML = `<div class="hwt-ws-for muted small">Assigning to <b>${c.escHtml(cls?.name || 'this class')}</b></div><div id="hwt-ws-builder"></div>`;
    WS.builder.mount(m.body.querySelector('#hwt-ws-builder'), {
      onAssign: async payload => {
        const res = await c.api.createWorksheet(c.S_STATE.selectedClassId, payload);
        if (!res?.ok) return { error: res?.error || 'Could not assign this worksheet.' };
        m.close(); c.showToast('Worksheet assigned. Students will see it in their homework.');
        await c.reload();
        return { ok: true };
      },
    });
  }

  async function showResults(id, c) {
    const m = overlay('<div class="muted" style="padding:20px">Loading results…</div>');
    const res = await c.api.worksheetResults(id);
    if (!res?.ok) { m.body.innerHTML = `<div style="padding:20px">${c.escHtml(res?.error || 'Could not load results.')}</div>`; return; }
    const e = c.escHtml, rows = res.students || [];
    m.body.innerHTML = `<h3 style="margin:0 0 4px">${e(res.worksheet.title)}</h3>
      <div class="muted small" style="margin-bottom:10px">${rows.length} student${rows.length === 1 ? '' : 's'} turned it in.</div>
      ${rows.length ? `<table class="hwt-ws-table"><thead><tr><th>Student</th><th>Tries</th><th>Best</th><th>Latest</th><th>Last turned in</th></tr></thead><tbody>${rows.map(s =>
        `<tr><td>${e(s.name)}</td><td>${s.attempts}</td><td>${s.bestPct}%</td><td>${s.lastPct}%</td><td>${e(c.formatDateTimeShort(s.lastAt))}</td></tr>`).join('')}</tbody></table>` : ''}`;
  }

  async function act(name, btn, c) {
    const id = btn.dataset.id;
    if (name === 'ws-build') return openBuilder(c);
    if (name === 'ws-results') return showResults(id, c);
    if (name === 'ws-archive' || name === 'ws-restore') {
      const res = await c.api.updateWorksheet(id, { archived: name === 'ws-archive' });
      if (!res?.ok) { c.showToast(res?.error || 'Could not update this worksheet.'); return; }
      await c.reload();
      c.showToast(name === 'ws-archive' ? 'Worksheet archived. Students no longer see it.' : 'Worksheet restored.');
    } else if (name === 'ws-delete') {
      const w = (c.S_STATE.worksheets || []).find(x => x.id === id);
      if (!confirm(`Permanently delete "${w?.title || 'this worksheet'}" and every student's answers for it?`)) return;
      const res = await c.api.deleteWorksheet(id);
      if (!res?.ok) { c.showToast(res?.error || 'Could not delete this worksheet.'); return; }
      await c.reload();
      c.showToast('Worksheet deleted.');
    }
  }

  window.HWT_WS = { cardHTML, act };
})();
