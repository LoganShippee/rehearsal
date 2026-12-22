// Score Practice by verse: when a song has verses printed under each other, choose one verse to
// practice (the other verses' words fade) or play them all in a row.
// Not loaded on the student homework page, so an assigned score always plays as it was assigned.

// "2", or "part1verse2" as some programs write it. 0 means words that belong to every verse.
const spVerseNumber = label => Number(/(\d+)\s*$/.exec(label || '1')?.[1] ?? 0);

// How many words each verse has in each bar, for every staff: { '0:1': [{ 1: 4, 2: 4 }, …] }.
function spReadVerseWords(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml'), words = {};
  [...doc.documentElement.children].filter(el => el.tagName === 'part').forEach((part, pi) => {
    [...part.children].filter(el => el.tagName === 'measure').forEach((measure, mi) => {
      for (const lyric of measure.querySelectorAll('note > lyric')) {
        const verse = spVerseNumber(lyric.getAttribute('number'));
        if (!verse || !lyric.querySelector('text')?.textContent.trim()) continue;
        const staff = `${pi}:${lyric.parentElement.querySelector(':scope > staff')?.textContent.trim() || 1}`;
        const bar = (words[staff] ||= [])[mi] ||= {};
        bar[verse] = (bar[verse] || 0) + 1;
      }
    });
  });
  return words;
}

// The verses to choose from, or none when there is only one. A few stray words, such as an echo
// under the chorus, don't make a verse.
function spFindVerses(words) {
  const count = {};
  for (const bars of Object.values(words)) for (const bar of bars) for (const v in bar) count[v] = (count[v] || 0) + bar[v];
  const most = Math.max(0, ...Object.values(count));
  const verses = Object.keys(count).map(Number).filter(v => count[v] >= 4 && count[v] * 4 >= most).sort((a, b) => a - b);
  return verses.length > 1 ? verses : [];
}

// Bars on one staff whose words everyone sings while practicing this verse: the verse has none of
// its own there for two sung bars or more, or up to the end of the song. That is the chorus.
function spSharedBars(bars, verse) {
  const shared = new Set();
  let run = [];
  const close = atEnd => { if (run.length > 1 || atEnd) run.forEach(mi => shared.add(mi)); run = []; };
  (bars || []).forEach((bar, mi) => {
    if (!bar) return;
    if (bar[verse]) close(false); else run.push(mi);
  });
  close(true);
  return shared;
}

// The parts of the song between repeat signs, each with the 1st, 2nd… endings that follow it.
function spRepeatSections(measures) {
  const sections = [];
  let start = 0;
  for (let i = 0; i < measures.length; i++) {
    if (measures[i].repFwd) start = i;
    if (!(measures[i].repBack >= 2)) continue;
    let end = i;
    while (measures[end].ending && measures[end + 1]?.ending) end++;
    sections.push({ start, end, sign: i, endings: measures.slice(start, end + 1).some(m => m.ending) });
    start = i = end;
    start++;
  }
  return sections;
}

// The order the bars are played for a verse, or for 'all' of them, and whether the song's own repeat
// signs are what brings in the next verse. Without those, "all" plays the whole song once per verse.
function spVerseOrder(measures, words, verses, choice) {
  const stacked = new Set();
  for (const bars of Object.values(words)) bars.forEach((bar, mi) => { if (bar && verses.filter(v => bar[v]).length > 1) stacked.add(mi); });
  const sections = spRepeatSections(measures).filter(s => [...stacked].some(mi => mi >= s.start && mi <= s.end));
  const sectionOf = mi => sections.find(s => mi >= s.start && mi <= s.end);
  const byRepeats = [...stacked].filter(sectionOf).length * 2 >= stacked.size;
  if (!byRepeats) {
    const once = spUnrollPasses(measures);
    return { byRepeats, order: (choice === 'all' ? verses : [choice]).flatMap(verse => once.map(bar => ({ ...bar, verse }))) };
  }
  // Four verses over one plain repeat sign means four times through, though the sign itself says two.
  const played = measures.slice();
  for (const s of sections) if (!s.endings) played[s.sign] = { ...played[s.sign], repBack: Math.max(played[s.sign].repBack, verses.length) };
  const all = spUnrollPasses(played), last = new Map();
  for (const { w, pass } of all) { const s = sectionOf(w); if (s) last.set(s, Math.max(last.get(s) || 1, pass)); }
  if (choice === 'all') return { byRepeats, order: all.map(bar => ({ ...bar, verse: verses[Math.min(bar.pass, verses.length) - 1] })) };
  const time = verses.indexOf(choice) + 1;
  return { byRepeats, order: all.filter(({ w, pass }) => { const s = sectionOf(w); return !s || pass === Math.min(time, last.get(s)); }).map(bar => ({ ...bar, verse: choice })) };
}

// Adds the Verse choice to a score that has just been opened.
function spSetUpVerses(ctl, xml) {
  const { sc, st, root } = ctl, words = spReadVerseWords(xml), verses = spFindVerses(words);
  const box = root.querySelector('.sp-verse');
  if (!box || !verses.length) return;
  // A song whose repeat signs already sing the verses keeps playing them all.
  const usual = spVerseOrder(sc.measures, words, verses, 'all').byRepeats ? 'all' : verses[0];
  const written = String(sc.perf.map(bar => bar.w));
  let choice, shown, shared = {};

  const apply = () => {
    choice = st.verse === 'all' || verses.includes(st.verse) ? st.verse : usual;
    spPerformance(sc, spVerseOrder(sc.measures, words, verses, choice).order);
    // A sung recording fits the verse and playing order it was made with.
    sc.takeKey = choice === usual && String(sc.perf.map(bar => bar.w)) === written ? '' : `${choice}:${sc.ptotal}`;
    box.innerHTML = `<select data-spk="verse" title="Which verse to practice" aria-label="Verse">${verses.map(v => `<option value="${v}" ${v === choice ? 'selected' : ''}>Verse ${v}</option>`).join('')}<option value="all" ${choice === 'all' ? 'selected' : ''}>All verses</option></select>`;
    ctl.showVerse();
  };

  // Fades the words of every verse but this one. Between plays, "All verses" fades nothing.
  ctl.showVerse = playing => {
    let verse = choice === 'all' ? playing ?? null : choice;
    // Looping a few bars with "All verses" on: each time around is the next verse.
    if (playing && choice === 'all' && st.loop.on) {
      const R = spRange(ctl), inLoop = sc.perf.filter(bar => bar.start >= R.a - 1e-6 && bar.start < R.b - 1e-6);
      if (inLoop.every(bar => bar.verse === inLoop[0].verse)) verse = verses[(ctl.iter || 0) % verses.length];
    }
    if (verse === shown) return;
    shown = verse;
    shared = {};
    if (verse) for (const staff in words) shared[staff] = spSharedBars(words[staff], verse);
    for (const el of root.querySelectorAll('.sp-osmd [data-verse]')) {
      el.classList.toggle('sp-verse-off', !!verse && +el.dataset.verse !== verse && !shared[el.dataset.staff]?.has(+el.dataset.bar));
    }
  };

  // After each redraw, mark every drawn word and hyphen with its verse.
  ctl.tagVerses = () => {
    const sheet = ctl.osmd?.GraphicSheet, insts = ctl.osmd?.Sheet?.Instruments || [], drawn = new Map();
    for (const staffs of sheet?.MeasureList || []) for (const gm of staffs || []) {
      const inst = gm?.ParentStaff?.ParentInstrument;
      const staff = `${insts.indexOf(inst)}:${(inst?.Staves.indexOf(gm.ParentStaff) ?? 0) + 1}`;
      for (const entry of gm?.staffEntries || []) for (const word of entry.LyricsEntries || []) {
        const el = word.GraphicalLabel?.SVGNode, verse = spVerseNumber(word.LyricsEntry?.VerseNumber), at = word.GraphicalLabel?.PositionAndShape?.AbsolutePosition;
        if (!el || !verse) continue;
        Object.assign(el.dataset, { verse, staff, bar: gm.parentSourceMeasure.measureListIndex });
        if (!drawn.has(gm.ParentStaffLine)) drawn.set(gm.ParentStaffLine, []);
        drawn.get(gm.ParentStaffLine).push({ el, x: at.x, y: at.y });
      }
    }
    for (const [line, row] of drawn) for (const dash of line?.LyricsDashes || []) {
      const at = dash.PositionAndShape?.AbsolutePosition;
      const before = row.filter(w => Math.abs(w.y - at.y) < 0.5 && w.x <= at.x + 0.1).sort((a, b) => b.x - a.x)[0];
      if (before && dash.SVGNode) Object.assign(dash.SVGNode.dataset, before.el.dataset);
    }
    shown = undefined;
    ctl.showVerse();
  };

  ctl.setVerse = value => {
    if (ctl.playing) spStop();
    st.verse = value === 'all' ? 'all' : Number(value);
    apply();
    if (ctl.host.__grResult) { ctl.host.__grResult = null; ctl.drawGradeMarks(); }   // those marks were for the other verse
    ctl.vocalRecs = {};
    spLoadVocalRecs(ctl).then(() => { ctl.refreshVoicesUI?.(); ctl.updateBar(); });
  };
  apply();
}
