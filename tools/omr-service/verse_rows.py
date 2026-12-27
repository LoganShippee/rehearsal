"""Which notes a line of words belongs to, and which verse it is.

Choir music often prints verse 1 under the staff and the next verses below it. Lines of
words are worked out one staff at a time here; homr_vision.py then puts them on the notes.
"""

import re
from statistics import median

USUAL_REACH = 3.6  # staff heights below a staff that can still hold its words
# Chord names over the piano ("Fsus", "Dm"). Alone, "E" and "Eb" can be syllables (E-wig-keit, Eb-en-e-zer).
CHORD_NAME = re.compile(r"[A-G][#b♯♭]?(?:m|maj|min|sus|dim|aug|add)?")
SURE_CHORD = re.compile(r"[A-G][#b♯♭]?(?:maj|min|sus|dim|aug)|[BCDFG][#b♯♭]?m|[A-G][#b♯♭]m")
NON_LYRIC_LINE = re.compile(
    r"^(?:(?:treble|voice)\s+[iv12]+|all\s+voices(?:\s+in\s+unison)?|unison\s*\(?optional\s+solo\)?|a\s+tempo|ad\s+lib|sempre\s+sim)$|\b(?:isbn|ismn|upc|fischer)\b",
    re.IGNORECASE,
)
NON_LYRIC_WORDS = {
    "a", "tempo", "rit", "rall", "accel", "dim", "poco", "molto", "espr", "legato",
    "staccato", "dolce", "sempre", "sim", "ad", "lib", "unison", "solo", "divisi", "tutti", "opt", "optional",
    "f", "ff", "fff", "p", "pp", "ppp", "mp", "mf", "fp", "sfz", "ped", "pedal",
    "cresc", "decresc", "treble", "voice", "voices", "piano", "soprano", "alto", "tenor", "bass",
    "sa", "sab", "satb", "ssa", "ssaa", "ttbb",
    "i", "ii", "iii", "iv", "isbn", "ismn", "upc", "fischer", "ascap", "bmi",
}


def without_chords(row):
    """A printed line with its chord names or non-lyric labels taken out; nothing is left of a line
    that is mostly chord names or a tempo/part/publisher label.
    The same rule is withoutChords in tools/browser-scan/lyric-place.js."""
    texts = [re.sub(r"\W+$", "", hit[3]) for hit in row]
    if NON_LYRIC_LINE.search(" ".join(texts).strip()):
        return []
    if texts and all(text.lower() in NON_LYRIC_WORDS for text in texts):
        return []
    if 2 * sum(bool(CHORD_NAME.fullmatch(text)) for text in texts) > len(row):
        return []
    return [hit for hit, text in zip(row, texts) if not SURE_CHORD.fullmatch(text)]


def reach_below(staff, staffs):
    """How far under a staff its words can go: with many verses, nearly to the next staff."""
    below = [other["y"] for other in staffs if other["y"] > staff["y"] + 0.5 * staff["height"]]
    if not below:
        return USUAL_REACH * staff["height"]
    room = min(below) - staff["y"] - 0.9 * staff["height"]
    return max(USUAL_REACH * staff["height"], min(room, 8 * staff["height"]))


def group_rows(hits, staff_height, scale):
    """Sort words (distance from the staff first in each) into printed lines, top to bottom."""
    rows = []
    for hit in sorted(hits, key=lambda h: h[0]):
        if rows and hit[0] - median(h[0] for h in rows[-1]) < max(20 * scale, staff_height * 0.24):
            rows[-1].append(hit)
        else:
            rows.append([hit])
    rows = [row for row in map(without_chords, rows) if len(row) > 1]
    # Past the usual reach, only keep lines that carry straight on from the verse above.
    for i in range(1, len(rows)):
        gap = _row_y(rows[i]) - _row_y(rows[i - 1])
        if _row_y(rows[i]) > USUAL_REACH * staff_height and gap > 1.5 * _spacing(rows[:i], staff_height):
            return rows[:i]
    return rows


def _row_y(row):
    return median(hit[0] for hit in row)


def _spacing(rows, staff_height):
    gaps = [_row_y(b) - _row_y(a) for a, b in zip(rows, rows[1:])]
    return min(gaps) if gaps else 0.7 * staff_height


def own_words_stretch(upper, lower, sung):
    """The (left, right) stretch where the upper voice sings words printed above the staff, or None.

    A title or Bible verse above a hymn is not sung. There the two voices share their notes,
    so few notes belong to the lower voice alone.
    """
    sung = {id(note) for note in sung}
    xs = [x for x, note in upper if id(note) in sung]
    if len(xs) < min(4, max(2, 0.3 * len(upper))):
        return None
    left, right = min(xs), max(xs)
    apart = sum(left <= x <= right for x, _ in lower)
    return (left, right) if apart >= 0.4 * sum(left <= x <= right for x, _ in upper) else None


def singing_notes(upper, lower, staff_height, upper_words=None):
    """The notes that take the words under a staff with two voices.

    Both voices share those words unless the upper voice has its own above the staff.
    upper_words is the (left, right) stretch where it does.
    """
    def own_words(x):
        return upper_words is not None and upper_words[0] <= x <= upper_words[1]

    shared = [(x, note) for x, note in upper if not own_words(x)]
    # Two noteheads side by side are still one beat, and one syllable.
    beside = 0.35 * staff_height
    return shared + [
        (x, note) for x, note in lower if all(abs(x - other) > beside for other, _ in shared)
    ]


def printed_number(row, marks, staff_height):
    """The number printed in front of a line of words, or None."""
    left = min(hit[1] - hit[2] for hit in row)
    y = _row_y(row)
    near = [
        mark for mark in marks
        if abs(mark[0] - y) < 0.3 * staff_height and -0.5 * staff_height < left - mark[1] < 2.5 * staff_height
    ]
    return min(near, key=lambda mark: abs(mark[0] - y))[2] if near else None


class VerseNumbers:
    """Remembers the verses printed so far, so later lines of music keep the same numbers."""

    def __init__(self):
        self.verses = []
        self.spacing = None  # between two verses, in staff heights

    def number(self, rows, marks, staff_height):
        """A verse number for each line of words, top to bottom."""
        if not rows:
            return []
        ys = [_row_y(row) / staff_height for row in rows]
        printed = [printed_number(row, marks, staff_height) for row in rows]
        gaps = [b - a for a, b in zip(ys, ys[1:])]
        spacing = min(gaps) if gaps else None
        if spacing and self.spacing and spacing > 1.5 * self.spacing:
            spacing = self.spacing
        # A double gap means the line between was not read. It still counts.
        slots = [0]
        for gap in gaps:
            slots.append(slots[-1] + max(1, round(gap / spacing)))

        numbers = self._from_printed(slots, printed)
        if numbers is None and len(rows) == 1:
            numbers = list(self.verses) if len(self.verses) == 1 else [1]
        elif numbers is None:
            if slots[-1] < len(self.verses):
                numbers = [self.verses[slot] for slot in slots]
            elif len(rows) <= len(self.verses):
                numbers = self.verses[:len(rows)]
            else:
                numbers = list(range(1, len(rows) + 1))
        if any(printed) or len(numbers) > len(self.verses):
            self.verses = list(numbers)
            self.spacing = spacing or self.spacing
        return numbers

    @staticmethod
    def _from_printed(slots, printed):
        known = [i for i, number in enumerate(printed) if number]
        if not known:
            return None
        numbers = []
        for i, slot in enumerate(slots):
            nearest = min(known, key=lambda k: abs(slots[k] - slot))
            numbers.append(printed[nearest] + slot - slots[nearest])
        if numbers[0] < 1 or any(b <= a for a, b in zip(numbers, numbers[1:])):
            return None  # misread numbers: count the lines instead
        return numbers


def is_echo(matches, above, lower_ids):
    """Small words for the other voice, sung while the line above rests or holds: not a new verse."""
    notes = {id(match[0]) for match in matches}
    if not above or not notes:
        return False
    shared = notes & {id(match[0]) for match in above}
    return not shared and len(notes & lower_ids) >= 0.6 * len(notes)


def chorus_start(rows, index):
    """Where a line carries on alone after (or before) every verse stops: that part is the chorus.

    Returns a test for x, or None. rows are lists of matched x positions.
    """
    others = [xs for i, xs in enumerate(rows) if i != index and xs]
    if len(others) < 1 or not rows[index]:
        return None
    last, first = max(max(xs) for xs in others), min(min(xs) for xs in others)
    if sum(x > last for x in rows[index]) >= 3:
        return lambda x: x > last
    if sum(x < first for x in rows[index]) >= 3:
        return lambda x: x < first
    return None
