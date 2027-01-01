'use strict';

// MuseScore-style note input, chord stacking, entry removal, and forward-gap helpers
// extracted from web/scan-model.js. Loaded before web/scan-model.js via SCAN_FIX_FILES.

// ---------- MuseScore-Style Note Input & Chord Stacking
function sfStaffStepToPitch(clefSign, clefLine, stepsFromTopLine, keyFifths, accidentalOverride) {
  const sign = String(clefSign || 'G').toUpperCase();
  const line = parseInt(clefLine || (sign === 'F' ? 4 : sign === 'C' ? 3 : 2), 10);
  let topIdx = 5 * 7 + 3; // Treble G2: F5
  if (sign === 'F') topIdx = 3 * 7 + 5; // Bass F4: A3
  else if (sign === 'C' && line === 4) topIdx = 4 * 7 + 2; // Tenor C4: E4
  else if (sign === 'C') topIdx = 4 * 7 + 4; // Alto C3: G4

  const idx = Math.max(0, Math.min(9 * 7 + 4, topIdx - Math.round(Number(stepsFromTopLine) || 0)));
  const octave = Math.floor(idx / 7);
  const step = SF_STEPS[((idx % 7) + 7) % 7];

  let alter;
  let accidental = null;
  if (accidentalOverride === 'sharp') {
    alter = 1;
    accidental = 'sharp';
  } else if (accidentalOverride === 'flat') {
    alter = -1;
    accidental = 'flat';
  } else if (accidentalOverride === 'natural') {
    alter = 0;
    accidental = 'natural';
  } else {
    alter = sfKeyAlterForStep(keyFifths || 0, step);
  }

  const midi = sfPitchToMidi(step, octave, alter);
  const accGlyph = alter === 1 ? '♯' : (alter === -1 ? '♭' : '');
  return {
    step,
    octave,
    alter,
    accidental,
    midi,
    label: step + accGlyph + octave
  };
}

function sfDecomposeRestDivs(remDivs, divisions) {
  const units = [
    { type: 'whole',   dots: 0, q: 4 },
    { type: 'half',    dots: 1, q: 3 },
    { type: 'half',    dots: 0, q: 2 },
    { type: 'quarter', dots: 1, q: 1.5 },
    { type: 'quarter', dots: 0, q: 1 },
    { type: 'eighth',  dots: 1, q: 0.75 },
    { type: 'eighth',  dots: 0, q: 0.5 },
    { type: '16th',    dots: 1, q: 0.375 },
    { type: '16th',    dots: 0, q: 0.25 }
  ];
  const out = [];
  let left = Math.round(remDivs);
  for (const u of units) {
    const uDivs = Math.round(u.q * divisions);
    if (uDivs <= 0) continue;
    while (left >= uDivs) {
      out.push({ type: u.type, dots: u.dots, durationDivs: uDivs, durationQ: u.q });
      left -= uDivs;
    }
  }
  if (left > 0) {
    out.push({
      type: sfInferBaseTypeFromQ(left / divisions, 0),
      dots: 0,
      durationDivs: left,
      durationQ: left / divisions
    });
  }
  return out;
}

// Balance a Score Entry edit against the adjacent silence in this voice.
// The caller edits a copy so it can discard the whole edit if it doesn't fit.
function sfFitScoreEntry(model, entry, before, adjustRests) {
  const { partIndex, measureIndex, staff, voice } = entry;
  const found = sfFindEntry(model, entry.id);
  if (!found || !before) return false;
  const { measure, entryIndex } = found;
  const read = () => sfMeasureVoiceSum(model, partIndex, measureIndex, staff, voice);
  const limit = before.pickup ? before.sumQ : before.expectedQ;
  const delta = Math.round((read().occupiedQ - before.occupiedQ) * measure.divisions);
  if (adjustRests && delta !== 0) {
    const group = sfCollectChordGroup(measure, entryIndex);
    const at = measure.entries.indexOf(group[group.length - 1]) + 1;
    let remove = 0;
    let remainder = -delta;
    let remainingGap = null;
    if (delta > 0) {
      while (remainder < 0) {
        const silence = measure.entries[at + remove];
        const timedGap = silence?.kind === 'forward' && silence.voice && silence.staff;
        if ((!timedGap && silence?.kind !== 'rest') || silence.isGrace || silence.timeModification ||
          (silence.staff || 1) !== (staff || 1) || String(silence.voice || '1') !== String(voice || '1')) break;
        remainder += silence.durationDivs;
        if (timedGap && remainder > 0) remainingGap = { ...silence, durationDivs: remainder };
        remove++;
      }
    }
    if (remove || (remainder > 0 && before.sumQ <= limit + 0.01)) {
      const rests = remainingGap ? [] : sfDecomposeRestDivs(remainder, measure.divisions);
      const firstId = sfNextEntryId(partIndex, measureIndex, measure);
      const ordinal = Number(firstId.split('_e').pop());
      const replacement = rests.map((rest, i) => sfMakeEntry({
        ...rest, id: `p${partIndex}_m${measureIndex}_e${ordinal + i}`, kind: 'rest',
        partIndex, measureIndex, staff, voice
      }));
      if (remainingGap) replacement.push(remainingGap);
      measure.entries.splice(at, remove, ...replacement);
      sfRecalcMeasureOnsets(measure);
    }
  }
  const after = read();
  return after.sumQ <= Math.max(limit, before.sumQ) + 0.01 &&
    (!before.complete || after.complete);
}

// Cuts a rest or gap at a beat, so a note can start partway through it. The entry keeps the later part.
// Returns how many entries were added before it, or -1 if it can't be cut there.
function sfSplitSilenceAt(measure, entry, atQ) {
  const raw = (atQ - (Number(entry.onsetQ) || 0)) * measure.divisions;
  if (Math.abs(raw) < 0.01) return 0;
  // The beat can come from another part that counts in smaller steps than this bar does.
  const scale = [1, 2, 3, 4, 6, 8, 12].find(n => Math.abs(raw * n - Math.round(raw * n)) < 0.02);
  const first = Math.round(raw * scale);
  if (!scale || first <= 0 || first >= entry.durationDivs * scale || entry.timeModification) return -1;
  if (scale > 1) _sfScaleDivisions(measure, scale);
  const { partIndex, measureIndex, staff, voice } = entry;
  const before = entry.kind === 'forward'
    ? [sfMakeEntry({ kind: 'forward', partIndex, measureIndex, staff, voice, durationDivs: first, isGap: entry.isGap })]
    : sfDecomposeRestDivs(first, measure.divisions).map(r => sfMakeEntry({ ...r, kind: 'rest', partIndex, measureIndex, staff, voice }));
  measure.entries.splice(measure.entries.indexOf(entry), 0, ...before);
  entry.durationDivs -= first;
  entry.durationQ = entry.durationDivs / measure.divisions;
  entry.measureRest = false;
  return before.length;
}

// atQ: the beat (in quarters from the start of the bar) to start at, inside the target rest or gap.
function sfPlaceNoteAt(model, opts) {
  const o = opts || {};
  const pi = o.partIndex != null ? o.partIndex : 0;
  const mi = o.measureIndex != null ? o.measureIndex : 0;
  const part = model && model.parts && model.parts[pi];
  const measure = part && part.measures && part.measures[mi];
  if (!measure) return { ok: false, changed: false, entry: null };

  const baseType = o.type || 'quarter';
  const dots = o.dots ? 1 : 0;
  if (!SF_TYPE_TO_Q[baseType]) return { ok: false, changed: false, entry: null };

  const targetFound = o.targetEntryId ? sfFindEntry(model, o.targetEntryId) : null;
  let targetEntry = (targetFound && targetFound.measure === measure) ? targetFound.entry : null;
  let targetIdx = (targetFound && targetFound.measure === measure) ? targetFound.entryIndex : -1;
  if (o.atQ != null && (targetEntry?.kind === 'rest' || targetEntry?.kind === 'forward')) {
    const added = sfSplitSilenceAt(measure, targetEntry, o.atQ);
    if (added < 0) return { ok: false, changed: false, entry: null };
    targetIdx += added;
  }
  const durInfo = sfEnsureDivisionsForDuration(measure, baseType, dots);

  const staff = o.staff || (targetEntry && targetEntry.staff) || 1;
  let voice = o.voice || (targetEntry && targetEntry.voice) || null;
  if (!voice) {
    const firstOnStaff = measure.entries.find(e => (e.kind === 'note' || e.kind === 'rest') && (e.staff || 1) === staff);
    voice = (firstOnStaff && firstOnStaff.voice) || String(staff);
  }

  // If no target entry was specified and this voice has a forward gap with no notes/rests yet
  // (e.g. clicking anywhere in an empty bar that holds a gap), replace that gap instead of
  // appending after it and pushing the note to the right edge of the bar.
  if (!targetEntry) {
    const hasVoiceItem = measure.entries.some(e =>
      (e.kind === 'note' || e.kind === 'rest') && (e.staff || 1) === staff && String(e.voice || '1') === String(voice)
    );
    if (!hasVoiceItem) {
      const fwdIdx = measure.entries.findIndex(e =>
        e.kind === 'forward' && (e.durationDivs || 0) > 0 &&
        (e.staff || 1) === staff && (!e.voice || String(e.voice) === String(voice))
      );
      if (fwdIdx >= 0) {
        targetIdx = fwdIdx;
        targetEntry = measure.entries[fwdIdx];
      }
    }
  }

  const fifths = (measure.key && measure.key.fifths) || 0;
  const step = String(o.step || 'B').toUpperCase();
  const octave = isFinite(o.octave) ? Math.trunc(Number(o.octave)) : 4;
  const alter = (o.alter != null && isFinite(o.alter)) ? Math.trunc(Number(o.alter)) : sfKeyAlterForStep(fifths, step);
  const spoken = !!o.spoken;
  const tr = measure.activeTranspose || part.transpose;
  const trSemis = sfTransposeSemis(tr);

  const makeRestList = remDivs => sfDecomposeRestDivs(remDivs, measure.divisions).map(r => sfMakeEntry({
    kind: 'rest', partIndex: pi, measureIndex: mi, voice, staff,
    durationDivs: r.durationDivs, durationQ: r.durationQ, type: r.type, dots: r.dots
  }));

  if (o.addChord && targetEntry && targetEntry.kind === 'note' && !targetEntry.isRest) {
    const group = sfCollectChordGroup(measure, targetIdx);
    const existing = group.find(g => g.step === step && g.octave === octave && (Number(g.alter) || 0) === alter);
    if (existing) return { ok: true, changed: false, entry: existing };

    const chordBase = group[0];
    const lastChordEl = group[group.length - 1];
    const insertAt = measure.entries.indexOf(lastChordEl) + 1;
    const priorAlter = sfPriorActiveAlter(measure, insertAt, chordBase.staff || staff, step, octave);
    const acc = spoken ? null : (o.accidental !== undefined ? o.accidental : ((alter !== priorAlter) ? sfAlterToAccidental(alter) : null));
    const midi = sfPitchToMidi(step, octave, alter);
    const newTone = sfMakeEntry({
      kind: 'note', partIndex: pi, measureIndex: mi,
      voice: chordBase.voice || voice, staff: chordBase.staff || staff,
      isChord: true, step, octave, alter, accidental: acc,
      durationDivs: chordBase.durationDivs, durationQ: chordBase.durationQ,
      type: chordBase.type, dots: chordBase.dots,
      timeModification: chordBase.timeModification ? { ...chordBase.timeModification } : null,
      onsetQ: chordBase.onsetQ, midi, soundingMidi: midi !== null ? midi + trSemis : null,
      spoken, notehead: spoken ? 'x' : null
    });
    measure.entries.splice(insertAt, 0, newTone);
    sfReindexModelParts(model);
    sfRecalcMeasureOnsets(measure);
    return { ok: true, changed: true, entry: newTone };
  }

  if (targetEntry && targetEntry.kind === 'forward') {
    const oldDivs = targetEntry.durationDivs || 0;
    const newDivs = durInfo.durationDivs;
    const fVoice = o.voice || targetEntry.voice || voice;
    const fStaff = o.staff || targetEntry.staff || staff;
    const priorAlter = sfPriorActiveAlter(measure, targetIdx, fStaff, step, octave);
    const acc = spoken ? null : (o.accidental !== undefined ? o.accidental : ((alter !== priorAlter) ? sfAlterToAccidental(alter) : null));
    const midi = sfPitchToMidi(step, octave, alter);
    const placed = sfMakeEntry({
      kind: 'note', partIndex: pi, measureIndex: mi, voice: fVoice, staff: fStaff,
      step, octave, alter, accidental: acc,
      durationDivs: newDivs, durationQ: durInfo.newQ,
      type: baseType, dots, midi, soundingMidi: midi !== null ? midi + trSemis : null,
      spoken, notehead: spoken ? 'x' : null
    });
    const extras = [];
    if (oldDivs > newDivs) {
      if (o.editMode === 'entry') {
        extras.push(...sfDecomposeRestDivs(oldDivs - newDivs, measure.divisions).map(r => sfMakeEntry({
          kind: 'rest', partIndex: pi, measureIndex: mi, voice: fVoice, staff: fStaff,
          durationDivs: r.durationDivs, durationQ: r.durationQ, type: r.type, dots: r.dots
        })));
      } else {
        extras.push(sfMakeEntry({
          kind: 'forward', partIndex: pi, measureIndex: mi, voice: fVoice, staff: fStaff,
          durationDivs: oldDivs - newDivs, durationQ: (oldDivs - newDivs) / measure.divisions,
          isGap: true
        }));
      }
    }
    measure.entries.splice(targetIdx, 1, placed, ...extras);
    sfReindexModelParts(model);
    sfRecalcMeasureOnsets(measure);
    sfRebeamAround(measure, placed);
    return { ok: true, changed: true, entry: placed };
  }

  let restIdx = (targetEntry && targetEntry.kind === 'rest') ? targetIdx : -1;
  if (restIdx < 0 && !targetEntry) {
    const beats = (measure.time && measure.time.beats) || 4;
    const bt = (measure.time && measure.time.beatType) || 4;
    const expectedQ = beats * 4 / bt;
    restIdx = measure.entries.findIndex(e =>
      e.kind === 'rest' && (e.staff || 1) === staff &&
      (e.measureRest || (e.durationQ || 0) >= expectedQ - 0.01)
    );
  }

  if (restIdx >= 0) {
    const rEntry = measure.entries[restIdx];
    const oldDivs = rEntry.durationDivs || 0;
    const newDivs = durInfo.durationDivs;
    const priorAlter = sfPriorActiveAlter(measure, restIdx, staff, step, octave);
    const acc = spoken ? null : (o.accidental !== undefined ? o.accidental : ((alter !== priorAlter) ? sfAlterToAccidental(alter) : null));
    const midi = sfPitchToMidi(step, octave, alter);

    rEntry.kind = 'note';
    rEntry.isRest = false;
    rEntry.measureRest = false;
    rEntry.step = step;
    rEntry.octave = octave;
    rEntry.alter = alter;
    rEntry.accidental = acc;
    rEntry.durationDivs = newDivs;
    rEntry.durationQ = durInfo.newQ;
    rEntry.type = baseType;
    rEntry.dots = dots;
    rEntry.midi = midi;
    rEntry.soundingMidi = midi !== null ? midi + trSemis : null;
    rEntry.spoken = spoken;
    rEntry.notehead = spoken ? 'x' : null;
    rEntry.extraXml = sfStripRestIncompatibleXml(rEntry.extraXml);

    if (oldDivs > newDivs) {
      const remRests = makeRestList(oldDivs - newDivs);
      measure.entries.splice(restIdx + 1, 0, ...remRests);
    }
    sfReindexModelParts(model);
    sfRecalcMeasureOnsets(measure);
    sfRebeamAround(measure, rEntry);
    return { ok: true, changed: true, entry: rEntry };
  }

  if (targetEntry && targetEntry.kind === 'note') {
    const oldDivs = targetEntry.durationDivs || 0;
    const newDivs = durInfo.durationDivs;
    const priorAlter = sfPriorActiveAlter(measure, targetIdx, targetEntry.staff || staff, step, octave);
    const acc = spoken ? null : (o.accidental !== undefined ? o.accidental : ((alter !== priorAlter) ? sfAlterToAccidental(alter) : null));
    const midi = sfPitchToMidi(step, octave, alter);

    targetEntry.step = step;
    targetEntry.octave = octave;
    targetEntry.alter = alter;
    targetEntry.accidental = acc;
    targetEntry.midi = midi;
    targetEntry.soundingMidi = midi !== null ? midi + trSemis : null;
    targetEntry.spoken = spoken;
    targetEntry.notehead = spoken ? 'x' : null;

    const group = sfCollectChordGroup(measure, targetIdx);
    for (const g of group) {
      g.durationDivs = newDivs;
      g.durationQ = durInfo.newQ;
      g.type = baseType;
      g.dots = dots;
      g.extraXml = sfStripBeams(g.extraXml);
    }
    if (oldDivs > newDivs) {
      const lastGroupIdx = measure.entries.indexOf(group[group.length - 1]);
      const remRests = makeRestList(oldDivs - newDivs);
      measure.entries.splice(lastGroupIdx + 1, 0, ...remRests);
    }
    sfReindexModelParts(model);
    sfRecalcMeasureOnsets(measure);
    sfRebeamAround(measure, targetEntry);
    return { ok: true, changed: true, entry: targetEntry };
  }

  let insertAt = -1;
  for (let i = measure.entries.length - 1; i >= 0; i--) {
    const e = measure.entries[i];
    if ((e.kind === 'note' || e.kind === 'rest') && (e.voice || '1') === voice && (e.staff || 1) === staff) {
      insertAt = i + 1;
      break;
    }
  }
  // A clef waiting at the end of the notes applies to the note being added.
  const clefsHere = insertAt < 0 ? [] : sfMidClefEntries(measure.entries, staff);
  while (clefsHere.includes(measure.entries[insertAt])) insertAt++;
  let needsBackup = false;
  if (insertAt < 0) {
    const barIdx = measure.entries.findIndex(e => e.tag === 'barline' && !_sfClassifyBarline(e.rawXml).isLeft);
    insertAt = barIdx >= 0 ? barIdx : measure.entries.length;
    needsBackup = measure.entries.slice(0, insertAt).some(e =>
      ((e.kind === 'note' || e.kind === 'rest') && !e.isGrace) || (e.kind === 'forward' && (e.durationDivs || 0) > 0)
    );
  }
  const priorAlter = sfPriorActiveAlter(measure, insertAt, staff, step, octave);
  const acc = spoken ? null : (o.accidental !== undefined ? o.accidental : ((alter !== priorAlter) ? sfAlterToAccidental(alter) : null));
  const midi = sfPitchToMidi(step, octave, alter);
  const appended = sfMakeEntry({
    kind: 'note', partIndex: pi, measureIndex: mi, voice, staff,
    step, octave, alter, accidental: acc,
    durationDivs: durInfo.durationDivs, durationQ: durInfo.newQ,
    type: baseType, dots, midi, soundingMidi: midi !== null ? midi + trSemis : null,
    spoken, notehead: spoken ? 'x' : null
  });
  if (needsBackup) {
    const backup = sfMakeEntry({
      kind: 'backup', partIndex: pi, measureIndex: mi, durationDivs: 0, targetDivs: 0
    });
    measure.entries.splice(insertAt, 0, backup, appended);
  } else {
    measure.entries.splice(insertAt, 0, appended);
  }
  sfReindexModelParts(model);
  sfRecalcMeasureOnsets(measure);
  sfRebeamAround(measure, appended);
  return { ok: true, changed: true, entry: appended };
}

function sfStackChordNote(model, noteId, pitchOpts) {
  const found = sfFindEntry(model, noteId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { measure, entry, partIndex, measureIndex, entryIndex } = found;
  if (entry.kind !== 'note' || entry.isRest || entry.isGrace || !entry.step || !isFinite(entry.octave)) {
    return { ok: false, changed: false, entry: null };
  }

  const group = sfCollectChordGroup(measure, entryIndex);
  let topNote = group[0];
  for (const g of group) {
    if ((g.midi || 0) >= (topNote.midi || 0)) topNote = g;
  }

  const fifths = (measure.key && measure.key.fifths) || 0;
  let step, octave, alter;
  if (pitchOpts && pitchOpts.step && isFinite(pitchOpts.octave)) {
    step = String(pitchOpts.step).toUpperCase();
    octave = Math.trunc(Number(pitchOpts.octave));
    alter = (pitchOpts.alter != null && isFinite(pitchOpts.alter)) ? Math.trunc(Number(pitchOpts.alter)) : sfKeyAlterForStep(fifths, step);
  } else if (pitchOpts && pitchOpts.letter) {
    step = String(pitchOpts.letter).toUpperCase();
    if (SF_STEPS.indexOf(step) < 0) return { ok: false, changed: false, entry: null };
    alter = sfKeyAlterForStep(fifths, step);
    const topMidi = topNote.midi != null ? topNote.midi : sfPitchToMidi(topNote.step, topNote.octave, topNote.alter || 0);
    octave = topNote.octave;
    for (let oct = Math.max(0, topNote.octave); oct <= 8; oct++) {
      if (sfPitchToMidi(step, oct, alter) > topMidi) {
        octave = oct;
        break;
      }
    }
  } else {
    const topIdx = topNote.octave * 7 + SF_STEPS.indexOf(topNote.step);
    const nextIdx = Math.min(9 * 7 + 4, topIdx + 2);
    octave = Math.floor(nextIdx / 7);
    step = SF_STEPS[((nextIdx % 7) + 7) % 7];
    alter = sfKeyAlterForStep(fifths, step);
  }

  return sfPlaceNoteAt(model, {
    partIndex,
    measureIndex,
    staff: group[0].staff || 1,
    voice: group[0].voice || '1',
    targetEntryId: group[0].id,
    addChord: true,
    step,
    octave,
    alter,
    type: group[0].type || 'quarter',
    dots: group[0].dots || 0
  });
}

function sfRemoveEntry(model, entryId, opts) {
  const found = sfFindEntry(model, entryId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { measure, entry, entryIndex } = found;
  if (entry.kind === 'other') {
    measure.entries.splice(entryIndex, 1);
    sfRecalcMeasureOnsets(measure);
    return { ok: true, changed: true, entry: null };
  }
  if (opts?.editMode && (entry.kind === 'note' || entry.kind === 'rest')) {
    const mode = entry.isGrace ? 'delete' : opts.editMode === 'entry' ? 'rest' : 'gap';
    return sfDeleteOrMakeRest(model, entryId, mode);
  }
  if (entry.kind === 'rest') {
    return sfDeleteOrMakeRest(model, entryId, 'delete');
  }
  if (entry.kind === 'note') {
    return sfDeleteOrMakeRest(model, entryId, (opts && opts.hard) ? 'delete' : 'rest');
  }
  return { ok: false, changed: false, entry: null };
}

function sfGetAdjacentEntryId(model, entryId, dir) {
  const found = sfFindEntry(model, entryId);
  if (!found) return null;
  const { part, measureIndex, entryIndex, entry } = found;
  const voice = String(entry.voice || '1');
  const staff = entry.staff || 1;
  const stepDir = dir < 0 ? -1 : 1;

  for (let mi = measureIndex; mi >= 0 && mi < part.measures.length; mi += stepDir) {
    const m = part.measures[mi];
    if (!m) continue;
    let ei = (mi === measureIndex)
      ? (entryIndex + stepDir)
      : (stepDir > 0 ? 0 : m.entries.length - 1);
    for (; ei >= 0 && ei < m.entries.length; ei += stepDir) {
      const e = m.entries[ei];
      if ((e.kind === 'note' || e.kind === 'rest') && !e.isGrace &&
          (e.staff || 1) === staff && String(e.voice || '1') === voice) {
        return e.id;
      }
    }
  }
  return null;
}

function sfGetNextEntryAfterDelete(model, entryId) {
  const found = sfFindEntry(model, entryId);
  if (!found) return { nextId: null, prevId: null };
  const { part, measure, measureIndex, entryIndex, entry } = found;
  const staff = entry.staff || 1;
  const voice = String(entry.voice || '1');
  const onsetQ = Number(entry.onsetQ) || 0;
  const chordGroup = (entry.kind === 'note' || entry.kind === 'rest')
    ? sfCollectChordGroup(measure, entryIndex)
    : [];
  const otherChordTone = chordGroup.length > 1 ? chordGroup.find(g => g.id !== entryId) : null;

  let nextId = null;
  for (let mi = measureIndex; mi < part.measures.length && !nextId; mi++) {
    const m = part.measures[mi];
    if (!m) continue;
    for (const e of m.entries || []) {
      if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord) continue;
      if ((e.staff || 1) !== staff || String(e.voice || '1') !== voice) continue;
      if (e.id === entryId) continue;
      if (mi > measureIndex || (Number(e.onsetQ) || 0) > onsetQ + 1e-4) {
        nextId = e.id;
        break;
      }
    }
  }

  let prevId = otherChordTone ? otherChordTone.id : null;
  if (!prevId) {
    for (let mi = measureIndex; mi >= 0 && !prevId; mi--) {
      const m = part.measures[mi];
      if (!m) continue;
      const list = m.entries || [];
      for (let i = list.length - 1; i >= 0; i--) {
        const e = list[i];
        if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord) continue;
        if ((e.staff || 1) !== staff || String(e.voice || '1') !== voice) continue;
        if (e.id === entryId) continue;
        if (mi < measureIndex || (Number(e.onsetQ) || 0) < onsetQ - 1e-4) {
          prevId = e.id;
          break;
        }
      }
    }
  }

  return { nextId, prevId };
}

function sfGetMeasureGaps(model, measureIndex) {
  const gaps = [];
  const parts = (model && model.parts) || [];
  for (let pi = 0; pi < parts.length; pi++) {
    const m = parts[pi].measures && parts[pi].measures[measureIndex];
    if (!m || !Array.isArray(m.entries)) continue;
    const beats = (m.time && m.time.beats) || 4;
    const bt = (m.time && m.time.beatType) || 4;
    const expectedQ = beats * 4 / bt;
    const streams = sfSplitMeasureStreams(m.entries);

    const voiceMeta = {};
    const ensureVoice = (st, vid) => {
      const k = `${st}:${vid}`;
      return voiceMeta[k] || (voiceMeta[k] = { staff: st, voice: vid, sumQ: 0, maxEndQ: 0, items: [] });
    };
    const rawForwards = [];
    for (const stream of streams) {
      const sStaff = stream.staff || 1;
      const sVoice = stream.voice || (sStaff === 2 ? '5' : '1');
      for (const e of stream.entries) {
        if (e.kind === 'forward' && (e.durationDivs || 0) > 0) {
          const st = e.staff || sStaff;
          const vid = e.voice ? String(e.voice) : sVoice;
          const vm = ensureVoice(st, vid);
          vm.maxEndQ = Math.max(vm.maxEndQ, (Number(e.onsetQ) || 0) + (Number(e.durationQ) || 0));
          rawForwards.push({ entry: e, entryIndex: m.entries.indexOf(e), staff: st, voice: vid, isVoiceless: !e.voice });
          continue;
        }
        if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord) continue;
        const st = e.staff || sStaff;
        const vid = String(e.voice || sVoice);
        const vm = ensureVoice(st, vid);
        vm.sumQ += Number(e.durationQ) || 0;
        vm.maxEndQ = Math.max(vm.maxEndQ, (Number(e.onsetQ) || 0) + (Number(e.durationQ) || 0));
        vm.items.push(e);
      }
    }

    const completeVoicesByStaff = {};
    for (const vm of Object.values(voiceMeta)) {
      if (!vm.items.length) continue;
      const isWholeRest = vm.items.length === 1 && vm.items[0].isRest && (
        vm.items[0].measureRest || (vm.items[0].type === 'whole' && !vm.items[0].dots)
      );
      const isComplete = isWholeRest || (Math.abs(vm.sumQ - expectedQ) <= 0.01 && Math.abs(vm.maxEndQ - expectedQ) <= 0.01);
      if (isComplete) {
        (completeVoicesByStaff[vm.staff] || (completeVoicesByStaff[vm.staff] = new Set())).add(vm.voice);
      }
    }

    for (const rf of rawForwards) {
      const e = rf.entry;
      const onsetQ = Number(e.onsetQ) || 0;
      const durQ = Number(e.durationQ) || ((e.durationDivs || 0) / (m.divisions || 1));
      const vm = voiceMeta[`${rf.staff}:${rf.voice}`];
      const completeSet = completeVoicesByStaff[rf.staff];
      const otherComplete = !!(completeSet && [...completeSet].some(v => v !== rf.voice));
      const isPolyOffset = !e.isGap && otherComplete && vm && vm.maxEndQ <= expectedQ + 0.01;
      const hasFollowingInVoice = !!(vm && vm.items.some(it => (Number(it.onsetQ) || 0) >= onsetQ + durQ - 0.01));
      const voiceOverflows = !!(vm && vm.maxEndQ > expectedQ + 0.01);
      gaps.push({
        id: e.id,
        partIndex: pi,
        measureIndex,
        entryIndex: rf.entryIndex,
        staff: rf.staff,
        voice: rf.voice,
        onsetQ,
        durationQ: durQ,
        durationDivs: e.durationDivs || 0,
        beatNumber: Math.round((onsetQ * bt / 4 + 1) * 100) / 100,
        durationBeats: Math.round((durQ * bt / 4) * 100) / 100,
        beats,
        beatType: bt,
        expectedQ,
        isVoiceless: rf.isVoiceless,
        isExplicitGap: !!e.isGap,
        isPolyOffset,
        hasFollowingInVoice,
        voiceOverflows
      });
    }
  }
  return gaps;
}

function sfFillGapWithRests(model, gapId) {
  const found = sfFindEntry(model, gapId);
  if (!found || found.entry.kind !== 'forward' || !(found.entry.durationDivs > 0)) {
    return { ok: false, changed: false, entry: null };
  }
  const { measure, partIndex, measureIndex, entryIndex, entry } = found;
  const streams = sfSplitMeasureStreams(measure.entries);
  const owner = streams.find(s => s.entries.includes(entry));
  const staff = entry.staff || (owner && owner.staff) || 1;
  const voice = entry.voice ? String(entry.voice) : ((owner && owner.voice) || (staff === 2 ? '5' : '1'));
  const rests = sfDecomposeRestDivs(entry.durationDivs, measure.divisions || 1).map(r => sfMakeEntry({
    kind: 'rest', partIndex, measureIndex, staff, voice,
    durationDivs: r.durationDivs, durationQ: r.durationQ, type: r.type, dots: r.dots
  }));
  if (!rests.length) return { ok: false, changed: false, entry: null };
  measure.entries.splice(entryIndex, 1, ...rests);
  sfReindexModelParts(model);
  sfRecalcMeasureOnsets(measure);
  return { ok: true, changed: true, entry: rests[0] };
}

function sfRemoveGap(model, gapId, opts) {
  const found = sfFindEntry(model, gapId);
  if (!found || found.entry.kind !== 'forward') {
    return { ok: false, changed: false };
  }
  const gap = sfGetMeasureGaps(model, found.measureIndex).find(g => g.id === gapId);
  if (gap && gap.hasFollowingInVoice && !gap.voiceOverflows && !(opts && opts.forceShift)) {
    return { ok: false, changed: false, needsConfirmShift: true };
  }
  const { measure, entryIndex } = found;
  measure.entries.splice(entryIndex, 1);
  sfReindexModelParts(model);
  sfRecalcMeasureOnsets(measure);
  return { ok: true, changed: true };
}

if (typeof window !== 'undefined') {
  window.sfGetNextEntryAfterDelete = sfGetNextEntryAfterDelete;
  window.sfGetMeasureGaps = sfGetMeasureGaps;
  window.sfFillGapWithRests = sfFillGapWithRests;
  window.sfRemoveGap = sfRemoveGap;
}
