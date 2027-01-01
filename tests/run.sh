#!/bin/zsh
# Runs all automated checks (zero external dependencies):
#   1. App-wide syntax, offline cache, zoom/scroll, stacking, and ID invariants
#   2. Pre-edit permission gate self-tests (Antigravity + Claude Code hooks)
#   3. Grader & tap-test suites, saved-data upgrades (migrate), Sight Reading generator (seeded)
#   4. Online Homework server: worker unit tests, D1 schema checks, 90-day audio delete
#      (tests/hw-api-test.mjs needs a running local server, so it stays manual)
# Usage: tests/run.sh
cd "$(dirname "$0")/.."
J=/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc
echo "== invariants-test"; "$J" tests/invariants-test.js || exit 1
echo "== architecture-test"; /usr/bin/python3 tests/architecture-test.py --self-test && /usr/bin/python3 tests/architecture-test.py || exit 1
echo "== bridge-contract-test"; /usr/bin/python3 tests/bridge-contract-test.py || exit 1
echo "== sync-sw-check"; /usr/bin/python3 tools/sync-sw.py --check || exit 1
echo "== lint-spellcheck"; /usr/bin/python3 tools/lint/check.py --self-test && /usr/bin/python3 tools/lint/check.py || exit 1
echo "== web-js-syntax"; while IFS= read -r f; do "$J" -e "new Function(readFile('$f'))" || { echo "FAIL: syntax error in $f"; exit 1; }; done < <(find web -type f -name '*.js' ! -path 'web/vendor/*' ! -path 'web/scan-runtime/*' | sort)
echo "== edit-guard-test"; /usr/bin/python3 tests/edit-guard-test.py || exit 1
for t in grader-test grader-test2 grader-rules-test tap-test; do
  echo "== $t"; "$J" tests/$t.js -- web/music.js web/grade.js "$t" || exit 1
done
echo "== gr-why-test"; "$J" tests/gr-why-test.js -- web/music.js web/grade.js web/gr-why.js gr-why-test || exit 1
echo "== gr-live-test"; "$J" tests/gr-live-test.js -- web/music.js web/grade.js web/gr-why.js web/gr-live.js web/gr-wave.js gr-live-test || exit 1
echo "== gr-hold-test"; "$J" tests/gr-hold-test.js -- web/music.js web/grade.js web/gr-why.js web/gr-hold.js gr-hold-test || exit 1
echo "== gr-onset-test"; "$J" tests/gr-onset-test.js -- web/music.js web/grade.js web/gr-onset.js gr-onset-test || exit 1
echo "== grader-takes-test"; "$J" tests/grader-takes-test.js -- web/music.js web/grade.js grader-takes-test || exit 1
echo "== migrate-test"; "$J" tests/migrate-test.js -- web/app.js migrate-test || exit 1
echo "== setup-paste-test"; "$J" tests/setup-paste-test.js -- web/setup-paste.js setup-paste-test || exit 1
echo "== core-audio-test"; "$J" tests/core-audio-test.js -- web/core.js core-audio-test || exit 1
echo "== files-manager-test"; "$J" tests/files-manager-test.js -- web/files-manager.js web/files-export.js files-manager-test || exit 1
echo "== sight-test"; "$J" tests/sight-test.js -- web/sight.js sight-test || exit 1
echo "== pickup-test"; "$J" tests/pickup-test.js -- web/score.js pickup-test || exit 1
echo "== score-verses-test"; "$J" tests/score-verses-test.js -- web/score.js web/score-verses.js score-verses-test || exit 1
echo "== perc-lessons-test"; "$J" tests/perc-lessons-test.js -- web/sight.js web/perc-lessons.js perc-lessons-test || exit 1
echo "== curriculum-test"; "$J" tests/curriculum-test.js -- web/sight.js web/band-fingerings.js web/perc-lessons.js web/curriculum.js curriculum-test || exit 1
echo "== band-fingerings-test"; "$J" tests/band-fingerings-test.js -- web/band-fingerings.js band-fingerings-test || exit 1
echo "== ws-test"; "$J" tests/ws-test.js -- web/ws-format.js web/ws-gens.js web/ws-gens-rhythm.js web/ws-gens-pitch.js web/ws-gens-words.js web/ws-marks.js web/ws-grade.js web/ws-builder.js ws-test || exit 1
echo "== ws-accuracy-test"; "$J" tests/ws-accuracy-test.js -- web/ws-format.js web/ws-gens.js web/ws-gens-rhythm.js web/ws-gens-pitch.js web/ws-gens-words.js web/ws-marks.js web/ws-grade.js ws-accuracy-test || exit 1
echo "== ws-suggest-test"; "$J" tests/ws-suggest-test.js -- web/ws-format.js web/ws-gens.js web/ws-gens-rhythm.js web/ws-gens-pitch.js web/ws-gens-words.js web/ws-render.js web/ws-symbols.js web/ws-suggest.js ws-suggest-test || exit 1
echo "== ws-worker-test"; "$J" -m tests/ws-worker-test.mjs || exit 1
echo "== hw-insights-test"; "$J" tests/hw-insights-test.js || exit 1
echo "== hw-worker-unit"; "$J" -m tests/hw-worker-unit.mjs || exit 1
echo "== hw-leaderboard-test"; "$J" -m tests/hw-leaderboard-test.mjs || exit 1
/usr/bin/python3 tests/hw-leaderboard-test.py || exit 1
echo "== hw-schema-test"; /usr/bin/python3 tests/hw-schema-test.py || exit 1
echo "== hw-billing-test"; tests/hw-billing-test.sh || exit 1
echo "== contact-form-test"; node tests/contact-form-test.mjs || exit 1
echo "== hw-practice-goal-test"; "$J" -m tests/hw-practice-goal-test.mjs || exit 1
/usr/bin/python3 tests/hw-practice-goal-test.py || exit 1
echo "== hw-cleanup-test"; "$J" -m tests/hw-cleanup-test.mjs || exit 1
/usr/bin/python3 tests/hw-cleanup-test.py || exit 1
echo "== hw-account-test"; /usr/bin/python3 tests/hw-account-test.py || exit 1
echo "== scan-test"; "$J" tests/scan-test.js || exit 1
echo "== scan-lyrics-test"; "$J" tests/scan-lyrics-test.js || exit 1
echo "== lyric-chords-test"; "$J" -m tests/lyric-chords-test.mjs || exit 1
echo "== lyric-improve-test"; "$J" -m tests/lyric-improve-test.mjs || exit 1
echo "== voice-pairs-test"; node tests/voice-pairs-test.mjs || exit 1
echo "== compound-tuplets-test"; node tests/compound-tuplets-test.mjs || exit 1
echo "== scan-marks-test"; "$J" -m tests/scan-marks-test.mjs || exit 1
echo "== scan-measure-boxes-test"; "$J" -m tests/scan-measure-boxes-test.mjs || exit 1
echo "== scan-lines-test"; "$J" tests/scan-lines-test.js || exit 1
echo "== scan-line-check-test"; "$J" tests/scan-line-check-test.js || exit 1
echo "== scan-staves-test"; "$J" tests/scan-staves-test.js || exit 1
echo "== scan-tabs-test"; "$J" tests/scan-tabs-test.js || exit 1
echo "== scan-storage-test"; "$J" tests/scan-storage-test.js || exit 1
echo "== scan-clef-test"; "$J" tests/scan-clef-test.js || exit 1
echo "== scan-song-asks-test"; "$J" tests/scan-song-asks-test.js || exit 1
echo "== scan-repair-asks-test"; "$J" tests/scan-repair-asks-test.js || exit 1
echo "== scan-tie-accidental-test"; "$J" tests/scan-tie-accidental-test.js || exit 1
echo "== scan-rhythm-test"; "$J" tests/scan-rhythm-test.js || exit 1
echo "== omr-service-test"; /usr/bin/python3 tests/omr-service-test.py || exit 1
SCAN_PY="$HOME/Library/Application Support/Rehearsal Test/Scan Prototype/runtime/bin/python"
[[ -x "$SCAN_PY" ]] || SCAN_PY=/usr/bin/python3
echo "== speckle-test"; "$SCAN_PY" tests/speckle-test.py || exit 1
echo "== note-places-test"; "$SCAN_PY" tests/note-places-test.py || exit 1
echo "== omr-bench-test";/usr/bin/python3 tests/omr-bench-test.py || exit 1
