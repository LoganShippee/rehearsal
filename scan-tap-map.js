'use strict';
/* Rehearsal Scan & Fix — OSMD Tap-to-Model Mapper & Pitch/Insert Helpers.
   Loaded right before web/scan-model.js in SCAN_FIX_FILES. */

function sfExtractOsmdMidiCandidates(sourceNote) {
  if (!sourceNote) return [];
  const p = sourceNote.Pitch || sourceNote.pitch || null;
  if (p) {
    if (p.step && isFinite(p.octave)) {
      const m = sfPitchToMidi(String(p.step).toUpperCase(), Number(p.octave), Number(p.alter) || 0);
      return m !== null ? [m] : [];
    }
    if (isFinite(p.midi)) return [Math.round(Number(p.midi))];
    if (isFinite(p.halfTone)) {
      const ht = Math.round(Number(p.halfTone));
      // OSMD Pitch.halfTone uses octXmlDiff=3 -> MIDI = halfTone + 12; also allow direct MIDI mocks
      return [ht + 12, ht];
    }
    if (isFinite(p.FundamentalNote) && isFinite(p.Octave)) {
      const m = (Number(p.Octave) + 4) * 12 + Number(p.FundamentalNote) + (Number(p.AccidentalHalfTones) || 0);
      return [Math.round(m)];
    }
  }
  if (isFinite(sourceNote.midi)) return [Math.round(Number(sourceNote.midi))];
  if (isFinite(sourceNote.halfTone)) {
    const ht = Math.round(Number(sourceNote.halfTone));
    return [ht + 12, ht];
  }
  return [];
}

function sfResolvePartIndex(model, gm, gmIdx, instruments) {
  if (instruments && instruments.length && gm && gm.ParentStaff && gm.ParentStaff.ParentInstrument) {
    const idx = instruments.indexOf(gm.ParentStaff.ParentInstrument);
    if (idx >= 0 && idx < model.parts.length) return idx;
  }
  if (gm && typeof gm.partIndex === 'number' && gm.partIndex >= 0 && gm.partIndex < model.parts.length) {
    return gm.partIndex;
  }
  const instId = gm && gm.ParentStaff && gm.ParentStaff.ParentInstrument && gm.ParentStaff.ParentInstrument.IdString;
  if (instId) {
    const idx = model.parts.findIndex(p => p.id === instId);
    if (idx >= 0) return idx;
  }
  // Fall back to staff-count offset across parts
  let staffCursor = 0;
  for (let pi = 0; pi < model.parts.length; pi++) {
    const st = model.parts[pi].staves || 1;
    if (gmIdx >= staffCursor && gmIdx < staffCursor + st) return pi;
    staffCursor += st;
  }
  return 0;
}

function sfResolveClefForStaff(part, measureIndex, staff) {
  const measures = (part && part.measures) || [];
  const targetStaff = staff || 1;
  for (let mi = measureIndex; mi >= 0; mi--) {
    const m = measures[mi];
    if (!m || !Array.isArray(m.clefs) || !m.clefs.length) continue;
    const hit = m.clefs.find(c => (c.staff || c.number || 1) === targetStaff);
    if (hit) return hit;
  }
  if ((part && part.staves > 1) && targetStaff === 2) {
    return { number: 2, sign: 'F', line: 4, octaveChange: 0 };
  }
  return { number: targetStaff, sign: 'G', line: 2, octaveChange: 0 };
}

function sfDefaultPitchForRest(part, measureIndex, entryIndex, voice, staff) {
  const measures = (part && part.measures) || [];
  const targetStaff = staff || 1;
  for (let mi = measureIndex; mi >= 0; mi--) {
    const m = measures[mi];
    if (!m) continue;
    const startEi = (mi === measureIndex) ? entryIndex - 1 : m.entries.length - 1;
    for (let ei = startEi; ei >= 0; ei--) {
      const e = m.entries[ei];
      if (e.kind === 'note' && !e.isRest && !e.isGrace &&
          (e.staff || 1) === targetStaff && (e.voice || '1') === voice &&
          e.step && isFinite(e.octave)) {
        return { step: e.step, octave: e.octave };
      }
    }
  }
  const clef = sfResolveClefForStaff(part, measureIndex, targetStaff);
  if (clef.sign === 'F') return { step: 'D', octave: 3 };
  if (clef.sign === 'C' && clef.line === 4) return { step: 'A', octave: 3 };
  if (clef.sign === 'C') return { step: 'C', octave: 4 };
  return { step: 'B', octave: 4 };
}

function sfRestToNote(model, entryId, pitchOpts) {
  const found = sfFindEntry(model, entryId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { part, measure, entry, measureIndex, entryIndex } = found;
  if (entry.kind !== 'rest' || !entry.isRest || entry.isGrace) {
    return { ok: false, changed: false, entry: null };
  }
  const fifths = (measure.key && measure.key.fifths) || 0;
  const def = sfDefaultPitchForRest(part, measureIndex, entryIndex, entry.voice || '1', entry.staff || 1);
  const step = (pitchOpts && pitchOpts.step) ? String(pitchOpts.step).toUpperCase() : def.step;
  if (SF_STEPS.indexOf(step) < 0) return { ok: false, changed: false, entry: null };
  const octave = (pitchOpts && isFinite(pitchOpts.octave)) ? Math.trunc(Number(pitchOpts.octave)) : def.octave;
  const alter = (pitchOpts && pitchOpts.alter != null && isFinite(pitchOpts.alter))
    ? Math.trunc(Number(pitchOpts.alter))
    : sfKeyAlterForStep(fifths, step);
  const priorAlter = sfPriorActiveAlter(measure, entryIndex, entry.staff, step, octave);

  entry.kind = 'note';
  entry.isRest = false;
  entry.measureRest = false;
  entry.step = step;
  entry.octave = octave;
  entry.alter = alter;
  entry.accidental = (alter !== priorAlter) ? sfAlterToAccidental(alter) : null;
  entry.midi = sfPitchToMidi(step, octave, alter);
  const tr = measure.activeTranspose || part.transpose;
  entry.soundingMidi = entry.midi !== null ? entry.midi + sfTransposeSemis(tr) : null;
  entry.ties = [];
  if (!entry.type) {
    entry.type = sfInferBaseTypeFromQ(entry.durationQ || 1, entry.dots || 0);
  }
  return { ok: true, changed: true, entry };
}

function sfSetPitchLetter(model, entryId, letter) {
  const L = String(letter || '').toUpperCase();
  if (SF_STEPS.indexOf(L) < 0) return { ok: false, changed: false, entry: null };
  const found = sfFindEntry(model, entryId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { part, measure, entry, measureIndex, entryIndex } = found;
  if ((entry.kind !== 'note' && entry.kind !== 'rest') || entry.isGrace) {
    return { ok: false, changed: false, entry: null };
  }

  const fifths = (measure.key && measure.key.fifths) || 0;
  const newAlter = sfKeyAlterForStep(fifths, L);
  let refMidi;
  let refOctave;
  if (entry.isRest) {
    const def = sfDefaultPitchForRest(part, measureIndex, entryIndex, entry.voice || '1', entry.staff || 1);
    refMidi = sfPitchToMidi(def.step, def.octave, 0);
    refOctave = def.octave;
  } else {
    refMidi = entry.midi != null ? entry.midi : sfPitchToMidi(entry.step, entry.octave, entry.alter || 0);
    refOctave = isFinite(entry.octave) ? entry.octave : 4;
  }

  let bestOct = refOctave;
  let bestDist = Infinity;
  for (let oct = 0; oct <= 8; oct++) {
    const cand = sfPitchToMidi(L, oct, newAlter);
    const dist = Math.abs(cand - refMidi);
    if (dist < bestDist || (dist === bestDist && oct === refOctave)) {
      bestDist = dist;
      bestOct = oct;
    }
  }

  if (entry.isRest) {
    return sfRestToNote(model, entryId, { step: L, octave: bestOct, alter: newAlter });
  }

  const partners = sfSnapshotTiePartners(model, found);
  const changed = entry.step !== L || entry.octave !== bestOct || (entry.alter || 0) !== newAlter;
  const priorAlter = sfPriorActiveAlter(measure, entryIndex, entry.staff, L, bestOct);
  entry.step = L;
  entry.octave = bestOct;
  entry.alter = newAlter;
  entry.accidental = (newAlter !== priorAlter) ? sfAlterToAccidental(newAlter) : null;
  entry.midi = sfPitchToMidi(L, bestOct, newAlter);
  const tr = measure.activeTranspose || part.transpose;
  entry.soundingMidi = entry.midi !== null ? entry.midi + sfTransposeSemis(tr) : null;
  if (changed) sfBreakInvalidTiesAfterPitchChange(entry, partners);
  return { ok: true, changed, entry };
}

function sfEditPitchOctave(model, entryId, deltaOctaves) {
  const found = sfFindEntry(model, entryId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { part, measure, entry } = found;
  if (entry.kind !== 'note' || entry.isRest || !entry.step || !isFinite(entry.octave)) {
    return { ok: false, changed: false, entry: null };
  }
  const d = Math.trunc(Number(deltaOctaves) || 0);
  if (d === 0) return { ok: true, changed: false, entry };

  const newOct = entry.octave + d;
  const newMidi = sfPitchToMidi(entry.step, newOct, entry.alter || 0);
  if (newMidi === null || newMidi < 21 || newMidi > 108) {
    return { ok: true, changed: false, entry };
  }

  const partners = sfSnapshotTiePartners(model, found);
  entry.octave = newOct;
  entry.midi = newMidi;
  const tr = measure.activeTranspose || part.transpose;
  entry.soundingMidi = newMidi + sfTransposeSemis(tr);
  sfBreakInvalidTiesAfterPitchChange(entry, partners);
  return { ok: true, changed: true, entry };
}

const SF_ENHARMONIC_MAP = {
  'C:1':  { step: 'D', alter: -1, octDelta: 0 },
  'D:-1': { step: 'C', alter: 1,  octDelta: 0 },
  'D:1':  { step: 'E', alter: -1, octDelta: 0 },
  'E:-1': { step: 'D', alter: 1,  octDelta: 0 },
  'F:1':  { step: 'G', alter: -1, octDelta: 0 },
  'G:-1': { step: 'F', alter: 1,  octDelta: 0 },
  'G:1':  { step: 'A', alter: -1, octDelta: 0 },
  'A:-1': { step: 'G', alter: 1,  octDelta: 0 },
  'A:1':  { step: 'B', alter: -1, octDelta: 0 },
  'B:-1': { step: 'A', alter: 1,  octDelta: 0 },
  'E:1':  { step: 'F', alter: 0,  octDelta: 0 },
  'F:0':  { step: 'E', alter: 1,  octDelta: 0 },
  'B:1':  { step: 'C', alter: 0,  octDelta: 1 },
  'C:0':  { step: 'B', alter: 1,  octDelta: -1 },
  'C:-1': { step: 'B', alter: 0,  octDelta: -1 },
  'B:0':  { step: 'C', alter: -1, octDelta: 1 },
  'F:-1': { step: 'E', alter: 0,  octDelta: 0 },
  'E:0':  { step: 'F', alter: -1, octDelta: 0 }
};

function sfRespellEnharmonic(model, entryId) {
  const found = sfFindEntry(model, entryId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { part, measure, entry, entryIndex } = found;
  if (entry.kind !== 'note' || entry.isRest || !entry.step || !isFinite(entry.octave)) {
    return { ok: false, changed: false, entry: null };
  }
  const key = `${entry.step}:${Number(entry.alter) || 0}`;
  const target = SF_ENHARMONIC_MAP[key];
  if (!target) return { ok: true, changed: false, entry };

  const partners = sfSnapshotTiePartners(model, found);
  const newOct = entry.octave + target.octDelta;
  const priorAlter = sfPriorActiveAlter(measure, entryIndex, entry.staff, target.step, newOct);
  entry.step = target.step;
  entry.octave = newOct;
  entry.alter = target.alter;
  entry.accidental = (target.alter !== priorAlter) ? sfAlterToAccidental(target.alter) : null;
  entry.midi = sfPitchToMidi(entry.step, entry.octave, entry.alter);
  const tr = measure.activeTranspose || part.transpose;
  entry.soundingMidi = entry.midi !== null ? entry.midi + sfTransposeSemis(tr) : null;
  sfBreakInvalidTiesAfterPitchChange(entry, partners);
  return { ok: true, changed: true, entry };
}

function sfNextEntryId(partIndex, measureIndex, measure) {
  let maxN = 0;
  const prefix = `p${partIndex}_m${measureIndex}_e`;
  for (const e of measure.entries || []) {
    if (e.id && e.id.startsWith(prefix)) {
      const n = parseInt(e.id.slice(prefix.length), 10);
      if (isFinite(n) && n >= maxN) maxN = n + 1;
    }
  }
  return prefix + maxN;
}

function _sfScaleDivisions(measure, scale) {
  measure.divisions *= scale;
  for (const e of measure.entries) {
    if (e.kind === 'note' || e.kind === 'rest' || e.kind === 'backup' || e.kind === 'forward') {
      e.durationDivs = Math.round((e.durationDivs || 0) * scale);
      if (e.kind === 'backup' && typeof e.targetDivs === 'number' && isFinite(e.targetDivs)) {
        e.targetDivs = Math.round(e.targetDivs * scale);
      }
    }
  }
}

function sfEnsureDivisionsForDuration(measure, baseType, dots) {
  const baseQ = SF_TYPE_TO_Q[baseType];
  if (!baseQ) return null;
  const newQ = baseQ * (dots ? 1.5 : 1);
  const den = (SF_TYPE_TO_DEN[baseType] || 1) * (dots ? 2 : 1);
  const rawDivs = newQ * measure.divisions;
  if (Math.abs(rawDivs - Math.round(rawDivs)) > 1e-6) {
    _sfScaleDivisions(measure, sfLcm(measure.divisions, den) / measure.divisions);
  }
  return { newQ, durationDivs: Math.round(newQ * measure.divisions) };
}

function sfInsertAfter(model, entryId, kind, opts) {
  const found = sfFindEntry(model, entryId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { part, measure, entry, partIndex, measureIndex, entryIndex } = found;
  if (entry.kind !== 'note' && entry.kind !== 'rest') {
    return { ok: false, changed: false, entry: null };
  }
  const o = opts || {};
  const isRest = kind === 'rest';
  const baseType = o.type || entry.type || sfInferBaseTypeFromQ(entry.durationQ || 1, entry.dots || 0);
  const dots = o.dots != null ? (o.dots ? 1 : 0) : (entry.dots || 0);
  const durInfo = sfEnsureDivisionsForDuration(measure, baseType, dots);
  if (!durInfo) return { ok: false, changed: false, entry: null };

  const voice = entry.voice || '1';
  const staff = entry.staff || 1;
  const beats = (measure.time && measure.time.beats) || 4;
  const bt = (measure.time && measure.time.beatType) || 4;
  const expectedQ = beats * 4 / bt;
  const sameVoiceEntries = measure.entries.filter(e =>
    (e.kind === 'note' || e.kind === 'rest') && !e.isGrace &&
    (e.voice || '1') === voice && (e.staff || 1) === staff
  );
  const isSoleFullRest = entry.isRest && sameVoiceEntries.length === 1 &&
    (entry.measureRest || (entry.durationQ || 0) >= expectedQ - 0.01);

  // If inserting into a blank whole-measure rest, replace it at beat 1 (onsetQ = 0) instead of appending at beat 4
  if (isSoleFullRest) {
    const oldDivs = entry.durationDivs || 0;
    const newDivs = durInfo.durationDivs;
    if (!isRest) {
      const fifths = (measure.key && measure.key.fifths) || 0;
      const def = sfDefaultPitchForRest(part, measureIndex, entryIndex, voice, staff);
      const step = o.step ? String(o.step).toUpperCase() : def.step;
      const octave = isFinite(o.octave) ? Math.trunc(Number(o.octave)) : def.octave;
      const alter = sfKeyAlterForStep(fifths, step);
      return sfPlaceNoteAt(model, {
        partIndex,
        measureIndex,
        staff,
        voice,
        targetEntryId: entry.id,
        step,
        octave,
        alter,
        type: baseType,
        dots
      });
    }
    entry.measureRest = false;
    entry.durationDivs = newDivs;
    entry.durationQ = durInfo.newQ;
    entry.type = baseType;
    entry.dots = dots;
    if (oldDivs > newDivs) {
      const remRests = sfDecomposeRestDivs(oldDivs - newDivs, measure.divisions).map(r => sfMakeEntry({
        kind: 'rest', partIndex, measureIndex, voice, staff,
        durationDivs: r.durationDivs, durationQ: r.durationQ, type: r.type, dots: r.dots
      }));
      measure.entries.splice(entryIndex + 1, 0, ...remRests);
    }
    sfReindexModelParts(model);
    sfRecalcMeasureOnsets(measure);
    return { ok: true, changed: true, entry };
  }

  const id = sfNextEntryId(partIndex, measureIndex, measure);

  // Insert after any chord tones belonging to the target entry
  let insertIdx = entryIndex + 1;
  while (insertIdx < measure.entries.length) {
    const nxt = measure.entries[insertIdx];
    if (nxt.kind === 'note' && nxt.isChord && (nxt.voice || '1') === voice) {
      insertIdx++;
    } else {
      break;
    }
  }

  let step = null, octave = null, alter = null, accidental = null, midi = null, soundingMidi = null;
  if (!isRest) {
    const fifths = (measure.key && measure.key.fifths) || 0;
    const def = (!entry.isRest && entry.step && isFinite(entry.octave))
      ? { step: entry.step, octave: entry.octave }
      : sfDefaultPitchForRest(part, measureIndex, entryIndex, voice, staff);
    step = o.step ? String(o.step).toUpperCase() : def.step;
    octave = isFinite(o.octave) ? Math.trunc(Number(o.octave)) : def.octave;
    alter = sfKeyAlterForStep(fifths, step);
    const priorAlter = sfPriorActiveAlter(measure, insertIdx, staff, step, octave);
    accidental = (alter !== priorAlter) ? sfAlterToAccidental(alter) : null;
    midi = sfPitchToMidi(step, octave, alter);
    const tr = measure.activeTranspose || part.transpose;
    soundingMidi = midi !== null ? midi + sfTransposeSemis(tr) : null;
  }

  const newEntry = sfMakeEntry({
    id,
    kind: isRest ? 'rest' : 'note',
    partIndex,
    measureIndex,
    voice,
    staff,
    isRest,
    step,
    octave,
    alter,
    accidental,
    durationDivs: durInfo.durationDivs,
    durationQ: durInfo.newQ,
    type: baseType,
    dots,
    midi,
    soundingMidi
  });

  measure.entries.splice(insertIdx, 0, newEntry);
  sfRecalcMeasureOnsets(measure);
  return { ok: true, changed: true, entry: newEntry };
}

function sfInsertBefore(model, entryId, kind, opts) {
  const found = sfFindEntry(model, entryId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { part, measure, entry, partIndex, measureIndex, entryIndex } = found;
  if (entry.kind !== 'note' && entry.kind !== 'rest') {
    return { ok: false, changed: false, entry: null };
  }
  const voice = entry.voice || '1';
  const staff = entry.staff || 1;

  // Walk backward to the chord head so inserting before any chord tone never splits the chord
  let insertIdx = entryIndex;
  if (entry.kind === 'note' && entry.isChord) {
    while (insertIdx > 0) {
      const prev = measure.entries[insertIdx - 1];
      if (prev && prev.kind === 'note' && !prev.isRest && (prev.voice || '1') === voice && (prev.staff || 1) === staff) {
        insertIdx--;
        if (!prev.isChord) break;
      } else {
        break;
      }
    }
  }
  const targetEntry = measure.entries[insertIdx] || entry;

  const o = opts || {};
  const isRest = kind === 'rest';
  const baseType = o.type || targetEntry.type || sfInferBaseTypeFromQ(targetEntry.durationQ || 1, targetEntry.dots || 0);
  // Default rests to undotted unless explicitly requested
  const dots = o.dots != null ? (o.dots ? 1 : 0) : (isRest ? 0 : (targetEntry.dots || 0));
  const durInfo = sfEnsureDivisionsForDuration(measure, baseType, dots);
  if (!durInfo) return { ok: false, changed: false, entry: null };

  const beats = (measure.time && measure.time.beats) || 4;
  const bt = (measure.time && measure.time.beatType) || 4;
  const expectedQ = beats * 4 / bt;
  const sameVoiceEntries = measure.entries.filter(e =>
    (e.kind === 'note' || e.kind === 'rest') && !e.isGrace &&
    (e.voice || '1') === voice && (e.staff || 1) === staff
  );
  const isSoleFullRest = targetEntry.isRest && sameVoiceEntries.length === 1 &&
    (targetEntry.measureRest || (targetEntry.durationQ || 0) >= expectedQ - 0.01);

  if (isSoleFullRest) {
    const oldDivs = targetEntry.durationDivs || 0;
    const newDivs = durInfo.durationDivs;
    if (!isRest) {
      const fifths = (measure.key && measure.key.fifths) || 0;
      const def = sfDefaultPitchForRest(part, measureIndex, insertIdx, voice, staff);
      const step = o.step ? String(o.step).toUpperCase() : def.step;
      const octave = isFinite(o.octave) ? Math.trunc(Number(o.octave)) : def.octave;
      const alter = (o.alter != null && isFinite(o.alter)) ? Math.trunc(Number(o.alter)) : sfKeyAlterForStep(fifths, step);
      return sfPlaceNoteAt(model, {
        partIndex,
        measureIndex,
        staff,
        voice,
        targetEntryId: targetEntry.id,
        step,
        octave,
        alter,
        accidental: o.accidental,
        type: baseType,
        dots
      });
    }
    targetEntry.measureRest = false;
    targetEntry.durationDivs = newDivs;
    targetEntry.durationQ = durInfo.newQ;
    targetEntry.type = baseType;
    targetEntry.dots = dots;
    if (oldDivs > newDivs) {
      const remRests = sfDecomposeRestDivs(oldDivs - newDivs, measure.divisions).map(r => sfMakeEntry({
        kind: 'rest', partIndex, measureIndex, voice, staff,
        durationDivs: r.durationDivs, durationQ: r.durationQ, type: r.type, dots: r.dots
      }));
      measure.entries.splice(insertIdx + 1, 0, ...remRests);
    }
    sfReindexModelParts(model);
    sfRecalcMeasureOnsets(measure);
    return { ok: true, changed: true, entry: targetEntry };
  }

  const id = sfNextEntryId(partIndex, measureIndex, measure);
  let step = null, octave = null, alter = null, accidental = null, midi = null, soundingMidi = null;
  if (!isRest) {
    const fifths = (measure.key && measure.key.fifths) || 0;
    const def = (!targetEntry.isRest && targetEntry.step && isFinite(targetEntry.octave))
      ? { step: targetEntry.step, octave: targetEntry.octave }
      : sfDefaultPitchForRest(part, measureIndex, insertIdx, voice, staff);
    step = o.step ? String(o.step).toUpperCase() : def.step;
    octave = isFinite(o.octave) ? Math.trunc(Number(o.octave)) : def.octave;
    alter = (o.alter != null && isFinite(o.alter)) ? Math.trunc(Number(o.alter)) : sfKeyAlterForStep(fifths, step);
    const priorAlter = sfPriorActiveAlter(measure, insertIdx, staff, step, octave);
    accidental = o.accidental !== undefined ? o.accidental : ((alter !== priorAlter) ? sfAlterToAccidental(alter) : null);
    midi = sfPitchToMidi(step, octave, alter);
    const tr = measure.activeTranspose || part.transpose;
    soundingMidi = midi !== null ? midi + sfTransposeSemis(tr) : null;
  }

  const newEntry = sfMakeEntry({
    id,
    kind: isRest ? 'rest' : 'note',
    partIndex,
    measureIndex,
    voice,
    staff,
    isRest,
    step,
    octave,
    alter,
    accidental,
    durationDivs: durInfo.durationDivs,
    durationQ: durInfo.newQ,
    type: baseType,
    dots,
    midi,
    soundingMidi
  });

  measure.entries.splice(insertIdx, 0, newEntry);
  sfRecalcMeasureOnsets(measure);
  return { ok: true, changed: true, entry: newEntry };
}
