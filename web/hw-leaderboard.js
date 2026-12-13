'use strict';
/* Online Homework: weekly leaderboards (teacher tab + student home card). Exposes window.HW_BOARD:
     HW_BOARD.teacherHTML(ctx)        the placeholder/body for the teacher "Leaderboard" sub-tab
     HW_BOARD.bindTeacher(root, ctx)  wires it up after hw-teacher.js has drawn the page
     HW_BOARD.mountStudent(grid)      puts the "Our class" card under the student's assignment list
     HW_BOARD.call(role, method, path, body)  the one place that talks to the server (or Local Preview)
   ctx = { classId, writable, escHtml, toast }.
   The server sends only first name + last initial and points; nothing here ever sees a grade or score.
   The classroom half lives in hw-classroom.js (window.HW_CLASSROOM). Styles: hw-leaderboard.css. */
(function () {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = n => Number(n || 0).toLocaleString();
  const unitOf = (n, unit) => Number(n) === 1 ? String(unit).replace(/s$/, '') : unit;   // "1 round", "1 day"
  const TIP_NEW_CLASS = 'Pick a class first.';
  // "Our classroom" (class points, shop, room scene) is built but hidden until it has been improved.
  // Turn it on here; nothing else needs to change.
  const CLASSROOM_ON = false;
  const TEACHER_API = () => window.HW_TEACHER_API, STUDENT_API = () => window.HW_API;

  // ---------- Talking to the server (or Local Preview)
  function inDemo(role) {
    const api = role === 'teacher' ? TEACHER_API() : STUDENT_API();
    return !!api?.isDemoMode?.();
  }
  let demoReady = null;
  function loadDemo() {
    if (demoReady) return demoReady;
    const add = src => new Promise(res => {
      const s = document.createElement('script');
      s.src = src; s.onload = s.onerror = () => res();
      document.head.appendChild(s);
    });
    demoReady = add('hw-classroom-catalog.js').then(() => add('hw-demo-board.js'));
    return demoReady;
  }
  async function call(role, method, path, body) {
    try {
      if (inDemo(role)) {
        await loadDemo();
        return window.HW_DEMO_BOARD ? window.HW_DEMO_BOARD.handle(role, method, path, body) : { ok: false, error: 'Preview is not available.' };
      }
      if (role === 'teacher') return await TEACHER_API().liveFetch(path, { method, json: body });
      const api = STUDENT_API();
      const res = await fetch(`${api.getApiBase()}${path}`, {
        method,
        headers: { Authorization: `Bearer ${api.getToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      return res.ok && data.ok !== false ? { ok: true, ...data } : { ok: false, status: res.status, error: data.error || 'Could not load this right now.' };
    } catch {
      return { ok: false, error: 'Could not reach the homework server. Check your connection.' };
    }
  }

  // ---------- Boards (shared by teacher and student)
  function weekText(a, b) {
    const f = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
    return a && b ? `${f(a)} – ${f(b)}` : '';
  }
  function boardHTML(data, st, allowFull = true) {
    const boards = data.boards || [];
    if (!boards.length) return '';
    const b = boards.find(x => x.key === st.cat) || boards[0];
    const max = Math.max(1, ...b.top.map(r => r.points), ...b.others.map(r => r.points));
    const bar = r => `<span class="hwb-bar" aria-hidden="true"><i style="width:${Math.max(r.points ? 4 : 0, Math.round(r.points / max * 100))}%"></i></span>`;
    const pts = r => `<b class="hwb-pts">${num(r.points)} <small>${esc(unitOf(r.points, b.unit))}</small></b>`;
    const topIsMe = b.top.some(r => r.isMe);
    const showAll = !!st.all;
    return `<div class="hwb-chips" role="tablist" aria-label="Leaderboard categories">${boards.map(x =>
      `<button type="button" class="hwb-chip${x.key === b.key ? ' on' : ''}" data-hwb="cat" data-key="${esc(x.key)}">${esc(x.label)}</button>`).join('')}</div>
      <div class="hwb-head"><h4>${esc(b.label)}</h4><span class="hwb-week">Week of ${esc(weekText(data.weekStart, data.weekEnd))}</span></div>
      ${b.top.length ? `<ol class="hwb-top">${b.top.map((r, i) => `<li class="${r.isMe ? 'me' : ''}"><span class="hwb-rank">${i + 1}</span><span class="hwb-name">${esc(r.name)}${r.isMe ? ' <em>you</em>' : ''}</span>${bar(r)}${pts(r)}</li>`).join('')}</ol>`
        : '<p class="hwb-empty">No points yet this week. Practice and turn in work to get on the board.</p>'}
      ${b.me && !topIsMe ? `<div class="hwb-me">You: <b>${num(b.me.points)}</b> <small>${esc(unitOf(b.me.points, b.unit))}</small></div>` : ''}
      ${allowFull && data.showFull && b.others.length ? `<button type="button" class="hwb-more" data-hwb="all" aria-expanded="${showAll}">${showAll ? 'Hide everyone' : 'See everyone'}</button>
        ${showAll ? `<ul class="hwb-all">${b.others.map(r => `<li class="${r.isMe ? 'me' : ''}"><span class="hwb-name">${esc(r.name)}${r.isMe ? ' <em>you</em>' : ''}</span>${bar(r)}${pts(r)}</li>`).join('')}</ul>` : ''}` : ''}`;
  }

  // ---------- Student card
  const stu = { loaded: 0, view: '', cat: 'practice', all: false, lb: null, room: null, bound: false, gen: 0 };
  function studentInner() {
    const lbOn = !!stu.lb?.enabled;
    if (!stu.lb && !stu.room) return '<p class="hwb-empty">Loading your class…</p>';
    if (!CLASSROOM_ON) return `<div class="hwb-card-head"><h3>Our class</h3></div>${boardHTML(stu.lb, stu, false)}`;
    const view = lbOn ? (stu.view || 'board') : 'room';
    const seg = lbOn ? `<div class="hwb-seg" role="tablist">
        <button type="button" class="${view === 'board' ? 'on' : ''}" data-hwb="view" data-view="board">Leaderboard</button>
        <button type="button" class="${view === 'room' ? 'on' : ''}" data-hwb="view" data-view="room">Our classroom</button></div>` : '';
    const body = view === 'board'
      ? boardHTML(stu.lb, stu, false)
      : (stu.room && window.HW_CLASSROOM ? window.HW_CLASSROOM.studentHTML(stu.room) : '<p class="hwb-empty">Our classroom is not ready yet.</p>');
    return `<div class="hwb-card-head"><h3>Our class</h3>${seg}</div>${body}`;
  }
  function paintStudent() {
    const host = document.getElementById('hwb-student');
    if (host) host.innerHTML = studentInner();
  }
  async function loadStudent() {
    stu.loaded = Date.now();
    const gen = stu.gen;
    const [lb, room] = await Promise.all([call('student', 'GET', '/api/student/leaderboard'),
      CLASSROOM_ON ? call('student', 'GET', '/api/student/classroom') : { ok: false }]);
    if (gen !== stu.gen) return;   // the student signed out while this was loading: never show it to the next person
    stu.lb = lb.ok ? lb : null;
    stu.room = room.ok ? room : null;
    if ((!stu.lb && !stu.room) || (!CLASSROOM_ON && !stu.lb?.enabled)) {
      // Boards are off (or could not load): hide the card and don't ask again on every redraw.
      // A failed load tries again in about 15 seconds; "off" waits the normal minute.
      if (!lb.ok) stu.loaded = Date.now() - 45000;
      stu.lb = null; stu.room = null;
      const h = document.getElementById('hwb-student'); if (h) h.hidden = true;
      return;
    }
    const host = document.getElementById('hwb-student');
    if (host) host.hidden = false;
    paintStudent();
  }
  function mountStudent(grid) {
    const S = typeof HW_STATE !== 'undefined' ? HW_STATE : {};
    if (!grid || !S.session || S.session.guest || S.previewMode) return;
    let host = document.getElementById('hwb-student');
    if (!host) {
      host = document.createElement('section');
      host.id = 'hwb-student';
      host.className = 'hwb hwb-card hwb-student';
      host.hidden = true;
    }
    if (host.previousElementSibling !== grid) grid.insertAdjacentElement('afterend', host);
    if (!stu.bound) {
      stu.bound = true;
      host.addEventListener('click', e => {
        const el = e.target.closest('[data-hwb]');
        if (!el) return;
        const a = el.dataset.hwb;
        if (a === 'view') stu.view = el.dataset.view;
        else if (a === 'cat') { stu.cat = el.dataset.key; stu.all = false; }
        else if (a === 'all') stu.all = !stu.all;
        paintStudent();
      });
    }
    if (stu.lb || stu.room) { host.hidden = false; paintStudent(); }
    if (Date.now() - stu.loaded > 60000) loadStudent();
  }

  // ---------- Teacher tab
  const tch = { classId: '', view: 'board', cat: 'practice', all: false, lb: null, room: null, busy: false, error: '', ctx: null };
  const paintT = () => { const h = document.getElementById('hwb-root'); if (h) h.innerHTML = teacherInner(); };

  function settingsHTML(w) {
    const d = tch.lb, dis = w ? '' : ' disabled';
    return `<div class="hwb-settings">
      <label class="hwb-switch"><input type="checkbox" data-hwb-change="enabled"${d.enabled ? ' checked' : ''}${dis}> <span><b>Show the leaderboard to students</b><small>${d.enabled ? 'Students can see it on their homework page.' : 'Off. Only you can see it right now.'}</small></span></label>
      <label class="hwb-switch"><input type="checkbox" data-hwb-change="showFull"${d.showFull ? ' checked' : ''}${dis}> <span><b>Let students see the whole class</b><small>Below 5th place everyone appears as a bar with no rank number.</small></span></label>
    </div>`;
  }
  function visibilityHTML(w) {
    const list = tch.lb.students || [];
    if (!list.length) return '';
    return `<details class="hwb-hide"><summary>Who is on the boards</summary>
      <p class="hwb-hint">Switch a student off to keep them off every leaderboard. They still earn class points.</p>
      <ul>${list.map(s => `<li><label><input type="checkbox" data-hwb-change="hide" data-id="${esc(s.id)}"${s.hidden ? '' : ' checked'}${w ? '' : ' disabled'}> ${esc(s.name)}</label></li>`).join('')}</ul></details>`;
  }
  function teacherInner() {
    if (!tch.classId) return `<div class="empty">${TIP_NEW_CLASS}</div>`;
    if (tch.error && !tch.lb) return `<div class="empty">${esc(tch.error)} <button type="button" class="btn small" data-hwb="reload">Try again</button></div>`;
    if (!tch.lb) return '<div class="empty">Loading…</div>';
    const w = !!tch.ctx?.writable, room = CLASSROOM_ON && tch.view === 'room';
    const seg = CLASSROOM_ON ? `<div class="hwb-seg" role="tablist"><button type="button" class="${!room ? 'on' : ''}" data-hwb="view" data-view="board">Leaderboard</button>
      <button type="button" class="${room ? 'on' : ''}" data-hwb="view" data-view="room">Classroom</button></div>` : '';
    const body = room
      ? (window.HW_CLASSROOM ? window.HW_CLASSROOM.teacherHTML(tch.room, w) : '')
      : `${settingsHTML(w)}<div class="hwb-preview">${tch.lb.enabled ? '' : '<p class="hwb-hint">Preview: students will see this once you turn it on.</p>'}${boardHTML(tch.lb, tch)}</div>${visibilityHTML(w)}`;
    return `<div class="hwb-card-head"><h3>${room ? 'Classroom' : 'Weekly leaderboard'}</h3>${seg}</div>${tch.error ? `<div class="hwb-err">${esc(tch.error)}</div>` : ''}${body}`;
  }

  async function loadTeacher() {
    const id = tch.classId;
    if (!id) return;
    tch.error = '';
    const [lb, room] = await Promise.all([call('teacher', 'GET', `/api/classes/${encodeURIComponent(id)}/leaderboard`),
      CLASSROOM_ON ? call('teacher', 'GET', `/api/classes/${encodeURIComponent(id)}/classroom`) : { ok: false, hidden: true }]);
    if (id !== tch.classId) return;
    if (lb.ok) tch.lb = lb; else tch.error = lb.error || 'Could not load the leaderboard.';
    if (room.ok) tch.room = room; else if (!tch.error && !room.hidden) tch.error = room.error || 'Could not load the classroom.';
    paintT();
  }

  async function teacherAction(el) {
    const a = el.dataset.hwb, id = encodeURIComponent(tch.classId);
    if (a === 'view') tch.view = el.dataset.view;
    else if (a === 'cat') { tch.cat = el.dataset.key; tch.all = false; }
    else if (a === 'all') tch.all = !tch.all;
    else if (a === 'reload') { tch.lb = null; paintT(); return loadTeacher(); }
    else if (window.HW_CLASSROOM?.handle(a, el, {
      call: (m, p, b) => call('teacher', m, `/api/classes/${id}/classroom${p}`, b),
      get: () => tch.room, set: r => { tch.room = r; }, paint: paintT, toast: m => tch.ctx?.toast?.(m), writable: !!tch.ctx?.writable,
    })) return;
    paintT();
  }
  async function teacherChange(el) {
    const k = el.dataset.hwbChange, id = encodeURIComponent(tch.classId);
    let res;
    if (k === 'enabled' || k === 'showFull') res = await call('teacher', 'PUT', `/api/classes/${id}/leaderboard-settings`, { [k]: el.checked });
    else if (k === 'hide') res = await call('teacher', 'POST', `/api/classes/${id}/leaderboard/hide`, { studentId: el.dataset.id, hidden: !el.checked });
    else return;
    if (!res.ok) { tch.error = res.error || 'Could not save that.'; paintT(); return; }
    await loadTeacher();
  }

  function teacherHTML(ctx) {
    if (ctx.classId !== tch.classId) Object.assign(tch, { classId: ctx.classId, lb: null, room: null, error: '' });
    tch.ctx = ctx;
    return `<div class="hwb hwb-card hwb-teacher" id="hwb-root">${teacherInner()}</div>`;
  }
  function bindTeacher(root, ctx) {
    const host = root.querySelector('#hwb-root');
    if (!host) return;
    tch.ctx = ctx;
    host.addEventListener('click', e => { const el = e.target.closest('[data-hwb]'); if (el) teacherAction(el); });
    host.addEventListener('change', e => { const el = e.target.closest('[data-hwb-change]'); if (el) teacherChange(el); });
    window.HW_CLASSROOM?.bindDrag(host, {
      call: (m, p, b) => call('teacher', m, `/api/classes/${encodeURIComponent(tch.classId)}/classroom${p}`, b),
      get: () => tch.room, set: r => { tch.room = r; }, paint: paintT, writable: !!ctx.writable,
    });
    if (tch.classId && !tch.lb) loadTeacher();
  }

  // The student's Refresh button: forget the age of the card so the next paint fetches fresh points.
  const refresh = () => { stu.loaded = 0; };

  // Sign-out: forget everything about the last student so the next student (or a Guest) never sees their board.
  function resetStudent() {
    Object.assign(stu, { loaded: 0, view: '', cat: 'practice', all: false, lb: null, room: null, gen: stu.gen + 1 });
    const host = document.getElementById('hwb-student');
    if (host) { host.hidden = true; host.innerHTML = ''; }
  }

  window.HW_BOARD = { teacherHTML, bindTeacher, mountStudent, call, refresh, resetStudent };
})();
