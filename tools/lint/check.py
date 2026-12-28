#!/usr/bin/env python3
"""
Dev-only static spell-checker for Rehearsal (Biome + TypeScript checkJs).
Never bundled into Mac, Windows, or Web builds.

Checks:
  1. Biome high-signal bug rules across web/**/*.js and tools/hw-worker/src/**/*.js
     (duplicate keys, unreachable code, const reassignment, fallthrough switch,
     invalid use-before-declaration, unsafe optional chaining, eval, etc.)
  2. TypeScript checkJs cross-file symbol, typo, import/export, and redeclaration
     checks across all classic web/*.js scripts and Cloudflare Worker ES modules.

Usage:
  /usr/bin/python3 tools/lint/check.py               # full spell-check (default)
  /usr/bin/python3 tools/lint/check.py --biome-only  # fast ~200ms Biome pass only
  /usr/bin/python3 tools/lint/check.py --tsc-only    # TypeScript symbol pass only
  /usr/bin/python3 tools/lint/check.py --self-test   # verify Biome + tsc catch real bugs
  /usr/bin/python3 tools/lint/check.py --all         # also print advisory TS info
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import List

LINT_DIR = Path(__file__).resolve().parent
ROOT = LINT_DIR.parent.parent
BIN_DIR = LINT_DIR / "node_modules" / ".bin"
BIOME_BIN = BIN_DIR / "biome"
TSC_BIN = BIN_DIR / "tsc"

# High-signal TypeScript error codes that catch real bugs with zero false positives:
#   TS1xxx : syntax errors
#   TS2300 : duplicate identifier
#   TS2304 : cannot find name (undeclared variable / missing destructured export)
#   TS2305 : module has no exported member
#   TS2307 : cannot find module
#   TS2364 : invalid left-hand side of assignment
#   TS2393 : duplicate function implementation
#   TS2451 : cannot redeclare block-scoped variable
#   TS2551 : property does not exist (did you mean...?)
#   TS2552 : cannot find name (did you mean...?)
#   TS2588 : cannot assign to const
#   TS2614 : module has no exported member (default vs named)
BLOCKING_TS_RE = re.compile(
    r"error (TS1\d{3}|TS2300|TS2304|TS2305|TS2307|TS2364|TS2393|TS2451|TS2551|TS2552|TS2588|TS2614):"
)
ANY_TS_RE = re.compile(r"error TS\d+:")


def run_biome() -> int:
    proc = subprocess.run(
        [str(BIOME_BIN), "lint", "--config-path=tools/lint", "web", "tools/hw-worker/src"],
        cwd=str(ROOT),
        text=True,
        capture_output=True,
    )
    if proc.returncode != 0:
        print(proc.stdout, end="")
        if proc.stderr:
            print(proc.stderr, end="", file=sys.stderr)
        return 1
    summary = next(
        (line.strip() for line in proc.stdout.splitlines() if line.strip().startswith("Checked ")),
        "Biome lint OK",
    )
    print(f"biome: {summary}")
    return 0


def run_tsc(label: str, tsconfig_rel: str, show_all: bool) -> int:
    proc = subprocess.run(
        [str(TSC_BIN), "-p", tsconfig_rel, "--noEmit", "--pretty", "false"],
        cwd=str(ROOT),
        text=True,
        capture_output=True,
    )
    lines = proc.stdout.splitlines()
    blocking: List[str] = [l for l in lines if BLOCKING_TS_RE.search(l)]
    if show_all:
        advisory = [l for l in lines if ANY_TS_RE.search(l) and not BLOCKING_TS_RE.search(l)]
        if advisory:
            print(f"tsc ({label}) advisory ({len(advisory)}):")
            for line in advisory[:50]:
                print(f"  {line}")
    if blocking:
        print(f"FAIL: tsc ({label}) found {len(blocking)} spell-check error(s):")
        for line in blocking:
            print(f"  {line}")
        return 1
    print(f"tsc ({label}): 0 spell-check errors")
    return 0


def run_self_test() -> int:
    passed = 0
    failed = 0

    def check(label: str, ok: bool, detail: str = "") -> None:
        nonlocal passed, failed
        if ok:
            passed += 1
        else:
            failed += 1
            print(f"FAIL (self-test): {label}" + (f" — {detail}" if detail else ""))

    with tempfile.TemporaryDirectory(prefix="rehearsal-lint-test-") as tmp:
        td = Path(tmp)
        bad_biome = td / "dup-key.js"
        bad_biome.write_text("const obj = { a: 1, a: 2 };\n", encoding="utf-8")
        p1 = subprocess.run(
            [str(BIOME_BIN), "lint", "--config-path", str(LINT_DIR), str(bad_biome)],
            text=True,
            capture_output=True,
        )
        combined = p1.stdout + p1.stderr
        check("Biome catches duplicate object key", p1.returncode != 0 and "noDuplicateObjectKeys" in combined, combined.strip())

        bad_ts = td / "typo.js"
        bad_ts.write_text("function run() { return missingHelperName(); }\n", encoding="utf-8")
        cfg = td / "tsconfig.json"
        cfg.write_text(
            json.dumps({
                "compilerOptions": {
                    "target": "ES2022",
                    "module": "ES2022",
                    "allowJs": True,
                    "checkJs": True,
                    "noEmit": True,
                    "strict": False,
                },
                "include": ["typo.js"],
            }),
            encoding="utf-8",
        )
        p2 = subprocess.run(
            [str(TSC_BIN), "-p", str(cfg), "--noEmit", "--pretty", "false"],
            text=True,
            capture_output=True,
        )
        check(
            "TypeScript checkJs catches undeclared symbol (TS2304)",
            any(BLOCKING_TS_RE.search(l) for l in p2.stdout.splitlines()),
            p2.stdout.strip(),
        )

    print(f"lint self-test: {passed} passed, {failed} failed")
    return 1 if failed else 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Run Rehearsal dev-only spell-checker (Biome + TypeScript).")
    parser.add_argument("--all", action="store_true", help="Also show advisory TypeScript diagnostics")
    parser.add_argument("--biome-only", action="store_true", help="Run only Biome lint (~200ms)")
    parser.add_argument("--tsc-only", action="store_true", help="Run only TypeScript checkJs")
    parser.add_argument("--self-test", action="store_true", help="Verify Biome and TypeScript catch seeded bugs")
    args = parser.parse_args()

    if not BIOME_BIN.exists() or not TSC_BIN.exists():
        print("lint: skipped (tools/lint/node_modules not installed; run `npm --prefix tools/lint install`)")
        return 0

    if args.self_test:
        return run_self_test()

    rc = 0
    if not args.tsc_only:
        rc |= run_biome()
    if not args.biome_only:
        rc |= run_tsc("web", "tools/lint/tsconfig.json", args.all)
        rc |= run_tsc("hw-worker", "tools/lint/tsconfig.worker.json", args.all)
    return 1 if rc else 0


if __name__ == "__main__":
    sys.exit(main())
