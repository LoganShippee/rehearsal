// When students may open the games (Rhythm Rush, Solfege Rocket) on the student page.
// Stored per class in classes.game_hours as JSON; NULL means any time.
//   { mode: 'off' }                                             games are closed
//   { mode: 'times', days: [1,2,3,4,5], from: '15:00', to: '20:00', tz: 'America/Chicago' }
// days are 0 = Sunday … 6 = Saturday. A `to` earlier than `from` runs past midnight; equal times mean all day.
// tz is the teacher's time zone, so a student's Chromebook in another zone still follows the teacher's clock.
// The games are static pages, so this is checked on the student page, not by the server.

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

// Returns { ok, value } where value is the JSON string to store (or null for "any time"), or { ok: false, error }.
export function cleanGameHours(raw) {
  if (raw === null || raw === undefined || raw === '' || raw?.mode === 'always') return { ok: true, value: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Game hours are not valid.' };
  if (raw.mode === 'off') return { ok: true, value: JSON.stringify({ mode: 'off' }) };
  if (raw.mode !== 'times') return { ok: false, error: 'Game hours are not valid.' };

  const days = Array.isArray(raw.days)
    ? [...new Set(raw.days.map(Number))].filter(d => Number.isInteger(d) && d >= 0 && d <= 6).sort((a, b) => a - b)
    : [];
  if (!days.length) return { ok: false, error: 'Pick at least one day for games.' };
  const from = String(raw.from || ''), to = String(raw.to || '');
  if (!TIME_RE.test(from) || !TIME_RE.test(to)) return { ok: false, error: 'Enter a start and end time for games.' };
  const tz = String(raw.tz || '').slice(0, 64);
  const value = { mode: 'times', days, from, to };
  if (tz && /^[A-Za-z0-9_+\-/]+$/.test(tz)) value.tz = tz;
  return { ok: true, value: JSON.stringify(value) };
}

// What the student page and teacher page receive: the stored object, or null (any time).
// A row read before migration 0009 has no game_hours column; that also means any time.
export function publicGameHours(stored) {
  if (!stored) return null;
  try {
    const v = JSON.parse(stored);
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}
