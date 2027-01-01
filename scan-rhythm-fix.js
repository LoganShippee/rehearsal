'use strict';
/* Rehearsal Scan & Fix — One-Tap Rhythm Fixes, Mode Filter & Clear Lyrics.
   Loaded right before web/scan-model.js in SCAN_FIX_FILES. */

function sfFmtQCount(q) {
  const r = Math.round(q * 100) / 100;
  return String(r);
}

// How long one beat is, for judging whether a rhythm sits on the beat. Null when the grouping can't be
// known from the time signature: 5/8 and 7/8 may be 2+3 or 3+2.
function _sfRhythmBeatQ(beats, beatType) {
  if (beatType >= 8) return beats % 3 === 0 ? 12 / beatType : null;
  return Math.min(1, 4 / beatType);
}

// One voice of a bar in order: its notes and rests, and the hidden gaps the scanner left after them.
// Null when they don't follow one another, so nothing can be said about what is missing.
function _sfVoiceTimeline(measure, voice) {
  const entries = measure.entries || [];
  const items = [];
  const gaps = [];
  let endQ = null;
  for (const [i, e] of entries.entries()) {
    const isGap = e.kind === 'forward' && e.durationDivs > 0;
    if (!isGap && ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord)) continue;
    const owner = isGap && !e.voice ? sfGapNeighbor(entries, i) : e;
    if (!owner || String(owner.voice || '1') !== voice) continue;
    const onsetQ = e.onsetQ || 0;
    if (endQ != null && Math.abs(onsetQ - endQ) > 1e-3) return null;
    endQ = onsetQ + (e.durationQ || 0);
    if (!isGap) items.push(e);
    else if (items.length) gaps.push(e);   // before the first note, it is where the voice comes in
  }
  return items.length ? { items, gaps, endQ } : null;
}

function _sfSameTuplet(a, b) {
  return !!a && !!b && a.actualNotes === b.actualNotes && a.normalNotes === b.normalNotes;
}

// Every single change that could make one voice fill the bar. needQ is the time the notes must gain.
// Fixes that use up the hidden gaps carry their ids in removeGapIds.
function _sfRhythmCandidates(line, expectedQ, beatType) {
  const { items, gaps, endQ } = line;
  const out = [];
  const anchors = items.map(anchor => ({ anchor }));
  const gapQ = gaps.reduce((q, g) => q + (g.durationQ || 0), 0);
  // A gap the teacher made by deleting something is theirs to fill.
  const plans = [{ needQ: expectedQ - endQ, removeGapIds: [] }];
  if (gaps.length && !gaps.some(g => g.isGap)) plans.push({ needQ: expectedQ - endQ + gapQ, removeGapIds: gaps.map(g => g.id) });

  for (const { needQ, removeGapIds } of plans) {
    if (Math.abs(needQ) <= 1e-3) continue;
    const add = c => out.push({ ...c, removeGapIds });
    const fits = q => Math.abs(q - needQ) <= 1e-3;

    items.forEach((e, i) => {
      // One note of a triplet can't change length without breaking up the triplet.
      if (e.timeModification || e.measureRest) return;
      for (const type of ['16th', 'eighth', 'quarter', 'half', 'whole']) {
        for (const dots of [0, 1]) {
          if (!fits(SF_TYPE_TO_Q[type] * (dots ? 1.5 : 1) - (e.durationQ || 0))) continue;
          const sameType = e.type === type;
          const kind = sameType && dots && !e.dots ? 'add_dot' : sameType && !dots && e.dots === 1 ? 'remove_dot' : 'change_duration';
          add({ kind, from: i, to: i, entryId: e.id, newType: type, newDots: dots });
        }
      }
    });

    const tuplet = (kind, count, factor) => {
      for (let i = 0; i + count <= items.length; i++) {
        const group = items.slice(i, i + count);
        const [first] = group;
        const plainQ = sfTupletPlainQ(first);
        if (plainQ == null || first.dots || group.some(e => e.type !== first.type || e.dots || e.measureRest) || group.every(e => e.isRest)) continue;
        // Notes already in a tuplet only count when it is two notes marked as a triplet, which can't be right.
        const tm = first.timeModification;
        const cutOff = kind === 'duplet' && tm && group.every(e => _sfSameTuplet(e.timeModification, tm)) &&
          !_sfSameTuplet(items[i - 1]?.timeModification, tm) && !_sfSameTuplet(items[i + count]?.timeModification, tm) &&
          tm.actualNotes === 3;
        if (!cutOff && group.some(e => e.timeModification)) continue;
        if (kind === 'duplet' && plainQ * count * factor !== 12 / beatType) continue;
        if (fits(plainQ * count * factor - group.reduce((q, e) => q + (e.durationQ || 0), 0))) add({ kind, from: i, to: i + count - 1, entryId: first.id });
      }
    };
    tuplet('triplet', 3, 2 / 3);
    // Two notes in the time of three only happens where three eighths can make a beat.
    if (beatType >= 8) tuplet('duplet', 2, 3 / 2);

    // A tuplet that shouldn't be one.
    items.forEach((e, i) => {
      if (!e.timeModification) return;
      const span = sfFindMarkedTupletSpan(anchors, i);
      if (!span || span[0] !== i) return;
      const group = items.slice(i, span[1] + 1);
      const plain = group.map(sfTupletPlainQ);
      if (group.some(x => !_sfSameTuplet(x.timeModification, e.timeModification)) || plain.includes(null)) return;
      if (fits(plain.reduce((a, b) => a + b, 0) - group.reduce((q, x) => q + (x.durationQ || 0), 0))) {
        add({ kind: 'no_tuplet', from: i, to: span[1], entryId: e.id });
      }
    });

    if (needQ > 0 && !removeGapIds.length) {
      for (const [type, dots] of [['16th', 0], ['eighth', 0], ['eighth', 1], ['quarter', 0], ['quarter', 1], ['half', 0], ['half', 1]]) {
        if (fits(SF_TYPE_TO_Q[type] * (dots ? 1.5 : 1))) {
          add({ kind: 'fill_rest', from: items.length, to: items.length, staff: items[items.length - 1].staff || 1, restType: type, restDots: dots });
        }
      }
    }
  }
  return out;
}

// How badly a voice sits against the beat and its printed beams once a fix is in. 0 is a clean fit, and
// below 0 the beams back the fix up. before: the voice as scanned, whose beams are the printed ones; an
// edit redraws them.
function _sfRhythmMisfit(before, after, cand, beatQ) {
  const beams = sfExtractBeam1Spans(before.items.map(anchor => ({ anchor })));
  const offBeat = (q, unit) => Math.abs(q / unit - Math.round(q / unit)) > 1e-3;
  let misfit = 0;
  after.items.forEach((e, i) => {
    if (e.timeModification) {
      const prev = after.items[i - 1];
      const opens = !prev || !_sfSameTuplet(prev.timeModification, e.timeModification) || /<tuplet\b[^>]*type="start"/.test(e.extraXml || '');
      const spanQ = SF_TYPE_TO_Q[e.type] * e.timeModification.normalNotes;
      if (opens && beatQ && offBeat(e.onsetQ, spanQ < beatQ && !offBeat(beatQ, spanQ) ? spanQ : beatQ)) misfit++;
      return;
    }
    const grid = Math.min(SF_TYPE_TO_Q[e.type] || 1, beatQ || 0.5, 0.5);
    const intoBeat = beatQ ? e.onsetQ - beatQ * Math.floor(e.onsetQ / beatQ + 1e-6) : 0;
    if (offBeat(e.onsetQ, grid) || (intoBeat > 1e-3 && intoBeat + (e.durationQ || 0) > (beatQ || 0) + 1e-3)) misfit++;
  });
  for (const [s, end] of beams) {
    // Beamed notes start together on a beat, unless rests or a dotted note come first.
    if (beatQ && after.items[s] && offBeat(after.items[s].onsetQ, beatQ) && !offBeat(before.items[s].onsetQ, beatQ)) misfit++;
    if (cand.from > end || cand.to < s) continue;
    const wholeBeam = cand.from === s && cand.to === end;
    if (cand.kind === 'triplet' || cand.kind === 'duplet') misfit += wholeBeam ? -1 : 2;
    else if (cand.kind === 'no_tuplet') misfit += wholeBeam ? 2 : 0;
    else if (cand.newType && !_SF_BEAM_LEVELS[cand.newType]) misfit += 2;   // a beamed note can't be a quarter
  }
  return misfit;
}

// Whether a fix uses up gaps that are all somewhere else in the bar. The gap is usually right where the
// time was lost, but not always, so this only settles the order of equal fits.
function _sfGapElsewhere(line, cand) {
  if (!cand.removeGapIds.length) return 0;
  const last = line.items[cand.to];
  const startQ = line.items[cand.from].onsetQ || 0;
  const endQ = (last.onsetQ || 0) + (last.durationQ || 0);
  return line.gaps.some(g => g.onsetQ > startQ - 1e-3 && g.onsetQ < endQ + 1e-3) ? 0 : 1;
}

// Tries a fix on a copy of just its bar. Null unless this voice then fills the bar exactly, only the
// notes the button names have changed length, and every other voice is untouched.
function _sfTryRhythmFix(part, measure, suggestion, line, cand, expectedQ) {
  const copy = sfCloneModel({ parts: [{ staves: part.staves, measures: [measure] }] });
  const res = sfApplyRhythmFix(copy, { ...suggestion, partIndex: 0, measureIndex: 0 });
  if (!res.ok || !res.changed) return null;
  const fixed = copy.parts[0].measures[0];
  const others = m => m.entries.filter(e => (e.kind === 'note' || e.kind === 'rest') && String(e.voice || '1') !== suggestion.voice)
    .map(e => `${e.id}@${(e.onsetQ || 0).toFixed(3)}+${(e.durationQ || 0).toFixed(3)}`).join();
  if (others(fixed) !== others(measure)) return null;
  const after = _sfVoiceTimeline(fixed, suggestion.voice);
  if (!after || Math.abs(after.endQ - expectedQ) > 1e-3) return null;
  const strayed = line.items.some((e, i) => (i < cand.from || i > cand.to) && Math.abs((after.items[i]?.durationQ || 0) - (e.durationQ || 0)) > 1e-3);
  return strayed ? null : after;
}

function _sfRhythmFixLabel(c, items, beatType) {
  const beatOf = q => sfFmtQCount(q * beatType / 4);
  if (c.kind === 'fill_rest') return `Add ${c.restDots ? 'dotted ' : ''}${c.restType} rest to finish measure`;
  const e = items[c.from];
  const at = `on beat ${beatOf((e.onsetQ || 0) + 4 / beatType)}`;
  const name = `${e.isRest ? 'rest' : (e.step || '') + (e.octave != null ? e.octave : '')} ${at}`;
  if (c.kind === 'triplet' || c.kind === 'duplet') return `Change ${c.to - c.from + 1} notes from ${name} to a ${c.kind}`;
  if (c.kind === 'no_tuplet') return `Remove tuplet from ${c.to - c.from + 1} notes from ${name}`;
  if (c.kind === 'add_dot') return `Add dot to ${name} (+${beatOf((e.durationQ || 0) / 2)} beat)`;
  if (c.kind === 'remove_dot') return `Remove dot from ${name} (−${beatOf((e.durationQ || 0) / 3)} beat)`;
  return `Change ${name} to ${c.newDots ? 'dotted ' : ''}${c.newType}`;
}

// One-tap fixes for bars that don't add up, best fit first. Each voice is judged by itself. Nothing is
// applied here: the teacher picks. confidence is 'likely' only when the printed beams back up one fix
// and no other reading fits as well, and 'possible' otherwise. Fixes that leave the rhythm badly off the
// beat are dropped: something else is wrong in that bar.
function sfSuggestRhythmFixes(model, flagReport) {
  const suggestions = [];
  if (!model || !flagReport || !Array.isArray(flagReport.measures)) return suggestions;
  const splitBars = model.parts && model.parts.length ? sfSplitBarLengths(model) : new Map();
  const kindOrder = ['add_dot', 'remove_dot', 'triplet', 'duplet', 'no_tuplet', 'change_duration', 'fill_rest'];

  for (const fm of flagReport.measures) {
    const mi = fm.measureIndex;
    const seen = new Set();
    const byVoice = [];
    for (const f of fm.findings || []) {
      // An advisory bar already plays correctly.
      if (f.rule !== 'duration_mismatch' || f.advisory) continue;
      const pi = f.partIndex != null ? f.partIndex : 0;
      const voice = String(f.voice || '1');
      if (seen.has(`${pi}:${voice}`)) continue;
      seen.add(`${pi}:${voice}`);

      const part = model.parts && model.parts[pi];
      const m = part && part.measures && part.measures[mi];
      const line = m && _sfVoiceTimeline(m, voice);
      if (!line) continue;
      const beats = (m.time && m.time.beats) || 4;
      const bt = (m.time && m.time.beatType) || 4;
      const expectedQ = splitBars.get(mi) || beats * 4 / bt;
      const beatQ = _sfRhythmBeatQ(beats, bt);

      const ranked = [];
      for (const c of _sfRhythmCandidates(line, expectedQ, bt)) {
        const { from, to, ...fix } = c;
        const s = { ...fix, partIndex: pi, measureIndex: mi, voice, label: _sfRhythmFixLabel(c, line.items, bt) };
        const after = _sfTryRhythmFix(part, m, s, line, c, expectedQ);
        const misfit = after ? _sfRhythmMisfit(line, after, c, beatQ) : Infinity;
        if (misfit <= 2) ranked.push({ s, misfit, elsewhere: _sfGapElsewhere(line, c) });
      }
      if (!ranked.length) continue;
      ranked.sort((a, b) => a.misfit - b.misfit || a.elsewhere - b.elsewhere || kindOrder.indexOf(a.s.kind) - kindOrder.indexOf(b.s.kind));
      // In 5/8 or 7/8 the beat can't settle it, so another reading has to be further off to be ruled out.
      const clear = ranked[0].misfit < 0 && (ranked.length === 1 || ranked[1].misfit > ranked[0].misfit + (beatQ ? 0 : 1));
      byVoice.push(ranked.filter(r => r.misfit <= ranked[0].misfit + 1).slice(0, 4)
        .map(({ s }, i) => ({ ...s, confidence: i === 0 && clear ? 'likely' : 'possible' })));
    }
    // The review panel only has room for a few, so every voice's best comes before anyone's second.
    for (let i = 0; i < 4; i++) for (const list of byVoice) if (list[i]) suggestions.push(list[i]);
  }
  return suggestions;
}

function sfApplyRhythmFix(model, suggestion) {
  if (!model || !suggestion) return { ok: false, changed: false, entryId: null };
  const edit = {
    add_dot: () => sfToggleDot(model, suggestion.entryId),
    remove_dot: () => sfToggleDot(model, suggestion.entryId),
    change_duration: () => sfEditDuration(model, suggestion.entryId, suggestion.newType, !!suggestion.newDots),
    triplet: () => sfSetTupletGroup(model, suggestion.entryId, 'triplet'),
    duplet: () => sfSetTupletGroup(model, suggestion.entryId, 'duplet'),
    no_tuplet: () => sfSetTupletGroup(model, suggestion.entryId, 'none')
  }[suggestion.kind];
  if (edit) {
    const res = edit();
    const gapIds = suggestion.removeGapIds || [];
    if (res.ok && gapIds.length) {
      const { measure } = sfFindEntry(model, suggestion.entryId);
      measure.entries = measure.entries.filter(e => e.kind !== 'forward' || !gapIds.includes(e.id));
      sfRecalcMeasureOnsets(measure);
    }
    return { ok: res.ok, changed: res.changed, entryId: suggestion.entryId };
  }
  if (suggestion.kind === 'fill_rest') {
    const part = model.parts && model.parts[suggestion.partIndex];
    const m = part && part.measures && part.measures[suggestion.measureIndex];
    if (!m) return { ok: false, changed: false, entryId: null };
    const durInfo = sfEnsureDivisionsForDuration(m, suggestion.restType, !!suggestion.restDots);
    if (!durInfo) return { ok: false, changed: false, entryId: null };

    const vid = suggestion.voice || '1';
    const staff = suggestion.staff || 1;
    let insertAt = -1;
    for (let i = m.entries.length - 1; i >= 0; i--) {
      const e = m.entries[i];
      if ((e.kind === 'note' || e.kind === 'rest') && (e.voice || '1') === vid && (e.staff || 1) === staff) {
        insertAt = i + 1;
        break;
      }
    }
    if (insertAt < 0) {
      const barIdx = m.entries.findIndex(e => e.tag === 'barline');
      insertAt = barIdx >= 0 ? barIdx : m.entries.length;
    }

    const newRest = sfMakeEntry({
      id: sfNextEntryId(suggestion.partIndex, suggestion.measureIndex, m),
      kind: 'rest', partIndex: suggestion.partIndex, measureIndex: suggestion.measureIndex,
      voice: vid, staff,
      durationDivs: durInfo.durationDivs, durationQ: durInfo.newQ,
      type: suggestion.restType, dots: suggestion.restDots ? 1 : 0
    });
    m.entries.splice(insertAt, 0, newRest);
    sfRecalcMeasureOnsets(m);
    return { ok: true, changed: true, entryId: newRest.id };
  }
  return { ok: false, changed: false, entryId: null };
}

const SF_NOISY_NOTATION_TAGS = new Set([
  'slur', 'articulations', 'ornaments', 'technical', 'fermata', 'dynamics',
  'arpeggiate', 'glissando', 'non-arpeggiate', 'other-notation'
]);

function sfFilterScoreByMode(model, mode) {
  const normMode = (mode === 'notes-lyrics' || mode === 'notes-only') ? mode : 'full';
  if (!model || !Array.isArray(model.parts) || normMode === 'full') {
    return { mode: 'full', removedDirections: 0, removedLyrics: 0, removedNotations: 0 };
  }

  let removedDirections = 0;
  let removedLyrics = 0;
  let removedNotations = 0;
  const stripLyrics = normMode === 'notes-only';

  for (const part of model.parts) {
    for (const m of part.measures || []) {
      const nextEntries = [];
      let measureChanged = false;

      for (const e of m.entries || []) {
        if (e.kind === 'other' && (e.tag === 'direction' || e.tag === 'harmony')) {
          if (e.tag === 'direction' && sfParsePlaybackDirection(sfGetDirectionText(e))) {
            nextEntries.push(e);
            continue;
          }
          removedDirections++;
          measureChanged = true;
          continue;
        }
        if (e.kind === 'note' && !e.isRest) {
          if (stripLyrics && Array.isArray(e.lyrics) && e.lyrics.length) {
            removedLyrics += e.lyrics.length;
            e.lyrics = [];
            measureChanged = true;
          }
          if (e.extraXml) {
            let children;
            try { children = sfParseExtraWrap(e.extraXml); } catch { children = null; }
            if (children) {
              const kept = [];
              let noteChanged = false;
              for (const ch of children) {
                if (ch.type !== 'element') {
                  kept.push(sfSerializeXmlNode(ch));
                  continue;
                }
                if (ch.tag === 'notations') {
                  const keptNot = [];
                  for (const nc of ch.children || []) {
                    if (nc.type === 'element' && SF_NOISY_NOTATION_TAGS.has(nc.tag)) {
                      removedNotations++;
                      noteChanged = true;
                    } else if (nc.type === 'element') {
                      keptNot.push(nc);
                    }
                  }
                  if (keptNot.length) {
                    ch.children = keptNot;
                    kept.push(sfSerializeXmlNode(ch));
                  } else if ((ch.children || []).length === 0) {
                    // empty <notations/>
                  } else {
                    noteChanged = true;
                  }
                  continue;
                }
                kept.push(sfSerializeXmlNode(ch));
              }
              if (noteChanged) {
                e.extraXml = kept.join('');
                // Ensure <notations><tied/></notations> stays synced with e.ties
                e.extraXml = sfSyncNotationsTied(e.extraXml, e.ties);
              }
            }
          }
        }
        nextEntries.push(e);
      }

      if (measureChanged) {
        m.entries = nextEntries;
        sfRecalcMeasureOnsets(m);
      }
    }
  }

  if (normMode === 'notes-lyrics' || normMode === 'notes-only') {
    sfClearHeaderCredits(model, { includeTitle: false });
  }

  return {
    mode: normMode,
    removedDirections,
    removedLyrics,
    removedNotations
  };
}

function sfClearAllLyrics(model) {
  if (!model || !Array.isArray(model.parts)) return 0;
  let removed = 0;
  for (const part of model.parts) {
    for (const m of part.measures || []) {
      for (const e of m.entries || []) {
        if (e.kind === 'note' && !e.isRest && Array.isArray(e.lyrics) && e.lyrics.length) {
          removed += e.lyrics.length;
          e.lyrics = [];
        }
      }
    }
  }
  return removed;
}
