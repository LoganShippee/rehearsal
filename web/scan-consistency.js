'use strict';
/* Rehearsal Scan & Fix — Consistency Passes: OCR Lyric Cleanup & Signature Consensus.
   Loaded right before web/scan-model.js in SCAN_FIX_FILES. */

function sfLevenshtein(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = new Array(n + 1);
  let cur = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev; prev = cur; cur = tmp;
  }
  return prev[n];
}

function sfMatchCase(sourceWord, targetLower) {
  if (!sourceWord) return targetLower;
  if (sourceWord === sourceWord.toUpperCase() && /[A-Z]/.test(sourceWord)) {
    return targetLower.toUpperCase();
  }
  if (sourceWord[0] === sourceWord[0].toUpperCase() && sourceWord.slice(1) === sourceWord.slice(1).toLowerCase()) {
    return targetLower[0].toUpperCase() + targetLower.slice(1);
  }
  return targetLower;
}

function sfCleanOcrLyrics(model, pdfVocabulary) {
  const fixes = [];
  if (!model || !Array.isArray(model.parts)) return { fixedCount: 0, fixes };

  const vocabSet = new Set();
  const vocabList = [];
  if (Array.isArray(pdfVocabulary)) {
    for (const rawW of pdfVocabulary) {
      const w = String(rawW || '').trim().toLowerCase();
      if (w && !vocabSet.has(w)) {
        vocabSet.add(w);
        vocabList.push(w);
      }
    }
  }

  for (const part of model.parts) {
    for (const m of part.measures || []) {
      for (const e of m.entries || []) {
        if (e.kind !== 'note' || e.isRest || !Array.isArray(e.lyrics) || !e.lyrics.length) continue;
        for (const lyr of e.lyrics) {
          const before = lyr.text;
          if (!before) continue;

          // Strip stray OCR noise characters
          let cleaned = before.replace(/[|`~•]/g, '');
          // Preserve real contractions (e.g. I’m -> I'm if in vocab), otherwise strip stray curly quotes inside letters
          if (/([A-Za-z])[\u2018\u2019]([A-Za-z])/.test(cleaned)) {
            const asApos = cleaned.replace(/([A-Za-z])[\u2018\u2019]([A-Za-z])/g, "$1'$2");
            if (vocabSet.has(asApos.toLowerCase())) {
              cleaned = asApos;
            } else if (!vocabSet.size || !vocabSet.has(cleaned.toLowerCase())) {
              cleaned = cleaned.replace(/([A-Za-z])[\u2018\u2019]([A-Za-z])/g, '$1$2');
            }
          }

          if (vocabList.length) {
            const tokMatch = cleaned.match(/^([^A-Za-z]*)([A-Za-z][A-Za-z'-]*)([^A-Za-z]*)$/);
            if (tokMatch) {
              const lead = tokMatch[1], core = tokMatch[2], trail = tokMatch[3];
              const coreLower = core.toLowerCase();
              if (core.length >= 4 && !vocabSet.has(coreLower)) {
                const maxDist = core.length >= 5 ? 2 : 1;
                let bestDist = maxDist + 1;
                let bestWords = [];
                for (const vw of vocabList) {
                  if (Math.abs(vw.length - coreLower.length) > maxDist) continue;
                  const d = sfLevenshtein(coreLower, vw);
                  if (d < bestDist) {
                    bestDist = d;
                    bestWords = [vw];
                  } else if (d === bestDist) {
                    bestWords.push(vw);
                  }
                }
                if (bestWords.length === 1 && bestDist <= maxDist) {
                  cleaned = lead + sfMatchCase(core, bestWords[0]) + trail;
                }
              }
            }
          }

          if (cleaned !== before) {
            lyr.text = cleaned;
            fixes.push({ entryId: e.id, before, after: cleaned });
          }
        }
      }
    }
  }

  return { fixedCount: fixes.length, fixes };
}

function sfReconcileMeasureUnmarkedPitches(m, oldFifths, newFifths, partTranspose) {
  if (oldFifths === newFifths || !m || !Array.isArray(m.entries)) return 0;
  const trSemis = m.activeTranspose ? sfTransposeSemis(m.activeTranspose) : sfTransposeSemis(partTranspose);
  let updated = 0;
  for (const e of m.entries) {
    if (e.kind !== 'note' || e.isRest || e.spoken || !e.step || !isFinite(e.octave)) continue;
    if (!e.accidental && (e.alter || 0) === sfKeyAlterForStep(oldFifths, e.step)) {
      e.alter = sfKeyAlterForStep(newFifths, e.step);
      e.midi = sfPitchToMidi(e.step, e.octave, e.alter);
      e.soundingMidi = e.midi !== null ? e.midi + trSemis : null;
      updated++;
    }
  }
  return updated;
}

function sfNormalizeSpuriousBassOctaveClefs(model) {
  if (!model || !Array.isArray(model.parts)) return 0;
  if (!Array.isArray(model.autoRepairs)) model.autoRepairs = [];
  let fixedCount = 0;

  for (const part of model.parts) {
    const measures = part.measures || [];
    const partTr = sfTransposeSemis(part.transpose);
    const activeSpurious = {};
    let prevClefs = null;

    for (let mi = 0; mi < measures.length; mi++) {
      const m = measures[mi];
      if (!m) continue;
      const mTr = m.activeTranspose ? sfTransposeSemis(m.activeTranspose) : partTr;
      let clearedHere = false;

      if (Array.isArray(m.clefs)) {
        for (const c of m.clefs) {
          if (!c) continue;
          const st = c.number || 1;
          if (c.sign === 'F' && Number(c.octaveChange) === -1) {
            c.octaveChange = 0;
            activeSpurious[st] = true;
            clearedHere = true;
          } else if (m.hasClefAttr) {
            activeSpurious[st] = false;
          }
        }
      }

      const entries = m.entries || [];
      for (const e of entries) {
        if (!e) continue;
        if (e.kind === 'other' && e.tag === 'attributes' && e.rawXml && /<clef\b/i.test(e.rawXml)) {
          let updatedXml = e.rawXml.replace(/<clef\b[^>]*>[\s\S]*?<\/clef>/gi, (blk) => {
            if (!/<sign>\s*F\s*<\/sign>/i.test(blk) || !/<clef-octave-change>\s*-1\s*<\/clef-octave-change>/i.test(blk)) {
              const numM = blk.match(/number\s*=\s*["'](\d+)["']/i);
              const st = numM ? (parseInt(numM[1], 10) || 1) : 1;
              activeSpurious[st] = false;
              return blk;
            }
            const numM = blk.match(/number\s*=\s*["'](\d+)["']/i);
            const st = numM ? (parseInt(numM[1], 10) || 1) : 1;
            activeSpurious[st] = true;
            clearedHere = true;
            return blk.replace(/<clef-octave-change>\s*-1\s*<\/clef-octave-change>/i, '');
          });
          if (updatedXml !== e.rawXml) e.rawXml = updatedXml;
          continue;
        }
        if (e.kind === 'note' && !e.isRest && !e.spoken && isFinite(e.octave)) {
          const st = e.staff || 1;
          if (activeSpurious[st]) {
            e.octave = Number(e.octave) + 1;
            const nextMidi = sfPitchToMidi(e.step, e.octave, e.alter || 0);
            if (nextMidi !== null) {
              e.midi = nextMidi;
              e.soundingMidi = nextMidi + mTr;
            }
          }
        }
      }

      if (mi > 0 && m.hasClefAttr && prevClefs && Array.isArray(m.clefs) && m.clefs.length === prevClefs.length) {
        const sameAll = m.clefs.every((c) => {
          const pc = prevClefs.find(p => p && p.number === c.number);
          return pc && c.sign === pc.sign && c.line === pc.line && (c.octaveChange || 0) === (pc.octaveChange || 0);
        });
        if (sameAll) m.hasClefAttr = false;
      }

      if (clearedHere) {
        fixedCount++;
        model.autoRepairs.push({
          kind: 'bass_octave_clef',
          measureNumber: m.number || String(mi + 1),
          partName: part.name || 'Part',
          detail: 'Changed spurious bass 8vb clef to standard bass clef'
        });
      }
      if (Array.isArray(m.clefs) && m.clefs.length) {
        prevClefs = Object.values(sfClefsAtBarEnd(m));
      }
    }
  }
  return fixedCount;
}

function sfStripRedundantTimeAttrs(model) {
  if (!model || !Array.isArray(model.parts)) return 0;
  let stripped = 0;
  for (const part of model.parts) {
    const measures = part.measures || [];
    let prevB = null;
    let prevBt = null;
    for (let mi = 0; mi < measures.length; mi++) {
      const m = measures[mi];
      if (!m || !m.time) continue;
      const b = m.time.beats || 4;
      const bt = m.time.beatType || 4;
      if (mi > 0 && m.hasTimeAttr && b === prevB && bt === prevBt) {
        m.hasTimeAttr = false;
        stripped++;
      }
      prevB = b;
      prevBt = bt;
    }
  }
  return stripped;
}

function sfStabilizeKeySignatures(model, hints) {
  if (!model || !Array.isArray(model.parts)) return 0;
  if (!Array.isArray(model.autoRepairs)) model.autoRepairs = [];
  model.stabilizedKeyMeasures = 0;
  if (!model.parts.length) return 0;

  const keyMode = hints && hints.keyMode ? hints.keyMode : 'auto';
  if (keyMode === 'changes') return 0;
  const rawFifths = hints && hints.keyFifths;
  const hasExplicitKey = rawFifths !== null && rawFifths !== undefined && rawFifths !== '' &&
    Number.isInteger(Number(rawFifths)) && Number(rawFifths) >= -7 && Number(rawFifths) <= 7;
  const explicitFifths = hasExplicitKey ? Number(rawFifths) : null;

  const byTrans = new Map();
  for (const part of model.parts) {
    const trChrom = (part.transpose && part.transpose.chromatic) || 0;
    if (!byTrans.has(trChrom)) byTrans.set(trChrom, []);
    byTrans.get(trChrom).push(part);
  }

  let repairedCount = 0;
  for (const [trChrom, group] of byTrans.entries()) {
    let maxMeasures = 0;
    for (const part of group) {
      if (part.measures && part.measures.length > maxMeasures) maxMeasures = part.measures.length;
    }
    if (!maxMeasures) continue;

    const counts = {};
    let totalPM = 0;
    const distinctFifths = new Set();
    let disagreementMeasures = 0;

    for (let mi = 0; mi < maxMeasures; mi++) {
      const barFifths = new Set();
      for (const part of group) {
        const m = part.measures && part.measures[mi];
        if (!m || !m.key) continue;
        const f = m.key.fifths || 0;
        counts[f] = (counts[f] || 0) + 1;
        totalPM++;
        distinctFifths.add(f);
        barFifths.add(f);
      }
      if (barFifths.size >= 2) disagreementMeasures++;
    }

    if (!hasExplicitKey && (distinctFifths.size < 2 || totalPM === 0)) continue;

    const uniq = Array.from(distinctFifths);
    let targetFifths;
    if (hasExplicitKey && (byTrans.size === 1 || trChrom === 0)) {
      targetFifths = explicitFifths;
    } else if (hasExplicitKey) {
      // Shift concert fifths to written fifths for transposing parts in a mixed-transposition score.
      const semiToFifths = { 0: 0, 7: 1, 2: 2, 9: 3, 4: 4, 11: 5, 6: 6, 5: -1, 10: -2, 3: -3, 8: -4, 1: -5 };
      const deltaSemis = ((-trChrom) % 12 + 12) % 12;
      let shifted = explicitFifths + (semiToFifths[deltaSemis] || 0);
      while (shifted > 7) shifted -= 12;
      while (shifted < -7) shifted += 12;
      targetFifths = shifted;
    } else if (keyMode === 'single') {
      uniq.sort((a, b) => (counts[b] - counts[a]) || (Math.abs(b) - Math.abs(a)));
      targetFifths = uniq[0];
    } else {
      let revisitCount = 0;
      for (const part of group) {
        const visited = new Set();
        let prev = null;
        const measures = part.measures || [];
        for (let mi = 0; mi < measures.length; mi++) {
          const m = measures[mi];
          if (!m || !m.key) continue;
          const f = m.key.fifths || 0;
          if (f !== prev) {
            if (visited.has(f)) revisitCount++;
            visited.add(f);
            prev = f;
          }
        }
      }

      const allNonPos = uniq.every(f => f <= 0);
      const allNonNeg = uniq.every(f => f >= 0);
      if (!(allNonPos || allNonNeg)) continue;

      if (group.length >= 2) {
        if (!(disagreementMeasures >= 1 && (revisitCount >= 1 || disagreementMeasures >= 2))) continue;
      } else {
        if (!(revisitCount >= 2)) continue;
      }

      const qualified = uniq.filter(f => counts[f] >= totalPM * 0.20);
      if (qualified.length) {
        qualified.sort((a, b) => (Math.abs(b) - Math.abs(a)) || (counts[b] - counts[a]));
        targetFifths = qualified[0];
      } else {
        uniq.sort((a, b) => (counts[b] - counts[a]) || (Math.abs(b) - Math.abs(a)));
        targetFifths = uniq[0];
      }
    }

    for (const part of group) {
      const measures = part.measures || [];
      for (let mi = 0; mi < measures.length; mi++) {
        const m = measures[mi];
        if (!m || !m.key) continue;
        const oldFifths = m.key.fifths || 0;
        if (oldFifths !== targetFifths) {
          m.key = Object.assign({}, m.key, { fifths: targetFifths });
          sfReconcileMeasureUnmarkedPitches(m, oldFifths, targetFifths, part.transpose);
          repairedCount++;
          model.autoRepairs.push({
            kind: 'key_signature_stabilize',
            measureNumber: m.number || String(mi + 1),
            partName: part.name || 'Part',
            detail: `Stabilized key signature ${oldFifths} -> ${targetFifths} fifths`
          });
        }
        m.hasKeyAttr = (mi === 0);
      }
    }
  }

  model.stabilizedKeyMeasures = repairedCount;
  return repairedCount;
}

if (typeof window !== 'undefined') {
  window.sfReconcileMeasureUnmarkedPitches = sfReconcileMeasureUnmarkedPitches;
  window.sfStabilizeKeySignatures = sfStabilizeKeySignatures;
  window.sfNormalizeSpuriousBassOctaveClefs = sfNormalizeSpuriousBassOctaveClefs;
  window.sfStripRedundantTimeAttrs = sfStripRedundantTimeAttrs;
}

function sfAlignPartSignatures(model) {
  if (!model || !Array.isArray(model.parts)) return model;
  if (!Array.isArray(model.autoRepairs)) model.autoRepairs = [];
  if (model.parts.length < 2) return model;

  let maxMeasures = 0;
  for (const p of model.parts) {
    if (p.measures && p.measures.length > maxMeasures) maxMeasures = p.measures.length;
  }

  for (let mi = 0; mi < maxMeasures; mi++) {
    // 1. Time signature consensus across all parts
    const timeCounts = {};
    const timeItems = [];
    for (const part of model.parts) {
      const m = part.measures && part.measures[mi];
      if (!m || !m.time) continue;
      const key = `${m.time.beats}/${m.time.beatType}`;
      timeCounts[key] = (timeCounts[key] || 0) + 1;
      timeItems.push({ part, m, key, beats: m.time.beats, beatType: m.time.beatType, symbol: m.time.symbol || null });
    }
    let bestTimeKey = null, bestTimeCount = 0;
    for (const k of Object.keys(timeCounts)) {
      if (timeCounts[k] > bestTimeCount) {
        bestTimeCount = timeCounts[k];
        bestTimeKey = k;
      }
    }
    if (bestTimeKey && bestTimeCount >= 2 && bestTimeCount > timeItems.length / 2) {
      const ref = timeItems.find(it => it.key === bestTimeKey);
      for (const it of timeItems) {
        if (it.key !== bestTimeKey) {
          const oldKey = it.key;
          const prevM = mi > 0 && it.part.measures ? it.part.measures[mi - 1] : null;
          const sameAsPrev = !!(prevM && prevM.time && prevM.time.beats === ref.beats && prevM.time.beatType === ref.beatType);
          it.m.time = { beats: ref.beats, beatType: ref.beatType, symbol: ref.symbol };
          it.m.hasTimeAttr = mi === 0 || !sameAsPrev;
          model.autoRepairs.push({
            kind: 'time_signature',
            measureNumber: it.m.number,
            partName: it.part.name,
            detail: `Aligned time signature ${oldKey} -> ${bestTimeKey}`
          });
        }
      }
    } else if (mi > 0) {
      // Mid-score single-staff propagation: if at least one part has an explicit <time> at mi > 0, propagate to others lacking it
      const explicitItems = timeItems.filter(it => it.m.hasTimeAttr);
      const nonExplicitItems = timeItems.filter(it => !it.m.hasTimeAttr);
      if (explicitItems.length >= 1 && nonExplicitItems.length >= 1) {
        const ref = explicitItems[0];
        for (const it of nonExplicitItems) {
          if (it.m.time.beats !== ref.beats || it.m.time.beatType !== ref.beatType) {
            sfPropagateTimeSigForward(it.part, mi, ref.beats, ref.beatType);
            model.autoRepairs.push({
              kind: 'time_signature_propagate',
              measureNumber: it.m.number,
              partName: it.part.name,
              detail: `Propagated ${ref.beats}/${ref.beatType} from ${ref.part.name}`
            });
          } else {
            const prevM = it.part.measures ? it.part.measures[mi - 1] : null;
            const sameAsPrev = !!(prevM && prevM.time && prevM.time.beats === ref.beats && prevM.time.beatType === ref.beatType);
            if (!sameAsPrev) it.m.hasTimeAttr = true;
          }
        }
      }
    }

    // 2. Transposition-aware key signature consensus
    const byTrans = {};
    for (const part of model.parts) {
      const m = part.measures && part.measures[mi];
      if (!m || !m.key) continue;
      const trChrom = (m.activeTranspose && m.activeTranspose.chromatic) || (part.transpose && part.transpose.chromatic) || 0;
      (byTrans[trChrom] || (byTrans[trChrom] = [])).push({ part, m, fifths: m.key.fifths || 0 });
    }
    for (const trKey of Object.keys(byTrans)) {
      const group = byTrans[trKey];
      if (group.length < 3) continue;
      const kCounts = {};
      for (const it of group) {
        kCounts[it.fifths] = (kCounts[it.fifths] || 0) + 1;
      }
      let bestFifths = null, bestKCount = 0;
      for (const fk of Object.keys(kCounts)) {
        if (kCounts[fk] > bestKCount) {
          bestKCount = kCounts[fk];
          bestFifths = Number(fk);
        }
      }
      if (bestFifths !== null && bestKCount >= 2 && bestKCount > group.length / 2) {
        for (const it of group) {
          if (it.fifths !== bestFifths) {
            const oldFifths = it.fifths;
            it.m.key.fifths = bestFifths;
            it.m.hasKeyAttr = true;
            sfReconcileMeasureUnmarkedPitches(it.m, oldFifths, bestFifths, it.part.transpose);
            model.autoRepairs.push({
              kind: 'key_signature',
              measureNumber: it.m.number,
              partName: it.part.name,
              detail: `Aligned key signature ${oldFifths} -> ${bestFifths} fifths`
            });
          }
        }
      }
    }
  }

  return model;
}
