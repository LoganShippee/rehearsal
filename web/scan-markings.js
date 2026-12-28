'use strict';

// Musical markings normalization, spoken/clear-measure edits, and pickup bar helpers
// extracted from web/scan-model.js. Loaded before web/scan-model.js via SCAN_FIX_FILES.

// ---------- Musical Markings Normalization & Spoken / Clear Measure
const SF_XML_DYNAMICS = new Set([
  'ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'fp', 'sf', 'sfz', 'sffz', 'rf', 'rfz', 'fz'
]);

const SF_UNAMBIGUOUS_LYRIC_DYNAMICS = new Set([
  'ppp', 'pp', 'mp', 'mf', 'ff', 'fff', 'fp', 'sfz', 'rfz', 'cresc.', 'decresc.', 'dim.'
]);

const SF_DYNAMIC_OCR_ALIASES = {
  'p p p': 'ppp', 'p p': 'pp', 'm p': 'mp', 'm f': 'mf', 'f f': 'ff', 'f f f': 'fff',
  'f p': 'fp', 's f': 'sf', 's f z': 'sfz', 's f f z': 'sffz', 'r f': 'rf', 'r f z': 'rfz', 'f z': 'fz'
};

const SF_DYNAMIC_WORDS_RE = /^(?:cresc\.?|crescendo|decresc\.?|decrescendo|dim\.?|diminuendo|sub\.?\s*[pf]+|subito\s+[pf]+)$/i;
const SF_TEMPO_ITALIC_RE = /^(?:rit\.?|ritard\.?|ritardando|rall\.?|rallentando|accel\.?|accelerando|rubato)$/i;
const SF_TEMPO_BOLD_RE = /^(?:allegro|andante|adagio|moderato|largo|presto|vivace|maestoso|lento|grave|a\s+tempo|meno\s+mosso|pi[uù]\s+mosso)\b/i;
const SF_VOCAL_WORDS_RE = /^(?:spoken|speak|shout|shouted|whisper|whispered|clap|snap|stomp|chant|sprechstimme|sung|sing)$/i;
const SF_EXPRESSION_WORDS_RE = /^(?:dolce|espressivo|espr\.?|legato|staccato|marcato|cantabile|molto|poco|subito|solo|soli|tutti|div\.?|unis\.?|con\s+fuoco|animato|sostenuto|tenuto|sim\.?|simile)$/i;
const SF_NAVIGATION_WORDS_RE = /^(?:D\.?C\.?(?:\s+al\s+(?:Fine|Coda))?|D\.?S\.?(?:\s+al\s+(?:Fine|Coda))?|Fine|To\s+Coda|Coda|Dal\s+Segno|Da\s+Capo)$/i;

function sfClassifyDirectionText(rawText) {
  const trimmed = String(rawText == null ? '' : rawText).trim();
  if (!trimmed) return { kind: 'text', text: '', isXmlDynamic: false };

  const collapsed = trimmed.toLowerCase().replace(/\s+/g, ' ');
  const alias = SF_DYNAMIC_OCR_ALIASES[collapsed] || collapsed;
  if (SF_XML_DYNAMICS.has(alias)) {
    return { kind: 'dynamic', isXmlDynamic: true, tag: alias, text: alias };
  }
  if (SF_DYNAMIC_WORDS_RE.test(trimmed)) {
    return { kind: 'dynamic', isXmlDynamic: false, italic: true, text: trimmed };
  }
  if (SF_VOCAL_WORDS_RE.test(trimmed)) {
    return { kind: 'vocal', isXmlDynamic: false, italic: true, text: trimmed };
  }
  if (SF_TEMPO_ITALIC_RE.test(trimmed)) {
    return { kind: 'tempo', isXmlDynamic: false, italic: true, text: trimmed };
  }
  if (SF_TEMPO_BOLD_RE.test(trimmed)) {
    return { kind: 'tempo', isXmlDynamic: false, bold: true, text: trimmed };
  }
  if (SF_NAVIGATION_WORDS_RE.test(trimmed)) {
    return { kind: 'navigation', isXmlDynamic: false, bold: true, text: trimmed };
  }
  if (SF_EXPRESSION_WORDS_RE.test(trimmed)) {
    return { kind: 'expression', isXmlDynamic: false, italic: true, text: trimmed };
  }
  return { kind: 'text', isXmlDynamic: false, text: trimmed };
}

function sfBuildDirectionXml(cls, placement, staff) {
  const pl = placement || (cls.kind === 'dynamic' ? 'below' : 'above');
  const staffTag = (staff && staff > 1) ? `<staff>${staff}</staff>` : '';
  if (cls.isXmlDynamic) {
    return `<direction placement="${sfXmlAttrEscape(pl)}"><direction-type><dynamics><${cls.tag}/></dynamics></direction-type>${staffTag}</direction>`;
  }
  const styleAttr = cls.italic ? ' font-style="italic"' : (cls.bold ? ' font-weight="bold"' : '');
  return `<direction placement="${sfXmlAttrEscape(pl)}"><direction-type><words${styleAttr}>${sfXmlEscape(cls.text)}</words></direction-type>${staffTag}</direction>`;
}

function sfNormalizeMusicalMarkings(model) {
  if (!model || !Array.isArray(model.parts)) return model;
  for (let pi = 0; pi < model.parts.length; pi++) {
    const part = model.parts[pi];
    for (let mi = 0; mi < (part.measures || []).length; mi++) {
      const m = part.measures[mi];
      let inserted = false;

      // 1. Normalize existing <direction> entries
      for (const e of m.entries || []) {
        if (e.kind !== 'other' || e.tag !== 'direction' || !e.rawXml) continue;
        let el;
        try { el = sfParseXml(e.rawXml); } catch { continue; }
        const dynEl = sfXmlFindFirst(el, 'dynamics');
        if (dynEl) {
          const dynChild = sfXmlChildren(dynEl)[0];
          e.markingKind = 'dynamic';
          e.markingValue = dynChild ? dynChild.tag : '';
          continue;
        }
        const wordsEl = sfXmlFindFirst(el, 'words');
        if (!wordsEl) continue;
        const txt = sfXmlText(wordsEl).trim();
        const cls = sfClassifyDirectionText(txt);
        e.markingKind = cls.kind;
        e.markingValue = cls.text;
        if (cls.isXmlDynamic) {
          const dt = sfXmlChild(el, 'direction-type') || el;
          dt.children = [{
            type: 'element',
            tag: 'dynamics',
            attrs: {},
            children: [{ type: 'element', tag: cls.tag, attrs: {}, children: [] }]
          }];
          e.rawXml = sfSerializeXmlNode(el);
        } else if (cls.italic || cls.bold) {
          if (cls.italic && !wordsEl.attrs['font-style']) wordsEl.attrs['font-style'] = 'italic';
          if (cls.bold && !wordsEl.attrs['font-weight']) wordsEl.attrs['font-weight'] = 'bold';
          e.rawXml = sfSerializeXmlNode(el);
        }
      }

      // 2. Rescue unambiguous dynamics mistaken for <lyric>
      for (let ei = 0; ei < m.entries.length; ei++) {
        const e = m.entries[ei];
        if (e.kind !== 'note' || e.isRest || !Array.isArray(e.lyrics) || !e.lyrics.length) continue;
        const keptLyrics = [];
        const rescued = [];
        for (const lyr of e.lyrics) {
          const lText = String(lyr.text || '').trim();
          const normL = lText.toLowerCase().replace(/\s+/g, ' ');
          const aliasL = SF_DYNAMIC_OCR_ALIASES[normL] || normL;
          if (SF_UNAMBIGUOUS_LYRIC_DYNAMICS.has(aliasL) || SF_UNAMBIGUOUS_LYRIC_DYNAMICS.has(lText.toLowerCase())) {
            rescued.push(lText);
            continue;
          }
          keptLyrics.push(lyr);
        }
        if (rescued.length) {
          e.lyrics = keptLyrics;
          for (const rTxt of rescued) {
            const cls = sfClassifyDirectionText(rTxt);
            const rawXml = sfBuildDirectionXml(cls, 'below', e.staff || 1);
            const dirEntry = {
              id: sfNextEntryId(pi, mi, m),
              kind: 'other',
              partIndex: pi,
              measureIndex: mi,
              tag: 'direction',
              rawXml,
              markingKind: cls.kind,
              markingValue: cls.text,
              tempoBpm: 0,
              onsetQ: e.onsetQ || 0
            };
            m.entries.splice(ei, 0, dirEntry);
            ei++;
            inserted = true;
          }
        }
      }

      if (inserted) sfRecalcMeasureOnsets(m);
    }
  }
  return model;
}

function sfToggleSpoken(model, entryId) {
  const found = sfFindEntry(model, entryId);
  if (!found) return { ok: false, changed: false, spoken: false, entry: null };
  const { part, measure, entry } = found;
  if (entry.kind !== 'note' || entry.isRest || entry.isGrace) {
    return { ok: false, changed: false, spoken: false, entry: null };
  }

  const nextSpoken = !entry.spoken;
  entry.spoken = nextSpoken;
  if (nextSpoken) {
    entry.notehead = 'x';
    const partners = sfSnapshotTiePartners(model, found);
    if (partners.nextPartner) sfRemoveTieType(partners.nextPartner, 'stop');
    if (partners.prevPartner) sfRemoveTieType(partners.prevPartner, 'start');
    entry.ties = [];
    entry.extraXml = sfSyncNotationsTied(entry.extraXml, []);
    entry.accidental = null;
    entry.alter = 0;
    entry.midi = sfPitchToMidi(entry.step, entry.octave, 0);
    const tr = measure.activeTranspose || part.transpose;
    entry.soundingMidi = entry.midi !== null ? entry.midi + sfTransposeSemis(tr) : null;
  } else {
    entry.notehead = null;
    entry.isUnpitched = false;
  }
  return { ok: true, changed: true, spoken: nextSpoken, entry };
}

function sfGetEntryStaff(e) {
  if (!e) return 1;
  if (e.staff && isFinite(e.staff)) return Math.trunc(Number(e.staff));
  if (e.rawXml) {
    const m = e.rawXml.match(/<staff>\s*(\d+)\s*<\/staff>/);
    if (m) return parseInt(m[1], 10) || 1;
  }
  return 1;
}

// Clef changes printed partway through a bar.
function sfMidClefEntries(entries, staff) {
  return (entries || []).filter(e => {
    if (!e || e.kind !== 'other' || e.isAttributesSlot || !/<clef\b/i.test(e.rawXml || '')) return false;
    if (staff == null) return true;
    return (e.rawXml.match(/<clef\b[^>]*>[\s\S]*?<\/clef>/gi) || []).some(blk => _sfParseClefBlock(blk).number === staff);
  });
}

// Takes one staff's clef changes (or every staff's) out of a bar whose notes are being replaced.
// The bar after it still knows its own clef, and prints it.
function sfDropMidClefs(measure, staff) {
  measure.entries = measure.entries.filter(e => {
    if (!sfMidClefEntries([e], staff).length) return true;
    e.rawXml = e.rawXml.replace(/<clef\b[^>]*>[\s\S]*?<\/clef>/gi,
      blk => (staff == null || _sfParseClefBlock(blk).number === staff ? '' : blk));
    return !/^\s*<attributes\b[^>]*>\s*<\/attributes>\s*$/i.test(e.rawXml);
  });
}

function sfSplitMeasureStreams(entries) {
  const streams = [];
  let cur = null;
  for (const e of entries || []) {
    if (sfIsStructuralEntry(e)) continue;
    if (e.kind === 'backup') {
      cur = { backup: e, targetDivs: typeof e.targetDivs === 'number' && isFinite(e.targetDivs) ? e.targetDivs : 0, entries: [], staff: null, voice: null };
      streams.push(cur);
      continue;
    }
    if (!cur) {
      cur = { backup: null, targetDivs: 0, entries: [], staff: null, voice: null };
      streams.push(cur);
    }
    cur.entries.push(e);
    if (cur.staff == null && (e.kind === 'note' || e.kind === 'rest' || (e.kind === 'forward' && e.staff) || (e.kind === 'other' && e.tag === 'direction'))) {
      cur.staff = sfGetEntryStaff(e);
    }
    if (cur.voice == null && (e.kind === 'note' || e.kind === 'rest' || (e.kind === 'forward' && e.voice)) && e.voice) {
      cur.voice = String(e.voice);
    }
  }
  return streams.filter(s => s.entries.length > 0).map(s => ({
    ...s,
    staff: s.staff || 1
  }));
}

function sfRebuildGrandStaffEntries(measure, numStaves, head, entriesByStaff, tail) {
  const beats = (measure.time && measure.time.beats) || 4;
  const bt = (measure.time && measure.time.beatType) || 4;
  const expectedQ = beats * 4 / bt;
  const expectedDivs = Math.max(1, Math.round(expectedQ * (measure.divisions || 1)));
  const out = head.slice();
  for (let st = 1; st <= numStaves; st++) {
    if (st > 1) {
      out.push({
        id: '',
        kind: 'backup',
        partIndex: measure.entries[0] ? measure.entries[0].partIndex : 0,
        measureIndex: measure.index,
        durationDivs: expectedDivs,
        durationQ: expectedQ,
        targetDivs: 0,
        voice: null,
        staff: null,
        onsetQ: expectedQ,
        extraXml: ''
      });
    }
    const list = entriesByStaff[st] || [];
    let wroteContent = false;
    for (const item of list) {
      // Skip a redundant leading backup at the start of a staff while keeping intra-staff voice backups.
      if (item.kind === 'backup' && !wroteContent) continue;
      out.push(item);
      if (item.kind !== 'backup') wroteContent = true;
    }
  }
  for (const b of tail) out.push(b);
  measure.entries = out;
}

// Empties every bar from start to end on the given staves. Ties into and out of them are let go.
function sfClearBars(model, staves, start, end) {
  let cleared = 0, firstId = null;
  for (const { partIndex, staff } of staves) {
    const part = model.parts[partIndex];
    const grand = (part?.staves || 1) > 1;
    for (let mi = start; mi <= end; mi++) {
      for (const e of part?.measures[mi]?.entries || []) {
        if (e.kind !== 'note' || !e.ties?.length || (grand && (e.staff || 1) !== staff)) continue;
        const next = _sfTiedNote(part, mi, e, 1), prev = _sfTiedNote(part, mi, e, -1);
        if (next) sfRemoveTieType(next, 'stop');
        if (prev) sfRemoveTieType(prev, 'start');
      }
      const res = sfClearPartMeasure(model, partIndex, mi, grand ? staff : null);
      if (!res.ok || !res.changed) continue;
      cleared++;
      firstId ||= res.entry?.id || null;
    }
  }
  return { cleared, firstId };
}

function sfClearPartMeasure(model, partIndex, measureIndex, staff) {
  const part = model && model.parts && model.parts[partIndex];
  const measure = part && part.measures && part.measures[measureIndex];
  if (!measure) return { ok: false, changed: false, entry: null };

  const numStaves = part.staves || 1;
  const targetStaff = (staff != null && numStaves > 1) ? Math.trunc(Number(staff)) : null;

  sfDropMidClefs(measure, targetStaff);
  const preserved = (measure.entries || []).filter(e => sfIsStructuralEntry(e));

  const beats = (measure.time && measure.time.beats) || 4;
  const bt = (measure.time && measure.time.beatType) || 4;
  const expectedQ = beats * 4 / bt;
  const expectedDivs = Math.max(1, Math.round(expectedQ * (measure.divisions || 1)));

  // Put attributes/sound/tempo first, barlines last, and whole-measure rest(s) in between
  const head = preserved.filter(e => e.isAttributesSlot || e.tag === 'sound' || e.tag === 'print' || e.tag === 'direction');
  const tail = preserved.filter(e => e.tag === 'barline');

  if (targetStaff != null) {
    const entriesByStaff = {};
    for (let st = 1; st <= numStaves; st++) entriesByStaff[st] = [];
    let existingVoice = null;
    const otherVoices = new Set();

    for (const stream of sfSplitMeasureStreams(measure.entries)) {
      if (stream.staff === targetStaff) {
        for (const e of stream.entries) {
          if (!existingVoice && (e.kind === 'note' || e.kind === 'rest') && e.voice) existingVoice = e.voice;
        }
        continue;
      }
      const bucket = entriesByStaff[stream.staff] || (entriesByStaff[stream.staff] = []);
      if (bucket.length > 0 && stream.backup) bucket.push(stream.backup);
      for (const e of stream.entries) {
        if ((e.kind === 'note' || e.kind === 'rest') && e.voice) otherVoices.add(e.voice);
        bucket.push(e);
      }
    }

    let voice = existingVoice || (targetStaff === 1 ? '1' : '5');
    if (otherVoices.has(voice)) {
      const candidates = ['1', '5', '2', '6', '3', '7', '4', '8'];
      voice = candidates.find(v => !otherVoices.has(v)) || String(targetStaff + 4);
    }

    const restEntry = sfMakeEntry({
      kind: 'rest', partIndex, measureIndex, voice, staff: targetStaff,
      measureRest: true, durationDivs: expectedDivs, durationQ: expectedQ, type: 'whole'
    });
    entriesByStaff[targetStaff] = [restEntry];
    sfRebuildGrandStaffEntries(measure, numStaves, head, entriesByStaff, tail);
    sfReindexModelParts(model);
    sfRecalcMeasureOnsets(measure);
    return { ok: true, changed: true, entry: restEntry };
  }

  measure.entries = head.slice();
  let firstRest = null;
  for (let st = 1; st <= numStaves; st++) {
    if (st > 1) {
      measure.entries.push({
        id: sfNextEntryId(partIndex, measureIndex, measure),
        kind: 'backup',
        partIndex,
        measureIndex,
        durationDivs: expectedDivs,
        durationQ: expectedQ,
        targetDivs: 0,
        voice: null,
        staff: null,
        onsetQ: expectedQ,
        extraXml: ''
      });
    }
    const restEntry = sfMakeEntry({
      id: sfNextEntryId(partIndex, measureIndex, measure),
      kind: 'rest', partIndex, measureIndex,
      voice: String(st === 1 ? '1' : (st === 2 ? '5' : st)),
      staff: st, measureRest: true,
      durationDivs: expectedDivs, durationQ: expectedQ, type: 'whole'
    });
    if (!firstRest) firstRest = restEntry;
    measure.entries.push(restEntry);
  }
  for (const b of tail) measure.entries.push(b);

  sfReindexModelParts(model);
  sfRecalcMeasureOnsets(measure);
  return { ok: true, changed: true, entry: firstRest };
}

function sfGetDirectionText(entry) {
  if (!entry || entry.kind !== 'other' || entry.tag !== 'direction' || !entry.rawXml) return '';
  try {
    const el = sfParseXml(entry.rawXml);
    const w = sfXmlFindFirst(el, 'words');
    if (w) return sfXmlText(w).trim();
    const dyn = sfXmlFindFirst(el, 'dynamics');
    if (dyn) {
      const ch = sfXmlChildren(dyn)[0];
      return ch ? ch.tag : '';
    }
    return '';
  } catch {
    return '';
  }
}

function sfAddDirectionText(model, partIndex, measureIndex, text, opts) {
  const clean = String(text == null ? '' : text).trim();
  if (!clean) return { ok: false, changed: false, entry: null };
  const part = model && model.parts && model.parts[partIndex];
  const measure = part && part.measures && part.measures[measureIndex];
  if (!measure) return { ok: false, changed: false, entry: null };

  const o = opts || {};
  const cls = sfClassifyDirectionText(clean);
  const placement = o.placement || (cls.kind === 'dynamic' ? 'below' : 'above');
  const staff = o.staff || 1;
  const rawXml = sfBuildDirectionXml(cls, placement, staff);
  const id = sfNextEntryId(partIndex, measureIndex, measure);
  const dirEntry = {
    id,
    kind: 'other',
    partIndex,
    measureIndex,
    tag: 'direction',
    rawXml,
    markingKind: cls.kind,
    markingValue: cls.text,
    tempoBpm: 0,
    onsetQ: 0
  };

  let insertIdx = measure.entries.findIndex(e => !e.isAttributesSlot);
  if (insertIdx < 0) insertIdx = measure.entries.length;
  if (isFinite(o.onsetQ)) {
    const targetIdx = measure.entries.findIndex(e => (e.kind === 'note' || e.kind === 'rest') && e.onsetQ >= o.onsetQ - 1e-6);
    if (targetIdx >= 0) insertIdx = targetIdx;
  }

  measure.entries.splice(insertIdx, 0, dirEntry);
  sfRecalcMeasureOnsets(measure);
  return { ok: true, changed: true, entry: dirEntry };
}

function sfGetDirectionPlacement(entry) {
  if (!entry || entry.kind !== 'other' || entry.tag !== 'direction' || !entry.rawXml) return 'above';
  try {
    const el = sfParseXml(entry.rawXml);
    if (el.attrs && (el.attrs.placement === 'above' || el.attrs.placement === 'below')) {
      return el.attrs.placement;
    }
  } catch {}
  return entry.markingKind === 'dynamic' ? 'below' : 'above';
}

function sfSetDirectionPlacement(model, entryId, placement) {
  const found = sfFindEntry(model, entryId);
  if (!found || found.entry.kind !== 'other' || found.entry.tag !== 'direction') {
    return { ok: false, changed: false, entry: null };
  }
  const { entry } = found;
  const next = placement === 'below' ? 'below' : 'above';
  if (sfGetDirectionPlacement(entry) === next) return { ok: true, changed: false, entry };
  const el = sfParseXml(entry.rawXml);
  el.attrs = Object.assign({}, el.attrs || {}, { placement: next });
  entry.rawXml = sfSerializeXmlNode(el);
  return { ok: true, changed: true, entry };
}

function sfEditDirectionText(model, entryId, newText, opts) {
  const found = sfFindEntry(model, entryId);
  if (!found || found.entry.kind !== 'other' || found.entry.tag !== 'direction') {
    return { ok: false, changed: false, entry: null };
  }
  const { measure, entry, entryIndex } = found;
  const clean = String(newText == null ? '' : newText).trim();
  if (clean === '') {
    measure.entries.splice(entryIndex, 1);
    sfRecalcMeasureOnsets(measure);
    return { ok: true, changed: true, entry: null };
  }
  const el = sfParseXml(entry.rawXml);
  const cls = sfClassifyDirectionText(clean);
  entry.markingKind = cls.kind;
  entry.markingValue = cls.text;
  const placement = (opts && (opts.placement === 'above' || opts.placement === 'below'))
    ? opts.placement
    : (el.attrs.placement || (cls.kind === 'dynamic' ? 'below' : 'above'));
  const staffEl = sfXmlChild(el, 'staff');
  const staff = staffEl ? parseInt(sfXmlText(staffEl).trim(), 10) || 1 : 1;
  entry.rawXml = sfBuildDirectionXml(cls, placement, staff);
  return { ok: true, changed: true, entry };
}

// Mark or toggle spoken X-noteheads across a measure range and staff target list.
function sfSetSpokenRange(model, targets, startMeasure, endMeasure, forceSpoken) {
  if (!model || !Array.isArray(model.parts) || !Array.isArray(targets) || !targets.length) {
    return { ok: false, changed: false, count: 0, totalNotes: 0, spoken: false };
  }
  const s = Math.max(0, Math.min(startMeasure, endMeasure));
  const en = Math.max(s, Math.max(startMeasure, endMeasure));
  const seen = new Set();
  const notes = [];

  for (const t of targets) {
    if (!t) continue;
    const part = model.parts[t.partIndex];
    if (!part || !Array.isArray(part.measures)) continue;
    const isGrand = (part.staves || 1) > 1;
    const matchStaff = (isGrand && t.staff != null) ? t.staff : null;
    for (let mi = s; mi <= en; mi++) {
      const m = part.measures[mi];
      if (!m || !Array.isArray(m.entries)) continue;
      for (const e of m.entries) {
        if (!e || e.kind !== 'note' || e.isRest || e.isGrace) continue;
        if (matchStaff != null && (e.staff || 1) !== matchStaff) continue;
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        notes.push(e);
      }
    }
  }

  if (!notes.length) {
    return { ok: false, changed: false, count: 0, totalNotes: 0, spoken: false };
  }
  const nextSpoken = (forceSpoken === true || forceSpoken === false)
    ? forceSpoken
    : notes.some(n => !n.spoken);
  let changedCount = 0;
  for (const n of notes) {
    if (!!n.spoken !== nextSpoken) {
      const res = sfToggleSpoken(model, n.id);
      if (res && res.changed) changedCount++;
    }
  }
  return { ok: true, changed: changedCount > 0, count: changedCount, totalNotes: notes.length, spoken: nextSpoken };
}

// Set spoken/sung on an explicit list of entry ids (note-range selection).
// forceSpoken null means: spoken unless every note already is spoken.
function sfSetSpokenEntries(model, ids, forceSpoken) {
  if (!model || !Array.isArray(ids) || !ids.length) {
    return { ok: false, changed: false, count: 0, totalNotes: 0, spoken: false };
  }
  const seen = new Set();
  const notes = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const found = sfFindEntry(model, id);
    const e = found && found.entry;
    if (!e || e.kind !== 'note' || e.isRest || e.isGrace) continue;
    notes.push(e);
  }
  if (!notes.length) {
    return { ok: false, changed: false, count: 0, totalNotes: 0, spoken: false };
  }
  const nextSpoken = (forceSpoken === true || forceSpoken === false)
    ? forceSpoken
    : notes.some(n => !n.spoken);
  let changedCount = 0;
  for (const n of notes) {
    if (!!n.spoken !== nextSpoken) {
      const res = sfToggleSpoken(model, n.id);
      if (res && res.changed) changedCount++;
    }
  }
  return { ok: true, changed: changedCount > 0, count: changedCount, totalNotes: notes.length, spoken: nextSpoken };
}

// Beat sum for one voice stream in one measure, for the editor readout.
// complete=true when the voice fills the bar (whole-bar rests count complete).
function sfMeasureVoiceSum(model, partIndex, measureIndex, staff, voice) {
  const part = model && model.parts && model.parts[partIndex];
  const m = part && part.measures && part.measures[measureIndex];
  if (!m) return null;
  const beats = (m.time && m.time.beats) || 4;
  const bt = (m.time && m.time.beatType) || 4;
  const expectedQ = beats * 4 / bt;
  let sumQ = 0;
  let endQ = 0;
  let found = false;
  let wholeRest = false;
  for (const e of m.entries || []) {
    if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord) continue;
    if ((e.staff || 1) !== (staff || 1)) continue;
    if (String(e.voice || '1') !== String(voice || '1')) continue;
    found = true;
    sumQ += e.durationQ || 0;
    endQ = Math.max(endQ, (e.onsetQ || 0) + (e.durationQ || 0));
    if (e.isRest && (e.measureRest || (e.type === 'whole' && !e.dots))) wholeRest = true;
  }
  const occupiedQ = sumQ;
  sumQ = Math.max(sumQ, endQ);
  return {
    sumQ,
    occupiedQ,
    expectedQ,
    beats,
    beatType: bt,
    found,
    pickup: measureIndex === 0 && !!m.implicit && sumQ < expectedQ - 0.01,
    complete: (Math.abs(sumQ - expectedQ) <= 0.01 && Math.abs(occupiedQ - expectedQ) <= 0.01) ||
      (wholeRest && sumQ < expectedQ)
  };
}

// Mark (or clear) the first bar as a pickup/anacrusis across all parts and
// renumber: pickup bar becomes implicit number "0", following bars 1..N.
function sfSetPickupBar(model, on) {
  if (!model || !Array.isArray(model.parts)) return { ok: false, changed: false };
  const wantImplicit = !!on;
  let changed = false;
  for (const part of model.parts) {
    const measures = part.measures || [];
    if (!measures.length) continue;
    if (!!measures[0].explicitFullBar === wantImplicit) {
      measures[0].explicitFullBar = !wantImplicit;
      changed = true;
    }
    if (!!measures[0].implicit === wantImplicit) continue;
    measures[0].implicit = wantImplicit;
    changed = true;
    measures.forEach((m, mi) => {
      const num = wantImplicit ? (mi === 0 ? '0' : String(mi)) : String(mi + 1);
      if (String(m.number) !== num) {
        m.number = num;
        changed = true;
      }
    });
  }
  return { ok: changed, changed };
}

// Detect whether bar 1 (measureIndex 0) looks like a pickup whose written
// content is shorter than the meter (ignoring whole-bar rests and hidden gaps).
function sfDetectPickupCandidate(model) {
  if (!model || !Array.isArray(model.parts) || !model.parts.length) return null;
  const m0 = model.parts[0] && model.parts[0].measures && model.parts[0].measures[0];
  if (!m0) return null;
  const beats = (m0.time && m0.time.beats) || 4;
  const bt = (m0.time && m0.time.beatType) || 4;
  const expectedQ = (beats * 4) / bt;
  if (!(expectedQ > 0)) return null;

  const shortVoices = [];
  let hasAnyGap = false;
  for (const part of model.parts) {
    const m = part && part.measures && part.measures[0];
    if (!m || !Array.isArray(m.entries)) continue;
    const byVoice = {};
    for (const e of m.entries) {
      if (e.kind === 'forward') {
        if ((e.durationQ || 0) > 0 || (e.durationDivs || 0) > 0) hasAnyGap = true;
        continue;
      }
      if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord) continue;
      const key = `${e.staff || 1}:${String(e.voice || '1')}`;
      const bucket = byVoice[key] || (byVoice[key] = { sumQ: 0, count: 0, wholeRest: false });
      bucket.count++;
      bucket.sumQ += Number(e.durationQ) || 0;
      if (e.isRest && (e.measureRest || (e.type === 'whole' && !e.dots))) bucket.wholeRest = true;
    }
    for (const k of Object.keys(byVoice)) {
      const v = byVoice[k];
      if (!v.count || (v.count === 1 && v.wholeRest)) continue;
      if (v.sumQ > 0.01 && v.sumQ < expectedQ - 0.01) shortVoices.push(v.sumQ);
    }
  }
  if (!shortVoices.length) return null;
  const targetQ = Math.min(...shortVoices);
  const needsAction = !m0.implicit || !!m0.explicitFullBar || hasAnyGap;
  if (!needsAction) return null;

  const pickupBeats = (targetQ * bt) / 4;
  const beatStr = typeof sfFmtQCount === 'function' ? sfFmtQCount(pickupBeats) : String(Math.round(pickupBeats * 100) / 100);
  const label = hasAnyGap
    ? `Make ${beatStr}-beat pickup (remove hidden gap)`
    : `Make ${beatStr}-beat pickup`;
  return {
    targetQ,
    beats: pickupBeats,
    hasGap: hasAnyGap,
    alreadyImplicit: !!m0.implicit,
    label
  };
}

// Mark bar 1 as a pickup and remove any hidden <forward> gaps stretching it.
function sfApplyPickupFix(model) {
  if (!model || !Array.isArray(model.parts)) return { ok: false, changed: false };
  let changed = false;
  const markRes = sfSetPickupBar(model, true);
  if (markRes && markRes.changed) changed = true;

  let removedGaps = 0;
  for (const part of model.parts) {
    const m = part && part.measures && part.measures[0];
    if (!m || !Array.isArray(m.entries)) continue;
    const beforeLen = m.entries.length;
    const nextEntries = m.entries.filter(e => e.kind !== 'forward');
    if (nextEntries.length !== beforeLen) {
      removedGaps += (beforeLen - nextEntries.length);
      m.entries = nextEntries;
      changed = true;
      sfRecalcMeasureOnsets(m);
    }
  }
  if (removedGaps > 0) sfReindexModelParts(model);
  return { ok: true, changed, removedGaps };
}

if (typeof window !== 'undefined') {
  window.sfSetSpokenRange = sfSetSpokenRange;
  window.sfSetSpokenEntries = sfSetSpokenEntries;
  window.sfMeasureVoiceSum = sfMeasureVoiceSum;
  window.sfSetPickupBar = sfSetPickupBar;
  window.sfDetectPickupCandidate = sfDetectPickupCandidate;
  window.sfApplyPickupFix = sfApplyPickupFix;
  window.sfGetDirectionPlacement = sfGetDirectionPlacement;
  window.sfSetDirectionPlacement = sfSetDirectionPlacement;
}
