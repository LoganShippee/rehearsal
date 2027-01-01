#!/bin/zsh
# Fast, diff-aware check for iterating on comments and small changes (~1-2s).
# Runs invariants, syntax-checks changed web/*.js files, runs ONLY test suites
# matching changed areas (skips Scan & Fix / OMR, worksheets, etc. unless touched),
# and audits protected zones with check-diff.sh.
# Usage: tests/quick.sh [--allow zone1,zone2] [--only file1,file2]
cd "$(dirname "$0")/.."
J=/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc

echo "== invariants-test"
"$J" tests/invariants-test.js || exit 1
echo "== architecture-test"
/usr/bin/python3 tests/architecture-test.py || exit 1
echo "== bridge-contract-test"
/usr/bin/python3 tests/bridge-contract-test.py || exit 1
echo "== sync-sw-check"
/usr/bin/python3 tools/sync-sw.py --check || exit 1
echo "== lint-biome"
/usr/bin/python3 tools/lint/check.py --biome-only || exit 1

changed=("${(@f)$( { git diff --name-only HEAD; git ls-files --others --exclude-standard; } | sort -u )}")

echo "== web-js-syntax (changed only)"
js_checked=0
for f in $changed; do
  [[ -z "$f" ]] && continue
  if [[ "$f" == web/*.js && -f "$f" ]]; then
    "$J" -e "new Function(readFile('$f'))" || { echo "FAIL: syntax error in $f"; exit 1; }
    ((js_checked++))
  fi
done
(( js_checked == 0 )) && echo "  (no web/*.js modified)"

run_edit_guard=0
run_grader=0
run_migrate=0
run_sight=0
run_pickup=0
run_perc=0
run_curriculum=0
run_band=0
run_ws=0
run_hw=0
run_scan=0
run_omr=0
run_paste=0
run_files=0
run_audio=0
run_tsc=0

for f in $changed; do
  [[ -z "$f" ]] && continue
  case "$f" in
    web/*.js|tools/hw-worker/src/*.js|tools/lint/*) run_tsc=1 ;;
  esac
  case "$f" in
    tests/edit-guard-test.py|tests/protected-zones.json|.claude/hooks/*|.agents/*) run_edit_guard=1 ;;
    web/music.js|web/grade.js|web/gr-why.js|web/gr-live.js|web/gr-wave.js|web/gr-hold.js|web/gr-onset.js|tests/grader-*|tests/tap-test.js|tests/gr-why-test.js|tests/gr-live-test.js|tests/gr-hold-test.js|tests/gr-onset-test.js) run_grader=1 ;;
    web/app.js|tests/migrate-test.js) run_migrate=1 ;;
    web/rhythm-core.js|web/sight.js|web/sight-gen.js|web/sight-build.js|web/sight-print.js) run_sight=1; run_perc=1; run_curriculum=1; run_band=1 ;;
    tests/sight-test.js) run_sight=1 ;;
    web/setup-paste.js|tests/setup-paste-test.js) run_paste=1 ;;
    web/files-manager.js|tests/files-manager-test.js) run_files=1 ;;
    web/core.js|tests/core-audio-test.js) run_audio=1 ;;
    web/score.js|web/score-parser.js|web/score-recorder.js|web/score-grader.js|web/score-verses.js|tests/pickup-test.js|tests/score-verses-test.js) run_pickup=1 ;;
    web/perc-lessons.js|tests/perc-lessons-test.js) run_perc=1 ;;
    web/curriculum.js|tests/curriculum-test.js) run_curriculum=1 ;;
    web/band-fingerings.js|tests/band-fingerings-test.js) run_band=1 ;;
    web/ws-*|tests/ws-*) run_ws=1 ;;
    tools/hw-worker/*|tests/hw-*) run_hw=1 ;;
    web/scan-*|tools/browser-scan/*|tests/scan-*|tests/lyric-*) run_scan=1 ;;
    tools/omr-service/*|tests/omr-*) run_omr=1 ;;
  esac
done

ran_any=0
if (( run_tsc )); then
  ran_any=1; echo "== lint-typecheck"; /usr/bin/python3 tools/lint/check.py --tsc-only || exit 1
fi
if (( run_edit_guard )); then
  ran_any=1; echo "== edit-guard-test"; /usr/bin/python3 tests/edit-guard-test.py || exit 1
fi
if (( run_grader )); then
  ran_any=1
  for t in grader-test grader-test2 grader-rules-test tap-test; do
    echo "== $t"; "$J" tests/$t.js -- web/music.js web/grade.js "$t" || exit 1
  done
  echo "== gr-why-test"; "$J" tests/gr-why-test.js -- web/music.js web/grade.js web/gr-why.js gr-why-test || exit 1
  echo "== gr-live-test"; "$J" tests/gr-live-test.js -- web/music.js web/grade.js web/gr-why.js web/gr-live.js web/gr-wave.js gr-live-test || exit 1
  echo "== gr-hold-test"; "$J" tests/gr-hold-test.js -- web/music.js web/grade.js web/gr-why.js web/gr-hold.js gr-hold-test || exit 1
  echo "== gr-onset-test"; "$J" tests/gr-onset-test.js -- web/music.js web/grade.js web/gr-onset.js gr-onset-test || exit 1
fi
if (( run_migrate )); then
  ran_any=1; echo "== migrate-test"; "$J" tests/migrate-test.js -- web/app.js migrate-test || exit 1
fi
if (( run_paste )); then
  ran_any=1; echo "== setup-paste-test"; "$J" tests/setup-paste-test.js -- web/setup-paste.js setup-paste-test || exit 1
fi
if (( run_files )); then
  ran_any=1; echo "== files-manager-test"; "$J" tests/files-manager-test.js -- web/files-manager.js web/files-export.js files-manager-test || exit 1
fi
if (( run_audio )); then
  ran_any=1; echo "== core-audio-test"; "$J" tests/core-audio-test.js -- web/core.js core-audio-test || exit 1
fi
if (( run_sight )); then
  ran_any=1; echo "== sight-test"; "$J" tests/sight-test.js -- web/sight.js sight-test || exit 1
fi
if (( run_pickup )); then
  ran_any=1; echo "== pickup-test"; "$J" tests/pickup-test.js -- web/score.js pickup-test || exit 1
  echo "== score-verses-test"; "$J" tests/score-verses-test.js -- web/score.js web/score-verses.js score-verses-test || exit 1
fi
if (( run_perc )); then
  ran_any=1; echo "== perc-lessons-test"; "$J" tests/perc-lessons-test.js -- web/sight.js web/perc-lessons.js perc-lessons-test || exit 1
fi
if (( run_curriculum )); then
  ran_any=1; echo "== curriculum-test"; "$J" tests/curriculum-test.js -- web/sight.js web/band-fingerings.js web/perc-lessons.js web/curriculum.js curriculum-test || exit 1
fi
if (( run_band )); then
  ran_any=1; echo "== band-fingerings-test"; "$J" tests/band-fingerings-test.js -- web/band-fingerings.js band-fingerings-test || exit 1
fi
if (( run_ws )); then
  ran_any=1
  echo "== ws-test"; "$J" tests/ws-test.js -- web/ws-format.js web/ws-gens.js web/ws-gens-rhythm.js web/ws-gens-pitch.js web/ws-gens-words.js web/ws-marks.js web/ws-grade.js web/ws-builder.js ws-test || exit 1
  echo "== ws-suggest-test"; "$J" tests/ws-suggest-test.js -- web/ws-format.js web/ws-gens.js web/ws-gens-rhythm.js web/ws-gens-pitch.js web/ws-gens-words.js web/ws-render.js web/ws-symbols.js web/ws-suggest.js ws-suggest-test || exit 1
  echo "== ws-worker-test"; "$J" -m tests/ws-worker-test.mjs || exit 1
fi
if (( run_hw )); then
  ran_any=1
  echo "== hw-worker-unit"; "$J" -m tests/hw-worker-unit.mjs || exit 1
  echo "== hw-practice-goal-test"; "$J" -m tests/hw-practice-goal-test.mjs || exit 1
  /usr/bin/python3 tests/hw-practice-goal-test.py || exit 1
  echo "== hw-schema-test"; /usr/bin/python3 tests/hw-schema-test.py || exit 1
  echo "== hw-billing-test"; tests/hw-billing-test.sh || exit 1
fi
if (( run_scan )); then
  ran_any=1; echo "== scan-test"; "$J" tests/scan-test.js || exit 1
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
fi
if (( run_omr )); then
  ran_any=1
  echo "== omr-service-test"; /usr/bin/python3 tests/omr-service-test.py || exit 1
  echo "== omr-bench-test"; /usr/bin/python3 tests/omr-bench-test.py || exit 1
fi
(( ran_any == 0 )) && echo "== targeted tests: none needed (skipped untouched suites)"

zsh tests/check-diff.sh "$@"
