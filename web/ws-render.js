'use strict';
/* Interactive worksheets: drawing a worksheet and collecting answers.
   WS.draw(el, notation) engraves one staff (VexFlow). WS.mount(host, opts) shows a whole worksheet.
   opts: { title, blocks (finished questions), practice (true = check as you go, false = turn in at the end), onSubmit(answers, result) } */
var WS = typeof WS === 'undefined' ? {} : WS;

WS.esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- the staff. notation = { clef, keySig?, notes?: [[note, ...], ...] }; each inner list is one note or a stacked chord.
WS.draw = (el, nt) => {
  const VF = window.Vex && Vex.Flow;
  el.innerHTML = '';
  if (!VF) { el.textContent = '(notation not loaded)'; return; }
  const groups = nt.notes || [], clef = nt.clef || 'treble';
  const W = 110 + (nt.keySig ? 100 : 0) + groups.length * 80, H = 140;
  const r = new VF.Renderer(el, VF.Renderer.Backends.SVG);
  r.resize(W, H);
  const ctx = r.getContext(), stave = new VF.Stave(2, 25, W - 6);
  stave.addClef(clef);
  if (nt.keySig) stave.addKeySignature(nt.keySig);
  stave.setContext(ctx).draw();
  if (!groups.length) return;
  const notes = groups.map(g => {
    const sn = new VF.StaveNote({ clef, keys: g.map(WS.vexKey), duration: 'w' });
    g.forEach((n, i) => { if (n.acc) sn.addAccidental(i, new VF.Accidental(n.acc > 0 ? '#'.repeat(n.acc) : 'b'.repeat(-n.acc))); });
    return sn;
  });
  const voice = new VF.Voice({ num_beats: 4 * notes.length, beat_value: 4 }).setMode(VF.Voice.Mode.SOFT).addTickables(notes);
  new VF.Formatter().joinVoices([voice]).format([voice], W - stave.getNoteStartX() - 24);
  voice.draw(ctx, stave);
};

// ---------- a worksheet on screen
const WS_LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
function wsInputHTML(b) {
  if (b.type === 'choice') return '<div class="ws-choices">' + b.options.map((o, i) => `<button type="button" class="ws-choice" data-i="${i}">${WS.esc(WS.show(o))}</button>`).join('') + '</div>';
  if (b.type === 'noteName') {
    return '<div class="ws-notepad"><div class="ws-letters">' + WS_LETTERS.map(l => `<button type="button" class="ws-letter" data-l="${l}">${l}</button>`).join('') + '</div>' +
      (b.accidentals ? '<div class="ws-accs">' + [['b', '♭'], ['', '♮'], ['#', '♯']].map(a => `<button type="button" class="ws-acc" data-a="${a[0]}">${a[1]}</button>`).join('') + '</div>' : '') +
      '<div class="ws-yours">Your answer: <b class="ws-ans">—</b></div></div>';
  }
  return '<input type="text" class="ws-text" autocomplete="off" autocapitalize="off" spellcheck="false">';
}

WS.mount = (host, o) => {
  const blocks = o.blocks, answers = {}, practice = o.practice !== false;
  host.className = 'ws-sheet';
  host.innerHTML = (o.title ? `<h2 class="ws-title">${WS.esc(o.title)}</h2>` : '') +
    blocks.map((b, i) => `<section class="ws-q" data-id="${WS.esc(b.id)}"><div class="ws-qhead"><span class="ws-num">${i + 1}</span><span class="ws-prompt">${WS.esc(WS.show(b.prompt))}</span></div>` +
      (b.notation ? '<div class="ws-staff"></div>' : '') + wsInputHTML(b) +
      '<div class="ws-fb" aria-live="polite"></div>' +
      (practice ? '<button type="button" class="ws-check">Check</button>' : '') + '</section>').join('') +
    '<div class="ws-foot"><button type="button" class="ws-go">' + (practice ? 'Check all' : 'Turn in') + '</button><span class="ws-score" aria-live="polite"></span></div>';
  const card = id => host.querySelector(`.ws-q[data-id="${CSS.escape(id)}"]`);
  blocks.forEach(b => { if (b.notation) WS.draw(card(b.id).querySelector('.ws-staff'), b.notation); });

  // Show what the student has picked so far on one question.
  const paint = b => {
    const c = card(b.id), a = answers[b.id];
    c.classList.remove('right', 'wrong'); c.querySelector('.ws-fb').textContent = '';   // a changed answer is not checked yet
    if (b.type === 'choice') c.querySelectorAll('.ws-choice').forEach(x => x.classList.toggle('on', a !== undefined && Number(x.dataset.i) === a));
    if (b.type === 'noteName') {
      const L = a ? a[0] : '', acc = a ? a.slice(1) : '';
      c.querySelectorAll('.ws-letter').forEach(x => x.classList.toggle('on', x.dataset.l === L));
      c.querySelectorAll('.ws-acc').forEach(x => x.classList.toggle('on', x.dataset.a === acc && (acc || a)));
      c.querySelector('.ws-ans').textContent = a ? WS.show(a) : '—';
    }
  };
  const mark = (b, ok) => {
    const c = card(b.id);
    c.classList.toggle('right', ok); c.classList.toggle('wrong', !ok);
    c.querySelector('.ws-fb').textContent = ok ? '✓ Correct!' : '✗ Not quite. ' + WS.show(b.explain || '');
  };
  const checkOne = b => {
    if (answers[b.id] === undefined || answers[b.id] === '') { card(b.id).querySelector('.ws-fb').textContent = 'Pick an answer first.'; return; }
    mark(b, WS.gradeBlock(b, answers[b.id]));
  };
  let locked = false;
  const finish = async () => {
    if (o.server) {   // homework: the server grades it, so there is no answer key here to grade against
      const go = host.querySelector('.ws-go'), sc = host.querySelector('.ws-score');
      if (go.disabled) return;
      go.disabled = true; sc.textContent = 'Turning in…';
      try { await o.onSubmit(answers); } finally { go.disabled = locked; }   // stays off once the last try locked the sheet
      return;
    }
    const res = WS.gradeSheet(blocks, answers);
    if (practice) { blocks.forEach(b => { if (answers[b.id] !== undefined && answers[b.id] !== '') mark(b, res.per[b.id]); }); }
    host.querySelector('.ws-score').textContent = practice ? `${res.earned} of ${res.possible} right (${res.pct}%)` : 'Turned in.';
    if (o.onSubmit) o.onSubmit(answers, res);
  };

  // Homework results from the server: mark each question, show the answers when the server sends them, and optionally lock the sheet.
  // Before the last try the server sends only the score (no per), so nothing is marked right or wrong.
  const showResults = (per, key, text, lock) => {
    if (per) blocks.forEach(b => {
      const ok = !!per[b.id], c = card(b.id), k = key && key[b.id];
      c.classList.toggle('right', ok); c.classList.toggle('wrong', !ok);
      c.querySelector('.ws-fb').textContent = ok ? '✓ Correct' : '✗ Not quite.' + (k ? ' Answer: ' + WS.show(k.answer) + (k.explain ? ' — ' + WS.show(k.explain) : '') : '');
    });
    host.querySelector('.ws-score').textContent = text || '';
    if (lock) { locked = true; host.querySelectorAll('button, input, textarea').forEach(el => { el.disabled = true; }); }
  };

  host.onclick = e => {
    const t = e.target.closest('button'); if (!t) return;
    const c = t.closest('.ws-q'), b = c && blocks.find(x => x.id === c.dataset.id);
    if (b && t.classList.contains('ws-choice')) { answers[b.id] = Number(t.dataset.i); paint(b); }
    else if (b && t.classList.contains('ws-letter')) { const a = answers[b.id] || ''; answers[b.id] = t.dataset.l + a.slice(1); paint(b); }
    else if (b && t.classList.contains('ws-acc')) { const L = (answers[b.id] || '')[0]; if (L) { answers[b.id] = L + t.dataset.a; paint(b); } }
    else if (b && t.classList.contains('ws-check')) checkOne(b);
    else if (t.classList.contains('ws-go')) finish();
  };
  host.oninput = e => {
    const c = e.target.closest('.ws-q'); if (c && e.target.classList.contains('ws-text')) answers[c.dataset.id] = e.target.value;
  };
  return { answers, finish, showResults };
};
