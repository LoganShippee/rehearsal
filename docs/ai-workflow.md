# AI work workflow

Use one coordinator conversation for the current goal. Perform the developer,
tester and reviewer roles in sequence. Use a separate reviewer when required
by CLAUDE.md. This workflow supplements the standing rules in CLAUDE.md.

## Work cycle

1. Check git status and recent commits. Identify existing edits and preserve them.
2. Define one small outcome and its acceptance check. Read the relevant source
   sections and instructions. List planned files and obtain the go required by
   CLAUDE.md for non-trivial changes.
3. Implement the smallest coherent change. Keep features modular and follow
   data safety rules. Search before reading large files.
4. Run tests/quick.sh during iteration. Run tests/run.sh and tests/check-diff.sh
   before committing finished work. Build the test app as directed by CLAUDE.md.
5. Review the diff for regressions. Follow the independent reviewer requirements
   in CLAUDE.md for protected zones and other high-risk work.
6. Record a short checkpoint at the end of a milestone. Include the goal,
   changed files, actual test results, unresolved issues and next action.

## Context budget

- Batch related searches and cap command output. Expand only when needed.
- Keep routine updates short. Preserve precise paths, failures and decisions.
- Avoid repeating completed scans or running the full suite for every small edit.
- Let automatic chat compaction run. Use a checkpoint when starting a new chat
  or when switching goals. Chat compaction settings are controlled by the host.
- Keep work sequential by default. Delegate only when explicitly authorized
  and independent work justifies the extra context.

## Checkpoint for 2026-12-17

- Commit b112830 captures the 22 files for teacher and student usability,
  onboarding, Manage, quick edit, Insights picker sync and related tests.
- The follow-up in web/hw-teacher-api.js and README.md lets Insights and
  submission review reuse scores offline on devices with persistent storage.
- tests/quick.sh, tests/run.sh and all 11 WebKit flows passed. The orange
  Rehearsal Test app built and installed. A WebKit check with a simulated server
  confirmed offline reload, eviction after access denial and sign-out isolation.
  A temporary WebKit profile lost the score on reload.
- The worker error is expected. tests/hw-worker-unit.mjs deliberately throws
  "D1 down" to exercise failed practice track uploads.

## Insights Phase 3

- The Progress tab compares an assignment with earlier work of the same type
  in that class. Group results require three matched students. A change in
  accuracy can reflect different difficulty. Only matching music gets measure
  comparisons. Rhythm names need a single identifiable sight-reading line.
- web/hw-insights-progress.js and web/hw-insights-practice.js connect to the
  existing Insights window, score reader and teacher assignment drawer.
  Both scripts are registered in web/index.html and web/sw.js.
- tests/hw-insights-test.js covers matched groups and recurring problems.
  tools/ui-tests/flows-homework.mjs exercises private progress and saving a
  separate one-measure practice assignment in Local Preview.
- WebKit also saved a score draft using web/demo/ode-to-joy.musicxml with
  measure 2 selected, the file attached and publishing off. Reopening a score
  offline in the native Test app still needs a hands-on check.

## First teacher experience

- Test Welcome in a fresh browser profile. Keep existing app data intact.
  Exercise the five goals, Skip setup and cancelling class entry.
- Check typed times and pasted lists, weekday replacement and Undo. Reload
  after saving and verify the same classes and weekdays remain.
- In Local Preview, link a classroom to a Homework class explicitly and
  open Insights for a selected assignment. Check that a signed-out practice
  draft survives sign-in and stays unpublished until the teacher chooses.

## Homework usability

- The teacher drawer separates common fields from More settings. Getting
  started opens a draft for review before offering a link. Assignment details
  filter unfinished work, including partial time goals. Student home links
  to each available status and free practice.
- tests/run.sh, tests/quick.sh and all 11 WebKit flows passed. Extra Local
  Preview checks covered publishing the first draft, a partial practice goal
  with a restricted audience, and free practice at 375 pixels wide.
- The orange Test app built and installed. Next, try the changes on a
  physical device. No live homework data or production deployment was needed.
