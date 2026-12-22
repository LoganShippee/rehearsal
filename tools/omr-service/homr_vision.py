"""Local Scan & Fix experiment using HOMR 1.0.0 and macOS Vision."""

import argparse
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
    merge_pages_with_maps,
    parse_scan_hints,
    parse_staff_boxes_file,
    resolve_slots_in_layout,
    summarize_page_xml,
)

POSITION = re.compile(r"imgpos: (-?\d+), (-?\d+)")
WORD = re.compile(r"[^\W\d_]+(?:['’][^\W\d_]+)*([.,!?;:]?)")
MARKINGS = {"P", "J", "mf", "mt", "mp", "cresc", "S", "T", "B", "ALTO", "TENOR", "BASS", "SOPRANO"}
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


def source_note_positions(source, target, staffs):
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
                positioned.setdefault(note.findtext("staff") or "1", []).append((x, y, note))
                break
    for notes in positioned.values():
        center = median(y for _, y, _ in notes)
        measure_staff = min(staffs, key=lambda staff: abs(center - staff["y"]))
        anchored = abs(center - measure_staff["y"]) < measure_staff["height"]
        voices = {note.findtext("voice") or "1" for _, _, note in notes}
        if "1" in voices:
            voice = "1"
        elif len(voices) == 1:
            voice = next(iter(voices))
        else:
            continue
        for x, y, note in notes:
            if (note.findtext("voice") or "1") != voice:
                continue
            staff = min(staffs, key=lambda staff: abs(y - staff["y"]))
            limit = 1.85 if anchored and staff is measure_staff else 1
            if abs(y - staff["y"]) < limit * staff["height"]:
                staff["notes"].append((x, note))


def accompaniment_parts(score, hints=None):
    """HOMR calls any two-staff part Piano, including paired choral staves."""
    norm_hints = parse_scan_hints(hints)
    if norm_hints["setup"] == "choir-acappella":
        return set()
    parts = score.findall("part")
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
    if norm_hints["setup"] == "choir-piano":
        return {bass_id}
    # Repeated simultaneous pitches in the lower staff corroborate a piano
    # accompaniment. Two staves or a piano label alone don't establish it.
    bass_chord_measures = sum(
        any(note.findtext("staff") == "2" for note in measure.findall("note[chord]"))
        for measure in bass.findall("measure")
    )
    return {bass_id} if bass_chord_measures >= 3 else set()


def locate_notes(page, parts, offsets, staffs, excluded_parts, part_map=None, page_measures=None,
                 source_targets=None):
    for part_index, part in enumerate(page.findall("part")):
        target_index = part_map.get(part_index) if part_map is not None else part_index
        if target_index is None or target_index < 0 or target_index >= len(parts):
            continue
        if target_index in excluded_parts:
            continue
        measures = part.findall("measure")
        start = offsets[target_index]
        if source_targets is None:
            targets = parts[target_index][start:start + len(measures)]
        else:
            targets = (source_targets[target_index].get(start + index) for index in range(len(measures)))
        for source, target in zip(measures, targets):
            if target is not None:
                source_note_positions(source, target, staffs)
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
        for index, token in enumerate(line["tokens"]):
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
            if not preceding:
                continue
            dy, staff = min(preceding, key=lambda pair: pair[0])
            if dy > 3.6 * staff["height"] or not staff["notes"]:
                continue
            if any(
                other["y"] > staff["y"]
                and y - other["y"] - slope * (x - other["x"]) >= -0.5 * other["height"]
                for other in staffs
            ):
                continue
            if len(punctuation) == len(line["tokens"]):
                word += punctuation[index]
            tolerance = min(82 * scale, word_width * 0.32 + 38 * scale)
            staff["hits"].append((dy, x, tolerance, word, token["hyphen"]))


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


def match_lyric_row(row, notes):
    """Choose one-to-one matches in reading order across a printed lyric row."""
    notes = sorted(notes, key=lambda anchor: anchor[0])
    words = sorted(row, key=lambda token: token[1])
    if not words:
        return []
    # Ignore distant anchors before building the ordered alignment.
    left = min(x - tolerance for _, x, tolerance, _, _ in words)
    right = max(x + tolerance for _, x, tolerance, _, _ in words)
    notes = [(x, note) for x, note in notes if left <= x <= right]
    scores = [[0.0] * (len(notes) + 1) for _ in range(len(words) + 1)]
    choices = [bytearray(len(notes) + 1) for _ in range(len(words) + 1)]
    for i, (_, x, tolerance, _, _) in enumerate(words, 1):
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
    filled = _fill_between_anchor_gaps(words, notes, anchors)
    return [(notes[nj][1], words[wi][3], words[wi][4]) for wi, nj in filled]


def add_lyrics(score_path, pages, page_part_maps=None, page_measure_counts=None, hints=None,
               source_targets=None):
    score = ET.parse(score_path)
    score_parts = score.findall("part")
    parts = [part.findall("measure") for part in score_parts]
    if source_targets is not None:
        source_targets = [
            {origin: bar for origin, bar in zip(origins, measures) if origin is not None}
            for origins, measures in zip(source_targets, parts)
        ]
    accompaniment = accompaniment_parts(score, hints=hints)
    excluded_parts = {index for index, part in enumerate(score_parts) if part.get("id") in accompaniment}
    offsets = [0] * len(parts)
    attached = 0
    cue_counts = {}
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
        staffs = []
        for line in staff_path.read_text().splitlines():
            if line.strip():
                _, x, y, _, height = map(float, line.split())
                staffs.append(dict(x=x * ocr["width"], y=y * ocr["height"],
                                   height=height * ocr["height"], notes=[], hits=[]))
        if not staffs:
            if page_m is not None:
                for idx in range(len(offsets)):
                    offsets[idx] += page_m
            else:
                for index, part in enumerate(page.findall("part")[:len(parts)]):
                    offsets[index] += len(part.findall("measure"))
            continue
        locate_notes(page, parts, offsets, staffs, excluded_parts, part_map=part_map,
                     page_measures=page_m, source_targets=source_targets)
        collect_lyric_rows(ocr, staffs)
        for staff in staffs:
            lanes = []
            for hit in sorted(staff["hits"], key=lambda hit: hit[0]):
                if lanes and hit[0] - median(h[0] for h in lanes[-1]) < max(20 * ocr["width"] / 2500, staff["height"] * 0.24):
                    lanes[-1].append(hit)
                else:
                    lanes.append([hit])
            rows = [match_lyric_row(lane, staff["notes"]) for lane in lanes if len(lane) > 1]
            # Keep a sparse upper verse in the numbering when its lower
            # neighbor is established, but reject isolated OCR fragments.
            rows = [matches for matches in rows if matches]
            last_verse = max((i for i, matches in enumerate(rows) if len(matches) >= 2), default=-1)
            for verse, matches in enumerate(rows[:last_verse + 1], 1):
                open_hyphen = False
                for note, word, hyphen in matches:
                    if any(lyric.get("number", "1") == str(verse) for lyric in note.findall("lyric")):
                        open_hyphen = bool(hyphen)
                        continue
                    if hyphen:
                        syllabic = "middle" if open_hyphen else "begin"
                        open_hyphen = True
                    else:
                        syllabic = "end" if open_hyphen else "single"
                        open_hyphen = False
                    lyric = ET.SubElement(note, "lyric", number=str(verse))
                    ET.SubElement(lyric, "syllabic").text = syllabic
                    ET.SubElement(lyric, "text").text = word
                    attached += 1
    if attached:
        score.write(score_path, encoding="utf-8", xml_declaration=True)
    print(f"Apple Vision: attached {attached} lyric syllables", flush=True)
    return [
        {"text": word, "count": count}
        for word, count in sorted(cue_counts.items(), key=lambda item: (-item[1], item[0]))
    ]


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
        })
    return out


def rematch_lyrics(musicxml, geometry, partial_dir, vision_bin, hints, source_bars=None):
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
                rendered = Path(partial_dir) / image.name
                if not rendered.is_file():
                    raise ValueError("The scan no longer has all its page images. Start a fresh scan to match lyrics.")
                image.symlink_to(rendered.resolve())
                needs_ocr.append(str(image))
        if needs_ocr:
            if not vision_bin:
                raise ValueError("The scan service needs Apple Vision enabled to read lyrics.")
            subprocess.run([vision_bin, *needs_ocr], check=True, timeout=150, capture_output=True)
            if any(not Path(image).with_suffix(".ocr.json").is_file() for image in needs_ocr):
                raise ValueError("Some source pages could not be read for lyrics. Try again.")
        before = len(target.findall("part/measure/note/lyric"))
        maps = [{int(key): value for key, value in mapping.items()} for mapping in geometry["partMaps"]]
        add_lyrics(score, pages, page_part_maps=maps, page_measure_counts=counts,
                   hints=hints, source_targets=source_bars)
        result = score.read_text(encoding="utf-8")
        return result, len(ET.fromstring(result).findall("part/measure/note/lyric")) - before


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
        state = {
            "total_pages": 1,
            "page_idx": 0,
            "staff_idx": 0,
            "staff_total": 0,
            "page_part_maps": None,
            "page_measure_counts": None,
        }

        def _pct(page_num, staff_frac):
            total = max(1, state["total_pages"])
            frac = min(1.0, max(0.0, ((page_num - 1) + staff_frac) / float(total)))
            return 12 + int(round(frac * 76))

        orig_run_homr = homr.run_homr
        orig_process_image = homr.process_image
        orig_parse_staffs = homr.parse_staffs
        orig_parse_staff_image = homr_sp.parse_staff_image

        homr_sp._slots_in_layout = lambda row, layout: resolve_slots_in_layout(row, layout, hints)

        def wrap_run_homr(images, config, xml_generator_args):
            imgs = list(images)
            if selected_pages and len(imgs) > 1:
                picked = [imgs[p - 1] for p in selected_pages if 1 <= p <= len(imgs)]
                if picked:
                    imgs = picked
            state["total_pages"] = max(1, len(imgs))
            emit_progress({
                "pct": 12,
                "stage": "running_omr",
                "detail": f"Reading page 1 of {state['total_pages']}…" if state["total_pages"] > 1 else "Reading music notation…",
                "page": 1,
                "totalPages": state["total_pages"],
            })
            return orig_run_homr(imgs, config, xml_generator_args)

        def wrap_parse_staffs(debug, staffs, image, *p_args, **p_kwargs):
            state["staff_idx"] = 0
            state["staff_total"] = max(1, sum(len(getattr(row, "staffs", []) or []) for row in staffs))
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
            })
            return orig_parse_staff_image(*p_args, **p_kwargs)

        def capture_page(image, config, xml_generator_args, inherited_times=None):
            state["page_idx"] += 1
            p_cur = state["page_idx"]
            p_tot = max(p_cur, state["total_pages"])
            state["staff_idx"] = 0
            state["staff_total"] = 0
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
            path = orig_process_image(image, config, xml_generator_args, padded_times)
            if partial_dir:
                try:
                    p_dir = Path(partial_dir)
                    p_dir.mkdir(parents=True, exist_ok=True)
                    partial_xml_path = p_dir / f"page_{p_cur}.musicxml"
                    shutil.copyfile(path, partial_xml_path)
                    img_path = Path(image)
                    if img_path.is_file():
                        shutil.copyfile(img_path, p_dir / f"page_{p_cur}.png")
                    staff_boxes = parse_staff_boxes_file(img_path.with_suffix(".txt"))
                    # Lyrics rewrite the partial MusicXML without HOMR's position comments.
                    measure_boxes = extract_page_measure_boxes(partial_xml_path, img_path, staff_boxes)
                    page_cues = []
                    vision_bin = os.environ.get("OMR_VISION_BIN")
                    if lyrics and vision_bin:
                        if not img_path.with_suffix(".ocr.json").exists():
                            try:
                                subprocess.run(
                                    [vision_bin, str(img_path)],
                                    check=True,
                                    timeout=30,
                                )
                            except (OSError, subprocess.SubprocessError) as error:
                                print(
                                    f"Apple Vision could not read page {p_cur}: {error}",
                                    file=sys.stderr,
                                )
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
            emit_progress({
                "pct": _pct(p_cur, 0.98),
                "stage": "running_omr",
                "detail": f"Finished page {p_cur} of {p_tot}" if p_tot > 1 else "Finished reading page",
                "page": p_cur,
                "totalPages": p_tot,
            })
            return path

        def smart_concat(xml_paths, debug=False):
            emit_progress({
                "pct": 90,
                "stage": "merging",
                "detail": f"Combining parts across {len(xml_paths)} pages…",
                "page": state["total_pages"],
                "totalPages": state["total_pages"],
            })
            root, page_count, total_measures, part_maps, measure_counts = merge_pages_with_maps(
                xml_paths, hints=hints
            )
            state["page_part_maps"] = part_maps
            state["page_measure_counts"] = measure_counts
            return root, page_count, total_measures

        homr.run_homr = wrap_run_homr
        homr.process_image = capture_page
        homr.parse_staffs = wrap_parse_staffs
        homr_sp.parse_staff_image = wrap_parse_staff_image
        homr.process_concat = smart_concat

        sys.argv = ["homr", "--no-title", str(source)]
        if lyrics or partial_dir:
            sys.argv.insert(1, "--write-staff-positions")
        homr.main()

        score = source.with_suffix(".musicxml")
        spoken_cues = []
        if lyrics and located_pages:
            emit_progress({
                "pct": 92,
                "stage": "lyrics",
                "detail": "Matching lyrics to notes…",
                "page": state["total_pages"],
                "totalPages": state["total_pages"],
            })
            missing_ocr = [
                str(image)
                for image, _ in located_pages
                if not image.with_suffix(".ocr.json").exists()
            ]
            vision_bin = os.environ.get("OMR_VISION_BIN")
            if missing_ocr and vision_bin:
                try:
                    subprocess.run(
                        [vision_bin, *missing_ocr],
                        check=True,
                        timeout=20 + 20 * len(missing_ocr),
                    )
                except (OSError, subprocess.SubprocessError) as error:
                    print(f"Apple Vision could not read all pages: {error}", file=sys.stderr)
            spoken_cues = add_lyrics(
                score,
                located_pages,
                page_part_maps=state["page_part_maps"],
                page_measure_counts=state["page_measure_counts"],
                hints=hints,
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
        for image, page in located_pages:
            staff_path = image.with_suffix(".txt")
            staffs = staff_path.read_text() if staff_path.is_file() else ""
            source_pages.append({"xml": ET.tostring(page.getroot(), encoding="unicode"), "staffs": staffs})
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
        }), encoding="utf-8")


if __name__ == "__main__":
    main()
