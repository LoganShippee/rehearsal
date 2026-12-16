---
name: verify-rehearsal
description: Prove a Rehearsal change works by running the real app and walking through it like a teacher, with evidence, instead of only reasoning about the code. Use after a UI or behavior change, before writing the "Tested vs. Not tested" section, or when the user asks to "check it works", "test it in the app" or "show me".
---

# Verify a change in the real app

Standing Rule 8 needs honest "Tested vs. Not tested" notes. This skill is how to earn the "Tested" side. Passing unit tests is not proof that a screen works.

## 1. Pick the cheapest real check that covers the change
| Change | Check |
|---|---|
| Music logic (grading, sight reading, scales) | `tests/quick.sh` (or the single `jsc` test, see CLAUDE.md) |
| Any screen in `web/` | Browser check below |
| Present screen, Annotate, ＋ Open, Homework, Resources, stand-alone pages | Also `npm --prefix tools/ui-tests test` (about 1.5 min) |
| `native/` | `./build.sh --test`, then open **Rehearsal Test** from /Applications |
| Showing the user a new feature | Always `./build.sh --test` and the orange **Rehearsal Test** app (own data, staging homework, signs in by itself), never the real Rehearsal app |
| `windows/` | Can't run here: say "Not tested on Windows" |
| `tools/hw-worker/` | Local tests in `tests/run.sh`; live behavior only on staging (`tools/staging.sh`), never production |

## 2. Launch (browser check)
- Start the web server from `.claude/launch.json` (`web` on port 8765; use `web-alt` 8767 or `web-3` 8768 if that port is busy). Check first with `lsof -i :8765` so you don't start a second copy.
- Ready means `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8765/` returns 200.
- Open it in the shared preview browser (`preview_*` tools) if the user asked to see browser work; otherwise drive it headless with a short Playwright WebKit script modeled on `tools/ui-tests/helpers.mjs` (`newPage` records page errors, `dismissModals` closes the welcome and tour, `openTeacherHomework` signs in to Local Preview). Put throwaway scripts in the scratchpad, not the repo.
- Homework screens: use Local Preview (`?demo=1`), which needs no real server and no real student data.

## 3. Drive it the way a teacher would
- Start from where a teacher starts (Present screen or Setup), and click the real buttons, not internal functions.
- Do the main path, then the obvious edge: empty state, a long name, reload the page (data should still be there), and dark mode if you changed CSS.
- If you changed layout: a narrow window (under 900px) and browser zoom.

## 4. Evidence
For each step, capture what you did and what happened: a screenshot or the visible text, plus **zero page errors** in the console. A step with no evidence counts as "Not tested". Keep screenshots in the scratchpad and give the user their full paths when useful.

Never weaken a check to make it pass. If it fails, that's a finding: report it, and fix it under the three-strike rule.

## 5. Clean up
Stop only what you started (by its process ID or task ID, never `killall python3`). Close any preview tab you opened unless the user is using it. Keep the evidence files.

## 6. Report
In "Tested vs. Not tested", list exactly what you ran and saw, and name what you couldn't check (Windows, iPad, live microphone, staging or production, the Mac app if you only used the browser).
