-- Interactive theory worksheets a teacher assigns to a class, and the answers students turn in.
-- Additive only (new tables, nothing existing is changed). Run tools/hw-worker/backup-d1.sh before applying.
-- Questions are never stored per student: sheet_json holds the worksheet, and each student's questions are
-- rebuilt from a seed (assignment id + student id), so the server can always re-grade without trusting the browser.
CREATE TABLE IF NOT EXISTS worksheet_assignments (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  instructions TEXT NOT NULL DEFAULT '',
  sheet_json TEXT NOT NULL,
  per_student INTEGER NOT NULL DEFAULT 1,
  due_at INTEGER,
  max_attempts INTEGER,
  published INTEGER NOT NULL DEFAULT 1,
  archived_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_worksheet_assignments_class ON worksheet_assignments(class_id, archived_at, published);
CREATE INDEX IF NOT EXISTS idx_worksheet_assignments_teacher ON worksheet_assignments(teacher_id);

CREATE TABLE IF NOT EXISTS worksheet_submissions (
  id TEXT PRIMARY KEY,
  assignment_id TEXT NOT NULL REFERENCES worksheet_assignments(id) ON DELETE CASCADE,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  attempt_num INTEGER NOT NULL,
  answers_json TEXT NOT NULL DEFAULT '{}',
  earned INTEGER NOT NULL DEFAULT 0,
  possible INTEGER NOT NULL DEFAULT 0,
  score_pct INTEGER NOT NULL CHECK (score_pct >= 0 AND score_pct <= 100),
  submitted_at INTEGER NOT NULL,
  UNIQUE(assignment_id, student_id, attempt_num)
);

CREATE INDEX IF NOT EXISTS idx_worksheet_submissions_assignment ON worksheet_submissions(assignment_id, student_id);
CREATE INDEX IF NOT EXISTS idx_worksheet_submissions_student ON worksheet_submissions(student_id, submitted_at DESC);
