'use strict';
/* The classroom shop catalog in the browser: same items as tools/hw-worker/src/classroom-catalog.js
   (tests/hw-leaderboard-test.mjs checks they match). Used by Local Preview; a live server sends its own prices. */
(function () {
  const CATALOG = [
    { itemId: 'poster-notes',   name: 'Music note poster',   base: 12,  art: '🎼', zone: 'wall',  size: 1.1 },
    { itemId: 'poster-star',    name: 'Gold star banner',    base: 15,  art: '⭐', zone: 'wall',  size: 1.0 },
    { itemId: 'clock',          name: 'Wall clock',          base: 18,  art: '🕰️', zone: 'wall',  size: 1.0 },
    { itemId: 'string-lights',  name: 'String lights',       base: 30,  art: '✨', zone: 'wall',  size: 1.4 },
    { itemId: 'plant',          name: 'Plant',               base: 20,  art: '🪴', zone: 'floor', size: 1.2 },
    { itemId: 'bookshelf',      name: 'Bookshelf',           base: 35,  art: '📚', zone: 'floor', size: 1.3 },
    { itemId: 'rug',            name: 'Round rug',           base: 40,  art: '🟣', zone: 'floor', size: 1.6 },
    { itemId: 'metronome',      name: 'Metronome',           base: 45,  art: '🎚️', zone: 'floor', size: 1.1 },
    { itemId: 'drum',           name: 'Hand drum',           base: 55,  art: '🥁', zone: 'floor', size: 1.2 },
    { itemId: 'guitar',         name: 'Guitar',              base: 70,  art: '🎸', zone: 'floor', size: 1.3 },
    { itemId: 'trumpet',        name: 'Trumpet',             base: 70,  art: '🎺', zone: 'floor', size: 1.1 },
    { itemId: 'piano',          name: 'Piano',               base: 120, art: '🎹', zone: 'floor', size: 1.8 },
    { itemId: 'trophy',         name: 'Class trophy',        base: 90,  art: '🏆', zone: 'floor', size: 1.2 },
    { itemId: 'disco-ball',     name: 'Disco ball',          base: 100, art: '🪩', zone: 'wall',  size: 1.3 },
  ];
  const MIN_PRICE_STUDENTS = 5;
  function itemPrice(base, students) {
    return Math.round(Number(base) * Math.max(MIN_PRICE_STUDENTS, Math.round(Number(students) || 0)));
  }
  window.HW_CLASSROOM_CATALOG = CATALOG;
  window.HW_CLASSROOM_PRICE = itemPrice;
})();
