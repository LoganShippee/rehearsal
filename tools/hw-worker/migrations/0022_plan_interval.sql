-- The monthly plan includes 10 scans a month and the yearly plan has no limit, so the server keeps how often a teacher
-- pays ('month' or 'year') and when the paid period began. Both come from Stripe. Additive only (two new columns).
-- From here on scan_usage also counts scans by paying teachers (for the monthly 10 and the refund rule).
-- Run tools/hw-worker/backup-d1.sh before applying.
ALTER TABLE teachers ADD COLUMN plan_interval TEXT;
ALTER TABLE teachers ADD COLUMN plan_period_start INTEGER;
