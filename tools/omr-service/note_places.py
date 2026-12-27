"""Where each note is really printed.

HOMR knows which notes there are, but only roughly where: its x can be off by a whole note or more, which puts
every word of a phrase one note late. The pitch says which line or space a note's head is on, so look along it in
the picture, for all the staves of a line of music together.

The browser's scanner has the same rules in tools/browser-scan/note-places.js (and findStaffs in lyric-place.js).
"""

import math
from pathlib import Path
import re
from statistics import median
import xml.etree.ElementTree as ET

POSITION = re.compile(r"imgpos:\s*(-?\d+),\s*(-?\d+)")
LETTERS = {"C": 0, "D": 1, "E": 2, "F": 3, "G": 4, "A": 5, "B": 6}
CLEFS = {"G": 4 * 7 + 4, "F": 3 * 7 + 3, "C": 4 * 7}
TREBLE_BOTTOM = CLEFS["G"] - 2
INK = 170
GRID = 2  # pixels between the places tried
FAR = 8  # staff spaces; being further than this from HOMR's guess counts no more against a place
DISTANCE_COST = 0.03


def find_staffs(dark):
    """The printed five-line staves: each one's middle (at the middle of the page), height and tilt.

    Looked for in narrow upright slices, so a crooked scan still shows level lines in each one. HOMR's own boxes
    can't be used: a piano's two staves share one, and a tilted staff stretches it.
    """
    import numpy as np

    height, width = dark.shape
    slices, slice_width = 16, width // 48
    thickest = max(6, width / 250)
    found = []
    for index in range(slices):
        left = round(width * (0.08 + 0.84 * (index + 0.5) / slices) - slice_width / 2)
        rows = dark[:, left:left + slice_width].sum(axis=1) >= slice_width * 0.75
        edges = np.flatnonzero(np.diff(np.concatenate(([0], rows.astype(np.int8), [0]))))
        lines = [(a + b - 1) / 2 for a, b in zip(edges[::2].tolist(), edges[1::2].tolist()) if b - a <= thickest]
        i = 0
        while i + 4 < len(lines):
            gaps = [lines[i + k] - lines[i + k - 1] for k in range(1, 5)]
            usual = median(gaps)
            if not width / 300 <= usual <= width / 60 or any(abs(gap - usual) > max(2, usual * 0.2) for gap in gaps):
                i += 1
                continue
            found.append((left + slice_width / 2, lines[i + 2], lines[i + 4] - lines[i]))
            i += 5
    groups = []
    for piece in sorted(found):
        group = next((g for g in groups if abs(g[-1][1] - piece[1]) < piece[2] * 0.3), None)
        if group:
            group.append(piece)
        else:
            groups.append([piece])
    staffs = []
    for group in groups:
        if len(group) < 5:
            continue
        slopes = [(b[1] - a[1]) / (b[0] - a[0])
                  for i, a in enumerate(group) for b in group[i + 1:] if b[0] - a[0] > width * 0.2]
        slope = max(-0.035, min(0.035, median(slopes))) if slopes else 0.0
        staffs.append({
            "x": width / 2, "y": median(y - slope * (x - width / 2) for x, y, _ in group),
            "height": median(h for _, _, h in group), "slope": slope,
        })
    return sorted(staffs, key=lambda staff: staff["y"])


def _read_notes(root):
    """Every note with its beat, its staff and how many steps it is above the staff's bottom line."""
    notes = []
    for p, part in enumerate(root.findall("part")):
        bottoms = {}
        divisions = 1.0
        for bar, measure in enumerate(part.findall("measure")):
            now = start = 0.0
            for item in measure:
                if item.tag == "attributes":
                    divisions = float(item.findtext("divisions") or divisions)
                    for clef in item.findall("clef"):
                        middle = CLEFS.get(clef.findtext("sign"))
                        if middle:
                            bottoms[clef.get("number") or "1"] = (
                                middle - 2 * (int(clef.findtext("line") or 2) - 1)
                                + 7 * int(clef.findtext("clef-octave-change") or 0))
                    continue
                if item.tag not in ("note", "backup", "forward"):
                    continue
                length = float(item.findtext("duration") or 0) / divisions
                if item.tag != "note":
                    now += length if item.tag == "forward" else -length
                    continue
                if item.find("chord") is None:
                    start = now
                    now += length
                comment = next((c for c in item if c.tag is ET.Comment and POSITION.search(c.text or "")), None)
                if comment is None or item.find("pitch") is None or any(item.find(t) is not None for t in ("grace", "cue")):
                    continue
                x, y = map(int, POSITION.search(comment.text).groups())
                staff = item.findtext("staff") or "1"
                step = int(item.findtext("pitch/octave")) * 7 + LETTERS[item.findtext("pitch/step")]
                notes.append({
                    "comment": comment, "staff": (p, staff), "voice": (p, item.findtext("voice")), "bar": bar,
                    "beat": start, "step": step - bottoms.get(staff, TREBLE_BOTTOM),
                    "type": item.findtext("type"), "x": x, "y": y,
                })
    return notes


def _ellipse(points, across, down, tilt=0.35):
    out = []
    for r, angle in points:
        x, y = across * r * math.cos(angle), down * r * math.sin(angle)
        out.append((x * math.cos(tilt) + y * math.sin(tilt), y * math.cos(tilt) - x * math.sin(tilt)))
    return out


def _circle(r, n):
    return [(r, 2 * math.pi * i / n) for i in range(n)]


# In staff spaces from the middle of a head: what is black, what is white, and what is clear on each side.
_SIDES = [(x, y) for x in (-1.1, -0.98, 0.98, 1.1) for y in (-0.22, 0.22)]
_FILLED = (_ellipse([(0, 0), *_circle(0.45, 6), *_circle(0.8, 12)], 0.62, 0.42), [], _SIDES)
_HALF = (_ellipse(_circle(1, 16), 0.58, 0.4),
         _ellipse([(0.25, 0.5), (0.25, 3.6), (0.4, 0), (0.4, math.pi)], 0.58, 0.4), _SIDES)
_WHOLE = (_ellipse(_circle(1, 16), 0.78, 0.42, 0), _ellipse([(0.2, 0.8), (0.2, 4)], 0.7, 0.4, 0),
          [(x * 1.25, y) for x, y in _SIDES])


def _heads_along(dark, staff, step, shape):
    """How much each place along one line or space looks like a note head, 0 to 1."""
    import numpy as np

    height, width = dark.shape
    space = staff["height"] / 4
    xs = np.arange(0, width, GRID)
    line = staff["y"] + staff["slope"] * (xs - staff["x"]) + staff["height"] / 2 - step * space / 2

    def share(points, ys):
        total = np.zeros(len(xs))
        for dx, dy in points:
            px, py = xs + round(dx * space), ys + round(dy * space)
            on_page = (px >= 0) & (px < width) & (py >= 0) & (py < height)
            total[on_page] += dark[py[on_page], px[on_page]]
        return total / max(1, len(points))

    black, white, sides = shape
    scores = np.zeros(len(xs))
    for nudge in (-0.2, 0, 0.2):
        ys = np.rint(line + round(nudge * space)).astype(int)
        inside = share(black, ys)
        score = inside - share(sides, ys) - 0.5 * share(white, ys)
        scores = np.maximum(scores, np.where(inside >= 0.6, score, 0))
    return scores


def _place_beats(beats, space, width):
    """The places for a line of music's beats, left to right, that together look most like its notes."""
    import numpy as np

    xs = np.arange(0, width, GRID)
    places = len(xs)
    apart = max(1, round(0.9 * space / GRID))
    before, came_from = None, []
    for b, beat in enumerate(beats):
        score = sum(beat["heads"]) - DISTANCE_COST * np.minimum(FAR, np.abs(xs - beat["x"]) / space)
        back = np.full(places, -1)
        if before is not None:
            # Where HOMR got one voice's rhythm wrong, notes printed together have different beats. Only notes of
            # one voice must be apart.
            voices = {note["voice"] for note in beats[b - 1]["notes"]}
            gap = apart if any(note["voice"] in voices for note in beat["notes"]) else 0
            best = np.maximum.accumulate(before)
            fresh = before > np.concatenate(([-np.inf], best[:-1]))
            best_at = np.maximum.accumulate(np.where(fresh, np.arange(places), 0))
            reach = np.full(places, -np.inf)
            reach[gap:] = best[:places - gap]
            back[gap:] = best_at[:places - gap]
            score = score + reach
        before = score
        came_from.append(back)
    if not np.isfinite(before.max()):
        return []  # more notes than fit across the page
    out = [int(before.argmax())]
    for back in reversed(came_from[1:]):
        out.append(int(back[out[-1]]))
    return [place * GRID for place in reversed(out)]


def _settle_line(notes, printed, dark):
    staffs = {}
    for key in dict.fromkeys(note["staff"] for note in notes):
        # HOMR's y is as rough as its x, but its staff is right.
        y = median(note["y"] for note in notes if note["staff"] == key)
        near = [staff for staff in printed if staff not in staffs.values() and abs(staff["y"] - y) < staff["height"] * 1.5]
        if near:
            staffs[key] = min(near, key=lambda staff: abs(staff["y"] - y))
    rows, beats = {}, {}
    for note in notes:
        if note["staff"] not in staffs:
            continue
        shape = {"half": _HALF, "whole": _WHOLE}.get(note["type"], _FILLED)
        row = (note["staff"], note["step"], id(shape))
        if row not in rows:
            rows[row] = _heads_along(dark, staffs[note["staff"]], note["step"], shape)
        beat = beats.setdefault((note["bar"], round(note["beat"], 2)), {"notes": [], "rows": {}})
        beat["notes"].append(note)
        beat["rows"][row] = rows[row]
    if not beats:
        return
    ordered = [beats[key] for key in sorted(beats)]
    for beat in ordered:
        beat["x"] = median(note["x"] for note in beat["notes"])
        beat["heads"] = list(beat["rows"].values())
    space = median(staff["height"] for staff in staffs.values()) / 4
    for beat, x in zip(ordered, _place_beats(ordered, space, dark.shape[1])):
        for note in beat["notes"]:
            staff = staffs[note["staff"]]
            y = staff["y"] + staff["slope"] * (x - staff["x"]) + staff["height"] / 2 - note["step"] * staff["height"] / 8
            note["comment"].text = POSITION.sub(f"imgpos: {x}, {round(y)}", note["comment"].text)


def settle_notes(root, dark):
    """Correct each note's printed place ("imgpos") from the picture (True where there is ink)."""
    notes = _read_notes(root)
    printed = find_staffs(dark)
    starts = sorted({0} | {
        bar for part in root.findall("part") for bar, measure in enumerate(part.findall("measure"))
        if any(mark.get("new-system") == "yes" for mark in measure.findall("print"))
    })
    for start, end in zip(starts, starts[1:] + [math.inf]):
        here = [note for note in notes if start <= note["bar"] < end]
        if here:
            _settle_line(here, printed, dark)


def settle_page_file(xml_path, image_path):
    """Settle one page's MusicXML file in place."""
    import cv2

    image = cv2.imread(str(image_path), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("The page image could not be opened.")
    root = ET.parse(xml_path, ET.XMLParser(target=ET.TreeBuilder(insert_comments=True))).getroot()
    settle_notes(root, image[:, :, 1] < INK)
    # Built in full first, so a failure can't leave half a file.
    Path(xml_path).write_bytes(ET.tostring(root, encoding="utf-8", xml_declaration=True))
