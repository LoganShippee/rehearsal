/* Blank staff paper generator. Plain JS, no libraries; draws the page as one SVG that prints at true paper size.
   Clef outlines are the same Bravura shapes the Rehearsal app uses (units: 1/100 inch on the page). */
(function () {
  'use strict';

  var CLEFS = {
    gClef: { o: 'm 524 -363 b 624 -354 557 -363 595 -360 b 645 -367 639 -351 642 -350 b 684 -657 662 -464 684 -589 b 455 -896 684 -870 540 -896 b 340 -854 377 -896 340 -873 b 386 -829 340 -844 353 -840 b 482 -694 431 -816 482 -778 b 344 -547 482 -615 432 -547 b 190 -713 248 -547 190 -624 b 464 -948 190 -806 246 -948 b 747 -660 560 -948 747 -904 b 706 -351 747 -577 721 -441 b 724 -327 703 -334 704 -336 b 966 16 870 -269 966 -147 b 619 363 966 200 831 363 b 577 389 582 363 582 363 l 541 598 b 550 625 539 615 541 616 b 824 1174 706 770 824 953 b 730 1509 824 1299 789 1423 b 655 1581 708 1541 671 1581 b 562 1512 635 1581 590 1544 b 420 1064 455 1394 420 1214 b 441 828 420 981 431 887 b 428 793 444 811 445 808 b 0 125 220 622 0 416 b 524 -363 0 -125 171 -363 z m 115 29 b 249 363 115 114 130 228 b 469 567 336 459 402 513 b 490 562 484 579 487 577 l 520 377 b 498 343 524 350 524 351 b 289 63 372 300 289 186 b 455 -192 289 -66 357 -158 b 494 -200 467 -196 484 -200 b 511 -184 505 -200 511 -193 b 490 -166 511 -174 500 -170 b 386 -12 429 -140 386 -78 b 530 157 386 71 442 132 b 559 145 553 163 556 161 l 631 -284 b 611 -304 634 -300 632 -300 b 530 -311 588 -308 559 -311 b 115 29 278 -311 115 -171 z m 677 1358 b 763 1240 724 1358 763 1319 b 513 851 763 1080 626 950 b 494 863 503 842 497 844 b 485 995 488 900 485 949 b 677 1358 485 1220 589 1358 z m 635 168 b 848 -66 752 158 848 60 b 713 -271 848 -157 793 -230 b 690 -262 696 -279 693 -279 l 619 148 b 635 168 616 166 618 170 z' },
    fClef: { o: 'm 12 -914 b 36 -907 19 -914 27 -912 b 765 -40 390 -734 765 -478 b 363 377 765 210 612 377 b 0 56 112 377 0 194 b 177 -158 0 -59 60 -158 b 330 -6 268 -158 330 -95 b 192 144 330 86 262 144 b 120 134 153 144 138 134 b 96 160 101 134 96 145 b 330 323 96 217 183 323 b 549 -53 482 323 549 173 b 14 -871 549 -455 350 -680 b -7 -897 1 -878 -7 -886 b 12 -914 -7 -906 -1 -914 z m 906 101 b 985 180 950 101 985 135 b 906 259 985 225 950 259 b 827 180 861 259 827 225 b 906 101 827 135 861 101 z m 907 -258 b 985 -180 952 -258 985 -225 b 907 -102 985 -135 952 -102 b 829 -180 863 -102 829 -135 b 907 -258 829 -225 863 -258 z' },
    cClef: { o: 'm 269 -694 b 300 -724 269 -714 279 -724 l 301 -724 b 331 -694 321 -724 331 -714 l 331 -63 b 344 -55 331 -52 338 -53 b 472 -265 382 -65 442 -102 b 500 -301 477 -288 485 -301 b 530 -262 516 -301 523 -287 b 684 -128 549 -199 582 -128 b 804 -409 778 -128 804 -220 b 651 -683 804 -598 770 -683 b 528 -644 631 -683 528 -674 b 567 -622 528 -636 552 -628 b 625 -528 596 -612 625 -583 b 527 -429 625 -465 583 -429 b 416 -547 465 -429 416 -471 b 667 -729 416 -638 495 -729 b 1007 -413 903 -729 1007 -563 b 706 -76 1007 -215 897 -76 b 618 -89 664 -76 636 -84 b 576 -88 603 -94 589 -96 b 524 0 556 -75 524 -29 b 576 88 524 29 556 75 b 618 89 589 96 603 94 b 706 76 636 84 664 76 b 1007 413 897 76 1007 215 b 667 729 1007 563 903 729 b 416 547 495 729 416 638 b 527 429 416 471 465 429 b 625 528 583 429 625 465 b 567 622 625 583 596 612 b 528 644 552 628 528 636 b 651 683 528 674 631 683 b 804 409 770 683 804 598 b 684 128 804 220 778 128 b 530 262 582 128 549 199 b 500 301 523 287 516 301 b 472 265 485 301 477 288 b 344 55 442 102 382 65 b 331 63 338 53 331 52 l 331 694 b 301 724 331 714 321 724 l 300 724 b 269 694 279 724 269 714 z m 30 -724 l 154 -724 b 184 -694 174 -724 184 -714 l 184 694 b 154 724 184 714 174 724 l 30 724 b 0 694 10 724 0 714 l 0 -694 b 30 -724 0 -714 10 -724 z' }
  };
  // Which staff line (0 = top) each clef's outline sits on, and which outline it uses.
  var CLEF_AT = {
    treble: { glyph: 'gClef', line: 3 },
    bass: { glyph: 'fClef', line: 1 },
    alto: { glyph: 'cClef', line: 2 },
    tenor: { glyph: 'cClef', line: 1 }
  };
  var PAPER = { letter: { w: 850, h: 1100, inW: '8.5in', inH: '11in' }, a4: { w: 827, h: 1169, inW: '210mm', inH: '297mm' } };
  var CLEF_NAMES = { treble: 'treble clef', bass: 'bass clef', grand: 'grand staff', alto: 'alto clef', tenor: 'tenor clef', none: 'no clef' };
  var INK = '#111';

  function init() {
    var root = document.getElementById('staff-paper-tool');
    if (!root || root.getAttribute('data-ready')) return;
    root.setAttribute('data-ready', '1');

    var el = {
      clef: root.querySelector('#sp-clef'), size: root.querySelector('#sp-size'), count: root.querySelector('#sp-count'),
      bars: root.querySelector('#sp-bars'), paper: root.querySelector('#sp-paper'), title: root.querySelector('#sp-title'),
      name: root.querySelector('#sp-name'), sheet: root.querySelector('#sp-sheet'), summary: root.querySelector('#sp-summary'),
      print: root.querySelector('#sp-print'), orient: root.querySelectorAll('input[name="sp-orient"]')
    };
    var fill = true;           // true while the staves count is "as many as fit"
    var wanted = 0;
    var printStyle = null;

    function esc(s) {
      return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
    }
    function r(n) { return Math.round(n * 100) / 100; }

    // Outline text ("m x y  l x y  b ...") to SVG path data, scaled by k and moved so (x, y) is the origin.
    function outline(o, x, y, k) {
      var t = o.split(' '), d = '', i = 0;
      function P(a, b) { return r(x + a * k) + ' ' + r(y - b * k); }
      while (i < t.length) {
        var c = t[i];
        if (c === 'm' || c === 'l') { d += (c === 'm' ? 'M' : 'L') + P(+t[i + 1], +t[i + 2]); i += 3; }
        else if (c === 'b') { d += 'C' + P(+t[i + 3], +t[i + 4]) + ' ' + P(+t[i + 5], +t[i + 6]) + ' ' + P(+t[i + 1], +t[i + 2]); i += 7; }
        else if (c === 'z') { d += 'Z'; i++; }
        else i++;
      }
      return d;
    }

    function clefPath(kind, x, top, g) {
      var c = CLEF_AT[kind];
      var y = top + c.line * g;
      return '<path d="' + outline(CLEFS[c.glyph].o, x, y, 0.002808 * g) + '" fill="' + INK + '" fill-rule="evenodd"/>';
    }

    // A piano brace drawn as a filled shape that is thin at the ends and thick in the body.
    function brace(x, y0, y1, w) {
      var H = y1 - y0, ym = (y0 + y1) / 2, xb = x - w * 0.55, N = 24;
      function bez(p, s) {
        var u = 1 - s;
        return [u * u * u * p[0][0] + 3 * u * u * s * p[1][0] + 3 * u * s * s * p[2][0] + s * s * s * p[3][0],
                u * u * u * p[0][1] + 3 * u * u * s * p[1][1] + 3 * u * s * s * p[2][1] + s * s * s * p[3][1]];
      }
      var segs = [
        [[x, y0], [xb, y0 + H * 0.03], [xb, y0 + H * 0.1], [xb, y0 + H * 0.22]],
        [[xb, y0 + H * 0.22], [xb, y0 + H * 0.36], [x - w, y0 + H * 0.4], [x - w, ym]]
      ];
      var pts = [], i, s;
      for (i = 0; i < segs.length; i++) for (s = i ? 1 : 0; s <= N; s++) pts.push(bez(segs[i], s / N));
      var left = [], right = [], n = pts.length;
      for (i = 0; i < n; i++) {
        var a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
        var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.sqrt(dx * dx + dy * dy) || 1;
        var t = i / (n - 1), hw = w * (0.03 + 0.17 * Math.sin(Math.PI * Math.min(1, t * 1.1)));
        if (i === n - 1) hw = w * 0.02;
        left.push([pts[i][0] - dy / len * hw, pts[i][1] + dx / len * hw]);
        right.push([pts[i][0] + dy / len * hw, pts[i][1] - dx / len * hw]);
      }
      var upper = left.concat(right.reverse());
      function path(list, flip) {
        return 'M' + list.map(function (p) { return r(p[0]) + ' ' + r(flip ? y0 + y1 - p[1] : p[1]); }).join('L') + 'Z';
      }
      return '<path d="' + path(upper, false) + path(upper, true) + '" fill="' + INK + '"/>';
    }

    function read() {
      var orient = 'portrait';
      Array.prototype.forEach.call(el.orient, function (o) { if (o.checked) orient = o.value; });
      var p = PAPER[el.paper.value] || PAPER.letter;
      var land = orient === 'landscape';
      return {
        clef: el.clef.value, g: +el.size.value || 8, bars: +el.bars.value || 0,
        W: land ? p.h : p.w, H: land ? p.w : p.h, land: land,
        sizeIn: land ? [p.inH, p.inW] : [p.inW, p.inH],
        title: el.title.value.replace(/\s+/g, ' ').trim(), nameLine: el.name.checked
      };
    }

    function layout(o) {
      var g = o.g, h = 4 * g, grand = o.clef === 'grand';
      var sysH = grand ? 2 * h + 7 * g : h;
      var sep = grand ? 7 * g : 5 * g;
      var headerH = (o.title ? 34 : 0) + (o.nameLine ? 32 : 0);
      var top = 58 + headerH + (headerH ? 14 : 0), bottom = 52;
      var avail = o.H - top - bottom;
      var max = Math.max(1, Math.floor((avail + sep) / (sysH + sep)));
      return { g: g, h: h, grand: grand, sysH: sysH, sep: sep, top: top, avail: avail, max: max, left: grand ? 70 : 58, right: o.W - 52 };
    }

    function fillCountOptions(max, n) {
      var html = '';
      for (var i = 1; i <= max; i++) html += '<option value="' + i + '"' + (i === n ? ' selected' : '') + '>' + i + (i === max ? ' (full page)' : '') + '</option>';
      if (el.count.getAttribute('data-max') !== String(max) || el.count.value !== String(n)) {
        el.count.innerHTML = html;
        el.count.setAttribute('data-max', max);
      }
      el.count.value = String(n);
    }

    function line(x1, y1, x2, y2, w) {
      return '<line x1="' + r(x1) + '" y1="' + r(y1) + '" x2="' + r(x2) + '" y2="' + r(y2) + '" stroke="' + INK + '" stroke-width="' + w + '" vector-effect="non-scaling-stroke"/>';
    }

    function staff(o, L, ty, x0, pending) {
      var g = L.g, s = '', i;
      for (i = 0; i < 5; i++) s += line(L.left, ty + i * g, L.right, ty + i * g, 1);
      return s;
    }

    function draw(o, L, n) {
      var s = '', g = L.g, h = L.h, i, j;
      var gap = n > 1 ? Math.min((L.avail - n * L.sysH) / (n - 1), L.sep * 2) : 0;
      var clefKind = o.clef;
      var contentStart = clefKind === 'none' ? L.left + g * 1.2 : L.left + g * 5.4;

      // Title and Name / Date row
      var y = 58;
      if (o.title) { s += '<text x="' + r(o.W / 2) + '" y="' + (y + 12) + '" text-anchor="middle" font-size="22" font-weight="700" fill="' + INK + '">' + esc(o.title) + '</text>'; y += 34; }
      if (o.nameLine) {
        var mid = L.left + (L.right - L.left) * 0.62;
        s += '<text x="' + L.left + '" y="' + (y + 10) + '" font-size="13" fill="' + INK + '">Name</text>' + line(L.left + 40, y + 11, mid - 14, y + 11, 0.8);
        s += '<text x="' + r(mid) + '" y="' + (y + 10) + '" font-size="13" fill="' + INK + '">Date</text>' + line(mid + 34, y + 11, L.right, y + 11, 0.8);
      }

      for (i = 0; i < n; i++) {
        var ty = L.top + i * (L.sysH + gap);
        var staves = L.grand ? [{ y: ty, kind: 'treble' }, { y: ty + h + 7 * g, kind: 'bass' }] : [{ y: ty, kind: clefKind }];
        for (j = 0; j < staves.length; j++) {
          var st = staves[j];
          s += staff(o, L, st.y);
          if (CLEF_AT[st.kind]) s += clefPath(st.kind, L.left + g * 0.9, st.y, g);
        }
        var bottomY = staves[staves.length - 1].y + h;
        s += line(L.left, ty, L.left, bottomY, 1.4);                 // joins the staves at the left
        if (L.grand) s += brace(L.left - 3, ty, bottomY, g * 2.3);
        if (o.bars) {
          for (j = 1; j < o.bars; j++) {
            var bx = contentStart + (L.right - contentStart) * j / o.bars;
            s += line(bx, ty, bx, bottomY, 1);
          }
          s += line(L.right, ty, L.right, bottomY, 1.4);
        }
      }
      return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + o.W + ' ' + o.H + '" width="' + o.W + '" height="' + o.H + '" font-family="-apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, sans-serif" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">' +
        '<rect width="' + o.W + '" height="' + o.H + '" fill="#fff"/>' + s + '</svg>';
    }

    function setPrintStyle(o) {
      // Page size for the print dialog (set from here because it depends on the chosen paper and direction).
      if (!printStyle) { printStyle = document.createElement('style'); printStyle.id = 'sp-print-size'; document.head.appendChild(printStyle); }
      printStyle.textContent = '@page{size:' + o.sizeIn[0] + ' ' + o.sizeIn[1] + ';margin:0}';
      root.style.setProperty('--sp-w', o.sizeIn[0]);
      root.style.setProperty('--sp-h', o.sizeIn[1]);
    }

    function update() {
      var o = read(), L = layout(o);
      var n = fill ? L.max : Math.max(1, Math.min(wanted || L.max, L.max));
      if (n === L.max) fill = fill || wanted === L.max;
      fillCountOptions(L.max, n);
      el.sheet.innerHTML = draw(o, L, n);
      el.sheet.setAttribute('data-orient', o.land ? 'landscape' : 'portrait');
      el.sheet.style.aspectRatio = o.W + ' / ' + o.H;
      el.sheet.setAttribute('aria-label', 'Preview: ' + n + (n === 1 ? ' system' : ' systems') + ' of ' + CLEF_NAMES[o.clef] + ', ' + (o.land ? 'landscape' : 'portrait'));
      el.summary.textContent = n + (L.grand ? (n === 1 ? ' grand staff' : ' grand staves') : (n === 1 ? ' staff' : ' staves')) + ' on a ' + (o.land ? 'landscape ' : 'portrait ') + (el.paper.value === 'a4' ? 'A4' : 'Letter') + ' page';
      setPrintStyle(o);
    }

    el.count.addEventListener('change', function () {
      wanted = +el.count.value;
      fill = wanted === +el.count.getAttribute('data-max');
      update();
    });
    [el.clef, el.size, el.bars, el.paper].forEach(function (c) { c.addEventListener('change', update); });
    Array.prototype.forEach.call(el.orient, function (o) { o.addEventListener('change', update); });
    el.title.addEventListener('input', update);
    el.name.addEventListener('change', update);
    el.print.addEventListener('click', function () { update(); window.print(); });

    update();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
