// App-wide regression & invariant checks (runs under macOS JavaScriptCore, zero dependencies).
// Usage: jsc tests/invariants-test.js
// Guards JS syntax, offline service-worker parity, zoom & scrolling contracts, stacking z-index,
// persistent identifiers, and iPad shell settings so unrelated edits cannot silently break them.

let failures = 0;
let passed = 0;

function check(name, cond, detail) {
  if (cond) {
    passed++;
  } else {
    failures++;
    print(`FAIL: ${name}${detail ? ' — ' + detail : ''}`);
  }
}

function read(path) {
  try { return readFile(path); } catch (e) { return null; }
}

print('==== invariants-test');

// 1. JS syntax check for every non-vendor script in web/
const jsFiles = [
  'web/core.js',
  'web/load.js',
  'web/icons.js',
  'web/rhythm-core.js',
  'web/sight-gen.js',
  'web/sight-build.js',
  'web/sight-print.js',
  'web/sight.js',
  'web/music.js',
  'web/grade.js',
  'web/gr-onset.js',
  'web/gr-why.js',
  'web/gr-wave.js',
  'web/pdfview.js',
  'web/app.js',
  'web/windows.js',
  'web/ink.js',
  'web/widgets.js',
  'web/quick-edit.js',
  'web/board.js',
  'web/classtools.js',
  'web/editor.js',
  'web/setup-class.js',
  'web/looks.js',
  'web/settings.js',
  'web/first-run.js',
  'web/dev-menu.js',
  'web/score-parser.js',
  'web/score-recorder.js',
  'web/score-grader.js',
  'web/score.js',
  'web/tools.js',
  'web/band-audio.js',
  'web/band-woodwind-art.js',
  'web/band-fingerings.js',
  'web/curriculum.js',
  'web/band-scales.js',
  'web/band-strip-print.js',
  'web/vocab-games.js',
  'web/ws-format.js',
  'web/ws-gens.js',
  'web/ws-gens-rhythm.js',
  'web/ws-gens-pitch.js',
  'web/ws-gens-words.js',
  'web/ws-marks.js',
  'web/notation-glyphs.js',
  'web/ws-diagrams.js',
  'web/resources.js',
  'web/res-sheets.js',
  'web/res-image.js',
  'web/res-worksheets.js',
  'web/ws-grade.js',
  'web/ws-render.js',
  'web/ws-staff-edit.js',
  'web/ws-print.js',
  'web/ws-library.js',
  'web/ws-saved.js',
  'web/ws-symbols.js',
  'web/ws-suggest.js',
  'web/ws-lessons.js',
  'web/ws-starters.js',
  'web/ws-builder.js',
  'web/worksheet.js',
  'web/hw-worksheets-teacher.js',
  'web/hw-worksheets-results.js',
  'web/hw-worksheets-student.js',
  'web/hw-guest.js',
  'web/hw-game-hours.js',
  'web/hw-activity.js',
  'web/hw-teacher-nav.js',
  'web/hw-teacher-drag.js',
  'web/hw-teacher-asgn.js',
  'web/hw-teacher-review.js',
  'web/hw-teacher.js',
  'web/hw-student-home.js',
  'web/hw-student-audio.js',
  'web/hw-student-runners.js',
  'web/hw-student.js',
  'web/hw-api.js',
  'web/hw-teacher-api.js',
  'web/rhythm-rush-data.js',
  'web/rhythm-rush-audio.js',
  'web/rhythm-rush-notation.js',
  'web/rhythm-rush.js',
  'web/gate-singer-audio.js',
  'web/gate-singer-render.js',
  'web/gate-singer.js',
  'web/sw.js'
];
for (const f of jsFiles) {
  const src = read(f);
  check(`file exists: ${f}`, src !== null);
  if (src !== null) {
    try {
      new Function(src);
      check(`syntax ok: ${f}`, true);
    } catch (e) {
      check(`syntax ok: ${f}`, false, String(e));
    }
  }
}

const indexHtml = read('web/index.html') || '';
const swJs = read('web/sw.js') || '';
const stylesCss = read('web/styles.css') || '';
const appJs = read('web/app.js') || '';
const windowsJs = read('web/windows.js') || '';
const inkJs = read('web/ink.js') || '';
const pdfJs = read('web/pdfview.js') || '';
const sightJs = (read('web/sight-gen.js') || '') + '\n' + (read('web/sight-build.js') || '') + '\n' + (read('web/sight-print.js') || '') + '\n' + (read('web/sight.js') || '');
const scoreJs = (read('web/score-parser.js') || '') + '\n' + (read('web/score-recorder.js') || '') + '\n' + (read('web/score-grader.js') || '') + '\n' + (read('web/score.js') || '');
const toolsJs = read('web/tools.js') || '';
const buildSh = read('build.sh') || '';

// 2. Service worker offline cache parity with index.html
{
  const assetRe = /(?:<script\s+src="([^"]+)"|<link\s+rel="stylesheet"\s+href="([^"]+)")/g;
  let m;
  while ((m = assetRe.exec(indexHtml)) !== null) {
    const raw = m[1] || m[2];
    if (/^https?:\/\//.test(raw)) continue;
    const clean = raw.split('?')[0];
    check(`sw.js caches ${clean}`, swJs.includes(`'${clean}'`) || swJs.includes(`"${clean}"`),
      `referenced in web/index.html (${raw}) but missing from FILES in web/sw.js`);
  }
}

// 2a. Every built-in background has its picture, works offline, and none that classes already use has gone missing.
{
  const keys = [...((appJs.match(/const BACKGROUNDS = \[[\s\S]*?\n\];/) || [''])[0]).matchAll(/\['([a-z]+)', '/g)].map(m => m[1]);
  for (const k of keys) {
    check(`background ${k} has its picture`, (read(`web/backgrounds/${k}.svg`) || '').includes('<svg'), `web/backgrounds/${k}.svg is missing`);
    check(`sw.js caches background ${k}`, swJs.includes(`'backgrounds/${k}.svg'`), 'add it to FILES in web/sw.js');
  }
  for (const k of ['risers', 'keys', 'staff', 'spotlight', 'waves', 'sunset', 'notes', (appJs.match(/image: 'bg:([a-z]+)'/) || [])[1]])
    check(`background ${k} is still offered`, keys.includes(k), 'saved classes use this key, so it must stay in BACKGROUNDS');
}

// 2b. The grading card's wording lives in gr-why.js: every page that loads grade.js loads it right after.
for (const page of ['index', 'hw', 'gate-singer', 'embed-classroom', 'embed-hw-student', 'embed-hw-teacher', 'embed-score', 'embed-sight']) {
  const html = read(`web/${page}.html`) || '';
  if (!/src="grade\.js/.test(html)) continue;
  check(`${page}.html loads gr-why.js after grade.js`, /src="grade\.js[^"]*"><\/script>\s*<script src="gr-why\.js/.test(html));
}

// 3. Zoom & Scrolling invariants (the areas most prone to accidental regression)
// 3a. PDF viewer: 2D scroll + 60fps CSS resize + focal-point zoom + sharp re-render
check('PDF CSS: .pdfv-view uses overflow: auto',
  /\.pdfv-view\s*\{[^}]*overflow:\s*auto\s*;/.test(stylesCss));
check('PDF CSS: .pdfv-pages allows 2D growth (min-width: 100% + width: max-content)',
  /\.pdfv-pages\s*\{[^}]*min-width:\s*100%\s*;[^}]*width:\s*max-content\s*;/.test(stylesCss));
check('PDF JS: view.style.overflow = auto (not overflowY-only)',
  pdfJs.includes("view.style.overflow = 'auto';"));
check('PDF JS: applyPdfZoom anchors scroll around pointer and debounces reRenderSharp',
  pdfJs.includes('const reRenderSharp = () =>') &&
  pdfJs.includes('w.dataset.baseW') &&
  pdfJs.includes('view.scrollLeft = Math.max(0, contentX * ratio - px)') &&
  pdfJs.includes('view.scrollTop = Math.max(0, contentY * ratio - py)'));
check('PDF JS: __zoomBy / __zoomToggle forward (x, y) and wheel/gesturechange are wired',
  pdfJs.includes('host.__zoomBy = (factor, x, y)') &&
  pdfJs.includes('host.__zoomToggle = (x, y)') &&
  pdfJs.includes("host.addEventListener('wheel'") &&
  pdfJs.includes("host.addEventListener('gesturechange'"));

// 3b. Unified pinch-zoom router in app.js
check('Pinch router: window.__pinch delegates to Score, Sight, Piano, and PDF before window/stage',
  appJs.includes('window.__pinch = (x, y, mag, phase)') &&
  appJs.includes("const spRoot = hit?.closest('.sp-root')") &&
  appJs.includes("const srHost = hit?.closest('.sr-host')") &&
  appJs.includes("const pnHost = hit?.closest('.pn-seq')") &&
  appJs.includes("const pdfHost = hit?.closest('.pdf-host')") &&
  appJs.includes('pdfHost.__zoomBy(1 + mag, x, y)'));
check('Pinch router: zoomApply guards .sr-host / .sp-root from double CSS scaling',
  appJs.includes("if (box.querySelector('.sr-host, .sp-root')) { st.zoom = 1; st.zx = 0; st.zy = 0; }"));

// 3c. Sight Reading zoom & isolated staff scrollbar
check('Sight Reading CSS: .sr-host and .sr lock outer overflow hidden',
  /\.sr-host\s*\{[^}]*overflow:\s*hidden\s*;/.test(stylesCss) &&
  /\.sr\s*\{[^}]*height:\s*100%\s*;[^}]*max-height:\s*100%\s*;[^}]*overflow:\s*hidden\s*;/.test(stylesCss));
check('Sight Reading CSS: .sr-staff has isolated overflow: auto scrollbar',
  /\.sr-staff\s*\{[^}]*flex:\s*1 1 0\s*;[^}]*overflow:\s*auto\s*;/.test(stylesCss));
check('Sight Reading JS: vector zoom via staffEl.__zoom (not CSS zoom) + pinch listeners',
  sightJs.includes("staffEl.style.zoom = ''") &&
  sightJs.includes('staffEl.__zoom = z') &&
  sightJs.includes('host.__zoomBy =') &&
  sightJs.includes("host.addEventListener('wheel'") &&
  sightJs.includes("host.addEventListener('gesturechange'"));

// 3d. Score Practice zoom & scroll
check('Score Practice CSS: .sp-score keeps overflow: auto',
  /\.sp-score\s*\{[^}]*overflow:\s*auto\s*;/.test(stylesCss));
check('Score Practice JS: ctl.zoomBy + root.__zoomBy + wheel/gesturechange intact',
  scoreJs.includes('ctl.zoomBy = (f, cx, cy)') &&
  scoreJs.includes('root.__zoomBy = ctl.zoomBy') &&
  scoreJs.includes('root.__zoomToggle =') &&
  scoreJs.includes("sc.addEventListener('wheel'") &&
  scoreJs.includes("sc.addEventListener('gesturechange'"));

// 3e. Piano warm-up staff zoom & scroll
check('Piano CSS: .pq-staff-wrap overflow hidden and .pq-staff overflow auto',
  /\.pq-staff-wrap\s*\{[^}]*overflow:\s*hidden\s*;/.test(stylesCss) &&
  /\.pq-staff\s*\{[^}]*overflow:\s*auto\s*;/.test(stylesCss));
check('Piano JS: __pianoZoomBy and wheel listener on .pq-staff-wrap intact',
  toolsJs.includes('h.__pianoZoomBy =') &&
  toolsJs.includes("wrap.addEventListener('wheel'"));

// 4. Present screen stacking / z-index contracts
check('Stacking CSS: .p-head z-index 50',
  /\.p-head\s*\{[^}]*z-index:\s*50\s*;/.test(stylesCss));
check('Stacking CSS: .p-dock z-index 50',
  /\.p-dock\s*\{[^}]*z-index:\s*50\s*;/.test(stylesCss));
check('Stacking CSS: .ink z-index 20',
  /\.ink\s*\{[^}]*z-index:\s*20\s*;/.test(stylesCss));
check('Stacking CSS: .p-wins z-index 6',
  /\.p-wins\s*\{[^}]*z-index:\s*6\s*;/.test(stylesCss));
check('Stacking JS: placeInkBar and INK_UI present',
  inkJs.includes('const INK_UI =') && inkJs.includes('function placeInkBar()'));

// 5. Persistent identifiers (never rename)
check('Persistent ID: local.rehearsal.app in build.sh',
  buildSh.includes('<string>local.rehearsal.app</string>'));
check('Persistent ID: localStorage key rehearsal in app.js',
  appJs.includes("localStorage.getItem('rehearsal')") &&
  appJs.includes("localStorage.setItem('rehearsal'"));
check('Persistent ID: IndexedDB rehearsal-files in app.js',
  appJs.includes("indexedDB.open('rehearsal-files'"));

// 6. iPad / web shell seam guard
check('iPad shell: viewport-fit=cover and dark html.web overscroll-behavior: none',
  indexHtml.includes('viewport-fit=cover') &&
  indexHtml.includes('html.web { background: #1b2a3d; overscroll-behavior: none; }'));

// 6b. A window snapped to half a screen: the side panel must stack above the stage (with !important, because
// app.js sets the column widths directly on .p-body) instead of squeezing the stage to nothing.
check('Narrow window: side panel stacks above the stage',
  /@media\s*\(max-width:\s*900px\)\s*\{[^}]*\.p-body:not\(\.full\)\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*!important/.test(stylesCss));

// 6c. Homework piano guide: never plays unless the student ticks "headphones", and a teacher's own
// practice setting must not leak into published assignments.
{
  const sp = (read('web/score-grader.js') || '') + '\n' + (read('web/score.js') || ''), stu = (read('web/hw-student.js') || '') + '\n' + (read('web/hw-student-runners.js') || ''), drw = read('web/hw-teacher-drawer.js') || '';
  check('Piano guide: score.js grading guide uses piano on its own gain into GR.out, only when not tapping',
    /if \(st\.gradeGuide && !tap\) \{[\s\S]{0,400}guideG\.connect\(GR\.out\)[\s\S]{0,900}spPianoNote\(guideG/.test(sp));
  check('Piano guide: student spState forces gradeGuide:false until the headphones tick',
    /gradeGuide: false,[^\n]*\n\s*layout: 'v'/.test(stu) && stu.includes('id="hw-sp-hp"') && !stu.includes("rehearsal-hw-guide-hp"));   // never remembered: shared devices must start unticked
  check('Piano guide: teacher build publishes guidePiano and forces gradeGuide:false',
    /guidePiano: !!D\.scoreGuide[^\n]*\n\s*gradeGuide: false/.test(drw));
}

// 7. Protected zones manifest is valid JSON
{
  const raw = read('tests/protected-zones.json');
  let ok = false;
  try { const j = JSON.parse(raw); ok = Array.isArray(j.zones) && j.zones.length > 0; } catch (e) {}
  check('Protected zones manifest parses cleanly', ok);
}

// 8. Combined classic-script scope check (catches duplicate top-level const/let across web/index.html scripts)
{
  const scriptRe = /<script\s+src="([^"]+)"/g;
  let m;
  const sources = [];
  while ((m = scriptRe.exec(indexHtml)) !== null) {
    const raw = m[1].split('?')[0];
    if (/^https?:\/\//.test(raw) || raw.startsWith('vendor/')) continue;
    const src = read('web/' + raw);
    if (src !== null) sources.push(`// --- ${raw} ---\n` + src.replace(/^\s*'use strict';\s*/gm, ''));
  }
  // Files app.js loads later (SCAN_FIX_FILES) join the same shared scope, so a clash with them must fail here too.
  const lazy = (appJs.match(/^const SCAN_FIX_FILES = \[([^\]]*)\]/m) || [, ''])[1].match(/'[^']+\.js'/g) || [];
  check('app.js lists its lazy-loaded Scan & fix scripts (SCAN_FIX_FILES)', lazy.length > 0);
  for (const q of lazy) {
    const raw = q.slice(1, -1);
    if (raw.startsWith('vendor/')) continue;
    const src = read('web/' + raw);
    check(`lazy-loaded ${raw} exists`, src !== null);
    if (src !== null) sources.push(`// --- ${raw} (lazy) ---\n` + src.replace(/^\s*'use strict';\s*/gm, ''));
  }
  let scopeOk = false, scopeErr = '';
  try {
    new Function(sources.join('\n;\n'));
    scopeOk = true;
  } catch (e) {
    scopeErr = String(e);
  }
  check('index.html classic script chain has no duplicate top-level const/let collisions', scopeOk, scopeErr);

  // Also verify standalone/embed multi-script pages for duplicate top-level const/let collisions.
  for (const page of ['web/embed-classroom.html', 'web/hw.html', 'web/embed-hw-student.html']) {
    const html = read(page) || '';
    const pageSrcs = [];
    const re2 = /<script\s+src="([^"]+)"/g;
    let m2;
    while ((m2 = re2.exec(html)) !== null) {
      const raw = m2[1].split('?')[0];
      if (/^https?:\/\//.test(raw) || raw.startsWith('vendor/')) continue;
      const src = read('web/' + raw);
      if (src !== null) pageSrcs.push(`// --- ${raw} ---\n` + src.replace(/^\s*'use strict';\s*/gm, ''));
    }
    let pageOk = false, pageErr = '';
    try { new Function(pageSrcs.join('\n;\n')); pageOk = true; } catch (e) { pageErr = String(e); }
    check(`${page} classic script chain has no duplicate top-level const/let collisions`, pageOk, pageErr);
  }
}

// 9. Anti-bloat file-size ratchets (put new features in dedicated web/<feature>.js/.css files)
{
  const appLines = appJs.split('\n').length;
  const cssLines = stylesCss.split('\n').length;
  check(`Anti-bloat ratchet: web/app.js <= 4800 lines (currently ${appLines})`, appLines <= 4800,
    'Extract new features into dedicated web/<feature>.js files instead of growing web/app.js');
  check(`Anti-bloat ratchet: web/styles.css <= 3250 lines (currently ${cssLines})`, cssLines <= 3250,
    'Extract new styles into dedicated web/<feature>.css files instead of growing web/styles.css');
}

// 10. PDF safety: every PDF.js open turns off eval, so a booby-trapped PDF can't run its own code
// (CVE-2024-4367, PDF.js before 4.2.67). Covers the always-loaded scripts and the lazy Scan & fix ones.
{
  const lazyJs = ((appJs.match(/^const SCAN_FIX_FILES = \[([^\]]*)\]/m) || [, ''])[1].match(/'[^']+\.js'/g) || [])
    .map(q => q.slice(1, -1)).filter(f => !f.startsWith('vendor/')).map(f => 'web/' + f);
  let calls = 0;
  for (const f of [...new Set([...jsFiles, ...lazyJs])]) {
    const src = read(f);
    if (!src) continue;
    const re = /getDocument\(\s*\{([^}]*)\}/g;
    let m;
    while ((m = re.exec(src)) !== null) {
      calls++;
      const line = src.slice(0, m.index).split('\n').length;
      check(`PDF opened safely (isEvalSupported) at ${f}:${line}`, /isEvalSupported|PDF_SAFE_OPTS/.test(m[1]),
        'pass isEvalSupported: false (or ...PDF_SAFE_OPTS) to getDocument');
    }
    check(`no bare getDocument() call in ${f}`, !/getDocument\(\s*[^{\s]/.test(src), 'pass an options object with isEvalSupported: false');
  }
  check('found the PDF.js getDocument calls to check', calls >= 3, `found ${calls}`);
  check('PDF_SAFE_OPTS turns eval off', /PDF_SAFE_OPTS = \{ isEvalSupported: false \}/.test(pdfJs));
}

// 12. The student page (hw.html) loads the 1.1 MB notation engine only when a student opens something
// that draws music (hw-notation.js). A plain <script> tag for it would undo that on every sign-in.
{
  const hwHtml = read('web/hw.html') || '';
  for (const f of ['vendor/vexflow.js', 'sight.js', 'score.js']) {
    check(`hw.html doesn't load ${f} up front`, !new RegExp(`<script[^>]+src="${f.replace(/[.\/]/g, '\\$&')}`).test(hwHtml),
      'let hw-notation.js load it (hwNotationReady / hwVexReady)');
  }
  const lazy = read('web/hw-notation.js') || '';
  check('hw-notation.js loads vexflow, rhythm-core, sight and score in order', /HW_VEX_FILE = 'vendor\/vexflow\.js'/.test(lazy) && /\[HW_VEX_FILE, 'rhythm-core\.js[^']*', 'sight-gen\.js[^']*', 'sight-build\.js[^']*', 'sight-print\.js[^']*', 'sight\.js[^']*', 'score-parser\.js[^']*', 'score-recorder\.js[^']*', 'score-grader\.js[^']*', 'score\.js[^']*'\]/.test(lazy));
  check('hw.html loads hw-notation.js before hw-student.js', hwHtml.indexOf('hw-notation.js') > 0 && hwHtml.indexOf('hw-notation.js') < hwHtml.indexOf('hw-student.js'));
}

// 11. The privacy pages exist twice: in the app (web/) and on the marketing site (site/), which adds its
// own header and links. The policy text in <main> must say the same thing in both places, apart from
// the few lines that point to the other copy's addresses.
{
  const policy = src => ((src || '').match(/<main[\s\S]*<\/main>/) || [''])[0].split('\n')
    .filter(l => !/Full Policy:|SDPC National Data Privacy Agreement \(NDPA\) requests/.test(l)).join('\n');
  for (const f of ['privacy.html', 'privacy-sdpc.html']) {
    const a = policy(read('web/' + f)), b = policy(read('site/' + f));
    check(`web/${f} and site/${f} say the same policy`, a.length > 1000 && a === b,
      'make the same text change in both copies');
  }
}

// 13. Text editor (board.js / board.css / app.js): preserve boldness/italic/underline styles, keep single-column
// text out of CSS multi-column layout, and keep the live Text tab editor mounted across blur/window focus changes.
{
  const boardJs = read('web/board.js') || '', boardCss = read('web/board.css') || '';
  check('Text editor: boardStyleOf preserves font-weight, font-style, and text-decoration',
    boardJs.includes("out.push('font-weight:' + fw)") &&
    boardJs.includes("out.push('font-style:' + s.fontStyle)") &&
    boardJs.includes("out.push('text-decoration:'"));
  check('Text editor: board.css uses column-count: auto by default and scopes multi-column to data-cols=2/3',
    /\.board\s+\.board-text\s*\{[^}]*column-count:\s*auto\s*;/.test(boardCss) &&
    boardCss.includes('.board[data-cols="2"] .board-text, .board[data-cols="3"] .board-text') &&
    /column-count:\s*var\(--board-cols\)/.test(boardCss));
  check('Text editor: app.js keeps live board DOM mounted across blur when board signature matches',
    appJs.includes('const keepBoard =') && appJs.includes('if (!keepSight && !keepBoard)'));
}

// 14. Window isolation, tick error guard, and service worker cache versioning.
{
  check('renderWins: reconciles per window via _winHTML and keeps WIN.sig dirty when a typing window is skipped',
    windowsJs.includes('cur._winHTML === html') &&
    windowsJs.includes('cur.replaceWith(next)') &&
    windowsJs.includes('if (!skipped) WIN.sig = sig;') &&
    windowsJs.includes('mountSightHosts(el)'));
  check('Runtime errors: tick() is guarded and APP_ERRORS deduplicates consecutive errors',
    appJs.includes('const APP_ERRORS = []') &&
    appJs.includes('APP_LAST_ERR') &&
    appJs.includes('function recordAppError(') &&
    appJs.includes('try { tick(); } catch (e) { recordAppError('));
  check('Service worker: CACHE_VER stamped at build time, offline fallbacks preserved, old caches pruned',
    swJs.includes("const CACHE_VER = 'dev'") &&
    swJs.includes("const CACHE = 'rehearsal-app-' + CACHE_VER") &&
    swJs.includes('caches.match(f, { ignoreSearch: true })') &&
    swJs.includes("caches.keys().then"));
}

// 15. Notation UI layout contracts across hw.html, embed-sight.html, and embed-score.html:
// all three must load notation-ui.css (so .sr-body-wrap / .sp-body-wrap fill their stage), and
// .hw-free-stage must never fall back to height: auto (which collapses .sr-body-wrap to 0px).
{
  const hwCss = read('web/hw.css') || '';
  for (const page of ['web/hw.html', 'web/embed-sight.html', 'web/embed-score.html']) {
    const html = read(page) || '';
    check(`${page} loads notation-ui.css`, /<link[^>]+href="notation-ui\.css"/.test(html));
  }
  check('web/hw.css keeps .hw-free-stage sized (not height: auto)',
    /\.hw-stage\.hw-free-stage\s*\{[^}]*height:\s*clamp\(/.test(hwCss) &&
    !/\.hw-free-stage\s*\{\s*height:\s*auto\b/.test(hwCss));
}

// 16. HDMI / external display sync & immediate Present updates:
// Mac app disables App Nap, refreshes windows on display/scale changes, and Present actions call tick() right away.
{
  const mainSwift = read('native/main.swift') || '';
  check('web/app.js exposes window.__displayRefresh', /window\.__displayRefresh\s*=/.test(appJs));
  check('web/app.js calls tick() immediately on class pin, stage tab, agenda step, and signal actions',
    /^\s*pin:\s*el\s*=>[^\n]*tick\(\)/m.test(appJs) &&
    /^\s*stage:\s*el\s*=>[^\n]*tick\(\)/m.test(appJs) &&
    /^\s*'agenda-prev':\s*\(\)\s*=>[^\n]*tick\(\)/m.test(appJs) &&
    /^\s*'agenda-next':\s*\(\)\s*=>[^\n]*tick\(\)/m.test(appJs) &&
    /^\s*signal:\s*el\s*=>[^\n]*tick\(\)/m.test(appJs));
  check('native/main.swift handles App Nap, display/scale changes, and WebContent process resets',
    mainSwift.includes('beginActivity') &&
    mainSwift.includes('didChangeScreenParametersNotification') &&
    mainSwift.includes('windowDidChangeScreen') &&
    mainSwift.includes('windowDidChangeBackingProperties') &&
    mainSwift.includes('webViewWebContentProcessDidTerminate'));
}

// One way to load a file on first use: loadOnce / loadInOrder in web/load.js, which skips a file already on the
// page (loading a script twice throws).
{
  const swFiles = ((read('web/sw.js') || '').match(/'[^'\/]+\.js'/g) || []).map(q => q.slice(1, -1));
  check('sw.js lists load.js', swFiles.includes('load.js'));
  const extra = swFiles.filter(f => f !== 'load.js' && f !== 'sw.js' && /createElement\(\s*['"]script['"]\s*\)/.test(read('web/' + f) || ''));
  check('no script loaders outside web/load.js (use loadOnce / loadInOrder)', !extra.length, extra.join(', '));
}

// Browser Scan & Fix: module parity (SCAN_FIX_FILES <-> disk <-> sw.js), the reader outlives app updates,
// signing out forgets kept scans, and a release never turns it on without the reader files.
{
  const scanFixList = ((appJs.match(/^const SCAN_FIX_FILES = \[([^\]]*)\]/m) || [, ''])[1].match(/'[^']+'/g) || [])
    .map(q => q.slice(1, -1));
  const scanFixJs = scanFixList.filter(f => /^scan-[^/]+\.js$/.test(f));
  check('SCAN_FIX_FILES lists Scan & Fix modules', scanFixJs.length > 0);
  for (const f of scanFixJs) {
    const src = read('web/' + f);
    check(`Scan & Fix module exists: web/${f}`, src !== null);
    if (src !== null) {
      try {
        new Function(src);
        check(`Scan & Fix syntax ok: web/${f}`, true);
      } catch (e) {
        check(`Scan & Fix syntax ok: web/${f}`, false, String(e));
      }
    }
    check(`sw.js caches Scan & Fix module ${f}`, swJs.includes(`'${f}'`) || swJs.includes(`"${f}"`),
      `listed in SCAN_FIX_FILES in web/app.js but missing from FILES in web/sw.js`);
  }
  const swScanJs = [...new Set((swJs.match(/['"]scan-[^'"/]+\.js['"]/g) || []).map(q => q.slice(1, -1)))];
  for (const f of swScanJs) {
    check(`SCAN_FIX_FILES includes sw.js Scan & Fix module ${f}`, scanFixJs.includes(f),
      `cached in web/sw.js but missing from SCAN_FIX_FILES in web/app.js`);
  }
  const sw = read('web/sw.js') || '', reader = (sw.match(/READER = '([^']+)'/) || [])[1] || '';
  check('app updates leave the scan reader saved', reader && !reader.startsWith('rehearsal-app'), reader);
  const kept = ((read('web/scan-local-client.js') || '').match(/STORE = '([^']+)'/) || [])[1];
  const api = read('web/hw-teacher-api.js') || '';
  check('signing out deletes kept scans', kept && api.includes(`caches.delete('${kept}')`), kept);
  check('all three ways out forget the teacher', (api.match(/forgetTeacher\(\);/g) || []).length === 3);
  const release = read('release.sh') || '';
  const switches = (read('web/dock.js') || '').match(/^const BROWSER_SCAN_ENABLED = (true|false);$/m);
  check('the browser scan switch is written the way release.sh looks for it', switches
    && release.includes("SCAN_ON='const BROWSER_SCAN_ENABLED = true;'") && release.includes('add-runtime.sh "$dir"')
    && release.includes('add-runtime.sh --build'));
}

print(`invariants: ${passed} passed, ${failures} failed`);
if (failures > 0) {
  throw new Error(`${failures} invariant check(s) failed`);
}
