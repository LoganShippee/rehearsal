-- Scan & Fix: the included scans a teacher without a plan has used. One row per file read, so reading the same file
-- again doesn't count twice. file_key is a one-way fingerprint made for that teacher only: no music, file name or
-- picture is stored. Scans by teachers with a plan are not recorded. Additive only (one new table).
-- Run tools/hw-worker/backup-d1.sh before applying.
CREATE TABLE IF NOT EXISTS scan_usage (
  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  file_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (teacher_id, file_key)
);
