// The finished score: pages joined into one, and words offered for it later. As reline_pages and rematch_lyrics in
// tools/omr-service/homr_vision.py. Pages are {page, xml, lyricXml, words}: the notes as read, the same notes with
// the page's words on them, and where the words were printed.
import { children, mergePages, value } from './merge.js';
import { readXml } from './page-facts.js';

const measuresOf = root => children(root, 'part').map(part => children(part, 'measure'));

export function joinPages(pages, hints) {
  const joined = mergePages(pages.map(p => p.xml), {
    hints, pageNums: pages.map(p => p.page),
    pageWords: hints?.otherLines === 'none' ? undefined : pages.map(p => p.words)
  });
  // A lone page stays as read unless an instrument line was sorted out.
  if (pages.length > 1 || joined.lineInfo.instrumentParts?.length) return joined;
  const measures = measuresOf(readXml(pages[0].xml).documentElement);
  return {
    ...joined, xml: pages[0].xml,
    partMaps: [Object.fromEntries(measures.map((_, i) => [i, i]))],
    measureCounts: [Math.max(0, ...measures.map(bars => bars.length))]
  };
}

const pitched = measure => children(measure, 'note').filter(note => children(note, 'pitch').length);
const shape = note => [value(note, 'voice') || '1', value(note, 'staff') || '1',
  ...['chord', 'grace', 'cue'].map(tag => children(note, tag).length > 0)];
const noteKeys = notes => JSON.stringify(notes.map(note => {
  const pitch = children(note, 'pitch')[0];
  return [value(pitch, 'step'), value(pitch, 'alter') || '0', value(pitch, 'octave'), ...shape(note)];
}));
const structure = measure => JSON.stringify(children(measure)
  .filter(event => ['note', 'backup', 'forward'].includes(event.tagName))
  .map(event => [event.tagName, children(event, 'pitch').length > 0, ...shape(event)]));

// Puts one scanned bar's words on the same bar of the score. A bar whose notes were added or removed is left alone.
function copyWords(source, target) {
  const from = pitched(source), to = pitched(target);
  if (noteKeys(from) !== noteKeys(to) && structure(source) !== structure(target)) return 0;
  let added = 0;
  for (const [i, note] of from.entries()) {
    for (const lyric of children(note, 'lyric')) {
      const verse = lyric.getAttribute('number') || '1';
      if (!to[i] || children(to[i], 'lyric').some(old => (old.getAttribute('number') || '1') === verse)) continue;
      to[i].append(target.ownerDocument.importNode(lyric, true));
      added++;
    }
  }
  return added;
}

// sourceBars and sourceParts say, for each bar of each part of the score, which scanned bar and part it came from.
export function placeWords(musicxml, pages, joined, { sourceBars, sourceParts } = {}) {
  const doc = readXml(musicxml);
  const parts = measuresOf(doc.documentElement);
  const total = joined.measureCounts.reduce((a, b) => a + b, 0);
  const wasScanned = readXml(joined.xml);
  const sameParts = children(wasScanned.documentElement, 'part').map(p => p.getAttribute('id')).join() ===
    children(doc.documentElement, 'part').map(p => p.getAttribute('id')).join();
  const origins = sourceBars || parts.map(() => Array.from({ length: total }, (_, i) => i));
  if (!sameParts || origins.length !== parts.length || parts.some((bars, i) => origins[i].length !== bars.length)) {
    throw new Error('The score could not be lined up with the original scan.');
  }
  // Nobody sings these lines.
  const { barMaps, instrumentParts = [], pianoParts = [] } = joined.lineInfo;
  const unsung = new Set([...instrumentParts, ...pianoParts]);
  const found = new Map();
  for (const [part, bars] of parts.entries()) {
    if (unsung.has(part)) continue;
    for (const [i, bar] of bars.entries()) {
      const origin = origins[part][i], home = sourceParts ? sourceParts[part][i] : part;
      if (origin != null && home != null) found.set(`${home}:${origin}`, bar);
    }
  }
  let added = 0, firstBar = 0;
  for (const [p, page] of pages.entries()) {
    if (page.lyricXml) {
      for (const [part, bars] of measuresOf(readXml(page.lyricXml).documentElement).entries()) {
        for (const [i, bar] of bars.entries()) {
          const home = (barMaps?.[p] ? barMaps[p][i] : joined.partMaps[p])?.[part];
          const target = home != null && found.get(`${home}:${firstBar + i}`);
          if (target) added += copyWords(bar, target);
        }
      }
    }
    firstBar += joined.measureCounts[p];
  }
  return { musicxml: new XMLSerializer().serializeToString(doc), added };
}
