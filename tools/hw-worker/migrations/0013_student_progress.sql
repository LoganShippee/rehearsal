-- Student game/practice progress that follows the student to any device (Rhythm Rush stars, free sight-reading settings).
-- Additive only. One JSON row per student per kind; the server merges, never blindly overwrites.
CREATE TABLE IF NOT EXISTS student_progress (
  student_id TEXT NOT NULL,
  kind       TEXT NOT NULL,
  data       TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (student_id, kind),
  FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
);
