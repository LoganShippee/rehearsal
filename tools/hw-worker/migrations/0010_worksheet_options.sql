-- Theory worksheet settings a teacher picks when assigning, and the builder's drafts and saved questions
-- kept on the teacher's account so they follow them to every device. Additive only (new columns with
-- defaults that keep every existing worksheet working as before, and one new table).
-- Run tools/hw-worker/backup-d1.sh before applying.

-- When students see what was right and the right answers:
--   after_try = right/wrong and answers after every turn-in
--   marks     = right/wrong after every turn-in, answers after the last try (or the due date)
--   last_try  = just the score, then everything after the last try   <- how it worked before, except that with the
--               same questions for everyone and a due date, answers now wait for the due date (so nobody can pass them on)
--   due       = just the score until the due date, then everything
--   never     = just the score
ALTER TABLE worksheet_assignments ADD COLUMN show_answers TEXT NOT NULL DEFAULT 'last_try';
-- After the due date: accept = still take it and mark it late; lock = stop taking it.
ALTER TABLE worksheet_assignments ADD COLUMN late_policy TEXT NOT NULL DEFAULT 'accept';
-- Which try counts: best, last, or avg (the average of all tries).
ALTER TABLE worksheet_assignments ADD COLUMN grade_policy TEXT NOT NULL DEFAULT 'best';

-- The worksheet builder's named drafts and saved-question folders (JSON), one row per teacher.
CREATE TABLE IF NOT EXISTS worksheet_library (
  teacher_id TEXT PRIMARY KEY REFERENCES teachers(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  rev INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
