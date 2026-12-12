/* First run: on a brand-new copy, ask what the teacher teaches and set up one matching class
   (the sample for that program, or an empty class). Then a small "Get started" checklist stays in the
   corner of the Present screen until its four steps are done or hidden.
   app.js calls FIRST_RUN.open() from openWhatsNewModal() on a fresh install, and FIRST_RUN.start() at boot.
   Closing the welcome card with × or Escape keeps the full four-class sample, as before. */
(function () {
  const PROGRAMS = [
    { name: 'Choir', label: 'Choir', icon: 'ico:mic', blurb: 'Warm-ups, solfege, sight-singing' },
    { name: 'Band', label: 'Band', icon: 'ico:bandscales', blurb: 'Tuning, scales, fingering charts' },
    { name: 'Orchestra', label: 'Orchestra', icon: 'ico:tuner', blurb: 'Tuning, scales, score practice' },
    { name: 'General Music', label: 'General music', icon: 'ico:games', blurb: 'Rhythm, games, class tools' },
  ];
  // Window kinds that count as "a music tool" for the checklist.
  const MUSIC_KINDS = new Set(['tuner', 'metro', 'piano', 'sight', 'score', 'rec', 'solboard', 'bandscales', 'rush', 'rocket', 'vocabgames', 'warmup', 'theory']);
  const NO_DAYS = () => ({ 0: '', 1: '', 2: '', 3: '', 4: '', 5: '', 6: '' });
  const planSig = c => JSON.stringify([c.agenda || [], c.warmup || '']);
  const schedSig = () => JSON.stringify([S.templates || [], S.weekdays || {}]);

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
        <button class="bug-x" data-wn="close" title="Close" aria-label="Close">${IC('ico:close')}</button>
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
      <p class="fr-note">Everything stays ${IS_NATIVE ? 'on this computer' : 'in this browser'}. You can change any of it later in Setup.</p>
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
    // The checklist takes the place of the ten-step tour (still in Setup → Help & Tutorials).
    S.settings.tourDone = true;
    S.settings.seenBasicTour = true;
    S.settings.firstRun = {
      program: prog.name, classId: cls.id, sample,
      base: { name: cls.name, subtitle: cls.subtitle || '', plan: planSig(cls), sched: schedSig() },
      done: {}, hidden: false,
    };
    syncPinnedFromSettings();
    P.stageSel = {};
    P.layoutKey = P.sideKey = P.stageKey = ''; WIN.sig = '';
    render();
    save();
    start();
  }

  // ---------------------------------------------------------------- Get started checklist
  const STEPS = [
    { k: 'name', title: 'Name your class',
      show: { sel: '#p-title .t1', fallback: '#p-title', title: 'Name your class', body: 'Double-click the class name to change it, or click Edit on the agenda. Do the same for the line under it (like “Period 1”).' } },
    { k: 'plan', title: 'Write today’s plan',
      show: { sel: '#p-side', fallback: '#p-body', title: 'Write today’s plan', body: 'Click ＋ on the agenda to add a step, or double-click any step to change it. Click inside the Text tab to type today’s warm-up.' } },
    { k: 'tool', title: 'Open a music tool',
      show: { sel: '[data-dock-id="tuner"]', fallback: '[data-dock-id="window"]', title: 'Open a music tool', body: 'Click Tuner on the toolbar, or click Open and pick the Metronome, Piano or Sight reading.' } },
    { k: 'sched', title: 'Add your bell schedule', optional: true,
      show: { sel: '[data-dock-id="edit"]', fallback: '#p-dock', title: 'Add your bell schedule', body: 'Open Setup, then Planning → Bell schedule. Add your periods and Rehearsal switches classes by itself.' } },
  ];
  let timer = 0, sig = '', confirming = false, el = null;

  const state = () => { const f = S?.settings?.firstRun; return f && !f.hidden && !f.finished ? f : null; };
  const theClass = f => S.classes.find(c => c.id === f.classId) || S.classes[0];
  function toolOpened(c) {
    for (const list of Object.values(S.windows || {})) if ((list || []).some(w => MUSIC_KINDS.has(w.kind))) return true;
    return Object.values(P.stageSel || {}).some(id => (c.resources || []).some(r => r.id === id && (r.sight || r.score || r.music)));
  }
  // Marks steps done as the teacher does them. Returns true if anything changed (so it gets saved).
  function check(f, c) {
    const d = f.done ||= {}, was = JSON.stringify(d);
    if (!d.name && (c.name !== f.base.name || (c.subtitle || '') !== f.base.subtitle)) d.name = true;
    if (!d.plan && planSig(c) !== f.base.plan && ((c.agenda || []).length || (c.warmup || '').trim())) d.plan = true;
    if (!d.tool && toolOpened(c)) d.tool = true;
    if (!d.sched && schedSig() !== f.base.sched) d.sched = true;
    return JSON.stringify(d) !== was;
  }
  // stays out of the way of tours, drawing, dialogs and full-screen automation messages
  const visible = () => VIEW === 'present' && P.tour == null && !P.ink?.on && !P.overlay && !$('#wn-modal') && !$('.bug-backdrop');

  function html(f) {
    const d = f.done, n = STEPS.filter(s => d[s.k]).length, next = STEPS.find(s => !d[s.k]);
    const row = (s, i) => `<li class="${d[s.k] ? 'done' : s === next ? 'next' : ''}">
      <span class="fr-dot">${d[s.k] ? IC('ico:check') : i + 1}</span>
      <span class="fr-t">${esc(s.title)}${s.optional ? ' <small>(optional)</small>' : ''}</span>
      ${s === next ? `<button type="button" class="fr-show" data-fr="show" data-k="${s.k}">Show me</button>` : ''}
      ${s.optional && !d[s.k] ? `<button type="button" class="fr-link" data-fr="skip" data-k="${s.k}">Skip</button>` : ''}
    </li>`;
    return `<div class="fr-head"><b>Get started</b><span class="fr-count">${n} of ${STEPS.length}</span>
        <button type="button" class="fr-x" data-fr="hide" title="Hide checklist" aria-label="Hide checklist">${IC('ico:close')}</button></div>
      <div class="fr-bar"><i style="width:${(n / STEPS.length * 100).toFixed(0)}%"></i></div>
      <ol class="fr-steps">${STEPS.map(row).join('')}</ol>
      ${confirming
        ? `<div class="fr-confirm"><span>Clear the sample plan, tabs and bell schedule? Your class stays.</span>
            <button type="button" class="fr-link danger" data-fr="clear-yes">Clear</button><button type="button" class="fr-link" data-fr="clear-no">Keep</button></div>`
        : `<div class="fr-foot"><button type="button" class="fr-link" data-fr="hide">Hide checklist</button>
            <button type="button" class="fr-link" data-fr="help">Tutorials</button>
            ${f.sample ? '<button type="button" class="fr-link" data-fr="clear">Clear sample</button>' : ''}</div>`}`;
  }

  function stop() { clearInterval(timer); timer = 0; el?.remove(); el = null; sig = ''; confirming = false; }
  function update() {
    const f = state();
    if (!f) { stop(); return; }
    const c = theClass(f);
    if (!c) { el?.remove(); el = null; sig = ''; return; }
    if (check(f, c)) save();
    if (STEPS.every(s => f.done[s.k])) { finish(f); return; }
    const show = visible();
    const s = JSON.stringify([show, f.done, f.sample, confirming]);
    if (s === sig && (!show || el?.isConnected)) return;
    sig = s;
    if (!show) { el?.remove(); el = null; return; }
    if (!el) {
      el = document.createElement('section');
      el.className = 'fr-list';
      el.setAttribute('aria-label', 'Get started');
      el.addEventListener('click', onClick);
    }
    el.innerHTML = html(f);
    if (!el.isConnected) document.body.appendChild(el);
  }
  function finish(f) {
    f.finished = true; save();
    clearInterval(timer); timer = 0;
    if (el?.isConnected && visible()) {
      el.innerHTML = `<div class="fr-head"><b>You’re all set</b><span class="fr-count">4 of 4</span></div>
        <div class="fr-bar"><i style="width:100%"></i></div><p class="fr-done-note">Walkthroughs for every tool are in Setup → Help &amp; Tutorials.</p>`;
      setTimeout(stop, 4000);
    } else stop();
  }
  function clearSample(f) {
    const c = theClass(f); if (!c) return;
    c.agenda = []; c.warmup = ''; delete c.board; delete c.boardFor;
    c.resources = (c.resources || []).filter(r => r.filesBrowser);
    S.templates = []; S.weekdays = NO_DAYS();
    f.sample = false;
    f.base.plan = planSig(c); f.base.sched = schedSig();
    P.stageSel = {};
    P.layoutKey = P.sideKey = P.stageKey = ''; WIN.sig = '';
    save(); render();
    toast('Sample cleared. Your class is ready for your own plan.');
  }
  function onClick(e) {
    const b = e.target.closest('[data-fr]'); if (!b) return;
    const f = state(); if (!f) return;
    const act = b.dataset.fr;
    if (act === 'hide') { f.hidden = true; save(); stop(); return; }
    // ownClass: point at the teacher's own class, even an empty one, not the tour's made-up sample
    if (act === 'show') { const s = STEPS.find(x => x.k === b.dataset.k); if (s) startTour([{ ...s.show, ownClass: true }]); }
    else if (act === 'skip') { f.done[b.dataset.k] = true; save(); }
    else if (act === 'help') { TAB = 'tutorials'; go('edit'); }
    else if (act === 'clear') confirming = true;
    else if (act === 'clear-no') confirming = false;
    else if (act === 'clear-yes') { confirming = false; clearSample(f); }
    sig = ''; update();
  }
  function start() {
    if (!state() || timer) return;
    timer = setInterval(update, 700);
    update();
  }

  window.FIRST_RUN = { open, start };
})();
