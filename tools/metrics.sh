#!/usr/bin/env bash
# Rehearsal metrics: downloads (GitHub releases) and active teachers / students (Online Homework database).
# Read-only: it only reads numbers, and prints no names, emails or codes.
#   tools/metrics.sh
# Needs the GitHub CLI (gh, signed in) and wrangler (signed in to Cloudflare, from tools/hw-worker).
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.local/bin:$PATH"
source release/config   # sets REPO="owner/name"

echo "== Downloads (GitHub releases: $REPO) =="
RELEASES=$(gh api "repos/$REPO/releases?per_page=100" --paginate)
RELEASES="$RELEASES" python3 - <<'PY'
import os, json
rel = json.loads(os.environ["RELEASES"])
mac_total = win_total = 0
rows = []
for r in rel:
    mac = win = 0
    for a in r.get("assets", []):
        n, c = a["name"].lower(), a["download_count"]
        if n.endswith(".exe") or "windows" in n:
            win += c
        elif n.endswith(".zip") and "web" not in n:
            mac += c
    mac_total += mac
    win_total += win
    rows.append((r["tag_name"], mac, win))
print("  version     Mac  Windows")
for v, m, w in rows[:8]:
    print(f"  {v:<8} {m:>5} {w:>8}")
print(f"  all releases: Mac {mac_total}, Windows {win_total}")
print("  (counts include update downloads, so they run higher than first-time installs)")
PY

echo
echo "== Online Homework (live database) =="
NOW=$(( $(date +%s) * 1000 )); D7=$(( NOW - 7*86400000 )); D30=$(( NOW - 30*86400000 ))
SQL="SELECT
 (SELECT COUNT(*) FROM teachers) AS teachers_total,
 (SELECT COUNT(DISTINCT teacher_id) FROM teacher_sessions WHERE last_seen_at >= $D7) AS teachers_7d,
 (SELECT COUNT(DISTINCT teacher_id) FROM teacher_sessions WHERE last_seen_at >= $D30) AS teachers_30d,
 (SELECT COUNT(*) FROM teachers WHERE beta_code IS NOT NULL) AS teachers_beta,
 (SELECT COUNT(*) FROM students WHERE is_test = 0 AND archived_at IS NULL) AS students_total,
 (SELECT COUNT(DISTINCT ss.student_id) FROM student_sessions ss JOIN students st ON st.id = ss.student_id WHERE st.is_test = 0 AND ss.last_seen_at >= $D7) AS students_7d,
 (SELECT COUNT(DISTINCT ss.student_id) FROM student_sessions ss JOIN students st ON st.id = ss.student_id WHERE st.is_test = 0 AND ss.last_seen_at >= $D30) AS students_30d,
 (SELECT COUNT(*) FROM submissions s JOIN students st ON st.id = s.student_id WHERE st.is_test = 0 AND s.submitted_at >= $D30) AS submissions_30d,
 (SELECT COUNT(*) FROM worksheet_submissions w JOIN students st ON st.id = w.student_id WHERE st.is_test = 0 AND w.submitted_at >= $D30) AS worksheet_tries_30d,
 (SELECT COUNT(DISTINCT w.assignment_id || w.student_id) FROM worksheet_submissions w JOIN students st ON st.id = w.student_id WHERE st.is_test = 0 AND w.submitted_at >= $D30) AS worksheets_done_30d"
DB=$(cd tools/hw-worker && npx wrangler d1 execute rehearsal-hw --remote --json --command "$SQL" 2>/dev/null)
DB="$DB" python3 - <<'PY'
import os, json
r = json.loads(os.environ["DB"])[0]["results"][0]
print(f"  Teachers:  {r['teachers_total']} total, {r['teachers_7d']} active in 7 days, {r['teachers_30d']} in 30 days, {r['teachers_beta']} on beta codes")
print(f"  Students:  {r['students_total']} on rosters, {r['students_7d']} active in 7 days, {r['students_30d']} in 30 days")
print(f"  Homework turned in (last 30 days): {r['submissions_30d']}")
print(f"  Worksheets finished (last 30 days): {r['worksheets_done_30d']} (one per student per worksheet), {r['worksheet_tries_30d']} tries in all")
PY
echo
echo "== Website visits (rehearsalmusic.com, counted on the server; no tracking script) =="
DAY30=$(date -u -v-29d +%Y-%m-%d); DAY7=$(date -u -v-6d +%Y-%m-%d)
VSQL="SELECT page, src, SUM(CASE WHEN day >= '$DAY7' THEN n ELSE 0 END) AS d7, SUM(n) AS d30
 FROM visit_counts WHERE day >= '$DAY30' GROUP BY page, src"
if V=$(cd tools/hw-worker && npx wrangler d1 execute rehearsal-hw --remote --json --command "$VSQL" 2>/dev/null); then
V="$V" python3 - <<'PY'
import os, json
from collections import defaultdict
rows = json.loads(os.environ["V"])[0]["results"]
if not rows:
    print("  No visits counted yet.")
else:
    tot7 = sum(r["d7"] for r in rows); tot30 = sum(r["d30"] for r in rows)
    print(f"  All pages: {tot7} in 7 days, {tot30} in 30 days")
    srcs, pages = defaultdict(lambda: [0, 0]), defaultdict(lambda: [0, 0])
    for r in rows:
        if r["src"]: srcs[r["src"]][0] += r["d7"]; srcs[r["src"]][1] += r["d30"]
        pages[r["page"]][0] += r["d7"]; pages[r["page"]][1] += r["d30"]
    print("  From video links (7 days / 30 days):" if srcs else "  From video links: none yet (share rehearsalmusic.com/yt, /tiktok, /ig, /fb, /reddit)")
    for s, (a, b) in sorted(srcs.items(), key=lambda x: -x[1][1]):
        print(f"    {s:<10} {a:>5} {b:>6}")
    print("  Top pages (7 days / 30 days):")
    for p, (a, b) in sorted(pages.items(), key=lambda x: -x[1][1])[:8]:
        print(f"    {p:<20} {a:>5} {b:>6}")
PY
else
  echo "  Couldn't read visit counts (not set up yet, or wrangler couldn't reach the database)."
fi
echo
echo "Not measured: use of the web app itself (app.rehearsalmusic.com); only rehearsalmusic.com visits are counted."
