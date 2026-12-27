'use strict';
/* Scan & Fix: questions about the whole song, asked only when the scan sees something to ask about.

   A stray mark can read as a triplet, a duplet or a clef change and still leave every bar adding up,
   so no other check sees it. The teacher is asked once per song: while it scans, as soon as one turns
   up, and again in the editor if that went unanswered and there are only a few. A question never
   holds up scanning or saving. Answering "No" flags every one of them to fix.

   To add a question, add a row here and have sfFindSongThings collect what it is about. */

const SF_SONG_ASKS = {
  triplet: { one: 'a triplet', many: 'triplets', ask: 'Does this song use triplets?', flag: 'This is a triplet, and you said the song has none. Fix its rhythm, or confirm it if it belongs.' },
  duplet: { one: 'a duplet', many: 'duplets', ask: 'Does this song use duplets?', flag: 'This is a duplet, and you said the song has none. Fix its rhythm, or confirm it if it belongs.' },
  clef: { one: 'a clef change', many: 'clef changes', ask: 'Does this song switch clefs?', flag: 'The clef changes here, and you said it never does. Click the clef to fix it, or confirm it if it belongs.' }
};
const SF_FEW_THINGS = 3;

// Where each duplet or triplet in one bar starts, in quarter notes, with its first note.
function sfTupletStarts(measure, actual, normal) {
  const starts = [];
  const is = x => x && x.anchor.timeModification?.actualNotes === actual && x.anchor.timeModification?.normalNotes === normal;
  for (const stream of Object.values(sfCollectStreamAnchors(measure))) {
    for (let i = 0; i < stream.length; i++) {
      if (!is(stream[i])) continue;
      const run = [stream[i].anchor];
      while (is(stream[i + 1])) run.push(stream[++i].anchor);
      // A run is several groups: as many as fit, going by its shortest note.
      const group = Math.min(...run.map(e => e.durationQ || Infinity)) * actual;
      const total = run.reduce((sum, e) => sum + (e.durationQ || 0), 0);
      for (let n = 0; n < Math.max(1, Math.round(total / group) || 1); n++) starts.push({ at: (run[0].onsetQ || 0) + n * group, noteId: run[0].id });
    }
  }
  return starts;
}

// Everything there is to ask about, by kind. The same moment in several parts counts once.
// `pages` is a list of { page, model }; a whole score is one entry with no page.
function sfFindSongThings(pages) {
  const found = { triplet: [], duplet: [], clef: [] };
  for (const { page, model } of pages) {
    const seen = new Set();
    const add = (kind, partIndex, measureIndex, at, noteId) => {
      const key = `${kind}:${measureIndex}:${Math.round(at * 1000)}`;
      if (seen.has(key)) return;
      seen.add(key);
      const number = model.parts[partIndex].measures[measureIndex].number || String(measureIndex + 1);
      found[kind].push({ page, partIndex, measureIndex, measureNumber: number, noteId });
    };
    (model?.parts || []).forEach((part, pi) => (part.measures || []).forEach((measure, mi) => {
      for (const t of sfTupletStarts(measure, 3, 2)) add('triplet', pi, mi, t.at, t.noteId);
      for (const t of sfTupletStarts(measure, 2, 3)) add('duplet', pi, mi, t.at, t.noteId);
    }));
    const bars = Math.max(0, ...(model?.parts || []).map(p => (p.measures || []).length));
    for (let mi = 0; mi < bars; mi++) {
      sfGetMeasureClefChanges(model, mi).forEach((c, i) => add('clef', c.partIndex, mi, c.kind === 'mid' ? i + 1 : 0));
    }
  }
  return found;
}

// The next thing to ask about, or undefined. fewOnly: in the editor, skip what the song plainly uses
// and bring back anything deferred with "Review later" during scanning.
function sfNextSongAsk(found, answers, fewOnly) {
  return Object.keys(SF_SONG_ASKS).find(kind => {
    if (!found[kind]?.length) return false;
    const ans = answers?.[kind];
    if (ans === 'yes' || ans === 'no') return false;
    if (!fewOnly) return ans !== 'later';
    return found[kind].length <= SF_FEW_THINGS || ans === 'later';
  });
}

function sfCountPendingSongAsks(found, answers) {
  return Object.keys(SF_SONG_ASKS).filter(kind => {
    if (!found?.[kind]?.length) return false;
    const ans = answers?.[kind];
    return ans !== 'yes' && ans !== 'no';
  }).length;
}

function sfSongAskText(kind, list) {
  const { one, many, ask } = SF_SONG_ASKS[kind];
  const single = list.length === 1;
  const bar = list[0].measureNumber || String((list[0].measureIndex || 0) + 1);
  const where = list[0].page ? `page ${list[0].page}, bar ${bar}` : `bar ${bar}`;
  if (single) return `Found ${one.replace(/^a /, '1 ')} (${where}). ${ask}`;
  return `Found ${list.length} ${many} (first ${list[0].page ? 'on ' : 'in '}${where}). ${ask}`;
}

// What sfAnalyzeFlags adds for each thing the teacher said the song doesn't have.
function sfSongAskFindings(model, answers) {
  const kinds = Object.keys(SF_SONG_ASKS).filter(kind => answers?.[kind] === 'no');
  if (!kinds.length) return [];
  const found = sfFindSongThings([{ model }]);
  return kinds.flatMap(kind => found[kind].map(m => ({
    rule: `unexpected_${kind}`, severity: 'medium', weight: 0.3,
    partIndex: m.partIndex, measureIndex: m.measureIndex, noteId: m.noteId, message: SF_SONG_ASKS[kind].flag
  })));
}

// The question while scanning, then what was answered with a way to change it.
function sfRenderScanAsk(box, found, answers, onAnswer, opts) {
  const kind = sfNextSongAsk(found, answers);
  const answered = Object.keys(SF_SONG_ASKS).filter(k => found[k].length && answers?.[k]);
  const key = `${kind ? kind + found[kind].length : ''}|${answered.map(k => k + answers[k]).join()}`;
  if (box.dataset.sfBatchKey === key && box.innerHTML) return;
  const focused = box.contains(document.activeElement) && document.activeElement.dataset.sfAnswer;
  box.dataset.sfBatchKey = key;
  box.hidden = !kind && !answered.length;
  const list = kind ? found[kind] : [];
  const firstBar = list[0] ? (list[0].measureNumber || String((list[0].measureIndex || 0) + 1)) : '';
  const showBtn = kind && opts?.onShow
    ? `<button type="button" class="sf-btn sf-qc-batch-btn" data-sf-ask-show>Show bar ${sfDefaultEsc(firstBar)}</button>`
    : '';
  box.innerHTML = (kind
    ? `<div class="sf-qc-batch-text">${sfDefaultEsc(sfSongAskText(kind, list))}</div>
      <div class="sf-qc-batch-acts">
        <button type="button" class="sf-btn sf-qc-batch-btn" data-sf-answer="yes">Yes</button>
        <button type="button" class="sf-btn sf-qc-batch-btn" data-sf-answer="no">No, flag them to fix</button>
        <button type="button" class="sf-btn sf-qc-batch-btn" data-sf-answer="later">Review later</button>
        ${showBtn}
      </div>` : '') + answered.map(k => {
    const { many } = SF_SONG_ASKS[k];
    const lbl = answers[k] === 'yes' ? 'keeping them'
      : answers[k] === 'no' ? 'flagging them to fix'
        : 'review later';
    return `<div class="sf-qc-batch-pill"><span>${many[0].toUpperCase()}${many.slice(1)}: ${lbl}</span>
      <button type="button" class="sf-qc-batch-link" data-sf-change="${k}">Change</button></div>`;
  }).join('');
  box.querySelectorAll('[data-sf-answer]').forEach(b => { b.onclick = () => onAnswer(kind, b.dataset.sfAnswer); });
  box.querySelectorAll('[data-sf-change]').forEach(b => { b.onclick = () => onAnswer(b.dataset.sfChange, null); });
  const showEl = box.querySelector('[data-sf-ask-show]');
  if (showEl && opts?.onShow && list.length) {
    let idx = 0;
    showEl.onclick = () => {
      const target = list[idx % list.length];
      idx++;
      opts.onShow(target);
      const next = list[idx % list.length];
      if (list.length > 1 && next) {
        const nextBar = next.measureNumber || String((next.measureIndex || 0) + 1);
        showEl.textContent = `Show bar ${nextBar}`;
      }
    };
  }
  if (focused) box.querySelector(`[data-sf-answer="${focused}"]`)?.focus({ preventScroll: true });
}

// The same question in the editor's own question row, when no line question is waiting there.
function sfRenderEditorAsk(slot, opts) {
  if (!slot || slot.querySelector('[data-sf-line-answer]')) return;
  const found = sfFindSongThings([{ model: opts.model }]);
  const kind = sfNextSongAsk(found, opts.answers, true)
    || Object.keys(SF_SONG_ASKS).find(k => opts.answers?.[k] === 'no' && found[k].length);
  if (!kind) { slot.replaceChildren(); return; }
  const list = found[kind];
  const refused = opts.answers?.[kind] === 'no';
  const text = refused
    ? `${list.length} ${list.length === 1 ? SF_SONG_ASKS[kind].one.slice(2) : SF_SONG_ASKS[kind].many} flagged to fix.`
    : sfSongAskText(kind, list);
  const firstBar = list[0]?.measureNumber || String((list[0]?.measureIndex || 0) + 1);
  slot.hidden = false;
  slot.setAttribute('role', 'group');
  slot.setAttribute('aria-label', 'Question about this scan');
  slot.innerHTML = `<span class="sf-line-ask-text" title="${sfDefaultEsc(text)}">${sfDefaultEsc(text)}</span>
    ${refused
    ? `<button type="button" class="sf-ebtn" data-sf-answer="yes">${list.length === 1 ? 'It belongs' : 'They belong'}</button>`
    : '<button type="button" class="sf-ebtn" data-sf-answer="yes">Yes</button><button type="button" class="sf-ebtn" data-sf-answer="no">No</button>'}
    <button type="button" class="sf-ebtn" data-sf-ask-show>Show bar ${sfDefaultEsc(firstBar)}</button>`;
  slot.querySelectorAll('[data-sf-answer]').forEach(b => { b.onclick = () => opts.onAnswer(kind, b.dataset.sfAnswer); });
  // Each press goes on to the next one.
  slot.querySelector('[data-sf-ask-show]').onclick = () => {
    opts.onShow((list.find(m => m.measureIndex > opts.shown()) || list[0]).measureIndex);
  };
}

if (typeof window !== 'undefined') Object.assign(window, { sfFindSongThings, sfSongAskFindings, sfCountPendingSongAsks, sfRenderScanAsk, sfRenderEditorAsk });
