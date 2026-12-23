"""Check that homr/speckle.ts fills exactly the same specks as tools/omr-service/speckle.py.

Usage: PYTHON check-speckle.py HOMR_BUILD SCORE.pdf [SCORE.pdf ...]
PYTHON is the scan runtime's Python (it has OpenCV). HOMR_BUILD is a folder made by
build-homr.sh. Each score's first page is compared as printed, then
roughened the way a copy of a copy is.
"""

import pathlib
import subprocess
import sys
import tempfile

import cv2
import numpy as np
import pypdfium2 as pdfium

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "omr-service"))
import speckle  # noqa: E402

RUN = """
const [build, file, width, height] = process.argv.slice(1);
const { fillSpecks } = await import(build + '/dist/homr/speckle.js');
const { readFileSync, writeFileSync } = await import('node:fs');
const page = { width: +width, height: +height, channels: 1, data: new Uint8Array(readFileSync(file)) };
const filled = fillSpecks(page);
writeFileSync(file, filled.channels === 1 ? filled.data : filled.data.filter((_, i) => i % 3 === 0));
"""


def roughen(gray, seed):
    """White dots in the ink, some run together, and grey ones that must be left alone."""
    rng = np.random.default_rng(seed)
    out = gray.copy()
    solid = cv2.erode((gray < 100).astype(np.uint8), np.ones((7, 7), np.uint8))
    ys, xs = np.nonzero(solid)
    for i in rng.choice(len(ys), min(len(ys) // 25, 40000), replace=False):
        wide, tall = rng.integers(1, 5, 2)
        out[ys[i]:ys[i] + tall, xs[i]:xs[i] + wide] = rng.choice([255, 255, 230, 170])
    return out


def main():
    build, scores = pathlib.Path(sys.argv[1]).resolve(), sys.argv[2:]
    wrong = filled_pages = 0
    with tempfile.TemporaryDirectory() as folder:
        pixels = pathlib.Path(folder) / "page.gray"
        for number, score in enumerate(scores):
            page = pdfium.PdfDocument(score)[0]
            printed = np.array(page.render(scale=3300 / max(page.get_size())).to_pil().convert("L"))
            for kind, gray in (("printed", printed), ("rough", roughen(printed, number))):
                expected, count = speckle.fill_specks(gray)
                gray.tofile(pixels)
                height, width = gray.shape
                subprocess.run(["node", "--input-type=module", "-e", RUN, build.as_uri(), str(pixels),
                                str(width), str(height)], check=True)
                actual = np.fromfile(pixels, np.uint8).reshape(gray.shape)
                differ = int((actual != expected).sum())
                wrong += differ > 0
                filled_pages += count > 0
                print(f"{pathlib.Path(score).parent.name} {kind}: {count} specks filled, {differ} pixels differ")
    if not filled_pages:
        sys.exit("No page had specks to fill, so nothing was really checked.")
    sys.exit(1 if wrong else 0)


if __name__ == "__main__":
    main()
