-- Roster-pick join: a student types only the Class Code, then picks their own name from the class list.
-- Additive only. Run tools/hw-worker/backup-d1.sh before applying.

-- 'approval': a new device waits for the teacher to approve it. 'open': straight in (younger grades).
ALTER TABLE classes ADD COLUMN join_mode TEXT NOT NULL DEFAULT 'approval';

-- One row per device that asked to sign in as a roster student. device_hash is a keyed hash of a random ID the
-- browser made; no names, emails or anything else about the device is stored.
CREATE TABLE IF NOT EXISTS student_devices (
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  device_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'revoked')),
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  approved_at INTEGER,
  PRIMARY KEY (student_id, device_hash)
);

CREATE INDEX IF NOT EXISTS idx_student_devices_status ON student_devices(status, student_id);

-- Sessions that came from picking a name: they renew for their own length (7 days) instead of the usual 30,
-- and carry their device so "Remove device" signs out every session that device has, not just the last one.
-- NULL renew_ms means the normal renewal, so every existing session behaves exactly as before.
ALTER TABLE student_sessions ADD COLUMN renew_ms INTEGER;
ALTER TABLE student_sessions ADD COLUMN device_hash TEXT;
CREATE INDEX IF NOT EXISTS idx_student_sessions_device ON student_sessions(student_id, device_hash);
