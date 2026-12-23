'use strict';
/* Rehearsal's device-local file manager, shown in Manage → Resources → Files. */
(() => {
  const STORAGE_KEY = 'rehearsal-files-view';
  const copy = value => JSON.parse(JSON.stringify(value));
  const bytesText = bytes => {
    if (!bytes) return '0 bytes';
    return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  };
  const escapeHtml = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const byId = id => (S && S.files && S.files[id]) || null;
  const trashMap = () => S.fileTrash || (S.fileTrash = {});
  const folders = () => Array.isArray(S.fileFolders) ? S.fileFolders : (S.fileFolders = []);
  const state = { folder: '*', view: 'files', sort: 'name', dir: 1, selected: new Set() };
  let activePreviewClose = null, shown = null;

  function sizeOf(items) { return items.reduce((sum, item) => sum + (Number(item.size) || 0), 0); }
  function nameParts(name) {
    const at = String(name || 'File').lastIndexOf('.');
    return at > 0 ? [String(name).slice(0, at), String(name).slice(at)] : [String(name || 'File'), ''];
  }
  function copyName(name, names) {
    const [base, ext] = nameParts(name);
    let n = 1, candidate = `${base} (copy)${ext}`;
    while (names.has(candidate.toLowerCase())) candidate = `${base} (copy ${++n})${ext}`;
    return candidate;
  }
  function sortItems(items, mode, direction) {
    const sign = direction < 0 ? -1 : 1;
    const name = f => String(f.name || '').toLocaleLowerCase();
    return items.slice().sort((left, right) => {
      const a = Array.isArray(left) ? left[1] : left;
      const b = Array.isArray(right) ? right[1] : right;
      let d = 0;
      if (mode === 'size') d = (Number(a.size) || 0) - (Number(b.size) || 0);
      else if (mode === 'date') d = (Number(a.added) || 0) - (Number(b.added) || 0);
      else if (mode === 'type') d = (String(a.mime || '').localeCompare(String(b.mime || '')) || name(a).localeCompare(name(b), undefined, { numeric: true }));
      else d = name(a).localeCompare(name(b), undefined, { numeric: true });
      return d * sign || name(a).localeCompare(name(b), undefined, { numeric: true });
    });
  }
  const isUseOfFile = (resource, id) => resource && (resource.fileId === id || resource.score?.fileId === id);
  const isWindowOfFile = (item, id) => item && (item.fileId === id || item.score?.fileId === id);

  function describeUses(id) {
    const found = [];
    for (const cls of S.classes || []) {
      const uses = [];
      if ((cls.resources || []).some(r => isUseOfFile(r, id))) uses.push('class tab');
      if (cls.theme?.image === `file:${id}`) uses.push('background');
      if ((cls.automations || []).some(a => a.fileId === id || a.sound === `file:${id}`)) uses.push('sound or music automation');
      if (uses.length) found.push(`${cls.name || 'Class'}: ${uses.join(', ')}`);
    }
    for (const look of S.savedLooks || []) if (look.theme?.image === `file:${id}`) found.push(`Saved look “${look.name || 'Look'}”: background`);
    if ((S.routines || []).some(a => a.fileId === id || a.sound === `file:${id}`)) found.push('Daily routines: sound or music');
    if ((S.recordings || []).some(r => r.fileId === id)) found.push('Voice recordings');
    return found;
  }

  function addToClass(id, classId, ask = true) {
    const meta = byId(id), cls = (S.classes || []).find(item => item.id === classId);
    if (!meta || !cls) return false;
    cls.resources ||= [];
    const existing = cls.resources.find(r => r.fileId === id || r.score?.fileId === id);
    if (existing) {
      toast(`“${meta.name || 'File'}” is already in ${cls.name || 'this class'}.`);
      return false;
    }
    if (ask && !confirm(`Add “${meta.name || 'File'}” as a new tab in “${cls.name || 'this class'}”? This will add another tab to that class.`)) return false;
    const cleanTitle = (meta.name || 'File').replace(/\.[^.]+$/, '');
    const resource = filesExportKind(meta) === 'Score'
      ? { id: uid(), title: cleanTitle, score: { fileId: id, name: meta.name } }
      : { id: uid(), title: cleanTitle, fileId: id };
    cls.resources.push(resource);
    save();
    toast(`Added “${cleanTitle}” to ${cls.name || 'class'}.`);
    return true;
  }

  function detachUses(id) {
    const uses = { resources: [], themes: [], automations: [], looks: [], routines: [], recordings: [], windows: [] };
    for (const cls of S.classes || []) {
      const resources = cls.resources || [];
      resources.forEach((r, index) => { if (isUseOfFile(r, id)) uses.resources.push({ classId: cls.id, index, value: copy(r) }); });
      cls.resources = resources.filter(r => !isUseOfFile(r, id));
      if (cls.theme?.image === `file:${id}`) { uses.themes.push({ classId: cls.id, value: cls.theme.image }); cls.theme.image = ''; }
      (cls.automations || []).forEach((a, index) => {
        if (a.fileId !== id && a.sound !== `file:${id}`) return;
        uses.automations.push({ classId: cls.id, id: a.id || null, index, fileId: a.fileId, sound: a.sound });
        if (a.fileId === id) a.fileId = '';
        if (a.sound === `file:${id}`) a.sound = 'chime';
      });
    }
    for (const look of S.savedLooks || []) if (look.theme?.image === `file:${id}`) { uses.looks.push({ id: look.id || null, name: look.name, value: look.theme.image }); look.theme.image = ''; }
    (S.routines || []).forEach((a, index) => {
      if (a.fileId !== id && a.sound !== `file:${id}`) return;
      uses.routines.push({ id: a.id || null, index, fileId: a.fileId, sound: a.sound });
      if (a.fileId === id) a.fileId = '';
      if (a.sound === `file:${id}`) a.sound = 'chime';
    });
    (S.recordings || []).forEach((r, index) => { if (r.fileId === id) uses.recordings.push({ index, value: copy(r) }); });
    S.recordings = (S.recordings || []).filter(r => r.fileId !== id);
    for (const [key, list] of Object.entries(S.windows || {})) {
      (list || []).forEach((w, index) => { if (isWindowOfFile(w, id)) uses.windows.push({ key, index, value: copy(w) }); });
      S.windows[key] = (list || []).filter(w => !isWindowOfFile(w, id));
    }
    return uses;
  }

  function restoreUses(id, uses) {
    if (!uses) return;
    for (const item of uses.resources || []) {
      const cls = (S.classes || []).find(c => c.id === item.classId);
      if (!cls) continue;
      cls.resources ||= [];
      if (!cls.resources.some(r => r.id && r.id === item.value.id)) cls.resources.splice(Math.min(item.index, cls.resources.length), 0, copy(item.value));
    }
    for (const item of uses.themes || []) {
      const cls = (S.classes || []).find(c => c.id === item.classId);
      if (cls?.theme && !cls.theme.image) cls.theme.image = item.value;
    }
    const restoreAction = (list, item) => {
      let target = item.id ? list.find(a => a.id === item.id) : null;
      target ||= list[item.index];
      if (!target) return;
      if (item.fileId === id) target.fileId = id;
      if (item.sound === `file:${id}`) target.sound = `file:${id}`;
    };
    for (const item of uses.automations || []) {
      const cls = (S.classes || []).find(c => c.id === item.classId);
      if (cls) restoreAction(cls.automations || [], item);
    }
    for (const item of uses.routines || []) restoreAction(S.routines || [], item);
    for (const item of uses.looks || []) {
      const look = item.id ? (S.savedLooks || []).find(x => x.id === item.id) : (S.savedLooks || []).find(x => x.name === item.name);
      if (look?.theme && !look.theme.image) look.theme.image = item.value;
    }
    const restoreIndexed = (list, item) => {
      if (!list.some(x => x.id && x.id === item.value.id)) list.splice(Math.min(item.index, list.length), 0, copy(item.value));
    };
    for (const item of uses.recordings || []) restoreIndexed(S.recordings ||= [], item);
    for (const item of uses.windows || []) restoreIndexed(S.windows[item.key] ||= [], item);
  }

  function syncAfterChange() {
    if (typeof P !== 'undefined') P.stageKey = '';
    if (typeof WIN !== 'undefined') WIN.sig = '';
    save();
    if (typeof VIEW !== 'undefined' && VIEW === 'present' && typeof tick === 'function') tick();
  }

  function trash(id, ask = true) {
    const meta = byId(id);
    if (!meta) return false;
    const uses = describeUses(id);
    const usageText = uses.length ? `\n\nCurrently used in:\n• ${uses.join('\n• ')}\n\nMove it to Trash? Those uses will be hidden until you restore the file.` : '\n\nYou can restore it from Trash later.';
    if (ask && !confirm(`Move “${meta.name || 'File'}” to Trash?${usageText}`)) return false;
    if (typeof FB_AUDIO_ID !== 'undefined' && FB_AUDIO_ID === id) fbStopAudio();
    const heldUses = detachUses(id);
    trashMap()[id] = { file: copy(meta), uses: heldUses, trashedAt: Date.now() };
    delete S.files[id];
    state.selected.delete(id);
    syncAfterChange();
    return true;
  }

  async function restore(id) {
    const item = trashMap()[id];
    if (!item) return false;
    // In a browser, files in Trash aren't read when Rehearsal opens. Read this one before anything can show it.
    if (typeof HAS_SERVER !== 'undefined' && !HAS_SERVER && !memBlobs[id]) {
      const blob = await idbDo('readonly', st => st.get(id)).catch(() => null);
      if (blob) memBlobs[id] = blob;
      if (trashMap()[id] !== item) return false;   // restored or deleted meanwhile
    }
    S.files[id] = copy(item.file);
    restoreUses(id, item.uses);
    delete trashMap()[id];
    syncAfterChange();
    if (shown?.isConnected) render(shown);   // Undo comes from a message outside the list
    return true;
  }

  // Undo for several files: last one trashed comes back first, so each tab returns to the place it was taken from.
  async function restoreMany(ids) { for (const id of ids.slice().reverse()) await restore(id); }

  async function duplicate(id) {
    const meta = byId(id);
    if (!meta) return false;
    const url = await fileBlobURL(id);
    if (!url) { toast('Could not read that file. Try reloading Rehearsal.'); return false; }
    const response = await fetch(url);
    const blob = await response.blob();
    const names = new Set(Object.values(S.files).map(f => String(f.name || '').toLowerCase()));
    const newId = await storeFile(new File([blob], copyName(meta.name || 'File', names), { type: meta.mime || blob.type, lastModified: Date.now() }));
    S.files[newId].folderId = meta.folderId || '';
    syncAfterChange();
    return newId;
  }

  async function addFiles(folderId) {
    const files = await pickFile('audio/*,application/pdf,image/*,video/*,.mxl,.musicxml,.xml,.mscz,.mscx', true);
    for (const file of files) {
      const id = await storeFile(file);
      S.files[id].folderId = folderId || '';
    }
    if (files.length) syncAfterChange();
    return files.length;
  }

  function createFolder() {
    const name = String(prompt('Folder name:') || '').trim();
    if (!name) return false;
    if (folders().some(f => f.name.toLowerCase() === name.toLowerCase())) return toast('A folder with that name already exists.');
    folders().push({ id: uid(), name });
    state.folder = folders().at(-1).id;
    syncAfterChange();
    return true;
  }
  function renameFolder(id) {
    const folder = folders().find(f => f.id === id);
    if (!folder) return false;
    const name = String(prompt('Folder name:', folder.name) || '').trim();
    if (!name || name === folder.name) return false;
    if (folders().some(f => f.id !== id && f.name.toLowerCase() === name.toLowerCase())) return toast('A folder with that name already exists.');
    folder.name = name; syncAfterChange(); return true;
  }
  function removeFolder(id) {
    const folder = folders().find(f => f.id === id);
    if (!folder) return false;
    const files = Object.values(S.files || {}).filter(f => f.folderId === id).length;
    if (!confirm(`Delete folder “${folder.name}”?${files ? ` Its ${files} file${files === 1 ? '' : 's'} will return to the main list.` : ''}`)) return false;
    for (const meta of Object.values(S.files || {})) if (meta.folderId === id) meta.folderId = '';
    S.fileFolders = folders().filter(f => f.id !== id);
    state.folder = '*'; syncAfterChange(); return true;
  }
  function move(ids, folderId) {
    for (const id of ids) {
      const meta = byId(id);
      if (meta) meta.folderId = folders().some(f => f.id === folderId) ? folderId : '';
    }
    state.selected.clear(); syncAfterChange();
  }
  async function trashMany(ids) {
    const valid = [...new Set(ids)].filter(id => byId(id));
    if (!valid.length) return false;
    const details = valid.map(id => {
      const uses = describeUses(id);
      return `• ${byId(id).name || 'File'}${uses.length ? ` — ${uses.join('; ')}` : ''}`;
    }).join('\n');
    if (!confirm(`Move ${valid.length} file${valid.length === 1 ? '' : 's'} to Trash?${details ? `\n\n${details}` : ''}\n\nYou can restore them later.`)) return false;
    valid.forEach(id => trash(id, false));
    state.selected.clear();
    syncAfterChange();
    return true;
  }
  async function emptyTrash() {
    const ids = Object.keys(trashMap());
    if (!ids.length) return false;
    const items = ids.map(id => trashMap()[id].file || {});
    const size = sizeOf(items);
    if (!confirm(`Permanently delete ${ids.length} file${ids.length === 1 ? '' : 's'} (${bytesText(size)}) from Trash? Their saved class uses will also be removed. This can’t be undone.`)) return false;
    for (const id of ids) {
      delete trashMap()[id];
      await deleteFile(id);
    }
    state.selected.clear(); syncAfterChange(); return true;
  }

  function folderSelect(current, action, includeAll) {
    const opts = includeAll ? `<option value="*" ${current === '*' ? 'selected' : ''}>All files</option>` : '';
    return `<select ${action} aria-label="${includeAll ? 'Filter by folder' : 'Move to folder'}">${opts}<option value="" ${current === '' ? 'selected' : ''}>Main list</option>${folders().map(f => `<option value="${escapeHtml(f.id)}" ${current === f.id ? 'selected' : ''}>${escapeHtml(f.name)}</option>`).join('')}</select>`;
  }
  // MuseScore files need the Mac app to convert them first.
  const canEditScore = meta => typeof SHOW_SCAN_FIX !== 'undefined' && SHOW_SCAN_FIX &&
    (HAS_SERVER ? /\.(mxl|musicxml|xml|mscz|mscx)$/i : /\.(mxl|musicxml|xml)$/i).test(meta.name || '');
  function rowHTML(id, meta, inTrash) {
    const selected = state.selected.has(id);
    const folderName = folders().find(f => f.id === meta.folderId)?.name || '';
    const moveControl = inTrash ? '' : `<label class="fm-move">Move to ${folderSelect(meta.folderId || '', `data-fm-move="${escapeHtml(id)}"`, false)}</label>`;
    const menu = inTrash
      ? `<button type="button" data-fm-restore="${escapeHtml(id)}">Restore</button>`
      : `${canEditScore(meta) ? `<button type="button" data-fm-edit="${escapeHtml(id)}">Edit score</button>` : ''}<button type="button" data-fm-rename="${escapeHtml(id)}">Rename</button>${moveControl}<button type="button" data-fm-duplicate="${escapeHtml(id)}">Duplicate</button><button type="button" data-fm-trash="${escapeHtml(id)}">Move to Trash</button>`;
    const nameControl = inTrash
      ? `<span class="fm-open fm-open-static">${escapeHtml(meta.name || 'File')}${folderName ? `<span class="fm-folder-label">${escapeHtml(folderName)}</span>` : ''}</span>`
      : `<button type="button" class="fm-open" data-fm-preview="${escapeHtml(id)}" title="Preview ${escapeHtml(meta.name || 'File')}">${escapeHtml(meta.name || 'File')}${folderName ? `<span class="fm-folder-label">${escapeHtml(folderName)}</span>` : ''}</button>`;
    return `<div class="fm-row" data-fm-id="${escapeHtml(id)}">
      <label class="fm-check"><input type="checkbox" data-fm-check="${escapeHtml(id)}" ${selected ? 'checked' : ''} aria-label="Select ${escapeHtml(meta.name || 'File')}"></label>
      ${nameControl}
      <span class="fm-meta">${escapeHtml(filesExportKind(meta))} · ${escapeHtml(bytesText(meta.size))}</span>
      <details class="fm-menu"><summary aria-label="Actions for ${escapeHtml(meta.name || 'File')}">More</summary><div>${menu}</div></details>
    </div>`;
  }
  function html(query = '') {
    S.fileFolders ||= [];
    S.fileTrash ||= {};
    const active = Object.entries(S.files || {}).filter(([, f]) => f && !f.hiddenScore);
    const trashed = Object.entries(S.fileTrash || {}).map(([id, item]) => [id, item.file || {}]);
    const total = sizeOf(active.map(([, f]) => f)), trashSize = sizeOf(trashed.map(([, f]) => f));
    const inTrash = state.view === 'trash';
    const source = inTrash ? trashed : active;
    const queryText = String(query || '').trim().toLocaleLowerCase();
    let items = source.filter(([id, f]) => {
      if (!inTrash && state.folder !== '*' && (f.folderId || '') !== state.folder) return false;
      return !queryText || `${f.name || ''} ${filesExportKind(f)}`.toLocaleLowerCase().includes(queryText);
    });
    items = sortItems(items, state.sort, state.dir);
    const folderLabel = state.folder === '*' ? 'All files' : state.folder ? (folders().find(f => f.id === state.folder)?.name || 'Main list') : 'Main list';
    const selected = [...state.selected].filter(id => byId(id));
    const allSelected = items.length > 0 && items.every(([id]) => state.selected.has(id));
    return `<section class="fm-root" aria-label="File manager">
      <div class="fm-head"><div><h3>${inTrash ? 'Trash' : 'Files'}</h3><p>${inTrash ? `${trashed.length} files · ${escapeHtml(bytesText(trashSize))} used` : `${active.length} files · ${escapeHtml(bytesText(total))} stored`}</p></div>
        <div class="fm-head-actions">${inTrash ? `<button type="button" class="btn small" data-fm-view="files">Back to files</button><button type="button" class="btn small danger" data-fm-empty ${trashed.length ? '' : 'disabled'}>Empty Trash</button>` : `<button type="button" class="btn small" data-fm-folder-new>New folder</button><button type="button" class="btn small primary" data-fm-add>Add files…</button>`}</div></div>
      <div class="fm-tools">${inTrash ? '' : `<label class="fm-folder-filter">Folder ${folderSelect(state.folder, 'data-fm-folder', true)}</label>${state.folder !== '*' && state.folder !== '' ? `<button type="button" class="btn small" data-fm-folder-rename>Rename folder</button><button type="button" class="btn small" data-fm-folder-delete>Delete folder</button>` : ''}`}
        <label class="fm-sort">Sort by <select data-fm-sort aria-label="Sort files"><option value="name" ${state.sort === 'name' ? 'selected' : ''}>Name</option><option value="type" ${state.sort === 'type' ? 'selected' : ''}>Type</option><option value="size" ${state.sort === 'size' ? 'selected' : ''}>Size</option><option value="date" ${state.sort === 'date' ? 'selected' : ''}>Date added</option></select></label>
        <button type="button" class="btn small" data-fm-direction aria-label="Sort ${state.dir > 0 ? 'ascending' : 'descending'}">${({ size: ['Smallest first', 'Largest first'], date: ['Oldest first', 'Newest first'] }[state.sort] || ['A–Z', 'Z–A'])[state.dir > 0 ? 0 : 1]}</button>
        <button type="button" class="btn small" data-fm-view="trash">Trash (${trashed.length})</button>
      </div>
      ${selected.length && !inTrash ? `<div class="fm-selection"><label>${selected.length} selected</label>${folderSelect('', 'data-fm-bulk-move', false)}<button type="button" class="btn small" data-fm-bulk-duplicate>Duplicate</button><button type="button" class="btn small danger" data-fm-bulk-trash>Move to Trash</button><button type="button" class="btn small" data-fm-clear-selection>Clear selection</button></div>` : ''}
      ${items.length ? `<div class="fm-list"><div class="fm-list-head"><label class="fm-check"><input type="checkbox" data-fm-select-visible ${allSelected ? 'checked' : ''} aria-label="Select visible files"></label><span>Name</span><span>Type · Size</span><span>Actions</span></div>${items.map(([id, f]) => rowHTML(id, f, inTrash)).join('')}</div>` : `<div class="fm-empty">${queryText ? 'No files match your search.' : inTrash ? 'Trash is empty.' : active.length ? `No files in ${escapeHtml(folderLabel)}.` : 'No files yet. Add PDFs, scores, recordings or pictures to start your library.'}${!inTrash && !active.length ? `<button type="button" class="btn small primary" data-fm-add>Add files…</button>` : ''}</div>`}
    </section>`;
  }

  function render(host) { if (host) host.innerHTML = html(host._fmQuery || ''); }
  function openPreview(id) {
    const meta = byId(id);
    if (!meta || typeof mountFilesBrowser !== 'function') return false;
    activePreviewClose?.();
    const returnFocus = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = 'fm-preview-overlay';
    overlay.setAttribute('role', 'presentation');
    overlay.innerHTML = `<section class="fm-preview-modal" role="dialog" aria-modal="true" aria-labelledby="fm-preview-title" tabindex="-1">
      <div class="fm-preview-head"><h2 id="fm-preview-title">Quick View</h2><button type="button" class="btn small" data-fm-preview-close>Close preview</button></div>
      <div class="fm-preview-viewer" aria-label="Preview of ${escapeHtml(meta.name || 'File')}"><div class="files-host fm-preview-browser"></div></div>
    </section>`;
    const viewer = overlay.querySelector('.fm-preview-browser');
    viewer._fbState = { q: '', cat: 'all', openId: id, pdfState: {}, scoreState: {}, uploading: '' };
    viewer.dataset.filesWin = `preview-${id}`;
    const close = () => {
      if (!overlay.isConnected) return;
      if (viewer.querySelector('.score-host') && typeof stopMusicHosts === 'function') stopMusicHosts();
      if (typeof fbStopAudio === 'function') fbStopAudio();
      viewer.__audCleanup?.();
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      if (activePreviewClose === close) activePreviewClose = null;
      if (returnFocus?.isConnected) returnFocus.focus();
    };
    activePreviewClose = close;
    const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
    overlay.addEventListener('click', e => {
      if (e.target === overlay || e.target.closest('[data-fm-preview-close]')) close();
    });
    viewer.addEventListener('click', e => {
      const back = e.target.closest('[data-fb="back"]');
      if (back) { e.preventDefault(); e.stopImmediatePropagation(); close(); }
    }, true);
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(overlay);
    mountFilesBrowser(viewer);
    const toolbar = viewer.querySelector('.fb-vbar');
    if (toolbar) {
      for (const action of ['pin-out', 'unpin', 'editscore', 'popout', 'del']) toolbar.querySelector(`[data-fb="${action}"]`)?.remove();
      const picker = document.createElement('label');
      picker.className = 'fm-preview-add-to-class';
      picker.innerHTML = `<span>Add to class</span><select aria-label="Add ${escapeHtml(meta.name || 'file')} to class"><option value="">Choose a class…</option>${(S.classes || []).map(cls => `<option value="${escapeHtml(cls.id)}">${escapeHtml(cls.name || 'Class')}</option>`).join('')}</select>`;
      const select = picker.querySelector('select');
      select.disabled = !(S.classes || []).length;
      select.addEventListener('change', () => {
        if (!select.value) return;
        addToClass(id, select.value);
        select.value = '';
      });
      toolbar.appendChild(picker);
    }
    overlay.querySelector('[data-fm-preview-close]').focus();
    return true;
  }
  function mount(host, query = '') {
    if (!host) return;
    shown = host;
    host._fmQuery = query;
    if (!host._fmBound) {
      host._fmBound = true;
      host.addEventListener('click', async e => {
        const b = e.target.closest('[data-fm-preview], [data-fm-edit], [data-fm-rename], [data-fm-duplicate], [data-fm-trash], [data-fm-restore], [data-fm-add], [data-fm-folder-new], [data-fm-folder-rename], [data-fm-folder-delete], [data-fm-view], [data-fm-empty], [data-fm-direction], [data-fm-bulk-duplicate], [data-fm-bulk-trash], [data-fm-clear-selection]');
        if (!b) return;
        const id = b.dataset.fmPreview || b.dataset.fmRename || b.dataset.fmDuplicate || b.dataset.fmTrash || b.dataset.fmRestore;
        if (b.dataset.fmPreview) { openPreview(id); return; }
        if (b.dataset.fmEdit) {
          window.RESOURCES?.openScan({ sourceFileId: b.dataset.fmEdit, title: nameParts(byId(b.dataset.fmEdit)?.name || 'Score')[0] });
          return;
        }
        else if (b.dataset.fmRename) {
          const meta = byId(id); if (!meta) return;
          const [base, ext] = nameParts(meta.name || 'File');
          const next = String(prompt('File name:', base) || '').trim();
          if (!next || next === base) return;
          meta.name = `${next}${ext}`; syncAfterChange();
        } else if (b.dataset.fmDuplicate) { await duplicate(id); }
        else if (b.dataset.fmTrash) { if (trash(id)) { if (typeof undoToast === 'function') undoToast('Moved to Trash.', () => restore(id)); } }
        else if (b.dataset.fmRestore) await restore(id);
        else if (b.dataset.fmAdd !== undefined) { await addFiles(state.folder === '*' ? '' : state.folder); }
        else if (b.dataset.fmFolderNew !== undefined) createFolder();
        else if (b.dataset.fmFolderRename !== undefined) renameFolder(state.folder);
        else if (b.dataset.fmFolderDelete !== undefined) removeFolder(state.folder);
        else if (b.dataset.fmView) { state.view = b.dataset.fmView; state.selected.clear(); }
        else if (b.dataset.fmEmpty !== undefined) await emptyTrash();
        else if (b.dataset.fmDirection !== undefined) state.dir *= -1;
        else if (b.dataset.fmBulkDuplicate !== undefined) { for (const selectedId of [...state.selected]) await duplicate(selectedId); state.selected.clear(); }
        else if (b.dataset.fmBulkTrash !== undefined) { const ids = [...state.selected]; if (await trashMany(ids) && typeof undoToast === 'function') undoToast('Moved files to Trash.', () => restoreMany(ids)); }
        else if (b.dataset.fmClearSelection !== undefined) state.selected.clear();
        render(host);
      });
      host.addEventListener('change', e => {
        const t = e.target;
        if (t.matches('[data-fm-check]')) {
          if (t.checked) state.selected.add(t.dataset.fmCheck); else state.selected.delete(t.dataset.fmCheck);
          render(host);
        } else if (t.matches('[data-fm-select-visible]')) {
          for (const row of host.querySelectorAll('[data-fm-id]')) {
            const id = row.dataset.fmId;
            if (t.checked) state.selected.add(id); else state.selected.delete(id);
          }
          render(host);
        } else if (t.matches('[data-fm-folder]')) { state.folder = t.value; state.view = 'files'; state.selected.clear(); render(host); }
        else if (t.matches('[data-fm-move]')) { move([t.dataset.fmMove], t.value); render(host); }
        else if (t.matches('[data-fm-bulk-move]')) { move([...state.selected], t.value); render(host); }
        else if (t.matches('[data-fm-sort]')) { state.sort = t.value; render(host); }
      });
    }
    render(host);
  }

  const api = { html, mount, render, openPreview, closePreview: () => activePreviewClose?.(), addToClass, trash, restore, restoreMany, duplicate, trashMany, emptyTrash, sortItems, copyName, describeUses, createFolder, renameFolder, removeFolder };
  if (typeof window !== 'undefined') window.FILES_MANAGER = api;
  if (typeof globalThis !== 'undefined') globalThis.FILES_MANAGER = api;
})();
