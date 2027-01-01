'use strict';
/* Rehearsal Scan & Fix — Measure & Multi-Staff Copy / Paste (All vs Rhythm-Only).
   Loaded right before web/scan-model.js in SCAN_FIX_FILES. */

function sfStaffDisplayLabel(part, staffNum) {
  if (!staffNum) return null;
  const clef = sfResolveClefForStaff(part, 0, staffNum);
  if (clef && clef.sign === 'G') return 'Treble';
  if (clef && clef.sign === 'F') return 'Bass';
  if (clef && clef.sign === 'C' && clef.line === 4) return 'Tenor';
  if (clef && clef.sign === 'C') return 'Alto';
  return 'Staff ' + staffNum;
}

function sfCopyMeasures(model, partIndex, startMeasureIdx, endMeasureIdx, mode, staff) {
  const part = model && model.parts && model.parts[partIndex];
  if (!part || !Array.isArray(part.measures) || !part.measures.length) return null;

  const maxIdx = part.measures.length - 1;
  let a = Math.max(0, Math.min(maxIdx, Math.trunc(Number(startMeasureIdx) || 0)));
  let b = (endMeasureIdx === undefined || endMeasureIdx === null)
    ? a
    : Math.max(0, Math.min(maxIdx, Math.trunc(Number(endMeasureIdx) || 0)));
  if (a > b) { const t = a; a = b; b = t; }

  const copyMode = mode === 'rhythm' ? 'rhythm' : 'all';
  const targetStaff = staff != null ? Math.trunc(Number(staff)) : null;
  const copiedMeasures = [];

  for (let mi = a; mi <= b; mi++) {
    const m = part.measures[mi];
    const copiedEntries = [];
    const copyEntry = e => {
      if (copyMode === 'all') {
        if (e.kind === 'note' || e.kind === 'rest' || e.kind === 'backup' || e.kind === 'forward' ||
            (e.kind === 'other' && e.tag === 'direction' && !e.tempoBpm)) {
          copiedEntries.push(JSON.parse(JSON.stringify(e)));
        }
      } else if (e.kind === 'note' || e.kind === 'rest' || e.kind === 'backup' || e.kind === 'forward') {
        if (e.kind === 'note' && e.isChord) return;
        copiedEntries.push({
          kind: e.kind,
          isRest: !!e.isRest,
          measureRest: !!e.measureRest,
          isChord: false,
          spoken: !!e.spoken,
          voice: e.voice || '1',
          staff: e.staff || 1,
          durationDivs: e.durationDivs || 0,
          durationQ: e.durationQ || 0,
          type: e.type || null,
          dots: e.dots || 0,
          ties: Array.isArray(e.ties) ? e.ties.slice() : [],
          targetDivs: e.kind === 'backup' ? e.targetDivs : undefined,
          ...(e.isGap ? { isGap: true } : {})
        });
      }
    };
    if (targetStaff != null) {
      let wroteStream = false;
      for (const stream of sfSplitMeasureStreams(m.entries)) {
        if (stream.staff !== targetStaff) continue;
        if (wroteStream) {
          copiedEntries.push(stream.backup ? JSON.parse(JSON.stringify(stream.backup)) : {
            kind: 'backup', durationDivs: 0, durationQ: 0, targetDivs: 0, voice: null, staff: null, onsetQ: 0, extraXml: ''
          });
        }
        for (const e of stream.entries) copyEntry(e);
        wroteStream = true;
      }
    } else {
      for (const e of m.entries || []) copyEntry(e);
    }
    copiedMeasures.push({
      divisions: m.divisions || 1,
      number: m.number,
      entries: copiedEntries
    });
  }

  return {
    mode: copyMode,
    partIndex,
    partName: part.name || ('Part ' + (partIndex + 1)),
    staff: targetStaff,
    staffLabel: targetStaff != null ? sfStaffDisplayLabel(part, targetStaff) : null,
    count: copiedMeasures.length,
    startMeasureIndex: a,
    endMeasureIndex: b,
    startNumber: part.measures[a].number,
    endNumber: part.measures[b].number,
    measures: copiedMeasures
  };
}

function sfExtractLyricXml(extraXml) {
  if (!extraXml || !extraXml.trim()) return '';
  try {
    return sfParseExtraWrap(extraXml)
      .filter(c => c.type === 'element' && c.tag === 'lyric')
      .map(sfSerializeXmlNode)
      .join('');
  } catch {
    return '';
  }
}

function sfSetDirectionStaff(rawXml, destStaff) {
  if (!rawXml) return rawXml;
  if (/<staff>\s*\d+\s*<\/staff>/.test(rawXml)) {
    return rawXml.replace(/<staff>\s*\d+\s*<\/staff>/, `<staff>${destStaff}</staff>`);
  }
  return rawXml.replace(/<\/direction>/, `<staff>${destStaff}</staff></direction>`);
}

function sfPasteMeasures(model, clipboard, targetPartIndex, targetStartMeasureIdx, targetStaff) {
  const part = model && model.parts && model.parts[targetPartIndex];
  if (!part || !Array.isArray(part.measures) || !clipboard || !Array.isArray(clipboard.measures) || !clipboard.measures.length) {
    return { ok: false, changed: false, pastedCount: 0, startMeasureIndex: -1, endMeasureIndex: -1, firstEntryId: null };
  }
  const startMi = Math.trunc(Number(targetStartMeasureIdx) || 0);
  if (startMi < 0 || startMi >= part.measures.length) {
    return { ok: false, changed: false, pastedCount: 0, startMeasureIndex: -1, endMeasureIndex: -1, firstEntryId: null };
  }

  const numStaves = part.staves || 1;
  const clipHasMultiStaves = clipboard.staff == null && clipboard.measures.some(cm => {
    const staves = new Set();
    for (const se of cm.entries || []) {
      if (se.kind === 'note' || se.kind === 'rest' || (se.kind === 'forward' && se.staff)) {
        staves.add(sfGetEntryStaff(se));
      }
    }
    return staves.size > 1;
  });
  // One hand of a piano pasted onto a one-line part belongs to that line, whichever hand it came from.
  const handOntoLine = !clipHasMultiStaves && numStaves === 1 && clipboard.measures.some(cm =>
    (cm.entries || []).some(se => (se.kind === 'note' || se.kind === 'rest') && sfGetEntryStaff(se) > 1));
  const destStaff = handOntoLine || (!clipHasMultiStaves && numStaves > 1 && (targetStaff != null || clipboard.staff != null))
    ? Math.max(1, Math.min(numStaves, Math.trunc(Number(targetStaff != null ? targetStaff : clipboard.staff)) || 1))
    : null;
  const pasteMode = clipboard.mode === 'rhythm' ? 'rhythm' : 'all';
  const pastedCount = Math.min(clipboard.measures.length, part.measures.length - startMi);
  let firstEntryId = null;

  for (let k = 0; k < pastedCount; k++) {
    const mi = startMi + k;
    const srcM = clipboard.measures[k];
    const dstM = part.measures[mi];
    const srcDiv = srcM.divisions || 1;
    const dstDiv = dstM.divisions || 1;
    const nextDiv = sfLcm(srcDiv, dstDiv);
    const dstScale = nextDiv / dstDiv;
    const srcScale = nextDiv / srcDiv;
    dstM.divisions = nextDiv;
    sfDropMidClefs(dstM, destStaff);

    const preserved = [];
    const entriesByOtherStaff = {};
    const otherVoices = new Set();
    for (let st = 1; st <= numStaves; st++) entriesByOtherStaff[st] = [];

    const scaleEntry = e => {
      if (dstScale !== 1 && e.durationDivs) e.durationDivs = Math.round(e.durationDivs * dstScale);
      if (dstScale !== 1 && e.kind === 'backup' && typeof e.targetDivs === 'number' && isFinite(e.targetDivs)) {
        e.targetDivs = Math.round(e.targetDivs * dstScale);
      }
      if ((e.kind === 'note' || e.kind === 'rest') && !e.isGrace) {
        e.durationQ = (e.durationDivs || 0) / nextDiv;
      }
    };
    for (const e of dstM.entries || []) {
      scaleEntry(e);
      if (sfIsStructuralEntry(e)) {
        preserved.push(e);
      } else if (destStaff == null && pasteMode === 'rhythm' && e.kind === 'other') {
        preserved.push(e);
      }
    }
    if (destStaff != null) {
      for (const stream of sfSplitMeasureStreams(dstM.entries)) {
        if (stream.staff !== destStaff) {
          const bucket = entriesByOtherStaff[stream.staff] || (entriesByOtherStaff[stream.staff] = []);
          if (bucket.length > 0 && stream.backup) bucket.push(stream.backup);
          for (const e of stream.entries) {
            if ((e.kind === 'note' || e.kind === 'rest') && e.voice) otherVoices.add(e.voice);
            bucket.push(e);
          }
        } else if (pasteMode === 'rhythm') {
          for (const e of stream.entries) {
            if (e.kind === 'other') (entriesByOtherStaff[destStaff] || (entriesByOtherStaff[destStaff] = [])).push(e);
          }
        }
      }
    }
    const head = preserved.filter(e => e.tag !== 'barline');
    const tail = preserved.filter(e => e.tag === 'barline');

    const voiceRemap = {};
    const resolvePastedVoice = v => {
      const orig = String(v || (destStaff === 2 ? '5' : '1'));
      if (destStaff == null || (!otherVoices.has(orig) && !handOntoLine)) return orig;
      if (voiceRemap[orig]) return voiceRemap[orig];
      const candidates = destStaff === 1
        ? ['1', '2', '3', '4', '5', '6', '7', '8']
        : ['5', '6', '7', '8', '1', '2', '3', '4'];
      const picked = candidates.find(c => !otherVoices.has(c)) || String(destStaff + 10);
      voiceRemap[orig] = picked;
      otherVoices.add(picked);
      return picked;
    };

    let pastedEntries = [];
    if (pasteMode === 'all') {
      const tr = dstM.activeTranspose || part.transpose;
      const trSemis = sfTransposeSemis(tr);
      let wroteSrc = false;
      for (const se of srcM.entries || []) {
        if (destStaff != null && se.kind === 'backup' && !wroteSrc) continue;
        if (sfMidClefEntries([se]).length) continue;   // notes are pasted, not the clef they were read in
        const clone = JSON.parse(JSON.stringify(se));
        clone.partIndex = targetPartIndex;
        clone.measureIndex = mi;
        if (destStaff != null) {
          if (clone.kind === 'note' || clone.kind === 'rest' || clone.kind === 'forward') {
            clone.staff = destStaff;
            if (clone.voice || clone.kind !== 'forward') clone.voice = resolvePastedVoice(clone.voice);
          } else if (clone.kind === 'other' && clone.tag === 'direction') {
            clone.rawXml = sfSetDirectionStaff(clone.rawXml, destStaff);
          }
        }
        if (srcScale !== 1 && clone.durationDivs) {
          clone.durationDivs = Math.round(clone.durationDivs * srcScale);
        }
        if (srcScale !== 1 && clone.kind === 'backup' && typeof clone.targetDivs === 'number' && isFinite(clone.targetDivs)) {
          clone.targetDivs = Math.round(clone.targetDivs * srcScale);
        }
        if ((clone.kind === 'note' || clone.kind === 'rest') && !clone.isGrace) {
          clone.durationQ = clone.durationDivs / nextDiv;
        }
        if (clone.kind === 'note' && !clone.isRest && clone.step && isFinite(clone.octave)) {
          clone.midi = sfPitchToMidi(clone.step, clone.octave, clone.alter || 0);
          clone.soundingMidi = clone.midi !== null ? clone.midi + trSemis : null;
        }
        pastedEntries.push(clone);
        if (clone.kind !== 'backup') wroteSrc = true;
      }
    } else {
      const pitchedByVoice = {};
      for (const e of dstM.entries || []) {
        if (destStaff != null && sfGetEntryStaff(e) !== destStaff) continue;
        if (e.kind === 'note' && !e.isRest && !e.isChord && !e.isGrace && e.step && isFinite(e.octave)) {
          const vid = e.voice || '1';
          (pitchedByVoice[vid] || (pitchedByVoice[vid] = [])).push({
            step: e.step,
            octave: e.octave,
            alter: e.alter || 0,
            accidental: e.accidental || null,
            lyrics: Array.isArray(e.lyrics) ? JSON.parse(JSON.stringify(e.lyrics)) : [],
            lyricXml: sfExtractLyricXml(e.extraXml)
          });
        }
      }
      const existingStaffVoices = Object.keys(pitchedByVoice);
      const voiceCursor = {};
      const fifths = (dstM.key && dstM.key.fifths) || 0;
      const tr = dstM.activeTranspose || part.transpose;
      const trSemis = sfTransposeSemis(tr);
      const lastPastedNoteByVoice = {};
      let wroteSrc = false;

      for (const se of srcM.entries || []) {
        if (destStaff != null && se.kind === 'backup' && !wroteSrc) continue;
        if (se.kind === 'other') continue;   // only rhythms are pasted, not markings or clefs
        const divs = Math.round((se.durationDivs || 0) * srcScale);
        const durQ = divs / nextDiv;
        const vid = resolvePastedVoice(se.voice || '1');
        const staff = destStaff != null ? destStaff : (se.staff || 1);

        if (se.kind === 'backup' || se.kind === 'forward') {
          pastedEntries.push({
            id: '',
            kind: se.kind,
            partIndex: targetPartIndex,
            measureIndex: mi,
            durationDivs: divs,
            durationQ: durQ,
            targetDivs: se.kind === 'backup' && typeof se.targetDivs === 'number' ? Math.round(se.targetDivs * srcScale) : undefined,
            voice: se.voice ? vid : null,
            staff: destStaff != null ? destStaff : (se.staff || null),
            onsetQ: 0,
            ...(se.isGap ? { isGap: true } : {}),
            extraXml: ''
          });
          if (se.kind !== 'backup') wroteSrc = true;
          continue;
        }
        wroteSrc = true;
        if (se.isRest || se.kind === 'rest') {
          pastedEntries.push(sfMakeEntry({
            kind: 'rest', partIndex: targetPartIndex, measureIndex: mi,
            voice: vid, staff, measureRest: !!se.measureRest,
            durationDivs: divs, durationQ: durQ,
            type: se.type || sfInferBaseTypeFromQ(durQ, se.dots || 0), dots: se.dots || 0
          }));
          continue;
        }

        const pool = pitchedByVoice[vid] || (existingStaffVoices.length ? pitchedByVoice[existingStaffVoices[0]] : []) || [];
        const poolKey = pitchedByVoice[vid] ? vid : (existingStaffVoices[0] || vid);
        const curIdx = voiceCursor[poolKey] || 0;
        let pitchSpec;
        let lyricXml = '';
        let noteLyrics = [];
        if (curIdx < pool.length) {
          pitchSpec = pool[curIdx];
          lyricXml = pitchSpec.lyricXml || '';
          noteLyrics = Array.isArray(pitchSpec.lyrics) ? JSON.parse(JSON.stringify(pitchSpec.lyrics)) : [];
          voiceCursor[poolKey] = curIdx + 1;
        } else if (pool.length > 0) {
          pitchSpec = pool[pool.length - 1];
        } else {
          const def = sfDefaultPitchForRest(part, mi, 0, vid, staff);
          pitchSpec = {
            step: def.step,
            octave: def.octave,
            alter: sfKeyAlterForStep(fifths, def.step),
            accidental: null
          };
        }

        const midi = sfPitchToMidi(pitchSpec.step, pitchSpec.octave, pitchSpec.alter);
        const soundingMidi = midi !== null ? midi + trSemis : null;
        const rawTies = Array.isArray(se.ties) ? se.ties.filter(t => t === 'start' || t === 'stop') : [];
        const noteObj = sfMakeEntry({
          kind: 'note', partIndex: targetPartIndex, measureIndex: mi,
          voice: vid, staff,
          step: pitchSpec.step, octave: pitchSpec.octave, alter: pitchSpec.alter, accidental: pitchSpec.accidental,
          durationDivs: divs, durationQ: durQ,
          type: se.type || sfInferBaseTypeFromQ(durQ, se.dots || 0), dots: se.dots || 0,
          lyrics: noteLyrics, midi, soundingMidi,
          spoken: !!se.spoken, notehead: se.spoken ? 'x' : null, extraXml: lyricXml
        });

        const prevNote = lastPastedNoteByVoice[vid];
        if (prevNote && rawTies.includes('stop') && prevNote._wantTieStart && sfSameWrittenPitch(prevNote, noteObj)) {
          prevNote.ties.push('start');
          prevNote.extraXml = sfSyncNotationsTied(prevNote.extraXml, prevNote.ties);
          noteObj.ties.push('stop');
          noteObj.extraXml = sfSyncNotationsTied(noteObj.extraXml, noteObj.ties);
        }
        noteObj._wantTieStart = rawTies.includes('start');
        lastPastedNoteByVoice[vid] = noteObj;
        pastedEntries.push(noteObj);
      }

      for (const pe of pastedEntries) {
        if (pe && '_wantTieStart' in pe) delete pe._wantTieStart;
      }
    }

    if (destStaff != null) {
      entriesByOtherStaff[destStaff] = (entriesByOtherStaff[destStaff] || []).concat(pastedEntries);
      sfRebuildGrandStaffEntries(dstM, numStaves, head, entriesByOtherStaff, tail);
    } else {
      dstM.entries = head.concat(pastedEntries, tail);
    }
    sfReindexModelParts(model);
    sfRecalcMeasureOnsets(dstM);

    if (!firstEntryId) {
      const firstPlayable = (destStaff != null ? pastedEntries : dstM.entries)
        .find(e => e.kind === 'note' || e.kind === 'rest');
      if (firstPlayable) firstEntryId = firstPlayable.id;
    }
  }

  return {
    ok: true,
    changed: true,
    pastedCount,
    startMeasureIndex: startMi,
    endMeasureIndex: startMi + pastedCount - 1,
    firstEntryId
  };
}

function sfAllModelStaves(model) {
  const out = [];
  const parts = (model && model.parts) || [];
  for (let pi = 0; pi < parts.length; pi++) {
    const ns = Math.max(1, parts[pi].staves || 1);
    for (let st = 1; st <= ns; st++) out.push({ partIndex: pi, staff: st });
  }
  return out;
}

function sfCopyStaves(model, staves, startMeasureIdx, endMeasureIdx, mode) {
  const allStaves = sfAllModelStaves(model);
  if (!allStaves.length) return null;
  const orderOf = (pi, st) => allStaves.findIndex(x => x.partIndex === pi && x.staff === st);
  const seen = new Set();
  const picked = [];
  for (const s of Array.isArray(staves) ? staves : []) {
    const pi = Math.trunc(Number(s && s.partIndex) || 0);
    const part = model.parts[pi];
    if (!part) continue;
    const st = Math.max(1, Math.min(Math.max(1, part.staves || 1), Math.trunc(Number(s && s.staff) || 1)));
    const key = `${pi}:${st}`;
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push({ partIndex: pi, staff: st, orderIndex: orderOf(pi, st) });
  }
  if (!picked.length) picked.push({ ...allStaves[0], orderIndex: 0 });
  picked.sort((a, b) => a.orderIndex - b.orderIndex);

  const copyMode = mode === 'rhythm' ? 'rhythm' : 'all';
  const baseOrder = picked[0].orderIndex;
  const tracks = [];
  for (const p of picked) {
    const part = model.parts[p.partIndex];
    const staffArg = (part.staves || 1) > 1 ? p.staff : null;
    const clip = sfCopyMeasures(model, p.partIndex, startMeasureIdx, endMeasureIdx, copyMode, staffArg);
    if (!clip) continue;
    tracks.push({
      partIndex: p.partIndex,
      staff: p.staff,
      orderIndex: p.orderIndex,
      relOffset: p.orderIndex - baseOrder,
      partName: clip.partName,
      staffLabel: clip.staffLabel,
      clip
    });
  }
  if (!tracks.length) return null;
  const first = tracks[0].clip;
  return {
    isMultiStaff: tracks.length > 1,
    mode: copyMode,
    startMeasureIndex: first.startMeasureIndex,
    endMeasureIndex: first.endMeasureIndex,
    count: first.count,
    startNumber: first.startNumber,
    endNumber: first.endNumber,
    partIndex: first.partIndex,
    partName: tracks.length === 1 ? first.partName : `${tracks.length} staves`,
    staff: tracks.length === 1 ? first.staff : null,
    staffLabel: tracks.length === 1 ? first.staffLabel : null,
    tracks,
    measures: first.measures
  };
}

function sfPasteStaves(model, clipboard, targetStaves, targetStartMeasureIdx) {
  const allStaves = sfAllModelStaves(model);
  if (!allStaves.length || !clipboard) {
    return { ok: false, changed: false, pastedCount: 0, staffCount: 0, startMeasureIndex: -1, endMeasureIndex: -1, firstEntryId: null };
  }
  const tracks = Array.isArray(clipboard.tracks) && clipboard.tracks.length
    ? clipboard.tracks
    : (Array.isArray(clipboard.measures) && clipboard.measures.length
        ? [{ partIndex: clipboard.partIndex || 0, staff: clipboard.staff || 1, relOffset: 0, clip: clipboard }]
        : []);
  if (!tracks.length) {
    return { ok: false, changed: false, pastedCount: 0, staffCount: 0, startMeasureIndex: -1, endMeasureIndex: -1, firstEntryId: null };
  }

  const orderOf = (pi, st) => allStaves.findIndex(x => x.partIndex === pi && x.staff === st);
  const seen = new Set();
  const normTargets = [];
  for (const s of Array.isArray(targetStaves) ? targetStaves : []) {
    const pi = Math.trunc(Number(s && s.partIndex) || 0);
    const part = model.parts[pi];
    if (!part) continue;
    const st = Math.max(1, Math.min(Math.max(1, part.staves || 1), Math.trunc(Number(s && s.staff) || 1)));
    const key = `${pi}:${st}`;
    if (seen.has(key)) continue;
    seen.add(key);
    normTargets.push({ partIndex: pi, staff: st, orderIndex: orderOf(pi, st) });
  }
  if (!normTargets.length) normTargets.push({ ...allStaves[0], orderIndex: 0 });
  normTargets.sort((a, b) => a.orderIndex - b.orderIndex);

  const pairs = [];
  if (tracks.length === 1) {
    pairs.push({ track: tracks[0], dst: normTargets[0] });
  } else if (normTargets.length >= tracks.length) {
    for (let i = 0; i < tracks.length; i++) {
      pairs.push({ track: tracks[i], dst: normTargets[i] });
    }
  } else {
    const anchor = normTargets[0];
    const uniqueParts = [...new Set(tracks.map(t => t.partIndex))];
    const srcPart = model.parts[uniqueParts[0]];
    const anchorPart = model.parts[anchor.partIndex];
    const srcPartStaves = Math.max(1, (tracks[0].clip && tracks[0].clip.staff != null && srcPart ? srcPart.staves : tracks.length) || 1);
    const isCompleteGrand = uniqueParts.length === 1 && tracks.length === srcPartStaves && (anchorPart.staves || 1) >= tracks.length;
    if (isCompleteGrand) {
      for (let i = 0; i < tracks.length; i++) {
        pairs.push({ track: tracks[i], dst: { partIndex: anchor.partIndex, staff: i + 1 } });
      }
    } else {
      const maxRel = Math.max(...tracks.map(t => Math.max(0, Number(t.relOffset) || 0)));
      const startIdx = Math.min(anchor.orderIndex, Math.max(0, allStaves.length - 1 - maxRel));
      for (let i = 0; i < tracks.length; i++) {
        const rel = Math.max(0, Number(tracks[i].relOffset) || 0);
        const dstIdx = Math.min(allStaves.length - 1, startIdx + rel);
        pairs.push({ track: tracks[i], dst: allStaves[dstIdx] });
      }
    }
  }

  let anyChanged = false;
  let pastedCount = 0;
  let firstEntryId = null;
  let startMi = -1;
  let endMi = -1;
  for (const { track, dst } of pairs) {
    const dstPart = model.parts[dst.partIndex];
    if (!dstPart) continue;
    // Always the staff that was picked. A whole-piano clip still fills both hands (see sfPasteMeasures).
    const res = sfPasteMeasures(model, track.clip, dst.partIndex, targetStartMeasureIdx, dst.staff);
    if (res && res.ok && res.changed) {
      anyChanged = true;
      pastedCount = Math.max(pastedCount, res.pastedCount || 0);
      startMi = startMi < 0 ? res.startMeasureIndex : Math.min(startMi, res.startMeasureIndex);
      endMi = Math.max(endMi, res.endMeasureIndex);
      if (!firstEntryId && res.firstEntryId) firstEntryId = res.firstEntryId;
    }
  }

  return {
    ok: anyChanged,
    changed: anyChanged,
    pastedCount,
    staffCount: pairs.length,
    startMeasureIndex: startMi,
    endMeasureIndex: endMi,
    firstEntryId
  };
}
