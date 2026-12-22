"""Fill the white specks that copiers leave inside solid black notes, before notes are read.

A copy of a copy often turns solid black into a pattern of tiny black and white dots. HOMR
then sees quarter and eighth notes as partly hollow and reads them as half notes. A real half
note has one or two clean holes; a speckled note has a crowd of tiny ones. Only crowds are filled.
"""

# Largest speck, as a share of one staff space squared. Holes in real half notes are bigger.
MAX_SPECK = 0.06
# How many specks must sit within about one staff space of each other.
MIN_CROWD = 4
# Clean pages have a few chance crowds. Below this many specks the page is left exactly as it is.
MIN_PAGE_SPECKS = 400
INK = 160


def _staff_unit(black, np):
    """Distance between staff lines: the commonest step from one line down to the next."""
    steps = np.zeros(200, int)
    for x in range(0, black.shape[1], 7):
        tops = np.flatnonzero(np.diff(black[:, x].astype(np.int8)) == 1)
        gaps = np.diff(tops)
        np.add.at(steps, gaps[(gaps >= 8) & (gaps < 80)], 1)
    return int(np.convolve(steps, [1, 1, 1], "same").argmax())


def fill_specks(gray):
    """Return (page, specks filled). The page comes back untouched when it isn't speckled."""
    import cv2
    import numpy as np

    black = gray < INK
    unit = _staff_unit(black, np)
    if not unit:
        return gray, 0
    count, labels, stats, centers = cv2.connectedComponentsWithStats(
        (~black).astype(np.uint8), connectivity=4)
    small = stats[:, cv2.CC_STAT_AREA] <= MAX_SPECK * unit * unit
    small[0] = False   # label 0 is the ink itself
    ids = np.flatnonzero(small)
    if len(ids) < MIN_PAGE_SPECKS:
        return gray, 0
    spots = centers[ids].round().astype(int)
    dots = np.zeros(gray.shape, np.float32)
    np.add.at(dots, (spots[:, 1], spots[:, 0]), 1)
    window = int(unit * 1.2) | 1
    crowd = cv2.boxFilter(dots, -1, (window, window), normalize=False, borderType=cv2.BORDER_CONSTANT)
    chosen = ids[crowd[spots[:, 1], spots[:, 0]] >= MIN_CROWD - 0.5]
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
