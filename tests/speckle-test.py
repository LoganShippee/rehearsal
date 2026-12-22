#!/usr/bin/env python3
"""Copier specks inside solid notes are filled; clean pages and real half notes are left alone.

Needs OpenCV, which only the scan runtime has. run.sh uses that runtime when it is installed.
"""

import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tools", "omr-service"))

try:
    import cv2
    import numpy as np
except ImportError:
    print("speckle-test skipped (OpenCV is only in the scan runtime)")
    sys.exit(0)

from speckle import fill_page_file, fill_specks  # noqa: E402

SPACE = 20   # pixels between staff lines


def page(speckled):
    """Staves with a solid note and a half note side by side, twelve times over."""
    gray = np.full((1000, 1400), 255, np.uint8)
    solid, hollow = [], []
    for row in range(4):
        top = 100 + row * 220
        for line in range(5):
            cv2.line(gray, (40, top + line * SPACE), (1360, top + line * SPACE), 0, 2)
        for col in range(6):
            x, y = 140 + col * 200, top + 30
            cv2.ellipse(gray, (x, y), (13, 9), -20, 0, 360, 0, -1)
            solid.append((x, y))
            cv2.ellipse(gray, (x + 90, y), (13, 9), -20, 0, 360, 0, -1)
            cv2.ellipse(gray, (x + 90, y), (9, 4), -30, 0, 360, 255, -1)
            hollow.append((x + 90, y))
    if speckled:
        for x, y in solid:
            for dx in range(-8, 9, 4):
                for dy in range(-6, 7, 3):
                    gray[y + dy, x + dx] = 255
    return gray, solid, hollow


class SpeckleTest(unittest.TestCase):
    def test_specks_are_filled_and_half_notes_stay_open(self):
        gray, solid, hollow = page(True)
        out, count = fill_specks(gray)
        self.assertGreater(count, 400)
        for x, y in solid:
            self.assertEqual(int(out[y - 5:y + 6, x - 6:x + 7].max()), 0)
        for x, y in hollow:
            self.assertEqual(int(out[y, x]), 255)

    def test_specks_run_together_are_filled_and_rough_half_notes_stay_open(self):
        gray, solid, hollow = page(True)
        for x, y in solid[::2]:   # join a row of specks and their neighbors into one jagged, thin hole
            gray[y, x - 8:x + 9] = 255
            gray[y - 3:y + 4, x - 4] = 255
            gray[y - 3:y + 4, x + 4] = 255
        for x, y in hollow:   # nick the edge of the hole, as a rough copy does
            for dx, dy in ((-7, -4), (-2, -5), (3, -6), (7, 3), (2, 5), (-4, 6)):
                gray[min(y, y + dy):max(y, y + dy) + 1, x + dx] = 255
        out, count = fill_specks(gray)
        self.assertGreater(count, 400)
        for x, y in solid:
            self.assertEqual(int(out[y - 5:y + 6, x - 6:x + 7].max()), 0)
        for x, y in hollow:
            self.assertEqual(int(out[y, x]), 255)

    def test_clean_page_is_left_exactly_as_it_is(self):
        gray, _, _ = page(False)
        out, count = fill_specks(gray)
        self.assertEqual(count, 0)
        self.assertTrue((out == gray).all())

    def test_small_pages_are_left_alone(self):
        small = cv2.resize(page(True)[0], None, fx=0.4, fy=0.4, interpolation=cv2.INTER_AREA)
        self.assertEqual(fill_specks(small)[1], 0)

    def test_grain_in_a_shadow_is_not_specks(self):
        gray = page(False)[0]
        rng = np.random.default_rng(1)
        for darkest in (148, 114, 80):
            shadow = np.linspace(255, darkest, gray.shape[1]) / 255
            shaded = np.clip(gray * shadow + rng.normal(0, 5, gray.shape), 0, 255).astype(np.uint8)
            self.assertEqual(fill_specks(shaded)[1], 0)

    def test_the_original_page_can_be_put_back(self):
        with tempfile.TemporaryDirectory() as folder:
            for speckled in (True, False):
                path = os.path.join(folder, f"{speckled}.png")
                cv2.imwrite(path, page(speckled)[0])
                with open(path, "rb") as saved:
                    before = saved.read()
                original = fill_page_file(path)
                with open(path, "rb") as saved:
                    after = saved.read()
                if speckled:
                    self.assertEqual(original, before)
                    self.assertNotEqual(after, before)
                else:
                    self.assertIsNone(original)
                    self.assertEqual(after, before)


if __name__ == "__main__":
    unittest.main()
