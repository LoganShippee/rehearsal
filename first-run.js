/* First run: on a brand-new copy, ask what the teacher wants to do first and take them straight there.
     Teach a class        name one class and write the warm-up the room sees, then show it on the classroom screen
     Assign student practice   the Homework tab's own setup (HW_TEACHER.openSetupGoal('assign'))
     Create a worksheet   the worksheet builder, blank with its starters, no sign-in needed
     Prepare my music     Score Practice, ready for a score file
     Explore Rehearsal    the four-class sample classroom (same as closing the card)
   plus "Add all my classes & bell times" (Paste classes & times) and "Skip setup" (one empty class).
   app.js calls FIRST_RUN.open() from openWhatsNewModal() only on a fresh install, so saved data is never touched.
   Closing the card with × or Escape keeps the sample classroom, as before. */
(function () {
  const PROGRAMS = [
    { name: 'Choir', label: 'Choir', icon: 'ico:mic', blurb: 'Warm-ups, solfege, sight-singing' },
    { name: 'Band', label: 'Band', icon: 'ico:bandscales', blurb: 'Tuning, scales, fingering charts' },
    { name: 'Orchestra', label: 'Orchestra', icon: 'ico:tuner', blurb: 'Tuning, scales, score practice' },
    { name: 'General Music', label: 'General music', icon: 'ico:games', blurb: 'Rhythm, games, class tools' },
  ];
  const GOALS = [
    { id: 'teach', icon: 'ico:board', title: 'Teach a class', blurb: 'Project a warm-up or start today’s lesson.' },
    { id: 'assign', icon: 'ico:users', title: 'Assign student practice', blurb: 'Make a first assignment and review performances.' },
    { id: 'worksheet', icon: 'ico:sheet', title: 'Create a worksheet', blurb: 'Edit a starter or start blank. Print or assign.' },
    { id: 'music', icon: 'ico:score', title: 'Prepare my music', blurb: 'Open a score and listen to a part.' },
    { id: 'explore', icon: 'ico:sparkle', title: 'Explore Rehearsal', blurb: 'Try a sample classroom with a lesson ready.' },
  ];
  const NO_DAYS = () => ({ 0: '', 1: '', 2: '', 3: '', 4: '', 5: '', 6: '' });
  const sampleWarmup = prog => sampleData().classes.find(c => c.name === prog.name)?.warmup || '';
  const storageNote = () => IS_NATIVE || HAS_SERVER
    ? 'Classes are saved on this computer. Account backup is optional in Settings.'
    : window.HWSYNC?.active
      ? 'Your classes and settings are backed up to your account. Library files stay on this device.'
      : 'Your classes and files stay in this browser.';

  // ---------------------------------------------------------------- welcome card
  function open() {
    $('#wn-modal')?.remove();
    // The "Teach a class" step remembers what was typed if the teacher goes back and returns.
    const teach = { step: 'home', pick: 0, name: PROGRAMS[0].name, warm: sampleWarmup(PROGRAMS[0]), nameEdited: false, warmEdited: false };
    // Same id and look as the What's New card, so the music tools treat it as "a dialog is open".
    const m = document.createElement('div');
    m.id = 'wn-modal';
    m.className = 'bug-backdrop';
    m.innerHTML = `<div class="bug-card wn-card fr-card" role="dialog" aria-label="Welcome to Rehearsal"></div>`;
    const card = m.firstElementChild;

    const homeHTML = () => `
      <div class="bug-head">
        <h3>Welcome to Rehearsal</h3>
        <button class="bug-x" data-wn="close" title="Keep the sample classroom" aria-label="Close and keep the sample classroom">${IC('ico:close')}</button>
      </div>
      <p class="fr-lead">What would you like to do first? Start with one thing. You can set up the rest later.</p>
      <div class="fr-goals">
        ${GOALS.map(g => `<button type="button" class="fr-goal" data-wn="${g.id}">
          <span class="fr-goal-ic">${IC(g.icon)}</span><b>${esc(g.title)}</b><span>${esc(g.blurb)}</span></button>`).join('')}
      </div>
      <div class="fr-links">
        <button type="button" class="fr-link" data-wn="paste">Add all my classes &amp; bell times</button>
        <span class="grow"></span>
        <button type="button" class="fr-link" data-wn="skip">Skip setup</button>
      </div>
      <p class="fr-note">${storageNote()}</p>`;

    const teachHTML = () => `
      <div class="bug-head">
        <h3>Teach a class</h3>
        <button class="bug-x" data-wn="close" title="Keep the sample classroom" aria-label="Close and keep the sample classroom">${IC('ico:close')}</button>
      </div>
      <p class="fr-lead">What should students see? Edit the example or write your own warm-up.</p>
      <div class="fr-progs" role="radiogroup" aria-label="What you teach">
        ${PROGRAMS.map((p, i) => `<button type="button" class="fr-prog${i === teach.pick ? ' on' : ''}" role="radio" aria-checked="${i === teach.pick}" data-fr-prog="${i}">${esc(p.label)}</button>`).join('')}
      </div>
      <label class="fr-fld">Class name<input type="text" data-fr-name maxlength="80" value="${esc(teach.name)}" placeholder="My class"></label>
      <label class="fr-fld">On the board<textarea data-fr-warm rows="4" placeholder="Write the warm-up for the start of class">${esc(teach.warm)}</textarea></label>
      <div class="bug-foot fr-acts">
        <button type="button" class="bug-btn" data-wn="back">Back</button>
        <span class="grow"></span>
        <button type="button" class="fr-link" data-wn="empty" title="Open the class editor with an empty class">Set up the class in full</button>
        <button type="button" class="bug-btn primary" data-wn="show">Show on classroom screen</button>
      </div>`;

    const paint = () => {
      card.innerHTML = teach.step === 'teach' ? teachHTML() : homeHTML();
      card.setAttribute('aria-label', teach.step === 'teach' ? 'Teach a class' : 'Welcome to Rehearsal');
    };
    paint();
    document.body.appendChild(m);

    const close = () => {
      document.removeEventListener('keydown', onKey, true);
      m.remove();
      S.settings.tourDone = true;   // Help & Tutorials can still start the full tour.
      if (S.settings.seenWhatsNew !== WHATS_NEW.id) { S.settings.seenWhatsNew = WHATS_NEW.id; save(); }
    };
    const onKey = ev => {
      if (!m.isConnected) { document.removeEventListener('keydown', onKey, true); return; }
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); }
      else if (ev.key === 'Enter' && ev.target.matches?.('[data-fr-name]')) { ev.preventDefault(); m.querySelector('[data-wn="show"]')?.click(); }
    };
    document.addEventListener('keydown', onKey, true);
    m.addEventListener('input', e => {
      if (e.target.matches('[data-fr-name]')) { teach.name = e.target.value; teach.nameEdited = true; }
      else if (e.target.matches('[data-fr-warm]')) { teach.warm = e.target.value; teach.warmEdited = true; }
    });
    const goTo = (step, focusSel) => {
      teach.step = step; paint();
      m.querySelector(focusSel)?.focus();
    };
    m.addEventListener('click', e => {
      if (e.target === m) { close(); return; }
      const p = e.target.closest('[data-fr-prog]');
      if (p) {
        // A different program brings its own example, unless the teacher already wrote their own.
        teach.pick = +p.dataset.frProg;
        const prog = PROGRAMS[teach.pick];
        if (!teach.nameEdited) teach.name = prog.name;
        if (!teach.warmEdited) teach.warm = sampleWarmup(prog);
        goTo('teach', `[data-fr-prog="${teach.pick}"]`);
        return;
      }
      const act = e.target.closest('[data-wn]')?.dataset.wn;
      if (!act) return;
      const prog = PROGRAMS[teach.pick];
      if (act === 'close' || act === 'explore') close();
      else if (act === 'teach') goTo('teach', '[data-fr-name]');
      else if (act === 'back') goTo('home', '[data-wn="teach"]');
      else if (act === 'show') { close(); setUpTeach(prog, teach.name, teach.warm); }
      else if (act === 'empty') { close(); setUpEmpty(prog, teach.name); }
      else if (act === 'skip') { close(); setUpBlank(); }
      else if (act === 'paste') { close(); pasteClasses(); }
      else if (act === 'assign') { close(); openAssign(); }
      else if (act === 'worksheet') { close(); openWorksheet(); }
      else if (act === 'music') { close(); A['wm-score'](); }
    });
    // don't pull focus away from the sign-in screen if it's showing on top
    setTimeout(() => { if (!$('.hws-gate')) m.querySelector('[data-wn="teach"]')?.focus(); }, 30);
  }

  // ---------------------------------------------------------------- what each choice sets up
  // Replace the sample with the given classes and redraw the Present screen.
  function useClasses(classes, { templates = [], weekdays = NO_DAYS(), pinned = classes[0]?.id || '', editMode = false } = {}) {
    S.classes = classes;
    S.templates = templates;
    S.weekdays = weekdays;
    S.overrides = {};
    S.windows = {};
    S.settings.lastPinned = pinned;
    syncPinnedFromSettings();
    P.stageSel = {};
    P.editMode = editMode;
    P.firstEditClass = editMode ? pinned : null;
    P.showPrivNotes = false;
    P.layoutKey = P.sideKey = P.stageKey = ''; WIN.sig = '';
    render();
    save();
  }

  // Teach a class: the sample class for that program (agenda, Sight Reading, Score Practice), with the teacher's
  // name and warm-up, pinned so it shows without a bell schedule.
  function setUpTeach(prog, name, warm) {
    const d = sampleData();
    const cls = d.classes.find(c => c.name === prog.name) || d.classes[0];
    cls.name = (name || '').trim() || prog.name;
    cls.subtitle = '';
    cls.warmup = warm || '';
    useClasses([cls]);
    toast('Your warm-up is on the classroom screen. Add more classes and bell times anytime in Manage.', 7000);
  }

  // Set up the class in full: an empty class opened in the class editor (the old "Start empty").
  function setUpEmpty(prog, name) {
    useClasses([newClass((name || '').trim() || prog.name)], { editMode: true });
    const field = $('[data-ie-pubnotes]');
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: 'nearest' });
  }

  // Skip setup: one empty class to fill in later.
  function setUpBlank() {
    useClasses([newClass('My class')]);
    toast('Add your classes, warm-ups and bell times anytime in Manage.', 6000);
  }

  // Add all my classes & bell times: start from nothing and open Paste classes & times. If the teacher
  // closes it without adding anything, the sample comes back along with this card.
  function pasteClasses() {
    const keep = JSON.stringify({ classes: S.classes, templates: S.templates, weekdays: S.weekdays, lastPinned: S.settings.lastPinned });
    useClasses([], { pinned: '' });
    SETUP_PASTE.open({ mode: 'type' });
    const box = $('#sp-modal');
    if (!box) return;
    const watch = new MutationObserver(() => {
      if (box.isConnected) return;
      watch.disconnect();
      if (S.classes.length) {
        P.layoutKey = P.sideKey = P.stageKey = ''; render();
        return;
      }
      const k = JSON.parse(keep);
      useClasses(k.classes, { templates: k.templates, weekdays: k.weekdays, pinned: k.lastPinned });
      open();
    });
    watch.observe(document.body, { childList: true });
  }

  function openAssign() {
    const hw = window.HW_TEACHER;
    if (hw?.openSetupGoal) hw.openSetupGoal('assign');
    else if (hw?.openHomeworkTab) hw.openHomeworkTab('assignments');
  }

  // The builder saves on this computer and prints without a sign-in; it has a Starter worksheets tab.
  function openWorksheet() {
    if (!window.HW_TEACHER?.openWorksheetStarter?.()) toast('The worksheet builder couldn’t open. Try Manage → Homework.', 6000);
  }

  window.FIRST_RUN = { open, PROGRAMS };   // PROGRAMS: also the choices in the Classroom Setup Guide
})();
