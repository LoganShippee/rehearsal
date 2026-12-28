"""HTTP API request handler and threaded server for the OMR service."""

from __future__ import annotations

import hmac
import json
import os
import re
import subprocess
import urllib.parse
import xml.etree.ElementTree as ET
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import TYPE_CHECKING, Any, Dict, List, Optional, Tuple

from omr.config import normalize_scan_hints
from omr.xml_upload import (
    _parse_bool,
    _sanitize_download_stem,
    parse_multipart_form_data,
    validate_upload,
)

if TYPE_CHECKING:
    from server import OMRService


JOB_ID_RE = re.compile(r"^[a-f0-9-]{8,64}$")
HASH_RE = re.compile(r"^[a-f0-9]{16,128}$")


class OMRRequestHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    @property
    def service(self) -> "OMRService":
        return self.server.service  # type: ignore[attr-defined]

    def log_message(self, format: str, *args: Any) -> None:
        if os.environ.get("OMR_QUIET_LOGS") == "1":
            return
        super().log_message(format, *args)

    def _cors_origin(self) -> str:
        allowed = self.service.config.cors_origins
        if allowed == "*":
            return "*"
        req_origin = self.headers.get("Origin", "").strip()
        origins = [o.strip() for o in allowed.split(",") if o.strip()]
        if req_origin and req_origin in origins:
            return req_origin
        return origins[0] if origins else "*"

    def _send_cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", self._cors_origin())
        if self.service.config.auth_mode == "required":
            self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header(
            "Access-Control-Allow-Headers",
            "Authorization, Content-Type, X-Filename, X-Instrument, X-Title, X-Skip-Cache, X-Scan-Pages, X-Scan-Hints, X-Scan-Invite",
        )
        self.send_header("Access-Control-Max-Age", "86400")

    def _send_json(self, status: int, data: Dict[str, Any]) -> None:
        body = json.dumps(data).encode("utf-8")
        self.close_connection = True
        self.send_response(status)
        self._send_cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(body)

    def _send_error(self, status: int, error_code: str, error: str) -> None:
        self._send_json(status, {"ok": False, "errorCode": error_code, "error": error})

    def _read_json_object(
        self, max_bytes: int, allow_empty: bool = False
    ) -> Optional[Dict[str, Any]]:
        body, err = self._read_body(max_bytes)
        if err is not None or body is None:
            self._send_error(400, "INVALID_BODY", err or "Invalid request body.")
            return None
        try:
            payload = json.loads(body.decode("utf-8")) if (not allow_empty or body.strip()) else {}
        except (ValueError, UnicodeDecodeError):
            self._send_error(400, "INVALID_JSON", "Request body must be valid JSON.")
            return None
        if not isinstance(payload, dict):
            self._send_error(400, "INVALID_JSON", "Request body must be a JSON object.")
            return None
        return payload

    def _send_bytes(
        self,
        status: int,
        data: bytes,
        content_type: str,
        filename: Optional[str] = None,
    ) -> None:
        self.close_connection = True
        self.send_response(status)
        self._send_cors_headers()
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Connection", "close")
        if filename:
            self.send_header(
                "Content-Disposition", f'attachment; filename="{filename}"'
            )
        self.end_headers()
        self.wfile.write(data)

    def _read_body(self, max_bytes: int) -> Tuple[Optional[bytes], Optional[str]]:
        raw_len = self.headers.get("Content-Length")
        if raw_len is None:
            return b"", None
        try:
            length = int(raw_len)
        except ValueError:
            return None, "Invalid Content-Length header."
        if length < 0:
            return None, "Invalid Content-Length header."
        if length > max_bytes:
            # Drain gently only if small; otherwise reject immediately
            return None, f"Payload exceeds limit of {max_bytes} bytes."
        if length == 0:
            return b"", None
        return self.rfile.read(length), None

    def do_OPTIONS(self) -> None:
        self.close_connection = True
        self.send_response(204)
        self._send_cors_headers()
        self.send_header("Content-Length", "0")
        self.send_header("Connection", "close")
        self.end_headers()

    def _allow_hosted_job_request(self, path: str) -> bool:
        if self.service.config.auth_mode != "required":
            return True
        if path.startswith("/api/scan/cache/"):
            self._send_error(404, "NOT_FOUND", "Shared scan cache is unavailable.")
            return False
        match = re.match(r"^/api/scan/jobs/([^/]+)", path)
        if not match:
            return True
        ok, identity = self.service.resolve_auth(self.headers.get("Authorization"))
        if not ok or identity is None:
            self._send_error(401, "UNAUTHORIZED", "Sign in to access your scan.")
            return False
        job_id = match.group(1)
        row = self.service.get_job_row(job_id) if JOB_ID_RE.fullmatch(job_id) else None
        if not row or identity != (row["uploader_type"], row["uploader_id"]):
            self._send_error(404, "JOB_NOT_FOUND", "Scan job not found.")
            return False
        return True

    def do_GET(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        path = parsed.path
        if not self._allow_hosted_job_request(path):
            return

        if path == "/health":
            self._send_json(200, self.service.health_info())
            return

        if path == "/api/scan/library":
            ok, identity = self.service.resolve_auth(self.headers.get("Authorization"))
            if not ok:
                self._send_error(401, "UNAUTHORIZED", "Sign in to Rehearsal to view your verified scan library.")
                return
            items = self.service.list_library(identity)
            self._send_json(200, {"ok": True, "items": items})
            return

        m_cache = re.match(r"^/api/scan/cache/([^/]+)$", path)
        if m_cache:
            upload_hash = m_cache.group(1).lower()
            if not HASH_RE.match(upload_hash):
                self._send_error(400, "INVALID_HASH", "Invalid upload hash.")
                return
            cached = self.service.get_cache(upload_hash)
            if not cached:
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "hit": False,
                        "uploadHash": upload_hash,
                        "title": None,
                        "instrument": None,
                        "musicxml": None,
                        "confirmedAt": None,
                    },
                )
                return
            self._send_json(
                200,
                {
                    "ok": True,
                    "hit": True,
                    "uploadHash": upload_hash,
                    "title": cached["title"],
                    "instrument": cached["instrument"],
                    "musicxml": cached["musicxml"],
                    "confirmedAt": cached["confirmed_at"],
                },
            )
            return

        m_page = re.match(r"^/api/scan/jobs/([^/]+)/pages/(\d+)/(xml|image)$", path)
        if m_page:
            job_id, page_str, kind = m_page.group(1), m_page.group(2), m_page.group(3)
            if len(page_str) > 6:
                self._send_error(404, "NOT_FOUND", "Partial page not found.")
                return
            try:
                page_num = int(page_str)
            except ValueError:
                self._send_error(404, "NOT_FOUND", "Partial page not found.")
                return
            if not JOB_ID_RE.match(job_id) or page_num < 1:
                self._send_error(404, "NOT_FOUND", "Partial page not found.")
                return
            if not self.service.get_job_row(job_id):
                self._send_error(404, "JOB_NOT_FOUND", "Scan job not found.")
                return
            filename, ctype = (
                (f"page_{page_num}.musicxml", "application/xml; charset=utf-8")
                if kind == "xml"
                else (f"page_{page_num}.png", "image/png")
            )
            page_path = os.path.join(self.service._job_dir(job_id), "partials", filename)
            if not os.path.isfile(page_path):
                self._send_error(404, "NOT_FOUND", "Partial page artifact not found.")
                return
            with open(page_path, "rb") as f:
                data = f.read()
            self._send_bytes(200, data, ctype)
            return

        m_job = re.match(r"^/api/scan/jobs/([^/]+)(?:/([^/]+))?$", path)
        if m_job:
            job_id = m_job.group(1)
            sub = m_job.group(2)
            if not JOB_ID_RE.match(job_id):
                self._send_error(404, "JOB_NOT_FOUND", "Scan job not found.")
                return
            row = self.service.get_job_row(job_id)
            if not row:
                self._send_error(404, "JOB_NOT_FOUND", "Scan job not found.")
                return

            if sub is None:
                self._send_json(200, self.service.format_job(row))
                return

            if sub == "original":
                orig_path = row.get("original_path") or ""
                if not orig_path or not os.path.isfile(orig_path):
                    self._send_error(404, "NOT_FOUND", "Original upload not found.")
                    return
                with open(orig_path, "rb") as f:
                    data = f.read()
                self._send_bytes(200, data, row["mime_type"] or "application/octet-stream")
                return

            if sub == "raw":
                raw_path = row.get("raw_path") or ""
                if not raw_path or not os.path.isfile(raw_path):
                    self._send_error(404, "NOT_FOUND", "Raw OMR output is not available for this job.")
                    return
                with open(raw_path, "rb") as f:
                    data = f.read()
                ctype = (
                    "application/vnd.recordare.musicxml"
                    if raw_path.lower().endswith(".mxl")
                    else "application/vnd.recordare.musicxml+xml"
                )
                self._send_bytes(200, data, ctype)
                return

            if sub == "lyrics-ocr":
                ocr_path = os.path.join(self.service._job_dir(job_id), "lyrics-ocr.json")
                if not os.path.isfile(ocr_path):
                    self._send_error(404, "NOT_FOUND", "Lyrics OCR data is not available for this job.")
                    return
                with open(ocr_path, "rb") as f:
                    data = f.read()
                self._send_bytes(200, data, "application/json; charset=utf-8")
                return

            if sub == "corrected.mxl":
                mxl_path = row.get("corrected_mxl_path") or ""
                if not row.get("verified") or not mxl_path or not os.path.isfile(mxl_path):
                    self._send_error(404, "NOT_FOUND", "Verified .mxl score has not been saved for this job.")
                    return
                with open(mxl_path, "rb") as f:
                    data = f.read()
                stem = _sanitize_download_stem(row.get("title") or row.get("filename") or job_id)
                self._send_bytes(
                    200,
                    data,
                    "application/vnd.recordare.musicxml",
                    filename=f"{stem}.mxl",
                )
                return

        self._send_error(404, "NOT_FOUND", "Endpoint not found.")

    def do_POST(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)
        if not self._allow_hosted_job_request(path):
            return

        if path == "/api/scan/jobs":
            self._handle_create_job(qs)
            return

        m_cancel = re.match(r"^/api/scan/jobs/([^/]+)/cancel$", path)
        if m_cancel:
            job_id = m_cancel.group(1)
            if not JOB_ID_RE.match(job_id):
                self._send_error(404, "NOT_FOUND", "Job not found.")
                return
            result = self.service.cancel_job(job_id)
            status = 404 if result.get("errorCode") == "NOT_FOUND" else 200
            self._send_json(status, result)
            return

        m_lyrics = re.match(r"^/api/scan/jobs/([^/]+)/lyrics-ocr$", path)
        if m_lyrics:
            self._handle_match_lyrics(m_lyrics.group(1))
            return

        m_relines = re.match(r"^/api/scan/jobs/([^/]+)/relines$", path)
        if m_relines:
            self._handle_relines(m_relines.group(1))
            return

        m_confirm = re.match(r"^/api/scan/jobs/([^/]+)/confirm$", path)
        if m_confirm:
            job_id = m_confirm.group(1)
            if not JOB_ID_RE.match(job_id):
                self._send_error(404, "JOB_NOT_FOUND", "Scan job not found.")
                return
            self._handle_confirm_job(job_id)
            return

        m_verify = re.match(r"^/api/scan/jobs/([^/]+)/verify-measures$", path)
        if m_verify:
            job_id = m_verify.group(1)
            if not JOB_ID_RE.match(job_id):
                self._send_error(404, "JOB_NOT_FOUND", "Scan job not found.")
                return
            self._handle_verify_measures(job_id)
            return

        self._send_error(404, "NOT_FOUND", "Endpoint not found.")

    def _handle_create_job(self, qs: Dict[str, List[str]]) -> None:
        uploader = None
        if self.service.config.auth_mode == "required":
            ok, uploader = self.service.resolve_auth(self.headers.get("Authorization"))
            if not ok or uploader is None or uploader[0] != "teacher":
                self._send_error(401, "UNAUTHORIZED", "Sign in as a teacher to scan a score.")
                return
            invite = os.environ.get("OMR_INVITE_CODE", "")
            supplied = self.headers.get("X-Scan-Invite", "").strip()
            if invite and not hmac.compare_digest(invite.encode(), supplied.encode()):
                self._send_error(403, "SCAN_INVITE_REQUIRED", "Enter a valid Scan & Fix invite code.")
                return
        # Allow slight overhead for multipart headers above max_upload_bytes
        max_bytes = self.service.config.max_upload_bytes
        content_type = self.headers.get("Content-Type", "")
        is_multipart = content_type.lower().startswith("multipart/form-data")
        read_limit = max_bytes + (256 * 1024 if is_multipart else 0)

        body, err = self._read_body(read_limit)
        if err is not None or body is None:
            self._send_error(400, "FILE_TOO_LARGE", err or "Invalid upload payload.")
            return

        if is_multipart:
            try:
                fields, file_part = parse_multipart_form_data(body, content_type)
            except ValueError as exc:
                self._send_error(400, "INVALID_MULTIPART", str(exc))
                return
            if file_part is None:
                self._send_error(400, "MISSING_FILE", "Missing file field in multipart upload.")
                return
            filename, mime_type, file_bytes = file_part
            instrument = fields.get("instrument", "")
            title = fields.get("title", "")
            scan_mode = fields.get("scanMode", "") or (qs.get("scanMode") or [""])[0]
            multi_run = fields.get("multiRun") or (qs.get("multiRun") or [None])[0]
            pages = fields.get("pages") or (qs.get("pages") or [None])[0]
            hints = fields.get("hints") or (qs.get("hints") or [None])[0]
            skip_cache = _parse_bool(fields.get("skipCache")) or _parse_bool(
                (qs.get("skipCache") or [None])[0]
            )
        else:
            file_bytes = body
            filename = self.headers.get("X-Filename", "")
            mime_type = content_type
            instrument = self.headers.get("X-Instrument", "")
            title = self.headers.get("X-Title", "")
            scan_mode = self.headers.get("X-Scan-Mode", "") or (qs.get("scanMode") or [""])[0]
            multi_run = self.headers.get("X-Multi-Run") or (qs.get("multiRun") or [None])[0]
            pages = self.headers.get("X-Scan-Pages") or (qs.get("pages") or [None])[0]
            hints = self.headers.get("X-Scan-Hints") or (qs.get("hints") or [None])[0]
            skip_cache = _parse_bool(self.headers.get("X-Skip-Cache")) or _parse_bool(
                (qs.get("skipCache") or [None])[0]
            )

        ext, norm_mime, err_code, err_msg = validate_upload(
            filename, mime_type, file_bytes, max_bytes
        )
        if err_code or not ext or not norm_mime:
            self._send_error(400, err_code or "INVALID_UPLOAD", err_msg or "Invalid upload.")
            return

        result = self.service.create_job(
            filename=filename or f"upload{ext}",
            mime_type=norm_mime,
            ext=ext,
            data=file_bytes,
            instrument=instrument,
            title=title,
            skip_cache=skip_cache,
            scan_mode=scan_mode,
            multi_run_mode=multi_run,
            selected_pages=pages,
            hints=hints,
            uploader=uploader,
        )
        self._send_json(202, result)

    def _handle_confirm_job(self, job_id: str) -> None:
        ok, identity = self.service.resolve_auth(self.headers.get("Authorization"))
        if not ok:
            self._send_error(401, "UNAUTHORIZED", "Sign in to Rehearsal as a teacher or student to save verified scans.")
            return

        payload = self._read_json_object(25 * 1024 * 1024)
        if payload is None:
            return

        status, resp = self.service.confirm_job(job_id, payload, identity)
        self._send_json(status, resp)

    def _handle_match_lyrics(self, job_id: str) -> None:
        ok, _identity = self.service.resolve_auth(self.headers.get("Authorization"))
        if not ok:
            self._send_error(401, "UNAUTHORIZED", "Sign in to Rehearsal to match lyrics.")
            return
        row = self.service.get_job_row(job_id) if JOB_ID_RE.match(job_id) else None
        if not row:
            self._send_error(404, "JOB_NOT_FOUND", "Scan job not found.")
            return
        if row["status"] != "completed":
            self._send_error(409, "JOB_NOT_COMPLETE", "Wait for the scan to finish before matching lyrics.")
            return
        payload = self._read_json_object(25 * 1024 * 1024)
        if payload is None:
            return
        musicxml = payload.get("musicxml")
        if not isinstance(musicxml, str) or not musicxml.strip():
            self._send_error(400, "INVALID_MUSICXML", "A MusicXML score is required.")
            return
        job_dir = self.service._job_dir(job_id)
        try:
            with open(os.path.join(job_dir, "lyrics-ocr.json"), encoding="utf-8") as f:
                geometry = json.load(f)
        except (OSError, ValueError):
            geometry = {}
        if not (geometry.get("sourcePages") and geometry.get("measureCounts") and geometry.get("partMaps")):
            self._send_error(409, "LYRICS_OCR_UNAVAILABLE", "Start a fresh HOMR scan to capture positions for matching lyrics.")
            return
        try:
            from homr_vision import rematch_lyrics
            result, added = rematch_lyrics(
                musicxml, geometry, os.path.join(job_dir, "partials"),
                os.environ.get("OMR_VISION_BIN"), normalize_scan_hints(row.get("hints_json")),
                payload.get("sourceBars"), payload.get("sourceParts"),
            )
        except (ET.ParseError, ValueError) as error:
            self._send_error(422, "LYRIC_MATCH_FAILED", str(error))
            return
        except (OSError, subprocess.SubprocessError):
            self._send_error(503, "LYRIC_OCR_FAILED", "The scan service could not read lyrics from the source pages. Try again.")
            return
        self._send_json(200, {"ok": True, "musicxml": result, "added": added})

    def _handle_relines(self, job_id: str) -> None:
        ok, _identity = self.service.resolve_auth(self.headers.get("Authorization"))
        if not ok:
            self._send_error(401, "UNAUTHORIZED", "Sign in to Rehearsal to change the lines.")
            return
        if not JOB_ID_RE.match(job_id):
            self._send_error(404, "JOB_NOT_FOUND", "Scan job not found.")
            return
        payload = self._read_json_object(64 * 1024)
        if payload is None:
            return
        hints = payload.get("hints")
        if not isinstance(hints, dict):
            self._send_error(400, "INVALID_HINTS", "Choose how the music is set up and try again.")
            return
        self._send_json(*self.service.reline_job(job_id, hints))

    def _handle_verify_measures(self, job_id: str) -> None:
        ok, _identity = self.service.resolve_auth(self.headers.get("Authorization"))
        if not ok:
            self._send_error(401, "UNAUTHORIZED", "Sign in to Rehearsal to verify measures with AI.")
            return

        payload = self._read_json_object(1024 * 1024, allow_empty=True)
        if payload is None:
            return

        raw_measures = payload.get("measures", [])
        if not isinstance(raw_measures, list):
            self._send_error(400, "INVALID_MEASURES", "measures must be a list of 0-based measure indices.")
            return

        model_raw = payload.get("model")
        model_name = (
            model_raw.strip() if isinstance(model_raw, str) and model_raw.strip() else None
        )
        status, resp = self.service.verify_job_measures(
            job_id, raw_measures, model_name=model_name
        )
        self._send_json(status, resp)


class OMRHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self, server_address: Tuple[str, int], service: "OMRService") -> None:
        self.service = service
        super().__init__(server_address, OMRRequestHandler)

    def server_close(self) -> None:
        try:
            super().server_close()
        finally:
            self.service.stop()
