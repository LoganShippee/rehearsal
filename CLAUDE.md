# CLAUDE.md

Single source of truth for Claude Code, Antigravity (`GEMINI.md`), and other agents working in this repo. Treat this file as the **standing rules + command sheet + map**; read only the topic guide under `docs/` that matches your task.

## Standing Rules (Read First — All Agents)

1. **The one job:** Rehearsal's job is to run a calm, reliable, teacher-friendly classroom rehearsal screen and music practice toolkit that works smoothly on school computers (including offline) with zero tech headaches. If a proposed change makes that worse — slower, less reliable, harder to use offline, or more cluttered/confusing — **stop and flag it**, even if the user asked for it.
2. **Wait for "go" on non-trivial work:** Before writing code for any new feature, UI/layout change, desktop shell edit (`native/` or `windows/`), Online Homework data/auth/migration change, or ambiguous request, explain in plain language what you understand the goal is and your planned approach, and **wait for the user's "go."** (Skip the wait for obvious typo/copy fixes, clear single-cause bugs, or when the user already said "go ahead.")
3. **List files before editing & split big scopes:** Before touching files, list every file you plan to create or modify. If the task modifies **more than 3 existing core files** or spans multiple platforms (`web/` + `native/`/`windows/` + `tools/hw-worker/`), stop and propose splitting it into smaller, independently testable steps. *(Creating new modular `web/<feature>.js`/`.css` files plus registering them in `web/index.html`, `web/sw.js`, `README.md`, and `tests/` does not count against modularity.)*
4. **Allowed stack only:** Do not introduce new libraries, frameworks, runtime CDNs, analytics/tracking scripts, build tools, or external services without asking first. Allowed stack:
   - `web/`: plain browser JS (classic `<script>` tags, no framework/bundler), HTML, CSS, and existing vendored offline libs in `web/vendor/`.
   - Desktop shells: Swift + WKWebView (`native/`), C# / .NET 8 + WebView2 + Inno Setup (`windows/`).
   - Online Homework & site: Cloudflare Workers, D1, R2, and Cloudflare Pages (`tools/hw-worker/`, `site/`).
   - Optional OMR tool: Python stdlib + Audiveris CLI (`tools/omr-service/`).
   - Tests: macOS `jsc`, Python stdlib (`tests/`), and Playwright/WebKit (`tools/ui-tests/`).
5. **Three-strike stop rule:** If **three consecutive fix attempts fail**, **STOP** editing. Report: **(a)** a clean revert option, **(b)** what we know vs. don't know (with evidence), and **(c)** a genuinely different approach. Prove the root cause before attempts #2 and #3 — no blind guessing.
6. **Protect live users' data & production:** Never rename persistent IDs/keys (`local.rehearsal.app`, `rehearsal`, `rehearsal-files`, D1/R2 IDs), never overwrite `SESSION_PEPPER` without `PREVIOUS_SESSION_PEPPERS`, never make destructive DB migrations, and always migrate saved teacher/student data forward gracefully. Never deploy to production, run a live DB migration, or run `./release.sh` without explicit user permission — test locally or on staging (`tools/staging.sh`) first.
7. **Save states (rollback points):** Make a local git commit before any risky or multi-file change (`git commit -m "Save: <what's about to change>"` — stage only your files; never sweep in another assistant's uncommitted work), and another once verified. Never push or run `git reset --hard` without asking first.
8. **Honest verification + 3-step manual test:** The user is a non-coder and will not read source code to verify work. After any code change, end your response with:
   - **What changed** (plain English),
   - **Tested vs. Not tested** (state what was actually run vs. not checked — e.g., Windows, iPad, live mic, staging/prod), and
   - **3-step manual test** (exact button/place to click, what "working" looks like, and what would mean it's broken).
   - **Show new features in the Test app by default:** run `./build.sh --test` and point the manual test at the orange **Rehearsal Test** app (own data folder, staging homework server, auto-signs in as the fake staging teacher), unless the change is website-only (`site/`), test-only, or the user asks otherwise.
9. **Keep `README.md` scannable:** After each user-facing feature, tighten or update the relevant bullet in `README.md`'s "What's in it" section instead of bolting on walls of text. Put operational/developer notes in `docs/`.
10. **Show progress as numbered steps:** For work with more than two steps, share a short plain-language checklist ("Progress: 0 of N done" or the app's progress tool) and update it as steps finish. Count only completed steps; no guessed percentages or finish times. Skip for quick answers and one-step fixes.
11. **Offer to hand work to Gemini on the web:** Whenever a sizeable piece of a task could be done from pasted text alone (self-contained new file + test, wording/lesson content, research, second opinion), ask once per task: *"Do you have the web version of Gemini handy? I can give you a prompt for this part to save usage."* Keep app/test runs, multi-file edits, and local debugging here. If yes, save one paste-ready prompt in `~/Rehearsal-Backups/gemini-prompts/` (outside git; never include student/teacher/prod data, secrets, or private scores), suggest Neon for tricky logic and Helium for simpler work, and treat the returned text as an untested draft.

## Repository Map (Read Only What Your Task Touches)

| Area | Read This Guide |
| :--- | :--- |
| App layout, state (`S`/`P`), Present stacking, `native/` & `windows/` shells, OMR corpus, icons | [docs/architecture.md](docs/architecture.md) |
| Online Homework D1/R2 safety, staging, monitoring, visits, LaunchAgents, `./release.sh`, rollback, Browser Scan | [docs/operations.md](docs/operations.md) |
| Regression Reviewer tiers, anti-bloat rules, shared-helper reuse, CSS hygiene, quality skills | [docs/coding-standards.md](docs/coding-standards.md) |
| Calm UI look, color tokens (`--e-*`, `--bg`, `--text`, `--accent`), component patterns | [docs/ui-conventions.md](docs/ui-conventions.md) |
| Scan & Fix (`web/scan-*.js`, `web/scan.css`, `tools/browser-scan/`) working contracts & protected zones | [docs/scan-fix-contract.md](docs/scan-fix-contract.md) |
| User-facing feature list ("What's in it") | [README.md](README.md) |
| Antigravity / Claude Code handoff rules | [GEMINI.md](GEMINI.md) |

## Commands

No package manager, bundler, or Node runtime for `web/`: macOS JavaScriptCore (`jsc`) + Python stdlib run the core tests.

```bash
./build.sh                 # build build/Rehearsal.app (universal Swift + copies web/ + stamps sw.js & runtime-config.js)
./build.sh --install       # build and copy into /Applications
./build.sh --test          # build + install orange "Rehearsal Test.app" (own data folder, port 47831, staging server, no updates)
tests/quick.sh             # fast loop (~1–2s): invariants, architecture/hygiene ratchets, changed JS syntax, targeted tests, check-diff
tests/run.sh               # full test suite (all invariants, architecture ratchets, web/**/*.js syntax, grader, sight, ws, hw-worker, scan, OMR)
tests/check-diff.sh        # audit touched files/sections against HEAD and flag Protected Zones (tests/protected-zones.json)
npm --prefix tools/ui-tests test   # headless WebKit UI tests (~1.5 min)
tools/staging.sh status|all|api|web|seed|reset   # private staging Homework API + Pages (rehearsal-hw-staging; fake data only)
./release.sh --pending     # show changes waiting to ship and time since last release
./release.sh --dry-run     # verify tests, build, zip & signed manifest locally without pushing
./release.sh "Notes"       # publish (only with user permission; --minor / --major / --rollback / --hotfix "why" "Notes")
python3 -m http.server 8765 -d web   # preview browser mode locally (localStorage/IndexedDB)
```

Run one `jsc` test (pass needed modules after `--`, plus the test name) or syntax-check a JS file:
```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/grader-test.js -- web/music.js web/grade.js grader-test
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -e "new Function(readFile('web/app.js')); print('ok')"
```

## Code Organization & Anti-Bloat Rules (Summary)
Full rules live in [docs/coding-standards.md](docs/coding-standards.md) and are enforced automatically by `tests/architecture-test.py` (`tests/architecture-ratchets.json`) and `tests/invariants-test.js`:
- **Stay modular:** new files ≤ 800 lines; legacy monoliths are ratcheted and may only shrink. Put new features in dedicated `web/<feature>.js`/`.css` files registered in `web/index.html` and `web/sw.js`.
- **Search & reuse first:** reuse existing UI components (`docs/ui-conventions.md`, `web/icons.js`, `web/notation-glyphs.js`), music/audio primitives, and `loadOnce`/`loadInOrder` (`web/load.js`). Do not duplicate shared helpers (`esc`, `toast`, `clamp`, `uid`, `pad`) or add `!important`.
- **Two-tier Regression Reviewer:** skip during fast comment loops (`tests/quick.sh`); run automatically for Protected Zones, `tools/hw-worker/` auth/DB, `native/`/`windows/`, or broad refactors; ask first on isolated low-risk UI/multi-file changes.
- **Delete dead code immediately** and keep demo/debug scaffolding off the classroom startup path.

## Release Cadence & Data Safety Non-Negotiables
Full operational playbooks live in [docs/operations.md](docs/operations.md):
- **Release cadence:** never run `./release.sh` unasked. Commit finished work, show `./release.sh --pending`, and ask. Ship at most ~once/day, ideally after 4pm weekdays, after `./release.sh --dry-run` and a check in `build/Rehearsal.app`.
- **D1 & student codes:** snapshot with `tools/hw-worker/backup-d1.sh` before any migration; append-only migrations only; never rotate `SESSION_PEPPER` without `PREVIOUS_SESSION_PEPPERS`; never alter `database_id` or `bucket_name`.
- **Browser Scan & Fix:** keep `const BROWSER_SCAN_ENABLED = true;` (or `false;`) in `web/dock.js` intact and keep `readScan`/`joinPages`/`placeWords`/`picturePdf` backward-compatible for installed Mac apps.

## Conventions & Multi-Agent Handoff
- Keep copy plain, short, teacher-friendly, and emoji-free; one primary button per view ([docs/ui-conventions.md](docs/ui-conventions.md)).
- Check `git status` and `git log -n 5 --oneline` before editing so Antigravity and Claude Code never step on each other's work; write clear commit messages and keep `CLAUDE.md` / `docs/` in sync when commands or architecture change ([GEMINI.md](GEMINI.md)).
