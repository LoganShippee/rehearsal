// The student page loads the music notation engine (VexFlow, Sight Reading, Score Practice: about
// 1.1 MB) only when a student opens something that draws music, so signing in, the class list and
// the games start faster on a slow Chromebook. (Opening any assignment still loads it: the runner
// starts on the notation tabs.)
//   await hwNotationReady()  -> true once vexflow.js, sight.js and score.js have run (false if offline)
//   await hwVexReady()       -> true once vexflow.js alone has run (worksheets draw staffs with it)
// The ?v= numbers match what hw.html used to load, so the service worker's saved copies still apply.
const HW_VEX_FILE = 'vendor/vexflow.js';
const HW_NOTATION_FILES = [HW_VEX_FILE, 'rhythm-core.js', 'sight-gen.js?v=1', 'sight-build.js?v=1', 'sight-print.js?v=1', 'sight.js?v=18', 'score-parser.js?v=1', 'score-recorder.js?v=1', 'score-grader.js?v=1', 'score.js?v=15'];

async function hwVexReady() {
  if (window.Vex) return true;
  try { await loadOnce(HW_VEX_FILE); return true; } catch { return false; }
}

async function hwNotationReady() {
  try {
    await loadInOrder(HW_NOTATION_FILES);   // in order: sight.js needs VexFlow, score.js needs sight.js
  } catch {
    return false;
  }
  // hw-student.js wraps Score Practice's grade button to save takes; it can only do that once score.js exists.
  if (typeof hwInstallScoreHook === 'function') hwInstallScoreHook();
  return true;
}
