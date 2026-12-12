'use strict';
/* The one set of music symbols (note heads, flags, rests) for anything Rehearsal draws as plain SVG, cut from the same
   Bravura outlines the staff (VexFlow) uses, so a note in a diagram looks exactly like a note on a staff.
     WS.glyph(name, x, y, space, attrs)   the symbol as an SVG <path>; (x, y) is its left edge on the line it sits on
                                          (a note head's centre line, a rest's staff line); space = staff space in pixels
     WS.GLYPH_W[name]                     its width in staff spaces
   Names: noteheadBlack noteheadHalf noteheadWhole flag8thUp flag16thUp restWhole restHalf restQuarter rest8th rest16th.
   It uses currentColor, so it follows dark mode and prints black. Other drawings (games, worksheets) should use it too. */
var WS = globalThis.WS || (globalThis.WS = {});

(() => {
  // Outlines in font units (1000 to a staff space x 3.5; y up), as VexFlow stores them: m = move, l = line, b = cubic, z = close.
  const OUT = {
    noteheadBlack: { w: 425, o: 'm 0 -60 b 140 -180 0 -135 62 -180 b 425 60 268 -180 425 -62 b 285 180 425 134 367 180 b 0 -60 127 180 0 63 z' },
    noteheadHalf: { w: 425, o: 'm 140 -180 b 425 60 377 -180 425 13 b 282 180 425 134 366 180 b 0 -60 68 180 0 14 b 140 -180 0 -137 60 -180 z m 42 -63 b 318 121 42 7 251 121 b 372 91 346 121 361 108 b 380 63 376 82 380 73 b 108 -125 380 1 177 -125 b 50 -92 78 -125 60 -109 b 42 -63 46 -84 42 -73 z' },
    noteheadWhole: { w: 608, o: 'm 0 3 b 297 -180 0 -94 82 -180 b 608 3 533 -180 608 -98 b 311 180 608 105 445 180 b 0 3 120 180 0 101 z m 156 56 b 160 91 156 68 157 79 b 274 148 176 141 229 148 b 452 -45 373 148 452 42 b 386 -141 452 -89 433 -130 b 341 -147 372 -145 356 -147 b 206 -72 289 -147 236 -112 b 156 56 177 -39 156 10 z' },
    flag8thUp: { w: 380, o: 'm 284 -688 b 318 -904 305 -737 318 -819 b 284 -1102 318 -969 308 -1037 b 279 -1123 281 -1110 279 -1117 b 302 -1165 279 -1146 294 -1159 b 343 -1138 311 -1171 336 -1162 b 380 -888 343 -1138 380 -1001 b 215 -395 380 -708 305 -539 b 58 -19 141 -281 81 -157 b 14 13 53 4 42 13 b 0 -9 6 13 0 9 l 0 -353 b 284 -688 95 -370 232 -566 z' },
    flag16thUp: { w: 402, o: 'm 7 -570 b 298 -778 96 -573 199 -576 b 344 -992 331 -847 344 -917 b 333 -1120 344 -1034 340 -1077 b 331 -1133 331 -1126 331 -1129 b 363 -1171 331 -1152 343 -1171 b 392 -1146 373 -1171 383 -1165 b 402 -988 397 -1139 402 -1057 l 402 -956 b 360 -783 402 -896 386 -837 b 359 -770 360 -779 359 -776 b 360 -760 359 -768 359 -765 b 396 -577 364 -752 396 -665 b 392 -526 396 -559 395 -543 b 236 -275 377 -428 340 -387 b 53 -16 158 -192 78 -168 b 24 3 50 0 33 3 b 0 1 16 3 0 1 l 0 -570 z m 78 -312 l 89 -312 b 302 -464 177 -312 255 -393 b 341 -592 328 -501 341 -546 b 340 -621 341 -602 341 -611 b 330 -658 337 -632 337 -647 b 311 -667 328 -662 318 -667 b 301 -661 307 -667 304 -665 b 223 -562 278 -625 253 -596 b 59 -331 156 -484 89 -449 b 58 -327 58 -330 58 -328 b 78 -312 58 -321 66 -312 z' },
    restWhole: { w: 406, o: 'm 37 -194 l 369 -194 b 406 -157 389 -194 406 -177 l 406 -24 b 369 13 406 -3 389 13 l 37 13 b 0 -24 16 13 0 -3 l 0 -157 b 37 -194 0 -177 16 -194 z' },
    restHalf: { w: 406, o: 'm 37 -3 l 369 -3 b 406 35 389 -3 406 14 l 406 167 b 369 204 406 189 389 204 l 37 204 b 0 167 16 204 0 189 l 0 35 b 37 -3 0 14 16 -3 z' },
    restQuarter: { w: 389, o: 'm 168 -527 b 206 -540 180 -536 194 -540 b 228 -531 216 -540 226 -537 b 230 -521 229 -527 230 -524 b 207 -487 230 -508 219 -497 b 170 -435 189 -487 173 -448 b 164 -397 166 -423 164 -410 b 255 -292 164 -338 194 -292 b 367 -317 297 -292 344 -308 b 372 -318 369 -317 370 -318 b 382 -320 376 -320 379 -320 b 389 -314 386 -320 389 -318 b 336 -232 389 -297 351 -249 b 236 -32 281 -166 236 -112 b 238 -13 236 -26 238 -19 b 333 199 243 71 295 140 b 338 220 337 206 338 213 b 333 248 338 235 333 248 b 95 526 333 248 120 501 b 69 537 88 533 78 537 b 40 507 55 537 40 527 b 46 484 40 500 42 492 b 134 291 52 468 134 395 b 48 108 134 238 112 176 b 27 66 33 94 27 78 b 42 32 27 46 42 32 l 112 -55 b 174 -141 135 -84 156 -111 b 183 -161 177 -147 183 -158 b 181 -167 183 -163 183 -166 b 166 -174 179 -173 173 -174 b 143 -170 160 -174 148 -171 b 120 -166 135 -170 127 -166 b 1 -304 58 -166 1 -228 b 168 -527 1 -376 63 -446 z' },
    rest8th: { w: 356, o: 'm 39 81 b 117 56 62 65 89 56 b 173 66 137 56 157 60 b 225 88 193 72 206 78 b 232 89 228 89 230 89 b 239 76 238 89 239 84 b 238 60 239 72 239 66 b 104 -343 233 39 130 -248 b 145 -361 104 -360 137 -361 b 196 -347 161 -361 181 -359 b 341 161 200 -344 341 161 b 356 217 347 187 354 210 b 338 240 356 232 341 239 b 323 235 336 240 331 240 b 193 140 312 226 240 140 l 193 154 b 96 251 193 207 150 251 b 0 154 43 251 0 207 b 39 81 0 124 17 98 z' },
    rest16th: { w: 461, o: 'm 115 -301 b 223 -271 153 -301 190 -288 b 229 -278 226 -271 229 -274 b 228 -282 229 -279 228 -281 l 91 -690 b 89 -694 91 -691 89 -693 b 134 -720 89 -706 102 -720 b 189 -687 176 -720 183 -703 l 356 -138 b 420 81 393 -16 420 81 b 459 226 420 81 456 207 b 461 232 459 229 461 230 b 446 248 461 240 449 246 b 431 242 439 248 435 245 b 300 145 420 233 348 147 l 300 160 b 202 258 300 215 256 258 b 104 160 148 258 104 215 b 219 62 104 101 164 62 b 331 94 258 62 298 75 b 341 96 336 95 338 96 b 348 86 346 96 348 94 b 265 -173 348 63 275 -151 b 194 -217 253 -200 215 -217 b 196 -203 196 -212 196 -207 b 98 -105 196 -148 151 -105 b 0 -203 43 -105 0 -148 b 115 -301 0 -262 60 -301 z' },
  };
  const UNIT = 0.02808;   // pixels per font unit for a 10px staff space (VexFlow's 39pt notation size)
  const num = v => Math.round(v * 100) / 100;

  // Turns an outline into SVG path data: scaled, flipped (font y is up) and moved to (x, y).
  function pathData(o, x, y, k) {
    const t = o.split(' '), P = (a, b) => `${num(x + a * k)} ${num(y - b * k)}`;
    let d = '';
    for (let i = 0; i < t.length;) {
      const c = t[i];
      if (c === 'm' || c === 'l') { d += (c === 'm' ? 'M' : 'L') + P(+t[i + 1], +t[i + 2]); i += 3; }
      else if (c === 'b') { d += 'C' + P(+t[i + 3], +t[i + 4]) + ' ' + P(+t[i + 5], +t[i + 6]) + ' ' + P(+t[i + 1], +t[i + 2]); i += 7; }
      else if (c === 'z') { d += 'Z'; i++; }
      else i++;
    }
    return d;
  }

  WS.GLYPH_W = Object.fromEntries(Object.entries(OUT).map(([n, g]) => [n, g.w * UNIT / 10]));
  WS.glyph = (name, x, y, space = 10, attrs = '') => {
    const g = Object.prototype.hasOwnProperty.call(OUT, name) ? OUT[name] : null;
    return g ? `<path d="${pathData(g.o, x, y, UNIT * space / 10)}" fill="currentColor" fill-rule="evenodd"${attrs ? ' ' + attrs : ''}/>` : '';
  };
})();
