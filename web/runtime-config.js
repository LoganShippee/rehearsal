'use strict';
// Build-time runtime switches (production defaults live here; build.sh writes an override copy
// inside build/*.app for --test, --dev-tools, and --scan-prototype without regex-patching JS).
window.REHEARSAL_RUNTIME = Object.freeze({
  scanPrototype: false,
  scanServerBase: '',
  scanReaderLocal: false
});
