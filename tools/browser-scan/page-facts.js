// What the scanning screen and the editor need to know about a page besides its notes. The rules are the Mac
// scanner's: extract_page_measure_boxes, extract_page_note_dots and summarize_page_xml in
// tools/omr-service/homr_merge.py, and extract_pdf_text_metadata in tools/omr-service/server.py.
import { children, value } from './merge.js';

const IMGPOS = /imgpos:\s*(-?\d+)\s*,\s*(-?\d+)/;
const MAX_DOTS = 360;

const round = n => Math.round(n * 1e4) / 1e4;
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

export function readXml(xml) {
  return new DOMParser().parseFromString(xml, 'application/xml');
}

// Where the reader saw this note, in pixels of the page image.
function printedAt(note) {
  for (const node of note.childNodes) {
    const match = node.nodeType === 8 && IMGPOS.exec(node.data);
    if (match) return { x: Number(match[1]), y: Number(match[2]) };
  }
  return null;
}

function measureBoxes(parts, width, height, staffBoxes) {
  const byMeasure = new Map();
  for (const part of parts) {
    for (const [index, measure] of children(part, 'measure').entries()) {
      for (const note of children(measure, 'note')) {
        const at = printedAt(note);
        if (!at) continue;
        if (!byMeasure.has(index)) byMeasure.set(index, []);
        byMeasure.get(index).push(at);
      }
    }
  }
  return [...byMeasure.keys()].sort((a, b) => a - b).map(index => {
    const points = byMeasure.get(index);
    const xs = points.map(p => p.x / width), ys = points.map(p => p.y / height);
    const top = Math.min(...ys), bottom = Math.max(...ys);
    const staffs = staffBoxes.filter(s => s.y + s.h >= top - 0.025 && s.y <= bottom + 0.025);
    const y0 = staffs.length ? Math.min(top, ...staffs.map(s => s.y)) - 0.008 : top - 0.025;
    const y1 = staffs.length ? Math.max(bottom, ...staffs.map(s => s.y + s.h)) + 0.008 : bottom + 0.025;
    const x = round(clamp(Math.min(...xs) - 0.02, 0, 0.98));
    const y = round(clamp(y0, 0, 0.98));
    return {
      measureIndex: index, measureNumber: String(index + 1), x, y,
      w: round(Math.min(1 - x, Math.max(0.08, Math.min(1, Math.max(...xs) + 0.03) - x))),
      h: round(Math.min(1 - y, Math.max(0.02, Math.min(1, y1) - y)))
    };
  });
}

function noteDots(parts, width, height) {
  const dots = [];
  let noteCount = 0;
  for (const [index, part] of parts.entries()) {
    for (const note of part.getElementsByTagName('note')) {
      if (!children(note, 'pitch').length) continue;
      noteCount++;
      const at = printedAt(note);
      if (at) dots.push({ x: round(clamp(at.x / width, 0, 1)), y: round(clamp(at.y / height, 0, 1)), p: index });
    }
  }
  const step = dots.length / MAX_DOTS;
  return { noteCount, noteDots: step > 1 ? Array.from({ length: MAX_DOTS }, (_, i) => dots[Math.floor(i * step)]) : dots };
}

export function pageFacts(xml, { width, height, staffBoxes }) {
  const root = readXml(xml).documentElement;
  const parts = children(root, 'part');
  const names = new Map(children(children(root, 'part-list')[0], 'score-part')
    .map(part => [part.getAttribute('id'), value(part, 'part-name').trim() || 'Part']));
  return {
    measureCount: Math.max(0, ...parts.map(part => children(part, 'measure').length)),
    partCount: parts.length,
    parts: parts.map((part, i) => names.get(part.getAttribute('id')) || `Part ${i + 1}`),
    ...noteDots(parts, width, height),
    // As on the Mac, words are read in the background and only offered in the editor.
    wordCount: 0,
    wordBoxes: [],
    staffBoxes: staffBoxes.map(({ x, y, w, h }) => ({ x, y, w, h })),
    measureBoxes: measureBoxes(parts, width, height, staffBoxes),
    spokenCues: []
  };
}

const SPOKEN = /\b(spoken|speak|shout|shouted|whisper|whispered|clap|claps|snap|snaps|stomp|chant|rhythmically|sprechstimme)\b/gi;
const DYNAMICS = /(?<![A-Za-z])(ppp|pp|mp|mf|fff|ff|sfz|fp|cresc\.?|decresc\.?|dim\.?|[pf])(?![A-Za-z])/g;
const TEMPO = /\b(Allegro|Andante|Adagio|Moderato|Largo|Presto|Vivace|Lento|rit\.|ritard\.?|rall\.|accel\.|a tempo)\b/gi;

// Spoken cues, markings and the words a PDF spells out; null for a photo or a scanned PDF.
export function pdfTextFacts(text) {
  if (!text.trim()) return null;
  const byName = (a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : a < b ? -1 : 1;
  const firstOfEach = pattern => {
    const seen = new Map();
    for (const [word] of text.matchAll(pattern)) if (!seen.has(word.toLowerCase())) seen.set(word.toLowerCase(), word);
    return [...seen.values()].sort(byName);
  };
  const cues = new Map();
  for (const [word] of text.matchAll(SPOKEN)) cues.set(word.toLowerCase(), (cues.get(word.toLowerCase()) || 0) + 1);
  const vocabulary = new Set();
  for (const [word] of text.matchAll(/\b[A-Za-z]{3,}\b/g)) if (vocabulary.size < 800) vocabulary.add(word);
  return {
    isVectorPdf: true,
    spokenCues: [...cues].map(([word, count]) => ({ text: word, count })).sort((a, b) => b.count - a.count || byName(a.text, b.text)),
    dynamics: firstOfEach(DYNAMICS),
    tempoMarkings: firstOfEach(TEMPO),
    lyricVocabulary: [...vocabulary].sort(byName).slice(0, 400)
  };
}
