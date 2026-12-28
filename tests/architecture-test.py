#!/usr/bin/env python3
"""
Repo-wide architecture & hygiene sensors (zero external dependencies, Python 3.9+ stdlib).

Auto-discovers every first-party file in web/, tools/hw-worker/src/, and tools/omr-service/
so new files can never slip past checks the way hardcoded file lists do.

Checks:
  1. Offline service-worker (web/sw.js) 3-way parity across ALL web/**/*.html and disk assets.
  2. Universal PDF.js safety (isEvalSupported: false / PDF_SAFE_OPTS) across ALL web/**/*.js.
  3. Zero dangerous sinks (eval, new Function, document.write) & single script loader (web/load.js).
  4. Universal file-size ratchets (new files <= 800 lines; legacy monoliths can only shrink).
  5. CSS !important ratchets (0 for new CSS files; legacy files cannot grow).
  6. Duplicate shared-helper guard (no new copy-pasted esc/escHtml/toast/clamp/uid/pad).
  7. Raw innerHTML template-interpolation ratchet (0 for new JS files; legacy files cannot grow).

Usage:
  python3 tests/architecture-test.py            # run all checks against this repo
  python3 tests/architecture-test.py --self-test  # verify every alarm catches synthetic violations
"""

from __future__ import annotations

import json
import re
import sys
import tempfile
from pathlib import Path
from typing import Dict, List, Sequence, Tuple

ROOT = Path(__file__).resolve().parent.parent
RATCHETS_PATH = ROOT / "tests" / "architecture-ratchets.json"

WEB_SKIP_DIRS = {"vendor", "scan-runtime"}
BUILD_GENERATED_SW_FILES = {"./", "version.json"}

SAFE_CALL_HEAD_RE = re.compile(
    r"^(?:[A-Za-z_$][\w$.]*\.)?"
    r"(?:esc|escHtml|escapeHtml|IC|Number|parseInt|parseFloat|String\.fromCharCode"
    r"|Math\.\w+"
    r"|[A-Za-z_$][\w$]*(?:HTML|Html|Svg|SVG|Markup|Icon|Icons|Badge|Badges|Chip|Chips"
    r"|Row|Rows|Card|Cards|Pill|Pills|Btn|Btns|Button|Buttons|Tab|Tabs|Option|Options"
    r"|List|Items|Cell|Cells|Panel|Pane|Bar|Header|Footer|Body|View|Screen|Modal|Drawer"
    r"|Menu|Strip|Grid|Table|Track|Staff|Clef|Glyph|Glyphs|Symbol|Symbols))\s*\("
)
LITERAL_RE = re.compile(r"^(?:\d+(?:\.\d+)?|'[^']*'|\"[^\"]*\")$")
CSS_BLOCK_COMMENT_RE = re.compile(r"/\*[\s\S]*?\*/")
CSS_IMPORTANT_RE = re.compile(r"!\s*important\b", re.I)


def _skip_string(src: str, i: int, quote: str) -> int:
    n = len(src)
    i += 1
    while i < n:
        ch = src[i]
        if ch == "\\":
            i += 2
            continue
        if ch == quote:
            return i + 1
        i += 1
    return n


def _skip_balanced(src: str, i: int, open_ch: str, close_ch: str) -> int:
    """Return index just past the matching close_ch starting from src[i] == open_ch."""
    n = len(src)
    depth = 0
    while i < n:
        ch = src[i]
        if ch in ("'", '"'):
            i = _skip_string(src, i, ch)
            continue
        if ch == "`":
            i, _ = _scan_template_literal(src, i)
            continue
        if ch == "/" and i + 1 < n and src[i + 1] == "/":
            nl = src.find("\n", i + 2)
            i = n if nl == -1 else nl + 1
            continue
        if ch == "/" and i + 1 < n and src[i + 1] == "*":
            end = src.find("*/", i + 2)
            i = n if end == -1 else end + 2
            continue
        if ch == open_ch:
            depth += 1
        elif ch == close_ch:
            depth -= 1
            if depth == 0:
                return i + 1
        i += 1
    return n


def _scan_template_literal(src: str, start: int) -> Tuple[int, List[Tuple[int, str]]]:
    """Scan a JS template literal starting at backtick `start`, handling nested backticks inside ${...}."""
    n = len(src)
    i = start + 1
    exprs: List[Tuple[int, str]] = []
    while i < n:
        ch = src[i]
        if ch == "\\":
            i += 2
            continue
        if ch == "`":
            return i + 1, exprs
        if ch == "$" and i + 1 < n and src[i + 1] == "{":
            expr_start = i + 2
            end = _skip_balanced(src, i + 1, "{", "}")
            exprs.append((expr_start, src[expr_start : end - 1]))
            i = end
            continue
        i += 1
    return n, exprs


def _is_whole_safe_call(expr: str) -> bool:
    """True only when expr is a single safe-helper call spanning the entire expression."""
    m = SAFE_CALL_HEAD_RE.match(expr)
    if not m:
        return False
    open_paren = m.end() - 1
    end = _skip_balanced(expr, open_paren, "(", ")")
    return end == len(expr)


def _split_top_level_ternary(expr: str) -> Tuple[str, str] | None:
    """Split top-level `cond ? a : b` into (a, b), respecting strings, parens, and nested templates."""
    n = len(expr)
    i = 0
    depth_p = depth_b = depth_c = 0
    q_idx = -1
    q_nest = 0
    while i < n:
        ch = expr[i]
        if ch in ("'", '"'):
            i = _skip_string(expr, i, ch)
            continue
        if ch == "`":
            i, _ = _scan_template_literal(expr, i)
            continue
        if ch == "(":
            depth_p += 1
        elif ch == ")":
            depth_p -= 1
        elif ch == "[":
            depth_b += 1
        elif ch == "]":
            depth_b -= 1
        elif ch == "{":
            depth_c += 1
        elif ch == "}":
            depth_c -= 1
        elif depth_p == depth_b == depth_c == 0:
            if ch == "?" and (i + 1 >= n or expr[i + 1] not in (".", "?")):
                if q_idx == -1:
                    q_idx = i
                else:
                    q_nest += 1
            elif ch == ":" and q_idx != -1:
                if q_nest == 0:
                    return expr[q_idx + 1 : i], expr[i + 1 :]
                q_nest -= 1
        i += 1
    return None


def is_safe_inner_html_expr(expr: str) -> bool:
    e = expr.strip()
    if not e:
        return True
    if LITERAL_RE.match(e):
        return True
    if _is_whole_safe_call(e):
        return True
    # Nested template literal is safe iff every ${...} inside it is safe
    if e.startswith("`") and e.endswith("`"):
        end, inner_exprs = _scan_template_literal(e, 0)
        if end == len(e):
            return all(is_safe_inner_html_expr(sub) for _, sub in inner_exprs)
    # Parenthesized safe expression
    if e.startswith("(") and _skip_balanced(e, 0, "(", ")") == len(e):
        return is_safe_inner_html_expr(e[1:-1])
    # Top-level ternary `cond ? a : b`: safe iff both branches are safe
    tern = _split_top_level_ternary(e)
    if tern is not None:
        a, b = tern
        return is_safe_inner_html_expr(a) and is_safe_inner_html_expr(b)
    # Guarded literal `cond && 'literal'` or `cond && 'a' || 'b'`
    if re.match(r"^[^&|?]+&&\s*(?:'[^']*'|\"[^\"]*\")(?:\s*\|\|\s*(?:'[^']*'|\"[^\"]*\"))?$", e):
        return True
    return False


def find_raw_inner_html_exprs(src: str) -> List[Tuple[int, str]]:
    if ".innerHTML" not in src:
        return []
    hits: List[Tuple[int, str]] = []
    for m in re.finditer(r"\.innerHTML\s*\+?=\s*`", src):
        _, exprs = _scan_template_literal(src, m.end() - 1)
        for offset, expr in exprs:
            if not is_safe_inner_html_expr(expr):
                line = src[:offset].count("\n") + 1
                hits.append((line, expr.strip().replace("\n", " ")[:80]))
    return hits


def find_pdf_get_document_issues(src: str) -> List[Tuple[int, str]]:
    if "getDocument(" not in src:
        return []
    issues: List[Tuple[int, str]] = []
    n = len(src)
    for m in re.finditer(r"\bgetDocument\s*\(", src):
        i = m.end()
        while i < n and src[i].isspace():
            i += 1
        line = src[: m.start()].count("\n") + 1
        if i >= n or src[i] != "{":
            issues.append((line, "bare getDocument(...) call; pass options object with isEvalSupported: false"))
            continue
        end = _skip_balanced(src, i, "{", "}")
        opts = src[i:end]
        if not re.search(r"\bisEvalSupported\s*:\s*false\b|\bPDF_SAFE_OPTS\b", opts):
            issues.append((line, "missing isEvalSupported: false (or ...PDF_SAFE_OPTS)"))
    return issues


def find_dangerous_calls(src: str, rel_path: str) -> List[Tuple[int, str]]:
    issues: List[Tuple[int, str]] = []
    for needle, label, pat in (
        ("eval", "eval()", r"\beval\s*\("),
        ("Function", "new Function()", r"\bnew\s+Function\s*\("),
        ("document.write", "document.write()", r"\bdocument\.write\s*\("),
    ):
        if needle not in src:
            continue
        for m in re.finditer(pat, src):
            line = src[: m.start()].count("\n") + 1
            issues.append((line, f"forbidden {label}"))
    if rel_path not in ("web/load.js", "web/core/load.js") and "createElement" in src:
        for m in re.finditer(r"createElement\(\s*['\"]script['\"]\s*\)", src):
            line = src[: m.start()].count("\n") + 1
            issues.append((line, "use loadOnce()/loadInOrder() from web/load.js instead of createElement('script')"))
    return issues


def compile_helper_re(name: str) -> re.Pattern[str]:
    return re.compile(
        rf"\b(?:function\s+{re.escape(name)}\s*\("
        rf"|(?:const|let|var)\s+{re.escape(name)}\s*=\s*(?:async\s*)?"
        rf"(?:\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>|function\b))"
    )


def defines_callable_helper(src: str, name: str) -> bool:
    return name in src and bool(compile_helper_re(name).search(src))


def count_css_important(css_src: str) -> int:
    return len(CSS_IMPORTANT_RE.findall(CSS_BLOCK_COMMENT_RE.sub("", css_src)))


def discover_web_files(root: Path, suffix: str) -> List[Path]:
    web_dir = root / "web"
    found: List[Path] = []
    for p in sorted(web_dir.rglob(f"*{suffix}")):
        if not p.is_file():
            continue
        rel_parts = p.relative_to(web_dir).parts
        if any(part in WEB_SKIP_DIRS for part in rel_parts):
            continue
        found.append(p)
    return found


def parse_sw_files(sw_src: str) -> List[str]:
    m = re.search(r"const\s+FILES\s*=\s*\[([\s\S]*?)\];", sw_src)
    if not m:
        return []
    body = re.sub(r"//[^\n]*", "", m.group(1))
    return re.findall(r"['\"]([^'\"]+)['\"]", body)


class Runner:
    def __init__(self, quiet: bool = False) -> None:
        self.passed = 0
        self.failures: List[str] = []
        self.notes: List[str] = []
        self.quiet = quiet

    def check(self, name: str, cond: bool, detail: str = "") -> None:
        if cond:
            self.passed += 1
        else:
            msg = f"FAIL: {name}" + (f" — {detail}" if detail else "")
            self.failures.append(msg)
            if not self.quiet:
                print(msg)


def run_repo_checks(root: Path, ratchets: Dict, quiet: bool = False) -> Runner:
    r = Runner(quiet=quiet)

    web_js_all = discover_web_files(root, ".js")
    web_js = [p for p in web_js_all if p.relative_to(root).as_posix() != "web/sw.js"]
    web_css = discover_web_files(root, ".css")
    web_html = discover_web_files(root, ".html")
    worker_js = sorted(p for p in (root / "tools" / "hw-worker" / "src").rglob("*.js") if p.is_file())
    omr_py = sorted(
        p for p in (root / "tools" / "omr-service").rglob("*.py")
        if p.is_file() and "__pycache__" not in p.parts
    )

    r.check("auto-discovered web JS files", len(web_js) >= 100, f"found {len(web_js)}")
    r.check("auto-discovered web CSS files", len(web_css) >= 20, f"found {len(web_css)}")
    r.check("auto-discovered web HTML files", len(web_html) >= 10, f"found {len(web_html)}")

    sources: Dict[str, str] = {}
    for p in web_js + web_css + web_html + worker_js + omr_py:
        sources[p.relative_to(root).as_posix()] = p.read_text(encoding="utf-8", errors="replace")

    # 1. Offline service worker 3-way parity across ALL web/**/*.html and disk assets
    sw_path = root / "web" / "sw.js"
    sw_files = parse_sw_files(sw_path.read_text(encoding="utf-8"))
    sw_set = set(sw_files)
    r.check("web/sw.js defines FILES list", len(sw_files) > 50, f"found {len(sw_files)}")

    for html_path in web_html:
        html_rel = html_path.relative_to(root).as_posix()
        html_src = sources[html_rel]
        for m in re.finditer(r'(?:<script[^>]+src=["\']([^"\']+)["\']|<link\b[^>]*rel=["\']stylesheet["\'][^>]*href=["\']([^"\']+)["\']|<link\b[^>]*href=["\']([^"\']+)["\'][^>]*rel=["\']stylesheet["\'])', html_src):
            raw = m.group(1) or m.group(2) or m.group(3)
            if re.match(r"^https?://", raw) or raw.startswith("data:"):
                continue
            clean = raw.split("?")[0].lstrip("./")
            r.check(
                f"sw.js caches {clean} (referenced by {html_rel})",
                clean in sw_set,
                f"add '{clean}' to FILES in web/sw.js",
            )

    for asset in web_js + web_css + web_html:
        sw_key = asset.relative_to(root / "web").as_posix()
        r.check(
            f"sw.js caches disk asset web/{sw_key}",
            sw_key in sw_set,
            f"add '{sw_key}' to FILES in web/sw.js so it works offline",
        )

    for entry in sw_files:
        if entry in BUILD_GENERATED_SW_FILES:
            continue
        r.check(
            f"sw.js entry exists on disk: web/{entry}",
            (root / "web" / entry).is_file(),
            f"remove dead entry '{entry}' from web/sw.js",
        )

    # 1b. Keep demo, tour, and dev scaffolding off web/index.html's eager startup path.
    index_src = sources.get("web/index.html", "")
    for cold_script in ("hw-teacher-demo-ws.js", "hw-teacher-demo.js", "hw-demo-join.js", "tour-guide.js", "tour-hw.js", "tour-setup.js", "dev-menu.js"):
        r.check(
            f"index.html keeps {cold_script} off startup hot path",
            not re.search(rf'<script[^>]+src=["\']{re.escape(cold_script)}["\']', index_src),
            f"lazy-load {cold_script} with loadOnce()/loadInOrder() instead of loading it in web/index.html",
        )

    # 1c. Every data-hwt / data-hwt-change button in teacher Homework has a matching handler in hw-teacher.js.
    hwt_src = sources.get("web/hw-teacher.js", "")
    if "const CLICK_HANDLERS = {" in hwt_src and "const CHANGE_HANDLERS = {" in hwt_src:
        click_blk = hwt_src.split("const CLICK_HANDLERS = {", 1)[1].split("async function handleClick(", 1)[0]
        change_blk = hwt_src.split("const CHANGE_HANDLERS = {", 1)[1].split("async function handleChange(", 1)[0]
        ws_blk = hwt_src.split("const WS_ACTS = new Set([", 1)[1].split("]);", 1)[0] if "const WS_ACTS = new Set([" in hwt_src else ""
        click_keys = {a or b for a, b in re.findall(r"(?:^|\n)    (?:async\s+)?(?:'([a-z0-9-]+)'|([a-z][a-z0-9-]*))\s*(?:\(|:)", click_blk)}
        change_keys = {a or b for a, b in re.findall(r"(?:^|\n)    (?:async\s+)?(?:'([a-z0-9-]+)'|([a-z][a-z0-9-]*))\s*(?:\(|:)", change_blk)}
        ws_keys = set(re.findall(r"'([a-z0-9-]+)'", ws_blk))
        backdrops = {"stu-edit-backdrop", "project-backdrop", "sub-backdrop"}
        hwt_pages = ("web/hw-teacher.js", "web/hw-teacher-review.js", "web/hw-teacher-nav.js", "web/hw-teacher-asgn.js", "web/hw-teacher-start.js", "web/hw-worksheets-teacher.js")
        used_clicks, used_changes = set(), set()
        for hp in hwt_pages:
            txt = sources.get(hp, "")
            used_clicks.update(re.findall(r'data-hwt="([a-z0-9-]+)"', txt))
            used_changes.update(re.findall(r'data-hwt-change="([a-z0-9-]+)"', txt))
        miss_c = sorted(k for k in used_clicks if k not in click_keys and k not in ws_keys and k not in backdrops and not k.startswith("gbx-"))
        miss_ch = sorted(k for k in used_changes if k not in change_keys)
        r.check("every data-hwt button has a handler in hw-teacher.js", not miss_c, f"missing: {', '.join(miss_c)}")
        r.check("every data-hwt-change input has a handler in hw-teacher.js", not miss_ch, f"missing: {', '.join(miss_ch)}")

    # 2 & 3. PDF safety + dangerous sinks across ALL web/**/*.js
    pdf_calls_checked = 0
    for js_path in web_js:
        rel = js_path.relative_to(root).as_posix()
        src = sources[rel]
        pdf_calls_checked += len(re.findall(r"\bgetDocument\s*\(", src))
        pdf_issues = find_pdf_get_document_issues(src)
        r.check(
            f"PDF.js safety in {rel}",
            not pdf_issues,
            "; ".join(f"L{ln}: {msg}" for ln, msg in pdf_issues),
        )
        sink_issues = find_dangerous_calls(src, rel)
        r.check(
            f"no dangerous runtime sinks in {rel}",
            not sink_issues,
            "; ".join(f"L{ln}: {msg}" for ln, msg in sink_issues),
        )
    r.check("found PDF.js getDocument() calls to verify", pdf_calls_checked >= 3, f"found {pdf_calls_checked}")

    # 4. Universal file-size ratchet
    default_max_lines: int = ratchets["defaultMaxLines"]
    max_lines: Dict[str, int] = ratchets["maxLines"]
    sized_files = web_js + web_css + worker_js + omr_py
    sized_rels = set()
    for p in sized_files:
        rel = p.relative_to(root).as_posix()
        sized_rels.add(rel)
        line_count = len(sources[rel].splitlines())
        cap = max_lines.get(rel, default_max_lines)
        r.check(
            f"file size ratchet: {rel} <= {cap} lines",
            line_count <= cap,
            f"currently {line_count} lines (cap {cap}); split new logic into a modular file",
        )
        if rel in max_lines and line_count <= cap - 60:
            r.notes.append(f"tighten maxLines[{rel!r}]: {cap} -> {max(default_max_lines, line_count + 20)} (now {line_count} lines)")

    for rel in sorted(max_lines):
        r.check(
            f"size ratchet entry exists on disk: {rel}",
            rel in sized_rels,
            "remove or update stale path in tests/architecture-ratchets.json",
        )

    # 5. CSS !important ratchet
    max_imp: Dict[str, int] = ratchets["maxCssImportant"]
    css_rels = set()
    for p in web_css:
        rel = p.relative_to(root).as_posix()
        css_rels.add(rel)
        count = count_css_important(sources[rel])
        cap = max_imp.get(rel, 0)
        r.check(
            f"CSS !important ratchet: {rel} <= {cap}",
            count <= cap,
            f"currently {count} (cap {cap}); fix selector specificity or tokens instead of adding !important",
        )
        if rel in max_imp and count < cap:
            r.notes.append(f"tighten maxCssImportant[{rel!r}]: {cap} -> {count}")

    for rel in sorted(max_imp):
        r.check(
            f"CSS !important ratchet entry exists: {rel}",
            rel in css_rels,
            "remove stale path from tests/architecture-ratchets.json",
        )

    # 6. Duplicate shared-helper guard
    allowed_helpers: Dict[str, List[str]] = ratchets["allowedHelpers"]
    for helper_name, allowlist in allowed_helpers.items():
        allow_set = set(allowlist)
        pat = compile_helper_re(helper_name)
        actual = [
            rel for p in web_js
            if helper_name in sources[(rel := p.relative_to(root).as_posix())] and pat.search(sources[rel])
        ]
        extra = [f for f in actual if f not in allow_set]
        r.check(
            f"no new duplicate helper '{helper_name}'",
            not extra,
            f"defined in {', '.join(extra)}; reuse existing shared helper instead",
        )
        stale = [f for f in allowlist if f not in actual]
        if stale:
            r.notes.append(f"remove cleaned-up {helper_name!r} allowlist entries: {', '.join(stale)}")

    # 7. Raw innerHTML template-interpolation ratchet
    max_raw: Dict[str, int] = ratchets["maxRawInnerHtml"]
    js_rels = {p.relative_to(root).as_posix() for p in web_js}
    for p in web_js:
        rel = p.relative_to(root).as_posix()
        hits = find_raw_inner_html_exprs(sources[rel])
        cap = max_raw.get(rel, 0)
        sample = "; ".join(f"L{ln}: ${{{expr}}}" for ln, expr in hits[:4])
        r.check(
            f"raw innerHTML ratchet: {rel} <= {cap}",
            len(hits) <= cap,
            f"found {len(hits)} (cap {cap}); wrap dynamic text in esc(...) or use textContent ({sample})",
        )
        if rel in max_raw and len(hits) < cap:
            r.notes.append(f"tighten maxRawInnerHtml[{rel!r}]: {cap} -> {len(hits)}")

    for rel in sorted(max_raw):
        r.check(
            f"innerHTML ratchet entry exists: {rel}",
            rel in js_rels,
            "remove stale path from tests/architecture-ratchets.json",
        )

    # 8. Security headers & CSP shield (web/_headers)
    headers_path = root / "web" / "_headers"
    if headers_path.exists():
        hdr = headers_path.read_text(encoding="utf-8")
        r.check("security headers: X-Content-Type-Options: nosniff", "X-Content-Type-Options: nosniff" in hdr)
        r.check("security headers: enforcing baseline CSP (object-src 'none' & base-uri 'self')",
                bool(re.search(r"^\s*Content-Security-Policy:[^\n]*object-src 'none'[^\n]*base-uri 'self'", hdr, re.M)))
        r.check("security headers: CSP report-only allows wasm-unsafe-eval for local Scan & Fix",
                "Content-Security-Policy-Report-Only:" in hdr and "'wasm-unsafe-eval'" in hdr)
        for route in ("/", "/index.html", "/hw", "/hw.html", "/hw-oauth", "/hw-oauth.html"):
            r.check(
                f"security headers: {route} enforces frame-ancestors 'self'",
                bool(re.search(rf"^{re.escape(route)}\s*\n(?:[ \t]+[^\n]+\n)*?[ \t]+Content-Security-Policy:\s*frame-ancestors 'self'", hdr, re.M)),
            )

    return r


def run_self_test() -> int:
    """Prove every sensor fires on synthetic violations without touching repo files."""
    cases = [
        (
            "detects unescaped innerHTML interpolation",
            len(find_raw_inner_html_exprs("el.innerHTML = `<div>${studentName}</div>`;")) == 1,
        ),
        (
            "detects raw innerHTML AFTER a nested template literal",
            len(find_raw_inner_html_exprs('el.innerHTML = `<div>${ok ? `<span>hi</span>` : ""} ${userInput}</div>`;')) == 1,
        ),
        (
            "detects raw innerHTML INSIDE a nested template literal",
            len(find_raw_inner_html_exprs('el.innerHTML = `<div>${ok ? `<span>${userInput}</span>` : ""}</div>`;')) == 1,
        ),
        (
            "detects trailing unescaped operand after safe call (esc(a) + raw)",
            len(find_raw_inner_html_exprs("el.innerHTML = `<div>${esc(a) + rawInput}</div>`;")) == 1,
        ),
        (
            "detects fallback unescaped operand after safe call (esc(a) || raw)",
            len(find_raw_inner_html_exprs("el.innerHTML = `<div>${esc(a) || rawInput}</div>`;")) == 1,
        ),
        (
            "allows esc(), static ternary, and safe nested template in innerHTML",
            len(find_raw_inner_html_exprs('el.innerHTML = `<div class="${on ? \'active\' : \'\'}">${ok ? `<span>${esc(name)}</span>` : ""}</div>`;')) == 0,
        ),
        (
            "allows *HTML() helper in innerHTML",
            len(find_raw_inner_html_exprs("el.innerHTML = `<div>${renderCardsHTML(items)}</div>`;")) == 0,
        ),
        (
            "detects bare PDF getDocument() call",
            len(find_pdf_get_document_issues("pdfjsLib.getDocument(url)")) == 1,
        ),
        (
            "detects PDF getDocument() missing isEvalSupported",
            len(find_pdf_get_document_issues("pdfjsLib.getDocument({ data: buf })")) == 1,
        ),
        (
            "detects PDF getDocument() with isEvalSupported: true",
            len(find_pdf_get_document_issues("pdfjsLib.getDocument({ data: buf, isEvalSupported: true })")) == 1,
        ),
        (
            "allows safe PDF getDocument() with nested object before isEvalSupported: false",
            len(find_pdf_get_document_issues("pdfjsLib.getDocument({ data: buf, httpHeaders: { x: 1 }, isEvalSupported: false })")) == 0,
        ),
        (
            "detects eval / new Function / document.write / createElement('script')",
            len(find_dangerous_calls("eval(x); new Function(y); document.write(z); document.createElement('script');", "web/foo.js")) == 4,
        ),
        (
            "allows createElement('script') inside web/load.js",
            len(find_dangerous_calls("document.createElement('script');", "web/load.js")) == 0,
        ),
        (
            "detects callable duplicate helper but ignores numeric const",
            defines_callable_helper("const pad = n => String(n).padStart(2, '0');", "pad")
            and not defines_callable_helper("const pad = 12;", "pad"),
        ),
        (
            "ignores !important in CSS comments and catches spaced/uppercase !IMPORTANT",
            count_css_important("/* !important */ .a { color: red ! IMPORTANT; }") == 1,
        ),
    ]

    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        (tmp / "web").mkdir()
        (tmp / "tools" / "hw-worker" / "src").mkdir(parents=True)
        (tmp / "tools" / "omr-service").mkdir(parents=True)
        (tmp / "web" / "sw.js").write_text("const FILES = [\n  // don't break on comment apostrophe\n  'index.html', 'dead.js'\n];\n", encoding="utf-8")
        (tmp / "web" / "index.html").write_text('<script src="big.js"></script><link href="bad.css" rel="stylesheet">', encoding="utf-8")
        (tmp / "web" / "uncached.html").write_text("<h1>hi</h1>", encoding="utf-8")
        (tmp / "web" / "big.js").write_text(
            "function escHtml(s) { return s; }\n"
            "el.innerHTML = `<p>${name}</p>`;\n"
            + "// filler\n" * 805,
            encoding="utf-8",
        )
        (tmp / "web" / "bad.css").write_text(".x { color: red !important; }\n", encoding="utf-8")
        mini_ratchets = {
            "defaultMaxLines": 800,
            "maxLines": {},
            "maxCssImportant": {},
            "allowedHelpers": {"escHtml": []},
            "maxRawInnerHtml": {},
        }
        res = run_repo_checks(tmp, mini_ratchets, quiet=True)
        joined = "\n".join(res.failures)
        cases.extend([
            ("end-to-end catches oversized new file", "file size ratchet: web/big.js <= 800 lines" in joined),
            ("end-to-end catches new CSS !important", "CSS !important ratchet: web/bad.css <= 0" in joined),
            ("end-to-end catches uncached asset in sw.js (href-before-rel)", "sw.js caches bad.css" in joined),
            ("end-to-end catches uncached HTML page in sw.js", "sw.js caches disk asset web/uncached.html" in joined),
            ("end-to-end catches dead entry in sw.js", "sw.js entry exists on disk: web/dead.js" in joined),
            ("end-to-end catches duplicate helper", "no new duplicate helper 'escHtml'" in joined),
            ("end-to-end catches raw innerHTML in new file", "raw innerHTML ratchet: web/big.js <= 0" in joined),
        ])

    failed = [name for name, ok in cases if not ok]
    for name in failed:
        print(f"SELF-TEST FAIL: {name}")
    print(f"architecture self-test: {len(cases) - len(failed)} passed, {len(failed)} failed")
    return 1 if failed else 0


def main(argv: Sequence[str]) -> int:
    if "--self-test" in argv:
        return run_self_test()

    print("==== architecture-test")
    ratchets = json.loads(RATCHETS_PATH.read_text(encoding="utf-8"))
    result = run_repo_checks(ROOT, ratchets)
    if result.notes:
        print("ratchet-tighten opportunities:")
        for note in result.notes[:10]:
            print(f"  - {note}")
    print(f"architecture: {result.passed} passed, {len(result.failures)} failed")
    return 1 if result.failures else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
