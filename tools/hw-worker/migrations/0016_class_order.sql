-- Teachers can put their classes in their own order (move up / move down).
-- Additive only. Run tools/hw-worker/backup-d1.sh before applying.

-- NULL means "never ordered": those classes list after the ordered ones, newest first (the old behaviour).
ALTER TABLE classes ADD COLUMN sort_order INTEGER;
