'use strict';

// Header/credit/title erasure and time-signature editing & beat-count consensus
// extracted from web/scan-model.js. Loaded before web/scan-model.js via SCAN_FIX_FILES.

// ---------- Header / Credit / Title Erasure Helpers
function sfNormHeaderMatch(s) {
  return String(s == null ? '' : s)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function sfGetHeaderTexts(model) {
  const out = [];
  if (!model) return out;
  const counts = { credit: 0, 'work-title': 0, 'movement-title': 0, creator: 0 };

  if (model.headerXml && model.headerXml.trim()) {
    let nodes = [];
    try { nodes = sfParseExtraWrap(model.headerXml); } catch { nodes = []; }
    for (const ch of nodes) {
      if (ch.type !== 'element') continue;
      if (ch.tag === 'credit') {
        const txt = sfXmlText(ch).trim();
        if (txt) out.push({ kind: 'credit', index: counts.credit++, text: txt });
      } else if (ch.tag === 'work') {
        const wt = sfXmlChild(ch, 'work-title');
        const txt = wt ? sfXmlText(wt).trim() : '';
        if (txt) out.push({ kind: 'work-title', index: counts['work-title']++, text: txt });
      } else if (ch.tag === 'movement-title') {
        const txt = sfXmlText(ch).trim();
        if (txt) out.push({ kind: 'movement-title', index: counts['movement-title']++, text: txt });
      } else if (ch.tag === 'identification') {
        for (const cr of sfXmlChildren(ch, 'creator')) {
          const txt = sfXmlText(cr).trim();
          if (txt) out.push({ kind: 'creator', index: counts.creator++, text: txt });
        }
      }
    }
  } else {
    if (model.workTitle && String(model.workTitle).trim()) {
      out.push({ kind: 'work-title', index: 0, text: String(model.workTitle).trim() });
    }
    if (model.composer && String(model.composer).trim()) {
      out.push({ kind: 'creator', index: 0, text: String(model.composer).trim() });
    }
  }
  return out;
}

function sfRemoveHeaderText(model, targetTextOrSpec) {
  if (!model) return false;
  const isSpec = targetTextOrSpec && typeof targetTextOrSpec === 'object';
  const targetKind = isSpec ? targetTextOrSpec.kind : null;
  const targetIdx = isSpec ? Number(targetTextOrSpec.index) : -1;
  const targetNorm = isSpec ? sfNormHeaderMatch(targetTextOrSpec.text || '') : sfNormHeaderMatch(targetTextOrSpec);
  if (!isSpec && !targetNorm) return false;

  const matchesText = txt => {
    const n = sfNormHeaderMatch(txt);
    if (!n || !targetNorm) return false;
    if (n === targetNorm) return true;
    return targetNorm.length >= 3 && (n.includes(targetNorm) || targetNorm.includes(n));
  };

  let removed = false;
  if (model.headerXml && model.headerXml.trim()) {
    let nodes = [];
    try { nodes = sfParseExtraWrap(model.headerXml); } catch { nodes = []; }
    const counts = { credit: 0, 'work-title': 0, 'movement-title': 0, creator: 0 };
    const kept = [];

    for (const ch of nodes) {
      if (ch.type !== 'element') continue;
      if (ch.tag === 'credit') {
        const txt = sfXmlText(ch).trim();
        const idx = txt ? counts.credit++ : -1;
        const hit = isSpec
          ? (targetKind === 'credit' && idx === targetIdx)
          : matchesText(txt);
        if (hit) { removed = true; continue; }
        kept.push(ch);
      } else if (ch.tag === 'work') {
        const nextWorkChildren = [];
        for (const wc of ch.children || []) {
          if (wc.type === 'element' && wc.tag === 'work-title') {
            const txt = sfXmlText(wc).trim();
            const idx = txt ? counts['work-title']++ : -1;
            const hit = isSpec
              ? (targetKind === 'work-title' && idx === targetIdx)
              : matchesText(txt);
            if (hit) {
              removed = true;
              if (sfNormHeaderMatch(model.workTitle) === sfNormHeaderMatch(txt)) model.workTitle = '';
              continue;
            }
          }
          if (wc.type === 'element') nextWorkChildren.push(wc);
        }
        if (nextWorkChildren.length) {
          ch.children = nextWorkChildren;
          kept.push(ch);
        }
      } else if (ch.tag === 'movement-title') {
        const txt = sfXmlText(ch).trim();
        const idx = txt ? counts['movement-title']++ : -1;
        const hit = isSpec
          ? (targetKind === 'movement-title' && idx === targetIdx)
          : matchesText(txt);
        if (hit) {
          removed = true;
          if (sfNormHeaderMatch(model.workTitle) === sfNormHeaderMatch(txt)) model.workTitle = '';
          continue;
        }
        kept.push(ch);
      } else if (ch.tag === 'identification') {
        const nextIdChildren = [];
        for (const ic of ch.children || []) {
          if (ic.type === 'element' && ic.tag === 'creator') {
            const txt = sfXmlText(ic).trim();
            const idx = txt ? counts.creator++ : -1;
            const hit = isSpec
              ? (targetKind === 'creator' && idx === targetIdx)
              : matchesText(txt);
            if (hit) {
              removed = true;
              if (sfNormHeaderMatch(model.composer) === sfNormHeaderMatch(txt)) model.composer = '';
              continue;
            }
          }
          if (ic.type === 'element') nextIdChildren.push(ic);
        }
        if (nextIdChildren.length) {
          ch.children = nextIdChildren;
          kept.push(ch);
        }
      } else {
        kept.push(ch);
      }
    }

    if (removed) {
      model.headerXml = kept.map(sfSerializeXmlNode).join('\n  ');
    }
  } else {
    if ((isSpec && targetKind === 'work-title') || (!isSpec && matchesText(model.workTitle))) {
      model.workTitle = '';
      removed = true;
    }
    if ((isSpec && targetKind === 'creator') || (!isSpec && matchesText(model.composer))) {
      model.composer = '';
      removed = true;
    }
  }
  return removed;
}

function sfClearHeaderCredits(model, opts) {
  if (!model) return 0;
  const o = opts || {};
  const includeTitle = o.includeTitle !== false;
  let removedCount = 0;

  if (model.headerXml && model.headerXml.trim()) {
    let nodes = [];
    try { nodes = sfParseExtraWrap(model.headerXml); } catch { nodes = []; }
    const kept = [];
    for (const ch of nodes) {
      if (ch.type !== 'element') continue;
      if (ch.tag === 'credit' || ch.tag === 'movement-title' || ch.tag === 'movement-number') {
        removedCount++;
        continue;
      }
      if (ch.tag === 'work') {
        if (includeTitle) {
          removedCount++;
          continue;
        }
        kept.push(ch);
        continue;
      }
      if (ch.tag === 'identification') {
        const nextIdChildren = [];
        for (const ic of ch.children || []) {
          if (ic.type === 'element' && ic.tag === 'creator') {
            removedCount++;
            continue;
          }
          if (ic.type === 'element') nextIdChildren.push(ic);
        }
        if (nextIdChildren.length) {
          ch.children = nextIdChildren;
          kept.push(ch);
        }
        continue;
      }
      kept.push(ch);
    }
    model.headerXml = kept.map(sfSerializeXmlNode).join('\n  ');
  } else {
    if (includeTitle && model.workTitle) removedCount++;
    if (model.composer) removedCount++;
  }

  model.composer = '';
  if (includeTitle) model.workTitle = '';
  return removedCount;
}

// ---------- Time Signature Editing & Beat-Count Consensus (#143)
function sfGetEffectiveTimeSig(model, measureIndex) {
  const parts = (model && model.parts) || [];
  const mi = Math.max(0, Math.trunc(Number(measureIndex) || 0));
  for (const p of parts) {
    const m = p.measures && p.measures[mi];
    if (m && m.hasTimeAttr && m.time) {
      return { beats: m.time.beats || 4, beatType: m.time.beatType || 4, explicit: true };
    }
  }
  for (let i = mi - 1; i >= 0; i--) {
    for (const p of parts) {
      const m = p.measures && p.measures[i];
      if (m && m.hasTimeAttr && m.time) {
        return { beats: m.time.beats || 4, beatType: m.time.beatType || 4, explicit: false };
      }
    }
  }
  const firstM = parts[0] && parts[0].measures && parts[0].measures[mi];
  if (firstM && firstM.time) {
    return { beats: firstM.time.beats || 4, beatType: firstM.time.beatType || 4, explicit: false };
  }
  return { beats: 4, beatType: 4, explicit: false };
}

function sfPropagateTimeSigForward(part, startMi, beats, beatType) {
  const measures = (part && part.measures) || [];
  if (startMi < 0 || startMi >= measures.length) return;
  for (let i = startMi; i < measures.length; i++) {
    const m = measures[i];
    if (i > startMi && m.hasTimeAttr) break;
    const prevExpectedQ = ((m.time && m.time.beats) || 4) * 4 / ((m.time && m.time.beatType) || 4);
    m.time = { beats, beatType, symbol: null };
    if (i === startMi) m.hasTimeAttr = true;
    const normalized = sfNormalizeMeasureRestsInMeasure(m, { prevExpectedQ });
    if (!normalized) {
      sfSyncMeasureBackups(m);
      sfRecalcMeasureOnsets(m);
    }
  }
}

function sfSetMeasureTimeSig(model, measureIndex, beats, beatType, opts) {
  const parts = (model && model.parts) || [];
  if (!parts.length) return false;
  const mi = Math.trunc(Number(measureIndex) || 0);
  if (mi < 0) return false;
  const b = Math.max(1, Math.trunc(Number(beats) || 4));
  const bt = Math.max(1, Math.trunc(Number(beatType) || 4));
  const o = opts || {};

  let maxMeasures = 0;
  for (const p of parts) {
    if (p.measures && p.measures.length > maxMeasures) maxMeasures = p.measures.length;
  }
  if (mi >= maxMeasures) return false;

  if (o.thisBarOnly && mi + 1 < maxMeasures) {
    const prev = sfGetEffectiveTimeSig(model, mi);
    for (const p of parts) {
      const nextM = p.measures && p.measures[mi + 1];
      if (nextM && !nextM.hasTimeAttr) {
        nextM.hasTimeAttr = true;
        sfPropagateTimeSigForward(p, mi + 1, prev.beats, prev.beatType);
      }
    }
  }

  for (const p of parts) {
    if (p.measures && p.measures[mi]) {
      sfPropagateTimeSigForward(p, mi, b, bt);
    }
  }
  sfStripRedundantTimeAttrs(model);
  return true;
}

function sfRemoveMeasureTimeSig(model, measureIndex) {
  const parts = (model && model.parts) || [];
  const mi = Math.trunc(Number(measureIndex) || 0);
  if (!parts.length || mi <= 0) return false;

  let anyExplicit = false;
  for (const p of parts) {
    const m = p.measures && p.measures[mi];
    if (m && m.hasTimeAttr) {
      anyExplicit = true;
      m.hasTimeAttr = false;
    }
  }
  if (!anyExplicit) return false;

  const prev = sfGetEffectiveTimeSig(model, mi - 1);
  for (const p of parts) {
    const measures = p.measures || [];
    for (let i = mi; i < measures.length; i++) {
      const m = measures[i];
      if (i > mi && m.hasTimeAttr) break;
      const prevExpectedQ = ((m.time && m.time.beats) || 4) * 4 / ((m.time && m.time.beatType) || 4);
      m.time = { beats: prev.beats, beatType: prev.beatType, symbol: null };
      const normalized = sfNormalizeMeasureRestsInMeasure(m, { prevExpectedQ });
      if (!normalized) {
        sfSyncMeasureBackups(m);
        sfRecalcMeasureOnsets(m);
      }
    }
  }
  sfStripRedundantTimeAttrs(model);
  return true;
}

function sfBeatTotalToMeter(totalQ, activeBt) {
  const candidates = [
    { q: 1.5, beats: 3, beatType: 8 },
    { q: 2,   beats: 2, beatType: 4 },
    { q: 3,   beats: activeBt === 8 ? 6 : 3, beatType: activeBt === 8 ? 8 : 4 },
    { q: 4,   beats: activeBt === 2 ? 2 : 4, beatType: activeBt === 2 ? 2 : 4 },
    { q: 4.5, beats: 9, beatType: 8 },
    { q: 5,   beats: 5, beatType: 4 },
    { q: 6,   beats: activeBt === 2 ? 3 : 6, beatType: activeBt === 2 ? 2 : 4 }
  ];
  for (const c of candidates) {
    if (Math.abs(totalQ - c.q) <= 0.02) return { beats: c.beats, beatType: c.beatType };
  }
  return null;
}

function sfMeasureStaffBeatTotals(model, mi) {
  const totals = [];
  for (const part of (model && model.parts) || []) {
    const m = part.measures && part.measures[mi];
    if (!m) continue;
    const numStaves = part.staves || 1;
    for (let st = 1; st <= numStaves; st++) {
      const items = (m.entries || []).filter(e =>
        (e.kind === 'note' || e.kind === 'rest') && !e.isGrace && !e.isChord && (e.staff || 1) === st
      );
      if (!items.length) continue;
      // Pick primary voice on that staff
      const primaryVoice = items[0].voice || '1';
      const vItems = items.filter(e => (e.voice || '1') === primaryVoice);
      const isWholeRest = vItems.length === 1 && vItems[0].isRest && (
        vItems[0].measureRest || (vItems[0].type === 'whole' && !vItems[0].dots)
      );
      if (isWholeRest) continue;
      const sumQ = vItems.reduce((s, e) => s + (e.durationQ || 0), 0);
      if (sumQ > 0.1) totals.push(sumQ);
    }
  }
  return totals;
}

function sfSuggestTimeSigChanges(model) {
  const parts = (model && model.parts) || [];
  if (!parts.length) return [];
  let maxMeasures = 0;
  for (const p of parts) {
    if (p.measures && p.measures.length > maxMeasures) maxMeasures = p.measures.length;
  }

  let totalStaves = 0;
  for (const p of parts) totalStaves += (p.staves || 1);

  const suggestions = [];
  for (let mi = 1; mi < maxMeasures; mi++) {
    const eff = sfGetEffectiveTimeSig(model, mi);
    const activeQ = eff.beats * 4 / eff.beatType;
    const totals = sfMeasureStaffBeatTotals(model, mi);
    if (!totals.length) continue;
    const minNeeded = totalStaves > 1 ? 2 : 1;
    if (totals.length < minNeeded) continue;

    const counts = {};
    for (const tq of totals) {
      const cand = sfBeatTotalToMeter(tq, eff.beatType);
      if (!cand) continue;
      const k = `${cand.beats}/${cand.beatType}`;
      counts[k] = (counts[k] || 0) + 1;
    }

    let bestKey = null, bestCount = 0;
    for (const k of Object.keys(counts)) {
      if (counts[k] > bestCount) { bestCount = counts[k]; bestKey = k; }
    }
    if (!bestKey) continue;
    if (bestCount / totals.length < 0.6) continue;

    const [bStr, btStr] = bestKey.split('/');
    const beats = Number(bStr), beatType = Number(btStr);
    if (beats === eff.beats && beatType === eff.beatType) continue;
    // Never suggest an equivalent-length meter (e.g. 4/4 for a complete 2/2 bar, or 3/4 for 6/8)
    if (Math.abs((beats * 4 / beatType) - activeQ) <= 0.02) continue;

    // Determine if thisBarOnly: check if mi+1 matches activeQ
    let thisBarOnly = false;
    if (mi + 1 < maxMeasures) {
      const nextTotals = sfMeasureStaffBeatTotals(model, mi + 1);
      if (nextTotals.length && nextTotals.every(tq => Math.abs(tq - activeQ) <= 0.02)) {
        thisBarOnly = true;
      }
    }

    const mNum = (parts[0] && parts[0].measures[mi] && parts[0].measures[mi].number) || String(mi + 1);
    suggestions.push({
      measureIndex: mi,
      beats,
      beatType,
      thisBarOnly,
      allAgree: bestCount === totals.length && totals.length >= 2,
      label: `Set m. ${mNum} to ${beats}/${beatType}${thisBarOnly ? ' (1 bar)' : ''}`
    });
  }
  return suggestions;
}

function sfAutoInferTimeSigChanges(model, hints) {
  const meterMode = hints && hints.meterMode ? hints.meterMode : 'auto';
  const rawTimeSig = hints && hints.timeSig ? String(hints.timeSig).trim() : '';
  const tsMatch = meterMode !== 'changes' ? rawTimeSig.match(/^(\d{1,2})\/(\d{1,2})$/) : null;
  if (tsMatch) {
    const targetB = Math.max(1, Number(tsMatch[1]));
    const targetBt = Math.max(1, Number(tsMatch[2]));
    const targetSym = (targetB === 2 && targetBt === 2) ? 'cut' : null;
    const parts = (model && model.parts) || [];
    let changedBars = 0;
    for (const p of parts) {
      const measures = p.measures || [];
      for (let mi = 0; mi < measures.length; mi++) {
        const m = measures[mi];
        if (!m) continue;
        const prevB = (m.time && m.time.beats) || 4;
        const prevBt = (m.time && m.time.beatType) || 4;
        const prevExpectedQ = prevB * 4 / prevBt;
        const changed = prevB !== targetB || prevBt !== targetBt;
        m.time = { beats: targetB, beatType: targetBt, symbol: targetSym };
        m.hasTimeAttr = (mi === 0);
        if (changed) {
          changedBars++;
          const normalized = sfNormalizeMeasureRestsInMeasure(m, { prevExpectedQ });
          if (!normalized) {
            sfSyncMeasureBackups(m);
            sfRecalcMeasureOnsets(m);
          }
        }
      }
    }
    if (changedBars > 0) {
      model.autoRepairs = model.autoRepairs || [];
      model.autoRepairs.push({
        kind: 'time_signature_infer',
        measureNumber: '1',
        partName: 'All parts',
        detail: `Applied pre-scan time signature ${targetB}/${targetBt}`
      });
    }
    return model;
  }

  if (meterMode === 'single') {
    const parts = (model && model.parts) || [];
    if (!parts.length) return model;
    let maxMeasures = 0;
    const counts = {};
    for (const p of parts) {
      const measures = p.measures || [];
      if (measures.length > maxMeasures) maxMeasures = measures.length;
      for (const m of measures) {
        if (!m || !m.time) continue;
        const b = m.time.beats || 4;
        const bt = m.time.beatType || 4;
        const k = `${b}/${bt}`;
        counts[k] = (counts[k] || 0) + 1;
      }
    }
    const keys = Object.keys(counts);
    if (keys.length < 2 || maxMeasures === 0) return model;
    keys.sort((a, b) => counts[b] - counts[a]);
    const [domBStr, domBtStr] = keys[0].split('/');
    const domBeats = Number(domBStr);
    const domBeatType = Number(domBtStr);

    const outliers = [];
    for (let mi = 0; mi < maxMeasures; mi++) {
      let differs = false;
      for (const p of parts) {
        const m = p.measures && p.measures[mi];
        if (!m || !m.time) continue;
        if ((m.time.beats || 4) !== domBeats || (m.time.beatType || 4) !== domBeatType) {
          differs = true;
          break;
        }
      }
      if (differs) outliers.push(mi);
    }

    if (outliers.length > 0 && outliers.length < maxMeasures / 2) {
      model.autoRepairs = model.autoRepairs || [];
      for (const mi of outliers) {
        const nextKeepDom = [];
        if (mi + 1 < maxMeasures) {
          for (const p of parts) {
            const nextM = p.measures && p.measures[mi + 1];
            if (nextM && !nextM.hasTimeAttr && nextM.time &&
                (nextM.time.beats || 4) === domBeats && (nextM.time.beatType || 4) === domBeatType) {
              nextKeepDom.push(nextM);
              nextM.hasTimeAttr = true;
            }
          }
        }
        sfSetMeasureTimeSig(model, mi, domBeats, domBeatType, { thisBarOnly: true });
        for (const nm of nextKeepDom) nm.hasTimeAttr = false;
        const mNum = (parts[0] && parts[0].measures[mi] && parts[0].measures[mi].number) || String(mi + 1);
        model.autoRepairs.push({
          kind: 'time_signature_infer',
          measureNumber: mNum,
          partName: 'All parts',
          detail: `Kept single meter ${domBeats}/${domBeatType}`
        });
      }
    }
    return model;
  }

  const sugs = sfSuggestTimeSigChanges(model);
  if (!sugs.length) return model;
  model.autoRepairs = model.autoRepairs || [];

  let i = 0;
  while (i < sugs.length) {
    if (!sugs[i].allAgree) { i++; continue; }
    let j = i;
    while (j + 1 < sugs.length &&
           sugs[j + 1].allAgree &&
           sugs[j + 1].measureIndex === sugs[j].measureIndex + 1 &&
           sugs[j + 1].beats === sugs[i].beats &&
           sugs[j + 1].beatType === sugs[i].beatType) {
      j++;
    }
    const runLen = j - i + 1;
    // Two half-length bars in a row are one printed bar split over a line break or repeat, not a new
    // meter, unless the teacher said the meter changes.
    const printed = sfGetEffectiveTimeSig(model, sugs[i].measureIndex);
    const splitBar = meterMode !== 'changes' && !!printed &&
      Math.abs(2 * sugs[i].beats / sugs[i].beatType - printed.beats / printed.beatType) < 1e-6;
    if (runLen >= 2 && !splitBar) {
      const startMi = sugs[i].measureIndex;
      const b = sugs[i].beats, bt = sugs[i].beatType;
      sfSetMeasureTimeSig(model, startMi, b, bt, { thisBarOnly: false });
      const mNum = (model.parts[0] && model.parts[0].measures[startMi] && model.parts[0].measures[startMi].number) || String(startMi + 1);
      model.autoRepairs.push({
        kind: 'time_signature_infer',
        measureNumber: mNum,
        partName: 'All parts',
        detail: `Inferred ${b}/${bt} across ${runLen} consecutive measures`
      });
    } else if (meterMode === 'changes' && runLen === 1) {
      const startMi = sugs[i].measureIndex;
      const b = sugs[i].beats, bt = sugs[i].beatType;
      sfSetMeasureTimeSig(model, startMi, b, bt, { thisBarOnly: true });
      const mNum = (model.parts[0] && model.parts[0].measures[startMi] && model.parts[0].measures[startMi].number) || String(startMi + 1);
      model.autoRepairs.push({
        kind: 'time_signature_infer',
        measureNumber: mNum,
        partName: 'All parts',
        detail: `Inferred ${b}/${bt} for 1 measure`
      });
    }
    i = j + 1;
  }
  return model;
}
