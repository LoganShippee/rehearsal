// A made-up two-page choir scan for the Scan & Fix test: the PDF (staves and barlines only), the
// score read from it, and where each measure and staff sits, in the scan service's own format.
const PAGE_W = 612, PAGE_H = 792;
const LINES = [[4, 3, 2], [3, 2]];          // measures on each printed line, page by page
const TOPS = [90, 330, 560];                // points from the top of the page
const STAFF_TOPS = [0, 60], SPACE = 5;      // two voices

function musicXml() {
  const total = LINES.flat().reduce((a, b) => a + b);
  const starts = new Set();
  let first = 0;
  for (const page of LINES) page.forEach((n, i) => { if (i) starts.add(first); first += n; });
  const note = (step, m, i) => `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type>${m === 0 && i === 0 ? '<lyric number="1"><syllabic>single</syllabic><text>la</text></lyric>' : ''}</note>`;
  // Measures 6 and 7 are rests, which the renderer would otherwise join into one.
  const bar = m => (m === 5 || m === 6
    ? '<note><rest measure="yes"/><duration>4</duration><voice>1</voice></note>'
    : ['F', 'G', 'A', 'G'].map((s, i) => note(s, m, i)).join(''));
  const part = id => `<part id="${id}">${Array.from({ length: total }, (_, m) => `<measure number="${m + 1}">${starts.has(m) ? '<print new-system="yes"/>' : ''}${m ? '' : '<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'}${bar(m)}</measure>`).join('')}</part>`;
  return `<?xml version="1.0"?><score-partwise version="3.1"><work><work-title>Made-Up Tune</work-title></work><part-list><score-part id="P1"><part-name>Soprano</part-name></score-part><score-part id="P2"><part-name>Alto</part-name></score-part></part-list>${part('P1')}${part('P2')}</score-partwise>`;
}

function pdf(pageOps) {
  const objects = ['<</Type/Catalog/Pages 2 0 R>>',
    `<</Type/Pages/Count ${pageOps.length}/Kids[${pageOps.map((_, i) => `${3 + i * 2} 0 R`).join(' ')}]>>`];
  pageOps.forEach((ops, i) => objects.push(
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${PAGE_W} ${PAGE_H}]/Contents ${4 + i * 2} 0 R>>`,
    `<</Length ${ops.length}>>\nstream\n${ops}\nendstream`));
  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  return `${out}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
}

export function makeScan() {
  const pageOps = [], partialPages = [];
  LINES.forEach((lines, p) => {
    let ops = '0.5 w\n', measureIndex = 0;
    const measureBoxes = [], staffBoxes = [];
    lines.forEach((count, l) => {
      for (const top of STAFF_TOPS) {
        const y = TOPS[l] + top;
        for (let k = 0; k < 5; k++) ops += `50 ${PAGE_H - y - k * SPACE} m 570 ${PAGE_H - y - k * SPACE} l S\n`;
        staffBoxes.push({ x: 50 / PAGE_W, y: y / PAGE_H, w: 520 / PAGE_W, h: 4 * SPACE / PAGE_H });
      }
      const width = 480 / count;
      for (let m = 0; m < count; m++, measureIndex++) {
        const x = 90 + m * width;
        ops += `${x + width} ${PAGE_H - TOPS[l]} m ${x + width} ${PAGE_H - TOPS[l] - 80} l S\n`;
        measureBoxes.push({ measureIndex, x: x / PAGE_W, y: (TOPS[l] - 20) / PAGE_H, w: width * 0.9 / PAGE_W, h: 120 / PAGE_H });
      }
    });
    pageOps.push(ops);
    partialPages.push({ page: p + 1, status: 'completed', measureCount: measureIndex, measureBoxes, staffBoxes });
  });
  return { xml: musicXml(), pdf: pdf(pageOps), partialPages, lines: LINES.map(l => l.join('+')) };
}
