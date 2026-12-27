'use strict';
/* Rehearsal Scan & Fix — Editable MusicXML Score Model, .mxl ZIP I/O,
   Correction Mutations, Undo/Redo History, Playback Bridge, and OSMD Tap Mapper.
   Zero external dependencies: runs identically in browsers and macOS JavaScriptCore (jsc). */

// ---------- Pitch & Duration Constants
const SF_STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const SF_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SF_SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const SF_FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

const SF_TYPE_TO_Q = {
  breve: 8,
  whole: 4,
  half: 2,
  quarter: 1,
  eighth: 0.5,
  '16th': 0.25,
  '32nd': 0.125,
  '64th': 0.0625
};

const SF_TYPE_TO_DEN = {
  breve: 1,
  whole: 1,
  half: 1,
  quarter: 1,
  eighth: 2,
  '16th': 4,
  '32nd': 8,
  '64th': 16
};

const SF_ACC_TO_ALTER = {
  'double-sharp': 2,
  'sharp-sharp': 2,
  sharp: 1,
  natural: 0,
  flat: -1,
  'flat-flat': -2,
  'double-flat': -2
};

function sfAlterToAccidental(alter) {
  if (alter >= 2) return 'double-sharp';
  if (alter === 1) return 'sharp';
  if (alter === 0) return 'natural';
  if (alter === -1) return 'flat';
  if (alter <= -2) return 'flat-flat';
  return null;
}

function sfMakeEntry(opts) {
  const o = opts || {};
  const isRest = o.isRest !== undefined ? !!o.isRest : o.kind === 'rest';
  const kind = o.kind || (isRest ? 'rest' : 'note');
  return {
    id: o.id !== undefined ? o.id : '',
    kind,
    partIndex: o.partIndex ?? 0,
    measureIndex: o.measureIndex ?? 0,
    voice: o.voice !== undefined ? o.voice : '1',
    staff: o.staff !== undefined ? o.staff : 1,
    isChord: !!o.isChord,
    isRest,
    isGrace: !!o.isGrace,
    isCue: !!o.isCue,
    measureRest: !!o.measureRest,
    step: o.step !== undefined ? o.step : null,
    octave: o.octave !== undefined ? o.octave : null,
    alter: o.alter !== undefined ? o.alter : null,
    accidental: o.accidental !== undefined ? o.accidental : null,
    durationDivs: o.durationDivs ?? 0,
    durationQ: o.durationQ ?? 0,
    type: o.type !== undefined ? o.type : 'quarter',
    dots: o.dots ?? 0,
    ties: Array.isArray(o.ties) ? o.ties : [],
    ...(o.lyrics !== undefined ? { lyrics: o.lyrics } : {}),
    onsetQ: o.onsetQ ?? 0,
    midi: o.midi !== undefined ? o.midi : null,
    soundingMidi: o.soundingMidi !== undefined ? o.soundingMidi : null,
    spoken: !!o.spoken,
    notehead: o.notehead !== undefined ? o.notehead : null,
    isUnpitched: !!o.isUnpitched,
    timeModification: o.timeModification !== undefined ? o.timeModification : null,
    ...(o.isGap ? { isGap: true } : {}),
    extraXml: o.extraXml !== undefined ? o.extraXml : ''
  };
}

function sfIsStructuralEntry(e, includePrint = true) {
  if (!e) return false;
  if (e.isAttributesSlot) return true;
  return e.kind === 'other' && (
    e.tag === 'barline' || e.tag === 'sound' ||
    (includePrint && e.tag === 'print') ||
    (e.tag === 'direction' && e.tempoBpm > 0)
  );
}

function sfKeyAlterForStep(fifths, step) {
  const f = Math.trunc(Number(fifths) || 0);
  if (f > 0) {
    const idx = SF_SHARP_ORDER.indexOf(step);
    return (idx >= 0 && idx < f) ? 1 : 0;
  }
  if (f < 0) {
    const idx = SF_FLAT_ORDER.indexOf(step);
    return (idx >= 0 && idx < -f) ? -1 : 0;
  }
  return 0;
}

function sfPitchToMidi(step, octave, alter) {
  if (!step || !isFinite(octave)) return null;
  const pc = SF_PC[step];
  if (pc === undefined) return null;
  return (Math.trunc(octave) + 1) * 12 + pc + (Number(alter) || 0);
}

function sfTransposeSemis(transpose) {
  if (!transpose) return 0;
  return (Number(transpose.chromatic) || 0) + 12 * (Number(transpose.octaveChange) || 0);
}

function sfGcd(a, b) {
  a = Math.abs(Math.round(a)) || 1;
  b = Math.abs(Math.round(b)) || 1;
  while (b) { const t = a % b; a = b; b = t; }
  return a;
}

function sfLcm(a, b) {
  a = Math.abs(Math.round(a)) || 1;
  b = Math.abs(Math.round(b)) || 1;
  return (a / sfGcd(a, b)) * b;
}

// ---------- Pure-JS UTF-8 Encode / Decode (zero DOM/Node deps)
function sfUtf8Encode(str) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let cp = str.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < str.length) {
      const lo = str.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        cp = ((cp - 0xd800) << 10) + (lo - 0xdc00) + 0x10000;
        i++;
      }
    }
    if (cp < 0x80) {
      out.push(cp);
    } else if (cp < 0x800) {
      out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    }
  }
  return new Uint8Array(out);
}

function sfUtf8Decode(input) {
  const bytes = input instanceof Uint8Array
    ? input
    : (ArrayBuffer.isView(input)
      ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
      : new Uint8Array(input));
  if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(bytes);
  let out = '';
  let i = 0;
  // Strip UTF-8 BOM if present
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3;
  while (i < bytes.length) {
    const b0 = bytes[i++];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
    } else if ((b0 & 0xe0) === 0xc0 && i < bytes.length) {
      const b1 = bytes[i++] & 0x3f;
      out += String.fromCharCode(((b0 & 0x1f) << 6) | b1);
    } else if ((b0 & 0xf0) === 0xe0 && i + 1 < bytes.length) {
      const b1 = bytes[i++] & 0x3f;
      const b2 = bytes[i++] & 0x3f;
      out += String.fromCharCode(((b0 & 0x0f) << 12) | (b1 << 6) | b2);
    } else if ((b0 & 0xf8) === 0xf0 && i + 2 < bytes.length) {
      const b1 = bytes[i++] & 0x3f;
      const b2 = bytes[i++] & 0x3f;
      const b3 = bytes[i++] & 0x3f;
      let cp = (((b0 & 0x07) << 18) | (b1 << 12) | (b2 << 6) | b3) - 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    } else {
      out += '\ufffd';
    }
  }
  return out;
}

// ---------- Pure-JS CRC-32 & ZIP Reader / Writer (.mxl)
const SF_CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function sfCrc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = SF_CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function sfToUint8(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  throw new Error('expected Uint8Array or ArrayBuffer');
}

function sfUnzipMxlSync(uint8) {
  const bytes = sfToUint8(uint8);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const len = bytes.byteLength;
  let eocd = -1;
  for (let i = len - 22; i >= Math.max(0, len - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a valid .mxl zip archive');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = {};
  for (let k = 0; k < count; k++) {
    if (p + 46 > len || dv.getUint32(p, true) !== 0x02014b50) {
      throw new Error('corrupt central directory in .mxl archive');
    }
    const method = dv.getUint16(p + 10, true);
    const crc = dv.getUint32(p + 16, true);
    const csize = dv.getUint32(p + 20, true);
    const usize = dv.getUint32(p + 24, true);
    const nl = dv.getUint16(p + 28, true);
    const el = dv.getUint16(p + 30, true);
    const cl = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = sfUtf8Decode(bytes.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + el + cl;
    if (lho + 30 > len || dv.getUint32(lho, true) !== 0x04034b50) {
      throw new Error('corrupt local header in .mxl archive');
    }
    const lnl = dv.getUint16(lho + 26, true);
    const lel = dv.getUint16(lho + 28, true);
    const dataStart = lho + 30 + lnl + lel;
    const data = bytes.subarray(dataStart, dataStart + csize);
    if (method === 0 && sfCrc32(data) !== crc) {
      throw new Error('CRC-32 mismatch for ' + name);
    }
    out[name] = { method, crc, csize, usize, data };
  }
  return out;
}

function sfZipBuildStored(fileList) {
  // fileList: [{ name: string, data: Uint8Array }]
  const entries = fileList.map(f => {
    const nameBytes = sfUtf8Encode(f.name);
    const data = sfToUint8(f.data);
    const crc = sfCrc32(data);
    return { nameBytes, data, crc, offset: 0 };
  });

  let localTotal = 0;
  let cdTotal = 0;
  for (const e of entries) {
    e.offset = localTotal;
    localTotal += 30 + e.nameBytes.length + e.data.length;
    cdTotal += 46 + e.nameBytes.length;
  }
  const totalSize = localTotal + cdTotal + 22;
  const out = new Uint8Array(totalSize);
  const dv = new DataView(out.buffer);
  let pos = 0;

  // Local file headers + data
  for (const e of entries) {
    dv.setUint32(pos, 0x04034b50, true);     // local file header signature
    dv.setUint16(pos + 4, 20, true);         // version needed (2.0)
    dv.setUint16(pos + 6, 0x0800, true);     // UTF-8 filename flag
    dv.setUint16(pos + 8, 0, true);          // method 0 (Stored)
    dv.setUint16(pos + 10, 0, true);         // mod time
    dv.setUint16(pos + 12, 0x0021, true);    // mod date (1980-01-01)
    dv.setUint32(pos + 14, e.crc, true);     // CRC-32
    dv.setUint32(pos + 18, e.data.length, true); // compressed size
    dv.setUint32(pos + 22, e.data.length, true); // uncompressed size
    dv.setUint16(pos + 26, e.nameBytes.length, true);
    dv.setUint16(pos + 28, 0, true);         // extra length
    out.set(e.nameBytes, pos + 30);
    pos += 30 + e.nameBytes.length;
    out.set(e.data, pos);
    pos += e.data.length;
  }

  // Central directory headers
  const cdOffset = pos;
  for (const e of entries) {
    dv.setUint32(pos, 0x02014b50, true);     // central dir signature
    dv.setUint16(pos + 4, 20, true);         // version made by
    dv.setUint16(pos + 6, 20, true);         // version needed
    dv.setUint16(pos + 8, 0x0800, true);     // UTF-8 flag
    dv.setUint16(pos + 10, 0, true);         // method 0 (Stored)
    dv.setUint16(pos + 12, 0, true);         // mod time
    dv.setUint16(pos + 14, 0x0021, true);    // mod date
    dv.setUint32(pos + 16, e.crc, true);     // CRC-32
    dv.setUint32(pos + 20, e.data.length, true);
    dv.setUint32(pos + 24, e.data.length, true);
    dv.setUint16(pos + 28, e.nameBytes.length, true);
    dv.setUint16(pos + 30, 0, true);         // extra length
    dv.setUint16(pos + 32, 0, true);         // comment length
    dv.setUint16(pos + 34, 0, true);         // disk number
    dv.setUint16(pos + 36, 0, true);         // internal attrs
    dv.setUint32(pos + 38, 0, true);         // external attrs
    dv.setUint32(pos + 42, e.offset, true);  // local header offset
    out.set(e.nameBytes, pos + 46);
    pos += 46 + e.nameBytes.length;
  }

  // End of Central Directory (EOCD)
  dv.setUint32(pos, 0x06054b50, true);
  dv.setUint16(pos + 4, 0, true);            // disk number
  dv.setUint16(pos + 6, 0, true);            // start disk
  dv.setUint16(pos + 8, entries.length, true);
  dv.setUint16(pos + 10, entries.length, true);
  dv.setUint32(pos + 12, cdTotal, true);
  dv.setUint32(pos + 16, cdOffset, true);
  dv.setUint16(pos + 20, 0, true);           // comment length

  return out;
}

async function sfInflateEntry(entry) {
  if (entry.method === 0) return entry.data;
  if (entry.method === 8) {
    if (typeof DecompressionStream !== 'undefined' && typeof Blob !== 'undefined' && typeof Response !== 'undefined') {
      const stream = new Blob([entry.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    throw new Error('deflate decompression requires a browser DecompressionStream');
  }
  throw new Error('unsupported .mxl compression method: ' + entry.method);
}

// ---------- Pure-JS XML Parser & Serializer (zero DOMParser deps)
function sfXmlUnescape(str) {
  if (!str || str.indexOf('&') < 0) return str;
  return str.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (_, ent) => {
    if (ent === 'amp') return '&';
    if (ent === 'lt') return '<';
    if (ent === 'gt') return '>';
    if (ent === 'quot') return '"';
    if (ent === 'apos') return "'";
    if (ent[0] === '#') {
      const code = (ent[1] === 'x' || ent[1] === 'X')
        ? parseInt(ent.slice(2), 16)
        : parseInt(ent.slice(1), 10);
      if (isFinite(code)) {
        try { return String.fromCodePoint(code); } catch { return ''; }
      }
    }
    return '&' + ent + ';';
  });
}

function sfXmlEscape(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sfXmlAttrEscape(str) {
  return sfXmlEscape(str).replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function sfParseXml(xmlStr) {
  if (typeof xmlStr !== 'string' || !xmlStr.trim()) {
    throw new Error('empty XML input');
  }
  let s = xmlStr;
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  const len = s.length;
  let pos = 0;
  const stack = [];
  let root = null;

  const isWs = c => c === ' ' || c === '\t' || c === '\r' || c === '\n';

  while (pos < len) {
    const lt = s.indexOf('<', pos);
    if (lt < 0) {
      const tail = s.slice(pos);
      if (stack.length && tail) {
        stack[stack.length - 1].children.push({ type: 'text', text: sfXmlUnescape(tail) });
      }
      break;
    }
    if (lt > pos && stack.length) {
      const txt = s.slice(pos, lt);
      stack[stack.length - 1].children.push({ type: 'text', text: sfXmlUnescape(txt) });
    }
    pos = lt;

    // Comment
    if (s.startsWith('<!--', pos)) {
      const end = s.indexOf('-->', pos + 4);
      if (end < 0) throw new Error('unterminated XML comment');
      pos = end + 3;
      continue;
    }
    // CDATA
    if (s.startsWith('<![CDATA[', pos)) {
      const end = s.indexOf(']]>', pos + 9);
      if (end < 0) throw new Error('unterminated CDATA section');
      if (stack.length) {
        stack[stack.length - 1].children.push({ type: 'text', text: s.slice(pos + 9, end) });
      }
      pos = end + 3;
      continue;
    }
    // Processing instruction <?...?>
    if (s.startsWith('<?', pos)) {
      const end = s.indexOf('?>', pos + 2);
      if (end < 0) throw new Error('unterminated XML processing instruction');
      pos = end + 2;
      continue;
    }
    // DOCTYPE / declaration <!...>
    if (s.startsWith('<!', pos)) {
      let depth = 0;
      let i = pos + 2;
      let inQuote = '';
      while (i < len) {
        const ch = s[i];
        if (inQuote) {
          if (ch === inQuote) inQuote = '';
        } else if (ch === '"' || ch === "'") {
          inQuote = ch;
        } else if (ch === '[') {
          depth++;
        } else if (ch === ']') {
          if (depth > 0) depth--;
        } else if (ch === '>' && depth === 0) {
          break;
        }
        i++;
      }
      if (i >= len) throw new Error('unterminated DOCTYPE declaration');
      pos = i + 1;
      continue;
    }
    // Closing tag </tag>
    if (s[pos + 1] === '/') {
      const gt = s.indexOf('>', pos + 2);
      if (gt < 0) throw new Error('unterminated closing tag');
      const closeTag = s.slice(pos + 2, gt).trim();
      if (!stack.length) throw new Error('unexpected closing tag </' + closeTag + '>');
      const open = stack.pop();
      if (open.tag !== closeTag) {
        throw new Error('mismatched XML tag: expected </' + open.tag + '> got </' + closeTag + '>');
      }
      pos = gt + 1;
      continue;
    }

    // Opening tag <tag attr="val" ... /?>
    let i = pos + 1;
    while (i < len && !isWs(s[i]) && s[i] !== '>' && s[i] !== '/') i++;
    const tag = s.slice(pos + 1, i);
    if (!tag || !/^[A-Za-z_:][\w:.-]*$/.test(tag)) {
      throw new Error('invalid XML tag name near offset ' + pos);
    }
    const attrs = {};
    let selfClosing = false;
    while (i < len) {
      while (i < len && isWs(s[i])) i++;
      if (i >= len) throw new Error('unterminated opening tag <' + tag + '>');
      if (s[i] === '/') {
        if (s[i + 1] !== '>') throw new Error('expected /> in tag <' + tag + '>');
        selfClosing = true;
        i += 2;
        break;
      }
      if (s[i] === '>') {
        i += 1;
        break;
      }
      // Read attribute name
      const aStart = i;
      while (i < len && !isWs(s[i]) && s[i] !== '=' && s[i] !== '>' && s[i] !== '/') i++;
      const aName = s.slice(aStart, i);
      while (i < len && isWs(s[i])) i++;
      if (s[i] !== '=') throw new Error('expected = after attribute ' + aName);
      i++;
      while (i < len && isWs(s[i])) i++;
      const q = s[i];
      if (q !== '"' && q !== "'") throw new Error('expected quote for attribute ' + aName);
      i++;
      const vStart = i;
      const vEnd = s.indexOf(q, vStart);
      if (vEnd < 0) throw new Error('unterminated attribute value for ' + aName);
      attrs[aName] = sfXmlUnescape(s.slice(vStart, vEnd));
      i = vEnd + 1;
    }

    const el = { type: 'element', tag, attrs, children: [] };
    if (stack.length) {
      stack[stack.length - 1].children.push(el);
    } else {
      if (root) throw new Error('multiple root XML elements');
      root = el;
    }
    if (!selfClosing) stack.push(el);
    pos = i;
  }

  if (stack.length) {
    throw new Error('unclosed XML tag <' + stack[stack.length - 1].tag + '>');
  }
  if (!root) throw new Error('no root XML element found');
  return root;
}

function sfXmlChildren(el, tag) {
  if (!el || !el.children) return [];
  const out = [];
  for (const c of el.children) {
    if (c.type === 'element' && (!tag || c.tag === tag)) out.push(c);
  }
  return out;
}

function sfXmlChild(el, tag) {
  if (!el || !el.children) return null;
  for (const c of el.children) {
    if (c.type === 'element' && c.tag === tag) return c;
  }
  return null;
}

function sfXmlText(el) {
  if (!el || !el.children) return '';
  let out = '';
  for (const c of el.children) {
    if (c.type === 'text') out += c.text;
    else if (c.type === 'element') out += sfXmlText(c);
  }
  return out;
}

function sfXmlChildText(el, tag) {
  const ch = sfXmlChild(el, tag);
  return ch ? sfXmlText(ch).trim() : '';
}

function sfXmlChildNum(el, tag) {
  const ch = sfXmlChild(el, tag);
  if (!ch) return NaN;
  return Number(sfXmlText(ch).trim());
}

function sfXmlFindFirst(el, tag) {
  if (!el || el.type !== 'element') return null;
  if (el.tag === tag) return el;
  for (const c of el.children || []) {
    if (c.type === 'element') {
      const hit = sfXmlFindFirst(c, tag);
      if (hit) return hit;
    }
  }
  return null;
}

function sfSerializeXmlNode(node) {
  if (!node) return '';
  if (node.type === 'text') return sfXmlEscape(node.text);
  let attrStr = '';
  const keys = Object.keys(node.attrs || {});
  for (const k of keys) {
    attrStr += ' ' + k + '="' + sfXmlAttrEscape(node.attrs[k]) + '"';
  }
  if (!node.children || !node.children.length) {
    return '<' + node.tag + attrStr + '/>';
  }
  let inner = '';
  for (const c of node.children) inner += sfSerializeXmlNode(c);
  return '<' + node.tag + attrStr + '>' + inner + '</' + node.tag + '>';
}

// ---------- MusicXML -> Editable Score Model
const SF_HEADER_TAGS = new Set([
  'work', 'movement-number', 'movement-title', 'identification', 'defaults', 'credit', 'part-list'
]);

const SF_HANDLED_NOTE_TAGS = new Set([
  'grace', 'cue', 'chord', 'pitch', 'unpitched', 'rest', 'duration', 'tie', 'voice', 'type', 'dot',
  'accidental', 'notehead', 'time-modification', 'staff', 'lyric'
]);

const SF_HANDLED_LYRIC_TAGS = new Set(['syllabic', 'text', 'extend']);

function sfParseLyricElement(ch) {
  const extEl = sfXmlChild(ch, 'extend');
  const extra = [];
  for (const sub of sfXmlChildren(ch)) {
    if (!SF_HANDLED_LYRIC_TAGS.has(sub.tag)) extra.push(sfSerializeXmlNode(sub));
  }
  const rawAttrs = Object.assign({}, ch.attrs || {});
  const uncertain = rawAttrs['data-uncertain'] === '1';
  delete rawAttrs['data-uncertain'];
  return {
    number: rawAttrs.number || '1',
    text: sfXmlChildText(ch, 'text') || '',
    syllabic: sfXmlChildText(ch, 'syllabic') || null,
    extend: !!extEl,
    extendType: (extEl && extEl.attrs && extEl.attrs.type) || null,
    uncertain,
    rawAttrs,
    extraXml: extra.join('')
  };
}

function sfSerializeLyricItem(lyr) {
  const attrsObj = Object.assign({}, lyr.rawAttrs || {});
  attrsObj.number = lyr.number || '1';
  let attrStr = '';
  for (const k of Object.keys(attrsObj)) {
    attrStr += ' ' + k + '="' + sfXmlAttrEscape(attrsObj[k]) + '"';
  }
  const inner = [];
  if (lyr.syllabic) inner.push(`<syllabic>${sfXmlEscape(lyr.syllabic)}</syllabic>`);
  inner.push(`<text>${sfXmlEscape(lyr.text || '')}</text>`);
  if (lyr.extend) {
    inner.push(lyr.extendType ? `<extend type="${sfXmlAttrEscape(lyr.extendType)}"/>` : '<extend/>');
  }
  if (lyr.extraXml) inner.push(lyr.extraXml);
  return `<lyric${attrStr}>${inner.join('')}</lyric>`;
}

const SF_HANDLED_ATTR_TAGS = new Set([
  'divisions', 'key', 'time', 'staves', 'clef', 'transpose'
]);

function sfSyncMeasureBackups(measure) {
  if (!measure || !Array.isArray(measure.entries)) return;
  const div = measure.divisions || 1;
  let curDivs = 0;
  for (const e of measure.entries) {
    if (e.kind === 'backup') {
      const target = (typeof e.targetDivs === 'number' && isFinite(e.targetDivs)) ? Math.max(0, e.targetDivs) : 0;
      e.durationDivs = Math.max(0, Math.round(curDivs - target));
      e.durationQ = e.durationDivs / div;
      curDivs = Math.min(curDivs, target);
    } else if (e.kind === 'forward') {
      curDivs += (e.durationDivs || 0);
    } else if ((e.kind === 'note' || e.kind === 'rest') && !e.isGrace && !e.isChord) {
      curDivs += (e.durationDivs || 0);
    }
  }
}

function sfRecalcMeasureOnsets(measure) {
  sfSyncMeasureBackups(measure);
  const div = measure.divisions || 1;
  let posDivs = 0;
  let lastStartDivs = 0;
  const tempos = [];

  for (const e of measure.entries) {
    if (e.kind === 'backup') {
      e.durationQ = (e.durationDivs || 0) / div;
      e.onsetQ = posDivs / div;
      posDivs -= (e.durationDivs || 0);
      if (posDivs < 0) posDivs = 0;
    } else if (e.kind === 'forward') {
      e.durationQ = (e.durationDivs || 0) / div;
      e.onsetQ = posDivs / div;
      posDivs += (e.durationDivs || 0);
    } else if (e.kind === 'note' || e.kind === 'rest') {
      if (e.isGrace) {
        e.durationQ = 0;
        e.onsetQ = posDivs / div;
      } else if (e.isChord) {
        e.durationQ = (e.durationDivs || 0) / div;
        e.onsetQ = lastStartDivs / div;
      } else {
        e.durationQ = (e.durationDivs || 0) / div;
        lastStartDivs = posDivs;
        e.onsetQ = posDivs / div;
        posDivs += (e.durationDivs || 0);
      }
    } else {
      e.onsetQ = posDivs / div;
      if (e.tempoBpm > 0) {
        tempos.push({ onsetQ: e.onsetQ, bpm: e.tempoBpm });
      }
    }
  }
  measure.tempos = tempos;
}

// Marks a gap the teacher left on purpose in a saved score, so it isn't taken for one the scanner left.
// MusicXML allows an editorial <level> inside <forward>. Other apps, and older copies of this one, skip it.
const SF_TEACHER_GAP = 'rehearsal-gap';

function sfParseMusicXml(xmlString, opts) {
  const hints = opts && opts.hints ? opts.hints : null;
  const root = sfParseXml(xmlString);
  if (root.tag === 'score-timewise') {
    throw new Error('timewise MusicXML is not supported — re-export as partwise MusicXML');
  }
  if (root.tag !== 'score-partwise') {
    throw new Error('expected <score-partwise> root element, got <' + root.tag + '>');
  }

  const version = root.attrs.version || '3.1';
  const workEl = sfXmlChild(root, 'work');
  const workTitle = (workEl ? sfXmlChildText(workEl, 'work-title') : '') ||
    sfXmlChildText(root, 'movement-title') || '';

  let composer = '';
  const identEl = sfXmlChild(root, 'identification');
  if (identEl) {
    const creators = sfXmlChildren(identEl, 'creator');
    const comp = creators.find(c => (c.attrs.type || '').toLowerCase() === 'composer') || creators[0];
    if (comp) composer = sfXmlText(comp).trim();
  }

  // Preserve top-level header metadata elements in original order
  const headerChunks = [];
  for (const ch of sfXmlChildren(root)) {
    if (SF_HEADER_TAGS.has(ch.tag)) {
      headerChunks.push(sfSerializeXmlNode(ch));
    }
  }
  const headerXml = headerChunks.join('\n  ');

  // Part names from <part-list>
  const partListEl = sfXmlChild(root, 'part-list');
  const partInfoById = {};
  if (partListEl) {
    for (const sp of sfXmlChildren(partListEl, 'score-part')) {
      const id = sp.attrs.id || '';
      const name = sfXmlChildText(sp, 'part-name') || '';
      partInfoById[id] = { id, name };
    }
  }

  const partEls = sfXmlChildren(root, 'part');
  const parts = partEls.map((partEl, pi) => {
    const partId = partEl.attrs.id || ('P' + (pi + 1));
    const partName = (partInfoById[partId] && partInfoById[partId].name) || ('Part ' + (pi + 1));

    let curDiv = 1;
    let curStaves = 1;
    let curTranspose = { diatonic: 0, chromatic: 0, octaveChange: 0 };
    let firstTranspose = null;
    let curKey = { fifths: 0, mode: 'major', modeGiven: false };
    let curTime = { beats: 4, beatType: 4 };
    let curClefs = [{ number: 1, sign: 'G', line: 2, octaveChange: 0 }];

    const measureEls = sfXmlChildren(partEl, 'measure');
    const measures = measureEls.map((mEl, mi) => {
      const number = mEl.attrs.number || String(mi + 1);
      const implicit = (mEl.attrs.implicit || '').toLowerCase() === 'yes';
      const measureAttrs = Object.assign({}, mEl.attrs);

      let hasDivisionsAttr = false;
      let hasKeyAttr = false;
      let hasTimeAttr = false;
      let hasClefAttr = false;
      let stavesAttr = null;
      let transposeAttr = null;
      const extraAttrChunks = [];

      const repeats = { fwd: false, back: 0, ending: null, endClose: false };
      const entries = [];
      let entryCounter = 0;
      let parseCurDivs = 0;
      let openingClefs = curClefs.map(c => Object.assign({}, c));

      for (const ch of sfXmlChildren(mEl)) {
        const tag = ch.tag;
        if (tag === 'attributes') {
          let midClefXml = '';
          const divEl = sfXmlChild(ch, 'divisions');
          if (divEl) {
            const v = Number(sfXmlText(divEl).trim());
            if (isFinite(v) && v > 0) curDiv = v;
            hasDivisionsAttr = true;
          }
          const stEl = sfXmlChild(ch, 'staves');
          if (stEl) {
            const v = parseInt(sfXmlText(stEl).trim(), 10);
            if (v > 0) {
              curStaves = Math.max(curStaves, v);
              stavesAttr = v;
            }
          }
          const trEl = sfXmlChild(ch, 'transpose');
          if (trEl) {
            const dia = sfXmlChildNum(trEl, 'diatonic');
            const chr = sfXmlChildNum(trEl, 'chromatic');
            const oct = sfXmlChildNum(trEl, 'octave-change');
            const tr = {
              diatonic: isFinite(dia) ? dia : 0,
              chromatic: isFinite(chr) ? chr : 0,
              octaveChange: isFinite(oct) ? oct : 0
            };
            curTranspose = tr;
            transposeAttr = Object.assign({}, tr);
            if (!firstTranspose) firstTranspose = Object.assign({}, tr);
          }
          const kyEl = sfXmlChild(ch, 'key');
          if (kyEl && sfXmlChild(kyEl, 'fifths')) {
            const fifths = sfXmlChildNum(kyEl, 'fifths');
            const md = sfXmlChildText(kyEl, 'mode');
            curKey = {
              fifths: isFinite(fifths) ? fifths : 0,
              mode: md || 'major',
              modeGiven: !!md && /major|minor/i.test(md)
            };
            hasKeyAttr = true;
          }
          const tiEl = sfXmlChild(ch, 'time');
          if (tiEl && sfXmlChild(tiEl, 'beats')) {
            const b = parseInt(sfXmlChildText(tiEl, 'beats'), 10) || 4;
            const bt = sfXmlChildNum(tiEl, 'beat-type') || 4;
            curTime = { beats: b, beatType: bt, symbol: tiEl.attrs.symbol || null };
            hasTimeAttr = true;
          }
          const clefEls = sfXmlChildren(ch, 'clef');
          if (clefEls.length) {
            const nextClefs = curClefs.map(c => Object.assign({}, c));
            for (const cEl of clefEls) {
              const cNum = parseInt(cEl.attrs.number || '1', 10) || 1;
              const sign = sfXmlChildText(cEl, 'sign') || 'G';
              const lineVal = sfXmlChildNum(cEl, 'line');
              const octVal = sfXmlChildNum(cEl, 'clef-octave-change');
              const cObj = {
                number: cNum,
                sign,
                line: isFinite(lineVal) ? lineVal : (sign === 'F' ? 4 : sign === 'C' ? 3 : 2),
                octaveChange: isFinite(octVal) ? octVal : 0
              };
              const existingIdx = nextClefs.findIndex(c => c.number === cNum);
              if (existingIdx >= 0) nextClefs[existingIdx] = cObj;
              else nextClefs.push(cObj);
            }
            curClefs = nextClefs;
            // A clef printed after the first beat changes only what follows it. Keep it where it
            // is, or it would replace the clef the bar starts with (bass clef into treble).
            if (parseCurDivs > 0) midClefXml = `<attributes>${clefEls.map(sfSerializeXmlNode).join('')}</attributes>`;
            else {
              for (const c of nextClefs) {
                if (clefEls.some(cEl => (parseInt(cEl.attrs.number || '1', 10) || 1) === c.number)) {
                  openingClefs = openingClefs.filter(o => o.number !== c.number).concat(c);
                }
              }
              openingClefs.sort((a, b) => a.number - b.number);
              hasClefAttr = true;
            }
          }
          for (const sub of sfXmlChildren(ch)) {
            if (!SF_HANDLED_ATTR_TAGS.has(sub.tag)) {
              extraAttrChunks.push(sfSerializeXmlNode(sub));
            }
          }
          // The slot is where the bar's own settings are written back, so a lone clef change
          // partway through must not become one.
          if (!midClefXml || clefEls.length < sfXmlChildren(ch).length) {
            entries.push({
              id: `p${pi}_m${mi}_e${entryCounter++}`,
              kind: 'other',
              partIndex: pi,
              measureIndex: mi,
              tag: 'attributes',
              isAttributesSlot: true,
              rawXml: '',
              onsetQ: 0
            });
          }
          if (midClefXml) {
            entries.push({
              id: `p${pi}_m${mi}_e${entryCounter++}`,
              kind: 'other',
              partIndex: pi,
              measureIndex: mi,
              tag: 'attributes',
              rawXml: midClefXml,
              onsetQ: 0
            });
          }
        } else if (tag === 'note') {
          const isGrace = !!sfXmlChild(ch, 'grace');
          const isCue = !!sfXmlChild(ch, 'cue');
          const isChord = !!sfXmlChild(ch, 'chord');
          const restEl = sfXmlChild(ch, 'rest');
          const pitchEl = sfXmlChild(ch, 'pitch');
          const unpitchedEl = sfXmlChild(ch, 'unpitched');
          const isRest = !!restEl || (!pitchEl && !unpitchedEl);
          const measureRest = !!(restEl && (restEl.attrs.measure || '').toLowerCase() === 'yes');

          const nhEl = sfXmlChild(ch, 'notehead');
          let notehead = nhEl ? sfXmlText(nhEl).trim().toLowerCase() : null;
          const isSpokenHead = notehead === 'x' || notehead === 'cross' || notehead === 'circle-x';
          const spoken = !isRest && (!!unpitchedEl || isSpokenHead);
          if (spoken && !notehead) notehead = 'x';

          let step = null, octave = null, alter = null, midi = null, soundingMidi = null;
          if (!isRest && pitchEl) {
            step = sfXmlChildText(pitchEl, 'step').toUpperCase() || null;
            const octN = sfXmlChildNum(pitchEl, 'octave');
            octave = isFinite(octN) ? octN : null;
            const altN = sfXmlChildNum(pitchEl, 'alter');
            alter = isFinite(altN) ? altN : 0;
            midi = sfPitchToMidi(step, octave, alter);
            soundingMidi = midi !== null ? midi + sfTransposeSemis(curTranspose) : null;
          } else if (!isRest && unpitchedEl) {
            step = sfXmlChildText(unpitchedEl, 'display-step').toUpperCase() || 'B';
            const octN = sfXmlChildNum(unpitchedEl, 'display-octave');
            octave = isFinite(octN) ? octN : 4;
            alter = 0;
            midi = sfPitchToMidi(step, octave, 0);
            soundingMidi = midi !== null ? midi + sfTransposeSemis(curTranspose) : null;
          }

          const durN = sfXmlChildNum(ch, 'duration');
          const durationDivs = isGrace ? 0 : (isFinite(durN) ? durN : 0);
          const voice = sfXmlChildText(ch, 'voice') || '1';
          const staffN = sfXmlChildNum(ch, 'staff');
          const staff = isFinite(staffN) && staffN > 0 ? staffN : 1;
          if (staff > curStaves) curStaves = staff;

          const type = sfXmlChildText(ch, 'type') || null;
          const dots = sfXmlChildren(ch, 'dot').length;
          const accText = sfXmlChildText(ch, 'accidental') || null;
          const ties = [];
          for (const t of sfXmlChildren(ch, 'tie')) {
            const tType = t.attrs.type;
            if (tType && !ties.includes(tType)) ties.push(tType);
          }
          for (const notEl of sfXmlChildren(ch, 'notations')) {
            for (const td of sfXmlChildren(notEl, 'tied')) {
              const tType = td.attrs.type;
              if ((tType === 'start' || tType === 'stop') && !ties.includes(tType)) {
                ties.push(tType);
              }
            }
          }

          const tmEl = sfXmlChild(ch, 'time-modification');
          let timeModification = null;
          if (tmEl) {
            timeModification = {
              actualNotes: sfXmlChildNum(tmEl, 'actual-notes') || 3,
              normalNotes: sfXmlChildNum(tmEl, 'normal-notes') || 2,
              normalType: sfXmlChildText(tmEl, 'normal-type') || null
            };
          }

          const lyrics = isRest ? [] : sfXmlChildren(ch, 'lyric').map(sfParseLyricElement);

          const extraParts = [];
          for (const sub of sfXmlChildren(ch)) {
            if (!SF_HANDLED_NOTE_TAGS.has(sub.tag)) {
              extraParts.push(sfSerializeXmlNode(sub));
            }
          }

          if (!isGrace && !isChord) parseCurDivs += durationDivs;
          entries.push(sfMakeEntry({
            id: `p${pi}_m${mi}_e${entryCounter++}`,
            kind: isRest ? 'rest' : 'note',
            partIndex: pi,
            measureIndex: mi,
            voice,
            staff,
            isChord,
            isRest,
            isGrace,
            isCue,
            measureRest,
            step,
            octave,
            alter,
            accidental: isRest ? null : accText,
            durationDivs,
            durationQ: isGrace ? 0 : durationDivs / (curDiv || 1),
            type,
            dots,
            ties,
            lyrics,
            midi,
            soundingMidi,
            spoken,
            notehead: isRest ? null : notehead,
            isUnpitched: !!unpitchedEl,
            timeModification,
            extraXml: extraParts.join('')
          }));
        } else if (tag === 'backup' || tag === 'forward') {
          const durN = sfXmlChildNum(ch, 'duration');
          const durationDivs = isFinite(durN) ? durN : 0;
          const voice = sfXmlChildText(ch, 'voice') || null;
          const staffN = sfXmlChildNum(ch, 'staff');
          const staff = isFinite(staffN) && staffN > 0 ? staffN : null;
          let targetDivs;
          if (tag === 'backup') {
            targetDivs = Math.max(0, parseCurDivs - durationDivs);
            parseCurDivs = targetDivs;
          } else {
            parseCurDivs += durationDivs;
          }
          entries.push({
            id: `p${pi}_m${mi}_e${entryCounter++}`,
            kind: tag,
            partIndex: pi,
            measureIndex: mi,
            durationDivs,
            durationQ: durationDivs / (curDiv || 1),
            targetDivs,
            voice,
            staff,
            onsetQ: 0,
            ...(tag === 'forward' && sfXmlChildText(ch, 'level') === SF_TEACHER_GAP ? { isGap: true } : {}),
            extraXml: ''
          });
        } else {
          let tempoBpm = 0;
          if (tag === 'sound') {
            const bpm = Number(ch.attrs.tempo);
            if (bpm > 0) tempoBpm = bpm;
          } else if (tag === 'direction') {
            const snd = sfXmlFindFirst(ch, 'sound');
            const bpm = snd ? Number(snd.attrs.tempo) : NaN;
            if (bpm > 0) tempoBpm = bpm;
          } else if (tag === 'barline') {
            const rep = sfXmlChild(ch, 'repeat');
            const end = sfXmlChild(ch, 'ending');
            if (rep && rep.attrs.direction === 'forward') repeats.fwd = true;
            if (rep && rep.attrs.direction === 'backward') {
              repeats.back = parseInt(rep.attrs.times || '2', 10) || 2;
            }
            if (end) {
              const nums = (end.attrs.number || '1')
                .split(/[,\s]+/)
                .map(Number)
                .filter(n => n > 0);
              const eType = end.attrs.type || '';
              if (eType === 'start') repeats.ending = nums;
              else if (!repeats.ending && nums.length) repeats.ending = nums;
              if (/stop|discontinue/.test(eType)) repeats.endClose = true;
            }
          }
          entries.push({
            id: `p${pi}_m${mi}_e${entryCounter++}`,
            kind: 'other',
            partIndex: pi,
            measureIndex: mi,
            tag,
            rawXml: sfSerializeXmlNode(ch),
            tempoBpm,
            onsetQ: 0
          });
        }
      }

      const measureObj = {
        index: mi,
        sourceMeasureIndex: mi,
        sourcePartIndex: pi,
        number,
        implicit,
        attrs: measureAttrs,
        divisions: curDiv,
        hasDivisionsAttr,
        key: Object.assign({}, curKey),
        hasKeyAttr,
        time: { beats: curTime.beats, beatType: curTime.beatType, symbol: curTime.symbol || null },
        hasTimeAttr,
        clefs: openingClefs.map(c => Object.assign({}, c)),
        hasClefAttr,
        stavesAttr,
        transposeAttr,
        activeTranspose: Object.assign({}, curTranspose),
        extraAttributesXml: extraAttrChunks.join(''),
        repeats,
        ending: (repeats.ending && repeats.ending.length)
          ? repeats.ending.filter(n => n > 0).sort((a, b) => a - b).join(', ')
          : '',
        tempos: [],
        entries
      };
      sfRecalcMeasureOnsets(measureObj);
      return measureObj;
    });

    return {
      id: partId,
      name: partName,
      staves: curStaves,
      transpose: firstTranspose || { diatonic: 0, chromatic: 0, octaveChange: 0 },
      measures
    };
  });

  const model = {
    version,
    workTitle,
    composer,
    headerXml,
    parts
  };
  const lines = sfReadLineSources(headerXml);
  if (lines) sfApplyLineSources(model, lines);
  if (!opts || !opts.finished) sfRepairScan(model, hints, !!lines);
  return model;
}

// Fixes the usual mistakes in raw scanner output. Only for a fresh scan: a score someone has already
// finished is read exactly as it is ({ finished: true }), or their own corrections would be undone.
// A bar that is only short is left alone and flagged. A missing dot is one of many possible reasons.
function sfRepairScan(model, hints, linesSorted) {
  sfNormalizeMusicalMarkings(model);
  sfNormalizeSpuriousBassOctaveClefs(model);
  if (!linesSorted) sfMergeSplitParts(model);   // sorted singers and instruments aren't joined again
  sfStabilizeKeySignatures(model, hints);
  sfAlignPartSignatures(model);
  sfDedupeChordNotes(model);
  sfAutoFixTuplets(model);
  sfEnsureTupletNotations(model);
  sfStripOverflowForwards(model);
  sfAutoInferTimeSigChanges(model, hints);
  sfStripRedundantTimeAttrs(model);
  sfAutoDropStrayLayerRests(model);
  sfAutoFixOverfullMeasureRests(model);
  _sfPlaceAutoRepairs(model);
  if (hints && hints.pickupMode === 'pickup') sfApplyPickupFix(model, hints.pickupQ || null);
  else if (hints && hints.pickupMode === 'full') sfSetPickupBar(model, false);
}

// Notes which bar each automatic fix is in, by position: printed numbers change with a pickup or an added bar.
function _sfPlaceAutoRepairs(model) {
  for (const r of model.autoRepairs || []) {
    if (Number.isInteger(r.measureIndex)) continue;
    const part = model.parts.find(p => p.name === r.partName) || model.parts[0];
    const at = (part?.measures || []).findIndex(m => String(m.number) === String(r.measureNumber));
    if (at >= 0) r.measureIndex = at;
  }
}

// Keeps the automatic fixes on their own bars when a bar is added (by 1) or taken out (by -1) at `at`.
// A taken-out bar's fixes go with it, or to the bar it was merged into.
function _sfShiftAutoRepairs(model, at, by, mergedInto) {
  if (!Array.isArray(model.autoRepairs)) return;
  model.autoRepairs = model.autoRepairs.flatMap(r => {
    if (!Number.isInteger(r.measureIndex) || r.measureIndex < at) return [r];
    const gone = by < 0 && r.measureIndex === at;
    if (gone && mergedInto === undefined) return [];
    const measureIndex = gone ? mergedInto : r.measureIndex + by;
    return [{ ...r, measureIndex, measureNumber: model.parts[0].measures[measureIndex]?.number || String(measureIndex + 1) }];
  });
}

// ---------- Async .mxl & Auto-Detect Input Loaders
async function sfParseMxl(bufOrUint8, opts) {
  const z = sfUnzipMxlSync(bufOrUint8);
  let rootPath = null;
  if (z['META-INF/container.xml']) {
    const cBytes = await sfInflateEntry(z['META-INF/container.xml']);
    const cDoc = sfParseXml(sfUtf8Decode(cBytes));
    const rf = sfXmlFindFirst(cDoc, 'rootfile');
    if (rf && rf.attrs['full-path']) rootPath = rf.attrs['full-path'];
  }
  if (!rootPath || !z[rootPath]) {
    rootPath = Object.keys(z).find(n => /\.(musicxml|xml)$/i.test(n) && !n.startsWith('META-INF/'));
  }
  if (!rootPath || !z[rootPath]) {
    throw new Error('no MusicXML file found inside .mxl archive');
  }
  const xmlBytes = await sfInflateEntry(z[rootPath]);
  return sfParseMusicXml(sfUtf8Decode(xmlBytes), opts);
}

async function sfParseScoreInput(input, opts) {
  if (typeof input === 'string') return sfParseMusicXml(input, opts);
  if (input && typeof input.arrayBuffer === 'function') {
    input = await input.arrayBuffer();
  }
  const bytes = sfToUint8(input);
  if (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    return sfParseMxl(bytes, opts);
  }
  return sfParseMusicXml(sfUtf8Decode(bytes), opts);
}

// ---------- Export Model -> MusicXML 3.1 & .mxl
//
// How clefs work here: every bar stores the clefs it opens with (measure.clefs), and a change
// partway through a bar is an entry among its notes. Where a new clef is printed at the start of a
// bar is never stored. It is worked out by comparing the bar with the end of the bar before it, so
// emptying, pasting, inserting or deleting bars can't leave later bars in the wrong clef.

// Clef changes partway through a bar, with their position, and where each staff's last note starts.
function sfMidClefSpots(measure) {
  const spots = [], lastStart = {};
  let pos = 0;
  for (const e of measure.entries || []) {
    if (e.kind === 'backup') pos = Math.max(0, pos - (e.durationDivs || 0));
    else if (e.kind === 'forward') pos += e.durationDivs || 0;
    else if (e.kind === 'note' || e.kind === 'rest') {
      if (e.isGrace || e.isChord) continue;
      const staff = e.staff || 1;
      lastStart[staff] = Math.max(lastStart[staff] ?? -1, pos);
      pos += e.durationDivs || 0;
    } else if (e.kind === 'other' && !e.isAttributesSlot) {
      const clefs = (String(e.rawXml || '').match(/<clef\b[^>]*>[\s\S]*?<\/clef>/gi) || []).map(_sfParseClefBlock);
      if (clefs.length) spots.push({ entry: e, clefs, pos });
    }
  }
  return { spots, lastStart };
}

// Clef changes with no note or rest after them on their own staff in this bar. The score renderer
// draws those partway into the next bar, so they are written at the start of that bar instead.
function sfTrailingClefEntries(measure) {
  const { spots, lastStart } = sfMidClefSpots(measure);
  return spots.filter(s => s.clefs.every(c => (lastStart[c.number] ?? -1) < s.pos));
}

// The clefs in force at the end of a bar, after any change partway through it, by staff number.
function sfClefsAtBarEnd(measure, skip) {
  const end = {};
  for (const c of measure.clefs || []) end[c.number || 1] = c;
  for (const e of sfMidClefEntries(measure.entries)) {
    if (skip && skip.has(e)) continue;
    for (const blk of e.rawXml.match(/<clef\b[^>]*>[\s\S]*?<\/clef>/gi)) {
      const c = _sfParseClefBlock(blk);
      end[c.number] = c;
    }
  }
  return end;
}

// The clefs that really change where a bar starts. A piano's other hand is left out when only one changes.
// Pass prevUnwritten for changes in the bar before that aren't written there.
function sfNewClefs(measure, prev, prevUnwritten) {
  if (!Array.isArray(measure.clefs)) return [];
  if (!prev) return measure.clefs;
  const before = sfClefsAtBarEnd(prev, prevUnwritten);
  return measure.clefs.filter(c => !_sfClefsEqual(before[c.number || 1], c));
}

function sfClefXml(c, numbered) {
  const octTag = c.octaveChange ? `<clef-octave-change>${c.octaveChange}</clef-octave-change>` : '';
  return `<clef${numbered || c.number > 1 ? ` number="${c.number || 1}"` : ''}><sign>${sfXmlEscape(c.sign)}</sign><line>${c.line}</line>${octTag}</clef>`;
}

// A bar states its key or meter when it is printed there, and always when it differs from the bar before.
function sfShowsKey(measure, prev) {
  const a = measure.key, b = prev && prev.key;
  return !!a && (measure.hasKeyAttr || !!(b && (a.fifths !== b.fifths || (a.mode || 'major') !== (b.mode || 'major'))));
}

function sfShowsTime(measure, prev) {
  const a = measure.time, b = prev && prev.time;
  return !!a && (measure.hasTimeAttr || !!(b && (a.beats !== b.beats || a.beatType !== b.beatType)));
}

function sfBuildAttributesXml(measure, needDiv, newClefs, prev) {
  const parts = [];
  if (needDiv || measure.hasDivisionsAttr) {
    parts.push(`<divisions>${measure.divisions}</divisions>`);
  }
  if (sfShowsKey(measure, prev)) {
    const modeTag = measure.key.modeGiven && measure.key.mode
      ? `<mode>${sfXmlEscape(measure.key.mode)}</mode>`
      : '';
    parts.push(`<key><fifths>${measure.key.fifths}</fifths>${modeTag}</key>`);
  }
  if (sfShowsTime(measure, prev)) {
    const sym = measure.time.symbol ? ` symbol="${sfXmlAttrEscape(measure.time.symbol)}"` : '';
    parts.push(`<time${sym}><beats>${measure.time.beats}</beats><beat-type>${measure.time.beatType}</beat-type></time>`);
  }
  if (measure.stavesAttr && measure.stavesAttr > 1) {
    parts.push(`<staves>${measure.stavesAttr}</staves>`);
  }
  if (newClefs.length) {
    for (const c of newClefs) parts.push(sfClefXml(c, measure.clefs.length > 1));
  }
  if (measure.transposeAttr) {
    const t = measure.transposeAttr;
    const dia = t.diatonic ? `<diatonic>${t.diatonic}</diatonic>` : '';
    const oct = t.octaveChange ? `<octave-change>${t.octaveChange}</octave-change>` : '';
    parts.push(`<transpose>${dia}<chromatic>${t.chromatic || 0}</chromatic>${oct}</transpose>`);
  }
  if (measure.extraAttributesXml) {
    parts.push(measure.extraAttributesXml);
  }
  if (!parts.length) return '';
  return `<attributes>${parts.join('')}</attributes>`;
}

function sfSyncNotationsTied(extraXml, ties) {
  let xml = String(extraXml || '');
  // Strip any existing <tied .../> or <tied>...</tied>
  xml = xml.replace(/<tied\b[^>]*\/>/g, '').replace(/<tied\b[^>]*>[\s\S]*?<\/tied>/g, '');

  const uniqueTies = [];
  for (const t of ties || []) {
    if ((t === 'stop' || t === 'start') && !uniqueTies.includes(t)) uniqueTies.push(t);
  }
  // MusicXML convention: stop before start when both are present
  uniqueTies.sort((a, b) => (a === b ? 0 : (a === 'stop' ? -1 : 1)));

  if (!uniqueTies.length) {
    // Clean up empty <notations> wrappers left after removing <tied>
    xml = xml.replace(/<notations\b[^>]*>\s*<\/notations>/g, '').replace(/<notations\b[^>]*\/>/g, '');
    return xml;
  }

  const tiedTags = uniqueTies.map(t => `<tied type="${sfXmlAttrEscape(t)}"/>`).join('');
  if (/<notations\b[^>]*\/>/.test(xml)) {
    return xml.replace(/<notations(\b[^>]*)?\/>/, '<notations$1>' + tiedTags + '</notations>');
  }
  if (/<notations\b[^>]*>/.test(xml)) {
    return xml.replace(/<notations(\b[^>]*)>/, '<notations$1>' + tiedTags);
  }
  return xml + `<notations>${tiedTags}</notations>`;
}

function sfSerializeNoteEntry(entry, part) {
  const out = [];
  if (entry.isGrace) out.push('<grace/>');
  if (entry.isCue) out.push('<cue/>');
  if (entry.isChord) out.push('<chord/>');

  if (entry.isRest || entry.kind === 'rest') {
    out.push(entry.measureRest ? '<rest measure="yes"/>' : '<rest/>');
  } else {
    const altTag = (entry.alter !== null && entry.alter !== undefined && entry.alter !== 0)
      ? `<alter>${entry.alter}</alter>`
      : '';
    out.push(`<pitch><step>${sfXmlEscape(entry.step)}</step>${altTag}<octave>${entry.octave}</octave></pitch>`);
  }

  if (!entry.isGrace) {
    out.push(`<duration>${entry.durationDivs}</duration>`);
  }
  if (!entry.isRest && entry.ties && entry.ties.length) {
    const seenTies = [];
    for (const t of entry.ties) {
      if (t && !seenTies.includes(t)) {
        seenTies.push(t);
        out.push(`<tie type="${sfXmlAttrEscape(t)}"/>`);
      }
    }
  }
  if (entry.voice) {
    out.push(`<voice>${sfXmlEscape(entry.voice)}</voice>`);
  }
  if (entry.type) {
    out.push(`<type>${sfXmlEscape(entry.type)}</type>`);
  }
  for (let d = 0; d < (entry.dots || 0); d++) {
    out.push('<dot/>');
  }
  if (!entry.isRest && entry.accidental) {
    out.push(`<accidental>${sfXmlEscape(entry.accidental)}</accidental>`);
  }
  if (entry.timeModification) {
    const tm = entry.timeModification;
    const nt = tm.normalType ? `<normal-type>${sfXmlEscape(tm.normalType)}</normal-type>` : '';
    out.push(`<time-modification><actual-notes>${tm.actualNotes}</actual-notes><normal-notes>${tm.normalNotes}</normal-notes>${nt}</time-modification>`);
  }
  if (part.staves > 1 || (entry.staff && entry.staff > 1)) {
    out.push(`<staff>${entry.staff || 1}</staff>`);
  }
  if (!entry.isRest && (entry.spoken || entry.notehead)) {
    out.push(`<notehead>${sfXmlEscape(entry.notehead || 'x')}</notehead>`);
  }
  const extraOut = entry.isRest ? entry.extraXml : sfSyncNotationsTied(entry.extraXml, entry.ties);
  if (extraOut) {
    out.push(extraOut);
  }
  if (!entry.isRest && Array.isArray(entry.lyrics)) {
    for (const lyr of entry.lyrics) {
      out.push(sfSerializeLyricItem(lyr));
    }
  }
  return `<note>${out.join('')}</note>`;
}

// A scan that sorted singers and instruments onto their own parts says so in the score's header, along
// with any bars whose music was scanned from another part: [[part, first bar, last bar, scanned part], …].
const SF_LINES_FIELD_RE = /<miscellaneous-field name="rehearsal-lines">([^<]*)<\/miscellaneous-field>/;

function sfReadLineSources(headerXml) {
  const found = SF_LINES_FIELD_RE.exec(headerXml || '');
  if (!found) return null;
  try {
    const runs = JSON.parse(found[1]);
    return Array.isArray(runs) ? runs.filter(run => Array.isArray(run) && run.length === 4 && run.every(n => Number.isInteger(n) && n >= 0)) : [];
  } catch { return []; }
}

function sfApplyLineSources(model, runs) {
  for (const [pi, start, end, source] of runs) {
    for (const bar of (model.parts[pi]?.measures || []).slice(start, end + 1)) bar.sourcePartIndex = source;
  }
}

function sfHeaderWithLineSources(model) {
  const header = (model.headerXml || '').replace(/<(identification|miscellaneous)\s*\/>/g, '<$1></$1>');
  const runs = [];
  (model.parts || []).forEach((part, pi) => (part.measures || []).forEach((bar, mi) => {
    const source = bar.sourcePartIndex ?? pi;
    if (source === pi) return;
    const last = runs[runs.length - 1];
    if (last && last[0] === pi && last[2] === mi - 1 && last[3] === source) last[2] = mi;
    else runs.push([pi, mi, mi, source]);
  }));
  const field = `<miscellaneous-field name="rehearsal-lines">${JSON.stringify(runs)}</miscellaneous-field>`;
  if (SF_LINES_FIELD_RE.test(header)) return header.replace(SF_LINES_FIELD_RE, field);
  if (!runs.length || !header.trim()) return model.headerXml;
  if (header.includes('</miscellaneous>')) return header.replace('</miscellaneous>', `${field}</miscellaneous>`);
  const block = `<miscellaneous>${field}</miscellaneous>`;
  if (header.includes('</identification>')) return header.replace('</identification>', `${block}</identification>`);
  return header.replace(/<(defaults|credit|part-list)\b/, `<identification>${block}</identification>\n  <$1`);
}

function sfExportMusicXml(model) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">',
    `<score-partwise version="${sfXmlAttrEscape(model.version || '3.1')}">`
  ];

  const headerXml = sfHeaderWithLineSources(model);
  if (headerXml && headerXml.trim()) {
    lines.push('  ' + headerXml.trim());
  } else {
    if (model.workTitle) {
      lines.push(`  <work><work-title>${sfXmlEscape(model.workTitle)}</work-title></work>`);
    }
    if (model.composer) {
      lines.push(`  <identification><creator type="composer">${sfXmlEscape(model.composer)}</creator></identification>`);
    }
    lines.push('  <part-list>');
    for (const p of model.parts || []) {
      lines.push(`    <score-part id="${sfXmlAttrEscape(p.id)}"><part-name>${sfXmlEscape(p.name)}</part-name></score-part>`);
    }
    lines.push('  </part-list>');
  }

  for (const part of model.parts || []) {
    lines.push(`  <part id="${sfXmlAttrEscape(part.id)}">`);
    let emittedDiv = null;

    const bars = part.measures || [];
    let movedEntries = null;   // clefs at the end of a bar, left for the next bar to announce

    for (let mi = 0; mi < bars.length; mi++) {
      const m = bars[mi];
      let newClefs = sfNewClefs(m, bars[mi - 1], movedEntries);
      movedEntries = new Set(mi + 1 < bars.length ? sfTrailingClefEntries(m).map(t => t.entry) : []);
      let mAttrStr = ` number="${sfXmlAttrEscape(m.number)}"`;
      if (m.implicit) mAttrStr += ' implicit="yes"';
      if (m.attrs) {
        for (const k of Object.keys(m.attrs)) {
          if (k === 'number' || k === 'implicit') continue;
          mAttrStr += ` ${k}="${sfXmlAttrEscape(m.attrs[k])}"`;
        }
      }
      lines.push(`    <measure${mAttrStr}>`);

      const needDiv = emittedDiv === null || m.divisions !== emittedDiv;
      let attrsEmitted = false;
      const slotAt = m.entries.findIndex(e => e.isAttributesSlot);
      const hasSlot = slotAt >= 0;
      // Settings written partway through the bar are too late for the clef it opens with.
      if (hasSlot && newClefs.length && m.entries.slice(0, slotAt).some(e => e.kind !== 'other')) {
        lines.push(`      <attributes>${newClefs.map(c => sfClefXml(c, m.clefs.length > 1)).join('')}</attributes>`);
        newClefs = [];
      }
      if (!hasSlot) {
        const aXml = sfBuildAttributesXml(m, needDiv, newClefs, bars[mi - 1]);
        if (aXml) lines.push('      ' + aXml);
        emittedDiv = m.divisions;
        attrsEmitted = true;
      }

      for (const e of m.entries) {
        if (e.isAttributesSlot) {
          if (!attrsEmitted) {
            const aXml = sfBuildAttributesXml(m, needDiv, newClefs, bars[mi - 1]);
            if (aXml) lines.push('      ' + aXml);
            emittedDiv = m.divisions;
            attrsEmitted = true;
          }
        } else if (e.kind === 'note' || e.kind === 'rest') {
          lines.push('      ' + sfSerializeNoteEntry(e, part));
        } else if (e.kind === 'backup') {
          if (e.durationDivs > 0) {
            lines.push(`      <backup><duration>${e.durationDivs}</duration></backup>`);
          }
        } else if (e.kind === 'forward') {
          const v = e.voice ? `<voice>${sfXmlEscape(e.voice)}</voice>` : '';
          const st = e.staff ? `<staff>${e.staff}</staff>` : '';
          const mark = e.isGap ? `<level>${SF_TEACHER_GAP}</level>` : '';
          lines.push(`      <forward><duration>${e.durationDivs}</duration>${mark}${v}${st}</forward>`);
        } else if (e.rawXml && !movedEntries.has(e)) {
          lines.push('      ' + e.rawXml);
        }
      }

      lines.push('    </measure>');
    }
    lines.push('  </part>');
  }

  lines.push('</score-partwise>');
  return lines.join('\n') + '\n';
}

function sfExportMxl(model) {
  const xmlStr = sfExportMusicXml(model);
  const containerXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<container>',
    '  <rootfiles>',
    '    <rootfile full-path="score.musicxml" media-type="application/vnd.recordare.musicxml+xml"/>',
    '  </rootfiles>',
    '</container>',
    ''
  ].join('\n');

  return sfZipBuildStored([
    { name: 'META-INF/container.xml', data: sfUtf8Encode(containerXml) },
    { name: 'score.musicxml', data: sfUtf8Encode(xmlStr) }
  ]);
}

// ---------- Playback Score Bridge (matches web/score.js spParse / spPerformance)
function sfDetectModesFallback(M, E) {
  let i = 0;
  while (i < M.length) {
    let j = i;
    while (j + 1 < M.length && M[j + 1].fifths === M[i].fifths) j++;
    const fileMode = M[i].modeGiven ? M[i].mode : null;
    let mode = fileMode;
    if (!mode) {
      const maj = (((M[i].fifths || 0) * 7) % 12 + 12) % 12;
      const min = (maj + 9) % 12;
      const lt = (min + 11) % 12;
      const ev = E.filter(e => e.m >= i && e.m <= j);
      const w = new Array(12).fill(0);
      let tot = 0;
      for (const e of ev) { w[((e.midi % 12) + 12) % 12] += e.dur; tot += e.dur; }
      const lowAt = q => {
        const at = ev.filter(e => Math.abs(e.q - q) < 1e-6);
        return at.length ? ((Math.min(...at.map(e => e.midi)) % 12) + 12) % 12 : -1;
      };
      const q0 = ev.length ? Math.min(...ev.map(e => e.q)) : 0;
      const q1 = ev.length ? Math.max(...ev.map(e => e.q)) : 0;
      let score = 0;
      if (tot && w[lt] / tot > 0.015) score += 2;
      if (w[min] > w[maj]) score += 1; else score -= 1;
      const f = lowAt(q0), l = lowAt(q1);
      if (f === min) score += 1; if (f === maj) score -= 1;
      if (l === min) score += 1.5; if (l === maj) score -= 1.5;
      mode = score >= 2 ? 'minor' : 'major';
    }
    for (let k = i; k <= j; k++) M[k].mode = mode;
    i = j + 1;
  }
}

function _sfOrdinal(n) {
  const v = Math.round(Number(n) || 0);
  if (v === 1) return '1st';
  if (v === 2) return '2nd';
  if (v === 3) return '3rd';
  return v + 'th';
}

function sfParsePlaybackDirection(text) {
  const s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  if (!s) return null;

  const out = {};
  const ord = (tok) => {
    const k = String(tok || '').toLowerCase();
    const map = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6 };
    if (map[k]) return map[k];
    const m = k.match(/^(\d{1,2})(?:st|nd|rd|th)$/);
    const n = m ? Number(m[1]) : 0;
    return n >= 1 && n <= 12 ? n : 0;
  };

  // Repeat counts: "repeat 4 times", "play 4 times", "sing 4 times", "4 times", "repeat 4x", "(4x)", "4x", "4×"
  const repM = s.match(/(?:^|[^\w])(?:(?:repeat|play|sing)\s+)?(\d{1,2})\s*(?:x|×|times)(?=$|[^\w])/i);
  if (repM) {
    const n = Number(repM[1]);
    if (n >= 2 && n <= 12) out.repeatTimes = n;
  }

  // Per-pass voice rules (specific ordinal/list rules checked BEFORE reset phrases)
  const oPat = '(?:1st|first|2nd|second|3rd|third|4th|fourth|5th|fifth|6th|sixth|\\d{1,2}(?:st|nd|rd|th))';
  let m;
  if (/\btacet\s+(?:1st|first)\s*(?:&|and|,)\s*(?:2nd|second)(?:\s+times?)?(?=$|[^\w])/i.test(s)) {
    out.fromPass = 3;
  } else if (/\btacet\s+(?:1st|first)(?:\s+time)?(?=$|[^\w])/i.test(s)) {
    out.fromPass = 2;
  } else if ((m = s.match(new RegExp(`(?:^|[^\\w])(?:from\\s+)?(${oPat})\\s+time\\s*(?:\\+|on\\b|onwards?\\b)`, 'i'))) && ord(m[1]) >= 2) {
    out.fromPass = ord(m[1]);
  } else if ((m = s.match(new RegExp(`\\bfrom\\s+(${oPat})(?:\\s+time)?\\b`, 'i'))) && ord(m[1]) >= 2) {
    out.fromPass = ord(m[1]);
  } else if ((m = s.match(new RegExp(`\\b(${oPat})\\s+time\\s*[:,-]?\\s*all(?:\\s+voices)?\\b`, 'i'))) && ord(m[1]) >= 2) {
    out.fromPass = ord(m[1]);
  } else if ((m = s.match(new RegExp(`\\ball(?:\\s+voices)?\\s+(?:on\\s+(?:the\\s+)?)?(${oPat})(?:\\s+time)?\\b`, 'i'))) && ord(m[1]) >= 2) {
    out.fromPass = ord(m[1]);
  } else if ((m = s.match(/(?:^|[^\w])(?:(?:play|sing)\s+)?(?:on\s+(?:pass(?:es)?\s+)?|pass(?:es)?\s+)(\d{1,2}(?:\s*(?:,|&|and)\s*\d{1,2})+)(?=$|[^\w])/i))) {
    const nums = Array.from(new Set(m[1].split(/\s*(?:,|&|and)\s*/i).map(Number).filter(n => n >= 1 && n <= 12))).sort((a, b) => a - b);
    if (nums.length) out.passes = nums;
  } else if (/\b(?:time|times|pass|passes|play|sing)\b/i.test(s) && (m = s.match(new RegExp(`\\b(${oPat}(?:\\s*(?:,|&|and)\\s*${oPat})+)\\b`, 'i')))) {
    const nums = Array.from(new Set(m[1].split(/\s*(?:,|&|and)\s*/i).map(ord).filter(n => n >= 1 && n <= 12))).sort((a, b) => a - b);
    if (nums.length >= 2) out.passes = nums;
  } else if ((m = s.match(new RegExp(`\\b(${oPat})\\s+time\\s+only\\b`, 'i'))) && ord(m[1]) >= 1) {
    out.passes = [ord(m[1])];
  } else if (/\bon\s+(?:the\s+)?repeat\b/i.test(s)) {
    out.passes = [2];
  } else if (/\b(?:all\s+voices|both\s+times|every\s+time|all\s+times|tutti)\b/i.test(s)) {
    out.resetPasses = true;
  }

  return Object.keys(out).length ? out : null;
}

function sfBuildPassRules(measures, partPassCues) {
  const nM = measures.length;
  const spans = [];
  let start = 0;
  for (let i = 0; i < nM; i++) {
    const m = measures[i];
    if (m.repFwd) start = i;
    if (m.repBack >= 2) {
      spans.push([start, i]);
      start = i + 1;
    } else if (m.ending && !(measures[i + 1] && measures[i + 1].ending) && spans.length && spans[spans.length - 1][1] >= start - 1) {
      start = i + 1;
    }
  }
  return (partPassCues || []).map((cues) => {
    const eff = new Array(nM).fill(null);
    if (!cues) return eff;
    for (const [s, e] of spans) {
      let active = null;
      for (let mi = s; mi <= e; mi++) {
        const cue = cues[mi];
        if (cue) {
          if (cue.resetPasses) active = null;
          else if (cue.passes) active = { passes: cue.passes.slice() };
          else if (cue.fromPass) active = { fromPass: cue.fromPass };
        }
        eff[mi] = active;
      }
    }
    return eff;
  });
}

function _sfPassAllowed(passRules, part, w, pass) {
  const rule = passRules && passRules[part] && passRules[part][w];
  if (!rule) return true;
  if (Array.isArray(rule.passes)) return rule.passes.includes(pass);
  if (rule.fromPass) return pass >= rule.fromPass;
  return true;
}

function sfUnrollPasses(M) {
  const out = [];
  let i = 0, start = 0, pass = 1, guard = 0;
  const done = new Set();
  while (i < M.length && guard++ < 20000) {
    const m = M[i];
    if (m.repFwd && i !== start) { start = i; pass = 1; }
    const plays = !m.ending || m.ending.includes(pass);
    if (plays) out.push({ w: i, pass });
    if (m.repBack >= 2 && !done.has(i)) {
      if (pass < m.repBack) { pass++; i = start; continue; }
      done.add(i);
      start = i + 1;
      if (!M[i + 1]?.ending) pass = 1;
    } else if (m.ending && !M[i + 1]?.ending) {
      start = i + 1;
      pass = 1;
    }
    i++;
  }
  return out;
}

function sfUnrollFallback(M) {
  return sfUnrollPasses(M).map(x => x.w);
}

function sfPerformanceFallback(sc) {
  const M = sc.measures;
  const order = sfUnrollPasses(M);
  const passRules = sc.passRules || [];
  const byM = M.map(() => []);
  for (const e of sc.events) (byM[e.m] || (byM[e.m] = [])).push(e);
  const byMSpoken = M.map(() => []);
  for (const se of sc.spokenEvents || []) (byMSpoken[se.m] || (byMSpoken[se.m] = [])).push(se);
  const perf = [], pevents = [], pspokenEvents = [], pbeats = [], ptempos = [];
  let q = 0;
  order.forEach(({ w, pass }, k) => {
    const m = M[w];
    const off = q - m.start;
    perf.push({ w, start: q, len: m.len, pass });
    for (const e of byM[w] || []) {
      if (!_sfPassAllowed(passRules, e.part, w, pass)) continue;
      pevents.push(Object.assign({}, e, { q: e.q + off, pm: k }));
    }
    for (const se of byMSpoken[w] || []) {
      if (!_sfPassAllowed(passRules, se.part, w, pass)) continue;
      pspokenEvents.push(Object.assign({}, se, { q: se.q + off, pm: k }));
    }
    for (const b of sc.beats) {
      if (b.q >= m.start - 1e-9 && b.q < m.start + m.len - 1e-9) pbeats.push(Object.assign({}, b, { q: b.q + off }));
    }
    for (const t of sc.tempos) {
      if (t.q >= m.start - 1e-9 && t.q < m.start + m.len - 1e-9) ptempos.push(Object.assign({}, t, { q: t.q + off }));
    }
    q += m.len;
  });
  if (!ptempos.length || ptempos[0].q > 0) ptempos.unshift({ q: 0, bpm: (sc.tempos[0] && sc.tempos[0].bpm) || 100 });
  Object.assign(sc, {
    perf,
    pevents,
    pspokenEvents,
    pbeats,
    ptempos,
    ptotal: q,
    hasRepeats: order.length !== M.length || order.some(({ w }, k) => w !== k)
  });
}

function sfModelToPlaybackScore(model) {
  const parts = (model.parts || []).map((p, i) => ({
    id: p.id || ('P' + (i + 1)),
    name: p.name || ('Part ' + (i + 1))
  }));
  const staves = (model.parts || []).map(p => p.staves || 1);
  const measures = [];
  const events = [];
  const spokenEvents = [];
  const tempos = [];
  const measureRepeatTimes = {};
  const partPassCues = parts.map(() => []);

  const measureMaxAll = [];
  for (const p of model.parts || []) {
    (p.measures || []).forEach((m, mi) => {
      let mx = measureMaxAll[mi] || 0;
      for (const e of m.entries || []) {
        if (e.isGrace) continue;
        if (e.kind !== 'note' && e.kind !== 'rest' && e.kind !== 'forward') continue;
        const endQ = (e.onsetQ || 0) + (e.durationQ || 0);
        if (endQ > mx) mx = endQ;
      }
      measureMaxAll[mi] = mx;
    });
  }

  (model.parts || []).forEach((part, pi) => {
    let q = 0;
    let ending = null;
    const open = {};
    const openSpoken = {};

    (part.measures || []).forEach((m, mi) => {
      const mStart = (pi === 0 || !measures[mi]) ? q : measures[mi].start;
      let maxPos = 0;

      if (pi === 0 && m.tempos && m.tempos.length) {
        for (const t of m.tempos) {
          if (t.bpm > 0) tempos.push({ q: mStart + t.onsetQ, bpm: t.bpm });
        }
      }

      for (const e of m.entries || []) {
        if (e.kind === 'other' && e.tag === 'direction') {
          const cue = sfParsePlaybackDirection(sfGetDirectionText(e));
          if (cue) {
            if (pi === 0 && cue.repeatTimes >= 2) measureRepeatTimes[mi] = cue.repeatTimes;
            if (cue.passes || cue.fromPass || cue.resetPasses) {
              partPassCues[pi][mi] = cue.resetPasses
                ? { resetPasses: true }
                : (cue.passes ? { passes: cue.passes.slice() } : { fromPass: cue.fromPass });
            }
          }
          continue;
        }
        if (e.kind === 'forward') {
          maxPos = Math.max(maxPos, e.onsetQ + e.durationQ);
          continue;
        }
        if (e.kind !== 'note' && e.kind !== 'rest') continue;
        if (e.isGrace) continue;
        const endQ = e.onsetQ + e.durationQ;
        if (endQ > maxPos) maxPos = endQ;

        if (e.isRest || e.isCue) continue;
        if (e.spoken) {
          const voice = e.voice || '1';
          const staff = e.staff || 1;
          const at = mStart + e.onsetQ;
          const ties = e.ties || [];
          const sk = `${voice}:${staff}`;
          const prevSp = openSpoken[sk];
          if (ties.includes('stop') && prevSp && Math.abs(prevSp.q + prevSp.dur - at) < 1e-3) {
            prevSp.dur += e.durationQ;
            if (!ties.includes('start')) delete openSpoken[sk];
            continue;
          }
          if (e.isChord && spokenEvents.some(se => se.part === pi && se.voice === voice && se.staff === staff && Math.abs(se.q - at) < 1e-3)) {
            continue;
          }
          const se = {
            part: pi,
            voice,
            staff,
            q: at,
            dur: e.durationQ,
            m: mi,
            noteId: e.id
          };
          spokenEvents.push(se);
          if (ties.includes('start')) openSpoken[sk] = se;
          else delete openSpoken[sk];
          continue;
        }
        if (e.soundingMidi === null || e.soundingMidi === undefined) continue;
        const midi = Math.round(e.soundingMidi);
        const at = mStart + e.onsetQ;
        const ties = e.ties || [];
        const prev = open[midi];
        if (ties.includes('stop') && prev && Math.abs(prev.q + prev.dur - at) < 1e-3) {
          prev.dur += e.durationQ;
          if (!ties.includes('start')) delete open[midi];
          continue;
        }
        const ev = {
          part: pi,
          voice: e.voice || '1',
          midi,
          q: at,
          dur: e.durationQ,
          m: mi,
          noteId: e.id
        };
        events.push(ev);
        if (ties.includes('start')) open[midi] = ev;
        else delete open[midi];
      }

      if (pi === 0) {
        const beats = (m.time && m.time.beats) || 4;
        const bt = (m.time && m.time.beatType) || 4;
        const nominal = beats * 4 / bt;
        // A scan may recognize a volta or repeat on only one of the staves.
        const roadmaps = model.parts.map(p => p.measures?.[mi]?.repeats).filter(Boolean);
        const bracket = roadmaps.find(rp => rp.ending?.length);
        const rp = {
          fwd: roadmaps.some(r => r.fwd),
          back: Math.max(0, ...roadmaps.map(r => r.back || 0)),
          ending: bracket?.ending,
          endClose: roadmaps.some(r => r.endClose)
        };
        if (m._endingExplicit && !rp.ending) ending = null;
        if (rp.ending) ending = rp.ending;
        let repBack = rp.back || 0;
        if (repBack >= 2 && measureRepeatTimes[mi] >= 2) repBack = measureRepeatTimes[mi];
        const p0Max = maxPos;
        const allMax = measureMaxAll[mi] || 0;
        const effLen = Math.max(p0Max, Math.min(allMax, nominal));
        measures[mi] = {
          start: mStart,
          len: effLen > 1e-6 ? effLen : nominal,
          num: m.number || String(mi + 1),
          beats,
          bt,
          fifths: (m.key && m.key.fifths) || 0,
          mode: (m.key && m.key.mode) || 'major',
          modeGiven: !!(m.key && m.key.modeGiven),
          repFwd: !!rp.fwd,
          repBack,
          ending: rp.ending || ending
        };
        if (rp.endClose) ending = null;
      }
      q = mStart + (measures[mi] ? measures[mi].len : maxPos);
    });
  });

  events.sort((a, b) => a.q - b.q);
  spokenEvents.sort((a, b) => a.q - b.q);

  const lines = [];
  parts.forEach((p, pi) => {
    const acc = staves[pi] > 1 || /accomp|organ|guitar|harp|synth|celest|bass guitar|drum/i.test(p.name);
    const evs = events.filter(e => e.part === pi);
    const spks = spokenEvents.filter(e => e.part === pi);
    const allEvs = evs.concat(spks);
    const counts = {};
    allEvs.forEach(e => { counts[e.voice] = (counts[e.voice] || 0) + 1; });
    const vs = Object.keys(counts).filter(v => counts[v] > allEvs.length * 0.1).sort();
    if (!acc && vs.length >= 2) {
      const names = p.name.split(/\s*(?:\/|&|,|\band\b)\s*/i).filter(Boolean);
      vs.forEach((v, k) => lines.push({
        part: pi,
        voice: v,
        acc: false,
        name: names.length === vs.length ? names[k] : `${p.name} ${k === 0 ? 'upper' : k === vs.length - 1 ? 'lower' : k + 1}`
      }));
      allEvs.forEach(e => {
        const k = vs.indexOf(e.voice);
        e.line = lines.length - vs.length + (k < 0 ? 0 : k);
      });
    } else {
      lines.push({ part: pi, voice: null, acc, name: p.name });
      allEvs.forEach(e => { e.line = lines.length - 1; });
    }
  });
  parts.forEach((p, pi) => { p.acc = lines.some(l => l.part === pi && l.acc); });

  if (!tempos.length || tempos[0].q > 0) {
    tempos.unshift({ q: 0, bpm: (tempos[0] && tempos[0].bpm) || 100 });
  }

  const beatList = [];
  for (const m of measures) {
    const compound = m.bt === 8 && m.beats % 3 === 0 && m.beats > 3;
    const bu = compound ? 1.5 : 4 / m.bt;
    for (let k = 0, x = m.start; x < m.start + m.len - 1e-6; k++, x += bu) {
      beatList.push({ q: x, accent: k === 0 });
    }
  }
  const total = measures.length ? measures[measures.length - 1].start + measures[measures.length - 1].len : 0;

  if (typeof spDetectModes === 'function') spDetectModes(measures, events);
  else sfDetectModesFallback(measures, events);

  const passRules = sfBuildPassRules(measures, partPassCues);
  const sc = { parts, lines, measures, events, spokenEvents, tempos, beats: beatList, total, passRules };
  if (typeof spPerformance === 'function') spPerformance(sc);
  else sfPerformanceFallback(sc);

  return sc;
}

// ---------- Lookup & Deep Clone
function sfFindEntry(model, noteId) {
  if (!model || !noteId) return null;
  const parts = model.parts || [];
  for (let pi = 0; pi < parts.length; pi++) {
    const part = parts[pi];
    const measures = part.measures || [];
    for (let mi = 0; mi < measures.length; mi++) {
      const measure = measures[mi];
      const entries = measure.entries || [];
      for (let ei = 0; ei < entries.length; ei++) {
        if (entries[ei].id === noteId) {
          return { part, measure, entry: entries[ei], partIndex: pi, measureIndex: mi, entryIndex: ei };
        }
      }
    }
  }
  return null;
}

function sfCloneModel(model) {
  return JSON.parse(JSON.stringify(model));
}

// ---------- Correction-Only Edit Mutations
function sfPriorActiveAlter(measure, entryIndex, staff, step, octave) {
  const fifths = (measure.key && measure.key.fifths) || 0;
  let active = sfKeyAlterForStep(fifths, step);
  for (let i = 0; i < entryIndex; i++) {
    const e = measure.entries[i];
    if (e.kind === 'note' && !e.isRest && e.staff === staff && e.step === step && e.octave === octave) {
      active = e.alter || 0;
    }
  }
  return active;
}

function sfStripBeams(extraXml) {
  if (!extraXml) return '';
  return extraXml.replace(/<beam\b[^>]*>[\s\S]*?<\/beam>/g, '').replace(/<beam\b[^>]*\/>/g, '');
}

const _SF_BEAM_LEVELS = { eighth: 1, '16th': 2, '32nd': 3, '64th': 4 };

function _sfBeamState(entry) {
  const m = /<beam\b[^>]*\bnumber="1"[^>]*>\s*(begin|continue|end)\s*<\/beam>/i.exec(String((entry && entry.extraXml) || ''));
  return m ? m[1].toLowerCase() : null;
}

// Beam tags for each note of one group, including the short stubs a lone 16th gets.
function _sfBeamTags(levels) {
  return levels.map((level, i) => {
    let xml = '';
    for (let n = 1; n <= level; n++) {
      const left = i > 0 && levels[i - 1] >= n;
      const right = i < levels.length - 1 && levels[i + 1] >= n;
      const state = left && right ? 'continue' : right ? 'begin' : left ? 'end' : (i > 0 ? 'backward hook' : 'forward hook');
      xml += `<beam number="${n}">${state}</beam>`;
    }
    return xml;
  });
}

// A changed, added or removed note leaves its old neighbors holding half a beam, which draws
// a beam across notes that also have flags. Redo the beams for the beats it touches, one group
// per beat, and leave the rest of the bar as printed.
function sfRebeamAround(measure, entry) {
  if (!measure || !entry) return;
  const voice = String(entry.voice || '1');
  const staff = entry.staff || 1;
  const leads = measure.entries.filter(e => (e.kind === 'note' || e.kind === 'rest') && !e.isChord && !e.isGrace &&
    !e.isCue && String(e.voice || '1') === voice && (e.staff || 1) === staff);
  const at = leads.findIndex(e => e === entry || (entry.isChord && Math.abs((e.onsetQ || 0) - (entry.onsetQ || 0)) < 1e-6));
  if (at < 0) return;
  const beats = (measure.time && measure.time.beats) || 4;
  const beatType = (measure.time && measure.time.beatType) || 4;
  const beatQ = beatType >= 8 && beats % 3 === 0 ? 12 / beatType : 1;
  const beatOf = e => Math.floor((e.onsetQ || 0) / beatQ + 1e-6);

  let from = at;
  let to = at;
  for (let grew = true; grew;) {
    grew = false;
    const before = leads[from - 1];
    const after = leads[to + 1];
    if (before && (beatOf(before) === beatOf(leads[from]) || ['begin', 'continue'].includes(_sfBeamState(before)))) {
      from--;
      grew = true;
    }
    if (after && (beatOf(after) === beatOf(leads[to]) || ['continue', 'end'].includes(_sfBeamState(after)))) {
      to++;
      grew = true;
    }
  }

  let group = [];
  const flush = () => {
    if (group.length > 1) {
      const tags = _sfBeamTags(group.map(e => _SF_BEAM_LEVELS[e.type]));
      group.forEach((e, i) => {
        const xml = e.extraXml || '';
        const pos = xml.search(/<(?:notations|lyric)\b/i);
        e.extraXml = pos >= 0 ? xml.slice(0, pos) + tags[i] + xml.slice(pos) : xml + tags[i];
      });
    }
    group = [];
  };
  for (const e of leads.slice(from, to + 1)) {
    for (const g of sfCollectChordGroup(measure, measure.entries.indexOf(e))) g.extraXml = sfStripBeams(g.extraXml);
    const beamable = e.kind === 'note' && !e.isRest && _SF_BEAM_LEVELS[e.type];
    if (group.length && (!beamable || beatOf(group[0]) !== beatOf(e))) flush();
    if (beamable) group.push(e);
  }
  flush();
}

function sfStripRestIncompatibleXml(extraXml) {
  if (!extraXml) return '';
  return sfStripBeams(extraXml)
    .replace(/<stem\b[^>]*>[\s\S]*?<\/stem>/g, '')
    .replace(/<stem\b[^>]*\/>/g, '')
    .replace(/<notehead\b[^>]*>[\s\S]*?<\/notehead>/g, '')
    .replace(/<tied\b[^>]*\/>/g, '');
}

function sfSpellMidi(targetMidi, fifths, preferFlat) {
  const pc = ((targetMidi % 12) + 12) % 12;
  const oct = Math.floor(targetMidi / 12) - 1;
  // 1. Prefer a spelling already diatonic to the key signature
  for (const step of SF_STEPS) {
    const ka = sfKeyAlterForStep(fifths, step);
    const candidateMidi = (oct + 1) * 12 + SF_PC[step] + ka;
    if (candidateMidi === targetMidi) {
      return { step, octave: oct, alter: ka };
    }
    // Check octave boundary (B# / Cb)
    if (candidateMidi + 12 === targetMidi) return { step, octave: oct + 1, alter: ka };
    if (candidateMidi - 12 === targetMidi) return { step, octave: oct - 1, alter: ka };
  }
  // 2. Natural pitch class if exact match
  for (const step of SF_STEPS) {
    if (SF_PC[step] === pc) {
      return { step, octave: oct, alter: 0 };
    }
  }
  // 3. Chromatic pitch: respect flat vs sharp key or motion direction
  const useFlat = fifths < 0 ? true : (fifths > 0 ? false : !!preferFlat);
  const sharpMap = { 1: ['C', 1], 3: ['D', 1], 6: ['F', 1], 8: ['G', 1], 10: ['A', 1] };
  const flatMap = { 1: ['D', -1], 3: ['E', -1], 6: ['G', -1], 8: ['A', -1], 10: ['B', -1] };
  const pair = (useFlat ? flatMap : sharpMap)[pc];
  return { step: pair[0], octave: oct, alter: pair[1] };
}

function sfSameWrittenPitch(a, b) {
  if (!a || !b || a.isRest || b.isRest) return false;
  return a.step === b.step &&
    a.octave === b.octave &&
    (Number(a.alter) || 0) === (Number(b.alter) || 0);
}

function sfRemoveTieType(entry, tieType) {
  if (!entry) return;
  if (Array.isArray(entry.ties)) {
    entry.ties = entry.ties.filter(t => t !== tieType);
  } else {
    entry.ties = [];
  }
  entry.extraXml = sfSyncNotationsTied(entry.extraXml, entry.ties);
}

function sfAddTieType(entry, tieType) {
  if (!entry) return;
  if (!Array.isArray(entry.ties)) entry.ties = [];
  if (!entry.ties.includes(tieType)) entry.ties.push(tieType);
  entry.extraXml = sfSyncNotationsTied(entry.extraXml, entry.ties);
}

function sfFindPrevTiePartner(model, found) {
  if (!found || !found.entry) return null;
  const { part, measureIndex, entryIndex, entry } = found;
  const voice = entry.voice || '1';
  const staff = entry.staff || 1;
  const curOnsetQ = entry.onsetQ;
  const minMi = Math.max(0, measureIndex - 1);

  const searchMeasure = (mi, matchVoice) => {
    const m = part.measures[mi];
    if (!m) return { found: null, blocked: false, onsetQ: null };
    const startEi = (mi === measureIndex) ? entryIndex - 1 : m.entries.length - 1;
    let targetOnsetQ = null;

    for (let ei = startEi; ei >= 0; ei--) {
      const e = m.entries[ei];
      if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace) continue;
      if ((e.staff || 1) !== staff) continue;
      if (matchVoice && (e.voice || '1') !== voice) continue;
      if (mi === measureIndex && Math.abs(e.onsetQ - curOnsetQ) < 1e-6) continue;
      if (e.kind === 'rest' || e.isRest) {
        if (matchVoice) return { found: null, blocked: true, onsetQ: e.onsetQ };
        continue;
      }
      if (targetOnsetQ === null) targetOnsetQ = e.onsetQ;
      else if (Math.abs(e.onsetQ - targetOnsetQ) > 1e-6) return { found: null, blocked: true, onsetQ: targetOnsetQ };
      if (sfSameWrittenPitch(e, entry) && Array.isArray(e.ties) && e.ties.includes('start')) {
        return { found: e, blocked: true, onsetQ: targetOnsetQ };
      }
    }
    return { found: null, blocked: targetOnsetQ !== null, onsetQ: targetOnsetQ };
  };

  for (let mi = measureIndex; mi >= minMi; mi--) {
    const sameV = searchMeasure(mi, true);
    const sameS = searchMeasure(mi, false);
    if (mi < measureIndex && sameS.onsetQ !== null && (sameV.onsetQ === null || sameS.onsetQ > sameV.onsetQ + 1e-6)) {
      if (sameS.found) return sameS.found;
      if (sameS.blocked) return null;
    }
    if (sameV.found) return sameV.found;
    if (sameV.blocked) return null;
    if (sameS.found) return sameS.found;
    if (sameS.blocked) return null;
  }
  return null;
}

function sfCanTiePrev(model, noteId) {
  const found = sfFindEntry(model, noteId);
  if (!found) return { canTie: false, isTied: false, prevId: null };
  const { part, measureIndex, entryIndex, entry } = found;
  if (entry.kind !== 'note' || entry.isRest || entry.isGrace || !entry.step || !isFinite(entry.octave)) {
    return { canTie: false, isTied: false, prevId: null };
  }
  const isTied = Array.isArray(entry.ties) && entry.ties.includes('stop');
  const voice = entry.voice || '1';
  const staff = entry.staff || 1;
  const curOnsetQ = entry.onsetQ;
  const minMi = Math.max(0, measureIndex - 1);

  const searchMeasure = (mi, matchVoice) => {
    const m = part.measures[mi];
    if (!m) return { hit: null, blocked: false, onsetQ: null };
    const startEi = (mi === measureIndex) ? entryIndex - 1 : m.entries.length - 1;
    let targetOnsetQ = null;

    for (let ei = startEi; ei >= 0; ei--) {
      const e = m.entries[ei];
      if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace) continue;
      if ((e.staff || 1) !== staff) continue;
      if (matchVoice && (e.voice || '1') !== voice) continue;
      if (mi === measureIndex && Math.abs(e.onsetQ - curOnsetQ) < 1e-6) continue;
      if (e.kind === 'rest' || e.isRest) {
        if (matchVoice) return { hit: null, blocked: true, onsetQ: e.onsetQ };
        continue;
      }
      if (targetOnsetQ === null) targetOnsetQ = e.onsetQ;
      else if (Math.abs(e.onsetQ - targetOnsetQ) > 1e-6) return { hit: null, blocked: true, onsetQ: targetOnsetQ };
      if (sfSameWrittenPitch(e, entry)) {
        return { hit: { canTie: true, isTied, prevId: e.id }, blocked: true, onsetQ: targetOnsetQ };
      }
    }
    return { hit: null, blocked: targetOnsetQ !== null, onsetQ: targetOnsetQ };
  };

  for (let mi = measureIndex; mi >= minMi; mi--) {
    const sameV = searchMeasure(mi, true);
    const sameS = searchMeasure(mi, false);
    if (mi < measureIndex && sameS.onsetQ !== null && (sameV.onsetQ === null || sameS.onsetQ > sameV.onsetQ + 1e-6)) {
      if (sameS.hit) return sameS.hit;
      if (sameS.blocked) return { canTie: false, isTied, prevId: null };
    }
    if (sameV.hit) return sameV.hit;
    if (sameV.blocked) return { canTie: false, isTied, prevId: null };
    if (sameS.hit) return sameS.hit;
    if (sameS.blocked) return { canTie: false, isTied, prevId: null };
  }
  return { canTie: false, isTied, prevId: null };
}

function sfCanTieNext(model, noteId) {
  const found = sfFindEntry(model, noteId);
  if (!found) return { canTie: false, isTied: false, nextId: null };
  const { part, measureIndex, entryIndex, entry } = found;
  if (entry.kind !== 'note' || entry.isRest || entry.isGrace || !entry.step || !isFinite(entry.octave)) {
    return { canTie: false, isTied: false, nextId: null };
  }
  const isTied = Array.isArray(entry.ties) && entry.ties.includes('start');
  const voice = entry.voice || '1';
  const staff = entry.staff || 1;
  const curOnsetQ = entry.onsetQ;
  const maxMi = Math.min(part.measures.length - 1, measureIndex + 1);

  const searchMeasure = (mi, matchVoice) => {
    const m = part.measures[mi];
    if (!m) return { hit: null, blocked: false };
    const startEi = (mi === measureIndex) ? entryIndex + 1 : 0;
    let targetOnsetQ = null;

    for (let ei = startEi; ei < m.entries.length; ei++) {
      const e = m.entries[ei];
      if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace) continue;
      if ((e.staff || 1) !== staff) continue;
      if (matchVoice && (e.voice || '1') !== voice) continue;
      if (mi === measureIndex && Math.abs(e.onsetQ - curOnsetQ) < 1e-6) continue;
      if (e.kind === 'rest' || e.isRest) {
        if (matchVoice) return { hit: null, blocked: true };
        continue;
      }
      if (targetOnsetQ === null) targetOnsetQ = e.onsetQ;
      else if (Math.abs(e.onsetQ - targetOnsetQ) > 1e-6) {
        return { hit: null, blocked: true };
      }
      if (sfSameWrittenPitch(entry, e)) {
        return { hit: { canTie: true, isTied, nextId: e.id }, blocked: true };
      }
    }
    return { hit: null, blocked: targetOnsetQ !== null };
  };

  for (let mi = measureIndex; mi <= maxMi; mi++) {
    const sameV = searchMeasure(mi, true);
    if (sameV.hit) return sameV.hit;
    if (sameV.blocked) return { canTie: false, isTied, nextId: null };
    const sameS = searchMeasure(mi, false);
    if (sameS.hit) return sameS.hit;
    if (sameS.blocked) return { canTie: false, isTied, nextId: null };
  }
  return { canTie: false, isTied, nextId: null };
}

function sfToggleTie(model, noteId) {
  const found = sfFindEntry(model, noteId);
  if (!found) return { ok: false, changed: false, tied: false, entry: null, nextEntry: null };
  const { entry } = found;
  if (entry.kind !== 'note' || entry.isRest || entry.isGrace || !entry.step || !isFinite(entry.octave)) {
    return { ok: false, changed: false, tied: false, entry: null, nextEntry: null };
  }

  const info = sfCanTieNext(model, noteId);
  const nextFound = info.nextId ? sfFindEntry(model, info.nextId) : null;
  const nextEntry = nextFound ? nextFound.entry : null;

  if (Array.isArray(entry.ties) && entry.ties.includes('start')) {
    sfRemoveTieType(entry, 'start');
    if (nextEntry) sfRemoveTieType(nextEntry, 'stop');
    return { ok: true, changed: true, tied: false, entry, nextEntry };
  }

  if (info.canTie && nextEntry) {
    sfAddTieType(entry, 'start');
    sfAddTieType(nextEntry, 'stop');
    return { ok: true, changed: true, tied: true, entry, nextEntry };
  }

  // Fallback when user clicked the second note of a tie pair: untie or tie backward
  if (Array.isArray(entry.ties) && entry.ties.includes('stop')) {
    const prevEntry = sfFindPrevTiePartner(model, found);
    sfRemoveTieType(entry, 'stop');
    if (prevEntry) sfRemoveTieType(prevEntry, 'start');
    return { ok: true, changed: true, tied: false, entry: prevEntry || entry, nextEntry: prevEntry ? entry : null };
  }

  const prevInfo = sfCanTiePrev(model, noteId);
  const prevFound = prevInfo.prevId ? sfFindEntry(model, prevInfo.prevId) : null;
  const prevEntry = prevFound ? prevFound.entry : null;
  if (prevInfo.canTie && prevEntry) {
    sfAddTieType(prevEntry, 'start');
    sfAddTieType(entry, 'stop');
    return { ok: true, changed: true, tied: true, entry: prevEntry, nextEntry: entry };
  }

  return { ok: false, changed: false, tied: false, entry, nextEntry: null };
}

function sfRemoveTie(model, startNoteId) {
  const found = sfFindEntry(model, startNoteId);
  if (!found) return { ok: false, changed: false, entry: null, nextEntry: null };
  const { entry } = found;
  if (entry.kind !== 'note' || entry.isRest) {
    return { ok: false, changed: false, entry: null, nextEntry: null };
  }

  const ties = Array.isArray(entry.ties) ? entry.ties : [];
  if (ties.includes('start')) {
    const info = sfCanTieNext(model, startNoteId);
    const nextFound = info.nextId ? sfFindEntry(model, info.nextId) : null;
    const nextEntry = nextFound ? nextFound.entry : null;
    sfRemoveTieType(entry, 'start');
    if (nextEntry) sfRemoveTieType(nextEntry, 'stop');
    return { ok: true, changed: true, entry, nextEntry };
  }

  if (ties.includes('stop')) {
    const prevEntry = sfFindPrevTiePartner(model, found);
    sfRemoveTieType(entry, 'stop');
    if (prevEntry) sfRemoveTieType(prevEntry, 'start');
    return { ok: true, changed: true, entry: prevEntry || entry, nextEntry: prevEntry ? entry : null };
  }

  return { ok: true, changed: false, entry, nextEntry: null };
}

function sfSnapshotTiePartners(model, found) {
  const entry = found && found.entry;
  if (!entry || entry.kind !== 'note' || entry.isRest) return { nextPartner: null, prevPartner: null };
  const nextInfo = (Array.isArray(entry.ties) && entry.ties.includes('start'))
    ? sfCanTieNext(model, entry.id)
    : null;
  const nextPartner = (nextInfo && nextInfo.nextId) ? sfFindEntry(model, nextInfo.nextId).entry : null;
  const prevPartner = (Array.isArray(entry.ties) && entry.ties.includes('stop'))
    ? sfFindPrevTiePartner(model, found)
    : null;
  return { nextPartner, prevPartner };
}

function sfBreakInvalidTiesAfterPitchChange(entry, partners) {
  if (partners.nextPartner && !sfSameWrittenPitch(entry, partners.nextPartner)) {
    sfRemoveTieType(entry, 'start');
    sfRemoveTieType(partners.nextPartner, 'stop');
  }
  if (partners.prevPartner && !sfSameWrittenPitch(partners.prevPartner, entry)) {
    sfRemoveTieType(entry, 'stop');
    sfRemoveTieType(partners.prevPartner, 'start');
  }
}

function sfEditPitchDiatonic(model, noteId, deltaSteps) {
  const found = sfFindEntry(model, noteId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { part, measure, entry, entryIndex } = found;
  if (entry.kind !== 'note' || entry.isRest || !entry.step || !isFinite(entry.octave)) {
    return { ok: false, changed: false, entry: null };
  }
  const delta = Math.trunc(Number(deltaSteps) || 0);
  if (delta === 0) return { ok: true, changed: false, entry };

  const curIdx = entry.octave * 7 + SF_STEPS.indexOf(entry.step);
  const minIdx = 0 * 7 + 0;  // C0
  const maxIdx = 9 * 7 + 4;  // G9
  const nextIdx = Math.max(minIdx, Math.min(maxIdx, curIdx + delta));
  if (nextIdx === curIdx) return { ok: true, changed: false, entry };

  const partners = sfSnapshotTiePartners(model, found);
  const newOctave = Math.floor(nextIdx / 7);
  const newStep = SF_STEPS[((nextIdx % 7) + 7) % 7];
  const fifths = (measure.key && measure.key.fifths) || 0;
  const newAlter = sfKeyAlterForStep(fifths, newStep);
  const priorAlter = sfPriorActiveAlter(measure, entryIndex, entry.staff, newStep, newOctave);

  entry.step = newStep;
  entry.octave = newOctave;
  entry.alter = newAlter;
  entry.accidental = (newAlter !== priorAlter) ? sfAlterToAccidental(newAlter) : null;
  entry.midi = sfPitchToMidi(entry.step, entry.octave, entry.alter);
  const tr = measure.activeTranspose || part.transpose;
  entry.soundingMidi = entry.midi !== null ? entry.midi + sfTransposeSemis(tr) : null;
  sfBreakInvalidTiesAfterPitchChange(entry, partners);

  return { ok: true, changed: true, entry };
}

function sfEditPitchSemitone(model, noteId, deltaSemis) {
  const found = sfFindEntry(model, noteId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { part, measure, entry, entryIndex } = found;
  if (entry.kind !== 'note' || entry.isRest || entry.midi === null || entry.midi === undefined) {
    return { ok: false, changed: false, entry: null };
  }
  const delta = Math.trunc(Number(deltaSemis) || 0);
  if (delta === 0) return { ok: true, changed: false, entry };

  const targetMidi = Math.max(12, Math.min(127, entry.midi + delta));
  if (targetMidi === entry.midi) return { ok: true, changed: false, entry };

  const partners = sfSnapshotTiePartners(model, found);
  const fifths = (measure.key && measure.key.fifths) || 0;
  const spelled = sfSpellMidi(targetMidi, fifths, delta < 0);
  const priorAlter = sfPriorActiveAlter(measure, entryIndex, entry.staff, spelled.step, spelled.octave);

  entry.step = spelled.step;
  entry.octave = spelled.octave;
  entry.alter = spelled.alter;
  entry.accidental = (spelled.alter !== priorAlter) ? sfAlterToAccidental(spelled.alter) : null;
  entry.midi = targetMidi;
  const tr = measure.activeTranspose || part.transpose;
  entry.soundingMidi = targetMidi + sfTransposeSemis(tr);
  sfBreakInvalidTiesAfterPitchChange(entry, partners);

  return { ok: true, changed: true, entry };
}

function sfInferBaseTypeFromQ(durationQ, dots) {
  const baseQ = dots > 0 ? durationQ / 1.5 : durationQ;
  let bestType = 'quarter';
  let bestDiff = Infinity;
  for (const t of Object.keys(SF_TYPE_TO_Q)) {
    const diff = Math.abs(SF_TYPE_TO_Q[t] - baseQ);
    if (diff < bestDiff) { bestDiff = diff; bestType = t; }
  }
  return bestType;
}

function sfCollectChordGroup(measure, entryIndex) {
  const entry = measure.entries[entryIndex];
  if (!entry || (entry.kind !== 'note' && entry.kind !== 'rest')) return [];
  // Find chord base index
  let baseIdx = entryIndex;
  if (entry.isChord) {
    for (let i = entryIndex - 1; i >= 0; i--) {
      const prev = measure.entries[i];
      if ((prev.kind === 'note' || prev.kind === 'rest') && prev.voice === entry.voice && !prev.isGrace) {
        baseIdx = i;
        if (!prev.isChord) break;
      }
    }
  }
  const group = [measure.entries[baseIdx]];
  for (let i = baseIdx + 1; i < measure.entries.length; i++) {
    const nxt = measure.entries[i];
    if (nxt.kind === 'note' && nxt.voice === entry.voice && !nxt.isGrace) {
      if (nxt.isChord) group.push(nxt);
      else break;
    } else if (nxt.kind === 'rest' && nxt.voice === entry.voice) {
      break;
    } else if (nxt.kind === 'backup' || nxt.kind === 'forward') {
      break;
    }
  }
  return group;
}

function sfEditDuration(model, noteId, baseType, dotted) {
  const found = sfFindEntry(model, noteId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { measure, entry, entryIndex } = found;
  if ((entry.kind !== 'note' && entry.kind !== 'rest') || entry.isGrace) {
    return { ok: false, changed: false, entry: null };
  }
  const baseQ = SF_TYPE_TO_Q[baseType];
  if (!baseQ) return { ok: false, changed: false, entry: null };

  const dots = dotted ? 1 : 0;
  const newQ = baseQ * (dots ? 1.5 : 1);
  const den = (SF_TYPE_TO_DEN[baseType] || 1) * (dots ? 2 : 1);

  // Rescale measure divisions cleanly if newQ * measure.divisions is not an integer
  const rawDivs = newQ * measure.divisions;
  if (Math.abs(rawDivs - Math.round(rawDivs)) > 1e-6) {
    const nextDivs = sfLcm(measure.divisions, den);
    const scale = nextDivs / measure.divisions;
    measure.divisions = nextDivs;
    for (const e of measure.entries) {
      if (e.kind === 'note' || e.kind === 'rest' || e.kind === 'backup' || e.kind === 'forward') {
        e.durationDivs = Math.round((e.durationDivs || 0) * scale);
        if (e.kind === 'backup' && typeof e.targetDivs === 'number' && isFinite(e.targetDivs)) {
          e.targetDivs = Math.round(e.targetDivs * scale);
        }
      }
    }
  }

  const newDurationDivs = Math.round(newQ * measure.divisions);
  const group = sfCollectChordGroup(measure, entryIndex);
  let changed = false;
  for (const g of group) {
    if (g.durationDivs !== newDurationDivs || g.type !== baseType || g.dots !== dots || g.measureRest) {
      changed = true;
    }
    g.durationDivs = newDurationDivs;
    g.durationQ = newQ;
    g.type = baseType;
    g.dots = dots;
    g.measureRest = false;
    g.timeModification = null;
    g.extraXml = sfStripBeams(g.extraXml);
  }

  sfRecalcMeasureOnsets(measure);
  if (changed) sfRebeamAround(measure, entry);
  return { ok: true, changed, entry };
}

function sfToggleDot(model, noteId) {
  const found = sfFindEntry(model, noteId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { entry } = found;
  if ((entry.kind !== 'note' && entry.kind !== 'rest') || entry.isGrace) {
    return { ok: false, changed: false, entry: null };
  }
  const baseType = entry.type || sfInferBaseTypeFromQ(entry.durationQ, entry.dots);
  const nextDotted = !(entry.dots > 0);
  return sfEditDuration(model, noteId, baseType, nextDotted);
}

function _sfTransferChordHeadProps(oldHead, newHead, chordGroup) {
  newHead.isChord = false;
  const tmCopy = oldHead.timeModification ? { ...oldHead.timeModification } : null;
  for (const g of chordGroup) {
    if (!g || g === oldHead) continue;
    if (oldHead.durationDivs != null) g.durationDivs = oldHead.durationDivs;
    if (oldHead.durationQ != null) g.durationQ = oldHead.durationQ;
    if (oldHead.type != null) g.type = oldHead.type;
    if (oldHead.dots != null) g.dots = oldHead.dots;
    g.timeModification = tmCopy ? { ...tmCopy } : null;
    if (oldHead.onsetQ != null) g.onsetQ = oldHead.onsetQ;
  }
  const oldXml = String(oldHead.extraXml || '');
  const tupletTags = oldXml.match(/<tuplet\b[^>]*\/>|<tuplet\b[^>]*>[\s\S]*?<\/tuplet>/g) || [];
  let newXml = String(newHead.extraXml || '');
  const beamTags = oldXml.match(/<beam\b[^>]*>[\s\S]*?<\/beam>/g) || [];
  if (beamTags.length && !/<beam\b/i.test(newXml)) {
    const beamStr = beamTags.join('');
    const insertBefore = newXml.search(/<(?:notations|tied|slur|lyric)\b/i);
    newXml = insertBefore >= 0
      ? newXml.slice(0, insertBefore) + beamStr + newXml.slice(insertBefore)
      : beamStr + newXml;
  }
  if (tupletTags.length) {
    newXml = newXml.replace(/<tuplet\b[^>]*\/>|<tuplet\b[^>]*>[\s\S]*?<\/tuplet>/g, '').replace(/<notations>\s*<\/notations>/g, '');
    const joined = tupletTags.join('');
    if (/<notations\b[^>]*\/>/.test(newXml)) newXml = newXml.replace(/<notations(\b[^>]*)?\/>/, `<notations$1>${joined}</notations>`);
    else if (/<\/notations>/.test(newXml)) newXml = newXml.replace(/<\/notations>/, `${joined}</notations>`);
    else newXml += `<notations>${joined}</notations>`;
  }
  newHead.extraXml = newXml;
  if (Array.isArray(oldHead.lyrics) && oldHead.lyrics.length && !(Array.isArray(newHead.lyrics) && newHead.lyrics.length)) {
    newHead.lyrics = oldHead.lyrics.map(l => ({ ...l }));
  }
}

function sfDeleteOrMakeRest(model, noteId, mode) {
  const found = sfFindEntry(model, noteId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { measure, entry, entryIndex } = found;
  if (entry.kind !== 'note' && entry.kind !== 'rest') {
    return { ok: false, changed: false, entry: null };
  }
  const action = mode === 'delete' || mode === 'gap' ? mode : 'rest';

  if (action === 'rest') {
    if (entry.isRest && entry.kind === 'rest') {
      return { ok: true, changed: false, entry };
    }
    // Check if part of a multi-note chord
    const group = sfCollectChordGroup(measure, entryIndex);
    if (group.length > 1) {
      // Removing a single tone from a chord keeps remaining chord tones valid
      return sfDeleteOrMakeRest(model, noteId, 'delete');
    }
    const partners = sfSnapshotTiePartners(model, found);
    if (partners.nextPartner) sfRemoveTieType(partners.nextPartner, 'stop');
    if (partners.prevPartner) sfRemoveTieType(partners.prevPartner, 'start');
    entry.kind = 'rest';
    entry.isRest = true;
    entry.isChord = false;
    entry.step = null;
    entry.octave = null;
    entry.alter = null;
    entry.accidental = null;
    entry.midi = null;
    entry.soundingMidi = null;
    entry.ties = [];
    entry.lyrics = [];
    entry.extraXml = sfStripRestIncompatibleXml(entry.extraXml);
    sfRecalcMeasureOnsets(measure);
    sfRebeamAround(measure, entry);
    return { ok: true, changed: true, entry };
  }

  const loneNote = !entry.isGrace && !entry.isChord && sfCollectChordGroup(measure, entryIndex).length === 1;
  const leaveGap = action === 'gap' && !entry.isGrace && entry.durationDivs > 0 &&
    sfCollectChordGroup(measure, entryIndex).length === 1;
  // Delete note/rest; if deleting base note of a chord, promote the next chord tone
  // and preserve rhythmic/tuplet/beam/lyric metadata on the surviving chord stack.
  const partners = sfSnapshotTiePartners(model, found);
  if (partners.nextPartner) sfRemoveTieType(partners.nextPartner, 'stop');
  if (partners.prevPartner) sfRemoveTieType(partners.prevPartner, 'start');
  if (!entry.isChord) {
    const chordGroup = sfCollectChordGroup(measure, entryIndex);
    for (let i = entryIndex + 1; i < measure.entries.length; i++) {
      const nxt = measure.entries[i];
      if (nxt.kind === 'backup' || nxt.kind === 'forward') break;
      if ((nxt.kind === 'note' || nxt.kind === 'rest') && nxt.voice === entry.voice && !nxt.isGrace) {
        if (nxt.isChord) _sfTransferChordHeadProps(entry, nxt, chordGroup);
        break;
      }
    }
  }
  if (leaveGap) {
    measure.entries[entryIndex] = sfMakeEntry({
      id: entry.id, kind: 'forward', partIndex: entry.partIndex, measureIndex: entry.measureIndex,
      voice: entry.voice || '1', staff: entry.staff || 1, durationDivs: entry.durationDivs,
      isGap: true
    });
  } else {
    measure.entries.splice(entryIndex, 1);
  }
  sfRecalcMeasureOnsets(measure);
  if (loneNote) {
    const sameVoice = e => e.kind === 'note' && !e.isGrace && !e.isChord &&
      (e.voice || '1') === (entry.voice || '1') && (e.staff || 1) === (entry.staff || 1);
    sfRebeamAround(measure, measure.entries.slice(0, entryIndex).reverse().find(sameVoice));
    sfRebeamAround(measure, measure.entries.slice(entryIndex).find(sameVoice));
  }
  return { ok: true, changed: true, entry: null };
}

function sfToggleAccidental(model, noteId, targetAcc) {
  const found = sfFindEntry(model, noteId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { part, measure, entry } = found;
  if (entry.kind !== 'note' || entry.isRest || !entry.step || !isFinite(entry.octave)) {
    return { ok: false, changed: false, entry: null };
  }

  let acc = targetAcc || 'cycle';
  if (acc === 'cycle') {
    const order = ['none', 'sharp', 'flat', 'natural'];
    const cur = entry.accidental || 'none';
    const idx = order.indexOf(cur);
    acc = order[(idx + 1) % order.length];
  }

  const fifths = (measure.key && measure.key.fifths) || 0;
  let newAlter;
  let newAccidental;
  if (acc === 'none') {
    newAlter = sfKeyAlterForStep(fifths, entry.step);
    newAccidental = null;
  } else if (SF_ACC_TO_ALTER[acc] !== undefined) {
    newAlter = SF_ACC_TO_ALTER[acc];
    newAccidental = acc;
  } else {
    return { ok: false, changed: false, entry: null };
  }

  const partners = sfSnapshotTiePartners(model, found);
  const changed = (entry.alter !== newAlter) || (entry.accidental !== newAccidental);
  entry.alter = newAlter;
  entry.accidental = newAccidental;
  entry.midi = sfPitchToMidi(entry.step, entry.octave, entry.alter);
  const tr = measure.activeTranspose || part.transpose;
  entry.soundingMidi = entry.midi !== null ? entry.midi + sfTransposeSemis(tr) : null;
  if (changed) sfBreakInvalidTiesAfterPitchChange(entry, partners);

  return { ok: true, changed, entry };
}

// ---------- Undo / Redo Session Stack
class SfHistory {
  constructor(initialModel, maxSteps) {
    this.maxSteps = (typeof maxSteps === 'number' && maxSteps > 0) ? Math.floor(maxSteps) : 100;
    this._stack = [{ label: 'Initial', model: sfCloneModel(initialModel) }];
    this._index = 0;
  }

  push(label, nextModel) {
    this._stack.length = this._index + 1;
    this._stack.push({ label: String(label || 'Edit'), model: sfCloneModel(nextModel) });
    while (this._stack.length > this.maxSteps + 1) {
      this._stack.shift();
    }
    this._index = this._stack.length - 1;
    return this.current();
  }

  canUndo() {
    return this._index > 0;
  }

  canRedo() {
    return this._index < this._stack.length - 1;
  }

  undo() {
    if (!this.canUndo()) return null;
    this._index--;
    return this.current();
  }

  redo() {
    if (!this.canRedo()) return null;
    this._index++;
    return this.current();
  }

  current() {
    return sfCloneModel(this._stack[this._index].model);
  }

  undoLabel() {
    return this.canUndo() ? this._stack[this._index].label : null;
  }

  redoLabel() {
    return this.canRedo() ? this._stack[this._index + 1].label : null;
  }

  get length() {
    return this._stack.length;
  }

  get stack() {
    return this._stack;
  }

  get index() {
    return this._index;
  }
}

// ---------- OSMD Tap-to-Model Mapper
function sfExtractOsmdMidiCandidates(sourceNote) {
  if (!sourceNote) return [];
  const p = sourceNote.Pitch || sourceNote.pitch || null;
  if (p) {
    if (p.step && isFinite(p.octave)) {
      const m = sfPitchToMidi(String(p.step).toUpperCase(), Number(p.octave), Number(p.alter) || 0);
      return m !== null ? [m] : [];
    }
    if (isFinite(p.midi)) return [Math.round(Number(p.midi))];
    if (isFinite(p.halfTone)) {
      const ht = Math.round(Number(p.halfTone));
      // OSMD Pitch.halfTone uses octXmlDiff=3 -> MIDI = halfTone + 12; also allow direct MIDI mocks
      return [ht + 12, ht];
    }
    if (isFinite(p.FundamentalNote) && isFinite(p.Octave)) {
      const m = (Number(p.Octave) + 4) * 12 + Number(p.FundamentalNote) + (Number(p.AccidentalHalfTones) || 0);
      return [Math.round(m)];
    }
  }
  if (isFinite(sourceNote.midi)) return [Math.round(Number(sourceNote.midi))];
  if (isFinite(sourceNote.halfTone)) {
    const ht = Math.round(Number(sourceNote.halfTone));
    return [ht + 12, ht];
  }
  return [];
}

function sfResolvePartIndex(model, gm, gmIdx, instruments) {
  if (instruments && instruments.length && gm && gm.ParentStaff && gm.ParentStaff.ParentInstrument) {
    const idx = instruments.indexOf(gm.ParentStaff.ParentInstrument);
    if (idx >= 0 && idx < model.parts.length) return idx;
  }
  if (gm && typeof gm.partIndex === 'number' && gm.partIndex >= 0 && gm.partIndex < model.parts.length) {
    return gm.partIndex;
  }
  const instId = gm && gm.ParentStaff && gm.ParentStaff.ParentInstrument && gm.ParentStaff.ParentInstrument.IdString;
  if (instId) {
    const idx = model.parts.findIndex(p => p.id === instId);
    if (idx >= 0) return idx;
  }
  // Fall back to staff-count offset across parts
  let staffCursor = 0;
  for (let pi = 0; pi < model.parts.length; pi++) {
    const st = model.parts[pi].staves || 1;
    if (gmIdx >= staffCursor && gmIdx < staffCursor + st) return pi;
    staffCursor += st;
  }
  return 0;
}

function sfResolveClefForStaff(part, measureIndex, staff) {
  const measures = (part && part.measures) || [];
  const targetStaff = staff || 1;
  for (let mi = measureIndex; mi >= 0; mi--) {
    const m = measures[mi];
    if (!m || !Array.isArray(m.clefs) || !m.clefs.length) continue;
    const hit = m.clefs.find(c => (c.staff || c.number || 1) === targetStaff);
    if (hit) return hit;
  }
  if ((part && part.staves > 1) && targetStaff === 2) {
    return { number: 2, sign: 'F', line: 4, octaveChange: 0 };
  }
  return { number: targetStaff, sign: 'G', line: 2, octaveChange: 0 };
}

function sfDefaultPitchForRest(part, measureIndex, entryIndex, voice, staff) {
  const measures = (part && part.measures) || [];
  const targetStaff = staff || 1;
  for (let mi = measureIndex; mi >= 0; mi--) {
    const m = measures[mi];
    if (!m) continue;
    const startEi = (mi === measureIndex) ? entryIndex - 1 : m.entries.length - 1;
    for (let ei = startEi; ei >= 0; ei--) {
      const e = m.entries[ei];
      if (e.kind === 'note' && !e.isRest && !e.isGrace &&
          (e.staff || 1) === targetStaff && (e.voice || '1') === voice &&
          e.step && isFinite(e.octave)) {
        return { step: e.step, octave: e.octave };
      }
    }
  }
  const clef = sfResolveClefForStaff(part, measureIndex, targetStaff);
  if (clef.sign === 'F') return { step: 'D', octave: 3 };
  if (clef.sign === 'C' && clef.line === 4) return { step: 'A', octave: 3 };
  if (clef.sign === 'C') return { step: 'C', octave: 4 };
  return { step: 'B', octave: 4 };
}

function sfRestToNote(model, entryId, pitchOpts) {
  const found = sfFindEntry(model, entryId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { part, measure, entry, measureIndex, entryIndex } = found;
  if (entry.kind !== 'rest' || !entry.isRest || entry.isGrace) {
    return { ok: false, changed: false, entry: null };
  }
  const fifths = (measure.key && measure.key.fifths) || 0;
  const def = sfDefaultPitchForRest(part, measureIndex, entryIndex, entry.voice || '1', entry.staff || 1);
  const step = (pitchOpts && pitchOpts.step) ? String(pitchOpts.step).toUpperCase() : def.step;
  if (SF_STEPS.indexOf(step) < 0) return { ok: false, changed: false, entry: null };
  const octave = (pitchOpts && isFinite(pitchOpts.octave)) ? Math.trunc(Number(pitchOpts.octave)) : def.octave;
  const alter = (pitchOpts && pitchOpts.alter != null && isFinite(pitchOpts.alter))
    ? Math.trunc(Number(pitchOpts.alter))
    : sfKeyAlterForStep(fifths, step);
  const priorAlter = sfPriorActiveAlter(measure, entryIndex, entry.staff, step, octave);

  entry.kind = 'note';
  entry.isRest = false;
  entry.measureRest = false;
  entry.step = step;
  entry.octave = octave;
  entry.alter = alter;
  entry.accidental = (alter !== priorAlter) ? sfAlterToAccidental(alter) : null;
  entry.midi = sfPitchToMidi(step, octave, alter);
  const tr = measure.activeTranspose || part.transpose;
  entry.soundingMidi = entry.midi !== null ? entry.midi + sfTransposeSemis(tr) : null;
  entry.ties = [];
  if (!entry.type) {
    entry.type = sfInferBaseTypeFromQ(entry.durationQ || 1, entry.dots || 0);
  }
  return { ok: true, changed: true, entry };
}

function sfSetPitchLetter(model, entryId, letter) {
  const L = String(letter || '').toUpperCase();
  if (SF_STEPS.indexOf(L) < 0) return { ok: false, changed: false, entry: null };
  const found = sfFindEntry(model, entryId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { part, measure, entry, measureIndex, entryIndex } = found;
  if ((entry.kind !== 'note' && entry.kind !== 'rest') || entry.isGrace) {
    return { ok: false, changed: false, entry: null };
  }

  const fifths = (measure.key && measure.key.fifths) || 0;
  const newAlter = sfKeyAlterForStep(fifths, L);
  let refMidi;
  let refOctave;
  if (entry.isRest) {
    const def = sfDefaultPitchForRest(part, measureIndex, entryIndex, entry.voice || '1', entry.staff || 1);
    refMidi = sfPitchToMidi(def.step, def.octave, 0);
    refOctave = def.octave;
  } else {
    refMidi = entry.midi != null ? entry.midi : sfPitchToMidi(entry.step, entry.octave, entry.alter || 0);
    refOctave = isFinite(entry.octave) ? entry.octave : 4;
  }

  let bestOct = refOctave;
  let bestDist = Infinity;
  for (let oct = 0; oct <= 8; oct++) {
    const cand = sfPitchToMidi(L, oct, newAlter);
    const dist = Math.abs(cand - refMidi);
    if (dist < bestDist || (dist === bestDist && oct === refOctave)) {
      bestDist = dist;
      bestOct = oct;
    }
  }

  if (entry.isRest) {
    return sfRestToNote(model, entryId, { step: L, octave: bestOct, alter: newAlter });
  }

  const partners = sfSnapshotTiePartners(model, found);
  const changed = entry.step !== L || entry.octave !== bestOct || (entry.alter || 0) !== newAlter;
  const priorAlter = sfPriorActiveAlter(measure, entryIndex, entry.staff, L, bestOct);
  entry.step = L;
  entry.octave = bestOct;
  entry.alter = newAlter;
  entry.accidental = (newAlter !== priorAlter) ? sfAlterToAccidental(newAlter) : null;
  entry.midi = sfPitchToMidi(L, bestOct, newAlter);
  const tr = measure.activeTranspose || part.transpose;
  entry.soundingMidi = entry.midi !== null ? entry.midi + sfTransposeSemis(tr) : null;
  if (changed) sfBreakInvalidTiesAfterPitchChange(entry, partners);
  return { ok: true, changed, entry };
}

function sfEditPitchOctave(model, entryId, deltaOctaves) {
  const found = sfFindEntry(model, entryId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { part, measure, entry } = found;
  if (entry.kind !== 'note' || entry.isRest || !entry.step || !isFinite(entry.octave)) {
    return { ok: false, changed: false, entry: null };
  }
  const d = Math.trunc(Number(deltaOctaves) || 0);
  if (d === 0) return { ok: true, changed: false, entry };

  const newOct = entry.octave + d;
  const newMidi = sfPitchToMidi(entry.step, newOct, entry.alter || 0);
  if (newMidi === null || newMidi < 21 || newMidi > 108) {
    return { ok: true, changed: false, entry };
  }

  const partners = sfSnapshotTiePartners(model, found);
  entry.octave = newOct;
  entry.midi = newMidi;
  const tr = measure.activeTranspose || part.transpose;
  entry.soundingMidi = newMidi + sfTransposeSemis(tr);
  sfBreakInvalidTiesAfterPitchChange(entry, partners);
  return { ok: true, changed: true, entry };
}

const SF_ENHARMONIC_MAP = {
  'C:1':  { step: 'D', alter: -1, octDelta: 0 },
  'D:-1': { step: 'C', alter: 1,  octDelta: 0 },
  'D:1':  { step: 'E', alter: -1, octDelta: 0 },
  'E:-1': { step: 'D', alter: 1,  octDelta: 0 },
  'F:1':  { step: 'G', alter: -1, octDelta: 0 },
  'G:-1': { step: 'F', alter: 1,  octDelta: 0 },
  'G:1':  { step: 'A', alter: -1, octDelta: 0 },
  'A:-1': { step: 'G', alter: 1,  octDelta: 0 },
  'A:1':  { step: 'B', alter: -1, octDelta: 0 },
  'B:-1': { step: 'A', alter: 1,  octDelta: 0 },
  'E:1':  { step: 'F', alter: 0,  octDelta: 0 },
  'F:0':  { step: 'E', alter: 1,  octDelta: 0 },
  'B:1':  { step: 'C', alter: 0,  octDelta: 1 },
  'C:0':  { step: 'B', alter: 1,  octDelta: -1 },
  'C:-1': { step: 'B', alter: 0,  octDelta: -1 },
  'B:0':  { step: 'C', alter: -1, octDelta: 1 },
  'F:-1': { step: 'E', alter: 0,  octDelta: 0 },
  'E:0':  { step: 'F', alter: -1, octDelta: 0 }
};

function sfRespellEnharmonic(model, entryId) {
  const found = sfFindEntry(model, entryId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { part, measure, entry, entryIndex } = found;
  if (entry.kind !== 'note' || entry.isRest || !entry.step || !isFinite(entry.octave)) {
    return { ok: false, changed: false, entry: null };
  }
  const key = `${entry.step}:${Number(entry.alter) || 0}`;
  const target = SF_ENHARMONIC_MAP[key];
  if (!target) return { ok: true, changed: false, entry };

  const partners = sfSnapshotTiePartners(model, found);
  const newOct = entry.octave + target.octDelta;
  const priorAlter = sfPriorActiveAlter(measure, entryIndex, entry.staff, target.step, newOct);
  entry.step = target.step;
  entry.octave = newOct;
  entry.alter = target.alter;
  entry.accidental = (target.alter !== priorAlter) ? sfAlterToAccidental(target.alter) : null;
  entry.midi = sfPitchToMidi(entry.step, entry.octave, entry.alter);
  const tr = measure.activeTranspose || part.transpose;
  entry.soundingMidi = entry.midi !== null ? entry.midi + sfTransposeSemis(tr) : null;
  sfBreakInvalidTiesAfterPitchChange(entry, partners);
  return { ok: true, changed: true, entry };
}

function sfNextEntryId(partIndex, measureIndex, measure) {
  let maxN = 0;
  const prefix = `p${partIndex}_m${measureIndex}_e`;
  for (const e of measure.entries || []) {
    if (e.id && e.id.startsWith(prefix)) {
      const n = parseInt(e.id.slice(prefix.length), 10);
      if (isFinite(n) && n >= maxN) maxN = n + 1;
    }
  }
  return prefix + maxN;
}

function _sfScaleDivisions(measure, scale) {
  measure.divisions *= scale;
  for (const e of measure.entries) {
    if (e.kind === 'note' || e.kind === 'rest' || e.kind === 'backup' || e.kind === 'forward') {
      e.durationDivs = Math.round((e.durationDivs || 0) * scale);
      if (e.kind === 'backup' && typeof e.targetDivs === 'number' && isFinite(e.targetDivs)) {
        e.targetDivs = Math.round(e.targetDivs * scale);
      }
    }
  }
}

function sfEnsureDivisionsForDuration(measure, baseType, dots) {
  const baseQ = SF_TYPE_TO_Q[baseType];
  if (!baseQ) return null;
  const newQ = baseQ * (dots ? 1.5 : 1);
  const den = (SF_TYPE_TO_DEN[baseType] || 1) * (dots ? 2 : 1);
  const rawDivs = newQ * measure.divisions;
  if (Math.abs(rawDivs - Math.round(rawDivs)) > 1e-6) {
    _sfScaleDivisions(measure, sfLcm(measure.divisions, den) / measure.divisions);
  }
  return { newQ, durationDivs: Math.round(newQ * measure.divisions) };
}

function sfInsertAfter(model, entryId, kind, opts) {
  const found = sfFindEntry(model, entryId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { part, measure, entry, partIndex, measureIndex, entryIndex } = found;
  if (entry.kind !== 'note' && entry.kind !== 'rest') {
    return { ok: false, changed: false, entry: null };
  }
  const o = opts || {};
  const isRest = kind === 'rest';
  const baseType = o.type || entry.type || sfInferBaseTypeFromQ(entry.durationQ || 1, entry.dots || 0);
  const dots = o.dots != null ? (o.dots ? 1 : 0) : (entry.dots || 0);
  const durInfo = sfEnsureDivisionsForDuration(measure, baseType, dots);
  if (!durInfo) return { ok: false, changed: false, entry: null };

  const voice = entry.voice || '1';
  const staff = entry.staff || 1;
  const beats = (measure.time && measure.time.beats) || 4;
  const bt = (measure.time && measure.time.beatType) || 4;
  const expectedQ = beats * 4 / bt;
  const sameVoiceEntries = measure.entries.filter(e =>
    (e.kind === 'note' || e.kind === 'rest') && !e.isGrace &&
    (e.voice || '1') === voice && (e.staff || 1) === staff
  );
  const isSoleFullRest = entry.isRest && sameVoiceEntries.length === 1 &&
    (entry.measureRest || (entry.durationQ || 0) >= expectedQ - 0.01);

  // If inserting into a blank whole-measure rest, replace it at beat 1 (onsetQ = 0) instead of appending at beat 4
  if (isSoleFullRest) {
    const oldDivs = entry.durationDivs || 0;
    const newDivs = durInfo.durationDivs;
    if (!isRest) {
      const fifths = (measure.key && measure.key.fifths) || 0;
      const def = sfDefaultPitchForRest(part, measureIndex, entryIndex, voice, staff);
      const step = o.step ? String(o.step).toUpperCase() : def.step;
      const octave = isFinite(o.octave) ? Math.trunc(Number(o.octave)) : def.octave;
      const alter = sfKeyAlterForStep(fifths, step);
      return sfPlaceNoteAt(model, {
        partIndex,
        measureIndex,
        staff,
        voice,
        targetEntryId: entry.id,
        step,
        octave,
        alter,
        type: baseType,
        dots
      });
    }
    entry.measureRest = false;
    entry.durationDivs = newDivs;
    entry.durationQ = durInfo.newQ;
    entry.type = baseType;
    entry.dots = dots;
    if (oldDivs > newDivs) {
      const remRests = sfDecomposeRestDivs(oldDivs - newDivs, measure.divisions).map(r => sfMakeEntry({
        kind: 'rest', partIndex, measureIndex, voice, staff,
        durationDivs: r.durationDivs, durationQ: r.durationQ, type: r.type, dots: r.dots
      }));
      measure.entries.splice(entryIndex + 1, 0, ...remRests);
    }
    sfReindexModelParts(model);
    sfRecalcMeasureOnsets(measure);
    return { ok: true, changed: true, entry };
  }

  const id = sfNextEntryId(partIndex, measureIndex, measure);

  // Insert after any chord tones belonging to the target entry
  let insertIdx = entryIndex + 1;
  while (insertIdx < measure.entries.length) {
    const nxt = measure.entries[insertIdx];
    if (nxt.kind === 'note' && nxt.isChord && (nxt.voice || '1') === voice) {
      insertIdx++;
    } else {
      break;
    }
  }

  let step = null, octave = null, alter = null, accidental = null, midi = null, soundingMidi = null;
  if (!isRest) {
    const fifths = (measure.key && measure.key.fifths) || 0;
    const def = (!entry.isRest && entry.step && isFinite(entry.octave))
      ? { step: entry.step, octave: entry.octave }
      : sfDefaultPitchForRest(part, measureIndex, entryIndex, voice, staff);
    step = o.step ? String(o.step).toUpperCase() : def.step;
    octave = isFinite(o.octave) ? Math.trunc(Number(o.octave)) : def.octave;
    alter = sfKeyAlterForStep(fifths, step);
    const priorAlter = sfPriorActiveAlter(measure, insertIdx, staff, step, octave);
    accidental = (alter !== priorAlter) ? sfAlterToAccidental(alter) : null;
    midi = sfPitchToMidi(step, octave, alter);
    const tr = measure.activeTranspose || part.transpose;
    soundingMidi = midi !== null ? midi + sfTransposeSemis(tr) : null;
  }

  const newEntry = sfMakeEntry({
    id,
    kind: isRest ? 'rest' : 'note',
    partIndex,
    measureIndex,
    voice,
    staff,
    isRest,
    step,
    octave,
    alter,
    accidental,
    durationDivs: durInfo.durationDivs,
    durationQ: durInfo.newQ,
    type: baseType,
    dots,
    midi,
    soundingMidi
  });

  measure.entries.splice(insertIdx, 0, newEntry);
  sfRecalcMeasureOnsets(measure);
  return { ok: true, changed: true, entry: newEntry };
}

function sfInsertBefore(model, entryId, kind, opts) {
  const found = sfFindEntry(model, entryId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { part, measure, entry, partIndex, measureIndex, entryIndex } = found;
  if (entry.kind !== 'note' && entry.kind !== 'rest') {
    return { ok: false, changed: false, entry: null };
  }
  const voice = entry.voice || '1';
  const staff = entry.staff || 1;

  // Walk backward to the chord head so inserting before any chord tone never splits the chord
  let insertIdx = entryIndex;
  if (entry.kind === 'note' && entry.isChord) {
    while (insertIdx > 0) {
      const prev = measure.entries[insertIdx - 1];
      if (prev && prev.kind === 'note' && !prev.isRest && (prev.voice || '1') === voice && (prev.staff || 1) === staff) {
        insertIdx--;
        if (!prev.isChord) break;
      } else {
        break;
      }
    }
  }
  const targetEntry = measure.entries[insertIdx] || entry;

  const o = opts || {};
  const isRest = kind === 'rest';
  const baseType = o.type || targetEntry.type || sfInferBaseTypeFromQ(targetEntry.durationQ || 1, targetEntry.dots || 0);
  // Default rests to undotted unless explicitly requested
  const dots = o.dots != null ? (o.dots ? 1 : 0) : (isRest ? 0 : (targetEntry.dots || 0));
  const durInfo = sfEnsureDivisionsForDuration(measure, baseType, dots);
  if (!durInfo) return { ok: false, changed: false, entry: null };

  const beats = (measure.time && measure.time.beats) || 4;
  const bt = (measure.time && measure.time.beatType) || 4;
  const expectedQ = beats * 4 / bt;
  const sameVoiceEntries = measure.entries.filter(e =>
    (e.kind === 'note' || e.kind === 'rest') && !e.isGrace &&
    (e.voice || '1') === voice && (e.staff || 1) === staff
  );
  const isSoleFullRest = targetEntry.isRest && sameVoiceEntries.length === 1 &&
    (targetEntry.measureRest || (targetEntry.durationQ || 0) >= expectedQ - 0.01);

  if (isSoleFullRest) {
    const oldDivs = targetEntry.durationDivs || 0;
    const newDivs = durInfo.durationDivs;
    if (!isRest) {
      const fifths = (measure.key && measure.key.fifths) || 0;
      const def = sfDefaultPitchForRest(part, measureIndex, insertIdx, voice, staff);
      const step = o.step ? String(o.step).toUpperCase() : def.step;
      const octave = isFinite(o.octave) ? Math.trunc(Number(o.octave)) : def.octave;
      const alter = (o.alter != null && isFinite(o.alter)) ? Math.trunc(Number(o.alter)) : sfKeyAlterForStep(fifths, step);
      return sfPlaceNoteAt(model, {
        partIndex,
        measureIndex,
        staff,
        voice,
        targetEntryId: targetEntry.id,
        step,
        octave,
        alter,
        accidental: o.accidental,
        type: baseType,
        dots
      });
    }
    targetEntry.measureRest = false;
    targetEntry.durationDivs = newDivs;
    targetEntry.durationQ = durInfo.newQ;
    targetEntry.type = baseType;
    targetEntry.dots = dots;
    if (oldDivs > newDivs) {
      const remRests = sfDecomposeRestDivs(oldDivs - newDivs, measure.divisions).map(r => sfMakeEntry({
        kind: 'rest', partIndex, measureIndex, voice, staff,
        durationDivs: r.durationDivs, durationQ: r.durationQ, type: r.type, dots: r.dots
      }));
      measure.entries.splice(insertIdx + 1, 0, ...remRests);
    }
    sfReindexModelParts(model);
    sfRecalcMeasureOnsets(measure);
    return { ok: true, changed: true, entry: targetEntry };
  }

  const id = sfNextEntryId(partIndex, measureIndex, measure);
  let step = null, octave = null, alter = null, accidental = null, midi = null, soundingMidi = null;
  if (!isRest) {
    const fifths = (measure.key && measure.key.fifths) || 0;
    const def = (!targetEntry.isRest && targetEntry.step && isFinite(targetEntry.octave))
      ? { step: targetEntry.step, octave: targetEntry.octave }
      : sfDefaultPitchForRest(part, measureIndex, insertIdx, voice, staff);
    step = o.step ? String(o.step).toUpperCase() : def.step;
    octave = isFinite(o.octave) ? Math.trunc(Number(o.octave)) : def.octave;
    alter = (o.alter != null && isFinite(o.alter)) ? Math.trunc(Number(o.alter)) : sfKeyAlterForStep(fifths, step);
    const priorAlter = sfPriorActiveAlter(measure, insertIdx, staff, step, octave);
    accidental = o.accidental !== undefined ? o.accidental : ((alter !== priorAlter) ? sfAlterToAccidental(alter) : null);
    midi = sfPitchToMidi(step, octave, alter);
    const tr = measure.activeTranspose || part.transpose;
    soundingMidi = midi !== null ? midi + sfTransposeSemis(tr) : null;
  }

  const newEntry = sfMakeEntry({
    id,
    kind: isRest ? 'rest' : 'note',
    partIndex,
    measureIndex,
    voice,
    staff,
    isRest,
    step,
    octave,
    alter,
    accidental,
    durationDivs: durInfo.durationDivs,
    durationQ: durInfo.newQ,
    type: baseType,
    dots,
    midi,
    soundingMidi
  });

  measure.entries.splice(insertIdx, 0, newEntry);
  sfRecalcMeasureOnsets(measure);
  return { ok: true, changed: true, entry: newEntry };
}

// ---------- Lyrics, Text Directions & Navigation
function sfParseExtraWrap(extraXml) {
  if (!extraXml || !extraXml.trim()) return [];
  const doc = sfParseXml('<sf-wrap>' + extraXml + '</sf-wrap>');
  return doc.children || [];
}

// Check the note sequence before using its position to address an editable note.
function sfCollectMatchedLyrics(model, submittedXml, matchedXml) {
  const notesIn = xml => sfXmlChildren(sfParseXml(xml), 'part').map(part => ({
    id: part.attrs.id,
    bars: sfXmlChildren(part, 'measure').map(bar => sfXmlChildren(bar, 'note'))
  }));
  const noteSignature = note => sfSerializeXmlNode({
    ...note,
    children: note.children.filter(child => child.tag !== 'lyric' &&
      (child.type !== 'text' || child.text.trim()))
  });
  const submitted = notesIn(submittedXml);
  const matched = notesIn(matchedXml);
  if (submitted.length !== matched.length || submitted.length !== model.parts.length) return null;
  const additions = [];
  for (const [pi, part] of model.parts.entries()) {
    if (submitted[pi].id !== part.id || matched[pi].id !== part.id ||
        submitted[pi].bars.length !== part.measures.length ||
        matched[pi].bars.length !== part.measures.length) return null;
    for (const [mi, bar] of part.measures.entries()) {
      const entries = bar.entries.filter(e => e.kind === 'note' || e.kind === 'rest');
      const before = submitted[pi].bars[mi];
      const after = matched[pi].bars[mi];
      if (entries.length !== before.length || entries.length !== after.length) return null;
      for (const [i, entry] of entries.entries()) {
        if (noteSignature(before[i]) !== noteSignature(after[i])) return null;
        if (entry.kind !== 'note' || entry.isRest || entry.isGrace || entry.isCue || entry.isChord) continue;
        const verses = new Set((entry.lyrics || []).map(lyric => String(lyric.number || '1')));
        for (const element of sfXmlChildren(after[i], 'lyric')) {
          const lyric = sfParseLyricElement(element);
          if (!lyric.text.trim() || verses.has(lyric.number)) continue;
          additions.push({ part, measure: bar, entry, lyric });
          verses.add(lyric.number);
        }
      }
    }
  }
  return additions;
}

function sfMergeMatchedLyrics(model, submittedXml, matchedXml) {
  const additions = sfCollectMatchedLyrics(model, submittedXml, matchedXml);
  if (additions === null) return null;
  for (const { entry, lyric } of additions) (entry.lyrics ||= []).push(lyric);
  return additions.length;
}

function sfLyricSuggestionAnchor({ part, measure, entry }) {
  return JSON.stringify([
    part.id, measure.sourceMeasureIndex, entry.staff, entry.voice,
    entry.kind, entry.onsetQ, entry.durationQ, !!entry.isGrace,
    !!entry.isCue, !!entry.isChord
  ]);
}

function _sfIsLyricNote(e, staff, voice) {
  return !!(e && e.kind === 'note' && !e.isRest && !e.isChord && !e.isGrace && !e.isCue &&
    (e.staff || 1) === staff && (e.voice || '1') === voice);
}

function sfGetNoteLyricInfo(entry, verse) {
  const empty = { text: '', syllabic: null, extend: false, hasHyphen: false, uncertain: false };
  if (!entry || entry.isRest) return empty;
  const v = String(verse || 1);
  if (Array.isArray(entry.lyrics)) {
    const lyr = entry.lyrics.find(l => String(l.number || '1') === v);
    if (!lyr) return empty;
    const syllabic = lyr.syllabic || null;
    return {
      text: lyr.text || '',
      syllabic,
      extend: !!lyr.extend,
      hasHyphen: syllabic === 'begin' || syllabic === 'middle',
      uncertain: !!lyr.uncertain
    };
  }
  if (!entry.extraXml) return empty;
  let children;
  try { children = sfParseExtraWrap(entry.extraXml); } catch { return empty; }
  for (const ch of children) {
    if (ch.type === 'element' && ch.tag === 'lyric' && (ch.attrs.number || '1') === v) {
      const syllabic = sfXmlChildText(ch, 'syllabic') || null;
      return {
        text: sfXmlChildText(ch, 'text') || '',
        syllabic,
        extend: !!sfXmlChild(ch, 'extend'),
        hasHyphen: syllabic === 'begin' || syllabic === 'middle',
        uncertain: ch.attrs['data-uncertain'] === '1'
      };
    }
  }
  return empty;
}

function sfGetNoteLyric(entry, verse) {
  const info = sfGetNoteLyricInfo(entry, verse);
  if (!info.text) return '';
  return info.hasHyphen ? (info.text + '-') : info.text;
}

function sfNormalizeVerseSyllabics(model, partIndex, staff, voice, verse) {
  const part = model && model.parts && model.parts[partIndex];
  if (!part || !Array.isArray(part.measures)) return 0;
  const staffNum = staff || 1;
  const voiceStr = String(voice || '1');
  const v = String(verse || 1);
  let prevHadHyphen = false;
  let changed = 0;

  for (const m of part.measures) {
    if (!m || !Array.isArray(m.entries)) continue;
    for (const e of m.entries) {
      if (!_sfIsLyricNote(e, staffNum, voiceStr)) continue;
      const lyr = Array.isArray(e.lyrics)
        ? e.lyrics.find(l => String(l.number || '1') === v)
        : null;
      if (!lyr || !lyr.text) {
        prevHadHyphen = false;
        continue;
      }
      const continuesAfter = lyr.syllabic === 'begin' || lyr.syllabic === 'middle';
      const target = prevHadHyphen
        ? (continuesAfter ? 'middle' : 'end')
        : (continuesAfter ? 'begin' : 'single');
      if (lyr.syllabic !== target) {
        lyr.syllabic = target;
        changed++;
      }
      prevHadHyphen = continuesAfter;
    }
  }
  return changed;
}

function sfSetNoteLyric(model, entryId, text, opts) {
  const found = sfFindEntry(model, entryId);
  if (!found) return { ok: false, changed: false, entry: null, lyric: '' };
  const { entry, partIndex } = found;
  if (entry.kind !== 'note' || entry.isRest) {
    return { ok: false, changed: false, entry: null, lyric: '' };
  }
  const o = opts || {};
  const vNum = Math.max(1, Math.trunc(Number(o.verse) || 1));
  const v = String(vNum);
  const literal = !!o.literal;
  const rawStr = String(text == null ? '' : text);
  const trimAsciiWs = s => s.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
  const raw = literal ? rawStr : trimAsciiWs(rawStr);
  if (!Array.isArray(entry.lyrics)) entry.lyrics = [];
  const idx = entry.lyrics.findIndex(l => String(l.number || '1') === v);

  const isEmpty = literal ? rawStr === '' : raw === '';
  if (isEmpty) {
    if (idx < 0) return { ok: true, changed: false, entry, lyric: '' };
    entry.lyrics.splice(idx, 1);
    if (!o.skipNormalize) {
      sfNormalizeVerseSyllabics(model, partIndex, entry.staff || 1, entry.voice || '1', vNum);
    }
    return { ok: true, changed: true, entry, lyric: '' };
  }

  const existing = idx >= 0 ? entry.lyrics[idx] : null;
  let hasDash;
  let cleanText;
  if (o.hyphen !== undefined) {
    hasDash = !!o.hyphen;
    cleanText = literal
      ? rawStr
      : (hasDash && raw.length > 1 && raw.endsWith('-') ? trimAsciiWs(raw.slice(0, -1)) : raw);
  } else if (literal) {
    hasDash = false;
    cleanText = rawStr;
  } else {
    hasDash = raw.length > 1 && raw.endsWith('-');
    cleanText = hasDash ? trimAsciiWs(raw.slice(0, -1)) : raw;
  }

  const preserveLegacyMiddle = !!(existing && existing.syllabic === 'middle' &&
    o.hyphen === undefined && o.extend === undefined && hasDash);

  const syllabic = o.syllabic !== undefined
    ? o.syllabic
    : (hasDash ? ((existing && existing.syllabic === 'middle') ? 'middle' : 'begin') : 'single');
  // Apply extend only when not hyphenated (preserve existing extend on legacy middle-syllable edits)
  const extend = preserveLegacyMiddle
    ? !!existing.extend
    : (hasDash
      ? false
      : (o.extend !== undefined ? !!o.extend : (existing ? !!existing.extend : false)));
  const extendType = extend
    ? (o.extendType !== undefined ? o.extendType : (existing ? existing.extendType : null))
    : null;

  let changed = true;
  if (existing) {
    if (existing.text === cleanText && existing.syllabic === syllabic &&
        !!existing.extend === extend && (existing.extendType || null) === (extendType || null) &&
        !existing.uncertain) {
      changed = false;
    }
    existing.text = cleanText;
    existing.syllabic = syllabic;
    existing.extend = extend;
    existing.extendType = extendType;
    existing.uncertain = false;
  } else {
    entry.lyrics.push({
      number: v,
      text: cleanText,
      syllabic,
      extend,
      extendType,
      rawAttrs: { number: v },
      extraXml: ''
    });
  }
  entry.lyrics.sort((a, b) => (Number(a.number) || 1) - (Number(b.number) || 1));

  if (!o.skipNormalize && o.syllabic === undefined && !preserveLegacyMiddle) {
    if (sfNormalizeVerseSyllabics(model, partIndex, entry.staff || 1, entry.voice || '1', vNum) > 0) {
      changed = true;
    }
  }
  return { ok: true, changed, entry, lyric: sfGetNoteLyric(entry, vNum) };
}

function sfGetLyricPlacement(entry, verse) {
  if (!entry || entry.kind !== 'note' || entry.isRest || !Array.isArray(entry.lyrics)) return null;
  const v = String(Math.max(1, Math.trunc(Number(verse) || 1)));
  const lyr = entry.lyrics.find(l => String(l.number || '1') === v);
  if (!lyr) return null;
  return (lyr.rawAttrs && lyr.rawAttrs.placement === 'above') ? 'above' : 'below';
}

function sfSetLyricPlacement(model, entryId, placement, opts) {
  const found = sfFindEntry(model, entryId);
  if (!found || found.entry.kind !== 'note' || found.entry.isRest) {
    return { ok: false, changed: false, entry: null };
  }
  const { entry } = found;
  const v = String(Math.max(1, Math.trunc(Number(opts && opts.verse) || 1)));
  if (!Array.isArray(entry.lyrics)) return { ok: false, changed: false, entry: null };
  const lyr = entry.lyrics.find(l => String(l.number || '1') === v);
  if (!lyr) return { ok: false, changed: false, entry: null };
  const next = placement === 'above' ? 'above' : 'below';
  const cur = (lyr.rawAttrs && lyr.rawAttrs.placement === 'above') ? 'above' : 'below';
  if (cur === next) return { ok: true, changed: false, entry };
  lyr.rawAttrs = Object.assign({}, lyr.rawAttrs || {}, { number: v, placement: next });
  return { ok: true, changed: true, entry };
}

function sfGetAdjacentLyricNoteId(model, entryId, dir) {
  const found = sfFindEntry(model, entryId);
  if (!found) return null;
  const { part, measureIndex, entryIndex, entry } = found;
  const voice = entry.voice || '1';
  const staff = entry.staff || 1;
  const stepDir = dir < 0 ? -1 : 1;

  for (let mi = measureIndex; mi >= 0 && mi < part.measures.length; mi += stepDir) {
    const m = part.measures[mi];
    if (!m || !Array.isArray(m.entries)) continue;
    let ei = (mi === measureIndex)
      ? (entryIndex + stepDir)
      : (stepDir > 0 ? 0 : m.entries.length - 1);
    for (; ei >= 0 && ei < m.entries.length; ei += stepDir) {
      const e = m.entries[ei];
      if (_sfIsLyricNote(e, staff, voice)) return e.id;
    }
  }
  return null;
}

// The next note to type under. null when the part goes quiet and only sings again on another page,
// so typing never leaps ahead. pageOf: the page a bar is on.
function sfGetNearbyLyricNoteId(model, entryId, dir, pageOf) {
  const nextId = sfGetAdjacentLyricNoteId(model, entryId, dir);
  if (!nextId) return null;
  const from = sfFindEntry(model, entryId).measureIndex, to = sfFindEntry(model, nextId).measureIndex;
  return Math.abs(to - from) > 1 && pageOf(to) !== pageOf(from) ? null : nextId;
}

function sfGetAdjacentMeasureLyricNoteId(model, entryId, dir) {
  const found = sfFindEntry(model, entryId);
  if (!found) return null;
  const { part, measureIndex, entry } = found;
  const voice = entry.voice || '1';
  const staff = entry.staff || 1;
  const stepDir = dir < 0 ? -1 : 1;

  for (let mi = measureIndex + stepDir; mi >= 0 && mi < part.measures.length; mi += stepDir) {
    const m = part.measures[mi];
    if (!m || !Array.isArray(m.entries)) continue;
    for (let ei = 0; ei < m.entries.length; ei++) {
      const e = m.entries[ei];
      if (_sfIsLyricNote(e, staff, voice)) return e.id;
    }
  }
  return null;
}

function sfSetLyricMelisma(model, entryId, verse, opts) {
  const found = sfFindEntry(model, entryId);
  if (!found || found.entry.kind !== 'note' || found.entry.isRest) {
    return { ok: false, changed: false, entry: null, extendedEntryId: null };
  }
  const { entry, partIndex } = found;
  const vNum = Math.max(1, Math.trunc(Number(verse) || 1));
  const v = String(vNum);
  const skipNormalize = !!(opts && opts.skipNormalize);

  let changed = false;
  const clearRes = sfSetNoteLyric(model, entryId, '', { verse: vNum, skipNormalize: true });
  if (clearRes.changed) changed = true;

  let extendedEntryId = null;
  let prevId = sfGetAdjacentLyricNoteId(model, entryId, -1);
  while (prevId) {
    const pf = sfFindEntry(model, prevId);
    const lyr = pf && Array.isArray(pf.entry.lyrics)
      ? pf.entry.lyrics.find(l => String(l.number || '1') === v && l.text)
      : null;
    if (lyr) {
      extendedEntryId = prevId;
      // Clear any hyphenation on the extended syllable to honor !hyphen semantics
      if (lyr.syllabic === 'begin' || lyr.syllabic === 'middle') {
        lyr.syllabic = lyr.syllabic === 'middle' ? 'end' : 'single';
        changed = true;
      }
      if (!lyr.extend) {
        lyr.extend = true;
        changed = true;
      }
      break;
    }
    prevId = sfGetAdjacentLyricNoteId(model, prevId, -1);
  }

  if (!skipNormalize) {
    if (sfNormalizeVerseSyllabics(model, partIndex, entry.staff || 1, entry.voice || '1', vNum) > 0) {
      changed = true;
    }
  }
  return { ok: true, changed, entry, extendedEntryId };
}

function sfTokenizePastedLyrics(rawText) {
  const tokens = [];
  const words = String(rawText == null ? '' : rawText).split(/[ \t\r\n]+/);
  for (const w of words) {
    if (!w) continue;
    if (/^_+$/.test(w)) {
      tokens.push({ melisma: true });
      continue;
    }
    const parts = w.split('-');
    for (let i = 0; i < parts.length; i++) {
      let part = parts[i];
      if (!part) continue;
      if (/^_+$/.test(part)) {
        tokens.push({ melisma: true });
        continue;
      }
      const hyphen = i < parts.length - 1;
      let extend = false;
      if (part.endsWith('_')) {
        extend = true;
        part = part.replace(/_+$/, '');
      }
      if (!part) {
        if (extend) tokens.push({ melisma: true });
        continue;
      }
      tokens.push({ text: part, hyphen, extend: hyphen ? false : extend });
    }
  }
  return tokens;
}

function sfPasteLyricsFromNote(model, startEntryId, rawText, verse) {
  const startFound = sfFindEntry(model, startEntryId);
  if (!startFound) return { ok: false, changed: false, count: 0, lastEntryId: null, nextEntryId: null };
  const tokens = sfTokenizePastedLyrics(rawText);
  if (!tokens.length) return { ok: false, changed: false, count: 0, lastEntryId: null, nextEntryId: startEntryId };

  const vNum = Math.max(1, Math.trunc(Number(verse) || 1));
  const staff = startFound.entry.staff || 1;
  const voice = startFound.entry.voice || '1';
  let curId = _sfIsLyricNote(startFound.entry, staff, voice)
    ? startEntryId
    : sfGetAdjacentLyricNoteId(model, startEntryId, 1);

  let changed = false;
  let count = 0;
  let lastEntryId = null;

  for (const tok of tokens) {
    if (!curId) break;
    let res;
    if (tok.melisma) {
      res = sfSetLyricMelisma(model, curId, vNum, { skipNormalize: true });
    } else {
      res = sfSetNoteLyric(model, curId, tok.text, {
        verse: vNum,
        hyphen: tok.hyphen,
        extend: tok.extend,
        skipNormalize: true
      });
    }
    if (res && res.changed) changed = true;
    lastEntryId = curId;
    count++;
    curId = sfGetAdjacentLyricNoteId(model, curId, 1);
  }

  if (sfNormalizeVerseSyllabics(model, startFound.partIndex, staff, voice, vNum) > 0) {
    changed = true;
  }
  return { ok: count > 0, changed, count, lastEntryId, nextEntryId: curId || null };
}

const _SF_PROP_KEYBOARD_RE = /\b(piano|pno\.?|keyboard|keys|organ|accomp(?:animent)?|harp|harpsichord|celesta|synth|reduction)\b/i;
const _SF_PROP_CHOIR_RE = /\b(soprano|alto|tenor|bass|baritone|mezzo|treble|sop\.?|alt\.?|ten\.?|choir|choral|vocal|voice|voices|satb|ssa|ssaa|ttbb|sab|sa|tb|unison|solo|chorus|ensemble|cantor)\b/i;

function _sfIsKeyboardLikePart(part) {
  if (!part) return false;
  if (typeof sfIsKeyboardPart === 'function') return sfIsKeyboardPart(part, 'auto');
  const name = String(part.name || '');
  if (_SF_PROP_KEYBOARD_RE.test(name)) return true;
  if ((part.staves || 1) >= 2 && !_SF_PROP_CHOIR_RE.test(name)) return true;
  return false;
}

function _sfIsTiedStopNote(entry) {
  return !!(entry && Array.isArray(entry.ties) && entry.ties.includes('stop'));
}

function sfMeasureSungNotes(measure, staff = 1, voice = '1') {
  const st = staff || 1;
  const v = voice || '1';
  return (measure?.entries || []).filter(e => _sfIsLyricNote(e, st, v) && !_sfIsTiedStopNote(e));
}

function _sfPrimaryVocalVoice(measure, staff = 1) {
  const st = staff || 1;
  const cands = (measure?.entries || []).filter(
    e => e && e.kind === 'note' && !e.isRest && !e.isChord && !e.isGrace && !e.isCue &&
      !_sfIsTiedStopNote(e) && (e.staff || 1) === st
  );
  if (cands.some(e => (e.voice || '1') === '1')) return '1';
  return cands[0]?.voice || '1';
}

function sfIsMeasureLyricsComplete(model, partIndex, measureIndex, staff = 1, voice = '1', verse = 1) {
  const part = model?.parts?.[partIndex];
  const measure = part?.measures?.[measureIndex];
  if (!part || !measure) return false;
  const st = staff || 1;
  const v = voice || '1';
  const vNum = Math.max(1, Math.trunc(Number(verse) || 1));
  const sung = sfMeasureSungNotes(measure, st, v);
  if (!sung.length) return false;

  let carriedExtend = false;
  if (measureIndex > 0 && part.measures[measureIndex - 1]) {
    const prevSung = sfMeasureSungNotes(part.measures[measureIndex - 1], st, v);
    for (let i = prevSung.length - 1; i >= 0; i--) {
      const pInfo = sfGetNoteLyricInfo(prevSung[i], vNum);
      if (pInfo.extend) { carriedExtend = true; break; }
      if (pInfo.text && pInfo.text.trim()) break;
    }
  }

  let hasText = false;
  let inExtend = carriedExtend;
  for (const note of sung) {
    const info = sfGetNoteLyricInfo(note, vNum);
    if (info.text && info.text.trim()) {
      hasText = true;
      inExtend = !!info.extend;
    } else if (info.extend) {
      inExtend = true;
    } else if (!inExtend) {
      return false;
    }
  }
  return hasText;
}

function sfVocalMeasureRhythmMatches(srcNotes, dstNotes) {
  if (!Array.isArray(srcNotes) || !Array.isArray(dstNotes)) return false;
  if (!srcNotes.length || srcNotes.length !== dstNotes.length) return false;
  for (let i = 0; i < srcNotes.length; i++) {
    if (Math.abs((srcNotes[i].onsetQ || 0) - (dstNotes[i].onsetQ || 0)) > 0.02) return false;
    // Allow the final note's release duration to differ (e.g. half vs quarter + rest)
    // as long as all syllable onsets and non-final note durations match.
    if (i < srcNotes.length - 1 && Math.abs((srcNotes[i].durationQ || 0) - (dstNotes[i].durationQ || 0)) > 0.02) {
      return false;
    }
  }
  return true;
}

function _sfNormLyricSyl(text) {
  return String(text == null ? '' : text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function _sfLyricEditDist(a, b) {
  const m = a.length;
  const n = b.length;
  let prev = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    const cur = new Array(n + 1);
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[n];
}

function _sfLyricSylSimilar(a, b) {
  const na = _sfNormLyricSyl(a);
  const nb = _sfNormLyricSyl(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const minLen = Math.min(na.length, nb.length);
  const maxLen = Math.max(na.length, nb.length);
  if (minLen >= 2 && Math.abs(na.length - nb.length) <= 1 && (na.startsWith(nb) || nb.startsWith(na))) {
    return true;
  }
  const d = _sfLyricEditDist(na, nb);
  if (maxLen >= 3 && d <= 1) return true;
  if (maxLen >= 6 && d <= 2) return true;
  return false;
}

function sfCheckVisionLyricAgreement(srcInfos, dstNotes, verse, lookupVision, ctx) {
  if (typeof lookupVision !== 'function') return { status: 'no-vision', checked: 0, matched: 0 };
  const vNum = Math.max(1, Math.trunc(Number(verse) || 1));
  const pairs = [];
  for (let i = 0; i < srcInfos.length; i++) {
    const sRaw = srcInfos[i]?.text || '';
    const vis = lookupVision(dstNotes[i], vNum, ctx);
    const vRaw = vis?.text || '';
    const sNorm = _sfNormLyricSyl(sRaw);
    const vNorm = _sfNormLyricSyl(vRaw);
    if (!sNorm || !vNorm) continue;
    pairs.push({ sRaw, vRaw, s: sNorm, v: vNorm });
  }
  const checked = pairs.length;
  if (checked === 0) return { status: 'no-vision', checked: 0, matched: 0 };
  let matched = 0;
  for (const p of pairs) {
    if (_sfLyricSylSimilar(p.sRaw, p.vRaw)) matched++;
  }
  if (checked >= 2) {
    const srcJoined = pairs.map(p => p.s).join('');
    const visJoined = pairs.map(p => p.v).join('');
    const maxJoin = Math.max(srcJoined.length, visJoined.length);
    if (srcJoined.length >= 4 && _sfLyricEditDist(srcJoined, visJoined) <= Math.max(1, Math.floor(maxJoin * 0.25))) {
      return { status: 'agreed', checked, matched: Math.max(matched, checked) };
    }
  }
  if (matched > 0 && matched / checked >= 0.5) {
    return { status: 'agreed', checked, matched };
  }
  if (checked === 1) {
    if (pairs[0].v.length < 3 && srcInfos.length > 2) {
      return { status: 'no-vision', checked: 0, matched: 0 };
    }
    return { status: 'conflict', checked: 1, matched: 0 };
  }
  return { status: 'conflict', checked, matched };
}

function _sfLyricWordLooseMatch(a, b, uncertain) {
  const na = _sfNormLyricSyl(a);
  const nb = _sfNormLyricSyl(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const minLen = Math.min(na.length, nb.length);
  const maxLen = Math.max(na.length, nb.length);
  if (maxLen === 1 && minLen === 1 && (
    (na === 'i' && (nb === '1' || nb === 'l')) || (nb === 'i' && (na === '1' || na === 'l')) ||
    (na === 'o' && nb === '0') || (nb === 'o' && na === '0')
  )) {
    return true;
  }
  if (minLen >= 2 && Math.abs(na.length - nb.length) <= 1 && (na.startsWith(nb) || nb.startsWith(na))) {
    return true;
  }
  const d = _sfLyricEditDist(na, nb);
  // Short words: allow edit distance <= 1 (for 2-char words, require OCR digit confusion or uncertain
  // flag so distinct common words like "to"/"do" or "in"/"on" are not confused).
  if (maxLen >= 3 && minLen >= 2 && d <= 1) return true;
  if (maxLen === 2 && minLen === 2 && d <= 1 && (uncertain || /[0-9]/.test(na + nb))) return true;
  // Longer words (len >= 4): allow edit distance <= 2.
  if (maxLen >= 4 && minLen >= 3 && d <= 2) return true;
  // Extra tolerance on longer words when OCR explicitly flagged the target lyric as uncertain.
  if (uncertain && maxLen >= 6 && minLen >= 4 && d <= 3) return true;
  return false;
}

function _sfLyricOcrMatch(a, b, corroborated = false) {
  const na = _sfNormLyricSyl(a);
  const nb = _sfNormLyricSyl(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length === nb.length && [...na].every((c, i) => {
    const other = nb[i];
    return c === other || ['1i', '1l', '0o'].some(pair => pair.includes(c) && pair.includes(other));
  })) return true;
  if (!corroborated) return false;
  // Common misread letter shapes need agreement elsewhere in the bar.
  const shapes = s => s.replace(/^[ij](?=.{2})/, 'j').replace(/^ni(?=.{3})/, 'm');
  return shapes(na) === shapes(nb);
}

function _sfLyricBarAgreement(srcInfos, dstInfos, skipIndex) {
  let matches = 0;
  const differences = [];
  for (let i = 0; i < srcInfos.length; i++) {
    if (i === skipIndex) continue;
    const source = srcInfos[i];
    const target = dstInfos[i];
    if (!source.text.trim()) continue;
    if (_sfLyricOcrMatch(source.text, target.text)) matches++;
    else if (target.text.trim() || target.extend) differences.push({ source, target });
  }
  const conflict = differences.some(({ source, target }) =>
    !(matches >= 2 && _sfLyricOcrMatch(source.text, target.text, true)) &&
    !(target.uncertain && (matches > differences.length || _sfLyricWordLooseMatch(source.text, target.text, true)))
  );
  return { matches, conflict };
}

function _sfCanCopyIntoExistingBar(srcInfos, dstInfos) {
  const agreement = _sfLyricBarAgreement(srcInfos, dstInfos, -1);
  return agreement.matches > 0 && !agreement.conflict;
}

function _sfBarWouldChange(srcInfos, dstInfos) {
  for (let i = 0; i < srcInfos.length; i++) {
    const s = srcInfos[i];
    if (!s.text || !s.text.trim()) continue;
    const d = dstInfos[i];
    if (d.text !== s.text || d.hasHyphen !== s.hasHyphen || d.extend !== s.extend || d.uncertain) {
      return true;
    }
  }
  return false;
}

function sfPropagateMeasureLyricsToMatchingParts(model, sourcePartIndex, measureIndex, opts) {
  const o = opts || {};
  const staff = o.staff || 1;
  const voice = o.voice || '1';
  const verse = Math.max(1, Math.trunc(Number(o.verse) || 1));
  const lookupVision = typeof o.lookupVision === 'function' ? o.lookupVision : null;
  const requireComplete = o.requireComplete !== false;

  const srcPart = model?.parts?.[sourcePartIndex];
  const srcMeasure = srcPart?.measures?.[measureIndex];
  if (!srcPart || !srcMeasure || _sfIsKeyboardLikePart(srcPart)) {
    return { ok: false, changed: false, filledParts: [], skippedConflict: [] };
  }
  if (requireComplete && !sfIsMeasureLyricsComplete(model, sourcePartIndex, measureIndex, staff, voice, verse)) {
    return { ok: true, changed: false, filledParts: [], skippedConflict: [] };
  }
  const srcNotes = sfMeasureSungNotes(srcMeasure, staff, voice);
  if (!srcNotes.length) return { ok: true, changed: false, filledParts: [], skippedConflict: [] };
  const srcInfos = srcNotes.map(n => sfGetNoteLyricInfo(n, verse));
  const editIndex = o.edit ? srcNotes.findIndex(n => n.id === o.edit.noteId) : -1;
  if (o.edit && editIndex < 0) {
    return { ok: true, changed: false, filledParts: [], skippedConflict: [] };
  }
  const hasLyric = info => !!(info && (info.text.trim() || info.extend));
  const isEditClear = !!(o.edit && !hasLyric(srcInfos[editIndex]));
  if (isEditClear) {
    if (!hasLyric(o.edit.previous)) {
      return { ok: true, changed: false, filledParts: [], skippedConflict: [] };
    }
  } else if (!srcInfos.some(info => info.text && info.text.trim())) {
    return { ok: true, changed: false, filledParts: [], skippedConflict: [] };
  }

  const filledParts = [];
  const skippedConflict = [];

  for (let pi = 0; pi < (model.parts || []).length; pi++) {
    const part = model.parts[pi];
    if (!part || _sfIsKeyboardLikePart(part)) continue;
    const dstMeasure = part.measures?.[measureIndex];
    if (!dstMeasure) continue;
    const staves = Math.max(1, part.staves || 1);
    for (let targetStaff = 1; targetStaff <= staves; targetStaff++) {
      if (pi === sourcePartIndex && targetStaff === staff) continue;
      const dstVoice = _sfPrimaryVocalVoice(dstMeasure, targetStaff);
      const dstNotes = sfMeasureSungNotes(dstMeasure, targetStaff, dstVoice);
      if (!sfVocalMeasureRhythmMatches(srcNotes, dstNotes)) continue;

      const dstInfos = dstNotes.map(n => sfGetNoteLyricInfo(n, verse));
      const hasExisting = dstInfos.some(hasLyric);
      let indices = srcInfos.map((_, i) => i);
      let skipVision = false;

      if (isEditClear) {
        const previous = o.edit.previous;
        const target = dstInfos[editIndex];
        if (!hasLyric(target)) continue;
        const prevMatch = previous.text.trim()
          ? _sfLyricOcrMatch(target.text, previous.text)
          : (!target.text.trim() && !!target.extend && !!previous.extend);
        if (!prevMatch) continue;
        if (_sfLyricBarAgreement(srcInfos, dstInfos, editIndex).conflict) continue;
        indices = [editIndex];
        skipVision = true;
      } else if (hasExisting) {
        if (!o.edit) {
          if (!_sfCanCopyIntoExistingBar(srcInfos, dstInfos)) continue;
          skipVision = true;
        } else {
          const previous = o.edit.previous || { text: '', hasHyphen: false, extend: false };
          const edited = srcInfos[editIndex];
          const target = dstInfos[editIndex];
          const agreement = _sfLyricBarAgreement(srcInfos, dstInfos, editIndex);
          if (agreement.conflict) continue;

          if (!hasLyric(target)) {
            const extendAgreed = dstInfos.every((info, i) =>
              i === editIndex || !hasLyric(info) || (!info.text.trim() && info.extend && srcInfos[i].extend)
            );
            if (!agreement.matches && !extendAgreed) continue;
          } else {
            const prevMatch = !!(previous.text && previous.text.trim() &&
              _sfLyricOcrMatch(target.text, previous.text, agreement.matches >= 2));
            const uncertainEditMatch = !!(target.uncertain && edited.text && edited.text.trim() &&
              _sfLyricWordLooseMatch(target.text, edited.text, true));
            if (!prevMatch && !uncertainEditMatch) continue;
            skipVision = true;
          }
          indices = [editIndex];
        }
      }

      const check = sfCheckVisionLyricAgreement(srcInfos, dstNotes, verse, skipVision ? null : lookupVision, {
        part,
        measure: dstMeasure
      });
      const baseName = part.name ? String(part.name).trim() : `Part ${pi + 1}`;
      const name = staves > 1 ? `${baseName} (staff ${targetStaff})` : baseName;
      if (check.status === 'conflict') {
        skippedConflict.push({ partIndex: pi, staff: targetStaff, name, check });
        continue;
      }

      let count = 0;
      for (const i of indices) {
        if (isEditClear) {
          const result = sfSetNoteLyric(model, dstNotes[i].id, '', {
            verse,
            skipNormalize: true
          });
          if (result.changed) count++;
          continue;
        }
        const info = srcInfos[i];
        if (!info.text || !info.text.trim()) continue;
        const result = sfSetNoteLyric(model, dstNotes[i].id, info.text, {
          verse,
          hyphen: info.hasHyphen,
          extend: info.extend,
          literal: true,
          skipNormalize: true
        });
        if (result.changed) count++;
      }
      if (!count) continue;
      sfNormalizeVerseSyllabics(model, pi, targetStaff, dstVoice, verse);
      filledParts.push({ partIndex: pi, staff: targetStaff, name, visionStatus: check.status, count });
    }
  }

  return { ok: true, changed: filledParts.length > 0, filledParts, skippedConflict };
}

function sfPropagatePartLyricsToMatchingParts(model, sourcePartIndex, opts) {
  const srcPart = model?.parts?.[sourcePartIndex];
  if (!srcPart || _sfIsKeyboardLikePart(srcPart)) {
    return { ok: false, changed: false, measuresFilled: 0, syllablesCopied: 0, filledParts: [], skippedConflict: [] };
  }
  const o = opts || {};
  let measuresFilled = 0;
  let syllablesCopied = 0;
  const filledMap = new Map();
  const conflictMap = new Map();

  for (let mi = 0; mi < (srcPart.measures || []).length; mi++) {
    const res = sfPropagateMeasureLyricsToMatchingParts(model, sourcePartIndex, mi, o);
    if (res.changed) measuresFilled++;
    for (const fp of res.filledParts) {
      syllablesCopied += fp.count;
      const key = `${fp.partIndex}:${fp.staff}`;
      if (!filledMap.has(key)) filledMap.set(key, fp);
      else if (fp.visionStatus === 'agreed') filledMap.get(key).visionStatus = 'agreed';
    }
    for (const sc of res.skippedConflict) {
      const key = `${sc.partIndex}:${sc.staff}`;
      if (!conflictMap.has(key)) conflictMap.set(key, sc);
    }
  }

  const filledParts = Array.from(filledMap.values());
  const skippedConflict = Array.from(conflictMap.values());
  return {
    ok: true,
    changed: filledParts.length > 0,
    measuresFilled,
    syllablesCopied,
    filledParts,
    skippedConflict
  };
}

function sfCountMatchingPartFillBars(model, sourcePartIndex, opts) {
  const srcPart = model?.parts?.[sourcePartIndex];
  if (!srcPart || _sfIsKeyboardLikePart(srcPart)) return 0;
  const o = opts || {};
  const staff = o.staff || 1;
  const voice = o.voice || '1';
  const verse = Math.max(1, Math.trunc(Number(o.verse) || 1));
  const lookupVision = typeof o.lookupVision === 'function' ? o.lookupVision : null;
  const requireComplete = o.requireComplete !== false;

  let measuresFilled = 0;
  for (let mi = 0; mi < (srcPart.measures || []).length; mi++) {
    const srcMeasure = srcPart.measures[mi];
    if (!srcMeasure) continue;
    if (requireComplete && !sfIsMeasureLyricsComplete(model, sourcePartIndex, mi, staff, voice, verse)) continue;
    const srcNotes = sfMeasureSungNotes(srcMeasure, staff, voice);
    if (!srcNotes.length) continue;
    const srcInfos = srcNotes.map(n => sfGetNoteLyricInfo(n, verse));
    if (!srcInfos.some(info => info.text && info.text.trim())) continue;

    let wouldFill = false;
    for (let pi = 0; pi < (model.parts || []).length; pi++) {
      const part = model.parts[pi];
      if (!part || _sfIsKeyboardLikePart(part)) continue;
      const dstMeasure = part.measures?.[mi];
      if (!dstMeasure) continue;
      const staves = Math.max(1, part.staves || 1);
      for (let targetStaff = 1; targetStaff <= staves; targetStaff++) {
        if (pi === sourcePartIndex && targetStaff === staff) continue;
        const dstVoice = _sfPrimaryVocalVoice(dstMeasure, targetStaff);
        const dstNotes = sfMeasureSungNotes(dstMeasure, targetStaff, dstVoice);
        if (!sfVocalMeasureRhythmMatches(srcNotes, dstNotes)) continue;
        const dstInfos = dstNotes.map(n => sfGetNoteLyricInfo(n, verse));
        const hasExisting = dstInfos.some(info => !!((info.text && info.text.trim()) || info.extend));
        if (hasExisting) {
          if (!_sfCanCopyIntoExistingBar(srcInfos, dstInfos)) continue;
          if (!_sfBarWouldChange(srcInfos, dstInfos)) continue;
          wouldFill = true;
          break;
        }
        const check = sfCheckVisionLyricAgreement(srcInfos, dstNotes, verse, lookupVision, {
          part,
          measure: dstMeasure
        });
        if (check.status !== 'conflict') {
          wouldFill = true;
          break;
        }
      }
      if (wouldFill) break;
    }
    if (wouldFill) measuresFilled++;
  }
  return measuresFilled;
}

function sfEnrichSuggestionsAcrossParts(model, suggestionsMap, anchorFn) {
  const enriched = new Map(suggestionsMap instanceof Map ? suggestionsMap : []);
  if (!model?.parts?.length || !enriched.size || typeof anchorFn !== 'function') return enriched;

  const measureCount = Math.max(0, ...model.parts.map(p => (p?.measures?.length || 0)));
  for (let mi = 0; mi < measureCount; mi++) {
    const vocalLines = [];
    const versesInBar = new Set([1]);
    for (let pi = 0; pi < model.parts.length; pi++) {
      const part = model.parts[pi];
      if (!part || _sfIsKeyboardLikePart(part)) continue;
      const measure = part.measures?.[mi];
      if (!measure) continue;
      const staves = Math.max(1, part.staves || 1);
      for (let st = 1; st <= staves; st++) {
        const voice = _sfPrimaryVocalVoice(measure, st);
        const notes = sfMeasureSungNotes(measure, st, voice);
        if (!notes.length) continue;
        vocalLines.push({ partIndex: pi, part, measure, staff: st, voice, notes });
        for (const n of notes) {
          for (const key of enriched.keys()) {
            if (key.startsWith(n.id + ':')) {
              const v = Number(key.slice(n.id.length + 1));
              if (Number.isInteger(v) && v >= 1) versesInBar.add(v);
            }
          }
        }
      }
    }
    if (vocalLines.length < 2) continue;

    for (const verse of versesInBar) {
      const getVis = (note) => {
        const rec = suggestionsMap.get(`${note.id}:${verse}`);
        return rec && rec.lyric ? rec.lyric : null;
      };
      for (let a = 0; a < vocalLines.length; a++) {
        const donor = vocalLines[a];
        const donorVis = donor.notes.map(n => getVis(n));
        const donorNonEmpty = donorVis.filter(v => v && v.text && v.text.trim()).length;
        if (donorNonEmpty < 2) continue;

        for (let b = 0; b < vocalLines.length; b++) {
          if (a === b) continue;
          const rec = vocalLines[b];
          if (!sfVocalMeasureRhythmMatches(donor.notes, rec.notes)) continue;
          const recVis = rec.notes.map(n => getVis(n));
          const hasGap = rec.notes.some((_, i) => !recVis[i] && donorVis[i] && donorVis[i].text && donorVis[i].text.trim());
          if (!hasGap) continue;
          const recNonEmpty = recVis.filter(v => v && v.text && v.text.trim()).length;
          const srcInfos = donorVis.map(v => ({ text: v?.text || '', hasHyphen: v?.syllabic === 'begin' || v?.syllabic === 'middle', extend: !!v?.extend }));
          const check = sfCheckVisionLyricAgreement(
            srcInfos,
            rec.notes,
            verse,
            (note) => getVis(note),
            { part: rec.part, measure: rec.measure }
          );
          const allow = (recNonEmpty >= 1 && check.status === 'agreed') || (recNonEmpty === 0 && check.status === 'no-vision');
          if (!allow) continue;
          for (let i = 0; i < rec.notes.length; i++) {
            const key = `${rec.notes[i].id}:${verse}`;
            if (enriched.has(key) || !donorVis[i] || !donorVis[i].text || !donorVis[i].text.trim()) continue;
            enriched.set(key, {
              lyric: { ...donorVis[i] },
              anchor: anchorFn({ part: rec.part, measure: rec.measure, entry: rec.notes[i] }),
              source: 'part-match'
            });
          }
        }
      }
    }
  }
  return enriched;
}

function sfSuggestLyricFromScoreContext(model, entryId, verse = 1) {
  const found = sfFindEntry(model, entryId);
  if (!found || !model?.parts) return null;
  const { partIndex, measureIndex, entry } = found;
  const part = model.parts[partIndex];
  const measure = part?.measures?.[measureIndex];
  if (!part || !measure || _sfIsKeyboardLikePart(part)) return null;
  const staff = entry.staff || 1;
  const voice = entry.voice || '1';
  if (!_sfIsLyricNote(entry, staff, voice) || _sfIsTiedStopNote(entry)) return null;
  const vNum = Math.max(1, Math.trunc(Number(verse) || 1));

  // Source A: sibling vocal part at the same beat onset in this measure
  for (let pi = 0; pi < model.parts.length; pi++) {
    const otherPart = model.parts[pi];
    if (!otherPart || _sfIsKeyboardLikePart(otherPart)) continue;
    const otherMeasure = otherPart.measures?.[measureIndex];
    if (!otherMeasure) continue;
    const staves = Math.max(1, otherPart.staves || 1);
    for (let st = 1; st <= staves; st++) {
      if (pi === partIndex && st === staff) continue;
      const otherVoice = _sfPrimaryVocalVoice(otherMeasure, st);
      const otherNotes = sfMeasureSungNotes(otherMeasure, st, otherVoice);
      for (const on of otherNotes) {
        if (Math.abs((on.onsetQ || 0) - (entry.onsetQ || 0)) > 0.02) continue;
        const info = sfGetNoteLyricInfo(on, vNum);
        if (info.text && info.text.trim()) {
          return {
            number: String(vNum),
            text: info.text,
            syllabic: info.syllabic || 'single',
            extend: !!info.extend,
            source: 'sibling'
          };
        }
      }
    }
  }

  // Source B: repeated refrain/phrase in the same vocal line
  if (measureIndex >= 1) {
    const curNotes = sfMeasureSungNotes(measure, staff, voice);
    const curIdx = curNotes.findIndex(n => n.id === entryId);
    const prevNotes = sfMeasureSungNotes(part.measures[measureIndex - 1], staff, voice);
    const prevSeq = prevNotes.map(n => _sfNormLyricSyl(sfGetNoteLyricInfo(n, vNum).text)).filter(Boolean);
    if (curIdx >= 0 && (prevSeq.length >= 2 || (prevSeq.length === 1 && prevNotes.length === 1 && prevSeq[0].length >= 4))) {
      const prevKey = prevSeq.join('|');
      for (let k = measureIndex - 1; k >= 1; k--) {
        const candPrev = sfMeasureSungNotes(part.measures[k - 1], staff, voice);
        const candSeq = candPrev.map(n => _sfNormLyricSyl(sfGetNoteLyricInfo(n, vNum).text)).filter(Boolean);
        if (candSeq.join('|') !== prevKey) continue;
        const candCur = sfMeasureSungNotes(part.measures[k], staff, voice);
        if (!sfVocalMeasureRhythmMatches(candCur, curNotes)) continue;
        const info = sfGetNoteLyricInfo(candCur[curIdx], vNum);
        if (info.text && info.text.trim()) {
          return {
            number: String(vNum),
            text: info.text,
            syllabic: info.syllabic || 'single',
            extend: !!info.extend,
            source: 'refrain'
          };
        }
      }
    }
  }
  return null;
}

function sfSuggestErrorFixes(model, flagReport, measureIndex, partIndex = 0, staff = 1) {
  const out = { templates: [], canClear: false, tip: '' };
  if (!model?.parts?.length || !flagReport?.measures?.[measureIndex]) return out;
  const part = model.parts[partIndex];
  const measure = part?.measures?.[measureIndex];
  if (!part || !measure) return out;

  const barFlag = flagReport.measures[measureIndex];
  const findings = (barFlag.findings || []).filter(f => !f.advisory);
  const rules = new Set(findings.map(f => f.rule || f.code));
  out.canClear = rules.has('duration_mismatch') || rules.has('outlier_density') || findings.length >= 2;

  const isCompleteClean = (pi, st, mi) => {
    const p = model.parts[pi];
    const m = p?.measures?.[mi];
    if (!p || !m) return false;
    const fRec = flagReport.measures[mi];
    if (fRec?.findings?.some(f => !f.advisory && f.severity === 'high' && (f.partIndex == null || f.partIndex === pi))) {
      return false;
    }
    const pitched = (m.entries || []).filter(e => e.kind === 'note' && !e.isRest && !e.isGrace && (e.staff || 1) === st);
    if (!pitched.length) return false;
    const voice = pitched[0].voice || '1';
    if (typeof sfMeasureVoiceSum === 'function') {
      const sum = sfMeasureVoiceSum(model, pi, mi, st, voice);
      if (sum && sum.found && !sum.complete && !sum.pickup) return false;
    }
    return true;
  };

  // 1) Clean sibling vocal part in the same measure
  if (!_sfIsKeyboardLikePart(part)) {
    for (let pi = 0; pi < model.parts.length; pi++) {
      const other = model.parts[pi];
      if (!other || _sfIsKeyboardLikePart(other)) continue;
      const staves = Math.max(1, other.staves || 1);
      for (let st = 1; st <= staves; st++) {
        if (pi === partIndex && st === staff) continue;
        if (!isCompleteClean(pi, st, measureIndex)) continue;
        const baseName = other.name ? String(other.name).trim() : `Part ${pi + 1}`;
        const name = staves > 1 ? `${baseName} (staff ${st})` : baseName;
        out.templates.push({
          kind: 'copy_part',
          sourcePartIndex: pi,
          sourceStaff: st,
          sourceMeasureIndex: measureIndex,
          label: `Copy from ${name}`
        });
        break;
      }
      if (out.templates.length >= 1) break;
    }
  }

  if (rules.has('duration_mismatch') || rules.has('outlier_density')) {
    out.tip = 'Clear the bar to re-enter notes, or paste a matching bar.';
  } else if (rules.has('out_of_range') || rules.has('implausible_leap')) {
    out.tip = 'Drag the note up or down on the staff, or press Shift+↑/↓ to move an octave.';
  } else if (rules.has('silent_lower_staff')) {
    out.tip = 'Turn on Add (N) to place notes, or copy a matching piano bar.';
  } else if (findings.length) {
    out.tip = 'Drag notes up or down to adjust pitch, or click Looks right if it matches your PDF.';
  }
  return out;
}

// ---------- Musical Markings Normalization & Spoken / Clear Measure
const SF_XML_DYNAMICS = new Set([
  'ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'fp', 'sf', 'sfz', 'sffz', 'rf', 'rfz', 'fz'
]);

const SF_UNAMBIGUOUS_LYRIC_DYNAMICS = new Set([
  'ppp', 'pp', 'mp', 'mf', 'ff', 'fff', 'fp', 'sfz', 'rfz', 'cresc.', 'decresc.', 'dim.'
]);

const SF_DYNAMIC_OCR_ALIASES = {
  'p p p': 'ppp', 'p p': 'pp', 'm p': 'mp', 'm f': 'mf', 'f f': 'ff', 'f f f': 'fff',
  'f p': 'fp', 's f': 'sf', 's f z': 'sfz', 's f f z': 'sffz', 'r f': 'rf', 'r f z': 'rfz', 'f z': 'fz'
};

const SF_DYNAMIC_WORDS_RE = /^(?:cresc\.?|crescendo|decresc\.?|decrescendo|dim\.?|diminuendo|sub\.?\s*[pf]+|subito\s+[pf]+)$/i;
const SF_TEMPO_ITALIC_RE = /^(?:rit\.?|ritard\.?|ritardando|rall\.?|rallentando|accel\.?|accelerando|rubato)$/i;
const SF_TEMPO_BOLD_RE = /^(?:allegro|andante|adagio|moderato|largo|presto|vivace|maestoso|lento|grave|a\s+tempo|meno\s+mosso|pi[uù]\s+mosso)\b/i;
const SF_VOCAL_WORDS_RE = /^(?:spoken|speak|shout|shouted|whisper|whispered|clap|snap|stomp|chant|sprechstimme|sung|sing)$/i;
const SF_EXPRESSION_WORDS_RE = /^(?:dolce|espressivo|espr\.?|legato|staccato|marcato|cantabile|molto|poco|subito|solo|soli|tutti|div\.?|unis\.?|con\s+fuoco|animato|sostenuto|tenuto|sim\.?|simile)$/i;
const SF_NAVIGATION_WORDS_RE = /^(?:D\.?C\.?(?:\s+al\s+(?:Fine|Coda))?|D\.?S\.?(?:\s+al\s+(?:Fine|Coda))?|Fine|To\s+Coda|Coda|Dal\s+Segno|Da\s+Capo)$/i;

function sfClassifyDirectionText(rawText) {
  const trimmed = String(rawText == null ? '' : rawText).trim();
  if (!trimmed) return { kind: 'text', text: '', isXmlDynamic: false };

  const collapsed = trimmed.toLowerCase().replace(/\s+/g, ' ');
  const alias = SF_DYNAMIC_OCR_ALIASES[collapsed] || collapsed;
  if (SF_XML_DYNAMICS.has(alias)) {
    return { kind: 'dynamic', isXmlDynamic: true, tag: alias, text: alias };
  }
  if (SF_DYNAMIC_WORDS_RE.test(trimmed)) {
    return { kind: 'dynamic', isXmlDynamic: false, italic: true, text: trimmed };
  }
  if (SF_VOCAL_WORDS_RE.test(trimmed)) {
    return { kind: 'vocal', isXmlDynamic: false, italic: true, text: trimmed };
  }
  if (SF_TEMPO_ITALIC_RE.test(trimmed)) {
    return { kind: 'tempo', isXmlDynamic: false, italic: true, text: trimmed };
  }
  if (SF_TEMPO_BOLD_RE.test(trimmed)) {
    return { kind: 'tempo', isXmlDynamic: false, bold: true, text: trimmed };
  }
  if (SF_NAVIGATION_WORDS_RE.test(trimmed)) {
    return { kind: 'navigation', isXmlDynamic: false, bold: true, text: trimmed };
  }
  if (SF_EXPRESSION_WORDS_RE.test(trimmed)) {
    return { kind: 'expression', isXmlDynamic: false, italic: true, text: trimmed };
  }
  return { kind: 'text', isXmlDynamic: false, text: trimmed };
}

function sfBuildDirectionXml(cls, placement, staff) {
  const pl = placement || (cls.kind === 'dynamic' ? 'below' : 'above');
  const staffTag = (staff && staff > 1) ? `<staff>${staff}</staff>` : '';
  if (cls.isXmlDynamic) {
    return `<direction placement="${sfXmlAttrEscape(pl)}"><direction-type><dynamics><${cls.tag}/></dynamics></direction-type>${staffTag}</direction>`;
  }
  const styleAttr = cls.italic ? ' font-style="italic"' : (cls.bold ? ' font-weight="bold"' : '');
  return `<direction placement="${sfXmlAttrEscape(pl)}"><direction-type><words${styleAttr}>${sfXmlEscape(cls.text)}</words></direction-type>${staffTag}</direction>`;
}

function sfNormalizeMusicalMarkings(model) {
  if (!model || !Array.isArray(model.parts)) return model;
  for (let pi = 0; pi < model.parts.length; pi++) {
    const part = model.parts[pi];
    for (let mi = 0; mi < (part.measures || []).length; mi++) {
      const m = part.measures[mi];
      let inserted = false;

      // 1. Normalize existing <direction> entries
      for (const e of m.entries || []) {
        if (e.kind !== 'other' || e.tag !== 'direction' || !e.rawXml) continue;
        let el;
        try { el = sfParseXml(e.rawXml); } catch { continue; }
        const dynEl = sfXmlFindFirst(el, 'dynamics');
        if (dynEl) {
          const dynChild = sfXmlChildren(dynEl)[0];
          e.markingKind = 'dynamic';
          e.markingValue = dynChild ? dynChild.tag : '';
          continue;
        }
        const wordsEl = sfXmlFindFirst(el, 'words');
        if (!wordsEl) continue;
        const txt = sfXmlText(wordsEl).trim();
        const cls = sfClassifyDirectionText(txt);
        e.markingKind = cls.kind;
        e.markingValue = cls.text;
        if (cls.isXmlDynamic) {
          const dt = sfXmlChild(el, 'direction-type') || el;
          dt.children = [{
            type: 'element',
            tag: 'dynamics',
            attrs: {},
            children: [{ type: 'element', tag: cls.tag, attrs: {}, children: [] }]
          }];
          e.rawXml = sfSerializeXmlNode(el);
        } else if (cls.italic || cls.bold) {
          if (cls.italic && !wordsEl.attrs['font-style']) wordsEl.attrs['font-style'] = 'italic';
          if (cls.bold && !wordsEl.attrs['font-weight']) wordsEl.attrs['font-weight'] = 'bold';
          e.rawXml = sfSerializeXmlNode(el);
        }
      }

      // 2. Rescue unambiguous dynamics mistaken for <lyric>
      for (let ei = 0; ei < m.entries.length; ei++) {
        const e = m.entries[ei];
        if (e.kind !== 'note' || e.isRest || !Array.isArray(e.lyrics) || !e.lyrics.length) continue;
        const keptLyrics = [];
        const rescued = [];
        for (const lyr of e.lyrics) {
          const lText = String(lyr.text || '').trim();
          const normL = lText.toLowerCase().replace(/\s+/g, ' ');
          const aliasL = SF_DYNAMIC_OCR_ALIASES[normL] || normL;
          if (SF_UNAMBIGUOUS_LYRIC_DYNAMICS.has(aliasL) || SF_UNAMBIGUOUS_LYRIC_DYNAMICS.has(lText.toLowerCase())) {
            rescued.push(lText);
            continue;
          }
          keptLyrics.push(lyr);
        }
        if (rescued.length) {
          e.lyrics = keptLyrics;
          for (const rTxt of rescued) {
            const cls = sfClassifyDirectionText(rTxt);
            const rawXml = sfBuildDirectionXml(cls, 'below', e.staff || 1);
            const dirEntry = {
              id: sfNextEntryId(pi, mi, m),
              kind: 'other',
              partIndex: pi,
              measureIndex: mi,
              tag: 'direction',
              rawXml,
              markingKind: cls.kind,
              markingValue: cls.text,
              tempoBpm: 0,
              onsetQ: e.onsetQ || 0
            };
            m.entries.splice(ei, 0, dirEntry);
            ei++;
            inserted = true;
          }
        }
      }

      if (inserted) sfRecalcMeasureOnsets(m);
    }
  }
  return model;
}

function sfToggleSpoken(model, entryId) {
  const found = sfFindEntry(model, entryId);
  if (!found) return { ok: false, changed: false, spoken: false, entry: null };
  const { part, measure, entry } = found;
  if (entry.kind !== 'note' || entry.isRest || entry.isGrace) {
    return { ok: false, changed: false, spoken: false, entry: null };
  }

  const nextSpoken = !entry.spoken;
  entry.spoken = nextSpoken;
  if (nextSpoken) {
    entry.notehead = 'x';
    const partners = sfSnapshotTiePartners(model, found);
    if (partners.nextPartner) sfRemoveTieType(partners.nextPartner, 'stop');
    if (partners.prevPartner) sfRemoveTieType(partners.prevPartner, 'start');
    entry.ties = [];
    entry.extraXml = sfSyncNotationsTied(entry.extraXml, []);
    entry.accidental = null;
    entry.alter = 0;
    entry.midi = sfPitchToMidi(entry.step, entry.octave, 0);
    const tr = measure.activeTranspose || part.transpose;
    entry.soundingMidi = entry.midi !== null ? entry.midi + sfTransposeSemis(tr) : null;
  } else {
    entry.notehead = null;
    entry.isUnpitched = false;
  }
  return { ok: true, changed: true, spoken: nextSpoken, entry };
}

function sfGetEntryStaff(e) {
  if (!e) return 1;
  if (e.staff && isFinite(e.staff)) return Math.trunc(Number(e.staff));
  if (e.rawXml) {
    const m = e.rawXml.match(/<staff>\s*(\d+)\s*<\/staff>/);
    if (m) return parseInt(m[1], 10) || 1;
  }
  return 1;
}

// Clef changes printed partway through a bar.
function sfMidClefEntries(entries, staff) {
  return (entries || []).filter(e => {
    if (!e || e.kind !== 'other' || e.isAttributesSlot || !/<clef\b/i.test(e.rawXml || '')) return false;
    if (staff == null) return true;
    return (e.rawXml.match(/<clef\b[^>]*>[\s\S]*?<\/clef>/gi) || []).some(blk => _sfParseClefBlock(blk).number === staff);
  });
}

// Takes one staff's clef changes (or every staff's) out of a bar whose notes are being replaced.
// The bar after it still knows its own clef, and prints it.
function sfDropMidClefs(measure, staff) {
  measure.entries = measure.entries.filter(e => {
    if (!sfMidClefEntries([e], staff).length) return true;
    e.rawXml = e.rawXml.replace(/<clef\b[^>]*>[\s\S]*?<\/clef>/gi,
      blk => (staff == null || _sfParseClefBlock(blk).number === staff ? '' : blk));
    return !/^\s*<attributes\b[^>]*>\s*<\/attributes>\s*$/i.test(e.rawXml);
  });
}

function sfSplitMeasureStreams(entries) {
  const streams = [];
  let cur = null;
  for (const e of entries || []) {
    if (sfIsStructuralEntry(e)) continue;
    if (e.kind === 'backup') {
      cur = { backup: e, targetDivs: typeof e.targetDivs === 'number' && isFinite(e.targetDivs) ? e.targetDivs : 0, entries: [], staff: null, voice: null };
      streams.push(cur);
      continue;
    }
    if (!cur) {
      cur = { backup: null, targetDivs: 0, entries: [], staff: null, voice: null };
      streams.push(cur);
    }
    cur.entries.push(e);
    if (cur.staff == null && (e.kind === 'note' || e.kind === 'rest' || (e.kind === 'forward' && e.staff) || (e.kind === 'other' && e.tag === 'direction'))) {
      cur.staff = sfGetEntryStaff(e);
    }
    if (cur.voice == null && (e.kind === 'note' || e.kind === 'rest' || (e.kind === 'forward' && e.voice)) && e.voice) {
      cur.voice = String(e.voice);
    }
  }
  return streams.filter(s => s.entries.length > 0).map(s => ({
    ...s,
    staff: s.staff || 1
  }));
}

function sfRebuildGrandStaffEntries(measure, numStaves, head, entriesByStaff, tail) {
  const beats = (measure.time && measure.time.beats) || 4;
  const bt = (measure.time && measure.time.beatType) || 4;
  const expectedQ = beats * 4 / bt;
  const expectedDivs = Math.max(1, Math.round(expectedQ * (measure.divisions || 1)));
  const out = head.slice();
  for (let st = 1; st <= numStaves; st++) {
    if (st > 1) {
      out.push({
        id: '',
        kind: 'backup',
        partIndex: measure.entries[0] ? measure.entries[0].partIndex : 0,
        measureIndex: measure.index,
        durationDivs: expectedDivs,
        durationQ: expectedQ,
        targetDivs: 0,
        voice: null,
        staff: null,
        onsetQ: expectedQ,
        extraXml: ''
      });
    }
    const list = entriesByStaff[st] || [];
    let wroteContent = false;
    for (const item of list) {
      // Skip a redundant leading backup at the start of a staff while keeping intra-staff voice backups.
      if (item.kind === 'backup' && !wroteContent) continue;
      out.push(item);
      if (item.kind !== 'backup') wroteContent = true;
    }
  }
  for (const b of tail) out.push(b);
  measure.entries = out;
}

// Empties every bar from start to end on the given staves. Ties into and out of them are let go.
function sfClearBars(model, staves, start, end) {
  let cleared = 0, firstId = null;
  for (const { partIndex, staff } of staves) {
    const part = model.parts[partIndex];
    const grand = (part?.staves || 1) > 1;
    for (let mi = start; mi <= end; mi++) {
      for (const e of part?.measures[mi]?.entries || []) {
        if (e.kind !== 'note' || !e.ties?.length || (grand && (e.staff || 1) !== staff)) continue;
        const next = _sfTiedNote(part, mi, e, 1), prev = _sfTiedNote(part, mi, e, -1);
        if (next) sfRemoveTieType(next, 'stop');
        if (prev) sfRemoveTieType(prev, 'start');
      }
      const res = sfClearPartMeasure(model, partIndex, mi, grand ? staff : null);
      if (!res.ok || !res.changed) continue;
      cleared++;
      firstId ||= res.entry?.id || null;
    }
  }
  return { cleared, firstId };
}

function sfClearPartMeasure(model, partIndex, measureIndex, staff) {
  const part = model && model.parts && model.parts[partIndex];
  const measure = part && part.measures && part.measures[measureIndex];
  if (!measure) return { ok: false, changed: false, entry: null };

  const numStaves = part.staves || 1;
  const targetStaff = (staff != null && numStaves > 1) ? Math.trunc(Number(staff)) : null;

  sfDropMidClefs(measure, targetStaff);
  const preserved = (measure.entries || []).filter(e => sfIsStructuralEntry(e));

  const beats = (measure.time && measure.time.beats) || 4;
  const bt = (measure.time && measure.time.beatType) || 4;
  const expectedQ = beats * 4 / bt;
  const expectedDivs = Math.max(1, Math.round(expectedQ * (measure.divisions || 1)));

  // Put attributes/sound/tempo first, barlines last, and whole-measure rest(s) in between
  const head = preserved.filter(e => e.isAttributesSlot || e.tag === 'sound' || e.tag === 'print' || e.tag === 'direction');
  const tail = preserved.filter(e => e.tag === 'barline');

  if (targetStaff != null) {
    const entriesByStaff = {};
    for (let st = 1; st <= numStaves; st++) entriesByStaff[st] = [];
    let existingVoice = null;
    const otherVoices = new Set();

    for (const stream of sfSplitMeasureStreams(measure.entries)) {
      if (stream.staff === targetStaff) {
        for (const e of stream.entries) {
          if (!existingVoice && (e.kind === 'note' || e.kind === 'rest') && e.voice) existingVoice = e.voice;
        }
        continue;
      }
      const bucket = entriesByStaff[stream.staff] || (entriesByStaff[stream.staff] = []);
      if (bucket.length > 0 && stream.backup) bucket.push(stream.backup);
      for (const e of stream.entries) {
        if ((e.kind === 'note' || e.kind === 'rest') && e.voice) otherVoices.add(e.voice);
        bucket.push(e);
      }
    }

    let voice = existingVoice || (targetStaff === 1 ? '1' : '5');
    if (otherVoices.has(voice)) {
      const candidates = ['1', '5', '2', '6', '3', '7', '4', '8'];
      voice = candidates.find(v => !otherVoices.has(v)) || String(targetStaff + 4);
    }

    const restEntry = sfMakeEntry({
      kind: 'rest', partIndex, measureIndex, voice, staff: targetStaff,
      measureRest: true, durationDivs: expectedDivs, durationQ: expectedQ, type: 'whole'
    });
    entriesByStaff[targetStaff] = [restEntry];
    sfRebuildGrandStaffEntries(measure, numStaves, head, entriesByStaff, tail);
    sfReindexModelParts(model);
    sfRecalcMeasureOnsets(measure);
    return { ok: true, changed: true, entry: restEntry };
  }

  measure.entries = head.slice();
  let firstRest = null;
  for (let st = 1; st <= numStaves; st++) {
    if (st > 1) {
      measure.entries.push({
        id: sfNextEntryId(partIndex, measureIndex, measure),
        kind: 'backup',
        partIndex,
        measureIndex,
        durationDivs: expectedDivs,
        durationQ: expectedQ,
        targetDivs: 0,
        voice: null,
        staff: null,
        onsetQ: expectedQ,
        extraXml: ''
      });
    }
    const restEntry = sfMakeEntry({
      id: sfNextEntryId(partIndex, measureIndex, measure),
      kind: 'rest', partIndex, measureIndex,
      voice: String(st === 1 ? '1' : (st === 2 ? '5' : st)),
      staff: st, measureRest: true,
      durationDivs: expectedDivs, durationQ: expectedQ, type: 'whole'
    });
    if (!firstRest) firstRest = restEntry;
    measure.entries.push(restEntry);
  }
  for (const b of tail) measure.entries.push(b);

  sfReindexModelParts(model);
  sfRecalcMeasureOnsets(measure);
  return { ok: true, changed: true, entry: firstRest };
}

function sfGetDirectionText(entry) {
  if (!entry || entry.kind !== 'other' || entry.tag !== 'direction' || !entry.rawXml) return '';
  try {
    const el = sfParseXml(entry.rawXml);
    const w = sfXmlFindFirst(el, 'words');
    if (w) return sfXmlText(w).trim();
    const dyn = sfXmlFindFirst(el, 'dynamics');
    if (dyn) {
      const ch = sfXmlChildren(dyn)[0];
      return ch ? ch.tag : '';
    }
    return '';
  } catch {
    return '';
  }
}

function sfAddDirectionText(model, partIndex, measureIndex, text, opts) {
  const clean = String(text == null ? '' : text).trim();
  if (!clean) return { ok: false, changed: false, entry: null };
  const part = model && model.parts && model.parts[partIndex];
  const measure = part && part.measures && part.measures[measureIndex];
  if (!measure) return { ok: false, changed: false, entry: null };

  const o = opts || {};
  const cls = sfClassifyDirectionText(clean);
  const placement = o.placement || (cls.kind === 'dynamic' ? 'below' : 'above');
  const staff = o.staff || 1;
  const rawXml = sfBuildDirectionXml(cls, placement, staff);
  const id = sfNextEntryId(partIndex, measureIndex, measure);
  const dirEntry = {
    id,
    kind: 'other',
    partIndex,
    measureIndex,
    tag: 'direction',
    rawXml,
    markingKind: cls.kind,
    markingValue: cls.text,
    tempoBpm: 0,
    onsetQ: 0
  };

  let insertIdx = measure.entries.findIndex(e => !e.isAttributesSlot);
  if (insertIdx < 0) insertIdx = measure.entries.length;
  if (isFinite(o.onsetQ)) {
    const targetIdx = measure.entries.findIndex(e => (e.kind === 'note' || e.kind === 'rest') && e.onsetQ >= o.onsetQ - 1e-6);
    if (targetIdx >= 0) insertIdx = targetIdx;
  }

  measure.entries.splice(insertIdx, 0, dirEntry);
  sfRecalcMeasureOnsets(measure);
  return { ok: true, changed: true, entry: dirEntry };
}

function sfGetDirectionPlacement(entry) {
  if (!entry || entry.kind !== 'other' || entry.tag !== 'direction' || !entry.rawXml) return 'above';
  try {
    const el = sfParseXml(entry.rawXml);
    if (el.attrs && (el.attrs.placement === 'above' || el.attrs.placement === 'below')) {
      return el.attrs.placement;
    }
  } catch {}
  return entry.markingKind === 'dynamic' ? 'below' : 'above';
}

function sfSetDirectionPlacement(model, entryId, placement) {
  const found = sfFindEntry(model, entryId);
  if (!found || found.entry.kind !== 'other' || found.entry.tag !== 'direction') {
    return { ok: false, changed: false, entry: null };
  }
  const { entry } = found;
  const next = placement === 'below' ? 'below' : 'above';
  if (sfGetDirectionPlacement(entry) === next) return { ok: true, changed: false, entry };
  const el = sfParseXml(entry.rawXml);
  el.attrs = Object.assign({}, el.attrs || {}, { placement: next });
  entry.rawXml = sfSerializeXmlNode(el);
  return { ok: true, changed: true, entry };
}

function sfEditDirectionText(model, entryId, newText, opts) {
  const found = sfFindEntry(model, entryId);
  if (!found || found.entry.kind !== 'other' || found.entry.tag !== 'direction') {
    return { ok: false, changed: false, entry: null };
  }
  const { measure, entry, entryIndex } = found;
  const clean = String(newText == null ? '' : newText).trim();
  if (clean === '') {
    measure.entries.splice(entryIndex, 1);
    sfRecalcMeasureOnsets(measure);
    return { ok: true, changed: true, entry: null };
  }
  const el = sfParseXml(entry.rawXml);
  const cls = sfClassifyDirectionText(clean);
  entry.markingKind = cls.kind;
  entry.markingValue = cls.text;
  const placement = (opts && (opts.placement === 'above' || opts.placement === 'below'))
    ? opts.placement
    : (el.attrs.placement || (cls.kind === 'dynamic' ? 'below' : 'above'));
  const staffEl = sfXmlChild(el, 'staff');
  const staff = staffEl ? parseInt(sfXmlText(staffEl).trim(), 10) || 1 : 1;
  entry.rawXml = sfBuildDirectionXml(cls, placement, staff);
  return { ok: true, changed: true, entry };
}

// ---------- Split-Part Merging (OCR System-Label Drift Fix)
const SF_PART_ABBREVS = {
  s: 'soprano', sop: 'soprano', sopr: 'soprano', sopran: 'soprano', soprano: 'soprano',
  a: 'alto', alt: 'alto', alto: 'alto',
  t: 'tenor', ten: 'tenor', tenor: 'tenor', tenore: 'tenor', tenorc: 'tenor',
  b: 'bass', bas: 'bass', bass: 'bass', basso: 'bass',
  voice: 'voice',
  sa: 'soprano_alto',
  tb: 'tenor_bass',
  bar: 'baritone', bari: 'baritone', baritone: 'baritone',
  pno: 'piano', pn: 'piano', piano: 'piano',
  trp: 'trumpet', tpt: 'trumpet', trumpet: 'trumpet',
  cl: 'clarinet', clar: 'clarinet', clarinet: 'clarinet',
  fl: 'flute', flt: 'flute', flute: 'flute'
};

function sfNormPartName(name) {
  return String(name == null ? '' : name)
    .trim()
    .replace(/[.:,;]+$/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function sfPartNameAliasMatch(nameA, nameB) {
  const a = sfNormPartName(nameA);
  const b = sfNormPartName(nameB);
  if (!a || !b) return false;
  if (a === b) return true;

  // Bare number / roman numeral <-> "Part <n>" / "Pt <n>" / "Voice <n>" / "V <n>"
  const bareRe = /^(\d+|[ivx]+)$/;
  const prefRe = /^(?:part|pt|voice|v)\s+(\d+|[ivx]+)$/;
  const maBare = a.match(bareRe), mbPref = b.match(prefRe);
  if (maBare && mbPref && maBare[1] === mbPref[1]) return true;
  const mbBare = b.match(bareRe), maPref = a.match(prefRe);
  if (mbBare && maPref && mbBare[1] === maPref[1]) return true;

  // Abbreviation <-> full name (preserving optional trailing number/roman numeral)
  const splitNum = s => {
    const m = s.match(/^(.*?)(?:\s+(\d+|[ivx]+))?$/);
    return { base: (m && m[1]) || s, num: (m && m[2]) || '' };
  };
  const sa = splitNum(a), sb = splitNum(b);
  if (sa.num === sb.num) {
    const ca = SF_PART_ABBREVS[sa.base];
    const cb = SF_PART_ABBREVS[sb.base];
    if (ca && cb && ca === cb) return true;
  }
  // Single-digit Audiveris OCR typo: '5' <-> 's' / 'soprano' (when not matched as "Part 5")
  if (a === '5' && !sb.num && SF_PART_ABBREVS[sb.base] === 'soprano') return true;
  if (b === '5' && !sa.num && SF_PART_ABBREVS[sa.base] === 'soprano') return true;
  return false;
}

function sfIsGenericPartName(name) {
  const s = sfNormPartName(name);
  return !s || /^(?:voice|part\s*\d+|p\d+|\d+)$/i.test(s);
}

function sfChooseBetterPartName(nameA, nameB) {
  const a = String(nameA || '').trim();
  const b = String(nameB || '').trim();
  if (!a) return b;
  if (!b) return a;
  const aGen = sfIsGenericPartName(a), bGen = sfIsGenericPartName(b);
  if (aGen && !bGen) return b;
  if (bGen && !aGen) return a;
  const na = sfNormPartName(a), nb = sfNormPartName(b);
  const aBare = /^(\d+|[ivx]+)$/.test(na);
  const bBare = /^(\d+|[ivx]+)$/.test(nb);
  if (aBare && !bBare) return b;
  if (bBare && !aBare) return a;
  return b.length > a.length ? b : a;
}

function sfMeasureHasPlayableNotes(measure) {
  if (!measure || !measure.entries) return false;
  return measure.entries.some(e => e.kind === 'note' && !e.isRest);
}

function sfMeasureHasMergeContent(measure) {
  if (sfMeasureHasPlayableNotes(measure)) return true;
  if (!measure || !measure.entries) return false;
  return measure.entries.some(e => e.kind === 'other' && e.tag === 'direction' && !e.tempoBpm);
}

function sfReindexModelParts(model) {
  for (let pi = 0; pi < (model.parts || []).length; pi++) {
    const part = model.parts[pi];
    for (let mi = 0; mi < (part.measures || []).length; mi++) {
      const m = part.measures[mi];
      m.index = mi;
      for (let ei = 0; ei < (m.entries || []).length; ei++) {
        const e = m.entries[ei];
        e.partIndex = pi;
        e.measureIndex = mi;
        e.id = `p${pi}_m${mi}_e${ei}`;
      }
    }
  }
}

function sfSyncHeaderPartList(model, keepId, keepName, mergeId) {
  if (!model || !model.headerXml || !model.headerXml.trim()) return;
  try {
    const wrap = sfParseXml('<sf-hdr>' + model.headerXml + '</sf-hdr>');
    const pl = sfXmlChild(wrap, 'part-list');
    if (pl) {
      const nextChildren = [];
      for (const ch of pl.children || []) {
        if (ch.type === 'element' && ch.tag === 'score-part') {
          if (ch.attrs.id === mergeId) continue;
          if (ch.attrs.id === keepId) {
            const pn = sfXmlChild(ch, 'part-name');
            if (pn) pn.children = [{ type: 'text', text: keepName }];
          }
        }
        nextChildren.push(ch);
      }
      pl.children = nextChildren;
    }
    model.headerXml = (wrap.children || [])
      .filter(c => c.type === 'element')
      .map(sfSerializeXmlNode)
      .join('\n  ');
  } catch { /* keep headerXml untouched if malformed */ }
}

function sfMergeParts(model, keepIdx, mergeIdx) {
  const parts = model && model.parts;
  if (!Array.isArray(parts) || keepIdx === mergeIdx ||
      keepIdx < 0 || keepIdx >= parts.length || mergeIdx < 0 || mergeIdx >= parts.length) {
    return { ok: false, kept: null, merged: null };
  }
  const keepPart = parts[keepIdx];
  const mergePart = parts[mergeIdx];
  const oldKeepName = keepPart.name;
  const oldMergeName = mergePart.name;
  const betterName = sfChooseBetterPartName(oldKeepName, oldMergeName);
  keepPart.name = betterName;

  const minLen = Math.min(keepPart.measures.length, mergePart.measures.length);
  for (let mi = 0; mi < minLen; mi++) {
    const km = keepPart.measures[mi];
    const mm = mergePart.measures[mi];
    if (!sfMeasureHasPlayableNotes(km) && sfMeasureHasMergeContent(mm)) {
      const kDiv = km.divisions || 1;
      const mDiv = mm.divisions || 1;
      const nextDiv = sfLcm(kDiv, mDiv);
      const kScale = nextDiv / kDiv;
      const mScale = nextDiv / mDiv;
      km.divisions = nextDiv;

      const preserved = [];
      for (const e of km.entries || []) {
        if (sfIsStructuralEntry(e, false)) {
          if (kScale !== 1 && e.durationDivs) e.durationDivs = Math.round(e.durationDivs * kScale);
          preserved.push(e);
        }
      }
      const head = preserved.filter(e => e.isAttributesSlot || e.tag === 'sound' || e.tag === 'direction');
      const tail = preserved.filter(e => e.tag === 'barline');

      const copied = [];
      for (const e of mm.entries || []) {
        if (e.kind === 'note' || e.kind === 'rest' || e.kind === 'backup' || e.kind === 'forward' ||
            (e.kind === 'other' && e.tag === 'direction' && !e.tempoBpm)) {
          const clone = JSON.parse(JSON.stringify(e));
          if (mScale !== 1 && clone.durationDivs) {
            clone.durationDivs = Math.round(clone.durationDivs * mScale);
          }
          copied.push(clone);
        }
      }

      km.entries = head.concat(copied, tail);
      sfRecalcMeasureOnsets(km);
    }
  }

  parts.splice(mergeIdx, 1);
  sfReindexModelParts(model);
  sfSyncHeaderPartList(model, keepPart.id, betterName, mergePart.id);
  return { ok: true, kept: betterName, merged: oldMergeName };
}

function sfEffectivePartClefSign(part) {
  const measures = (part && part.measures) || [];
  for (let mi = 0; mi < measures.length; mi++) {
    const m = measures[mi];
    if (sfMeasureHasPlayableNotes(m) && m.clefs && m.clefs[0] && m.clefs[0].sign) {
      return m.clefs[0].sign;
    }
  }
  for (let mi = 0; mi < measures.length; mi++) {
    const m = measures[mi];
    if (m.hasClefAttr && m.clefs && m.clefs[0] && m.clefs[0].sign) {
      return m.clefs[0].sign;
    }
  }
  return null;
}

function sfPartsHavePlayableOverlap(a, b) {
  const minLen = Math.min((a.measures || []).length, (b.measures || []).length);
  for (let mi = 0; mi < minLen; mi++) {
    if (sfMeasureHasPlayableNotes(a.measures[mi]) && sfMeasureHasPlayableNotes(b.measures[mi])) {
      return true;
    }
  }
  return false;
}

function sfMergeSplitParts(model) {
  if (!model || !Array.isArray(model.parts) || model.parts.length < 2) {
    if (model) model.mergedParts = [];
    return model;
  }
  const mergedParts = [];
  let changed = true;
  while (changed) {
    changed = false;
    const parts = model.parts;
    for (let i = 0; i < parts.length && !changed; i++) {
      for (let j = i + 1; j < parts.length && !changed; j++) {
        const a = parts[i], b = parts[j];
        if (!sfPartNameAliasMatch(a.name, b.name)) continue;
        if ((a.staves || 1) !== (b.staves || 1)) continue;
        const clefA = sfEffectivePartClefSign(a);
        const clefB = sfEffectivePartClefSign(b);
        if (clefA && clefB && clefA !== clefB) continue;
        if (sfPartsHavePlayableOverlap(a, b)) continue;

        const res = sfMergeParts(model, i, j);
        if (res.ok) {
          mergedParts.push({ kept: res.kept, merged: res.merged });
          changed = true;
        }
      }
    }
  }

  // Pass 2: generic Audiveris fallback names (e.g. "Voice", "Part 2", "P2", "2").
  // Merge only when there is a UNIQUE non-overlapping same-clef candidate partner
  // so two same-clef parts (e.g. Soprano & Alto in treble) never merge ambiguously.
  const findGenericPartners = (parts, idx, clefs, generics) => {
    const clef = clefs[idx];
    if (!clef) return [];
    const a = parts[idx];
    const out = [];
    for (let k = 0; k < parts.length; k++) {
      if (k === idx) continue;
      if (!generics[idx] && !generics[k]) continue;
      const b = parts[k];
      if ((a.staves || 1) !== (b.staves || 1)) continue;
      if (!clefs[k] || clefs[k] !== clef) continue;
      if (sfPartsHavePlayableOverlap(a, b)) continue;
      out.push(k);
    }
    return out;
  };

  changed = true;
  while (changed) {
    changed = false;
    const parts = model.parts;
    const clefs = parts.map(sfEffectivePartClefSign);
    const generics = parts.map(p => sfIsGenericPartName(p.name));
    const partnerLists = parts.map((_, idx) => findGenericPartners(parts, idx, clefs, generics));

    for (let i = 0; i < parts.length && !changed; i++) {
      if (partnerLists[i].length !== 1) continue;
      const j = partnerLists[i][0];
      if (j <= i) continue;
      if (!generics[i] && !generics[j]) continue;
      if (partnerLists[j].length !== 1 || partnerLists[j][0] !== i) continue;

      const res = sfMergeParts(model, i, j);
      if (res.ok) {
        mergedParts.push({ kept: res.kept, merged: res.merged });
        changed = true;
      }
    }
  }

  model.mergedParts = mergedParts;
  return model;
}

// ---------- Measure Copy / Paste (All vs Rhythm-Only)
function sfStaffDisplayLabel(part, staffNum) {
  if (!staffNum) return null;
  const clef = sfResolveClefForStaff(part, 0, staffNum);
  if (clef && clef.sign === 'G') return 'Treble';
  if (clef && clef.sign === 'F') return 'Bass';
  if (clef && clef.sign === 'C' && clef.line === 4) return 'Tenor';
  if (clef && clef.sign === 'C') return 'Alto';
  return 'Staff ' + staffNum;
}

function sfCopyMeasures(model, partIndex, startMeasureIdx, endMeasureIdx, mode, staff) {
  const part = model && model.parts && model.parts[partIndex];
  if (!part || !Array.isArray(part.measures) || !part.measures.length) return null;

  const maxIdx = part.measures.length - 1;
  let a = Math.max(0, Math.min(maxIdx, Math.trunc(Number(startMeasureIdx) || 0)));
  let b = (endMeasureIdx === undefined || endMeasureIdx === null)
    ? a
    : Math.max(0, Math.min(maxIdx, Math.trunc(Number(endMeasureIdx) || 0)));
  if (a > b) { const t = a; a = b; b = t; }

  const copyMode = mode === 'rhythm' ? 'rhythm' : 'all';
  const targetStaff = staff != null ? Math.trunc(Number(staff)) : null;
  const copiedMeasures = [];

  for (let mi = a; mi <= b; mi++) {
    const m = part.measures[mi];
    const copiedEntries = [];
    const copyEntry = e => {
      if (copyMode === 'all') {
        if (e.kind === 'note' || e.kind === 'rest' || e.kind === 'backup' || e.kind === 'forward' ||
            (e.kind === 'other' && e.tag === 'direction' && !e.tempoBpm)) {
          copiedEntries.push(JSON.parse(JSON.stringify(e)));
        }
      } else if (e.kind === 'note' || e.kind === 'rest' || e.kind === 'backup' || e.kind === 'forward') {
        if (e.kind === 'note' && e.isChord) return;
        copiedEntries.push({
          kind: e.kind,
          isRest: !!e.isRest,
          measureRest: !!e.measureRest,
          isChord: false,
          spoken: !!e.spoken,
          voice: e.voice || '1',
          staff: e.staff || 1,
          durationDivs: e.durationDivs || 0,
          durationQ: e.durationQ || 0,
          type: e.type || null,
          dots: e.dots || 0,
          ties: Array.isArray(e.ties) ? e.ties.slice() : [],
          targetDivs: e.kind === 'backup' ? e.targetDivs : undefined,
          ...(e.isGap ? { isGap: true } : {})
        });
      }
    };
    if (targetStaff != null) {
      let wroteStream = false;
      for (const stream of sfSplitMeasureStreams(m.entries)) {
        if (stream.staff !== targetStaff) continue;
        if (wroteStream) {
          copiedEntries.push(stream.backup ? JSON.parse(JSON.stringify(stream.backup)) : {
            kind: 'backup', durationDivs: 0, durationQ: 0, targetDivs: 0, voice: null, staff: null, onsetQ: 0, extraXml: ''
          });
        }
        for (const e of stream.entries) copyEntry(e);
        wroteStream = true;
      }
    } else {
      for (const e of m.entries || []) copyEntry(e);
    }
    copiedMeasures.push({
      divisions: m.divisions || 1,
      number: m.number,
      entries: copiedEntries
    });
  }

  return {
    mode: copyMode,
    partIndex,
    partName: part.name || ('Part ' + (partIndex + 1)),
    staff: targetStaff,
    staffLabel: targetStaff != null ? sfStaffDisplayLabel(part, targetStaff) : null,
    count: copiedMeasures.length,
    startMeasureIndex: a,
    endMeasureIndex: b,
    startNumber: part.measures[a].number,
    endNumber: part.measures[b].number,
    measures: copiedMeasures
  };
}

function sfExtractLyricXml(extraXml) {
  if (!extraXml || !extraXml.trim()) return '';
  try {
    return sfParseExtraWrap(extraXml)
      .filter(c => c.type === 'element' && c.tag === 'lyric')
      .map(sfSerializeXmlNode)
      .join('');
  } catch {
    return '';
  }
}

function sfSetDirectionStaff(rawXml, destStaff) {
  if (!rawXml) return rawXml;
  if (/<staff>\s*\d+\s*<\/staff>/.test(rawXml)) {
    return rawXml.replace(/<staff>\s*\d+\s*<\/staff>/, `<staff>${destStaff}</staff>`);
  }
  return rawXml.replace(/<\/direction>/, `<staff>${destStaff}</staff></direction>`);
}

function sfPasteMeasures(model, clipboard, targetPartIndex, targetStartMeasureIdx, targetStaff) {
  const part = model && model.parts && model.parts[targetPartIndex];
  if (!part || !Array.isArray(part.measures) || !clipboard || !Array.isArray(clipboard.measures) || !clipboard.measures.length) {
    return { ok: false, changed: false, pastedCount: 0, startMeasureIndex: -1, endMeasureIndex: -1, firstEntryId: null };
  }
  const startMi = Math.trunc(Number(targetStartMeasureIdx) || 0);
  if (startMi < 0 || startMi >= part.measures.length) {
    return { ok: false, changed: false, pastedCount: 0, startMeasureIndex: -1, endMeasureIndex: -1, firstEntryId: null };
  }

  const numStaves = part.staves || 1;
  const clipHasMultiStaves = clipboard.staff == null && clipboard.measures.some(cm => {
    const staves = new Set();
    for (const se of cm.entries || []) {
      if (se.kind === 'note' || se.kind === 'rest' || (se.kind === 'forward' && se.staff)) {
        staves.add(sfGetEntryStaff(se));
      }
    }
    return staves.size > 1;
  });
  // One hand of a piano pasted onto a one-line part belongs to that line, whichever hand it came from.
  const handOntoLine = !clipHasMultiStaves && numStaves === 1 && clipboard.measures.some(cm =>
    (cm.entries || []).some(se => (se.kind === 'note' || se.kind === 'rest') && sfGetEntryStaff(se) > 1));
  const destStaff = handOntoLine || (!clipHasMultiStaves && numStaves > 1 && (targetStaff != null || clipboard.staff != null))
    ? Math.max(1, Math.min(numStaves, Math.trunc(Number(targetStaff != null ? targetStaff : clipboard.staff)) || 1))
    : null;
  const pasteMode = clipboard.mode === 'rhythm' ? 'rhythm' : 'all';
  const pastedCount = Math.min(clipboard.measures.length, part.measures.length - startMi);
  let firstEntryId = null;

  for (let k = 0; k < pastedCount; k++) {
    const mi = startMi + k;
    const srcM = clipboard.measures[k];
    const dstM = part.measures[mi];
    const srcDiv = srcM.divisions || 1;
    const dstDiv = dstM.divisions || 1;
    const nextDiv = sfLcm(srcDiv, dstDiv);
    const dstScale = nextDiv / dstDiv;
    const srcScale = nextDiv / srcDiv;
    dstM.divisions = nextDiv;
    sfDropMidClefs(dstM, destStaff);

    const preserved = [];
    const entriesByOtherStaff = {};
    const otherVoices = new Set();
    for (let st = 1; st <= numStaves; st++) entriesByOtherStaff[st] = [];

    const scaleEntry = e => {
      if (dstScale !== 1 && e.durationDivs) e.durationDivs = Math.round(e.durationDivs * dstScale);
      if (dstScale !== 1 && e.kind === 'backup' && typeof e.targetDivs === 'number' && isFinite(e.targetDivs)) {
        e.targetDivs = Math.round(e.targetDivs * dstScale);
      }
      if ((e.kind === 'note' || e.kind === 'rest') && !e.isGrace) {
        e.durationQ = (e.durationDivs || 0) / nextDiv;
      }
    };
    for (const e of dstM.entries || []) {
      scaleEntry(e);
      if (sfIsStructuralEntry(e)) {
        preserved.push(e);
      } else if (destStaff == null && pasteMode === 'rhythm' && e.kind === 'other') {
        preserved.push(e);
      }
    }
    if (destStaff != null) {
      for (const stream of sfSplitMeasureStreams(dstM.entries)) {
        if (stream.staff !== destStaff) {
          const bucket = entriesByOtherStaff[stream.staff] || (entriesByOtherStaff[stream.staff] = []);
          if (bucket.length > 0 && stream.backup) bucket.push(stream.backup);
          for (const e of stream.entries) {
            if ((e.kind === 'note' || e.kind === 'rest') && e.voice) otherVoices.add(e.voice);
            bucket.push(e);
          }
        } else if (pasteMode === 'rhythm') {
          for (const e of stream.entries) {
            if (e.kind === 'other') (entriesByOtherStaff[destStaff] || (entriesByOtherStaff[destStaff] = [])).push(e);
          }
        }
      }
    }
    const head = preserved.filter(e => e.tag !== 'barline');
    const tail = preserved.filter(e => e.tag === 'barline');

    const voiceRemap = {};
    const resolvePastedVoice = v => {
      const orig = String(v || (destStaff === 2 ? '5' : '1'));
      if (destStaff == null || (!otherVoices.has(orig) && !handOntoLine)) return orig;
      if (voiceRemap[orig]) return voiceRemap[orig];
      const candidates = destStaff === 1
        ? ['1', '2', '3', '4', '5', '6', '7', '8']
        : ['5', '6', '7', '8', '1', '2', '3', '4'];
      const picked = candidates.find(c => !otherVoices.has(c)) || String(destStaff + 10);
      voiceRemap[orig] = picked;
      otherVoices.add(picked);
      return picked;
    };

    let pastedEntries = [];
    if (pasteMode === 'all') {
      const tr = dstM.activeTranspose || part.transpose;
      const trSemis = sfTransposeSemis(tr);
      let wroteSrc = false;
      for (const se of srcM.entries || []) {
        if (destStaff != null && se.kind === 'backup' && !wroteSrc) continue;
        if (sfMidClefEntries([se]).length) continue;   // notes are pasted, not the clef they were read in
        const clone = JSON.parse(JSON.stringify(se));
        clone.partIndex = targetPartIndex;
        clone.measureIndex = mi;
        if (destStaff != null) {
          if (clone.kind === 'note' || clone.kind === 'rest' || clone.kind === 'forward') {
            clone.staff = destStaff;
            if (clone.voice || clone.kind !== 'forward') clone.voice = resolvePastedVoice(clone.voice);
          } else if (clone.kind === 'other' && clone.tag === 'direction') {
            clone.rawXml = sfSetDirectionStaff(clone.rawXml, destStaff);
          }
        }
        if (srcScale !== 1 && clone.durationDivs) {
          clone.durationDivs = Math.round(clone.durationDivs * srcScale);
        }
        if (srcScale !== 1 && clone.kind === 'backup' && typeof clone.targetDivs === 'number' && isFinite(clone.targetDivs)) {
          clone.targetDivs = Math.round(clone.targetDivs * srcScale);
        }
        if ((clone.kind === 'note' || clone.kind === 'rest') && !clone.isGrace) {
          clone.durationQ = clone.durationDivs / nextDiv;
        }
        if (clone.kind === 'note' && !clone.isRest && clone.step && isFinite(clone.octave)) {
          clone.midi = sfPitchToMidi(clone.step, clone.octave, clone.alter || 0);
          clone.soundingMidi = clone.midi !== null ? clone.midi + trSemis : null;
        }
        pastedEntries.push(clone);
        if (clone.kind !== 'backup') wroteSrc = true;
      }
    } else {
      const pitchedByVoice = {};
      for (const e of dstM.entries || []) {
        if (destStaff != null && sfGetEntryStaff(e) !== destStaff) continue;
        if (e.kind === 'note' && !e.isRest && !e.isChord && !e.isGrace && e.step && isFinite(e.octave)) {
          const vid = e.voice || '1';
          (pitchedByVoice[vid] || (pitchedByVoice[vid] = [])).push({
            step: e.step,
            octave: e.octave,
            alter: e.alter || 0,
            accidental: e.accidental || null,
            lyrics: Array.isArray(e.lyrics) ? JSON.parse(JSON.stringify(e.lyrics)) : [],
            lyricXml: sfExtractLyricXml(e.extraXml)
          });
        }
      }
      const existingStaffVoices = Object.keys(pitchedByVoice);
      const voiceCursor = {};
      const fifths = (dstM.key && dstM.key.fifths) || 0;
      const tr = dstM.activeTranspose || part.transpose;
      const trSemis = sfTransposeSemis(tr);
      const lastPastedNoteByVoice = {};
      let wroteSrc = false;

      for (const se of srcM.entries || []) {
        if (destStaff != null && se.kind === 'backup' && !wroteSrc) continue;
        if (se.kind === 'other') continue;   // only rhythms are pasted, not markings or clefs
        const divs = Math.round((se.durationDivs || 0) * srcScale);
        const durQ = divs / nextDiv;
        const vid = resolvePastedVoice(se.voice || '1');
        const staff = destStaff != null ? destStaff : (se.staff || 1);

        if (se.kind === 'backup' || se.kind === 'forward') {
          pastedEntries.push({
            id: '',
            kind: se.kind,
            partIndex: targetPartIndex,
            measureIndex: mi,
            durationDivs: divs,
            durationQ: durQ,
            targetDivs: se.kind === 'backup' && typeof se.targetDivs === 'number' ? Math.round(se.targetDivs * srcScale) : undefined,
            voice: se.voice ? vid : null,
            staff: destStaff != null ? destStaff : (se.staff || null),
            onsetQ: 0,
            ...(se.isGap ? { isGap: true } : {}),
            extraXml: ''
          });
          if (se.kind !== 'backup') wroteSrc = true;
          continue;
        }
        wroteSrc = true;
        if (se.isRest || se.kind === 'rest') {
          pastedEntries.push(sfMakeEntry({
            kind: 'rest', partIndex: targetPartIndex, measureIndex: mi,
            voice: vid, staff, measureRest: !!se.measureRest,
            durationDivs: divs, durationQ: durQ,
            type: se.type || sfInferBaseTypeFromQ(durQ, se.dots || 0), dots: se.dots || 0
          }));
          continue;
        }

        const pool = pitchedByVoice[vid] || (existingStaffVoices.length ? pitchedByVoice[existingStaffVoices[0]] : []) || [];
        const poolKey = pitchedByVoice[vid] ? vid : (existingStaffVoices[0] || vid);
        const curIdx = voiceCursor[poolKey] || 0;
        let pitchSpec;
        let lyricXml = '';
        let noteLyrics = [];
        if (curIdx < pool.length) {
          pitchSpec = pool[curIdx];
          lyricXml = pitchSpec.lyricXml || '';
          noteLyrics = Array.isArray(pitchSpec.lyrics) ? JSON.parse(JSON.stringify(pitchSpec.lyrics)) : [];
          voiceCursor[poolKey] = curIdx + 1;
        } else if (pool.length > 0) {
          pitchSpec = pool[pool.length - 1];
        } else {
          const def = sfDefaultPitchForRest(part, mi, 0, vid, staff);
          pitchSpec = {
            step: def.step,
            octave: def.octave,
            alter: sfKeyAlterForStep(fifths, def.step),
            accidental: null
          };
        }

        const midi = sfPitchToMidi(pitchSpec.step, pitchSpec.octave, pitchSpec.alter);
        const soundingMidi = midi !== null ? midi + trSemis : null;
        const rawTies = Array.isArray(se.ties) ? se.ties.filter(t => t === 'start' || t === 'stop') : [];
        const noteObj = sfMakeEntry({
          kind: 'note', partIndex: targetPartIndex, measureIndex: mi,
          voice: vid, staff,
          step: pitchSpec.step, octave: pitchSpec.octave, alter: pitchSpec.alter, accidental: pitchSpec.accidental,
          durationDivs: divs, durationQ: durQ,
          type: se.type || sfInferBaseTypeFromQ(durQ, se.dots || 0), dots: se.dots || 0,
          lyrics: noteLyrics, midi, soundingMidi,
          spoken: !!se.spoken, notehead: se.spoken ? 'x' : null, extraXml: lyricXml
        });

        const prevNote = lastPastedNoteByVoice[vid];
        if (prevNote && rawTies.includes('stop') && prevNote._wantTieStart && sfSameWrittenPitch(prevNote, noteObj)) {
          prevNote.ties.push('start');
          prevNote.extraXml = sfSyncNotationsTied(prevNote.extraXml, prevNote.ties);
          noteObj.ties.push('stop');
          noteObj.extraXml = sfSyncNotationsTied(noteObj.extraXml, noteObj.ties);
        }
        noteObj._wantTieStart = rawTies.includes('start');
        lastPastedNoteByVoice[vid] = noteObj;
        pastedEntries.push(noteObj);
      }

      for (const pe of pastedEntries) {
        if (pe && '_wantTieStart' in pe) delete pe._wantTieStart;
      }
    }

    if (destStaff != null) {
      entriesByOtherStaff[destStaff] = (entriesByOtherStaff[destStaff] || []).concat(pastedEntries);
      sfRebuildGrandStaffEntries(dstM, numStaves, head, entriesByOtherStaff, tail);
    } else {
      dstM.entries = head.concat(pastedEntries, tail);
    }
    sfReindexModelParts(model);
    sfRecalcMeasureOnsets(dstM);

    if (!firstEntryId) {
      const firstPlayable = (destStaff != null ? pastedEntries : dstM.entries)
        .find(e => e.kind === 'note' || e.kind === 'rest');
      if (firstPlayable) firstEntryId = firstPlayable.id;
    }
  }

  return {
    ok: true,
    changed: true,
    pastedCount,
    startMeasureIndex: startMi,
    endMeasureIndex: startMi + pastedCount - 1,
    firstEntryId
  };
}

function sfAllModelStaves(model) {
  const out = [];
  const parts = (model && model.parts) || [];
  for (let pi = 0; pi < parts.length; pi++) {
    const ns = Math.max(1, parts[pi].staves || 1);
    for (let st = 1; st <= ns; st++) out.push({ partIndex: pi, staff: st });
  }
  return out;
}

function sfCopyStaves(model, staves, startMeasureIdx, endMeasureIdx, mode) {
  const allStaves = sfAllModelStaves(model);
  if (!allStaves.length) return null;
  const orderOf = (pi, st) => allStaves.findIndex(x => x.partIndex === pi && x.staff === st);
  const seen = new Set();
  const picked = [];
  for (const s of Array.isArray(staves) ? staves : []) {
    const pi = Math.trunc(Number(s && s.partIndex) || 0);
    const part = model.parts[pi];
    if (!part) continue;
    const st = Math.max(1, Math.min(Math.max(1, part.staves || 1), Math.trunc(Number(s && s.staff) || 1)));
    const key = `${pi}:${st}`;
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push({ partIndex: pi, staff: st, orderIndex: orderOf(pi, st) });
  }
  if (!picked.length) picked.push({ ...allStaves[0], orderIndex: 0 });
  picked.sort((a, b) => a.orderIndex - b.orderIndex);

  const copyMode = mode === 'rhythm' ? 'rhythm' : 'all';
  const baseOrder = picked[0].orderIndex;
  const tracks = [];
  for (const p of picked) {
    const part = model.parts[p.partIndex];
    const staffArg = (part.staves || 1) > 1 ? p.staff : null;
    const clip = sfCopyMeasures(model, p.partIndex, startMeasureIdx, endMeasureIdx, copyMode, staffArg);
    if (!clip) continue;
    tracks.push({
      partIndex: p.partIndex,
      staff: p.staff,
      orderIndex: p.orderIndex,
      relOffset: p.orderIndex - baseOrder,
      partName: clip.partName,
      staffLabel: clip.staffLabel,
      clip
    });
  }
  if (!tracks.length) return null;
  const first = tracks[0].clip;
  return {
    isMultiStaff: tracks.length > 1,
    mode: copyMode,
    startMeasureIndex: first.startMeasureIndex,
    endMeasureIndex: first.endMeasureIndex,
    count: first.count,
    startNumber: first.startNumber,
    endNumber: first.endNumber,
    partIndex: first.partIndex,
    partName: tracks.length === 1 ? first.partName : `${tracks.length} staves`,
    staff: tracks.length === 1 ? first.staff : null,
    staffLabel: tracks.length === 1 ? first.staffLabel : null,
    tracks,
    measures: first.measures
  };
}

function sfPasteStaves(model, clipboard, targetStaves, targetStartMeasureIdx) {
  const allStaves = sfAllModelStaves(model);
  if (!allStaves.length || !clipboard) {
    return { ok: false, changed: false, pastedCount: 0, staffCount: 0, startMeasureIndex: -1, endMeasureIndex: -1, firstEntryId: null };
  }
  const tracks = Array.isArray(clipboard.tracks) && clipboard.tracks.length
    ? clipboard.tracks
    : (Array.isArray(clipboard.measures) && clipboard.measures.length
        ? [{ partIndex: clipboard.partIndex || 0, staff: clipboard.staff || 1, relOffset: 0, clip: clipboard }]
        : []);
  if (!tracks.length) {
    return { ok: false, changed: false, pastedCount: 0, staffCount: 0, startMeasureIndex: -1, endMeasureIndex: -1, firstEntryId: null };
  }

  const orderOf = (pi, st) => allStaves.findIndex(x => x.partIndex === pi && x.staff === st);
  const seen = new Set();
  const normTargets = [];
  for (const s of Array.isArray(targetStaves) ? targetStaves : []) {
    const pi = Math.trunc(Number(s && s.partIndex) || 0);
    const part = model.parts[pi];
    if (!part) continue;
    const st = Math.max(1, Math.min(Math.max(1, part.staves || 1), Math.trunc(Number(s && s.staff) || 1)));
    const key = `${pi}:${st}`;
    if (seen.has(key)) continue;
    seen.add(key);
    normTargets.push({ partIndex: pi, staff: st, orderIndex: orderOf(pi, st) });
  }
  if (!normTargets.length) normTargets.push({ ...allStaves[0], orderIndex: 0 });
  normTargets.sort((a, b) => a.orderIndex - b.orderIndex);

  const pairs = [];
  if (tracks.length === 1) {
    pairs.push({ track: tracks[0], dst: normTargets[0] });
  } else if (normTargets.length >= tracks.length) {
    for (let i = 0; i < tracks.length; i++) {
      pairs.push({ track: tracks[i], dst: normTargets[i] });
    }
  } else {
    const anchor = normTargets[0];
    const uniqueParts = [...new Set(tracks.map(t => t.partIndex))];
    const srcPart = model.parts[uniqueParts[0]];
    const anchorPart = model.parts[anchor.partIndex];
    const srcPartStaves = Math.max(1, (tracks[0].clip && tracks[0].clip.staff != null && srcPart ? srcPart.staves : tracks.length) || 1);
    const isCompleteGrand = uniqueParts.length === 1 && tracks.length === srcPartStaves && (anchorPart.staves || 1) >= tracks.length;
    if (isCompleteGrand) {
      for (let i = 0; i < tracks.length; i++) {
        pairs.push({ track: tracks[i], dst: { partIndex: anchor.partIndex, staff: i + 1 } });
      }
    } else {
      const maxRel = Math.max(...tracks.map(t => Math.max(0, Number(t.relOffset) || 0)));
      const startIdx = Math.min(anchor.orderIndex, Math.max(0, allStaves.length - 1 - maxRel));
      for (let i = 0; i < tracks.length; i++) {
        const rel = Math.max(0, Number(tracks[i].relOffset) || 0);
        const dstIdx = Math.min(allStaves.length - 1, startIdx + rel);
        pairs.push({ track: tracks[i], dst: allStaves[dstIdx] });
      }
    }
  }

  let anyChanged = false;
  let pastedCount = 0;
  let firstEntryId = null;
  let startMi = -1;
  let endMi = -1;
  for (const { track, dst } of pairs) {
    const dstPart = model.parts[dst.partIndex];
    if (!dstPart) continue;
    // Always the staff that was picked. A whole-piano clip still fills both hands (see sfPasteMeasures).
    const res = sfPasteMeasures(model, track.clip, dst.partIndex, targetStartMeasureIdx, dst.staff);
    if (res && res.ok && res.changed) {
      anyChanged = true;
      pastedCount = Math.max(pastedCount, res.pastedCount || 0);
      startMi = startMi < 0 ? res.startMeasureIndex : Math.min(startMi, res.startMeasureIndex);
      endMi = Math.max(endMi, res.endMeasureIndex);
      if (!firstEntryId && res.firstEntryId) firstEntryId = res.firstEntryId;
    }
  }

  return {
    ok: anyChanged,
    changed: anyChanged,
    pastedCount,
    staffCount: pairs.length,
    startMeasureIndex: startMi,
    endMeasureIndex: endMi,
    firstEntryId
  };
}

// ---------- MuseScore-Style Note Input & Chord Stacking
function sfStaffStepToPitch(clefSign, clefLine, stepsFromTopLine, keyFifths, accidentalOverride) {
  const sign = String(clefSign || 'G').toUpperCase();
  const line = parseInt(clefLine || (sign === 'F' ? 4 : sign === 'C' ? 3 : 2), 10);
  let topIdx = 5 * 7 + 3; // Treble G2: F5
  if (sign === 'F') topIdx = 3 * 7 + 5; // Bass F4: A3
  else if (sign === 'C' && line === 4) topIdx = 4 * 7 + 2; // Tenor C4: E4
  else if (sign === 'C') topIdx = 4 * 7 + 4; // Alto C3: G4

  const idx = Math.max(0, Math.min(9 * 7 + 4, topIdx - Math.round(Number(stepsFromTopLine) || 0)));
  const octave = Math.floor(idx / 7);
  const step = SF_STEPS[((idx % 7) + 7) % 7];

  let alter;
  let accidental = null;
  if (accidentalOverride === 'sharp') {
    alter = 1;
    accidental = 'sharp';
  } else if (accidentalOverride === 'flat') {
    alter = -1;
    accidental = 'flat';
  } else if (accidentalOverride === 'natural') {
    alter = 0;
    accidental = 'natural';
  } else {
    alter = sfKeyAlterForStep(keyFifths || 0, step);
  }

  const midi = sfPitchToMidi(step, octave, alter);
  const accGlyph = alter === 1 ? '♯' : (alter === -1 ? '♭' : '');
  return {
    step,
    octave,
    alter,
    accidental,
    midi,
    label: step + accGlyph + octave
  };
}

function sfDecomposeRestDivs(remDivs, divisions) {
  const units = [
    { type: 'whole',   dots: 0, q: 4 },
    { type: 'half',    dots: 1, q: 3 },
    { type: 'half',    dots: 0, q: 2 },
    { type: 'quarter', dots: 1, q: 1.5 },
    { type: 'quarter', dots: 0, q: 1 },
    { type: 'eighth',  dots: 1, q: 0.75 },
    { type: 'eighth',  dots: 0, q: 0.5 },
    { type: '16th',    dots: 1, q: 0.375 },
    { type: '16th',    dots: 0, q: 0.25 }
  ];
  const out = [];
  let left = Math.round(remDivs);
  for (const u of units) {
    const uDivs = Math.round(u.q * divisions);
    if (uDivs <= 0) continue;
    while (left >= uDivs) {
      out.push({ type: u.type, dots: u.dots, durationDivs: uDivs, durationQ: u.q });
      left -= uDivs;
    }
  }
  if (left > 0) {
    out.push({
      type: sfInferBaseTypeFromQ(left / divisions, 0),
      dots: 0,
      durationDivs: left,
      durationQ: left / divisions
    });
  }
  return out;
}

// Balance a Score Entry edit against the adjacent silence in this voice.
// The caller edits a copy so it can discard the whole edit if it doesn't fit.
function sfFitScoreEntry(model, entry, before, adjustRests) {
  const { partIndex, measureIndex, staff, voice } = entry;
  const found = sfFindEntry(model, entry.id);
  if (!found || !before) return false;
  const { measure, entryIndex } = found;
  const read = () => sfMeasureVoiceSum(model, partIndex, measureIndex, staff, voice);
  const limit = before.pickup ? before.sumQ : before.expectedQ;
  const delta = Math.round((read().occupiedQ - before.occupiedQ) * measure.divisions);
  if (adjustRests && delta !== 0) {
    const group = sfCollectChordGroup(measure, entryIndex);
    const at = measure.entries.indexOf(group[group.length - 1]) + 1;
    let remove = 0;
    let remainder = -delta;
    let remainingGap = null;
    if (delta > 0) {
      while (remainder < 0) {
        const silence = measure.entries[at + remove];
        const timedGap = silence?.kind === 'forward' && silence.voice && silence.staff;
        if ((!timedGap && silence?.kind !== 'rest') || silence.isGrace || silence.timeModification ||
          (silence.staff || 1) !== (staff || 1) || String(silence.voice || '1') !== String(voice || '1')) break;
        remainder += silence.durationDivs;
        if (timedGap && remainder > 0) remainingGap = { ...silence, durationDivs: remainder };
        remove++;
      }
    }
    if (remove || (remainder > 0 && before.sumQ <= limit + 0.01)) {
      const rests = remainingGap ? [] : sfDecomposeRestDivs(remainder, measure.divisions);
      const firstId = sfNextEntryId(partIndex, measureIndex, measure);
      const ordinal = Number(firstId.split('_e').pop());
      const replacement = rests.map((rest, i) => sfMakeEntry({
        ...rest, id: `p${partIndex}_m${measureIndex}_e${ordinal + i}`, kind: 'rest',
        partIndex, measureIndex, staff, voice
      }));
      if (remainingGap) replacement.push(remainingGap);
      measure.entries.splice(at, remove, ...replacement);
      sfRecalcMeasureOnsets(measure);
    }
  }
  const after = read();
  return after.sumQ <= Math.max(limit, before.sumQ) + 0.01 &&
    (!before.complete || after.complete);
}

// Cuts a rest or gap at a beat, so a note can start partway through it. The entry keeps the later part.
// Returns how many entries were added before it, or -1 if it can't be cut there.
function sfSplitSilenceAt(measure, entry, atQ) {
  const raw = (atQ - (Number(entry.onsetQ) || 0)) * measure.divisions;
  if (Math.abs(raw) < 0.01) return 0;
  // The beat can come from another part that counts in smaller steps than this bar does.
  const scale = [1, 2, 3, 4, 6, 8, 12].find(n => Math.abs(raw * n - Math.round(raw * n)) < 0.02);
  const first = Math.round(raw * scale);
  if (!scale || first <= 0 || first >= entry.durationDivs * scale || entry.timeModification) return -1;
  if (scale > 1) _sfScaleDivisions(measure, scale);
  const { partIndex, measureIndex, staff, voice } = entry;
  const before = entry.kind === 'forward'
    ? [sfMakeEntry({ kind: 'forward', partIndex, measureIndex, staff, voice, durationDivs: first, isGap: entry.isGap })]
    : sfDecomposeRestDivs(first, measure.divisions).map(r => sfMakeEntry({ ...r, kind: 'rest', partIndex, measureIndex, staff, voice }));
  measure.entries.splice(measure.entries.indexOf(entry), 0, ...before);
  entry.durationDivs -= first;
  entry.durationQ = entry.durationDivs / measure.divisions;
  entry.measureRest = false;
  return before.length;
}

// atQ: the beat (in quarters from the start of the bar) to start at, inside the target rest or gap.
function sfPlaceNoteAt(model, opts) {
  const o = opts || {};
  const pi = o.partIndex != null ? o.partIndex : 0;
  const mi = o.measureIndex != null ? o.measureIndex : 0;
  const part = model && model.parts && model.parts[pi];
  const measure = part && part.measures && part.measures[mi];
  if (!measure) return { ok: false, changed: false, entry: null };

  const baseType = o.type || 'quarter';
  const dots = o.dots ? 1 : 0;
  if (!SF_TYPE_TO_Q[baseType]) return { ok: false, changed: false, entry: null };

  const targetFound = o.targetEntryId ? sfFindEntry(model, o.targetEntryId) : null;
  let targetEntry = (targetFound && targetFound.measure === measure) ? targetFound.entry : null;
  let targetIdx = (targetFound && targetFound.measure === measure) ? targetFound.entryIndex : -1;
  if (o.atQ != null && (targetEntry?.kind === 'rest' || targetEntry?.kind === 'forward')) {
    const added = sfSplitSilenceAt(measure, targetEntry, o.atQ);
    if (added < 0) return { ok: false, changed: false, entry: null };
    targetIdx += added;
  }
  const durInfo = sfEnsureDivisionsForDuration(measure, baseType, dots);

  const staff = o.staff || (targetEntry && targetEntry.staff) || 1;
  let voice = o.voice || (targetEntry && targetEntry.voice) || null;
  if (!voice) {
    const firstOnStaff = measure.entries.find(e => (e.kind === 'note' || e.kind === 'rest') && (e.staff || 1) === staff);
    voice = (firstOnStaff && firstOnStaff.voice) || String(staff);
  }

  // If no target entry was specified and this voice has a forward gap with no notes/rests yet
  // (e.g. clicking anywhere in an empty bar that holds a gap), replace that gap instead of
  // appending after it and pushing the note to the right edge of the bar.
  if (!targetEntry) {
    const hasVoiceItem = measure.entries.some(e =>
      (e.kind === 'note' || e.kind === 'rest') && (e.staff || 1) === staff && String(e.voice || '1') === String(voice)
    );
    if (!hasVoiceItem) {
      const fwdIdx = measure.entries.findIndex(e =>
        e.kind === 'forward' && (e.durationDivs || 0) > 0 &&
        (e.staff || 1) === staff && (!e.voice || String(e.voice) === String(voice))
      );
      if (fwdIdx >= 0) {
        targetIdx = fwdIdx;
        targetEntry = measure.entries[fwdIdx];
      }
    }
  }

  const fifths = (measure.key && measure.key.fifths) || 0;
  const step = String(o.step || 'B').toUpperCase();
  const octave = isFinite(o.octave) ? Math.trunc(Number(o.octave)) : 4;
  const alter = (o.alter != null && isFinite(o.alter)) ? Math.trunc(Number(o.alter)) : sfKeyAlterForStep(fifths, step);
  const spoken = !!o.spoken;
  const tr = measure.activeTranspose || part.transpose;
  const trSemis = sfTransposeSemis(tr);

  const makeRestList = remDivs => sfDecomposeRestDivs(remDivs, measure.divisions).map(r => sfMakeEntry({
    kind: 'rest', partIndex: pi, measureIndex: mi, voice, staff,
    durationDivs: r.durationDivs, durationQ: r.durationQ, type: r.type, dots: r.dots
  }));

  if (o.addChord && targetEntry && targetEntry.kind === 'note' && !targetEntry.isRest) {
    const group = sfCollectChordGroup(measure, targetIdx);
    const existing = group.find(g => g.step === step && g.octave === octave && (Number(g.alter) || 0) === alter);
    if (existing) return { ok: true, changed: false, entry: existing };

    const chordBase = group[0];
    const lastChordEl = group[group.length - 1];
    const insertAt = measure.entries.indexOf(lastChordEl) + 1;
    const priorAlter = sfPriorActiveAlter(measure, insertAt, chordBase.staff || staff, step, octave);
    const acc = spoken ? null : (o.accidental !== undefined ? o.accidental : ((alter !== priorAlter) ? sfAlterToAccidental(alter) : null));
    const midi = sfPitchToMidi(step, octave, alter);
    const newTone = sfMakeEntry({
      kind: 'note', partIndex: pi, measureIndex: mi,
      voice: chordBase.voice || voice, staff: chordBase.staff || staff,
      isChord: true, step, octave, alter, accidental: acc,
      durationDivs: chordBase.durationDivs, durationQ: chordBase.durationQ,
      type: chordBase.type, dots: chordBase.dots,
      timeModification: chordBase.timeModification ? { ...chordBase.timeModification } : null,
      onsetQ: chordBase.onsetQ, midi, soundingMidi: midi !== null ? midi + trSemis : null,
      spoken, notehead: spoken ? 'x' : null
    });
    measure.entries.splice(insertAt, 0, newTone);
    sfReindexModelParts(model);
    sfRecalcMeasureOnsets(measure);
    return { ok: true, changed: true, entry: newTone };
  }

  if (targetEntry && targetEntry.kind === 'forward') {
    const oldDivs = targetEntry.durationDivs || 0;
    const newDivs = durInfo.durationDivs;
    const fVoice = o.voice || targetEntry.voice || voice;
    const fStaff = o.staff || targetEntry.staff || staff;
    const priorAlter = sfPriorActiveAlter(measure, targetIdx, fStaff, step, octave);
    const acc = spoken ? null : (o.accidental !== undefined ? o.accidental : ((alter !== priorAlter) ? sfAlterToAccidental(alter) : null));
    const midi = sfPitchToMidi(step, octave, alter);
    const placed = sfMakeEntry({
      kind: 'note', partIndex: pi, measureIndex: mi, voice: fVoice, staff: fStaff,
      step, octave, alter, accidental: acc,
      durationDivs: newDivs, durationQ: durInfo.newQ,
      type: baseType, dots, midi, soundingMidi: midi !== null ? midi + trSemis : null,
      spoken, notehead: spoken ? 'x' : null
    });
    const extras = [];
    if (oldDivs > newDivs) {
      if (o.editMode === 'entry') {
        extras.push(...sfDecomposeRestDivs(oldDivs - newDivs, measure.divisions).map(r => sfMakeEntry({
          kind: 'rest', partIndex: pi, measureIndex: mi, voice: fVoice, staff: fStaff,
          durationDivs: r.durationDivs, durationQ: r.durationQ, type: r.type, dots: r.dots
        })));
      } else {
        extras.push(sfMakeEntry({
          kind: 'forward', partIndex: pi, measureIndex: mi, voice: fVoice, staff: fStaff,
          durationDivs: oldDivs - newDivs, durationQ: (oldDivs - newDivs) / measure.divisions,
          isGap: true
        }));
      }
    }
    measure.entries.splice(targetIdx, 1, placed, ...extras);
    sfReindexModelParts(model);
    sfRecalcMeasureOnsets(measure);
    sfRebeamAround(measure, placed);
    return { ok: true, changed: true, entry: placed };
  }

  let restIdx = (targetEntry && targetEntry.kind === 'rest') ? targetIdx : -1;
  if (restIdx < 0 && !targetEntry) {
    const beats = (measure.time && measure.time.beats) || 4;
    const bt = (measure.time && measure.time.beatType) || 4;
    const expectedQ = beats * 4 / bt;
    restIdx = measure.entries.findIndex(e =>
      e.kind === 'rest' && (e.staff || 1) === staff &&
      (e.measureRest || (e.durationQ || 0) >= expectedQ - 0.01)
    );
  }

  if (restIdx >= 0) {
    const rEntry = measure.entries[restIdx];
    const oldDivs = rEntry.durationDivs || 0;
    const newDivs = durInfo.durationDivs;
    const priorAlter = sfPriorActiveAlter(measure, restIdx, staff, step, octave);
    const acc = spoken ? null : (o.accidental !== undefined ? o.accidental : ((alter !== priorAlter) ? sfAlterToAccidental(alter) : null));
    const midi = sfPitchToMidi(step, octave, alter);

    rEntry.kind = 'note';
    rEntry.isRest = false;
    rEntry.measureRest = false;
    rEntry.step = step;
    rEntry.octave = octave;
    rEntry.alter = alter;
    rEntry.accidental = acc;
    rEntry.durationDivs = newDivs;
    rEntry.durationQ = durInfo.newQ;
    rEntry.type = baseType;
    rEntry.dots = dots;
    rEntry.midi = midi;
    rEntry.soundingMidi = midi !== null ? midi + trSemis : null;
    rEntry.spoken = spoken;
    rEntry.notehead = spoken ? 'x' : null;
    rEntry.extraXml = sfStripRestIncompatibleXml(rEntry.extraXml);

    if (oldDivs > newDivs) {
      const remRests = makeRestList(oldDivs - newDivs);
      measure.entries.splice(restIdx + 1, 0, ...remRests);
    }
    sfReindexModelParts(model);
    sfRecalcMeasureOnsets(measure);
    sfRebeamAround(measure, rEntry);
    return { ok: true, changed: true, entry: rEntry };
  }

  if (targetEntry && targetEntry.kind === 'note') {
    const oldDivs = targetEntry.durationDivs || 0;
    const newDivs = durInfo.durationDivs;
    const priorAlter = sfPriorActiveAlter(measure, targetIdx, targetEntry.staff || staff, step, octave);
    const acc = spoken ? null : (o.accidental !== undefined ? o.accidental : ((alter !== priorAlter) ? sfAlterToAccidental(alter) : null));
    const midi = sfPitchToMidi(step, octave, alter);

    targetEntry.step = step;
    targetEntry.octave = octave;
    targetEntry.alter = alter;
    targetEntry.accidental = acc;
    targetEntry.midi = midi;
    targetEntry.soundingMidi = midi !== null ? midi + trSemis : null;
    targetEntry.spoken = spoken;
    targetEntry.notehead = spoken ? 'x' : null;

    const group = sfCollectChordGroup(measure, targetIdx);
    for (const g of group) {
      g.durationDivs = newDivs;
      g.durationQ = durInfo.newQ;
      g.type = baseType;
      g.dots = dots;
      g.extraXml = sfStripBeams(g.extraXml);
    }
    if (oldDivs > newDivs) {
      const lastGroupIdx = measure.entries.indexOf(group[group.length - 1]);
      const remRests = makeRestList(oldDivs - newDivs);
      measure.entries.splice(lastGroupIdx + 1, 0, ...remRests);
    }
    sfReindexModelParts(model);
    sfRecalcMeasureOnsets(measure);
    sfRebeamAround(measure, targetEntry);
    return { ok: true, changed: true, entry: targetEntry };
  }

  let insertAt = -1;
  for (let i = measure.entries.length - 1; i >= 0; i--) {
    const e = measure.entries[i];
    if ((e.kind === 'note' || e.kind === 'rest') && (e.voice || '1') === voice && (e.staff || 1) === staff) {
      insertAt = i + 1;
      break;
    }
  }
  // A clef waiting at the end of the notes applies to the note being added.
  const clefsHere = insertAt < 0 ? [] : sfMidClefEntries(measure.entries, staff);
  while (clefsHere.includes(measure.entries[insertAt])) insertAt++;
  let needsBackup = false;
  if (insertAt < 0) {
    const barIdx = measure.entries.findIndex(e => e.tag === 'barline' && !_sfClassifyBarline(e.rawXml).isLeft);
    insertAt = barIdx >= 0 ? barIdx : measure.entries.length;
    needsBackup = measure.entries.slice(0, insertAt).some(e =>
      ((e.kind === 'note' || e.kind === 'rest') && !e.isGrace) || (e.kind === 'forward' && (e.durationDivs || 0) > 0)
    );
  }
  const priorAlter = sfPriorActiveAlter(measure, insertAt, staff, step, octave);
  const acc = spoken ? null : (o.accidental !== undefined ? o.accidental : ((alter !== priorAlter) ? sfAlterToAccidental(alter) : null));
  const midi = sfPitchToMidi(step, octave, alter);
  const appended = sfMakeEntry({
    kind: 'note', partIndex: pi, measureIndex: mi, voice, staff,
    step, octave, alter, accidental: acc,
    durationDivs: durInfo.durationDivs, durationQ: durInfo.newQ,
    type: baseType, dots, midi, soundingMidi: midi !== null ? midi + trSemis : null,
    spoken, notehead: spoken ? 'x' : null
  });
  if (needsBackup) {
    const backup = sfMakeEntry({
      kind: 'backup', partIndex: pi, measureIndex: mi, durationDivs: 0, targetDivs: 0
    });
    measure.entries.splice(insertAt, 0, backup, appended);
  } else {
    measure.entries.splice(insertAt, 0, appended);
  }
  sfReindexModelParts(model);
  sfRecalcMeasureOnsets(measure);
  sfRebeamAround(measure, appended);
  return { ok: true, changed: true, entry: appended };
}

function sfStackChordNote(model, noteId, pitchOpts) {
  const found = sfFindEntry(model, noteId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { measure, entry, partIndex, measureIndex, entryIndex } = found;
  if (entry.kind !== 'note' || entry.isRest || entry.isGrace || !entry.step || !isFinite(entry.octave)) {
    return { ok: false, changed: false, entry: null };
  }

  const group = sfCollectChordGroup(measure, entryIndex);
  let topNote = group[0];
  for (const g of group) {
    if ((g.midi || 0) >= (topNote.midi || 0)) topNote = g;
  }

  const fifths = (measure.key && measure.key.fifths) || 0;
  let step, octave, alter;
  if (pitchOpts && pitchOpts.step && isFinite(pitchOpts.octave)) {
    step = String(pitchOpts.step).toUpperCase();
    octave = Math.trunc(Number(pitchOpts.octave));
    alter = (pitchOpts.alter != null && isFinite(pitchOpts.alter)) ? Math.trunc(Number(pitchOpts.alter)) : sfKeyAlterForStep(fifths, step);
  } else if (pitchOpts && pitchOpts.letter) {
    step = String(pitchOpts.letter).toUpperCase();
    if (SF_STEPS.indexOf(step) < 0) return { ok: false, changed: false, entry: null };
    alter = sfKeyAlterForStep(fifths, step);
    const topMidi = topNote.midi != null ? topNote.midi : sfPitchToMidi(topNote.step, topNote.octave, topNote.alter || 0);
    octave = topNote.octave;
    for (let oct = Math.max(0, topNote.octave); oct <= 8; oct++) {
      if (sfPitchToMidi(step, oct, alter) > topMidi) {
        octave = oct;
        break;
      }
    }
  } else {
    const topIdx = topNote.octave * 7 + SF_STEPS.indexOf(topNote.step);
    const nextIdx = Math.min(9 * 7 + 4, topIdx + 2);
    octave = Math.floor(nextIdx / 7);
    step = SF_STEPS[((nextIdx % 7) + 7) % 7];
    alter = sfKeyAlterForStep(fifths, step);
  }

  return sfPlaceNoteAt(model, {
    partIndex,
    measureIndex,
    staff: group[0].staff || 1,
    voice: group[0].voice || '1',
    targetEntryId: group[0].id,
    addChord: true,
    step,
    octave,
    alter,
    type: group[0].type || 'quarter',
    dots: group[0].dots || 0
  });
}

function sfRemoveEntry(model, entryId, opts) {
  const found = sfFindEntry(model, entryId);
  if (!found) return { ok: false, changed: false, entry: null };
  const { measure, entry, entryIndex } = found;
  if (entry.kind === 'other') {
    measure.entries.splice(entryIndex, 1);
    sfRecalcMeasureOnsets(measure);
    return { ok: true, changed: true, entry: null };
  }
  if (opts?.editMode && (entry.kind === 'note' || entry.kind === 'rest')) {
    const mode = entry.isGrace ? 'delete' : opts.editMode === 'entry' ? 'rest' : 'gap';
    return sfDeleteOrMakeRest(model, entryId, mode);
  }
  if (entry.kind === 'rest') {
    return sfDeleteOrMakeRest(model, entryId, 'delete');
  }
  if (entry.kind === 'note') {
    return sfDeleteOrMakeRest(model, entryId, (opts && opts.hard) ? 'delete' : 'rest');
  }
  return { ok: false, changed: false, entry: null };
}

function sfGetAdjacentEntryId(model, entryId, dir) {
  const found = sfFindEntry(model, entryId);
  if (!found) return null;
  const { part, measureIndex, entryIndex, entry } = found;
  const voice = String(entry.voice || '1');
  const staff = entry.staff || 1;
  const stepDir = dir < 0 ? -1 : 1;

  for (let mi = measureIndex; mi >= 0 && mi < part.measures.length; mi += stepDir) {
    const m = part.measures[mi];
    if (!m) continue;
    let ei = (mi === measureIndex)
      ? (entryIndex + stepDir)
      : (stepDir > 0 ? 0 : m.entries.length - 1);
    for (; ei >= 0 && ei < m.entries.length; ei += stepDir) {
      const e = m.entries[ei];
      if ((e.kind === 'note' || e.kind === 'rest') && !e.isGrace &&
          (e.staff || 1) === staff && String(e.voice || '1') === voice) {
        return e.id;
      }
    }
  }
  return null;
}

function sfGetNextEntryAfterDelete(model, entryId) {
  const found = sfFindEntry(model, entryId);
  if (!found) return { nextId: null, prevId: null };
  const { part, measure, measureIndex, entryIndex, entry } = found;
  const staff = entry.staff || 1;
  const voice = String(entry.voice || '1');
  const onsetQ = Number(entry.onsetQ) || 0;
  const chordGroup = (entry.kind === 'note' || entry.kind === 'rest')
    ? sfCollectChordGroup(measure, entryIndex)
    : [];
  const otherChordTone = chordGroup.length > 1 ? chordGroup.find(g => g.id !== entryId) : null;

  let nextId = null;
  for (let mi = measureIndex; mi < part.measures.length && !nextId; mi++) {
    const m = part.measures[mi];
    if (!m) continue;
    for (const e of m.entries || []) {
      if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord) continue;
      if ((e.staff || 1) !== staff || String(e.voice || '1') !== voice) continue;
      if (e.id === entryId) continue;
      if (mi > measureIndex || (Number(e.onsetQ) || 0) > onsetQ + 1e-4) {
        nextId = e.id;
        break;
      }
    }
  }

  let prevId = otherChordTone ? otherChordTone.id : null;
  if (!prevId) {
    for (let mi = measureIndex; mi >= 0 && !prevId; mi--) {
      const m = part.measures[mi];
      if (!m) continue;
      const list = m.entries || [];
      for (let i = list.length - 1; i >= 0; i--) {
        const e = list[i];
        if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord) continue;
        if ((e.staff || 1) !== staff || String(e.voice || '1') !== voice) continue;
        if (e.id === entryId) continue;
        if (mi < measureIndex || (Number(e.onsetQ) || 0) < onsetQ - 1e-4) {
          prevId = e.id;
          break;
        }
      }
    }
  }

  return { nextId, prevId };
}

function sfGetMeasureGaps(model, measureIndex) {
  const gaps = [];
  const parts = (model && model.parts) || [];
  for (let pi = 0; pi < parts.length; pi++) {
    const m = parts[pi].measures && parts[pi].measures[measureIndex];
    if (!m || !Array.isArray(m.entries)) continue;
    const beats = (m.time && m.time.beats) || 4;
    const bt = (m.time && m.time.beatType) || 4;
    const expectedQ = beats * 4 / bt;
    const streams = sfSplitMeasureStreams(m.entries);

    const voiceMeta = {};
    const ensureVoice = (st, vid) => {
      const k = `${st}:${vid}`;
      return voiceMeta[k] || (voiceMeta[k] = { staff: st, voice: vid, sumQ: 0, maxEndQ: 0, items: [] });
    };
    const rawForwards = [];
    for (const stream of streams) {
      const sStaff = stream.staff || 1;
      const sVoice = stream.voice || (sStaff === 2 ? '5' : '1');
      for (const e of stream.entries) {
        if (e.kind === 'forward' && (e.durationDivs || 0) > 0) {
          const st = e.staff || sStaff;
          const vid = e.voice ? String(e.voice) : sVoice;
          const vm = ensureVoice(st, vid);
          vm.maxEndQ = Math.max(vm.maxEndQ, (Number(e.onsetQ) || 0) + (Number(e.durationQ) || 0));
          rawForwards.push({ entry: e, entryIndex: m.entries.indexOf(e), staff: st, voice: vid, isVoiceless: !e.voice });
          continue;
        }
        if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord) continue;
        const st = e.staff || sStaff;
        const vid = String(e.voice || sVoice);
        const vm = ensureVoice(st, vid);
        vm.sumQ += Number(e.durationQ) || 0;
        vm.maxEndQ = Math.max(vm.maxEndQ, (Number(e.onsetQ) || 0) + (Number(e.durationQ) || 0));
        vm.items.push(e);
      }
    }

    const completeVoicesByStaff = {};
    for (const vm of Object.values(voiceMeta)) {
      if (!vm.items.length) continue;
      const isWholeRest = vm.items.length === 1 && vm.items[0].isRest && (
        vm.items[0].measureRest || (vm.items[0].type === 'whole' && !vm.items[0].dots)
      );
      const isComplete = isWholeRest || (Math.abs(vm.sumQ - expectedQ) <= 0.01 && Math.abs(vm.maxEndQ - expectedQ) <= 0.01);
      if (isComplete) {
        (completeVoicesByStaff[vm.staff] || (completeVoicesByStaff[vm.staff] = new Set())).add(vm.voice);
      }
    }

    for (const rf of rawForwards) {
      const e = rf.entry;
      const onsetQ = Number(e.onsetQ) || 0;
      const durQ = Number(e.durationQ) || ((e.durationDivs || 0) / (m.divisions || 1));
      const vm = voiceMeta[`${rf.staff}:${rf.voice}`];
      const completeSet = completeVoicesByStaff[rf.staff];
      const otherComplete = !!(completeSet && [...completeSet].some(v => v !== rf.voice));
      const isPolyOffset = !e.isGap && otherComplete && vm && vm.maxEndQ <= expectedQ + 0.01;
      const hasFollowingInVoice = !!(vm && vm.items.some(it => (Number(it.onsetQ) || 0) >= onsetQ + durQ - 0.01));
      const voiceOverflows = !!(vm && vm.maxEndQ > expectedQ + 0.01);
      gaps.push({
        id: e.id,
        partIndex: pi,
        measureIndex,
        entryIndex: rf.entryIndex,
        staff: rf.staff,
        voice: rf.voice,
        onsetQ,
        durationQ: durQ,
        durationDivs: e.durationDivs || 0,
        beatNumber: Math.round((onsetQ * bt / 4 + 1) * 100) / 100,
        durationBeats: Math.round((durQ * bt / 4) * 100) / 100,
        beats,
        beatType: bt,
        expectedQ,
        isVoiceless: rf.isVoiceless,
        isExplicitGap: !!e.isGap,
        isPolyOffset,
        hasFollowingInVoice,
        voiceOverflows
      });
    }
  }
  return gaps;
}

function sfFillGapWithRests(model, gapId) {
  const found = sfFindEntry(model, gapId);
  if (!found || found.entry.kind !== 'forward' || !(found.entry.durationDivs > 0)) {
    return { ok: false, changed: false, entry: null };
  }
  const { measure, partIndex, measureIndex, entryIndex, entry } = found;
  const streams = sfSplitMeasureStreams(measure.entries);
  const owner = streams.find(s => s.entries.includes(entry));
  const staff = entry.staff || (owner && owner.staff) || 1;
  const voice = entry.voice ? String(entry.voice) : ((owner && owner.voice) || (staff === 2 ? '5' : '1'));
  const rests = sfDecomposeRestDivs(entry.durationDivs, measure.divisions || 1).map(r => sfMakeEntry({
    kind: 'rest', partIndex, measureIndex, staff, voice,
    durationDivs: r.durationDivs, durationQ: r.durationQ, type: r.type, dots: r.dots
  }));
  if (!rests.length) return { ok: false, changed: false, entry: null };
  measure.entries.splice(entryIndex, 1, ...rests);
  sfReindexModelParts(model);
  sfRecalcMeasureOnsets(measure);
  return { ok: true, changed: true, entry: rests[0] };
}

function sfRemoveGap(model, gapId, opts) {
  const found = sfFindEntry(model, gapId);
  if (!found || found.entry.kind !== 'forward') {
    return { ok: false, changed: false };
  }
  const gap = sfGetMeasureGaps(model, found.measureIndex).find(g => g.id === gapId);
  if (gap && gap.hasFollowingInVoice && !gap.voiceOverflows && !(opts && opts.forceShift)) {
    return { ok: false, changed: false, needsConfirmShift: true };
  }
  const { measure, entryIndex } = found;
  measure.entries.splice(entryIndex, 1);
  sfReindexModelParts(model);
  sfRecalcMeasureOnsets(measure);
  return { ok: true, changed: true };
}

function sfSwapMeasureVoices(model, partIndex, measureIndex, staff, v1, v2) {
  const part = model && model.parts && model.parts[partIndex];
  const measure = part && part.measures && part.measures[measureIndex];
  if (!measure || !Array.isArray(measure.entries)) return { ok: false, changed: false };
  const st = staff || 1;
  const a = String(v1 || '1');
  const b = String(v2 || '2');
  if (a === b) return { ok: true, changed: false };
  let changed = false;
  for (const e of measure.entries) {
    if ((e.kind !== 'note' && e.kind !== 'rest' && e.kind !== 'forward') || (e.staff || 1) !== st) continue;
    const ev = String(e.voice || '1');
    if (ev === a) { e.voice = b; changed = true; }
    else if (ev === b) { e.voice = a; changed = true; }
  }
  if (changed) {
    sfReindexModelParts(model);
    sfRecalcMeasureOnsets(measure);
  }
  return { ok: true, changed };
}

function sfNormalizeStaffVoices(model, partIndex, measureIndex, staff) {
  const part = model && model.parts && model.parts[partIndex];
  const measure = part && part.measures && part.measures[measureIndex];
  if (!measure || !Array.isArray(measure.entries)) return { ok: false, changed: false };
  const st = staff || 1;
  const beats = (measure.time && measure.time.beats) || 4;
  const bt = (measure.time && measure.time.beatType) || 4;
  const expectedQ = beats * 4 / bt;
  const byVoice = new Map();
  for (const e of measure.entries) {
    if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || (e.staff || 1) !== st) continue;
    const vid = String(e.voice || '1');
    let info = byVoice.get(vid);
    if (!info) { info = { midis: [], maxEndQ: 0 }; byVoice.set(vid, info); }
    if (!e.isChord) info.maxEndQ = Math.max(info.maxEndQ, (Number(e.onsetQ) || 0) + (Number(e.durationQ) || 0));
    if (e.kind === 'note' && !e.isRest && typeof e.midi === 'number' && isFinite(e.midi)) info.midis.push(e.midi);
  }
  const voices = [...byVoice.keys()].sort((x, y) => Number(x) - Number(y) || x.localeCompare(y));
  if (voices.length !== 2) return { ok: true, changed: false };
  const v1 = voices[0], v2 = voices[1];
  const i1 = byVoice.get(v1), i2 = byVoice.get(v2);
  if (!i1.midis.length || !i2.midis.length) return { ok: true, changed: false };
  if (i1.maxEndQ > expectedQ + 0.01 || i2.maxEndQ > expectedQ + 0.01) return { ok: true, changed: false };
  const med = arr => { const s = arr.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  if (med(i1.midis) < med(i2.midis)) {
    return sfSwapMeasureVoices(model, partIndex, measureIndex, st, v1, v2);
  }
  return { ok: true, changed: false };
}

// The other end of a note's tie, by pitch and exact time, whatever voices sound around it.
function _sfTiedNote(part, measureIndex, note, dir) {
  const [mine, theirs] = dir > 0 ? ['start', 'stop'] : ['stop', 'start'];
  if (!note.ties?.includes(mine)) return null;
  const start = e => Number(e.onsetQ) || 0, end = e => start(e) + (Number(e.durationQ) || 0);
  const tied = mi => (part.measures[mi]?.entries || []).filter(e => e !== note && e.kind === 'note' && !e.isGrace &&
    (e.staff || 1) === (note.staff || 1) && e.ties?.includes(theirs) && sfSameWrittenPitch(e, note));
  const ownVoiceFirst = list => list.find(e => String(e.voice || '1') === String(note.voice || '1')) || list[0] || null;
  const here = tied(measureIndex).filter(e => Math.abs(dir > 0 ? start(e) - end(note) : end(e) - start(note)) < 0.01);
  if (here.length) return ownVoiceFirst(here);
  if (dir < 0 && start(note) > 0.01) return null;
  const beside = tied(measureIndex + dir);
  if (dir > 0) return ownVoiceFirst(beside.filter(e => start(e) < 0.01));
  const lastEnd = Math.max(...beside.map(end));
  return ownVoiceFirst(beside.filter(e => end(e) > lastEnd - 0.01));
}

// Puts notes over a rest or gap their voice already has at that beat, keeping what is left of it on
// both sides. false: that voice has no silence there long enough, or already has a note in the way.
function _sfPlaceInSilence(measure, notes, onsetDivs, durDivs) {
  const { staff, voice, partIndex, measureIndex } = notes[0];
  const from = e => Math.round((Number(e.onsetQ) || 0) * measure.divisions);
  const busy = measure.entries.some(e => e.kind === 'note' && !e.isGrace && String(e.voice) === String(voice) &&
    (e.staff || 1) === (staff || 1) && from(e) < onsetDivs + durDivs && from(e) + e.durationDivs > onsetDivs);
  const isSilence = e => (e.kind === 'rest' || e.kind === 'forward') && !e.isGrace && !e.timeModification &&
    e.voice && String(e.voice) === String(voice) && (e.staff || 1) === (staff || 1);
  const first = busy || !durDivs ? -1 : measure.entries.findIndex(e => isSilence(e) && from(e) <= onsetDivs && from(e) + e.durationDivs > onsetDivs);
  if (first < 0) return false;
  let silence = measure.entries[first], last = first;
  while (from(measure.entries[last]) + measure.entries[last].durationDivs < onsetDivs + durDivs) {
    if (!measure.entries[last + 1] || !isSilence(measure.entries[last + 1])) return false;
    last++;
  }
  if (last > first) {   // several rests in a row: treat the ones under the note as one
    const run = measure.entries.slice(first, last + 1), gap = run.find(e => e.kind === 'forward');
    const total = run.reduce((sum, e) => sum + e.durationDivs, 0);
    silence = sfMakeEntry({ kind: gap ? 'forward' : 'rest', partIndex, measureIndex, staff, voice, durationDivs: total,
      durationQ: total / measure.divisions, onsetQ: silence.onsetQ, isGap: gap?.isGap });
    measure.entries.splice(first, run.length, silence);
  }
  if (silence.kind === 'rest' && notes[0].timeModification) {
    // What is left beside a triplet note is no ordinary rest, so leave a gap to fill.
    const gap = sfMakeEntry({ kind: 'forward', partIndex, measureIndex, staff, voice,
      durationDivs: silence.durationDivs, durationQ: silence.durationQ, onsetQ: silence.onsetQ, isGap: true });
    measure.entries[measure.entries.indexOf(silence)] = gap;
    silence = gap;
  }
  if (sfSplitSilenceAt(measure, silence, onsetDivs / measure.divisions) < 0) return false;
  const left = silence.durationDivs - durDivs;
  const after = !left ? [] : silence.kind === 'forward'
    ? [sfMakeEntry({ kind: 'forward', partIndex, measureIndex, staff, voice, durationDivs: left, isGap: silence.isGap })]
    : sfDecomposeRestDivs(left, measure.divisions).map(r => sfMakeEntry({ ...r, kind: 'rest', partIndex, measureIndex, staff, voice }));
  measure.entries.splice(measure.entries.indexOf(silence), 1, ...notes, ...after);
  return true;
}

// Gets a note ready to leave its chord. Words, beams, slurs, staccatos and so on belong to the chord.
function _sfLeaveChord(entry, chord) {
  const stays = entry.isChord ? chord[0] : chord[1];
  if (!entry.isChord) _sfTransferChordHeadProps(entry, stays, chord);
  else if (entry.lyrics?.length && !stays.lyrics?.length) stays.lyrics = entry.lyrics.map(l => ({ ...l }));
  const notations = /<notations\b[^>]*>([\s\S]*?)<\/notations>/g;
  const marks = [...String(entry.extraXml || '').matchAll(notations)].map(m => m[1]).join('')
    .replace(/<(tied|tuplet)\b[^>]*\/>|<tuplet\b[^>]*>[\s\S]*?<\/tuplet>/g, '').trim();
  const xml = String(stays.extraXml || '');
  if (marks && !xml.includes(marks)) {
    stays.extraXml = /<\/notations>/.test(xml) ? xml.replace('</notations>', () => `${marks}</notations>`) : `${xml}<notations>${marks}</notations>`;
  }
  entry.isChord = false;
  entry.lyrics = [];
  entry.extraXml = sfStripRestIncompatibleXml(String(entry.extraXml || '').replace(notations, ''));
}

// onlyNote: take just this note out of its chord; the rest of the chord stays where it is.
function sfMoveEntryToVoice(model, entryId, targetVoice, onlyNote) {
  const found = sfFindEntry(model, entryId);
  if (!found || (found.entry.kind !== 'note' && found.entry.kind !== 'rest')) {
    return { ok: false, changed: false, entry: null };
  }
  const { measure, partIndex, measureIndex, entry, entryIndex } = found;
  const st = entry.staff || 1;
  const oldVoice = String(entry.voice || '1');
  const nextVoice = String(targetVoice || (oldVoice === '1' ? '2' : '1'));
  if (oldVoice === nextVoice) return { ok: true, changed: false, entry };

  const div = measure.divisions || 1;
  const chord = entry.kind === 'note' ? sfCollectChordGroup(measure, entryIndex) : [entry];
  const split = !!onlyNote && chord.length > 1;
  const group = split ? [entry] : chord;
  const startIdx = measure.entries.indexOf(group[0]);
  const durDivs = group[0].durationDivs || 0;
  const onsetDivs = Math.round((Number(group[0].onsetQ) || 0) * div);

  // Replace the moved group in its old voice with a forward gap (or rests) of equal duration so later notes keep their beat.
  const joins = entry.kind === 'note' && !entry.isGrace && measure.entries.find(e => e.kind === 'note' && !e.isGrace && !e.isChord &&
    String(e.voice || '1') === nextVoice && (e.staff || 1) === st && Math.abs((Number(e.onsetQ) || 0) - (Number(entry.onsetQ) || 0)) < 0.01);
  const joinGroup = joins ? sfCollectChordGroup(measure, measure.entries.indexOf(joins)) : [];
  const endQ = e => (Number(e.onsetQ) || 0) + (Number(e.durationQ) || 0);
  const inTheWay = entry.kind === 'note' && !entry.isGrace && !joins && measure.entries.some(e => e.kind === 'note' && !e.isGrace &&
    String(e.voice || '1') === nextVoice && (e.staff || 1) === st && (Number(e.onsetQ) || 0) < endQ(group[0]) - 0.01 && endQ(e) > (Number(group[0].onsetQ) || 0) + 0.01);
  if (inTheWay) return { ok: false, changed: false, entry, reason: 'overlap' };
  if (joinGroup.some(g => group.some(n => sfSameWrittenPitch(g, n)))) return { ok: false, changed: false, entry, reason: 'same-note' };

  // A tie can't reach across voices.
  for (const g of group) {
    const nextPartner = _sfTiedNote(found.part, measureIndex, g, 1), prevPartner = _sfTiedNote(found.part, measureIndex, g, -1);
    if (nextPartner) { sfRemoveTieType(g, 'start'); sfRemoveTieType(nextPartner, 'stop'); }
    if (prevPartner) { sfRemoveTieType(g, 'stop'); sfRemoveTieType(prevPartner, 'start'); }
  }
  if (split) _sfLeaveChord(entry, chord);
  const clones = group.map(g => Object.assign({}, g, { voice: nextVoice }));
  if (split) {
    measure.entries.splice(startIdx, 1);
  } else if (durDivs > 0) {
    const gap = sfMakeEntry({
      kind: 'forward', partIndex, measureIndex, staff: st, voice: oldVoice,
      durationDivs: durDivs, durationQ: durDivs / div
    });
    measure.entries.splice(startIdx, group.length, gap);
  } else {
    measure.entries.splice(startIdx, group.length);
  }

  if (joins) {
    // That voice already has a note on this beat: stack them, at the length it has.
    const { durationDivs, durationQ, type, dots, timeModification } = joins;
    const verse = l => String(l.number || '1'), taken = new Set(joinGroup.flatMap(g => (g.lyrics || []).map(verse)));
    const words = clones.flatMap(c => c.lyrics || []).filter(l => !taken.has(verse(l)));
    if (words.length) joins.lyrics = [...(joins.lyrics || []), ...words.map(l => ({ ...l }))];
    for (const c of clones) {
      Object.assign(c, { isChord: true, lyrics: [], durationDivs, durationQ, type, dots, timeModification: timeModification ? { ...timeModification } : null });
      c.extraXml = sfStripRestIncompatibleXml(c.extraXml).replace(/<tuplet\b[^>]*\/>|<tuplet\b[^>]*>[\s\S]*?<\/tuplet>/g, '');
    }
    measure.entries.splice(measure.entries.indexOf(joinGroup[joinGroup.length - 1]) + 1, 0, ...clones);
  }
  if (joins || _sfPlaceInSilence(measure, clones, onsetDivs, durDivs)) {
    sfReindexModelParts(model);
    sfRecalcMeasureOnsets(measure);
    return { ok: true, changed: true, entry: clones[0] };
  }

  // Insert a backup to the target onset (or append a new stream for targetVoice) and place the moved group at the exact beat.
  const barIdx = measure.entries.findIndex(e => e.tag === 'barline' && !_sfClassifyBarline(e.rawXml).isLeft);
  const insertAt = barIdx >= 0 ? barIdx : measure.entries.length;
  const inserted = [];
  inserted.push(sfMakeEntry({
    kind: 'backup', partIndex, measureIndex, durationDivs: 0, targetDivs: 0
  }));
  if (onsetDivs > 0) {
    inserted.push(sfMakeEntry({
      kind: 'forward', partIndex, measureIndex, staff: st, voice: nextVoice,
      durationDivs: onsetDivs, durationQ: onsetDivs / div
    }));
  }
  inserted.push(...clones);
  measure.entries.splice(insertAt, 0, ...inserted);
  sfReindexModelParts(model);
  sfRecalcMeasureOnsets(measure);
  return { ok: true, changed: true, entry: clones[0] };
}

function sfBuildTapMap(model, osmdMeasureList, instruments, svgRoot) {
  const byNoteId = new Map();
  const entries = [];
  if (!model || !Array.isArray(osmdMeasureList)) return { byNoteId, entries, ties: [] };

  for (let mi = 0; mi < osmdMeasureList.length; mi++) {
    const staffs = osmdMeasureList[mi] || [];
    const usedIds = new Set();

    for (let gmIdx = 0; gmIdx < staffs.length; gmIdx++) {
      const gm = staffs[gmIdx];
      if (!gm) continue;
      if (gm.ParentStaff && gm.ParentStaff.ParentInstrument && gm.ParentStaff.ParentInstrument.Visible === false) {
        continue;
      }

      const pi = sfResolvePartIndex(model, gm, gmIdx, instruments);
      const part = model.parts[pi];
      if (!part) continue;
      const measure = part.measures[mi];
      if (!measure) continue;

      const staffNum = (gm.ParentStaff && gm.ParentStaff.Id) || gm.staffIndex || 1;
      const candidates = [];
      for (let ei = 0; ei < measure.entries.length; ei++) {
        const e = measure.entries[ei];
        if ((e.kind === 'note' || e.kind === 'rest') && !e.isGrace) {
          candidates.push({ entry: e, ei });
        }
      }

      for (const se of gm.staffEntries || []) {
        const seTs = (se.relInMeasureTimestamp && isFinite(se.relInMeasureTimestamp.RealValue))
          ? se.relInMeasureTimestamp.RealValue * 4
          : ((se.sourceStaffEntry && se.sourceStaffEntry.Timestamp && isFinite(se.sourceStaffEntry.Timestamp.RealValue))
            ? se.sourceStaffEntry.Timestamp.RealValue * 4
            : (typeof se.onsetQ === 'number' ? se.onsetQ : NaN));

        for (const gve of se.graphicalVoiceEntries || []) {
          const rawVid = (gve.parentVoiceEntry && gve.parentVoiceEntry.ParentVoice && gve.parentVoiceEntry.ParentVoice.VoiceId != null)
            ? gve.parentVoiceEntry.ParentVoice.VoiceId
            : (gve.voiceId != null ? gve.voiceId : null);
          const vid = rawVid != null ? String(rawVid) : '';

          for (const gn of gve.notes || []) {
            const sn = gn.sourceNote || gn;
            const isRest = typeof sn.isRest === 'function'
              ? !!sn.isRest()
              : (sn.isRest === true || sn.isRestFlag === true || (!sn.Pitch && !sn.pitch && sn.midi == null && sn.halfTone == null));
            const midiCands = isRest ? [] : sfExtractOsmdMidiCandidates(sn);
            const gnOnsetQ = isFinite(seTs)
              ? seTs
              : ((sn.VoiceEntry && sn.VoiceEntry.Timestamp && isFinite(sn.VoiceEntry.Timestamp.RealValue))
                ? sn.VoiceEntry.Timestamp.RealValue * 4
                : (typeof sn.onsetQ === 'number' ? sn.onsetQ : NaN));
            const durQ = (sn.Length && isFinite(sn.Length.RealValue))
              ? sn.Length.RealValue * 4
              : (typeof sn.durationQ === 'number' ? sn.durationQ : NaN);

            let best = null;
            let bestCost = Infinity;

            for (const c of candidates) {
              const e = c.entry;
              if (usedIds.has(e.id)) continue;
              if (e.isRest !== isRest) continue;

              let cost = c.ei * 1e-4;
              if (isFinite(gnOnsetQ)) {
                const dt = Math.abs(e.onsetQ - gnOnsetQ);
                if (dt > 0.25) continue;
                cost += dt * 100;
              }
              if (vid && e.voice !== vid) {
                cost += 5;
              }
              if (part.staves > 1 && e.staff !== staffNum) {
                cost += 10;
              }
              if (!isRest && midiCands.length && e.midi !== null) {
                let minPitchDiff = Infinity;
                for (let k = 0; k < midiCands.length; k++) {
                  const m = midiCands[k];
                  // Match against written MIDI first, also accept sounding MIDI if OSMD transposed pitch
                  const dWritten = Math.abs(m - e.midi) + (k > 0 ? 0.01 : 0);
                  const dSound = e.soundingMidi !== null ? (Math.abs(m - e.soundingMidi) + 0.05) : Infinity;
                  const d = Math.min(dWritten, dSound);
                  if (d < minPitchDiff) minPitchDiff = d;
                }
                cost += minPitchDiff * 20;
              }
              if (isFinite(durQ)) {
                cost += Math.abs(e.durationQ - durQ) * 2;
              }

              if (cost < bestCost) {
                bestCost = cost;
                best = e;
              }
            }

            if (!best) continue;
            usedIds.add(best.id);

            const staveSvgEl = (typeof gn.getSVGGElement === 'function')
              ? gn.getSVGGElement()
              : (gn.svgEl || null);
            const noteheads = (typeof gn.getNoteheadSVGs === 'function')
              ? gn.getNoteheadSVGs()
              : (staveSvgEl && typeof staveSvgEl.querySelectorAll === 'function'
                  ? Array.from(staveSvgEl.querySelectorAll('.vf-notehead'))
                  : []);
            const isChordVisual = ((gve.notes && gve.notes.length > 1) || noteheads.length > 1) && noteheads.length > 1;
            const nhIdx = (typeof gn.vfnoteIndex === 'number' && gn.vfnoteIndex >= 0 && gn.vfnoteIndex < noteheads.length)
              ? gn.vfnoteIndex
              : -1;
            const svgEl = (isChordVisual && nhIdx >= 0) ? noteheads[nhIdx] : staveSvgEl;
            if (isChordVisual && svgEl !== staveSvgEl && staveSvgEl && typeof staveSvgEl.removeAttribute === 'function') {
              staveSvgEl.removeAttribute('data-sf-note');
            }
            if (svgEl && typeof svgEl.setAttribute === 'function') {
              svgEl.setAttribute('data-sf-note', best.id);
              svgEl.setAttribute('data-sf-measure', String(mi));
              svgEl.setAttribute('data-sf-kind', best.isRest ? 'rest' : 'note');
              if (isChordVisual && nhIdx >= 0) svgEl.setAttribute('data-sf-chord', '1');
            }

            const rec = {
              noteId: best.id,
              partIndex: pi,
              measureIndex: mi,
              voice: best.voice,
              isRest: best.isRest,
              onsetQ: best.onsetQ,
              midi: best.midi,
              entry: best,
              gn,
              gm,
              se,
              svgEl
            };
            byNoteId.set(best.id, rec);
            entries.push(rec);
          }
        }
      }
    }
  }

  const ties = [];
  if (svgRoot && typeof svgRoot.querySelectorAll === 'function') {
    const textEls = Array.from(svgRoot.querySelectorAll('text'));
    const taggedTexts = new Set();
    const getBox = el => {
      if (!el) return null;
      if (typeof el.getBoundingClientRect === 'function') return el.getBoundingClientRect();
      if (typeof el.getBBox === 'function') {
        const b = el.getBBox();
        return { left: b.x, right: b.x + b.width, top: b.y, bottom: b.y + b.height, width: b.width, height: b.height };
      }
      return null;
    };

    const normSvgTxt = s => String(s || '')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .trim()
      .replace(/-+$/, '')
      .trim();

    // Tag rendered lyric <text> elements near matched notes (all verses)
    for (const rec of entries) {
      if (rec.isRest || !rec.svgEl) continue;
      const noteBox = getBox(rec.svgEl);
      if (!noteBox) continue;
      const verseItems = [];
      if (Array.isArray(rec.entry.lyrics) && rec.entry.lyrics.length) {
        const sorted = rec.entry.lyrics.slice().sort((a, b) => (Number(a.number) || 1) - (Number(b.number) || 1));
        for (const lyr of sorted) {
          if (lyr && lyr.text) verseItems.push({ verse: Number(lyr.number) || 1, text: lyr.text });
        }
      } else {
        const lyr1 = sfGetNoteLyric(rec.entry, 1);
        if (lyr1) verseItems.push({ verse: 1, text: lyr1 });
      }
      if (!verseItems.length) continue;

      for (const vi of verseItems) {
        const cleanLyr = normSvgTxt(vi.text);
        if (!cleanLyr) continue;
        let bestText = null;
        let bestDist = Infinity;
        for (const tEl of textEls) {
          if (taggedTexts.has(tEl)) continue;
          const tNorm = normSvgTxt(tEl.textContent);
          if (!tNorm || tNorm !== cleanLyr) continue;
          const tBox = getBox(tEl);
          if (!tBox) continue;
          const dx = Math.abs((tBox.left + tBox.width / 2) - (noteBox.left + noteBox.width / 2));
          const dy = tBox.top - noteBox.bottom;
          if (dx <= 48 && dy >= -10 && dy <= 200) {
            const d = dx + Math.abs(dy) * 0.25;
            if (d < bestDist) { bestDist = d; bestText = tEl; }
          }
        }
        if (bestText) {
          taggedTexts.add(bestText);
          bestText.setAttribute('data-sf-lyric', rec.noteId);
          bestText.setAttribute('data-sf-lyric-verse', String(vi.verse));
          bestText.setAttribute('data-sf-measure', String(rec.measureIndex));
        }
      }
    }

    const dynEls = Array.from(svgRoot.querySelectorAll('.vf-dynamics, g[class*="dynamic"]'));

    // Tag rendered direction <words> & <dynamics> elements inside each measure's x-span
    for (let mi = 0; mi < osmdMeasureList.length; mi++) {
      const staffs = osmdMeasureList[mi] || [];
      let mLeft = Infinity, mRight = -Infinity;
      for (const rec of entries) {
        if (rec.measureIndex !== mi || !rec.svgEl) continue;
        const b = getBox(rec.svgEl);
        if (b) {
          if (b.left < mLeft) mLeft = b.left;
          if (b.right > mRight) mRight = b.right;
        }
      }
      if (!isFinite(mLeft)) {
        for (const gm of staffs) {
          const gEl = gm && typeof gm.getSVGGElement === 'function' ? gm.getSVGGElement() : null;
          const b = getBox(gEl);
          if (b) {
            if (b.left < mLeft) mLeft = b.left;
            if (b.right > mRight) mRight = b.right;
          }
        }
      }
      if (!isFinite(mLeft)) continue;

      for (const part of model.parts || []) {
        const m = part.measures && part.measures[mi];
        if (!m) continue;
        for (const e of m.entries || []) {
          if (e.kind !== 'other' || e.tag !== 'direction') continue;
          const txt = sfGetDirectionText(e);
          const normTxt = normSvgTxt(txt);
          const isDynamic = e.markingKind === 'dynamic' || (e.rawXml && e.rawXml.includes('<dynamics'));
          const metroMatch = (!normTxt && e.rawXml) ? e.rawXml.match(/<per-minute>\s*([^<]+?)\s*<\/per-minute>/) : null;
          const metroBpm = metroMatch ? metroMatch[1].trim() : '';
          let matchedEl = null;

          if (normTxt) {
            for (const tEl of textEls) {
              if (taggedTexts.has(tEl)) continue;
              if (normSvgTxt(tEl.textContent) !== normTxt) continue;
              const tBox = getBox(tEl);
              if (tBox && tBox.left >= mLeft - 36 && tBox.left <= mRight + 36) {
                matchedEl = tEl;
                break;
              }
            }
          }
          if (!matchedEl && metroBpm) {
            const metroRe = new RegExp('(?:^|[=♩♪]\\s*)' + metroBpm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:\\b|$)');
            for (const tEl of textEls) {
              if (taggedTexts.has(tEl)) continue;
              const tNorm = normSvgTxt(tEl.textContent);
              if (!tNorm || !metroRe.test(tNorm)) continue;
              const tBox = getBox(tEl);
              if (tBox && tBox.left >= mLeft - 36 && tBox.left <= mRight + 36) {
                matchedEl = tEl;
                break;
              }
            }
          }
          if (!matchedEl && isDynamic) {
            for (const dEl of dynEls) {
              if (taggedTexts.has(dEl)) continue;
              const dBox = getBox(dEl);
              if (dBox && dBox.left >= mLeft - 36 && dBox.left <= mRight + 36) {
                matchedEl = dEl;
                break;
              }
            }
          }
          if (matchedEl) {
            taggedTexts.add(matchedEl);
            matchedEl.setAttribute('data-sf-dir', e.id);
            matchedEl.setAttribute('data-sf-measure', String(mi));
          }
        }
      }
    }

    // Tag rendered header / credit / title / composer <text> elements
    const hdrItems = sfGetHeaderTexts(model);
    if (hdrItems.length) {
      const normHdr = s => normSvgTxt(s).replace(/\s+/g, ' ').toLowerCase();
      for (const tEl of textEls) {
        if (taggedTexts.has(tEl)) continue;
        if (tEl.getAttribute && (tEl.getAttribute('data-sf-lyric') || tEl.getAttribute('data-sf-dir'))) continue;
        const tRaw = (tEl.textContent || '').trim();
        const tNorm = normHdr(tRaw);
        if (!tNorm) continue;
        const hit = hdrItems.find(h => {
          const hNorm = normHdr(h.text);
          if (!hNorm) return false;
          if (hNorm === tNorm) return true;
          return tNorm.length >= 3 && (hNorm.includes(tNorm) || tNorm.includes(hNorm));
        });
        if (hit) {
          taggedTexts.add(tEl);
          tEl.setAttribute('data-sf-header', '1');
          tEl.setAttribute('data-sf-header-text', hit.text);
        }
      }
    }

    // Tag rendered tie SVG arcs (.vf-stavetie, g[class*="tie"], path[class*="tie"])
    const tieStarts = entries.filter(r => !r.isRest && r.svgEl && Array.isArray(r.entry.ties) && r.entry.ties.includes('start'));
    if (tieStarts.length) {
      const rawTieEls = Array.from(svgRoot.querySelectorAll('.vf-stavetie, g[class*="tie"], path[class*="tie"]'));
      const tieElSet = new Set(rawTieEls);
      for (const tieEl of rawTieEls) {
        const cls = String((tieEl.getAttribute && tieEl.getAttribute('class')) || (tieEl.className && tieEl.className.baseVal) || tieEl.className || '').toLowerCase();
        if (cls.includes('slur')) continue;
        if (tieEl.parentElement && tieElSet.has(tieEl.parentElement)) continue;
        const tBox = getBox(tieEl);
        if (!tBox) continue;
        const tx = tBox.left;
        const ty = tBox.top + (tBox.height || 0) / 2;
        let bestRec = null;
        let bestDist = Infinity;
        for (const rec of tieStarts) {
          const nBox = getBox(rec.svgEl);
          if (!nBox) continue;
          const nx = nBox.left + (nBox.width || 0) / 2;
          const ny = nBox.top + (nBox.height || 0) / 2;
          const d = Math.abs(tx - nx) + Math.abs(ty - ny) * 1.5;
          if (d < bestDist && d <= 200) {
            bestDist = d;
            bestRec = rec;
          }
        }
        if (bestRec) {
          tieEl.setAttribute('data-sf-tie', bestRec.noteId);
          tieEl.setAttribute('data-sf-measure', String(bestRec.measureIndex));
          ties.push({ noteId: bestRec.noteId, measureIndex: bestRec.measureIndex, el: tieEl, entry: bestRec.entry });
        }
      }
    }
  }

  return { byNoteId, entries, ties };
}

// ---------- Consistency Passes: OCR Lyric Cleanup, Signature Consensus, Rhythm Auto-Fix
function sfLevenshtein(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = new Array(n + 1);
  let cur = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev; prev = cur; cur = tmp;
  }
  return prev[n];
}

function sfMatchCase(sourceWord, targetLower) {
  if (!sourceWord) return targetLower;
  if (sourceWord === sourceWord.toUpperCase() && /[A-Z]/.test(sourceWord)) {
    return targetLower.toUpperCase();
  }
  if (sourceWord[0] === sourceWord[0].toUpperCase() && sourceWord.slice(1) === sourceWord.slice(1).toLowerCase()) {
    return targetLower[0].toUpperCase() + targetLower.slice(1);
  }
  return targetLower;
}

function sfCleanOcrLyrics(model, pdfVocabulary) {
  const fixes = [];
  if (!model || !Array.isArray(model.parts)) return { fixedCount: 0, fixes };

  const vocabSet = new Set();
  const vocabList = [];
  if (Array.isArray(pdfVocabulary)) {
    for (const rawW of pdfVocabulary) {
      const w = String(rawW || '').trim().toLowerCase();
      if (w && !vocabSet.has(w)) {
        vocabSet.add(w);
        vocabList.push(w);
      }
    }
  }

  for (const part of model.parts) {
    for (const m of part.measures || []) {
      for (const e of m.entries || []) {
        if (e.kind !== 'note' || e.isRest || !Array.isArray(e.lyrics) || !e.lyrics.length) continue;
        for (const lyr of e.lyrics) {
          const before = lyr.text;
          if (!before) continue;

          // Strip stray OCR noise characters
          let cleaned = before.replace(/[|`~•]/g, '');
          // Preserve real contractions (e.g. I’m -> I'm if in vocab), otherwise strip stray curly quotes inside letters
          if (/([A-Za-z])[\u2018\u2019]([A-Za-z])/.test(cleaned)) {
            const asApos = cleaned.replace(/([A-Za-z])[\u2018\u2019]([A-Za-z])/g, "$1'$2");
            if (vocabSet.has(asApos.toLowerCase())) {
              cleaned = asApos;
            } else if (!vocabSet.size || !vocabSet.has(cleaned.toLowerCase())) {
              cleaned = cleaned.replace(/([A-Za-z])[\u2018\u2019]([A-Za-z])/g, '$1$2');
            }
          }

          if (vocabList.length) {
            const tokMatch = cleaned.match(/^([^A-Za-z]*)([A-Za-z][A-Za-z'-]*)([^A-Za-z]*)$/);
            if (tokMatch) {
              const lead = tokMatch[1], core = tokMatch[2], trail = tokMatch[3];
              const coreLower = core.toLowerCase();
              if (core.length >= 4 && !vocabSet.has(coreLower)) {
                const maxDist = core.length >= 5 ? 2 : 1;
                let bestDist = maxDist + 1;
                let bestWords = [];
                for (const vw of vocabList) {
                  if (Math.abs(vw.length - coreLower.length) > maxDist) continue;
                  const d = sfLevenshtein(coreLower, vw);
                  if (d < bestDist) {
                    bestDist = d;
                    bestWords = [vw];
                  } else if (d === bestDist) {
                    bestWords.push(vw);
                  }
                }
                if (bestWords.length === 1 && bestDist <= maxDist) {
                  cleaned = lead + sfMatchCase(core, bestWords[0]) + trail;
                }
              }
            }
          }

          if (cleaned !== before) {
            lyr.text = cleaned;
            fixes.push({ entryId: e.id, before, after: cleaned });
          }
        }
      }
    }
  }

  return { fixedCount: fixes.length, fixes };
}

function sfReconcileMeasureUnmarkedPitches(m, oldFifths, newFifths, partTranspose) {
  if (oldFifths === newFifths || !m || !Array.isArray(m.entries)) return 0;
  const trSemis = m.activeTranspose ? sfTransposeSemis(m.activeTranspose) : sfTransposeSemis(partTranspose);
  let updated = 0;
  for (const e of m.entries) {
    if (e.kind !== 'note' || e.isRest || e.spoken || !e.step || !isFinite(e.octave)) continue;
    if (!e.accidental && (e.alter || 0) === sfKeyAlterForStep(oldFifths, e.step)) {
      e.alter = sfKeyAlterForStep(newFifths, e.step);
      e.midi = sfPitchToMidi(e.step, e.octave, e.alter);
      e.soundingMidi = e.midi !== null ? e.midi + trSemis : null;
      updated++;
    }
  }
  return updated;
}

function sfNormalizeSpuriousBassOctaveClefs(model) {
  if (!model || !Array.isArray(model.parts)) return 0;
  if (!Array.isArray(model.autoRepairs)) model.autoRepairs = [];
  let fixedCount = 0;

  for (const part of model.parts) {
    const measures = part.measures || [];
    const partTr = sfTransposeSemis(part.transpose);
    const activeSpurious = {};
    let prevClefs = null;

    for (let mi = 0; mi < measures.length; mi++) {
      const m = measures[mi];
      if (!m) continue;
      const mTr = m.activeTranspose ? sfTransposeSemis(m.activeTranspose) : partTr;
      let clearedHere = false;

      if (Array.isArray(m.clefs)) {
        for (const c of m.clefs) {
          if (!c) continue;
          const st = c.number || 1;
          if (c.sign === 'F' && Number(c.octaveChange) === -1) {
            c.octaveChange = 0;
            activeSpurious[st] = true;
            clearedHere = true;
          } else if (m.hasClefAttr) {
            activeSpurious[st] = false;
          }
        }
      }

      const entries = m.entries || [];
      for (const e of entries) {
        if (!e) continue;
        if (e.kind === 'other' && e.tag === 'attributes' && e.rawXml && /<clef\b/i.test(e.rawXml)) {
          let updatedXml = e.rawXml.replace(/<clef\b[^>]*>[\s\S]*?<\/clef>/gi, (blk) => {
            if (!/<sign>\s*F\s*<\/sign>/i.test(blk) || !/<clef-octave-change>\s*-1\s*<\/clef-octave-change>/i.test(blk)) {
              const numM = blk.match(/number\s*=\s*["'](\d+)["']/i);
              const st = numM ? (parseInt(numM[1], 10) || 1) : 1;
              activeSpurious[st] = false;
              return blk;
            }
            const numM = blk.match(/number\s*=\s*["'](\d+)["']/i);
            const st = numM ? (parseInt(numM[1], 10) || 1) : 1;
            activeSpurious[st] = true;
            clearedHere = true;
            return blk.replace(/<clef-octave-change>\s*-1\s*<\/clef-octave-change>/i, '');
          });
          if (updatedXml !== e.rawXml) e.rawXml = updatedXml;
          continue;
        }
        if (e.kind === 'note' && !e.isRest && !e.spoken && isFinite(e.octave)) {
          const st = e.staff || 1;
          if (activeSpurious[st]) {
            e.octave = Number(e.octave) + 1;
            const nextMidi = sfPitchToMidi(e.step, e.octave, e.alter || 0);
            if (nextMidi !== null) {
              e.midi = nextMidi;
              e.soundingMidi = nextMidi + mTr;
            }
          }
        }
      }

      if (mi > 0 && m.hasClefAttr && prevClefs && Array.isArray(m.clefs) && m.clefs.length === prevClefs.length) {
        const sameAll = m.clefs.every((c) => {
          const pc = prevClefs.find(p => p && p.number === c.number);
          return pc && c.sign === pc.sign && c.line === pc.line && (c.octaveChange || 0) === (pc.octaveChange || 0);
        });
        if (sameAll) m.hasClefAttr = false;
      }

      if (clearedHere) {
        fixedCount++;
        model.autoRepairs.push({
          kind: 'bass_octave_clef',
          measureNumber: m.number || String(mi + 1),
          partName: part.name || 'Part',
          detail: 'Changed spurious bass 8vb clef to standard bass clef'
        });
      }
      if (Array.isArray(m.clefs) && m.clefs.length) {
        prevClefs = Object.values(sfClefsAtBarEnd(m));
      }
    }
  }
  return fixedCount;
}

function sfStripRedundantTimeAttrs(model) {
  if (!model || !Array.isArray(model.parts)) return 0;
  let stripped = 0;
  for (const part of model.parts) {
    const measures = part.measures || [];
    let prevB = null;
    let prevBt = null;
    for (let mi = 0; mi < measures.length; mi++) {
      const m = measures[mi];
      if (!m || !m.time) continue;
      const b = m.time.beats || 4;
      const bt = m.time.beatType || 4;
      if (mi > 0 && m.hasTimeAttr && b === prevB && bt === prevBt) {
        m.hasTimeAttr = false;
        stripped++;
      }
      prevB = b;
      prevBt = bt;
    }
  }
  return stripped;
}

function sfStabilizeKeySignatures(model, hints) {
  if (!model || !Array.isArray(model.parts)) return 0;
  if (!Array.isArray(model.autoRepairs)) model.autoRepairs = [];
  model.stabilizedKeyMeasures = 0;
  if (!model.parts.length) return 0;

  const keyMode = hints && hints.keyMode ? hints.keyMode : 'auto';
  if (keyMode === 'changes') return 0;
  const rawFifths = hints && hints.keyFifths;
  const hasExplicitKey = rawFifths !== null && rawFifths !== undefined && rawFifths !== '' &&
    Number.isInteger(Number(rawFifths)) && Number(rawFifths) >= -7 && Number(rawFifths) <= 7;
  const explicitFifths = hasExplicitKey ? Number(rawFifths) : null;

  const byTrans = new Map();
  for (const part of model.parts) {
    const trChrom = (part.transpose && part.transpose.chromatic) || 0;
    if (!byTrans.has(trChrom)) byTrans.set(trChrom, []);
    byTrans.get(trChrom).push(part);
  }

  let repairedCount = 0;
  for (const [trChrom, group] of byTrans.entries()) {
    let maxMeasures = 0;
    for (const part of group) {
      if (part.measures && part.measures.length > maxMeasures) maxMeasures = part.measures.length;
    }
    if (!maxMeasures) continue;

    const counts = {};
    let totalPM = 0;
    const distinctFifths = new Set();
    let disagreementMeasures = 0;

    for (let mi = 0; mi < maxMeasures; mi++) {
      const barFifths = new Set();
      for (const part of group) {
        const m = part.measures && part.measures[mi];
        if (!m || !m.key) continue;
        const f = m.key.fifths || 0;
        counts[f] = (counts[f] || 0) + 1;
        totalPM++;
        distinctFifths.add(f);
        barFifths.add(f);
      }
      if (barFifths.size >= 2) disagreementMeasures++;
    }

    if (!hasExplicitKey && (distinctFifths.size < 2 || totalPM === 0)) continue;

    const uniq = Array.from(distinctFifths);
    let targetFifths;
    if (hasExplicitKey && (byTrans.size === 1 || trChrom === 0)) {
      targetFifths = explicitFifths;
    } else if (hasExplicitKey) {
      // Shift concert fifths to written fifths for transposing parts in a mixed-transposition score.
      const semiToFifths = { 0: 0, 7: 1, 2: 2, 9: 3, 4: 4, 11: 5, 6: 6, 5: -1, 10: -2, 3: -3, 8: -4, 1: -5 };
      const deltaSemis = ((-trChrom) % 12 + 12) % 12;
      let shifted = explicitFifths + (semiToFifths[deltaSemis] || 0);
      while (shifted > 7) shifted -= 12;
      while (shifted < -7) shifted += 12;
      targetFifths = shifted;
    } else if (keyMode === 'single') {
      uniq.sort((a, b) => (counts[b] - counts[a]) || (Math.abs(b) - Math.abs(a)));
      targetFifths = uniq[0];
    } else {
      let revisitCount = 0;
      for (const part of group) {
        const visited = new Set();
        let prev = null;
        const measures = part.measures || [];
        for (let mi = 0; mi < measures.length; mi++) {
          const m = measures[mi];
          if (!m || !m.key) continue;
          const f = m.key.fifths || 0;
          if (f !== prev) {
            if (visited.has(f)) revisitCount++;
            visited.add(f);
            prev = f;
          }
        }
      }

      const allNonPos = uniq.every(f => f <= 0);
      const allNonNeg = uniq.every(f => f >= 0);
      if (!(allNonPos || allNonNeg)) continue;

      if (group.length >= 2) {
        if (!(disagreementMeasures >= 1 && (revisitCount >= 1 || disagreementMeasures >= 2))) continue;
      } else {
        if (!(revisitCount >= 2)) continue;
      }

      const qualified = uniq.filter(f => counts[f] >= totalPM * 0.20);
      if (qualified.length) {
        qualified.sort((a, b) => (Math.abs(b) - Math.abs(a)) || (counts[b] - counts[a]));
        targetFifths = qualified[0];
      } else {
        uniq.sort((a, b) => (counts[b] - counts[a]) || (Math.abs(b) - Math.abs(a)));
        targetFifths = uniq[0];
      }
    }

    for (const part of group) {
      const measures = part.measures || [];
      for (let mi = 0; mi < measures.length; mi++) {
        const m = measures[mi];
        if (!m || !m.key) continue;
        const oldFifths = m.key.fifths || 0;
        if (oldFifths !== targetFifths) {
          m.key = Object.assign({}, m.key, { fifths: targetFifths });
          sfReconcileMeasureUnmarkedPitches(m, oldFifths, targetFifths, part.transpose);
          repairedCount++;
          model.autoRepairs.push({
            kind: 'key_signature_stabilize',
            measureNumber: m.number || String(mi + 1),
            partName: part.name || 'Part',
            detail: `Stabilized key signature ${oldFifths} -> ${targetFifths} fifths`
          });
        }
        m.hasKeyAttr = (mi === 0);
      }
    }
  }

  model.stabilizedKeyMeasures = repairedCount;
  return repairedCount;
}

if (typeof window !== 'undefined') {
  window.sfReconcileMeasureUnmarkedPitches = sfReconcileMeasureUnmarkedPitches;
  window.sfStabilizeKeySignatures = sfStabilizeKeySignatures;
  window.sfNormalizeSpuriousBassOctaveClefs = sfNormalizeSpuriousBassOctaveClefs;
  window.sfStripRedundantTimeAttrs = sfStripRedundantTimeAttrs;
}

function sfAlignPartSignatures(model) {
  if (!model || !Array.isArray(model.parts)) return model;
  if (!Array.isArray(model.autoRepairs)) model.autoRepairs = [];
  if (model.parts.length < 2) return model;

  let maxMeasures = 0;
  for (const p of model.parts) {
    if (p.measures && p.measures.length > maxMeasures) maxMeasures = p.measures.length;
  }

  for (let mi = 0; mi < maxMeasures; mi++) {
    // 1. Time signature consensus across all parts
    const timeCounts = {};
    const timeItems = [];
    for (const part of model.parts) {
      const m = part.measures && part.measures[mi];
      if (!m || !m.time) continue;
      const key = `${m.time.beats}/${m.time.beatType}`;
      timeCounts[key] = (timeCounts[key] || 0) + 1;
      timeItems.push({ part, m, key, beats: m.time.beats, beatType: m.time.beatType, symbol: m.time.symbol || null });
    }
    let bestTimeKey = null, bestTimeCount = 0;
    for (const k of Object.keys(timeCounts)) {
      if (timeCounts[k] > bestTimeCount) {
        bestTimeCount = timeCounts[k];
        bestTimeKey = k;
      }
    }
    if (bestTimeKey && bestTimeCount >= 2 && bestTimeCount > timeItems.length / 2) {
      const ref = timeItems.find(it => it.key === bestTimeKey);
      for (const it of timeItems) {
        if (it.key !== bestTimeKey) {
          const oldKey = it.key;
          const prevM = mi > 0 && it.part.measures ? it.part.measures[mi - 1] : null;
          const sameAsPrev = !!(prevM && prevM.time && prevM.time.beats === ref.beats && prevM.time.beatType === ref.beatType);
          it.m.time = { beats: ref.beats, beatType: ref.beatType, symbol: ref.symbol };
          it.m.hasTimeAttr = mi === 0 || !sameAsPrev;
          model.autoRepairs.push({
            kind: 'time_signature',
            measureNumber: it.m.number,
            partName: it.part.name,
            detail: `Aligned time signature ${oldKey} -> ${bestTimeKey}`
          });
        }
      }
    } else if (mi > 0) {
      // Mid-score single-staff propagation: if at least one part has an explicit <time> at mi > 0, propagate to others lacking it
      const explicitItems = timeItems.filter(it => it.m.hasTimeAttr);
      const nonExplicitItems = timeItems.filter(it => !it.m.hasTimeAttr);
      if (explicitItems.length >= 1 && nonExplicitItems.length >= 1) {
        const ref = explicitItems[0];
        for (const it of nonExplicitItems) {
          if (it.m.time.beats !== ref.beats || it.m.time.beatType !== ref.beatType) {
            sfPropagateTimeSigForward(it.part, mi, ref.beats, ref.beatType);
            model.autoRepairs.push({
              kind: 'time_signature_propagate',
              measureNumber: it.m.number,
              partName: it.part.name,
              detail: `Propagated ${ref.beats}/${ref.beatType} from ${ref.part.name}`
            });
          } else {
            const prevM = it.part.measures ? it.part.measures[mi - 1] : null;
            const sameAsPrev = !!(prevM && prevM.time && prevM.time.beats === ref.beats && prevM.time.beatType === ref.beatType);
            if (!sameAsPrev) it.m.hasTimeAttr = true;
          }
        }
      }
    }

    // 2. Transposition-aware key signature consensus
    const byTrans = {};
    for (const part of model.parts) {
      const m = part.measures && part.measures[mi];
      if (!m || !m.key) continue;
      const trChrom = (m.activeTranspose && m.activeTranspose.chromatic) || (part.transpose && part.transpose.chromatic) || 0;
      (byTrans[trChrom] || (byTrans[trChrom] = [])).push({ part, m, fifths: m.key.fifths || 0 });
    }
    for (const trKey of Object.keys(byTrans)) {
      const group = byTrans[trKey];
      if (group.length < 3) continue;
      const kCounts = {};
      for (const it of group) {
        kCounts[it.fifths] = (kCounts[it.fifths] || 0) + 1;
      }
      let bestFifths = null, bestKCount = 0;
      for (const fk of Object.keys(kCounts)) {
        if (kCounts[fk] > bestKCount) {
          bestKCount = kCounts[fk];
          bestFifths = Number(fk);
        }
      }
      if (bestFifths !== null && bestKCount >= 2 && bestKCount > group.length / 2) {
        for (const it of group) {
          if (it.fifths !== bestFifths) {
            const oldFifths = it.fifths;
            it.m.key.fifths = bestFifths;
            it.m.hasKeyAttr = true;
            sfReconcileMeasureUnmarkedPitches(it.m, oldFifths, bestFifths, it.part.transpose);
            model.autoRepairs.push({
              kind: 'key_signature',
              measureNumber: it.m.number,
              partName: it.part.name,
              detail: `Aligned key signature ${oldFifths} -> ${bestFifths} fifths`
            });
          }
        }
      }
    }
  }

  return model;
}

function sfFmtQCount(q) {
  const r = Math.round(q * 100) / 100;
  return String(r);
}

// How long one beat is, for judging whether a rhythm sits on the beat. Null when the grouping can't be
// known from the time signature: 5/8 and 7/8 may be 2+3 or 3+2.
function _sfRhythmBeatQ(beats, beatType) {
  if (beatType >= 8) return beats % 3 === 0 ? 12 / beatType : null;
  return Math.min(1, 4 / beatType);
}

// One voice of a bar in order: its notes and rests, and the hidden gaps the scanner left after them.
// Null when they don't follow one another, so nothing can be said about what is missing.
function _sfVoiceTimeline(measure, voice) {
  const entries = measure.entries || [];
  const items = [];
  const gaps = [];
  let endQ = null;
  for (const [i, e] of entries.entries()) {
    const isGap = e.kind === 'forward' && e.durationDivs > 0;
    if (!isGap && ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord)) continue;
    const owner = isGap && !e.voice ? sfGapNeighbor(entries, i) : e;
    if (!owner || String(owner.voice || '1') !== voice) continue;
    const onsetQ = e.onsetQ || 0;
    if (endQ != null && Math.abs(onsetQ - endQ) > 1e-3) return null;
    endQ = onsetQ + (e.durationQ || 0);
    if (!isGap) items.push(e);
    else if (items.length) gaps.push(e);   // before the first note, it is where the voice comes in
  }
  return items.length ? { items, gaps, endQ } : null;
}

function _sfSameTuplet(a, b) {
  return !!a && !!b && a.actualNotes === b.actualNotes && a.normalNotes === b.normalNotes;
}

// Every single change that could make one voice fill the bar. needQ is the time the notes must gain.
// Fixes that use up the hidden gaps carry their ids in removeGapIds.
function _sfRhythmCandidates(line, expectedQ, beatType) {
  const { items, gaps, endQ } = line;
  const out = [];
  const anchors = items.map(anchor => ({ anchor }));
  const gapQ = gaps.reduce((q, g) => q + (g.durationQ || 0), 0);
  // A gap the teacher made by deleting something is theirs to fill.
  const plans = [{ needQ: expectedQ - endQ, removeGapIds: [] }];
  if (gaps.length && !gaps.some(g => g.isGap)) plans.push({ needQ: expectedQ - endQ + gapQ, removeGapIds: gaps.map(g => g.id) });

  for (const { needQ, removeGapIds } of plans) {
    if (Math.abs(needQ) <= 1e-3) continue;
    const add = c => out.push({ ...c, removeGapIds });
    const fits = q => Math.abs(q - needQ) <= 1e-3;

    items.forEach((e, i) => {
      // One note of a triplet can't change length without breaking up the triplet.
      if (e.timeModification || e.measureRest) return;
      for (const type of ['16th', 'eighth', 'quarter', 'half', 'whole']) {
        for (const dots of [0, 1]) {
          if (!fits(SF_TYPE_TO_Q[type] * (dots ? 1.5 : 1) - (e.durationQ || 0))) continue;
          const sameType = e.type === type;
          const kind = sameType && dots && !e.dots ? 'add_dot' : sameType && !dots && e.dots === 1 ? 'remove_dot' : 'change_duration';
          add({ kind, from: i, to: i, entryId: e.id, newType: type, newDots: dots });
        }
      }
    });

    const tuplet = (kind, count, factor) => {
      for (let i = 0; i + count <= items.length; i++) {
        const group = items.slice(i, i + count);
        const [first] = group;
        const plainQ = sfTupletPlainQ(first);
        if (plainQ == null || first.dots || group.some(e => e.type !== first.type || e.dots || e.measureRest) || group.every(e => e.isRest)) continue;
        // Notes already in a tuplet only count when it is two notes marked as a triplet, which can't be right.
        const tm = first.timeModification;
        const cutOff = kind === 'duplet' && tm && group.every(e => _sfSameTuplet(e.timeModification, tm)) &&
          !_sfSameTuplet(items[i - 1]?.timeModification, tm) && !_sfSameTuplet(items[i + count]?.timeModification, tm) &&
          tm.actualNotes === 3;
        if (!cutOff && group.some(e => e.timeModification)) continue;
        if (kind === 'duplet' && plainQ * count * factor !== 12 / beatType) continue;
        if (fits(plainQ * count * factor - group.reduce((q, e) => q + (e.durationQ || 0), 0))) add({ kind, from: i, to: i + count - 1, entryId: first.id });
      }
    };
    tuplet('triplet', 3, 2 / 3);
    // Two notes in the time of three only happens where three eighths can make a beat.
    if (beatType >= 8) tuplet('duplet', 2, 3 / 2);

    // A tuplet that shouldn't be one.
    items.forEach((e, i) => {
      if (!e.timeModification) return;
      const span = sfFindMarkedTupletSpan(anchors, i);
      if (!span || span[0] !== i) return;
      const group = items.slice(i, span[1] + 1);
      const plain = group.map(sfTupletPlainQ);
      if (group.some(x => !_sfSameTuplet(x.timeModification, e.timeModification)) || plain.includes(null)) return;
      if (fits(plain.reduce((a, b) => a + b, 0) - group.reduce((q, x) => q + (x.durationQ || 0), 0))) {
        add({ kind: 'no_tuplet', from: i, to: span[1], entryId: e.id });
      }
    });

    if (needQ > 0 && !removeGapIds.length) {
      for (const [type, dots] of [['16th', 0], ['eighth', 0], ['eighth', 1], ['quarter', 0], ['quarter', 1], ['half', 0], ['half', 1]]) {
        if (fits(SF_TYPE_TO_Q[type] * (dots ? 1.5 : 1))) {
          add({ kind: 'fill_rest', from: items.length, to: items.length, staff: items[items.length - 1].staff || 1, restType: type, restDots: dots });
        }
      }
    }
  }
  return out;
}

// How badly a voice sits against the beat and its printed beams once a fix is in. 0 is a clean fit, and
// below 0 the beams back the fix up. before: the voice as scanned, whose beams are the printed ones; an
// edit redraws them.
function _sfRhythmMisfit(before, after, cand, beatQ) {
  const beams = sfExtractBeam1Spans(before.items.map(anchor => ({ anchor })));
  const offBeat = (q, unit) => Math.abs(q / unit - Math.round(q / unit)) > 1e-3;
  let misfit = 0;
  after.items.forEach((e, i) => {
    if (e.timeModification) {
      const prev = after.items[i - 1];
      const opens = !prev || !_sfSameTuplet(prev.timeModification, e.timeModification) || /<tuplet\b[^>]*type="start"/.test(e.extraXml || '');
      const spanQ = SF_TYPE_TO_Q[e.type] * e.timeModification.normalNotes;
      if (opens && beatQ && offBeat(e.onsetQ, spanQ < beatQ && !offBeat(beatQ, spanQ) ? spanQ : beatQ)) misfit++;
      return;
    }
    const grid = Math.min(SF_TYPE_TO_Q[e.type] || 1, beatQ || 0.5, 0.5);
    const intoBeat = beatQ ? e.onsetQ - beatQ * Math.floor(e.onsetQ / beatQ + 1e-6) : 0;
    if (offBeat(e.onsetQ, grid) || (intoBeat > 1e-3 && intoBeat + (e.durationQ || 0) > (beatQ || 0) + 1e-3)) misfit++;
  });
  for (const [s, end] of beams) {
    // Beamed notes start together on a beat, unless rests or a dotted note come first.
    if (beatQ && after.items[s] && offBeat(after.items[s].onsetQ, beatQ) && !offBeat(before.items[s].onsetQ, beatQ)) misfit++;
    if (cand.from > end || cand.to < s) continue;
    const wholeBeam = cand.from === s && cand.to === end;
    if (cand.kind === 'triplet' || cand.kind === 'duplet') misfit += wholeBeam ? -1 : 2;
    else if (cand.kind === 'no_tuplet') misfit += wholeBeam ? 2 : 0;
    else if (cand.newType && !_SF_BEAM_LEVELS[cand.newType]) misfit += 2;   // a beamed note can't be a quarter
  }
  return misfit;
}

// Whether a fix uses up gaps that are all somewhere else in the bar. The gap is usually right where the
// time was lost, but not always, so this only settles the order of equal fits.
function _sfGapElsewhere(line, cand) {
  if (!cand.removeGapIds.length) return 0;
  const last = line.items[cand.to];
  const startQ = line.items[cand.from].onsetQ || 0;
  const endQ = (last.onsetQ || 0) + (last.durationQ || 0);
  return line.gaps.some(g => g.onsetQ > startQ - 1e-3 && g.onsetQ < endQ + 1e-3) ? 0 : 1;
}

// Tries a fix on a copy of just its bar. Null unless this voice then fills the bar exactly, only the
// notes the button names have changed length, and every other voice is untouched.
function _sfTryRhythmFix(part, measure, suggestion, line, cand, expectedQ) {
  const copy = sfCloneModel({ parts: [{ staves: part.staves, measures: [measure] }] });
  const res = sfApplyRhythmFix(copy, { ...suggestion, partIndex: 0, measureIndex: 0 });
  if (!res.ok || !res.changed) return null;
  const fixed = copy.parts[0].measures[0];
  const others = m => m.entries.filter(e => (e.kind === 'note' || e.kind === 'rest') && String(e.voice || '1') !== suggestion.voice)
    .map(e => `${e.id}@${(e.onsetQ || 0).toFixed(3)}+${(e.durationQ || 0).toFixed(3)}`).join();
  if (others(fixed) !== others(measure)) return null;
  const after = _sfVoiceTimeline(fixed, suggestion.voice);
  if (!after || Math.abs(after.endQ - expectedQ) > 1e-3) return null;
  const strayed = line.items.some((e, i) => (i < cand.from || i > cand.to) && Math.abs((after.items[i]?.durationQ || 0) - (e.durationQ || 0)) > 1e-3);
  return strayed ? null : after;
}

function _sfRhythmFixLabel(c, items, beatType) {
  const beatOf = q => sfFmtQCount(q * beatType / 4);
  if (c.kind === 'fill_rest') return `Add ${c.restDots ? 'dotted ' : ''}${c.restType} rest to finish measure`;
  const e = items[c.from];
  const at = `on beat ${beatOf((e.onsetQ || 0) + 4 / beatType)}`;
  const name = `${e.isRest ? 'rest' : (e.step || '') + (e.octave != null ? e.octave : '')} ${at}`;
  if (c.kind === 'triplet' || c.kind === 'duplet') return `Change ${c.to - c.from + 1} notes from ${name} to a ${c.kind}`;
  if (c.kind === 'no_tuplet') return `Remove tuplet from ${c.to - c.from + 1} notes from ${name}`;
  if (c.kind === 'add_dot') return `Add dot to ${name} (+${beatOf((e.durationQ || 0) / 2)} beat)`;
  if (c.kind === 'remove_dot') return `Remove dot from ${name} (−${beatOf((e.durationQ || 0) / 3)} beat)`;
  return `Change ${name} to ${c.newDots ? 'dotted ' : ''}${c.newType}`;
}

// One-tap fixes for bars that don't add up, best fit first. Each voice is judged by itself. Nothing is
// applied here: the teacher picks. confidence is 'likely' only when the printed beams back up one fix
// and no other reading fits as well, and 'possible' otherwise. Fixes that leave the rhythm badly off the
// beat are dropped: something else is wrong in that bar.
function sfSuggestRhythmFixes(model, flagReport) {
  const suggestions = [];
  if (!model || !flagReport || !Array.isArray(flagReport.measures)) return suggestions;
  const splitBars = model.parts && model.parts.length ? sfSplitBarLengths(model) : new Map();
  const kindOrder = ['add_dot', 'remove_dot', 'triplet', 'duplet', 'no_tuplet', 'change_duration', 'fill_rest'];

  for (const fm of flagReport.measures) {
    const mi = fm.measureIndex;
    const seen = new Set();
    const byVoice = [];
    for (const f of fm.findings || []) {
      // An advisory bar already plays correctly.
      if (f.rule !== 'duration_mismatch' || f.advisory) continue;
      const pi = f.partIndex != null ? f.partIndex : 0;
      const voice = String(f.voice || '1');
      if (seen.has(`${pi}:${voice}`)) continue;
      seen.add(`${pi}:${voice}`);

      const part = model.parts && model.parts[pi];
      const m = part && part.measures && part.measures[mi];
      const line = m && _sfVoiceTimeline(m, voice);
      if (!line) continue;
      const beats = (m.time && m.time.beats) || 4;
      const bt = (m.time && m.time.beatType) || 4;
      const expectedQ = splitBars.get(mi) || beats * 4 / bt;
      const beatQ = _sfRhythmBeatQ(beats, bt);

      const ranked = [];
      for (const c of _sfRhythmCandidates(line, expectedQ, bt)) {
        const { from, to, ...fix } = c;
        const s = { ...fix, partIndex: pi, measureIndex: mi, voice, label: _sfRhythmFixLabel(c, line.items, bt) };
        const after = _sfTryRhythmFix(part, m, s, line, c, expectedQ);
        const misfit = after ? _sfRhythmMisfit(line, after, c, beatQ) : Infinity;
        if (misfit <= 2) ranked.push({ s, misfit, elsewhere: _sfGapElsewhere(line, c) });
      }
      if (!ranked.length) continue;
      ranked.sort((a, b) => a.misfit - b.misfit || a.elsewhere - b.elsewhere || kindOrder.indexOf(a.s.kind) - kindOrder.indexOf(b.s.kind));
      // In 5/8 or 7/8 the beat can't settle it, so another reading has to be further off to be ruled out.
      const clear = ranked[0].misfit < 0 && (ranked.length === 1 || ranked[1].misfit > ranked[0].misfit + (beatQ ? 0 : 1));
      byVoice.push(ranked.filter(r => r.misfit <= ranked[0].misfit + 1).slice(0, 4)
        .map(({ s }, i) => ({ ...s, confidence: i === 0 && clear ? 'likely' : 'possible' })));
    }
    // The review panel only has room for a few, so every voice's best comes before anyone's second.
    for (let i = 0; i < 4; i++) for (const list of byVoice) if (list[i]) suggestions.push(list[i]);
  }
  return suggestions;
}

function sfApplyRhythmFix(model, suggestion) {
  if (!model || !suggestion) return { ok: false, changed: false, entryId: null };
  const edit = {
    add_dot: () => sfToggleDot(model, suggestion.entryId),
    remove_dot: () => sfToggleDot(model, suggestion.entryId),
    change_duration: () => sfEditDuration(model, suggestion.entryId, suggestion.newType, !!suggestion.newDots),
    triplet: () => sfSetTupletGroup(model, suggestion.entryId, 'triplet'),
    duplet: () => sfSetTupletGroup(model, suggestion.entryId, 'duplet'),
    no_tuplet: () => sfSetTupletGroup(model, suggestion.entryId, 'none')
  }[suggestion.kind];
  if (edit) {
    const res = edit();
    const gapIds = suggestion.removeGapIds || [];
    if (res.ok && gapIds.length) {
      const { measure } = sfFindEntry(model, suggestion.entryId);
      measure.entries = measure.entries.filter(e => e.kind !== 'forward' || !gapIds.includes(e.id));
      sfRecalcMeasureOnsets(measure);
    }
    return { ok: res.ok, changed: res.changed, entryId: suggestion.entryId };
  }
  if (suggestion.kind === 'fill_rest') {
    const part = model.parts && model.parts[suggestion.partIndex];
    const m = part && part.measures && part.measures[suggestion.measureIndex];
    if (!m) return { ok: false, changed: false, entryId: null };
    const durInfo = sfEnsureDivisionsForDuration(m, suggestion.restType, !!suggestion.restDots);
    if (!durInfo) return { ok: false, changed: false, entryId: null };

    const vid = suggestion.voice || '1';
    const staff = suggestion.staff || 1;
    let insertAt = -1;
    for (let i = m.entries.length - 1; i >= 0; i--) {
      const e = m.entries[i];
      if ((e.kind === 'note' || e.kind === 'rest') && (e.voice || '1') === vid && (e.staff || 1) === staff) {
        insertAt = i + 1;
        break;
      }
    }
    if (insertAt < 0) {
      const barIdx = m.entries.findIndex(e => e.tag === 'barline');
      insertAt = barIdx >= 0 ? barIdx : m.entries.length;
    }

    const newRest = sfMakeEntry({
      id: sfNextEntryId(suggestion.partIndex, suggestion.measureIndex, m),
      kind: 'rest', partIndex: suggestion.partIndex, measureIndex: suggestion.measureIndex,
      voice: vid, staff,
      durationDivs: durInfo.durationDivs, durationQ: durInfo.newQ,
      type: suggestion.restType, dots: suggestion.restDots ? 1 : 0
    });
    m.entries.splice(insertAt, 0, newRest);
    sfRecalcMeasureOnsets(m);
    return { ok: true, changed: true, entryId: newRest.id };
  }
  return { ok: false, changed: false, entryId: null };
}

const SF_NOISY_NOTATION_TAGS = new Set([
  'slur', 'articulations', 'ornaments', 'technical', 'fermata', 'dynamics',
  'arpeggiate', 'glissando', 'non-arpeggiate', 'other-notation'
]);

function sfFilterScoreByMode(model, mode) {
  const normMode = (mode === 'notes-lyrics' || mode === 'notes-only') ? mode : 'full';
  if (!model || !Array.isArray(model.parts) || normMode === 'full') {
    return { mode: 'full', removedDirections: 0, removedLyrics: 0, removedNotations: 0 };
  }

  let removedDirections = 0;
  let removedLyrics = 0;
  let removedNotations = 0;
  const stripLyrics = normMode === 'notes-only';

  for (const part of model.parts) {
    for (const m of part.measures || []) {
      const nextEntries = [];
      let measureChanged = false;

      for (const e of m.entries || []) {
        if (e.kind === 'other' && (e.tag === 'direction' || e.tag === 'harmony')) {
          if (e.tag === 'direction' && sfParsePlaybackDirection(sfGetDirectionText(e))) {
            nextEntries.push(e);
            continue;
          }
          removedDirections++;
          measureChanged = true;
          continue;
        }
        if (e.kind === 'note' && !e.isRest) {
          if (stripLyrics && Array.isArray(e.lyrics) && e.lyrics.length) {
            removedLyrics += e.lyrics.length;
            e.lyrics = [];
            measureChanged = true;
          }
          if (e.extraXml) {
            let children;
            try { children = sfParseExtraWrap(e.extraXml); } catch { children = null; }
            if (children) {
              const kept = [];
              let noteChanged = false;
              for (const ch of children) {
                if (ch.type !== 'element') {
                  kept.push(sfSerializeXmlNode(ch));
                  continue;
                }
                if (ch.tag === 'notations') {
                  const keptNot = [];
                  for (const nc of ch.children || []) {
                    if (nc.type === 'element' && SF_NOISY_NOTATION_TAGS.has(nc.tag)) {
                      removedNotations++;
                      noteChanged = true;
                    } else if (nc.type === 'element') {
                      keptNot.push(nc);
                    }
                  }
                  if (keptNot.length) {
                    ch.children = keptNot;
                    kept.push(sfSerializeXmlNode(ch));
                  } else if ((ch.children || []).length === 0) {
                    // empty <notations/>
                  } else {
                    noteChanged = true;
                  }
                  continue;
                }
                kept.push(sfSerializeXmlNode(ch));
              }
              if (noteChanged) {
                e.extraXml = kept.join('');
                // Ensure <notations><tied/></notations> stays synced with e.ties
                e.extraXml = sfSyncNotationsTied(e.extraXml, e.ties);
              }
            }
          }
        }
        nextEntries.push(e);
      }

      if (measureChanged) {
        m.entries = nextEntries;
        sfRecalcMeasureOnsets(m);
      }
    }
  }

  if (normMode === 'notes-lyrics' || normMode === 'notes-only') {
    sfClearHeaderCredits(model, { includeTitle: false });
  }

  return {
    mode: normMode,
    removedDirections,
    removedLyrics,
    removedNotations
  };
}

function sfClearAllLyrics(model) {
  if (!model || !Array.isArray(model.parts)) return 0;
  let removed = 0;
  for (const part of model.parts) {
    for (const m of part.measures || []) {
      for (const e of m.entries || []) {
        if (e.kind === 'note' && !e.isRest && Array.isArray(e.lyrics) && e.lyrics.length) {
          removed += e.lyrics.length;
          e.lyrics = [];
        }
      }
    }
  }
  return removed;
}

// ---------- Header / Credit / Title Erasure Helpers
function sfNormHeaderMatch(s) {
  return String(s == null ? '' : s)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function sfGetHeaderTexts(model) {
  const out = [];
  if (!model) return out;
  const counts = { credit: 0, 'work-title': 0, 'movement-title': 0, creator: 0 };

  if (model.headerXml && model.headerXml.trim()) {
    let nodes = [];
    try { nodes = sfParseExtraWrap(model.headerXml); } catch { nodes = []; }
    for (const ch of nodes) {
      if (ch.type !== 'element') continue;
      if (ch.tag === 'credit') {
        const txt = sfXmlText(ch).trim();
        if (txt) out.push({ kind: 'credit', index: counts.credit++, text: txt });
      } else if (ch.tag === 'work') {
        const wt = sfXmlChild(ch, 'work-title');
        const txt = wt ? sfXmlText(wt).trim() : '';
        if (txt) out.push({ kind: 'work-title', index: counts['work-title']++, text: txt });
      } else if (ch.tag === 'movement-title') {
        const txt = sfXmlText(ch).trim();
        if (txt) out.push({ kind: 'movement-title', index: counts['movement-title']++, text: txt });
      } else if (ch.tag === 'identification') {
        for (const cr of sfXmlChildren(ch, 'creator')) {
          const txt = sfXmlText(cr).trim();
          if (txt) out.push({ kind: 'creator', index: counts.creator++, text: txt });
        }
      }
    }
  } else {
    if (model.workTitle && String(model.workTitle).trim()) {
      out.push({ kind: 'work-title', index: 0, text: String(model.workTitle).trim() });
    }
    if (model.composer && String(model.composer).trim()) {
      out.push({ kind: 'creator', index: 0, text: String(model.composer).trim() });
    }
  }
  return out;
}

function sfRemoveHeaderText(model, targetTextOrSpec) {
  if (!model) return false;
  const isSpec = targetTextOrSpec && typeof targetTextOrSpec === 'object';
  const targetKind = isSpec ? targetTextOrSpec.kind : null;
  const targetIdx = isSpec ? Number(targetTextOrSpec.index) : -1;
  const targetNorm = isSpec ? sfNormHeaderMatch(targetTextOrSpec.text || '') : sfNormHeaderMatch(targetTextOrSpec);
  if (!isSpec && !targetNorm) return false;

  const matchesText = txt => {
    const n = sfNormHeaderMatch(txt);
    if (!n || !targetNorm) return false;
    if (n === targetNorm) return true;
    return targetNorm.length >= 3 && (n.includes(targetNorm) || targetNorm.includes(n));
  };

  let removed = false;
  if (model.headerXml && model.headerXml.trim()) {
    let nodes = [];
    try { nodes = sfParseExtraWrap(model.headerXml); } catch { nodes = []; }
    const counts = { credit: 0, 'work-title': 0, 'movement-title': 0, creator: 0 };
    const kept = [];

    for (const ch of nodes) {
      if (ch.type !== 'element') continue;
      if (ch.tag === 'credit') {
        const txt = sfXmlText(ch).trim();
        const idx = txt ? counts.credit++ : -1;
        const hit = isSpec
          ? (targetKind === 'credit' && idx === targetIdx)
          : matchesText(txt);
        if (hit) { removed = true; continue; }
        kept.push(ch);
      } else if (ch.tag === 'work') {
        const nextWorkChildren = [];
        for (const wc of ch.children || []) {
          if (wc.type === 'element' && wc.tag === 'work-title') {
            const txt = sfXmlText(wc).trim();
            const idx = txt ? counts['work-title']++ : -1;
            const hit = isSpec
              ? (targetKind === 'work-title' && idx === targetIdx)
              : matchesText(txt);
            if (hit) {
              removed = true;
              if (sfNormHeaderMatch(model.workTitle) === sfNormHeaderMatch(txt)) model.workTitle = '';
              continue;
            }
          }
          if (wc.type === 'element') nextWorkChildren.push(wc);
        }
        if (nextWorkChildren.length) {
          ch.children = nextWorkChildren;
          kept.push(ch);
        }
      } else if (ch.tag === 'movement-title') {
        const txt = sfXmlText(ch).trim();
        const idx = txt ? counts['movement-title']++ : -1;
        const hit = isSpec
          ? (targetKind === 'movement-title' && idx === targetIdx)
          : matchesText(txt);
        if (hit) {
          removed = true;
          if (sfNormHeaderMatch(model.workTitle) === sfNormHeaderMatch(txt)) model.workTitle = '';
          continue;
        }
        kept.push(ch);
      } else if (ch.tag === 'identification') {
        const nextIdChildren = [];
        for (const ic of ch.children || []) {
          if (ic.type === 'element' && ic.tag === 'creator') {
            const txt = sfXmlText(ic).trim();
            const idx = txt ? counts.creator++ : -1;
            const hit = isSpec
              ? (targetKind === 'creator' && idx === targetIdx)
              : matchesText(txt);
            if (hit) {
              removed = true;
              if (sfNormHeaderMatch(model.composer) === sfNormHeaderMatch(txt)) model.composer = '';
              continue;
            }
          }
          if (ic.type === 'element') nextIdChildren.push(ic);
        }
        if (nextIdChildren.length) {
          ch.children = nextIdChildren;
          kept.push(ch);
        }
      } else {
        kept.push(ch);
      }
    }

    if (removed) {
      model.headerXml = kept.map(sfSerializeXmlNode).join('\n  ');
    }
  } else {
    if ((isSpec && targetKind === 'work-title') || (!isSpec && matchesText(model.workTitle))) {
      model.workTitle = '';
      removed = true;
    }
    if ((isSpec && targetKind === 'creator') || (!isSpec && matchesText(model.composer))) {
      model.composer = '';
      removed = true;
    }
  }
  return removed;
}

function sfClearHeaderCredits(model, opts) {
  if (!model) return 0;
  const o = opts || {};
  const includeTitle = o.includeTitle !== false;
  let removedCount = 0;

  if (model.headerXml && model.headerXml.trim()) {
    let nodes = [];
    try { nodes = sfParseExtraWrap(model.headerXml); } catch { nodes = []; }
    const kept = [];
    for (const ch of nodes) {
      if (ch.type !== 'element') continue;
      if (ch.tag === 'credit' || ch.tag === 'movement-title' || ch.tag === 'movement-number') {
        removedCount++;
        continue;
      }
      if (ch.tag === 'work') {
        if (includeTitle) {
          removedCount++;
          continue;
        }
        kept.push(ch);
        continue;
      }
      if (ch.tag === 'identification') {
        const nextIdChildren = [];
        for (const ic of ch.children || []) {
          if (ic.type === 'element' && ic.tag === 'creator') {
            removedCount++;
            continue;
          }
          if (ic.type === 'element') nextIdChildren.push(ic);
        }
        if (nextIdChildren.length) {
          ch.children = nextIdChildren;
          kept.push(ch);
        }
        continue;
      }
      kept.push(ch);
    }
    model.headerXml = kept.map(sfSerializeXmlNode).join('\n  ');
  } else {
    if (includeTitle && model.workTitle) removedCount++;
    if (model.composer) removedCount++;
  }

  model.composer = '';
  if (includeTitle) model.workTitle = '';
  return removedCount;
}

// ---------- Time Signature Editing & Beat-Count Consensus (#143)
function sfGetEffectiveTimeSig(model, measureIndex) {
  const parts = (model && model.parts) || [];
  const mi = Math.max(0, Math.trunc(Number(measureIndex) || 0));
  for (const p of parts) {
    const m = p.measures && p.measures[mi];
    if (m && m.hasTimeAttr && m.time) {
      return { beats: m.time.beats || 4, beatType: m.time.beatType || 4, explicit: true };
    }
  }
  for (let i = mi - 1; i >= 0; i--) {
    for (const p of parts) {
      const m = p.measures && p.measures[i];
      if (m && m.hasTimeAttr && m.time) {
        return { beats: m.time.beats || 4, beatType: m.time.beatType || 4, explicit: false };
      }
    }
  }
  const firstM = parts[0] && parts[0].measures && parts[0].measures[mi];
  if (firstM && firstM.time) {
    return { beats: firstM.time.beats || 4, beatType: firstM.time.beatType || 4, explicit: false };
  }
  return { beats: 4, beatType: 4, explicit: false };
}

function sfPropagateTimeSigForward(part, startMi, beats, beatType) {
  const measures = (part && part.measures) || [];
  if (startMi < 0 || startMi >= measures.length) return;
  for (let i = startMi; i < measures.length; i++) {
    const m = measures[i];
    if (i > startMi && m.hasTimeAttr) break;
    const prevExpectedQ = ((m.time && m.time.beats) || 4) * 4 / ((m.time && m.time.beatType) || 4);
    m.time = { beats, beatType, symbol: null };
    if (i === startMi) m.hasTimeAttr = true;
    const normalized = sfNormalizeMeasureRestsInMeasure(m, { prevExpectedQ });
    if (!normalized) {
      sfSyncMeasureBackups(m);
      sfRecalcMeasureOnsets(m);
    }
  }
}

function sfSetMeasureTimeSig(model, measureIndex, beats, beatType, opts) {
  const parts = (model && model.parts) || [];
  if (!parts.length) return false;
  const mi = Math.trunc(Number(measureIndex) || 0);
  if (mi < 0) return false;
  const b = Math.max(1, Math.trunc(Number(beats) || 4));
  const bt = Math.max(1, Math.trunc(Number(beatType) || 4));
  const o = opts || {};

  let maxMeasures = 0;
  for (const p of parts) {
    if (p.measures && p.measures.length > maxMeasures) maxMeasures = p.measures.length;
  }
  if (mi >= maxMeasures) return false;

  if (o.thisBarOnly && mi + 1 < maxMeasures) {
    const prev = sfGetEffectiveTimeSig(model, mi);
    for (const p of parts) {
      const nextM = p.measures && p.measures[mi + 1];
      if (nextM && !nextM.hasTimeAttr) {
        nextM.hasTimeAttr = true;
        sfPropagateTimeSigForward(p, mi + 1, prev.beats, prev.beatType);
      }
    }
  }

  for (const p of parts) {
    if (p.measures && p.measures[mi]) {
      sfPropagateTimeSigForward(p, mi, b, bt);
    }
  }
  sfStripRedundantTimeAttrs(model);
  return true;
}

function sfRemoveMeasureTimeSig(model, measureIndex) {
  const parts = (model && model.parts) || [];
  const mi = Math.trunc(Number(measureIndex) || 0);
  if (!parts.length || mi <= 0) return false;

  let anyExplicit = false;
  for (const p of parts) {
    const m = p.measures && p.measures[mi];
    if (m && m.hasTimeAttr) {
      anyExplicit = true;
      m.hasTimeAttr = false;
    }
  }
  if (!anyExplicit) return false;

  const prev = sfGetEffectiveTimeSig(model, mi - 1);
  for (const p of parts) {
    const measures = p.measures || [];
    for (let i = mi; i < measures.length; i++) {
      const m = measures[i];
      if (i > mi && m.hasTimeAttr) break;
      const prevExpectedQ = ((m.time && m.time.beats) || 4) * 4 / ((m.time && m.time.beatType) || 4);
      m.time = { beats: prev.beats, beatType: prev.beatType, symbol: null };
      const normalized = sfNormalizeMeasureRestsInMeasure(m, { prevExpectedQ });
      if (!normalized) {
        sfSyncMeasureBackups(m);
        sfRecalcMeasureOnsets(m);
      }
    }
  }
  sfStripRedundantTimeAttrs(model);
  return true;
}

function sfBeatTotalToMeter(totalQ, activeBt) {
  const candidates = [
    { q: 1.5, beats: 3, beatType: 8 },
    { q: 2,   beats: 2, beatType: 4 },
    { q: 3,   beats: activeBt === 8 ? 6 : 3, beatType: activeBt === 8 ? 8 : 4 },
    { q: 4,   beats: activeBt === 2 ? 2 : 4, beatType: activeBt === 2 ? 2 : 4 },
    { q: 4.5, beats: 9, beatType: 8 },
    { q: 5,   beats: 5, beatType: 4 },
    { q: 6,   beats: activeBt === 2 ? 3 : 6, beatType: activeBt === 2 ? 2 : 4 }
  ];
  for (const c of candidates) {
    if (Math.abs(totalQ - c.q) <= 0.02) return { beats: c.beats, beatType: c.beatType };
  }
  return null;
}

function sfMeasureStaffBeatTotals(model, mi) {
  const totals = [];
  for (const part of (model && model.parts) || []) {
    const m = part.measures && part.measures[mi];
    if (!m) continue;
    const numStaves = part.staves || 1;
    for (let st = 1; st <= numStaves; st++) {
      const items = (m.entries || []).filter(e =>
        (e.kind === 'note' || e.kind === 'rest') && !e.isGrace && !e.isChord && (e.staff || 1) === st
      );
      if (!items.length) continue;
      // Pick primary voice on that staff
      const primaryVoice = items[0].voice || '1';
      const vItems = items.filter(e => (e.voice || '1') === primaryVoice);
      const isWholeRest = vItems.length === 1 && vItems[0].isRest && (
        vItems[0].measureRest || (vItems[0].type === 'whole' && !vItems[0].dots)
      );
      if (isWholeRest) continue;
      const sumQ = vItems.reduce((s, e) => s + (e.durationQ || 0), 0);
      if (sumQ > 0.1) totals.push(sumQ);
    }
  }
  return totals;
}

function sfSuggestTimeSigChanges(model) {
  const parts = (model && model.parts) || [];
  if (!parts.length) return [];
  let maxMeasures = 0;
  for (const p of parts) {
    if (p.measures && p.measures.length > maxMeasures) maxMeasures = p.measures.length;
  }

  let totalStaves = 0;
  for (const p of parts) totalStaves += (p.staves || 1);

  const suggestions = [];
  for (let mi = 1; mi < maxMeasures; mi++) {
    const eff = sfGetEffectiveTimeSig(model, mi);
    const activeQ = eff.beats * 4 / eff.beatType;
    const totals = sfMeasureStaffBeatTotals(model, mi);
    if (!totals.length) continue;
    const minNeeded = totalStaves > 1 ? 2 : 1;
    if (totals.length < minNeeded) continue;

    const counts = {};
    for (const tq of totals) {
      const cand = sfBeatTotalToMeter(tq, eff.beatType);
      if (!cand) continue;
      const k = `${cand.beats}/${cand.beatType}`;
      counts[k] = (counts[k] || 0) + 1;
    }

    let bestKey = null, bestCount = 0;
    for (const k of Object.keys(counts)) {
      if (counts[k] > bestCount) { bestCount = counts[k]; bestKey = k; }
    }
    if (!bestKey) continue;
    if (bestCount / totals.length < 0.6) continue;

    const [bStr, btStr] = bestKey.split('/');
    const beats = Number(bStr), beatType = Number(btStr);
    if (beats === eff.beats && beatType === eff.beatType) continue;
    // Never suggest an equivalent-length meter (e.g. 4/4 for a complete 2/2 bar, or 3/4 for 6/8)
    if (Math.abs((beats * 4 / beatType) - activeQ) <= 0.02) continue;

    // Determine if thisBarOnly: check if mi+1 matches activeQ
    let thisBarOnly = false;
    if (mi + 1 < maxMeasures) {
      const nextTotals = sfMeasureStaffBeatTotals(model, mi + 1);
      if (nextTotals.length && nextTotals.every(tq => Math.abs(tq - activeQ) <= 0.02)) {
        thisBarOnly = true;
      }
    }

    const mNum = (parts[0] && parts[0].measures[mi] && parts[0].measures[mi].number) || String(mi + 1);
    suggestions.push({
      measureIndex: mi,
      beats,
      beatType,
      thisBarOnly,
      allAgree: bestCount === totals.length && totals.length >= 2,
      label: `Set m. ${mNum} to ${beats}/${beatType}${thisBarOnly ? ' (1 bar)' : ''}`
    });
  }
  return suggestions;
}

function sfAutoInferTimeSigChanges(model, hints) {
  const meterMode = hints && hints.meterMode ? hints.meterMode : 'auto';
  const rawTimeSig = hints && hints.timeSig ? String(hints.timeSig).trim() : '';
  const tsMatch = meterMode !== 'changes' ? rawTimeSig.match(/^(\d{1,2})\/(\d{1,2})$/) : null;
  if (tsMatch) {
    const targetB = Math.max(1, Number(tsMatch[1]));
    const targetBt = Math.max(1, Number(tsMatch[2]));
    const targetSym = (targetB === 2 && targetBt === 2) ? 'cut' : null;
    const parts = (model && model.parts) || [];
    let changedBars = 0;
    for (const p of parts) {
      const measures = p.measures || [];
      for (let mi = 0; mi < measures.length; mi++) {
        const m = measures[mi];
        if (!m) continue;
        const prevB = (m.time && m.time.beats) || 4;
        const prevBt = (m.time && m.time.beatType) || 4;
        const prevExpectedQ = prevB * 4 / prevBt;
        const changed = prevB !== targetB || prevBt !== targetBt;
        m.time = { beats: targetB, beatType: targetBt, symbol: targetSym };
        m.hasTimeAttr = (mi === 0);
        if (changed) {
          changedBars++;
          const normalized = sfNormalizeMeasureRestsInMeasure(m, { prevExpectedQ });
          if (!normalized) {
            sfSyncMeasureBackups(m);
            sfRecalcMeasureOnsets(m);
          }
        }
      }
    }
    if (changedBars > 0) {
      model.autoRepairs = model.autoRepairs || [];
      model.autoRepairs.push({
        kind: 'time_signature_infer',
        measureNumber: '1',
        partName: 'All parts',
        detail: `Applied pre-scan time signature ${targetB}/${targetBt}`
      });
    }
    return model;
  }

  if (meterMode === 'single') {
    const parts = (model && model.parts) || [];
    if (!parts.length) return model;
    let maxMeasures = 0;
    const counts = {};
    for (const p of parts) {
      const measures = p.measures || [];
      if (measures.length > maxMeasures) maxMeasures = measures.length;
      for (const m of measures) {
        if (!m || !m.time) continue;
        const b = m.time.beats || 4;
        const bt = m.time.beatType || 4;
        const k = `${b}/${bt}`;
        counts[k] = (counts[k] || 0) + 1;
      }
    }
    const keys = Object.keys(counts);
    if (keys.length < 2 || maxMeasures === 0) return model;
    keys.sort((a, b) => counts[b] - counts[a]);
    const [domBStr, domBtStr] = keys[0].split('/');
    const domBeats = Number(domBStr);
    const domBeatType = Number(domBtStr);

    const outliers = [];
    for (let mi = 0; mi < maxMeasures; mi++) {
      let differs = false;
      for (const p of parts) {
        const m = p.measures && p.measures[mi];
        if (!m || !m.time) continue;
        if ((m.time.beats || 4) !== domBeats || (m.time.beatType || 4) !== domBeatType) {
          differs = true;
          break;
        }
      }
      if (differs) outliers.push(mi);
    }

    if (outliers.length > 0 && outliers.length < maxMeasures / 2) {
      model.autoRepairs = model.autoRepairs || [];
      for (const mi of outliers) {
        const nextKeepDom = [];
        if (mi + 1 < maxMeasures) {
          for (const p of parts) {
            const nextM = p.measures && p.measures[mi + 1];
            if (nextM && !nextM.hasTimeAttr && nextM.time &&
                (nextM.time.beats || 4) === domBeats && (nextM.time.beatType || 4) === domBeatType) {
              nextKeepDom.push(nextM);
              nextM.hasTimeAttr = true;
            }
          }
        }
        sfSetMeasureTimeSig(model, mi, domBeats, domBeatType, { thisBarOnly: true });
        for (const nm of nextKeepDom) nm.hasTimeAttr = false;
        const mNum = (parts[0] && parts[0].measures[mi] && parts[0].measures[mi].number) || String(mi + 1);
        model.autoRepairs.push({
          kind: 'time_signature_infer',
          measureNumber: mNum,
          partName: 'All parts',
          detail: `Kept single meter ${domBeats}/${domBeatType}`
        });
      }
    }
    return model;
  }

  const sugs = sfSuggestTimeSigChanges(model);
  if (!sugs.length) return model;
  model.autoRepairs = model.autoRepairs || [];

  let i = 0;
  while (i < sugs.length) {
    if (!sugs[i].allAgree) { i++; continue; }
    let j = i;
    while (j + 1 < sugs.length &&
           sugs[j + 1].allAgree &&
           sugs[j + 1].measureIndex === sugs[j].measureIndex + 1 &&
           sugs[j + 1].beats === sugs[i].beats &&
           sugs[j + 1].beatType === sugs[i].beatType) {
      j++;
    }
    const runLen = j - i + 1;
    // Two half-length bars in a row are one printed bar split over a line break or repeat, not a new
    // meter, unless the teacher said the meter changes.
    const printed = sfGetEffectiveTimeSig(model, sugs[i].measureIndex);
    const splitBar = meterMode !== 'changes' && !!printed &&
      Math.abs(2 * sugs[i].beats / sugs[i].beatType - printed.beats / printed.beatType) < 1e-6;
    if (runLen >= 2 && !splitBar) {
      const startMi = sugs[i].measureIndex;
      const b = sugs[i].beats, bt = sugs[i].beatType;
      sfSetMeasureTimeSig(model, startMi, b, bt, { thisBarOnly: false });
      const mNum = (model.parts[0] && model.parts[0].measures[startMi] && model.parts[0].measures[startMi].number) || String(startMi + 1);
      model.autoRepairs.push({
        kind: 'time_signature_infer',
        measureNumber: mNum,
        partName: 'All parts',
        detail: `Inferred ${b}/${bt} across ${runLen} consecutive measures`
      });
    } else if (meterMode === 'changes' && runLen === 1) {
      const startMi = sugs[i].measureIndex;
      const b = sugs[i].beats, bt = sugs[i].beatType;
      sfSetMeasureTimeSig(model, startMi, b, bt, { thisBarOnly: true });
      const mNum = (model.parts[0] && model.parts[0].measures[startMi] && model.parts[0].measures[startMi].number) || String(startMi + 1);
      model.autoRepairs.push({
        kind: 'time_signature_infer',
        measureNumber: mNum,
        partName: 'All parts',
        detail: `Inferred ${b}/${bt} for 1 measure`
      });
    }
    i = j + 1;
  }
  return model;
}

// ---------- Tempo Editor Helpers (#152)
function sfIsTempoEntry(e) {
  if (!e || e.kind !== 'other') return false;
  if (e.tempoBpm > 0) return true;
  if ((e.tag === 'direction' || e.tag === 'sound') && e.rawXml) {
    return /<metronome\b/.test(e.rawXml) || /<sound\b[^>]*\btempo\s*=/.test(e.rawXml);
  }
  return false;
}

function sfExtractTempoFromMeasure(measure) {
  if (!measure || !Array.isArray(measure.entries)) return null;
  for (const e of measure.entries) {
    if (!sfIsTempoEntry(e) || !e.rawXml) continue;
    let el;
    try { el = sfParseXml(e.rawXml); } catch { continue; }
    const metEl = sfXmlFindFirst(el, 'metronome');
    const sndEl = el.tag === 'sound' ? el : sfXmlFindFirst(el, 'sound');
    const wordsEl = e.tag === 'direction' ? sfXmlFindFirst(el, 'words') : null;

    let beatUnit = 'quarter';
    let beatUnitDot = false;
    let bpm = 0;

    if (metEl) {
      const bu = sfXmlChildText(metEl, 'beat-unit').toLowerCase();
      if (bu === 'half' || bu === 'eighth' || bu === 'quarter') beatUnit = bu;
      beatUnitDot = !!sfXmlChild(metEl, 'beat-unit-dot');
      const pm = Number(sfXmlChildText(metEl, 'per-minute'));
      if (isFinite(pm) && pm > 0) bpm = Math.round(pm);
    }
    if (bpm <= 0 && sndEl) {
      const st = Number(sndEl.attrs.tempo);
      if (isFinite(st) && st > 0) bpm = Math.round(st);
    }
    if (bpm > 0) {
      return {
        bpm,
        beatUnit,
        beatUnitDot,
        label: wordsEl ? sfXmlText(wordsEl).trim() : ''
      };
    }
  }
  return null;
}

function sfGetMeasureTempo(model, measureIndex) {
  const part0 = model && model.parts && model.parts[0];
  const measures = (part0 && part0.measures) || [];
  const mi = Math.max(0, Math.min(measures.length - 1, Math.trunc(Number(measureIndex) || 0)));
  if (!measures.length) {
    return { bpm: 100, beatUnit: 'quarter', beatUnitDot: false, label: '', explicit: false };
  }

  const atCur = sfExtractTempoFromMeasure(measures[mi]);
  if (atCur) {
    return Object.assign({}, atCur, { explicit: true });
  }
  for (let i = mi - 1; i >= 0; i--) {
    const prev = sfExtractTempoFromMeasure(measures[i]);
    if (prev) {
      return Object.assign({}, prev, { explicit: false });
    }
  }
  return { bpm: 100, beatUnit: 'quarter', beatUnitDot: false, label: '', explicit: false };
}

function sfRemoveMeasureTempo(model, measureIndex) {
  const parts = (model && model.parts) || [];
  const mi = Math.trunc(Number(measureIndex) || 0);
  if (!parts.length || mi < 0) return false;
  let removed = false;
  for (const p of parts) {
    const m = p.measures && p.measures[mi];
    if (!m || !Array.isArray(m.entries)) continue;
    const before = m.entries.length;
    m.entries = m.entries.filter(e => !sfIsTempoEntry(e));
    if (m.entries.length !== before) {
      removed = true;
      sfRecalcMeasureOnsets(m);
    }
  }
  return removed;
}

function sfSetMeasureTempo(model, measureIndex, bpm, opts) {
  const parts = (model && model.parts) || [];
  const mi = Math.trunc(Number(measureIndex) || 0);
  if (!parts.length || !parts[0].measures || mi < 0 || mi >= parts[0].measures.length) return false;

  const o = opts || {};
  const clampedBpm = Math.max(20, Math.min(300, Math.round(Number(bpm) || 100)));
  const beatUnit = (o.beatUnit === 'half' || o.beatUnit === 'eighth') ? o.beatUnit : 'quarter';
  const beatUnitDot = !!o.beatUnitDot;
  const label = String(o.label == null ? '' : o.label).trim();

  const baseMult = beatUnit === 'half' ? 2 : (beatUnit === 'eighth' ? 0.5 : 1);
  const mult = baseMult * (beatUnitDot ? 1.5 : 1);
  const quarterBpm = Math.round(clampedBpm * mult * 100) / 100;

  sfRemoveMeasureTempo(model, mi);

  const labelXml = label
    ? `<direction-type><words font-weight="bold">${sfXmlEscape(label)}</words></direction-type>`
    : '';
  const dotXml = beatUnitDot ? '<beat-unit-dot/>' : '';
  const rawXml = `<direction placement="above">${labelXml}<direction-type><metronome><beat-unit>${beatUnit}</beat-unit>${dotXml}<per-minute>${clampedBpm}</per-minute></metronome></direction-type><sound tempo="${quarterBpm}"/></direction>`;

  const m0 = parts[0].measures[mi];
  const insertIdx = m0.entries.findIndex(e => !e.isAttributesSlot);
  const dirEntry = {
    id: sfNextEntryId(0, mi, m0),
    kind: 'other',
    partIndex: 0,
    measureIndex: mi,
    tag: 'direction',
    rawXml,
    markingKind: 'tempo',
    markingValue: label || String(clampedBpm),
    tempoBpm: quarterBpm,
    onsetQ: 0
  };
  m0.entries.splice(insertIdx >= 0 ? insertIdx : m0.entries.length, 0, dirEntry);
  sfRecalcMeasureOnsets(m0);
  return true;
}

// ---------- Key Signature Editor Helpers (#154)
function sfGetEffectiveKeySig(model, measureIndex) {
  const parts = (model && model.parts) || [];
  const mi = Math.max(0, Math.trunc(Number(measureIndex) || 0));
  const order = parts.length ? [parts[0], ...parts.slice(1)] : [];

  for (const p of order) {
    const m = p.measures && p.measures[mi];
    if (m && m.hasKeyAttr && m.key) {
      return { fifths: m.key.fifths || 0, mode: m.key.mode || 'major', explicit: true };
    }
  }
  for (let i = mi - 1; i >= 0; i--) {
    for (const p of order) {
      const m = p.measures && p.measures[i];
      if (m && m.hasKeyAttr && m.key) {
        return { fifths: m.key.fifths || 0, mode: m.key.mode || 'major', explicit: false };
      }
    }
  }
  const firstM = parts[0] && parts[0].measures && parts[0].measures[mi];
  if (firstM && firstM.key) {
    return { fifths: firstM.key.fifths || 0, mode: firstM.key.mode || 'major', explicit: false };
  }
  return { fifths: 0, mode: 'major', explicit: false };
}

function sfSetMeasureKeySig(model, measureIndex, fifths, opts) {
  const parts = (model && model.parts) || [];
  const mi = Math.trunc(Number(measureIndex) || 0);
  if (!parts.length || mi < 0) return false;
  let maxMeasures = 0;
  for (const p of parts) {
    if (p.measures && p.measures.length > maxMeasures) maxMeasures = p.measures.length;
  }
  if (mi >= maxMeasures) return false;

  const o = opts || {};
  const clampedFifths = Math.max(-7, Math.min(7, Math.round(Number(fifths) || 0)));
  const mode = o.mode || 'major';
  const modeGiven = !!o.mode;
  const oldFifths = sfGetEffectiveKeySig(model, mi).fifths;
  const updatePitches = o.updateUnmarkedPitches !== false && oldFifths !== clampedFifths;

  for (const p of parts) {
    const measures = p.measures || [];
    if (!measures[mi]) continue;
    const trSemis = sfTransposeSemis(p.transpose);
    for (let i = mi; i < measures.length; i++) {
      const m = measures[i];
      if (i > mi && m.hasKeyAttr) break;
      m.key = { fifths: clampedFifths, mode, modeGiven };
      if (i === mi) m.hasKeyAttr = true;

      if (updatePitches) {
        const mTrSemis = m.activeTranspose ? sfTransposeSemis(m.activeTranspose) : trSemis;
        for (const e of m.entries || []) {
          if (e.kind !== 'note' || e.isRest || e.spoken || !e.step || !isFinite(e.octave)) continue;
          if (!e.accidental && (e.alter || 0) === sfKeyAlterForStep(oldFifths, e.step)) {
            e.alter = sfKeyAlterForStep(clampedFifths, e.step);
            e.midi = sfPitchToMidi(e.step, e.octave, e.alter);
            e.soundingMidi = e.midi !== null ? e.midi + mTrSemis : null;
          }
        }
      }
    }
  }
  return true;
}

function sfRemoveMeasureKeySig(model, measureIndex) {
  const parts = (model && model.parts) || [];
  const mi = Math.trunc(Number(measureIndex) || 0);
  if (!parts.length || mi <= 0) return false;

  let anyExplicit = false;
  for (const p of parts) {
    const m = p.measures && p.measures[mi];
    if (m && m.hasKeyAttr) {
      anyExplicit = true;
      m.hasKeyAttr = false;
    }
  }
  if (!anyExplicit) return false;

  const prev = sfGetEffectiveKeySig(model, mi - 1);
  for (const p of parts) {
    const measures = p.measures || [];
    for (let i = mi; i < measures.length; i++) {
      const m = measures[i];
      if (i > mi && m.hasKeyAttr) break;
      m.key = { fifths: prev.fifths, mode: prev.mode, modeGiven: false };
    }
  }
  return true;
}

// ---------- Dedupe Doubled Identical Chord Heads
function sfDedupeChordNotes(model) {
  if (!model || !Array.isArray(model.parts)) return 0;
  let removed = 0;
  for (let pi = 0; pi < model.parts.length; pi++) {
    const part = model.parts[pi];
    for (let mi = 0; mi < (part.measures || []).length; mi++) {
      const m = part.measures[mi];
      if (!m || !Array.isArray(m.entries) || !m.entries.length) continue;
      const seen = new Set();
      const kept = [];
      let changed = false;
      for (const e of m.entries) {
        if (e.kind === 'note' && !e.isRest && !e.isGrace && e.step && isFinite(e.octave)) {
          const onsetKey = isFinite(e.onsetQ) ? Math.round(e.onsetQ * 1000) : 0;
          const key = `${e.staff || 1}:${e.voice || '1'}:${onsetKey}:${e.step}:${e.octave}:${e.alter || 0}`;
          if (e.isChord && seen.has(key)) {
            removed++;
            changed = true;
            continue;
          }
          seen.add(key);
        }
        kept.push(e);
      }
      if (changed) {
        m.entries = kept;
      }
    }
  }
  model.dedupedChords = removed;
  return removed;
}

if (typeof window !== 'undefined') {
  window.sfDedupeChordNotes = sfDedupeChordNotes;
}

function sfNormalizeMeasureRestsInMeasure(m, opts) {
  if (!m || !Array.isArray(m.entries)) return 0;
  const expectedQ = ((m.time && m.time.beats) || 4) * 4 / ((m.time && m.time.beatType) || 4);
  const prevExpectedQ = opts && opts.prevExpectedQ > 0 ? opts.prevExpectedQ : 0;

  const byStaff = {};
  for (const e of m.entries) {
    if (e.isGrace) continue;
    if (e.kind !== 'note' && e.kind !== 'rest') continue;
    const st = e.staff || 1;
    (byStaff[st] || (byStaff[st] = [])).push(e);
  }

  let changed = 0;
  for (const st of Object.keys(byStaff)) {
    const list = byStaff[st];
    if (list.length !== 1) continue;
    const e = list[0];
    if (e.kind !== 'rest' && !e.isRest) continue;

    const durQ = e.durationQ || 0;
    const staleMeasureRest = !!(e.measureRest && Math.abs(durQ - expectedQ) > 0.01);
    const overfullLoneRest = !e.measureRest && durQ > expectedQ + 0.01;
    const meterChangedRest = prevExpectedQ > 0 &&
      Math.abs(durQ - prevExpectedQ) <= 0.01 &&
      Math.abs(expectedQ - prevExpectedQ) > 0.01;
    // A whole rest hangs under a line and a half rest sits on it, so scans often
    // read a whole-bar rest as a half (or dotted half). Only the caller knows
    // another staff fills the bar; a lone quarter rest more likely lost notes.
    const shortWholeRestGlyph = !!(opts && opts.fillShortWholeRests) && !e.measureRest &&
      durQ < expectedQ - 0.01 && (e.type === 'half' || e.type === 'whole');

    if (!staleMeasureRest && !overfullLoneRest && !meterChangedRest && !shortWholeRestGlyph) continue;

    const curDiv = m.divisions || 1;
    let scale = 0;
    for (const f of [1, 2, 3, 4]) {
      const scaled = expectedQ * curDiv * f;
      if (Math.abs(scaled - Math.round(scaled)) < 1e-9) {
        scale = f;
        break;
      }
    }
    if (!scale) continue;
    if (scale > 1) {
      m.divisions = curDiv * scale;
      for (const entry of m.entries) {
        if (typeof entry.durationDivs === 'number' && isFinite(entry.durationDivs)) {
          entry.durationDivs = Math.round(entry.durationDivs * scale);
        }
        if (entry.kind === 'backup' && typeof entry.targetDivs === 'number' && isFinite(entry.targetDivs)) {
          entry.targetDivs = Math.round(entry.targetDivs * scale);
        }
      }
    }

    e.measureRest = true;
    e.type = 'whole';
    e.dots = 0;
    e.timeModification = null;
    sfSetEntryTupletNotation(e, null);
    e.durationDivs = Math.round(expectedQ * (m.divisions || 1));
    e.durationQ = e.durationDivs / (m.divisions || 1);
    changed++;
  }

  if (changed > 0) {
    sfRecalcMeasureOnsets(m);
    sfSyncMeasureBackups(m);
  }
  return changed;
}

// True when some staff of this bar, in any part, plays exactly the full bar:
// proof the bar really is that long (not a pickup) before a short lone rest is
// stretched to fill it.
function sfBarHasFullStaff(parts, mi, expectedQ) {
  for (const part of parts) {
    const m = part.measures && part.measures[mi];
    if (!m || !Array.isArray(m.entries)) continue;
    const totals = {};
    for (const e of m.entries) {
      if (e.isGrace || e.isChord) continue;
      if (e.kind !== 'note' && e.kind !== 'rest' && e.kind !== 'forward') continue;
      const key = `${e.staff || 1}:${e.voice || '1'}`;
      totals[key] = (totals[key] || 0) + (e.durationQ || 0);
    }
    if (Object.values(totals).some(q => Math.abs(q - expectedQ) <= 0.01)) return true;
  }
  return false;
}

// Scans sometimes add a second layer that holds nothing but one short rest next
// to a layer of notes that already fills the bar. It plays nothing and shows up
// as a stray rest above or below the staff, so drop it (and its backup).
function sfAutoDropStrayLayerRests(model) {
  if (!model || !Array.isArray(model.parts)) return 0;
  model.autoRepairs = model.autoRepairs || [];
  let total = 0;
  model.parts.forEach((part, pi) => (part.measures || []).forEach((m, mi) => {
    if (!m || !Array.isArray(m.entries) || m.implicit || String(m.number) === '0') return;
    const expectedQ = ((m.time && m.time.beats) || 4) * 4 / ((m.time && m.time.beatType) || 4);
    const layers = {};
    for (const e of m.entries) {
      if (e.isGrace) continue;
      if (e.kind !== 'note' && e.kind !== 'rest' && e.kind !== 'forward') continue;
      const key = `${e.staff || 1}:${e.voice || '1'}`;
      (layers[key] || (layers[key] = { staff: e.staff || 1, entries: [] })).entries.push(e);
    }
    const playedQ = l => l.entries.reduce((q, e) => q + (e.isChord ? 0 : (e.durationQ || 0)), 0);
    const drop = [];
    for (const l of Object.values(layers)) {
      const only = l.entries.length === 1 ? l.entries[0] : null;
      if (!only || only.kind !== 'rest' || only.measureRest || (only.durationQ || 0) >= expectedQ - 0.01) continue;
      const fullNotes = Object.values(layers).some(o => o !== l && o.staff === l.staff &&
        o.entries.some(e => e.kind === 'note') && Math.abs(playedQ(o) - expectedQ) <= 0.01);
      if (fullNotes) drop.push(only);
    }
    if (!drop.length) return;
    m.entries = m.entries.filter(e => !drop.includes(e));
    // A backup with no notes after it (before the next backup) now rewinds for nothing.
    m.entries = m.entries.filter((e, i) => {
      if (e.kind !== 'backup') return true;
      for (let j = i + 1; j < m.entries.length && m.entries[j].kind !== 'backup'; j++) {
        const k = m.entries[j].kind;
        if (k === 'note' || k === 'rest' || k === 'forward') return true;
      }
      return false;
    });
    sfRecalcMeasureOnsets(m);
    total += drop.length;
    model.autoRepairs.push({
      kind: 'stray_layer_rest',
      measureNumber: m.number || String(mi + 1),
      partName: part.name || ('Part ' + (pi + 1)),
      detail: 'Removed a stray rest from an empty second layer'
    });
  }));
  return total;
}

function sfAutoFixOverfullMeasureRests(model) {
  if (!model || !Array.isArray(model.parts)) return 0;
  model.autoRepairs = model.autoRepairs || [];
  let totalFixed = 0;

  for (let pi = 0; pi < model.parts.length; pi++) {
    const part = model.parts[pi];
    const measures = part.measures || [];
    for (let mi = 0; mi < measures.length; mi++) {
      const m = measures[mi];
      if (!m || m.implicit || String(m.number) === '0') continue;
      const expectedQ = ((m.time && m.time.beats) || 4) * 4 / ((m.time && m.time.beatType) || 4);
      const fixed = sfNormalizeMeasureRestsInMeasure(m, {
        fillShortWholeRests: sfBarHasFullStaff(model.parts, mi, expectedQ)
      });
      if (fixed > 0) {
        totalFixed += fixed;
        model.autoRepairs.push({
          kind: 'measure_rest',
          measureNumber: m.number || String(mi + 1),
          partName: part.name || ('Part ' + (pi + 1)),
          detail: 'Normalized whole-bar rest to match the time signature'
        });
      }
    }
  }

  model.autoFixedMeasureRests = totalFixed;
  return totalFixed;
}

// ---------- Tuplet Auto-Repair (measure-fill driven) ----------
// Scanners routinely swap duplet/triplet/plain groupings (a printed duplet
// becomes a "triplet", a bare run of eighths is really duplet pairs). For each
// voice whose bar does not add up, try relabelling each equal-note run as
// plain, duplet pairs, or triplet triples, and accept a relabelling only when
// the voice then fills the bar exactly. Nothing is guessed from one bar alone:
// the time signature is the proof. Changes are logged in model.autoRepairs.

function sfTupletPlainQ(entry) {
  const base = SF_TYPE_TO_Q[entry.type];
  if (!base) return null;
  let q = base;
  for (let d = 0; d < (entry.dots || 0); d++) q *= 1.5;
  return q;
}

function sfSetEntryTupletNotation(entry, kind) {
  let xml = (entry.extraXml || '').replace(/<tuplet\b[^>]*\/>|<tuplet\b[^>]*>[\s\S]*?<\/tuplet>/g, '');
  xml = xml.replace(/<notations>\s*<\/notations>/g, '');
  if (kind === 'start' || kind === 'stop') {
    const tag = kind === 'start'
      ? '<tuplet number="1" type="start" show-number="actual"/>'
      : '<tuplet number="1" type="stop"/>';
    if (/<\/notations>/.test(xml)) xml = xml.replace(/<\/notations>/, `${tag}</notations>`);
    else xml += `<notations>${tag}</notations>`;
  }
  entry.extraXml = xml;
}

function sfExtractBeam1Spans(anchors) {
  const spans = [];
  let open = null;
  anchors.forEach((x, idx) => {
    const xml = String(x.anchor.extraXml || '');
    for (const m of xml.matchAll(/<beam\b[^>]*\bnumber="1"[^>]*>\s*(begin|continue|end)\s*<\/beam>/gi)) {
      const val = m[1].toLowerCase();
      if (val === 'begin') open = idx;
      else if (val === 'end' && open != null) {
        spans.push([open, idx]);
        open = null;
      }
    }
  });
  return spans;
}

function sfFindMarkedTupletSpan(anchors, targetIdx) {
  const stack = [];
  let match = null;
  anchors.forEach((x, idx) => {
    const xml = String(x.anchor.extraXml || '');
    for (const m of xml.matchAll(/<tuplet\b[^>]*\btype="(start|stop)"[^>]*\/?>/gi)) {
      if (m[1].toLowerCase() === 'start') {
        stack.push(idx);
      } else if (m[1].toLowerCase() === 'stop' && stack.length) {
        const s = stack.pop();
        if (s <= targetIdx && targetIdx <= idx) {
          if (!match || (idx - s) < (match[1] - match[0])) match = [s, idx];
        }
      }
    }
  });
  return match;
}

function sfCollectStreamAnchors(measure, filterStaff, filterVoice) {
  const groups = {};
  for (const e of measure.entries || []) {
    if (e.isGrace) continue;
    if (e.kind !== 'note' && e.kind !== 'rest') continue;
    const st = e.staff || 1;
    const v = e.voice || '1';
    if (filterStaff != null && st !== filterStaff) continue;
    if (filterVoice != null && v !== filterVoice) continue;
    const key = `${st}:${v}`;
    const g = groups[key] || (groups[key] = []);
    if (e.isChord) {
      if (g.length) g[g.length - 1].chords.push(e);
    } else {
      g.push({ anchor: e, chords: [] });
    }
  }
  return groups;
}

// The scanner often keeps marking triplets after the real one ends (four notes marked, not
// three). Counting in threes from the start of the run, each three may stay a triplet or be
// plain, and the one or two left over are plain. tms: the run's time modifications.
function sfTripletTrims(tms) {
  const n = tms.length;
  if (n === 3 || n > 12 || !tms.every(t => t && t.actualNotes === 3 && t.normalNotes === 2)) return [];
  if (n < 3) return [{ groups: [], assign: tms.map(() => null) }];
  const threes = Math.floor(n / 3);
  const out = [];
  for (let keep = 1; keep < 1 << threes; keep++) {
    const groups = [];
    for (let t = 0; t < threes; t++) if ((keep >> t) & 1) groups.push([t * 3, t * 3 + 2]);
    out.push({ groups, assign: tms.map((_, i) => groups.some(g => i >= g[0] && i <= g[1]) ? { actualNotes: 3, normalNotes: 2 } : null) });
  }
  return out;
}

// Gaps often name no voice. One belongs to the note before it, or the note after it when it
// opens a voice.
function sfGapNeighbor(entries, i) {
  for (const step of [-1, 1]) {
    for (let j = i + step; entries[j] && entries[j].kind !== 'backup'; j += step) {
      if (entries[j].kind === 'note' || entries[j].kind === 'rest') return entries[j];
    }
  }
  return null;
}

// The scanner lines a second voice's entrance up with a note in the first voice. When a tuplet
// repair moves that note, the entrance goes with it. group: the repaired voice, whose onsets
// are still the old ones.
function sfMoveOpeningGaps(m, group, expectedQ) {
  const moved = [];
  let now = 0;
  for (const { anchor } of group.anchors) {
    if (Math.abs(anchor.onsetQ - now) > 0.001) moved.push({ was: anchor.onsetQ, now });
    now += anchor.durationQ || 0;
  }
  m.entries.forEach((gap, i) => {
    if (gap.kind !== 'forward' || gap.voice || !m.entries[i - 1] || m.entries[i - 1].kind !== 'backup' || m.entries[i - 1].targetDivs) return;
    const next = sfGapNeighbor(m.entries, i);
    if (!next || (next.staff || 1) !== group.staff || (next.voice || '1') === group.voice) return;
    const gapQ = gap.durationDivs / m.divisions;
    const hit = moved.find(x => Math.abs(x.was - gapQ) < 0.001);
    let restQ = 0;
    for (let j = i + 1; m.entries[j] && m.entries[j].kind !== 'backup'; j++) {
      const e = m.entries[j];
      if (!e.isChord && !e.isGrace && e.durationDivs > 0) restQ += e.durationDivs / m.divisions;
    }
    if (!hit || Math.abs(gapQ + restQ - expectedQ) < 0.001 || hit.now + restQ > expectedQ + 0.001) return;
    const divs = hit.now * m.divisions;
    if (Math.abs(divs - Math.round(divs)) < 1e-6) gap.durationDivs = Math.round(divs);
  });
}

// The gaps the scanner left after notes of one voice.
function sfVoiceGaps(measure, staff, voice) {
  const gaps = [];
  let mine = false;
  for (const e of measure.entries || []) {
    if (e.kind === 'backup') mine = false;
    else if (e.kind === 'forward') { if (mine && e.durationDivs > 0) gaps.push(e); }
    else if ((e.kind === 'note' || e.kind === 'rest') && !e.isGrace) mine = (e.staff || 1) === staff && (e.voice || '1') === voice;
  }
  return gaps;
}

function sfAutoFixTuplets(model) {
  if (!model || !Array.isArray(model.parts)) return 0;
  model.autoRepairs = model.autoRepairs || [];
  let totalFixed = 0;

  for (let pi = 0; pi < model.parts.length; pi++) {
    const part = model.parts[pi];
    const measures = part.measures || [];
    for (let mi = 0; mi < measures.length; mi++) {
      const m = measures[mi];
      if (!m || mi === 0 || m.implicit || String(m.number) === '0') continue;
      const beats = (m.time && m.time.beats) || 4;
      const bt = (m.time && m.time.beatType) || 4;
      const expectedQ = beats * 4 / bt;

      // Group anchors (non-chord notes/rests) per (staff, voice), keeping
      // each anchor's chord notes attached.
      const voiceGroups = {};
      const gapQ = {};
      for (const [i, e] of (m.entries || []).entries()) {
        if (e.isGrace) continue;
        if (e.kind === 'forward' && e.durationDivs > 0) {
          const near = e.voice ? e : sfGapNeighbor(m.entries, i) || e;
          const key = `${near.staff || 1}:${near.voice || '1'}`;
          gapQ[key] = (gapQ[key] || 0) + e.durationDivs / (m.divisions || 1);
        }
        if (e.kind !== 'note' && e.kind !== 'rest') continue;
        const st = e.staff || 1;
        const v = e.voice || '1';
        const key = `${st}:${v}`;
        const g = voiceGroups[key] || (voiceGroups[key] = { staff: st, voice: v, anchors: [] });
        if (e.isChord) {
          if (g.anchors.length) g.anchors[g.anchors.length - 1].chords.push(e);
        } else {
          g.anchors.push({ anchor: e, chords: [], plainQ: sfTupletPlainQ(e) });
        }
      }

      let measureFixed = 0;
      const convertedAnchors = new Set();
      for (const gk of Object.keys(voiceGroups)) {
        const g = voiceGroups[gk];
        const anchors = g.anchors;
        if (!anchors.length) continue;
        if (anchors.length === 1 && (anchors[0].anchor.measureRest ||
            (anchors[0].anchor.kind === 'rest' && anchors[0].anchor.type === 'whole'))) continue;
        const sumQ = anchors.reduce((acc, x) => acc + (x.anchor.durationQ || 0), 0);
        if (Math.abs(sumQ - expectedQ) < 0.001) continue;
        // Short because of a gap, not a misread tuplet, unless the gap is just the time an
        // extra "triplet" note lost. A gap of whole triplet notes means notes the scanner
        // missed. Only a sliver, not a whole number of them, shows that plain notes were
        // marked as triplets. Then only trimming is tried, and the gaps go.
        const isTriplet = x => { const t = x.anchor.timeModification; return !!t && t.actualNotes === 3 && t.normalNotes === 2; };
        const firstTriplet = anchors.find(isTriplet);
        const from = anchors.indexOf(firstTriplet);
        const span = sfFindMarkedTupletSpan(anchors, from);
        const longRun = !!span && span[0] === from && span[1] === from + 2 && anchors.slice(from, from + 4).filter(isTriplet).length === 4;
        const gaps = longRun ? sfVoiceGaps(m, g.staff, g.voice) : [];
        const sliver = gaps.some(e => {
          const k = e.durationDivs / firstTriplet.anchor.durationDivs;
          return Math.abs(k - Math.round(k)) > 0.01;
        });
        // One lone "triplet" note can't be a triplet, so a gap of just the time it lost is its own.
        const lone = anchors.filter((x, i) => isTriplet(x) && x.plainQ != null &&
          !(anchors[i - 1] && isTriplet(anchors[i - 1])) && !(anchors[i + 1] && isTriplet(anchors[i + 1])));
        const loneLostQ = lone.reduce((q, x) => q + x.plainQ - (x.anchor.durationQ || 0), 0);
        const loneGap = lone.length > 0 && Math.abs(loneLostQ - gapQ[gk]) < 0.001;
        if (!sliver && !loneGap && gapQ[gk] && Math.abs(sumQ + gapQ[gk] - expectedQ) < 0.001) continue;

        // Segments: consecutive anchors sharing one time-modification and
        // one written value (type+dots). Each segment may be relabelled as
        // plain, duplet pairs, or triplet triples as a whole.
        const tmKey = e => {
          const tm = e.timeModification;
          return tm ? `${tm.actualNotes}/${tm.normalNotes}` : '-';
        };
        const segments = [];
        for (const x of anchors) {
          const key = `${tmKey(x.anchor)}|${x.anchor.type || ''}|${x.anchor.dots || 0}`;
          const last = segments[segments.length - 1];
          if (last && last.key === key) last.items.push(x);
          else segments.push({ key, items: [x] });
        }
        const DUPLET = { actualNotes: 2, normalNotes: 3 };
        const TRIPLET = { actualNotes: 3, normalNotes: 2 };
        // A duplet squeezes two notes into the time of three, so it belongs in 6/8, 9/8 and 12/8.
        // In 4/4 a short bar means a note was misread or missed: leave it to be flagged.
        const dupletFits = bt === 8 && beats % 3 === 0;
        for (const seg of segments) {
          const n = seg.items.length;
          const cur = seg.items.map(x => x.anchor.timeModification ? { ...x.anchor.timeModification } : null);
          const opts = [];
          const seen = new Set();
          const addOpt = (assign, groups) => {
            const sig = assign.map(t => t ? `${t.actualNotes}/${t.normalNotes}` : '-').join(',');
            if (seen.has(sig)) return;
            seen.add(sig);
            opts.push({ assign, groups });
          };
          addOpt(cur, []);
          if (sliver) {
            if (seg.items.every(x => isTriplet(x) && x.plainQ != null)) {
              for (const o of sfTripletTrims(cur)) if (o.assign[0] || n < 3) addOpt(o.assign, o.groups);
              if (n === 3 && seg.items[0] !== firstTriplet) addOpt(cur.map(() => null), []);
            }
          } else if (seg.items.every(x => x.plainQ != null)) {
            addOpt(seg.items.map(() => null), []);
            if (dupletFits && n % 2 === 0) {
              const groups = [];
              for (let i = 0; i < n; i += 2) groups.push([i, i + 1]);
              addOpt(seg.items.map(() => ({ ...DUPLET })), groups);
            }
            if (n % 3 === 0) {
              const groups = [];
              for (let i = 0; i < n; i += 3) groups.push([i, i + 2]);
              addOpt(seg.items.map(() => ({ ...TRIPLET })), groups);
            }
            // Time missing in whole triplet notes may be notes the scanner lost, so that bar
            // is left short and flagged.
            const lost = (expectedQ - sumQ) / (seg.items[0].plainQ * 2 / 3);
            if (Math.abs(lost - Math.round(lost)) > 0.01) for (const o of sfTripletTrims(cur)) addOpt(o.assign, o.groups);
            // Mixed tilings (plain segments only): cover the segment with
            // plain singles, duplet pairs and triplet triples in any
            // combination (a printed bar often mixes plain pairs with one
            // duplet pair in a single run). Already-marked tuplet runs are
            // relabelled whole-segment only, never partially.
            if (n <= 8 && cur.every(t => t === null)) {
              const rec = (pos, assign, groups) => {
                if (pos === n) { addOpt(assign.slice(), groups.slice()); return; }
                rec(pos + 1, [...assign, null], groups);
                if (dupletFits && pos + 1 < n) rec(pos + 2, [...assign, { ...DUPLET }, { ...DUPLET }], [...groups, [pos, pos + 1]]);
                if (pos + 2 < n) rec(pos + 3, [...assign, { ...TRIPLET }, { ...TRIPLET }, { ...TRIPLET }], [...groups, [pos, pos + 2]]);
              };
              rec(0, [], []);
            }
          }
          seg.options = opts;
          seg.current = cur;
        }

        let combos = 1;
        for (const seg of segments) combos *= seg.options.length;
        if (combos > 4096) continue;

        // Search for a relabelling that fills the bar exactly, preferring
        // the fewest changed segments, then the fewest changed notes, then
        // groups that start on a beat, then groups matching a printed beam
        // group (the scanner kept the beams even when it lost the "2").
        const beatQ = (bt === 8 && beats % 3 === 0) ? 1.5 : 4 / bt;
        const segStart = [];
        segments.reduce((acc, seg) => { segStart.push(acc); return acc + seg.items.length; }, 0);
        const beamGroups = [];
        {
          const openBeam = {};
          anchors.forEach((x, gi) => {
            for (const t of String(x.anchor.extraXml || '').matchAll(/<beam number="(\d+)">(begin|continue|end)<\/beam>/g)) {
              if (t[2] === 'begin') openBeam[t[1]] = gi;
              else if (t[2] === 'end' && openBeam[t[1]] != null) {
                beamGroups.push([openBeam[t[1]], gi]);
                delete openBeam[t[1]];
              }
            }
          });
        }
        const sigDiffers = (tm, cur) => (tm && cur)
          ? (tm.actualNotes !== cur.actualNotes || tm.normalNotes !== cur.normalNotes)
          : tm !== cur;
        let best = null;
        const choice = new Array(segments.length).fill(0);
        const search = idx => {
          if (idx === segments.length) {
            let total = 0;
            let changedSegs = 0;
            let changedNotes = 0;
            let offBeat = 0;
            let beamHit = 0;
            let invalid = false;
            let onset = 0;
            const onsets = [];
            segments.forEach((seg, si) => {
              const opt = seg.options[choice[si]];
              if (choice[si] !== 0) changedSegs++;
              seg.items.forEach((x, ai) => {
                onsets.push(onset);
                const tm = opt.assign[ai];
                if (sigDiffers(tm, seg.current[ai])) changedNotes++;
                const dq = x.plainQ != null
                  ? x.plainQ * (tm ? tm.normalNotes / tm.actualNotes : 1)
                  : (x.anchor.durationQ || 0);
                total += dq;
                onset += dq;
              });
              for (const gr of opt.groups || []) {
                let groupChanged = false;
                for (let ai = gr[0]; ai <= gr[1]; ai++) {
                  if (sigDiffers(opt.assign[ai], seg.current[ai])) groupChanged = true;
                }
                if (!groupChanged) continue;
                const gOnset = onsets[segStart[si] + gr[0]];
                if (Math.abs(gOnset / beatQ - Math.round(gOnset / beatQ)) > 0.001) offBeat++;
                const beamMatched = beamGroups.some(bg => bg[0] === segStart[si] + gr[0] && bg[1] === segStart[si] + gr[1]);
                if (beamMatched) beamHit++;
                // A brand-new tuplet group in a plain run needs printed
                // evidence: it must match a beam group exactly. Without
                // this, any short bar (e.g. a missing note) could be
                // "explained" by inventing a duplet somewhere.
                if (!beamMatched && seg.current.every(t => t === null)) invalid = true;
              }
            });
            if (!changedSegs || invalid || Math.abs(total - expectedQ) >= 0.001) return;
            // Taking the triplet off one run and leaving or putting one on a later run adds up
            // too, but the scanner's mistakes come after the real triplet, not before it.
            const first = segments.findIndex(seg => seg.items.length >= 3 && seg.current.every(t => t && t.actualNotes === 3));
            if (beatQ !== 1.5 && first >= 0 && !segments[first].options[choice[first]].assign[0] &&
              segments.some((seg, si) => si !== first && seg.options[choice[si]].assign.some(Boolean))) return;
            const beamsOffBeat = beatQ === 1.5
              ? beamGroups.filter(bg => Math.abs(onsets[bg[0]] / beatQ - Math.round(onsets[bg[0]] / beatQ)) > 0.001).length : 0;
            const rank = [beamsOffBeat, changedSegs, changedNotes, offBeat, -beamHit];
            const better = !best || rank.some((v, i) => v !== best.rank[i] && rank.slice(0, i).every((u, j) => u === best.rank[j]) && v < best.rank[i]);
            if (better) best = { rank, choice: choice.slice(), changedSegs };
            return;
          }
          for (let oi = 0; oi < segments[idx].options.length; oi++) {
            choice[idx] = oi;
            search(idx + 1);
          }
        };
        search(0);
        if (!best) continue;

        // Resolve target durations, scaling the measure's divisions once if
        // any new duration would not be a whole number of divisions.
        const targets = [];
        segments.forEach((seg, si) => {
          if (best.choice[si] === 0) return;
          const opt = seg.options[best.choice[si]];
          seg.items.forEach((x, ai) => {
            const tm = opt.assign[ai];
            const newQ = x.plainQ != null ? x.plainQ * (tm ? tm.normalNotes / tm.actualNotes : 1) : x.anchor.durationQ || 0;
            targets.push({ x, tm, newQ, groups: opt.groups, ai });
          });
        });
        let factor = 0;
        for (const f of [1, 2, 3, 4, 6, 12]) {
          if (targets.every(t => Math.abs(t.newQ * f * (m.divisions || 1) - Math.round(t.newQ * f * (m.divisions || 1))) < 1e-9)) {
            factor = f;
            break;
          }
        }
        if (!factor) continue;
        if (factor > 1) {
          m.divisions = (m.divisions || 1) * factor;
          for (const e of m.entries || []) {
            if (typeof e.durationDivs === 'number' && isFinite(e.durationDivs)) e.durationDivs *= factor;
            if (e.kind === 'backup' && typeof e.targetDivs === 'number' && isFinite(e.targetDivs)) {
              e.targetDivs = Math.round(e.targetDivs * factor);
            }
          }
        }
        const div = m.divisions || 1;
        for (const t of targets) {
          const groupOf = t.groups.find(gr => t.ai >= gr[0] && t.ai <= gr[1]);
          const notation = t.tm && groupOf ? (t.ai === groupOf[0] ? 'start' : (t.ai === groupOf[1] ? 'stop' : null)) : null;
          const all = [t.x.anchor, ...t.x.chords];
          all.forEach((e, ei) => {
            e.durationDivs = Math.round(t.newQ * div);
            e.durationQ = e.durationDivs / div;
            e.timeModification = t.tm ? { ...t.tm, normalType: (e.timeModification && e.timeModification.normalType) || null } : null;
            sfSetEntryTupletNotation(e, ei === 0 ? notation : null);
          });
          convertedAnchors.add(t.x.anchor);
        }
        if (sliver) m.entries = m.entries.filter(e => !gaps.includes(e));
        sfMoveOpeningGaps(m, g, expectedQ);
        measureFixed += best.changedSegs;
        totalFixed += best.changedSegs;
      }

      if (measureFixed > 0) {
        sfRecalcMeasureOnsets(m);
        sfSyncMeasureBackups(m);
        model.autoRepairs.push({
          kind: 'tuplet',
          measureNumber: m.number || String(mi + 1),
          partName: part.name || ('Part ' + (pi + 1)),
          detail: `Fixed ${measureFixed} tuplet group${measureFixed > 1 ? 's' : ''} so the bar adds up`
        });
      }
    }
  }

  model.autoFixedTuplets = totalFixed;
  return totalFixed;
}

// Ensure every contiguous tuplet run lacking <tuplet> tags emits explicit
// start/stop markup with show-number="actual" so OSMD draws every "2"/"3".
function sfEnsureTupletNotations(model) {
  if (!model || !Array.isArray(model.parts)) return 0;
  let fixedGroups = 0;

  for (const part of model.parts) {
    for (const m of part.measures || []) {
      if (!m || !Array.isArray(m.entries)) continue;
      const streams = sfCollectStreamAnchors(m, null, null);
      for (const gk of Object.keys(streams)) {
        const anchors = streams[gk];
        let i = 0;
        while (i < anchors.length) {
          const tm = anchors[i].anchor.timeModification;
          if (!tm || !(tm.actualNotes > 0) || !(tm.normalNotes > 0) || tm.actualNotes === tm.normalNotes) {
            i++;
            continue;
          }
          let j = i + 1;
          while (j < anchors.length) {
            const tm2 = anchors[j].anchor.timeModification;
            if (!tm2 || tm2.actualNotes !== tm.actualNotes || tm2.normalNotes !== tm.normalNotes) break;
            j++;
          }
          const run = anchors.slice(i, j);
          i = j;

          if (run.some(x => /<tuplet\b/i.test(String(x.anchor.extraXml || '')))) continue;

          const actual = tm.actualNotes;
          let groups = [];
          if (run.length >= actual && run.length % actual === 0) {
            for (let k = 0; k < run.length; k += actual) {
              groups.push([k, k + actual - 1]);
            }
          } else {
            const beams = sfExtractBeam1Spans(run);
            let pos = 0;
            const cleanCover = beams.length > 0 && beams.every(([s, e]) => {
              if (s !== pos || e - s + 1 < 2) return false;
              pos = e + 1;
              return true;
            }) && pos === run.length;
            if (cleanCover) groups = beams;
            else if (run.length >= 2) groups = [[0, run.length - 1]];
          }
          if (!groups.length) continue;

          const starts = new Set(groups.map(g => g[0]));
          const stops = new Set(groups.map(g => g[1]));
          for (let k = 0; k < run.length; k++) {
            const kind = starts.has(k) ? 'start' : (stops.has(k) ? 'stop' : null);
            sfSetEntryTupletNotation(run[k].anchor, kind);
            for (const c of run[k].chords) sfSetEntryTupletNotation(c, null);
          }
          fixedGroups += groups.length;
        }
      }
    }
  }
  return fixedGroups;
}

// Manually convert a note group to duplet (2:3), triplet (3:2), or plain ('none').
function sfSetTupletGroup(model, entryId, kind, availableIds) {
  const found = sfFindEntry(model, entryId);
  if (!found) return { ok: false, changed: false };
  const { measure, entry } = found;
  if (entry.isGrace || (entry.kind !== 'note' && entry.kind !== 'rest') || entry.measureRest) {
    return { ok: false, changed: false };
  }

  const targetTm = kind === 'duplet'
    ? { actualNotes: 2, normalNotes: 3 }
    : kind === 'triplet'
      ? { actualNotes: 3, normalNotes: 2 }
      : kind === 'none'
        ? null
        : undefined;
  if (targetTm === undefined) return { ok: false, changed: false };

  const st = entry.staff || 1;
  const v = entry.voice || '1';
  const streamMap = sfCollectStreamAnchors(measure, st, v);
  const anchors = streamMap[`${st}:${v}`] || [];
  const targetIdx = anchors.findIndex(x => x.anchor === entry || x.chords.includes(entry));
  if (targetIdx < 0) return { ok: false, changed: false };

  const targetAnchor = anchors[targetIdx].anchor;
  const curTm = targetAnchor.timeModification;
  const isSameTm = !!(curTm && targetTm && curTm.actualNotes === targetTm.actualNotes && curTm.normalNotes === targetTm.normalNotes);
  const effectiveTm = (kind === 'none' || isSameTm) ? null : targetTm;

  let gStart = -1;
  let gEnd = -1;

  if (!effectiveTm) {
    if (!curTm) return { ok: false, changed: false };
    const marked = sfFindMarkedTupletSpan(anchors, targetIdx);
    if (marked) {
      gStart = marked[0];
      gEnd = marked[1];
    } else {
      gStart = targetIdx;
      gEnd = targetIdx;
      while (gStart > 0) {
        const tm = anchors[gStart - 1].anchor.timeModification;
        if (!tm || tm.actualNotes !== curTm.actualNotes || tm.normalNotes !== curTm.normalNotes) break;
        gStart--;
      }
      while (gEnd < anchors.length - 1) {
        const tm = anchors[gEnd + 1].anchor.timeModification;
        if (!tm || tm.actualNotes !== curTm.actualNotes || tm.normalNotes !== curTm.normalNotes) break;
        gEnd++;
      }
    }
  } else {
    const N = effectiveTm.actualNotes;
    const sameVal = (a, b) => !!(a.type && a.type === b.type && (a.dots || 0) === (b.dots || 0));

    // 1. Matching <beam number="1"> span of exact length N with shared value
    const beams = sfExtractBeam1Spans(anchors);
    const beamHit = beams.find(([s, e]) => s <= targetIdx && targetIdx <= e && (e - s + 1) === N &&
      anchors.slice(s, e + 1).every(x => sameVal(x.anchor, targetAnchor)));
    if (beamHit) {
      gStart = beamHit[0];
      gEnd = beamHit[1];
    } else {
      // 2. Existing marked tuplet span of exact length N (e.g. bogus 2-note triplet -> duplet)
      const marked = sfFindMarkedTupletSpan(anchors, targetIdx);
      if (marked && (marked[1] - marked[0] + 1) === N) {
        gStart = marked[0];
        gEnd = marked[1];
      } else {
        // 3. Contiguous window of N anchors sharing type + dots around targetIdx
        const minS = Math.max(0, targetIdx - N + 1);
        const maxS = Math.min(targetIdx, anchors.length - N);
        for (let s = maxS; s >= minS; s--) {
          const slice = anchors.slice(s, s + N);
          if (slice.length === N && slice.every(x => sameVal(x.anchor, targetAnchor))) {
            gStart = s;
            gEnd = s + N - 1;
            break;
          }
        }
      }
    }
    if (gStart < 0 || gEnd < 0) return { ok: false, changed: false, reason: 'need_group' };
  }

  const groupIds = anchors.slice(gStart, gEnd + 1).flatMap(({ anchor, chords }) =>
    [anchor.id, ...chords.map(e => e.id)]);
  if (availableIds && groupIds.some(id => !availableIds.has(id))) {
    return { ok: false, changed: false, reason: 'need_group' };
  }
  const newQs = [];
  for (let idx = gStart; idx <= gEnd; idx++) {
    const plainQ = sfTupletPlainQ(anchors[idx].anchor);
    if (plainQ == null) return { ok: false, changed: false };
    newQs.push(plainQ * (effectiveTm ? effectiveTm.normalNotes / effectiveTm.actualNotes : 1));
  }

  const curDiv = measure.divisions || 1;
  let factor = 0;
  for (const f of [1, 2, 3, 4, 6, 12]) {
    if (newQs.every(q => Math.abs(q * f * curDiv - Math.round(q * f * curDiv)) < 1e-9)) {
      factor = f;
      break;
    }
  }
  if (!factor) return { ok: false, changed: false };

  if (factor > 1) {
    measure.divisions = curDiv * factor;
    for (const e of measure.entries || []) {
      if (typeof e.durationDivs === 'number' && isFinite(e.durationDivs)) e.durationDivs *= factor;
      if (e.kind === 'backup' && typeof e.targetDivs === 'number' && isFinite(e.targetDivs)) {
        e.targetDivs = Math.round(e.targetDivs * factor);
      }
    }
  }

  const div = measure.divisions || 1;
  for (let idx = gStart; idx <= gEnd; idx++) {
    const newQ = newQs[idx - gStart];
    const grp = anchors[idx];
    const all = [grp.anchor, ...grp.chords];
    all.forEach((e, ei) => {
      e.durationDivs = Math.round(newQ * div);
      e.durationQ = e.durationDivs / div;
      e.timeModification = effectiveTm
        ? { actualNotes: effectiveTm.actualNotes, normalNotes: effectiveTm.normalNotes, normalType: null }
        : null;
      sfSetEntryTupletNotation(e, ei === 0 && effectiveTm ? (idx === gStart ? 'start' : (idx === gEnd ? 'stop' : null)) : null);
    });
  }

  sfRecalcMeasureOnsets(measure);
  sfSyncMeasureBackups(measure);
  sfStripOverflowForwards(model, { partIndex: found.partIndex, measureIndex: found.measureIndex });
  return { ok: true, changed: true, kind: effectiveTm ? kind : 'none', count: gEnd - gStart + 1, entry, groupIds };
}

// Mark or toggle spoken X-noteheads across a measure range and staff target list.
function sfSetSpokenRange(model, targets, startMeasure, endMeasure, forceSpoken) {
  if (!model || !Array.isArray(model.parts) || !Array.isArray(targets) || !targets.length) {
    return { ok: false, changed: false, count: 0, totalNotes: 0, spoken: false };
  }
  const s = Math.max(0, Math.min(startMeasure, endMeasure));
  const en = Math.max(s, Math.max(startMeasure, endMeasure));
  const seen = new Set();
  const notes = [];

  for (const t of targets) {
    if (!t) continue;
    const part = model.parts[t.partIndex];
    if (!part || !Array.isArray(part.measures)) continue;
    const isGrand = (part.staves || 1) > 1;
    const matchStaff = (isGrand && t.staff != null) ? t.staff : null;
    for (let mi = s; mi <= en; mi++) {
      const m = part.measures[mi];
      if (!m || !Array.isArray(m.entries)) continue;
      for (const e of m.entries) {
        if (!e || e.kind !== 'note' || e.isRest || e.isGrace) continue;
        if (matchStaff != null && (e.staff || 1) !== matchStaff) continue;
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        notes.push(e);
      }
    }
  }

  if (!notes.length) {
    return { ok: false, changed: false, count: 0, totalNotes: 0, spoken: false };
  }
  const nextSpoken = (forceSpoken === true || forceSpoken === false)
    ? forceSpoken
    : notes.some(n => !n.spoken);
  let changedCount = 0;
  for (const n of notes) {
    if (!!n.spoken !== nextSpoken) {
      const res = sfToggleSpoken(model, n.id);
      if (res && res.changed) changedCount++;
    }
  }
  return { ok: true, changed: changedCount > 0, count: changedCount, totalNotes: notes.length, spoken: nextSpoken };
}

// Set spoken/sung on an explicit list of entry ids (note-range selection).
// forceSpoken null means: spoken unless every note already is spoken.
function sfSetSpokenEntries(model, ids, forceSpoken) {
  if (!model || !Array.isArray(ids) || !ids.length) {
    return { ok: false, changed: false, count: 0, totalNotes: 0, spoken: false };
  }
  const seen = new Set();
  const notes = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const found = sfFindEntry(model, id);
    const e = found && found.entry;
    if (!e || e.kind !== 'note' || e.isRest || e.isGrace) continue;
    notes.push(e);
  }
  if (!notes.length) {
    return { ok: false, changed: false, count: 0, totalNotes: 0, spoken: false };
  }
  const nextSpoken = (forceSpoken === true || forceSpoken === false)
    ? forceSpoken
    : notes.some(n => !n.spoken);
  let changedCount = 0;
  for (const n of notes) {
    if (!!n.spoken !== nextSpoken) {
      const res = sfToggleSpoken(model, n.id);
      if (res && res.changed) changedCount++;
    }
  }
  return { ok: true, changed: changedCount > 0, count: changedCount, totalNotes: notes.length, spoken: nextSpoken };
}

// Beat sum for one voice stream in one measure, for the editor readout.
// complete=true when the voice fills the bar (whole-bar rests count complete).
function sfMeasureVoiceSum(model, partIndex, measureIndex, staff, voice) {
  const part = model && model.parts && model.parts[partIndex];
  const m = part && part.measures && part.measures[measureIndex];
  if (!m) return null;
  const beats = (m.time && m.time.beats) || 4;
  const bt = (m.time && m.time.beatType) || 4;
  const expectedQ = beats * 4 / bt;
  let sumQ = 0;
  let endQ = 0;
  let found = false;
  let wholeRest = false;
  for (const e of m.entries || []) {
    if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord) continue;
    if ((e.staff || 1) !== (staff || 1)) continue;
    if (String(e.voice || '1') !== String(voice || '1')) continue;
    found = true;
    sumQ += e.durationQ || 0;
    endQ = Math.max(endQ, (e.onsetQ || 0) + (e.durationQ || 0));
    if (e.isRest && (e.measureRest || (e.type === 'whole' && !e.dots))) wholeRest = true;
  }
  const occupiedQ = sumQ;
  sumQ = Math.max(sumQ, endQ);
  return {
    sumQ,
    occupiedQ,
    expectedQ,
    beats,
    beatType: bt,
    found,
    pickup: measureIndex === 0 && !!m.implicit && sumQ < expectedQ - 0.01,
    complete: (Math.abs(sumQ - expectedQ) <= 0.01 && Math.abs(occupiedQ - expectedQ) <= 0.01) ||
      (wholeRest && sumQ < expectedQ)
  };
}

// Mark (or clear) the first bar as a pickup/anacrusis across all parts and
// renumber: pickup bar becomes implicit number "0", following bars 1..N.
function sfSetPickupBar(model, on) {
  if (!model || !Array.isArray(model.parts)) return { ok: false, changed: false };
  const wantImplicit = !!on;
  let changed = false;
  for (const part of model.parts) {
    const measures = part.measures || [];
    if (!measures.length) continue;
    if (!!measures[0].explicitFullBar === wantImplicit) {
      measures[0].explicitFullBar = !wantImplicit;
      changed = true;
    }
    if (!!measures[0].implicit === wantImplicit) continue;
    measures[0].implicit = wantImplicit;
    changed = true;
    measures.forEach((m, mi) => {
      const num = wantImplicit ? (mi === 0 ? '0' : String(mi)) : String(mi + 1);
      if (String(m.number) !== num) {
        m.number = num;
        changed = true;
      }
    });
  }
  return { ok: changed, changed };
}

// Detect whether bar 1 (measureIndex 0) looks like a pickup whose written
// content is shorter than the meter (ignoring whole-bar rests and hidden gaps).
function sfDetectPickupCandidate(model) {
  if (!model || !Array.isArray(model.parts) || !model.parts.length) return null;
  const m0 = model.parts[0] && model.parts[0].measures && model.parts[0].measures[0];
  if (!m0) return null;
  const beats = (m0.time && m0.time.beats) || 4;
  const bt = (m0.time && m0.time.beatType) || 4;
  const expectedQ = (beats * 4) / bt;
  if (!(expectedQ > 0)) return null;

  const shortVoices = [];
  let hasAnyGap = false;
  for (const part of model.parts) {
    const m = part && part.measures && part.measures[0];
    if (!m || !Array.isArray(m.entries)) continue;
    const byVoice = {};
    for (const e of m.entries) {
      if (e.kind === 'forward') {
        if ((e.durationQ || 0) > 0 || (e.durationDivs || 0) > 0) hasAnyGap = true;
        continue;
      }
      if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord) continue;
      const key = `${e.staff || 1}:${String(e.voice || '1')}`;
      const bucket = byVoice[key] || (byVoice[key] = { sumQ: 0, count: 0, wholeRest: false });
      bucket.count++;
      bucket.sumQ += Number(e.durationQ) || 0;
      if (e.isRest && (e.measureRest || (e.type === 'whole' && !e.dots))) bucket.wholeRest = true;
    }
    for (const k of Object.keys(byVoice)) {
      const v = byVoice[k];
      if (!v.count || (v.count === 1 && v.wholeRest)) continue;
      if (v.sumQ > 0.01 && v.sumQ < expectedQ - 0.01) shortVoices.push(v.sumQ);
    }
  }
  if (!shortVoices.length) return null;
  const targetQ = Math.min(...shortVoices);
  const needsAction = !m0.implicit || !!m0.explicitFullBar || hasAnyGap;
  if (!needsAction) return null;

  const pickupBeats = (targetQ * bt) / 4;
  const beatStr = typeof sfFmtQCount === 'function' ? sfFmtQCount(pickupBeats) : String(Math.round(pickupBeats * 100) / 100);
  const label = hasAnyGap
    ? `Make ${beatStr}-beat pickup (remove hidden gap)`
    : `Make ${beatStr}-beat pickup`;
  return {
    targetQ,
    beats: pickupBeats,
    hasGap: hasAnyGap,
    alreadyImplicit: !!m0.implicit,
    label
  };
}

// Mark bar 1 as a pickup and remove any hidden <forward> gaps stretching it.
function sfApplyPickupFix(model) {
  if (!model || !Array.isArray(model.parts)) return { ok: false, changed: false };
  let changed = false;
  const markRes = sfSetPickupBar(model, true);
  if (markRes && markRes.changed) changed = true;

  let removedGaps = 0;
  for (const part of model.parts) {
    const m = part && part.measures && part.measures[0];
    if (!m || !Array.isArray(m.entries)) continue;
    const beforeLen = m.entries.length;
    const nextEntries = m.entries.filter(e => e.kind !== 'forward');
    if (nextEntries.length !== beforeLen) {
      removedGaps += (beforeLen - nextEntries.length);
      m.entries = nextEntries;
      changed = true;
      sfRecalcMeasureOnsets(m);
    }
  }
  if (removedGaps > 0) sfReindexModelParts(model);
  return { ok: true, changed, removedGaps };
}

// ---------- Phantom Overflow <forward> Cleanup ----------
// HOMR's MusicXML writer occasionally inserts voiceless <forward> gaps between
// notes of a single voice stream whose note durations already fill the bar
// (for example, right inside 6/8 duplet pairs), stretching a 3.0q bar to 4.5q
// and destroying hemiola playback. Legitimate polyphonic offset <forward>s
// (e.g., voice 2 resting half a bar before entering) leave noteQ < expectedQ
// and are strictly preserved.
function sfStripOverflowForwards(model, scope) {
  if (!model || !Array.isArray(model.parts)) return 0;
  let removed = 0;
  // scope {partIndex, measureIndex} limits cleanup to one edited bar so a
  // manual tuplet edit never rewrites forwards in unrelated measures.
  const onlyPart = scope && typeof scope.partIndex === 'number' ? scope.partIndex : -1;
  const onlyMeasure = scope && typeof scope.measureIndex === 'number' ? scope.measureIndex : -1;

  for (let pi = 0; pi < model.parts.length; pi++) {
    if (onlyPart >= 0 && pi !== onlyPart) continue;
    const part = model.parts[pi];
    for (let mi = 0; mi < (part.measures || []).length; mi++) {
      if (onlyMeasure >= 0 && mi !== onlyMeasure) continue;
      const m = part.measures[mi];
      if (!m || !Array.isArray(m.entries) || !m.entries.some(e => e.kind === 'forward')) continue;
      const beats = (m.time && m.time.beats) || 4;
      const bt = (m.time && m.time.beatType) || 4;
      const expectedQ = (beats * 4) / bt;

      // Partition measure entries into contiguous backup-delimited streams.
      const streams = [[]];
      for (const e of m.entries) {
        if (e.kind === 'backup') {
          streams.push([]);
        } else {
          streams[streams.length - 1].push(e);
        }
      }

      const toDrop = new Set();
      for (const s of streams) {
        const fws = s.filter(e => e.kind === 'forward');
        if (!fws.length) continue;
        const notes = s.filter(e => (e.kind === 'note' || e.kind === 'rest') && !e.isChord && !e.isGrace);
        if (!notes.length) continue;
        const noteQ = notes.reduce((acc, e) => acc + (e.durationQ || 0), 0);
        const fwQ = fws.reduce((acc, e) => acc + (e.durationQ || 0), 0);
        if (noteQ >= expectedQ - 0.01 && noteQ + fwQ > expectedQ + 0.01) {
          // Explicit staff and voice identify an intentional gap in an edited score.
          for (const fw of fws) if (!fw.voice || !fw.staff) toDrop.add(fw);
          continue;
        }
        // Also catch a voiceless <forward> dropped strictly inside an open beam
        // group, but only when removing this one forward brings the stream
        // strictly closer to expectedQ (otherwise the gap may be covering a
        // different error, e.g. a missing note, and must stay visible).
        if (noteQ + fwQ > expectedQ + 0.01) {
          // Cumulative: each drop is judged against the total after earlier
          // drops in this stream, so two forwards cannot both be dropped
          // when removing only one lands on the bar total.
          let runningTotal = noteQ + fwQ;
          for (let i = 0; i < s.length; i++) {
            const e = s[i];
            if (e.kind !== 'forward' || e.voice) continue;
            let prevNote = null;
            let nextNote = null;
            for (let j = i - 1; j >= 0; j--) {
              if ((s[j].kind === 'note' || s[j].kind === 'rest') && !s[j].isChord && !s[j].isGrace) { prevNote = s[j]; break; }
            }
            for (let j = i + 1; j < s.length; j++) {
              if ((s[j].kind === 'note' || s[j].kind === 'rest') && !s[j].isChord && !s[j].isGrace) { nextNote = s[j]; break; }
            }
            const prevOpen = prevNote && /<beam number="\d+">(?:begin|continue)<\/beam>/.test(String(prevNote.extraXml || ''));
            const nextCont = nextNote && /<beam number="\d+">(?:continue|end)<\/beam>/.test(String(nextNote.extraXml || ''));
            const fwDur = e.durationQ || 0;
            const closerWithout = Math.abs(runningTotal - fwDur - expectedQ) < Math.abs(runningTotal - expectedQ) - 1e-9;
            if (prevOpen && nextCont && closerWithout) {
              toDrop.add(e);
              runningTotal -= fwDur;
            }
          }
        }
      }

      if (toDrop.size > 0) {
        m.entries = m.entries.filter(e => !toDrop.has(e));
        removed += toDrop.size;
        sfRecalcMeasureOnsets(m);
        sfSyncMeasureBackups(m);
      }
    }
  }

  return removed;
}

if (typeof window !== 'undefined') {
  window.sfStripOverflowForwards = sfStripOverflowForwards;
}

// ---------- Measure Bounding-Box Extractor (Normalized [0..1] Page Coords)
function sfLayoutFloat(parent, tag, fallback) {
  const ch = sfXmlChild(parent, tag);
  if (!ch) return fallback;
  const txt = sfXmlText(ch).trim();
  if (!txt) return fallback;
  const val = Number(txt);
  return isFinite(val) ? val : fallback;
}

function sfExtractMeasureBoxes(xmlString) {
  if (!xmlString || typeof xmlString !== 'string') return [];
  let root;
  try {
    root = sfParseXml(xmlString);
  } catch {
    return [];
  }
  if (!root || root.tag !== 'score-partwise') return [];

  let pageW = 1860.0;
  let pageH = 2359.0;
  let leftMargin = 80.0;
  let topMargin = 80.0;
  const defaults = sfXmlChild(root, 'defaults');
  if (defaults) {
    const pl = sfXmlChild(defaults, 'page-layout');
    if (pl) {
      pageW = sfLayoutFloat(pl, 'page-width', pageW);
      pageH = sfLayoutFloat(pl, 'page-height', pageH);
      const pm = sfXmlChild(pl, 'page-margins');
      if (pm) {
        leftMargin = sfLayoutFloat(pm, 'left-margin', leftMargin);
        topMargin = sfLayoutFloat(pm, 'top-margin', topMargin);
      }
    }
  }

  const parts = sfXmlChildren(root, 'part');
  if (!parts.length) return [];
  const partMeasures = parts.map(p => sfXmlChildren(p, 'measure'));
  const maxMeasures = partMeasures.reduce((mx, ms) => Math.max(mx, ms.length), 0);

  const partStaves = parts.map(() => 1);
  const staffDists = {};
  let sysLeftMargin = 0.0;
  let page = 0;
  let yTop = topMargin;
  let prevSysBottom = topMargin;
  let xCursor = leftMargin;
  const boxes = [];

  for (let mi = 0; mi < maxMeasures; mi++) {
    const mP0 = mi < partMeasures[0].length ? partMeasures[0][mi] : null;
    if (!mP0) continue;

    for (let pi = 0; pi < partMeasures.length; pi++) {
      const ms = partMeasures[pi];
      if (mi >= ms.length) continue;
      const mEl = ms[mi];
      const attrEl = sfXmlChild(mEl, 'attributes');
      if (attrEl) {
        const stTxt = sfXmlChildText(attrEl, 'staves');
        if (stTxt && /^\d+$/.test(stTxt)) {
          partStaves[pi] = Math.max(1, parseInt(stTxt, 10));
        }
      }
      const prEl = sfXmlChild(mEl, 'print');
      if (prEl) {
        for (const sl of sfXmlChildren(prEl, 'staff-layout')) {
          const sNum = parseInt(sl.attrs.number || '1', 10) || 1;
          const sd = sfLayoutFloat(sl, 'staff-distance', NaN);
          if (isFinite(sd)) {
            staffDists[`${pi}:${sNum}`] = sd;
          }
        }
      }
    }

    const pr = sfXmlChild(mP0, 'print');
    const isNewPage = (mi === 0) || !!(pr && pr.attrs['new-page'] === 'yes');
    const isNewSys = isNewPage || !!(pr && pr.attrs['new-system'] === 'yes');

    if (isNewSys) {
      if (pr) {
        const sl = sfXmlChild(pr, 'system-layout');
        if (sl) {
          const sm = sfXmlChild(sl, 'system-margins');
          if (sm) {
            sysLeftMargin = sfLayoutFloat(sm, 'left-margin', sysLeftMargin);
          }
          if (isNewPage) {
            page += 1;
            const topDist = sfLayoutFloat(sl, 'top-system-distance', 200.0);
            yTop = topMargin + topDist;
          } else {
            const sysDist = sfLayoutFloat(sl, 'system-distance', 360.0);
            yTop = prevSysBottom + sysDist;
          }
        } else if (isNewPage) {
          page += 1;
          yTop = topMargin + 200.0;
        }
      } else if (isNewPage) {
        page += 1;
        yTop = topMargin + 200.0;
      }

      let sysHeight = 0.0;
      for (let pi = 0; pi < parts.length; pi++) {
        for (let sNum = 1; sNum <= partStaves[pi]; sNum++) {
          if (pi === 0 && sNum === 1) {
            sysHeight += 40.0;
          } else {
            const key = `${pi}:${sNum}`;
            const dist = Object.prototype.hasOwnProperty.call(staffDists, key)
              ? staffDists[key]
              : (sNum === 1 ? 90.0 : 65.0);
            sysHeight += dist + 40.0;
          }
        }
      }
      prevSysBottom = yTop + sysHeight;
      xCursor = leftMargin + sysLeftMargin;
    }

    const rawW = Number(mP0.attrs.width);
    const measW = (isFinite(rawW) && rawW > 0) ? rawW : 240.0;
    const measNum = String(mP0.attrs.number || (mi + 1));

    const padX = 36.0;
    const padTop = 85.0;
    const padBot = 115.0;
    const bx = Math.max(0.0, xCursor - padX);
    const bw = Math.min(pageW - bx, measW + 2 * padX);
    const by = Math.max(0.0, yTop - padTop);
    const bh = Math.min(pageH - by, (prevSysBottom - yTop) + padTop + padBot);

    const round5 = v => Math.round(v * 100000) / 100000;
    boxes.push({
      measure: measNum,
      index: mi,
      page: Math.max(1, page),
      x: round5(bx / pageW),
      y: round5(by / pageH),
      w: round5(bw / pageW),
      h: round5(bh / pageH)
    });
    xCursor += measW;
  }

  return boxes;
}

function _sfEnsureAttributesSlot(m, partIndex, measureIndex) {
  if (!m.entries) m.entries = [];
  const existingIdx = m.entries.findIndex(e => e && e.isAttributesSlot);
  if (existingIdx >= 0) return existingIdx;
  m.entries.unshift({
    id: '',
    kind: 'other',
    partIndex: partIndex ?? 0,
    measureIndex: measureIndex ?? 0,
    tag: 'attributes',
    isAttributesSlot: true,
    rawXml: '',
    tempoBpm: 0,
    onsetQ: 0
  });
  return 0;
}

function _sfRenumberMeasures(part) {
  let num = 1;
  for (let mi = 0; mi < (part.measures || []).length; mi++) {
    const mm = part.measures[mi];
    if (mm.implicit && mm.number === '0') {
      mm.number = '0';
    } else {
      mm.number = String(num++);
    }
    if (mm.attrs) mm.attrs.number = mm.number;
  }
}

function _sfClassifyBarline(rawXml) {
  const raw = String(rawXml || '');
  const locMatch = raw.match(/\blocation=["'](left|right|middle)["']/i);
  const loc = locMatch ? locMatch[1].toLowerCase() : 'right';
  const hasFwd = /<repeat\b[^>]*direction=["']forward["']/i.test(raw);
  const hasBack = /<repeat\b[^>]*direction=["']backward["']/i.test(raw);
  const isLeft = loc === 'left' || (hasFwd && loc !== 'right' && loc !== 'middle');
  const isRight = !isLeft && (loc === 'right' || hasBack);
  return { loc, hasFwd, hasBack, isLeft, isRight };
}

function _sfNormalizeEndingStr(val) {
  if (val == null || val === '') return '';
  const arr = Array.isArray(val)
    ? val
    : String(val).split(/[,\s]+/);
  const nums = Array.from(new Set(
    arr.map(x => parseInt(x, 10)).filter(n => isFinite(n) && n > 0)
  )).sort((a, b) => a - b);
  return nums.join(', ');
}

function _sfUpdateRepeatBarlineEntries(m) {
  if (!m) return;
  if (!Array.isArray(m.entries)) m.entries = [];
  m.repeats = Object.assign({ fwd: false, back: 0, ending: null, endClose: false }, m.repeats);

  const leftEndings = [];
  const rightEndings = [];
  let leftBarStyle = '';
  let rightBarStyle = '';
  const kept = [];

  for (const e of m.entries) {
    if (e && e.kind === 'other' && e.tag === 'barline') {
      const raw = String(e.rawXml || '');
      const info = _sfClassifyBarline(raw);
      if (info.isLeft || info.isRight) {
        const endings = raw.match(/<ending\b[^>]*\/>|<ending\b[^>]*>[\s\S]*?<\/ending>/gi) || [];
        const bsMatch = raw.match(/<bar-style\b[^>]*>[\s\S]*?<\/bar-style>/i);
        if (info.isLeft) {
          for (const endXml of endings) leftEndings.push(endXml);
          if (!info.hasFwd && bsMatch && !leftBarStyle) leftBarStyle = bsMatch[0];
        } else {
          for (const endXml of endings) rightEndings.push(endXml);
          if (!info.hasBack && bsMatch && !rightBarStyle) rightBarStyle = bsMatch[0];
        }
        continue;
      }
    }
    kept.push(e);
  }

  // Sync <ending> elements when m.ending is explicitly set or differs from existing barlines
  const hasXmlEndings = leftEndings.length > 0 || rightEndings.length > 0;
  const targetEndingStr = m.ending !== undefined
    ? _sfNormalizeEndingStr(m.ending)
    : _sfNormalizeEndingStr(m.repeats.ending);
  let xmlEndingNum = '';
  if (hasXmlEndings) {
    const firstEnd = leftEndings[0] || rightEndings[0] || '';
    const numMatch = firstEnd.match(/\bnumber=["']([^"']*)["']/i);
    if (numMatch) xmlEndingNum = _sfNormalizeEndingStr(numMatch[1]);
  }
  if (m._endingExplicit || targetEndingStr !== xmlEndingNum) {
    leftEndings.length = 0;
    rightEndings.length = 0;
    if (targetEndingStr) {
      const esc = sfXmlAttrEscape(targetEndingStr);
      leftEndings.push(`<ending number="${esc}" type="start"/>`);
      rightEndings.push(`<ending number="${esc}" type="stop"/>`);
      m.repeats.ending = targetEndingStr.split(/[,\s]+/).map(Number).filter(n => n > 0);
      m.repeats.endClose = true;
      m.ending = targetEndingStr;
    } else {
      m.repeats.ending = null;
      m.repeats.endClose = false;
      m.ending = '';
    }
  }

  let leftXml = '';
  if (m.repeats.fwd) {
    leftXml = '<barline location="left"><bar-style>heavy-light</bar-style>' +
      leftEndings.join('') +
      '<repeat direction="forward"/></barline>';
  } else if (leftEndings.length || leftBarStyle) {
    leftXml = '<barline location="left">' + leftBarStyle + leftEndings.join('') + '</barline>';
  }

  const backCount = Number(m.repeats.back) || 0;
  let rightXml = '';
  if (backCount >= 2) {
    const timesAttr = backCount > 2 ? ` times="${Math.round(backCount)}"` : '';
    rightXml = '<barline location="right"><bar-style>light-heavy</bar-style>' +
      rightEndings.join('') +
      `<repeat direction="backward"${timesAttr}/></barline>`;
  } else if (rightEndings.length || rightBarStyle) {
    rightXml = '<barline location="right">' + rightBarStyle + rightEndings.join('') + '</barline>';
  }

  if (leftXml) {
    const attrIdx = kept.findIndex(e => e && e.isAttributesSlot);
    kept.splice(attrIdx >= 0 ? attrIdx + 1 : 0, 0, {
      id: '',
      kind: 'other',
      partIndex: m.partIndex ?? 0,
      measureIndex: m.index ?? 0,
      tag: 'barline',
      rawXml: leftXml,
      tempoBpm: 0,
      onsetQ: 0
    });
  }
  if (rightXml) {
    kept.push({
      id: '',
      kind: 'other',
      partIndex: m.partIndex ?? 0,
      measureIndex: m.index ?? 0,
      tag: 'barline',
      rawXml: rightXml,
      tempoBpm: 0,
      onsetQ: 0
    });
  }
  m.entries = kept;
}

function sfSyncMeasureBarlines(m) {
  return _sfUpdateRepeatBarlineEntries(m);
}

function _sfStripRepeatCountPhrase(text) {
  return String(text == null ? '' : text)
    .replace(/\(\s*(?:(?:repeat|play|sing)\s+)?\d{1,2}\s*(?:x|×|times)\s*\)/gi, ' ')
    .replace(/(?:^|[^\w])(?:(?:repeat|play|sing)\s+)?\d{1,2}\s*(?:x|×|times)(?=$|[^\w])/gi, ' ')
    .replace(/^[\s,;:–—/-]+|[\s,;:–—/-]+$/g, '')
    .replace(/\s*,\s*,+/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sfSetMeasureRepeat(model, measureIndex, opts) {
  if (!model || !Array.isArray(model.parts) || !model.parts.length) {
    return { ok: false, measureIndex, fwd: false, back: 0 };
  }
  const mi = Math.round(Number(measureIndex));
  const m0 = model.parts[0] && model.parts[0].measures && model.parts[0].measures[mi];
  if (!m0) return { ok: false, measureIndex: mi, fwd: false, back: 0 };

  const o = opts || {};
  const hasFwd = o.fwd !== undefined;
  const hasBack = o.back !== undefined;
  const nextFwd = hasFwd ? !!o.fwd : !!(m0.repeats && m0.repeats.fwd);
  const rawBack = hasBack ? Math.round(Number(o.back) || 0) : ((m0.repeats && Number(m0.repeats.back)) || 0);
  const nextBack = rawBack <= 0 ? 0 : Math.max(2, Math.min(12, rawBack));

  for (let pi = 0; pi < model.parts.length; pi++) {
    const m = model.parts[pi] && model.parts[pi].measures && model.parts[pi].measures[mi];
    if (!m) continue;
    m.repeats = Object.assign({ fwd: false, back: 0, ending: null, endClose: false }, m.repeats);
    if (hasFwd) m.repeats.fwd = nextFwd;
    if (hasBack) m.repeats.back = nextBack;
    _sfUpdateRepeatBarlineEntries(m);
  }

  // Upsert or remove conflicting repeat-count directions on part 0 when updating back
  if (hasBack) {
    if (!Array.isArray(m0.entries)) m0.entries = [];
    const nextEntries = [];
    for (const e of m0.entries) {
      if (e && e.kind === 'other' && e.tag === 'direction') {
        const txt = sfGetDirectionText(e);
        const cue = sfParsePlaybackDirection(txt);
        if (cue && cue.repeatTimes) {
          if (cue.passes || cue.fromPass || cue.resetPasses) {
            const stripped = _sfStripRepeatCountPhrase(txt);
            if (stripped) {
              nextEntries.push(Object.assign({}, e, {
                rawXml: `<direction placement="above"><direction-type><words>${sfXmlEscape(stripped)}</words></direction-type></direction>`
              }));
            }
          }
          continue;
        }
      }
      nextEntries.push(e);
    }
    m0.entries = nextEntries;
    if (nextBack > 2) {
      const label = `Play ${nextBack}×`;
      const attrIdx = m0.entries.findIndex(e => e && e.isAttributesSlot);
      m0.entries.splice(attrIdx >= 0 ? attrIdx + 1 : 0, 0, {
        id: sfNextEntryId(0, mi, m0),
        kind: 'other',
        partIndex: 0,
        measureIndex: mi,
        tag: 'direction',
        rawXml: `<direction placement="above"><direction-type><words>${sfXmlEscape(label)}</words></direction-type></direction>`,
        tempoBpm: 0,
        onsetQ: 0
      });
    }
  }

  return { ok: true, measureIndex: mi, fwd: nextFwd, back: nextBack };
}

function sfGetPartPassRuleAt(model, partIndex, measureIndex) {
  const part = model && model.parts && model.parts[partIndex];
  const m = part && part.measures && part.measures[measureIndex];
  if (!m || !Array.isArray(m.entries)) return null;
  let found = null;
  for (const e of m.entries) {
    if (!e || e.kind !== 'other' || e.tag !== 'direction') continue;
    const txt = sfGetDirectionText(e);
    const cue = sfParsePlaybackDirection(txt);
    if (cue && (cue.passes || cue.fromPass || cue.resetPasses)) {
      found = { label: txt };
      if (cue.passes) found.passes = cue.passes.slice();
      else if (cue.fromPass) found.fromPass = cue.fromPass;
      else if (cue.resetPasses) found.resetPasses = true;
    }
  }
  return found;
}

function sfSetPartPassRule(model, partIndex, measureIndex, rule) {
  const part = model && model.parts && model.parts[partIndex];
  const m = part && part.measures && part.measures[measureIndex];
  if (!m) return { ok: false, changed: false, rule: null, label: '' };
  if (!Array.isArray(m.entries)) m.entries = [];

  let changed = false;
  const keptEntries = [];
  for (const e of m.entries) {
    if (!e || e.kind !== 'other' || e.tag !== 'direction') {
      keptEntries.push(e);
      continue;
    }
    const cue = sfParsePlaybackDirection(sfGetDirectionText(e));
    if (cue && (cue.passes || cue.fromPass || cue.resetPasses)) {
      changed = true;
      if (cue.repeatTimes) {
        const repLabel = `Play ${cue.repeatTimes}×`;
        keptEntries.push(Object.assign({}, e, {
          rawXml: `<direction placement="above"><direction-type><words>${sfXmlEscape(repLabel)}</words></direction-type></direction>`
        }));
      }
      continue;
    }
    keptEntries.push(e);
  }
  m.entries = keptEntries;

  const isEmpty = !rule || rule === 'every' || (typeof rule === 'object' && rule.resetPasses === false && !rule.passes && !rule.fromPass);
  if (isEmpty) return { ok: true, changed, rule: null, label: '' };

  let normRule = null;
  let autoLabel = '';
  if (rule.resetPasses) {
    normRule = { resetPasses: true };
    autoLabel = 'All voices';
  } else if (Array.isArray(rule.passes) && rule.passes.length) {
    const passes = Array.from(new Set(rule.passes.map(n => Math.round(Number(n))).filter(n => n >= 1 && n <= 12))).sort((a, b) => a - b);
    if (!passes.length) return { ok: true, changed, rule: null, label: '' };
    normRule = { passes };
    autoLabel = passes.length === 1 ? `${_sfOrdinal(passes[0])} time only` : `Play on ${passes.join(', ')}`;
  } else if (Number(rule.fromPass) >= 2) {
    const fp = Math.max(2, Math.min(12, Math.round(Number(rule.fromPass))));
    normRule = { fromPass: fp };
    autoLabel = `${_sfOrdinal(fp)} time+`;
  } else {
    return { ok: true, changed, rule: null, label: '' };
  }

  const label = (typeof rule.label === 'string' && rule.label.trim()) ? rule.label.trim() : autoLabel;
  const attrIdx = m.entries.findIndex(e => e && e.isAttributesSlot);
  m.entries.splice(attrIdx >= 0 ? attrIdx + 1 : 0, 0, {
    id: sfNextEntryId(partIndex, measureIndex, m),
    kind: 'other',
    partIndex,
    measureIndex,
    tag: 'direction',
    rawXml: `<direction placement="above"><direction-type><words>${sfXmlEscape(label)}</words></direction-type></direction>`,
    tempoBpm: 0,
    onsetQ: 0
  });
  changed = true;
  return { ok: true, changed, rule: normRule, label };
}

const SF_ROADMAP_MARKS = {
  segno:   { kind: 'segno',   label: 'Segno',        rawXml: '<direction placement="above"><direction-type><segno/></direction-type><sound segno="segno"/></direction>' },
  coda:    { kind: 'coda',    label: 'Coda',         rawXml: '<direction placement="above"><direction-type><coda/></direction-type><sound coda="coda"/></direction>' },
  dc_fine: { kind: 'dc_fine', label: 'D.C. al Fine', rawXml: '<direction placement="above"><direction-type><words>D.C. al Fine</words></direction-type><sound dacapo="yes"/></direction>' },
  dc_coda: { kind: 'dc_coda', label: 'D.C. al Coda', rawXml: '<direction placement="above"><direction-type><words>D.C. al Coda</words></direction-type><sound dacapo="yes"/></direction>' },
  ds_fine: { kind: 'ds_fine', label: 'D.S. al Fine', rawXml: '<direction placement="above"><direction-type><words>D.S. al Fine</words></direction-type><sound dalsegno="segno"/></direction>' },
  ds_coda: { kind: 'ds_coda', label: 'D.S. al Coda', rawXml: '<direction placement="above"><direction-type><words>D.S. al Coda</words></direction-type><sound dalsegno="segno"/></direction>' },
  to_coda: { kind: 'to_coda', label: 'To Coda',      rawXml: '<direction placement="above"><direction-type><words>To Coda</words></direction-type><sound tocoda="coda"/></direction>' },
  fine:    { kind: 'fine',    label: 'Fine',         rawXml: '<direction placement="above"><direction-type><words>Fine</words></direction-type><sound fine="yes"/></direction>' }
};

function _sfDetectRoadmapKindsInEntry(entry) {
  if (!entry || entry.kind !== 'other') return [];
  if (entry.tag !== 'direction' && entry.tag !== 'sound') return [];
  const raw = String(entry.rawXml || '');
  const found = [];
  const add = k => { if (k && !found.includes(k)) found.push(k); };

  if (entry.tag === 'direction') {
    if (/<segno\b/i.test(raw)) add('segno');
    if (/<coda\b/i.test(raw)) add('coda');
    const txt = sfGetDirectionText(entry);
    if (txt) {
      if (/\bd\.?\s*c\.?\s*(?:al|to)\s+fine\b/i.test(txt)) add('dc_fine');
      if (/\bd\.?\s*c\.?\s*(?:al|to)\s+coda\b/i.test(txt)) add('dc_coda');
      if (/\bd\.?\s*s\.?\s*(?:al|to)\s+fine\b/i.test(txt)) add('ds_fine');
      if (/\bd\.?\s*s\.?\s*(?:al|to)\s+coda\b/i.test(txt)) add('ds_coda');
      if (!found.includes('dc_coda') && !found.includes('ds_coda') && /\bto\s+coda\b/i.test(txt)) add('to_coda');
      if (!found.includes('dc_fine') && !found.includes('ds_fine') && /\bfine\b/i.test(txt)) add('fine');
      if (!found.includes('ds_fine') && !found.includes('ds_coda') && /\bsegno\b/i.test(txt)) add('segno');
      if (!found.includes('dc_coda') && !found.includes('ds_coda') && !found.includes('to_coda') && /\bcoda\b/i.test(txt)) add('coda');
    }
  }

  // Also inspect any <sound ...> attributes on the entry
  const sndMatches = raw.match(/<sound\b[^>]*>/gi) || [];
  for (const sTag of sndMatches) {
    if (/\bdacapo\s*=\s*["'](?:yes|true|1)["']/i.test(sTag) || /\bdacapo\s*=/i.test(sTag)) {
      if (!found.includes('dc_fine') && !found.includes('dc_coda')) add('dc_fine');
    }
    if (/\bdalsegno\s*=/i.test(sTag)) {
      if (!found.includes('ds_fine') && !found.includes('ds_coda')) add('ds_fine');
    }
    if (/\btocoda\s*=/i.test(sTag)) add('to_coda');
    if (/\bfine\s*=/i.test(sTag)) {
      if (!found.includes('fine') && !found.includes('dc_fine') && !found.includes('ds_fine')) add('fine');
    }
    if (/\bsegno\s*=/i.test(sTag)) {
      if (!found.includes('segno') && !found.includes('ds_fine') && !found.includes('ds_coda')) add('segno');
    }
    if (/\bcoda\s*=/i.test(sTag)) {
      if (!found.includes('coda') && !found.includes('to_coda') && !found.includes('dc_coda') && !found.includes('ds_coda')) add('coda');
    }
  }
  return found;
}

function sfGetMeasureRoadmap(model, measureIndex) {
  const empty = { fwd: false, back: 0, ending: '', marks: [] };
  if (!model || !Array.isArray(model.parts) || !model.parts.length) return empty;
  const mi = Math.trunc(Number(measureIndex));
  const m = model.parts[0] && model.parts[0].measures && model.parts[0].measures[mi];
  if (!m) return empty;

  const fwd = !!(m.repeats && m.repeats.fwd);
  const backRaw = (m.repeats && Number(m.repeats.back)) || 0;
  const back = backRaw >= 2 ? Math.round(backRaw) : 0;

  let ending = '';
  if (m.ending !== undefined && m.ending !== '') {
    ending = _sfNormalizeEndingStr(m.ending);
  } else if (m.repeats && m.repeats.ending) {
    ending = _sfNormalizeEndingStr(m.repeats.ending);
  }
  if (!ending && Array.isArray(m.entries)) {
    for (const e of m.entries) {
      if (e && e.kind === 'other' && e.tag === 'barline' && e.rawXml) {
        const match = String(e.rawXml).match(/<ending\b[^>]*\bnumber=["']([^"']*)["']/i);
        if (match) {
          ending = _sfNormalizeEndingStr(match[1]);
          if (ending) break;
        }
      }
    }
  }

  const marks = [];
  const seen = new Set();
  for (const e of (m.entries || [])) {
    const kinds = _sfDetectRoadmapKindsInEntry(e);
    for (const k of kinds) {
      if (seen.has(k) || !SF_ROADMAP_MARKS[k]) continue;
      seen.add(k);
      const item = { kind: k, label: SF_ROADMAP_MARKS[k].label };
      if (e.id) item.dirId = e.id;
      marks.push(item);
    }
  }

  return { fwd, back, ending, marks };
}

function sfSetMeasureEnding(model, measureIndex, endingStr) {
  if (!model || !Array.isArray(model.parts) || !model.parts.length) return false;
  const mi = Math.trunc(Number(measureIndex));
  if (mi < 0) return false;
  const nextEnding = _sfNormalizeEndingStr(endingStr);
  const nextNums = nextEnding ? nextEnding.split(/[,\s]+/).map(Number).filter(n => n > 0) : null;
  let changed = false;

  for (let pi = 0; pi < model.parts.length; pi++) {
    const m = model.parts[pi] && model.parts[pi].measures && model.parts[pi].measures[mi];
    if (!m) continue;
    const prevEnding = m.ending !== undefined
      ? _sfNormalizeEndingStr(m.ending)
      : _sfNormalizeEndingStr(m.repeats && m.repeats.ending);
    const hasEndingBarline = Array.isArray(m.entries) && m.entries.some(e =>
      e && e.kind === 'other' && e.tag === 'barline' && /<ending\b/i.test(String(e.rawXml || ''))
    );
    if (prevEnding !== nextEnding || (nextEnding === '' && hasEndingBarline)) {
      changed = true;
    }
    m.repeats = Object.assign({ fwd: false, back: 0, ending: null, endClose: false }, m.repeats);
    m.ending = nextEnding;
    m._endingExplicit = true;
    m.repeats.ending = nextNums ? nextNums.slice() : null;
    m.repeats.endClose = !!nextNums;
    sfSyncMeasureBarlines(m);
  }
  return changed;
}

function sfSetMeasureRoadmapMark(model, measureIndex, kind, enabled = true) {
  if (!model || !Array.isArray(model.parts) || !model.parts.length) return false;
  const spec = SF_ROADMAP_MARKS[kind];
  if (!spec) return false;
  const mi = Math.trunc(Number(measureIndex));
  if (mi < 0) return false;

  if (enabled) {
    const m0 = model.parts[0] && model.parts[0].measures && model.parts[0].measures[mi];
    if (!m0) return false;
    if (!Array.isArray(m0.entries)) m0.entries = [];
    for (const e of m0.entries) {
      if (_sfDetectRoadmapKindsInEntry(e).includes(kind)) return false;
    }
    const entry = {
      id: sfNextEntryId(0, mi, m0),
      kind: 'other',
      partIndex: 0,
      measureIndex: mi,
      tag: 'direction',
      rawXml: spec.rawXml,
      tempoBpm: 0,
      onsetQ: 0
    };
    if (kind === 'segno' || kind === 'coda') {
      let insertAt = 0;
      for (let i = 0; i < m0.entries.length; i++) {
        const e = m0.entries[i];
        if (e && e.isAttributesSlot) { insertAt = i + 1; continue; }
        if (e && e.kind === 'other' && e.tag === 'barline' && _sfClassifyBarline(e.rawXml).isLeft) {
          insertAt = i + 1; continue;
        }
        break;
      }
      m0.entries.splice(insertAt, 0, entry);
    } else {
      let insertAt = m0.entries.length;
      while (insertAt > 0) {
        const e = m0.entries[insertAt - 1];
        if (e && e.kind === 'other' && e.tag === 'barline' && _sfClassifyBarline(e.rawXml).isRight) {
          insertAt--;
        } else {
          break;
        }
      }
      m0.entries.splice(insertAt, 0, entry);
    }
    return true;
  }

  let changed = false;
  for (let pi = 0; pi < model.parts.length; pi++) {
    const m = model.parts[pi] && model.parts[pi].measures && model.parts[pi].measures[mi];
    if (!m || !Array.isArray(m.entries)) continue;
    const beforeLen = m.entries.length;
    m.entries = m.entries.filter(e => !_sfDetectRoadmapKindsInEntry(e).includes(kind));
    if (m.entries.length !== beforeLen) changed = true;
  }
  return changed;
}

function sfClearMeasureRoadmap(model, measureIndex, scope = 'bar') {
  if (!model || !Array.isArray(model.parts) || !model.parts.length) return false;
  const clearBar = (mi, doRepeats, doRoadmap) => {
    const m0 = model.parts[0] && model.parts[0].measures && model.parts[0].measures[mi];
    if (!m0) return false;
    let any = false;
    if (doRepeats) {
      const hasRep = !!(m0.repeats && (m0.repeats.fwd || Number(m0.repeats.back) >= 2));
      if (hasRep) {
        sfSetMeasureRepeat(model, mi, { fwd: false, back: 0 });
        any = true;
      }
    }
    if (doRoadmap) {
      if (sfSetMeasureEnding(model, mi, '')) any = true;
      for (const kind of Object.keys(SF_ROADMAP_MARKS)) {
        if (sfSetMeasureRoadmapMark(model, mi, kind, false)) any = true;
      }
    }
    return any;
  };

  if (scope === 'all') {
    let maxLen = 0;
    for (const p of model.parts) {
      if (p.measures && p.measures.length > maxLen) maxLen = p.measures.length;
    }
    let changed = false;
    for (let i = 0; i < maxLen; i++) {
      if (clearBar(i, true, true)) changed = true;
    }
    return changed;
  }
  const mi = Math.trunc(Number(measureIndex));
  if (mi < 0) return false;
  if (scope === 'repeats') return clearBar(mi, true, false);
  if (scope === 'roadmap') return clearBar(mi, false, true);
  return clearBar(mi, true, true);
}

function sfInsertMeasure(model, afterMeasureIndex) {
  if (!model || !Array.isArray(model.parts) || !model.parts.length) {
    return { ok: false, reason: 'No score loaded' };
  }
  let maxMeasures = 0;
  for (const p of model.parts) {
    if (p.measures && p.measures.length > maxMeasures) maxMeasures = p.measures.length;
  }
  const after = Math.trunc(Number(afterMeasureIndex));
  if (!isFinite(after)) {
    return { ok: false, reason: 'Invalid measure index' };
  }
  const insertIdx = after < 0 ? 0 : Math.min(after + 1, maxMeasures);
  const effTime = sfGetEffectiveTimeSig(model, Math.max(0, after));

  for (let pi = 0; pi < model.parts.length; pi++) {
    const part = model.parts[pi];
    if (!Array.isArray(part.measures)) part.measures = [];
    const measures = part.measures;
    const refIdx = measures.length ? Math.min(Math.max(0, after), measures.length - 1) : -1;
    const refM = refIdx >= 0 ? measures[refIdx] : null;
    const staveCount = Math.max(1, part.staves || (refM && refM.stavesAttr) || 1);
    const div = (refM && Number(refM.divisions) > 0) ? Number(refM.divisions) : 4;
    const time = { beats: effTime.beats || 4, beatType: effTime.beatType || 4, symbol: null };
    const expectedQ = (time.beats * 4) / time.beatType;
    const expectedDivs = Math.max(1, Math.round(div * expectedQ));
    const key = refM && refM.key ? Object.assign({}, refM.key) : { fifths: 0, mode: 'major', modeGiven: false };
    const refClefs = !refM ? [] : (insertIdx > 0 ? Object.values(sfClefsAtBarEnd(refM)) : refM.clefs || []);
    const clefs = refClefs.length
      ? refClefs.map(c => Object.assign({}, c))
      : Array.from({ length: staveCount }, (_, idx) => ({
          number: idx + 1,
          sign: idx === 1 ? 'F' : 'G',
          line: idx === 1 ? 4 : 2,
          octaveChange: 0
        }));

    const isInsertAtStart = insertIdx === 0;
    const oldM0 = (isInsertAtStart && measures.length) ? measures[0] : null;
    const hasDivisionsAttr = isInsertAtStart;
    const hasKeyAttr = isInsertAtStart;
    const hasTimeAttr = isInsertAtStart;
    const hasClefAttr = isInsertAtStart;
    const stavesAttr = isInsertAtStart ? (staveCount > 1 ? staveCount : null) : null;
    const transposeAttr = (isInsertAtStart && oldM0 && oldM0.transposeAttr)
      ? Object.assign({}, oldM0.transposeAttr)
      : null;
    const extraAttributesXml = (isInsertAtStart && oldM0 && oldM0.extraAttributesXml)
      ? oldM0.extraAttributesXml
      : '';

    const entries = [];
    if (hasDivisionsAttr || hasKeyAttr || hasTimeAttr || hasClefAttr || stavesAttr || transposeAttr) {
      entries.push({
        id: '',
        kind: 'other',
        partIndex: pi,
        measureIndex: insertIdx,
        tag: 'attributes',
        isAttributesSlot: true,
        rawXml: '',
        tempoBpm: 0,
        onsetQ: 0
      });
    }

    for (let st = 1; st <= staveCount; st++) {
      if (st > 1) {
        entries.push({
          id: '',
          kind: 'backup',
          partIndex: pi,
          measureIndex: insertIdx,
          durationDivs: expectedDivs,
          targetDivs: 0,
          durationQ: expectedQ,
          voice: null,
          staff: null,
          onsetQ: expectedQ,
          extraXml: ''
        });
      }
      const voice = st === 1 ? '1' : (st === 2 ? '5' : String(st));
      const rest = sfMakeEntry({
        kind: 'rest',
        partIndex: pi,
        measureIndex: insertIdx,
        voice,
        staff: st,
        isRest: true,
        measureRest: true,
        type: 'whole',
        dots: 0,
        durationDivs: expectedDivs,
        durationQ: expectedQ,
        onsetQ: 0
      });
      rest.isWholeMeasureRest = true;
      entries.push(rest);
    }

    const newM = {
      index: insertIdx,
      sourceMeasureIndex: null,
      number: String(insertIdx + 1),
      implicit: false,
      attrs: { number: String(insertIdx + 1) },
      divisions: div,
      hasDivisionsAttr,
      key,
      hasKeyAttr,
      time,
      hasTimeAttr,
      clefs,
      hasClefAttr,
      stavesAttr,
      transposeAttr,
      activeTranspose: (refM && refM.activeTranspose)
        ? Object.assign({}, refM.activeTranspose)
        : { diatonic: 0, chromatic: 0, octaveChange: 0 },
      extraAttributesXml,
      repeats: { fwd: false, back: 0, ending: null, endClose: false },
      ending: '',
      tempos: [],
      entries
    };
    sfRecalcMeasureOnsets(newM);

    // If inserting before bar 0, clear duplicated header attributes on old bar 0
    if (oldM0) {
      oldM0.hasDivisionsAttr = false;
      oldM0.hasKeyAttr = false;
      oldM0.hasTimeAttr = false;
      oldM0.hasClefAttr = false;
      oldM0.stavesAttr = null;
      oldM0.transposeAttr = null;
      oldM0.extraAttributesXml = '';
      if (Array.isArray(oldM0.entries)) {
        oldM0.entries = oldM0.entries.filter(e => !(e && e.isAttributesSlot));
      }
    }

    measures.splice(insertIdx, 0, newM);
    _sfRenumberMeasures(part);
  }

  _sfShiftAutoRepairs(model, insertIdx, 1);
  sfReindexModelParts(model);
  return { ok: true, measureIndex: insertIdx };
}

function sfDeleteMeasure(model, measureIndex) {
  if (!model || !Array.isArray(model.parts) || !model.parts.length) {
    return { ok: false, reason: 'No score loaded' };
  }
  let maxMeasures = 0;
  for (const p of model.parts) {
    if (p.measures && p.measures.length > maxMeasures) maxMeasures = p.measures.length;
  }
  if (maxMeasures <= 1) {
    return { ok: false, reason: 'Cannot delete the only measure' };
  }
  if (!Number.isInteger(measureIndex) || measureIndex < 0 || measureIndex >= maxMeasures) {
    return { ok: false, reason: 'Invalid measure index' };
  }

  for (let pi = 0; pi < model.parts.length; pi++) {
    const part = model.parts[pi];
    const measures = part.measures || [];
    if (measureIndex >= measures.length) continue;
    const m = measures[measureIndex];
    const prev = measureIndex - 1 >= 0 ? measures[measureIndex - 1] : null;
    const next = measureIndex + 1 < measures.length ? measures[measureIndex + 1] : null;
    const nb = next || prev;

    if (nb) {
      let transferred = false;
      if (measureIndex === 0) {
        nb.hasDivisionsAttr = true;
        nb.hasKeyAttr = true;
        nb.hasTimeAttr = true;
        nb.hasClefAttr = true;
        if (m.stavesAttr && !nb.stavesAttr) nb.stavesAttr = m.stavesAttr;
        if (m.transposeAttr && !nb.transposeAttr) nb.transposeAttr = Object.assign({}, m.transposeAttr);
        if (m.extraAttributesXml && !nb.extraAttributesXml) nb.extraAttributesXml = m.extraAttributesXml;
        if (!nb.divisions && m.divisions) nb.divisions = m.divisions;
        if (!nb.key && m.key) nb.key = Object.assign({}, m.key);
        if (!nb.time && m.time) nb.time = Object.assign({}, m.time);
        if ((!nb.clefs || !nb.clefs.length) && m.clefs && m.clefs.length) {
          nb.clefs = m.clefs.map(c => Object.assign({}, c));
        }
        transferred = true;
      } else if (next) {
        if (m.hasDivisionsAttr && !next.hasDivisionsAttr) { next.hasDivisionsAttr = true; transferred = true; }
        if (m.hasKeyAttr && !next.hasKeyAttr) { next.hasKeyAttr = true; transferred = true; }
        if (m.hasTimeAttr && !next.hasTimeAttr) { next.hasTimeAttr = true; transferred = true; }
        if (m.stavesAttr && !next.stavesAttr) { next.stavesAttr = m.stavesAttr; transferred = true; }
        if (m.transposeAttr && !next.transposeAttr) { next.transposeAttr = Object.assign({}, m.transposeAttr); transferred = true; }
      }
      if (transferred) {
        _sfEnsureAttributesSlot(nb, pi, measureIndex);
      }
    }

    if (m.repeats && m.repeats.fwd && next && !(next.repeats && next.repeats.fwd)) {
      next.repeats = Object.assign({ fwd: false, back: 0, ending: null, endClose: false }, next.repeats);
      next.repeats.fwd = true;
      _sfUpdateRepeatBarlineEntries(next);
    }
    if (m.repeats && m.repeats.back && prev && !(prev.repeats && prev.repeats.back)) {
      prev.repeats = Object.assign({ fwd: false, back: 0, ending: null, endClose: false }, prev.repeats);
      prev.repeats.back = m.repeats.back;
      _sfUpdateRepeatBarlineEntries(prev);
    }

    measures.splice(measureIndex, 1);
    _sfRenumberMeasures(part);
  }

  _sfShiftAutoRepairs(model, measureIndex, -1);
  sfReindexModelParts(model);
  let newLen = 0;
  for (const p of model.parts) {
    if (p.measures && p.measures.length > newLen) newLen = p.measures.length;
  }
  return { ok: true, deletedIndex: measureIndex, newActiveMeasure: Math.min(measureIndex, Math.max(0, newLen - 1)) };
}

// Puts clef changes ({ clef, pos }, in order) into one voice's notes, each before the note at its position.
function _sfPlaceMidClefs(notes, changes, partIndex, measureIndex, numbered) {
  for (const { clef, pos } of changes) {
    let at = 0, now = 0;
    while (at < notes.length && (now < pos || notes[at].isChord)) {
      const e = notes[at++];
      if (!e.isGrace && !e.isChord) now += e.durationDivs || 0;
    }
    while (at < notes.length && sfMidClefEntries([notes[at]]).length) at++;
    notes.splice(at, 0, {
      id: '', kind: 'other', partIndex, measureIndex, tag: 'attributes', onsetQ: 0,
      rawXml: `<attributes>${sfClefXml(clef, numbered)}</attributes>`
    });
  }
}

function sfMergeMeasures(model, firstMeasureIndex) {
  if (!model || !Array.isArray(model.parts) || !model.parts.length) {
    return { ok: false, reason: 'No score loaded' };
  }
  let maxMeasures = 0;
  for (const p of model.parts) {
    if (p.measures && p.measures.length > maxMeasures) maxMeasures = p.measures.length;
  }
  if (!Number.isInteger(firstMeasureIndex) || firstMeasureIndex < 0 || firstMeasureIndex + 1 >= maxMeasures) {
    return { ok: false, reason: 'No adjacent measure to merge' };
  }

  const isNonRest = e => e && e.kind === 'note' && !e.isRest;
  const isWholeRestEntry = e => e && (e.kind === 'rest' || e.isRest) &&
    !!(e.measureRest || e.isWholeMeasureRest || (e.type === 'whole' && !e.dots));

  for (let pi = 0; pi < model.parts.length; pi++) {
    const part = model.parts[pi];
    const measures = part.measures || [];
    const mA = measures[firstMeasureIndex];
    const mB = measures[firstMeasureIndex + 1];
    if (!mA || !mB) continue;

    const divA = Math.max(1, Math.round(mA.divisions || 1));
    const divB = Math.max(1, Math.round(mB.divisions || 1));
    const commonDiv = sfLcm(divA, divB);
    const scaleA = commonDiv / divA;
    const scaleB = commonDiv / divB;

    const scaleEntries = (list, scale) => {
      if (scale === 1) return;
      for (const e of list || []) {
        if (!e) continue;
        if (e.kind === 'note' || e.kind === 'rest' || e.kind === 'backup' || e.kind === 'forward') {
          e.durationDivs = Math.round((e.durationDivs || 0) * scale);
        }
      }
    };
    scaleEntries(mA.entries, scaleA);
    scaleEntries(mB.entries, scaleB);
    mA.divisions = commonDiv;
    if (scaleA !== 1) mA.hasDivisionsAttr = true;

    const beats = (mA.time && mA.time.beats) || 4;
    const bt = (mA.time && mA.time.beatType) || 4;
    const expectedQ = beats * 4 / bt;
    const expectedDivs = Math.max(1, Math.round(expectedQ * commonDiv));

    const leftFwd = !!(mA.repeats && mA.repeats.fwd);
    const rightBack = (mB.repeats && mB.repeats.back) || 0;
    const rightEnding = (mB.repeats && mB.repeats.ending) || null;
    const rightEndClose = !!(mB.repeats && mB.repeats.endClose);

    // Keep mA's attributes slot, left barlines, and non-barline directions/prints/sounds
    const attrSlots = [];
    const keptLeftBars = [];
    const keptRightBars = [];
    const dirEntries = [];
    const seenRaw = new Set();
    const clefSpots = [mA, mB].map(m => sfMidClefSpots(m).spots.flatMap(s => s.clefs.map(clef => ({ clef, pos: s.pos }))));
    const endOfA = sfClefsAtBarEnd(mA);
    sfDropMidClefs(mA);
    sfDropMidClefs(mB);

    for (const e of mA.entries || []) {
      if (!e) continue;
      if (e.isAttributesSlot) {
        if (!attrSlots.length) attrSlots.push(e);
        continue;
      }
      if (e.kind === 'other' && e.tag === 'barline') {
        const info = _sfClassifyBarline(e.rawXml);
        if (info.isLeft) keptLeftBars.push(e);
        continue;
      }
      if (e.kind === 'other') {
        dirEntries.push(e);
        if (e.rawXml) seenRaw.add(e.rawXml);
      }
    }

    // From mB: drop redundant attributes slot and left barlines; keep right barlines and non-duplicate directions/prints
    for (const e of mB.entries || []) {
      if (!e || e.isAttributesSlot) continue;
      if (e.kind === 'other' && e.tag === 'barline') {
        const info = _sfClassifyBarline(e.rawXml);
        if (info.isRight) keptRightBars.push(e);
        continue;
      }
      if (e.kind === 'other') {
        // Two hairpins can end alike, and each needs its own end.
        if (e.rawXml && seenRaw.has(e.rawXml) && !e.rawXml.includes('<wedge')) continue;
        dirEntries.push(e);
        if (e.rawXml) seenRaw.add(e.rawXml);
      }
    }

    const playableA = (mA.entries || []).filter(e => e && (e.kind === 'note' || e.kind === 'rest'));
    const playableB = (mB.entries || []).filter(e => e && (e.kind === 'note' || e.kind === 'rest'));
    let maxStaffInAB = 1;
    for (const e of playableA.concat(playableB)) {
      const st = e.staff || 1;
      if (st > maxStaffInAB) maxStaffInAB = st;
    }
    const numStaves = Math.max(part.staves || 1, mA.stavesAttr || 1, maxStaffInAB, 1);

    const streams = [];
    for (let s = 1; s <= numStaves; s++) {
      const aStaff = playableA.filter(e => (e.staff || 1) === s);
      const bStaff = playableB.filter(e => (e.staff || 1) === s);
      const hasAnyNote = aStaff.some(isNonRest) || bStaff.some(isNonRest);

      if (!hasAnyNote) {
        const wr = sfMakeEntry({
          kind: 'rest',
          partIndex: pi,
          measureIndex: firstMeasureIndex,
          voice: s === 2 ? '5' : '1',
          staff: s,
          isRest: true,
          measureRest: true,
          type: 'whole',
          dots: 0,
          durationDivs: expectedDivs,
          durationQ: expectedQ,
          onsetQ: 0
        });
        wr.isWholeMeasureRest = true;
        streams.push([wr]);
        continue;
      }

      const voiceOrder = [];
      for (const e of aStaff.concat(bStaff)) {
        const v = e.voice || '1';
        if (!voiceOrder.includes(v)) voiceOrder.push(v);
      }

      for (const v of voiceOrder) {
        const aV = aStaff.filter(e => (e.voice || '1') === v);
        const bV = bStaff.filter(e => (e.voice || '1') === v);
        const sumDivs = list => list.reduce((acc, item) => acc + ((item.isGrace || item.isChord) ? 0 : (item.durationDivs || 0)), 0);
        const keep = { a: true, b: true };

        let combined;
        if (aV.length === 1 && isWholeRestEntry(aV[0]) && bV.some(isNonRest) && sumDivs(bV) >= expectedDivs - 1) {
          combined = bV.slice();
          keep.a = false;
        } else if (bV.length === 1 && isWholeRestEntry(bV[0]) && aV.some(isNonRest) && sumDivs(aV) >= expectedDivs - 1) {
          combined = aV.slice();
          keep.b = false;
        } else {
          combined = aV.concat(bV);
          if (combined.length > 1 && combined.every(isWholeRestEntry)) {
            const wr = sfMakeEntry({
              kind: 'rest',
              partIndex: pi,
              measureIndex: firstMeasureIndex,
              voice: v,
              staff: s,
              isRest: true,
              measureRest: true,
              type: 'whole',
              dots: 0,
              durationDivs: expectedDivs,
              durationQ: expectedQ,
              onsetQ: 0
            });
            wr.isWholeMeasureRest = true;
            combined = [wr];
          }
        }
        // Clef changes go back to their beat, once per staff.
        if (v === voiceOrder[0]) {
          const lengthA = keep.a ? sumDivs(aV) : 0;
          const openingB = _sfGetStaffClef(mB.clefs, s);
          const here = [];
          if (keep.a) here.push(...clefSpots[0].filter(c => c.clef.number === s));
          if (keep.b && openingB) {
            if (!keep.a) _sfSetStaffClef(mA, s, openingB);
            else if (!_sfClefsEqual(endOfA[s], openingB)) here.push({ clef: openingB, pos: lengthA });
            here.push(...clefSpots[1].filter(c => c.clef.number === s).map(c => ({ clef: c.clef, pos: c.pos + lengthA })));
          }
          _sfPlaceMidClefs(combined, here, pi, firstMeasureIndex, numStaves > 1);
        }
        if (combined.length) streams.push(combined);
      }
    }

    const rebuilt = [];
    for (const slot of attrSlots) rebuilt.push(slot);
    if (!attrSlots.length && (mA.hasDivisionsAttr || mA.hasKeyAttr || mA.hasTimeAttr || mA.hasClefAttr || mA.stavesAttr || mA.transposeAttr)) {
      rebuilt.push({
        id: '',
        kind: 'other',
        partIndex: pi,
        measureIndex: firstMeasureIndex,
        tag: 'attributes',
        isAttributesSlot: true,
        rawXml: '',
        tempoBpm: 0,
        onsetQ: 0
      });
    }
    for (const lb of keptLeftBars) rebuilt.push(lb);
    for (const de of dirEntries) rebuilt.push(de);

    let prevStreamEndDivs = 0;
    for (let si = 0; si < streams.length; si++) {
      if (si > 0 && prevStreamEndDivs > 0) {
        rebuilt.push({
          id: '',
          kind: 'backup',
          partIndex: pi,
          measureIndex: firstMeasureIndex,
          durationDivs: prevStreamEndDivs,
          targetDivs: 0,
          durationQ: prevStreamEndDivs / commonDiv,
          onsetQ: 0
        });
      }
      const stream = streams[si];
      let streamDivs = 0;
      for (const item of stream) {
        rebuilt.push(item);
        if (!item.isGrace && !item.isChord) streamDivs += (item.durationDivs || 0);
      }
      prevStreamEndDivs = streamDivs;
    }
    for (const rb of keptRightBars) rebuilt.push(rb);

    mA.repeats = { fwd: leftFwd, back: rightBack, ending: rightEnding, endClose: rightEndClose };
    mA.entries = rebuilt;
    mA.sourceMeasureIndex = null;
    _sfUpdateRepeatBarlineEntries(mA);
    sfRecalcMeasureOnsets(mA);

    const next = measures[firstMeasureIndex + 2];
    if (next) {
      let transferred = false;
      if ((mB.hasDivisionsAttr || divB !== divA) && !next.hasDivisionsAttr) {
        // next already holds its inherited divisions (divB); marking hasDivisionsAttr
        // ensures export emits <divisions> instead of inheriting mA's commonDiv.
        next.hasDivisionsAttr = true;
        transferred = true;
      }
      if (mB.hasKeyAttr && !next.hasKeyAttr) { next.hasKeyAttr = true; transferred = true; }
      if (mB.hasTimeAttr && !next.hasTimeAttr) { next.hasTimeAttr = true; transferred = true; }
      if (mB.stavesAttr && !next.stavesAttr) { next.stavesAttr = mB.stavesAttr; transferred = true; }
      if (mB.transposeAttr && !next.transposeAttr) { next.transposeAttr = Object.assign({}, mB.transposeAttr); transferred = true; }
      if (transferred) _sfEnsureAttributesSlot(next, pi, firstMeasureIndex + 1);
    }

    measures.splice(firstMeasureIndex + 1, 1);
    _sfRenumberMeasures(part);
  }

  _sfShiftAutoRepairs(model, firstMeasureIndex + 1, -1, firstMeasureIndex);
  sfReindexModelParts(model);
  return { ok: true, mergedIndex: firstMeasureIndex };
}

// Which bars the scan marked as starting a line. Parts vote, because one part
// can lose or gain a mark. Pass one page's bars: a part that isn't on that page
// has no marks there, so the count needed is worked out page by page.
function sfLineStartsFromModel(model, measures) {
  const only = measures ? new Set(measures) : null;
  const votes = new Map(), parts = (model && model.parts) || [];
  for (const p of parts) (p.measures || []).forEach((m, mi) => {
    if ((!only || only.has(mi)) && (m.entries || []).some(e => e && e.tag === 'print' && /\bnew-(system|page)\s*=\s*["']yes["']/i.test(e.rawXml || ''))) {
      votes.set(mi, (votes.get(mi) || 0) + 1);
    }
  });
  const need = votes.size ? Math.max(...votes.values()) / 2 : 0;
  return new Set([...votes].filter(([, n]) => n > need).map(([mi]) => mi));
}

// Bars printed in two halves, and how long each half should be (bar index -> quarter notes).
// Hymnals often end a line partway through a bar and finish the bar on the next line: the length
// comes from how much is on the next line, which the staves must agree on. A song that opens
// with a pickup often shortens its last bar to match.
function sfSplitBarLengths(model) {
  const out = new Map();
  const same = (a, b) => Math.abs(a - b) < 0.02;
  // How far each staff's notes reach. A whole-bar rest says nothing about length.
  const reaches = mi => model.parts.flatMap(p => {
    const byStaff = {};
    for (const e of (p.measures[mi] || {}).entries || []) {
      if ((e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord || e.measureRest || (e.kind === 'rest' && e.type === 'whole')) continue;
      byStaff[e.staff || 1] = Math.max(byStaff[e.staff || 1] || 0, (e.onsetQ || 0) + (e.durationQ || 0));
    }
    return Object.values(byStaff);
  });
  // One long note on each side, both read at half length, adds up by accident.
  const halfNote = (mi, fullQ) => model.parts.some(p => [1, 2, 3, 4].some(st => {
    const own = ((p.measures[mi] || {}).entries || []).filter(e =>
      (e.kind === 'note' || e.kind === 'rest') && !e.isGrace && !e.isChord && (e.staff || 1) === st);
    return own.length === 1 && !own[0].measureRest && same(own[0].durationQ, fullQ / 2);
  }));

  const final = model.parts[0].measures.length - 1;
  const endTime = final > 1 && model.parts.every(p => p.measures.length === final + 1) && model.parts[0].measures[final].time;
  if (endTime) {
    const fullQ = endTime.beats * 4 / endTime.beatType;
    const pickup = reaches(0), ends = reaches(final);
    if (pickup.length && ends.length && pickup[0] > 0.02 && pickup[0] < fullQ - 0.02 && pickup.every(q => same(q, pickup[0])) &&
      ends.every(q => same(q, fullQ - pickup[0])) && !(halfNote(0, fullQ) && halfNote(final, fullQ))) out.set(final, fullQ - pickup[0]);
  }

  for (const next of sfLineStartsFromModel(model)) {
    const last = next - 1;
    const a = model.parts[0].measures[last], b = model.parts[0].measures[next];
    if (last < 1 || !a || !b || a.implicit || b.implicit || !a.time || !b.time ||
      a.time.beats !== b.time.beats || a.time.beatType !== b.time.beatType) continue;
    const fullQ = a.time.beats * 4 / a.time.beatType;
    const ends = reaches(last), starts = reaches(next);
    if (!ends.length || !starts.length || starts[0] >= fullQ - 0.02 || !starts.every(q => same(q, starts[0]))) continue;
    const leftQ = fullQ - starts[0];
    if (!ends.some(q => q > leftQ - 0.02)) continue;
    // A full bar, then a repeat or double bar, then a short bar: that one is a new pickup.
    if (!ends.some(q => same(q, leftQ)) && model.parts.some(p => ((p.measures[last] || {}).entries || []).some(e =>
      e.tag === 'barline' && /<repeat\b|heavy|light-light/.test(e.rawXml || '') && !/location="left"/.test(e.rawXml)))) continue;
    // A short final bar alone on its line belongs to the pickup, not to the full bar before it.
    if (out.has(next) && !ends.some(q => same(q, leftQ))) continue;
    if (same(leftQ, starts[0]) && halfNote(last, fullQ) && halfNote(next, fullQ)) continue;
    out.set(last, leftQ);
    // With no staff to confirm the split, the next bar may be the one that's wrong.
    if (ends.some(q => same(q, leftQ))) out.set(next, starts[0]);
  }
  return out;
}

function sfDetectSplitMeasures(model) {
  if (!model || !Array.isArray(model.parts) || !model.parts.length) return [];
  const splitBars = sfSplitBarLengths(model);
  let maxMeasures = 0;
  for (const p of model.parts) {
    if (p.measures && p.measures.length > maxMeasures) maxMeasures = p.measures.length;
  }
  const results = [];
  const isWholeRestEntry = e => e && (e.kind === 'rest' || e.isRest) &&
    !!(e.measureRest || e.isWholeMeasureRest || (e.type === 'whole' && !e.dots));

  const staffStats = (m, staff, expectedQ) => {
    const voiceSums = {};
    let hasNotes = false;
    let hasWholeRest = false;
    for (const e of (m && m.entries) || []) {
      if (!e || (e.kind !== 'note' && e.kind !== 'rest') || e.isGrace || e.isChord) continue;
      if ((e.staff || 1) !== staff) continue;
      if (e.kind === 'note' && !e.isRest) hasNotes = true;
      if (isWholeRestEntry(e)) hasWholeRest = true;
      const v = e.voice || '1';
      voiceSums[v] = (voiceSums[v] || 0) + (e.durationQ || 0);
    }
    let sumQ = 0;
    const keys = Object.keys(voiceSums);
    for (const k of keys) {
      if (voiceSums[k] > sumQ) sumQ = voiceSums[k];
    }
    if (!hasNotes && hasWholeRest) {
      sumQ = expectedQ;
    }
    return { sumQ, hasNotes, hasEntries: keys.length > 0 };
  };

  let mi = 0;
  while (mi + 1 < maxMeasures) {
    const refA = model.parts[0].measures && model.parts[0].measures[mi];
    const refB = model.parts[0].measures && model.parts[0].measures[mi + 1];
    if (!refA || !refB || !refA.time || !refB.time || refA.implicit) { mi++; continue; }
    if (splitBars.has(mi) && splitBars.has(mi + 1)) { mi += 2; continue; }
    const beats = refA.time.beats;
    const beatType = refA.time.beatType;
    if (!beats || !beatType || refB.time.beats !== beats || refB.time.beatType !== beatType) {
      mi++;
      continue;
    }
    const expectedQ = beats * 4 / beatType;

    let foundMatch = false;
    let disqualified = false;

    for (let pi = 0; pi < model.parts.length; pi++) {
      const part = model.parts[pi];
      const mA = part.measures && part.measures[mi];
      const mB = part.measures && part.measures[mi + 1];
      if (!mA || !mB) continue;

      const staves = new Set();
      for (const e of (mA.entries || []).concat(mB.entries || [])) {
        if (e && (e.kind === 'note' || e.kind === 'rest')) staves.add(e.staff || 1);
      }

      for (const s of staves) {
        const a = staffStats(mA, s, expectedQ);
        const b = staffStats(mB, s, expectedQ);
        if (a.hasNotes && b.hasNotes && a.sumQ + b.sumQ > expectedQ + 0.05) {
          disqualified = true;
          break;
        }
        if ((a.hasNotes || b.hasNotes) &&
            a.sumQ > 0 && a.sumQ < expectedQ - 0.05 &&
            b.sumQ > 0 && b.sumQ < expectedQ - 0.05 &&
            Math.abs(a.sumQ + b.sumQ - expectedQ) <= 0.05) {
          foundMatch = true;
        }
      }
      if (disqualified) break;
    }

    if (foundMatch && !disqualified) {
      const numA = String(refA.number || (mi + 1));
      const numB = String(refB.number || (mi + 2));
      results.push({
        firstMeasureIndex: mi,
        secondMeasureIndex: mi + 1,
        measureNumbers: [numA, numB],
        beats,
        beatType,
        label: 'Bars ' + numA + '–' + numB + ' look like one ' + beats + '/' + beatType + ' bar split in two'
      });
      mi += 2;
    } else {
      mi += 1;
    }
  }

  return results;
}

function _sfIsGrandPart(part) {
  if (!part) return false;
  if ((part.staves || 1) >= 2) return true;
  for (const m of part.measures || []) {
    for (const e of m.entries || []) {
      if (e && e.staff === 2) return true;
    }
  }
  return false;
}

function _sfPrimaryClefSign(part) {
  const clefs = part && part.measures && part.measures[0] && Array.isArray(part.measures[0].clefs)
    ? part.measures[0].clefs
    : [];
  const c1 = clefs.find(c => (c.number || 1) === 1) || clefs[0];
  return (c1 && c1.sign) ? String(c1.sign).toUpperCase() : 'G';
}

function _sfIsGenericVoiceLabel(name) {
  const s = String(name || '').trim();
  if (!s) return true;
  return /^(voice(?:\s*\d+)?|part\s*\d+|p\d+|\d+|vocals?)$/i.test(s);
}

function _sfClefsEqual(a, b) {
  const la = Array.isArray(a) ? a : [];
  const lb = Array.isArray(b) ? b : [];
  if (la.length !== lb.length) return false;
  for (let i = 0; i < la.length; i++) {
    const ca = la[i], cb = lb[i];
    if ((ca.number || 1) !== (cb.number || 1)) return false;
    if ((ca.sign || 'G') !== (cb.sign || 'G')) return false;
    if ((ca.line || 0) !== (cb.line || 0)) return false;
    if ((ca.octaveChange || 0) !== (cb.octaveChange || 0)) return false;
  }
  return true;
}

function _sfMakeWholeRestMeasure(refMeasure, pi, mi, opts) {
  const o = opts || {};
  const src = refMeasure || {};
  const div = (Number(o.divisions) > 0 ? Number(o.divisions) : (Number(src.divisions) > 0 ? Number(src.divisions) : 1));
  const key = o.key
    ? Object.assign({}, o.key)
    : (src.key ? Object.assign({}, src.key) : { fifths: 0, mode: 'major', modeGiven: false });
  const time = o.time
    ? Object.assign({}, o.time)
    : (src.time ? Object.assign({}, src.time) : { beats: 4, beatType: 4, symbol: null });
  const isGrand = !!o.isGrand;
  const includeHeader = !!o.includeHeader;
  const clefs = Array.isArray(o.clefs) && o.clefs.length
    ? o.clefs.map(c => Object.assign({}, c))
    : (isGrand
      ? [{ number: 1, sign: 'G', line: 2, octaveChange: 0 }, { number: 2, sign: 'F', line: 4, octaveChange: 0 }]
      : [{ number: 1, sign: 'G', line: 2, octaveChange: 0 }]);

  const expectedQ = (time.beats || 4) * 4 / (time.beatType || 4);
  const expectedDivs = Math.max(1, Math.round(div * expectedQ));
  const hasKeyAttr = o.hasKeyAttr !== undefined ? !!o.hasKeyAttr : includeHeader;
  const hasTimeAttr = o.hasTimeAttr !== undefined ? !!o.hasTimeAttr : includeHeader;
  const hasDivisionsAttr = o.hasDivisionsAttr !== undefined ? !!o.hasDivisionsAttr : includeHeader;
  const hasClefAttr = o.hasClefAttr !== undefined ? !!o.hasClefAttr : includeHeader;
  const stavesAttr = includeHeader ? (isGrand ? 2 : null) : null;

  const entries = [];
  if (hasDivisionsAttr || hasKeyAttr || hasTimeAttr || hasClefAttr || stavesAttr) {
    entries.push({
      id: '',
      kind: 'other',
      partIndex: pi,
      measureIndex: mi,
      tag: 'attributes',
      isAttributesSlot: true,
      rawXml: '',
      tempoBpm: 0,
      onsetQ: 0
    });
  }
  const rest1 = sfMakeEntry({
    kind: 'rest',
    partIndex: pi,
    measureIndex: mi,
    voice: '1',
    staff: 1,
    isRest: true,
    measureRest: true,
    type: 'whole',
    dots: 0,
    durationDivs: expectedDivs,
    durationQ: expectedQ,
    onsetQ: 0
  });
  rest1.isWholeMeasureRest = true;
  entries.push(rest1);

  if (isGrand) {
    entries.push({
      id: '',
      kind: 'backup',
      partIndex: pi,
      measureIndex: mi,
      durationDivs: expectedDivs,
      targetDivs: 0,
      durationQ: expectedQ,
      voice: null,
      staff: null,
      onsetQ: expectedQ,
      extraXml: ''
    });
    const rest2 = sfMakeEntry({
      kind: 'rest',
      partIndex: pi,
      measureIndex: mi,
      voice: '5',
      staff: 2,
      isRest: true,
      measureRest: true,
      type: 'whole',
      dots: 0,
      durationDivs: expectedDivs,
      durationQ: expectedQ,
      onsetQ: 0
    });
    rest2.isWholeMeasureRest = true;
    entries.push(rest2);
  }

  const m = {
    index: mi,
    number: String(mi + 1),
    implicit: false,
    attrs: { number: String(mi + 1) },
    divisions: div,
    hasDivisionsAttr,
    key,
    hasKeyAttr,
    time,
    hasTimeAttr,
    clefs,
    hasClefAttr,
    stavesAttr,
    transposeAttr: null,
    activeTranspose: { diatonic: 0, chromatic: 0, octaveChange: 0 },
    extraAttributesXml: '',
    repeats: { fwd: false, back: 0, ending: null, endClose: false },
    tempos: [],
    entries
  };
  sfRecalcMeasureOnsets(m);
  return m;
}

function _sfRebuildHeaderPartList(model) {
  if (!model || !model.headerXml || !model.headerXml.trim()) return;
  try {
    const wrap = sfParseXml('<sf-hdr>' + model.headerXml + '</sf-hdr>');
    const pl = sfXmlChild(wrap, 'part-list');
    const newPlChildren = (model.parts || []).map(p => ({
      type: 'element',
      tag: 'score-part',
      attrs: { id: p.id },
      children: [{
        type: 'element',
        tag: 'part-name',
        attrs: {},
        children: [{ type: 'text', text: p.name || p.id }]
      }]
    }));
    if (pl) {
      pl.children = newPlChildren;
    } else {
      wrap.children.push({
        type: 'element',
        tag: 'part-list',
        attrs: {},
        children: newPlChildren
      });
    }
    model.headerXml = (wrap.children || [])
      .filter(c => c.type === 'element')
      .map(sfSerializeXmlNode)
      .join('\n  ');
  } catch { /* keep headerXml untouched if malformed */ }
}

function _sfNextUniquePartId(existingIds) {
  let n = 1;
  while (existingIds.has('P' + n)) n++;
  const id = 'P' + n;
  existingIds.add(id);
  return id;
}

function sfAppendPageToModel(liveModel, pageModel, hints) {
  void hints;
  if (!liveModel || !Array.isArray(liveModel.parts)) {
    return { appendedCount: 0, startMeasureIndex: 0, addedParts: 0 };
  }
  const liveCount = liveModel.parts.reduce((mx, p) => Math.max(mx, (p.measures || []).length), 0);
  if (!pageModel || !Array.isArray(pageModel.parts) || !pageModel.parts.length) {
    return { appendedCount: 0, startMeasureIndex: liveCount, addedParts: 0 };
  }
  const pageCount = pageModel.parts.reduce((mx, p) => Math.max(mx, (p.measures || []).length), 0);
  if (pageCount === 0) {
    return { appendedCount: 0, startMeasureIndex: liveCount, addedParts: 0 };
  }

  const liveGrand = [];
  const liveSingle = [];
  liveModel.parts.forEach((p, idx) => {
    if (_sfIsGrandPart(p)) liveGrand.push(idx);
    else liveSingle.push(idx);
  });

  const pageGrand = [];
  const pageSingle = [];
  pageModel.parts.forEach((p, idx) => {
    if (_sfIsGrandPart(p)) pageGrand.push(idx);
    else pageSingle.push(idx);
  });

  const existingIds = new Set(liveModel.parts.map(p => p.id).filter(Boolean));
  const liveBar0Ref = (liveModel.parts[0] && liveModel.parts[0].measures && liveModel.parts[0].measures[0]) ||
    (pageModel.parts[0] && pageModel.parts[0].measures && pageModel.parts[0].measures[0]) || null;

  // Map pageModel part index -> live part OBJECT (safe across insertions)
  const pageIdxToLivePart = new Map();
  let addedParts = 0;

  const makePaddedNewPart = (pagePart, isGrand) => {
    const id = _sfNextUniquePartId(existingIds);
    const baseClefs = (pagePart.measures && pagePart.measures[0] && Array.isArray(pagePart.measures[0].clefs) && pagePart.measures[0].clefs.length)
      ? pagePart.measures[0].clefs.map(c => Object.assign({}, c))
      : (isGrand
        ? [{ number: 1, sign: 'G', line: 2, octaveChange: 0 }, { number: 2, sign: 'F', line: 4, octaveChange: 0 }]
        : [{ number: 1, sign: 'G', line: 2, octaveChange: 0 }]);
    const padded = [];
    for (let mi = 0; mi < liveCount; mi++) {
      const refM = (liveModel.parts[0] && liveModel.parts[0].measures && liveModel.parts[0].measures[mi]) || liveBar0Ref;
      const prevM = mi > 0 ? padded[mi - 1] : null;
      const keyChanged = !!(prevM && refM && refM.key && prevM.key &&
        (refM.key.fifths !== prevM.key.fifths || (refM.key.mode || 'major') !== (prevM.key.mode || 'major')));
      const timeChanged = !!(prevM && refM && refM.time && prevM.time &&
        (refM.time.beats !== prevM.time.beats || refM.time.beatType !== prevM.time.beatType));
      padded.push(_sfMakeWholeRestMeasure(refM, 0, mi, {
        includeHeader: mi === 0,
        hasDivisionsAttr: mi === 0,
        hasKeyAttr: mi === 0 || keyChanged,
        hasTimeAttr: mi === 0 || timeChanged,
        hasClefAttr: mi === 0,
        isGrand,
        clefs: baseClefs
      }));
    }
    return {
      id,
      name: pagePart.name || (isGrand ? 'Piano' : 'Voice'),
      staves: isGrand ? 2 : 1,
      transpose: pagePart.transpose ? Object.assign({}, pagePart.transpose) : { diatonic: 0, chromatic: 0, octaveChange: 0 },
      measures: padded
    };
  };

  // 1) Grand-staff parts match strictly in order; extras append at end
  const extraGrandParts = [];
  for (let k = 0; k < pageGrand.length; k++) {
    const pIdx = pageGrand[k];
    const pPart = pageModel.parts[pIdx];
    if (k < liveGrand.length) {
      pageIdxToLivePart.set(pIdx, liveModel.parts[liveGrand[k]]);
    } else {
      const np = makePaddedNewPart(pPart, true);
      extraGrandParts.push(np);
      pageIdxToLivePart.set(pIdx, np);
      addedParts++;
    }
  }

  // 2) Single-staff parts match strictly clef-first (non-'G' clefs first, then 'G', then remaining free)
  const freeSingleLive = liveSingle.slice();
  const matchedPageSingles = new Set();

  // Pass 1: non-'G' clefs (e.g. 'F', 'C') match exact same clef first
  for (const pIdx of pageSingle) {
    const pClef = _sfPrimaryClefSign(pageModel.parts[pIdx]);
    if (pClef === 'G') continue;
    const hitPos = freeSingleLive.findIndex(lIdx => _sfPrimaryClefSign(liveModel.parts[lIdx]) === pClef);
    if (hitPos >= 0) {
      pageIdxToLivePart.set(pIdx, liveModel.parts[freeSingleLive[hitPos]]);
      freeSingleLive.splice(hitPos, 1);
      matchedPageSingles.add(pIdx);
    }
  }

  // Pass 2: 'G' clefs match exact 'G' slots
  for (const pIdx of pageSingle) {
    if (matchedPageSingles.has(pIdx)) continue;
    const pClef = _sfPrimaryClefSign(pageModel.parts[pIdx]);
    if (pClef !== 'G') continue;
    const hitPos = freeSingleLive.findIndex(lIdx => _sfPrimaryClefSign(liveModel.parts[lIdx]) === 'G');
    if (hitPos >= 0) {
      pageIdxToLivePart.set(pIdx, liveModel.parts[freeSingleLive[hitPos]]);
      freeSingleLive.splice(hitPos, 1);
      matchedPageSingles.add(pIdx);
    }
  }

  // Pass 3: remaining unmatched fill any free single-staff slots top-down
  for (const pIdx of pageSingle) {
    if (matchedPageSingles.has(pIdx)) continue;
    if (freeSingleLive.length > 0) {
      const lIdx = freeSingleLive.shift();
      pageIdxToLivePart.set(pIdx, liveModel.parts[lIdx]);
      matchedPageSingles.add(pIdx);
    }
  }

  // Extra single-staff parts insert before the first grand-staff part (respecting clef order: treble before bass)
  const extraSingleEntries = [];
  for (const pIdx of pageSingle) {
    if (matchedPageSingles.has(pIdx)) continue;
    const pPart = pageModel.parts[pIdx];
    extraSingleEntries.push({
      pIdx,
      clef: _sfPrimaryClefSign(pPart),
      part: makePaddedNewPart(pPart, false)
    });
  }
  if (extraSingleEntries.length) {
    const clefRank = c => (c === 'F' ? 2 : (c === 'C' ? 1 : 0));
    extraSingleEntries.sort((a, b) => (clefRank(a.clef) - clefRank(b.clef)) || (a.pIdx - b.pIdx));
    const firstGrandPos = liveModel.parts.findIndex(_sfIsGrandPart);
    const insertAt = firstGrandPos >= 0 ? firstGrandPos : liveModel.parts.length;
    const newSingles = extraSingleEntries.map(x => {
      pageIdxToLivePart.set(x.pIdx, x.part);
      addedParts++;
      return x.part;
    });
    liveModel.parts.splice(insertAt, 0, ...newSingles);
  }

  if (extraGrandParts.length) {
    liveModel.parts.push(...extraGrandParts);
  }

  // Normalize generic voice names cleanly when multiple single-staff parts exist
  let renamedAny = false;
  const singlePartsNow = liveModel.parts.filter(p => !_sfIsGrandPart(p));
  if (singlePartsNow.length >= 2) {
    let voiceNum = 1;
    for (const sp of singlePartsNow) {
      if (_sfIsGenericVoiceLabel(sp.name)) {
        const nextName = 'Voice ' + (voiceNum++);
        if (sp.name !== nextName) {
          sp.name = nextName;
          renamedAny = true;
        }
      }
    }
  }

  // Invert map: livePart -> pagePart
  const livePartToPagePart = new Map();
  for (const [pIdx, lPart] of pageIdxToLivePart.entries()) {
    livePartToPagePart.set(lPart, pageModel.parts[pIdx]);
  }

  // Build reference measure per page measure index
  const getPageRef = (k) => {
    for (const p of pageModel.parts) {
      if (p.measures && p.measures[k]) return p.measures[k];
    }
    return (pageModel.parts[0] && pageModel.parts[0].measures && pageModel.parts[0].measures[0]) || null;
  };

  // Append pageCount measures to every live part without touching 0..liveCount-1
  for (let li = 0; li < liveModel.parts.length; li++) {
    const lPart = liveModel.parts[li];
    const pPart = livePartToPagePart.get(lPart);
    const isGrand = _sfIsGrandPart(lPart) || (pPart ? _sfIsGrandPart(pPart) : false);
    const prevM = liveCount > 0 ? lPart.measures[liveCount - 1] : null;

    if (pPart) {
      const cloned = JSON.parse(JSON.stringify(pPart.measures || []));
      if (cloned.length && prevM) {
        const m0 = cloned[0];
        if (m0.divisions === prevM.divisions) m0.hasDivisionsAttr = false;
        if (m0.key && prevM.key && m0.key.fifths === prevM.key.fifths && (m0.key.mode || 'major') === (prevM.key.mode || 'major')) {
          m0.hasKeyAttr = false;
        }
        if (m0.time && prevM.time && m0.time.beats === prevM.time.beats && m0.time.beatType === prevM.time.beatType) {
          m0.hasTimeAttr = false;
        }
        if (m0.stavesAttr && m0.stavesAttr === (lPart.staves || 1)) {
          m0.stavesAttr = null;
        }
      }
      while (cloned.length < pageCount) {
        const before = cloned[cloned.length - 1] || prevM;
        const refM = getPageRef(cloned.length) || before;
        cloned.push(_sfMakeWholeRestMeasure(refM, li, liveCount + cloned.length, {
          includeHeader: false,
          clefs: before ? Object.values(sfClefsAtBarEnd(before)) : null,
          isGrand
        }));
      }
      for (const m of cloned.slice(0, pageCount)) {
        lPart.measures.push(m);
      }
      if (isGrand) lPart.staves = Math.max(lPart.staves || 1, 2);
    } else {
      for (let k = 0; k < pageCount; k++) {
        const refM = getPageRef(k) || prevM;
        const curPrev = lPart.measures[lPart.measures.length - 1] || prevM;
        const keyChanged = !!(curPrev && refM && refM.key && curPrev.key &&
          (refM.key.fifths !== curPrev.key.fifths || (refM.key.mode || 'major') !== (curPrev.key.mode || 'major')));
        const timeChanged = !!(curPrev && refM && refM.time && curPrev.time &&
          (refM.time.beats !== curPrev.time.beats || refM.time.beatType !== curPrev.time.beatType));
        const divChanged = !!(curPrev && refM && refM.divisions && curPrev.divisions && refM.divisions !== curPrev.divisions);
        lPart.measures.push(_sfMakeWholeRestMeasure(refM, li, liveCount + k, {
          includeHeader: false,
          hasDivisionsAttr: divChanged,
          hasKeyAttr: keyChanged,
          hasTimeAttr: timeChanged,
          clefs: curPrev ? Object.values(sfClefsAtBarEnd(curPrev)) : null,
          isGrand
        }));
      }
    }

    _sfRenumberMeasures(lPart);
  }

  // Merge page autoRepairs shifted by liveCount
  if (Array.isArray(pageModel.autoRepairs) && pageModel.autoRepairs.length) {
    if (!Array.isArray(liveModel.autoRepairs)) liveModel.autoRepairs = [];
    for (const r of pageModel.autoRepairs) {
      if (!r) continue;
      const copy = Object.assign({}, r);
      const localMi = typeof r.measureIndex === 'number'
        ? r.measureIndex
        : (r.measureNumber != null ? Math.max(0, (parseInt(r.measureNumber, 10) || 1) - 1) : 0);
      copy.measureIndex = liveCount + localMi;
      copy.measureNumber = String(copy.measureIndex + 1);
      liveModel.autoRepairs.push(copy);
    }
  }

  if (addedParts > 0 || renamedAny) {
    _sfRebuildHeaderPartList(liveModel);
  }

  sfReindexModelParts(liveModel);
  return { appendedCount: pageCount, startMeasureIndex: liveCount, addedParts };
}

// ---------- Measure Clef Change Inspection & Removal
function _sfClefLabel(sign, line, octaveChange) {
  const s = String(sign || '').trim();
  const sl = s.toLowerCase();
  const l = Number(line);
  const oct = Number(octaveChange) || 0;
  if (sl === 'f') return 'Bass clef';
  if (sl === 'g') return oct === -1 ? 'Tenor 8vb clef' : 'Treble clef';
  if (sl === 'c') return l === 4 ? 'Tenor clef' : 'Alto clef';
  if (sl === 'percussion') return 'Percussion clef';
  return `${s || 'Unknown'} clef`;
}

function _sfParseClefBlock(blockXml) {
  const numMatch = blockXml.match(/<clef\b[^>]*\bnumber=["'](\d+)["']/i);
  const number = numMatch ? (parseInt(numMatch[1], 10) || 1) : 1;
  const signMatch = blockXml.match(/<sign[^>]*>([^<]*)<\/sign>/i);
  const sign = signMatch ? signMatch[1].trim() : 'G';
  const lineMatch = blockXml.match(/<line[^>]*>([^<]*)<\/line>/i);
  const lineRaw = lineMatch ? parseInt(lineMatch[1].trim(), 10) : NaN;
  const line = isFinite(lineRaw) ? lineRaw : (sign === 'F' ? 4 : sign === 'C' ? 3 : 2);
  const octMatch = blockXml.match(/<clef-octave-change[^>]*>([^<]*)<\/clef-octave-change>/i);
  const octaveChange = octMatch ? (parseInt(octMatch[1].trim(), 10) || 0) : 0;
  return { number, sign, line, octaveChange };
}

function _sfClefsEqual(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return String(a.sign || '') === String(b.sign || '') &&
    Number(a.line) === Number(b.line) &&
    (Number(a.octaveChange) || 0) === (Number(b.octaveChange) || 0);
}

function _sfGetStaffClef(clefs, staff) {
  if (!Array.isArray(clefs) || !clefs.length) return null;
  const target = Number(staff) || 1;
  const hit = clefs.find(c => (Number(c.number) || 1) === target);
  if (hit) return hit;
  return target === 1 ? clefs[0] : null;
}

function _sfSetStaffClef(measure, staff, clefObj) {
  if (!measure || !clefObj) return;
  const target = Number(staff) || 1;
  const next = {
    number: target,
    sign: clefObj.sign,
    line: clefObj.line,
    octaveChange: Number(clefObj.octaveChange) || 0
  };
  if (!Array.isArray(measure.clefs)) {
    measure.clefs = [next];
    return;
  }
  const idx = measure.clefs.findIndex(c => (Number(c.number) || 1) === target);
  if (idx >= 0) measure.clefs[idx] = next;
  else measure.clefs.push(next);
}

function sfGetMeasureClefChanges(model, measureIndex) {
  const parts = (model && model.parts) || [];
  const mi = Math.trunc(Number(measureIndex) || 0);
  if (!parts.length || mi < 0) return [];
  const out = [];
  for (let pi = 0; pi < parts.length; pi++) {
    const m = parts[pi] && parts[pi].measures && parts[pi].measures[mi];
    if (!m) continue;
    if (mi > 0) {
      for (const c of sfNewClefs(m, parts[pi].measures[mi - 1])) {
        out.push({
          partIndex: pi,
          measureIndex: mi,
          staff: c.number || 1,
          kind: 'attr',
          sign: c.sign,
          line: c.line,
          octaveChange: Number(c.octaveChange) || 0,
          label: _sfClefLabel(c.sign, c.line, c.octaveChange)
        });
      }
    }
    const entries = m.entries || [];
    for (const e of entries) {
      if (e && e.kind === 'other' && typeof e.rawXml === 'string' && /<clef\b/i.test(e.rawXml)) {
        const matches = e.rawXml.match(/<clef\b[^>]*>[\s\S]*?<\/clef>/gi) || [];
        for (const blk of matches) {
          const c = _sfParseClefBlock(blk);
          out.push({
            partIndex: pi,
            measureIndex: mi,
            staff: c.number || 1,
            kind: 'mid',
            entryId: e.id,
            sign: c.sign,
            line: c.line,
            octaveChange: c.octaveChange,
            label: _sfClefLabel(c.sign, c.line, c.octaveChange)
          });
        }
      }
    }
  }
  return out;
}

// Gives a bar, and the bars after it that were only carrying the same clef along, a new clef.
// Stops at the next clef change on that staff.
function sfSpreadClef(part, fromIndex, staff, oldClef, newClef) {
  if (!newClef || _sfClefsEqual(oldClef, newClef)) return;
  for (let i = fromIndex; i < part.measures.length; i++) {
    const m = part.measures[i];
    if (!_sfClefsEqual(_sfGetStaffClef(m.clefs, staff), oldClef)) return;
    _sfSetStaffClef(m, staff, newClef);
    if (sfMidClefEntries(m.entries, staff).length) return;
  }
}

function sfRemoveMeasureClef(model, opts) {
  if (!model || !Array.isArray(model.parts) || !opts) return false;
  const pi = Math.trunc(Number(opts.partIndex) || 0);
  const mi = Math.trunc(Number(opts.measureIndex) || 0);
  const staff = Number(opts.staff) || 1;
  const kind = opts.kind;
  const entryId = opts.entryId;

  const part = model.parts[pi];
  if (!part || !Array.isArray(part.measures)) return false;
  const m = part.measures[mi];
  if (!m) return false;

  if (kind === 'mid') {
    const entries = m.entries || [];
    let eIdx = -1;
    if (entryId) {
      eIdx = entries.findIndex(e => e && e.id === entryId);
    }
    if (eIdx < 0) {
      eIdx = entries.findIndex(e => {
        if (!e || e.kind !== 'other' || typeof e.rawXml !== 'string' || !/<clef\b/i.test(e.rawXml)) return false;
        const blocks = e.rawXml.match(/<clef\b[^>]*>[\s\S]*?<\/clef>/gi) || [];
        if (blocks.length === 1 && (part.staves || 1) <= 1) return true;
        return blocks.some(blk => _sfParseClefBlock(blk).number === staff);
      });
    }
    if (eIdx < 0) return false;

    const entry = entries[eIdx];
    const origXml = String(entry.rawXml || '');
    const allBlocks = origXml.match(/<clef\b[^>]*>[\s\S]*?<\/clef>/gi) || [];
    if (!allBlocks.length) return false;

    const singleStaff = (part.staves || 1) <= 1 && allBlocks.length === 1;
    const endClef = sfClefsAtBarEnd(m)[staff];
    const nextXml = origXml.replace(/<clef\b[^>]*>[\s\S]*?<\/clef>/gi,
      blk => (singleStaff || _sfParseClefBlock(blk).number === staff ? '' : blk));
    if (nextXml === origXml) return false;

    entry.rawXml = nextXml;
    const attrMatch = nextXml.match(/^\s*<attributes\b[^>]*>([\s\S]*?)<\/attributes>\s*$/i);
    if ((attrMatch && !/<\s*[A-Za-z_]/.test(attrMatch[1])) || !nextXml.trim()) {
      entries.splice(eIdx, 1);
    }

    sfSpreadClef(part, mi + 1, staff, endClef, sfClefsAtBarEnd(m)[staff]);
    return true;
  }

  if (kind === 'attr' && mi > 0) {
    const prevMeasure = part.measures[mi - 1];
    if (!prevMeasure || !sfNewClefs(m, prevMeasure).some(c => (c.number || 1) === staff)) return false;
    const before = sfClefsAtBarEnd(prevMeasure)[staff];
    if (!before) return false;
    sfSpreadClef(part, mi, staff, _sfGetStaffClef(m.clefs, staff), before);
    m.hasClefAttr = sfNewClefs(m, prevMeasure).length > 0;
    return true;
  }

  return false;
}

if (typeof window !== 'undefined') {
  window.sfAutoFixOverfullMeasureRests = sfAutoFixOverfullMeasureRests;
  window.sfAutoDropStrayLayerRests = sfAutoDropStrayLayerRests;
  window.sfAutoFixTuplets = sfAutoFixTuplets;
  window.sfEnsureTupletNotations = sfEnsureTupletNotations;
  window.sfSetTupletGroup = sfSetTupletGroup;
  window.sfSetSpokenRange = sfSetSpokenRange;
  window.sfSetSpokenEntries = sfSetSpokenEntries;
  window.sfMeasureVoiceSum = sfMeasureVoiceSum;
  window.sfSetPickupBar = sfSetPickupBar;
  window.sfDetectPickupCandidate = sfDetectPickupCandidate;
  window.sfApplyPickupFix = sfApplyPickupFix;
  window.sfExtractMeasureBoxes = sfExtractMeasureBoxes;
  window.sfClearAllLyrics = sfClearAllLyrics;
  window.sfInsertMeasure = sfInsertMeasure;
  window.sfGetMeasureRoadmap = sfGetMeasureRoadmap;
  window.sfSetMeasureEnding = sfSetMeasureEnding;
  window.sfSetMeasureRoadmapMark = sfSetMeasureRoadmapMark;
  window.sfClearMeasureRoadmap = sfClearMeasureRoadmap;
  window.sfDeleteMeasure = sfDeleteMeasure;
  window.sfMergeMeasures = sfMergeMeasures;
  window.sfDetectSplitMeasures = sfDetectSplitMeasures;
  window.sfAppendPageToModel = sfAppendPageToModel;
  window.sfSyncMeasureBarlines = sfSyncMeasureBarlines;
  window.sfParsePlaybackDirection = sfParsePlaybackDirection;
  window.sfSetMeasureRepeat = sfSetMeasureRepeat;
  window.sfSetPartPassRule = sfSetPartPassRule;
  window.sfGetPartPassRuleAt = sfGetPartPassRuleAt;
  window.sfUnrollPasses = sfUnrollPasses;
  window.sfGetMeasureClefChanges = sfGetMeasureClefChanges;
  window.sfRemoveMeasureClef = sfRemoveMeasureClef;
  window.sfInsertBefore = sfInsertBefore;
  window.sfGetAdjacentLyricNoteId = sfGetAdjacentLyricNoteId;
  window.sfGetAdjacentMeasureLyricNoteId = sfGetAdjacentMeasureLyricNoteId;
  window.sfGetNoteLyricInfo = sfGetNoteLyricInfo;
  window.sfNormalizeVerseSyllabics = sfNormalizeVerseSyllabics;
  window.sfSetLyricMelisma = sfSetLyricMelisma;
  window.sfPasteLyricsFromNote = sfPasteLyricsFromNote;
  window.sfMeasureSungNotes = sfMeasureSungNotes;
  window.sfIsMeasureLyricsComplete = sfIsMeasureLyricsComplete;
  window.sfVocalMeasureRhythmMatches = sfVocalMeasureRhythmMatches;
  window.sfCheckVisionLyricAgreement = sfCheckVisionLyricAgreement;
  window.sfPropagateMeasureLyricsToMatchingParts = sfPropagateMeasureLyricsToMatchingParts;
  window.sfPropagatePartLyricsToMatchingParts = sfPropagatePartLyricsToMatchingParts;
  window.sfCountMatchingPartFillBars = sfCountMatchingPartFillBars;
  window.sfEnrichSuggestionsAcrossParts = sfEnrichSuggestionsAcrossParts;
  window.sfSuggestLyricFromScoreContext = sfSuggestLyricFromScoreContext;
  window.sfSuggestErrorFixes = sfSuggestErrorFixes;
  window.sfCopyStaves = sfCopyStaves;
  window.sfPasteStaves = sfPasteStaves;
  window.sfGetNextEntryAfterDelete = sfGetNextEntryAfterDelete;
  window.sfGetMeasureGaps = sfGetMeasureGaps;
  window.sfFillGapWithRests = sfFillGapWithRests;
  window.sfRemoveGap = sfRemoveGap;
  window.sfGetLyricPlacement = sfGetLyricPlacement;
  window.sfSetLyricPlacement = sfSetLyricPlacement;
  window.sfGetDirectionPlacement = sfGetDirectionPlacement;
  window.sfSetDirectionPlacement = sfSetDirectionPlacement;
  window.sfSwapMeasureVoices = sfSwapMeasureVoices;
  window.sfNormalizeStaffVoices = sfNormalizeStaffVoices;
  window.sfMoveEntryToVoice = sfMoveEntryToVoice;
}
