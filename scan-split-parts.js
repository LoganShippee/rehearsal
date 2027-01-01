'use strict';
/* Rehearsal Scan & Fix — Split-Part Merging (OCR System-Label Drift Fix).
   Loaded right before web/scan-model.js in SCAN_FIX_FILES. */

const SF_PART_ABBREVS = {
  s: 'soprano', sop: 'soprano', sopr: 'soprano', sopran: 'soprano', soprano: 'soprano',
  a: 'alto', alt: 'alto', alto: 'alto',
  t: 'tenor', ten: 'tenor', tenor: 'tenor', tenore: 'tenor', tenorc: 'tenor',
  b: 'bass', bas: 'bass', bass: 'bass', basso: 'bass',
  voice: 'voice',
  sa: 'soprano_alto',
  tb: 'tenor_bass',
  bar: 'baritone', bari: 'baritone', baritone: 'baritone',
  pno: 'piano', pn: 'piano', piano: 'piano',
  trp: 'trumpet', tpt: 'trumpet', trumpet: 'trumpet',
  cl: 'clarinet', clar: 'clarinet', clarinet: 'clarinet',
  fl: 'flute', flt: 'flute', flute: 'flute'
};

function sfNormPartName(name) {
  return String(name == null ? '' : name)
    .trim()
    .replace(/[.:,;]+$/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function sfPartNameAliasMatch(nameA, nameB) {
  const a = sfNormPartName(nameA);
  const b = sfNormPartName(nameB);
  if (!a || !b) return false;
  if (a === b) return true;

  // Bare number / roman numeral <-> "Part <n>" / "Pt <n>" / "Voice <n>" / "V <n>"
  const bareRe = /^(\d+|[ivx]+)$/;
  const prefRe = /^(?:part|pt|voice|v)\s+(\d+|[ivx]+)$/;
  const maBare = a.match(bareRe), mbPref = b.match(prefRe);
  if (maBare && mbPref && maBare[1] === mbPref[1]) return true;
  const mbBare = b.match(bareRe), maPref = a.match(prefRe);
  if (mbBare && maPref && mbBare[1] === maPref[1]) return true;

  // Abbreviation <-> full name (preserving optional trailing number/roman numeral)
  const splitNum = s => {
    const m = s.match(/^(.*?)(?:\s+(\d+|[ivx]+))?$/);
    return { base: (m && m[1]) || s, num: (m && m[2]) || '' };
  };
  const sa = splitNum(a), sb = splitNum(b);
  if (sa.num === sb.num) {
    const ca = SF_PART_ABBREVS[sa.base];
    const cb = SF_PART_ABBREVS[sb.base];
    if (ca && cb && ca === cb) return true;
  }
  // Single-digit Audiveris OCR typo: '5' <-> 's' / 'soprano' (when not matched as "Part 5")
  if (a === '5' && !sb.num && SF_PART_ABBREVS[sb.base] === 'soprano') return true;
  if (b === '5' && !sa.num && SF_PART_ABBREVS[sa.base] === 'soprano') return true;
  return false;
}

function sfIsGenericPartName(name) {
  const s = sfNormPartName(name);
  return !s || /^(?:voice|part\s*\d+|p\d+|\d+)$/i.test(s);
}

function sfChooseBetterPartName(nameA, nameB) {
  const a = String(nameA || '').trim();
  const b = String(nameB || '').trim();
  if (!a) return b;
  if (!b) return a;
  const aGen = sfIsGenericPartName(a), bGen = sfIsGenericPartName(b);
  if (aGen && !bGen) return b;
  if (bGen && !aGen) return a;
  const na = sfNormPartName(a), nb = sfNormPartName(b);
  const aBare = /^(\d+|[ivx]+)$/.test(na);
  const bBare = /^(\d+|[ivx]+)$/.test(nb);
  if (aBare && !bBare) return b;
  if (bBare && !aBare) return a;
  return b.length > a.length ? b : a;
}

function sfMeasureHasPlayableNotes(measure) {
  if (!measure || !measure.entries) return false;
  return measure.entries.some(e => e.kind === 'note' && !e.isRest);
}

function sfMeasureHasMergeContent(measure) {
  if (sfMeasureHasPlayableNotes(measure)) return true;
  if (!measure || !measure.entries) return false;
  return measure.entries.some(e => e.kind === 'other' && e.tag === 'direction' && !e.tempoBpm);
}

function sfReindexModelParts(model) {
  for (let pi = 0; pi < (model.parts || []).length; pi++) {
    const part = model.parts[pi];
    for (let mi = 0; mi < (part.measures || []).length; mi++) {
      const m = part.measures[mi];
      m.index = mi;
      for (let ei = 0; ei < (m.entries || []).length; ei++) {
        const e = m.entries[ei];
        e.partIndex = pi;
        e.measureIndex = mi;
        e.id = `p${pi}_m${mi}_e${ei}`;
      }
    }
  }
}

function sfSyncHeaderPartList(model, keepId, keepName, mergeId) {
  if (!model || !model.headerXml || !model.headerXml.trim()) return;
  try {
    const wrap = sfParseXml('<sf-hdr>' + model.headerXml + '</sf-hdr>');
    const pl = sfXmlChild(wrap, 'part-list');
    if (pl) {
      const nextChildren = [];
      for (const ch of pl.children || []) {
        if (ch.type === 'element' && ch.tag === 'score-part') {
          if (ch.attrs.id === mergeId) continue;
          if (ch.attrs.id === keepId) {
            const pn = sfXmlChild(ch, 'part-name');
            if (pn) pn.children = [{ type: 'text', text: keepName }];
          }
        }
        nextChildren.push(ch);
      }
      pl.children = nextChildren;
    }
    model.headerXml = (wrap.children || [])
      .filter(c => c.type === 'element')
      .map(sfSerializeXmlNode)
      .join('\n  ');
  } catch { /* keep headerXml untouched if malformed */ }
}

function sfMergeParts(model, keepIdx, mergeIdx) {
  const parts = model && model.parts;
  if (!Array.isArray(parts) || keepIdx === mergeIdx ||
      keepIdx < 0 || keepIdx >= parts.length || mergeIdx < 0 || mergeIdx >= parts.length) {
    return { ok: false, kept: null, merged: null };
  }
  const keepPart = parts[keepIdx];
  const mergePart = parts[mergeIdx];
  const oldKeepName = keepPart.name;
  const oldMergeName = mergePart.name;
  const betterName = sfChooseBetterPartName(oldKeepName, oldMergeName);
  keepPart.name = betterName;

  const minLen = Math.min(keepPart.measures.length, mergePart.measures.length);
  for (let mi = 0; mi < minLen; mi++) {
    const km = keepPart.measures[mi];
    const mm = mergePart.measures[mi];
    if (!sfMeasureHasPlayableNotes(km) && sfMeasureHasMergeContent(mm)) {
      const kDiv = km.divisions || 1;
      const mDiv = mm.divisions || 1;
      const nextDiv = sfLcm(kDiv, mDiv);
      const kScale = nextDiv / kDiv;
      const mScale = nextDiv / mDiv;
      km.divisions = nextDiv;

      const preserved = [];
      for (const e of km.entries || []) {
        if (sfIsStructuralEntry(e, false)) {
          if (kScale !== 1 && e.durationDivs) e.durationDivs = Math.round(e.durationDivs * kScale);
          preserved.push(e);
        }
      }
      const head = preserved.filter(e => e.isAttributesSlot || e.tag === 'sound' || e.tag === 'direction');
      const tail = preserved.filter(e => e.tag === 'barline');

      const copied = [];
      for (const e of mm.entries || []) {
        if (e.kind === 'note' || e.kind === 'rest' || e.kind === 'backup' || e.kind === 'forward' ||
            (e.kind === 'other' && e.tag === 'direction' && !e.tempoBpm)) {
          const clone = JSON.parse(JSON.stringify(e));
          if (mScale !== 1 && clone.durationDivs) {
            clone.durationDivs = Math.round(clone.durationDivs * mScale);
          }
          copied.push(clone);
        }
      }

      km.entries = head.concat(copied, tail);
      sfRecalcMeasureOnsets(km);
    }
  }

  parts.splice(mergeIdx, 1);
  sfReindexModelParts(model);
  sfSyncHeaderPartList(model, keepPart.id, betterName, mergePart.id);
  return { ok: true, kept: betterName, merged: oldMergeName };
}

function sfEffectivePartClefSign(part) {
  const measures = (part && part.measures) || [];
  for (let mi = 0; mi < measures.length; mi++) {
    const m = measures[mi];
    if (sfMeasureHasPlayableNotes(m) && m.clefs && m.clefs[0] && m.clefs[0].sign) {
      return m.clefs[0].sign;
    }
  }
  for (let mi = 0; mi < measures.length; mi++) {
    const m = measures[mi];
    if (m.hasClefAttr && m.clefs && m.clefs[0] && m.clefs[0].sign) {
      return m.clefs[0].sign;
    }
  }
  return null;
}

function sfPartsHavePlayableOverlap(a, b) {
  const minLen = Math.min((a.measures || []).length, (b.measures || []).length);
  for (let mi = 0; mi < minLen; mi++) {
    if (sfMeasureHasPlayableNotes(a.measures[mi]) && sfMeasureHasPlayableNotes(b.measures[mi])) {
      return true;
    }
  }
  return false;
}

function sfMergeSplitParts(model) {
  if (!model || !Array.isArray(model.parts) || model.parts.length < 2) {
    if (model) model.mergedParts = [];
    return model;
  }
  const mergedParts = [];
  let changed = true;
  while (changed) {
    changed = false;
    const parts = model.parts;
    for (let i = 0; i < parts.length && !changed; i++) {
      for (let j = i + 1; j < parts.length && !changed; j++) {
        const a = parts[i], b = parts[j];
        if (!sfPartNameAliasMatch(a.name, b.name)) continue;
        if ((a.staves || 1) !== (b.staves || 1)) continue;
        const clefA = sfEffectivePartClefSign(a);
        const clefB = sfEffectivePartClefSign(b);
        if (clefA && clefB && clefA !== clefB) continue;
        if (sfPartsHavePlayableOverlap(a, b)) continue;

        const res = sfMergeParts(model, i, j);
        if (res.ok) {
          mergedParts.push({ kept: res.kept, merged: res.merged });
          changed = true;
        }
      }
    }
  }

  // Pass 2: generic Audiveris fallback names (e.g. "Voice", "Part 2", "P2", "2").
  // Merge only when there is a UNIQUE non-overlapping same-clef candidate partner
  // so two same-clef parts (e.g. Soprano & Alto in treble) never merge ambiguously.
  const findGenericPartners = (parts, idx, clefs, generics) => {
    const clef = clefs[idx];
    if (!clef) return [];
    const a = parts[idx];
    const out = [];
    for (let k = 0; k < parts.length; k++) {
      if (k === idx) continue;
      if (!generics[idx] && !generics[k]) continue;
      const b = parts[k];
      if ((a.staves || 1) !== (b.staves || 1)) continue;
      if (!clefs[k] || clefs[k] !== clef) continue;
      if (sfPartsHavePlayableOverlap(a, b)) continue;
      out.push(k);
    }
    return out;
  };

  changed = true;
  while (changed) {
    changed = false;
    const parts = model.parts;
    const clefs = parts.map(sfEffectivePartClefSign);
    const generics = parts.map(p => sfIsGenericPartName(p.name));
    const partnerLists = parts.map((_, idx) => findGenericPartners(parts, idx, clefs, generics));

    for (let i = 0; i < parts.length && !changed; i++) {
      if (partnerLists[i].length !== 1) continue;
      const j = partnerLists[i][0];
      if (j <= i) continue;
      if (!generics[i] && !generics[j]) continue;
      if (partnerLists[j].length !== 1 || partnerLists[j][0] !== i) continue;

      const res = sfMergeParts(model, i, j);
      if (res.ok) {
        mergedParts.push({ kept: res.kept, merged: res.merged });
        changed = true;
      }
    }
  }

  model.mergedParts = mergedParts;
  return model;
}
