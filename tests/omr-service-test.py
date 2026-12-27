#!/usr/bin/env python3
"""
Automated test suite for tools/omr-service/server.py.
Uses Python 3.9+ stdlib only, ephemeral localhost ports (127.0.0.1:0),
and tempfile.TemporaryDirectory() — zero network calls or external deps.

Usage: /usr/bin/python3 tests/omr-service-test.py
"""

from __future__ import annotations

import base64
import email.parser
import hashlib
import io
import importlib.util
import json
import os
import socket
import stat
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict, List, Optional, Tuple

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OMR_DIR = os.path.join(ROOT, "tools", "omr-service")
DEMO_XML_PATH = os.path.join(ROOT, "web", "demo", "ode-to-joy.musicxml")

sys.path.insert(0, OMR_DIR)
os.environ["OMR_QUIET_LOGS"] = "1"

import server as omr_server  # noqa: E402


FAKE_CLI_SCRIPT = """#!/usr/bin/env python3
import io
import os
import sys
import time
import xml.etree.ElementTree as ET
import zipfile
import zlib

# Parse Audiveris-compatible CLI arguments:
#   -batch -export -output <out_dir> -- <input_file>
args = sys.argv[1:]
out_dir = None
input_file = None
sheets_args = []
i = 0
while i < len(args):
    if args[i] == "-output" and i + 1 < len(args):
        out_dir = args[i + 1]
        i += 2
    elif args[i] == "-sheets":
        i += 1
        while i < len(args) and not args[i].startswith("-"):
            sheets_args.append(args[i])
            i += 1
    elif args[i] == "--" and i + 1 < len(args):
        input_file = args[i + 1]
        i += 2
    else:
        i += 1

if not out_dir or not input_file:
    sys.stderr.write("missing -output or input_file\\n")
    sys.exit(2)

mode = os.environ.get("FAKE_OMR_MODE", "mxl")
xml_source = os.environ.get("FAKE_OMR_XML_PATH", "")
invocations_file = os.environ.get("FAKE_OMR_INVOCATIONS", "")
if invocations_file:
    with open(invocations_file, "a", encoding="utf-8") as f:
        f.write(input_file + "\\n")
tess_log = os.environ.get("FAKE_OMR_TESS_LOG", "")
if tess_log:
    with open(tess_log, "a", encoding="utf-8") as f:
        f.write(os.environ.get("TESSDATA_PREFIX", "<UNSET>") + "\\n")
java_log = os.environ.get("FAKE_OMR_JAVA_LOG", "")
if java_log:
    with open(java_log, "a", encoding="utf-8") as f:
        f.write(os.environ.get("JAVA_TOOL_OPTIONS", "<UNSET>") + "\\n")

stem = os.path.splitext(os.path.basename(input_file))[0]
sub = os.path.join(out_dir, stem)
os.makedirs(sub, exist_ok=True)

if mode == "mxl":
    with open(xml_source, "r", encoding="utf-8") as f:
        xml_text = f.read()
    mxl_path = os.path.join(sub, stem + ".mxl")
    container = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<container><rootfiles>'
        '<rootfile full-path="score.musicxml" media-type="application/vnd.recordare.musicxml+xml"/>'
        '</rootfiles></container>'
    )
    with zipfile.ZipFile(mxl_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("META-INF/container.xml", container)
        zf.writestr("score.musicxml", xml_text)
    sys.exit(0)
elif mode == "mxl_sidecar":
    with open(xml_source, "r", encoding="utf-8") as f:
        xml_text = f.read()
    mxl_path = os.path.join(sub, stem + ".musicxml")
    with open(mxl_path, "w", encoding="utf-8") as f:
        f.write(xml_text)
    with open(os.path.join(sub, stem + ".spoken-cues.json"), "w", encoding="utf-8") as f:
        f.write('[{"text": "whisper", "count": 2}]')
    with open(os.path.join(sub, stem + ".lyrics-ocr.json"), "w", encoding="utf-8") as f:
        f.write('{"pages": [{"page": 1, "width": 1000, "height": 1300, "staffs": [{"x": 100, "y": 200, "height": 40}], "lines": [{"text": "Sing on", "tokens": [{"text": "Sing", "box": [100, 260, 40, 16], "hyphen": false}]}]}]}')
    sys.exit(0)
elif mode == "empty_dir":
    sys.exit(0)
elif mode == "empty_file":
    with open(os.path.join(sub, stem + ".mxl"), "wb") as f:
        pass
    sys.exit(0)
elif mode == "corrupt_xml":
    with open(os.path.join(sub, stem + ".musicxml"), "w", encoding="utf-8") as f:
        f.write("<score-partwise><part id='P1'><measure number='1'><broken")
    sys.exit(0)
elif mode == "corrupt_mxl":
    with open(os.path.join(sub, stem + ".mxl"), "wb") as f:
        f.write(b"not a real zip archive")
    sys.exit(0)
elif mode == "zero_notes":
    with open(os.path.join(sub, stem + ".musicxml"), "w", encoding="utf-8") as f:
        f.write(
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<score-partwise version="3.1">'
            '<part-list><score-part id="P1"><part-name>Flute</part-name></score-part></part-list>'
            '<part id="P1"><measure number="1">'
            '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'
            '</measure></part></score-partwise>'
        )
    sys.exit(0)
elif mode == "nonzero_exit":
    sys.stderr.write("simulated audiveris failure\\n")
    sys.exit(17)
elif mode == "timeout":
    time.sleep(5.0)
    sys.exit(0)
elif mode == "multipage_stream":
    log_lines = [
        f"INFO [Book] 4 sheets in {os.path.basename(input_file)}",
        f"INFO [] Book 2525 | Book stored as {os.path.join(out_dir, stem + '.omr')}",
        "INFO [input#1] StepMonitoring 1 | LOAD",
        "INFO [input#1] StepMonitoring 4 | GRID",
        "INFO [input#1] StepMonitoring 9 | HEADS",
        f"INFO [] Book 2525 | Book stored as {os.path.join(out_dir, stem + '.omr')}",
        "INFO [input#2] StepMonitoring 10 | STEMS",
        "INFO [input#2] StepMonitoring 19 | RHYTHMS",
        "INFO [input#3] StepMonitoring 10 | STEMS",
        "INFO [input#4] StepMonitoring 21 | SCORE",
        f"INFO [Book] ScoreExporter | Exported to {os.path.join(sub, stem + '.mxl')}",
    ]
    for ln in log_lines:
        print(ln, flush=True)
        time.sleep(0.06)
    with open(xml_source, "r", encoding="utf-8") as f:
        xml_text = f.read()
    mxl_path = os.path.join(sub, stem + ".mxl")
    container = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<container><rootfiles>'
        '<rootfile full-path="score.musicxml" media-type="application/vnd.recordare.musicxml+xml"/>'
        '</rootfiles></container>'
    )
    with zipfile.ZipFile(mxl_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("META-INF/container.xml", container)
        zf.writestr("score.musicxml", xml_text)
    sys.exit(0)
elif mode == "partial_invalid_sheet":
    if input_file.endswith(".omr"):
        if sheets_args != ["1", "2"]:
            sys.stderr.write("unexpected -sheets: " + repr(sheets_args) + "\\n")
            sys.exit(4)
        with open(xml_source, "r", encoding="utf-8") as f:
            xml_text = f.read()
        mxl_path = os.path.join(sub, stem + ".mxl")
        container = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<container><rootfiles>'
            '<rootfile full-path="score.musicxml" media-type="application/vnd.recordare.musicxml+xml"/>'
            '</rootfiles></container>'
        )
        with zipfile.ZipFile(mxl_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("META-INF/container.xml", container)
            zf.writestr("score.musicxml", xml_text)
        sys.exit(0)
    else:
        print(f"INFO [Book] 3 sheets in {os.path.basename(input_file)}", flush=True)
        print("INFO [input#1] StepMonitoring 1 | LOAD", flush=True)
        print("INFO [input#2] StepMonitoring 10 | STEMS", flush=True)
        print("WARN [input#3] Sheet input#3 flagged as invalid.", flush=True)
        with open(os.path.join(out_dir, stem + ".omr"), "wb") as f:
            f.write(b"FAKE_OMR_ARCHIVE")
        sys.exit(1)
elif mode == "omr_book_page_error":
    if input_file.endswith(".omr"):
        if sheets_args != ["2", "3"]:
            sys.stderr.write("unexpected -sheets: " + repr(sheets_args) + "\\n")
            sys.exit(4)
        with open(xml_source, "r", encoding="utf-8") as f:
            xml_text = f.read()
        mxl_path = os.path.join(sub, stem + ".mxl")
        container = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<container><rootfiles>'
            '<rootfile full-path="score.musicxml" media-type="application/vnd.recordare.musicxml+xml"/>'
            '</rootfiles></container>'
        )
        with zipfile.ZipFile(mxl_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("META-INF/container.xml", container)
            zf.writestr("score.musicxml", xml_text)
        sys.exit(0)
    else:
        print(f"INFO [Book] 3 sheets in {os.path.basename(input_file)}", flush=True)
        print("INFO [input#2] StepMonitoring 98 | PAGE", flush=True)
        print("INFO [input#2] Sheet 1583 | Stored /sheet#2/sheet#2.xml", flush=True)
        print("INFO [input#3] StepMonitoring 98 | PAGE", flush=True)
        print("INFO [input#3] Sheet 1583 | Stored /sheet#3/sheet#3.xml", flush=True)
        print("WARN [input] CLI 956 | Exception occurred java.lang.Exception: Error in reaching step PAGE", flush=True)
        omr_path = os.path.join(out_dir, stem + ".omr")
        with zipfile.ZipFile(omr_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.writestr(
                "book.xml",
                '<book><sheet id="1"/><sheet id="2"/><sheet id="3"/></book>',
            )
            zf.writestr("sheet#2/sheet#2.xml", '<sheet step="PAGE"><page/></sheet>')
            zf.writestr("sheet#3/sheet#3.xml", '<sheet step="PAGE"><page/></sheet>')
        sys.exit(1)
elif mode == "incomplete_sheet_crash":
    if input_file.endswith(".omr"):
        if sheets_args != ["1", "2"]:
            sys.stderr.write("unexpected -sheets: " + repr(sheets_args) + "\\n")
            sys.exit(4)
        with open(xml_source, "r", encoding="utf-8") as f:
            xml_text = f.read()
        mxl_path = os.path.join(sub, stem + ".mxl")
        container = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<container><rootfiles>'
            '<rootfile full-path="score.musicxml" media-type="application/vnd.recordare.musicxml+xml"/>'
            '</rootfiles></container>'
        )
        with zipfile.ZipFile(mxl_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("META-INF/container.xml", container)
            zf.writestr("score.musicxml", xml_text)
        sys.exit(0)
    else:
        print(f"INFO [Book] 3 sheets in {os.path.basename(input_file)}", flush=True)
        print("INFO [input#1] StepMonitoring 98 | PAGE", flush=True)
        print("INFO [input#1] Sheet 1583 | Stored /sheet#1/sheet#1.xml", flush=True)
        print("INFO [input#2] StepMonitoring 98 | PAGE", flush=True)
        print("INFO [input#2] Sheet 1583 | Stored /sheet#2/sheet#2.xml", flush=True)
        print("INFO [input#3] StepMonitoring 98 | STEMS", flush=True)
        print("INFO [input#3] Sheet 1583 | Stored /sheet#3/sheet#3.xml", flush=True)
        print("Caused by: java.lang.IllegalArgumentException: Comparison method violates its general contract!", flush=True)
        omr_path = os.path.join(out_dir, stem + ".omr")
        with zipfile.ZipFile(omr_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("book.xml", '<book><sheet id="1"/><sheet id="2"/><sheet id="3"/></book>')
            zf.writestr("sheet#1/sheet#1.xml", '<sheet step="PAGE"><page><measure/></page></sheet>')
            zf.writestr("sheet#2/sheet#2.xml", '<sheet step="PAGE"><page><measure/></page></sheet>')
            zf.writestr("sheet#3/sheet#3.xml", '<sheet step="STEMS"><page><system/></page></sheet>')
        sys.exit(1)
elif mode == "adaptive_retry_pdf":
    if input_file.lower().endswith(".png"):
        with open(xml_source, "r", encoding="utf-8") as f:
            xml_text = f.read()
        mxl_path = os.path.join(sub, stem + ".mxl")
        container = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<container><rootfiles>'
            '<rootfile full-path="score.musicxml" media-type="application/vnd.recordare.musicxml+xml"/>'
            '</rootfiles></container>'
        )
        with zipfile.ZipFile(mxl_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("META-INF/container.xml", container)
            zf.writestr("score.musicxml", xml_text)
        sys.exit(0)
    else:
        print(f"INFO [Book] 1 sheets in {os.path.basename(input_file)}", flush=True)
        print("WARN [input#1] Sheet input#1 flagged as invalid.", flush=True)
        sys.exit(1)
elif mode == "multirun_variants":
    if "v300" in input_file:
        vtag = "v300"
        time.sleep(0.05)
    elif "v400" in input_file:
        vtag = "v400"
        time.sleep(0.35)
    else:
        vtag = "v350c"
        time.sleep(0.35)
    with open(xml_source, "r", encoding="utf-8") as f:
        xml_text = f.read().replace(
            "<work-title>Ode to Joy</work-title>",
            f"<work-title>Variant {vtag}</work-title>",
        )
    mxl_path = os.path.join(sub, stem + ".mxl")
    container = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<container><rootfiles>'
        '<rootfile full-path="score.musicxml" media-type="application/vnd.recordare.musicxml+xml"/>'
        '</rootfiles></container>'
    )
    with zipfile.ZipFile(mxl_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("META-INF/container.xml", container)
        zf.writestr("score.musicxml", xml_text)
    sys.exit(0)
else:
    sys.stderr.write("unknown mode: " + mode + "\\n")
    sys.exit(3)
"""


def build_multipart(
    fields: Dict[str, str],
    file_field: Optional[Tuple[str, str, str, bytes]] = None,
) -> Tuple[bytes, str]:
    boundary = "----RehearsalOMRTestBoundary987654"
    chunks: List[bytes] = []
    for key, val in fields.items():
        chunks.append(f"--{boundary}\r\n".encode("utf-8"))
        chunks.append(
            f'Content-Disposition: form-data; name="{key}"\r\n\r\n'.encode("utf-8")
        )
        chunks.append(val.encode("utf-8"))
        chunks.append(b"\r\n")
    if file_field is not None:
        field_name, filename, mime_type, data = file_field
        chunks.append(f"--{boundary}\r\n".encode("utf-8"))
        chunks.append(
            (
                f'Content-Disposition: form-data; name="{field_name}"; filename="{filename}"\r\n'
                f"Content-Type: {mime_type}\r\n\r\n"
            ).encode("utf-8")
        )
        chunks.append(data)
        chunks.append(b"\r\n")
    chunks.append(f"--{boundary}--\r\n".encode("utf-8"))
    return b"".join(chunks), f"multipart/form-data; boundary={boundary}"


def _can_use_loopback_sockets() -> bool:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as srv:
            srv.bind(("127.0.0.1", 0))
            srv.listen(1)
            port = srv.getsockname()[1]
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as cli:
                cli.settimeout(1.0)
                cli.connect(("127.0.0.1", port))
        return True
    except OSError:
        return False


class _InProcSocket:
    def __init__(self, request_bytes: bytes) -> None:
        self._rfile = io.BytesIO(request_bytes)
        self._wfile = io.BytesIO()

    def makefile(self, mode: str, *args: Any, **kwargs: Any) -> Any:
        if "r" in mode:
            return self._rfile
        return self._wfile

    def sendall(self, data: bytes) -> None:
        self._wfile.write(data)

    def close(self) -> None:
        pass

    def response_bytes(self) -> bytes:
        return self._wfile.getvalue()


class _InProcServerStub:
    def __init__(self, service: Optional[omr_server.OMRService] = None) -> None:
        self.service = service

    def shutdown(self) -> None:
        pass

    def server_close(self) -> None:
        if self.service is not None:
            self.service.stop()


_INPROC_TARGETS: Dict[str, Tuple[Any, _InProcServerStub]] = {}


def _run_inproc_http(
    handler_cls: Any,
    server_stub: _InProcServerStub,
    method: str,
    path: str,
    body: Optional[bytes],
    headers: Dict[str, str],
) -> Tuple[int, Dict[str, str], bytes]:
    req_headers = dict(headers)
    req_headers.setdefault("Host", "127.0.0.1")
    if body is not None:
        req_headers.setdefault("Content-Length", str(len(body)))
    lines = [f"{method} {path} HTTP/1.1"]
    for k, v in req_headers.items():
        lines.append(f"{k}: {v}")
    raw_req = ("\r\n".join(lines) + "\r\n\r\n").encode("latin-1") + (body or b"")
    sock = _InProcSocket(raw_req)
    handler_cls(sock, ("127.0.0.1", 0), server_stub)
    raw_resp = sock.response_bytes()
    head, _, resp_body = raw_resp.partition(b"\r\n\r\n")
    head_lines = head.decode("latin-1").split("\r\n")
    status_code = int(head_lines[0].split(" ", 2)[1])
    parsed_headers = email.parser.Parser().parsestr("\r\n".join(head_lines[1:]))
    return status_code, dict(parsed_headers.items()), resp_body


def http_request(
    base_url: str,
    method: str,
    path: str,
    body: Optional[bytes] = None,
    headers: Optional[Dict[str, str]] = None,
) -> Tuple[int, Dict[str, str], bytes]:
    req_headers = dict(headers or {})
    if base_url in _INPROC_TARGETS:
        handler_cls, stub = _INPROC_TARGETS[base_url]
        return _run_inproc_http(handler_cls, stub, method, path, body, req_headers)
    req = urllib.request.Request(
        base_url + path, data=body, headers=req_headers, method=method
    )
    try:
        with urllib.request.urlopen(req, timeout=10.0) as resp:
            return resp.status, dict(resp.headers.items()), resp.read()
    except urllib.error.HTTPError as err:
        return err.code, dict(err.headers.items()), err.read()


def http_json(
    base_url: str,
    method: str,
    path: str,
    payload: Optional[Dict[str, Any]] = None,
    headers: Optional[Dict[str, str]] = None,
) -> Tuple[int, Dict[str, str], Dict[str, Any]]:
    req_headers = dict(headers or {})
    body = None
    if payload is not None:
        body = json.dumps(payload).encode("utf-8")
        req_headers.setdefault("Content-Type", "application/json")
    status, resp_headers, raw = http_request(base_url, method, path, body, req_headers)
    return status, resp_headers, json.loads(raw.decode("utf-8"))


def http_post_raw_json(
    base_url: str,
    path: str,
    body: bytes,
    headers: Optional[Dict[str, str]] = None,
) -> Tuple[int, Dict[str, str], Dict[str, Any]]:
    status, resp_headers, raw = http_request(base_url, "POST", path, body, headers)
    return status, resp_headers, json.loads(raw.decode("utf-8"))


class MockAuthHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        return

    def _send_json(self, status: int, data: Dict[str, Any]) -> None:
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        auth = self.headers.get("Authorization", "")
        if self.path == "/api/auth/teacher/me":
            if auth in ("Bearer teacher-google-token", "Bearer second-teacher-token"):
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "teacher": {
                            "id": "tch_001" if auth == "Bearer teacher-google-token" else "tch_002",
                            "email": "director@school.edu",
                            "name": "Ms. Rivera",
                        },
                    },
                )
                return
            self._send_json(401, {"ok": False, "error": "unauthorized"})
            return

        if self.path == "/api/auth/student/me":
            if auth == "Bearer student-code-token":
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "student": {
                            "id": "stu_042",
                            "displayName": "Jordan M.",
                            "authMethod": "code",
                        },
                    },
                )
                return
            self._send_json(401, {"ok": False, "error": "unauthorized"})
            return

        self._send_json(404, {"ok": False, "error": "not found"})


class OMRServiceTestSuite(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory(prefix="omr-service-test-")
        self.fake_cli_path = os.path.join(self.tmpdir.name, "fake_audiveris.py")
        with open(self.fake_cli_path, "w", encoding="utf-8") as f:
            f.write(FAKE_CLI_SCRIPT)
        os.chmod(
            self.fake_cli_path,
            os.stat(self.fake_cli_path).st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH,
        )
        self.invocations_file = os.path.join(self.tmpdir.name, "invocations.log")
        self._saved_env = {
            "FAKE_OMR_MODE": os.environ.get("FAKE_OMR_MODE"),
            "FAKE_OMR_XML_PATH": os.environ.get("FAKE_OMR_XML_PATH"),
            "FAKE_OMR_INVOCATIONS": os.environ.get("FAKE_OMR_INVOCATIONS"),
        }
        os.environ["FAKE_OMR_MODE"] = "mxl"
        os.environ["FAKE_OMR_XML_PATH"] = DEMO_XML_PATH
        os.environ["FAKE_OMR_INVOCATIONS"] = self.invocations_file

        self._servers: List[Any] = []
        self._threads: List[threading.Thread] = []
        self._inproc_keys: List[str] = []
        self._orig_urlopen: Any = None
        self._use_tcp = _can_use_loopback_sockets()

        if self._use_tcp:
            self.auth_server = ThreadingHTTPServer(("127.0.0.1", 0), MockAuthHandler)
            self._register_server(self.auth_server)
            self.auth_url = f"http://127.0.0.1:{self.auth_server.server_address[1]}"
        else:
            auth_stub = _InProcServerStub()
            self.auth_url = f"http://inproc-auth-{id(self)}"
            _INPROC_TARGETS[self.auth_url] = (MockAuthHandler, auth_stub)
            self._inproc_keys.append(self.auth_url)
            self._install_inproc_auth_urlopen()

    def _install_inproc_auth_urlopen(self) -> None:
        orig_urlopen = urllib.request.urlopen
        self._orig_urlopen = orig_urlopen
        auth_prefix = self.auth_url

        class _InProcHTTPResponse:
            def __init__(self, status: int, body: bytes) -> None:
                self.status = status
                self._body = body

            def read(self) -> bytes:
                return self._body

            def __enter__(self) -> "_InProcHTTPResponse":
                return self

            def __exit__(self, *args: Any) -> None:
                return

        def wrapped_urlopen(req: Any, *args: Any, **kwargs: Any) -> Any:
            url = req.full_url if hasattr(req, "full_url") else str(req)
            if url.startswith(auth_prefix):
                path = url[len(auth_prefix) :] or "/"
                hdrs = dict(req.header_items()) if hasattr(req, "header_items") else {}
                method = req.get_method() if hasattr(req, "get_method") else "GET"
                handler_cls, stub = _INPROC_TARGETS[auth_prefix]
                status, _resp_hdrs, resp_body = _run_inproc_http(
                    handler_cls, stub, method, path, None, hdrs
                )
                if status >= 400:
                    raise urllib.error.HTTPError(
                        url, status, "HTTP Error", _resp_hdrs, io.BytesIO(resp_body)
                    )
                return _InProcHTTPResponse(status, resp_body)
            return orig_urlopen(req, *args, **kwargs)

        urllib.request.urlopen = wrapped_urlopen  # type: ignore[assignment]

    def tearDown(self) -> None:
        if self._orig_urlopen is not None:
            urllib.request.urlopen = self._orig_urlopen  # type: ignore[assignment]
        for key in reversed(self._inproc_keys):
            entry = _INPROC_TARGETS.pop(key, None)
            if entry is not None:
                entry[1].server_close()
        for srv in reversed(self._servers):
            srv.shutdown()
            srv.server_close()
        for t in self._threads:
            t.join(timeout=2.0)
        for k, v in self._saved_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        self.tmpdir.cleanup()

    def _register_server(self, srv: ThreadingHTTPServer) -> None:
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        self._servers.append(srv)
        self._threads.append(t)

    def _start_omr_server(
        self,
        *,
        auth_mode: str = "optional",
        engine_cmd: Optional[List[str]] = None,
        audiveris_bin: Optional[str] = None,
        job_timeout: float = 5.0,
        max_upload_bytes: int = 2 * 1024 * 1024,
        subdir: str = "data",
        preprocess: bool = False,
    ) -> Tuple[Any, str]:
        data_dir = os.path.join(self.tmpdir.name, subdir)
        cfg = omr_server.OMRConfig(
            host="127.0.0.1",
            port=0,
            data_dir=data_dir,
            audiveris_bin=audiveris_bin,
            engine_cmd=engine_cmd,
            job_timeout=job_timeout,
            workers=2,
            max_upload_bytes=max_upload_bytes,
            auth_mode=auth_mode,
            auth_api=self.auth_url,
            cors_origins="*",
            preprocess=preprocess,
        )
        if self._use_tcp:
            srv = omr_server.create_server(cfg)
            self._register_server(srv)
            return srv, f"http://127.0.0.1:{srv.server_address[1]}"
        service = omr_server.OMRService(cfg)
        stub = _InProcServerStub(service)
        key = f"inproc://omr-{id(stub)}"
        _INPROC_TARGETS[key] = (omr_server.OMRRequestHandler, stub)
        self._inproc_keys.append(key)
        return stub, key

    def _poll_job(self, base_url: str, job_id: str, timeout: float = 10.0) -> Dict[str, Any]:
        deadline = time.time() + timeout
        last: Dict[str, Any] = {}
        while time.time() < deadline:
            status, _hdrs, data = http_json(base_url, "GET", f"/api/scan/jobs/{job_id}")
            self.assertEqual(status, 200)
            last = data
            if data["status"] in ("completed", "failed"):
                return data
            time.sleep(0.05)
        self.fail(f"Job {job_id} did not settle in time; last={last}")

    def _invocation_count(self) -> int:
        if not os.path.isfile(self.invocations_file):
            return 0
        with open(self.invocations_file, "r", encoding="utf-8") as f:
            return len([line for line in f if line.strip()])

    def _demo_xml(self) -> str:
        with open(DEMO_XML_PATH, "r", encoding="utf-8") as f:
            return f.read()

    # 1. Health & CORS preflight
    def test_01_health_and_cors(self) -> None:
        _srv, base = self._start_omr_server(engine_cmd=[sys.executable, self.fake_cli_path])

        status, hdrs, data = http_json(base, "GET", "/health")
        self.assertEqual(status, 200)
        self.assertTrue(data["ok"])
        self.assertEqual(data["service"], "rehearsal-omr")
        self.assertEqual(data["engine"], "custom")
        self.assertEqual(data["engineAdapter"], "custom")
        self.assertIn("custom", data["availableEngines"])
        self.assertIsInstance(data["aiVerifyAvailable"], bool)
        self.assertTrue(data["engineAvailable"])
        self.assertIsInstance(data["ocrAvailable"], bool)
        self.assertIn("tessdataDir", data)
        self.assertIsInstance(data["preprocessAvailable"], bool)
        self.assertEqual(data["retentionHours"], 24.0)
        self.assertEqual(data["authMode"], "optional")
        self.assertEqual(data["version"], "1.0.0")
        self.assertIsInstance(data["queueDepth"], int)
        self.assertIsInstance(data["activeJobs"], int)
        self.assertEqual(hdrs.get("Access-Control-Allow-Origin"), "*")

        # OPTIONS preflight
        opt_status, opt_hdrs, _ = http_request(base, "OPTIONS", "/api/scan/jobs")
        self.assertEqual(opt_status, 204)
        self.assertEqual(opt_hdrs.get("Access-Control-Allow-Origin"), "*")
        allow_hdrs = opt_hdrs.get("Access-Control-Allow-Headers", "")
        for required in ("Authorization", "Content-Type", "X-Filename", "X-Instrument", "X-Title"):
            self.assertIn(required, allow_hdrs)

        # Verify find_tessdata_dir detects a directory containing *.traineddata
        tess_dir = os.path.join(self.tmpdir.name, "tessdata")
        os.makedirs(tess_dir, exist_ok=True)
        with open(os.path.join(tess_dir, "eng.traineddata"), "wb") as f:
            f.write(b"FAKE_TESSDATA")
        self.assertEqual(omr_server.find_tessdata_dir(tess_dir), tess_dir)

    # 2. Full async job queue happy path + /original + /raw + isolation before confirm
    def test_02_happy_path_and_unverified_isolation(self) -> None:
        srv, base = self._start_omr_server(engine_cmd=[sys.executable, self.fake_cli_path])
        fake_png = b"\x89PNG\r\n\x1a\nFAKE_SHEET_MUSIC_IMAGE_BYTES_001"
        expected_hash = hashlib.sha256(fake_png).hexdigest()

        body, ctype = build_multipart(
            {"instrument": "Clarinet in Bb", "title": "Ode to Joy - Clarinet"},
            ("file", "ode-clarinet.png", "image/png", fake_png),
        )
        status, _hdrs, created = http_post_raw_json(
            base, "/api/scan/jobs", body, {"Content-Type": ctype}
        )

        self.assertEqual(status, 202)
        self.assertTrue(created["ok"])
        self.assertEqual(created["status"], "queued")
        self.assertFalse(created["cacheHit"])
        self.assertEqual(created["uploadHash"], expected_hash)
        job_id = created["jobId"]

        job = self._poll_job(base, job_id)
        self.assertEqual(job["status"], "completed")
        self.assertFalse(job["cacheHit"])
        self.assertEqual(job["instrument"], "Clarinet in Bb")
        self.assertEqual(job["title"], "Ode to Joy - Clarinet")
        self.assertIsNone(job["error"])
        self.assertIsNone(job["errorCode"])
        self.assertIn("<work-title>Ode to Joy</work-title>", job["rawMusicxml"])
        self.assertEqual(job["originalUrl"], f"/api/scan/jobs/{job_id}/original")
        self.assertEqual(job["rawUrl"], f"/api/scan/jobs/{job_id}/raw")
        self.assertIsNone(job["correctedMxlUrl"])
        self.assertEqual(self._invocation_count(), 1)

        # GET /original returns exact bytes & mime type
        st_orig, hdrs_orig, orig_bytes = http_request(base, "GET", job["originalUrl"])
        self.assertEqual(st_orig, 200)
        self.assertEqual(orig_bytes, fake_png)
        self.assertEqual(hdrs_orig.get("Content-Type"), "image/png")

        # GET /raw returns valid .mxl bytes from subprocess
        st_raw, _hdrs_raw, raw_bytes = http_request(base, "GET", job["rawUrl"])
        self.assertEqual(st_raw, 200)
        extracted = omr_server.extract_musicxml_from_mxl_bytes(raw_bytes)
        self.assertIn("<work-title>Ode to Joy</work-title>", extracted)

        # Unverified scan isolation:
        # 1) corrected.mxl must 404 before confirm
        st_mxl, _h, _b = http_request(base, "GET", f"/api/scan/jobs/{job_id}/corrected.mxl")
        self.assertEqual(st_mxl, 404)

        # 2) /api/scan/library must NOT include unverified job
        st_lib, _h, lib = http_json(base, "GET", "/api/scan/library")
        self.assertEqual(st_lib, 200)
        self.assertEqual(lib["items"], [])

        # 3) /api/scan/cache/<hash> must report hit=false
        st_cache, _h, cache = http_json(base, "GET", f"/api/scan/cache/{expected_hash}")
        self.assertEqual(st_cache, 200)
        self.assertFalse(cache["hit"])

        # Raw binary upload mode with X-Filename header also works
        fake_pdf = b"%PDF-1.4\n%FAKE_BAND_PART_PDF"
        st_bin, _h, raw_bin_resp = http_request(
            base,
            "POST",
            "/api/scan/jobs",
            fake_pdf,
            {
                "Content-Type": "application/pdf",
                "X-Filename": "trumpet-1.pdf",
                "X-Instrument": "Trumpet in Bb",
                "X-Title": "March Trumpet 1",
            },
        )
        self.assertEqual(st_bin, 202)
        bin_created = json.loads(raw_bin_resp.decode("utf-8"))
        bin_job = self._poll_job(base, bin_created["jobId"])
        self.assertEqual(bin_job["status"], "completed")
        self.assertEqual(bin_job["mimeType"], "application/pdf")
        self.assertEqual(bin_job["instrument"], "Trumpet in Bb")

        # Ensure temp dirs were cleaned up and per-job artifacts exist
        jdir = os.path.join(srv.service.jobs_dir, job_id)
        self.assertTrue(os.path.isfile(os.path.join(jdir, "original.png")))
        self.assertTrue(os.path.isfile(os.path.join(jdir, "raw.mxl")))

    # 3. Failure paths: empty output, empty file, corrupt XML, corrupt MXL, zero-note XML,
    #    non-zero exit, subprocess timeout, missing binary, invalid/empty/oversized uploads
    def test_03_failure_paths(self) -> None:
        _srv, base = self._start_omr_server(
            engine_cmd=[sys.executable, self.fake_cli_path],
            job_timeout=1.2,
            max_upload_bytes=1024,
            subdir="data_failures",
        )

        # Invalid/empty/oversized uploads -> 400
        # Empty upload
        st, _h, d = (lambda s, h, b: (s, h, json.loads(b.decode())))(
            *http_request(
                base,
                "POST",
                "/api/scan/jobs",
                b"",
                {"Content-Type": "image/png", "X-Filename": "empty.png"},
            )
        )
        self.assertEqual(st, 400)
        self.assertEqual(d["errorCode"], "EMPTY_UPLOAD")

        # Invalid extension / MIME
        st, _h, d = (lambda s, h, b: (s, h, json.loads(b.decode())))(
            *http_request(
                base,
                "POST",
                "/api/scan/jobs",
                b"hello world",
                {"Content-Type": "text/plain", "X-Filename": "notes.txt"},
            )
        )
        self.assertEqual(st, 400)
        self.assertEqual(d["errorCode"], "INVALID_FILE_TYPE")

        # Oversized upload (> 1024 bytes)
        st, _h, d = (lambda s, h, b: (s, h, json.loads(b.decode())))(
            *http_request(
                base,
                "POST",
                "/api/scan/jobs",
                b"\x89PNG" + (b"x" * 2048),
                {"Content-Type": "image/png", "X-Filename": "huge.png"},
            )
        )
        self.assertEqual(st, 400)
        self.assertEqual(d["errorCode"], "FILE_TOO_LARGE")

        # Engine failure modes over real subprocess boundary
        cases = [
            ("empty_dir", "NO_USABLE_OUTPUT"),
            ("empty_file", "NO_USABLE_OUTPUT"),
            ("corrupt_xml", "NO_USABLE_OUTPUT"),
            ("corrupt_mxl", "NO_USABLE_OUTPUT"),
            ("zero_notes", "NO_USABLE_OUTPUT"),
            ("nonzero_exit", "ENGINE_ERROR"),
            ("timeout", "ENGINE_TIMEOUT"),
        ]
        for idx, (mode, expected_code) in enumerate(cases):
            os.environ["FAKE_OMR_MODE"] = mode
            payload = f"\x89PNG-CASE-{idx}-{mode}".encode("utf-8")
            st, _h, raw = http_request(
                base,
                "POST",
                "/api/scan/jobs",
                payload,
                {"Content-Type": "image/png", "X-Filename": f"case-{idx}.png"},
            )
            self.assertEqual(st, 202, f"upload failed for mode={mode}")
            job_id = json.loads(raw.decode("utf-8"))["jobId"]
            job = self._poll_job(base, job_id, timeout=5.0)
            self.assertEqual(job["status"], "failed", f"expected failed for mode={mode}")
            self.assertEqual(
                job["errorCode"],
                expected_code,
                f"mode={mode} got errorCode={job['errorCode']} expected={expected_code}",
            )
            self.assertTrue(bool(job["error"]), f"missing friendly error message for mode={mode}")
            if mode == "nonzero_exit":
                log_file = os.path.join(_srv.service.jobs_dir, job_id, "engine.log")
                self.assertTrue(os.path.isfile(log_file))
                with open(log_file, "r", encoding="utf-8") as lf:
                    self.assertIn("simulated audiveris failure", lf.read())

        # Missing engine binary -> ENGINE_UNAVAILABLE & health reports engineAvailable=False
        _srv2, base2 = self._start_omr_server(
            engine_cmd=["/nonexistent/path/to/audiveris-missing"],
            audiveris_bin=None,
            subdir="data_missing_bin",
        )
        st_h, _h, health2 = http_json(base2, "GET", "/health")
        self.assertEqual(st_h, 200)
        self.assertFalse(health2["engineAvailable"])

        st, _h, raw = http_request(
            base2,
            "POST",
            "/api/scan/jobs",
            b"\x89PNG-MISSING-BIN",
            {"Content-Type": "image/png", "X-Filename": "missing.png"},
        )
        self.assertEqual(st, 202)
        job_missing = self._poll_job(base2, json.loads(raw.decode("utf-8"))["jobId"])
        self.assertEqual(job_missing["status"], "failed")
        self.assertEqual(job_missing["errorCode"], "ENGINE_UNAVAILABLE")

    # 4, 5, 6, 7, 8: Member auth (teacher & student), save gate, confirm, library, and cacheHit
    def test_04_auth_save_gate_confirm_library_and_cache_hit(self) -> None:
        srv, base = self._start_omr_server(
            auth_mode="optional",
            engine_cmd=[sys.executable, self.fake_cli_path],
            subdir="data_auth_cache",
        )

        # Upload a scan (same bytes will be reused later to test cacheHit)
        scan_bytes = b"\x89PNG\r\n\x1a\nCONCERT_BAND_FLUTE_SCAN_V1"
        scan_hash = hashlib.sha256(scan_bytes).hexdigest()
        body, ctype = build_multipart(
            {"instrument": "Flute", "title": "Ode to Joy (Flute)"},
            ("file", "flute-part.png", "image/png", scan_bytes),
        )
        st, _h, raw = http_request(base, "POST", "/api/scan/jobs", body, {"Content-Type": ctype})
        self.assertEqual(st, 202)
        job_id = json.loads(raw.decode("utf-8"))["jobId"]
        job = self._poll_job(base, job_id)
        self.assertEqual(job["status"], "completed")
        self.assertEqual(self._invocation_count(), 1)

        corrected_xml = self._demo_xml().replace(
            "<work-title>Ode to Joy</work-title>",
            "<work-title>Ode to Joy (Verified)</work-title>",
        )
        resolved_flags = [
            {"measureNumber": 2, "visited": True, "status": "fixed", "reasons": ["Pitch outlier"]},
            {"measureNumber": 4, "visited": True, "status": "confirmed", "reasons": ["Dotted rhythm"]},
        ]

        # Auth check: invalid token -> 401 UNAUTHORIZED
        st_bad_auth, _h, err_bad_auth = http_json(
            base,
            "POST",
            f"/api/scan/jobs/{job_id}/confirm",
            {"correctedXml": corrected_xml, "flaggedLog": resolved_flags},
            headers={"Authorization": "Bearer expired-or-bogus-token"},
        )
        self.assertEqual(st_bad_auth, 401)
        self.assertEqual(err_bad_auth["errorCode"], "UNAUTHORIZED")

        # Save gate check: unresolved flagged measures rejected with 400 UNRESOLVED_FLAGS
        teacher_headers = {"Authorization": "Bearer teacher-google-token"}
        bad_flag_sets = [
            [{"measureNumber": 2, "visited": False, "status": "pending"}],
            [{"measureNumber": 2, "visited": True, "status": "pending"}],
            [{"measureNumber": 2, "visited": False, "status": "confirmed"}],
            [
                {"measureNumber": 2, "visited": True, "status": "fixed"},
                {"measureNumber": 5, "visited": True, "status": "unresolved"},
            ],
        ]
        for bad_flags in bad_flag_sets:
            st_gate, _h, err_gate = http_json(
                base,
                "POST",
                f"/api/scan/jobs/{job_id}/confirm",
                {"correctedXml": corrected_xml, "flaggedLog": bad_flags},
                headers=teacher_headers,
            )
            self.assertEqual(st_gate, 400)
            self.assertEqual(err_gate["errorCode"], "UNRESOLVED_FLAGS")

        # Still unverified after rejected attempts!
        st_lib0, _h, lib0 = http_json(base, "GET", "/api/scan/library", headers=teacher_headers)
        self.assertEqual(st_lib0, 200)
        self.assertEqual(lib0["items"], [])

        # Confirm with teacher token (omitting correctedMxlBase64 -> server packages .mxl)
        confirmed_ts = "2026-11-25T05:00:00Z"
        st_ok, _h, confirmed = http_json(
            base,
            "POST",
            f"/api/scan/jobs/{job_id}/confirm",
            {
                "correctedXml": corrected_xml,
                "title": "Ode to Joy (Verified)",
                "instrument": "Flute",
                "flaggedLog": resolved_flags,
                "confirmedAt": confirmed_ts,
            },
            headers=teacher_headers,
        )
        self.assertEqual(st_ok, 200)
        self.assertTrue(confirmed["ok"])
        self.assertTrue(confirmed["verified"])
        self.assertEqual(confirmed["confirmedAt"], confirmed_ts)
        self.assertEqual(confirmed["uploadHash"], scan_hash)
        self.assertEqual(confirmed["correctedMxlUrl"], f"/api/scan/jobs/{job_id}/corrected.mxl")

        # Verify saved corrected.mxl can be downloaded and unpacked
        st_mxl, hdrs_mxl, mxl_bytes = http_request(base, "GET", confirmed["correctedMxlUrl"])
        self.assertEqual(st_mxl, 200)
        self.assertIn("application/vnd.recordare.musicxml", hdrs_mxl.get("Content-Type", ""))
        unpacked_xml = omr_server.extract_musicxml_from_mxl_bytes(mxl_bytes)
        self.assertIn("<work-title>Ode to Joy (Verified)</work-title>", unpacked_xml)

        # Verify per-job artifact files on disk
        jdir = os.path.join(srv.service.jobs_dir, job_id)
        self.assertTrue(os.path.isfile(os.path.join(jdir, "corrected.mxl")))
        self.assertTrue(os.path.isfile(os.path.join(jdir, "corrected.musicxml")))
        with open(os.path.join(jdir, "flagged-log.json"), "r", encoding="utf-8") as f:
            saved_log = json.load(f)
        self.assertEqual(saved_log["ownerType"], "teacher")
        self.assertEqual(saved_log["ownerId"], "tch_001")
        self.assertEqual(saved_log["confirmedAt"], confirmed_ts)
        self.assertEqual(len(saved_log["flaggedLog"]), 2)

        # Verify GET /api/scan/jobs/<jobId> reflects confirmation
        st_j, _h, job_after = http_json(base, "GET", f"/api/scan/jobs/{job_id}")
        self.assertEqual(st_j, 200)
        self.assertTrue(job_after["verified"])
        self.assertEqual(job_after["confirmedAt"], confirmed_ts)
        self.assertEqual(len(job_after["flaggedLog"]), 2)
        self.assertEqual(job_after["correctedMxlUrl"], f"/api/scan/jobs/{job_id}/corrected.mxl")

        # Verify teacher's /api/scan/library has the verified item
        st_lib_t, _h, lib_t = http_json(base, "GET", "/api/scan/library", headers=teacher_headers)
        self.assertEqual(st_lib_t, 200)
        self.assertEqual(len(lib_t["items"]), 1)
        self.assertEqual(lib_t["items"][0]["jobId"], job_id)
        self.assertEqual(lib_t["items"][0]["ownerType"], "teacher")
        self.assertEqual(lib_t["items"][0]["ownerId"], "tch_001")

        # Verify student token gets its own isolated library (initially empty)
        student_headers = {"Authorization": "Bearer student-code-token"}
        st_lib_s0, _h, lib_s0 = http_json(base, "GET", "/api/scan/library", headers=student_headers)
        self.assertEqual(st_lib_s0, 200)
        self.assertEqual(lib_s0["items"], [])

        # Verify /api/scan/cache/<uploadHash> now hits!
        st_c, _h, cache_hit = http_json(base, "GET", f"/api/scan/cache/{scan_hash}")
        self.assertEqual(st_c, 200)
        self.assertTrue(cache_hit["hit"])
        self.assertEqual(cache_hit["title"], "Ode to Joy (Verified)")
        self.assertEqual(cache_hit["instrument"], "Flute")
        self.assertIn("<work-title>Ode to Joy (Verified)</work-title>", cache_hit["musicxml"])
        self.assertEqual(cache_hit["confirmedAt"], confirmed_ts)

        # Re-upload exact same bytes -> instant cacheHit: true WITHOUT invoking engine!
        invocations_before = self._invocation_count()
        body2, ctype2 = build_multipart(
            {"instrument": "Flute"},
            ("file", "flute-part-again.png", "image/png", scan_bytes),
        )
        st2, _h, raw2 = http_request(base, "POST", "/api/scan/jobs", body2, {"Content-Type": ctype2})
        self.assertEqual(st2, 202)
        created2 = json.loads(raw2.decode("utf-8"))
        self.assertTrue(created2["cacheHit"])
        self.assertEqual(created2["status"], "completed")
        self.assertEqual(created2["uploadHash"], scan_hash)

        # Give worker threads a moment to confirm engine was never called
        time.sleep(0.15)
        self.assertEqual(self._invocation_count(), invocations_before)

        st_j2, _h, job2 = http_json(base, "GET", f"/api/scan/jobs/{created2['jobId']}")
        self.assertEqual(st_j2, 200)
        self.assertTrue(job2["cacheHit"])
        self.assertEqual(job2["status"], "completed")
        self.assertIn("<work-title>Ode to Joy (Verified)</work-title>", job2["correctedMusicxml"])
        self.assertIn("<work-title>Ode to Joy (Verified)</work-title>", job2["rawMusicxml"])

        # Confirm second job using student token AND explicit correctedMxlBase64
        student_xml = self._demo_xml().replace(
            "<work-title>Ode to Joy</work-title>",
            "<work-title>Ode to Joy (Student Copy)</work-title>",
        )
        student_mxl_b64 = base64.b64encode(
            omr_server.package_musicxml_to_mxl(student_xml)
        ).decode("ascii")
        st_s_ok, _h, s_confirmed = http_json(
            base,
            "POST",
            f"/api/scan/jobs/{created2['jobId']}/confirm",
            {
                "correctedXml": student_xml,
                "correctedMxlBase64": student_mxl_b64,
                "title": "Ode to Joy (Student Copy)",
                "instrument": "Flute",
                "flaggedLog": [],
            },
            headers=student_headers,
        )
        self.assertEqual(st_s_ok, 200)
        self.assertTrue(s_confirmed["verified"])

        # Student's library now has 1 verified item; teacher's still has 1
        st_lib_s1, _h, lib_s1 = http_json(base, "GET", "/api/scan/library", headers=student_headers)
        self.assertEqual(st_lib_s1, 200)
        self.assertEqual(len(lib_s1["items"]), 1)
        self.assertEqual(lib_s1["items"][0]["ownerType"], "student")
        self.assertEqual(lib_s1["items"][0]["ownerId"], "stu_042")

        st_lib_t2, _h, lib_t2 = http_json(base, "GET", "/api/scan/library", headers=teacher_headers)
        self.assertEqual(st_lib_t2, 200)
        self.assertEqual(len(lib_t2["items"]), 1)
        self.assertEqual(lib_t2["items"][0]["jobId"], job_id)

        # skipCache=true forces a fresh engine run even when hash is cached
        body3, ctype3 = build_multipart(
            {"instrument": "Flute", "skipCache": "true"},
            ("file", "flute-part-fresh.png", "image/png", scan_bytes),
        )
        st3, _h, raw3 = http_request(base, "POST", "/api/scan/jobs", body3, {"Content-Type": ctype3})
        self.assertEqual(st3, 202)
        created3 = json.loads(raw3.decode("utf-8"))
        self.assertFalse(created3["cacheHit"])
        self.assertEqual(created3["status"], "queued")
        job3 = self._poll_job(base, created3["jobId"])
        self.assertEqual(job3["status"], "completed")
        self.assertEqual(self._invocation_count(), invocations_before + 1)

    def test_04b_hosted_scan_ownership(self) -> None:
        invite_env = patch.dict(os.environ, {"OMR_INVITE_CODE": "test-invite"})
        invite_env.start()
        self.addCleanup(invite_env.stop)
        _srv, base = self._start_omr_server(
            auth_mode="required",
            engine_cmd=[sys.executable, self.fake_cli_path],
            subdir="data_hosted_ownership",
        )
        upload = b"\x89PNG\r\n\x1a\nHOSTED_SCORE"
        headers = {"Content-Type": "image/png", "X-Filename": "score.png"}
        teacher = {"Authorization": "Bearer teacher-google-token"}
        other = {"Authorization": "Bearer second-teacher-token"}
        self.assertEqual(http_request(base, "POST", "/api/scan/jobs", upload, headers)[0], 401)
        self.assertEqual(http_request(base, "POST", "/api/scan/jobs", upload, {**headers, **teacher})[0], 403)
        self.assertEqual(http_request(base, "POST", "/api/scan/jobs", upload, {
            **headers, **teacher, "X-Scan-Invite": "wrong"
        })[0], 403)
        self.assertEqual(http_request(base, "GET", "/api/scan/library")[0], 401)
        status, _, created = http_post_raw_json(
            base, "/api/scan/jobs", upload, {**headers, **teacher, "X-Scan-Invite": "test-invite"}
        )
        self.assertEqual(status, 202)
        job_path = "/api/scan/jobs/" + created["jobId"]
        self.assertEqual(http_request(base, "GET", job_path + "/original", headers=teacher)[2], upload)
        for suffix in ("", "/original", "/raw", "/corrected.mxl", "/pages/1/image", "/pages/1/xml"):
            self.assertEqual(http_request(base, "GET", job_path + suffix)[0], 401)
            self.assertEqual(http_request(base, "GET", job_path + suffix, headers=other)[0], 404)
        for suffix in ("/confirm", "/cancel", "/lyrics-ocr", "/verify-measures"):
            self.assertEqual(http_request(base, "POST", job_path + suffix, b"{}", other)[0], 404)
        cache_path = "/api/scan/cache/" + hashlib.sha256(upload).hexdigest()
        self.assertEqual(http_request(base, "GET", cache_path, headers=teacher)[0], 404)

    # 5. Optional local auth mode + env config parsing
    def test_05_optional_auth_and_env_config(self) -> None:
        _srv, base = self._start_omr_server(
            auth_mode="optional",
            engine_cmd=[sys.executable, self.fake_cli_path],
            subdir="data_optional_auth",
        )
        st, _h, created = http_post_raw_json(
            base,
            "/api/scan/jobs",
            b"\x89PNG-OPTIONAL-AUTH-SCAN",
            {"Content-Type": "image/png", "X-Filename": "opt.png"},
        )
        self.assertEqual(st, 202)
        job = self._poll_job(base, created["jobId"])
        self.assertEqual(job["status"], "completed")

        # Invalid token is rejected even in optional mode
        st_bad, _h, err_bad = http_json(
            base,
            "POST",
            f"/api/scan/jobs/{job['jobId']}/confirm",
            {"correctedXml": self._demo_xml(), "flaggedLog": []},
            headers={"Authorization": "Bearer bogus-token"},
        )
        self.assertEqual(st_bad, 401)
        self.assertEqual(err_bad["errorCode"], "UNAUTHORIZED")

        # Omitting token in optional mode succeeds with local owner
        st_ok, _h, ok_resp = http_json(
            base,
            "POST",
            f"/api/scan/jobs/{job['jobId']}/confirm",
            {"correctedXml": self._demo_xml(), "flaggedLog": []},
        )
        self.assertEqual(st_ok, 200)
        self.assertTrue(ok_resp["verified"])

        st_lib, _h, lib = http_json(base, "GET", "/api/scan/library")
        self.assertEqual(st_lib, 200)
        self.assertEqual(len(lib["items"]), 1)
        self.assertEqual(lib["items"][0]["ownerType"], "local")

        # Verify load_config_from_env respects OMR_ENGINE_CMD and OMR_AUTH_MODE
        prev_cmd = os.environ.get("OMR_ENGINE_CMD")
        prev_mode = os.environ.get("OMR_AUTH_MODE")
        try:
            os.environ["OMR_ENGINE_CMD"] = f"{sys.executable} {self.fake_cli_path}"
            os.environ["OMR_AUTH_MODE"] = "required"
            cfg = omr_server.load_config_from_env()
            self.assertEqual(cfg.auth_mode, "required")
            self.assertEqual(cfg.resolved_engine_cmd(), [sys.executable, self.fake_cli_path])
            self.assertTrue(cfg.engine_available())
        finally:
            if prev_cmd is None:
                os.environ.pop("OMR_ENGINE_CMD", None)
            else:
                os.environ["OMR_ENGINE_CMD"] = prev_cmd
            if prev_mode is None:
                os.environ.pop("OMR_AUTH_MODE", None)
            else:
                os.environ["OMR_AUTH_MODE"] = prev_mode

    # 6. Multi-page streaming progress (0..100), StepMonitoring, dynamic timeout & multi-mvt output
    def test_06_multipage_streaming_progress_and_dynamic_timeout(self) -> None:
        srv, base = self._start_omr_server(
            engine_cmd=[sys.executable, self.fake_cli_path],
            job_timeout=55.0,
            subdir="data_multipage",
        )
        # Dynamic timeout scaling checks
        self.assertEqual(srv.service._effective_timeout(None), 55.0)
        self.assertEqual(srv.service._effective_timeout(1), 55.0)
        self.assertEqual(srv.service._effective_timeout(9), 55.0 + 8 * 45.0)
        self.assertEqual(srv.service._effective_timeout(50), 600.0)

        # Explicit small test timeout (<30s) is NOT scaled up
        small_srv, _ = self._start_omr_server(
            engine_cmd=[sys.executable, self.fake_cli_path],
            job_timeout=0.4,
            subdir="data_small_timeout",
        )
        self.assertEqual(small_srv.service._effective_timeout(9), 0.4)

        # PDF page count detection
        fake_pdf = (
            b"%PDF-1.4\n"
            b"1 0 obj << /Type /Pages /Count 4 >> endobj\n"
            b"2 0 obj << /Type /Page >> endobj\n"
            b"3 0 obj << /Type /Page >> endobj\n"
            b"4 0 obj << /Type /Page >> endobj\n"
            b"5 0 obj << /Type /Page >> endobj\n"
        )
        os.environ["FAKE_OMR_MODE"] = "multipage_stream"
        st, _h, raw = http_request(
            base,
            "POST",
            "/api/scan/jobs",
            fake_pdf,
            {"Content-Type": "application/pdf", "X-Filename": "choir-4page.pdf"},
        )
        self.assertEqual(st, 202)
        job_id = json.loads(raw.decode("utf-8"))["jobId"]

        seen_progress: List[int] = []
        seen_details: List[str] = []
        seen_pages: List[int] = []
        page1_progress: List[int] = []
        deadline = time.time() + 10.0
        final_job: Dict[str, Any] = {}
        while time.time() < deadline:
            st_p, _h, d = http_json(base, "GET", f"/api/scan/jobs/{job_id}")
            self.assertEqual(st_p, 200)
            self.assertIsInstance(d["progress"], int)
            self.assertGreaterEqual(d["progress"], 0)
            self.assertLessEqual(d["progress"], 100)
            if seen_progress:
                self.assertGreaterEqual(d["progress"], seen_progress[-1])
            seen_progress.append(d["progress"])
            if d.get("currentPage") == 1:
                page1_progress.append(d["progress"])
            if d.get("stageDetail"):
                seen_details.append(d["stageDetail"])
            if d.get("currentPage") is not None:
                seen_pages.append(d["currentPage"])
            if d["status"] in ("completed", "failed"):
                final_job = d
                break
            time.sleep(0.03)

        self.assertEqual(final_job.get("status"), "completed")
        self.assertEqual(final_job.get("progress"), 100)
        self.assertEqual(final_job.get("totalPages"), 4)
        self.assertEqual(final_job.get("currentPage"), 4)
        self.assertTrue(
            all(p < 40 for p in page1_progress),
            f"Book stored must not jump page 1 progress to 90%: {page1_progress}",
        )
        self.assertTrue(len(set(seen_progress)) >= 4, f"expected multiple progress ticks, got {seen_progress}")
        self.assertTrue(
            any("Page " in s and " of 4" in s for s in seen_details),
            f"expected multi-page stageDetail, got {seen_details}",
        )
        self.assertTrue(len(set(seen_pages)) >= 2, f"expected multiple currentPage ticks, got {seen_pages}")

        # Multi-movement output selection: prefer input.mxl over input.mvt1.mxl
        with tempfile.TemporaryDirectory(prefix="omr-mvt-") as mvt_dir:
            mvt1 = os.path.join(mvt_dir, "input.mvt1.mxl")
            combined = os.path.join(mvt_dir, "input.mxl")
            with open(mvt1, "wb") as f:
                f.write(omr_server.package_musicxml_to_mxl(self._demo_xml()))
            with open(combined, "wb") as f:
                f.write(omr_server.package_musicxml_to_mxl(self._demo_xml()))
            self.assertEqual(omr_server.find_audiveris_output(mvt_dir, input_stem="input"), combined)

    # 7. Partial invalid sheet recovery via saved .omr + -sheets export
    def test_07_partial_invalid_sheet_omr_recovery(self) -> None:
        _srv, base = self._start_omr_server(
            engine_cmd=[sys.executable, self.fake_cli_path],
            job_timeout=55.0,
            subdir="data_partial_invalid",
        )
        fake_pdf = (
            b"%PDF-1.4\n"
            b"1 0 obj << /Type /Pages /Count 3 >> endobj\n"
            b"2 0 obj << /Type /Page >> endobj\n"
            b"3 0 obj << /Type /Page >> endobj\n"
            b"4 0 obj << /Type /Page >> endobj\n"
        )
        os.environ["FAKE_OMR_MODE"] = "partial_invalid_sheet"
        st, _h, raw = http_request(
            base,
            "POST",
            "/api/scan/jobs",
            fake_pdf,
            {"Content-Type": "application/pdf", "X-Filename": "choir-with-blank-last.pdf"},
        )
        self.assertEqual(st, 202)
        job_id = json.loads(raw.decode("utf-8"))["jobId"]

        job = self._poll_job(base, job_id, timeout=10.0)
        self.assertEqual(job["status"], "completed")
        self.assertEqual(job["progress"], 100)
        self.assertEqual(job["skippedPages"], [3])
        self.assertTrue(bool(job["warning"]))
        self.assertIn("page 3", job["warning"].lower())
        self.assertIn("<work-title>Ode to Joy</work-title>", job["rawMusicxml"])
        # Invoked twice: pass 1 (PDF -> .omr) + pass 2 (.omr -sheets 1 2 -> .mxl)
        self.assertEqual(self._invocation_count(), 2)

    # 8. Vector PDF spoken/expression cue extraction via zlib stream inspection
    def test_08_pdf_spoken_cues_detection(self) -> None:
        _srv, base = self._start_omr_server(
            engine_cmd=[sys.executable, self.fake_cli_path],
            job_timeout=55.0,
            subdir="data_spoken_cues",
        )
        content_stream = (
            b"BT /F1 12 Tf 72 700 Td [(Spok) -15 (en)] TJ "
            b"0 -20 Td (Shout!) Tj "
            b"0 -20 Td (Spoken) Tj ET"
        )
        compressed = zlib.compress(content_stream)
        fake_pdf = (
            b"%PDF-1.4\n"
            b"1 0 obj << /Type /Pages /Count 1 >> endobj\n"
            b"2 0 obj << /Type /Page /Contents 3 0 R >> endobj\n"
            b"3 0 obj << /Filter /FlateDecode /Length "
            + str(len(compressed)).encode("ascii")
            + b" >>\nstream\n"
            + compressed
            + b"\nendstream\nendobj\n"
        )
        pdf_path = os.path.join(self.tmpdir.name, "spoken-cues.pdf")
        with open(pdf_path, "wb") as f:
            f.write(fake_pdf)

        cues = omr_server.extract_pdf_spoken_cues(pdf_path)
        self.assertEqual(cues, [{"text": "spoken", "count": 2}, {"text": "shout", "count": 1}])

        os.environ["FAKE_OMR_MODE"] = "mxl"
        st, _h, raw = http_request(
            base,
            "POST",
            "/api/scan/jobs",
            fake_pdf,
            {"Content-Type": "application/pdf", "X-Filename": "spoken-cues.pdf"},
        )
        self.assertEqual(st, 202)
        job_id = json.loads(raw.decode("utf-8"))["jobId"]

        job = self._poll_job(base, job_id, timeout=10.0)
        self.assertEqual(job["status"], "completed")
        self.assertEqual(
            job["detectedSpokenCues"],
            [{"text": "spoken", "count": 2}, {"text": "shout", "count": 1}],
        )

    # 8b. Engine spoken-cue sidecar (homr_vision) merges with PDF-text cues,
    #     including for notes-only scans; merge helper sums counts by word.
    def test_08b_engine_spoken_sidecar_merges_into_job(self) -> None:
        self.assertEqual(
            omr_server.merge_spoken_cues(
                [{"text": "Spoken", "count": 1}, {"text": "whisper", "count": 1}],
                [{"text": "whisper", "count": 2}],
            ),
            [{"text": "whisper", "count": 3}, {"text": "spoken", "count": 1}],
        )
        _srv, base = self._start_omr_server(
            engine_cmd=[sys.executable, self.fake_cli_path],
            job_timeout=10.0,
            subdir="data_spoken_sidecar",
            preprocess=False,
        )
        content_stream = b"BT /F1 12 Tf 72 700 Td (Spoken) Tj ET"
        compressed = zlib.compress(content_stream)
        pdf_bytes = (
            b"%PDF-1.4\n1 0 obj << /Type /Font >> endobj\n"
            b"2 0 obj << /Type /Pages /Count 1 >> endobj\n"
            b"3 0 obj << /Type /Page /Contents 4 0 R >> endobj\n"
            b"4 0 obj << /Filter /FlateDecode /Length "
            + str(len(compressed)).encode("ascii")
            + b" >>\nstream\n"
            + compressed
            + b"\nendstream\nendobj\n"
        )
        os.environ["FAKE_OMR_MODE"] = "mxl_sidecar"
        body, ctype = build_multipart(
            {"scanMode": "notes-only"},
            ("file", "choir.pdf", "application/pdf", pdf_bytes),
        )
        st, _h, created = http_post_raw_json(base, "/api/scan/jobs", body, {"Content-Type": ctype})
        self.assertEqual(st, 202)
        job = self._poll_job(base, created["jobId"], timeout=10.0)
        self.assertEqual(job["status"], "completed")
        expected = [{"text": "whisper", "count": 2}, {"text": "spoken", "count": 1}]
        self.assertEqual(job["detectedSpokenCues"], expected)
        self.assertEqual(job["pdfTextMeta"]["spokenCues"], expected)

        # Retained lyrics OCR is served for a later lyrics re-match pass.
        st_ocr, _h_ocr, ocr_data = http_json(base, "GET", f"/api/scan/jobs/{created['jobId']}/lyrics-ocr")
        self.assertEqual(st_ocr, 200)
        self.assertEqual(ocr_data["pages"][0]["page"], 1)
        self.assertEqual(ocr_data["pages"][0]["lines"][0]["text"], "Sing on")

        # Pickup hint normalization (preflight "First bar" question).
        self.assertEqual(
            omr_server.normalize_scan_hints({"pickupMode": "pickup"})["pickupMode"], "pickup")
        self.assertEqual(
            omr_server.normalize_scan_hints({"pickupMode": "bogus"})["pickupMode"], "auto")
        self.assertTrue(omr_server.has_custom_scan_hints({"pickupMode": "full"}))

    def test_08b3_lyric_word_i_repairs(self) -> None:
        # The word "I" is easy for OCR to glue, garble or swap; each case below came from a real scan.
        from homr_vision import _split_glued_word, _repair_dot_junk, _straighten_voice_x
        self.assertEqual(_split_glued_word("Iwill"), ["I", "will"])
        self.assertEqual(_split_glued_word("Ice"), ["Ice"])
        self.assertEqual(_split_glued_word("In"), ["In"])
        self.assertEqual(_repair_dot_junk("ỊiỊẠỊẠII"), "I'll")
        self.assertEqual(_repair_dot_junk("WeạỊẠỊiI"), "We'll")
        self.assertIsNone(_repair_dot_junk("Ill"))
        self.assertIsNone(_repair_dot_junk("Gloria"))
        # Neighboring tiles: one saw the "I", the one that won the merge did not.
        from ocr_tiers import _restore_word_i
        tok = lambda text, x, w: {"text": text, "box": [x, 10, w, 40], "hyphen": False}
        words = lambda toks: [t["text"] for t in sorted(toks, key=lambda t: t["box"][0])]
        will = tok("will", 1684, 77)
        self.assertEqual(words(_restore_word_i([will], [tok("Iwill", 1630, 130), will])), ["Iwill"])
        wide = tok("will", 1631, 132)
        self.assertEqual(words(_restore_word_i([wide], [tok("I", 1633, 25), wide])), ["I", "will"])
        self.assertEqual(words(_restore_word_i([tok("I", 1633, 25)], [tok("I", 1633, 25)])), ["I"])
        self.assertEqual(words(_restore_word_i([will], [will])), ["will"])
        # A 16th placed right of the next note goes back in time order.
        a = ET.fromstring("<note><voice>1</voice></note>")
        b = ET.fromstring("<note><voice>1</voice></note>")
        c = ET.fromstring("<note><voice>2</voice></note>")
        out = _straighten_voice_x([(300, 10, a), (200, 12, b), (100, 40, c)])
        self.assertLess(out[0][0], out[1][0])
        self.assertEqual(out[2], (100, 40, c))

    def test_08b4_one_stray_note_does_not_shift_the_line(self) -> None:
        # From a real scan: one bad position used to push every later word over by one note.
        from homr_vision import _beat_positions, _straighten_voice_x
        notes = [ET.fromstring("<note><voice>1</voice></note>") for _ in range(6)]
        out = _straighten_voice_x([(x, 10, n) for x, n in zip([100, 900, 300, 400, 500, 600], notes)])
        self.assertEqual([x for x, _, _ in out], [100, 200, 300, 400, 500, 600])

        # Three staves share a beat (with different divisions); the two good readings win.
        def part(x, divisions):
            return (f"<part><measure><attributes><divisions>{divisions}</divisions></attributes>"
                    f"<note><rest/><duration>{divisions}</duration></note>"
                    f"<note><!--imgpos: {x}, 50--><pitch><step>C</step><octave>4</octave></pitch>"
                    f"<duration>{divisions}</duration></note></measure></part>")
        page = ET.fromstring("<score-partwise>" + part(200, 1) + part(420, 2) + part(204, 4) + "</score-partwise>",
                             ET.XMLParser(target=ET.TreeBuilder(insert_comments=True)))
        self.assertEqual(set(_beat_positions(page).values()), {204})

    def test_08b2_lyrics_find_pages_after_skipped_cover(self) -> None:
        # A cover page with no music leaves partials/page_2.png, page_3.png for
        # music pages 1 and 2; matching lyrics must still find them.
        from homr_vision import _partial_page_image
        folder = os.path.join(self.tmpdir.name, "skipped")
        os.mkdir(folder)
        for n in (2, 3):
            with open(os.path.join(folder, f"page_{n}.png"), "wb") as f:
                f.write(b"png")
        self.assertEqual(_partial_page_image(folder, {"page": 3}, 2, 2).name, "page_3.png")
        self.assertEqual(_partial_page_image(folder, {}, 1, 2).name, "page_2.png")
        self.assertEqual(_partial_page_image(folder, {}, 2, 2).name, "page_3.png")
        self.assertIsNone(_partial_page_image(folder, {"page": 9}, 1, 2))
        self.assertIsNone(_partial_page_image(folder, {}, 1, 3))

    def test_08b5_page_words_are_read_once(self) -> None:
        import homr_vision
        page = os.path.join(self.tmpdir.name, "words_page_1.png")
        reads = []

        def fake_read(img, vision_bin=None):
            reads.append(img)
            img.with_suffix(".ocr.json").write_text("{}")

        original = homr_vision.run_tiered_page_ocr
        homr_vision.run_tiered_page_ocr = fake_read
        try:
            first = homr_vision._read_page_words(page, "0 0.5 0.5 1 0.1", "vision")
            second = homr_vision._read_page_words(page, "0 0.5 0.5 1 0.1", "vision")
        finally:
            homr_vision.run_tiered_page_ocr = original
        self.assertTrue(first.is_file())
        self.assertEqual(first, second)
        self.assertEqual(len(reads), 1)

    def test_08b6_half_found_staff_is_stretched_to_its_system(self) -> None:
        import staff_extend

        class Point:
            def __init__(self, x, y, angle=0.0):
                self.x, self.y, self.angle = x, y, angle

        class Staff:
            symbols = ()
            is_grandstaff = False
            average_unit_size = 10.0

            def __init__(self, grid):
                self.grid = grid
                self.min_x, self.max_x = grid[0].x, grid[-1].x
                self.min_y = min(p.y[0] for p in grid)

        def staff(top, start, stop):
            # The page is crooked: every staff drops 1 for each 10 across.
            return Staff([Point(x, [top + x / 10 + 10 * n for n in range(5)]) for x in range(start, stop + 1, 50)])

        def system():
            return type("System", (), {"staffs": [staff(100, 100, 1000), staff(300, 100, 550), staff(500, 100, 1000)]})()

        original = staff_extend._line_ink
        try:
            staff_extend._line_ink = lambda image, points, unit: 1.0
            printed = system()
            self.assertEqual(staff_extend.extend_short_staffs([printed], None), 1)
            staff_extend._line_ink = lambda image, points, unit: 0.0
            blank = system()
            self.assertEqual(staff_extend.extend_short_staffs([blank], None), 0)
        finally:
            staff_extend._line_ink = original
        self.assertEqual(printed.staffs[1].max_x, 1000)
        self.assertAlmostEqual(printed.staffs[1].grid[-1].y[0], 400)
        self.assertEqual(blank.staffs[1].max_x, 550)

    def test_08b7_systems_without_a_joining_line_are_split(self) -> None:
        import system_split

        def system(*staffs):
            row = type("System", (), {"__init__": lambda self, staffs, _: setattr(self, "staffs", staffs)})
            return row(list(staffs), [])

        original = system_split._longest_break
        try:
            # Staves are plain numbers here; the "break" between two is how far apart they are.
            system_split._longest_break = lambda upper, lower, image: lower - upper
            joined = [system(0, 1, 21, 22)]
            self.assertEqual(system_split.split_joined_systems(joined, None), 1)
            self.assertEqual([row.staffs for row in joined], [[0, 1], [21, 22]])
            worn = [system(0, 1, 6), system(10, 11)]
            self.assertEqual(system_split.split_joined_systems(worn, None), 0)
            self.assertEqual([row.staffs for row in worn], [[0, 1, 6], [10, 11]])
            # No line can be seen anywhere on this page, so nothing is known.
            faint = [system(0, 20, 40)]
            self.assertEqual(system_split.split_joined_systems(faint, None), 0)
        finally:
            system_split._longest_break = original

    @unittest.skipUnless(importlib.util.find_spec("numpy"), "needs the music reader's Python")
    def test_08b8_joining_line_and_paper_color_on_drawn_pages(self) -> None:
        import numpy as np
        from paper_color import whiten_paper
        from system_split import _longest_break

        def staff(top):
            point = type("Point", (), {"x": 50.0, "y": [top + 10.0 * n for n in range(5)]})()
            return type("Staff", (), {"grid": [point], "average_unit_size": 10.0})()

        page = np.full((600, 400), 250, np.uint8)
        page[100:300, 50:52] = 20   # the line stops at 300, long before the staff at 500
        self.assertLessEqual(_longest_break(staff(100), staff(250), page), 2)
        self.assertGreaterEqual(_longest_break(staff(250), staff(500), page), 15)
        shifted = staff(250)
        shifted.grid[0].x = 200.0   # its left end was missed, but the line above it is still there
        self.assertLessEqual(_longest_break(staff(100), shifted, page), 2)

        blue = np.full((400, 400, 3), (254, 243, 143), np.uint8)
        blue[100:110] = 20
        white = whiten_paper(blue)
        self.assertGreater(white[0, 0].min(), 240)
        self.assertLess(white[105, 0].max(), 40)
        self.assertIsNone(whiten_paper(np.full((400, 400, 3), 250, np.uint8)))
        cream = np.full((400, 400, 3), (215, 235, 245), np.uint8)
        self.assertIsNone(whiten_paper(cream))
        # White paper on a big blue desk: the desk is not the paper.
        desk = np.full((400, 400, 3), 250, np.uint8)
        desk[:, 170:] = (200, 90, 30)
        self.assertIsNone(whiten_paper(desk))

    def test_08b9_garbled_scans_are_read_from_the_picture_first(self) -> None:
        import ocr_tiers
        order = []
        kept = ocr_tiers.has_garbled_text, ocr_tiers.extract_pdf_page_ocr
        ocr_tiers.extract_pdf_page_ocr = lambda *args: order.append("hidden text") or True
        missing = os.path.join(self.tmpdir.name, "no_such_page.png")
        try:
            ocr_tiers.has_garbled_text = lambda *args: True
            real = ocr_tiers.run_tiered_page_ocr

            def spy(img, pdf=None, *args):
                order.append("picture")
                return False
            ocr_tiers.run_tiered_page_ocr = spy
            self.assertTrue(real(missing, "scan.pdf"))
            self.assertEqual(order, ["picture", "hidden text"])
            order.clear()
            ocr_tiers.has_garbled_text = lambda *args: False
            self.assertTrue(real(missing, "typeset.pdf"))
            self.assertEqual(order, ["hidden text"])
        finally:
            ocr_tiers.run_tiered_page_ocr = real
            ocr_tiers.has_garbled_text, ocr_tiers.extract_pdf_page_ocr = kept

    def test_08c_second_lyrics_pass_after_deleted_bar(self) -> None:
        from homr_vision import rematch_lyrics

        def note(x, duration=4):
            return (
                f"<note><!--imgpos: {x}, 200--><pitch><step>C</step><octave>4</octave></pitch>"
                f"<duration>{duration}</duration><voice>1</voice></note>"
            )

        def score(bars):
            return '<score-partwise><part id="P1">' + bars + "</part></score-partwise>"

        original = score(
            '<measure number="1">' + note(180) + note(280) + '</measure>'
            '<measure number="2">' + note(560) + note(660) + '</measure>'
        )
        corrected = score('<measure number="1">' + note(560, 6) + note(660, 2) + '</measure>')
        tokens = [
            {"text": text, "box": [x - 16, 228, 32, 12], "hyphen": False}
            for text, x in (("Old", 180), ("bar", 280), ("Sing", 560), ("on", 660))
        ]
        geometry = {
            "partIds": ["P1"], "partMaps": [{"0": 0}], "measureCounts": [2],
            "sourcePages": [{"xml": original, "staffs": "1 0.1 0.2 0.8 0.04"}],
            "pages": [{"page": 1, "width": 1000, "height": 1000,
                       "lines": [{"text": "Old bar Sing on", "tokens": tokens}]}],
        }
        result, added = rematch_lyrics(corrected, geometry, self.tmpdir.name, None, {}, [[1]])
        notes = ET.fromstring(result).findall("part/measure/note")
        self.assertEqual(added, 2)
        self.assertEqual([n.findtext("lyric/text") for n in notes], ["Sing", "on"])
        self.assertEqual([n.findtext("duration") for n in notes], ["6", "2"])
        self.assertEqual(rematch_lyrics(result, geometry, self.tmpdir.name, None, {}, [[1]])[1], 0)

    def test_08d_match_stacked_lyrics_after_correcting_pitch(self) -> None:
        from homr_vision import rematch_lyrics

        def note(x, y=200, pitch="C", lyric=""):
            return (
                f"<note><!--imgpos: {x}, {y}--><pitch><step>{pitch}</step><octave>4</octave></pitch>"
                f"<duration>4</duration><voice>1</voice>{lyric}</note>"
            )

        def score(notes):
            return f'<score-partwise><part id="P1"><measure number="1">{notes}</measure></part></score-partwise>'

        def line(y, *words):
            return {
                "text": " ".join(word for word, _ in words),
                "tokens": [
                    {"text": word, "box": [x - 8, y, 16, 12], "hyphen": False}
                    for word, x in words
                ],
            }

        original = score(note(240, y=258) + note(350) + note(460))
        manual = '<lyric number="2"><syllabic>single</syllabic><text>on</text></lyric>'
        corrected = score(note(240, pitch="D") + note(350, lyric=manual) + note(460))
        geometry = {
            "partIds": ["P1"], "partMaps": [{"0": 0}], "measureCounts": [1],
            "sourcePages": [{"xml": original, "staffs": "1 0.5 0.2 0.8 0.04"}],
            "pages": [{
                "page": 1, "width": 1000, "height": 1000,
                "lines": [
                    line(225, ("Rest", 240), ("now", 720)),
                    line(247, ("Sing", 240), ("it", 350), ("i", 460)),
                    line(289, ("Copyright", 240), ("2025", 350), ("Publisher", 460)),
                ],
            }],
        }
        result, added = rematch_lyrics(corrected, geometry, self.tmpdir.name, None, {})
        notes = ET.fromstring(result).findall("part/measure/note")
        self.assertEqual(added, 3)
        self.assertEqual(notes[0].findtext("pitch/step"), "D")
        self.assertEqual(
            [{lyric.get("number"): lyric.findtext("text") for lyric in n.findall("lyric")} for n in notes],
            [{"1": "Rest", "2": "Sing"}, {"2": "on"}, {"2": "i"}],
        )

    def test_08e_match_lyrics_emits_begin_middle_end_syllabic(self) -> None:
        from homr_vision import rematch_lyrics

        def note(x, y=200):
            return (
                f"<note><!--imgpos: {x}, {y}--><pitch><step>C</step><octave>4</octave></pitch>"
                f"<duration>1</duration><voice>1</voice></note>"
            )

        score = '<score-partwise><part id="P1"><measure number="1">' + "".join(
            note(x) for x in (200, 300, 400, 500)
        ) + "</measure></part></score-partwise>"
        geometry = {
            "partIds": ["P1"], "partMaps": [{"0": 0}], "measureCounts": [1],
            "sourcePages": [{"xml": score, "staffs": "1 0.5 0.2 0.8 0.04"}],
            "pages": [{
                "page": 1, "width": 1000, "height": 1000,
                "lines": [{
                    "text": "Hal- le- lu- jah",
                    "tokens": [
                        {"text": "Hal", "box": [192, 247, 16, 12], "hyphen": True},
                        {"text": "le", "box": [292, 247, 16, 12], "hyphen": True},
                        {"text": "lu", "box": [392, 247, 16, 12], "hyphen": True},
                        {"text": "jah", "box": [492, 247, 16, 12], "hyphen": False},
                    ],
                }],
            }],
        }
        result, added = rematch_lyrics(score, geometry, self.tmpdir.name, None, {})
        self.assertEqual(added, 4)
        notes = ET.fromstring(result).findall("part/measure/note")
        self.assertEqual(
            [(n.findtext("lyric/syllabic"), n.findtext("lyric/text")) for n in notes],
            [("begin", "Hal"), ("middle", "le"), ("middle", "lu"), ("end", "jah")],
        )

    def test_08i_clap_names_are_not_lyrics_and_flag_a_missing_staff(self) -> None:
        from body_percussion import find_clap_labels, is_clap_label
        from server import merge_spoken_cues

        for text in ("Hand claps", "Optional hand claps", "stomp and clap", "Body percussion"):
            self.assertTrue(is_clap_label(text.casefold().split()), text)
        for text in ("clap your hands", "clap clap clap", "hands and feet", "body", "foot"):
            self.assertFalse(is_clap_label(text.split()), text)

        def line(x, y, *words):
            return {"tokens": [{"text": w, "box": [x + 70 * i, y, 60, 20]} for i, w in enumerate(words)]}

        def found(*lines):
            rows = [{"x0": 200, "x1": 2000, "top": y, "bottom": y + 40, "y": y + 20, "height": 40} for y in (300, 700)]
            return [(c["text"], c["missingStaff"]) for c in find_clap_labels(lines, rows)]

        self.assertEqual(found(line(300, 550, "Hand", "claps")), [("hand claps", True)])   # its staff should be here
        self.assertEqual(found(line(300, 660, "Hand", "claps")), [("hand claps", False)])  # right above a staff
        self.assertEqual(found(line(20, 520, "Clap")), [("clap", True)])                   # in the margin, no staff beside it
        self.assertEqual(found(line(20, 310, "Clap")), [("clap", False)])
        self.assertEqual(found(line(900, 360, "clap"), line(300, 360, "clap", "your", "hands")), [])  # sung

        for lyric in ("Come and clap hands with me now stomp feet with me", "Stomp and clap stomp and clap all day"):
            tokens, x = [], 300
            for i, word in enumerate(lyric.split()):
                tokens.append({"text": word, "box": [x, 360, 60, 20]})
                x += 80 if i % 3 else 110   # some words sit close together, some far apart
            self.assertEqual(found({"tokens": tokens}), [], lyric)

        clap = {"text": "hand claps", "count": 1, "kind": "percussion", "missingPages": [3]}
        merged = merge_spoken_cues([{"text": "claps", "count": 2}, {"text": "hand claps", "count": 1}], [clap])
        self.assertEqual(merged, [{"text": "claps", "count": 2}, dict(clap, count=2)])

    def test_08h_copyright_just_under_a_piano_staff_is_not_lyrics(self) -> None:
        from homr_vision import lyric_lines

        def line(y, text):
            return {"text": text, "tokens": [{"text": w, "box": [100 + 60 * i, y, 40, 12]} for i, w in enumerate(text.split())]}

        # A piano's two staves are one tall staff (y is its middle), so the notice is close to it for its height.
        staffs = [{"x": 500, "y": 600, "height": 24}, {"x": 500, "y": 840, "height": 74}]
        lines = [
            line(640, "Oh hush thee my dove"), line(895, "Copyright by Boosey Hawkes Inc"),
            line(912, "Copyright for all countries All rights reserved"),
            line(930, "IMPORTANT NOTICE The unauthorized copying of the whole or any part"),
        ]
        self.assertEqual([kept["text"] for kept in lyric_lines(lines, staffs)], ["Oh hush thee my dove"])
        # A lone © among the words under the last staff is a misread letter, not a footer.
        words = [line(240, "al © met"), line(262, "sec ond verse")]
        self.assertEqual(lyric_lines(words, [{"x": 500, "y": 200, "height": 40}]), words)

    def test_08f_ignore_next_staff_noise_and_stray_copyright_glyph(self) -> None:
        from homr_vision import rematch_lyrics

        def note(x, y):
            return (
                f"<note><!--imgpos: {x}, {y}--><pitch><step>C</step><octave>4</octave></pitch>"
                f"<duration>4</duration><voice>1</voice></note>"
            )

        def part(part_id, y):
            notes = "".join(note(x, y) for x in (240, 350, 460))
            return f'<part id="{part_id}"><measure number="1">{notes}</measure></part>'

        def line(y, *words):
            return {
                "text": " ".join(word for word, _ in words),
                "tokens": [
                    {"text": word, "box": [x - 8, y, 16, 12], "hyphen": False}
                    for word, x in words
                ],
            }

        score = f'<score-partwise>{part("P1", 200)}{part("P2", 310)}</score-partwise>'
        geometry = {
            "partIds": ["P1", "P2"], "partMaps": [{"0": 0, "1": 1}], "measureCounts": [1],
            "sourcePages": [{"xml": score, "staffs": "1 0.5 0.2 0.8 0.04\n2 0.5 0.31 0.8 0.04"}],
            "pages": [{
                "page": 1, "width": 1000, "height": 1000,
                "lines": [
                    line(240, ("al", 240), ("©", 350), ("met", 460)),
                    line(292, ("eee", 240), ("ooo", 350), ("AAA", 460)),
                    line(306, ("foo", 240), ("bar", 350), ("baz", 460)),
                    line(390, ("©", 240), ("Publisher", 350)),
                ],
            }],
        }
        result, added = rematch_lyrics(score, geometry, self.tmpdir.name, None, {})
        parts = ET.fromstring(result).findall("part")
        self.assertEqual(added, 2)
        self.assertEqual(
            [[lyric.findtext("text") for lyric in n.findall("lyric")] for n in parts[0].findall("measure/note")],
            [["al"], [], ["met"]],
        )
        self.assertEqual(
            [[lyric.findtext("text") for lyric in n.findall("lyric")] for n in parts[1].findall("measure/note")],
            [[], [], []],
        )

    def test_08g_a_word_that_is_not_close_to_a_note_stays_blank(self) -> None:
        from homr_vision import match_lyric_row, rematch_lyrics

        def note_el(x, tied_stop=False):
            tie = '<tie type="stop"/>' if tied_stop else ""
            return ET.fromstring(
                f"<note><pitch><step>C</step><octave>4</octave></pitch>{tie}</note>"
            )

        def xml_note(x, tied_stop=False):
            tie = '<tie type="stop"/>' if tied_stop else ""
            return (
                f"<note><!--imgpos: {x}, 200--><pitch><step>C</step><octave>4</octave></pitch>"
                f"<duration>4</duration><voice>1</voice>{tie}</note>"
            )

        def run_score(notes_xml, words):
            score = f'<score-partwise><part id="P1"><measure number="1">{notes_xml}</measure></part></score-partwise>'
            tokens = [
                {"text": w, "box": [x - 16, 232, 32, 12], "hyphen": hy}
                for w, x, hy in words
            ]
            geometry = {
                "partIds": ["P1"], "partMaps": [{"0": 0}], "measureCounts": [1],
                "sourcePages": [{"xml": score, "staffs": "1 0.5 0.2 0.8 0.04"}],
                "pages": [{
                    "page": 1, "width": 1000, "height": 1000,
                    "lines": [{"text": " ".join(w for w, _, _ in words), "tokens": tokens}],
                }],
            }
            res, _ = rematch_lyrics(score, geometry, self.tmpdir.name, None, {})
            return [
                (n.findtext("lyric/text"), n.findtext("lyric/syllabic"))
                for n in ET.fromstring(res).findall("part/measure/note")
            ]

        # At width=1000, scale=0.4 -> tol = 32*0.32 + 38*0.4 = 25.44px, and a word may be 0.7 of that away.
        # (a) A middle syllable between two notes is not guessed onto the free one
        self.assertEqual(
            run_score(
                xml_note(200) + xml_note(310) + xml_note(440),
                [("bliss", 200, True), ("ful", 358, True), ("ly", 440, False)],
            ),
            [("bliss", "begin"), (None, None), ("ly", "end")],
        )

        # (b) A tied-over note never takes a syllable, even the one right under it
        self.assertEqual(
            run_score(
                xml_note(200) + xml_note(300) + xml_note(355, tied_stop=True) + xml_note(460),
                [("bliss", 200, True), ("ful", 355, True), ("ly", 460, False)],
            ),
            [("bliss", "begin"), (None, None), (None, None), ("ly", "end")],
        )

        # (c) Melisma (0 words in gap) stays blank
        self.assertEqual(
            run_score(
                xml_note(200) + xml_note(300) + xml_note(400) + xml_note(500),
                [("Sing", 200, False), ("on", 500, False)],
            ),
            [("Sing", "single"), (None, None), (None, None), ("on", "single")],
        )

        # (d) A far word stays unmatched
        n1, n2, n3 = note_el(200), note_el(310), note_el(500)
        res_far = match_lyric_row(
            [(40, 200, 25.0, "bliss", True), (40, 400, 25.0, "ful", True), (40, 500, 25.0, "ly", False)],
            [(200, n1), (310, n2), (500, n3)],
        )
        self.assertEqual([w for _, w, _ in res_far], ["bliss", "ly"])

        # (e) Single anchor does NOT extrapolate outside anchors
        s1, s2 = note_el(200), note_el(240)
        res_single = match_lyric_row(
            [(40, 200, 25.0, "Sing", False), (40, 280, 25.0, "out", False)],
            [(200, s1), (240, s2)],
        )
        self.assertEqual([w for _, w, _ in res_single], ["Sing"])

        # (f) Just inside the limit is kept, just outside is left blank
        for off, want in ((17, ["Sing", "la", "on"]), (18, ["Sing", "on"])):
            res_near = match_lyric_row(
                [(40, 200, 25.0, "Sing", False), (40, 300 + off, 25.0, "la", False), (40, 500, 25.0, "on", False)],
                [(200, note_el(200)), (300, note_el(300)), (390, note_el(390)), (500, note_el(500))],
            )
            self.assertEqual([w for _, w, _ in res_near], want)

    def test_08h_two_voice_staff_above_and_below_lyrics(self) -> None:
        from pathlib import Path
        from homr_vision import add_lyrics
        import xml.etree.ElementTree as ET

        page_xml = (
            '<?xml version="1.0" encoding="utf-8"?>'
            '<score-partwise version="4.0">'
            '<part-list><score-part id="P1"><part-name>S.A.</part-name>'
            '<score-instrument id="P1-I1"><instrument-sound>voice</instrument-sound></score-instrument>'
            '</score-part></part-list>'
            '<part id="P1"><measure number="1">'
            '<note><!-- imgpos: 300, 300 --><pitch><step>G</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>'
            '<note><!-- imgpos: 700, 300 --><pitch><step>F</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type><staff>1</staff></note>'
            '<backup><duration>16</duration></backup>'
            '<note><!-- imgpos: 300, 320 --><pitch><step>D</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>'
            '<note><!-- imgpos: 700, 320 --><pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><voice>2</voice><type>half</type><staff>1</staff></note>'
            '</measure></part></score-partwise>'
        )
        ocr = {
            "width": 2500,
            "height": 3300,
            "lines": [
                {"text": "a tempo", "tokens": [
                    {"text": "a", "box": [240, 210, 25, 22], "hyphen": False},
                    {"text": "tempo", "box": [275, 210, 75, 22], "hyphen": False},
                ]},
                {"text": "Loo loo", "tokens": [
                    {"text": "Loo", "box": [280, 240, 50, 24], "hyphen": False},
                    {"text": "loo", "box": [680, 240, 50, 24], "hyphen": False},
                ]},
                {"text": "Mu- sic", "tokens": [
                    {"text": "Mu", "box": [280, 390, 45, 24], "hyphen": True},
                    {"text": "sic", "box": [680, 390, 45, 24], "hyphen": False},
                ]},
            ],
        }
        with tempfile.TemporaryDirectory() as tmp:
            td = Path(tmp)
            score_path = td / "score.musicxml"
            score_path.write_text(page_xml, encoding="utf-8")
            img_path = td / "page_1.png"
            img_path.with_suffix(".ocr.json").write_text(json.dumps(ocr), encoding="utf-8")
            img_path.with_suffix(".txt").write_text("0 0.2 0.095 0.6 0.018\n", encoding="utf-8")
            parser = ET.XMLParser(target=ET.TreeBuilder(insert_comments=True))
            page_el = ET.fromstring(page_xml, parser=parser)
            add_lyrics(score_path, [(img_path, page_el)])
            out = ET.fromstring(score_path.read_text(encoding="utf-8"))
            v1_lyrics = [n.findtext("lyric/text") for n in out.findall("part/measure/note") if n.findtext("voice") == "1"]
            v2_lyrics = [n.findtext("lyric/text") for n in out.findall("part/measure/note") if n.findtext("voice") == "2"]
            v1_places = [n.find("lyric").get("placement") for n in out.findall("part/measure/note") if n.findtext("voice") == "1"]
            v2_places = [n.find("lyric").get("placement") for n in out.findall("part/measure/note") if n.findtext("voice") == "2"]
            self.assertEqual(v1_lyrics, ["Loo", "loo"])
            self.assertEqual(v2_lyrics, ["Mu", "sic"])
            self.assertEqual(v1_places, ["above", "above"])
            self.assertEqual(v2_places, ["below", "below"])

        # Even if OMR labels the lower notes voice 1 and the higher notes voice 2, pitch ranking keeps above/below right.
        swapped_xml = page_xml.replace("<voice>1</voice>", "<voice>TMP</voice>").replace("<voice>2</voice>", "<voice>1</voice>").replace("<voice>TMP</voice>", "<voice>2</voice>")
        with tempfile.TemporaryDirectory() as tmp:
            td = Path(tmp)
            score_path = td / "score.musicxml"
            score_path.write_text(swapped_xml, encoding="utf-8")
            img_path = td / "page_1.png"
            img_path.with_suffix(".ocr.json").write_text(json.dumps(ocr), encoding="utf-8")
            img_path.with_suffix(".txt").write_text("0 0.2 0.095 0.6 0.018\n", encoding="utf-8")
            parser = ET.XMLParser(target=ET.TreeBuilder(insert_comments=True))
            page_el = ET.fromstring(swapped_xml, parser=parser)
            add_lyrics(score_path, [(img_path, page_el)])
            out = ET.fromstring(score_path.read_text(encoding="utf-8"))
            high_lyrics = [n.findtext("lyric/text") for n in out.findall("part/measure/note") if n.findtext("voice") == "2"]
            low_lyrics = [n.findtext("lyric/text") for n in out.findall("part/measure/note") if n.findtext("voice") == "1"]
            self.assertEqual(high_lyrics, ["Loo", "loo"])
            self.assertEqual(low_lyrics, ["Mu", "sic"])

    def _hymn_verses(self, lines, marks=(), alto_xs=(), above=(), systems=1):
        """Words as {(voice, x, system): {verse: word}} for a treble staff with a bass staff below it."""
        from homr_vision import rematch_lyrics

        xs = (300, 400, 500, 600, 700, 800)

        def note(x, y, voice):
            return (f"<note><!--imgpos: {x}, {y}--><pitch><step>{'C' if voice == 1 else 'A'}</step><octave>{5 if voice == 1 else 3}</octave>"
                    f"</pitch><duration>4</duration><voice>{voice}</voice></note>")

        treble = bass = ""
        for system in range(systems):
            top = 200 + 400 * system
            alto, beat = "<backup><duration>24</duration></backup>" if alto_xs else "", 0
            for x in alto_xs:
                alto += f"<forward><duration>{(x - 300) // 25 - beat}</duration></forward>{note(x, top + 5, 2)}"
                beat = (x - 300) // 25 + 4
            treble += f'<measure number="{system + 1}">{"".join(note(x, top, 1) for x in xs)}{alto}</measure>'
            bass += f'<measure number="{system + 1}">{"".join(note(x, top + 220, 1) for x in xs)}</measure>'
        score = f'<score-partwise><part id="P1">{treble}</part><part id="P2">{bass}</part></score-partwise>'

        def line(y, words):
            return {"text": " ".join(w for w, _ in words), "tokens": [
                {"text": w, "box": [x - 16, y - 6, 32, 12], "hyphen": False} for w, x in words]}

        geometry = {
            "partIds": ["P1", "P2"], "partMaps": [{"0": 0, "1": 1}], "measureCounts": [systems],
            "sourcePages": [{"xml": score, "staffs": "\n".join(
                f"{i} 0.5 {y / 1000} 0.8 0.04" for i, y in enumerate(
                    y for system in range(systems) for y in (200 + 400 * system, 420 + 400 * system)))}],
            "pages": [{
                "page": 1, "width": 1000, "height": 1000,
                "lines": [line(y, words) for y, words in [*above, *lines]],
                "verseNumbers": [{"number": n, "box": [x - 4, y - 6, 8, 12]} for n, x, y in marks],
            }],
        }
        result, _ = rematch_lyrics(score, geometry, self.tmpdir.name, None, {})
        out = {}
        for system, bar in enumerate(ET.fromstring(result).find("part").findall("measure")):
            seen = {"1": iter(xs), "2": iter(alto_xs)}
            for n in bar.findall("note"):
                voice = n.findtext("voice")
                words = {lyric.get("number"): lyric.findtext("text") for lyric in n.findall("lyric")}
                x = next(seen[voice])
                if words:
                    out[int(voice), x, system] = words
        return out

    @staticmethod
    def _verse(name, xs=(300, 400, 500, 600, 700, 800)):
        return [(name + "abcdef"[i], x) for i, x in enumerate(xs)]

    def test_08i_verses_stay_whole_when_the_altos_split_for_one_beat(self) -> None:
        verses = [(240 + 24 * i, self._verse(name)) for i, name in enumerate(("one", "two", "red"))]
        words = self._hymn_verses(verses, alto_xs=(500,))
        self.assertEqual(sorted(words), [(1, x, 0) for x in (300, 400, 500, 600, 700, 800)])
        self.assertEqual(words[1, 300, 0], {"1": "onea", "2": "twoa", "3": "reda"})
        # A Bible verse printed above the staff is not the sopranos' own words.
        titled = self._hymn_verses(verses, alto_xs=(500,), above=[(150, self._verse("psalm"))])
        self.assertEqual(titled, words)

    def test_08j_fifth_and_sixth_verses_reach_down_to_the_next_staff(self) -> None:
        verses = [(238 + 23 * i, self._verse(name)) for i, name in enumerate(("one", "two", "red", "four", "five", "six"))]
        self.assertEqual(self._hymn_verses(verses)[1, 800, 0], {
            "1": "onef", "2": "twof", "3": "redf", "4": "fourf", "5": "fivef", "6": "sixf"})

    def test_08jj_chord_names_over_the_piano_are_not_lyrics(self) -> None:
        from verse_rows import without_chords

        with open(os.path.join(ROOT, "tests", "chord-names.json"), encoding="utf-8") as file:
            cases = json.load(file)
        for case in cases:   # tests/lyric-chords-test.mjs checks the browser scanner with the same lines
            row = [(0, 0, 0, word) for word in case["line"].split()]
            self.assertEqual(" ".join(hit[3] for hit in without_chords(row)), case["sung"], case["line"])

    def test_08k_printed_verse_numbers_win_and_carry_to_the_next_line(self) -> None:
        lines = [(240, self._verse("red")), (264, self._verse("four")), (640, self._verse("ruby")), (664, self._verse("fort"))]
        words = self._hymn_verses(lines, marks=[(3, 270, 240), (4, 270, 264)], systems=2)
        self.assertEqual(words[1, 300, 0], {"3": "reda", "4": "foura"})
        self.assertEqual(words[1, 300, 1], {"3": "rubya", "4": "forta"})
        # A misread number falls back to counting the lines.
        words = self._hymn_verses(lines, marks=[(4, 270, 240), (3, 270, 264)], systems=2)
        self.assertEqual(words[1, 300, 0], {"1": "reda", "2": "foura"})

    def test_08l_unread_verse_chorus_and_echo_words_keep_their_numbers(self) -> None:
        full = [(240 + 24 * i, self._verse(name)) for i, name in enumerate(("one", "two", "red"))]
        # Verse 2 could not be read on the second line: verse 3 stays verse 3.
        words = self._hymn_verses([*full, (640, self._verse("ones")), (688, self._verse("reds"))], systems=2)
        self.assertEqual(words[1, 300, 1], {"1": "onesa", "3": "redsa"})
        # One line after three verses is the chorus, kept with verse 1.
        words = self._hymn_verses([*full, (664, self._verse("joy"))], systems=2)
        self.assertEqual(words[1, 300, 1], {"1": "joya"})
        # A chorus that starts partway along the line, level with verse 2.
        half = [(y, line[:3]) for y, line in full]
        half[1] = (half[1][0], full[1][1])
        words = self._hymn_verses(half)
        self.assertEqual((words[1, 500, 0]["2"], words[1, 600, 0]), ("twoc", {"1": "twod"}))
        # Echo words for the altos are not verse 2.
        words = self._hymn_verses([(240, self._verse("oh", (300, 400))), (264, self._verse("echo", (550, 650)))], alto_xs=(550, 650))
        self.assertEqual((words[1, 300, 0], words[2, 550, 0]), ({"1": "oha"}, {"1": "echoa"}))

    # 9. Vector PDF text metadata, EngineAdapter abstraction & per-page adaptive retry
    def test_09_pdf_text_metadata_engine_adapter_and_adaptive_retry(self) -> None:
        # 1) EngineAdapter abstraction
        aud = omr_server.build_engine_adapter(
            omr_server.OMRConfig(audiveris_bin="/usr/bin/true", engine_cmd=None)
        )
        self.assertIsInstance(aud, omr_server.AudiverisAdapter)
        self.assertEqual(aud.name, "audiveris")
        self.assertIn("-transcribe", aud.build_command("/tmp/in.pdf", "/tmp/out"))
        self.assertIsNotNone(aud.build_export_sheets_command("/tmp/in.omr", [1, 2], "/tmp/out"))

        cust = omr_server.build_engine_adapter(
            omr_server.OMRConfig(engine_cmd=[sys.executable, self.fake_cli_path])
        )
        self.assertIsInstance(cust, omr_server.CustomCmdAdapter)
        self.assertEqual(cust.name, "custom")
        self.assertTrue(cust.is_available())

        # 2) Vector PDF text metadata extraction (dynamics, tempo, spokenCues, lyricVocabulary)
        _srv, base = self._start_omr_server(
            engine_cmd=[sys.executable, self.fake_cli_path],
            job_timeout=55.0,
            subdir="data_pdf_meta",
            preprocess=False,
        )
        content_stream = (
            b"BT /F1 12 Tf 72 720 Td (Allegro) Tj "
            b"0 -20 Td (mf) Tj 0 -20 Td (cresc.) Tj 0 -20 Td (ff) Tj "
            b"0 -20 Td (rit.) Tj 0 -20 Td [(Spok) -15 (en)] TJ "
            b"0 -20 Td (monster) Tj 0 -20 Td (forever) Tj ET"
        )
        compressed = zlib.compress(content_stream)
        fake_pdf = (
            b"%PDF-1.4\n"
            b"1 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n"
            b"2 0 obj << /Type /Pages /Count 1 >> endobj\n"
            b"3 0 obj << /Type /Page /Contents 4 0 R >> endobj\n"
            b"4 0 obj << /Filter /FlateDecode /Length "
            + str(len(compressed)).encode("ascii")
            + b" >>\nstream\n"
            + compressed
            + b"\nendstream\nendobj\n"
        )
        os.environ["FAKE_OMR_MODE"] = "mxl"
        st, _h, raw = http_request(
            base,
            "POST",
            "/api/scan/jobs",
            fake_pdf,
            {"Content-Type": "application/pdf", "X-Filename": "monster-meta.pdf"},
        )
        self.assertEqual(st, 202)
        job = self._poll_job(base, json.loads(raw.decode("utf-8"))["jobId"], timeout=10.0)
        self.assertEqual(job["status"], "completed")
        meta = job["pdfTextMeta"]
        self.assertIsInstance(meta, dict)
        self.assertTrue(meta["isVectorPdf"])
        self.assertIn("mf", meta["dynamics"])
        self.assertIn("ff", meta["dynamics"])
        self.assertIn("Allegro", meta["tempoMarkings"])
        self.assertEqual(meta["spokenCues"], [{"text": "spoken", "count": 1}])
        self.assertIn("monster", meta["lyricVocabulary"])
        self.assertIn("forever", meta["lyricVocabulary"])

        # 3) Per-page adaptive 400 DPI retry using a fake rehearsal-omr-prep in data_dir
        prep_dir = os.path.join(self.tmpdir.name, "data_adaptive_retry")
        os.makedirs(prep_dir, exist_ok=True)
        prep_bin = os.path.join(prep_dir, "rehearsal-omr-prep")
        with open(prep_bin, "w", encoding="utf-8") as f:
            f.write(
                "#!/usr/bin/env python3\n"
                "import os, sys\n"
                "if sys.argv[1] == 'pdf':\n"
                "    out_dir, page = sys.argv[3], int(sys.argv[5])\n"
                "    os.makedirs(out_dir, exist_ok=True)\n"
                "    with open(os.path.join(out_dir, f'page-{page:04d}.png'), 'wb') as out:\n"
                "        out.write(b'\\x89PNG_400DPI')\n"
                "    sys.exit(0)\n"
                "sys.exit(0)\n"
            )
        os.chmod(prep_bin, stat.S_IRWXU | stat.S_IRGRP | stat.S_IXGRP)

        _srv_r, base_r = self._start_omr_server(
            engine_cmd=[sys.executable, self.fake_cli_path],
            job_timeout=55.0,
            subdir="data_adaptive_retry",
            preprocess=True,
        )
        st_h, _h, health_r = http_json(base_r, "GET", "/health")
        self.assertEqual(st_h, 200)
        self.assertTrue(health_r["preprocessAvailable"])

        # Fake 1-page PDF where pass 1 flags invalid sheet, retry at 400 DPI succeeds
        os.environ["FAKE_OMR_MODE"] = "partial_invalid_sheet"
        # Use a dedicated mode in fake_cli via env for 1-page adaptive retry
        os.environ["FAKE_OMR_MODE"] = "adaptive_retry_pdf"
        st_r, _h, raw_r = http_request(
            base_r,
            "POST",
            "/api/scan/jobs",
            fake_pdf,
            {"Content-Type": "application/pdf", "X-Filename": "retry-1page.pdf"},
        )
        self.assertEqual(st_r, 202)
        job_r = self._poll_job(base_r, json.loads(raw_r.decode("utf-8"))["jobId"], timeout=10.0)
        self.assertEqual(job_r["status"], "completed")
        self.assertIn("<work-title>Ode to Joy</work-title>", job_r["rawMusicxml"])

    # 10. 3-way scanMode normalization, cache isolation, and notes-only OCR skip
    def test_10_scan_mode_and_notes_only_ocr_skip(self) -> None:
        self.assertEqual(omr_server.normalize_scan_mode(None), "full")
        self.assertEqual(omr_server.normalize_scan_mode("bogus"), "full")
        self.assertEqual(omr_server.normalize_scan_mode("Notes-Lyrics"), "notes-lyrics")
        self.assertEqual(omr_server.normalize_scan_mode("notes-only"), "notes-only")

        tess_dir = os.path.join(self.tmpdir.name, "tess_mode_test")
        os.makedirs(tess_dir, exist_ok=True)
        with open(os.path.join(tess_dir, "eng.traineddata"), "wb") as f:
            f.write(b"FAKE")
        tess_log = os.path.join(self.tmpdir.name, "tess_env.log")
        os.environ["FAKE_OMR_TESS_LOG"] = tess_log
        os.environ["FAKE_OMR_MODE"] = "mxl"

        data_dir = os.path.join(self.tmpdir.name, "data_scan_modes")
        cfg = omr_server.OMRConfig(
            host="127.0.0.1",
            port=0,
            data_dir=data_dir,
            engine_cmd=[sys.executable, self.fake_cli_path],
            tessdata_dir=tess_dir,
            job_timeout=10.0,
            workers=1,
            preprocess=False,
        )
        if self._use_tcp:
            srv = omr_server.create_server(cfg)
            self._register_server(srv)
            base = f"http://127.0.0.1:{srv.server_address[1]}"
        else:
            service = omr_server.OMRService(cfg)
            stub = _InProcServerStub(service)
            base = f"inproc://omr-{id(stub)}"
            _INPROC_TARGETS[base] = (omr_server.OMRRequestHandler, stub)
            self._inproc_keys.append(base)

        try:
            content_stream = b"BT /F1 12 Tf 72 700 Td (Spoken) Tj ET"
            compressed = zlib.compress(content_stream)
            pdf_bytes = (
                b"%PDF-1.4\n1 0 obj << /Type /Font >> endobj\n"
                b"2 0 obj << /Type /Pages /Count 1 >> endobj\n"
                b"3 0 obj << /Type /Page /Contents 4 0 R >> endobj\n"
                b"4 0 obj << /Filter /FlateDecode /Length "
                + str(len(compressed)).encode("ascii")
                + b" >>\nstream\n"
                + compressed
                + b"\nendstream\nendobj\n"
            )

            # 1) notes-lyrics: keeps OCR & TESSDATA_PREFIX
            body1, ctype1 = build_multipart(
                {"scanMode": "notes-lyrics"},
                ("file", "choir.pdf", "application/pdf", pdf_bytes),
            )
            st1, _h, created1 = http_post_raw_json(base, "/api/scan/jobs", body1, {"Content-Type": ctype1})
            self.assertEqual(st1, 202)
            self.assertEqual(created1["scanMode"], "notes-lyrics")
            job1 = self._poll_job(base, created1["jobId"], timeout=10.0)
            self.assertEqual(job1["status"], "completed")
            self.assertEqual(job1["scanMode"], "notes-lyrics")
            self.assertEqual(job1["detectedSpokenCues"], [{"text": "spoken", "count": 1}])

            # Confirm notes-lyrics job into cache
            st_c1, _h, _ = http_json(
                base,
                "POST",
                f"/api/scan/jobs/{job1['jobId']}/confirm",
                {"correctedXml": self._demo_xml(), "flaggedLog": []},
            )
            self.assertEqual(st_c1, 200)

            # 2) notes-only with exact same PDF bytes: must NOT hit notes-lyrics cache
            #    and must NOT set TESSDATA_PREFIX. PDF text is still extracted:
            #    spoken cues are rhythm markings, needed in notes-only too.
            body2, ctype2 = build_multipart(
                {"scanMode": "notes-only"},
                ("file", "choir.pdf", "application/pdf", pdf_bytes),
            )
            st2, _h, created2 = http_post_raw_json(base, "/api/scan/jobs", body2, {"Content-Type": ctype2})
            self.assertEqual(st2, 202)
            self.assertFalse(created2["cacheHit"])
            self.assertEqual(created2["scanMode"], "notes-only")
            job2 = self._poll_job(base, created2["jobId"], timeout=10.0)
            self.assertEqual(job2["status"], "completed")
            self.assertEqual(job2["scanMode"], "notes-only")
            self.assertEqual(job2["detectedSpokenCues"], [{"text": "spoken", "count": 1}])
            self.assertIsNotNone(job2["pdfTextMeta"])
            self.assertEqual(job2["pdfTextMeta"]["spokenCues"], [{"text": "spoken", "count": 1}])

            with open(tess_log, "r", encoding="utf-8") as f:
                tess_lines = [ln.strip() for ln in f if ln.strip()]
            self.assertEqual(tess_lines, [tess_dir, "<UNSET>"])
        finally:
            os.environ.pop("FAKE_OMR_TESS_LOG", None)

    # 11. Partial .omr recovery via inspect_omr_pages when stdout has Error in reaching step PAGE
    def test_11_omr_recovery_via_inspect_omr_pages_without_invalid_log(self) -> None:
        _srv, base = self._start_omr_server(
            engine_cmd=[sys.executable, self.fake_cli_path],
            job_timeout=55.0,
            subdir="data_omr_inspect_recovery",
        )
        fake_pdf = (
            b"%PDF-1.4\n"
            b"1 0 obj << /Type /Pages /Count 3 >> endobj\n"
            b"2 0 obj << /Type /Page >> endobj\n"
            b"3 0 obj << /Type /Page >> endobj\n"
            b"4 0 obj << /Type /Page >> endobj\n"
        )
        os.environ["FAKE_OMR_MODE"] = "omr_book_page_error"
        st, _h, raw = http_request(
            base,
            "POST",
            "/api/scan/jobs",
            fake_pdf,
            {"Content-Type": "application/pdf", "X-Filename": "homeward-bound-test.pdf"},
        )
        self.assertEqual(st, 202)
        job = self._poll_job(base, json.loads(raw.decode("utf-8"))["jobId"], timeout=10.0)
        self.assertEqual(job["status"], "completed")
        self.assertEqual(job["skippedPages"], [1])
        self.assertTrue(bool(job["warning"]))
        self.assertIn("page 1", job["warning"].lower())
        self.assertIn("<work-title>Ode to Joy</work-title>", job["rawMusicxml"])

    # 12. JAVA_TOOL_OPTIONS legacyMergeSort + incomplete sheet exclusion from .omr recovery
    def test_12_legacy_mergesort_env_and_incomplete_sheet_exclusion(self) -> None:
        _srv, base = self._start_omr_server(
            engine_cmd=[sys.executable, self.fake_cli_path],
            job_timeout=55.0,
            subdir="data_incomplete_sheet",
        )
        java_log = os.path.join(self.tmpdir.name, "java_opts.log")
        os.environ["FAKE_OMR_JAVA_LOG"] = java_log
        os.environ["FAKE_OMR_MODE"] = "incomplete_sheet_crash"
        try:
            fake_pdf = (
                b"%PDF-1.4\n"
                b"1 0 obj << /Type /Pages /Count 3 >> endobj\n"
                b"2 0 obj << /Type /Page >> endobj\n"
                b"3 0 obj << /Type /Page >> endobj\n"
                b"4 0 obj << /Type /Page >> endobj\n"
            )
            st, _h, raw = http_request(
                base,
                "POST",
                "/api/scan/jobs",
                fake_pdf,
                {"Content-Type": "application/pdf", "X-Filename": "little-fishes-test.pdf"},
            )
            self.assertEqual(st, 202)
            job = self._poll_job(base, json.loads(raw.decode("utf-8"))["jobId"], timeout=10.0)
            self.assertEqual(job["status"], "completed")
            self.assertEqual(job["skippedPages"], [3])
            self.assertIn("page 3", job["warning"].lower())
            self.assertIn("<work-title>Ode to Joy</work-title>", job["rawMusicxml"])

            with open(java_log, "r", encoding="utf-8") as f:
                java_lines = [ln.strip() for ln in f if ln.strip()]
            self.assertTrue(len(java_lines) >= 1)
            for ln in java_lines:
                self.assertIn("-Djava.util.Arrays.useLegacyMergeSort=true", ln)
        finally:
            os.environ.pop("FAKE_OMR_JAVA_LOG", None)

    # 13. extract_pdf_text_metadata finishes fast on large binary/image stream noise
    def test_13_extract_pdf_text_metadata_fast_on_binary_noise(self) -> None:
        noisy_image_stream = (b"\xff\xd8\xff\xe0[unclosed_bracket_noise" * 4000)
        compressed_text = zlib.compress(b"BT /F1 12 Tf 72 700 Td (Allegro) Tj (mf) Tj ET")
        noisy_pdf = (
            b"%PDF-1.4\n"
            b"1 0 obj << /Type /Font >> endobj\n"
            b"2 0 obj << /Subtype /Image /Filter /DCTDecode /Length "
            + str(len(noisy_image_stream)).encode("ascii")
            + b" >>\nstream\n"
            + noisy_image_stream
            + b"\nendstream\nendobj\n"
            b"3 0 obj << /Filter /FlateDecode /Length "
            + str(len(compressed_text)).encode("ascii")
            + b" >>\nstream\n"
            + compressed_text
            + b"\nendstream\nendobj\n"
        )
        pdf_path = os.path.join(self.tmpdir.name, "noisy-binary.pdf")
        with open(pdf_path, "wb") as f:
            f.write(noisy_pdf)

        t0 = time.monotonic()
        meta = omr_server.extract_pdf_text_metadata(pdf_path)
        elapsed = time.monotonic() - t0
        self.assertLess(elapsed, 1.0)
        self.assertTrue(meta["isVectorPdf"])
        self.assertIn("Allegro", meta["tempoMarkings"])
        self.assertIn("mf", meta["dynamics"])

    # 14. Parallel multi-run returns first fast variant and attaches alternates asynchronously
    def test_14_parallel_multirun_returns_first_fast_and_attaches_alternates(self) -> None:
        data_dir = os.path.join(self.tmpdir.name, "data_multirun")
        cfg = omr_server.OMRConfig(
            host="127.0.0.1",
            port=0,
            data_dir=data_dir,
            engine_cmd=[sys.executable, self.fake_cli_path],
            job_timeout=10.0,
            workers=3,
            preprocess=False,
            multi_run_mode="all",
        )
        if self._use_tcp:
            srv = omr_server.create_server(cfg)
            self._register_server(srv)
            base = f"http://127.0.0.1:{srv.server_address[1]}"
        else:
            service = omr_server.OMRService(cfg)
            stub = _InProcServerStub(service)
            base = f"inproc://omr-{id(stub)}"
            _INPROC_TARGETS[base] = (omr_server.OMRRequestHandler, stub)
            self._inproc_keys.append(base)

        st_h, _h, health = http_json(base, "GET", "/health")
        self.assertEqual(st_h, 200)
        self.assertEqual(health["multiRun"], "all")

        os.environ["FAKE_OMR_MODE"] = "multirun_variants"
        body, ctype = build_multipart(
            {"multiRun": "all"},
            ("file", "multirun.png", "image/png", b"\x89PNG_MULTIRUN_TEST"),
        )
        st, _h, created = http_post_raw_json(base, "/api/scan/jobs", body, {"Content-Type": ctype})
        self.assertEqual(st, 202)
        job_id = created["jobId"]

        job = self._poll_job(base, job_id, timeout=5.0)
        self.assertEqual(job["status"], "completed")
        self.assertEqual(job["multiRun"], "all")
        self.assertIn("<work-title>Variant v300</work-title>", job["rawMusicxml"])

        # Wait briefly for background collector thread to attach v400 & v350c alternates
        deadline = time.time() + 5.0
        alts: List[Dict[str, Any]] = job.get("alternateRuns") or []
        while (len(alts) < 2 or any(a.get("status") == "pending" for a in alts)) and time.time() < deadline:
            time.sleep(0.05)
            _, _, latest = http_json(base, "GET", f"/api/scan/jobs/{job_id}")
            alts = latest.get("alternateRuns") or []

        self.assertEqual(len(alts), 2)
        by_var = {a["variant"]: a for a in alts}
        self.assertIn("v400", by_var)
        self.assertIn("v350c", by_var)
        self.assertEqual(by_var["v400"]["status"], "completed")
        self.assertIn("<work-title>Variant v400</work-title>", by_var["v400"]["rawMusicxml"])
        self.assertGreaterEqual(by_var["v400"]["seconds"], 0.25)
        self.assertEqual(by_var["v350c"]["status"], "completed")
        self.assertIn("<work-title>Variant v350c</work-title>", by_var["v350c"]["rawMusicxml"])

    # 15. 24-hour auto-cleanup deletes expired jobs and preserves fresh jobs
    def test_15_cleanup_expired_jobs_deletes_after_24h(self) -> None:
        data_dir = os.path.join(self.tmpdir.name, "data_cleanup")
        cfg = omr_server.OMRConfig(
            host="127.0.0.1",
            port=0,
            data_dir=data_dir,
            engine_cmd=[sys.executable, self.fake_cli_path],
            job_timeout=10.0,
            workers=1,
            preprocess=False,
            retention_hours=24.0,
        )
        service = omr_server.OMRService(cfg)
        try:
            os.environ["FAKE_OMR_MODE"] = "mxl"
            expired = service.create_job(
                "old.png", "image/png", ".png", b"\x89PNG_OLD_JOB"
            )
            fresh = service.create_job(
                "new.png", "image/png", ".png", b"\x89PNG_FRESH_JOB"
            )
            # Wait for both to settle
            deadline = time.time() + 5.0
            while time.time() < deadline:
                r1 = service.get_job_row(expired["jobId"])
                r2 = service.get_job_row(fresh["jobId"])
                if r1 and r2 and r1["status"] == "completed" and r2["status"] == "completed":
                    break
                time.sleep(0.05)

            old_ts = "2020-01-01T00:00:00Z"
            with service._db_lock:
                conn = service._connect()
                try:
                    conn.execute(
                        "UPDATE scan_jobs SET created_at = ?, updated_at = ? WHERE job_id = ?",
                        (old_ts, old_ts, expired["jobId"]),
                    )
                    conn.commit()
                finally:
                    conn.close()
            exp_dir = os.path.join(service.jobs_dir, expired["jobId"])
            os.utime(exp_dir, (1577836800, 1577836800))

            deleted = service.cleanup_expired_jobs()
            self.assertEqual(deleted, 1)
            self.assertIsNone(service.get_job_row(expired["jobId"]))
            self.assertFalse(os.path.exists(exp_dir))
            self.assertIsNotNone(service.get_job_row(fresh["jobId"]))
            self.assertTrue(os.path.isdir(os.path.join(service.jobs_dir, fresh["jobId"])))
        finally:
            service.stop()

    # 16. Default PDF passes original vector PDF directly + parallel flagged-page multirun
    def test_16_300dpi_default_preprocess_and_flagged_parallel_multirun(self) -> None:
        data_dir = os.path.join(self.tmpdir.name, "data_raster_flagged")
        os.makedirs(data_dir, exist_ok=True)
        prep_bin = os.path.join(data_dir, "rehearsal-omr-prep")
        with open(prep_bin, "w", encoding="utf-8") as f:
            f.write(
                "#!/usr/bin/env python3\n"
                "import os, sys\n"
                "mode = sys.argv[1]\n"
                "if mode == 'rasterpdf':\n"
                "    with open(sys.argv[3], 'wb') as out:\n"
                "        out.write(b'%PDF-1.4-RASTER-300DPI')\n"
                "    sys.exit(0)\n"
                "elif mode == 'pdf':\n"
                "    out_dir = sys.argv[3]\n"
                "    page = int(sys.argv[5]) if len(sys.argv) > 5 else 1\n"
                "    os.makedirs(out_dir, exist_ok=True)\n"
                "    with open(os.path.join(out_dir, f'page-{page:04d}.png'), 'wb') as out:\n"
                "        out.write(b'\\x89PNG_PAGE')\n"
                "    sys.exit(0)\n"
                "elif mode == 'image':\n"
                "    with open(sys.argv[3], 'wb') as out:\n"
                "        out.write(b'\\x89PNG_ENHANCED')\n"
                "    sys.exit(0)\n"
                "sys.exit(1)\n"
            )
        os.chmod(prep_bin, stat.S_IRWXU | stat.S_IRGRP | stat.S_IXGRP)

        # Part A: Single-pass default uses 300 DPI rasterpdf while pdfTextMeta reads original.pdf
        _srv, base = self._start_omr_server(
            engine_cmd=[sys.executable, self.fake_cli_path],
            job_timeout=10.0,
            subdir="data_raster_flagged",
            preprocess=True,
        )
        content_stream = b"BT /F1 12 Tf 72 700 Td (Spoken) Tj ET"
        compressed = zlib.compress(content_stream)
        vector_pdf = (
            b"%PDF-1.4\n1 0 obj << /Type /Font >> endobj\n"
            b"2 0 obj << /Type /Pages /Count 2 >> endobj\n"
            b"3 0 obj << /Type /Page /Contents 5 0 R >> endobj\n"
            b"4 0 obj << /Type /Page /Contents 5 0 R >> endobj\n"
            b"5 0 obj << /Filter /FlateDecode /Length "
            + str(len(compressed)).encode("ascii")
            + b" >>\nstream\n"
            + compressed
            + b"\nendstream\nendobj\n"
        )
        os.environ["FAKE_OMR_MODE"] = "mxl"
        st, _h, raw = http_request(
            base,
            "POST",
            "/api/scan/jobs",
            vector_pdf,
            {"Content-Type": "application/pdf", "X-Filename": "choir-2p.pdf"},
        )
        self.assertEqual(st, 202)
        job = self._poll_job(base, json.loads(raw.decode("utf-8"))["jobId"], timeout=10.0)
        self.assertEqual(job["status"], "completed")
        self.assertEqual(job["detectedSpokenCues"], [{"text": "spoken", "count": 1}])
        with open(self.invocations_file, "r", encoding="utf-8") as f:
            last_inv = [ln.strip() for ln in f if ln.strip()][-1]
        self.assertTrue(last_inv.endswith("input.pdf"), f"expected native input.pdf, got {last_inv}")

        # Part B: multiRun=flagged runs primary v300, detects duration mismatch in m.2,
        # and dispatches flagged-page alternates in parallel
        bad_m2_xml_path = os.path.join(self.tmpdir.name, "bad_m2.musicxml")
        with open(bad_m2_xml_path, "w", encoding="utf-8") as f:
            f.write(
                '<?xml version="1.0" encoding="UTF-8"?>'
                '<score-partwise version="3.1">'
                '<part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>'
                '<part id="P1">'
                '<measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'
                '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure>'
                '<measure number="2"><note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note></measure>'
                '</part></score-partwise>'
            )
        prev_xml = os.environ["FAKE_OMR_XML_PATH"]
        os.environ["FAKE_OMR_XML_PATH"] = bad_m2_xml_path
        try:
            body_f, ctype_f = build_multipart(
                {"multiRun": "flagged", "skipCache": "true"},
                ("file", "choir-flagged.pdf", "application/pdf", vector_pdf),
            )
            st_f, _h, created_f = http_post_raw_json(
                base, "/api/scan/jobs", body_f, {"Content-Type": ctype_f}
            )
            self.assertEqual(st_f, 202)
            job_f_id = created_f["jobId"]
            job_f = self._poll_job(base, job_f_id, timeout=10.0)
            self.assertEqual(job_f["status"], "completed")
            self.assertEqual(job_f["multiRun"], "flagged")

            deadline = time.time() + 5.0
            alts: List[Dict[str, Any]] = job_f.get("alternateRuns") or []
            while (len(alts) < 2 or any(a.get("status") == "pending" for a in alts)) and time.time() < deadline:
                time.sleep(0.05)
                _, _, latest = http_json(base, "GET", f"/api/scan/jobs/{job_f_id}")
                alts = latest.get("alternateRuns") or []

            self.assertEqual(len(alts), 2)
            variants = {a["variant"] for a in alts}
            self.assertTrue(any(v.startswith("v400-p") for v in variants))
            self.assertTrue(any(v.startswith("v350c-p") for v in variants))
            self.assertTrue(all(a["status"] == "completed" for a in alts))
        finally:
            os.environ["FAKE_OMR_XML_PATH"] = prev_xml

    # 17. prep_bin text extraction + empty result (no binary garbage) on raster photo PDFs
    def test_17_prep_bin_text_extraction_and_raster_pdf_empty(self) -> None:
        data_dir = os.path.join(self.tmpdir.name, "data_prep_text")
        os.makedirs(data_dir, exist_ok=True)
        prep_bin = os.path.join(data_dir, "rehearsal-omr-prep")
        with open(prep_bin, "w", encoding="utf-8") as f:
            f.write(
                "#!/usr/bin/env python3\n"
                "import os, sys\n"
                "if len(sys.argv) >= 3 and sys.argv[1] == 'text':\n"
                "    p = sys.argv[2]\n"
                "    if 'vector-cid' in p or 'single-prep' in p:\n"
                "        print('Spoken\\nAllegro\\nmf\\nHallelujah forever')\n"
                "    sys.exit(0)\n"
                "sys.exit(0)\n"
            )
        os.chmod(prep_bin, stat.S_IRWXU | stat.S_IRGRP | stat.S_IXGRP)

        # (a1) Vector CID PDF whose stream is opaque to Python stdlib -> prep_bin text extracts metadata
        cid_pdf = os.path.join(self.tmpdir.name, "vector-cid.pdf")
        with open(cid_pdf, "wb") as f:
            f.write(b"%PDF-1.4\n1 0 obj << /Type /Font /Subtype /Type0 >> endobj\n")

        meta_vec = omr_server.extract_pdf_text_metadata(cid_pdf, prep_bin=prep_bin)
        self.assertTrue(meta_vec["isVectorPdf"])
        self.assertEqual(meta_vec["spokenCues"], [{"text": "spoken", "count": 1}])
        self.assertIn("mf", meta_vec["dynamics"])
        self.assertIn("Allegro", meta_vec["tempoMarkings"])
        self.assertIn("forever", meta_vec["lyricVocabulary"])
        self.assertIn("Hallelujah", meta_vec["lyricVocabulary"])

        # (a2) Raster photo PDF (no /Font, has /Image /DCTDecode + binary garbage) -> empty, no garbage
        raster_pdf = os.path.join(self.tmpdir.name, "raster-photo.pdf")
        noisy_jpeg = b"\xff\xd8\xff\xe0BT (garbageWord) Tj ET /FlateDecode [noise" * 20
        with open(raster_pdf, "wb") as f:
            f.write(
                b"%PDF-1.4\n"
                b"1 0 obj << /Type /Page /Contents 2 0 R >> endobj\n"
                b"2 0 obj << /Subtype /Image /Filter /DCTDecode /Length "
                + str(len(noisy_jpeg)).encode("ascii")
                + b" >>\nstream\n"
                + noisy_jpeg
                + b"\nendstream\nendobj\n"
            )
        meta_ras = omr_server.extract_pdf_text_metadata(raster_pdf, prep_bin=prep_bin)
        self.assertFalse(meta_ras["isVectorPdf"])
        self.assertEqual(meta_ras["spokenCues"], [])
        self.assertEqual(meta_ras["dynamics"], [])
        self.assertEqual(meta_ras["tempoMarkings"], [])
        self.assertEqual(meta_ras["lyricVocabulary"], [])

        # (a3) Single-run _process_job passes prep_bin to extract_pdf_text_metadata
        _srv, base = self._start_omr_server(
            engine_cmd=[sys.executable, self.fake_cli_path],
            job_timeout=10.0,
            subdir="data_prep_text",
            preprocess=True,
        )
        os.environ["FAKE_OMR_MODE"] = "mxl"
        # Intercept _ensure_preprocess_bin result via original filename? original_path is .../original.pdf,
        # so make prep_bin match any PDF that contains '/CID_MARKER'
        with open(prep_bin, "w", encoding="utf-8") as f:
            f.write(
                "#!/usr/bin/env python3\n"
                "import sys\n"
                "if len(sys.argv) >= 3 and sys.argv[1] == 'text':\n"
                "    with open(sys.argv[2], 'rb') as fp:\n"
                "        raw = fp.read()\n"
                "    if b'CID_MARKER' in raw:\n"
                "        print('Spoken\\nAllegro\\nmf\\nHallelujah forever')\n"
                "    sys.exit(0)\n"
                "sys.exit(0)\n"
            )
        os.chmod(prep_bin, stat.S_IRWXU | stat.S_IRGRP | stat.S_IXGRP)

        cid_bytes = b"%PDF-1.4\n%CID_MARKER\n1 0 obj << /Type /Font /Subtype /Type0 >> endobj\n"
        st, _h, created = http_post_raw_json(
            base,
            "/api/scan/jobs",
            cid_bytes,
            {"Content-Type": "application/pdf", "X-Filename": "single-prep.pdf"},
        )
        self.assertEqual(st, 202)
        job = self._poll_job(base, created["jobId"], timeout=10.0)
        self.assertEqual(job["status"], "completed")
        self.assertTrue(job["pdfTextMeta"]["isVectorPdf"])
        self.assertEqual(job["detectedSpokenCues"], [{"text": "spoken", "count": 1}])
        self.assertIn("forever", job["pdfTextMeta"]["lyricVocabulary"])

    # 18. Multi-run pending placeholders, Homr/Oemer/HttpApi adapters, and single-run run_direct
    def test_18_multirun_pending_placeholders_and_engine_adapters(self) -> None:
        # (b) Deterministic pending placeholders in alternateRuns
        gate_file = os.path.join(self.tmpdir.name, "alt_release.gate")
        gated_cli = os.path.join(self.tmpdir.name, "gated_cli.py")
        with open(gated_cli, "w", encoding="utf-8") as f:
            f.write(
                "#!/usr/bin/env python3\n"
                "import os, sys, time, zipfile\n"
                "args = sys.argv[1:]\n"
                "out_dir = args[args.index('-output') + 1]\n"
                "inp = args[args.index('--') + 1]\n"
                "gate = os.environ['GATE_FILE']\n"
                "vtag = 'v300'\n"
                "if 'v400' in inp:\n"
                "    vtag = 'v400'\n"
                "elif 'v350c' in inp:\n"
                "    vtag = 'v350c'\n"
                "if vtag != 'v300':\n"
                "    t0 = time.time()\n"
                "    while not os.path.exists(gate) and time.time() - t0 < 5.0:\n"
                "        time.sleep(0.02)\n"
                "stem = os.path.splitext(os.path.basename(inp))[0]\n"
                "sub = os.path.join(out_dir, stem)\n"
                "os.makedirs(sub, exist_ok=True)\n"
                "with open(os.environ['FAKE_OMR_XML_PATH'], 'r', encoding='utf-8') as xf:\n"
                "    xml = xf.read().replace('<work-title>Ode to Joy</work-title>', f'<work-title>{vtag}</work-title>')\n"
                "with zipfile.ZipFile(os.path.join(sub, stem + '.mxl'), 'w') as zf:\n"
                "    zf.writestr('score.musicxml', xml)\n"
            )
        os.chmod(gated_cli, stat.S_IRWXU | stat.S_IRGRP | stat.S_IXGRP)

        os.environ["GATE_FILE"] = gate_file
        try:
            data_dir = os.path.join(self.tmpdir.name, "data_pending_mr")
            cfg = omr_server.OMRConfig(
                host="127.0.0.1",
                port=0,
                data_dir=data_dir,
                engine_cmd=[sys.executable, gated_cli],
                job_timeout=10.0,
                workers=3,
                preprocess=False,
                multi_run_mode="all",
            )
            if self._use_tcp:
                srv = omr_server.create_server(cfg)
                self._register_server(srv)
                base = f"http://127.0.0.1:{srv.server_address[1]}"
            else:
                service = omr_server.OMRService(cfg)
                stub = _InProcServerStub(service)
                base = f"inproc://omr-{id(stub)}"
                _INPROC_TARGETS[base] = (omr_server.OMRRequestHandler, stub)
                self._inproc_keys.append(base)

            body, ctype = build_multipart(
                {"multiRun": "all"},
                ("file", "pending-test.png", "image/png", b"\x89PNG_PENDING_PLACEHOLDER"),
            )
            st, _h, created = http_post_raw_json(base, "/api/scan/jobs", body, {"Content-Type": ctype})
            self.assertEqual(st, 202)
            job_id = created["jobId"]
            job = self._poll_job(base, job_id, timeout=5.0)
            self.assertEqual(job["status"], "completed")
            alts = job["alternateRuns"]
            self.assertEqual(len(alts), 2)
            self.assertTrue(all(a["status"] == "pending" for a in alts), f"expected pending placeholders, got {alts}")
            self.assertEqual({a["variant"] for a in alts}, {"v400", "v350c"})

            with open(gate_file, "w", encoding="utf-8") as gf:
                gf.write("go\n")

            deadline = time.time() + 5.0
            while any(a.get("status") == "pending" for a in alts) and time.time() < deadline:
                time.sleep(0.05)
                _, _, latest = http_json(base, "GET", f"/api/scan/jobs/{job_id}")
                alts = latest.get("alternateRuns") or []
            self.assertTrue(all(a["status"] == "completed" for a in alts))
        finally:
            os.environ.pop("GATE_FILE", None)

        # (c) HomrAdapter, OemerAdapter, HttpApiEngineAdapter selection via OMRConfig & env
        orig_which = omr_server.shutil.which
        try:
            omr_server.shutil.which = lambda name: f"/usr/local/bin/{name}" if name in ("homr", "oemer") else orig_which(name)  # type: ignore[assignment]
            homr_cfg = omr_server.OMRConfig(engine_name="homr")
            homr_ad = omr_server.build_engine_adapter(homr_cfg)
            self.assertIsInstance(homr_ad, omr_server.HomrAdapter)
            self.assertEqual(homr_ad.name, "homr")
            self.assertEqual(homr_ad.build_command("/tmp/score.png", "/tmp/out"), ["/usr/local/bin/homr", "/tmp/score.png"])

            oemer_cfg = omr_server.OMRConfig(engine_name="oemer")
            oemer_ad = omr_server.build_engine_adapter(oemer_cfg)
            self.assertIsInstance(oemer_ad, omr_server.OemerAdapter)
            self.assertEqual(oemer_ad.name, "oemer")
            self.assertEqual(oemer_ad.build_command("/tmp/score.png", "/tmp/out"), ["/usr/local/bin/oemer", "/tmp/score.png", "-o", "/tmp/out"])
        finally:
            omr_server.shutil.which = orig_which  # type: ignore[assignment]

        api_ad = omr_server.build_engine_adapter(
            omr_server.OMRConfig(engine_name="api", omr_api_url="https://omr.example.test/scan", omr_api_key="secret", omr_api_provider="generic")
        )
        self.assertIsInstance(api_ad, omr_server.HttpApiEngineAdapter)
        self.assertEqual(api_ad.name, "api")
        self.assertTrue(api_ad.is_available())

        flat_ad = omr_server.build_engine_adapter(
            omr_server.OMRConfig(engine_name="flat", omr_api_url="https://api.flat.io/omr", omr_api_key="k")
        )
        self.assertIsInstance(flat_ad, omr_server.HttpApiEngineAdapter)
        self.assertEqual(flat_ad.name, "flat")

        newzik_ad = omr_server.build_engine_adapter(
            omr_server.OMRConfig(engine_name="newzik", omr_api_url="https://api.newzik.com/omr", omr_api_key="k")
        )
        self.assertIsInstance(newzik_ad, omr_server.HttpApiEngineAdapter)
        self.assertEqual(newzik_ad.name, "newzik")

        unavail_api = omr_server.build_engine_adapter(
            omr_server.OMRConfig(engine_name="api", omr_api_url="", omr_api_key="")
        )
        self.assertFalse(unavail_api.is_available())

        saved_env = {k: os.environ.get(k) for k in ("OMR_ENGINE", "OMR_API_URL", "OMR_API_KEY", "OMR_API_PROVIDER")}
        try:
            os.environ["OMR_ENGINE"] = "flat"
            os.environ["OMR_API_URL"] = "https://api.flat.io/v2/omr"
            os.environ["OMR_API_KEY"] = "flat-key-123"
            os.environ["OMR_API_PROVIDER"] = "flat"
            env_cfg = omr_server.load_config_from_env()
            self.assertEqual(env_cfg.engine_name, "flat")
            self.assertEqual(env_cfg.omr_api_url, "https://api.flat.io/v2/omr")
            self.assertEqual(env_cfg.omr_api_key, "flat-key-123")
            self.assertEqual(env_cfg.omr_api_provider, "flat")
        finally:
            for k, v in saved_env.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v

        # Single-run _process_job with HttpApiEngineAdapter (run_direct)
        demo_xml = self._demo_xml()
        orig_urlopen = urllib.request.urlopen

        class _MockApiResp:
            def __init__(self, body_bytes: bytes, ctype: str = "application/json") -> None:
                self._body = body_bytes
                self.headers = {"Content-Type": ctype}

            def read(self) -> bytes:
                return self._body

            def __enter__(self) -> "_MockApiResp":
                return self

            def __exit__(self, *args: Any) -> None:
                return

        def _fake_api_urlopen(req: Any, *args: Any, **kwargs: Any) -> Any:
            url = req.full_url if hasattr(req, "full_url") else str(req)
            if url == "https://mock-omr-api.local/scan":
                return _MockApiResp(json.dumps({"musicxml": demo_xml}).encode("utf-8"))
            return orig_urlopen(req, *args, **kwargs)

        urllib.request.urlopen = _fake_api_urlopen  # type: ignore[assignment]
        try:
            api_cfg = omr_server.OMRConfig(
                host="127.0.0.1",
                port=0,
                data_dir=os.path.join(self.tmpdir.name, "data_http_api_single"),
                engine_name="api",
                omr_api_url="https://mock-omr-api.local/scan",
                omr_api_key="test-key",
                workers=1,
                preprocess=False,
            )
            if self._use_tcp:
                srv_api = omr_server.create_server(api_cfg)
                self._register_server(srv_api)
                base_api = f"http://127.0.0.1:{srv_api.server_address[1]}"
            else:
                svc_api = omr_server.OMRService(api_cfg)
                stub_api = _InProcServerStub(svc_api)
                base_api = f"inproc://omr-{id(stub_api)}"
                _INPROC_TARGETS[base_api] = (omr_server.OMRRequestHandler, stub_api)
                self._inproc_keys.append(base_api)

            st_a, _h, created_a = http_post_raw_json(
                base_api,
                "/api/scan/jobs",
                b"\x89PNG_HTTP_API_SINGLE",
                {"Content-Type": "image/png", "X-Filename": "api-single.png"},
            )
            self.assertEqual(st_a, 202)
            job_a = self._poll_job(base_api, created_a["jobId"], timeout=5.0)
            self.assertEqual(job_a["status"], "completed")
            self.assertIn("<work-title>Ode to Joy</work-title>", job_a["rawMusicxml"])
        finally:
            urllib.request.urlopen = orig_urlopen  # type: ignore[assignment]

    # 19. POST /api/scan/jobs/<jobId>/verify-measures -> 503 AI_VERIFY_UNAVAILABLE when unset + happy path
    def test_19_verify_measures_unavailable_and_api(self) -> None:
        saved_keys = {k: os.environ.pop(k, None) for k in ("GEMINI_API_KEY", "GOOGLE_API_KEY")}
        try:
            srv, base = self._start_omr_server(
                engine_cmd=[sys.executable, self.fake_cli_path],
                job_timeout=10.0,
                subdir="data_verify_measures",
            )
            st_h, _h, health = http_json(base, "GET", "/health")
            self.assertEqual(st_h, 200)
            self.assertFalse(health["aiVerifyAvailable"])

            os.environ["FAKE_OMR_MODE"] = "mxl"
            st, _h, created = http_post_raw_json(
                base,
                "/api/scan/jobs",
                b"%PDF-1.4\n1 0 obj << /Type /Pages /Count 1 >> endobj\n",
                {"Content-Type": "application/pdf", "X-Filename": "verify-test.pdf"},
            )
            self.assertEqual(st, 202)
            job_id = created["jobId"]
            job = self._poll_job(base, job_id, timeout=10.0)
            self.assertEqual(job["status"], "completed")

            # Without GEMINI_API_KEY / GOOGLE_API_KEY -> 503 AI_VERIFY_UNAVAILABLE
            st_v, _h, resp_v = http_json(
                base,
                "POST",
                f"/api/scan/jobs/{job_id}/verify-measures",
                {"measures": [0]},
            )
            self.assertEqual(st_v, 503)
            self.assertFalse(resp_v["ok"])
            self.assertEqual(resp_v["errorCode"], "AI_VERIFY_UNAVAILABLE")
            self.assertIn("GEMINI_API_KEY", resp_v["error"])

            # With GEMINI_API_KEY set + mocked verify_measures helpers -> defaults to gemini-3.5-flash-lite & caps at 12
            os.environ["GEMINI_API_KEY"] = "fake-gemini-key"
            st_h2, _h, health2 = http_json(base, "GET", "/health")
            self.assertTrue(health2["aiVerifyAvailable"])

            seen_models: List[str] = []

            class _FakeVerifyModule:
                @staticmethod
                def extract_measure_boxes(_xml: str) -> List[Dict[str, Any]]:
                    return [
                        {"measure": str(i + 1), "index": i, "page": 1, "x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2}
                        for i in range(15)
                    ]

                @staticmethod
                def parse_score_via_jsc(_xml: str) -> Dict[str, Any]:
                    return {
                        "measures": [
                            {
                                "index": i,
                                "keyFifths": 0,
                                "timeSig": "4/4",
                                "flagged": i == 0,
                                "findings": [],
                                "parts": [{"id": "P1", "name": "Soprano", "staves": 1, "chords": 0, "tokens": ["C4(q,v1)"]}],
                            }
                            for i in range(15)
                        ]
                    }

                @staticmethod
                def build_prompt(item: Dict[str, Any]) -> str:
                    return f"prompt-{item['index']}"

                @staticmethod
                def compile_and_crop(_pdf: str, boxes: List[Dict[str, Any]], out_dir: str, _dpi: int) -> Dict[str, Any]:
                    for b in boxes:
                        with open(os.path.join(out_dir, f"m{b['index'] + 1:03d}.png"), "wb") as fp:
                            fp.write(b"\x89PNG")
                    return {"cropped": len(boxes)}

                @staticmethod
                def verify_measure_gemini(item: Dict[str, Any], _img: str, _key: str, model: str) -> Dict[str, Any]:
                    seen_models.append(model)
                    patches = (
                        [{"op": "add_dot", "partIndex": 0, "measureIndex": item["index"], "noteHint": "C4", "reason": "Dotted quarter"}]
                        if item["index"] == 0
                        else []
                    )
                    return {
                        "measure": item["measure"],
                        "status": "verified",
                        "result": {
                            "measure": int(item["measure"]),
                            "verdict": "needs_fix" if patches else "ok",
                            "patches": patches,
                            "notes": "Looks good." if not patches else "Add dot to C4.",
                        },
                    }

            srv.service._load_verify_measures_module = lambda: _FakeVerifyModule  # type: ignore[method-assign]
            st_ok, _h, resp_ok = http_json(
                base,
                "POST",
                f"/api/scan/jobs/{job_id}/verify-measures",
                {"measures": list(range(15))},
            )
            self.assertEqual(st_ok, 200)
            self.assertTrue(resp_ok["ok"])
            self.assertEqual(resp_ok["model"], "gemini-3.5-flash-lite")
            self.assertEqual(resp_ok["checked"], 12)
            self.assertEqual(len(resp_ok["results"]), 12)
            self.assertEqual(len(resp_ok["patches"]), 1)
            self.assertEqual(resp_ok["patches"][0]["op"], "add_dot")
            self.assertTrue(all(m == "gemini-3.5-flash-lite" for m in seen_models))
        finally:
            for k, v in saved_keys.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v

    # 20. HOMR layout-aware multi-page merging & REHEARSAL_PROGRESS events
    def test_20_homr_merge_and_rehearsal_progress(self) -> None:
        import homr_merge

        # 1) Intra-page top-down tiebreak for ambiguous smaller systems (Yo Vivo p1)
        self.assertEqual(
            homr_merge.resolve_slots_in_layout((False, True), (False, False, True)),
            (0, 2),
        )
        self.assertEqual(
            homr_merge.resolve_slots_in_layout((True,), (False, False, True)),
            (2,),
        )
        self.assertIsNone(
            homr_merge.resolve_slots_in_layout((True, True), (False, True))
        )

        def _write_page(name: str, parts_spec: List[Dict[str, Any]]) -> str:
            import xml.etree.ElementTree as ET
            root = ET.Element("score-partwise", version="4.0")
            pl = ET.SubElement(root, "part-list")
            for idx, spec in enumerate(parts_spec):
                pid = f"P{idx + 1}"
                sp = ET.SubElement(pl, "score-part", id=pid)
                is_g = spec.get("grand", False)
                ET.SubElement(sp, "part-name").text = "Piano" if is_g else "Voice"
                si = ET.SubElement(sp, "score-instrument", id=f"{pid}-I1")
                ET.SubElement(si, "instrument-sound").text = "keyboard.piano" if is_g else "voice"
            for idx, spec in enumerate(parts_spec):
                p = ET.SubElement(root, "part", id=f"P{idx + 1}")
                is_g = spec.get("grand", False)
                clef = spec.get("clef", "G")
                for mi in range(spec.get("measures", 2)):
                    m = ET.SubElement(p, "measure", number=str(mi + 1))
                    if mi == 0:
                        attr = ET.SubElement(m, "attributes")
                        ET.SubElement(attr, "divisions").text = "2"
                        k = ET.SubElement(attr, "key")
                        ET.SubElement(k, "fifths").text = "0"
                        t = ET.SubElement(attr, "time")
                        ET.SubElement(t, "beats").text = "4"
                        ET.SubElement(t, "beat-type").text = "4"
                        if is_g:
                            ET.SubElement(attr, "staves").text = "2"
                            c1 = ET.SubElement(attr, "clef", number="1")
                            ET.SubElement(c1, "sign").text = "G"
                            ET.SubElement(c1, "line").text = "2"
                            c2 = ET.SubElement(attr, "clef", number="2")
                            ET.SubElement(c2, "sign").text = "F"
                            ET.SubElement(c2, "line").text = "4"
                        else:
                            c1 = ET.SubElement(attr, "clef")
                            ET.SubElement(c1, "sign").text = clef
                            ET.SubElement(c1, "line").text = "4" if clef == "F" else "2"
                    n = ET.SubElement(m, "note")
                    pt = ET.SubElement(n, "pitch")
                    ET.SubElement(pt, "step").text = spec.get("step", "C")
                    ET.SubElement(pt, "octave").text = "4" if clef == "G" else "3"
                    ET.SubElement(n, "duration").text = "8"
                    ET.SubElement(n, "voice").text = "1"
                    ET.SubElement(n, "type").text = "whole"
                    if is_g:
                        ET.SubElement(n, "staff").text = "1"
                        bk = ET.SubElement(m, "backup")
                        ET.SubElement(bk, "duration").text = "8"
                        n2 = ET.SubElement(m, "note")
                        pt2 = ET.SubElement(n2, "pitch")
                        ET.SubElement(pt2, "step").text = "G"
                        ET.SubElement(pt2, "octave").text = "2"
                        ET.SubElement(n2, "duration").text = "8"
                        ET.SubElement(n2, "voice").text = "5"
                        ET.SubElement(n2, "type").text = "whole"
                        ET.SubElement(n2, "staff").text = "2"
            path = os.path.join(self.tmpdir.name, name)
            ET.ElementTree(root).write(path, encoding="utf-8", xml_declaration=True)
            return path

        # 2) Fire Dance shape: p1=[Voice, Piano], p2=[Voice, Voice, Piano]
        fd1 = _write_page("fd1.musicxml", [{"clef": "G", "step": "D"}, {"grand": True, "step": "E"}])
        fd2 = _write_page("fd2.musicxml", [{"clef": "G", "step": "F"}, {"clef": "G", "step": "G"}, {"grand": True, "step": "A"}])
        merged, pcount, mcount, pmaps, pmc = homr_merge.merge_pages_with_maps([fd1, fd2])
        self.assertEqual((pcount, mcount), (2, 4))
        self.assertEqual(pmc, [2, 2])
        parts = merged.findall("part")
        self.assertEqual(len(parts), 3)
        self.assertEqual(pmaps[0], {0: 0, 1: 2})
        self.assertEqual(pmaps[1], {0: 0, 1: 1, 2: 2})
        # Piano (slot 2) keeps staff 2 notes on all 4 measures; Voice 2 (slot 1) rests on p1
        self.assertEqual(len(parts[1].findall("./measure[1]/note/rest")), 1)
        self.assertEqual(len(parts[2].findall("./measure/note[staff='2']/pitch")), 4)

        # 3) Yo Vivo shape: p1=[Piano], p2=[G, F, Piano], p3=[G, G, F, Piano]
        yv1 = _write_page("yv1.musicxml", [{"grand": True, "measures": 2}])
        yv2 = _write_page("yv2.musicxml", [{"clef": "G"}, {"clef": "F"}, {"grand": True}])
        yv3 = _write_page("yv3.musicxml", [{"clef": "G"}, {"clef": "G"}, {"clef": "F"}, {"grand": True}])
        ymerged, ypcount, ymcount, ypmaps, _ = homr_merge.merge_pages_with_maps([yv1, yv2, yv3])
        self.assertEqual((ypcount, ymcount), (3, 6))
        self.assertEqual(len(ymerged.findall("part")), 4)
        self.assertEqual(ypmaps[0], {0: 3})
        # Bass F voice on p2 aligns to canonical F slot (index 2), NOT Voice 2 (index 1)
        self.assertEqual(ypmaps[1], {0: 0, 1: 2, 2: 3})
        self.assertEqual(ypmaps[2], {0: 0, 1: 1, 2: 2, 3: 3})

        # 4) Brace-missed fallback: p2 has [G voice, G upper, F lower] -> merges bottom G+F into Piano
        bm2 = _write_page("bm2.musicxml", [{"clef": "G", "step": "C"}, {"clef": "G", "step": "E"}, {"clef": "F", "step": "G"}])
        bmerged, _, _, bpmaps, _ = homr_merge.merge_pages_with_maps([fd1, bm2])
        self.assertEqual(len(bmerged.findall("part")), 2)
        self.assertEqual(len(bmerged.findall("part")[1].findall("./measure/note[staff='2']/pitch")), 4)
        self.assertEqual(bpmaps[1], {0: 0, 1: 1, 2: 1})

        # 4b) _merge_two_single_parts_to_grand edge cases:
        #     (a) upper has fewer measures than lower -> no <backup> on missing upper measure
        #     (b) upper uses voice="2" -> backup_dur > 0 emitted
        import xml.etree.ElementTree as ET
        def _mk_single_part(pid: str, measures_spec: List[Dict[str, Any]]) -> Dict[str, Any]:
            ms = []
            for idx, mspec in enumerate(measures_spec):
                m = ET.Element("measure", number=str(idx + 1))
                if idx == 0:
                    attr = ET.SubElement(m, "attributes")
                    ET.SubElement(attr, "divisions").text = "2"
                n = ET.SubElement(m, "note")
                pt = ET.SubElement(n, "pitch")
                ET.SubElement(pt, "step").text = mspec.get("step", "C")
                ET.SubElement(pt, "octave").text = mspec.get("octave", "4")
                ET.SubElement(n, "duration").text = str(mspec.get("duration", 8))
                ET.SubElement(n, "voice").text = mspec.get("voice", "1")
                ET.SubElement(n, "type").text = "whole"
                ms.append(m)
            return {
                "index": 0,
                "id": pid,
                "score_part": ET.Element("score-part", id=pid),
                "is_grand": False,
                "primary_clef": "G",
                "measures": ms,
            }

        upper_short = _mk_single_part("P1", [{"voice": "2", "duration": 8}])
        lower_long = _mk_single_part("P2", [{"voice": "1", "duration": 8, "octave": "3"}, {"voice": "1", "duration": 8, "octave": "3"}])
        merged_edge = homr_merge._merge_two_single_parts_to_grand(upper_short, lower_long)
        edge_ms = merged_edge["measures"]
        self.assertEqual(len(edge_ms), 2)
        m1_bk = edge_ms[0].find("backup")
        self.assertIsNotNone(m1_bk)
        self.assertEqual(m1_bk.findtext("duration"), "8")
        self.assertIsNone(edge_ms[1].find("backup"))

        # 5) REHEARSAL_PROGRESS streaming consumed by server.py
        prog_script = os.path.join(self.tmpdir.name, "fake_progress.py")
        with open(prog_script, "w", encoding="utf-8") as fp:
            fp.write(
                "import json, os, sys, time, xml.etree.ElementTree as ET\n"
                "out = sys.argv[sys.argv.index('-output') + 1]\n"
                "print('REHEARSAL_PROGRESS ' + json.dumps({'pct': 33, 'stage': 'running_omr', 'detail': 'Reading page 1 of 3', 'page': 1, 'totalPages': 3}), flush=True)\n"
                "print('REHEARSAL_PROGRESS ' + json.dumps({'pct': 66, 'stage': 'running_omr', 'detail': 'Reading page 2 of 3', 'page': 2, 'totalPages': 3}), flush=True)\n"
                "with open(os.path.join(out, 'input.musicxml'), 'w', encoding='utf-8') as f:\n"
                "    f.write('<score-partwise version=\"4.0\"><part-list><score-part id=\"P1\"><part-name>Voice</part-name></score-part></part-list><part id=\"P1\"><measure number=\"1\"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure></part></score-partwise>')\n"
            )
        _srv, base = self._start_omr_server(
            engine_cmd=[sys.executable, prog_script],
            job_timeout=15.0,
            subdir="data_rehearsal_progress",
            preprocess=False,
        )
        body, ctype = build_multipart(
            {"scanMode": "notes-only"},
            ("file", "prog.png", "image/png", b"\x89PNG\r\n\x1a\nFAKE_PROGRESS_PNG"),
        )
        st, _h, created = http_post_raw_json(base, "/api/scan/jobs", body, {"Content-Type": ctype})
        self.assertEqual(st, 202)
        job = self._poll_job(base, created["jobId"], timeout=10.0)
        self.assertEqual(job["status"], "completed")
        self.assertEqual(job["totalPages"], 3)
        self.assertEqual(job["currentPage"], 2)

        # 6) While it reads, the scanning screen is told which lines are done
        line_script = os.path.join(self.tmpdir.name, "fake_lines.py")
        go_on = os.path.join(self.tmpdir.name, "lines_seen")
        with open(prog_script, encoding="utf-8") as fp:
            finish = fp.read().split("flush=True)\n")[-1]
        with open(line_script, "w", encoding="utf-8") as fp:
            fp.write(
                "import json, os, sys, time\n"
                "out = sys.argv[sys.argv.index('-output') + 1]\n"
                "say = lambda **e: print('REHEARSAL_PROGRESS ' + json.dumps(dict(e, pct=30, stage='running_omr', page=1, totalPages=1)), flush=True)\n"
                "say(staffBoxes=[{'x': .1, 'y': .1, 'w': .8, 'h': .05}, {'x': .1, 'y': .3, 'w': .8, 'h': .05}], staffIndex=0, staffTotal=2)\n"
                "say(staffIndex=1, staffDone=1, staffNotes=[{'x': .2, 'y': .12, 's': 0}])\n"
                f"end = time.time() + 10\nwhile not os.path.exists({go_on!r}) and time.time() < end: time.sleep(.02)\n"
                + finish
            )
        _srv, base = self._start_omr_server(
            engine_cmd=[sys.executable, line_script], job_timeout=15.0, subdir="data_line_progress", preprocess=False)
        body, ctype = build_multipart(
            {"scanMode": "notes-only"}, ("file", "lines.png", "image/png", b"\x89PNG\r\n\x1a\nFAKE_LINES_PNG"))
        st, _h, created = http_post_raw_json(base, "/api/scan/jobs", body, {"Content-Type": ctype})
        self.assertEqual(st, 202)
        live = {}
        deadline = time.time() + 8
        while time.time() < deadline and not live.get("staffDone"):
            _st, _h, seen = http_json(base, "GET", f"/api/scan/jobs/{created['jobId']}")
            live = seen.get("livePreview") or {}
            time.sleep(0.03)
        open(go_on, "w").close()
        self.assertEqual((len(live.get("staffBoxes", [])), live.get("staffDone"), len(live.get("noteDots", []))), (2, 1, 1))
        job = self._poll_job(base, created["jobId"], timeout=10.0)
        self.assertEqual((job["status"], job["livePreview"]), ("completed", None))

    def _line_role_pages(self, systems, labels=True, name="page", piano="read"):
        """One made-up page: each system is (single-staff lines, bars), every line above a piano.

        A line is (letter, words, label) and maybe a clef. Lines fill the page's parts from the
        top, as HOMR does. piano "missed" prints it as two loose staffs, and None leaves it out.
        """
        if piano == "missed":
            systems = [(lines + [("E", False, None), ("E", False, None, "F")], bars) for lines, bars in systems]
        width = height = 1000
        most = max(len(lines) for lines, _ in systems)
        parts = [[] for _ in range(most + 1)]
        staffs, printed = [], []

        def say(x, y, *words):
            tokens = []
            for word in words:
                tokens.append({"text": word, "box": [x, y - 5, 8 * len(word), 10], "hyphen": False})
                x += 8 * len(word) + 4
            printed.append({"text": " ".join(words), "tokens": tokens})

        clefs = [next((l[i][3] for l, _ in systems if len(l) > i and len(l[i]) > 3), "G") for i in range(most)]

        def bar(notes, y, step, divisions, first, clef="G"):
            head = (
                f"<attributes><divisions>{divisions}</divisions><key><fifths>1</fifths></key>"
                "<time><beats>4</beats><beat-type>4</beat-type></time>"
                f"<clef><sign>{clef}</sign><line>{4 if clef == 'F' else 2}</line></clef></attributes>" if first else ""
            )
            if notes is None:
                return f'<measure>{head}<note><rest measure="yes"/><duration>{4 * divisions}</duration></note></measure>'
            return "<measure>" + head + "".join(
                f"<note><!--imgpos: {x}, {y}--><pitch><step>{step}</step><octave>5</octave></pitch>"
                f"<duration>{divisions}</duration><voice>1</voice></note>" for x in notes
            ) + "</measure>"

        y = 100
        for lines, count in systems:
            xs = [[150 + int(800 / count * (b + n / 4)) for n in range(4)] for b in range(count)]
            for index in range(most):
                # Each line writes its note lengths differently, as separate scanned staffs do.
                divisions = 2 + index
                if index >= len(lines):
                    parts[index] += [bar(None, 0, "C", divisions, not parts[index] and b == 0, clefs[index]) for b in range(count)]
                    continue
                step, words, label = lines[index][:3]
                staffs.append(f"0 0.5 {y / height} 0.8 0.03")
                if label and labels:
                    say(120, y - 27, *label.split())
                if words:
                    for b in range(count):
                        for x in xs[b]:
                            say(x - 8, y + 30, "la")
                parts[index] += [bar(xs[b], y, step, divisions, not parts[index] and b == 0, clefs[index]) for b in range(count)]
                y += 80
            if piano != "read":
                y += 40
                continue
            staffs.append(f"1 0.5 {(y + 20) / height} 0.8 0.08")
            for b in range(count):
                first = not parts[most]
                parts[most].append(
                    bar(xs[b], y + 20, "E", 1, first).replace(
                        "<clef><sign>G</sign>", '<staves>2</staves><clef number="2"><sign>F</sign><line>4</line></clef>'
                        '<clef number="1"><sign>G</sign>'))
            y += 110
        names = ["Voice"] * most + ["Piano"]
        if piano != "read":
            parts, names = parts[:most], names[:most]
        xml = "<score-partwise><part-list>" + "".join(
            f'<score-part id="P{i + 1}"><part-name>{name}</part-name><score-instrument id="I{i + 1}"><instrument-sound>'
            f'{"voice" if name == "Voice" else "keyboard.piano"}</instrument-sound></score-instrument></score-part>'
            for i, name in enumerate(names)
        ) + "</part-list>" + "".join(
            f'<part id="P{i + 1}">{"".join(bars)}</part>' for i, bars in enumerate(parts)
        ) + "</score-partwise>"
        path = os.path.join(self.tmpdir.name, name + ".musicxml")
        with open(path, "w", encoding="utf-8") as handle:
            handle.write(xml)
        ocr = {"width": width, "height": height, "lines": printed}
        return path, {"ocr": ocr, "staffs": "\n".join(staffs), "page": 3}, xml

    # The hard case: voices, then an instrument alone, then the instrument above the voices, then voices.
    _MIXED = [
        ([("A", True, None)], 2),
        ([("F", False, "C Instrument")], 2),
        ([("F", False, "C Instrument"), ("A", True, "All voices in unison")], 2),
        ([("A", True, None)], 2),
    ]

    def test_20b_instrument_lines_get_their_own_part_system_by_system(self) -> None:
        import homr_merge

        path, words, _xml = self._line_role_pages(self._MIXED)
        info: Dict[str, Any] = {}
        root, _, bars, maps, counts = homr_merge.merge_pages_with_maps([path], page_words=[words], line_info=info)
        self.assertEqual((bars, counts), (8, [8]))
        self.assertEqual([e.text for e in root.findall("part-list/score-part/part-name")],
                         ["C Instrument", "Voice", "Piano"])
        self.assertNotIn("voice", root.findtext("part-list/score-part/score-instrument/instrument-sound"))

        def steps(part):
            return ["".join(sorted({s.text for s in m.findall("note/pitch/step")})) for m in part.findall("measure")]

        parts = root.findall("part")
        self.assertEqual(steps(parts[0]), ["", "", "F", "F", "F", "F", "", ""])
        self.assertEqual(steps(parts[1]), ["A", "A", "", "", "A", "A", "A", "A"])
        self.assertEqual(steps(parts[2]), ["E"] * 8)
        # Bars from staffs with different note lengths still add up to four beats.
        for part in parts:
            divisions = 0
            for measure in part.findall("measure"):
                divisions = int(measure.findtext("attributes/divisions") or divisions)
                length = sum(int(n.findtext("duration")) for n in measure.findall("note") if n.findtext("staff") != "2")
                self.assertEqual(length, 4 * divisions)
        self.assertEqual(info["lineQuestions"], [])
        self.assertEqual(info["instrumentParts"], [0])
        self.assertEqual(info["barMaps"][0][0], {0: 1, 2: 2})
        self.assertEqual(info["barMaps"][0][4], {0: 0, 1: 1, 2: 2})

    def test_20c_no_printed_instrument_or_none_keeps_the_old_merge(self) -> None:
        import xml.etree.ElementTree as ET
        import homr_merge

        path, words, _xml = self._line_role_pages(self._MIXED)
        plain = homr_merge.merge_pages_with_maps([path])
        info: Dict[str, Any] = {}
        off = homr_merge.merge_pages_with_maps([path], hints={"otherLines": "none"}, page_words=[words], line_info=info)
        self.assertEqual(ET.tostring(off[0]), ET.tostring(plain[0]))
        path, words, _xml = self._line_role_pages(self._MIXED, labels=False)
        auto = homr_merge.merge_pages_with_maps([path], page_words=[words], line_info=info)
        self.assertEqual(ET.tostring(auto[0]), ET.tostring(plain[0]))
        self.assertEqual(auto[1:], plain[1:])
        self.assertEqual(info, {})

    def test_20d_a_guessed_line_becomes_a_question(self) -> None:
        import homr_merge

        path, words, _xml = self._line_role_pages([
            ([("F", False, None)], 2),
            ([("F", False, None), ("A", True, "All voices")], 2),
            ([("F", False, "Flute")], 2),
        ])
        info: Dict[str, Any] = {}
        root = homr_merge.merge_pages_with_maps([path], page_words=[words], line_info=info)[0]
        self.assertEqual(root.findtext("part-list/score-part/part-name"), "Flute")
        self.assertEqual(info["lineQuestions"], [{
            "startBar": 0, "endBar": 1, "page": 3, "staffIndex": 0, "lineIndex": 0,
            "partIndex": 0, "otherPartIndex": 1, "guess": "instrument", "kind": "instrument",
        }])

    def test_20e_line_names_are_not_mistaken_for_lyrics(self) -> None:
        from homr_merge import _read_label

        for text in ("C Instrument", "Flute", "Violin", "Hand Drum", "Flute or Violin"):
            self.assertEqual(_read_label(text.split())["role"], "instrument", text)
        for text in ("All voices in unison", "Unison", "Soprano"):
            self.assertEqual(_read_label(text.split())["role"], "voice", text)
        for text in ("Trumpet shall sound", "All in white", "Voices", "a tempo", "Fl", "horn", "Piano"):
            self.assertIsNone(_read_label(text.split()), text)
        self.assertEqual(_read_label(["Fl"], in_margin=True)["name"], "Flute")

    def test_20f_lyrics_follow_bars_between_the_voice_and_instrument_parts(self) -> None:
        import copy
        import xml.etree.ElementTree as ET
        import homr_merge
        from homr_vision import rematch_lyrics

        path, words, xml = self._line_role_pages(self._MIXED)
        info: Dict[str, Any] = {}
        root, _, _, maps, counts = homr_merge.merge_pages_with_maps([path], page_words=[words], line_info=info)
        geometry = json.loads(json.dumps({
            "partIds": ["P1", "P2", "P3"], "partMaps": maps, "measureCounts": counts,
            "sourcePages": [{"xml": xml, "staffs": words["staffs"], "page": 3}],
            "pages": [dict(words["ocr"], page=1)], **info,
        }))

        def sung(score, *sources):
            result, _ = rematch_lyrics(ET.tostring(score, encoding="unicode"), geometry, self.tmpdir.name, None, {}, *sources)
            parts = ET.fromstring(result).findall("part")
            self.assertLessEqual({t.text for p in parts for t in p.findall("measure/note/lyric/text")}, {"la"})
            return [[i for i, m in enumerate(p.findall("measure")) if m.find("note/lyric") is not None] for p in parts]

        self.assertEqual(sung(copy.deepcopy(root)), [[], [0, 1, 4, 5, 6, 7], []])

        # The teacher moves the first two bars to the instrument, then puts them back.
        moved = copy.deepcopy(root)
        top, voice = moved.findall("part")[:2]
        sources = [[part] * 8 for part in range(3)]
        for bar in (0, 1):
            top[bar], voice[bar] = voice[bar], top[bar]
            sources[0][bar], sources[1][bar] = 1, 0
        self.assertEqual(sung(moved, [list(range(8))] * 3, sources), [[], [4, 5, 6, 7], []])
        self.assertEqual(sung(copy.deepcopy(root), [list(range(8))] * 3, [[p] * 8 for p in range(3)]),
                         [[], [0, 1, 4, 5, 6, 7], []])
        with self.assertRaises(ValueError):
            sung(copy.deepcopy(root), [list(range(8))] * 3, [[0] * 8, [0] * 8, [2] * 8])

        # A voice line first scanned into the instrument part takes its words once it is moved to the voices.
        geometry["barMaps"][0][0] = geometry["barMaps"][0][1] = {"0": 0, "2": 2}
        self.assertEqual(sung(copy.deepcopy(root), [list(range(8))] * 3, sources), [[], [0, 1, 4, 5, 6, 7], []])

    def test_20g_line_questions_are_kept_with_the_job(self) -> None:
        question = {"startBar": 0, "endBar": 4, "page": 3, "staffIndex": 0,
                    "partIndex": 0, "otherPartIndex": 1, "guess": "instrument"}
        script = os.path.join(self.tmpdir.name, "fake_lines.py")
        with open(script, "w", encoding="utf-8") as handle:
            handle.write(
                "import json, os, sys\n"
                "out = sys.argv[sys.argv.index('-output') + 1]\n"
                "open(os.path.join(out, 'input.musicxml'), 'w').write('<score-partwise version=\"4.0\"><part-list>"
                "<score-part id=\"P1\"><part-name>Voice</part-name></score-part></part-list><part id=\"P1\">"
                "<measure number=\"1\"><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note>"
                "</measure></part></score-partwise>')\n"
                f"json.dump({{'pages': [], 'sourcePages': [], 'lineQuestions': [{question!r}]}}, "
                "open(os.path.join(out, 'input.lyrics-ocr.json'), 'w'))\n"
            )
        _srv, base = self._start_omr_server(
            engine_cmd=[sys.executable, script], job_timeout=15.0, subdir="data_line_questions", preprocess=False)
        body, ctype = build_multipart(
            {"scanMode": "notes-only", "hints": json.dumps({"otherLines": "instrument"})},
            ("file", "lines.png", "image/png", b"\x89PNG\r\n\x1a\nFAKE_LINES_PNG"))
        _st, _h, created = http_post_raw_json(base, "/api/scan/jobs", body, {"Content-Type": ctype})
        self._poll_job(base, created["jobId"], timeout=10.0)
        reopened = self._poll_job(base, created["jobId"], timeout=10.0)
        self.assertEqual(reopened["lineQuestions"], [question])
        self.assertEqual(reopened["hints"]["otherLines"], "instrument")

    def _merged_lines(self, *pages, hints=None):
        """Merge made-up pages; returns {part name: letters per bar}, the line info, and the score."""
        import homr_merge

        info: Dict[str, Any] = {}
        root = homr_merge.merge_pages_with_maps(
            [p[0] for p in pages], hints=hints, page_words=[p[1] for p in pages], line_info=info)[0]
        letters = {}
        for name, part in zip(root.findall("part-list/score-part/part-name"), root.findall("part")):
            letters[name.text] = "".join(m.findtext("note/pitch/step") or "-" for m in part.findall("measure"))
        return letters, info, root

    def _assert_plain_merge(self, *pages, hints=None):
        import xml.etree.ElementTree as ET
        import homr_merge

        letters, info, root = self._merged_lines(*pages, hints=hints)
        plain = homr_merge.merge_pages_with_maps([p[0] for p in pages], hints=hints)[0]
        self.assertEqual(ET.tostring(root), ET.tostring(plain))
        self.assertEqual(info, {})
        self.assertNotIn("rehearsal-lines", ET.tostring(root, encoding="unicode"))
        return letters

    def test_20h_two_named_instruments_never_trade_places(self) -> None:
        named = [("F", False, "Flute"), ("C", False, "Clarinet"), ("A", True, None)]
        later = [("F", False, None), ("C", False, None), ("A", True, None)]
        letters, info, _ = self._merged_lines(self._line_role_pages([(named, 2), (later, 2), (later, 2)]))
        self.assertEqual(letters, {"Flute": "FFFFFF", "Clarinet": "CCCCCC", "Voice": "AAAAAA", "Piano": "EEEEEE"})
        self.assertEqual(info["lineQuestions"], [])
        # When the lower one is named alone first, the parts still follow the printed order.
        letters, _, _ = self._merged_lines(self._line_role_pages([([named[1]], 2), (named, 2)]))
        self.assertEqual(list(letters), ["Flute", "Clarinet", "Voice", "Piano"])
        self.assertEqual((letters["Flute"], letters["Clarinet"]), ("--FF", "CCCC"))

    def test_20i_missed_piano_brace_is_joined_or_left_alone_like_the_plain_merge(self) -> None:
        lines = [("F", False, "Flute"), ("A", True, None)]
        letters, _, _ = self._merged_lines(
            self._line_role_pages([(lines, 2)], piano="missed"), hints={"setup": "choir-piano"})
        self.assertEqual(letters, {"Flute": "FF", "Voice": "AA", "Piano": "EE"})
        letters, _, _ = self._merged_lines(
            self._line_role_pages([(lines + [("B", True, None, "F")], 2)], piano=None), hints={"setup": "choir-acappella"})
        self.assertEqual(letters, {"Flute": "FF", "Voice 1": "AA", "Voice 2": "BB"})
        # Without a piano in the setup, the bottom treble and bass lines are singers and must stay.
        first = self._line_role_pages([(lines, 2)], name="one")
        second = self._line_role_pages([(lines + [("B", True, None, "F")], 2)], name="two", piano=None)
        # The page that does have a piano staff keeps it, whatever the setup says.
        letters, _, _ = self._merged_lines(first, second, hints={"setup": "choir-acappella"})
        self.assertEqual(letters, {"Flute": "FFFF", "Voice 1": "AAAA", "Voice 2": "--BB", "Piano": "EE--"})

    def test_20j_any_unplaced_line_or_planning_slip_keeps_the_plain_merge(self) -> None:
        from unittest import mock
        import homr_merge

        page = self._line_role_pages(self._MIXED)
        self.assertIn("C Instrument", self._merged_lines(page)[0])
        real = homr_merge._bar_slots

        def spoiled(change):
            def bar_slots(*args):
                return [change(dict(slots)) for slots in real(*args) or []] or None
            return bar_slots

        for change in (lambda s: {k: v for k, v in s.items() if k}, lambda s: {k: 1 for k in s}):
            with mock.patch.object(homr_merge, "_bar_slots", spoiled(change)):
                self._assert_plain_merge(page)
        for name in ("_plan_line_roles", "_assign_roles", "_line_questions", "_piano_slots"):
            with mock.patch.object(homr_merge, name, side_effect=KeyError(3)):
                self._assert_plain_merge(page)

    def test_20k_bass_clef_choir_staff_stays_with_the_voices(self) -> None:
        choir = [("A", True, None), ("B", False, None, "F")]
        first = self._line_role_pages([([("F", False, "Flute"), ("A", True, None), ("B", False, None, "F")], 2)], name="one")
        second = self._line_role_pages([(choir, 2), (choir, 2)], name="two")
        letters, info, _ = self._merged_lines(first, second)
        self.assertEqual(letters, {"Flute": "FF----", "Voice 1": "AAAAAA", "Voice 2": "BBBBBB", "Piano": "EEEEEE"})
        self.assertEqual(info["lineQuestions"], [])

    def test_20l_a_cue_above_sung_words_does_not_make_an_instrument(self) -> None:
        cue = ([("A", True, "Tambourine"), ("B", True, None)], 2)
        plain = ([("A", True, None), ("B", True, None)], 2)
        self._assert_plain_merge(self._line_role_pages([cue, plain]))
        # With a real instrument elsewhere the line stays sung, keeps its words, and is asked about.
        letters, info, root = self._merged_lines(self._line_role_pages([cue, ([("F", False, "Drum")], 2)]))
        self.assertEqual((letters["Drum"], letters["Voice 1"], letters["Voice 2"]), ("--FF", "AA--", "BB--"))
        self.assertEqual([(q["guess"], q["kind"], q["startBar"], q["endBar"], q["lineIndex"])
                          for q in info["lineQuestions"]], [("voice", "percussion", 0, 1, 0)])
        import xml.etree.ElementTree as ET
        from homr_vision import add_lyrics
        page = self._line_role_pages([cue, ([("F", False, "Drum")], 2)])
        from pathlib import Path
        image = Path(self.tmpdir.name) / "cue.png"
        image.with_suffix(".txt").write_text(page[1]["staffs"])
        image.with_suffix(".ocr.json").write_text(json.dumps(page[1]["ocr"]))
        score = Path(self.tmpdir.name) / "cue-score.musicxml"
        ET.ElementTree(root).write(score)
        source = ET.fromstring(page[2], parser=ET.XMLParser(target=ET.TreeBuilder(insert_comments=True)))
        add_lyrics(score, [(image, source)], page_part_maps=[{}], page_measure_counts=[4],
                   page_bar_maps=info["barMaps"], instrument_parts=info["instrumentParts"], piano_parts=info["pianoParts"])
        names = [e.text for e in root.findall("part-list/score-part/part-name")]
        words = {n: len(p.findall("measure/note/lyric")) for n, p in zip(names, ET.parse(score).findall("part"))}
        self.assertEqual(words, {"Drum": 0, "Voice 1": 8, "Voice 2": 8, "Piano": 0})

    def test_20m_two_staff_choir_beside_an_instrument_keeps_its_words(self) -> None:
        import xml.etree.ElementTree as ET
        from homr_vision import accompaniment_parts

        page = self._line_role_pages([([("F", False, "Flute"), ("A", True, None)], 4)])
        _, info, root = self._merged_lines(page)
        score = ET.ElementTree(root)
        self.assertEqual(info["pianoParts"], [2])  # no words anywhere near its staffs
        self.assertEqual(accompaniment_parts(score, instrument_parts=[0], piano_parts=[2]), {"P3"})
        self.assertEqual(accompaniment_parts(score, instrument_parts=[0]), set())
        # The same staffs with words between them are a choir.
        rows = [line.split() for line in page[1]["staffs"].splitlines()]
        y = next(float(row[2]) for row in rows if row[0] == "1") * 1000
        page[1]["ocr"]["lines"].append({"text": "la", "tokens": [
            {"text": "la", "box": [150 + 50 * n, y - 5, 16, 10], "hyphen": False} for n in range(14)]})
        self.assertEqual(self._merged_lines(page)[1]["pianoParts"], [])

    def test_20n_ordinary_choral_shapes_merge_as_before(self) -> None:
        s, a, t, b = ("A", True, None), ("B", True, None), ("C", True, None), ("D", True, None, "F")
        for systems in (
            [([s, a, t, b], 2), ([s, a, t, b], 2)],
            [([s], 2), ([s], 2)],
            [([s, a], 2), ([s], 2), ([s, a], 2)],
            [([s], 2), ([s, a], 2), ([s, a, t], 2)],
            [([("A", True, "Soprano"), ("B", True, "Alto")], 2), ([("A", False, None)], 2), ([s, a], 2)],
        ):
            for piano in ("read", None):
                self._assert_plain_merge(self._line_role_pages(systems, piano=piano))

    def test_20o_unsure_lines_stay_voices_and_each_gets_its_own_way_out(self) -> None:
        both = [("F", False, "Flute"), ("C", False, "Clarinet"), ("A", True, None), ("B", True, None)]
        unnamed = [("A", False, None), ("B", False, None)]
        letters, info, _ = self._merged_lines(self._line_role_pages([(both, 2), (unnamed, 2)]))
        self.assertEqual((letters["Voice 1"], letters["Voice 2"]), ("AAAA", "BBBB"))
        questions = info["lineQuestions"]
        self.assertEqual([(q["guess"], q["lineIndex"], q["staffIndex"], q["partIndex"]) for q in questions],
                         [("voice", 0, 5, 2), ("voice", 1, 6, 3)])
        self.assertEqual({q["otherPartIndex"] for q in questions}, {0, 1})

    def test_20q_an_extra_wordless_line_above_a_full_choir_is_the_instrument(self) -> None:
        choir = [("A", True, None), ("B", True, None)]
        for systems, hints, name in (
            ([(choir, 2), ([("F", False, None)] + choir, 2)], {"otherLines": "instrument"}, "Instrument"),
            ([([("F", False, "Flute")] + choir, 2), (choir, 2), ([("F", False, None)] + choir, 2)], None, "Flute"),
        ):
            letters, info, _ = self._merged_lines(self._line_role_pages(systems), **({"hints": hints} if hints else {}))
            bars = 2 * len(systems)
            self.assertEqual((letters["Voice 1"], letters["Voice 2"]), ("A" * bars, "B" * bars))
            self.assertEqual(letters[name][-4:], "--FF")
            self.assertEqual([(q["startBar"], q["guess"]) for q in info["lineQuestions"]], [(bars - 2, "instrument")])

    def test_20r_lines_beyond_the_counted_singers_are_the_others(self) -> None:
        # A second percussion line, some of it spoken, must not push the singers down a part.
        choir = [("A", True, None), ("B", True, None)]
        pages = self._line_role_pages([
            ([("F", False, None)] + choir, 2),
            ([("F", False, None), ("G", False, None)] + choir, 2),
            ([("F", False, None)] + choir, 2)])
        hints = {"setup": "choir-piano", "voiceCount": 2, "otherLines": "percussion"}
        letters, info, _ = self._merged_lines(pages, hints=hints)
        self.assertEqual(letters, {"Percussion": "FFFFFF", "Percussion 2": "--GG--",
                                   "Voice 1": "AAAAAA", "Voice 2": "BBBBBB", "Piano": "EEEEEE"})
        self.assertEqual(info["lineQuestions"], [])
        self.assertNotIn("lineCheck", info)
        # Every line is sung, so the count was wrong: none of them is called percussion.
        sung = self._line_role_pages([([("C", True, None)] + choir, 2)])
        letters, info, _ = self._merged_lines(sung, hints=hints)
        self.assertEqual(letters, {"Voice 1": "CC", "Voice 2": "AA", "Voice 3": "BB", "Piano": "EE"})
        self.assertEqual(info["lineCheck"]["found"], 3)

    def test_20p_sorted_scores_are_marked_for_the_editor(self) -> None:
        import xml.etree.ElementTree as ET

        page = self._line_role_pages(self._MIXED)
        field = "identification/miscellaneous/miscellaneous-field[@name='rehearsal-lines']"
        self.assertEqual(self._merged_lines(page)[2].findtext(field), "[]")
        kept = page[2].replace("<part-list>", '<identification><creator type="composer">X</creator><miscellaneous>'
                               '<miscellaneous-field name="other">1</miscellaneous-field></miscellaneous></identification><part-list>')
        with open(page[0], "w", encoding="utf-8") as handle:
            handle.write(kept)
        root = self._merged_lines(page)[2]
        self.assertEqual(root.findtext(field), "[]")
        self.assertEqual(len(root.findall("identification/miscellaneous")), 1)
        self.assertEqual(len(root.findall("identification/miscellaneous/miscellaneous-field")), 2)
        self.assertEqual(ET.tostring(root).count(b"rehearsal-lines"), 1)

    # 21. Selected page slicing, scan hints normalization, cache key isolation, and env propagation
    def test_21_pages_slicing_and_scan_hints(self) -> None:
        import shutil
        import subprocess

        # 1) Pure helpers
        self.assertEqual(omr_server.normalize_selected_pages("2-4, 6"), [2, 3, 4, 6])
        self.assertEqual(omr_server.normalize_selected_pages([3, 1, 3]), [1, 3])
        self.assertEqual(omr_server.normalize_selected_pages(""), [])
        self.assertEqual(omr_server.normalize_selected_pages("[5, 2, 2]"), [2, 5])
        self.assertEqual(omr_server.normalize_selected_pages("1-999"), list(range(1, 501)))

        default_hints = omr_server.normalize_scan_hints({})
        self.assertEqual(
            default_hints,
            {"setup": "auto", "voiceCount": None, "keyMode": "auto", "meterMode": "auto", "pickupMode": "auto", "pickupQ": None, "otherLines": "auto"},
        )
        self.assertFalse(omr_server.has_custom_scan_hints(default_hints))
        self.assertFalse(omr_server.has_custom_scan_hints(None))

        custom_hints = omr_server.normalize_scan_hints(
            '{"setup":"CHOIR-PIANO","voiceCount":2,"keyMode":"single","meterMode":"changes"}'
        )
        self.assertEqual(
            custom_hints,
            {"setup": "choir-piano", "voiceCount": 2, "keyMode": "single", "meterMode": "changes", "pickupMode": "auto", "pickupQ": None, "otherLines": "auto"},
        )
        self.assertTrue(omr_server.has_custom_scan_hints(custom_hints))
        pickup_hints = omr_server.normalize_scan_hints({"pickupMode": "pickup", "pickupQ": 0.5})
        self.assertEqual(pickup_hints["pickupQ"], 0.5)
        self.assertIsNone(omr_server.normalize_scan_hints({"pickupMode": "full", "pickupQ": 0.5})["pickupQ"])

        self.assertEqual(omr_server.normalize_scan_hints({"otherLines": "Both"})["otherLines"], "both")
        self.assertEqual(omr_server.normalize_scan_hints({"otherLines": "tuba"})["otherLines"], "auto")
        # Verified scans saved before this choice existed must still be found.
        self.assertNotIn("otherLines", omr_server.scan_cache_key("h", "full", None, {"voiceCount": 2}))
        self.assertIn("otherLines", omr_server.scan_cache_key("h", "full", None, {"otherLines": "none"}))
        bad_hints = omr_server.normalize_scan_hints(
            {"setup": "bogus", "voiceCount": 9, "keyMode": "weird", "meterMode": ""}
        )
        self.assertEqual(bad_hints, default_hints)

        # 2) Cache key legacy equality and isolation
        h = "a" * 64
        self.assertEqual(omr_server.scan_cache_key(h, "full"), h)
        self.assertEqual(omr_server.scan_cache_key(h, "full", [], {}), h)
        self.assertEqual(omr_server.scan_cache_key(h, "notes-only", "", default_hints), f"{h}:notes-only")
        k_pages = omr_server.scan_cache_key(h, "notes-only", "2,3", None)
        k_hints = omr_server.scan_cache_key(h, "notes-only", None, custom_hints)
        k_both = omr_server.scan_cache_key(h, "notes-only", "2,3", custom_hints)
        self.assertEqual(len({f"{h}:notes-only", k_pages, k_hints, k_both}), 4)
        self.assertEqual(
            omr_server.scan_cache_key(h, "notes-only", "3,2", custom_hints),
            k_both,
        )

        # 3) HTTP POST multipart with pages + hints -> GET exposes them, subprocess env receives them when unsliced
        env_log = os.path.join(self.tmpdir.name, "hints_env.json")
        env_script = os.path.join(self.tmpdir.name, "fake_hints_engine.py")
        with open(env_script, "w", encoding="utf-8") as fp:
            fp.write(
                "import json, os, sys\n"
                "out = sys.argv[sys.argv.index('-output') + 1]\n"
                f"with open({env_log!r}, 'w', encoding='utf-8') as ef:\n"
                "    json.dump({\n"
                "        'OMR_SCAN_HINTS': os.environ.get('OMR_SCAN_HINTS'),\n"
                "        'OMR_SELECTED_PAGES': os.environ.get('OMR_SELECTED_PAGES'),\n"
                "    }, ef)\n"
                "with open(os.path.join(out, 'input.musicxml'), 'w', encoding='utf-8') as f:\n"
                "    f.write('<score-partwise version=\"4.0\"><part-list><score-part id=\"P1\"><part-name>Voice</part-name></score-part></part-list><part id=\"P1\"><measure number=\"1\"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure></part></score-partwise>')\n"
            )
        _srv, base = self._start_omr_server(
            engine_cmd=[sys.executable, env_script],
            job_timeout=15.0,
            subdir="data_hints_unsliced",
            preprocess=False,
        )
        hints_payload = '{"setup":"choir-piano","voiceCount":2,"keyMode":"single","meterMode":"changes"}'
        body, ctype = build_multipart(
            {"scanMode": "notes-only", "pages": "2,3", "hints": hints_payload},
            ("file", "multi.pdf", "application/pdf", b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n%%EOF\n"),
        )
        st, _h, created = http_post_raw_json(base, "/api/scan/jobs", body, {"Content-Type": ctype})
        self.assertEqual(st, 202)
        job = self._poll_job(base, created["jobId"], timeout=10.0)
        self.assertEqual(job["status"], "completed")
        self.assertEqual(job["selectedPages"], [2, 3])
        self.assertEqual(job["hints"], custom_hints)

        with open(env_log, "r", encoding="utf-8") as ef:
            captured_env = json.load(ef)
        self.assertEqual(json.loads(captured_env["OMR_SCAN_HINTS"]), custom_hints)
        self.assertEqual(captured_env["OMR_SELECTED_PAGES"], "2,3")

        # 4) Direct preprocess.swift slice verification (if swiftc is available)
        swiftc = shutil.which("swiftc")
        if swiftc:
            prep_src = os.path.join(OMR_DIR, "preprocess.swift")
            prep_bin = os.path.join(self.tmpdir.name, "rehearsal-omr-prep")
            swift_cache = os.path.join(self.tmpdir.name, ".swift-cache-test")
            os.makedirs(swift_cache, exist_ok=True)
            res_build = subprocess.run(
                [swiftc, "-O", "-module-cache-path", swift_cache, prep_src, "-o", prep_bin],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=240.0,  # an empty module cache alone takes over a minute
                check=False,
            )
            self.assertEqual(
                res_build.returncode,
                0,
                msg=res_build.stderr.decode("utf-8", errors="replace"),
            )

            # Build a valid 3-page PDF with distinct text on each page
            pdf_in = os.path.join(self.tmpdir.name, "three_pages.pdf")
            pdf_out = os.path.join(self.tmpdir.name, "sliced_2_3.pdf")
            objs: List[bytes] = [
                b"<< /Type /Catalog /Pages 2 0 R >>",
                b"<< /Type /Pages /Kids [3 0 R 5 0 R 7 0 R] /Count 3 >>",
            ]
            for idx, marker in enumerate(("PAGE_ONE_ALPHA", "PAGE_TWO_BETA", "PAGE_THREE_GAMMA")):
                content_obj_num = 4 + idx * 2
                stream = f"BT /F1 18 Tf 72 700 Td ({marker}) Tj ET".encode("ascii")
                objs.append(
                    (
                        f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
                        f"/Resources << /Font << /F1 9 0 R >> >> /Contents {content_obj_num} 0 R >>"
                    ).encode("ascii")
                )
                objs.append(
                    b"<< /Length " + str(len(stream)).encode("ascii") + b" >>\nstream\n" + stream + b"\nendstream"
                )
            objs.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
            out_buf = bytearray(b"%PDF-1.4\n")
            offsets: List[int] = [0]
            for i, obj in enumerate(objs, start=1):
                offsets.append(len(out_buf))
                out_buf.extend(f"{i} 0 obj\n".encode("ascii") + obj + b"\nendobj\n")
            xref_pos = len(out_buf)
            out_buf.extend(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode("ascii"))
            for off in offsets[1:]:
                out_buf.extend(f"{off:010d} 00000 n \n".encode("ascii"))
            out_buf.extend(
                f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
            )
            with open(pdf_in, "wb") as pf:
                pf.write(out_buf)

            res_slice = subprocess.run(
                [prep_bin, "slice", pdf_in, pdf_out, "2,3"],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=30.0,
                check=False,
            )
            self.assertEqual(
                res_slice.returncode,
                0,
                msg=res_slice.stderr.decode("utf-8", errors="replace"),
            )
            self.assertTrue(os.path.isfile(pdf_out))
            self.assertGreater(os.path.getsize(pdf_out), 0)

            res_text = subprocess.run(
                [prep_bin, "text", pdf_out],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                timeout=30.0,
                check=False,
            )
            self.assertEqual(res_text.returncode, 0, msg=res_text.stderr)
            self.assertNotIn("PAGE_ONE_ALPHA", res_text.stdout)
            self.assertIn("PAGE_TWO_BETA", res_text.stdout)
            self.assertIn("PAGE_THREE_GAMMA", res_text.stdout)

            # Out-of-range page numbers fail cleanly
            res_bad = subprocess.run(
                [prep_bin, "slice", pdf_in, os.path.join(self.tmpdir.name, "bad.pdf"), "99"],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=30.0,
                check=False,
            )
            self.assertEqual(res_bad.returncode, 1)

    # 22. Partial page streaming (REHEARSAL_PAGE_READY + /pages/<n>/(xml|image))
    def test_22_partial_page_streaming_and_endpoints(self) -> None:
        import py_compile

        homr_vision_path = os.path.join(OMR_DIR, "homr_vision.py")
        py_compile.compile(homr_vision_path, doraise=True)

        fake_png = b"\x89PNG\r\n\x1a\nPARTIAL_PAGE_ONE_PNG_DATA"
        page_xml = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<score-partwise version="4.0">'
            '<part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>'
            '<part id="P1"><measure number="1">'
            '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'
            '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>'
            '</measure></part></score-partwise>'
        )
        engine_script = os.path.join(self.tmpdir.name, "fake_partial_engine.py")
        with open(engine_script, "w", encoding="utf-8") as fp:
            fp.write(
                "import json, os, sys\n"
                "out = sys.argv[sys.argv.index('-output') + 1]\n"
                "pdir = os.environ.get('OMR_PARTIAL_DIR', '')\n"
                "if not pdir:\n"
                "    sys.stderr.write('missing OMR_PARTIAL_DIR\\n')\n"
                "    sys.exit(2)\n"
                "os.makedirs(pdir, exist_ok=True)\n"
                f"page_xml = {page_xml!r}\n"
                f"page_png = {fake_png!r}\n"
                "with open(os.path.join(pdir, 'page_1.musicxml'), 'w', encoding='utf-8') as f:\n"
                "    f.write(page_xml)\n"
                "with open(os.path.join(pdir, 'page_1.png'), 'wb') as f:\n"
                "    f.write(page_png)\n"
                "payload = {\n"
                "    'page': 1,\n"
                "    'totalPages': 2,\n"
                "    'measureCount': 1,\n"
                "    'partCount': 1,\n"
                "    'parts': ['Soprano'],\n"
                "    'staffBoxes': [{'x': 0.05, 'y': 0.12, 'w': 0.9, 'h': 0.08}],\n"
                "}\n"
                "print('REHEARSAL_PAGE_READY ' + json.dumps(payload), flush=True)\n"
                "with open(os.path.join(out, 'input.musicxml'), 'w', encoding='utf-8') as f:\n"
                "    f.write(page_xml)\n"
            )

        _srv, base = self._start_omr_server(
            engine_cmd=[sys.executable, engine_script],
            job_timeout=15.0,
            subdir="data_partial_pages",
            preprocess=False,
        )
        body, ctype = build_multipart(
            {"scanMode": "notes-only"},
            ("file", "partial.pdf", "application/pdf", b"%PDF-1.4\n%%EOF\n"),
        )
        st, _h, created = http_post_raw_json(base, "/api/scan/jobs", body, {"Content-Type": ctype})
        self.assertEqual(st, 202)
        job_id = created["jobId"]

        job = self._poll_job(base, job_id, timeout=10.0)
        self.assertEqual(job["status"], "completed")
        self.assertEqual(
            job["partialPages"],
            [
                {
                    "page": 1,
                    "totalPages": 2,
                    "measureCount": 1,
                    "partCount": 1,
                    "parts": ["Soprano"],
                    "staffBoxes": [{"x": 0.05, "y": 0.12, "w": 0.9, "h": 0.08}],
                }
            ],
        )

        st_xml, hdrs_xml, xml_bytes = http_request(base, "GET", f"/api/scan/jobs/{job_id}/pages/1/xml")
        self.assertEqual(st_xml, 200)
        self.assertEqual(hdrs_xml.get("Content-Type"), "application/xml; charset=utf-8")
        self.assertEqual(hdrs_xml.get("Access-Control-Allow-Origin"), "*")
        self.assertIn(b"<part-name>Soprano</part-name>", xml_bytes)

        st_img, hdrs_img, img_bytes = http_request(base, "GET", f"/api/scan/jobs/{job_id}/pages/1/image")
        self.assertEqual(st_img, 200)
        self.assertEqual(hdrs_img.get("Content-Type"), "image/png")
        self.assertEqual(hdrs_img.get("Access-Control-Allow-Origin"), "*")
        self.assertEqual(img_bytes, fake_png)

        for bad_path in (
            f"/api/scan/jobs/{job_id}/pages/99/xml",
            f"/api/scan/jobs/{job_id}/pages/abc/xml",
            f"/api/scan/jobs/{job_id}/pages/0/xml",
        ):
            st_bad, _h_bad, _b_bad = http_request(base, "GET", bad_path)
            self.assertEqual(st_bad, 404, msg=f"expected 404 for {bad_path}")

    # 23. Per-measure bounding boxes from HOMR imgpos XML comments + PNG dimensions
    def test_23_measure_boxes_extraction(self) -> None:
        import struct
        import homr_merge

        png_path = os.path.join(self.tmpdir.name, "page1.png")
        ihdr = struct.pack(">II", 1000, 2000) + b"\x08\x02\x00\x00\x00"
        png_bytes = b"\x89PNG\r\n\x1a\n" + struct.pack(">I", len(ihdr)) + b"IHDR" + ihdr + b"\x00\x00\x00\x00"
        with open(png_path, "wb") as fp:
            fp.write(png_bytes)

        self.assertEqual(homr_merge.png_dimensions(png_path), (1000, 2000))
        self.assertIsNone(homr_merge.png_dimensions(os.path.join(self.tmpdir.name, "missing.png")))

        xml_path = os.path.join(self.tmpdir.name, "page1.musicxml")
        xml_content = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<score-partwise version="4.0">'
            '<part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>'
            '<part id="P1">'
            '<measure number="1">'
            '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'
            '<note><!-- imgpos: 100, 300 --><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>'
            '<note><!-- imgpos: 300, 320 --><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>'
            '</measure>'
            '<measure number="2">'
            '<note><!-- imgpos: 500, 300 --><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>'
            '</measure>'
            '</part>'
            '</score-partwise>'
        )
        with open(xml_path, "w", encoding="utf-8") as fp:
            fp.write(xml_content)

        staff_boxes = [
            {"x": 0.05, "y": 0.10, "w": 0.90, "h": 0.08},
            {"x": 0.05, "y": 0.21, "w": 0.90, "h": 0.08},
            {"x": 0.05, "y": 0.60, "w": 0.90, "h": 0.08},
        ]
        boxes = homr_merge.extract_page_measure_boxes(xml_path, png_path, staff_boxes=staff_boxes)
        self.assertEqual(len(boxes), 2)
        self.assertEqual([b["measureIndex"] for b in boxes], [0, 1])
        self.assertEqual([b["measureNumber"] for b in boxes], ["1", "2"])

        for b in boxes:
            for key in ("x", "y", "w", "h"):
                self.assertGreaterEqual(b[key], 0.0)
                self.assertLessEqual(b[key], 1.0)
            # Grown to cover the staff its notes sit on (y=0.10..0.18 +/- 0.008), not the staves below
            self.assertAlmostEqual(b["y"], 0.092, places=4)
            self.assertAlmostEqual(b["y"] + b["h"], 0.188, places=4)

        self.assertLess(boxes[0]["x"], boxes[1]["x"])
        self.assertAlmostEqual(boxes[0]["x"], 0.08, places=4)
        self.assertAlmostEqual(boxes[0]["w"], 0.25, places=4)
        self.assertAlmostEqual(boxes[1]["x"], 0.48, places=4)
        self.assertAlmostEqual(boxes[1]["w"], 0.08, places=4)

        # Bars printed close together share the gap between them instead of overlapping
        close_xml_path = os.path.join(self.tmpdir.name, "page1_close.musicxml")
        with open(close_xml_path, "w", encoding="utf-8") as fp:
            fp.write(xml_content.replace("imgpos: 500, 300", "imgpos: 320, 300"))
        close = homr_merge.extract_page_measure_boxes(close_xml_path, png_path, staff_boxes=staff_boxes)
        self.assertAlmostEqual(close[0]["x"] + close[0]["w"], 0.31, places=4)
        self.assertAlmostEqual(close[1]["x"], 0.31, places=4)

        # Out-of-range imgpos coordinates must clamp cleanly so x+w <= 1.0 and y+h <= 1.0
        oob_xml_path = os.path.join(self.tmpdir.name, "page1_oob.musicxml")
        oob_xml = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<score-partwise version="4.0">'
            '<part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>'
            '<part id="P1">'
            '<measure number="1">'
            '<note><!-- imgpos: 1200, 2500 --><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>'
            '</measure>'
            '<measure number="2">'
            '<note><!-- imgpos: 0, 0 --><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>'
            '</measure>'
            '</part>'
            '</score-partwise>'
        )
        with open(oob_xml_path, "w", encoding="utf-8") as fp:
            fp.write(oob_xml)
        oob_boxes = homr_merge.extract_page_measure_boxes(oob_xml_path, png_path)
        self.assertEqual(len(oob_boxes), 2)
        for b in oob_boxes:
            self.assertGreaterEqual(b["x"], 0.0)
            self.assertGreaterEqual(b["y"], 0.0)
            self.assertLessEqual(b["x"] + b["w"], 1.0)
            self.assertLessEqual(b["y"] + b["h"], 1.0)

    # 24. Instant job cancellation kills subprocess and frees worker queue
    def test_24_cancel_running_job_frees_worker(self) -> None:
        marker_path = os.path.join(self.tmpdir.name, "slow_started.flag")
        engine_script = os.path.join(self.tmpdir.name, "fake_cancel_engine.py")
        page_xml = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<score-partwise version="4.0">'
            '<part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list>'
            '<part id="P1"><measure number="1">'
            '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'
            '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>'
            '</measure></part></score-partwise>'
        )
        with open(engine_script, "w", encoding="utf-8") as fp:
            fp.write(
                "import json, os, sys, time\n"
                "out = sys.argv[sys.argv.index('-output') + 1]\n"
                "inp = sys.argv[-1]\n"
                "with open(inp, 'rb') as rf:\n"
                "    data = rf.read()\n"
                "if b'SLOW_JOB' in data:\n"
                f"    with open({marker_path!r}, 'w', encoding='utf-8') as mf:\n"
                "        mf.write('started')\n"
                "    end = time.monotonic() + 20.0\n"
                "    while time.monotonic() < end:\n"
                "        print('REHEARSAL_PROGRESS ' + json.dumps({'pct': 25, 'stage': 'running_omr', 'detail': 'Reading slow page…', 'page': 1, 'totalPages': 1}), flush=True)\n"
                "        time.sleep(0.2)\n"
                "os.makedirs(out, exist_ok=True)\n"
                f"with open(os.path.join(out, 'input.musicxml'), 'w', encoding='utf-8') as wf:\n"
                f"    wf.write({page_xml!r})\n"
            )

        data_dir = os.path.join(self.tmpdir.name, "data_cancel_job")
        cfg = omr_server.OMRConfig(
            host="127.0.0.1",
            port=0,
            data_dir=data_dir,
            engine_cmd=[sys.executable, engine_script],
            job_timeout=30.0,
            workers=1,
            preprocess=False,
        )
        if self._use_tcp:
            srv = omr_server.create_server(cfg)
            self._register_server(srv)
            base = f"http://127.0.0.1:{srv.server_address[1]}"
        else:
            service = omr_server.OMRService(cfg)
            stub = _InProcServerStub(service)
            base = f"inproc://omr-{id(stub)}"
            _INPROC_TARGETS[base] = (omr_server.OMRRequestHandler, stub)
            self._inproc_keys.append(base)

        # Unknown job ID returns 404
        st_missing, _h_m, resp_missing = http_json(
            base, "POST", "/api/scan/jobs/deadbeef00/cancel", {}
        )
        self.assertEqual(st_missing, 404)
        self.assertFalse(resp_missing["ok"])
        self.assertEqual(resp_missing["errorCode"], "NOT_FOUND")

        # Submit slow job 1 and wait until its subprocess is running
        body1, ctype1 = build_multipart(
            {"scanMode": "notes-only"},
            ("file", "slow.png", "image/png", b"\x89PNG\r\n\x1a\nSLOW_JOB_1"),
        )
        st1, _h1, created1 = http_post_raw_json(
            base, "/api/scan/jobs", body1, {"Content-Type": ctype1}
        )
        self.assertEqual(st1, 202)
        job1_id = created1["jobId"]

        deadline = time.time() + 5.0
        while time.time() < deadline and not os.path.isfile(marker_path):
            time.sleep(0.05)
        self.assertTrue(os.path.isfile(marker_path), "slow job subprocess did not start in time")

        # Cancel job 1
        st_cancel, hdrs_cancel, resp_cancel = http_json(
            base, "POST", f"/api/scan/jobs/{job1_id}/cancel", {}
        )
        self.assertEqual(st_cancel, 200)
        self.assertEqual(hdrs_cancel.get("Access-Control-Allow-Origin"), "*")
        self.assertTrue(resp_cancel["ok"])
        self.assertEqual(resp_cancel["status"], "cancelled")

        # Submit fast job 2 immediately on the 1-worker queue
        t0 = time.monotonic()
        body2, ctype2 = build_multipart(
            {"scanMode": "notes-only"},
            ("file", "fast.png", "image/png", b"\x89PNG\r\n\x1a\nFAST_JOB_2"),
        )
        st2, _h2, created2 = http_post_raw_json(
            base, "/api/scan/jobs", body2, {"Content-Type": ctype2}
        )
        self.assertEqual(st2, 202)
        job2_id = created2["jobId"]

        job2 = self._poll_job(base, job2_id, timeout=5.0)
        elapsed = time.monotonic() - t0
        self.assertEqual(job2["status"], "completed")
        self.assertLess(elapsed, 5.0, "worker was not freed promptly after cancel")

        # Confirm job 1 stayed cancelled (never flipped to failed or completed)
        st_j1, _hj1, job1 = http_json(base, "GET", f"/api/scan/jobs/{job1_id}")
        self.assertEqual(st_j1, 200)
        self.assertEqual(job1["status"], "cancelled")

    # Voice lines as (note letter, has words, label, clef); the letters show where each line lands.
    _THREE = [("A", True, None), ("B", True, None), ("F", True, None, "F")]
    _FOUR = [("A", True, None), ("B", True, None), ("C", True, None), ("F", True, None, "F")]
    _FIVE = [("A", True, None), ("B", True, None), ("C", True, None), ("D", True, None), ("F", True, None, "F")]

    def _page(self, lines, name, piano="read"):
        return self._line_role_pages([(lines, 2)], name=name, piano=piano)

    def test_25_a_low_voice_count_never_drops_a_line(self) -> None:
        for setup, piano in (("choir-piano", "read"), ("choir-acappella", None)):
            hints = {"setup": setup, "voiceCount": 3}
            four, five = self._page(self._FOUR, "four", piano), self._page(self._FIVE, "five", piano)
            letters, info, _ = self._merged_lines(four, five, hints=hints)
            self.assertEqual([letters[f"Voice {i}"] for i in range(1, 6)],
                             ["AAAA", "BBBB", "CCCC", "--DD", "FFFF"], setup)
            self.assertEqual(info["lineCheck"], {"asked": 3, "found": 5, "pages": [
                {"page": 1, "found": 4}, {"page": 2, "found": 5}]})
            _, info, _ = self._merged_lines(self._page(self._THREE, "three", piano), five, hints=hints)
            self.assertEqual(info["lineCheck"]["pages"], [{"page": 2, "found": 5}])
        letters, info, _ = self._merged_lines(
            self._page(self._FOUR, "four"), hints={"setup": "choir-piano", "voiceCount": 3})
        self.assertEqual(len(letters), 5)
        self.assertEqual(info["lineCheck"], {"asked": 3, "found": 4, "pages": [{"page": 1, "found": 4}]})

    def test_25b_correct_and_short_voice_counts(self) -> None:
        import xml.etree.ElementTree as ET
        import homr_merge

        pages = [self._page(self._THREE, "a")[0], self._page(self._THREE[:1] + self._THREE[2:], "b")[0]]
        hints = {"setup": "choir-piano", "voiceCount": 3}
        info: Dict[str, Any] = {}
        root = homr_merge.merge_pages_with_maps(pages, hints=hints, line_info=info)[0]
        with patch.object(homr_merge, "_determine_master_layout", homr_merge._hinted_layout):
            before = homr_merge.merge_pages_with_maps(pages, hints=hints)[0]
        self.assertEqual(ET.tostring(root), ET.tostring(before))
        self.assertEqual(info, {})
        homr_merge.merge_pages_with_maps(pages, hints=dict(hints, voiceCount=8), line_info=info)
        self.assertEqual(info["lineCheck"], {"asked": 8, "found": 3, "pages": [
            {"page": 1, "found": 3}, {"page": 2, "found": 2}]})

    def test_25c_piano_single_part_and_acappella_keep_extra_staves(self) -> None:
        line = [("A", True, None)]
        letters, _, _ = self._merged_lines(self._page(line, "solo"), hints={"setup": "piano-solo"})
        self.assertEqual(letters, {"Voice": "AA", "Piano": "EE"})
        for setup in ({"setup": "single-part"}, {"setup": "choir-acappella", "voiceCount": 1}):
            letters, _, _ = self._merged_lines(self._page(line, "solo"), hints=setup)
            self.assertEqual(letters, {"Voice": "AA", "Piano": "EE"}, setup)

    def _finished_scan(self):
        """A completed job saved the way scans were before lineCheck existed: four lines, three asked."""
        import xml.etree.ElementTree as ET
        import homr_merge

        srv, base = self._start_omr_server(engine_cmd=[sys.executable, self.fake_cli_path])
        body, ctype = build_multipart(
            {"hints": json.dumps({"setup": "choir-piano", "voiceCount": 3})},
            ("file", "choir.png", "image/png", b"\x89PNG\r\n\x1a\nRELINES"),
        )
        _, _, created = http_post_raw_json(base, "/api/scan/jobs", body, {"Content-Type": ctype})
        job = self._poll_job(base, created["jobId"])
        self.assertIsNone(job["lineCheck"])
        jdir = srv.service._job_dir(job["jobId"])
        _, words, xml = self._page(self._FOUR, "scan")
        os.makedirs(os.path.join(jdir, "partials"), exist_ok=True)
        with open(os.path.join(jdir, "partials", "page_1.musicxml"), "w", encoding="utf-8") as f:
            f.write(xml)
        with open(os.path.join(jdir, "lyrics-ocr.json"), "w", encoding="utf-8") as f:
            json.dump({
                "sourcePages": [{"xml": xml, "staffs": words["staffs"], "page": 1}],
                "pages": [dict(words["ocr"], page=1)],
                "measureCounts": [2], "partMaps": [{"0": 0}], "partIds": ["P1"],
            }, f)
        return srv, base, job, jdir

    @staticmethod
    def _files(folder):
        found = {}
        for root, _, names in os.walk(folder):
            for name in names:
                with open(os.path.join(root, name), "rb") as f:
                    found[os.path.relpath(os.path.join(root, name), folder)] = f.read()
        return found

    def test_26_relines_resorts_saved_pages_and_leaves_corrections_alone(self) -> None:
        srv, base, job, jdir = self._finished_scan()
        url = f"/api/scan/jobs/{job['jobId']}"
        status, _, _ = http_json(base, "POST", url + "/confirm", {
            "correctedXml": job["rawMusicxml"], "flaggedLog": []})
        self.assertEqual(status, 200)
        before = self._files(jdir)
        srv.service._update_job(job["jobId"], selected_pages_json="[4]")

        status, _, after = http_json(base, "POST", url + "/relines", {"hints": {"voiceCount": 3}})
        self.assertEqual(status, 200, after)
        self.assertEqual(after["lineCheck"], {"asked": 3, "found": 4, "pages": [{"page": 4, "found": 4}]})
        self.assertEqual(after["hints"]["setup"], "choir-piano")
        self.assertEqual(after["rawMusicxml"].count("<part id="), 5)
        self.assertIn("<lyric", after["rawMusicxml"])
        self.assertEqual(after["correctedMusicxml"], job["rawMusicxml"])
        self.assertTrue(after["verified"])
        files = self._files(jdir)
        for name in ("corrected.musicxml", "corrected.mxl", "flagged-log.json"):
            self.assertEqual(files[name], before[name])
        self.assertEqual(len(json.loads(files["lyrics-ocr.json"])["partIds"]), 5)

        status, _, again = http_json(base, "POST", url + "/relines", {"hints": {"voiceCount": 4}})
        self.assertEqual(status, 200, again)
        self.assertIsNone(again["lineCheck"])
        self.assertEqual(again["hints"]["voiceCount"], 4)

    def test_26b_relines_refusals_keep_the_old_scan(self) -> None:
        import homr_vision

        srv, base, job, jdir = self._finished_scan()
        url = f"/api/scan/jobs/{job['jobId']}"
        before = self._files(jdir)

        def relines():
            status, _, data = http_json(base, "POST", url + "/relines", {"hints": {"voiceCount": 4}})
            _, _, now = http_json(base, "GET", url)
            self.assertEqual((now["rawMusicxml"], now["hints"]), (job["rawMusicxml"], job["hints"]))
            return status, data

        with patch.object(homr_vision, "merge_pages_with_maps", side_effect=KeyError(1)):
            self.assertEqual(relines()[0], 422)
        self.assertEqual(self._files(jdir), before)
        srv.service._update_job(job["jobId"], status="processing")
        self.assertEqual(relines()[0], 409)
        srv.service._update_job(job["jobId"], status="completed")
        os.remove(os.path.join(jdir, "partials", "page_1.musicxml"))
        status, data = relines()
        self.assertEqual((status, data["errorCode"]), (410, "PAGES_GONE"))


def main() -> int:
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(OMRServiceTestSuite)
    runner = unittest.TextTestRunner(verbosity=2)
    result = runner.run(suite)
    return 0 if result.wasSuccessful() else 1


if __name__ == "__main__":
    sys.exit(main())
