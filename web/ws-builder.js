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
      // A staff with only a key or time signature counts as music too (those questions made editable).
      const music = b.notation && ((b.notation.notes && b.notation.notes.length) || b.notation.keySig || b.notation.time) ? { notation: b.notation } : {};
      const syms = WS.symbols ? WS.symbols.clean(b.symbols) : '';
      if (syms) music.symbols = syms;
      if (b.type === 'choice') {
        const opts = b.options.map((t, j) => ({ t: String(t).trim(), j })).filter(o => o.t);
        const right = opts.findIndex(o => o.j === b.answer);
        if (opts.length < 2) errors.push(at + ' needs at least 2 choices.');
        else if (right < 0) errors.push(at + ': pick which choice is right.');
        else blocks.push(Object.assign({ id: b.id, type: 'choice', points, prompt, options: opts.map(o => o.t), answer: right }, music));
      } else {
        const answer = String(b.answer || '').trim();
        if (!answer) { errors.push(at + ' needs an answer.'); return; }
        const accept = String(b.accept || '').split(',').map(s => s.trim()).filter(Boolean);
        // A note name keeps its letter and ♯/♭ buttons, and is graded so "F♯", "f#" and "F#" all count.
        if (b.type === 'noteName') blocks.push(Object.assign({ id: b.id, type: 'noteName', accidentals: true, points, prompt, answer: WS.norm(answer) }, music));
        else blocks.push(Object.assign({ id: b.id, type: 'text', points, prompt, answer }, music, accept.length ? { accept } : {}));
      }
    });
    return { blocks, errors };
  }

  function questionCount(state) {
    const { blocks } = clean(state);
    return blocks.length ? WS.expand({ v: 1, gv: 2, blocks }, 'count').length : 0;
  }

  function fieldHTML(f, i, opts) {
    const v = WS.fieldGet(f, opts);
    if (f.multi) return `<fieldset class="wb-f wb-multi"><legend>${esc(f.label)}</legend>${f.multi.map(c => `<label><input type="checkbox" data-i="${i}" data-g="${f.k}" data-v="${c[0]}" ${v.includes(c[0]) ? 'checked' : ''}> ${esc(c[1])}</label>`).join('')}</fieldset>`;
    if (!f.choices) return `<label class="wb-f"><input type="checkbox" data-i="${i}" data-g="${f.k}" ${v ? 'checked' : ''}> ${esc(f.label)}</label>`;
    return `<label class="wb-f">${esc(f.label)} <select data-i="${i}" data-g="${f.k}">${f.choices.map(c => `<option value="${c[0]}" ${String(c[0]) === String(v) ? 'selected' : ''}>${esc(c[1])}</option>`).join('')}</select></label>`;
  }

  // A set's settings, shown in the left menu while the teacher customizes it.
  function settingsHTML(b, i) {
    const info = WS.GEN_INFO[b.gen];
    return `<div class="wb-cust"><h3>${i + 1}. ${esc(info.label)}: settings</h3>
      <label class="wb-f">Questions <input type="number" min="1" max="30" value="${Number(b.opts.count) || 6}" data-i="${i}" data-g="count"></label>
      ${WS.GEN_FIELDS[b.gen].map(f => fieldHTML(f, i, b.opts)).join('')}
      <label class="wb-f">Points each <input type="number" min="1" max="10" value="${Number(b.points) || 1}" data-i="${i}" data-s="points"></label>
      <button type="button" class="ws-btn primary" data-a="cust-done">Done</button></div>`;
  }
  // One line on the card saying how the set is set up.
  function genSummary(b) {
    const n = Number(b.opts.count) || 6, out = [n + ' question' + (n === 1 ? '' : 's')];
    WS.GEN_FIELDS[b.gen].forEach(f => {
      const v = WS.fieldGet(f, b.opts);
      if (f.multi) { if (v.length < f.multi.length) out.push(f.multi.filter(c => v.includes(c[0])).map(c => c[1]).join(', ')); }
      else if (f.choices) { const c = f.choices.find(c => String(c[0]) === String(v)); if (c) out.push(f.label + ': ' + c[1]); }
      else if (v) out.push(f.label);
    });
    const p = Number(b.points) || 1;
    return out.concat(p + ' point' + (p === 1 ? '' : 's') + ' each').join(' · ');
  }

  // The big symbols on one of the teacher's own questions (click one to take it off), and the symbol search
  // when it's open (sp = its search words and where a symbol goes).
  function symbolsHTML(b, i, sp) {
    if (!WS.symbols) return '';
    const have = WS.symbols.parts(WS.symbols.clean(b.symbols));
    const row = have.length ? `<div class="wb-symrow"><span class="wb-hint">Big symbols:</span>${have.map((c, j) => `<button type="button" class="wb-symx" data-a="sym-del" data-i="${i}" data-j="${j}" title="Take this symbol off"><span class="ws-syms">${WS.symHTML(c)}</span><small>✕</small></button>`).join('')}</div>` : '';
    return row + (sp ? WS.symbols.pickerHTML(i, b, sp)
      : `<div class="wb-add-row"><button type="button" class="ws-btn wb-plus" data-a="sym-open" data-i="${i}">+ Add a symbol</button><span class="wb-hint">Search music symbols by name: forte, fermata, coda…</span></div>`);
  }

  function cardHTML(b, i, last, editing, saving, sp) {
    const move = `<span class="wb-tools"><button type="button" class="wb-ic" data-a="up" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button><button type="button" class="wb-ic" data-a="down" data-i="${i}" ${last ? 'disabled' : ''} aria-label="Move down">↓</button><button type="button" class="wb-ic danger" data-a="del" data-i="${i}" aria-label="Remove">✕</button></span>`;
    const pts = `<label class="wb-f">Points each <input type="number" min="1" max="10" value="${Number(b.points) || 1}" data-i="${i}" data-s="points"></label>`;
    if (b.type === 'gen') {
      const info = WS.GEN_INFO[b.gen];
      return `<section class="wb-card${editing ? ' on' : ''}" data-i="${i}"><div class="wb-head"><b>${i + 1}. ${esc(info.label)}</b>${move}</div>
        <div class="wb-sumrow"><span class="wb-sum" data-sum="${i}">${esc(genSummary(b))}</span><button type="button" class="ws-btn" data-a="customize" data-i="${i}">${editing ? 'Customizing…' : 'Customize'}</button></div>
        <div class="wb-sample"><div class="wb-sample-head"><span class="wb-sample-title" data-stitle="${i}">Example set</span><button type="button" class="wb-link" data-a="resample" data-i="${i}">Make a new set</button></div><div class="wb-sample-body" data-sample="${i}"></div></div></section>`;
    }
    const kind = `<label class="wb-f">Answer type <select data-i="${i}" data-s="type"><option value="choice" ${b.type === 'choice' ? 'selected' : ''}>Pick one</option><option value="text" ${b.type === 'text' ? 'selected' : ''}>Type it</option><option value="noteName" ${b.type === 'noteName' ? 'selected' : ''}>Name a note</option></select></label>`;
    const mk = (b.notation && b.notation.mark) || '';
    // New markings come from the symbol bank. A question made from a Musical terms set still has its marking
    // drawn on the staff, so say which and let the teacher take it off.
    const sym = mk && WS.MARKS && WS.MARKS[mk] ? `<span class="wb-hint">Marking on the staff: <b>${esc(WS.MARKS[mk][0])}</b></span> <button type="button" class="wb-link danger" data-a="del-mark" data-i="${i}">Take it off</button>` : '';
    let body;
    if (b.type === 'choice') {
      body = '<div class="wb-opts">' + b.options.map((t, j) => `<div class="wb-opt"><input type="radio" name="ans${i}" data-i="${i}" data-s="answer" data-j="${j}" ${b.answer === j ? 'checked' : ''} aria-label="This one is right"><input type="text" value="${esc(t)}" placeholder="Choice ${j + 1}" data-i="${i}" data-s="option" data-j="${j}">${b.options.length > 2 ? `<button type="button" class="wb-ic" data-a="del-opt" data-i="${i}" data-j="${j}" aria-label="Remove choice">✕</button>` : ''}</div>`).join('') +
        '<div class="wb-add-row">' + (b.options.length < 6 ? `<button type="button" class="ws-btn wb-plus" data-a="add-opt" data-i="${i}">+ Add a choice</button>` : '') +
        (WS.suggest ? `<button type="button" class="ws-btn wb-plus" data-a="suggest" data-i="${i}" title="Fill the other choices with wrong answers like the right one">Fill in wrong answers</button>` : '') +
        '</div><div class="wb-hint">Type the right answer in a choice and tick the circle next to it. <b>Fill in wrong answers</b> puts answers of the same kind in the empty choices (right answer <i>forte</i> gets <i>piano</i>, <i>mezzo forte</i>…; <i>D major</i> gets nearby keys). When every choice is full, press it again for different ones.</div></div>';
    } else if (b.type === 'noteName') {
      body = `<div class="wb-fields"><label class="wb-f wide">Right note <input type="text" value="${esc(b.answer || '')}" placeholder="F#, Bb, C" data-i="${i}" data-s="answer"></label></div><div class="wb-hint">Students tap a letter and ♯ or ♭. Type the answer like F# or Bb.</div>`;
    } else {
      body = `<div class="wb-fields"><label class="wb-f wide">Right answer <input type="text" value="${esc(b.answer || '')}" data-i="${i}" data-s="answer"></label>
        <label class="wb-f wide">Also accept <small>(separate with commas)</small> <input type="text" value="${esc(b.accept || '')}" data-i="${i}" data-s="accept"></label></div><div class="wb-hint">Capital letters and extra spaces don't matter.</div>`;
    }
    const keep = !WS.saved ? '' : saving ? WS.saved.formHTML(i) : `<button type="button" class="wb-link" data-a="sv-open" data-i="${i}" title="Keep a copy to reuse on other worksheets">Save to a folder…</button>`;
    const head = `<div class="wb-head"><b>${i + 1}. Your own question</b>${saving ? '' : keep}${move}</div>${saving ? keep : ''}`;
    if (b.done) return `<section class="wb-card" data-i="${i}">${head}${ownViewHTML(b, i)}</section>`;
    return `<section class="wb-card" data-i="${i}">${head}
      <label class="wb-f wide">Question <textarea rows="2" data-i="${i}" data-s="prompt" placeholder="What does allegro mean?">${esc(b.prompt || '')}</textarea></label>
      ${b.notation ? `<div class="wb-music"><div class="wb-sample-head"><span>Music</span><span><button type="button" class="wb-link" data-a="copy-img" data-i="${i}">Copy as image</button> <button type="button" class="wb-link danger" data-a="del-music" data-i="${i}">Remove music</button></span></div>${sym ? `<div class="wb-music-opts">${sym}</div>` : ''}<div class="wb-se" data-se="${i}"></div></div>`
        : `<div class="wb-add-row"><button type="button" class="ws-btn wb-plus" data-a="add-music" data-i="${i}">+ Add music</button><span class="wb-hint">Click notes onto a staff.</span></div>`}
      ${symbolsHTML(b, i, sp)}
      <div class="wb-fields">${kind}${pts}</div>${body}
      <div class="wb-foot wb-own-foot"><span class="wb-hint">Done folds this question up so it looks like it will on the worksheet.</span><button type="button" class="ws-btn primary" data-a="own-done" data-i="${i}">Done</button></div></section>`;
  }

  // A finished own question, folded up: it reads as it will on the worksheet (right answer marked), with Edit
  // to open it again. Anything still missing is said in plain words.
  function ownViewHTML(b, i) {
    const problem = (clean({ blocks: [b] }).errors[0] || '').replace(/^Part 1:?\s*/, '');
    const music = b.notation && ((b.notation.notes || []).length || b.notation.keySig || b.notation.time || b.notation.mark);
    const syms = WS.symbols ? WS.symbols.clean(b.symbols) : '';
    const ans = b.type === 'choice'
      ? '<div class="wb-sample-opts">' + b.options.map((t, k) => String(t).trim() ? `<span class="${k === b.answer ? 'right' : ''}">${esc(WS.show(t))}</span>` : '').join('') + '</div>'
      : `<div class="wb-mini-ans">Answer: <b>${esc(WS.show(b.answer || ''))}</b>${b.accept ? ` <span>(also ${esc(b.accept)})</span>` : ''}</div>`;
    const p = Number(b.points) || 1;
    return `<div class="wb-own-view"><div class="wb-own-q">${b.prompt ? esc(WS.show(b.prompt)) : '<i>No question yet</i>'}</div>
      ${syms ? WS.symsHTML(syms) : ''}${music ? `<div class="ws-staff" data-own="${i}"></div>` : ''}${ans}
      ${problem ? `<div class="wb-warn">${esc(problem[0].toUpperCase() + problem.slice(1))}</div>` : ''}</div>
      <div class="wb-sumrow"><span class="wb-sum">${{ choice: 'Pick one', text: 'Type it', noteName: 'Name a note' }[b.type] || ''} · ${p} point${p === 1 ? '' : 's'}</span><button type="button" class="ws-btn" data-a="own-edit" data-i="${i}">Edit</button></div>`;
  }

  // Taking a marking off (questions made from a Musical terms set have one): if the music is just the standard
  // bar drawn for that marking (ws-marks.js), the music goes too; the teacher's own notes stay.
  function removeMark(b) {
    const nt = b.notation, same = (x, y) => x && y && JSON.stringify([x.notes, x.durs, x.time || '']) === JSON.stringify([y.notes, y.durs, y.time || '']);
    if (nt && nt.mark && same(nt, WS.markPicture(nt.mark))) delete b.notation; else if (nt) delete nt.mark;
  }

  function mount(host, o = {}) {
    let state = loadDraft();
    const seeds = {};   // sample number for each card, so "Show another" can change it
    const samples = {}; // the example questions each card shows, for "Copy as image"
    let editing = null; // id of the question set whose settings fill the left menu, or null for the Add list
    let savingId = null; // id of the own question showing its "Save to" row
    let symOpen = null;  // the symbol search that's open: { id, q, to }, or null
    const carets = {};   // where the cursor last was in a question's words or choices ("b3:prompt", "b3:opt1")
    // A fresh worksheet numbers its parts from b1 again, so nothing open or remembered may carry over.
    const forget = () => { symOpen = null; Object.keys(carets).forEach(k => delete carets[k]); };
    const openGroups = new Set(); // which groups of the Add menu are open, so a redraw keeps them that way
    host.classList.add('wb');
    // <details> toggles don't bubble, so listen on the way down.
    host.addEventListener('toggle', e => { const g = e.target.dataset && e.target.dataset.grp; if (g) openGroups[e.target.open ? 'add' : 'delete'](g); }, true);

    const save = () => { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(state)); } catch (e) { /* storage full or blocked: the draft just isn't kept */ } };
    const msg = (text, bad) => { const m = host.querySelector('.wb-msg'); m.textContent = text || ''; m.classList.toggle('bad', !!bad); };
    const summary = () => {
      const q = questionCount(state);
      host.querySelector('.wb-count').textContent = state.blocks.length ? `${q} question${q === 1 ? '' : 's'} in ${state.blocks.length} part${state.blocks.length === 1 ? '' : 's'}` : 'Empty';
    };

    // Every question the set makes, with the right answer marked, so the teacher can check the whole set.
    function drawSample(i) {
      const b = state.blocks[i], box = host.querySelector(`[data-sample="${i}"]`);
      if (!b || b.type !== 'gen' || !box) return;
      const one = { id: 's', type: 'gen', gen: b.gen, opts: Object.assign({}, b.opts) };
      const qs = WS.expand({ v: 1, gv: 2, blocks: [one] }, 'sample' + (seeds[b.id] || 0));
      samples[b.id] = qs;
      const title = host.querySelector(`[data-stitle="${i}"]`);
      if (title) title.textContent = `Example set: ${qs.length} question${qs.length === 1 ? '' : 's'}` + (state.perStudent ? ' (each student gets a different set like this)' : '');
      if (!qs.length) { box.textContent = 'These options make no questions. Try changing them.'; return; }
      box.innerHTML = '<div class="wb-qgrid">' + qs.map((q, j) => `<div class="wb-mini${q.notation && (q.notation.notes || []).length > 3 ? ' wide' : ''}">
        <div class="wb-mini-head"><b>${j + 1}.</b> <span>${esc(WS.show(q.prompt))}</span><button type="button" class="wb-link" data-a="edit-q" data-i="${i}" data-j="${j}">Edit</button><button type="button" class="wb-link" data-a="copy-img" data-i="${i}" data-j="${j}" title="Copy this question as a picture">Copy</button></div>
        ${q.notation ? '<div class="ws-staff"></div>' : ''}
        ${q.options ? '<div class="wb-sample-opts">' + q.options.map((t, k) => `<span class="${k === q.answer ? 'right' : ''}">${esc(WS.show(t))}</span>`).join('') + '</div>'
          : `<div class="wb-mini-ans">Answer: <b>${esc(WS.show(q.answer))}</b></div>`}</div>`).join('') + '</div>';
      box.querySelectorAll('.ws-staff').forEach((el, k) => WS.draw(el, qs.filter(q => q.notation)[k].notation));
    }

    function render() {
      // The question sets, in folding groups by topic (Notes and keys, Rhythm, …) so the list stays short.
      const groups = {};
      Object.keys(WS.GEN_INFO).forEach(k => (groups[WS.GEN_INFO[k].group] ||= []).push(k));
      const set = Object.keys(groups).map(g => `<details class="wb-group" data-grp="${esc(g)}"${openGroups.has(g) ? ' open' : ''}><summary>${esc(g)} <span>${groups[g].length}</span></summary>
        ${groups[g].map(k => `<button type="button" class="wb-add" data-a="add" data-gen="${k}"><b>+ ${esc(WS.GEN_INFO[k].label)}</b><span>${esc(WS.GEN_INFO[k].blurb)}</span></button>`).join('')}</details>`).join('');
      const own = `<button type="button" class="wb-add wb-own" data-a="add-own"><b>+ Your own question</b><span>Pick one, or type the answer.</span></button>`;
      const kept = WS.saved ? WS.saved.paletteHTML(openGroups) : '';
      const due = state.dueAt || '';
      const ei = state.blocks.findIndex(b => b.id === editing && b.type === 'gen');
      if (ei < 0) editing = null;
      host.innerHTML = `
        <div class="wb-bar"><input type="text" class="wb-title" data-s="title" placeholder="Worksheet name" value="${esc(state.title)}" maxlength="120">
          <span class="wb-count"></span>
          <button type="button" class="ws-btn" data-a="preview">Preview / Edit</button>
          <button type="button" class="ws-btn" data-a="print">Print / PDF…</button>
          <button type="button" class="ws-btn primary" data-a="assign">Assign…</button></div>
        <div class="wb-msg" role="status"></div>
        <div class="wb-cols">
          <aside class="wb-pal">${ei >= 0 ? settingsHTML(state.blocks[ei], ei) : `<h3>Add to your worksheet</h3>${own}${kept}<h3>Question sets</h3>${set}`}</aside>
          <main class="wb-main">
            ${state.blocks.length ? state.blocks.map((b, i) => cardHTML(b, i, i === state.blocks.length - 1, i === ei, b.id === savingId, symOpen && symOpen.id === b.id ? symOpen : null)).join('') : '<div class="wb-empty"><b>Start by adding a question set</b><span>Pick one on the left. You can mix several topics and add your own questions.</span></div>'}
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
        <div class="wb-overlay" hidden><div class="wb-modal"><div class="wb-modal-head"><b>Preview / Edit</b>
          <span class="se-grp wb-pv-tabs"><button type="button" class="se-b" data-a="pv-online">Online</button><button type="button" class="se-b" data-a="pv-paper">Paper</button></span>
          <label class="wb-pv-pics" hidden><input type="checkbox" data-pv-pics> Symbol pictures</label>
          <button type="button" class="ws-btn" data-a="close">Close</button></div><div class="wb-modal-note"></div><div class="wb-modal-body" data-pv-body></div></div></div>`;
      state.blocks.forEach((_, i) => drawSample(i));
      // Staff editors: an edit saves the draft without redrawing the builder (that would lose the picked note).
      host.querySelectorAll('[data-se]').forEach(el => { const b = state.blocks[Number(el.dataset.se)]; WS.staffEdit(el, b.notation, nt => { b.notation = nt; save(); }); });
      host.querySelectorAll('[data-own]').forEach(el => WS.draw(el, state.blocks[Number(el.dataset.own)].notation, { width: Math.min(640, (el.clientWidth || 640) - 14) }));
      summary();
    }

    // The worksheet is ready only when every part is finished and there's a name.
    function ready() {
      const c = clean(state);
      if (!state.title.trim()) return { error: 'Give your worksheet a name first.' };
      if (c.errors.length) return { error: c.errors[0] };
      if (!c.blocks.length) return { error: 'Add at least one question first.' };
      const sheet = { v: 1, gv: 2, blocks: c.blocks }, bad = WS.validate(sheet);
      if (bad.length) return { error: bad[0] };
      if (!WS.expand(sheet, 'check').length) return { error: 'These settings make no questions. Try different options.' };
      return { sheet, c };
    }

    // One Preview window with two sides: Online (what a student sees and answers) and Paper (the printout).
    // "Print / PDF…" opens it on the Paper side.
    let picsChanged = false;   // the Symbol pictures switch was used while the Preview was open
    const PREVIEW = { preview: 'online', 'pv-online': 'online', print: 'paper', 'pv-paper': 'paper' };
    const PV_NOTE = { online: 'How a student sees it. You can answer and check. Each student gets their own questions when "own questions" is on.',
      paper: 'Exactly what prints. Change the options and the pages update.' };
    function showPreview(mode, sheet) {
      const box = host.querySelector('.wb-overlay'), body = box.querySelector('[data-pv-body]');
      box.hidden = false;
      body.className = 'wb-modal-body'; // the Online side renames it
      box.querySelector('.wb-modal').classList.toggle('paper', mode === 'paper');
      box.querySelectorAll('.wb-pv-tabs .se-b').forEach(b => b.classList.toggle('on', b.dataset.a === 'pv-' + mode));
      box.querySelector('.wb-modal-note').textContent = PV_NOTE[mode];
      // Sets that can show a symbol picture (Musical terms) get one switch here, for both sides. It's the set's
      // own option, so students see the pictures too.
      const picSets = state.blocks.filter(b => b.type === 'gen' && (WS.GEN_FIELDS[b.gen] || []).some(f => f.k === 'pics'));
      const pics = box.querySelector('[data-pv-pics]');
      pics.parentElement.hidden = !picSets.length;
      pics.checked = picSets.some(b => b.opts.pics);
      pics.onchange = () => {
        picSets.forEach(b => { b.opts.pics = pics.checked; });
        picsChanged = true;
        save();
        state.blocks.forEach((b, i) => { if (picSets.includes(b)) drawSample(i); });
        const r = ready(); if (!r.error) showPreview(mode, r.sheet);
      };
      const o = { title: state.title.trim(), instructions: state.instructions.trim() };
      body.onchange = body.onclick = body.oninput = null; // each side sets its own handlers
      // The printout's layout (order, widths, page breaks) is kept with the draft, on this device only.
      if (mode === 'paper') WS.print.paper(body, Object.assign(o, { sheet, layout: state.print, onLayout: L => { state.print = L; save(); } }));
      else { WS.mount(body, { title: o.title, blocks: WS.expand(sheet, 'preview'), practice: true }); }
    }

    // A made-up set can't have one question changed (it's remade from a number each time), so editing turns
    // the set shown into the teacher's own questions, which they can then change freely.
    function editSet(i, j) {
      const b = state.blocks[i], qs = samples[b.id] || [];
      if (!qs.length) return;
      const note = state.perStudent ? '\n\nEveryone will get these same questions instead of a new set each.' : '';
      if (!confirm(`To edit, these ${qs.length} questions become your own questions, and you can change any of them.${note}`)) return;
      const own = qs.map(q => {
        const c = { id: 'b' + (++state.n), type: q.type, points: b.points, prompt: q.prompt, done: true };   // finished, so folded up
        if (q.notation) c.notation = JSON.parse(JSON.stringify(q.notation));
        if (q.type === 'choice') Object.assign(c, { options: q.options.slice(), answer: q.answer });
        else Object.assign(c, { answer: q.answer, accept: (q.accept || []).join(', ') });
        return c;
      });
      state.blocks.splice(i, 1, ...own);
      save(); render();
      const card = host.querySelector(`.wb-card[data-i="${i + j}"]`);
      card?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      card?.querySelector('textarea')?.focus({ preventScroll: true });
      msg(`Made ${own.length} questions you can edit.`);
    }

    // A symbol from the search goes big under the question, or into its words or a choice where the teacher
    // last had the cursor (at the end if they haven't clicked in that box).
    function addSymbol(i, c) {
      const b = state.blocks[i];
      let to = symOpen ? symOpen.to : 'big';
      if (/^opt/.test(to) && (b.type !== 'choice' || Number(to.slice(3)) >= b.options.length)) to = symOpen.to = 'big';   // that choice is gone
      if (to === 'big') {
        const s = WS.symbols.clean(b.symbols);
        if (WS.symbols.parts(s).length >= WS.symbols.MAX) { msg(`A question can have up to ${WS.symbols.MAX} big symbols.`, true); return; }
        b.symbols = s + c;
      } else {
        const j = to === 'prompt' ? -1 : Number(to.slice(3)), key = b.id + ':' + to;
        const old = j < 0 ? String(b.prompt || '') : String(b.options[j] || '');
        const at = key in carets ? Math.min(carets[key], old.length) : old.length;
        if (j < 0) b.prompt = old.slice(0, at) + c + old.slice(at); else b.options[j] = old.slice(0, at) + c + old.slice(at);
        carets[key] = at + c.length;   // the next symbol goes after this one
      }
      const list = host.querySelector(`[data-syml="${i}"]`), top = list ? list.scrollTop : 0;
      save(); render();
      const again = host.querySelector(`[data-syml="${i}"]`); if (again) again.scrollTop = top;
    }

    // Fill in wrong answers (ws-suggest.js): fills the empty choice boxes with wrong answers that fit the right one.
    // When every box is full it swaps all the wrong ones for new ones, so pressing again gives others.
    const tries = {};
    function suggest(i) {
      const b = state.blocks[i];
      if (b.type !== 'choice') return;
      tries[b.id] = (tries[b.id] || 0) + 1;
      const r = WS.rng(b.id + ':' + tries[b.id] + ':' + Date.now());
      const got = WS.suggest(b, r);
      if (!got) { msg('There are no wrong answers ready for that one. Type them yourself.', true); return; }
      if (got.need) { msg('Type the right answer in a choice and tick its circle (or add a symbol from the bank), then press Fill in wrong answers.', true); return; }
      if (got.right) b.options[b.answer] = got.right;
      // got.wrongs never holds the right answer or a repeat; only the teacher's typed choices need checking.
      const empty = b.options.map((t, j) => j !== b.answer && !String(t).trim() ? j : -1).filter(j => j >= 0);
      const wrongs = got.wrongs.filter(w => !b.options.some(t => got.same(t, w)));
      if (empty.length && empty.length < b.options.length - 1) {   // some typed, some empty: only fill the gaps
        empty.forEach((j, k) => { if (wrongs[k] !== undefined) b.options[j] = wrongs[k]; });
      } else {
        // All empty or all full: a fresh set of wrong answers, with the right one in a random place.
        const fresh = got.wrongs.slice(0, Math.max(3, b.options.length - 1));
        const at = r.int(0, fresh.length);
        b.options = fresh.slice(0, at).concat(b.options[b.answer], fresh.slice(at));
        b.answer = at;
      }
      save(); render();
      msg(got.right ? `Filled in the answer (${got.right}) and choices from the symbol. Check that they fit.` : 'Choices filled in. Check that they fit your question.');
    }

    function addBlock(b) { b.id = 'b' + (++state.n); state.blocks.push(b); save(); render(); host.querySelector(`.wb-card[data-i="${state.blocks.length - 1}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }

    host.onclick = e => {
      const t = e.target.closest('[data-a]'); if (!t) return;
      const a = t.dataset.a, i = Number(t.dataset.i), j = Number(t.dataset.j);
      msg('');
      if (a === 'sv-open') { savingId = state.blocks[i].id; render(); host.querySelector(`[data-svf="${i}"], [data-svn="${i}"]:not([hidden])`)?.focus(); return; }
      if (WS.saved && WS.saved.act(a, t, host, {
        block: k => state.blocks[k], add: q => addBlock(q), msg, render, cancel: () => { savingId = null; },
        addAll: qs => { qs.forEach(q => { q.id = 'b' + (++state.n); state.blocks.push(q); }); save(); render(); },
      })) return;
      if (a === 'add') { editing = 'b' + (state.n + 1); } // a new set opens with its settings showing
      if (a === 'add') addBlock({ type: 'gen', gen: t.dataset.gen, points: 1, opts: Object.assign({}, WS.GEN_INFO[t.dataset.gen].opts) });
      else if (a === 'add-own') addBlock({ type: 'choice', points: 1, prompt: '', options: ['', '', '', ''], answer: 0, accept: '' });
      else if (a === 'up' || a === 'down') { const k = a === 'up' ? i - 1 : i + 1; [state.blocks[i], state.blocks[k]] = [state.blocks[k], state.blocks[i]]; save(); render(); }
      else if (a === 'del') { state.blocks.splice(i, 1); save(); render(); }
      else if (a === 'resample') { const b = state.blocks[i]; seeds[b.id] = (seeds[b.id] || 0) + 1; drawSample(i); }
      else if (a === 'add-music') { state.blocks[i].notation = { clef: 'treble', notes: [], durs: [] }; save(); render(); host.querySelector(`[data-se="${i}"] .se-staff`)?.focus(); }
      else if (a === 'del-music') { delete state.blocks[i].notation; save(); render(); }
      else if (a === 'copy-img') {
        const b = state.blocks[i], q = b.type === 'gen' ? (samples[b.id] || [])[j] : Object.assign({}, b, { options: b.type === 'choice' ? b.options.filter(t => String(t).trim()) : null });
        if (q) WS.print.copyImage(q).then(m => msg(m), () => msg('Could not copy the picture here. Try another browser.', true));
      }
      else if (a === 'edit-q') editSet(i, j);
      else if (a === 'sym-open') { symOpen = { id: state.blocks[i].id, q: '', to: 'big' }; render(); host.querySelector(`[data-symq="${i}"]`)?.focus(); }
      else if (a === 'sym-close') { symOpen = null; render(); }
      else if (a === 'sym-del') { const b = state.blocks[i], s = WS.symbols.parts(WS.symbols.clean(b.symbols)); s.splice(j, 1); b.symbols = s.join(''); save(); render(); }
      else if (a === 'sym-add') addSymbol(i, t.dataset.c);
      else if (a === 'del-mark') { removeMark(state.blocks[i]); save(); render(); }
      else if (a === 'suggest') suggest(i);
      else if (a === 'own-done' || a === 'own-edit') {
        const b = state.blocks[i];
        b.done = a === 'own-done';
        if (b.done && symOpen && symOpen.id === b.id) symOpen = null;
        save(); render();
        const card = host.querySelector(`.wb-card[data-i="${i}"]`);
        card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        if (!b.done) card?.querySelector('textarea')?.focus({ preventScroll: true });
      }
      else if (a === 'customize') { editing = state.blocks[i].id; render(); host.querySelector('.wb-pal')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
      else if (a === 'cust-done') { editing = null; render(); }
      else if (a === 'add-opt') { state.blocks[i].options.push(''); save(); render(); }
      else if (a === 'del-opt') { const b = state.blocks[i]; b.options.splice(j, 1); if (b.answer === j) b.answer = 0; else if (b.answer > j) b.answer--; save(); render(); }
      else if (a === 'reset') { if (confirm('Clear this worksheet and start over?')) { state = fresh(); forget(); save(); render(); } }
      else if (PREVIEW[a]) {
        const r = ready(); if (r.error) { msg(r.error, true); return; }
        showPreview(PREVIEW[a], r.sheet);
      } else if (a === 'close') {
        host.querySelector('.wb-overlay').hidden = true;
        if (picsChanged) { picsChanged = false; render(); }   // the cards' summaries and Customize follow the switch
      }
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
          else if (res && res.ok) { state = fresh(); forget(); save(); render(); msg(res.message || 'Assigned.'); }
          else msg('');
        }).catch(() => msg('Could not assign this right now. Check your connection and try again.', true));
      }
    };

    // Typing and choosing change the draft in place. Only things that change the layout redraw.
    const onEdit = e => {
      const el = e.target, i = Number(el.dataset.i), b = state.blocks[i];
      if (el.dataset.svf !== undefined) { if (e.type === 'change') WS.saved.onPick(el, host); return; }
      if (el.dataset.symq !== undefined) { if (symOpen) { symOpen.q = el.value; WS.symbols.search(host, el.dataset.symq, el.value); } return; }
      if (el.dataset.symto !== undefined) { if (symOpen) symOpen.to = el.value; return; }
      if (el.dataset.g !== undefined && b) {            // a question-set option
        if (el.dataset.g === 'count') b.opts.count = Math.max(1, Math.min(30, Math.floor(Number(el.value)) || 1));
        else if (!WS.fieldSet(WS.GEN_FIELDS[b.gen].find(f => f.k === el.dataset.g), b.opts, el.type === 'checkbox' ? el.checked : el.value, el.dataset.v)) {
          el.checked = true; msg('Keep at least one ticked.', true); return;
        }
        if (e.type === 'change') drawSample(i);
      } else if (el.dataset.s) {
        const k = el.dataset.s;
        if (!b) {                                       // worksheet-level settings
          if (k === 'perStudent') { state.perStudent = el.value === '1'; state.blocks.forEach((_, j) => drawSample(j)); } else state[k] = el.value;
        } else if (k === 'option') b.options[Number(el.dataset.j)] = el.value;
        else if (k === 'answer' && b.type === 'choice') b.answer = Number(el.dataset.j);
        else if (k === 'type') { if (e.type === 'change') { b.type = el.value; if (b.type !== 'choice') b.answer = ''; else { b.answer = 0; b.options = b.options && b.options.length ? b.options : ['', '', '', '']; } save(); render(); return; } }
        else if (k === 'points') b.points = Math.max(1, Math.min(10, Math.floor(Number(el.value)) || 1));
        else b[k] = el.value;
      } else return;
      const sum = b && b.type === 'gen' && host.querySelector(`[data-sum="${i}"]`);
      if (sum) sum.textContent = genSummary(b);
      save(); summary();
    };
    host.oninput = onEdit;
    host.onchange = onEdit;
    // Remember the cursor in a question's words and choices, so a symbol from the search lands there.
    const keepCaret = e => {
      const el = e.target, b = state.blocks[Number(el.dataset && el.dataset.i)];
      if (!b || (el.dataset.s !== 'prompt' && el.dataset.s !== 'option')) return;
      carets[b.id + ':' + (el.dataset.s === 'prompt' ? 'prompt' : 'opt' + el.dataset.j)] = el.selectionEnd;
    };
    ['keyup', 'mouseup', 'input'].forEach(t => host.addEventListener(t, keepCaret));
    // Enter in the new folder's name box saves, like pressing Save.
    host.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.svn !== undefined) { e.preventDefault(); host.querySelector(`[data-a="sv-save"][data-i="${e.target.dataset.svn}"]`)?.click(); } });

    render();
    return { state: () => state, ready };
  }

  return { mount, clean };
})();

// The standalone page has an element with this id; the Homework tab mounts the builder itself.
(() => { const el = typeof document !== 'undefined' && document.getElementById('wb-app'); if (el) WS.builder.mount(el, {}); })();
