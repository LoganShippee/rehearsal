"""Deeper analytics for Rehearsal Monitor: 30-day trends, website visits, the teacher
sign-up funnel and student tool use. SELECT queries only, counts only: no student names,
emails or codes ever leave the database. server.py runs each section as its own job.
"""

import time
from datetime import datetime, timedelta, timezone

DAYS = 30
DAY_MS = 86400000


def _local_offset():
    """This Mac's UTC offset as an SQLite date modifier, so days end at local midnight."""
    off = datetime.now().astimezone().utcoffset() or timedelta(0)
    return f"{int(off.total_seconds() // 60):+d} minutes"


def _day_list(today):
    return [(today - timedelta(days=i)).isoformat() for i in range(DAYS - 1, -1, -1)]


def _series(rows, key, days):
    by_day = {}
    for r in rows:
        if r.get("k") == key and r.get("day"):
            by_day[r["day"]] = by_day.get(r["day"], 0) + int(r.get("n") or 0)
    return [by_day.get(d, 0) for d in days]


def trends_section(run_query, db_name, extra):
    """Per day for the last 30 days: teacher sign-ups, homework turned in (recordings and
    worksheets) and students who practiced (opened a tool). Test students are left out."""
    off = _local_offset()
    today = datetime.now().date()
    days = _day_list(today)
    since = int(time.time() * 1000) - (DAYS + 1) * DAY_MS
    day = lambda col: f"date({col} / 1000, 'unixepoch', '{off}')"
    sql = f"""SELECT 'signups' AS k, {day('created_at')} AS day, COUNT(*) AS n
 FROM teachers WHERE created_at >= {since} GROUP BY {day('created_at')}
UNION ALL SELECT 'turned_in', {day('su.submitted_at')}, COUNT(*)
 FROM submissions su JOIN students st ON st.id = su.student_id
 WHERE st.is_test = 0 AND su.submitted_at >= {since} GROUP BY {day('su.submitted_at')}
UNION ALL SELECT 'turned_in', {day('ws.submitted_at')}, COUNT(*)
 FROM worksheet_submissions ws JOIN students st ON st.id = ws.student_id
 WHERE st.is_test = 0 AND ws.submitted_at >= {since} GROUP BY {day('ws.submitted_at')}
UNION ALL SELECT 'students', {day('a.started_at')}, COUNT(DISTINCT a.student_id)
 FROM student_activity a JOIN students st ON st.id = a.student_id
 WHERE a.is_guest = 0 AND st.is_test = 0 AND a.started_at >= {since} GROUP BY {day('a.started_at')}"""
    rows = run_query(db_name, sql, extra)
    return {
        "days": days,
        "signups": _series(rows, "signups", days),
        "turnedIn": _series(rows, "turned_in", days),
        "students": _series(rows, "students", days),
    }


def visits_section(run_query, db_name, extra):
    """Website visits for the last 30 days by day, page and promo link. The server stores UTC days."""
    today = datetime.now(timezone.utc).date()
    days = _day_list(today)
    rows = run_query(db_name, f"SELECT day, page, src, n FROM visit_counts WHERE day >= '{days[0]}'", extra)
    per_day, pages, sources = {}, {}, {}
    for r in rows:
        n = int(r.get("n") or 0)
        per_day[r.get("day")] = per_day.get(r.get("day"), 0) + n
        pages[r.get("page") or "?"] = pages.get(r.get("page") or "?", 0) + n
        src = r.get("src") or ""
        sources[src] = sources.get(src, 0) + n
    top = lambda d: sorted(({"name": k, "n": v} for k, v in d.items()), key=lambda x: -x["n"])
    return {
        "days": days,
        "perDay": [per_day.get(d, 0) for d in days],
        "total": sum(per_day.values()),
        "pages": top(pages)[:12],
        "sources": top(sources),
    }


def funnel_section(run_query, db_name, extra):
    """All time: how far teachers get, from signing up to students turning work in."""
    d30 = int(time.time() * 1000) - 30 * DAY_MS
    real = "SELECT 1 FROM students st WHERE st.id = {0}.student_id AND st.is_test = 0"
    sql = f"""SELECT
 (SELECT COALESCE(SUM(n), 0) FROM visit_counts) AS visits_total,
 (SELECT MIN(day) FROM visit_counts) AS visits_since,
 (SELECT COUNT(*) FROM teachers) AS signed_up,
 (SELECT COUNT(DISTINCT teacher_id) FROM classes) AS made_class,
 (SELECT COUNT(DISTINCT c.teacher_id) FROM classes c JOIN students st ON st.class_id = c.id WHERE st.is_test = 0) AS added_students,
 (SELECT COUNT(DISTINCT c.teacher_id) FROM classes c
   WHERE EXISTS (SELECT 1 FROM assignments a WHERE a.class_id = c.id)
      OR EXISTS (SELECT 1 FROM worksheet_assignments w WHERE w.class_id = c.id)) AS assigned,
 (SELECT COUNT(DISTINCT c.teacher_id) FROM classes c
   WHERE EXISTS (SELECT 1 FROM submissions su WHERE su.class_id = c.id AND EXISTS ({real.format('su')}))
      OR EXISTS (SELECT 1 FROM worksheet_submissions ws WHERE ws.class_id = c.id AND EXISTS ({real.format('ws')}))) AS got_work,
 (SELECT COUNT(DISTINCT teacher_id) FROM teacher_sessions WHERE last_seen_at >= {d30}) AS active_30d"""
    rows = run_query(db_name, sql, extra)
    return dict(rows[0]) if rows else {}


def tools_section(run_query, db_name, extra):
    """Last 30 days of student tool use: students, opens and minutes per tool (guests counted apart)."""
    d30 = int(time.time() * 1000) - 30 * DAY_MS
    sql = f"""SELECT a.tool,
 COUNT(DISTINCT CASE WHEN a.is_guest = 0 THEN a.student_id END) AS students,
 COUNT(DISTINCT a.class_id) AS classes,
 SUM(a.opens) AS opens,
 SUM(a.duration_sec) AS seconds,
 SUM(a.is_guest) AS guest_sessions
FROM student_activity a LEFT JOIN students st ON st.id = a.student_id
WHERE a.last_seen_at >= {d30} AND (a.is_guest = 1 OR st.is_test = 0)
GROUP BY a.tool ORDER BY seconds DESC"""
    return {"tools": run_query(db_name, sql, extra)}
