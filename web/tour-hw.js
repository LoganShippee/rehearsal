'use strict';
/* The Homework tour: a demo with made-up students, one step at a time, using the real Homework screens.
   ("Demo mode" to teachers; "practice" in the code.) It starts fresh each time and never touches the teacher's account (see enterPractice in hw-teacher-api.js).
   Steps are shown by tour-guide.js. Start it with TOUR_HW.start() from anywhere. */
(function () {
  const $1 = sel => document.querySelector(sel);
  const HWT = () => window.HW_TEACHER;

  // Switch Homework pages with the tab buttons when they're on screen (no full redraw), otherwise open the tab.
  function showPage(sub) {
    const tab = $1(`#hw-teacher-root [data-hwt="subtab"][data-subtab="${sub}"]`);
    if (tab) { if (!tab.classList.contains('on')) tab.click(); }
    else HWT()?.openHomeworkTab(sub);
  }

  const reviewOpen = () => { const m = $1('#hw-sub-modal'); return !!(m && m.offsetWidth); };

  const STEPS = [
    {
      title: 'This is a demo',
      text: 'These students are made up, so try anything. Nothing you do here reaches your account or your real students. You can leave the demo any time with the button up here.',
      open: () => showPage('assignments'),
      target: '.hwt-practice-bar',
    },
    {
      title: 'Assign homework',
      text: 'Press <b>+ Assign</b> to give homework: sight reading, a piece of music, a recording or a theory worksheet. Have a look around. You can close it without saving.',
      open: () => showPage('assignments'),
      target: '#hw-teacher-root [data-hwt="open-assign-picker"]',
    },
    {
      title: 'Grade turned-in work',
      text: 'Each box is one student’s turned-in work. Open one to listen, change the grade or add a comment, then close it.',
      open: () => showPage('gradebook'),
      // Inside the open recording, point at the comment buttons; otherwise at the first turned-in box.
      target: () => reviewOpen()
        ? $1('#hw-sub-modal .hwt-fb-chip') || $1('#hw-sub-modal')
        : $1('#hw-teacher-root button.hwgb-chip[data-hwt="open-sub"]'),
    },
    {
      title: 'Students and sign-in codes',
      text: 'Your roster lives here. Each student gets their own sign-in code. Tick <b>Show codes</b> to see them, then print or copy them to hand out.',
      open: () => { if (reviewOpen()) $1('#hw-sub-modal [data-hwt="sub-close"]')?.click(); showPage('students'); },
      target: () => $1('#hw-teacher-root [data-hwt-change="toggle-show-codes"]')?.closest('label'),
    },
    {
      title: 'What students see',
      text: 'Open <b>⋯</b> on an assignment and choose <b>Preview as Student</b> to see it the way your students will.',
      open: () => showPage('assignments'),
      target: () => $1('#hw-teacher-root .hwt-more[open] [data-hwt="preview-asgn"]') || $1('#hw-teacher-root .hwt-more-btn'),
    },
    {
      title: 'You’re ready',
      text: 'When you’re ready, leave the demo and sign in to set up your real class. Nothing from the demo is kept.',
      buttons: [
        { label: 'Not now' },
        { label: 'Set up my real class', primary: true, run: () => HWT()?.leavePractice() },
      ],
    },
  ];

  async function start() {
    const hwt = HWT(), guide = window.TOUR_GUIDE;
    if (!hwt?.startPractice || !guide) return false;
    const started = hwt.startPractice();   // switches to practice right away, then loads the made-up class
    hwt.openHomeworkTab('assignments');
    if (!(await started)) return false;
    guide.start(STEPS);
    return true;
  }

  window.TOUR_HW = { start, STEPS };
  // Help & Tutorials button: works signed in or not (the sign-in page has its own link).
  if (typeof A !== 'undefined') A['hw-demo'] = () => { start(); };
})();
