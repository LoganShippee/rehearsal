'use strict';
// App settings → Class setup. A side list holds three pages: Classes & times (here), Present screens
// (setup-class.js + setup-screens.js) and Routines & events (editor.js). Classes & times shows one bell
// schedule at a time with every class on it in one table: name, second line, times and roster.
// Loaded after editor.js and setup-class.js.

const SETUP_SUBS = [['times', 'Classes & times'], ['screens', 'Present screens'], ['routines', 'Routines & events']];
// The page you used last is remembered on this device. The older Planning tab's choice carries over once.
let SETUP_SUB = (() => {
  try {
    const v = localStorage.getItem('rehearsal-setup-tab');
    if (SETUP_SUBS.some(s => s[0] === v)) return v;
    const old = localStorage.getItem('rehearsal-plan-tab');
    if (old) return old === 'schedule' ? 'times' : 'routines';
  } catch { }
  return 'times';
})();
let ST_TPL = null;              // the bell schedule shown on Classes & times
const ST_ROSTER = new Set();    // rows with the roster open, by period id (a class that meets twice opens once)

function classSetupTab() {
  const nT = S.templates.length;
  const meta = {
    times: `${S.classes.length} ${S.classes.length === 1 ? 'class' : 'classes'} · ${nT} bell ${nT === 1 ? 'schedule' : 'schedules'}`,
    screens: 'Preview, copy, quick edit',
    routines: `${plural(S.routines.length, 'routine')} · ${plural(S.events.length, 'event')}`,
  };
  const body = SETUP_SUB === 'screens' ? scScreensPage() : SETUP_SUB === 'routines' ? stRoutinesPage() : stTimesPage();
  return `<div class="st-shell cs-shell">
    <aside class="card st-nav" aria-label="Class setup pages"><div class="st-nav-list">
      ${SETUP_SUBS.map(([k, l]) => `<button type="button" class="st-nav-btn cs-nav-btn${SETUP_SUB === k ? ' on' : ''}" data-action="setup-sub" data-sub="${k}"${SETUP_SUB === k ? ' aria-current="page"' : ''}><span>${l}</span><span class="cs-nav-meta">${esc(meta[k])}</span></button>`).join('')}
    </div></aside>
    <div class="st-body">${body}</div></div>`;
}
function showSetupSub(sub) {
  SETUP_SUB = sub; TAB = 'classes';
  try { localStorage.setItem('rehearsal-setup-tab', sub); } catch { }
}

// ---------- Classes & times
function stTpl() {
  let t = S.templates.find(x => x.id === ST_TPL);
  if (!t) { t = templateFor(new Date()) || S.templates[0] || null; ST_TPL = t?.id || null; }
  return t;
}
// A schedule's usual class length and passing time; new rows use them.
function stStd(t) {
  const len = Number(t?.std?.len), gap = Number(t?.std?.gap);
  return { len: len > 0 ? len : 50, gap: t?.std?.gap !== '' && gap >= 0 ? gap : 5 };
}
function stNextSlot(t) {
  const { len, gap } = stStd(t);
  const ends = t.periods.map(p => p.end).filter(Boolean).sort();
  const start = ends.length ? addMin(ends[ends.length - 1], gap) : '08:00';
  return { start, end: addMin(start, len) };
}
// What's wrong with each row's times: end before start, or two classes at once.
function stFlags(t) {
  const out = {};
  for (const p of t.periods) {
    if (p.start && p.end && p.start >= p.end) out[p.id] = 'Check times';
    else if (t.periods.some(q => q !== p && q.start && q.end && p.start < q.end && q.start < p.end && !(q.start >= q.end))) out[p.id] = 'Overlaps';
  }
  return out;
}
const stNamed = c => c.name.trim() && !/^new class$/i.test(c.name.trim());

function stStatus() {
  const has = id => S.templates.some(t => t.id === id);
  const now = new Date(), t = templateFor(now);
  const gaps = [1, 2, 3, 4, 5].filter(d => !has(S.weekdays[d]));
  if (!S.templates.length) return 'Add your classes with the time each one starts and ends. Rehearsal then switches the Present screen to each class on time.';
  return `${t ? `Today (${DAYS_SHORT[now.getDay()]}): ${esc(t.name)}, ${tplSummaryMeta(t)}.` : 'No bell schedule runs today.'}${gaps.length ? ` ${gaps.map(d => DAYS_SHORT[d]).join(', ')} ${gaps.length === 1 ? 'has' : 'have'} no bell schedule yet: set ${gaps.length === 1 ? 'it' : 'them'} under Weekly pattern.` : ''}`;
}

function stRow(t, ti, p, flag) {
  const c = S.classes.find(x => x.id === p.classId); if (!c) return '';
  const pi = t.periods.indexOf(p), cb = `classes.${S.classes.indexOf(c)}`, pb = `templates.${ti}.periods.${pi}`, open = ST_ROSTER.has(p.id);
  return `<div class="st-trow${open ? ' open' : ''}" data-st-row="${esc(p.id)}">
    <div class="st-cells">
      <span class="st-name-cell"><span class="swatch st-dot" style="background:${c.theme.bg};box-shadow:0 0 0 2px ${c.theme.accent}"></span>
        <input class="st-name" aria-label="Class name" data-bind="${cb}.name" data-st-cls="${esc(c.id)}" value="${esc(c.name)}" placeholder="Class name"></span>
      <input aria-label="Second line" data-bind="${cb}.subtitle" value="${esc(c.subtitle || '')}" placeholder="Period, room…">
      <input type="time" aria-label="Starts" data-bind="${pb}.start" value="${p.start || ''}">
      <input type="time" aria-label="Ends" data-bind="${pb}.end" value="${p.end || ''}">
      <span class="st-acts"><span class="st-flag" data-st-flag${flag ? '' : ' hidden'}>${flag || ''}</span>
        <button type="button" class="st-roster-btn" data-action="st-roster" data-p="${esc(p.id)}" aria-expanded="${open}">${IC('ico:users')} Roster · <span data-st-n="${esc(c.id)}">${c.roster.length}</span> ▾</button>
        <button class="iconbtn" data-action="per-del" data-k="${ti}" data-p="${pi}" title="Take off this bell schedule" aria-label="Take ${esc(c.name)} off this bell schedule">${IC('ico:close')}</button></span>
    </div>
    ${open ? `<div class="st-roster">
      <textarea rows="5" data-type="lines" data-bind="${cb}.roster" data-st-roster="${esc(c.id)}" aria-label="Roster for ${esc(c.name)}" placeholder="Avery&#10;Jordan&#10;…">${esc(c.roster.join('\n'))}</textarea>
      <div class="row"><span class="small muted">One name per line, for the name picker and group maker.</span><span class="grow"></span>
        <span class="st-hw-pick" data-st-hw="${esc(c.id)}"><button class="btn small" data-action="st-hw-roster" data-c="${esc(c.id)}">Use a Homework class list…</button></span>
        <button class="btn small" data-action="tab" data-tab="homework">Homework students</button></div>
    </div>` : ''}
  </div>`;
}

function stTimesPage() {
  const t = stTpl(), ti = S.templates.indexOf(t), std = stStd(t);
  const held = P.pinned && S.classes.find(c => c.id === P.pinned);
  const flags = t ? stFlags(t) : {};
  const rows = t ? t.periods.slice().sort((a, b) => (a.start || '').localeCompare(b.start || '')).map(p => stRow(t, ti, p, flags[p.id])).join('') : '';
  const onIds = new Set(t ? t.periods.map(p => p.classId) : []);
  const notOn = S.classes.filter(c => !onIds.has(c.id) && stNamed(c));
  const named = S.classes.filter(stNamed);
  const sched = t ? `<div class="st-seg" role="tablist" aria-label="Bell schedule">${S.templates.map(x => `<button type="button" role="tab" class="${x === t ? 'on' : ''}" aria-selected="${x === t}" data-action="st-tpl" data-id="${esc(x.id)}">${esc(x.name || 'Untitled')}</button>`).join('')}</div>
      <details class="setup-overflow"><summary class="btn small" title="More for this bell schedule" aria-label="More for this bell schedule">⋯</summary>
        <div class="setup-overflow-menu">
          <button type="button" data-action="st-tpl-rename">Rename</button>
          <button type="button" data-action="tpl-dup" data-k="${ti}">Duplicate</button>
          <button type="button" class="danger" data-action="tpl-del" data-k="${ti}">${IC('ico:trash')} Delete</button>
        </div></details>` : '<b>Bell schedule</b>';
  return `<div class="card st-times">
    <div class="st-head">${sched}
      <button class="btn small" data-action="st-tpl-add">+ New bell schedule</button>
      <span class="grow"></span>
      ${t ? `<label class="st-std">Class length <input type="number" min="5" max="300" data-type="num" data-bind="templates.${ti}.std.len" value="${std.len}"> min</label>
      <label class="st-std">Passing <input type="number" min="0" max="60" data-type="num" data-bind="templates.${ti}.std.gap" value="${std.gap}"> min</label>` : ''}
    </div>
    <p class="desc st-status">${stStatus()}</p>
    ${held ? `<div class="row st-held"><span class="small muted">The Present screen is showing <b>${esc(held.name)}</b> only, so it won’t switch classes by itself.</span><button class="btn small" data-action="sched-resume">Resume schedule</button></div>` : ''}
    ${rows ? `<div class="st-list"><div class="st-cells st-colhead" aria-hidden="true"><span>Class</span><span>Second line</span><span>Starts</span><span>Ends</span><span></span></div>${rows}</div>`
      : `<div class="empty">No classes on ${t ? esc(t.name) : 'a bell schedule'} yet. Add one below, or paste your school’s list.</div>`}
    ${notOn.length && t ? `<div class="st-noton"><span class="small muted">Not on ${esc(t.name)}:</span>${notOn.map(c => `<button type="button" class="st-chip" data-action="st-add" data-c="${esc(c.id)}" title="Add ${esc(c.name)} to ${esc(t.name)}">+ ${esc(c.name)}</button>`).join('')}</div>` : ''}
    <div class="st-addrow">
      <select data-action-change="st-add-sel" aria-label="Add a class"><option value="">+ Add a class</option>
        ${named.map(c => `<option value="${esc(c.id)}">${esc(c.name)}${c.subtitle ? ' · ' + esc(c.subtitle) : ''}</option>`).join('')}
        <option value="__new">New class…</option></select>
      <span class="small muted" data-st-hint>Starts ${std.gap} min after the last class and lasts ${std.len} min.</span>
      <span class="grow"></span>
      <button class="btn small" data-action="paste-open" data-mode="paste"${t ? ` data-tpl="${esc(t.id)}"` : ''}>Paste a list</button>
    </div>
  </div>
  ${stWeekHTML()}
  <div class="card${S.settings.sim.on ? ' st-sim-on' : ''}" id="st-sim-card">
    <div class="card-head"><h2>Test mode</h2>${S.settings.sim.on ? '<span class="setup-badge" data-sim-badge>On</span>' : ''}</div>
    <p class="desc">Pretend it’s a different time so you can watch your bell schedule and automatic actions run. The Present screen shows a red TEST TIME badge while this is on.</p>
    <div class="row"><label class="chk"><input type="checkbox" data-action-change="sim-on" ${S.settings.sim.on ? 'checked' : ''}> Pretend the time is</label><input type="time" value="${S.settings.sim.time}" data-action-change="sim-time">
    <span class="small muted">Tip: set it to a minute before a class starts.</span></div>
  </div>`;
}
function stWeekHTML() {
  const opts = (sel, extra = '') => `${extra}${S.templates.map(t => `<option value="${t.id}" ${sel === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}`;
  const ovs = Object.entries(S.overrides).sort(([a], [b]) => a.localeCompare(b));
  return `<div class="setup-plan-grid">
    <div class="card"><h2>Weekly pattern</h2><p class="desc">Which bell schedule runs on each day of the week.</p>
      <div class="week">${DAYS_SHORT.map((d, i) => `<label class="fld"><span>${d}</span><select data-bind="weekdays.${i}" data-rerender>${opts(S.weekdays[i], `<option value="">No school</option>`)}</select></label>`).join('')}</div></div>
    <div class="card"><div class="card-head"><h2>Special days</h2><span class="grow"></span><button class="btn small" data-action="ov-add">+ Add date</button></div>
      <p class="desc">Early release, assemblies, holidays: swap in a different bell schedule (or no school) for one date.</p>
      ${ovs.length ? `<table class="tbl"><tr><th>Date</th><th>Schedule</th><th></th></tr>${ovs.map(([k, v]) => `<tr><td><input type="date" value="${esc(k)}" data-action-change="ov-date" data-old="${esc(k)}"> <span class="small muted">${longDate(parseKey(k))}</span></td><td><select data-bind="overrides.${k}" data-rerender>${opts(v, `<option value="none" ${v === 'none' ? 'selected' : ''}>No school</option>`)}</select></td><td style="width:30px"><button class="iconbtn" data-action="ov-del" data-k="${k}">${IC('ico:close')}</button></td></tr>`).join('')}</table>` : '<div class="empty">No special days.</div>'}
    </div>
  </div>`;
}

// ---------- Routines & events
function stRoutinesPage() {
  return `${routinesTab()}${eventsTab()}
    <div class="sc-folds">${scFold('notes', 'Lesson notes &amp; print', 'Notes for each class and day', notesTab())}</div>`;
}

// Put a class on the shown bell schedule at the next free time. With no bell schedule yet, make one first.
function stAddPeriod(c) {
  let t = stTpl();
  if (!t) {
    t = { id: uid(), name: 'Regular day', periods: [], std: { len: 50, gap: 5 } };
    S.templates.push(t); ST_TPL = t.id;
    for (const d of [1, 2, 3, 4, 5]) if (!S.weekdays[d]) S.weekdays[d] = t.id;
  }
  const p = { id: uid(), classId: c.id, ...stNextSlot(t) };
  t.periods.push(p);
  return p;
}
function stAfterAdd(p, isNew) {
  save(); renderEditor();
  const row = document.querySelector(`[data-st-row="${CSS.escape(p.id)}"]`);
  row?.scrollIntoView({ block: 'nearest' });
  if (isNew) { const n = row?.querySelector('.st-name'); n?.focus(); n?.select(); }
  if (P.pinned) toast('To switch classes automatically, choose Resume schedule on the Present screen.', 5500);
}

Object.assign(A, {
  'setup-sub': el => { showSetupSub(el.dataset.sub); renderEditor(); $('#e-main').scrollTop = 0; },
  'st-tpl': el => { ST_TPL = el.dataset.id; ST_ROSTER.clear(); renderEditor(); },
  'st-tpl-add': () => {
    const name = prompt('Name the new bell schedule (for example Early release or B day):', ''); if (name == null) return;
    const cur = stTpl(), t = { id: uid(), name: name.trim() || 'New schedule', periods: [], std: { ...stStd(cur) } };
    S.templates.push(t); ST_TPL = t.id; save(); renderEditor();
  },
  'st-tpl-rename': () => {
    const t = stTpl(); if (!t) return;
    const name = prompt('Rename this bell schedule:', t.name); if (name == null || !name.trim()) return;
    t.name = name.trim(); save(); renderEditor();
  },
  'st-roster': el => { const id = el.dataset.p; ST_ROSTER.has(id) ? ST_ROSTER.delete(id) : ST_ROSTER.add(id); renderEditor(); document.querySelector(`[data-st-row="${CSS.escape(id)}"] textarea`)?.focus(); },
  'st-add': el => { const c = S.classes.find(x => x.id === el.dataset.c); if (c) stAfterAdd(stAddPeriod(c), false); },
  // Fill a roster from an Online Homework class: pick the class, then its students' names replace the list (with Undo).
  'st-hw-roster': async el => {
    const c = S.classes.find(x => x.id === el.dataset.c), host = el.closest('[data-st-hw]'), api = window.HW_TEACHER_API;
    if (!c || !host) return;
    if (!api?.getToken?.()) return toast('Sign in to Online Homework first, on the Homework tab.');
    host.textContent = 'Loading…';
    const list = await api.listClasses(false).catch(() => null);
    const classes = list?.classes?.filter(x => !x.archivedAt) || [];
    if (!host.isConnected) return;
    if (!classes.length) { host.textContent = list?.ok ? 'No Homework classes yet.' : 'Homework unavailable.'; return; }
    host.innerHTML = `<select aria-label="Homework class"><option value="">Choose a Homework class…</option>${classes.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select>`;
    const sel = host.querySelector('select'); sel.focus();
    sel.onchange = async () => {
      if (!sel.value) return;
      const res = await api.listStudents(sel.value).catch(() => null);
      const names = (res?.students || []).map(s => String(s.displayName || '').trim()).filter(Boolean);
      if (!names.length) return toast(res?.ok === false || !res ? 'Couldn’t load that class. Try again.' : 'That Homework class has no students yet.');
      const prev = c.roster.slice();
      c.roster = names; save(); renderEditor();
      undoToast(`${c.name}: roster replaced with ${plural(names.length, 'name')} from Homework.`, () => { c.roster = prev; save(); renderEditor(); });
    };
  },
});
Object.assign(CHANGE, {
  'st-add-sel': el => {
    const v = el.value; el.value = ''; if (!v) return;
    if (v === '__new') { const c = newClass('New class'); S.classes.push(c); SEL_CLASS = c.id; stAfterAdd(stAddPeriod(c), true); return; }
    const c = S.classes.find(x => x.id === v); if (c) stAfterAdd(stAddPeriod(c), false);
  },
});

// Typing in the table updates its flags, roster counts, names and hint in place. Redrawing the page
// here would take the cursor away from the next box the teacher clicks.
document.addEventListener('input', e => {
  const el = e.target, page = el.closest?.('.st-times'); if (!page) return;
  const t = stTpl(); if (!t) return;
  if (el.dataset.stRoster) { const c = S.classes.find(x => x.id === el.dataset.stRoster); page.querySelectorAll(`[data-st-n="${CSS.escape(el.dataset.stRoster)}"]`).forEach(s => { s.textContent = c ? c.roster.length : 0; }); return; }
  if (el.dataset.stCls) {
    const c = S.classes.find(x => x.id === el.dataset.stCls);
    page.querySelectorAll(`option[value="${CSS.escape(el.dataset.stCls)}"]`).forEach(o => { o.textContent = (c?.name || '') + (c?.subtitle ? ' · ' + c.subtitle : ''); });
    page.querySelectorAll(`[data-st-cls="${CSS.escape(el.dataset.stCls)}"]`).forEach(i => { if (i !== el) i.value = c?.name || ''; });
  }
  if (/\.std\.(len|gap)$/.test(el.dataset.bind || '')) { const s = stStd(t), h = page.querySelector('[data-st-hint]'); if (h) h.textContent = `Starts ${s.gap} min after the last class and lasts ${s.len} min.`; }
  const flags = stFlags(t);
  page.querySelectorAll('[data-st-row]').forEach(row => {
    const f = flags[row.dataset.stRow] || '', box = row.querySelector('[data-st-flag]');
    if (box) { box.textContent = f; box.hidden = !f; }
  });
});
