---
name: deslop
description: Clean AI clutter out of the current change before it is committed. Use after finishing a feature or fix in Rehearsal and before the save commit, or when the user says "deslop", "clean this up" or "remove the slop". Only touches lines this change added; never changes behavior.
---

# Deslop the current change

Goal: the diff should read as if a careful person who already knows this codebase wrote it. Behavior stays exactly the same unless you are fixing a clear bug (say so if you do).

## Scope
1. Look at what this change added: `git diff HEAD` plus any new untracked files you created (`git status --short`). If the work is already committed on a branch, use `git diff main...HEAD`.
2. Only edit lines the change itself added or moved. Never "tidy" untouched code nearby, and never touch another assistant's uncommitted work.

## What to remove or fix
- **Comments that narrate or restate the code** ("// loop over items", "// added for the new feature", "// IMPORTANT:"). Keep comments that explain *why*, in the plain, short style the file already uses.
- **Defensive checks the code path doesn't need**: `try/catch` around code that can't throw, `if (x)` guards on values that are always set, `|| []` / `?.` chains on trusted internal data. Keep guards at real edges: saved data from older versions (`S.x ||= …`), network calls, files the user picks, `IS_NATIVE` / `HAS_SERVER` splits.
- **Deep nesting** that an early `return` would flatten.
- **Re-declared helpers** that already exist (audio, pitch, click and latency in `web/sight.js` / `web/music.js` / `web/grade.js`; `esc`, `toast`, `undoToast`, `IC('ico:…')`; the `hw-*` fetch wrappers; `tools/hw-worker/src/` ownership helpers). Call the existing one.
- **Thin wrappers** that only pass arguments through, and single-use variables that add no meaning.
- **Things that don't match the file**: naming style, quote style, how events are wired (`data-action` → `A[...]`), how HTML is built (template strings with `esc()` on all user text).
- **CSS slop**: hardcoded hex colors where an existing token fits (`--e-*`, `--bg`, `--text`, `--accent`, see `docs/ui-conventions.md`), new `!important`, duplicate rules, emojis in UI text.
- **Leftovers**: `console.log`, commented-out code, unused variables, dead `A[...]` actions, CSS selectors nothing uses any more.
- **Wordy user-facing text**: tighten to short, plain teacher language.

## Then
1. Run `tests/quick.sh`. If something fails, your cleanup changed behavior: undo that piece.
2. Summarize in 1–3 plain sentences what you removed. Don't list every line.
