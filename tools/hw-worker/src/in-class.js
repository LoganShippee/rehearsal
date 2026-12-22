// In-class grades: a gradebook column for something heard or done in class (a playing test), with nothing to turn in.
// Kept as an 'audio' assignment with config.inClass = { points } that is never published, so every student-side
// query (which asks for published work) already leaves it out, on older servers and older apps too.
// The scores are ordinary typed-in marks (marks.js), saved as percents. points stays at 100 or less so a whole
// number of points always comes back out of its rounded percent.

const MAX_POINTS = 100;

// Tidies config.inClass on a config being saved (changes cfg). Returns an error message, or '' when fine.
export function cleanInClass(cfg, type) {
  if (!cfg.inClass) { delete cfg.inClass; return ''; }
  if (type !== 'audio') return 'An in-class grade can’t be a sight reading or score assignment.';
  const points = Number(cfg.inClass.points);
  if (!Number.isInteger(points) || points < 1 || points > MAX_POINTS) return `Points must be a whole number from 1 to ${MAX_POINTS}.`;
  cfg.inClass = { points };
  return '';
}

// An in-class grade stays one, and homework never turns into one, whatever an edit sends.
export function keepInClass(newConfig, savedConfig) {
  if (newConfig && (typeof newConfig !== 'object' || Array.isArray(newConfig))) return newConfig;   // refused later
  const { inClass, ...rest } = newConfig || {};
  return savedConfig?.inClass ? { ...rest, inClass: inClass || savedConfig.inClass } : rest;
}
