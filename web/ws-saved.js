'use strict';
/* Saved questions for the worksheet builder: the teacher's own questions kept in named folders, so they can be
   reused on later worksheets. Kept with the builder's drafts (ws-library.js): on this device, and on the
   teacher's account when signed in to Online Homework.
   WS.saved.paletteHTML() draws the folders in the builder's Add menu, WS.saved.formHTML() the "Save to a folder"
   row on a question card, and WS.saved.act() handles their buttons. */
var WS = globalThis.WS || (globalThis.WS = {});

WS.saved = (() => {
  const MAX_FOLDERS = 40, MAX_QS = 200, MAX_NAME = 60;
  const esc = s => WS.esc(s);
  const TYPE_TAG = { choice: 'MCQ', noteName: 'Note', text: 'Text' };
  let editAt = null, moveAt = null;   // { fId, j } for inline prompt edit or move-to-folder
  // Only the parts that make up the question, so the saved copy has nothing tied to one worksheet.
  const FIELDS = ['type', 'points', 'prompt', 'options', 'answer', 'accept', 'notation', 'symbols'];

  // Anything that isn't a proper folder is left out by the library, so a damaged copy can't blank the builder.
  const load = () => ({ folders: WS.library.folders().map(f => Object.assign(f, { name: cleanName(f.name) || 'Folder' })) });
  // Each change saves just the folder it touched (or deletes it), so edits on two devices don't undo each other.
  const store = f => WS.library.putFolder(f);
  const copyOf = b => JSON.parse(JSON.stringify(FIELDS.reduce((o, k) => (b[k] !== undefined && (o[k] = b[k]), o), {})));
  const cleanName = s => String(s || '').trim().replace(/\s+/g, ' ').slice(0, MAX_NAME);
  const qBadge = q => (TYPE_TAG[q.type] || 'Q') + (q.notation || q.symbols ? ' ♪' : '');
  const qMatches = (q, qStr) => ((q.prompt || '') + ' ' + (q.type === 'choice' ? (q.options || []).join(' ') : (q.answer || ''))).toLowerCase().includes(qStr);

  // The folders in the Add menu: each opens to its questions; a click adds one, "Add all" adds the folder.
  function paletteHTML(open, query = '') {
    const d = load(), qStr = String(query || '').trim().toLowerCase();
    if (!d.folders.length) return '';
    const vis = d.folders.map(f => {
      const fMatch = !qStr || f.name.toLowerCase().includes(qStr);
      const items = f.qs.map((q, j) => ({ q, j })).filter(x => fMatch || qMatches(x.q, qStr));
      return { f, items };
    }).filter(x => !qStr || x.items.length || x.f.name.toLowerCase().includes(qStr));
    if (!vis.length) return '';
    const same = (a, f, j) => a && String(a.fId) === String(f.id) && a.j === j;
    const rowHTML = (f, q, j) => {
      const editing = same(editAt, f, j), moving = same(moveAt, f, j);
      const btns = `<button type="button" class="wb-ic" data-a="sv-edit" data-f="${f.id}" data-j="${j}" aria-label="Edit saved question" title="Edit prompt">✎</button>` +
        (d.folders.length > 1 ? `<button type="button" class="wb-ic" data-a="sv-move" data-f="${f.id}" data-j="${j}" aria-label="Move to folder" title="Move to folder">⇄</button>` : '') +
        `<button type="button" class="wb-ic danger" data-a="sv-del" data-f="${f.id}" data-j="${j}" aria-label="Remove from folder" title="Remove from folder">✕</button>`;
      const sub = editing
        ? `<div class="wb-sq-inline"><input type="text" data-sved="prompt" value="${esc(q.prompt || '')}" placeholder="Question text"><div class="wb-sq-acts"><button type="button" class="ws-btn primary" data-a="sv-edit-save" data-f="${f.id}" data-j="${j}">Save</button><button type="button" class="wb-link" data-a="sv-inline-cancel">Cancel</button></div></div>`
        : moving
          ? `<div class="wb-sq-inline"><select data-svmv="${f.id}:${j}">${d.folders.filter(x => String(x.id) !== String(f.id)).map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select><div class="wb-sq-acts"><button type="button" class="ws-btn primary" data-a="sv-move-go" data-f="${f.id}" data-j="${j}">Move</button><button type="button" class="wb-link" data-a="sv-inline-cancel">Cancel</button></div></div>`
          : '';
      return `<div class="wb-sq"><button type="button" class="wb-sq-add" data-a="sv-add" data-f="${f.id}" data-j="${j}" title="${esc(WS.show(q.prompt))}">+ ${esc(WS.show(q.prompt))} <span class="wb-sq-tag">${esc(qBadge(q))}</span></button>${btns}</div>${sub}`;
    };
    return `<details class="wb-group wb-saved" data-grp="saved"${open.has('saved') || qStr ? ' open' : ''}><summary>My saved questions <span>${d.folders.length}</span></summary>
      ${vis.map(({ f, items }) => `<details class="wb-folder" data-grp="f${f.id}"${open.has('f' + f.id) || qStr ? ' open' : ''}><summary>📁 ${esc(f.name)} <span>${f.qs.length}</span></summary>
        ${items.map(({ q, j }) => rowHTML(f, q, j)).join('') || '<div class="wb-hint">Empty folder.</div>'}
        <div class="wb-folder-tools">${f.qs.length > 1 && !qStr ? `<button type="button" class="wb-link" data-a="sv-all" data-f="${f.id}">Add all ${f.qs.length}</button>` : ''}<button type="button" class="wb-link" data-a="sv-rename" data-f="${f.id}">Rename</button><button type="button" class="wb-link danger" data-a="sv-rmf" data-f="${f.id}">Delete folder</button></div>
      </details>`).join('')}</details>`;
  }

  // The row under a question card's title while the teacher picks a folder to save it in.
  function formHTML(i) {
    const d = load();
    const pick = d.folders.length ? `<select data-svf="${i}">${d.folders.map(f => `<option value="${f.id}">${esc(f.name)}</option>`).join('')}<option value="">New folder…</option></select>` : '';
    return `<div class="wb-saveto"><span>Save to</span>${pick}<input type="text" data-svn="${i}" placeholder="New folder name" maxlength="${MAX_NAME}"${d.folders.length ? ' hidden' : ''}>
      <button type="button" class="ws-btn primary" data-a="sv-save" data-i="${i}">Save</button><button type="button" class="wb-link" data-a="sv-cancel">Cancel</button></div>`;
  }

  const folder = (d, id) => d.folders.find(f => String(f.id) === String(id));

  // The folder menu shows the name box only for "New folder…".
  function onPick(el, host) {
    const box = host.querySelector(`[data-svn="${el.dataset.svf}"]`);
    if (box) { box.hidden = el.value !== ''; if (!box.hidden) box.focus(); }
  }

  /* Handles the saved-question buttons. api = { block(i), add(question), addAll(questions), msg(text, bad), render(), cancel() }.
     Returns true when the button was one of these. */
  function act(a, t, host, api) {
    if (!a.startsWith('sv-')) return false;
    const d = load(), f = folder(d, t.dataset.f), j = Number(t.dataset.j);
    if (a === 'sv-save') {
      const i = Number(t.dataset.i), b = api.block(i);
      if (!b || !String(b.prompt || '').trim()) { api.msg('Type the question before saving it.', true); return true; }
      const sel = host.querySelector(`[data-svf="${i}"]`), name = cleanName(host.querySelector(`[data-svn="${i}"]`)?.value);
      let to = sel && sel.value !== '' ? folder(d, sel.value) : null;
      if (!to) {
        if (!name) { api.msg('Give the new folder a name.', true); return true; }
        to = d.folders.find(x => x.name.toLowerCase() === name.toLowerCase());
        if (!to) {
          if (d.folders.length >= MAX_FOLDERS) { api.msg(`You can have up to ${MAX_FOLDERS} folders.`, true); return true; }
          to = { id: WS.library.newId('f'), name, qs: [] }; d.folders.push(to);
        }
      }
      if (to.qs.length >= MAX_QS) { api.msg(`A folder holds up to ${MAX_QS} questions.`, true); return true; }
      to.qs.push(copyOf(b));
      if (!store(to)) { api.msg('Could not save here. This device may be out of space.', true); return true; }
      api.cancel(); api.render(); api.msg(`Saved to "${to.name}".`);
    } else if (a === 'sv-cancel') { api.cancel(); api.render(); }
    else if (a === 'sv-inline-cancel') { editAt = moveAt = null; api.render(); }
    else if (!f) return true;                      // the folder is gone (deleted in another tab)
    else if (a === 'sv-add' && f.qs[j]) api.add(copyOf(f.qs[j]));
    else if (a === 'sv-all') { api.addAll(f.qs.map(copyOf)); api.msg(`Added ${f.qs.length} questions from "${f.name}".`); }
    else if (a === 'sv-edit' && f.qs[j]) { editAt = { fId: f.id, j }; moveAt = null; api.render(); host.querySelector('[data-sved="prompt"]')?.focus(); }
    else if (a === 'sv-edit-save' && f.qs[j]) {
      const p = String(host.querySelector('[data-sved="prompt"]')?.value || '').trim();
      if (!p) { api.msg('Type the question before saving it.', true); return true; }
      f.qs[j].prompt = p; editAt = null; store(f); api.render(); api.msg('Updated saved question.');
    } else if (a === 'sv-move' && f.qs[j]) { moveAt = { fId: f.id, j }; editAt = null; api.render(); }
    else if (a === 'sv-move-go' && f.qs[j]) {
      const sel = host.querySelector(`[data-svmv="${f.id}:${j}"]`), to = sel && folder(d, sel.value);
      if (!to || String(to.id) === String(f.id)) { moveAt = null; api.render(); return true; }
      if (to.qs.length >= MAX_QS) { api.msg(`A folder holds up to ${MAX_QS} questions.`, true); return true; }
      to.qs.push(f.qs.splice(j, 1)[0]); moveAt = null; store(f); store(to); api.render(); api.msg(`Moved to "${to.name}".`);
    } else if (a === 'sv-del' && f.qs[j]) { editAt = moveAt = null; f.qs.splice(j, 1); store(f); api.render(); }
    else if (a === 'sv-rename') {
      const name = cleanName(window.prompt('New name for this folder:', f.name));
      if (name) { f.name = name; store(f); api.render(); }
    } else if (a === 'sv-rmf') {
      if (confirm(`Delete the folder "${f.name}" and the ${f.qs.length} question${f.qs.length === 1 ? '' : 's'} in it?`)) {
        WS.library.removeFolder(f.id); api.render();
      }
    }
    return true;
  }

  return { paletteHTML, formHTML, onPick, act, load };
})();
