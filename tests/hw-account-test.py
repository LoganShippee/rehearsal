#!/usr/bin/env python3
"""
Account deletion: runs the exact SQL from tools/hw-worker/src/account.js against a real
SQLite copy of tools/hw-worker/schema.sql (foreign keys on, as in D1) and checks:
  - the yearly purge SELECT picks only teachers whose trial or plan ended over 365 days ago
  - deleting a teacher removes every row of theirs in every table, and nobody else's
(tests/hw-worker-unit.mjs checks the JavaScript side: confirmation, R2 files, Stripe, cron double-check.)
Zero external dependencies (Python 3 stdlib sqlite3).
"""

import os
import re
import sqlite3

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCHEMA_PATH = os.path.join(ROOT, "tools", "hw-worker", "schema.sql")
ACCOUNT_PATH = os.path.join(ROOT, "tools", "hw-worker", "src", "account.js")

DAY_MS = 24 * 60 * 60 * 1000
NOW = 1_800_000_000_000
CUTOFF = NOW - 365 * DAY_MS
passed = 0


def check(cond, msg):
    global passed
    if not cond:
        raise AssertionError(f"FAIL: {msg}")
    passed += 1


def account_sql():
    """Pull the SQL out of account.js so the test runs what ships."""
    with open(ACCOUNT_PATH, "r", encoding="utf-8") as f:
        src = f.read()
    strings = [s[1:-1] for s in re.findall(r"prepare\(\s*(`[^`]*`|'[^']*')", src)]
    purge = [s for s in strings if "FROM teachers" in s and "MAX(" in s]
    deletes = [s for s in strings if s.strip().upper().startswith("DELETE")]
    check(len(purge) == 1, "account.js has exactly one purge SELECT")
    check(len(deletes) == 3, "account.js deletes auth codes, beta links and the teacher row")
    return purge[0], deletes


def add_teacher(c, tid, status, trial=0, plan=None, grace=None, updated=NOW):
    c.execute(
        """INSERT INTO teachers (id, email, name, plan_status, trial_ends_at, plan_ends_at, grace_ends_at, created_at, updated_at)
           VALUES (?, ?, 'T', ?, ?, ?, ?, ?, ?)""",
        (tid, f"{tid}@school.edu", status, trial, plan, grace, NOW - 900 * DAY_MS, updated),
    )


def fill_teacher(c, tid):
    """One row in every table that hangs off a teacher."""
    cid, sid, aid, wid = f"cls_{tid}", f"stu_{tid}", f"asg_{tid}", f"wsa_{tid}"
    c.execute("INSERT INTO classes (id, teacher_id, name, join_code, created_at, updated_at) VALUES (?, ?, 'Choir', ?, ?, ?)",
              (cid, tid, f"J-{tid}", NOW, NOW))
    c.execute("INSERT INTO students (id, class_id, display_name, created_at, updated_at) VALUES (?, ?, 'Ann', ?, ?)",
              (sid, cid, NOW, NOW))
    c.execute("INSERT INTO teacher_sessions (id, teacher_id, token_hash, user_agent, expires_at, created_at, last_seen_at) VALUES (?, ?, ?, '', ?, ?, ?)",
              (f"ts_{tid}", tid, f"h_{tid}", NOW, NOW, NOW))
    c.execute("INSERT INTO student_sessions (id, student_id, class_id, token_hash, auth_method, expires_at, created_at, last_seen_at) VALUES (?, ?, ?, ?, 'code', ?, ?, ?)",
              (f"ss_{tid}", sid, cid, f"sh_{tid}", NOW, NOW, NOW))
    c.execute("INSERT INTO assignments (id, class_id, teacher_id, title, type, mode, config_json, created_at, updated_at) VALUES (?, ?, ?, 'A', 'sight', 'practice', '{}', ?, ?)",
              (aid, cid, tid, NOW, NOW))
    c.execute("INSERT INTO attempt_starts (id, assignment_id, student_id, attempt_num, started_at, expected_sec) VALUES (?, ?, ?, 1, ?, 10)",
              (f"at_{tid}", aid, sid, NOW))
    c.execute("INSERT INTO submissions (id, assignment_id, class_id, student_id, attempt_num, duration_sec, submitted_at) VALUES (?, ?, ?, ?, 1, 10, ?)",
              (f"sub_{tid}", aid, cid, sid, NOW))
    c.execute("INSERT INTO teacher_data (teacher_id, data, rev, updated_at) VALUES (?, '{}', 1, ?)", (tid, NOW))
    c.execute("INSERT INTO practice_tracks (id, class_id, title, score_r2_key, score_filename, score_bytes, created_at) VALUES (?, ?, 'P', 'k', 'f', 1, ?)",
              (f"pt_{tid}", cid, NOW))
    c.execute("INSERT INTO worksheet_assignments (id, class_id, teacher_id, title, sheet_json, created_at, updated_at) VALUES (?, ?, ?, 'W', '{}', ?, ?)",
              (wid, cid, tid, NOW, NOW))
    c.execute("INSERT INTO worksheet_submissions (id, assignment_id, class_id, student_id, attempt_num, answers_json, earned, possible, score_pct, submitted_at) VALUES (?, ?, ?, ?, 1, '{}', 1, 1, 100, ?)",
              (f"wss_{tid}", wid, cid, sid, NOW))
    c.execute("INSERT INTO worksheet_library (teacher_id, data, rev, updated_at) VALUES (?, '{}', 1, ?)", (tid, NOW))
    c.execute("INSERT INTO shared_worksheets (code, teacher_id, title, payload_json, created_at, expires_at) VALUES (?, ?, 'S', '{}', ?, ?)", (f"SH{tid}"[:8], tid, NOW, NOW + 1000))
    c.execute("INSERT INTO guest_devices (class_id, device_hash, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?)", (cid, f"d_{tid}", NOW, NOW))
    c.execute("INSERT INTO student_activity (id, class_id, student_id, is_guest, tool, detail, started_at, last_seen_at, duration_sec, opens) VALUES (?, ?, ?, 0, 'band_scales', 'Concert Bb', ?, ?, 120, 2)",
              (f"act_{tid}", cid, sid, NOW, NOW))
    c.execute("INSERT INTO student_progress (student_id, kind, data, updated_at) VALUES (?, 'rhythm_rush', '{}', ?)", (sid, NOW))
    c.execute("INSERT INTO student_devices (student_id, device_hash, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?)", (sid, f"dv_{tid}", NOW, NOW))
    c.execute("INSERT INTO class_points_ledger (id, class_id, kind, student_id, day, category, points, created_at) VALUES (?, ?, 'earn', ?, '2026-01-05', 'practice', 10, ?)",
              (f"led_{tid}", cid, sid, NOW))
    c.execute("INSERT INTO classroom_items (id, class_id, item_id, created_at, updated_at) VALUES (?, ?, 'plant', ?, ?)", (f"ci_{tid}", cid, NOW, NOW))
    c.execute("INSERT INTO grade_marks (class_id, student_id, item_id, item_kind, mark, note, updated_at) VALUES (?, ?, ?, 'rec', 'excused', 'Sick', ?)",
              (cid, sid, aid, NOW))
    c.execute("INSERT INTO scan_usage (teacher_id, file_key, created_at) VALUES (?, 'k', ?)", (tid, NOW))
    c.execute("INSERT INTO oauth_handoffs (state, poll_secret_hash, status, teacher_id, expires_at, created_at) VALUES (?, 'p', 'complete', ?, ?, ?)",
              (f"st_{tid}", tid, NOW, NOW))
    c.execute("INSERT INTO auth_codes (id, email, code_hash, salt, expires_at, created_at) VALUES (?, ?, 'h', 's', ?, ?)",
              (f"ac_{tid}", f"{tid}@school.edu", NOW, NOW))
    c.execute("INSERT INTO beta_redemptions (code, teacher_id, redeemed_at) VALUES ('BETA', ?, ?)", (tid, NOW))


def rows_for(c, tid):
    """How many rows each table still holds for this teacher (by id naming)."""
    counts = {}
    for (table,) in c.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall():
        if table in ("rate_limits", "beta_codes", "visit_counts"):   # hold nothing about any teacher
            continue
        cols = [r[1] for r in c.execute(f"PRAGMA table_info({table})")]
        where = " OR ".join(f"CAST({col} AS TEXT) LIKE ?" for col in cols)
        n = c.execute(f"SELECT COUNT(*) FROM {table} WHERE {where}", [f"%{tid}%"] * len(cols)).fetchone()[0]
        counts[table] = n
    return counts


def main():
    purge_sql, deletes = account_sql()
    with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
        schema = f.read()
    c = sqlite3.connect(":memory:")
    c.execute("PRAGMA foreign_keys = ON;")
    c.executescript(schema)

    old = CUTOFF - DAY_MS
    recent = CUTOFF + 30 * DAY_MS
    add_teacher(c, "t_trial_old", "expired", trial=old, updated=old)            # trial ended 366 days ago: purge
    add_teacher(c, "t_beta_old", "po_active", trial=old - DAY_MS, plan=old, updated=old)  # beta ended a year ago: purge
    add_teacher(c, "t_trial_recent", "expired", trial=recent, updated=recent)   # ended 335 days ago: keep
    add_teacher(c, "t_active", "active", trial=old, plan=None, updated=old)     # paying: never
    add_teacher(c, "t_po_live", "po_active", trial=old, plan=NOW + DAY_MS, updated=old)  # license still on: keep
    add_teacher(c, "t_sync_only", "trialing", trial=0, updated=old)             # never started a trial: keep
    add_teacher(c, "t_touched", "expired", trial=old, updated=recent)           # account changed this year: keep
    add_teacher(c, "t_grace", "past_due", trial=old, plan=old, grace=recent, updated=old)  # grace ran later: keep
    add_teacher(c, "t_po_open", "po_active", trial=old, plan=None, updated=old)  # license with no end date: keep
    add_teacher(c, "t_signed_in", "expired", trial=old, updated=old)            # signed in this year: keep
    c.execute("INSERT INTO teacher_sessions (id, teacher_id, token_hash, user_agent, expires_at, created_at, last_seen_at) VALUES ('ts_si', 't_signed_in', 'h_si', '', ?, ?, ?)",
              (NOW, old, recent))
    add_teacher(c, "t_backed_up", "expired", trial=old, updated=old)            # settings backup this year: keep
    c.execute("INSERT INTO teacher_data (teacher_id, data, rev, updated_at) VALUES ('t_backed_up', '{}', 1, ?)", (recent,))
    add_teacher(c, "t_old_activity", "expired", trial=old, updated=old)         # last activity over a year ago: purge
    c.execute("INSERT INTO teacher_sessions (id, teacher_id, token_hash, user_agent, expires_at, created_at, last_seen_at) VALUES ('ts_oa', 't_old_activity', 'h_oa', '', ?, ?, ?)",
              (old, old, old))
    c.execute("INSERT INTO teacher_data (teacher_id, data, rev, updated_at) VALUES ('t_old_activity', '{}', 1, ?)", (old,))

    picked = {r[0] for r in c.execute(purge_sql.replace("SELECT *", "SELECT id"), (CUTOFF, CUTOFF, CUTOFF, CUTOFF, 50))}
    check(picked == {"t_trial_old", "t_beta_old", "t_old_activity"}, f"purge picks only plans that ended over a year ago with no sign-in or backup since (got {sorted(picked)})")
    c.execute("DELETE FROM teachers WHERE id IN ('t_po_open', 't_signed_in', 't_backed_up', 't_old_activity')")
    picked = {r[0] for r in c.execute(purge_sql.replace("SELECT *", "SELECT id"), (CUTOFF, CUTOFF, CUTOFF, CUTOFF, 50))}
    check(picked == {"t_trial_old", "t_beta_old"}, f"purge picks only plans that ended over a year ago (got {sorted(picked)})")

    # Whole-account delete: everything for one teacher goes, the other teacher keeps everything.
    add_teacher(c, "t_gone", "expired", trial=old, updated=old)
    add_teacher(c, "t_keep", "active", trial=NOW, updated=NOW)
    fill_teacher(c, "t_gone")
    fill_teacher(c, "t_keep")
    before_keep = rows_for(c, "t_keep")
    check(all(n >= 1 for n in rows_for(c, "t_gone").values()), "test data reaches every table")

    params = {"auth_codes": "t_gone@school.edu"}
    for sql in deletes:
        table = re.search(r"DELETE FROM (\w+)", sql).group(1)
        c.execute(sql, (params.get(table, "t_gone"),))

    left = {t: n for t, n in rows_for(c, "t_gone").items() if n}
    check(not left, f"nothing of the deleted teacher is left (left: {left})")
    check(rows_for(c, "t_keep") == before_keep, "the other teacher's data is untouched")

    print(f"hw-account-test: ALL {passed} checks passed")


if __name__ == "__main__":
    main()
