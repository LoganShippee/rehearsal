#!/usr/bin/env python3
"""Compare the browser merger with Python in WebKit (SCAN_BROWSER=chrome for Chrome).

Use --public-output-dir DIR with a directory containing the three public scans'
named subdirectories and their input.lyrics-ocr.json files.
"""

import argparse
from collections import Counter
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from types import SimpleNamespace
from unittest.mock import patch
import xml.etree.ElementTree as ET

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(REPO / "tools/omr-service"))
import homr_merge

PUBLIC_SCORES = ("satb-piano", "satb-piano-photocopy", "monteverdi-5-pages")


def case(name, pages, **options):
    return {"name": name, "pages": pages, "options": options}


def guarded_path(path):
    path = Path(path).resolve()
    if any(part == "real" or re.match(r"r[1-4](?:\.|$)", part) for part in path.parts):
        raise ValueError("Private scan paths are excluded.")
    return path


def repository_cases(folder):
    spec = importlib.util.spec_from_file_location("omr_tests", REPO / "tests/omr-service-test.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    suite = module.OMRServiceTestSuite
    names = [name for name in sorted(vars(suite)) if re.match(r"test_(20[a-r]?|25[bc]?)_", name)]
    names = [name for name in names if not name.startswith(("test_20g_", "test_20e_"))]
    original = homr_merge.merge_pages_with_maps
    internals = {name: fn for name, fn in vars(homr_merge).items() if name.startswith("_") and callable(fn)}
    cases = []

    class ProgressSection(Exception):
        pass

    def stop_at_progress(**_):
        raise ProgressSection()

    for name in names:
        test = suite(name)
        test.tmpdir = SimpleNamespace(name=str(folder))
        test._start_omr_server = stop_at_progress

        def capture(paths, hints=None, page_words=None, line_info=None, page_nums=None):
            # The repository also tests deliberately broken Python helpers.
            if all(getattr(homr_merge, attr) is fn for attr, fn in internals.items()):
                item = case(name.split("_", 2)[1], [guarded_path(p).read_text() if p else None for p in paths],
                            hints=hints, pageWords=page_words, pageNums=page_nums)
                if item not in cases:
                    cases.append(item)
            return original(paths, hints, page_words, line_info, page_nums)

        with patch.object(homr_merge, "merge_pages_with_maps", capture):
            try:
                getattr(test, name)()
            except ProgressSection:
                pass
    numbers = Counter()
    for item in cases:
        name = item["name"]
        numbers[name] += 1
        item["name"] = f"repo/{name}/{numbers[name]}"
    return cases, suite


def synthetic_cases(suite, folder):
    def note(duration, voice=1, staff=""):
        return ("<note><pitch><step>A</step><octave>4</octave></pitch>"
                f"<duration>{duration}</duration><voice>{voice}</voice>{staff}</note>")

    def bar(clef, div, body, staves=""):
        return (f"<measure><attributes><divisions>{div}</divisions><key><fifths>2</fifths></key>"
                f"<time><beats>5</beats><beat-type>8</beat-type></time>{staves}"
                f"<clef><sign>{clef}</sign></clef></attributes>{body}</measure>")

    def page(*parts):
        return "<score-partwise><work><work-title>Fixture</work-title></work>" + "".join(
            f'<part id="P{i}">{measures}</part>' for i, measures in enumerate(parts, 1)) + "</score-partwise>"

    upper = bar("G", 2, note(4, 2) + "<forward><duration>1</duration></forward>" +
                "<backup><duration>2</duration></backup>" + note(2, 2))
    lower = bar("F", 3, note(6, 2) + "<barline/>") + "<measure>" + note(6) + "</measure>"
    grand = bar("G", 1, note(1, staff="<staff>2</staff>"), "<staves>2</staves>")
    treble = bar("G", 3, note(6))
    bass = bar("F", 3, note(6))
    test = suite()
    test.tmpdir = SimpleNamespace(name=str(folder))
    named = [("E", False, "Flute"), ("C", True, "All voices in unison"), ("G", False, "Drum")]
    _, words, xml = test._line_role_pages([(named, 2), (named[:2], 2)], name="synthetic-lines")
    rows = homr_merge.read_staff_rows(words["staffs"], 1000, 1000)
    # Reproduce a real planning failure with a token whose geometry is missing.
    broken_words = dict(words, ocr=dict(words["ocr"], lines=[{"tokens": [{"text": "Flute"}]}]))
    return [
        case("synthetic/divisions-brace-forward-backup-short-staff", [page(upper, lower)],
             hints={"setup": "piano-solo"}),
        case("synthetic/clef-alignment-master-growth-and-padding",
             [page(treble, treble + treble, bass, grand), None, page(bass)],
             hints='{"setup":" CHOIR-PIANO ","voiceCount":2}', pageNums=[4, 5, 9]),
        case("synthetic/missing-grand-and-redundant-page-headers",
             [page(treble + treble), page(treble, grand), page(treble, grand)]),
        case("synthetic/plain-padding-uses-reference-divisions",
             [page(treble, grand), page(treble + treble)]),
        case("synthetic/piano-solo-extra-staff-below", [page(grand, bass)], hints={"setup": "piano-solo"}),
        case("synthetic/named-flute-and-percussion", [xml], pageWords=[words]),
        case("synthetic/pixel-staff-rows", [xml], pageWords=[words], staffRows=[rows]),
        case("synthetic/ocr-fallback", [xml], pageWords=[broken_words]),
        case("synthetic/no-pages", [None, None], hints={"voiceCount": 4}),
    ]


def public_cases(folder):
    for name in PUBLIC_SCORES:
        path = guarded_path(folder / name / "input.lyrics-ocr.json")
        data = json.loads(path.read_text())
        pages = data["sourcePages"]
        if len(pages) < 2 or any(not page.get("xml") for page in pages):
            raise ValueError(f"Expected multiple saved page scans for {name}")
        numbers = [page["page"] for page in pages]
        ocr = {page["page"]: page for page in data["pages"]}
        words = [{"ocr": ocr.get(page["page"]), "staffs": page["staffs"], "page": page["page"]} for page in pages]
        yield case(f"public/{name}", [page["xml"] for page in pages], pageWords=words, pageNums=numbers)


def python_output(item, folder):
    paths = []
    for i, xml in enumerate(item["pages"]):
        path = folder / f"input-{i}.musicxml"
        if xml is not None:
            path.write_text(xml, encoding="utf-8")
        paths.append(path if xml is not None else None)
    options = item["options"]
    info = {}
    root, _, _, maps, counts = homr_merge.merge_pages_with_maps(
        paths, options.get("hints"), options.get("pageWords"), info, options.get("pageNums"))
    # Object keys become strings when maps cross the JSON boundary.
    return json.loads(json.dumps(dict(xml=ET.tostring(root, encoding="unicode") if root is not None else None,
                                     partMaps=maps, measureCounts=counts, lineInfo=info)))


def clean_xml(xml):
    if xml is None:
        return None

    def node(el):
        children = [[f"{ch.tag}[{i}]", node(ch)] for i, ch in enumerate(el, 1)]
        return {"tag": el.tag, "attributes": el.attrib, "text": (el.text or "").strip(),
                "tail": (el.tail or "").strip(), "children": dict(children)}

    return node(ET.fromstring(xml))


def differences(expected, actual, path):
    if isinstance(expected, dict) and isinstance(actual, dict):
        for key in sorted(expected.keys() | actual.keys()):
            at = f"{path}/{key}"
            if key not in expected:
                yield f"{at}: unexpected"
            elif key not in actual:
                yield f"{at}: missing"
            else:
                yield from differences(expected[key], actual[key], at)
    elif isinstance(expected, list) and isinstance(actual, list):
        for i in range(max(len(expected), len(actual))):
            at = f"{path}[{i}]"
            if i >= len(expected):
                yield f"{at}: unexpected"
            elif i >= len(actual):
                yield f"{at}: missing"
            else:
                yield from differences(expected[i], actual[i], at)
    elif expected != actual:
        yield f"{path}: Python {expected!r}, browser {actual!r}"


def browser_case(item):
    options = item["options"].copy()
    if options.get("staffRows"):
        # Test that pixel rows alone work in the browser. Python gets the original staff text.
        options["pageWords"] = [{k: v for k, v in words.items() if k != "staffs"}
                                for words in options["pageWords"]]
    return {"pages": item["pages"], "options": options}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--public-output-dir", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="scan-merge-") as scratch:
        folder = Path(scratch)
        fixtures, suite = repository_cases(folder)
        synthetic = synthetic_cases(suite, folder)
        public = list(public_cases(args.public_output_dir)) if args.public_output_dir else []
        cases = fixtures + synthetic + public
        expected = [python_output(item, folder) for item in cases]
        payload = folder / "cases.json"
        payload.write_text(json.dumps([browser_case(item) for item in cases]), encoding="utf-8")
        actual = json.loads(subprocess.check_output(["node", HERE / "check-merge-browser.mjs", payload]))
        if len(actual) != len(cases):
            raise ValueError(f"Expected {len(cases)} browser results, got {len(actual)}")
    failed = total = 0
    for item, left, right in zip(cases, expected, actual):
        if "error" in right:
            diffs = [right["error"]]
        else:
            left["xml"], right["xml"] = clean_xml(left["xml"]), clean_xml(right["xml"])
            diffs = list(differences(left, right, ""))
        if diffs:
            failed += 1
            total += len(diffs)
            for diff in diffs:
                print(f"{item['name']}{diff}")
        elif item in public:
            print(f"{item['name']}: {len(item['pages'])} pages, {sum(left['measureCounts'])} measures, 0 differences")
    browser = "Chrome" if os.environ.get("SCAN_BROWSER") == "chrome" else "WebKit"
    print(f"{browser}: {len(cases) - failed}/{len(cases)} cases matched "
          f"({len(fixtures)} repository, {len(synthetic)} synthetic, {len(public)} public scores). {total} differences.")
    return bool(failed)


if __name__ == "__main__":
    sys.exit(main())
