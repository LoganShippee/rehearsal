"""Compare local lyrics OCR engines on the private choir benchmark."""

import argparse
from collections import Counter
import json
import os
from pathlib import Path
import re
import shutil
import sys
from tempfile import TemporaryDirectory
import unicodedata
from unittest.mock import patch

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "omr-service"))
import ocr_tiers


DEFAULT_ROOT = (
    Path.home() / "Library/Application Support/Rehearsal Test/Scan Prototype"
    / "Choir Benchmark/Rule Trial"
)
SPLITS = ("development", "holdout", "supplemental")


def read_words(sidecar):
    data = json.loads(sidecar.read_text(encoding="utf-8"))
    words = Counter()
    for line in data["lines"]:
        for token in line["tokens"]:
            for word in token["text"].split():
                normalized = "".join(
                    char for char in word.casefold()
                    if not unicodedata.category(char).startswith("P")
                )
                if normalized and any(char.isalpha() for char in normalized):
                    words[normalized] += 1
    return words


def run_engine(image, engine, vision_bin):
    which = shutil.which

    def without_tesseract(command, *args, **kwargs):
        if command != "tesseract":
            return which(command, *args, **kwargs)
        return None

    with patch.dict(os.environ):
        for name in ("OMR_VISION_BIN", "GEMINI_API_KEY", "GOOGLE_API_KEY"):
            os.environ.pop(name, None)
        with patch.object(ocr_tiers.shutil, "which",
                          without_tesseract if engine == "vision" else which):
            return ocr_tiers.run_tiered_page_ocr(
                image, vision_bin=vision_bin if engine == "vision" else "",
                enable_gemini=False,
            )


def score(key, read):
    overlap = sum((key & read).values())
    glued = sum(
        count for word, count in read.items()
        if word.startswith("i") and word not in key and word[1:] in key
    )
    return {
        "recall": overlap / sum(key.values()),
        "precision": overlap / sum(read.values()) if read else 0.0,
        "I": {"expected": key["i"], "read": read["i"], "glued": glued},
    }


def benchmark(song, args, engines):
    result = {"split": song.parent.name, "song": song.name}
    with TemporaryDirectory(prefix="rehearsal-lyrics-bench-") as folder:
        work = Path(folder)
        image = work / "sample.png"
        for name in ("sample.pdf", "sample.png", "sample.txt"):
            shutil.copyfile(song / name, work / name)
        sidecar = image.with_suffix(".ocr.json")
        key = None
        if song.name.casefold() in args.exclude_key:
            result["key"] = "excluded"
        elif ocr_tiers.extract_pdf_page_ocr(work / "sample.pdf", 1, image):
            key = read_words(sidecar) or None
            result["key"] = "pdf-text" if key else "unavailable"
        else:
            result["key"] = "unavailable"
        if args.key_only and key is None:
            return None

        reads = {}
        for engine in engines:
            sidecar.unlink(missing_ok=True)
            if run_engine(image, engine, args.vision_bin):
                reads[engine] = read_words(sidecar)
        if key is not None:
            result["scores"] = {engine: score(key, read) for engine, read in reads.items()}
        else:
            result["agreement"] = None
            if len(reads) == 2:
                vision, tesseract = reads["vision"], reads["tesseract"]
                union = sum((vision | tesseract).values())
                if union:
                    result["agreement"] = sum((vision & tesseract).values()) / union
        result["failed_engines"] = [engine for engine in engines if engine not in reads]
    return result


def print_result(result):
    label = f'{result["split"]}/{result["song"]}'
    for engine, scores in result.get("scores", {}).items():
        pronoun = scores["I"]
        print(f'{label} | {engine} | recall {scores["recall"]:.1%} '
              f'precision {scores["precision"]:.1%} | '
              f'I expected {pronoun["expected"]}, read {pronoun["read"]}, glued {pronoun["glued"]}')
    if "agreement" in result:
        agreement = result["agreement"]
        display = f"{agreement:.1%}" if agreement is not None else "unavailable"
        print(f"{label} | Vision/Tesseract agreement {display}")
    for engine in result["failed_engines"]:
        print(f"{label} | {engine} OCR failed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--engine", choices=("vision", "tesseract", "both"), default="both")
    parser.add_argument("--vision-bin", default=os.environ.get("OMR_VISION_BIN"))
    parser.add_argument("--root", type=Path, default=DEFAULT_ROOT)
    parser.add_argument("--song", action="append", default=[], help="Song substring (repeatable)")
    parser.add_argument("--exclude-key", action="append", default=[], help="Song name (repeatable)")
    parser.add_argument("--key-only", action="store_true", help="Run OCR only when a key exists")
    parser.add_argument("--json", type=Path, help="Write a JSON report")
    args = parser.parse_args()
    engines = ("vision", "tesseract") if args.engine == "both" else (args.engine,)
    if "tesseract" in engines and not shutil.which("tesseract"):
        sys.exit("Tesseract is required but was not found on PATH.")
    if "vision" in engines:
        binary = Path(args.vision_bin).expanduser().resolve() if args.vision_bin else None
        if not binary or not binary.is_file() or not os.access(binary, os.X_OK):
            sys.exit("An executable Vision binary is required. Set --vision-bin or OMR_VISION_BIN.")
        args.vision_bin = str(binary)

    root = args.root.expanduser().resolve()
    if args.json and args.json.expanduser().resolve().is_relative_to(root):
        sys.exit("Write the JSON report outside the benchmark folder.")
    args.exclude_key = {name.casefold() for name in args.exclude_key}
    filters = [name.casefold() for name in args.song]
    results = []
    for split in SPLITS:
        for song in sorted((root / split).glob("*/sample.png")):
            if filters and not any(name in song.parent.name.casefold() for name in filters):
                continue
            result = benchmark(song.parent, args, engines)
            if result is not None:
                print_result(result)
                results.append(result)
    if not results:
        sys.exit(f"No matching benchmark samples to report under {root}.")
    if args.json:
        args.json.expanduser().write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
    return int(any(result["failed_engines"] for result in results))


if __name__ == "__main__":
    sys.exit(main())
