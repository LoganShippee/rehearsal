'use strict';
/* Rehearsal Scan & Fix — Editable MusicXML Score Model, .mxl ZIP I/O,
   Correction Mutations, Undo/Redo History, Playback Bridge, and OSMD Tap Mapper.
   Zero external dependencies: runs identically in browsers and macOS JavaScriptCore (jsc). */

// ---------- Pitch & Duration Constants
const SF_STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const SF_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SF_SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const SF_FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

const SF_TYPE_TO_Q = {
  breve: 8,
  whole: 4,
  half: 2,
  quarter: 1,
  eighth: 0.5,
  '16th': 0.25,
  '32nd': 0.125,
  '64th': 0.0625
};

const SF_TYPE_TO_DEN = {
  breve: 1,
  whole: 1,
  half: 1,
  quarter: 1,
  eighth: 2,
  '16th': 4,
  '32nd': 8,
  '64th': 16
};

const SF_ACC_TO_ALTER = {
  'double-sharp': 2,
  'sharp-sharp': 2,
  sharp: 1,
  natural: 0,
  flat: -1,
  'flat-flat': -2,
  'double-flat': -2
};

function sfAlterToAccidental(alter) {
  if (alter >= 2) return 'double-sharp';
  if (alter === 1) return 'sharp';
  if (alter === 0) return 'natural';
  if (alter === -1) return 'flat';
  if (alter <= -2) return 'flat-flat';
  return null;
}

function sfMakeEntry(opts) {
  const o = opts || {};
  const isRest = o.isRest !== undefined ? !!o.isRest : o.kind === 'rest';
  const kind = o.kind || (isRest ? 'rest' : 'note');
  return {
    id: o.id !== undefined ? o.id : '',
    kind,
    partIndex: o.partIndex ?? 0,
    measureIndex: o.measureIndex ?? 0,
    voice: o.voice !== undefined ? o.voice : '1',
    staff: o.staff !== undefined ? o.staff : 1,
    isChord: !!o.isChord,
    isRest,
    isGrace: !!o.isGrace,
    isCue: !!o.isCue,
    measureRest: !!o.measureRest,
    step: o.step !== undefined ? o.step : null,
    octave: o.octave !== undefined ? o.octave : null,
    alter: o.alter !== undefined ? o.alter : null,
    accidental: o.accidental !== undefined ? o.accidental : null,
    durationDivs: o.durationDivs ?? 0,
    durationQ: o.durationQ ?? 0,
    type: o.type !== undefined ? o.type : 'quarter',
    dots: o.dots ?? 0,
    ties: Array.isArray(o.ties) ? o.ties : [],
    ...(o.lyrics !== undefined ? { lyrics: o.lyrics } : {}),
    onsetQ: o.onsetQ ?? 0,
    midi: o.midi !== undefined ? o.midi : null,
    soundingMidi: o.soundingMidi !== undefined ? o.soundingMidi : null,
    spoken: !!o.spoken,
    notehead: o.notehead !== undefined ? o.notehead : null,
    isUnpitched: !!o.isUnpitched,
    timeModification: o.timeModification !== undefined ? o.timeModification : null,
    ...(o.isGap ? { isGap: true } : {}),
    extraXml: o.extraXml !== undefined ? o.extraXml : ''
  };
}

function sfIsStructuralEntry(e, includePrint = true) {
  if (!e) return false;
  if (e.isAttributesSlot) return true;
  return e.kind === 'other' && (
    e.tag === 'barline' || e.tag === 'sound' ||
    (includePrint && e.tag === 'print') ||
    (e.tag === 'direction' && e.tempoBpm > 0)
  );
}

function sfKeyAlterForStep(fifths, step) {
  const f = Math.trunc(Number(fifths) || 0);
  if (f > 0) {
    const idx = SF_SHARP_ORDER.indexOf(step);
    return (idx >= 0 && idx < f) ? 1 : 0;
  }
  if (f < 0) {
    const idx = SF_FLAT_ORDER.indexOf(step);
    return (idx >= 0 && idx < -f) ? -1 : 0;
  }
  return 0;
}

function sfPitchToMidi(step, octave, alter) {
  if (!step || !isFinite(octave)) return null;
  const pc = SF_PC[step];
  if (pc === undefined) return null;
  return (Math.trunc(octave) + 1) * 12 + pc + (Number(alter) || 0);
}

function sfTransposeSemis(transpose) {
  if (!transpose) return 0;
  return (Number(transpose.chromatic) || 0) + 12 * (Number(transpose.octaveChange) || 0);
}

function sfGcd(a, b) {
  a = Math.abs(Math.round(a)) || 1;
  b = Math.abs(Math.round(b)) || 1;
  while (b) { const t = a % b; a = b; b = t; }
  return a;
}

function sfLcm(a, b) {
  a = Math.abs(Math.round(a)) || 1;
  b = Math.abs(Math.round(b)) || 1;
  return (a / sfGcd(a, b)) * b;
}

// UTF-8, CRC-32, ZIP/MXL I/O & pure-JS XML parser/serializer moved to web/scan-xml-zip.js.

// ---------- MusicXML -> Editable Score Model
const SF_HEADER_TAGS = new Set([
  'work', 'movement-number', 'movement-title', 'identification', 'defaults', 'credit', 'part-list'
]);

const SF_HANDLED_NOTE_TAGS = new Set([
  'grace', 'cue', 'chord', 'pitch', 'unpitched', 'rest', 'duration', 'tie', 'voice', 'type', 'dot',
  'accidental', 'notehead', 'time-modification', 'staff', 'lyric'
]);

const SF_HANDLED_LYRIC_TAGS = new Set(['syllabic', 'text', 'extend']);

function sfParseLyricElement(ch) {
  const extEl = sfXmlChild(ch, 'extend');
  const extra = [];
  for (const sub of sfXmlChildren(ch)) {
    if (!SF_HANDLED_LYRIC_TAGS.has(sub.tag)) extra.push(sfSerializeXmlNode(sub));
  }
  const rawAttrs = Object.assign({}, ch.attrs || {});
  const uncertain = rawAttrs['data-uncertain'] === '1';
  delete rawAttrs['data-uncertain'];
  return {
    number: rawAttrs.number || '1',
    text: sfXmlChildText(ch, 'text') || '',
    syllabic: sfXmlChildText(ch, 'syllabic') || null,
    extend: !!extEl,
    extendType: (extEl && extEl.attrs && extEl.attrs.type) || null,
    uncertain,
    rawAttrs,
    extraXml: extra.join('')
  };
}

function sfSerializeLyricItem(lyr) {
  const attrsObj = Object.assign({}, lyr.rawAttrs || {});
  attrsObj.number = lyr.number || '1';
  let attrStr = '';
  for (const k of Object.keys(attrsObj)) {
    attrStr += ' ' + k + '="' + sfXmlAttrEscape(attrsObj[k]) + '"';
  }
  const inner = [];
  if (lyr.syllabic) inner.push(`<syllabic>${sfXmlEscape(lyr.syllabic)}</syllabic>`);
  inner.push(`<text>${sfXmlEscape(lyr.text || '')}</text>`);
  if (lyr.extend) {
    inner.push(lyr.extendType ? `<extend type="${sfXmlAttrEscape(lyr.extendType)}"/>` : '<extend/>');
  }
  if (lyr.extraXml) inner.push(lyr.extraXml);
  return `<lyric${attrStr}>${inner.join('')}</lyric>`;
}

const SF_HANDLED_ATTR_TAGS = new Set([
  'divisions', 'key', 'time', 'staves', 'clef', 'transpose'
]);

function sfSyncMeasureBackups(measure) {
  if (!measure || !Array.isArray(measure.entries)) return;
  const div = measure.divisions || 1;
  let curDivs = 0;
  for (const e of measure.entries) {
    if (e.kind === 'backup') {
      const target = (typeof e.targetDivs === 'number' && isFinite(e.targetDivs)) ? Math.max(0, e.targetDivs) : 0;
      e.durationDivs = Math.max(0, Math.round(curDivs - target));
      e.durationQ = e.durationDivs / div;
      curDivs = Math.min(curDivs, target);
    } else if (e.kind === 'forward') {
      curDivs += (e.durationDivs || 0);
    } else if ((e.kind === 'note' || e.kind === 'rest') && !e.isGrace && !e.isChord) {
      curDivs += (e.durationDivs || 0);
    }
  }
}

function sfRecalcMeasureOnsets(measure) {
  sfSyncMeasureBackups(measure);
  const div = measure.divisions || 1;
  let posDivs = 0;
  let lastStartDivs = 0;
  const tempos = [];

  for (const e of measure.entries) {
    if (e.kind === 'backup') {
      e.durationQ = (e.durationDivs || 0) / div;
      e.onsetQ = posDivs / div;
      posDivs -= (e.durationDivs || 0);
      if (posDivs < 0) posDivs = 0;
    } else if (e.kind === 'forward') {
      e.durationQ = (e.durationDivs || 0) / div;
      e.onsetQ = posDivs / div;
      posDivs += (e.durationDivs || 0);
    } else if (e.kind === 'note' || e.kind === 'rest') {
      if (e.isGrace) {
        e.durationQ = 0;
        e.onsetQ = posDivs / div;
      } else if (e.isChord) {
        e.durationQ = (e.durationDivs || 0) / div;
        e.onsetQ = lastStartDivs / div;
      } else {
        e.durationQ = (e.durationDivs || 0) / div;
        lastStartDivs = posDivs;
        e.onsetQ = posDivs / div;
        posDivs += (e.durationDivs || 0);
      }
    } else {
      e.onsetQ = posDivs / div;
      if (e.tempoBpm > 0) {
        tempos.push({ onsetQ: e.onsetQ, bpm: e.tempoBpm });
      }
    }
  }
  measure.tempos = tempos;
}

// Marks a gap the teacher left on purpose in a saved score, so it isn't taken for one the scanner left.
// MusicXML allows an editorial <level> inside <forward>. Other apps, and older copies of this one, skip it.
const SF_TEACHER_GAP = 'rehearsal-gap';

function sfParseMusicXml(xmlString, opts) {
  const hints = opts && opts.hints ? opts.hints : null;
  const root = sfParseXml(xmlString);
  if (root.tag === 'score-timewise') {
    throw new Error('timewise MusicXML is not supported — re-export as partwise MusicXML');
  }
  if (root.tag !== 'score-partwise') {
    throw new Error('expected <score-partwise> root element, got <' + root.tag + '>');
  }

  const version = root.attrs.version || '3.1';
  const workEl = sfXmlChild(root, 'work');
  const workTitle = (workEl ? sfXmlChildText(workEl, 'work-title') : '') ||
    sfXmlChildText(root, 'movement-title') || '';

  let composer = '';
  const identEl = sfXmlChild(root, 'identification');
  if (identEl) {
    const creators = sfXmlChildren(identEl, 'creator');
    const comp = creators.find(c => (c.attrs.type || '').toLowerCase() === 'composer') || creators[0];
    if (comp) composer = sfXmlText(comp).trim();
  }

  // Preserve top-level header metadata elements in original order
  const headerChunks = [];
  for (const ch of sfXmlChildren(root)) {
    if (SF_HEADER_TAGS.has(ch.tag)) {
      headerChunks.push(sfSerializeXmlNode(ch));
    }
  }
  const headerXml = headerChunks.join('\n  ');

  // Part names from <part-list>
  const partListEl = sfXmlChild(root, 'part-list');
  const partInfoById = {};
  if (partListEl) {
    for (const sp of sfXmlChildren(partListEl, 'score-part')) {
      const id = sp.attrs.id || '';
      const name = sfXmlChildText(sp, 'part-name') || '';
      partInfoById[id] = { id, name };
    }
  }

  const partEls = sfXmlChildren(root, 'part');
  const parts = partEls.map((partEl, pi) => {
    const partId = partEl.attrs.id || ('P' + (pi + 1));
    const partName = (partInfoById[partId] && partInfoById[partId].name) || ('Part ' + (pi + 1));

    let curDiv = 1;
    let curStaves = 1;
    let curTranspose = { diatonic: 0, chromatic: 0, octaveChange: 0 };
    let firstTranspose = null;
    let curKey = { fifths: 0, mode: 'major', modeGiven: false };
    let curTime = { beats: 4, beatType: 4 };
    let curClefs = [{ number: 1, sign: 'G', line: 2, octaveChange: 0 }];

    const measureEls = sfXmlChildren(partEl, 'measure');
    const measures = measureEls.map((mEl, mi) => {
      const number = mEl.attrs.number || String(mi + 1);
      const implicit = (mEl.attrs.implicit || '').toLowerCase() === 'yes';
      const measureAttrs = Object.assign({}, mEl.attrs);

      let hasDivisionsAttr = false;
      let hasKeyAttr = false;
      let hasTimeAttr = false;
      let hasClefAttr = false;
      let stavesAttr = null;
      let transposeAttr = null;
      const extraAttrChunks = [];

      const repeats = { fwd: false, back: 0, ending: null, endClose: false };
      const entries = [];
      let entryCounter = 0;
      let parseCurDivs = 0;
      let openingClefs = curClefs.map(c => Object.assign({}, c));

      for (const ch of sfXmlChildren(mEl)) {
        const tag = ch.tag;
        if (tag === 'attributes') {
          let midClefXml = '';
          const divEl = sfXmlChild(ch, 'divisions');
          if (divEl) {
            const v = Number(sfXmlText(divEl).trim());
            if (isFinite(v) && v > 0) curDiv = v;
            hasDivisionsAttr = true;
          }
          const stEl = sfXmlChild(ch, 'staves');
          if (stEl) {
            const v = parseInt(sfXmlText(stEl).trim(), 10);
            if (v > 0) {
              curStaves = Math.max(curStaves, v);
              stavesAttr = v;
            }
          }
          const trEl = sfXmlChild(ch, 'transpose');
          if (trEl) {
            const dia = sfXmlChildNum(trEl, 'diatonic');
            const chr = sfXmlChildNum(trEl, 'chromatic');
            const oct = sfXmlChildNum(trEl, 'octave-change');
            const tr = {
              diatonic: isFinite(dia) ? dia : 0,
              chromatic: isFinite(chr) ? chr : 0,
              octaveChange: isFinite(oct) ? oct : 0
            };
            curTranspose = tr;
            transposeAttr = Object.assign({}, tr);
            if (!firstTranspose) firstTranspose = Object.assign({}, tr);
          }
          const kyEl = sfXmlChild(ch, 'key');
          if (kyEl && sfXmlChild(kyEl, 'fifths')) {
            const fifths = sfXmlChildNum(kyEl, 'fifths');
            const md = sfXmlChildText(kyEl, 'mode');
            curKey = {
              fifths: isFinite(fifths) ? fifths : 0,
              mode: md || 'major',
              modeGiven: !!md && /major|minor/i.test(md)
            };
            hasKeyAttr = true;
          }
          const tiEl = sfXmlChild(ch, 'time');
          if (tiEl && sfXmlChild(tiEl, 'beats')) {
            const b = parseInt(sfXmlChildText(tiEl, 'beats'), 10) || 4;
            const bt = sfXmlChildNum(tiEl, 'beat-type') || 4;
            curTime = { beats: b, beatType: bt, symbol: tiEl.attrs.symbol || null };
            hasTimeAttr = true;
          }
          const clefEls = sfXmlChildren(ch, 'clef');
          if (clefEls.length) {
            const nextClefs = curClefs.map(c => Object.assign({}, c));
            for (const cEl of clefEls) {
              const cNum = parseInt(cEl.attrs.number || '1', 10) || 1;
              const sign = sfXmlChildText(cEl, 'sign') || 'G';
              const lineVal = sfXmlChildNum(cEl, 'line');
              const octVal = sfXmlChildNum(cEl, 'clef-octave-change');
              const cObj = {
                number: cNum,
                sign,
                line: isFinite(lineVal) ? lineVal : (sign === 'F' ? 4 : sign === 'C' ? 3 : 2),
                octaveChange: isFinite(octVal) ? octVal : 0
              };
              const existingIdx = nextClefs.findIndex(c => c.number === cNum);
              if (existingIdx >= 0) nextClefs[existingIdx] = cObj;
              else nextClefs.push(cObj);
            }
            curClefs = nextClefs;
            // A clef printed after the first beat changes only what follows it. Keep it where it
            // is, or it would replace the clef the bar starts with (bass clef into treble).
            if (parseCurDivs > 0) midClefXml = `<attributes>${clefEls.map(sfSerializeXmlNode).join('')}</attributes>`;
            else {
              for (const c of nextClefs) {
                if (clefEls.some(cEl => (parseInt(cEl.attrs.number || '1', 10) || 1) === c.number)) {
                  openingClefs = openingClefs.filter(o => o.number !== c.number).concat(c);
                }
              }
              openingClefs.sort((a, b) => a.number - b.number);
              hasClefAttr = true;
            }
          }
          for (const sub of sfXmlChildren(ch)) {
            if (!SF_HANDLED_ATTR_TAGS.has(sub.tag)) {
              extraAttrChunks.push(sfSerializeXmlNode(sub));
            }
          }
          // The slot is where the bar's own settings are written back, so a lone clef change
          // partway through must not become one.
          if (!midClefXml || clefEls.length < sfXmlChildren(ch).length) {
            entries.push({
              id: `p${pi}_m${mi}_e${entryCounter++}`,
              kind: 'other',
              partIndex: pi,
              measureIndex: mi,
              tag: 'attributes',
              isAttributesSlot: true,
              rawXml: '',
              onsetQ: 0
            });
          }
          if (midClefXml) {
            entries.push({
              id: `p${pi}_m${mi}_e${entryCounter++}`,
              kind: 'other',
              partIndex: pi,
              measureIndex: mi,
              tag: 'attributes',
              rawXml: midClefXml,
              onsetQ: 0
            });
          }
        } else if (tag === 'note') {
          const isGrace = !!sfXmlChild(ch, 'grace');
          const isCue = !!sfXmlChild(ch, 'cue');
          const isChord = !!sfXmlChild(ch, 'chord');
          const restEl = sfXmlChild(ch, 'rest');
          const pitchEl = sfXmlChild(ch, 'pitch');
          const unpitchedEl = sfXmlChild(ch, 'unpitched');
          const isRest = !!restEl || (!pitchEl && !unpitchedEl);
          const measureRest = !!(restEl && (restEl.attrs.measure || '').toLowerCase() === 'yes');

          const nhEl = sfXmlChild(ch, 'notehead');
          let notehead = nhEl ? sfXmlText(nhEl).trim().toLowerCase() : null;
          const isSpokenHead = notehead === 'x' || notehead === 'cross' || notehead === 'circle-x';
          const spoken = !isRest && (!!unpitchedEl || isSpokenHead);
          if (spoken && !notehead) notehead = 'x';

          let step = null, octave = null, alter = null, midi = null, soundingMidi = null;
          if (!isRest && pitchEl) {
            step = sfXmlChildText(pitchEl, 'step').toUpperCase() || null;
            const octN = sfXmlChildNum(pitchEl, 'octave');
            octave = isFinite(octN) ? octN : null;
            const altN = sfXmlChildNum(pitchEl, 'alter');
            alter = isFinite(altN) ? altN : 0;
            midi = sfPitchToMidi(step, octave, alter);
            soundingMidi = midi !== null ? midi + sfTransposeSemis(curTranspose) : null;
          } else if (!isRest && unpitchedEl) {
            step = sfXmlChildText(unpitchedEl, 'display-step').toUpperCase() || 'B';
            const octN = sfXmlChildNum(unpitchedEl, 'display-octave');
            octave = isFinite(octN) ? octN : 4;
            alter = 0;
            midi = sfPitchToMidi(step, octave, 0);
            soundingMidi = midi !== null ? midi + sfTransposeSemis(curTranspose) : null;
          }

          const durN = sfXmlChildNum(ch, 'duration');
          const durationDivs = isGrace ? 0 : (isFinite(durN) ? durN : 0);
          const voice = sfXmlChildText(ch, 'voice') || '1';
          const staffN = sfXmlChildNum(ch, 'staff');
          const staff = isFinite(staffN) && staffN > 0 ? staffN : 1;
          if (staff > curStaves) curStaves = staff;

          const type = sfXmlChildText(ch, 'type') || null;
          const dots = sfXmlChildren(ch, 'dot').length;
          const accText = sfXmlChildText(ch, 'accidental') || null;
          const ties = [];
          for (const t of sfXmlChildren(ch, 'tie')) {
            const tType = t.attrs.type;
            if (tType && !ties.includes(tType)) ties.push(tType);
          }
          for (const notEl of sfXmlChildren(ch, 'notations')) {
            for (const td of sfXmlChildren(notEl, 'tied')) {
              const tType = td.attrs.type;
              if ((tType === 'start' || tType === 'stop') && !ties.includes(tType)) {
                ties.push(tType);
              }
            }
          }

          const tmEl = sfXmlChild(ch, 'time-modification');
          let timeModification = null;
          if (tmEl) {
            timeModification = {
              actualNotes: sfXmlChildNum(tmEl, 'actual-notes') || 3,
              normalNotes: sfXmlChildNum(tmEl, 'normal-notes') || 2,
              normalType: sfXmlChildText(tmEl, 'normal-type') || null
            };
          }

          const lyrics = isRest ? [] : sfXmlChildren(ch, 'lyric').map(sfParseLyricElement);

          const extraParts = [];
          for (const sub of sfXmlChildren(ch)) {
            if (!SF_HANDLED_NOTE_TAGS.has(sub.tag)) {
              extraParts.push(sfSerializeXmlNode(sub));
            }
          }

          if (!isGrace && !isChord) parseCurDivs += durationDivs;
          entries.push(sfMakeEntry({
            id: `p${pi}_m${mi}_e${entryCounter++}`,
            kind: isRest ? 'rest' : 'note',
            partIndex: pi,
            measureIndex: mi,
            voice,
            staff,
            isChord,
            isRest,
            isGrace,
            isCue,
            measureRest,
            step,
            octave,
            alter,
            accidental: isRest ? null : accText,
            durationDivs,
            durationQ: isGrace ? 0 : durationDivs / (curDiv || 1),
            type,
            dots,
            ties,
            lyrics,
            midi,
            soundingMidi,
            spoken,
            notehead: isRest ? null : notehead,
            isUnpitched: !!unpitchedEl,
            timeModification,
            extraXml: extraParts.join('')
          }));
        } else if (tag === 'backup' || tag === 'forward') {
          const durN = sfXmlChildNum(ch, 'duration');
          const durationDivs = isFinite(durN) ? durN : 0;
          const voice = sfXmlChildText(ch, 'voice') || null;
          const staffN = sfXmlChildNum(ch, 'staff');
          const staff = isFinite(staffN) && staffN > 0 ? staffN : null;
          let targetDivs;
          if (tag === 'backup') {
            targetDivs = Math.max(0, parseCurDivs - durationDivs);
            parseCurDivs = targetDivs;
          } else {
            parseCurDivs += durationDivs;
          }
          entries.push({
            id: `p${pi}_m${mi}_e${entryCounter++}`,
            kind: tag,
            partIndex: pi,
            measureIndex: mi,
            durationDivs,
            durationQ: durationDivs / (curDiv || 1),
            targetDivs,
            voice,
            staff,
            onsetQ: 0,
            ...(tag === 'forward' && sfXmlChildText(ch, 'level') === SF_TEACHER_GAP ? { isGap: true } : {}),
            extraXml: ''
          });
        } else {
          let tempoBpm = 0;
          if (tag === 'sound') {
            const bpm = Number(ch.attrs.tempo);
            if (bpm > 0) tempoBpm = bpm;
          } else if (tag === 'direction') {
            const snd = sfXmlFindFirst(ch, 'sound');
            const bpm = snd ? Number(snd.attrs.tempo) : NaN;
            if (bpm > 0) tempoBpm = bpm;
          } else if (tag === 'barline') {
            const rep = sfXmlChild(ch, 'repeat');
            const end = sfXmlChild(ch, 'ending');
            if (rep && rep.attrs.direction === 'forward') repeats.fwd = true;
            if (rep && rep.attrs.direction === 'backward') {
              repeats.back = parseInt(rep.attrs.times || '2', 10) || 2;
            }
            if (end) {
              const nums = (end.attrs.number || '1')
                .split(/[,\s]+/)
                .map(Number)
                .filter(n => n > 0);
              const eType = end.attrs.type || '';
              if (eType === 'start') repeats.ending = nums;
              else if (!repeats.ending && nums.length) repeats.ending = nums;
              if (/stop|discontinue/.test(eType)) repeats.endClose = true;
            }
          }
          entries.push({
            id: `p${pi}_m${mi}_e${entryCounter++}`,
            kind: 'other',
            partIndex: pi,
            measureIndex: mi,
            tag,
            rawXml: sfSerializeXmlNode(ch),
            tempoBpm,
            onsetQ: 0
          });
        }
      }

      const measureObj = {
        index: mi,
        sourceMeasureIndex: mi,
        sourcePartIndex: pi,
        number,
        implicit,
        attrs: measureAttrs,
        divisions: curDiv,
        hasDivisionsAttr,
        key: Object.assign({}, curKey),
        hasKeyAttr,
        time: { beats: curTime.beats, beatType: curTime.beatType, symbol: curTime.symbol || null },
        hasTimeAttr,
        clefs: openingClefs.map(c => Object.assign({}, c)),
        hasClefAttr,
        stavesAttr,
        transposeAttr,
        activeTranspose: Object.assign({}, curTranspose),
        extraAttributesXml: extraAttrChunks.join(''),
        repeats,
        ending: (repeats.ending && repeats.ending.length)
          ? repeats.ending.filter(n => n > 0).sort((a, b) => a - b).join(', ')
          : '',
        tempos: [],
        entries
      };
      sfRecalcMeasureOnsets(measureObj);
      return measureObj;
    });

    return {
      id: partId,
      name: partName,
      staves: curStaves,
      transpose: firstTranspose || { diatonic: 0, chromatic: 0, octaveChange: 0 },
      measures
    };
  });

  const model = {
    version,
    workTitle,
    composer,
    headerXml,
    parts
  };
  const lines = sfReadLineSources(headerXml);
  if (lines) sfApplyLineSources(model, lines);
  if (!opts || !opts.finished) sfRepairScan(model, hints, !!lines);
  return model;
}

// Fixes the usual mistakes in raw scanner output. Only for a fresh scan: a score someone has already
// finished is read exactly as it is ({ finished: true }), or their own corrections would be undone.
// A bar that is only short is left alone and flagged. A missing dot is one of many possible reasons.
function sfRepairScan(model, hints, linesSorted) {
  sfNormalizeMusicalMarkings(model);
  sfNormalizeSpuriousBassOctaveClefs(model);
  if (!linesSorted) sfMergeSplitParts(model);   // sorted singers and instruments aren't joined again
  sfStabilizeKeySignatures(model, hints);
  sfAlignPartSignatures(model);
  sfDedupeChordNotes(model);
  sfAutoFixTuplets(model);
  sfEnsureTupletNotations(model);
  sfStripOverflowForwards(model);
  sfAutoInferTimeSigChanges(model, hints);
  sfStripRedundantTimeAttrs(model);
  sfAutoDropStrayLayerRests(model);
  sfAutoFixOverfullMeasureRests(model);
  _sfPlaceAutoRepairs(model);
  if (hints && hints.pickupMode === 'pickup') sfApplyPickupFix(model, hints.pickupQ || null);
  else if (hints && hints.pickupMode === 'full') sfSetPickupBar(model, false);
}

// Notes which bar each automatic fix is in, by position: printed numbers change with a pickup or an added bar.
function _sfPlaceAutoRepairs(model) {
  for (const r of model.autoRepairs || []) {
    if (Number.isInteger(r.measureIndex)) continue;
    const part = model.parts.find(p => p.name === r.partName) || model.parts[0];
    const at = (part?.measures || []).findIndex(m => String(m.number) === String(r.measureNumber));
    if (at >= 0) r.measureIndex = at;
  }
}

// Keeps the automatic fixes on their own bars when a bar is added (by 1) or taken out (by -1) at `at`.
// A taken-out bar's fixes go with it, or to the bar it was merged into.
function _sfShiftAutoRepairs(model, at, by, mergedInto) {
  if (!Array.isArray(model.autoRepairs)) return;
  model.autoRepairs = model.autoRepairs.flatMap(r => {
    if (!Number.isInteger(r.measureIndex) || r.measureIndex < at) return [r];
    const gone = by < 0 && r.measureIndex === at;
    if (gone && mergedInto === undefined) return [];
    const measureIndex = gone ? mergedInto : r.measureIndex + by;
    return [{ ...r, measureIndex, measureNumber: model.parts[0].measures[measureIndex]?.number || String(measureIndex + 1) }];
  });
}

// ---------- Async .mxl & Auto-Detect Input Loaders
async function sfParseMxl(bufOrUint8, opts) {
  const z = sfUnzipMxlSync(bufOrUint8);
  let rootPath = null;
  if (z['META-INF/container.xml']) {
    const cBytes = await sfInflateEntry(z['META-INF/container.xml']);
    const cDoc = sfParseXml(sfUtf8Decode(cBytes));
    const rf = sfXmlFindFirst(cDoc, 'rootfile');
    if (rf && rf.attrs['full-path']) rootPath = rf.attrs['full-path'];
  }
  if (!rootPath || !z[rootPath]) {
    rootPath = Object.keys(z).find(n => /\.(musicxml|xml)$/i.test(n) && !n.startsWith('META-INF/'));
  }
  if (!rootPath || !z[rootPath]) {
    throw new Error('no MusicXML file found inside .mxl archive');
  }
  const xmlBytes = await sfInflateEntry(z[rootPath]);
  return sfParseMusicXml(sfUtf8Decode(xmlBytes), opts);
}

async function sfParseScoreInput(input, opts) {
  if (typeof input === 'string') return sfParseMusicXml(input, opts);
  if (input && typeof input.arrayBuffer === 'function') {
    input = await input.arrayBuffer();
  }
  const bytes = sfToUint8(input);
  if (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    return sfParseMxl(bytes, opts);
  }
  return sfParseMusicXml(sfUtf8Decode(bytes), opts);
}

// ---------- Export Model -> MusicXML 3.1 & .mxl
//
// How clefs work here: every bar stores the clefs it opens with (measure.clefs), and a change
// partway through a bar is an entry among its notes. Where a new clef is printed at the start of a
// bar is never stored. It is worked out by comparing the bar with the end of the bar before it, so
// emptying, pasting, inserting or deleting bars can't leave later bars in the wrong clef.

// Clef changes partway through a bar, with their position, and where each staff's last note starts.
function sfMidClefSpots(measure) {
  const spots = [], lastStart = {};
  let pos = 0;
  for (const e of measure.entries || []) {
    if (e.kind === 'backup') pos = Math.max(0, pos - (e.durationDivs || 0));
    else if (e.kind === 'forward') pos += e.durationDivs || 0;
    else if (e.kind === 'note' || e.kind === 'rest') {
      if (e.isGrace || e.isChord) continue;
      const staff = e.staff || 1;
      lastStart[staff] = Math.max(lastStart[staff] ?? -1, pos);
      pos += e.durationDivs || 0;
    } else if (e.kind === 'other' && !e.isAttributesSlot) {
      const clefs = (String(e.rawXml || '').match(/<clef\b[^>]*>[\s\S]*?<\/clef>/gi) || []).map(_sfParseClefBlock);
      if (clefs.length) spots.push({ entry: e, clefs, pos });
    }
  }
  return { spots, lastStart };
}

// Clef changes with no note or rest after them on their own staff in this bar. The score renderer
// draws those partway into the next bar, so they are written at the start of that bar instead.
function sfTrailingClefEntries(measure) {
  const { spots, lastStart } = sfMidClefSpots(measure);
  return spots.filter(s => s.clefs.every(c => (lastStart[c.number] ?? -1) < s.pos));
}

// The clefs in force at the end of a bar, after any change partway through it, by staff number.
function sfClefsAtBarEnd(measure, skip) {
  const end = {};
  for (const c of measure.clefs || []) end[c.number || 1] = c;
  for (const e of sfMidClefEntries(measure.entries)) {
    if (skip && skip.has(e)) continue;
    for (const blk of e.rawXml.match(/<clef\b[^>]*>[\s\S]*?<\/clef>/gi)) {
      const c = _sfParseClefBlock(blk);
      end[c.number] = c;
    }
  }
  return end;
}

// The clefs that really change where a bar starts. A piano's other hand is left out when only one changes.
// Pass prevUnwritten for changes in the bar before that aren't written there.
function sfNewClefs(measure, prev, prevUnwritten) {
  if (!Array.isArray(measure.clefs)) return [];
  if (!prev) return measure.clefs;
  const before = sfClefsAtBarEnd(prev, prevUnwritten);
  return measure.clefs.filter(c => !_sfClefsEqual(before[c.number || 1], c));
}

function sfClefXml(c, numbered) {
  const octTag = c.octaveChange ? `<clef-octave-change>${c.octaveChange}</clef-octave-change>` : '';
  return `<clef${numbered || c.number > 1 ? ` number="${c.number || 1}"` : ''}><sign>${sfXmlEscape(c.sign)}</sign><line>${c.line}</line>${octTag}</clef>`;
}

// A bar states its key or meter when it is printed there, and always when it differs from the bar before.
function sfShowsKey(measure, prev) {
  const a = measure.key, b = prev && prev.key;
  return !!a && (measure.hasKeyAttr || !!(b && (a.fifths !== b.fifths || (a.mode || 'major') !== (b.mode || 'major'))));
}

function sfShowsTime(measure, prev) {
  const a = measure.time, b = prev && prev.time;
  return !!a && (measure.hasTimeAttr || !!(b && (a.beats !== b.beats || a.beatType !== b.beatType)));
}

function sfBuildAttributesXml(measure, needDiv, newClefs, prev) {
  const parts = [];
  if (needDiv || measure.hasDivisionsAttr) {
    parts.push(`<divisions>${measure.divisions}</divisions>`);
  }
  if (sfShowsKey(measure, prev)) {
    const modeTag = measure.key.modeGiven && measure.key.mode
      ? `<mode>${sfXmlEscape(measure.key.mode)}</mode>`
      : '';
    parts.push(`<key><fifths>${measure.key.fifths}</fifths>${modeTag}</key>`);
  }
  if (sfShowsTime(measure, prev)) {
    const sym = measure.time.symbol ? ` symbol="${sfXmlAttrEscape(measure.time.symbol)}"` : '';
    parts.push(`<time${sym}><beats>${measure.time.beats}</beats><beat-type>${measure.time.beatType}</beat-type></time>`);
  }
  if (measure.stavesAttr && measure.stavesAttr > 1) {
    parts.push(`<staves>${measure.stavesAttr}</staves>`);
  }
  if (newClefs.length) {
    for (const c of newClefs) parts.push(sfClefXml(c, measure.clefs.length > 1));
  }
  if (measure.transposeAttr) {
    const t = measure.transposeAttr;
    const dia = t.diatonic ? `<diatonic>${t.diatonic}</diatonic>` : '';
    const oct = t.octaveChange ? `<octave-change>${t.octaveChange}</octave-change>` : '';
    parts.push(`<transpose>${dia}<chromatic>${t.chromatic || 0}</chromatic>${oct}</transpose>`);
  }
  if (measure.extraAttributesXml) {
    parts.push(measure.extraAttributesXml);
  }
  if (!parts.length) return '';
  return `<attributes>${parts.join('')}</attributes>`;
}

function sfSyncNotationsTied(extraXml, ties) {
  let xml = String(extraXml || '');
  // Strip any existing <tied .../> or <tied>...</tied>
  xml = xml.replace(/<tied\b[^>]*\/>/g, '').replace(/<tied\b[^>]*>[\s\S]*?<\/tied>/g, '');

  const uniqueTies = [];
  for (const t of ties || []) {
    if ((t === 'stop' || t === 'start') && !uniqueTies.includes(t)) uniqueTies.push(t);
  }
  // MusicXML convention: stop before start when both are present
  uniqueTies.sort((a, b) => (a === b ? 0 : (a === 'stop' ? -1 : 1)));

  if (!uniqueTies.length) {
    // Clean up empty <notations> wrappers left after removing <tied>
    xml = xml.replace(/<notations\b[^>]*>\s*<\/notations>/g, '').replace(/<notations\b[^>]*\/>/g, '');
    return xml;
  }

  const tiedTags = uniqueTies.map(t => `<tied type="${sfXmlAttrEscape(t)}"/>`).join('');
  if (/<notations\b[^>]*\/>/.test(xml)) {
    return xml.replace(/<notations(\b[^>]*)?\/>/, '<notations$1>' + tiedTags + '</notations>');
  }
  if (/<notations\b[^>]*>/.test(xml)) {
    return xml.replace(/<notations(\b[^>]*)>/, '<notations$1>' + tiedTags);
  }
  return xml + `<notations>${tiedTags}</notations>`;
}

function sfSerializeNoteEntry(entry, part) {
  const out = [];
  if (entry.isGrace) out.push('<grace/>');
  if (entry.isCue) out.push('<cue/>');
  if (entry.isChord) out.push('<chord/>');

  if (entry.isRest || entry.kind === 'rest') {
    out.push(entry.measureRest ? '<rest measure="yes"/>' : '<rest/>');
  } else {
    const altTag = (entry.alter !== null && entry.alter !== undefined && entry.alter !== 0)
      ? `<alter>${entry.alter}</alter>`
      : '';
    out.push(`<pitch><step>${sfXmlEscape(entry.step)}</step>${altTag}<octave>${entry.octave}</octave></pitch>`);
  }

  if (!entry.isGrace) {
    out.push(`<duration>${entry.durationDivs}</duration>`);
  }
  if (!entry.isRest && entry.ties && entry.ties.length) {
    const seenTies = [];
    for (const t of entry.ties) {
      if (t && !seenTies.includes(t)) {
        seenTies.push(t);
        out.push(`<tie type="${sfXmlAttrEscape(t)}"/>`);
      }
    }
  }
  if (entry.voice) {
    out.push(`<voice>${sfXmlEscape(entry.voice)}</voice>`);
  }
  if (entry.type) {
    out.push(`<type>${sfXmlEscape(entry.type)}</type>`);
  }
  for (let d = 0; d < (entry.dots || 0); d++) {
    out.push('<dot/>');
  }
  if (!entry.isRest && entry.accidental) {
    out.push(`<accidental>${sfXmlEscape(entry.accidental)}</accidental>`);
  }
  if (entry.timeModification) {
    const tm = entry.timeModification;
    const nt = tm.normalType ? `<normal-type>${sfXmlEscape(tm.normalType)}</normal-type>` : '';
    out.push(`<time-modification><actual-notes>${tm.actualNotes}</actual-notes><normal-notes>${tm.normalNotes}</normal-notes>${nt}</time-modification>`);
  }
  if (part.staves > 1 || (entry.staff && entry.staff > 1)) {
    out.push(`<staff>${entry.staff || 1}</staff>`);
  }
  if (!entry.isRest && (entry.spoken || entry.notehead)) {
    out.push(`<notehead>${sfXmlEscape(entry.notehead || 'x')}</notehead>`);
  }
  const extraOut = entry.isRest ? entry.extraXml : sfSyncNotationsTied(entry.extraXml, entry.ties);
  if (extraOut) {
    out.push(extraOut);
  }
  if (!entry.isRest && Array.isArray(entry.lyrics)) {
    for (const lyr of entry.lyrics) {
      out.push(sfSerializeLyricItem(lyr));
    }
  }
  return `<note>${out.join('')}</note>`;
}

// A scan that sorted singers and instruments onto their own parts says so in the score's header, along
// with any bars whose music was scanned from another part: [[part, first bar, last bar, scanned part], …].
const SF_LINES_FIELD_RE = /<miscellaneous-field name="rehearsal-lines">([^<]*)<\/miscellaneous-field>/;

function sfReadLineSources(headerXml) {
  const found = SF_LINES_FIELD_RE.exec(headerXml || '');
  if (!found) return null;
  try {
    const runs = JSON.parse(found[1]);
    return Array.isArray(runs) ? runs.filter(run => Array.isArray(run) && run.length === 4 && run.every(n => Number.isInteger(n) && n >= 0)) : [];
  } catch { return []; }
}

function sfApplyLineSources(model, runs) {
  for (const [pi, start, end, source] of runs) {
    for (const bar of (model.parts[pi]?.measures || []).slice(start, end + 1)) bar.sourcePartIndex = source;
  }
}

function sfHeaderWithLineSources(model) {
  const header = (model.headerXml || '').replace(/<(identification|miscellaneous)\s*\/>/g, '<$1></$1>');
  const runs = [];
  (model.parts || []).forEach((part, pi) => (part.measures || []).forEach((bar, mi) => {
    const source = bar.sourcePartIndex ?? pi;
    if (source === pi) return;
    const last = runs[runs.length - 1];
    if (last && last[0] === pi && last[2] === mi - 1 && last[3] === source) last[2] = mi;
    else runs.push([pi, mi, mi, source]);
  }));
  const field = `<miscellaneous-field name="rehearsal-lines">${JSON.stringify(runs)}</miscellaneous-field>`;
  if (SF_LINES_FIELD_RE.test(header)) return header.replace(SF_LINES_FIELD_RE, field);
  if (!runs.length || !header.trim()) return model.headerXml;
  if (header.includes('</miscellaneous>')) return header.replace('</miscellaneous>', `${field}</miscellaneous>`);
  const block = `<miscellaneous>${field}</miscellaneous>`;
  if (header.includes('</identification>')) return header.replace('</identification>', `${block}</identification>`);
  return header.replace(/<(defaults|credit|part-list)\b/, `<identification>${block}</identification>\n  <$1`);
}

function sfExportMusicXml(model) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">',
    `<score-partwise version="${sfXmlAttrEscape(model.version || '3.1')}">`
  ];

  const headerXml = sfHeaderWithLineSources(model);
  if (headerXml && headerXml.trim()) {
    lines.push('  ' + headerXml.trim());
  } else {
    if (model.workTitle) {
      lines.push(`  <work><work-title>${sfXmlEscape(model.workTitle)}</work-title></work>`);
    }
    if (model.composer) {
      lines.push(`  <identification><creator type="composer">${sfXmlEscape(model.composer)}</creator></identification>`);
    }
    lines.push('  <part-list>');
    for (const p of model.parts || []) {
      lines.push(`    <score-part id="${sfXmlAttrEscape(p.id)}"><part-name>${sfXmlEscape(p.name)}</part-name></score-part>`);
    }
    lines.push('  </part-list>');
  }

  for (const part of model.parts || []) {
    lines.push(`  <part id="${sfXmlAttrEscape(part.id)}">`);
    let emittedDiv = null;

    const bars = part.measures || [];
    let movedEntries = null;   // clefs at the end of a bar, left for the next bar to announce

    for (let mi = 0; mi < bars.length; mi++) {
      const m = bars[mi];
      let newClefs = sfNewClefs(m, bars[mi - 1], movedEntries);
      movedEntries = new Set(mi + 1 < bars.length ? sfTrailingClefEntries(m).map(t => t.entry) : []);
      let mAttrStr = ` number="${sfXmlAttrEscape(m.number)}"`;
      if (m.implicit) mAttrStr += ' implicit="yes"';
      if (m.attrs) {
        for (const k of Object.keys(m.attrs)) {
          if (k === 'number' || k === 'implicit') continue;
          mAttrStr += ` ${k}="${sfXmlAttrEscape(m.attrs[k])}"`;
        }
      }
      lines.push(`    <measure${mAttrStr}>`);

      const needDiv = emittedDiv === null || m.divisions !== emittedDiv;
      let attrsEmitted = false;
      const slotAt = m.entries.findIndex(e => e.isAttributesSlot);
      const hasSlot = slotAt >= 0;
      // Settings written partway through the bar are too late for the clef it opens with.
      if (hasSlot && newClefs.length && m.entries.slice(0, slotAt).some(e => e.kind !== 'other')) {
        lines.push(`      <attributes>${newClefs.map(c => sfClefXml(c, m.clefs.length > 1)).join('')}</attributes>`);
        newClefs = [];
      }
      if (!hasSlot) {
        const aXml = sfBuildAttributesXml(m, needDiv, newClefs, bars[mi - 1]);
        if (aXml) lines.push('      ' + aXml);
        emittedDiv = m.divisions;
        attrsEmitted = true;
      }

      for (const e of m.entries) {
        if (e.isAttributesSlot) {
          if (!attrsEmitted) {
            const aXml = sfBuildAttributesXml(m, needDiv, newClefs, bars[mi - 1]);
            if (aXml) lines.push('      ' + aXml);
            emittedDiv = m.divisions;
            attrsEmitted = true;
          }
        } else if (e.kind === 'note' || e.kind === 'rest') {
          lines.push('      ' + sfSerializeNoteEntry(e, part));
        } else if (e.kind === 'backup') {
          if (e.durationDivs > 0) {
            lines.push(`      <backup><duration>${e.durationDivs}</duration></backup>`);
          }
        } else if (e.kind === 'forward') {
          const v = e.voice ? `<voice>${sfXmlEscape(e.voice)}</voice>` : '';
          const st = e.staff ? `<staff>${e.staff}</staff>` : '';
          const mark = e.isGap ? `<level>${SF_TEACHER_GAP}</level>` : '';
          lines.push(`      <forward><duration>${e.durationDivs}</duration>${mark}${v}${st}</forward>`);
        } else if (e.rawXml && !movedEntries.has(e)) {
          lines.push('      ' + e.rawXml);
        }
      }

      lines.push('    </measure>');
    }
    lines.push('  </part>');
  }

  lines.push('</score-partwise>');
  return lines.join('\n') + '\n';
}

function sfExportMxl(model) {
  const xmlStr = sfExportMusicXml(model);
  const containerXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<container>',
    '  <rootfiles>',
    '    <rootfile full-path="score.musicxml" media-type="application/vnd.recordare.musicxml+xml"/>',
    '  </rootfiles>',
    '</container>',
    ''
  ].join('\n');

  return sfZipBuildStored([
    { name: 'META-INF/container.xml', data: sfUtf8Encode(containerXml) },
    { name: 'score.musicxml', data: sfUtf8Encode(xmlStr) }
  ]);
}

// ---------- Playback Score Bridge (matches web/score.js spParse / spPerformance)
// Moved to web/scan-playback.js.

// ---------- Lookup & Deep Clone
function sfFindEntry(model, noteId) {
  if (!model || !noteId) return null;
  const parts = model.parts || [];
  for (let pi = 0; pi < parts.length; pi++) {
    const part = parts[pi];
    const measures = part.measures || [];
    for (let mi = 0; mi < measures.length; mi++) {
      const measure = measures[mi];
      const entries = measure.entries || [];
      for (let ei = 0; ei < entries.length; ei++) {
        if (entries[ei].id === noteId) {
          return { part, measure, entry: entries[ei], partIndex: pi, measureIndex: mi, entryIndex: ei };
        }
      }
    }
  }
  return null;
}

function sfCloneModel(model) {
  return JSON.parse(JSON.stringify(model));
}

// ---------- Correction-Only Edit Mutations
function sfPriorActiveAlter(measure, entryIndex, staff, step, octave) {
  const fifths = (measure.key && measure.key.fifths) || 0;
  let active = sfKeyAlterForStep(fifths, step);
  for (let i = 0; i < entryIndex; i++) {
    const e = measure.entries[i];
    if (e.kind === 'note' && !e.isRest && e.staff === staff && e.step === step && e.octave === octave) {
      active = e.alter || 0;
    }
  }
  return active;
}

function sfStripBeams(extraXml) {
  if (!extraXml) return '';
  return extraXml.replace(/<beam\b[^>]*>[\s\S]*?<\/beam>/g, '').replace(/<beam\b[^>]*\/>/g, '');
}

const _SF_BEAM_LEVELS = { eighth: 1, '16th': 2, '32nd': 3, '64th': 4 };

function _sfBeamState(entry) {
  const m = /<beam\b[^>]*\bnumber="1"[^>]*>\s*(begin|continue|end)\s*<\/beam>/i.exec(String((entry && entry.extraXml) || ''));
  return m ? m[1].toLowerCase() : null;
}

// Beam tags for each note of one group, including the short stubs a lone 16th gets.
function _sfBeamTags(levels) {
  return levels.map((level, i) => {
    let xml = '';
    for (let n = 1; n <= level; n++) {
      const left = i > 0 && levels[i - 1] >= n;
      const right = i < levels.length - 1 && levels[i + 1] >= n;
      const state = left && right ? 'continue' : right ? 'begin' : left ? 'end' : (i > 0 ? 'backward hook' : 'forward hook');
      xml += `<beam number="${n}">${state}</beam>`;
    }
    return xml;
  });
}

// A changed, added or removed note leaves its old neighbors holding half a beam, which draws
// a beam across notes that also have flags. Redo the beams for the beats it touches, one group
// per beat, and leave the rest of the bar as printed.
function sfRebeamAround(measure, entry) {
  if (!measure || !entry) return;
  const voice = String(entry.voice || '1');
  const staff = entry.staff || 1;
  const leads = measure.entries.filter(e => (e.kind === 'note' || e.kind === 'rest') && !e.isChord && !e.isGrace &&
    !e.isCue && String(e.voice || '1') === voice && (e.staff || 1) === staff);
  const at = leads.findIndex(e => e === entry || (entry.isChord && Math.abs((e.onsetQ || 0) - (entry.onsetQ || 0)) < 1e-6));
  if (at < 0) return;
  const beats = (measure.time && measure.time.beats) || 4;
  const beatType = (measure.time && measure.time.beatType) || 4;
  const beatQ = beatType >= 8 && beats % 3 === 0 ? 12 / beatType : 1;
  const beatOf = e => Math.floor((e.onsetQ || 0) / beatQ + 1e-6);

  let from = at;
  let to = at;
  for (let grew = true; grew;) {
    grew = false;
    const before = leads[from - 1];
    const after = leads[to + 1];
    if (before && (beatOf(before) === beatOf(leads[from]) || ['begin', 'continue'].includes(_sfBeamState(before)))) {
      from--;
      grew = true;
    }
    if (after && (beatOf(after) === beatOf(leads[to]) || ['continue', 'end'].includes(_sfBeamState(after)))) {
      to++;
      grew = true;
    }
  }

  let group = [];
  const flush = () => {
    if (group.length > 1) {
      const tags = _sfBeamTags(group.map(e => _SF_BEAM_LEVELS[e.type]));
      group.forEach((e, i) => {
        const xml = e.extraXml || '';
        const pos = xml.search(/<(?:notations|lyric)\b/i);
        e.extraXml = pos >= 0 ? xml.slice(0, pos) + tags[i] + xml.slice(pos) : xml + tags[i];
      });
    }
    group = [];
  };
  for (const e of leads.slice(from, to + 1)) {
    for (const g of sfCollectChordGroup(measure, measure.entries.indexOf(e))) g.extraXml = sfStripBeams(g.extraXml);
    const beamable = e.kind === 'note' && !e.isRest && _SF_BEAM_LEVELS[e.type];
    if (group.length && (!beamable || beatOf(group[0]) !== beatOf(e))) flush();
    if (beamable) group.push(e);
  }
  flush();
}

function sfStripRestIncompatibleXml(extraXml) {
  if (!extraXml) return '';
  return sfStripBeams(extraXml)
    .replace(/<stem\b[^>]*>[\s\S]*?<\/stem>/g, '')
    .replace(/<stem\b[^>]*\/>/g, '')
    .replace(/<notehead\b[^>]*>[\s\S]*?<\/notehead>/g, '')
    .replace(/<tied\b[^>]*\/>/g, '');
}

function sfSpellMidi(targetMidi, fifths, preferFlat) {
  const pc = ((targetMidi % 12) + 12) % 12;
  const oct = Math.floor(targetMidi / 12) - 1;
  // 1. Prefer a spelling already diatonic to the key signature
  for (const step of SF_STEPS) {
    const ka = sfKeyAlterForStep(fifths, step);
    const candidateMidi = (oct + 1) * 12 + SF_PC[step] + ka;
    if (candidateMidi === targetMidi) {
      return { step, octave: oct, alter: ka };
    }
    // Check octave boundary (B# / Cb)
    if (candidateMidi + 12 === targetMidi) return { step, octave: oct + 1, alter: ka };
    if (candidateMidi - 12 === targetMidi) return { step, octave: oct - 1, alter: ka };
  }
  // 2. Natural pitch class if exact match
  for (const step of SF_STEPS) {
    if (SF_PC[step] === pc) {
      return { step, octave: oct, alter: 0 };
    }
  }
  // 3. Chromatic pitch: respect flat vs sharp key or motion direction
  const useFlat = fifths < 0 ? true : (fifths > 0 ? false : !!preferFlat);
  const sharpMap = { 1: ['C', 1], 3: ['D', 1], 6: ['F', 1], 8: ['G', 1], 10: ['A', 1] };
  const flatMap = { 1: ['D', -1], 3: ['E', -1], 6: ['G', -1], 8: ['A', -1], 10: ['B', -1] };
  const pair = (useFlat ? flatMap : sharpMap)[pc];
  return { step: pair[0], octave: oct, alter: pair[1] };
}

function sfSameWrittenPitch(a, b) {
  if (!a || !b || a.isRest || b.isRest) return false;
  return a.step === b.step &&
    a.octave === b.octave &&
    (Number(a.alter) || 0) === (Number(b.alter) || 0);
}

function sfRemoveTieType(entry, tieType) {
  if (!entry) return;
  if (Array.isArray(entry.ties)) {
    entry.ties = entry.ties.filter(t => t !== tieType);
  } else {
    entry.ties = [];
  }
  entry.extraXml = sfSyncNotationsTied(entry.extraXml, entry.ties);
}

function sfAddTieType(entry, tieType) {
  if (!entry) return;
  if (!Array.isArray(entry.ties)) entry.ties = [];
  if (!entry.ties.includes(tieType)) entry.ties.push(tieType);
  entry.extraXml = sfSyncNotationsTied(entry.extraXml, entry.ties);
}

function sfFindPrevTiePartner(model, found) {
  if (!found || !found.entry) return null;
  const { part, measureIndex, entryIndex, entry } = found;
  const voice = entry.voice || '1';
  const staff = entry.staff || 1;
  const curOnsetQ = entry.onsetQ;
  const minMi = Math.max(0, measureIndex - 1);

  const searchMeasure = (mi, matchVoice) => {
    const m = part.measures[mi];
    if (!m) return { found: null, blocked: false, onsetQ: null };
    const startEi = (mi === measureIndex) ? entryIndex - 1 : m.entries.length - 1;
    let targetOnsetQ = null;

    for (let ei = startEi; ei >= 0; ei--) {
      const e = m.entries[ei];
      if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace) continue;
      if ((e.staff || 1) !== staff) continue;
      if (matchVoice && (e.voice || '1') !== voice) continue;
      if (mi === measureIndex && Math.abs(e.onsetQ - curOnsetQ) < 1e-6) continue;
      if (e.kind === 'rest' || e.isRest) {
        if (matchVoice) return { found: null, blocked: true, onsetQ: e.onsetQ };
        continue;
      }
      if (targetOnsetQ === null) targetOnsetQ = e.onsetQ;
      else if (Math.abs(e.onsetQ - targetOnsetQ) > 1e-6) return { found: null, blocked: true, onsetQ: targetOnsetQ };
      if (sfSameWrittenPitch(e, entry) && Array.isArray(e.ties) && e.ties.includes('start')) {
        return { found: e, blocked: true, onsetQ: targetOnsetQ };
      }
    }
    return { found: null, blocked: targetOnsetQ !== null, onsetQ: targetOnsetQ };
  };

  for (let mi = measureIndex; mi >= minMi; mi--) {
    const sameV = searchMeasure(mi, true);
    const sameS = searchMeasure(mi, false);
    if (mi < measureIndex && sameS.onsetQ !== null && (sameV.onsetQ === null || sameS.onsetQ > sameV.onsetQ + 1e-6)) {
      if (sameS.found) return sameS.found;
      if (sameS.blocked) return null;
    }
    if (sameV.found) return sameV.found;
    if (sameV.blocked) return null;
    if (sameS.found) return sameS.found;
    if (sameS.blocked) return null;
  }
  return null;
}

function sfCanTiePrev(model, noteId) {
  const found = sfFindEntry(model, noteId);
  if (!found) return { canTie: false, isTied: false, prevId: null };
  const { part, measureIndex, entryIndex, entry } = found;
  if (entry.kind !== 'note' || entry.isRest || entry.isGrace || !entry.step || !isFinite(entry.octave)) {
    return { canTie: false, isTied: false, prevId: null };
  }
  const isTied = Array.isArray(entry.ties) && entry.ties.includes('stop');
  const voice = entry.voice || '1';
  const staff = entry.staff || 1;
  const curOnsetQ = entry.onsetQ;
  const minMi = Math.max(0, measureIndex - 1);

  const searchMeasure = (mi, matchVoice) => {
    const m = part.measures[mi];
    if (!m) return { hit: null, blocked: false, onsetQ: null };
    const startEi = (mi === measureIndex) ? entryIndex - 1 : m.entries.length - 1;
    let targetOnsetQ = null;

    for (let ei = startEi; ei >= 0; ei--) {
      const e = m.entries[ei];
      if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace) continue;
      if ((e.staff || 1) !== staff) continue;
      if (matchVoice && (e.voice || '1') !== voice) continue;
      if (mi === measureIndex && Math.abs(e.onsetQ - curOnsetQ) < 1e-6) continue;
      if (e.kind === 'rest' || e.isRest) {
        if (matchVoice) return { hit: null, blocked: true, onsetQ: e.onsetQ };
        continue;
      }
      if (targetOnsetQ === null) targetOnsetQ = e.onsetQ;
      else if (Math.abs(e.onsetQ - targetOnsetQ) > 1e-6) return { hit: null, blocked: true, onsetQ: targetOnsetQ };
      if (sfSameWrittenPitch(e, entry)) {
        return { hit: { canTie: true, isTied, prevId: e.id }, blocked: true, onsetQ: targetOnsetQ };
      }
    }
    return { hit: null, blocked: targetOnsetQ !== null, onsetQ: targetOnsetQ };
  };

  for (let mi = measureIndex; mi >= minMi; mi--) {
    const sameV = searchMeasure(mi, true);
    const sameS = searchMeasure(mi, false);
    if (mi < measureIndex && sameS.onsetQ !== null && (sameV.onsetQ === null || sameS.onsetQ > sameV.onsetQ + 1e-6)) {
      if (sameS.hit) return sameS.hit;
      if (sameS.blocked) return { canTie: false, isTied, prevId: null };
    }
    if (sameV.hit) return sameV.hit;
    if (sameV.blocked) return { canTie: false, isTied, prevId: null };
    if (sameS.hit) return sameS.hit;
    if (sameS.blocked) return { canTie: false, isTied, prevId: null };
  }
  return { canTie: false, isTied, prevId: null };
}

function sfCanTieNext(model, noteId) {
  const found = sfFindEntry(model, noteId);
  if (!found) return { canTie: false, isTied: false, nextId: null };
  const { part, measureIndex, entryIndex, entry } = found;
  if (entry.kind !== 'note' || entry.isRest || entry.isGrace || !entry.step || !isFinite(entry.octave)) {
    return { canTie: false, isTied: false, nextId: null };
  }
  const isTied = Array.isArray(entry.ties) && entry.ties.includes('start');
  const voice = entry.voice || '1';
  const staff = entry.staff || 1;
  const curOnsetQ = entry.onsetQ;
  const maxMi = Math.min(part.measures.length - 1, measureIndex + 1);

  const searchMeasure = (mi, matchVoice) => {
    const m = part.measures[mi];
    if (!m) return { hit: null, blocked: false };
    const startEi = (mi === measureIndex) ? entryIndex + 1 : 0;
    let targetOnsetQ = null;

    for (let ei = startEi; ei < m.entries.length; ei++) {
      const e = m.entries[ei];
      if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace) continue;
      if ((e.staff || 1) !== staff) continue;
      if (matchVoice && (e.voice || '1') !== voice) continue;
      if (mi === measureIndex && Math.abs(e.onsetQ - curOnsetQ) < 1e-6) continue;
      if (e.kind === 'rest' || e.isRest) {
        if (matchVoice) return { hit: null, blocked: true };
        continue;
      }
      if (targetOnsetQ === null) targetOnsetQ = e.onsetQ;
      else if (Math.abs(e.onsetQ - targetOnsetQ) > 1e-6) {
        return { hit: null, blocked: true };
      }
      if (sfSameWrittenPitch(entry, e)) {
        return { hit: { canTie: true, isTied, nextId: e.id }, blocked: true };
      }
    }
    return { hit: null, blocked: targetOnsetQ !== null };
  };

  for (let mi = measureIndex; mi <= maxMi; mi++) {
    const sameV = searchMeasure(mi, true);
    if (sameV.hit) return sameV.hit;
    if (sameV.blocked) return { canTie: false, isTied, nextId: null };
    const sameS = searchMeasure(mi, false);
    if (sameS.hit) return sameS.hit;
    if (sameS.blocked) return { canTie: false, isTied, nextId: null };
  }
  return { canTie: false, isTied, nextId: null };
}

function sfToggleTie(model, noteId) {
  const found = sfFindEntry(model, noteId);
  if (!found) return { ok: false, changed: false, tied: false, entry: null, nextEntry: null };
  const { entry } = found;
  if (entry.kind !== 'note' || entry.isRest || entry.isGrace || !entry.step || !isFinite(entry.octave)) {
    return { ok: false, changed: false, tied: false, entry: null, nextEntry: null };
  }

  const info = sfCanTieNext(model, noteId);
  const nextFound = info.nextId ? sfFindEntry(model, info.nextId) : null;
  const nextEntry = nextFound ? nextFound.entry : null;

  if (Array.isArray(entry.ties) && entry.ties.includes('start')) {
    sfRemoveTieType(entry, 'start');
    if (nextEntry) sfRemoveTieType(nextEntry, 'stop');
    return { ok: true, changed: true, tied: false, entry, nextEntry };
  }

  if (info.canTie && nextEntry) {
    sfAddTieType(entry, 'start');
    sfAddTieType(nextEntry, 'stop');
    return { ok: true, changed: true, tied: true, entry, nextEntry };
  }

  // Fallback when user clicked the second note of a tie pair: untie or tie backward
  if (Array.isArray(entry.ties) && entry.ties.includes('stop')) {
    const prevEntry = sfFindPrevTiePartner(model, found);
    sfRemoveTieType(entry, 'stop');
    if (prevEntry) sfRemoveTieType(prevEntry, 'start');
    return { ok: true, changed: true, tied: false, entry: prevEntry || entry, nextEntry: prevEntry ? entry : null };
  }

  const prevInfo = sfCanTiePrev(model, noteId);
  const prevFound = prevInfo.prevId ? sfFindEntry(model, prevInfo.prevId) : null;
  const prevEntry = prevFound ? prevFound.entry : null;
  if (prevInfo.canTie && prevEntry) {
    sfAddTieType(prevEntry, 'start');
    sfAddTieType(entry, 'stop');
    return { ok: true, changed: true, tied: true, entry: prevEntry, nextEntry: entry };
  }

  return { ok: false, changed: false, tied: false, entry, nextEntry: null };
}

function sfRemoveTie(model, startNoteId) {
  const found = sfFindEntry(model, startNoteId);
  if (!found) return { ok: false, changed: false, entry: null, nextEntry: null };
  const { entry } = found;
  if (entry.kind !== 'note' || entry.isRest) {
    return { ok: false, changed: false, entry: null, nextEntry: null };
  }

  const ties = Array.isArray(entry.ties) ? entry.ties : [];
  if (ties.includes('start')) {
    const info = sfCanTieNext(model, startNoteId);
    const nextFound = info.nextId ? sfFindEntry(model, info.nextId) : null;
    const nextEntry = nextFound ? nextFound.entry : null;
    sfRemoveTieType(entry, 'start');
    if (nextEntry) sfRemoveTieType(nextEntry, 'stop');
    return { ok: true, changed: true, entry, nextEntry };
  }

  if (ties.includes('stop')) {
    const prevEntry = sfFindPrevTiePartner(model, found);
    sfRemoveTieType(entry, 'stop');
    if (prevEntry) sfRemoveTieType(prevEntry, 'start');
    return { ok: true, changed: true, entry: prevEntry || entry, nextEntry: prevEntry ? entry : null };
  }

  return { ok: true, changed: false, entry, nextEntry: null };
}

function sfSnapshotTiePartners(model, found) {
  const entry = found && found.entry;
  if (!entry || entry.kind !== 'note' || entry.isRest) return { nextPartner: null, prevPartner: null };
  const nextInfo = (Array.isArray(entry.ties) && entry.ties.includes('start'))
    ? sfCanTieNext(model, entry.id)
    : null;
  const nextPartner = (nextInfo && nextInfo.nextId) ? sfFindEntry(model, nextInfo.nextId).entry : null;
  const prevPartner = (Array.isArray(entry.ties) && entry.ties.includes('stop'))
    ? sfFindPrevTiePartner(model, found)
    : null;
  return { nextPartner, prevPartner };
}

function sfBreakInvalidTiesAfterPitchChange(entry, partners) {
  if (partners.nextPartner && !sfSameWrittenPitch(entry, partners.nextPartner)) {
    sfRemoveTieType(entry, 'start');
    sfRemoveTieType(partners.nextPartner, 'stop');
  }
  if (partners.prevPartner && !sfSameWrittenPitch(partners.prevPartner, entry)) {
    sfRemoveTieType(entry, 'stop');
    sfRemoveTieType(partners.prevPartner, 'start');
  }
}

function sfEditPitchDiatonic(model, noteId, deltaSteps) {
  const found = sfFindEntry(model, noteId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { part, measure, entry, entryIndex } = found;
  if (entry.kind !== 'note' || entry.isRest || !entry.step || !isFinite(entry.octave)) {
    return { ok: false, changed: false, entry: null };
  }
  const delta = Math.trunc(Number(deltaSteps) || 0);
  if (delta === 0) return { ok: true, changed: false, entry };

  const curIdx = entry.octave * 7 + SF_STEPS.indexOf(entry.step);
  const minIdx = 0 * 7 + 0;  // C0
  const maxIdx = 9 * 7 + 4;  // G9
  const nextIdx = Math.max(minIdx, Math.min(maxIdx, curIdx + delta));
  if (nextIdx === curIdx) return { ok: true, changed: false, entry };

  const partners = sfSnapshotTiePartners(model, found);
  const newOctave = Math.floor(nextIdx / 7);
  const newStep = SF_STEPS[((nextIdx % 7) + 7) % 7];
  const fifths = (measure.key && measure.key.fifths) || 0;
  const newAlter = sfKeyAlterForStep(fifths, newStep);
  const priorAlter = sfPriorActiveAlter(measure, entryIndex, entry.staff, newStep, newOctave);

  entry.step = newStep;
  entry.octave = newOctave;
  entry.alter = newAlter;
  entry.accidental = (newAlter !== priorAlter) ? sfAlterToAccidental(newAlter) : null;
  entry.midi = sfPitchToMidi(entry.step, entry.octave, entry.alter);
  const tr = measure.activeTranspose || part.transpose;
  entry.soundingMidi = entry.midi !== null ? entry.midi + sfTransposeSemis(tr) : null;
  sfBreakInvalidTiesAfterPitchChange(entry, partners);

  return { ok: true, changed: true, entry };
}

function sfEditPitchSemitone(model, noteId, deltaSemis) {
  const found = sfFindEntry(model, noteId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { part, measure, entry, entryIndex } = found;
  if (entry.kind !== 'note' || entry.isRest || entry.midi === null || entry.midi === undefined) {
    return { ok: false, changed: false, entry: null };
  }
  const delta = Math.trunc(Number(deltaSemis) || 0);
  if (delta === 0) return { ok: true, changed: false, entry };

  const targetMidi = Math.max(12, Math.min(127, entry.midi + delta));
  if (targetMidi === entry.midi) return { ok: true, changed: false, entry };

  const partners = sfSnapshotTiePartners(model, found);
  const fifths = (measure.key && measure.key.fifths) || 0;
  const spelled = sfSpellMidi(targetMidi, fifths, delta < 0);
  const priorAlter = sfPriorActiveAlter(measure, entryIndex, entry.staff, spelled.step, spelled.octave);

  entry.step = spelled.step;
  entry.octave = spelled.octave;
  entry.alter = spelled.alter;
  entry.accidental = (spelled.alter !== priorAlter) ? sfAlterToAccidental(spelled.alter) : null;
  entry.midi = targetMidi;
  const tr = measure.activeTranspose || part.transpose;
  entry.soundingMidi = targetMidi + sfTransposeSemis(tr);
  sfBreakInvalidTiesAfterPitchChange(entry, partners);

  return { ok: true, changed: true, entry };
}

function sfInferBaseTypeFromQ(durationQ, dots) {
  const baseQ = dots > 0 ? durationQ / 1.5 : durationQ;
  let bestType = 'quarter';
  let bestDiff = Infinity;
  for (const t of Object.keys(SF_TYPE_TO_Q)) {
    const diff = Math.abs(SF_TYPE_TO_Q[t] - baseQ);
    if (diff < bestDiff) { bestDiff = diff; bestType = t; }
  }
  return bestType;
}

function sfCollectChordGroup(measure, entryIndex) {
  const entry = measure.entries[entryIndex];
  if (!entry || (entry.kind !== 'note' && entry.kind !== 'rest')) return [];
  // Find chord base index
  let baseIdx = entryIndex;
  if (entry.isChord) {
    for (let i = entryIndex - 1; i >= 0; i--) {
      const prev = measure.entries[i];
      if ((prev.kind === 'note' || prev.kind === 'rest') && prev.voice === entry.voice && !prev.isGrace) {
        baseIdx = i;
        if (!prev.isChord) break;
      }
    }
  }
  const group = [measure.entries[baseIdx]];
  for (let i = baseIdx + 1; i < measure.entries.length; i++) {
    const nxt = measure.entries[i];
    if (nxt.kind === 'note' && nxt.voice === entry.voice && !nxt.isGrace) {
      if (nxt.isChord) group.push(nxt);
      else break;
    } else if (nxt.kind === 'rest' && nxt.voice === entry.voice) {
      break;
    } else if (nxt.kind === 'backup' || nxt.kind === 'forward') {
      break;
    }
  }
  return group;
}

function sfEditDuration(model, noteId, baseType, dotted) {
  const found = sfFindEntry(model, noteId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { measure, entry, entryIndex } = found;
  if ((entry.kind !== 'note' && entry.kind !== 'rest') || entry.isGrace) {
    return { ok: false, changed: false, entry: null };
  }
  const baseQ = SF_TYPE_TO_Q[baseType];
  if (!baseQ) return { ok: false, changed: false, entry: null };

  const dots = dotted ? 1 : 0;
  const newQ = baseQ * (dots ? 1.5 : 1);
  const den = (SF_TYPE_TO_DEN[baseType] || 1) * (dots ? 2 : 1);

  // Rescale measure divisions cleanly if newQ * measure.divisions is not an integer
  const rawDivs = newQ * measure.divisions;
  if (Math.abs(rawDivs - Math.round(rawDivs)) > 1e-6) {
    const nextDivs = sfLcm(measure.divisions, den);
    const scale = nextDivs / measure.divisions;
    measure.divisions = nextDivs;
    for (const e of measure.entries) {
      if (e.kind === 'note' || e.kind === 'rest' || e.kind === 'backup' || e.kind === 'forward') {
        e.durationDivs = Math.round((e.durationDivs || 0) * scale);
        if (e.kind === 'backup' && typeof e.targetDivs === 'number' && isFinite(e.targetDivs)) {
          e.targetDivs = Math.round(e.targetDivs * scale);
        }
      }
    }
  }

  const newDurationDivs = Math.round(newQ * measure.divisions);
  const group = sfCollectChordGroup(measure, entryIndex);
  let changed = false;
  for (const g of group) {
    if (g.durationDivs !== newDurationDivs || g.type !== baseType || g.dots !== dots || g.measureRest) {
      changed = true;
    }
    g.durationDivs = newDurationDivs;
    g.durationQ = newQ;
    g.type = baseType;
    g.dots = dots;
    g.measureRest = false;
    g.timeModification = null;
    g.extraXml = sfStripBeams(g.extraXml);
  }

  sfRecalcMeasureOnsets(measure);
  if (changed) sfRebeamAround(measure, entry);
  return { ok: true, changed, entry };
}

function sfToggleDot(model, noteId) {
  const found = sfFindEntry(model, noteId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { entry } = found;
  if ((entry.kind !== 'note' && entry.kind !== 'rest') || entry.isGrace) {
    return { ok: false, changed: false, entry: null };
  }
  const baseType = entry.type || sfInferBaseTypeFromQ(entry.durationQ, entry.dots);
  const nextDotted = !(entry.dots > 0);
  return sfEditDuration(model, noteId, baseType, nextDotted);
}

function _sfTransferChordHeadProps(oldHead, newHead, chordGroup) {
  newHead.isChord = false;
  const tmCopy = oldHead.timeModification ? { ...oldHead.timeModification } : null;
  for (const g of chordGroup) {
    if (!g || g === oldHead) continue;
    if (oldHead.durationDivs != null) g.durationDivs = oldHead.durationDivs;
    if (oldHead.durationQ != null) g.durationQ = oldHead.durationQ;
    if (oldHead.type != null) g.type = oldHead.type;
    if (oldHead.dots != null) g.dots = oldHead.dots;
    g.timeModification = tmCopy ? { ...tmCopy } : null;
    if (oldHead.onsetQ != null) g.onsetQ = oldHead.onsetQ;
  }
  const oldXml = String(oldHead.extraXml || '');
  const tupletTags = oldXml.match(/<tuplet\b[^>]*\/>|<tuplet\b[^>]*>[\s\S]*?<\/tuplet>/g) || [];
  let newXml = String(newHead.extraXml || '');
  const beamTags = oldXml.match(/<beam\b[^>]*>[\s\S]*?<\/beam>/g) || [];
  if (beamTags.length && !/<beam\b/i.test(newXml)) {
    const beamStr = beamTags.join('');
    const insertBefore = newXml.search(/<(?:notations|tied|slur|lyric)\b/i);
    newXml = insertBefore >= 0
      ? newXml.slice(0, insertBefore) + beamStr + newXml.slice(insertBefore)
      : beamStr + newXml;
  }
  if (tupletTags.length) {
    newXml = newXml.replace(/<tuplet\b[^>]*\/>|<tuplet\b[^>]*>[\s\S]*?<\/tuplet>/g, '').replace(/<notations>\s*<\/notations>/g, '');
    const joined = tupletTags.join('');
    if (/<notations\b[^>]*\/>/.test(newXml)) newXml = newXml.replace(/<notations(\b[^>]*)?\/>/, `<notations$1>${joined}</notations>`);
    else if (/<\/notations>/.test(newXml)) newXml = newXml.replace(/<\/notations>/, `${joined}</notations>`);
    else newXml += `<notations>${joined}</notations>`;
  }
  newHead.extraXml = newXml;
  if (Array.isArray(oldHead.lyrics) && oldHead.lyrics.length && !(Array.isArray(newHead.lyrics) && newHead.lyrics.length)) {
    newHead.lyrics = oldHead.lyrics.map(l => ({ ...l }));
  }
}

function sfDeleteOrMakeRest(model, noteId, mode) {
  const found = sfFindEntry(model, noteId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { measure, entry, entryIndex } = found;
  if (entry.kind !== 'note' && entry.kind !== 'rest') {
    return { ok: false, changed: false, entry: null };
  }
  const action = mode === 'delete' || mode === 'gap' ? mode : 'rest';

  if (action === 'rest') {
    if (entry.isRest && entry.kind === 'rest') {
      return { ok: true, changed: false, entry };
    }
    // Check if part of a multi-note chord
    const group = sfCollectChordGroup(measure, entryIndex);
    if (group.length > 1) {
      // Removing a single tone from a chord keeps remaining chord tones valid
      return sfDeleteOrMakeRest(model, noteId, 'delete');
    }
    const partners = sfSnapshotTiePartners(model, found);
    if (partners.nextPartner) sfRemoveTieType(partners.nextPartner, 'stop');
    if (partners.prevPartner) sfRemoveTieType(partners.prevPartner, 'start');
    entry.kind = 'rest';
    entry.isRest = true;
    entry.isChord = false;
    entry.step = null;
    entry.octave = null;
    entry.alter = null;
    entry.accidental = null;
    entry.midi = null;
    entry.soundingMidi = null;
    entry.ties = [];
    entry.lyrics = [];
    entry.extraXml = sfStripRestIncompatibleXml(entry.extraXml);
    sfRecalcMeasureOnsets(measure);
    sfRebeamAround(measure, entry);
    return { ok: true, changed: true, entry };
  }

  const loneNote = !entry.isGrace && !entry.isChord && sfCollectChordGroup(measure, entryIndex).length === 1;
  const leaveGap = action === 'gap' && !entry.isGrace && entry.durationDivs > 0 &&
    sfCollectChordGroup(measure, entryIndex).length === 1;
  // Delete note/rest; if deleting base note of a chord, promote the next chord tone
  // and preserve rhythmic/tuplet/beam/lyric metadata on the surviving chord stack.
  const partners = sfSnapshotTiePartners(model, found);
  if (partners.nextPartner) sfRemoveTieType(partners.nextPartner, 'stop');
  if (partners.prevPartner) sfRemoveTieType(partners.prevPartner, 'start');
  if (!entry.isChord) {
    const chordGroup = sfCollectChordGroup(measure, entryIndex);
    for (let i = entryIndex + 1; i < measure.entries.length; i++) {
      const nxt = measure.entries[i];
      if (nxt.kind === 'backup' || nxt.kind === 'forward') break;
      if ((nxt.kind === 'note' || nxt.kind === 'rest') && nxt.voice === entry.voice && !nxt.isGrace) {
        if (nxt.isChord) _sfTransferChordHeadProps(entry, nxt, chordGroup);
        break;
      }
    }
  }
  if (leaveGap) {
    measure.entries[entryIndex] = sfMakeEntry({
      id: entry.id, kind: 'forward', partIndex: entry.partIndex, measureIndex: entry.measureIndex,
      voice: entry.voice || '1', staff: entry.staff || 1, durationDivs: entry.durationDivs,
      isGap: true
    });
  } else {
    measure.entries.splice(entryIndex, 1);
  }
  sfRecalcMeasureOnsets(measure);
  if (loneNote) {
    const sameVoice = e => e.kind === 'note' && !e.isGrace && !e.isChord &&
      (e.voice || '1') === (entry.voice || '1') && (e.staff || 1) === (entry.staff || 1);
    sfRebeamAround(measure, measure.entries.slice(0, entryIndex).reverse().find(sameVoice));
    sfRebeamAround(measure, measure.entries.slice(entryIndex).find(sameVoice));
  }
  return { ok: true, changed: true, entry: null };
}

function sfToggleAccidental(model, noteId, targetAcc) {
  const found = sfFindEntry(model, noteId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { part, measure, entry } = found;
  if (entry.kind !== 'note' || entry.isRest || !entry.step || !isFinite(entry.octave)) {
    return { ok: false, changed: false, entry: null };
  }

  let acc = targetAcc || 'cycle';
  if (acc === 'cycle') {
    const order = ['none', 'sharp', 'flat', 'natural'];
    const cur = entry.accidental || 'none';
    const idx = order.indexOf(cur);
    acc = order[(idx + 1) % order.length];
  }

  const fifths = (measure.key && measure.key.fifths) || 0;
  let newAlter;
  let newAccidental;
  if (acc === 'none') {
    newAlter = sfKeyAlterForStep(fifths, entry.step);
    newAccidental = null;
  } else if (SF_ACC_TO_ALTER[acc] !== undefined) {
    newAlter = SF_ACC_TO_ALTER[acc];
    newAccidental = acc;
  } else {
    return { ok: false, changed: false, entry: null };
  }

  const partners = sfSnapshotTiePartners(model, found);
  const changed = (entry.alter !== newAlter) || (entry.accidental !== newAccidental);
  entry.alter = newAlter;
  entry.accidental = newAccidental;
  entry.midi = sfPitchToMidi(entry.step, entry.octave, entry.alter);
  const tr = measure.activeTranspose || part.transpose;
  entry.soundingMidi = entry.midi !== null ? entry.midi + sfTransposeSemis(tr) : null;
  if (changed) sfBreakInvalidTiesAfterPitchChange(entry, partners);

  return { ok: true, changed, entry };
}

// ---------- Undo / Redo Session Stack
class SfHistory {
  constructor(initialModel, maxSteps) {
    this.maxSteps = (typeof maxSteps === 'number' && maxSteps > 0) ? Math.floor(maxSteps) : 100;
    this._stack = [{ label: 'Initial', model: sfCloneModel(initialModel) }];
    this._index = 0;
  }

  push(label, nextModel) {
    this._stack.length = this._index + 1;
    this._stack.push({ label: String(label || 'Edit'), model: sfCloneModel(nextModel) });
    while (this._stack.length > this.maxSteps + 1) {
      this._stack.shift();
    }
    this._index = this._stack.length - 1;
    return this.current();
  }

  canUndo() {
    return this._index > 0;
  }

  canRedo() {
    return this._index < this._stack.length - 1;
  }

  undo() {
    if (!this.canUndo()) return null;
    this._index--;
    return this.current();
  }

  redo() {
    if (!this.canRedo()) return null;
    this._index++;
    return this.current();
  }

  current() {
    return sfCloneModel(this._stack[this._index].model);
  }

  undoLabel() {
    return this.canUndo() ? this._stack[this._index].label : null;
  }

  redoLabel() {
    return this.canRedo() ? this._stack[this._index + 1].label : null;
  }

  get length() {
    return this._stack.length;
  }

  get stack() {
    return this._stack;
  }

  get index() {
    return this._index;
  }
}

// ---------- OSMD Tap-to-Model Mapper
// Moved to web/scan-tap-map.js.

// ---------- Lyrics, Text Directions & Navigation
function sfParseExtraWrap(extraXml) {
  if (!extraXml || !extraXml.trim()) return [];
  const doc = sfParseXml('<sf-wrap>' + extraXml + '</sf-wrap>');
  return doc.children || [];
}

// Check the note sequence before using its position to address an editable note.
function sfCollectMatchedLyrics(model, submittedXml, matchedXml) {
  const notesIn = xml => sfXmlChildren(sfParseXml(xml), 'part').map(part => ({
    id: part.attrs.id,
    bars: sfXmlChildren(part, 'measure').map(bar => sfXmlChildren(bar, 'note'))
  }));
  const noteSignature = note => sfSerializeXmlNode({
    ...note,
    children: note.children.filter(child => child.tag !== 'lyric' &&
      (child.type !== 'text' || child.text.trim()))
  });
  const submitted = notesIn(submittedXml);
  const matched = notesIn(matchedXml);
  if (submitted.length !== matched.length || submitted.length !== model.parts.length) return null;
  const additions = [];
  for (const [pi, part] of model.parts.entries()) {
    if (submitted[pi].id !== part.id || matched[pi].id !== part.id ||
        submitted[pi].bars.length !== part.measures.length ||
        matched[pi].bars.length !== part.measures.length) return null;
    for (const [mi, bar] of part.measures.entries()) {
      const entries = bar.entries.filter(e => e.kind === 'note' || e.kind === 'rest');
      const before = submitted[pi].bars[mi];
      const after = matched[pi].bars[mi];
      if (entries.length !== before.length || entries.length !== after.length) return null;
      for (const [i, entry] of entries.entries()) {
        if (noteSignature(before[i]) !== noteSignature(after[i])) return null;
        if (entry.kind !== 'note' || entry.isRest || entry.isGrace || entry.isCue || entry.isChord) continue;
        const verses = new Set((entry.lyrics || []).map(lyric => String(lyric.number || '1')));
        for (const element of sfXmlChildren(after[i], 'lyric')) {
          const lyric = sfParseLyricElement(element);
          if (!lyric.text.trim() || verses.has(lyric.number)) continue;
          additions.push({ part, measure: bar, entry, lyric });
          verses.add(lyric.number);
        }
      }
    }
  }
  return additions;
}

function sfMergeMatchedLyrics(model, submittedXml, matchedXml) {
  const additions = sfCollectMatchedLyrics(model, submittedXml, matchedXml);
  if (additions === null) return null;
  for (const { entry, lyric } of additions) (entry.lyrics ||= []).push(lyric);
  return additions.length;
}

function sfLyricSuggestionAnchor({ part, measure, entry }) {
  return JSON.stringify([
    part.id, measure.sourceMeasureIndex, entry.staff, entry.voice,
    entry.kind, entry.onsetQ, entry.durationQ, !!entry.isGrace,
    !!entry.isCue, !!entry.isChord
  ]);
}

function _sfIsLyricNote(e, staff, voice) {
  return !!(e && e.kind === 'note' && !e.isRest && !e.isChord && !e.isGrace && !e.isCue &&
    (e.staff || 1) === staff && (e.voice || '1') === voice);
}

function sfGetNoteLyricInfo(entry, verse) {
  const empty = { text: '', syllabic: null, extend: false, hasHyphen: false, uncertain: false };
  if (!entry || entry.isRest) return empty;
  const v = String(verse || 1);
  if (Array.isArray(entry.lyrics)) {
    const lyr = entry.lyrics.find(l => String(l.number || '1') === v);
    if (!lyr) return empty;
    const syllabic = lyr.syllabic || null;
    return {
      text: lyr.text || '',
      syllabic,
      extend: !!lyr.extend,
      hasHyphen: syllabic === 'begin' || syllabic === 'middle',
      uncertain: !!lyr.uncertain
    };
  }
  if (!entry.extraXml) return empty;
  let children;
  try { children = sfParseExtraWrap(entry.extraXml); } catch { return empty; }
  for (const ch of children) {
    if (ch.type === 'element' && ch.tag === 'lyric' && (ch.attrs.number || '1') === v) {
      const syllabic = sfXmlChildText(ch, 'syllabic') || null;
      return {
        text: sfXmlChildText(ch, 'text') || '',
        syllabic,
        extend: !!sfXmlChild(ch, 'extend'),
        hasHyphen: syllabic === 'begin' || syllabic === 'middle',
        uncertain: ch.attrs['data-uncertain'] === '1'
      };
    }
  }
  return empty;
}

function sfGetNoteLyric(entry, verse) {
  const info = sfGetNoteLyricInfo(entry, verse);
  if (!info.text) return '';
  return info.hasHyphen ? (info.text + '-') : info.text;
}

function sfNormalizeVerseSyllabics(model, partIndex, staff, voice, verse) {
  const part = model && model.parts && model.parts[partIndex];
  if (!part || !Array.isArray(part.measures)) return 0;
  const staffNum = staff || 1;
  const voiceStr = String(voice || '1');
  const v = String(verse || 1);
  let prevHadHyphen = false;
  let changed = 0;

  for (const m of part.measures) {
    if (!m || !Array.isArray(m.entries)) continue;
    for (const e of m.entries) {
      if (!_sfIsLyricNote(e, staffNum, voiceStr)) continue;
      const lyr = Array.isArray(e.lyrics)
        ? e.lyrics.find(l => String(l.number || '1') === v)
        : null;
      if (!lyr || !lyr.text) {
        prevHadHyphen = false;
        continue;
      }
      const continuesAfter = lyr.syllabic === 'begin' || lyr.syllabic === 'middle';
      const target = prevHadHyphen
        ? (continuesAfter ? 'middle' : 'end')
        : (continuesAfter ? 'begin' : 'single');
      if (lyr.syllabic !== target) {
        lyr.syllabic = target;
        changed++;
      }
      prevHadHyphen = continuesAfter;
    }
  }
  return changed;
}

function sfSetNoteLyric(model, entryId, text, opts) {
  const found = sfFindEntry(model, entryId);
  if (!found) return { ok: false, changed: false, entry: null, lyric: '' };
  const { entry, partIndex } = found;
  if (entry.kind !== 'note' || entry.isRest) {
    return { ok: false, changed: false, entry: null, lyric: '' };
  }
  const o = opts || {};
  const vNum = Math.max(1, Math.trunc(Number(o.verse) || 1));
  const v = String(vNum);
  const literal = !!o.literal;
  const rawStr = String(text == null ? '' : text);
  const trimAsciiWs = s => s.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
  const raw = literal ? rawStr : trimAsciiWs(rawStr);
  if (!Array.isArray(entry.lyrics)) entry.lyrics = [];
  const idx = entry.lyrics.findIndex(l => String(l.number || '1') === v);

  const isEmpty = literal ? rawStr === '' : raw === '';
  if (isEmpty) {
    if (idx < 0) return { ok: true, changed: false, entry, lyric: '' };
    entry.lyrics.splice(idx, 1);
    if (!o.skipNormalize) {
      sfNormalizeVerseSyllabics(model, partIndex, entry.staff || 1, entry.voice || '1', vNum);
    }
    return { ok: true, changed: true, entry, lyric: '' };
  }

  const existing = idx >= 0 ? entry.lyrics[idx] : null;
  let hasDash;
  let cleanText;
  if (o.hyphen !== undefined) {
    hasDash = !!o.hyphen;
    cleanText = literal
      ? rawStr
      : (hasDash && raw.length > 1 && raw.endsWith('-') ? trimAsciiWs(raw.slice(0, -1)) : raw);
  } else if (literal) {
    hasDash = false;
    cleanText = rawStr;
  } else {
    hasDash = raw.length > 1 && raw.endsWith('-');
    cleanText = hasDash ? trimAsciiWs(raw.slice(0, -1)) : raw;
  }

  const preserveLegacyMiddle = !!(existing && existing.syllabic === 'middle' &&
    o.hyphen === undefined && o.extend === undefined && hasDash);

  const syllabic = o.syllabic !== undefined
    ? o.syllabic
    : (hasDash ? ((existing && existing.syllabic === 'middle') ? 'middle' : 'begin') : 'single');
  // Apply extend only when not hyphenated (preserve existing extend on legacy middle-syllable edits)
  const extend = preserveLegacyMiddle
    ? !!existing.extend
    : (hasDash
      ? false
      : (o.extend !== undefined ? !!o.extend : (existing ? !!existing.extend : false)));
  const extendType = extend
    ? (o.extendType !== undefined ? o.extendType : (existing ? existing.extendType : null))
    : null;

  let changed = true;
  if (existing) {
    if (existing.text === cleanText && existing.syllabic === syllabic &&
        !!existing.extend === extend && (existing.extendType || null) === (extendType || null) &&
        !existing.uncertain) {
      changed = false;
    }
    existing.text = cleanText;
    existing.syllabic = syllabic;
    existing.extend = extend;
    existing.extendType = extendType;
    existing.uncertain = false;
  } else {
    entry.lyrics.push({
      number: v,
      text: cleanText,
      syllabic,
      extend,
      extendType,
      rawAttrs: { number: v },
      extraXml: ''
    });
  }
  entry.lyrics.sort((a, b) => (Number(a.number) || 1) - (Number(b.number) || 1));

  if (!o.skipNormalize && o.syllabic === undefined && !preserveLegacyMiddle) {
    if (sfNormalizeVerseSyllabics(model, partIndex, entry.staff || 1, entry.voice || '1', vNum) > 0) {
      changed = true;
    }
  }
  return { ok: true, changed, entry, lyric: sfGetNoteLyric(entry, vNum) };
}

function sfGetLyricPlacement(entry, verse) {
  if (!entry || entry.kind !== 'note' || entry.isRest || !Array.isArray(entry.lyrics)) return null;
  const v = String(Math.max(1, Math.trunc(Number(verse) || 1)));
  const lyr = entry.lyrics.find(l => String(l.number || '1') === v);
  if (!lyr) return null;
  return (lyr.rawAttrs && lyr.rawAttrs.placement === 'above') ? 'above' : 'below';
}

function sfSetLyricPlacement(model, entryId, placement, opts) {
  const found = sfFindEntry(model, entryId);
  if (!found || found.entry.kind !== 'note' || found.entry.isRest) {
    return { ok: false, changed: false, entry: null };
  }
  const { entry } = found;
  const v = String(Math.max(1, Math.trunc(Number(opts && opts.verse) || 1)));
  if (!Array.isArray(entry.lyrics)) return { ok: false, changed: false, entry: null };
  const lyr = entry.lyrics.find(l => String(l.number || '1') === v);
  if (!lyr) return { ok: false, changed: false, entry: null };
  const next = placement === 'above' ? 'above' : 'below';
  const cur = (lyr.rawAttrs && lyr.rawAttrs.placement === 'above') ? 'above' : 'below';
  if (cur === next) return { ok: true, changed: false, entry };
  lyr.rawAttrs = Object.assign({}, lyr.rawAttrs || {}, { number: v, placement: next });
  return { ok: true, changed: true, entry };
}

function sfGetAdjacentLyricNoteId(model, entryId, dir) {
  const found = sfFindEntry(model, entryId);
  if (!found) return null;
  const { part, measureIndex, entryIndex, entry } = found;
  const voice = entry.voice || '1';
  const staff = entry.staff || 1;
  const stepDir = dir < 0 ? -1 : 1;

  for (let mi = measureIndex; mi >= 0 && mi < part.measures.length; mi += stepDir) {
    const m = part.measures[mi];
    if (!m || !Array.isArray(m.entries)) continue;
    let ei = (mi === measureIndex)
      ? (entryIndex + stepDir)
      : (stepDir > 0 ? 0 : m.entries.length - 1);
    for (; ei >= 0 && ei < m.entries.length; ei += stepDir) {
      const e = m.entries[ei];
      if (_sfIsLyricNote(e, staff, voice)) return e.id;
    }
  }
  return null;
}

// The next note to type under. null when the part goes quiet and only sings again on another page,
// so typing never leaps ahead. pageOf: the page a bar is on.
function sfGetNearbyLyricNoteId(model, entryId, dir, pageOf) {
  const nextId = sfGetAdjacentLyricNoteId(model, entryId, dir);
  if (!nextId) return null;
  const from = sfFindEntry(model, entryId).measureIndex, to = sfFindEntry(model, nextId).measureIndex;
  return Math.abs(to - from) > 1 && pageOf(to) !== pageOf(from) ? null : nextId;
}

function sfGetAdjacentMeasureLyricNoteId(model, entryId, dir) {
  const found = sfFindEntry(model, entryId);
  if (!found) return null;
  const { part, measureIndex, entry } = found;
  const voice = entry.voice || '1';
  const staff = entry.staff || 1;
  const stepDir = dir < 0 ? -1 : 1;

  for (let mi = measureIndex + stepDir; mi >= 0 && mi < part.measures.length; mi += stepDir) {
    const m = part.measures[mi];
    if (!m || !Array.isArray(m.entries)) continue;
    for (let ei = 0; ei < m.entries.length; ei++) {
      const e = m.entries[ei];
      if (_sfIsLyricNote(e, staff, voice)) return e.id;
    }
  }
  return null;
}

function sfSetLyricMelisma(model, entryId, verse, opts) {
  const found = sfFindEntry(model, entryId);
  if (!found || found.entry.kind !== 'note' || found.entry.isRest) {
    return { ok: false, changed: false, entry: null, extendedEntryId: null };
  }
  const { entry, partIndex } = found;
  const vNum = Math.max(1, Math.trunc(Number(verse) || 1));
  const v = String(vNum);
  const skipNormalize = !!(opts && opts.skipNormalize);

  let changed = false;
  const clearRes = sfSetNoteLyric(model, entryId, '', { verse: vNum, skipNormalize: true });
  if (clearRes.changed) changed = true;

  let extendedEntryId = null;
  let prevId = sfGetAdjacentLyricNoteId(model, entryId, -1);
  while (prevId) {
    const pf = sfFindEntry(model, prevId);
    const lyr = pf && Array.isArray(pf.entry.lyrics)
      ? pf.entry.lyrics.find(l => String(l.number || '1') === v && l.text)
      : null;
    if (lyr) {
      extendedEntryId = prevId;
      // Clear any hyphenation on the extended syllable to honor !hyphen semantics
      if (lyr.syllabic === 'begin' || lyr.syllabic === 'middle') {
        lyr.syllabic = lyr.syllabic === 'middle' ? 'end' : 'single';
        changed = true;
      }
      if (!lyr.extend) {
        lyr.extend = true;
        changed = true;
      }
      break;
    }
    prevId = sfGetAdjacentLyricNoteId(model, prevId, -1);
  }

  if (!skipNormalize) {
    if (sfNormalizeVerseSyllabics(model, partIndex, entry.staff || 1, entry.voice || '1', vNum) > 0) {
      changed = true;
    }
  }
  return { ok: true, changed, entry, extendedEntryId };
}

function sfTokenizePastedLyrics(rawText) {
  const tokens = [];
  const words = String(rawText == null ? '' : rawText).split(/[ \t\r\n]+/);
  for (const w of words) {
    if (!w) continue;
    if (/^_+$/.test(w)) {
      tokens.push({ melisma: true });
      continue;
    }
    const parts = w.split('-');
    for (let i = 0; i < parts.length; i++) {
      let part = parts[i];
      if (!part) continue;
      if (/^_+$/.test(part)) {
        tokens.push({ melisma: true });
        continue;
      }
      const hyphen = i < parts.length - 1;
      let extend = false;
      if (part.endsWith('_')) {
        extend = true;
        part = part.replace(/_+$/, '');
      }
      if (!part) {
        if (extend) tokens.push({ melisma: true });
        continue;
      }
      tokens.push({ text: part, hyphen, extend: hyphen ? false : extend });
    }
  }
  return tokens;
}

function sfPasteLyricsFromNote(model, startEntryId, rawText, verse) {
  const startFound = sfFindEntry(model, startEntryId);
  if (!startFound) return { ok: false, changed: false, count: 0, lastEntryId: null, nextEntryId: null };
  const tokens = sfTokenizePastedLyrics(rawText);
  if (!tokens.length) return { ok: false, changed: false, count: 0, lastEntryId: null, nextEntryId: startEntryId };

  const vNum = Math.max(1, Math.trunc(Number(verse) || 1));
  const staff = startFound.entry.staff || 1;
  const voice = startFound.entry.voice || '1';
  let curId = _sfIsLyricNote(startFound.entry, staff, voice)
    ? startEntryId
    : sfGetAdjacentLyricNoteId(model, startEntryId, 1);

  let changed = false;
  let count = 0;
  let lastEntryId = null;

  for (const tok of tokens) {
    if (!curId) break;
    let res;
    if (tok.melisma) {
      res = sfSetLyricMelisma(model, curId, vNum, { skipNormalize: true });
    } else {
      res = sfSetNoteLyric(model, curId, tok.text, {
        verse: vNum,
        hyphen: tok.hyphen,
        extend: tok.extend,
        skipNormalize: true
      });
    }
    if (res && res.changed) changed = true;
    lastEntryId = curId;
    count++;
    curId = sfGetAdjacentLyricNoteId(model, curId, 1);
  }

  if (sfNormalizeVerseSyllabics(model, startFound.partIndex, staff, voice, vNum) > 0) {
    changed = true;
  }
  return { ok: count > 0, changed, count, lastEntryId, nextEntryId: curId || null };
}

const _SF_PROP_KEYBOARD_RE = /\b(piano|pno\.?|keyboard|keys|organ|accomp(?:animent)?|harp|harpsichord|celesta|synth|reduction)\b/i;
const _SF_PROP_CHOIR_RE = /\b(soprano|alto|tenor|bass|baritone|mezzo|treble|sop\.?|alt\.?|ten\.?|choir|choral|vocal|voice|voices|satb|ssa|ssaa|ttbb|sab|sa|tb|unison|solo|chorus|ensemble|cantor)\b/i;

function _sfIsKeyboardLikePart(part) {
  if (!part) return false;
  if (typeof sfIsKeyboardPart === 'function') return sfIsKeyboardPart(part, 'auto');
  const name = String(part.name || '');
  if (_SF_PROP_KEYBOARD_RE.test(name)) return true;
  if ((part.staves || 1) >= 2 && !_SF_PROP_CHOIR_RE.test(name)) return true;
  return false;
}

function _sfIsTiedStopNote(entry) {
  return !!(entry && Array.isArray(entry.ties) && entry.ties.includes('stop'));
}

function sfMeasureSungNotes(measure, staff = 1, voice = '1') {
  const st = staff || 1;
  const v = voice || '1';
  return (measure?.entries || []).filter(e => _sfIsLyricNote(e, st, v) && !_sfIsTiedStopNote(e));
}

function _sfPrimaryVocalVoice(measure, staff = 1) {
  const st = staff || 1;
  const cands = (measure?.entries || []).filter(
    e => e && e.kind === 'note' && !e.isRest && !e.isChord && !e.isGrace && !e.isCue &&
      !_sfIsTiedStopNote(e) && (e.staff || 1) === st
  );
  if (cands.some(e => (e.voice || '1') === '1')) return '1';
  return cands[0]?.voice || '1';
}

function sfIsMeasureLyricsComplete(model, partIndex, measureIndex, staff = 1, voice = '1', verse = 1) {
  const part = model?.parts?.[partIndex];
  const measure = part?.measures?.[measureIndex];
  if (!part || !measure) return false;
  const st = staff || 1;
  const v = voice || '1';
  const vNum = Math.max(1, Math.trunc(Number(verse) || 1));
  const sung = sfMeasureSungNotes(measure, st, v);
  if (!sung.length) return false;

  let carriedExtend = false;
  if (measureIndex > 0 && part.measures[measureIndex - 1]) {
    const prevSung = sfMeasureSungNotes(part.measures[measureIndex - 1], st, v);
    for (let i = prevSung.length - 1; i >= 0; i--) {
      const pInfo = sfGetNoteLyricInfo(prevSung[i], vNum);
      if (pInfo.extend) { carriedExtend = true; break; }
      if (pInfo.text && pInfo.text.trim()) break;
    }
  }

  let hasText = false;
  let inExtend = carriedExtend;
  for (const note of sung) {
    const info = sfGetNoteLyricInfo(note, vNum);
    if (info.text && info.text.trim()) {
      hasText = true;
      inExtend = !!info.extend;
    } else if (info.extend) {
      inExtend = true;
    } else if (!inExtend) {
      return false;
    }
  }
  return hasText;
}

function sfVocalMeasureRhythmMatches(srcNotes, dstNotes) {
  if (!Array.isArray(srcNotes) || !Array.isArray(dstNotes)) return false;
  if (!srcNotes.length || srcNotes.length !== dstNotes.length) return false;
  for (let i = 0; i < srcNotes.length; i++) {
    if (Math.abs((srcNotes[i].onsetQ || 0) - (dstNotes[i].onsetQ || 0)) > 0.02) return false;
    // Allow the final note's release duration to differ (e.g. half vs quarter + rest)
    // as long as all syllable onsets and non-final note durations match.
    if (i < srcNotes.length - 1 && Math.abs((srcNotes[i].durationQ || 0) - (dstNotes[i].durationQ || 0)) > 0.02) {
      return false;
    }
  }
  return true;
}

function _sfNormLyricSyl(text) {
  return String(text == null ? '' : text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function _sfLyricEditDist(a, b) {
  const m = a.length;
  const n = b.length;
  let prev = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    const cur = new Array(n + 1);
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[n];
}

function _sfLyricSylSimilar(a, b) {
  const na = _sfNormLyricSyl(a);
  const nb = _sfNormLyricSyl(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const minLen = Math.min(na.length, nb.length);
  const maxLen = Math.max(na.length, nb.length);
  if (minLen >= 2 && Math.abs(na.length - nb.length) <= 1 && (na.startsWith(nb) || nb.startsWith(na))) {
    return true;
  }
  const d = _sfLyricEditDist(na, nb);
  if (maxLen >= 3 && d <= 1) return true;
  if (maxLen >= 6 && d <= 2) return true;
  return false;
}

function sfCheckVisionLyricAgreement(srcInfos, dstNotes, verse, lookupVision, ctx) {
  if (typeof lookupVision !== 'function') return { status: 'no-vision', checked: 0, matched: 0 };
  const vNum = Math.max(1, Math.trunc(Number(verse) || 1));
  const pairs = [];
  for (let i = 0; i < srcInfos.length; i++) {
    const sRaw = srcInfos[i]?.text || '';
    const vis = lookupVision(dstNotes[i], vNum, ctx);
    const vRaw = vis?.text || '';
    const sNorm = _sfNormLyricSyl(sRaw);
    const vNorm = _sfNormLyricSyl(vRaw);
    if (!sNorm || !vNorm) continue;
    pairs.push({ sRaw, vRaw, s: sNorm, v: vNorm });
  }
  const checked = pairs.length;
  if (checked === 0) return { status: 'no-vision', checked: 0, matched: 0 };
  let matched = 0;
  for (const p of pairs) {
    if (_sfLyricSylSimilar(p.sRaw, p.vRaw)) matched++;
  }
  if (checked >= 2) {
    const srcJoined = pairs.map(p => p.s).join('');
    const visJoined = pairs.map(p => p.v).join('');
    const maxJoin = Math.max(srcJoined.length, visJoined.length);
    if (srcJoined.length >= 4 && _sfLyricEditDist(srcJoined, visJoined) <= Math.max(1, Math.floor(maxJoin * 0.25))) {
      return { status: 'agreed', checked, matched: Math.max(matched, checked) };
    }
  }
  if (matched > 0 && matched / checked >= 0.5) {
    return { status: 'agreed', checked, matched };
  }
  if (checked === 1) {
    if (pairs[0].v.length < 3 && srcInfos.length > 2) {
      return { status: 'no-vision', checked: 0, matched: 0 };
    }
    return { status: 'conflict', checked: 1, matched: 0 };
  }
  return { status: 'conflict', checked, matched };
}

function _sfLyricWordLooseMatch(a, b, uncertain) {
  const na = _sfNormLyricSyl(a);
  const nb = _sfNormLyricSyl(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const minLen = Math.min(na.length, nb.length);
  const maxLen = Math.max(na.length, nb.length);
  if (maxLen === 1 && minLen === 1 && (
    (na === 'i' && (nb === '1' || nb === 'l')) || (nb === 'i' && (na === '1' || na === 'l')) ||
    (na === 'o' && nb === '0') || (nb === 'o' && na === '0')
  )) {
    return true;
  }
  if (minLen >= 2 && Math.abs(na.length - nb.length) <= 1 && (na.startsWith(nb) || nb.startsWith(na))) {
    return true;
  }
  const d = _sfLyricEditDist(na, nb);
  // Short words: allow edit distance <= 1 (for 2-char words, require OCR digit confusion or uncertain
  // flag so distinct common words like "to"/"do" or "in"/"on" are not confused).
  if (maxLen >= 3 && minLen >= 2 && d <= 1) return true;
  if (maxLen === 2 && minLen === 2 && d <= 1 && (uncertain || /[0-9]/.test(na + nb))) return true;
  // Longer words (len >= 4): allow edit distance <= 2.
  if (maxLen >= 4 && minLen >= 3 && d <= 2) return true;
  // Extra tolerance on longer words when OCR explicitly flagged the target lyric as uncertain.
  if (uncertain && maxLen >= 6 && minLen >= 4 && d <= 3) return true;
  return false;
}

function _sfLyricOcrMatch(a, b, corroborated = false) {
  const na = _sfNormLyricSyl(a);
  const nb = _sfNormLyricSyl(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length === nb.length && [...na].every((c, i) => {
    const other = nb[i];
    return c === other || ['1i', '1l', '0o'].some(pair => pair.includes(c) && pair.includes(other));
  })) return true;
  if (!corroborated) return false;
  // Common misread letter shapes need agreement elsewhere in the bar.
  const shapes = s => s.replace(/^[ij](?=.{2})/, 'j').replace(/^ni(?=.{3})/, 'm');
  return shapes(na) === shapes(nb);
}

function _sfLyricBarAgreement(srcInfos, dstInfos, skipIndex) {
  let matches = 0;
  const differences = [];
  for (let i = 0; i < srcInfos.length; i++) {
    if (i === skipIndex) continue;
    const source = srcInfos[i];
    const target = dstInfos[i];
    if (!source.text.trim()) continue;
    if (_sfLyricOcrMatch(source.text, target.text)) matches++;
    else if (target.text.trim() || target.extend) differences.push({ source, target });
  }
  const conflict = differences.some(({ source, target }) =>
    !(matches >= 2 && _sfLyricOcrMatch(source.text, target.text, true)) &&
    !(target.uncertain && (matches > differences.length || _sfLyricWordLooseMatch(source.text, target.text, true)))
  );
  return { matches, conflict };
}

function _sfCanCopyIntoExistingBar(srcInfos, dstInfos) {
  const agreement = _sfLyricBarAgreement(srcInfos, dstInfos, -1);
  return agreement.matches > 0 && !agreement.conflict;
}

function _sfBarWouldChange(srcInfos, dstInfos) {
  for (let i = 0; i < srcInfos.length; i++) {
    const s = srcInfos[i];
    if (!s.text || !s.text.trim()) continue;
    const d = dstInfos[i];
    if (d.text !== s.text || d.hasHyphen !== s.hasHyphen || d.extend !== s.extend || d.uncertain) {
      return true;
    }
  }
  return false;
}

function sfPropagateMeasureLyricsToMatchingParts(model, sourcePartIndex, measureIndex, opts) {
  const o = opts || {};
  const staff = o.staff || 1;
  const voice = o.voice || '1';
  const verse = Math.max(1, Math.trunc(Number(o.verse) || 1));
  const lookupVision = typeof o.lookupVision === 'function' ? o.lookupVision : null;
  const requireComplete = o.requireComplete !== false;

  const srcPart = model?.parts?.[sourcePartIndex];
  const srcMeasure = srcPart?.measures?.[measureIndex];
  if (!srcPart || !srcMeasure || _sfIsKeyboardLikePart(srcPart)) {
    return { ok: false, changed: false, filledParts: [], skippedConflict: [] };
  }
  if (requireComplete && !sfIsMeasureLyricsComplete(model, sourcePartIndex, measureIndex, staff, voice, verse)) {
    return { ok: true, changed: false, filledParts: [], skippedConflict: [] };
  }
  const srcNotes = sfMeasureSungNotes(srcMeasure, staff, voice);
  if (!srcNotes.length) return { ok: true, changed: false, filledParts: [], skippedConflict: [] };
  const srcInfos = srcNotes.map(n => sfGetNoteLyricInfo(n, verse));
  const editIndex = o.edit ? srcNotes.findIndex(n => n.id === o.edit.noteId) : -1;
  if (o.edit && editIndex < 0) {
    return { ok: true, changed: false, filledParts: [], skippedConflict: [] };
  }
  const hasLyric = info => !!(info && (info.text.trim() || info.extend));
  const isEditClear = !!(o.edit && !hasLyric(srcInfos[editIndex]));
  if (isEditClear) {
    if (!hasLyric(o.edit.previous)) {
      return { ok: true, changed: false, filledParts: [], skippedConflict: [] };
    }
  } else if (!srcInfos.some(info => info.text && info.text.trim())) {
    return { ok: true, changed: false, filledParts: [], skippedConflict: [] };
  }

  const filledParts = [];
  const skippedConflict = [];

  for (let pi = 0; pi < (model.parts || []).length; pi++) {
    const part = model.parts[pi];
    if (!part || _sfIsKeyboardLikePart(part)) continue;
    const dstMeasure = part.measures?.[measureIndex];
    if (!dstMeasure) continue;
    const staves = Math.max(1, part.staves || 1);
    for (let targetStaff = 1; targetStaff <= staves; targetStaff++) {
      if (pi === sourcePartIndex && targetStaff === staff) continue;
      const dstVoice = _sfPrimaryVocalVoice(dstMeasure, targetStaff);
      const dstNotes = sfMeasureSungNotes(dstMeasure, targetStaff, dstVoice);
      if (!sfVocalMeasureRhythmMatches(srcNotes, dstNotes)) continue;

      const dstInfos = dstNotes.map(n => sfGetNoteLyricInfo(n, verse));
      const hasExisting = dstInfos.some(hasLyric);
      let indices = srcInfos.map((_, i) => i);
      let skipVision = false;

      if (isEditClear) {
        const previous = o.edit.previous;
        const target = dstInfos[editIndex];
        if (!hasLyric(target)) continue;
        const prevMatch = previous.text.trim()
          ? _sfLyricOcrMatch(target.text, previous.text)
          : (!target.text.trim() && !!target.extend && !!previous.extend);
        if (!prevMatch) continue;
        if (_sfLyricBarAgreement(srcInfos, dstInfos, editIndex).conflict) continue;
        indices = [editIndex];
        skipVision = true;
      } else if (hasExisting) {
        if (!o.edit) {
          if (!_sfCanCopyIntoExistingBar(srcInfos, dstInfos)) continue;
          skipVision = true;
        } else {
          const previous = o.edit.previous || { text: '', hasHyphen: false, extend: false };
          const edited = srcInfos[editIndex];
          const target = dstInfos[editIndex];
          const agreement = _sfLyricBarAgreement(srcInfos, dstInfos, editIndex);
          if (agreement.conflict) continue;

          if (!hasLyric(target)) {
            const extendAgreed = dstInfos.every((info, i) =>
              i === editIndex || !hasLyric(info) || (!info.text.trim() && info.extend && srcInfos[i].extend)
            );
            if (!agreement.matches && !extendAgreed) continue;
          } else {
            const prevMatch = !!(previous.text && previous.text.trim() &&
              _sfLyricOcrMatch(target.text, previous.text, agreement.matches >= 2));
            const uncertainEditMatch = !!(target.uncertain && edited.text && edited.text.trim() &&
              _sfLyricWordLooseMatch(target.text, edited.text, true));
            if (!prevMatch && !uncertainEditMatch) continue;
            skipVision = true;
          }
          indices = [editIndex];
        }
      }

      const check = sfCheckVisionLyricAgreement(srcInfos, dstNotes, verse, skipVision ? null : lookupVision, {
        part,
        measure: dstMeasure
      });
      const baseName = part.name ? String(part.name).trim() : `Part ${pi + 1}`;
      const name = staves > 1 ? `${baseName} (staff ${targetStaff})` : baseName;
      if (check.status === 'conflict') {
        skippedConflict.push({ partIndex: pi, staff: targetStaff, name, check });
        continue;
      }

      let count = 0;
      for (const i of indices) {
        if (isEditClear) {
          const result = sfSetNoteLyric(model, dstNotes[i].id, '', {
            verse,
            skipNormalize: true
          });
          if (result.changed) count++;
          continue;
        }
        const info = srcInfos[i];
        if (!info.text || !info.text.trim()) continue;
        const result = sfSetNoteLyric(model, dstNotes[i].id, info.text, {
          verse,
          hyphen: info.hasHyphen,
          extend: info.extend,
          literal: true,
          skipNormalize: true
        });
        if (result.changed) count++;
      }
      if (!count) continue;
      sfNormalizeVerseSyllabics(model, pi, targetStaff, dstVoice, verse);
      filledParts.push({ partIndex: pi, staff: targetStaff, name, visionStatus: check.status, count });
    }
  }

  return { ok: true, changed: filledParts.length > 0, filledParts, skippedConflict };
}

function sfPropagatePartLyricsToMatchingParts(model, sourcePartIndex, opts) {
  const srcPart = model?.parts?.[sourcePartIndex];
  if (!srcPart || _sfIsKeyboardLikePart(srcPart)) {
    return { ok: false, changed: false, measuresFilled: 0, syllablesCopied: 0, filledParts: [], skippedConflict: [] };
  }
  const o = opts || {};
  let measuresFilled = 0;
  let syllablesCopied = 0;
  const filledMap = new Map();
  const conflictMap = new Map();

  for (let mi = 0; mi < (srcPart.measures || []).length; mi++) {
    const res = sfPropagateMeasureLyricsToMatchingParts(model, sourcePartIndex, mi, o);
    if (res.changed) measuresFilled++;
    for (const fp of res.filledParts) {
      syllablesCopied += fp.count;
      const key = `${fp.partIndex}:${fp.staff}`;
      if (!filledMap.has(key)) filledMap.set(key, fp);
      else if (fp.visionStatus === 'agreed') filledMap.get(key).visionStatus = 'agreed';
    }
    for (const sc of res.skippedConflict) {
      const key = `${sc.partIndex}:${sc.staff}`;
      if (!conflictMap.has(key)) conflictMap.set(key, sc);
    }
  }

  const filledParts = Array.from(filledMap.values());
  const skippedConflict = Array.from(conflictMap.values());
  return {
    ok: true,
    changed: filledParts.length > 0,
    measuresFilled,
    syllablesCopied,
    filledParts,
    skippedConflict
  };
}

function sfCountMatchingPartFillBars(model, sourcePartIndex, opts) {
  const srcPart = model?.parts?.[sourcePartIndex];
  if (!srcPart || _sfIsKeyboardLikePart(srcPart)) return 0;
  const o = opts || {};
  const staff = o.staff || 1;
  const voice = o.voice || '1';
  const verse = Math.max(1, Math.trunc(Number(o.verse) || 1));
  const lookupVision = typeof o.lookupVision === 'function' ? o.lookupVision : null;
  const requireComplete = o.requireComplete !== false;

  let measuresFilled = 0;
  for (let mi = 0; mi < (srcPart.measures || []).length; mi++) {
    const srcMeasure = srcPart.measures[mi];
    if (!srcMeasure) continue;
    if (requireComplete && !sfIsMeasureLyricsComplete(model, sourcePartIndex, mi, staff, voice, verse)) continue;
    const srcNotes = sfMeasureSungNotes(srcMeasure, staff, voice);
    if (!srcNotes.length) continue;
    const srcInfos = srcNotes.map(n => sfGetNoteLyricInfo(n, verse));
    if (!srcInfos.some(info => info.text && info.text.trim())) continue;

    let wouldFill = false;
    for (let pi = 0; pi < (model.parts || []).length; pi++) {
      const part = model.parts[pi];
      if (!part || _sfIsKeyboardLikePart(part)) continue;
      const dstMeasure = part.measures?.[mi];
      if (!dstMeasure) continue;
      const staves = Math.max(1, part.staves || 1);
      for (let targetStaff = 1; targetStaff <= staves; targetStaff++) {
        if (pi === sourcePartIndex && targetStaff === staff) continue;
        const dstVoice = _sfPrimaryVocalVoice(dstMeasure, targetStaff);
        const dstNotes = sfMeasureSungNotes(dstMeasure, targetStaff, dstVoice);
        if (!sfVocalMeasureRhythmMatches(srcNotes, dstNotes)) continue;
        const dstInfos = dstNotes.map(n => sfGetNoteLyricInfo(n, verse));
        const hasExisting = dstInfos.some(info => !!((info.text && info.text.trim()) || info.extend));
        if (hasExisting) {
          if (!_sfCanCopyIntoExistingBar(srcInfos, dstInfos)) continue;
          if (!_sfBarWouldChange(srcInfos, dstInfos)) continue;
          wouldFill = true;
          break;
        }
        const check = sfCheckVisionLyricAgreement(srcInfos, dstNotes, verse, lookupVision, {
          part,
          measure: dstMeasure
        });
        if (check.status !== 'conflict') {
          wouldFill = true;
          break;
        }
      }
      if (wouldFill) break;
    }
    if (wouldFill) measuresFilled++;
  }
  return measuresFilled;
}

function sfEnrichSuggestionsAcrossParts(model, suggestionsMap, anchorFn) {
  const enriched = new Map(suggestionsMap instanceof Map ? suggestionsMap : []);
  if (!model?.parts?.length || !enriched.size || typeof anchorFn !== 'function') return enriched;

  const measureCount = Math.max(0, ...model.parts.map(p => (p?.measures?.length || 0)));
  for (let mi = 0; mi < measureCount; mi++) {
    const vocalLines = [];
    const versesInBar = new Set([1]);
    for (let pi = 0; pi < model.parts.length; pi++) {
      const part = model.parts[pi];
      if (!part || _sfIsKeyboardLikePart(part)) continue;
      const measure = part.measures?.[mi];
      if (!measure) continue;
      const staves = Math.max(1, part.staves || 1);
      for (let st = 1; st <= staves; st++) {
        const voice = _sfPrimaryVocalVoice(measure, st);
        const notes = sfMeasureSungNotes(measure, st, voice);
        if (!notes.length) continue;
        vocalLines.push({ partIndex: pi, part, measure, staff: st, voice, notes });
        for (const n of notes) {
          for (const key of enriched.keys()) {
            if (key.startsWith(n.id + ':')) {
              const v = Number(key.slice(n.id.length + 1));
              if (Number.isInteger(v) && v >= 1) versesInBar.add(v);
            }
          }
        }
      }
    }
    if (vocalLines.length < 2) continue;

    for (const verse of versesInBar) {
      const getVis = (note) => {
        const rec = suggestionsMap.get(`${note.id}:${verse}`);
        return rec && rec.lyric ? rec.lyric : null;
      };
      for (let a = 0; a < vocalLines.length; a++) {
        const donor = vocalLines[a];
        const donorVis = donor.notes.map(n => getVis(n));
        const donorNonEmpty = donorVis.filter(v => v && v.text && v.text.trim()).length;
        if (donorNonEmpty < 2) continue;

        for (let b = 0; b < vocalLines.length; b++) {
          if (a === b) continue;
          const rec = vocalLines[b];
          if (!sfVocalMeasureRhythmMatches(donor.notes, rec.notes)) continue;
          const recVis = rec.notes.map(n => getVis(n));
          const hasGap = rec.notes.some((_, i) => !recVis[i] && donorVis[i] && donorVis[i].text && donorVis[i].text.trim());
          if (!hasGap) continue;
          const recNonEmpty = recVis.filter(v => v && v.text && v.text.trim()).length;
          const srcInfos = donorVis.map(v => ({ text: v?.text || '', hasHyphen: v?.syllabic === 'begin' || v?.syllabic === 'middle', extend: !!v?.extend }));
          const check = sfCheckVisionLyricAgreement(
            srcInfos,
            rec.notes,
            verse,
            (note) => getVis(note),
            { part: rec.part, measure: rec.measure }
          );
          const allow = (recNonEmpty >= 1 && check.status === 'agreed') || (recNonEmpty === 0 && check.status === 'no-vision');
          if (!allow) continue;
          for (let i = 0; i < rec.notes.length; i++) {
            const key = `${rec.notes[i].id}:${verse}`;
            if (enriched.has(key) || !donorVis[i] || !donorVis[i].text || !donorVis[i].text.trim()) continue;
            enriched.set(key, {
              lyric: { ...donorVis[i] },
              anchor: anchorFn({ part: rec.part, measure: rec.measure, entry: rec.notes[i] }),
              source: 'part-match'
            });
          }
        }
      }
    }
  }
  return enriched;
}

function sfSuggestLyricFromScoreContext(model, entryId, verse = 1) {
  const found = sfFindEntry(model, entryId);
  if (!found || !model?.parts) return null;
  const { partIndex, measureIndex, entry } = found;
  const part = model.parts[partIndex];
  const measure = part?.measures?.[measureIndex];
  if (!part || !measure || _sfIsKeyboardLikePart(part)) return null;
  const staff = entry.staff || 1;
  const voice = entry.voice || '1';
  if (!_sfIsLyricNote(entry, staff, voice) || _sfIsTiedStopNote(entry)) return null;
  const vNum = Math.max(1, Math.trunc(Number(verse) || 1));

  // Source A: sibling vocal part at the same beat onset in this measure
  for (let pi = 0; pi < model.parts.length; pi++) {
    const otherPart = model.parts[pi];
    if (!otherPart || _sfIsKeyboardLikePart(otherPart)) continue;
    const otherMeasure = otherPart.measures?.[measureIndex];
    if (!otherMeasure) continue;
    const staves = Math.max(1, otherPart.staves || 1);
    for (let st = 1; st <= staves; st++) {
      if (pi === partIndex && st === staff) continue;
      const otherVoice = _sfPrimaryVocalVoice(otherMeasure, st);
      const otherNotes = sfMeasureSungNotes(otherMeasure, st, otherVoice);
      for (const on of otherNotes) {
        if (Math.abs((on.onsetQ || 0) - (entry.onsetQ || 0)) > 0.02) continue;
        const info = sfGetNoteLyricInfo(on, vNum);
        if (info.text && info.text.trim()) {
          return {
            number: String(vNum),
            text: info.text,
            syllabic: info.syllabic || 'single',
            extend: !!info.extend,
            source: 'sibling'
          };
        }
      }
    }
  }

  // Source B: repeated refrain/phrase in the same vocal line
  if (measureIndex >= 1) {
    const curNotes = sfMeasureSungNotes(measure, staff, voice);
    const curIdx = curNotes.findIndex(n => n.id === entryId);
    const prevNotes = sfMeasureSungNotes(part.measures[measureIndex - 1], staff, voice);
    const prevSeq = prevNotes.map(n => _sfNormLyricSyl(sfGetNoteLyricInfo(n, vNum).text)).filter(Boolean);
    if (curIdx >= 0 && (prevSeq.length >= 2 || (prevSeq.length === 1 && prevNotes.length === 1 && prevSeq[0].length >= 4))) {
      const prevKey = prevSeq.join('|');
      for (let k = measureIndex - 1; k >= 1; k--) {
        const candPrev = sfMeasureSungNotes(part.measures[k - 1], staff, voice);
        const candSeq = candPrev.map(n => _sfNormLyricSyl(sfGetNoteLyricInfo(n, vNum).text)).filter(Boolean);
        if (candSeq.join('|') !== prevKey) continue;
        const candCur = sfMeasureSungNotes(part.measures[k], staff, voice);
        if (!sfVocalMeasureRhythmMatches(candCur, curNotes)) continue;
        const info = sfGetNoteLyricInfo(candCur[curIdx], vNum);
        if (info.text && info.text.trim()) {
          return {
            number: String(vNum),
            text: info.text,
            syllabic: info.syllabic || 'single',
            extend: !!info.extend,
            source: 'refrain'
          };
        }
      }
    }
  }
  return null;
}

function sfSuggestErrorFixes(model, flagReport, measureIndex, partIndex = 0, staff = 1) {
  const out = { templates: [], canClear: false, tip: '' };
  if (!model?.parts?.length || !flagReport?.measures?.[measureIndex]) return out;
  const part = model.parts[partIndex];
  const measure = part?.measures?.[measureIndex];
  if (!part || !measure) return out;

  const barFlag = flagReport.measures[measureIndex];
  const findings = (barFlag.findings || []).filter(f => !f.advisory);
  const rules = new Set(findings.map(f => f.rule || f.code));
  out.canClear = rules.has('duration_mismatch') || rules.has('outlier_density') || findings.length >= 2;

  const isCompleteClean = (pi, st, mi) => {
    const p = model.parts[pi];
    const m = p?.measures?.[mi];
    if (!p || !m) return false;
    const fRec = flagReport.measures[mi];
    if (fRec?.findings?.some(f => !f.advisory && f.severity === 'high' && (f.partIndex == null || f.partIndex === pi))) {
      return false;
    }
    const pitched = (m.entries || []).filter(e => e.kind === 'note' && !e.isRest && !e.isGrace && (e.staff || 1) === st);
    if (!pitched.length) return false;
    const voice = pitched[0].voice || '1';
    if (typeof sfMeasureVoiceSum === 'function') {
      const sum = sfMeasureVoiceSum(model, pi, mi, st, voice);
      if (sum && sum.found && !sum.complete && !sum.pickup) return false;
    }
    return true;
  };

  // 1) Clean sibling vocal part in the same measure
  if (!_sfIsKeyboardLikePart(part)) {
    for (let pi = 0; pi < model.parts.length; pi++) {
      const other = model.parts[pi];
      if (!other || _sfIsKeyboardLikePart(other)) continue;
      const staves = Math.max(1, other.staves || 1);
      for (let st = 1; st <= staves; st++) {
        if (pi === partIndex && st === staff) continue;
        if (!isCompleteClean(pi, st, measureIndex)) continue;
        const baseName = other.name ? String(other.name).trim() : `Part ${pi + 1}`;
        const name = staves > 1 ? `${baseName} (staff ${st})` : baseName;
        out.templates.push({
          kind: 'copy_part',
          sourcePartIndex: pi,
          sourceStaff: st,
          sourceMeasureIndex: measureIndex,
          label: `Copy from ${name}`
        });
        break;
      }
      if (out.templates.length >= 1) break;
    }
  }

  if (rules.has('duration_mismatch') || rules.has('outlier_density')) {
    out.tip = 'Clear the bar to re-enter notes, or paste a matching bar.';
  } else if (rules.has('out_of_range') || rules.has('implausible_leap')) {
    out.tip = 'Drag the note up or down on the staff, or press Shift+↑/↓ to move an octave.';
  } else if (rules.has('silent_lower_staff')) {
    out.tip = 'Turn on Add (N) to place notes, or copy a matching piano bar.';
  } else if (findings.length) {
    out.tip = 'Drag notes up or down to adjust pitch, or click Looks right if it matches your PDF.';
  }
  return out;
}

// Musical markings, note input, voice/tap-map, signatures, tempo/key/clefs, tuplets, roadmap, measure merge, and multi-page append moved to web/scan-{markings,note-input,voices-tap,signatures,tempo-key,tuplets,roadmap,measure-merge,page-append}.js.

if (typeof window !== 'undefined') {
  window.sfClearAllLyrics = sfClearAllLyrics;
  window.sfParsePlaybackDirection = sfParsePlaybackDirection;
  window.sfUnrollPasses = sfUnrollPasses;
  window.sfInsertBefore = sfInsertBefore;
  window.sfGetAdjacentLyricNoteId = sfGetAdjacentLyricNoteId;
  window.sfGetAdjacentMeasureLyricNoteId = sfGetAdjacentMeasureLyricNoteId;
  window.sfGetNoteLyricInfo = sfGetNoteLyricInfo;
  window.sfNormalizeVerseSyllabics = sfNormalizeVerseSyllabics;
  window.sfSetLyricMelisma = sfSetLyricMelisma;
  window.sfPasteLyricsFromNote = sfPasteLyricsFromNote;
  window.sfMeasureSungNotes = sfMeasureSungNotes;
  window.sfIsMeasureLyricsComplete = sfIsMeasureLyricsComplete;
  window.sfVocalMeasureRhythmMatches = sfVocalMeasureRhythmMatches;
  window.sfCheckVisionLyricAgreement = sfCheckVisionLyricAgreement;
  window.sfPropagateMeasureLyricsToMatchingParts = sfPropagateMeasureLyricsToMatchingParts;
  window.sfPropagatePartLyricsToMatchingParts = sfPropagatePartLyricsToMatchingParts;
  window.sfCountMatchingPartFillBars = sfCountMatchingPartFillBars;
  window.sfEnrichSuggestionsAcrossParts = sfEnrichSuggestionsAcrossParts;
  window.sfSuggestLyricFromScoreContext = sfSuggestLyricFromScoreContext;
  window.sfSuggestErrorFixes = sfSuggestErrorFixes;
  window.sfCopyStaves = sfCopyStaves;
  window.sfPasteStaves = sfPasteStaves;
  window.sfGetLyricPlacement = sfGetLyricPlacement;
  window.sfSetLyricPlacement = sfSetLyricPlacement;
}
