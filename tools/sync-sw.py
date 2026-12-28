#!/usr/bin/env python3
"""
Keep web/sw.js's offline precache FILES list in sync with web/ assets.

Zero external dependencies: Python 3.9+ stdlib only.
Usage:
  /usr/bin/python3 tools/sync-sw.py --check   # exit 0 if synced, 1 if drifted
  /usr/bin/python3 tools/sync-sw.py --write   # rewrite FILES in web/sw.js
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path
from typing import List, Set

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web"
SW_PATH = WEB_DIR / "sw.js"

# Non-browser or separately cached files in web/ that must never enter FILES.
EXCLUDED_EXACT: Set[str] = {
    "_headers",
    "_redirects",
    "sw.js",
    "vendor/bravura/OFL.txt",
    ".DS_Store",
}
EXCLUDED_PREFIXES = (
    "scan-runtime/",
    ".",
)
# Entries not always present on disk in a clean checkout (generated at release time or virtual).
VIRTUAL_ENTRIES = ["./", "version.json"]

FILES_RE = re.compile(r"(const\s+FILES\s*=\s*\[)(.*?)(\];)", re.S)


def discover_web_assets() -> Set[str]:
    assets: Set[str] = set(VIRTUAL_ENTRIES)
    for path in sorted(WEB_DIR.rglob("*")):
        if not path.is_file():
            continue
        rel = path.relative_to(WEB_DIR).as_posix()
        if rel in EXCLUDED_EXACT or path.name == ".DS_Store":
            continue
        if any(rel.startswith(pref) for pref in EXCLUDED_PREFIXES):
            continue
        assets.add(rel)
    return assets


def parse_sw_files(sw_text: str) -> List[str]:
    m = FILES_RE.search(sw_text)
    if not m:
        raise RuntimeError("Could not locate `const FILES = [...];` in web/sw.js")
    return re.findall(r"'([^']+)'", m.group(2))


def format_files_array(entries: List[str]) -> str:
    lines = ["const FILES = ["]
    for i, item in enumerate(entries):
        comma = "," if i < len(entries) - 1 else ""
        lines.append(f"  '{item}'{comma}")
    lines.append("];")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify or sync web/sw.js FILES list.")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="Verify parity without editing (default)")
    mode.add_argument("--write", action="store_true", help="Rewrite FILES in web/sw.js in-place")
    args = parser.parse_args()

    sw_text = SW_PATH.read_text(encoding="utf-8")
    current_list = parse_sw_files(sw_text)
    current_set = set(current_list)
    expected_set = discover_web_assets()

    missing = sorted(expected_set - current_set)
    extra = sorted(current_set - expected_set)
    dupes = sorted({x for x in current_list if current_list.count(x) > 1})

    if args.write:
        # Preserve existing order for retained entries, append new ones sorted.
        seen: Set[str] = set()
        ordered: List[str] = []
        for item in current_list:
            if item in expected_set and item not in seen:
                ordered.append(item)
                seen.add(item)
        for item in missing:
            ordered.append(item)
            seen.add(item)
        new_block = format_files_array(ordered)
        updated = FILES_RE.sub(lambda _m: new_block, sw_text, count=1)
        SW_PATH.write_text(updated, encoding="utf-8")
        print(f"sync-sw: updated web/sw.js ({len(ordered)} files; +{len(missing)}, -{len(extra)})")
        return 0

    if not missing and not extra and not dupes:
        print(f"sync-sw: OK ({len(current_list)} offline assets in sync)")
        return 0

    if missing:
        print(f"sync-sw: MISSING from web/sw.js ({len(missing)}): {', '.join(missing)}")
    if extra:
        print(f"sync-sw: STALE in web/sw.js ({len(extra)}): {', '.join(extra)}")
    if dupes:
        print(f"sync-sw: DUPLICATES in web/sw.js ({len(dupes)}): {', '.join(dupes)}")
    print("Run `/usr/bin/python3 tools/sync-sw.py --write` to update web/sw.js.")
    return 1


if __name__ == "__main__":
    sys.exit(main())
