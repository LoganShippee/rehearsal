// Rehearsal's web version (any browser, or installed to a Home Screen / desktop): keeps an offline copy of the app.
// Network first, so a new release is used as soon as there's a connection; the saved copy is used
// when offline. Only Rehearsal's own files are cached; classes and library files live elsewhere
// (browser storage / IndexedDB) and are never touched here.
const CACHE_VER = '1.4.80';
const CACHE = 'rehearsal-app-' + CACHE_VER;
const FILES = ['./', 'index.html', 'styles.css', 'companion.css','board.css', 'board.js', 'classtools.css', 'classtools.js', 'notation-ui.css', 'warmups.css', 'setup-ui.css', 'web-polish.css', 'hw-teacher.css', 'hw-activity.css', 'band-scales.css', 'vocab-games.css', 'first-run.css', 'setup-paste.css', 'class-setup.css', 'setup-screens.js', 'setup-times.js', 'scan.css', 'scan-toolbar.css', 'scan-setup.css', 'scan-live.css', 'scan-live-feed.css', 'runtime-config.js', 'audio-status.css', 'audio-status.js', 'core.js', 'load.js', 'icons.js', 'rhythm-core.js', 'sight-gen.js', 'sight-build.js', 'sight-print.js', 'sight.js', 'music.js', 'gr-hold.js', 'gr-onset.js', 'grade.js', 'gr-why.js', 'gr-live.js', 'gr-wave.js', 'gr-live.css', 'app.js', 'windows.js', 'ink.js', 'dock.js', 'widgets.js', 'quick-edit.js', 'editor.js', 'setup-class.js', 'setup-paste.js','looks.js', 'settings.js', 'files-export.js', 'files-manager.js', 'files-manager.css','first-run.js', 'score-parser.js', 'score-recorder.js', 'score-sections.js', 'score-project.js', 'score-sections.css', 'score-grader.js', 'score.js', 'score-verses.js', 'scan-xml-zip.js', 'scan-playback.js', 'scan-tap-map.js', 'scan-split-parts.js', 'scan-measure-copy.js', 'scan-consistency.js', 'scan-rhythm-fix.js', 'scan-markings.js', 'scan-note-input.js', 'scan-voices-tap.js', 'scan-signatures.js', 'scan-tempo-key.js', 'scan-tuplets.js', 'scan-roadmap.js', 'scan-measure-merge.js', 'scan-page-append.js', 'scan-model.js', 'scan-clef.js', 'scan-song-asks.js', 'scan-repair-asks.js', 'scan-lyric-shift.js', 'scan-verses.js', 'scan-lines.js', 'scan-line-check.js', 'scan-staves.js', 'scan-tabs.js', 'scan-wordlist.js', 'scan-consensus.js', 'scan-flags.js', 'scan-client.js', 'scan-local-client.js', 'scan-plan.js', 'scan-preflight.js', 'scan-layout.js', 'scan-page-layout.js', 'scan-page-fit.js', 'scan-ui-helpers.js', 'scan-ui-popovers.js', 'scan-ui-bar-popovers.js', 'scan-ui-save.js', 'scan-ui-plan.js', 'scan-ui-live-model.js', 'scan-ui-live-preview.js', 'scan-ui-live-qc.js', 'scan-ui-live-screen.js', 'scan-ui-flags.js', 'scan-ui.js', 'warmups.js', 'tools.js', 'band-audio.js', 'band-woodwind-art.js', 'band-fingerings.js', 'band-scales.js', 'band-strip-print.js', 'band-scales.html', 'vocab-games.js', 'vocab-games.html', 'notation-fs.js',
  'hw-insights.js', 'hw-insights.css',
  'hw-insights-progress.js', 'hw-insights-practice.js',
  'hw-insights-view.js', 'hw-insights-music.js',
  'hw-teacher-demo-ws.js', 'hw-teacher-demo.js', 'hw-recipients.js', 'hw-gradebook-bulk.js', 'hw-gradebook-inclass.js', 'hw-teacher-api.js', 'hw-billing.js', 'perc-lessons.js', 'curriculum.css', 'curriculum.js', 'cur-all-parts.js','resources.js', 'res-sheets.js', 'res-image.js', 'res-worksheets.js', 'resources.css', 'hw-teacher-drawer.js', 'hw-activity.js','hw-teacher-nav.js', 'hw-teacher-drag.js','hw-teacher-asgn.js', 'hw-gradebook.js', 'hw-gradebook.css', 'hw-teacher-review.js', 'hw-teacher.js', 'hw-worksheets-teacher.js', 'hw-teacher-start.js', 'tour-guide.js', 'tour-hw.js', 'tour-setup.js', 'dev-menu.js', 'dev-menu.css','hw-worksheets-student.js', 'hw-guest.js', 'hw-join.js', 'hw-join.css', 'hw-demo-join.js', 'hw-teacher-devices.js', 'hw-game-hours.js', 'hw-sync.js', 'hw-leaderboard.js', 'hw-leaderboard.css', 'hw-classroom.js', 'hw-classroom-catalog.js', 'hw-demo-board.js', 'hw-presence.js', 'hw-progress.js', 'hw-demo-progress.js',
  'hw.html', 'hw.css', 'hw-shim.js', 'hw-api.js', 'hw-student-home.js', 'hw-student-audio.js', 'hw-student-runners.js', 'hw-student.js', 'hw-practice-goal.js', 'hw-notation.js','hw-oauth.html', 'embed-demo.css', 'embed-sight.html', 'embed-score.html', 'embed-piano.html', 'embed-classroom.html', 'embed-hw-student.html', 'embed-hw-teacher.html', 'worksheet.html', 'worksheet.js', 'worksheet-builder.html', 'ws.css', 'ws-builder.css', 'ws-builder.js', 'ws-library.js', 'ws-saved.js', 'ws-symbols.js', 'ws-suggest.js', 'ws-lessons.js', 'ws-starters.js', 'ws-results.css', 'hw-worksheets-results.js','vendor/bravura/BravuraText.woff2', 'vendor/bravura/glyphnames.json', 'ws-staff-edit.js','ws-print.js', 'ws-print.css', 'ws-format.js', 'ws-gens.js', 'ws-gens-rhythm.js', 'ws-gens-pitch.js', 'ws-gens-words.js', 'ws-marks.js', 'notation-glyphs.js', 'ws-diagrams.js','ws-grade.js', 'ws-render.js', 'rhythm-rush.html', 'rhythm-rush-data.js', 'rhythm-rush-audio.js', 'rhythm-rush-notation.js', 'rhythm-rush.js', 'gate-singer.html', 'gate-instruments.js', 'gate-singer-audio.js', 'gate-singer-render.js', 'gate-singer.js','demo/ode-to-joy.musicxml', 'demo/ode-to-joy.mxl',
  'privacy.html', 'privacy-sdpc.html', 'it-whitelisting.html',
  'pdfview.js', 'version.json', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-192-maskable.png', 'icon-512-maskable.png', 'favicon.ico', 'favicon-16x16.png', 'favicon-32x32.png',
  'backgrounds/risers.svg', 'backgrounds/keys.svg', 'backgrounds/staff.svg', 'backgrounds/spotlight.svg', 'backgrounds/waves.svg', 'backgrounds/sunset.svg', 'backgrounds/notes.svg',
  'backgrounds/pages.svg', 'backgrounds/pagesblue.svg', 'backgrounds/rings.svg', 'backgrounds/soundwave.svg', 'backgrounds/voices.svg', 'backgrounds/strings.svg', 'backgrounds/piano.svg', 'backgrounds/seating.svg', 'backgrounds/downbeat.svg', 'backgrounds/melody.svg', 'backgrounds/clef.svg', 'backgrounds/tiles.svg',
  'vendor/vexflow.js', 'vendor/osmd.min.js', 'vendor/pdf.min.js', 'vendor/pdf.worker.min.js', 'vendor/piano.js',
  'vendor/hands/do.png', 'vendor/hands/re.png', 'vendor/hands/mi.png', 'vendor/hands/fa.png', 'vendor/hands/sol.png', 'vendor/hands/la.png', 'vendor/hands/ti.png',
  'vendor/hands/di.png', 'vendor/hands/ri.png', 'vendor/hands/fi.png', 'vendor/hands/si.png', 'vendor/hands/li.png',
  'vendor/hands/ra.png', 'vendor/hands/me.png', 'vendor/hands/se.png', 'vendor/hands/le.png', 'vendor/hands/te.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(FILES.map(f =>
    fetch(new Request(f, { cache: 'reload' })).then(r => { if (r.ok) return c.put(f, r); throw 0; })
      .catch(() => caches.match(f, { ignoreSearch: true }).then(old => old && c.put(f, old)))
      .catch(() => { })
  ))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => (k === 'rehearsal-app' || k.startsWith('rehearsal-app-')) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())
));
// The Scan & Fix reader is large and rarely changes, so it has its own saved copy that app updates leave alone.
const READER = 'rehearsal-scan-reader-v1';
async function readerFile(req, url) {
  const store = await caches.open(READER).catch(() => null);
  const saved = await store?.match(url.href);
  // A file in assets/ gets a new name whenever it changes, so a saved one is always right.
  if (saved && url.pathname.includes('/assets/')) return saved;
  let res;
  try { res = await fetch(req, { cache: 'no-cache' }); }
  catch (error) { if (saved) return saved; throw error; }
  // The host answers a missing file with a web page; never keep that as part of the reader.
  if (!store || !res.ok || /text\/html/.test(res.headers.get('content-type') || '')) return res;
  const copy = res.clone();
  const newReader = url.pathname.endsWith('/reader.js') && saved && await saved.text() !== await res.clone().text();
  if (newReader) for (const old of await store.keys()) if (old.url.includes('/assets/')) await store.delete(old);
  store.put(url.href, copy).catch(() => { });
  return res;
}
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  // The on-device reader caches its model chunks and OCR models as it needs them.
  if (url.pathname.includes('/scan-runtime/models/') || url.pathname.includes('/scan-runtime/ocr/')) return;
  if (url.pathname.includes('/scan-runtime/')) { e.respondWith(readerFile(req, url)); return; }
  if (url.pathname.endsWith('/version.json')) return;   // never answer the update check from cache: offline it must fail, not say "Up to date"
  e.respondWith(fetch(req, { cache: 'no-cache' }).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => {
    if (r) return r;
    const p = url.pathname;
    if (p.endsWith('/hw.html') || p.endsWith('/hw')) return caches.match('hw.html');
    if (p === '/' || p.endsWith('/index.html') || !p.split('/').pop().includes('.')) return caches.match('index.html');
    return undefined;
  })));
});
