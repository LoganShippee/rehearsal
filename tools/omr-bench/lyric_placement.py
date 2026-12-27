"""
Lyric placement: is each sung syllable on the right beat?

The older "lyric" and "verse" scores only ask whether the right words are in the bar, so "sing now" on
beats 2 and 3 instead of 1 and 2 still scores 100. This one keys every syllable to its part, bar, verse,
moment in the bar and text. It is reported beside the older scores and never feeds into them.

Python 3.9+ standard library only.
"""

from __future__ import annotations

import re
import unicodedata
import xml.etree.ElementTree as ET
from fractions import Fraction
from typing import Any, Dict, List, NamedTuple, Optional, Tuple

# Quarter notes. Covers programs that round triplets to whole divisions, and stays well under a 64th note.
TOLERANCE = Fraction(1, 50)
MAX_EXAMPLES = 5


class Syllable(NamedTuple):
    verse: str
    text: str
    onset: Fraction   # quarter notes from the start of the bar


Key = Tuple[int, int, str, str]   # part, bar, verse, text


def _tag(el: ET.Element) -> str:
    return el.tag.rsplit("}", 1)[-1]


def _text(el: ET.Element, tag: str) -> str:
    return next(((ch.text or "").strip() for ch in el if _tag(ch) == tag), "")


def _number(text: str) -> Optional[Fraction]:
    try:
        return Fraction(text)
    except (ValueError, ZeroDivisionError):
        return None


def verse_label(number: str) -> str:
    """Verse number as printed. Some editions write "part1verse2", with 0 for a chorus (our verse 1)."""
    m = re.search(r"verse(\d+)$", number)
    return "1" if m and m.group(1) == "0" else (m.group(1) if m else number)


def _syllable_text(lyric: ET.Element) -> str:
    """Letters only. Two syllables sung on one note (an elision) are read as one."""
    joined = "".join(ch.text or "" for ch in lyric if _tag(ch) == "text")
    return re.sub(r"[\W\d_]", "", unicodedata.normalize("NFC", joined)).casefold()


def read_bar(measure: ET.Element, divisions: Fraction) -> Tuple[Dict[str, Any], Fraction]:
    """One bar's sung syllables and note starts, plus the divisions in force when it ends.

    Rests and gaps move time along, chord notes share their first note's start, and a grace note's word
    counts at the note it leads into. The same syllable repeated at one moment on one staff (on each note
    of a chord, or in two voices) is one printed word.
    """
    now = chord_start = Fraction(0)
    syllables: Dict[Tuple[str, Syllable], None] = {}
    starts = set()
    for el in measure:
        tag = _tag(el)
        if tag == "attributes":
            new = _number(_text(el, "divisions"))
            divisions = new if new and new > 0 else divisions
        elif tag in ("backup", "forward"):
            moved = (_number(_text(el, "duration")) or 0) / divisions
            now = max(Fraction(0), now - moved) if tag == "backup" else now + moved
        elif tag == "note":
            kinds = {_tag(ch) for ch in el}
            onset = chord_start if "chord" in kinds and "grace" not in kinds else now
            if not kinds & {"chord", "grace"}:
                length = _number(_text(el, "duration"))
                chord_start = now
                now += length / divisions if length is not None else 1
            if not kinds & {"rest", "grace"}:
                starts.add(onset)
            staff = _text(el, "staff") or "1"
            for lyric in (ch for ch in el if _tag(ch) == "lyric"):
                text = _syllable_text(lyric)
                if text:
                    syllables[(staff, Syllable(verse_label(lyric.get("number", "1")), text, onset))] = None
    return {"syllables": [s for _staff, s in syllables], "starts": sorted(starts)}, divisions


def _collect(parts: List[Dict[str, Any]]) -> Dict[Key, List[Fraction]]:
    found: Dict[Key, List[Fraction]] = {}
    for pi, part in enumerate(parts):
        for bi, bar in enumerate(part["measures"]):
            for s in bar["placement"]["syllables"]:
                found.setdefault((pi, bi, s.verse, s.text), []).append(s.onset)
    return {key: sorted(onsets) for key, onsets in found.items()}


def _match(gold: List[Fraction], cand: List[Fraction]) -> Tuple[int, List[Fraction], List[Fraction]]:
    """How many starts agree, and what is left on each side."""
    left_gold, left_cand = [], []
    i = j = hits = 0
    while i < len(gold) and j < len(cand):
        if abs(gold[i] - cand[j]) <= TOLERANCE:
            i, j, hits = i + 1, j + 1, hits + 1
        elif gold[i] < cand[j]:
            left_gold.append(gold[i])
            i += 1
        else:
            left_cand.append(cand[j])
            j += 1
    return hits, left_gold + gold[i:], left_cand + cand[j:]


def _same_starts(a: List[Fraction], b: List[Fraction]) -> bool:
    return len(a) == len(b) and all(abs(x - y) <= TOLERANCE for x, y in zip(a, b))


def grade_placement(
    gold_parts: List[Dict[str, Any]],
    cand_parts: List[Dict[str, Any]],
    bar_pairs: List[Tuple[Optional[int], Optional[int]]],
) -> Dict[str, Any]:
    """Compare every syllable's place. Uses the parts and bar pairs the main grader already matched up.

    score       F1 of syllables exactly right (0-100), or None when neither side has words
    onBeat      of the right words found in the right bar and verse, the share on the right beat, or None
    shifted     right word, bar and verse, wrong moment; shiftedSameRhythm counts those in bars whose note
                starts all match, so the word moved rather than the note
    missing     gold syllables not in that bar and verse (misread, dropped, or in another bar or verse)
    extra       scanned syllables with no gold partner
    unpaired    how many of the missing ones sit in a part or bar the scan has no partner for
    """
    gold_bar_of = {c: g for g, c in bar_pairs if g is not None and c is not None}
    cand_bar_of = {g: c for c, g in gold_bar_of.items()}
    gold = _collect(gold_parts)
    cand: Dict[Key, List[Fraction]] = {}
    extra = 0
    for (pi, bi, verse, text), onsets in _collect(cand_parts).items():
        if pi < len(gold_parts) and bi in gold_bar_of:
            cand[(pi, gold_bar_of[bi], verse, text)] = onsets
        else:
            extra += len(onsets)

    n_gold = sum(map(len, gold.values()))
    n_cand = sum(map(len, cand.values())) + extra
    right = shifted = shifted_same_rhythm = missing = unpaired = 0
    examples: List[Dict[str, Any]] = []
    for key in sorted(set(gold) | set(cand)):
        pi, bi, verse, text = key
        hits, left_gold, left_cand = _match(gold.get(key, []), cand.get(key, []))
        moved = min(len(left_gold), len(left_cand))
        right += hits
        shifted += moved
        missing += len(left_gold) - moved
        extra += len(left_cand) - moved
        if pi >= len(cand_parts) or bi not in cand_bar_of:
            unpaired += len(left_gold)
        if not moved:
            continue
        gold_bar = gold_parts[pi]["measures"][bi]
        cand_bar = cand_parts[pi]["measures"][cand_bar_of[bi]]
        same = _same_starts(gold_bar["placement"]["starts"], cand_bar["placement"]["starts"])
        shifted_same_rhythm += moved if same else 0
        for want, got in zip(left_gold, left_cand):
            if len(examples) < MAX_EXAMPLES:
                examples.append({
                    "part": gold_parts[pi]["name"], "measure": gold_bar["number"], "verse": verse,
                    "syllable": text, "expectedQuarter": round(float(want), 3), "actualQuarter": round(float(got), 3),
                    "sameRhythm": same,
                })
    found = right + shifted
    return {
        "score": round(200.0 * right / (n_gold + n_cand), 2) if n_gold + n_cand else None,
        "onBeat": round(100.0 * right / found, 2) if found else None,
        "gold": n_gold, "scanned": n_cand, "right": right,
        "shifted": shifted, "shiftedSameRhythm": shifted_same_rhythm,
        "missing": missing, "extra": extra, "unpaired": unpaired,
        "examples": examples,
    }


# ---- Report and baseline ----

COLUMNS = ("Piece", "Scan", "Place", "On beat", "Lyric", "Verse", "Gold", "Right", "Shifted", "Same rhythm", "Missing", "Extra", "Change")


def _shown(value: Optional[float]) -> str:
    return "n/a" if value is None else f"{value:.1f}"


def _change(result: Dict[str, Any], baseline: Dict[str, Any]) -> str:
    base = baseline.get("pieces", {}).get(result["name"])
    if base is None:
        return "new"
    if base.get("scan") != result["scanSource"] or base.get("postprocessed") != result["postprocessed"]:
        return "not comparable"
    was, now = base["placement"]["score"], result["lyricPlacement"]["score"]
    return "n/a" if was is None or now is None else f"{now - was:+.2f}"


def report_rows(results: List[Dict[str, Any]], baseline: Dict[str, Any]) -> List[List[str]]:
    rows = []
    for r in results:
        p, d = r["lyricPlacement"], r["dimensions"]
        rows.append([
            r["name"], r["scanSource"], _shown(p["score"]), _shown(p["onBeat"]), _shown(d["lyric"]), _shown(d["verse"]),
            *(str(p[k]) for k in ("gold", "right", "shifted", "shiftedSameRhythm", "missing", "extra")), _change(r, baseline),
        ])
    return rows


def source_line(results: List[Dict[str, Any]]) -> str:
    fresh = sum(r["scanSource"] == "fresh" for r in results)
    return (f"{len(results) - fresh} stored scan output(s), {fresh} fresh scan(s). "
            "Stored outputs show how an earlier scan compares with gold, not what the reader does today.")


def print_section(results: List[Dict[str, Any]], baseline: Dict[str, Any]) -> None:
    rows = [list(COLUMNS)] + report_rows(results, baseline)
    widths = [max(len(row[i]) for row in rows) for i in range(len(COLUMNS))]
    print("\nLyric placement (separate from the scores above)")
    print(source_line(results))
    for row in rows:
        print(" | ".join([row[0].ljust(widths[0])] + [cell.rjust(w) for cell, w in zip(row[1:], widths[1:])]))
    for r in results:
        for e in r["lyricPlacement"]["examples"][:1]:
            print(f"  - {r['name']}: {e['part']} m.{e['measure']} v.{e['verse']} \"{e['syllable']}\" "
                  f"belongs {e['expectedQuarter']:g} quarter(s) into the bar, scanned at {e['actualQuarter']:g}")


def markdown_section(results: List[Dict[str, Any]], baseline: Dict[str, Any]) -> List[str]:
    return [
        "", "## Lyric placement", "", source_line(results), "",
        "| " + " | ".join(COLUMNS) + " |", "|" + "---|" * len(COLUMNS),
        *("| " + " | ".join(row) + " |" for row in report_rows(results, baseline)),
    ]


def baseline_data(results: List[Dict[str, Any]]) -> Dict[str, Any]:
    def numbers(p: Dict[str, Any]) -> Dict[str, Any]:
        return {k: v for k, v in p.items() if k != "examples"}

    return {
        "version": 1,
        "pieces": {
            r["name"]: {
                "scan": r["scanSource"],
                "postprocessed": r["postprocessed"],
                "placement": numbers(r["lyricPlacement"]),
                "rawPlacement": numbers(r["rawLyricPlacement"]),
            }
            for r in results
        },
    }
