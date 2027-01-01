'use strict';
/* Scan & Fix: when a lyric correction shows the words are sitting a note early or late,
   offer to slide the rest of them into place. Uses the lyric helpers in scan-model.js. */

// Notes that can hold a word, from this one to the next rest. A rest ends the phrase, and a
// scanned shift rarely carries past one. Tied-over notes never take a word of their own.
function _sfLyricPhrase(model, entryId) {
  const found = sfFindEntry(model, entryId);
  if (!found || found.entry.kind !== 'note' || found.entry.isRest) return [];
  const { part, measureIndex, entryIndex, entry } = found;
  const voice = entry.voice || '1';
  const staff = entry.staff || 1;
  const notes = [];
  for (let mi = measureIndex; mi < part.measures.length; mi++) {
    const entries = part.measures[mi].entries || [];
    for (let i = mi === measureIndex ? entryIndex : 0; i < entries.length; i++) {
      const e = entries[i];
      if ((e.voice || '1') !== voice || (e.staff || 1) !== staff) continue;
      if (e.kind === 'rest' || (e.kind === 'note' && e.isRest)) return notes;
      if (_sfIsLyricNote(e, staff, voice) && !_sfIsTiedStopNote(e)) notes.push(e);
    }
  }
  return notes;
}

function _sfSameWordRespelled(a, b) {
  return sfLevenshtein(a, b) <= Math.max(1, Math.floor(Math.max(a.length, b.length) / 3));
}

// model already has the correction; oldText is what the note held before it.
// Returns { step, fromId, count } or null. step -1 or -2 pulls the words earlier, 1 pushes them later.
function sfPlanLyricShift(model, entryId, oldText, verse) {
  const v = Math.max(1, Math.trunc(Number(verse) || 1));
  const notes = _sfLyricPhrase(model, entryId);
  const words = notes.map(e => _sfNormLyricSyl(sfGetNoteLyricInfo(e, v).text));
  const typed = words[0];
  const old = _sfNormLyricSyl(oldText);
  if (!typed || typed === old) return null;

  // The typed word is still sitting a note or two ahead, so the words from there on are late.
  for (const step of [1, 2]) {
    if (words[step] !== typed) continue;
    let end = step;
    while (end + 1 < words.length && words[end + 1]) end++;
    // Only the typed word itself moves: a real repeat ("right, right") looks the same.
    if (end === step) return null;
    return { step: -step, fromId: notes[step].id, count: end - step };
  }

  // A different word was here, and there is an empty note further on to make room for it.
  if (old && !_sfSameWordRespelled(typed, old)) {
    let gap = 1;
    while (gap < words.length && words[gap]) gap++;
    if (gap < words.length && gap > 1 && words[1] !== old) return { step: 1, fromId: notes[1].id, count: gap };
  }
  return null;
}

// Apply a plan to a cloned model. oldLyric is the lyric object the correction replaced.
function sfApplyLyricShift(model, entryId, plan, oldLyric, verse) {
  const v = String(Math.max(1, Math.trunc(Number(verse) || 1)));
  const notes = _sfLyricPhrase(model, entryId);
  const get = e => (e.lyrics || []).find(l => String(l.number || '1') === v) || null;
  const put = (e, lyric) => {
    e.lyrics = (e.lyrics || []).filter(l => String(l.number || '1') !== v);
    if (lyric) e.lyrics.push(lyric);
    e.lyrics.sort((a, b) => (Number(a.number) || 1) - (Number(b.number) || 1));
  };
  const held = notes.map(get);
  if (plan.step < 0) {
    const back = -plan.step;
    const end = back + plan.count;
    if (end >= notes.length) return false;
    for (let i = 0; i <= plan.count; i++) put(notes[i], held[i + back]);
    for (let i = plan.count + 1; i <= end; i++) put(notes[i], null);
  } else {
    if (plan.count >= notes.length || !oldLyric) return false;
    put(notes[1], { ...oldLyric });
    for (let i = 2; i <= plan.count; i++) put(notes[i], held[i - 1]);
  }
  const { partIndex, entry } = sfFindEntry(model, entryId);
  sfNormalizeVerseSyllabics(model, partIndex, entry.staff || 1, entry.voice || '1', Number(v));
  return true;
}

// A small button under the lyric box. It goes away when used, or when the teacher moves on.
function sfShowLyricShiftOffer(pill, count, onAccept) {
  sfHideLyricShiftOffer(pill);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'sf-lyric-shift';
  btn.textContent = `Shift the next ${count} word${count === 1 ? '' : 's'} to match?`;
  // Keep the cursor in the lyric box.
  btn.addEventListener('mousedown', e => e.preventDefault());
  btn.addEventListener('click', e => {
    e.stopPropagation();
    sfHideLyricShiftOffer(pill);
    onAccept();
  });
  pill.appendChild(btn);
}

function sfHideLyricShiftOffer(pill) {
  pill?.querySelector('.sf-lyric-shift')?.remove();
}
