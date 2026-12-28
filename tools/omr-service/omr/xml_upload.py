"""MusicXML/MXL handling, Audiveris output inspection, and HTTP upload parsing."""

from __future__ import annotations

import io
import json
import os
import re
import xml.etree.ElementTree as ET
import zipfile
from typing import Any, Dict, List, Optional, Tuple

from omr.config import ALLOWED_EXTENSIONS, ALLOWED_MIMES
from omr.pdf_meta import merge_spoken_cues


def _strip_ns(tag: str) -> str:
    if "}" in tag:
        return tag.split("}", 1)[1]
    return tag


def validate_musicxml(xml_text: str) -> Tuple[bool, str]:
    """Validate MusicXML string: well-formed XML with >=1 part, >=1 measure, >=1 note."""
    if not xml_text or not xml_text.strip():
        return False, "empty xml"
    try:
        root = ET.fromstring(xml_text.strip())
    except ET.ParseError as exc:
        return False, f"xml parse error: {exc}"

    root_tag = _strip_ns(root.tag)
    if root_tag not in ("score-partwise", "score-timewise"):
        return False, f"unexpected root tag: {root_tag}"

    part_count = 0
    measure_count = 0
    note_count = 0
    for elem in root.iter():
        t = _strip_ns(elem.tag)
        if t == "part":
            part_count += 1
        elif t == "measure":
            measure_count += 1
        elif t == "note":
            note_count += 1

    if part_count < 1 or measure_count < 1 or note_count < 1:
        return (
            False,
            f"insufficient music content (parts={part_count}, measures={measure_count}, notes={note_count})",
        )
    return True, "ok"


def decode_xml_bytes(raw_bytes: bytes) -> str:
    if not raw_bytes:
        return ""
    if raw_bytes.startswith(b"\xef\xbb\xbf"):
        return raw_bytes.decode("utf-8-sig")
    if raw_bytes.startswith((b"\xff\xfe", b"\xfe\xff")):
        return raw_bytes.decode("utf-16")
    return raw_bytes.decode("utf-8")


def extract_musicxml_from_mxl_bytes(mxl_bytes: bytes) -> str:
    """Decompress a .mxl archive and return the primary MusicXML string."""
    with zipfile.ZipFile(io.BytesIO(mxl_bytes), "r") as zf:
        names = zf.namelist()
        rootfile: Optional[str] = None
        if "META-INF/container.xml" in names:
            container_text = decode_xml_bytes(zf.read("META-INF/container.xml"))
            container_root = ET.fromstring(container_text)
            for elem in container_root.iter():
                if _strip_ns(elem.tag) == "rootfile":
                    fp = elem.attrib.get("full-path", "").strip()
                    if fp:
                        rootfile = fp
                        break
        if not rootfile or rootfile not in names:
            candidates = [
                n
                for n in names
                if not n.endswith("/")
                and not n.upper().startswith("META-INF/")
                and n.lower().endswith((".musicxml", ".xml"))
            ]
            if not candidates:
                raise ValueError("no MusicXML entry in .mxl archive")
            rootfile = sorted(candidates)[0]
        return decode_xml_bytes(zf.read(rootfile))


def package_musicxml_to_mxl(xml_text: str) -> bytes:
    """Package a MusicXML string into a valid .mxl ZIP archive (Stored method 0)."""
    container_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        "<container>\n"
        "  <rootfiles>\n"
        '    <rootfile full-path="score.musicxml" media-type="application/vnd.recordare.musicxml+xml"/>\n'
        "  </rootfiles>\n"
        "</container>\n"
    ).encode("utf-8")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_STORED) as zf:
        zf.writestr("META-INF/container.xml", container_xml)
        zf.writestr("score.musicxml", xml_text.encode("utf-8"))
    return buf.getvalue()


AUDIVERIS_STEPS: Tuple[str, ...] = (
    "LOAD",
    "BINARY",
    "SCALE",
    "GRID",
    "HEADERS",
    "STEM_SEEDS",
    "BEAMS",
    "LEDGERS",
    "HEADS",
    "STEMS",
    "REDUCTION",
    "CUE_BEAMS",
    "TEXTS",
    "MEASURES",
    "CHORDS",
    "CURVES",
    "SYMBOLS",
    "LINKS",
    "RHYTHMS",
    "PAGE",
    "SCORE",
    "EXPORT",
)
_AUDIVERIS_STEP_INDEX: Dict[str, int] = {name: i for i, name in enumerate(AUDIVERIS_STEPS)}
_SHEETS_IN_RE = re.compile(r"\b(\d+)\s+sheets\s+in\b", re.IGNORECASE)
_STEP_MON_RE = re.compile(r"\[[^\]]*#(\d+)\][^\n]*?StepMonitoring\s+\d+\s*\|\s*([A-Z_]+)")
_INVALID_SHEET_RE = re.compile(
    r"Sheet\s+[^\s#]+#(\d+)\s+flagged\s+as\s+invalid", re.IGNORECASE
)
_STORED_SHEET_RE = re.compile(r"Stored\s+/sheet#(\d+)/sheet#\1\.xml", re.IGNORECASE)
_OMR_SHEET_ENTRY_RE = re.compile(r"^sheet#(\d+)/sheet#\1\.xml$")


def inspect_omr_pages(omr_path: str) -> Tuple[List[int], List[int]]:
    """
    Inspect an Audiveris .omr zip archive and return (valid_pages, invalid_pages).
    Checks sheet#<N>/sheet#<N>.xml entries and book.xml sheet metadata.
    """
    try:
        with zipfile.ZipFile(omr_path, "r") as zf:
            names = zf.namelist()
            book_invalid: set[int] = set()
            book_all: set[int] = set()
            if "book.xml" in names:
                try:
                    broot = ET.fromstring(decode_xml_bytes(zf.read("book.xml")))
                    for el in broot.iter():
                        if _strip_ns(el.tag) == "sheet":
                            raw_id = el.attrib.get("id") or el.attrib.get("number") or ""
                            m_num = re.search(r"(\d+)", raw_id)
                            if not m_num:
                                continue
                            snum = int(m_num.group(1))
                            book_all.add(snum)
                            if el.attrib.get("invalid", "").lower() == "true":
                                book_invalid.add(snum)
                except Exception:
                    pass

            valid_pages: List[int] = []
            invalid_pages: List[int] = sorted(book_invalid)
            seen_sheets: set[int] = set()
            for name in names:
                m = _OMR_SHEET_ENTRY_RE.match(name)
                if not m:
                    continue
                snum = int(m.group(1))
                seen_sheets.add(snum)
                if snum in book_invalid:
                    continue
                try:
                    sroot = ET.fromstring(decode_xml_bytes(zf.read(name)))
                    if sroot.attrib.get("invalid", "").lower() == "true":
                        if snum not in invalid_pages:
                            invalid_pages.append(snum)
                        continue
                    has_measure = any(_strip_ns(el.tag) == "measure" for el in sroot.iter())
                    step_attr = (
                        sroot.attrib.get("last-step") or sroot.attrib.get("step") or ""
                    ).upper()
                    if has_measure or step_attr in ("PAGE", "SCORE", "EXPORT"):
                        valid_pages.append(snum)
                    else:
                        if snum not in invalid_pages:
                            invalid_pages.append(snum)
                except Exception:
                    if snum not in invalid_pages:
                        invalid_pages.append(snum)

            for snum in sorted(book_all - seen_sheets):
                if snum not in invalid_pages:
                    invalid_pages.append(snum)

            return sorted(valid_pages), sorted(invalid_pages)
    except (zipfile.BadZipFile, OSError):
        return [], []


def find_omr_project_file(out_dir: str, input_stem: Optional[str] = None) -> Optional[str]:
    """Locate a saved Audiveris .omr project file inside out_dir."""
    omr_files: List[str] = []
    for root, _dirs, files in os.walk(out_dir):
        for name in sorted(files):
            if name.lower().endswith(".omr"):
                omr_files.append(os.path.join(root, name))
    if not omr_files:
        return None
    if input_stem:
        target = f"{input_stem.lower()}.omr"
        for path in omr_files:
            if os.path.basename(path).lower() == target:
                return path
    return sorted(omr_files)[0]


def read_engine_spoken_cues(export_path: Optional[str]) -> List[Dict[str, Any]]:
    """Read a wrapper engine's spoken-cue sidecar beside its MusicXML export.

    homr_vision writes `<export-stem>.spoken-cues.json` (a list of
    {text, count}) because HOMR never emits X-noteheads for spoken passages;
    engines without a sidecar simply return no cues.
    """
    if not export_path:
        return []
    sidecar = os.path.splitext(export_path)[0] + ".spoken-cues.json"
    try:
        with open(sidecar, "r", encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return []
    if isinstance(data, dict):
        data = data.get("spokenCues") or []
    if not isinstance(data, list):
        return []
    return merge_spoken_cues([], [c for c in data if isinstance(c, dict) and c.get("text")])


def read_engine_lyrics_ocr(export_path: Optional[str]) -> Optional[Dict[str, Any]]:
    """Read the lyrics-OCR sidecar (per-page Vision lines + staff geometry)
    homr_vision writes beside its export, for a later lyrics re-match pass."""
    if not export_path:
        return None
    sidecar = os.path.splitext(export_path)[0] + ".lyrics-ocr.json"
    try:
        with open(sidecar, "r", encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return None
    if isinstance(data, dict) and isinstance(data.get("pages"), list):
        return data
    return None


def _friendly_step_detail(
    step_name: str, current_page: Optional[int], total_pages: Optional[int]
) -> str:
    if total_pages and total_pages > 1 and current_page:
        prefix = f"Page {current_page} of {total_pages} — "
    elif current_page and total_pages == 1:
        prefix = ""
    elif current_page:
        prefix = f"Page {current_page} — "
    else:
        prefix = ""

    if step_name in ("LOAD", "BINARY", "SCALE"):
        if total_pages and total_pages > 1 and not current_page:
            return f"Opening PDF ({total_pages} pages)…"
        return f"{prefix}preparing page image…"
    if step_name in ("GRID", "HEADERS", "MEASURES"):
        return f"{prefix}finding staves and barlines…"
    if step_name in ("STEM_SEEDS", "BEAMS", "LEDGERS", "HEADS", "STEMS", "REDUCTION", "CUE_BEAMS"):
        return f"{prefix}reading notes, stems, and beams…"
    if step_name in ("TEXTS", "CHORDS", "CURVES", "SYMBOLS", "LINKS", "RHYTHMS"):
        return f"{prefix}reading rhythms and markings…"
    if step_name in ("PAGE", "SCORE"):
        return f"{prefix}building score layout…"
    if step_name == "EXPORT":
        return "Exporting MusicXML…"
    return f"{prefix}reading sheet music…"


def _count_measures_in_export(path: str) -> int:
    try:
        with open(path, "rb") as f:
            raw = f.read()
        xml_text = (
            extract_musicxml_from_mxl_bytes(raw)
            if path.lower().endswith(".mxl")
            else decode_xml_bytes(raw)
        )
        root = ET.fromstring(xml_text.strip())
        return sum(1 for el in root.iter() if _strip_ns(el.tag) == "measure")
    except Exception:
        return -1


def find_audiveris_output(out_dir: str, input_stem: Optional[str] = None) -> Optional[str]:
    """Recursively locate the primary exported .mxl or .musicxml/.xml file in out_dir."""
    mxl_files: List[str] = []
    musicxml_files: List[str] = []
    xml_files: List[str] = []
    for root, _dirs, files in os.walk(out_dir):
        for name in sorted(files):
            lower = name.lower()
            full = os.path.join(root, name)
            if lower.endswith(".mxl"):
                mxl_files.append(full)
            elif lower.endswith(".musicxml"):
                musicxml_files.append(full)
            elif lower.endswith(".xml") and lower != "container.xml":
                xml_files.append(full)
    if mxl_files:
        if len(mxl_files) == 1:
            return mxl_files[0]
        if input_stem:
            target = f"{input_stem.lower()}.mxl"
            for path in mxl_files:
                if os.path.basename(path).lower() == target:
                    return path
        best = max(mxl_files, key=lambda p: (_count_measures_in_export(p), -len(p)))
        return best
    if musicxml_files:
        if len(musicxml_files) == 1:
            return musicxml_files[0]
        return max(musicxml_files, key=lambda p: (_count_measures_in_export(p), -len(p)))
    if xml_files:
        if len(xml_files) == 1:
            return xml_files[0]
        return max(xml_files, key=lambda p: (_count_measures_in_export(p), -len(p)))
    return None


def _parse_header_params(value: str) -> Tuple[str, Dict[str, str]]:
    parts = value.split(";")
    main = parts[0].strip().lower()
    params: Dict[str, str] = {}
    for part in parts[1:]:
        if "=" not in part:
            continue
        k, v = part.split("=", 1)
        k = k.strip().lower()
        v = v.strip()
        if len(v) >= 2 and v[0] == '"' and v[-1] == '"':
            v = v[1:-1].replace('\\"', '"').replace("\\\\", "\\")
        params[k] = v
    return main, params


def parse_multipart_form_data(
    body: bytes, content_type: str
) -> Tuple[Dict[str, str], Optional[Tuple[str, str, bytes]]]:
    """
    Binary-safe RFC 7578 multipart/form-data parser (stdlib only, no cgi module).
    Returns (text_fields, file_tuple_or_None) where file_tuple is (filename, mime_type, bytes).
    """
    ctype, params = _parse_header_params(content_type)
    if ctype != "multipart/form-data":
        raise ValueError("not multipart/form-data")
    boundary = params.get("boundary")
    if not boundary:
        raise ValueError("missing multipart boundary")

    delim = ("--" + boundary).encode("latin-1")
    chunks = body.split(delim)
    fields: Dict[str, str] = {}
    file_part: Optional[Tuple[str, str, bytes]] = None

    for chunk in chunks[1:]:
        if chunk.startswith(b"--"):
            break
        if chunk.startswith(b"\r\n"):
            chunk = chunk[2:]
        elif chunk.startswith(b"\n"):
            chunk = chunk[1:]

        sep = b"\r\n\r\n"
        sep_idx = chunk.find(sep)
        if sep_idx == -1:
            sep = b"\n\n"
            sep_idx = chunk.find(sep)
            if sep_idx == -1:
                continue

        raw_headers = chunk[:sep_idx].decode("latin-1", errors="replace")
        part_data = chunk[sep_idx + len(sep) :]
        if part_data.endswith(b"\r\n"):
            part_data = part_data[:-2]
        elif part_data.endswith(b"\n"):
            part_data = part_data[:-1]

        headers: Dict[str, str] = {}
        for line in raw_headers.splitlines():
            if ":" in line:
                hk, hv = line.split(":", 1)
                headers[hk.strip().lower()] = hv.strip()

        disp = headers.get("content-disposition", "")
        _disp_type, disp_params = _parse_header_params(disp)
        name = disp_params.get("name", "")
        filename = disp_params.get("filename")
        part_ctype = headers.get("content-type", "application/octet-stream")
        part_mime = part_ctype.split(";", 1)[0].strip().lower()

        if filename is not None or name == "file":
            if file_part is None:
                file_part = (filename or "upload", part_mime, part_data)
        elif name:
            fields[name] = part_data.decode("utf-8", errors="replace")

    return fields, file_part


def validate_upload(
    filename: str, mime_type: str, data: bytes, max_bytes: int
) -> Tuple[Optional[str], Optional[str], Optional[str], Optional[str]]:
    """
    Validate uploaded bytes, filename extension, and MIME type.
    Returns (ext, normalized_mime, error_code, error_message).
    """
    if not data:
        return None, None, "EMPTY_UPLOAD", "The uploaded file is empty."
    if len(data) > max_bytes:
        mb = round(max_bytes / (1024 * 1024), 1)
        return (
            None,
            None,
            "FILE_TOO_LARGE",
            f"The uploaded file exceeds the {mb} MB limit.",
        )

    clean_name = os.path.basename(filename or "").strip()
    _, ext = os.path.splitext(clean_name)
    ext = ext.lower()
    mime = (mime_type or "").split(";", 1)[0].strip().lower()

    if ext and ext not in ALLOWED_EXTENSIONS:
        return (
            None,
            None,
            "INVALID_FILE_TYPE",
            "Unsupported file type. Please upload a PDF, PNG, JPG, WebP, or TIFF scan.",
        )

    if mime and mime != "application/octet-stream" and mime not in ALLOWED_MIMES:
        return (
            None,
            None,
            "INVALID_FILE_TYPE",
            "Unsupported media type. Please upload a PDF, PNG, JPG, WebP, or TIFF scan.",
        )

    if not ext and mime in ALLOWED_MIMES:
        ext = ALLOWED_MIMES[mime]
    if not ext:
        return (
            None,
            None,
            "INVALID_FILE_TYPE",
            "Could not determine file type. Please upload a PDF, PNG, JPG, WebP, or TIFF scan.",
        )

    norm_mime = ALLOWED_EXTENSIONS[ext]
    if mime in ALLOWED_MIMES:
        norm_mime = "image/jpeg" if mime == "image/jpg" else ("image/tiff" if mime == "image/x-tiff" else mime)

    return ext, norm_mime, None, None


def _parse_bool(val: Optional[str]) -> bool:
    if val is None:
        return False
    return str(val).strip().lower() in ("1", "true", "yes", "on")


def _sanitize_download_stem(name: str) -> str:
    stem = os.path.splitext(os.path.basename(name or "score"))[0]
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", stem).strip("-._")
    return cleaned or "score"
