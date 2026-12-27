'use strict';
/* Rehearsal Scan & Fix — the editing tools, sorted into tabs by topic. Returns HTML only:
   scan-ui.js says what is selected (view) and listens to the buttons. */

const SF_TOOL_TABS = [
  ['notes', 'Notes'],
  ['bars', 'Bars'],
  ['staves', 'Staves'],
  ['time', 'Clef, key & time'],
  ['words', 'Words'],
  ['voices', 'Voices']
];

const _sfTabClefs = [
  ['treble', 'Treble'],
  ['treble8', 'Treble (8 below)'],
  ['bass', 'Bass'],
  ['percussion', 'Percussion']
];

const _sfTabSteps = [
  ['step', '-1', '↓', 'Step down (↓)', true],
  ['step', '1', '↑', 'Step up (↑)', true],
  ['oct', '-1', '−8va', 'Octave down (Shift+↓)', false],
  ['oct', '1', '+8va', 'Octave up (Shift+↑)', false]
];

function sfToolTab(id) {
  for (let i = 0; i < SF_TOOL_TABS.length; i++) {
    if (SF_TOOL_TABS[i][0] === id) return id;
  }
  return 'notes';
}

function sfNextToolTab(id, key) {
  const n = SF_TOOL_TABS.length;
  const cur = sfToolTab(id);
  let idx = 0;
  for (let i = 0; i < n; i++) {
    if (SF_TOOL_TABS[i][0] === cur) { idx = i; break; }
  }
  if (key === 'ArrowRight') return SF_TOOL_TABS[(idx + 1) % n][0];
  if (key === 'ArrowLeft') return SF_TOOL_TABS[(idx - 1 + n) % n][0];
  if (key === 'Home') return SF_TOOL_TABS[0][0];
  if (key === 'End') return SF_TOOL_TABS[n - 1][0];
  return null;
}

function _sfTabBtn(cfg, esc) {
  const cls = [cfg.cls || 'sf-ebtn', cfg.on ? 'on' : ''].filter(Boolean).join(' ');
  let out = `<button type="button" class="${cls}"`;
  if (cfg.id) out += ` id="${esc(cfg.id)}"`;
  if (cfg.attrs) {
    for (const k in cfg.attrs) {
      if (cfg.attrs[k] !== undefined && cfg.attrs[k] !== null) {
        out += ` ${k}="${esc(String(cfg.attrs[k]))}"`;
      }
    }
  }
  if (cfg.disabled) out += ' disabled';
  if (cfg.title) out += ` title="${esc(cfg.title)}"`;
  if (cfg.ariaLabel) out += ` aria-label="${esc(cfg.ariaLabel)}"`;
  if (cfg.ariaPressed !== undefined) out += ` aria-pressed="${cfg.ariaPressed ? 'true' : 'false'}"`;
  return `${out}>${cfg.html}</button>`;
}

function _sfTabGroup(label, inner, esc, extraCls = '') {
  if (!inner) return '';
  const cls = ['sf-review-group sf-tool-grp', extraCls].filter(Boolean).join(' ');
  return `<div class="${cls}" role="group" aria-label="${esc(label)}">${inner}</div>`;
}

function _sfTabRow(view, activeTab, esc) {
  const collapsed = !!view.collapsed;
  const tabs = SF_TOOL_TABS.map(([id, label], idx) => {
    const on = !collapsed && id === activeTab;
    return _sfTabBtn({
      cls: 'sf-tab',
      on,
      id: `sf-tab-${id}`,
      attrs: {
        role: 'tab',
        'data-sf-tab': id,
        'aria-selected': on ? 'true' : 'false',
        'aria-expanded': on ? 'true' : 'false',
        'aria-controls': 'sf-tab-tools',
        tabindex: on || (collapsed && idx === 0) ? '0' : '-1'
      },
      html: esc(label)
    }, esc);
  }).join('');

  const doneErase = view.mode === 'erase'
    ? _sfTabBtn({
        cls: 'sf-ebtn eraser',
        on: true,
        attrs: { 'data-sf-mode': 'select' },
        title: 'Exit erase mode (E)',
        html: 'Done erasing'
      }, esc)
    : '';

  const doneAdd = view.mode === 'input' && (collapsed || activeTab !== 'notes')
    ? _sfTabBtn({
        cls: 'sf-ebtn',
        on: true,
        attrs: { 'data-sf-mode': 'select' },
        title: 'Stop adding notes (N)',
        html: 'Done adding'
      }, esc)
    : '';

  const modeHint = view.editMode === 'entry'
    ? 'Keeps bar beats exact · Delete makes a rest'
    : 'Deletes freely · later notes stay on beat';
  const modeSel = `<select class="sf-edit-mode" aria-label="Editing mode" title="${esc(modeHint)}">` +
    `<option value="entry"${view.editMode === 'entry' ? ' selected' : ''}>Score Entry</option>` +
    `<option value="repair"${view.editMode === 'repair' ? ' selected' : ''}>Freeform Repair</option>` +
    `</select>`;

  const collapseBtn = !collapsed && view.canCollapse
    ? _sfTabBtn({
        cls: 'sf-ebtn sf-tab-collapse',
        attrs: { 'data-sf-tools-collapse': '1' },
        title: 'Hide editing tools',
        ariaLabel: 'Hide editing tools',
        html: 'Hide'
      }, esc)
    : '';

  return `<div class="sf-tab-row${collapsed ? ' is-compact' : ''}">` +
    `<div class="sf-tabs" role="tablist" aria-label="Editing tools">${tabs}</div>` +
    `<span class="sf-tab-sel">${esc(view.selText)}</span>` +
    `${doneErase}${doneAdd}${modeSel}${collapseBtn}` +
    `</div>`;
}

function _sfTabNotes(view, h) {
  const esc = h.esc;
  const n = view.notes;
  const isInput = view.mode === 'input';
  const groups = [];

  const addBtn = _sfTabBtn({
    cls: 'sf-ebtn sf-input-btn',
    on: isInput,
    attrs: { 'data-sf-mode': isInput ? 'select' : 'input' },
    title: 'Hover on staff to preview and click to place notes (N)',
    ariaPressed: isInput,
    html: `${h.glyph(0xe1d5)}<span>Add</span>`
  }, esc);
  groups.push(_sfTabGroup('Note input', addBtn, esc));

  const lengths =
    n.durations.map(d => _sfTabBtn({
      cls: 'sf-ebtn is-icon',
      on: d.on,
      attrs: { 'data-sf-ed': 'dur', 'data-v': d.v },
      disabled: !n.canDuration,
      title: `${d.label} duration`,
      ariaLabel: `${d.label} duration`,
      html: h.glyph(d.glyph)
    }, esc)).join('') +
    _sfTabBtn({
      cls: 'sf-ebtn is-icon',
      on: n.dotOn,
      attrs: { 'data-sf-ed': 'dot' },
      disabled: !n.canDuration,
      title: 'Toggle augmentation dot (.)',
      ariaLabel: 'Toggle augmentation dot',
      html: h.glyph(0xe1e7)
    }, esc);
  groups.push(_sfTabGroup('Note lengths', lengths, esc));

  const accs = n.accidentals.map(a => _sfTabBtn({
    cls: 'sf-ebtn is-icon',
    on: a.on,
    attrs: { 'data-sf-ed': 'acc', 'data-v': a.v },
    disabled: !n.canAccidental,
    title: a.v,
    ariaLabel: a.v,
    html: h.glyph(a.glyph)
  }, esc)).join('');
  groups.push(_sfTabGroup('Accidentals', accs, esc));

  const pitchSteps = _sfTabSteps.slice(0, 2).map(([ed, v, lbl, title, isIcon]) => _sfTabBtn({
    cls: isIcon ? 'sf-ebtn is-icon' : 'sf-ebtn',
    attrs: { 'data-sf-ed': ed, 'data-v': v },
    disabled: !n.canPitch,
    title,
    ariaLabel: isIcon ? title : undefined,
    html: lbl
  }, esc)).join('');
  groups.push(_sfTabGroup('Pitch', pitchSteps, esc));

  const insertTie =
    _sfTabBtn({ attrs: { 'data-sf-ed': 'ins-note' }, disabled: !n.canInsert, title: 'Insert a note after selection', html: '+ Note' }, esc) +
    _sfTabBtn({ attrs: { 'data-sf-ed': 'ins-rest' }, disabled: !n.canInsert, title: 'Insert a rest after selection', html: '+ Rest' }, esc) +
    _sfTabBtn({
      cls: 'sf-ebtn is-icon',
      attrs: { 'data-sf-ed': 'toggle-rest' },
      disabled: !n.canToggleRest,
      title: `${n.restAction} (R)`,
      ariaLabel: n.restAction,
      html: h.glyph(n.isRest ? 0xe1d5 : 0xe4e5)
    }, esc) +
    _sfTabBtn({
      cls: 'sf-ebtn is-icon',
      on: n.tieOn,
      attrs: { 'data-sf-ed': 'tie' },
      disabled: !n.canTie,
      title: n.tieTitle,
      ariaLabel: 'Toggle tie',
      html: h.icon('tie', '⌒')
    }, esc) +
    _sfTabBtn({
      cls: 'sf-ebtn is-icon',
      on: n.dupletOn,
      attrs: { 'data-sf-ed': 'tuplet', 'data-v': 'duplet' },
      disabled: !n.canTuplet,
      title: 'Toggle duplet (2 in the time of 3) on this pair (2)',
      ariaLabel: 'Toggle duplet',
      html: h.glyph(0xe882)
    }, esc) +
    _sfTabBtn({
      cls: 'sf-ebtn is-icon',
      on: n.tripletOn,
      attrs: { 'data-sf-ed': 'tuplet', 'data-v': 'triplet' },
      disabled: !n.canTuplet,
      title: 'Toggle triplet (3 in the time of 2) on this group (Shift+2)',
      ariaLabel: 'Toggle triplet',
      html: h.glyph(0xe883)
    }, esc);
  groups.push(_sfTabGroup('Insert, tie, and tuplets', insertTie, esc, 'sf-notes-secondary'));

  const delTitle = n.remove.title.includes('(Delete / Backspace)')
    ? n.remove.title
    : `${n.remove.title} (Delete / Backspace)`;
  const delLabel = n.remove.label || 'Delete';
  const eraseTitle = view.editMode === 'entry'
    ? 'Click-to-erase tool: click any item to remove it (notes become rests so beats stay occupied) (E)'
    : 'Click-to-erase tool: click any item to remove it (notes leave an open beat gap) (E)';
  const delErase =
    _sfTabBtn({ cls: 'sf-ebtn danger', attrs: { 'data-sf-ed': n.remove.act }, disabled: !n.remove.enabled, title: delTitle, html: esc(delLabel) }, esc) +
    (view.mode === 'erase' ? '' : _sfTabBtn({
      cls: 'sf-ebtn sf-notes-secondary-btn',
      attrs: { 'data-sf-mode': 'erase' },
      title: eraseTitle,
      ariaPressed: false,
      html: 'Erase tool'
    }, esc));
  groups.push(_sfTabGroup('Delete and erase', delErase, esc));

  const more = _sfTabBtn({
    attrs: { 'data-sf-pop': 'notes-more' },
    title: 'Insert before, octave up/down, enharmonic respell, and more note actions',
    html: 'More ▾'
  }, esc);
  groups.push(_sfTabGroup('More note options', more, esc));

  const nav =
    _sfTabBtn({ attrs: { 'data-sf-nav': '-1' }, title: 'Previous note or rest (←)', html: 'Previous' }, esc) +
    _sfTabBtn({ attrs: { 'data-sf-nav': '1' }, title: 'Next note or rest (→)', html: 'Next' }, esc);
  groups.push(_sfTabGroup('Navigation', nav, esc, 'sf-notes-secondary'));

  // Last, so Delete stays put for a second click after a delete leaves a gap.
  if (n.gap) {
    groups.push(_sfTabGroup('Hidden gap',
      _sfTabBtn({ id: 'sf-gap-fill-btn', title: 'Replace this hidden gap with rests (keeps timing)', html: 'Fill rest' }, esc) +
      _sfTabBtn({ cls: 'sf-ebtn danger', id: 'sf-gap-remove-btn', title: n.gap.removeTitle, html: 'Remove gap' }, esc), esc));
  }

  return groups.join('');
}

function _sfTabBars(view, h) {
  const esc = h.esc;
  const b = view.bars;
  const delLabel = b.deleteCount > 1 ? `Delete ${b.deleteCount} bars` : 'Delete bar';

  const scope = b.scope
    ? (b.scope.interactive === false
      ? `<span class="sf-scope-pill is-static" title="${esc(b.scope.title)}">${esc(b.scope.label)}</span>`
      : _sfTabBtn({
          cls: b.scope.multi ? 'sf-scope-pill multi' : 'sf-scope-pill',
          attrs: { 'data-sf-bar-act': 'scope' },
          title: b.scope.title,
          html: esc(b.scope.label)
        }, esc))
    : '';

  const barEdit =
    _sfTabBtn({ attrs: { 'data-sf-bar-act': 'add-bar' }, title: 'Insert an empty bar after this measure', html: '+ Bar' }, esc) +
    _sfTabBtn({
      attrs: { 'data-sf-ed': 'clear-bar' },
      title: b.clearTitle,
      html: 'Clear bar'
    }, esc);

  const clip =
    _sfTabBtn({ attrs: { 'data-sf-ed': 'copy-all' }, title: 'Copy all notes, rhythm, lyrics, and markings from selected measure(s) (⌘C)', html: 'Copy' }, esc) +
    _sfTabBtn({ attrs: { 'data-sf-ed': 'copy-rhythm' }, title: 'Copy only the rhythm from selected measure(s) — keeps target pitches when pasting (⌘⇧C)', html: 'Copy rhythm' }, esc) +
    _sfTabBtn({ on: b.canPaste, attrs: { 'data-sf-ed': 'paste' }, disabled: !b.canPaste, title: b.pasteTitle, html: 'Paste' }, esc);

  const spoken = _sfTabBtn({
    on: b.spokenOn,
    attrs: { 'data-sf-ed': 'spoken' },
    disabled: !b.canSpoken,
    title: b.spokenTitle,
    html: 'Spoken'
  }, esc);

  const removeBar = _sfTabBtn({
    cls: 'sf-ebtn danger',
    attrs: { 'data-sf-bar-act': 'delete-bar' },
    disabled: !b.canDelete,
    title: b.deleteTitle || 'Remove the selected bar from every staff (later bars shift left). You can undo this.',
    html: delLabel
  }, esc);

  const more = _sfTabBtn({
    attrs: { 'data-sf-pop': 'bar' },
    title: 'Merge bars, pickup bar, spoken passage, clear bar, and staff scope',
    html: 'More ▾'
  }, esc);

  return _sfTabGroup('Staff scope', scope, esc) +
    _sfTabGroup('Bars', barEdit, esc) +
    _sfTabGroup('Clipboard', clip, esc) +
    _sfTabGroup('Spoken', spoken, esc) +
    _sfTabGroup('Remove bar', removeBar, esc, 'sf-tool-grp-danger') +
    _sfTabGroup('More bar options', more, esc);
}

function _sfTabStaves(view, h) {
  const esc = h.esc;
  const s = view.staves;
  const active = esc(String(s.active));
  const safeName = esc(s.name);

  const nameInput = `<input type="text" value="${safeName}" data-sf-staff-name="${active}" aria-label="Name for ${safeName}">`;

  const move =
    _sfTabBtn({
      attrs: { 'data-sf-staff-act': 'up', 'data-i': s.active },
      disabled: s.active <= 0,
      ariaLabel: `Move ${s.name} up`,
      html: 'Move up'
    }, esc) +
    _sfTabBtn({
      attrs: { 'data-sf-staff-act': 'down', 'data-i': s.active },
      disabled: s.active >= s.count - 1,
      ariaLabel: `Move ${s.name} down`,
      html: 'Move down'
    }, esc);

  const clefOpts = _sfTabClefs.map(([v, lbl]) => `<option value="${v}">${lbl}</option>`).join('');
  const add = `<select data-sf-staff-clef aria-label="Clef for new staff">${clefOpts}</select>` +
    _sfTabBtn({ attrs: { 'data-sf-staff-act': 'add-above' }, ariaLabel: `Add a staff above ${s.name}`, html: '+ Staff above' }, esc) +
    _sfTabBtn({ attrs: { 'data-sf-staff-act': 'add-below' }, ariaLabel: `Add a staff below ${s.name}`, html: '+ Staff below' }, esc);

  const firstOtherName = s.others.length ? s.others[0].name : '';
  const combine = s.others.length
    ? `<select data-sf-staff-into aria-label="Staff to combine ${safeName} with">` +
      s.others.map(o => `<option value="${esc(String(o.i))}">${esc(o.name)}</option>`).join('') +
      `</select>` +
      _sfTabBtn({
        attrs: { 'data-sf-staff-act': 'combine' },
        ariaLabel: `Combine ${s.name} with ${firstOtherName}`,
        html: `Combine ${safeName} with ${esc(firstOtherName)}`
      }, esc)
    : '';

  const all = _sfTabBtn({ attrs: { 'data-sf-pop': 'staves' }, title: 'Manage all staves', html: 'All staves ▾' }, esc);

  const del = _sfTabBtn({
    cls: 'sf-ebtn danger',
    attrs: { 'data-sf-staff-act': 'delete', 'data-i': s.active },
    disabled: s.count <= 1,
    ariaLabel: `Delete ${s.name}`,
    html: `Delete ${safeName}`
  }, esc);

  return _sfTabGroup('Staff name', nameInput, esc) +
    _sfTabGroup('Reorder staff', move, esc) +
    _sfTabGroup('Add staff', add, esc) +
    _sfTabGroup('Combine staves', combine, esc) +
    _sfTabGroup('All staves', all, esc) +
    _sfTabGroup('Delete staff', del, esc, 'sf-tool-grp-danger');
}

function _sfTabTime(view, h) {
  const esc = h.esc;
  const t = view.time;
  const clefLabel = t.clef ? `Clef ${t.clef}` : 'Clef';
  const main =
    _sfTabBtn({ attrs: { 'data-sf-pop': 'clef' }, title: 'Change the clef from this bar, or from the selected note', html: esc(clefLabel) }, esc) +
    _sfTabBtn({ attrs: { 'data-sf-pop': 'meter' }, title: 'Change time signature for this bar or from here on', html: `Time ${esc(t.time)}` }, esc) +
    _sfTabBtn({ attrs: { 'data-sf-pop': 'key' }, title: 'Change key signature at this measure', html: `Key ${esc(t.key)}` }, esc) +
    _sfTabBtn({ attrs: { 'data-sf-pop': 'tempo' }, title: 'Set tempo marking (BPM) at this measure', html: `Tempo ${esc(t.tempo)}` }, esc);

  const repeat = _sfTabBtn({
    on: t.repeatOn,
    attrs: { 'data-sf-pop': 'repeat' },
    title: 'Repeat barlines, endings, roadmap jumps, and when this part plays',
    html: 'Repeats ▾'
  }, esc);

  const scopeNote = t.lastChange
    ? `<span class="sf-tab-note sf-time-scope-note" role="status">${esc(t.lastChange)}</span>`
    : '';

  return _sfTabGroup('Clef, time, key, and tempo', main, esc) +
    _sfTabGroup('Repeats', repeat, esc) +
    scopeNote;
}

function _sfTabWords(view, h) {
  const esc = h.esc;
  const w = view.words;

  const scopeLabelHtml = w.scopeLabel
    ? `<span class="sf-scope-pill is-static sf-words-scope">${esc(w.scopeLabel)}</span>`
    : '';
  const clearLyricsBtn = w.hasLyrics
    ? _sfTabBtn({
        cls: 'sf-ebtn danger',
        attrs: { 'data-sf-pop': 'clear-lyrics' },
        title: w.scopeLabel ? `Clear lyrics in ${w.scopeLabel} or the whole song` : 'Clear lyrics',
        html: 'Clear lyrics'
      }, esc)
    : '';
  const scopeGroup = scopeLabelHtml + clearLyricsBtn + (w.verseMoveButtonsHtml || w.verseMoveHtml || '');

  const basic =
    _sfTabBtn({
      attrs: { 'data-sf-ed': 'lyric' },
      disabled: !w.canLyric,
      title: 'Enter lyrics (⌘L)',
      html: w.hasSelectedLyric ? 'Edit lyric' : 'Lyric'
    }, esc) +
    _sfTabBtn({
      attrs: { 'data-sf-ed': 'text' },
      title: 'Add or edit expression, dynamic, or direction text',
      html: w.hasSelectedText ? 'Edit text' : 'Text'
    }, esc) +
    _sfTabBtn({
      on: w.place === 'above',
      attrs: { 'data-sf-ed': 'text-placement', 'data-v': 'above' },
      disabled: !w.canPlace,
      title: 'Place selected text or lyric above the staff',
      html: 'Above'
    }, esc) +
    _sfTabBtn({
      on: w.place === 'below',
      attrs: { 'data-sf-ed': 'text-placement', 'data-v': 'below' },
      disabled: !w.canPlace,
      title: 'Place selected text or lyric below the staff',
      html: 'Below'
    }, esc);

  const remove = w.canRemove
    ? _sfTabBtn({ cls: 'sf-ebtn danger', attrs: { 'data-sf-ed': 'del' }, title: 'Remove selected item (Delete / Backspace)', html: 'Delete' }, esc)
    : '';

  const suggest =
    (w.showUseSuggestion ? _sfTabBtn({ attrs: { 'data-sf-ed': 'accept-lyric' }, disabled: !w.canUseSuggestion, html: 'Use suggested lyric' }, esc) : '') +
    _sfTabBtn({
      on: w.suggestOn,
      attrs: { 'data-sf-ed': 'toggle-auto-suggest' },
      title: 'Automatically suggest lyrics as you type',
      html: `Suggest: ${esc(w.suggestLabel)}`
    }, esc) +
    (w.showFillBar ? _sfTabBtn({
      attrs: { 'data-sf-ed': 'accept-lyric-bar' },
      title: 'Fill remaining empty syllables in this bar using scan/context suggestions',
      html: 'Fill bar'
    }, esc) : '');

  const hasSongMenu = !!(w.showFillSong || w.copyPartsLabel || w.hasHeader);
  const songWide = hasSongMenu
    ? _sfTabBtn({
        attrs: { 'data-sf-pop': 'words-song' },
        title: 'Fill whole song, copy lyrics to matching parts, and header tools',
        html: 'Whole song ▾'
      }, esc)
    : '';

  return _sfTabGroup('Scope and clear', scopeGroup, esc) +
    _sfTabGroup('Lyrics and text', basic, esc) +
    _sfTabGroup('Remove selected', remove, esc) +
    _sfTabGroup('Suggestions', suggest, esc) +
    _sfTabGroup('Whole-song tools', songWide, esc);
}

function _sfTabVoices(view, h) {
  const esc = h.esc;
  const vc = view.voices;
  if (!vc) {
    return `<div id="sf-voice-panel" class="sf-tab-voices"><span class="sf-tab-note">Click a note or bar to see its voices.</span></div>`;
  }

  const voiceBtns = vc.list.map((item, i) => _sfTabBtn({
    on: item.on,
    attrs: { 'data-voice-index': i },
    ariaLabel: `Voice ${item.v}`,
    ariaPressed: !!item.on,
    title: `Select voice ${item.v}`,
    html: `${h.glyph(0xe1d5)}${esc(item.v)}`
  }, esc)).join('');
  const info = `<strong>${esc(vc.staffLabel)}</strong>${voiceBtns}` +
    (vc.desc ? `<small>${esc(vc.desc)}</small>` : '');

  const safeTarget = esc(vc.target);
  let move = '';
  if (vc.inChord) {
    move += _sfTabBtn({
      attrs: { 'data-voice-move': 'note', 'data-target-voice': vc.target },
      title: `Take only this note out of the chord, into Voice ${vc.target}. Then it can have its own length.`,
      html: `Move note to voice ${safeTarget}`
    }, esc);
  }
  if (vc.canMove) {
    move += _sfTabBtn({
      attrs: { 'data-voice-move': 'all', 'data-target-voice': vc.target },
      title: `Move ${vc.inChord ? 'the whole chord' : 'selected note'} and its lyric to Voice ${vc.target}`,
      html: vc.inChord ? `Move chord to voice ${safeTarget}` : `Move to voice ${safeTarget}`
    }, esc);
  }
  if (vc.list.length >= 2) {
    const v0 = vc.list[0].v;
    const v1 = vc.list[1].v;
    move += _sfTabBtn({
      id: 'sf-voice-swap-btn',
      title: `Swap Voice ${v0} and Voice ${v1} in this bar`,
      html: `Swap voice ${esc(v0)} and ${esc(v1)}`
    }, esc);
  }

  const stack = _sfTabBtn({
    attrs: { 'data-sf-pop': 'stack-preview' },
    disabled: !vc.canStack,
    title: 'Preview and stack a chord note above the selected note (Shift+A..G)',
    html: '+ Stack…'
  }, esc);

  const inner = _sfTabGroup('Voices', info, esc) +
    _sfTabGroup('Move between voices', move, esc) +
    _sfTabGroup('Chord stack', stack, esc);

  return `<div id="sf-voice-panel" class="sf-tab-voices">${inner}</div>`;
}

const _sfTabRenderers = {
  notes: _sfTabNotes,
  bars: _sfTabBars,
  staves: _sfTabStaves,
  time: _sfTabTime,
  words: _sfTabWords,
  voices: _sfTabVoices
};

function sfToolbarHtml(view, tab, h) {
  const activeTab = sfToolTab(tab);
  const tabRow = _sfTabRow(view, activeTab, h.esc);
  if (view.collapsed) {
    return `${tabRow}<div class="sf-tab-tools" id="sf-tab-tools" role="tabpanel" aria-labelledby="sf-tab-${activeTab}" hidden></div>`;
  }
  const tools = _sfTabRenderers[activeTab](view, h);
  return `${tabRow}<div class="sf-tab-tools" id="sf-tab-tools" role="tabpanel" aria-labelledby="sf-tab-${activeTab}">${tools}</div>`;
}

if (typeof window !== 'undefined') {
  window.SF_TOOL_TABS = SF_TOOL_TABS;
  window.sfToolTab = sfToolTab;
  window.sfNextToolTab = sfNextToolTab;
  window.sfToolbarHtml = sfToolbarHtml;
}
