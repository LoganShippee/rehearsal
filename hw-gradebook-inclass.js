/*
  hw-gradebook-inclass.js — in-class grades: a gradebook column for something heard or done in class (a playing
  test), with nothing to turn in. One window sets its name, date, points and who it's for, and takes the scores
  down a list. The server shows each student only their own result (tools/hw-worker/src/in-class.js); the scores are
  ordinary typed-in marks, saved as percents. Opened from hw-gradebook.js, which passes its context and the reload.
*/
(function () {
  'use strict';

  const s = n => (n === 1 ? '' : 's');
  const TO = () => window.HWT_TO;
  let B = null;   // see open()

  // "2026-12-22" in the teacher's own time zone, and back again (noon, so no time zone moves it to another day).
  const dayText = ms => { const d = new Date(ms); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
  const dayMs = text => (text ? new Date(`${text}T12:00:00`).getTime() : null);

  // What's already in a cell, as the teacher would type it.
  function cellText(cell, points) {
    if (cell?.mark === 'excused') return 'EX';
    if (cell?.mark === 'absent') return 'AB';
    return cell?.mark === 'score' ? String(Math.round(Number(cell.score) * points / 100)) : '';
  }

  // What the teacher typed, as a mark; null when it doesn't make sense.
  function readText(text, points) {
    const t = text.trim().toUpperCase();
    if (!t) return { mark: null };
    if (t === 'EX') return { mark: 'excused' };
    if (t === 'AB') return { mark: 'absent' };
    return /^\d{1,3}$/.test(t) && Number(t) <= points ? { mark: 'score', scorePct: Math.round(Number(t) * 100 / points) } : null;
  }

  const wholePoints = () => (/^\d{1,3}$/.test(B.points) && Number(B.points) >= 1 && Number(B.points) <= 100 ? Number(B.points) : 0);
  const details = () => JSON.stringify([B.title.trim(), B.day, B.points, TO().toConfig(B.to)]);
  const listed = () => B.students.filter(st => TO().isAssigned(st, { id: B.id || 'new', config: TO().toConfig(B.to) }));
  const touched = st => B.typed.get(st.id).trim().toUpperCase() !== B.was.get(st.id);
  const dirty = () => details() !== B.saved || B.unsure.size > 0 || B.students.some(touched);

  function open(ctx, reload, id) {
    const { S_STATE } = ctx;
    const classId = S_STATE.selectedClassId;
    const saved = id ? (S_STATE.assignments || []).find(a => a.id === id) : null;
    if (id && !saved) { ctx.showToast('Couldn’t open this one. Refresh and try again.'); return; }
    const students = (S_STATE.gradebook?.students || []).filter(st => !st.isTest);
    const points = saved?.config?.inClass?.points || 100;
    const was = new Map(students.map(st => [st.id, id ? cellText(st.cells?.[id], points) : '']));
    // The "Assign to" picker keeps its choices on an object shaped like the assignment form's (hw-recipients.js).
    const to = { classIds: [classId], canChoose: !!S_STATE.capabilities?.recipients, toRosters: { [classId]: { students } } };
    TO().fromConfig(to, saved?.config);
    B = {
      ctx, reload, classId, id, students, was, to, typed: new Map(was), busy: false,
      title: saved?.title || '', day: dayText(saved?.dueAt || ctx.now), points: String(points), savedPoints: points, saved: '',
      unsure: new Set(),   // students whose last save failed or got no answer: always sent again
      known: new Set((S_STATE.assignments || []).map(a => a.id)), lostAdd: 0,   // see findLostAdd()
    };
    B.saved = details();
    const dialog = B.dialog = document.createElement('dialog');
    dialog.className = 'hwt-modal hwgb-bulk hwgb-ic';
    dialog.setAttribute('aria-labelledby', 'hwgb-ic-title');
    document.body.appendChild(dialog);
    draw();
    dialog.addEventListener('click', onClick);
    dialog.addEventListener('change', onChange);
    dialog.addEventListener('input', onInput);
    dialog.addEventListener('keydown', onKey);
    dialog.addEventListener('submit', e => { e.preventDefault(); save(); });
    dialog.addEventListener('cancel', e => { if (!mayClose()) e.preventDefault(); });
    dialog.addEventListener('close', () => { dialog.remove(); if (B?.dialog === dialog) B = null; });
    dialog.showModal();
    dialog.querySelector(id ? '[data-ic-score]' : '[data-ic="title"]')?.focus();
  }

  const mayClose = () => !B?.busy && (!B || !dirty() || confirm('Close without saving what you typed?'));

  function draw() {
    const e = B.ctx.escHtml;
    B.dialog.innerHTML = `
      <form class="hwgb-bulk-form" novalidate>
        <div class="hwt-modal-head"><h3 id="hwgb-ic-title">In-class grade</h3><button type="button" class="btn small" data-ic-act="close">Close</button></div>
        <div class="hwt-modal-body">
          <div class="hwgb-ic-top">
            <label class="fld hwgb-ic-name"><span>Name</span><input type="text" maxlength="200" data-ic="title" value="${e(B.title)}" placeholder="Playing test: Bb scale"></label>
            <label class="fld"><span>Date</span><input type="date" data-ic="day" value="${e(B.day)}"></label>
            <label class="fld"><span>Points</span><input type="number" min="1" max="100" step="1" inputmode="numeric" data-ic="points" value="${e(B.points)}"></label>
          </div>
          <div data-ic-to></div>
          <div class="fld">
            <span>Scores. Type EX for excused or AB for absent. Leave blank if not graded yet. Each student sees only their own result.</span>
            <div data-ic-list></div>
          </div>
          <div class="small" data-b-note role="status"></div>
        </div>
        <div class="hwt-modal-foot">
          <button type="submit" class="btn primary" data-ic-save></button>
          ${B.id ? '<button type="button" class="btn small danger" data-ic-act="delete">Delete</button>' : ''}
        </div>
      </form>`;
    drawTo();
  }

  function drawTo() {
    if (!B) return;
    B.dialog.querySelector('[data-ic-to]').innerHTML = TO().pickerHTML(B.to, B.ctx.escHtml, null, drawTo);
    drawList();
  }

  function drawList() {
    const e = B.ctx.escHtml;
    const rows = listed();
    B.dialog.querySelector('[data-ic-list]').innerHTML = rows.length ? `<div class="hwt-class-picks hwgb-ic-list">${rows.map(st => `
      <label class="hwgb-ic-row"><span class="grow">${e(st.displayName)}${st.part ? ` <span class="muted">${e(st.part)}</span>` : ''}</span>
        <input type="text" maxlength="3" autocomplete="off" autocapitalize="characters" spellcheck="false" data-ic-score="${e(st.id)}" value="${e(B.typed.get(st.id))}" aria-label="Score for ${e(st.displayName)}">
        <span class="small muted" data-ic-of></span></label>`).join('')}</div>` : '<div class="small muted">No students chosen yet.</div>';
    refresh();
  }

  function refresh(error) {
    const btn = B.dialog.querySelector('[data-ic-save]');
    const words = B.busy ? 'Saving…' : B.id ? 'Save' : 'Add to gradebook';
    btn.disabled = B.busy;
    // Leaving a box by clicking the button gets here mid-click; rewriting the same words would lose the click.
    if (btn.textContent !== words) btn.textContent = words;
    const points = wholePoints();
    B.dialog.querySelectorAll('[data-ic-of]').forEach(el => { el.textContent = points ? `/ ${points}` : ''; });
    const rows = listed();
    const done = rows.filter(st => B.typed.get(st.id).trim()).length;
    const notes = rows.filter(st => !B.typed.get(st.id).trim() && B.was.get(st.id) && st.cells?.[B.id]?.markNote).length;
    const note = B.dialog.querySelector('[data-b-note]');
    const here = new Set(rows);
    const left = B.students.filter(st => !here.has(st) && B.typed.get(st.id).trim()).length;
    note.textContent = error || [`${done} of ${rows.length} filled in.`,
      left ? `${left} score${s(left)} you typed won’t be saved: ${left === 1 ? 'that student isn’t' : 'those students aren’t'} chosen now.` : '', notes ? `Clearing these also deletes ${notes} private note${s(notes)}.` : ''].filter(Boolean).join(' ');
    note.classList.toggle('hwgb-miss', !!error);
  }

  const field = name => B.dialog.querySelector(`[data-ic="${name}"]`);
  const boxes = () => [...B.dialog.querySelectorAll('[data-ic-score]')];

  // Red once the teacher has moved on from a box, not while they are still typing in it.
  function check(box) {
    const bad = !readText(box.value, wholePoints() || 100);
    if (bad) box.setAttribute('aria-invalid', 'true'); else box.removeAttribute('aria-invalid');
    return !bad;
  }

  function onInput(e) {
    const t = e.target;
    if (t.dataset.ic) B[t.dataset.ic] = t.value;   // title, day or points
    else if (t.dataset.icScore) { B.typed.set(t.dataset.icScore, t.value); t.removeAttribute('aria-invalid'); }
    else if (t.dataset.hwtInput === 'to-search') { TO().search(t); return; }
    refresh();
  }

  function onChange(e) {
    const t = e.target;
    if (t.dataset.icScore) { check(t); return; }
    if (t.dataset.ic === 'points') { boxes().forEach(check); return; }
    if (t.dataset.hwtChange === 'target-group') { B.to.targetGroup = t.value; drawTo(); B.dialog.querySelector('[data-hwt-change="target-group"]').focus(); return; }
    if (TO().change(B.to, t.dataset.hwtChange, t)) drawList();
  }

  // Enter and the arrow keys go down and up the list like a spreadsheet; Enter anywhere else never saves.
  function onKey(e) {
    if (!e.target.matches('input') || e.isComposing) return;
    const step = { Enter: 1, ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (e.key === 'Enter') e.preventDefault();
    if (!step || !e.target.dataset.icScore) return;
    e.preventDefault();
    const all = boxes();
    const next = all[all.indexOf(e.target) + step];
    if (next) { next.focus(); next.select(); }
  }

  async function onClick(e) {
    const what = e.target.closest('[data-ic-act]')?.dataset.icAct;
    if (!what || B.busy) return;
    if (what === 'close') { if (mayClose()) B.dialog.close(); return; }
    const n = [...B.was.values()].filter(Boolean).length;
    if (!confirm(`Delete “${B.title.trim() || 'this grade'}”${n ? ` and its ${n} score${s(n)}` : ''}? This can’t be undone.`)) return;
    const mine = B;
    busy(mine, true);
    const res = await api().deleteAssignment(mine.id).catch(() => null);
    busy(mine, false);
    if (!res?.ok) { fail(mine, res, 'It may not have been deleted. Try again.'); return; }
    await finish(mine, 'In-class grade deleted.');
  }

  const api = () => window.HW_TEACHER_API;
  function busy(b, on) { b.busy = on; if (B === b) refresh(); }

  // When the connection drops, the change may have gone in before the reply was lost, so don't say it didn't.
  function fail(b, res, unsure) {
    const why = !res || res.networkError ? `The connection dropped. ${unsure}` : (res.error || 'The homework server had a problem. Try again.');
    if (B === b) refresh(why); else b.ctx.showToast(why);
  }

  // The gradebook reads who a column is for from the assignment list, so both are fetched again.
  async function reloadAll(b, words) {
    const { S_STATE } = b.ctx;
    const res = await api().listAssignments(b.classId, S_STATE.showArchivedAssignments).catch(() => null);
    if (S_STATE.selectedClassId !== b.classId) return;
    if (res?.ok) S_STATE.assignments = res.assignments || [];
    await b.reload(b.ctx, b.classId, words);
  }

  // Adding got no answer, so the column may be there already. Look before adding again, so it can't go in twice.
  // Returns false when the server still can't be reached.
  async function findLostAdd(b) {
    const res = await api().listAssignments(b.classId, false).catch(() => null);
    if (!res?.ok || res.offline) return false;
    b.id = (res.assignments || []).find(a => a.config?.inClass && a.dueAt === b.lostAdd && !b.known.has(a.id))?.id || null;
    return true;
  }

  async function finish(b, words) {
    if (B === b) b.dialog.close();
    await reloadAll(b, words);
  }

  function problem() {
    if (!B.title.trim()) return ['Give it a name, like “Playing test”.', field('title')];
    if (!B.day || !Number.isFinite(dayMs(B.day))) return ['Choose a date.', field('day')];
    if (!wholePoints()) return ['Points must be a whole number from 1 to 100.', field('points')];
    const who = TO().problem(B.to);
    if (who) return [who, B.dialog.querySelector('[data-hwt-change="target-group"]')];
    const bad = boxes().filter(box => !check(box));
    return bad.length ? [`Scores are whole numbers from 0 to ${wholePoints()}, or EX or AB.`, bad[0]] : null;
  }

  async function save() {
    if (!B || B.busy) return;
    const wrong = problem();
    if (wrong) { refresh(wrong[0]); wrong[1]?.focus(); return; }
    const mine = B;
    const points = wholePoints();
    // Only what changed is sent, so a percent typed straight into the grid isn't rounded to points by opening this.
    // New points change what every score is worth, so then they all go.
    const entries = listed().filter(st => touched(st) || mine.unsure.has(st.id) || (points !== mine.savedPoints && readText(mine.typed.get(st.id), points).mark === 'score'))
      .map(st => ({ studentId: st.id, ...readText(mine.typed.get(st.id), points) }));
    const now = details();
    busy(mine, true);

    const again = 'Try again; it won’t be added twice.';
    if (!mine.id && mine.lostAdd && !await findLostAdd(mine)) { busy(mine, false); fail(mine, null, again); return; }
    if (!mine.id || now !== mine.saved) {
      const body = { title: mine.title.trim(), dueAt: dayMs(mine.day), published: false, config: { ...TO().toConfig(mine.to), inClass: { points } }, knowsRecipients: true };
      const res = await (mine.id
        ? api().updateAssignment(mine.id, body)
        : api().createAssignment(mine.classId, { ...body, type: 'audio', mode: 'practice' })).catch(() => null);
      if (!res?.ok) {
        if (!res || res.networkError) { mine.saved = ''; if (!mine.id) mine.lostAdd = body.dueAt; }
        busy(mine, false);
        fail(mine, res, mine.id ? 'Try again; it’s safe to repeat.' : again);
        if (mine.lostAdd) await reloadAll(mine);   // shows the column behind this window if it did go in
        return;
      }
      mine.id = res.assignment.id;
      mine.saved = now;
    }

    if (entries.length) {
      const res = await api().liveFetch(`/api/classes/${encodeURIComponent(mine.classId)}/marks`, { method: 'PUT', json: { itemId: mine.id, entries } }).catch(() => null);
      if (!res?.ok) {
        entries.forEach(x => mine.unsure.add(x.studentId));
        busy(mine, false);
        fail(mine, res &&!res.networkError ? { error: `The scores didn’t save. ${res.error || ''} Try again.` } : res, 'The scores may not have saved. Try again; it’s safe to repeat.');
        await reloadAll(mine);   // the column itself is in, so show it behind this window
        return;
      }
    }
    mine.busy = false;
    await finish(mine, entries.length ? `Saved ${entries.length} score${s(entries.length)}.` : 'Saved.');
  }

  window.HWT_GB_INCLASS = { open };
})();
