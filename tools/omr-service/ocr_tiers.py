"""Tiered, cross-platform lyrics OCR pipeline for Rehearsal Scan & Fix.

Tiers:
  - Tier 0 (pdf-text): Embedded PDF text + exact character boxes via pypdfium2
    (instant, ~100% accurate on digital PDFs, works on macOS/Linux/Windows).
  - Tier 1 (apple-vision / tesseract):
      * Optional fast OpenCV deskew for tilted phone photos (maps boxes back to
        original image coordinates without mutating HOMR's page image).
      * Apple Vision (macOS) via vision-lyrics (3x overlapping 2x-upscaled tiles
        + two-pass literal vs. language-corrected cross-check).
      * Tesseract CLI (Linux/Docker/macOS/Windows) on the same 3x overlapping
        2x-upscaled staff-band tiles.
      * When both Vision and Tesseract are available, cross-checks overlapping
        tokens and flags disagreements as uncertain.
  - Tier 2 (gemini-strips): Optional cloud tie-breaker on ONLY the cropped
    uncertain/disagreed lyric strips when GEMINI_API_KEY is configured.
    Preserves Tier 1's exact note-aligned bounding boxes.
"""

from __future__ import annotations

import base64
import io
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import urllib.error
import urllib.request
from typing import Any, Callable, Dict, List, Optional, Tuple

WORD_RE = re.compile(r"[^\W\d_]+(?:['’][^\W\d_]+)*")
# A verse number in front of its words: "1." or "2)". "1, 3." counts as 1. Keep in step with vision_lyrics.swift.
VERSE_NUMBER_RE = re.compile(r"(?<![\w.,:/])(\d{1,2})(?:\s*[,&]\s*\d{1,2})*[.)](?!\d)")
DEFAULT_GEMINI_MODEL = "gemini-2.5-flash-lite"


def available_tiers(vision_bin: Optional[str] = None) -> List[str]:
    """Return the list of lyrics OCR tiers available in the current environment."""
    tiers: List[str] = []
    try:
        import pypdfium2  # noqa: F401
        from PIL import Image  # noqa: F401
        tiers.append("pdf-text")
    except ImportError:
        pass
    vbin = vision_bin if vision_bin is not None else os.environ.get("OMR_VISION_BIN")
    if vbin and os.path.isfile(vbin) and os.access(vbin, os.X_OK):
        tiers.append("apple-vision")
    if shutil.which("tesseract"):
        tiers.append("tesseract")
    if os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY"):
        tiers.append("gemini-strips")
    return tiers


def _group_tokens_into_lines(tokens: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    if not tokens:
        return []
    ordered = sorted(
        tokens,
        key=lambda t: (t["box"][1] + t["box"][3] * 0.5, t["box"][0]),
    )
    groups: List[List[Dict[str, Any]]] = []
    for tok in ordered:
        cy = tok["box"][1] + tok["box"][3] * 0.5
        placed = False
        for grp in reversed(groups):
            ref = grp[0]
            ref_cy = ref["box"][1] + ref["box"][3] * 0.5
            tol = max(10.0, max(ref["box"][3], tok["box"][3]) * 0.7)
            if abs(cy - ref_cy) <= tol:
                grp.append(tok)
                placed = True
                break
        if not placed:
            groups.append([tok])

    lines: List[Dict[str, Any]] = []
    for grp in groups:
        grp.sort(key=lambda t: t["box"][0])
        text = " ".join(f"{t['text']}-" if t.get("hyphen") else t["text"] for t in grp)
        lines.append({"text": text, "tokens": grp})
    return lines


def _box_overlap(a: List[float], b: List[float]) -> float:
    x0 = max(a[0], b[0])
    y0 = max(a[1], b[1])
    x1 = min(a[0] + a[2], b[0] + b[2])
    y1 = min(a[1] + a[3], b[1] + b[3])
    inter = max(0.0, x1 - x0) * max(0.0, y1 - y0)
    if inter <= 0:
        return 0.0
    area_a = max(1.0, a[2] * a[3])
    area_b = max(1.0, b[2] * b[3])
    return inter / min(area_a, area_b)


def _deduplicate_tokens(tokens: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    kept: List[Dict[str, Any]] = []
    for tok in tokens:
        match_idx = None
        for idx, ex in enumerate(kept):
            if _box_overlap(ex["box"], tok["box"]) >= 0.45:
                match_idx = idx
                break
            cy_a = ex["box"][1] + ex["box"][3] * 0.5
            cy_b = tok["box"][1] + tok["box"][3] * 0.5
            cx_a = ex["box"][0] + ex["box"][2] * 0.5
            cx_b = tok["box"][0] + tok["box"][2] * 0.5
            if abs(cy_a - cy_b) < max(ex["box"][3], tok["box"][3]) * 0.5 and abs(cx_a - cx_b) < 8.0:
                match_idx = idx
                break
        if match_idx is None:
            kept.append(tok)
            continue
        cur = kept[match_idx]
        em_tok = float(tok.get("edgeMargin", 999.0))
        em_cur = float(cur.get("edgeMargin", 999.0))
        c_tok = float(tok.get("confidence", 0.5))
        c_cur = float(cur.get("confidence", 0.5))
        better = (
            (em_tok > em_cur + 4.0)
            or (abs(em_tok - em_cur) <= 4.0 and c_tok > c_cur + 0.05)
            or (abs(em_tok - em_cur) <= 4.0 and abs(c_tok - c_cur) <= 0.05 and len(tok["text"]) > len(cur["text"]))
        )
        if better:
            kept[match_idx] = tok
    return kept


def _restore_word_i(merged: List[Dict[str, Any]], raw: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Put back an "I" that tile merging dropped.

    One tile reads "Iwill" or "I will" while its neighbor, cut beside the "I", reads
    only "will". homr_vision.py later splits "Iwill" with its dictionary.
    Keep in step with restoreWordI in vision_lyrics.swift.
    """
    out = [dict(tok) for tok in merged]
    for tok in raw:
        text = tok["text"]
        if not text.startswith("I"):
            continue
        cur = next((t for t in out if _box_overlap(t["box"], tok["box"]) >= 0.45), None)
        if cur is None:
            continue
        x, _, w, _ = tok["box"]
        cx, cy, cw, ch = cur["box"]
        if text == "I":
            if cur["text"].lower().startswith("i") or cw <= w * 1.6 or x + w / 2 >= cx + cw * 0.3:
                continue
            cur["box"] = [x + w, cy, cx + cw - (x + w), ch]
            out.append(dict(tok))
        elif len(cur["text"]) >= 2 and text[1:] == cur["text"]:
            hyphen = bool(tok.get("hyphen") or cur.get("hyphen"))
            cur.update(tok, hyphen=hyphen)
    return out


# ---------------------------------------------------------------------------
# Tier 0: Embedded PDF text extraction (cross-platform, instant)
# ---------------------------------------------------------------------------

def has_garbled_text(pdf_path: Path | str, page_num: int) -> bool:
    """True for a scanned page whose hidden text, guessed by whatever made the file, is mostly noise.

    Notes and staff lines come out as loose letters and signs. On scans with good text those are at
    most 7 in 100 words; on garbled ones 15 or more.
    """
    try:
        import pypdfium2 as pdfium
        import pypdfium2.raw as pdfium_raw

        page = pdfium.PdfDocument(str(pdf_path))[page_num - 1]
        words = [word for word in page.get_textpage().get_text_range().split() if word not in "-–—_"]
        loose = [word for word in words if len(word) == 1 and word not in "aeiouyAEIOUY0123456789"]
        if len(loose) <= 0.12 * len(words):
            return False
        width, height = page.get_size()
        for picture in page.get_objects(filter=[pdfium_raw.FPDF_PAGEOBJ_IMAGE]):
            left, low, right, high = picture.get_bounds()
            wide = min(right, width) - max(left, 0)
            tall = min(high, height) - max(low, 0)
            if wide > 0 and tall > 0 and wide * tall >= 0.5 * width * height:
                return True
    except Exception:
        pass
    return False


def extract_pdf_page_ocr(pdf_path: Path | str, page_num: int, img_path: Path | str) -> bool:
    """Extract embedded PDF text words + pixel bounding boxes into <img_path>.ocr.json.

    Returns True when a usable embedded text layer was written; returns False for
    scanned/photo PDFs or non-PDF inputs so the caller falls back to Tier 1 OCR.
    """
    pdf_path = Path(pdf_path)
    img_path = Path(img_path)
    if pdf_path.suffix.lower() != ".pdf" or not pdf_path.is_file() or not img_path.is_file():
        return False
    try:
        import pypdfium2 as pdfium
        from PIL import Image
    except ImportError:
        return False

    try:
        with Image.open(img_path) as im:
            img_w, img_h = im.size
        doc = pdfium.PdfDocument(str(pdf_path))
        if not (1 <= page_num <= len(doc)):
            return False
        page = doc[page_num - 1]
        pw, ph = page.get_size()
        if pw <= 0 or ph <= 0:
            return False
        sx = img_w / float(pw)
        sy = img_h / float(ph)
        tp = page.get_textpage()
        n_chars = tp.count_chars()
        if n_chars <= 0:
            return False

        tokens: List[Dict[str, Any]] = []
        total_alpha = 0
        cur_chars: List[str] = []
        cur_boxes: List[Tuple[float, float, float, float]] = []

        def flush(trailing_hyphen: bool = False) -> None:
            nonlocal cur_chars, cur_boxes
            if not cur_chars:
                return
            word = "".join(cur_chars)
            if WORD_RE.fullmatch(word):
                x0 = min(b[0] for b in cur_boxes) * sx
                x1 = max(b[2] for b in cur_boxes) * sx
                y_top = (ph - max(b[3] for b in cur_boxes)) * sy
                y_bot = (ph - min(b[1] for b in cur_boxes)) * sy
                tokens.append({
                    "text": word,
                    "box": [x0, y_top, max(1.0, x1 - x0), max(1.0, y_bot - y_top)],
                    "hyphen": trailing_hyphen,
                    "confidence": 1.0,
                })
            cur_chars = []
            cur_boxes = []

        text = ""  # one character per index, so a match gives its position on the page
        for ci in range(n_chars):
            ch = tp.get_text_range(ci, 1)
            text += ch[0] if ch else " "
            if not ch:
                continue
            code = ord(ch[0])
            if 0xE000 <= code <= 0xF8FF:
                flush()
                continue
            if ch in ("-", "–"):
                flush(trailing_hyphen=True)
                continue
            if not (ch.isalpha() or ch in ("'", "’")):
                flush()
                continue
            box = tp.get_charbox(ci, loose=True)
            if ch.isalpha():
                total_alpha += 1
            if cur_boxes:
                prev = cur_boxes[-1]
                prev_h = max(4.0, prev[3] - prev[1])
                gap_x = box[0] - prev[2]
                same_line = abs(((box[1] + box[3]) / 2.0) - ((prev[1] + prev[3]) / 2.0)) < prev_h * 0.6
                if not same_line or gap_x > prev_h * 0.35 or gap_x < -prev_h * 0.5:
                    flush()
            cur_chars.append(ch)
            cur_boxes.append(box)
        flush()

        if total_alpha < 15 or len(tokens) < 5:
            return False

        verse_numbers = []
        for match in VERSE_NUMBER_RE.finditer(text):
            left, low, right, high = tp.get_charbox(match.start(1), loose=True)
            if 1 <= int(match.group(1)) <= 12:
                verse_numbers.append({
                    "number": int(match.group(1)),
                    "box": [left * sx, (ph - high) * sy, (right - left) * sx, (high - low) * sy],
                })

        lines = _group_tokens_into_lines(tokens)
        img_path.with_suffix(".ocr.json").write_text(
            json.dumps({
                "width": img_w,
                "height": img_h,
                "lines": lines,
                "verseNumbers": verse_numbers,
                "source": "pdf-text",
                "tiersUsed": ["pdf-text"],
            }),
            encoding="utf-8",
        )
        return True
    except Exception:
        return False


# ---------------------------------------------------------------------------
# Tier 1: Photo deskew + staff-band tiled Tesseract & Apple Vision cross-check
# ---------------------------------------------------------------------------

def _read_staff_bands(staff_txt_path: Path, image_height: int) -> Optional[List[Tuple[int, int]]]:
    if not staff_txt_path.is_file():
        return None
    staves: List[Tuple[float, float]] = []
    for raw in staff_txt_path.read_text(encoding="utf-8", errors="ignore").splitlines():
        parts = raw.split()
        if len(parts) < 5:
            continue
        try:
            cy = float(parts[2]) * image_height
            sh = float(parts[4]) * image_height
        except ValueError:
            continue
        if math.isfinite(cy) and math.isfinite(sh) and sh > 0:
            staves.append((cy, sh))
    if not staves:
        return None
    staves.sort(key=lambda s: s[0])

    bands: List[Tuple[int, int]] = []
    top_end = min(image_height, int(math.floor(staves[0][0] - 0.5 * staves[0][1])))
    if top_end >= 28:
        bands.append((0, top_end))
    for i, (cy, sh) in enumerate(staves):
        y0 = max(0, int(math.floor(cy + 0.38 * sh)))
        raw_y1 = (
            int(math.ceil(staves[i + 1][0] - 0.45 * staves[i + 1][1]))
            if i + 1 < len(staves)
            else int(math.ceil(cy + 4.2 * sh))
        )
        y1 = min(image_height, raw_y1)
        if y1 - y0 >= 22:
            bands.append((y0, y1))
    return bands or None


def _detect_skew_angle(img_path: Path) -> float:
    """Estimate small camera tilt (-10..+10 deg) using OpenCV Hough lines."""
    try:
        import cv2
        import numpy as np
    except ImportError:
        return 0.0
    gray = cv2.imread(str(img_path), cv2.IMREAD_GRAYSCALE)
    if gray is None:
        return 0.0
    h, w = gray.shape
    edges = cv2.Canny(gray, 50, 150, apertureSize=3)
    lines = cv2.HoughLinesP(
        edges, 1, np.pi / 720.0, threshold=120,
        minLineLength=int(w * 0.18), maxLineGap=25,
    )
    if lines is None:
        return 0.0
    angles: List[float] = []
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
    med = float(np.median(angles))
    return med if abs(med) >= 0.35 else 0.0


def _deskew_copy(img_path: Path, out_path: Path, angle_deg: float) -> bool:
    try:
        import cv2
    except ImportError:
        return False
    img = cv2.imread(str(img_path))
    if img is None:
        return False
    h, w = img.shape[:2]
    mat = cv2.getRotationMatrix2D((w / 2.0, h / 2.0), angle_deg, 1.0)
    rotated = cv2.warpAffine(img, mat, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    return bool(cv2.imwrite(str(out_path), rotated))


def _unrotate_box(box: List[float], width: int, height: int, angle_deg: float) -> List[float]:
    """Map a bounding box from a deskewed image (rotated by +angle_deg) back to original coords."""
    if abs(angle_deg) < 0.01:
        return box
    cx_img, cy_img = width / 2.0, height / 2.0
    bx, by, bw, bh = box
    tcx, tcy = bx + bw * 0.5, by + bh * 0.5
    # OpenCV getRotationMatrix2D rotates CCW by +angle_deg in image coords (y-down uses -sin/+sin).
    rad = math.radians(angle_deg)
    cos_a, sin_a = math.cos(rad), math.sin(rad)
    dx, dy = tcx - cx_img, tcy - cy_img
    orig_cx = cx_img + dx * cos_a - dy * sin_a
    orig_cy = cy_img + dx * sin_a + dy * cos_a
    return [orig_cx - bw * 0.5, orig_cy - bh * 0.5, bw, bh]


def run_tesseract_tiled(
    img_path: Path,
    staff_txt_path: Path,
    tiles: int = 3,
    upscale: int = 2,
    overlap_ratio: float = 0.12,
    tess_bin: Optional[str] = None,
) -> Optional[List[Dict[str, Any]]]:
    """Run Tesseract CLI across overlapping upscaled staff-band tiles."""
    tess = tess_bin or shutil.which("tesseract")
    if not tess:
        return None
    try:
        from PIL import Image
    except ImportError:
        return None

    with Image.open(img_path) as im:
        img_w, img_h = im.size
        bands = _read_staff_bands(staff_txt_path, img_h)
        crops: List[Tuple[int, int, int, int, int]] = []
        if bands:
            for y0, y1 in bands:
                step = img_w / float(max(1, tiles))
                pad = int(math.ceil(step * overlap_ratio))
                for t in range(max(1, tiles)):
                    x0 = max(0, int(math.floor(t * step)) - (pad if t > 0 else 0))
                    x1 = min(img_w, int(math.ceil((t + 1) * step)) + (pad if t + 1 < tiles else 0))
                    if x1 - x0 >= 32 and y1 - y0 >= 16:
                        crops.append((x0, y0, x1, y1, upscale))
        else:
            crops.append((0, 0, img_w, img_h, 1))

        tokens: List[Dict[str, Any]] = []
        resample = getattr(Image, "Resampling", Image).LANCZOS
        with tempfile.TemporaryDirectory(prefix="rehearsal-tess-") as td:
            td_path = Path(td)
            for idx, (x0, y0, x1, y1, up) in enumerate(crops):
                crop = im.crop((x0, y0, x1, y1))
                cw, ch = crop.size
                if up > 1:
                    crop = crop.resize((cw * up, ch * up), resample=resample)
                crop_file = td_path / f"tile_{idx}.png"
                crop.save(crop_file)
                res = subprocess.run(
                    [tess, str(crop_file), "stdout", "--psm", "6", "tsv"],
                    capture_output=True, text=True, check=False, timeout=20,
                )
                for row in res.stdout.splitlines()[1:]:
                    cols = row.split("\t")
                    if len(cols) < 12:
                        continue
                    raw_text = cols[11].strip()
                    if not raw_text:
                        continue
                    try:
                        conf = max(0.0, min(1.0, float(cols[10]) / 100.0))
                        lx = float(cols[6]) / up
                        ly = float(cols[7]) / up
                        lw = float(cols[8]) / up
                        lh = float(cols[9]) / up
                    except ValueError:
                        continue
                    if conf < 0.25 or lw <= 0 or lh <= 0:
                        continue
                    for m in WORD_RE.finditer(raw_text):
                        word = m.group(0)
                        has_h = m.end() < len(raw_text) and raw_text[m.end()] == "-"
                        edge_margin = min(lx, cw - (lx + lw))
                        tokens.append({
                            "text": word,
                            "box": [x0 + lx, y0 + ly, lw, lh],
                            "hyphen": has_h,
                            "confidence": conf,
                            "edgeMargin": edge_margin,
                        })
        return _restore_word_i(_deduplicate_tokens(tokens), tokens)


def cross_check_ocr(
    primary_tokens: List[Dict[str, Any]],
    secondary_tokens: List[Dict[str, Any]],
    low_conf_threshold: float = 0.72,
) -> List[Dict[str, Any]]:
    """Cross-check two OCR readers on the same page and flag disagreements/low confidence."""
    if not secondary_tokens:
        out = []
        for tok in primary_tokens:
            nt = dict(tok)
            conf = float(nt.get("confidence", 0.85))
            nt["uncertain"] = conf < low_conf_threshold
            out.append(nt)
        return out

    merged: List[Dict[str, Any]] = []
    used_sec = set()
    for p in primary_tokens:
        best_i = None
        best_ov = 0.0
        for i, s in enumerate(secondary_tokens):
            if i in used_sec:
                continue
            ov = _box_overlap(p["box"], s["box"])
            if ov > best_ov:
                best_ov = ov
                best_i = i
        if best_i is not None and best_ov >= 0.4:
            used_sec.add(best_i)
            s = secondary_tokens[best_i]
            p_conf = float(p.get("confidence", 0.85))
            s_conf = float(s.get("confidence", 0.75))
            if p["text"].casefold() == s["text"].casefold():
                chosen = dict(p)
                chosen["confidence"] = max(p_conf, s_conf, 0.95)
                chosen["hyphen"] = bool(p.get("hyphen") or s.get("hyphen"))
                chosen["uncertain"] = False
                merged.append(chosen)
            else:
                # Disagreement: prefer primary (Vision) unless secondary is much higher confidence,
                # and mark uncertain so Tier 2 can tie-break if enabled.
                use_sec = (s_conf > p_conf + 0.15) and len(s["text"]) >= 2
                chosen = dict(s if use_sec else p)
                chosen["hyphen"] = bool(p.get("hyphen") or s.get("hyphen"))
                chosen["uncertain"] = True
                chosen["altText"] = p["text"] if use_sec else s["text"]
                merged.append(chosen)
        else:
            nt = dict(p)
            nt["uncertain"] = float(nt.get("confidence", 0.85)) < low_conf_threshold
            merged.append(nt)

    for i, s in enumerate(secondary_tokens):
        if i in used_sec:
            continue
        if float(s.get("confidence", 0.0)) >= 0.75:
            nt = dict(s)
            nt["uncertain"] = True
            nt["altText"] = ""
            merged.append(nt)
    return merged


# ---------------------------------------------------------------------------
# Tier 2: Optional Gemini tie-breaker on ONLY uncertain/disagreed lyric strips
# ---------------------------------------------------------------------------

def _default_gemini_requester(url: str, payload: Dict[str, Any], timeout: float = 15.0) -> Dict[str, Any]:
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url, data=data, headers={"Content-Type": "application/json"}, method="POST"
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def verify_uncertain_strips_gemini(
    img_path: Path,
    lines: List[Dict[str, Any]],
    api_key: Optional[str] = None,
    model: Optional[str] = None,
    max_strips: int = 8,
    requester: Optional[Callable[[str, Dict[str, Any], float], Dict[str, Any]]] = None,
) -> Tuple[List[Dict[str, Any]], int]:
    """Send only cropped uncertain lyric strips to Gemini Flash-Lite to tie-break text.

    Preserves Tier 1's exact word bounding boxes & hyphens. Returns (updated_lines, strips_checked).
    """
    key = api_key or os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    if not key or not img_path.is_file():
        return lines, 0
    try:
        from PIL import Image
    except ImportError:
        return lines, 0

    uncertain_indices = [
        idx for idx, line in enumerate(lines)
        if any(tok.get("uncertain") for tok in line.get("tokens") or [])
    ][:max_strips]
    if not uncertain_indices:
        return lines, 0

    eff_model = (model or os.environ.get("OMR_LYRICS_AI_MODEL") or DEFAULT_GEMINI_MODEL).strip()
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{eff_model}:generateContent?key={key}"
    )
    call_fn = requester or _default_gemini_requester
    updated = [dict(line, tokens=[dict(t) for t in line.get("tokens") or []]) for line in lines]
    checked = 0

    with Image.open(img_path) as im:
        img_w, img_h = im.size
        for idx in uncertain_indices:
            toks = updated[idx]["tokens"]
            if not toks:
                continue
            x0 = max(0, int(min(t["box"][0] for t in toks)) - 24)
            y0 = max(0, int(min(t["box"][1] for t in toks)) - 14)
            x1 = min(img_w, int(max(t["box"][0] + t["box"][2] for t in toks)) + 24)
            y1 = min(img_h, int(max(t["box"][1] + t["box"][3] for t in toks)) + 14)
            if x1 - x0 < 16 or y1 - y0 < 10:
                continue

            buf = io.BytesIO()
            im.crop((x0, y0, x1, y1)).save(buf, format="PNG")
            b64 = base64.b64encode(buf.getvalue()).decode("ascii")
            draft = " ".join(t["text"] for t in toks)
            prompt = (
                "Read the printed sheet-music lyrics in this cropped strip from left to right. "
                f"OCR draft ({len(toks)} tokens): {draft!r}. "
                f"Return ONLY a JSON array of exactly {len(toks)} strings matching the printed syllables/words "
                "in order (no punctuation, no markdown)."
            )
            payload = {
                "contents": [{
                    "parts": [
                        {"text": prompt},
                        {"inline_data": {"mime_type": "image/png", "data": b64}},
                    ]
                }],
                "generationConfig": {"temperature": 0.0, "responseMimeType": "application/json"},
            }
            try:
                resp = call_fn(url, payload, 15.0)
                checked += 1
                raw_out = (
                    resp.get("candidates", [{}])[0]
                    .get("content", {})
                    .get("parts", [{}])[0]
                    .get("text", "")
                ).strip()
                parsed = json.loads(raw_out)
                if isinstance(parsed, list) and len(parsed) == len(toks):
                    clean_words = [str(w).strip() for w in parsed]
                    if all(clean_words):
                        for tok, new_word in zip(toks, clean_words):
                            tok["text"] = new_word
                            tok["uncertain"] = False
                            tok["confidence"] = 0.96
                        updated[idx]["text"] = " ".join(
                            f"{t['text']}-" if t.get("hyphen") else t["text"] for t in toks
                        )
            except (urllib.error.URLError, TimeoutError, OSError, ValueError, KeyError, IndexError):
                continue

    return updated, checked


# ---------------------------------------------------------------------------
# Unified entrypoint
# ---------------------------------------------------------------------------

def run_tiered_page_ocr(
    img_path: Path | str,
    pdf_path: Optional[Path | str] = None,
    page_num: int = 1,
    vision_bin: Optional[str] = None,
    enable_gemini: bool = True,
) -> bool:
    """Populate <img_path>.ocr.json using Tier 0 -> Tier 1 (Vision/Tesseract) -> Tier 2 (Gemini)."""
    img_path = Path(img_path)
    ocr_path = img_path.with_suffix(".ocr.json")
    if ocr_path.is_file():
        return True

    # Garbled hidden text is only a fallback for when the picture itself can't be read.
    if pdf_path and has_garbled_text(pdf_path, page_num):
        return (run_tiered_page_ocr(img_path, None, page_num, vision_bin, enable_gemini)
                or extract_pdf_page_ocr(pdf_path, page_num, img_path))

    # Tier 0: Embedded PDF text
    if pdf_path and extract_pdf_page_ocr(pdf_path, page_num, img_path):
        return True

    if not img_path.is_file():
        return False

    vbin = vision_bin if vision_bin is not None else os.environ.get("OMR_VISION_BIN")
    has_vision = bool(vbin and os.path.isfile(vbin) and os.access(vbin, os.X_OK))
    has_tess = bool(shutil.which("tesseract"))
    if not has_vision and not has_tess:
        return False

    try:
        from PIL import Image
        with Image.open(img_path) as im:
            img_w, img_h = im.size
    except Exception:
        img_w, img_h = 0, 0

    staff_txt = img_path.with_suffix(".txt")
    skew_deg = _detect_skew_angle(img_path)
    tiers_used: List[str] = []

    with tempfile.TemporaryDirectory(prefix="rehearsal-ocr-tier1-") as td:
        td_path = Path(td)
        work_img = img_path
        work_staff = staff_txt
        if abs(skew_deg) >= 0.35:
            deskewed = td_path / img_path.name
            if _deskew_copy(img_path, deskewed, skew_deg):
                work_img = deskewed
                if staff_txt.is_file():
                    work_staff = deskewed.with_suffix(".txt")
                    shutil.copyfile(staff_txt, work_staff)
                tiers_used.append("deskew")

        vision_tokens: List[Dict[str, Any]] = []
        verse_numbers: List[Dict[str, Any]] = []
        if has_vision:
            try:
                subprocess.run([str(vbin), str(work_img)], check=True, timeout=45, capture_output=True)
                v_json = work_img.with_suffix(".ocr.json")
                if v_json.is_file():
                    v_data = json.loads(v_json.read_text(encoding="utf-8"))
                    if not img_w:
                        img_w, img_h = v_data.get("width", 0), v_data.get("height", 0)
                    verse_numbers = v_data.get("verseNumbers") or []
                    for line in v_data.get("lines") or []:
                        for tok in line.get("tokens") or []:
                            nt = dict(tok)
                            nt.setdefault("confidence", 0.88)
                            vision_tokens.append(nt)
                    tiers_used.append("apple-vision")
            except (OSError, subprocess.SubprocessError, ValueError):
                pass

        tess_tokens: List[Dict[str, Any]] = []
        if has_tess:
            t_res = run_tesseract_tiled(work_img, work_staff)
            if t_res is not None:
                tess_tokens = t_res
                tiers_used.append("tesseract")

        if vision_tokens:
            merged = cross_check_ocr(vision_tokens, tess_tokens)
        elif tess_tokens:
            merged = cross_check_ocr(tess_tokens, [])
        else:
            return False

        # Map boxes back to original coordinates if we deskewed a tilted photo.
        if abs(skew_deg) >= 0.35 and img_w and img_h:
            for tok in merged + verse_numbers:
                tok["box"] = _unrotate_box(tok["box"], img_w, img_h, skew_deg)

    lines = _group_tokens_into_lines(merged)

    # Tier 2: Optional Gemini strip tie-breaker for uncertain lines only
    if enable_gemini and (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")):
        lines, checked = verify_uncertain_strips_gemini(img_path, lines)
        if checked > 0:
            tiers_used.append("gemini-strips")

    # Strip internal scratch fields before saving .ocr.json (keep uncertain flag for UI indicators)
    clean_lines = []
    for line in lines:
        clean_toks = []
        for t in line["tokens"]:
            tok_out = {"text": t["text"], "box": t["box"], "hyphen": bool(t.get("hyphen"))}
            if t.get("uncertain"):
                tok_out["uncertain"] = True
            clean_toks.append(tok_out)
        clean_lines.append({"text": line["text"], "tokens": clean_toks})

    ocr_path.write_text(
        json.dumps({
            "width": img_w,
            "height": img_h,
            "lines": clean_lines,
            "verseNumbers": verse_numbers,
            "source": "+".join(tiers_used),
            "tiersUsed": tiers_used,
        }),
        encoding="utf-8",
    )
    return True
