"""Local Scan & Fix experiment using HOMR 1.0.0 and macOS Vision."""

import argparse
from concurrent.futures import ThreadPoolExecutor, wait
import json
import os
from pathlib import Path
import re
import shutil
from statistics import median
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET

_SCRIPT_DIR = str(Path(__file__).resolve().parent)
if _SCRIPT_DIR not in sys.path:
    sys.path.insert(0, _SCRIPT_DIR)

from homr_merge import (  # noqa: E402
    emit_page_ready,
    emit_progress,
    extract_page_measure_boxes,
    extract_page_note_dots,
    find_line_labels,
    merge_pages_with_maps,
    parse_scan_hints,
    parse_staff_boxes_file,
    png_dimensions,
    read_staff_rows,
    resolve_slots_in_layout,
    summarize_page_xml,
)
from body_percussion import find_clap_labels  # noqa: E402
from ocr_tiers import extract_pdf_page_ocr, run_tiered_page_ocr  # noqa: E402
from speckle import fill_page_file  # noqa: E402
from staff_extend import extend_short_staffs  # noqa: E402
from verse_rows import (  # noqa: E402
    VerseNumbers,
    chorus_start,
    group_rows,
    is_echo,
    own_words_stretch,
    reach_below,
    singing_notes,
)

POSITION = re.compile(r"imgpos: (-?\d+), (-?\d+)")
WORD = re.compile(r"[^\W\d_]+(?:['’][^\W\d_]+)*([.,!?;:]?)")
MARKINGS = {"P", "J", "mf", "mt", "mp", "cresc", "S", "T", "B", "ALTO", "TENOR", "BASS", "SOPRANO"}
ABOVE_MARKINGS = {"a", "tempo", "rit", "rall", "accel", "dim", "poco", "molto", "espr", "legato", "staccato", "dolce", "f", "ff", "fff", "pp", "ppp", "fp", "sfz"}
RIGHTS_NOTICE = re.compile(
    r"[©℗]\W*\d{4}|\bcopyright\b\W*\d{4}|\ball rights reserved\b|"
    r"\bunauthori[sz]ed (?:copying|reproduction|duplication|use)\b|\bimportant notice\b|"
    r"\b(?:reprinted|used) by permission\b|\blicen[cs]ed (?:to|for)\b",
    re.IGNORECASE,
)
# Same cue words the server looks for in embedded PDF text (SPOKEN_CUE_WORDS).
# HOMR reads X-noteheads as pitched notes, so the printed word is the only
# reliable signal that a passage is spoken rather than sung.
SPOKEN_CUE_RE = re.compile(
    r"\b(spoken|speak|shout|shouted|whisper|whispered|clap|claps|snap|snaps|"
    r"stomp|chant|rhythmically|sprechstimme)\b",
    re.IGNORECASE,
)

_COMMON_LYRIC_WORDS = {
    "a", "i", "o", "oh", "to", "in", "on", "of", "at", "by", "up", "as", "is",
    "it", "be", "we", "me", "my", "no", "so", "go", "do", "or", "if", "he",
    "us", "an", "am", "all", "and", "the", "for", "you", "are", "not", "but",
    "now", "out", "our", "one", "can", "day", "way", "may", "let", "see", "say",
    "sing", "hold", "rise", "stop", "stay", "come", "look", "hear", "feel",
    "love", "life", "light", "night", "bright", "world", "stage", "heart",
    "voice", "song", "time", "free", "here", "there", "where", "when", "with",
    "from", "into", "over", "down", "high", "home", "more", "will", "just",
    "don't", "can't", "won't", "we'll", "i'll", "i'm", "it's", "you're", "we're",
    "they're", "that's", "there's", "he's", "she's", "let's", "didn't", "doesn't",
    "isn't", "aren't", "wasn't", "weren't", "haven't", "hasn't", "hadn't",
    "wouldn't", "couldn't", "shouldn't", "heav'n", "o'er", "ne'er", "e'er",
}
_GLUED_STARTERS = {
    "we", "we'll", "we're", "don't", "can't", "won't", "the", "i'll", "i'm",
    "it's", "you're", "on", "in", "to", "my", "so", "no", "all", "sing",
    "hold", "come", "look", "let's", "and", "for", "our", "you",
}
_DICT_WORDS_CACHE = None


def _get_dict_words():
    global _DICT_WORDS_CACHE
    if _DICT_WORDS_CACHE is not None:
        return _DICT_WORDS_CACHE
    words = set(_COMMON_LYRIC_WORDS)
    dict_path = Path("/usr/share/dict/words")
    if dict_path.is_file():
        try:
            for line in dict_path.read_text(encoding="utf-8", errors="ignore").splitlines():
                w = line.strip().lower()
                if len(w) >= 2 and w.isalpha():
                    words.add(w)
        except OSError:
            pass
    _DICT_WORDS_CACHE = words
    return words


def _split_glued_word(text):
    """Split glued OCR words (e.g. Don'tstop -> [Don't, stop]) while keeping real words intact."""
    raw = text.replace("’", "'")
    low = raw.lower()
    words = _get_dict_words()
    # OCR often glues the word "I" to the next one ("Iwill"); single-letter pieces are
    # skipped below, so split this case on its own. Real words like "Ice" stay whole.
    glued_i = re.fullmatch(r"I([a-z]{2,})", raw)
    if glued_i and low not in words and glued_i.group(1) in words:
        return ["I", glued_i.group(1)]
    if len(low) < 5:
        return [text]
    if low in words:
        return [text]

    n = len(low)
    dp = [None] * (n + 1)
    dp[0] = (0.0, [])
    for i in range(n):
        if dp[i] is None:
            continue
        base_score, base_parts = dp[i]
        for j in range(i + 2, n + 1):
            piece = low[i:j]
            if piece in words:
                is_common = piece in _COMMON_LYRIC_WORDS
                bonus = (j - i) * (2.2 if is_common else 1.2) - (2.0 if (j - i) == 2 and not is_common else 0.0) - 1.2
                cand = base_score + bonus
                if dp[j] is None or cand > dp[j][0]:
                    dp[j] = (cand, base_parts + [(i, j)])

    if dp[n] is None or not (2 <= len(dp[n][1]) <= 3):
        return [text]
    parts = dp[n][1]
    if max(j - i for i, j in parts) < 3:
        return [text]
    # Protect capitalized proper names (e.g. "Gruber") unless the first piece is a common lyric starter.
    first_piece = low[parts[0][0]:parts[0][1]]
    if raw[0].isupper() and not raw.isupper() and first_piece not in _GLUED_STARTERS:
        return [text]
    # Every piece must be a common word or >=4 letters so Latin/foreign words aren't shredded.
    if not all((low[i:j] in _COMMON_LYRIC_WORDS) or (j - i >= 4) for i, j in parts):
        return [text]
    if not any(low[i:j] in _COMMON_LYRIC_WORDS for i, j in parts):
        return [text]
    return [raw[i:j] for i, j in parts]


_DOT_BELOW_JUNK = re.compile(r"([A-Za-z]*?)([ẠạỊịỌọỤụẸẹIil1|'’]+)")
_LL_SUBJECTS = {"we", "you", "they", "he", "she", "it"}


def _repair_dot_junk(text):
    """Vision sometimes reads "I'll" as a run of dotted letters ("ỊiỊẠỊẠII", "WeạỊẠỊiI").

    English lyrics never use these letters, so read the run as "'ll" after a subject
    word, or as "I'll" on its own. Returns None when the token isn't this kind of junk.
    """
    if not any(c in "ẠạỊịỌọỤụẸẹ" for c in text):
        return None
    m = _DOT_BELOW_JUNK.fullmatch(text)
    if not m:
        return None
    prefix = m.group(1)
    if not prefix:
        return "I'll"
    if prefix.lower() in _LL_SUBJECTS:
        return prefix + "'ll"
    return None


def _split_line_tokens(tokens):
    """Expand glued tokens in a line, skipping continuations right after a hyphen."""
    out = []
    prev_hyphen = False
    for tok in tokens:
        repaired = _repair_dot_junk(tok.get("text", ""))
        if repaired:
            # A guess, so mark it uncertain for the editor to double-check.
            tok = dict(tok, text=repaired, uncertain=True)
        text = tok.get("text", "")
        pieces = [text] if prev_hyphen else _split_glued_word(text)
        prev_hyphen = bool(tok.get("hyphen"))
        if len(pieces) == 1:
            out.append((tok, True))
            continue
        x, y, w, h = tok["box"]
        total_chars = max(1, sum(len(p) for p in pieces))
        cur_x = x
        for idx, p in enumerate(pieces):
            pw = w * (len(p) / total_chars)
            nt = dict(tok)
            nt["text"] = p
            nt["box"] = [cur_x, y, pw, h]
            nt["hyphen"] = bool(tok.get("hyphen")) if idx == len(pieces) - 1 else False
            out.append((nt, idx == len(pieces) - 1))
            cur_x += pw
    return out


def spoken_cue_counts(lines):
    """Count spoken-performance cue words in Vision OCR lines.

    Lines are the OCR dicts from the vision tool ({text, tokens}); plain
    strings are accepted too. Returns [{text, count}] sorted like the
    server's PDF-text spokenCues so the two sources can merge.
    """
    counts = {}
    for line in lines or []:
        text = line.get("text", "") if isinstance(line, dict) else str(line)
        for match in SPOKEN_CUE_RE.finditer(text or ""):
            word = match.group(1).lower()
            counts[word] = counts.get(word, 0) + 1
    return [
        {"text": word, "count": count}
        for word, count in sorted(counts.items(), key=lambda item: (-item[1], item[0]))
    ]


def note_key(note):
    return (
        note.findtext("pitch/step"), note.findtext("pitch/alter") or "0",
        note.findtext("pitch/octave"), note.findtext("voice") or "1",
        note.findtext("staff") or "1", note.find("chord") is not None,
        note.find("grace") is not None, note.find("cue") is not None,
    )


def measure_structure(measure):
    return [
        (event.tag, event.find("pitch") is not None, note_key(event)[3:])
        for event in measure if event.tag in ("note", "backup", "forward")
    ]


_STEP_SEMI = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def _note_midi(note):
    step = note.findtext("pitch/step")
    octave = note.findtext("pitch/octave")
    if step not in _STEP_SEMI or octave is None:
        return None
    try:
        alter = int(float(note.findtext("pitch/alter") or 0))
        return (int(octave) + 1) * 12 + _STEP_SEMI[step] + alter
    except (ValueError, TypeError):
        return None


def _printed_x(note):
    for comment in note:
        position = POSITION.search(comment.text or "") if comment.tag is ET.Comment else None
        if position:
            return int(position.group(1))
    return None


def _beat_positions(page):
    """Map each note to the middle x of all notes on its beat, across every staff.

    The scanner's x for a single note can be off by a whole note's width, but notes on the
    same beat are printed in one vertical line, so the other staves outvote a bad reading.
    """
    beats = {}
    for part in page.findall("part"):
        divisions = 1.0
        for bar, measure in enumerate(part.findall("measure")):
            now = 0.0
            for item in measure:
                if item.tag == "attributes":
                    divisions = float(item.findtext("divisions") or divisions)
                    continue
                if item.tag not in ("note", "backup", "forward") or item.find("chord") is not None:
                    continue
                length = float(item.findtext("duration") or 0) / divisions
                if item.tag == "backup":
                    now -= length
                    continue
                if item.tag == "note" and item.find("pitch") is not None and item.find("grace") is None:
                    x = _printed_x(item)
                    if x is not None:
                        beats.setdefault((bar, round(now, 3)), []).append((x, item))
                now += length
    return {
        note: median(x for x, _ in notes)
        for notes in beats.values() if len(notes) >= 3
        for _, note in notes
    }


def _straighten_voice_x(notes):
    """Notes in one voice follow each other in time, so their x positions must rise too.

    Move only the stray notes, to between their neighbors. Sorting the whole bar instead
    lets one stray push every word after it onto the wrong note.
    """
    by_voice = {}
    for i, (_, _, note) in enumerate(notes):
        by_voice.setdefault(note.findtext("voice") or "1", []).append(i)
    out = list(notes)
    for idxs in by_voice.values():
        xs = [notes[i][0] for i in idxs]
        # The longest run already in order is the part to trust.
        runs = []
        for j, x in enumerate(xs):
            runs.append(max((runs[i] for i in range(j) if xs[i] < x), key=len, default=[]) + [j])
        keep = max(runs, key=len)
        step = min((xs[b] - xs[a] for a, b in zip(keep, keep[1:])), default=40) / 2
        for j, i in enumerate(idxs):
            if j in keep:
                continue
            before = max((k for k in keep if k < j), default=None)
            after = min((k for k in keep if k > j), default=None)
            if before is None:
                x = xs[after] - (after - j) * step
            elif after is None:
                x = xs[before] + (j - before) * step
            else:
                x = xs[before] + (xs[after] - xs[before]) * (j - before) / (after - before)
            out[i] = (x, *notes[i][1:])
    return out


def source_note_positions(source, target, staffs, beat_x):
    source_notes = source.findall("note[pitch]")
    target_notes = target.findall("note[pitch]")
    # Pitch and duration corrections can keep the original printed anchor.
    # If the edit changes the event sequence, require the original pitch order.
    if (list(map(note_key, source_notes)) != list(map(note_key, target_notes))
            and measure_structure(source) != measure_structure(target)):
        return
    positioned = {}
    for original, note in zip(source_notes, target_notes):
        if any(note.find(tag) is not None for tag in ("chord", "grace", "cue")):
            continue
        for comment in original:
            position = POSITION.search(comment.text or "") if comment.tag is ET.Comment else None
            if position:
                x, y = map(int, position.groups())
                x = beat_x.get(original, x)
                positioned.setdefault(note.findtext("staff") or "1", []).append((x, y, note))
                break
    for notes in positioned.values():
        center = median(y for _, y, _ in notes)
        measure_staff = min(staffs, key=lambda staff: abs(center - staff["y"]))
        anchored = abs(center - measure_staff["y"]) < measure_staff["height"]
        voices = sorted({note.findtext("voice") or "1" for _, _, note in notes})
        if not voices:
            continue
        if len(voices) == 1:
            primary_voice, secondary_voice = voices[0], None
        else:
            def _voice_rank(vid):
                vnotes = [(y, note) for _, y, note in notes if (note.findtext("voice") or "1") == vid]
                midis = [m for _, n in vnotes if (m := _note_midi(n)) is not None]
                # Higher median MIDI pitch = upper vocal line; fallback to higher on page (-y), then voice "1".
                pitch_key = median(midis) if midis else -median(y for y, _ in vnotes)
                return (pitch_key, 1 if vid == "1" else 0)
            ranked = sorted(voices, key=_voice_rank, reverse=True)
            primary_voice, secondary_voice = ranked[0], ranked[1]
        for x, y, note in _straighten_voice_x(notes):
            # A tied-over note is still holding the last word, so it never takes a new one.
            if _is_tied_stop(note):
                continue
            v = note.findtext("voice") or "1"
            if v != primary_voice and v != secondary_voice:
                continue
            staff = min(staffs, key=lambda staff: abs(y - staff["y"]))
            limit = 1.85 if anchored and staff is measure_staff else 1
            if abs(y - staff["y"]) < limit * staff["height"]:
                if v == primary_voice:
                    staff["notes"].append((x, note))
                else:
                    staff["lower_notes"].append((x, note))


def accompaniment_parts(score, hints=None, instrument_parts=(), piano_parts=()):
    """HOMR calls any two-staff part Piano, including paired choral staves."""
    norm_hints = parse_scan_hints(hints)
    if norm_hints["setup"] == "choir-acappella":
        return set()
    parts = [part for index, part in enumerate(score.findall("part")) if index not in instrument_parts]
    if len(parts) < 2:
        return set()
    sounds = {
        part.get("id"): part.findtext("score-instrument/instrument-sound", "")
        for part in score.findall("part-list/score-part")
    }
    bass = parts[-1]
    bass_id = bass.get("id")
    if sounds.get(bass_id) != "keyboard.piano" or not any(
        sounds.get(part.get("id")) == "voice" for part in parts[:-1]
    ):
        return set()
    # piano_parts were seen to have no words printed between or under their staffs.
    if norm_hints["setup"] == "choir-piano" or bass in [score.findall("part")[i] for i in piano_parts]:
        return {bass_id}
    # Repeated simultaneous pitches in the lower staff corroborate a piano
    # accompaniment. Two staves or a piano label alone don't establish it.
    bass_chord_measures = sum(
        any(note.findtext("staff") == "2" for note in measure.findall("note[chord]"))
        for measure in bass.findall("measure")
    )
    return {bass_id} if bass_chord_measures >= 3 else set()


def locate_notes(page, parts, offsets, staffs, excluded_parts, part_map=None, page_measures=None,
                 source_targets=None, bar_map=None):
    """bar_map says, bar by bar, which merged part each line went to; without it the whole page uses part_map."""
    beat_x = _beat_positions(page)
    for part_index, part in enumerate(page.findall("part")):
        if bar_map is not None:
            # Every part grows by the same number of bars per page, so any offset is the page's first bar.
            for index, source in enumerate(part.findall("measure")[:len(bar_map)]):
                target_index = bar_map[index].get(part_index)
                if target_index is None or not 0 <= target_index < len(parts):
                    continue
                bar = offsets[target_index] + index
                if source_targets is not None:
                    target = source_targets[target_index].get(bar)
                elif target_index in excluded_parts or bar >= len(parts[target_index]):
                    target = None
                else:
                    target = parts[target_index][bar]
                if target is not None:
                    source_note_positions(source, target, staffs, beat_x)
            continue
        target_index = part_map.get(part_index) if part_map is not None else part_index
        if target_index is None or target_index < 0 or target_index >= len(parts):
            continue
        if source_targets is None and target_index in excluded_parts:
            continue
        measures = part.findall("measure")
        start = offsets[target_index]
        if source_targets is None:
            targets = parts[target_index][start:start + len(measures)]
        else:
            targets = (source_targets[target_index].get(start + index) for index in range(len(measures)))
        for source, target in zip(measures, targets):
            if target is not None:
                source_note_positions(source, target, staffs, beat_x)
    if page_measures is not None:
        for idx in range(len(offsets)):
            offsets[idx] += page_measures
    else:
        for part_index, part in enumerate(page.findall("part")[:len(parts)]):
            target_index = part_map.get(part_index, part_index) if part_map is not None else part_index
            if 0 <= target_index < len(offsets):
                offsets[target_index] += len(part.findall("measure"))


def lyric_lines(lines, staffs):
    last_staff = max(staffs, key=lambda staff: staff["y"])
    # A piano's two staves count as one tall staff, so measure from its bottom line, not by its height.
    footer_region = last_staff["y"] + 0.5 * last_staff["height"]
    # A lone © can be a misread letter in the words under the staff, so it has to sit lower.
    stray_region = footer_region + 0.7 * min(staff["height"] for staff in staffs)
    candidates = []
    footer_start = float("inf")
    for line in lines:
        tokens = line["tokens"]
        if not tokens:
            continue
        baseline = median(token["box"][1] + token["box"][3] / 2 for token in tokens)
        notice = RIGHTS_NOTICE.search(line["text"])
        below_music = baseline > footer_region
        if (
            notice
            or (below_music and re.search(r"\bcopyright\b", line["text"], re.IGNORECASE))
            or (baseline > stray_region and re.search(r"[©℗]", line["text"]))
        ):
            if below_music:
                footer_start = min(footer_start, baseline)
            continue
        candidates.append((baseline, line))
    return [line for baseline, line in candidates if baseline < footer_start]


def collect_lyric_rows(ocr, staffs):
    width, height = ocr["width"], ocr["height"]
    scale = width / 2500
    slopes = []
    lines = lyric_lines(ocr["lines"], staffs)
    for line in lines:
        boxes = [token["box"] for token in line["tokens"] if token["box"][2] > 5 * scale]
        if len(boxes) >= 4:
            first, last = boxes[0], boxes[-1]
            dx = last[0] - first[0]
            if dx > 325 * scale:
                slopes.append((last[1] + last[3] / 2 - first[1] - first[3] / 2) / dx)
    slope = max(-0.035, min(0.035, median(slopes))) if slopes else 0

    for line in lines:
        punctuation = WORD.findall(line["text"])
        orig_len = len(line["tokens"])
        expanded = _split_line_tokens(line["tokens"])
        orig_idx = 0
        for token, is_orig_end in expanded:
            punct = punctuation[orig_idx] if (is_orig_end and len(punctuation) == orig_len and orig_idx < orig_len) else ""
            if is_orig_end:
                orig_idx += 1
            word = token["text"]
            if not WORD.search(word):
                continue
            x, y, word_width, word_height = token["box"]
            x += word_width / 2
            y += word_height / 2
            if not 0.004 * height <= word_height <= 0.025 * height:
                continue
            if word in MARKINGS or not 0.10 * width < x < 0.966 * width:
                continue
            if word_width <= 11 * scale and word.casefold() not in {"a", "e", "i", "o", "u", "y"}:
                continue
            preceding = []
            for staff in staffs:
                delta = y - staff["y"] - slope * (x - staff["x"])
                if 0.49 * staff["height"] < delta:
                    preceding.append((delta, staff))
            below_matched = False
            if preceding:
                dy, staff = min(preceding, key=lambda pair: pair[0])
                if (
                    dy <= reach_below(staff, staffs)
                    and (staff["notes"] or staff["lower_notes"])
                    and not any(
                        other["y"] > staff["y"]
                        and y - other["y"] - slope * (x - other["x"]) >= -0.5 * other["height"]
                        for other in staffs
                    )
                ):
                    if punct:
                        word += punct
                    tolerance = min(82 * scale, word_width * 0.32 + 38 * scale)
                    staff["hits"].append((dy, x, tolerance, word, token["hyphen"], bool(token.get("uncertain"))))
                    below_matched = True
            if below_matched or word.casefold() in ABOVE_MARKINGS:
                continue
            following = []
            for staff in staffs:
                if not staff.get("lower_notes"):
                    continue
                delta_above = staff["y"] + slope * (x - staff["x"]) - y
                if 0.49 * staff["height"] < delta_above:
                    following.append((delta_above, staff))
            if not following:
                continue
            dy_above, staff = min(following, key=lambda pair: pair[0])
            if dy_above > 2.2 * staff["height"] or not staff["notes"]:
                continue
            if any(
                other["y"] < staff["y"]
                and other["y"] + slope * (x - other["x"]) + 0.5 * other["height"] >= y
                for other in staffs
            ):
                continue
            if punct:
                word += punct
            tolerance = min(82 * scale, word_width * 0.32 + 38 * scale)
            staff["above_hits"].append((dy_above, x, tolerance, word, token["hyphen"], bool(token.get("uncertain"))))

    for mark in ocr.get("verseNumbers") or []:
        x, y, mark_width, mark_height = mark["box"]
        x += mark_width / 2
        y += mark_height / 2
        above = [(y - staff["y"] - slope * (x - staff["x"]), staff) for staff in staffs]
        above = [(dy, staff) for dy, staff in above if dy > 0.49 * staff["height"]]
        if above:
            dy, staff = min(above, key=lambda pair: pair[0])
            staff["verse_marks"].append((dy, x, mark["number"]))


def _is_tied_stop(note):
    return (
        any(tie.get("type") == "stop" for tie in note.findall("tie"))
        or any(tied.get("type") == "stop" for tied in note.findall("notations/tied"))
    )


def _fill_between_anchor_gaps(words, notes, anchors, gap_mult=2.2):
    if len(anchors) < 2:
        return anchors
    filled = []
    for idx in range(len(anchors) - 1):
        wi, nj = anchors[idx]
        filled.append((wi, nj))
        nwi, nnj = anchors[idx + 1]
        g_words = list(range(wi + 1, nwi))
        g_notes = [k for k in range(nj + 1, nnj) if not _is_tied_stop(notes[k][1])]
        gw, gn = len(g_words), len(g_notes)
        if not (1 <= gw <= 4 and gw <= gn <= gw + 2):
            continue
        if gw == gn:
            if all(
                abs(words[w_i][1] - notes[n_j][0]) <= words[w_i][2] * gap_mult
                for w_i, n_j in zip(g_words, g_notes)
            ):
                filled.extend(zip(g_words, g_notes))
        else:
            gs = [[0.0] * (gn + 1) for _ in range(gw + 1)]
            gc = [bytearray(gn + 1) for _ in range(gw + 1)]
            for a, w_i in enumerate(g_words, 1):
                wx, wtol = words[w_i][1], words[w_i][2] * gap_mult
                for b, n_j in enumerate(g_notes, 1):
                    sw, sn = gs[a - 1][b], gs[a][b - 1]
                    best, ch = (sw, 1) if sw >= sn else (sn, 2)
                    dist = abs(wx - notes[n_j][0]) / wtol
                    if dist < 1:
                        score = gs[a - 1][b - 1] + 1 - dist ** 2
                        if score > best:
                            best, ch = score, 3
                    gs[a][b], gc[a][b] = best, ch
            sub = []
            a, b = gw, gn
            while a and b:
                ch = gc[a][b]
                if ch == 3:
                    sub.append((g_words[a - 1], g_notes[b - 1]))
                if ch != 2:
                    a -= 1
                if ch != 1:
                    b -= 1
            filled.extend(reversed(sub))
    filled.append(anchors[-1])
    return filled


def match_lyric_row_with_confidence(row, notes):
    """Choose one-to-one matches in reading order, marking gap-filled or uncertain OCR matches."""
    notes = sorted(notes, key=lambda anchor: anchor[0])
    words = sorted(row, key=lambda token: token[1])
    if not words:
        return []
    left = min(w[1] - w[2] for w in words)
    right = max(w[1] + w[2] for w in words)
    notes = [(x, note) for x, note in notes if left <= x <= right]
    scores = [[0.0] * (len(notes) + 1) for _ in range(len(words) + 1)]
    choices = [bytearray(len(notes) + 1) for _ in range(len(words) + 1)]
    for i, w in enumerate(words, 1):
        x, tolerance = w[1], w[2]
        for j, (note_x, _) in enumerate(notes, 1):
            skipped_word, skipped_note = scores[i - 1][j], scores[i][j - 1]
            best, choice = (skipped_word, 1) if skipped_word >= skipped_note else (skipped_note, 2)
            distance = abs(x - note_x) / tolerance
            if distance < 1:
                matched = scores[i - 1][j - 1] + 1 - distance ** 2
                if matched > best:
                    best, choice = matched, 3
            scores[i][j], choices[i][j] = best, choice
    anchors = []
    i, j = len(words), len(notes)
    while i and j:
        choice = choices[i][j]
        if choice == 3:
            anchors.append((i - 1, j - 1))
        if choice != 2:
            i -= 1
        if choice != 1:
            j -= 1
    anchors.reverse()
    anchor_set = set(anchors)
    filled = _fill_between_anchor_gaps(words, notes, anchors)
    out = []
    for wi, nj in filled:
        w = words[wi]
        tok_uncertain = bool(w[5]) if len(w) > 5 else False
        is_gap_fill = (wi, nj) not in anchor_set
        out.append((notes[nj][1], w[3], w[4], tok_uncertain or is_gap_fill))
    return out


def match_lyric_row(row, notes):
    """Choose one-to-one matches in reading order across a printed lyric row."""
    return [(note, word, hyphen) for note, word, hyphen, _ in match_lyric_row_with_confidence(row, notes)]


def add_lyrics(score_path, pages, page_part_maps=None, page_measure_counts=None, hints=None,
               source_targets=None, page_bar_maps=None, instrument_parts=(), source_parts=None,
               piano_parts=(), page_nums=None):
    score = ET.parse(score_path)
    score_parts = score.findall("part")
    parts = [part.findall("measure") for part in score_parts]
    accompaniment = accompaniment_parts(
        score, hints=hints, instrument_parts=instrument_parts, piano_parts=piano_parts)
    excluded_parts = {index for index, part in enumerate(score_parts) if part.get("id") in accompaniment}
    excluded_parts.update(instrument_parts)
    if source_targets is not None:
        # Look bars up by where their music was scanned; whether they take words depends on where it is now.
        found = [{} for _ in parts]
        for index, (origins, measures) in enumerate(zip(source_targets, parts)):
            if index in excluded_parts:
                continue
            homes = source_parts[index] if source_parts is not None else [index] * len(measures)
            for origin, home, bar in zip(origins, homes, measures):
                if origin is not None and home is not None:
                    found[home][origin] = bar
        source_targets = found
    offsets = [0] * len(parts)
    attached = 0
    cue_counts = {}
    clap_cues = {}
    verse_numbers = VerseNumbers()
    for page_idx, (image, page) in enumerate(pages):
        part_map = (
            page_part_maps[page_idx]
            if page_part_maps is not None and page_idx < len(page_part_maps)
            else None
        )
        page_m = (
            page_measure_counts[page_idx]
            if page_measure_counts is not None and page_idx < len(page_measure_counts)
            else None
        )
        ocr_path = image.with_suffix(".ocr.json")
        staff_path = image.with_suffix(".txt")
        if not ocr_path.exists() or not staff_path.exists() or not staff_path.stat().st_size:
            if page_m is not None:
                for idx in range(len(offsets)):
                    offsets[idx] += page_m
            else:
                for index, part in enumerate(page.findall("part")[:len(parts)]):
                    offsets[index] += len(part.findall("measure"))
            continue
        ocr = json.loads(ocr_path.read_text())
        # Spoken cues sit above the staff, outside the lyric lanes below, so
        # count them from the raw OCR lines before any lyric filtering.
        for cue in spoken_cue_counts(ocr.get("lines")):
            cue_counts[cue["text"]] = cue_counts.get(cue["text"], 0) + cue["count"]
        staff_text = staff_path.read_text()
        rows = read_staff_rows(staff_text, ocr["width"], ocr["height"])
        labels = find_line_labels(ocr["lines"], rows)
        claps = find_clap_labels(ocr["lines"], rows)
        for clap in claps:
            cue = clap_cues.setdefault(clap["text"], {"text": clap["text"], "count": 0, "kind": "percussion", "missingPages": []})
            cue["count"] += 1
            page_num = page_nums[page_idx] if page_nums else page_idx + 1
            if clap["missingStaff"] and page_num not in cue["missingPages"]:
                cue["missingPages"].append(page_num)
        if labels or claps:
            # "C Instrument", "All voices in unison" and "Hand claps" name a line; nobody sings them.
            names = {id(token) for _, _, tokens in labels for token in tokens}
            names.update(id(token) for clap in claps for token in clap["tokens"])
            ocr["lines"] = [
                dict(line, tokens=[token for token in line["tokens"] if id(token) not in names])
                for line in ocr["lines"]
            ]
        staffs = []
        for line in staff_text.splitlines():
            if line.strip():
                _, x, y, _, height = map(float, line.split())
                staffs.append(dict(x=x * ocr["width"], y=y * ocr["height"],
                                   height=height * ocr["height"], notes=[], lower_notes=[], hits=[], above_hits=[], verse_marks=[]))
        if not staffs:
            if page_m is not None:
                for idx in range(len(offsets)):
                    offsets[idx] += page_m
            else:
                for index, part in enumerate(page.findall("part")[:len(parts)]):
                    offsets[index] += len(part.findall("measure"))
            continue
        locate_notes(page, parts, offsets, staffs, excluded_parts, part_map=part_map,
                     page_measures=page_m, source_targets=source_targets,
                     bar_map=page_bar_maps[page_idx] if page_bar_maps and page_idx < len(page_bar_maps) else None)
        collect_lyric_rows(ocr, staffs)
        def _match_lanes(hits, target_notes):
            lanes = group_rows(hits, staff["height"], scale)
            matched = [(lane, match_lyric_row_with_confidence(lane, target_notes)) for lane in lanes]
            # Keep a sparse upper verse in the numbering when its lower
            # neighbor is established, but reject isolated OCR fragments.
            matched = [(lane, matches) for lane, matches in matched if matches]
            while matched and len(matched[-1][1]) < 2:
                matched.pop()
            return matched

        def _attach_verses(matched, target_notes, marks=(), lower_notes=(), placement=None):
            """Number the matched lines of words, then write them on their notes."""
            nonlocal attached
            note_x = {id(note): x for x, note in target_notes}
            lower_ids = {id(note) for _, note in lower_notes}
            verses, echoes = [], []
            for lane, matches in matched:
                if verses and is_echo(matches, verses[-1][1], lower_ids):
                    echoes.append((len(verses) - 1, matches))
                else:
                    verses.append((lane, matches))
            numbers = verse_numbers.number([lane for lane, _ in verses], marks, staff["height"])
            xs = [[note_x[id(match[0])] for match in matches] for _, matches in verses]
            lines = [(numbers[i], matches, chorus_start(xs, i)) for i, (_, matches) in enumerate(verses)]
            lines += [(numbers[i], matches, None) for i, matches in echoes]
            for line_verse, matches, in_chorus in lines:
                open_hyphen = False
                for note, word, hyphen, uncertain in matches:
                    verse = 1 if in_chorus and in_chorus(note_x[id(note)]) else line_verse
                    if any(lyric.get("number", "1") == str(verse) for lyric in note.findall("lyric")):
                        open_hyphen = bool(hyphen)
                        continue
                    if hyphen:
                        syllabic = "middle" if open_hyphen else "begin"
                        open_hyphen = True
                    else:
                        syllabic = "end" if open_hyphen else "single"
                        open_hyphen = False
                    attrs = {"number": str(verse)}
                    if placement:
                        attrs["placement"] = placement
                    if uncertain:
                        attrs["data-uncertain"] = "1"
                    lyric = ET.SubElement(note, "lyric", **attrs)
                    ET.SubElement(lyric, "syllabic").text = syllabic
                    ET.SubElement(lyric, "text").text = word
                    attached += 1

        scale = ocr["width"] / 2500
        for staff in staffs:
            upper, lower = staff["notes"], staff["lower_notes"]
            if not lower:
                _attach_verses(_match_lanes(staff["hits"], upper), upper, staff["verse_marks"])
                continue
            # Sopranos with their own words above the staff leave the words below to the altos.
            above = _match_lanes(staff["above_hits"], upper)
            own = own_words_stretch(upper, lower, [match[0] for _, matches in above for match in matches])
            if not own:
                above = []
            _attach_verses(above, upper, placement="above")
            singers = singing_notes(upper, lower, staff["height"], own)
            _attach_verses(_match_lanes(staff["hits"], singers), singers, staff["verse_marks"], lower,
                           placement="below" if above else None)
    if attached:
        score.write(score_path, encoding="utf-8", xml_declaration=True)
    print(f"Apple Vision: attached {attached} lyric syllables", flush=True)
    return [
        {"text": word, "count": count}
        for word, count in sorted(cue_counts.items(), key=lambda item: (-item[1], item[0]))
    ] + list(clap_cues.values())


def collect_lyrics_ocr(pages):
    """Snapshot per-page Vision OCR (lines + staff geometry) for a later
    lyrics re-match pass onto user-corrected notes. Pages are in processed
    (selected-page) order; the client maps them back via selectedPages."""
    out = []
    for idx, (image, _page) in enumerate(pages, 1):
        ocr_path = image.with_suffix(".ocr.json")
        if not ocr_path.exists():
            continue
        try:
            ocr = json.loads(ocr_path.read_text())
        except (OSError, ValueError):
            continue
        width = ocr.get("width") or 0
        height = ocr.get("height") or 0
        staffs = []
        staff_path = image.with_suffix(".txt")
        if staff_path.exists():
            try:
                for line in staff_path.read_text().splitlines():
                    if not line.strip():
                        continue
                    _n, x, y, _w, h = map(float, line.split())
                    staffs.append({"x": x * width, "y": y * height, "height": h * height})
            except (OSError, ValueError):
                staffs = []
        out.append({
            "page": idx,
            "width": width,
            "height": height,
            "staffs": staffs,
            "lines": ocr.get("lines") or [],
            "verseNumbers": ocr.get("verseNumbers") or [],
        })
    return out


def _partial_page_image(partial_dir, source, index, page_count):
    """The saved image for the index-th music page, or None. Newer scans store
    the real page number; older ones only line up in order, so pair the Nth
    music page with the Nth saved image when the counts match."""
    folder = Path(partial_dir)
    num = source.get("page")
    if type(num) is not int:
        saved = sorted(
            (p for p in folder.glob("page_*.png") if p.stem[5:].isdigit()),
            key=lambda p: int(p.stem[5:]),
        )
        if len(saved) == page_count:
            return saved[index - 1]
        num = index
    path = folder / f"page_{num}.png"
    return path if path.is_file() else None


def _read_page_words(page_image, staffs, vision_bin):
    """Read a saved page's words once and keep them beside it, so later lyric requests are instant."""
    page_image = Path(page_image)
    ocr_path = page_image.with_suffix(".ocr.json")
    if not ocr_path.is_file():
        page_image.with_suffix(".txt").write_text(staffs, encoding="utf-8")
        try:
            run_tiered_page_ocr(page_image, vision_bin=vision_bin)
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            print(f"Could not read words on {page_image.name}: {error}", file=sys.stderr)
    return ocr_path if ocr_path.is_file() else None


def _page_words(ocr_path, staff_path, page_num):
    """One page's words and staff boxes, for telling instrument lines from sung ones."""
    try:
        ocr = json.loads(Path(ocr_path).read_text(encoding="utf-8"))
        staffs = Path(staff_path).read_text(encoding="utf-8")
        rows = read_staff_rows(staffs, ocr["width"], ocr["height"])
        if rows:
            ocr["lines"] = lyric_lines(ocr.get("lines") or [], rows)
    except (OSError, ValueError, KeyError, TypeError):
        return None
    return {"ocr": ocr, "staffs": staffs, "page": page_num}


def rematch_lyrics(musicxml, geometry, partial_dir, vision_bin, hints, source_bars=None, source_parts=None):
    target = ET.fromstring(musicxml)
    if target.tag != "score-partwise":
        raise ValueError("Expected a MusicXML score.")
    parts = target.findall("part")
    counts = geometry["measureCounts"]
    if [part.get("id") for part in parts] != geometry["partIds"]:
        raise ValueError("The parts have changed and could not be lined up with the original scan.")
    bar_count = sum(counts)
    if source_bars is None:
        source_bars = [list(range(bar_count)) for part in parts]
    if not isinstance(source_bars, list) or len(source_bars) != len(parts):
        raise ValueError("The score could not be lined up with the original scan.")
    for part, origins in zip(parts, source_bars):
        if not isinstance(origins, list) or len(origins) != len(part.findall("measure")):
            raise ValueError("The bars could not be lined up with the original scan.")
        indices = [index for index in origins if index is not None]
        if any(type(index) is not int or not 0 <= index < bar_count for index in indices) or indices != sorted(set(indices)):
            raise ValueError("The bars could not be lined up with the original scan.")
    if source_parts is not None:
        if not isinstance(source_parts, list) or [len(p) if isinstance(p, list) else -1 for p in source_parts] != [
                len(origins) for origins in source_bars]:
            raise ValueError("The bars could not be lined up with the original scan.")
        used = set()
        for origins, homes in zip(source_bars, source_parts):
            for origin, home in zip(origins, homes):
                if origin is None or home is None:
                    continue
                if type(home) is not int or not 0 <= home < len(parts) or (home, origin) in used:
                    raise ValueError("The bars could not be lined up with the original scan.")
                used.add((home, origin))

    pages = []
    needs_ocr = []
    ocr_pages = {page["page"]: page for page in geometry["pages"]}
    with tempfile.TemporaryDirectory() as directory:
        work = Path(directory)
        score = work / "corrected.musicxml"
        score.write_text(musicxml, encoding="utf-8")
        for index, source in enumerate(geometry["sourcePages"], 1):
            image = work / f"page_{index}.png"
            image.with_suffix(".txt").write_text(source["staffs"], encoding="utf-8")
            parser = ET.XMLParser(target=ET.TreeBuilder(insert_comments=True))
            pages.append((image, ET.fromstring(source["xml"], parser=parser)))
            if index in ocr_pages:
                image.with_suffix(".ocr.json").write_text(json.dumps(ocr_pages[index]), encoding="utf-8")
            elif source["staffs"]:
                rendered = _partial_page_image(partial_dir, source, index, len(geometry["sourcePages"]))
                if not rendered:
                    raise ValueError("The scan no longer has all its page images. Start a fresh scan to match lyrics.")
                needs_ocr.append((image, rendered, source["staffs"]))
        if needs_ocr:
            if not vision_bin and not shutil.which("tesseract"):
                raise ValueError("The scan service needs Apple Vision or Tesseract enabled to read lyrics.")
            for image, rendered, staffs in needs_ocr:
                words = _read_page_words(rendered, staffs, vision_bin)
                if not words:
                    raise ValueError("Some source pages could not be read for lyrics. Try again.")
                shutil.copyfile(words, image.with_suffix(".ocr.json"))
        before = len(target.findall("part/measure/note/lyric"))
        maps = [{int(key): value for key, value in mapping.items()} for mapping in geometry["partMaps"]]
        # Scans from before instrument lines had their own part have no bar maps.
        bar_maps = [
            [{int(key): value for key, value in bar.items()} for bar in page] if page else None
            for page in geometry.get("barMaps") or []
        ]
        add_lyrics(score, pages, page_part_maps=maps, page_measure_counts=counts,
                   hints=hints, source_targets=source_bars, page_bar_maps=bar_maps,
                   instrument_parts=geometry.get("instrumentParts") or (), source_parts=source_parts,
                   piano_parts=geometry.get("pianoParts") or ())
        result = score.read_text(encoding="utf-8")
        return result, len(ET.fromstring(result).findall("part/measure/note/lyric")) - before


class PageFilesGone(ValueError):
    pass


def reline_pages(geometry, partial_dir, hints):
    """Merge a finished scan's pages again with new hints, without reading any notes again.

    Returns (score text, geometry to save in place of the old one).
    """
    sources = geometry.get("sourcePages")
    folder = Path(partial_dir)
    if not sources or not all((folder / f"page_{s.get('page')}.musicxml").is_file() for s in sources):
        raise PageFilesGone("The saved pages are gone.")
    ocr_pages = {page["page"]: page for page in geometry.get("pages") or []}
    with tempfile.TemporaryDirectory() as directory:
        work = Path(directory)
        paths, pages, words, nums = [], [], [], []
        for index, source in enumerate(sources, 1):
            image = work / f"page_{index}.png"
            image.with_suffix(".txt").write_text(source["staffs"], encoding="utf-8")
            paths.append(image.with_suffix(".musicxml"))
            paths[-1].write_text(source["xml"], encoding="utf-8")
            saved = folder / f"page_{source['page']}.ocr.json"
            if index in ocr_pages:
                image.with_suffix(".ocr.json").write_text(json.dumps(ocr_pages[index]), encoding="utf-8")
            elif saved.is_file():
                shutil.copyfile(saved, image.with_suffix(".ocr.json"))
            parser = ET.XMLParser(target=ET.TreeBuilder(insert_comments=True))
            pages.append((image, ET.fromstring(source["xml"], parser=parser)))
            nums.append(source["page"])
            words.append(_page_words(image.with_suffix(".ocr.json"), image.with_suffix(".txt"), source["page"]))

        line_info = {}
        root, _, _, part_maps, counts = merge_pages_with_maps(
            paths, hints=hints, page_words=words, line_info=line_info, page_nums=nums)
        score = work / "score.musicxml"
        # As in the first scan, a lone page stays as read unless an instrument line was sorted out.
        lone = len(paths) == 1 and not line_info.get("instrumentParts")
        if lone:
            shutil.copyfile(paths[0], score)
        else:
            ET.ElementTree(root).write(score, encoding="UTF-8", xml_declaration=True)
        if ocr_pages:
            add_lyrics(score, pages, page_part_maps=None if lone else part_maps,
                       page_measure_counts=None if lone else counts, hints=hints,
                       page_bar_maps=line_info.get("barMaps"),
                       instrument_parts=line_info.get("instrumentParts", ()),
                       piano_parts=line_info.get("pianoParts", ()), page_nums=nums)
        score_parts = ET.parse(score).findall("part")
        if lone:
            part_maps = [{i: i for i, _ in enumerate(score_parts)}]
            counts = [max((len(part.findall("measure")) for part in score_parts), default=0)]
        old = ("barMaps", "instrumentParts", "pianoParts", "lineQuestions", "lineCheck")
        saved_geometry = {key: value for key, value in geometry.items() if key not in old}
        saved_geometry.update(line_info, measureCounts=counts, partMaps=part_maps,
                              partIds=[part.get("id") for part in score_parts])
        return score.read_text(encoding="utf-8"), saved_geometry


def _parse_selected_pages_env():
    raw = (os.environ.get("OMR_SELECTED_PAGES") or "").strip()
    if not raw:
        return []
    pages = []
    for part in raw.split(","):
        tok = part.strip()
        if tok.isdigit() and int(tok) >= 1:
            p = int(tok)
            if p not in pages:
                pages.append(p)
    return sorted(pages)


def main():
    import homr.main as homr
    import homr.staff_parsing as homr_sp

    parser = argparse.ArgumentParser()
    # Match the service's existing OMR_ENGINE_CMD interface.
    for flag in ("-batch", "-transcribe", "-export", "-swap"):
        parser.add_argument(flag, action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("-output", type=Path, required=True)
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    lyrics = os.environ.get("OMR_ENABLE_OCR") != "0"
    partial_dir = (os.environ.get("OMR_PARTIAL_DIR") or "").strip()
    hints = parse_scan_hints(os.environ.get("OMR_SCAN_HINTS"))
    selected_pages = _parse_selected_pages_env()

    with tempfile.TemporaryDirectory(dir=args.source.parent) as directory:
        source = Path(directory) / ("scan" + args.source.suffix)
        shutil.copyfile(args.source, source)
        located_pages = []
        located_nums = []
        word_reader = ThreadPoolExecutor(max_workers=1)
        word_jobs = []
        state = {
            "total_pages": 1,
            "page_idx": 0,
            "staff_idx": 0,
            "staff_total": 0,
            "img_dims": None,
            "page_part_maps": None,
            "page_measure_counts": None,
        }
        line_info = {}

        def _extract_live_staff_boxes(staffs, image, page_to_input_image=None):
            dims = state.get("img_dims")
            if not dims and image is not None and hasattr(image, "shape"):
                try:
                    dims = (int(image.shape[1]), int(image.shape[0]))
                except (IndexError, TypeError, ValueError):
                    dims = None
            if not dims or dims[0] <= 0 or dims[1] <= 0:
                return []
            w, h = float(dims[0]), float(dims[1])
            boxes = []
            for row in (staffs or []):
                for st in (getattr(row, "staffs", None) or []):
                    try:
                        x0, y0 = float(st.min_x), float(st.min_y)
                        x1, y1 = float(st.max_x), float(st.max_y)
                        if callable(page_to_input_image):
                            p0 = page_to_input_image((x0, y0))
                            p1 = page_to_input_image((x1, y1))
                            x0, y0 = float(p0[0]), float(p0[1])
                            x1, y1 = float(p1[0]), float(p1[1])
                        nx0 = max(0.0, min(1.0, min(x0, x1) / w))
                        ny0 = max(0.0, min(1.0, min(y0, y1) / h))
                        nx1 = max(0.0, min(1.0, max(x0, x1) / w))
                        ny1 = max(0.0, min(1.0, max(y0, y1) / h))
                        if nx1 > nx0 and ny1 > ny0:
                            boxes.append({
                                "x": round(nx0, 4),
                                "y": round(ny0, 4),
                                "w": round(nx1 - nx0, 4),
                                "h": round(ny1 - ny0, 4),
                            })
                    except (AttributeError, TypeError, ValueError):
                        continue
            return boxes

        def _extract_word_boxes(ocr_path, max_words=220):
            try:
                ocr = json.loads(Path(ocr_path).read_text(encoding="utf-8"))
            except (OSError, ValueError):
                return []
            w = float(ocr.get("width") or 0)
            h = float(ocr.get("height") or 0)
            if w <= 0 or h <= 0:
                return []
            words = []
            for line in (ocr.get("lines") or []):
                text_line = str(line.get("text") or "")
                if RIGHTS_NOTICE.search(text_line):
                    continue
                for tok in (line.get("tokens") or []):
                    txt = str(tok.get("text") or "").strip()
                    box = tok.get("box")
                    if not txt or not WORD.search(txt) or not isinstance(box, (list, tuple)) or len(box) < 4:
                        continue
                    bx, by, bw, bh = map(float, box[:4])
                    if bw <= 0 or bh <= 0:
                        continue
                    words.append({
                        "x": round(max(0.0, min(1.0, bx / w)), 4),
                        "y": round(max(0.0, min(1.0, by / h)), 4),
                        "w": round(min(1.0, bw / w), 4),
                        "h": round(min(1.0, bh / h), 4),
                        "text": txt[:24],
                    })
                    if len(words) >= max_words:
                        return words
            return words

        def _pct(page_num, staff_frac):
            total = max(1, state["total_pages"])
            frac = min(1.0, max(0.0, ((page_num - 1) + staff_frac) / float(total)))
            return 12 + int(round(frac * 76))

        orig_run_homr = homr.run_homr
        orig_process_image = homr.process_image
        orig_parse_staffs = homr.parse_staffs
        orig_detect_staffs = getattr(homr, "detect_staffs_in_image", None)
        orig_parse_staff_image = homr_sp.parse_staff_image

        homr_sp._slots_in_layout = lambda row, layout: resolve_slots_in_layout(row, layout, hints)

        def wrap_run_homr(images, config, xml_generator_args):
            imgs = list(images)
            if selected_pages and len(imgs) > 1:
                picked = [imgs[p - 1] for p in selected_pages if 1 <= p <= len(imgs)]
                if picked:
                    imgs = picked
            state["total_pages"] = max(1, len(imgs))
            if imgs:
                state["first_image"] = imgs[0]  # HOMR names the finished score after this page
            emit_progress({
                "pct": 12,
                "stage": "running_omr",
                "detail": f"Reading page 1 of {state['total_pages']}…" if state["total_pages"] > 1 else "Reading music notation…",
                "page": 1,
                "totalPages": state["total_pages"],
            })
            return orig_run_homr(imgs, config, xml_generator_args)

        def wrap_parse_staffs(debug, staffs, image, *p_args, **p_kwargs):
            stretched = extend_short_staffs(staffs, image)
            if stretched:
                print(f"Stretched {stretched} partly detected staves", flush=True)
            state["staff_idx"] = 0
            state["staff_total"] = max(1, sum(len(getattr(row, "staffs", []) or []) for row in staffs))
            p2i = p_kwargs.get("page_to_input_image")
            if p2i is None and len(p_args) >= 3:
                p2i = p_args[2]
            live_boxes = _extract_live_staff_boxes(staffs, image, page_to_input_image=p2i)
            p_cur = max(1, state["page_idx"])
            p_tot = max(1, state["total_pages"])
            if live_boxes:
                emit_progress({
                    "pct": _pct(p_cur, 0.06),
                    "stage": "running_omr",
                    "detail": f"Found {len(live_boxes)} staves on page {p_cur}…" if p_tot > 1 else f"Found {len(live_boxes)} staves…",
                    "page": p_cur,
                    "totalPages": p_tot,
                    "staffBoxes": live_boxes,
                    "staffIndex": 0,
                    "staffTotal": len(live_boxes),
                })
            return orig_parse_staffs(debug, staffs, image, *p_args, **p_kwargs)

        def wrap_parse_staff_image(*p_args, **p_kwargs):
            state["staff_idx"] += 1
            s_cur = state["staff_idx"]
            s_tot = max(s_cur, state["staff_total"] or 1)
            p_cur = max(1, state["page_idx"])
            p_tot = max(1, state["total_pages"])
            detail = (
                f"Reading page {p_cur} of {p_tot} (staff {s_cur} of {s_tot})…"
                if p_tot > 1
                else f"Reading staff {s_cur} of {s_tot}…"
            )
            emit_progress({
                "pct": _pct(p_cur, (s_cur - 0.5) / float(s_tot)),
                "stage": "running_omr",
                "detail": detail,
                "page": p_cur,
                "totalPages": p_tot,
                "staffIndex": s_cur,
                "staffTotal": s_tot,
            })
            result = orig_parse_staff_image(*p_args, **p_kwargs)
            dims = state.get("img_dims")
            if result and dims and dims[0] > 0 and dims[1] > 0:
                w, h = float(dims[0]), float(dims[1])
                staff_notes = []
                staff_bars = []
                for sym in result:
                    rhythm = str(getattr(sym, "rhythm", "") or "")
                    coords = getattr(sym, "image_coordinates", None)
                    if coords is None:
                        continue
                    try:
                        nx = round(max(0.0, min(1.0, float(coords[0]) / w)), 4)
                        ny = round(max(0.0, min(1.0, float(coords[1]) / h)), 4)
                    except (IndexError, TypeError, ValueError):
                        continue
                    if rhythm.startswith("note"):
                        if len(staff_notes) < 80:
                            item = {"x": nx, "y": ny, "s": s_cur - 1}
                            if "whole" in rhythm or "half" in rhythm:
                                item["h"] = 1
                            staff_notes.append(item)
                    elif "barline" in rhythm:
                        if len(staff_bars) < 24:
                            staff_bars.append({"x": nx, "s": s_cur - 1})
                emit_progress({
                    "pct": _pct(p_cur, s_cur / float(s_tot)),
                    "stage": "running_omr",
                    "detail": detail,
                    "page": p_cur,
                    "totalPages": p_tot,
                    "staffDone": s_cur,
                    "staffTotal": s_tot,
                    "staffNotes": staff_notes,
                    "staffBars": staff_bars,
                })
            return result

        def wrap_detect_staffs(*d_args, **d_kwargs):
            res = orig_detect_staffs(*d_args, **d_kwargs)
            try:
                img_p = state.get("current_img_path")
                if img_p:
                    early_boxes = parse_staff_boxes_file(Path(img_p).with_suffix(".txt"))
                    if early_boxes:
                        p_cur = max(1, state["page_idx"])
                        p_tot = max(1, state["total_pages"])
                        emit_progress({
                            "pct": _pct(p_cur, 0.05),
                            "stage": "running_omr",
                            "detail": f"Found {len(early_boxes)} staves on page {p_cur}…" if p_tot > 1 else f"Found {len(early_boxes)} staves…",
                            "page": p_cur,
                            "totalPages": p_tot,
                            "staffBoxes": early_boxes,
                            "staffIndex": 0,
                            "staffTotal": len(early_boxes),
                        })
            except Exception:
                pass
            return res

        def capture_page(image, config, xml_generator_args, inherited_times=None):
            state["page_idx"] += 1
            p_cur = state["page_idx"]
            p_tot = max(p_cur, state["total_pages"])
            state["staff_idx"] = 0
            state["staff_total"] = 0
            state["current_img_path"] = str(image)
            state["img_dims"] = png_dimensions(image)
            # Pad inherited_times so parts entering on page 2+ keep the ending meter.
            padded_times = inherited_times
            if inherited_times:
                last_t = next((t for t in reversed(inherited_times) if t is not None), None)
                if last_t is not None and len(inherited_times) < 8:
                    padded_times = list(inherited_times) + [last_t] * (8 - len(inherited_times))
            emit_progress({
                "pct": _pct(p_cur, 0.02),
                "stage": "running_omr",
                "detail": f"Opening page {p_cur} of {p_tot}…" if p_tot > 1 else "Finding staves…",
                "page": p_cur,
                "totalPages": p_tot,
            })
            # Notes are read from a page with copier specks filled. The teacher's page view and
            # the lyric reader get the untouched page back.
            try:
                untouched_page = fill_page_file(image)
            except Exception as error:
                untouched_page = None
                print(f"Speck filling skipped on page {p_cur}: {error}", file=sys.stderr)
            try:
                path = orig_process_image(image, config, xml_generator_args, padded_times)
            finally:
                if untouched_page is not None:
                    Path(image).write_bytes(untouched_page)
            if partial_dir:
                try:
                    p_dir = Path(partial_dir)
                    p_dir.mkdir(parents=True, exist_ok=True)
                    partial_xml_path = p_dir / f"page_{p_cur}.musicxml"
                    shutil.copyfile(path, partial_xml_path)
                    img_path = Path(image)
                    if img_path.is_file():
                        saved_page = p_dir / f"page_{p_cur}.png"
                        shutil.copyfile(img_path, saved_page)
                        staff_txt = img_path.with_suffix(".txt")
                        if not lyrics and staff_txt.is_file() and staff_txt.stat().st_size:
                            # Read words while the next page's notes are scanned, so lyrics are
                            # ready when the editor opens. Leaving the program waits for the last page.
                            word_jobs.append(word_reader.submit(
                                _read_page_words, saved_page, staff_txt.read_text(), os.environ.get("OMR_VISION_BIN")))
                    staff_boxes = parse_staff_boxes_file(img_path.with_suffix(".txt"))
                    # Lyrics rewrite the partial MusicXML without HOMR's position comments.
                    measure_boxes = extract_page_measure_boxes(partial_xml_path, img_path, staff_boxes)
                    note_dots, note_count = extract_page_note_dots(partial_xml_path, img_path)
                    page_cues = []
                    word_boxes = []
                    vision_bin = os.environ.get("OMR_VISION_BIN")
                    if lyrics:
                        pdf_page_num = (
                            selected_pages[p_cur - 1]
                            if selected_pages and p_cur <= len(selected_pages)
                            else p_cur
                        )
                        if not img_path.with_suffix(".ocr.json").exists():
                            run_tiered_page_ocr(
                                img_path,
                                pdf_path=source,
                                page_num=pdf_page_num,
                                vision_bin=vision_bin,
                            )
                        if img_path.with_suffix(".ocr.json").exists():
                            word_boxes = _extract_word_boxes(img_path.with_suffix(".ocr.json"))
                            try:
                                page_parser = ET.XMLParser(target=ET.TreeBuilder(insert_comments=True))
                                page_for_lyrics = ET.parse(partial_xml_path, page_parser)
                                page_cues = (
                                    add_lyrics(
                                        partial_xml_path,
                                        [(img_path, page_for_lyrics)],
                                        hints=hints,
                                    )
                                    or []
                                )
                            except (OSError, ET.ParseError, ValueError) as error:
                                print(
                                    f"Per-page lyrics failed for page {p_cur}: {error}",
                                    file=sys.stderr,
                                )
                    summary = summarize_page_xml(partial_xml_path)
                    payload = {
                        "page": p_cur,
                        "totalPages": p_tot,
                        "measureCount": summary["measureCount"],
                        "partCount": summary["partCount"],
                        "parts": summary["parts"],
                        "noteCount": note_count,
                        "noteDots": note_dots,
                        "wordCount": len(word_boxes),
                        "wordBoxes": word_boxes,
                        "staffBoxes": staff_boxes,
                        "measureBoxes": measure_boxes,
                        "spokenCues": page_cues,
                    }
                    (p_dir / f"page_{p_cur}.meta.json").write_text(
                        json.dumps(payload), encoding="utf-8"
                    )
                    emit_page_ready(payload)
                except (OSError, ET.ParseError) as err:
                    print(f"Partial page save failed for page {p_cur}: {err}", file=sys.stderr)
            parser_xml = ET.XMLParser(target=ET.TreeBuilder(insert_comments=True))
            located_pages.append((Path(image), ET.parse(path, parser_xml)))
            # Pages with no music (a cover, program notes) still bump p_cur, so the
            # Nth located page can be partials/page_{N+skipped}.png; keep the real number.
            located_nums.append(p_cur)
            emit_progress({
                "pct": _pct(p_cur, 0.98),
                "stage": "running_omr",
                "detail": f"Finished page {p_cur} of {p_tot}" if p_tot > 1 else "Finished reading page",
                "page": p_cur,
                "totalPages": p_tot,
            })
            return path

        def read_missing_words():
            for num, (image, _) in zip(located_nums, located_pages):
                if image.with_suffix(".ocr.json").exists():
                    continue
                run_tiered_page_ocr(
                    image,
                    pdf_path=source,
                    page_num=selected_pages[num - 1] if selected_pages and num <= len(selected_pages) else num,
                    vision_bin=os.environ.get("OMR_VISION_BIN"),
                )

        def wait_for_words():
            """Words take longer than notes, so say which page is left instead of sitting at 90%."""
            for done, job in enumerate(word_jobs):
                if not job.done():
                    emit_progress({
                        "pct": 90 + int(3 * done / len(word_jobs)),
                        "stage": "merging",
                        "detail": f"Notes are done. Reading the words: {done} of {len(word_jobs)} pages read…",
                        "page": state["total_pages"],
                        "totalPages": state["total_pages"],
                    })
                wait([job])

        def words_for_merge():
            """Every page's words, so the merge can see printed names like "C Instrument"."""
            # Notes-only scans read words in the background. The program waits for that before it
            # ends anyway, so waiting here instead costs no extra time.
            wait_for_words()
            if hints["otherLines"] == "none":
                return None
            if lyrics:
                read_missing_words()
                return [_page_words(image.with_suffix(".ocr.json"), image.with_suffix(".txt"), num)
                        for num, (image, _) in zip(located_nums, located_pages)]
            if not partial_dir:
                return None
            saved = [Path(partial_dir) / f"page_{num}.png" for num in located_nums]
            return [_page_words(page.with_suffix(".ocr.json"), page.with_suffix(".txt"), num)
                    for num, page in zip(located_nums, saved)]

        def smart_concat(xml_paths, debug=False):
            emit_progress({
                "pct": 90,
                "stage": "merging",
                "detail": f"Combining parts across {len(xml_paths)} pages…",
                "page": state["total_pages"],
                "totalPages": state["total_pages"],
            })
            root, page_count, total_measures, part_maps, measure_counts = merge_pages_with_maps(
                xml_paths, hints=hints, page_words=words_for_merge(), line_info=line_info,
                page_nums=located_nums,
            )
            state["page_part_maps"] = part_maps
            state["page_measure_counts"] = measure_counts
            return root, page_count, total_measures

        homr.run_homr = wrap_run_homr
        homr.process_image = capture_page
        homr.parse_staffs = wrap_parse_staffs
        if callable(orig_detect_staffs):
            homr.detect_staffs_in_image = wrap_detect_staffs
        homr_sp.parse_staff_image = wrap_parse_staff_image
        homr.process_concat = smart_concat

        sys.argv = ["homr", "--no-title", str(source)]
        if lyrics or partial_dir:
            sys.argv.insert(1, "--write-staff-positions")
        homr.main()

        score = Path(state.get("first_image") or source).with_suffix(".musicxml")
        if len(located_pages) == 1 and state["page_part_maps"] is None:
            # HOMR doesn't merge a single page, so its lines are only sorted out when one is an instrument.
            root, _, _, part_maps, measure_counts = merge_pages_with_maps(
                [score], hints=hints, page_words=words_for_merge(), line_info=line_info,
                page_nums=located_nums,
            )
            if line_info.get("instrumentParts"):
                ET.ElementTree(root).write(score, encoding="UTF-8", xml_declaration=True)
                state["page_part_maps"] = part_maps
                state["page_measure_counts"] = measure_counts
        spoken_cues = []
        if lyrics and located_pages:
            emit_progress({
                "pct": 92,
                "stage": "lyrics",
                "detail": "Matching lyrics to notes…",
                "page": state["total_pages"],
                "totalPages": state["total_pages"],
            })
            read_missing_words()
            spoken_cues = add_lyrics(
                score,
                located_pages,
                page_part_maps=state["page_part_maps"],
                page_measure_counts=state["page_measure_counts"],
                hints=hints,
                page_bar_maps=line_info.get("barMaps"),
                instrument_parts=line_info.get("instrumentParts", ()),
                piano_parts=line_info.get("pianoParts", ()),
                page_nums=located_nums,
            ) or []
        emit_progress({
            "pct": 94,
            "stage": "exporting",
            "detail": "Preparing score for review…",
            "page": state["total_pages"],
            "totalPages": state["total_pages"],
        })
        shutil.copyfile(score, args.output / "input.musicxml")
        # Sidecar next to the export: the server merges these cues into the
        # job's detectedSpokenCues so Scan & Fix can warn about spoken passages
        # (HOMR itself never emits X-noteheads for them).
        sidecar = args.output / "input.spoken-cues.json"
        sidecar.write_text(json.dumps(spoken_cues), encoding="utf-8")
        # Preserve page-local note coordinates for matching after rhythm edits.
        # Notes-only scans defer Vision OCR until the teacher asks for lyrics.
        lyrics_ocr = collect_lyrics_ocr(located_pages) if (lyrics and located_pages) else []
        source_pages = []
        for num, (image, page) in zip(located_nums, located_pages):
            staff_path = image.with_suffix(".txt")
            staffs = staff_path.read_text() if staff_path.is_file() else ""
            source_pages.append({"xml": ET.tostring(page.getroot(), encoding="unicode"), "staffs": staffs, "page": num})
        score_parts = ET.parse(score).findall("part")
        part_maps = state["page_part_maps"]
        if part_maps is None and len(located_pages) == 1:
            part_maps = [{i: i for i, _ in enumerate(score_parts)}]
        counts = state["page_measure_counts"]
        if counts is None and len(located_pages) == 1:
            counts = [max((len(part.findall("measure")) for part in score_parts), default=0)]
        ocr_sidecar = args.output / "input.lyrics-ocr.json"
        ocr_sidecar.write_text(json.dumps({
            "pages": lyrics_ocr, "sourcePages": source_pages,
            "measureCounts": counts, "partMaps": part_maps,
            "partIds": [part.get("id") for part in score_parts],
            **line_info,
        }), encoding="utf-8")


if __name__ == "__main__":
    main()
