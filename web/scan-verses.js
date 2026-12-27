// Scan & Fix: when a line has more than one verse, a small note under the lyric box says which verse
// is being typed and how to switch. The full explanation shows until the teacher has switched once.
const SF_VERSE_TIP_KEY = 'sfVerseTipLearned';

// How many verses are written around this bar. Looking one bar each way covers a verse with a held
// note here, while a chorus further on still counts as one line of words.
function sfVerseCountNear(model, partIndex, measureIndex, staff = 1) {
  const measures = model?.parts?.[partIndex]?.measures || [];
  let count = 0;
  for (const measure of measures.slice(Math.max(0, measureIndex - 1), measureIndex + 2)) {
    for (const entry of measure.entries || []) {
      if ((entry.staff || 1) !== staff) continue;
      for (const lyric of entry.lyrics || []) {
        const verse = Number(lyric.number || 1);
        if (lyric.text && Number.isInteger(verse)) count = Math.max(count, verse);
      }
    }
  }
  return count;
}

function sfVerseTipLearned() {
  try { return localStorage.getItem(SF_VERSE_TIP_KEY) === '1'; } catch { return false; }
}

// pill holds the lyric box; rowPx is the height of one verse on screen, so the note can sit below
// the last verse instead of covering the words.
function sfShowVerseTip(pill, verse, count, rowPx) {
  let tip = pill.querySelector('.sf-verse-tip');
  if (Math.max(verse, count) < 2) { tip?.remove(); return; }
  if (tip && tip.dataset.verse !== String(verse)) {
    try { localStorage.setItem(SF_VERSE_TIP_KEY, '1'); } catch { /* private window: it just shows again */ }
  }
  if (!tip) {
    tip = document.createElement('div');
    tip.className = 'sf-verse-tip';
    tip.innerHTML = `<span class="sf-verse-now" role="status"></span>
      <button type="button" data-key="ArrowUp" title="Verse above (↑)" aria-label="Verse above">↑</button>
      <button type="button" data-key="ArrowDown" title="Verse below (↓)" aria-label="Verse below">↓</button>
      <span class="sf-verse-how">Press ↑ or ↓ to switch verses</span>`;
    tip.addEventListener('mousedown', e => e.preventDefault());   // keep the cursor in the lyric box
    tip.addEventListener('click', e => {
      const key = e.target.closest('[data-key]')?.dataset.key;
      e.stopPropagation();
      // The lyric box already saves the word and moves on these keys.
      if (key) pill.querySelector('#sf-inline-in')?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });
    pill.appendChild(tip);
  }
  tip.dataset.verse = String(verse);
  tip.querySelector('.sf-verse-now').textContent = verse > count ? `Verse ${verse} (new)` : `Verse ${verse} of ${count}`;
  tip.querySelector('[data-key="ArrowUp"]').disabled = verse <= 1;
  tip.querySelector('.sf-verse-how').hidden = sfVerseTipLearned();
  tip.style.setProperty('--sf-verses-below', `${Math.max(0, count - verse) * rowPx}px`);
  // Near the edge of the music, slide it over so none of it is cut off.
  tip.style.marginLeft = '';
  const music = pill.closest('.sf-score-scroll')?.getBoundingClientRect(), box = tip.getBoundingClientRect();
  if (music) tip.style.marginLeft = `${Math.max(0, music.left + 8 - box.left) - Math.max(0, box.right + 8 - music.right)}px`;
}

const sfLyricVerse = lyric => Number(lyric.number || 1);

// The notes of some bars on one staff that carry words, in any voice.
function sfSungNotes(model, { partIndex, staff, start, end }) {
  return (model?.parts?.[partIndex]?.measures || []).slice(start, end + 1).flatMap(measure =>
    (measure.entries || []).filter(entry => (entry.staff || 1) === staff && (entry.lyrics || []).some(l => l.text)));
}

// Which verses these bars have. A few stray words beside a full verse don't make another one.
function sfVersesIn(model, bars) {
  const words = new Map();
  for (const note of sfSungNotes(model, bars)) for (const lyric of note.lyrics) {
    if (lyric.text) words.set(sfLyricVerse(lyric), (words.get(sfLyricVerse(lyric)) || 0) + 1);
  }
  const most = Math.max(0, ...words.values());
  return [...words].filter(([v, n]) => v > 0 && n > 1 && n * 4 >= most).map(([v]) => v).sort((a, b) => a - b);
}

// The first bar of each printed line. Scans don't mark the line at the top of a page, so where each
// bar sits (boxes, when known) fills those in.
function sfPrintedLineStarts(model, boxes) {
  const starts = new Set([0, ...sfLineStartsFromModel(model)]);
  (boxes || []).forEach((box, mi) => { if (mi && box?.page > boxes[mi - 1]?.page) starts.add(mi); });
  return [...starts].sort((a, b) => a - b);
}

// Every printed line that has words: [{ partIndex, staff, start, end, verses }].
function sfVerseLines(model, boxes) {
  const starts = sfPrintedLineStarts(model, boxes), lines = [];
  (model?.parts || []).forEach((part, partIndex) => {
    const edges = [...starts.filter(mi => mi < part.measures.length), part.measures.length];
    for (let staff = 1; staff <= (part.staves || 1); staff++) for (let i = 0; i + 1 < edges.length; i++) {
      const bars = { partIndex, staff, start: edges[i], end: edges[i + 1] - 1 };
      const verses = sfVersesIn(model, bars);
      if (verses.length) lines.push({ ...bars, verses });
    }
  });
  return lines;
}

// Lines with fewer verses than the line before or after. Neighbours with the same verses are one
// question, since a chorus often fills two or three lines. One line of words that runs to the end is
// left alone: on real hymns that is nearly always the chorus.
function sfVerseQuestions(model, answers, boxes) {
  const found = new Map(), lines = sfVerseLines(model, boxes);
  for (let i = 0, next; i < lines.length; i = next) {
    const line = lines[i], sameStaff = other => other?.partIndex === line.partIndex && other.staff === line.staff;
    next = i + 1;
    while (sameStaff(lines[next]) && String(lines[next].verses) === String(line.verses)) next++;
    if (line.verses.length === 1 && !sameStaff(lines[next])) continue;
    const near = new Set([lines[i - 1], lines[next]].filter(sameStaff).flatMap(other => other.verses));
    const verse = Math.min(...[...near].filter(v => !line.verses.includes(v)));
    const key = `verses:${line.start}`;   // parts that share the words share the answer
    if (near.size > line.verses.length && !answers?.[key] && !found.has(key)) {
      found.set(key, { ...line, key, end: lines[next - 1].end, verse });
    }
  }
  return [...found.values()].sort((a, b) => a.start - b.start);
}

function sfBarsLabel(model, { partIndex, start, end }) {
  const bars = model.parts[partIndex].measures;
  return start === end ? `bar ${bars[start].number}` : `bars ${bars[start].number}–${bars[end].number}`;
}

// The question, in the editor's question row when nothing else is being asked there.
function sfRenderVerseAsk(slot, opts) {
  if (!slot || slot.childElementCount) return;
  const q = sfVerseQuestions(opts.model, opts.answers, opts.boxes)[0];
  if (!q) return;
  const one = q.verses.length === 1, where = sfBarsLabel(opts.model, q);
  const text = `B${where.slice(1)}: ${one ? 'is this the chorus, or is a verse missing?' : `is verse ${q.verse} missing?`}`;
  slot.hidden = false;
  slot.setAttribute('role', 'group');
  slot.setAttribute('aria-label', 'Question about this scan');
  slot.innerHTML = `<span class="sf-line-ask-text" title="${sfDefaultEsc(text)}">${sfDefaultEsc(text)}</span>
    <button type="button" class="sf-ebtn" data-sf-verse-ask="fine">${one ? 'Chorus' : 'No'}</button>
    <button type="button" class="sf-ebtn" data-sf-verse-ask="missing">Add verse ${q.verse}</button>
    <button type="button" class="sf-ebtn" data-sf-verse-ask="show">Show me</button>`;
  slot.querySelectorAll('[data-sf-verse-ask]').forEach(b => {
    b.onclick = () => {
      const answer = b.dataset.sfVerseAsk;
      if (answer === 'show') return opts.onShow(q.start);
      opts.onAnswer(q.key, answer);
      if (answer === 'missing') opts.onAdd(sfSungNotes(opts.model, q)[0].id, q.verse);
    };
  });
}

// The bars whose words would move: the picked bars, or else the whole printed line around this one.
function sfVerseMoveBars(model, { partIndex, staff, measureIndex, picked, boxes }) {
  if (picked) return { partIndex, staff, start: picked.start, end: picked.end };
  const starts = sfPrintedLineStarts(model, boxes);
  // A score without marked lines would count as one long line, so only this bar moves there.
  if (starts.length < 2) return { partIndex, staff, start: measureIndex, end: measureIndex };
  const start = starts.filter(mi => mi <= measureIndex).pop();
  const next = starts.find(mi => mi > measureIndex) ?? model.parts[partIndex].measures.length;
  return { partIndex, staff, start, end: next - 1 };
}

// Scope + move controls for the Words tab.
function sfVerseScopeInfo(model, at, verse) {
  const bars = sfVerseMoveBars(model, at), notes = sfSungNotes(model, bars);
  const has = v => notes.some(note => note.lyrics.some(l => l.text && sfLyricVerse(l) === v));
  let activeVerse = verse;
  if (!has(activeVerse)) activeVerse = sfVersesIn(model, bars)[0] || null;
  const barsText = sfBarsLabel(model, bars);
  if (!activeVerse) {
    return { verse: null, bars, label: `No lyrics in ${barsText}`, count: 0, moveButtonsHtml: '' };
  }
  const count = notes.filter(note => note.lyrics.some(l => l.text && sfLyricVerse(l) === activeVerse)).length;
  const most = Math.max(2, activeVerse, ...sfVerseLines(model, at.boxes).filter(l => l.partIndex === at.partIndex).flatMap(l => l.verses));
  const others = Array.from({ length: most }, (_, i) => i + 1).filter(v => v !== activeVerse);
  const moveButtonsHtml = others.map(v =>
    `<button type="button" class="sf-ebtn" data-sf-ed="move-verse" data-v="${activeVerse}:${v}">${has(v) ? 'Swap with' : 'Move to'} verse ${v}</button>`
  ).join('');
  return {
    verse: activeVerse,
    bars,
    label: `Verse ${activeVerse}, ${barsText}`,
    count,
    moveButtonsHtml
  };
}

// The Words tab's section, or nothing when these bars have no words. It starts from
// the verse being edited if it has words here, or else the first one that does.
function sfVerseMoveHtml(model, at, verse) {
  const info = sfVerseScopeInfo(model, at, verse);
  if (!info.verse) return '';
  return `<div class="sf-eb-grp" role="group" aria-label="Move words to another verse">
    <span class="sf-bar-pop-lbl">${sfDefaultEsc(info.label)}:</span>
    ${info.moveButtonsHtml}
  </div>`;
}

// Moves the words of one verse to another. Words already there trade places, so none are lost.
function sfMoveVerse(model, bars, from, to) {
  let moved = 0;
  const voices = new Set();
  for (const note of sfSungNotes(model, bars)) {
    for (const lyric of note.lyrics) {
      const verse = sfLyricVerse(lyric);
      if (verse !== from && verse !== to) continue;
      lyric.number = String(verse === from ? to : from);
      lyric.rawAttrs = { ...lyric.rawAttrs, number: lyric.number };
      voices.add(note.voice || '1');
      if (verse === from) moved++;
    }
    note.lyrics.sort((a, b) => sfLyricVerse(a) - sfLyricVerse(b));
  }
  for (const voice of voices) for (const verse of [from, to]) sfNormalizeVerseSyllabics(model, bars.partIndex, bars.staff, voice, verse);
  return moved;
}
