'use strict';
// Unit tests for storeFile persistent storage safety in web/app.js:
// - When browser IndexedDB write fails with requirePersistent or replaceId, storeFile rejects
//   and preserves any existing original in memBlobs / blobUrls / S.files.
// - Non-replacing callers without requirePersistent keep the session-only fallback.
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/scan-storage-test.js

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) passed++;
  else { failed++; print(`FAIL: ${name}${detail !== undefined ? ' — ' + detail : ''}`); }
}

print('==== scan-storage-test');

const appSrc = readFile('web/app.js');
const start = appSrc.indexOf('async function storeFile(');
const end = appSrc.indexOf('\n// PDF marks are kept', start);
check('found storeFile in web/app.js', start > 0 && end > start);

const fnSrc = appSrc.slice(start, end);

// Harness simulating browser mode (!HAS_SERVER) with controllable idbDo.
function makeHarness(idbImpl, metadataOK = true) {
  const S = { files: {} };
  const memBlobs = {};
  const blobUrls = {};
  const toasts = [];
  let saves = 0;
  let revoked = [];
  let nextId = 1;
  const ctx = {
    HAS_SERVER: false,
    TOKEN: '',
    S,
    memBlobs,
    blobUrls,
    uid: () => `f_${nextId++}`,
    guessMime: n => /\.mxl$/i.test(n) ? 'application/vnd.recordare.musicxml' : 'application/xml',
    idbDo: idbImpl,
    toast: msg => toasts.push(msg),
    save: () => { saves++; },
    Blob: class FakeBlob { constructor(parts, o) { this.parts = parts; this.type = o?.type || ''; } },
    URL: { revokeObjectURL: u => revoked.push(u) }
  };
  const storeFile = new Function(
    'HAS_SERVER', 'TOKEN', 'S', 'memBlobs', 'blobUrls', 'uid', 'guessMime', 'idbDo', 'toast', 'save', 'saveNow', 'deleteFile', 'Blob', 'URL',
    `${fnSrc}\nreturn storeFile;`
  )(ctx.HAS_SERVER, ctx.TOKEN, ctx.S, ctx.memBlobs, ctx.blobUrls, ctx.uid, ctx.guessMime, ctx.idbDo, ctx.toast, ctx.save, async () => { saves++; return metadataOK; }, id => { delete S.files[id]; delete memBlobs[id]; }, ctx.Blob, ctx.URL);
  return { storeFile, S, memBlobs, blobUrls, toasts, getSaves: () => saves, revoked };
}

function fakeFile(name, text, type = 'application/xml') {
  const bytes = new Uint8Array([...text].map(c => c.charCodeAt(0)));
  return { name, type, size: bytes.length, arrayBuffer: async () => bytes.buffer };
}

let finished = false, failure;
(async () => {
  // 1. requirePersistent rejects on IDB failure and leaves S.files / memBlobs untouched
  {
    const h = makeHarness(async () => { throw new Error('QuotaExceededError'); });
    let threw = null;
    try {
      await h.storeFile(fakeFile('Song.mxl', 'new'), undefined, { requirePersistent: true, silentError: true });
    } catch (e) { threw = e; }
    check('requirePersistent throws on IDB failure', !!threw && threw.code === 'STORAGE_FAILED', threw && threw.message);
    check('silentError suppresses app toast', h.toasts.length === 0, JSON.stringify(h.toasts));
    check('failed save writes nothing to S.files', Object.keys(h.S.files).length === 0);
    check('failed save writes nothing to memBlobs', Object.keys(h.memBlobs).length === 0);
    check('failed save does not call save()', h.getSaves() === 0);
  }

  // 2. replaceId protects existing original on IDB failure (even without requirePersistent flag)
  {
    const h = makeHarness(async () => { throw new Error('QuotaExceededError'); });
    const orig = fakeFile('Original.musicxml', 'orig-xml');
    h.S.files.orig1 = { added: 100, name: 'Original.musicxml', mime: 'application/xml', size: 8 };
    h.memBlobs.orig1 = orig;
    h.blobUrls.orig1 = 'blob:orig';
    let threw = null;
    try {
      await h.storeFile(fakeFile('Original.musicxml', 'updated-xml'), 'orig1', { silentError: true });
    } catch (e) { threw = e; }
    check('replaceId throws on IDB failure', !!threw && threw.code === 'STORAGE_FAILED');
    check('existing original S.files metadata stays intact', h.S.files.orig1.size === 8 && h.S.files.orig1.name === 'Original.musicxml');
    check('existing original memBlobs stays intact', h.memBlobs.orig1 === orig);
    check('existing original blobUrl is not revoked', h.blobUrls.orig1 === 'blob:orig' && h.revoked.length === 0);
    check('failed replace does not call save()', h.getSaves() === 0);
  }

  // 3. Normal non-replacing caller keeps session-only fallback on IDB failure
  {
    const h = makeHarness(async () => { throw new Error('SecurityError'); });
    const f = fakeFile('Sample.musicxml', 'demo');
    const id = await h.storeFile(f);
    check('other caller still receives an id in private browsing', typeof id === 'string' && id.length > 0);
    check('other caller keeps file in memBlobs for session', h.memBlobs[id] === f);
    check('other caller gets session-only toast warning', h.toasts.length === 1 && /reload/i.test(h.toasts[0]));
  }

  // 4. Successful persistent write updates IDB, memBlobs, S.files, and revokes old blob URL
  {
    const written = {};
    const h = makeHarness(async (_mode, fn) => fn({ put: (blob, id) => { written[id] = blob; } }));
    h.S.files.orig1 = { added: 100, name: 'Original.musicxml', mime: 'application/xml', size: 8 };
    h.blobUrls.orig1 = 'blob:old';
    const f = fakeFile('Original.musicxml', 'updated-xml-longer');
    const id = await h.storeFile(f, 'orig1', { requirePersistent: true, silentError: true });
    check('successful replace returns original id', id === 'orig1');
    check('written to IDB before returning', !!written.orig1);
    check('updates memBlobs and S.files on success', h.memBlobs.orig1 === f && h.S.files.orig1.size === f.size);
    check('revokes old blob URL on success', h.revoked.includes('blob:old') && !h.blobUrls.orig1);
    check('calls save() on success', h.getSaves() === 1);
  }

  {
    const h = makeHarness(async () => {}, false);
    let error;
    try { await h.storeFile(fakeFile('New.mxl', 'score'), undefined, { requirePersistent: true }); }
    catch (e) { error = e; }
    check('failed copy leaves no duplicate', !Object.keys(h.S.files).length);
    check('metadata failure prevents save confirmation', error?.code === 'STORAGE_FAILED');
  }
  print(`scan-storage-test: ${passed} passed, ${failed} failed`);
  if (failed > 0) throw new Error(`scan-storage-test failed (${failed} failures)`);
  finished = true;
})().catch(e => { failure = e; });
drainMicrotasks();
if (!finished) throw failure || new Error('Storage tests did not finish');
