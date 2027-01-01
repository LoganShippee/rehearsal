'use strict';

// Staff voice swapping/moving and OSMD SVG tap-map builder
// extracted from web/scan-model.js. Loaded before web/scan-model.js via SCAN_FIX_FILES.

function sfSwapMeasureVoices(model, partIndex, measureIndex, staff, v1, v2) {
  const part = model && model.parts && model.parts[partIndex];
  const measure = part && part.measures && part.measures[measureIndex];
  if (!measure || !Array.isArray(measure.entries)) return { ok: false, changed: false };
  const st = staff || 1;
  const a = String(v1 || '1');
  const b = String(v2 || '2');
  if (a === b) return { ok: true, changed: false };
  let changed = false;
  for (const e of measure.entries) {
    if ((e.kind !== 'note' && e.kind !== 'rest' && e.kind !== 'forward') || (e.staff || 1) !== st) continue;
    const ev = String(e.voice || '1');
    if (ev === a) { e.voice = b; changed = true; }
    else if (ev === b) { e.voice = a; changed = true; }
  }
  if (changed) {
    sfReindexModelParts(model);
    sfRecalcMeasureOnsets(measure);
  }
  return { ok: true, changed };
}

function sfNormalizeStaffVoices(model, partIndex, measureIndex, staff) {
  const part = model && model.parts && model.parts[partIndex];
  const measure = part && part.measures && part.measures[measureIndex];
  if (!measure || !Array.isArray(measure.entries)) return { ok: false, changed: false };
  const st = staff || 1;
  const beats = (measure.time && measure.time.beats) || 4;
  const bt = (measure.time && measure.time.beatType) || 4;
  const expectedQ = beats * 4 / bt;
  const byVoice = new Map();
  for (const e of measure.entries) {
    if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || (e.staff || 1) !== st) continue;
    const vid = String(e.voice || '1');
    let info = byVoice.get(vid);
    if (!info) { info = { midis: [], maxEndQ: 0 }; byVoice.set(vid, info); }
    if (!e.isChord) info.maxEndQ = Math.max(info.maxEndQ, (Number(e.onsetQ) || 0) + (Number(e.durationQ) || 0));
    if (e.kind === 'note' && !e.isRest && typeof e.midi === 'number' && isFinite(e.midi)) info.midis.push(e.midi);
  }
  const voices = [...byVoice.keys()].sort((x, y) => Number(x) - Number(y) || x.localeCompare(y));
  if (voices.length !== 2) return { ok: true, changed: false };
  const v1 = voices[0], v2 = voices[1];
  const i1 = byVoice.get(v1), i2 = byVoice.get(v2);
  if (!i1.midis.length || !i2.midis.length) return { ok: true, changed: false };
  if (i1.maxEndQ > expectedQ + 0.01 || i2.maxEndQ > expectedQ + 0.01) return { ok: true, changed: false };
  const med = arr => { const s = arr.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  if (med(i1.midis) < med(i2.midis)) {
    return sfSwapMeasureVoices(model, partIndex, measureIndex, st, v1, v2);
  }
  return { ok: true, changed: false };
}

// The other end of a note's tie, by pitch and exact time, whatever voices sound around it.
function _sfTiedNote(part, measureIndex, note, dir) {
  const [mine, theirs] = dir > 0 ? ['start', 'stop'] : ['stop', 'start'];
  if (!note.ties?.includes(mine)) return null;
  const start = e => Number(e.onsetQ) || 0, end = e => start(e) + (Number(e.durationQ) || 0);
  const tied = mi => (part.measures[mi]?.entries || []).filter(e => e !== note && e.kind === 'note' && !e.isGrace &&
    (e.staff || 1) === (note.staff || 1) && e.ties?.includes(theirs) && sfSameWrittenPitch(e, note));
  const ownVoiceFirst = list => list.find(e => String(e.voice || '1') === String(note.voice || '1')) || list[0] || null;
  const here = tied(measureIndex).filter(e => Math.abs(dir > 0 ? start(e) - end(note) : end(e) - start(note)) < 0.01);
  if (here.length) return ownVoiceFirst(here);
  if (dir < 0 && start(note) > 0.01) return null;
  const beside = tied(measureIndex + dir);
  if (dir > 0) return ownVoiceFirst(beside.filter(e => start(e) < 0.01));
  const lastEnd = Math.max(...beside.map(end));
  return ownVoiceFirst(beside.filter(e => end(e) > lastEnd - 0.01));
}

// Puts notes over a rest or gap their voice already has at that beat, keeping what is left of it on
// both sides. false: that voice has no silence there long enough, or already has a note in the way.
function _sfPlaceInSilence(measure, notes, onsetDivs, durDivs) {
  const { staff, voice, partIndex, measureIndex } = notes[0];
  const from = e => Math.round((Number(e.onsetQ) || 0) * measure.divisions);
  const busy = measure.entries.some(e => e.kind === 'note' && !e.isGrace && String(e.voice) === String(voice) &&
    (e.staff || 1) === (staff || 1) && from(e) < onsetDivs + durDivs && from(e) + e.durationDivs > onsetDivs);
  const isSilence = e => (e.kind === 'rest' || e.kind === 'forward') && !e.isGrace && !e.timeModification &&
    e.voice && String(e.voice) === String(voice) && (e.staff || 1) === (staff || 1);
  const first = busy || !durDivs ? -1 : measure.entries.findIndex(e => isSilence(e) && from(e) <= onsetDivs && from(e) + e.durationDivs > onsetDivs);
  if (first < 0) return false;
  let silence = measure.entries[first], last = first;
  while (from(measure.entries[last]) + measure.entries[last].durationDivs < onsetDivs + durDivs) {
    if (!measure.entries[last + 1] || !isSilence(measure.entries[last + 1])) return false;
    last++;
  }
  if (last > first) {   // several rests in a row: treat the ones under the note as one
    const run = measure.entries.slice(first, last + 1), gap = run.find(e => e.kind === 'forward');
    const total = run.reduce((sum, e) => sum + e.durationDivs, 0);
    silence = sfMakeEntry({ kind: gap ? 'forward' : 'rest', partIndex, measureIndex, staff, voice, durationDivs: total,
      durationQ: total / measure.divisions, onsetQ: silence.onsetQ, isGap: gap?.isGap });
    measure.entries.splice(first, run.length, silence);
  }
  if (silence.kind === 'rest' && notes[0].timeModification) {
    // What is left beside a triplet note is no ordinary rest, so leave a gap to fill.
    const gap = sfMakeEntry({ kind: 'forward', partIndex, measureIndex, staff, voice,
      durationDivs: silence.durationDivs, durationQ: silence.durationQ, onsetQ: silence.onsetQ, isGap: true });
    measure.entries[measure.entries.indexOf(silence)] = gap;
    silence = gap;
  }
  if (sfSplitSilenceAt(measure, silence, onsetDivs / measure.divisions) < 0) return false;
  const left = silence.durationDivs - durDivs;
  const after = !left ? [] : silence.kind === 'forward'
    ? [sfMakeEntry({ kind: 'forward', partIndex, measureIndex, staff, voice, durationDivs: left, isGap: silence.isGap })]
    : sfDecomposeRestDivs(left, measure.divisions).map(r => sfMakeEntry({ ...r, kind: 'rest', partIndex, measureIndex, staff, voice }));
  measure.entries.splice(measure.entries.indexOf(silence), 1, ...notes, ...after);
  return true;
}

// Gets a note ready to leave its chord. Words, beams, slurs, staccatos and so on belong to the chord.
function _sfLeaveChord(entry, chord) {
  const stays = entry.isChord ? chord[0] : chord[1];
  if (!entry.isChord) _sfTransferChordHeadProps(entry, stays, chord);
  else if (entry.lyrics?.length && !stays.lyrics?.length) stays.lyrics = entry.lyrics.map(l => ({ ...l }));
  const notations = /<notations\b[^>]*>([\s\S]*?)<\/notations>/g;
  const marks = [...String(entry.extraXml || '').matchAll(notations)].map(m => m[1]).join('')
    .replace(/<(tied|tuplet)\b[^>]*\/>|<tuplet\b[^>]*>[\s\S]*?<\/tuplet>/g, '').trim();
  const xml = String(stays.extraXml || '');
  if (marks && !xml.includes(marks)) {
    stays.extraXml = /<\/notations>/.test(xml) ? xml.replace('</notations>', () => `${marks}</notations>`) : `${xml}<notations>${marks}</notations>`;
  }
  entry.isChord = false;
  entry.lyrics = [];
  entry.extraXml = sfStripRestIncompatibleXml(String(entry.extraXml || '').replace(notations, ''));
}

// onlyNote: take just this note out of its chord; the rest of the chord stays where it is.
function sfMoveEntryToVoice(model, entryId, targetVoice, onlyNote) {
  const found = sfFindEntry(model, entryId);
  if (!found || (found.entry.kind !== 'note' && found.entry.kind !== 'rest')) {
    return { ok: false, changed: false, entry: null };
  }
  const { measure, partIndex, measureIndex, entry, entryIndex } = found;
  const st = entry.staff || 1;
  const oldVoice = String(entry.voice || '1');
  const nextVoice = String(targetVoice || (oldVoice === '1' ? '2' : '1'));
  if (oldVoice === nextVoice) return { ok: true, changed: false, entry };

  const div = measure.divisions || 1;
  const chord = entry.kind === 'note' ? sfCollectChordGroup(measure, entryIndex) : [entry];
  const split = !!onlyNote && chord.length > 1;
  const group = split ? [entry] : chord;
  const startIdx = measure.entries.indexOf(group[0]);
  const durDivs = group[0].durationDivs || 0;
  const onsetDivs = Math.round((Number(group[0].onsetQ) || 0) * div);

  // Replace the moved group in its old voice with a forward gap (or rests) of equal duration so later notes keep their beat.
  const joins = entry.kind === 'note' && !entry.isGrace && measure.entries.find(e => e.kind === 'note' && !e.isGrace && !e.isChord &&
    String(e.voice || '1') === nextVoice && (e.staff || 1) === st && Math.abs((Number(e.onsetQ) || 0) - (Number(entry.onsetQ) || 0)) < 0.01);
  const joinGroup = joins ? sfCollectChordGroup(measure, measure.entries.indexOf(joins)) : [];
  const endQ = e => (Number(e.onsetQ) || 0) + (Number(e.durationQ) || 0);
  const inTheWay = entry.kind === 'note' && !entry.isGrace && !joins && measure.entries.some(e => e.kind === 'note' && !e.isGrace &&
    String(e.voice || '1') === nextVoice && (e.staff || 1) === st && (Number(e.onsetQ) || 0) < endQ(group[0]) - 0.01 && endQ(e) > (Number(group[0].onsetQ) || 0) + 0.01);
  if (inTheWay) return { ok: false, changed: false, entry, reason: 'overlap' };
  if (joinGroup.some(g => group.some(n => sfSameWrittenPitch(g, n)))) return { ok: false, changed: false, entry, reason: 'same-note' };

  // A tie can't reach across voices.
  for (const g of group) {
    const nextPartner = _sfTiedNote(found.part, measureIndex, g, 1), prevPartner = _sfTiedNote(found.part, measureIndex, g, -1);
    if (nextPartner) { sfRemoveTieType(g, 'start'); sfRemoveTieType(nextPartner, 'stop'); }
    if (prevPartner) { sfRemoveTieType(g, 'stop'); sfRemoveTieType(prevPartner, 'start'); }
  }
  if (split) _sfLeaveChord(entry, chord);
  const clones = group.map(g => Object.assign({}, g, { voice: nextVoice }));
  if (split) {
    measure.entries.splice(startIdx, 1);
  } else if (durDivs > 0) {
    const gap = sfMakeEntry({
      kind: 'forward', partIndex, measureIndex, staff: st, voice: oldVoice,
      durationDivs: durDivs, durationQ: durDivs / div
    });
    measure.entries.splice(startIdx, group.length, gap);
  } else {
    measure.entries.splice(startIdx, group.length);
  }

  if (joins) {
    // That voice already has a note on this beat: stack them, at the length it has.
    const { durationDivs, durationQ, type, dots, timeModification } = joins;
    const verse = l => String(l.number || '1'), taken = new Set(joinGroup.flatMap(g => (g.lyrics || []).map(verse)));
    const words = clones.flatMap(c => c.lyrics || []).filter(l => !taken.has(verse(l)));
    if (words.length) joins.lyrics = [...(joins.lyrics || []), ...words.map(l => ({ ...l }))];
    for (const c of clones) {
      Object.assign(c, { isChord: true, lyrics: [], durationDivs, durationQ, type, dots, timeModification: timeModification ? { ...timeModification } : null });
      c.extraXml = sfStripRestIncompatibleXml(c.extraXml).replace(/<tuplet\b[^>]*\/>|<tuplet\b[^>]*>[\s\S]*?<\/tuplet>/g, '');
    }
    measure.entries.splice(measure.entries.indexOf(joinGroup[joinGroup.length - 1]) + 1, 0, ...clones);
  }
  if (joins || _sfPlaceInSilence(measure, clones, onsetDivs, durDivs)) {
    sfReindexModelParts(model);
    sfRecalcMeasureOnsets(measure);
    return { ok: true, changed: true, entry: clones[0] };
  }

  // Insert a backup to the target onset (or append a new stream for targetVoice) and place the moved group at the exact beat.
  const barIdx = measure.entries.findIndex(e => e.tag === 'barline' && !_sfClassifyBarline(e.rawXml).isLeft);
  const insertAt = barIdx >= 0 ? barIdx : measure.entries.length;
  const inserted = [];
  inserted.push(sfMakeEntry({
    kind: 'backup', partIndex, measureIndex, durationDivs: 0, targetDivs: 0
  }));
  if (onsetDivs > 0) {
    inserted.push(sfMakeEntry({
      kind: 'forward', partIndex, measureIndex, staff: st, voice: nextVoice,
      durationDivs: onsetDivs, durationQ: onsetDivs / div
    }));
  }
  inserted.push(...clones);
  measure.entries.splice(insertAt, 0, ...inserted);
  sfReindexModelParts(model);
  sfRecalcMeasureOnsets(measure);
  return { ok: true, changed: true, entry: clones[0] };
}

function sfBuildTapMap(model, osmdMeasureList, instruments, svgRoot) {
  const byNoteId = new Map();
  const entries = [];
  if (!model || !Array.isArray(osmdMeasureList)) return { byNoteId, entries, ties: [] };

  for (let mi = 0; mi < osmdMeasureList.length; mi++) {
    const staffs = osmdMeasureList[mi] || [];
    const usedIds = new Set();

    for (let gmIdx = 0; gmIdx < staffs.length; gmIdx++) {
      const gm = staffs[gmIdx];
      if (!gm) continue;
      if (gm.ParentStaff && gm.ParentStaff.ParentInstrument && gm.ParentStaff.ParentInstrument.Visible === false) {
        continue;
      }

      const pi = sfResolvePartIndex(model, gm, gmIdx, instruments);
      const part = model.parts[pi];
      if (!part) continue;
      const measure = part.measures[mi];
      if (!measure) continue;

      const staffNum = (gm.ParentStaff && gm.ParentStaff.Id) || gm.staffIndex || 1;
      const candidates = [];
      for (let ei = 0; ei < measure.entries.length; ei++) {
        const e = measure.entries[ei];
        if ((e.kind === 'note' || e.kind === 'rest') && !e.isGrace) {
          candidates.push({ entry: e, ei });
        }
      }

      for (const se of gm.staffEntries || []) {
        const seTs = (se.relInMeasureTimestamp && isFinite(se.relInMeasureTimestamp.RealValue))
          ? se.relInMeasureTimestamp.RealValue * 4
          : ((se.sourceStaffEntry && se.sourceStaffEntry.Timestamp && isFinite(se.sourceStaffEntry.Timestamp.RealValue))
            ? se.sourceStaffEntry.Timestamp.RealValue * 4
            : (typeof se.onsetQ === 'number' ? se.onsetQ : NaN));

        for (const gve of se.graphicalVoiceEntries || []) {
          const rawVid = (gve.parentVoiceEntry && gve.parentVoiceEntry.ParentVoice && gve.parentVoiceEntry.ParentVoice.VoiceId != null)
            ? gve.parentVoiceEntry.ParentVoice.VoiceId
            : (gve.voiceId != null ? gve.voiceId : null);
          const vid = rawVid != null ? String(rawVid) : '';

          for (const gn of gve.notes || []) {
            const sn = gn.sourceNote || gn;
            const isRest = typeof sn.isRest === 'function'
              ? !!sn.isRest()
              : (sn.isRest === true || sn.isRestFlag === true || (!sn.Pitch && !sn.pitch && sn.midi == null && sn.halfTone == null));
            const midiCands = isRest ? [] : sfExtractOsmdMidiCandidates(sn);
            const gnOnsetQ = isFinite(seTs)
              ? seTs
              : ((sn.VoiceEntry && sn.VoiceEntry.Timestamp && isFinite(sn.VoiceEntry.Timestamp.RealValue))
                ? sn.VoiceEntry.Timestamp.RealValue * 4
                : (typeof sn.onsetQ === 'number' ? sn.onsetQ : NaN));
            const durQ = (sn.Length && isFinite(sn.Length.RealValue))
              ? sn.Length.RealValue * 4
              : (typeof sn.durationQ === 'number' ? sn.durationQ : NaN);

            let best = null;
            let bestCost = Infinity;

            for (const c of candidates) {
              const e = c.entry;
              if (usedIds.has(e.id)) continue;
              if (e.isRest !== isRest) continue;

              let cost = c.ei * 1e-4;
              if (isFinite(gnOnsetQ)) {
                const dt = Math.abs(e.onsetQ - gnOnsetQ);
                if (dt > 0.25) continue;
                cost += dt * 100;
              }
              if (vid && e.voice !== vid) {
                cost += 5;
              }
              if (part.staves > 1 && e.staff !== staffNum) {
                cost += 10;
              }
              if (!isRest && midiCands.length && e.midi !== null) {
                let minPitchDiff = Infinity;
                for (let k = 0; k < midiCands.length; k++) {
                  const m = midiCands[k];
                  // Match against written MIDI first, also accept sounding MIDI if OSMD transposed pitch
                  const dWritten = Math.abs(m - e.midi) + (k > 0 ? 0.01 : 0);
                  const dSound = e.soundingMidi !== null ? (Math.abs(m - e.soundingMidi) + 0.05) : Infinity;
                  const d = Math.min(dWritten, dSound);
                  if (d < minPitchDiff) minPitchDiff = d;
                }
                cost += minPitchDiff * 20;
              }
              if (isFinite(durQ)) {
                cost += Math.abs(e.durationQ - durQ) * 2;
              }

              if (cost < bestCost) {
                bestCost = cost;
                best = e;
              }
            }

            if (!best) continue;
            usedIds.add(best.id);

            const staveSvgEl = (typeof gn.getSVGGElement === 'function')
              ? gn.getSVGGElement()
              : (gn.svgEl || null);
            const noteheads = (typeof gn.getNoteheadSVGs === 'function')
              ? gn.getNoteheadSVGs()
              : (staveSvgEl && typeof staveSvgEl.querySelectorAll === 'function'
                  ? Array.from(staveSvgEl.querySelectorAll('.vf-notehead'))
                  : []);
            const isChordVisual = ((gve.notes && gve.notes.length > 1) || noteheads.length > 1) && noteheads.length > 1;
            const nhIdx = (typeof gn.vfnoteIndex === 'number' && gn.vfnoteIndex >= 0 && gn.vfnoteIndex < noteheads.length)
              ? gn.vfnoteIndex
              : -1;
            const svgEl = (isChordVisual && nhIdx >= 0) ? noteheads[nhIdx] : staveSvgEl;
            if (isChordVisual && svgEl !== staveSvgEl && staveSvgEl && typeof staveSvgEl.removeAttribute === 'function') {
              staveSvgEl.removeAttribute('data-sf-note');
            }
            if (svgEl && typeof svgEl.setAttribute === 'function') {
              svgEl.setAttribute('data-sf-note', best.id);
              svgEl.setAttribute('data-sf-measure', String(mi));
              svgEl.setAttribute('data-sf-kind', best.isRest ? 'rest' : 'note');
              if (isChordVisual && nhIdx >= 0) svgEl.setAttribute('data-sf-chord', '1');
            }

            const rec = {
              noteId: best.id,
              partIndex: pi,
              measureIndex: mi,
              voice: best.voice,
              isRest: best.isRest,
              onsetQ: best.onsetQ,
              midi: best.midi,
              entry: best,
              gn,
              gm,
              se,
              svgEl
            };
            byNoteId.set(best.id, rec);
            entries.push(rec);
          }
        }
      }
    }
  }

  const ties = [];
  if (svgRoot && typeof svgRoot.querySelectorAll === 'function') {
    const textEls = Array.from(svgRoot.querySelectorAll('text'));
    const taggedTexts = new Set();
    const getBox = el => {
      if (!el) return null;
      if (typeof el.getBoundingClientRect === 'function') return el.getBoundingClientRect();
      if (typeof el.getBBox === 'function') {
        const b = el.getBBox();
        return { left: b.x, right: b.x + b.width, top: b.y, bottom: b.y + b.height, width: b.width, height: b.height };
      }
      return null;
    };

    const normSvgTxt = s => String(s || '')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .trim()
      .replace(/-+$/, '')
      .trim();

    // Tag rendered lyric <text> elements near matched notes (all verses)
    for (const rec of entries) {
      if (rec.isRest || !rec.svgEl) continue;
      const noteBox = getBox(rec.svgEl);
      if (!noteBox) continue;
      const verseItems = [];
      if (Array.isArray(rec.entry.lyrics) && rec.entry.lyrics.length) {
        const sorted = rec.entry.lyrics.slice().sort((a, b) => (Number(a.number) || 1) - (Number(b.number) || 1));
        for (const lyr of sorted) {
          if (lyr && lyr.text) verseItems.push({ verse: Number(lyr.number) || 1, text: lyr.text });
        }
      } else {
        const lyr1 = sfGetNoteLyric(rec.entry, 1);
        if (lyr1) verseItems.push({ verse: 1, text: lyr1 });
      }
      if (!verseItems.length) continue;

      for (const vi of verseItems) {
        const cleanLyr = normSvgTxt(vi.text);
        if (!cleanLyr) continue;
        let bestText = null;
        let bestDist = Infinity;
        for (const tEl of textEls) {
          if (taggedTexts.has(tEl)) continue;
          const tNorm = normSvgTxt(tEl.textContent);
          if (!tNorm || tNorm !== cleanLyr) continue;
          const tBox = getBox(tEl);
          if (!tBox) continue;
          const dx = Math.abs((tBox.left + tBox.width / 2) - (noteBox.left + noteBox.width / 2));
          const dy = tBox.top - noteBox.bottom;
          if (dx <= 48 && dy >= -10 && dy <= 200) {
            const d = dx + Math.abs(dy) * 0.25;
            if (d < bestDist) { bestDist = d; bestText = tEl; }
          }
        }
        if (bestText) {
          taggedTexts.add(bestText);
          bestText.setAttribute('data-sf-lyric', rec.noteId);
          bestText.setAttribute('data-sf-lyric-verse', String(vi.verse));
          bestText.setAttribute('data-sf-measure', String(rec.measureIndex));
        }
      }
    }

    const dynEls = Array.from(svgRoot.querySelectorAll('.vf-dynamics, g[class*="dynamic"]'));

    // Tag rendered direction <words> & <dynamics> elements inside each measure's x-span
    for (let mi = 0; mi < osmdMeasureList.length; mi++) {
      const staffs = osmdMeasureList[mi] || [];
      let mLeft = Infinity, mRight = -Infinity;
      for (const rec of entries) {
        if (rec.measureIndex !== mi || !rec.svgEl) continue;
        const b = getBox(rec.svgEl);
        if (b) {
          if (b.left < mLeft) mLeft = b.left;
          if (b.right > mRight) mRight = b.right;
        }
      }
      if (!isFinite(mLeft)) {
        for (const gm of staffs) {
          const gEl = gm && typeof gm.getSVGGElement === 'function' ? gm.getSVGGElement() : null;
          const b = getBox(gEl);
          if (b) {
            if (b.left < mLeft) mLeft = b.left;
            if (b.right > mRight) mRight = b.right;
          }
        }
      }
      if (!isFinite(mLeft)) continue;

      for (const part of model.parts || []) {
        const m = part.measures && part.measures[mi];
        if (!m) continue;
        for (const e of m.entries || []) {
          if (e.kind !== 'other' || e.tag !== 'direction') continue;
          const txt = sfGetDirectionText(e);
          const normTxt = normSvgTxt(txt);
          const isDynamic = e.markingKind === 'dynamic' || (e.rawXml && e.rawXml.includes('<dynamics'));
          const metroMatch = (!normTxt && e.rawXml) ? e.rawXml.match(/<per-minute>\s*([^<]+?)\s*<\/per-minute>/) : null;
          const metroBpm = metroMatch ? metroMatch[1].trim() : '';
          let matchedEl = null;

          if (normTxt) {
            for (const tEl of textEls) {
              if (taggedTexts.has(tEl)) continue;
              if (normSvgTxt(tEl.textContent) !== normTxt) continue;
              const tBox = getBox(tEl);
              if (tBox && tBox.left >= mLeft - 36 && tBox.left <= mRight + 36) {
                matchedEl = tEl;
                break;
              }
            }
          }
          if (!matchedEl && metroBpm) {
            const metroRe = new RegExp('(?:^|[=♩♪]\\s*)' + metroBpm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:\\b|$)');
            for (const tEl of textEls) {
              if (taggedTexts.has(tEl)) continue;
              const tNorm = normSvgTxt(tEl.textContent);
              if (!tNorm || !metroRe.test(tNorm)) continue;
              const tBox = getBox(tEl);
              if (tBox && tBox.left >= mLeft - 36 && tBox.left <= mRight + 36) {
                matchedEl = tEl;
                break;
              }
            }
          }
          if (!matchedEl && isDynamic) {
            for (const dEl of dynEls) {
              if (taggedTexts.has(dEl)) continue;
              const dBox = getBox(dEl);
              if (dBox && dBox.left >= mLeft - 36 && dBox.left <= mRight + 36) {
                matchedEl = dEl;
                break;
              }
            }
          }
          if (matchedEl) {
            taggedTexts.add(matchedEl);
            matchedEl.setAttribute('data-sf-dir', e.id);
            matchedEl.setAttribute('data-sf-measure', String(mi));
          }
        }
      }
    }

    // Tag rendered header / credit / title / composer <text> elements
    const hdrItems = sfGetHeaderTexts(model);
    if (hdrItems.length) {
      const normHdr = s => normSvgTxt(s).replace(/\s+/g, ' ').toLowerCase();
      for (const tEl of textEls) {
        if (taggedTexts.has(tEl)) continue;
        if (tEl.getAttribute && (tEl.getAttribute('data-sf-lyric') || tEl.getAttribute('data-sf-dir'))) continue;
        const tRaw = (tEl.textContent || '').trim();
        const tNorm = normHdr(tRaw);
        if (!tNorm) continue;
        const hit = hdrItems.find(h => {
          const hNorm = normHdr(h.text);
          if (!hNorm) return false;
          if (hNorm === tNorm) return true;
          return tNorm.length >= 3 && (hNorm.includes(tNorm) || tNorm.includes(hNorm));
        });
        if (hit) {
          taggedTexts.add(tEl);
          tEl.setAttribute('data-sf-header', '1');
          tEl.setAttribute('data-sf-header-text', hit.text);
        }
      }
    }

    // Tag rendered tie SVG arcs (.vf-stavetie, g[class*="tie"], path[class*="tie"])
    const tieStarts = entries.filter(r => !r.isRest && r.svgEl && Array.isArray(r.entry.ties) && r.entry.ties.includes('start'));
    if (tieStarts.length) {
      const rawTieEls = Array.from(svgRoot.querySelectorAll('.vf-stavetie, g[class*="tie"], path[class*="tie"]'));
      const tieElSet = new Set(rawTieEls);
      for (const tieEl of rawTieEls) {
        const cls = String((tieEl.getAttribute && tieEl.getAttribute('class')) || (tieEl.className && tieEl.className.baseVal) || tieEl.className || '').toLowerCase();
        if (cls.includes('slur')) continue;
        if (tieEl.parentElement && tieElSet.has(tieEl.parentElement)) continue;
        const tBox = getBox(tieEl);
        if (!tBox) continue;
        const tx = tBox.left;
        const ty = tBox.top + (tBox.height || 0) / 2;
        let bestRec = null;
        let bestDist = Infinity;
        for (const rec of tieStarts) {
          const nBox = getBox(rec.svgEl);
          if (!nBox) continue;
          const nx = nBox.left + (nBox.width || 0) / 2;
          const ny = nBox.top + (nBox.height || 0) / 2;
          const d = Math.abs(tx - nx) + Math.abs(ty - ny) * 1.5;
          if (d < bestDist && d <= 200) {
            bestDist = d;
            bestRec = rec;
          }
        }
        if (bestRec) {
          tieEl.setAttribute('data-sf-tie', bestRec.noteId);
          tieEl.setAttribute('data-sf-measure', String(bestRec.measureIndex));
          ties.push({ noteId: bestRec.noteId, measureIndex: bestRec.measureIndex, el: tieEl, entry: bestRec.entry });
        }
      }
    }
  }

  return { byNoteId, entries, ties };
}

if (typeof window !== 'undefined') {
  window.sfSwapMeasureVoices = sfSwapMeasureVoices;
  window.sfNormalizeStaffVoices = sfNormalizeStaffVoices;
  window.sfMoveEntryToVoice = sfMoveEntryToVoice;
}
