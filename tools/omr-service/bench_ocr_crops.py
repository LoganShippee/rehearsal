#!/usr/bin/env python3
"""Benchmark improved OCR reliability strategies on real OMR fixtures.

Compares:
  1. Current baseline: 200 DPI, staff bands, Apple Vision literal
  2. 300 DPI + deskew + 4x overlapping tiles + Vision cross-check
  3. Same + glued-word splitter (fixes Don'tstop, we'llrise, thebrightlight)
  4. Tier 0 Embedded PDF text (pypdfium2) + Strategy 3 fallback for phone photos

Scores against gold.mxl lyrics in tests/fixtures/omr-bench/.
"""

from collections import Counter
import json
import math
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
import xml.etree.ElementTree as ET
import zipfile

import cv2
import numpy as np
import pypdfium2 as pdfium

REPO_ROOT = Path(__file__).resolve().parents[2]
SWIFT_SRC = Path(__file__).resolve().parent / "vision_crops_test.swift"
BENCH_ROOT = REPO_ROOT / "tests" / "fixtures" / "omr-bench"

FIXTURES = [
    ("pop-choir (clean PDF)", BENCH_ROOT / "modern" / "pop-choir-syncopated"),
    ("pop-choir (phone photo)", BENCH_ROOT / "modern" / "pop-choir-syncopated-photo"),
    ("stille-nacht (clean PDF)", BENCH_ROOT / "choir" / "stille-nacht"),
    ("stille-nacht (phone photo)", BENCH_ROOT / "choir" / "stille-nacht-photo"),
    ("musical-theater-duet", BENCH_ROOT / "modern" / "musical-theater-duet"),
    ("locus-iste (phone photo)", BENCH_ROOT / "choir" / "locus-iste-photo"),
]

WORD_RE = re.compile(r"[^\W\d_]+(?:['’][^\W\d_]+)*")

COMMON_WORDS = {
    "a", "i", "o", "oh", "to", "in", "on", "of", "at", "by", "up", "as", "is",
    "it", "be", "we", "me", "my", "no", "so", "go", "do", "or", "if", "he",
    "us", "an", "am", "all", "and", "the", "for", "you", "are", "not", "but",
    "now", "out", "our", "one", "can", "day", "way", "may", "let", "see", "say",
    "don't", "can't", "won't", "we'll", "i'll", "i'm", "it's", "you're", "we're",
    "they're", "that's", "there's", "he's", "she's", "let's", "didn't", "doesn't",
    "isn't", "aren't", "wasn't", "weren't", "haven't", "hasn't", "hadn't",
    "wouldn't", "couldn't", "shouldn't", "heav'n", "o'er", "ne'er", "e'er",
}


def load_dictionary() -> set[str]:
    words = set(COMMON_WORDS)
    dict_path = Path("/usr/share/dict/words")
    if dict_path.is_file():
        for line in dict_path.read_text(encoding="utf-8", errors="ignore").splitlines():
            w = line.strip().lower()
            if len(w) >= 2 and w.isalpha():
                words.add(w)
    return words


DICT_WORDS = load_dictionary()


def norm_word(w: str) -> str:
    return re.sub(r"[^a-zA-ZÀ-ÿ']", "", w.replace("’", "'")).lower()


def split_glued_word(text: str) -> list[str]:
    """Split glued English words like Don'tstop -> [Don't, stop], thebrightlight -> [the, bright, light]."""
    raw = text.replace("’", "'")
    low = raw.lower()
    if len(low) < 5 or low in DICT_WORDS:
        return [text]

    n = len(low)
    # DP: best score (fewer words, preferring longer valid dictionary words)
    dp: list[tuple[float, list[tuple[int, int]]] | None] = [None] * (n + 1)
    dp[0] = (0.0, [])
    for i in range(n):
        if dp[i] is None:
            continue
        base_score, base_parts = dp[i]
        for j in range(i + 2, n + 1):
            piece = low[i:j]
            if piece in DICT_WORDS:
                # Reward longer pieces, penalize 2-letter fragments slightly unless common
                bonus = (j - i) * 1.5 - (1.8 if (j - i) == 2 and piece not in COMMON_WORDS else 0.0) - 1.0
                cand_score = base_score + bonus
                if dp[j] is None or cand_score > dp[j][0]:
                    dp[j] = (cand_score, base_parts + [(i, j)])

    if dp[n] is None or len(dp[n][1]) < 2:
        return [text]
    # Only accept split if pieces aren't all tiny 2-letter noise
    parts = dp[n][1]
    if max(j - i for i, j in parts) < 3:
        return [text]
    return [raw[i:j] for i, j in parts]


def apply_glued_word_splitter(tokens: list[dict]) -> tuple[list[dict], list[str]]:
    out: list[dict] = []
    splits_log: list[str] = []
    for tok in tokens:
        pieces = split_glued_word(tok["text"])
        if len(pieces) == 1:
            out.append(tok)
            continue
        splits_log.append(f"{tok['text']} -> {' '.join(pieces)}")
        x, y, w, h = tok["box"]
        total_chars = max(1, sum(len(p) for p in pieces))
        cur_x = x
        for idx, p in enumerate(pieces):
            pw = w * (len(p) / total_chars)
            nt = dict(tok)
            nt["text"] = p
            nt["box"] = [cur_x, y, pw, h]
            nt["hyphen"] = tok.get("hyphen", False) if idx == len(pieces) - 1 else False
            out.append(nt)
            cur_x += pw
    return out, splits_log


def extract_gold_words(gold_mxl: Path) -> tuple[list[str], list[str]]:
    with zipfile.ZipFile(gold_mxl) as zf:
        xml_names = [
            n for n in zf.namelist()
            if (n.endswith(".xml") or n.endswith(".musicxml")) and not n.startswith("META-INF")
        ]
        root = ET.fromstring(zf.read(xml_names[0]))

    syllables: list[str] = []
    joined_words: list[str] = []
    for part in root.findall("part"):
        cur = ""
        for lyric in part.findall(".//lyric"):
            txt = (lyric.findtext("text") or "").strip()
            syl = (lyric.findtext("syllabic") or "single").strip()
            w = norm_word(txt)
            if not w:
                continue
            syllables.append(w)
            if syl in ("begin", "middle"):
                cur += w
            elif syl == "end":
                joined_words.append(cur + w)
                cur = ""
            else:
                if cur:
                    joined_words.append(cur)
                    cur = ""
                joined_words.append(w)
        if cur:
            joined_words.append(cur)
    return syllables, joined_words


def extract_pdf_embedded_tokens(pdf_path: Path, dpi: int = 300) -> tuple[list[dict] | None, float]:
    """Tier 0: Extract embedded PDF text words + pixel bounding boxes via pypdfium2.

    Returns (None, elapsedMs) if the PDF has no usable text layer (e.g., scanned/photo PDF).
    """
    t0 = time.monotonic()
    doc = pdfium.PdfDocument(str(pdf_path))
    scale = dpi / 72.0
    all_tokens: list[dict] = []
    total_alpha = 0

    for page_idx in range(len(doc)):
        page = doc[page_idx]
        pw, ph = page.get_size()
        tp = page.get_textpage()
        n_chars = tp.count_chars()
        if n_chars <= 0:
            continue
        # Walk characters and group adjacent lyric/text letters into words using coordinates
        cur_chars: list[str] = []
        cur_boxes: list[tuple[float, float, float, float]] = []

        def flush_word(trailing_hyphen: bool = False) -> None:
            nonlocal cur_chars, cur_boxes
            if not cur_chars:
                return
            word = "".join(cur_chars)
            # Filter out single stray music-font Latin artifacts (e.g., Bravura/Leland glyphs)
            if WORD_RE.fullmatch(word):
                x0 = min(b[0] for b in cur_boxes) * scale
                x1 = max(b[2] for b in cur_boxes) * scale
                # PDF y=0 is bottom; flip to image top-down coordinates
                y_top = (ph - max(b[3] for b in cur_boxes)) * scale
                y_bot = (ph - min(b[1] for b in cur_boxes)) * scale
                all_tokens.append({
                    "text": word,
                    "box": [x0, y_top, max(1.0, x1 - x0), max(1.0, y_bot - y_top)],
                    "hyphen": trailing_hyphen,
                    "confidence": 1.0,
                    "disagree": False,
                    "page": page_idx + 1,
                })
            cur_chars = []
            cur_boxes = []

        for ci in range(n_chars):
            ch = tp.get_text_range(ci, 1)
            if not ch:
                continue
            code = ord(ch[0])
            # Skip Private Use Area (SMuFL music glyphs like U+E000..U+F8FF)
            if 0xE000 <= code <= 0xF8FF:
                flush_word()
                continue
            if ch in ("-", "–"):
                flush_word(trailing_hyphen=True)
                continue
            is_word_ch = ch.isalpha() or ch in ("'", "’")
            if not is_word_ch:
                flush_word()
                continue
            box = tp.get_charbox(ci, loose=True)  # (left, bottom, right, top)
            if ch.isalpha():
                total_alpha += 1
            if cur_boxes:
                prev = cur_boxes[-1]
                prev_h = max(4.0, prev[3] - prev[1])
                gap_x = box[0] - prev[2]
                same_line = abs(((box[1] + box[3]) / 2.0) - ((prev[1] + prev[3]) / 2.0)) < prev_h * 0.6
                if not same_line or gap_x > prev_h * 0.35 or gap_x < -prev_h * 0.5:
                    flush_word()
            cur_chars.append(ch)
            cur_boxes.append(box)
        flush_word()

    elapsed_ms = (time.monotonic() - t0) * 1000.0
    if total_alpha < 15 or len(all_tokens) < 5:
        return None, elapsed_ms
    return all_tokens, elapsed_ms


def render_pdf_pages(pdf_path: Path, out_dir: Path, dpi: int = 200, deskew: bool = False) -> list[Path]:
    doc = pdfium.PdfDocument(str(pdf_path))
    paths: list[Path] = []
    scale = dpi / 72.0
    for idx in range(len(doc)):
        page = doc[idx]
        bitmap = page.render(scale=scale)
        pil_img = bitmap.to_pil()
        img_path = out_dir / f"page_{idx + 1}.png"
        pil_img.save(img_path)
        if deskew:
            deskew_image_inplace(img_path)
        paths.append(img_path)
    return paths


def deskew_image_inplace(img_path: Path) -> float:
    """Straighten tilted phone photos (up to +/-10 degrees) using dominant horizontal lines."""
    img = cv2.imread(str(img_path))
    if img is None:
        return 0.0
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    edges = cv2.Canny(gray, 50, 150, apertureSize=3)
    h, w = gray.shape
    lines = cv2.HoughLinesP(
        edges, 1, np.pi / 720.0, threshold=120,
        minLineLength=int(w * 0.18), maxLineGap=25,
    )
    if lines is None:
        return 0.0
    angles = []
    for x1, y1, x2, y2 in lines.reshape(-1, 4):
        dx = x2 - x1
        dy = y2 - y1
        if abs(dx) < 20:
            continue
        ang = math.degrees(math.atan2(dy, dx))
        if -10.0 <= ang <= 10.0:
            angles.append(ang)
    if len(angles) < 3:
        return 0.0
    med_angle = float(np.median(angles))
    if abs(med_angle) < 0.25:
        return 0.0
    M = cv2.getRotationMatrix2D((w / 2.0, h / 2.0), med_angle, 1.0)
    rotated = cv2.warpAffine(
        img, M, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE
    )
    cv2.imwrite(str(img_path), rotated)
    return med_angle


def detect_staff_boxes(img_path: Path) -> list[tuple[float, float]]:
    gray = cv2.imread(str(img_path), cv2.IMREAD_GRAYSCALE)
    if gray is None:
        return []
    h, w = gray.shape
    bw = cv2.adaptiveThreshold(
        gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 31, 15
    )
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (max(25, w // 40), 1))
    horiz = cv2.morphologyEx(bw, cv2.MORPH_OPEN, kernel)
    row_sum = horiz.sum(axis=1) / 255.0
    line_rows = np.where(row_sum > w * 0.14)[0]
    if len(line_rows) == 0:
        return []

    lines: list[float] = []
    start = line_rows[0]
    prev = line_rows[0]
    for r in line_rows[1:]:
        if r - prev > max(3, int(h * 0.002)):
            lines.append((start + prev) / 2.0)
            start = r
        prev = r
    lines.append((start + prev) / 2.0)

    staves: list[tuple[float, float]] = []
    group = [lines[0]]
    max_gap = max(24.0, h * 0.018)
    for y in lines[1:]:
        if y - group[-1] <= max_gap:
            group.append(y)
        else:
            if len(group) >= 3:
                y0, y1 = group[0], group[-1]
                staves.append(((y0 + y1) / 2.0 / h, max(12.0, (y1 - y0)) / h))
            group = [y]
    if len(group) >= 3:
        y0, y1 = group[0], group[-1]
        staves.append(((y0 + y1) / 2.0 / h, max(12.0, (y1 - y0)) / h))

    txt_path = img_path.with_suffix(".txt")
    txt_lines = [f"0 0.5 {cy:.6f} 0.9 {sh:.6f}" for cy, sh in staves]
    txt_path.write_text("\n".join(txt_lines), encoding="utf-8")
    return staves


def reconstruct_ocr_words(tokens: list[dict]) -> tuple[list[str], list[str]]:
    ordered = sorted(tokens, key=lambda t: (t.get("page", 1), round(t["box"][1] / 22.0), t["box"][0]))
    syllables: list[str] = []
    joined: list[str] = []
    buf = ""
    for tok in ordered:
        w = norm_word(tok["text"])
        if not w:
            continue
        syllables.append(w)
        if tok.get("hyphen"):
            buf += w
        else:
            joined.append(buf + w if buf else w)
            buf = ""
    if buf:
        joined.append(buf)
    return syllables, joined


def score_against_gold(gold_syl: list[str], gold_words: list[str], ocr_tokens: list[dict]) -> dict:
    ocr_syl, ocr_words = reconstruct_ocr_words(ocr_tokens)
    gold_word_set = set(gold_words)
    ocr_word_set = set(ocr_words) | set(ocr_syl)
    found_unique = gold_word_set & ocr_word_set
    missed_unique = sorted(gold_word_set - ocr_word_set)

    g_counts = Counter(gold_syl)
    o_counts = Counter(ocr_syl)
    matched_syl = sum(min(g_counts[k], o_counts[k]) for k in g_counts)
    total_gold_syl = max(1, sum(g_counts.values()))

    return {
        "uniqueWordRecall": len(found_unique) / max(1, len(gold_word_set)),
        "foundUnique": len(found_unique),
        "totalUnique": len(gold_word_set),
        "syllableRecall": matched_syl / total_gold_syl,
        "tokenCount": len(ocr_tokens),
        "missedSamples": missed_unique[:8],
    }


def run_vision(vision_bin: Path, pages: list[Path], flags: list[str]) -> tuple[list[dict], float, int]:
    subprocess.run([str(vision_bin), *flags, *(str(p) for p in pages)], check=True)
    all_tokens = []
    total_ms = 0.0
    total_crops = 0
    for idx, p in enumerate(pages):
        data = json.loads(p.with_suffix(".test-ocr.json").read_text(encoding="utf-8"))
        for t in data["tokens"]:
            t["page"] = idx + 1
            all_tokens.append(t)
        total_ms += data["elapsedMs"]
        total_crops += data["cropCount"]
    return all_tokens, total_ms, total_crops


def main() -> int:
    with tempfile.TemporaryDirectory(prefix="rehearsal-ocr-bench2-") as tmp:
        tmp_dir = Path(tmp)
        vision_bin = tmp_dir / "vision_crops_test"
        print("Compiling vision_crops_test.swift (CPU-only Apple Vision)...", flush=True)
        subprocess.run(["swiftc", "-O", str(SWIFT_SRC), "-o", str(vision_bin)], check=True)

        strat_names = [
            "1. Baseline (200dpi bands)",
            "2. 300dpi + deskew + 4x tiles",
            "3. + Glued-word splitter",
            "4. Tier 0 PDF text + S3 fallback",
        ]
        results = []

        for label, fixture_dir in FIXTURES:
            pdf_path = fixture_dir / "original.pdf"
            gold_path = fixture_dir / "gold.mxl"
            if not pdf_path.is_file() or not gold_path.is_file():
                continue
            gold_syl, gold_words = extract_gold_words(gold_path)

            # Render 200 DPI baseline (no deskew)
            d200 = tmp_dir / f"{fixture_dir.name}_200"
            d200.mkdir(parents=True, exist_ok=True)
            pages_200 = render_pdf_pages(pdf_path, d200, dpi=200, deskew=False)
            staves_200 = sum(len(detect_staff_boxes(p)) for p in pages_200)

            # Render 300 DPI + deskew
            d300 = tmp_dir / f"{fixture_dir.name}_300"
            d300.mkdir(parents=True, exist_ok=True)
            pages_300 = render_pdf_pages(pdf_path, d300, dpi=300, deskew=True)
            staves_300 = sum(len(detect_staff_boxes(p)) for p in pages_300)

            print(
                f"\n=== {label} ({len(pages_200)}p, staves 200dpi={staves_200} / 300dpi+deskew={staves_300}, "
                f"{len(set(gold_words))} unique gold words) ===",
                flush=True,
            )

            # Strategy 1: Baseline (200 DPI staff bands, Vision literal)
            t1, ms1, c1 = run_vision(vision_bin, pages_200, ["--mode", "bands", "--lang-correct", "off", "--upscale", "1"])
            s1 = score_against_gold(gold_syl, gold_words, t1)
            s1.update({"elapsedMs": round(ms1, 1), "cropCount": c1})

            # Strategy 2: 300 DPI + deskew + 4x tiles + Vision cross-check
            t2, ms2, c2 = run_vision(vision_bin, pages_300, ["--mode", "tiles", "--tiles", "4", "--lang-correct", "both", "--upscale", "2"])
            s2 = score_against_gold(gold_syl, gold_words, t2)
            s2.update({"elapsedMs": round(ms2, 1), "cropCount": c2})

            # Strategy 3: Strategy 2 + glued-word splitter
            t0_sp = time.monotonic()
            t3, splits_log = apply_glued_word_splitter(t2)
            ms3 = ms2 + (time.monotonic() - t0_sp) * 1000.0
            s3 = score_against_gold(gold_syl, gold_words, t3)
            s3.update({"elapsedMs": round(ms3, 1), "cropCount": c2, "splits": splits_log[:8]})

            # Strategy 4: Tier 0 Embedded PDF text + Strategy 3 fallback for photos
            pdf_tokens, pdf_ms = extract_pdf_embedded_tokens(pdf_path, dpi=300)
            if pdf_tokens is not None:
                t4, pdf_splits = apply_glued_word_splitter(pdf_tokens)
                s4 = score_against_gold(gold_syl, gold_words, t4)
                s4.update({"elapsedMs": round(pdf_ms, 1), "cropCount": 0, "source": "embedded-pdf", "splits": pdf_splits[:6]})
            else:
                s4 = dict(s3)
                s4["source"] = "ocr-fallback"

            row = {
                "fixture": label,
                "strategies": {
                    strat_names[0]: s1,
                    strat_names[1]: s2,
                    strat_names[2]: s3,
                    strat_names[3]: s4,
                },
            }
            for name in strat_names:
                sc = row["strategies"][name]
                extra = f" [{sc['source']}]" if "source" in sc else ""
                print(
                    f"  {name:<33} | Words: {sc['uniqueWordRecall']*100:5.1f}% ({sc['foundUnique']:2d}/{sc['totalUnique']:2d}) "
                    f"| Syl: {sc['syllableRecall']*100:5.1f}% | Time: {sc['elapsedMs']:6.0f}ms{extra}",
                    flush=True,
                )
            if splits_log:
                print(f"    Splits fixed: {', '.join(splits_log[:6])}", flush=True)
            results.append(row)

        print("\n=== OVERALL AVERAGE ===")
        for name in strat_names:
            w_avg = sum(r["strategies"][name]["uniqueWordRecall"] for r in results) / max(1, len(results))
            s_avg = sum(r["strategies"][name]["syllableRecall"] for r in results) / max(1, len(results))
            t_avg = sum(r["strategies"][name]["elapsedMs"] for r in results) / max(1, len(results))
            print(f"  {name:<33} | Words: {w_avg*100:5.1f}% | Syl: {s_avg*100:5.1f}% | Avg Time: {t_avg:6.0f}ms")

        if len(sys.argv) > 1:
            Path(sys.argv[1]).write_text(json.dumps(results, indent=2), encoding="utf-8")
            print(f"\nWrote JSON results to {sys.argv[1]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
