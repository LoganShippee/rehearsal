---
name: architecture-scan
description: Find the best opportunities to untangle Rehearsal's code (for example splitting pieces out of web/app.js) and rank them, without changing anything. Use only when the user asks for an "architecture scan", "where should we refactor", "what's tangled" or "improve the codebase architecture".
disable-model-invocation: true
---

# Architecture scan

Goal: a short, ranked list of refactors that would make Rehearsal easier and safer to change, written so a non-coder can choose. **Do not refactor anything during the scan.**

## 1. Scope
- If the user named an area ("the Present screen", "homework teacher side"), stay there.
- Otherwise, find the hot spots: `git log --since=60.days --name-only --pretty=format: | sort | uniq -c | sort -rn | head -20`, plus the biggest files (`wc -l web/*.js web/*.css | sort -rn | head`). Code that is both big and often changed comes first.
- Skip OMR / Scan & Fix and the desktop shells unless the user names them.

## 2. Explore
Read the hot-spot code, following banner comments (`// ====… name`) in `web/app.js`. Look for:
- **Shallow pieces**: lots of small functions you have to bounce between to understand one feature.
- **Features smeared across files or sections**: one concept (say, a widget) whose logic is split between `app.js`, a feature file and CSS in several places.
- **Leaky edges**: a feature file reaching into `S` / `P` internals, or `app.js` knowing a feature's private details.
- **Repeated shapes**: near-identical popovers, fetch wrappers, list renderers.
- **Hard to test**: logic that could be checked by a `jsc` test but is tangled with the DOM.

Apply the **deletion test** to each idea: if this piece were deleted or merged, would complexity disappear, or just move somewhere else? Only keep ideas where it disappears or concentrates in one place.

## 3. Check each candidate against the rules
A candidate is out if it would need a new library or build step, rename persistent IDs or keys (`rehearsal`, frame names, D1 tables), touch a Protected Zone without good reason (`tests/protected-zones.json`), or change what teachers see.

## 4. Report (in chat, no files)
For the top 3–5 candidates:
- **Name** in plain words ("Move the timer widget into its own file").
- **Files** involved and rough line counts.
- **Problem** today, in one or two sentences a teacher could follow.
- **After**: what changes, and what gets easier ("adding a new widget would touch 1 file instead of 4").
- **Risk** and how it would be tested (`tests/run.sh`, UI tests, manual steps).
- **Strength**: Strong / Worth exploring / Speculative.

End with your top recommendation and why. Then **ask which one to explore.** Don't propose code yet. Once the user picks one, use the `grill-me` skill to settle the details, then follow Standing Rules 2, 3 and 7 (plan, file list, save commit) before touching code.
