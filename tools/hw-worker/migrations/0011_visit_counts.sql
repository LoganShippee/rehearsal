-- Daily visit counts for rehearsalmusic.com, written only by that site's own server (site/_worker.js).
-- Counts only: the day (UTC), the page and the link source (e.g. "yt" for rehearsalmusic.com/yt).
-- Nothing about the visitor (no IP, cookie or browser details). Additive only.
-- Run tools/hw-worker/backup-d1.sh before applying.
CREATE TABLE IF NOT EXISTS visit_counts (
  day TEXT NOT NULL,
  page TEXT NOT NULL,
  src TEXT NOT NULL DEFAULT '',
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, page, src)
);
