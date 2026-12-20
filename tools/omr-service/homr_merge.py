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
import xml.etree.ElementTree as ET


_IMGPOS_RE = re.compile(r"imgpos:\s*(-?\d+),\s*(-?\d+)")


VALID_SETUPS = ("auto", "choir-piano", "choir-acappella", "single-part", "piano-solo")
VALID_KEY_MODES = ("auto", "single", "changes")
VALID_METER_MODES = ("auto", "single", "changes")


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
            if 1 <= vc <= 4:
                voice_count = vc
        except (ValueError, TypeError):
            voice_count = None
    key_mode = str(data.get("keyMode") or "auto").strip().lower()
    if key_mode not in VALID_KEY_MODES:
        key_mode = "auto"
    meter_mode = str(data.get("meterMode") or "auto").strip().lower()
    if meter_mode not in VALID_METER_MODES:
        meter_mode = "auto"
    return {
        "setup": setup,
        "voiceCount": voice_count,
        "keyMode": key_mode,
        "meterMode": meter_mode,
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


def _determine_master_layout(pages, hints):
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
        max_singles = max((len(parts) for _, parts in pages), default=1)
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


def _build_part_list(layout):
    part_list = ET.Element("part-list")
    single_count = sum(1 for g in layout if not g)
    single_idx = 0
    grand_count = sum(1 for g in layout if g)
    grand_idx = 0
    for idx, is_grand in enumerate(layout):
        pid = f"P{idx + 1}"
        if is_grand:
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
        ET.SubElement(mi, "midi-channel").text = str(idx + 1)
        ET.SubElement(mi, "midi-program").text = str(prog)
        ET.SubElement(mi, "volume").text = "100"
        ET.SubElement(mi, "pan").text = "0"
    return part_list


def merge_pages_with_maps(xml_paths, hints=None):
    """Merge per-page HOMR MusicXML files without losing parts across layout changes.

    Returns (root, page_count, total_measures, page_part_maps, page_measure_counts).
    """
    norm_hints = parse_scan_hints(hints)
    sorted_paths = [str(p) for p in xml_paths if p and os.path.isfile(p)]
    if not sorted_paths:
        return None, 0, 0, [], []

    pages = [_extract_page_info(p) for p in sorted_paths]
    layout = _determine_master_layout(pages, norm_hints)
    slot_clefs_full = _learn_slot_clefs(pages, layout)
    slot_primary_clef = {i: c[0][1] for i, c in enumerate(slot_clefs_full)}

    grand_slots = [i for i, g in enumerate(layout) if g]
    single_slots = [i for i, g in enumerate(layout) if not g]

    # Build output root preserving work/identification/defaults from page 1
    first_root = pages[0][0]
    root = ET.Element("score-partwise", version=first_root.get("version") or "4.0")
    for tag in ("work", "identification", "defaults"):
        el = first_root.find(tag)
        if el is not None:
            root.append(copy.deepcopy(el))
    root.append(_build_part_list(layout))

    out_parts = [ET.SubElement(root, "part", id=f"P{i + 1}") for i in range(len(layout))]
    in_force = [{} for _ in layout]
    measure_offset = 0
    page_part_maps = []
    page_measure_counts = []

    for page_idx, (_, raw_parts) in enumerate(pages):
        # Optional brace-missed merge when page has no grand staff but layout expects one
        parts = list(raw_parts)
        brace_merged = False
        if (
            grand_slots
            and not any(p["is_grand"] for p in parts)
            and _looks_like_brace_missed_pair(parts)
            and len(parts) - 2 <= len(single_slots)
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
        for p, s in zip(g_parts, grand_slots):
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

        page_part_maps.append(orig_to_slot)

        ref_part = max(parts, key=lambda p: p["measure_count"]) if parts else None
        m_count = ref_part["measure_count"] if ref_part else 0
        page_measure_counts.append(m_count)
        templates = _extract_measure_template(ref_part["measures"]) if ref_part else []

        for slot_idx, is_grand in enumerate(layout):
            out_part = out_parts[slot_idx]
            src_part = slot_to_part.get(slot_idx)
            for local_mi in range(m_count):
                new_num = measure_offset + local_mi + 1
                is_score_first = (new_num == 1)
                if src_part is not None and local_mi < len(src_part["measures"]):
                    m_el = copy.deepcopy(src_part["measures"][local_mi])
                    m_el.set("number", str(new_num))
                    if page_idx > 0 and local_mi == 0:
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
                    if page_idx > 0 and local_mi == 0:
                        _strip_redundant_attributes(m_el, in_force[slot_idx])
                out_part.append(m_el)
                _update_in_force(in_force[slot_idx], m_el)

        measure_offset += m_count

    return root, len(sorted_paths), measure_offset, page_part_maps, page_measure_counts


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
            if sy1 >= y_min - 0.06 and sy0 <= y_max + 0.06
        ]
        if matching_staffs:
            y_top = min(y_min, min(sy0 for sy0, _ in matching_staffs))
            y_bot = max(y_max, max(sy1 for _, sy1 in matching_staffs))
            y0 = max(0.0, y_top - 0.012)
            y1 = min(1.0, y_bot + 0.012)
        else:
            y0 = max(0.0, y_min - 0.03)
            y1 = min(1.0, y_max + 0.03)

        x0 = round(max(0.0, min(0.98, x_min - 0.025)), 4)
        x1 = min(1.0, x_max + 0.025)
        y0 = round(max(0.0, min(0.98, y0)), 4)
        w = round(min(1.0 - x0, max(0.02, x1 - x0)), 4)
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
