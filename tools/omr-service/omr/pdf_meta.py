"""PDF page counting, text metadata extraction, and spoken-cue helpers."""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import time
import zlib
from typing import Any, Dict, List, Optional


_PDF_PAGE_RE = re.compile(rb"/Type\s*/Page\b")


def detect_pdf_page_count(pdf_path: str) -> Optional[int]:
    """Lightweight stdlib PDF page counter (/Type /Page excluding /Pages)."""
    try:
        with open(pdf_path, "rb") as f:
            data = f.read(16 * 1024 * 1024)
        matches = _PDF_PAGE_RE.findall(data)
        if matches:
            return max(1, len(matches))
    except OSError:
        pass
    return None


SPOKEN_CUE_WORDS = (
    "spoken",
    "speak",
    "shout",
    "shouted",
    "whisper",
    "whispered",
    "clap",
    "claps",
    "snap",
    "snaps",
    "stomp",
    "chant",
    "rhythmically",
    "sprechstimme",
)
_SPOKEN_CUE_RE = re.compile(
    r"\b(" + "|".join(SPOKEN_CUE_WORDS) + r")\b", re.IGNORECASE
)
_PDF_MAX_STREAM_BYTES = 2 * 1024 * 1024
_PDF_NON_TEXT_DICT_RE = re.compile(
    rb"/(?:Image|DCTDecode|JPXDecode|JBIG2Decode|CCITTFaxDecode|Length1|Type1C|CIDFontType0C|OpenType)\b"
)
_PDF_TJ_ARRAY_RE = re.compile(rb"\[([^\]\r\n]{1,4096})\]\s*TJ")


def _decode_pdf_literal(raw: bytes) -> str:
    out = bytearray()
    i = 0
    n = len(raw)
    while i < n:
        ch = raw[i]
        if ch == 92 and i + 1 < n:  # backslash
            nxt = raw[i + 1]
            if nxt in (40, 41, 92):  # (, ), \
                out.append(nxt)
                i += 2
                continue
            if nxt == 110:  # n
                out.append(10)
                i += 2
                continue
            if nxt == 114:  # r
                out.append(13)
                i += 2
                continue
            if nxt == 116:  # t
                out.append(9)
                i += 2
                continue
            if 48 <= nxt <= 55:  # octal \ddd
                oct_digits = bytes([nxt])
                j = i + 2
                while j < min(n, i + 4) and 48 <= raw[j] <= 55:
                    oct_digits += bytes([raw[j]])
                    j += 1
                out.append(int(oct_digits, 8) & 0xFF)
                i = j
                continue
            out.append(nxt)
            i += 2
            continue
        out.append(ch)
        i += 1
    return out.decode("latin-1", errors="ignore")


def _decode_pdf_hex(hex_bytes: bytes) -> str:
    cleaned = re.sub(rb"[^0-9A-Fa-f]", b"", hex_bytes)
    if len(cleaned) % 2 == 1:
        cleaned += b"0"
    try:
        raw = bytes.fromhex(cleaned.decode("ascii"))
    except ValueError:
        return ""
    if raw.startswith(b"\xfe\xff") or (len(raw) >= 4 and len(raw) % 2 == 0 and raw[0] == 0):
        try:
            return raw.decode("utf-16-be", errors="ignore")
        except UnicodeDecodeError:
            pass
    return raw.decode("latin-1", errors="ignore")


def _extract_pdf_strings_from_stream(
    stream_bytes: bytes, deadline: Optional[float] = None
) -> List[str]:
    if not stream_bytes:
        return []
    if b"Tj" not in stream_bytes and b"TJ" not in stream_bytes and b"BT" not in stream_bytes:
        return []
    texts: List[str] = []

    def _scan_literals_and_hex(buf: bytes, sep: str = "") -> str:
        parts: List[str] = []
        i = 0
        n = len(buf)
        while i < n:
            if deadline is not None and (i & 4095) == 0 and time.monotonic() > deadline:
                break
            b = buf[i]
            if b == 40:  # '('
                depth = 1
                j = i + 1
                while j < n and depth > 0:
                    if buf[j] == 92:
                        j += 2
                        continue
                    if buf[j] == 40:
                        depth += 1
                    elif buf[j] == 41:
                        depth -= 1
                        if depth == 0:
                            break
                    j += 1
                if j - (i + 1) <= 8192:
                    parts.append(_decode_pdf_literal(buf[i + 1 : j]))
                i = j + 1
            elif b == 60 and i + 1 < n and buf[i + 1] != 60:  # '<' not '<<'
                end = buf.find(b">", i + 1, min(n, i + 4096))
                if end != -1:
                    parts.append(_decode_pdf_hex(buf[i + 1 : end]))
                    i = end + 1
                else:
                    i += 1
            else:
                i += 1
        return sep.join(parts)

    # Reconstruct kerned TJ arrays first so [(Spok) -15 (en)] TJ -> "Spoken"
    for m in _PDF_TJ_ARRAY_RE.finditer(stream_bytes):
        if deadline is not None and time.monotonic() > deadline:
            break
        joined = _scan_literals_and_hex(m.group(1), sep="")
        if joined.strip():
            texts.append(joined)

    # Also scan standalone Tj / ' / " text strings (space-separated across operators)
    if deadline is None or time.monotonic() <= deadline:
        outside = _PDF_TJ_ARRAY_RE.sub(b" ", stream_bytes)
        whole = _scan_literals_and_hex(outside, sep=" ")
        if whole.strip():
            texts.append(whole)
    return texts


def _safe_zlib_decompress(
    raw_stream: bytes, max_bytes: int = _PDF_MAX_STREAM_BYTES
) -> Optional[bytes]:
    for wbits in (zlib.MAX_WBITS, -zlib.MAX_WBITS):
        try:
            d = zlib.decompressobj(wbits)
            out = d.decompress(raw_stream, max_bytes + 1)
            if len(out) > max_bytes:
                return None
            return out
        except zlib.error:
            continue
    return None


_DYNAMICS_RE = re.compile(
    r"(?<![A-Za-z])(ppp|pp|mp|mf|fff|ff|sfz|fp|cresc\.?|decresc\.?|dim\.?|[pf])(?![A-Za-z])"
)
_TEMPO_RE = re.compile(
    r"\b(Allegro|Andante|Adagio|Moderato|Largo|Presto|Vivace|Lento|rit\.|ritard\.?|rall\.|accel\.|a tempo)\b",
    re.IGNORECASE,
)
_VOCAB_WORD_RE = re.compile(r"\b([A-Za-z]{3,})\b")
_PDF_FONT_RE = re.compile(rb"/Font\b")


def extract_pdf_text_metadata(
    pdf_path: str, prep_bin: Optional[str] = None
) -> Dict[str, Any]:
    """
    Extract real PDF text metadata (spoken cues, dynamics, tempo markings, lyric vocabulary).
    Prefers macOS PDFKit (`rehearsal-omr-prep text`) or `pdftotext` so subsetted CID/ToUnicode
    music fonts decode cleanly, and falls back to stdlib PDF stream parsing for minimal PDFs.
    """
    empty: Dict[str, Any] = {
        "isVectorPdf": False,
        "spokenCues": [],
        "dynamics": [],
        "tempoMarkings": [],
        "lyricVocabulary": [],
    }
    if not os.path.isfile(pdf_path):
        return empty

    counts: Dict[str, int] = {}
    dynamics_seen: Dict[str, str] = {}
    tempo_seen: Dict[str, str] = {}
    vocab: set[str] = set()
    extracted_any = False

    def _tally(text: str) -> None:
        nonlocal extracted_any
        if text.strip():
            extracted_any = True
        for m in _SPOKEN_CUE_RE.finditer(text):
            word = m.group(1).lower()
            counts[word] = counts.get(word, 0) + 1
        for m in _DYNAMICS_RE.finditer(text):
            tok = m.group(1)
            dynamics_seen.setdefault(tok.lower(), tok)
        for m in _TEMPO_RE.finditer(text):
            tok = m.group(1)
            tempo_seen.setdefault(tok.lower(), tok)
        for m in _VOCAB_WORD_RE.finditer(text):
            w = m.group(1)
            if len(vocab) < 800:
                vocab.add(w)

    def _build_result(is_vector: bool) -> Dict[str, Any]:
        spoken_cues = [
            {"text": word, "count": count}
            for word, count in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))
        ]
        return {
            "isVectorPdf": bool(is_vector),
            "spokenCues": spoken_cues,
            "dynamics": sorted(dynamics_seen.values(), key=str.lower),
            "tempoMarkings": sorted(tempo_seen.values(), key=str.lower),
            "lyricVocabulary": sorted(vocab, key=lambda s: (s.lower(), s))[:400],
        }

    native_checked = False
    native_text = ""
    extract_cmds: List[List[str]] = []
    if prep_bin and os.path.isfile(prep_bin) and os.access(prep_bin, os.X_OK):
        extract_cmds.append([prep_bin, "text", pdf_path])
    pdftotext_bin = shutil.which("pdftotext")
    if pdftotext_bin:
        extract_cmds.append([pdftotext_bin, "-q", pdf_path, "-"])

    for cmd in extract_cmds:
        try:
            proc = subprocess.run(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=10.0,
                check=False,
            )
            if proc.returncode == 0:
                native_checked = True
                if proc.stdout and proc.stdout.strip():
                    native_text = proc.stdout
                    break
        except (subprocess.TimeoutExpired, OSError):
            continue

    if native_text.strip():
        _tally(native_text)
        return _build_result(True)

    try:
        with open(pdf_path, "rb") as f:
            data = f.read(32 * 1024 * 1024)
    except OSError:
        return empty

    has_fonts = bool(_PDF_FONT_RE.search(data))
    has_images = bool(re.search(rb"/(?:Image|DCTDecode|JPXDecode|JBIG2Decode|CCITTFaxDecode)\b", data))
    if native_checked and has_images and not has_fonts:
        return empty

    deadline = time.monotonic() + 3.0
    pos = 0
    n = len(data)
    while pos < n:
        if time.monotonic() > deadline:
            break
        s_idx = data.find(b"stream", pos)
        if s_idx == -1:
            break
        after_kw = s_idx + 6
        if s_idx > 0 and chr(data[s_idx - 1]).isalpha():
            pos = after_kw
            continue
        if after_kw + 1 < n and data[after_kw : after_kw + 2] == b"\r\n":
            body_start = after_kw + 2
        elif after_kw < n and data[after_kw : after_kw + 1] == b"\n":
            body_start = after_kw + 1
        else:
            pos = after_kw
            continue

        e_idx = data.find(b"endstream", body_start)
        if e_idx == -1:
            break
        pos = e_idx + 9

        dict_slice = data[max(0, s_idx - 512) : s_idx]
        if _PDF_NON_TEXT_DICT_RE.search(dict_slice):
            continue

        raw_stream = data[body_start:e_idx]
        if raw_stream.endswith(b"\r\n"):
            raw_stream = raw_stream[:-2]
        elif raw_stream.endswith(b"\n"):
            raw_stream = raw_stream[:-1]

        if not raw_stream or len(raw_stream) > _PDF_MAX_STREAM_BYTES:
            continue

        is_flate = b"/FlateDecode" in dict_slice or b"/Fl" in dict_slice
        target: Optional[bytes] = None
        if is_flate or raw_stream[:1] == b"\x78":
            target = _safe_zlib_decompress(raw_stream, _PDF_MAX_STREAM_BYTES)
        if target is None:
            if is_flate:
                continue
            target = raw_stream

        if b"BT" not in target or b"ET" not in target:
            continue

        for s in _extract_pdf_strings_from_stream(target, deadline=deadline):
            _tally(s)

    return _build_result(bool(has_fonts and extracted_any))


def extract_pdf_spoken_cues(pdf_path: str) -> List[Dict[str, Any]]:
    """Backwards-compatible wrapper returning spokenCues from extract_pdf_text_metadata."""
    return extract_pdf_text_metadata(pdf_path)["spokenCues"]


def merge_spoken_cues(
    base: Optional[List[Dict[str, Any]]], extra: Optional[List[Dict[str, Any]]]
) -> List[Dict[str, Any]]:
    """Sum spoken-cue counts from two sources (PDF text + engine OCR sidecar)."""
    counts: Dict[str, int] = {}
    claps: Dict[str, List[int]] = {}   # printed clap or stomp names, with pages whose staff is missing
    for cues in (base or [], extra or []):
        for cue in cues or []:
            if not isinstance(cue, dict):
                continue
            word = str(cue.get("text") or "").strip().lower()
            if not word:
                continue
            try:
                count = int(cue.get("count") or 1)
            except (TypeError, ValueError):
                count = 1
            counts[word] = counts.get(word, 0) + max(1, count)
            if cue.get("kind") == "percussion":
                pages = [n for n in cue.get("missingPages") or [] if isinstance(n, int)]
                claps[word] = sorted({*claps.get(word, []), *pages})
    return [
        {"text": word, "count": count, **({"kind": "percussion", "missingPages": claps[word]} if word in claps else {})}
        for word, count in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))
    ]
