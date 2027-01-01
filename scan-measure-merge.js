'use strict';

// Measure insertion, deletion, merging, and split-measure detection
// extracted from web/scan-model.js. Loaded before web/scan-model.js via SCAN_FIX_FILES.

function sfInsertMeasure(model, afterMeasureIndex) {
  if (!model || !Array.isArray(model.parts) || !model.parts.length) {
    return { ok: false, reason: 'No score loaded' };
  }
  let maxMeasures = 0;
  for (const p of model.parts) {
    if (p.measures && p.measures.length > maxMeasures) maxMeasures = p.measures.length;
  }
  const after = Math.trunc(Number(afterMeasureIndex));
  if (!isFinite(after)) {
    return { ok: false, reason: 'Invalid measure index' };
  }
  const insertIdx = after < 0 ? 0 : Math.min(after + 1, maxMeasures);
  const effTime = sfGetEffectiveTimeSig(model, Math.max(0, after));

  for (let pi = 0; pi < model.parts.length; pi++) {
    const part = model.parts[pi];
    if (!Array.isArray(part.measures)) part.measures = [];
    const measures = part.measures;
    const refIdx = measures.length ? Math.min(Math.max(0, after), measures.length - 1) : -1;
    const refM = refIdx >= 0 ? measures[refIdx] : null;
    const staveCount = Math.max(1, part.staves || (refM && refM.stavesAttr) || 1);
    const div = (refM && Number(refM.divisions) > 0) ? Number(refM.divisions) : 4;
    const time = { beats: effTime.beats || 4, beatType: effTime.beatType || 4, symbol: null };
    const expectedQ = (time.beats * 4) / time.beatType;
    const expectedDivs = Math.max(1, Math.round(div * expectedQ));
    const key = refM && refM.key ? Object.assign({}, refM.key) : { fifths: 0, mode: 'major', modeGiven: false };
    const refClefs = !refM ? [] : (insertIdx > 0 ? Object.values(sfClefsAtBarEnd(refM)) : refM.clefs || []);
    const clefs = refClefs.length
      ? refClefs.map(c => Object.assign({}, c))
      : Array.from({ length: staveCount }, (_, idx) => ({
          number: idx + 1,
          sign: idx === 1 ? 'F' : 'G',
          line: idx === 1 ? 4 : 2,
          octaveChange: 0
        }));

    const isInsertAtStart = insertIdx === 0;
    const oldM0 = (isInsertAtStart && measures.length) ? measures[0] : null;
    const hasDivisionsAttr = isInsertAtStart;
    const hasKeyAttr = isInsertAtStart;
    const hasTimeAttr = isInsertAtStart;
    const hasClefAttr = isInsertAtStart;
    const stavesAttr = isInsertAtStart ? (staveCount > 1 ? staveCount : null) : null;
    const transposeAttr = (isInsertAtStart && oldM0 && oldM0.transposeAttr)
      ? Object.assign({}, oldM0.transposeAttr)
      : null;
    const extraAttributesXml = (isInsertAtStart && oldM0 && oldM0.extraAttributesXml)
      ? oldM0.extraAttributesXml
      : '';

    const entries = [];
    if (hasDivisionsAttr || hasKeyAttr || hasTimeAttr || hasClefAttr || stavesAttr || transposeAttr) {
      entries.push({
        id: '',
        kind: 'other',
        partIndex: pi,
        measureIndex: insertIdx,
        tag: 'attributes',
        isAttributesSlot: true,
        rawXml: '',
        tempoBpm: 0,
        onsetQ: 0
      });
    }

    for (let st = 1; st <= staveCount; st++) {
      if (st > 1) {
        entries.push({
          id: '',
          kind: 'backup',
          partIndex: pi,
          measureIndex: insertIdx,
          durationDivs: expectedDivs,
          targetDivs: 0,
          durationQ: expectedQ,
          voice: null,
          staff: null,
          onsetQ: expectedQ,
          extraXml: ''
        });
      }
      const voice = st === 1 ? '1' : (st === 2 ? '5' : String(st));
      const rest = sfMakeEntry({
        kind: 'rest',
        partIndex: pi,
        measureIndex: insertIdx,
        voice,
        staff: st,
        isRest: true,
        measureRest: true,
        type: 'whole',
        dots: 0,
        durationDivs: expectedDivs,
        durationQ: expectedQ,
        onsetQ: 0
      });
      rest.isWholeMeasureRest = true;
      entries.push(rest);
    }

    const newM = {
      index: insertIdx,
      sourceMeasureIndex: null,
      number: String(insertIdx + 1),
      implicit: false,
      attrs: { number: String(insertIdx + 1) },
      divisions: div,
      hasDivisionsAttr,
      key,
      hasKeyAttr,
      time,
      hasTimeAttr,
      clefs,
      hasClefAttr,
      stavesAttr,
      transposeAttr,
      activeTranspose: (refM && refM.activeTranspose)
        ? Object.assign({}, refM.activeTranspose)
        : { diatonic: 0, chromatic: 0, octaveChange: 0 },
      extraAttributesXml,
      repeats: { fwd: false, back: 0, ending: null, endClose: false },
      ending: '',
      tempos: [],
      entries
    };
    sfRecalcMeasureOnsets(newM);

    // If inserting before bar 0, clear duplicated header attributes on old bar 0
    if (oldM0) {
      oldM0.hasDivisionsAttr = false;
      oldM0.hasKeyAttr = false;
      oldM0.hasTimeAttr = false;
      oldM0.hasClefAttr = false;
      oldM0.stavesAttr = null;
      oldM0.transposeAttr = null;
      oldM0.extraAttributesXml = '';
      if (Array.isArray(oldM0.entries)) {
        oldM0.entries = oldM0.entries.filter(e => !(e && e.isAttributesSlot));
      }
    }

    measures.splice(insertIdx, 0, newM);
    _sfRenumberMeasures(part);
  }

  _sfShiftAutoRepairs(model, insertIdx, 1);
  sfReindexModelParts(model);
  return { ok: true, measureIndex: insertIdx };
}

function sfDeleteMeasure(model, measureIndex) {
  if (!model || !Array.isArray(model.parts) || !model.parts.length) {
    return { ok: false, reason: 'No score loaded' };
  }
  let maxMeasures = 0;
  for (const p of model.parts) {
    if (p.measures && p.measures.length > maxMeasures) maxMeasures = p.measures.length;
  }
  if (maxMeasures <= 1) {
    return { ok: false, reason: 'Cannot delete the only measure' };
  }
  if (!Number.isInteger(measureIndex) || measureIndex < 0 || measureIndex >= maxMeasures) {
    return { ok: false, reason: 'Invalid measure index' };
  }

  for (let pi = 0; pi < model.parts.length; pi++) {
    const part = model.parts[pi];
    const measures = part.measures || [];
    if (measureIndex >= measures.length) continue;
    const m = measures[measureIndex];
    const prev = measureIndex - 1 >= 0 ? measures[measureIndex - 1] : null;
    const next = measureIndex + 1 < measures.length ? measures[measureIndex + 1] : null;
    const nb = next || prev;

    if (nb) {
      let transferred = false;
      if (measureIndex === 0) {
        nb.hasDivisionsAttr = true;
        nb.hasKeyAttr = true;
        nb.hasTimeAttr = true;
        nb.hasClefAttr = true;
        if (m.stavesAttr && !nb.stavesAttr) nb.stavesAttr = m.stavesAttr;
        if (m.transposeAttr && !nb.transposeAttr) nb.transposeAttr = Object.assign({}, m.transposeAttr);
        if (m.extraAttributesXml && !nb.extraAttributesXml) nb.extraAttributesXml = m.extraAttributesXml;
        if (!nb.divisions && m.divisions) nb.divisions = m.divisions;
        if (!nb.key && m.key) nb.key = Object.assign({}, m.key);
        if (!nb.time && m.time) nb.time = Object.assign({}, m.time);
        if ((!nb.clefs || !nb.clefs.length) && m.clefs && m.clefs.length) {
          nb.clefs = m.clefs.map(c => Object.assign({}, c));
        }
        transferred = true;
      } else if (next) {
        if (m.hasDivisionsAttr && !next.hasDivisionsAttr) { next.hasDivisionsAttr = true; transferred = true; }
        if (m.hasKeyAttr && !next.hasKeyAttr) { next.hasKeyAttr = true; transferred = true; }
        if (m.hasTimeAttr && !next.hasTimeAttr) { next.hasTimeAttr = true; transferred = true; }
        if (m.stavesAttr && !next.stavesAttr) { next.stavesAttr = m.stavesAttr; transferred = true; }
        if (m.transposeAttr && !next.transposeAttr) { next.transposeAttr = Object.assign({}, m.transposeAttr); transferred = true; }
      }
      if (transferred) {
        _sfEnsureAttributesSlot(nb, pi, measureIndex);
      }
    }

    if (m.repeats && m.repeats.fwd && next && !(next.repeats && next.repeats.fwd)) {
      next.repeats = Object.assign({ fwd: false, back: 0, ending: null, endClose: false }, next.repeats);
      next.repeats.fwd = true;
      _sfUpdateRepeatBarlineEntries(next);
    }
    if (m.repeats && m.repeats.back && prev && !(prev.repeats && prev.repeats.back)) {
      prev.repeats = Object.assign({ fwd: false, back: 0, ending: null, endClose: false }, prev.repeats);
      prev.repeats.back = m.repeats.back;
      _sfUpdateRepeatBarlineEntries(prev);
    }

    measures.splice(measureIndex, 1);
    _sfRenumberMeasures(part);
  }

  _sfShiftAutoRepairs(model, measureIndex, -1);
  sfReindexModelParts(model);
  let newLen = 0;
  for (const p of model.parts) {
    if (p.measures && p.measures.length > newLen) newLen = p.measures.length;
  }
  return { ok: true, deletedIndex: measureIndex, newActiveMeasure: Math.min(measureIndex, Math.max(0, newLen - 1)) };
}

// Puts clef changes ({ clef, pos }, in order) into one voice's notes, each before the note at its position.
function _sfPlaceMidClefs(notes, changes, partIndex, measureIndex, numbered) {
  for (const { clef, pos } of changes) {
    let at = 0, now = 0;
    while (at < notes.length && (now < pos || notes[at].isChord)) {
      const e = notes[at++];
      if (!e.isGrace && !e.isChord) now += e.durationDivs || 0;
    }
    while (at < notes.length && sfMidClefEntries([notes[at]]).length) at++;
    notes.splice(at, 0, {
      id: '', kind: 'other', partIndex, measureIndex, tag: 'attributes', onsetQ: 0,
      rawXml: `<attributes>${sfClefXml(clef, numbered)}</attributes>`
    });
  }
}

function sfMergeMeasures(model, firstMeasureIndex) {
  if (!model || !Array.isArray(model.parts) || !model.parts.length) {
    return { ok: false, reason: 'No score loaded' };
  }
  let maxMeasures = 0;
  for (const p of model.parts) {
    if (p.measures && p.measures.length > maxMeasures) maxMeasures = p.measures.length;
  }
  if (!Number.isInteger(firstMeasureIndex) || firstMeasureIndex < 0 || firstMeasureIndex + 1 >= maxMeasures) {
    return { ok: false, reason: 'No adjacent measure to merge' };
  }

  const isNonRest = e => e && e.kind === 'note' && !e.isRest;
  const isWholeRestEntry = e => e && (e.kind === 'rest' || e.isRest) &&
    !!(e.measureRest || e.isWholeMeasureRest || (e.type === 'whole' && !e.dots));

  for (let pi = 0; pi < model.parts.length; pi++) {
    const part = model.parts[pi];
    const measures = part.measures || [];
    const mA = measures[firstMeasureIndex];
    const mB = measures[firstMeasureIndex + 1];
    if (!mA || !mB) continue;

    const divA = Math.max(1, Math.round(mA.divisions || 1));
    const divB = Math.max(1, Math.round(mB.divisions || 1));
    const commonDiv = sfLcm(divA, divB);
    const scaleA = commonDiv / divA;
    const scaleB = commonDiv / divB;

    const scaleEntries = (list, scale) => {
      if (scale === 1) return;
      for (const e of list || []) {
        if (!e) continue;
        if (e.kind === 'note' || e.kind === 'rest' || e.kind === 'backup' || e.kind === 'forward') {
          e.durationDivs = Math.round((e.durationDivs || 0) * scale);
        }
      }
    };
    scaleEntries(mA.entries, scaleA);
    scaleEntries(mB.entries, scaleB);
    mA.divisions = commonDiv;
    if (scaleA !== 1) mA.hasDivisionsAttr = true;

    const beats = (mA.time && mA.time.beats) || 4;
    const bt = (mA.time && mA.time.beatType) || 4;
    const expectedQ = beats * 4 / bt;
    const expectedDivs = Math.max(1, Math.round(expectedQ * commonDiv));

    const leftFwd = !!(mA.repeats && mA.repeats.fwd);
    const rightBack = (mB.repeats && mB.repeats.back) || 0;
    const rightEnding = (mB.repeats && mB.repeats.ending) || null;
    const rightEndClose = !!(mB.repeats && mB.repeats.endClose);

    // Keep mA's attributes slot, left barlines, and non-barline directions/prints/sounds
    const attrSlots = [];
    const keptLeftBars = [];
    const keptRightBars = [];
    const dirEntries = [];
    const seenRaw = new Set();
    const clefSpots = [mA, mB].map(m => sfMidClefSpots(m).spots.flatMap(s => s.clefs.map(clef => ({ clef, pos: s.pos }))));
    const endOfA = sfClefsAtBarEnd(mA);
    sfDropMidClefs(mA);
    sfDropMidClefs(mB);

    for (const e of mA.entries || []) {
      if (!e) continue;
      if (e.isAttributesSlot) {
        if (!attrSlots.length) attrSlots.push(e);
        continue;
      }
      if (e.kind === 'other' && e.tag === 'barline') {
        const info = _sfClassifyBarline(e.rawXml);
        if (info.isLeft) keptLeftBars.push(e);
        continue;
      }
      if (e.kind === 'other') {
        dirEntries.push(e);
        if (e.rawXml) seenRaw.add(e.rawXml);
      }
    }

    // From mB: drop redundant attributes slot and left barlines; keep right barlines and non-duplicate directions/prints
    for (const e of mB.entries || []) {
      if (!e || e.isAttributesSlot) continue;
      if (e.kind === 'other' && e.tag === 'barline') {
        const info = _sfClassifyBarline(e.rawXml);
        if (info.isRight) keptRightBars.push(e);
        continue;
      }
      if (e.kind === 'other') {
        // Two hairpins can end alike, and each needs its own end.
        if (e.rawXml && seenRaw.has(e.rawXml) && !e.rawXml.includes('<wedge')) continue;
        dirEntries.push(e);
        if (e.rawXml) seenRaw.add(e.rawXml);
      }
    }

    const playableA = (mA.entries || []).filter(e => e && (e.kind === 'note' || e.kind === 'rest'));
    const playableB = (mB.entries || []).filter(e => e && (e.kind === 'note' || e.kind === 'rest'));
    let maxStaffInAB = 1;
    for (const e of playableA.concat(playableB)) {
      const st = e.staff || 1;
      if (st > maxStaffInAB) maxStaffInAB = st;
    }
    const numStaves = Math.max(part.staves || 1, mA.stavesAttr || 1, maxStaffInAB, 1);

    const streams = [];
    for (let s = 1; s <= numStaves; s++) {
      const aStaff = playableA.filter(e => (e.staff || 1) === s);
      const bStaff = playableB.filter(e => (e.staff || 1) === s);
      const hasAnyNote = aStaff.some(isNonRest) || bStaff.some(isNonRest);

      if (!hasAnyNote) {
        const wr = sfMakeEntry({
          kind: 'rest',
          partIndex: pi,
          measureIndex: firstMeasureIndex,
          voice: s === 2 ? '5' : '1',
          staff: s,
          isRest: true,
          measureRest: true,
          type: 'whole',
          dots: 0,
          durationDivs: expectedDivs,
          durationQ: expectedQ,
          onsetQ: 0
        });
        wr.isWholeMeasureRest = true;
        streams.push([wr]);
        continue;
      }

      const voiceOrder = [];
      for (const e of aStaff.concat(bStaff)) {
        const v = e.voice || '1';
        if (!voiceOrder.includes(v)) voiceOrder.push(v);
      }

      for (const v of voiceOrder) {
        const aV = aStaff.filter(e => (e.voice || '1') === v);
        const bV = bStaff.filter(e => (e.voice || '1') === v);
        const sumDivs = list => list.reduce((acc, item) => acc + ((item.isGrace || item.isChord) ? 0 : (item.durationDivs || 0)), 0);
        const keep = { a: true, b: true };

        let combined;
        if (aV.length === 1 && isWholeRestEntry(aV[0]) && bV.some(isNonRest) && sumDivs(bV) >= expectedDivs - 1) {
          combined = bV.slice();
          keep.a = false;
        } else if (bV.length === 1 && isWholeRestEntry(bV[0]) && aV.some(isNonRest) && sumDivs(aV) >= expectedDivs - 1) {
          combined = aV.slice();
          keep.b = false;
        } else {
          combined = aV.concat(bV);
          if (combined.length > 1 && combined.every(isWholeRestEntry)) {
            const wr = sfMakeEntry({
              kind: 'rest',
              partIndex: pi,
              measureIndex: firstMeasureIndex,
              voice: v,
              staff: s,
              isRest: true,
              measureRest: true,
              type: 'whole',
              dots: 0,
              durationDivs: expectedDivs,
              durationQ: expectedQ,
              onsetQ: 0
            });
            wr.isWholeMeasureRest = true;
            combined = [wr];
          }
        }
        // Clef changes go back to their beat, once per staff.
        if (v === voiceOrder[0]) {
          const lengthA = keep.a ? sumDivs(aV) : 0;
          const openingB = _sfGetStaffClef(mB.clefs, s);
          const here = [];
          if (keep.a) here.push(...clefSpots[0].filter(c => c.clef.number === s));
          if (keep.b && openingB) {
            if (!keep.a) _sfSetStaffClef(mA, s, openingB);
            else if (!_sfClefsEqual(endOfA[s], openingB)) here.push({ clef: openingB, pos: lengthA });
            here.push(...clefSpots[1].filter(c => c.clef.number === s).map(c => ({ clef: c.clef, pos: c.pos + lengthA })));
          }
          _sfPlaceMidClefs(combined, here, pi, firstMeasureIndex, numStaves > 1);
        }
        if (combined.length) streams.push(combined);
      }
    }

    const rebuilt = [];
    for (const slot of attrSlots) rebuilt.push(slot);
    if (!attrSlots.length && (mA.hasDivisionsAttr || mA.hasKeyAttr || mA.hasTimeAttr || mA.hasClefAttr || mA.stavesAttr || mA.transposeAttr)) {
      rebuilt.push({
        id: '',
        kind: 'other',
        partIndex: pi,
        measureIndex: firstMeasureIndex,
        tag: 'attributes',
        isAttributesSlot: true,
        rawXml: '',
        tempoBpm: 0,
        onsetQ: 0
      });
    }
    for (const lb of keptLeftBars) rebuilt.push(lb);
    for (const de of dirEntries) rebuilt.push(de);

    let prevStreamEndDivs = 0;
    for (let si = 0; si < streams.length; si++) {
      if (si > 0 && prevStreamEndDivs > 0) {
        rebuilt.push({
          id: '',
          kind: 'backup',
          partIndex: pi,
          measureIndex: firstMeasureIndex,
          durationDivs: prevStreamEndDivs,
          targetDivs: 0,
          durationQ: prevStreamEndDivs / commonDiv,
          onsetQ: 0
        });
      }
      const stream = streams[si];
      let streamDivs = 0;
      for (const item of stream) {
        rebuilt.push(item);
        if (!item.isGrace && !item.isChord) streamDivs += (item.durationDivs || 0);
      }
      prevStreamEndDivs = streamDivs;
    }
    for (const rb of keptRightBars) rebuilt.push(rb);

    mA.repeats = { fwd: leftFwd, back: rightBack, ending: rightEnding, endClose: rightEndClose };
    mA.entries = rebuilt;
    mA.sourceMeasureIndex = null;
    _sfUpdateRepeatBarlineEntries(mA);
    sfRecalcMeasureOnsets(mA);

    const next = measures[firstMeasureIndex + 2];
    if (next) {
      let transferred = false;
      if ((mB.hasDivisionsAttr || divB !== divA) && !next.hasDivisionsAttr) {
        // next already holds its inherited divisions (divB); marking hasDivisionsAttr
        // ensures export emits <divisions> instead of inheriting mA's commonDiv.
        next.hasDivisionsAttr = true;
        transferred = true;
      }
      if (mB.hasKeyAttr && !next.hasKeyAttr) { next.hasKeyAttr = true; transferred = true; }
      if (mB.hasTimeAttr && !next.hasTimeAttr) { next.hasTimeAttr = true; transferred = true; }
      if (mB.stavesAttr && !next.stavesAttr) { next.stavesAttr = mB.stavesAttr; transferred = true; }
      if (mB.transposeAttr && !next.transposeAttr) { next.transposeAttr = Object.assign({}, mB.transposeAttr); transferred = true; }
      if (transferred) _sfEnsureAttributesSlot(next, pi, firstMeasureIndex + 1);
    }

    measures.splice(firstMeasureIndex + 1, 1);
    _sfRenumberMeasures(part);
  }

  _sfShiftAutoRepairs(model, firstMeasureIndex + 1, -1, firstMeasureIndex);
  sfReindexModelParts(model);
  return { ok: true, mergedIndex: firstMeasureIndex };
}

// Which bars the scan marked as starting a line. Parts vote, because one part
// can lose or gain a mark. Pass one page's bars: a part that isn't on that page
// has no marks there, so the count needed is worked out page by page.
function sfLineStartsFromModel(model, measures) {
  const only = measures ? new Set(measures) : null;
  const votes = new Map(), parts = (model && model.parts) || [];
  for (const p of parts) (p.measures || []).forEach((m, mi) => {
    if ((!only || only.has(mi)) && (m.entries || []).some(e => e && e.tag === 'print' && /\bnew-(system|page)\s*=\s*["']yes["']/i.test(e.rawXml || ''))) {
      votes.set(mi, (votes.get(mi) || 0) + 1);
    }
  });
  const need = votes.size ? Math.max(...votes.values()) / 2 : 0;
  return new Set([...votes].filter(([, n]) => n > need).map(([mi]) => mi));
}

// Bars printed in two halves, and how long each half should be (bar index -> quarter notes).
// Hymnals often end a line partway through a bar and finish the bar on the next line: the length
// comes from how much is on the next line, which the staves must agree on. A song that opens
// with a pickup often shortens its last bar to match.
function sfSplitBarLengths(model) {
  const out = new Map();
  const same = (a, b) => Math.abs(a - b) < 0.02;
  // How far each staff's notes reach. A whole-bar rest says nothing about length.
  const reaches = mi => model.parts.flatMap(p => {
    const byStaff = {};
    for (const e of (p.measures[mi] || {}).entries || []) {
      if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord || e.measureRest || (e.kind === 'rest' && e.type === 'whole')) continue;
      byStaff[e.staff || 1] = Math.max(byStaff[e.staff || 1] || 0, (e.onsetQ || 0) + (e.durationQ || 0));
    }
    return Object.values(byStaff);
  });
  // One long note on each side, both read at half length, adds up by accident.
  const halfNote = (mi, fullQ) => model.parts.some(p => [1, 2, 3, 4].some(st => {
    const own = ((p.measures[mi] || {}).entries || []).filter(e =>
      (e.kind === 'note' || e.kind === 'rest') && !e.isGrace && !e.isChord && (e.staff || 1) === st);
    return own.length === 1 && !own[0].measureRest && same(own[0].durationQ, fullQ / 2);
  }));

  const final = model.parts[0].measures.length - 1;
  const endTime = final > 1 && model.parts.every(p => p.measures.length === final + 1) && model.parts[0].measures[final].time;
  if (endTime) {
    const fullQ = endTime.beats * 4 / endTime.beatType;
    const pickup = reaches(0), ends = reaches(final);
    if (pickup.length && ends.length && pickup[0] > 0.02 && pickup[0] < fullQ - 0.02 && pickup.every(q => same(q, pickup[0])) &&
      ends.every(q => same(q, fullQ - pickup[0])) && !(halfNote(0, fullQ) && halfNote(final, fullQ))) out.set(final, fullQ - pickup[0]);
  }

  for (const next of sfLineStartsFromModel(model)) {
    const last = next - 1;
    const a = model.parts[0].measures[last], b = model.parts[0].measures[next];
    if (last < 1 || !a || !b || a.implicit || b.implicit || !a.time || !b.time ||
      a.time.beats !== b.time.beats || a.time.beatType !== b.time.beatType) continue;
    const fullQ = a.time.beats * 4 / a.time.beatType;
    const ends = reaches(last), starts = reaches(next);
    if (!ends.length || !starts.length || starts[0] >= fullQ - 0.02 || !starts.every(q => same(q, starts[0]))) continue;
    const leftQ = fullQ - starts[0];
    if (!ends.some(q => q > leftQ - 0.02)) continue;
    // A full bar, then a repeat or double bar, then a short bar: that one is a new pickup.
    if (!ends.some(q => same(q, leftQ)) && model.parts.some(p => ((p.measures[last] || {}).entries || []).some(e =>
      e.tag === 'barline' && /<repeat\b|heavy|light-light/.test(e.rawXml || '') && !/location="left"/.test(e.rawXml)))) continue;
    // A short final bar alone on its line belongs to the pickup, not to the full bar before it.
    if (out.has(next) && !ends.some(q => same(q, leftQ))) continue;
    if (same(leftQ, starts[0]) && halfNote(last, fullQ) && halfNote(next, fullQ)) continue;
    out.set(last, leftQ);
    // With no staff to confirm the split, the next bar may be the one that's wrong.
    if (ends.some(q => same(q, leftQ))) out.set(next, starts[0]);
  }
  return out;
}

function sfDetectSplitMeasures(model) {
  if (!model || !Array.isArray(model.parts) || !model.parts.length) return [];
  const splitBars = sfSplitBarLengths(model);
  let maxMeasures = 0;
  for (const p of model.parts) {
    if (p.measures && p.measures.length > maxMeasures) maxMeasures = p.measures.length;
  }
  const results = [];
  const isWholeRestEntry = e => e && (e.kind === 'rest' || e.isRest) &&
    !!(e.measureRest || e.isWholeMeasureRest || (e.type === 'whole' && !e.dots));

  const staffStats = (m, staff, expectedQ) => {
    const voiceSums = {};
    let hasNotes = false;
    let hasWholeRest = false;
    for (const e of (m && m.entries) || []) {
      if (!e || (e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord) continue;
      if ((e.staff || 1) !== staff) continue;
      if (e.kind === 'note' && !e.isRest) hasNotes = true;
      if (isWholeRestEntry(e)) hasWholeRest = true;
      const v = e.voice || '1';
      voiceSums[v] = (voiceSums[v] || 0) + (e.durationQ || 0);
    }
    let sumQ = 0;
    const keys = Object.keys(voiceSums);
    for (const k of keys) {
      if (voiceSums[k] > sumQ) sumQ = voiceSums[k];
    }
    if (!hasNotes && hasWholeRest) {
      sumQ = expectedQ;
    }
    return { sumQ, hasNotes, hasEntries: keys.length > 0 };
  };

  let mi = 0;
  while (mi + 1 < maxMeasures) {
    const refA = model.parts[0].measures && model.parts[0].measures[mi];
    const refB = model.parts[0].measures && model.parts[0].measures[mi + 1];
    if (!refA || !refB || !refA.time || !refB.time || refA.implicit) { mi++; continue; }
    if (splitBars.has(mi) && splitBars.has(mi + 1)) { mi += 2; continue; }
    const beats = refA.time.beats;
    const beatType = refA.time.beatType;
    if (!beats || !beatType || refB.time.beats !== beats || refB.time.beatType !== beatType) {
      mi++;
      continue;
    }
    const expectedQ = beats * 4 / beatType;

    let foundMatch = false;
    let disqualified = false;

    for (let pi = 0; pi < model.parts.length; pi++) {
      const part = model.parts[pi];
      const mA = part.measures && part.measures[mi];
      const mB = part.measures && part.measures[mi + 1];
      if (!mA || !mB) continue;

      const staves = new Set();
      for (const e of (mA.entries || []).concat(mB.entries || [])) {
        if (e && (e.kind === 'note' || e.kind === 'rest')) staves.add(e.staff || 1);
      }

      for (const s of staves) {
        const a = staffStats(mA, s, expectedQ);
        const b = staffStats(mB, s, expectedQ);
        if (a.hasNotes && b.hasNotes && a.sumQ + b.sumQ > expectedQ + 0.05) {
          disqualified = true;
          break;
        }
        if ((a.hasNotes || b.hasNotes) &&
            a.sumQ > 0 && a.sumQ < expectedQ - 0.05 &&
            b.sumQ > 0 && b.sumQ < expectedQ - 0.05 &&
            Math.abs(a.sumQ + b.sumQ - expectedQ) <= 0.05) {
          foundMatch = true;
        }
      }
      if (disqualified) break;
    }

    if (foundMatch && !disqualified) {
      const numA = String(refA.number || (mi + 1));
      const numB = String(refB.number || (mi + 2));
      results.push({
        firstMeasureIndex: mi,
        secondMeasureIndex: mi + 1,
        measureNumbers: [numA, numB],
        beats,
        beatType,
        label: 'Bars ' + numA + '–' + numB + ' look like one ' + beats + '/' + beatType + ' bar split in two'
      });
      mi += 2;
    } else {
      mi += 1;
    }
  }

  return results;
}

if (typeof window !== 'undefined') {
  window.sfInsertMeasure = sfInsertMeasure;
  window.sfDeleteMeasure = sfDeleteMeasure;
  window.sfMergeMeasures = sfMergeMeasures;
  window.sfDetectSplitMeasures = sfDetectSplitMeasures;
}
