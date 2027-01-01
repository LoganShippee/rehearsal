'use strict';
/* Rehearsal Scan & Fix — Cross-Part Consensus & Multi-Run OMR Comparison.
   Zero external dependencies: runs identically in browsers and macOS JavaScriptCore (jsc). */

const SF_CONSENSUS_NON_VOCAL_RE = /\b(piano|pno|keyboard|keys|organ|accomp|harp|guitar|reductio|reduction|bass\s*clarinet|bassoon|baritone\s*sax(?:ophone)?|trumpet|trombone|euphonium|tuba|flute|piccolo|oboe|clarinet|sax(?:ophone)?|horn|mallets|percussion|violin|viola|cello|contrabass|drum)\b/i;

function sfConsensusWeight(rule, fallback) {
  if (typeof SF_FLAG_WEIGHTS !== 'undefined' && SF_FLAG_WEIGHTS && SF_FLAG_WEIGHTS[rule] != null) {
    return SF_FLAG_WEIGHTS[rule];
  }
  return fallback;
}

function sfConsensusRuleEnabled(opts, rule) {
  if (!opts || !opts.rules) return true;
  if (Array.isArray(opts.rules)) return opts.rules.includes(rule);
  if (typeof opts.rules === 'object') return opts.rules[rule] !== false;
  return true;
}

function sfConsensusPartHasNote(part) {
  for (const m of (part && part.measures) || []) {
    for (const e of m.entries || []) {
      if (e.kind === 'note' && !e.isRest) return true;
    }
  }
  return false;
}

function sfConsensusConcertFifths(part, measure) {
  const raw = (measure && measure.key && isFinite(measure.key.fifths)) ? Number(measure.key.fifths) : 0;
  const tr = (measure && measure.activeTranspose) || (part && part.transpose);
  const chrom = (tr && isFinite(tr.chromatic)) ? Number(tr.chromatic) : 0;
  if (!chrom) return raw;
  // Transpose written key to concert key around the circle of fifths
  let f = (raw + chrom * 7) % 12;
  if (f > 6) f -= 12;
  if (f < -6) f += 12;
  return f;
}

function sfConsensusFirstNoteId(measure, voice) {
  for (const e of (measure && measure.entries) || []) {
    if (e.kind === 'note' && !e.isRest && (!voice || (e.voice || '1') === voice)) {
      return e.id || null;
    }
  }
  return null;
}

function sfConsensusNoteLyricText(entry) {
  if (!entry) return '';
  if (Array.isArray(entry.lyrics) && entry.lyrics.length) {
    const l0 = entry.lyrics.find(l => Number(l.number) === 1) || entry.lyrics[0];
    return l0 && l0.text ? String(l0.text) : '';
  }
  if (typeof sfGetNoteLyric === 'function') {
    return String(sfGetNoteLyric(entry, 1) || '');
  }
  return '';
}

// Where a bar's written content ends, in quarter notes, whichever voice gets there last.
function sfConsensusBarEndQ(measure) {
  let end = 0;
  for (const e of measure.entries || []) {
    if (e.isGrace || e.measureRest || !['note', 'rest', 'forward'].includes(e.kind)) continue;
    end = Math.max(end, (e.onsetQ || 0) + (e.durationQ || 0));
  }
  return end;
}

const sfConsensusSameQ = (a, b) => Math.abs((a || 0) - (b || 0)) <= 0.02;

function sfConsensusSameTiming(a, b) {
  return a.length === b.length && a.every((e, i) =>
    sfConsensusSameQ(e.onsetQ, b[i].onsetQ) && sfConsensusSameQ(e.durationQ, b[i].durationQ));
}

// True if another voice or staff of this bar already sings the given rhythm (divided parts).
function sfConsensusOtherVoiceSings(measure, notes) {
  const streams = {};
  for (const e of measure.entries || []) {
    if (e.kind !== 'note' || e.isRest || e.isGrace || e.isChord) continue;
    const key = `${e.staff || 1}:${e.voice || '1'}`;
    (streams[key] ||= []).push(e);
  }
  return Object.values(streams).some(stream => sfConsensusSameTiming(stream, notes));
}

// Finds one part singing the same note lengths as the others but on different beats: a rest may have
// been read in the wrong place. Null when there is no clear majority, two parts move together, or the
// bars have unequal lengths (pickups, miscounted bars) so their beats can't be lined up.
function sfConsensusShiftedPart(sameLengths, vocalCount) {
  const groups = [];
  for (const v of sameLengths) {
    const group = groups.find(g => sfConsensusSameTiming(g[0].notes, v.notes));
    if (group) group.push(v); else groups.push([v]);
  }
  if (groups.length !== 2) return null;
  const [lone, most] = groups.sort((a, b) => a.length - b.length);
  if (lone.length !== 1 || most.length < 2 || most.length / vocalCount < 0.6) return null;
  const v = lone[0];
  const overlaps = v.notes.some((e, i) => i > 0 &&
    e.onsetQ < v.notes[i - 1].onsetQ + v.notes[i - 1].durationQ - 0.02);
  if (overlaps || v.notes.some(e => e.isCue)) return null;
  const endQ = sfConsensusBarEndQ(v.measure);
  if (!most.every(o => sfConsensusSameQ(sfConsensusBarEndQ(o.measure), endQ))) return null;
  if (sfConsensusOtherVoiceSings(v.measure, most[0].notes)) return null;
  return { ...v, others: most[0].notes };
}

// How far a shifted part sits from the others, or null if its notes aren't all moved equally.
function sfConsensusShiftQ(shifted) {
  const by = shifted.notes[0].onsetQ - shifted.others[0].onsetQ;
  return shifted.notes.every((e, i) => sfConsensusSameQ(e.onsetQ - shifted.others[i].onsetQ, by)) ? by : null;
}

// Signs that the composer staggered this part on purpose, so it isn't worth a note.
function sfConsensusStaggerIsWritten(shifted, neighbors) {
  // An echo or answer: it only sings while the others rest.
  const together = shifted.notes.some(a => shifted.others.some(b =>
    Math.min(a.onsetQ + a.durationQ, b.onsetQ + b.durationQ) - Math.max(a.onsetQ, b.onsetQ) > 0.02));
  if (!together) return true;
  // Off-beat writing: every note falls between the beats while the others sing on them.
  const beatQ = Math.min(1, 4 / ((shifted.measure.time && shifted.measure.time.beatType) || 4));
  const onBeat = e => sfConsensusSameQ(e.onsetQ, Math.round(e.onsetQ / beatQ) * beatQ);
  if (!shifted.notes.some(onBeat) && shifted.others.every(onBeat)) return true;
  // A pattern: the bar before or after has the same part staggered in the same way.
  const by = sfConsensusShiftQ(shifted);
  return neighbors.some(n => {
    if (!n || n.pi !== shifted.pi) return false;
    const nearBy = sfConsensusShiftQ(n);
    return (by !== null && nearBy !== null && sfConsensusSameQ(by, nearBy)) ||
      (sfConsensusSameTiming(n.notes, shifted.notes) && sfConsensusSameTiming(n.others, shifted.others));
  });
}

function sfAnalyzeCrossPartConsensus(model, opts) {
  const options = opts || {};
  const parts = (model && model.parts) || [];
  const findings = [];

  const activeParts = [];
  for (let pi = 0; pi < parts.length; pi++) {
    if (sfConsensusPartHasNote(parts[pi])) {
      activeParts.push({ pi, part: parts[pi] });
    }
  }
  if (activeParts.length < 2) return { findings };

  // 1. Measure count mismatch across non-empty parts
  const lengths = activeParts.map(p => (p.part.measures || []).length);
  const minLen = Math.min.apply(null, lengths);
  const maxLen = Math.max.apply(null, lengths);

  if (minLen !== maxLen && sfConsensusRuleEnabled(options, 'cross_part_measure_count')) {
    const lenCounts = {};
    for (const l of lengths) lenCounts[l] = (lenCounts[l] || 0) + 1;
    let majorityLen = maxLen;
    let bestCount = -1;
    for (const k of Object.keys(lenCounts)) {
      if (lenCounts[k] > bestCount) {
        bestCount = lenCounts[k];
        majorityLen = Number(k);
      }
    }
    const miFlag = Math.max(0, minLen - 1);
    const mismatchParts = activeParts.filter(p => (p.part.measures || []).length !== majorityLen);
    const targets = mismatchParts.length ? mismatchParts : [activeParts[0]];
    for (const t of targets) {
      const len = (t.part.measures || []).length;
      const m = (t.part.measures || [])[Math.min(miFlag, Math.max(0, len - 1))];
      findings.push({
        measureIndex: miFlag,
        rule: 'cross_part_measure_count',
        severity: 'high',
        weight: sfConsensusWeight('cross_part_measure_count', 0.40),
        partIndex: t.pi,
        voice: '1',
        noteId: sfConsensusFirstNoteId(m, '1'),
        message: `${t.part.name || ('Part ' + (t.pi + 1))} has ${len} measures while other parts have ${majorityLen}.`
      });
    }
  }

  // 2. Per-measure key/time signature & homophonic rhythm/lyric checks
  const shiftedByBar = [];
  for (let mi = 0; mi < maxLen; mi++) {
    const present = [];
    for (const ap of activeParts) {
      const m = (ap.part.measures || [])[mi];
      if (m) present.push({ pi: ap.pi, part: ap.part, measure: m });
    }
    if (present.length < 2) continue;

    // 2a. Time & Key signature disagreement
    if (sfConsensusRuleEnabled(options, 'cross_part_signature_mismatch')) {
      const timeEntries = present.filter(p => p.measure.time && p.measure.time.beats && p.measure.time.beatType);
      if (timeEntries.length >= 2) {
        const tCounts = {};
        for (const p of timeEntries) {
          const tk = `${p.measure.time.beats}/${p.measure.time.beatType}`;
          tCounts[tk] = (tCounts[tk] || 0) + 1;
        }
        const sortedT = Object.keys(tCounts).sort((a, b) => tCounts[b] - tCounts[a]);
        const majT = sortedT[0];
        if (sortedT.length > 1 && tCounts[majT] > timeEntries.length / 2) {
          for (const p of timeEntries) {
            const tk = `${p.measure.time.beats}/${p.measure.time.beatType}`;
            if (tk !== majT) {
              findings.push({
                measureIndex: mi,
                rule: 'cross_part_signature_mismatch',
                severity: 'high',
                weight: sfConsensusWeight('cross_part_signature_mismatch', 0.35),
                partIndex: p.pi,
                voice: '1',
                noteId: sfConsensusFirstNoteId(p.measure, '1'),
                message: `${p.part.name || ('Part ' + (p.pi + 1))} has time signature ${tk} while other parts are in ${majT}.`
              });
            }
          }
        }
      }

      const keyEntries = present.filter(p => p.measure.key && isFinite(p.measure.key.fifths));
      if (keyEntries.length >= 2) {
        const kCounts = {};
        for (const p of keyEntries) {
          const kf = String(sfConsensusConcertFifths(p.part, p.measure));
          kCounts[kf] = (kCounts[kf] || 0) + 1;
        }
        const sortedK = Object.keys(kCounts).sort((a, b) => kCounts[b] - kCounts[a]);
        const majK = sortedK[0];
        if (sortedK.length > 1 && kCounts[majK] > keyEntries.length / 2) {
          for (const p of keyEntries) {
            const kf = String(sfConsensusConcertFifths(p.part, p.measure));
            if (kf !== majK) {
              findings.push({
                measureIndex: mi,
                rule: 'cross_part_signature_mismatch',
                severity: 'high',
                weight: sfConsensusWeight('cross_part_signature_mismatch', 0.35),
                partIndex: p.pi,
                voice: '1',
                noteId: sfConsensusFirstNoteId(p.measure, '1'),
                message: `${p.part.name || ('Part ' + (p.pi + 1))} has concert key signature (${kf} fifths) while other parts have (${majK} fifths).`
              });
            }
          }
        }
      }
    }

    // 2b. Homophonic rhythm & lyric disagreement across vocal parts
    const vocalActive = [];
    for (const p of present) {
      if (SF_CONSENSUS_NON_VOCAL_RE.test(p.part.name || '')) continue;
      const v1Notes = [];
      for (const e of p.measure.entries || []) {
        if (e.isGrace || e.isChord) continue;
        if ((e.voice || '1') !== '1') continue;
        if (e.kind === 'note' && !e.isRest) v1Notes.push(e);
      }
      if (v1Notes.length < 2) continue; // exclude whole-measure rests and held single-note pedals
      const rhythmKey = v1Notes.map(e => String(Math.round((e.durationQ || 0) * 1000) / 1000)).join(',');
      const rawLyrics = v1Notes.map(e => sfConsensusNoteLyricText(e).toLowerCase().replace(/[^a-z0-9]/g, ''));
      const hasLyrics = rawLyrics.some(t => t.length > 0);
      const lyricKey = hasLyrics ? rawLyrics.join(' ') : null;
      vocalActive.push({ pi: p.pi, part: p.part, measure: p.measure, notes: v1Notes, firstNote: v1Notes[0], rhythmKey, lyricKey });
    }

    if (vocalActive.length >= 3) {
      if (sfConsensusRuleEnabled(options, 'cross_part_rhythm_mismatch')) {
        const rCounts = {};
        for (const v of vocalActive) rCounts[v.rhythmKey] = (rCounts[v.rhythmKey] || 0) + 1;
        const sortedR = Object.keys(rCounts).sort((a, b) => rCounts[b] - rCounts[a]);
        const majR = sortedR[0];
        const majCount = rCounts[majR];
        if (majCount >= 2 && majCount / vocalActive.length >= 0.6 && majCount < vocalActive.length) {
          for (const v of vocalActive) {
            if (v.rhythmKey !== majR) {
              findings.push({
                measureIndex: mi,
                rule: 'cross_part_rhythm_mismatch',
                severity: 'medium',
                weight: sfConsensusWeight('cross_part_rhythm_mismatch', 0.25),
                partIndex: v.pi,
                voice: '1',
                noteId: v.firstNote ? v.firstNote.id : null,
                message: `${v.part.name || ('Part ' + (v.pi + 1))} rhythm differs from the other vocal parts in this measure.`
              });
            }
          }
        }
        shiftedByBar[mi] = sfConsensusShiftedPart(vocalActive.filter(v => v.rhythmKey === majR), vocalActive.length);
      }

      const lyricVocal = vocalActive.filter(v => v.lyricKey !== null);
      if (lyricVocal.length >= 3 && sfConsensusRuleEnabled(options, 'cross_part_lyric_mismatch')) {
        const lCounts = {};
        for (const v of lyricVocal) lCounts[v.lyricKey] = (lCounts[v.lyricKey] || 0) + 1;
        const sortedL = Object.keys(lCounts).sort((a, b) => lCounts[b] - lCounts[a]);
        const majL = sortedL[0];
        const majCount = lCounts[majL];
        if (majCount >= 2 && majCount / lyricVocal.length >= 0.6 && majCount < lyricVocal.length) {
          for (const v of lyricVocal) {
            if (v.lyricKey !== majL) {
              findings.push({
                measureIndex: mi,
                rule: 'cross_part_lyric_mismatch',
                severity: 'low',
                weight: sfConsensusWeight('cross_part_lyric_mismatch', 0.20),
                partIndex: v.pi,
                voice: '1',
                noteId: v.firstNote ? v.firstNote.id : null,
                message: `${v.part.name || ('Part ' + (v.pi + 1))} lyrics differ from the other vocal parts in this measure.`
              });
            }
          }
        }
      }
    }
  }

  // Judged once every bar is known, because a stagger that carries on into the next bar is deliberate.
  shiftedByBar.forEach((shifted, mi) => {
    if (!shifted || sfConsensusStaggerIsWritten(shifted, [shiftedByBar[mi - 1], shiftedByBar[mi + 1]])) return;
    findings.push({
      measureIndex: mi,
      rule: 'cross_part_rhythm_mismatch',
      severity: 'medium',
      weight: sfConsensusWeight('cross_part_rhythm_mismatch', 0.25),
      partIndex: shifted.pi,
      voice: '1',
      noteId: shifted.firstNote.id,
      message: `${shifted.part.name || ('Part ' + (shifted.pi + 1))} sings on different beats from the other vocal parts in this measure.`
    });
  });

  return { findings };
}

function sfConsensusMeasureSignature(measure) {
  const sigParts = [];
  const readParts = [];
  for (const e of (measure && measure.entries) || []) {
    if (e.isGrace) continue;
    const dur = Math.round((e.durationQ || 0) * 1000) / 1000;
    if (e.kind === 'rest' || e.isRest) {
      sigParts.push(`R:${dur}`);
      readParts.push(`rest(${dur})`);
    } else if (e.kind === 'note') {
      const hasPitch = e.step && isFinite(e.octave);
      const alt = e.alter || 0;
      const pitchStr = hasPitch ? `${e.step}${alt}${e.octave}` : String(e.midi || '?');
      const altSym = alt === 1 ? '#' : (alt === -1 ? 'b' : '');
      const readPitch = hasPitch ? `${e.step}${altSym}${e.octave}` : String(e.midi || '?');
      sigParts.push(`${pitchStr}:${dur}`);
      readParts.push(`${readPitch}(${dur})`);
    }
  }
  return { sig: sigParts.join('|'), readable: readParts.join(', ') || 'empty' };
}

function sfNormalizeOcrRunEntry(item) {
  if (!item) return null;
  if (item.model && Array.isArray(item.model.parts)) {
    const page = (item.page != null && isFinite(item.page) && Number(item.page) >= 1)
      ? Math.trunc(Number(item.page))
      : null;
    const measureOffset = (item.measureOffset != null && isFinite(item.measureOffset) && Number(item.measureOffset) >= 0)
      ? Math.trunc(Number(item.measureOffset))
      : null;
    return { model: item.model, page, measureOffset };
  }
  if (Array.isArray(item.parts)) {
    return { model: item, page: null, measureOffset: null };
  }
  return null;
}

function sfExtractPrimaryPageStarts(primary, primaryMeasures) {
  const pageStarts = [0];
  const seen = new Set([0]);
  const parts = (primary && primary.parts) || [];
  for (let mi = 1; mi < primaryMeasures; mi++) {
    let isNewPage = false;
    for (const p of parts) {
      const m = p.measures && p.measures[mi];
      if (!m) continue;
      if (m.page != null && isFinite(m.page) && Number(m.page) > pageStarts.length) {
        isNewPage = true;
        break;
      }
      if (Array.isArray(m.entries) && m.entries.some(e =>
        e.kind === 'other' && e.tag === 'print' && /\bnew-page\s*=\s*["']yes["']/i.test(e.rawXml || '')
      )) {
        isNewPage = true;
        break;
      }
    }
    if (isNewPage && !seen.has(mi)) {
      seen.add(mi);
      pageStarts.push(mi);
    }
  }
  return pageStarts;
}

function sfCompareOcrRuns(models, opts) {
  const options = opts || {};
  const runs = (Array.isArray(models) ? models : []).map(sfNormalizeOcrRunEntry).filter(Boolean);
  if (runs.length < 2) {
    return {
      findings: [],
      summary: { runCount: runs.length, differingMeasures: 0, measureCountMismatch: false }
    };
  }

  const findings = [];
  let measureCountMismatch = false;
  const differingSet = new Set();

  const primary = runs[0].model;
  const countMeasures = m => (m.parts || []).reduce((mx, p) => Math.max(mx, (p.measures || []).length), 0);
  const primaryMeasures = countMeasures(primary);

  // Only full-score runs participate in whole-score measure count comparison;
  // page-scoped or offset-scoped reruns intentionally contain only a slice of measures.
  const fullRuns = runs.filter(r => r.page == null && r.measureOffset == null);
  if (fullRuns.length >= 2) {
    const runPartCounts = fullRuns.map(r => countMeasures(r.model));
    const minRunMeasures = Math.min.apply(null, runPartCounts);
    const maxRunMeasures = Math.max.apply(null, runPartCounts);

    if (minRunMeasures !== maxRunMeasures) {
      measureCountMismatch = true;
      const miFlag = Math.max(0, minRunMeasures - 1);
      const countsDesc = runPartCounts.map((c, idx) => `Run ${idx + 1}: ${c}`).join(', ');
      const m0 = primary.parts && primary.parts[0] && primary.parts[0].measures && primary.parts[0].measures[miFlag];
      findings.push({
        measureIndex: miFlag,
        rule: 'multi_run_measure_count',
        severity: 'high',
        weight: sfConsensusWeight('multi_run_measure_count', 0.45),
        partIndex: 0,
        voice: '1',
        noteId: sfConsensusFirstNoteId(m0, '1'),
        message: `Multiple scan runs disagree on measure count (${countsDesc}).`
      });
    }
  }

  const pageStarts = sfExtractPrimaryPageStarts(primary, primaryMeasures);
  const maxRunPage = runs.reduce((mx, r) => (r.page != null && r.page > mx ? r.page : mx), 1);
  const optTotalPages = (options.totalPages != null && isFinite(options.totalPages) && Number(options.totalPages) >= 1)
    ? Math.trunc(Number(options.totalPages))
    : ((primary.totalPages != null && isFinite(primary.totalPages) && Number(primary.totalPages) >= 1)
      ? Math.trunc(Number(primary.totalPages))
      : 0);

  for (let ri = 0; ri < runs.length; ri++) {
    const r = runs[ri];
    if (ri === 0) {
      r.offset = 0;
    } else if (r.measureOffset != null) {
      r.offset = r.measureOffset;
    } else if (r.page != null) {
      if (pageStarts.length > 1 && r.page <= pageStarts.length) {
        r.offset = pageStarts[r.page - 1];
      } else {
        const totalPages = Math.max(r.page, optTotalPages || (pageStarts.length > 1 ? pageStarts.length : maxRunPage));
        r.offset = Math.floor(((r.page - 1) * primaryMeasures) / totalPages);
      }
    } else {
      r.offset = 0;
    }
  }

  const numParts = Math.min.apply(null, runs.map(r => (r.model.parts || []).length));
  for (let pi = 0; pi < numParts; pi++) {
    const primaryMeasuresList = (primary.parts[pi] && primary.parts[pi].measures) || [];
    for (let mi = 0; mi < primaryMeasuresList.length; mi++) {
      const covering = [];
      for (let ri = 0; ri < runs.length; ri++) {
        const r = runs[ri];
        const k = mi - r.offset;
        const pMeasures = (r.model.parts[pi] && r.model.parts[pi].measures) || [];
        if (k >= 0 && k < pMeasures.length) {
          covering.push(sfConsensusMeasureSignature(pMeasures[k]));
        }
      }
      if (covering.length < 2) continue;

      const uniqueSigs = new Set(covering.map(s => s.sig));
      if (uniqueSigs.size <= 1) continue;

      differingSet.add(`${pi}:${mi}`);
      const counts = {};
      const readableBySig = {};
      for (const s of covering) {
        counts[s.sig] = (counts[s.sig] || 0) + 1;
        if (!readableBySig[s.sig]) readableBySig[s.sig] = s.readable;
      }
      const sorted = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
      const majSig = sorted[0];
      const majCount = counts[majSig];
      const primarySig = covering[0].sig;

      let suggestion;
      if (majCount >= 2) {
        suggestion = `Most scans read: ${readableBySig[majSig]}`;
      } else {
        const alt = covering.slice(1).find(s => s.sig !== primarySig) || covering[1];
        suggestion = `Alternate scan read: ${alt.readable}`;
      }

      const pm = primaryMeasuresList[mi];
      findings.push({
        measureIndex: mi,
        rule: 'multi_run_disagreement',
        severity: 'medium',
        weight: sfConsensusWeight('multi_run_disagreement', 0.30),
        partIndex: pi,
        voice: '1',
        noteId: sfConsensusFirstNoteId(pm, '1'),
        suggestion,
        message: `Scan runs disagree on measure ${(pm && pm.number) || (mi + 1)}. ${suggestion}.`
      });
    }
  }

  return {
    findings,
    summary: {
      runCount: runs.length,
      differingMeasures: differingSet.size,
      measureCountMismatch
    }
  };
}

if (typeof window !== 'undefined') {
  window.sfAnalyzeCrossPartConsensus = sfAnalyzeCrossPartConsensus;
  window.sfCompareOcrRuns = sfCompareOcrRuns;
}
