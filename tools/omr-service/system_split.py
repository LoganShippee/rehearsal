"""Take apart systems that HOMR joined by mistake, before their notes are read.

Every system starts with a vertical line down its left side that touches all of its staves.
When drum lines or wide gaps confuse HOMR, it can join two systems into one, and the second line of
music is then read as extra voices singing at the same time as the first. No line is printed
between two such systems, so that is what gives the mistake away.
"""

# The longest stretch without the line, in staff spaces. Up to JOINED is a worn print or a punch hole.
# From APART on the line has ended. Between the two nothing is sure, and HOMR's answer stands:
# very faint print has shown stretches of 8 beside a real line.
JOINED = 2
APART = 10
# How much darker than the paper beside it the line must be.
MIN_CONTRAST = 25


def _longest_break(upper, lower, image):
    """Longest stretch between two staves, in staff spaces, without a vertical line at their left edge."""
    unit = float(min(upper.average_unit_size, lower.average_unit_size))
    first, last = upper.grid[0], lower.grid[0]
    top, bottom = int(round(first.y[-1])), int(round(last.y[0]))
    if bottom - top < 2 * unit or bottom > image.shape[0] or top < 0:
        return 0.0
    gray = image if image.ndim == 2 else image.mean(axis=2)
    # From one left end to the other, and straight down from each in case the other was found wrongly.
    paths = {(first.x, last.x), (first.x, first.x), (last.x, last.x)}
    return min(_break_along(gray, top, bottom, *path, unit) for path in paths)


def _break_along(gray, top, bottom, start_x, end_x, unit):
    """The longest stretch without a line near the path from (start_x, top) to (end_x, bottom)."""
    import numpy as np

    reach = max(3, int(round(unit * 1.5)))
    side = max(3, int(round(unit * 0.5)))
    rows = np.arange(top + 1, bottom)
    middle = np.rint(start_x + (end_x - start_x) * (rows - top) / (bottom - top)).astype(int)
    columns = middle[:, None] + np.arange(-reach - side, reach + side + 1)[None, :]
    strip = gray[rows[:, None], np.clip(columns, 0, gray.shape[1] - 1)].astype(float)
    # A line is darker than the paper on both sides of it, unlike a shadow or the edge of the page.
    inner = strip[:, side:-side]
    paper = np.minimum(strip[:, :-2 * side], strip[:, 2 * side:])
    dark = paper - inner > MIN_CONTRAST
    # The page may be bent or crooked, so the line can drift a little from row to row.
    dark = dark | np.roll(dark, 1, axis=1) | np.roll(dark, -1, axis=1)
    # Look at one staff space at a time: a line fills its height, words and noise only part of it.
    band = max(3, int(round(unit)))
    longest = run = 0
    for start in range(0, len(dark), band):
        run = 0 if dark[start:start + band].mean(axis=0).max() >= 0.8 else run + 1
        longest = max(longest, run)
    return longest * band / unit


def split_joined_systems(systems, image):
    """Split systems at gaps without a printed line. Returns how many were split off."""
    breaks = [[_longest_break(a, b, image) for a, b in zip(row.staffs, row.staffs[1:])] for row in systems]
    # On a page where the line can't be seen anywhere, its absence means nothing.
    if not any(gap <= JOINED for row in breaks for gap in row):
        return 0
    added = 0
    result = []
    for system, row in zip(systems, breaks):
        start = 0
        for index, gap in enumerate(row):
            if gap >= APART:
                result.append(type(system)(system.staffs[start:index + 1], []))
                start = index + 1
                added += 1
        result.append(type(system)(system.staffs[start:], []) if start else system)
    systems[:] = result
    return added
