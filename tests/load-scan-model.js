'use strict';
// Shared JavaScriptCore loader for the split Scan & Fix score-model modules.
// Keep this list in sync with SCAN_FIX_FILES in web/app.js.
for (const f of [
  'web/scan-xml-zip.js',
  'web/scan-playback.js',
  'web/scan-tap-map.js',
  'web/scan-split-parts.js',
  'web/scan-measure-copy.js',
  'web/scan-consistency.js',
  'web/scan-rhythm-fix.js',
  'web/scan-markings.js',
  'web/scan-note-input.js',
  'web/scan-voices-tap.js',
  'web/scan-signatures.js',
  'web/scan-tempo-key.js',
  'web/scan-tuplets.js',
  'web/scan-roadmap.js',
  'web/scan-measure-merge.js',
  'web/scan-page-append.js',
  'web/scan-model.js',
]) load(f);
