// The student page loads the music notation engine (VexFlow, Sight Reading, Score Practice: about
// 1.1 MB) only when a student opens something that draws music, so signing in, the class list and
// the games start faster on a slow Chromebook. (Opening any assignment still loads it: the runner
// starts on the notation tabs.)
//   await hwNotationReady()  -> true once vexflow.js, sight.js and score.js have run (false if offline)
//   await hwVexReady()       -> true once vexflow.js alone has run (worksheets draw staffs with it)
// The ?v= numbers match what hw.html used to load, so the service worker's saved copies still apply.
const HW_VEX_FILE = 'vendor/vexflow.js';
const HW_NOTATION_FILES = [HW_VEX_FILE, 'sight.js?v=15', 'score.js?v=14'];
const HW_LOADED = {};

function hwLoadScript(src) {
  return (HW_LOADED[src] ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = false;
    s.onload = () => resolve(true);
    s.onerror = () => { delete HW_LOADED[src]; s.remove(); reject(new Error('Could not load ' + src)); };
    document.head.appendChild(s);
  }));
}

async function hwVexReady() {
  if (window.Vex) return true;
  try { return await hwLoadScript(HW_VEX_FILE); } catch { return false; }
}

async function hwNotationReady() {
  try {
    for (const f of HW_NOTATION_FILES) await hwLoadScript(f);   // in order: sight.js needs VexFlow, score.js needs sight.js
  } catch {
    return false;
  }
  // hw-student.js wraps Score Practice's grade button to save takes; it can only do that once score.js exists.
  if (typeof hwInstallScoreHook === 'function') hwInstallScoreHook();
  return true;
}
