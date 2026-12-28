"""Pluggable OMR engine adapters (subprocess-isolated CLI engines & hosted APIs)."""

from __future__ import annotations

import json
import os
import shutil
import time
import urllib.request
import uuid
from typing import List, Optional, Tuple

from omr.config import ALLOWED_EXTENSIONS, OMRConfig, _is_executable_cmd
from omr.xml_upload import find_audiveris_output


class EngineAdapter:
    """Pluggable OMR CLI engine adapter (keeps AGPL/external tools isolated behind subprocesses)."""

    name: str = "custom"

    def __init__(self, cmd_prefix: Optional[List[str]]) -> None:
        self.cmd_prefix = list(cmd_prefix) if cmd_prefix else []

    def is_available(self) -> bool:
        return _is_executable_cmd(self.cmd_prefix)

    def build_command(self, input_path: str, out_dir: str, enable_ocr: bool = True) -> List[str]:
        return list(self.cmd_prefix) + [
            "-batch",
            "-transcribe",
            "-export",
            "-swap",
            "-output",
            out_dir,
            "--",
            input_path,
        ]

    def build_export_sheets_command(
        self, omr_path: str, valid_pages: List[int], out_dir: str
    ) -> Optional[List[str]]:
        return None

    def find_output(
        self, out_dir: str, input_stem: Optional[str] = None
    ) -> Optional[str]:
        return find_audiveris_output(out_dir, input_stem=input_stem)


class AudiverisAdapter(EngineAdapter):
    """Audiveris 5.x CLI adapter (strictly isolated external subprocess)."""

    name: str = "audiveris"

    def build_export_sheets_command(
        self, omr_path: str, valid_pages: List[int], out_dir: str
    ) -> Optional[List[str]]:
        return list(self.cmd_prefix) + [
            "-batch",
            "-export",
            "-sheets",
            *[str(p) for p in valid_pages],
            "-output",
            out_dir,
            "--",
            omr_path,
        ]


class CustomCmdAdapter(AudiverisAdapter):
    """Adapter for OMR_ENGINE_CMD overrides or custom CLI engines."""

    name: str = "custom"


class HomrAdapter(EngineAdapter):
    """Adapter for the `homr` neural OMR CLI."""

    name: str = "homr"

    def build_command(self, input_path: str, out_dir: str, enable_ocr: bool = True) -> List[str]:
        return list(self.cmd_prefix) + [input_path]

    def find_output(
        self, out_dir: str, input_stem: Optional[str] = None
    ) -> Optional[str]:
        found = find_audiveris_output(out_dir, input_stem=input_stem)
        if found:
            return found
        if input_stem:
            parent_dir = os.path.dirname(out_dir)
            for ext in (".musicxml", ".xml", ".mxl"):
                cand = os.path.join(parent_dir, f"{input_stem}{ext}")
                if os.path.isfile(cand):
                    return cand
        return None


class OemerAdapter(EngineAdapter):
    """Adapter for the `oemer` CNN/segmentation OMR CLI."""

    name: str = "oemer"

    def build_command(self, input_path: str, out_dir: str, enable_ocr: bool = True) -> List[str]:
        return list(self.cmd_prefix) + [input_path, "-o", out_dir]


class HttpApiEngineAdapter(EngineAdapter):
    """Adapter for commercial/hosted OMR REST APIs (Flat.io, Newzik, or generic)."""

    name: str = "api"

    def __init__(self, api_url: str, api_key: str, provider: str = "generic") -> None:
        super().__init__([])
        self.api_url = (api_url or "").strip().rstrip("/")
        self.api_key = (api_key or "").strip()
        self.provider = (provider or "generic").strip().lower() or "generic"
        if self.provider in ("flat", "newzik"):
            self.name = self.provider

    def is_available(self) -> bool:
        return bool(self.api_url and self.api_key)

    def run_direct(
        self, input_path: str, out_dir: str, timeout_sec: float = 120.0
    ) -> Tuple[Optional[str], Optional[str]]:
        if not self.is_available():
            return None, "OMR API URL or API key not configured"
        os.makedirs(out_dir, exist_ok=True)
        with open(input_path, "rb") as f:
            file_bytes = f.read()
        fname = os.path.basename(input_path)
        ctype = ALLOWED_EXTENSIONS.get(os.path.splitext(fname)[1].lower(), "application/octet-stream")
        boundary = f"----RehearsalOMR{uuid.uuid4().hex}"
        body = (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="file"; filename="{fname}"\r\n'
            f"Content-Type: {ctype}\r\n\r\n"
        ).encode("utf-8") + file_bytes + f"\r\n--{boundary}--\r\n".encode("utf-8")
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "Accept": "application/json, application/vnd.recordare.musicxml+xml, application/xml",
        }
        req = urllib.request.Request(self.api_url, data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=min(60.0, timeout_sec)) as resp:
                resp_ctype = (resp.headers.get("Content-Type") or "").lower()
                raw = resp.read()
        except Exception as exc:
            return None, str(exc)

        if "json" in resp_ctype or raw.lstrip().startswith(b"{"):
            try:
                data = json.loads(raw.decode("utf-8"))
            except Exception as exc:
                return None, f"Invalid API JSON: {exc}"
            xml_text = data.get("musicxml") or data.get("xml")
            poll_url = data.get("statusUrl") or data.get("pollUrl") or data.get("resultUrl")
            deadline = time.monotonic() + max(5.0, timeout_sec - 10.0)
            while not xml_text and poll_url and time.monotonic() < deadline:
                time.sleep(1.5)
                preq = urllib.request.Request(
                    poll_url,
                    headers={"Authorization": f"Bearer {self.api_key}", "Accept": "application/json"},
                    method="GET",
                )
                with urllib.request.urlopen(preq, timeout=15.0) as presp:
                    pdata = json.loads(presp.read().decode("utf-8"))
                xml_text = pdata.get("musicxml") or pdata.get("xml")
                if pdata.get("status") in ("failed", "error"):
                    return None, pdata.get("error") or "Remote OMR job failed"
            if not xml_text:
                return None, "Remote OMR API returned no MusicXML"
            out_path = os.path.join(out_dir, "api-output.musicxml")
            with open(out_path, "w", encoding="utf-8") as out_f:
                out_f.write(xml_text)
            return out_path, None

        ext = ".mxl" if raw[:2] == b"PK" else ".musicxml"
        out_path = os.path.join(out_dir, f"api-output{ext}")
        with open(out_path, "wb") as out_f:
            out_f.write(raw)
        return out_path, None


def build_engine_adapter(config: OMRConfig) -> EngineAdapter:
    if config.engine_cmd is not None:
        return CustomCmdAdapter(config.engine_cmd)
    ename = (config.engine_name or "audiveris").strip().lower()
    if ename == "homr":
        exe = shutil.which("homr")
        return HomrAdapter([exe] if exe else [])
    if ename == "oemer":
        exe = shutil.which("oemer")
        return OemerAdapter([exe] if exe else [])
    if ename in ("api", "flat", "newzik"):
        prov = ename if ename in ("flat", "newzik") else config.omr_api_provider
        return HttpApiEngineAdapter(config.omr_api_url, config.omr_api_key, provider=prov)
    if config.audiveris_bin:
        return AudiverisAdapter([config.audiveris_bin])
    return AudiverisAdapter([])
