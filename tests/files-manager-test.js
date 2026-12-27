// usage: jsc tests/files-manager-test.js -- web/files-manager.js files-manager-test
const [MODULE, EXPORTS, LABEL] = arguments;
print('==== ' + LABEL);
globalThis.S = {
  files: {
    beta: { name: 'z-score.mxl', mime: 'application/xml', size: 300, added: 20 },
    alpha: { name: 'A page.pdf', mime: 'application/pdf', size: 100, added: 10 },
  },
  fileFolders: [], fileTrash: {},
  classes: [
    { id: 'class-1', name: 'Band', resources: [{ id: 'resource-1', fileId: 'alpha' }], theme: { image: 'file:alpha' }, automations: [] },
    { id: 'class-2', name: 'Choir', resources: [], theme: {}, automations: [] },
  ],
  recordings: [], windows: {}, savedLooks: [], routines: [],
};
globalThis.save = () => {};
globalThis.toast = () => {};
globalThis.uid = () => 'new-resource';
globalThis.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let confirmResult = true, lastConfirm = '';
globalThis.confirm = message => { lastConfirm = message; return confirmResult; };
const exportSrc = readFile(EXPORTS), kindStart = exportSrc.indexOf('function filesExportKind('), kindEnd = exportSrc.indexOf('\nfunction filesExportSize', kindStart);
if (kindStart < 0 || kindEnd < 0) throw new Error('files-manager-test: could not find filesExportKind');
new Function(exportSrc.slice(kindStart, kindEnd) + '\nglobalThis.filesExportKind = filesExportKind;')();
new Function(readFile(MODULE))();
const api = globalThis.FILES_MANAGER;
let passed = 0, failed = 0;
function check(value, name) { if (value) passed++; else { failed++; print('FAIL: ' + name); } }
const sorted = api.sortItems(Object.entries(S.files), 'name', 1).map(([id]) => id);
check(sorted.join(',') === 'alpha,beta', 'sorts file entry pairs by name');
check(api.sortItems(Object.entries(S.files), 'size', -1)[0][0] === 'beta', 'sorts file entry pairs by size descending');
check(api.copyName('March.mxl', new Set(['march (copy).mxl'])) === 'March (copy 2).mxl', 'duplicate name preserves extension and avoids collisions');
check(api.describeUses('alpha').join('').includes('Band: class tab, background'), 'lists class tab and background uses');
check(api.html().includes('data-fm-preview="alpha"'), 'active file names open Quick View');
check(api.addToClass('beta', 'class-1'), 'adds a file to the selected class after confirmation');
check(S.classes[0].resources[1].score.fileId === 'beta', 'adds score files as score tabs');
check(lastConfirm.includes('new tab') && lastConfirm.includes('another tab'), 'confirmation explains that another class tab will be added');
const acceptedMessage = lastConfirm;
check(!api.addToClass('beta', 'class-1') && S.classes[0].resources.length === 2 && lastConfirm === acceptedMessage, 'same file cannot be added to the class twice');
check(api.trash('alpha', false), 'moves a file to Trash');
check(!S.files.alpha && S.fileTrash.alpha.file.name === 'A page.pdf', 'Trash hides active metadata and retains file details');
check(!S.classes[0].resources.some(r => r.fileId === 'alpha' || r.score?.fileId === 'alpha') && !S.classes[0].theme.image, 'Trash hides the saved class uses');
api.restore('alpha').then(async () => {
  check(!!S.files.alpha && !S.fileTrash.alpha, 'Restore returns metadata and removes the Trash entry');
  check(S.classes[0].resources[0].fileId === 'alpha' && S.classes[0].theme.image === 'file:alpha', 'Restore brings back class uses');
  confirmResult = false;
  check(!api.addToClass('alpha', 'class-2') && S.classes[1].resources.length === 0, 'cancelling confirmation does not add a class tab');
  check(lastConfirm.includes('A page.pdf') && lastConfirm.includes('Choir'), 'confirmation names the file and chosen class');
  confirmResult = true;
  S.files.gamma = { name: 'g.pdf', mime: 'application/pdf', size: 1 };
  S.classes[1].resources = ['alpha', 'beta', 'gamma'].map(id => ({ id: 'tab-' + id, fileId: id }));
  await api.trashMany(['alpha', 'beta']);
  await api.restoreMany(['alpha', 'beta']);
  check(S.classes[1].resources.map(r => r.fileId).join(',') === 'alpha,beta,gamma', 'Undo after trashing several files keeps the class tabs in order');
  print(`${passed} passed, ${failed} failed`);
  if (failed) throw new Error(`${failed} file manager test(s) failed`);
});
