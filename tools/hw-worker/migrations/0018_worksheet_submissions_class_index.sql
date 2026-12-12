-- Teacher results and the leaderboard both read worksheet_submissions by class_id; without this index those reads
-- scan the whole table. Additive only (an index changes no data). Run tools/hw-worker/backup-d1.sh before applying.
CREATE INDEX IF NOT EXISTS idx_worksheet_submissions_class ON worksheet_submissions(class_id, submitted_at DESC);
