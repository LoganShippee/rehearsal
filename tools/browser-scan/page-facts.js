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

const middle = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

// Barline segments on different staves vote for one edge, including the two strokes of a double bar.
function barEdges(staffs, left, right, tolerance, count) {
  const marks = staffs.flatMap((staff, index) => staff.bars.map(x => ({ x, index }))).sort((a, b) => a.x - b.x);
  const groups = [];
  for (const mark of marks) {
    if (mark.x < left - tolerance || mark.x > right + tolerance) continue;
    const group = groups.at(-1);
    if (group && mark.x - group[0].x <= tolerance) group.push(mark);
    else groups.push([mark]);
  }
  const edges = groups.map(group => ({
    x: middle(group.map(mark => mark.x)), votes: new Set(group.map(mark => mark.index)).size
  }));
  const inside = edges.filter(edge => edge.x > left + tolerance && edge.x < right - tolerance)
    .sort((a, b) => b.votes - a.votes);
  if (!count && inside[0]?.votes >= Math.min(2, staffs.length)) return null;
  if (inside.length < count || (count && inside[count]?.votes === inside[count - 1].votes)) return null;
  return [
    edges.find(edge => edge.x <= left + tolerance)?.x ?? left,
    ...inside.slice(0, count).map(edge => edge.x).sort((a, b) => a - b),
    edges.findLast(edge => edge.x >= right - tolerance)?.x ?? right
  ];
}

export function printedMeasureBoxes(lines, staffBoxes, measureCount, aspect) {
  const systems = new Map();
  for (const staff of staffBoxes) {
    if (!Array.isArray(staff.bars)) continue;
    if (!systems.has(staff.system)) systems.set(staff.system, []);
    systems.get(staff.system).push(staff);
  }
  const rows = [...systems.values()].map(staffs => ({
    staffs, top: Math.min(...staffs.map(staff => staff.y)),
    bottom: Math.max(...staffs.map(staff => staff.y + staff.h))
  })).sort((a, b) => a.top - b.top);
  return rows.flatMap(({ staffs, top, bottom }, i) => {
    const line = lines[i];
    if (!line || Math.abs(top - line.top) > 0.002) return [];
    // Without a next system or the true end of the page, there is no reliable count to map to.
    const end = lines[i + 1]?.measure ?? (i === rows.length - 1 ? measureCount : line.measure);
    const count = end - line.measure;
    if (count <= 0) return [];
    const left = middle(staffs.map(staff => staff.x));
    const right = middle(staffs.map(staff => staff.x + staff.w));
    const space = middle(staffs.map(staff => staff.h / (staff.grand ? 12 : 4))) * aspect;
    const xs = barEdges(staffs, left, right, clamp(space, 0.004, 0.012), count - 1);
    if (!xs) return [];
    return xs.slice(0, -1).map((x, j) => {
      const measureIndex = line.measure + j;
      return { measureIndex, measureNumber: String(measureIndex + 1), x, y: top, w: round(xs[j + 1] - x), h: round(bottom - top) };
    });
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

export function pageFacts(xml, { width, height, staffBoxes, lines = [] }) {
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
    measureBoxes: printedMeasureBoxes(lines, staffBoxes, children(parts[0], 'measure').length, height / width),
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
