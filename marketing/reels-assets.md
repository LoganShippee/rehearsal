# Rehearsal reel asset library

Start in [marketing/reels/asset-library](reels/asset-library/) for production-ready stills, clean app recordings, and reusable animation frames. The media stays in the workspace's ignored `marketing/reels/` directory. A new checkout or another machine needs a copy of `asset-library/`. See [the reel design guide](reels-design.md) for pacing and typography.

| Folder | Use it for |
| --- | --- |
| `stills/` | Actual Sight Reading before and after grading, Score Practice, Piano & Warm-up, Scale Sheet print preview, Substitute Plan, Present in two different class looks, Worksheet Editor, the student portal, checked answers, and the sample class results grid. |
| `recordings/` | Clean Present agenda and text edits and two continuous worksheet editor takes. The assignment take proceeds through the sample-class Assign dialog. The companion marks files give times for locating actions. |
| `motion/` | Numbered image sequences for the paywall, piling-up tabs, worksheet problem, phone homework, worksheet results, carousel, and end cards. The tab PNGs have transparency. The carousel sequences run at 30 fps. The other sequences run at 15 fps. |
| `sources/` | Re-runnable carousel animation, sanitized Band Present capture script and layout, Scale Sheet capture script, and a reference subtitle track from the worksheet reel. |

## Reuse

- Pick from the raw clips and stills before recording from scratch. Use the marks files to find the action and leave room to see the result.
- `present-band.jpg` reuses the actual Band class look and background with sample classroom text. The isolated capture fixture contains no roster, student work, or private notes. `present-choir.jpg` is a separate sample classroom look.
- `sight-reading-graded.jpg` is an actual graded tap-rhythm take from the app. The notes carry timing feedback and the app displays the 95% rhythm result.
- `recordings/sight-reading-reel/` has the clean demo captures for the choir reel, including Present, Settings, Build, saving a preset, assignment modes, and Submission Review. See [the capture notes](reels/asset-library/recordings/sight-reading-reel/README.md) before reusing them.
- To redraw the one-tool-per-card carousel, run `node marketing/reels/asset-library/sources/render-feature-carousel.cjs` with the repository's Playwright dependencies installed. It reads the library stills and writes numbered JPGs to `motion/feature-carousel/`. The earlier grouped-card version lives in `motion/ending-carousel/`.
- Run `node marketing/reels/asset-library/sources/capture-carousel-stills.cjs` against the local Rehearsal server to refresh the five full-window screenshots in `stills/carousel/`. These all use a 1120 × 960 viewport, including the sample Sight Reading grade and the Band screen with a sample agenda. The Scale Sheets capture fits the entire printable page in view.
- Run the carousel script with `--five-tools` to render the shorter worksheet reel's five-card sequence to `motion/five-tool-carousel/`. It uses the matched full-window screenshots. Its reference captions are in `sources/worksheet-reel-paced-captions.ass`.
- `node marketing/reels/asset-library/sources/render-tabs-flyaway.cjs` renders the staggered tab departure as 30 fps transparent PNGs in `motion/tabs-flyaway/`.
- To make a fresh Band Present still, point `REHEARSAL_CAPTURE_ORIGIN` at a local Rehearsal web server and run `node marketing/reels/asset-library/sources/capture-band-present.cjs`. The script loads its sample fixture into a fresh local browser profile.
- With the same local server, `node marketing/reels/asset-library/sources/capture-scale-sheet.cjs` captures the Band Resources preview for a one-octave clarinet scale sheet.
- For a new carousel or another reel, keep the original stills and captures clean. Store voice-over, crops, and captions with the individual edit.
