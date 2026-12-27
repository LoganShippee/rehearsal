# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Standing Rules (Read First — All Agents)

1. **The one job:** Rehearsal's job is to run a calm, reliable, teacher-friendly classroom rehearsal screen and music practice toolkit that works smoothly on school computers (including offline) with zero tech headaches. If a proposed change makes that worse — slower, less reliable, harder to use offline, or more cluttered/confusing — **stop and flag it**, even if the user asked for it.
2. **Wait for "go" on non-trivial work:** Before writing code for any new feature, UI/layout change, desktop shell edit (`native/` or `windows/`), Online Homework data/auth/migration change, or ambiguous request, explain in plain language what you understand the goal is and your planned approach, and **wait for the user's "go."** (Skip the wait for obvious typo/copy fixes, clear single-cause bugs, or when the user already said "go ahead.")
3. **List files before editing & split big scopes:** Before touching files, list every file you plan to create or modify. If the task modifies **more than 3 existing core files** or spans multiple platforms (e.g., `web/` + `native/`/`windows/` + `tools/hw-worker/`), stop and propose splitting it into smaller, independently testable steps. *(Creating new modular `web/<feature>.js`/`.css` files plus registering them in `web/index.html`, `web/sw.js`, `README.md`, and `tests/` does not count against modularity.)*
4. **Allowed stack only:** Do not introduce new libraries, frameworks, runtime CDNs, analytics/tracking scripts, build tools, or external services without asking first. This project uses only:
   - `web/`: plain browser JS (classic `<script>` tags, no framework/bundler), HTML, CSS, and existing vendored offline libs in `web/vendor/`.
   - Desktop shells: Swift + WKWebView (`native/`), C# / .NET 8 + WebView2 + Inno Setup (`windows/`).
   - Online Homework & site: Cloudflare Workers, D1, R2, and Cloudflare Pages (`tools/hw-worker/`, `site/`).
   - Optional OMR tool: Python stdlib + Audiveris CLI (`tools/omr-service/`).
   - Tests: macOS `jsc`, Python (`tests/`), and Playwright/WebKit (`tools/ui-tests/`).
5. **Three-strike stop rule:** If **three consecutive fix attempts fail**, **STOP** editing. Report: **(a)** a clean revert option, **(b)** what we know vs. don't know (with evidence), and **(c)** a genuinely different approach. Prove the root cause before attempts #2 and #3 — no blind guessing.
6. **Protect live users' data & production:** Never rename persistent IDs/keys, never make destructive DB migrations, and always migrate existing saved teacher/student data forward gracefully. Never deploy to production, run a live DB migration, or run `./release.sh` without the user's explicit permission — test locally or on staging (`tools/staging.sh`) first.
7. **Save states (rollback points):** Make a local git commit before any risky or multi-file change (`git commit -m "Save: <what's about to change>"` — stage only your files; never sweep in another assistant's uncommitted work), and another once verified. Never push or run `git reset --hard` without asking the user first.
8. **Honest verification + 3-step manual test:** The user is a non-coder and will not read source code to verify work. After any code change, end your response with:
   - **What changed** (plain English),
   - **Tested vs. Not tested** (explicitly state what was actually run/checked vs. not checked — e.g., Windows, iPad, live mic, staging/prod), and
   - **3-step manual test** the user can run in the browser or Mac app (exact place/button to click, what "working" looks like, and what would mean it's broken).
   - **Show new features in the Test app by default:** run `./build.sh --test` and point the manual test at the orange **Rehearsal Test** app (own data folder, staging homework server, signs in to Online Homework by itself as the fake staging teacher), not the real Rehearsal app or a bare browser tab, unless the change is website-only (`site/`) or the user asks otherwise.
9. **Keep `README.md` scannable:** After each user-facing feature, update `README.md`'s "What's in it" section for someone reading it 3 months from now — **edit or tighten** the relevant bullet rather than bolting on long walls of text. Put operational/developer notes ("how to deploy, rotate secrets, or fix this in 3 months") in `CLAUDE.md` or `docs/`.
10. **Show progress as numbered steps:** For any work with more than two steps, tell the user the plan up front as a short plain-language checklist headed "Progress: 0 of N done". Show the updated list each time a step finishes, marking the one being worked on, and say so if steps are added or dropped. Count only finished, checked steps: no guessed percentages or finish times. Use the app's own progress list or message-the-user tool if there is one, since text written between tool calls may not reach the user. Skip it for quick answers and one-step fixes. Subagents report to the agent that started them instead.
11. **Offer to hand work to Gemini on the web:** Whenever a sizeable piece of a task could be done from pasted text alone, ask the user before starting it: "Do you have the web version of Gemini handy? I can give you a prompt for this part to save usage." Ask once per task, and keep working on the other parts meanwhile.
   - **Good fits:** a new self-contained file and its test, wording or lesson content, research, a second opinion on a plan or pasted code. **Keep here:** anything that needs to run the app or tests, edits across existing files, debugging on this Mac, and small jobs that are quicker to do than to hand off.
   - **If yes:** save one paste-ready prompt in `~/Rehearsal-Backups/gemini-prompts/` (outside git) and link it. Include the goal, the rules, every bit of code it needs and the exact answer format, since it can't see the project. Suggest Neon for tricky logic and Helium for simpler work.
   - **Never include** student or teacher data, production data, passwords or keys, or private scores.
   - **When the answer comes back:** treat it as an untested draft. Read it, run the tests and fix it before using it. If the user says no or doesn't have it, do the work here or with a cheaper Claude model.

## What this is

Rehearsal is a classroom-display and music-rehearsal app for teachers. It ships three ways from the same `web/` folder:
- **Mac app**: a small Swift shell (`native/`) that serves `web/` from a loopback HTTP server and shows it in WKWebView windows.
- **Windows app**: a C# / .NET 8 + WebView2 shell (`windows/`) built on `windows-latest` via `.github/workflows/build-windows.yml`, with a per-user Inno Setup installer (`windows/installer.iss`).
- **Web version**: the same `web/` folder published to GitHub Pages; it runs in any browser, offline via `web/sw.js`.

Everything uses the Rehearsal name: bundle ID `local.rehearsal.app`, data folder `~/Library/Application Support/Rehearsal/` (with one-time startup migration from the legacy data folder in `native/updater.swift`), the executable, the Info.plist update keys (`RehearsalUpdateRepo`/`RehearsalUpdateKey`), window frame names (`RehearsalMain`, `RehearsalPresent`, `RehearsalDrive`), and the browser's localStorage key `rehearsal`.

### Online Homework Data Safety (Cloudflare D1 & Student Codes)
Production Online Homework data lives in Cloudflare D1 (`rehearsal-hw`, `database_id = 795b1819-c643-4e3a-9cd5-682fc874a37e`) and R2 (`rehearsal-hw-media`). Keep teacher rosters and student sign-in codes safe across every update:
- **Never overwrite `SESSION_PEPPER` blindly.** Student code lookups (`code_lookup` in D1) are HMAC-keyed with `SESSION_PEPPER`. Before rotating `SESSION_PEPPER`, set `PREVIOUS_SESSION_PEPPERS` (comma-separated old peppers) so existing student codes keep working and auto-reindex to the new pepper on login.
- **Append-only schema changes only.** Never drop/truncate tables or edit `tools/hw-worker/migrations/0001_initial.sql`. Add new additive migrations (`0002_*.sql`, etc.) in `tools/hw-worker/migrations/` and apply with `wrangler d1 migrations apply`.
- **Snapshot D1 before any migration.** Run `tools/hw-worker/backup-d1.sh` first to export the remote database to `~/Rehearsal-Backups/d1/` (strictly outside git). Cloudflare D1 also provides 30-day Time Travel (`wrangler d1 time-travel info rehearsal-hw`).
- **Never alter `database_id` or `bucket_name`** in `tools/hw-worker/wrangler.toml` (guarded by `homework-data-integrity` in `tests/protected-zones.json`).

## Commands

There is no package manager, bundler or Node: the web code is plain browser JavaScript, and macOS's built-in JavaScriptCore runs the tests.

```bash
./build.sh                 # build build/Rehearsal.app (universal: compiles native/*.swift with swiftc, copies web/, stamps sw.js)
./build.sh --install       # build and copy into /Applications
./build.sh --test          # build + install the orange "Rehearsal Test.app" from the working tree: own data folder (~/Library/Application Support/Rehearsal Test), port 47831, no updates, staging homework server
tests/quick.sh             # fast smart loop (~1–2s): invariants, changed JS syntax, only tests for changed areas (skips OMR/Scan & Fix/worksheets unless touched), check-diff
tests/run.sh               # full test suite (all JS syntax, invariants, grader, sight, worksheets, hw-worker, scan, OMR)
tests/check-diff.sh        # audit every touched file/section and fail if a Protected Zone changed unapproved
npm --prefix tools/ui-tests test   # headless WebKit UI tests (~1.5 min): boot, Text editor, window isolation, student homework & embeds, every ＋ Open item, Annotate, teacher Homework (Local Preview), stand-alone pages, Getting-started checklist + Local Preview worksheets, turned-in counts and homework links, Scan & Fix matching pages
./release.sh --dry-run     # run tests, check-diff, build, zip & sign manifest locally without pushing
./release.sh "Notes"       # publish to everyone (auto-resumes unfinished tags, verifies live release); --minor / --major
./release.sh --rollback    # put the previous release back on the web and make it Latest (no build)
./release.sh --pending     # what's waiting to ship and how long since the last release
./release.sh --hotfix "why" "Notes"   # release within 20h of the last one (only for something broken now)
```

### Staging and monitoring (Online Homework)
- `tools/staging.sh all|api|web|seed|reset|status`: a private test copy of the homework server and website with its **own** D1 (`rehearsal-hw-staging`) and R2 bucket, fake data only, pinned to `tools/hw-worker/wrangler.staging.toml` (never `wrangler.toml`). Server: `https://rehearsal-hw-staging.logan-shippee.workers.dev`; site: `https://rehearsal-staging.pages.dev` (shows a STAGING banner; DEV_MODE is on so teacher sign-in shows the 6-digit code). Try migrations and homework features there before the real deploy.
- `tools/monitor/run.sh`: read-only local dashboard (http://127.0.0.1:8790) for live and staging health, usage counts, database size, downloads, plus usage cards from `tools/monitor/analytics.py` (30-day trend charts, sign-up funnel, website visits by page and source, student tool use). Students are counts only. Teachers appear by email and name in a per-teacher table (with their beta code label and activity counts); beta codes show only their last 4 characters.
- `tools/metrics.sh` and the local `usage-metrics` skill answer usage questions with counts only.
- **Website visits** are counted on the server, never with a script or cookie (the site promises schools "no analytics or tracking scripts"): `site/_worker.js` sends only page, link source and day to `POST api.rehearsalmusic.com/api/visit` (`tools/hw-worker/src/visits.js`, table `visit_counts`, migration 0011), guarded by the shared `VISIT_KEY` secret set on both `rehearsal-hw` and `rehearsal-site`; without it, counting is off. Promo short links (`rehearsalmusic.com/yt`, `/tiktok`, `/ig`, `/fb`, `/reddit`) land on the homepage tagged with their source. Bots, link previews, `*.pages.dev` previews and addresses that aren't real pages (those get `site/404.html` with a 404 status) aren't counted; the older "/other" rows were mostly scanner bots. app.rehearsalmusic.com itself isn't counted.
- `tools/scheduled/install.sh alerts|backup|all|status` (`--uninstall` to remove) sets up LaunchAgents on this Mac, logging to `~/Library/Logs/Rehearsal/`:
  - **backup** (`local.rehearsal.d1-backup`): Mondays 7:30am, runs `tools/hw-worker/backup-d1.sh` into `~/Rehearsal-Backups/d1/weekly/` and prunes that folder to 8 weeks (always keeping the newest 8); hand-made pre-migration snapshots in `d1/` are never pruned. It shows a Mac notification if the backup fails.
  - **alerts** (`local.rehearsal.alerts`): every 15 minutes, Mon–Fri 7am–4pm, `alert-check.sh` checks `api.rehearsalmusic.com/api/health` and that `app.rehearsalmusic.com/version.json` matches the latest GitHub release. It notifies once per problem (after two checks in a row) and once when fixed; state is in `~/.rehearsal/alert-state`. `alert-check.sh --now` runs it right away.
- The homework server has Workers Logs on (`[observability]` in both wrangler configs) for its own `console.error` lines only; per-request logs stay off because they would record sign-in tokens. Never log names, emails or student codes.

### Guarding against accidental regressions & unrelated edits (mandatory)
1. **Two-tier smart regression & review (avoid slowing down comment loops):**
   - **Fast smart loop (while iterating / addressing user comments / small edits):** run `tests/quick.sh` (~1–2s; checks invariants, changed JS syntax, `tests/check-diff.sh`, and **only** the test suites for changed files — skips untouched subsystems like Scan & Fix / OMR) and **skip** the Reviewer Agent.
   - **Independent Regression & UI Reviewer Agent (`.claude/agents/regression-reviewer.md` / `.agents/agents/regression-reviewer.md`):**
     - **Run automatically** when `tests/check-diff.sh` flags a Protected Zone, or when changes touch Online Homework auth/DB/migrations (`tools/hw-worker/`), desktop shells (`native/` or `windows/`), or a broad refactor.
     - **Check with the user first** when wrapping up a low-risk or isolated UI/multi-file change where a full reviewer pass may seem unnecessary (ask: *"Want a Regression Reviewer pass, or skip it?"*).
     - **Skip** during back-and-forth comment tweaks, copy-only fixes, and docs-only edits.
     - The reviewer must stay scoped to `git diff` (don't audit or re-test untouched subsystems like Scan & Fix / OMR).
2. **Do not touch unrelated code** — only edit files/sections directly required to fulfill the user's request or fix the reported bug. Never mutate source files through shell redirection (`sed -i`, `python -c`, `>`).
3. **Run `tests/run.sh` before committing a finished feature** — runs `tests/invariants-test.js` (syntax-checks all `web/*.js`, checks `index.html` ↔ `sw.js` parity, anti-bloat file-size ratchets, and zoom/scrolling, stacking z-index, persistent ID, and iPad shell contracts), `tests/edit-guard-test.py`, and all music/homework/OMR suites. (Use `tests/quick.sh` during active iteration; `./release.sh` always runs full `tests/run.sh` automatically.)
4. **Run `tests/check-diff.sh` before every commit** — audits every changed file and feature section against `HEAD` and flags any touched Protected Zone (`tests/protected-zones.json`) so the Reviewer Agent verifies no regression occurred.
5. **Quality skills (`.claude/skills/` and `.agents/skills/`, keep both copies identical):** `grill-me` settles a big or unclear request with the user before planning. `verify-rehearsal` runs the real app as proof for "Tested vs. Not tested". `ui-calm-check` checks any UI change against `docs/ui-conventions.md`. `deslop` cleans up the change before its commit. The user asks for these two by name: `deep-review` (a harsh quality review) and `architecture-scan` (ranked refactor ideas, read-only).
6. **Keep new features modular** — when building large new features (e.g., paid features), put new code in dedicated `web/*.js` / `web/*.css` files (and register them in `web/index.html` and `web/sw.js`) instead of weaving large blocks into fragile sections of `web/app.js` or `web/styles.css`.

### Code Organization & Anti-Bloat Rules
Follow these rules on every feature and refactor (for both Antigravity and Claude Code) to keep the codebase lean and consistent:
- **Modular boundaries & function size:** Don't add large blocks (>150 lines) to `web/app.js`, `web/styles.css`, or `tools/omr-service/server.py`. Put new tools/subsystems in their own `web/<feature>.js` + `web/<feature>.css` files, keep functions under ~120 lines where practical, and replace repetitive `if/else if` chains with data tables.
- **Look for existing UI and content before building anything new (mandatory, every agent):** before writing a new button, popover, list, form, card, chart, icon, music symbol, wording or help text, search the repo for something that already does the job (`docs/ui-conventions.md`, `web/styles.css` / `web/ws.css` tokens and classes, `web/icons.js`, `web/ws-*.js` helpers, `web/notation-glyphs.js` for note heads, flags and rests, `web/ws-diagrams.js`, the staff renderer `WS.draw`, existing lesson and starter text). Reuse it as is, or repurpose it with a small change, so the app keeps one standard look. Only build new when nothing fits, and say in your summary what you searched and why nothing could be reused. If a new piece could serve other screens, put it in a shared file (like `notation-glyphs.js`) rather than inside one feature.
- **Reuse shared primitives (no copy-paste across files):**
  - Reuse existing audio/click/pitch/solfege/latency helpers (`web/sight.js`, `web/music.js`, `web/grade.js`) instead of re-declaring them in games, `score.js`, or `tools.js`.
  - Load scripts and style sheets on first use with `loadOnce(src)` / `loadInOrder([...])` from `web/load.js` (on every page that lazy-loads; it skips files already on the page). Never write another `createElement('script')` loader.
  - Share popover/modal lifecycle helpers, HTTP/API fetch+auth wrappers (`hw-*`, `scan-client.js`), and D1/R2 ownership helpers (`tools/hw-worker/src/`) instead of repeating boilerplate per endpoint or UI widget.
- **CSS hygiene:** Use existing `:root` tokens (`--e-*`, `--bg`, `--text`, `--accent` — see `docs/ui-conventions.md`) rather than hardcoded hex colors that force manual dark-mode override blocks. Avoid `!important` and never inject large CSS-in-JS blocks from `.js` files.
- **Keep demo & debug scaffolding off the hot path:** Local preview/demo backends (`?demo=1`) and live tuning/debug drawers belong in separate, lazy-loaded files rather than inline in production bundles.
- **Delete dead code in the same commit:** Whenever you stub out, rename, or replace a feature, remove its dead `A[...]` actions, native bridge commands (`native/*.swift` & `windows/*.cs`), unused CSS selectors, dead worker routes, and unreferenced image assets immediately.
- **One source of truth for static pages:** Keep shared legal/IT pages (`privacy*.html`, `it-whitelisting.html`) and `site/` chrome synced from a single source rather than hand-editing divergent copies.

Run a single test (each test gets the modules it needs passed after `--`, plus its own name):
```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/grader-test.js -- web/music.js web/grade.js grader-test
```
(the others are `grader-test2` and `tap-test`, run the same way).

Syntax-check a JS file (there is no linter):
```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -e "new Function(readFile('web/app.js')); print('ok')"
```

Try the web version locally (browser mode: no token, so data goes to localStorage/IndexedDB): `python3 -m http.server 8765 -d web` (also in `.claude/launch.json` as `web`).

### Scan & Fix score collection

For local OMR work, start with `~/Rehearsal-Backups/scan-practice/CATALOG.md`. This collection is shared across checkouts on this Mac and lives outside Git. On another machine, extract `scan-practice.zip` under `~/Rehearsal-Backups/` first. Treat the originals and reference scores as read-only. Run experiments on copies and keep related arrangements in the same evaluation split. See each source index for licensing and reference coverage.

## Architecture

### Web side (`web/`)
Classic `<script>` files loaded in order by `index.html` (load → icons → vexflow → sight → music → grade → pdf.js → pdfview → app → score). They share globals; there are no modules. A function defined in a later file can be *called* from an earlier one at runtime, but not at load time. Third-party code is vendored in `web/vendor/` (VexFlow, OpenSheetMusicDisplay, PDF.js, piano samples) for offline use.

- `app.js`: almost everything (data, schedule, Present screen, toolbar, windows, widgets, annotation, editor, actions). It's split into sections by `// ====… <name>` banner comments; grep the banners to navigate.
- `sight.js`: sight-reading generator, VexFlow notation and playback.
- `score.js`: score practice (OSMD rendering, piano playback, loops).
- `score-verses.js`: Score Practice's Verse list. Deliberately not loaded on `hw.html`, so assigned scores keep their play order and grading.
- `scan-page-layout.js`, `scan-page-fit.js`: Scan & Fix's matching pages. The first makes the score renderer use the scan's own lines and heights; the second sizes, zooms and scrolls both pages together without redrawing the score.
- `scan-model.js`, `scan-flags.js`, `scan-client.js`, `scan-ui.js`, `scan.css`: Scan & Fix (MusicXML/`.mxl` editable model, consistency flagging + save gate, HTTP client for `tools/omr-service/`, split review UI).
- `tools/omr-service/`: standalone Python stdlib HTTP wrapper around the Audiveris 5.x CLI subprocess (AGPL v3 isolated).
- `music.js`: Tuner/drone and Metronome windows.
- `grade.js`: grading sung/clapped/tapped performance (pitch/onset detection). This is what the tests cover.
- `pdfview.js`: PDF viewer, including per-file PDF annotations and the "save annotated copy" PDF writer.

**State.** `S` is the persisted document: classes, templates (bell schedules), events, settings, files metadata, windows, etc. It's loaded by `loadData()`, upgraded by `migrate()`, and saved by `save()` (debounced). In the Mac app it goes to `POST /api/data`; in a browser, to localStorage. When adding a new top-level field, default it where it's used (`S.x ||= …`) or in `migrate()`. `P` is in-memory Present-screen state and is never saved. A few per-device settings (music volume, metronome volume, playhead delay) live in localStorage, not `S`.

**Rendering.** There is no framework. HTML is built with template strings (always `esc()` user text) and assigned with `innerHTML`. `tick()` runs about 4× a second on the Present screen. To avoid rebuilding (and killing iframes, focus or scroll), each region compares a signature key before re-rendering: `P.sideKey`, `P.stageKey`, `P.layoutKey`, `WIN.sig`. To force a refresh after changing data, clear the relevant key (`P.sideKey = ''`) rather than calling render directly. Widgets in windows/tabs (`.wg-host[data-wg]`: cal, prog, rec, yt) re-render via `refreshWidgets(kind)` / `refreshWidgetsKeep(kind)`, which keep scroll and focus.

**Events.** These go through global delegation. `data-action="x"` on click runs `A['x'](el, e)`. `data-action-change` and `data-action-input` map to the `CHANGE` and `INPUT` tables. `data-bind="classes.0.name"` writes the value into `S` by path. Widgets and tools often have their own `onclick` with their own data attributes (`data-pg`, `data-yt`, `data-sr`, `data-mu`, `data-pdf`, …).

**Stacking on the Present screen** has bitten before. `.p-head` (which holds the toolbar, `.p-dock`) is `z-index: 50`. The annotation layer `.ink` is `z-index: 20` and is its own stacking context, so nothing inside it can rise above the header. Floating windows (`.p-wins`) sit at 6. The floating drawing bar is therefore moved out of `#ink` onto `#present` (see `placeInkBar`). While Annotate is on, the drawing canvas steps aside (`pointer-events: none`) over anything matching `INK_UI`, so buttons stay clickable.

### Native side (`native/`)
- `main.swift`: `LocalServer` (loopback HTTP; `/api/*` and `/files/*` require the per-launch token passed to the page as `?t=`), the app delegate, and the JS ↔ Swift bridge. The page calls `native(cmd, data)`, which becomes `window.webkit.messageHandlers.native`, and that is handled in a `switch cmd`. Swift calls back into the page through `window.__…` functions. API routes: data load/save, backups, file store/delete, MuseScore→MusicXML conversion (`/api/convert`), YouTube search scraping (`/api/ytsearch`).
- `webwindows.swift`: "Full browser" windows. Real WKWebViews sit *under* the transparent page, and the page cuts holes for them (`syncNative()` / `cutHoles()` in app.js send rectangles, z-order and blockers).
- `appmirror.swift`: live mirror of another app's window (ScreenCaptureKit) with input passthrough.
- `updater.swift`: signed GitHub-release updates (below). `drive.swift`, `bookmarks.swift`, `presentwindow.swift`: Google Drive window, Chrome bookmark import, and cover-the-screen "full screen".

`IS_NATIVE` / `HAS_SERVER` in app.js tell the two modes apart. Mac-only features (other apps' windows, MuseScore files, Drive, YouTube search, dated backups) must degrade gracefully in the browser.

### Releases and updates
`release.sh` refuses to start if `git status` shows any uncommitted or untracked file (commit your own work first; never sweep in another assistant's), checks that node and wrangler are there, runs the tests, bumps `release/VERSION`, commits only the version files, tags, pushes immediately so `.github/workflows/build-windows.yml` builds Windows (`Rehearsal-Windows.zip` and `Rehearsal-Setup.exe`) in parallel while `./build.sh` builds Mac locally, downloads the Windows artifacts, zips the Mac app and `web/`, writes and signs `latest.json` (with `native`/`app`, `nativeWin`/`appWin`, and `web`, signed using `~/.rehearsal/release-key`; public key in `release/public-key.txt`), publishes `web/` to the `gh-pages` branch and Cloudflare Pages (`rehearsal-app`, app.rehearsalmusic.com, retried once), waits until `https://app.rehearsalmusic.com/version.json` reports the new version, and creates the GitHub release. If any web step fails it prints a loud banner and exits non-zero at the end. It bumps `release/NATIVE` when `native/`, `build.sh`, or `icon/AppIcon.icns` changed, and bumps `release/NATIVE_WIN` when `windows/` or `web/favicon.ico` changed. Installed apps download web-only releases quietly; a platform's NATIVE bump makes that platform prompt "Install and reopen". So anything that must be inside the .app bundle needs that path added to the diff check in `release.sh`.

**Release cadence (both assistants):** never run `./release.sh` on your own after a fix. Commit finished work, then when a few changes or one notable fix are waiting, show the user `./release.sh --pending` and ask whether to release. Releases go out at most about once a day, ideally after school hours (after 4pm on weekdays) so no teacher gets an update prompt mid-class, after `./release.sh --dry-run` and a quick check in the built `build/Rehearsal.app`. `release.sh` enforces this: it refuses a new release within 20 hours of the last one unless given `--hotfix "what's broken"`, which is only for something that is broken for teachers right now. Re-running it to finish a release that stopped partway (no new commits since its tag) is never held back.

**Rollback:** `./release.sh --rollback` (add `--yes` to skip the prompt) builds nothing. It takes the release before the current "Latest", checks that release's signed `latest.json` and its `web.zip` checksum, publishes that web folder again to gh-pages and Cloudflare Pages, and marks that release "Latest" on GitHub, so new downloads and apps that haven't updated yet get it. Apps that already installed the bad version never move to a lower version, so ship a fixed release to reach them. The bad release stays on GitHub (not deleted).

`web/sw.js` is network-first. New static files the web version needs offline must be added to its `FILES` list.

**Scan & Fix in the browser** is switched by `BROWSER_SCAN_ENABLED` in `web/dock.js` (on, with the user's OK given 2026-12-23; set it to `false` and release to take it away again). While it is on, `release.sh` adds the music reader (`scan-runtime/`, about 220 MB) to app.rehearsalmusic.com only, never to the Mac/Windows downloads or the GitHub Pages mirror. The Mac app shows the same Scan & Fix and loads that live reader (`SCANS_IN_PAGE` in `web/dock.js`; hidden on Windows until tried there), so **the live reader must keep working with the app versions still out there**: don't rename or change what `readScan`, `joinPages`, `placeWords` and `picturePdf` take or return. `window.SCAN_READER_SITE` points a test at another copy. Always time a scan through a real Cloudflare address before releasing reader changes (`wrangler pages deploy FOLDER --project-name=rehearsal-staging --branch=scan-test`): until v1.4.76 Cloudflare double-zipped the graphics-chip file, so every live scan silently used the slowest mode while local tests were fast. The reader shares staves among up to 2 extra workers (`helperCount` in `tools/browser-scan/reader.js`, `tools/browser-scan/homr/helpers.ts`); iPads and computers under 8 GB get none. `tools/browser-scan/add-runtime.sh` builds the reader once per version from `~/Rehearsal-Backups/browser-scan-test` (`vendor/`, `models/`) and keeps it in `~/Rehearsal-Backups/scan-runtime/`. For a trial copy with it on: `tools/browser-scan/stage.sh web NEW_FOLDER`.

### Icon
`icon/source-1024.png` is the artwork. `icon/fromimage.swift` renders the macOS rounded-square iconset from it (command in README). The web icons and favicon are the IconKitchen outputs in `web/`. `icon/makeicon.swift` holds older, unused designs.

## Conventions
- User-facing text is for teachers: plain language, short, no jargon. Comments explain *why*, in the same plain style as the existing code.
- **Limit visual busyness & skip emojis:** keep new UI calm — one primary button per view, plain text instead of emojis, colored pills only for exceptions needing attention (see `docs/ui-conventions.md`).
- See `docs/ui-conventions.md` for Rehearsal's UI, theming, layout, and component conventions.
- See `docs/scan-fix-contract.md` before editing Scan & Fix (`web/scan-*.js`, `web/scan.css`, `tools/browser-scan/`) for working behaviors, protected zones, and tests that must never break.
- The README's "What's in it" section doubles as the feature reference. Update it when adding or changing a feature (keep bullets concise and scannable — see Standing Rule 9).

## Working with Antigravity (`GEMINI.md`)
- Antigravity (Gemini) also works in this repository and follows `GEMINI.md`, which treats this file (`CLAUDE.md`) as the single source of truth for commands, architecture, and conventions.
- Check `git status` and `git log -n 5 --oneline` before making edits so neither assistant clobbers the other's uncommitted work, and use clear commit messages for handoffs.
- Keep `CLAUDE.md` up to date when changing commands, architecture, or release checks so both assistants stay in sync.
