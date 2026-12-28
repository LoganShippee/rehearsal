#!/usr/bin/env python3
"""
Standalone OMR wrapper service for Rehearsal's "Scan and Fix" feature.

AGPL v3 Isolation Boundary:
  Audiveris 5.x is invoked strictly as an external CLI subprocess:
      audiveris -batch -export -output <out_dir> -- <input_file>
  This service never bundles, imports, or links any GPL/AGPL code.

Zero external dependencies: Python 3.9+ standard library only.
"""

from __future__ import annotations

import base64
import collections
import concurrent.futures
import datetime
import hashlib
import hmac
import importlib.util
import io
import json
import os
import queue
import re
import shlex
import shutil
import signal
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import xml.etree.ElementTree as ET
import zipfile
import zlib
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict, List, Optional, Sequence, Tuple

_THIS_DIR = os.path.dirname(os.path.abspath(__file__))
if _THIS_DIR not in sys.path:
    sys.path.insert(0, _THIS_DIR)

from omr.config import (  # noqa: E402
    ALLOWED_EXTENSIONS,
    ALLOWED_MIMES,
    DEFAULT_AUDIVERIS_CANDIDATES,
    DEFAULT_TESSDATA_CANDIDATES,
    ENGINE_ERROR_MSG,
    ENGINE_TIMEOUT_MSG,
    ENGINE_UNAVAILABLE_MSG,
    MAX_SELECTED_PAGES,
    NO_USABLE_OUTPUT_MSG,
    OMRConfig,
    SERVICE_NAME,
    SERVICE_VERSION,
    VALID_HINT_MODES,
    VALID_MULTI_RUN_MODES,
    VALID_OTHER_LINES,
    VALID_PICKUP_MODES,
    VALID_SCAN_MODES,
    VALID_SCAN_SETUPS,
    _is_executable_cmd,
    detect_audiveris_bin,
    find_tessdata_dir,
    has_custom_scan_hints,
    load_config_from_env,
    normalize_multi_run_mode,
    normalize_scan_hints,
    normalize_scan_mode,
    normalize_selected_pages,
    scan_cache_key,
    utc_now_iso,
)
from omr.engines import (  # noqa: E402
    AudiverisAdapter,
    CustomCmdAdapter,
    EngineAdapter,
    HomrAdapter,
    HttpApiEngineAdapter,
    OemerAdapter,
    build_engine_adapter,
)
from omr.http_api import (  # noqa: E402
    HASH_RE,
    JOB_ID_RE,
    OMRHTTPServer,
    OMRRequestHandler,
)
from omr.pdf_meta import (  # noqa: E402
    SPOKEN_CUE_WORDS,
    _DYNAMICS_RE,
    _PDF_FONT_RE,
    _PDF_MAX_STREAM_BYTES,
    _PDF_NON_TEXT_DICT_RE,
    _PDF_PAGE_RE,
    _PDF_TJ_ARRAY_RE,
    _SPOKEN_CUE_RE,
    _TEMPO_RE,
    _VOCAB_WORD_RE,
    _decode_pdf_hex,
    _decode_pdf_literal,
    _extract_pdf_strings_from_stream,
    _safe_zlib_decompress,
    detect_pdf_page_count,
    extract_pdf_spoken_cues,
    extract_pdf_text_metadata,
    merge_spoken_cues,
)
from omr.xml_upload import (  # noqa: E402
    AUDIVERIS_STEPS,
    _AUDIVERIS_STEP_INDEX,
    _INVALID_SHEET_RE,
    _OMR_SHEET_ENTRY_RE,
    _SHEETS_IN_RE,
    _STEP_MON_RE,
    _STORED_SHEET_RE,
    _count_measures_in_export,
    _friendly_step_detail,
    _parse_bool,
    _parse_header_params,
    _sanitize_download_stem,
    _strip_ns,
    decode_xml_bytes,
    extract_musicxml_from_mxl_bytes,
    find_audiveris_output,
    find_omr_project_file,
    inspect_omr_pages,
    package_musicxml_to_mxl,
    parse_multipart_form_data,
    read_engine_lyrics_ocr,
    read_engine_spoken_cues,
    validate_musicxml,
    validate_upload,
)


class OMRService:
    """Core async job queue, SQLite persistence, artifact storage, and auth verification."""

    def __init__(self, config: OMRConfig) -> None:
        self.config = config
        os.makedirs(self.config.data_dir, exist_ok=True)
        self.jobs_dir = os.path.join(self.config.data_dir, "jobs")
        os.makedirs(self.jobs_dir, exist_ok=True)
        self.db_path = os.path.join(self.config.data_dir, "omr.sqlite")

        self._db_lock = threading.Lock()
        self._state_lock = threading.Lock()
        self._reline_lock = threading.Lock()
        self._active_jobs = 0
        self._active_procs: Dict[str, Tuple[subprocess.Popen, threading.Event]] = {}
        self._live_preview: Dict[str, Dict[str, Any]] = {}
        self._queue: "queue.Queue[str]" = queue.Queue()
        self._stop_event = threading.Event()
        self._workers: List[threading.Thread] = []
        self._collector_threads: List[threading.Thread] = []
        self._cleanup_thread: Optional[threading.Thread] = None

        self._init_db()
        self.cleanup_expired_jobs()
        self._start_workers()
        self._start_cleanup_thread()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, timeout=30.0)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with self._db_lock:
            conn = self._connect()
            try:
                conn.execute("PRAGMA journal_mode = WAL;")
                conn.executescript(
                    """
                    CREATE TABLE IF NOT EXISTS scan_jobs (
                        job_id TEXT PRIMARY KEY,
                        status TEXT NOT NULL,
                        progress INTEGER NOT NULL DEFAULT 0,
                        stage TEXT NOT NULL DEFAULT 'queued',
                        stage_detail TEXT NOT NULL DEFAULT '',
                        current_page INTEGER,
                        total_pages INTEGER,
                        cache_hit INTEGER NOT NULL DEFAULT 0,
                        upload_hash TEXT NOT NULL,
                        filename TEXT NOT NULL,
                        mime_type TEXT NOT NULL,
                        instrument TEXT NOT NULL DEFAULT '',
                        title TEXT NOT NULL DEFAULT '',
                        scan_mode TEXT NOT NULL DEFAULT 'full',
                        multi_run_mode TEXT NOT NULL DEFAULT 'off',
                        hints_json TEXT NOT NULL DEFAULT '{}',
                        selected_pages_json TEXT NOT NULL DEFAULT '[]',
                        alternate_runs_json TEXT NOT NULL DEFAULT '[]',
                        original_path TEXT NOT NULL DEFAULT '',
                        raw_path TEXT NOT NULL DEFAULT '',
                        raw_musicxml TEXT NOT NULL DEFAULT '',
                        corrected_path TEXT NOT NULL DEFAULT '',
                        corrected_mxl_path TEXT NOT NULL DEFAULT '',
                        corrected_musicxml TEXT NOT NULL DEFAULT '',
                        flagged_log_json TEXT NOT NULL DEFAULT '[]',
                        skipped_pages_json TEXT NOT NULL DEFAULT '[]',
                        partial_pages_json TEXT NOT NULL DEFAULT '[]',
                        spoken_cues_json TEXT NOT NULL DEFAULT '[]',
                        pdf_text_meta_json TEXT NOT NULL DEFAULT '{}',
                        warning TEXT NOT NULL DEFAULT '',
                        verified INTEGER NOT NULL DEFAULT 0,
                        owner_type TEXT NOT NULL DEFAULT '',
                        owner_id TEXT NOT NULL DEFAULT '',
                        error TEXT NOT NULL DEFAULT '',
                        error_code TEXT NOT NULL DEFAULT '',
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL,
                        completed_at TEXT NOT NULL DEFAULT '',
                        confirmed_at TEXT NOT NULL DEFAULT ''
                    );
                    CREATE INDEX IF NOT EXISTS idx_scan_jobs_hash ON scan_jobs(upload_hash);
                    CREATE INDEX IF NOT EXISTS idx_scan_jobs_verified ON scan_jobs(verified, confirmed_at DESC);

                    CREATE TABLE IF NOT EXISTS verified_cache (
                        upload_hash TEXT PRIMARY KEY,
                        source_job_id TEXT NOT NULL,
                        title TEXT NOT NULL DEFAULT '',
                        instrument TEXT NOT NULL DEFAULT '',
                        musicxml TEXT NOT NULL,
                        corrected_mxl_path TEXT NOT NULL DEFAULT '',
                        owner_type TEXT NOT NULL DEFAULT '',
                        owner_id TEXT NOT NULL DEFAULT '',
                        confirmed_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL
                    );
                    """
                )
                existing_cols = {
                    r[1] for r in conn.execute("PRAGMA table_info(scan_jobs)").fetchall()
                }
                for col_name, col_def in (
                    ("scan_mode", "TEXT NOT NULL DEFAULT 'full'"),
                    ("multi_run_mode", "TEXT NOT NULL DEFAULT 'off'"),
                    ("hints_json", "TEXT NOT NULL DEFAULT '{}'"),
                    ("selected_pages_json", "TEXT NOT NULL DEFAULT '[]'"),
                    ("alternate_runs_json", "TEXT NOT NULL DEFAULT '[]'"),
                    ("stage_detail", "TEXT NOT NULL DEFAULT ''"),
                    ("current_page", "INTEGER"),
                    ("total_pages", "INTEGER"),
                    ("skipped_pages_json", "TEXT NOT NULL DEFAULT '[]'"),
                    ("partial_pages_json", "TEXT NOT NULL DEFAULT '[]'"),
                    ("spoken_cues_json", "TEXT NOT NULL DEFAULT '[]'"),
                    ("pdf_text_meta_json", "TEXT NOT NULL DEFAULT '{}'"),
                    ("line_questions_json", "TEXT NOT NULL DEFAULT '[]'"),
                    ("line_check_json", "TEXT NOT NULL DEFAULT ''"),
                    ("warning", "TEXT NOT NULL DEFAULT ''"),
                    ("uploader_type", "TEXT NOT NULL DEFAULT ''"),
                    ("uploader_id", "TEXT NOT NULL DEFAULT ''"),
                ):
                    if col_name not in existing_cols:
                        conn.execute(
                            f"ALTER TABLE scan_jobs ADD COLUMN {col_name} {col_def}"
                        )
                conn.commit()
            finally:
                conn.close()

    def _start_workers(self) -> None:
        for i in range(self.config.workers):
            t = threading.Thread(
                target=self._worker_loop,
                name=f"omr-worker-{i + 1}",
                daemon=True,
            )
            t.start()
            self._workers.append(t)

    def _start_cleanup_thread(self) -> None:
        if self.config.retention_hours <= 0:
            return
        t = threading.Thread(
            target=self._cleanup_loop,
            name="omr-cleanup",
            daemon=True,
        )
        t.start()
        self._cleanup_thread = t

    def _cleanup_loop(self) -> None:
        while not self._stop_event.wait(3600.0):
            try:
                self.cleanup_expired_jobs()
            except Exception:
                pass

    @staticmethod
    def _parse_iso_ts(ts_str: str) -> Optional[float]:
        if not ts_str:
            return None
        try:
            dt = datetime.datetime.strptime(ts_str.strip(), "%Y-%m-%dT%H:%M:%SZ")
            return dt.replace(tzinfo=datetime.timezone.utc).timestamp()
        except ValueError:
            return None

    def cleanup_expired_jobs(self, now_ts: Optional[float] = None) -> int:
        """Delete scan_jobs rows and job folders older than retention_hours (skipping active jobs)."""
        if self.config.retention_hours <= 0:
            return 0
        now_val = now_ts if now_ts is not None else time.time()
        cutoff = now_val - (self.config.retention_hours * 3600.0)
        deleted = 0
        expired_ids: List[str] = []
        active_ids: set[str] = set()

        with self._db_lock:
            conn = self._connect()
            try:
                rows = conn.execute(
                    "SELECT job_id, status, created_at, updated_at FROM scan_jobs"
                ).fetchall()
                for r in rows:
                    jid = r["job_id"]
                    if r["status"] in ("queued", "processing"):
                        active_ids.add(jid)
                        continue
                    ts = self._parse_iso_ts(r["updated_at"] or "") or self._parse_iso_ts(r["created_at"] or "")
                    if ts is not None and ts < cutoff:
                        expired_ids.append(jid)
                for jid in expired_ids:
                    conn.execute("DELETE FROM scan_jobs WHERE job_id = ?", (jid,))
                if expired_ids:
                    conn.commit()
            finally:
                conn.close()

        for jid in expired_ids:
            jdir = os.path.join(self.jobs_dir, jid)
            if os.path.isdir(jdir):
                shutil.rmtree(jdir, ignore_errors=True)
            deleted += 1

        # Also clean up orphaned job folders older than cutoff
        if os.path.isdir(self.jobs_dir):
            expired_set = set(expired_ids)
            for name in os.listdir(self.jobs_dir):
                if name in active_ids or name in expired_set:
                    continue
                jdir = os.path.join(self.jobs_dir, name)
                if not os.path.isdir(jdir):
                    continue
                try:
                    if os.path.getmtime(jdir) < cutoff:
                        shutil.rmtree(jdir, ignore_errors=True)
                        deleted += 1
                except OSError:
                    pass
        return deleted

    def stop(self) -> None:
        self._stop_event.set()
        for t in self._workers:
            t.join(timeout=2.0)
        if self._cleanup_thread is not None:
            self._cleanup_thread.join(timeout=2.0)
        with self._state_lock:
            collectors = list(self._collector_threads)
        for ct in collectors:
            ct.join(timeout=5.0)

    def preprocess_available(self) -> bool:
        if not self.config.preprocess or self.config.preprocess_mode == "off":
            return False
        prep_bin = os.path.join(self.config.data_dir, "rehearsal-omr-prep")
        if os.path.isfile(prep_bin) and os.access(prep_bin, os.X_OK):
            return True
        swift_src = os.path.join(os.path.dirname(os.path.abspath(__file__)), "preprocess.swift")
        if os.path.isfile(swift_src) and shutil.which("swiftc"):
            return True
        return shutil.which("pdftoppm") is not None

    def available_engines(self) -> List[str]:
        engines: List[str] = []
        if self.config.audiveris_bin or AudiverisAdapter([detect_audiveris_bin() or ""]).is_available():
            engines.append("audiveris")
        if shutil.which("homr"):
            engines.append("homr")
        if shutil.which("oemer"):
            engines.append("oemer")
        if self.config.omr_api_url and self.config.omr_api_key:
            engines.append(self.config.omr_api_provider or "api")
        if self.config.engine_cmd:
            engines.append("custom")
        return engines

    def health_info(self) -> Dict[str, Any]:
        with self._state_lock:
            active = self._active_jobs
        adapter = build_engine_adapter(self.config)
        ai_key = bool(os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY"))
        try:
            import ocr_tiers as _ocr_tiers
            lyrics_tiers = _ocr_tiers.available_tiers()
        except Exception:
            lyrics_tiers = []
        return {
            "ok": True,
            "service": SERVICE_NAME,
            "engine": adapter.name,
            "engineAdapter": adapter.name,
            "engineAvailable": adapter.is_available(),
            "availableEngines": self.available_engines(),
            "aiVerifyAvailable": ai_key,
            "ocrAvailable": bool(self.config.tessdata_dir),
            "lyricsOcrTiers": lyrics_tiers,
            "tessdataDir": self.config.tessdata_dir if self.config.auth_mode != "required" else None,
            "preprocessAvailable": self.preprocess_available(),
            "multiRun": self.config.multi_run_mode,
            "retentionHours": self.config.retention_hours,
            "queueDepth": self._queue.qsize(),
            "activeJobs": active,
            "authMode": self.config.auth_mode,
            "inviteRequired": self.config.auth_mode == "required" and bool(os.environ.get("OMR_INVITE_CODE")),
            "version": SERVICE_VERSION,
        }

    def _job_dir(self, job_id: str) -> str:
        path = os.path.join(self.jobs_dir, job_id)
        os.makedirs(path, exist_ok=True)
        return path

    def get_cache(self, upload_hash: str) -> Optional[Dict[str, Any]]:
        with self._db_lock:
            conn = self._connect()
            try:
                row = conn.execute(
                    "SELECT * FROM verified_cache WHERE upload_hash = ?",
                    (upload_hash,),
                ).fetchone()
                return dict(row) if row else None
            finally:
                conn.close()

    def _slice_pdf_if_needed(
        self, src_path: str, dst_path: str, selected_pages: List[int]
    ) -> bool:
        if not selected_pages:
            return False
        prep_bin = self._ensure_preprocess_bin(for_text=True)
        if not prep_bin:
            return False
        try:
            res = subprocess.run(
                [prep_bin, "slice", src_path, dst_path, ",".join(str(p) for p in selected_pages)],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=60.0,
                check=False,
            )
            return res.returncode == 0 and os.path.isfile(dst_path) and os.path.getsize(dst_path) > 0
        except (subprocess.TimeoutExpired, OSError):
            return False

    @staticmethod
    def _unsliced_pages_for_row(row: Dict[str, Any]) -> List[int]:
        selected_pages = normalize_selected_pages(row.get("selected_pages_json"))
        if not selected_pages:
            return []
        original_path = row.get("original_path") or ""
        if original_path:
            marker = os.path.join(os.path.dirname(original_path), ".sliced")
            if os.path.isfile(marker):
                return []
        return selected_pages

    def create_job(
        self,
        filename: str,
        mime_type: str,
        ext: str,
        data: bytes,
        instrument: str = "",
        title: str = "",
        skip_cache: bool = False,
        scan_mode: str = "full",
        multi_run_mode: Optional[str] = None,
        selected_pages: Any = None,
        hints: Any = None,
        uploader: Optional[Tuple[str, str]] = None,
    ) -> Dict[str, Any]:
        norm_mode = normalize_scan_mode(scan_mode)
        eff_multi_run = normalize_multi_run_mode(
            multi_run_mode if multi_run_mode is not None else self.config.multi_run_mode
        )
        norm_pages = normalize_selected_pages(selected_pages)
        norm_hints = normalize_scan_hints(hints)
        hints_json = json.dumps(norm_hints, sort_keys=True, separators=(",", ":"))
        selected_pages_json = json.dumps(norm_pages)
        upload_hash = hashlib.sha256(data).hexdigest()
        cache_key = scan_cache_key(upload_hash, norm_mode, norm_pages, norm_hints)
        job_id = uuid.uuid4().hex
        now = utc_now_iso()
        jdir = self._job_dir(job_id)
        original_path = os.path.join(jdir, f"original{ext}")
        with open(original_path, "wb") as f:
            f.write(data)

        sliced_total_pages: Optional[int] = None
        if ext.lower() == ".pdf" and norm_pages:
            sliced_dst = os.path.join(jdir, "original_sliced.pdf")
            if self._slice_pdf_if_needed(original_path, sliced_dst, norm_pages):
                os.replace(sliced_dst, original_path)
                with open(os.path.join(jdir, ".sliced"), "w", encoding="utf-8") as mf:
                    mf.write(",".join(str(p) for p in norm_pages))
                sliced_total_pages = len(norm_pages)
            elif os.path.exists(sliced_dst):
                try:
                    os.remove(sliced_dst)
                except OSError:
                    pass

        cached = None if skip_cache or self.config.auth_mode == "required" else self.get_cache(cache_key)
        if cached is not None:
            cached_xml = cached["musicxml"]
            raw_path = os.path.join(jdir, "raw.musicxml")
            with open(raw_path, "w", encoding="utf-8") as f:
                f.write(cached_xml)
            eff_title = title.strip() or cached.get("title") or _sanitize_download_stem(filename)
            eff_instrument = instrument.strip() or cached.get("instrument") or ""
            with self._db_lock:
                conn = self._connect()
                try:
                    conn.execute(
                        """
                        INSERT INTO scan_jobs (
                            job_id, status, progress, stage, stage_detail, total_pages, cache_hit, upload_hash,
                            filename, mime_type, instrument, title, scan_mode,
                            hints_json, selected_pages_json,
                            original_path, raw_path, raw_musicxml,
                            corrected_musicxml, flagged_log_json, verified,
                            created_at, updated_at, completed_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            job_id,
                            "completed",
                            100,
                            "cache_hit",
                            "Loaded from verified scan cache.",
                            sliced_total_pages,
                            1,
                            upload_hash,
                            os.path.basename(filename) or f"upload{ext}",
                            mime_type,
                            eff_instrument,
                            eff_title,
                            norm_mode,
                            hints_json,
                            selected_pages_json,
                            original_path,
                            raw_path,
                            cached_xml,
                            cached_xml,
                            "[]",
                            0,
                            now,
                            now,
                            now,
                        ),
                    )
                    conn.commit()
                finally:
                    conn.close()
            return {
                "ok": True,
                "jobId": job_id,
                "status": "completed",
                "cacheHit": True,
                "uploadHash": upload_hash,
                "scanMode": norm_mode,
            }

        eff_title = title.strip() or _sanitize_download_stem(filename)
        with self._db_lock:
            conn = self._connect()
            try:
                conn.execute(
                    """
                    INSERT INTO scan_jobs (
                        job_id, status, progress, stage, stage_detail, total_pages, cache_hit, upload_hash,
                        filename, mime_type, instrument, title, scan_mode, multi_run_mode,
                        hints_json, selected_pages_json,
                        original_path, created_at, updated_at, uploader_type, uploader_id
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        job_id,
                        "queued",
                        5,
                        "queued",
                        "Queued for scanning…",
                        sliced_total_pages,
                        0,
                        upload_hash,
                        os.path.basename(filename) or f"upload{ext}",
                        mime_type,
                        instrument.strip(),
                        eff_title,
                        norm_mode,
                        eff_multi_run,
                        hints_json,
                        selected_pages_json,
                        original_path,
                        now,
                        now,
                        *(uploader or ("", "")),
                    ),
                )
                conn.commit()
            finally:
                conn.close()

        self._queue.put(job_id)
        return {
            "ok": True,
            "jobId": job_id,
            "status": "queued",
            "cacheHit": False,
            "uploadHash": upload_hash,
            "scanMode": norm_mode,
        }

    def get_job_row(self, job_id: str) -> Optional[Dict[str, Any]]:
        with self._db_lock:
            conn = self._connect()
            try:
                row = conn.execute(
                    "SELECT * FROM scan_jobs WHERE job_id = ?", (job_id,)
                ).fetchone()
                return dict(row) if row else None
            finally:
                conn.close()

    def format_job(self, row: Dict[str, Any]) -> Dict[str, Any]:
        job_id = row["job_id"]
        try:
            flagged_log = json.loads(row.get("flagged_log_json") or "[]")
        except Exception:
            flagged_log = []
        try:
            skipped_pages = json.loads(row.get("skipped_pages_json") or "[]")
        except Exception:
            skipped_pages = []
        try:
            partial_pages = json.loads(row.get("partial_pages_json") or "[]")
            if not isinstance(partial_pages, list):
                partial_pages = []
        except Exception:
            partial_pages = []
        try:
            spoken_cues = json.loads(row.get("spoken_cues_json") or "[]")
        except Exception:
            spoken_cues = []
        try:
            pdf_text_meta = json.loads(row.get("pdf_text_meta_json") or "{}")
            if not isinstance(pdf_text_meta, dict):
                pdf_text_meta = {}
        except Exception:
            pdf_text_meta = {}
        try:
            alternate_runs = json.loads(row.get("alternate_runs_json") or "[]")
            if not isinstance(alternate_runs, list):
                alternate_runs = []
        except Exception:
            alternate_runs = []
        try:
            line_questions = json.loads(row.get("line_questions_json") or "[]")
            if not isinstance(line_questions, list):
                line_questions = []
        except ValueError:
            line_questions = []
        try:
            line_check = json.loads(row.get("line_check_json") or "null")
        except ValueError:
            line_check = None
        hints = normalize_scan_hints(row.get("hints_json"))
        selected_pages = normalize_selected_pages(row.get("selected_pages_json"))
        raw_exists = bool(row.get("raw_path") and os.path.isfile(row["raw_path"]))
        mxl_exists = bool(
            row.get("verified")
            and row.get("corrected_mxl_path")
            and os.path.isfile(row["corrected_mxl_path"])
        )
        with self._state_lock:
            live_preview = (
                self._live_preview.get(job_id)
                if row["status"] in ("queued", "processing")
                else None
            )
            if isinstance(live_preview, dict):
                live_preview = dict(live_preview)
        return {
            "ok": True,
            "jobId": job_id,
            "status": row["status"],
            "progress": int(round(float(row["progress"]))),
            "stage": row["stage"],
            "stageDetail": row.get("stage_detail") or "",
            "currentPage": row.get("current_page"),
            "totalPages": row.get("total_pages"),
            "livePreview": live_preview,
            "cacheHit": bool(row["cache_hit"]),
            "uploadHash": row["upload_hash"],
            "filename": row["filename"],
            "mimeType": row["mime_type"],
            "instrument": row["instrument"],
            "title": row["title"],
            "scanMode": normalize_scan_mode(row.get("scan_mode")),
            "multiRun": normalize_multi_run_mode(row.get("multi_run_mode")),
            "hints": hints,
            "selectedPages": selected_pages,
            "alternateRuns": alternate_runs,
            "verified": bool(row["verified"]),
            "createdAt": row["created_at"],
            "updatedAt": row["updated_at"],
            "completedAt": row["completed_at"] or None,
            "confirmedAt": row["confirmed_at"] or None,
            "error": row["error"] or None,
            "errorCode": row["error_code"] or None,
            "warning": row.get("warning") or None,
            "skippedPages": skipped_pages,
            "partialPages": partial_pages,
            "detectedSpokenCues": spoken_cues,
            "lineQuestions": line_questions,
            "lineCheck": line_check,
            "pdfTextMeta": pdf_text_meta or None,
            "rawMusicxml": row["raw_musicxml"] or None,
            "correctedMusicxml": row["corrected_musicxml"] or None,
            "flaggedLog": flagged_log,
            "originalUrl": f"/api/scan/jobs/{job_id}/original",
            "rawUrl": f"/api/scan/jobs/{job_id}/raw" if raw_exists else None,
            "correctedMxlUrl": (
                f"/api/scan/jobs/{job_id}/corrected.mxl" if mxl_exists else None
            ),
        }

    def _update_job(self, job_id: str, **fields: Any) -> None:
        fields["updated_at"] = utc_now_iso()
        cols = ", ".join(f"{k} = ?" for k in fields.keys())
        vals = list(fields.values()) + [job_id]
        with self._db_lock:
            conn = self._connect()
            try:
                conn.execute(
                    f"UPDATE scan_jobs SET {cols} WHERE job_id = ? AND status != 'cancelled'",
                    vals,
                )
                conn.commit()
            finally:
                conn.close()

    def _is_job_cancelled(self, job_id: str) -> bool:
        row = self.get_job_row(job_id)
        return bool(row and row.get("status") == "cancelled")

    @staticmethod
    def _terminate_proc(proc: subprocess.Popen) -> None:
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except OSError:
            try:
                proc.terminate()
            except OSError:
                return

        def _force_kill_if_alive() -> None:
            deadline = time.monotonic() + 1.5
            while time.monotonic() < deadline:
                if proc.poll() is not None:
                    return
                time.sleep(0.05)
            if proc.poll() is None:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except OSError:
                    try:
                        proc.kill()
                    except OSError:
                        pass

        threading.Thread(target=_force_kill_if_alive, daemon=True).start()

    def cancel_job(self, job_id: str) -> Dict[str, Any]:
        row = self.get_job_row(job_id)
        if not row:
            return {"ok": False, "error": "Job not found.", "errorCode": "NOT_FOUND"}
        if row["status"] in ("completed", "failed", "cancelled"):
            return {
                "ok": True,
                "jobId": job_id,
                "status": row["status"],
                "alreadyDone": True,
            }
        now = utc_now_iso()
        with self._db_lock:
            conn = self._connect()
            try:
                cur = conn.execute(
                    """
                    UPDATE scan_jobs
                    SET status = 'cancelled',
                        progress = 100,
                        stage = 'cancelled',
                        stage_detail = 'Cancelled by teacher.',
                        error = '',
                        error_code = '',
                        completed_at = ?,
                        updated_at = ?
                    WHERE job_id = ? AND status NOT IN ('completed', 'failed', 'cancelled')
                    """,
                    (now, now, job_id),
                )
                conn.commit()
                updated = cur.rowcount > 0
            finally:
                conn.close()
        if not updated:
            refreshed = self.get_job_row(job_id)
            return {
                "ok": True,
                "jobId": job_id,
                "status": refreshed["status"] if refreshed else "cancelled",
                "alreadyDone": True,
            }
        with self._state_lock:
            active = self._active_procs.get(job_id)
        if active is not None:
            proc, cancel_event = active
            cancel_event.set()
            self._terminate_proc(proc)
        return {"ok": True, "jobId": job_id, "status": "cancelled"}

    def _fail_job(
        self,
        job_id: str,
        error_code: str,
        error_message: str,
        log_lines: Optional[Sequence[str]] = None,
    ) -> None:
        if log_lines:
            try:
                log_path = os.path.join(self._job_dir(job_id), "engine.log")
                with open(log_path, "w", encoding="utf-8") as f:
                    f.write(f"errorCode={error_code}\n")
                    for ln in list(log_lines)[-120:]:
                        f.write(ln + "\n")
            except OSError:
                pass
        self._update_job(
            job_id,
            status="failed",
            progress=100,
            stage="failed",
            stage_detail=error_message,
            error_code=error_code,
            error=error_message,
            completed_at=utc_now_iso(),
        )

    def _worker_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                job_id = self._queue.get(timeout=0.25)
            except queue.Empty:
                continue
            with self._state_lock:
                self._active_jobs += 1
            try:
                self._process_job(job_id)
            except Exception as exc:
                if not self._is_job_cancelled(job_id):
                    self._fail_job(
                        job_id,
                        "ENGINE_ERROR",
                        f"{ENGINE_ERROR_MSG} ({type(exc).__name__})",
                    )
            finally:
                with self._state_lock:
                    self._active_jobs -= 1
                self._queue.task_done()

    def _effective_timeout(self, total_pages: Optional[int]) -> float:
        base = self.config.job_timeout
        if total_pages and total_pages > 1 and base >= 30.0:
            return min(
                self.config.max_job_timeout,
                base + (total_pages - 1) * self.config.per_page_timeout,
            )
        return base

    def _ensure_preprocess_bin(self, for_text: bool = False) -> Optional[str]:
        # for_text builds the PDFKit text helper even when image preprocessing
        # is off (e.g. HOMR renders PDFs itself): embedded-text extraction for
        # spoken-cue warnings must not depend on the image pipeline. A config
        # with preprocess explicitly disabled while mode is auto (tests) still
        # skips the build, so only the env-style mode=off case is bypassed.
        if self.config.preprocess_mode == "off":
            if not for_text:
                return None
        elif not self.config.preprocess:
            return None
        prep_bin = os.path.join(self.config.data_dir, "rehearsal-omr-prep")
        swift_src = os.path.join(os.path.dirname(os.path.abspath(__file__)), "preprocess.swift")
        swiftc = shutil.which("swiftc")
        if os.path.isfile(prep_bin) and os.access(prep_bin, os.X_OK):
            if not os.path.isfile(swift_src) or os.path.getmtime(prep_bin) >= os.path.getmtime(swift_src):
                return prep_bin
        if not os.path.isfile(swift_src) or not swiftc:
            return prep_bin if (os.path.isfile(prep_bin) and os.access(prep_bin, os.X_OK)) else None
        with self._db_lock:
            if os.path.isfile(prep_bin) and os.access(prep_bin, os.X_OK):
                if os.path.getmtime(prep_bin) >= os.path.getmtime(swift_src):
                    return prep_bin
            cache_dir = os.path.join(self.config.data_dir, ".swift-cache")
            os.makedirs(cache_dir, exist_ok=True)
            try:
                res = subprocess.run(
                    [swiftc, "-O", "-module-cache-path", cache_dir, swift_src, "-o", prep_bin],
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    timeout=60.0,
                    check=False,
                )
                if res.returncode == 0 and os.path.isfile(prep_bin) and os.access(prep_bin, os.X_OK):
                    return prep_bin
            except (subprocess.TimeoutExpired, OSError):
                pass
        return prep_bin if (os.path.isfile(prep_bin) and os.access(prep_bin, os.X_OK)) else None

    def _preprocess_image(self, src_path: str, dst_path: str) -> bool:
        prep_bin = self._ensure_preprocess_bin()
        if not prep_bin:
            return False
        try:
            res = subprocess.run(
                [prep_bin, "image", src_path, dst_path],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=20.0,
                check=False,
            )
            return res.returncode == 0 and os.path.isfile(dst_path) and os.path.getsize(dst_path) > 0
        except (subprocess.TimeoutExpired, OSError):
            return False

    def _render_pdf_page_for_retry(
        self, pdf_path: str, page_num: int, out_dir: str, dpi: int = 400
    ) -> Optional[str]:
        if not self.config.preprocess or self.config.preprocess_mode == "off":
            return None
        os.makedirs(out_dir, exist_ok=True)
        prep_bin = self._ensure_preprocess_bin()
        if prep_bin:
            try:
                res = subprocess.run(
                    [prep_bin, "pdf", pdf_path, out_dir, str(dpi), str(page_num)],
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    timeout=30.0,
                    check=False,
                )
                expected = os.path.join(out_dir, f"page-{page_num:04d}.png")
                if res.returncode == 0 and os.path.isfile(expected):
                    return expected
            except (subprocess.TimeoutExpired, OSError):
                pass
        pdftoppm = shutil.which("pdftoppm")
        if pdftoppm:
            prefix = os.path.join(out_dir, "page")
            try:
                res = subprocess.run(
                    [pdftoppm, "-png", "-gray", "-r", str(dpi), "-f", str(page_num), "-l", str(page_num), pdf_path, prefix],
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    timeout=30.0,
                    check=False,
                )
                if res.returncode == 0:
                    for name in sorted(os.listdir(out_dir)):
                        if name.lower().endswith(".png"):
                            return os.path.join(out_dir, name)
            except (subprocess.TimeoutExpired, OSError):
                pass
        return None

    @staticmethod
    def _detect_flagged_pages_from_xml(
        xml_text: str, total_pages: Optional[int]
    ) -> List[int]:
        """Heuristic: identify 1-based PDF page numbers likely to have duration mismatches."""
        pages = max(1, total_pages or 1)
        try:
            root = ET.fromstring(xml_text.strip())
        except ET.ParseError:
            return [1]
        flagged_measure_indices: set[int] = set()
        total_measures = 0
        for part in root:
            if _strip_ns(part.tag) != "part":
                continue
            divisions = 1.0
            expected_q = 4.0
            measures = [m for m in part if _strip_ns(m.tag) == "measure"]
            total_measures = max(total_measures, len(measures))
            for mi, m in enumerate(measures):
                cur_q = 0.0
                has_notes = False
                for ch in m:
                    t = _strip_ns(ch.tag)
                    if t == "attributes":
                        for sub in ch:
                            st = _strip_ns(sub.tag)
                            if st == "divisions" and sub.text:
                                try:
                                    divisions = max(1.0, float(sub.text.strip()))
                                except ValueError:
                                    pass
                            elif st == "time":
                                beats = 4.0
                                btype = 4.0
                                for tb in sub:
                                    if _strip_ns(tb.tag) == "beats" and tb.text:
                                        try:
                                            beats = float(tb.text.strip())
                                        except ValueError:
                                            pass
                                    elif _strip_ns(tb.tag) == "beat-type" and tb.text:
                                        try:
                                            btype = float(tb.text.strip())
                                        except ValueError:
                                            pass
                                expected_q = beats * (4.0 / max(1.0, btype))
                    elif t == "note":
                        if any(_strip_ns(s.tag) == "grace" for s in ch):
                            continue
                        if any(_strip_ns(s.tag) == "chord" for s in ch):
                            continue
                        has_notes = True
                        for s in ch:
                            if _strip_ns(s.tag) == "duration" and s.text:
                                try:
                                    cur_q += float(s.text.strip()) / divisions
                                except ValueError:
                                    pass
                if has_notes and mi > 0 and abs(cur_q - expected_q) > 0.05:
                    flagged_measure_indices.add(mi)
        if not flagged_measure_indices or total_measures <= 0:
            return []
        if pages == 1:
            return [1]
        flagged_pages: set[int] = set()
        for mi in flagged_measure_indices:
            p = min(pages, 1 + int((mi * pages) / float(total_measures)))
            flagged_pages.add(p)
        return sorted(flagged_pages)

    def _build_sub_env(
        self,
        enable_ocr: bool,
        hints: Any = None,
        selected_pages: Any = None,
        partial_dir: Optional[str] = None,
    ) -> Dict[str, str]:
        sub_env = os.environ.copy()
        sub_env["PYTHONUNBUFFERED"] = "1"
        sub_env["OMR_ENABLE_OCR"] = "1" if enable_ocr else "0"
        legacy_sort_flag = "-Djava.util.Arrays.useLegacyMergeSort=true"
        existing_java_opts = sub_env.get("JAVA_TOOL_OPTIONS", "").strip()
        if legacy_sort_flag not in existing_java_opts:
            sub_env["JAVA_TOOL_OPTIONS"] = (
                f"{existing_java_opts} {legacy_sort_flag}".strip()
                if existing_java_opts
                else legacy_sort_flag
            )
        if enable_ocr and self.config.tessdata_dir:
            sub_env["TESSDATA_PREFIX"] = self.config.tessdata_dir
        elif not enable_ocr:
            sub_env.pop("TESSDATA_PREFIX", None)
        if hints is not None:
            norm_hints = normalize_scan_hints(hints)
            if has_custom_scan_hints(norm_hints):
                sub_env["OMR_SCAN_HINTS"] = json.dumps(norm_hints, separators=(",", ":"))
        if selected_pages is not None:
            norm_pages = normalize_selected_pages(selected_pages)
            if norm_pages:
                sub_env["OMR_SELECTED_PAGES"] = ",".join(str(p) for p in norm_pages)
        if partial_dir:
            sub_env["OMR_PARTIAL_DIR"] = partial_dir
        return sub_env

    def _run_variant_once(
        self,
        variant: str,
        input_path: str,
        out_dir: str,
        adapter: EngineAdapter,
        enable_ocr: bool,
        timeout_sec: float,
        sub_env: Dict[str, str],
    ) -> Dict[str, Any]:
        t0 = time.monotonic()
        os.makedirs(out_dir, exist_ok=True)
        run_direct = getattr(adapter, "run_direct", None)
        if callable(run_direct):
            exp, err = run_direct(input_path, out_dir, timeout_sec=timeout_sec)
            elapsed = round(time.monotonic() - t0, 3)
            if err or not exp or not os.path.isfile(exp):
                return {"variant": variant, "status": "failed", "error": err or "no output", "seconds": elapsed}
        else:
            cmd = adapter.build_command(input_path, out_dir, enable_ocr=enable_ocr)
            try:
                proc = subprocess.run(
                    cmd,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    timeout=timeout_sec,
                    check=False,
                    env=sub_env,
                )
            except subprocess.TimeoutExpired:
                return {"variant": variant, "status": "failed", "error": "timeout", "seconds": round(time.monotonic() - t0, 3)}
            except OSError as exc:
                return {"variant": variant, "status": "failed", "error": str(exc), "seconds": round(time.monotonic() - t0, 3)}

            elapsed = round(time.monotonic() - t0, 3)
            if proc.returncode != 0:
                return {"variant": variant, "status": "failed", "error": f"exit {proc.returncode}", "seconds": elapsed}

            stem = os.path.splitext(os.path.basename(input_path))[0]
            exp = adapter.find_output(out_dir, input_stem=stem)
            if not exp or not os.path.isfile(exp):
                return {"variant": variant, "status": "failed", "error": "no output", "seconds": elapsed}

        try:
            with open(exp, "rb") as f:
                raw_bytes = f.read()
            is_mxl = exp.lower().endswith(".mxl")
            xml_text = extract_musicxml_from_mxl_bytes(raw_bytes) if is_mxl else decode_xml_bytes(raw_bytes)
            ok, reason = validate_musicxml(xml_text)
            if not ok:
                return {"variant": variant, "status": "failed", "error": reason, "seconds": elapsed}
            return {
                "variant": variant,
                "status": "completed",
                "rawMusicxml": xml_text,
                "rawBytes": raw_bytes,
                "isMxl": is_mxl,
                "seconds": elapsed,
                "spokenCues": read_engine_spoken_cues(exp),
                "lyricsOcr": read_engine_lyrics_ocr(exp),
            }
        except Exception as exc:
            return {"variant": variant, "status": "failed", "error": str(exc), "seconds": elapsed}

    def _process_job_multi_run(
        self,
        job_id: str,
        row: Dict[str, Any],
        adapter: EngineAdapter,
        original_path: str,
        ext: str,
        total_pages: Optional[int],
    ) -> None:
        tmpdir = tempfile.mkdtemp(prefix="rehearsal-omr-mr-")
        handed_off_tmpdir = False
        try:
            variants_root = os.path.join(tmpdir, "variants")
            os.makedirs(variants_root, exist_ok=True)
            is_pdf = ext.lower() == ".pdf" or row.get("mime_type") == "application/pdf"
            variant_names = ("v300", "v400", "v350c")
            variant_inputs: List[Tuple[str, str, str]] = []

            prep_bin = (
                self._ensure_preprocess_bin()
                if (self.config.preprocess and self.config.preprocess_mode != "off")
                else None
            )
            multi_run_mode = normalize_multi_run_mode(row.get("multi_run_mode"))
            scan_mode = normalize_scan_mode(row.get("scan_mode"))
            enable_ocr = scan_mode != "notes-only"
            row_hints = normalize_scan_hints(row.get("hints_json"))
            unsliced_pages = self._unsliced_pages_for_row(row)
            sub_env = self._build_sub_env(enable_ocr, hints=row_hints, selected_pages=unsliced_pages)
            effective_timeout = self._effective_timeout(total_pages)

            if multi_run_mode == "flagged":
                orig_copy = os.path.join(tmpdir, f"input{ext or '.png'}")
                shutil.copy2(original_path, orig_copy)
                primary_input = orig_copy
                if not is_pdf and self.config.preprocess and self.config.preprocess_mode != "off":
                    prepped_img = os.path.join(tmpdir, "input-prepped.png")
                    if self._preprocess_image(orig_copy, prepped_img):
                        primary_input = prepped_img

                self._update_job(
                    job_id,
                    progress=20,
                    stage="running_omr",
                    stage_detail="Running primary OMR scan…",
                )
                primary_result = self._run_variant_once(
                    "v300",
                    primary_input,
                    os.path.join(tmpdir, "out-v300"),
                    adapter,
                    enable_ocr,
                    effective_timeout,
                    sub_env,
                )
                if primary_result.get("status") != "completed":
                    self._fail_job(job_id, "ENGINE_ERROR", ENGINE_ERROR_MSG)
                    return

                flagged_pages = (
                    self._detect_flagged_pages_from_xml(primary_result["rawMusicxml"], total_pages)
                    if is_pdf
                    else [1]
                )
                initial_alts: List[Dict[str, Any]] = [
                    {"variant": f"{vn}-p{p_num}", "status": "pending", "page": p_num}
                    for p_num in flagged_pages
                    for vn in ("v400", "v350c")
                ]
                self._finalize_completed_job(
                    job_id,
                    raw_bytes=primary_result["rawBytes"],
                    is_mxl=primary_result["isMxl"],
                    raw_musicxml=primary_result["rawMusicxml"],
                    is_pdf=is_pdf,
                    enable_ocr=enable_ocr,
                    original_path=original_path,
                    prep_bin=prep_bin,
                    stage_detail="Scan complete (v300).",
                    extra_spoken_cues=primary_result.get("spokenCues"),
                    lyrics_ocr=primary_result.get("lyricsOcr"),
                    alternate_runs_json=json.dumps(initial_alts),
                )

                if flagged_pages:
                    handed_off_tmpdir = True

                    def _start_flagged() -> Tuple[
                        Dict[concurrent.futures.Future[Any], Tuple[str, Optional[int]]],
                        concurrent.futures.ThreadPoolExecutor,
                    ]:
                        tasks: List[Tuple[str, int, str, str]] = []
                        for p_num in flagged_pages:
                            for vn, dpi, contrast in (("v400", 400, False), ("v350c", 350, True)):
                                p_dir = os.path.join(variants_root, f"{vn}-p{p_num}")
                                os.makedirs(p_dir, exist_ok=True)
                                if is_pdf and prep_bin:
                                    img = self._render_pdf_page_for_retry(orig_copy, p_num, p_dir, dpi=dpi)
                                    if img and contrast:
                                        enh = os.path.join(p_dir, f"page-{p_num:04d}-c.png")
                                        if self._preprocess_image(img, enh):
                                            img = enh
                                    in_path = img or orig_copy
                                else:
                                    in_path = os.path.join(p_dir, f"input{ext or '.png'}")
                                    shutil.copy2(orig_copy, in_path)
                                tasks.append((f"{vn}-p{p_num}", p_num, in_path, os.path.join(tmpdir, f"out-{vn}-p{p_num}")))

                        max_w = max(1, min(self.config.workers, os.cpu_count() or 2, 4))
                        ex = concurrent.futures.ThreadPoolExecutor(max_workers=max_w)
                        fmap = {
                            ex.submit(
                                self._run_variant_once,
                                vlabel,
                                in_p,
                                out_p,
                                adapter,
                                enable_ocr,
                                effective_timeout,
                                sub_env,
                            ): (vlabel, p_num)
                            for vlabel, p_num, in_p, out_p in tasks
                        }
                        return fmap, ex

                    self._collect_alternate_runs(
                        job_id,
                        f"omr-mr-flagged-{job_id[:8]}",
                        initial_alts,
                        _start_flagged,
                        tmpdir,
                    )
                return

            used_prep_variants = False
            if prep_bin:
                try:
                    res = subprocess.run(
                        [prep_bin, "variants", original_path, variants_root],
                        stdout=subprocess.PIPE,
                        stderr=subprocess.PIPE,
                        timeout=60.0,
                        check=False,
                    )
                    if res.returncode == 0:
                        cand_inputs: List[Tuple[str, str, str]] = []
                        if is_pdf:
                            for vn in variant_names:
                                r_pdf = os.path.join(variants_root, f"{vn}.pdf")
                                if os.path.isfile(r_pdf) and os.path.getsize(r_pdf) > 0:
                                    cand_inputs.append((vn, r_pdf, os.path.join(tmpdir, f"out-{vn}")))
                        if len(cand_inputs) != len(variant_names):
                            cand_inputs = []
                            for vn in variant_names:
                                p_img = os.path.join(variants_root, vn, "page-0001.png")
                                if os.path.isfile(p_img):
                                    cand_inputs.append((vn, p_img, os.path.join(tmpdir, f"out-{vn}")))
                        if len(cand_inputs) == len(variant_names):
                            variant_inputs = cand_inputs
                            used_prep_variants = True
                except (subprocess.TimeoutExpired, OSError):
                    pass

            if not used_prep_variants:
                for vn in variant_names:
                    vdir = os.path.join(variants_root, vn)
                    os.makedirs(vdir, exist_ok=True)
                    dst = os.path.join(vdir, f"input{ext or '.png'}")
                    shutil.copy2(original_path, dst)
                    variant_inputs.append((vn, dst, os.path.join(tmpdir, f"out-{vn}")))

            scan_mode = normalize_scan_mode(row.get("scan_mode"))
            enable_ocr = scan_mode != "notes-only"
            sub_env = self._build_sub_env(enable_ocr, hints=row_hints, selected_pages=unsliced_pages)
            effective_timeout = self._effective_timeout(total_pages)
            max_workers = max(1, min(self.config.workers, os.cpu_count() or 2, 3))

            self._update_job(
                job_id,
                progress=20,
                stage="running_omr",
                stage_detail="Running multi-variant OMR scan…",
            )

            executor = concurrent.futures.ThreadPoolExecutor(max_workers=max_workers)
            fut_to_var = {
                executor.submit(
                    self._run_variant_once,
                    vn,
                    vin,
                    vout,
                    adapter,
                    enable_ocr,
                    effective_timeout,
                    sub_env,
                ): vn
                for vn, vin, vout in variant_inputs
            }

            primary_result: Optional[Dict[str, Any]] = None
            finished_alternates: List[Dict[str, Any]] = []
            pending_futs: List[concurrent.futures.Future[Dict[str, Any]]] = []

            for fut in concurrent.futures.as_completed(fut_to_var):
                res = fut.result()
                if primary_result is None and res.get("status") == "completed":
                    primary_result = res
                    # Collect any others that happen to already be done; leave rest for background
                    pending_futs = [f for f in fut_to_var if not f.done()]
                    break
                else:
                    finished_alternates.append(
                        {
                            k: v
                            for k, v in res.items()
                            if k in ("variant", "status", "rawMusicxml", "seconds", "error")
                        }
                    )

            if primary_result is None:
                executor.shutdown(wait=True)
                self._fail_job(job_id, "ENGINE_ERROR", ENGINE_ERROR_MSG)
                return

            initial_all_alts = list(finished_alternates) + [
                {"variant": fut_to_var[f], "status": "pending"}
                for f in pending_futs
            ]
            self._finalize_completed_job(
                job_id,
                raw_bytes=primary_result["rawBytes"],
                is_mxl=primary_result["isMxl"],
                raw_musicxml=primary_result["rawMusicxml"],
                is_pdf=is_pdf,
                enable_ocr=enable_ocr,
                original_path=original_path,
                prep_bin=prep_bin,
                stage_detail=f"Scan complete ({primary_result['variant']}).",
                extra_spoken_cues=primary_result.get("spokenCues"),
                lyrics_ocr=primary_result.get("lyricsOcr"),
                alternate_runs_json=json.dumps(initial_all_alts),
            )

            if pending_futs:
                handed_off_tmpdir = True
                self._collect_alternate_runs(
                    job_id,
                    f"omr-mr-collect-{job_id[:8]}",
                    initial_all_alts,
                    lambda: ({f: (fut_to_var[f], None) for f in pending_futs}, executor),
                    tmpdir,
                )
            else:
                executor.shutdown(wait=True)
        finally:
            if not handed_off_tmpdir:
                shutil.rmtree(tmpdir, ignore_errors=True)

    def _finalize_completed_job(
        self,
        job_id: str,
        *,
        raw_bytes: bytes,
        is_mxl: bool,
        raw_musicxml: str,
        is_pdf: bool,
        enable_ocr: bool,
        original_path: str,
        prep_bin: Optional[str] = None,
        stage_detail: str = "Scan complete.",
        extra_spoken_cues: Optional[List[Dict[str, Any]]] = None,
        lyrics_ocr: Optional[Dict[str, Any]] = None,
        **extra_fields: Any,
    ) -> None:
        jdir = self._job_dir(job_id)
        raw_dest = os.path.join(jdir, "raw.mxl" if is_mxl else "raw.musicxml")
        with open(raw_dest, "wb") as f:
            f.write(raw_bytes)
        if isinstance(lyrics_ocr, dict) and (lyrics_ocr.get("pages") or lyrics_ocr.get("sourcePages")):
            try:
                with open(os.path.join(jdir, "lyrics-ocr.json"), "w", encoding="utf-8") as f:
                    json.dump(lyrics_ocr, f)
            except OSError:
                pass

        pdf_meta: Dict[str, Any] = {}
        # Spoken cues matter in notes-only mode too (they are rhythm markings),
        # so PDF text is extracted for every PDF scan, not only lyric scans.
        spoken_cues = merge_spoken_cues([], extra_spoken_cues)
        if is_pdf:
            if prep_bin is None:
                prep_bin = self._ensure_preprocess_bin(for_text=True)
            pdf_meta = extract_pdf_text_metadata(original_path, prep_bin=prep_bin)
            spoken_cues = merge_spoken_cues(pdf_meta.get("spokenCues", []), spoken_cues)
            pdf_meta["spokenCues"] = spoken_cues

        self._update_job(
            job_id,
            status="completed",
            progress=100,
            stage="completed",
            stage_detail=stage_detail,
            spoken_cues_json=json.dumps(spoken_cues),
            line_questions_json=json.dumps((lyrics_ocr or {}).get("lineQuestions") or []),
            line_check_json=self._line_check_json(job_id, lyrics_ocr),
            pdf_text_meta_json=json.dumps(pdf_meta),
            raw_path=raw_dest,
            raw_musicxml=raw_musicxml,
            error="",
            error_code="",
            completed_at=utc_now_iso(),
            **extra_fields,
        )

    def _line_check_json(self, job_id: str, geometry: Optional[Dict[str, Any]]) -> str:
        """The voice-count warning, naming pages by their number in the teacher's file."""
        check = (geometry or {}).get("lineCheck")
        if not check:
            return ""
        row = self.get_job_row(job_id) or {}
        chosen = normalize_selected_pages(row.get("selected_pages_json"))
        pages = [
            dict(p, page=chosen[p["page"] - 1] if p["page"] <= len(chosen) else p["page"])
            for p in check["pages"]
        ]
        return json.dumps(dict(check, pages=pages))

    def reline_job(self, job_id: str, changes: Dict[str, Any]) -> Tuple[int, Dict[str, Any]]:
        """Sort a finished scan's lines again with new answers. Saved corrections are never touched."""
        def refuse(status: int, code: str, message: str) -> Tuple[int, Dict[str, Any]]:
            return status, {"ok": False, "errorCode": code, "error": message}

        gone = (410, "PAGES_GONE", "The saved pages for this scan are gone. Please scan the music again.")
        with self._reline_lock:
            row = self.get_job_row(job_id)
            if not row:
                return refuse(404, "JOB_NOT_FOUND", "Scan job not found.")
            if row["status"] in ("queued", "processing"):
                return refuse(409, "JOB_NOT_COMPLETE", "Wait for the scan to finish first.")
            if row["status"] != "completed":
                return refuse(*gone)
            jdir = self._job_dir(job_id)
            ocr_path = os.path.join(jdir, "lyrics-ocr.json")
            hints = normalize_scan_hints({**normalize_scan_hints(row.get("hints_json")), **changes})
            temps: List[str] = []
            try:
                from homr_vision import PageFilesGone, reline_pages

                try:
                    with open(ocr_path, encoding="utf-8") as f:
                        geometry = json.load(f)
                    xml_text, geometry = reline_pages(geometry, os.path.join(jdir, "partials"), hints)
                except (FileNotFoundError, PageFilesGone):
                    return refuse(*gone)
                if not validate_musicxml(xml_text)[0]:
                    raise ValueError("unusable score")
                raw_path = row["raw_path"] or os.path.join(jdir, "raw.musicxml")
                raw_bytes = (
                    package_musicxml_to_mxl(xml_text) if raw_path.lower().endswith(".mxl")
                    else xml_text.encode("utf-8")
                )
                for path, data in ((raw_path, raw_bytes), (ocr_path, json.dumps(geometry).encode("utf-8"))):
                    temps.append(path + ".new")
                    with open(temps[-1], "wb") as f:
                        f.write(data)
                for temp in temps:
                    os.replace(temp, temp[: -len(".new")])
                self._update_job(
                    job_id,
                    raw_path=raw_path,
                    raw_musicxml=xml_text,
                    hints_json=json.dumps(hints, sort_keys=True, separators=(",", ":")),
                    line_questions_json=json.dumps(geometry.get("lineQuestions") or []),
                    line_check_json=self._line_check_json(job_id, geometry),
                )
            except Exception as error:  # noqa: BLE001 - whatever goes wrong, the old scan stays
                print(f"Re-sorting lines failed for {job_id}: {error!r}", file=sys.stderr)
                return refuse(422, "RELINE_FAILED", "We couldn't re-sort the lines. Your scan has not changed.")
            finally:
                for temp in temps:
                    if os.path.exists(temp):
                        os.remove(temp)
            return 200, self.format_job(self.get_job_row(job_id) or row)

    def _collect_alternate_runs(
        self,
        job_id: str,
        thread_name: str,
        initial_alts: List[Dict[str, Any]],
        get_fmap: Callable[[], Tuple[Dict[concurrent.futures.Future[Any], Tuple[str, Optional[int]]], concurrent.futures.ThreadPoolExecutor]],
        tmpdir: str,
    ) -> None:
        def _worker() -> None:
            alt_results = list(initial_alts)
            alt_lock = threading.Lock()
            executor: Optional[concurrent.futures.ThreadPoolExecutor] = None
            try:
                fmap, executor = get_fmap()
                for f in concurrent.futures.as_completed(fmap):
                    if self._stop_event.is_set():
                        break
                    vlabel, p_num = fmap[f]
                    try:
                        r = f.result()
                    except Exception as exc:
                        r = {"variant": vlabel, "status": "failed", "error": str(exc)}
                    entry = {
                        k: v
                        for k, v in r.items()
                        if k in ("variant", "status", "rawMusicxml", "seconds", "error")
                    }
                    if p_num is not None:
                        entry["page"] = p_num
                    with alt_lock:
                        replaced = False
                        for idx, existing in enumerate(alt_results):
                            if existing.get("variant") == vlabel:
                                alt_results[idx] = entry
                                replaced = True
                                break
                        if not replaced:
                            alt_results.append(entry)
                        snapshot = json.dumps(alt_results)
                    self._update_job(job_id, alternate_runs_json=snapshot)
            finally:
                if executor is not None:
                    executor.shutdown(wait=True)
                shutil.rmtree(tmpdir, ignore_errors=True)

        ct = threading.Thread(target=_worker, name=thread_name, daemon=True)
        with self._state_lock:
            self._collector_threads.append(ct)
        ct.start()

    def _process_job(self, job_id: str) -> None:
        row = self.get_job_row(job_id)
        if not row or row["status"] == "cancelled":
            return

        original_path = row["original_path"]
        if not original_path or not os.path.isfile(original_path):
            self._fail_job(job_id, "ENGINE_ERROR", "Uploaded file could not be read.")
            return

        _, ext = os.path.splitext(original_path)
        total_pages: Optional[int] = None
        if ext.lower() == ".pdf" or row.get("mime_type") == "application/pdf":
            total_pages = detect_pdf_page_count(original_path)

        init_detail = (
            f"Opening PDF ({total_pages} pages)…"
            if total_pages and total_pages > 1
            else "Preparing scan…"
        )
        progress = 10
        self._update_job(
            job_id,
            status="processing",
            progress=progress,
            stage="preparing",
            stage_detail=init_detail,
            total_pages=total_pages,
        )

        adapter = build_engine_adapter(self.config)
        if not adapter.is_available():
            self._fail_job(job_id, "ENGINE_UNAVAILABLE", ENGINE_UNAVAILABLE_MSG)
            return

        multi_run_mode = normalize_multi_run_mode(row.get("multi_run_mode"))
        if multi_run_mode != "off":
            self._process_job_multi_run(job_id, row, adapter, original_path, ext, total_pages)
            return

        with tempfile.TemporaryDirectory(prefix="rehearsal-omr-") as tmpdir:
            tmp_input = os.path.join(tmpdir, f"input{ext or '.png'}")
            out_dir = os.path.join(tmpdir, "out")
            os.makedirs(out_dir, exist_ok=True)
            shutil.copy2(original_path, tmp_input)

            is_pdf = ext.lower() == ".pdf" or row.get("mime_type") == "application/pdf"
            engine_input = tmp_input
            if not is_pdf and self.config.preprocess and self.config.preprocess_mode != "off":
                prepped_img = os.path.join(tmpdir, "input-prepped.png")
                if self._preprocess_image(tmp_input, prepped_img):
                    engine_input = prepped_img

            progress = 12
            self._update_job(
                job_id,
                progress=progress,
                stage="running_omr",
                stage_detail=(
                    f"Opening PDF ({total_pages} pages)…"
                    if total_pages and total_pages > 1
                    else "Starting sheet music scanner…"
                ),
            )

            # Strict AGPL v3 isolation: external CLI subprocess invocation only.
            scan_mode = normalize_scan_mode(row.get("scan_mode"))
            enable_ocr = scan_mode != "notes-only"
            effective_timeout = self._effective_timeout(total_pages)

            skipped_pages: List[int] = []
            recovered_pages: List[int] = []
            warning_msg = ""
            export_file: Optional[str] = None
            log_tail: "collections.deque[str]" = collections.deque(maxlen=120)

            run_direct = getattr(adapter, "run_direct", None)
            if hasattr(adapter, "run_direct") and callable(run_direct):
                exp, err = run_direct(engine_input, out_dir, timeout_sec=effective_timeout)
                if err or not exp or not os.path.isfile(exp):
                    self._fail_job(
                        job_id,
                        "ENGINE_ERROR",
                        err or ENGINE_ERROR_MSG,
                        log_lines=[err] if err else None,
                    )
                    return
                export_file = exp
            else:
                cmd = adapter.build_command(engine_input, out_dir, enable_ocr=enable_ocr)
                timed_out = threading.Event()
                row_hints = normalize_scan_hints(row.get("hints_json"))
                unsliced_pages = self._unsliced_pages_for_row(row)
                partials_dir = os.path.join(self._job_dir(job_id), "partials")
                os.makedirs(partials_dir, exist_ok=True)
                sub_env = self._build_sub_env(
                    enable_ocr,
                    hints=row_hints,
                    selected_pages=unsliced_pages,
                    partial_dir=partials_dir,
                )

                if self._is_job_cancelled(job_id):
                    return

                cancel_event = threading.Event()
                try:
                    proc = subprocess.Popen(
                        cmd,
                        stdout=subprocess.PIPE,
                        stderr=subprocess.STDOUT,
                        text=True,
                        encoding="utf-8",
                        errors="replace",
                        bufsize=1,
                        start_new_session=True,
                        env=sub_env,
                    )
                except (FileNotFoundError, PermissionError, OSError):
                    self._fail_job(job_id, "ENGINE_UNAVAILABLE", ENGINE_UNAVAILABLE_MSG)
                    return

                with self._state_lock:
                    self._active_procs[job_id] = (proc, cancel_event)

                if self._is_job_cancelled(job_id):
                    cancel_event.set()
                    self._terminate_proc(proc)
                    try:
                        proc.wait(timeout=5.0)
                    except subprocess.TimeoutExpired:
                        try:
                            os.killpg(proc.pid, signal.SIGKILL)
                        except OSError:
                            pass
                        proc.wait()
                    finally:
                        with self._state_lock:
                            self._active_procs.pop(job_id, None)
                        if proc.stdout is not None:
                            try:
                                proc.stdout.close()
                            except OSError:
                                pass
                    return

                def _on_timeout() -> None:
                    timed_out.set()
                    try:
                        os.killpg(proc.pid, signal.SIGKILL)
                    except OSError:
                        try:
                            proc.kill()
                        except OSError:
                            pass

                timer = threading.Timer(effective_timeout, _on_timeout)
                timer.daemon = True
                timer.start()

                current_page: Optional[int] = None
                invalid_pages: set[int] = set()
                stored_pages: set[int] = set()
                page_reached: set[int] = set()
                partial_pages: List[Dict[str, Any]] = []
                num_steps = max(1, len(AUDIVERIS_STEPS))
                try:
                    if proc.stdout is not None:
                        for raw_line in proc.stdout:
                            if timed_out.is_set() or cancel_event.is_set():
                                break
                            line = raw_line.strip()
                            if not line:
                                continue
                            if line.startswith("REHEARSAL_PROGRESS "):
                                try:
                                    ev = json.loads(line[len("REHEARSAL_PROGRESS "):])
                                    if isinstance(ev, dict):
                                        raw_pct = ev.get("pct")
                                        if isinstance(raw_pct, (int, float)):
                                            progress = max(progress, min(94, max(10, int(round(raw_pct)))))
                                        ev_page = ev.get("page")
                                        if isinstance(ev_page, int) and ev_page >= 1:
                                            current_page = ev_page
                                        ev_total = ev.get("totalPages")
                                        if isinstance(ev_total, int) and ev_total >= 1:
                                            total_pages = max(total_pages or 0, ev_total)
                                        ev_stage = str(ev.get("stage") or "running_omr")
                                        ev_detail = str(ev.get("detail") or "")
                                        upd: Dict[str, Any] = {
                                            "progress": progress,
                                            "stage": ev_stage,
                                        }
                                        if ev_detail:
                                            upd["stage_detail"] = ev_detail
                                        if current_page is not None:
                                            upd["current_page"] = current_page
                                        if total_pages is not None:
                                            upd["total_pages"] = total_pages
                                        self._update_job(job_id, **upd)
                                        if any(k in ev for k in ("staffBoxes", "staffIndex", "staffDone", "staffNotes", "staffBars", "page")):
                                            with self._state_lock:
                                                lp = self._live_preview.get(job_id)
                                                if not isinstance(lp, dict) or (current_page is not None and lp.get("page") != current_page):
                                                    lp = {
                                                        "page": current_page or 1,
                                                        "staffBoxes": [],
                                                        "staffIndex": 0,
                                                        "staffDone": 0,
                                                        "staffTotal": 0,
                                                        "noteDots": [],
                                                        "barlines": [],
                                                    }
                                                if isinstance(ev.get("staffBoxes"), list):
                                                    lp["staffBoxes"] = ev["staffBoxes"]
                                                if isinstance(ev.get("staffIndex"), int):
                                                    lp["staffIndex"] = ev["staffIndex"]
                                                if isinstance(ev.get("staffDone"), int):
                                                    lp["staffDone"] = max(int(lp.get("staffDone") or 0), ev["staffDone"])
                                                if isinstance(ev.get("staffTotal"), int):
                                                    lp["staffTotal"] = max(int(lp.get("staffTotal") or 0), ev["staffTotal"])
                                                if isinstance(ev.get("staffNotes"), list) and ev["staffNotes"]:
                                                    existing = lp.get("noteDots") or []
                                                    if len(existing) < 360:
                                                        lp["noteDots"] = (existing + ev["staffNotes"])[:360]
                                                if isinstance(ev.get("staffBars"), list) and ev["staffBars"]:
                                                    existing_bars = lp.get("barlines") or []
                                                    if len(existing_bars) < 200:
                                                        lp["barlines"] = (existing_bars + ev["staffBars"])[:200]
                                                self._live_preview[job_id] = lp
                                except (ValueError, TypeError):
                                    pass
                                continue
                            if line.startswith("REHEARSAL_PAGE_READY "):
                                try:
                                    ev = json.loads(line[len("REHEARSAL_PAGE_READY "):])
                                    p_num = ev.get("page") if isinstance(ev, dict) else None
                                    if isinstance(p_num, int) and not isinstance(p_num, bool) and p_num >= 1:
                                        partial_pages = [p for p in partial_pages if p.get("page") != p_num]
                                        partial_pages.append(ev)
                                        partial_pages.sort(key=lambda p: p.get("page", 0))
                                        self._update_job(
                                            job_id,
                                            partial_pages_json=json.dumps(partial_pages),
                                        )
                                except (ValueError, TypeError):
                                    pass
                                continue
                            log_tail.append(line)

                            m_stored = _STORED_SHEET_RE.search(line)
                            if m_stored:
                                stored_pages.add(int(m_stored.group(1)))

                            m_invalid = _INVALID_SHEET_RE.search(line)
                            if m_invalid:
                                invalid_pages.add(int(m_invalid.group(1)))
                                continue

                            if (
                                current_page is not None
                                and current_page not in page_reached
                                and ("Exception" in line or "Caused by:" in line)
                            ):
                                m_sheet_in_err = re.search(r"#(\d+)\b", line)
                                err_page = int(m_sheet_in_err.group(1)) if m_sheet_in_err else current_page
                                if err_page not in page_reached:
                                    invalid_pages.add(err_page)

                            m_sheets = _SHEETS_IN_RE.search(line)
                            if m_sheets:
                                detected = max(1, int(m_sheets.group(1)))
                                if total_pages != detected:
                                    total_pages = detected
                                    self._update_job(
                                        job_id,
                                        total_pages=total_pages,
                                        stage_detail=f"Opening PDF ({total_pages} pages)…",
                                    )
                                continue

                            m_step = _STEP_MON_RE.search(line)
                            if m_step:
                                sheet_idx = max(1, int(m_step.group(1)))
                                step_name = m_step.group(2).upper()
                                if step_name in ("PAGE", "SCORE", "EXPORT"):
                                    page_reached.add(sheet_idx)
                                current_page = sheet_idx
                                pages = max(total_pages or 1, sheet_idx)
                                if total_pages is None or sheet_idx > total_pages:
                                    total_pages = pages
                                if step_name == "EXPORT" and sheet_idx >= pages:
                                    progress = max(progress, 90)
                                    self._update_job(
                                        job_id,
                                        progress=progress,
                                        stage="exporting",
                                        stage_detail="Exporting MusicXML…",
                                        current_page=current_page,
                                        total_pages=total_pages,
                                    )
                                else:
                                    step_pos = _AUDIVERIS_STEP_INDEX.get(step_name, 0) / float(num_steps)
                                    fraction = min(1.0, ((sheet_idx - 1) + step_pos) / float(pages))
                                    computed = 12 + int(round(fraction * 76))
                                    progress = max(progress, min(88, computed))
                                    detail = _friendly_step_detail(step_name, current_page, total_pages)
                                    self._update_job(
                                        job_id,
                                        progress=progress,
                                        stage="running_omr",
                                        stage_detail=detail,
                                        current_page=current_page,
                                        total_pages=total_pages,
                                    )
                                continue

                            lower_line = line.lower()
                            if any(
                                tok in lower_line
                                for tok in (
                                    "partwisebuilder",
                                    "exporting sheet",
                                    "scoreexporter",
                                    "exported to ",
                                )
                            ):
                                progress = max(progress, 90)
                                self._update_job(
                                    job_id,
                                    progress=progress,
                                    stage="exporting",
                                    stage_detail="Exporting MusicXML…",
                                )
                    returncode = proc.wait()
                finally:
                    timer.cancel()
                    with self._state_lock:
                        self._active_procs.pop(job_id, None)
                        self._live_preview.pop(job_id, None)
                    if proc.stdout is not None:
                        try:
                            proc.stdout.close()
                        except OSError:
                            pass

                if cancel_event.is_set() or self._is_job_cancelled(job_id):
                    return

                if timed_out.is_set():
                    self._fail_job(job_id, "ENGINE_TIMEOUT", ENGINE_TIMEOUT_MSG, log_lines=log_tail)
                    return

                if returncode != 0:
                    # Per-page adaptive 400 DPI retry for any invalid PDF sheets when renderer is available
                    if is_pdf and invalid_pages and self.config.preprocess and self.config.preprocess_mode != "off":
                        for p_num in sorted(list(invalid_pages)):
                            retry_dir = os.path.join(tmpdir, f"retry-{p_num}")
                            retry_out = os.path.join(retry_dir, "out")
                            os.makedirs(retry_out, exist_ok=True)
                            self._update_job(
                                job_id,
                                stage="running_omr",
                                stage_detail=f"Retrying page {p_num} at 400 DPI…",
                            )
                            retry_png = self._render_pdf_page_for_retry(tmp_input, p_num, retry_dir, dpi=400)
                            if not retry_png:
                                continue
                            retry_cmd = adapter.build_command(retry_png, retry_out, enable_ocr=enable_ocr)
                            try:
                                retry_proc = subprocess.run(
                                    retry_cmd,
                                    stdout=subprocess.PIPE,
                                    stderr=subprocess.STDOUT,
                                    text=True,
                                    encoding="utf-8",
                                    errors="replace",
                                    timeout=max(30.0, min(90.0, self.config.job_timeout)),
                                    check=False,
                                    env=sub_env,
                                )
                            except (subprocess.TimeoutExpired, FileNotFoundError, PermissionError, OSError):
                                continue
                            if retry_proc.returncode == 0:
                                retry_exp = adapter.find_output(retry_out, input_stem=os.path.splitext(os.path.basename(retry_png))[0])
                                if retry_exp and os.path.isfile(retry_exp):
                                    try:
                                        with open(retry_exp, "rb") as rf:
                                            rb = rf.read()
                                        rxml = extract_musicxml_from_mxl_bytes(rb) if retry_exp.lower().endswith(".mxl") else decode_xml_bytes(rb)
                                        ok_xml, _ = validate_musicxml(rxml)
                                        if ok_xml:
                                            recovered_pages.append(p_num)
                                            if (total_pages or 1) == 1:
                                                export_file = retry_exp
                                    except Exception:
                                        pass

                    omr_file = find_omr_project_file(out_dir, input_stem="input")
                    omr_valid: List[int] = []
                    omr_invalid: List[int] = []
                    if omr_file:
                        omr_valid, omr_invalid = inspect_omr_pages(omr_file)
                        if not omr_valid and stored_pages:
                            omr_valid = sorted(stored_pages - invalid_pages - set(omr_invalid))
                        if page_reached and omr_valid:
                            omr_valid = [p for p in omr_valid if p in page_reached and p not in invalid_pages]

                    max_pages = max(
                        total_pages or 0,
                        max(invalid_pages) if invalid_pages else 0,
                        max(omr_valid) if omr_valid else 0,
                        max(omr_invalid) if omr_invalid else 0,
                        max(stored_pages) if stored_pages else 0,
                    )
                    if export_file is None and omr_file and (omr_valid or (invalid_pages and max_pages > len(invalid_pages))):
                        if omr_valid:
                            valid_pages = sorted(set(omr_valid) - invalid_pages)
                        else:
                            valid_pages = [
                                p for p in range(1, max_pages + 1) if p not in invalid_pages
                            ]
                        if not valid_pages:
                            self._fail_job(job_id, "ENGINE_ERROR", ENGINE_ERROR_MSG, log_lines=log_tail)
                            return
                        all_pages = set(range(1, max_pages + 1)) if max_pages > 0 else set(valid_pages)
                        skipped_pages = sorted((all_pages - set(valid_pages)) | invalid_pages | set(omr_invalid))
                        skipped_label = ", ".join(str(p) for p in skipped_pages)
                        progress = max(progress, 90)
                        self._update_job(
                            job_id,
                            progress=progress,
                            stage="exporting",
                            stage_detail=(
                                f"Skipping unreadable page(s) {skipped_label} — exporting {len(valid_pages)} valid page(s)…"
                                if skipped_pages
                                else f"Exporting {len(valid_pages)} valid page(s)…"
                            ),
                        )
                        cmd2 = adapter.build_export_sheets_command(omr_file, valid_pages, out_dir)
                        if not cmd2:
                            self._fail_job(job_id, "ENGINE_ERROR", ENGINE_ERROR_MSG, log_lines=log_tail)
                            return
                        try:
                            proc2 = subprocess.run(
                                cmd2,
                                stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT,
                                text=True,
                                encoding="utf-8",
                                errors="replace",
                                timeout=60.0,
                                check=False,
                                env=sub_env,
                            )
                        except (subprocess.TimeoutExpired, FileNotFoundError, PermissionError, OSError):
                            self._fail_job(job_id, "ENGINE_ERROR", ENGINE_ERROR_MSG, log_lines=log_tail)
                            return
                        if proc2.stdout:
                            for ln in proc2.stdout.splitlines():
                                if ln.strip():
                                    log_tail.append(ln.strip())
                        if proc2.returncode != 0:
                            self._fail_job(job_id, "ENGINE_ERROR", ENGINE_ERROR_MSG, log_lines=log_tail)
                            return
                        if len(skipped_pages) == 1:
                            warning_msg = (
                                f"Skipped page {skipped_pages[0]} (no readable staves found). "
                                f"Exported the remaining {len(valid_pages)} pages."
                            )
                        elif len(skipped_pages) > 1:
                            warning_msg = (
                                f"Skipped pages {skipped_label} (no readable staves found). "
                                f"Exported the remaining {len(valid_pages)} pages."
                            )
                    elif export_file is None:
                        # Fallback: if a valid .mxl/.musicxml was already exported before exit, use it.
                        candidate = adapter.find_output(out_dir, input_stem="input")
                        if candidate and os.path.isfile(candidate):
                            export_file = candidate
                        else:
                            self._fail_job(job_id, "ENGINE_ERROR", ENGINE_ERROR_MSG, log_lines=log_tail)
                            return

            progress = max(progress, 95)
            self._update_job(
                job_id,
                progress=progress,
                stage="validating_output",
                stage_detail="Checking extracted notes…",
            )

            if export_file is None:
                export_file = adapter.find_output(out_dir, input_stem="input")
            if not export_file or not os.path.isfile(export_file):
                self._fail_job(job_id, "NO_USABLE_OUTPUT", NO_USABLE_OUTPUT_MSG, log_lines=log_tail)
                return

            try:
                with open(export_file, "rb") as f:
                    raw_bytes = f.read()
            except OSError:
                self._fail_job(job_id, "NO_USABLE_OUTPUT", NO_USABLE_OUTPUT_MSG)
                return

            if not raw_bytes:
                self._fail_job(job_id, "NO_USABLE_OUTPUT", NO_USABLE_OUTPUT_MSG)
                return

            is_mxl = export_file.lower().endswith(".mxl")
            try:
                if is_mxl:
                    xml_text = extract_musicxml_from_mxl_bytes(raw_bytes)
                else:
                    xml_text = decode_xml_bytes(raw_bytes)
            except (zipfile.BadZipFile, ET.ParseError, ValueError, KeyError, UnicodeDecodeError):
                self._fail_job(job_id, "NO_USABLE_OUTPUT", NO_USABLE_OUTPUT_MSG)
                return

            valid, _reason = validate_musicxml(xml_text)
            if not valid:
                self._fail_job(job_id, "NO_USABLE_OUTPUT", NO_USABLE_OUTPUT_MSG)
                return

            if self._is_job_cancelled(job_id):
                return

            self._finalize_completed_job(
                job_id,
                raw_bytes=raw_bytes,
                is_mxl=is_mxl,
                raw_musicxml=xml_text,
                is_pdf=is_pdf,
                enable_ocr=enable_ocr,
                original_path=original_path,
                extra_spoken_cues=read_engine_spoken_cues(export_file),
                lyrics_ocr=read_engine_lyrics_ocr(export_file),
                skipped_pages_json=json.dumps(skipped_pages),
                warning=warning_msg,
            )

    def verify_member_token(self, token: str) -> Optional[Tuple[str, str]]:
        """
        Verify a Rehearsal member token against REHEARSAL_AUTH_API:
        first /api/auth/teacher/me (Google/email sign-in), then /api/auth/student/me
        (student access code or Google sign-in).
        Returns (owner_type, owner_id) or None.
        """
        if not token:
            return None
        base = self.config.auth_api.rstrip("/")
        checks = (
            ("teacher", f"{base}/api/auth/teacher/me"),
            ("student", f"{base}/api/auth/student/me"),
        )
        for kind, url in checks:
            req = urllib.request.Request(
                url,
                headers={
                    "Authorization": f"Bearer {token}",
                    "Accept": "application/json",
                },
                method="GET",
            )
            try:
                with urllib.request.urlopen(req, timeout=self.config.auth_timeout) as resp:
                    if resp.status != 200:
                        continue
                    payload = json.loads(resp.read().decode("utf-8"))
                    if not isinstance(payload, dict):
                        continue
                    if payload.get("ok") is False:
                        continue
                    obj = payload.get(kind)
                    if isinstance(obj, dict) and obj.get("id") is not None:
                        return (kind, str(obj["id"]))
                    if payload.get("id") is not None:
                        return (kind, str(payload["id"]))
                    if payload.get("ok") is True:
                        return (kind, kind)
            except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, ValueError, OSError):
                continue
        return None

    def resolve_auth(
        self, auth_header: Optional[str]
    ) -> Tuple[bool, Optional[Tuple[str, str]]]:
        """
        Resolve caller auth according to OMR_AUTH_MODE.
        Returns (authorized, owner_tuple_or_None).
        When auth_mode == 'required', a valid Bearer token is mandatory.
        When auth_mode == 'optional', a missing token uses ('local', 'local')
        for saves (None for unfiltered library reads), while a provided token
        is still verified against REHEARSAL_AUTH_API.
        """
        token = ""
        if auth_header:
            parts = auth_header.strip().split(None, 1)
            if len(parts) == 2 and parts[0].lower() == "bearer":
                token = parts[1].strip()
            else:
                return False, None

        if token:
            identity = self.verify_member_token(token)
            if identity is None:
                return False, None
            return True, identity

        if self.config.auth_mode == "required":
            return False, None

        return True, None

    def confirm_job(
        self,
        job_id: str,
        payload: Dict[str, Any],
        identity: Optional[Tuple[str, str]],
    ) -> Tuple[int, Dict[str, Any]]:
        row = self.get_job_row(job_id)
        if not row:
            return 404, {
                "ok": False,
                "errorCode": "JOB_NOT_FOUND",
                "error": "Scan job not found.",
            }
        if row["status"] != "completed":
            return 409, {
                "ok": False,
                "errorCode": "JOB_NOT_READY",
                "error": "Only completed scans can be confirmed.",
            }

        flagged_log = payload.get("flaggedLog")
        if flagged_log is None:
            flagged_log = []
        if not isinstance(flagged_log, list):
            return 400, {
                "ok": False,
                "errorCode": "INVALID_FLAGGED_LOG",
                "error": "flaggedLog must be a list.",
            }

        unresolved: List[Any] = []
        for idx, entry in enumerate(flagged_log):
            if not isinstance(entry, dict):
                unresolved.append(idx)
                continue
            if entry.get("flagged") is False:
                continue
            visited = entry.get("visited") is True
            status = entry.get("status")
            if not (visited and status in ("confirmed", "fixed")):
                unresolved.append(entry.get("measureNumber", entry.get("measureIndex", idx)))

        if unresolved:
            return 400, {
                "ok": False,
                "errorCode": "UNRESOLVED_FLAGS",
                "error": "Review and confirm or fix every flagged measure before saving.",
                "unresolvedCount": len(unresolved),
                "unresolvedMeasures": unresolved,
            }

        corrected_xml = payload.get("correctedXml")
        corrected_mxl_b64 = payload.get("correctedMxlBase64")
        mxl_bytes: Optional[bytes] = None

        if corrected_mxl_b64:
            if not isinstance(corrected_mxl_b64, str):
                return 400, {
                    "ok": False,
                    "errorCode": "INVALID_MXL",
                    "error": "correctedMxlBase64 must be a base64 string.",
                }
            try:
                mxl_bytes = base64.b64decode(corrected_mxl_b64, validate=True)
                extracted_xml = extract_musicxml_from_mxl_bytes(mxl_bytes)
            except Exception:
                return 400, {
                    "ok": False,
                    "errorCode": "INVALID_MXL",
                    "error": "correctedMxlBase64 is not a valid .mxl archive.",
                }
            if not corrected_xml:
                corrected_xml = extracted_xml

        if not corrected_xml or not isinstance(corrected_xml, str):
            return 400, {
                "ok": False,
                "errorCode": "INVALID_MUSICXML",
                "error": "correctedXml is required.",
            }

        valid, _reason = validate_musicxml(corrected_xml)
        if not valid:
            return 400, {
                "ok": False,
                "errorCode": "INVALID_MUSICXML",
                "error": "Corrected score is not valid MusicXML.",
            }

        if mxl_bytes is None:
            mxl_bytes = package_musicxml_to_mxl(corrected_xml)

        owner_type, owner_id = identity if identity is not None else ("local", "local")
        confirmed_at = (
            str(payload.get("confirmedAt")).strip()
            if payload.get("confirmedAt")
            else utc_now_iso()
        )
        title = str(payload.get("title") or row["title"] or "").strip()
        instrument = str(payload.get("instrument") or row["instrument"] or "").strip()

        jdir = self._job_dir(job_id)
        corrected_xml_path = os.path.join(jdir, "corrected.musicxml")
        corrected_mxl_path = os.path.join(jdir, "corrected.mxl")
        flagged_log_path = os.path.join(jdir, "flagged-log.json")

        with open(corrected_xml_path, "w", encoding="utf-8") as f:
            f.write(corrected_xml)
        with open(corrected_mxl_path, "wb") as f:
            f.write(mxl_bytes)
        with open(flagged_log_path, "w", encoding="utf-8") as f:
            json.dump(
                {
                    "jobId": job_id,
                    "confirmedAt": confirmed_at,
                    "ownerType": owner_type,
                    "ownerId": owner_id,
                    "flaggedLog": flagged_log,
                },
                f,
                indent=2,
            )

        now = utc_now_iso()
        flagged_json = json.dumps(flagged_log)
        upload_hash = row["upload_hash"]
        cache_key = scan_cache_key(
            upload_hash,
            row.get("scan_mode") or "full",
            row.get("selected_pages_json"),
            row.get("hints_json"),
        )

        with self._db_lock:
            conn = self._connect()
            try:
                conn.execute(
                    """
                    UPDATE scan_jobs
                    SET title = ?,
                        instrument = ?,
                        corrected_path = ?,
                        corrected_mxl_path = ?,
                        corrected_musicxml = ?,
                        flagged_log_json = ?,
                        verified = 1,
                        owner_type = ?,
                        owner_id = ?,
                        confirmed_at = ?,
                        updated_at = ?
                    WHERE job_id = ?
                    """,
                    (
                        title,
                        instrument,
                        corrected_xml_path,
                        corrected_mxl_path,
                        corrected_xml,
                        flagged_json,
                        owner_type,
                        owner_id,
                        confirmed_at,
                        now,
                        job_id,
                    ),
                )
                conn.execute(
                    """
                    INSERT INTO verified_cache (
                        upload_hash, source_job_id, title, instrument, musicxml,
                        corrected_mxl_path, owner_type, owner_id, confirmed_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(upload_hash) DO UPDATE SET
                        source_job_id = excluded.source_job_id,
                        title = excluded.title,
                        instrument = excluded.instrument,
                        musicxml = excluded.musicxml,
                        corrected_mxl_path = excluded.corrected_mxl_path,
                        owner_type = excluded.owner_type,
                        owner_id = excluded.owner_id,
                        confirmed_at = excluded.confirmed_at,
                        updated_at = excluded.updated_at
                    """,
                    (
                        cache_key,
                        job_id,
                        title,
                        instrument,
                        corrected_xml,
                        corrected_mxl_path,
                        owner_type,
                        owner_id,
                        confirmed_at,
                        now,
                    ),
                )
                conn.commit()
            finally:
                conn.close()

        return 200, {
            "ok": True,
            "jobId": job_id,
            "verified": True,
            "confirmedAt": confirmed_at,
            "correctedMxlUrl": f"/api/scan/jobs/{job_id}/corrected.mxl",
            "uploadHash": upload_hash,
        }

    def list_library(self, identity: Optional[Tuple[str, str]]) -> List[Dict[str, Any]]:
        with self._db_lock:
            conn = self._connect()
            try:
                if identity is not None:
                    rows = conn.execute(
                        """
                        SELECT * FROM scan_jobs
                        WHERE verified = 1 AND owner_type = ? AND owner_id = ?
                        ORDER BY confirmed_at DESC, created_at DESC
                        """,
                        (identity[0], identity[1]),
                    ).fetchall()
                else:
                    rows = conn.execute(
                        """
                        SELECT * FROM scan_jobs
                        WHERE verified = 1
                        ORDER BY confirmed_at DESC, created_at DESC
                        """
                    ).fetchall()
            finally:
                conn.close()

        items: List[Dict[str, Any]] = []
        for r in rows:
            row = dict(r)
            job_id = row["job_id"]
            try:
                flagged_log = json.loads(row.get("flagged_log_json") or "[]")
            except Exception:
                flagged_log = []
            items.append(
                {
                    "jobId": job_id,
                    "title": row["title"],
                    "instrument": row["instrument"],
                    "filename": row["filename"],
                    "uploadHash": row["upload_hash"],
                    "verified": True,
                    "confirmedAt": row["confirmed_at"],
                    "createdAt": row["created_at"],
                    "ownerType": row["owner_type"],
                    "ownerId": row["owner_id"],
                    "flaggedCount": len(flagged_log),
                    "correctedMxlUrl": f"/api/scan/jobs/{job_id}/corrected.mxl",
                    "originalUrl": f"/api/scan/jobs/{job_id}/original",
                }
            )
        return items

    @staticmethod
    def _load_verify_measures_module() -> Any:
        bench_path = os.path.abspath(
            os.path.join(
                os.path.dirname(os.path.abspath(__file__)),
                "..",
                "omr-bench",
                "verify_measures.py",
            )
        )
        if not os.path.isfile(bench_path):
            raise FileNotFoundError(f"verify_measures.py not found at {bench_path}")
        mod_name = "rehearsal_omr_verify_measures"
        if mod_name in sys.modules:
            return sys.modules[mod_name]
        spec = importlib.util.spec_from_file_location(mod_name, bench_path)
        if spec is None or spec.loader is None:
            raise ImportError(f"Unable to load {bench_path}")
        mod = importlib.util.module_from_spec(spec)
        sys.modules[mod_name] = mod
        spec.loader.exec_module(mod)
        return mod

    def verify_job_measures(
        self,
        job_id: str,
        measures: List[int],
        model_name: Optional[str] = None,
    ) -> Tuple[int, Dict[str, Any]]:
        api_key = (
            os.environ.get("GEMINI_API_KEY")
            or os.environ.get("GOOGLE_API_KEY")
            or ""
        ).strip()
        if not api_key:
            return 503, {
                "ok": False,
                "errorCode": "AI_VERIFY_UNAVAILABLE",
                "error": "Set GEMINI_API_KEY on the scan server to enable AI measure verification.",
            }

        row = self.get_job_row(job_id)
        if not row:
            return 404, {
                "ok": False,
                "errorCode": "JOB_NOT_FOUND",
                "error": "Scan job not found.",
            }
        if row["status"] != "completed":
            return 409, {
                "ok": False,
                "errorCode": "JOB_NOT_READY",
                "error": "Only completed scans can be verified.",
            }

        original_path = row.get("original_path") or ""
        is_pdf = original_path.lower().endswith(".pdf") or row.get("mime_type") == "application/pdf"
        if not is_pdf or not os.path.isfile(original_path):
            return 400, {
                "ok": False,
                "errorCode": "PDF_REQUIRED",
                "error": "AI measure verification requires a PDF upload.",
            }

        xml_text = row.get("corrected_musicxml") or row.get("raw_musicxml") or ""
        if not xml_text.strip() and row.get("raw_path") and os.path.isfile(row["raw_path"]):
            try:
                with open(row["raw_path"], "rb") as rf:
                    raw_bytes = rf.read()
                xml_text = (
                    extract_musicxml_from_mxl_bytes(raw_bytes)
                    if row["raw_path"].lower().endswith(".mxl")
                    else decode_xml_bytes(raw_bytes)
                )
            except Exception:
                xml_text = ""
        if not xml_text.strip():
            return 400, {
                "ok": False,
                "errorCode": "NO_MUSICXML",
                "error": "No MusicXML is available for this scan job.",
            }

        cleaned_indices: List[int] = []
        seen_idx: set[int] = set()
        for m in measures:
            try:
                idx = int(m)
            except (TypeError, ValueError):
                continue
            if idx >= 0 and idx not in seen_idx:
                seen_idx.add(idx)
                cleaned_indices.append(idx)
            if len(cleaned_indices) >= 12:
                break

        if not cleaned_indices:
            return 400, {
                "ok": False,
                "errorCode": "INVALID_MEASURES",
                "error": "Provide at least one 0-based measure index.",
            }

        eff_model = (model_name or "").strip() or "gemini-3.5-flash-lite"

        try:
            vm = self._load_verify_measures_module()
            boxes = vm.extract_measure_boxes(xml_text)
            parsed = vm.parse_score_via_jsc(xml_text)
        except Exception as exc:
            return 500, {
                "ok": False,
                "errorCode": "AI_VERIFY_FAILED",
                "error": f"Could not inspect score measures: {exc}",
            }

        with tempfile.TemporaryDirectory(prefix="rehearsal-ai-verify-") as crop_dir:
            crop_boxes: List[Dict[str, Any]] = []
            items: List[Dict[str, Any]] = []
            parsed_measures = parsed.get("measures") or []
            for idx in cleaned_indices:
                if idx < 0 or idx >= len(boxes):
                    continue
                box = boxes[idx]
                m_info = (
                    parsed_measures[idx]
                    if idx < len(parsed_measures)
                    else {
                        "parts": [],
                        "flagged": False,
                        "findings": [],
                        "keyFifths": 0,
                        "timeSig": "4/4",
                    }
                )
                parts = m_info.get("parts") or []
                vocal_chords = sum(p.get("chords", 0) for p in parts[:-1]) if len(parts) > 1 else 0
                crop_boxes.append(box)
                item = {
                    "index": idx,
                    "measure": box["measure"],
                    "page": box["page"],
                    "image": os.path.join(crop_dir, f"m{idx + 1:03d}.png"),
                    "keyFifths": m_info.get("keyFifths", 0),
                    "timeSig": m_info.get("timeSig", "4/4"),
                    "flagged": bool(m_info.get("flagged")),
                    "vocalChords": vocal_chords,
                    "findings": m_info.get("findings") or [],
                    "parts": parts,
                }
                item["prompt"] = vm.build_prompt(item)
                items.append(item)

            if not items:
                return 400, {
                    "ok": False,
                    "errorCode": "MEASURES_OUT_OF_RANGE",
                    "error": "Requested measure indices are out of range for this score.",
                }

            try:
                vm.compile_and_crop(original_path, crop_boxes, crop_dir, 220)
            except Exception as exc:
                return 500, {
                    "ok": False,
                    "errorCode": "AI_VERIFY_FAILED",
                    "error": f"Could not crop requested PDF measures: {exc}",
                }

            results_by_idx: Dict[int, Dict[str, Any]] = {}
            max_w = min(4, max(1, len(items)))
            with concurrent.futures.ThreadPoolExecutor(max_workers=max_w) as pool:
                fut_map = {
                    pool.submit(vm.verify_measure_gemini, it, it["image"], api_key, eff_model): it
                    for it in items
                }
                for fut in concurrent.futures.as_completed(fut_map):
                    it = fut_map[fut]
                    try:
                        res = fut.result()
                    except Exception as exc:
                        res = {"measure": it["measure"], "status": "error", "error": str(exc)}
                    if isinstance(res, dict):
                        res = dict(res)
                        res.setdefault("measureIndex", it["index"])
                    results_by_idx[it["index"]] = res

        results: List[Dict[str, Any]] = []
        patches: List[Dict[str, Any]] = []
        for it in items:
            res = results_by_idx[it["index"]]
            results.append(res)
            if res.get("status") == "verified" and isinstance(res.get("result"), dict):
                raw_patches = res["result"].get("patches")
                if isinstance(raw_patches, list):
                    for p in raw_patches:
                        if isinstance(p, dict):
                            patch_copy = dict(p)
                            patch_copy.setdefault("measureIndex", it["index"])
                            patches.append(patch_copy)

        return 200, {
            "ok": True,
            "model": eff_model,
            "checked": len(results),
            "results": results,
            "patches": patches,
        }


def create_server(config: Optional[OMRConfig] = None) -> OMRHTTPServer:
    cfg = config if config is not None else load_config_from_env()
    service = OMRService(cfg)
    return OMRHTTPServer((cfg.host, cfg.port), service)


def main() -> int:
    cfg = load_config_from_env()
    server = create_server(cfg)
    host, port = server.server_address[:2]

    def _handle_sig(_signum: int, _frame: Any) -> None:
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGINT, _handle_sig)
    signal.signal(signal.SIGTERM, _handle_sig)

    engine_state = (
        f"ready ({' '.join(cfg.resolved_engine_cmd() or [])})"
        if cfg.engine_available()
        else "NOT FOUND (install Audiveris 5.x or set AUDIVERIS_BIN)"
    )
    ocr_state = (
        f"ready ({cfg.tessdata_dir})"
        if cfg.tessdata_dir
        else "NOT FOUND (lyrics/text OCR disabled; install eng.traineddata or set TESSDATA_PREFIX)"
    )
    print(f"Rehearsal OMR Service v{SERVICE_VERSION} listening on http://{host}:{port}")
    print(f"  Data dir : {cfg.data_dir}")
    print(f"  Auth mode: {cfg.auth_mode} (auth API: {cfg.auth_api})")
    print(f"  Engine   : {engine_state}")
    print(f"  OCR      : {ocr_state}")
    try:
        server.serve_forever()
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
