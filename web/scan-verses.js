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
