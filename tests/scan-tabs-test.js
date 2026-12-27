'use strict';
// Scan & Fix: tabbed toolbar markup and keyboard navigation (web/scan-tabs.js).
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/scan-tabs-test.js

let passed = 0, failed = 0;
function check(name, got, want) {
  if (JSON.stringify(got) === JSON.stringify(want)) passed++;
  else { failed++; print(`FAIL: ${name} — got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`); }
}

load('web/scan-tabs.js');

function esc(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const H = {
  esc,
  glyph: cp => `[g${cp}]`,
  icon: () => '[icon]'
};

function makeView(over) {
  const o = over || {};
  const base = {
    mode: 'select',
    editMode: 'entry',
    selText: 'm. 3 (selected)',
    notes: {
      durations: [
        { v: 'half', label: 'Half', glyph: 0xe1d3, on: false },
        { v: 'quarter', label: 'Quarter', glyph: 0xe1d5, on: true }
      ],
      canDuration: true,
      dotOn: false,
      accidentals: [
        { v: 'sharp', glyph: 0xe262, on: false },
        { v: 'flat', glyph: 0xe260, on: true }
      ],
      canAccidental: true,
      canInsert: true,
      canInsertBefore: true,
      canToggleRest: true,
      isRest: false,
      restAction: 'Convert to rest',
      canTie: true,
      tieOn: false,
      tieTitle: 'Tie to the next note',
      canTuplet: true,
      dupletOn: false,
      tripletOn: false,
      canPitch: true,
      remove: { act: 'del', enabled: true, title: 'Remove selected item' },
      gap: null
    },
    bars: {
      canDelete: true,
      deleteCount: 1,
      clearTitle: 'Clear this bar',
      canPaste: false,
      pasteTitle: 'Copy a bar first',
      spokenOn: false,
      canSpoken: true,
      spokenTitle: 'Toggle Spoken / X-notehead (X)',
      scope: { label: 'All staves', title: 'Apply to all staves', multi: false }
    },
    staves: {
      active: 0,
      count: 4,
      name: 'Soprano',
      others: [{ i: 1, name: 'Alto' }, { i: 2, name: 'Tenor' }]
    },
    time: { clef: 'Treble', time: '4/4', key: '3♯ A', tempo: '♩=116', repeatOn: false, lastChange: '' },
    words: {
      canLyric: true,
      editingLyric: false,
      hasSelectedLyric: false,
      hasSelectedText: false,
      canPlace: true,
      place: 'below',
      canRemove: true,
      showUseSuggestion: true,
      canUseSuggestion: true,
      suggestOn: true,
      suggestLabel: 'On · 4',
      showFillBar: true,
      showFillSong: true,
      canFillSong: true,
      copyPartsLabel: 'Copy to matching parts (3)',
      hasHeader: true,
      hasLyrics: true,
      scopeLabel: 'Verse 1, bars 1–4',
      verseMoveButtonsHtml: '',
      verseMoveHtml: ''
    },
    voices: {
      staffLabel: 'Soprano',
      desc: 'Quarter note',
      list: [{ v: '1', on: true }, { v: '2', on: false }],
      target: '2',
      canMove: true,
      inChord: true,
      canStack: true
    }
  };
  return {
    mode: o.mode !== undefined ? o.mode : base.mode,
    editMode: o.editMode !== undefined ? o.editMode : base.editMode,
    selText: o.selText !== undefined ? o.selText : base.selText,
    notes: Object.assign({}, base.notes, o.notes),
    bars: Object.assign({}, base.bars, o.bars),
    staves: Object.assign({}, base.staves, o.staves),
    time: Object.assign({}, base.time, o.time),
    words: Object.assign({}, base.words, o.words),
    voices: o.voices === null ? null : Object.assign({}, base.voices, o.voices)
  };
}

function attrValues(html, attr) {
  const re = new RegExp(`\\b${attr}="([^"]*)"`, 'g');
  const vals = [];
  let m;
  while ((m = re.exec(html)) !== null) vals.push(m[1]);
  return vals;
}

function hasAttrVal(html, attr, val) {
  return attrValues(html, attr).includes(val);
}

function findTag(html, snippet) {
  const re = /<(?:button|input|select)\b[^>]*>/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    if (m[0].includes(snippet)) return m[0];
  }
  return '';
}

// 1. Tab ids, order, sfToolTab, sfNextToolTab
const tabIds = SF_TOOL_TABS.map(t => t[0]);
check('tab ids and order', tabIds, ['notes', 'bars', 'staves', 'time', 'words', 'voices']);
check('tab labels', SF_TOOL_TABS.map(t => t[1]), ['Notes', 'Bars', 'Staves', 'Clef, key & time', 'Words', 'Voices']);
check('sfToolTab good', sfToolTab('words'), 'words');
check('sfToolTab bad', sfToolTab('unknown'), 'notes');
check('sfToolTab missing', sfToolTab(), 'notes');
check('sfToolTab null', sfToolTab(null), 'notes');
check('sfNextToolTab right', sfNextToolTab('notes', 'ArrowRight'), 'bars');
check('sfNextToolTab right wrap', sfNextToolTab('voices', 'ArrowRight'), 'notes');
check('sfNextToolTab left', sfNextToolTab('bars', 'ArrowLeft'), 'notes');
check('sfNextToolTab left wrap', sfNextToolTab('notes', 'ArrowLeft'), 'voices');
check('sfNextToolTab Home', sfNextToolTab('time', 'Home'), 'notes');
check('sfNextToolTab End', sfNextToolTab('bars', 'End'), 'voices');
check('sfNextToolTab other key', sfNextToolTab('notes', 'Enter'), null);

// 2. Selection, unique tab tools, full inventory, and duplicate ids
const fullView = makeView({ notes: { gap: { removeTitle: 'Remove this hidden gap' } } });
const byTab = {};
for (const id of tabIds) byTab[id] = sfToolbarHtml(fullView, id, H);

for (const id of tabIds) {
  const html = byTab[id];
  const selected = attrValues(html, 'aria-selected').filter(v => v === 'true');
  check(`${id}: exactly one tab selected`, selected.length, 1);
  check(`${id}: active tab has on and tabindex 0`, findTag(html, `id="sf-tab-${id}"`).includes('class="sf-tab on"') && findTag(html, `id="sf-tab-${id}"`).includes('tabindex="0"'), true);
  check(`${id}: tabpanel labelledby`, html.includes(`aria-labelledby="sf-tab-${id}"`), true);
  const ids = attrValues(html, 'id');
  check(`${id}: no duplicate ids`, ids.length, new Set(ids).size);
}

const inventory = [
  ['data-sf-ed', [
    'dur', 'dot', 'tuplet', 'acc', 'ins-note', 'ins-rest',
    'toggle-rest', 'tie', 'step', 'del', 'clear-bar', 'copy-all',
    'copy-rhythm', 'paste', 'spoken', 'lyric', 'text', 'text-placement', 'accept-lyric',
    'toggle-auto-suggest', 'accept-lyric-bar'
  ]],
  ['data-sf-pop', ['clef', 'meter', 'key', 'tempo', 'repeat', 'bar', 'notes-more', 'words-song', 'clear-lyrics', 'stack-preview', 'staves']],
  ['data-sf-bar-act', ['add-bar', 'delete-bar', 'scope']],
  ['data-sf-nav', ['-1', '1']],
  ['data-sf-staff-act', ['up', 'down', 'add-above', 'add-below', 'combine', 'delete']],
  ['data-voice-move', ['note', 'all']],
  ['id', ['sf-voice-swap-btn', 'sf-gap-fill-btn', 'sf-gap-remove-btn']]
];

for (const [attr, vals] of inventory) {
  for (const val of vals) {
    const found = tabIds.filter(id => hasAttrVal(byTab[id], attr, val));
    if (attr === 'data-sf-ed' && val === 'del') {
      check('inventory data-sf-ed=del in notes and words', found, ['notes', 'words']);
    } else {
      check(`inventory ${attr}=${val} in one tab`, found.length, 1);
    }
  }
}

// Exception: clear-bar also appears in notes when remove.act is clear-bar
const clearActView = makeView({ notes: { remove: { act: 'clear-bar', enabled: true, title: 'Clear bar' } } });
check('clear-bar in notes when remove.act is clear-bar',
  tabIds.filter(id => hasAttrVal(sfToolbarHtml(clearActView, id, H), 'data-sf-ed', 'clear-bar')),
  ['notes', 'bars']);

// 3. Disabled and " on" states across tabs
const stateView = makeView({
  mode: 'select',
  editMode: 'repair',
  notes: {
    canDuration: false, dotOn: true, canAccidental: false, canInsert: false, canInsertBefore: false,
    canToggleRest: false, canTie: false, tieOn: true, canTuplet: false, dupletOn: true, tripletOn: true,
    canPitch: false, remove: { act: 'del', enabled: false, title: 'Remove selected item' }
  },
  bars: { canDelete: false, deleteCount: 3, canPaste: true, spokenOn: true, canSpoken: false, scope: { label: '2 staves', title: 'Two', multi: true } },
  staves: { active: 3, count: 4, name: 'Bass', others: [{ i: 0, name: 'Soprano' }] },
  time: { time: '6/8', key: '2♭ B♭', tempo: '♩=90', repeatOn: true },
  words: { canLyric: false, hasSelectedLyric: true, hasSelectedText: true, canPlace: false, place: 'above', canUseSuggestion: false, suggestOn: false, canFillSong: false },
  voices: { staffLabel: 'Bass', desc: 'Rest', list: [{ v: '1', on: false }, { v: '2', on: true }], target: '1', canMove: false, inChord: false, canStack: false }
});

const nHtml = sfToolbarHtml(stateView, 'notes', H);
check('notes dur disabled and on', findTag(nHtml, 'data-v="quarter"').includes('disabled') && findTag(nHtml, 'data-v="quarter"').includes(' on"'), true);
check('notes dot disabled and on', findTag(nHtml, 'data-sf-ed="dot"').includes('disabled') && findTag(nHtml, 'data-sf-ed="dot"').includes(' on"'), true);
check('notes acc disabled and on', findTag(nHtml, 'data-v="flat"').includes('disabled') && findTag(nHtml, 'data-v="flat"').includes(' on"'), true);
check('notes tie disabled and on', findTag(nHtml, 'data-sf-ed="tie"').includes('disabled') && findTag(nHtml, 'data-sf-ed="tie"').includes(' on"'), true);
check('notes tuplet disabled and on', findTag(nHtml, 'data-v="triplet"').includes('disabled') && findTag(nHtml, 'data-v="triplet"').includes(' on"'), true);
check('notes pitch disabled', findTag(nHtml, 'data-sf-ed="step"').includes('disabled'), true);
check('notes remove disabled', findTag(nHtml, 'data-sf-ed="del"').includes('disabled'), true);
check('notes has More button', hasAttrVal(nHtml, 'data-sf-pop', 'notes-more'), true);
check('editMode repair selected', nHtml.includes('<option value="repair" selected>Freeform Repair</option>'), true);

const bHtml = sfToolbarHtml(stateView, 'bars', H);
check('bars scope appears before bar actions', bHtml.indexOf('data-sf-bar-act="scope"') < bHtml.indexOf('data-sf-bar-act="add-bar"'), true);
check('bars Delete 3 bars and disabled', bHtml.includes('>Delete 3 bars</button>') && findTag(bHtml, 'data-sf-bar-act="delete-bar"').includes('disabled'), true);
check('bars paste on when canPaste', findTag(bHtml, 'data-sf-ed="paste"').includes(' on"') && !findTag(bHtml, 'data-sf-ed="paste"').includes('disabled'), true);
check('bars spoken on and disabled', findTag(bHtml, 'data-sf-ed="spoken"').includes(' on"') && findTag(bHtml, 'data-sf-ed="spoken"').includes('disabled'), true);
check('bars scope multi class', findTag(bHtml, 'data-sf-bar-act="scope"').includes('sf-scope-pill multi'), true);

const sHtml = sfToolbarHtml(stateView, 'staves', H);
check('staves down disabled at end', findTag(sHtml, 'data-sf-staff-act="down"').includes('disabled'), true);
check('staves up enabled away from start', !findTag(sHtml, 'data-sf-staff-act="up"').includes('disabled'), true);
check('staves combine names both staves', sHtml.includes('>Combine Bass with Soprano</button>'), true);
check('staves delete names active staff', sHtml.includes('>Delete Bass</button>'), true);

const tHtml = sfToolbarHtml(stateView, 'time', H);
check('time repeat on', findTag(tHtml, 'data-sf-pop="repeat"').includes(' on"'), true);
check('time labels formatted with clef', tHtml.includes('>Clef Treble</button>') && tHtml.includes('>Time 6/8</button>') && tHtml.includes('>Tempo ♩=90</button>'), true);

const wHtml = sfToolbarHtml(stateView, 'words', H);
check('words scope appears before lyric button', wHtml.indexOf('Verse 1, bars 1–4') < wHtml.indexOf('data-sf-ed="lyric"'), true);
check('words Clear lyrics next to scope', wHtml.indexOf('data-sf-pop="clear-lyrics"') < wHtml.indexOf('data-sf-ed="lyric"'), true);
check('words has Whole song menu', wHtml.includes('>Whole song ▾</button>'), true);
check('words Edit lyric disabled', wHtml.includes('>Edit lyric</button>') && findTag(wHtml, 'data-sf-ed="lyric"').includes('disabled'), true);
check('words Edit text', wHtml.includes('>Edit text</button>'), true);
check('words above on and disabled', findTag(wHtml, 'data-v="above"').includes(' on"') && findTag(wHtml, 'data-v="above"').includes('disabled'), true);

const vHtml = sfToolbarHtml(stateView, 'voices', H);
check('voices active voice on', findTag(vHtml, 'data-voice-index="1"').includes(' on"'), true);
check('voices stack disabled', findTag(vHtml, 'data-sf-pop="stack-preview"').includes('disabled'), true);
const vFull = sfToolbarHtml(makeView(), 'voices', H);
check('voices spells out Move to voice 2', vFull.includes('>Move note to voice 2</button>') && vFull.includes('>Move chord to voice 2</button>') && vFull.includes('>Swap voice 1 and 2</button>'), true);

// Compact initial toolbar (collapsed: true)
const collapsedView = Object.assign(makeView(), { collapsed: true });
const cHtml = sfToolbarHtml(collapsedView, 'notes', H);
check('collapsed toolbar hides tab tools panel', cHtml.includes('id="sf-tab-tools"') && cHtml.includes('hidden></div>'), true);
check('collapsed toolbar marks no tab selected', attrValues(cHtml, 'aria-selected').every(v => v === 'false'), true);

// 4. The gap buttons come last, so nothing before them moves
const noGapNotes = sfToolbarHtml(makeView(), 'notes', H);
check('a hidden gap only adds buttons at the end', byTab.notes.startsWith(noGapNotes.slice(0, -'</div>'.length)), true);

// 5. Done erasing and Done adding rules
const eraseView = makeView({ mode: 'erase' });
const eraseNotes = sfToolbarHtml(eraseView, 'notes', H);
const eraseBars = sfToolbarHtml(eraseView, 'bars', H);
check('erase mode shows Done erasing on notes', eraseNotes.includes('>Done erasing</button>'), true);
check('erase mode shows Done erasing on bars', eraseBars.includes('>Done erasing</button>'), true);
check('erase mode hides Erase button in notes', hasAttrVal(eraseNotes, 'data-sf-mode', 'erase'), false);

const inputView = makeView({ mode: 'input' });
const inputNotes = sfToolbarHtml(inputView, 'notes', H);
const inputBars = sfToolbarHtml(inputView, 'bars', H);
check('input mode omits Done adding on notes', inputNotes.includes('Done adding'), false);
check('input mode shows Done adding on other tabs', inputBars.includes('>Done adding</button>') && findTag(inputBars, 'data-sf-mode="select"').includes('class="sf-ebtn on"'), true);

// 6. Escaping and unescaped verseMoveHtml
const tricky = 'Tenor <1> & "2"';
const escTricky = esc(tricky);
const verseHtml = '<button type="button" class="sf-ebtn" data-sf-verse="2">Move to v.2</button>';
const escView = makeView({
  selText: tricky,
  staves: { active: 0, count: 2, name: tricky, others: [{ i: 1, name: tricky }] },
  words: { verseMoveHtml: verseHtml },
  voices: { staffLabel: tricky, desc: 'Note <A>', list: [{ v: '1', on: true }], target: '2', canMove: false, inChord: false, canStack: true }
});
const stavesEsc = sfToolbarHtml(escView, 'staves', H);
const voicesEsc = sfToolbarHtml(escView, 'voices', H);
const wordsEsc = sfToolbarHtml(escView, 'words', H);
check('staves escapes staff name everywhere', !stavesEsc.includes(tricky) && stavesEsc.includes(escTricky), true);
check('voices escapes staff name everywhere', !voicesEsc.includes(tricky) && voicesEsc.includes(escTricky), true);
check('words keeps verseMoveHtml unescaped', wordsEsc.includes(verseHtml), true);

// 7. Voices null, one staff only, no others to combine with
const nullVoices = sfToolbarHtml(makeView({ voices: null }), 'voices', H);
check('voices null shows note in sf-voice-panel', nullVoices.includes('id="sf-voice-panel"') && nullVoices.includes('<span class="sf-tab-note">Click a note or bar to see its voices.</span>'), true);
check('voices null has no stack button', hasAttrVal(nullVoices, 'data-sf-pop', 'stack-preview'), false);

const oneStaff = sfToolbarHtml(makeView({ staves: { active: 0, count: 1, name: 'Solo', others: [] } }), 'staves', H);
check('one staff disables up, down, delete',
  findTag(oneStaff, 'data-sf-staff-act="up"').includes('disabled') &&
  findTag(oneStaff, 'data-sf-staff-act="down"').includes('disabled') &&
  findTag(oneStaff, 'data-sf-staff-act="delete"').includes('disabled'), true);
check('one staff omits combine group', !oneStaff.includes('data-sf-staff-into') && !hasAttrVal(oneStaff, 'data-sf-staff-act', 'combine'), true);

const noOthers = sfToolbarHtml(makeView({ staves: { active: 0, count: 2, name: 'Piano', others: [] } }), 'staves', H);
check('no others omits combine group', !noOthers.includes('data-sf-staff-into') && !hasAttrVal(noOthers, 'data-sf-staff-act', 'combine'), true);

// 8. view unchanged after calls
const intact = makeView({ notes: { gap: { removeTitle: 'Remove gap' } } });
const snapshot = JSON.stringify(intact);
for (const id of tabIds) sfToolbarHtml(intact, id, H);
check('view unchanged after rendering all tabs', JSON.stringify(intact), snapshot);

print(`scan-tabs-test: ${passed} passed, ${failed} failed`);
if (failed) throw new Error(`${failed} test(s) failed`);
