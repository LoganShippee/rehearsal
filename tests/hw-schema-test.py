#!/usr/bin/env python3
"""
D1 / SQLite schema verification for tools/hw-worker/schema.sql.
Checks all 11 tables, UNIQUE constraints, CHECK constraints, and ON DELETE CASCADE.
Zero external dependencies (Python 3 stdlib sqlite3).
"""

import json
import os
import sqlite3
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCHEMA_PATH = os.path.join(ROOT, "tools", "hw-worker", "schema.sql")

EXPECTED_TABLES = {
    "teachers",
    "oauth_handoffs",
    "auth_codes",
    "teacher_sessions",
    "classes",
    "students",
    "student_sessions",
    "assignments",
    "attempt_starts",
    "submissions",
    "rate_limits",
    "beta_codes",
    "beta_redemptions",
    "teacher_data",
    "practice_tracks",
    "worksheet_assignments",
    "worksheet_submissions",
    "guest_devices",
    "worksheet_library",
    "shared_worksheets",
    "visit_counts",
    "student_activity",
    "student_progress",
    "student_devices",
    "class_points_ledger",
    "classroom_items",
    "grade_marks",
    "scan_usage",
}
TABLE_COUNT = len(EXPECTED_TABLES)

passed = 0


def check(cond, msg):
    global passed
    if not cond:
        raise AssertionError(f"FAIL: {msg}")
    passed += 1


def expect_integrity_error(conn, sql, params, label):
    try:
        conn.execute(sql, params)
    except sqlite3.IntegrityError:
        check(True, label)
        return
    raise AssertionError(f"FAIL: expected IntegrityError for {label}")


def mark_upsert_sql(kind="VALUES"):
    import re
    src = open(os.path.join(ROOT, "tools", "hw-worker", "src", "marks.js"), encoding="utf-8").read()
    return next(s for s in re.findall(r"prepare\(\s*`([^`]*)`", src) if s.strip().startswith("INSERT INTO grade_marks") and kind in s)


def check_grade_marks(conn, now):
    upsert = mark_upsert_sql()
    save = lambda item, mark, score, note, has_note: conn.execute(
        upsert, ("cls_1", "stu_1", item, "rec", mark, score, note, now, 1 if has_note else 0))
    row = lambda item: conn.execute(
        "SELECT mark, score_pct, note FROM grade_marks WHERE student_id = 'stu_1' AND item_id = ?", (item,)).fetchone()

    save("asgn_1", "absent", None, "Field trip", True)
    check(row("asgn_1") == ("absent", None, "Field trip"), "A mark saves with its private note")
    save("asgn_1", "score", 88, "", False)
    check(row("asgn_1") == ("score", 88, "Field trip"), "Changing the mark without a note keeps the note already saved")
    save("asgn_1", "excused", None, "", True)
    check(row("asgn_1") == ("excused", None, ""), "Sending an empty note clears it")
    check(conn.execute("SELECT COUNT(*) FROM grade_marks WHERE student_id = 'stu_1' AND item_id = 'asgn_1'").fetchone()[0] == 1,
          "One mark per student per assignment (saving again updates it)")
    # Many students in one statement: marks both, keeps the note already there, and a bad row saves nothing.
    conn.execute("INSERT INTO students (id, class_id, display_name, created_at, updated_at) VALUES ('stu_many', 'cls_1', 'Many', ?, ?)", (now, now))
    save("asgn_1", "absent", None, "Keep me", True)
    many = mark_upsert_sql("json_each")
    entries = lambda *rows: json.dumps([{"studentId": s, "mark": m, "scorePct": p} for s, m, p in rows])
    conn.execute(many, ("cls_1", "asgn_1", "rec", now, entries(("stu_1", "score", 77), ("stu_many", "excused", None))))
    check(row("asgn_1") == ("score", 77, "Keep me"), "Marking many replaces the mark and keeps the private note")
    check(conn.execute("SELECT mark, score_pct FROM grade_marks WHERE student_id = 'stu_many' AND item_id = 'asgn_1'").fetchone() == ("excused", None),
          "Each student on the list gets their own mark")
    count = lambda: conn.execute("SELECT COUNT(*) FROM grade_marks WHERE item_id = 'asgn_1'").fetchone()[0]
    check(count() == 2, "Marking many marks everyone on the list once")
    expect_integrity_error(conn, many, ("cls_1", "asgn_1", "rec", now, entries(("stu_1", "excused", None), ("stu_nobody", "excused", None))), "One bad student stops the whole list")
    check(row("asgn_1") == ("score", 77, "Keep me"), "A stopped list changed nothing")
    conn.execute("DELETE FROM students WHERE id = 'stu_many'")
    check(count() == 1, "A deleted student's marks go too")

    for label, args in [
        ("CHECK grade_marks.mark", ("asgn_x", "late", None)),
        ("A typed-in score needs a number", ("asgn_x", "score", None)),
        ("Excused carries no number", ("asgn_x", "excused", 50)),
        ("A typed-in score stays within 0-100", ("asgn_x", "score", 101)),
    ]:
        expect_integrity_error(
            conn,
            "INSERT INTO grade_marks (class_id, student_id, item_id, item_kind, mark, score_pct, updated_at) VALUES ('cls_1', 'stu_1', ?, 'rec', ?, ?, ?)",
            (*args, now), label)
    expect_integrity_error(
        conn,
        "INSERT INTO grade_marks (class_id, student_id, item_id, item_kind, mark, updated_at) VALUES ('cls_1', 'stu_1', 'w1', 'quiz', 'absent', ?)",
        (now,), "CHECK grade_marks.item_kind")
    expect_integrity_error(
        conn,
        "INSERT INTO grade_marks (class_id, student_id, item_id, item_kind, mark, updated_at) VALUES ('cls_1', 'stu_missing', 'w1', 'ws', 'absent', ?)",
        (now,), "grade_marks.student_id must reference a real student")


def main():
    with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
        schema_sql = f.read()

    conn = sqlite3.connect(":memory:")
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.executescript(schema_sql)
    # executescript resets nothing, but verify foreign_keys is still ON
    fk_on = conn.execute("PRAGMA foreign_keys;").fetchone()[0]
    check(fk_on == 1, "PRAGMA foreign_keys is ON")

    # 1. Verify every expected table exists, and no others
    rows = conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';"
    ).fetchall()
    actual_tables = {r[0] for r in rows}
    check(
        actual_tables == EXPECTED_TABLES,
        f"Expected {TABLE_COUNT} tables {sorted(EXPECTED_TABLES)}, got {sorted(actual_tables)}",
    )
    check(len(actual_tables) == TABLE_COUNT, f"Exactly {TABLE_COUNT} tables created")

    # 1b. schema.sql must match what the numbered migrations build (same tables, same columns, same indexes),
    #     so a fresh database and a long-lived one behave alike. Migrations are applied in order, as wrangler does.
    mig_dir = os.path.join(ROOT, "tools", "hw-worker", "migrations")
    migrated = sqlite3.connect(":memory:")
    migrated.execute("PRAGMA foreign_keys = ON;")
    for name in sorted(os.listdir(mig_dir)):
        if name.endswith(".sql"):
            with open(os.path.join(mig_dir, name), "r", encoding="utf-8") as f:
                migrated.executescript(f.read())

    def shape(c):
        out = {}
        for (t,) in c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"):
            out[t] = sorted((r[1], r[2], r[3], r[4]) for r in c.execute(f"PRAGMA table_info({t})"))
        return out

    check(shape(conn) == shape(migrated), "schema.sql has the same tables and columns as the numbered migrations")
    idx = lambda c: {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%'")}
    check(idx(conn) == idx(migrated), "schema.sql has the same indexes as the numbered migrations")
    migrated.close()

    now = 1_700_000_000_000
    trial_end = now + 30 * 86_400_000

    # 2. Seed valid baseline rows
    conn.execute(
        """INSERT INTO teachers (id, email, google_sub, name, plan_status, trial_ends_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'trialing', ?, ?, ?)""",
        ("tch_1", "t1@school.edu", "gsub_t1", "Ms. One", trial_end, now, now),
    )
    conn.execute(
        """INSERT INTO classes (id, teacher_id, name, join_code, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)""",
        ("cls_1", "tch_1", "Band Period 1", "ABC-234", now, now),
    )
    conn.execute(
        """INSERT INTO students (id, class_id, display_name, email, google_sub, code_lookup, code_hash, code_salt, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        ("stu_1", "cls_1", "Alex Rivera", "alex@school.edu", "gsub_s1", "lk_1", "hash_1", "salt_1", now, now),
    )
    conn.execute(
        """INSERT INTO student_sessions (id, student_id, class_id, token_hash, auth_method, expires_at, created_at, last_seen_at)
           VALUES (?, ?, ?, ?, 'code', ?, ?, ?)""",
        ("ssess_1", "stu_1", "cls_1", "thash_s1", now + 86_400_000, now, now),
    )
    conn.execute(
        """INSERT INTO assignments (id, class_id, teacher_id, title, type, mode, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'sight', 'true_sight_read', ?, ?)""",
        ("asgn_1", "cls_1", "tch_1", "Unit 1 Sight-Read", now, now),
    )
    conn.execute(
        """INSERT INTO attempt_starts (id, assignment_id, student_id, attempt_num, started_at, study_seconds, expected_sec)
           VALUES (?, ?, ?, 1, ?, 30, 12.5)""",
        ("ast_1", "asgn_1", "stu_1", now),
    )
    conn.execute(
        """INSERT INTO submissions (id, assignment_id, class_id, student_id, attempt_num, attempt_start_id,
                                    overall_pct, rhythm_pct, pitch_pct, submitted_at)
           VALUES (?, ?, ?, ?, 1, 'ast_1', 92, 95, 89, ?)""",
        ("sub_1", "asgn_1", "cls_1", "stu_1", now + 20_000),
    )
    check(True, "Baseline valid inserts succeed")

    # 3. UNIQUE constraints
    expect_integrity_error(
        conn,
        """INSERT INTO students (id, class_id, display_name, google_sub, created_at, updated_at)
           VALUES ('stu_dup_g', 'cls_1', 'Dup Google', 'gsub_s1', ?, ?)""",
        (now, now),
        "UNIQUE(class_id, google_sub)",
    )
    expect_integrity_error(
        conn,
        """INSERT INTO students (id, class_id, display_name, code_lookup, created_at, updated_at)
           VALUES ('stu_dup_c', 'cls_1', 'Dup Code', 'lk_1', ?, ?)""",
        (now, now),
        "UNIQUE(class_id, code_lookup)",
    )
    expect_integrity_error(
        conn,
        """INSERT INTO submissions (id, assignment_id, class_id, student_id, attempt_num, overall_pct, submitted_at)
           VALUES ('sub_dup', 'asgn_1', 'cls_1', 'stu_1', 1, 80, ?)""",
        (now + 30_000,),
        "UNIQUE(assignment_id, student_id, attempt_num) on submissions",
    )
    expect_integrity_error(
        conn,
        """INSERT INTO attempt_starts (id, assignment_id, student_id, attempt_num, started_at)
           VALUES ('ast_dup', 'asgn_1', 'stu_1', 1, ?)""",
        (now + 5_000,),
        "UNIQUE(assignment_id, student_id, attempt_num) on attempt_starts",
    )

    # Same google_sub in a DIFFERENT class is allowed
    conn.execute(
        """INSERT INTO classes (id, teacher_id, name, join_code, created_at, updated_at)
           VALUES ('cls_2', 'tch_1', 'Jazz Band', 'XYZ-789', ?, ?)""",
        (now, now),
    )
    conn.execute(
        """INSERT INTO students (id, class_id, display_name, google_sub, created_at, updated_at)
           VALUES ('stu_other_cls', 'cls_2', 'Alex Rivera', 'gsub_s1', ?, ?)""",
        (now, now),
    )
    check(True, "Same google_sub allowed across different classes")

    # 4. CHECK constraints
    expect_integrity_error(
        conn,
        """INSERT INTO teachers (id, email, plan_status, trial_ends_at, created_at, updated_at)
           VALUES ('tch_bad', 'bad@school.edu', 'bogus_plan', ?, ?, ?)""",
        (trial_end, now, now),
        "CHECK teachers.plan_status",
    )
    for valid_plan in ("trialing", "active", "po_active", "past_due", "canceled", "expired"):
        conn.execute(
            """INSERT INTO teachers (id, email, plan_status, trial_ends_at, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (f"tch_p_{valid_plan}", f"{valid_plan}@school.edu", valid_plan, trial_end, now, now),
        )
    check(True, "All 6 valid plan_status values accepted")

    expect_integrity_error(
        conn,
        """INSERT INTO assignments (id, class_id, teacher_id, title, type, mode, created_at, updated_at)
           VALUES ('asgn_bad_type', 'cls_1', 'tch_1', 'Bad', 'video', 'practice', ?, ?)""",
        (now, now),
        "CHECK assignments.type",
    )
    expect_integrity_error(
        conn,
        """INSERT INTO assignments (id, class_id, teacher_id, title, type, mode, created_at, updated_at)
           VALUES ('asgn_bad_mode', 'cls_1', 'tch_1', 'Bad', 'sight', 'exam_mode', ?, ?)""",
        (now, now),
        "CHECK assignments.mode",
    )
    expect_integrity_error(
        conn,
        """INSERT INTO submissions (id, assignment_id, class_id, student_id, attempt_num, overall_pct, submitted_at)
           VALUES ('sub_high', 'asgn_1', 'cls_1', 'stu_1', 2, 101, ?)""",
        (now + 40_000,),
        "CHECK submissions.overall_pct <= 100",
    )
    expect_integrity_error(
        conn,
        """INSERT INTO submissions (id, assignment_id, class_id, student_id, attempt_num, overall_pct, submitted_at)
           VALUES ('sub_low', 'asgn_1', 'cls_1', 'stu_1', 3, -1, ?)""",
        (now + 40_000,),
        "CHECK submissions.overall_pct >= 0",
    )
    expect_integrity_error(
        conn,
        """INSERT INTO submissions (id, assignment_id, class_id, student_id, attempt_num, teacher_override_pct, submitted_at)
           VALUES ('sub_ov_bad', 'asgn_1', 'cls_1', 'stu_1', 4, 150, ?)""",
        (now + 40_000,),
        "CHECK submissions.teacher_override_pct <= 100",
    )
    # Boundary values 0, 100, and NULL are allowed
    conn.execute(
        """INSERT INTO submissions (id, assignment_id, class_id, student_id, attempt_num, overall_pct, rhythm_pct, pitch_pct, submitted_at)
           VALUES ('sub_bounds', 'asgn_1', 'cls_1', 'stu_1', 2, 0, 100, NULL, ?)""",
        (now + 50_000,),
    )
    check(True, "Submission score boundaries (0, 100, NULL) accepted")

    # Practice tracks: required columns, and they belong to a class
    conn.execute(
        """INSERT INTO practice_tracks (id, class_id, title, score_r2_key, score_filename, score_bytes, created_at)
           VALUES ('pt_1', 'cls_1', 'Ode', 'practice/cls_1/pt_1.mxl', 'ode.mxl', 100, ?)""",
        (now,),
    )
    expect_integrity_error(
        conn,
        """INSERT INTO practice_tracks (id, class_id, title, score_r2_key, score_filename, created_at)
           VALUES ('pt_bad', 'cls_missing', 'X', 'k', 'x.mxl', ?)""",
        (now,),
        "practice_tracks.class_id must reference a real class",
    )
    expect_integrity_error(
        conn,
        """INSERT INTO practice_tracks (id, class_id, title, score_r2_key, score_filename, created_at)
           VALUES ('pt_1', 'cls_1', 'Dup', 'k', 'x.mxl', ?)""",
        (now,),
        "practice_tracks.id is unique",
    )

    # Student activity: belongs to a class (and optionally a student, or NULL for guests)
    conn.execute(
        """INSERT INTO student_activity (id, class_id, student_id, is_guest, tool, detail, started_at, last_seen_at, duration_sec, opens)
           VALUES ('act_1', 'cls_1', 'stu_1', 0, 'band_scales', 'Concert Bb', ?, ?, 90, 1)""",
        (now, now),
    )
    conn.execute(
        """INSERT INTO student_activity (id, class_id, student_id, is_guest, tool, detail, started_at, last_seen_at, duration_sec, opens)
           VALUES ('act_guest_1', 'cls_1', NULL, 1, 'vocab_games', 'Dynamics', ?, ?, 45, 1)""",
        (now, now),
    )
    expect_integrity_error(
        conn,
        """INSERT INTO student_activity (id, class_id, student_id, is_guest, tool, started_at, last_seen_at)
           VALUES ('act_bad_cls', 'cls_missing', NULL, 1, 'band_scales', ?, ?)""",
        (now, now),
        "student_activity.class_id must reference a real class",
    )

    # Roster-join devices, progress, leaderboard ledger and classroom (migrations 0013-0017)
    check(conn.execute("SELECT join_mode FROM classes WHERE id = 'cls_1'").fetchone()[0] == "approval",
          "classes.join_mode defaults to approval")
    check(conn.execute("SELECT timezone, leaderboard_enabled, leaderboard_full FROM classes WHERE id = 'cls_1'").fetchone()
          == ("America/Chicago", 0, 1), "classes timezone / leaderboard defaults")
    check(conn.execute("SELECT sort_order FROM students WHERE id = 'stu_1'").fetchone()[0] is None,
          "students.sort_order is NULL until a teacher orders them")
    conn.execute(
        "INSERT INTO student_devices (student_id, device_hash, first_seen_at, last_seen_at) VALUES ('stu_1', 'dh_1', ?, ?)",
        (now, now),
    )
    check(conn.execute("SELECT status FROM student_devices WHERE device_hash = 'dh_1'").fetchone()[0] == "pending",
          "A new device waits as pending")
    expect_integrity_error(
        conn,
        "INSERT INTO student_devices (student_id, device_hash, first_seen_at, last_seen_at) VALUES ('stu_1', 'dh_1', ?, ?)",
        (now, now),
        "student_devices PRIMARY KEY(student_id, device_hash)",
    )
    expect_integrity_error(
        conn,
        "INSERT INTO student_devices (student_id, device_hash, status, first_seen_at, last_seen_at) VALUES ('stu_1', 'dh_2', 'maybe', ?, ?)",
        (now, now),
        "CHECK student_devices.status",
    )
    conn.execute("INSERT INTO student_progress (student_id, kind, data, updated_at) VALUES ('stu_1', 'rhythm_rush', '{}', ?)", (now,))
    expect_integrity_error(
        conn,
        "INSERT INTO student_progress (student_id, kind, data, updated_at) VALUES ('stu_1', 'rhythm_rush', '{}', ?)",
        (now,),
        "student_progress PRIMARY KEY(student_id, kind)",
    )
    conn.execute(
        "INSERT INTO class_points_ledger (id, class_id, kind, student_id, day, category, points, created_at) VALUES ('e1', 'cls_1', 'earn', 'stu_1', '2026-01-05', 'practice', 10, ?)",
        (now,),
    )
    expect_integrity_error(
        conn,
        "INSERT INTO class_points_ledger (id, class_id, kind, student_id, day, category, points, created_at) VALUES ('e2', 'cls_1', 'earn', 'stu_1', '2026-01-05', 'practice', 10, ?)",
        (now,),
        "an earn row can be added only once per student, day and category",
    )
    expect_integrity_error(
        conn,
        "INSERT INTO class_points_ledger (id, class_id, kind, student_id, day, category, points, created_at) VALUES ('e3', 'cls_1', 'gift', NULL, NULL, 'x', 1, ?)",
        (now,),
        "CHECK class_points_ledger.kind",
    )
    conn.execute(
        "INSERT INTO classroom_items (id, class_id, item_id, created_at, updated_at) VALUES ('ci_1', 'cls_1', 'plant', ?, ?)",
        (now, now),
    )
    check(conn.execute("SELECT placed FROM classroom_items WHERE id = 'ci_1'").fetchone()[0] == 0,
          "A bought classroom item starts in storage (placed = 0)")

    # Gradebook marks (migration 0020): the save statement is read straight from marks.js, so this checks what really runs.
    check_grade_marks(conn, now)

    # 5. ON DELETE CASCADE — deleting cls_1 wipes students, student_sessions, assignments, attempt_starts, submissions, student_activity
    conn.execute("DELETE FROM classes WHERE id = 'cls_1'")
    for table, where in [
        ("practice_tracks", "class_id = 'cls_1'"),
        ("students", "class_id = 'cls_1'"),
        ("student_sessions", "class_id = 'cls_1'"),
        ("assignments", "class_id = 'cls_1'"),
        ("attempt_starts", "assignment_id = 'asgn_1'"),
        ("submissions", "class_id = 'cls_1'"),
        ("student_activity", "class_id = 'cls_1'"),
        ("student_devices", "student_id = 'stu_1'"),
        ("student_progress", "student_id = 'stu_1'"),
        ("class_points_ledger", "class_id = 'cls_1'"),
        ("classroom_items", "class_id = 'cls_1'"),
        ("grade_marks", "class_id = 'cls_1'"),
    ]:
        cnt = conn.execute(f"SELECT COUNT(*) FROM {table} WHERE {where}").fetchone()[0]
        check(cnt == 0, f"ON DELETE CASCADE wiped {table} for cls_1 (remaining={cnt})")

    # Verify cls_2 student survived
    cls2_cnt = conn.execute("SELECT COUNT(*) FROM students WHERE class_id = 'cls_2'").fetchone()[0]
    check(cls2_cnt == 1, "Unrelated class cls_2 student unaffected by cls_1 delete")

    # Also verify deleting teacher cascades to classes and teacher_sessions
    conn.execute(
        """INSERT INTO teacher_sessions (id, teacher_id, token_hash, expires_at, created_at, last_seen_at)
           VALUES ('tsess_1', 'tch_1', 'tthash_1', ?, ?, ?)""",
        (now + 86_400_000, now, now),
    )
    conn.execute(
        "INSERT INTO teacher_data (teacher_id, data, rev, updated_at) VALUES ('tch_1', '{}', 1, ?)", (now,)
    )
    conn.execute("DELETE FROM teachers WHERE id = 'tch_1'")
    check(conn.execute("SELECT COUNT(*) FROM teacher_data WHERE teacher_id = 'tch_1'").fetchone()[0] == 0,
          "Teacher delete cascades to teacher_data")
    check(conn.execute("SELECT COUNT(*) FROM classes WHERE teacher_id = 'tch_1'").fetchone()[0] == 0,
          "Teacher delete cascades to classes")
    check(conn.execute("SELECT COUNT(*) FROM teacher_sessions WHERE teacher_id = 'tch_1'").fetchone()[0] == 0,
          "Teacher delete cascades to teacher_sessions")
    check(conn.execute("SELECT COUNT(*) FROM students WHERE class_id = 'cls_2'").fetchone()[0] == 0,
          "Teacher delete transitively cascades to students")

    print(f"hw-schema-test: ALL {passed} checks passed")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
