#!/usr/bin/env python3
"""Notes are found where they are printed, even when HOMR's places are a whole note off.

Needs OpenCV, which only the scan runtime has. run.sh uses that runtime when it is installed.
"""

import os
import re
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tools", "omr-service"))

try:
    import cv2
    import numpy as np
except ImportError:
    print("note-places-test skipped (OpenCV is only in the scan runtime)")
    sys.exit(0)

from note_places import find_staffs, settle_page_file  # noqa: E402

SPACE = 18
TOPS = (300, 700)
LENGTHS = {"eighth": 1, "quarter": 2, "half": 4}
# [x, steps over the bottom line, type]: two beamed eighths, a quarter and a half, then the same pitch twice.
LINES = [
    [(500, 2, "eighth"), (600, 0, "eighth"), (760, 4, "quarter"), (1000, 3, "half"), (1500, 1, "quarter"), (1700, 1, "quarter")],
    [(450, 1, "quarter"), (640, 1, "quarter"), (900, 2, "half"), (1300, 0, "quarter"), (1600, 4, "quarter")],
]


def page(tilt=0.0):
    """Two lines of music on one staff each."""
    gray = np.full((1100, 2400), 255, np.uint8)
    for top, notes in zip(TOPS, LINES):
        for i in range(5):
            cv2.rectangle(gray, (100, top + i * SPACE), (2300, top + i * SPACE + 1), 0, -1)
        for x, step, kind in notes:
            y = top + 4 * SPACE - step * SPACE // 2
            cv2.ellipse(gray, (x, y), (11, 8), -20, 0, 360, 0, 4 if kind == "half" else -1)
            cv2.rectangle(gray, (x + 10, y - 3 * SPACE), (x + 12, y), 0, -1)
        cv2.rectangle(gray, (1250, top), (1253, top + 4 * SPACE), 0, -1)
    turn = cv2.getRotationMatrix2D((1200, 550), -np.degrees(np.arctan(tilt)), 1)
    return cv2.warpAffine(gray, turn, (2400, 1100), borderValue=255)


def score(off):
    """The page's notes, each said to be `off` pixels from where it is printed."""
    measures = []
    for line, (top, notes) in enumerate(zip(TOPS, LINES)):
        body = "".join(
            f"<note><pitch><step>{'EFGAB'[step]}</step><octave>4</octave></pitch><duration>{LENGTHS[kind]}</duration>"
            f"<voice>1</voice><type>{kind}</type><!-- imgpos: {x + off}, {top + 30} --></note>"
            for x, step, kind in notes)
        start = '<print new-system="yes" />' if line else (
            "<attributes><divisions>2</divisions><clef><sign>G</sign><line>2</line></clef></attributes>")
        measures.append(f'<measure number="{line + 1}">{start}{body}</measure>')
    return f'<score-partwise version="4.0"><part id="P1">{"".join(measures)}</part></score-partwise>'


class NotePlaces(unittest.TestCase):
    def settle(self, gray, xml):
        with tempfile.TemporaryDirectory() as folder:
            image, path = os.path.join(folder, "page.png"), os.path.join(folder, "page.musicxml")
            cv2.imwrite(image, gray)
            with open(path, "w", encoding="utf-8") as fp:
                fp.write(xml)
            settle_page_file(path, image)
            with open(path, encoding="utf-8") as fp:
                return fp.read()

    def check(self, tilt, off):
        found = [int(x) for x in re.findall(r"imgpos: (\d+)", self.settle(page(tilt), score(off)))]
        want = [x for line in LINES for x, _, _ in line]
        self.assertEqual(len(found), len(want))
        # Turning the page moves a note sideways a little.
        for got, x in zip(found, want):
            self.assertLessEqual(abs(got - x), 6 + 400 * abs(tilt), (found, want))

    def test_a_whole_note_off(self):
        self.check(0, -95)
        self.check(0, 80)

    def test_already_right(self):
        self.check(0, 0)

    def test_crooked_page(self):
        self.check(0.01, -95)

    def test_staffs(self):
        staffs = find_staffs(page() < 170)
        self.assertEqual([round(s["y"] - 2 * SPACE) for s in staffs], [round(top + 0.5) for top in TOPS])
        self.assertEqual([round(s["height"]) for s in staffs], [4 * SPACE] * 2)

    def test_a_page_without_staves_is_left_alone(self):
        self.assertEqual(re.findall("imgpos: [^>]*", self.settle(np.full((1100, 2400), 255, np.uint8), score(-95))),
                         re.findall("imgpos: [^>]*", score(-95)))


if __name__ == "__main__":
    unittest.main()
