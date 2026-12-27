# Scan & Fix Contract

Read this before editing any Scan & Fix file (`web/scan-*.js`, `web/scan.css`, `tools/browser-scan/`).
Every item below is a working teacher-facing behavior that must never silently regress.

---

## Key Scan & Fix Features That Must Never Break

### 1. Scanning & Pre-flight
- **On-device scanning without uploads:** Browser and Mac app scan PDFs and photos locally using the on-device reader (`scan-runtime/`), never uploading private sheet music. Signing out forgets locally kept scans; app updates keep the downloaded reader cached.
- **Lives in Manage → Resources only:** Scan & Fix never clutters the classroom Present screen, and switching to other tabs keeps unsaved scan work intact.
- **PDF preview, selection & live progress:** Teachers preview pages, choose which pages to scan, watch lines turn green as they are read, and see each finished digital page appear right away.
- **Singers vs. instruments & clean pre-flight prompts:** Keeps vocal lines and accompaniment/instrument staves separate, asks once about uncertain bars or extra uncounted staves, asks once per kind about automatic scan repairs (key, time, low bass clef, triplets) and whole-song questions (triplets, duplets, clef changes) with **Flag it** to mark bars, and warns about unreadable clap/stomp lines.
- **Non-lyric filtering:** Chord names, dynamics/markings, publisher footers, and printed cues (such as *"Hand claps"*) are skipped from lyrics without dropping real sung words.
- **Live reader API stability:** Keep `readScan`, `joinPages`, `placeWords`, and `picturePdf` signatures and return shapes backward-compatible with installed Mac app versions.

### 2. Side-by-Side Layout, Pages & Zoom
- **Matching page geometry:** Each digital page matches its scanned page's size, system breaks, and measure breaks (hiding resting staves that are omitted in print; **Line by line** shows every stave).
- **No unwanted scrollbars & locked zoom/scroll:** Both panes fit the viewport cleanly at 100%, and scrolling, button zoom, and trackpad/touch pinch-zoom stay locked together without redrawing the score or losing active edits.
- **Calm tabbed toolbar & non-overlapping flag panel:** Six topic tabs (**Notes, Bars, Staves, Clef/key/time, Words, Voices**) stay keyboard-navigable, and the docked flag panel never covers the scan or digital page.

### 3. Notes, Voices & Bars Editing
- **Score Entry vs. Freeform Repair:** Score Entry keeps voice duration valid; Freeform Repair exposes selectable, fillable gaps that close up with Delete×2.
- **Note & voice edits:** Pitch drag, accidental/duration/dot edits, rest↔note toggle, tie toggle/delete, tuplets, **Add (N)** hover-preview and chord stacking, individual chord notehead selection, and **Voices → Move note → V2**.
- **Bar & multi-staff edits:** Multi-bar Shift-click + Delete clears bars; Delete advances without jumping pages; single-staff and multi-staff Copy/Paste work; **Bars → Spoken (X)** supports the *All voice parts* option; add/delete/merge bars update cleanly.
- **Staves management:** Add, delete, rename (without losing input focus or sending keystrokes to the score), reorder, and combine staves cleanly.
- **Clef, key & time:** Clicking any clef (including bar 1) changes it up to the next clef change; key, time, tempo, and pickup edits propagate accurately.

### 4. Lyrics, Cross-Part Syncing & Accurate Note Alignment
- **Accurate per-note OCR & PDF alignment:** PP-OCRv5 and PDF text extraction attach syllables to the right notehead from left to right (never systematically shifted one note right on long syllables, melismas, or extenders).
- **Fast inline lyric editing (`⌘L` / double-click):** Space and `-` advance, `_` adds melisma/extender, `↑`/`↓` switch verses with a clear verse indicator, `Tab` accepts suggestions, and **Words → Suggest**, **Fill bar**, and **Fill whole song** work reliably.
- **Cross-part lyric syncing:** Editing, correcting, or clearing a lyric in one vocal part updates matching-rhythm vocal parts — whether blank or already carrying rough OCR text — without overwriting genuinely different words or verses, and without being silently disabled by an unaccepted lyric-shift offer. **Words → Copy to matching parts** works across the part. Undo stays 2-step (first Undo reverses the propagated copy while keeping the teacher's edit).
- **Multi-verse & shift helpers:** Recognizes `1.`/`2.`/`3.` verses and choruses, prompts for missing verses, moves/swaps verse lines cleanly, and offers a one-click (and one-Undo) lyric shift when a phrase is one note off.

### 5. Flags, Playback & Save/Export
- **Flags & one-click repairs:** Opens at bar 1; **Next/Prev flag** jumps to the bar and opens the docked panel naming each part/staff; one-click **Copy from …** and **Clear bar** fixes work and update the save gate.
- **Tie and accidental notes stay optional:** Broken ties and signs that don't carry through a bar appear only as *Optional check* notes. They never edit music, lower confidence or hold up saving, and must stay quiet on correct notation (repeats, endings, page edges, courtesy signs, chromatic lines).
- **Accurate playback:** Playback and playhead stay accurate across repeats, 1st/2nd endings, and spoken (`X`) notes.
- **Save gate, round-trip & Export:** Library scores ask **Update it** vs. **Save a copy**; saved scores reopen identically; Library **Export** produces a valid fixed `.mxl`; Undo/Redo cleanly reverts every edit (including save-gate state).

---

## Contract-to-Code & Test Map

| Contract Area | Owning File(s) | Key Function(s) / Entry Points | Protected Zone | Automated Test(s) |
|---|---|---|---|---|
| **Scanning & Pre-flight** | `web/scan-local-client.js`, `web/scan-client.js`, `web/scan-preflight.js`, `web/scan-lines.js`, `web/scan-line-check.js`, `web/scan-song-asks.js`, `web/scan-repair-asks.js`, `tools/browser-scan/reader.js`, `tools/browser-scan/score.js` | `sfMapPartialDecisionsToGlobal`, `sfLineParts`, `sfRepairScan`, `readScan`, `joinPages`, `picturePdf` | `scan-lyric-ocr` | `tests/scan-lines-test.js`, `tests/scan-line-check-test.js`, `tests/scan-song-asks-test.js`, `tests/scan-repair-asks-test.js`, `tests/invariants-test.js`, `tools/ui-tests/flows-scan-lines.mjs`, `flows-scan-repairs.mjs`, `flows-scan-manage.mjs` |
| **Side-by-Side Layout, Pages & Zoom** | `web/scan-page-layout.js`, `web/scan-page-fit.js`, `web/scan-layout.js`, `web/scan-tabs.js`, `web/scan.css` | `sfGroupPageLines`, `sfLineBands`, `sfDrawScanPage`, `fit`, `onScroll`, `sfToolbarHtml`, `sfNextToolTab` | `scan-layout-zoom` | `tests/scan-tabs-test.js`, `tools/ui-tests/flows-scan.mjs`, `flows-scan-voices.mjs` |
| **Notes, Voices & Bars Editing** | `web/scan-model.js`, `web/scan-ui.js`, `web/scan-staves.js`, `web/scan-clef.js` | `applyToolbarEdit`, `handleScoreClick`, `sfSetClef`, `sfPropagateTimeSigForward`, `web/scan-staves.js` helpers | `scan-model-roundtrip` | `tests/scan-test.js`, `tests/scan-clef-test.js`, `tests/scan-staves-test.js`, `tools/ui-tests/flows-scan-staves.mjs`, `flows-scan-voices.mjs`, `flows-scan-saved.mjs` |
| **Lyrics, Cross-Part Syncing & Alignment** | `web/scan-model.js`, `web/scan-ui.js`, `web/scan-lyric-shift.js`, `web/scan-verses.js`, `web/scan-consensus.js`, `web/scan-wordlist.js`, `tools/browser-scan/ppocr.js`, `tools/browser-scan/lyrics.js`, `tools/browser-scan/lyric-place.js`, `tools/browser-scan/marks.js` (hairpins, dynamics, *cresc.*) | `sfPropagateMeasureLyricsToMatchingParts`, `sfPropagatePartLyricsToMatchingParts`, `commitLyricMove`, `sfPlanLyricShift`, `sfApplyLyricShift`, `attachLyrics`, `collectRows`, `withoutChords`, `extractBoxes` | `scan-lyric-sync`, `scan-lyric-ocr` | `tests/scan-lyrics-test.js`, `tests/lyric-chords-test.mjs`, `tests/lyric-improve-test.mjs`, `tests/scan-marks-test.mjs`, `tools/ui-tests/flows-scan-lyrics.mjs` |
| **Flags, Playback & Save/Export** | `web/scan-model.js`, `web/scan-flags.js`, `web/scan-ui.js` | `sfParseMusicXml`, `sfExportMusicXml`, `sfExportMxl`, `SfHistory`, `SfSaveGate`, `sfAnalyzeFlags` | `scan-model-roundtrip` | `tests/scan-test.js`, `tests/scan-tie-accidental-test.js`, `tools/ui-tests/flows-scan-saved.mjs` |

---

## Before You Commit a Scan & Fix Change

1. Run `tests/quick.sh` while iterating (automatically runs all Scan & Fix + lyric unit suites when `web/scan-*`, `tools/browser-scan/*`, `tests/scan-*`, or `tests/lyric-*` change) and `tests/run.sh` before committing finished work.
2. Run `tests/check-diff.sh` — if any Scan & Fix protected zone (`scan-lyric-sync`, `scan-layout-zoom`, `scan-model-roundtrip`, `scan-lyric-ocr`) is flagged, run the independent Regression Reviewer before committing.
3. For layout, zoom, toolbar, or editing UI changes, run the WebKit UI flows (`npm --prefix tools/ui-tests test`) and verify in the orange **Rehearsal Test** app (`./build.sh --test`).
