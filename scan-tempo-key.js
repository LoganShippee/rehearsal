'use strict';

// Tempo, key-signature, chord deduplication, measure-rest normalization, and clef-change
// helpers extracted from web/scan-model.js. Loaded before web/scan-model.js via SCAN_FIX_FILES.

// ---------- Tempo Editor Helpers (#152)
function sfIsTempoEntry(e) {
  if (!e || e.kind !== 'other') return false;
  if (e.tempoBpm > 0) return true;
  if ((e.tag === 'direction' || e.tag === 'sound') && e.rawXml) {
    return /<metronome\b/.test(e.rawXml) || /<sound\b[^>]*\btempo\s*=/.test(e.rawXml);
  }
  return false;
}

function sfExtractTempoFromMeasure(measure) {
  if (!measure || !Array.isArray(measure.entries)) return null;
  for (const e of measure.entries) {
    if (!sfIsTempoEntry(e) || !e.rawXml) continue;
    let el;
    try { el = sfParseXml(e.rawXml); } catch { continue; }
    const metEl = sfXmlFindFirst(el, 'metronome');
    const sndEl = el.tag === 'sound' ? el : sfXmlFindFirst(el, 'sound');
    const wordsEl = e.tag === 'direction' ? sfXmlFindFirst(el, 'words') : null;

    let beatUnit = 'quarter';
    let beatUnitDot = false;
    let bpm = 0;

    if (metEl) {
      const bu = sfXmlChildText(metEl, 'beat-unit').toLowerCase();
      if (bu === 'half' || bu === 'eighth' || bu === 'quarter') beatUnit = bu;
      beatUnitDot = !!sfXmlChild(metEl, 'beat-unit-dot');
      const pm = Number(sfXmlChildText(metEl, 'per-minute'));
      if (isFinite(pm) && pm > 0) bpm = Math.round(pm);
    }
    if (bpm <= 0 && sndEl) {
      const st = Number(sndEl.attrs.tempo);
      if (isFinite(st) && st > 0) bpm = Math.round(st);
    }
    if (bpm > 0) {
      return {
        bpm,
        beatUnit,
        beatUnitDot,
        label: wordsEl ? sfXmlText(wordsEl).trim() : ''
      };
    }
  }
  return null;
}

function sfGetMeasureTempo(model, measureIndex) {
  const part0 = model && model.parts && model.parts[0];
  const measures = (part0 && part0.measures) || [];
  const mi = Math.max(0, Math.min(measures.length - 1, Math.trunc(Number(measureIndex) || 0)));
  if (!measures.length) {
    return { bpm: 100, beatUnit: 'quarter', beatUnitDot: false, label: '', explicit: false };
  }

  const atCur = sfExtractTempoFromMeasure(measures[mi]);
  if (atCur) {
    return Object.assign({}, atCur, { explicit: true });
  }
  for (let i = mi - 1; i >= 0; i--) {
    const prev = sfExtractTempoFromMeasure(measures[i]);
    if (prev) {
      return Object.assign({}, prev, { explicit: false });
    }
  }
  return { bpm: 100, beatUnit: 'quarter', beatUnitDot: false, label: '', explicit: false };
}

function sfRemoveMeasureTempo(model, measureIndex) {
  const parts = (model && model.parts) || [];
  const mi = Math.trunc(Number(measureIndex) || 0);
  if (!parts.length || mi < 0) return false;
  let removed = false;
  for (const p of parts) {
    const m = p.measures && p.measures[mi];
    if (!m || !Array.isArray(m.entries)) continue;
    const before = m.entries.length;
    m.entries = m.entries.filter(e => !sfIsTempoEntry(e));
    if (m.entries.length !== before) {
      removed = true;
      sfRecalcMeasureOnsets(m);
    }
  }
  return removed;
}

function sfSetMeasureTempo(model, measureIndex, bpm, opts) {
  const parts = (model && model.parts) || [];
  const mi = Math.trunc(Number(measureIndex) || 0);
  if (!parts.length || !parts[0].measures || mi < 0 || mi >= parts[0].measures.length) return false;

  const o = opts || {};
  const clampedBpm = Math.max(20, Math.min(300, Math.round(Number(bpm) || 100)));
  const beatUnit = (o.beatUnit === 'half' || o.beatUnit === 'eighth') ? o.beatUnit : 'quarter';
  const beatUnitDot = !!o.beatUnitDot;
  const label = String(o.label == null ? '' : o.label).trim();

  const baseMult = beatUnit === 'half' ? 2 : (beatUnit === 'eighth' ? 0.5 : 1);
  const mult = baseMult * (beatUnitDot ? 1.5 : 1);
  const quarterBpm = Math.round(clampedBpm * mult * 100) / 100;

  sfRemoveMeasureTempo(model, mi);

  const labelXml = label
    ? `<direction-type><words font-weight="bold">${sfXmlEscape(label)}</words></direction-type>`
    : '';
  const dotXml = beatUnitDot ? '<beat-unit-dot/>' : '';
  const rawXml = `<direction placement="above">${labelXml}<direction-type><metronome><beat-unit>${beatUnit}</beat-unit>${dotXml}<per-minute>${clampedBpm}</per-minute></metronome></direction-type><sound tempo="${quarterBpm}"/></direction>`;

  const m0 = parts[0].measures[mi];
  const insertIdx = m0.entries.findIndex(e => !e.isAttributesSlot);
  const dirEntry = {
    id: sfNextEntryId(0, mi, m0),
    kind: 'other',
    partIndex: 0,
    measureIndex: mi,
    tag: 'direction',
    rawXml,
    markingKind: 'tempo',
    markingValue: label || String(clampedBpm),
    tempoBpm: quarterBpm,
    onsetQ: 0
  };
  m0.entries.splice(insertIdx >= 0 ? insertIdx : m0.entries.length, 0, dirEntry);
  sfRecalcMeasureOnsets(m0);
  return true;
}

// ---------- Key Signature Editor Helpers (#154)
function sfGetEffectiveKeySig(model, measureIndex) {
  const parts = (model && model.parts) || [];
  const mi = Math.max(0, Math.trunc(Number(measureIndex) || 0));
  const order = parts.length ? [parts[0], ...parts.slice(1)] : [];

  for (const p of order) {
    const m = p.measures && p.measures[mi];
    if (m && m.hasKeyAttr && m.key) {
      return { fifths: m.key.fifths || 0, mode: m.key.mode || 'major', explicit: true };
    }
  }
  for (let i = mi - 1; i >= 0; i--) {
    for (const p of order) {
      const m = p.measures && p.measures[i];
      if (m && m.hasKeyAttr && m.key) {
        return { fifths: m.key.fifths || 0, mode: m.key.mode || 'major', explicit: false };
      }
    }
  }
  const firstM = parts[0] && parts[0].measures && parts[0].measures[mi];
  if (firstM && firstM.key) {
    return { fifths: firstM.key.fifths || 0, mode: firstM.key.mode || 'major', explicit: false };
  }
  return { fifths: 0, mode: 'major', explicit: false };
}

function sfSetMeasureKeySig(model, measureIndex, fifths, opts) {
  const parts = (model && model.parts) || [];
  const mi = Math.trunc(Number(measureIndex) || 0);
  if (!parts.length || mi < 0) return false;
  let maxMeasures = 0;
  for (const p of parts) {
    if (p.measures && p.measures.length > maxMeasures) maxMeasures = p.measures.length;
  }
  if (mi >= maxMeasures) return false;

  const o = opts || {};
  const clampedFifths = Math.max(-7, Math.min(7, Math.round(Number(fifths) || 0)));
  const mode = o.mode || 'major';
  const modeGiven = !!o.mode;
  const oldFifths = sfGetEffectiveKeySig(model, mi).fifths;
  const updatePitches = o.updateUnmarkedPitches !== false && oldFifths !== clampedFifths;

  for (const p of parts) {
    const measures = p.measures || [];
    if (!measures[mi]) continue;
    const trSemis = sfTransposeSemis(p.transpose);
    for (let i = mi; i < measures.length; i++) {
      const m = measures[i];
      if (i > mi && m.hasKeyAttr) break;
      m.key = { fifths: clampedFifths, mode, modeGiven };
      if (i === mi) m.hasKeyAttr = true;

      if (updatePitches) {
        const mTrSemis = m.activeTranspose ? sfTransposeSemis(m.activeTranspose) : trSemis;
        for (const e of m.entries || []) {
          if (e.kind !== 'note' || e.isRest || e.spoken || !e.step || !isFinite(e.octave)) continue;
          if (!e.accidental && (e.alter || 0) === sfKeyAlterForStep(oldFifths, e.step)) {
            e.alter = sfKeyAlterForStep(clampedFifths, e.step);
            e.midi = sfPitchToMidi(e.step, e.octave, e.alter);
            e.soundingMidi = e.midi !== null ? e.midi + mTrSemis : null;
          }
        }
      }
    }
  }
  return true;
}

function sfRemoveMeasureKeySig(model, measureIndex) {
  const parts = (model && model.parts) || [];
  const mi = Math.trunc(Number(measureIndex) || 0);
  if (!parts.length || mi <= 0) return false;

  let anyExplicit = false;
  for (const p of parts) {
    const m = p.measures && p.measures[mi];
    if (m && m.hasKeyAttr) {
      anyExplicit = true;
      m.hasKeyAttr = false;
    }
  }
  if (!anyExplicit) return false;

  const prev = sfGetEffectiveKeySig(model, mi - 1);
  for (const p of parts) {
    const measures = p.measures || [];
    for (let i = mi; i < measures.length; i++) {
      const m = measures[i];
      if (i > mi && m.hasKeyAttr) break;
      m.key = { fifths: prev.fifths, mode: prev.mode, modeGiven: false };
    }
  }
  return true;
}

// ---------- Dedupe Doubled Identical Chord Heads
function sfDedupeChordNotes(model) {
  if (!model || !Array.isArray(model.parts)) return 0;
  let removed = 0;
  for (let pi = 0; pi < model.parts.length; pi++) {
    const part = model.parts[pi];
    for (let mi = 0; mi < (part.measures || []).length; mi++) {
      const m = part.measures[mi];
      if (!m || !Array.isArray(m.entries) || !m.entries.length) continue;
      const seen = new Set();
      const kept = [];
      let changed = false;
      for (const e of m.entries) {
        if (e.kind === 'note' && !e.isRest && !e.isGrace && e.step && isFinite(e.octave)) {
          const onsetKey = isFinite(e.onsetQ) ? Math.round(e.onsetQ * 1000) : 0;
          const key = `${e.staff || 1}:${e.voice || '1'}:${onsetKey}:${e.step}:${e.octave}:${e.alter || 0}`;
          if (e.isChord && seen.has(key)) {
            removed++;
            changed = true;
            continue;
          }
          seen.add(key);
        }
        kept.push(e);
      }
      if (changed) {
        m.entries = kept;
      }
    }
  }
  model.dedupedChords = removed;
  return removed;
}

function sfNormalizeMeasureRestsInMeasure(m, opts) {
  if (!m || !Array.isArray(m.entries)) return 0;
  const expectedQ = ((m.time && m.time.beats) || 4) * 4 / ((m.time && m.time.beatType) || 4);
  const prevExpectedQ = opts && opts.prevExpectedQ > 0 ? opts.prevExpectedQ : 0;

  const byStaff = {};
  for (const e of m.entries) {
    if (e.isGrace) continue;
    if (e.kind !== 'note' && e.kind !== 'rest') continue;
    const st = e.staff || 1;
    (byStaff[st] || (byStaff[st] = [])).push(e);
  }

  let changed = 0;
  for (const st of Object.keys(byStaff)) {
    const list = byStaff[st];
    if (list.length !== 1) continue;
    const e = list[0];
    if (e.kind !== 'rest' && !e.isRest) continue;

    const durQ = e.durationQ || 0;
    const staleMeasureRest = !!(e.measureRest && Math.abs(durQ - expectedQ) > 0.01);
    const overfullLoneRest = !e.measureRest && durQ > expectedQ + 0.01;
    const meterChangedRest = prevExpectedQ > 0 &&
      Math.abs(durQ - prevExpectedQ) <= 0.01 &&
      Math.abs(expectedQ - prevExpectedQ) > 0.01;
    // A whole rest hangs under a line and a half rest sits on it, so scans often
    // read a whole-bar rest as a half (or dotted half). Only the caller knows
    // another staff fills the bar; a lone quarter rest more likely lost notes.
    const shortWholeRestGlyph = !!(opts && opts.fillShortWholeRests) && !e.measureRest &&
      durQ < expectedQ - 0.01 && (e.type === 'half' || e.type === 'whole');

    if (!staleMeasureRest && !overfullLoneRest && !meterChangedRest && !shortWholeRestGlyph) continue;

    const curDiv = m.divisions || 1;
    let scale = 0;
    for (const f of [1, 2, 3, 4]) {
      const scaled = expectedQ * curDiv * f;
      if (Math.abs(scaled - Math.round(scaled)) < 1e-9) {
        scale = f;
        break;
      }
    }
    if (!scale) continue;
    if (scale > 1) {
      m.divisions = curDiv * scale;
      for (const entry of m.entries) {
        if (typeof entry.durationDivs === 'number' && isFinite(entry.durationDivs)) {
          entry.durationDivs = Math.round(entry.durationDivs * scale);
        }
        if (entry.kind === 'backup' && typeof entry.targetDivs === 'number' && isFinite(entry.targetDivs)) {
          entry.targetDivs = Math.round(entry.targetDivs * scale);
        }
      }
    }

    e.measureRest = true;
    e.type = 'whole';
    e.dots = 0;
    e.timeModification = null;
    sfSetEntryTupletNotation(e, null);
    e.durationDivs = Math.round(expectedQ * (m.divisions || 1));
    e.durationQ = e.durationDivs / (m.divisions || 1);
    changed++;
  }

  if (changed > 0) {
    sfRecalcMeasureOnsets(m);
    sfSyncMeasureBackups(m);
  }
  return changed;
}

// True when some staff of this bar, in any part, plays exactly the full bar:
// proof the bar really is that long (not a pickup) before a short lone rest is
// stretched to fill it.
function sfBarHasFullStaff(parts, mi, expectedQ) {
  for (const part of parts) {
    const m = part.measures && part.measures[mi];
    if (!m || !Array.isArray(m.entries)) continue;
    const totals = {};
    for (const e of m.entries) {
      if (e.isGrace || e.isChord) continue;
      if (e.kind !== 'note' && e.kind !== 'rest' && e.kind !== 'forward') continue;
      const key = `${e.staff || 1}:${e.voice || '1'}`;
      totals[key] = (totals[key] || 0) + (e.durationQ || 0);
    }
    if (Object.values(totals).some(q => Math.abs(q - expectedQ) <= 0.01)) return true;
  }
  return false;
}

// Scans sometimes add a second layer that holds nothing but one short rest next
// to a layer of notes that already fills the bar. It plays nothing and shows up
// as a stray rest above or below the staff, so drop it (and its backup).
function sfAutoDropStrayLayerRests(model) {
  if (!model || !Array.isArray(model.parts)) return 0;
  model.autoRepairs = model.autoRepairs || [];
  let total = 0;
  model.parts.forEach((part, pi) => (part.measures || []).forEach((m, mi) => {
    if (!m || !Array.isArray(m.entries) || m.implicit || String(m.number) === '0') return;
    const expectedQ = ((m.time && m.time.beats) || 4) * 4 / ((m.time && m.time.beatType) || 4);
    const layers = {};
    for (const e of m.entries) {
      if (e.isGrace) continue;
      if (e.kind !== 'note' && e.kind !== 'rest' && e.kind !== 'forward') continue;
      const key = `${e.staff || 1}:${e.voice || '1'}`;
      (layers[key] || (layers[key] = { staff: e.staff || 1, entries: [] })).entries.push(e);
    }
    const playedQ = l => l.entries.reduce((q, e) => q + (e.isChord ? 0 : (e.durationQ || 0)), 0);
    const drop = [];
    for (const l of Object.values(layers)) {
      const only = l.entries.length === 1 ? l.entries[0] : null;
      if (!only || only.kind !== 'rest' || only.measureRest || (only.durationQ || 0) >= expectedQ - 0.01) continue;
      const fullNotes = Object.values(layers).some(o => o !== l && o.staff === l.staff &&
        o.entries.some(e => e.kind === 'note') && Math.abs(playedQ(o) - expectedQ) <= 0.01);
      if (fullNotes) drop.push(only);
    }
    if (!drop.length) return;
    m.entries = m.entries.filter(e => !drop.includes(e));
    // A backup with no notes after it (before the next backup) now rewinds for nothing.
    m.entries = m.entries.filter((e, i) => {
      if (e.kind !== 'backup') return true;
      for (let j = i + 1; j < m.entries.length && m.entries[j].kind !== 'backup'; j++) {
        const k = m.entries[j].kind;
        if (k === 'note' || k === 'rest' || k === 'forward') return true;
      }
      return false;
    });
    sfRecalcMeasureOnsets(m);
    total += drop.length;
    model.autoRepairs.push({
      kind: 'stray_layer_rest',
      measureNumber: m.number || String(mi + 1),
      partName: part.name || ('Part ' + (pi + 1)),
      detail: 'Removed a stray rest from an empty second layer'
    });
  }));
  return total;
}

function sfAutoFixOverfullMeasureRests(model) {
  if (!model || !Array.isArray(model.parts)) return 0;
  model.autoRepairs = model.autoRepairs || [];
  let totalFixed = 0;

  for (let pi = 0; pi < model.parts.length; pi++) {
    const part = model.parts[pi];
    const measures = part.measures || [];
    for (let mi = 0; mi < measures.length; mi++) {
      const m = measures[mi];
      if (!m || m.implicit || String(m.number) === '0') continue;
      const expectedQ = ((m.time && m.time.beats) || 4) * 4 / ((m.time && m.time.beatType) || 4);
      const fixed = sfNormalizeMeasureRestsInMeasure(m, {
        fillShortWholeRests: sfBarHasFullStaff(model.parts, mi, expectedQ)
      });
      if (fixed > 0) {
        totalFixed += fixed;
        model.autoRepairs.push({
          kind: 'measure_rest',
          measureNumber: m.number || String(mi + 1),
          partName: part.name || ('Part ' + (pi + 1)),
          detail: 'Normalized whole-bar rest to match the time signature'
        });
      }
    }
  }

  model.autoFixedMeasureRests = totalFixed;
  return totalFixed;
}

// ---------- Measure Clef Change Inspection & Removal
function _sfClefLabel(sign, line, octaveChange) {
  const s = String(sign || '').trim();
  const sl = s.toLowerCase();
  const l = Number(line);
  const oct = Number(octaveChange) || 0;
  if (sl === 'f') return 'Bass clef';
  if (sl === 'g') return oct === -1 ? 'Tenor 8vb clef' : 'Treble clef';
  if (sl === 'c') return l === 4 ? 'Tenor clef' : 'Alto clef';
  if (sl === 'percussion') return 'Percussion clef';
  return `${s || 'Unknown'} clef`;
}

function _sfParseClefBlock(blockXml) {
  const numMatch = blockXml.match(/<clef\b[^>]*\bnumber=["'](\d+)["']/i);
  const number = numMatch ? (parseInt(numMatch[1], 10) || 1) : 1;
  const signMatch = blockXml.match(/<sign[^>]*>([^<]*)<\/sign>/i);
  const sign = signMatch ? signMatch[1].trim() : 'G';
  const lineMatch = blockXml.match(/<line[^>]*>([^<]*)<\/line>/i);
  const lineRaw = lineMatch ? parseInt(lineMatch[1].trim(), 10) : NaN;
  const line = isFinite(lineRaw) ? lineRaw : (sign === 'F' ? 4 : sign === 'C' ? 3 : 2);
  const octMatch = blockXml.match(/<clef-octave-change[^>]*>([^<]*)<\/clef-octave-change>/i);
  const octaveChange = octMatch ? (parseInt(octMatch[1].trim(), 10) || 0) : 0;
  return { number, sign, line, octaveChange };
}

function _sfClefsEqual(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return String(a.sign || '') === String(b.sign || '') &&
    Number(a.line) === Number(b.line) &&
    (Number(a.octaveChange) || 0) === (Number(b.octaveChange) || 0);
}

function _sfGetStaffClef(clefs, staff) {
  if (!Array.isArray(clefs) || !clefs.length) return null;
  const target = Number(staff) || 1;
  const hit = clefs.find(c => (Number(c.number) || 1) === target);
  if (hit) return hit;
  return target === 1 ? clefs[0] : null;
}

function _sfSetStaffClef(measure, staff, clefObj) {
  if (!measure || !clefObj) return;
  const target = Number(staff) || 1;
  const next = {
    number: target,
    sign: clefObj.sign,
    line: clefObj.line,
    octaveChange: Number(clefObj.octaveChange) || 0
  };
  if (!Array.isArray(measure.clefs)) {
    measure.clefs = [next];
    return;
  }
  const idx = measure.clefs.findIndex(c => (Number(c.number) || 1) === target);
  if (idx >= 0) measure.clefs[idx] = next;
  else measure.clefs.push(next);
}

function sfGetMeasureClefChanges(model, measureIndex) {
  const parts = (model && model.parts) || [];
  const mi = Math.trunc(Number(measureIndex) || 0);
  if (!parts.length || mi < 0) return [];
  const out = [];
  for (let pi = 0; pi < parts.length; pi++) {
    const m = parts[pi] && parts[pi].measures && parts[pi].measures[mi];
    if (!m) continue;
    if (mi > 0) {
      for (const c of sfNewClefs(m, parts[pi].measures[mi - 1])) {
        out.push({
          partIndex: pi,
          measureIndex: mi,
          staff: c.number || 1,
          kind: 'attr',
          sign: c.sign,
          line: c.line,
          octaveChange: Number(c.octaveChange) || 0,
          label: _sfClefLabel(c.sign, c.line, c.octaveChange)
        });
      }
    }
    const entries = m.entries || [];
    for (const e of entries) {
      if (e && e.kind === 'other' && typeof e.rawXml === 'string' && /<clef\b/i.test(e.rawXml)) {
        const matches = e.rawXml.match(/<clef\b[^>]*>[\s\S]*?<\/clef>/gi) || [];
        for (const blk of matches) {
          const c = _sfParseClefBlock(blk);
          out.push({
            partIndex: pi,
            measureIndex: mi,
            staff: c.number || 1,
            kind: 'mid',
            entryId: e.id,
            sign: c.sign,
            line: c.line,
            octaveChange: c.octaveChange,
            label: _sfClefLabel(c.sign, c.line, c.octaveChange)
          });
        }
      }
    }
  }
  return out;
}

// Gives a bar, and the bars after it that were only carrying the same clef along, a new clef.
// Stops at the next clef change on that staff.
function sfSpreadClef(part, fromIndex, staff, oldClef, newClef) {
  if (!newClef || _sfClefsEqual(oldClef, newClef)) return;
  for (let i = fromIndex; i < part.measures.length; i++) {
    const m = part.measures[i];
    if (!_sfClefsEqual(_sfGetStaffClef(m.clefs, staff), oldClef)) return;
    _sfSetStaffClef(m, staff, newClef);
    if (sfMidClefEntries(m.entries, staff).length) return;
  }
}

function sfRemoveMeasureClef(model, opts) {
  if (!model || !Array.isArray(model.parts) || !opts) return false;
  const pi = Math.trunc(Number(opts.partIndex) || 0);
  const mi = Math.trunc(Number(opts.measureIndex) || 0);
  const staff = Number(opts.staff) || 1;
  const kind = opts.kind;
  const entryId = opts.entryId;

  const part = model.parts[pi];
  if (!part || !Array.isArray(part.measures)) return false;
  const m = part.measures[mi];
  if (!m) return false;

  if (kind === 'mid') {
    const entries = m.entries || [];
    let eIdx = -1;
    if (entryId) {
      eIdx = entries.findIndex(e => e && e.id === entryId);
    }
    if (eIdx < 0) {
      eIdx = entries.findIndex(e => {
        if (!e || e.kind !== 'other' || typeof e.rawXml !== 'string' || !/<clef\b/i.test(e.rawXml)) return false;
        const blocks = e.rawXml.match(/<clef\b[^>]*>[\s\S]*?<\/clef>/gi) || [];
        if (blocks.length === 1 && (part.staves || 1) <= 1) return true;
        return blocks.some(blk => _sfParseClefBlock(blk).number === staff);
      });
    }
    if (eIdx < 0) return false;

    const entry = entries[eIdx];
    const origXml = String(entry.rawXml || '');
    const allBlocks = origXml.match(/<clef\b[^>]*>[\s\S]*?<\/clef>/gi) || [];
    if (!allBlocks.length) return false;

    const singleStaff = (part.staves || 1) <= 1 && allBlocks.length === 1;
    const endClef = sfClefsAtBarEnd(m)[staff];
    const nextXml = origXml.replace(/<clef\b[^>]*>[\s\S]*?<\/clef>/gi,
      blk => (singleStaff || _sfParseClefBlock(blk).number === staff ? '' : blk));
    if (nextXml === origXml) return false;

    entry.rawXml = nextXml;
    const attrMatch = nextXml.match(/^\s*<attributes\b[^>]*>([\s\S]*?)<\/attributes>\s*$/i);
    if ((attrMatch && !/<\s*[A-Za-z_]/.test(attrMatch[1])) || !nextXml.trim()) {
      entries.splice(eIdx, 1);
    }

    sfSpreadClef(part, mi + 1, staff, endClef, sfClefsAtBarEnd(m)[staff]);
    return true;
  }

  if (kind === 'attr' && mi > 0) {
    const prevMeasure = part.measures[mi - 1];
    if (!prevMeasure || !sfNewClefs(m, prevMeasure).some(c => (c.number || 1) === staff)) return false;
    const before = sfClefsAtBarEnd(prevMeasure)[staff];
    if (!before) return false;
    sfSpreadClef(part, mi, staff, _sfGetStaffClef(m.clefs, staff), before);
    m.hasClefAttr = sfNewClefs(m, prevMeasure).length > 0;
    return true;
  }

  return false;
}

if (typeof window !== 'undefined') {
  window.sfDedupeChordNotes = sfDedupeChordNotes;
  window.sfAutoFixOverfullMeasureRests = sfAutoFixOverfullMeasureRests;
  window.sfAutoDropStrayLayerRests = sfAutoDropStrayLayerRests;
  window.sfGetMeasureClefChanges = sfGetMeasureClefChanges;
  window.sfRemoveMeasureClef = sfRemoveMeasureClef;
}
