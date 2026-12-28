"""Configuration, scan option normalization, and environment loading for the OMR service."""

from __future__ import annotations

import datetime
import json
import os
import re
import shlex
import shutil
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Sequence


SERVICE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERVICE_NAME = "rehearsal-omr"
SERVICE_VERSION = "1.0.0"

VALID_SCAN_MODES = ("full", "notes-lyrics", "notes-only")
VALID_MULTI_RUN_MODES = ("off", "all", "flagged")
VALID_SCAN_SETUPS = ("auto", "choir-piano", "choir-acappella", "single-part", "piano-solo")
VALID_HINT_MODES = ("auto", "single", "changes")
VALID_PICKUP_MODES = ("auto", "pickup", "full")
VALID_OTHER_LINES = ("auto", "none", "instrument", "percussion", "both")
MAX_SELECTED_PAGES = 500


def normalize_scan_mode(val: Optional[str]) -> str:
    cleaned = (val or "").strip().lower()
    if cleaned in VALID_SCAN_MODES:
        return cleaned
    return "full"


def normalize_multi_run_mode(val: Optional[str]) -> str:
    cleaned = (val or "").strip().lower()
    if cleaned in VALID_MULTI_RUN_MODES:
        return cleaned
    return "off"


def normalize_selected_pages(raw: Any) -> List[int]:
    if raw is None:
        return []
    items: List[Any] = []
    if isinstance(raw, str):
        text = raw.strip()
        if not text:
            return []
        if text.startswith("["):
            try:
                parsed = json.loads(text)
            except ValueError:
                return []
            if isinstance(parsed, list):
                items = parsed
            else:
                return []
        else:
            items = [tok.strip() for tok in text.split(",")]
    elif isinstance(raw, (list, tuple, set)):
        items = list(raw)
    elif isinstance(raw, int) and not isinstance(raw, bool):
        items = [raw]
    else:
        return []

    pages: set = set()
    for item in items:
        if len(pages) >= MAX_SELECTED_PAGES:
            break
        if isinstance(item, bool):
            continue
        if isinstance(item, int):
            if item >= 1:
                pages.add(item)
            continue
        if isinstance(item, str):
            tok = item.strip()
            if not tok:
                continue
            m_range = re.match(r"^(\d+)\s*-\s*(\d+)$", tok)
            if m_range:
                a = int(m_range.group(1))
                b = int(m_range.group(2))
                lo, hi = (a, b) if a <= b else (b, a)
                if lo < 1:
                    lo = 1
                if hi < 1:
                    continue
                for p in range(lo, hi + 1):
                    pages.add(p)
                    if len(pages) >= MAX_SELECTED_PAGES:
                        break
            else:
                try:
                    p = int(tok)
                except ValueError:
                    continue
                if p >= 1:
                    pages.add(p)
    return sorted(pages)[:MAX_SELECTED_PAGES]


def normalize_scan_hints(raw: Any) -> Dict[str, Any]:
    data: Dict[str, Any] = {}
    if isinstance(raw, dict):
        data = raw
    elif isinstance(raw, str):
        text = raw.strip()
        if text:
            try:
                parsed = json.loads(text)
                if isinstance(parsed, dict):
                    data = parsed
            except ValueError:
                data = {}

    setup = str(data.get("setup") or "auto").strip().lower()
    if setup not in VALID_SCAN_SETUPS:
        setup = "auto"

    raw_vc = data.get("voiceCount")
    voice_count: Optional[int] = None
    if not isinstance(raw_vc, bool) and raw_vc is not None:
        if isinstance(raw_vc, int):
            vc = raw_vc
        elif isinstance(raw_vc, str) and raw_vc.strip():
            try:
                vc = int(raw_vc.strip())
            except ValueError:
                vc = 0
        else:
            vc = 0
        if 1 <= vc <= 8:
            voice_count = vc

    key_mode = str(data.get("keyMode") or "auto").strip().lower()
    if key_mode not in VALID_HINT_MODES:
        key_mode = "auto"

    meter_mode = str(data.get("meterMode") or "auto").strip().lower()
    if meter_mode not in VALID_HINT_MODES:
        meter_mode = "auto"

    pickup_mode = str(data.get("pickupMode") or "auto").strip().lower()
    if pickup_mode not in VALID_PICKUP_MODES:
        pickup_mode = "auto"

    raw_pq = data.get("pickupQ")
    pickup_q: Optional[float] = None
    if pickup_mode == "pickup" and not isinstance(raw_pq, bool) and raw_pq is not None:
        try:
            pq = float(raw_pq)
        except (TypeError, ValueError):
            pq = 0.0
        if pq in (0.5, 1.0, 1.5, 2.0, 3.0):
            pickup_q = int(pq) if pq.is_integer() else pq

    other_lines = str(data.get("otherLines") or "auto").strip().lower()
    if other_lines not in VALID_OTHER_LINES:
        other_lines = "auto"

    return {
        "setup": setup,
        "voiceCount": voice_count,
        "keyMode": key_mode,
        "meterMode": meter_mode,
        "pickupMode": pickup_mode,
        "pickupQ": pickup_q,
        "otherLines": other_lines,
    }


def has_custom_scan_hints(hints: Any) -> bool:
    norm = normalize_scan_hints(hints)
    return (
        norm["setup"] != "auto"
        or norm["voiceCount"] is not None
        or norm["keyMode"] != "auto"
        or norm["meterMode"] != "auto"
        or norm.get("pickupMode", "auto") != "auto"
        or norm.get("pickupQ") is not None
        or norm["otherLines"] != "auto"
    )


def scan_cache_key(
    upload_hash: str,
    scan_mode: str,
    selected_pages: Any = None,
    hints: Any = None,
) -> str:
    mode = normalize_scan_mode(scan_mode)
    key = upload_hash if mode == "full" else f"{upload_hash}:{mode}"
    norm_pages = normalize_selected_pages(selected_pages)
    if norm_pages:
        key += ":p=" + ",".join(str(p) for p in norm_pages)
    norm_hints = normalize_scan_hints(hints)
    if has_custom_scan_hints(norm_hints):
        if norm_hints["otherLines"] == "auto":
            del norm_hints["otherLines"]  # keep matching scans saved before this choice existed
        key += ":h=" + json.dumps(norm_hints, sort_keys=True, separators=(",", ":"))
    return key


ALLOWED_EXTENSIONS = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".tif": "image/tiff",
    ".tiff": "image/tiff",
}

ALLOWED_MIMES = {
    "application/pdf": ".pdf",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/webp": ".webp",
    "image/tiff": ".tiff",
    "image/x-tiff": ".tiff",
}

DEFAULT_AUDIVERIS_CANDIDATES = (
    "/Applications/Audiveris.app/Contents/MacOS/Audiveris",
    "/opt/homebrew/bin/audiveris",
    "/usr/local/bin/audiveris",
    "/usr/bin/audiveris",
)

NO_USABLE_OUTPUT_MSG = (
    "We couldn't read clear sheet music from this scan. "
    "Please retry with a flatter, evenly lit page or a cleaner PDF."
)
ENGINE_TIMEOUT_MSG = (
    "Scanning took too long and timed out. "
    "Please try a single, clear page or a smaller PDF."
)
ENGINE_ERROR_MSG = (
    "The scanner couldn't process this file. "
    "Please retry with a flatter, evenly lit page or a cleaner PDF."
)
ENGINE_UNAVAILABLE_MSG = (
    "Audiveris 5.x is not installed or could not be found. "
    "Install Audiveris or set AUDIVERIS_BIN and restart the OMR service."
)


def utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


DEFAULT_TESSDATA_CANDIDATES = (
    os.path.expanduser("~/Library/Application Support/AudiverisLtd/audiveris/tessdata"),
    "/opt/homebrew/share/tessdata",
    "/usr/local/share/tessdata",
    "/usr/share/tessdata",
    "/usr/share/tesseract-ocr/5/tessdata",
    "/usr/share/tesseract-ocr/4.00/tessdata",
)


def find_tessdata_dir(explicit: Optional[str] = None) -> Optional[str]:
    """
    Locate a readable Tesseract tessdata directory for Audiveris OCR (lyrics, titles, dynamics).
    Checks TESSDATA_PREFIX first, then standard macOS/Linux Audiveris & Homebrew/system paths.
    """
    env_dir = explicit if explicit is not None else os.environ.get("TESSDATA_PREFIX")
    if env_dir:
        cleaned = os.path.expanduser(env_dir.strip())
        if cleaned and os.path.isdir(cleaned) and os.access(cleaned, os.R_OK):
            return cleaned

    for candidate in DEFAULT_TESSDATA_CANDIDATES:
        if not os.path.isdir(candidate) or not os.access(candidate, os.R_OK):
            continue
        try:
            if any(name.endswith(".traineddata") for name in os.listdir(candidate)):
                return candidate
        except OSError:
            continue
    return None


def detect_audiveris_bin(explicit: Optional[str] = None) -> Optional[str]:
    if explicit is not None:
        cleaned = explicit.strip()
        return cleaned or None
    which = shutil.which("audiveris")
    if which:
        return which
    for candidate in DEFAULT_AUDIVERIS_CANDIDATES:
        if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    return None


def _is_executable_cmd(cmd: Sequence[str]) -> bool:
    if not cmd:
        return False
    exe = cmd[0]
    if not exe:
        return False
    if os.path.sep in exe or (os.path.altsep and os.path.altsep in exe):
        return os.path.isfile(exe) and os.access(exe, os.X_OK)
    return shutil.which(exe) is not None


@dataclass
class OMRConfig:
    host: str = "127.0.0.1"
    port: int = 8788
    data_dir: str = field(
        default_factory=lambda: os.path.join(SERVICE_DIR, "data")
    )
    audiveris_bin: Optional[str] = field(default_factory=detect_audiveris_bin)
    engine_cmd: Optional[List[str]] = None
    tessdata_dir: Optional[str] = field(default_factory=find_tessdata_dir)
    job_timeout: float = 55.0
    per_page_timeout: float = 45.0
    max_job_timeout: float = 600.0
    workers: int = 2
    max_upload_bytes: int = 20 * 1024 * 1024
    auth_mode: str = "optional"  # "optional" | "required"
    auth_api: str = "https://api.rehearsalmusic.com"
    cors_origins: str = "*"
    auth_timeout: float = 8.0
    preprocess_mode: str = "auto"  # "auto" | "off"
    preprocess: bool = True
    multi_run_mode: str = "off"  # "off" | "all" | "flagged"
    retention_hours: float = 24.0
    engine_name: str = "audiveris"  # "audiveris" | "homr" | "oemer" | "api" | "flat" | "newzik" | "custom"
    omr_api_url: str = ""
    omr_api_key: str = ""
    omr_api_provider: str = "generic"  # "generic" | "flat" | "newzik"

    def resolved_engine_cmd(self) -> Optional[List[str]]:
        if self.engine_cmd is not None:
            return list(self.engine_cmd) if self.engine_cmd else None
        if self.engine_name == "homr":
            h = shutil.which("homr")
            return [h] if h else None
        if self.engine_name == "oemer":
            o = shutil.which("oemer")
            return [o] if o else None
        if self.audiveris_bin:
            return [self.audiveris_bin]
        return None

    def engine_available(self) -> bool:
        from omr.engines import build_engine_adapter

        return build_engine_adapter(self).is_available()


def load_config_from_env() -> OMRConfig:
    default_data_dir = os.path.join(SERVICE_DIR, "data")
    audiveris_env = os.environ.get("AUDIVERIS_BIN")
    engine_cmd_env = os.environ.get("OMR_ENGINE_CMD", "").strip()
    engine_cmd = shlex.split(engine_cmd_env) if engine_cmd_env else None
    auth_mode = os.environ.get("OMR_AUTH_MODE", "optional").strip().lower()
    if auth_mode not in ("optional", "required"):
        auth_mode = "optional"
    prep_mode = os.environ.get("OMR_PREPROCESS", "auto").strip().lower()
    if prep_mode not in ("auto", "off"):
        prep_mode = "auto"
    return OMRConfig(
        host=os.environ.get("OMR_HOST", "127.0.0.1").strip() or "127.0.0.1",
        port=int(os.environ.get("OMR_PORT", "8788")),
        data_dir=os.environ.get("OMR_DATA_DIR", default_data_dir).strip() or default_data_dir,
        audiveris_bin=detect_audiveris_bin(audiveris_env) if audiveris_env is not None else detect_audiveris_bin(),
        engine_cmd=engine_cmd,
        tessdata_dir=find_tessdata_dir(),
        job_timeout=float(os.environ.get("OMR_JOB_TIMEOUT", "55")),
        per_page_timeout=float(os.environ.get("OMR_PER_PAGE_TIMEOUT", "45")),
        max_job_timeout=float(os.environ.get("OMR_MAX_JOB_TIMEOUT", "600")),
        workers=max(1, int(os.environ.get("OMR_WORKERS", "2"))),
        max_upload_bytes=max(1024, int(os.environ.get("OMR_MAX_UPLOAD_BYTES", str(20 * 1024 * 1024)))),
        auth_mode=auth_mode,
        auth_api=os.environ.get("REHEARSAL_AUTH_API", "https://api.rehearsalmusic.com").rstrip("/"),
        cors_origins=os.environ.get("OMR_CORS_ORIGINS", "*").strip() or "*",
        preprocess_mode=prep_mode,
        preprocess=(prep_mode != "off"),
        multi_run_mode=normalize_multi_run_mode(os.environ.get("OMR_MULTI_RUN")),
        retention_hours=float(os.environ.get("OMR_RETENTION_HOURS", "24")),
        engine_name=os.environ.get("OMR_ENGINE", "audiveris").strip().lower() or "audiveris",
        omr_api_url=os.environ.get("OMR_API_URL", "").strip(),
        omr_api_key=os.environ.get("OMR_API_KEY", "").strip(),
        omr_api_provider=os.environ.get("OMR_API_PROVIDER", "generic").strip().lower() or "generic",
    )
