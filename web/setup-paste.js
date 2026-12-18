'use strict';
/* Add classes & times: a teacher either types each class with its start and end time ("One at a
   time"), or pastes one class per line, like "Period 1  Concert Choir  8:00 - 8:50" ("Paste a list").
   They see a preview, and Rehearsal adds the classes and the bell schedule periods together, onto an
   existing bell schedule or a new one on the days they tick. Nothing is renamed or deleted. A class
   already on that schedule once gets the new time (or a second period if the teacher picks "Keep
   both"), and a weekday that already has a bell schedule only changes when the teacher ticks it.
   Opened from Class setup → Classes & times. parse/plan/apply/undo don't touch the page, so
   tests/setup-paste-test.js can check them on their own. */
(function () {
  const pad2 = n => String(n).padStart(2, '0');

  // ---------------------------------------------------------------- reading one line
  // A time needs minutes ("8:00", "13:15", "8.00") or AM/PM ("8am", "1 pm"). A bare number like the
  // 1 in "Period 1" or "Room 12" is never read as a time.
  const TIME_RE = /\b(\d{1,2})(?:[:.](\d{2}))?(?:\s*([ap])\.?m\.?|([ap])(?![a-z]))?(?![\w:])/gi;
  const LABELS = [
    [/\b(?:period|per|pd|hour|hr)\.?\s*#?\s*(\d{1,2})\b/i, m => 'Period ' + +m[1]],
    [/\b(\d{1,2})(?:st|nd|rd|th)\b(?:\s*(?:period|per|pd|hour|hr)\b\.?)?/i, m => 'Period ' + +m[1]],
    [/\bp(\d{1,2})\b/i, m => 'Period ' + +m[1]],
    [/\bblock\s+([a-z0-9]{1,2})\b/i, m => 'Block ' + m[1].toUpperCase()],
    [/^\s*(\d{1,2})(?=[\s.)\t]+\D)[.)]?/, m => 'Period ' + +m[1]],   // a bare period number in the first column
  ];
  const tidy = s => s.replace(/[\t|,;]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–—:.]+|[\s\-–—:.]+$/g, '').trim();

  function findTimes(line) {
    const out = [];
    for (const m of line.matchAll(TIME_RE)) {
      const suf = (m[3] || m[4] || '').toLowerCase();
      if (m[2] == null && !suf) continue;
      const h = +m[1], min = m[2] == null ? 0 : +m[2];
      if (h > 23 || min > 59 || (suf && (h < 1 || h > 12))) continue;
      out.push({ h, min, suf, at: m.index, end: m.index + m[0].length });
    }
    return out;
  }
  // Without AM/PM, read times the way a school day runs: 7–11 is morning, 12 is noon, 1–6 is afternoon.
  function toHM(t, suf = t.suf) {
    let h = t.h;
    if (suf === 'p' && h < 12) h += 12;
    else if (suf === 'a' && h === 12) h = 0;
    else if (!suf && h >= 1 && h <= 6) h += 12;
    return pad2(h) + ':' + pad2(t.min);
  }
  function takeLabel(text) {
    for (const [re, fmt] of LABELS) {
      const m = text.match(re);
      if (m) return { label: fmt(m), rest: text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length) };
    }
    return { label: '', rest: text };
  }

  function parseLine(raw) {
    const line = raw.trim();
    if (!line) return null;
    const ts = findTimes(line);
    if (ts.length < 2) return { raw: line, why: ts.length ? 'Needs an end time' : 'No times found' };
    const [a, b] = ts;
    const start = !a.suf && b.suf && toHM(a, b.suf) < toHM(b) ? toHM(a, b.suf) : toHM(a), end = toHM(b);
    if (end <= start) return { raw: line, why: 'Ends before it starts' };
    const before = takeLabel(line.slice(0, a.at)), after = takeLabel(line.slice(b.end));
    const name = tidy(before.rest) || tidy(after.rest);
    if (!name) return { raw: line, why: 'Needs a class name' };
    return { raw: line, name, label: before.label || after.label, start, end };
  }
  const parse = text => String(text || '').split(/\r?\n/).map(parseLine).filter(Boolean);
  // One typed row ({ name, label, start, end } with "HH:MM" times). A blank row is ignored; i is its place in the form.
  function fromFields(f, i) {
    const clean = v => String(v || '').replace(/\s+/g, ' ').trim();
    const name = clean(f.name), label = clean(f.label), start = f.start || '', end = f.end || '';
    if (!name && !label && !start && !end) return null;
    const raw = name || label;
    if (!name) return { i, raw, why: 'Needs a class name' };
    if (!start || !end) return { i, raw, why: 'Needs a start and end time' };
    if (end <= start) return { i, raw, why: 'Ends before it starts' };
    return { i, raw, name, label, start, end };
  }

  // ---------------------------------------------------------------- what would be added
  // Names match ignoring capitals and extra spaces. The same class and time twice on one schedule is skipped.
  const key = s => s.toLowerCase().replace(/\s+/g, ' ').trim();
  // input is pasted text, or the typed rows as an array. With no matching tplId the periods go on a new
  // schedule: opts.newTpl = { name, days } names it and picks its weekdays (left out: "Regular day" on empty Mon–Fri).
  // opts.keep lists class names whose existing period stays, so the pasted time is added as a second period.
  function plan(input, state, tplId, opts = {}) {
    const tpl = state.templates.find(t => t.id === tplId) || null;
    const newTpl = tpl ? null : opts.newTpl || null;
    const parsed = Array.isArray(input) ? input.map(fromFields).filter(Boolean) : parse(input);
    const byName = new Map(state.classes.map(c => [key(c.name), c]));
    const keep = new Set([...(opts.keep || [])].map(key));
    // A period whose exact time is in the paste stays where it is, so it is never the one that moves.
    const claimed = new Set(tpl ? parsed.filter(r => !r.why).flatMap(r => {
      const c = byName.get(key(r.name));
      return c ? tpl.periods.filter(p => p.classId === c.id && p.start === r.start && p.end === r.end).map(p => p.id) : [];
    }) : []);
    const pasted = new Map();                 // name key → first row that makes a new class
    const taken = [];                         // { k, start, end, hasPeriod } for rows already planned
    const rows = parsed.map(r => {
      if (r.why) return { ...r, status: 'skip' };
      const k = key(r.name), cls = byName.get(k);
      const onTpl = cls && tpl ? tpl.periods.filter(p => p.classId === cls.id) : [];
      const earlier = taken.filter(x => x.k === k);
      if (onTpl.some(p => p.start === r.start && p.end === r.end) || earlier.some(x => x.start === r.start && x.end === r.end))
        return { ...r, status: 'dup', why: 'Already on this schedule' };
      // A class already on this schedule once gets its time changed, unless the teacher chose "Keep both".
      const canMove = onTpl.length === 1 && !earlier.length && !claimed.has(onTpl[0].id);
      taken.push({ k, start: r.start, end: r.end });
      if (canMove && !keep.has(k)) return { ...r, status: 'move', movePeriodId: onTpl[0].id, was: { start: onTpl[0].start, end: onTpl[0].end } };
      if (onTpl.length || earlier.length) return { ...r, status: 'second', canMove };
      if (cls) return { ...r, status: 'existing' };
      pasted.set(k, r);
      return { ...r, status: 'new' };
    });
    const adds = rows.filter(r => ['new', 'existing', 'second', 'move'].includes(r.status));
    // Point out (but allow) a period that runs at the same time as a different class on this schedule.
    const nameOf = id => state.classes.find(c => c.id === id)?.name || '';
    const moved = new Set(rows.filter(r => r.status === 'move').map(r => r.movePeriodId));
    const slots = (tpl ? tpl.periods.filter(x => !moved.has(x.id)).map(x => ({ k: key(nameOf(x.classId)), name: nameOf(x.classId), start: x.start, end: x.end })) : [])
      .concat(adds.map(r => ({ k: key(r.name), name: r.name, start: r.start, end: r.end })));
    for (const r of adds) {
      const hit = slots.find(o => o.k !== key(r.name) && o.start < r.end && r.start < o.end);
      if (hit) r.overlap = hit.name;
    }
    // Weekdays the teacher ticked that another bell schedule runs on now: they switch only because they were ticked.
    const tplName = id => state.templates.find(t => t.id === id)?.name;
    const dayChanges = (newTpl?.days || []).filter(d => tplName(state.weekdays[d])).map(d => ({ d, from: tplName(state.weekdays[d]) }));
    return { rows, tpl, newTpl, dayChanges, tplName: tpl ? tpl.name : (newTpl?.name || '').trim() || 'Regular day', newCount: pasted.size, moveCount: rows.filter(r => r.status === 'move').length, periodCount: adds.length };
  }

  // ---------------------------------------------------------------- adding it (and undoing it)
  // mkClass(name) makes a new class with the app's usual defaults; mkId() makes a fresh id.
  function apply(p, state, mkClass, mkId) {
    const done = { classIds: [], periodIds: [], movedPeriods: [], subtitles: [], tplId: '', weekdays: [], prevWeekdays: {} };
    let tpl = p.tpl;
    if (!tpl) {
      tpl = { id: mkId(), name: p.tplName || 'Regular day', periods: [] };
      state.templates.push(tpl); done.tplId = tpl.id;
      const days = p.newTpl?.days || [1, 2, 3, 4, 5].filter(d => !state.weekdays[d]);
      for (const d of days) { done.prevWeekdays[d] = state.weekdays[d] || ''; state.weekdays[d] = tpl.id; done.weekdays.push(d); }
    }
    const byName = new Map(state.classes.map(c => [key(c.name), c]));
    for (const r of p.rows) {
      if (r.status === 'skip' || r.status === 'dup') continue;
      let cls = byName.get(key(r.name));
      if (!cls) {
        cls = mkClass(r.name); cls.subtitle = r.label || '';
        state.classes.push(cls); byName.set(key(r.name), cls); done.classIds.push(cls.id);
      } else if (r.label && !cls.subtitle) { cls.subtitle = r.label; done.subtitles.push(cls.id); }
      if (r.status === 'move') {
        const per = tpl.periods.find(x => x.id === r.movePeriodId);
        if (per) { done.movedPeriods.push({ id: per.id, start: per.start, end: per.end }); per.start = r.start; per.end = r.end; }
        continue;
      }
      const per = { id: mkId(), classId: cls.id, start: r.start, end: r.end };
      tpl.periods.push(per); done.periodIds.push(per.id);
    }
    // Keep the schedule in time order. Existing periods keep their times and classes.
    tpl.periods.sort((x, y) => (x.start || '').localeCompare(y.start || ''));
    done.tpl = tpl;
    return done;
  }
  function undo(done, state) {
    const ids = new Set(done.periodIds);
    for (const t of state.templates || []) {
      t.periods = (t.periods || []).filter(x => !ids.has(x.id));
      for (const old of done.movedPeriods || []) { const p = t.periods.find(x => x.id === old.id); if (p) { p.start = old.start; p.end = old.end; } }
    }
    state.classes = state.classes.filter(c => !done.classIds.includes(c.id));
    for (const c of state.classes) if (done.subtitles.includes(c.id)) c.subtitle = '';
    if (done.tplId) {
      state.templates = state.templates.filter(t => t.id !== done.tplId);
      for (const d of done.weekdays) if (state.weekdays[d] === done.tplId) state.weekdays[d] = done.prevWeekdays?.[d] || '';
    }
  }

  // ---------------------------------------------------------------- the dialog
  const STATUS = { new: 'New class', existing: 'Already a class', second: 'Same class, 2nd period', move: 'New time' };
  const timeText = r => `${fmtHM(r.start)} – ${fmtHM(r.end)}`;
  // The status cell. A class already on the schedule once can switch between a new time and a second period.
  const toggle = (r, label) => `<button type="button" class="btn small ghost" data-sp="keep" data-k="${esc(r.name)}">${label}</button>`;
  const statusHTML = r => `<span class="muted">${STATUS[r.status]}${r.status === 'move' ? ` (was ${esc(timeText(r.was))})` : ''}</span>`
    + (r.status === 'move' ? ` ${toggle(r, 'Keep both')}` : r.canMove ? ` ${toggle(r, 'Change time instead')}` : '')
    + (r.overlap ? `<div class="sp-skip">Same time as ${esc(r.overlap)}</div>` : '');
  function previewHTML(p) {
    if (!p.rows.length) return '';
    return `<div class="sp-prev"><table class="tbl"><tr><th>Class</th><th>Second line</th><th>Time</th><th></th></tr>
      ${p.rows.map(r => r.status === 'skip' || r.status === 'dup'
        ? `<tr><td colspan="3" class="muted">${esc(r.raw)}</td><td class="sp-skip">${esc(r.why)}, skipped</td></tr>`
        : `<tr><td><b>${esc(r.name)}</b></td><td class="muted">${esc(r.label)}</td><td class="sp-time">${esc(timeText(r))}</td><td class="small">${statusHTML(r)}</td></tr>`).join('')}
    </table></div>`;
  }
  function summaryText(p) {
    if (!p.periodCount) return '';
    const bits = [];
    if (p.newCount) bits.push(`${p.newCount} new ${p.newCount === 1 ? 'class' : 'classes'}`);
    const added = p.periodCount - (p.moveCount || 0);
    if (added) bits.push(`${added} ${added === 1 ? 'period' : 'periods'}`);
    if (p.moveCount) bits.push(`${p.moveCount} new ${p.moveCount === 1 ? 'time' : 'times'}`);
    return `${bits.join(' · ')} on ${p.tplName}${p.tpl ? '' : ' (new)'}`;
  }
  // The schedule that runs today, or the first one.
  const defaultTpl = () => (typeof templateFor === 'function' && templateFor(new Date())) || S.templates.find(t => t.id === S.weekdays[new Date().getDay()]) || S.templates[0];
  const NEW = '__new';
  const dayList = ds => ds.map(d => DAYS_SHORT[d]).join(', ');
  const tplById = id => S.templates.find(t => t.id === id);

  // ---- "One at a time": one row per class meeting. Status cells fill in as the teacher types.
  const typeRowHTML = (n, r = {}) => `<tr class="sp-row">
    <td><input class="sp-r-name" list="sp-cls-list" aria-label="Class name" placeholder="${n ? 'Class name' : 'Concert Choir'}" value="${esc(r.name || '')}"></td>
    <td><input class="sp-r-label" aria-label="Second line (optional)" placeholder="Period ${n + 1}" value="${esc(r.label || '')}"></td>
    <td><input type="time" class="sp-r-start" aria-label="Starts" value="${esc(r.start || '')}"></td>
    <td><input type="time" class="sp-r-end" aria-label="Ends" value="${esc(r.end || '')}"></td>
    <td class="small sp-r-st"></td>
    <td><button type="button" class="iconbtn" data-sp="row-del" title="Remove this row" aria-label="Remove this row">${IC('ico:close')}</button></td></tr>`;
  const typePaneHTML = () => `<div class="sp-pane" data-pane="type">
      <p class="sp-lead">Type each class with the time it starts and ends. A class that meets twice a day goes on two rows.</p>
      <table class="tbl sp-rows"><tr><th>Class</th><th style="width:22%">Second line (optional)</th><th style="width:118px">Starts</th><th style="width:118px">Ends</th><th style="width:20%"></th><th style="width:30px"></th></tr>
        ${typeRowHTML(0)}</table>
      <datalist id="sp-cls-list">${S.classes.map(c => `<option value="${esc(c.name)}"></option>`).join('')}</datalist>
      <div class="row" style="margin-top:6px"><button type="button" class="btn small" data-sp="row-add">+ Another class</button></div></div>`;
  const readRows = m => [...m.querySelectorAll('.sp-row')].map(tr => ({
    name: tr.querySelector('.sp-r-name').value, label: tr.querySelector('.sp-r-label').value,
    start: tr.querySelector('.sp-r-start').value, end: tr.querySelector('.sp-r-end').value,
  }));
  function typeStatus(m, p) {
    const cells = m.querySelectorAll('.sp-r-st');
    cells.forEach(c => { c.textContent = ''; });
    for (const r of p.rows) {
      const c = cells[r.i]; if (!c) continue;
      c.innerHTML = r.status === 'skip' || r.status === 'dup' ? `<span class="muted">${esc(r.why)}</span>`
        : statusHTML(r);
    }
  }
  // Fill in times the teacher probably wants: the next row starts 5 minutes after the last one ends, and runs 50 minutes.
  function guessTimes(tr) {
    const s = tr.querySelector('.sp-r-start'), e = tr.querySelector('.sp-r-end');
    const prevEnd = tr.previousElementSibling?.querySelector('.sp-r-end')?.value;
    if (!s.value && prevEnd) s.value = addMin(prevEnd, 5);
    if (s.value && !e.value) e.value = addMin(s.value, 50);
  }

  // ---- where the periods go: an existing bell schedule, or a new one on the days the teacher ticks.
  // A day that already has a bell schedule starts unticked, so nothing is replaced unless the teacher chooses it.
  function schedHTML(pick) {
    const opts = S.templates.map(t => `<option value="${esc(t.id)}" ${t === pick ? 'selected' : ''}>${esc(t.name || 'Untitled schedule')}</option>`).join('');
    const days = DAYS_SHORT.map((d, i) => {
      const cur = tplById(S.weekdays[i]);
      return `<label class="chk"><input type="checkbox" class="sp-day" value="${i}" ${!cur && i >= 1 && i <= 5 ? 'checked' : ''}> ${d}${cur ? ` <span class="muted">(${esc(cur.name)})</span>` : ''}</label>`;
    }).join('');
    return `<div class="sp-to"><label class="small muted" for="sp-tpl">Add to</label>
        <select id="sp-tpl">${opts}<option value="${NEW}" ${pick ? '' : 'selected'}>A new bell schedule</option></select>
        <span class="small muted sp-tpl-note"></span></div>
      <div class="sp-new" hidden>
        <div class="row"><label class="small muted" for="sp-new-name">Name</label><input id="sp-new-name" class="sp-new-name" value="${S.templates.length ? '' : 'Regular day'}" placeholder="Like B Day or Early release"></div>
        <div class="row" style="margin-top:6px"><span class="small muted">Runs on</span>${days}</div>
        <div class="small muted sp-day-note" style="margin-top:4px"></div></div>`;
  }
  const readNewTpl = m => ({
    name: m.querySelector('.sp-new-name').value.trim() || (S.templates.length ? 'New schedule' : 'Regular day'),
    days: [...m.querySelectorAll('.sp-day:checked')].map(x => +x.value),
  });
  function schedNotes(m, p) {
    const t = p.tpl;
    m.querySelector('.sp-new').hidden = !!t;
    const on = t ? [0, 1, 2, 3, 4, 5, 6].filter(d => S.weekdays[d] === t.id) : [];
    m.querySelector('.sp-tpl-note').textContent = !t ? '' : on.length ? `Runs on ${dayList(on)}` : 'Not on any day yet. Set its days under Weekly pattern.';
    const nd = p.newTpl?.days || [];
    m.querySelector('.sp-day-note').textContent = !t && !nd.length ? 'Tick at least one day, or it won’t run until you set its days under Weekly pattern.'
      : p.dayChanges.map(c => `${DAYS_SHORT[c.d]} switches from ${c.from} to this one.`).join(' ');
  }

  // What to do next, said once in the confirmation.
  function nextStep(done) {
    const hints = [];
    if (done.tplId) hints.push(done.weekdays.length ? `It runs on ${dayList(done.weekdays)}.` : 'Set its days under Class setup → Classes & times → Weekly pattern.');
    if (typeof P !== 'undefined' && P.pinned) hints.push('The Present screen is set to one class. Choose Resume schedule there (or on the Classes & times page) to follow these times.');
    else if (!(VIEW === 'edit' && TAB === 'classes' && typeof SETUP_SUB !== 'undefined' && SETUP_SUB === 'times')) hints.push('See it all under Class setup → Classes & times.');
    return hints.join(' ');
  }

  function open(opts = {}) {
    $('#sp-modal')?.remove();
    const pick = S.templates.find(t => t.id === opts.tplId) || defaultTpl();
    let mode = opts.mode === 'type' ? 'type' : 'paste';
    const m = document.createElement('div');
    m.id = 'sp-modal';
    m.className = 'bug-backdrop';
    m.innerHTML = `<div class="bug-card sp-card" role="dialog" aria-label="Add classes and times">
      <div class="bug-head"><h3>Add classes &amp; times</h3>
        <button class="bug-x" data-sp="close" title="Close" aria-label="Close">${IC('ico:close')}</button></div>
      <div class="set-tabs" role="tablist" style="margin:0">${[['type', 'One at a time'], ['paste', 'Paste a list']].map(([k, v]) =>
        `<button type="button" role="tab" class="set-tab" data-sp="mode" data-mode="${k}">${v}</button>`).join('')}</div>
      ${typePaneHTML()}
      <div class="sp-pane" data-pane="paste">
        <p class="sp-lead">One class per line, with its start and end time. Copying from a spreadsheet or your school’s bell schedule works too.</p>
        <textarea class="sp-text" spellcheck="false" aria-label="Classes and times" placeholder="Period 1   Concert Choir   8:00 - 8:50&#10;Period 2   Treble Choir    8:55 - 9:45"></textarea>
        <div class="small muted" style="margin-top:4px">“Period 1” goes on the class’s second line.</div>
        <div class="sp-out"></div></div>
      ${schedHTML(pick)}
      <div class="bug-foot"><span class="small muted sp-sum"></span><span class="grow"></span>
        <button type="button" class="bug-btn" data-sp="close">Cancel</button>
        <button type="button" class="bug-btn primary" data-sp="add" disabled>Add</button></div>
    </div>`;
    document.body.appendChild(m);
    const ta = m.querySelector('.sp-text'), sel = m.querySelector('#sp-tpl'), addBtn = m.querySelector('[data-sp="add"]');
    const rowsEl = m.querySelector('.sp-rows');
    let p = null;
    const keep = new Set();                   // class names the teacher chose "Keep both" for
    const refresh = () => {
      const isNew = !tplById(sel.value);
      p = plan(mode === 'type' ? readRows(m) : ta.value, S, sel.value, isNew ? { newTpl: readNewTpl(m), keep } : { keep });
      if (mode === 'type') typeStatus(m, p);
      else m.querySelector('.sp-out').innerHTML = previewHTML(p);
      schedNotes(m, p);
      m.querySelector('.sp-sum').textContent = summaryText(p);
      addBtn.disabled = !p.periodCount || (mode === 'type' && p.rows.some(r => r.status === 'skip'));
    };
    const setMode = k => {
      mode = k;
      m.querySelectorAll('[data-sp="mode"]').forEach(b => { const on = b.dataset.mode === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
      m.querySelectorAll('.sp-pane').forEach(el => { el.hidden = el.dataset.pane !== k; });
      refresh();
      (k === 'type' ? m.querySelector('.sp-r-name') : ta).focus();
    };
    const addRow = () => {
      const n = rowsEl.querySelectorAll('.sp-row').length;
      rowsEl.tBodies[0].insertAdjacentHTML('beforeend', typeRowHTML(n));
      const tr = rowsEl.querySelector('.sp-row:last-child');
      guessTimes(tr); tr.querySelector('.sp-r-name').focus(); refresh();
    };
    const close = () => { document.removeEventListener('keydown', onKey, true); m.remove(); };
    const onKey = ev => {
      if (!m.isConnected) { document.removeEventListener('keydown', onKey, true); return; }
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); }
      // Enter in a typed row moves on to a new row, like a spreadsheet.
      else if (ev.key === 'Enter' && ev.target.closest?.('.sp-row')) { ev.preventDefault(); addRow(); }
    };
    document.addEventListener('keydown', onKey, true);
    ta.addEventListener('input', refresh);
    sel.addEventListener('change', refresh);
    m.querySelector('.sp-new').addEventListener('input', refresh);
    rowsEl.addEventListener('input', e => {
      const tr = e.target.closest('.sp-row');
      if (tr && e.target.matches('.sp-r-name') && e.target.value.trim()) guessTimes(tr);
      else if (tr && e.target.matches('.sp-r-start')) { const end = tr.querySelector('.sp-r-end'); if (!end.value && e.target.value) end.value = addMin(e.target.value, 50); }
      refresh();
    });
    m.addEventListener('click', e => {
      const b = e.target.closest('[data-sp]'), act = b?.dataset.sp;
      if (act === 'close') close();
      else if (act === 'mode') setMode(b.dataset.mode);
      else if (act === 'row-add') addRow();
      else if (act === 'keep') { const k = key(b.dataset.k); keep.has(k) ? keep.delete(k) : keep.add(k); refresh(); }
      else if (act === 'row-del') {
        b.closest('.sp-row').remove();
        if (!rowsEl.querySelector('.sp-row')) addRow(); else refresh();
      }
      else if (act === 'add' && p?.periodCount) add();
    });
    const add = () => {
      const done = apply(p, S, newClass, uid);
      const msg = `Saved ${summaryText(p)}. ${nextStep(done)}`.trim();
      close();
      if (typeof ST_TPL !== 'undefined') ST_TPL = done.tpl.id;
      if (done.classIds.length && !S.classes.some(c => c.id === SEL_CLASS)) SEL_CLASS = done.classIds[0];
      save(); if (VIEW === 'edit') renderEditor();
      undoToast(msg, () => { undo(done, S); save(); if (VIEW === 'edit') renderEditor(); }, 9000);
    };
    setMode(mode);
  }

  window.SETUP_PASTE = { parse, plan, apply, undo, open };
  if (typeof A !== 'undefined') A['paste-open'] = el => open({ tplId: el.dataset.tpl, mode: el.dataset.mode });
})();
