"""Fill the white specks that copiers leave inside solid black notes, before notes are read.

A copy of a copy often turns solid black into a pattern of tiny black and white dots. HOMR
then sees quarter and eighth notes as partly hollow and reads them as half notes. A real half
note has one or two clean holes; a speckled note has a crowd of tiny ones. Only crowds are filled.

When anything about the page is unsure (no clear staves, small staves, grey paper), it is left alone.
"""

# Largest speck, as a share of one staff space squared. Holes in real half notes are bigger.
MAX_SPECK = 0.065
# Where specks run together they leave a bigger hole. It is jagged (it covers less than SMOOTH of the
# shape a string pulled around it would make) and thin all the way through. A real half note's hole can
# have rough edges too, but it is open in the middle: some spot in it is further than THIN from any ink.
MAX_JOINED = 0.25
SMOOTH = 0.78
THIN = 0.12
# How many specks must sit within about one staff space of each other.
MIN_CROWD = 3
# Clean pages have a few chance crowds. Below this many specks the page is left exactly as it is.
MIN_PAGE_SPECKS = 400
INK = 160
# Below this many pixels between staff lines, specks and real gaps are the same size.
MIN_STAFF_SPACE = 10
# The ink around a speck must be this dark, and the speck this much lighter. Shaded paper is neither.
MAX_RING = 130
MIN_CONTRAST = 45
# The paper nearby must be this light. In a shadow, grain in the paper looks like specks.
MIN_PAPER = 200


def _staff_unit(black, np):
    """Distance between staff lines, or 0 when the page doesn't clearly show staves.

    Looks for five lines in a row, evenly spaced, in many places across the page.
    """
    steps = np.zeros(200, int)
    columns = range(0, black.shape[1], 7)
    for x in columns:
        gaps = np.diff(np.flatnonzero(np.diff(black[:, x].astype(np.int8)) == 1))
        if len(gaps) < 4:
            continue
        four = np.stack([gaps[i:len(gaps) - 3 + i] for i in range(4)])
        even = (four.max(0) - four.min(0) <= 2) & (four.min(0) >= 4) & (four.max(0) < 80)
        np.add.at(steps, np.rint(four.mean(0)[even]).astype(int), 1)
    near = np.convolve(steps, [1, 1, 1], "same")
    peak = int(near.argmax())
    if near[peak] < len(columns) * 0.2:
        return 0
    # Spacing is rarely a whole number of pixels, so average the votes around the peak.
    span = np.arange(max(peak - 1, 0), min(peak + 2, len(steps)))
    return float((span * steps[span]).sum() / steps[span].sum())


def _joined_specks(labels, stats, ids, unit, np, cv2):
    """Which of these holes are several specks run together, not the hole in a half note."""
    out = np.zeros(len(ids), bool)
    for n, i in enumerate(ids):
        x, y, w, h, area = stats[i]
        hole = np.pad((labels[y:y + h, x:x + w] == i).astype(np.uint8), 1)
        if cv2.distanceTransform(hole, cv2.DIST_L2, 5).max() > THIN * unit:
            continue
        ys, xs = np.nonzero(hole)
        corners = np.concatenate([np.stack([xs + dx, ys + dy], 1) for dx in (0, 1) for dy in (0, 1)])
        out[n] = area < SMOOTH * cv2.contourArea(cv2.convexHull(corners.astype(np.int32)))
    return out


def fill_specks(gray):
    """Return (page, specks filled). The page comes back untouched when it isn't speckled."""
    import cv2
    import numpy as np

    black = gray < INK
    unit = _staff_unit(black, np)
    if unit < MIN_STAFF_SPACE:
        return gray, 0
    count, labels, stats, centers = cv2.connectedComponentsWithStats(
        (~black).astype(np.uint8), connectivity=4)
    area = stats[:, cv2.CC_STAT_AREA] / (unit * unit)
    area[0] = np.inf   # label 0 is the ink itself
    ids = np.flatnonzero(area <= MAX_SPECK)
    if len(ids) < MIN_PAGE_SPECKS:
        return gray, 0
    bigger = np.flatnonzero((area > MAX_SPECK) & (area <= MAX_JOINED))
    bigger = bigger[_joined_specks(labels, stats, bigger, unit, np, cv2)]
    # One joined hole is several specks, so it counts for more in a crowd.
    weight = np.concatenate([np.ones(len(ids)), 1 + np.floor(area[bigger] / MAX_SPECK)])
    ids = np.concatenate([ids, bigger])
    spots = centers[ids].round().astype(int)
    at = (spots[:, 1], spots[:, 0])

    def around(image, size):
        return cv2.boxFilter(image.astype(np.float32), -1, (size, size), normalize=False,
                             borderType=cv2.BORDER_CONSTANT)[at]

    dots = np.zeros(gray.shape, np.float32)
    np.add.at(dots, at, weight)
    crowded = around(dots, int(unit * 1.2) | 1) >= MIN_CROWD - 0.5
    ring_size = int(unit * 0.6) | 1
    ring = around(np.where(black, gray, 0), ring_size) / np.maximum(around(black, ring_size), 1)
    light = (np.bincount(labels.ravel(), gray.ravel(), count) / np.maximum(stats[:, cv2.CC_STAT_AREA], 1))[ids]
    wide = int(unit * 3) | 1
    paper = around(np.where(black, 0, gray), wide) / np.maximum(around(~black, wide), 1)
    chosen = ids[crowded & (ring <= MAX_RING) & (light - ring >= MIN_CONTRAST) & (paper >= MIN_PAPER)]
    if len(chosen) < MIN_PAGE_SPECKS:
        return gray, 0
    fill = np.zeros(count, bool)
    fill[chosen] = True
    out = gray.copy()
    out[fill[labels]] = 0
    return out, len(chosen)


def fill_page_file(path):
    """Fill specks in a page image on disk. Returns the original bytes if it changed, else None."""
    import cv2

    gray = cv2.imread(str(path), cv2.IMREAD_GRAYSCALE)
    if gray is None:
        return None
    filled, count = fill_specks(gray)
    if not count:
        return None
    with open(path, "rb") as page:
        original = page.read()
    if not cv2.imwrite(str(path), filled):
        with open(path, "wb") as page:
            page.write(original)
        return None
    print(f"Filled {count} copier specks", flush=True)
    return original
