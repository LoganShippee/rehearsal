'use strict';
/* Rehearsal Scan & Fix — Pure-JS UTF-8, CRC-32, ZIP/MXL I/O & XML Parser/Serializer.
   Zero DOM/Node dependencies: runs identically in browsers and macOS JavaScriptCore (jsc).
   Loaded right before web/scan-model.js in SCAN_FIX_FILES. */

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
