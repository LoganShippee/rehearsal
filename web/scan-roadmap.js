'use strict';

// Measure bounding-box extraction, repeats, pass rules, endings, and roadmap marks
// extracted from web/scan-model.js. Loaded before web/scan-model.js via SCAN_FIX_FILES.

// ---------- Measure Bounding-Box Extractor (Normalized [0..1] Page Coords)
function sfLayoutFloat(parent, tag, fallback) {
  const ch = sfXmlChild(parent, tag);
  if (!ch) return fallback;
  const txt = sfXmlText(ch).trim();
  if (!txt) return fallback;
  const val = Number(txt);
  return isFinite(val) ? val : fallback;
}

function sfExtractMeasureBoxes(xmlString) {
  if (!xmlString || typeof xmlString !== 'string') return [];
  let root;
  try {
    root = sfParseXml(xmlString);
  } catch {
    return [];
  }
  if (!root || root.tag !== 'score-partwise') return [];

  let pageW = 1860.0;
  let pageH = 2359.0;
  let leftMargin = 80.0;
  let topMargin = 80.0;
  const defaults = sfXmlChild(root, 'defaults');
  if (defaults) {
    const pl = sfXmlChild(defaults, 'page-layout');
    if (pl) {
      pageW = sfLayoutFloat(pl, 'page-width', pageW);
      pageH = sfLayoutFloat(pl, 'page-height', pageH);
      const pm = sfXmlChild(pl, 'page-margins');
      if (pm) {
        leftMargin = sfLayoutFloat(pm, 'left-margin', leftMargin);
        topMargin = sfLayoutFloat(pm, 'top-margin', topMargin);
      }
    }
  }

  const parts = sfXmlChildren(root, 'part');
  if (!parts.length) return [];
  const partMeasures = parts.map(p => sfXmlChildren(p, 'measure'));
  const maxMeasures = partMeasures.reduce((mx, ms) => Math.max(mx, ms.length), 0);

  const partStaves = parts.map(() => 1);
  const staffDists = {};
  let sysLeftMargin = 0.0;
  let page = 0;
  let yTop = topMargin;
  let prevSysBottom = topMargin;
  let xCursor = leftMargin;
  const boxes = [];

  for (let mi = 0; mi < maxMeasures; mi++) {
    const mP0 = mi < partMeasures[0].length ? partMeasures[0][mi] : null;
    if (!mP0) continue;

    for (let pi = 0; pi < partMeasures.length; pi++) {
      const ms = partMeasures[pi];
      if (mi >= ms.length) continue;
      const mEl = ms[mi];
      const attrEl = sfXmlChild(mEl, 'attributes');
      if (attrEl) {
        const stTxt = sfXmlChildText(attrEl, 'staves');
        if (stTxt && /^\d+$/.test(stTxt)) {
          partStaves[pi] = Math.max(1, parseInt(stTxt, 10));
        }
      }
      const prEl = sfXmlChild(mEl, 'print');
      if (prEl) {
        for (const sl of sfXmlChildren(prEl, 'staff-layout')) {
          const sNum = parseInt(sl.attrs.number || '1', 10) || 1;
          const sd = sfLayoutFloat(sl, 'staff-distance', NaN);
          if (isFinite(sd)) {
            staffDists[`${pi}:${sNum}`] = sd;
          }
        }
      }
    }

    const pr = sfXmlChild(mP0, 'print');
    const isNewPage = (mi === 0) || !!(pr && pr.attrs['new-page'] === 'yes');
    const isNewSys = isNewPage || !!(pr && pr.attrs['new-system'] === 'yes');

    if (isNewSys) {
      if (pr) {
        const sl = sfXmlChild(pr, 'system-layout');
        if (sl) {
          const sm = sfXmlChild(sl, 'system-margins');
          if (sm) {
            sysLeftMargin = sfLayoutFloat(sm, 'left-margin', sysLeftMargin);
          }
          if (isNewPage) {
            page += 1;
            const topDist = sfLayoutFloat(sl, 'top-system-distance', 200.0);
            yTop = topMargin + topDist;
          } else {
            const sysDist = sfLayoutFloat(sl, 'system-distance', 360.0);
            yTop = prevSysBottom + sysDist;
          }
        } else if (isNewPage) {
          page += 1;
          yTop = topMargin + 200.0;
        }
      } else if (isNewPage) {
        page += 1;
        yTop = topMargin + 200.0;
      }

      let sysHeight = 0.0;
      for (let pi = 0; pi < parts.length; pi++) {
        for (let sNum = 1; sNum <= partStaves[pi]; sNum++) {
          if (pi === 0 && sNum === 1) {
            sysHeight += 40.0;
          } else {
            const key = `${pi}:${sNum}`;
            const dist = Object.prototype.hasOwnProperty.call(staffDists, key)
              ? staffDists[key]
              : (sNum === 1 ? 90.0 : 65.0);
            sysHeight += dist + 40.0;
          }
        }
      }
      prevSysBottom = yTop + sysHeight;
      xCursor = leftMargin + sysLeftMargin;
    }

    const rawW = Number(mP0.attrs.width);
    const measW = (isFinite(rawW) && rawW > 0) ? rawW : 240.0;
    const measNum = String(mP0.attrs.number || (mi + 1));

    const padX = 36.0;
    const padTop = 85.0;
    const padBot = 115.0;
    const bx = Math.max(0.0, xCursor - padX);
    const bw = Math.min(pageW - bx, measW + 2 * padX);
    const by = Math.max(0.0, yTop - padTop);
    const bh = Math.min(pageH - by, (prevSysBottom - yTop) + padTop + padBot);

    const round5 = v => Math.round(v * 100000) / 100000;
    boxes.push({
      measure: measNum,
      index: mi,
      page: Math.max(1, page),
      x: round5(bx / pageW),
      y: round5(by / pageH),
      w: round5(bw / pageW),
      h: round5(bh / pageH)
    });
    xCursor += measW;
  }

  return boxes;
}

function _sfEnsureAttributesSlot(m, partIndex, measureIndex) {
  if (!m.entries) m.entries = [];
  const existingIdx = m.entries.findIndex(e => e && e.isAttributesSlot);
  if (existingIdx >= 0) return existingIdx;
  m.entries.unshift({
    id: '',
    kind: 'other',
    partIndex: partIndex ?? 0,
    measureIndex: measureIndex ?? 0,
    tag: 'attributes',
    isAttributesSlot: true,
    rawXml: '',
    tempoBpm: 0,
    onsetQ: 0
  });
  return 0;
}

function _sfRenumberMeasures(part) {
  let num = 1;
  for (let mi = 0; mi < (part.measures || []).length; mi++) {
    const mm = part.measures[mi];
    if (mm.implicit && mm.number === '0') {
      mm.number = '0';
    } else {
      mm.number = String(num++);
    }
    if (mm.attrs) mm.attrs.number = mm.number;
  }
}

function _sfClassifyBarline(rawXml) {
  const raw = String(rawXml || '');
  const locMatch = raw.match(/\blocation=["'](left|right|middle)["']/i);
  const loc = locMatch ? locMatch[1].toLowerCase() : 'right';
  const hasFwd = /<repeat\b[^>]*direction=["']forward["']/i.test(raw);
  const hasBack = /<repeat\b[^>]*direction=["']backward["']/i.test(raw);
  const isLeft = loc === 'left' || (hasFwd && loc !== 'right' && loc !== 'middle');
  const isRight = !isLeft && (loc === 'right' || hasBack);
  return { loc, hasFwd, hasBack, isLeft, isRight };
}

function _sfNormalizeEndingStr(val) {
  if (val == null || val === '') return '';
  const arr = Array.isArray(val)
    ? val
    : String(val).split(/[,\s]+/);
  const nums = Array.from(new Set(
    arr.map(x => parseInt(x, 10)).filter(n => isFinite(n) && n > 0)
  )).sort((a, b) => a - b);
  return nums.join(', ');
}

function _sfUpdateRepeatBarlineEntries(m) {
  if (!m) return;
  if (!Array.isArray(m.entries)) m.entries = [];
  m.repeats = Object.assign({ fwd: false, back: 0, ending: null, endClose: false }, m.repeats);

  const leftEndings = [];
  const rightEndings = [];
  let leftBarStyle = '';
  let rightBarStyle = '';
  const kept = [];

  for (const e of m.entries) {
    if (e && e.kind === 'other' && e.tag === 'barline') {
      const raw = String(e.rawXml || '');
      const info = _sfClassifyBarline(raw);
      if (info.isLeft || info.isRight) {
        const endings = raw.match(/<ending\b[^>]*\/>|<ending\b[^>]*>[\s\S]*?<\/ending>/gi) || [];
        const bsMatch = raw.match(/<bar-style\b[^>]*>[\s\S]*?<\/bar-style>/i);
        if (info.isLeft) {
          for (const endXml of endings) leftEndings.push(endXml);
          if (!info.hasFwd && bsMatch && !leftBarStyle) leftBarStyle = bsMatch[0];
        } else {
          for (const endXml of endings) rightEndings.push(endXml);
          if (!info.hasBack && bsMatch && !rightBarStyle) rightBarStyle = bsMatch[0];
        }
        continue;
      }
    }
    kept.push(e);
  }

  // Sync <ending> elements when m.ending is explicitly set or differs from existing barlines
  const hasXmlEndings = leftEndings.length > 0 || rightEndings.length > 0;
  const targetEndingStr = m.ending !== undefined
    ? _sfNormalizeEndingStr(m.ending)
    : _sfNormalizeEndingStr(m.repeats.ending);
  let xmlEndingNum = '';
  if (hasXmlEndings) {
    const firstEnd = leftEndings[0] || rightEndings[0] || '';
    const numMatch = firstEnd.match(/\bnumber=["']([^"']*)["']/i);
    if (numMatch) xmlEndingNum = _sfNormalizeEndingStr(numMatch[1]);
  }
  if (m._endingExplicit || targetEndingStr !== xmlEndingNum) {
    leftEndings.length = 0;
    rightEndings.length = 0;
    if (targetEndingStr) {
      const esc = sfXmlAttrEscape(targetEndingStr);
      leftEndings.push(`<ending number="${esc}" type="start"/>`);
      rightEndings.push(`<ending number="${esc}" type="stop"/>`);
      m.repeats.ending = targetEndingStr.split(/[,\s]+/).map(Number).filter(n => n > 0);
      m.repeats.endClose = true;
      m.ending = targetEndingStr;
    } else {
      m.repeats.ending = null;
      m.repeats.endClose = false;
      m.ending = '';
    }
  }

  let leftXml = '';
  if (m.repeats.fwd) {
    leftXml = '<barline location="left"><bar-style>heavy-light</bar-style>' +
      leftEndings.join('') +
      '<repeat direction="forward"/></barline>';
  } else if (leftEndings.length || leftBarStyle) {
    leftXml = '<barline location="left">' + leftBarStyle + leftEndings.join('') + '</barline>';
  }

  const backCount = Number(m.repeats.back) || 0;
  let rightXml = '';
  if (backCount >= 2) {
    const timesAttr = backCount > 2 ? ` times="${Math.round(backCount)}"` : '';
    rightXml = '<barline location="right"><bar-style>light-heavy</bar-style>' +
      rightEndings.join('') +
      `<repeat direction="backward"${timesAttr}/></barline>`;
  } else if (rightEndings.length || rightBarStyle) {
    rightXml = '<barline location="right">' + rightBarStyle + rightEndings.join('') + '</barline>';
  }

  if (leftXml) {
    const attrIdx = kept.findIndex(e => e && e.isAttributesSlot);
    kept.splice(attrIdx >= 0 ? attrIdx + 1 : 0, 0, {
      id: '',
      kind: 'other',
      partIndex: m.partIndex ?? 0,
      measureIndex: m.index ?? 0,
      tag: 'barline',
      rawXml: leftXml,
      tempoBpm: 0,
      onsetQ: 0
    });
  }
  if (rightXml) {
    kept.push({
      id: '',
      kind: 'other',
      partIndex: m.partIndex ?? 0,
      measureIndex: m.index ?? 0,
      tag: 'barline',
      rawXml: rightXml,
      tempoBpm: 0,
      onsetQ: 0
    });
  }
  m.entries = kept;
}

function sfSyncMeasureBarlines(m) {
  return _sfUpdateRepeatBarlineEntries(m);
}

function _sfStripRepeatCountPhrase(text) {
  return String(text == null ? '' : text)
    .replace(/\(\s*(?:(?:repeat|play|sing)\s+)?\d{1,2}\s*(?:x|×|times)\s*\)/gi, ' ')
    .replace(/(?:^|[^\w])(?:(?:repeat|play|sing)\s+)?\d{1,2}\s*(?:x|×|times)(?=$|[^\w])/gi, ' ')
    .replace(/^[\s,;:–—/-]+|[\s,;:–—/-]+$/g, '')
    .replace(/\s*,\s*,+/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sfSetMeasureRepeat(model, measureIndex, opts) {
  if (!model || !Array.isArray(model.parts) || !model.parts.length) {
    return { ok: false, measureIndex, fwd: false, back: 0 };
  }
  const mi = Math.round(Number(measureIndex));
  const m0 = model.parts[0] && model.parts[0].measures && model.parts[0].measures[mi];
  if (!m0) return { ok: false, measureIndex: mi, fwd: false, back: 0 };

  const o = opts || {};
  const hasFwd = o.fwd !== undefined;
  const hasBack = o.back !== undefined;
  const nextFwd = hasFwd ? !!o.fwd : !!(m0.repeats && m0.repeats.fwd);
  const rawBack = hasBack ? Math.round(Number(o.back) || 0) : ((m0.repeats && Number(m0.repeats.back)) || 0);
  const nextBack = rawBack <= 0 ? 0 : Math.max(2, Math.min(12, rawBack));

  for (let pi = 0; pi < model.parts.length; pi++) {
    const m = model.parts[pi] && model.parts[pi].measures && model.parts[pi].measures[mi];
    if (!m) continue;
    m.repeats = Object.assign({ fwd: false, back: 0, ending: null, endClose: false }, m.repeats);
    if (hasFwd) m.repeats.fwd = nextFwd;
    if (hasBack) m.repeats.back = nextBack;
    _sfUpdateRepeatBarlineEntries(m);
  }

  // Upsert or remove conflicting repeat-count directions on part 0 when updating back
  if (hasBack) {
    if (!Array.isArray(m0.entries)) m0.entries = [];
    const nextEntries = [];
    for (const e of m0.entries) {
      if (e && e.kind === 'other' && e.tag === 'direction') {
        const txt = sfGetDirectionText(e);
        const cue = sfParsePlaybackDirection(txt);
        if (cue && cue.repeatTimes) {
          if (cue.passes || cue.fromPass || cue.resetPasses) {
            const stripped = _sfStripRepeatCountPhrase(txt);
            if (stripped) {
              nextEntries.push(Object.assign({}, e, {
                rawXml: `<direction placement="above"><direction-type><words>${sfXmlEscape(stripped)}</words></direction-type></direction>`
              }));
            }
          }
          continue;
        }
      }
      nextEntries.push(e);
    }
    m0.entries = nextEntries;
    if (nextBack > 2) {
      const label = `Play ${nextBack}×`;
      const attrIdx = m0.entries.findIndex(e => e && e.isAttributesSlot);
      m0.entries.splice(attrIdx >= 0 ? attrIdx + 1 : 0, 0, {
        id: sfNextEntryId(0, mi, m0),
        kind: 'other',
        partIndex: 0,
        measureIndex: mi,
        tag: 'direction',
        rawXml: `<direction placement="above"><direction-type><words>${sfXmlEscape(label)}</words></direction-type></direction>`,
        tempoBpm: 0,
        onsetQ: 0
      });
    }
  }

  return { ok: true, measureIndex: mi, fwd: nextFwd, back: nextBack };
}

function sfGetPartPassRuleAt(model, partIndex, measureIndex) {
  const part = model && model.parts && model.parts[partIndex];
  const m = part && part.measures && part.measures[measureIndex];
  if (!m || !Array.isArray(m.entries)) return null;
  let found = null;
  for (const e of m.entries) {
    if (!e || e.kind !== 'other' || e.tag !== 'direction') continue;
    const txt = sfGetDirectionText(e);
    const cue = sfParsePlaybackDirection(txt);
    if (cue && (cue.passes || cue.fromPass || cue.resetPasses)) {
      found = { label: txt };
      if (cue.passes) found.passes = cue.passes.slice();
      else if (cue.fromPass) found.fromPass = cue.fromPass;
      else if (cue.resetPasses) found.resetPasses = true;
    }
  }
  return found;
}

function sfSetPartPassRule(model, partIndex, measureIndex, rule) {
  const part = model && model.parts && model.parts[partIndex];
  const m = part && part.measures && part.measures[measureIndex];
  if (!m) return { ok: false, changed: false, rule: null, label: '' };
  if (!Array.isArray(m.entries)) m.entries = [];

  let changed = false;
  const keptEntries = [];
  for (const e of m.entries) {
    if (!e || e.kind !== 'other' || e.tag !== 'direction') {
      keptEntries.push(e);
      continue;
    }
    const cue = sfParsePlaybackDirection(sfGetDirectionText(e));
    if (cue && (cue.passes || cue.fromPass || cue.resetPasses)) {
      changed = true;
      if (cue.repeatTimes) {
        const repLabel = `Play ${cue.repeatTimes}×`;
        keptEntries.push(Object.assign({}, e, {
          rawXml: `<direction placement="above"><direction-type><words>${sfXmlEscape(repLabel)}</words></direction-type></direction>`
        }));
      }
      continue;
    }
    keptEntries.push(e);
  }
  m.entries = keptEntries;

  const isEmpty = !rule || rule === 'every' || (typeof rule === 'object' && rule.resetPasses === false && !rule.passes && !rule.fromPass);
  if (isEmpty) return { ok: true, changed, rule: null, label: '' };

  let normRule = null;
  let autoLabel = '';
  if (rule.resetPasses) {
    normRule = { resetPasses: true };
    autoLabel = 'All voices';
  } else if (Array.isArray(rule.passes) && rule.passes.length) {
    const passes = Array.from(new Set(rule.passes.map(n => Math.round(Number(n))).filter(n => n >= 1 && n <= 12))).sort((a, b) => a - b);
    if (!passes.length) return { ok: true, changed, rule: null, label: '' };
    normRule = { passes };
    autoLabel = passes.length === 1 ? `${_sfOrdinal(passes[0])} time only` : `Play on ${passes.join(', ')}`;
  } else if (Number(rule.fromPass) >= 2) {
    const fp = Math.max(2, Math.min(12, Math.round(Number(rule.fromPass))));
    normRule = { fromPass: fp };
    autoLabel = `${_sfOrdinal(fp)} time+`;
  } else {
    return { ok: true, changed, rule: null, label: '' };
  }

  const label = (typeof rule.label === 'string' && rule.label.trim()) ? rule.label.trim() : autoLabel;
  const attrIdx = m.entries.findIndex(e => e && e.isAttributesSlot);
  m.entries.splice(attrIdx >= 0 ? attrIdx + 1 : 0, 0, {
    id: sfNextEntryId(partIndex, measureIndex, m),
    kind: 'other',
    partIndex,
    measureIndex,
    tag: 'direction',
    rawXml: `<direction placement="above"><direction-type><words>${sfXmlEscape(label)}</words></direction-type></direction>`,
    tempoBpm: 0,
    onsetQ: 0
  });
  changed = true;
  return { ok: true, changed, rule: normRule, label };
}

const SF_ROADMAP_MARKS = {
  segno:   { kind: 'segno',   label: 'Segno',        rawXml: '<direction placement="above"><direction-type><segno/></direction-type><sound segno="segno"/></direction>' },
  coda:    { kind: 'coda',    label: 'Coda',         rawXml: '<direction placement="above"><direction-type><coda/></direction-type><sound coda="coda"/></direction>' },
  dc_fine: { kind: 'dc_fine', label: 'D.C. al Fine', rawXml: '<direction placement="above"><direction-type><words>D.C. al Fine</words></direction-type><sound dacapo="yes"/></direction>' },
  dc_coda: { kind: 'dc_coda', label: 'D.C. al Coda', rawXml: '<direction placement="above"><direction-type><words>D.C. al Coda</words></direction-type><sound dacapo="yes"/></direction>' },
  ds_fine: { kind: 'ds_fine', label: 'D.S. al Fine', rawXml: '<direction placement="above"><direction-type><words>D.S. al Fine</words></direction-type><sound dalsegno="segno"/></direction>' },
  ds_coda: { kind: 'ds_coda', label: 'D.S. al Coda', rawXml: '<direction placement="above"><direction-type><words>D.S. al Coda</words></direction-type><sound dalsegno="segno"/></direction>' },
  to_coda: { kind: 'to_coda', label: 'To Coda',      rawXml: '<direction placement="above"><direction-type><words>To Coda</words></direction-type><sound tocoda="coda"/></direction>' },
  fine:    { kind: 'fine',    label: 'Fine',         rawXml: '<direction placement="above"><direction-type><words>Fine</words></direction-type><sound fine="yes"/></direction>' }
};

function _sfDetectRoadmapKindsInEntry(entry) {
  if (!entry || entry.kind !== 'other') return [];
  if (entry.tag !== 'direction' && entry.tag !== 'sound') return [];
  const raw = String(entry.rawXml || '');
  const found = [];
  const add = k => { if (k && !found.includes(k)) found.push(k); };

  if (entry.tag === 'direction') {
    if (/<segno\b/i.test(raw)) add('segno');
    if (/<coda\b/i.test(raw)) add('coda');
    const txt = sfGetDirectionText(entry);
    if (txt) {
      if (/\bd\.?\s*c\.?\s*(?:al|to)\s+fine\b/i.test(txt)) add('dc_fine');
      if (/\bd\.?\s*c\.?\s*(?:al|to)\s+coda\b/i.test(txt)) add('dc_coda');
      if (/\bd\.?\s*s\.?\s*(?:al|to)\s+fine\b/i.test(txt)) add('ds_fine');
      if (/\bd\.?\s*s\.?\s*(?:al|to)\s+coda\b/i.test(txt)) add('ds_coda');
      if (!found.includes('dc_coda') && !found.includes('ds_coda') && /\bto\s+coda\b/i.test(txt)) add('to_coda');
      if (!found.includes('dc_fine') && !found.includes('ds_fine') && /\bfine\b/i.test(txt)) add('fine');
      if (!found.includes('ds_fine') && !found.includes('ds_coda') && /\bsegno\b/i.test(txt)) add('segno');
      if (!found.includes('dc_coda') && !found.includes('ds_coda') && !found.includes('to_coda') && /\bcoda\b/i.test(txt)) add('coda');
    }
  }

  // Also inspect any <sound ...> attributes on the entry
  const sndMatches = raw.match(/<sound\b[^>]*>/gi) || [];
  for (const sTag of sndMatches) {
    if (/\bdacapo\s*=\s*["'](?:yes|true|1)["']/i.test(sTag) || /\bdacapo\s*=/i.test(sTag)) {
      if (!found.includes('dc_fine') && !found.includes('dc_coda')) add('dc_fine');
    }
    if (/\bdalsegno\s*=/i.test(sTag)) {
      if (!found.includes('ds_fine') && !found.includes('ds_coda')) add('ds_fine');
    }
    if (/\btocoda\s*=/i.test(sTag)) add('to_coda');
    if (/\bfine\s*=/i.test(sTag)) {
      if (!found.includes('fine') && !found.includes('dc_fine') && !found.includes('ds_fine')) add('fine');
    }
    if (/\bsegno\s*=/i.test(sTag)) {
      if (!found.includes('segno') && !found.includes('ds_fine') && !found.includes('ds_coda')) add('segno');
    }
    if (/\bcoda\s*=/i.test(sTag)) {
      if (!found.includes('coda') && !found.includes('to_coda') && !found.includes('dc_coda') && !found.includes('ds_coda')) add('coda');
    }
  }
  return found;
}

function sfGetMeasureRoadmap(model, measureIndex) {
  const empty = { fwd: false, back: 0, ending: '', marks: [] };
  if (!model || !Array.isArray(model.parts) || !model.parts.length) return empty;
  const mi = Math.trunc(Number(measureIndex));
  const m = model.parts[0] && model.parts[0].measures && model.parts[0].measures[mi];
  if (!m) return empty;

  const fwd = !!(m.repeats && m.repeats.fwd);
  const backRaw = (m.repeats && Number(m.repeats.back)) || 0;
  const back = backRaw >= 2 ? Math.round(backRaw) : 0;

  let ending = '';
  if (m.ending !== undefined && m.ending !== '') {
    ending = _sfNormalizeEndingStr(m.ending);
  } else if (m.repeats && m.repeats.ending) {
    ending = _sfNormalizeEndingStr(m.repeats.ending);
  }
  if (!ending && Array.isArray(m.entries)) {
    for (const e of m.entries) {
      if (e && e.kind === 'other' && e.tag === 'barline' && e.rawXml) {
        const match = String(e.rawXml).match(/<ending\b[^>]*\bnumber=["']([^"']*)["']/i);
        if (match) {
          ending = _sfNormalizeEndingStr(match[1]);
          if (ending) break;
        }
      }
    }
  }

  const marks = [];
  const seen = new Set();
  for (const e of (m.entries || [])) {
    const kinds = _sfDetectRoadmapKindsInEntry(e);
    for (const k of kinds) {
      if (seen.has(k) || !SF_ROADMAP_MARKS[k]) continue;
      seen.add(k);
      const item = { kind: k, label: SF_ROADMAP_MARKS[k].label };
      if (e.id) item.dirId = e.id;
      marks.push(item);
    }
  }

  return { fwd, back, ending, marks };
}

function sfSetMeasureEnding(model, measureIndex, endingStr) {
  if (!model || !Array.isArray(model.parts) || !model.parts.length) return false;
  const mi = Math.trunc(Number(measureIndex));
  if (mi < 0) return false;
  const nextEnding = _sfNormalizeEndingStr(endingStr);
  const nextNums = nextEnding ? nextEnding.split(/[,\s]+/).map(Number).filter(n => n > 0) : null;
  let changed = false;

  for (let pi = 0; pi < model.parts.length; pi++) {
    const m = model.parts[pi] && model.parts[pi].measures && model.parts[pi].measures[mi];
    if (!m) continue;
    const prevEnding = m.ending !== undefined
      ? _sfNormalizeEndingStr(m.ending)
      : _sfNormalizeEndingStr(m.repeats && m.repeats.ending);
    const hasEndingBarline = Array.isArray(m.entries) && m.entries.some(e =>
      e && e.kind === 'other' && e.tag === 'barline' && /<ending\b/i.test(String(e.rawXml || ''))
    );
    if (prevEnding !== nextEnding || (nextEnding === '' && hasEndingBarline)) {
      changed = true;
    }
    m.repeats = Object.assign({ fwd: false, back: 0, ending: null, endClose: false }, m.repeats);
    m.ending = nextEnding;
    m._endingExplicit = true;
    m.repeats.ending = nextNums ? nextNums.slice() : null;
    m.repeats.endClose = !!nextNums;
    sfSyncMeasureBarlines(m);
  }
  return changed;
}

function sfSetMeasureRoadmapMark(model, measureIndex, kind, enabled = true) {
  if (!model || !Array.isArray(model.parts) || !model.parts.length) return false;
  const spec = SF_ROADMAP_MARKS[kind];
  if (!spec) return false;
  const mi = Math.trunc(Number(measureIndex));
  if (mi < 0) return false;

  if (enabled) {
    const m0 = model.parts[0] && model.parts[0].measures && model.parts[0].measures[mi];
    if (!m0) return false;
    if (!Array.isArray(m0.entries)) m0.entries = [];
    for (const e of m0.entries) {
      if (_sfDetectRoadmapKindsInEntry(e).includes(kind)) return false;
    }
    const entry = {
      id: sfNextEntryId(0, mi, m0),
      kind: 'other',
      partIndex: 0,
      measureIndex: mi,
      tag: 'direction',
      rawXml: spec.rawXml,
      tempoBpm: 0,
      onsetQ: 0
    };
    if (kind === 'segno' || kind === 'coda') {
      let insertAt = 0;
      for (let i = 0; i < m0.entries.length; i++) {
        const e = m0.entries[i];
        if (e && e.isAttributesSlot) { insertAt = i + 1; continue; }
        if (e && e.kind === 'other' && e.tag === 'barline' && _sfClassifyBarline(e.rawXml).isLeft) {
          insertAt = i + 1; continue;
        }
        break;
      }
      m0.entries.splice(insertAt, 0, entry);
    } else {
      let insertAt = m0.entries.length;
      while (insertAt > 0) {
        const e = m0.entries[insertAt - 1];
        if (e && e.kind === 'other' && e.tag === 'barline' && _sfClassifyBarline(e.rawXml).isRight) {
          insertAt--;
        } else {
          break;
        }
      }
      m0.entries.splice(insertAt, 0, entry);
    }
    return true;
  }

  let changed = false;
  for (let pi = 0; pi < model.parts.length; pi++) {
    const m = model.parts[pi] && model.parts[pi].measures && model.parts[pi].measures[mi];
    if (!m || !Array.isArray(m.entries)) continue;
    const beforeLen = m.entries.length;
    m.entries = m.entries.filter(e => !_sfDetectRoadmapKindsInEntry(e).includes(kind));
    if (m.entries.length !== beforeLen) changed = true;
  }
  return changed;
}

function sfClearMeasureRoadmap(model, measureIndex, scope = 'bar') {
  if (!model || !Array.isArray(model.parts) || !model.parts.length) return false;
  const clearBar = (mi, doRepeats, doRoadmap) => {
    const m0 = model.parts[0] && model.parts[0].measures && model.parts[0].measures[mi];
    if (!m0) return false;
    let any = false;
    if (doRepeats) {
      const hasRep = !!(m0.repeats && (m0.repeats.fwd || Number(m0.repeats.back) >= 2));
      if (hasRep) {
        sfSetMeasureRepeat(model, mi, { fwd: false, back: 0 });
        any = true;
      }
    }
    if (doRoadmap) {
      if (sfSetMeasureEnding(model, mi, '')) any = true;
      for (const kind of Object.keys(SF_ROADMAP_MARKS)) {
        if (sfSetMeasureRoadmapMark(model, mi, kind, false)) any = true;
      }
    }
    return any;
  };

  if (scope === 'all') {
    let maxLen = 0;
    for (const p of model.parts) {
      if (p.measures && p.measures.length > maxLen) maxLen = p.measures.length;
    }
    let changed = false;
    for (let i = 0; i < maxLen; i++) {
      if (clearBar(i, true, true)) changed = true;
    }
    return changed;
  }
  const mi = Math.trunc(Number(measureIndex));
  if (mi < 0) return false;
  if (scope === 'repeats') return clearBar(mi, true, false);
  if (scope === 'roadmap') return clearBar(mi, false, true);
  return clearBar(mi, true, true);
}

if (typeof window !== 'undefined') {
  window.sfExtractMeasureBoxes = sfExtractMeasureBoxes;
  window.sfSyncMeasureBarlines = sfSyncMeasureBarlines;
  window.sfSetMeasureRepeat = sfSetMeasureRepeat;
  window.sfSetPartPassRule = sfSetPartPassRule;
  window.sfGetPartPassRuleAt = sfGetPartPassRuleAt;
  window.sfGetMeasureRoadmap = sfGetMeasureRoadmap;
  window.sfSetMeasureEnding = sfSetMeasureEnding;
  window.sfSetMeasureRoadmapMark = sfSetMeasureRoadmapMark;
  window.sfClearMeasureRoadmap = sfClearMeasureRoadmap;
}
