# Rehearsal Architecture

Rehearsal is a classroom-display and music-rehearsal app for teachers. It ships three ways from the same `web/` folder:
- **Mac app**: a small Swift shell (`native/`) that serves `web/` from a loopback HTTP server and shows it in WKWebView windows.
- **Windows app**: a C# / .NET 8 + WebView2 shell (`windows/`) built on `windows-latest` via `.github/workflows/build-windows.yml`, with a per-user Inno Setup installer (`windows/installer.iss`).
- **Web version**: the same `web/` folder published to GitHub Pages and Cloudflare Pages (`app.rehearsalmusic.com`); it runs in any browser, offline via `web/sw.js`.

## Persistent Identifiers (Never Rename)
Everything uses the Rehearsal name — renaming these breaks macOS permissions, sign-ins, updates, and saved data:
- macOS bundle ID: `local.rehearsal.app` (test build: `local.rehearsal.test`)
- macOS data folder: `~/Library/Application Support/Rehearsal/` (with one-time startup migration from the legacy data folder in `native/updater.swift`)
- Executable & Info.plist update keys: `Rehearsal`, `RehearsalUpdateRepo`, `RehearsalUpdateKey`
- Window frame names: `RehearsalMain`, `RehearsalPresent`, `RehearsalDrive`
- Browser storage keys: `localStorage` key `rehearsal`, IndexedDB `rehearsal-files`

## Web Side (`web/`)
Classic `<script>` files loaded in order by `web/index.html` (`runtime-config` → `load` → `icons` → `vexflow` → `sight` → `music` → `grade` → `pdf.js` → `pdfview` → `app` → `score` → feature modules). They share globals; there are no ES modules yet. A function defined in a later file can be *called* from an earlier one at runtime, but not at load time. Third-party code is vendored in `web/vendor/` (VexFlow, OpenSheetMusicDisplay, PDF.js, piano samples, Bravura) for offline use.

Key modules:
- `runtime-config.js`: build-time switches (`scanPrototype`, `scanServerBase`, `scanReaderLocal`) stamped by `build.sh` inside `build/*.app` without regex-patching source files.
- `app.js`: core classroom data, schedule, Present screen, windows, annotation, and global actions. Split by `// ====… <name>` banner comments; grep the banners to navigate.
- `dock.js`: Present-screen toolbar (customizable + movable) and Scan & Fix entry flags (`BROWSER_SCAN_ENABLED`, `SCANS_IN_PAGE`, `SHOW_SCAN_FIX`).
- `sight.js`: sight-reading generator, VexFlow notation and playback.
- `score.js`: score practice (OSMD rendering, piano playback, loops).
- `score-verses.js`: Score Practice's Verse list. Deliberately not loaded on `hw.html`, so assigned scores keep their play order and grading.
- `scan-page-layout.js`, `scan-page-fit.js`: Scan & Fix matching pages. The first makes the score renderer use the scan's own lines and heights; the second sizes, zooms and scrolls both pages together without redrawing the score.
- `scan-model.js`, `scan-flags.js`, `scan-client.js`, `scan-local-client.js`, `scan-ui.js`, `scan.css`: Scan & Fix (MusicXML/`.mxl` editable model, consistency flagging + save gate, HTTP and on-device browser scan clients, split review UI).
- `tools/omr-service/`: standalone Python stdlib HTTP wrapper around the Audiveris 5.x CLI subprocess (AGPL v3 isolated).
- `music.js`: Tuner/drone and Metronome windows.
- `grade.js` (+ `gr-*.js`): grading sung/clapped/tapped performance (pitch/onset detection). Covered by `tests/grader-*.js` and `tests/tap-test.js`.
- `pdfview.js`: PDF viewer, including per-file PDF annotations and the "save annotated copy" PDF writer.

### State
`S` is the persisted document: classes, templates (bell schedules), events, settings, files metadata, windows, etc. It is loaded by `loadData()`, upgraded by `migrate()`, and saved by `save()` (debounced). In the Mac/Windows apps it goes to `POST /api/data`; in a browser, to `localStorage`. When adding a new top-level field, default it where it is used (`S.x ||= …`) or in `migrate()`. `P` is in-memory Present-screen state and is never saved. A few per-device settings (music volume, metronome volume, playhead delay) live in `localStorage`, not `S`.

### Rendering
There is no UI framework. HTML is built with template strings (always `esc()` user text) and assigned with `innerHTML`. `tick()` runs about 4× a second on the Present screen. To avoid rebuilding (and killing iframes, focus or scroll), each region compares a signature key before re-rendering: `P.sideKey`, `P.stageKey`, `P.layoutKey`, `WIN.sig`. To force a refresh after changing data, clear the relevant key (`P.sideKey = ''`) rather than calling render directly. Widgets in windows/tabs (`.wg-host[data-wg]`: cal, prog, rec, yt) re-render via `refreshWidgets(kind)` / `refreshWidgetsKeep(kind)`, which keep scroll and focus.

### Events
Events go through global delegation:
- `data-action="x"` on click runs `A['x'](el, e)`.
- `data-action-change` and `data-action-input` map to the `CHANGE` and `INPUT` tables.
- `data-bind="classes.0.name"` writes the value into `S` by path.
- Widgets and tools often attach their own `onclick` handlers with scoped data attributes (`data-pg`, `data-yt`, `data-sr`, `data-mu`, `data-pdf`, `data-hwt`, …).

### Stacking on the Present Screen
Stacking has caused regressions before (guarded by `present-stacking` in `tests/protected-zones.json`):
- `.p-head` (which holds the toolbar, `.p-dock`) is `z-index: 50`.
- The annotation layer `.ink` is `z-index: 20` and creates its own stacking context, so nothing inside it can rise above the header.
- Floating windows (`.p-wins`) sit at `z-index: 6`.
- The floating drawing bar is therefore moved out of `#ink` onto `#present` (see `placeInkBar`). While Annotate is on, the drawing canvas steps aside (`pointer-events: none`) over anything matching `INK_UI`, so buttons stay clickable.

## Native Desktop Shells (`native/` & `windows/`)
- `native/main.swift`: `LocalServer` (loopback HTTP; `/api/*` and `/files/*` require the per-launch token passed to the page as `?t=`), the app delegate, and the JS ↔ Swift bridge. The page calls `native(cmd, data)`, which becomes `window.webkit.messageHandlers.native`, handled in `switch cmd`. Swift calls back into the page through `window.__…` functions. API routes: data load/save, backups, file store/delete, MuseScore→MusicXML conversion (`/api/convert`), YouTube search scraping (`/api/ytsearch`).
- `native/webwindows.swift`: "Full browser" windows. Real WKWebViews sit *under* the transparent page, and the page cuts holes for them (`syncNative()` / `cutHoles()` in `app.js` send rectangles, z-order and blockers).
- `native/appmirror.swift`: live mirror of another app's window (ScreenCaptureKit) with input passthrough.
- `native/updater.swift`: signed GitHub-release updates. `drive.swift`, `bookmarks.swift`, `presentwindow.swift`: Google Drive window, Chrome bookmark import, and cover-the-screen "full screen".
- `windows/`: C# / .NET 8 + WebView2 equivalent (`MainForm.cs`, `LocalServer.cs`, `WebWindows.cs`, `Updater.cs`, `DriveForm.cs`, `Bookmarks.cs`).
- `IS_NATIVE` / `HAS_SERVER` in `app.js` tell native and browser modes apart. Mac-only features (other apps' windows, MuseScore files, Drive, YouTube search, dated backups) must degrade gracefully in the browser.
- **Bridge contract & offline asset sync**: `docs/native-bridge.json` is the canonical contract for every local `/api/*` route, `native(cmd)` message, and `window.__*` callback across macOS, Windows, and Web; `tests/bridge-contract-test.py` enforces parity automatically. `tools/sync-sw.py --check` (and `--write`) keeps `web/sw.js` `FILES` automatically synced with `web/` offline assets (flat `web/` layout is kept intentionally so classic `<script>` tags and relative asset URLs work across Mac, Windows, and Web with zero bundler).

## Scan & Fix Score Collection
For local OMR work, start with `~/Rehearsal-Backups/scan-practice/CATALOG.md`. This collection is shared across checkouts on this Mac and lives outside Git. On another machine, extract `scan-practice.zip` under `~/Rehearsal-Backups/` first. Treat originals and reference scores as read-only, run experiments on copies, and keep related arrangements in the same evaluation split. See each source index for licensing and reference coverage.

## App Icon
`icon/source-1024.png` is the artwork. `icon/fromimage.swift` renders the macOS rounded-square iconset from it (command in `README.md`). Web icons and favicon are the IconKitchen outputs in `web/`. `icon/makeicon.swift` holds older, unused designs.
