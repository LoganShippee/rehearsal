"""Find printed clap and stomp names on a page ("Hand claps", "stomp and clap").

The note reader only sees five-line staffs, so a one- or two-line clapping staff is left out
of the scan. Its printed name is then the only sign that music is missing.
"""

import re

# Words that name the part by themselves, and words that only help name it.
_NAMES = {
    "clap", "claps", "clapping", "handclap", "handclaps", "stomp", "stomps", "stomping", "stamp", "stamps",
    "stamping", "snap", "snaps", "snapping", "patsch", "patschen", "patting",
}
_HELPERS = {
    "hand", "hands", "finger", "fingers", "foot", "feet", "thigh", "thighs", "knee", "knees", "chest", "body",
    "percussion", "optional", "opt", "and", "or", "pat", "pats", "tap", "taps", "all", "parts", "part",
}


def _words(tokens):
    return [w.casefold() for t in tokens for w in re.findall(r"[^\W\d_]+", t.get("text") or "")]


def is_clap_label(words):
    """True for a short run of words that only names clapping, stomping or body percussion."""
    if not words or len(words) > 6 or any(w not in _NAMES and w not in _HELPERS for w in words):
        return False
    if "body" in words and "percussion" in words:
        return True
    # "clap clap clap" is sung or shouted, not a name.
    return any(w in _NAMES for w in words) and len(set(words)) == len(words)


def _runs(tokens):
    """Split a line of words at wide gaps, so a name keeps apart from anything printed further along."""
    tokens = sorted((t for t in tokens or [] if (t.get("text") or "").strip()), key=lambda t: t["box"][0])
    runs = []
    for token in tokens:
        if runs:
            x, _, w, h = runs[-1][-1]["box"]
            if token["box"][0] - (x + w) <= 1.2 * h:
                runs[-1].append(token)
                continue
        runs.append([token])
    return runs


def find_clap_labels(lines, rows):
    """Return [{text, tokens, missingStaff}] for the clap names on a page.

    rows are the page's five-line staffs (homr_merge.read_staff_rows). missingStaff is True
    when no staff is printed where the name points.
    """
    if not rows:
        return []
    unit = min(row["height"] for row in rows)
    found = []
    printed = [t for line in lines or [] for t in line.get("tokens") or [] if re.search(r"[^\W\d_]{2}", t.get("text") or "")]
    for line in lines or []:
        for run in _runs(line.get("tokens")):
            words = _words(run)
            if not is_clap_label(words):
                continue
            right = run[-1]["box"][0] + run[-1]["box"][2]
            middle = sorted(t["box"][1] + t["box"][3] / 2 for t in run)[len(run) // 2]
            nearest = min(rows, key=lambda row: max(row["top"] - middle, middle - row["bottom"], 0))
            if right <= nearest["x0"] + 0.01 * (nearest["x1"] - nearest["x0"]):
                # In the margin, a name sits level with its own staff.
                missing = not nearest["top"] - 0.5 * unit <= middle <= nearest["bottom"] + 0.5 * unit
            else:
                to_above = min((middle - row["bottom"] for row in rows if row["y"] < middle), default=float("inf"))
                to_below = min((row["top"] - middle for row in rows if row["y"] >= middle), default=float("inf"))
                if to_above <= to_below:
                    # Under a staff it is most likely sung. A name there starts with a capital, near the
                    # start of the line, with no other words beside it.
                    beside = any(t not in run and abs(t["box"][1] + t["box"][3] / 2 - middle) < 0.8 * t["box"][3]
                                 for t in printed)
                    if len(words) == 1 or beside or run[0]["text"][:1].islower() \
                            or run[0]["box"][0] > nearest["x0"] + 0.25 * (nearest["x1"] - nearest["x0"]):
                        continue
                elif len(words) == 1 and run[0]["text"][:1].islower() and to_below > unit:
                    continue
                # Tilted photocopies make staffs look taller, so this is closer than a clean page needs.
                missing = to_below > 1.6 * unit
            found.append({"text": " ".join(words), "tokens": run, "missingStaff": missing})
    return found
