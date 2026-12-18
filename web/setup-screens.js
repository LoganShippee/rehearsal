'use strict';
// Class setup → Present screens: the grid of class screens and copying from one class to others.
// Press Copy under a screen, tick the classes to copy to and the parts to copy, then Copy (with Undo).
// The copying itself is the same as the Present screen's Copy / paste (clipBuild / clipApply in quick-edit.js),
// in "replace" mode, so the picked classes end up matching. Loaded after setup-class.js.

const SCR_PARTS = [['look', 'Look'], ['plan', 'Plan'], ['tabs', 'Tabs'], ['text', 'Text tab'], ['auto', 'Automatic actions']];
let SCR_COPY = null;   // { from: class id, to: Set of class ids, parts: Set of SCR_PARTS keys } while copying

const scrClasses = n => `${n} ${n === 1 ? 'class' : 'classes'}`;
function scrMeta(c) {
  return `${c.resources.length} ${c.resources.length === 1 ? 'tab' : 'tabs'} · ${c.agenda.length} ${c.agenda.length === 1 ? 'step' : 'steps'}`;
}
function scrGridHTML() {
  return `<div class="scr-grid">${S.classes.map(c => {
    const src = SCR_COPY?.from === c.id, tick = SCR_COPY && !src, on = tick && SCR_COPY.to.has(c.id);
    return `<div class="scr-card${c.id === SEL_CLASS && !SCR_COPY ? ' on' : ''}${src ? ' src' : ''}${on ? ' picked' : ''}" data-scr-card="${esc(c.id)}">
      <button type="button" class="scr-pick" data-action="scr-pick" data-id="${esc(c.id)}" aria-label="${tick ? 'Select' : 'Edit'} ${esc(c.name)}">${scScreenHTML(c)}</button>
      <div class="scr-foot">
        <span class="scr-ttl">${tick ? `<label class="chk"><input type="checkbox" data-action-change="scr-to" data-id="${esc(c.id)}" ${on ? 'checked' : ''}> <b data-scr-cname>${esc(c.name)}</b></label>` : `<b data-scr-cname>${esc(c.name)}</b>`}
          <span class="small muted">${scrMeta(c)}</span></span>
        ${!SCR_COPY ? `<button type="button" class="scr-copy" data-action="scr-copy" data-id="${esc(c.id)}" title="Copy to other classes" aria-label="Copy ${esc(c.name)} to other classes">${IC('ico:clip')} Copy</button>` : src ? '<span class="setup-badge">Copying from</span>' : ''}
      </div></div>`;
  }).join('')}</div>`;
}
function scrBarInner() {
  const from = S.classes.find(c => c.id === SCR_COPY.from), n = SCR_COPY.to.size, ok = n && SCR_COPY.parts.size;
  return `<span>Copy <b>${esc(from.name)}</b>’s</span>
    ${SCR_PARTS.map(([k, l]) => `<button type="button" class="scr-part${SCR_COPY.parts.has(k) ? ' on' : ''}" aria-pressed="${SCR_COPY.parts.has(k)}" data-action="scr-part" data-k="${k}">${l}</button>`).join('')}
    <span>to ${n ? scrClasses(n) : 'the classes you tick'}</span>
    <span class="grow"></span>
    <button type="button" class="scr-bar-cancel" data-action="scr-cancel">Cancel</button>
    <button type="button" class="scr-apply" data-action="scr-apply" ${ok ? '' : 'disabled'}>${ok ? `Copy to ${scrClasses(n)}` : 'Copy'}</button>`;
}
function scrBarHTML() {
  if (SCR_COPY && !S.classes.some(c => c.id === SCR_COPY.from)) SCR_COPY = null;
  return SCR_COPY ? `<div class="scr-bar" id="scr-bar" role="region" aria-label="Copy to other classes">${scrBarInner()}</div>` : '';
}
// Ticking classes and parts updates the bar and cards in place (no redraw of the editor below).
function scrSync() {
  const bar = $('#scr-bar'); if (bar) bar.innerHTML = scrBarInner();
  document.querySelectorAll('[data-scr-card]').forEach(card => card.classList.toggle('picked', !!SCR_COPY?.to.has(card.dataset.scrCard)));
}

// Copies the chosen parts of `from` onto each target, replacing what's there. An empty part empties it too.
function scrApplyTo(from, targets, parts) {
  const sel = { cls: from.id, tabs: new Set(parts.has('tabs') ? from.resources.map(r => r.id) : []), agenda: parts.has('plan'), warmup: parts.has('text'), automations: parts.has('auto'), look: parts.has('look'), progress: false, screenNotes: false, side: false };
  const c = clipBuild(from, sel);
  for (const t of targets) {
    if (parts.has('tabs') && !c.tabs.length) { t.resources = []; t.groups = []; }
    if (parts.has('plan') && !c.agenda) t.agenda = [];
    if (parts.has('text') && c.warmup == null) { t.warmup = ''; delete t.board; delete t.boardFor; delete t.boardImgs; }
    if (parts.has('auto') && !c.automations) t.automations = [];
    clipApply(t, c, () => 'replace');
    if (parts.has('plan')) t.sideProgress = !!from.sideProgress;
    if (parts.has('text')) t.hideWarmup = !!from.hideWarmup;
  }
}

Object.assign(A, {
  'scr-pick': el => {
    const id = el.dataset.id;
    if (SCR_COPY) {
      if (id === SCR_COPY.from) return;
      SCR_COPY.to.has(id) ? SCR_COPY.to.delete(id) : SCR_COPY.to.add(id);
      const box = el.closest('.scr-card')?.querySelector('input[type="checkbox"]'); if (box) box.checked = SCR_COPY.to.has(id);
      return scrSync();
    }
    SEL_CLASS = id; renderEditor();
    document.querySelector('.scr-qe-h')?.scrollIntoView({ block: 'start' });
  },
  'scr-copy': el => { SCR_COPY = { from: el.dataset.id, to: new Set(), parts: new Set(['look']) }; renderEditor(); },
  'scr-cancel': () => { SCR_COPY = null; renderEditor(); },
  'scr-part': el => { const k = el.dataset.k; SCR_COPY.parts.has(k) ? SCR_COPY.parts.delete(k) : SCR_COPY.parts.add(k); scrSync(); },
  'scr-apply': () => {
    const from = S.classes.find(c => c.id === SCR_COPY?.from); if (!from) return;
    const targets = S.classes.filter(c => SCR_COPY.to.has(c.id) && c.id !== from.id), parts = new Set(SCR_COPY.parts);
    if (!targets.length || !parts.size) return;
    const before = targets.map(c => JSON.parse(JSON.stringify(c)));
    scrApplyTo(from, targets, parts);
    SCR_COPY = null; save(); P.stageKey = P.sideKey = P.layoutKey = ''; renderEditor();
    const what = SCR_PARTS.filter(([k]) => parts.has(k)).map(([, l]) => l.toLowerCase()).join(', ');
    undoToast(`Copied ${from.name}’s ${what} to ${scrClasses(targets.length)}.`, () => {
      for (const old of before) { const i = S.classes.findIndex(c => c.id === old.id); if (i >= 0) S.classes[i] = old; }
      save(); P.stageKey = P.sideKey = P.layoutKey = ''; renderEditor();
    });
  },
});
Object.assign(CHANGE, {
  'scr-to': el => { if (!SCR_COPY) return; el.checked ? SCR_COPY.to.add(el.dataset.id) : SCR_COPY.to.delete(el.dataset.id); scrSync(); },
});
