#!/usr/bin/env python3
"""
Verifies parity between docs/native-bridge.json and the actual implementations in:
  - native/*.swift  (macOS WKWebView + local HTTP server)
  - windows/*.cs    (Windows WebView2 + local HTTP server)
  - web/*.js        (browser/webview callers and callbacks)

Zero external dependencies: Python 3.9+ stdlib only.
Usage: /usr/bin/python3 tests/bridge-contract-test.py
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Dict, Set, Tuple

ROOT = Path(__file__).resolve().parent.parent
CONTRACT_PATH = ROOT / "docs" / "native-bridge.json"


def _read(rel: str) -> str:
    return (ROOT / rel).read_text(encoding="utf-8")


def _extract_swift_routes(src: str) -> Set[Tuple[str, str]]:
    return set(re.findall(r'case\s+\("(GET|POST|PUT|PATCH|DELETE)",\s*"(/api/[^"]+)"\)\s*:', src))


def _extract_win_routes(src: str) -> Set[Tuple[str, str]]:
    return set(re.findall(r'case\s+\("(GET|POST|PUT|PATCH|DELETE)",\s*"(/api/[^"]+)"\)\s*:', src))


def _extract_swift_commands(src: str) -> Set[str]:
    m = re.search(
        r"func userContentController\b.*?switch cmd \{(.*?)\n        default:\s*break",
        src,
        re.S,
    )
    if not m:
        raise RuntimeError("Could not locate userContentController switch(cmd) in native/main.swift")
    return set(re.findall(r'^\s{8}case\s+"([A-Za-z0-9_]+)"\s*:', m.group(1), re.M))


def _extract_win_commands(src: str) -> Set[str]:
    m = re.search(
        r"private void OnWebMessageReceived\b.*?switch \(cmd\)\s*\{(.*?)\n    private void OnPermissionRequested",
        src,
        re.S,
    )
    if not m:
        raise RuntimeError("Could not locate OnWebMessageReceived switch(cmd) in windows/MainForm.cs")
    return set(re.findall(r'^\s{16}case\s+"([A-Za-z0-9_]+)"\s*:', m.group(1), re.M))


def _extract_shell_callbacks(directory: Path, ext: str) -> Set[str]:
    found: Set[str] = set()
    for path in sorted(directory.glob(f"*{ext}")):
        src = path.read_text(encoding="utf-8")
        for name in re.findall(r"window\.(__[A-Za-z0-9_]+)\s*&&", src):
            found.add(name)
    return found


def _iter_web_js() -> list[Path]:
    out = []
    for p in sorted((ROOT / "web").rglob("*.js")):
        rel = p.relative_to(ROOT).as_posix()
        if rel.startswith(("web/vendor/", "web/scan-runtime/")):
            continue
        out.append(p)
    return out


def _extract_web_usage() -> Tuple[Set[str], Set[str], Set[str]]:
    api_paths: Set[str] = set()
    cmds: Set[str] = set()
    callbacks_defined: Set[str] = set()

    for p in _iter_web_js():
        src = p.read_text(encoding="utf-8")
        for m in re.finditer(r"""fetch\(\s*['"`](/api/[a-zA-Z0-9_/-]+)""", src):
            api_paths.add(m.group(1))
        for m in re.finditer(r"""\bnative\(\s*['"]([A-Za-z0-9_]+)['"]""", src):
            cmds.add(m.group(1))
        for m in re.finditer(r"""window\.(__[A-Za-z0-9_]+)\s*=""", src):
            callbacks_defined.add(m.group(1))
    return api_paths, cmds, callbacks_defined


def main() -> int:
    contract = json.loads(CONTRACT_PATH.read_text(encoding="utf-8"))
    passed = 0
    failed = 0

    def check(label: str, ok: bool, detail: str = "") -> None:
        nonlocal passed, failed
        if ok:
            passed += 1
        else:
            failed += 1
            print(f"FAIL: {label}" + (f" — {detail}" if detail else ""))

    swift_main = _read("native/main.swift")
    win_server = _read("windows/LocalServer.cs")
    win_form = _read("windows/MainForm.cs")

    # 1. HTTP routes parity
    mac_routes = _extract_swift_routes(swift_main)
    win_routes = _extract_win_routes(win_server)
    exp_mac_routes = {(r["method"], r["path"]) for r in contract["httpRoutes"] if r["mac"]}
    exp_win_routes = {(r["method"], r["path"]) for r in contract["httpRoutes"] if r["windows"]}
    known_api_paths = {r["path"] for r in contract["httpRoutes"]}

    check(
        "Mac local HTTP routes match docs/native-bridge.json",
        mac_routes == exp_mac_routes,
        f"extra={sorted(mac_routes - exp_mac_routes)}, missing={sorted(exp_mac_routes - mac_routes)}",
    )
    check(
        "Windows local HTTP routes match docs/native-bridge.json",
        win_routes == exp_win_routes,
        f"extra={sorted(win_routes - exp_win_routes)}, missing={sorted(exp_win_routes - win_routes)}",
    )

    # 2. JS -> Native command parity
    mac_cmds = _extract_swift_commands(swift_main)
    win_cmds = _extract_win_commands(win_form)
    exp_mac_cmds = {c["cmd"] for c in contract["commands"] if c["mac"]}
    exp_win_cmds = {c["cmd"] for c in contract["commands"] if c["windows"]}
    known_cmds = {c["cmd"] for c in contract["commands"]}

    check(
        "Mac native commands match docs/native-bridge.json",
        mac_cmds == exp_mac_cmds,
        f"extra={sorted(mac_cmds - exp_mac_cmds)}, missing={sorted(exp_mac_cmds - mac_cmds)}",
    )
    check(
        "Windows native commands match docs/native-bridge.json",
        win_cmds == exp_win_cmds,
        f"extra={sorted(win_cmds - exp_win_cmds)}, missing={sorted(exp_win_cmds - win_cmds)}",
    )

    # 3. Native -> JS callbacks parity
    mac_cbs = _extract_shell_callbacks(ROOT / "native", ".swift")
    win_cbs = _extract_shell_callbacks(ROOT / "windows", ".cs")
    exp_mac_cbs = {c["name"] for c in contract["callbacks"] if c["mac"]}
    exp_win_cbs = {c["name"] for c in contract["callbacks"] if c["windows"]}
    known_cbs = {c["name"] for c in contract["callbacks"]}

    check(
        "Mac native->JS callbacks match docs/native-bridge.json",
        mac_cbs == exp_mac_cbs,
        f"extra={sorted(mac_cbs - exp_mac_cbs)}, missing={sorted(exp_mac_cbs - mac_cbs)}",
    )
    check(
        "Windows native->JS callbacks match docs/native-bridge.json",
        win_cbs == exp_win_cbs,
        f"extra={sorted(win_cbs - exp_win_cbs)}, missing={sorted(exp_win_cbs - win_cbs)}",
    )

    # 4. Web callers & handlers parity
    web_api_paths, web_cmds, web_cbs = _extract_web_usage()
    check(
        "Every local /api/* fetch in web/ is documented in docs/native-bridge.json",
        web_api_paths <= known_api_paths,
        f"undocumented={sorted(web_api_paths - known_api_paths)}",
    )
    check(
        "Every native(cmd) call in web/ is documented in docs/native-bridge.json",
        web_cmds <= known_cmds,
        f"undocumented={sorted(web_cmds - known_cmds)}",
    )
    check(
        "Every documented native->JS callback has a window.__* handler in web/",
        known_cbs <= web_cbs,
        f"missing_in_web={sorted(known_cbs - web_cbs)}",
    )

    # 5. Per-item sanity checks (non-empty descriptions and browserFallback)
    for section, key in (("httpRoutes", "path"), ("commands", "cmd"), ("callbacks", "name")):
        items: Dict[str, int] = {}
        for entry in contract[section]:
            ident = f"{entry.get('method', '')} {entry[key]}".strip()
            items[ident] = items.get(ident, 0) + 1
            check(f"{section} entry '{ident}' has notes", bool(entry.get("notes")))
        dupes = [k for k, v in items.items() if v > 1]
        check(f"{section} has no duplicate entries", not dupes, f"dupes={dupes}")

    print(f"==== bridge-contract-test")
    print(f"bridge-contract: {passed} passed, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
