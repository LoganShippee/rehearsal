'use strict';
/* Teacher Homework tab: theory worksheets. Exposes window.HWT_WS for hw-teacher.js:
     HWT_WS.cardHTML(list, ctx)   the "Theory worksheets" card under Assignments
     HWT_WS.act(name, btn, ctx)   open the builder, results (hw-worksheets-results.js), settings, copy, archive, delete
     HWT_WS.openStarter(ctx, key) the builder from outside the tab (the drawer's starters, Setup → Resources)
   ctx = { api, S_STATE, escHtml, formatDateTimeShort, showToast, reload(), writable, online }
   (cardHTML also gets rosterCount, for "Turned in: 3 of 8"; its "Copy link" button is handled by hw-teacher.js).
   The builder (and the drawing code it needs) loads only when a teacher opens it. */
(() => {
  const SCRIPTS = ['ws-format.js', 'ws-gens.js', 'ws-gens-rhythm.js', 'ws-gens-pitch.js', 'ws-gens-words.js', 'ws-marks.js', 'notation-glyphs.js', 'ws-diagrams.js', 'ws-grade.js', 'ws-render.js', 'ws-staff-edit.js','ws-print.js',
    'ws-library.js', 'ws-saved.js', 'ws-symbols.js', 'ws-suggest.js', 'ws-lessons.js', 'ws-starters.js', 'ws-builder.js', 'hw-worksheets-results.js'];
  let loading = null;

  function loadAssets() {
    if (loading) return loading;
    const add = href => new Promise((ok, no) => {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; l.onload = ok; l.onerror = no; document.head.appendChild(l);
    });
    // The main app already loads ws-format/ws-marks/ws-render for other tools; loading one twice throws
    // (its top-level consts already exist), so a script already on the page is skipped.
    const script = src => document.querySelector(`script[src="${src}"]`) ? Promise.resolve() : new Promise((ok, no) => {
      const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s);
    });
    // In order: each file uses the one before it.
    loading = Promise.all([add('ws.css'), add('ws-builder.css'), add('ws-print.css'), add('ws-results.css')]).then(() => SCRIPTS.reduce((p, f) => p.then(() => script(f)), Promise.resolve()))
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
    const m = { el, body: el.querySelector('.hwt-ws-body'), beforeClose: null };
    // beforeClose (the worksheet builder's "Save changes?") can keep the popup open.
    const close = async () => { if (m.beforeClose && !(await m.beforeClose())) return; el.remove(); if (onClose) onClose(); };
    // Close after an assign: nothing left to ask about.
    m.close = close; m.closeNow = () => { el.remove(); if (onClose) onClose(); };
    el.querySelector('.hwt-ws-close').onclick = close;
    // Esc closes the popup (the builder's own Esc, for its drawers and dialogs, stops the key before it gets here).
    const onEsc = e => {
      if (!el.isConnected) { document.removeEventListener('keydown', onEsc); return; }
      if (e.key === 'Escape' && !e.defaultPrevented && !el.querySelector('.wb-ask')) close();
    };
    document.addEventListener('keydown', onEsc);
    el.addEventListener('click', e => { if (e.target === el) close(); });
    if (inner) m.body.innerHTML = inner;
    return m;
  }

  // The "⋯" actions for one assigned worksheet; shared by the Worksheets tab and the Assignments detail pane.
  function menuHTML(w, c) {
    const e = c.escHtml, live = w.published !== false && !w.archivedAt;
    return `<details class="hwt-more">
            <summary class="btn small hwt-more-btn" aria-label="More actions" title="More actions">⋯</summary>
            <div class="hwt-more-menu">
              ${live ? `<button type="button" data-hwt="copy-asgn-link" data-id="${e(w.id)}" title="A link that opens this worksheet after the student signs in. Paste it in Google Classroom or an email.">Copy link</button>
              <button type="button" data-hwt="share-asgn-classroom" data-id="${e(w.id)}">Share to Google Classroom</button>` : ''}
              <button type="button" data-hwt="ws-settings" data-id="${e(w.id)}" ${c.writable ? '' : 'disabled'}>Settings</button>
              <button type="button" data-hwt="ws-copy" data-id="${e(w.id)}" ${c.writable ? '' : 'disabled'}>Assign to another class</button>
              <button type="button" data-hwt="ws-open-copy" data-id="${e(w.id)}" ${c.online ? '' : 'disabled'}>Open a copy</button>
              <button type="button" data-hwt="${w.archivedAt ? 'ws-restore' : 'ws-archive'}" data-id="${e(w.id)}" ${c.writable ? '' : 'disabled'}>${w.archivedAt ? 'Restore' : 'Archive'}</button>
              <button type="button" class="danger" data-hwt="ws-delete" data-id="${e(w.id)}" ${c.online ? '' : 'disabled'}>Delete</button>
            </div>
          </details>`;
  }

  function cardHTML(list, c) {
    const e = c.escHtml;
    const SHOW = { after_try: 'answers after every try', marks: 'right/wrong after every try', last_try: 'answers after the last try', due: 'answers after the due date', never: 'answers never shown' };
    const row = w => {
      const due = w.dueAt ? `Due ${c.formatDateTimeShort(w.dueAt)}` : 'No due date';
      const tries = w.maxAttempts ? `${w.maxAttempts} ${w.maxAttempts === 1 ? 'try' : 'tries'} max` : 'Unlimited tries';
      const of = c.rosterCount ? ` of ${c.rosterCount}` : '';
      // Archived students who turned it in still count on the server, so don't show more than the roster.
      const doneN = c.rosterCount ? Math.min(w.studentsDone || 0, c.rosterCount) : (w.studentsDone || 0);
      const pct = c.rosterCount > 0 ? Math.min(100, Math.round((doneN / c.rosterCount) * 100)) : 0;
      const avg = w.studentsDone ? ` · Avg ${w.avgPct}%${w.lateCount ? ` · ${w.lateCount} late` : ''}` : '';
      const extra = [SHOW[w.showAnswers], w.latePolicy === 'lock' ? 'closes at the due date' : '', w.published === false ? 'hidden from students' : ''].filter(Boolean).join(' · ');
      const meta = [due, tries, w.perStudent ? 'Own questions each' : 'Same for everyone', extra].filter(Boolean).join(' · ');
      return `<div class="hwt-asgn-card hwt-ws-row">
        <div class="hwt-asgn-top">
          <div style="min-width:0">
            <div class="row">
              <h3>${e(w.title)}</h3>
              ${w.archivedAt ? '<span class="hwt-pill muted">Archived</span>' : ''}
            </div>
            <div class="small muted">${e(meta)}</div>
          </div>
          ${menuHTML(w, c)}
        </div>
        <div class="hwt-prog-row">
          <div class="hwt-prog-bar"><i style="width:${pct}%"></i></div>
          <div class="hwt-asgn-meta"><span><b>Turned in: ${doneN}${of}</b></span>${avg ? `<span>${e(avg)}</span>` : ''}</div>
        </div>
        <div class="row">
          <button type="button" class="btn small primary" data-hwt="ws-results" data-id="${e(w.id)}" ${c.online ? '' : 'disabled'}>Results</button>
        </div>
      </div>`;
    };
    return `<div class="card hwt-ws-card">
      <div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:4px">
        <div>
          <h3 style="margin:0">Theory worksheets</h3>
          <div class="muted small">Note names, key signatures, intervals, triads or your own questions. Students answer online and it is graded for them.</div>
        </div>
        <button type="button" class="btn small primary" data-hwt="ws-build" ${c.writable ? '' : 'disabled'}>+ Build a worksheet</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;margin-top:8px">
        ${list.length ? list.map(row).join('') : '<div class="empty" style="padding:12px 0">No worksheets yet.</div>'}
      </div>
    </div>`;
  }

  // The Worksheets tab: worksheets assigned to this class, then the teacher's saved drafts (not assigned yet).
  // `drafts` is null while they load. Opening one drops the teacher into the builder on that worksheet.
  function tabHTML(list, c, drafts) {
    const e = c.escHtml;
    const when = t => { try { return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); } catch (x) { return ''; } };
    const draftRow = d => `<div class="hwt-asgn-card hwt-ws-row"><div class="hwt-asgn-top">
        <div style="min-width:0"><h3>${e(d.title || 'Untitled worksheet')}</h3>
          <div class="small muted">${d.parts} part${d.parts === 1 ? '' : 's'} · edited ${e(when(d.updated))} · not assigned yet</div></div>
        <div class="row">
          <button type="button" class="btn small primary" data-hwt="ws-draft-open" data-id="${e(d.id)}" ${c.writable ? '' : 'disabled'}>Open and assign</button>
          <button type="button" class="btn small" data-hwt="ws-share" data-id="${e(d.id)}" ${c.online && c.writable ? '' : 'disabled'} title="Get a code a colleague can use to add their own copy of this worksheet">Share</button>
          <button type="button" class="btn small danger" data-hwt="ws-draft-del" data-id="${e(d.id)}">Delete</button>
        </div></div></div>`;
    const saved = drafts === null
      ? '<div class="muted small" style="padding:8px 0">Loading your saved worksheets…</div>'
      : (drafts.length ? drafts.map(draftRow).join('') : '<div class="empty" style="padding:12px 0">Nothing saved. Worksheets you start in the builder and save show up here.</div>');
    return `${cardHTML(list, c)}
      <div class="card hwt-ws-card"><h3 style="margin:0 0 4px">My saved worksheets</h3>
        <div class="muted small">Started in the builder, kept on your account, and not given to a class yet.</div>
        <div style="display:flex;flex-direction:column;gap:8px;margin-top:8px">${saved}</div></div>
      ${sharingHTML(c)}`;
  }

  // Sharing with colleagues: add a worksheet by its code, and the ones this teacher is sharing (with Stop sharing).
  // A share is a copy of the worksheet's parts and suggested settings. It holds no class, student or teacher information.
  function sharingHTML(c) {
    const e = c.escHtml, shares = c.shares || [];
    const day = t => { try { return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); } catch (x) { return ''; } };
    const mine = shares.map(s => `<div class="row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><div style="min-width:0"><b>${e(s.title)}</b>
        <div class="small muted">Code <b>${e(s.code)}</b> · added by ${s.copies} teacher${s.copies === 1 ? '' : 's'} · works until ${e(day(s.expiresAt))}</div></div>
        <div class="row"><button type="button" class="btn small" data-hwt="ws-share-copy" data-code="${e(s.code)}">Copy code</button>
        <button type="button" class="btn small danger" data-hwt="ws-share-stop" data-code="${e(s.code)}">Stop sharing</button></div></div>`).join('');
    return `<div class="card hwt-ws-card"><h3 style="margin:0 0 4px">Share with other teachers</h3>
      <div class="muted small">Press <b>Share</b> on a saved worksheet to get a code. A colleague types it here to get their own copy. They never see your classes or students, and you stay in charge: <b>Stop sharing</b> ends the code. Codes work for 90 days.</div>
      <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap"><input type="text" id="hwt-ws-code" class="input" maxlength="12" autocomplete="off" spellcheck="false" placeholder="Code, like ABCD-EFGH" style="max-width:220px" ${c.online ? '' : 'disabled'}>
        <button type="button" class="btn small primary" data-hwt="ws-import" ${c.online ? '' : 'disabled'}>Add this worksheet</button></div>
      ${mine ? `<div style="display:flex;flex-direction:column;gap:8px;margin-top:12px"><div class="small muted">Shared by you</div>${mine}</div>` : ''}</div>`;
  }

  // Loads the builder files once (they hold the saved-worksheet store), syncs, and returns the saved list.
  async function loadDrafts(c) {
    try { await loadAssets(); await connectLibrary(c); } catch (x) { return []; }
    if (c.online && c.api.listWsShares) { try { const r = await c.api.listWsShares(); if (r?.ok) c.S_STATE.wsShares = r.shares || []; } catch (x) { /* sharing list is optional */ } }
    return WS.library.drafts();
  }

  // Share a saved worksheet: its parts and suggested settings go up as a copy, and the teacher gets a code.
  async function shareDraft(c, id) {
    await loadDrafts(c);
    const st = WS.library.getDraft(id);
    if (!st) { c.showToast('Could not find that worksheet.'); return; }
    if (!String(st.title || '').trim()) { c.showToast('Open it and give it a name before sharing.'); return; }
    const cl = WS.builder.clean(st);
    if (cl.errors.length) { c.showToast('Finish this worksheet before sharing it: ' + cl.errors[0]); return; }
    const settings = { perStudent: st.perStudent !== false, maxAttempts: st.maxAttempts === '' || st.maxAttempts == null ? null : Number(st.maxAttempts), latePolicy: st.latePolicy, gradePolicy: st.gradePolicy };
    if (st.showAnswers) settings.showAnswers = st.showAnswers;
    const res = await c.api.createWsShare({ title: st.title, instructions: st.instructions || '', sheet: { v: 1, gv: WS.GV, blocks: cl.blocks }, settings });
    if (!res?.ok) { c.showToast(res?.error || 'Could not share this worksheet.'); return; }
    let copied = false;
    try { await navigator.clipboard.writeText(res.code); copied = true; } catch (x) { /* the code is in the message anyway */ }
    c.showToast(`Share code ${res.code}${copied ? ' (copied)' : ''}. Send it to a colleague; it works for 90 days.`);
    await loadDrafts(c);
    return c.reload();
  }

  // Add a colleague's worksheet by code: it lands in My saved worksheets as a copy the teacher can change.
  async function importShare(c) {
    const input = document.getElementById('hwt-ws-code'), code = String(input?.value || '').trim();
    if (!code) { c.showToast('Type the code your colleague sent you.'); input?.focus(); return; }
    const res = await c.api.getWsShare(code);
    if (!res?.ok) { c.showToast(res?.error || 'Could not add that worksheet.'); return; }
    await loadDrafts(c);
    const sh = res.share;
    WS.library.putDraft(WS.library.newId('d'), WS.builder.fromSheet(sh.sheet, sh.title, Object.assign({ instructions: sh.instructions }, sh.settings)));
    await flushLibrary();
    c.S_STATE.wsDrafts = WS.library.drafts();
    c.showToast(`Added “${sh.title}” to My saved worksheets.`);
    return c.reload();
  }

  // WS only exists once the builder files have loaded, which closing the popup early can beat.
  const flushLibrary = () => globalThis.WS?.library?.flush();

  // The teacher's drafts and saved folders follow them to every device. A slow server never holds up the
  // builder: after a few seconds it opens with what this device has, and the sync finishes in the background.
  function connectLibrary(c) {
    const remote = c.online ? { get: () => c.api.getWsLibrary(), put: (d, r) => c.api.putWsLibrary(d, r) } : null;
    const done = WS.library.connect(remote, c.S_STATE.me?.teacher?.id || '').catch(() => null);
    return Promise.race([done, new Promise(ok => setTimeout(ok, 4000))]);
  }

  async function openBuilder(c, startWith, m) {
    const cls = c.S_STATE.classes.find(x => x.id === c.S_STATE.selectedClassId);
    m = m || overlay('<div class="muted" style="padding:20px">Opening the builder…</div>', () => { flushLibrary(); if (c.refreshDrafts) c.refreshDrafts(); });
    try { await loadAssets(); } catch (e) { m.body.innerHTML = '<div class="muted" style="padding:20px">Could not load the worksheet builder. Check your connection and try again.</div>'; return; }
    await connectLibrary(c);
    m.el.classList.add('hwt-ws-modal-builder');
    m.el.querySelector('.hwt-ws-box')?.classList.add('hwt-ws-box-builder');
    // c.local: not signed in to Online Homework (or no class to assign to), as from Resources: it saves on this computer and prints.
    m.body.innerHTML = (c.local
      ? '<div class="hwt-ws-for muted small">Saved on this computer. Print it or save a PDF from <b>Print or assign</b>. To assign it to a class, sign in on the Homework tab.</div>'
      : `<div class="hwt-ws-for muted small">Assigning to <b>${c.escHtml(cls?.name || 'this class')}</b></div>`) + '<div id="hwt-ws-builder"></div>';
    const wb = WS.builder.mount(m.body.querySelector('#hwt-ws-builder'), c.local ? { startWith } : {
      startWith,
      onAssign: async payload => {
        const res = await c.api.createWorksheet(c.S_STATE.selectedClassId, payload);
        if (!res?.ok) return { error: res?.error || 'Could not assign this worksheet.' };
        c.showToast('Worksheet assigned. Students will see it in their homework.');
        await c.reload();
        return { ok: true };
      },
      onAssigned: () => m.closeNow(),
    });
    // Closing the popup with unsaved changes asks to save them first.
    m.beforeClose = () => wb.confirmLeave();
  }

  // Opens an assigned worksheet's questions and settings as a new draft in the builder.
  async function openCopy(id, c, m) {
    m.body.innerHTML = '<div class="muted" style="padding:20px">Opening a copy…</div>';
    const res = await c.api.getWorksheet(id);
    if (!res?.ok || !res.sheet) { m.body.innerHTML = `<div style="padding:20px">${c.escHtml(res?.error || 'Could not open this worksheet.')}</div>`; return; }
    const w = res.worksheet;
    openBuilder(c, { sheet: res.sheet, title: `${w.title} (copy)`, settings: w }, m);
  }

  // The results popup (hw-worksheets-results.js) and the screens it leads to share one popup; its buttons land here.
  async function popup(c, first) {
    // "Open a copy" can save a new draft from inside this popup, so the saved list is refreshed when it closes.
    const m = overlay('<div class="muted" style="padding:20px">Loading…</div>', () => { flushLibrary(); if (c.refreshDrafts) c.refreshDrafts(); });
    try { await loadAssets(); } catch (e) { m.body.innerHTML = '<div class="muted" style="padding:20px">Could not load this. Check your connection and try again.</div>'; return; }
    const R = window.HWT_WSR;
    let fromResults = false;
    const go = (a, t) => {
      const id = t.dataset.id;
      if (a === 'results') { fromResults = true; return R.results(id, c, m); }
      if (a === 'student') return R.student(id, t.dataset.stu, c, m, fromResults);
      if (a === 'try') return m.pickTry && m.pickTry(Number(t.dataset.k));
      if (a === 'settings') return R.settings(id, c, m);
      if (a === 'copy') return R.copy(id, c, m);
      if (a === 'open-copy') return openCopy(id, c, m);
      if (a === 'csv') return c.api.downloadWorksheetCsv(id).then(r => { if (r && r.ok === false) c.showToast(r.error || 'Could not download the spreadsheet.'); });
    };
    m.el.addEventListener('click', ev => { const t = ev.target.closest('[data-wsr]'); if (t && m.el.contains(t)) go(t.dataset.wsr, t); });
    go(first.a, first.t);
  }

  async function act(name, btn, c) {
    const id = btn.dataset.id;
    if (name === 'ws-build') return openBuilder(c);
    if (name === 'ws-draft-open') { await loadDrafts(c); WS.library.setCurrent(id); return openBuilder(c); }
    if (name === 'ws-share') return shareDraft(c, id);
    if (name === 'ws-import') return importShare(c);
    if (name === 'ws-share-copy') { try { await navigator.clipboard.writeText(btn.dataset.code); c.showToast('Code copied.'); } catch (x) { c.showToast('Code: ' + btn.dataset.code); } return; }
    if (name === 'ws-share-stop') {
      if (!confirm('Stop sharing this worksheet? The code will stop working. Copies colleagues already added stay theirs.')) return;
      const res = await c.api.stopWsShare(btn.dataset.code);
      if (!res?.ok) { c.showToast(res?.error || 'Could not stop sharing.'); return; }
      await loadDrafts(c);
      c.showToast('Sharing stopped.');
      return c.reload();
    }
    if (name === 'ws-draft-del') {
      if (!confirm('Delete this saved worksheet? This can’t be undone.')) return;
      await loadDrafts(c);
      WS.library.removeDraft(id);
      await flushLibrary();
      c.S_STATE.wsDrafts = WS.library.drafts();
      return c.reload();
    }
    const toPopup = { 'ws-results': 'results', 'ws-student': 'student', 'ws-settings': 'settings', 'ws-copy': 'copy', 'ws-open-copy': 'open-copy' }[name];
    if (toPopup) return popup(c, { a: toPopup, t: btn });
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

  // Opens the builder, with a starter worksheet in it when starterKey is given (no key: where the teacher left off).
  // ctx may be a promise: Resources checks the Online Homework sign-in while the popup already says "Opening…".
  async function openStarter(ctx, starterKey) {
    let c = null;
    const m = overlay('<div class="muted" style="padding:20px">Opening the worksheet builder…</div>', () => { flushLibrary(); if (c?.refreshDrafts) c.refreshDrafts(); });
    try { [c] = await Promise.all([ctx, loadAssets()]); } catch (e) { m.body.innerHTML = '<div class="muted" style="padding:20px">Could not load the worksheet builder. Check your connection and try again.</div>'; return; }
    if (!starterKey) return openBuilder(c, undefined, m);
    const st = WS.starters?.sheet(starterKey);
    if (!st) {
      m.body.innerHTML = '<div class="muted" style="padding:20px">Starter worksheet not found.</div>';
      return;
    }
    return openBuilder(c, { sheet: st.sheet, title: st.title }, m);
  }

  window.HWT_WS = { cardHTML, tabHTML, menuHTML, loadDrafts, act, openStarter };
})();
