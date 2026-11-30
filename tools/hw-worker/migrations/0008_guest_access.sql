-- Guest practice access: students join with only the Class Code to use games, sight reading and practice
-- tracks (no homework). Additive only. Run tools/hw-worker/backup-d1.sh before applying.

-- How many different devices may practice as guests in a week. 0 turns guest access off for the class.
ALTER TABLE classes ADD COLUMN guest_seat_cap INTEGER NOT NULL DEFAULT 40;

-- One row per guest device per class. device_hash is a keyed hash of a random ID the browser made;
-- no names, emails or anything else about the student is stored.
CREATE TABLE IF NOT EXISTS guest_devices (
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  device_hash TEXT NOT NULL,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  PRIMARY KEY (class_id, device_hash)
);

CREATE INDEX IF NOT EXISTS idx_guest_devices_seen ON guest_devices(class_id, last_seen_at);
