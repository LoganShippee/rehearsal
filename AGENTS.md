# AGENTS.md

This repository uses [`CLAUDE.md`](CLAUDE.md) as the single source of truth for build commands, architecture, Online Homework data safety, and coding/anti-bloat conventions (shared across Claude Code, Antigravity, and other coding agents).

## Quick Workflow
1. Read `CLAUDE.md` (starting with **Standing Rules (Read First — All Agents)**, plus `docs/ui-conventions.md` for UI/CSS work) before editing.
2. Check `git status` and `git log -n 5 --oneline` first.
3. Keep new features modular (`web/<feature>.js` + `web/<feature>.css`, registered in `web/index.html` and `web/sw.js`).
4. Use `tests/quick.sh` (~1–2s, diff-aware — skips untouched areas like Scan & Fix / OMR) while iterating on comments; run `tests/run.sh` and `tests/check-diff.sh` before committing finished work (and `./build.sh` if `native/*.swift` changed).
5. Run the independent read-only Regression & UI Reviewer (`.claude/agents/regression-reviewer.md` in Claude Code; `.opencode/agents/regression-reviewer.md` in OpenCode; `.agents/agents/regression-reviewer.md` in Antigravity — keep the copies in sync, scoped strictly to `git diff`) automatically for Protected Zones, `tools/hw-worker/` auth/DB, desktop shells, or broad refactors; check with the user first when it seems unnecessary, and skip during back-and-forth tweaks.
6. End every code change with a plain-English summary, Tested vs. Not tested, and a 3-step manual test for the user.
