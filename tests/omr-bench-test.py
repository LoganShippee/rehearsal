#!/usr/bin/env python3
"""
Automated regression tests for tools/omr-bench/grade.py.
Python 3.9+ standard library only (plus macOS jsc for post-processing delta test).

Usage: /usr/bin/python3 tests/omr-bench-test.py
"""

from __future__ import annotations

import contextlib
import io
import json
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools", "omr-bench"))
sys.path.insert(0, os.path.join(ROOT, "tools", "omr-service"))

import grade as omr_bench  # noqa: E402
from homr_vision import add_lyrics, accompaniment_parts, spoken_cue_counts  # noqa: E402


class HOMRLyricTestSuite(unittest.TestCase):
    def test_only_vocal_lyrics_attach_above_accompaniment_and_footer(self):
        def note(x, y, staff=1, chord=False):
            return (
                "<note>" + ("<chord/>" if chord else "") +
                f"<pitch><step>C</step><octave>4</octave></pitch><duration>1</duration>"
                f"<voice>1</voice><staff>{staff}</staff><!-- imgpos: {x}, {y} --></note>"
            )

        def part(part_id, measures):
            return ET.fromstring(
                f'<part id="{part_id}">' +
                "".join(f'<measure number="{i}">{notes}</measure>' for i, notes in enumerate(measures, 1)) +
                "</part>", ET.XMLParser(target=ET.TreeBuilder(insert_comments=True)),
            )

        def text_line(y, first, second):
            return {
                "text": f"{first} {second}",
                "tokens": [
                    {"text": word, "box": [x - 20, y - 8, 40, 16], "hyphen": False}
                    for x, word in [(400, first), (550, second)]
                ],
            }

        vocal = part("P1", [note(400, 650) + note(550, 650)])
        piano = part("P2", [note(400, 800, 2) + note(550, 800, 2) + note(550, 800, 2, chord=True)] * 3)
        score = ET.fromstring(
            '<score-partwise><part-list>'
            '<score-part id="P1"><score-instrument><instrument-sound>voice</instrument-sound></score-instrument></score-part>'
            '<score-part id="P2"><score-instrument><instrument-sound>keyboard.piano</instrument-sound></score-instrument></score-part>'
            '</part-list></score-partwise>'
        )
        score.extend([vocal, piano])
        original_notes = [(n.findtext("pitch/step"), n.findtext("staff")) for n in score.findall(".//note")]
        self.assertEqual(accompaniment_parts(score), {"P2"})

        with tempfile.TemporaryDirectory() as directory:
            image = Path(directory) / "page.png"
            xml = image.with_suffix(".musicxml")
            ET.ElementTree(score).write(xml)
            image.with_suffix(".txt").write_text("0 .15 .65 .70 .040\n1 .15 .73 .70 .040\n2 .15 .80 .70 .040\n")
            image.with_suffix(".ocr.json").write_text(json.dumps({
                "width": 1000, "height": 1000,
                "lines": [text_line(680, "Sing", "on"), text_line(835, "Publisher", "Imprint"),
                          text_line(857, "Copyright", "2026"), text_line(880, "Printed", "locally")],
            }))
            add_lyrics(xml, [(image, ET.ElementTree(score))])
            result = ET.parse(xml)
            lyrics = [item.text for item in result.findall(".//lyric/text")]
            self.assertEqual(lyrics, ["Sing", "on"])
            self.assertEqual(
                [(n.findtext("pitch/step"), n.findtext("staff")) for n in result.findall(".//note")],
                original_notes,
            )

            # On an unaccompanied page the footer can still be within lyric
            # matching distance of the lowest vocal part.
            score.remove(piano)
            ET.ElementTree(score).write(xml)
            image.with_suffix(".txt").write_text("0 .15 .65 .70 .040\n")
            image.with_suffix(".ocr.json").write_text(json.dumps({
                "width": 1000, "height": 1000,
                "lines": [text_line(680, "Sing", "on"), text_line(710, "Copyright", "2026"),
                          text_line(740, "Printed", "locally")],
            }))
            add_lyrics(xml, [(image, ET.ElementTree(score))])
            self.assertEqual([item.text for item in ET.parse(xml).findall(".//lyric/text")], ["Sing", "on"])

            # HOMR assigns "keyboard.piano" to a paired vocal score too.
            score.remove(vocal)
            score.append(piano)
            self.assertEqual(accompaniment_parts(score), set())

    def test_spoken_cue_counts_from_ocr_lines(self):
        lines = [
            {"text": "(spoken)", "tokens": []},
            {"text": "mp spoken, then whisper it", "tokens": []},
            {"text": "Sing on", "tokens": []},
            {"text": "SPOKEN rhythms", "tokens": []},
        ]
        self.assertEqual(
            spoken_cue_counts(lines),
            [{"text": "spoken", "count": 3}, {"text": "whisper", "count": 1}],
        )
        self.assertEqual(spoken_cue_counts([]), [])
        self.assertEqual(spoken_cue_counts(["clap twice"]), [{"text": "clap", "count": 1}])

    def test_ocr_tiers_crosscheck_and_gemini_strip_verify(self):
        import ocr_tiers

        # 1. Cross-check: matching boxes agree (uncertain=False), differing text flags uncertain=True
        primary = [
            {"text": "Silent", "box": [10.0, 20.0, 40.0, 12.0], "hyphen": False, "confidence": 0.85},
            {"text": "nlght", "box": [60.0, 20.0, 40.0, 12.0], "hyphen": False, "confidence": 0.70},
        ]
        secondary = [
            {"text": "Silent", "box": [11.0, 20.0, 39.0, 12.0], "hyphen": False, "confidence": 0.80},
            {"text": "night", "box": [60.0, 20.0, 40.0, 12.0], "hyphen": False, "confidence": 0.82},
        ]
        merged = ocr_tiers.cross_check_ocr(primary, secondary)
        self.assertEqual(len(merged), 2)
        self.assertFalse(merged[0]["uncertain"])
        self.assertGreaterEqual(merged[0]["confidence"], 0.95)
        self.assertTrue(merged[1]["uncertain"])
        self.assertEqual(merged[1]["altText"], "night")

        # 2. Deskew coordinate round-trip stays within 1px
        orig_box = [120.0, 300.0, 50.0, 18.0]
        mapped = ocr_tiers._unrotate_box(orig_box, 1000, 1000, 0.0)
        self.assertEqual(mapped, orig_box)

        # 3. Tier 2 Gemini strip verifier: only sends uncertain lines and preserves boxes/hyphens
        try:
            from PIL import Image
        except ImportError:
            return
        with tempfile.TemporaryDirectory() as td:
            img_path = Path(td) / "page.png"
            Image.new("RGB", (300, 120), "white").save(img_path)
            lines = [
                {
                    "text": "Silent night",
                    "tokens": [
                        {"text": "Silent", "box": [10.0, 20.0, 40.0, 12.0], "hyphen": False, "uncertain": False},
                        {"text": "night", "box": [60.0, 20.0, 40.0, 12.0], "hyphen": False, "uncertain": False},
                    ],
                },
                {
                    "text": "Ho-ly nlght",
                    "tokens": [
                        {"text": "Ho", "box": [10.0, 60.0, 24.0, 12.0], "hyphen": True, "uncertain": False},
                        {"text": "ly", "box": [38.0, 60.0, 20.0, 12.0], "hyphen": False, "uncertain": False},
                        {"text": "nlght", "box": [64.0, 60.0, 40.0, 12.0], "hyphen": False, "uncertain": True},
                    ],
                },
            ]
            calls = []

            def fake_requester(url, payload, timeout):
                calls.append(url)
                return {
                    "candidates": [{"content": {"parts": [{"text": '["Ho", "ly", "night"]'}]}}]
                }

            updated, checked = ocr_tiers.verify_uncertain_strips_gemini(
                img_path, lines, api_key="test-key", requester=fake_requester
            )
            self.assertEqual(checked, 1)
            self.assertEqual(len(calls), 1)
            self.assertEqual([t["text"] for t in updated[1]["tokens"]], ["Ho", "ly", "night"])
            self.assertEqual(updated[1]["tokens"][2]["box"], [64.0, 60.0, 40.0, 12.0])
            self.assertTrue(updated[1]["tokens"][0]["hyphen"])
            self.assertFalse(updated[1]["tokens"][2]["uncertain"])


class OMRBenchTestSuite(unittest.TestCase):
    def test_01_identical_score_is_100_percent(self) -> None:
        xml = omr_bench.load_musicxml(os.path.join(ROOT, "web", "demo", "ode-to-joy.musicxml"))
        res = omr_bench.grade_score(xml, xml)
        self.assertEqual(res["overall"], 100.0)
        for dim in ("structure", "pitch", "rhythm", "ties", "accidentals", "text"):
            self.assertEqual(res["dimensions"][dim], 100.0, f"{dim} should be 100.0")
        self.assertEqual(res["issues"], [])
        self.assertEqual(res["issueSummary"], [])

    def test_02_degraded_fixtures_detect_seeded_issues(self) -> None:
        ode_gold = omr_bench.load_musicxml(os.path.join(ROOT, "web", "demo", "ode-to-joy.musicxml"))
        ode_raw = omr_bench.load_musicxml(
            os.path.join(ROOT, "tests", "fixtures", "omr-bench", "ode-to-joy-omr-raw.musicxml")
        )
        ode_res = omr_bench.grade_score(ode_raw, ode_gold)
        ode_cats = {iss["category"] for iss in ode_res["issues"]}
        for expected_cat in ("duplicated_part", "wrong_pitch", "octave_error", "missing_dot"):
            self.assertIn(expected_cat, ode_cats)

        band_gold = omr_bench.load_musicxml(
            os.path.join(ROOT, "tests", "fixtures", "scan-band-part.musicxml")
        )
        band_raw = omr_bench.load_musicxml(
            os.path.join(ROOT, "tests", "fixtures", "omr-bench", "band-part-omr-raw.musicxml")
        )
        band_res = omr_bench.grade_score(band_raw, band_gold)
        band_cats = {iss["category"] for iss in band_res["issues"]}
        for expected_cat in ("wrong_pitch", "missing_dot", "missed_accidental"):
            self.assertIn(expected_cat, band_cats)

    def test_03_ties_lyrics_dynamics_spoken_and_postprocess_delta(self) -> None:
        gold_xml = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<score-partwise version="3.1">'
            '<part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>'
            '<part id="P1">'
            '<measure number="1">'
            '<attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'
            '<direction><direction-type><dynamics><mf/></dynamics></direction-type></direction>'
            '<direction><direction-type><words>spoken</words></direction-type></direction>'
            '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>half</type>'
            '<tie type="start"/><notations><tied type="start"/></notations><lyric><text>monster</text></lyric></note>'
            '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>half</type>'
            '<tie type="stop"/><notations><tied type="stop"/></notations><lyric><text>forever</text></lyric></note>'
            '</measure></part></score-partwise>'
        )
        cand_xml = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<score-partwise version="3.1">'
            '<part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>'
            '<part id="P1">'
            '<measure number="1">'
            '<attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'
            '<direction><direction-type><words>mf</words></direction-type></direction>'
            '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>half</type>'
            '<lyric><text>monstcr</text></lyric></note>'
            '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>half</type>'
            '<lyric><text>forevor</text></lyric></note>'
            '</measure></part></score-partwise>'
        )
        raw_grade = omr_bench.grade_score(cand_xml, gold_xml)
        cats = {iss["category"] for iss in raw_grade["issues"]}
        self.assertIn("missed_tie", cats)
        self.assertIn("lyric_ocr_typo", cats)
        self.assertIn("missed_spoken", cats)

        # Post-processing via jsc + sfCleanOcrLyrics repairs both lyric typos and raises score!
        if os.path.isfile(omr_bench.JSC_BIN):
            pp_xml, flag_rep = omr_bench.postprocess_with_jsc(cand_xml, ["monster", "forever"])
            pp_grade = omr_bench.grade_score(pp_xml, gold_xml, flag_report=flag_rep)
            self.assertGreater(pp_grade["overall"], raw_grade["overall"])
            self.assertGreater(pp_grade["dimensions"]["text"], raw_grade["dimensions"]["text"])

    def test_03b_words_in_the_wrong_verse_lose_verse_points(self) -> None:
        def score(first, second, chorus):
            words = lambda n, text: f'<lyric number="{n}"><text>{text}</text></lyric>'
            note = '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration>{}</note>'
            return (
                '<score-partwise version="3.1"><part-list><score-part id="P1"><part-name>S</part-name></score-part></part-list>'
                '<part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes>'
                + note.format(words(first, "1. Joy") + words(second, "Peace")) + '</measure><measure number="2">'
                + note.format(words(chorus, "Glory")) + '</measure></part></score-partwise>'
            )

        # Some editions call the verses part1verse1, part1verse2, and the chorus part1verse0.
        gold = score("part1verse1", "part1verse2", "part1verse0")
        self.assertEqual(omr_bench.grade_score(score("1", "2", "1"), gold)["dimensions"]["verse"], 100.0)
        swapped = omr_bench.grade_score(score("2", "1", "1"), gold)["dimensions"]
        self.assertLess(swapped["verse"], 50)
        self.assertEqual(swapped["lyric"], 100.0)

    @staticmethod
    def _note(pitch, length, voice="1", chord=False, extra=""):
        """pitch like "C4", or None for a rest; length in quarter notes (4 divisions each)."""
        what = f"<pitch><step>{pitch[0]}</step><octave>{pitch[1]}</octave></pitch>" if pitch else "<rest/>"
        return (f"<note>{'<chord/>' if chord else ''}{what}<duration>{int(length * 4)}</duration>"
                f"<voice>{voice}</voice>{extra}</note>")

    @staticmethod
    def _score(*bars):
        return (
            '<score-partwise version="3.1"><part-list><score-part id="P1"><part-name>S</part-name></score-part></part-list><part id="P1">'
            + "".join(f'<measure number="{i}">{"<attributes><divisions>4</divisions></attributes>" if i == 1 else ""}{bar}</measure>'
                      for i, bar in enumerate(bars, 1)) + "</part></score-partwise>"
        )

    def _grade(self, cand, gold):
        res = omr_bench.grade_score(self._score(*cand), self._score(*gold))
        return res["dimensions"], [i["category"] for i in res["issues"]]

    def test_03c_same_music_stored_differently_is_not_an_error(self) -> None:
        n, back = self._note, "<backup><duration>16</duration></backup>"
        high, low = n("E5", 2) + n("D5", 2), n("C4", 4, "2")
        dot = "<type>half</type><dot/>"
        quarter = n("G4", 1)
        cases = {
            "voices in the other order": ([high + back + low], [low + back + high]),
            "chord notes in the other order": ([n("C4", 4) + n("E4", 4, chord=True)], [n("E4", 4) + n("C4", 4, chord=True)]),
            "chord note printed with a dot but stored without it": (
                [n("C4", 3, extra=dot) + n("E4", 3, chord=True, extra=dot) + quarter],
                [n("C4", 3, extra=dot) + n("E4", 2, chord=True, extra=dot) + quarter]),
            "two quarter rests for a half rest": ([n("C4", 2) + n(None, 1) + n(None, 1)], [n("C4", 2) + n(None, 2)]),
            "blank bar for a whole rest": ([high, ""], [high, n(None, 4)]),
        }
        for name, (cand, gold) in cases.items():
            with self.subTest(name):
                dims, issues = self._grade(cand, gold)
                self.assertEqual(issues, [])
                self.assertEqual((dims["pitch"], dims["rhythm"]), (100.0, 100.0))

    def test_03d_real_mistakes_still_count(self) -> None:
        n, back = self._note, "<backup><duration>16</duration></backup>"
        gold = [n("C4", 2) + n("E4", 2)]
        tie = lambda t: f'<tie type="{t}"/>'
        low = n("C4", 4, "2")
        dot = "<type>half</type><dot/>"
        cases = {
            "wrong_pitch": ([n("C4", 2) + n("F4", 2)], gold),
            "wrong_duration": ([n("C4", 2) + n("E4", 1)], gold),
            "missing_note": ([n("C4", 2)], gold),
            "extra_note": ([n("C4", 2) + n("E4", 2) + n("G4", 2, chord=True)], gold),
            "missed_tie": ([n("C4", 4), n("C4", 4)], [n("C4", 4, extra=tie("start")), n("C4", 4, extra=tie("stop"))]),
            # The same notes and lengths, but the lower voice comes in a beat late.
            "wrong_timing": (
                [n("E5", 1) + n("D5", 1) + back.replace("16", "8") + "<forward><duration>4</duration></forward>" + low],
                [n("E5", 1) + n("D5", 1) + back.replace("16", "8") + low]),
            "extra_dot": ([n("C4", 3, extra=dot) + n("E4", 3, chord=True, extra=dot)],
                          [n("C4", 2, extra="<type>half</type>") + n("E4", 2, chord=True, extra="<type>half</type>")]),
        }
        for category, (cand, want) in cases.items():
            with self.subTest(category):
                dims, issues = self._grade(cand, want)
                self.assertIn(category, issues)
                self.assertLess(min(dims["pitch"], dims["rhythm"], dims["ties"]), 100.0)

    def test_03e_a_lost_bar_costs_only_that_bar(self) -> None:
        bars = [self._note(p, 4) for p in ("C4", "D4", "E4", "F4", "G4")]
        dims, issues = self._grade(bars[:2] + bars[3:], bars)
        self.assertEqual(issues, ["missing_measure"])
        self.assertEqual(dims["pitch"], 100.0)
        self.assertLess(dims["structure"], 100.0)
        _dims, issues = self._grade(bars[:2] + [self._note("B5", 4)] + bars[2:], bars)
        self.assertEqual(issues, ["extra_measure"])

    def test_03f_utf16_scores_load(self) -> None:
        xml = '<?xml version="1.0" encoding="UTF-16"?>' + self._score(self._note("C4", 4))
        with tempfile.TemporaryDirectory() as directory:
            path = os.path.join(directory, "score.musicxml")
            Path(path).write_bytes(xml.encode("utf-16"))
            parts = omr_bench.parse_score_for_grading(omr_bench.load_musicxml(path))["parts"]
        self.assertEqual(len(parts[0]["measures"][0]["notes"]), 1)

    def test_04_baseline_gate_passes_and_catches_regression(self) -> None:
        code, results = omr_bench.run_benchmark(
            bench_dir=omr_bench.DEFAULT_BENCH_DIR,
            baseline_path=omr_bench.DEFAULT_BASELINE_PATH,
            postprocess=True,
            update_baseline=False,
        )
        self.assertEqual(code, 0)
        self.assertEqual(len(results), 2)

        with open(omr_bench.DEFAULT_BASELINE_PATH, "r", encoding="utf-8") as f:
            baseline = json.load(f)

        # Simulated > 2-point regression must fail the gate
        regressed = [dict(results[0], overall=round(results[0]["overall"] - 3.5, 2))]
        ok, _warns, failures = omr_bench.check_baseline_regression(regressed, baseline)
        self.assertFalse(ok)
        self.assertEqual(len(failures), 1)

    def test_05_capture_job_copies_artifacts_to_dest_dir(self) -> None:
        with tempfile.TemporaryDirectory(prefix="omr-capture-test-") as td:
            jobs_dir = os.path.join(td, "jobs")
            job_id = "job12345"
            jdir = os.path.join(jobs_dir, job_id)
            os.makedirs(jdir, exist_ok=True)
            with open(os.path.join(jdir, "original.pdf"), "wb") as f:
                f.write(b"%PDF-1.4")
            with open(os.path.join(jdir, "raw.musicxml"), "w", encoding="utf-8") as f:
                f.write("<score-partwise/>")
            with open(os.path.join(jdir, "corrected.mxl"), "wb") as f:
                f.write(b"FAKE_MXL")

            dest_root = os.path.join(td, "private-bench")
            captured = omr_bench.capture_job_to_bench(
                job_id, jobs_dir=jobs_dir, dest_root=dest_root, slug="my-piece"
            )
            self.assertTrue(os.path.isfile(os.path.join(captured, "original.pdf")))
            self.assertTrue(os.path.isfile(os.path.join(captured, "raw.musicxml")))
            self.assertTrue(os.path.isfile(os.path.join(captured, "gold.mxl")))

    def test_06_sf_analyze_flags_format_counts_and_lyric_accuracy(self) -> None:
        gold_xml = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<score-partwise version="3.1">'
            '<part-list><score-part id="P1"><part-name>Alto</part-name></score-part></part-list>'
            '<part id="P1">'
            '<measure number="1">'
            '<attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'
            '<note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>quarter</type><lyric><text>Win</text></lyric></note>'
            '<note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><type>quarter</type><lyric><text>ter</text></lyric></note>'
            '<note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>half</type><lyric><text>song</text></lyric></note>'
            '</measure></part></score-partwise>'
        )
        cand_xml = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<score-partwise version="3.1">'
            '<part-list><score-part id="P1"><part-name>Alto</part-name></score-part></part-list>'
            '<part id="P1">'
            '<measure number="1">'
            '<attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'
            '<note><pitch><step>F</step><octave>4</octave></pitch><duration>2</duration><type>quarter</type><lyric><text>W1n</text></lyric></note>'
            '<note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><type>quarter</type><lyric><text>ter</text></lyric></note>'
            '</measure></part></score-partwise>'
        )
        flag_report = {
            "measures": [
                {"measureIndex": 0, "measureNumber": "1", "flagged": True, "reasons": ["duration_mismatch"]}
            ]
        }
        res = omr_bench.grade_score(cand_xml, gold_xml, flag_report=flag_report)
        self.assertEqual(res["dimensions"]["flags"]["recall"], 100.0)
        self.assertEqual(res["dimensions"]["flags"]["precision"], 100.0)
        self.assertLess(res["dimensions"]["lyric"], 100.0)
        self.assertEqual(res["counts"]["pitch_errors"], 1)
        self.assertEqual(res["counts"]["missing_notes"], 1)
        self.assertEqual(res["counts"]["rhythm_errors"], 1)
        self.assertEqual(res["counts"]["lyric_syllable_errors"], 2)


class LyricPlacementTestSuite(unittest.TestCase):
    """Is each syllable on the right beat? A separate score from "lyric" and "verse"."""

    CHOIR = os.path.join(omr_bench.DEFAULT_BENCH_DIR, "choir")

    @staticmethod
    def _n(length, *words, pitch="C4", voice="1", tags=""):
        """length in divisions; pitch None for a rest; words are text or (verse, text)."""
        what = f"<pitch><step>{pitch[0]}</step><octave>{pitch[1]}</octave></pitch>" if pitch else "<rest/>"
        lyrics = "".join(
            f'<lyric number="{v}"><text>{t}</text></lyric>'
            for v, t in (w if isinstance(w, tuple) else ("1", w) for w in words))
        duration = "" if "grace" in tags else f"<duration>{length}</duration>"
        return f"<note>{tags}{what}{duration}<voice>{voice}</voice>{lyrics}</note>"

    @staticmethod
    def _score(*bars, divisions=1, parts=1):
        body = "".join(
            f'<measure number="{i}">{f"<attributes><divisions>{divisions}</divisions></attributes>" if i == 1 else ""}{bar}</measure>'
            for i, bar in enumerate(bars, 1))
        ids = [f"P{i}" for i in range(1, parts + 1)]
        return ('<score-partwise version="3.1"><part-list>'
                + "".join(f'<score-part id="{i}"><part-name>{i}</part-name></score-part>' for i in ids) + "</part-list>"
                + "".join(f'<part id="{i}">{body}</part>' for i in ids) + "</score-partwise>")

    def _place(self, cand, gold):
        return omr_bench.grade_score(cand, gold)["lyricPlacement"]

    def _assert_all_right(self, cand, gold, words):
        got = self._place(cand, gold)
        self.assertEqual((got["score"], got["onBeat"], got["right"]), (100.0, 100.0, words), got)
        self.assertEqual((got["shifted"], got["missing"], got["extra"]), (0, 0, 0), got)

    def test_01_shifted_words_lose_placement_points_only(self) -> None:
        n = self._n
        gold = self._score(n(1, "sing") + n(1, "now") + n(1) + n(1))
        late = self._score(n(1) + n(1, "sing") + n(1, "now") + n(1))
        res = omr_bench.grade_score(late, gold)
        # The older scores can't see this, and must stay as they were.
        self.assertEqual(res["overall"], 100.0)
        self.assertEqual((res["dimensions"]["lyric"], res["dimensions"]["verse"]), (100.0, 100.0))
        self.assertEqual(res["issues"], [])
        place = res["lyricPlacement"]
        self.assertEqual((place["score"], place["onBeat"]), (0.0, 0.0))
        self.assertEqual((place["shifted"], place["shiftedSameRhythm"], place["missing"], place["extra"]), (2, 2, 0, 0))
        moved = {e["syllable"]: (e["expectedQuarter"], e["actualQuarter"]) for e in place["examples"]}
        self.assertEqual(moved, {"sing": (0.0, 1.0), "now": (1.0, 2.0)})
        self._assert_all_right(gold, gold, 2)

    def test_02_one_shifted_word_of_two_scores_half(self) -> None:
        n = self._n
        got = self._place(self._score(n(1, "sing") + n(1) + n(1, "now")), self._score(n(1, "sing") + n(1, "now") + n(1)))
        self.assertEqual((got["score"], got["right"], got["shifted"]), (50.0, 1, 1))

    def test_03_same_moment_stored_differently_is_right(self) -> None:
        n, back = self._n, "<backup><duration>{}</duration></backup>".format
        chord = "<chord/>"
        plain = self._score(n(1, "sing") + n(1, "now") + n(2))
        third = lambda d: self._score(n(d, "tri") + n(d, "p") + n(d, "let") + n(3 * d, "end"), divisions=3 * d)
        cases = {
            "other divisions": (self._score(n(480, "sing") + n(480, "now") + n(960), divisions=480), plain, 2),
            "divisions change inside the bar": (
                self._score(n(1, "sing") + "<attributes><divisions>8</divisions></attributes>" + n(8, "now") + n(16)), plain, 2),
            "triplets": (third(160), third(1), 4),
            "triplets rounded to whole divisions": (
                self._score(n(85, "tri") + n(85, "p") + n(86, "let") + n(256, "end"), divisions=256), third(1), 4),
            "split rest": (self._score(n(1, pitch=None) * 2 + n(1, "now")), self._score(n(2, pitch=None) + n(1, "now")), 1),
            "gap instead of a rest": (
                self._score("<forward><duration>2</duration></forward>" + n(1, "now")), self._score(n(2, pitch=None) + n(1, "now")), 1),
            "word on another chord note": (
                self._score(n(1) + n(1, "sing", pitch="E4", tags=chord) + n(1, "now")),
                self._score(n(1, "sing") + n(1, pitch="E4", tags=chord) + n(1, "now")), 2),
            "word repeated on every chord note": (
                self._score(n(1, "sing") + n(1, "sing", pitch="E4", tags=chord) + n(1, "now")),
                self._score(n(1, "sing") + n(1, pitch="E4", tags=chord) + n(1, "now")), 2),
            "words stored in the other voice": (
                self._score(n(2, pitch="E5") + back(2) + n(1, "sing", voice="2") + n(1, "now", voice="2")),
                self._score(n(1, "sing") + n(1, "now") + back(2) + n(2, pitch="E5", voice="2")), 2),
            "word on a grace note": (
                self._score(n(1) + n(0, "now", tags="<grace/>") + n(1)), self._score(n(1) + n(1, "now")), 1),
            "punctuation, capitals and accents": (
                self._score(n(1, "1. Sing,") + n(1, "e\u0301t")), self._score(n(1, "sing") + n(1, "\u00e9t")), 2),
            "two syllables on one note": (
                self._score(n(1, "gloryand")), self._score(n(1, "glory</text><elision/><text>and")), 1),
        }
        for name, (cand, gold, words) in cases.items():
            with self.subTest(name):
                self._assert_all_right(cand, gold, words)

    def test_04_rests_and_voices_still_move_words(self) -> None:
        n, back = self._n, "<backup><duration>2</duration></backup>"
        cases = {
            "rest pushes the word late": (n(1, pitch=None) + n(1, "now"), n(1, "now") + n(1, pitch=None)),
            "second voice's word a beat late": (
                n(2) + back + n(1, voice="2") + n(1, "now", voice="2"), n(2) + back + n(1, "now", voice="2") + n(1, voice="2")),
            "a 64th note late": (
                "<attributes><divisions>16</divisions></attributes>" + n(1) + n(31, "now"),
                "<attributes><divisions>16</divisions></attributes>" + n(1, "now") + n(31)),
        }
        for name, (cand, gold) in cases.items():
            with self.subTest(name):
                got = self._place(self._score(cand), self._score(gold))
                self.assertEqual((got["score"], got["shifted"]), (0.0, 1))
        moved_note = self._place(self._score(cases["rest pushes the word late"][0]), self._score(cases["rest pushes the word late"][1]))
        self.assertEqual(moved_note["shiftedSameRhythm"], 0)   # the note moved, not just its word

    def test_05_wrong_verse_word_bar_or_part_is_missing_not_shifted(self) -> None:
        n = self._n
        gold = self._score(n(1, ("1", "sing"), ("2", "play")) + n(1))
        for name, cand in {"verse": n(1, ("2", "sing"), ("1", "play")) + n(1), "text": n(1, ("1", "sting"), ("2", "ploy")) + n(1)}.items():
            with self.subTest(name):
                got = self._place(self._score(cand), gold)
                self.assertEqual((got["score"], got["onBeat"], got["shifted"], got["missing"], got["extra"]), (0.0, None, 0, 2, 2))
        bars = [n(4, w, pitch=p) for w, p in (("one", "C4"), ("two", "D4"), ("three", "E4"), ("four", "F4"))]
        lost = self._place(self._score(*bars[:1], *bars[2:]), self._score(*bars))
        self.assertEqual((lost["right"], lost["missing"], lost["unpaired"], lost["extra"]), (3, 1, 1, 0))
        added = self._place(self._score(*bars), self._score(*bars[:1], *bars[2:]))
        self.assertEqual((added["right"], added["missing"], added["extra"]), (3, 0, 1))
        part = self._place(self._score(*bars), self._score(*bars, parts=2))
        self.assertEqual((part["right"], part["missing"], part["unpaired"]), (4, 4, 4))

    def test_06_repeated_words_and_no_words(self) -> None:
        n = self._n
        gold = self._score(n(1, "la") + n(1, "la") + n(1))
        got = self._place(self._score(n(1) + n(1, "la") + n(1, "la")), gold)
        self.assertEqual((got["score"], got["right"], got["shifted"]), (50.0, 1, 1))
        none = self._place(self._score(n(1)), self._score(n(1)))
        self.assertEqual((none["score"], none["onBeat"]), (None, None))   # not a free 100

    def _run(self, folder, **kwargs):
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            code, results = omr_bench.run_benchmark(
                bench_dir=folder, baseline_path=os.path.join(folder, "baseline.json"), postprocess=False, **kwargs)
        return code, results, out.getvalue()

    def test_07_report_baseline_and_scan_source(self) -> None:
        n = self._n
        gold = self._score(n(1, "sing") + n(1, "now") + n(1))
        late = self._score(n(1) + n(1, "sing") + n(1, "now"))
        with tempfile.TemporaryDirectory() as folder:
            piece = Path(folder, "song")
            piece.mkdir()
            (piece / "gold.musicxml").write_text(gold)
            (piece / "raw.musicxml").write_text(late)
            (piece / "original.png").write_bytes(b"")
            report = Path(folder, "report.md")
            _code, results, text = self._run(folder, report_path=str(report), update_placement_baseline=True)
            self.assertEqual(results[0]["scanSource"], "stored")
            self.assertIn("1 stored scan output(s), 0 fresh scan(s)", text)
            self.assertIn("| song | stored | 0.0 | 0.0 | 100.0 | 100.0 |", report.read_text())
            self.assertFalse(Path(folder, "baseline.json").exists())   # the older baseline is never touched

            (piece / "raw.musicxml").write_text(gold)
            self.assertIn("+100.00", self._run(folder)[2])

            # A fresh scan is only called fresh when the reader really returned one.
            class Adapter:
                ready = True
                def is_available(self): return self.ready
                def build_command(self, _original, out): return ["/bin/cp", str(piece / "gold.musicxml"), out]
                def find_output(self, out): return os.path.join(out, "gold.musicxml")
            adapter = Adapter()
            reader = types.SimpleNamespace(load_config_from_env=lambda: None, build_engine_adapter=lambda _cfg: adapter)
            with mock.patch.dict(sys.modules, {"server": reader}):
                _code, results, text = self._run(folder, run_omr=True)
                self.assertEqual(results[0]["scanSource"], "fresh")
                self.assertIn("not comparable", text)   # the saved numbers came from a stored scan
                adapter.ready = False
                _code, results, text = self._run(folder, run_omr=True)
                self.assertEqual(results[0]["scanSource"], "stored")
                self.assertIn("no fresh scan was made", text)

    def test_08_stored_choir_scans_match_their_baseline(self) -> None:
        with open(os.path.join(self.CHOIR, "lyric-placement-baseline.json"), encoding="utf-8") as f:
            pieces = json.load(f)["pieces"]
        self.assertEqual(len(pieces), 9)
        for name, saved in pieces.items():
            with self.subTest(name):
                self.assertEqual(saved["scan"], "stored")
                gold, raw = (omr_bench.load_musicxml(os.path.join(self.CHOIR, name, f"{kind}.mxl")) for kind in ("gold", "raw"))
                got = self._place(raw, gold)
                got.pop("examples")
                self.assertEqual(got, saved["rawPlacement"])
                self.assertEqual(self._place(gold, gold)["score"], 100.0)


def main() -> int:
    suite = unittest.defaultTestLoader.loadTestsFromModule(sys.modules[__name__])
    runner = unittest.TextTestRunner(verbosity=2)
    res = runner.run(suite)
    return 0 if res.wasSuccessful() else 1


if __name__ == "__main__":
    sys.exit(main())
