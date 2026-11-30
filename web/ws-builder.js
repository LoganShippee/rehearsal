'use strict';
/* Worksheet builder (teacher). WS.builder.mount(host, opts) shows a two-pane editor:
   question sets to add on the left, the worksheet as a stack of cards on the right.
   opts.onAssign(payload) is called when the teacher presses Assign with a finished, checked worksheet
   (payload = { title, instructions, perStudent, maxAttempts, dueAt, sheet }). Without it, the button explains
   that assigning happens from the Homework tab. The draft is kept on this device. */
var WS = globalThis.WS || (globalThis.WS = {});

WS.builder = (() => {
  const DRAFT_KEY = 'rehearsal.ws.draft';
  const esc = s => WS.esc(s);
  const TRIES = [[1, '1 try'], [2, '2 tries'], [3, '3 tries'], [5, '5 tries'], ['', 'As many as they like']];
  const fresh = () => ({ title: '', instructions: '', perStudent: true, maxAttempts: '', dueAt: '', blocks: [], n: 0 });

  function loadDraft() {
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
      if (d && Array.isArray(d.blocks)) return Object.assign(fresh(), d);
    } catch (e) { /* no saved draft */ }
    return fresh();
  }

  // The blocks as the server and the student page want them, plus plain-words problems for any that aren't finished.
  function clean(state) {
    const blocks = [], errors = [];
    state.blocks.forEach((b, i) => {
      const at = 'Part ' + (i + 1);
      const points = Math.max(1, Math.min(10, Math.floor(Number(b.points) || 1)));
      if (b.type === 'gen') { blocks.push({ id: b.id, type: 'gen', gen: b.gen, points, opts: Object.assign({}, b.opts) }); return; }
      const prompt = String(b.prompt || '').trim();
      if (!prompt) { errors.push(at + ' needs its question text.'); return; }
      if (b.type === 'choice') {
        const opts = b.options.map((t, j) => ({ t: String(t).trim(), j })).filter(o => o.t);
        const right = opts.findIndex(o => o.j === b.answer);
        if (opts.length < 2) errors.push(at + ' needs at least 2 choices.');
        else if (right < 0) errors.push(at + ': pick which choice is right.');
        else blocks.push({ id: b.id, type: 'choice', points, prompt, options: opts.map(o => o.t), answer: right });
      } else {
        const answer = String(b.answer || '').trim();
        if (!answer) { errors.push(at + ' needs an answer.'); return; }
        const accept = String(b.accept || '').split(',').map(s => s.trim()).filter(Boolean);
        blocks.push(Object.assign({ id: b.id, type: 'text', points, prompt, answer }, accept.length ? { accept } : {}));
      }
    });
    return { blocks, errors };
  }

  function questionCount(state) {
    const { blocks } = clean(state);
    return blocks.length ? WS.expand({ v: 1, blocks }, 'count').length : 0;
  }

  function fieldHTML(f, i, opts) {
    const v = WS.fieldGet(f, opts);
    if (!f.choices) return `<label class="wb-f"><input type="checkbox" data-i="${i}" data-g="${f.k}" ${v ? 'checked' : ''}> ${esc(f.label)}</label>`;
    return `<label class="wb-f">${esc(f.label)} <select data-i="${i}" data-g="${f.k}">${f.choices.map(c => `<option value="${c[0]}" ${String(c[0]) === String(v) ? 'selected' : ''}>${esc(c[1])}</option>`).join('')}</select></label>`;
  }

  function cardHTML(b, i, last) {
    const move = `<span class="wb-tools"><button type="button" class="wb-ic" data-a="up" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button><button type="button" class="wb-ic" data-a="down" data-i="${i}" ${last ? 'disabled' : ''} aria-label="Move down">↓</button><button type="button" class="wb-ic danger" data-a="del" data-i="${i}" aria-label="Remove">✕</button></span>`;
    const pts = `<label class="wb-f">Points each <input type="number" min="1" max="10" value="${Number(b.points) || 1}" data-i="${i}" data-s="points"></label>`;
    if (b.type === 'gen') {
      const info = WS.GEN_INFO[b.gen];
      return `<section class="wb-card" data-i="${i}"><div class="wb-head"><b>${i + 1}. ${esc(info.label)}</b>${move}</div>
        <div class="wb-fields"><label class="wb-f">Questions <input type="number" min="1" max="30" value="${Number(b.opts.count) || 6}" data-i="${i}" data-g="count"></label>
        ${WS.GEN_FIELDS[b.gen].map(f => fieldHTML(f, i, b.opts)).join('')}${pts}</div>
        <div class="wb-sample"><div class="wb-sample-head"><span>Sample question</span><button type="button" class="wb-link" data-a="resample" data-i="${i}">Show another</button></div><div class="wb-sample-body" data-sample="${i}"></div></div></section>`;
    }
    const kind = `<label class="wb-f">Answer type <select data-i="${i}" data-s="type"><option value="choice" ${b.type === 'choice' ? 'selected' : ''}>Pick one</option><option value="text" ${b.type === 'text' ? 'selected' : ''}>Type it</option></select></label>`;
    let body;
    if (b.type === 'choice') {
      body = '<div class="wb-opts">' + b.options.map((t, j) => `<div class="wb-opt"><input type="radio" name="ans${i}" data-i="${i}" data-s="answer" data-j="${j}" ${b.answer === j ? 'checked' : ''} aria-label="This one is right"><input type="text" value="${esc(t)}" placeholder="Choice ${j + 1}" data-i="${i}" data-s="option" data-j="${j}">${b.options.length > 2 ? `<button type="button" class="wb-ic" data-a="del-opt" data-i="${i}" data-j="${j}" aria-label="Remove choice">✕</button>` : ''}</div>`).join('') +
        (b.options.length < 6 ? `<button type="button" class="wb-link" data-a="add-opt" data-i="${i}">+ Add a choice</button>` : '') + '<div class="wb-hint">Tick the round button next to the right answer.</div></div>';
    } else {
      body = `<div class="wb-fields"><label class="wb-f wide">Right answer <input type="text" value="${esc(b.answer || '')}" data-i="${i}" data-s="answer"></label>
        <label class="wb-f wide">Also accept <small>(separate with commas)</small> <input type="text" value="${esc(b.accept || '')}" data-i="${i}" data-s="accept"></label></div><div class="wb-hint">Capital letters and extra spaces don't matter.</div>`;
    }
    return `<section class="wb-card" data-i="${i}"><div class="wb-head"><b>${i + 1}. Your own question</b>${move}</div>
      <label class="wb-f wide">Question <textarea rows="2" data-i="${i}" data-s="prompt" placeholder="What does allegro mean?">${esc(b.prompt || '')}</textarea></label>
      <div class="wb-fields">${kind}${pts}</div>${body}</section>`;
  }

  function mount(host, o = {}) {
    let state = loadDraft();
    const seeds = {};   // sample number for each card, so "Show another" can change it
    host.classList.add('wb');

    const save = () => { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(state)); } catch (e) { /* storage full or blocked: the draft just isn't kept */ } };
    const msg = (text, bad) => { const m = host.querySelector('.wb-msg'); m.textContent = text || ''; m.classList.toggle('bad', !!bad); };
    const summary = () => {
      const q = questionCount(state);
      host.querySelector('.wb-count').textContent = state.blocks.length ? `${q} question${q === 1 ? '' : 's'} in ${state.blocks.length} part${state.blocks.length === 1 ? '' : 's'}` : 'Empty';
    };

    function drawSample(i) {
      const b = state.blocks[i], box = host.querySelector(`[data-sample="${i}"]`);
      if (!b || b.type !== 'gen' || !box) return;
      const one = { id: 's', type: 'gen', gen: b.gen, opts: Object.assign({}, b.opts, { count: 1 }) };
      const q = WS.expand({ v: 1, blocks: [one] }, 'sample' + (seeds[b.id] || 0))[0];
      if (!q) { box.textContent = 'These options make no questions. Try changing them.'; return; }
      box.innerHTML = `<div class="wb-sample-q">${esc(WS.show(q.prompt))}</div>` + (q.notation ? '<div class="ws-staff"></div>' : '') +
        (q.options ? '<div class="wb-sample-opts">' + q.options.map(t => `<span>${esc(WS.show(t))}</span>`).join('') + '</div>' : '');
      if (q.notation) WS.draw(box.querySelector('.ws-staff'), q.notation);
    }

    function render() {
      const set = Object.keys(WS.GEN_INFO).map(k => `<button type="button" class="wb-add" data-a="add" data-gen="${k}"><b>+ ${esc(WS.GEN_INFO[k].label)}</b><span>${esc(WS.GEN_INFO[k].blurb)}</span></button>`).join('');
      const due = state.dueAt || '';
      host.innerHTML = `
        <div class="wb-bar"><input type="text" class="wb-title" data-s="title" placeholder="Worksheet name" value="${esc(state.title)}" maxlength="120">
          <span class="wb-count"></span>
          <button type="button" class="ws-btn" data-a="preview">Preview</button>
          <button type="button" class="ws-btn primary" data-a="assign">Assign…</button></div>
        <div class="wb-msg" role="status"></div>
        <div class="wb-cols">
          <aside class="wb-pal"><h3>Add to your worksheet</h3>${set}<button type="button" class="wb-add" data-a="add-own"><b>+ Your own question</b><span>Pick one, or type the answer.</span></button></aside>
          <main class="wb-main">
            ${state.blocks.length ? state.blocks.map((b, i) => cardHTML(b, i, i === state.blocks.length - 1)).join('') : '<div class="wb-empty"><b>Start by adding a question set</b><span>Pick one on the left. You can mix several topics and add your own questions.</span></div>'}
            <section class="wb-card wb-settings"><div class="wb-head"><b>Settings</b></div>
              <label class="wb-f wide">Instructions for students <small>(optional)</small><textarea rows="2" data-s="instructions" maxlength="1000">${esc(state.instructions)}</textarea></label>
              <div class="wb-fields">
                <label class="wb-f">Tries <select data-s="maxAttempts">${TRIES.map(t => `<option value="${t[0]}" ${String(state.maxAttempts) === String(t[0]) ? 'selected' : ''}>${t[1]}</option>`).join('')}</select></label>
                <label class="wb-f">Due <input type="datetime-local" value="${esc(due)}" data-s="dueAt"></label>
              </div>
              <div class="wb-radios"><label><input type="radio" name="per" data-s="perStudent" value="1" ${state.perStudent ? 'checked' : ''}> Each student gets their own questions</label>
                <label><input type="radio" name="per" data-s="perStudent" value="0" ${state.perStudent ? '' : 'checked'}> Everyone gets the same questions</label></div>
              <div class="wb-foot"><button type="button" class="wb-link danger" data-a="reset">Start over</button><span class="wb-hint">Saved on this device as you go.</span></div>
            </section>
          </main>
        </div>
        <div class="wb-overlay" hidden><div class="wb-modal"><div class="wb-modal-head"><b>Preview: how a student sees it</b><button type="button" class="ws-btn" data-a="close">Close</button></div><div class="wb-modal-note">You can answer and check. Each student gets their own questions when "own questions" is on.</div><div class="wb-modal-body"></div></div></div>`;
      state.blocks.forEach((_, i) => drawSample(i));
      summary();
    }

    // The worksheet is ready only when every part is finished and there's a name.
    function ready() {
      const c = clean(state);
      if (!state.title.trim()) return { error: 'Give your worksheet a name first.' };
      if (c.errors.length) return { error: c.errors[0] };
      if (!c.blocks.length) return { error: 'Add at least one question first.' };
      const sheet = { v: 1, blocks: c.blocks }, bad = WS.validate(sheet);
      if (bad.length) return { error: bad[0] };
      if (!WS.expand(sheet, 'check').length) return { error: 'These settings make no questions. Try different options.' };
      return { sheet, c };
    }

    function addBlock(b) { b.id = 'b' + (++state.n); state.blocks.push(b); save(); render(); host.querySelector(`.wb-card[data-i="${state.blocks.length - 1}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }

    host.onclick = e => {
      const t = e.target.closest('[data-a]'); if (!t) return;
      const a = t.dataset.a, i = Number(t.dataset.i), j = Number(t.dataset.j);
      msg('');
      if (a === 'add') addBlock({ type: 'gen', gen: t.dataset.gen, points: 1, opts: Object.assign({}, WS.GEN_INFO[t.dataset.gen].opts) });
      else if (a === 'add-own') addBlock({ type: 'choice', points: 1, prompt: '', options: ['', '', '', ''], answer: 0, accept: '' });
      else if (a === 'up' || a === 'down') { const k = a === 'up' ? i - 1 : i + 1; [state.blocks[i], state.blocks[k]] = [state.blocks[k], state.blocks[i]]; save(); render(); }
      else if (a === 'del') { state.blocks.splice(i, 1); save(); render(); }
      else if (a === 'resample') { const b = state.blocks[i]; seeds[b.id] = (seeds[b.id] || 0) + 1; drawSample(i); }
      else if (a === 'add-opt') { state.blocks[i].options.push(''); save(); render(); }
      else if (a === 'del-opt') { const b = state.blocks[i]; b.options.splice(j, 1); if (b.answer === j) b.answer = 0; else if (b.answer > j) b.answer--; save(); render(); }
      else if (a === 'reset') { if (confirm('Clear this worksheet and start over?')) { state = fresh(); save(); render(); } }
      else if (a === 'preview') {
        const r = ready(); if (r.error) { msg(r.error, true); return; }
        const body = host.querySelector('.wb-modal-body'); host.querySelector('.wb-overlay').hidden = false;
        WS.mount(body, { title: state.title.trim(), blocks: WS.expand(r.sheet, 'preview'), practice: true });
      } else if (a === 'close') host.querySelector('.wb-overlay').hidden = true;
      else if (a === 'assign') {
        const r = ready(); if (r.error) { msg(r.error, true); return; }
        if (!o.onAssign) { msg('Your worksheet is ready and saved on this device. Assigning it to a class from the Homework tab is the next step.'); return; }
        const sent = {
          title: state.title.trim(), instructions: state.instructions.trim(), perStudent: !!state.perStudent,
          maxAttempts: state.maxAttempts === '' ? null : Number(state.maxAttempts),
          dueAt: state.dueAt ? new Date(state.dueAt).getTime() : null, sheet: r.sheet,
        };
        // onAssign may answer { ok } or { error } (maybe later): show the error, or clear the draft once it is assigned.
        msg('Assigning…');
        Promise.resolve(o.onAssign(sent)).then(res => {
          if (res && res.error) msg(res.error, true);
          else if (res && res.ok) { state = fresh(); save(); render(); msg(res.message || 'Assigned.'); }
          else msg('');
        }).catch(() => msg('Could not assign this right now. Check your connection and try again.', true));
      }
    };

    // Typing and choosing change the draft in place. Only things that change the layout redraw.
    const onEdit = e => {
      const el = e.target, i = Number(el.dataset.i), b = state.blocks[i];
      if (el.dataset.g !== undefined && b) {            // a question-set option
        if (el.dataset.g === 'count') b.opts.count = Math.max(1, Math.min(30, Math.floor(Number(el.value)) || 1));
        else WS.fieldSet(WS.GEN_FIELDS[b.gen].find(f => f.k === el.dataset.g), b.opts, el.type === 'checkbox' ? el.checked : el.value);
        if (e.type === 'change') drawSample(i);
      } else if (el.dataset.s) {
        const k = el.dataset.s;
        if (!b) {                                       // worksheet-level settings
          if (k === 'perStudent') state.perStudent = el.value === '1'; else state[k] = el.value;
        } else if (k === 'option') b.options[Number(el.dataset.j)] = el.value;
        else if (k === 'answer' && b.type === 'choice') b.answer = Number(el.dataset.j);
        else if (k === 'type') { if (e.type === 'change') { b.type = el.value; if (b.type === 'text') b.answer = ''; else { b.answer = 0; b.options = b.options && b.options.length ? b.options : ['', '', '', '']; } save(); render(); return; } }
        else if (k === 'points') b.points = Math.max(1, Math.min(10, Math.floor(Number(el.value)) || 1));
        else b[k] = el.value;
      } else return;
      save(); summary();
    };
    host.oninput = onEdit;
    host.onchange = onEdit;

    render();
    return { state: () => state, ready };
  }

  return { mount, clean };
})();

// The standalone page has an element with this id; the Homework tab mounts the builder itself.
(() => { const el = typeof document !== 'undefined' && document.getElementById('wb-app'); if (el) WS.builder.mount(el, {}); })();
