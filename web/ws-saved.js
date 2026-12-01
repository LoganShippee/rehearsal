'use strict';
/* Saved questions for the worksheet builder: the teacher's own questions kept in named folders, so they can be
   reused on later worksheets. Kept on this device (localStorage), like the builder's draft.
   WS.saved.paletteHTML() draws the folders in the builder's Add menu, WS.saved.formHTML() the "Save to a folder"
   row on a question card, and WS.saved.act() handles their buttons. */
var WS = globalThis.WS || (globalThis.WS = {});

WS.saved = (() => {
  const KEY = 'rehearsal.ws.saved';
  const MAX_FOLDERS = 50, MAX_QS = 200, MAX_NAME = 60;
  const esc = s => WS.esc(s);
  // Only the parts that make up the question, so the saved copy has nothing tied to one worksheet.
  const FIELDS = ['type', 'points', 'prompt', 'options', 'answer', 'accept', 'notation', 'symbols'];

  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || 'null');
      // Anything that isn't a proper folder is left out, so a damaged copy can't blank the builder.
      if (d && Array.isArray(d.folders)) {
        d.folders = d.folders.filter(f => f && Number.isInteger(f.id) && Array.isArray(f.qs)).map(f => Object.assign(f, { name: cleanName(f.name) || 'Folder' }));
        d.n = Math.max(Number(d.n) || 0, ...d.folders.map(f => f.id));
        return d;
      }
    } catch (e) { /* nothing saved yet */ }
    return { folders: [], n: 0 };
  }
  function store(d) {
    try { localStorage.setItem(KEY, JSON.stringify(d)); return true; } catch (e) { return false; }
  }
  const copyOf = b => JSON.parse(JSON.stringify(FIELDS.reduce((o, k) => (b[k] !== undefined && (o[k] = b[k]), o), {})));
  const cleanName = s => String(s || '').trim().replace(/\s+/g, ' ').slice(0, MAX_NAME);

  // The folders in the Add menu: each opens to its questions; a click adds one, "Add all" adds the folder.
  function paletteHTML(open) {
    const d = load();
    if (!d.folders.length) return '';
    return `<details class="wb-group wb-saved" data-grp="saved"${open.has('saved') ? ' open' : ''}><summary>My saved questions <span>${d.folders.length}</span></summary>
      ${d.folders.map(f => `<details class="wb-folder" data-grp="f${f.id}"${open.has('f' + f.id) ? ' open' : ''}><summary>📁 ${esc(f.name)} <span>${f.qs.length}</span></summary>
        ${f.qs.map((q, j) => `<div class="wb-sq"><button type="button" class="wb-sq-add" data-a="sv-add" data-f="${f.id}" data-j="${j}" title="Add this question">+ ${esc(WS.show(q.prompt))}</button><button type="button" class="wb-ic danger" data-a="sv-del" data-f="${f.id}" data-j="${j}" aria-label="Remove from folder" title="Remove from folder">✕</button></div>`).join('') || '<div class="wb-hint">Empty folder.</div>'}
        <div class="wb-folder-tools">${f.qs.length > 1 ? `<button type="button" class="wb-link" data-a="sv-all" data-f="${f.id}">Add all ${f.qs.length}</button>` : ''}<button type="button" class="wb-link" data-a="sv-rename" data-f="${f.id}">Rename</button><button type="button" class="wb-link danger" data-a="sv-rmf" data-f="${f.id}">Delete folder</button></div>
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
          to = { id: ++d.n, name, qs: [] }; d.folders.push(to);
        }
      }
      if (to.qs.length >= MAX_QS) { api.msg(`A folder holds up to ${MAX_QS} questions.`, true); return true; }
      to.qs.push(copyOf(b));
      if (!store(d)) { api.msg('Could not save here. This device may be out of space.', true); return true; }
      api.cancel(); api.render(); api.msg(`Saved to "${to.name}".`);
    } else if (a === 'sv-cancel') { api.cancel(); api.render(); }
    else if (!f) return true;                      // the folder is gone (deleted in another tab)
    else if (a === 'sv-add' && f.qs[j]) api.add(copyOf(f.qs[j]));
    else if (a === 'sv-all') { api.addAll(f.qs.map(copyOf)); api.msg(`Added ${f.qs.length} questions from "${f.name}".`); }
    else if (a === 'sv-del' && f.qs[j]) { f.qs.splice(j, 1); store(d); api.render(); }
    else if (a === 'sv-rename') {
      const name = cleanName(window.prompt('New name for this folder:', f.name));
      if (name) { f.name = name; store(d); api.render(); }
    } else if (a === 'sv-rmf') {
      if (confirm(`Delete the folder "${f.name}" and the ${f.qs.length} question${f.qs.length === 1 ? '' : 's'} in it?`)) {
        d.folders.splice(d.folders.indexOf(f), 1); store(d); api.render();
      }
    }
    return true;
  }

  return { paletteHTML, formHTML, onPick, act, load };
})();
