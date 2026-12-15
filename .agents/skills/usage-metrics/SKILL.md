---
name: usage-metrics
description: Answer questions about Rehearsal usage, such as downloads, active teachers, active students, homework turned in, beta code use or plan status. Use whenever the user asks "how many...", "how is Rehearsal doing", "who is using it" or wants usage numbers.
---

# Rehearsal usage metrics

Read-only. Never change data. Never print or repeat names, emails, student codes or beta codes in an answer.

## Quick answer
Run `tools/metrics.sh` from the repo root. It prints:
- downloads per release, Mac and Windows (GitHub releases; includes update downloads, so it runs higher than first-time installs)
- teachers: total, active in 7 and 30 days, on beta codes
- students: on rosters (Test Students excluded), active in 7 and 30 days
- homework turned in in the last 30 days

Summarize in plain language, with what looks notable (growth, a quiet week, a version nobody downloaded).

## Other questions
Run read-only SQL against the live database from `tools/hw-worker`:

```bash
npx wrangler d1 execute rehearsal-hw --remote --json --command "SELECT ..."
```

Rules:
- `SELECT` only. No INSERT, UPDATE, DELETE, DROP or ALTER.
- Return counts and totals, not rows with personal data. Exclude Test Students (`students.is_test = 0`).
- Times are in milliseconds since 1970. Last-seen times are `teacher_sessions.last_seen_at` and `student_sessions.last_seen_at`.

Useful tables: `teachers` (plan_status, beta_code, created_at), `classes`, `students` (is_test, archived_at), `submissions` (submitted_at, assignment_id), `assignments`, `beta_codes` (uses, max_uses, plan_ends_at, label), `beta_redemptions`.

Beta code questions: report how many are used out of how many exist (`uses` vs `max_uses`), never the code text.

## Per-teacher detail
If the user wants to know which teachers are active or who used a beta code, point them to the local monitor (`tools/monitor/run.sh`, http://127.0.0.1:8790), which shows the Teacher accounts and Beta codes by code tables on their own computer. Don't print those emails in chat.

## Not measured
Use of the web app itself (app.rehearsalmusic.com) is not counted. Visits to the marketing site (rehearsalmusic.com) are counted per day, page and promo link (`visit_counts` table; `tools/metrics.sh` shows them), on the server with no script or cookie and nothing about the visitor.
