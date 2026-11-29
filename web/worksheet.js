'use strict';
/* Theory worksheets, practice page: pick a topic, answer questions, get instant feedback.
   Links like worksheet.html?set=intervals&count=8 open straight into a topic. */
(() => {
  const app = document.getElementById('ws-app');
  const CLEFS = [['treble', 'Treble'], ['bass', 'Bass'], ['alto', 'Alto'], ['tenor', 'Tenor'], ['mixed', 'Treble + bass']];
  // Options shown for each topic. type 'check' = tick box, otherwise a drop-down of [value, label].
  const OPTS = {
    noteNames: [{ k: 'clef', label: 'Clef', choices: CLEFS }, { k: 'accidentals', label: 'Include sharps and flats', type: 'check' }, { k: 'ledger', label: 'Ledger lines', type: 'check' }],
    keySigs: [{ k: 'minor', label: 'Minor keys', type: 'check' }, { k: 'maxAccidentals', label: 'Most sharps or flats', choices: [[2, '2'], [4, '4'], [7, 'All 7']] }],
    intervals: [{ k: 'clef', label: 'Clef', choices: CLEFS }],
    triads: [{ k: 'clef', label: 'Clef', choices: CLEFS }, { k: 'hard', label: 'Include diminished and augmented', type: 'check' }],
  };
  const COUNTS = [5, 8, 10, 15];
  const cfg = { set: 'noteNames', count: 8, opts: {} };
  const q = new URLSearchParams(location.search);
  if (Object.prototype.hasOwnProperty.call(WS.GENS, q.get('set'))) cfg.set = q.get('set');
  if (COUNTS.includes(Number(q.get('count')))) cfg.count = Number(q.get('count'));

  function picker() {
    const defaults = WS.GEN_INFO[cfg.set].opts;
    const field = f => {
      const v = f.k in cfg.opts ? cfg.opts[f.k] : (f.k === 'hard' ? false : defaults[f.k]);
      if (f.type === 'check') return `<label><input type="checkbox" data-k="${f.k}" ${v ? 'checked' : ''}> ${f.label}</label>`;
      return `<label>${f.label} <select data-k="${f.k}">${f.choices.map(c => `<option value="${c[0]}" ${String(c[0]) === String(v) ? 'selected' : ''}>${c[1]}</option>`).join('')}</select></label>`;
    };
    app.innerHTML = '<div class="ws-top"><h1>Theory worksheets</h1></div>' +
      '<div class="ws-sets">' + Object.keys(WS.GEN_INFO).map(k => `<button class="ws-set ${k === cfg.set ? 'on' : ''}" data-set="${k}"><b>${WS.GEN_INFO[k].label}</b><span>${WS.GEN_INFO[k].blurb}</span></button>`).join('') + '</div>' +
      '<div class="ws-opts"><label>Questions <select data-k="count">' + COUNTS.map(n => `<option ${n === cfg.count ? 'selected' : ''}>${n}</option>`).join('') + '</select></label>' + OPTS[cfg.set].map(field).join('') + '</div>' +
      '<button class="ws-btn primary" id="ws-start">Start</button>';
  }

  function start() {
    const opts = Object.assign({}, WS.GEN_INFO[cfg.set].opts, cfg.opts, { count: cfg.count });
    if (cfg.set === 'triads' && cfg.opts.hard) opts.qualities = ['major', 'minor', 'diminished', 'augmented'];
    const sheet = { v: 1, title: WS.GEN_INFO[cfg.set].label, blocks: [{ id: 'q', type: 'gen', gen: cfg.set, opts }] };
    const blocks = WS.expand(sheet, 'practice-' + Math.random());   // practice is always a fresh set
    app.innerHTML = '<div class="ws-top"><h1>' + WS.esc(sheet.title) + '</h1><button class="ws-btn" id="ws-new">New questions</button><button class="ws-btn" id="ws-back">Change topic</button></div><div id="ws-sheet"></div>';
    WS.mount(document.getElementById('ws-sheet'), { blocks, practice: true });
    window.scrollTo(0, 0);
  }

  app.addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.set) { cfg.set = t.dataset.set; cfg.opts = {}; picker(); }
    else if (t.id === 'ws-start' || t.id === 'ws-new') start();
    else if (t.id === 'ws-back') picker();
  });
  app.addEventListener('change', e => {
    const k = e.target.dataset.k; if (!k) return;
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    if (k === 'count') cfg.count = Number(v);
    else cfg.opts[k] = k === 'maxAccidentals' ? Number(v) : v;
  });

  if (q.get('set')) start(); else picker();
})();
