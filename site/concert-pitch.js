/* Concert pitch converter: written note or key to concert pitch, and back. Plain JS, no libraries.
   Spelling follows the interval (a clarinet part for concert C is written D, not C double-flat-flat). */
(function () {
  'use strict';

  var LET = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  var NAT = [0, 2, 4, 5, 7, 9, 11];
  var FIFTHS = [0, 2, 4, -1, 1, 3, 5];   // sharps (+) or flats (-) in the major key on each natural letter
  var ACC_TXT = { '-2': '♭♭', '-1': '♭', '0': '', '1': '♯', '2': '♯♯' };
  var SHARP_PC = [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [3, 0], [3, 1], [4, 0], [4, 1], [5, 0], [5, 1], [6, 0]];
  var FLAT_PC = [[0, 0], [1, -1], [1, 0], [2, -1], [2, 0], [3, 0], [4, -1], [4, 0], [5, -1], [5, 0], [6, -1], [6, 0]];

  // steps = letter names to move and semis = half steps to move, going from written to concert (negative = lower).
  var GROUPS = [
    { name: 'C instruments (sound as written)', list: [
      { id: 'flute', name: 'Flute', steps: 0, semis: 0 },
      { id: 'oboe', name: 'Oboe', steps: 0, semis: 0 },
      { id: 'bassoon', name: 'Bassoon', steps: 0, semis: 0 },
      { id: 'trombone', name: 'Trombone', steps: 0, semis: 0 },
      { id: 'euph-bc', name: 'Euphonium (bass clef)', steps: 0, semis: 0 },
      { id: 'tuba', name: 'Tuba', steps: 0, semis: 0 },
      { id: 'violin', name: 'Violin', steps: 0, semis: 0 },
      { id: 'viola', name: 'Viola', steps: 0, semis: 0 },
      { id: 'cello', name: 'Cello', steps: 0, semis: 0 },
      { id: 'piano', name: 'Piano, voice, mallets', steps: 0, semis: 0 }
    ] },
    { name: 'B♭ instruments', list: [
      { id: 'clarinet', name: 'B♭ Clarinet', steps: -1, semis: -2, iv: 'a major 2nd' },
      { id: 'bass-clar', name: 'Bass Clarinet', steps: -8, semis: -14, iv: 'a major 9th' },
      { id: 'sop-sax', name: 'Soprano Sax', steps: -1, semis: -2, iv: 'a major 2nd' },
      { id: 'tenor-sax', name: 'Tenor Sax', steps: -8, semis: -14, iv: 'a major 9th' },
      { id: 'trumpet', name: 'B♭ Trumpet / Cornet', steps: -1, semis: -2, iv: 'a major 2nd' },
      { id: 'euph-tc', name: 'Euphonium / Baritone (treble clef)', steps: -8, semis: -14, iv: 'a major 9th' }
    ] },
    { name: 'E♭ instruments', list: [
      { id: 'alto-sax', name: 'Alto Sax', steps: -5, semis: -9, iv: 'a major 6th' },
      { id: 'alto-clar', name: 'Alto Clarinet', steps: -5, semis: -9, iv: 'a major 6th' },
      { id: 'bari-sax', name: 'Baritone Sax', steps: -12, semis: -21, iv: 'an octave and a major 6th' },
      { id: 'eb-clar', name: 'E♭ Clarinet', steps: 2, semis: 3, iv: 'a minor 3rd' }
    ] },
    { name: 'F and G instruments', list: [
      { id: 'horn', name: 'French Horn (in F)', steps: -4, semis: -7, iv: 'a perfect 5th' },
      { id: 'eng-horn', name: 'English Horn', steps: -4, semis: -7, iv: 'a perfect 5th' },
      { id: 'alto-flute', name: 'Alto Flute (in G)', steps: -3, semis: -5, iv: 'a perfect 4th' }
    ] },
    { name: 'C instruments in a different octave', list: [
      { id: 'piccolo', name: 'Piccolo', steps: 7, semis: 12, iv: 'an octave' },
      { id: 'xylo', name: 'Xylophone', steps: 7, semis: 12, iv: 'an octave' },
      { id: 'bells', name: 'Glockenspiel (bells)', steps: 14, semis: 24, iv: 'two octaves' },
      { id: 'guitar', name: 'Guitar and electric bass', steps: -7, semis: -12, iv: 'an octave' },
      { id: 'dbass', name: 'String bass and contrabassoon', steps: -7, semis: -12, iv: 'an octave' }
    ] }
  ];
  var ALL = [];
  GROUPS.forEach(function (g) { g.list.forEach(function (i) { i.group = g.name; ALL.push(i); }); });

  function mod(n, m) { return ((n % m) + m) % m; }
  function pcOf(n) { return mod(NAT[n.l] + n.a, 12); }

  // Moves a note by letter steps and half steps. Falls back to a simple spelling if it needs more than two accidentals.
  function shift(n, steps, semis) {
    var l = mod(n.l + steps, 7), pc = mod(NAT[n.l] + n.a + semis, 12);
    var a = mod(pc - NAT[l], 12);
    if (a > 6) a -= 12;
    if (Math.abs(a) <= 2) return { l: l, a: a };
    var t = (n.a >= 0 ? SHARP_PC : FLAT_PC)[pc];
    return { l: t[0], a: t[1] };
  }
  function noteName(n) { return LET[n.l] + ACC_TXT[n.a]; }

  function fifthsOf(n, minor) { return FIFTHS[n.l] + 7 * n.a - (minor ? 3 : 0); }
  function keyInfo(n, minor) {
    var f = fifthsOf(n, minor), shown = n, theory = false;
    if (Math.abs(f) > 7) {
      var pc = pcOf(n), s = SHARP_PC[pc], fl = FLAT_PC[pc];
      var a = { l: s[0], a: s[1] }, b = { l: fl[0], a: fl[1] };
      var fa = fifthsOf(a, minor), fb = fifthsOf(b, minor);
      shown = Math.abs(fa) < Math.abs(fb) ? a : b;
      f = fifthsOf(shown, minor);
      theory = true;
    }
    return { note: shown, fifths: f, theory: theory, original: n, minor: minor };
  }
  function sigText(f) {
    if (!f) return 'no sharps or flats';
    var c = Math.abs(f);
    return c + (f > 0 ? ' sharp' : ' flat') + (c > 1 ? 's' : '');
  }

  function init() {
    var root = document.getElementById('concert-pitch-tool');
    if (!root || root.getAttribute('data-ready')) return;
    root.setAttribute('data-ready', '1');

    var instSel = root.querySelector('#cp-inst'), lettersBox = root.querySelector('#cp-letters'), accsBox = root.querySelector('#cp-accs');
    var pickLabel = root.querySelector('#cp-pick-label'), resultBox = root.querySelector('#cp-result');
    var allTitle = root.querySelector('#cp-all-title'), table = root.querySelector('#cp-table');
    var dirInputs = root.querySelectorAll('input[name="cp-dir"]'), kindInputs = root.querySelectorAll('input[name="cp-kind"]');

    function checked(list) { var v = ''; Array.prototype.forEach.call(list, function (i) { if (i.checked) v = i.value; }); return v; }

    // Build the instrument menu, the letter buttons and the flat / natural / sharp buttons.
    instSel.innerHTML = GROUPS.map(function (g) {
      return '<optgroup label="' + g.name + '">' + g.list.map(function (i) { return '<option value="' + i.id + '">' + i.name + '</option>'; }).join('') + '</optgroup>';
    }).join('');
    instSel.value = 'clarinet';
    lettersBox.innerHTML = LET.map(function (l, i) {
      return '<label><input type="radio" name="cp-letter" value="' + i + '"' + (i === 0 ? ' checked' : '') + '><span>' + l + '</span></label>';
    }).join('');
    accsBox.innerHTML = [['-1', '♭', 'flat'], ['0', '♮', 'natural'], ['1', '♯', 'sharp']].map(function (a) {
      return '<label><input type="radio" name="cp-acc" value="' + a[0] + '"' + (a[0] === '0' ? ' checked' : '') + '><span aria-hidden="true">' + a[1] + '</span><em class="cp-sr">' + a[2] + '</em></label>';
    }).join('');
    var letterInputs = lettersBox.querySelectorAll('input'), accInputs = accsBox.querySelectorAll('input');

    function inst() { return ALL.filter(function (i) { return i.id === instSel.value; })[0] || ALL[0]; }
    function fmt(n, kind) { return kind === 'note' ? noteName(n) : noteName(n) + (kind === 'minor' ? ' minor' : ' major'); }

    function ivSentence(it) {
      if (!it.steps && !it.semis) return it.name + ' is a concert pitch instrument: the written note and the sounding note are the same.';
      return it.name + ' sounds ' + it.iv + (it.semis < 0 ? ' lower' : ' higher') + ' than written.';
    }

    // Spells a tonic (and its key signature) as one display value for a given kind.
    function show(n, kind) {
      if (kind === 'note') return { text: noteName(n), sig: '', note: n };
      var k = keyInfo(n, kind === 'minor');
      return { text: noteName(k.note) + (kind === 'minor' ? ' minor' : ' major'), sig: sigText(k.fifths), note: k.note, theory: k.theory, original: n };
    }

    function update() {
      var it = inst(), dir = checked(dirInputs), kind = checked(kindInputs);
      var input = { l: +checked(letterInputs), a: +checked(accInputs) };
      var toConcert = dir === 'toConcert';
      var out = toConcert ? shift(input, it.steps, it.semis) : shift(input, -it.steps, -it.semis);
      var concert = toConcert ? out : input;

      pickLabel.textContent = (toConcert ? 'Written ' : 'Concert ') + (kind === 'note' ? 'note' : kind + ' key');
      var a = show(input, kind), b = show(out, kind);
      var capIn = toConcert ? 'Written (what the part says)' : 'Concert (what you hear)';
      var capOut = toConcert ? 'Concert (what you hear)' : 'Written (what the part says)';
      var html = '<div class="cp-pair"><div class="cp-box"><span class="cp-cap">' + capIn + '</span><strong>' + a.text + '</strong>' +
        (a.sig ? '<span class="cp-sig">' + a.sig + '</span>' : '') + '</div><div class="cp-arrow" aria-hidden="true">&rarr;</div>' +
        '<div class="cp-box cp-answer"><span class="cp-cap">' + capOut + '</span><strong>' + b.text + '</strong>' +
        (b.sig ? '<span class="cp-sig">' + b.sig + '</span>' : '') + '</div></div>';
      html += '<p class="cp-sentence">' + ivSentence(it) + '</p>';
      [a, b].forEach(function (x) {
        if (x.theory) html += '<p class="cp-note">' + fmt(x.original, kind) + ' would have more than 7 sharps or flats, so it is written as ' + x.text + ' instead.</p>';
      });
      resultBox.innerHTML = html;

      renderTable(concert, kind, it);
    }

    function renderTable(concert, kind, selected) {
      var cName = show(concert, kind).text;
      allTitle.textContent = 'What every instrument reads for concert ' + cName;
      var head = '<thead><tr><th scope="col">Instrument</th><th scope="col">Reads</th>' + (kind === 'note' ? '' : '<th scope="col">Key signature</th>') + '</tr></thead>';
      var body = '', cols = kind === 'note' ? 2 : 3;
      GROUPS.forEach(function (g) {
        body += '<tr class="cp-group"><th scope="colgroup" colspan="' + cols + '">' + g.name + '</th></tr>';
        g.list.forEach(function (i) {
          var w = show(shift(concert, -i.steps, -i.semis), kind);
          body += '<tr' + (i.id === selected.id ? ' class="cp-pick"' : '') + '><th scope="row">' + i.name + '</th><td class="cp-read">' + w.text + '</td>' + (kind === 'note' ? '' : '<td class="cp-read-sig">' + (w.sig === 'no sharps or flats' ? 'None' : w.sig) + '</td>') + '</tr>';
        });
      });
      table.innerHTML = head + '<tbody>' + body + '</tbody>';
    }

    instSel.addEventListener('change', update);
    [dirInputs, kindInputs, letterInputs, accInputs].forEach(function (list) {
      Array.prototype.forEach.call(list, function (i) { i.addEventListener('change', update); });
    });
    update();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
