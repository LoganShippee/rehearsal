-- Weekly leaderboards, class points bank and the decorated classroom.
-- Additive only. Run tools/hw-worker/backup-d1.sh before applying.

-- Weeks run Monday to Sunday in this time zone. Both switches start OFF/full-list so nothing shows until a teacher turns it on.
ALTER TABLE classes ADD COLUMN timezone TEXT NOT NULL DEFAULT 'America/Chicago';
ALTER TABLE classes ADD COLUMN leaderboard_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE classes ADD COLUMN leaderboard_full INTEGER NOT NULL DEFAULT 1;

-- A teacher can keep one student off every board.
ALTER TABLE students ADD COLUMN leaderboard_hidden INTEGER NOT NULL DEFAULT 0;

-- The class points bank. Append-only: earn rows are added once per student, day and category (the id is built
-- from those, so a retry cannot award twice); spend rows come from the shop. Balance = SUM(points).
-- student_id is plain text on purpose: removing a student must not take points out of the class bank.
CREATE TABLE IF NOT EXISTS class_points_ledger (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('earn', 'spend')),
  student_id TEXT,
  day TEXT,
  category TEXT NOT NULL,
  points INTEGER NOT NULL,
  ref TEXT,
  created_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_earn
  ON class_points_ledger(class_id, student_id, day, category) WHERE kind = 'earn';
CREATE INDEX IF NOT EXISTS idx_ledger_class ON class_points_ledger(class_id, kind, day);

-- Things the teacher bought for the room. placed = 0 means "in storage" (x and y are ignored).
CREATE TABLE IF NOT EXISTS classroom_items (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  x REAL NOT NULL DEFAULT 0.5,
  y REAL NOT NULL DEFAULT 0.5,
  placed INTEGER NOT NULL DEFAULT 0,
  price_paid INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_classroom_items_class ON classroom_items(class_id, placed);
