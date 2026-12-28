# Rehearsal Coding Standards & Regression Guardrails

## Guarding Against Accidental Regressions & Unrelated Edits (Mandatory)

1. **Two-tier smart regression & review (avoid slowing down comment loops):**
   - **Fast smart loop (while iterating / addressing user comments / small edits):** run `tests/quick.sh` (~1–2s; checks invariants, architecture/hygiene ratchets, changed JS syntax, `tests/check-diff.sh`, and **only** test suites for changed files) and **skip** the Reviewer Agent.
   - **Independent Regression & UI Reviewer Agent** (`.claude/agents/regression-reviewer.md` / `.agents/agents/regression-reviewer.md` / `.opencode/agents/regression-reviewer.md` — keep copies in sync, scoped strictly to `git diff`):
     - **Run automatically** when `tests/check-diff.sh` flags a Protected Zone, or when changes touch Online Homework auth/DB/migrations (`tools/hw-worker/`), desktop shells (`native/` or `windows/`), or a broad refactor.
     - **Check with the user first** when wrapping up a low-risk or isolated UI/multi-file change where a full pass seems unnecessary (*"Want a Regression Reviewer pass, or skip it?"*).
     - **Skip** during back-and-forth comment tweaks, copy-only fixes, and docs-only edits.
     - Keep the reviewer scoped strictly to `git diff` (do not audit or re-test untouched subsystems like Scan & Fix / OMR).
2. **Do not touch unrelated code:** only edit files/sections directly required for the user's request or bug fix. Never mutate source files through shell redirection (`sed -i`, `python -c`, `>`).
3. **Run `tests/run.sh` before committing finished work:** runs `tests/invariants-test.js`, `tests/architecture-test.py` (all-file offline cache parity, PDF safety, zero dangerous sinks, universal file-size/CSS `!important`/duplicate-helper/`innerHTML` ratchets), `tests/bridge-contract-test.py`, `tools/sync-sw.py --check`, `tools/lint/check.py` (dev-only Biome + TypeScript `checkJs` spell-checker for typos, undeclared symbols, duplicate keys, and broken imports — never shipped in builds; install locally via `npm --prefix tools/lint install`), all `web/**/*.js` syntax checks, `tests/edit-guard-test.py`, and all music/homework/scan/OMR suites.
4. **Run `tests/check-diff.sh` before every commit:** audits every changed file and section against `HEAD` and flags touched Protected Zones (`tests/protected-zones.json`).
5. **Quality skills** (`.claude/skills/` and `.agents/skills/`, keep both copies identical):
   - `grill-me`: settles a big or unclear request before planning.
   - `verify-rehearsal`: runs the real app as proof for "Tested vs. Not tested".
   - `ui-calm-check`: checks any UI change against `docs/ui-conventions.md`.
   - `deslop`: cleans AI clutter out of the diff before committing.
   - User-invoked by name: `deep-review` (harsh quality review) and `architecture-scan` (ranked refactor ideas, read-only).
6. **Keep new features modular:** put new features in dedicated `web/<feature>.js` / `web/<feature>.css` files (registered in `web/index.html` and `web/sw.js`) instead of weaving large blocks into `web/app.js`, `web/styles.css`, or legacy monoliths.

## Code Organization & Anti-Bloat Rules
Apply these rules on every feature and refactor (both Antigravity and Claude Code):

- **Modular boundaries & function size:** New files are capped at **800 lines** (`tests/architecture-ratchets.json`), and legacy files over 800 lines are ratcheted so they can only shrink. Never add large blocks (>150 lines) to `web/app.js`, `web/styles.css`, `web/scan-ui.js`, `web/scan-model.js`, `web/hw-teacher.js`, or `tools/omr-service/server.py`. Keep functions under ~120 lines where practical and replace repetitive `if/else if` chains with data/lookup tables.
- **Look for existing UI and content before building anything new (mandatory, every agent):** Before writing a new button, popover, list, form, card, chart, icon, music symbol, wording, or help text, search the repo for something that already does the job (`docs/ui-conventions.md`, `web/styles.css` / `web/ws.css` tokens and classes, `web/icons.js`, `web/ws-*.js` helpers, `web/notation-glyphs.js`, `web/ws-diagrams.js`, `WS.draw`, existing lesson/starter text). Reuse or lightly adapt it so the app keeps one calm look. Only build new when nothing fits, and state in your summary what you searched and why nothing fit. Place reusable pieces in a shared file rather than inside one feature.
- **Reuse shared primitives (no copy-paste across files):**
  - Reuse existing audio/click/pitch/solfege/latency helpers (`web/sight.js`, `web/music.js`, `web/grade.js`) instead of re-declaring them in games, `score.js`, or `tools.js`.
  - Load scripts and stylesheets on first use with `loadOnce(src)` / `loadInOrder([...])` from `web/load.js`. Never write another `createElement('script')` loader (enforced by `tests/architecture-test.py`).
  - Do not redefine shared helpers (`esc`, `escHtml`, `toast`, `showToast`, `clamp`, `uid`, `pad` — guarded by `tests/architecture-test.py`).
  - Share popover/modal lifecycle helpers, HTTP/API fetch+auth wrappers (`hw-*`, `scan-client.js`), and D1/R2 ownership helpers (`tools/hw-worker/src/`) instead of repeating boilerplate.
- **CSS hygiene:** Use existing `:root` tokens (`--e-*`, `--bg`, `--text`, `--accent` — see `docs/ui-conventions.md`) instead of hardcoded hex colors that force manual dark-mode overrides. Do not add `!important` (ratcheted by `tests/architecture-test.py`) and never inject large CSS-in-JS blocks from `.js` files.
- **Keep demo & debug scaffolding off the hot path:** Local preview/demo backends (`?demo=1`) and live tuning/debug drawers belong in separate, lazy-loaded files rather than inline in classroom startup bundles.
- **Delete dead code in the same commit:** Whenever you stub out, rename, or replace a feature, remove its dead `A[...]` actions, native bridge commands (`native/*.swift` & `windows/*.cs`), unused CSS selectors, dead worker routes, stale `sw.js` entries, and unreferenced assets immediately.
- **One source of truth for static pages:** Keep shared legal/IT pages (`privacy*.html`, `it-whitelisting.html`) and `site/` chrome synced from a single source (verified by `tests/invariants-test.js`).

## Copy & UI Conventions
- User-facing text is for teachers: plain language, short, zero jargon. Comments explain *why*, in the same plain style as the existing code.
- **Limit visual busyness & skip emojis:** keep UI calm — one primary button per view, plain text instead of emojis, colored pills only for exceptions needing attention (see `docs/ui-conventions.md`).
- See `docs/scan-fix-contract.md` before editing Scan & Fix (`web/scan-*.js`, `web/scan.css`, `tools/browser-scan/`).
- Keep `README.md`'s "What's in it" section concise and scannable when adding or changing user-facing features (Standing Rule 9).
