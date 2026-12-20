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

import homr.main as homr


POSITION = re.compile(r"imgpos: (-?\d+), (-?\d+)")
WORD = re.compile(r"[^\W\d_]+(?:['’][^\W\d_]+)*([.,!?;:]?)")
MARKINGS = {"P", "J", "mf", "mt", "mp", "cresc", "S", "T", "B", "ALTO", "TENOR", "BASS", "SOPRANO"}


def note_key(note):
    return tuple(note.findtext(field) for field in ("pitch/step", "pitch/alter", "pitch/octave", "voice", "staff"))


def locate_notes(page, parts, offsets, staffs):
    for part_index, part in enumerate(page.findall("part")[:len(parts)]):
        measures = part.findall("measure")
        targets = parts[part_index][offsets[part_index]:offsets[part_index] + len(measures)]
        offsets[part_index] += len(measures)
        for source, target in zip(measures, targets):
            source_notes = source.findall("note[pitch]")
            target_notes = target.findall("note[pitch]")
            if list(map(note_key, source_notes)) != list(map(note_key, target_notes)):
                continue
            for original, note in zip(source_notes, target_notes):
                if note.findtext("voice") != "1" or note.find("chord") is not None:
                    continue
                for comment in original:
                    position = POSITION.search(comment.text or "") if comment.tag is ET.Comment else None
                    if position:
                        x, y = map(int, position.groups())
                        staff = min(staffs, key=lambda staff: abs(y - staff["y"]))
                        if abs(y - staff["y"]) < staff["height"]:
                            staff["notes"].append((x, note))
                        break


def lyric_hits(ocr, staffs):
    width, height = ocr["width"], ocr["height"]
    scale = width / 2500
    slopes = []
    for line in ocr["lines"]:
        boxes = [token["box"] for token in line["tokens"] if token["box"][2] > 5 * scale]
        if len(boxes) >= 4:
            first, last = boxes[0], boxes[-1]
            dx = last[0] - first[0]
            if dx > 325 * scale:
                slopes.append((last[1] + last[3] / 2 - first[1] - first[3] / 2) / dx)
    slope = max(-0.035, min(0.035, median(slopes))) if slopes else 0

    for line in ocr["lines"]:
        punctuation = WORD.findall(line["text"])
        for index, token in enumerate(line["tokens"]):
            word = token["text"]
            x, y, word_width, word_height = token["box"]
            x += word_width / 2
            y += word_height / 2
            if not 0.004 * height <= word_height <= 0.025 * height:
                continue
            if word in MARKINGS or not (word_width > 11 * scale and 0.10 * width < x < 0.966 * width):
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
            note_x, note = min(staff["notes"], key=lambda pair: abs(pair[0] - x))
            distance = abs(note_x - x)
            if distance > max(28 * scale, min(67 * scale, word_width * 0.28 + 29 * scale)):
                continue
            if len(punctuation) == len(line["tokens"]):
                word += punctuation[index]
            staff["hits"].append((dy, distance, note, word, token["hyphen"]))


def add_lyrics(score_path, pages):
    score = ET.parse(score_path)
    parts = [part.findall("measure") for part in score.findall("part")]
    offsets = [0] * len(parts)
    attached = 0
    for image, page in pages:
        ocr_path = image.with_suffix(".ocr.json")
        staff_path = image.with_suffix(".txt")
        if not ocr_path.exists() or not staff_path.exists() or not staff_path.stat().st_size:
            for index, part in enumerate(page.findall("part")[:len(parts)]):
                offsets[index] += len(part.findall("measure"))
            continue
        ocr = json.loads(ocr_path.read_text())
        staffs = []
        for line in staff_path.read_text().splitlines():
            if line.strip():
                _, x, y, _, height = map(float, line.split())
                staffs.append(dict(x=x * ocr["width"], y=y * ocr["height"],
                                   height=height * ocr["height"], notes=[], hits=[]))
        if not staffs:
            for index, part in enumerate(page.findall("part")[:len(parts)]):
                offsets[index] += len(part.findall("measure"))
            continue
        locate_notes(page, parts, offsets, staffs)
        lyric_hits(ocr, staffs)
        for staff in staffs:
            lanes = []
            for hit in sorted(staff["hits"], key=lambda hit: hit[0]):
                if lanes and hit[0] - median(h[0] for h in lanes[-1]) < max(20 * ocr["width"] / 2500, staff["height"] * 0.24):
                    lanes[-1].append(hit)
                else:
                    lanes.append([hit])
            for verse, lane in enumerate((lane for lane in lanes if len(lane) > 1), 1):
                used = set()
                for _, _, note, word, hyphen in sorted(lane, key=lambda hit: hit[1]):
                    if note in used:
                        continue
                    used.add(note)
                    lyric = ET.SubElement(note, "lyric", number=str(verse))
                    ET.SubElement(lyric, "syllabic").text = "begin" if hyphen else "single"
                    ET.SubElement(lyric, "text").text = word
                    attached += 1
    if attached:
        score.write(score_path, encoding="utf-8", xml_declaration=True)
    print(f"Apple Vision: attached {attached} lyric syllables", flush=True)


def main():
    parser = argparse.ArgumentParser()
    # Match the service's existing OMR_ENGINE_CMD interface.
    for flag in ("-batch", "-transcribe", "-export", "-swap"):
        parser.add_argument(flag, action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("-output", type=Path, required=True)
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    lyrics = os.environ.get("OMR_ENABLE_OCR") != "0"

    with tempfile.TemporaryDirectory(dir=args.source.parent) as directory:
        source = Path(directory) / ("scan" + args.source.suffix)
        shutil.copyfile(args.source, source)
        located_pages = []
        process_image = homr.process_image

        def capture_page(image, *args, **kwargs):
            path = process_image(image, *args, **kwargs)
            parser = ET.XMLParser(target=ET.TreeBuilder(insert_comments=True))
            located_pages.append((Path(image), ET.parse(path, parser)))
            return path

        sys.argv = ["homr", "--no-title", str(source)]
        if lyrics:
            # Capture locations before HOMR merges the pages and discards comments.
            homr.process_image = capture_page
            sys.argv.insert(1, "--write-staff-positions")
        homr.main()

        score = source.with_suffix(".musicxml")
        if located_pages:
            try:
                subprocess.run([os.environ["OMR_VISION_BIN"], *(str(image) for image, _ in located_pages)],
                               check=True, timeout=20 + 20 * len(located_pages))
            except (OSError, subprocess.SubprocessError) as error:
                print(f"Apple Vision could not read all pages: {error}", file=sys.stderr)
            add_lyrics(score, located_pages)
        shutil.copyfile(score, args.output / "input.musicxml")


if __name__ == "__main__":
    main()
