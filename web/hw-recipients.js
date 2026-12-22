/*
  hw-recipients.js — who an assignment is for: everyone, winds, percussion, chosen parts or chosen students.
  window.HWT_TO is used by the assignment form (the "Assign to" picker), the Gradebook and the Assignment list,
  so all three agree on who should have the work. The choice is saved in the assignment's config:
  targetGroup, plus targetParts (names) or targetStudents (ids). The server keeps the last two private
  (tools/hw-worker/src/recipients.js); the form offers them only when the server says it can.
*/
(function () {
  'use strict';

  const GROUPS = {
    all: 'Everyone (whole class)',
    winds: 'Winds & Brass only (hide from Percussion)',
    percussion: 'Percussion only (hide from Winds & Brass)',
    parts: 'Chosen parts…',
    students: 'Chosen students…',
  };
  const norm = s => String(s || '').trim().toLowerCase();

  // ---------- The rule
  // The gradebook's own columns don't carry the choice, so it is looked up in the class's assignment list.
  function configOf(asgn, list) {
    return (asgn?.config ? asgn : (list || []).find(x => x.id === asgn?.id))?.config || {};
  }

  // Is this student meant to do it? Work they turned in, or a mark the teacher gave, counts either way.
  // Winds and percussion follow the student page (hwAssignmentVisibleForStudent in hw-student.js):
  // no part set means they see everything. Chosen parts need the part to be set.
  function isAssigned(st, asgn, list) {
    const cfg = configOf(asgn, list);
    const group = cfg.targetGroup;
    const cell = st.cells?.[asgn.id];
    if (!GROUPS[group] || group === 'all' || cell?.attempts || cell?.mark) return true;
    if (group === 'students') return (cfg.targetStudents || []).includes(st.id);
    const part = norm(st.part);
    if (group === 'parts') return !!part && (cfg.targetParts || []).some(p => norm(p) === part);
    if (!part) return true;
    const perc = typeof CURRICULUM !== 'undefined'
      ? CURRICULUM.matchBandPart(part).kind === 'perc'
      : /perc|snare|drum|battery|timpani|pad/.test(part);
    return perc === (group === 'percussion');
  }

  // "Percussion only", "Trumpet, Horn only", "3 students only"; '' for everyone.
  function label(cfg) {
    const group = cfg?.targetGroup;
    if (group === 'winds') return 'Winds & Brass only';
    if (group === 'percussion') return 'Percussion only';
    if (group === 'parts') {
      const p = cfg.targetParts || [];
      return p.length > 2 ? `${p.length} parts only` : `${p.join(', ')} only`;
    }
    if (group === 'students') {
      const n = (cfg.targetStudents || []).length;
      return `${n} student${n === 1 ? '' : 's'} only`;
    }
    return '';
  }

  // ---------- The picker (D is the assignment form's state)
  const classesOf = D => (D.editId ? [D.classId] : D.classIds || []).filter(Boolean);
  const rosterOf = D => classesOf(D).flatMap(id => D.toRosters?.[id]?.students || []);

  // Fetches the rosters the picker needs, once per class, then redraws the form.
  function loadRosters(D, api, redraw) {
    D.toRosters ||= {};
    const need = classesOf(D).filter(id => !D.toRosters[id]);
    if (!need.length || !api) return;
    need.forEach(id => { D.toRosters[id] = { loading: true }; });
    Promise.all(need.map(async id => {
      const res = await api.listStudents(id, false).catch(() => null);
      D.toRosters[id] = res?.ok
        ? { students: (res.students || []).filter(s => !s.isTest && !s.archivedAt) }
        : { failed: true };
    })).then(redraw);
  }

  function partsHTML(D, esc, roster) {
    const names = new Map();   // norm -> { name, n }, with parts already chosen kept even if nobody plays them now
    for (const s of roster) {
      if (!norm(s.part)) continue;
      const e = names.get(norm(s.part)) || { name: s.part.trim(), n: 0 };
      e.n++;
      names.set(norm(s.part), e);
    }
    for (const p of D.targetParts) if (!names.has(norm(p))) names.set(norm(p), { name: p, n: 0 });
    if (!names.size) return '<div class="small muted">No one has a part yet. Set parts on the Students page, or choose students instead.</div>';
    const on = new Set(D.targetParts.map(norm));
    const none = roster.filter(s => !norm(s.part)).length;
    return `<div class="hwt-class-picks" role="group" aria-label="Parts">${[...names.values()].sort((a, b) => a.name.localeCompare(b.name)).map(({ name, n }) => `
        <label class="chk"><input type="checkbox" data-hwt-change="to-part" value="${esc(name)}" ${on.has(norm(name)) ? 'checked' : ''}><span>${esc(name)} <span class="muted">(${n})</span></span></label>`).join('')}
      </div>
      ${none ? `<span class="small muted">${none} student${none === 1 ? ' has' : 's have'} no part set and won’t get this.</span>` : ''}`;
  }

  function studentsHTML(D, esc, roster) {
    if (classesOf(D).length !== 1) return '<div class="small muted">To choose students, check just one class above.</div>';
    if (!roster.length) return '<div class="small muted">This class has no students yet.</div>';
    const on = new Set(D.targetStudents);
    return `
      ${roster.length > 12 ? '<input type="search" data-hwt-input="to-search" placeholder="Search students…" aria-label="Search students">' : ''}
      <div class="hwt-class-picks" role="group" aria-label="Students">${roster.map(s => `
        <label class="chk" data-to-name="${esc(norm(`${s.displayName} ${s.part || ''}`))}"><input type="checkbox" data-hwt-change="to-student" value="${esc(s.id)}" ${on.has(s.id) ? 'checked' : ''}><span>${esc(s.displayName)}${s.part ? ` <span class="muted">${esc(s.part)}</span>` : ''}</span></label>`).join('')}
      </div>`;
  }

  function pickerHTML(D, esc, api, redraw) {
    const group = D.targetGroup || 'all';
    const offered = Object.keys(GROUPS).filter(g => D.canChoose || g === group || !['parts', 'students'].includes(g));
    let list = '';
    if (group === 'parts' || group === 'students') {
      loadRosters(D, api, redraw);
      const rosters = classesOf(D).map(id => D.toRosters[id]);
      if (rosters.some(r => r?.loading)) list = '<div class="small muted">Loading students…</div>';
      else if (rosters.some(r => r?.failed)) list = '<div class="small muted">Couldn’t load the students. <button type="button" class="btn small" data-hwt="to-retry">Try again</button></div>';
      else list = (group === 'parts' ? partsHTML : studentsHTML)(D, esc, rosterOf(D));
    }
    return `
      <div class="fld" ${list ? 'style="grid-column:1 / -1"' : ''}>
        <label class="fld">
          <span>Assign to</span>
          <select data-hwt-change="target-group">
            ${offered.map(g => `<option value="${g}" ${g === group ? 'selected' : ''}>${esc(GROUPS[g])}</option>`).join('')}
          </select>
        </label>
        ${list}
      </div>`;
  }

  // Check marks and search inside the picker. Nothing is redrawn, so the list keeps its scroll and focus.
  function change(D, key, el) {
    const field = key === 'to-part' ? 'targetParts' : key === 'to-student' ? 'targetStudents' : '';
    if (!field) return false;
    const rest = D[field].filter(v => norm(v) !== norm(el.value));
    D[field] = el.checked ? [...rest, el.value] : rest;
    const sum = document.getElementById('hwt-to-sum');
    if (sum) sum.textContent = summary(D);
    return true;
  }

  const retry = D => { for (const id of classesOf(D)) if (D.toRosters?.[id]?.failed) delete D.toRosters[id]; };

  function search(el) {
    const q = norm(el.value);
    el.parentElement.querySelectorAll('[data-to-name]').forEach(row => { row.style.display = row.dataset.toName.includes(q) ? '' : 'none'; });
  }

  function toConfig(D) {
    const targetGroup = D.targetGroup || 'all';
    if (targetGroup === 'parts') return { targetGroup, targetParts: [...D.targetParts] };
    if (targetGroup === 'students') {
      // Students who have left the class since are dropped.
      const here = new Set(rosterOf(D).map(s => s.id));
      return { targetGroup, targetStudents: D.targetStudents.filter(id => !here.size || here.has(id)) };
    }
    return { targetGroup };
  }

  function fromConfig(D, cfg) {
    D.targetGroup = GROUPS[cfg?.targetGroup] ? cfg.targetGroup : 'all';
    D.targetParts = [...(cfg?.targetParts || [])];
    D.targetStudents = [...(cfg?.targetStudents || [])];
  }

  const summary = D => {
    const cfg = toConfig(D);
    if (cfg.targetParts && !cfg.targetParts.length) return 'No parts chosen yet';
    if (cfg.targetStudents && !cfg.targetStudents.length) return 'No students chosen yet';
    return label(cfg) || 'Everyone';
  };

  // What stops the form from saving, in plain words, or ''.
  function problem(D) {
    const cfg = toConfig(D);
    if (cfg.targetGroup === 'parts' && !cfg.targetParts.length) return 'Check at least one part under Assign to.';
    if (cfg.targetGroup === 'students') {
      if (classesOf(D).length > 1) return 'To choose students, check just one class.';
      if (!cfg.targetStudents.length) return 'Check at least one student under Assign to.';
    }
    return '';
  }

  window.HWT_TO = { isAssigned, configOf, label, pickerHTML, change, retry, search, toConfig, fromConfig, summary, problem };
})();
