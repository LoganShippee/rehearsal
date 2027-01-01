'use strict';

// Pure constants, formatting, audio-preview, and score-query helpers for Scan & Fix UI.
// Extracted from web/scan-ui.js; loaded before web/scan-ui.js via SCAN_FIX_FILES.

(function () {
  const SCAN_PROTOTYPE = !!(typeof window !== 'undefined' && window.REHEARSAL_RUNTIME && window.REHEARSAL_RUNTIME.scanPrototype);
  const ALLOW_FULL_SCAN_MODE = !SCAN_PROTOTYPE;

  const DEFAULT_INSTRUMENTS = [
    ['auto', 'Auto-detect (all parts)'],
    ['choir', 'Choir / Vocal (SATB)'],
    ['flute', 'Flute'],
    ['piccolo', 'Piccolo'],
    ['oboe', 'Oboe'],
    ['bassoon', 'Bassoon'],
    ['clarinet', 'Bb Clarinet'],
    ['bass_clarinet', 'Bb Bass Clarinet'],
    ['alto_sax', 'Eb Alto Saxophone'],
    ['tenor_sax', 'Bb Tenor Saxophone'],
    ['bari_sax', 'Eb Baritone Saxophone'],
    ['trumpet', 'Bb Trumpet'],
    ['french_horn', 'F Horn'],
    ['trombone', 'Trombone'],
    ['euphonium', 'Euphonium / Baritone'],
    ['tuba', 'Tuba'],
    ['mallets', 'Mallets / Bells']
  ];

  const DURATIONS = [
    ['whole', 'Whole', 0xe1d2],
    ['half', 'Half', 0xe1d3],
    ['quarter', 'Quarter', 0xe1d5],
    ['eighth', 'Eighth', 0xe1d7],
    ['16th', 'Sixteenth', 0xe1d9]
  ];

  const DUR_LABELS = {
    whole: 'Whole',
    half: 'Half',
    quarter: 'Quarter',
    eighth: '8th',
    '16th': '16th',
    '32nd': '32nd'
  };

  const ACCIDENTALS = [
    ['natural', 0xe261],
    ['sharp', 0xe262],
    ['flat', 0xe260]
  ];

  const musicGlyph = code => `<span class="sf-music-glyph" aria-hidden="true">${String.fromCodePoint(code)}</span>`;

  function hEsc(s) {
    if (typeof esc === 'function') return esc(s);
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function iconHtml(name, fallback) {
    if (typeof IC === 'function') {
      const s = IC('ico:' + name);
      if (s) return s;
    }
    return fallback || '';
  }

  function getInstrumentList() {
    if (typeof SF_INSTRUMENT_RANGES !== 'undefined' && SF_INSTRUMENT_RANGES) {
      return DEFAULT_INSTRUMENTS.map(([k, label]) => [k, SF_INSTRUMENT_RANGES[k]?.label || label]);
    }
    return DEFAULT_INSTRUMENTS;
  }

  function formatSpokenCuesWarning(cues) {
    if (!Array.isArray(cues) || !cues.length) return '';
    const claps = cues.filter(c => c && c.kind === 'percussion');
    const missing = claps.flatMap(c => c.missingPages || []);
    const words = [...new Set(cues.filter(c => !(c && c.missingPages && c.missingPages.length))
      .map(c => c && c.text ? c.text : String(c || '')).filter(Boolean)
      // "clap" says nothing more once "hand claps" is listed or its line is known to be missing.
      .filter(text => !claps.some(c => c.text !== text && c.text.includes(text.replace(/s$/, ''))))
    )].slice(0, 6);
    const out = [];
    if (missing.length) {
      out.push(`A clapping or stomping line may be missing, starting on page ${Math.min(...missing)}. The scan can't read one-line staffs yet, so compare with the original.`);
    }
    if (words.length) {
      out.push(`Some notes may be spoken or clapped, not sung (${words.join(', ')}). Click the first bar, Shift-click the last, then choose Spoken.`);
    }
    return out.join(' ');
  }

  function summarizeAutoRepairs(repairs) {
    if (!Array.isArray(repairs) || !repairs.length) return '';
    let tuplets = 0, keys = 0, times = 0, other = 0;
    for (const r of repairs) {
      const k = String(r?.kind || '');
      if (k === 'tuplet') tuplets++;
      else if (k.startsWith('key_signature')) keys++;
      else if (k.startsWith('time_signature')) times++;
      else other++;
    }
    const parts = [];
    if (tuplets) parts.push(`${tuplets} tuplet group${tuplets === 1 ? '' : 's'}`);
    if (keys) parts.push(`${keys} key signature${keys === 1 ? '' : 's'}`);
    if (times) parts.push(`${times} time signature${times === 1 ? '' : 's'}`);
    if (other) parts.push(`${other} other fix${other === 1 ? '' : 'es'}`);
    return parts.length ? `Auto-fixed ${parts.join(', ')}` : '';
  }

  function formatDurationMs(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m > 0 ? `${m}m ${r}s` : `${r}s`;
  }

  function formatNotePitch(entry) {
    if (!entry) return 'Note';
    if (entry.isRest) return 'Rest';
    const accMap = { '-2': '♭♭', '-1': '♭', '0': '', '1': '♯', '2': '𝄪' };
    const alt = accMap[String(entry.alter || 0)] || '';
    return `${entry.step || ''}${alt}${entry.octave != null ? entry.octave : ''}`;
  }

  function friendlyStage(stage, status) {
    if (status === 'queued') return 'Waiting in line…';
    if (stage === 'preparing') return 'Preparing page…';
    if (stage === 'merging') return 'Combining pages and parts…';
    if (stage === 'lyrics') return 'Matching lyrics to notes…';
    if (stage === 'exporting') return 'Exporting MusicXML…';
    if (stage === 'validating') return 'Checking extracted notes…';
    if (stage === 'completed') return 'Done';
    if (stage === 'omr' || stage === 'scanning' || status === 'processing') return 'Reading music notation…';
    return 'Scanning sheet music…';
  }

  function slugFileName(title) {
    const clean = String(title || 'Scanned Score')
      .replace(/[\/\\:*?"<>|]/g, '-')
      .replace(/\s+/g, ' ')
      .trim();
    return clean || 'Scanned Score';
  }

  function unlockAudioContext() {
    try {
      const c = typeof acForPlayback === 'function' ? acForPlayback() : (typeof ac === 'function' ? ac() : null);
      if (c && c.state !== 'running' && typeof c.resume === 'function') {
        c.resume().catch(() => {});
      }
      return c;
    } catch {
      return null;
    }
  }

  async function previewMidiNote(midi) {
    if (!isFinite(midi) || midi <= 0) return;
    if (typeof spPianoReady !== 'function' || typeof spPianoNote !== 'function' || typeof ac !== 'function') return;
    try {
      const ctx = unlockAudioContext() || ac();
      if (ctx.state === 'suspended' && ctx.resume) await ctx.resume();
      await spPianoReady([midi]);
      const dest = typeof musicOut === 'function' ? musicOut(ctx) : ctx.destination;
      spPianoNote(dest, ctx.currentTime + 0.01, midi, 0.32, 0.72);
    } catch { }
  }

  function getVoicePartTargets(model) {
    const parts = model?.parts || [];
    const voices = [];
    for (let pi = 0; pi < parts.length; pi++) {
      const p = parts[pi];
      if (!p) continue;
      if ((p.staves || 1) <= 1 && !/piano|accomp|keyboard|organ|harp|perc/i.test(String(p.name || ''))) {
        voices.push({ partIndex: pi, staff: 1 });
      }
    }
    if (voices.length) return voices;
    const all = [];
    for (let pi = 0; pi < parts.length; pi++) {
      const ns = Math.max(1, parts[pi]?.staves || 1);
      for (let s = 1; s <= ns; s++) all.push({ partIndex: pi, staff: s });
    }
    return all;
  }

  function getEnclosingRepeatTimes(model, mi) {
    const ms = model?.parts?.[0]?.measures || [];
    let start = 0;
    for (let i = 0; i < ms.length; i++) {
      const rp = ms[i]?.repeats;
      if (rp?.fwd) start = i;
      if ((rp?.back || 0) >= 2) {
        if (mi >= start && mi <= i) return Math.max(4, Math.min(6, Number(rp.back) || 2));
        start = i + 1;
      }
    }
    return 4;
  }

  function allVocalNotesHaveLyrics(model) {
    if (!model?.parts?.length) return true;
    let sawSung = false;
    for (const part of model.parts) {
      if (!part || (typeof sfIsKeyboardPart === 'function' && sfIsKeyboardPart(part, 'auto'))) continue;
      for (const m of part.measures || []) {
        for (const e of m.entries || []) {
          if (e.kind !== 'note' || e.isRest || e.isGrace || e.isCue || e.isChord) continue;
          if (Array.isArray(e.ties) && e.ties.includes('stop')) continue;
          sawSung = true;
          if (!Array.isArray(e.lyrics) || !e.lyrics.some(l => l && l.text && l.text.trim())) return false;
        }
      }
    }
    return sawSung;
  }

  const exports = {
    SCAN_PROTOTYPE,
    ALLOW_FULL_SCAN_MODE,
    DEFAULT_INSTRUMENTS,
    DURATIONS,
    DUR_LABELS,
    ACCIDENTALS,
    musicGlyph,
    hEsc,
    iconHtml,
    getInstrumentList,
    formatSpokenCuesWarning,
    summarizeAutoRepairs,
    formatDurationMs,
    formatNotePitch,
    friendlyStage,
    slugFileName,
    unlockAudioContext,
    previewMidiNote,
    getVoicePartTargets,
    getEnclosingRepeatTimes,
    allVocalNotesHaveLyrics
  };
  if (typeof window !== 'undefined') window.SF_UI_HELPERS = exports;
  else if (typeof globalThis !== 'undefined') globalThis.SF_UI_HELPERS = exports;
})();
