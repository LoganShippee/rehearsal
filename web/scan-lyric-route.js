// Scan & Fix: typing words "every voice, bar by bar". When the teacher finishes a bar in one voice,
// the lyric box visits the other voices that still need words in that bar, then goes back to the
// first voice's next bar. Bars with matching rhythms are filled in as the teacher types, so it only
// stops where a voice sings something different.
//
// A route is one typing session:
//   home   the voice the teacher started in: { partIndex, staff, voice }
//   trail  the notes already visited, in order, so going back retraces the same path and a note left
//          blank on purpose isn't asked about twice
//   typed  the bars where the teacher has added a word (measure indexes)
const SF_EVERY_VOICE_KEY = 'sfLyricsEveryVoice';           // '0' when turned off on this computer
const SF_EVERY_VOICE_SEEN_KEY = 'sfLyricsEveryVoiceSeen';  // how many times the explanation has shown
const SF_EVERY_VOICE_EXPLAINS = 3;

let _sfEveryVoice = null;   // the choice, kept here too in case this browser won't save it

function sfEveryVoiceOn() {
  if (_sfEveryVoice === null) {
    try { _sfEveryVoice = localStorage.getItem(SF_EVERY_VOICE_KEY) !== '0'; } catch { _sfEveryVoice = true; }
  }
  return _sfEveryVoice;
}

function sfSetEveryVoice(on) {
  _sfEveryVoice = on;
  try { localStorage.setItem(SF_EVERY_VOICE_KEY, on ? '1' : '0'); } catch { /* lasts until this window closes */ }
}

// ---------- Which voices sing

// Parts named after an instrument never get stops. A part whose name says nothing ("Part 2") counts
// once it has words of its own.
function _sfRoutePartSings(part) {
  if (!part || _sfIsKeyboardLikePart(part)) return false;
  const role = sfLineNamedRole(part);
  return role ? role === 'voice' : _sfHasWords(part.measures);
}

function _sfHasWords(measures, staff) {
  return (measures || []).some(m => (m.entries || []).some(e =>
    (!staff || (e.staff || 1) === staff) && (e.lyrics || []).some(l => l.text)));
}

// Every sung staff, top to bottom.
function sfSungStaves(model) {
  const out = [];
  (model?.parts || []).forEach((part, partIndex) => {
    if (!_sfRoutePartSings(part)) return;
    for (let staff = 1; staff <= Math.max(1, part.staves || 1); staff++) out.push({ partIndex, staff });
  });
  return out;
}

function _sfLineOf(found) {
  return { partIndex: found.partIndex, staff: found.entry.staff || 1, voice: found.entry.voice || '1' };
}

function _sfSameLine(a, b) {
  return a.partIndex === b.partIndex && a.staff === b.staff && a.voice === b.voice;
}

// ---------- Where the lyric box goes next

function sfStartLyricRoute(model, noteId, verse) {
  const found = sfFindEntry(model, noteId);
  return found && { home: _sfLineOf(found), trail: [], typed: new Set(), verse };
}

// Each verse is its own pass through the song.
function _sfRouteVerse(route, verse) {
  if (route.verse !== verse) Object.assign(route, { verse, trail: [], typed: new Set() });
}

function sfRouteWordAdded(route, measureIndex, verse) {
  _sfRouteVerse(route, verse);
  route.typed.add(measureIndex);
}

// The first note in this bar that looks like it is missing its word. Notes held under a slur, a word
// extender or an open hyphen are part of the word before them.
function _sfFirstMissingWord(model, { partIndex, staff, voice }, measureIndex, verse, seen) {
  const measures = model.parts[partIndex].measures;
  let held = false, inSlur = false;
  for (const mi of [measureIndex - 1, measureIndex]) {
    let openHyphen = false;   // a word split across the barline still needs its next syllable
    for (const e of measures[mi]?.entries || []) {
      if (!_sfIsLyricNote(e, staff, voice)) continue;
      const info = sfGetNoteLyricInfo(e, verse);
      if (info.text.trim()) {
        held = info.extend;
        openHyphen = info.hasHyphen;
      } else if (info.extend) {
        held = true;
      } else if (mi === measureIndex && !held && !inSlur && !openHyphen && !_sfIsTiedStopNote(e) && !seen.has(e.id)) {
        return e.id;
      }
      const slurs = String(e.extraXml || '');
      if (/<slur\b[^>]*type=["']start["']/.test(slurs)) inSlur = true;
      else if (/<slur\b[^>]*type=["']stop["']/.test(slurs)) inSlur = false;
    }
  }
  return null;
}

// Many scores print the words once for several voices, so an empty staff isn't always unfinished. Where
// the teacher typed in this bar, every voice still empty is wanted. Where they are only passing
// through, it has to be a gap: words right before or after, in a bar the first voice sings differently.
function _sfWantsWords(model, route, { partIndex, staff, voice }, measureIndex) {
  if (route.typed.has(measureIndex)) return true;
  const part = model.parts[partIndex], { home } = route;
  if (!_sfHasWords(part.measures.slice(Math.max(0, measureIndex - 1), measureIndex + 2), staff)) return false;
  const first = sfMeasureSungNotes(model.parts[home.partIndex]?.measures[measureIndex], home.staff, home.voice);
  return !first.length || !sfVocalMeasureRhythmMatches(first, sfMeasureSungNotes(part.measures[measureIndex], staff, voice));
}

// The next note to type under, or null when there is nowhere near to go. Remembers the move.
function sfStepLyricRoute(model, route, fromId, dir, verse, pageOf) {
  const from = sfFindEntry(model, fromId);
  if (!from) return null;
  _sfRouteVerse(route, verse);
  if (dir < 0) {
    while (route.trail.length) {
      const id = route.trail.pop();
      if (id !== fromId && sfFindEntry(model, id)) return id;
    }
    return sfGetNearbyLyricNoteId(model, fromId, -1, pageOf);
  }
  const next = _sfNextOnRoute(model, route, from, verse, pageOf);
  if (next) route.trail.push(fromId);
  return next;
}

function _sfNextOnRoute(model, route, from, verse, pageOf) {
  const { home } = route;
  const line = _sfLineOf(from), bar = from.measureIndex, fromId = from.entry.id;
  const atHome = _sfSameLine(line, home);
  const seen = new Set(route.trail).add(fromId);

  // Finish this bar in this voice first.
  const inBar = from.measure.entries.filter(e => _sfIsLyricNote(e, line.staff, line.voice));
  const rest = inBar.slice(inBar.findIndex(e => e.id === fromId) + 1);
  const here = atHome ? rest[0] : rest.find(e =>
    !_sfIsTiedStopNote(e) && !seen.has(e.id) && !sfGetNoteLyricInfo(e, verse).text.trim());
  if (here) return here.id;

  // Then the other voices in this bar, and in any bars after it where the first voice is resting.
  const homeBars = model.parts[home.partIndex]?.measures || [];
  let homeNext = null, homeBar = bar + 1;
  for (; homeBar < homeBars.length && !homeNext; homeBar++) {
    homeNext = homeBars[homeBar].entries.find(e => _sfIsLyricNote(e, home.staff, home.voice)) || null;
  }
  if (homeNext) homeBar--;
  const tooFar = mi => mi - bar > 1 && pageOf(mi) !== pageOf(bar);
  const others = sfSungStaves(model).filter(s => s.partIndex !== home.partIndex || s.staff !== home.staff);
  for (let mi = bar; mi < homeBar; mi++) {
    for (const { partIndex, staff } of others) {
      const measure = model.parts[partIndex].measures[mi];
      const voice = _sfPrimaryVocalVoice(measure, staff);
      const other = { partIndex, staff, voice };
      const id = measure && _sfFirstMissingWord(model, other, mi, verse, seen);
      if (id && _sfWantsWords(model, route, other, mi)) return tooFar(mi) ? null : id;
    }
  }
  return homeNext && !tooFar(homeBar) ? homeNext.id : null;
}

// Where the teacher left off in the first voice: the note after the last one they typed there.
function sfRouteWayBack(model, route) {
  const last = route.trail.findLast(id => {
    const found = sfFindEntry(model, id);
    return found && _sfSameLine(_sfLineOf(found), route.home);
  });
  return last ? sfGetAdjacentLyricNoteId(model, last, 1) || last : null;
}

// ---------- Suggesting the first voice's words

// In another voice the words are usually the first voice's, a little earlier or later. Best clue: find
// the last words this voice sang in the first voice's line, and offer what came next there. Failing
// that, match this bar's syllables up in order.
function sfRouteSuggestion(model, route, noteId, verse) {
  const found = route && sfFindEntry(model, noteId);
  if (!found) return null;
  const line = _sfLineOf(found), { home } = route, bar = found.measureIndex;
  if (_sfSameLine(line, home)) return null;
  const wordsIn = ({ partIndex, staff, voice }, from, to) => {
    const out = [];
    for (let mi = Math.max(0, from); mi <= to; mi++) {
      for (const e of sfMeasureSungNotes(model.parts[partIndex]?.measures[mi], staff, voice)) {
        if (e.id === noteId) return out;
        const info = sfGetNoteLyricInfo(e, verse);
        if (info.text.trim()) out.push({ info, bar: mi, key: _sfNormLyricSyl(info.text) });
      }
    }
    return out;
  };
  const offer = info => ({ number: String(verse), text: info.text, syllabic: info.syllabic || 'single', extend: info.extend, source: 'first-voice' });
  const first = wordsIn(home, bar - 4, bar), before = wordsIn(line, bar - 2, bar).slice(-3).map(w => w.key);
  for (let n = before.length; n >= 1; n--) {
    const tail = before.slice(-n).join(' ');
    for (let i = first.length - 1; i >= n; i--) {
      if (first.slice(i - n, i).map(w => w.key).join(' ') === tail) return offer(first[i].info);
    }
  }
  const words = first.filter(w => w.bar === bar);
  const notes = sfMeasureSungNotes(found.measure, line.staff, line.voice);
  const at = notes.findIndex(e => e.id === noteId);
  return words[at] && (words.length === notes.length || !before.length) ? offer(words[at].info) : null;
}

// ---------- The note under the lyric box

// What to say when the box is in another voice, or null in the voice the teacher started in.
function sfRoutePlace(model, route, noteId) {
  const found = route && sfFindEntry(model, noteId);
  if (!found || _sfSameLine(_sfLineOf(found), route.home)) return null;
  // Scans often call every line "Voice", so lines that share a name go by their place on the page.
  const partName = partIndex => String(model.parts[partIndex].name || '').trim() || `Part ${partIndex + 1}`;
  const name = ({ partIndex, staff }) => {
    const own = partName(partIndex);
    if (sfSungStaves(model).filter(s => partName(s.partIndex) === own).length < 2) return own;
    const place = sfStaffBase(model.parts, partIndex) + staff - 1;
    return SF_LINE_ORDINALS[place] ? `the ${SF_LINE_ORDINALS[place]} line` : `staff ${place + 1}`;
  };
  return { voice: name(_sfLineOf(found)), home: name(route.home), bar: sfRepairBarNumber(model, found.measureIndex) };
}

function _sfEveryVoiceSeen(set) {
  try {
    if (set !== undefined) localStorage.setItem(SF_EVERY_VOICE_SEEN_KEY, String(set));
    return Number(localStorage.getItem(SF_EVERY_VOICE_SEEN_KEY)) || 0;
  } catch { return 0; }
}

// Says which voice and bar the box has moved to. The first few times it also says why, with a way out.
function sfShowRouteTip(pill, place, onTurnOff) {
  let tip = pill.querySelector('.sf-route-tip');
  if (!place) { tip?.remove(); return; }
  const capital = text => text[0].toUpperCase() + text.slice(1);
  const at = `${capital(place.voice.replace(/^the /, ''))}, bar ${place.bar}`;
  if (tip?.dataset.at !== at) {
    tip?.remove();
    const seen = _sfEveryVoiceSeen(), explain = seen < SF_EVERY_VOICE_EXPLAINS;
    if (explain) _sfEveryVoiceSeen(seen + 1);
    tip = document.createElement('div');
    tip.className = 'sf-route-tip';
    tip.dataset.at = at;
    tip.innerHTML = `<span class="sf-route-now" role="status">${esc(at)}</span>${explain ? `
      <p>${esc(capital(place.voice))} still needs words in this bar. When it’s done, you’ll go back to ${esc(place.home)}.</p>
      <p>To change this later: Words tab, “Every voice, bar by bar”.</p>
      <div class="sf-route-acts"><button type="button" class="sf-ebtn" data-route="ok">Got it</button>
        <button type="button" class="sf-ebtn" data-route="off">Turn off</button></div>` : ''}`;
    tip.classList.toggle('is-explained', explain);
    tip.addEventListener('mousedown', e => e.preventDefault());   // keep the cursor in the lyric box
    tip.addEventListener('click', e => {
      e.stopPropagation();
      const act = e.target.closest('[data-route]')?.dataset.route;
      if (!act) return;
      _sfEveryVoiceSeen(SF_EVERY_VOICE_EXPLAINS);
      tip.classList.remove('is-explained');
      tip.querySelectorAll('p, .sf-route-acts').forEach(el => el.remove());
      if (act === 'off') onTurnOff();
    });
    pill.appendChild(tip);
  }
  const verses = pill.querySelector('.sf-verse-tip');
  tip.style.setProperty('--sf-verses-below', verses?.style.getPropertyValue('--sf-verses-below') || '0px');
  // On the last line of a page there may be no room below, so it goes above the staff instead.
  const music = pill.closest('.sf-score-scroll')?.getBoundingClientRect();
  if (music) tip.style.maxWidth = `${music.width - 24}px`;
  tip.classList.remove('is-above');
  tip.classList.toggle('is-above', !!music && tip.getBoundingClientRect().bottom + 4 > music.bottom);
  sfKeepTipInMusic(pill, tip);
}
