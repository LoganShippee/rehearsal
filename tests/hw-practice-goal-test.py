#!/usr/bin/env python3
"""
Real-SQLite check of the practice-time goal writes in tools/hw-worker/src/submissions.js
(handleLogPracticeGoalProgress): the first-chunk INSERT must not crash or duplicate when two tabs
save at once, and the UPDATE must only apply if nobody saved since the page last read the row.
The SQL is read straight from the source, so this checks what really runs. Python 3 stdlib only.
"""
import glob
import os
import re
import sqlite3

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MIG = os.path.join(ROOT, "tools", "hw-worker", "migrations")
SRC = os.path.join(ROOT, "tools", "hw-worker", "src", "submissions.js")
passed = 0


def check(cond, msg):
    global passed
    if not cond:
        raise AssertionError("FAIL: " + msg)
    passed += 1


def handler_sql():
    src = open(SRC, encoding="utf-8").read()
    start = src.index("export async function handleLogPracticeGoalProgress")
    end = src.index("\n}\n", start)
    body = src[start:end]
    stmts = re.findall(r"prepare\(\s*`([^`]*)`", body)
    insert = next(s for s in stmts if s.strip().startswith("INSERT INTO submissions"))
    update = next(s for s in stmts if s.strip().startswith("UPDATE submissions"))
    return insert, update


def main():
    conn = sqlite3.connect(":memory:")
    for path in sorted(glob.glob(os.path.join(MIG, "*.sql"))):
        conn.executescript(open(path, encoding="utf-8").read())
    conn.execute("PRAGMA foreign_keys = OFF")  # only the submissions row matters here

    insert, update = handler_sql()
    check("ON CONFLICT(assignment_id, student_id, attempt_num) DO NOTHING" in " ".join(insert.split()),
          "First-chunk insert ignores a row another tab already made")

    cur = conn.execute(insert, ("sub_a", "asgn_1", "stu_1", "cls_1", 5, '{"practiceGoal":{"practicedSec":30}}', 1000))
    check(cur.rowcount == 1, "First chunk inserts a row")
    cur = conn.execute(insert, ("sub_b", "asgn_1", "stu_1", "cls_1", 5, '{"practiceGoal":{"practicedSec":30}}', 1001))
    check(cur.rowcount == 0, "A second tab's first chunk changes nothing (no crash, no duplicate)")
    n = conn.execute("SELECT COUNT(*) FROM submissions WHERE assignment_id='asgn_1' AND student_id='stu_1'").fetchone()[0]
    check(n == 1, "Still exactly one practice row")

    cur = conn.execute(update, (10, '{"practiceGoal":{"practicedSec":60}}', 2000, "sub_a", "stu_1", 1000))
    check(cur.rowcount == 1, "Update applies when nobody saved in between")
    cur = conn.execute(update, (10, '{"practiceGoal":{"practicedSec":90}}', 3000, "sub_a", "stu_1", 1000))
    check(cur.rowcount == 0, "Update based on an old read changes nothing")
    cur = conn.execute(update, (10, '{"practiceGoal":{"practicedSec":90}}', 3000, "sub_a", "stu_other", 2000))
    check(cur.rowcount == 0, "Another student can never update this row")
    row = conn.execute("SELECT results_json, submitted_at FROM submissions WHERE id='sub_a'").fetchone()
    check(row == ('{"practiceGoal":{"practicedSec":60}}', 2000), "Saved total is the winning write")

    # The Gradebook and student lists pick out practice rows with PRACTICE_JSON_SQL; a graded
    # take's note results must not be mistaken for practice time (or pulled into those lists).
    asg = open(os.path.join(ROOT, "tools", "hw-worker", "src", "assignments.js"), encoding="utf-8").read()
    expr = re.search(r"export const PRACTICE_JSON_SQL = `([^`]*)`", asg).group(1)
    conn.execute("INSERT INTO submissions (id, assignment_id, student_id, class_id, attempt_num, results_json, submitted_at)"
                 " VALUES ('sub_rec','asgn_2','stu_1','cls_1',1,'{\"notes\":[]}',5)")
    got = dict(conn.execute(f"SELECT id, {expr} FROM submissions").fetchall())
    check(got["sub_a"] == '{"practiceGoal":{"practicedSec":60}}', "Practice row is picked out")
    check(got["sub_rec"] is None, "A graded take's note results are left out")

    print(f"hw-practice-goal-test.py: ALL {passed} assertions passed")


if __name__ == "__main__":
    main()
