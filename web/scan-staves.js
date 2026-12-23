'use strict';
// Scan & Fix: adding, removing, renaming, reordering and combining staves (model.parts).

const SF_STAFF_CLEFS = {
  treble: { number: 1, sign: 'G', line: 2, octaveChange: 0 },
  treble8: { number: 1, sign: 'G', line: 2, octaveChange: -1 },
  bass: { number: 1, sign: 'F', line: 4, octaveChange: 0 },
  percussion: { number: 1, sign: 'percussion', line: 2, octaveChange: 0 }
};

function _sfStaffFail(reason, partIndex, extra) {
  return Object.assign({ ok: false, changed: false, partIndex: partIndex ?? -1, reason }, extra || {});
}

// Keeps <part-list> in model.parts order while keeping each existing part's instruments and metadata.
function _sfSyncHeaderParts(model) {
  if (!model || !model.headerXml || !model.headerXml.trim()) return;
  try {
    const wrap = sfParseXml('<sf-hdr>' + model.headerXml + '</sf-hdr>');
    let pl = sfXmlChild(wrap, 'part-list');
    const byId = {};
    if (pl) {
      for (const ch of pl.children || []) {
        if (ch.type === 'element' && ch.tag === 'score-part' && ch.attrs && ch.attrs.id) {
          byId[ch.attrs.id] = ch;
        }
      }
    } else {
      pl = { type: 'element', tag: 'part-list', attrs: {}, children: [] };
      wrap.children.push(pl);
    }
    pl.children = (model.parts || []).map(p => {
      const nameText = p.name || p.id;
      const existing = byId[p.id];
      if (existing) {
        const pn = sfXmlChild(existing, 'part-name');
        if (pn) pn.children = [{ type: 'text', text: nameText }];
        else existing.children.unshift({ type: 'element', tag: 'part-name', attrs: {}, children: [{ type: 'text', text: nameText }] });
        return existing;
      }
      return {
        type: 'element',
        tag: 'score-part',
        attrs: { id: p.id },
        children: [{ type: 'element', tag: 'part-name', attrs: {}, children: [{ type: 'text', text: nameText }] }]
      };
    });
    model.headerXml = (wrap.children || [])
      .filter(c => c.type === 'element')
      .map(sfSerializeXmlNode)
      .join('\n  ');
  } catch { /* keep headerXml untouched if malformed */ }
}

function _sfMeasureActualDivs(measure) {
  let pos = 0, maxPos = 0;
  for (const e of (measure && measure.entries) || []) {
    if (e.kind === 'backup') {
      pos = Math.max(0, pos - (e.durationDivs || 0));
    } else if (e.kind === 'forward') {
      pos += (e.durationDivs || 0);
      if (pos > maxPos) maxPos = pos;
    } else if ((e.kind === 'note' || e.kind === 'rest') && !e.isGrace && !e.isChord) {
      pos += (e.durationDivs || 0);
      if (pos > maxPos) maxPos = pos;
    }
  }
  return maxPos;
}

function _sfPickupRestShape(durationQ) {
  const table = [
    [4, 'whole', 0], [3, 'half', 1], [2, 'half', 0],
    [1.5, 'quarter', 1], [1, 'quarter', 0],
    [0.75, 'eighth', 1], [0.5, 'eighth', 0], [0.25, '16th', 0]
  ];
  for (const [q, type, dots] of table) {
    if (Math.abs(durationQ - q) < 0.001) return { type, dots };
  }
  return { type: 'whole', dots: 0 };
}

function _sfCopyBarlinesToMeasure(refM, targetM) {
  const left = [];
  const right = [];
  for (const e of (refM && refM.entries) || []) {
    if (e.kind !== 'other' || e.tag !== 'barline') continue;
    const clone = Object.assign({}, e, { id: '' });
    if (_sfClassifyBarline(e.rawXml).isLeft) left.push(clone);
    else right.push(clone);
  }
  if (left.length) {
    const slotIdx = targetM.entries.findIndex(e => e && e.isAttributesSlot);
    targetM.entries.splice(slotIdx >= 0 ? slotIdx + 1 : 0, 0, ...left);
  }
  if (right.length) targetM.entries.push(...right);

  targetM.repeats = refM.repeats
    ? JSON.parse(JSON.stringify(refM.repeats))
    : { fwd: false, back: 0, ending: null, endClose: false };
  targetM.ending = refM.ending || '';
  if (!left.length && !right.length && (targetM.repeats.fwd || targetM.repeats.back >= 2 || targetM.ending)) {
    sfSyncMeasureBarlines(targetM);
  }
}

function _sfInsertEntryAtOnset(measure, entry) {
  const clone = JSON.parse(JSON.stringify(entry));
  clone.id = '';
  const entries = measure.entries || (measure.entries = []);
  const at = Number(entry.onsetQ) || 0;
  let start = 0;
  while (start < entries.length && (
    entries[start].isAttributesSlot ||
    (entries[start].tag === 'barline' && _sfClassifyBarline(entries[start].rawXml).isLeft)
  )) start++;

  if (at <= 0.001) {
    entries.splice(start, 0, clone);
    return;
  }
  let idx = entries.length;
  for (let i = start; i < entries.length; i++) {
    const x = entries[i];
    if (x.kind === 'backup' || (x.tag === 'barline' && _sfClassifyBarline(x.rawXml).isRight) || (Number(x.onsetQ) || 0) >= at - 0.001) {
      idx = i;
      break;
    }
  }
  entries.splice(idx, 0, clone);
}

function _sfMeasureHasEnding(m) {
  if (!m) return false;
  if (m.ending || (m.repeats && m.repeats.ending && m.repeats.ending.length)) return true;
  return (m.entries || []).some(e => e.tag === 'barline' && /<ending\b/i.test(e.rawXml || ''));
}

function _sfCopyEndingTags(fromM, toM, removeFromSource) {
  const endingRe = /<ending\b[^>]*\/>|<ending\b[^>]*>[\s\S]*?<\/ending>/gi;
  const leftTags = [], rightTags = [];
  const nextFromEntries = [];

  for (const e of fromM.entries || []) {
    if (e.kind === 'other' && e.tag === 'barline' && /<ending\b/i.test(e.rawXml || '')) {
      const info = _sfClassifyBarline(e.rawXml);
      const found = String(e.rawXml).match(endingRe) || [];
      if (info.isLeft) leftTags.push(...found);
      else rightTags.push(...found);
      if (removeFromSource) {
        const cleaned = String(e.rawXml).replace(endingRe, '');
        if (/<(bar-style|repeat|fermata|segno|coda)\b/i.test(cleaned)) {
          nextFromEntries.push(Object.assign({}, e, { rawXml: cleaned }));
        }
        continue;
      }
    }
    nextFromEntries.push(e);
  }
  if (leftTags.length) {
    const slotIdx = toM.entries.findIndex(e => e && e.isAttributesSlot);
    toM.entries.splice(slotIdx >= 0 ? slotIdx + 1 : 0, 0, {
      id: '', kind: 'other', partIndex: 0, measureIndex: toM.index || 0,
      tag: 'barline', rawXml: `<barline location="left">${leftTags.join('')}</barline>`, tempoBpm: 0, onsetQ: 0
    });
  }
  if (rightTags.length) {
    toM.entries.push({
      id: '', kind: 'other', partIndex: 0, measureIndex: toM.index || 0,
      tag: 'barline', rawXml: `<barline location="right">${rightTags.join('')}</barline>`, tempoBpm: 0, onsetQ: 0
    });
  }
  toM.repeats = Object.assign({ fwd: false, back: 0, ending: null, endClose: false }, toM.repeats);
  toM.repeats.ending = fromM.repeats && fromM.repeats.ending ? fromM.repeats.ending.slice() : null;
  toM.repeats.endClose = !!(fromM.repeats && fromM.repeats.endClose);
  toM.ending = fromM.ending || '';

  if (removeFromSource) {
    fromM.entries = nextFromEntries;
    if (fromM.repeats) {
      fromM.repeats.ending = null;
      fromM.repeats.endClose = false;
    }
    fromM.ending = '';
  }
}

// Moves score-wide marks that only fromIndex carries onto toIndex so they stay on the top staff.
function _sfTransferScoreWideMarks(model, fromIndex, toIndex, removeFromSource) {
  const fromPart = model.parts[fromIndex];
  const toPart = model.parts[toIndex];
  if (!fromPart || !toPart) return;
  const others = model.parts.filter((_, i) => i !== fromIndex);
  const len = Math.min(fromPart.measures.length, toPart.measures.length);

  for (let mi = 0; mi < len; mi++) {
    const fromM = fromPart.measures[mi];
    const toM = toPart.measures[mi];
    const otherMs = others.map(p => p.measures[mi]).filter(Boolean);
    const toRemove = new Set();
    let fromChanged = false, toChanged = false, syncTo = false;

    const fromTempos = fromM.entries.filter(sfIsTempoEntry);
    if (fromTempos.length && !otherMs.some(m => m.entries.some(sfIsTempoEntry))) {
      for (const e of fromTempos) {
        _sfInsertEntryAtOnset(toM, e);
        if (removeFromSource) toRemove.add(e);
      }
      toChanged = true;
    }

    const fromRoads = fromM.entries.filter(e => !sfIsTempoEntry(e) && _sfDetectRoadmapKindsInEntry(e).length > 0);
    if (fromRoads.length) {
      const otherKinds = new Set(otherMs.flatMap(m => m.entries.flatMap(_sfDetectRoadmapKindsInEntry)));
      for (const e of fromRoads) {
        const kinds = _sfDetectRoadmapKindsInEntry(e);
        if (kinds.some(k => !otherKinds.has(k))) {
          _sfInsertEntryAtOnset(toM, e);
          for (const k of kinds) otherKinds.add(k);
          if (removeFromSource) toRemove.add(e);
          toChanged = true;
        }
      }
    }

    if (toRemove.size) {
      fromM.entries = fromM.entries.filter(e => !toRemove.has(e));
      fromChanged = true;
    }

    toM.repeats = Object.assign({ fwd: false, back: 0, ending: null, endClose: false }, toM.repeats);
    if (fromM.repeats && fromM.repeats.fwd && !otherMs.some(m => m.repeats && m.repeats.fwd)) {
      toM.repeats.fwd = true;
      syncTo = true;
    }
    if (fromM.repeats && fromM.repeats.back >= 2 && !otherMs.some(m => m.repeats && m.repeats.back >= 2)) {
      toM.repeats.back = fromM.repeats.back;
      syncTo = true;
    }
    if (_sfMeasureHasEnding(fromM) && !otherMs.some(_sfMeasureHasEnding)) {
      _sfCopyEndingTags(fromM, toM, removeFromSource);
      syncTo = true;
      if (removeFromSource) {
        sfSyncMeasureBarlines(fromM);
        fromChanged = true;
      }
    }

    if (syncTo) {
      sfSyncMeasureBarlines(toM);
      toChanged = true;
    }
    if (toChanged) sfRecalcMeasureOnsets(toM);
    if (fromChanged) sfRecalcMeasureOnsets(fromM);
  }
}

function sfAddStaff(model, atPartIndex, opts) {
  if (!model || !Array.isArray(model.parts) || !model.parts.length) {
    return _sfStaffFail('No score loaded.');
  }
  const o = opts || {};
  const clefKey = o.clef === undefined ? 'treble' : o.clef;
  const clefObj = SF_STAFF_CLEFS[clefKey];
  if (!clefObj) return _sfStaffFail('Unknown clef.');
  const rawIdx = Math.trunc(Number(atPartIndex));
  if (!isFinite(rawIdx)) return _sfStaffFail('Invalid staff position.');
  const insertAt = Math.max(0, Math.min(model.parts.length, rawIdx));

  const trimmed = typeof o.name === 'string' ? o.name.trim() : '';
  const name = trimmed || ('Staff ' + (model.parts.length + 1));
  const partId = _sfNextUniquePartId(new Set(model.parts.map(p => p.id)));

  const refPart = model.parts[0];
  const keyPart = model.parts.find(p => !(p.transpose && (p.transpose.chromatic || p.transpose.octaveChange))) || refPart;

  const measures = (refPart.measures || []).map((refM, mi) => {
    const keyM = (keyPart.measures && keyPart.measures[mi]) || refM;
    const prevRef = mi > 0 ? refPart.measures[mi - 1] : null;
    const prevKeyM = mi > 0 ? ((keyPart.measures && keyPart.measures[mi - 1]) || prevRef) : null;
    const isFirst = mi === 0;
    const keyChanged = !isFirst && (keyM.hasKeyAttr || !prevKeyM ||
      keyM.key.fifths !== prevKeyM.key.fifths || (keyM.key.mode || 'major') !== (prevKeyM.key.mode || 'major'));
    const timeChanged = !isFirst && (refM.hasTimeAttr || !prevRef ||
      refM.time.beats !== prevRef.time.beats || refM.time.beatType !== prevRef.time.beatType);
    const divChanged = !isFirst && (refM.hasDivisionsAttr || !prevRef || refM.divisions !== prevRef.divisions);

    const m = _sfMakeWholeRestMeasure(refM, insertAt, mi, {
      divisions: refM.divisions,
      key: keyM.key,
      time: refM.time,
      clefs: [Object.assign({}, clefObj)],
      includeHeader: isFirst,
      hasKeyAttr: isFirst || keyChanged,
      hasTimeAttr: isFirst || timeChanged,
      hasDivisionsAttr: isFirst || divChanged,
      hasClefAttr: isFirst
    });

    m.sourceMeasureIndex = null;
    m.sourcePartIndex = null;
    m.number = refM.number;
    m.implicit = !!refM.implicit;
    m.attrs = Object.assign({}, refM.attrs || {}, { number: refM.number });
    if (m.implicit) m.attrs.implicit = 'yes';
    else delete m.attrs.implicit;

    if (m.implicit) {
      const actualDivs = _sfMeasureActualDivs(refM);
      const rest = m.entries.find(e => e.kind === 'rest');
      if (rest && actualDivs > 0 && actualDivs < rest.durationDivs) {
        const shape = _sfPickupRestShape(actualDivs / (m.divisions || 1));
        rest.durationDivs = actualDivs;
        rest.durationQ = actualDivs / (m.divisions || 1);
        rest.type = shape.type;
        rest.dots = shape.dots;
      }
    }

    _sfCopyBarlinesToMeasure(refM, m);
    sfRecalcMeasureOnsets(m);
    return m;
  });

  model.parts.splice(insertAt, 0, {
    id: partId,
    name,
    staves: 1,
    transpose: { diatonic: 0, chromatic: 0, octaveChange: 0 },
    measures
  });
  sfReindexModelParts(model);
  _sfSyncHeaderParts(model);
  return { ok: true, changed: true, partIndex: insertAt, reason: '' };
}

function sfDeleteStaff(model, partIndex) {
  if (!model || !Array.isArray(model.parts) || !Number.isInteger(partIndex) ||
      partIndex < 0 || partIndex >= model.parts.length) {
    return _sfStaffFail('Staff not found.');
  }
  if (model.parts.length <= 1) {
    return _sfStaffFail('Cannot delete the only staff.', partIndex);
  }
  const newTopIndex = partIndex === 0 ? 1 : 0;
  _sfTransferScoreWideMarks(model, partIndex, newTopIndex, false);
  model.parts.splice(partIndex, 1);
  sfReindexModelParts(model);
  _sfSyncHeaderParts(model);
  return { ok: true, changed: true, partIndex: Math.min(partIndex, model.parts.length - 1), reason: '' };
}

function sfRenameStaff(model, partIndex, name) {
  if (!model || !Array.isArray(model.parts) || !Number.isInteger(partIndex) ||
      partIndex < 0 || partIndex >= model.parts.length) {
    return _sfStaffFail('Staff not found.');
  }
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (!trimmed) return _sfStaffFail('Name cannot be empty.', partIndex);
  const part = model.parts[partIndex];
  if (part.name === trimmed) {
    return { ok: true, changed: false, partIndex, reason: '' };
  }
  part.name = trimmed;
  _sfSyncHeaderParts(model);
  return { ok: true, changed: true, partIndex, reason: '' };
}

function sfMoveStaff(model, partIndex, dir) {
  if (!model || !Array.isArray(model.parts) || !Number.isInteger(partIndex) ||
      partIndex < 0 || partIndex >= model.parts.length) {
    return _sfStaffFail('Staff not found.');
  }
  if (dir !== -1 && dir !== 1) return _sfStaffFail('Direction must be up or down.', partIndex);
  const target = partIndex + dir;
  if (target < 0 || target >= model.parts.length) {
    return _sfStaffFail(dir < 0 ? 'Staff is already at the top.' : 'Staff is already at the bottom.', partIndex);
  }
  const topChanged = (partIndex === 0 && target === 1) || (partIndex === 1 && target === 0);
  if (topChanged) _sfTransferScoreWideMarks(model, 0, 1, true);

  const tmp = model.parts[partIndex];
  model.parts[partIndex] = model.parts[target];
  model.parts[target] = tmp;
  sfReindexModelParts(model);
  _sfSyncHeaderParts(model);
  return { ok: true, changed: true, partIndex: target, reason: '' };
}

function sfCombineStaves(model, fromIndex, intoIndex) {
  if (!model || !Array.isArray(model.parts) ||
      !Number.isInteger(fromIndex) || fromIndex < 0 || fromIndex >= model.parts.length ||
      !Number.isInteger(intoIndex) || intoIndex < 0 || intoIndex >= model.parts.length) {
    return _sfStaffFail('Staff not found.');
  }
  if (fromIndex === intoIndex) {
    return _sfStaffFail('Choose two different staves to combine.', intoIndex);
  }
  const fromPart = model.parts[fromIndex];
  const intoPart = model.parts[intoIndex];
  if (!sfLineIsSingle(fromPart) || !sfLineIsSingle(intoPart)) {
    return _sfStaffFail('A piano staff cannot be combined.', intoIndex);
  }

  const len = Math.min(fromPart.measures.length, intoPart.measures.length);
  const conflicts = [];
  for (let mi = 0; mi < len; mi++) {
    if (sfBarHasNotes(fromPart.measures[mi]) && sfBarHasNotes(intoPart.measures[mi])) {
      conflicts.push(intoPart.measures[mi].number || String(mi + 1));
    }
  }
  if (conflicts.length) {
    const label = conflicts.length > 1 ? 'bars ' : 'bar ';
    return _sfStaffFail(`Both staves have notes in ${label}${conflicts.join(', ')}.`, intoIndex, { conflicts });
  }

  // Group adjacent bars to move so ties and slurs across barlines stay intact.
  let runStart = -1;
  for (let mi = 0; mi <= len; mi++) {
    const moveBar = mi < len && !sfBarHasNotes(intoPart.measures[mi]) && sfBarHasNotes(fromPart.measures[mi]);
    if (moveBar && runStart < 0) runStart = mi;
    else if (!moveBar && runStart >= 0) {
      sfSwapLineBars(model, intoIndex, fromIndex, runStart, mi - 1);
      runStart = -1;
    }
  }

  const newTopIndex = fromIndex === 0 ? 1 : 0;
  _sfTransferScoreWideMarks(model, fromIndex, newTopIndex, false);
  model.parts.splice(fromIndex, 1);
  sfReindexModelParts(model);
  _sfSyncHeaderParts(model);
  const finalIndex = fromIndex < intoIndex ? intoIndex - 1 : intoIndex;
  return { ok: true, changed: true, partIndex: finalIndex, reason: '' };
}

function _sfClefKey(clef) {
  if (!clef) return 'treble';
  const sign = String(clef.sign || 'G').toUpperCase();
  if (sign === 'PERCUSSION') return 'percussion';
  if (sign === 'F') return 'bass';
  if (sign === 'G') return Number(clef.octaveChange) === -1 ? 'treble8' : 'treble';
  if (sign === 'C') return clef.line === 4 ? 'tenor' : 'alto';
  return 'treble';
}

function sfStaffRows(model) {
  if (!model || !Array.isArray(model.parts)) return [];
  return model.parts.map((part, partIndex) => {
    const staves = Math.max(1, part.staves || 1);
    const measures = part.measures || [];
    const firstWithClef = measures.find(m => m && m.clefs && m.clefs.length);
    const clef = staves > 1 ? 'grand' : _sfClefKey(firstWithClef && firstWithClef.clefs[0]);
    return {
      partIndex,
      name: part.name || ('Part ' + (partIndex + 1)),
      staves,
      clef,
      bars: measures.length,
      busyBars: measures.filter(sfBarHasNotes).length
    };
  });
}

function sfStavesPanelHtml(model, activePartIndex, esc) {
  const rows = sfStaffRows(model);
  if (!rows.length) return '';
  const escape = typeof esc === 'function' ? esc : sfDefaultEsc;
  const active = Number.isInteger(activePartIndex) && activePartIndex >= 0 && activePartIndex < rows.length ? activePartIndex : 0;
  const activeRow = rows[active];
  const activeName = escape(activeRow.name);
  const onlyOne = rows.length <= 1;

  const listHtml = rows.map(r => {
    const i = r.partIndex;
    const safeName = escape(r.name);
    const upDis = i === 0 ? ' disabled' : '';
    const downDis = i === rows.length - 1 ? ' disabled' : '';
    const delDis = onlyOne ? ' disabled' : '';
    return `<div class="sf-bar-pop-acts">` +
      `<input type="text" value="${safeName}" data-sf-staff-name="${i}" aria-label="Name for ${safeName}">` +
      `<button type="button" class="sf-ebtn" data-sf-staff-act="up" data-i="${i}" aria-label="Move ${safeName} up"${upDis}>Up</button>` +
      `<button type="button" class="sf-ebtn" data-sf-staff-act="down" data-i="${i}" aria-label="Move ${safeName} down"${downDis}>Down</button>` +
      `<button type="button" class="sf-ebtn" data-sf-staff-act="delete" data-i="${i}" aria-label="Delete ${safeName}"${delDis}>Delete</button>` +
      `</div>`;
  }).join('');

  const addHtml = `<div class="sf-pop-divider"></div>` +
    `<div class="sf-bar-pop-sec">` +
    `<div class="sf-bar-pop-lbl">Add a staff next to ${activeName}</div>` +
    `<div class="sf-bar-pop-acts">` +
    `<select data-sf-staff-clef aria-label="Clef for new staff">` +
    `<option value="treble">Treble</option>` +
    `<option value="treble8">Treble (8 below)</option>` +
    `<option value="bass">Bass</option>` +
    `<option value="percussion">Percussion</option>` +
    `</select>` +
    `<button type="button" class="sf-ebtn" data-sf-staff-act="add-above" aria-label="Add a staff above ${activeName}">Above</button>` +
    `<button type="button" class="sf-ebtn" data-sf-staff-act="add-below" aria-label="Add a staff below ${activeName}">Below</button>` +
    `</div></div>`;

  const otherSingles = rows.filter(r => r.partIndex !== active && r.staves === 1);
  const combineHtml = activeRow.staves === 1 && otherSingles.length
    ? `<div class="sf-pop-divider"></div>` +
      `<div class="sf-bar-pop-sec">` +
      `<div class="sf-bar-pop-lbl">Combine ${activeName} with</div>` +
      `<div class="sf-bar-pop-acts">` +
      `<select data-sf-staff-into aria-label="Staff to combine ${activeName} with">` +
      otherSingles.map(r => `<option value="${r.partIndex}">${escape(r.name)}</option>`).join('') +
      `</select>` +
      `<button type="button" class="sf-ebtn" data-sf-staff-act="combine" aria-label="Combine ${activeName} with chosen staff">Combine</button>` +
      `</div></div>`
    : '';

  return `<div class="sf-bar-pop-sec"><div class="sf-bar-pop-lbl">Staves</div>${listHtml}</div>${addHtml}${combineHtml}`;
}

if (typeof window !== 'undefined') {
  window.sfAddStaff = sfAddStaff;
  window.sfDeleteStaff = sfDeleteStaff;
  window.sfRenameStaff = sfRenameStaff;
  window.sfMoveStaff = sfMoveStaff;
  window.sfCombineStaves = sfCombineStaves;
  window.sfStaffRows = sfStaffRows;
  window.sfStavesPanelHtml = sfStavesPanelHtml;
}
