'use strict';
/* The Homework Setup Guide, on the teacher's real account. Shown by tour-guide.js; start it with TOUR_HW.start().
   Part 1 gets a class ready (sign in, make a class, add students, how students sign in, first homework). Steps that are
   already done are passed over, and each moves on by itself once the teacher has done it.
   The guide only reads the screen. Anything it creates comes from the teacher's own clicks. */
(function () {
  const $1 = sel => document.querySelector(sel);
  const inRoot = sel => $1(`#hw-teacher-root ${sel}`);
  const HWT = () => window.HW_TEACHER;
  const G = () => HWT()?.guideState?.() || { signedIn: false, ready: false, S: {} };
  const classes = () => (G().S.classes || []).filter(c => !c.archivedAt);
  const hasClass = () => G().signedIn && classes().length > 0;
  const startSteps = () => window.HWT_START?.steps(G().S) || [];
  const hasStudents = () => (G().S.students || []).some(s => !s.isTest && !s.archivedAt) || !!startSteps()[1]?.done;
  const hasHomework = () => (G().S.assignments || []).length > 0 || !!startSteps()[2]?.done;

  // Switch Homework pages with the tab buttons when they're on screen (no full redraw), otherwise open the tab.
  function showPage(sub) {
    const tab = inRoot(`[data-hwt="subtab"][data-subtab="${sub}"]`);
    if (tab) { if (!tab.classList.contains('on')) tab.click(); }
    else HWT()?.openHomeworkTab(sub);
  }

  // Windows the Assign step can open (the picker, then a worksheet). While one is open the card points at it.
  const POPUPS = [
    { sel: '#hw-assign-drawer', panel: '.hwt-drawer' },
    { sel: '#hwt-ws-modal' },
  ];
  function openPopup() {
    for (const p of POPUPS) {
      const el = $1(p.sel);
      if (el && el.offsetWidth) return { ...p, el: (p.panel && el.querySelector(p.panel)) || el.firstElementChild || el };
    }
    return null;
  }

  const loading = () => G().signedIn && !G().ready;
  const SETUP = 'Get your class ready';

  const STEPS = [
    {
      section: SETUP,
      title: 'Sign in',
      text: 'Sign in with Google, or have a sign-in code emailed to you. This card carries on by itself once you are in.',
      note: 'Your classes and students are saved to your account, so they are there on any computer you sign in to.',
      nextLabel: 'Skip',
      open: () => HWT()?.openHomeworkTab('gradebook'),
      target: () => inRoot('.hwt-auth-card'),
      // Wait for the classes to load too, so the next steps know what's already done.
      done: () => G().signedIn && G().ready,
    },
    {
      section: SETUP,
      title: 'Make a class',
      text: () => loading() ? 'Loading your classes…'
        : inRoot('[data-hwt-input="new-class-name"]')
          ? 'Type a name, like <b>Choir, Period 2</b>, and press <b>Create Class</b>.'
          : `Press <b>${(inRoot('.hwt-main [data-hwt="toggle-new-class"]') || inRoot('[data-hwt="toggle-new-class"]'))?.textContent.trim() || '+ New Class'}</b> to make your first class.`,
      note: () => loading() ? '' : 'Make one class for each period, so each has its own students and Class Code.',
      skip: () => !G().signedIn,
      open: () => showPage('setup'),
      target: () => loading() ? null
        : inRoot('[data-hwt-input="new-class-name"]')?.closest('.hwt-bulk-box')
          || inRoot('.hwt-main [data-hwt="toggle-new-class"]') || inRoot('[data-hwt="toggle-new-class"]'),
      done: () => G().ready && hasClass(),
    },
    {
      section: SETUP,
      title: 'Add your students',
      text: 'Type each name and press <b>Add</b>, or press <b>Bulk Paste List</b> to paste your whole roster at once.',
      skip: () => !hasClass(),
      open: () => showPage('students'),
      target: () => inRoot('[data-hwt-input="stu-name"]')?.closest('.card'),
      done: () => G().ready && hasStudents(),
    },
    {
      section: SETUP,
      title: 'How students sign in',
      text: '<b>Easiest: the Class Code, then tap your name.</b> Put the code on the board with <b>Show on screen</b>. Each student types it once, then taps their name. Here you choose whether a new device waits for your OK.',
      note: 'Other ways: printed sign-in codes from the Students page, or Google sign-in (works in some districts, not others).',
      skip: () => !hasClass(),
      open: () => showPage('setup'),
      target: () => {
        const devices = inRoot('[data-hwt-devices]');
        return devices && devices.offsetHeight ? devices : inRoot('.hwt-joincode-big');
      },
    },
    {
      section: SETUP,
      title: 'Assign your first homework',
      nextLabel: 'Skip',
      skip: () => !hasClass(),
      open: () => showPage('assignments'),
      update: st => {
        const open = !!openPopup();
        if (open) st.opened = true;
        else if (st.opened) { st.opened = false; st.closed = true; }
      },
      text: st => openPopup()
        ? 'Pick a kind of homework. Choose one, fill it in and press <b>Assign</b>. Not ready? Close it with <b>✕</b>. Nothing is saved until you press Assign.'
        : st.closed
          ? 'Nothing was saved. Press <b>+ Assign</b> when you are ready, or skip this for now.'
          : 'Press <b>+ Assign</b> to give homework: sight reading, a piece to sing or play, a recording or a theory worksheet.',
      target: () => openPopup()?.el || inRoot('[data-hwt="open-assign-picker"]'),
      done: () => G().ready && hasHomework() && !openPopup(),
    },

    // ---------- The end
    {
      title: 'You’re all set',
      text: () => (hasClass() ? 'Your class is ready for homework.'
        : G().signedIn ? 'When you are ready, make a class on the Class settings page.'
          : 'When you are ready, sign in on the Homework tab and make a class.')
        + ' You can run this guide again any time from Help &amp; Tutorials.',
      buttons: [{ label: 'Done', primary: true }],
    },
  ];

  function start() {
    const guide = window.TOUR_GUIDE;
    if (!guide || !HWT()) return false;
    HWT().openHomeworkTab(G().signedIn ? 'setup' : 'gradebook');
    // Signed in: wait (up to 10 s) for the classes to load, so steps that are already done are passed over.
    let waited = 0;
    const go = () => {
      if (G().signedIn && !G().ready && waited < 10000) { waited += 150; setTimeout(go, 150); return; }
      guide.start(STEPS);
    };
    go();
    return true;
  }

  window.TOUR_HW = { start, STEPS };
  // Help & Tutorials button. Works signed in or not: the first step is signing in.
  if (typeof A !== 'undefined') A['hw-guide'] = () => { start(); };
})();
