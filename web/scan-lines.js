'use strict';
// Scan & Fix: which printed line is the singers and which is the instrument.
//
// A choir score can print the instrument on the top line for a few bars and the singers there again on
// the next page. The scan files lines by their place on the page, so a part can end up half singers,
// half instrument. These helpers move a run of bars between two parts, ask the teacher about the runs
// the scan was unsure of, and let the teacher correct any bars by hand.
//
// Every bar remembers where its music was scanned from (sourcePartIndex, sourceMeasureIndex), because
// lyric matching looks the words up on the original page.

const SF_LINE_ROLES = { voice: 'Singers', instrument: 'Instrument', percussion: 'Percussion' };
const SF_LINE_ORDINALS = ['top', 'second', 'third', 'fourth', 'fifth', 'sixth'];
// Every name the scan service can give a part (_INSTRUMENTS and _PERCUSSION in tools/omr-service/homr_merge.py).
const SF_LINE_INSTRUMENT_RE = new RegExp('\\b(instrument|obbligato|flute|piccolo|fife|recorder|whistle|oboe|clarinet|bassoon|' +
  'saxophone|sax|trumpet|horn|trombone|tuba|violin|fiddle|viola|cello|violoncello|contrabass|guitar|ukulele|harp|' +
  'glockenspiel|xylophone|marimba|metallophone|vibraphone|handbell|chime)(e?s)?\\b', 'i');
const SF_LINE_PERCUSSION_RE = new RegExp('\\b(percussion|drum|tambourine|triangle|conga|bongo|djembe|shaker|maraca|clave|' +
  'wood ?block|cymbal|cowbell|g[u\u00fc]iro|caj[o\u00f3]n|(hand )?clap|stomp|snap)(e?s)?\\b', 'i');

function sfLineIsSingle(part) {
  return !!part && (part.staves || 1) === 1;
}

// What the part's name says it is, or null for names like "Part 2" that say nothing. Instrument words
// come first: "Alto Recorder" and "Bass Drum" are not singers.
function sfLineNamedRole(part) {
  const name = String((part && part.name) || '');
  if (SF_LINE_INSTRUMENT_RE.test(name)) return 'instrument';
  if (SF_LINE_PERCUSSION_RE.test(name)) return 'percussion';
  if (typeof sfDetectChoirPart === 'function' && sfDetectChoirPart(name)) return 'voice';
  if (typeof SF_NON_CHOIR_PART_RE !== 'undefined' && SF_NON_CHOIR_PART_RE.test(name)) return 'instrument';
  return null;
}

// Parts that may trade bars with each other: one staff each, and not the accompaniment.
function sfLineParts(model) {
  const out = [];
  ((model && model.parts) || []).forEach((part, index) => {
    if (sfLineIsSingle(part) && !/\b(piano|pno|keyboard|organ|accomp|reduction)/i.test(String(part.name || ''))) out.push(index);
  });
  return out;
}

function sfBarHasNotes(measure) {
  return ((measure && measure.entries) || []).some(e => e.kind === 'note');
}

function sfBarSourcePart(measure, partIndex) {
  return Number.isInteger(measure.sourcePartIndex) ? measure.sourcePartIndex : partIndex;
}

// For the lyric matcher: the scanned part each bar's music came from, or null for bars added since.
function sfLineSourceParts(model) {
  return ((model && model.parts) || []).map((part, pi) =>
    (part.measures || []).map(bar => bar.sourceMeasureIndex == null ? null : sfBarSourcePart(bar, pi)));
}

// ---------- Moving bars between two parts

// Things that belong to the bar rather than to the line: barlines, tempo, page breaks, D.C. and Coda.
function sfStaysWithBar(entry) {
  return sfIsStructuralEntry(entry) || _sfDetectRoadmapKindsInEntry(entry).length > 0;
}

// Puts another line's music into this bar, around the barlines and tempo marks that stay.
function sfFitLineIntoBar(stay, music) {
  const out = music.slice();
  const closing = stay.filter(e => e.tag === 'barline' && !/location="(left|middle)"/.test(e.rawXml || ''));
  const rest = stay.filter(e => !closing.includes(e));
  // Later ones first, so an earlier insert does not shift the place found for the next.
  for (const e of rest.reverse()) {
    const at = Number(e.onsetQ) || 0;
    let index = 0;
    if (at > 0.001) {
      index = out.findIndex(x => x.kind === 'backup' || (Number(x.onsetQ) || 0) >= at - 0.001);
      if (index < 0) index = out.length;
    }
    out.splice(index, 0, e);
  }
  return out.concat(closing);
}

const sfSameSetting = (x, y) => JSON.stringify(x || null) === JSON.stringify(y || null);

// Marks with a start and an end: some sit on notes, some are directions of their own.
const SF_PAIRED_MARK_RE = /<(slur|glissando|slide|wavy-line|wedge|octave-shift|pedal|dashes|bracket)\b[^>]*>/g;
const sfMarkSource = entry => entry.kind === 'other' ? 'rawXml' : 'extraXml';

// Paired marks with one end in bars that move and the other in music that stays, each as a list of
// { entry, tag, number }. Marks that had no partner to begin with are left as they were.
function sfMarksAcrossEdge(part, start, end) {
  const open = [], out = [];
  part.measures.forEach((measure, mi) => {
    const inTimeOrder = measure.entries.map((entry, i) => ({ entry, i }))
      .sort((x, y) => (x.entry.onsetQ || 0) - (y.entry.onsetQ || 0) || x.i - y.i);
    for (const { entry } of inTimeOrder) {
      const moves = mi >= start && mi <= end && !sfStaysWithBar(entry);
      const marks = [...String(entry[sfMarkSource(entry)] || '').matchAll(SF_PAIRED_MARK_RE)].map(m => ({
        entry, moves, tag: m[1], voice: entry.voice,
        number: (/\bnumber="(\d+)"/.exec(m[0]) || [, '1'])[1], type: (/\btype="([^"]+)"/.exec(m[0]) || [, ''])[1]
      }));
      const partnerAt = mark => {
        const same = open.filter(o => o[0].tag === mark.tag && o[0].number === mark.number);
        return open.indexOf(same.find(o => o[0].voice === mark.voice) || same[0]);
      };
      // One note can end a slur and start the next, so ends come first.
      for (const mark of marks.filter(m => /^(stop|discontinue)$/.test(m.type))) {
        const at = partnerAt(mark);
        if (at < 0) continue;
        const span = open.splice(at, 1)[0].concat(mark);
        if (span.some(m => m.moves !== span[0].moves)) out.push(span);
      }
      for (const mark of marks.filter(m => !/^(stop|discontinue)$/.test(m.type))) {
        const at = partnerAt(mark);
        if (/^(continue|change|resume)$/.test(mark.type)) { if (at >= 0) open[at].push(mark); continue; }
        if (at >= 0 && open[at][0].voice === mark.voice) open.splice(at, 1);
        open.push([mark]);
      }
    }
  });
  return out;
}

function sfDropMark(part, mark) {
  const key = sfMarkSource(mark.entry);
  const all = new RegExp(`<${mark.tag}\\b[^>]*?(/>|>[^<]*</${mark.tag}>)`, 'g');
  let xml = String(mark.entry[key] || '').replace(all, s =>
    (/\bnumber="(\d+)"/.exec(s) || [, '1'])[1] === mark.number && (/\btype="([^"]+)"/.exec(s) || [, ''])[1] === mark.type ? '' : s);
  for (const wrap of ['ornaments', 'notations', 'direction-type']) xml = xml.replace(new RegExp(`<${wrap}\\b[^>]*>\\s*</${wrap}>`, 'g'), '');
  mark.entry[key] = xml;
  // A direction that was only this mark has nothing left to show.
  if (mark.entry.tag === 'direction' && !/<direction-type\b/.test(xml)) {
    for (const measure of part.measures) measure.entries = measure.entries.filter(e => e !== mark.entry);
  }
}

// Ties between a bar inside the run and one outside it.
function sfTiesAcrossEdge(part, start, end) {
  const out = [];
  for (const [mi, dir] of [[start, -1], [end, 1]]) {
    if (!part.measures[mi + dir]) continue;
    for (const note of part.measures[mi].entries) {
      const partner = note.kind === 'note' && _sfTiedNote(part, mi, note, dir);
      if (partner && !part.measures[mi].entries.includes(partner)) out.push(dir > 0 ? [note, partner] : [partner, note]);
    }
  }
  return out;
}

// Clefs travel with the notes, as printed. Bars with no notes keep the clef already in force, so an
// empty stretch never prints a clef change. A percussion clef belongs to its own line and never moves.
function sfCarryClefs(A, B, start, end) {
  const old = [A, B].map(bars => bars.slice(start, end + 1).map(m => m.clefs));
  const drum = clefs => (clefs || []).some(c => /percussion|TAB|none/i.test(c.sign || ''));
  const near = [A, B].flatMap(bars => bars.slice(Math.max(0, start - 1), end + 2).map(m => m.clefs)
    .concat(start === 0 && bars[0].openingClefs ? [bars[0].openingClefs] : []));
  if (near.every(clefs => sfSameSetting(clefs, near[0]))) return;
  [A, B].forEach((bars, side) => {
    const other = side ? A : B;
    for (let mi = start; mi <= end; mi++) {
      if (mi === 0) bars[0].openingClefs = bars[0].openingClefs || old[side][0];   // to go back to if it empties again
      if (drum(old[0][mi - start]) || drum(old[1][mi - start])) continue;
      if (sfBarHasNotes(bars[mi])) bars[mi].clefs = old[1 - side][mi - start];
      else if (sfBarHasNotes(other[mi])) bars[mi].clefs = JSON.parse(JSON.stringify(mi ? bars[mi - 1].clefs : bars[0].openingClefs));
    }
    for (let mi = start; mi <= Math.min(end + 1, bars.length - 1); mi++) {
      bars[mi].hasClefAttr = mi === 0 || !sfSameSetting(bars[mi].clefs, bars[mi - 1].clefs);
    }
  });
}

// Rewrites notes that have moved to a part with another transposition, so they sound the same there.
// Each part keeps its own key. Moving every note the same way round the circle of fifths keeps the
// spelling right: a raised 7th stays a raised 7th.
function sfRespellMovedNotes(measure, from) {
  const newSemis = sfTransposeSemis(measure.activeTranspose);
  const semis = sfTransposeSemis(from.transpose) - newSemis;
  const newFifths = (measure.key && measure.key.fifths) || 0;
  const keyMove = newFifths - from.fifths;
  if (!semis && !keyMove) return;
  // Follow the two keys if they fit the transposition; if the scan misread one, take the shortest way.
  let move = (((semis * 7) % 12) + 12) % 12;
  if ((move - keyMove) % 12 === 0) move = keyMove;
  else if (move > 6) move -= 12;
  const circle = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];

  measure.entries.forEach((e, i) => {
    if (e.kind !== 'note' || !e.step || !isFinite(e.octave)) return;
    if (e.isUnpitched) {   // only a place on the staff
      e.soundingMidi = e.midi === null ? null : e.midi + newSemis;
      return;
    }
    if (semis) {
      const target = sfPitchToMidi(e.step, e.octave, e.alter) + semis;
      const place = circle.indexOf(e.step) + 7 * (e.alter || 0) + move;
      const alter = Math.floor(place / 7), step = circle[((place % 7) + 7) % 7];
      const spelled = Math.abs(alter) <= 2
        ? { step, alter, octave: Math.round((target - alter - sfPitchToMidi(step, 0, 0)) / 12) }
        : sfSpellMidi(target, newFifths);
      Object.assign(e, spelled, { midi: target, soundingMidi: target + newSemis });
      if (e.accidental) e.accidental = sfAlterToAccidental(e.alter);
    }
    // The two keys do not match up, so a note may need an accidental it did not need before.
    if (move !== keyMove && !e.accidental && (e.alter || 0) !== sfPriorActiveAlter(measure, i, e.staff, e.step, e.octave)) {
      e.accidental = sfAlterToAccidental(e.alter || 0);
    }
  });
}

// Trades bars start–end (0-based, inclusive) between two one-staff parts. Changes the model given.
function sfSwapLineBars(model, a, b, start, end) {
  const pa = model && model.parts && model.parts[a], pb = model && model.parts && model.parts[b];
  if (a === b || !sfLineIsSingle(pa) || !sfLineIsSingle(pb)) return { ok: false, changed: false };
  if (!(start >= 0 && end >= start && end < pa.measures.length && end < pb.measures.length)) return { ok: false, changed: false };

  const ties = [...sfTiesAcrossEdge(pa, start, end), ...sfTiesAcrossEdge(pb, start, end)];
  const marks = [pa, pb].map(part => sfMarksAcrossEdge(part, start, end).flat());
  for (let mi = start; mi <= end; mi++) {
    const ma = pa.measures[mi], mb = pb.measures[mi];
    const [stayA, musicA] = [ma.entries.filter(sfStaysWithBar), ma.entries.filter(e => !sfStaysWithBar(e))];
    const [stayB, musicB] = [mb.entries.filter(sfStaysWithBar), mb.entries.filter(e => !sfStaysWithBar(e))];
    ma.entries = sfFitLineIntoBar(stayA, musicB);
    mb.entries = sfFitLineIntoBar(stayB, musicA);
    [ma.divisions, mb.divisions] = [mb.divisions, ma.divisions];   // note lengths are counted in these
    [ma.linePartId, mb.linePartId] = [mb.linePartId || pb.id, ma.linePartId || pa.id];
    [ma.sourcePartIndex, mb.sourcePartIndex] = [sfBarSourcePart(mb, b), sfBarSourcePart(ma, a)];
    [ma.sourceMeasureIndex, mb.sourceMeasureIndex] = [mb.sourceMeasureIndex ?? null, ma.sourceMeasureIndex ?? null];
  }
  sfCarryClefs(pa.measures, pb.measures, start, end);
  for (let mi = start; mi <= end; mi++) {
    const writing = [pa, pb].map(part => part.measures[mi]).map(m => ({ transpose: m.activeTranspose, fifths: (m.key && m.key.fifths) || 0 }));
    sfRespellMovedNotes(pa.measures[mi], writing[1]);
    sfRespellMovedNotes(pb.measures[mi], writing[0]);
    sfRecalcMeasureOnsets(pa.measures[mi]);
    sfRecalcMeasureOnsets(pb.measures[mi]);
  }
  // The two ends are in different parts now. Left alone, each would hang off into the wrong line.
  for (const [from, to] of ties) {
    sfRemoveTieType(from, 'start');
    sfRemoveTieType(to, 'stop');
  }
  for (const mark of marks.flat()) {
    sfDropMark(pa, mark);
    sfDropMark(pb, mark);
  }
  sfReindexModelParts(model);
  return { ok: true, changed: true };
}

// ---------- Which part is the singers' and which the instrument's

// How many of these bars a part plays in.
function sfBusyBars(model, partIndex, start, end) {
  return model.parts[partIndex].measures.slice(start, end + 1).filter(sfBarHasNotes).length;
}

// The part these bars belong in if they are "voice", "instrument" or "percussion"; null if there is none.
function sfLineTarget(model, partIndex, role, start, end) {
  const parts = sfLineParts(model);
  if (!parts.includes(partIndex) || parts.length < 2) return null;
  const named = pi => sfLineNamedRole(model.parts[pi]);
  const weight = pi => model.parts[pi].measures.reduce((n, m) => n + (sfBarHasNotes(m) ? 1 : 0) +
    (m.entries.some(e => e.lyrics && e.lyrics.length) ? 1 : 0), 0);
  let instruments = parts.filter(pi => named(pi) === 'instrument');
  const percussion = parts.filter(pi => named(pi) === 'percussion');
  if (!instruments.length && !percussion.length) {
    // Older scans call every line "Voice 1", "Voice 2". The instrument's is then the one that is nearly
    // empty, but never a part with a real voice name such as Alto.
    const quietFirst = parts.slice().sort((x, y) => weight(x) - weight(y) || y - x);
    const nameless = /^\s*((voice|part)\s*\d*)?\s*$/i.test(String(model.parts[quietFirst[0]].name || ''));
    if (nameless && weight(quietFirst[0]) * 2 < weight(quietFirst[1])) instruments = [quietFirst[0]];
  }
  const fits = role === 'instrument' ? instruments : role === 'percussion' ? percussion
    : parts.filter(pi => !instruments.includes(pi) && !percussion.includes(pi));
  if (!fits.length || !(instruments.length + percussion.length)) return null;
  if (fits.includes(partIndex)) return partIndex;
  return fits.slice().sort((x, y) => sfBusyBars(model, x, start, end) - sfBusyBars(model, y, start, end) ||
    Math.abs(x - partIndex) - Math.abs(y - partIndex))[0];
}

const SF_LINE_WHOSE = { voice: 'singers’', instrument: 'instrument', percussion: 'percussion' };

// "This line is: Singers / Instrument / Percussion" for the chosen bars. Changes the model given.
function sfSetLineRole(model, partIndex, start, end, role) {
  const target = SF_LINE_ROLES[role] ? sfLineTarget(model, partIndex, role, start, end) : null;
  if (target === null) {
    return { ok: false, changed: false, message: `This score has no separate ${SF_LINE_WHOSE[role] || 'other'} line to move these bars to.` };
  }
  if (target === partIndex) {
    return { ok: true, changed: false, message: `These bars are already on the ${SF_LINE_WHOSE[role]} line.` };
  }
  const result = sfSwapLineBars(model, partIndex, target, start, end);
  if (result.ok) {
    for (const pi of [partIndex, target]) model.parts[pi].measures.slice(start, end + 1).forEach(bar => { bar.lineSetByHand = true; });
  }
  return Object.assign(result, { partIndex: target });
}

// ---------- Questions from the scan

// Where a scanned run of bars is now. Bars may have been added, removed or moved since the scan.
function sfFindScannedBars(model, sourcePart, startBar, endBar) {
  let found = null;
  model.parts.forEach((part, pi) => part.measures.forEach((bar, mi) => {
    if (bar.sourceMeasureIndex == null || bar.sourceMeasureIndex < startBar || bar.sourceMeasureIndex > endBar) return;
    if (sfBarSourcePart(bar, pi) !== sourcePart) return;
    if (!found) found = { partIndex: pi, start: mi, end: mi, split: false };
    if (found.partIndex !== pi) found.split = true;
    else found.end = mi;
  }));
  return found && !found.split ? found : null;
}

const sfLineKey = q => [q.startBar, q.endBar, q.partIndex].join(':');
const sfOtherRole = q => q.kind === 'percussion' ? 'percussion' : 'instrument';

// Whether these bars are still in the part the scan put them in.
function sfBarsUnmoved(model, here) {
  const part = model.parts[here.partIndex];
  return part.measures.slice(here.start, here.end + 1).every(bar => !bar.lineSetByHand && (bar.linePartId || part.id) === part.id);
}

// Where the line goes if the scan guessed wrong: a part of the right kind that is resting in these bars,
// so no other line is disturbed. Only when there is none does it trade with the part the scan suggested.
function sfQuestionTarget(model, question, here) {
  const wanted = question.guess === 'voice' ? sfOtherRole(question) : 'voice';
  const suggested = model.parts.findIndex((part, pi) => part.measures.some(bar =>
    bar.sourceMeasureIndex != null && sfBarSourcePart(bar, pi) === question.otherPartIndex && (bar.linePartId || part.id) === part.id));
  if (suggested < 0 || suggested === here.partIndex || !sfLineIsSingle(model.parts[suggested])) return null;
  const free = sfLineParts(model).filter(pi => pi !== here.partIndex && !sfBusyBars(model, pi, here.start, here.end) &&
    (pi === suggested || sfLineNamedRole(model.parts[pi]) === wanted));
  return free.sort((x, y) => Math.abs(x - suggested) - Math.abs(y - suggested))[0] ?? suggested;
}

// Questions still to ask. Answers are kept in the model itself, so one Undo brings the question back.
function sfPendingLineQuestions(model, questions) {
  if (!model || !Array.isArray(questions)) return [];
  const answered = new Set((model.lineAnswers || []).map(a => a.key));
  return questions.filter(q => {
    if (!q || !SF_LINE_ROLES[q.guess] || answered.has(sfLineKey(q))) return false;
    const here = sfFindScannedBars(model, q.partIndex, q.startBar, q.endBar);
    return !!here && sfBarsUnmoved(model, here) && sfQuestionTarget(model, q, here) !== null;
  });
}

// The scan has already put the line where its guess says, so only the other answer moves bars.
function sfAnswerLineQuestion(model, question, role) {
  const here = sfFindScannedBars(model, question.partIndex, question.startBar, question.endBar);
  if (!here || !SF_LINE_ROLES[role]) return { ok: false, changed: false };
  const moved = (role === 'voice') !== (question.guess === 'voice');
  if (moved) {
    const target = sfQuestionTarget(model, question, here);
    if (target === null || !sfSwapLineBars(model, here.partIndex, target, here.start, here.end).ok) return { ok: false, changed: false };
  }
  model.lineAnswers = (model.lineAnswers || []).concat({ key: sfLineKey(question), role });
  return { ok: true, changed: true, moved, measureIndex: here.start };
}

function sfLineQuestionText(model, question) {
  const here = sfFindScannedBars(model, question.partIndex, question.startBar, question.endBar);
  const bars = model.parts[here.partIndex].measures;
  const from = bars[here.start].number, to = bars[here.end].number;
  const where = from === to ? `Bar ${from}` : `Bars ${from}–${to}`;
  const line = SF_LINE_ORDINALS[question.lineIndex];
  return `${where}: is ${line ? `the ${line} line` : 'this line'} singers or ${sfOtherRole(question) === 'percussion' ? 'percussion' : 'the instrument'}?`;
}

// Shows the next question in a slot beside the "Digital score" title, off the music. The slot keeps its
// height after the last answer, so the score never moves.
function sfRenderLineQuestion(slot, opts) {
  if (!slot) return;
  const pending = sfPendingLineQuestions(opts.model, opts.questions);
  const hadFocus = slot.contains(document.activeElement);
  if (!pending.length) {
    slot.replaceChildren();
    return;
  }
  const question = pending[0];
  slot.hidden = false;
  slot.setAttribute('role', 'group');
  slot.setAttribute('aria-label', 'Question about this scan');
  slot.innerHTML = `<span class="sf-line-ask-text" title="${sfDefaultEsc(sfLineQuestionText(opts.model, question))}">${sfDefaultEsc(sfLineQuestionText(opts.model, question))}</span>
    ${['voice', sfOtherRole(question)].map(role => `<button type="button" class="sf-ebtn" data-sf-line-answer="${role}">${SF_LINE_ROLES[role]}</button>`).join('')}
    ${opts.onShow ? '<button type="button" class="sf-ebtn" data-sf-line-show>Show me</button>' : ''}`;
  slot.querySelectorAll('[data-sf-line-answer]').forEach(btn => {
    btn.onclick = () => opts.onAnswer(question, btn.dataset.sfLineAnswer);
  });
  const show = slot.querySelector('[data-sf-line-show]');
  if (show) show.onclick = () => opts.onShow(sfFindScannedBars(opts.model, question.partIndex, question.startBar, question.endBar));
  if (hadFocus) slot.querySelector('button').focus({ preventScroll: true });
  slot.style.minHeight = `${Math.max(slot.offsetHeight, parseFloat(slot.style.minHeight) || 0)}px`;
}

// The Bar menu's section, or nothing when there is no second line these bars could belong to.
function sfLineMenuHtml(model, partIndex, start, end) {
  const roles = Object.keys(SF_LINE_ROLES).filter(role => sfLineTarget(model, partIndex, role, start, end) !== null);
  if (roles.length < 2) return '';
  const from = model.parts[partIndex].measures[start].number, to = model.parts[partIndex].measures[end].number;
  return `<div class="sf-pop-divider"></div>
    <div class="sf-bar-pop-sec">
      <div class="sf-bar-pop-lbl">${sfDefaultEsc(start === end ? `In bar ${from}` : `In bars ${from}–${to}`)}, this line is</div>
      <div class="sf-bar-pop-acts">
        ${roles.map(role => `<button type="button" class="sf-ebtn" data-sf-line-role="${role}">${SF_LINE_ROLES[role]}</button>`).join('')}
      </div>
    </div>`;
}
