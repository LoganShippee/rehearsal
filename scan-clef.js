'use strict';
/* Scan & Fix: changing a clef, including the one a piece opens with.

   A change runs from where it is made up to the next printed clef change. A scan with the wrong clef
   has its notes on the right lines with the wrong names, so by default the notes stay on their lines
   and are renamed. Needs scan-model.js (see "How clefs work here" there). */

const SF_CLEF_CHOICES = [
  { id: 'treble', label: 'Treble', sign: 'G', line: 2, octaveChange: 0 },
  { id: 'bass', label: 'Bass', sign: 'F', line: 4, octaveChange: 0 },
  { id: 'treble8', label: 'Treble 8 (tenor)', sign: 'G', line: 2, octaveChange: -1 },
  { id: 'alto', label: 'Alto', sign: 'C', line: 3, octaveChange: 0 },
  { id: 'tenor', label: 'Tenor', sign: 'C', line: 4, octaveChange: 0 }
];

// The note a clef puts on the top line, counted in letter names from C0. null: no pitches (percussion).
function sfClefTopLine(clef) {
  const ref = { G: 4 * 7 + 4, F: 3 * 7 + 3, C: 4 * 7 }[String(clef?.sign || '').toUpperCase()];
  return ref === undefined ? null : ref + 2 * (5 - Number(clef.line)) + 7 * (Number(clef.octaveChange) || 0);
}

// Every note on one staff from a bar on, with its place in the bar and the clef it is read in.
function sfNotesWithClefs(part, staff, fromIndex) {
  const out = [];
  for (let mi = fromIndex; mi < part.measures.length; mi++) {
    const measure = part.measures[mi];
    const changes = sfMidClefSpots(measure).spots
      .map(s => ({ pos: s.pos, clef: s.clefs.filter(c => c.number === staff).pop() }))
      .filter(s => s.clef).sort((a, b) => a.pos - b.pos);
    let pos = 0, start = 0;
    measure.entries.forEach((entry, index) => {
      if (entry.kind === 'backup') pos = Math.max(0, pos - (entry.durationDivs || 0));
      else if (entry.kind === 'forward') pos += entry.durationDivs || 0;
      else if (entry.kind === 'note' || entry.kind === 'rest') {
        if (!entry.isChord) start = pos;
        if (!entry.isChord && !entry.isGrace) pos += entry.durationDivs || 0;
        if ((entry.staff || 1) !== staff) return;
        const at = start;
        const change = changes.filter(c => c.pos <= at).pop();
        out.push({ entry, index, measure, measureIndex: mi, pos: at, clef: change?.clef || _sfGetStaffClef(measure.clefs, staff) });
      }
    });
  }
  return out;
}

// Bars from here on that open with this clef, up to the next printed change on the staff.
function sfClefRun(part, fromIndex, staff, clef) {
  const run = [];
  for (let i = fromIndex; i < part.measures.length; i++) {
    const m = part.measures[i];
    if (!_sfClefsEqual(_sfGetStaffClef(m.clefs, staff), clef)) break;
    run.push(m);
    if (sfMidClefEntries(m.entries, staff).length) break;
  }
  return run;
}

// Where a change really starts: a bar's first note means its barline, and a note right after a printed
// change means that change. Leaves at most one of entryId and noteId.
function sfClefPlace(model, at) {
  const measure = model?.parts?.[at.partIndex]?.measures?.[at.measureIndex];
  const place = { partIndex: at.partIndex, measureIndex: at.measureIndex, staff: Number(at.staff) || 1 };
  if (!measure || at.entryId || !at.noteId) return at.entryId ? { ...place, entryId: at.entryId } : place;
  const note = sfNotesWithClefs({ measures: [measure] }, place.staff, 0).find(n => n.entry.id === at.noteId);
  if (!note || note.pos === 0) return place;
  const spot = sfMidClefSpots(measure).spots.find(s => s.pos === note.pos && s.clefs.some(c => c.number === place.staff));
  return spot ? { ...place, entryId: spot.entry.id } : { ...place, noteId: at.noteId };
}

// Changes a clef. `at` is { partIndex, measureIndex, staff } plus entryId for a printed change partway
// through a bar, or noteId to start at that note. keepNames leaves the note names as they are.
function sfSetClef(model, where, clef, keepNames) {
  const at = sfClefPlace(model, where);
  const part = model?.parts?.[at.partIndex];
  const mi = at.measureIndex, staff = at.staff;
  const measure = part?.measures?.[mi];
  if (!measure || !clef) return { ok: false, changed: false };
  const next = { number: staff, sign: clef.sign, line: clef.line, octaveChange: Number(clef.octaveChange) || 0 };
  const before = sfNotesWithClefs(part, staff, mi);
  const spot = at.entryId ? sfMidClefSpots(measure).spots.find(s => s.entry.id === at.entryId) : null;
  if (at.entryId && !spot) return { ok: false, changed: false };
  const note = at.noteId ? before.find(n => n.entry.id === at.noteId) : null;

  const endBefore = sfClefsAtBarEnd(measure)[staff];
  if (spot || note) {
    if (spot) {
      spot.entry.rawXml = spot.entry.rawXml.replace(/<clef\b[^>]*>[\s\S]*?<\/clef>/gi,
        blk => (_sfParseClefBlock(blk).number === staff ? sfClefXml(next) : blk));
    } else {
      // Ahead of the whole chord and any grace notes that lead into it.
      let index = note.index;
      while (measure.entries[index].isChord) index--;
      while (index > 0 && measure.entries[index - 1].isGrace) index--;
      measure.entries.splice(index, 0, {
        id: sfNextEntryId(at.partIndex, mi, measure), kind: 'other', tag: 'attributes',
        partIndex: at.partIndex, measureIndex: mi, rawXml: `<attributes>${sfClefXml(next)}</attributes>`
      });
      sfRecalcMeasureOnsets(measure);
    }
    const endAfter = sfClefsAtBarEnd(measure)[staff];
    if (!_sfClefsEqual(endBefore, endAfter)) {
      for (const m of sfClefRun(part, mi + 1, staff, endBefore)) _sfSetStaffClef(m, staff, endAfter);
    }
  } else {
    const run = sfClefRun(part, mi, staff, _sfGetStaffClef(measure.clefs, staff));
    // A change printed at the very end of the bar before belongs to this barline: this one replaces it.
    const prev = part.measures[mi - 1];
    for (const t of prev ? sfTrailingClefEntries(prev) : []) {
      if (t.clefs.some(c => c.number === staff)) sfRemoveMeasureClef(model, { partIndex: at.partIndex, measureIndex: mi - 1, staff, kind: 'mid', entryId: t.entry.id });
    }
    for (const m of run) _sfSetStaffClef(m, staff, next);
  }
  sfDropRepeatedClefs(model, at.partIndex, mi, staff);

  const after = sfNotesWithClefs(part, staff, mi);
  const moved = keepNames ? 0 : sfRenameForClefs(model, at.partIndex, before, after);
  part.measures.forEach((m, i) => { m.hasClefAttr = sfNewClefs(m, part.measures[i - 1]).length > 0; });
  const clefMoved = before.some((n, i) => !_sfClefsEqual(n.clef, after[i].clef));
  return { ok: true, changed: clefMoved || !_sfClefsEqual(endBefore, sfClefsAtBarEnd(measure)[staff]), renamed: moved };
}

// A change to the clef already in force prints nothing useful, so it goes.
function sfDropRepeatedClefs(model, partIndex, fromIndex, staff) {
  const measures = model.parts[partIndex].measures;
  for (let i = fromIndex; i < measures.length; i++) {
    const spots = sfMidClefSpots(measures[i]).spots.filter(s => s.clefs.some(c => c.number === staff));
    let now = _sfGetStaffClef(measures[i].clefs, staff);
    for (const s of spots) {
      const clef = s.clefs.filter(c => c.number === staff).pop();
      if (_sfClefsEqual(now, clef)) sfRemoveMeasureClef(model, { partIndex, measureIndex: i, staff, kind: 'mid', entryId: s.entry.id });
      now = clef;
    }
    if (spots.length) return;   // past here the clefs are as they were
  }
}

// Keeps each note on its line and gives it the name that line has in its new clef.
function sfRenameForClefs(model, partIndex, before, after) {
  const part = model.parts[partIndex];
  const moves = after.map((n, i) => {
    const from = sfClefTopLine(before[i].clef), to = sfClefTopLine(n.clef);
    return from === null || to === null || n.entry.kind !== 'note' || !n.entry.step || !isFinite(n.entry.octave) ? 0 : to - from;
  });
  const ties = after.map((n, i) => (moves[i] ? sfSnapshotTiePartners(model, sfFindEntry(model, n.entry.id)) : null));
  const held = {};
  let count = 0;
  after.forEach(({ entry: e, index, measure }, i) => {
    if (e.kind !== 'note' || !e.step) return;
    if (moves[i]) {
      const at = e.octave * 7 + SF_STEPS.indexOf(e.step) + moves[i];
      e.octave = Math.floor(at / 7);
      e.step = SF_STEPS[((at % 7) + 7) % 7];
      const tied = (e.ties || []).includes('stop') ? held[e.step + e.octave] : undefined;
      // A printed sharp, flat or natural stays printed. Otherwise the key and the bar so far decide.
      if (!e.accidental) e.alter = tied !== undefined ? tied : sfPriorActiveAlter(measure, index, e.staff, e.step, e.octave);
      e.midi = sfPitchToMidi(e.step, e.octave, e.alter || 0);
      e.soundingMidi = e.midi === null ? null : e.midi + sfTransposeSemis(measure.activeTranspose || part.transpose);
      count++;
    }
    if ((e.ties || []).includes('start')) held[e.step + e.octave] = e.alter || 0;
  });
  ties.forEach((partners, i) => { if (partners) sfBreakInvalidTiesAfterPitchChange(after[i].entry, partners); });
  return count;
}

// The clef in force where a change would start, to mark it in the menu.
function sfClefAt(model, at) {
  const part = model?.parts?.[at.partIndex];
  const measure = part?.measures?.[at.measureIndex];
  if (!measure) return null;
  const staff = Number(at.staff) || 1;
  if (at.entryId) {
    const spot = sfMidClefSpots(measure).spots.find(s => s.entry.id === at.entryId);
    return spot?.clefs.filter(c => c.number === staff).pop() || null;
  }
  if (at.noteId) {
    const note = sfNotesWithClefs({ measures: [measure] }, staff, 0).find(n => n.entry.id === at.noteId);
    if (note) return note.clef;
  }
  return _sfGetStaffClef(measure.clefs, staff);
}

function sfClefPopHtml(model, at, where, esc) {
  const now = sfClefAt(model, at);
  const canRemove = !at.noteId && sfGetMeasureClefChanges(model, at.measureIndex)
    .some(c => c.partIndex === at.partIndex && c.staff === at.staff && (at.entryId ? c.entryId === at.entryId : c.kind === 'attr'));
  return `
    <div class="sf-meter-head">Clef · ${esc(where)}</div>
    <div class="sf-clef-grid">
      ${SF_CLEF_CHOICES.map(c => `<button type="button" class="sf-ebtn ${_sfClefsEqual(now, c) ? 'on' : ''}" data-sf-clef="${c.id}">${c.label}</button>`).join('')}
    </div>
    <label class="sf-meter-scope"><input type="checkbox" id="sf-clef-lines" checked> Keep notes on their lines (their names change)</label>
    <p class="sf-clef-note">Lasts until the next clef change on this staff.</p>
    ${canRemove ? '<button type="button" class="sf-btn sf-btn-danger sf-meter-rem" id="sf-clef-remove">Remove change</button>' : ''}`;
}

if (typeof window !== 'undefined') Object.assign(window, { SF_CLEF_CHOICES, sfSetClef, sfClefPlace, sfClefAt, sfClefPopHtml });
