'use strict';
/* Rehearsal Online Homework — lightweight standalone browser shim.
   Shared DOM/string/toast/audio primitives come from web/core.js; this file adds the
   standalone-mode state stubs (S, P, WIN, save, HW_FILES, pickFile, printHTML) that
   web/sight.js, web/score.js, web/grade.js, and web/music.js expect when app.js isn't loaded. */

const now = () => new Date();
const TOKEN = '';
const HAS_SERVER = false;
const IS_NATIVE = false;
const DEVICE = IS_IOS ? 'iPad' : (/CrOS/.test(navigator.userAgent) ? 'Chromebook' : 'computer');

function native() { return false; }

// Minimal in-memory state stubs expected by sight.js / score.js / grade.js
// Automatically carries over saved Sight Reading presets, rhythm system, and grading strictness
// from Rehearsal's localStorage ('rehearsal') + hw-local storage without mutating classroom classes.
const HW_SETTINGS_KEY = 'rehearsal-hw-teacher-prefs';
function hwLoadCarriedSettings() {
  const out = {
    avDelay: null,
    saveGradeRecordings: false,
    srPresets: [],
    srBar: null,
    spBar: null,
    lastScore: null,
    rhythmSystem: 'numbers',
    gradeStrictness: 25,
    gradeStrictRhythm: 25,
    gradeStrictPitch: 25,
    solMinor: 'do',
  };
  try {
    const main = JSON.parse(localStorage.getItem('rehearsal') || 'null');
    const ms = main?.settings || {};
    if (Array.isArray(ms.srPresets)) out.srPresets = ms.srPresets.slice();
    if (ms.rhythmSystem) out.rhythmSystem = ms.rhythmSystem;
    if (ms.gradeStrictness != null && isFinite(+ms.gradeStrictness)) out.gradeStrictness = +ms.gradeStrictness;
    if (ms.gradeStrictRhythm != null && isFinite(+ms.gradeStrictRhythm)) out.gradeStrictRhythm = +ms.gradeStrictRhythm;
    else out.gradeStrictRhythm = out.gradeStrictness;
    if (ms.gradeStrictPitch != null && isFinite(+ms.gradeStrictPitch)) out.gradeStrictPitch = +ms.gradeStrictPitch;
    else out.gradeStrictPitch = out.gradeStrictness;
    if (ms.solMinor) out.solMinor = ms.solMinor;
  } catch { }
  try {
    const hw = JSON.parse(localStorage.getItem(HW_SETTINGS_KEY) || 'null');
    if (hw) {
      if (Array.isArray(hw.srPresets) && hw.srPresets.length) {
        const seen = new Set(out.srPresets.map(p => p.id || p.name));
        for (const p of hw.srPresets) {
          const k = p.id || p.name;
          if (!seen.has(k)) { out.srPresets.push(p); seen.add(k); }
        }
      }
      if (hw.rhythmSystem) out.rhythmSystem = hw.rhythmSystem;
      if (hw.gradeStrictness != null && isFinite(+hw.gradeStrictness)) out.gradeStrictness = +hw.gradeStrictness;
      if (hw.gradeStrictRhythm != null && isFinite(+hw.gradeStrictRhythm)) out.gradeStrictRhythm = +hw.gradeStrictRhythm;
      if (hw.gradeStrictPitch != null && isFinite(+hw.gradeStrictPitch)) out.gradeStrictPitch = +hw.gradeStrictPitch;
      if (hw.solMinor) out.solMinor = hw.solMinor;
    }
  } catch { }
  return out;
}

const S = {
  classes: [],
  files: {},
  settings: hwLoadCarriedSettings(),
};
const P = {};
const WIN = { key: null, sig: '' };

function save() {
  try {
    localStorage.setItem(HW_SETTINGS_KEY, JSON.stringify({
      srPresets: S.settings.srPresets || [],
      rhythmSystem: S.settings.rhythmSystem || 'numbers',
      gradeStrictness: S.settings.gradeStrictness ?? 25,
      gradeStrictRhythm: S.settings.gradeStrictRhythm ?? 25,
      gradeStrictPitch: S.settings.gradeStrictPitch ?? 25,
      solMinor: S.settings.solMinor || 'do',
    }));
  } catch { }
}
function tick() { }
function render() { }
function mountSightHosts() { }
function refreshRhythmCounts() { }
function currentClass() { return null; }

// In-memory Blob URL store so Score Practice loads assigned or picked .mxl/.musicxml files cleanly
const HW_FILES = {}; // fileId -> { url, name, mime, size, blob }

function hwRegisterFile(blob, name) {
  const id = 'hwf_' + uid();
  const url = URL.createObjectURL(blob);
  HW_FILES[id] = { url, name, mime: blob.type || 'application/octet-stream', size: blob.size || 0, blob };
  S.files[id] = { name, mime: blob.type || 'application/octet-stream', size: blob.size || 0, added: Date.now() };
  return id;
}

function fileDirectURL(id) {
  return HW_FILES[id]?.url || null;
}

async function storeFile(file) {
  return hwRegisterFile(file, file.name || 'score.musicxml');
}

function pickFile(accept = '', multiple = false) {
  return new Promise(resolve => {
    const inp = document.createElement('input');
    inp.type = 'file';
    if (accept) inp.accept = accept;
    if (multiple) inp.multiple = true;
    inp.onchange = () => resolve([...(inp.files || [])]);
    inp.click();
  });
}

function printHTML(html) {
  let area = document.getElementById('print-area');
  if (!area) {
    area = document.createElement('div');
    area.id = 'print-area';
    document.body.appendChild(area);
  }
  area.innerHTML = String(html || '');
  const cleanup = () => { area.innerHTML = ''; window.removeEventListener('afterprint', cleanup); };
  window.addEventListener('afterprint', cleanup);
  setTimeout(cleanup, 60000);
  window.print();
}

// Built-in 4-measure 2-part vocal MusicXML sample so Score Practice works out-of-the-box in the spike
const HW_SAMPLE_MUSICXML = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="3.1">
  <work><work-title>Sample Vocal Check-In (4 Measures)</work-title></work>
  <part-list>
    <score-part id="P1"><part-name>Soprano</part-name></score-part>
    <score-part id="P2"><part-name>Alto</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <direction placement="above"><sound tempo="84"/></direction>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>quarter</type><lyric><text>Do</text></lyric></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><type>quarter</type><lyric><text>re</text></lyric></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><type>quarter</type><lyric><text>mi</text></lyric></note>
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>2</duration><type>quarter</type><lyric><text>fa</text></lyric></note>
    </measure>
    <measure number="2">
      <note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><type>half</type><lyric><text>sol</text></lyric></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><type>half</type><lyric><text>mi</text></lyric></note>
    </measure>
    <measure number="3">
      <note><pitch><step>F</step><octave>5</octave></pitch><duration>2</duration><type>quarter</type><lyric><text>fa</text></lyric></note>
      <note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><type>quarter</type><lyric><text>mi</text></lyric></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><type>quarter</type><lyric><text>re</text></lyric></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><type>quarter</type><lyric><text>re</text></lyric></note>
    </measure>
    <measure number="4">
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><type>whole</type><lyric><text>do</text></lyric></note>
    </measure>
  </part>
  <part id="P2">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>quarter</type><lyric><text>Do</text></lyric></note>
      <note><pitch><step>B</step><octave>3</octave></pitch><duration>2</duration><type>quarter</type><lyric><text>ti</text></lyric></note>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>quarter</type><lyric><text>do</text></lyric></note>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><type>quarter</type><lyric><text>re</text></lyric></note>
    </measure>
    <measure number="2">
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>half</type><lyric><text>mi</text></lyric></note>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>half</type><lyric><text>do</text></lyric></note>
    </measure>
    <measure number="3">
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><type>quarter</type><lyric><text>re</text></lyric></note>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>quarter</type><lyric><text>do</text></lyric></note>
      <note><pitch><step>B</step><octave>3</octave></pitch><duration>4</duration><type>half</type><lyric><text>ti</text></lyric></note>
    </measure>
    <measure number="4">
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><type>whole</type><lyric><text>do</text></lyric></note>
    </measure>
  </part>
</score-partwise>`;
