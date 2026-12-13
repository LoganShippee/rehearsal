# GEMINI.md

This file provides guidance to Antigravity (Gemini) when working in this repository alongside Claude Code (`CLAUDE.md`).

## Shared Project Guide

`CLAUDE.md` is the single source of truth for project commands, architecture, stacking/release gotchas, and coding conventions. It opens with **Standing Rules (Read First — All Agents)**, which apply to Antigravity as well. Read `CLAUDE.md` before making changes, and update it (rather than duplicating details here) whenever build commands, architecture, or release checks change so both assistants stay in sync.

## Working with Claude Code

Both Antigravity and Claude Code work on this repo on `main`. Follow these handoff habits so neither assistant steps on the other's work:

1. **Check git state first.** Before editing, run `git status` and `git log -n 5 --oneline` to see recent commits or any uncommitted changes left by the other assistant. Do not overwrite or discard uncommitted changes without asking the user.
2. **Keep commits clean and descriptive.** Write clear commit messages explaining *what* changed and *why* (plus any follow-up notes) so the next assistant can pick up context immediately from `git log`. Never force-push or rewrite shared history on `main`.
3. **Strict scope & smart two-tier Regression Reviewer.**
   - **Only touch code needed for the user's request.** Do not opportunistically refactor or edit unrelated files/sections, and never rewrite source files with shell commands (`sed`, `python`, `>`).
   - **Fast loop while iterating:** When addressing user comments or making small edits, run `tests/quick.sh` (~1–2s, diff-aware — skips untouched suites like Scan & Fix / OMR) and **skip** the Reviewer Agent.
   - **Independent Regression & UI Reviewer Agent** (following `.claude/agents/regression-reviewer.md` / `.agents/agents/regression-reviewer.md`, scoped strictly to `git diff`):
     - **Run automatically** when `tests/check-diff.sh` flags a Protected Zone, or when changes touch `tools/hw-worker/` auth/DB, `native/`/`windows/`, or a broad refactor.
     - **Check with the user first** when wrapping up a low-risk or isolated UI/multi-file change where it seems unnecessary (*"Want a Regression Reviewer pass, or skip it?"*).
     - **Skip** during back-and-forth tweaks, copy-only fixes, and docs-only edits.
   - **Verify before committing finished work:**
     - Run `tests/run.sh` (full suite) and `tests/check-diff.sh` (audits changed files/sections against `HEAD` and flags Protected Zones).
   - After editing `native/*.swift`, run `./build.sh` to verify the universal macOS app compiles cleanly.
   - If you add static files needed offline in the web version, add them to `FILES` in `web/sw.js`.
   - If you add files that must ship inside the `.app` bundle, check the diff list in `release.sh`.
   - If you add or change a user-facing feature, update the "What's in it" section of `README.md`.
4. **Never rename persistent identifiers.** Keep bundle ID `local.rehearsal.app` and data folder `~/Library/Application Support/Rehearsal/` unchanged (macOS permissions, sign-ins, and saved data depend on them).
5. **Respect teacher-friendly conventions.** Keep UI copy plain, short, and jargon-free, and keep browser-only mode degrading gracefully for Mac-only features.

## Save states (rollback points)

Git commits are the save states. Make one before any risky or multi-file change, and another once the change is verified, so the user can always roll back.

- Save: `git add <your-files> && git commit -m "Save: <what's about to change / what just changed>"` (local only; stage only your own files and don't push unless the user asks).
- List: `git log --oneline -n 15`
- Look at a save without changing anything: `git show <id> --stat`
- Undo one change but keep later work: `git revert <id>`
- Roll everything back to a save: confirm with the user first, then `git reset --hard <id>`. This throws away later changes, so always make a fresh save before doing it.
