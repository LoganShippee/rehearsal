'use strict';
/* Rehearsal Scan & Fix — Auto-Flagging Consistency Engine & Verification Save Gate.
   Zero external dependencies: runs identically in browsers and macOS JavaScriptCore (jsc).
   Designed to run alongside web/scan-model.js (with self-contained fallbacks if loaded standalone). */

// ---------- Concert Band Practical Written Ranges (MIDI min/max)
const SF_INSTRUMENT_RANGES = {
  piccolo: {
    min: 62, max: 96, label: 'Piccolo',
    aliases: /\b(piccolo|picc\.?)\b/i
  },
  flute: {
    min: 60, max: 96, label: 'Flute',
    aliases: /\b(flute|fl\.?|flauti?)\b/i
  },
  oboe: {
    min: 58, max: 91, label: 'Oboe',
    aliases: /\b(oboe|ob\.?)\b/i
  },
  bassoon: {
    min: 34, max: 72, label: 'Bassoon',
    aliases: /\b(bassoon|bsn\.?|fagott?o?)\b/i
  },
  bass_clarinet: {
    min: 52, max: 84, label: 'Bass Clarinet',
    aliases: /\b(bass\s*clarinet|b\.?\s*cl\.?|bs\.?\s*cl\.?)\b/i
  },
  clarinet: {
    min: 52, max: 91, label: 'Bb Clarinet',
    aliases: /\b(clarinet|cl\.?|bb\s*cl\.?)\b/i
  },
  bari_sax: {
    min: 57, max: 89, label: 'Baritone Saxophone',
    aliases: /\b(bari(?:tone)?\s*sax(?:ophone)?|eb\s*bari)\b/i
  },
  tenor_sax: {
    min: 58, max: 89, label: 'Tenor Saxophone',
    aliases: /\b(tenor\s*sax(?:ophone)?|t\.?\s*sax)\b/i
  },
  alto_sax: {
    min: 58, max: 89, label: 'Alto Saxophone',
    aliases: /\b(alto\s*sax(?:ophone)?|a\.?\s*sax|eb\s*alto)\b/i
  },
  trumpet: {
    min: 54, max: 84, label: 'Bb Trumpet',
    aliases: /\b(trumpet|tpt\.?|trp\.?|cornet|cnt\.?|flugelhorn)\b/i
  },
  french_horn: {
    min: 48, max: 81, label: 'French Horn',
    aliases: /\b(french\s*horn|f\s*horn|horn\s*in\s*f|horn|hn\.?|hrn\.?)\b/i
  },
  trombone: {
    min: 40, max: 70, label: 'Trombone',
    aliases: /\b(trombone|tbn\.?|trb\.?)\b/i
  },
  euphonium: {
    min: 40, max: 70, label: 'Euphonium / Baritone',
    aliases: /\b(euphonium|euph\.?|baritone\s*(?:b\.?c\.?|t\.?c\.?|horn)?|bar\.?)\b/i
  },
  tuba: {
    min: 28, max: 65, label: 'Tuba',
    aliases: /\b(tuba|sousaphone|basses?)\b/i
  },
  mallets: {
    min: 60, max: 96, label: 'Mallet Percussion',
    aliases: /\b(mallets?|bells|glockenspiel|xylophone|marimba|vibraphone|chimes)\b/i
  },
  auto: {
    min: 48, max: 84, label: 'Auto (by clef)',
    aliases: null
  }
};

// Specificity order so compound names (bass clarinet, bari sax, piccolo) match before base names
const SF_DETECT_ORDER = [
  'piccolo', 'flute', 'oboe', 'bassoon',
  'bass_clarinet', 'clarinet',
  'bari_sax', 'tenor_sax', 'alto_sax',
  'trumpet', 'french_horn', 'trombone', 'euphonium', 'tuba', 'mallets'
];

function sfDetectInstrument(partName) {
  const name = String(partName || '').trim();
  if (!name) return 'auto';
  for (const key of SF_DETECT_ORDER) {
    const info = SF_INSTRUMENT_RANGES[key];
    if (info && info.aliases && info.aliases.test(name)) return key;
  }
  return 'auto';
}

const SF_FLAG_WEIGHTS = {
  duration_mismatch: 0.45,
  out_of_range: 0.35,
  implausible_leap: 0.30,
  accidental_anomaly: 0.25,
  rhythm_density_anomaly: 0.25,
  tenor_octave_clef: 0.45,
  vocal_leap: 0.30,
  vocal_leap_check: 0.15,
  lyric_missing_syllable: 0.20,
  lyric_broken_hyphen: 0.25,
  lyric_unknown_word: 0.18,
  lyric_uncertain_autofill: 0.22,
  voice_crossing: 0.30,
  silent_lower_staff: 0.40,
  cross_part_measure_count: 0.40,
  cross_part_signature_mismatch: 0.35,
  cross_part_rhythm_mismatch: 0.25,
  cross_part_lyric_mismatch: 0.20,
  multi_run_measure_count: 0.45,
  multi_run_disagreement: 0.30,
  split_measure: 0.45
};

// ---------- Choir Voice Ranges & Modular Choir Rules
const SF_CHOIR_RANGES = {
  soprano: { min: 60, max: 81, label: 'Soprano' }, // C4-A5
  alto:    { min: 55, max: 74, label: 'Alto' },    // G3-D5
  tenor:   { min: 48, max: 67, label: 'Tenor' },   // C3-G4 (sounding)
  bass:    { min: 40, max: 62, label: 'Bass' }     // E2-D4
};

const SF_NON_CHOIR_PART_RE = /\b(bass\s*clarinet|bassoon|baritone\s*sax(?:ophone)?|piano|pno|keyboard|keys|organ|accomp|harp|guitar|reductio|reduction|trumpet|trombone|euphonium|tuba|flute|piccolo|oboe|clarinet|sax(?:ophone)?|horn|mallets|percussion|violin|viola|cello|contrabass|drum)\b/i;

function sfGetChoirVoiceRange(voiceKey) {
  return SF_CHOIR_RANGES[voiceKey] || null;
}

function sfDetectChoirPart(partName, measure0) {
  const name = String(partName || '').trim();
  if (!name) return null;
  if (SF_NON_CHOIR_PART_RE.test(name)) return null;

  // Shared staves first
  if (/\b(?:s\s*[/&+,-]?\s*a|sop(?:rano)?\s*[/&+,-]?\s*alt(?:o)?|women|female|treble\s*choir)\b/i.test(name)) {
    return 'soprano_alto';
  }
  if (/\b(?:t\s*[/&+,-]?\s*b|ten(?:or)?\s*[/&+,-]?\s*bas(?:s)?|men|male)\b/i.test(name)) {
    return 'tenor_bass';
  }

  // Single voice parts
  if (/^(?:s|sop\.?|sopr\.?|sopran|soprano)(?:\s*\d+)?$/i.test(name) || /\bsop(?:rano|ran|r)?\b/i.test(name)) {
    return 'soprano';
  }
  if (/^(?:a|alt\.?|alto)(?:\s*\d+)?$/i.test(name) || /\b(?:alto|alt\.?)\b/i.test(name)) {
    return 'alto';
  }
  if (/^(?:t|ten\.?|tenor|tenore)(?:\s*\d+)?$/i.test(name) || /\b(?:tenore|tenor|ten\.?)\b/i.test(name)) {
    return 'tenor';
  }
  if (/^(?:b|bas\.?|basso|bass|bar\.?|baritone)(?:\s*\d+)?$/i.test(name) || /\b(?:basso|bass|baritone)\b/i.test(name)) {
    return 'bass';
  }
  if (/\b(?:voice|vocal|choir|choral|sing(?:er|ers)?|cantus|chorus|satb|ssa|ssaa|ttbb|sab|mezzo|cantor)\b/i.test(name)) {
    return 'voice_generic';
  }
  return null;
}

function sfRuleTenorOctaveClef(part, pi, choirKey, addFinding) {
  if (choirKey !== 'tenor') return false;
  const clefs0 = (part && part.measures && part.measures[0] && part.measures[0].clefs) || [];
  if (clefs0.some(c => c.sign === 'G' && c.octaveChange === -1)) return false;
  const pitched = [];
  for (const m of (part && part.measures) || []) {
    for (const e of m.entries || []) {
      if (e.kind === 'note' && !e.isRest && !e.isCue && !e.spoken && isFinite(e.midi)) {
        pitched.push(e);
      }
    }
  }
  if (pitched.length < 5) return false;
  let highCount = 0;
  for (const e of pitched) {
    const sMidi = (e.soundingMidi != null && isFinite(e.soundingMidi)) ? e.soundingMidi : e.midi;
    if (sMidi > 67 && sMidi <= 81) highCount++;
  }
  if (highCount / pitched.length >= 0.65) {
    addFinding(0, {
      rule: 'tenor_octave_clef',
      severity: 'high',
      weight: SF_FLAG_WEIGHTS.tenor_octave_clef,
      partIndex: pi,
      voice: '1',
      noteId: pitched[0].id,
      partLevel: true,
      suggestedFix: 'octave_down_part',
      message: 'Tenor part looks an octave too high — shift the whole part down an octave.'
    });
    return true;
  }
  return false;
}

function sfRuleChoirVoiceRange(part, pi, choirKey, addFinding) {
  const measures = (part && part.measures) || [];
  let effectiveKey = choirKey;
  if (effectiveKey === 'bass') {
    const voiceIds = new Set();
    let hasSimultaneous = false;
    for (const m of measures) {
      const onsetCounts = {};
      for (const e of m.entries || []) {
        if (e.kind !== 'note' || e.isRest || e.isCue || e.spoken || !isFinite(e.midi)) continue;
        voiceIds.add(e.voice || '1');
        const ok = Math.round((e.onsetQ || 0) * 1000);
        onsetCounts[ok] = (onsetCounts[ok] || 0) + 1;
        if (onsetCounts[ok] > 1) hasSimultaneous = true;
      }
    }
    if (voiceIds.size > 1 || hasSimultaneous) {
      effectiveKey = 'tenor_bass';
    }
  }
  if (effectiveKey === 'soprano_alto' || effectiveKey === 'tenor_bass') {
    const upperKey = effectiveKey === 'soprano_alto' ? 'soprano' : 'tenor';
    const lowerKey = effectiveKey === 'soprano_alto' ? 'alto' : 'bass';
    const upperRange = SF_CHOIR_RANGES[upperKey];
    const lowerRange = SF_CHOIR_RANGES[lowerKey];

    for (let mi = 0; mi < measures.length; mi++) {
      const m = measures[mi];
      const byOnset = {};
      for (const e of m.entries || []) {
        if (e.kind !== 'note' || e.isRest || e.isCue || e.spoken || !isFinite(e.midi)) continue;
        const ok = Math.round((e.onsetQ || 0) * 1000);
        (byOnset[ok] || (byOnset[ok] = [])).push(e);
      }
      for (const ok of Object.keys(byOnset)) {
        const group = byOnset[ok].slice().sort((a, b) => {
          const ma = (a.soundingMidi != null ? a.soundingMidi : a.midi);
          const mb = (b.soundingMidi != null ? b.soundingMidi : b.midi);
          return ma - mb;
        });
        if (group.length === 1) {
          const e = group[0];
          const sMidi = e.soundingMidi != null ? e.soundingMidi : e.midi;
          if (sMidi < lowerRange.min || sMidi > upperRange.max) {
            const dir = sMidi < lowerRange.min ? 'below' : 'above';
            addFinding(mi, {
              rule: 'out_of_range',
              severity: 'high',
              weight: SF_FLAG_WEIGHTS.out_of_range,
              partIndex: pi,
              voice: e.voice || '1',
              noteId: e.id,
              message: `${sfFormatMidiNote(sMidi)} is ${dir} the ${upperRange.label}/${lowerRange.label} range.`
            });
          }
        } else {
          const lo = group[0];
          const hi = group[group.length - 1];
          const loMidi = lo.soundingMidi != null ? lo.soundingMidi : lo.midi;
          const hiMidi = hi.soundingMidi != null ? hi.soundingMidi : hi.midi;
          if (loMidi < lowerRange.min || loMidi > lowerRange.max) {
            const dir = loMidi < lowerRange.min ? 'below' : 'above';
            addFinding(mi, {
              rule: 'out_of_range',
              severity: 'high',
              weight: SF_FLAG_WEIGHTS.out_of_range,
              partIndex: pi,
              voice: lo.voice || '1',
              noteId: lo.id,
              message: `${sfFormatMidiNote(loMidi)} is ${dir} the practical ${lowerRange.label} range.`
            });
          }
          if (hiMidi < upperRange.min || hiMidi > upperRange.max) {
            const dir = hiMidi < upperRange.min ? 'below' : 'above';
            addFinding(mi, {
              rule: 'out_of_range',
              severity: 'high',
              weight: SF_FLAG_WEIGHTS.out_of_range,
              partIndex: pi,
              voice: hi.voice || '1',
              noteId: hi.id,
              message: `${sfFormatMidiNote(hiMidi)} is ${dir} the practical ${upperRange.label} range.`
            });
          }
        }
      }
    }
    return;
  }

  const range = sfGetChoirVoiceRange(effectiveKey);
  if (!range) return;
  for (let mi = 0; mi < measures.length; mi++) {
    for (const e of measures[mi].entries || []) {
      if (e.kind !== 'note' || e.isRest || e.isCue || e.spoken || !isFinite(e.midi)) continue;
      const sMidi = e.soundingMidi != null ? e.soundingMidi : e.midi;
      if (sMidi < range.min || sMidi > range.max) {
        const dir = sMidi < range.min ? 'below' : 'above';
        addFinding(mi, {
          rule: 'out_of_range',
          severity: 'high',
          weight: SF_FLAG_WEIGHTS.out_of_range,
          partIndex: pi,
          voice: e.voice || '1',
          noteId: e.id,
          message: `${sfFormatMidiNote(sMidi)} is ${dir} the practical ${range.label} range.`
        });
      }
    }
  }
}

function sfRuleVocalLeaps(part, pi, addFinding) {
  const measures = (part && part.measures) || [];
  const prevByStaffVoice = {};
  for (let mi = 0; mi < measures.length; mi++) {
    const m = measures[mi];
    const beats = (m.time && m.time.beats) || 4;
    const bt = (m.time && m.time.beatType) || 4;
    const expectedQ = beats * 4 / bt;
    for (const e of m.entries || []) {
      if (e.isGrace) continue;
      const key = `${e.staff || 1}:${e.voice || '1'}`;
      if (e.kind === 'rest') {
        if (e.measureRest || (e.durationQ || 0) >= expectedQ - 0.01) {
          prevByStaffVoice[key] = null;
        }
        continue;
      }
      if (e.kind !== 'note' || e.isRest || e.isChord || e.spoken || !isFinite(e.midi)) continue;
      const prev = prevByStaffVoice[key];
      if (prev && isFinite(prev.midi)) {
        const leap = Math.abs(e.midi - prev.midi);
        if (leap > 12) {
          addFinding(mi, {
            rule: 'vocal_leap',
            severity: 'high',
            weight: SF_FLAG_WEIGHTS.vocal_leap,
            partIndex: pi,
            voice: e.voice || '1',
            noteId: e.id,
            message: `Large vocal jump (${leap} semitones, ${sfFormatMidiNote(prev.midi)} to ${sfFormatMidiNote(e.midi)}).`
          });
        } else if (leap === 6 || leap === 10 || leap === 11) {
          addFinding(mi, {
            rule: 'vocal_leap_check',
            severity: 'low',
            weight: SF_FLAG_WEIGHTS.vocal_leap_check,
            partIndex: pi,
            voice: e.voice || '1',
            noteId: e.id,
            message: `Check this leap (${sfFormatMidiNote(prev.midi)} to ${sfFormatMidiNote(e.midi)}).`
          });
        }
      }
      prevByStaffVoice[key] = e;
    }
  }
}

function sfExtractEntryPrimaryLyric(e) {
  if (Array.isArray(e.lyrics) && e.lyrics.length) {
    return e.lyrics[0];
  }
  if (typeof sfGetNoteLyric === 'function') {
    const txt = sfGetNoteLyric(e, 1);
    if (txt) {
      const hasDash = txt.endsWith('-');
      return { text: hasDash ? txt.slice(0, -1) : txt, syllabic: hasDash ? 'begin' : 'single', extend: false };
    }
  }
  return null;
}

function sfRuleLyricChecks(part, pi, addFinding, opts) {
  const options = opts || {};
  const checkMissing = options.checkMissing !== false;
  const checkBrokenHyphen = options.checkBrokenHyphen !== false;
  const checkUnknownWord = options.checkUnknownWord !== false;

  const measures = (part && part.measures) || [];
  // Choose primary vocal voice (prefer '1', else first voice with lyrics)
  let primaryVoice = '1';
  let hasV1Lyrics = false;
  let firstLyricVoice = null;
  for (const m of measures) {
    for (const e of m.entries || []) {
      if (e.kind === 'note' && !e.isRest && sfExtractEntryPrimaryLyric(e)) {
        const v = e.voice || '1';
        if (v === '1') hasV1Lyrics = true;
        if (!firstLyricVoice) firstLyricVoice = v;
      }
    }
  }
  if (!hasV1Lyrics && firstLyricVoice) primaryVoice = firstLyricVoice;
  if (!hasV1Lyrics && !firstLyricVoice) return;

  // Flag any auto-filled lyric syllables the scanner marked as uncertain (any verse/voice).
  for (let mi = 0; mi < part.measures.length; mi++) {
    for (const e of (part.measures[mi].entries || [])) {
      if (e.kind !== 'note' || e.isRest || !Array.isArray(e.lyrics)) continue;
      for (const lyr of e.lyrics) {
        if (lyr && lyr.uncertain && lyr.text && lyr.text.trim()) {
          addFinding(mi, {
            rule: 'lyric_uncertain_autofill',
            severity: 'medium',
            weight: SF_FLAG_WEIGHTS.lyric_uncertain_autofill,
            partIndex: pi,
            voice: e.voice || primaryVoice,
            noteId: e.id,
            verse: String(lyr.number || '1'),
            message: `Check auto-filled lyric "${lyr.text.trim()}" — scanner wasn't sure.`
          });
        }
      }
    }
  }

  // Flatten timeline across voices per (measure, staff, onset) so shared staves
  // where lyrics alternate between voice 1 and voice 2 merge cleanly.
  const seq = [];
  for (let mi = 0; mi < measures.length; mi++) {
    const byStaff = {};
    for (const e of measures[mi].entries || []) {
      if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord) continue;
      const st = e.staff || 1;
      (byStaff[st] || (byStaff[st] = [])).push(e);
    }
    const staffKeys = Object.keys(byStaff).sort((a, b) => Number(a) - Number(b));
    for (const st of staffKeys) {
      const byOnset = {};
      for (const e of byStaff[st]) {
        const ok = Math.round((e.onsetQ || 0) * 1000);
        (byOnset[ok] || (byOnset[ok] = [])).push(e);
      }
      const onsetKeys = Object.keys(byOnset).sort((a, b) => Number(a) - Number(b));
      for (const ok of onsetKeys) {
        const group = byOnset[ok];
        const pitched = group.filter(e => e.kind === 'note' && !e.isRest);
        if (pitched.length > 0) {
          const withLyric = pitched.filter(e => !!sfExtractEntryPrimaryLyric(e));
          const pool = withLyric.length > 0 ? withLyric : pitched;
          pool.sort((a, b) => {
            const va = a.voice || '1';
            const vb = b.voice || '1';
            if (va === primaryVoice && vb !== primaryVoice) return -1;
            if (vb === primaryVoice && va !== primaryVoice) return 1;
            return Number(va) - Number(vb);
          });
          seq.push({ mi, e: pool[0] });
        } else {
          // Only rests at this onset: include if primaryVoice (or any voice) has a >=1 beat or measureRest
          const rest = group.find(e => (e.voice || '1') === primaryVoice) || group[0];
          if (rest) seq.push({ mi, e: rest });
        }
      }
    }
  }

  let openHyphen = null;
  let inSlur = false;
  let prevHadExtend = false;
  let sawTextInPhrase = false;

  for (let i = 0; i < seq.length; i++) {
    const { mi, e } = seq[i];
    if (e.kind === 'rest' || e.isRest) {
      if ((e.durationQ || 0) >= 1 - 1e-6 || e.measureRest) {
        if (openHyphen && checkBrokenHyphen) {
          addFinding(openHyphen.mi, {
            rule: 'lyric_broken_hyphen',
            severity: 'medium',
            weight: SF_FLAG_WEIGHTS.lyric_broken_hyphen,
            partIndex: pi,
            voice: primaryVoice,
            noteId: openHyphen.e.id,
            message: `Hyphenated syllable "${openHyphen.textParts.join('')}-" is never finished before the rest.`
          });
        }
        openHyphen = null;
        sawTextInPhrase = false;
        prevHadExtend = false;
        inSlur = false;
      }
      continue;
    }

    const extra = e.extraXml || '';
    const slurStarts = /<slur\b[^>]*type=["']start["']/.test(extra);
    const slurStops = /<slur\b[^>]*type=["']stop["']/.test(extra);
    const wasInSlur = inSlur || slurStarts;

    const lyr = sfExtractEntryPrimaryLyric(e);
    if (lyr && lyr.text) {
      const syl = lyr.syllabic || 'single';
      const txt = lyr.text.trim();
      sawTextInPhrase = true;

      if (syl === 'begin') {
        if (openHyphen) {
          // OMR often tags middle hyphenated syllables as "begin"; continue the word.
          openHyphen.textParts.push(txt);
        } else {
          openHyphen = { mi, e, textParts: [txt] };
        }
      } else if (syl === 'middle') {
        if (openHyphen) openHyphen.textParts.push(txt);
        else openHyphen = { mi, e, textParts: [txt] };
      } else if (syl === 'end') {
        const fullWord = openHyphen ? (openHyphen.textParts.join('') + txt) : txt;
        openHyphen = null;
        const lettersOnly = fullWord.replace(/[^a-zA-Zäöüßéèêàâîïôûùç]/g, '');
        if (checkUnknownWord && lettersOnly.length >= 3 && typeof sfIsKnownChoirWord === 'function' && !sfIsKnownChoirWord(fullWord)) {
          addFinding(mi, {
            rule: 'lyric_unknown_word',
            severity: 'low',
            weight: SF_FLAG_WEIGHTS.lyric_unknown_word,
            partIndex: pi,
            voice: primaryVoice,
            noteId: e.id,
            message: `Check lyric word "${fullWord}" (possible OCR typo).`
          });
        }
      } else {
        if (openHyphen) {
          // OMR often tags the final syllable of a hyphenated word as "single".
          // Join the syllables first; only flag if the joined word is not a known word.
          const joined = openHyphen.textParts.join('') + txt;
          const joinedKnown = typeof sfIsKnownChoirWord === 'function' && sfIsKnownChoirWord(joined);
          if (joinedKnown) {
            openHyphen = null;
            prevHadExtend = !!lyr.extend;
            if (slurStarts && !slurStops) inSlur = true;
            if (slurStops) inSlur = false;
            continue;
          }
          if (checkBrokenHyphen) {
            addFinding(openHyphen.mi, {
              rule: 'lyric_broken_hyphen',
              severity: 'medium',
              weight: SF_FLAG_WEIGHTS.lyric_broken_hyphen,
              partIndex: pi,
              voice: primaryVoice,
              noteId: openHyphen.e.id,
              message: `Hyphenated syllable "${openHyphen.textParts.join('')}-" was not finished.`
            });
          }
          openHyphen = null;
        }
        const lettersOnly = txt.replace(/[^a-zA-Zäöüßéèêàâîïôûùç]/g, '');
        if (checkUnknownWord && lettersOnly.length >= 3 && typeof sfIsKnownChoirWord === 'function' && !sfIsKnownChoirWord(txt)) {
          addFinding(mi, {
            rule: 'lyric_unknown_word',
            severity: 'low',
            weight: SF_FLAG_WEIGHTS.lyric_unknown_word,
            partIndex: pi,
            voice: primaryVoice,
            noteId: e.id,
            message: `Check lyric word "${txt}" (possible OCR typo).`
          });
        }
      }
      prevHadExtend = !!lyr.extend;
    } else {
      // Untexted pitched note
      const isTiedStop = Array.isArray(e.ties) && e.ties.includes('stop');
      if (checkMissing && sawTextInPhrase && !isTiedStop && !wasInSlur && !prevHadExtend) {
        // Check if another texted note follows in the same phrase before a rest >= 1 beat
        let hasLaterTextInPhrase = false;
        for (let k = i + 1; k < seq.length; k++) {
          const ne = seq[k].e;
          if (ne.kind === 'rest' || ne.isRest) {
            if ((ne.durationQ || 0) >= 1 - 1e-6 || ne.measureRest) break;
            continue;
          }
          if (sfExtractEntryPrimaryLyric(ne)) { hasLaterTextInPhrase = true; break; }
        }
        if (openHyphen || hasLaterTextInPhrase) {
          addFinding(mi, {
            rule: 'lyric_missing_syllable',
            severity: 'medium',
            weight: SF_FLAG_WEIGHTS.lyric_missing_syllable,
            partIndex: pi,
            voice: primaryVoice,
            noteId: e.id,
            message: 'Missing lyric syllable on note inside texted phrase.'
          });
        }
      }
      if (!isTiedStop && !wasInSlur) prevHadExtend = false;
    }

    if (slurStarts && !slurStops) inSlur = true;
    if (slurStops) inSlur = false;
  }

  if (openHyphen && checkBrokenHyphen) {
    addFinding(openHyphen.mi, {
      rule: 'lyric_broken_hyphen',
      severity: 'medium',
      weight: SF_FLAG_WEIGHTS.lyric_broken_hyphen,
      partIndex: pi,
      voice: primaryVoice,
      noteId: openHyphen.e.id,
      message: `Hyphenated syllable "${openHyphen.textParts.join('')}-" is never finished.`
    });
  }
}

function sfRuleVoiceCrossing(part, pi, choirKey, addFinding) {
  if (choirKey !== 'soprano_alto' && choirKey !== 'tenor_bass') return;
  const measures = (part && part.measures) || [];
  for (let mi = 0; mi < measures.length; mi++) {
    const m = measures[mi];
    const byOnset = {};
    for (const e of m.entries || []) {
      if (e.kind !== 'note' || e.isRest || e.spoken || !isFinite(e.midi)) continue;
      const ok = Math.round((e.onsetQ || 0) * 1000);
      (byOnset[ok] || (byOnset[ok] = [])).push(e);
    }

    let crossAttacks = 0;
    let crossBeats = 0;
    let wideSpread = false;
    let firstCrossingNote = null;

    for (const ok of Object.keys(byOnset)) {
      const group = byOnset[ok];
      const byVoice = {};
      for (const e of group) {
        const v = e.voice || '1';
        if (!byVoice[v]) byVoice[v] = e;
      }
      const vKeys = Object.keys(byVoice).sort((a, b) => Number(a) - Number(b));
      if (vKeys.length < 2) continue;
      const upper = byVoice[vKeys[0]];
      const lower = byVoice[vKeys[1]];
      if (upper.midi < lower.midi) {
        crossAttacks++;
        crossBeats += Math.min(upper.durationQ || 0, lower.durationQ || 0);
        if (!firstCrossingNote) firstCrossingNote = upper;
      }
      if (Math.abs(upper.midi - lower.midi) > 12) {
        wideSpread = true;
        if (!firstCrossingNote) firstCrossingNote = upper;
      }
    }

    if (crossAttacks >= 3 || crossBeats >= 2 - 1e-6 || wideSpread) {
      addFinding(mi, {
        rule: 'voice_crossing',
        severity: 'high',
        weight: SF_FLAG_WEIGHTS.voice_crossing,
        partIndex: pi,
        voice: (firstCrossingNote && firstCrossingNote.voice) || '1',
        noteId: firstCrossingNote ? firstCrossingNote.id : null,
        message: 'Voices cross or drift over an octave apart on this shared staff — check part assignment.'
      });
    }
  }
}

const SF_FLAG_NOTE_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

function sfFormatMidiNote(midi) {
  if (!isFinite(midi)) return '?';
  const m = Math.round(midi);
  return SF_FLAG_NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
}

const SF_KEYBOARD_PART_RE = /\b(piano|pno\.?|keyboard|keys|organ|accomp(?:animent)?|harp|harpsichord|celesta|synth|reduction)\b/i;

function sfIsKeyboardPart(part, instKey) {
  if (!part) return false;
  if (instKey && instKey !== 'auto') return false;
  if (SF_KEYBOARD_PART_RE.test(String(part.name || ''))) return true;
  if ((part.staves || 1) >= 2 && !sfDetectChoirPart(part.name, part.measures && part.measures[0])) {
    return true;
  }
  return false;
}

// A keyboard lower staff that plays for a while and then vanishes for a long
// run almost always means the scanner dropped that staff (common when the
// printed system changes shape), not that the left hand stopped for bars.
// Flag the run so the teacher compares it with the original in Split view.
// Staves above this part, so flags can say "Staff 3" counting from the top of the system.
function sfStaffBase(parts, pi) {
  let n = 0;
  for (let i = 0; i < pi; i++) n += (parts[i] && parts[i].staves) || 1;
  return n;
}

function sfRuleSilentLowerStaff(part, pi, instKey, addFinding, staffBase = 0) {
  if (!sfIsKeyboardPart(part, instKey)) return;
  const measures = part.measures || [];
  if (!measures.length) return;
  const hasTwoStaves = (part.staves || 1) >= 2 ||
    measures.some(m => (m.entries || []).some(e => (e.staff || 1) === 2));
  if (!hasTwoStaves) return;
  const present = measures.map(m =>
    (m.entries || []).some(e => e.kind === 'note' && !e.isRest && !e.isGrace && (e.staff || 1) === 2));
  const firstPresent = present.indexOf(true);
  if (firstPresent < 0) return;
  let runStart = -1;
  const emitRun = endIdx => {
    if (runStart < 0 || endIdx - runStart + 1 < 4) return;
    const m0 = measures[runStart];
    const firstNote = (m0.entries || []).find(e => e.kind === 'note' && !e.isRest && !e.isGrace);
    const label = endIdx === runStart
      ? `measure ${m0.number}`
      : `measures ${m0.number}–${measures[endIdx].number}`;
    addFinding(runStart, {
      rule: 'silent_lower_staff',
      severity: 'high',
      weight: SF_FLAG_WEIGHTS.silent_lower_staff,
      partIndex: pi,
      voice: firstNote ? (firstNote.voice || '1') : '1',
      noteId: firstNote ? firstNote.id : null,
      message: `Staff ${staffBase + 2} has no notes in ${label} — the scan may have missed a whole staff. Compare with the original in Split view.`
    });
  };
  for (let mi = firstPresent + 1; mi <= measures.length; mi++) {
    const silent = mi < measures.length && !present[mi];
    if (silent && runStart < 0) runStart = mi;
    else if (!silent && runStart >= 0) { emitRun(mi - 1); runStart = -1; }
  }
}

function sfClefFallbackRange(measure, staff) {
  const clefs = (measure && measure.clefs) || [];
  const clef = clefs.find(c => c.number === staff) || clefs[0] || { sign: 'G', line: 2, octaveChange: 0 };
  const shift = 12 * (clef.octaveChange || 0);
  if (clef.sign === 'F') return { min: 33 + shift, max: 67 + shift, label: 'Bass clef' };
  if (clef.sign === 'C') return { min: 45 + shift, max: 79 + shift, label: 'C clef' };
  return { min: 55 + shift, max: 88 + shift, label: 'Treble clef' };
}

function sfMedian(values) {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return (sorted.length % 2 === 1) ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function sfFormatBeats(val) {
  const rounded = Math.round(val * 100) / 100;
  return String(rounded);
}

function sfBeatsWord(val) {
  const n = sfFormatBeats(val);
  return `${n} beat${n === '1' ? '' : 's'}`;
}

// ---------- Ties and accidentals that contradict themselves
// Both checks are optional notes only. They never lower a bar's confidence or hold up saving, and
// they stay quiet whenever ordinary notation could explain what they see.
const SF_FLAG_SIGNS = { '-2': '𝄫', '-1': '♭', 0: '', 1: '♯', 2: '𝄪' };
const SF_SIGN_ALTERS = { sharp: 1, flat: -1, natural: 0, 'double-sharp': 2, 'sharp-sharp': 2, 'flat-flat': -2, 'double-flat': -2 };
const SF_JUMP_RE = /<(?:segno|coda)\b|\b(?:dacapo|dalsegno|tocoda|fine|segno|coda)=|\bD\.?\s?[CS]\.|\b(?:da capo|dal segno|to coda|fine)\b/i;

function sfNoteLabel(e, naturalSign) {
  const alter = Number(e.alter) || 0;
  return `${e.step}${alter === 0 && naturalSign ? '♮' : (SF_FLAG_SIGNS[alter] || '')}${e.octave}`;
}

// True when the music may not run straight from this bar into the next one: repeats, endings and
// jumps. A tie there can lead somewhere else, such as into a second ending.
function sfHasJumpAfter(parts, mi) {
  return parts.some(p => {
    const before = (p.measures || [])[mi], after = (p.measures || [])[mi + 1];
    const a = (before && before.repeats) || {}, b = (after && after.repeats) || {};
    if (a.back || a.endClose || b.fwd || (b.ending && b.ending.length)) return true;
    return [before, after].some(m => ((m && m.entries) || []).some(e => e.kind === 'other' && SF_JUMP_RE.test(e.rawXml || '')));
  });
}

// Every sounding note and rest of a part in playing order, with the ends of its ties.
function sfTieEvents(part) {
  const events = [];
  (part.measures || []).forEach((m, mi) => {
    const voiceEnd = {};
    const bar = [];
    for (const e of m.entries || []) {
      if (e.kind !== 'note' && e.kind !== 'rest') continue;
      const on = Number(e.onsetQ) || 0;
      const ev = { e, mi, on, end: on + (Number(e.durationQ) || 0), voice: `${e.staff || 1}:${e.voice || '1'}` };
      const pitched = e.kind === 'note' && !e.isRest && !e.spoken && !!e.step && Number.isFinite(e.midi);
      ev.start = pitched && (e.ties || []).includes('start');
      ev.stop = pitched && (e.ties || []).includes('stop');
      if (!e.isGrace) voiceEnd[ev.voice] = Math.max(voiceEnd[ev.voice] || 0, ev.end);
      bar.push(ev);
    }
    for (const ev of bar) ev.reachesBarEnd = ev.end >= voiceEnd[ev.voice] - 0.02;
    events.push(...bar.sort((a, b) => a.on - b.on));
  });
  return events;
}

function sfTieFollows(a, b) {
  if (b.mi === a.mi) return b !== a && (a.e.isGrace ? b.on >= a.on - 0.02 : b.on > a.on + 0.02);
  return b.mi === a.mi + 1;
}

function sfTieMeets(a, b) {
  return b.mi === a.mi ? sfTieFollows(a, b) && Math.abs(b.on - a.end) <= 0.02
    : b.mi === a.mi + 1 && b.on <= 0.02 && a.reachesBarEnd;
}

// Pairs each tie end with its start. Sounding pitch decides, so F♯ tied to G♭ is a match. The
// closest fit goes first; a held note that skips over others in the bar (a rolled piano chord
// tied into the full chord) still counts.
function sfPairTies(events) {
  const starts = events.filter(ev => ev.start), stops = events.filter(ev => ev.stop);
  const nearStarts = b => starts.filter(a => (a.mi === b.mi || a.mi === b.mi - 1) && a.e.midi === b.e.midi && sfTieFollows(a, b));
  const near = new Map(stops.map(b => [b, nearStarts(b)]));
  for (const fits of [
    (a, b) => a.voice === b.voice && sfTieMeets(a, b), sfTieMeets,
    (a, b) => a.voice === b.voice, () => true
  ]) {
    for (const b of stops) {
      if (b.partner) continue;
      const a = near.get(b).filter(s => !s.partner && fits(s, b)).pop();
      if (a) { a.partner = b; b.partner = a; }
    }
  }
  // Two voices on one notehead may share a single tie.
  for (const b of stops) {
    for (const a of near.get(b)) {
      if (!sfTieMeets(a, b)) continue;
      a.partner = a.partner || b;
      b.partner = b.partner || a;
    }
  }
  return { starts, stops };
}

function sfRuleTies(parts, pi, addFinding) {
  const events = sfTieEvents(parts[pi]);
  if (!events.some(ev => ev.start || ev.stop)) return;
  const { starts, stops } = sfPairTies(events);
  const barCount = parts[pi].measures.length;
  const jumps = new Map();
  const jumpAfter = mi => {
    if (!jumps.has(mi)) jumps.set(mi, sfHasJumpAfter(parts, mi));
    return jumps.get(mi);
  };
  const byBar = new Map();
  for (const ev of events) byBar.set(ev.mi, (byBar.get(ev.mi) || []).concat(ev));
  // The notes (or rest) right before or after one, in its own voice.
  const neighbors = (ev, dir) => {
    const inVoice = mi => (byBar.get(mi) || []).filter(o => o.voice === ev.voice && !o.e.isGrace && !o.e.isCue);
    let group = inVoice(ev.mi).filter(o => (dir > 0 ? o.on > ev.on + 0.02 : o.on < ev.on - 0.02));
    const crosses = !group.length;
    if (crosses) group = inVoice(ev.mi + dir);
    if (!group.length) return { crosses, group };
    const at = dir > 0 ? group[0].on : group[group.length - 1].on;
    return { crosses, group: group.filter(o => Math.abs(o.on - at) <= 0.02) };
  };
  const unsure = (ev, dir, near) => ev.e.isGrace || ev.e.isCue || /let-ring/.test(ev.e.extraXml || '') ||
    !near.group.length || near.group.some(o => o.e.spoken) ||
    // The page or the piece may start or stop here with the tie still open.
    (near.crosses && (ev.mi + dir < 0 || ev.mi + dir >= barCount || jumpAfter(dir > 0 ? ev.mi : ev.mi - 1)));
  const told = new Set();
  const report = (ev, message) => {
    const key = `${ev.mi}|${ev.voice}`;
    if (told.has(key)) return;
    told.add(key);
    addFinding(ev.mi, {
      rule: 'tie_mismatch', severity: 'low', advisory: true, weight: 0, partIndex: pi,
      staff: ev.e.staff || 1, voice: ev.e.voice || '1', noteId: ev.e.id, message
    });
  };
  // Some notation programs only ever mark one end of a tie, and that music is fine. A half-marked
  // tie between matching notes is worth a mention only where the part's ties are normally whole.
  // The matching note may also sit in another voice, when voices swap numbers between bars.
  const sameNext = (ev, group) => group.concat(byBar.get(ev.mi - 1) || [], byBar.get(ev.mi) || [], byBar.get(ev.mi + 1) || [])
    .some(o => o.e.midi === ev.e.midi && !o.e.isRest && !o.e.spoken &&
      (group.includes(o) || (ev.start && !ev.partner && sfTieMeets(ev, o)) || (ev.stop && !ev.partner && sfTieMeets(o, ev))));
  const halves = starts.filter(a => !a.partner && sameNext(a, neighbors(a, 1).group)).length +
    stops.filter(b => !b.partner && sameNext(b, neighbors(b, -1).group)).length;
  const marksBothEnds = starts.filter(a => a.partner).length > halves;
  const explained = new Set();
  for (const a of starts) {
    if (a.partner) continue;
    const next = neighbors(a, 1);
    if (unsure(a, 1, next)) {
      // An end left over from an unclear tie is just as unclear.
      for (const o of next.group) if (o.stop) explained.add(o);
      continue;
    }
    const wrong = next.group.find(o => !o.e.isRest && o.e.step === a.e.step && o.e.octave === a.e.octave) ||
      next.group.find(o => o.stop && !o.partner);
    if (sameNext(a, next.group)) {
      if (marksBothEnds) report(a, `The tie on ${sfNoteLabel(a.e)} is only marked on its first note, so the second note plays again.`);
    } else if (wrong) {
      explained.add(wrong);
      const clash = wrong.e.step === a.e.step && wrong.e.octave === a.e.octave;
      report(wrong, `A tie joins ${sfNoteLabel(a.e, clash)} to ${sfNoteLabel(wrong.e, clash)}. Tied notes should be the same pitch.`);
    } else report(a, `The tie on ${sfNoteLabel(a.e)} doesn't lead to a matching note. It may be a slur, or a note may be wrong.`);
  }
  for (const b of stops) {
    if (b.partner || explained.has(b)) continue;
    const prev = neighbors(b, -1);
    if (unsure(b, -1, prev)) continue;
    if (sameNext(b, prev.group)) {
      if (marksBothEnds) report(b, `The tie into ${sfNoteLabel(b.e)} is only marked on its second note, so the note plays again.`);
    } else report(b, `${sfNoteLabel(b.e)} is marked as tied from an earlier note, but no matching note comes before it.`);
  }
}

// A sharp, flat or natural holds for the rest of the bar on its own line or space. This looks for
// a later note there that sounds different with no new sign to say so. Printed signs are always
// taken as meant, so chromatic lines and courtesy signs are never questioned.
function sfRuleAccidentalCarry(part, pi, addFinding) {
  const measures = part.measures || [];
  // A file that never writes its signs down can't contradict them.
  if (!measures.some(m => (m.entries || []).some(e => e.accidental))) return;
  measures.forEach((m, mi) => {
    const told = new Set();
    for (const { e, last, plain } of sfAccidentalClashes(m.entries || [])) {
      const voice = e.voice || '1', key = `${e.staff || 1}|${voice}`;
      if (told.has(key)) continue;
      told.add(key);
      const now = sfNoteLabel(e, true);
      addFinding(mi, {
        rule: 'accidental_carry', severity: 'low', advisory: true, weight: 0, partIndex: pi,
        staff: e.staff || 1, voice, noteId: e.id,
        message: plain
          ? `This bar plays both ${sfNoteLabel(last, true)} and ${now}, with no sharp, flat or natural sign between them. Check which is right.`
          : `${sfNoteLabel(last, true)} is marked earlier in this bar, but a later one plays as ${now} with no new sign. Check which is right.`
      });
    }
  });
}

function sfAccidentalClashes(entries) {
  // Under an 8va line the written line and the sounding octave differ, so leave those bars alone.
  if (entries.some(e => e.kind === 'other' && /<octave-shift\b/.test(e.rawXml || ''))) return [];
  // A key or clef change, or a barline partway through, may start the signs afresh.
  const resets = entries.filter(e => e.kind === 'other' && e.onsetQ > 0.02 && (e.tag === 'attributes' ||
    (e.tag === 'barline' && !/location="(?:right|left)"/.test(e.rawXml || '')))).map(e => e.onsetQ);
  const alterOf = e => Number(e.alter) || 0;
  const notes = entries.filter(e => e.kind === 'note' && !e.isRest && !e.spoken && e.step);
  const signs = notes.filter(e => e.accidental);
  const out = [];
  for (const e of notes) {
    // A note held over from an earlier one keeps its pitch without a new sign.
    if (e.accidental || e.isGrace || e.isCue || (e.ties || []).includes('stop') || !Number.isInteger(alterOf(e))) continue;
    const since = Math.max(0, ...resets.filter(q => q <= e.onsetQ + 0.02)) - 0.02;
    const earlier = notes.filter(o => o.step === e.step && o.octave === e.octave && (o.staff || 1) === (e.staff || 1) &&
      (o.voice || '1') === (e.voice || '1') && !o.isGrace && !o.isCue && o.onsetQ >= since && o.onsetQ < e.onsetQ - 0.02);
    const latest = list => list.reduce((best, o) => (!best || o.onsetQ >= best.onsetQ ? o : best), null);
    const signed = latest(earlier.filter(o => o.accidental));
    const last = signed || latest(earlier.filter(o => !(o.ties || []).includes('stop')));
    if (!last || alterOf(last) === alterOf(e)) continue;
    // Any sign that agrees explains the note: in another voice, staff or octave, or on a grace note.
    if (signs.some(o => o.step === e.step && alterOf(o) === alterOf(e) &&
      o.onsetQ >= (signed ? last.onsetQ - 0.02 : since) && o.onsetQ <= e.onsetQ + 0.02)) continue;
    // With no sign in this voice, one on the same line in another voice makes the bar unclear.
    if (!signed && signs.some(o => o.step === e.step && o.octave === e.octave && o.onsetQ >= since && o.onsetQ <= e.onsetQ + 0.02)) continue;
    // A sign that disagrees with its own note is already flagged by accidental_anomaly.
    if (signed && SF_SIGN_ALTERS[last.accidental] !== alterOf(last)) continue;
    out.push({ e, last, plain: !signed });
  }
  return out;
}

// ---------- Consistency Engine (All 5 Rules)
function sfAnalyzeFlags(model, opts) {
  const options = opts || {};
  const parts = (model && model.parts) || [];
  let maxMeasures = 0;
  for (const p of parts) {
    if (p.measures && p.measures.length > maxMeasures) maxMeasures = p.measures.length;
  }

  const perMeasure = [];
  for (let mi = 0; mi < maxMeasures; mi++) {
    const firstPartM = parts[0] && parts[0].measures && parts[0].measures[mi];
    perMeasure.push({
      measureIndex: mi,
      measureNumber: (firstPartM && firstPartM.number) || String(mi + 1),
      findings: [],
      noteIds: []
    });
  }

  function addFinding(mi, finding) {
    const bucket = perMeasure[mi];
    // General lyric rules stay out of scan confidence, but explicit uncertain auto-fill marks are surfaced.
    if (!bucket || (/^(?:cross_part_)?lyric_/.test(finding.rule) && finding.rule !== 'lyric_uncertain_autofill')) return;
    bucket.findings.push(finding);
    if (!finding.advisory && finding.noteId && !bucket.noteIds.includes(finding.noteId)) {
      bucket.noteIds.push(finding.noteId);
    }
  }

  const isRuleEnabled = ruleName => {
    if (!options.rules) return true;
    if (Array.isArray(options.rules)) return options.rules.includes(ruleName);
    if (typeof options.rules === 'object') return options.rules[ruleName] !== false;
    return true;
  };

  const splitBars = parts.length ? sfSplitBarLengths(model) : new Map();
  for (let pi = 0; pi < parts.length; pi++) {
    const part = parts[pi];
    const measures = part.measures || [];
    const instKey =(options.instrument && options.instrument !== 'auto' && SF_INSTRUMENT_RANGES[options.instrument])
      ? options.instrument
      : sfDetectInstrument(part.name);
    const choirKey = (!options.instrument || options.instrument === 'auto')
      ? sfDetectChoirPart(part.name, measures[0])
      : null;

    let suppressNoteRangeForTenor = false;
    if (choirKey && isRuleEnabled('tenor_octave_clef')) {
      suppressNoteRangeForTenor = sfRuleTenorOctaveClef(part, pi, choirKey, addFinding);
    }
    if (choirKey && !suppressNoteRangeForTenor && isRuleEnabled('out_of_range')) {
      sfRuleChoirVoiceRange(part, pi, choirKey, addFinding);
    }
    const leapCheckOn = Array.isArray(options.rules)
      ? options.rules.includes('vocal_leap_check')
      : !!(options.rules && typeof options.rules === 'object' && options.rules.vocal_leap_check === true);
    if (choirKey && (isRuleEnabled('vocal_leap') || leapCheckOn)) {
      sfRuleVocalLeaps(part, pi, (mi, f) => {
        if (f.rule === 'vocal_leap_check' ? leapCheckOn : isRuleEnabled(f.rule)) addFinding(mi, f);
      });
    }
    if (choirKey && isRuleEnabled('voice_crossing')) {
      sfRuleVoiceCrossing(part, pi, choirKey, addFinding);
    }
    if (isRuleEnabled('silent_lower_staff')) {
      sfRuleSilentLowerStaff(part, pi, instKey, addFinding, sfStaffBase(parts, pi));
    }
    if (isRuleEnabled('tie_mismatch')) sfRuleTies(parts, pi, addFinding);
    if (isRuleEnabled('accidental_carry')) sfRuleAccidentalCarry(part, pi, addFinding);

    // Precompute pitched non-chord note counts for Rule 4 (rhythm_density_anomaly)
    const densityMeta = measures.map(m => {
      const beats = (m.time && m.time.beats) || 4;
      const bt = (m.time && m.time.beatType) || 4;
      const expectedQ = beats * 4 / bt;
      const pitched = (m.entries || []).filter(e => e.kind === 'note' && !e.isRest && !e.isChord && !e.isGrace);
      const rests = (m.entries || []).filter(e => e.kind === 'rest' && !e.isGrace);
      const count = pitched.length;
      const isWholeBarRest = count === 0 && (
        rests.length === 0 ||
        rests.some(r => r.measureRest || (r.type === 'whole' && !r.dots)) ||
        rests.reduce((acc, r) => acc + (r.durationQ || 0), 0) >= expectedQ - 0.01
      );
      const isWholeNoteCadence = count === 1 && (pitched[0].durationQ || 0) >= expectedQ - 0.01;
      // Clean phrase ending: all pitched notes are >= 1 quarter beat and a voice sums cleanly to expectedQ
      let hasCompleteVoice = false;
      const vSums = {};
      for (const e of m.entries || []) {
        if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord) continue;
        const vid = e.voice || '1';
        vSums[vid] = (vSums[vid] || 0) + (e.durationQ || 0);
      }
      for (const vid of Object.keys(vSums)) {
        if (Math.abs(vSums[vid] - expectedQ) <= 0.01) {
          hasCompleteVoice = true;
          break;
        }
      }
      const allNotesAtLeastQuarter = count > 0 && pitched.every(e => (e.durationQ || 0) >= 1 - 1e-6);
      const isCleanPhraseEnding = allNotesAtLeastQuarter && hasCompleteVoice;
      return { count, pitched, expectedQ, isWholeBarRest, isWholeNoteCadence, isCleanPhraseEnding };
    });

    // Track previous non-chord pitched note per voice across barlines for Rule 5 (implausible_leap)
    const prevByVoice = {};

    for (let mi = 0; mi < measures.length; mi++) {
      const m = measures[mi];
      const entries = m.entries || [];
      const bt = (m.time && m.time.beatType) || 4;
      const splitQ = splitBars.get(mi);
      const expectedQ = splitQ || ((m.time && m.time.beats) || 4) * 4 / bt;
      const beats = sfFormatBeats(expectedQ * bt / 4);
      const isPickup = !m.explicitFullBar && (mi === 0 || m.implicit || m.number === '0');
      const fifths = (m.key && m.key.fifths) || 0;

      // ----- Rule 1: duration_mismatch
      const typeQ = typeof SF_TYPE_TO_Q !== 'undefined' ? SF_TYPE_TO_Q : {
        whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25, '32nd': 0.125, '64th': 0.0625
      };
      const voices = {};
      const ensureRule1Voice = (vid, st) => {
        const key = String(vid || '1');
        const v = voices[key] || (voices[key] = {
          staff: st || 1, sumQ: 0, maxEndQ: 0, hasForward: false, items: [], forwards: [], durGlitches: []
        });
        if (st) v.staff = st;
        return v;
      };
      const streams = [];
      let curStream = null;
      for (const e of entries) {
        if (e.isAttributesSlot || (e.kind === 'other' && (e.tag === 'barline' || e.tag === 'sound' || e.tag === 'print' || (e.tag === 'direction' && e.tempoBpm > 0)))) continue;
        if (e.kind === 'backup') {
          curStream = { entries: [], staff: null, voice: null };
          streams.push(curStream);
          continue;
        }
        if (!curStream) {
          curStream = { entries: [], staff: null, voice: null };
          streams.push(curStream);
        }
        curStream.entries.push(e);
        if (curStream.staff == null && (e.kind === 'note' || e.kind === 'rest' || (e.kind === 'forward' && e.staff))) {
          curStream.staff = e.staff || 1;
        }
        if (curStream.voice == null && (e.kind === 'note' || e.kind === 'rest' || (e.kind === 'forward' && e.voice)) && e.voice) {
          curStream.voice = String(e.voice);
        }
      }
      for (const s of streams) {
        const sStaff = s.staff || 1;
        const sVoice = s.voice || (sStaff === 2 ? '5' : '1');
        for (const e of s.entries) {
          if (e.kind === 'forward') {
            if (!((e.durationQ || 0) > 0 || (e.durationDivs || 0) > 0)) continue;
            const st = e.staff || sStaff;
            const vid = e.voice ? String(e.voice) : sVoice;
            const v = ensureRule1Voice(vid, st);
            v.hasForward = true;
            const onsetQ = Number(e.onsetQ) || 0;
            const durQ = Number(e.durationQ) || 0;
            v.maxEndQ = Math.max(v.maxEndQ, onsetQ + durQ);
            v.forwards.push({ id: e.id, onsetQ, durationQ: durQ, isExplicitGap: !!e.isGap });
            continue;
          }
          if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord) continue;
          const st = e.staff || sStaff;
          const vid = String(e.voice || sVoice);
          const v = ensureRule1Voice(vid, st);
          const onsetQ = Number(e.onsetQ) || 0;
          const durQ = Number(e.durationQ) || 0;
          v.sumQ += durQ;
          v.maxEndQ = Math.max(v.maxEndQ, onsetQ + durQ);
          v.items.push(e);
          if (!e.measureRest && !e.timeModification && e.type && typeQ[e.type]) {
            const dotFactor = e.dots === 2 ? 1.75 : (e.dots === 1 ? 1.5 : 1);
            const writtenQ = typeQ[e.type] * dotFactor;
            if (Math.abs(writtenQ - durQ) > 0.02) {
              v.durGlitches.push({ id: e.id, kind: e.isRest ? 'rest' : 'note', type: e.type, onsetQ, durQ, writtenQ });
            }
          }
        }
      }

      const staffComplete = new Set();
      const voicesPerStaff = {};
      for (const vid of Object.keys(voices)) {
        const v = voices[vid];
        if (!v.items.length) continue;
        voicesPerStaff[v.staff] = (voicesPerStaff[v.staff] || 0) + 1;
        const isWholeRestBar = v.items.length === 1 && v.items[0].isRest && (
          v.items[0].measureRest || (v.items[0].type === 'whole' && !v.items[0].dots)
        );
        if (isWholeRestBar || (Math.abs(v.sumQ - expectedQ) <= 0.01 && Math.abs(v.maxEndQ - expectedQ) <= 0.01)) {
          staffComplete.add(v.staff || 1);
        }
      }

      // Piano music often splits one staff into two layers and leaves the second layer's rests
      // out. That plays correctly when the layers together leave no silent stretch, so it gets a
      // gentle "worth a look" note instead of an error.
      const staffCoveredByLayers = new Set();
      const staffOverfills = new Set();
      for (const st of Object.keys(voicesPerStaff).map(Number)) {
        if (voicesPerStaff[st] < 2 || staffComplete.has(st)) continue;
        const spans = [];
        for (const v of Object.values(voices)) {
          if ((v.staff || 1) !== st) continue;
          if (v.maxEndQ > expectedQ + 0.01) staffOverfills.add(st);
          for (const it of v.items) {
            const on = Number(it.onsetQ) || 0;
            const d = Number(it.durationQ) || 0;
            if (d > 0) spans.push([on, on + d]);
          }
        }
        spans.sort((a, b) => a[0] - b[0]);
        let reach = 0;
        for (const [a, b] of spans) {
          if (a > reach + 0.01) break;
          reach = Math.max(reach, b);
        }
        if (reach >= expectedQ - 0.01) staffCoveredByLayers.add(st);
      }
      const layerNoteDone = new Set();

      for (const vid of Object.keys(voices)) {
        const v = voices[vid];
        if (!v.items.length) continue;
        const isWholeRestBar = v.items.length === 1 && v.items[0].isRest && (
          v.items[0].measureRest || (v.items[0].type === 'whole' && !v.items[0].dots)
        );
        if (isWholeRestBar) continue;

        const overfill = v.maxEndQ > expectedQ + 0.01;
        const hasExplicitGap = v.forwards.some(f => f.isExplicitGap);
        const vStaff = v.staff || 1;
        // Printed music often leaves out a second voice's rests, so a short second voice is fine
        // when another voice fills the bar. The staff's main voice is written out in full.
        const isMainVoice = v.items.length > 1 &&
          !Object.keys(voices).some(o => voices[o].items.length && (voices[o].staff || 1) === vStaff && Number(o) < Number(vid));
        const shortOrGap = (!isPickup || hasExplicitGap) && (isMainVoice || !staffComplete.has(vStaff)) &&
          (v.sumQ < expectedQ - 0.01 || v.maxEndQ < expectedQ - 0.01);
        if (!overfill && shortOrGap && staffCoveredByLayers.has(vStaff) && !staffOverfills.has(vStaff)) {
          if (isRuleEnabled('duration_mismatch') && !layerNoteDone.has(vStaff)) {
            layerNoteDone.add(vStaff);
            const layers = Object.entries(voices).filter(([, lv]) => (lv.staff || 1) === vStaff && lv.items.length);
            const main = layers.reduce((best, cur) => (!best || cur[1].sumQ > best[1].sumQ ? cur : best), null);
            const side = layers.filter(l => l !== main).reduce((best, cur) => (!best || cur[1].sumQ < best[1].sumQ ? cur : best), null);
            const sideNote = side ? side[1].items.find(it => !it.isRest) : null;
            const staffName = (parts.length > 1 || (part.staves || 1) > 1) ? `Staff ${sfStaffBase(parts, pi) + vStaff}` : 'This staff';
            const how = sideNote && main
              ? ` To join them, click the note on beat ${sfFormatBeats((Number(sideNote.onsetQ) || 0) * bt / 4 + 1)} and choose Move \u2192 V${main[0]} in the editor.`
              : '';
            addFinding(mi, {
              rule: 'duration_mismatch',
              severity: 'low',
              advisory: true,
              weight: 0,
              partIndex: pi,
              staff: vStaff,
              voice: side ? side[0] : vid,
              noteId: sideNote ? sideNote.id : null,
              hiddenCause: 'split_layers',
              message: `${staffName} is split into two layers. It plays correctly, but the notes may look disconnected.${how}`
            });
          }
        } else if (overfill || shortOrGap) {
          if (isRuleEnabled('duration_mismatch')) {
            const actualQ = overfill ? v.maxEndQ : v.sumQ;
            const actualBeats = actualQ * bt / 4;
            const lastItem = v.items[v.items.length - 1];
            // Count staves top to bottom ("Staff 3") rather than using part names like
            // "Voice" or "Piano", which teachers found hard to match to the page.
            const showPart = parts.length > 1 || (part.staves || 1) > 1;
            const staffLbl = showPart ? `Staff ${sfStaffBase(parts, pi) + (v.staff || 1)}` : '';
            const showVoice = (voicesPerStaff[v.staff] || 0) > 1 || v.forwards.length > 0 || v.durGlitches.length > 0;
            const scope = [staffLbl, showVoice ? `voice ${vid}` : ''].filter(Boolean).join(', ');
            let message;
            let hiddenCause = null;
            let noteId = lastItem ? lastItem.id : null;
            if (v.forwards.length > 0) {
              hiddenCause = 'forward_gap';
              const g = v.forwards[0];
              const gBeats = sfFormatBeats(g.durationQ * bt / 4);
              const gAt = sfFormatBeats(g.onsetQ * bt / 4 + 1);
              const gWord = v.forwards.length > 1 ? `${v.forwards.length} hidden gaps (first: ${gBeats}-beat at beat ${gAt})` : `a hidden ${gBeats}-beat gap at beat ${gAt}`;
              message = overfill
                ? `${scope ? scope + ' ' : `Bar ${m.number} `}has ${sfBeatsWord(actualBeats)} instead of ${beats} (includes ${gWord}).`
                : `${scope ? scope + ' ' : `Bar ${m.number} `}has ${gWord} (${sfFormatBeats(actualBeats)} of ${beats} beats filled).`;
            } else if (v.durGlitches.length > 0) {
              hiddenCause = 'duration_glitch';
              const gl = v.durGlitches[0];
              const glAt = sfFormatBeats(gl.onsetQ * bt / 4 + 1);
              const glBeats = sfFormatBeats(gl.durQ * bt / 4);
              noteId = gl.id;
              message = `${scope ? scope + ' ' : `Bar ${m.number} `}has ${sfBeatsWord(actualBeats)} instead of ${beats} — ${gl.kind} at beat ${glAt} looks like a ${gl.type} but counts as ${glBeats} beat${glBeats === '1' ? '' : 's'}.`;
            } else {
              message = `${scope ? scope + ' ' : `Bar ${m.number} `}has ${sfBeatsWord(actualBeats)} instead of ${beats}.`;
            }
            if (splitQ) {
              message += mi === measures.length - 1 && !splitBars.has(mi - 1)
                ? ' The pickup at the start has the rest of this bar.' : ' The printed bar is split across two lines.';
            }
            addFinding(mi, {
              rule: 'duration_mismatch',
              severity: 'high',
              weight: SF_FLAG_WEIGHTS.duration_mismatch,
              partIndex: pi,
              staff: v.staff,
              voice: vid,
              noteId,
              gapIds: v.forwards.map(f => f.id),
              hiddenCause,
              actualBeats: Math.round(actualBeats * 100) / 100,
              expectedBeats: beats,
              message
            });
          }
        }
      }

      // ----- Rule 2: accidental_anomaly (only double accidentals or written accidental contradicting pitch <alter>)
      const accToAlter = {
        sharp: 1,
        flat: -1,
        natural: 0,
        'double-sharp': 2,
        'flat-flat': -2,
        'double-flat': -2
      };
      for (const e of entries) {
        if (e.kind !== 'note' || e.isRest || e.spoken || !e.step || !isFinite(e.octave)) continue;
        if (!e.accidental) continue;
        const curAlt = Number(e.alter) || 0;
        const expectedAlt = Object.prototype.hasOwnProperty.call(accToAlter, e.accidental)
          ? accToAlter[e.accidental]
          : null;
        let reason = null;
        if (Math.abs(curAlt) >= 2 || e.accidental === 'double-sharp' || e.accidental === 'flat-flat' || e.accidental === 'double-flat') {
          reason = `Unusual double accidental (${e.accidental}) on ${e.step}${e.octave}.`;
        } else if (expectedAlt !== null && curAlt !== expectedAlt) {
          reason = `Accidental (${e.accidental}) disagrees with pitch alteration on ${e.step}${e.octave}.`;
        }
        if (reason && isRuleEnabled('accidental_anomaly')) {
          addFinding(mi, {
            rule: 'accidental_anomaly',
            severity: 'medium',
            weight: SF_FLAG_WEIGHTS.accidental_anomaly,
            partIndex: pi,
            voice: e.voice || '1',
            noteId: e.id,
            message: reason
          });
        }
      }

      // ----- Rule 3: out_of_range (skip if handled by choir voice range / tenor octave clef, or keyboard/piano grand-staff parts)
      const isKeyboard = sfIsKeyboardPart(part, instKey);
      if (!choirKey && !isKeyboard && isRuleEnabled('out_of_range')) {
        for (const e of entries) {
          if (e.kind !== 'note' || e.isRest || e.isCue || e.spoken || !isFinite(e.midi)) continue;
          const range = (instKey !== 'auto' && SF_INSTRUMENT_RANGES[instKey])
            ? SF_INSTRUMENT_RANGES[instKey]
            : sfClefFallbackRange(m, e.staff || 1);
          if (e.midi < range.min || e.midi > range.max) {
            const dir = e.midi < range.min ? 'below' : 'above';
            addFinding(mi, {
              rule: 'out_of_range',
              severity: 'high',
              weight: SF_FLAG_WEIGHTS.out_of_range,
              partIndex: pi,
              voice: e.voice || '1',
              noteId: e.id,
              message: `${sfFormatMidiNote(e.midi)} is ${dir} the practical ${range.label} range.`
            });
          }
        }
      }

      // ----- Rule 4: rhythm_density_anomaly
      if (measures.length >= 3) {
        const curMeta = densityMeta[mi];
        const neighborCounts = [];
        for (let d = -2; d <= 2; d++) {
          if (d === 0) continue;
          const nj = mi + d;
          if (nj >= 0 && nj < measures.length) {
            neighborCounts.push(densityMeta[nj].count);
          }
        }
        if (neighborCounts.length >= 2) {
          const med = sfMedian(neighborCounts);
          const tooDense = med > 0 && curMeta.count >= 8 && curMeta.count >= 3 * med;
          const tooSparse = med >= 8 && curMeta.count > 0 && curMeta.count <= 0.25 * med &&
            !curMeta.isWholeBarRest && !curMeta.isWholeNoteCadence && !curMeta.isCleanPhraseEnding;

          if ((tooDense || tooSparse) && isRuleEnabled('rhythm_density_anomaly')) {
            const firstNote = curMeta.pitched[0] || null;
            // Optional check only: a fast run or melisma looks exactly like this, and
            // real misreads here almost always break the beat count too (caught above).
            addFinding(mi, {
              rule: 'rhythm_density_anomaly',
              severity: 'low',
              advisory: true,
              weight: 0,
              partIndex: pi,
              voice: (firstNote && firstNote.voice) || '1',
              noteId: firstNote ? firstNote.id : null,
              message: tooDense
                ? `Bar ${m.number} has many more notes than the bars around it. Fine if it's a fast passage.`
                : `Bar ${m.number} has far fewer notes than the bars around it. Check that no notes are missing.`
            });
          }
        }
      }

      // ----- Rule 5: implausible_leap (> 24 semitones between consecutive non-chord notes in same part, staff & voice)
      if (!isKeyboard) {
        for (const e of entries) {
          if (e.isGrace) continue;
          const vid = e.voice || '1';
          const voiceKey = `${e.staff || 1}:${vid}`;
          if (e.kind === 'rest') {
            // A full-measure rest resets phrasing; short rests don't mask OMR octave glitches
            if (e.measureRest || (e.durationQ || 0) >= expectedQ - 0.01) {
              prevByVoice[voiceKey] = null;
            }
            continue;
          }
          if (e.kind !== 'note' || e.isRest || e.isChord || e.spoken || !isFinite(e.midi)) continue;
          const prev = prevByVoice[voiceKey];
          if (prev && isFinite(prev.midi)) {
            const leap = Math.abs(e.midi - prev.midi);
            if (leap > 24 && isRuleEnabled('implausible_leap')) {
              addFinding(mi, {
                rule: 'implausible_leap',
                severity: 'high',
                weight: SF_FLAG_WEIGHTS.implausible_leap,
                partIndex: pi,
                voice: vid,
                noteId: e.id,
                message: `Large jump of ${leap} semitones (${sfFormatMidiNote(prev.midi)} to ${sfFormatMidiNote(e.midi)}).`
              });
            }
          }
          prevByVoice[voiceKey] = e;
        }
      }
    }
  }

  if (typeof sfAnalyzeCrossPartConsensus === 'function') {
    const crossReport = sfAnalyzeCrossPartConsensus(model, options);
    for (const f of (crossReport && crossReport.findings) || []) {
      addFinding(f.measureIndex, f.rule === 'cross_part_rhythm_mismatch' ? { ...f, advisory: true } : f);
    }
  }
  if (options.alternateModels && options.alternateModels.length && typeof sfCompareOcrRuns === 'function') {
    const runReport = sfCompareOcrRuns([model].concat(options.alternateModels), options);
    for (const f of (runReport && runReport.findings) || []) {
      addFinding(f.measureIndex, f);
    }
  }

  // Things the teacher said this song doesn't have (web/scan-song-asks.js).
  if (options.songAnswers) for (const f of sfSongAskFindings(model, options.songAnswers)) addFinding(f.measureIndex, f);
  // Automatic fixes the teacher asked to check (web/scan-repair-asks.js).
  if (options.songAnswers && typeof sfRepairFindings === 'function') {
    for (const f of sfRepairFindings(model, options.scanHints, options.songAnswers)) addFinding(f.measureIndex, f);
  }

  // Flag any auto-filled lyric syllables the scanner marked as uncertain.
  for (let pi = 0; pi < parts.length; pi++) {
    const pMeasures = (parts[pi] && parts[pi].measures) || [];
    for (let mi = 0; mi < pMeasures.length; mi++) {
      for (const e of (pMeasures[mi].entries || [])) {
        if (e.kind !== 'note' || e.isRest || !Array.isArray(e.lyrics)) continue;
        for (const lyr of e.lyrics) {
          if (lyr && lyr.uncertain && lyr.text && lyr.text.trim()) {
            addFinding(mi, {
              rule: 'lyric_uncertain_autofill',
              severity: 'medium',
              weight: SF_FLAG_WEIGHTS.lyric_uncertain_autofill,
              partIndex: pi,
              voice: e.voice || '1',
              noteId: e.id,
              verse: String(lyr.number || '1'),
              message: `Check auto-filled lyric "${lyr.text.trim()}" — scanner wasn't sure.`
            });
          }
        }
      }
    }
  }

  let flaggedCount = 0;
  let confSum = 0;
  const measuresOut = perMeasure.map(bucket => {
    let penalty = 0;
    let hasHigh = false;
    for (const f of bucket.findings) {
      if (f.advisory) continue;
      penalty += f.weight || 0.25;
      if (f.severity === 'high') hasHigh = true;
    }
    const confidence = Math.max(0, Math.round((1 - Math.min(1, penalty)) * 100) / 100);
    const flagged = bucket.findings.some(f => !f.advisory);
    const level = !flagged ? 'clean' : ((confidence <= 0.55 || hasHigh) ? 'high' : 'medium');
    if (flagged) flaggedCount++;
    confSum += confidence;
    return {
      measureIndex: bucket.measureIndex,
      measureNumber: bucket.measureNumber,
      confidence,
      level,
      flagged,
      findings: bucket.findings,
      noteIds: bucket.noteIds
    };
  });

  if (typeof sfDetectSplitMeasures === 'function') {
    const splits = sfDetectSplitMeasures(model) || [];
    for (const sp of splits) {
      const iA = sp.firstMeasureIndex;
      const iB = sp.secondMeasureIndex;
      const mA = measuresOut[iA];
      const mB = measuresOut[iB];
      if (!mB) continue;
      let attached = false;
      for (const f of mB.findings || []) {
        if (f && f.rule === 'duration_mismatch') {
          f.splitMergeWith = iA;
          f.suggestion = 'Merge with previous bar — ' + sp.label + '.';
          attached = true;
        }
      }
      const aHasDur = !!(mA && (mA.findings || []).some(f => f && f.rule === 'duration_mismatch'));
      if (!attached && !aHasDur) {
        const wasFlagged = mB.flagged;
        const w = SF_FLAG_WEIGHTS.split_measure || 0.45;
        mB.findings.push({
          rule: 'split_measure',
          severity: 'high',
          weight: w,
          partIndex: 0,
          voice: '1',
          noteId: null,
          splitMergeWith: iA,
          message: sp.label + '.',
          suggestion: 'Merge with previous bar to combine them.'
        });
        mB.flagged = true;
        mB.level = 'high';
        const oldPenalty = mB.findings.slice(0, -1).reduce((acc, f) => acc + (f.advisory ? 0 : f.weight || 0.25), 0);
        mB.confidence = Math.max(0, Math.round((1 - Math.min(1, oldPenalty + w)) * 100) / 100);
        if (!wasFlagged) flaggedCount++;
      } else if (!attached && aHasDur && mA) {
        for (const f of mA.findings || []) {
          if (f && f.rule === 'duration_mismatch') {
            f.splitMergeWith = iA;
            f.suggestion = 'Merge with next bar — ' + sp.label + '.';
          }
        }
      }
    }
    confSum = measuresOut.reduce((acc, m) => acc + m.confidence, 0);
  }

  const overallConfidence = measuresOut.length
    ? Math.round((confSum / measuresOut.length) * 100) / 100
    : 1;

  return {
    measures: measuresOut,
    flaggedCount,
    overallConfidence
  };
}

function sfFlagReviewPriority(finding) {
  if (finding.advisory) return 2;
  return finding.rule === 'duration_mismatch' || finding.rule === 'split_measure' ? 0 : 1;
}

// ---------- Verification Save Gate
function sfFindingsSignature(findings) {
  if (!findings || !findings.length) return '';
  return findings.filter(f => !f.advisory)
    .map(f => `${f.rule}:${f.noteId || ''}:${f.message || ''}`).sort().join('|');
}

class SfSaveGate {
  constructor(flagReport) {
    this._records = new Map();
    const list = (flagReport && flagReport.measures) || [];
    for (const m of list) {
      this._records.set(m.measureIndex, {
        measureIndex: m.measureIndex,
        measureNumber: m.measureNumber || String(m.measureIndex + 1),
        flagged: !!m.flagged,
        currentlyFlagged: !!m.flagged,
        visited: false,
        status: m.flagged ? 'pending' : 'clean',
        confidence: typeof m.confidence === 'number' ? m.confidence : 1,
        level: m.level || (m.flagged ? 'medium' : 'clean'),
        findings: (m.findings || []).slice(),
        _sig: sfFindingsSignature(m.findings),
        visitedAt: null,
        resolvedAt: null
      });
    }
  }

  _ensure(measureIndex) {
    if (!this._records.has(measureIndex)) {
      this._records.set(measureIndex, {
        measureIndex,
        measureNumber: String(measureIndex + 1),
        flagged: false,
        currentlyFlagged: false,
        visited: false,
        status: 'clean',
        confidence: 1,
        level: 'clean',
        findings: [],
        _sig: '',
        visitedAt: null,
        resolvedAt: null
      });
    }
    return this._records.get(measureIndex);
  }

  visitMeasure(measureIndex) {
    const rec = this._ensure(measureIndex);
    rec.visited = true;
    if (!rec.visitedAt) rec.visitedAt = new Date().toISOString();
    return this.getMeasureState(measureIndex);
  }

  confirmMeasure(measureIndex) {
    const rec = this._ensure(measureIndex);
    const now = new Date().toISOString();
    rec.visited = true;
    if (!rec.visitedAt) rec.visitedAt = now;
    if (rec.flagged || rec.currentlyFlagged) {
      rec.status = 'confirmed';
      rec.resolvedAt = now;
    }
    return this.getMeasureState(measureIndex);
  }

  markFixed(measureIndex) {
    const rec = this._ensure(measureIndex);
    const now = new Date().toISOString();
    rec.visited = true;
    if (!rec.visitedAt) rec.visitedAt = now;
    rec.status = 'fixed';
    rec.resolvedAt = now;
    return this.getMeasureState(measureIndex);
  }

  recheckMeasure(measureIndex) {
    const rec = this._records.get(measureIndex);
    if (rec && (rec.flagged || rec.currentlyFlagged)) {
      rec.status = 'pending';
      rec.visited = false;
      rec.resolvedAt = null;
    }
    return this.getMeasureState(measureIndex);
  }

  flagForReview(measureIndex, reason) {
    const rec = this._ensure(measureIndex);
    const msg = String(reason || 'Marked for review while scanning');
    rec.flagged = true;
    rec.currentlyFlagged = true;
    rec.status = 'pending';
    rec.visited = false;
    rec.resolvedAt = null;
    if (rec.level === 'clean') rec.level = 'high';
    if (!rec.findings.some(f => f && f.rule === 'teacher_check' && f.message === msg)) {
      rec.findings.push({ rule: 'teacher_check', severity: 'high', message: msg });
    }
    rec._sig = sfFindingsSignature(rec.findings);
    return this.getMeasureState(measureIndex);
  }

  // Decisions are kept by bar position, so they move along when bars are added or taken out.
  _shiftFrom(index, by) {
    if (!Number.isInteger(index) || index < 0) return;
    const next = new Map();
    for (const [k, rec] of this._records) {
      if (k >= index) {
        rec.measureIndex = k + by;
        rec.measureNumber = String(k + by + 1);
      }
      next.set(rec.measureIndex, rec);
    }
    this._records = next;
  }

  insertMeasure(newIndex) {
    this._shiftFrom(newIndex, 1);
  }

  removeMeasure(measureIndex) {
    this._records.delete(measureIndex);
    this._shiftFrom(measureIndex + 1, -1);
  }

  mergeMeasure(firstIndex) {
    this.removeMeasure(firstIndex + 1);
  }

  syncFlags(newFlagReport, editedMeasureIndex) {
    const list = (newFlagReport && newFlagReport.measures) || [];
    const now = new Date().toISOString();

    if (list.length > 0) {
      for (const k of [...this._records.keys()]) {
        if (k >= list.length) this._records.delete(k);
      }
    }

    for (const m of list) {
      const mi = m.measureIndex;
      const sig = sfFindingsSignature(m.findings);
      const existing = this._records.get(mi);

      if (!existing) {
        this._records.set(mi, {
          measureIndex: mi,
          measureNumber: m.measureNumber || String(mi + 1),
          flagged: !!m.flagged,
          currentlyFlagged: !!m.flagged,
          visited: mi === editedMeasureIndex,
          status: m.flagged ? 'pending' : 'clean',
          confidence: typeof m.confidence === 'number' ? m.confidence : 1,
          level: m.level || (m.flagged ? 'medium' : 'clean'),
          findings: (m.findings || []).slice(),
          _sig: sig,
          visitedAt: mi === editedMeasureIndex ? now : null,
          resolvedAt: null
        });
        continue;
      }

      const teacherChecks = existing.findings.filter(f => f && f.rule === 'teacher_check');
      const hasTeacherCheck = teacherChecks.length > 0;
      const incomingFindings = (m.findings || []).slice();
      const mergedFindings = hasTeacherCheck
        ? incomingFindings.concat(
            teacherChecks.filter(tc => !incomingFindings.some(f => f && f.rule === 'teacher_check' && f.message === tc.message))
          )
        : incomingFindings;
      const mergedSig = sfFindingsSignature(mergedFindings);
      const effectiveFlagged = !!m.flagged || hasTeacherCheck;

      const prevSig = existing._sig;
      const wasCurrentlyFlagged = existing.currentlyFlagged;
      existing.measureNumber = m.measureNumber || existing.measureNumber;
      existing.confidence = typeof m.confidence === 'number' ? m.confidence : 1;
      existing.level = m.level || (effectiveFlagged ? 'medium' : 'clean');
      if (hasTeacherCheck && existing.level === 'clean') existing.level = 'high';
      existing.findings = mergedFindings;
      existing._sig = mergedSig;

      if (m.flagged) {
        if (!wasCurrentlyFlagged) {
          // Newly introduced flag on a previously clean or fixed measure -> re-block save!
          existing.flagged = true;
          existing.currentlyFlagged = true;
          existing.status = 'pending';
          existing.resolvedAt = null;
          if (mi !== editedMeasureIndex) {
            existing.visited = false;
            existing.visitedAt = null;
          }
        } else if (mi === editedMeasureIndex && mergedSig !== prevSig) {
          // Edited measure still has new/different flags -> require fresh confirmation or fix
          existing.status = 'pending';
          existing.resolvedAt = null;
        }
      } else if (hasTeacherCheck) {
        // Preserve manual teacher_check flags even when automated analysis reports the measure clean
        existing.flagged = true;
        existing.currentlyFlagged = true;
        if (existing.status !== 'confirmed' && existing.status !== 'fixed') {
          existing.status = 'pending';
          existing.resolvedAt = null;
        }
      } else {
        existing.currentlyFlagged = false;
        if (wasCurrentlyFlagged) {
          if (mi === editedMeasureIndex || existing.visited) {
            existing.flagged = true;
            existing.visited = true;
            if (!existing.visitedAt) existing.visitedAt = now;
            existing.status = 'fixed';
            existing.resolvedAt = now;
          } else {
            // Cleared indirectly without visiting (e.g. neighbor density stabilized)
            existing.flagged = false;
            existing.status = 'clean';
            existing.resolvedAt = null;
          }
        }
      }
    }
  }

  getMeasureState(measureIndex) {
    const rec = this._records.get(measureIndex);
    if (!rec) return null;
    return {
      measureIndex: rec.measureIndex,
      measureNumber: rec.measureNumber,
      flagged: rec.flagged,
      currentlyFlagged: rec.currentlyFlagged,
      visited: rec.visited,
      status: rec.status,
      confidence: rec.confidence,
      level: rec.level,
      findings: rec.findings.slice(),
      visitedAt: rec.visitedAt,
      resolvedAt: rec.resolvedAt
    };
  }

  getUnresolvedMeasures() {
    const unresolved = [];
    for (const rec of this._records.values()) {
      if (!rec.flagged && !rec.currentlyFlagged) continue;
      const resolved = rec.visited && (rec.status === 'confirmed' || rec.status === 'fixed');
      if (!resolved) unresolved.push(rec.measureIndex);
    }
    unresolved.sort((a, b) => a - b);
    return unresolved;
  }

  remainingCount() {
    return this.getUnresolvedMeasures().length;
  }

  canSave() {
    return this.getUnresolvedMeasures().length === 0;
  }

  exportLog() {
    const out = [];
    const sorted = [...this._records.values()].sort((a, b) => a.measureIndex - b.measureIndex);
    for (const rec of sorted) {
      if (!rec.flagged && !rec.currentlyFlagged) continue;
      out.push({
        measureIndex: rec.measureIndex,
        measureNumber: rec.measureNumber,
        flagged: true,
        currentlyFlagged: rec.currentlyFlagged,
        visited: rec.visited,
        status: rec.status,
        confidence: rec.confidence,
        level: rec.level,
        findings: rec.findings.slice(),
        visitedAt: rec.visitedAt,
        resolvedAt: rec.resolvedAt
      });
    }
    return out;
  }
}
