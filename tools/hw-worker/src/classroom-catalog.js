// The classroom shop: a fixed list of cosmetic items (no real-world value, nothing is ever sold for money).
// Mirrored for the browser in web/hw-classroom-catalog.js (tests/hw-leaderboard-test.mjs checks they match).
// `base` is points per active student, so a 12-student class is not stuck behind a 35-student class.
// `art` is plain emoji; `zone` says where it looks right by default ('wall' or 'floor'); `size` is a scale in the scene.

export const CATALOG = [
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

export const CATALOG_BY_ID = new Map(CATALOG.map(c => [c.itemId, c]));

// A class always counts at least this many students so a tiny class cannot buy everything in a day.
export const MIN_PRICE_STUDENTS = 5;

export function itemPrice(base, activeStudents) {
  const n = Math.max(MIN_PRICE_STUDENTS, Math.round(Number(activeStudents) || 0));
  return Math.round(Number(base) * n);
}

// What the browser gets: the catalog with prices worked out for this class.
export function publicCatalog(activeStudents) {
  return CATALOG.map(c => ({
    itemId: c.itemId,
    name: c.name,
    price: itemPrice(c.base, activeStudents),
    art: c.art,
    zone: c.zone,
    size: c.size,
  }));
}
