# Rehearsal OMR Benchmark (`tools/omr-bench`)

Zero-dependency Python 3.9+ grader and issue-identification harness for Scan & Fix.

## Usage

```bash
# Grade repo OMR fixtures against baseline.json (including jsc post-processing)
/usr/bin/python3 tools/omr-bench/grade.py

# Grade raw OMR without jsc post-processing
/usr/bin/python3 tools/omr-bench/grade.py --no-postprocess

# Capture a verified local Scan & Fix job outside git into ~/Rehearsal-Backups/omr-bench/
/usr/bin/python3 tools/omr-bench/grade.py --capture-job <jobId> --slug my-choir-piece

# Grade private local benchmarks and write a Markdown report
/usr/bin/python3 tools/omr-bench/grade.py --dir ~/Rehearsal-Backups/omr-bench --report /tmp/omr-report.md

# Approve and update baseline.json after reviewing an improvement
/usr/bin/python3 tools/omr-bench/grade.py --update-baseline
```

## What counts as an error

Bars are compared by what they sound like, not by how the file stores them. The order of voices
or chord notes, split rests, blank bars, and chord notes printed with a dot but stored without it
are not errors. Right notes at the wrong moment are (`wrong_timing`). When bar counts differ, bars
are matched by their notes, so a lost bar costs only that bar.

Grades saved before 2026-12-22 used the older, stricter comparison. Regrade before comparing with them.

## Lyric placement

`Lyric` and `Verse` only check that the right words are in the bar, so "sing now" on beats 2 and 3
instead of 1 and 2 still scores 100. The separate **Lyric placement** table (`lyric_placement.py`)
checks part, bar, verse, moment and syllable. It never changes the older scores or fails the gate.

- **Place**: 0 to 100 for syllables exactly right. Misread and dropped words lower it too.
- **On beat**: of the right words found in the right bar and verse, the share on the right beat. Read it
  with **Right** and **Missing**, since a scan with few words can still show 100.
- **Shifted**: right word, wrong moment. **Same rhythm** counts those in bars whose note starts all
  match, so the word moved. In other bars the scan's rhythm may be what moved.
- Words that crossed a barline or changed verse count as missing plus extra, not shifted.
- Chord notes and voices share their moment, so a word may sit on any of them. A word on the wrong
  voice at the right moment is not caught. Parts are paired in order, like the other scores.

The **Scan** column says `stored` for a saved `raw.*` file and `fresh` only when `--run-omr` really made
a new scan. The choir fixtures are stored Audiveris 5.11 scans from 2026-11-25, so their baseline
is not a measure of today's Scan & Fix reader.

```bash
c=tests/fixtures/omr-bench/choir
/usr/bin/python3 tools/omr-bench/grade.py --dir $c --baseline $c/baseline.json

# After reviewing a change, save placement numbers only (baseline.json is left alone)
/usr/bin/python3 tools/omr-bench/grade.py --dir $c --baseline $c/baseline.json --update-placement-baseline
```

## Lyrics OCR comparison

```bash
p="$HOME/Library/Application Support/Rehearsal Test/Scan Prototype"
"$p/runtime/bin/python" tools/omr-bench/bench_lyrics_engine.py --engine vision --vision-bin "$p/vision-lyrics" --key-only
```

Use `--engine both` with Tesseract on PATH, or `--engine tesseract` for Tesseract alone.
Use `--root` to change the Rule Trial directory, repeat `--song` to filter by
song substring, or use `--json PATH` to save results outside the corpus.
The benchmark runs offline on temporary copies. Recall and precision use the
embedded PDF words as the key, including any page text the extractor returns.
Scanned PDFs can contain old OCR in that layer. Repeat `--exclude-key NAME`
for suspect keys, such as `--exclude-key "Son De Camaquey Scan"`. Glued
`I` counts unexpected tokens starting with `I` whose remainder appears in the key.
Without a key, agreement is the shared word count divided by the multiset union
and requires results from both engines. Remove `--key-only` to include those pages.

## Regression Gate

- Drift `>= 1.0` point prints a warning.
- Regression `> 2.0` points on `overall` (or any core dimension with `--strict`) exits non-zero.
