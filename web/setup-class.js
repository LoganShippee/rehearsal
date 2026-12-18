'use strict';
// App settings → Classes: one page per class, in the order a class runs (name, today's plan, tabs on the
// screen, Text tab), with Look, Automatic actions and Students folded underneath, and a live preview of
// the class screen beside it. Library files are added from "Tabs on the screen" (loaded after editor.js).

const SC_OPEN = new Set();   // folded sections the teacher opened, kept while the app is open

function scPlanHTML(cls, base) {
  const totalMin = cls.agenda.reduce((s, a) => s + (Number(a.min) || 0), 0);
  return `<div class="card"><div class="card-head"><h2>Today’s plan</h2>${totalMin ? `<span class="setup-badge">${totalMin} min</span>` : ''}<span class="grow"></span><button class="btn small ic-btn" data-action="agenda-add">${IC('ico:plus')} Step</button></div>
    <p class="desc">These steps show on the side of the screen. Add minutes and the plan moves on by itself during class; leave them blank to move it yourself.</p>
    ${cls.agenda.map((a, k) => `<div class="agenda-row"><span class="muted">${k + 1}.</span><input data-bind="${base}.agenda.${k}.text" value="${esc(a.text)}" placeholder="Step"><input type="number" min="0" data-type="num" data-bind="${base}.agenda.${k}.min" value="${a.min || ''}" placeholder="—"><span class="muted small">min</span><button class="iconbtn" data-action="agenda-del" data-k="${k}" aria-label="Remove step">${IC('ico:close')}</button></div>`).join('') || '<div class="empty">No steps yet. Press ＋ Step to add one.</div>'}
    <label class="chk sc-chk"><input type="checkbox" data-bind="${base}.sideProgress" ${cls.sideProgress ? 'checked' : ''}> Also show the Progress tracker on the side</label>
  </div>`;
}

function scResPill(r) {
  if (r.filesBrowser) return `<span class="pill">${IC('ico:folder')} Files browser</span>`;
  if (r.widget) return `<span class="pill">${IC(WIDGETS[r.widget.kind].icon)} ${WIDGETS[r.widget.kind].title}</span>`;
  if (r.music) return `<span class="pill">${IC(kindIcon(r.music.kind))} ${r.music.kind === 'tuner' ? 'Tuner & drone' : 'Metronome'}</span>`;
  if (r.sight) return `<span class="pill">${IC('ico:sight')} Sight reading (${r.sight.mode})</span>`;
  if (r.score) return `<span class="pill">${IC('ico:score')} ${esc(r.score.name || S.files[r.score.fileId]?.name || 'Score')}</span>`;
  return `<span class="pill">${esc(S.files[r.fileId]?.name || 'missing file')}</span>`;
}

function scTabsHTML(cls, base) {
  return `<div class="card"><div class="card-head"><h2>Tabs on the screen</h2><span class="grow"></span>
      ${IS_NATIVE ? '<button class="btn small" data-action="drive-browse">Google Drive…</button>' : ''}
      <button class="btn small ic-btn" data-action="res-add-url">${IC('ico:plus')} Link</button>
      <button class="btn small ic-btn" data-action="res-add-file">${IC('ico:plus')} File</button>
      <button class="btn small ic-btn" data-action="tab" data-tab="library">${IC('ico:folder')} From Library</button></div>
    <p class="desc">Slides, Docs, YouTube, any web page, or a PDF, picture, video or sound from your ${DEVICE}. Each one is a tab on the Present screen.</p>
    ${cls.resources.map((r, k) => `<div class="res-item"><span class="res-ico" style="font-size:18px">${resIcon(r) === '-' ? '' : IC(resIcon(r))}</span>
      <div class="row" style="gap:6px"><input class="grow" data-bind="${base}.resources.${k}.title" value="${esc(r.title)}" placeholder="Title">
      ${r.url != null && !r.filesBrowser && !r.widget && !r.music && !r.sight && !r.score ? `<input class="grow" data-bind="${base}.resources.${k}.url" value="${esc(r.url)}" placeholder="https://…" style="flex:2">` : scResPill(r)}
      ${resKind(r) === 'slides' || resKind(r) === 'doc' ? `<select data-bind="${base}.resources.${k}.mode" title="How it appears"><option value="embed" ${r.mode !== 'edit' ? 'selected' : ''}>Presenter view</option><option value="edit" ${r.mode === 'edit' ? 'selected' : ''}>Editor view</option></select>` : ''}</div>
      <span class="row" style="gap:2px"><button class="iconbtn" data-action="res-move" data-k="${k}" data-d="-1" aria-label="Move up">${IC('ico:up')}</button><button class="iconbtn" data-action="res-move" data-k="${k}" data-d="1" aria-label="Move down">${IC('ico:down')}</button><button class="iconbtn" data-action="res-del" data-k="${k}" aria-label="Remove tab">${IC('ico:close')}</button></span></div>`).join('') || '<div class="empty">No tabs yet.</div>'}
  </div>
  <div class="card"><h2>Text tab</h2><p class="desc">Shown big when no other tab is picked. You can also type and format it right on the Present screen.</p>
    <label class="chk sc-chk sc-chk-top"><input type="checkbox" data-bind="${base}.hideWarmup" ${cls.hideWarmup ? 'checked' : ''}> Hide the Text tab for this class</label>
    <textarea rows="3" data-bind="${base}.warmup" placeholder="What do you notice? What do you wonder?">${esc(cls.warmup)}</textarea></div>`;
}

// Look: the same controls as before, now inside a folded section
function scLookHTML(cls, base) {
  const th = cls.theme;
  const dim = th.dim ?? 0.25, panel = th.panel ?? 0.1, sideFont = th.sideFont ?? 1, sidePanel = th.sidePanel ?? panel;
  return `<div class="themes">${THEMES.map((t, k) => `<span class="theme-chip ${t.bg === th.bg && t.accent === th.accent ? 'on' : ''}" style="background:${t.bg};color:${t.text}" data-action="theme" data-k="${k}">${t.name} <span style="color:${t.accent}">●</span></span>`).join('')}</div>
    ${window.LOOKS?.rowHTML(cls) || ''}
    <div class="lp-bgs" style="margin-top:10px"><span class="lp-lbl">Rehearsal backgrounds</span>${BACKGROUNDS.map(([k, n]) => `<button type="button" class="lp-bg ${th.image === 'bg:' + k ? 'on' : ''}" data-action="theme-bg" data-bg="${k}" title="${n}" aria-label="${n}" style="background-image:url(backgrounds/${k}.svg)"></button>`).join('')}</div>
    <div class="sc-sub">Fine-tune colors, picture and panels</div>
    <div class="row">
      <label class="fld"><span>Background</span><input type="color" data-bind="${base}.theme.bg" data-rerender value="${th.bg}"></label>
      <label class="fld"><span>Accent</span><input type="color" data-bind="${base}.theme.accent" data-rerender value="${th.accent}"></label>
      <label class="fld"><span>Text</span><input type="color" data-bind="${base}.theme.text" data-rerender value="${th.text || '#ffffff'}"></label>
      <label class="fld"><span>Class title</span><input type="color" data-bind="${base}.theme.titleText" data-rerender value="${th.titleText || th.text || '#ffffff'}"></label>
      <label class="fld"><span>Clock</span><input type="color" data-bind="${base}.theme.clockText" data-rerender value="${th.clockText || th.text || '#ffffff'}"></label>
      ${th.titleText || th.clockText ? `<button class="btn small" data-action="theme-text-reset" style="align-self:flex-end">Match text</button>` : ''}
    </div>
    <div class="row" style="margin-top:10px">
      <label class="fld grow"><span>Picture link (optional)</span><input data-bind="${base}.theme.image" data-rerender value="${esc(th.image && !th.image.startsWith('file:') && !th.image.startsWith('bg:') ? th.image : '')}" placeholder="https://…"></label>
      <button class="btn small" data-action="theme-image" style="align-self:flex-end">Use a picture…</button>
      ${th.image ? `<button class="btn small" data-action="theme-image-clear" style="align-self:flex-end">Remove picture</button>` : ''}
    </div>
    <div class="setup-sliders">
      <label class="setup-slider-row"><span>Dim background</span><input type="range" min="0" max="0.85" step="0.05" data-action-input="ed-theme-num" data-k="dim" value="${dim}"><b>${Math.round(dim * 100)}%</b></label>
      <label class="setup-slider-row"><span>Panel background</span><input type="range" min="0" max="1" step="0.05" data-action-input="ed-theme-num" data-k="panel" value="${panel}"><b>${Math.round(panel * 100)}%</b></label>
      <label class="chk" style="margin-top:4px"><input type="checkbox" data-action-change="ed-side-link" ${th.sideLinked !== false ? 'checked' : ''}> Side panel matches the other panels</label>
      ${th.sideLinked === false ? `
        <label class="setup-slider-row"><span>Side panel text size</span><input type="range" min="0.6" max="2" step="0.05" data-action-input="ed-theme-num" data-k="sideFont" value="${sideFont}"><b>${Math.round(sideFont * 100)}%</b></label>
        <label class="setup-slider-row"><span>Side panel background</span><input type="range" min="0" max="1" step="0.05" data-action-input="ed-theme-num" data-k="sidePanel" value="${sidePanel}"><b>${Math.round(sidePanel * 100)}%</b></label>` : ''}
      <div class="small muted">Dimming darkens the picture; a more solid panel makes the plan and tabs easier to read.</div>
    </div>`;
}

// What each folded row says while it's closed
function scLookName(th) {
  const t = THEMES.find(x => x.bg === th.bg && x.accent === th.accent);
  const bg = th.image?.startsWith('bg:') ? BACKGROUNDS.find(b => b[0] === th.image.slice(3))?.[1] : th.image ? 'your picture' : '';
  return [t ? t.name : 'Custom colors', bg].filter(Boolean).join(' · ');
}
function scAutoSummary(cls) {
  const on = cls.automations.filter(a => a.enabled !== false).length;
  return !cls.automations.length ? 'None' : on ? `${on} on` : 'Off';
}

function scFold(key, title, summary, body) {
  return `<details class="sc-fold" data-sc-fold="${key}" ${SC_OPEN.has(key) ? 'open' : ''}>
    <summary><span class="sc-fold-t">${title}</span><span class="sc-fold-s">${summary}</span></summary>
    <div class="sc-fold-body">${body}</div></details>`;
}

function scOverview(cls) {
  const count = cls.agenda.length;
  return scFold('overview', 'Class overview', `Today · ${count} ${count === 1 ? 'activity' : 'activities'}`, `
    <div class="row">
      <button class="btn primary" data-action="class-preview">Open classroom</button>
      <button class="btn" data-action="paste-open" data-mode="type">Set up classes and times</button>
    </div>
    <h3>Homework</h3><div data-sc-homework="${esc(cls.id)}"></div>`);
}

// Only fetch Homework when the teacher opens this section. Links belong to this device and account.
async function scLoadHomework(host) {
  const api = window.HW_TEACHER_API;
  const token = api?.getToken?.();
  const current = () => host.isConnected && api?.getToken?.() === token;
  function action(label, goal, parent = host, id, assignment) {
    const button = document.createElement('button');
    button.className = 'btn small';
    button.textContent = label;
    button.onclick = () => {
      if (!current()) return scLoadHomework(host);
      window.HW_TEACHER.openSetupGoal(goal, id, assignment?.value);
    };
    parent.appendChild(button);
  }
  host.textContent = '';
  if (!token) {
    action('Create assignment', 'assign');
    action('Sign in to Homework', 'setup');
    return;
  }
  host.textContent = 'Loading Homework…';
  const [me, list] = await Promise.all([api.getMe(), api.listClasses(false)]).catch(() => []);
  if (!current()) return;
  const classes = list?.classes?.filter(c => !c.archivedAt);
  if (!me?.teacher?.id || !classes?.length) {
    host.textContent = me?.ok && list?.ok ? 'No Homework classes yet. ' : 'Homework unavailable. ';
    action('Open Homework', 'setup');
    return;
  }
  const key = ['rehearsal-homework-link', api.getApiBase(), me.teacher.id, host.dataset.scHomework].join(':');
  host.innerHTML = `<label class="fld"><span>Linked Homework class on this device</span>
    <select><option value="">Choose a class…</option></select></label><div class="row"></div>`;
  const select = host.querySelector('select'), row = host.querySelector('.row');
  for (const c of classes) select.add(new Option(c.name, c.id));
  try { select.value = localStorage.getItem(key) || ''; } catch { }
  if (!select.value) select.selectedIndex = 0;
  async function show() {
    const cls = classes.find(c => c.id === select.value);
    row.textContent = '';
    if (!cls) return action('Open Homework', 'setup', row);
    const info = document.createElement('span');
    row.appendChild(info);
    info.textContent = `${Number(cls.studentCount || 0)} students`;
    action('Manage students', 'students', row, cls.id);
    action('Create assignment', 'assign', row, cls.id);
    action('Assignments', 'assignments', row, cls.id);
    const result = await api.listAssignments(cls.id, false).catch(() => null);
    if (!current() || !info.isConnected) return;
    if (!result?.ok) { info.textContent += ' · Assignments unavailable'; return; }
    const active = result.assignments.filter(a => a.published && !a.archivedAt);
    info.textContent += ` · ${active.length} published`;
    const reports = active.filter(a => ['score', 'sight'].includes(a.type) && !a.config?.practiceGoal?.goalMinutes);
    if (!reports.length) return;
    const picker = document.createElement('select');
    picker.setAttribute('aria-label', 'Assignment for Insights');
    for (const a of reports) picker.add(new Option(a.title, a.id));
    row.appendChild(picker);
    action('View Insights', 'assignments', row, cls.id, picker);
  }
  select.onchange = () => {
    if (!current()) return scLoadHomework(host);
    try { select.value ? localStorage.setItem(key, select.value) : localStorage.removeItem(key); } catch { }
    show();
  };
  show();
}

function scStudentsHTML(cls, base) {
  return `<div class="card-head"><p class="desc" style="margin:0">One name per line, for the name picker and group maker.</p><span class="grow"></span>
      <button class="btn small" data-action="tab" data-tab="homework">${IC('ico:users')} Homework roster →</button></div>
    <textarea rows="6" data-type="lines" data-bind="${base}.roster" placeholder="Avery&#10;Jordan&#10;…">${esc(cls.roster.join('\n'))}</textarea>`;
}

// ---------- live preview: a small copy of the class's Present screen
function scScreenHTML(cls) {
  const th = cls.theme, dim = th.dim ?? 0.25, panel = th.panel;
  const img = th.image ? `background-image:linear-gradient(rgba(0,0,0,${dim}),rgba(0,0,0,${dim})),url('${esc(themeImgURL(th.image))}');` : '';
  const cardBg = a => a != null ? hexA(th.bg, a) : `color-mix(in srgb, ${th.text || '#fff'} 9%, transparent)`;
  const pane = `background:${cardBg(panel)}`;
  const sidePanel = th.sideLinked === false ? (th.sidePanel ?? panel ?? 0.1) : panel;
  const sideFont = th.sideLinked === false ? (th.sideFont ?? 1) : 1;
  const sideStyle = `background:${cardBg(sidePanel)}${sideFont !== 1 ? `;font-size:${(sideFont * 100).toFixed(0)}%` : ''}`;
  const steps = cls.agenda.slice(0, 5).map((a, k) => `<div class="sc-step ${k === 0 ? 'on' : ''}" ${k === 0 ? `style="background:${th.accent};color:${th.bg}"` : ''}>${esc(a.text || 'Step')}</div>`).join('') || '<div class="sc-step sc-dim">No steps yet</div>';
  const tabs = [...(cls.hideWarmup ? [] : ['Text']), ...cls.resources.map(r => r.title || 'Tab')];
  const text = String(cls.warmup || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').trim();
  const stage = cls.hideWarmup ? esc(cls.resources[0]?.title || '') : esc(text.slice(0, 140));
  const clock = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `<div class="sc-screen" style="background-color:${th.bg};color:${th.text || '#fff'};${img}">
    <div class="sc-top"><b style="color:${th.titleText || th.text || '#fff'}">${esc(cls.name)}</b>${cls.subtitle ? `<span>${esc(cls.subtitle)}</span>` : ''}<span class="grow"></span><b style="color:${th.clockText || th.text || '#fff'}">${esc(clock)}</b></div>
    <div class="sc-body"><div class="sc-side" style="${sideStyle}">${steps}</div>
      <div class="sc-stage" style="${pane}">${tabs.length ? `<div class="sc-tabs">${tabs.slice(0, 4).map((t, k) => `<span ${k === 0 ? `style="border-color:${th.accent}"` : ''}>${esc(t)}</span>`).join('')}</div>` : ''}<div class="sc-text">${stage}</div></div></div>
  </div>`;
}
function scPreviewHTML(cls) {
  return `<aside class="sc-prev"><div class="sc-prev-h">Live preview</div>
    <div id="sc-screen-box">${scScreenHTML(cls)}</div>
    <p class="small muted">Changes show here right away.</p>
    <button class="btn small" data-action="class-preview">${IC('ico:play')} Preview on screen</button></aside>`;
}

function classesTab() {
  if (!SEL_CLASS || !S.classes.find(c => c.id === SEL_CLASS)) SEL_CLASS = S.classes[0]?.id || null;
  const cls = S.classes.find(c => c.id === SEL_CLASS);
  const list = `<div class="card setup-cls-sidebar"><div class="card-head"><h3>Classes</h3><span class="grow"></span><button class="btn small ic-btn" data-action="class-add">${IC('ico:plus')} Add</button></div>
    <div class="list">${S.classes.map(c => `<div class="list-item setup-cls-item ${c.id === SEL_CLASS ? 'on' : ''}" data-action="class-sel" data-id="${c.id}"><span class="swatch" style="background:${c.theme.bg}"></span><span class="grow setup-cls-info"><b>${esc(c.name)}</b>${c.subtitle ? `<span class="small muted">${esc(c.subtitle)}</span>` : ''}<span class="setup-meta-pill">${c.resources.length} ${c.resources.length === 1 ? 'tab' : 'tabs'} · ${c.agenda.length} ${c.agenda.length === 1 ? 'step' : 'steps'}</span></span></div>`).join('') || '<div class="empty">No classes yet.</div>'}</div></div>`;
  if (!cls) return `<div class="split">${list}<div class="card"><div class="empty sp-start"><b>Add your classes</b>
    <p>Enter classes one at a time or paste a list to build your bell schedule.</p>
    <div class="row"><button class="btn primary" data-action="paste-open" data-mode="type">Add classes and times</button><button class="btn" data-action="class-add">Add a class without times</button></div></div></div></div>`;
  const i = S.classes.indexOf(cls), base = `classes.${i}`, th = cls.theme;
  const students = cls.roster.length ? `${cls.roster.length} ${cls.roster.length === 1 ? 'name' : 'names'}` : 'None yet';
  const detail = `<div class="setup-cls-detail">
    <div class="card setup-cls-head"><div class="setup-cls-head-top">
      <span class="swatch setup-cls-dot" style="background:${th.bg};box-shadow:0 0 0 2px ${th.accent}"></span>
      <div class="row grow setup-cls-fields">
        <label class="fld grow"><span>Class name</span><input data-bind="${base}.name" data-rerender-blur value="${esc(cls.name)}"></label>
        <label class="fld grow"><span>Second line (period, room…)</span><input data-bind="${base}.subtitle" value="${esc(cls.subtitle)}"></label>
      </div>
      <div class="setup-cls-acts"><details class="setup-overflow">
        <summary class="btn small" title="More class actions" aria-label="More class actions">⋯</summary>
        <div class="setup-overflow-menu">
          <button type="button" data-action="clip-open">${IC('ico:clip')} Copy / paste</button>
          <button type="button" data-action="icons-open">${IC('ico:icons')} Icons</button>
          <button type="button" data-action="class-dup">Duplicate class</button>
          <button type="button" class="danger" data-action="class-del">${IC('ico:trash')} Delete class</button>
        </div></details></div>
    </div></div>
    <div class="sc-folds">${scOverview(cls)}</div>
    ${scPlanHTML(cls, base)}
    ${scTabsHTML(cls, base)}
    <div class="sc-folds">
      ${scFold('look', 'Look: colors and background', esc(scLookName(th)), scLookHTML(cls, base))}
      ${scFold('auto', 'Automatic actions', scAutoSummary(cls), timelineCard(cls, i))}
      ${scFold('students', 'Students', students, scStudentsHTML(cls, base))}
    </div>
  </div>`;
  return `<div class="split sc-split">${list}<div class="sc-main">${detail}${scPreviewHTML(cls)}</div></div>`;
}

// The preview follows typing, ticking and sliding without rebuilding the page (which would lose focus).
let scQueued = false;
function scRefreshPreview() {
  if (scQueued) return; scQueued = true;
  requestAnimationFrame(() => {
    scQueued = false;
    const cls = S.classes.find(c => c.id === SEL_CLASS);
    if (!cls || VIEW !== 'edit' || TAB !== 'classes') return;
    const box = $('#sc-screen-box');
    if (box) box.innerHTML = scScreenHTML(cls);
    const stSum = document.querySelector('.sc-fold[data-sc-fold="students"] .sc-fold-s');
    if (stSum) stSum.textContent = cls.roster.length ? `${cls.roster.length} ${cls.roster.length === 1 ? 'name' : 'names'}` : 'None yet';
  });
}
document.addEventListener('input', e => { if (e.target.closest?.('.sc-main')) scRefreshPreview(); });
document.addEventListener('change', e => { if (e.target.closest?.('.sc-main')) scRefreshPreview(); });
// remember which folded sections are open across re-renders ('toggle' doesn't bubble, so listen while it travels down)
document.addEventListener('toggle', e => {
  const k = e.target.dataset?.scFold; if (!k) return;
  e.target.open ? SC_OPEN.add(k) : SC_OPEN.delete(k);
  if (k === 'overview' && e.target.open) scLoadHomework(e.target.querySelector('[data-sc-homework]'));
}, true);

// Library → "Add as a tab" puts a stored file on the class you were editing, then goes back to it.
Object.assign(A, {
  'lib-use': el => {
    const id = el.dataset.id, cls = S.classes.find(c => c.id === SEL_CLASS) || S.classes[0], f = S.files[id];
    if (!cls || !f) return;
    SEL_CLASS = cls.id;
    const cleanTitle = (f.name || 'File').replace(/\.[^.]+$/, '');
    if (cls.resources.some(r => r.fileId === id || r.score?.fileId === id)) {
      TAB = 'classes'; renderEditor();
      toast(`“${cleanTitle}” is already a tab in ${cls.name}.`);
      return;
    }
    const isScore = typeof fbCategoryOf === 'function' && fbCategoryOf(id, f) === 'score';
    cls.resources.push(isScore ? { id: uid(), title: cleanTitle, score: { fileId: id, name: f.name } } : { id: uid(), title: cleanTitle, fileId: id });
    save(); TAB = 'classes'; renderEditor();
    toast(`Added “${cleanTitle}” as a tab in ${cls.name}.`);
  },
});
