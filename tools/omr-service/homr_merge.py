"""Layout-aware multi-page merging and progress emitters for HOMR.

Kept free of top-level HOMR/ONNX imports so it can be unit-tested directly with
Python stdlib.
"""

from collections import Counter
import copy
import itertools
import json
import math
import os
from pathlib import Path
import re
import struct
import sys
import xml.etree.ElementTree as ET


_IMGPOS_RE = re.compile(r"imgpos:\s*(-?\d+),\s*(-?\d+)")


VALID_SETUPS = ("auto", "choir-piano", "choir-acappella", "single-part", "piano-solo")
VALID_KEY_MODES = ("auto", "single", "changes")
VALID_METER_MODES = ("auto", "single", "changes")
VALID_OTHER_LINES = ("auto", "none", "instrument", "percussion", "both")


def parse_scan_hints(raw=None):
    """Normalize optional pre-scan hints from a dict, JSON string, or env var."""
    data = {}
    if isinstance(raw, dict):
        data = raw
    elif isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                data = parsed
        except (ValueError, TypeError):
            data = {}
    setup = str(data.get("setup") or "auto").strip().lower()
    if setup not in VALID_SETUPS:
        setup = "auto"
    raw_vc = data.get("voiceCount")
    voice_count = None
    if raw_vc is not None and str(raw_vc).strip() not in ("", "auto", "0", "none", "null"):
        try:
            vc = int(raw_vc)
            if 1 <= vc <= 8:
                voice_count = vc
        except (ValueError, TypeError):
            voice_count = None
    key_mode = str(data.get("keyMode") or "auto").strip().lower()
    if key_mode not in VALID_KEY_MODES:
        key_mode = "auto"
    meter_mode = str(data.get("meterMode") or "auto").strip().lower()
    if meter_mode not in VALID_METER_MODES:
        meter_mode = "auto"
    other_lines = str(data.get("otherLines") or "auto").strip().lower()
    if other_lines not in VALID_OTHER_LINES:
        other_lines = "auto"
    return {
        "setup": setup,
        "voiceCount": voice_count,
        "keyMode": key_mode,
        "meterMode": meter_mode,
        "otherLines": other_lines,
    }


def emit_progress(payload):
    """Emit a structured progress line consumed by tools/omr-service/server.py."""
    print("REHEARSAL_PROGRESS " + json.dumps(payload, separators=(",", ":")), flush=True)


def emit_page_ready(payload):
    """Emit a structured page-ready event consumed by tools/omr-service/server.py."""
    print("REHEARSAL_PAGE_READY " + json.dumps(payload, separators=(",", ":")), flush=True)


def resolve_slots_in_layout(row, layout, hints=None):
    """Assign staffs of a smaller system to slots of the page's largest layout.

    Replaces homr.staff_parsing._slots_in_layout. HOMR returns None whenever
    more than one slot combination matches (for example, 1 voice + piano on a
    page whose largest system has 2 voices + piano), which causes HOMR to drop
    into a single-part fallback and lose parts across the whole score. Returning
    matches[0] assigns upper voices top-down instead.
    """
    matches = [
        slots
        for slots in itertools.combinations(range(len(layout)), len(row))
        if all(
            layout[slot] == is_grandstaff
            for slot, is_grandstaff in zip(slots, row)
        )
    ]
    if not matches:
        return None
    if len(matches) == 1:
        return matches[0]
    norm = parse_scan_hints(hints)
    if norm["setup"] == "piano-solo" and len(row) == 1 and row[0]:
        return matches[-1]
    return matches[0]


def _part_is_grand(part_el, score_part_el=None):
    for attrib in part_el.findall("./measure/attributes"):
        staves = attrib.findtext("staves")
        if staves and staves.strip().isdigit() and int(staves.strip()) >= 2:
            return True
    for note in part_el.findall("./measure/note"):
        st = note.findtext("staff")
        if st and st.strip().isdigit() and int(st.strip()) >= 2:
            return True
    if score_part_el is not None:
        sound = score_part_el.findtext("score-instrument/instrument-sound", "")
        if sound == "keyboard.piano":
            staves_vals = [
                int(a.findtext("staves").strip())
                for a in part_el.findall("./measure/attributes")
                if (a.findtext("staves") or "").strip().isdigit()
            ]
            if any(v >= 2 for v in staves_vals):
                return True
    return False


def _part_clef_info(part_el):
    """Return list of (number, sign, line, octave_change) for the part's first clefs."""
    clefs = []
    for attrib in part_el.findall("./measure/attributes"):
        found = attrib.findall("clef")
        if found:
            for c in found:
                clefs.append((
                    c.get("number") or "1",
                    (c.findtext("sign") or "G").strip().upper(),
                    (c.findtext("line") or "").strip(),
                    (c.findtext("clef-octave-change") or "").strip(),
                ))
            break
    if not clefs:
        return [("1", "G", "2", "")]
    return clefs


def _part_primary_clef(part_el):
    return _part_clef_info(part_el)[0][1]


def _extract_page_info(xml_path):
    root = ET.parse(xml_path).getroot()
    sp_map = {
        sp.get("id"): sp
        for sp in root.findall("part-list/score-part")
        if sp.get("id")
    }
    parts = []
    for idx, p_el in enumerate(root.findall("part")):
        pid = p_el.get("id") or f"P{idx + 1}"
        measures = p_el.findall("measure")
        sp_el = sp_map.get(pid)
        is_grand = _part_is_grand(p_el, sp_el)
        clefs = _part_clef_info(p_el)
        parts.append({
            "index": idx,
            "id": pid,
            "el": p_el,
            "score_part": sp_el,
            "is_grand": is_grand,
            "clefs": clefs,
            "primary_clef": clefs[0][1] if clefs else "G",
            "measures": measures,
            "measure_count": len(measures),
        })
    return root, parts


def _looks_like_brace_missed_pair(parts):
    """True when the bottom two single staves look like treble+bass piano."""
    if len(parts) < 2:
        return False
    a, b = parts[-2], parts[-1]
    return (not a["is_grand"] and not b["is_grand"]
            and a["primary_clef"] == "G" and b["primary_clef"] == "F")


def _lcm(a, b):
    return math.lcm(max(1, int(a)), max(1, int(b)))


def _scale_measure_durations(measure_el, factor):
    if factor == 1:
        return
    for attrib in measure_el.findall("attributes"):
        div = attrib.find("divisions")
        if div is not None and (div.text or "").strip().isdigit():
            div.text = str(int(div.text.strip()) * factor)
    for tag in ("note", "backup", "forward"):
        for el in measure_el.findall(tag):
            dur = el.find("duration")
            if dur is not None and (dur.text or "").strip().isdigit():
                dur.text = str(int(dur.text.strip()) * factor)


def _measure_divisions(measure_el, fallback=1):
    for attrib in measure_el.findall("attributes"):
        div = attrib.find("divisions")
        if div is not None and (div.text or "").strip().isdigit():
            val = int(div.text.strip())
            if val > 0:
                return val
    return max(1, int(fallback))


def _measure_primary_duration(measure_el):
    """Estimate timeline length of staff 1 in divisions for <backup>."""
    target_voice = None
    first_voice = None
    for ch in list(measure_el):
        if ch.tag == "note" and ch.find("chord") is None:
            voice = (ch.findtext("voice") or "1").strip()
            if first_voice is None:
                first_voice = voice
            if voice == "1":
                target_voice = "1"
                break
    if target_voice is None:
        target_voice = first_voice if first_voice is not None else "1"
    pos = 0
    max_pos = 0
    last_dur = 0
    for ch in list(measure_el):
        if ch.tag == "note":
            if ch.find("chord") is not None:
                continue
            dur_txt = (ch.findtext("duration") or "").strip()
            dur = int(dur_txt) if dur_txt.isdigit() else 0
            # Only track voice 1 / first voice if polyphonic
            voice = (ch.findtext("voice") or "1").strip()
            if voice == target_voice:
                pos += dur
                last_dur = dur
                if pos > max_pos:
                    max_pos = pos
        elif ch.tag == "forward":
            dur_txt = (ch.findtext("duration") or "").strip()
            pos += int(dur_txt) if dur_txt.isdigit() else 0
            if pos > max_pos:
                max_pos = pos
        elif ch.tag == "backup":
            dur_txt = (ch.findtext("duration") or "").strip()
            pos = max(0, pos - (int(dur_txt) if dur_txt.isdigit() else 0))
    return max(max_pos, last_dur)


def _merge_two_single_parts_to_grand(upper_part, lower_part):
    """Combine two single-staff parts (G + F) into a 2-staff grand-staff part."""
    merged = ET.Element("part", id=upper_part["id"])
    u_ms = upper_part["measures"]
    l_ms = lower_part["measures"]
    count = max(len(u_ms), len(l_ms))
    u_div = 1
    l_div = 1
    for i in range(count):
        um = copy.deepcopy(u_ms[i]) if i < len(u_ms) else None
        lm = copy.deepcopy(l_ms[i]) if i < len(l_ms) else None
        if um is not None:
            u_div = _measure_divisions(um, u_div)
        if lm is not None:
            l_div = _measure_divisions(lm, l_div)
        common_div = _lcm(u_div, l_div)
        if um is not None:
            _scale_measure_durations(um, common_div // u_div)
        if lm is not None:
            _scale_measure_durations(lm, common_div // l_div)

        ref = um if um is not None else lm
        m_out = ET.Element("measure", number=ref.get("number") or str(i + 1))

        # Merge attributes
        u_attr = um.find("attributes") if um is not None else None
        l_attr = lm.find("attributes") if lm is not None else None
        if u_attr is not None or l_attr is not None or i == 0:
            out_attr = ET.SubElement(m_out, "attributes")
            div_val = None
            for src in (u_attr, l_attr):
                if src is not None and src.find("divisions") is not None:
                    div_val = src.findtext("divisions")
                    break
            if div_val is not None:
                ET.SubElement(out_attr, "divisions").text = div_val
            elif i == 0:
                ET.SubElement(out_attr, "divisions").text = str(common_div)
            for tag in ("key", "time"):
                for src in (u_attr, l_attr):
                    if src is not None and src.find(tag) is not None:
                        out_attr.append(copy.deepcopy(src.find(tag)))
                        break
            if i == 0:
                ET.SubElement(out_attr, "staves").text = "2"
                u_clef = u_attr.find("clef") if u_attr is not None else None
                c1 = copy.deepcopy(u_clef) if u_clef is not None else _make_clef_el("1", "G", "2", "")
                c1.set("number", "1")
                out_attr.append(c1)
                l_clef = l_attr.find("clef") if l_attr is not None else None
                c2 = copy.deepcopy(l_clef) if l_clef is not None else _make_clef_el("2", "F", "4", "")
                c2.set("number", "2")
                out_attr.append(c2)

        # Upper staff entries
        if um is not None:
            for ch in list(um):
                if ch.tag == "attributes":
                    continue
                if ch.tag == "note":
                    st = ch.find("staff")
                    if st is None:
                        st = ET.SubElement(ch, "staff")
                    st.text = "1"
                m_out.append(ch)
            backup_dur = _measure_primary_duration(um)
        else:
            backup_dur = 0

        if lm is not None:
            if backup_dur > 0:
                bk = ET.SubElement(m_out, "backup")
                ET.SubElement(bk, "duration").text = str(backup_dur)
            for ch in list(lm):
                if ch.tag in ("attributes", "barline"):
                    continue
                if ch.tag == "note":
                    v = ch.find("voice")
                    if v is None:
                        v = ET.SubElement(ch, "voice")
                        v.text = "5"
                    else:
                        vt = (v.text or "1").strip()
                        v.text = str(int(vt) + 4) if vt.isdigit() else "5"
                    st = ch.find("staff")
                    if st is None:
                        st = ET.SubElement(ch, "staff")
                    st.text = "2"
                m_out.append(ch)
        merged.append(m_out)

    merged_ms = merged.findall("measure")
    return {
        "index": upper_part["index"],
        "id": upper_part["id"],
        "el": merged,
        "score_part": upper_part["score_part"],
        "is_grand": True,
        "clefs": [("1", "G", "2", ""), ("2", "F", "4", "")],
        "primary_clef": "G",
        "measures": merged_ms,
        "measure_count": len(merged_ms),
    }


def _make_clef_el(number, sign, line, octave_change):
    attrs = {"number": str(number)} if number else {}
    el = ET.Element("clef", attrs)
    ET.SubElement(el, "sign").text = sign or "G"
    default_line = "4" if (sign or "").upper() == "F" else ("3" if (sign or "").upper() == "C" else "2")
    ET.SubElement(el, "line").text = line or default_line
    if octave_change:
        ET.SubElement(el, "clef-octave-change").text = octave_change
    return el


def _has_notes(part):
    return any(m.find("note/pitch") is not None or m.find("note/unpitched") is not None for m in part["measures"])


def _drop_quiet(parts, keep):
    """Too many lines for the slots: give up resting ones first, from the bottom."""
    quiet = [p["index"] for p in reversed(parts) if not _has_notes(p)][:max(0, len(parts) - keep)]
    return [p for p in parts if p["index"] not in quiet]


def _sung_singles(parts, expects_piano):
    """Single-staff lines with notes, not counting a piano whose brace was missed."""
    singles = [p for p in parts if not p["is_grand"]]
    if expects_piano and len(singles) == len(parts) and _looks_like_brace_missed_pair(parts):
        singles = singles[:-2]
    return [p for p in singles if _has_notes(p)]


def _determine_master_layout(pages, hints):
    """The hinted layout, grown so that no line with notes is left without a part."""
    base = _hinted_layout(pages, hints)
    expects_piano = True in base
    singles = max((len(_sung_singles(parts, expects_piano)) for _, parts in pages), default=0)
    grands = max((sum(p["is_grand"] and _has_notes(p) for p in parts) for _, parts in pages), default=0)
    more_singles = max(0, singles - base.count(False))
    more_grands = max(0, grands - base.count(True))
    if not more_singles and not more_grands:
        return base
    layout = list(base)
    at = layout.index(True) if expects_piano else len(layout)
    if hints["setup"] == "piano-solo":
        sides = {p["index"] > g["index"] for _, parts in pages for g in parts if g["is_grand"]
                 for p in parts if not p["is_grand"] and _has_notes(p)}
        if sides == {True}:
            at = len(layout)
    layout[at:at] = [False] * more_singles
    end = max((i + 1 for i, g in enumerate(layout) if g), default=len(layout))
    layout[end:end] = [True] * more_grands
    return layout


def _hinted_layout(pages, hints):
    """Choose the canonical slot layout: list of bools (True = grand staff)."""
    setup = hints["setup"]
    vc = hints["voiceCount"]

    if setup == "piano-solo":
        return [True]
    if setup == "single-part":
        return [False]
    if setup == "choir-piano" and vc is not None:
        return [False] * vc + [True]
    if setup == "choir-acappella" and vc is not None:
        return [False] * vc

    max_grand = max((sum(1 for p in parts if p["is_grand"]) for _, parts in pages), default=0)
    if setup == "choir-acappella":
        max_grand = 0
    elif setup == "choir-piano":
        max_grand = max(1, min(1, max_grand or 1))

    if max_grand == 0:
        max_singles = max((sum(not p["is_grand"] for p in parts) for _, parts in pages), default=1)
        return [False] * max(1, max_singles)

    # Ignore pages without a grand staff when they look like a brace-missed page
    # whose bottom two staves are G + F (so they don't inflate vocal slot count).
    max_above = 0
    max_below = 0
    for _, parts in pages:
        grand_idxs = [i for i, p in enumerate(parts) if p["is_grand"]]
        if grand_idxs:
            first_g = grand_idxs[0]
            last_g = grand_idxs[-1]
            above = sum(1 for p in parts[:first_g] if not p["is_grand"])
            below = sum(1 for p in parts[last_g + 1:] if not p["is_grand"])
            max_above = max(max_above, above)
            max_below = max(max_below, below)
        elif _looks_like_brace_missed_pair(parts):
            max_above = max(max_above, len(parts) - 2)
    if setup == "choir-piano":
        max_grand = 1
        max_below = 0
    return [False] * max_above + [True] * max_grand + [False] * max_below


def _align_singles(single_parts, single_slots, slot_clefs):
    """Map single-staff parts to canonical single-staff slots using clef-first matching."""
    if not single_parts or not single_slots:
        return {}
    if len(single_parts) >= len(single_slots):
        single_parts = _drop_quiet(single_parts, len(single_slots))
        return {p["index"]: s for p, s in zip(single_parts, single_slots)}

    # Check if clefs give a cleaner match than raw top-down (e.g. Yo Vivo p1 has [G, F]
    # and canonical voices are [G, G, F]).
    mapping = {}
    used_slots = set()
    remaining_parts = []
    # First pass: exact clef match for non-G clefs (e.g. bass F voice)
    for p in single_parts:
        if p["primary_clef"] != "G":
            matched = next(
                (s for s in single_slots if s not in used_slots and slot_clefs.get(s) == p["primary_clef"]),
                None,
            )
            if matched is not None:
                mapping[p["index"]] = matched
                used_slots.add(matched)
                continue
        remaining_parts.append(p)
    # Second pass: match remaining parts by clef top-down, then any free slot top-down
    for p in remaining_parts:
        matched = next(
            (s for s in single_slots if s not in used_slots and slot_clefs.get(s) == p["primary_clef"]),
            None,
        )
        if matched is None:
            matched = next((s for s in single_slots if s not in used_slots), None)
        if matched is not None:
            mapping[p["index"]] = matched
            used_slots.add(matched)
    return mapping


def _learn_slot_clefs(pages, layout):
    """Learn typical clef(s) per canonical slot from pages matching the full layout."""
    votes = [Counter() for _ in layout]
    full_pages = [
        parts for _, parts in pages
        if [p["is_grand"] for p in parts] == layout
    ]
    source_pages = full_pages if full_pages else [parts for _, parts in pages]
    for parts in source_pages:
        if full_pages:
            for slot, p in enumerate(parts):
                votes[slot][tuple(p["clefs"])] += 1
        else:
            grand_slots = [i for i, g in enumerate(layout) if g]
            single_slots = [i for i, g in enumerate(layout) if not g]
            g_parts = [p for p in parts if p["is_grand"]]
            s_parts = [p for p in parts if not p["is_grand"]]
            for s, p in zip(grand_slots, g_parts):
                votes[s][tuple(p["clefs"])] += 1
            for s, p in zip(single_slots, s_parts):
                votes[s][tuple(p["clefs"])] += 1
    out = []
    for slot, is_grand in enumerate(layout):
        if votes[slot]:
            out.append(list(votes[slot].most_common(1)[0][0]))
        elif is_grand:
            out.append([("1", "G", "2", ""), ("2", "F", "4", "")])
        else:
            out.append([("1", "G", "2", "")])
    return out


def _clef_map_from_attrib(attrib):
    result = {}
    for clef in attrib.findall("clef"):
        num = clef.get("number") or "1"
        result[num] = (
            (clef.findtext("sign") or "").strip(),
            (clef.findtext("line") or "").strip(),
            (clef.findtext("clef-octave-change") or "").strip(),
        )
    return result


def _dict_of_el(el):
    if el is None:
        return None
    return tuple((ch.tag, (ch.text or "").strip()) for ch in list(el))


def _update_in_force(state, measure_el):
    for attrib in measure_el.findall("attributes"):
        div = attrib.findtext("divisions")
        if div is not None and div.strip():
            state["divisions"] = div.strip()
        key = attrib.find("key")
        if key is not None:
            state["key"] = _dict_of_el(key)
        tm = attrib.find("time")
        if tm is not None:
            state["time"] = _dict_of_el(tm)
        st = attrib.findtext("staves")
        if st is not None and st.strip():
            state["staves"] = st.strip()
        if attrib.findall("clef"):
            state["clefs"] = _clef_map_from_attrib(attrib)


def _strip_redundant_attributes(measure_el, in_force):
    for attrib in list(measure_el.findall("attributes")):
        div = attrib.find("divisions")
        if div is not None and (div.text or "").strip() == in_force.get("divisions"):
            attrib.remove(div)
        key = attrib.find("key")
        if key is not None and _dict_of_el(key) == in_force.get("key"):
            attrib.remove(key)
        tm = attrib.find("time")
        if tm is not None and _dict_of_el(tm) == in_force.get("time"):
            attrib.remove(tm)
        st = attrib.find("staves")
        if st is not None and (st.text or "").strip() == in_force.get("staves"):
            attrib.remove(st)
        clefs = attrib.findall("clef")
        if clefs and _clef_map_from_attrib(attrib) == in_force.get("clefs"):
            for c in clefs:
                attrib.remove(c)
        if len(list(attrib)) == 0 and not attrib.attrib:
            measure_el.remove(attrib)


def _extract_measure_template(ref_measures):
    """Collect per-measure divisions/key/time from a reference part on the same page."""
    cur_div = "1"
    cur_key = None
    cur_time = None
    templates = []
    for m in ref_measures:
        for attrib in m.findall("attributes"):
            d = attrib.findtext("divisions")
            if d and d.strip():
                cur_div = d.strip()
            k = attrib.find("key")
            if k is not None:
                cur_key = copy.deepcopy(k)
            t = attrib.find("time")
            if t is not None:
                cur_time = copy.deepcopy(t)
        templates.append((cur_div, copy.deepcopy(cur_key), copy.deepcopy(cur_time)))
    return templates


def _measure_duration_from_time(divisions_str, time_el):
    div = int(divisions_str) if str(divisions_str).isdigit() and int(divisions_str) > 0 else 1
    beats = 4
    beat_type = 4
    if time_el is not None:
        bt_txt = (time_el.findtext("beats") or "").strip()
        tp_txt = (time_el.findtext("beat-type") or "").strip()
        if bt_txt.isdigit() and int(bt_txt) > 0:
            beats = int(bt_txt)
        if tp_txt.isdigit() and int(tp_txt) > 0:
            beat_type = int(tp_txt)
    dur = int(round(div * beats * (4.0 / beat_type)))
    return max(1, dur)


def _build_whole_rest_measure(number, is_grand, clefs, divisions, key_el, time_el, include_header):
    m = ET.Element("measure", number=str(number))
    attrib = ET.SubElement(m, "attributes")
    if include_header:
        ET.SubElement(attrib, "divisions").text = str(divisions)
        if key_el is not None:
            attrib.append(copy.deepcopy(key_el))
        if time_el is not None:
            attrib.append(copy.deepcopy(time_el))
        if is_grand:
            ET.SubElement(attrib, "staves").text = "2"
        for num, sign, line, oct_chg in clefs:
            attrib.append(_make_clef_el(num if is_grand else "", sign, line, oct_chg))
    else:
        if key_el is not None:
            attrib.append(copy.deepcopy(key_el))
        if time_el is not None:
            attrib.append(copy.deepcopy(time_el))
        if len(list(attrib)) == 0:
            m.remove(attrib)
    dur = _measure_duration_from_time(divisions, time_el)
    n1 = ET.SubElement(m, "note")
    ET.SubElement(n1, "rest", measure="yes")
    ET.SubElement(n1, "duration").text = str(dur)
    ET.SubElement(n1, "voice").text = "1"
    if is_grand:
        ET.SubElement(n1, "staff").text = "1"
        bk = ET.SubElement(m, "backup")
        ET.SubElement(bk, "duration").text = str(dur)
        n2 = ET.SubElement(m, "note")
        ET.SubElement(n2, "rest", measure="yes")
        ET.SubElement(n2, "duration").text = str(dur)
        ET.SubElement(n2, "voice").text = "5"
        ET.SubElement(n2, "staff").text = "2"
    return m


# Printed names that prove a line is for an instrument: word -> (sound, MIDI program).
_INSTRUMENTS = {
    "instrument": ("wind.flutes.flute", 74), "flute": ("wind.flutes.flute", 74),
    "piccolo": ("wind.flutes.flute.piccolo", 73), "fife": ("wind.flutes.flute", 73),
    "recorder": ("wind.flutes.recorder", 75), "whistle": ("wind.flutes.whistle.tin", 79),
    "oboe": ("wind.reed.oboe", 69), "clarinet": ("wind.reed.clarinet", 72),
    "bassoon": ("wind.reed.bassoon", 71), "saxophone": ("wind.reed.saxophone", 66),
    "trumpet": ("brass.trumpet", 57), "horn": ("brass.french-horn", 61),
    "trombone": ("brass.trombone", 58), "tuba": ("brass.tuba", 59),
    "violin": ("strings.violin", 41), "fiddle": ("strings.violin", 41),
    "viola": ("strings.viola", 42), "cello": ("strings.cello", 43),
    "violoncello": ("strings.cello", 43), "contrabass": ("strings.contrabass", 44),
    "guitar": ("pluck.guitar", 25), "ukulele": ("pluck.ukulele", 25), "harp": ("pluck.harp", 47),
    "glockenspiel": ("pitched-percussion.glockenspiel", 10),
    "xylophone": ("pitched-percussion.xylophone", 14), "marimba": ("pitched-percussion.marimba", 13),
    "metallophone": ("pitched-percussion.metallophone", 12), "vibraphone": ("pitched-percussion.vibraphone", 12),
    "handbells": ("pitched-percussion.hand-bell", 15), "chimes": ("pitched-percussion.tubular-bells", 15),
}
_PERCUSSION = {
    "percussion", "drum", "drums", "tambourine", "triangle", "congas", "conga", "bongos", "djembe",
    "shaker", "maracas", "claves", "woodblock", "cymbal", "cymbals", "cowbell", "guiro", "cajon",
}
# Short forms are only trusted in the margin beside a staff; elsewhere they could be anything.
_SHORT_NAMES = {
    "inst": "instrument", "instr": "instrument", "fl": "flute", "ob": "oboe", "cl": "clarinet",
    "vln": "violin", "vla": "viola", "vc": "cello", "tpt": "trumpet", "hn": "horn", "gtr": "guitar",
    "glock": "glockenspiel", "sax": "saxophone", "perc": "percussion", "rec": "recorder",
}
_LABEL_EXTRAS = {
    "a", "b", "c", "f", "g", "bb", "eb", "b♭", "e♭", "solo", "opt", "optional", "or", "and", "in",
    "hand", "body", "bass", "snare", "alto", "tenor", "soprano", "sopranino", "descant", "treble",
    "tin", "i", "ii", "iii", "1", "2", "3",
}
_VOICE_NAMES = {
    "voices", "unison", "unis", "choir", "chorus", "soprano", "sopranos", "alto", "altos", "tenor",
    "tenors", "baritone", "baritones", "descant", "solo",
}
_VOICE_EXTRAS = {
    "all", "in", "voice", "part", "and", "only", "treble", "bass", "basses", "i", "ii", "iii", "1", "2", "3",
}
_NOT_SUNG = {
    "p", "pp", "ppp", "mp", "mf", "f", "ff", "fff", "fp", "sfz", "cresc", "dim", "decresc", "rit", "rall",
    "accel", "tempo", "poco", "molto", "espr", "legato", "staccato", "dolce", "simile", "ped",
}


def _label_word(text):
    return re.sub(r"[^\w♭♯]", "", text or "")


def _read_label(words, in_margin=False):
    """What a short printed text says about its line, or None when it isn't a line name."""
    words = [w for w in (_label_word(w) for w in words) if w]
    if not words or len(words) > 6 or not (words[0][0].isupper() or words[0][0].isdigit()):
        return None
    low = [w.casefold() for w in words]
    full = [_SHORT_NAMES.get(w, w) if in_margin or w in ("inst", "instr") else w for w in low]
    if any(pair in " ".join(full) for pair in ("double bass", "string bass")):
        full = ["contrabass" if w == "bass" else ("solo" if w in ("double", "string") else w) for w in full]
    names = [w for w in full if w in _INSTRUMENTS or w in _PERCUSSION]
    if names and all(w in names or w in _LABEL_EXTRAS for w in full):
        percussion = all(w in _PERCUSSION for w in names)
        sound, program = ("drum.group.set", 1) if percussion else _INSTRUMENTS[
            next(w for w in names if w in _INSTRUMENTS)]
        shown = []
        for word, plain, whole in zip(words, low, full):
            if plain != whole and whole not in ("contrabass", "solo"):
                word = whole
            shown.append(word if len(word) <= 2 or plain in ("or", "and") else word[0].upper() + word[1:].lower())
        return {"role": "instrument", "name": " ".join(shown), "percussion": percussion,
                "sound": sound, "program": program}
    if any(w in _VOICE_NAMES for w in low) and all(w in _VOICE_NAMES or w in _VOICE_EXTRAS for w in low):
        # A lone "Voices" could be a sung word.
        if low == ["voices"] and not in_margin:
            return None
        return {"role": "voice", "everyone": low[0] == "all" or low[0].startswith("unis")}
    return None


def read_staff_rows(staff_text, width, height):
    """The page's staffs in pixels, in the order the staff file lists them."""
    rows = []
    for line in (staff_text or "").splitlines():
        if not line.strip():
            continue
        try:
            kind, x, y, w, h = map(float, line.split()[:5])
        except ValueError:
            continue
        rows.append({
            "index": len(rows), "grand": kind == 1, "x0": (x - w / 2) * width, "x1": (x + w / 2) * width,
            "y": y * height, "top": (y - h / 2) * height, "bottom": (y + h / 2) * height, "height": h * height,
        })
    return rows


def find_line_labels(lines, rows):
    """Find line names ("C Instrument", "All voices in unison") printed at the start of a staff.

    Returns [(staff index, label, tokens)]. A name sits just above the staff's left end, or
    in the margin beside it.
    """
    if not rows:
        return []
    unit = min(row["height"] for row in rows)
    found = []
    margins = {}
    for line in lines or []:
        tokens = sorted((t for t in line.get("tokens") or [] if t.get("text")), key=lambda t: t["box"][0])
        for row in rows:
            for token in tokens:
                x, y, w, h = token["box"]
                if x + w <= row["x0"] + 0.01 * (row["x1"] - row["x0"]) and abs(y + h / 2 - row["y"]) <= 0.7 * row["height"]:
                    margins.setdefault(row["index"], []).append(token)
        if not tokens:
            continue
        # Handwriting further along can be read as part of the same line, so stop at the first wide gap.
        run = [tokens[0]]
        for token in tokens[1:]:
            last = run[-1]["box"]
            if token["box"][0] - (last[0] + last[2]) > max(last[3], 0.3 * unit):
                break
            run.append(token)
        rest = len(tokens) - len(run)
        if rest > (0 if len(run) == 1 else 2):
            continue
        label = _read_label([t["text"] for t in run])
        if not label:
            continue
        middle = sorted(t["box"][1] + t["box"][3] / 2 for t in run)[len(run) // 2]
        below = min((row for row in rows if row["top"] > middle), key=lambda row: row["top"], default=None)
        if below is None or below["top"] - middle > 2.2 * unit:
            continue
        # Nearer the staff above, it is that staff's words.
        if any(row["top"] < middle and middle - row["bottom"] <= below["top"] - middle for row in rows):
            continue
        if run[0]["box"][0] > below["x0"] + 0.18 * (below["x1"] - below["x0"]):
            continue
        found.append((below["index"], label, run))
    for index, tokens in margins.items():
        tokens.sort(key=lambda t: (round(t["box"][1] / max(1, t["box"][3])), t["box"][0]))
        label = _read_label([t["text"] for t in tokens], in_margin=True)
        if label:
            found.append((index, label, tokens))
    return found


def _printed_points(measure_el):
    points = []
    for node in measure_el.iter():
        if node.tag is ET.Comment:
            match = _IMGPOS_RE.search(node.text or "")
            if match:
                points.append((int(match.group(1)), int(match.group(2))))
    return points


def _page_systems(xml_path, singles, rows, m_count):
    """Split a page's bars into printed systems and say which staff each single-staff part uses.

    A new system starts where the bars stop moving right. A part that isn't printed in a
    system has no note positions there: HOMR only filled it with rests.
    """
    root = ET.parse(xml_path, ET.XMLParser(target=ET.TreeBuilder(insert_comments=True))).getroot()
    parts = [part.findall("measure") for part in root.findall("part")]
    attributes = [_attributes_by_bar(measures) for measures in parts]
    points = [[_printed_points(m) for m in measures] for measures in parts]
    starts = [0]
    last_x = None
    for bar in range(m_count):
        xs = [x for part in points if bar < len(part) for x, _ in part[bar]]
        if not xs:
            continue
        if last_x is not None and min(xs) <= last_x:
            starts.append(bar)
        last_x = min(xs)
    systems = []
    staffs = [row for row in rows if not row["grand"]] or rows
    for start, end in zip(starts, starts[1:] + [m_count]):
        lines = []
        printed = [index for index, bars in enumerate(points) if any(bars[start:end])]
        for index in singles:
            ys = sorted(y for bar in points[index][start:end] for _, y in bar)
            notes = sum(
                1 for m in parts[index][start:end] for n in m.findall("note")
                if n.find("pitch") is not None and n.find("chord") is None
                and not any(t.get("type") == "stop" for t in n.findall("tie"))
            )
            if not ys and not notes:
                continue
            row = None
            if ys and staffs:
                y = ys[len(ys) // 2]
                row = min(staffs, key=lambda r: (max(0, abs(y - r["y"]) - r["height"] / 2), abs(y - r["y"])))
            in_force = attributes[index][start] if start < len(attributes[index]) else []
            lines.append({
                "part": index, "row": row, "notes": notes,
                "index": sum(1 for other in printed if other < index),
                "clef": next((el.findtext("sign") for el in in_force if el.tag == "clef"), "G"),
            })
        systems.append({"start": start, "end": end, "lines": lines})
    return systems


def _sung_word_count(row, rows, lines, label_tokens):
    """Words printed in the lyric space right under a staff."""
    floor = min((r["top"] for r in rows if r["top"] > row["y"]), default=float("inf"))
    floor = min(floor, row["bottom"] + 1.3 * row["height"])
    count = 0
    for line in lines:
        for token in line.get("tokens") or []:
            if id(token) in label_tokens:
                continue
            word = _label_word(token.get("text")).casefold()
            if not word.isalpha() or word in _NOT_SUNG or (len(word) == 1 and word not in "aioueyoé"):
                continue
            x, y, w, h = token["box"]
            if row["bottom"] < y + h / 2 < floor and row["x0"] <= x + w / 2 <= row["x1"]:
                count += 1
    return count


def _plan_line_roles(paths, pages, page_words, hints):
    """Decide, system by system, which single-staff lines are instruments and which are sung.

    Returns None when nothing shows an instrument, so ordinary choral scores merge as before.
    Otherwise returns one list of systems per page (None where the page couldn't be studied).
    """
    wanted = hints["otherLines"]
    if wanted == "none" or hints["setup"] in ("single-part", "piano-solo") or not page_words:
        return None
    # The merge joins a bottom treble + bass pair into a piano exactly when it expects a piano.
    expects_piano = True in _hinted_layout(pages, hints)
    plan = []
    for path, (_, parts), words in zip(paths, pages, page_words):
        ocr = (words or {}).get("ocr") or {}
        rows = read_staff_rows((words or {}).get("staffs"), ocr.get("width") or 0, ocr.get("height") or 0)
        if not rows or not ocr.get("width"):
            plan.append(None)
            continue
        singles = [p["index"] for p in parts if not p["is_grand"]]
        if expects_piano and len(singles) == len(parts) and _looks_like_brace_missed_pair(parts):
            singles = singles[:-2]
        text_lines = ocr.get("lines") or []
        labels = find_line_labels(text_lines, rows)
        label_tokens = {id(token) for _, _, tokens in labels for token in tokens}
        m_count = max((p["measure_count"] for p in parts), default=0)
        systems = _page_systems(path, singles, rows, m_count)
        for line in (l for system in systems for l in system["lines"]):
            row = line["row"]
            line["label"] = next((label for index, label, _ in labels if row and index == row["index"]), None)
            count = _sung_word_count(row, rows, text_lines, label_tokens) if row else 0
            # An aside like "(or voices humming)" is a few words under many notes, not lyrics.
            line["sung"] = count >= 5 or 0 < 0.3 * line["notes"] <= count
            line["wordy"] = count / max(1, line["notes"])
        plan.append(systems)

    systems = [system for page in plan if page for system in page]
    # In a full orchestral score one or two readable names can't place the other dozen lines.
    if any(len(system["lines"]) > 8 for system in systems):
        return None
    known = _named_instruments(systems)
    if not known:
        if wanted == "auto" or not any(l["sung"] for s in systems for l in s["lines"]):
            return None
        # The teacher says there is one, but nothing names it: expect it above the singers.
        part = _unnamed_instrument(wanted, {})
        known = {part["key"]: part}
    for system in systems:
        _mark_uncounted(system["lines"], hints)
    _assign_roles(plan, known, wanted)
    if not any(l["role"] == "instrument" for s in systems for l in s["lines"]):
        return None
    for system in systems:
        for line in system["lines"]:
            line["part_info"] = known.get(line["instrument"])
    return plan


def _unnamed_instrument(wanted, known):
    """A part for a line the teacher says is there but the page doesn't name."""
    kind = "percussion" if wanted == "percussion" else "instrument"
    sound, program = ("drum.group.set", 1) if kind == "percussion" else _INSTRUMENTS["instrument"]
    key, number = kind, 1
    while key in known:
        number += 1
        key = f"{kind} {number}"
    return {"name": key.title(), "sound": sound, "program": program, "key": key,
            "percussion": kind == "percussion", "clefs": set(), "sides": {"above"}}


def _mark_uncounted(lines, hints):
    """The teacher counted the singing lines and said others play. When a system has more lines
    than singers, the ones with hardly any words are the others. If the words don't make it
    plain, nothing is marked: the count itself may be wrong."""
    asked = hints["voiceCount"]
    playing = [line for line in lines if line["notes"]]
    extra = len(playing) - (asked or 0)
    if not asked or extra <= 0 or hints["otherLines"] not in ("instrument", "percussion", "both"):
        return
    ranked = sorted(playing, key=lambda line: line["wordy"])
    if ranked[extra - 1]["wordy"] < 0.5 * ranked[extra]["wordy"]:
        for line in playing:
            line["counted"] = "voice"
        for line in ranked[:extra]:
            line["counted"] = "instrument"


def _is_named_instrument(line):
    """A name above a staff full of lyrics is a cue for someone else; the line is still sung."""
    return bool(line["label"]) and line["label"]["role"] == "instrument" and not line["sung"]


def _named_instruments(systems):
    """Every instrument the score names, with the clefs it is written in and where it sits."""
    named = [(system, line) for system in systems for line in system["lines"] if _is_named_instrument(line)]
    # A bare "Instrument" is the named one with a word missing, when there is a named one.
    specific = {line["label"]["name"].casefold() for _, line in named} - {"instrument", "percussion"}
    known = {}
    for system in systems:
        used = set()
        for position, line in enumerate(system["lines"]):
            if not _is_named_instrument(line):
                continue
            label = line["label"]
            key = label["name"].casefold()
            if key not in specific and specific:
                key = next((k for k in known if k not in used and known[k]["percussion"] == label["percussion"]
                            and line["clef"] in known[k]["clefs"]), key)
            base, number = key, 1
            while key in used:
                number += 1
                key = f"{base} {number}"
            used.add(key)
            name = label["name"] + (f" {number}" if number > 1 else "")
            part = known.setdefault(key, dict(label, name=name, key=key, clefs=set(), sides=set()))
            line["named_key"] = key
            part["clefs"].add(line["clef"])
            others = [i for i, l in enumerate(system["lines"]) if not _is_named_instrument(l)]
            if others:
                part["sides"].add("above" if position < others[0] else "below")
    for part in known.values():
        part["sides"] = part["sides"] or {"above"}
    return known


def _assign_counted(lines, before, known, wanted):
    """Give each line that isn't one of the counted singers its own instrument part."""
    used = {l["instrument"] for l in lines if l["instrument"]}
    for position, line in enumerate(lines):
        if line.get("counted") == "voice":
            line.update(role="voice", instrument=None, sure=True)
        elif line.get("counted") == "instrument" and not line["instrument"]:
            fits = [k for k, part in known.items() if k not in used
                    and (not part["clefs"] or line["clef"] in part["clefs"])]
            if len(before) == len(lines) and before[position]["instrument"] in fits:
                fits = [before[position]["instrument"]]
            if not fits:
                part = _unnamed_instrument(wanted, known)
                known[part["key"]] = part
                fits = [part["key"]]
            line.update(role="instrument", instrument=fits[0], sure=True)
            used.add(fits[0])


def _assign_roles(plan, known, wanted="auto"):
    """Mark every line voice or instrument. A line with no name and no words is a voice unless
    something positive (its clef, its place) says it is one of the known instruments."""
    most = max([1] + [sum(map(_is_named_instrument, s["lines"])) for page in plan if page for s in page])
    before = []
    voices_seen = set()
    choir = 0   # the most lines sung at once so far
    for page in plan:
        if page is None:
            before = []
            continue
        for system in page:
            lines = system["lines"]
            everyone = any(l["label"] and l["label"].get("everyone") for l in lines)
            for line in lines:
                line.update(role=None, instrument=None, sure=True)
                if _is_named_instrument(line):
                    line.update(role="instrument", instrument=line["named_key"])
                elif line["sung"] or (line["label"] and line["label"]["role"] == "voice"):
                    line["role"] = "voice"
                    line["sure"] = not (line["label"] and line["label"]["role"] == "instrument")
            _assign_counted(lines, before, known, wanted)
            used = {l["instrument"] for l in lines if l["instrument"]}
            same_shape = len(before) == len(lines) and all(
                old["clef"] == line["clef"] and line["role"] in (None, old["role"])
                and line["instrument"] in (None, old["instrument"]) for old, line in zip(before, lines))
            certain = [line["role"] == "voice" or not line["notes"] for line in lines]
            singing = sum(line["role"] == "voice" for line in lines)
            for position, line in enumerate(lines):
                if line["role"]:
                    continue
                line["role"] = "voice"
                if same_shape:
                    # Editors print a name when a line changes hands, so no name means no change.
                    old = before[position]
                    line.update(role=old["role"], instrument=old["instrument"])
                    # A lone voice line with no words is still worth asking about: the name may have been misread.
                    alone = len(lines) == 1 and line["role"] == "voice" and any(
                        line["clef"] in k["clefs"] for k in known.values())
                    line["sure"] = not line["notes"] or (old["sure"] and not alone)
                    continue
                fits = [k for k, part in known.items() if k not in used
                        and (not part["clefs"] or line["clef"] in part["clefs"])]
                if not line["notes"] or not fits or len(used) >= most and not everyone:
                    continue
                place = _line_place(lines, position)
                above = not any(certain[:position]) and any(certain[position + 1:])
                below = any(certain[:position]) and not any(certain[position + 1:])
                fits_place = [k for k in fits if (above and "above" in known[k]["sides"])
                              or (below and "below" in known[k]["sides"])]
                if everyone:
                    key, line["sure"] = (fits_place or fits)[0], True  # all the singers are on the other line
                elif line["notes"] >= 4 and (
                        # Every singer already has a line of words here, so this extra one is not theirs.
                        fits_place and 0 < choir <= singing
                        or (line["clef"], place) not in voices_seen and (
                            fits_place or (place == "alone" and not voices_seen))):
                    key, line["sure"] = (fits_place or fits)[0], False
                else:
                    # It could still be the instrument, so ask, unless it sits where that one never does.
                    line["sure"] = not (fits_place or place == "alone" or not any(certain))
                    continue
                line.update(role="instrument", instrument=key)
                used.add(key)
            for position, line in enumerate(lines):
                if line["role"] == "voice" and line["notes"]:
                    voices_seen.add((line["clef"], _line_place([l for l in lines if l["role"] == "voice"],
                                                               sum(l["role"] == "voice" for l in lines[:position]))))
            choir = max(choir, sum(l["role"] == "voice" and l["notes"] > 0 for l in lines))
            if lines:
                before = lines


def _line_place(lines, position):
    return "alone" if len(lines) == 1 else ("top" if position == 0 else "lower")


def _order_instruments(plan):
    """The instrument parts, top to bottom as printed wherever two of them share a system."""
    order = []
    parts = {}
    above = Counter()
    for page in plan:
        for system in page or []:
            keys = [l["instrument"] for l in system["lines"] if l["role"] == "instrument"]
            above.update(itertools.combinations(keys, 2))
            for line in system["lines"]:
                if line["instrument"]:
                    parts.setdefault(line["instrument"], line["part_info"])
    for key in parts:
        at = next((i for i, other in enumerate(order) if above[key, other] > above[other, key]), len(order))
        order.insert(at, key)
    return {key: parts[key] for key in order}


def _in_system(part, system):
    return dict(part, measures=part["measures"][system["start"]:system["end"]])


def _layout_with_instruments(plan, pages, hints):
    """The merged parts once instrument lines have their own.

    Voice parts are counted per system: a page with one line of singers and one of flute
    needs one voice part, not two.
    """
    instruments = _order_instruments(plan)
    sung_pages = []
    instrument_clefs = {}
    for systems, (root, parts) in zip(plan, pages):
        if not systems or not any(l["role"] == "instrument" for s in systems for l in s["lines"]):
            sung_pages.append((root, parts))
            continue
        studied = {l["part"] for s in systems for l in s["lines"]}
        for system in systems:
            voices = {l["part"] for l in system["lines"] if l["role"] == "voice"}
            sung_pages.append((root, [_in_system(p, system) for p in parts
                                       if p["index"] in voices or p["index"] not in studied]))
            for line in system["lines"]:
                if line["role"] == "instrument":
                    instrument_clefs.setdefault(line["instrument"], parts[line["part"]]["clefs"])
    base = _determine_master_layout(sung_pages, hints)
    if hints["voiceCount"] is None and all(p["is_grand"] for _, parts in sung_pages for p in parts):
        base = [g for g in base if g]
    clefs = iter(_learn_slot_clefs(sung_pages, base))
    placed = _place_instruments(plan, pages, instruments, base)
    return (
        [is_grand for is_grand, _ in placed],
        [instrument_clefs[key] if key else next(clefs) for _, key in placed],
        {slot: instruments[key] for slot, (_, key) in enumerate(placed) if key},
    )


def _bar_slots(systems, by_index, page_map, voice_slots, slot_clefs, instrument_slots):
    """For a page with an instrument on it: per bar, which merged part each page part belongs to."""
    if not systems or not any(l["role"] == "instrument" for s in systems for l in s["lines"]):
        return None
    slot_of = {part["key"]: slot for slot, part in instrument_slots.items()}
    grands = {i: slot for i, slot in page_map.items() if i not in by_index or by_index[i]["is_grand"]}
    bars = []
    for system in systems:
        slots = dict(grands)
        slots.update(_align_singles(
            [_in_system(by_index[l["part"]], system) for l in system["lines"] if l["role"] == "voice"],
            voice_slots, slot_clefs))
        for line in system["lines"]:
            if line["role"] == "instrument":
                slots[line["part"]] = slot_of[line["instrument"]]
        bars += [slots] * (system["end"] - system["start"])
    return bars


def _place_instruments(plan, pages, instruments, base_layout):
    """Put each instrument part where it is printed: above the voices, below them, or below the piano."""
    votes = {key: Counter() for key in instruments}
    for systems, (_, parts) in zip(plan, pages):
        grands = [p["index"] for p in parts if p["is_grand"]]
        for system in systems or []:
            voices = [l["part"] for l in system["lines"] if l["role"] == "voice"]
            for line in system["lines"]:
                if line["role"] != "instrument":
                    continue
                if grands and line["part"] > grands[-1]:
                    votes[line["instrument"]]["bottom"] += 1
                elif voices:
                    votes[line["instrument"]]["top" if line["part"] < voices[0] else "middle"] += 1
    places = {key: (v.most_common(1)[0][0] if v else "top") for key, v in votes.items()}
    first_grand = base_layout.index(True) if True in base_layout else len(base_layout)
    out = [(False, key) for key in instruments if places[key] == "top"]
    out += [(g, None) for g in base_layout[:first_grand]]
    out += [(False, key) for key in instruments if places[key] == "middle"]
    out += [(g, None) for g in base_layout[first_grand:]]
    out += [(False, key) for key in instruments if places[key] == "bottom"]
    return out


def _attributes_by_bar(measures):
    """The divisions, key, time and clefs in force in each bar, written out in full."""
    out = []
    now = {}
    clefs = {}
    for measure in measures:
        for attrib in measure.findall("attributes"):
            for tag in ("divisions", "key", "time", "staves"):
                if attrib.find(tag) is not None:
                    now[tag] = attrib.find(tag)
            for clef in attrib.findall("clef"):
                clefs[clef.get("number") or "1"] = clef
        out.append([now[t] for t in ("divisions", "key", "time", "staves") if t in now] + list(clefs.values()))
    return out


def _write_full_attributes(measure_el, in_force_here):
    """A bar that follows another line's music can't rely on that line's clef, key or note lengths."""
    first = next((ch for ch in measure_el if ch.tag in ("attributes", "note")), None)
    if first is None or first.tag != "attributes":
        first = ET.Element("attributes")
        measure_el.insert(0, first)
    own = {(ch.tag, ch.get("number") or "1") for ch in first if ch.tag == "clef"} | {
        (ch.tag, "") for ch in first if ch.tag != "clef"}
    for el in in_force_here:
        if (el.tag, (el.get("number") or "1") if el.tag == "clef" else "") not in own:
            first.append(copy.deepcopy(el))
    order = ("divisions", "key", "time", "staves", "part-symbol", "instruments", "clef")
    first[:] = sorted(first, key=lambda ch: order.index(ch.tag) if ch.tag in order else len(order))


def _line_questions(plan, bar_maps, page_maps, page_words, measure_counts, voice_slots, instruments):
    """The stretches of music whose line is a guess, for the editor to ask about once each."""
    questions = []
    offset = 0
    for index, systems in enumerate(plan):
        for system in systems or []:
            slots = bar_maps[index][system["start"]] if bar_maps[index] else page_maps[index]
            offered = set()
            for line in system["lines"]:
                slot = slots.get(line["part"])
                if line["sure"] or slot is None:
                    continue
                if line["role"] == "instrument":
                    choices = list(voice_slots)
                else:
                    label = (line["label"] or {}).get("name", "").casefold()
                    choices = sorted(instruments, key=lambda s: (
                        instruments[s]["key"] != label, line["clef"] not in instruments[s]["clefs"], s))
                # A line that may be wrong needs its own way out: a free part, else one not offered yet.
                choices.sort(key=lambda s: (s in offered, s in slots.values()))
                if not choices:
                    continue
                other = choices[0]
                offered.add(other)
                start, end = offset + system["start"], offset + system["end"] - 1
                found = {
                    "startBar": start, "endBar": end,
                    "page": page_words[index].get("page") or index + 1,
                    "staffIndex": line["row"]["index"] if line["row"] else 0, "lineIndex": line["index"],
                    "partIndex": slot, "otherPartIndex": other, "guess": line["role"],
                    "kind": "percussion" if instruments[slot if slot in instruments else other]["percussion"] else "instrument",
                }
                same = next((q for q in questions if q["endBar"] == start - 1 and all(
                    q[k] == found[k] for k in ("lineIndex", "partIndex", "otherPartIndex", "guess"))), None)
                if same:
                    same["endBar"] = end
                else:
                    questions.append(found)
        offset += measure_counts[index]
    return questions


def _check_every_line_placed(parts, page_bars, page_map, slot_count):
    """Raise unless every line with notes went to exactly one merged part of its own."""
    for part in parts:
        for bar, measure in enumerate(part["measures"]):
            if measure.find("note/pitch") is None:
                continue
            slots = page_bars[bar] if page_bars else page_map
            slot = slots.get(part["index"])
            others = [p["index"] for p in parts if p is not part and slots.get(p["index"]) == slot]
            if slot is None or not 0 <= slot < slot_count or others:
                raise ValueError(f"line {part['index'] + 1} has no part of its own in bar {bar + 1}")


def _piano_slots(plan, pages, page_maps, page_words):
    """Two-staff parts with next to no words between or under their staffs are pianos, not a choir."""
    notes, sung = Counter(), Counter()
    for page, (_, parts), slots, words in zip(plan, pages, page_maps, page_words):
        if page is None:
            continue
        ocr = words["ocr"]
        rows = read_staff_rows(words["staffs"], ocr["width"], ocr["height"])
        unit = min(row["height"] for row in rows)
        grands = [p for p in parts if p["is_grand"]]
        if len(grands) != 1:
            continue
        slot = slots.get(grands[0]["index"])
        notes[slot] += sum(1 for n in grands[0]["el"].iter("note")
                           if n.find("pitch") is not None and n.find("chord") is None and n.findtext("staff") != "2")
        for row in rows:
            if row["grand"]:
                space = dict(row, y=row["top"], bottom=row["top"], height=(row["height"] + unit) / 1.3)
                sung[slot] += _sung_word_count(space, [r for r in rows if r is not row], ocr.get("lines") or [], ())
    return sorted(slot for slot in notes if slot is not None and notes[slot] >= 8 and sung[slot] < 0.1 * notes[slot])


def _mark_lines_sorted(root):
    """Tell the editor that parts were split on purpose and must not be glued back together."""
    identification = root.find("identification")
    if identification is None:
        identification = ET.Element("identification")
        root.insert(1 if root.find("work") is not None else 0, identification)
    fields = identification.find("miscellaneous")
    if fields is None:
        fields = ET.SubElement(identification, "miscellaneous")
    ET.SubElement(fields, "miscellaneous-field", name="rehearsal-lines").text = "[]"


def _build_part_list(layout, instruments=None):
    part_list = ET.Element("part-list")
    instruments = instruments or {}
    single_count = sum(1 for g in layout if not g) - len(instruments)
    single_idx = 0
    grand_count = sum(1 for g in layout if g)
    grand_idx = 0
    for idx, is_grand in enumerate(layout):
        pid = f"P{idx + 1}"
        channel = idx + 1
        if idx in instruments:
            name, sound, prog = (instruments[idx][k] for k in ("name", "sound", "program"))
            if instruments[idx]["percussion"]:
                channel = 10
        elif is_grand:
            grand_idx += 1
            name = "Piano" if grand_count == 1 else f"Piano {grand_idx}"
            sound, prog = "keyboard.piano", 1
        else:
            single_idx += 1
            name = "Voice" if single_count == 1 else f"Voice {single_idx}"
            sound, prog = "voice", 54
        sp = ET.SubElement(part_list, "score-part", id=pid)
        ET.SubElement(sp, "part-name").text = name
        si = ET.SubElement(sp, "score-instrument", id=f"{pid}-I1")
        ET.SubElement(si, "instrument-name").text = name
        ET.SubElement(si, "instrument-sound").text = sound
        mi = ET.SubElement(sp, "midi-instrument", id=f"{pid}-I1")
        ET.SubElement(mi, "midi-channel").text = str(channel)
        ET.SubElement(mi, "midi-program").text = str(prog)
        ET.SubElement(mi, "volume").text = "100"
        ET.SubElement(mi, "pan").text = "0"
    return part_list


def _line_check(pages, hints, plan, page_nums):
    """Say when the pages don't have the number of voice lines the teacher asked for."""
    asked = hints["voiceCount"]
    if not asked:
        return None
    expects_piano = True in _hinted_layout(pages, hints)
    found = []
    for index, (_, parts) in enumerate(pages):
        count = len(_sung_singles(parts, expects_piano))
        if plan and plan[index]:
            count = max((sum(
                line["role"] == "voice" and _has_notes(_in_system(parts[line["part"]], system))
                for line in system["lines"]) for system in plan[index]), default=0)
        found.append({"page": page_nums[index], "found": count})
    most = max(page["found"] for page in found)
    if most == asked:
        return None
    # Staffs are often hidden while resting, so a short page only matters if every page is short.
    wrong = [page for page in found if page["found"] > asked or most < asked]
    return {"asked": asked, "found": most, "pages": wrong}


def merge_pages_with_maps(xml_paths, hints=None, page_words=None, line_info=None, page_nums=None):
    """Merge per-page HOMR MusicXML files without losing parts across layout changes.

    page_words, one per page, is {"ocr", "staffs", "page"}: the printed words and staff boxes
    that show which lines are instruments. When any are, the dict passed as line_info gets
    barMaps (per page, per bar: page part -> merged part), instrumentParts, pianoParts and
    lineQuestions. It also gets lineCheck when the voice count doesn't match; page_nums names
    the pages in it. If the lines can't all be placed, the pages merge as if there were no words.

    Returns (root, page_count, total_measures, page_part_maps, page_measure_counts).
    """
    norm_hints = parse_scan_hints(hints)
    present = [i for i, p in enumerate(xml_paths) if p and os.path.isfile(p)]
    sorted_paths = [str(xml_paths[i]) for i in present]
    page_words = [page_words[i] or {} for i in present] if page_words and len(page_words) == len(xml_paths) else None
    if not sorted_paths:
        return None, 0, 0, [], []
    page_nums = [page_nums[i] if page_nums and len(page_nums) == len(xml_paths) else i + 1 for i in present]

    pages = [_extract_page_info(p) for p in sorted_paths]
    merged, plan, found = None, None, {}
    try:
        plan = _plan_line_roles(sorted_paths, pages, page_words, norm_hints)
        if plan:
            merged = _merge_pages(pages, norm_hints, plan, page_words, found)
    except Exception as error:  # noqa: BLE001 - any slip in sorting lines must cost the names, never the music
        print(f"Kept the plain merge; instrument lines could not be sorted out: {error!r}", file=sys.stderr)
    if merged is None:
        plan, found = None, {}
        merged = _merge_pages(pages, norm_hints)
    check = _line_check(pages, norm_hints, plan, page_nums)
    if check:
        found["lineCheck"] = check
    if line_info is not None:
        line_info.update(found)
    return merged


def _merge_pages(pages, norm_hints, plan=None, page_words=None, line_info=None):
    """Merge read pages; with a plan from _plan_line_roles, instrument lines get their own parts."""
    instrument_slots = {}
    if plan is None:
        layout = _determine_master_layout(pages, norm_hints)
        slot_clefs_full = _learn_slot_clefs(pages, layout)
    else:
        layout, slot_clefs_full, instrument_slots = _layout_with_instruments(plan, pages, norm_hints)
    slot_primary_clef = {i: c[0][1] for i, c in enumerate(slot_clefs_full)}

    hinted = _hinted_layout(pages, norm_hints)
    expects_piano = True in hinted
    grand_slots = [i for i, g in enumerate(layout) if g]
    single_slots = [i for i, g in enumerate(layout) if not g and i not in instrument_slots]

    # Build output root preserving work/identification/defaults from page 1
    first_root = pages[0][0]
    root = ET.Element("score-partwise", version=first_root.get("version") or "4.0")
    for tag in ("work", "identification", "defaults"):
        el = first_root.find(tag)
        if el is not None:
            root.append(copy.deepcopy(el))
    if plan:
        _mark_lines_sorted(root)
    root.append(_build_part_list(layout, instrument_slots))

    out_parts = [ET.SubElement(root, "part", id=f"P{i + 1}") for i in range(len(layout))]
    in_force = [{} for _ in layout]
    measure_offset = 0
    page_part_maps = []
    page_measure_counts = []
    bar_maps = []

    for page_idx, (_, raw_parts) in enumerate(pages):
        # Optional brace-missed merge when page has no grand staff but layout expects one
        parts = list(raw_parts)
        brace_merged = False
        if (
            expects_piano
            and not any(p["is_grand"] for p in parts)
            and _looks_like_brace_missed_pair(parts)
        ):
            upper_p, lower_p = parts[-2], parts[-1]
            grand_p = _merge_two_single_parts_to_grand(upper_p, lower_p)
            parts = parts[:-2] + [grand_p]
            brace_merged = True

        g_parts = [p for p in parts if p["is_grand"]]
        s_parts = [p for p in parts if not p["is_grand"]]

        slot_to_part = {}
        orig_to_slot = {}

        # Match grand-staff parts strictly to grand-staff slots
        g_parts = _drop_quiet(g_parts, len(grand_slots))
        slots = grand_slots
        if len(grand_slots) > hinted.count(True) and g_parts:
            slots = grand_slots[-len(g_parts):]  # an added staff sits above the usual piano
        for p, s in zip(g_parts, slots):
            slot_to_part[s] = p
            orig_to_slot[p["index"]] = s
            if brace_merged:
                orig_to_slot[raw_parts[-1]["index"]] = s

        # Match single-staff parts strictly to single-staff slots
        s_map = _align_singles(s_parts, single_slots, slot_primary_clef)
        for orig_idx, s in s_map.items():
            p = next((pp for pp in s_parts if pp["index"] == orig_idx), None)
            if p is not None:
                slot_to_part[s] = p
                orig_to_slot[orig_idx] = s

        by_index = {p["index"]: p for p in parts}
        page_bars = _bar_slots(
            plan[page_idx] if plan else None, by_index, orig_to_slot, single_slots, slot_primary_clef, instrument_slots)
        bar_maps.append(page_bars)
        if page_bars:
            # The page-wide map can only name one part per line; the first use stands in for the rest.
            for slots in reversed(page_bars):
                orig_to_slot.update(slots)
        page_part_maps.append(orig_to_slot)
        if plan:
            _check_every_line_placed(parts, page_bars, orig_to_slot, len(layout))

        ref_part = max(parts, key=lambda p: p["measure_count"]) if parts else None
        m_count = ref_part["measure_count"] if ref_part else 0
        page_measure_counts.append(m_count)
        templates = _extract_measure_template(ref_part["measures"]) if ref_part else []
        full_attributes = {i: _attributes_by_bar(p["measures"]) for i, p in by_index.items()} if page_bars else {}

        for slot_idx, is_grand in enumerate(layout):
            out_part = out_parts[slot_idx]
            src_part = slot_to_part.get(slot_idx)
            for local_mi in range(m_count):
                new_line = False
                if page_bars:
                    last_part = src_part if local_mi else None
                    src_part = next((by_index[i] for i, s in page_bars[local_mi].items()
                                     if s == slot_idx and i in by_index), None)
                    new_line = src_part is not last_part
                new_num = measure_offset + local_mi + 1
                is_score_first = (new_num == 1)
                if src_part is not None and local_mi < len(src_part["measures"]):
                    m_el = copy.deepcopy(src_part["measures"][local_mi])
                    m_el.set("number", str(new_num))
                    if new_line:
                        _write_full_attributes(m_el, full_attributes[src_part["index"]][local_mi])
                    if (page_idx > 0 and local_mi == 0) or (new_line and new_num > 1):
                        _strip_redundant_attributes(m_el, in_force[slot_idx])
                else:
                    div_s, key_el, time_el = templates[local_mi] if local_mi < len(templates) else ("1", None, None)
                    m_el = _build_whole_rest_measure(
                        new_num,
                        is_grand,
                        slot_clefs_full[slot_idx],
                        div_s,
                        key_el,
                        time_el,
                        include_header=is_score_first,
                    )
                    if plan and not is_score_first:
                        divisions = ET.Element("divisions")
                        divisions.text = str(div_s)
                        _write_full_attributes(m_el, [divisions])
                    if (page_idx > 0 and local_mi == 0) or (plan and not is_score_first):
                        _strip_redundant_attributes(m_el, in_force[slot_idx])
                out_part.append(m_el)
                _update_in_force(in_force[slot_idx], m_el)

        measure_offset += m_count

    if plan and line_info is not None:
        line_info.update({
            "barMaps": bar_maps,
            "instrumentParts": sorted(instrument_slots),
            "pianoParts": _piano_slots(plan, pages, page_part_maps, page_words),
            "lineQuestions": _line_questions(
                plan, bar_maps, page_part_maps, page_words, page_measure_counts, single_slots, instrument_slots),
        })
    return root, len(pages), measure_offset, page_part_maps, page_measure_counts


def merge_pages_smart(xml_paths, hints=None):
    """Compatibility wrapper returning (root, page_count, total_measures)."""
    root, page_count, total_measures, _, _ = merge_pages_with_maps(xml_paths, hints=hints)
    return root, page_count, total_measures


def parse_staff_boxes_file(txt_path):
    """Parse HOMR YOLO-format staff boxes file into [{x,y,w,h}] (top-left normalized)."""
    path = Path(txt_path)
    if not path.exists():
        return []
    boxes = []
    for line in path.read_text(encoding="utf-8", errors="ignore").splitlines():
        parts = line.strip().split()
        if len(parts) < 5:
            continue
        try:
            _, xc, yc, w, h = map(float, parts[:5])
        except ValueError:
            continue
        boxes.append({
            "x": round(max(0.0, xc - w / 2.0), 4),
            "y": round(max(0.0, yc - h / 2.0), 4),
            "w": round(min(1.0, max(0.0, w)), 4),
            "h": round(min(1.0, max(0.0, h)), 4),
        })
    return boxes


def png_dimensions(path):
    """Read (width, height) from a PNG file's IHDR header, or return None."""
    try:
        with open(path, "rb") as fp:
            data = fp.read(24)
    except OSError:
        return None
    if len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n" or data[12:16] != b"IHDR":
        return None
    width, height = struct.unpack(">II", data[16:24])
    return (width, height)


def extract_page_measure_boxes(xml_path, img_path, staff_boxes=None):
    """Extract normalized per-measure bounding boxes from HOMR imgpos comments."""
    dims = png_dimensions(img_path)
    if not dims or dims[0] <= 0 or dims[1] <= 0:
        return []
    width, height = float(dims[0]), float(dims[1])

    parser = ET.XMLParser(target=ET.TreeBuilder(insert_comments=True))
    root = ET.parse(xml_path, parser).getroot()

    points_by_measure = {}
    for part_el in root.findall("part"):
        for mi, measure_el in enumerate(part_el.findall("measure")):
            for node in measure_el.iter():
                if node.tag is ET.Comment:
                    match = _IMGPOS_RE.search(node.text or "")
                    if match:
                        x, y = int(match.group(1)), int(match.group(2))
                        points_by_measure.setdefault(mi, []).append((x, y))

    norm_staffs = []
    if staff_boxes:
        for sb in staff_boxes:
            if not isinstance(sb, dict):
                continue
            try:
                sy0 = float(sb["y"])
                sy1 = sy0 + float(sb["h"])
            except (KeyError, TypeError, ValueError):
                continue
            norm_staffs.append((sy0, sy1))

    spans = {mi: (min(x for x, _ in pts) / width, max(x for x, _ in pts) / width)
             for mi, pts in points_by_measure.items()}
    boxes = []
    for mi in sorted(points_by_measure.keys()):
        pts = points_by_measure[mi]
        if not pts:
            continue
        x_min = min(p[0] for p in pts) / width
        x_max = max(p[0] for p in pts) / width
        y_min = min(p[1] for p in pts) / height
        y_max = max(p[1] for p in pts) / height

        matching_staffs = [
            (sy0, sy1)
            for sy0, sy1 in norm_staffs
            if sy1 >= y_min - 0.025 and sy0 <= y_max + 0.025
        ]
        if matching_staffs:
            y_top = min(y_min, min(sy0 for sy0, _ in matching_staffs))
            y_bot = max(y_max, max(sy1 for _, sy1 in matching_staffs))
            y0 = max(0.0, y_top - 0.008)
            y1 = min(1.0, y_bot + 0.008)
        else:
            y0 = max(0.0, y_min - 0.025)
            y1 = min(1.0, y_max + 0.025)

        # The bar line is somewhere between two bars' notes, so a box never reaches past the middle of that gap.
        left, right = 0.0, 1.0
        if mi - 1 in spans and spans[mi - 1][1] < x_min:
            left = (spans[mi - 1][1] + x_min) / 2
        if mi + 1 in spans and spans[mi + 1][0] > x_max:
            right = (x_max + spans[mi + 1][0]) / 2
        x0 = round(max(left, min(0.98, x_min - 0.02)), 4)
        x1 = x_max + 0.03
        y0 = round(max(0.0, min(0.98, y0)), 4)
        w = round(min(right - x0, max(0.08, x1 - x0)), 4)
        h = round(min(1.0 - y0, max(0.02, y1 - y0)), 4)

        boxes.append({
            "measureIndex": mi,
            "measureNumber": str(mi + 1),
            "x": x0,
            "y": y0,
            "w": w,
            "h": h,
        })
    return boxes


def extract_page_note_dots(xml_path, img_path, max_dots=360):
    """Extract normalized pitched-note positions [{x,y,p}] and total note count from HOMR imgpos comments."""
    dims = png_dimensions(img_path)
    if not dims or dims[0] <= 0 or dims[1] <= 0:
        return [], 0
    width, height = float(dims[0]), float(dims[1])
    try:
        parser = ET.XMLParser(target=ET.TreeBuilder(insert_comments=True))
        root = ET.parse(xml_path, parser).getroot()
    except (OSError, ET.ParseError):
        return [], 0

    dots = []
    total_notes = 0
    for pi, part_el in enumerate(root.findall("part")):
        for note_el in part_el.iter("note"):
            if note_el.find("pitch") is None:
                continue
            total_notes += 1
            for child in note_el:
                if child.tag is ET.Comment:
                    match = _IMGPOS_RE.search(child.text or "")
                    if match:
                        nx = round(max(0.0, min(1.0, int(match.group(1)) / width)), 4)
                        ny = round(max(0.0, min(1.0, int(match.group(2)) / height)), 4)
                        dots.append({"x": nx, "y": ny, "p": pi})
                        break
    if len(dots) > max_dots:
        step = len(dots) / float(max_dots)
        dots = [dots[int(i * step)] for i in range(max_dots)]
    return dots, total_notes


def summarize_page_xml(xml_path):
    """Return compact {measureCount, partCount, parts} summary for a single-page XML."""
    root = ET.parse(xml_path).getroot()
    names = {
        sp.get("id"): (sp.findtext("part-name") or "").strip() or "Part"
        for sp in root.findall("part-list/score-part")
    }
    part_els = root.findall("part")
    part_names = [names.get(p.get("id")) or f"Part {i + 1}" for i, p in enumerate(part_els)]
    m_counts = [len(p.findall("measure")) for p in part_els]
    return {
        "measureCount": max(m_counts) if m_counts else 0,
        "partCount": len(part_els),
        "parts": part_names,
    }
