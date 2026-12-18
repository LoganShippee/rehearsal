/* First run: on a brand-new copy, ask what the teacher teaches and set up one matching class
   (the sample for that program, or an empty class), ready to edit.
   app.js calls FIRST_RUN.open() from openWhatsNewModal() on a fresh install.
   Closing the welcome card with × or Escape keeps the full four-class sample, as before. */
(function () {
  const PROGRAMS = [
    { name: 'Choir', label: 'Choir', icon: 'ico:mic', blurb: 'Warm-ups, solfege, sight-singing' },
    { name: 'Band', label: 'Band', icon: 'ico:bandscales', blurb: 'Tuning, scales, fingering charts' },
    { name: 'Orchestra', label: 'Orchestra', icon: 'ico:tuner', blurb: 'Tuning, scales, score practice' },
    { name: 'General Music', label: 'General music', icon: 'ico:games', blurb: 'Rhythm, games, class tools' },
  ];
  const NO_DAYS = () => ({ 0: '', 1: '', 2: '', 3: '', 4: '', 5: '', 6: '' });

  // ---------------------------------------------------------------- welcome card
  function open() {
    $('#wn-modal')?.remove();
    let pick = 0;
    // Same id and look as the What's New card, so the music tools treat it as "a dialog is open".
    const m = document.createElement('div');
    m.id = 'wn-modal';
    m.className = 'bug-backdrop';
    m.innerHTML = `<div class="bug-card wn-card fr-card" role="dialog" aria-label="Welcome to Rehearsal">
      <div class="bug-head">
        <h3>Welcome to Rehearsal</h3>
        <button class="bug-x" data-wn="close" title="Keep all four sample classes" aria-label="Close and keep all four sample classes">${IC('ico:close')}</button>
      </div>
      <p class="fr-lead">What do you teach? We’ll set up a class you can try right away.</p>
      <div class="fr-progs" role="radiogroup" aria-label="What you teach">
        ${PROGRAMS.map((p, i) => `<button type="button" class="fr-prog" role="radio" data-fr-prog="${i}">
          <span class="fr-prog-ic">${IC(p.icon)}</span><b>${esc(p.label)}</b><span>${esc(p.blurb)}</span></button>`).join('')}
      </div>
      <div class="bug-foot fr-acts">
        <button type="button" class="bug-btn primary" data-wn="sample"></button>
        <button type="button" class="bug-btn" data-wn="empty">Start empty</button>
      </div>
      <p class="fr-note">${IS_NATIVE || HAS_SERVER
        ? 'Classes are saved on this computer. Account backup is optional in Settings.'
        : window.HWSYNC?.active
          ? 'Your classes and settings are backed up to your account. Library files stay on this device.'
          : 'Your classes and files stay in this browser.'} Close this window to keep all four sample classes.</p>
    </div>`;
    const paint = () => {
      m.querySelectorAll('[data-fr-prog]').forEach(b => {
        const on = +b.dataset.frProg === pick;
        b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false');
      });
      m.querySelector('[data-wn="sample"]').textContent = `Try the sample ${PROGRAMS[pick].label.toLowerCase()} class`;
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
    };
    document.addEventListener('keydown', onKey, true);
    m.addEventListener('click', e => {
      if (e.target === m) { close(); return; }
      const p = e.target.closest('[data-fr-prog]');
      if (p) { pick = +p.dataset.frProg; paint(); return; }
      const act = e.target.closest('[data-wn]')?.dataset.wn;
      if (act === 'close') close();
      else if (act === 'sample' || act === 'empty') { close(); setUp(PROGRAMS[pick], act === 'sample'); }
    });
    // don't pull focus away from the sign-in screen if it's showing on top
    setTimeout(() => { if (!$('.hws-gate')) m.querySelector('[data-wn="sample"]')?.focus(); }, 30);
  }

  // One class for the chosen program: the sample (with its own period in the sample bell schedule) or empty.
  function setUp(prog, sample) {
    const d = sampleData();
    let cls;
    if (sample) {
      cls = d.classes.find(c => c.name === prog.name) || d.classes[0];
      S.templates = d.templates.map(t => ({ ...t, periods: t.periods.filter(p => p.classId === cls.id) }));
      S.weekdays = d.weekdays;
    } else {
      cls = newClass(prog.name);
      S.templates = [];
      S.weekdays = NO_DAYS();
    }
    S.classes = [cls];
    S.overrides = {};
    S.windows = {};
    S.settings.lastPinned = cls.id;
    syncPinnedFromSettings();
    P.stageSel = {};
    P.editMode = !sample;
    P.firstEditClass = sample ? null : cls.id;
    P.showPrivNotes = false;
    P.layoutKey = P.sideKey = P.stageKey = ''; WIN.sig = '';
    render();
    save();
    const field = $(sample ? '#p-stage [data-board]' : '[data-ie-pubnotes]');
    field?.focus({ preventScroll: true });
    if (!sample) field?.scrollIntoView({ block: 'nearest' });
    if (sample && field) {
      document.getSelection().selectAllChildren(field);
      toast('Type your own warm-up here. The full tour is in Manage → Help & Tutorials.', 6000);
    }
  }

  window.FIRST_RUN = { open, PROGRAMS };   // PROGRAMS: also the choices in the Classroom Setup Guide
})();
