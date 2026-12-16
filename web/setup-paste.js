'use strict';
/* Paste classes & times: a teacher pastes (or types) one class per line, like
   "Period 1  Concert Choir  8:00 - 8:50", sees a preview, and Rehearsal adds the classes and the
   bell schedule periods together. It only ever adds: existing classes, schedules and periods are
   never renamed, moved or deleted. Opened from Setup → Classes (no classes yet) and from each
   bell schedule card. parse/plan/apply/undo don't touch the page, so tests/setup-paste-test.js
   can check them on their own. */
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

  // ---------------------------------------------------------------- what would be added
  // Names match ignoring capitals and extra spaces. The same class and time twice on one schedule is skipped.
  const key = s => s.toLowerCase().replace(/\s+/g, ' ').trim();
  function plan(text, state, tplId) {
    const tpl = state.templates.find(t => t.id === tplId) || null;
    const byName = new Map(state.classes.map(c => [key(c.name), c]));
    const pasted = new Map();                 // name key → first row that makes a new class
    const taken = [];                         // { k, start, end, hasPeriod } for rows already planned
    const rows = parse(text).map(r => {
      if (r.why) return { ...r, status: 'skip' };
      const k = key(r.name), cls = byName.get(k);
      const onTpl = cls && tpl ? tpl.periods.filter(p => p.classId === cls.id) : [];
      const earlier = taken.filter(x => x.k === k);
      if (onTpl.some(p => p.start === r.start && p.end === r.end) || earlier.some(x => x.start === r.start && x.end === r.end))
        return { ...r, status: 'dup', why: 'Already on this schedule' };
      taken.push({ k, start: r.start, end: r.end });
      if (onTpl.length || earlier.length) return { ...r, status: 'second' };
      if (cls) return { ...r, status: 'existing' };
      pasted.set(k, r);
      return { ...r, status: 'new' };
    });
    const adds = rows.filter(r => r.status === 'new' || r.status === 'existing' || r.status === 'second');
    // Point out (but allow) a period that runs at the same time as a different class on this schedule.
    const nameOf = id => state.classes.find(c => c.id === id)?.name || '';
    const slots = (tpl ? tpl.periods.map(x => ({ k: key(nameOf(x.classId)), name: nameOf(x.classId), start: x.start, end: x.end })) : [])
      .concat(adds.map(r => ({ k: key(r.name), name: r.name, start: r.start, end: r.end })));
    for (const r of adds) {
      const hit = slots.find(o => o.k !== key(r.name) && o.start < r.end && r.start < o.end);
      if (hit) r.overlap = hit.name;
    }
    return { rows, tpl, tplName: tpl ? tpl.name : 'Regular day', newCount: pasted.size, periodCount: adds.length };
  }

  // ---------------------------------------------------------------- adding it (and undoing it)
  // mkClass(name) makes a new class with the app's usual defaults; mkId() makes a fresh id.
  function apply(p, state, mkClass, mkId) {
    const done = { classIds: [], periodIds: [], subtitles: [], tplId: '', weekdays: [] };
    let tpl = p.tpl;
    if (!tpl) {
      tpl = { id: mkId(), name: 'Regular day', periods: [] };
      state.templates.push(tpl); done.tplId = tpl.id;
      for (let d = 1; d <= 5; d++) if (!state.weekdays[d]) { state.weekdays[d] = tpl.id; done.weekdays.push(d); }
    }
    const byName = new Map(state.classes.map(c => [key(c.name), c]));
    for (const r of p.rows) {
      if (r.status === 'skip' || r.status === 'dup') continue;
      let cls = byName.get(key(r.name));
      if (!cls) {
        cls = mkClass(r.name); cls.subtitle = r.label || '';
        state.classes.push(cls); byName.set(key(r.name), cls); done.classIds.push(cls.id);
      } else if (r.label && !cls.subtitle) { cls.subtitle = r.label; done.subtitles.push(cls.id); }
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
    for (const t of state.templates) t.periods = t.periods.filter(x => !ids.has(x.id));
    state.classes = state.classes.filter(c => !done.classIds.includes(c.id));
    for (const c of state.classes) if (done.subtitles.includes(c.id)) c.subtitle = '';
    if (done.tplId) {
      state.templates = state.templates.filter(t => t.id !== done.tplId);
      for (const d of done.weekdays) if (state.weekdays[d] === done.tplId) state.weekdays[d] = '';
    }
  }

  // ---------------------------------------------------------------- the dialog
  const STATUS = { new: 'New class', existing: 'Already a class', second: 'Same class, 2nd period' };
  const timeText = r => `${fmtHM(r.start)} – ${fmtHM(r.end)}`;
  function previewHTML(p) {
    if (!p.rows.length) return '';
    return `<div class="sp-prev"><table class="tbl"><tr><th>Class</th><th>Second line</th><th>Time</th><th></th></tr>
      ${p.rows.map(r => r.status === 'skip' || r.status === 'dup'
        ? `<tr><td colspan="3" class="muted">${esc(r.raw)}</td><td class="sp-skip">${esc(r.why)}, skipped</td></tr>`
        : `<tr><td><b>${esc(r.name)}</b></td><td class="muted">${esc(r.label)}</td><td class="sp-time">${esc(timeText(r))}</td><td class="small muted">${STATUS[r.status]}${r.overlap ? `<div class="sp-skip">Same time as ${esc(r.overlap)}</div>` : ''}</td></tr>`).join('')}
    </table></div>`;
  }
  function summaryText(p) {
    if (!p.periodCount) return '';
    const bits = [];
    if (p.newCount) bits.push(`${p.newCount} new ${p.newCount === 1 ? 'class' : 'classes'}`);
    bits.push(`${p.periodCount} ${p.periodCount === 1 ? 'period' : 'periods'} on ${p.tplName}`);
    return bits.join(' · ');
  }
  // The schedule that runs today, or the first one.
  const defaultTpl = () => S.templates.find(t => t.id === S.weekdays[new Date().getDay()]) || S.templates[0];

  function open(opts = {}) {
    $('#sp-modal')?.remove();
    const pick = S.templates.find(t => t.id === opts.tplId) || defaultTpl();
    const m = document.createElement('div');
    m.id = 'sp-modal';
    m.className = 'bug-backdrop';
    m.innerHTML = `<div class="bug-card sp-card" role="dialog" aria-label="Add classes and times">
      <div class="bug-head"><h3>Add classes &amp; times</h3>
        <button class="bug-x" data-sp="close" title="Close" aria-label="Close">${IC('ico:close')}</button></div>
      <p class="sp-lead">One class per line, with its start and end time. Copying from a spreadsheet or your school’s bell schedule works too.</p>
      <textarea class="sp-text" spellcheck="false" aria-label="Classes and times" placeholder="Period 1   Concert Choir   8:00 - 8:50&#10;Period 2   Treble Choir    8:55 - 9:45"></textarea>
      <div class="sp-to"><label class="small muted" for="sp-tpl">Add to</label>
        <select id="sp-tpl">${S.templates.length ? S.templates.map(t => `<option value="${esc(t.id)}" ${t === pick ? 'selected' : ''}>${esc(t.name || 'Untitled schedule')}</option>`).join('') : '<option value="">A new “Regular day” schedule (Mon–Fri)</option>'}</select>
        <span class="grow"></span><span class="small muted">“Period 1” goes on the class’s second line</span></div>
      <div class="sp-out"></div>
      <div class="bug-foot"><span class="small muted sp-sum"></span><span class="grow"></span>
        <button type="button" class="bug-btn" data-sp="close">Cancel</button>
        <button type="button" class="bug-btn primary" data-sp="add" disabled>Add</button></div>
    </div>`;
    document.body.appendChild(m);
    const ta = m.querySelector('.sp-text'), sel = m.querySelector('#sp-tpl'), addBtn = m.querySelector('[data-sp="add"]');
    let p = null;
    const refresh = () => {
      p = plan(ta.value, S, sel.value);
      m.querySelector('.sp-out').innerHTML = previewHTML(p);
      m.querySelector('.sp-sum').textContent = summaryText(p);
      addBtn.disabled = !p.periodCount;
    };
    const close = () => { document.removeEventListener('keydown', onKey, true); m.remove(); };
    const onKey = ev => {
      if (!m.isConnected) { document.removeEventListener('keydown', onKey, true); return; }
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); }
    };
    document.addEventListener('keydown', onKey, true);
    ta.addEventListener('input', refresh);
    sel.addEventListener('change', refresh);
    m.addEventListener('click', e => {
      const act = e.target.closest('[data-sp]')?.dataset.sp;
      if (act === 'close') close();
      else if (act === 'add' && p?.periodCount) add();
    });
    const add = () => {
      const done = apply(p, S, newClass, uid);
      const msg = summaryText(p);
      close();
      if (typeof OPEN_TPLS !== 'undefined') OPEN_TPLS.add(done.tpl.id);
      if (done.classIds.length && !S.classes.some(c => c.id === SEL_CLASS)) SEL_CLASS = done.classIds[0];
      save(); if (VIEW === 'edit') renderEditor();
      undoToast(`Added ${msg}.`, () => { undo(done, S); save(); if (VIEW === 'edit') renderEditor(); });
    };
    refresh();
    ta.focus();
  }

  window.SETUP_PASTE = { parse, plan, apply, undo, open };
  if (typeof A !== 'undefined') A['paste-open'] = el => open({ tplId: el.dataset.tpl });
})();
