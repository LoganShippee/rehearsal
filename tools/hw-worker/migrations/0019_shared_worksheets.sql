-- Worksheets a teacher shares with colleagues by a short code. The row is a snapshot of the worksheet (its parts,
-- lessons and suggested settings); it holds no teacher name, class or student data. Additive only (one new table).
-- Run tools/hw-worker/backup-d1.sh before applying.
CREATE TABLE IF NOT EXISTS shared_worksheets (
  code TEXT PRIMARY KEY,                                          -- 8 letters and digits, shown as ABCD-EFGH
  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  payload_json TEXT NOT NULL,                                     -- { title, instructions, sheet, settings }
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,                                    -- shares stop working after 90 days
  copies INTEGER NOT NULL DEFAULT 0                               -- how many times it was added by code (a count only, never who)
);
CREATE INDEX IF NOT EXISTS idx_shared_worksheets_teacher ON shared_worksheets(teacher_id, created_at);
