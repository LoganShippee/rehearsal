'use strict';
/* Theory worksheets, practice page: pick a topic, answer questions, get instant feedback.
   Links like worksheet.html?set=intervals&count=8 open straight into a topic. */
(() => {
  const app = document.getElementById('ws-app');
  const COUNTS = [5, 8, 10, 15];
  const cfg = { set: 'noteNames', count: 8, opts: {} };
  const q = new URLSearchParams(location.search);
  if (Object.prototype.hasOwnProperty.call(WS.GENS, q.get('set'))) cfg.set = q.get('set');
  if (COUNTS.includes(Number(q.get('count')))) cfg.count = Number(q.get('count'));

  function picker() {
    const cur = Object.assign({}, WS.GEN_INFO[cfg.set].opts, cfg.opts);
    const field = (f, i) => {
      const v = WS.fieldGet(f, cur);
      if (f.multi) return `<fieldset class="ws-multi"><legend>${f.label}</legend>${f.multi.map(c => `<label><input type="checkbox" data-f="${i}" data-v="${c[0]}" ${v.includes(c[0]) ? 'checked' : ''}> ${c[1]}</label>`).join('')}</fieldset>`;
      if (!f.choices) return `<label><input type="checkbox" data-f="${i}" ${v ? 'checked' : ''}> ${f.label}</label>`;
      return `<label>${f.label} <select data-f="${i}">${f.choices.map(c => `<option value="${c[0]}" ${String(c[0]) === String(v) ? 'selected' : ''}>${c[1]}</option>`).join('')}</select></label>`;
    };
    app.innerHTML = '<div class="ws-top"><h1>Theory worksheets</h1><a class="ws-btn" href="worksheet-builder.html">Build a worksheet</a></div>' +
      '<div class="ws-sets">' + Object.keys(WS.GEN_INFO).map(k => `<button class="ws-set ${k === cfg.set ? 'on' : ''}" data-set="${k}"><b>${WS.GEN_INFO[k].label}</b><span>${WS.GEN_INFO[k].blurb}</span></button>`).join('') + '</div>' +
      '<div class="ws-opts"><label>Questions <select data-k="count">' + COUNTS.map(n => `<option ${n === cfg.count ? 'selected' : ''}>${n}</option>`).join('') + '</select></label>' + WS.GEN_FIELDS[cfg.set].map(field).join('') + '</div>' +
      '<button class="ws-btn primary" id="ws-start">Start</button>';
  }

  function start() {
    const opts = Object.assign({}, WS.GEN_INFO[cfg.set].opts, cfg.opts, { count: cfg.count });
    const sheet = { v: 1, gv: WS.GV, title: WS.GEN_INFO[cfg.set].label, blocks: [{ id: 'q', type: 'gen', gen: cfg.set, opts }] };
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
    const t = e.target;
    if (t.dataset.k === 'count') { cfg.count = Number(t.value); return; }
    if (t.dataset.f === undefined) return;
    if (!WS.fieldSet(WS.GEN_FIELDS[cfg.set][Number(t.dataset.f)], cfg.opts, t.type === 'checkbox' ? t.checked : t.value, t.dataset.v)) t.checked = true; // keep one ticked
  });

  if (q.get('set')) start(); else picker();
})();
