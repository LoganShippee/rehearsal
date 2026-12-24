(function () {
  'use strict';

  const insights = window.HWT_INSIGHTS;
  const section = part => part || 'Whole class';

  function shade(stats) {
    if (!stats || stats.total < 3) return '';
    const ratio = stats.affected / stats.total;
    return ratio >= 0.6 ? 'high' : ratio >= 0.2 ? 'watch' : '';
  }

  function grid(groups, escape) {
    const bars = [...groups.get('').keys()].sort((left, right) => left - right);
    const rows = Array.from(groups, ([part, measures]) => {
      const cells = bars.map(bar => {
        const stats = measures.get(bar);
        if (!stats) return '<td>—</td>';
        const count = stats.affected + ' / ' + stats.total;
        return `<td><button type="button" data-part="${escape(part)}" data-bar="${bar}" class="${shade(stats)}"
          aria-label="${escape(section(part))}, measure ${bar}: ${count}">${count}</button></td>`;
      });
      return `<tr><th scope="row">${escape(section(part))}</th>${cells.join('')}</tr>`;
    });
    return `<h3>Where students struggled</h3>
      <p class="small muted">Students with a flagged note / reliable tries. Each student counts once per measure. — means no results.</p>
      <div class="hwi-scroll"><table><thead><tr><th>Section</th>${bars.map(bar => `<th scope="col">M. ${bar}</th>`).join('')}</tr></thead>
      <tbody>${rows.join('')}</tbody></table></div>`;
  }

  function studentRows(stats, escape) {
    return stats.students.map(({ take, notes, kinds }, index) => {
      const comments = Array.from(kinds, kind => {
        if (kind === 'timing') {
          const errors = notes.filter(note => note.status === 'timing');
          if (errors.length === 1 && errors[0].errMs) {
            const ms = errors[0].errMs;
            return Math.abs(ms) + ' ms ' + (ms > 0 ? 'late' : 'early');
          }
        }
        return { timing: 'Timing', missed: 'Note not detected', pitch: 'Pitch mismatch', other: 'Incorrect note' }[kind];
      });
      return `<div class="hwi-row"><b>${escape(take.studentName || 'Student')}</b>
        <span class="muted">${comments.join(' · ') || 'Accurate'}</span>
        <button type="button" class="btn small" data-review="${index}">Review try ${Number(take.attemptNum) || 1}</button></div>`;
    }).join('');
  }

  function explanation(stats, part, bar) {
    if (!stats) return 'No reliable results for this measure.';
    if (stats.total < 3) return 'Fewer than three reliable tries. No group recommendation.';
    if (!stats.affected) return `All ${stats.total} students performed this measure accurately.`;
    const sorted = [...stats.counts].sort((left, right) => right[1] - left[1]);
    return sorted.map(([kind, count], index) => {
      if (kind === 'timing' && stats.late === count) kind = 'late';
      if (kind === 'timing' && stats.early === count) kind = 'early';
      const [what, tip] = insights.describe({ part, bar, kind });
      return `<p>${count} of ${stats.total} ${what}.</p>${!index && count / stats.total >= 0.2 ? `<p><b>Try in rehearsal:</b> ${tip}</p>` : ''}`;
    }).join('');
  }

  async function open(button, api, escape, assignment, review, assignments = [], practice) {
    if (!assignment) return;
    const host = button.nextElementSibling;
    host.hidden = false;
    host.removeAttribute('aria-live');
    button.setAttribute('aria-expanded', 'true');
    host.innerHTML = `<dialog class="hwi-window" aria-labelledby="hwi-title">
      <header class="hwt-modal-head"><div><div class="small muted">Assignment insights</div>
      <h2 id="hwi-title">${escape(assignment.title)}</h2></div><button class="btn small" type="button" data-close>Close</button></header>
      <div class="hwi-content"><div role="status"></div><nav aria-label="Insights"></nav>
      <div class="hwi-pane"></div><div class="hwi-detail" hidden></div></div></dialog>`;
    const dialog = host.firstElementChild;
    const find = selector => dialog.querySelector(selector);
    const status = find('[role=status]'), nav = find('nav'), pane = find('.hwi-pane'), detail = find('.hwi-detail');
    dialog.addEventListener('close', () => {
      dialog.remove();
      host.hidden = true;
      button.setAttribute('aria-expanded', 'false');
    }, { once: true });
    find('[data-close]').onclick = () => dialog.close();
    dialog.onkeydown = event => event.stopPropagation();
    dialog.showModal();
    let response;
    try {
      response = await api.listSubmissions(assignment.id);
    } catch {
      status.textContent = 'Could not load results. Close Insights and try again.';
      return;
    }
    if (!dialog.open || !dialog.isConnected) return;
    if (!response?.ok) {
      status.textContent = response?.error || 'Open this assignment online first.';
      return;
    }
    const data = insights.analyze(response.submissions || []);
    const groups = data.groups;
    const music = insights.music ? insights.music(assignment, api) :
      { draw: pane => { pane.textContent = 'Music view unavailable. Use Breakdown to review measures.'; } };
    let progressStudents = [];
    const earlierWork = assignments.filter(a => a.classId === assignment.classId &&
      a.type === assignment.type && !a.config?.inClass && a.createdAt < assignment.createdAt).sort((a, b) => b.createdAt - a.createdAt);
    function renderProgress() {
      if (!earlierWork.length) {
        pane.textContent = 'Open a newer assignment to compare it with earlier work of the same type in this class.';
        return;
      }
      pane.innerHTML = `<h3>Progress</h3>
        <label class="hwi-progress-label">Earlier assignment <select data-progress-choice>
        <option value="">Choose an assignment…</option>${earlierWork.map(a =>
          `<option value="${escape(a.id)}">${escape(a.title)} · ${new Date(a.createdAt).toLocaleDateString()}</option>`).join('')}</select></label>
        <div class="hwi-progress-results" aria-live="polite"></div>`;
    }
    async function compareWith(id) {
      const earlier = earlierWork.find(a => String(a.id) === id);
      const el = document.createElement('div');
      find('.hwi-progress-results').replaceChildren(el);
      progressStudents = [];
      if (!earlier) return;
      el.textContent = 'Comparing results…';
      const previous = await api.listSubmissions(earlier.id).catch(() => null);
      if (!el.isConnected) return;
      if (!previous?.ok) {
        el.textContent = previous?.error || 'Could not load results. Connect and choose the assignment again.';
        return;
      }
      const before = insights.analyze(previous.submissions || []);
      const [left, right] = await Promise.all([earlier, assignment].map(a => insights.identifyMusic(a, api)));
      if (!el.isConnected) return;
      const result = insights.compare({ ...earlier, scoreDigest: left }, before, { ...assignment, scoreDigest: right }, data);
      progressStudents = result.students;
      const change = r => `${r.before}% → ${r.after}%`;
      el.innerHTML = `<h4>${escape(earlier.title)} → ${escape(assignment.title)}</h4>
        ${previous.fromCache ? '<p class="small muted">Using saved results for the earlier assignment.</p>' : ''}
        <p class="small muted">Average percentage of accurate notes for the same students, using each student’s latest reliable try. Difficulty may vary.</p>
        ${result.rows.map(r => `<div class="hwi-row"><b>${escape(section(r.part))} (${r.count})</b> ${change(r)}</div>`).join('') || '<p>Group progress needs at least three students with reliable tries on both assignments.</p>'}
        ${result.bars.length ? `<h4>Measures to revisit</h4><p class="small muted">Students with a flagged note in that measure</p>${result.bars.map(b => `<button type="button" class="btn small" data-progress-bar="${b.bar}" data-part="${escape(b.part)}">M. ${b.bar} · ${escape(section(b.part))} · ${change(b)}</button>`).join('')}` :
          !result.sameMusic ? '<p class="small muted">Measure comparisons need the same music available on both assignments.</p>' : ''}
        ${result.rhythms.length ? `<h4>Recurring rhythm issues</h4><p class="small muted">Students with an early, late or missed note in each pattern</p>${result.rhythms.map(r => `<p>${escape(r.label)} · ${change(r)}</p>`).join('')}` : ''}
        ${progressStudents.length ? '<p class="small muted">Stop projecting before showing names.</p><button class="btn small" type="button" data-progress-private aria-expanded="false">Show student progress</button><div class="hwi-progress-people" hidden></div>' : ''}`;
    }
    const first = data.findings[0] || data.strengths[0];
    let part = first?.part || '';
    let bar = first?.bar ?? groups.get('')?.keys().next().value;
    let tab = 'Summary';
    status.textContent = response.fromCache ? 'Offline · Saved results' +
      (response.updatedAt ? ' from ' + new Date(response.updatedAt).toLocaleString() : '') : '';
    status.hidden = !response.fromCache;
    nav.innerHTML = ['Summary', 'Music', 'Breakdown', 'Progress'].map(name =>
      `<button type="button" data-tab="${name}">${name}</button>`).join('');

    function select(nextPart, nextBar) {
      part = nextPart;
      bar = nextBar;
      const stats = groups.get(part)?.get(bar);
      for (const cell of pane.querySelectorAll('[data-bar]')) {
        cell.setAttribute('aria-pressed', String(Number(cell.dataset.bar) === bar && cell.dataset.part === part));
      }
      detail.hidden = false;
      detail.innerHTML = `<h3>${escape(section(part))} · Measure ${bar}</h3>
        ${explanation(stats, part, bar)}
        <div class="hwi-row"><button type="button" class="btn small" data-tab="${tab === 'Music' ? 'Breakdown' : 'Music'}">${tab === 'Music' ? 'Compare sections' : 'See music'}</button>
        ${stats ? `<button type="button" class="btn small" data-private aria-expanded="false">Show students (${stats.total})</button>` : ''}</div>
        ${stats ? '<p class="small muted">Teacher only · Stop projecting before showing names.</p><div class="hwi-people"></div>' : ''}`;
      if (practice) detail.insertAdjacentHTML('beforeend', `<button type="button" class="btn small" data-practice>Practice this measure</button>`);
    }

    function show(name) {
      tab = name;
      for (const item of nav.children) item.setAttribute('aria-pressed', String(item.dataset.tab === tab));
      detail.replaceChildren();
      detail.hidden = true;
      pane.replaceChildren();
      if (tab === 'Summary') pane.innerHTML = insights.report(data, escape);
      else if (tab === 'Progress') renderProgress();
      else if (!groups.size) pane.textContent = 'No reliable measure results yet. Check Summary for details.';
      else {
        if (tab === 'Breakdown') pane.innerHTML = grid(groups, escape);
        else music.draw(pane, part, bar, groups, select);
        select(part, bar);
        if (tab === 'Breakdown') {
          const cell = pane.querySelector('[aria-pressed=true]');
          if (cell) find('.hwi-scroll').scrollLeft = cell.offsetLeft - pane.clientWidth / 2;
        }
      }
      find('.hwi-content').scrollTop = 0;
    }

    dialog.addEventListener('click', event => {
      const target = event.target.closest('button');
      if (!target) return;
      const action = target.dataset;
      if (action.tab) show(action.tab);
      else if (action.bar != null) {
        if (tab === 'Summary') {
          part = action.part;
          bar = Number(action.bar);
          show('Music');
        } else select(action.part, Number(action.bar));
      } else if ('private' in action) {
        const people = find('.hwi-people'), stats = groups.get(part).get(bar);
        const reveal = !people.childElementCount;
        people.innerHTML = reveal ? studentRows(stats, escape) : '';
        target.setAttribute('aria-expanded', String(reveal));
        target.textContent = reveal ? 'Hide students' : `Show students (${stats.total})`;
      } else if ('progressPrivate' in action) {
        const box = find('.hwi-progress-people');
        box.hidden = !box.hidden;
        target.setAttribute('aria-expanded', String(!box.hidden));
        target.textContent = box.hidden ? 'Show student progress' : 'Hide student progress';
        box.innerHTML = box.hidden ? '' : progressStudents.map(s =>
          `<div class="hwi-row"><b>${escape(s.name)}</b><span>${escape(section(s.part))} · ${s.before}% → ${s.after}%</span></div>`).join('');
      } else if (action.progressBar != null) {
        part = action.part; bar = Number(action.progressBar); show('Music');
      } else if ('practice' in action) {
        const selectedBar = bar, selectedPart = part;
        dialog.close(); practice(selectedBar, selectedPart);
      } else if (action.review != null) {
        const { take } = groups.get(part).get(bar).students[Number(action.review)];
        dialog.close();
        review(take);
      }
    });
    dialog.addEventListener('change', event => { if (event.target.matches('[data-progress-choice]')) compareWith(event.target.value); });
    show('Summary');
  }

  Object.assign(insights, { open, shade });
})();
