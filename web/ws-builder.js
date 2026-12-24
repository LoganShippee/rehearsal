'use strict';
/* Worksheet builder (teacher). WS.builder.mount(host, opts) shows a 2-pane studio:
   the worksheet outline on the left, and either the selected part's editor or the live Print preview on the right.
   Adding parts opens a wide catalog modal (or shows inline on a blank worksheet).
   opts.onAssign(payload) is called when the teacher presses Assign with a finished, checked worksheet
   (payload = { title, instructions, perStudent, maxAttempts, dueAt, showAnswers, latePolicy, gradePolicy, sheet }).
   Without it, the button explains that assigning happens from the Homework tab.
   opts.startWith = { sheet, title, settings } opens that worksheet as a new draft (a copy of an assigned one).
   opts.startIfNew = the same shape, used only when this browser has no worksheet to go back to.
   Drafts are named and kept by ws-library.js (this device, and the teacher's account when signed in);
   "My worksheets" lists them in a slide-over drawer; starter worksheets (ws-starters.js) have their own tab in the catalog. */
var WS = globalThis.WS || (globalThis.WS = {});

WS.builder = (() => {
  const esc = s => WS.esc(s);
  const TRIES = [[1, '1 try'], [2, '2 tries'], [3, '3 tries'], [5, '5 tries'], ['', 'As many as they like']];
  // showAnswers '' = best fit: right/wrong after each try when tries are unlimited, otherwise after the last try.
  const fresh = () => ({ title: '', instructions: '', perStudent: true, maxAttempts: '2', dueAt: '', showAnswers: '', latePolicy: 'accept', gradePolicy: 'best', blocks: [], n: 0 });
  const SHOW = [['', 'Best fit for the tries (recommended)'], ['after_try', 'After every try'], ['marks', 'Right/wrong after every try, answers at the end'],
    ['last_try', 'Score only, then right/wrong and answers after the last try'], ['due', 'Score only, then right/wrong and answers after the due date'], ['never', 'Never (score only)']];
  const LATE = [['accept', 'Accept late work, marked late'], ['lock', 'Don’t accept late work']];
  const KEPT = [['best', 'Best try'], ['last', 'Last try'], ['avg', 'Average']];
  const showFor = s => s.showAnswers || (s.maxAttempts === '' ? 'marks' : 'last_try');
  const isEmpty = s => !s.blocks.length && !String(s.title || '').trim() && !String(s.instructions || '').trim();
  const MAX_PARTS = 40;   // the most parts a worksheet can have (the server's MAX_SHEET_BLOCKS, tools/hw-worker/src/worksheets.js)
  const MAX_QUESTIONS = 60;   // the most questions a student can end up with (the server's MAX_SHEET_QUESTIONS)
  const UNSAVED_KEY ='rehearsal-ws-unsaved';   // the open worksheet's unsaved changes, on this device only

  // What students will see, in plain words, with a warning when the choice could hand out the answers or hide them for good.
  function answersHint(s, small = 0) {
    const mode = showFor(s), due = !!s.dueAt, shared = !s.perStudent, unlimited = s.maxAttempts === '';
    // Matches worksheets-rules.js feedbackFor: with their own questions, the due date shows answers only when late work isn't taken.
    const lock = s.latePolicy === 'lock', atDue = due && (shared || lock);
    const when = atDue ? (shared ? 'after the due date' : 'after their last try or the due date, whichever comes first') : 'after their last try';
    const words = {
      after_try: 'Students see what was right and the answers after every try.',
      marks: unlimited && !atDue ? 'Students see which questions were right after every try. With unlimited tries there is no last try, so the answers aren’t shown.'
        : `Students see which questions were right after every try, and the answers ${when}.`,
      last_try: unlimited && !atDue ? 'Students see just their score (with unlimited tries there is no last try).' : `Students see just their score, then everything ${when}.`,
      due: due ? 'Students see just their score until the due date, then everything.' : 'Students see just their score, then everything after their last try (there is no due date).',
      never: 'Students only ever see their score.',
    }[mode];
    const warn = [];
    if (shared && !due && ['after_try', 'marks', 'last_try', 'due'].includes(mode)) warn.push('Everyone has the same questions, so the first student to see the answers could share them. Add a due date to hold the answers until then, or give each student their own questions.');
    if (shared && due && mode === 'after_try') warn.push('With the same questions for everyone and answers after every try, students can copy answers from each other.');
    if (unlimited && ((mode === 'last_try' && !atDue) || (mode === 'due' && !due))) warn.push('With unlimited tries there is no last try, so students will only see their score.' + (due ? ' Choose "Don’t accept late work" after the due date to show the answers then.' : ''));
    if (s.latePolicy === 'lock' && !due) warn.push('"Don’t accept late work" needs a due date to do anything.');
    const tries = s.maxAttempts === '' ? 99 : Number(s.maxAttempts);
    if (small >= 2 && tries > 1 && ['after_try', 'marks'].includes(mode)) warn.push(`${small} questions have only 2 or 3 choices. With right/wrong shown after every try, a student can find the answer by trying each choice. Show the score only until the last try to avoid that.`);
    return { words, warn };
  }

  // A worksheet (as the server and starters store it) back into a draft the builder can edit. The teacher's own
  // questions come in folded up (finished); question sets keep their settings.
  function fromSheet(sheet, title, settings = {}) {
    const s = Object.assign(fresh(), { title: title || '' });
    ['instructions', 'perStudent', 'showAnswers', 'latePolicy', 'gradePolicy'].forEach(k => { if (settings[k] !== undefined && settings[k] !== null) s[k] = settings[k]; });
    s.maxAttempts = settings.maxAttempts == null ? '' : String(settings.maxAttempts);
    ((sheet && sheet.blocks) || []).forEach(b => {
      const id = 'b' + (++s.n), points = Number(b.points) || 1;
      if (b.type === 'gen') { if (WS.GEN_INFO[b.gen]) s.blocks.push({ id, type: 'gen', gen: b.gen, points, opts: Object.assign({}, WS.GEN_INFO[b.gen].opts, b.opts) }); return; }
      if (b.type === 'lesson') { s.blocks.push({ id, type: 'lesson', title: String(b.title || ''), text: String(b.text || ''), examples: JSON.parse(JSON.stringify(b.examples || [])), done: true }); return; }
      const c ={ id, type: b.type, points, prompt: String(b.prompt || ''), done: true };
      if (b.notation) c.notation = JSON.parse(JSON.stringify(b.notation));
      if (b.symbols) c.symbols = b.symbols;
      if (b.type === 'choice') Object.assign(c, { options: (b.options || []).slice(), answer: Number(b.answer) || 0, accept: '' });
      else Object.assign(c, { answer: String(b.answer || ''), accept: (b.accept || []).join(', ') });
      s.blocks.push(c);
    });
    return s;
  }

  // The blocks as the server and the student page want them, plus plain-words problems for any that aren't finished.
  function clean(state) {
    const blocks = [], errors = [];
    let firstBadIndex = -1;
    const fail = (idx, txt) => { if (firstBadIndex < 0) firstBadIndex = idx; errors.push(txt); };
    state.blocks.forEach((b, i) => {
      const at = 'Part ' + (i + 1);
      const points = Math.max(1, Math.min(10, Math.floor(Number(b.points) || 1)));
      if (b.type === 'gen') { blocks.push({ id: b.id, type: 'gen', gen: b.gen, points, opts: Object.assign({}, b.opts) }); return; }
      if (b.type === 'lesson') {
        const title = String(b.title || '').trim(), text = String(b.text || '').trim();
        if (!title && !text) fail(i, at + ': type the lesson, or remove it.');
        else blocks.push({ id: b.id, type: 'lesson', title, text, examples: b.examples || [] });
        return;
      }
      const prompt = String(b.prompt || '').trim();
      if (!prompt) { fail(i, at + ' needs its question text.'); return; }
      // A staff with only a key or time signature counts as music too (those questions made editable).
      const music = b.notation && ((b.notation.notes && b.notation.notes.length) || b.notation.keySig || b.notation.time || (b.notation.clef && b.notation.clef !== 'treble')) ?{ notation: b.notation } : {};
      const syms = WS.symbols ? WS.symbols.clean(b.symbols) : '';
      if (syms) music.symbols = syms;
      if (b.type === 'choice') {
        const opts = b.options.map((t, j) => ({ t: String(t).trim(), j })).filter(o => o.t);
        const right = opts.findIndex(o => o.j === b.answer);
        if (opts.length < 2) fail(i, at + ' needs at least 2 choices.');
        else if (right < 0) fail(i, at + ': pick which choice is right.');
        else blocks.push(Object.assign({ id: b.id, type: 'choice', points, prompt, options: opts.map(o => o.t), answer: right }, music));
      } else {
        const answer = String(b.answer || '').trim();
        if (!answer) { fail(i, at + ' needs an answer.'); return; }
        const accept = String(b.accept || '').split(',').map(s => s.trim()).filter(Boolean);
        // A note name keeps its letter and ♯/♭ buttons, and is graded so "F♯", "f#" and "F#" all count.
        if (b.type === 'noteName') blocks.push(Object.assign({ id: b.id, type: 'noteName', accidentals: true, points, prompt, answer: WS.norm(answer) }, music));
        else blocks.push(Object.assign({ id: b.id, type: 'text', points, prompt, answer }, music, accept.length ? { accept } : {}));
      }
    });
    return { blocks, errors, firstBadIndex };
  }

  function sheetStats(state) {
    const { blocks } = clean(state);
    if (!blocks.length) return { count: 0, points: 0, lessons: 0 };
    const qs = WS.expand({ v: 1, gv: WS.GV, blocks }, 'count');
    // small = questions with 3 or fewer choices: with right/wrong shown after a try, a second try is a free guess.
    return { count: qs.length, points: qs.reduce((s, q) => s + (Number(q.points) || 1), 0), lessons: blocks.filter(b => b.type === 'lesson').length,
      small: qs.filter(q => q.type === 'choice' && q.options && q.options.length <= 3).length };
  }

  function fieldHTML(f, i, opts) {
    const v = WS.fieldGet(f, opts);
    if (f.multi) return `<fieldset class="wb-f wb-multi"><legend>${esc(f.label)}</legend>${f.multi.map(c => `<label><input type="checkbox" data-i="${i}" data-g="${f.k}" data-v="${c[0]}" ${v.includes(c[0]) ? 'checked' : ''}> ${esc(c[1])}</label>`).join('')}</fieldset>`;
    if (!f.choices) return `<label class="wb-f"><input type="checkbox" data-i="${i}" data-g="${f.k}" ${v ? 'checked' : ''}> ${esc(f.label)}</label>`;
    return `<label class="wb-f">${esc(f.label)} <select data-i="${i}" data-g="${f.k}">${f.choices.map(c => `<option value="${c[0]}" ${String(c[0]) === String(v) ? 'selected' : ''}>${esc(c[1])}</option>`).join('')}</select></label>`;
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

  function cardHTML(b, i, last, saving, sp, open) {
    const drag = `<span class="wb-drag" draggable="true" title="Drag to reorder" aria-label="Drag to reorder">⋮⋮</span>`;
    const move = `<span class="wb-tools"><button type="button" class="wb-ic" data-a="dup" data-i="${i}" aria-label="Duplicate" title="Duplicate">⧉</button><button type="button" class="wb-ic" data-a="up" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button><button type="button" class="wb-ic" data-a="down" data-i="${i}" ${last ? 'disabled' : ''} aria-label="Move down">↓</button><button type="button" class="wb-ic danger" data-a="del" data-i="${i}" aria-label="Remove">✕</button></span>`;
    const pts = `<label class="wb-f">Points each <input type="number" min="1" max="10" value="${Number(b.points) || 1}" data-i="${i}" data-s="points"></label>`;
    if (b.type === 'gen') {
      const info = WS.GEN_INFO[b.gen];
      const genOpts = `<div class="wb-gen-opts">
        <label class="wb-f">Questions <input type="number" min="1" max="30" value="${Number(b.opts.count) || 6}" data-i="${i}" data-g="count"></label>
        ${WS.GEN_FIELDS[b.gen].map(f => fieldHTML(f, i, b.opts)).join('')}
        ${pts}
      </div>`;
      return `<section class="wb-card" data-i="${i}"><div class="wb-head">${drag}<b>${i + 1}. ${esc(info.label)}</b><span class="wb-sum" data-sum="${i}">${esc(genSummary(b))}</span>${move}</div>
        ${genOpts}
        <div class="wb-sample"><div class="wb-sample-head"><span class="wb-sample-title" data-stitle="${i}">Example set</span><button type="button" class="wb-link" data-a="resample" data-i="${i}">Make a new set</button></div><div class="wb-sample-body" data-sample="${i}"></div></div></section>`;
    }
    if (b.type === 'lesson') return lessonCardHTML(b, i, drag, move, open);
    const kind = `<label class="wb-f">Answer type <select data-i="${i}" data-s="type"><option value="choice" ${b.type === 'choice' ? 'selected' : ''}>Pick one</option><option value="text" ${b.type === 'text' ? 'selected' : ''}>Type it</option><option value="noteName" ${b.type === 'noteName' ? 'selected' : ''}>Name a note</option></select></label>`;
    const mk = (b.notation && b.notation.mark) || '';
    // New markings come from the symbol bank. A question made from a Musical terms set still has its marking
    // drawn on the staff, so say which and let the teacher take it off.
    const sym = mk && WS.MARKS && WS.MARKS[mk] ? `<span class="wb-hint">Symbol: <b>${esc(WS.MARKS[mk][0])}</b></span> <button type="button" class="wb-link danger" data-a="del-mark" data-i="${i}">Remove</button>` : '';
    let body;
    if (b.type === 'choice') {
      body = '<div class="wb-opts">' + b.options.map((t, j) => `<div class="wb-opt"><input type="radio" name="ans${i}" data-i="${i}" data-s="answer" data-j="${j}" ${b.answer === j ? 'checked' : ''} aria-label="This one is right"><input type="text" value="${esc(t)}" placeholder="Choice ${j + 1}" data-i="${i}" data-s="option" data-j="${j}">${b.options.length > 2 ? `<button type="button" class="wb-ic" data-a="del-opt" data-i="${i}" data-j="${j}" aria-label="Remove choice">✕</button>` : ''}</div>`).join('') +
        '<div class="wb-add-row">' + (b.options.length < 6 ? `<button type="button" class="ws-btn wb-plus" data-a="add-opt" data-i="${i}">+ Add a choice</button>` : '') +
        (WS.suggest ? `<button type="button" class="ws-btn wb-plus" data-a="suggest" data-i="${i}" title="Fill the other choices with wrong answers like the right one">Fill in wrong answers</button>` : '') +
        '</div><div class="wb-hint">Type the right answer and tick its circle. <b>Fill in wrong answers</b> fills the rest; press again for new ones.</div></div>';
    } else if (b.type === 'noteName') {
      body = `<div class="wb-fields"><label class="wb-f wide">Right note <input type="text" value="${esc(b.answer || '')}" placeholder="F#, Bb, C" data-i="${i}" data-s="answer"></label></div><div class="wb-hint">Students tap a letter and ♯ or ♭. Type the answer like F# or Bb.</div>`;
    } else {
      body = `<div class="wb-fields"><label class="wb-f wide">Right answer <input type="text" value="${esc(b.answer || '')}" data-i="${i}" data-s="answer"></label>
        <label class="wb-f wide">Also accept <small>(separate with commas)</small> <input type="text" value="${esc(b.accept || '')}" data-i="${i}" data-s="accept"></label></div><div class="wb-hint">Capital letters and extra spaces don't matter.</div>`;
    }
    const keep = !WS.saved ? '' : saving ? WS.saved.formHTML(i) : `<button type="button" class="wb-link" data-a="sv-open" data-i="${i}" title="Keep a copy to reuse on other worksheets">Save to a folder…</button>`;
    const head = `<div class="wb-head">${drag}<b>${i + 1}. Your own question</b>${saving ? '' : keep}${move}</div>${saving ? keep : ''}`;
    if (b.done && !open) return `<section class="wb-card" data-i="${i}">${head}${ownViewHTML(b, i)}</section>`;
    return `<section class="wb-card" data-i="${i}">${head}
      <label class="wb-f wide">Question <textarea rows="2" data-i="${i}" data-s="prompt" placeholder="What does allegro mean?">${esc(b.prompt || '')}</textarea></label>
      ${b.notation ? `<div class="wb-music"><div class="wb-sample-head"><span>Music</span><span><button type="button" class="wb-link" data-a="copy-img" data-i="${i}">Copy as image</button> <button type="button" class="wb-link danger" data-a="del-music" data-i="${i}">Remove music</button></span></div>${sym ? `<div class="wb-music-opts">${sym}</div>` : ''}<div class="wb-se" data-se="${i}"></div></div>`
        : `<div class="wb-add-row"><button type="button" class="ws-btn wb-plus" data-a="add-music" data-i="${i}">+ Add music</button><span class="wb-hint">Click notes onto a staff.</span></div>`}
      ${symbolsHTML(b, i, sp)}
      <details class="wb-fold" open><summary>Answer key · Points</summary><div class="wb-fields">${kind}${pts}</div>${body}</details>
      <div class="wb-foot wb-own-foot"><span></span><button type="button" class="ws-btn primary" data-a="own-done" data-i="${i}">Done</button></div></section>`;
  }

  // A lesson: words that explain the idea before the questions (students see it above the next question).
  // Folded up it reads as students will see it; its staff examples can be edited or removed.
  function lessonCardHTML(b, i, drag, move, open) {
    const head = `<div class="wb-head">${drag}<b>${i + 1}. Lesson</b>${move}</div>`;
    const lead = [{ title: b.title, text: b.text, examples: b.examples || [] }];
    // A chart can be taken out without opening the lesson for editing.
    const charts = (b.examples || []).map((x, j) => x.diagram ? `<button type="button" class="wb-link danger" data-a="del-ex" data-i="${i}" data-j="${j}">Remove chart: ${esc((WS.DIAGRAMS && WS.DIAGRAMS[x.diagram] && WS.DIAGRAMS[x.diagram].title) || 'diagram')}</button>` : '').join(' ');
    if (b.done && !open) return `<section class="wb-card" data-i="${i}">${head}${WS.lessonHTML(lead, 'c' + i)}${charts ? `<div class="wb-sumrow">${charts}</div>` : ''}
      <div class="wb-sumrow"><span class="wb-sum">Shown above the next question · not graded</span><button type="button" class="ws-btn" data-a="own-edit" data-i="${i}">Edit lesson text</button></div></section>`;
    const list = b.examples || [];
    const exs = list.map((x, j) => `<div class="wb-music wb-lx"><div class="wb-sample-head"><span>${x.diagram ? 'Diagram' : 'Example'} ${j + 1}</span><button type="button" class="wb-link danger" data-a="del-ex" data-i="${i}" data-j="${j}">Remove</button></div>
      ${x.diagram ? (WS.diagramHTML ? WS.diagramHTML(x.diagram, '') : '') : `<div class="wb-se" data-ex-se="${i}:${j}"></div>`}
      <label class="wb-f wide">Caption <input type="text" value="${esc(x.caption || '')}" maxlength="160" data-i="${i}" data-ex-cap="${j}" placeholder="Short caption under the ${x.diagram ? 'chart' : 'staff'}"></label></div>`).join('');
    const dgs = WS.DIAGRAMS ? Object.entries(WS.DIAGRAMS).map(([k, d]) => `<option value="${esc(k)}">${esc(d.title)}</option>`).join('') : '';
    const addEx = list.length < 3 ? `<div class="wb-add-row"><button type="button" class="ws-btn wb-plus" data-a="add-ex" data-i="${i}">+ Add staff example</button>
      ${dgs ? `<select data-i="${i}" data-add-dg aria-label="Add a diagram"><option value="">+ Add a diagram…</option>${dgs}</select>` : ''}<span class="wb-hint">Show a musical example or a ready-made diagram inside this lesson (optional).</span></div>` : '';
    return `<section class="wb-card" data-i="${i}">${head}
      <label class="wb-f wide">Heading <input type="text" value="${esc(b.title || '')}" maxlength="100" data-i="${i}" data-s="title" placeholder="The treble clef"></label>
      <label class="wb-f wide">Lesson text <textarea rows="7" maxlength="1500" data-i="${i}" data-s="text" placeholder="Explain the idea in a few short sentences.">${esc(b.text || '')}</textarea></label>
      <div class="wb-hint">Leave a blank line between paragraphs. Start a line with "- " to make a list.</div>${exs}${addEx}
      <div class="wb-foot wb-own-foot"><span></span><button type="button" class="ws-btn primary" data-a="own-done" data-i="${i}">Done</button></div></section>`;
  }

  // A finished own question, folded up: it reads as it will on the worksheet (right answer marked), with Edit
  // to open it again. Anything still missing is said in plain words.
  function ownViewHTML(b, i) {
    const problem = (clean({ blocks: [b] }).errors[0] || '').replace(/^Part 1:?\s*/, '');
    const music = b.notation && ((b.notation.notes || []).length || b.notation.keySig || b.notation.time || b.notation.mark || (b.notation.clef && b.notation.clef !== 'treble'));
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
    const L = WS.library;
    let state = fresh(), draftId = '';
    let sel = 0;        // the question or part open in the main editor
    let viewMode = 'edit'; // 'edit' or 'preview' (main studio workspace)
    let addOpen = false; // the wide Add part catalog modal
    let addedN = 0;      // parts added since that window was opened
    let addedMap = {};   // per-item add counts while Add window is open (e.g. {'st:counting-44': 1, 'q:keys': 2})
    let lastHere = null, hereTick = 0;   // the parts-list row last marked as "you are here", and a scroll redraw waiting its turn
    let saveTimer = 0, savePending = false;   // auto-save (debounced)
    let onlineTimer = 0;                      // redraw of the Online preview after the title or instructions change
    let panel = false;  // true while "My worksheets" slide-over drawer is open
    let addTab = 'q';   // which tab of the Add catalog is showing: 'q' (questions) or 'st' (starter worksheets)
    // Saving: changes stay "unsaved" until the teacher presses Save (or ⌘S / Ctrl+S). Only saved worksheets go
    // in My worksheets, so ones started and dropped don't pile up there. Until then the unsaved copy is kept on
    // this device (UNSAVED_KEY), so closing the window by accident loses nothing: it opens again next time.
    let savedSig = '';   // the worksheet as last saved (JSON), to tell whether anything has changed since
    const sigOf = s => JSON.stringify(s);
    const useDraft = (id, s, saved = true) => {
      draftId = id; state = Object.assign(fresh(), s); L.setCurrent(id);
      carryOldLessonEdits();
      const was = L.getDraft(id);
      savedSig = saved ? sigOf(state) : was ? sigOf(Object.assign(fresh(), was)) : sigOf(fresh());
    };
    // A lesson's words or pictures changed (on the paper, or a picture removed in Edit). They belong to the lesson
    // part, so the change shows on paper, in Edit and online alike. Returns the lessons as they were, for Undo.
    function lessonChange(changes) {
      const was = [];
      changes.forEach(ch => {
        const b = state.blocks.find(x => x.id === ch.id && x.type === 'lesson'); if (!b) return;
        if (!was.some(w => w.id === b.id)) was.push(JSON.parse(JSON.stringify(b)));
        if (typeof ch.text === 'string') b.text = ch.text.slice(0, 1500);
        if (ch.drop) b.examples = (b.examples || []).filter((_, j) => !ch.drop.includes(j));
      });
      return was;
    }
    // Older drafts kept those changes in the print layout only (paper, not online): move them into the lessons.
    function carryOldLessonEdits() {
      if (!state.print || !state.print.lx || !WS.print) return;
      const c = clean(state);
      lessonChange(WS.print.oldLessonEdits({ v: 1, gv: WS.GV, blocks: c.blocks }, state.print));
      state.print = Object.assign({}, state.print); delete state.print.lx;
    }
    const isDirty = () => sigOf(state) !== savedSig && !(isEmpty(state) && !L.getDraft(draftId));
    // Kept per signed-in teacher, so a shared computer never opens someone else's unsaved worksheet.
    const unsavedKey = () => UNSAVED_KEY + (L.owner && L.owner() ? ':' + L.owner() : '');
    const readUnsaved = () => { try { return JSON.parse(localStorage.getItem(unsavedKey()) || 'null'); } catch (e) { return null; } };
    const stash = () => { try { if (isDirty()) localStorage.setItem(unsavedKey(), JSON.stringify({ id: draftId, state })); else localStorage.removeItem(unsavedKey()); } catch (e) { /* no room or no storage: Save still works */ } };
    // Open where the teacher left off: unsaved changes from last time, else the worksheet they last had open,
    // else a new one. A worksheet the teacher just chose to open (it is now the "current" one) wins over
    // unsaved changes belonging to a different worksheet.
    let leftover = o.startWith ? null : readUnsaved();
    if (leftover && L.current() && leftover.id !== L.current() && L.getDraft(L.current())) leftover = null;
    if (o.startWith) useDraft(L.newId('d'), fromSheet(o.startWith.sheet, o.startWith.title, o.startWith.settings), false);
    else if (leftover && leftover.id && leftover.state) useDraft(leftover.id, leftover.state, false);
    else {
      const id = L.current(), s = id && L.getDraft(id);
      if (s) useDraft(id, s);
      else if (o.startIfNew) useDraft(L.newId('d'), fromSheet(o.startIfNew.sheet, o.startIfNew.title, o.startIfNew.settings));
      else useDraft(L.newId('d'), fresh());
    }
    if (!state.blocks.length) addOpen = true;
    const seeds = {};   // sample number for each card, so "Show another" can change it
    const samples = {}; // the example questions each card shows, for "Copy as image"
    let savingId = null; // id of the own question showing its "Save to" row
    let symOpen = null;  // the symbol search that's open: { id, q, to }, or null
    let palQuery = '';
    let lastDeleted = null;
    let lastContent = null;   // the lessons as they were before the last change to their words or pictures (Undo)
    let pvSeed = 0, pvShowKey = false, pvCtrl = null, assigning = false;
    const carets = {};   // where the cursor last was in a question's words or choices ("b3:prompt", "b3:opt1")
    // A fresh worksheet numbers its parts from b1 again, so nothing open or remembered may carry over.
    const forget = () => { symOpen = null; lastContent = null; Object.keys(carets).forEach(k => delete carets[k]); };
    const openGroups = new Set(); // which groups of the Add menu are open, so a redraw keeps them that way
    host.classList.add('wb');
    // <details> toggles don't bubble, so listen on the way down.
    host.addEventListener('toggle', e => { const g = e.target.dataset && e.target.dataset.grp; if (g) openGroups[e.target.open ? 'add' : 'delete'](g); }, true);

    // Every change: kept on this device as unsaved, and the Save button shows there's something to save.
    const edited = () => { stash(); paintSave(); paintPreview(); scheduleSave(); };
    const paintStatus = () => {
      const el = host.querySelector('.wb-status'); if (!el) return;
      const saved = !isDirty() && !!L.getDraft(draftId);
      el.textContent = savePending ? 'Saving…' : saved ? '✓ Saved' : isDirty() && !state.title.trim() ? 'Name it to save' : '';
      el.classList.toggle('ok', saved && !savePending);
    };
    function scheduleSave() {
      clearTimeout(saveTimer);
      if (!isDirty() || !state.title.trim()) { savePending = false; paintStatus(); return; }
      savePending = true; paintStatus();
      saveTimer = setTimeout(() => {
        savePending = false;
        if (host.isConnected && state.title.trim() && isDirty()) commit(true);
        paintStatus();
      }, 900);
    }
    const SAVE_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8"/><path d="M7 3v5h8"/></svg>';
    const saveBtnHTML = () => {
      if (!isDirty()) return '';
      const tip = 'Save changes to My worksheets (⌘S / Ctrl+S)';
      return `<button type="button" class="ws-btn wb-save dirty" data-a="save" title="${tip}" aria-label="${tip}">${SAVE_ICON}<span>Save</span><i class="wb-save-dot" aria-hidden="true"></i></button>`;
    };
    const paintSave = () => { const w = host.querySelector('.wb-save-wrap'); if (w) w.innerHTML = saveBtnHTML(); paintStatus(); };
    // Save: into My worksheets (this device, and the teacher's account when signed in). Returns true if it saved.
    const commit = (quiet) => {
      if (!isDirty()) return true;
      if (!state.title.trim()) { if (quiet) return false; msg('Give your worksheet a name, then Save.', true); host.querySelector('.wb-title')?.focus(); return false; }
      if (!L.getDraft(draftId) && !roomForAnother()) return false;
      if (L.putDraft(draftId, state) === false) { msg('Could not save: this device is out of space. Delete a worksheet under My worksheets and try again.', true); return false; }
      clearTimeout(saveTimer); savePending = false;   // an explicit save (or ⌘S) makes the pending auto-save pointless
      savedSig = sigOf(state); stash(); paintSave();
      const drw = host.querySelector('.wb-drafts-drawer'); if (panel && drw) drw.innerHTML = draftsHTML();
      if (!quiet) msg(`Saved "${state.title.trim()}" to My worksheets.`);
      return true;
    };
    // Before the worksheet is closed or swapped for another: if it has unsaved changes, ask to save them.
    // Resolves true when it's fine to go on (saved, or the teacher chose not to), false to stay.
    const confirmLeave = () => new Promise(done => {
      if (!host.isConnected || !isDirty()) { done(true); return; }   // gone already (the popup moved on): nothing to ask
      host.querySelector('.wb-ask')?.remove();
      const ask = document.createElement('div');
      ask.className = 'wb-overlay wb-ask';
      const name = state.title.trim();
      ask.innerHTML = `<div class="wb-modal wb-ask-box" role="alertdialog" aria-labelledby="wb-ask-h"><h3 id="wb-ask-h">Save changes${name ? ` to "${esc(name)}"` : ' to this worksheet'}?</h3>
        <p class="wb-hint">If you don't save, your changes since the last save are lost.</p>
        <div class="wb-ask-btns"><button type="button" class="ws-btn" data-ask="cancel">Cancel</button><button type="button" class="ws-btn" data-ask="drop">Don't save</button><button type="button" class="ws-btn primary" data-ask="save">Save</button></div></div>`;
      const end = ok => { ask.remove(); done(ok); };
      ask.onclick = e => {
        const b = e.target.closest('[data-ask]');
        if (!b) { if (e.target === ask) end(false); return; }
        if (b.dataset.ask === 'cancel') end(false);
        else if (b.dataset.ask === 'drop') { clearTimeout(saveTimer); savePending = false; savedSig = sigOf(state); try { localStorage.removeItem(unsavedKey()); } catch (err) { /* nothing to clear */ } end(true); }
        else { ask.remove(); done(commit()); }
      };
      ask.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); end(false); } });
      host.appendChild(ask);
      ask.querySelector('[data-ask="save"]').focus();
    });
    // Closing the page or app with unsaved changes: the browser asks too (the unsaved copy is kept either way).
    const onUnload = e => { if (!host.isConnected) { window.removeEventListener('beforeunload', onUnload); return; } if (isDirty()) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', onUnload);
    const msg =(text, bad, html) => { const m = host.querySelector('.wb-msg'); if (!m) return; if (html) m.innerHTML = text; else m.textContent = text || ''; m.classList.toggle('bad', !!bad); };
    const libSig = () => JSON.stringify([L.drafts(), L.folders().map(f => [f.id, f.updated, f.qs.length])]);
    let lastLibSig = libSig();
    const syncWords = () => {
      const s = L.state();
      if (!s.synced) return 'Save keeps your worksheet on this device, under My worksheets.';
      return { synced: 'Save keeps your worksheet in your account, so it shows on your other devices.', pending: 'Saving to your account…', syncing: 'Saving to your account…',
        offline: 'Saved worksheets are on this device. They go to your account next time you are online.',
        error: 'Saved worksheets are on this device. Could not save to your account' + (s.problem ? ': ' + s.problem : '.') }[s.status] || 'Save keeps your worksheet on this device, under My worksheets.';
    };
    // Switching worksheets: nothing open or remembered about the old one may carry over.
    // saved = false: what's opened is new work, not yet saved (a starter on a blank worksheet).
    const switchTo = (id, s, saved = true) => { clearTimeout(saveTimer); savePending = false; sel = 0; viewMode = 'edit'; addOpen = !(s && s.blocks && s.blocks.length); addedN = 0; addedMap = {}; useDraft(id, s, saved); stash(); forget(); savingId = null; panel = false; lastDeleted = null; pvSeed = 0; Object.keys(seeds).forEach(k => delete seeds[k]); };
    const paintHint = () => {
      const el = host.querySelector('[data-anshint]'); if (!el) return;
      const h = answersHint(state, sheetStats(state).small);
      el.innerHTML = `<div class="wb-hint">${esc(h.words)}</div>` + h.warn.map(w => `<div class="wb-warn">${esc(w)}</div>`).join('');
    };

    // "My worksheets": the teacher's drafts, newest first, shown in a slide-over drawer.
    function draftsHTML() {
      const fmt = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      const rows = L.drafts().map(d => `<div class="wb-draft${d.id === draftId ? ' on' : ''}"><button type="button" class="wb-draft-open" data-a="open-draft" data-d="${esc(d.id)}"><b>${esc(d.title || 'Untitled worksheet')}</b><span>${d.parts} part${d.parts === 1 ? '' : 's'} · ${d.id === draftId ? 'open now' : 'edited ' + esc(fmt(d.updated))}</span></button><button type="button" class="wb-ic danger" data-a="del-draft" data-d="${esc(d.id)}" aria-label="Delete this draft" title="Delete this draft">✕</button></div>`).join('');
      return `<div class="wb-drafts"><div class="wb-drafts-head"><h3>My worksheets</h3><button type="button" class="ws-btn" data-a="panel-close">Close</button></div>
        <button type="button" class="ws-btn primary" data-a="new-draft">+ New worksheet</button>
        ${rows || '<div class="wb-hint">No drafts yet.</div>'}</div>`;
    }
    // Filtered catalog body (reused on full render and live search).
    const fold = s => (WS.fold ? WS.fold(s) : String(s || '').toLowerCase());
    function addListHTML() {
      const qStr = fold(palQuery).trim();
      const addedBadge = key => {
        const n = addedMap[key] || 0;
        return n ? `<em class="wb-added-pill">✓ Added${n > 1 ? ` ×${n}` : ''}</em>` : '';
      };
      if (addTab === 'st' && WS.starters) {
        const list = WS.starters.listHTML(openGroups, palQuery, addedMap);
        return (qStr ? '' : `<div class="wb-hint">Ready-made worksheets, each with a short lesson. Click one to start; click more to add them below.</div>`) +
          (list || '<div class="wb-hint">No starter worksheets match.</div>');
      }
      const ownMatch = !qStr || 'your own question pick type name note'.includes(qStr);
      const lessonMatch = !qStr || 'short lesson explain idea'.includes(qStr);
      const ownCards = (ownMatch ? `<button type="button" class="wb-add wb-own${addedMap.own ? ' is-added' : ''}" data-a="add-own"><b>+ Your own question ${addedBadge('own')}</b><span>Pick one, or type the answer.</span></button>` : '') +
        (lessonMatch ? `<button type="button" class="wb-add wb-own${addedMap.lesson ? ' is-added' : ''}" data-a="add-lesson"><b>+ A short lesson ${addedBadge('lesson')}</b><span>Explain the idea before the questions.</span></button>` : '');
      const own = ownCards ? `<div class="wb-cat-grid">${ownCards}</div>` : '';
      const kept = WS.saved ? WS.saved.paletteHTML(openGroups, palQuery) : '';
      const groups = {};
      Object.keys(WS.GEN_INFO).forEach(k => {
        const g = WS.GEN_INFO[k];
        if (!qStr || fold(g.label + ' ' + g.blurb + ' ' + g.group).includes(qStr)) (groups[g.group] ||= []).push(k);
      });
      const set = Object.keys(groups).map(g => `<details class="wb-group" data-grp="${esc(g)}"${openGroups.has(g) || qStr ? ' open' : ''}><summary>${esc(g)} <span>${groups[g].length}</span></summary>
        <div class="wb-cat-grid">${groups[g].map(k => `<button type="button" class="wb-add${addedMap['q:' + k] ? ' is-added' : ''}" data-a="add" data-gen="${k}"><b>+ ${esc(WS.GEN_INFO[k].label)} ${addedBadge('q:' + k)}</b><span>${esc(WS.GEN_INFO[k].blurb)}</span></button>`).join('')}</div></details>`).join('');
      if (qStr && !own && !kept && !set) return '<div class="wb-hint">No sets or saved questions match.</div>';
      return `${own || kept ? `<h3>Create or reuse</h3>${own}${kept}` : ''}${set ? `<h3>Question sets</h3>${set}` : ''}`;
    }
    // The Add menu: two tabs, sidebar search, and the filtered list.
    function addHTML() {
      const tab = (k, label) => `<button type="button" role="tab" class="wb-tab${addTab === k ? ' on' : ''}" aria-selected="${addTab === k}" data-a="add-tab" data-t="${k}">${label}</button>`;
      const tabs = WS.starters ? `<div class="wb-tabs" role="tablist">${tab('q', 'Questions')}${tab('st', 'Starter worksheets')}</div>` : '';
      return `${tabs}<input type="search" class="wb-pal-search" data-pal-q value="${esc(palQuery)}" placeholder="Search sets, starters, saved…" aria-label="Search sidebar"><div class="wb-pal-list">${addListHTML()}</div>`;
    }
    const roomForAnother = () => {
      if (L.drafts().filter(d => d.id !== draftId).length < L.MAX_LIVE - 1) return true;
      msg(`You can keep up to ${L.MAX_LIVE} drafts. Delete one under My worksheets first.`, true);
      return false;
    };
    const summary = () => {
      const st = sheetStats(state);
      const el = host.querySelector('.wb-count');
      if (!el) return;
      el.textContent = st.count > MAX_QUESTIONS ? `${st.count} questions: too many (up to ${MAX_QUESTIONS})`
        : st.count ? `${st.count} question${st.count === 1 ? '' : 's'} · ${st.points} pt${st.points === 1 ? '' : 's'}`
        : st.lessons ? `${st.lessons} lesson${st.lessons === 1 ? '' : 's'}`
        : state.blocks.length ? `${state.blocks.length} unfinished part${state.blocks.length === 1 ? '' : 's'}` : 'Empty';
    };

    // Every question the set makes, with the right answer marked, so the teacher can check the whole set.
    function drawSample(i) {
      const b = state.blocks[i], box = host.querySelector(`[data-sample="${i}"]`);
      if (!b || b.type !== 'gen' || !box) return;
      const one = { id: 's', type: 'gen', gen: b.gen, opts: Object.assign({}, b.opts) };
      const qs = WS.expand({ v: 1, gv: WS.GV, blocks: [one] }, 'sample' + (seeds[b.id] || 0));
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

    const assignFieldsHTML = due => `
      <label class="wb-f wide">Instructions for students <small>(optional)</small><textarea rows="2" data-s="instructions" maxlength="1000">${esc(state.instructions)}</textarea></label>
      <div class="wb-fields">
        <label class="wb-f">Tries <select data-s="maxAttempts">${TRIES.map(t => `<option value="${t[0]}" ${String(state.maxAttempts) === String(t[0]) ? 'selected' : ''}>${t[1]}</option>`).join('')}</select></label>
        <label class="wb-f">Due <input type="datetime-local" value="${esc(due)}" data-s="dueAt"></label>
      </div>
      <div class="wb-radios"><label><input type="radio" name="per" data-s="perStudent" value="1" ${state.perStudent ? 'checked' : ''}> Each student gets their own questions</label>
        <label><input type="radio" name="per" data-s="perStudent" value="0" ${state.perStudent ? '' : 'checked'}> Everyone gets the same questions</label></div>
      <div class="wb-fields">
        <label class="wb-f">Show answers <select data-s="showAnswers">${SHOW.map(t => `<option value="${t[0]}" ${state.showAnswers === t[0] ? 'selected' : ''}>${esc(t[1])}</option>`).join('')}</select></label>
        <label class="wb-f">After the due date <select data-s="latePolicy">${LATE.map(t => `<option value="${t[0]}" ${state.latePolicy === t[0] ? 'selected' : ''}>${esc(t[1])}</option>`).join('')}</select></label>
        <label class="wb-f">Score kept <select data-s="gradePolicy">${KEPT.map(t => `<option value="${t[0]}" ${state.gradePolicy === t[0] ? 'selected' : ''}>${esc(t[1])}</option>`).join('')}</select></label>
      </div>
      <div class="wb-anshint" data-anshint></div>`;

    function outlineRowTitle(b, i) {
      if (b.type === 'gen') return WS.GEN_INFO[b.gen]?.label || 'Question set';
      if (b.type === 'lesson') return (b.title || '').trim() || 'Lesson';
      return (b.prompt || '').trim() || 'Your own question';
    }
    function outlineRowMeta(b) {
      if (b.type === 'gen') { const n = Number(b.opts.count) || 6; return `${n} q${n === 1 ? '' : 's'}`; }
      if (b.type === 'lesson') return 'Lesson';
      const p = Number(b.points) || 1;
      return `${p} pt${p === 1 ? '' : 's'}`;
    }
    function outlineHTML() {
      const n = state.blocks.length;
      const rows = state.blocks.map((b, i) => `<div class="wb-out-row${i === sel && viewMode === 'edit' ? ' on' : ''}" data-i="${i}">
        <span class="wb-drag" draggable="true" title="Drag to reorder" aria-label="Drag to reorder">⋮⋮</span>
        <button type="button" class="wb-out-btn" data-a="sel" data-i="${i}">
          <span class="wb-out-num">${i + 1}.</span>
          <span class="wb-out-title">${esc(outlineRowTitle(b, i))}</span>
          <span class="wb-out-meta">${esc(outlineRowMeta(b))}</span>
        </button>
      </div>`).join('');
      const addBtns = `<div class="wb-out-actions">
        <button type="button" class="ws-btn wb-plus wb-add-btn" data-a="toggle-add" data-tab="q">+ Add part</button>
        <button type="button" class="wb-link" data-a="toggle-add" data-tab="st">or start from a ready-made sheet</button>
      </div>`;
      return `<div class="wb-outline">
        <div class="wb-out-head"><h3>Parts · ${n}</h3></div>
        ${n ? `<div class="wb-out-list">${rows}</div>` : '<div class="wb-hint">No parts yet. Pick one from the catalog to begin.</div>'}
        ${(n || viewMode !== 'edit') ? addBtns : ''}
      </div>`;
    }

    // Main-canvas Print preview: live printed page updating as you edit, including lesson staff examples.
    function paintPreview() {
      const box = host.querySelector('.wb-pv-live');
      if (!box) return;
      const c = clean(state);
      if (!c.blocks.length) {
        box.innerHTML = `<div class="wb-pv-empty">Your printed worksheet will appear here once you add a question or lesson.</div>`;
        return;
      }
      const title = state.title.trim() || 'Untitled worksheet';
      // The real print pages with every print option (columns, sizes, drag to move, add text), so what shows here is
      // what comes out of the printer. A layout change is saved but not redrawn: the pages already show it.
      const saved = () => { stash(); paintSave(); scheduleSave(); };
      WS.print.paper(box, Object.assign(paperHooks(), { title, instructions: state.instructions.trim(), sheet: { v: 1, gv: WS.GV, blocks: c.blocks }, layout: state.print, onLayout: L => { state.print = L; saved(); } }));
    }

    // Main-canvas Online preview: interactive student view right inside the workspace.
    function paintOnline() {
      const box = host.querySelector('.wb-online-live');
      if (!box) return;
      const r = ready();
      const picsEl = host.querySelector('[data-online-pics]'), keyEl = host.querySelector('[data-online-key]'), rerollEl = host.querySelector('[data-a="online-reroll"]');
      if (r.error) {
        if (picsEl) picsEl.parentElement.hidden = true;
        if (keyEl) keyEl.parentElement.hidden = true;
        if (rerollEl) rerollEl.hidden = true;
        const canPaper = !ready({ paper: true }).error;
        box.innerHTML = `<div class="wb-online-err"><b>Online preview isn't ready yet</b><p class="wb-hint">${esc(r.error)}</p>
          <div class="wb-online-err-btns"><button type="button" class="ws-btn primary" data-a="online-fix">Fix in editor</button>${canPaper ? '<button type="button" class="ws-btn" data-a="mode-preview">Switch to Print preview</button>' : ''}</div></div>`;
        return;
      }
      const picSets = state.blocks.filter(b => b.type === 'gen' && (WS.GEN_FIELDS[b.gen] || []).some(f => f.k === 'pics'));
      if (picsEl) {
        picsEl.parentElement.hidden = !picSets.length;
        picsEl.checked = picSets.some(b => b.opts.pics);
        picsEl.onchange = () => { picSets.forEach(b => { b.opts.pics = picsEl.checked; }); edited(); paintOnline(); };
      }
      const hasGen = r.sheet.blocks.some(b => b.type === 'gen');
      const onlineBlocks = WS.expand(r.sheet, 'preview-' + pvSeed);
      const tail = WS.trailingLessons ? WS.trailingLessons(r.sheet) : [];
      if (rerollEl) rerollEl.hidden = !hasGen;
      let ctrl = null;
      if (keyEl) {
        keyEl.parentElement.hidden = !onlineBlocks.length;
        keyEl.checked = pvShowKey;
        keyEl.onchange = () => { pvShowKey = keyEl.checked; ctrl?.setShowKey(pvShowKey); };
      }
      box.className = 'wb-online-live';
      ctrl = WS.mount(box, {
        title: state.title.trim(),
        instructions: state.instructions.trim(),
        blocks: onlineBlocks,
        trailingLessons: tail,
        practice: true,
        showKey: pvShowKey,
      });
    }

    let lastPal = '', lastState = null, lastView = '';   // keep scroll when staying in the same view/worksheet
    function render() {
      const due = state.dueAt || '';
      if (sel >= state.blocks.length) sel = Math.max(0, state.blocks.length - 1);
      // Keep scroll positions when staying on the same view & worksheet.
      const palMode = 'out';
      const keep = {
        pal: palMode === lastPal ? host.querySelector('.wb-pal')?.scrollTop : 0,
        main: state === lastState && viewMode === lastView ? host.querySelector('.wb-main')?.scrollTop : 0,
        addBody: addOpen ? (host.querySelector('.wb-add-modal-body')?.scrollTop || 0) : 0,
      };
      lastPal = palMode; lastState = state; lastView = viewMode;
      const cur = state.blocks[sel];
      const mainBody = viewMode === 'preview'
        ? `<div class="wb-pv-stage">
            <div class="wb-pv-head"><div><h3>Printed page</h3><span class="wb-hint">Live preview, exactly as it prints.</span></div>
              <div class="wb-pv-head-btns"><button type="button" class="ws-btn" data-a="mode-edit">Back to editing</button><button type="button" class="ws-btn primary" data-a="print">Full print view</button></div></div>
            <div class="wb-pv-live"></div>
          </div>`
        : viewMode === 'online'
          ? `<div class="wb-pv-stage wb-online-stage">
              <div class="wb-pv-head"><div><h3>Student online view</h3><span class="wb-hint">Interactive preview — answer and check questions just like a student.</span></div>
                <div class="wb-pv-head-btns">
                  <label class="wb-pv-pics" hidden><input type="checkbox" data-online-pics> Symbol pictures</label>
                  <label class="wb-pv-key" hidden><input type="checkbox" data-online-key> Show answers</label>
                  <button type="button" class="ws-btn" data-a="online-reroll" hidden>New random set</button>
                  <button type="button" class="ws-btn" data-a="mode-edit">Back to editing</button>
                </div></div>
              <div class="wb-online-live"></div>
            </div>`
        : cur
          ? `${cardHTML(cur, sel, sel === state.blocks.length - 1, cur.id === savingId, symOpen && symOpen.id === cur.id ? symOpen : null, false)}
            <div class="wb-foot wb-main-foot"><button type="button" class="wb-link danger" data-a="reset">Start over</button><span class="wb-hint wb-sync">${esc(syncWords())}</span></div>`
          : `<div class="wb-empty">
              <h3>Start building your worksheet</h3>
              <p class="wb-hint" style="margin:6px 0 14px">Click <b>+ Add part</b> on the left, add a question set, or start from a ready-made sheet.</p>
              <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
                <button type="button" class="ws-btn primary" data-a="toggle-add" data-tab="q">+ Add part</button>
                <button type="button" class="ws-btn" data-a="toggle-add" data-tab="st">Starter worksheets</button>
              </div>
            </div>
            <div class="wb-foot wb-main-foot"><span class="wb-hint wb-sync">${esc(syncWords())}</span></div>`;
      host.innerHTML = `
        <div class="wb-bar"><button type="button" class="ws-btn${panel ? ' on' : ''}" data-a="drafts" title="Your saved worksheets">My worksheets</button><input type="text" class="wb-title" data-s="title" placeholder="Worksheet name" value="${esc(state.title)}" maxlength="120">
          <span class="wb-status" aria-live="polite"></span>
          <span class="wb-save-wrap">${saveBtnHTML()}</span>
          <span class="wb-count"></span>
          <span class="se-grp wb-mode" role="group" aria-label="Workspace view"><button type="button" class="se-b${viewMode === 'edit' ? ' on' : ''}" data-a="mode-edit">Edit</button><button type="button" class="se-b${viewMode === 'online' ? ' on' : ''}" data-a="mode-online">Online preview</button><button type="button" class="se-b${viewMode === 'preview' ? ' on' : ''}" data-a="mode-preview">Print preview</button></span>
          <div class="wb-menu-wrap">
            <button type="button" class="ws-btn primary" data-a="menu-toggle" aria-expanded="false">Print or assign ▾</button>
            <div class="wb-menu" hidden>
              <button type="button" class="wb-menu-item" data-a="print">Full print view / PDF…</button>
              <button type="button" class="wb-menu-item" data-a="preview">Preview Online</button>
              ${o.onAssign ? `<button type="button" class="wb-menu-item" data-a="assign">Assign…</button>` : `<button type="button" class="wb-menu-item" data-a="assign">Assign settings…</button>`}
            </div>
          </div></div>
        <div class="wb-msg" role="status"></div>
        <div class="wb-cols">
          <aside class="wb-pal">${outlineHTML()}</aside>
          <main class="wb-main">${mainBody}</main>
        </div>
        <div class="wb-overlay wb-add-overlay"${addOpen ? '' : ' hidden'}><div class="wb-modal wb-add-modal"><div class="wb-modal-head"><b>Add to your worksheet</b>${addedN ? `<span class="wb-hint" role="status">${addedN} added. Pick more, or press Done.</span>` : ''}<button type="button" class="ws-btn${addedN ? ' primary' : ''}" data-a="close-add">${addedN ? 'Done' : 'Close'}</button></div><div class="wb-catalog wb-add-modal-body">${addOpen ? addHTML() : ''}</div></div></div>
        <div class="wb-overlay wb-drafts-overlay"${panel ? '' : ' hidden'}><div class="wb-drafts-drawer">${panel ? draftsHTML() : ''}</div></div>
        <div class="wb-overlay wb-pv-overlay" hidden><div class="wb-modal"><div class="wb-modal-head"><b>Preview and print</b>
          <span class="se-grp wb-pv-tabs"><button type="button" class="se-b" data-a="pv-online">Online</button><button type="button" class="se-b" data-a="pv-paper">Paper</button></span>
          <label class="wb-pv-pics" hidden><input type="checkbox" data-pv-pics> Symbol pictures</label>
          <label class="wb-pv-key" hidden><input type="checkbox" data-pv-key> Show answers</label>
          <button type="button" class="ws-btn" data-a="pv-reroll" hidden>New random set</button>
          <button type="button" class="ws-btn" data-a="close">Close</button></div><div class="wb-modal-note"></div><div class="wb-modal-body" data-pv-body></div></div></div>
        <div class="wb-overlay wb-assign-overlay" hidden><div class="wb-modal wb-assign-modal"><div class="wb-modal-head"><b>Assign settings</b>
          <button type="button" class="ws-btn" data-a="assign-close">Cancel</button></div>
          <div class="wb-modal-note" data-assign-sub></div>
          <div class="wb-assign-body">${assignFieldsHTML(due)}</div>
          <div class="wb-msg wb-assign-msg" role="status"></div>
          <div class="wb-assign-foot"><button type="button" class="ws-btn" data-a="assign-close">Cancel</button>
            <button type="button" class="ws-btn primary" data-a="assign-confirm">${o.onAssign ? 'Assign worksheet' : 'Save settings'}</button></div></div></div>`;
      if (viewMode === 'edit') {
        state.blocks.forEach((_, i) => drawSample(i));
        // Staff editors: an edit saves the draft without redrawing the builder (that would lose the picked note).
        host.querySelectorAll('[data-se]').forEach(el => { const b = state.blocks[Number(el.dataset.se)]; WS.staffEdit(el, b.notation, nt => { b.notation = nt; edited(); }); });
        host.querySelectorAll('[data-ex-se]').forEach(el => {
          const [bi, xi] = el.dataset.exSe.split(':').map(Number), b = state.blocks[bi], ex = b && b.examples && b.examples[xi];
          if (ex) WS.staffEdit(el, ex.notation, nt => { ex.notation = nt; edited(); });
        });
        host.querySelectorAll('[data-own]').forEach(el => WS.draw(el, state.blocks[Number(el.dataset.own)].notation, { width: Math.min(860, (el.clientWidth || 640) - 14) }));
        WS.drawLessons(host, key => { const b = state.blocks[Number(key.slice(1))]; return b && b.type === 'lesson' ? [{ examples: b.examples || [] }] : null; });
      }
      summary(); paintHint(); paintStatus(); paintPreview(); paintOnline();
      const pal = host.querySelector('.wb-pal'), main = host.querySelector('.wb-main'), addBodyEl = host.querySelector('.wb-add-modal-body');
      if (pal && keep.pal) pal.scrollTop = keep.pal;
      if (main && keep.main) main.scrollTop = keep.main;
      if (addBodyEl && keep.addBody) addBodyEl.scrollTop = keep.addBody;
      paintHere();
    }
    // Position indicator: the parts-list row for whatever is at the top of the worksheet as you scroll it. In the
    // editing view that is the card; in the print preview, the question (or the lesson box that opens it).
    function paintHere() {
      const main = host.querySelector('.wb-main'); if (!main) return;
      const line = main.getBoundingClientRect().top + 60, blockAt = id => state.blocks.findIndex(b => b.id === id);
      let at = null;
      if (viewMode === 'edit') main.querySelectorAll('.wb-card[data-i]').forEach(c => { if (c.getBoundingClientRect().top <= line) at = Number(c.dataset.i); });
      else if (viewMode === 'preview') {
        const lis = [...main.querySelectorAll('.wsp-page:not(.wsp-key) .wsp-qs > li')];
        for (let j = 0; j < lis.length && lis[j].getBoundingClientRect().top <= line; j++) {
          const own = lis[j].dataset.qid;
          if (own) { at = blockAt(own.split('.')[0]); continue; }
          if (!lis[j].classList.contains('wsp-lesson')) continue;
          const next = lis.slice(j + 1).find(x => x.dataset.qid), nb = next ? blockAt(next.dataset.qid.split('.')[0]) : -1;
          if (nb > 0 && state.blocks[nb - 1].type === 'lesson') at = nb - 1;   // a lesson sits just before the questions it opens
        }
      }
      let row = null;
      host.querySelectorAll('.wb-out-row').forEach(r => { const on = at !== null && Number(r.dataset.i) === at; r.classList.toggle('here', on); if (on) row = r; });
      if (row && row !== lastHere) row.scrollIntoView({ block: 'nearest' });
      lastHere = row;
    }
    host.addEventListener('scroll', e => { if (e.target.classList?.contains('wb-main') && !hereTick) hereTick = requestAnimationFrame(() => { hereTick = 0; paintHere(); }); }, true);

    const unwatch = L.watch(() => {
      if (!host.isConnected) { unwatch(); return; }
      const el = host.querySelector('.wb-sync'); if (el) el.textContent = syncWords();
      const nextSig = libSig();
      if (L.state().status === 'synced' && nextSig !== lastLibSig) {
        lastLibSig = nextSig;
        const drw = host.querySelector('.wb-drafts-drawer');
        if (panel && drw && !drw.contains(document.activeElement)) drw.innerHTML = draftsHTML();
        const cat = host.querySelector('.wb-catalog');
        if (cat && !cat.contains(document.activeElement)) { const list = cat.querySelector('.wb-pal-list'); if (list) list.innerHTML = addListHTML(); }
      }
    });

    // The worksheet is ready when every part is finished and (for online homework / preview) has a name.
    // Paper print / Full print view allows untitled drafts.
    function ready(opts = {}) {
      const c = clean(state);
      if (!opts.paper && !state.title.trim()) return { error: 'Give your worksheet a name first.', badTitle: true };
      if (c.errors.length) return { error: c.errors[0], badIndex: c.firstBadIndex };
      if (!c.blocks.length) return { error: 'Add a question or lesson first.' };
      const sheet = { v: 1, gv: WS.GV, blocks: c.blocks }, bad = WS.validate(sheet);
      if (bad.length) return { error: bad[0] };
      if (!opts.paper && !c.blocks.some(b => b.type === 'lesson') && !WS.expand(sheet, 'check').length) return { error: 'These settings make no questions. Try different options.' };
      if (!opts.paper) { const n = sheetStats(state).count; if (n > MAX_QUESTIONS) return { error: `A worksheet can have up to ${MAX_QUESTIONS} questions in all, and this one has ${n}. Lower the number in a question set, or remove a part.` }; }
      return { sheet, c };
    }
    function revealError(r) {
      const needRender = viewMode !== 'edit';
      viewMode = 'edit';
      if (r.badTitle) {
        if (needRender) render();
        msg(r.error, true);
        host.closest('.hwt-ws-modal')?.scrollTo({ top: 0, behavior: 'smooth' });
        const el = host.querySelector('.wb-title');
        el?.classList.remove('wb-card-err'); void el?.offsetWidth; el?.classList.add('wb-card-err');
        el?.focus({ preventScroll: true });
        return;
      }
      if (r.badIndex >= 0 && state.blocks[r.badIndex]) {
        sel = r.badIndex;
        if (state.blocks[r.badIndex].done) state.blocks[r.badIndex].done = false;
        render();
        msg(r.error, true);
        const main = host.querySelector('.wb-main');
        if (main) main.scrollTop = 0;
        host.closest('.hwt-ws-modal')?.scrollTo({ top: 0, behavior: 'smooth' });
        const card = host.querySelector(`.wb-card[data-i="${r.badIndex}"]`);
        card?.classList.remove('wb-card-err'); void card?.offsetWidth; card?.classList.add('wb-card-err');
        const empty = card && [...card.querySelectorAll('textarea, input[type="text"]')].find(x => !x.value.trim());
        (empty || card?.querySelector('textarea, input[type="text"]'))?.focus({ preventScroll: true });
        return;
      }
      if (needRender) render();
      if (r.error) {
        msg(r.error, true);
        host.closest('.hwt-ws-modal')?.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }

    // One Preview window with two sides: Online (what a student sees and answers) and Paper (the printout).
    // "Full print view / PDF…" opens it on the Paper side.
    let cardsStale = false;   // a part changed while the Preview was open (Symbol pictures, a lesson's words): redraw on close
    const PREVIEW = { preview: 'online', 'pv-online': 'online', print: 'paper', 'pv-paper': 'paper' };
    const PV_NOTE = { online: 'How a student sees it. You can answer and check. Each student gets their own questions when "own questions" is on.',
      paper: 'Exactly what prints. Change the options and the pages update.' };
    // What the printed pages may change besides their own layout (WS.print.paper): a lesson's words and pictures,
    // and a jump to a question's part in Edit.
    const paperHooks = () => ({ onContent: changes => { const was = lessonChange(changes); if (was.length) { lastContent = was; lastDeleted = null; afterContent(changes.some(c => c.drop) ? 'Picture removed from the lesson.' : 'Lesson words changed.', true); } },
      onEditPart: id => openPart(state.blocks.findIndex(b => b.id === id)) });
    // After a lesson changes: every view shows it, and the message offers Undo (in the Preview window while it's open).
    function afterContent(text, undo) {
      edited();
      const pv = host.querySelector('.wb-pv-overlay'), html = esc(text) + (undo ? ' Online changes too. <button type="button" class="wb-link" data-a="undo-content">Undo</button>' : '');
      if (!pv.hidden && pv.querySelector('.wb-modal.paper')) {
        cardsStale = true;
        const r = ready({ paper: true }); if (!r.error) showPreview('paper', r.sheet);
        pv.querySelector('.wb-modal-note').innerHTML = html;
        return;
      }
      if (viewMode === 'preview') paintPreview();
      else if (viewMode === 'edit') render();
      msg(html, false, true);
    }
    function openPart(i) {
      const b = state.blocks[i]; if (!b) return;
      host.querySelector('.wb-pv-overlay').hidden = true; pvCtrl = null; cardsStale = false;
      sel = i; viewMode = 'edit';
      if (b.done) { b.done = false; edited(); }   // an own question folded as finished opens for editing
      render();
      const card = host.querySelector(`.wb-card[data-i="${i}"]`);
      card?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      card?.querySelector('textarea, input[type="text"]')?.focus({ preventScroll: true });
    }
    function showPreview(mode, sheet) {
      const box = host.querySelector('.wb-pv-overlay'), body = box.querySelector('[data-pv-body]');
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
        cardsStale = true;
        edited();
        state.blocks.forEach((b, i) => { if (picSets.includes(b)) drawSample(i); });
        const r = ready({ paper: mode === 'paper' }); if (!r.error) showPreview(mode, r.sheet);
      };
      const hasGen = sheet.blocks.some(b => b.type === 'gen');
      const onlineBlocks = mode === 'online' ? WS.expand(sheet, 'preview-' + pvSeed) : [];
      const keyWrap = box.querySelector('.wb-pv-key'), keyBox = box.querySelector('[data-pv-key]'), reroll = box.querySelector('[data-a="pv-reroll"]');
      keyWrap.hidden = mode !== 'online' || !onlineBlocks.length;
      reroll.hidden = !(mode === 'online' && hasGen);
      keyBox.checked = pvShowKey;
      keyBox.onchange = () => { pvShowKey = keyBox.checked; pvCtrl?.setShowKey(pvShowKey); };
      const o = { title: state.title.trim() || 'Untitled worksheet', instructions: state.instructions.trim() };
      body.onchange = body.onclick = body.oninput = null; // each side sets its own handlers
      // The printout's layout (order, widths, page breaks) is kept with the draft, on this device only.
      if (mode === 'paper') { pvCtrl = null; WS.print.paper(body, Object.assign(o, paperHooks(), { sheet, layout: state.print, onLayout: L => { state.print = L; edited(); } })); }
      else { pvCtrl = WS.mount(body, { title: o.title, instructions: o.instructions, blocks: onlineBlocks, trailingLessons: WS.trailingLessons ? WS.trailingLessons(sheet) : [], practice: true, showKey: pvShowKey }); }
      if (!box.contains(document.activeElement)) box.querySelector('[data-a="close"]')?.focus();
    }

    // A made-up set can't have one question changed (it's remade from a number each time), so editing turns
    // the set shown into the teacher's own questions, which they can then change freely.
    function editSet(i, j) {
      const b = state.blocks[i], qs = samples[b.id] || [];
      if (!qs.length) return;
      const note = state.perStudent ? '\n\nEveryone will get these same questions instead of a new set each.' : '';
      if (!confirm(`To edit, these ${qs.length} questions become your own questions, and you can change any of them.${note}`)) return;
      const own = qs.map((q, k) => {
        const c = { id: 'b' + (++state.n), type: q.type, points: b.points, prompt: q.prompt, done: k !== j };
        if (q.notation) c.notation = JSON.parse(JSON.stringify(q.notation));
        if (q.type === 'choice') Object.assign(c, { options: q.options.slice(), answer: q.answer });
        else Object.assign(c, { answer: q.answer, accept: (q.accept || []).join(', ') });
        return c;
      });
      state.blocks.splice(i, 1, ...own);
      sel = i + j;
      edited(); render();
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
      edited(); render();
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
      edited(); render();
      msg(got.right ? `Filled in the answer (${got.right}) and choices from the symbol. Check that they fit.` : 'Choices filled in. Check that they fit your question.');
    }

    const partsFull = n => { if (state.blocks.length + n <= MAX_PARTS) return false; msg(`A worksheet can have up to ${MAX_PARTS} parts. Remove some, or start a new worksheet.`, true); return true; };
    // keep: added from the open Add part window, which stays open (at the same place) so several parts can go in one after another.
    function addBlock(b, keep) {
      if (partsFull(1)) return; lastDeleted = null; b.id = 'b' + (++state.n); state.blocks.push(b); sel = state.blocks.length - 1; viewMode = 'edit'; addOpen = !!keep;
      const body = host.querySelector('.wb-add-modal-body'), top = body ? body.scrollTop : 0, open = [...host.querySelectorAll('.wb-add-modal-body details')].map(d => d.open);
      if (keep) addedN++;
      edited(); render();
      const now = host.querySelector('.wb-add-modal-body');
      if (keep && now) { now.querySelectorAll('details').forEach((d, i) => { d.open = !!open[i]; }); now.scrollTop = top; }
    }

    // Drag-to-reorder outline rows (.wb-out-row) or cards (.wb-card) by their handle (.wb-drag).
    let dragIdx = null;
    const dragItem = el => el?.closest?.('.wb-out-row[data-i], .wb-card[data-i]');
    const clearDrops = () => host.querySelectorAll('.drop-top, .drop-bottom').forEach(el => el.classList.remove('drop-top', 'drop-bottom'));
    host.addEventListener('dragstart', e => {
      const handle = e.target.closest?.('.wb-drag'), item = dragItem(handle);
      if (!item) return;
      dragIdx = Number(item.dataset.i);
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(dragIdx));
      item.classList.add('wb-dragging');
    });
    host.addEventListener('dragover', e => {
      const item = dragIdx !== null && dragItem(e.target);
      if (!item) return;
      e.preventDefault();
      const r = item.getBoundingClientRect(), cls = e.clientY > r.top + r.height / 2 ? 'drop-bottom' : 'drop-top';
      if (Number(item.dataset.i) === dragIdx) { clearDrops(); return; }
      if (!item.classList.contains(cls)) { clearDrops(); item.classList.add(cls); }
    });
    host.addEventListener('dragleave', e => { const pal = host.querySelector('.wb-pal'); if (pal && !pal.contains(e.relatedTarget)) clearDrops(); });
    host.addEventListener('dragend', () => { dragIdx = null; clearDrops(); host.querySelectorAll('.wb-dragging').forEach(x => x.classList.remove('wb-dragging')); });
    host.addEventListener('drop', e => {
      const item = dragIdx !== null && dragItem(e.target);
      if (!item) return;
      e.preventDefault();
      const from = dragIdx, r = item.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
      let to = Number(item.dataset.i) + (after ? 1 : 0);
      dragIdx = null; clearDrops();
      if (from === to || from + 1 === to) return;
      const [moved] = state.blocks.splice(from, 1);
      if (from < to) to--;
      state.blocks.splice(to, 0, moved);
      sel = to;
      lastDeleted = null; edited(); render();
    });

    host.onclick = e => {
      const menu = host.querySelector('.wb-menu'), menuBtn = host.querySelector('[data-a="menu-toggle"]');
      if (menu && !e.target.closest('.wb-menu-wrap')) { menu.hidden = true; menuBtn?.setAttribute('aria-expanded', 'false'); }
      if (e.target.classList?.contains('wb-assign-overlay') && !assigning) { e.target.hidden = true; return; }
      if (e.target.classList?.contains('wb-add-overlay')) { addOpen = false; render(); return; }
      if (e.target.classList?.contains('wb-drafts-overlay')) { panel = false; render(); return; }
      if (e.target.classList?.contains('wb-pv-overlay')) {
        e.target.hidden = true; pvCtrl = null;
        if (cardsStale) { cardsStale = false; render(); }
        return;
      }
      if (e.target.closest('.ws-sheet')) return;
      const t = e.target.closest('[data-a]'); if (!t) return;
      const a = t.dataset.a, i = Number(t.dataset.i), j = Number(t.dataset.j);
      if (a !== 'menu-toggle' && menu) { menu.hidden = true; menuBtn?.setAttribute('aria-expanded', 'false'); }
      if (a !== 'undo-del' && a !== 'undo-content') msg('');
      if (a === 'menu-toggle') { const open = menu.hidden; menu.hidden = !open; menuBtn?.setAttribute('aria-expanded', String(open)); return; }
      if (a === 'mode-edit') { if (viewMode !== 'edit') { viewMode = 'edit'; render(); } return; }
      if (a === 'mode-online') { if (viewMode !== 'online') { viewMode = 'online'; render(); } return; }
      if (a === 'mode-preview') { if (viewMode !== 'preview') { viewMode = 'preview'; render(); } return; }
      if (a === 'online-reroll') { pvSeed++; paintOnline(); return; }
      if (a === 'online-fix') { const r = ready(); if (r.error) revealError(r); else { viewMode = 'edit'; render(); } return; }
      if (a === 'sel') { sel = i; viewMode = 'edit'; render(); return; }
      if (a === 'toggle-add') { addOpen = true; addedN = 0; addedMap = {}; addTab = t.dataset.tab === 'st' ? 'st' : 'q'; render(); host.querySelector('.wb-add-overlay [data-pal-q]')?.focus(); return; }
      if (a === 'close-add') { addOpen = false; addedN = 0; addedMap = {}; render(); return; }
      if (a === 'sv-open') { savingId = state.blocks[i].id; render(); host.querySelector(`[data-svf="${i}"], [data-svn="${i}"]:not([hidden])`)?.focus(); return; }
      if (WS.saved && WS.saved.act(a, t, host, {
        block: k => state.blocks[k], add: q => addBlock(q), msg, render, cancel: () => { savingId = null; },
        addAll: qs => { if (partsFull(qs.length)) return; const first = state.blocks.length; lastDeleted = null; qs.forEach(q => { q.id = 'b' + (++state.n); state.blocks.push(q); }); if (qs.length) sel = first; viewMode = 'edit'; addOpen = false; edited(); render(); },
      })) return;
      if (a === 'add-tab') { addTab = t.dataset.t === 'st' ? 'st' : 'q'; render(); host.querySelector(`[data-a="add-tab"][data-t="${addTab}"]`)?.focus(); return; }
      if (a === 'drafts' || a === 'panel-close') { panel = a === 'drafts' && !panel; render(); if (panel) host.querySelector('.wb-drafts-drawer [data-a="panel-close"]')?.focus(); return; }
      if (a === 'save') { commit(); return; }
      if (a === 'new-draft') {
        confirmLeave().then(ok => { if (!ok) return; switchTo(L.newId('d'), fresh()); stash(); render(); msg('New worksheet started. Your saved ones are under My worksheets.'); });
        return;
      }
      if (a === 'open-draft') {
        if (t.dataset.d === draftId) { panel = false; render(); return; }
        confirmLeave().then(ok => {
          const s = ok && L.getDraft(t.dataset.d);
          if (s) { switchTo(t.dataset.d, s); stash(); render(); msg(`Opened "${s.title || 'Untitled worksheet'}".`); }
        });
        return;
      }
      if (a === 'del-draft') {
        const s = L.getDraft(t.dataset.d);
        if (!s || !confirm(`Delete the draft "${s.title || 'Untitled worksheet'}"? This can't be undone.`)) return;
        L.removeDraft(t.dataset.d);
        if (t.dataset.d === draftId) { const next = L.drafts()[0]; switchTo(next ? next.id : L.newId('d'), next ? L.getDraft(next.id) : fresh()); panel = true; }
        render(); return;
      }
      if (a === 'starter') {
        const st = WS.starters && WS.starters.sheet(t.dataset.k);
        if (!st) return;
        const stKey = 'st:' + t.dataset.k;
        const body = host.querySelector('.wb-add-modal-body'), top = body ? body.scrollTop : 0, openDet = [...host.querySelectorAll('.wb-add-modal-body details')].map(d => d.open);
        if (isEmpty(state)) {
          switchTo(draftId, fromSheet(st.sheet, st.title, st.settings), false);
          addOpen = true; addTab = 'st'; addedN = 1; addedMap = { [stKey]: 1 };
          edited(); render();
          const now = host.querySelector('.wb-add-modal-body');
          if (now) { now.querySelectorAll('details').forEach((d, idx) => { d.open = !!openDet[idx]; }); now.scrollTop = top; }
          msg(`Opened the starter "${st.title}". Add another starter to stack it underneath, or change anything you like, then Assign.`); return;
        }
        const add = fromSheet(st.sheet, st.title, st.settings).blocks;
        if (state.blocks.length + add.length > MAX_PARTS) { msg(`A worksheet can have up to ${MAX_PARTS} parts, and "${st.title}" would make ${state.blocks.length + add.length}. Remove some parts first, or start a new worksheet for it.`); return; }
        const first = state.blocks.length;
        lastDeleted = null;
        add.forEach(b => { b.id = 'b' + (++state.n); state.blocks.push(b); });
        sel = first; viewMode = 'edit';
        if (addOpen) { addedN++; addedMap[stKey] = (addedMap[stKey] || 0) + 1; }
        edited(); render();
        const now = host.querySelector('.wb-add-modal-body');
        if (addOpen && now) { now.querySelectorAll('details').forEach((d, idx) => { d.open = !!openDet[idx]; }); now.scrollTop = top; }
        if (!addOpen) host.querySelector(`.wb-card[data-i="${first}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        msg(`Added "${st.title}" to the end of this worksheet (${add.length} part${add.length === 1 ? '' : 's'}).`); return;
      }
      if (a === 'add') { if (addOpen) addedMap['q:' + t.dataset.gen] = (addedMap['q:' + t.dataset.gen] || 0) + 1; addBlock({ type: 'gen', gen: t.dataset.gen, points: 1, opts: Object.assign({}, WS.GEN_INFO[t.dataset.gen].opts) }, addOpen); }
      else if (a === 'add-own') { if (addOpen) addedMap.own = (addedMap.own || 0) + 1; addBlock({ type: 'choice', points: 1, prompt: '', options: ['', '', '', ''], answer: 0, accept: '' }, addOpen); }
      else if (a === 'add-lesson') {
        if (partsFull(1)) return;
        addBlock({ type: 'lesson', points: 1, title: '', text: '', examples: [] }, false);
        host.querySelector(`.wb-card[data-i="${sel}"] textarea[data-s="text"]`)?.focus();
      }
      else if (a === 'add-ex') { const exs = (state.blocks[i].examples ||= []); if (exs.length < 3) { exs.push({ notation: { clef: 'treble', notes: [], durs: [] }, caption: '' }); edited(); render(); host.querySelector(`[data-ex-se="${i}:${exs.length - 1}"] .se-staff`)?.focus(); } }
      else if (a === 'del-ex') { lastContent = lessonChange([{ id: state.blocks[i].id, drop: [j] }]); lastDeleted = null; afterContent('Picture removed.', true); }
      else if (a === 'undo-content' && lastContent) {
        lastContent.forEach(w => { const k = state.blocks.findIndex(x => x.id === w.id); if (k >= 0) state.blocks[k] = w; });
        lastContent = null; afterContent('Restored.');
      }
      else if (a === 'dup') {
        const copy = JSON.parse(JSON.stringify(state.blocks[i]));
        copy.id = 'b' + (++state.n);
        state.blocks.splice(i + 1, 0, copy);
        sel = i + 1;
        lastDeleted = null; edited(); render();
        host.querySelector(`.wb-card[data-i="${i + 1}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        msg('Duplicated part.');
      }
      else if (a === 'up' || a === 'down') { const k = a === 'up' ? i - 1 : i + 1; [state.blocks[i], state.blocks[k]] = [state.blocks[k], state.blocks[i]]; sel = k; lastDeleted = null; edited(); render(); }
      else if (a === 'del') {
        lastDeleted = { block: JSON.parse(JSON.stringify(state.blocks[i])), index: i };
        state.blocks.splice(i, 1); edited(); render();
        msg('Part removed. <button type="button" class="wb-link" data-a="undo-del">Undo</button>', false, true);
      }
      else if (a === 'undo-del' && lastDeleted) {
        const at = Math.min(lastDeleted.index, state.blocks.length);
        state.blocks.splice(at, 0, lastDeleted.block);
        sel = at;
        lastDeleted = null; edited(); render();
        host.querySelector(`.wb-card[data-i="${at}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        msg('Restored.');
      }
      else if (a === 'resample') { const b = state.blocks[i]; seeds[b.id] = (seeds[b.id] || 0) + 1; drawSample(i); }
      else if (a === 'add-music') { state.blocks[i].notation = { clef: 'treble', notes: [], durs: [] }; edited(); render(); host.querySelector(`[data-se="${i}"] .se-staff`)?.focus(); }
      else if (a === 'del-music') { delete state.blocks[i].notation; edited(); render(); }
      else if (a === 'copy-img') {
        const b = state.blocks[i], q = b.type === 'gen' ? (samples[b.id] || [])[j] : Object.assign({}, b, { options: b.type === 'choice' ? b.options.filter(t => String(t).trim()) : null });
        if (q) WS.print.copyImage(q).then(m => msg(m), () => msg('Could not copy the picture here. Try another browser.', true));
      }
      else if (a === 'edit-q') editSet(i, j);
      else if (a === 'sym-open') { symOpen = { id: state.blocks[i].id, q: '', to: 'big' }; render(); host.querySelector(`[data-symq="${i}"]`)?.focus(); }
      else if (a === 'sym-close') { symOpen = null; render(); }
      else if (a === 'sym-del') { const b = state.blocks[i], s = WS.symbols.parts(WS.symbols.clean(b.symbols)); s.splice(j, 1); b.symbols = s.join(''); edited(); render(); }
      else if (a === 'sym-add') addSymbol(i, t.dataset.c);
      else if (a === 'del-mark') { removeMark(state.blocks[i]); edited(); render(); }
      else if (a === 'suggest') suggest(i);
      else if (a === 'own-done' || a === 'own-edit') {
        const b = state.blocks[i];
        b.done = a === 'own-done';
        if (b.done && symOpen && symOpen.id === b.id) symOpen = null;
        edited(); render();
        const card = host.querySelector(`.wb-card[data-i="${i}"]`);
        card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        if (!b.done) card?.querySelector(b.type === 'lesson' ? 'textarea[data-s="text"]' : 'textarea, input[type="text"]')?.focus({ preventScroll: true });
      }
      else if (a === 'add-opt') { state.blocks[i].options.push(''); edited(); render(); }
      else if (a === 'del-opt') { const b = state.blocks[i]; b.options.splice(j, 1); if (b.answer === j) b.answer = 0; else if (b.answer > j) b.answer--; edited(); render(); }
      // Start over: a new blank worksheet. A saved copy stays in My worksheets (delete it there if it's not wanted).
      else if (a === 'reset') {
        const was = !!L.getDraft(draftId);
        if (confirm(was ? 'Start a new blank worksheet? Your saved copy of this one stays in My worksheets; changes since you last saved are lost.' : 'Clear this worksheet and start over?')) { switchTo(L.newId('d'), fresh()); render(); }
      }
      else if (a === 'pv-reroll') { pvSeed++; const r = ready(); if (!r.error) showPreview('online', r.sheet); else { host.querySelector('.wb-pv-overlay').hidden = true; pvCtrl = null; revealError(r); } }
      else if (PREVIEW[a]) {
        const mode = PREVIEW[a], r = ready({ paper: mode === 'paper' });
        if (r.error) { host.querySelector('.wb-pv-overlay').hidden = true; pvCtrl = null; revealError(r); return; }
        showPreview(mode, r.sheet);
      } else if (a === 'close') {
        host.querySelector('.wb-pv-overlay').hidden = true; pvCtrl = null;
        if (cardsStale) { cardsStale = false; render(); }   // the cards' summaries and inline settings follow the change
      } else if (a === 'assign-close') {
        if (!assigning) host.querySelector('.wb-assign-overlay').hidden = true;
      } else if (a === 'assign') {
        const r = ready(); if (r.error) { revealError(r); return; }
        const ov = host.querySelector('.wb-assign-overlay'), st = sheetStats(state), am = ov.querySelector('.wb-assign-msg');
        ov.querySelector('[data-assign-sub]').textContent = st.count
          ? `${state.title.trim()} · ${st.count} question${st.count === 1 ? '' : 's'} · ${st.points} pt${st.points === 1 ? '' : 's'}`
          : `${state.title.trim()} · ${st.lessons} lesson${st.lessons === 1 ? '' : 's'} (reading handout)`;
        if (am) { am.textContent = ''; am.classList.remove('bad'); }
        paintHint();
        ov.hidden = false;
        ov.querySelector('[data-s="instructions"]')?.focus();
      } else if (a === 'assign-confirm') {
        if (assigning) return;
        const r = ready(); if (r.error) { host.querySelector('.wb-assign-overlay').hidden = true; revealError(r); return; }
        if (!o.onAssign) {
          host.querySelector('.wb-assign-overlay').hidden = true;
          msg('Settings kept with this worksheet. Press Save to keep it in My worksheets, then assign it to a class from the Homework tab.');
          return;
        }
        const sent = {
          title: state.title.trim(), instructions: state.instructions.trim(), perStudent: !!state.perStudent,
          maxAttempts: state.maxAttempts === '' ? null : Number(state.maxAttempts),
          dueAt: state.dueAt ? new Date(state.dueAt).getTime() : null, sheet: r.sheet,
          showAnswers: showFor(state), latePolicy: state.latePolicy, gradePolicy: state.gradePolicy,
        };
        const am = host.querySelector('.wb-assign-msg'), sayA = (txt, bad) => { if (!am) return; am.textContent = txt || ''; am.classList.toggle('bad', !!bad); };
        assigning = true; t.disabled = true; sayA('Assigning…');
        Promise.resolve(o.onAssign(sent)).then(async res => {
          if (res && res.error) { sayA(res.error, true); return; }
          if (res && res.ok) {
            L.removeDraft(draftId);
            await L.flush();
            if (host.isConnected) { host.querySelector('.wb-assign-overlay').hidden = true; switchTo(L.newId('d'), fresh()); render(); msg(res.message || 'Assigned.'); }
            if (o.onAssigned) o.onAssigned(res);
          } else sayA('');
        }).catch(() => sayA('Could not assign this right now. Check your connection and try again.', true))
          .finally(() => { assigning = false; if (host.isConnected) host.querySelector('[data-a="assign-confirm"]')?.removeAttribute('disabled'); });
      }
    };

    // Typing and choosing change the draft in place. Only things that change the layout redraw.
    const onEdit = e => {
      if (e.target.closest('.ws-sheet')) return;
      const el = e.target, i = Number(el.dataset.i), b = state.blocks[i];
      // Typing already redrew the list; redrawing again on "change" (when the box loses focus) would swap out
      // the result the teacher is clicking, and that first click would do nothing.
      if (el.dataset.palQ !== undefined) { if (el.value === palQuery) return; palQuery = el.value; const list = host.querySelector('.wb-pal-list'); if (list) list.innerHTML = addListHTML(); return; }
      if (el.dataset.svf !== undefined) { if (e.type === 'change') WS.saved.onPick(el, host); return; }
      if (el.dataset.symq !== undefined) { if (symOpen) { symOpen.q = el.value; WS.symbols.search(host, el.dataset.symq, el.value); } return; }
      if (el.dataset.symto !== undefined) { if (symOpen) symOpen.to = el.value; return; }
      if (el.dataset.addDg !== undefined) {   // a ready-made diagram added to a lesson
        if (e.type !== 'change' || !el.value || !b || b.type !== 'lesson' || !WS.DIAGRAMS || !WS.DIAGRAMS[el.value]) return;
        const exs = (b.examples ||= []);
        if (exs.length < 3) { exs.push({ diagram: el.value, caption: WS.DIAGRAMS[el.value].title }); edited(); render(); }
        return;
      }
      if (el.dataset.exCap !== undefined && b && b.examples && b.examples[Number(el.dataset.exCap)]) {
        b.examples[Number(el.dataset.exCap)].caption = el.value; edited(); return;
      }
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
          paintHint();
        } else if (k === 'option') b.options[Number(el.dataset.j)] = el.value;
        else if (k === 'answer' && b.type === 'choice') b.answer = Number(el.dataset.j);
        else if (k === 'type') {
          if (e.type === 'change') {
            const prev = b.type, prevAns = prev === 'choice' ? String((b.options || [])[b.answer] || '').trim() : String(b.answer || '').trim();
            b.type = el.value;
            if (b.type === 'choice') {
              b.options = b.options && b.options.length ? b.options : ['', '', '', ''];
              if (prev !== 'choice' && prevAns && !b.options.some(x => String(x).trim().toLowerCase() === prevAns.toLowerCase())) {
                const emp = b.options.findIndex(x => !String(x).trim()), putAt = emp >= 0 ? emp : 0;
                b.options[putAt] = prevAns; b.answer = putAt;
              } else b.answer = Number.isInteger(b.answer) && b.answer >= 0 && b.answer < b.options.length ? b.answer : 0;
            } else b.answer = prevAns;
            edited(); render(); return;
          }
        }
        else if (k === 'points') b.points = Math.max(1, Math.min(10, Math.floor(Number(el.value)) || 1));
        else b[k] = el.value;
      } else return;
      const sum = b && b.type === 'gen' && host.querySelector(`[data-sum="${i}"]`);
      if (sum) sum.textContent = genSummary(b);
      edited(); summary();
      const row = b && host.querySelector(`.wb-out-row[data-i="${i}"]`);   // keep the parts list in step with what is typed
      if (row) { row.querySelector('.wb-out-title').textContent = outlineRowTitle(b, i); row.querySelector('.wb-out-meta').textContent = outlineRowMeta(b); }
      if (!b) { clearTimeout(onlineTimer); onlineTimer = setTimeout(paintOnline, 250); }   // not on every keystroke   // worksheet-level words (title, instructions) show in the Online preview too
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
    // Escape closes the topmost builder modal/drawer even when focus reset to document.body after a redraw.
    const onEscape = e => {
      if (!host.isConnected) { document.removeEventListener('keydown', onEscape, true); return; }
      if (e.key !== 'Escape' || host.querySelector('.wb-ask')) return;
      const menu = host.querySelector('.wb-menu:not([hidden])');
      if (menu) {
        const button = host.querySelector('[data-a="menu-toggle"]');
        menu.hidden = true;
        button.setAttribute('aria-expanded', 'false');
        button.focus();
        e.stopPropagation();
        return;
      }
      const pv = host.querySelector('.wb-pv-overlay');
      if (pv && !pv.hidden) { e.stopPropagation(); pv.hidden = true; pvCtrl = null; if (cardsStale) { cardsStale = false; render(); } return; }
      const asg = host.querySelector('.wb-assign-overlay');
      if (asg && !asg.hidden && !assigning) { e.stopPropagation(); asg.hidden = true; return; }
      if (addOpen && (state.blocks.length || viewMode !== 'edit')) { e.stopPropagation(); addOpen = false; render(); return; }
      if (panel) { e.stopPropagation(); panel = false; render(); }
    };
    document.addEventListener('keydown', onEscape, true);
    // ⌘S / Ctrl+S saves the worksheet (instead of the browser's "save page").
    // On the document, so it also works right after a redraw dropped the focus back to the page.
    const onSaveKey = e => {
      if (!host.isConnected) { document.removeEventListener('keydown', onSaveKey); return; }
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); commit(); }
    };
    document.addEventListener('keydown', onSaveKey);

    render();
    stash();   // a copy opened from an assigned worksheet is unsaved work from the start
    if (leftover && isDirty()) msg('Your unsaved changes from last time are back. Press Save to keep them.');
    // confirmLeave: for whatever closes the builder (the Homework popup), so unsaved changes are asked about.
    return { state: () => state, ready, confirmLeave, isDirty };
  }

  return { mount, clean, fromSheet, answersHint };
})();

// The standalone page has an element with this id; the Homework tab mounts the builder itself.
(() => { const el = typeof document !== 'undefined' && document.getElementById('wb-app'); if (!el) return;
  // ?start=<starter key> (the website's demo) shows a ready-made worksheet instead of a blank one and the Add window.
  const k = new URLSearchParams(location.search).get('start');
  WS.builder.mount(el, { startIfNew: k && WS.starters ? WS.starters.sheet(k) : null }); })();
