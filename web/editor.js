'use strict';
// Setup editor tabs, automation timeline, notes/print, events, library, tutorials, settings & updates (loaded after app.js).
// ============================================================ EDITOR
const TABS = [['classes', 'Classes'], ['planning', 'Planning'], ['homework', 'Homework'], ['resources', 'Resources'], ['settings', 'Settings']];
// "Planning" holds what used to be four tabs. The one you used last is remembered on this device.
const PLAN_SUBS = [['schedule', 'Bell schedule'], ['routines', 'Daily routines'], ['notes', 'Notes & print'], ['events', 'Events']];
let PLAN_SUB = (() => { try { const v = localStorage.getItem('rehearsal-plan-tab'); return PLAN_SUBS.some(s => s[0] === v) ? v : 'schedule'; } catch { return 'schedule'; } })();
const OPEN_TPLS = new Set();
let EV_FILTER = 'all';
let LIB_FILTER = 'all';
let LIB_SEARCH = '';

function planningTab() {
  const bar = `<div class="set-tabs" role="tablist">${PLAN_SUBS.map(([k, v]) => `<button type="button" role="tab" class="set-tab ${PLAN_SUB === k ? 'on' : ''}" aria-selected="${PLAN_SUB === k}" data-action="plan-sub" data-sub="${k}">${v}</button>`).join('')}</div>`;
  return bar + ({ schedule: scheduleTab, routines: routinesTab, notes: notesTab, events: eventsTab }[PLAN_SUB])();
}
// Before import/reset replaces everything: keep the old data (a spare copy in the browser, if it fits) and return an undo.
function keepOldData() {
  const old = JSON.stringify(S);
  try { localStorage.setItem('rehearsal-pre-reset', old); } catch { }
  return () => { S = JSON.parse(old); save(); renderEditor(); };
}
function renderEditor() {
  // a focused field that is about to be rebuilt can throw when it loses focus mid-rebuild
  try { const a = document.activeElement; if (a && a !== document.body && $('#e-main')?.contains(a)) a.blur(); } catch { }
  setTimeout(loadBackups, 0);                         // fills the backup list if Settings is showing
  const scroll = $('#e-main')?.scrollTop || 0;
  app().innerHTML = `<div class="editor">
    <header class="e-top"><button class="brand" data-action="tab" data-tab="settings" title="Rehearsal ${esc(WEB_VERSION)} — click for updates and Settings"><img class="brand-ico" src="icon-192.png" alt="" width="26" height="26"> Rehearsal <span class="ver">${esc(WEB_VERSION)}</span></button>
      <nav class="tabs">${TABS.map(([k, v]) => `<button class="tab ${TAB === k ? 'on' : ''}" data-action="tab" data-tab="${k}">${v}</button>`).join('')}</nav>
      <div class="setup-top-actions">
        <button class="setup-help-pill ${TAB === 'tutorials' ? 'on' : ''}" data-action="tab" data-tab="tutorials" title="Tutorials, guided tours & bug reports">? Help &amp; Tutorials</button>
        <button class="btn primary" data-action="present">${IC('ico:play')} Present</button>
      </div></header>
    <div class="e-main" id="e-main"><div class="e-wrap">${tabHTML()}</div></div></div>`;
  $('#e-main').scrollTop = scroll;
  if (TAB === 'homework' && typeof window.HW_TEACHER?.mount === 'function') window.HW_TEACHER.mount($('#hw-teacher-root'));
  if (TAB === 'settings' && typeof window.HW_TEACHER?.mountSettingsCard === 'function') window.HW_TEACHER.mountSettingsCard($('#hw-settings-card'));
  if (TAB === 'resources') window.RESOURCES?.mount($('#res-root'));
}
function tabHTML() {
  switch (TAB) {
    case 'classes': return classesTab();
    case 'homework': return typeof window.HW_TEACHER?.renderTab === 'function' ? window.HW_TEACHER.renderTab() : '<div class="card"><div class="empty">Online Homework could not load.</div></div>';
    case 'planning': return planningTab();
    case 'resources': return window.RESOURCES?.renderTab() || '<div class="card"><div class="empty">Resources could not load.</div></div>';
    case 'library': return libraryTab();
    case 'tutorials': return helpTutorialsCard();
    case 'settings': return settingsTab();
  }
  return '';
}
window.__openHomeworkTab = () => { TAB = 'homework'; VIEW === 'edit' ? renderEditor() : go('edit'); };

// ---------- classes (see web/setup-class.js)

function autoRow(a, path, cls, k, kind) {
  const when = kind === 'class'
    ? `<input type="number" min="0" step="0.5" data-type="num" data-bind="${path}.offset" value="${a.offset ?? 0}"> min
       <select data-bind="${path}.anchor"><option value="start" ${a.anchor !== 'end' ? 'selected' : ''}>after start</option><option value="end" ${a.anchor === 'end' ? 'selected' : ''}>before end</option></select>`
    : `<input type="time" data-bind="${path}.time" value="${a.time || ''}">
       <div class="row" style="gap:3px">${DAYS_SHORT.map((d, di) => `<button class="btn small ${(a.days || []).includes(di) ? 'primary' : ''}" data-action="routine-day" data-k="${k}" data-d="${di}" style="padding:2px 6px">${d[0]}</button>`).join('')}</div>
       <label class="chk small setup-routine-schooldays" title="Only run on days that have a bell schedule"><input type="checkbox" data-bind="${path}.schoolDaysOnly" ${a.schoolDaysOnly ? 'checked' : ''}> School days only</label>`;
  return `<div class="auto-row">
    <input type="checkbox" ${a.enabled !== false ? 'checked' : ''} data-bind="${path}.enabled" title="On/off">
    <div class="auto-when">${when}</div>
    <div class="auto-fields"><label class="fld"><span>Do this</span><select data-bind="${path}.action" data-rerender>${Object.entries(ACTION_TYPES).map(([v, l]) => `<option value="${v}" ${a.action === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>${actionFields(a, path, cls)}</div>
    <button class="iconbtn" data-action="${kind === 'class' ? 'auto-del' : 'routine-del'}" data-k="${k}">${IC('ico:close')}</button></div>`;
}
function actionFields(a, base, cls) {
  const f = (label, html, wide = false) => `<label class="fld ${wide ? 'wide' : ''}"><span>${label}</span>${html}</label>`;
  const txt = (k, ph = '') => `<input data-bind="${base}.${k}" value="${esc(a[k] ?? '')}" placeholder="${esc(ph)}">`;
  const num = (k, step = 1, w = 80) => `<input type="number" min="0" step="${step}" data-type="num" data-bind="${base}.${k}" value="${a[k] ?? ''}" style="width:${w}px">`;
  const snd = k => `<select data-bind="${base}.${k}">${soundOptions(a[k] || 'chime')}</select>`;
  switch (a.action) {
    case 'message': return f('Message', txt('text', 'What should the screen say?'), true) + f('Seconds', num('seconds'));
    case 'timer': return f('Label', txt('label', 'e.g. Warm-up')) + f('Minutes', num('minutes', 0.5)) + f('End sound', snd('sound')) + f('Then show', txt('endMessage', "Time's up!"), true) +
      `<label class="chk"><input type="checkbox" data-bind="${base}.stopMusic" ${a.stopMusic ? 'checked' : ''}> Stop music at end</label>`;
    case 'sound': return f('Sound', snd('sound')) + `<button class="btn small" data-action="test-sound" data-s="${esc(a.sound || 'chime')}" style="align-self:flex-end">${IC('ico:play')} Test</button>`;
    case 'musicStart': {
      const af = audioFiles();
      if (!af.length) return `<div class="small muted" style="align-self:center">No music files yet — <button type="button" class="btn small" data-action="tab" data-tab="library">Open Library…</button></div>`;
      return f('Music', `<select data-bind="${base}.fileId"><option value="">Choose…</option>${af.map(([id, x]) => `<option value="${id}" ${a.fileId === id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`) + f('Volume %', num('volume', 5)) +
        `<label class="chk"><input type="checkbox" data-bind="${base}.loop" ${a.loop !== false ? 'checked' : ''}> Loop</label>`;
    }
    case 'resource': return cls ? f('Resource', `<select data-bind="${base}.resourceId"><option value="">Choose…</option>${cls.resources.map(r => `<option value="${r.id}" ${a.resourceId === r.id ? 'selected' : ''}>${esc(r.title)}</option>`).join('')}</select>`) : '<div class="small muted">Shows a resource of the current class.</div>';
    case 'agenda': return cls ? f('Step', `<select data-type="num" data-bind="${base}.step">${cls.agenda.map((x, i) => `<option value="${i}" ${Number(a.step) === i ? 'selected' : ''}>${i + 1}. ${esc(x.text)}</option>`).join('')}</select>`) : f('Step #', num('step'));
    case 'signal': return f('Text', txt('text', 'Silent'), true) + f('Color', `<input type="color" data-bind="${base}.color" value="${a.color || '#e63946'}">`);
    default: return '';
  }
}

// ---------- schedule
const PER_ERR = '<div class="per-err">End time must be after start time (check AM/PM)</div>';
function tplSummaryMeta(t) {
  const n = t.periods.length;
  const starts = t.periods.map(p => p.start).filter(Boolean).sort();
  const ends = t.periods.map(p => p.end).filter(Boolean).sort();
  const span = starts.length && ends.length ? `${fmtHM(starts[0])}–${fmtHM(ends[ends.length - 1])}` : '';
  const hasBad = t.periods.some(p => p.start && p.end && p.start >= p.end);
  return `${n} ${n === 1 ? 'period' : 'periods'}${span ? ' · ' + span : ''}${hasBad ? ' · ⚠ check times' : ''}`;
}
// The first thing on the Bell schedule page: how to add classes and times, what runs today, and,
// when the Present screen is held on one class, the way back to following the schedule.
function schedStartCard() {
  const has = id => S.templates.some(t => t.id === id);
  const now = new Date(), t = templateFor(now);
  const gaps = [1, 2, 3, 4, 5].filter(d => !has(S.weekdays[d]));
  const status = !S.templates.length
    ? 'Add your classes with the time each one starts and ends. Rehearsal then switches the Present screen to each class on time.'
    : `${t ? `Today (${DAYS_SHORT[now.getDay()]}): ${esc(t.name)}, ${tplSummaryMeta(t)}.` : 'No bell schedule runs today.'}${gaps.length ? ` ${gaps.map(d => DAYS_SHORT[d]).join(', ')} ${gaps.length === 1 ? 'has' : 'have'} no bell schedule yet: set ${gaps.length === 1 ? 'it' : 'them'} under Weekly pattern.` : ''}`;
  const held = P.pinned && S.classes.find(c => c.id === P.pinned);
  return `<div class="card"><div class="card-head"><h2>Classes &amp; times</h2><span class="grow"></span>
      <button class="btn small" data-action="paste-open" data-mode="paste">Paste a list</button>
      <button class="btn small primary" data-action="paste-open" data-mode="type">Add classes &amp; times</button></div>
    <p class="desc" style="margin:0">${status}</p>
    ${held ? `<div class="row" style="margin-top:8px"><span class="small muted">The Present screen is showing <b>${esc(held.name)}</b> only, so it won’t switch classes by itself.</span><button class="btn small" data-action="sched-resume">Resume schedule</button></div>` : ''}
  </div>`;
}
function scheduleTab() {
  const opts = (sel, extra = '') => `${extra}${S.templates.map(t => `<option value="${t.id}" ${sel === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}`;
  const today = new Date();
  const days = [...Array(14)].map((_, i) => { const d = new Date(today); d.setDate(d.getDate() + i); return d; });
  const ovs = Object.entries(S.overrides).sort(([a], [b]) => a.localeCompare(b));
  const sim = S.settings.sim;
  return `${schedStartCard()}
  <div class="setup-plan-grid">
    <div class="card"><h2>Weekly pattern</h2><p class="desc">Which bell schedule runs on each day of the week.</p>
      <div class="week">${DAYS_SHORT.map((d, i) => `<label class="fld"><span>${d}</span><select data-bind="weekdays.${i}" data-rerender>${opts(S.weekdays[i], `<option value="">No school</option>`)}</select></label>`).join('')}</div></div>
    <div class="card"><h2>Next 2 weeks</h2><p class="desc">Preview of upcoming school days with special days applied.</p>
      <div class="days14">${days.map(d => { const t = templateFor(d); return `<div class="day-cell ${dateKey(d) === dateKey(today) ? 'today' : ''}"><b>${DAYS_SHORT[d.getDay()]} ${d.getMonth() + 1}/${d.getDate()}</b>${t ? `<span data-tpl-label="${esc(t.id)}">${esc(t.name)}</span>` : '<span class="muted">—</span>'}</div>`; }).join('')}</div></div>
  </div>
  <div class="card"><div class="card-head"><h2>Special days</h2><span class="grow"></span><button class="btn small" data-action="ov-add">+ Add date</button></div>
    <p class="desc">Early release, assemblies, holidays — swap in a different bell schedule (or no school) for one date.</p>
    ${ovs.length ? `<table class="tbl"><tr><th>Date</th><th>Schedule</th><th></th></tr>${ovs.map(([k, v]) => `<tr><td><input type="date" value="${esc(k)}" data-action-change="ov-date" data-old="${esc(k)}"> <span class="small muted">${longDate(parseKey(k))}</span></td><td><select data-bind="overrides.${k}" data-rerender>${opts(v, `<option value="none" ${v === 'none' ? 'selected' : ''}>No school</option>`)}</select></td><td style="width:30px"><button class="iconbtn" data-action="ov-del" data-k="${k}">${IC('ico:close')}</button></td></tr>`).join('')}</table>` : '<div class="empty">No special days.</div>'}
  </div>
  <div class="setup-tpl-list">
    <div class="row" style="margin-bottom:2px"><h2 style="margin:0;font-size:15px">Bell schedules</h2><span class="grow"></span><button class="btn small" data-action="tpl-add">+ New bell schedule</button></div>
    ${S.templates.map((t, ti) => {
      const open = OPEN_TPLS.has(t.id) || (S.templates.length === 1 && !OPEN_TPLS.size);
      return `<details class="card setup-tpl-card" data-tpl-id="${esc(t.id)}" ${open ? 'open' : ''}>
        <summary class="setup-tpl-sum"><span class="setup-tpl-name">${esc(t.name || 'Untitled schedule')}</span><span class="small muted setup-tpl-meta">${esc(tplSummaryMeta(t))}</span><span class="grow"></span><span class="setup-tpl-hint small muted">Edit</span></summary>
        <div class="setup-tpl-body">
          <div class="card-head"><input data-bind="templates.${ti}.name" value="${esc(t.name)}" style="font-weight:700;font-size:15px"><span class="grow"></span>
            <button class="btn small" data-action="tpl-dup" data-k="${ti}">Duplicate</button><button class="btn small danger" data-action="tpl-del" data-k="${ti}">Delete</button></div>
          <table class="tbl"><tr><th>Class</th><th style="width:150px">Starts</th><th style="width:150px">Ends</th><th style="width:30px"></th></tr>
          ${t.periods.map((p, pi) => {
            const bad = p.start && p.end && p.start >= p.end;
            return `<tr class="${bad ? 'per-bad' : ''}"><td><select data-bind="templates.${ti}.periods.${pi}.classId">${S.classes.map(c => `<option value="${c.id}" ${p.classId === c.id ? 'selected' : ''}>${esc(c.name)}${c.subtitle ? ' · ' + esc(c.subtitle) : ''}</option>`).join('')}</select>${bad ? PER_ERR : ''}</td>
            <td><input type="time" data-bind="templates.${ti}.periods.${pi}.start" value="${p.start}"></td><td><input type="time" data-bind="templates.${ti}.periods.${pi}.end" value="${p.end}"></td>
            <td><button class="iconbtn" data-action="per-del" data-k="${ti}" data-p="${pi}">${IC('ico:close')}</button></td></tr>`;
          }).join('')}</table>
          <div class="row" style="margin-top:8px;gap:6px"><button class="btn small" data-action="per-add" data-k="${ti}">+ Period</button><button class="btn small" data-action="paste-open" data-mode="type" data-tpl="${esc(t.id)}">Add classes &amp; times</button></div>
        </div>
      </details>`;
    }).join('')}
  </div>
  <div class="card${sim.on ? ' st-sim-on' : ''}" id="st-sim-card">
    <div class="card-head"><h2>Test mode</h2>${sim.on ? '<span class="setup-badge" data-sim-badge>On</span>' : ''}</div>
    <p class="desc">Pretend it’s a different time so you can watch your bell schedule and automatic actions run. The Present screen shows a red TEST TIME badge while this is on.</p>
    <div class="row"><label class="chk"><input type="checkbox" data-action-change="sim-on" ${sim.on ? 'checked' : ''}> Pretend the time is</label><input type="time" value="${sim.time}" data-action-change="sim-time">
    <span class="small muted">Tip: set it to a minute before a class starts.</span></div>
  </div>`;
}

// ---------- routines
function routinesTab() {
  return `<div class="card"><div class="card-head"><h2>Daily routines</h2><span class="grow"></span><button class="btn small" data-action="routine-add">+ Add routine</button></div>
    <p class="desc">Things that happen at a set clock time, whatever class is on — morning music, lunch reminders, end-of-day announcements. Tick “School days only” on a routine to skip weekends and no-school days.</p>
    ${S.routines.map((r, k) => autoRow(r, `routines.${k}`, null, k, 'routine')).join('') || '<div class="empty">No routines yet.</div>'}
  </div>`;
}

// ============================================================ automation timeline (Classes tab)
// A class period laid out left→right. Lanes: Agenda, Messages, Timers, Sound & music, Screen.
// Drag an event to move it, drag its right-edge handle to change how long it lasts, drag a chip
// from the palette (or double-click a lane) to add one, click to select and edit details.
const TL_LANES = [
  { key: 'agenda', label: 'Agenda' },
  { key: 'msg', label: 'Messages', types: ['message'], def: 'message' },
  { key: 'timer', label: 'Timers', types: ['timer'], def: 'timer' },
  { key: 'audio', label: 'Sound & music', types: ['sound', 'musicStart', 'musicStop'], def: 'sound' },
  { key: 'screen', label: 'Screen', types: ['resource', 'warmup', 'agenda', 'signal', 'clearSignal'], def: 'signal' },
];
const TL_PALETTE = [
  ['message', `${IC('ico:message')} Message`], ['timer', `${IC('ico:timer')} Timer`], ['sound', `${IC('ico:bell')} Sound`], ['musicStart', `${IC('ico:music')} Music`], ['musicStop', `${IC('ico:stop')} Stop music`],
  ['resource', `${IC('ico:image')} Resource`], ['warmup', `${IC('ico:warmup')} Warm-up`], ['agenda', `${IC('ico:agenda')} Agenda step`], ['signal', `${IC('ico:signal')} Signal`], ['clearSignal', `${IC('ico:close')} Clear signal`],
];
const TL_SNAP = 0.25;              // quarter-minute (15 s) steps
let TL_SEL = null;                 // automation id, or 'ag:<index>'
let TL = null;                     // active drag
const laneOf = type => TL_LANES.find(l => l.types && l.types.includes(type))?.key || 'screen';
const tlSnap = m => Math.round(m / TL_SNAP) * TL_SNAP;
const fmtMin = m => { const s = Math.round(m * 60), mm = Math.floor(s / 60), ss = s % 60; return ss ? `${mm}:${pad(ss)}` : `${mm} min`; };

/** How long this class's period is (longest on any bell schedule), plus a start time for clock labels. */
function classPeriod(cls) {
  let best = null;
  for (const t of S.templates) for (const p of t.periods) {
    if (p.classId !== cls.id || !p.start || !p.end) continue;
    const len = (atTime(new Date(), p.end) - atTime(new Date(), p.start)) / 60000;
    if (len > 0 && (!best || len > best.len)) best = { len, start: p.start };
  }
  return best || { len: 50, start: '' };
}
const tlDur = a => a.action === 'timer' ? (Number(a.minutes) || 1) : (a.action === 'musicStart' || a.action === 'signal') ? (Number(a.minutes) || 0) : 0;
const tlStart = (a, D) => a.anchor === 'end' ? D - (Number(a.offset) || 0) : (Number(a.offset) || 0);
function tlSetStart(a, t, D) { t = clamp(tlSnap(t), 0, D); a.offset = a.anchor === 'end' ? +(D - t).toFixed(2) : +t.toFixed(2); }
function tlLabel(a, cls) {
  switch (a.action) {
    case 'message': return (a.text || 'Message');
    case 'timer': return `${a.label || 'Timer'} · ${fmtMin(Number(a.minutes) || 1)}`;
    case 'sound': return (BUILTIN_SOUNDS[a.sound] || S.files[(a.sound || '').slice(5)]?.name || 'Sound');
    case 'musicStart': return (S.files[a.fileId]?.name || 'Music') + (a.minutes ? '' : ' →');
    case 'musicStop': return 'Stop music';
    case 'resource': return (cls.resources.find(r => r.id === a.resourceId)?.title || 'Resource');
    case 'warmup': return 'Warm-up';
    case 'agenda': return (cls.agenda[Number(a.step) || 0]?.text || `Step ${(Number(a.step) || 0) + 1}`);
    case 'signal': return (a.text || 'Signal');
    case 'clearSignal': return 'Clear signal';
  }
  return a.action;
}
/** Agenda steps as back-to-back blocks; steps without minutes share whatever time is left. */
function tlAgendaBlocks(cls, D) {
  const set = cls.agenda.reduce((s, x) => s + (Number(x.min) || 0), 0);
  const unset = cls.agenda.filter(x => !(Number(x.min) > 0)).length;
  const share = unset ? Math.max(1, (D - set) / unset) : 0;
  let t = 0;
  return cls.agenda.map((x, k) => { const len = Number(x.min) > 0 ? Number(x.min) : share; const b = { k, t, len, guess: !(Number(x.min) > 0), text: x.text }; t += len; return b; });
}
/** Put overlapping events of one lane on separate rows (markers count their label's width). */
function tlRows(items, D, cls) {
  const minPerPx = D / 760;   // approx. track width; good enough for spacing labels
  for (const it of items) {
    if (it.d > 0) { it.s = it.t; it.e = it.t + it.d; continue; }
    const w = Math.min(220, 7 * tlLabel(it.a, cls).length + 30) * minPerPx;
    it.flip = it.t > D * 0.7;
    it.s = it.flip ? it.t - w : it.t; it.e = it.flip ? it.t : it.t + w;
  }
  const rows = [];
  for (const it of [...items].sort((a, b) => a.s - b.s)) {
    let r = rows.findIndex(end => end <= it.s + 0.01);
    if (r < 0) { r = rows.length; rows.push(0); }
    rows[r] = it.e; it.row = r;
  }
  return Math.max(1, rows.length);
}

function timelineCard(cls, ci) {
  const per = classPeriod(cls), D = per.len;
  const pct = m => (clamp(m, 0, D) / D * 100).toFixed(3) + '%';
  const step = D <= 30 ? 5 : D <= 70 ? 5 : D <= 120 ? 10 : 15;
  let ruler = '';
  for (let m = 0; m < D - step * 1.1; m += step) {
    const clock = per.start ? fmtHM(addMin(per.start, Math.round(m))) : '';
    ruler += `<div class="tl-tick" style="left:${pct(m)}"><span>${m === 0 ? 'Start' : m + 'm'}${clock ? `<em>${clock}</em>` : ''}</span></div>`;
  }
  ruler += `<div class="tl-tick end" style="left:100%"><span>End${per.start ? `<em>${fmtHM(addMin(per.start, Math.round(D)))}</em>` : ''}</span></div>`;

  const lanes = TL_LANES.map(L => {
    let body = '', rowsN = 1;
    if (L.key === 'agenda') {
      body = tlAgendaBlocks(cls, D).map(b => `<div class="tl-ev tl-ag ${b.guess ? 'guess' : ''} ${TL_SEL === 'ag:' + b.k ? 'sel' : ''}" data-tl-ag="${b.k}" style="left:${pct(b.t)};width:${pct(b.len)};top:4px"
          title="${esc(b.text)} — ${b.guess ? 'no length set (sharing leftover time)' : fmtMin(b.len)}"><span>${b.k + 1}. ${esc(b.text || 'Step')}</span><i class="tl-h" data-tl-handle="ag:${b.k}"></i></div>`).join('')
        || `<div class="tl-empty">Add steps under Today’s plan above to see them here.</div>`;
    } else {
      const items = cls.automations.map((a, k) => ({ a, k, t: tlStart(a, D), d: tlDur(a) })).filter(x => laneOf(x.a.action) === L.key);
      rowsN = tlRows(items, D, cls);
      body = items.map(({ a, t, d, row, flip }) => {
        const bar = d > 0, canGrow = ['timer', 'musicStart', 'signal'].includes(a.action);
        return `<div class="tl-ev ${bar ? 'bar' : 'mark'} ${!bar && flip ? 'flip' : ''} ${a.enabled === false ? 'off' : ''} ${TL_SEL === a.id ? 'sel' : ''} k-${a.action}" data-tl-id="${a.id}"
          style="left:${pct(t)};${bar ? `width:${pct(d)};` : ''}top:${4 + row * 30}px" title="${esc(tlLabel(a, cls))} — ${a.anchor === 'end' ? fmtMin(Number(a.offset) || 0) + ' before end' : fmtMin(Number(a.offset) || 0) + ' after start'}">
          <span>${esc(tlLabel(a, cls))}</span>${canGrow ? `<i class="tl-h" data-tl-handle="${a.id}" title="Drag to change how long it lasts"></i>` : ''}</div>`;
      }).join('');
    }
    return `<div class="tl-lane" data-tl-lane="${L.key}" style="height:${8 + rowsN * 30}px"><div class="tl-lane-label">${L.label}</div><div class="tl-track" data-tl-track="${L.key}">${body}</div></div>`;
  }).join('');

  const allOff = cls.automations.length > 0 && cls.automations.every(a => a.enabled === false);
  return `<div class="card"><div class="card-head"><h2>Automations timeline</h2><span class="grow"></span>${allOff ? `<button class="btn small primary" data-action="tl-enable-all" data-ci="${ci}">All off — Turn all on</button>` : ''}<span class="small muted">${fmtMin(D)} period${per.start ? ' · starts ' + fmtHM(per.start) : ''}</span></div>
    <p class="desc">Drag an event to move it. Drag its right edge to make it longer or shorter. Drag a chip onto the timeline, or double-click a lane, to add one. Click an event to edit it, and press Delete to remove it.</p>
    <div class="tl-palette">${TL_PALETTE.map(([t, l]) => `<span class="tl-chip k-${t}" data-tl-new="${t}">${l}</span>`).join('')}</div>
    <div class="tl" data-tl-class="${ci}" data-tl-d="${D}" style="--tickw:${(step / D * 100).toFixed(4)}%">
      <div class="tl-ruler"><div class="tl-lane-label"></div><div class="tl-track">${ruler}</div></div>
      ${lanes}
    </div>
    ${tlDetails(cls, ci, D)}
  </div>`;
}

function tlDetails(cls, ci, D) {
  if (TL_SEL && TL_SEL.startsWith('ag:')) {
    const k = +TL_SEL.slice(3), st = cls.agenda[k]; if (!st) return '';
    return `<div class="tl-details"><b>Agenda step ${k + 1}</b>
      <label class="fld wide"><span>Step</span><input data-rerender-blur data-bind="classes.${ci}.agenda.${k}.text" value="${esc(st.text)}"></label>
      <label class="fld"><span>Minutes</span><input type="number" min="0" data-type="num" data-rerender-blur data-bind="classes.${ci}.agenda.${k}.min" value="${st.min || ''}" style="width:80px"></label>
      <button class="btn small danger" data-action="agenda-del" data-k="${k}">Remove step</button></div>`;
  }
  const k = cls.automations.findIndex(a => a.id === TL_SEL);
  if (k < 0) return `<div class="tl-details muted small">Select an event to edit its details.</div>`;
  const a = cls.automations[k], path = `classes.${ci}.automations.${k}`;
  const fields = actionFields(a, path, cls).replace(/data-bind=/g, 'data-rerender-blur data-bind=');
  const grow = ['musicStart', 'signal'].includes(a.action)
    ? `<label class="fld"><span>Lasts (min, 0 = until stopped)</span><input type="number" min="0" step="0.5" data-type="num" data-rerender-blur data-bind="${path}.minutes" value="${a.minutes || 0}" style="width:90px"></label>` : '';
  return `<div class="tl-details">
    <label class="chk"><input type="checkbox" data-rerender data-bind="${path}.enabled" ${a.enabled !== false ? 'checked' : ''}> On</label>
    <label class="fld"><span>Do this</span><select data-rerender data-bind="${path}.action">${Object.entries(ACTION_TYPES).map(([v, l]) => `<option value="${v}" ${a.action === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="fld"><span>When</span><span class="row" style="gap:4px"><input type="number" min="0" step="0.25" data-type="num" data-rerender-blur data-bind="${path}.offset" value="${a.offset ?? 0}" style="width:70px"> min
      <select data-rerender data-bind="${path}.anchor"><option value="start" ${a.anchor !== 'end' ? 'selected' : ''}>after start</option><option value="end" ${a.anchor === 'end' ? 'selected' : ''}>before end</option></select></span></label>
    ${fields}${grow}
    <span class="grow"></span>
    <button class="btn small" data-action="tl-dup">Duplicate</button><button class="btn small danger" data-action="tl-del">Delete</button>
  </div>`;
}

function tlNewEvent(type, t, cls, D) {
  const a = { id: uid(), enabled: true, action: type, anchor: t > D / 2 ? 'end' : 'start', offset: 0 };
  ({
    message: () => Object.assign(a, { text: 'New message', seconds: 8 }),
    timer: () => Object.assign(a, { label: 'Timer', minutes: 3, sound: 'bell', endMessage: '' }),
    sound: () => Object.assign(a, { sound: 'chime' }),
    musicStart: () => Object.assign(a, { fileId: audioFiles()[0]?.[0] || '', volume: 70, loop: true, minutes: 0 }),
    resource: () => Object.assign(a, { resourceId: cls.resources[0]?.id || '' }),
    agenda: () => Object.assign(a, { step: 0 }),
    signal: () => Object.assign(a, { text: 'Silent', color: '#e63946', minutes: 0 }),
  }[type] || (() => { }))();
  tlSetStart(a, t, D);
  cls.automations.push(a); TL_SEL = a.id; save(); tlRerender();
}

// ---------- pointer handling
function tlCtx(el) {
  const tl = el.closest('.tl'); if (!tl) return null;
  const cls = S.classes[+tl.dataset.tlClass], D = +tl.dataset.tlD;
  const track = tl.querySelector('.tl-lane .tl-track').getBoundingClientRect();
  return { tl, cls, D, x0: track.left, ppm: track.width / D };
}
document.addEventListener('pointerdown', e => {
  if ((VIEW !== 'edit' && !P.autoDrawer) || e.button !== 0) return;
  const chip = e.target.closest('[data-tl-new]');
  if (chip) {
    e.preventDefault();
    const ghost = chip.cloneNode(true); ghost.classList.add('tl-ghost'); document.body.appendChild(ghost);
    TL = { mode: 'new', type: chip.dataset.tlNew, ghost, ctx: tlCtx($('.tl')) };
    ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px';
    return;
  }
  const h = e.target.closest('[data-tl-handle]'), ev = e.target.closest('[data-tl-id], [data-tl-ag]');
  if (!h && !ev) return;
  const ctx = tlCtx(e.target); if (!ctx) return;
  e.preventDefault();
  const el = (h || ev).closest('.tl-ev');
  if (h) {
    const id = h.dataset.tlHandle;
    if (id.startsWith('ag:')) {
      const b = tlAgendaBlocks(ctx.cls, ctx.D)[+id.slice(3)];
      TL = { mode: 'ag', k: b.k, len0: b.len, sx: e.clientX, el, ctx };
    } else {
      const a = ctx.cls.automations.find(x => x.id === id);
      TL = { mode: 'grow', a, d0: tlDur(a), t0: tlStart(a, ctx.D), sx: e.clientX, el, ctx };
    }
  } else if (ev.dataset.tlAg != null) {
    TL_SEL = 'ag:' + ev.dataset.tlAg; TL = { mode: 'click', el, ctx };
  } else {
    const a = ctx.cls.automations.find(x => x.id === ev.dataset.tlId);
    TL = { mode: 'move', a, t0: tlStart(a, ctx.D), sx: e.clientX, moved: false, el, ctx };
  }
  el.classList.add('dragging');
});
document.addEventListener('pointermove', e => {
  if (!TL) return;
  const { ctx } = TL;
  if (TL.mode === 'new') {
    TL.ghost.style.left = e.clientX + 'px'; TL.ghost.style.top = e.clientY + 'px';
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.tl');
    TL.ghost.classList.toggle('ok', !!over);
    return;
  }
  const dm = (e.clientX - (TL.sx ?? e.clientX)) / ctx.ppm;
  const pct = m => (m / ctx.D * 100) + '%';
  if (TL.mode === 'move') {
    if (Math.abs(e.clientX - TL.sx) > 3) TL.moved = true;
    const t = clamp(tlSnap(TL.t0 + dm), 0, ctx.D - Math.min(tlDur(TL.a), ctx.D));
    TL.t = t; TL.el.style.left = pct(t);
    TL.el.dataset.tip = fmtMin(t);
  } else if (TL.mode === 'grow') {
    const d = clamp(tlSnap(TL.d0 + dm), TL.a.action === 'timer' ? TL_SNAP : 0, ctx.D - TL.t0);
    TL.d = d; TL.el.classList.toggle('bar', d > 0); TL.el.style.width = d > 0 ? pct(d) : '';
    TL.el.dataset.tip = d > 0 ? fmtMin(d) : 'until stopped';
  } else if (TL.mode === 'ag') {
    const len = Math.max(1, Math.round(TL.len0 + dm));
    TL.len = len; TL.el.style.width = pct(len); TL.el.dataset.tip = len + ' min';
  }
});
document.addEventListener('pointerup', e => {
  if (!TL) return;
  const d = TL; TL = null;
  d.el?.classList.remove('dragging');
  if (d.mode === 'new') {
    d.ghost.remove();
    const tl = document.elementFromPoint(e.clientX, e.clientY)?.closest('.tl');
    if (tl && d.ctx) { const t = (e.clientX - d.ctx.x0) / d.ctx.ppm; tlNewEvent(d.type, clamp(t, 0, d.ctx.D), d.ctx.cls, d.ctx.D); }
    return;
  }
  if (d.mode === 'move') {
    TL_SEL = d.a.id;
    if (d.moved && d.t != null) tlSetStart(d.a, d.t, d.ctx.D);
  } else if (d.mode === 'grow' && d.d != null) {
    d.a.minutes = +d.d.toFixed(2); TL_SEL = d.a.id;
  } else if (d.mode === 'ag' && d.len != null) {
    d.ctx.cls.agenda[d.k].min = d.len; TL_SEL = 'ag:' + d.k;
  }
  save(); tlRerender();
});
document.addEventListener('dblclick', e => {
  if (VIEW !== 'edit' && !P.autoDrawer) return;
  const track = e.target.closest('[data-tl-track]'); if (!track || e.target.closest('.tl-ev')) return;
  const L = TL_LANES.find(l => l.key === track.dataset.tlTrack); if (!L?.def) return;
  const ctx = tlCtx(track); if (!ctx) return;
  tlNewEvent(L.def, (e.clientX - ctx.x0) / ctx.ppm, ctx.cls, ctx.D);
});
document.addEventListener('keydown', e => {
  if ((VIEW !== 'edit' || TAB !== 'classes') && !P.autoDrawer) return; if (!TL_SEL || TL_SEL.startsWith('ag:')) return;
  if (e.target.closest('input, textarea, select')) return;
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); A['tl-del'](); }
});

// ---------- notes & print
let NOTE_CLASS = null, NOTE_DATE = dateKey(new Date());
function notesTab() {
  if (!NOTE_CLASS || !S.classes.find(c => c.id === NOTE_CLASS)) NOTE_CLASS = S.classes[0]?.id;
  const cls = S.classes.find(c => c.id === NOTE_CLASS);
  if (!cls) return '<div class="card"><div class="empty">Add a class first.</div></div>';
  const i = S.classes.indexOf(cls);
  const dates = Object.keys(cls.notes).filter(k => cls.notes[k]?.trim()).sort().reverse();
  return `<div class="card"><h2>Class notes</h2><p class="desc">Lesson notes for each class and day. Print them, save as PDF, or make a sub plan.</p>
    <div class="row"><select data-action-change="note-class">${S.classes.map(c => `<option value="${c.id}" ${c.id === NOTE_CLASS ? 'selected' : ''}>${esc(c.name)}${c.subtitle ? ' · ' + esc(c.subtitle) : ''}</option>`).join('')}</select>
      <button class="btn small" data-action="note-shift" data-d="-1">‹</button><input type="date" value="${NOTE_DATE}" data-action-change="note-date"><button class="btn small" data-action="note-shift" data-d="1">›</button>
      <button class="btn small" data-action="note-today">Today</button><span class="grow"></span>
      <button class="btn small" data-action="print-note">${IC('ico:print')} Print this note</button></div>
    <div style="margin-top:6px" class="small muted">${longDate(parseKey(NOTE_DATE))}${templateFor(parseKey(NOTE_DATE)) ? ' · ' + esc(templateFor(parseKey(NOTE_DATE)).name) : ' · no school'}</div>
    <textarea class="notes-area" style="margin-top:8px" data-bind="classes.${i}.notes.${NOTE_DATE}" placeholder="Objectives, materials, what you covered, reminders for next time…">${esc(cls.notes[NOTE_DATE] || '')}</textarea>
    <label class="fld" style="margin-top:10px"><span>Notes on screen this day (students see these on the Present screen, under Today)</span><textarea rows="3" data-bind="classes.${i}.screenNotes.${NOTE_DATE}" placeholder="Bring your folder, concert dress, …">${esc((cls.screenNotes || {})[NOTE_DATE] || '')}</textarea></label>
    ${dates.length ? `<div style="margin-top:10px"><div class="small muted" style="margin-bottom:6px">Days with notes</div><div class="note-dates">${dates.slice(0, 40).map(d => `<button class="btn small ${d === NOTE_DATE ? 'primary' : ''}" data-action="note-go" data-d="${d}">${d}</button>`).join('')}</div></div>` : ''}
  </div>
  <div class="card"><h2>Print & export</h2>
    <div class="row" style="margin-bottom:12px"><span class="small">Notes for <b>${esc(cls.name)}</b> from</span><input type="date" id="pr-from" value="${dates[dates.length - 1] || NOTE_DATE}"><span class="small">to</span><input type="date" id="pr-to" value="${dates[0] || NOTE_DATE}"><button class="btn" data-action="print-range">${IC('ico:print')} Print notes</button></div>
    <div class="row"><span class="small">Sub plan for</span><input type="date" id="sub-date" value="${NOTE_DATE}"><button class="btn primary" data-action="print-sub">${IC('ico:print')} Print sub plan</button>
      <span class="small muted">Includes the bell schedule, every class's agenda, warm-up, notes and roster.</span></div>
    <label class="fld" style="margin-top:12px"><span>Standing info for subs (procedures, helpful students, where things are)</span><textarea rows="4" data-bind="settings.subInfo">${esc(S.settings.subInfo)}</textarea></label>
    <p class="small muted" style="margin-bottom:0">Tip: in the print window, choose “Save as PDF” to share it.</p>
  </div>`;
}
function printHTML(title, html) {
  $('#print-area').innerHTML = `<h1>${esc(title)}</h1>${html}`;
  if (!native('print')) window.print();
}
function noteBlock(cls, k) {
  return `<h2>${esc(cls.name)}${cls.subtitle ? ' · ' + esc(cls.subtitle) : ''} — ${longDate(parseKey(k))}</h2><div class="blk">${esc(cls.notes[k] || '(no notes)')}</div>`;
}
function printSub(k) {
  const d = parseKey(k), periods = periodsFor(d);
  let h = `<div class="meta">${longDate(d)}, ${d.getFullYear()} · ${esc(templateFor(d)?.name || 'No bell schedule')}</div>`;
  if (S.settings.subInfo) h += `<h2>Important info</h2><div class="blk">${esc(S.settings.subInfo)}</div>`;
  const evs = eventsOn(d); if (evs.length) h += `<h2>Today</h2><ul>${evs.map(e => `<li>${esc(eventLabel(e))}${e.time ? ' — ' + fmtHM(e.time) : ''}</li>`).join('')}</ul>`;
  h += `<h2>Schedule</h2><ul>${periods.map(p => `<li>${fmtHM(p.start)}–${fmtHM(p.end)}: ${esc(p.cls?.name || '?')}${p.cls?.subtitle ? ' (' + esc(p.cls.subtitle) + ')' : ''}</li>`).join('') || '<li>No classes</li>'}</ul>`;
  for (const p of periods) {
    const c = p.cls; if (!c) continue;
    h += `<h2>${fmtHM(p.start)} · ${esc(c.name)}${c.subtitle ? ' — ' + esc(c.subtitle) : ''}</h2>`;
    if (c.warmup) h += `<div class="blk"><b>Warm-up:</b> ${esc(c.warmup)}</div>`;
    if (c.agenda.length) h += `<div class="blk"><b>Agenda:</b><ol>${c.agenda.map(a => `<li>${esc(a.text)}${a.min ? ` (${a.min} min)` : ''}</li>`).join('')}</ol></div>`;
    h += `<div class="blk"><b>Plan / notes:</b>\n${esc(c.notes[k] || '(none)')}</div>`;
    if (c.roster.length) h += `<div class="blk"><b>Roster (${c.roster.length}):</b> ${c.roster.map(esc).join(', ')}</div>`;
  }
  printHTML('Substitute Plan', h);
}

// ---------- events
function eventsTab() {
  const todayK = dateKey(new Date());
  const all = [...S.events].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const isPast = e => !evRepeat(e) && e.date && e.date < todayK;
  const counts = {
    all: all.length,
    upcoming: all.filter(e => !isPast(e)).length,
    past: all.filter(isPast).length,
    birthday: all.filter(e => e.kind === 'birthday').length,
  };
  const list = EV_FILTER === 'upcoming' ? all.filter(e => !isPast(e))
    : EV_FILTER === 'past' ? all.filter(isPast)
    : EV_FILTER === 'birthday' ? all.filter(e => e.kind === 'birthday')
    : all;
  const filters = [['all', 'All'], ['upcoming', 'Upcoming'], ['past', 'Past'], ['birthday', 'Birthdays']];
  return `<div class="card"><div class="card-head"><h2>Events &amp; birthdays</h2><span class="grow"></span>
      <button class="btn small ic-btn" data-action="ev-add" data-kind="birthday">${IC('ico:plus')} Birthday</button><button class="btn small ic-btn" data-action="ev-add" data-kind="announcement">${IC('ico:plus')} Announcement</button><button class="btn small ic-btn" data-action="ev-add" data-kind="event">${IC('ico:plus')} Event</button>
      <button class="btn small" data-action="ev-ics">Import calendar (.ics)…</button></div>
    <p class="desc">Today's events show on the Present screen — for all classes, or only the classes you tick under "Show in". Add a time to pop it up full-screen at that moment (birthdays get confetti). Tip: in Google Calendar, use Settings → Import &amp; export → Export to get an .ics file.</p>
    ${all.length ? `<div class="setup-filter-bar">${filters.map(([k, l]) => `<button type="button" class="setup-pill ${EV_FILTER === k ? 'on' : ''}" data-action="ev-filter" data-f="${k}">${l} <span class="setup-pill-n">${counts[k]}</span></button>`).join('')}</div>` : ''}
    ${list.length ? `<div class="tbl-wrap"><table class="tbl"><tr><th style="width:130px">Type</th><th style="width:150px">Date</th><th>Title / name</th><th style="width:120px">Pop-up time</th><th style="width:170px">Repeats</th><th style="width:170px">Show in</th><th style="width:30px"></th></tr>
    ${list.map(e => { const k = S.events.indexOf(e); return `<tr><td><select data-bind="events.${k}.kind"><option value="birthday" ${e.kind === 'birthday' ? 'selected' : ''}>Birthday</option><option value="announcement" ${e.kind === 'announcement' ? 'selected' : ''}>Announcement</option><option value="event" ${e.kind === 'event' ? 'selected' : ''}>Event</option></select></td>
      <td><input type="date" data-bind="events.${k}.date" value="${e.date || ''}"></td><td><input data-ev-id="${e.id}" data-bind="events.${k}.title" value="${esc(e.title)}"></td>
      <td><input type="time" data-bind="events.${k}.time" value="${e.time || ''}"></td><td>${repeatSel(e, `data-ev-repeat="${e.id}"`)}${evRepeat(e) && evRepeat(e) !== 'yearly' ? `<div class="small muted" style="margin-top:3px">until <input type="date" data-bind="events.${k}.until" value="${e.until || ''}" title="Last day (empty = forever)"></div>` : ''}</td>
      <td><details class="ev-cls"><summary>${esc(evWhere(e))}</summary><label><input type="checkbox" data-ev-all="${e.id}" ${!e.classes?.length ? 'checked' : ''}> All classes</label>
        ${S.classes.map(c => `<label><input type="checkbox" data-ev-cls="${e.id}" data-c="${c.id}" ${e.classes?.includes(c.id) ? 'checked' : ''}> ${esc(c.name)}</label>`).join('')}</details></td>
      <td><button class="iconbtn" data-action="ev-del" data-k="${k}">${IC('ico:close')}</button></td></tr>`; }).join('')}</table></div>` : `<div class="empty">${all.length ? 'No matching events in this filter.' : 'No events yet.'}</div>`}
    ${S.events.length > 1 ? '<button class="btn small danger" style="margin-top:10px" data-action="ev-clear-past">Remove past one-time events</button>' : ''}
  </div>`;
}
function parseICS(text) {
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const out = []; let ev = null;
  for (const l of lines) {
    if (l === 'BEGIN:VEVENT') ev = {};
    else if (l === 'END:VEVENT') { if (ev && ev.date && ev.title) out.push(ev); ev = null; }
    else if (ev) {
      const i = l.indexOf(':'); if (i < 0) continue;
      const key = l.slice(0, i).split(';')[0], val = l.slice(i + 1);
      if (key === 'SUMMARY') ev.title = val.replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\n/gi, ' ');
      if (key === 'DTSTART') {
        const m = val.match(/(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/); if (!m) continue;
        if (m[4] && val.endsWith('Z')) { const d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5])); ev.date = dateKey(d); ev.time = `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
        else { ev.date = `${m[1]}-${m[2]}-${m[3]}`; if (m[4]) ev.time = `${m[4]}:${m[5]}`; }
      }
    }
  }
  return out;
}

// ---------- library
function libKind(f) {
  const m = (f.mime || '').toLowerCase(), n = (f.name || '').toLowerCase();
  if (m.startsWith('audio/')) return { k: 'audio', label: 'Audio', ico: 'ico:audio' };
  if (m === 'application/pdf' || n.endsWith('.pdf')) return { k: 'pdf', label: 'PDF', ico: 'ico:file' };
  if (/\.(mxl|musicxml|xml|mscz|mscx)$/.test(n) || m.includes('musicxml') || m.includes('musescore')) return { k: 'scores', label: 'Score', ico: 'ico:score' };
  if (m.startsWith('image/')) return { k: 'images', label: 'Image', ico: 'ico:image' };
  if (m.startsWith('video/')) return { k: 'video', label: 'Video', ico: 'ico:video' };
  return { k: 'other', label: 'File', ico: 'ico:attach' };
}
function libraryTab() {
  const cls = S.classes.find(c => c.id === SEL_CLASS) || S.classes[0];
  const all = Object.entries(S.files).filter(([, f]) => f && !f.hiddenScore).sort((a, b) => (b[1].added || 0) - (a[1].added || 0));
  const totalMB = (all.reduce((s, [, f]) => s + (f.size || 0), 0) / 1048576).toFixed(1);
  const q = LIB_SEARCH.trim().toLowerCase();
  const files = all.filter(([, f]) => {
    const info = libKind(f);
    if (LIB_FILTER !== 'all' && info.k !== LIB_FILTER) return false;
    if (q && !(f.name || '').toLowerCase().includes(q)) return false;
    return true;
  });
  const usedBy = id => S.classes.filter(c => c.resources.some(r => r.fileId === id || r.score?.fileId === id) || c.theme.image === 'file:' + id || c.automations.some(a => a.fileId === id || a.sound === 'file:' + id)).map(c => c.name).concat((S.savedLooks || []).filter(l => l.theme.image === 'file:' + id).map(l => 'Look: ' + l.name));
  const filters = [['all', 'All'], ['audio', 'Audio'], ['pdf', 'PDF'], ['scores', 'Scores'], ['images', 'Images'], ['video', 'Video']];
  return `<div class="sc-lib-back"><button class="btn small" data-action="tab" data-tab="classes">← Back${cls ? ' to ' + esc(cls.name) : ''}</button></div>
    <div class="card"><div class="card-head"><h2>Library</h2>${all.length ? `<span class="setup-badge">${all.length} ${all.length === 1 ? 'file' : 'files'} · ${totalMB} MB</span>` : ''}<span class="grow"></span><button class="btn small primary" data-action="lib-add">+ Add files…</button></div>
    <p class="desc">Music for transitions, sound effects, scores, PDFs and pictures, stored on this ${DEVICE}. Pick “Add as a tab” to put a file on ${cls ? esc(cls.name) : 'your class'}, or use audio files in Automatic actions.</p>
    ${all.length ? `<div class="setup-lib-tools">
      <input class="setup-search" data-lib-search placeholder="Search files by name…" value="${esc(LIB_SEARCH)}">
      <div class="setup-filter-bar">${filters.map(([k, l]) => `<button type="button" class="setup-pill ${LIB_FILTER === k ? 'on' : ''}" data-action="lib-filter" data-f="${k}">${l}</button>`).join('')}</div>
    </div>` : ''}
    ${files.length ? `<table class="tbl" id="setup-lib-tbl"><tr><th></th><th>Name</th><th>Type</th><th>Size</th><th>Used by</th><th></th></tr>${files.map(([id, f]) => {
      const info = libKind(f);
      return `<tr data-lib-name="${esc((f.name || '').toLowerCase())}"><td style="width:30px">${IC(info.ico)}</td>
      <td>${esc(f.name)}</td><td><span class="setup-type-badge kind-${info.k}">${info.label}</span></td><td class="muted">${(f.size / 1048576).toFixed(1)} MB</td><td class="muted small">${esc(usedBy(id).join(', ') || '—')}</td>
      <td class="sc-lib-acts">${cls ? `<button class="btn small" data-action="lib-use" data-id="${id}">Add as a tab</button>` : ''}${info.k === 'audio' ? `<button class="iconbtn" data-action="test-sound" data-s="file:${id}">${IC('ico:play')}</button><button class="iconbtn" data-action="music-stop-ed">${IC('ico:stop')}</button>` : ''}<button class="iconbtn" data-action="lib-del" data-id="${id}">${IC('ico:trash')}</button></td></tr>`;
    }).join('')}</table>` : `<div class="empty">${all.length ? 'No matching files found.' : 'Nothing here yet.'}</div>`}
  </div>`;
}

// ---------- Help & Tutorials feature guide (Settings + live interactive spotlight walkthroughs)
function tourEnsureTempWin(id, spec, sz = { x: 0.22, y: 0.08, w: 0.58, h: 0.78 }) {
  const list = winList();
  let w = list.find(x => x.id === id);
  if (!w) {
    w = { id, z: topZ(list) + 1, ...sz, ...spec, __tourTemp: true };
    list.push(w);
    WIN.sig = '';
    renderWins(context(now()), true);
  }
  return w;
}
function tourRemoveTempWins() {
  let changed = false;
  for (const k of Object.keys(S.windows || {})) {
    const before = S.windows[k].length;
    S.windows[k] = S.windows[k].filter(w => !w.__tourTemp);
    if (S.windows[k].length !== before) changed = true;
  }
  if (changed) { WIN.sig = ''; renderWins(context(now()), true); }
}
let tourDemoLoad = null;
function tourFindOrOpenScore() {
  const cls = currentClass(), ctx = context(now());
  const scoreRes = cls?.resources?.find(r => r.score && r.score.fileId);
  if (scoreRes) {
    P.stageSel[ctx.key] = scoreRes.id; P.stageKey = ''; tick();
    return;
  }
  const scoreFile = Object.entries(S.files || {}).find(([id, f]) => f && !f.hiddenScore && typeof spIsScoreName === 'function' && spIsScoreName(f.name || ''));
  if (scoreFile) {
    const [fid, f] = scoreFile;
    const saved = S.scoreSettings?.[fid];
    tourEnsureTempWin('__tour_score', { kind: 'score', score: saved ? JSON.parse(JSON.stringify(saved)) : { fileId: fid, name: f.name } });
    return;
  }
  const w = tourEnsureTempWin('__tour_score', { kind: 'score', score: { name: 'Score Practice' } });
  if (!tourDemoLoad) {
    tourDemoLoad = (async () => {
      try {
        // Kept out of the teacher's Library (hiddenScore) and stored only once, however often the tour runs.
        const name = 'Ode to Joy (Sample).musicxml';
        let id = Object.keys(S.files || {}).find(k => S.files[k]?.hiddenScore && S.files[k].name === name && S.files[k].tourSample);
        if (!id) {
          const r = await fetch('demo/ode-to-joy.musicxml');
          if (!r.ok) return;
          id = await storeFile(new File([await r.text()], name, { type: 'application/xml' }));
          Object.assign(S.files[id], { hiddenScore: true, tourSample: true }); save();
        }
        w.score = { fileId: id, name };
        WIN.sig = ''; tick();
      } catch { }
    })();
  }
}
function tourClosePopovers() {
  if (P.winMenu) { P.winMenu = false; P.appPick = null; renderWinMenu(); }
  if (P.tools.timer) { delete P.tools.timer; renderTools(); }
  if (P.dockMore) { P.dockMore = false; renderDock(); }
  if (P.lookOpen) { P.lookOpen = false; renderLook(); }
  if (P.sideCfgOpen) { P.sideCfgOpen = false; renderSideCfg(); }
  document.querySelectorAll('.sp-grmenu').forEach(el => el.remove());
  $('#bug-modal[data-tour-demo="1"]')?.remove();
}
const FEATURE_GUIDES = [
  {
    id: 'score',
    cat: 'Music',
    icon: 'ico:score',
    title: 'Score Practice, Voice Mixer & Vocal Recording',
    get summary() { return `Open ${HAS_SERVER ? 'MusicXML or MuseScore' : 'MusicXML (.mxl)'} files, loop measures, play starting pitches for each part, record sung tracks, and grade parts note by note.`; },
    tips: [
      'Click a measure to start there, or drag across measures to set a loop.',
      'Click the bell icon next to any part for its starting pitch, or use Low → high and Chord.',
      'Click Record vocals to record a part either silently (no headphones) or with selected parts in headphones.',
    ],
    steps: [
      {
        setup: () => { tourClosePopovers(); tourFindOrOpenScore(); },
        delay: 140,
        sel: '.sp-top', fallback: '.score-host',
        title: 'Score Practice Bar',
        body: 'Pick a score, press Play, change tempo, or click a measure (or drag across measures) to set a start point or loop. Voices and Grade open from this bar too.',
      },
      {
        setup: () => {
          tourClosePopovers(); tourFindOrOpenScore();
          const voicesBtn = $('[data-sp="voices"]');
          if (voicesBtn && $('.sp-voices')?.hidden) voicesBtn.click();
        },
        delay: 120,
        sel: '.sp-voices:not([hidden])', fallback: '.sp-top',
        title: 'Voice Parts & Starting Pitches',
        body: 'Each part has a starting-pitch bell, volume slider, Focus, Solo, and a Sung/MIDI switch once recorded. Use All, Low → high, or Chord at the top to give pitches.',
      },
      {
        setup: () => {
          tourClosePopovers(); tourFindOrOpenScore();
          const voicesBtn = $('[data-sp="voices"]');
          if (voicesBtn && $('.sp-voices')?.hidden) voicesBtn.click();
          setTimeout(() => { const rb = $('[data-sp="rec-menu"]'); if (rb && !$('.sp-recmenu')) rb.click(); }, 60);
        },
        delay: 170,
        sel: '.sp-recmenu', fallback: '[data-sp="rec-menu"]',
        title: 'Record Vocals',
        body: 'Pick the part to record. Choose Silent Recording to mute playback after the count-in, or Headphones Recording and check whichever parts (including the part you are recording) and Click track you want to hear.',
      },
      {
        setup: () => {
          tourClosePopovers(); tourFindOrOpenScore();
          const gb = $('[data-sp="grade-menu"]');
          if (gb && !$('.sp-grmenu')) gb.click();
        },
        delay: 130,
        sel: '.sp-grmenu', fallback: '[data-sp="grade"]',
        title: 'Grading a Part',
        body: 'Choose which part to grade and your octave shift, then pick Microphone (Pitch & Rhythm), Microphone (Rhythm only), or Space bar (Tap rhythm). Results appear on the notes.',
      },
    ],
  },
  {
    id: 'sight',
    cat: 'Music',
    icon: 'ico:sight',
    title: 'Sight Reading & Grading',
    summary: 'Generate rhythm or solfege examples and grade them with the microphone or space bar.',
    tips: [
      'Click New to generate another example, or open Settings to change keys, rhythms, and range.',
      'After grading, click Listen back to hear your recording lined up with the example.',
    ],
    steps: [
      {
        setup: () => {
          tourClosePopovers();
          const cls = currentClass(), ctx = context(now());
          const sr = cls?.resources?.find(r => r.sight);
          if (sr) { P.stageSel[ctx.key] = sr.id; P.stageKey = ''; tick(); }
          else tourEnsureTempWin('__tour_sr', { kind: 'sight', sr: srDefaults() });
        },
        delay: 140,
        sel: '.sr-top', fallback: '.sr-host',
        title: 'Sight Reading Controls',
        body: 'Switch between Rhythm and Solfege, adjust the tempo, click New for a fresh example, or press Play to hear it.',
      },
      {
        setup: () => {
          tourClosePopovers();
          if (!$('.sr-host')) tourEnsureTempWin('__tour_sr', { kind: 'sight', sr: srDefaults() });
        },
        delay: 90,
        sel: '[data-sr="grade"]', fallback: '.sr-host',
        title: 'Grade & Listen Back',
        body: 'Click Grade ▾ and pick Microphone to sing it (rhythm and pitch) or Tap rhythm to tap along with the space bar or screen. When finished, use Listen back to review your take. Grading works on 1-line examples.',
      },
    ],
  },
  {
    id: 'extapps',
    cat: 'Workspace',
    nativeOnly: true, // other apps' windows only exist in the Mac app
    icon: 'ico:app',
    title: 'External Apps & Floating Agenda Bar',
    summary: 'Switch to another app on your computer while Rehearsal stays on top as a small agenda bar, or pin apps as workspace tabs.',
    tips: [
      'Open ＋ Open and click External Apps to see other open apps on your computer.',
      'Click Pin on an app to keep a tab for it in your main tab bar.',
      'Drag the edges of the floating agenda bar to resize it, and click Rehearsal when you want to come back.',
    ],
    steps: [
      {
        setup: () => {
          tourClosePopovers();
          P.winMenu = true;
          P.appPick = IS_NATIVE ? 'loading' : { windows: [] };
          renderWinMenu(); renderDock();
          if (IS_NATIVE) native('listAppWindows');
        },
        delay: 140,
        sel: '.win-menu', fallback: '[data-dock-id="window"]',
        title: 'Opening External Apps',
        body: 'Open ＋ Open and click External Apps to list other open apps. Click an app to switch to it with Rehearsal floating on top, or click Pin to add it to your tabs.',
      },
      {
        setup: () => { tourClosePopovers(); },
        delay: 80,
        sel: '.tab-ext-app', fallback: '#stage-tabs',
        title: 'Pinned App Tabs',
        body: 'Pinned apps show up in this tab bar alongside your class tabs. Click a pinned app tab anytime to switch straight to it.',
      },
    ],
  },
  {
    id: 'web',
    cat: 'Workspace',
    icon: 'ico:web',
    title: 'Web Pages, Google Slides & Drawing',
    summary: 'Open websites and Google files in class tabs, run Google Slides in slideshow mode, and draw on top of pages.',
    tips: [
      'Google Docs, Sheets, Drive, and Search open in full browser mode so signing in works normally.',
      'Click Draw on page in the URL bar when you want to write over a webpage.',
      'On Google Slides tabs, click Slideshow to present slides inside Rehearsal.',
    ],
    steps: [
      {
        setup: () => {
          tourClosePopovers();
          const cls = currentClass(), ctx = context(now());
          const wr = cls?.resources?.find(r => r.url);
          if (wr) { P.stageSel[ctx.key] = wr.id; P.stageKey = ''; tick(); }
          else tourEnsureTempWin('__tour_web', { kind: 'web', url: 'https://www.google.com', native: false });
        },
        delay: 120,
        sel: '#stage-webbar:not([hidden])', fallback: '.win[data-win="__tour_web"] .win-bar',
        title: 'Address Bar & Draw on Page',
        body: 'Type a web address or Google search here. Slides tabs include a Slideshow button, and Draw on page lets you write over a webpage.',
      },
      {
        setup: () => {
          tourClosePopovers();
          P.ink.on = true; P.ink.interact = false;
          updateInkUI(); renderDock();
        },
        delay: 90,
        sel: '.ink-bar', fallback: '[data-dock-id="annotate"]',
        title: 'Drawing Tools',
        body: 'Use Annotate in the toolbar to pick pen, highlighter, arrows, shapes, or eraser over anything on screen. Click the close button on this bar to stop drawing.',
      },
    ],
  },
  {
    id: 'timers',
    cat: 'Classroom',
    icon: 'ico:timer',
    title: 'Timers',
    summary: 'Start preset or custom timers, move and resize them on screen, or expand a timer to fill the workspace.',
    tips: [
      'Drag a running timer anywhere on screen, and drag the bottom-right corner to resize it.',
      'Click End under the timer name to stop and remove a timer.',
      'Click the maximize button in the top-right corner of a timer to fill the workspace while keeping the header and toolbar visible.',
    ],
    steps: [
      {
        setup: () => {
          tourClosePopovers();
          P.timers = P.timers.filter(t => !t.__tourTemp); renderTimers();
          P.tools.timer = { x: 48, y: 112 };
          renderTools(); placeTool('timer', false); renderDock();
        },
        delay: 100,
        sel: '.tool[data-toolwin="timer"]', fallback: '[data-dock-id="timer"]',
        title: 'Starting a Timer',
        body: 'Click Timer in the toolbar to start a preset (30 sec, 1, 2, 3, 5, 10, or 15 min), or set a custom length, name, and sound and press Start.',
      },
      {
        setup: () => {
          tourClosePopovers();
          let tm = P.timers.find(t => t.id === '__tour_tm');
          if (!tm) {
            tm = { id: '__tour_tm', label: 'Demo Timer', total: 180000, endAt: Date.now() + 180000, pausedLeft: 180000, sound: 'bell', muted: true, full: false, __tourTemp: true };
            P.timers.push(tm);
          }
          tm.full = false;
          renderTimers();
        },
        delay: 100,
        sel: '.p-timer[data-tid="__tour_tm"]', fallback: '#p-timers',
        title: 'Moving & Resizing a Timer',
        body: 'Drag a running timer anywhere on screen, or drag its bottom-right corner to resize it. Use End under the timer name to stop it, or maximize in the top-right corner.',
      },
      {
        setup: () => {
          tourClosePopovers();
          let tm = P.timers.find(t => t.id === '__tour_tm');
          if (!tm) {
            tm = { id: '__tour_tm', label: 'Demo Timer', total: 180000, endAt: Date.now() + 180000, pausedLeft: 180000, sound: 'bell', muted: true, full: true, __tourTemp: true };
            P.timers.push(tm);
          } else tm.full = true;
          renderTimers();
        },
        delay: 100,
        sel: '.p-timer[data-tid="__tour_tm"] .tm-bar', fallback: '.p-timer[data-tid="__tour_tm"]',
        title: 'Full Workspace Timer',
        body: 'Maximizing fills the workspace area below the header so your class title, toolbar, and clock stay visible. Click the top-right restore button to shrink it back, or End to finish.',
      },
    ],
  },
  {
    id: 'files',
    cat: 'Workspace',
    icon: 'ico:folder',
    title: 'Files Browser & Pinning Files',
    summary: 'Search and filter your audio, PDFs, scores, images, and videos. Open files inside Files, pin the Files browser as a tab, or pin individual files as their own tabs.',
    tips: [
      'Click any file to open it inside the Files browser, then use ← Files to go back.',
      'Click Pin on a file (or Pin as own tab while viewing it) to give that file its own tab in the current class.',
      'Click the trash icon on any file to delete it from your library.',
    ],
    steps: [
      {
        setup: () => {
          tourClosePopovers();
          tourEnsureTempWin('__tour_files', { kind: 'files' }, { x: 0.24, y: 0.08, w: 0.52, h: 0.78 });
        },
        delay: 120,
        sel: '.win[data-win="__tour_files"] .fb-top', fallback: '.win[data-win="__tour_files"]',
        title: 'Search & Filter Files',
        body: 'Type to search by file name, filter by Audio, PDF, Scores, Images, or Video, or click + Add files (or drag files in) to import new ones.',
      },
      {
        setup: () => {
          tourClosePopovers();
          tourEnsureTempWin('__tour_files', { kind: 'files' }, { x: 0.24, y: 0.08, w: 0.52, h: 0.78 });
        },
        delay: 90,
        sel: '.win[data-win="__tour_files"] .fb-list', fallback: '.win[data-win="__tour_files"]',
        title: 'Open, Pin, or Delete Files',
        body: 'Click a file to view or play it right inside Files. Use Pin to add a single file as its own class tab, or click the trash button to delete a file from your library.',
      },
      {
        setup: () => {
          tourClosePopovers();
          tourEnsureTempWin('__tour_files', { kind: 'files' }, { x: 0.24, y: 0.08, w: 0.52, h: 0.78 });
        },
        delay: 90,
        sel: '.win[data-win="__tour_files"] [data-action="win-pin"]', fallback: '.win[data-win="__tour_files"] .win-bar',
        title: 'Pin the Files Browser',
        body: 'Click the pin icon in the title bar (or Pin tab inside Files) to pin the Files browser itself as a tab in the current class.',
      },
    ],
  },
  {
    id: 'edit',
    cat: 'Classroom',
    icon: 'ico:edit',
    title: 'Edit Class & Agenda',
    summary: 'Edit the class name, agenda and announcements right on the Present screen, and drag agenda items to reorder them.',
    tips: [
      'Click Edit on the side panel’s Agenda card to edit directly on screen without opening App settings.',
      'Click ＋ on the Agenda card to add a step and type it right in the list.',
      'Double-click the class name, subtitle, an agenda step or the notes to change just that one (Enter saves, Esc cancels).',
      'Use ‹ › on the Agenda card (or the Left/Right arrow keys) to move through steps.',
    ],
    steps: [
      {
        setup: () => {
          tourClosePopovers();
          P.editMode = true; P.sideKey = ''; P.stageKey = '';
          renderDock(); tick();
        },
        delay: 120,
        sel: '#p-side', fallback: '#p-body',
        title: 'Editing the Agenda on Screen',
        body: 'With Edit on, click agenda items to change the text or minutes, add or remove items, or drag them into a new order.',
      },
      {
        setup: () => {
          tourClosePopovers();
          P.editMode = true; P.sideKey = ''; P.stageKey = '';
          renderDock(); tick();
        },
        delay: 80,
        sel: '#p-title', fallback: '.p-head',
        title: 'Editing the Class Header',
        body: 'You can also edit the class name, subtitle and this period\'s times right here. Click Done at the top of the side panel when you are finished. (The warm-up is changed on the Text tab: just click its text.)',
      },
    ],
  },
  {
    id: 'text',
    cat: 'Classroom',
    icon: 'ico:warmup',
    title: 'Text Tab, Agenda Tab & Side Panel Size',
    summary: 'Write the warm-up in a text box like Canva, show the agenda big on the main screen, and set how large the side panel text is.',
    tips: [
      'Click the text on the Text tab to type. Select words to change their size, color, highlight or style.',
      'Need more text boxes? ＋ Open → Text opens a new one in its own window each time. Pin one to keep it as a class tab.',
      'Press the pin on the Agenda card to show the agenda as its own big tab. Its ✕ puts it away again. If you remove the Text or Agenda tab, ＋ Open brings it back.',
      'Use A− and A+ at the bottom of the side panel to change its text size. Auto makes it grow as you drag the panel wider.',
    ],
    steps: [
      {
        setup: () => { tourClosePopovers(); const ctx = context(now()); if (ctx.cls) { P.stageSel[ctx.key] = 'warmup'; P.stageKey = ''; tick(); } },
        delay: 120,
        sel: '.warmup.board', fallback: '#stage-tabs',
        title: 'The Text Tab',
        body: 'Click the text and type, the way you would in a document. Select words to change their size, color, highlight or style with the bar that appears at the bottom while you type. It saves as you go.',
      },
      {
        setup: () => { tourClosePopovers(); },
        delay: 80,
        sel: '[data-action="agenda-big"]', fallback: '#p-side',
        title: 'Agenda as a Big Tab',
        body: 'The pin shows the agenda as its own tab on the main screen, with Back and Next buttons big enough for students to follow from across the room.',
      },
      {
        setup: () => { tourClosePopovers(); },
        delay: 80,
        sel: '.side-size', fallback: '#p-side',
        title: 'Side Panel Text Size',
        body: 'Make the agenda, notes and announcements bigger or smaller. Drag the edge of the side panel to make it wider or narrower; double-click that edge to hide it.',
      },
    ],
  },
  {
    id: 'board',
    cat: 'Classroom',
    icon: 'ico:board',
    title: 'Board, Points & Random Picker',
    summary: 'Draw on music paper, keep team points and pick students at random, each in a window you can move, resize or pin as a class tab.',
    tips: [
      'Board: pick staff, treble, bass, grand staff, grid or blank paper, then draw with pen, highlighter or eraser.',
      'Points: add teams and click + or − to score. Random: paste your roster once, then pick a name.',
      'Pin any of these windows to keep it as a tab for this class, drawings and scores included.',
    ],
    steps: [
      {
        setup: () => { tourClosePopovers(); tourEnsureTempWin('__tour_draw', { kind: 'draw' }, { x: 0.2, y: 0.1, w: 0.6, h: 0.72 }); },
        delay: 140,
        sel: '.win[data-win="__tour_draw"]', fallback: '[data-dock-id="board"]',
        title: 'The Board',
        body: 'Click Board in the toolbar for music paper you can draw on. Change the paper, pen color and size at the top, and use Undo or Clear to start over.',
      },
      {
        setup: () => { tourClosePopovers(); tourEnsureTempWin('__tour_draw', { kind: 'draw' }, { x: 0.2, y: 0.1, w: 0.6, h: 0.72 }); },
        delay: 90,
        sel: '.win[data-win="__tour_draw"] .win-bar', fallback: '.win[data-win="__tour_draw"]',
        title: 'Move, Resize & Pin',
        body: 'Drag the title bar to move the window, drag a corner to resize it, or use the pin to keep it as a tab for this class. Points and Random work the same way.',
      },
    ],
  },
  {
    id: 'classlook',
    cat: 'Classroom',
    icon: 'ico:look',
    title: 'Class Look, Automations & Copy / Paste',
    summary: 'Give each class its own colors and background picture, make things happen on their own during class, and copy tabs or agendas between classes.',
    tips: [
      'Click Edit on the side panel’s Agenda card, then use Look & background to pick colors, a theme and a picture.',
      'Automations runs steps on a timeline: switch tabs, move the agenda or show a signal at a set time in class.',
      'Copy / paste: tick tabs, agenda, Text tab or look, press Copy, switch class, press Paste.',
    ],
    steps: [
      {
        setup: () => { tourClosePopovers(); P.editMode = true; P.lookOpen = true; P.sideKey = P.stageKey = ''; renderDock(); tick(); renderLook(); },
        delay: 140,
        sel: '#look-panel', fallback: '#p-side',
        title: 'Look & Background',
        body: 'Pick a color theme or a background picture for this class. Dimming keeps text easy to read over a busy picture.',
      },
      {
        setup: () => { tourClosePopovers(); P.editMode = true; P.sideKey = P.stageKey = ''; renderDock(); tick(); },
        delay: 100,
        sel: '[data-action="auto-open"]', fallback: '#p-side',
        title: 'Automations & Copy / Paste',
        body: 'Automations opens this class\'s timeline. Copy / paste, next to it, moves tabs, agendas, warm-ups and looks from one class to another. Click Done at the top of the side panel when you are finished.',
      },
    ],
  },
  {
    id: 'games',
    cat: 'Music',
    get icon() { return typeof SHOW_SCAN_FIX !== 'undefined' && SHOW_SCAN_FIX ? 'ico:scan' : 'ico:sight'; },
    get title() { return typeof SHOW_SCAN_FIX !== 'undefined' && SHOW_SCAN_FIX ? 'Scan & Fix and Games' : 'Classroom Games'; },
    // Scan & fix is controlled by SHOW_SCAN_FIX; the Mac/Windows apps leave the two games to the web version.
    get summary() {
      const scanOn = typeof SHOW_SCAN_FIX !== 'undefined' && SHOW_SCAN_FIX;
      if (!scanOn) return 'Rhythm Rush and Solfege Rocket are reading games for students.';
      return 'Scan & fix turns a PDF or photo of sheet music into a score you can play.' + (IS_NATIVE ? ' The reading games Rhythm Rush and Solfege Rocket are in the web version.' : ' Rhythm Rush and Solfege Rocket are reading games for students.');
    },
    get tips() {
      const scanOn = typeof SHOW_SCAN_FIX !== 'undefined' && SHOW_SCAN_FIX;
      if (!scanOn) return ['Open ＋ Open and pick Rhythm Rush or Solfege Rocket. Each opens in its own window.'];
      return [
        IS_NATIVE ? 'Open ＋ Open and pick Scan & fix. For Rhythm Rush and Solfege Rocket, use the web version of Rehearsal.' : 'Open ＋ Open and pick Scan & fix, Rhythm Rush or Solfege Rocket.',
        'Scan & fix marks measures that look wrong, so you can check and fix them before saving the score.',
      ];
    },
    steps: [
      {
        setup: () => { tourClosePopovers(); P.winMenu = true; renderWinMenu(); renderDock(); },
        delay: 140,
        get sel() { return typeof SHOW_SCAN_FIX !== 'undefined' && SHOW_SCAN_FIX ? '[data-action="wm-scan"]' : '[data-action="wm-rush"]'; },
        fallback: '.win-menu',
        get title() { return typeof SHOW_SCAN_FIX !== 'undefined' && SHOW_SCAN_FIX ? 'Scan & Fix and Games' : 'Classroom Games'; },
        get body() {
          const scanOn = typeof SHOW_SCAN_FIX !== 'undefined' && SHOW_SCAN_FIX;
          if (!scanOn) return 'Rhythm Rush and Solfege Rocket are in the ＋ Open menu. Each opens in its own window.';
          return IS_NATIVE ? 'Scan & fix is in the ＋ Open menu and opens in its own window.' : 'Scan & fix, Rhythm Rush and Solfege Rocket are in the ＋ Open menu. Each opens in its own window.';
        },
      },
    ],
  },
  {
    id: 'homework',
    cat: 'Online Homework',
    icon: 'ico:users',
    title: 'Online Homework & Worksheets',
    summary: 'Give students sight-reading, score or theory worksheet homework they do at home, then see their grades in the Gradebook.',
    tips: [
      'Open App settings → Homework to create a class. Students join with its 6-character Class Code and their own student code.',
      '+ Assign Homework sends Sight Reading, Score Practice, Audio-Only or a Theory Worksheet to one or several classes.',
      '+ Build a worksheet makes a theory worksheet, or start from one of the ready-made starter worksheets.',
      'The Gradebook shows every student\'s work: listen back, change a grade, leave a comment, or download a spreadsheet.',
    ],
    steps: [],
  },
  {
    id: 'bug',
    cat: 'Support',
    icon: 'ico:warn',
    title: 'Reporting a Bug',
    summary: 'Press ⌘⇧B (or open ⋯ → Report a bug) to capture a screenshot and explain what went wrong.',
    tips: [
      'Uncheck "Include screenshot" if student names are visible on screen.',
      'You can also save the report as an HTML file with Save File… if you are offline.',
    ],
    steps: [
      {
        setup: () => {
          tourClosePopovers();
          window.__bugReportOpen({ screenshot: '', os: navigator.platform || 'Desktop', version: WEB_VERSION || '', logTail: '', tourDemo: true });
        },
        delay: 110,
        sel: '.bug-card', fallback: '#p-dock .dock-more',
        title: 'Report a Bug (⌘⇧B)',
        body: 'Open ⋯ → Report a bug or press ⌘⇧B (Ctrl+Shift+B) from any screen. Rehearsal takes a screenshot automatically, lets you write what happened, and attaches your app version and OS.',
      },
    ],
  },
];
function helpTutorialsCard() {
  const q = (P.helpSearch || '').trim().toLowerCase();
  const scanOn = typeof SHOW_SCAN_FIX !== 'undefined' && SHOW_SCAN_FIX;
  // Not released yet: the setup guides show only in the Rehearsal Test app (it sets HW_AUTO_SIGNIN) or with ?guides=1.
  const guidesOn = !!window.HW_AUTO_SIGNIN || QS.get('guides') === '1';
  const list = FEATURE_GUIDES.filter(g => !(g.nativeOnly && !IS_NATIVE) && !(g.webOnly && IS_NATIVE) && !(g.id === 'games' && IS_NATIVE && !scanOn)).filter(g => !q || (g.title + ' ' + g.summary + ' ' + g.cat + ' ' + g.tips.join(' ')).toLowerCase().includes(q));
  return `<div class="card help-card" id="settings-help">
    <div class="card-head">
      <h2>Tutorials</h2>
      <span class="grow"></span>
      <button class="btn small" data-action="whats-new">${IC('ico:book')} What's New</button>
      <button class="btn small primary" data-action="tour-replay">${IC('ico:play')} Full Tour</button>
      ${guidesOn && window.TOUR_SETUP ? `<button class="btn small" data-action="setup-guide" title="Set up your classes, bell times, look, tabs and plan, step by step">Classroom Setup Guide</button>` : ''}
      ${guidesOn && window.TOUR_HW ? `<button class="btn small" data-action="hw-guide" title="Set up a class for Online Homework, step by step">Homework Setup Guide</button>` : ''}
      <button class="btn small" data-action="bug-report">${IC('ico:warn')} Report a Bug</button>
    </div>
    <p class="desc">Pick a feature below for quick notes, or click <b>Show me</b> to open it on the Present screen and walk through the controls.</p>
    <input class="help-search" data-help-search placeholder="Search tutorials (timer, grading, files, vocals, slides)…" value="${esc(P.helpSearch || '')}">
    <div class="help-grid">
      ${list.length ? list.map(g => `<details class="help-item" ${q ? 'open' : ''}>
        <summary>
          <span class="help-ic">${IC(g.icon)}</span>
          <span class="help-meta"><b>${esc(g.title)}</b><small>${esc(g.summary)}</small></span>
          <span class="help-cat">${esc(g.cat)}</span>
        </summary>
        <div class="help-body">
          <ul>${g.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
          ${g.steps.length ? `<div class="help-acts">
            <button class="btn small primary" data-action="feature-tour" data-fid="${g.id}">Show me →</button>
          </div>` : ''}
        </div>
      </details>`).join('') : '<div class="empty">No matching tutorials found.</div>'}
    </div>
  </div>`;
}

// ---------- settings
function webCloudSyncHTML() {
  if (IS_NATIVE) return '';
  const st = window.HWSYNC?.state || 'signedout';
  const signedIn = st === 'ready';
  const hasUndo = !!window.HWSYNC?.hasPreRestore?.();
  return `<div class="card">
    <h2>Cloud sync &amp; account backup</h2>
    <p class="desc">Sign in with Google or an email code to automatically back up your classes, schedules and settings to your account across browsers. Library files (music, PDFs, pictures) stay on this device.</p>
    <div class="row">
      <span class="small">${signedIn ? '<b>Signed in</b> — backing up to your account.' : 'Not signed in yet — your classes are saved in this browser only.'}</span>
      <span class="grow"></span>
      ${hasUndo ? '<button class="btn small" data-action="web-sync-undo">Undo last restore</button>' : ''}
      ${signedIn ? '<button class="btn small" data-action="web-sync-now">Back up now</button>' : ''}
      <button class="btn small ${signedIn ? '' : 'primary'}" data-action="web-sync-menu">${signedIn ? 'Account…' : 'Sign in to back up'}</button>
    </div>
  </div>`;
}
function settingsTab() {
  const backupCopy = IS_NATIVE
    ? `Your classes and settings are saved on this ${DEVICE} automatically. Export a backup file to move them to another computer or the web version in any browser (Import backup there). Library files (music, PDFs, pictures) aren't in the backup file, so add them again on the other device.`
    : `Your classes and settings are saved in this browser automatically. Export a backup file to keep a copy or move them to another computer or browser (Import backup there). Library files (music, PDFs, pictures) aren't in the backup file, so add them again on the other device.`;
  const cards = {
  coffee: `${COFFEE_URL ? `<div class="card coffee"><h2>Support Rehearsal</h2><p class="desc">Rehearsal is free. If it saves you time in class, you can buy me a coffee. Thank you!</p>
    <button class="btn coffee-btn" data-action="open-external" data-url="${COFFEE_URL}">${IC('ico:coffee')} Buy me a coffee</button></div>` : ''}`,
  updates: updatesCard(),
  cloud: typeof window.HWSYNC?.renderCard === 'function' ? window.HWSYNC.renderCard() : '',
  webCloud: webCloudSyncHTML(),
  homework: typeof window.HW_TEACHER?.renderSettingsCard === 'function' ? window.HW_TEACHER.renderSettingsCard() : '',
  present: `<div class="card"><h2>Present screen</h2>
    <label class="fld"><span>Before-school welcome message</span><textarea rows="2" data-bind="settings.welcome">${esc(S.settings.welcome)}</textarea></label>
    <label class="fld" style="margin-top:10px"><span>After-school message</span><input data-bind="settings.afterSchool" value="${esc(S.settings.afterSchool)}"></label>
    <div class="row" style="margin-top:12px"><label class="chk"><input type="checkbox" data-bind="settings.use24h" ${S.settings.use24h ? 'checked' : ''}> 24-hour clock</label>
      <label class="chk"><input type="checkbox" data-bind="settings.showSeconds" ${S.settings.showSeconds ? 'checked' : ''}> Show seconds</label>
      <span class="small muted">Toolbar size, labels and shrinking: ⋯ → Customize toolbar on the Present screen.</span></div></div>`,
  drive: `${IS_NATIVE ? `<div class="card"><h2>Google Drive</h2><p class="desc">“Browse Google Drive…” (in a class's Resources) opens Drive in its own window. Sign in there once with your school account, exactly like in Safari. Open a file, then click <b>Use this file</b>.</p>
    <button class="btn" data-action="drive-open">Open Google Drive window</button>
    <p class="small muted">If a Google file shows “You need access” or a sign-in page on the Present screen, use the <b>Drive window</b> button on that tab instead. It always works because it's the same as Drive itself.</p></div>` : ''}`,
  bookmarks: bookmarksCard(),
  grading: `<div class="card"><h2>Sight-reading grading</h2><p class="desc">While you grade, the take is kept in memory so you can listen back to it. It's thrown away when you make a new example or grade again.</p>
    <div style="margin:8px 0 10px">${typeof grStrictnessSlider === 'function' ? grStrictnessSlider(80) : ''}</div>
    ${HAS_SERVER ? `<label class="chk"><input type="checkbox" data-action-change="grlog-toggle" ${S.settings.saveGradeRecordings ? 'checked' : ''}> Also save the last 20 takes on this Mac for troubleshooting the grader</label>
    <p class="small muted">Off unless you turn it on. Turning it off deletes any saved takes.</p>` : ''}</div>`,
  backups: `${HAS_SERVER ? `<div class="card"><h2>Automatic backups</h2><p class="desc">Each day you use Rehearsal it keeps a dated copy of your classes, tabs, agendas and settings (the newest 30). If something goes missing, restore an earlier day here. Restoring first saves what you have now, so you can always undo it.</p>
    <div class="row"><button class="btn" data-action="backup-now">Back up now</button><span class="grow"></span></div>
    <div id="backup-list" class="backup-list"><div class="small muted">Loading…</div></div></div>` : ''}`,
  sound: `<div class="card"><h2>Sound and playhead sync</h2><p class="desc">Music volume sets how loud sight reading and scores play. If the moving playhead (sight reading, scores) is ahead of or behind the sound on this ${DEVICE}, calibrate it: tap along with 8 clicks and Rehearsal measures the delay. Bluetooth speakers usually need more. Kept separately on each device.</p>
    <div class="row"><span style="width:9em">Playhead delay</span><input type="range" min="-200" max="600" step="10" value="${avDelayMs()}" data-action-input="av-delay" style="flex:1;max-width:320px"><b class="av-val">${avDelayMs()} ms</b><button class="btn" data-action="av-cal">Calibrate…</button></div>
    <div class="row" style="margin-top:8px"><span style="width:9em">Music volume</span><input type="range" min="0.5" max="3" step="0.1" value="${musicVol()}" data-action-input="music-vol" style="flex:1;max-width:320px"><b>${Math.round(musicVol() * 100)}%</b><button class="btn" data-action="vol-test">Test</button><button class="btn" data-action="audio-reset" title="Restart the sound engine without reopening Rehearsal (useful if audio glitches after switching speakers or sleeping)">Reset sound</button></div>
    <div class="row" style="margin-top:8px"><span style="width:9em">Metronome volume</span><input type="range" min="0" max="2" step="0.05" value="${metVol()}" data-metvol style="flex:1;max-width:320px"><b class="mv-v">${Math.round(metVol() * 100)}%</b></div></div>`,
  rhythm: `<div class="row" style="margin-top:8px"><span style="width:9em">Rhythm counts</span><select data-action-change="rhythm-sys">${(typeof RHYTHM_SYSTEMS !== 'undefined' ? RHYTHM_SYSTEMS : [['numbers', 'Numbers (1 e & a)']]).map(([v, l]) => `<option value="${v}" ${(S.settings.rhythmSystem || 'numbers') === v ? 'selected' : ''}>${l}</option>`).join('')}</select><span class="small muted">Used in Sight Reading, Score Practice, and Warm-up notation.</span></div>`,
  backup: `<div class="card"><h2>Export &amp; import backup</h2><p class="desc">${backupCopy}</p>
    <div class="row"><button class="btn" data-action="export">Export backup…</button><button class="btn" data-action="import">Import backup…</button></div></div>`,
  danger: `<details class="setup-danger-zone"><summary>Danger zone</summary><div class="setup-danger-body"><p class="desc">Replace all classes, schedules and settings with the default starter template. A recovery copy is kept briefly in case you undo.</p><button class="btn danger" data-action="reset">Start over with the template</button></div></details>`,
  };
  // without settings.js, show every card in one column
  if (window.SETTINGS_UI) return window.SETTINGS_UI.render(cards);
  const { rhythm, sound, webCloud, ...rest } = cards;
  return Object.values(rest).join('\n') + sound.replace(/<\/div>$/, rhythm + '</div>');
}
// your Buy Me a Coffee page (shown in Settings when set)
const COFFEE_URL = 'https://buymeacoffee.com/loganshippee';

// ---------- updates (the Mac app checks GitHub; see native/updater.swift)
let UPD = { state: 'idle' }, WEB_VERSION = '';
fetch('version.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(v => { if (v) { WEB_VERSION = v.version; settleUpdate(); refreshUpdateUI(); noteUpdated(); document.querySelectorAll('.brand .ver').forEach(el => { el.textContent = WEB_VERSION; }); } }).catch(() => { });
// After an update (Mac restart, or the iPad loading a new release), say so once.
function noteUpdated() {
  let last = null; try { last = localStorage.getItem('rehearsal-version'); localStorage.setItem('rehearsal-version', WEB_VERSION); } catch { return; }
  if (!last || last === WEB_VERSION) return;
  const b = document.createElement('div'); b.className = 'upd-banner upd-done';
  b.innerHTML = `<span>${IC('ico:good')} Updated to Rehearsal <b>${esc(WEB_VERSION)}</b>.</span><button class="btn small" data-action="upd-done-close">OK</button>`;
  document.body.appendChild(b);
  setTimeout(() => b.remove(), 12000);
}
function updateStatusText() {
  const u = UPD, v = u.version ? ` ${esc(u.version)}` : '';
  return {
    off: 'Automatic updates are not set up in this copy.',
    idle: IS_NATIVE ? 'Rehearsal checks for updates when it opens and every few hours.' : 'Rehearsal checks for updates when it opens and every few hours. Press Check for updates to look now.',
    checking: 'Checking for updates…',
    none: 'You have the newest version.',
    downloading: `Downloading version${v}…`,
    'web-ready': IS_NATIVE ? `Version${v} is ready. It's used the next time Rehearsal opens, or restart it now.` : `Version${v} is ready. Reload to start using it.`,
    app: u.manual ? `Version${v} is available. Rehearsal can't replace itself where it is, so the download page was opened: drag the new Rehearsal into Applications.` : `Version${v} is available. Installing it reopens Rehearsal.`,
    installing: `Installing version${v}… Rehearsal will reopen.`,
    error: esc(u.message || 'Something went wrong.'),
  }[u.state] || '';
}
// the status as a coloured badge: busy (spinner), up to date (green), restart / install needed (amber), problem (red)
function updateBadge() {
  const st = UPD.state, txt = updateStatusText(); if (!txt) return '';
  const kind = { checking: 'busy', downloading: 'busy', installing: 'busy', none: 'ok', 'web-ready': 'todo', app: 'todo', error: 'bad' }[st] || 'info';
  const icon = { busy: '<span class="upd-spin"></span>', ok: IC('ico:good'), todo: IC('ico:warn'), bad: IC('ico:warn'), info: '' }[kind];
  const head = { none: 'Up to date. ', 'web-ready': IS_NATIVE ? 'Restart needed. ' : 'Reload needed. ', app: 'Install needed. ' }[st] || '';
  return `<div class="upd-status upd-${kind}" id="upd-status">${icon}<span><b>${head}</b>${txt}</span></div>`;
}
function updatesCard() {
  const u = UPD;
  if (!IS_NATIVE) return `<div class="card" id="upd-card"><h2>Updates</h2>
    <p class="desc">Version <b>${esc(WEB_VERSION || '?')}</b>. The newest version loads whenever Rehearsal is opened with an internet connection. Your classes and files are never touched.</p>
    <div class="row"><button class="btn" data-action="upd-check" ${u.state === 'checking' ? 'disabled' : ''}>${u.state === 'checking' ? 'Checking…' : 'Check for updates'}</button>
      ${u.state === 'web-ready' ? '<button class="btn primary" data-action="upd-apply">Reload now</button>' : ''}</div>
    ${updateBadge()}</div>`;
  return `<div class="card" id="upd-card"><h2>Updates</h2>
    <p class="desc">Version <b>${esc(WEB_VERSION || u.current || '?')}</b>. Updates are downloaded from GitHub and checked against Rehearsal's signature before they're used. Your classes and files are never touched.</p>
    <div class="row"><button class="btn" data-action="upd-check" ${['off', 'checking', 'downloading', 'installing'].includes(u.state) ? 'disabled' : ''}>${u.state === 'checking' ? 'Checking…' : 'Check for updates'}</button>
      ${u.state === 'web-ready' ? '<button class="btn primary" data-action="upd-apply">Restart now</button>' : ''}
      ${u.state === 'app' && !u.manual ? '<button class="btn primary" data-action="upd-install">Install and reopen</button>' : ''}</div>
    ${updateBadge()}
    ${u.notes && (u.state === 'web-ready' || u.state === 'app') ? `<div class="small muted" style="margin-top:8px;white-space:pre-wrap">${esc(u.notes)}</div>` : ''}</div>`;
}
function refreshUpdateUI() {
  const card = document.getElementById('upd-card');
  if (card) card.outerHTML = updatesCard();
  window.SETTINGS_UI?.refreshFooter?.();
  // a small banner when an update is ready (once per version)
  document.querySelector('.upd-banner:not(.upd-done)')?.remove();
  if ((UPD.state === 'web-ready' || UPD.state === 'app') && UPD.version && UPD.dismissed !== UPD.version) {
    const b = document.createElement('div'); b.className = 'upd-banner';
    b.innerHTML = UPD.state === 'web-ready'
      ? `<span>Rehearsal <b>${esc(UPD.version)}</b> is ready.</span><button class="btn small primary" data-action="upd-apply">${IS_NATIVE ? 'Restart now' : 'Reload now'}</button><button class="btn small" data-action="upd-later">Later</button>`
      : `<span>Rehearsal <b>${esc(UPD.version)}</b> is available.</span><button class="btn small primary" data-action="upd-install">Install and reopen</button><button class="btn small" data-action="upd-later">Later</button>`;
    document.body.appendChild(b);
  }
}
// iPad / browser: compare the version online with the one running; the service worker fetches new files on reload
const verNewer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
async function webUpdateCheck(manual) {
  if (IS_NATIVE) return;
  if (!WEB_VERSION) { if (manual) { UPD = { ...UPD, state: 'error', message: "This copy has no version number (it wasn't built by release.sh)." }; refreshUpdateUI(); } return; }
  if (manual) { UPD = { ...UPD, state: 'checking' }; refreshUpdateUI(); }
  WEB_CHECKED = Date.now();
  try {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw 0;
    const v = await r.json();
    if (verNewer(v.version, WEB_VERSION)) UPD = { ...UPD, state: 'web-ready', version: v.version };
    else if (manual) UPD = { ...UPD, state: 'none' };
  } catch { if (manual) UPD = { ...UPD, state: 'error', message: "Couldn't check for updates. Check the internet connection and try again." }; }
  refreshUpdateUI();
}
// A Home Screen app left open isn't reloaded when you switch back to it, so check when it comes back on screen
// (at most every 10 minutes) and every 4 hours while it stays open.
let WEB_CHECKED = Date.now();
if (!IS_NATIVE) {
  setInterval(() => webUpdateCheck(false), 4 * 3600 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - WEB_CHECKED > 10 * 60 * 1000) webUpdateCheck(false);
  });
}
window.__updateState = st => { const dismissed = UPD.dismissed; UPD = { ...st, dismissed }; settleUpdate(); refreshUpdateUI(); };
// The Mac app can still remember "ready, restart" after the page has already switched to that version: once the
// version running is the one that was waiting, it's done.
function settleUpdate() {
  if (UPD.state === 'web-ready' && UPD.version && WEB_VERSION && !verNewer(UPD.version, WEB_VERSION)) UPD = { ...UPD, state: 'none', version: '' };
}

function backupLabel(n) {
  const m = n.match(/data-(\d{4})-(\d{2})-(\d{2})(?:-(\d{2})(\d{2})(\d{2}))?(-manual)?/); if (!m) return n;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) + (m[4] ? ' ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '') + (m[7] ? ' (made by you / before a restore)' : ' (start of the day)');
}
async function loadBackups() {
  const box = $('#backup-list'); if (!box || !HAS_SERVER) return;
  try {
    const list = await (await fetch('/api/backups', { headers: { 'X-Token': TOKEN } })).json();
    box.innerHTML = list.length ? list.map(b => `<div class="backup-row"><span>${esc(backupLabel(b.name))}</span><span class="small muted">${Math.max(1, Math.round(b.size / 1024))} KB</span><button class="btn small" data-action="backup-restore" data-name="${esc(b.name)}">Restore</button></div>`).join('')
      : '<div class="small muted">No backups yet — the first one is made the next time you change something (or press Back up now).</div>';
  } catch { box.innerHTML = '<div class="small muted">Backups are only available in the desktop app.</div>'; }
}

// ---------- Setup UI interactions (filters, Look sliders, collapsible schedules)
Object.assign(A, {
  // Same as Resume schedule on the Present screen, from the Bell schedule page.
  'sched-resume': () => { P.pinned = null; S.settings.lastPinned = ''; P.layoutKey = ''; save(); renderEditor(); toast('The Present screen will follow your bell schedule.'); },
  'ev-filter': el => { EV_FILTER = el.dataset.f || 'all'; renderEditor(); },
  'lib-filter': el => { LIB_FILTER = el.dataset.f || 'all'; renderEditor(); },
  'web-sync-now': () => { window.HWSYNC?.push?.(); toast('Backing up to your account…'); },
  'web-sync-undo': () => { window.HWSYNC?.undoLastRestore?.(); },
  'web-sync-menu': () => {
    const chip = document.querySelector('.hws-chip');
    if (chip) chip.click();
    else toast('Cloud sync is ready once connected.');
  },
});
Object.assign(INPUT, {
  'ed-theme-num': el => {
    const cls = S.classes.find(c => c.id === SEL_CLASS); if (!cls) return;
    const k = el.dataset.k, v = Number(el.value);
    if (!k || !Number.isFinite(v)) return;
    cls.theme[k] = v;
    const out = el.nextElementSibling; if (out) out.textContent = Math.round(v * 100) + '%';
    save();
  },
});
Object.assign(CHANGE, {
  'ed-side-link': el => {
    const cls = S.classes.find(c => c.id === SEL_CLASS); if (!cls) return;
    const th = cls.theme;
    if (el.checked) delete th.sideLinked;
    else { th.sideLinked = false; th.sideFont ??= 1; th.sidePanel ??= th.panel ?? 0.1; }
    save(); renderEditor();
  },
});
document.addEventListener('toggle', e => {
  const d = e.target;
  if (!d || d.tagName !== 'DETAILS' || !d.dataset.tplId) return;
  if (d.open) OPEN_TPLS.add(d.dataset.tplId); else OPEN_TPLS.delete(d.dataset.tplId);
}, true);
// Bell schedule names and times update the page in place. Redrawing the whole editor here
// took focus away from the next box the teacher clicked, so their first edit there was lost.
function refreshTplCard(card) {
  const t = S.templates.find(x => x.id === card.dataset.tplId); if (!t) return;
  const name = t.name || 'Untitled schedule';
  card.querySelector('.setup-tpl-name').textContent = name;
  card.querySelector('.setup-tpl-meta').textContent = tplSummaryMeta(t);
  const editor = card.closest('.editor') || document;
  editor.querySelectorAll(`option[value="${CSS.escape(t.id)}"]`).forEach(o => { o.textContent = t.name; });
  editor.querySelectorAll(`[data-tpl-label="${CSS.escape(t.id)}"]`).forEach(s => { s.textContent = t.name; });
  card.querySelectorAll('tr').forEach((tr, i) => {
    const p = t.periods[i - 1]; if (!p) return; // first row is the header
    const bad = !!(p.start && p.end && p.start >= p.end);
    tr.classList.toggle('per-bad', bad);
    const err = tr.querySelector('.per-err');
    if (bad && !err) tr.querySelector('td')?.insertAdjacentHTML('beforeend', PER_ERR);
    else if (!bad && err) err.remove();
  });
}
['input', 'change'].forEach(type => document.addEventListener(type, e => {
  const el = e.target, card = el.closest?.('.setup-tpl-card');
  if (card && el.dataset.bind) refreshTplCard(card);
}));
document.addEventListener('input', e => {
  if (!e.target.matches('[data-lib-search]')) return;
  LIB_SEARCH = e.target.value;
  const q = LIB_SEARCH.trim().toLowerCase();
  const tbl = document.getElementById('setup-lib-tbl');
  if (!tbl) { renderEditor(); return; }
  for (const tr of tbl.querySelectorAll('tr[data-lib-name]')) {
    tr.hidden = !!q && !tr.dataset.libName.includes(q);
  }
});
document.addEventListener('change', e => {
  if (!e.target.matches?.('[data-action-change="sim-on"]')) return;
  const card = document.getElementById('st-sim-card');
  if (!card) return;
  card.classList.toggle('st-sim-on', e.target.checked);
  let badge = card.querySelector('[data-sim-badge]');
  if (e.target.checked && !badge) {
    badge = document.createElement('span');
    badge.className = 'setup-badge';
    badge.dataset.simBadge = '';
    badge.textContent = 'On';
    card.querySelector('.card-head')?.appendChild(badge);
  } else if (!e.target.checked && badge) {
    badge.remove();
  }
});
document.addEventListener('click', e => {
  for (const d of document.querySelectorAll('.setup-overflow[open]')) {
    if (!d.contains(e.target) || e.target.closest('button')) d.removeAttribute('open');
  }
});
