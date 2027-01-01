'use strict';

// Multi-page MusicXML model appending helpers
// extracted from web/scan-model.js. Loaded before web/scan-model.js via SCAN_FIX_FILES.

function _sfIsGrandPart(part) {
  if (!part) return false;
  if ((part.staves || 1) >= 2) return true;
  for (const m of part.measures || []) {
    for (const e of m.entries || []) {
      if (e && e.staff === 2) return true;
    }
  }
  return false;
}

function _sfPrimaryClefSign(part) {
  const clefs = part && part.measures && part.measures[0] && Array.isArray(part.measures[0].clefs)
    ? part.measures[0].clefs
    : [];
  const c1 = clefs.find(c => (c.number || 1) === 1) || clefs[0];
  return (c1 && c1.sign) ? String(c1.sign).toUpperCase() : 'G';
}

function _sfIsGenericVoiceLabel(name) {
  const s = String(name || '').trim();
  if (!s) return true;
  return /^(voice(?:\s*\d+)?|part\s*\d+|p\d+|\d+|vocals?)$/i.test(s);
}

function _sfMakeWholeRestMeasure(refMeasure, pi, mi, opts) {
  const o = opts || {};
  const src = refMeasure || {};
  const div = (Number(o.divisions) > 0 ? Number(o.divisions) : (Number(src.divisions) > 0 ? Number(src.divisions) : 1));
  const key = o.key
    ? Object.assign({}, o.key)
    : (src.key ? Object.assign({}, src.key) : { fifths: 0, mode: 'major', modeGiven: false });
  const time = o.time
    ? Object.assign({}, o.time)
    : (src.time ? Object.assign({}, src.time) : { beats: 4, beatType: 4, symbol: null });
  const isGrand = !!o.isGrand;
  const includeHeader = !!o.includeHeader;
  const clefs = Array.isArray(o.clefs) && o.clefs.length
    ? o.clefs.map(c => Object.assign({}, c))
    : (isGrand
      ? [{ number: 1, sign: 'G', line: 2, octaveChange: 0 }, { number: 2, sign: 'F', line: 4, octaveChange: 0 }]
      : [{ number: 1, sign: 'G', line: 2, octaveChange: 0 }]);

  const expectedQ = (time.beats || 4) * 4 / (time.beatType || 4);
  const expectedDivs = Math.max(1, Math.round(div * expectedQ));
  const hasKeyAttr = o.hasKeyAttr !== undefined ? !!o.hasKeyAttr : includeHeader;
  const hasTimeAttr = o.hasTimeAttr !== undefined ? !!o.hasTimeAttr : includeHeader;
  const hasDivisionsAttr = o.hasDivisionsAttr !== undefined ? !!o.hasDivisionsAttr : includeHeader;
  const hasClefAttr = o.hasClefAttr !== undefined ? !!o.hasClefAttr : includeHeader;
  const stavesAttr = includeHeader ? (isGrand ? 2 : null) : null;

  const entries = [];
  if (hasDivisionsAttr || hasKeyAttr || hasTimeAttr || hasClefAttr || stavesAttr) {
    entries.push({
      id: '',
      kind: 'other',
      partIndex: pi,
      measureIndex: mi,
      tag: 'attributes',
      isAttributesSlot: true,
      rawXml: '',
      tempoBpm: 0,
      onsetQ: 0
    });
  }
  const rest1 = sfMakeEntry({
    kind: 'rest',
    partIndex: pi,
    measureIndex: mi,
    voice: '1',
    staff: 1,
    isRest: true,
    measureRest: true,
    type: 'whole',
    dots: 0,
    durationDivs: expectedDivs,
    durationQ: expectedQ,
    onsetQ: 0
  });
  rest1.isWholeMeasureRest = true;
  entries.push(rest1);

  if (isGrand) {
    entries.push({
      id: '',
      kind: 'backup',
      partIndex: pi,
      measureIndex: mi,
      durationDivs: expectedDivs,
      targetDivs: 0,
      durationQ: expectedQ,
      voice: null,
      staff: null,
      onsetQ: expectedQ,
      extraXml: ''
    });
    const rest2 = sfMakeEntry({
      kind: 'rest',
      partIndex: pi,
      measureIndex: mi,
      voice: '5',
      staff: 2,
      isRest: true,
      measureRest: true,
      type: 'whole',
      dots: 0,
      durationDivs: expectedDivs,
      durationQ: expectedQ,
      onsetQ: 0
    });
    rest2.isWholeMeasureRest = true;
    entries.push(rest2);
  }

  const m = {
    index: mi,
    number: String(mi + 1),
    implicit: false,
    attrs: { number: String(mi + 1) },
    divisions: div,
    hasDivisionsAttr,
    key,
    hasKeyAttr,
    time,
    hasTimeAttr,
    clefs,
    hasClefAttr,
    stavesAttr,
    transposeAttr: null,
    activeTranspose: { diatonic: 0, chromatic: 0, octaveChange: 0 },
    extraAttributesXml: '',
    repeats: { fwd: false, back: 0, ending: null, endClose: false },
    tempos: [],
    entries
  };
  sfRecalcMeasureOnsets(m);
  return m;
}

function _sfRebuildHeaderPartList(model) {
  if (!model || !model.headerXml || !model.headerXml.trim()) return;
  try {
    const wrap = sfParseXml('<sf-hdr>' + model.headerXml + '</sf-hdr>');
    const pl = sfXmlChild(wrap, 'part-list');
    const newPlChildren = (model.parts || []).map(p => ({
      type: 'element',
      tag: 'score-part',
      attrs: { id: p.id },
      children: [{
        type: 'element',
        tag: 'part-name',
        attrs: {},
        children: [{ type: 'text', text: p.name || p.id }]
      }]
    }));
    if (pl) {
      pl.children = newPlChildren;
    } else {
      wrap.children.push({
        type: 'element',
        tag: 'part-list',
        attrs: {},
        children: newPlChildren
      });
    }
    model.headerXml = (wrap.children || [])
      .filter(c => c.type === 'element')
      .map(sfSerializeXmlNode)
      .join('\n  ');
  } catch { /* keep headerXml untouched if malformed */ }
}

function _sfNextUniquePartId(existingIds) {
  let n = 1;
  while (existingIds.has('P' + n)) n++;
  const id = 'P' + n;
  existingIds.add(id);
  return id;
}

function sfAppendPageToModel(liveModel, pageModel, hints) {
  void hints;
  if (!liveModel || !Array.isArray(liveModel.parts)) {
    return { appendedCount: 0, startMeasureIndex: 0, addedParts: 0 };
  }
  const liveCount = liveModel.parts.reduce((mx, p) => Math.max(mx, (p.measures || []).length), 0);
  if (!pageModel || !Array.isArray(pageModel.parts) || !pageModel.parts.length) {
    return { appendedCount: 0, startMeasureIndex: liveCount, addedParts: 0 };
  }
  const pageCount = pageModel.parts.reduce((mx, p) => Math.max(mx, (p.measures || []).length), 0);
  if (pageCount === 0) {
    return { appendedCount: 0, startMeasureIndex: liveCount, addedParts: 0 };
  }

  const liveGrand = [];
  const liveSingle = [];
  liveModel.parts.forEach((p, idx) => {
    if (_sfIsGrandPart(p)) liveGrand.push(idx);
    else liveSingle.push(idx);
  });

  const pageGrand = [];
  const pageSingle = [];
  pageModel.parts.forEach((p, idx) => {
    if (_sfIsGrandPart(p)) pageGrand.push(idx);
    else pageSingle.push(idx);
  });

  const existingIds = new Set(liveModel.parts.map(p => p.id).filter(Boolean));
  const liveBar0Ref = (liveModel.parts[0] && liveModel.parts[0].measures && liveModel.parts[0].measures[0]) ||
    (pageModel.parts[0] && pageModel.parts[0].measures && pageModel.parts[0].measures[0]) || null;

  // Map pageModel part index -> live part OBJECT (safe across insertions)
  const pageIdxToLivePart = new Map();
  let addedParts = 0;

  const makePaddedNewPart = (pagePart, isGrand) => {
    const id = _sfNextUniquePartId(existingIds);
    const baseClefs = (pagePart.measures && pagePart.measures[0] && Array.isArray(pagePart.measures[0].clefs) && pagePart.measures[0].clefs.length)
      ? pagePart.measures[0].clefs.map(c => Object.assign({}, c))
      : (isGrand
        ? [{ number: 1, sign: 'G', line: 2, octaveChange: 0 }, { number: 2, sign: 'F', line: 4, octaveChange: 0 }]
        : [{ number: 1, sign: 'G', line: 2, octaveChange: 0 }]);
    const padded = [];
    for (let mi = 0; mi < liveCount; mi++) {
      const refM = (liveModel.parts[0] && liveModel.parts[0].measures && liveModel.parts[0].measures[mi]) || liveBar0Ref;
      const prevM = mi > 0 ? padded[mi - 1] : null;
      const keyChanged = !!(prevM && refM && refM.key && prevM.key &&
        (refM.key.fifths !== prevM.key.fifths || (refM.key.mode || 'major') !== (prevM.key.mode || 'major')));
      const timeChanged = !!(prevM && refM && refM.time && prevM.time &&
        (refM.time.beats !== prevM.time.beats || refM.time.beatType !== prevM.time.beatType));
      padded.push(_sfMakeWholeRestMeasure(refM, 0, mi, {
        includeHeader: mi === 0,
        hasDivisionsAttr: mi === 0,
        hasKeyAttr: mi === 0 || keyChanged,
        hasTimeAttr: mi === 0 || timeChanged,
        hasClefAttr: mi === 0,
        isGrand,
        clefs: baseClefs
      }));
    }
    return {
      id,
      name: pagePart.name || (isGrand ? 'Piano' : 'Voice'),
      staves: isGrand ? 2 : 1,
      transpose: pagePart.transpose ? Object.assign({}, pagePart.transpose) : { diatonic: 0, chromatic: 0, octaveChange: 0 },
      measures: padded
    };
  };

  // 1) Grand-staff parts match strictly in order; extras append at end
  const extraGrandParts = [];
  for (let k = 0; k < pageGrand.length; k++) {
    const pIdx = pageGrand[k];
    const pPart = pageModel.parts[pIdx];
    if (k < liveGrand.length) {
      pageIdxToLivePart.set(pIdx, liveModel.parts[liveGrand[k]]);
    } else {
      const np = makePaddedNewPart(pPart, true);
      extraGrandParts.push(np);
      pageIdxToLivePart.set(pIdx, np);
      addedParts++;
    }
  }

  // 2) Single-staff parts match strictly clef-first (non-'G' clefs first, then 'G', then remaining free)
  const freeSingleLive = liveSingle.slice();
  const matchedPageSingles = new Set();

  // Pass 1: non-'G' clefs (e.g. 'F', 'C') match exact same clef first
  for (const pIdx of pageSingle) {
    const pClef = _sfPrimaryClefSign(pageModel.parts[pIdx]);
    if (pClef === 'G') continue;
    const hitPos = freeSingleLive.findIndex(lIdx => _sfPrimaryClefSign(liveModel.parts[lIdx]) === pClef);
    if (hitPos >= 0) {
      pageIdxToLivePart.set(pIdx, liveModel.parts[freeSingleLive[hitPos]]);
      freeSingleLive.splice(hitPos, 1);
      matchedPageSingles.add(pIdx);
    }
  }

  // Pass 2: 'G' clefs match exact 'G' slots
  for (const pIdx of pageSingle) {
    if (matchedPageSingles.has(pIdx)) continue;
    const pClef = _sfPrimaryClefSign(pageModel.parts[pIdx]);
    if (pClef !== 'G') continue;
    const hitPos = freeSingleLive.findIndex(lIdx => _sfPrimaryClefSign(liveModel.parts[lIdx]) === 'G');
    if (hitPos >= 0) {
      pageIdxToLivePart.set(pIdx, liveModel.parts[freeSingleLive[hitPos]]);
      freeSingleLive.splice(hitPos, 1);
      matchedPageSingles.add(pIdx);
    }
  }

  // Pass 3: remaining unmatched fill any free single-staff slots top-down
  for (const pIdx of pageSingle) {
    if (matchedPageSingles.has(pIdx)) continue;
    if (freeSingleLive.length > 0) {
      const lIdx = freeSingleLive.shift();
      pageIdxToLivePart.set(pIdx, liveModel.parts[lIdx]);
      matchedPageSingles.add(pIdx);
    }
  }

  // Extra single-staff parts insert before the first grand-staff part (respecting clef order: treble before bass)
  const extraSingleEntries = [];
  for (const pIdx of pageSingle) {
    if (matchedPageSingles.has(pIdx)) continue;
    const pPart = pageModel.parts[pIdx];
    extraSingleEntries.push({
      pIdx,
      clef: _sfPrimaryClefSign(pPart),
      part: makePaddedNewPart(pPart, false)
    });
  }
  if (extraSingleEntries.length) {
    const clefRank = c => (c === 'F' ? 2 : (c === 'C' ? 1 : 0));
    extraSingleEntries.sort((a, b) => (clefRank(a.clef) - clefRank(b.clef)) || (a.pIdx - b.pIdx));
    const firstGrandPos = liveModel.parts.findIndex(_sfIsGrandPart);
    const insertAt = firstGrandPos >= 0 ? firstGrandPos : liveModel.parts.length;
    const newSingles = extraSingleEntries.map(x => {
      pageIdxToLivePart.set(x.pIdx, x.part);
      addedParts++;
      return x.part;
    });
    liveModel.parts.splice(insertAt, 0, ...newSingles);
  }

  if (extraGrandParts.length) {
    liveModel.parts.push(...extraGrandParts);
  }

  // Normalize generic voice names cleanly when multiple single-staff parts exist
  let renamedAny = false;
  const singlePartsNow = liveModel.parts.filter(p => !_sfIsGrandPart(p));
  if (singlePartsNow.length >= 2) {
    let voiceNum = 1;
    for (const sp of singlePartsNow) {
      if (_sfIsGenericVoiceLabel(sp.name)) {
        const nextName = 'Voice ' + (voiceNum++);
        if (sp.name !== nextName) {
          sp.name = nextName;
          renamedAny = true;
        }
      }
    }
  }

  // Invert map: livePart -> pagePart
  const livePartToPagePart = new Map();
  for (const [pIdx, lPart] of pageIdxToLivePart.entries()) {
    livePartToPagePart.set(lPart, pageModel.parts[pIdx]);
  }

  // Build reference measure per page measure index
  const getPageRef = (k) => {
    for (const p of pageModel.parts) {
      if (p.measures && p.measures[k]) return p.measures[k];
    }
    return (pageModel.parts[0] && pageModel.parts[0].measures && pageModel.parts[0].measures[0]) || null;
  };

  // Append pageCount measures to every live part without touching 0..liveCount-1
  for (let li = 0; li < liveModel.parts.length; li++) {
    const lPart = liveModel.parts[li];
    const pPart = livePartToPagePart.get(lPart);
    const isGrand = _sfIsGrandPart(lPart) || (pPart ? _sfIsGrandPart(pPart) : false);
    const prevM = liveCount > 0 ? lPart.measures[liveCount - 1] : null;

    if (pPart) {
      const cloned = JSON.parse(JSON.stringify(pPart.measures || []));
      if (cloned.length && prevM) {
        const m0 = cloned[0];
        if (m0.divisions === prevM.divisions) m0.hasDivisionsAttr = false;
        if (m0.key && prevM.key && m0.key.fifths === prevM.key.fifths && (m0.key.mode || 'major') === (prevM.key.mode || 'major')) {
          m0.hasKeyAttr = false;
        }
        if (m0.time && prevM.time && m0.time.beats === prevM.time.beats && m0.time.beatType === prevM.time.beatType) {
          m0.hasTimeAttr = false;
        }
        if (m0.stavesAttr && m0.stavesAttr === (lPart.staves || 1)) {
          m0.stavesAttr = null;
        }
      }
      while (cloned.length < pageCount) {
        const before = cloned[cloned.length - 1] || prevM;
        const refM = getPageRef(cloned.length) || before;
        cloned.push(_sfMakeWholeRestMeasure(refM, li, liveCount + cloned.length, {
          includeHeader: false,
          clefs: before ? Object.values(sfClefsAtBarEnd(before)) : null,
          isGrand
        }));
      }
      for (const m of cloned.slice(0, pageCount)) {
        lPart.measures.push(m);
      }
      if (isGrand) lPart.staves = Math.max(lPart.staves || 1, 2);
    } else {
      for (let k = 0; k < pageCount; k++) {
        const refM = getPageRef(k) || prevM;
        const curPrev = lPart.measures[lPart.measures.length - 1] || prevM;
        const keyChanged = !!(curPrev && refM && refM.key && curPrev.key &&
          (refM.key.fifths !== curPrev.key.fifths || (refM.key.mode || 'major') !== (curPrev.key.mode || 'major')));
        const timeChanged = !!(curPrev && refM && refM.time && curPrev.time &&
          (refM.time.beats !== curPrev.time.beats || refM.time.beatType !== curPrev.time.beatType));
        const divChanged = !!(curPrev && refM && refM.divisions && curPrev.divisions && refM.divisions !== curPrev.divisions);
        lPart.measures.push(_sfMakeWholeRestMeasure(refM, li, liveCount + k, {
          includeHeader: false,
          hasDivisionsAttr: divChanged,
          hasKeyAttr: keyChanged,
          hasTimeAttr: timeChanged,
          clefs: curPrev ? Object.values(sfClefsAtBarEnd(curPrev)) : null,
          isGrand
        }));
      }
    }

    _sfRenumberMeasures(lPart);
  }

  // Merge page autoRepairs shifted by liveCount
  if (Array.isArray(pageModel.autoRepairs) && pageModel.autoRepairs.length) {
    if (!Array.isArray(liveModel.autoRepairs)) liveModel.autoRepairs = [];
    for (const r of pageModel.autoRepairs) {
      if (!r) continue;
      const copy = Object.assign({}, r);
      const localMi = typeof r.measureIndex === 'number'
        ? r.measureIndex
        : (r.measureNumber != null ? Math.max(0, (parseInt(r.measureNumber, 10) || 1) - 1) : 0);
      copy.measureIndex = liveCount + localMi;
      copy.measureNumber = String(copy.measureIndex + 1);
      liveModel.autoRepairs.push(copy);
    }
  }

  if (addedParts > 0 || renamedAny) {
    _sfRebuildHeaderPartList(liveModel);
  }

  sfReindexModelParts(liveModel);
  return { appendedCount: pageCount, startMeasureIndex: liveCount, addedParts };
}

if (typeof window !== 'undefined') {
  window.sfAppendPageToModel = sfAppendPageToModel;
}
