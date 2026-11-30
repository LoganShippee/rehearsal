-- When students may open the games (Rhythm Rush, Solfege Rocket) on the student page.
-- JSON set by the teacher on the class page; NULL means any time (the old behavior). Additive only.
-- Run tools/hw-worker/backup-d1.sh before applying.
ALTER TABLE classes ADD COLUMN game_hours TEXT;
