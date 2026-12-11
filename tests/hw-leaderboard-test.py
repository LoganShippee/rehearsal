#!/usr/bin/env python3
"""
Real-SQLite check of migration 0015 (leaderboard + classroom): additive columns, the earn-once rule and the
no-overspend shop purchase used by tools/hw-worker/src/classroom.js. Python 3 stdlib only.
"""
import glob
import os
import re
import sqlite3

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MIG = os.path.join(ROOT, "tools", "hw-worker", "migrations")
passed = 0


def check(cond, msg):
    global passed
    if not cond:
        raise AssertionError("FAIL: " + msg)
    passed += 1


def main():
    conn = sqlite3.connect(":memory:")
    conn.execute("PRAGMA foreign_keys = ON")
    for path in sorted(glob.glob(os.path.join(MIG, "*.sql"))):
        sql = open(path, encoding="utf-8").read()
        if os.path.basename(path).startswith("0015"):
            check(not re.search(r"^\s*(DROP|DELETE|TRUNCATE|UPDATE)\b", sql, re.I | re.M), "0015 is additive only")
        conn.executescript(sql)

    cols = {r[1]: r for r in conn.execute("PRAGMA table_info(classes)")}
    check(cols["leaderboard_enabled"][4] == "0", "Leaderboard starts OFF")
    check(cols["leaderboard_full"][4] == "1", "Full class list starts on")
    check("America/Chicago" in cols["timezone"][4], "Default time zone is Chicago")
    check("leaderboard_hidden" in {r[1] for r in conn.execute("PRAGMA table_info(students)")}, "Students can be hidden")

    conn.execute("PRAGMA foreign_keys = OFF")  # only the class row matters here
    conn.execute("INSERT INTO classes (id, teacher_id, name, join_code, created_at, updated_at) VALUES ('c1','t','P1','AAA-111',1,1)")
    conn.execute("PRAGMA foreign_keys = ON")

    earn = ("INSERT OR IGNORE INTO class_points_ledger (id, class_id, kind, student_id, day, category, points, ref, created_at) "
            "VALUES (?, 'c1', 'earn', ?, ?, ?, ?, NULL, 1)")
    conn.execute(earn, ("earn:c1:s1:2026-03-02:practice", "s1", "2026-03-02", "practice", 40))
    conn.execute(earn, ("earn:c1:s1:2026-03-02:practice", "s1", "2026-03-02", "practice", 40))   # retry
    conn.execute(earn, ("other-id", "s1", "2026-03-02", "practice", 40))                           # same key, different id
    n = conn.execute("SELECT COUNT(*) FROM class_points_ledger").fetchone()[0]
    check(n == 1, "A retry (same id or same key) cannot award twice")
    try:
        conn.execute("INSERT INTO class_points_ledger (id, class_id, kind, student_id, day, category, points, created_at) "
                     "VALUES ('x','c1','earn','s1','2026-03-02','practice',5,1)")
        check(False, "Duplicate earn key should be refused")
    except sqlite3.IntegrityError:
        check(True, "Duplicate earn key refused by the unique index")
    conn.execute(earn, ("earn:c1:s2:2026-03-02:practice", "s2", "2026-03-02", "practice", 60))   # bank = 100

    spend = ("INSERT INTO class_points_ledger (id, class_id, kind, student_id, day, category, points, ref, created_at) "
             "SELECT ?, 'c1', 'spend', NULL, NULL, 'shop', ?, ?, 1 "
             "WHERE (SELECT COALESCE(SUM(points), 0) FROM class_points_ledger WHERE class_id = 'c1') >= ?")
    item = ("INSERT INTO classroom_items (id, class_id, item_id, x, y, placed, price_paid, created_at, updated_at) "
            "SELECT ?, 'c1', ?, 0.5, 0.5, 0, ?, 1, 1 WHERE EXISTS (SELECT 1 FROM class_points_ledger WHERE id = ?)")

    def buy(i, price):
        cur = conn.execute(spend, ("sp" + i, -price, "plant", price))
        got = cur.rowcount
        conn.execute(item, ("ci" + i, "plant", price, "sp" + i))
        return got

    check(buy("1", 70) == 1, "Buying with enough points works")
    check(buy("2", 70) == 0, "The bank cannot be overspent")
    check(conn.execute("SELECT COUNT(*) FROM classroom_items").fetchone()[0] == 1, "No item appears without a spend row")
    bal = conn.execute("SELECT SUM(points) FROM class_points_ledger WHERE class_id='c1'").fetchone()[0]
    check(bal == 30, "Balance = SUM of the ledger (100 earned, 70 spent)")
    # an unplaced item can be placed and removed without touching points
    conn.execute("UPDATE classroom_items SET placed = 1, x = 0.2, y = 0.9 WHERE id = 'ci1'")
    conn.execute("UPDATE classroom_items SET placed = 0 WHERE id = 'ci1'")
    check(conn.execute("SELECT SUM(points) FROM class_points_ledger").fetchone()[0] == 30, "Removing an item gives no refund")
    # deleting a student does not remove points from the bank (no foreign key on student_id)
    check(conn.execute("PRAGMA foreign_key_list(class_points_ledger)").fetchall()[0][2] == "classes", "Ledger only belongs to the class")
    print(f"hw-leaderboard-test.py: ALL {passed} assertions passed")


main()
