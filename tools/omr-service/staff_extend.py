"""Stretch staves that HOMR only partly detected, before their notes are read.

On copied or faded pages HOMR sometimes finds just one half of a staff. Everything on
the other half is then cut off: whole bars vanish, and so does the clef. The other
staves of the same system show how wide it should be.
"""

from statistics import median

# How far short of its system a staff must stop, as a share of the system's width.
MIN_SHORTFALL = 0.05
# How much of the missing stretch must show printed staff lines. Short staves that are
# really printed that way (an ossia, an extra line for a few bars) have blank paper there.
MIN_LINE_INK = 0.6


def _y_at(grid, x):
    return min(grid, key=lambda point: abs(point.x - x)).y


def _line_ink(image, points, unit):
    """Share of the staff lines at these points that are darker than the gaps beside them."""
    height, width = image.shape[:2]
    reach = max(1, round(unit * 0.3))
    half = max(2, round(unit * 0.5))
    hits = total = 0
    for point in points:
        x = int(round(point.x))
        columns = slice(max(0, x - half), min(width, x + half + 1))
        for y in point.y:
            y = int(round(y))
            if y - half - 1 < 0 or y + half + 2 > height or columns.stop <= columns.start:
                continue
            rows = image[y - half - 1:y + half + 2, columns].reshape(2 * half + 3, -1).mean(axis=1)
            middle = half + 1
            line = min(rows[middle - reach:middle + reach + 1])
            gap = max(rows[0], rows[-1])
            total += 1
            hits += gap - line > 25
    return hits / total if total else 0.0


def _stretch(staff, others, edge, step, image):
    """New grid points from the staff's end out to edge, or [] when no staff is printed there."""
    grid = staff.grid
    end = grid[0] if edge < grid[0].x else grid[-1]
    # Follow the neighbors' tilt, so the added part stays on the lines of a crooked page.
    guide = min(others, key=lambda other: abs(other.min_y - staff.min_y))
    guide_end = _y_at(guide.grid, end.x)[0]
    count = max(1, round(abs(edge - end.x) / step))
    points = []
    for i in range(1, count + 1):
        x = end.x + (edge - end.x) * i / count
        shift = _y_at(guide.grid, x)[0] - guide_end
        points.append(type(end)(x, [y + shift for y in end.y], end.angle))
    if _line_ink(image, points, float(staff.average_unit_size)) < MIN_LINE_INK:
        return []
    return points


def extend_short_staffs(systems, image):
    """Stretch partly detected staves to the width of their system. Returns how many changed."""
    changed = 0
    for system in systems:
        staffs = system.staffs
        if len(staffs) < 3:
            continue
        for index, staff in enumerate(staffs):
            others = [other for other in staffs if other is not staff]
            left = median(other.min_x for other in others)
            right = median(other.max_x for other in others)
            slack = MIN_SHORTFALL * (right - left)
            # A neighbor must span the missing part to show where the lines run.
            guides = [o for o in others if o.min_x <= left + slack and o.max_x >= right - slack]
            if not guides or len(staff.grid) < 2:
                continue
            step = max(1.0, median(b.x - a.x for a, b in zip(staff.grid, staff.grid[1:])))
            before = _stretch(staff, guides, left, step, image) if staff.min_x - left > slack else []
            after = _stretch(staff, guides, right, step, image) if right - staff.max_x > slack else []
            if not before and not after:
                continue
            wider = type(staff)(before[::-1] + staff.grid + after)
            wider.symbols = staff.symbols
            wider.is_grandstaff = staff.is_grandstaff
            staffs[index] = wider
            changed += 1
    return changed
