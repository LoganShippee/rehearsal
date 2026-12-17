-- Gradebook marks a teacher puts on one student's homework: Excused (left out of the average and the missing count),
-- Absent (left open as make-up; left out of the average until something is turned in) or a score the teacher typed in
-- (work heard in class, no recording). item_id is a recording assignment or a worksheet (item_kind says which).
-- The note is private to the teacher; students never see it. Additive only (one new table).
-- Run tools/hw-worker/backup-d1.sh before applying.
CREATE TABLE IF NOT EXISTS grade_marks (
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  item_kind TEXT NOT NULL CHECK (item_kind IN ('rec', 'ws')),
  mark TEXT NOT NULL CHECK (mark IN ('excused', 'absent', 'score')),
  score_pct INTEGER CHECK (score_pct IS NULL OR (score_pct >= 0 AND score_pct <= 100)),
  note TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (student_id, item_id),
  CHECK ((mark = 'score') = (score_pct IS NOT NULL))   -- only a typed-in score carries a number
);
CREATE INDEX IF NOT EXISTS idx_grade_marks_class ON grade_marks(class_id);
CREATE INDEX IF NOT EXISTS idx_grade_marks_item ON grade_marks(item_id);
