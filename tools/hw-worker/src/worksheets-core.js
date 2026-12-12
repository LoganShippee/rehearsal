// The worksheet question builder and grader, shared with the browser. The browser loads web/ws-*.js as
// plain scripts; the server imports the very same files, so the answer key a student is graded against
// can never drift from what the worksheet page uses. They attach to globalThis.WS.

import '../../../web/ws-format.js';
import '../../../web/ws-gens.js';
import '../../../web/ws-gens-rhythm.js';
import '../../../web/ws-gens-pitch.js';
import '../../../web/ws-gens-words.js';
import '../../../web/ws-marks.js';
import '../../../web/notation-glyphs.js';
import '../../../web/ws-diagrams.js';
import '../../../web/ws-grade.js';

export const WS = globalThis.WS;
