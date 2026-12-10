-- Student usage & activity tracking across practice tools, games, worksheets, and homework.
-- Additive only. Run tools/hw-worker/backup-d1.sh before applying.

CREATE TABLE IF NOT EXISTS student_activity (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id TEXT REFERENCES students(id) ON DELETE CASCADE,
  is_guest INTEGER NOT NULL DEFAULT 0,
  tool TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  started_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  opens INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_student_activity_class_time ON student_activity(class_id, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_student_activity_student ON student_activity(student_id, last_seen_at DESC);
