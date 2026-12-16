'use strict';
/* The Classroom Setup Guide, on the teacher's real classes. Shown by tour-guide.js; start it with TOUR_SETUP.start().
   Six steps: what you teach, classes & times, a look, a tab, today's plan, then the Present screen, where the
   usual short Present-screen tour takes over. Steps that are already done are passed over, and each moves on by
   itself once the teacher has done it. It only ever adds: nothing the teacher already has is changed or removed. */
(function () {
  const inMain = sel => document.querySelector(`#e-main ${sel}`);
  const cls = () => selClass() || S.classes[0];
  const periodCount = () => S.templates.reduce((n, t) => n + t.periods.length, 0);
  const pasteBox = () => document.querySelector('#sp-modal .sp-card');
  const SECTION = 'Classroom setup';
  let handoff = false;   // the teacher pressed Present: hand over to the Present-screen tour when the guide ends

  // Show a Setup page, without rebuilding it when it's already on screen.
  function showSetup(tab, sub) {
    if (VIEW !== 'edit') go('edit');
    if (TAB === tab && (!sub || PLAN_SUB === sub)) return;
    TAB = tab; if (sub) PLAN_SUB = sub;
    renderEditor();
  }

  // "What do you teach?" adds that program's sample class (plan, warm-up and music tabs) without its bell times.
  function addProgram(p) {
    const c = sampleData().classes.find(x => x.name === p.name) || newClass(p.name);
    c.subtitle = '';
    S.classes.push(c); SEL_CLASS = c.id;
    save(); renderEditor();
  }

  const STEPS = [
    {
      section: SECTION,
      title: 'What do you teach?',
      text: 'Pick one and Rehearsal makes a class for it, with a plan and music tabs you can change. Or skip this and paste your whole class list next.',
      skip: () => S.classes.length > 0,
      open: () => showSetup('classes'),
      get buttons() {
        return [...(window.FIRST_RUN?.PROGRAMS || []).map(p => ({ label: esc(p.label), next: true, run: () => addProgram(p) })),
          { label: 'Skip', next: true }];
      },
    },
    {
      section: SECTION,
      title: st => st.had ? 'Add more classes' : 'Paste classes &amp; times',
      nextLabel: 'Skip',
      open: st => {
        st.base = periodCount(); st.had = S.classes.length > 0;
        // With no classes, Classes shows the paste button; otherwise it's on the Bell schedules page.
        if (st.had) showSetup('planning', 'schedule'); else showSetup('classes');
      },
      text: () => pasteBox()
        ? 'One class per line with its start and end time, like <b>Period 1 &nbsp;Choir &nbsp;8:00 - 8:50</b>. Copying from your school’s bell schedule works too. Check the preview, then press <b>Add</b>.'
        : `Press <b>${inMain('[data-action="paste-open"]')?.textContent.trim() || 'Paste classes & times'}</b>. Rehearsal adds your classes and your bell schedule together.`,
      note: st => st.had && !pasteBox() ? 'It only adds. A class you already have gets the new time as another period.' : '',
      target: () => pasteBox() || inMain('[data-action="paste-open"]'),
      done: st => st.base != null && periodCount() > st.base && !pasteBox(),
    },
    {
      section: SECTION,
      title: 'Pick a look',
      skip: () => !cls(),
      open: st => {
        showSetup('classes');
        SC_OPEN.add('look');
        const fold = inMain('.sc-fold[data-sc-fold="look"]'); if (fold) fold.open = true;
        st.base = JSON.stringify(cls().theme);
      },
      text: st => st.base && JSON.stringify(cls()?.theme) !== st.base
        ? 'Nice. The preview on the right shows it. Try another, or press <b>Next</b>.'
        : `Pick colors and a background for <b>${esc(cls().name)}</b>. The preview on the right changes right away.`,
      note: 'Each class has its own look, so you can tell them apart on the screen.',
      target: () => [inMain('.sc-fold[data-sc-fold="look"] .themes'), inMain('.sc-fold[data-sc-fold="look"] .lp-bgs')].filter(Boolean),
    },
    {
      section: SECTION,
      title: 'Add a tab',
      skip: () => !cls(),
      open: st => { showSetup('classes'); st.id = cls().id; st.base = cls().resources.length; },
      text: () => TAB === 'library'
        ? 'Pick a file and press <b>Add as a tab</b>.'
        : `Tabs are what you show in class: Google Slides, a YouTube video, a web page, or a PDF or picture from your ${DEVICE}. Press <b>+ Link</b> or <b>+ File</b>.`,
      note: () => {
        const n = cls()?.resources.length || 0;
        return n && TAB !== 'library' ? `${esc(cls().name)} already has ${n} ${n === 1 ? 'tab' : 'tabs'}. Add one more, or press <b>Next</b>.` : '';
      },
      target: () => inMain('[data-action="res-add-url"]')?.closest('.card-head'),
      done: st => st.base != null && (S.classes.find(c => c.id === st.id)?.resources.length || 0) > st.base,
    },
    {
      section: SECTION,
      title: 'Today’s plan',
      skip: () => !cls(),
      open: st => { showSetup('classes'); st.base = cls().agenda.length; },
      // No moving on by itself here: the teacher is still typing after pressing + Step.
      text: st => {
        const n = cls()?.agenda.length || 0;
        if (st.base != null && n > st.base) return 'Type what happens in that step. Add minutes and the plan moves on by itself during class. Press <b>Next</b> when you’re done.';
        return n ? 'These steps show on the side of the screen. Change them, or press <b>+ Step</b> to add one.'
          : 'These steps show on the side of the screen. Press <b>+ Step</b> to add your first one.';
      },
      target: () => inMain('[data-action="agenda-add"]')?.closest('.card'),
    },
    {
      section: SECTION,
      title: 'Show it on screen',
      text: 'Press <b>Present</b> to see your class on the screen. A short tour of the Present screen starts there.',
      nextLabel: 'Skip',
      target: () => document.querySelector('.e-top [data-action="present"]'),
      done: () => { if (VIEW === 'present') handoff = true; return handoff; },
    },
    {
      title: 'You’re all set',
      text: 'Press <b>Present</b> when class starts. You can run this guide again any time from Help &amp; Tutorials.',
      skip: () => handoff,
      buttons: [{ label: 'Done', primary: true }],
    },
  ];

  function onEnd() {
    if (!handoff) return;
    handoff = false;
    setTimeout(() => startTour(null, true), 350);   // let the Present screen draw first
  }

  function start() {
    const guide = window.TOUR_GUIDE;
    if (!guide) return false;
    handoff = false;
    guide.start(STEPS, { onEnd });
    return true;
  }

  window.TOUR_SETUP = { start, STEPS };
  if (typeof A !== 'undefined') A['setup-guide'] = () => { start(); };
})();
