---
name: deep-review
description: An especially harsh code-quality review of the current branch or change in Rehearsal, looking for bloat, one-off hacks, copy-paste and missed simplifications. Use only when the user asks for a "deep review", "harsh review", "thermo-nuclear review" or "code quality audit". Read-only unless the user then asks for fixes.
disable-model-invocation: true
---

# Deep code-quality review

This is not the regression check (that's the `regression-reviewer` agent, which asks "did anything break?"). This review asks: **will this code make the next change harder?** Behavior that works is not enough to pass.

## Gather
1. The change: `git diff main...HEAD` if on a branch, else `git diff HEAD` plus new untracked files. Read every changed file in full, not just the hunks.
2. The rules it must meet: CLAUDE.md "Code Organization & Anti-Bloat Rules", `docs/ui-conventions.md`, and the size ratchets in `tests/invariants-test.js`.

## What to look for, most important first
1. **Structural regressions.** New feature code woven into `web/app.js`, `web/styles.css` or `tools/omr-service/server.py` instead of its own `web/<feature>.js` / `.css`. Over 150 lines added to one of those files is a blocker. So is any file pushed past about 1,000 lines without a strong reason: ask whether to split it first.
2. **Missed "code judo".** Is there a move that deletes complexity instead of moving it around? For example, one data table instead of an `if / else if` chain, one shared helper instead of three near-copies, or reusing an existing screen instead of a new one.
3. **One-off hacks in unrelated places.** New special-case conditionals (`if (kind === 'newThing')`) sprinkled into shared flows like `tick()`, render functions or the toolbar. The feature's logic should live with the feature.
4. **Copy-paste and re-invented helpers.** Anything that duplicates `web/sight.js`, `web/music.js`, `web/grade.js`, `web/icons.js`, `web/notation-glyphs.js`, the `ws-*` helpers, the `hw-*` API wrappers or the worker's ownership helpers.
5. **Half-finished state changes.** Saves or D1 writes that could leave data partly updated if the second step fails. Independent network calls run one after another instead of together. Missing migration of old saved data (`migrate()`, `S.x ||= …`).
6. **Rendering contract breaks.** Rebuilding `innerHTML` every `tick()` without a signature key (`P.sideKey`, `P.stageKey`, `WIN.sig`). Calling render directly instead of clearing the key. User text interpolated without `esc()`.
7. **Thin wrappers and pass-through helpers** that add a name but no meaning.
8. **Dead code left behind**: old actions, bridge commands in `native/` / `windows/`, worker routes, CSS selectors and images the change replaced.
9. **Legibility**: functions over about 120 lines, unclear names, comments that narrate instead of explaining why.

## Report
- Lead with a verdict: **Ready**, **Ready after small fixes**, or **Rework first**.
- Then a few high-conviction findings, ranked as above, each with `file:line`, the problem in one sentence, and the concrete simpler shape. Skip nits unless there's nothing bigger.
- End with a plain-English summary for the user (who doesn't read code): what's solid, and what you'd change and why it matters for keeping the app reliable.
- Don't edit files. If the user says to fix, apply the fixes, run `tests/quick.sh`, then follow Standing Rule 8.
