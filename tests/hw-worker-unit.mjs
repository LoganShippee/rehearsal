// Unit & ESM import test suite for tools/hw-worker/src/*.js.
// Runs directly under macOS JavaScriptCore (zero Node required):
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/hw-worker-unit.mjs
// Also compatible with Node.js 18+:
//   node tests/hw-worker-unit.mjs

// ============================================================================
// 1. Minimal Web-API & WebCrypto Polyfills for JavaScriptCore (jsc)
//    Must be installed BEFORE any dynamic import() because crypto.js calls
//    `new TextEncoder()` at module top level.
// ============================================================================

if (typeof globalThis.console === 'undefined') {
  const fmt = args => args.map(a => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
  globalThis.console = {
    log: (...args) => print(fmt(args)),
    warn: (...args) => print('[WARN]', fmt(args)),
    error: (...args) => print('[ERR]', fmt(args)),
  };
}

if (typeof globalThis.TextEncoder === 'undefined') {
  globalThis.TextEncoder = class TextEncoder {
    encode(str = '') {
      const s = String(str);
      const out = [];
      for (let i = 0; i < s.length; i++) {
        let cp = s.charCodeAt(i);
        if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < s.length) {
          const lo = s.charCodeAt(++i);
          cp = 0x10000 + ((cp - 0xd800) << 10) + (lo - 0xdc00);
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
  };
}

if (typeof globalThis.TextDecoder === 'undefined') {
  globalThis.TextDecoder = class TextDecoder {
    decode(input = new Uint8Array(0)) {
      const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
      let out = '';
      for (let i = 0; i < bytes.length; ) {
        const b0 = bytes[i++];
        if (b0 < 0x80) {
          out += String.fromCharCode(b0);
        } else if ((b0 & 0xe0) === 0xc0) {
          const b1 = bytes[i++] & 0x3f;
          out += String.fromCharCode(((b0 & 0x1f) << 6) | b1);
        } else if ((b0 & 0xf0) === 0xe0) {
          const b1 = bytes[i++] & 0x3f;
          const b2 = bytes[i++] & 0x3f;
          out += String.fromCharCode(((b0 & 0x0f) << 12) | (b1 << 6) | b2);
        } else {
          const b1 = bytes[i++] & 0x3f;
          const b2 = bytes[i++] & 0x3f;
          const b3 = bytes[i++] & 0x3f;
          let cp = (((b0 & 0x07) << 18) | (b1 << 12) | (b2 << 6) | b3) - 0x10000;
          out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
        }
      }
      return out;
    }
  };
}

if (typeof globalThis.atob === 'undefined') {
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  globalThis.atob = function atob(input) {
    const str = String(input).replace(/[\t\n\f\r ]+/g, '').replace(/=+$/, '');
    let out = '';
    for (let i = 0; i < str.length; ) {
      const a = B64.indexOf(str[i++]);
      const b = B64.indexOf(str[i++]);
      const c = i < str.length ? B64.indexOf(str[i++]) : -1;
      const d = i < str.length ? B64.indexOf(str[i++]) : -1;
      out += String.fromCharCode((a << 2) | (b >> 4));
      if (c >= 0) out += String.fromCharCode(((b & 15) << 4) | (c >> 2));
      if (d >= 0) out += String.fromCharCode(((c & 3) << 6) | d);
    }
    return out;
  };
}

if (typeof globalThis.btoa === 'undefined') {
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  globalThis.btoa = function btoa(input) {
    const str = String(input);
    let out = '';
    for (let i = 0; i < str.length; i += 3) {
      const a = str.charCodeAt(i);
      const b = i + 1 < str.length ? str.charCodeAt(i + 1) : NaN;
      const c = i + 2 < str.length ? str.charCodeAt(i + 2) : NaN;
      out += B64[a >> 2];
      out += B64[((a & 3) << 4) | (isNaN(b) ? 0 : b >> 4)];
      out += isNaN(b) ? '=' : B64[((b & 15) << 2) | (isNaN(c) ? 0 : c >> 6)];
      out += isNaN(c) ? '=' : B64[c & 63];
    }
    return out;
  };
}

if (typeof globalThis.URLSearchParams === 'undefined') {
  globalThis.URLSearchParams = class URLSearchParams {
    constructor(init = '') {
      this._entries = [];
      if (typeof init === 'string') {
        const s = init.startsWith('?') ? init.slice(1) : init;
        if (s) {
          for (const part of s.split('&')) {
            if (!part) continue;
            const eq = part.indexOf('=');
            const k = decodeURIComponent((eq >= 0 ? part.slice(0, eq) : part).replace(/\+/g, ' '));
            const v = eq >= 0 ? decodeURIComponent(part.slice(eq + 1).replace(/\+/g, ' ')) : '';
            this._entries.push([k, v]);
          }
        }
      }
    }
    get(key) {
      const found = this._entries.find(([k]) => k === key);
      return found ? found[1] : null;
    }
    set(key, value) {
      const idx = this._entries.findIndex(([k]) => k === key);
      if (idx >= 0) this._entries[idx][1] = String(value);
      else this._entries.push([String(key), String(value)]);
    }
    append(key, value) { this._entries.push([String(key), String(value)]); }
    has(key) { return this._entries.some(([k]) => k === key); }
    toString() {
      return this._entries
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
        .join('&');
    }
    [Symbol.iterator]() { return this._entries[Symbol.iterator](); }
  };
}

if (typeof globalThis.URL === 'undefined') {
  globalThis.URL = class URL {
    constructor(raw) {
      const m = String(raw).match(/^([a-zA-Z][a-zA-Z0-9+.-]*:)\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/);
      if (!m) throw new TypeError(`Invalid URL: ${raw}`);
      this.protocol = m[1];
      this.host = m[2];
      this.origin = `${m[1]}//${m[2]}`;
      this.pathname = m[3] || '/';
      this.search = m[4] || '';
      this.hash = m[5] || '';
      this.searchParams = new globalThis.URLSearchParams(this.search);
      this.href = String(raw);
    }
    toString() { return this.href; }
  };
}

if (typeof globalThis.Headers === 'undefined') {
  globalThis.Headers = class Headers {
    constructor(init = {}) {
      this._map = new Map();
      if (init instanceof Headers) {
        for (const [k, v] of init.entries()) this.set(k, v);
      } else if (init && typeof init === 'object') {
        for (const [k, v] of Object.entries(init)) this.set(k, v);
      }
    }
    get(k) { return this._map.get(String(k).toLowerCase()) ?? null; }
    set(k, v) { this._map.set(String(k).toLowerCase(), String(v)); }
    has(k) { return this._map.has(String(k).toLowerCase()); }
    delete(k) { this._map.delete(String(k).toLowerCase()); }
    entries() { return this._map.entries(); }
    forEach(cb) { for (const [k, v] of this._map.entries()) cb(v, k, this); }
    [Symbol.iterator]() { return this._map.entries(); }
  };
}

if (typeof globalThis.Response === 'undefined') {
  globalThis.Response = class Response {
    constructor(body = null, init = {}) {
      this._body = body;
      this.status = init.status ?? 200;
      this.ok = this.status >= 200 && this.status < 300;
      this.headers = new globalThis.Headers(init.headers || {});
    }
    async text() {
      if (this._body == null) return '';
      if (typeof this._body === 'string') return this._body;
      if (this._body instanceof Uint8Array) return new globalThis.TextDecoder().decode(this._body);
      if (this._body instanceof ArrayBuffer) return new globalThis.TextDecoder().decode(new Uint8Array(this._body));
      return String(this._body);
    }
    async json() { return JSON.parse(await this.text()); }
    async arrayBuffer() {
      if (this._body instanceof ArrayBuffer) return this._body;
      if (this._body instanceof Uint8Array) return this._body.buffer.slice(this._body.byteOffset, this._body.byteOffset + this._body.byteLength);
      const enc = new globalThis.TextEncoder().encode(await this.text());
      return enc.buffer;
    }
    static redirect(url, status = 302) {
      return new Response(null, { status, headers: { Location: String(url) } });
    }
  };
}

if (typeof globalThis.Request === 'undefined') {
  globalThis.Request = class Request {
    constructor(url, init = {}) {
      this.url = String(url);
      this.method = (init.method || 'GET').toUpperCase();
      this.headers = new globalThis.Headers(init.headers || {});
      this._body = init.body ?? null;
    }
    async text() {
      if (this._body == null) return '';
      if (typeof this._body === 'string') return this._body;
      if (this._body instanceof Uint8Array) return new globalThis.TextDecoder().decode(this._body);
      return String(this._body);
    }
    async json() { return JSON.parse(await this.text()); }
    async arrayBuffer() {
      if (this._body instanceof ArrayBuffer) return this._body;
      if (this._body instanceof Uint8Array) return this._body.buffer.slice(this._body.byteOffset, this._body.byteOffset + this._body.byteLength);
      return new globalThis.TextEncoder().encode(await this.text()).buffer;
    }
  };
}

// Pure-JS FIPS 180-4 SHA-256, RFC 2104 HMAC-SHA256, RFC 2898 PBKDF2-SHA256
if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const W = new Uint32Array(64);

  function toU8(data) {
    if (data instanceof Uint8Array) return data;
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    return new globalThis.TextEncoder().encode(String(data));
  }

  function sha256Compress(state, block, offset) {
    for (let i = 0; i < 16; i++) {
      const j = offset + i * 4;
      W[i] = ((block[j] << 24) | (block[j + 1] << 16) | (block[j + 2] << 8) | block[j + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const w15 = W[i - 15];
      const w2 = W[i - 2];
      const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
      const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let a = state[0], b = state[1], c = state[2], d = state[3];
    let e = state[4], f = state[5], g = state[6], h = state[7];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    state[0] = (state[0] + a) >>> 0;
    state[1] = (state[1] + b) >>> 0;
    state[2] = (state[2] + c) >>> 0;
    state[3] = (state[3] + d) >>> 0;
    state[4] = (state[4] + e) >>> 0;
    state[5] = (state[5] + f) >>> 0;
    state[6] = (state[6] + g) >>> 0;
    state[7] = (state[7] + h) >>> 0;
  }

  function sha256Raw(msg, out = new Uint8Array(32)) {
    const len = msg.length;
    const totalLen = ((len + 9 + 63) >> 6) << 6;
    const padded = new Uint8Array(totalLen);
    padded.set(msg, 0);
    padded[len] = 0x80;
    const bitLenHi = Math.floor(len / 0x20000000);
    const bitLenLo = (len << 3) >>> 0;
    padded[totalLen - 8] = (bitLenHi >>> 24) & 0xff;
    padded[totalLen - 7] = (bitLenHi >>> 16) & 0xff;
    padded[totalLen - 6] = (bitLenHi >>> 8) & 0xff;
    padded[totalLen - 5] = bitLenHi & 0xff;
    padded[totalLen - 4] = (bitLenLo >>> 24) & 0xff;
    padded[totalLen - 3] = (bitLenLo >>> 16) & 0xff;
    padded[totalLen - 2] = (bitLenLo >>> 8) & 0xff;
    padded[totalLen - 1] = bitLenLo & 0xff;

    const state = new Uint32Array([
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ]);
    for (let off = 0; off < totalLen; off += 64) {
      sha256Compress(state, padded, off);
    }
    for (let i = 0; i < 8; i++) {
      out[i * 4] = (state[i] >>> 24) & 0xff;
      out[i * 4 + 1] = (state[i] >>> 16) & 0xff;
      out[i * 4 + 2] = (state[i] >>> 8) & 0xff;
      out[i * 4 + 3] = state[i] & 0xff;
    }
    return out;
  }

  function makeHmacSha256(keyBytes) {
    let k = keyBytes;
    if (k.length > 64) k = sha256Raw(k);
    const ipad = new Uint8Array(64);
    const opad = new Uint8Array(64);
    for (let i = 0; i < 64; i++) {
      const kb = i < k.length ? k[i] : 0;
      ipad[i] = kb ^ 0x36;
      opad[i] = kb ^ 0x5c;
    }
    // Precompute inner and outer first-block SHA-256 states for fast PBKDF2
    const initState = [
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];
    const innerBase = new Uint32Array(initState);
    sha256Compress(innerBase, ipad, 0);
    const outerBase = new Uint32Array(initState);
    sha256Compress(outerBase, opad, 0);

    const outerBlock = new Uint8Array(64);
    outerBlock[32] = 0x80;
    outerBlock[62] = 0x03; // (64 + 32) * 8 = 768 = 0x300
    outerBlock[63] = 0x00;

    const tmpState = new Uint32Array(8);
    const innerOut = new Uint8Array(32);

    return function hmac(msg, out = new Uint8Array(32)) {
      const totalInnerLen = 64 + msg.length;
      const remLen = ((msg.length + 9 + 63) >> 6) << 6;
      const buf = new Uint8Array(remLen);
      buf.set(msg, 0);
      buf[msg.length] = 0x80;
      const bitHi = Math.floor(totalInnerLen / 0x20000000);
      const bitLo = (totalInnerLen << 3) >>> 0;
      buf[remLen - 8] = (bitHi >>> 24) & 0xff;
      buf[remLen - 7] = (bitHi >>> 16) & 0xff;
      buf[remLen - 6] = (bitHi >>> 8) & 0xff;
      buf[remLen - 5] = bitHi & 0xff;
      buf[remLen - 4] = (bitLo >>> 24) & 0xff;
      buf[remLen - 3] = (bitLo >>> 16) & 0xff;
      buf[remLen - 2] = (bitLo >>> 8) & 0xff;
      buf[remLen - 1] = bitLo & 0xff;

      tmpState.set(innerBase);
      for (let off = 0; off < remLen; off += 64) sha256Compress(tmpState, buf, off);
      for (let i = 0; i < 8; i++) {
        outerBlock[i * 4] = (tmpState[i] >>> 24) & 0xff;
        outerBlock[i * 4 + 1] = (tmpState[i] >>> 16) & 0xff;
        outerBlock[i * 4 + 2] = (tmpState[i] >>> 8) & 0xff;
        outerBlock[i * 4 + 3] = tmpState[i] & 0xff;
      }

      tmpState.set(outerBase);
      sha256Compress(tmpState, outerBlock, 0);
      for (let i = 0; i < 8; i++) {
        out[i * 4] = (tmpState[i] >>> 24) & 0xff;
        out[i * 4 + 1] = (tmpState[i] >>> 16) & 0xff;
        out[i * 4 + 2] = (tmpState[i] >>> 8) & 0xff;
        out[i * 4 + 3] = tmpState[i] & 0xff;
      }
      return out;
    };
  }

  function pbkdf2Sha256(passwordBytes, saltBytes, iterations, dkLenBytes) {
    const hmac = makeHmacSha256(passwordBytes);
    const numBlocks = Math.ceil(dkLenBytes / 32);
    const dk = new Uint8Array(numBlocks * 32);
    const u = new Uint8Array(32);
    const t = new Uint8Array(32);
    const saltBlock = new Uint8Array(saltBytes.length + 4);
    saltBlock.set(saltBytes, 0);

    for (let blockIdx = 1; blockIdx <= numBlocks; blockIdx++) {
      saltBlock[saltBytes.length] = (blockIdx >>> 24) & 0xff;
      saltBlock[saltBytes.length + 1] = (blockIdx >>> 16) & 0xff;
      saltBlock[saltBytes.length + 2] = (blockIdx >>> 8) & 0xff;
      saltBlock[saltBytes.length + 3] = blockIdx & 0xff;
      hmac(saltBlock, u);
      t.set(u);
      for (let iter = 1; iter < iterations; iter++) {
        hmac(u, u);
        for (let k = 0; k < 32; k++) t[k] ^= u[k];
      }
      dk.set(t, (blockIdx - 1) * 32);
    }
    return dk.slice(0, dkLenBytes);
  }

  let prngState = (Date.now() ^ 0x9e3779b9) >>> 0;
  function nextByte() {
    // xorshift32 mixed with Math.random for varied test randomness
    prngState ^= prngState << 13;
    prngState ^= prngState >>> 17;
    prngState ^= prngState << 5;
    return ((prngState >>> 0) ^ Math.floor(Math.random() * 256)) & 0xff;
  }

  globalThis.crypto = {
    getRandomValues(arr) {
      const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
      for (let i = 0; i < bytes.length; i++) bytes[i] = nextByte();
      return arr;
    },
    subtle: {
      async digest(algo, data) {
        const name = typeof algo === 'string' ? algo : algo?.name;
        if (String(name).toUpperCase() !== 'SHA-256') throw new Error(`Unsupported digest: ${name}`);
        return sha256Raw(toU8(data)).buffer;
      },
      async importKey(format, keyData, algo) {
        if (format !== 'raw') throw new Error(`Unsupported importKey format: ${format}`);
        return { algo, keyBytes: new Uint8Array(toU8(keyData)) };
      },
      async sign(algo, key, data) {
        const name = typeof algo === 'string' ? algo : algo?.name;
        if (String(name).toUpperCase() !== 'HMAC') throw new Error(`Unsupported sign: ${name}`);
        const hmac = makeHmacSha256(key.keyBytes);
        return hmac(toU8(data)).buffer;
      },
      async deriveBits(params, key, bitLen) {
        if (String(params?.name).toUpperCase() !== 'PBKDF2') throw new Error(`Unsupported KDF: ${params?.name}`);
        const dk = pbkdf2Sha256(key.keyBytes, toU8(params.salt), params.iterations, bitLen / 8);
        return dk.buffer;
      },
    },
  };
}

// ============================================================================
// 2. Assertion harness
// ============================================================================

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (!cond) {
    failed++;
    console.error(`FAIL: ${msg}`);
    throw new Error(`Assertion failed: ${msg}`);
  }
  passed++;
}

function assertEq(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failed++;
    console.error(`FAIL: ${msg} (expected ${e}, got ${a})`);
    throw new Error(`Assertion failed: ${msg} (expected ${e}, got ${a})`);
  }
  passed++;
}

// ============================================================================
// 3. Dynamic import of ALL worker modules & unit test suite
// ============================================================================

async function main() {
  const [
    utilMod,
    cryptoMod,
    rateLimitMod,
    billingMod,
    authMod,
    classesMod,
    assignmentsMod,
    submissionsMod,
    cronMod,
    indexMod,
  ] = await Promise.all([
    import('../tools/hw-worker/src/util.js'),
    import('../tools/hw-worker/src/crypto.js'),
    import('../tools/hw-worker/src/rate-limit.js'),
    import('../tools/hw-worker/src/billing.js'),
    import('../tools/hw-worker/src/auth.js'),
    import('../tools/hw-worker/src/classes.js'),
    import('../tools/hw-worker/src/assignments.js'),
    import('../tools/hw-worker/src/submissions.js'),
    import('../tools/hw-worker/src/cron.js'),
    import('../tools/hw-worker/src/index.js'),
  ]);

  // --- Module & Router export verification
  assert(typeof indexMod.default?.fetch === 'function', 'index.js default.fetch is a function');
  assert(typeof indexMod.default?.scheduled === 'function', 'index.js default.scheduled is a function');
  assert(typeof rateLimitMod.checkRateLimit === 'function', 'rate-limit.js exports checkRateLimit');
  assert(typeof authMod.requireTeacher === 'function', 'auth.js exports requireTeacher');
  assert(typeof authMod.requireStudent === 'function', 'auth.js exports requireStudent');
  assert(typeof classesMod.handleListClasses === 'function', 'classes.js exports handleListClasses');
  assert(typeof assignmentsMod.stripTrueSightReadExcerpt === 'function', 'assignments.js exports stripTrueSightReadExcerpt');
  assert(typeof submissionsMod.validateAndRecomputeSubmission === 'function', 'submissions.js exports validateAndRecomputeSubmission');
  assert(typeof cronMod.runDailyCleanup === 'function', 'cron.js exports runDailyCleanup');

  // --- Router smoke test: GET /api/health, OPTIONS, GET /privacy
  {
    const healthRes = await indexMod.default.fetch(
      new Request('https://hw.example.com/api/health', { method: 'GET' }),
      { DEV_MODE: 'true', APP_ORIGINS: '*' },
      {}
    );
    assertEq(healthRes.status, 200, 'GET /api/health returns 200');
    const healthBody = await healthRes.json();
    assertEq(healthBody.ok, true, 'health ok=true');
    assertEq(healthBody.service, 'rehearsal-hw', 'health service name');
    assertEq(healthBody.devMode, true, 'health devMode=true');
    assertEq(healthBody.googleSignInEnabled, false, 'health googleSignInEnabled=false when unset');
    assertEq(healthBody.billingEnabled, false, 'health billingEnabled=false when unset');

    const capRes = await indexMod.default.fetch(
      new Request('https://hw.example.com/api/health', { method: 'GET' }),
      { GOOGLE_CLIENT_ID: 'gid.apps.googleusercontent.com', STRIPE_SECRET_KEY: 'sk_test_1', STRIPE_PRICE_ID_MONTHLY: 'price_1' },
      {}
    );
    const capBody = await capRes.json();
    assertEq(capBody.googleSignInEnabled, true, 'health googleSignInEnabled=true when configured');
    assertEq(capBody.billingEnabled, true, 'health billingEnabled=true when configured');

    const optRes = await indexMod.default.fetch(
      new Request('https://hw.example.com/api/classes', {
        method: 'OPTIONS',
        headers: { origin: 'https://loganshippee.github.io' },
      }),
      { APP_ORIGINS: 'https://loganshippee.github.io' },
      {}
    );
    assertEq(optRes.status, 204, 'OPTIONS returns 204');
    assertEq(optRes.headers.get('access-control-allow-origin'), 'https://loganshippee.github.io', 'CORS allows configured origin');

    const corsEnv = { APP_ORIGINS: 'https://loganshippee.github.io,http://localhost:*,http://127.0.0.1:*' };
    for (const okOrigin of ['https://loganshippee.github.io', 'http://localhost:54321', 'http://127.0.0.1:61234']) {
      const r = await indexMod.default.fetch(
        new Request('https://hw.example.com/api/classes', {
          method: 'OPTIONS',
          headers: { origin: okOrigin },
        }),
        corsEnv,
        {}
      );
      assertEq(r.headers.get('access-control-allow-origin'), okOrigin, `CORS allows ${okOrigin}`);
    }
    for (const badOrigin of ['http://localhost.evil.com', 'https://evil.example']) {
      const r = await indexMod.default.fetch(
        new Request('https://hw.example.com/api/classes', {
          method: 'OPTIONS',
          headers: { origin: badOrigin },
        }),
        corsEnv,
        {}
      );
      assertEq(r.headers.get('access-control-allow-origin'), 'https://loganshippee.github.io', `CORS rejects ${badOrigin}`);
    }

    const privRes = await indexMod.default.fetch(
      new Request('https://hw.example.com/privacy', { method: 'GET' }),
      { PRIVACY_URL: 'https://loganshippee.github.io/Rehearsal/privacy.html' },
      {}
    );
    assertEq(privRes.status, 302, 'GET /privacy returns 302');
    assertEq(privRes.headers.get('location'), 'https://loganshippee.github.io/Rehearsal/privacy.html', 'GET /privacy redirects to PRIVACY_URL');

    const privDefaultRes = await indexMod.default.fetch(
      new Request('https://hw.example.com/privacy', { method: 'GET' }),
      {},
      {}
    );
    assertEq(privDefaultRes.status, 302, 'GET /privacy default returns 302');
    assertEq(privDefaultRes.headers.get('location'), 'https://loganshippee.github.io/rehearsal/privacy.html', 'GET /privacy defaults to lowercase /rehearsal/privacy.html');
  }

  // --- SHA-256 & HMAC-SHA256 RFC vector sanity check (verifies polyfill accuracy)
  {
    const shaAbc = await cryptoMod.sha256Hex('abc');
    assertEq(
      shaAbc,
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      'SHA-256("abc") matches FIPS 180-4 test vector'
    );
    const hmacVec = await cryptoMod.hmacSha256Hex('key', 'The quick brown fox jumps over the lazy dog');
    assertEq(
      hmacVec,
      'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8',
      'HMAC-SHA256 matches RFC test vector'
    );
  }

  // --- generateReadableCode: never emits 0, O, 1, I
  {
    for (let i = 0; i < 200; i++) {
      const code = cryptoMod.generateReadableCode(6);
      assert(/^[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}$/.test(code), `generateReadableCode format & alphabet (${code})`);
      assert(!/[0O1I]/.test(code), `generateReadableCode excludes 0/O/1/I (${code})`);
    }
  }

  // --- hashStudentCode & verifyStudentCode (PBKDF2-SHA256 + 16-byte random salt)
  {
    const code = cryptoMod.generateReadableCode(6);
    const { hash, salt } = await cryptoMod.hashStudentCode(code);
    assertEq(salt.length, 32, 'hashStudentCode generates 16-byte (32-hex) salt');
    assertEq(hash.length, 64, 'hashStudentCode generates 256-bit (64-hex) hash');

    const okExact = await cryptoMod.verifyStudentCode(code, salt, hash);
    assertEq(okExact, true, 'verifyStudentCode accepts exact code');

    const okNorm = await cryptoMod.verifyStudentCode(code.toLowerCase().replace('-', ''), salt, hash);
    assertEq(okNorm, true, 'verifyStudentCode normalizes case & hyphen');

    const badCode = await cryptoMod.verifyStudentCode('ZZZ-999' === code ? 'AAA-222' : 'ZZZ-999', salt, hash);
    assertEq(badCode, false, 'verifyStudentCode rejects wrong code');

    const second = await cryptoMod.hashStudentCode(code);
    assert(second.salt !== salt, 'hashStudentCode uses fresh random salt each time');
    assert(second.hash !== hash, 'hashStudentCode produces distinct hash with distinct salt');
  }

  // --- verifyStripeSignature (valid, tampered body, tampered sig, expired)
  {
    const secret = 'whsec_test_unit_secret';
    const rawBody = JSON.stringify({ type: 'invoice.paid', data: { object: { customer: 'cus_123' } } });
    const now = 1_700_000_000_000;
    const ts = Math.floor(now / 1000);
    const validSigHex = await cryptoMod.hmacSha256Hex(secret, `${ts}.${rawBody}`);
    const sigHeader = `t=${ts},v1=${validSigHex}`;

    assertEq(
      await cryptoMod.verifyStripeSignature(rawBody, sigHeader, secret, now),
      true,
      'verifyStripeSignature accepts valid signature'
    );
    assertEq(
      await cryptoMod.verifyStripeSignature(rawBody + ' ', sigHeader, secret, now),
      false,
      'verifyStripeSignature rejects tampered body'
    );
    assertEq(
      await cryptoMod.verifyStripeSignature(rawBody, `t=${ts},v1=${'0'.repeat(64)}`, secret, now),
      false,
      'verifyStripeSignature rejects tampered signature'
    );
    const oldTs = ts - 400; // > 300s default tolerance
    const oldSigHex = await cryptoMod.hmacSha256Hex(secret, `${oldTs}.${rawBody}`);
    assertEq(
      await cryptoMod.verifyStripeSignature(rawBody, `t=${oldTs},v1=${oldSigHex}`, secret, now),
      false,
      'verifyStripeSignature rejects expired timestamp'
    );
  }

  // --- computePlanState (all 6 states + grace/trial expiry)
  {
    const DAY = utilMod.DAY_MS;
    const now = 1_700_000_000_000;

    // 1. trialing (active)
    const sTrial = billingMod.computePlanState({ plan_status: 'trialing', trial_ends_at: now + 10 * DAY }, now);
    assertEq(sTrial.status, 'trialing', 'plan trialing active status');
    assertEq(sTrial.canWrite, true, 'plan trialing active canWrite');
    assertEq(sTrial.readOnly, false, 'plan trialing active readOnly=false');

    // 1b. trialing (expired -> expired read-only)
    const sTrialExp = billingMod.computePlanState({ plan_status: 'trialing', trial_ends_at: now - 1000 }, now);
    assertEq(sTrialExp.status, 'expired', 'plan expired trial transitions to expired');
    assertEq(sTrialExp.canWrite, false, 'plan expired trial canWrite=false');
    assertEq(sTrialExp.readOnly, true, 'plan expired trial readOnly=true');

    // 1c. sync-only account: trial_ends_at = 0 means "not started" (read-only for homework, flagged)
    const sNotStarted = billingMod.computePlanState({ plan_status: 'trialing', trial_ends_at: 0 }, now);
    assertEq(sNotStarted.canWrite, false, 'sync-only account has no homework write access yet');
    assertEq(sNotStarted.trialNotStarted, true, 'sync-only account flagged trialNotStarted');

    // 1d. teacher_data handlers: conflict on stale baseRev, validation, blob stripping
    {
      const tdMod = await import('../tools/hw-worker/src/teacherdata.js');
      assert(typeof tdMod.handleGetTeacherData === 'function', 'teacherdata.js exports handleGetTeacherData');
      assert(typeof tdMod.handlePutTeacherData === 'function', 'teacherdata.js exports handlePutTeacherData');
      assert(typeof tdMod.handleStartTrial === 'function', 'teacherdata.js exports handleStartTrial');
      let store = null; // {data, rev}
      const db = {
        prepare(sql) {
          const q = sql.replace(/\s+/g, ' ').trim();
          let p = [];
          const st = {
            bind(...a) { p = a; return st; },
            async first() {
              if (!store) return null;
              return { data: store.data, rev: store.rev, updated_at: 1 };
            },
            async run() {
              if (q.startsWith('INSERT INTO teacher_data')) {
                if (store) return { meta: { changes: 0 } };
                store = { data: p[1], rev: 1 }; return { meta: { changes: 1 } };
              }
              if (q.startsWith('UPDATE teacher_data')) {
                if (!store || store.rev !== p[3]) return { meta: { changes: 0 } };
                store = { data: p[0], rev: store.rev + 1 }; return { meta: { changes: 1 } };
              }
              return { meta: { changes: 0 } };
            },
          };
          return st;
        },
      };
      const env = { DB: db };
      const auth = { teacher: { id: 'tch_x' } };
      const put = (body) => tdMod.handlePutTeacherData(
        new Request('http://x/api/teacher/data', { method: 'PUT', body: JSON.stringify(body) }), env, auth);
      const r1 = await put({ data: { classes: [{ name: 'A', blob: 'zzz' }], settings: { big: 'data:image/png;base64,' + 'A'.repeat(3000) } }, baseRev: 0 });
      assertEq(r1.status, 200, 'teacher data first save 200');
      assertEq((await r1.json()).rev, 1, 'teacher data first save rev=1');
      assert(!store.data.includes('zzz') && !store.data.includes('AAAA'), 'teacher data strips blob-like content');
      const r2 = await put({ data: { classes: [] }, baseRev: 0 });
      assertEq(r2.status, 409, 'teacher data stale baseRev -> 409');
      const c409 = await r2.json();
      assertEq(c409.rev, 1, 'teacher data conflict returns current rev');
      assertEq(typeof c409.updatedAt, 'number', 'teacher data conflict returns numeric updatedAt');
      assert(c409.updatedAt > 0, 'teacher data conflict returns positive updatedAt');
      const r3 = await put({ data: { classes: [] }, baseRev: 1 });
      assertEq((await r3.json()).rev, 2, 'teacher data matching baseRev -> rev 2');
      assertEq((await put({ data: { nope: 1 }, baseRev: 2 })).status, 400, 'teacher data rejects non-Rehearsal data');
      assertEq((await put({ data: [], baseRev: 2 })).status, 400, 'teacher data rejects non-object');
      const g = await tdMod.handleGetTeacherData(new Request('http://x/api/teacher/data'), env, auth);
      assertEq((await g.json()).rev, 2, 'teacher data GET returns current rev');
    }

    // 2. active
    const sActive = billingMod.computePlanState({ plan_status: 'active', plan_ends_at: now + 30 * DAY }, now);
    assertEq(sActive.status, 'active', 'plan active status');
    assertEq(sActive.canWrite, true, 'plan active canWrite=true');

    // 3. po_active (active & expired)
    const sPo = billingMod.computePlanState({ plan_status: 'po_active', plan_ends_at: now + 200 * DAY, po_reference: 'PO-1' }, now);
    assertEq(sPo.status, 'po_active', 'plan po_active status');
    assertEq(sPo.canWrite, true, 'plan po_active canWrite=true');
    const sPoExp = billingMod.computePlanState({ plan_status: 'po_active', plan_ends_at: now - 1000 }, now);
    assertEq(sPoExp.status, 'expired', 'plan expired PO transitions to expired');
    assertEq(sPoExp.canWrite, false, 'plan expired PO canWrite=false');

    // 4. past_due (in 7-day grace & grace expired)
    const sGrace = billingMod.computePlanState({ plan_status: 'past_due', grace_ends_at: now + 3 * DAY }, now);
    assertEq(sGrace.status, 'past_due', 'plan past_due in grace status');
    assertEq(sGrace.canWrite, true, 'plan past_due in grace canWrite=true');
    assertEq(sGrace.inGrace, true, 'plan past_due in grace inGrace=true');

    const sGraceExp = billingMod.computePlanState({ plan_status: 'past_due', grace_ends_at: now - 1000 }, now);
    assertEq(sGraceExp.status, 'expired', 'plan past_due expired grace -> expired');
    assertEq(sGraceExp.canWrite, false, 'plan past_due expired grace canWrite=false');
    assertEq(sGraceExp.readOnly, true, 'plan past_due expired grace readOnly=true');

    // 5. canceled
    const sCanceled = billingMod.computePlanState({ plan_status: 'canceled' }, now);
    assertEq(sCanceled.status, 'canceled', 'plan canceled status');
    assertEq(sCanceled.canWrite, false, 'plan canceled canWrite=false');
    assertEq(sCanceled.readOnly, true, 'plan canceled readOnly=true');

    // 6. expired
    const sExpired = billingMod.computePlanState({ plan_status: 'expired' }, now);
    assertEq(sExpired.status, 'expired', 'plan expired status');
    assertEq(sExpired.canWrite, false, 'plan expired canWrite=false');
    assertEq(sExpired.readOnly, true, 'plan expired readOnly=true');
  }

  // --- validateAndRecomputeSubmission (recomputation + all integrity flags)
  {
    const { validateAndRecomputeSubmission } = submissionsMod;
    const now = 1_700_000_000_000;

    // 1. Pitch + rhythm exact formula:
    // 4 notes: ok, ok, timing (pitch ok), pitch (wrong pitch, ok rhythm)
    // rOk = 3 (ok, ok, pitch), rHalf = 1 (timing) => (3 + 0.5)/4 = 87.5 -> 88
    // pOk = 3 (ok, ok, timing+pitch ok) => 3/4 = 75
    // overall = round((88 + 75)/2) = round(81.5) = 82
    const pr = validateAndRecomputeSubmission({
      assignment: { type: 'sight', mode: 'practice' },
      config: { mode: 'melodic' },
      payload: {
        durationSec: 12,
        expectedSec: 12,
        results: {
          inputMode: 'mic',
          rmsPeak: 0.12,
          notes: [
            { status: 'ok' },
            { status: 'ok' },
            { status: 'timing', pitch: 'ok' },
            { status: 'pitch' },
          ],
        },
      },
      audioBytes: 24000,
      attemptStart: null,
      submittedAt: now,
    });
    assertEq(pr.ok, true, 'pitch+rhythm valid submission ok=true');
    assertEq(pr.rhythmPct, 88, 'pitch+rhythm rhythmPct exact');
    assertEq(pr.pitchPct, 75, 'pitch+rhythm pitchPct exact');
    assertEq(pr.overallPct, 82, 'pitch+rhythm overallPct exact');
    assertEq(pr.integrityFlags.length, 0, 'clean submission has 0 integrityFlags');

    // 1b. "Score counts" weighting: 70% notes -> round(88*0.3 + 75*0.7) = round(78.9) = 79,
    // and a student page sending the same weighted score isn't flagged.
    const weighted = validateAndRecomputeSubmission({
      assignment: { type: 'sight', mode: 'practice' },
      config: { mode: 'melodic', pitchWeight: 70 },
      payload: {
        durationSec: 12, expectedSec: 12, claimedOverallPct: 79,
        results: { inputMode: 'mic', rmsPeak: 0.12, notes: [{ status: 'ok' }, { status: 'ok' }, { status: 'timing', pitch: 'ok' }, { status: 'pitch' }] },
      },
      audioBytes: 24000, attemptStart: null, submittedAt: now,
    });
    assertEq(weighted.overallPct, 79, 'pitchWeight 70 weights the overall toward pitch');
    assertEq(weighted.integrityFlags.includes('score_mismatch'), false, 'a matching weighted claim is not flagged');
    const sw = assignmentsMod.sanitizeAssignmentConfig('sight', 'practice', { pitchWeight: '130' });
    assertEq(sw.config.pitchWeight, 100, 'sanitize clamps pitchWeight to 0-100');
    assertEq('pitchWeight' in assignmentsMod.sanitizeAssignmentConfig('sight', 'practice', {}).config, false, 'no pitchWeight stays unset (50/50)');

    // 2. Rhythm-only recomputation (pitchPct === null, overallPct === rhythmPct)
    const ro = validateAndRecomputeSubmission({
      assignment: { type: 'sight', mode: 'practice' },
      config: { mode: 'rhythm' },
      payload: {
        durationSec: 10,
        expectedSec: 10,
        results: {
          inputMode: 'tap',
          notes: [
            { status: 'ok' },
            { status: 'timing' },
            { status: 'missed' },
            { status: 'ok' },
          ],
        },
      },
      audioBytes: 0,
      attemptStart: null,
      submittedAt: now,
    });
    // rOk = 2, rHalf = 1 => (2.5 / 4) * 100 = 62.5 -> 63
    assertEq(ro.ok, true, 'rhythm-only valid submission ok=true');
    assertEq(ro.rhythmPct, 63, 'rhythm-only rhythmPct exact');
    assertEq(ro.pitchPct, null, 'rhythm-only pitchPct is null');
    assertEq(ro.overallPct, 63, 'rhythm-only overallPct equals rhythmPct');
    assertEq(ro.integrityFlags.length, 0, 'rhythm tap with 0 audioBytes has no missing_audio flag');

    // 2b. The details the teacher's review needs to draw the grade card's marks are kept (and checked)
    const rv = validateAndRecomputeSubmission({
      assignment: { type: 'score', mode: 'practice' },
      config: { gradeMode: 'mic' },
      payload: {
        durationSec: 8, expectedSec: 8,
        results: {
          inputMode: 'mic_pitch_rhythm', q: 0.7142857, lineIdx: 1, rangeLabel: 'm. 8–11', partName: 'Soprano', heard: 9,
          extraAt: [1.25, 'junk', 3],
          notes: [
            { status: 'ok', bar: 8, idx: 1, pitch: 'ok', written: 72, t: 0 },
            { status: 'pitch', bar: 8, idx: 2, pitch: 'wrong', sungAs: 'E♭5', cents: -180, written: 74.4, t: 1 },
            { status: 'pitch', bar: 8, idx: 3, pitch: 'octave', octave: -1, written: 300, sungAs: { bad: 1 } },
          ],
        },
      },
      audioBytes: 1000, attemptStart: null, submittedAt: now,
    });
    const rn = rv.sanitizedResults?.notes || [];
    assertEq(rv.ok, true, 'review details: submission ok');
    assertEq(rv.sanitizedResults.q, 0.71429, 'review details: q kept (rounded)');
    assertEq(rv.sanitizedResults.lineIdx, 1, 'review details: lineIdx kept');
    assertEq(rv.sanitizedResults.rangeLabel, 'm. 8–11', 'review details: rangeLabel kept');
    assertEq(rv.sanitizedResults.partName, 'Soprano', 'review details: partName kept');
    assertEq(JSON.stringify(rv.sanitizedResults.extraAt), '[1.25,3]', 'review details: extraAt keeps numbers only');
    assertEq(rn[1].sungAs, 'E♭5', 'review details: sungAs kept');
    assertEq(rn[1].written, 74, 'review details: written rounded');
    assertEq(rn[1].t, 1, 'review details: t kept');
    assertEq(rn[2].written, 127, 'review details: written clamped to MIDI range');
    assertEq(rn[2].octave, -1, 'review details: octave kept');
    assertEq(rn[2].sungAs, undefined, 'review details: non-text sungAs dropped');

    // 3. Tamper detection: score_mismatch, low_rms_high_score, duration_too_short, missing_audio
    const tamper = validateAndRecomputeSubmission({
      assignment: { type: 'sight', mode: 'practice' },
      config: { mode: 'melodic' },
      payload: {
        claimedOverallPct: 100,
        durationSec: 2,
        expectedSec: 12,
        results: {
          inputMode: 'mic',
          rmsPeak: 0.001,
          notes: [
            { status: 'ok' },
            { status: 'ok' },
            { status: 'wrong' },
            { status: 'missed' },
          ],
        },
      },
      audioBytes: 0,
      attemptStart: null,
      submittedAt: now,
    });
    assertEq(tamper.ok, true, 'tampered submission still accepted with server-recomputed score');
    assertEq(tamper.overallPct, 50, 'server stores recomputed 50% instead of claimed 100%');
    assert(tamper.integrityFlags.includes('score_mismatch'), 'flags score_mismatch');
    assert(tamper.integrityFlags.includes('low_rms_high_score'), 'flags low_rms_high_score');
    assert(tamper.integrityFlags.includes('duration_too_short'), 'flags duration_too_short');
    assert(tamper.integrityFlags.includes('missing_audio'), 'flags missing_audio');

    // 4. unexpected_input_mode (tap on pitch-expected assignment)
    const tapPitch = validateAndRecomputeSubmission({
      assignment: { type: 'score', mode: 'practice' },
      config: { gradeMode: 'mic' },
      payload: {
        durationSec: 10,
        expectedSec: 10,
        results: {
          inputMode: 'tap',
          notes: [{ status: 'ok' }, { status: 'ok' }],
        },
      },
      audioBytes: 0,
      attemptStart: null,
      submittedAt: now,
    });
    assert(tapPitch.integrityFlags.includes('unexpected_input_mode'), 'flags unexpected_input_mode');

    // 5. true_sight_read_no_start
    const noStart = validateAndRecomputeSubmission({
      assignment: { type: 'sight', mode: 'true_sight_read' },
      config: { mode: 'melodic' },
      payload: {
        durationSec: 12,
        expectedSec: 12,
        results: { inputMode: 'mic', rmsPeak: 0.1, notes: [{ status: 'ok' }] },
      },
      audioBytes: 5000,
      attemptStart: null,
      submittedAt: now,
    });
    assert(noStart.integrityFlags.includes('true_sight_read_no_start'), 'flags true_sight_read_no_start');

    // 6. true_sight_read_overtime
    const overtime = validateAndRecomputeSubmission({
      assignment: { type: 'sight', mode: 'true_sight_read' },
      config: { mode: 'melodic' },
      payload: {
        durationSec: 15,
        expectedSec: 15,
        results: { inputMode: 'mic', rmsPeak: 0.1, notes: [{ status: 'ok' }] },
      },
      audioBytes: 5000,
      attemptStart: { started_at: now - 300_000, study_seconds: 30, expected_sec: 15 },
      submittedAt: now,
    });
    assert(overtime.integrityFlags.includes('true_sight_read_overtime'), 'flags true_sight_read_overtime');

    // 7. audio-only assignment
    const audioMiss = validateAndRecomputeSubmission({
      assignment: { type: 'audio', mode: 'practice' },
      config: {},
      payload: { durationSec: 10 },
      audioBytes: 0,
      attemptStart: null,
      submittedAt: now,
    });
    assertEq(audioMiss.overallPct, null, 'audio assignment overallPct is null');
    assert(audioMiss.integrityFlags.includes('missing_audio'), 'audio assignment flags missing_audio');

    // 8. invalid note status rejected
    const badNote = validateAndRecomputeSubmission({
      assignment: { type: 'sight', mode: 'practice' },
      config: {},
      payload: { results: { notes: [{ status: 'hacked' }] } },
      audioBytes: 1000,
      attemptStart: null,
      submittedAt: now,
    });
    assertEq(badNote.ok, false, 'invalid note status returns ok=false');
  }

  // --- stripTrueSightReadExcerpt
  {
    const original = {
      studySeconds: 30,
      strictness: { rhythm: 50, pitch: 50 },
      ex: { notes: [{ midi: 60 }] },
      build: { kind: 'melodic', notes: [{ midi: 62 }] },
      srState: {
        mode: 'melodic',
        tempo: 88,
        ex: { notes: [{ midi: 64 }] },
        build: { kind: 'melodic', notes: [{ midi: 65 }] },
      },
    };
    const stripped = assignmentsMod.stripTrueSightReadExcerpt(original);
    assertEq(stripped.ex, undefined, 'stripTrueSightReadExcerpt removes top-level ex');
    assertEq(stripped.build.notes, undefined, 'stripTrueSightReadExcerpt removes build.notes');
    assertEq(stripped.srState.ex, undefined, 'stripTrueSightReadExcerpt removes srState.ex');
    assertEq(stripped.srState.build.notes, undefined, 'stripTrueSightReadExcerpt removes srState.build.notes');
    assertEq(stripped.studySeconds, 30, 'stripTrueSightReadExcerpt keeps studySeconds');
    assertEq(stripped.srState.tempo, 88, 'stripTrueSightReadExcerpt keeps srState.tempo');
    // Verify original was not mutated
    assertEq(original.ex.notes[0].midi, 60, 'stripTrueSightReadExcerpt does not mutate original');
    assertEq(original.srState.ex.notes[0].midi, 64, 'stripTrueSightReadExcerpt does not mutate nested original');
  }

  // --- buildStudentAssignmentSummary expired unconsumed True Sight-Read starts
  {
    const now = Date.now();
    const row = {
      id: 'asgn_tsr',
      class_id: 'cls_1',
      title: 'TSR',
      instructions: '',
      type: 'sight',
      mode: 'true_sight_read',
      max_attempts: 1,
      grade_policy: 'best',
      due_at: null,
      published: 1,
      archived_at: null,
      score_r2_key: null,
      score_filename: null,
      created_at: now - 100000,
    };
    const expiredStart = {
      id: 'st_exp',
      assignment_id: 'asgn_tsr',
      attempt_num: 1,
      started_at: now - 500000,
      study_seconds: 15,
      expected_sec: 12,
      consumed_at: null,
    };
    const summary = assignmentsMod.buildStudentAssignmentSummary(row, [], [expiredStart], now);
    assertEq(summary.expiredStartsCount, 1, 'expired unconsumed TSR start counted');
    assertEq(summary.attemptsUsed, 1, 'attemptsUsed includes expired unconsumed TSR start');
    assertEq(summary.attemptsRemaining, 0, 'attemptsRemaining reflects expired unconsumed TSR start');
    assertEq(summary.activeStart, null, 'expired TSR start is not active');
  }

  // --- parseRangeHeader
  {
    assertEq(utilMod.parseRangeHeader(null, 1000), null, 'parseRangeHeader null returns null');
    assertEq(utilMod.parseRangeHeader('bytes=0-99', 1000), { start: 0, end: 99, length: 100 }, 'parseRangeHeader explicit range');
    assertEq(utilMod.parseRangeHeader('bytes=500-', 1000), { start: 500, end: 999, length: 500 }, 'parseRangeHeader open-ended range');
    assertEq(utilMod.parseRangeHeader('bytes=-250', 1000), { start: 750, end: 999, length: 250 }, 'parseRangeHeader suffix range');
    assertEq(utilMod.parseRangeHeader('bytes=0-5000', 1000), { start: 0, end: 999, length: 1000 }, 'parseRangeHeader clamps end to totalSize-1');
    assertEq(utilMod.parseRangeHeader('bytes=1200-1300', 1000).invalid, true, 'parseRangeHeader rejects out-of-bounds start');
    assertEq(utilMod.parseRangeHeader('bytes=500-100', 1000).invalid, true, 'parseRangeHeader rejects start > end');
    assertEq(utilMod.parseRangeHeader('items=0-5', 1000).invalid, true, 'parseRangeHeader rejects non-bytes unit');
  }

  // --- csvCell (RFC 4180 + formula-injection neutralization)
  {
    assertEq(utilMod.csvCell('Alex Rivera'), 'Alex Rivera', 'csvCell plain text');
    assertEq(utilMod.csvCell('Rivera, "Alex"'), '"Rivera, ""Alex"""', 'csvCell RFC 4180 comma & quote escaping');
    assertEq(utilMod.csvCell('=SUM(A1:A5)'), "'=SUM(A1:A5)", 'csvCell neutralizes leading =');
    assertEq(utilMod.csvCell('+cmd|calc'), "'+cmd|calc", 'csvCell neutralizes leading +');
    assertEq(utilMod.csvCell('-2+3'), "'-2+3", 'csvCell neutralizes leading -');
    assertEq(utilMod.csvCell('@SUM(A1)'), "'@SUM(A1)", 'csvCell neutralizes leading @');
    assertEq(utilMod.csvCell('@SUM(1,2)'), `"'@SUM(1,2)"`, 'csvCell neutralizes leading @ and quotes comma');
    assertEq(utilMod.csvCell('\t=1+1'), "'\t=1+1", 'csvCell neutralizes leading tab');
    assertEq(utilMod.csvCell('=1,2'), `"'=1,2"`, 'csvCell neutralizes formula and quotes comma');
  }

  // --- Teacher Assignment Preview Tokens (crypto + endpoints + isolation) & PREVIOUS_SESSION_PEPPERS fallback
  {
    const baseNow = Date.now();
    const prevEnvCrypto = { SESSION_PEPPER: 'new-pepper-v2', PREVIOUS_SESSION_PEPPERS: 'old-pepper-v1, older-v0' };

    // 1. Token sign / verify round-trip, tamper & expiry
    const tok = await cryptoMod.signPreviewToken(
      { assignmentId: 'asgn_1', teacherId: 'tch_a', expiresAt: baseNow + 60_000 },
      prevEnvCrypto
    );
    const okTok = await cryptoMod.verifyPreviewToken(tok, prevEnvCrypto, baseNow);
    assertEq(okTok.ok, true, 'verifyPreviewToken accepts fresh signed token');
    assertEq(okTok.assignmentId, 'asgn_1', 'verifyPreviewToken returns assignmentId');
    assertEq(okTok.teacherId, 'tch_a', 'verifyPreviewToken returns teacherId');

    const parts = tok.split('.');
    const badSig = parts[0] + '.' + (parts[1][0] === 'a' ? 'b' : 'a') + parts[1].slice(1);
    const badRes = await cryptoMod.verifyPreviewToken(badSig, prevEnvCrypto, baseNow);
    assertEq(badRes.ok, false, 'verifyPreviewToken rejects tampered token');
    assertEq(badRes.code, 'PREVIEW_INVALID', 'verifyPreviewToken tamper code is PREVIEW_INVALID');

    const expRes = await cryptoMod.verifyPreviewToken(tok, prevEnvCrypto, baseNow + 60_001);
    assertEq(expRes.ok, false, 'verifyPreviewToken rejects expired token');
    assertEq(expRes.code, 'PREVIEW_EXPIRED', 'verifyPreviewToken expired code is PREVIEW_EXPIRED');

    // 2. Mock D1 & R2 for full HTTP router tests of preview + pepper fallback
    const { hash: stuHash, salt: stuSalt } = await cryptoMod.hashStudentCode('H7P-9KM');
    const oldEnv = { SESSION_PEPPER: 'old-pepper-v1' };
    const oldLookup = await cryptoMod.studentCodeLookupKey('cls_a', 'H7P-9KM', oldEnv);
    const newLookup = await cryptoMod.studentCodeLookupKey('cls_a', 'H7P-9KM', { SESSION_PEPPER: 'new-pepper-v2' });

    const tokA = 'rt_teacher_a_tok';
    const tokB = 'rt_teacher_b_tok';
    const tokAHash = await cryptoMod.hashSessionToken(tokA, prevEnvCrypto);
    const tokBHash = await cryptoMod.hashSessionToken(tokB, prevEnvCrypto);

    const mockState = {
      teachers: [
        { id: 'tch_a', email: 'a@school.edu', name: 'Ms. Rivera', plan_status: 'trialing', trial_ends_at: baseNow + 10 * utilMod.DAY_MS },
        { id: 'tch_b', email: 'b@school.edu', name: 'Mr. Kim', plan_status: 'trialing', trial_ends_at: baseNow + 10 * utilMod.DAY_MS },
      ],
      teacher_sessions: [
        { id: 'ts_a', teacher_id: 'tch_a', token_hash: tokAHash, ephemeral: 0, expires_at: baseNow + 100_000, revoked_at: null, last_seen_at: baseNow },
        { id: 'ts_b', teacher_id: 'tch_b', token_hash: tokBHash, ephemeral: 0, expires_at: baseNow + 100_000, revoked_at: null, last_seen_at: baseNow },
      ],
      classes: [
        { id: 'cls_a', teacher_id: 'tch_a', name: 'Concert Choir', join_code: 'K7M-4P2', locked: 0, archived_at: null },
      ],
      students: [
        {
          id: 'stu_1',
          class_id: 'cls_a',
          display_name: 'Maya Lin',
          part: 'Soprano',
          code_lookup: oldLookup,
          code_hash: stuHash,
          code_salt: stuSalt,
          failed_code_attempts: 0,
          code_cooldown_until: null,
          code_hard_locked: 0,
          archived_at: null,
          updated_at: baseNow - 1000,
        },
      ],
      assignments: [
        {
          id: 'asgn_draft_tsr',
          class_id: 'cls_a',
          teacher_id: 'tch_a',
          title: 'Draft True Sight-Read',
          instructions: 'Study carefully.',
          type: 'sight',
          mode: 'true_sight_read',
          config_json: JSON.stringify({ studySeconds: 30, srState: { mode: 'solfege', ex: { solfege: { secret: true } } } }),
          score_r2_key: null,
          score_filename: null,
          score_bytes: 0,
          due_at: null,
          max_attempts: 1,
          grade_policy: 'best',
          published: 0,
          archived_at: null,
          created_at: baseNow - 5000,
          updated_at: baseNow - 5000,
        },
        {
          id: 'asgn_pub_score',
          class_id: 'cls_a',
          teacher_id: 'tch_a',
          title: 'Published Vocal Score',
          instructions: 'Sing soprano line.',
          type: 'score',
          mode: 'practice',
          config_json: JSON.stringify({ gradeMode: 'mic', spState: { tempo: 100 } }),
          score_r2_key: 'scores/tch_a/asgn_pub_score/piece.musicxml',
          score_filename: 'piece.musicxml',
          score_bytes: 41,
          due_at: null,
          max_attempts: null,
          grade_policy: 'best',
          published: 1,
          archived_at: null,
          created_at: baseNow - 4000,
          updated_at: baseNow - 4000,
        },
      ],
      attempt_starts: [],
      submissions: [],
      rate_limits: [],
      student_sessions: [],
    };

    const xmlBytes = new TextEncoder().encode('<score-partwise><work/></score-partwise>');
    const mockBucket = {
      async get(key) {
        if (key === 'scores/tch_a/asgn_pub_score/piece.musicxml') {
          return { body: xmlBytes, size: xmlBytes.byteLength };
        }
        return null;
      },
    };

    const mockDb = {
      prepare(sql) {
        const q = sql.replace(/\s+/g, ' ').trim();
        let params = [];
        const stmt = {
          bind(...args) { params = args; return stmt; },
          async first() {
            if (q.includes('FROM teacher_sessions s JOIN teachers t')) {
              const s = mockState.teacher_sessions.find(x => x.token_hash === params[0] && !x.revoked_at && x.expires_at > params[1]);
              if (!s) return null;
              const t = mockState.teachers.find(x => x.id === s.teacher_id);
              return t ? { ...t, session_id: s.id, ephemeral: s.ephemeral, expires_at: s.expires_at } : null;
            }
            if (q.startsWith('SELECT id, class_id, teacher_id FROM assignments WHERE id = ? AND teacher_id = ?')) {
              return mockState.assignments.find(a => a.id === params[0] && a.teacher_id === params[1]) || null;
            }
            if (q.includes('FROM assignments a JOIN classes c ON c.id = a.class_id JOIN teachers t ON t.id = a.teacher_id')) {
              const a = mockState.assignments.find(x => x.id === params[0] && x.teacher_id === params[1]);
              if (!a) return null;
              const c = mockState.classes.find(x => x.id === a.class_id);
              const t = mockState.teachers.find(x => x.id === a.teacher_id);
              return c && t ? { ...a, class_name: c.name, class_join_code: c.join_code, teacher_name: t.name } : null;
            }
            if (q.startsWith('SELECT * FROM assignments WHERE id = ? AND teacher_id = ?')) {
              return mockState.assignments.find(a => a.id === params[0] && a.teacher_id === params[1]) || null;
            }
            if (q.startsWith('SELECT * FROM classes WHERE join_code = ?')) {
              return mockState.classes.find(c => c.join_code === params[0] && !c.archived_at) || null;
            }
            if (q.startsWith('SELECT * FROM students WHERE class_id = ? AND code_lookup = ?')) {
              return mockState.students.find(s => s.class_id === params[0] && s.code_lookup === params[1] && !s.archived_at) || null;
            }
            if (q.includes('FROM rate_limits WHERE key = ?')) {
              return mockState.rate_limits.find(r => r.key === params[0]) || null;
            }
            return null;
          },
          async all() { return { results: [] }; },
          async run() {
            if (q.startsWith('UPDATE students SET code_lookup = ?, updated_at = ? WHERE id = ?')) {
              const s = mockState.students.find(x => x.id === params[2]);
              if (s) { s.code_lookup = params[0]; s.updated_at = params[1]; }
            } else if (q.startsWith('INSERT INTO student_sessions')) {
              mockState.student_sessions.push({ id: params[0], student_id: params[1] });
            } else if (q.startsWith('DELETE FROM rate_limits WHERE key = ?')) {
              mockState.rate_limits = mockState.rate_limits.filter(r => r.key !== params[0]);
            }
            return { meta: { changes: 1 } };
          },
        };
        return stmt;
      },
    };

    const handlerEnv = { ...prevEnvCrypto, DB: mockDb, BUCKET: mockBucket, APP_ORIGINS: '*' };

    // 2a. Owning teacher can create preview for Draft TSR & Published Score
    const prevDraftRes = await indexMod.default.fetch(
      new Request('https://hw.example.com/api/assignments/asgn_draft_tsr/preview', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokA}` },
      }),
      handlerEnv,
      {}
    );
    assertEq(prevDraftRes.status, 200, 'POST /api/assignments/:id/preview succeeds on Draft assignment');
    const prevDraftBody = await prevDraftRes.json();
    assert(typeof prevDraftBody.previewToken === 'string' && prevDraftBody.previewToken.includes('.'), 'previewToken returned');

    // 2b. Cross-teacher isolation
    const prevCrossRes = await indexMod.default.fetch(
      new Request('https://hw.example.com/api/assignments/asgn_draft_tsr/preview', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokB}` },
      }),
      handlerEnv,
      {}
    );
    assertEq(prevCrossRes.status, 404, 'Other teacher cannot generate preview for Teacher A assignment');

    // 2c. GET /api/preview/assignment returns full config (including secret ex) without student auth
    const getPrevRes = await indexMod.default.fetch(
      new Request(`https://hw.example.com/api/preview/assignment?token=${encodeURIComponent(prevDraftBody.previewToken)}`, {
        method: 'GET',
      }),
      handlerEnv,
      {}
    );
    assertEq(getPrevRes.status, 200, 'GET /api/preview/assignment returns 200 without student auth');
    const getPrevBody = await getPrevRes.json();
    assertEq(getPrevBody.preview, true, 'GET /api/preview/assignment sets preview=true');
    assertEq(getPrevBody.class.name, 'Concert Choir', 'GET /api/preview/assignment includes class name');
    assertEq(getPrevBody.assignment.config.srState.ex.solfege.secret, true, 'Preview keeps full TSR excerpt');
    assertEq(getPrevBody.assignment.excerptLocked, false, 'Preview excerptLocked=false');
    assertEq(mockState.attempt_starts.length, 0, 'Preview adds zero attempt_starts rows');
    assertEq(mockState.submissions.length, 0, 'Preview adds zero submissions rows');

    const badPrevRes = await indexMod.default.fetch(
      new Request('https://hw.example.com/api/preview/assignment?token=tampered.token', { method: 'GET' }),
      handlerEnv,
      {}
    );
    assertEq(badPrevRes.status, 401, 'GET /api/preview/assignment rejects invalid token with 401');

    // 2d. Score preview generation + download + invalid rejection
    const prevScoreRes = await indexMod.default.fetch(
      new Request('https://hw.example.com/api/assignments/asgn_pub_score/preview', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokA}` },
      }),
      handlerEnv,
      {}
    );
    assertEq(prevScoreRes.status, 200, 'POST preview for Score assignment returns 200');
    const prevScoreBody = await prevScoreRes.json();

    const dlScoreRes = await indexMod.default.fetch(
      new Request(`https://hw.example.com/api/preview/score?token=${encodeURIComponent(prevScoreBody.previewToken)}`, {
        method: 'GET',
      }),
      handlerEnv,
      {}
    );
    assertEq(dlScoreRes.status, 200, 'GET /api/preview/score returns 200');
    const dlXmlText = await dlScoreRes.text();
    assertEq(dlXmlText, '<score-partwise><work/></score-partwise>', 'GET /api/preview/score streams score XML');

    const badScoreRes = await indexMod.default.fetch(
      new Request('https://hw.example.com/api/preview/score?token=bad.tok', { method: 'GET' }),
      handlerEnv,
      {}
    );
    assertEq(badScoreRes.status, 401, 'GET /api/preview/score rejects invalid token with 401');

    // 3. PREVIOUS_SESSION_PEPPERS fallback & transparent reindex on student code login
    const stuLogin1 = await indexMod.default.fetch(
      new Request('https://hw.example.com/api/auth/student/code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.5' },
        body: JSON.stringify({ joinCode: 'K7M-4P2', studentCode: 'H7P-9KM' }),
      }),
      handlerEnv,
      {}
    );
    assertEq(stuLogin1.status, 200, 'Student code indexed under old pepper logs in via PREVIOUS_SESSION_PEPPERS');
    assertEq(mockState.students[0].code_lookup, newLookup, 'Student code_lookup auto-reindexes to new SESSION_PEPPER on login');

    // Second login with PREVIOUS_SESSION_PEPPERS cleared still works immediately
    const noFallbackEnv = { ...handlerEnv, PREVIOUS_SESSION_PEPPERS: '' };
    const stuLogin2 = await indexMod.default.fetch(
      new Request('https://hw.example.com/api/auth/student/code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.5' },
        body: JSON.stringify({ joinCode: 'K7M-4P2', studentCode: 'H7P-9KM' }),
      }),
      noFallbackEnv,
      {}
    );
    assertEq(stuLogin2.status, 200, 'Reindexed student code still logs in after PREVIOUS_SESSION_PEPPERS is removed');
  }

  // --- Practice tracks (free practice files shared with a whole class)
  {
    const baseNow = Date.now();
    const envCrypto = { SESSION_PEPPER: 'practice-test-pepper' };
    const tokA = 'pt_teacher_a';
    const tokB = 'pt_teacher_b';
    const tokRO = 'pt_teacher_ro';
    const tokS1 = 'pt_student_1'; // class cls_1
    const tokS2 = 'pt_student_2'; // class cls_2
    const hashes = {};
    for (const t of [tokA, tokB, tokRO, tokS1, tokS2]) hashes[t] = await cryptoMod.hashSessionToken(t, envCrypto);

    const ptState = {
      tracks: [],
      deletedKeys: [],
      putKeys: [],
      failInsert: false,
      deletedClasses: [],
    };
    const teachers = {
      tch_a: { id: 'tch_a', plan_status: 'trialing', trial_ends_at: baseNow + 10 * utilMod.DAY_MS },
      tch_b: { id: 'tch_b', plan_status: 'trialing', trial_ends_at: baseNow + 10 * utilMod.DAY_MS },
      tch_ro: { id: 'tch_ro', plan_status: 'trialing', trial_ends_at: baseNow - 90 * utilMod.DAY_MS },
    };
    const teacherSessions = [
      { hash: hashes[tokA], teacher_id: 'tch_a' },
      { hash: hashes[tokB], teacher_id: 'tch_b' },
      { hash: hashes[tokRO], teacher_id: 'tch_ro' },
    ];
    const studentSessions = [
      { hash: hashes[tokS1], class_id: 'cls_1' },
      { hash: hashes[tokS2], class_id: 'cls_2' },
    ];
    const classRows = [
      { id: 'cls_1', teacher_id: 'tch_a', archived_at: null },
      { id: 'cls_2', teacher_id: 'tch_b', archived_at: null },
      { id: 'cls_ro', teacher_id: 'tch_ro', archived_at: null },
    ];

    const db = {
      prepare(sql) {
        const q = sql.replace(/\s+/g, ' ').trim();
        let p = [];
        const stmt = {
          bind(...a) { p = a; return stmt; },
          async first() {
            if (q.includes('FROM teacher_sessions s JOIN teachers t')) {
              const s = teacherSessions.find(x => x.hash === p[0]);
              return s ? { ...teachers[s.teacher_id], session_id: 'ts', ephemeral: 0, expires_at: baseNow + 100_000 } : null;
            }
            if (q.includes('FROM student_sessions ss JOIN students st')) {
              const s = studentSessions.find(x => x.hash === p[0]);
              return s ? { session_id: 'ss', student_id: 'stu', class_id: s.class_id, student_archived: null, class_archived: null } : null;
            }
            if (q.startsWith('SELECT id FROM classes WHERE id = ? AND teacher_id = ?')) {
              return classRows.find(c => c.id === p[0] && c.teacher_id === p[1] && (!q.includes('archived_at IS NULL') || !c.archived_at)) || null;
            }
            if (q.startsWith('SELECT * FROM classes WHERE id = ? AND teacher_id = ?')) {
              return classRows.find(c => c.id === p[0] && c.teacher_id === p[1]) || null;
            }
            if (q.startsWith('SELECT COUNT(*) AS n FROM practice_tracks')) {
              return { n: ptState.tracks.filter(t => t.class_id === p[0] && !t.archived_at).length };
            }
            if (q.startsWith('SELECT p.* FROM practice_tracks p JOIN classes c')) {
              const t = ptState.tracks.find(x => x.id === p[0]);
              const c = t && classRows.find(x => x.id === t.class_id);
              return t && c && c.teacher_id === p[1] ? t : null;
            }
            if (q.startsWith('SELECT * FROM practice_tracks WHERE id = ? AND class_id = ?')) {
              return ptState.tracks.find(t => t.id === p[0] && t.class_id === p[1] && !t.archived_at) || null;
            }
            return null;
          },
          async all() {
            if (q.startsWith('SELECT * FROM practice_tracks WHERE class_id = ?')) {
              const incl = !q.includes('archived_at IS NULL');
              return { results: ptState.tracks.filter(t => t.class_id === p[0] && (incl || !t.archived_at)) };
            }
            if (q.startsWith('SELECT id, class_id, title')) {
              return { results: ptState.tracks.filter(t => t.class_id === p[0] && !t.archived_at) };
            }
            if (q.startsWith('SELECT score_r2_key FROM practice_tracks WHERE class_id = ?')) {
              return { results: ptState.tracks.filter(t => t.class_id === p[0]) };
            }
            return { results: [] };
          },
          async run() {
            if (q.startsWith('INSERT INTO practice_tracks')) {
              if (ptState.failInsert) throw new Error('D1 down');
              ptState.tracks.push({
                id: p[0], class_id: p[1], title: p[2], score_r2_key: p[3],
                score_filename: p[4], score_bytes: p[5], created_at: p[6], archived_at: null,
              });
            } else if (q.startsWith('UPDATE practice_tracks SET title = ?, archived_at = ? WHERE id = ?')) {
              const t = ptState.tracks.find(x => x.id === p[2]);
              if (t) { t.title = p[0]; t.archived_at = p[1]; }
            } else if (q.startsWith('DELETE FROM practice_tracks WHERE id = ?')) {
              ptState.tracks = ptState.tracks.filter(t => t.id !== p[0]);
            } else if (q.startsWith('DELETE FROM classes WHERE id = ?')) {
              ptState.deletedClasses.push(p[0]);
              ptState.tracks = ptState.tracks.filter(t => t.class_id !== p[0]);
            }
            return { meta: { changes: 1 } };
          },
        };
        return stmt;
      },
    };
    const stored = new Map();
    const bucket = {
      async put(key, bytes) { ptState.putKeys.push(key); stored.set(key, bytes); },
      async get(key) {
        const b = stored.get(key);
        return b ? { body: b, size: b.byteLength } : null;
      },
      async delete(key) { ptState.deletedKeys.push(key); stored.delete(key); },
    };
    const env = { ...envCrypto, DB: db, BUCKET: bucket, APP_ORIGINS: '*' };
    const call = (method, path, token, opts = {}) => {
      const headers = { ...(opts.headers || {}) };
      if (token) headers.Authorization = `Bearer ${token}`;
      const req = new Request(`https://hw.example.com${path}`, { method, headers, body: opts.body });
      if (opts.form) req.formData = async () => opts.form;
      return indexMod.default.fetch(req, env, {});
    };
    // Stand-in for a browser multipart upload (the test runtime has no FormData).
    const makeUpload = (name, bytes, title) => ({
      headers: { 'content-type': 'multipart/form-data; boundary=x' },
      form: {
        get(k) {
          if (k === 'title') return title ?? null;
          if (k === 'file') return { name, size: bytes.byteLength, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
          return null;
        },
      },
    });
    const zipBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);
    const xmlBytes = new TextEncoder().encode('<?xml version="1.0"?><score-partwise/>');

    // Upload: success + R2 key shape
    const up = await call('POST', '/api/classes/cls_1/practice-tracks', tokA, makeUpload('Ode to Joy.mxl', zipBytes, 'Ode to Joy'));
    assertEq(up.status, 201, 'Practice upload succeeds for the owning teacher');
    const upBody = await up.json();
    assertEq(upBody.track.title, 'Ode to Joy', 'Practice upload keeps the title');
    assertEq(upBody.track.scoreBytes, zipBytes.byteLength, 'Practice upload records size');
    assert(!('scoreR2Key' in upBody.track) && !('score_r2_key' in upBody.track), 'Practice track JSON never exposes the R2 key');
    assert(/^practice\/cls_1\/pt_[A-Za-z0-9_-]+\.mxl$/.test(ptState.putKeys[0]), 'Practice R2 key is practice/<class>/<id>.mxl');
    const trackId = upBody.track.id;

    // Upload: .musicxml uses .xml key, title falls back to the filename
    const upXml = await call('POST', '/api/classes/cls_1/practice-tracks', tokA, makeUpload('Scale.musicxml', xmlBytes, ''));
    assertEq(upXml.status, 201, 'Practice upload accepts .musicxml');
    assertEq((await upXml.json()).track.title, 'Scale', 'Practice title falls back to the file name');
    assert(/\.xml$/.test(ptState.putKeys[1]), 'Practice .musicxml is stored under a .xml key');

    // Upload rejections
    const mscz = await call('POST', '/api/classes/cls_1/practice-tracks', tokA, makeUpload('song.mscz', zipBytes, 'x'));
    assertEq(mscz.status, 415, 'Practice upload rejects .mscz with 415');
    assert((await mscz.json()).error.includes('MusicXML'), 'Practice .mscz message tells the teacher to export MusicXML');
    const big = await call('POST', '/api/classes/cls_1/practice-tracks', tokA, makeUpload('big.mxl', new Uint8Array(utilMod.MAX_SCORE_BYTES + 1), 'x'));
    assertEq(big.status, 413, 'Practice upload rejects files over 10 MB with 413');
    const fake = await call('POST', '/api/classes/cls_1/practice-tracks', tokA, makeUpload('fake.mxl', new Uint8Array([1, 2, 3, 4, 5]), 'x'));
    assertEq(fake.status, 415, 'Practice upload rejects a fake .mxl (no ZIP header)');
    const empty = await call('POST', '/api/classes/cls_1/practice-tracks', tokA, makeUpload('e.mxl', new Uint8Array(0), 'x'));
    assertEq(empty.status, 400, 'Practice upload rejects an empty file');
    assertEq(ptState.tracks.length, 2, 'Rejected practice uploads store nothing');

    // Ownership and plan
    const wrongT = await call('POST', '/api/classes/cls_1/practice-tracks', tokB, makeUpload('a.mxl', zipBytes, 'x'));
    assertEq(wrongT.status, 404, 'Another teacher cannot upload to this class (404)');
    const roUp = await call('POST', '/api/classes/cls_ro/practice-tracks', tokRO, makeUpload('a.mxl', zipBytes, 'x'));
    assertEq(roUp.status, 402, 'Read-only plan cannot upload practice tracks (402)');
    ptState.tracks.push({ id: 'pt_ro1', class_id: 'cls_ro', title: 'RO', score_r2_key: 'practice/cls_ro/pt_ro1.mxl', score_filename: 'ro.mxl', score_bytes: 1, created_at: 1, archived_at: null });
    const roPatch2 = await call('PATCH', '/api/practice-tracks/pt_ro1', tokRO, { body: JSON.stringify({ title: 'x' }), headers: { 'content-type': 'application/json' } });
    assertEq(roPatch2.status, 402, 'Read-only plan cannot rename a practice track (402)');
    const roDel = await call('DELETE', '/api/practice-tracks/pt_ro1', tokRO);
    assertEq(roDel.status, 200, 'Read-only plan can still delete a practice track');
    assert(ptState.deletedKeys.includes('practice/cls_ro/pt_ro1.mxl'), 'Deleting a practice track removes its R2 file');

    // Teacher list + rename + archive
    const listA = await call('GET', '/api/classes/cls_1/practice-tracks', tokA);
    assertEq((await listA.json()).tracks.length, 2, 'Teacher lists their class practice tracks');
    const listB = await call('GET', '/api/classes/cls_1/practice-tracks', tokB);
    assertEq(listB.status, 404, 'Other teacher cannot list this class practice tracks');
    const ren = await call('PATCH', `/api/practice-tracks/${trackId}`, tokA, { body: JSON.stringify({ title: 'Renamed' }), headers: { 'content-type': 'application/json' } });
    assertEq((await ren.json()).track.title, 'Renamed', 'Teacher can rename a practice track');
    const otherPatch = await call('PATCH', `/api/practice-tracks/${trackId}`, tokB, { body: JSON.stringify({ title: 'Hijack' }), headers: { 'content-type': 'application/json' } });
    assertEq(otherPatch.status, 404, 'Other teacher cannot rename this track (404)');

    // Students: only own class, archived hidden, file route 404 for other class
    const s1 = await call('GET', '/api/student/practice-tracks', tokS1);
    assertEq((await s1.json()).tracks.length, 2, 'Student sees their own class practice tracks');
    const s2 = await call('GET', '/api/student/practice-tracks', tokS2);
    assertEq((await s2.json()).tracks.length, 0, 'Student of another class sees none');
    const noAuth = await call('GET', '/api/student/practice-tracks', null);
    assertEq(noAuth.status, 401, 'Practice list needs a student sign-in');
    const dl1 = await call('GET', `/api/practice-tracks/${trackId}/score`, tokS1);
    assertEq(dl1.status, 200, 'Student can download their class practice track');
    const dl2 = await call('GET', `/api/practice-tracks/${trackId}/score`, tokS2);
    assertEq(dl2.status, 404, 'Student of another class gets 404 on the practice file');
    const dlT = await call('GET', `/api/practice-tracks/${trackId}/score`, tokA);
    assertEq(dlT.status, 200, 'Owning teacher can download the practice file');
    const dlTB = await call('GET', `/api/practice-tracks/${trackId}/score`, tokB);
    assertEq(dlTB.status, 404, 'Other teacher gets 404 on the practice file');
    const dlNone = await call('GET', `/api/practice-tracks/${trackId}/score`, null);
    assertEq(dlNone.status, 401, 'Practice file needs a sign-in');

    const arch = await call('PATCH', `/api/practice-tracks/${trackId}`, tokA, { body: JSON.stringify({ archived: true }), headers: { 'content-type': 'application/json' } });
    assertEq(arch.status, 200, 'Teacher can archive a practice track');
    const s1b = await call('GET', '/api/student/practice-tracks', tokS1);
    assertEq((await s1b.json()).tracks.length, 1, 'Archived practice track is hidden from students');
    const dlArch = await call('GET', `/api/practice-tracks/${trackId}/score`, tokS1);
    assertEq(dlArch.status, 404, 'Student cannot download an archived practice track');
    const listArch = await call('GET', '/api/classes/cls_1/practice-tracks?includeArchived=1', tokA);
    assertEq((await listArch.json()).tracks.length, 2, 'Teacher can list archived practice tracks too');

    // Per-class cap
    for (let i = ptState.tracks.filter(t => t.class_id === 'cls_1' && !t.archived_at).length; i < 40; i++) {
      ptState.tracks.push({ id: `pt_fill${i}`, class_id: 'cls_1', title: 'f', score_r2_key: `practice/cls_1/pt_fill${i}.mxl`, score_filename: 'f.mxl', score_bytes: 1, created_at: 1, archived_at: null });
    }
    const capped = await call('POST', '/api/classes/cls_1/practice-tracks', tokA, makeUpload('more.mxl', zipBytes, 'More'));
    assertEq(capped.status, 409, 'Practice upload past the per-class limit returns 409');

    // Failed INSERT removes the just-written R2 file
    ptState.tracks = ptState.tracks.filter(t => !t.id.startsWith('pt_fill'));
    ptState.failInsert = true;
    const putsBefore = ptState.putKeys.length;
    const boom = await call('POST', '/api/classes/cls_1/practice-tracks', tokA, makeUpload('boom.mxl', zipBytes, 'Boom'));
    ptState.failInsert = false;
    assertEq(boom.status, 500, 'A failed practice INSERT returns a server error');
    assert(ptState.deletedKeys.includes(ptState.putKeys[putsBefore]), 'A failed practice INSERT deletes the orphaned R2 file');

    // Deleting a class removes the practice R2 files
    const keysBefore = ptState.tracks.filter(t => t.class_id === 'cls_1').map(t => t.score_r2_key);
    const delClass = await call('DELETE', '/api/classes/cls_1', tokA);
    assertEq(delClass.status, 200, 'Teacher can delete a class that has practice tracks');
    assert(keysBefore.length > 0 && keysBefore.every(k => ptState.deletedKeys.includes(k)), 'Deleting a class deletes its practice R2 files');

    // Delete by the owner
    const delOther = await call('DELETE', '/api/practice-tracks/pt_nope', tokA);
    assertEq(delOther.status, 404, 'Deleting an unknown practice track returns 404');
  }

  // --- Guest practice: Class Code only (signed tokens, weekly device cap, new code ends tokens)
  {
    const guestMod = await import('../tools/hw-worker/src/guest.js');
    const cls = { id: 'cls_g', teacher_id: 'tch_g', name: 'Choir', join_code: 'ABC-DEF', archived_at: null, guest_seat_cap: 2 };
    const devices = new Map();   // device_hash -> last_seen_at
    const rates = new Map();
    const tracks = [{ id: 'pt_g1', class_id: 'cls_g', title: 'Warmup', score_r2_key: 'practice/cls_g/pt_g1.xml', score_filename: 'w.musicxml', score_bytes: 10, created_at: 1, archived_at: null }];
    const db = {
      prepare(sql) {
        const q = sql.replace(/\s+/g, ' ').trim();
        let p = [];
        const stmt = {
          bind(...a) { p = a; return stmt; },
          async first() {
            if (q.startsWith('SELECT * FROM classes WHERE join_code = ?')) return p[0] === cls.join_code && !cls.archived_at ? { ...cls } : null;
            if (q.startsWith('SELECT * FROM classes WHERE id = ?')) return p[0] === cls.id && !cls.archived_at ? { ...cls } : null;
            if (q.startsWith('SELECT name FROM teachers')) return { name: 'Ms. G' };
            if (q.startsWith('SELECT last_seen_at FROM guest_devices')) return devices.has(p[1]) ? { last_seen_at: devices.get(p[1]) } : null;
            if (q.startsWith('SELECT COUNT(*) AS n FROM guest_devices')) return { n: [...devices.values()].filter(t => t > p[1]).length };
            if (q.includes('FROM rate_limits WHERE key = ?')) return rates.get(p[0]) || null;
            if (q.startsWith('SELECT * FROM practice_tracks WHERE id = ? AND class_id = ?')) return tracks.find(t => t.id === p[0] && t.class_id === p[1]) || null;
            if (q.includes('FROM teacher_sessions') || q.includes('FROM student_sessions')) return null;
            throw new Error('unexpected first(): ' + q);
          },
          async all() {
            if (q.includes('FROM practice_tracks WHERE class_id = ?')) return { results: tracks.filter(t => t.class_id === p[0]) };
            throw new Error('unexpected all(): ' + q);
          },
          async run() {
            if (q.startsWith('INSERT INTO guest_devices')) devices.set(p[1], p[3]);
            else if (q.startsWith('UPDATE guest_devices')) devices.set(p[2], p[0]);
            else if (q.startsWith('INSERT INTO rate_limits')) rates.set(p[0], { key: p[0], count: p[1], window_start: p[2], blocked_until: p[3] ?? null });
            else throw new Error('unexpected run(): ' + q);
            return { meta: { changes: 1 } };
          },
        };
        return stmt;
      },
    };
    const bucket = { async get() { return { body: 'x', size: 1, httpMetadata: { contentType: 'application/xml' } }; } };
    const env = { SESSION_PEPPER: 'guest-test-pepper', DB: db, BUCKET: bucket, APP_ORIGINS: '*' };
    const call = (method, path, token, json) => {
      const headers = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      if (json) headers['content-type'] = 'application/json';
      return indexMod.default.fetch(new Request(`https://hw.example.com${path}`, { method, headers, body: json ? JSON.stringify(json) : undefined }), env, {});
    };
    const join = (code, dev) => call('POST', '/api/auth/guest/join', null, { joinCode: code, deviceId: dev });
    const devA = 'a'.repeat(32), devB = 'b'.repeat(32), devC = 'c'.repeat(32);

    const bad = await join('ZZZ-ZZZ', devA);
    assertEq(bad.status, 401, 'Guest join with a wrong Class Code is refused');
    const noDev = await join('ABC-DEF', 'short');
    assertEq(noDev.status, 400, 'Guest join needs a device ID');

    const okA = await join('abcdef', devA);
    const bodyA = await okA.json();
    assertEq(okA.status, 200, 'Guest joins with only the Class Code');
    assert(bodyA.guest === true && bodyA.token.startsWith('rg_'), 'Guest join returns a guest token');
    assertEq(bodyA.class.name, 'Choir', 'Guest join returns the class name');
    assert(!JSON.stringify(bodyA).includes('student'), 'Guest join returns nothing about students');
    const againA = await join('ABC-DEF', devA);
    assertEq(againA.status, 200, 'The same device can join again without using another seat');
    assertEq(devices.size, 1, 'One device is counted once');
    assertEq((await join('ABC-DEF', devB)).status, 200, 'A second device fits under a cap of 2');
    const full = await join('ABC-DEF', devC);
    assertEq(full.status, 429, 'A third device is refused when the cap is 2');
    assertEq((await full.json()).code, 'GUEST_CLASS_FULL', 'Full class says so');

    // No hourly limit: a big class can all join at once, up to the teacher's device limit
    cls.guest_seat_cap = 60;
    let bigOk = 0;
    for (let i = 0; i < 58; i++) if ((await join('ABC-DEF', i.toString(16).padStart(32, 'e'))).status === 200) bigOk++;
    assertEq(bigOk, 58, '60-seat class lets 58 more devices join in one go');
    assertEq((await join('ABC-DEF', 'f'.repeat(32))).status, 429, 'Device 61 is refused at a limit of 60');
    devices.clear();
    cls.guest_seat_cap = 2;
    assertEq((await join('ABC-DEF', devA)).status, 200, 'Guest rejoins after the big-class check');

    const tokA = bodyA.token;
    const list = await call('GET', '/api/student/practice-tracks', tokA);
    assertEq(list.status, 200, 'Guest can list practice tracks');
    assertEq((await list.json()).tracks.length, 1, 'Guest sees their class practice tracks');
    const dl = await call('GET', '/api/practice-tracks/pt_g1/score', tokA);
    assertEq(dl.status, 200, 'Guest can open a practice track');
    const hw = await call('GET', '/api/student/assignments', tokA);
    assertEq(hw.status, 401, 'Guest token cannot list homework');
    const ws = await call('GET', '/api/student/worksheets', tokA);
    assertEq(ws.status, 401, 'Guest token cannot list worksheets');
    const me = await call('GET', '/api/auth/guest/me', tokA);
    assertEq(me.status, 200, 'Guest me renews a valid token');

    const forged = tokA.slice(0, -2) + (tokA.endsWith('00') ? '11' : '00');
    assertEq((await call('GET', '/api/student/practice-tracks', forged)).status, 401, 'A tampered guest token is refused');
    const expired = await guestMod.signGuestToken(env, { classId: 'cls_g', joinCode: 'ABC-DEF', devHash: 'x', expiresAt: Date.now() - 1 });
    assertEq((await call('GET', '/api/student/practice-tracks', expired)).status, 401, 'An expired guest token is refused');

    cls.join_code = 'NEW-COD';   // teacher clicked Make New Code
    assertEq((await call('GET', '/api/student/practice-tracks', tokA)).status, 401, 'A new Class Code ends old guest tokens');
    assertEq((await call('GET', '/api/auth/guest/me', tokA)).status, 401, 'A new Class Code ends guest renewals too');
    assertEq((await join('ABC-DEF', devA)).status, 401, 'The old Class Code no longer joins');

    cls.guest_seat_cap = 0;   // teacher turned guest practice off
    const off = await join('NEW-COD', devA);
    assertEq(off.status, 403, 'Guest join is refused when the device limit is 0');
    assertEq((await off.json()).code, 'GUEST_OFF', 'Turned-off guest practice says so');
  }

  // --- Roster-pick join: Class Code, pick your name, new devices wait for approval (or walk in when 'open')
  {
    const cls = { id: 'cls_r', teacher_id: 'tch_r', name: 'Band', join_code: 'ROS-TER', archived_at: null, join_mode: 'approval', game_hours: null };
    const students = [
      { id: 'stu_1', class_id: 'cls_r', display_name: 'Maya Rivera', google_sub: null, archived_at: null, is_test: 0 },
      { id: 'stu_2', class_id: 'cls_r', display_name: 'Old Kid', google_sub: null, archived_at: 5, is_test: 0 },
    ];
    const devs = new Map();   // "student|hash" -> row
    const sessions = [];
    const sessionUpdates = [];
    const rates = new Map();
    const db = {
      prepare(sql) {
        const q = sql.replace(/\s+/g, ' ').trim();
        let p = [];
        const stmt = {
          bind(...a) { p = a; return stmt; },
          async first() {
            if (q.startsWith('SELECT * FROM classes WHERE join_code = ?')) return p[0] === cls.join_code ? { ...cls } : null;
            if (q.startsWith('SELECT * FROM students WHERE id = ? AND class_id = ?')) return students.find(s => s.id === p[0] && s.class_id === p[1] && !s.archived_at && !s.is_test) || null;
            if (q.startsWith('SELECT status FROM student_devices')) return devs.get(p[0] + '|' + p[1]) || null;
            if (q.startsWith("SELECT COUNT(*) AS n FROM student_devices")) return { n: [...devs.values()].filter(d => d.student_id === p[0] && d.status === 'pending').length };
            if (q.includes('FROM rate_limits WHERE key = ?')) return rates.get(p[0]) || null;
            throw new Error('unexpected first(): ' + q);
          },
          async all() {
            if (q.startsWith('SELECT id, display_name FROM students')) return { results: students.filter(s => s.class_id === p[0] && !s.archived_at && !s.is_test) };
            throw new Error('unexpected all(): ' + q);
          },
          async run() {
            if (q.startsWith('INSERT INTO student_devices')) {
              const open = q.includes("'approved'");
              devs.set(p[0] + '|' + p[1], { student_id: p[0], status: open ? 'approved' : 'pending' });
            } else if (q.startsWith('UPDATE student_devices SET last_seen_at')) { /* touch */ }
            else if (q.startsWith('INSERT INTO student_sessions')) sessions.push({ id: p[0], student_id: p[1], auth_method: p[4] });
            else if (q.startsWith('INSERT INTO rate_limits')) rates.set(p[0], { key: p[0], count: p[1], window_start: p[2], blocked_until: p[3] ?? null });
            else if (q.startsWith('UPDATE student_sessions SET expires_at')) sessionUpdates.push(p);   // length / device link
            else if (q.startsWith('DELETE FROM student_devices')) {   // drop the oldest waiting device of that student
              const oldest = [...devs.entries()].find(([, d]) => d.student_id === p[0] && d.status === 'pending');
              if (oldest) devs.delete(oldest[0]);
            } else throw new Error('unexpected run(): ' + q);
            return { meta: { changes: 1 } };
          },
        };
        return stmt;
      },
      async batch(list) { for (const s of list) await s.run(); return []; },
    };
    const env = { SESSION_PEPPER: 'roster-test-pepper', DB: db, APP_ORIGINS: '*' };
    const call = (path, json) => indexMod.default.fetch(new Request(`https://hw.example.com${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(json) }), env, {});
    const dev = 'd'.repeat(32);

    const bad = await call('/api/auth/student/roster/list', { joinCode: 'ZZZ-ZZZ' });
    assertEq(bad.status, 401, 'Roster list with a wrong Class Code is refused');
    const list = await (await call('/api/auth/student/roster/list', { joinCode: 'rosTER' })).json();
    assertEq(JSON.stringify(list.students), '[{"id":"stu_1","name":"Maya R."}]', 'Roster shows first name and last initial, no archived students');

    const claim = () => call('/api/auth/student/roster/claim', { joinCode: 'ROS-TER', studentId: 'stu_1', deviceId: dev });
    const wait = await (await claim()).json();
    assert(wait.ok && wait.pending && !wait.token, 'A new device waits for the teacher in approval mode');
    assertEq(sessions.length, 0, 'No session is made while waiting');
    const archived = await call('/api/auth/student/roster/claim', { joinCode: 'ROS-TER', studentId: 'stu_2', deviceId: dev });
    assertEq(archived.status, 404, 'An archived student can not be picked');

    devs.get('stu_1|' + [...devs.keys()][0].split('|')[1]).status = 'approved';   // the teacher taps Approve
    const inRes = await (await claim()).json();
    assert(inRes.ok && inRes.token && inRes.authMethod === 'roster', 'An approved device gets a roster session');
    assertEq(sessions[0].auth_method, 'code', 'The session is stored with an allowed auth method');

    cls.join_mode = 'open';
    const other = await (await call('/api/auth/student/roster/claim', { joinCode: 'ROS-TER', studentId: 'stu_1', deviceId: 'e'.repeat(32) })).json();
    assert(other.ok && other.token, 'Open classes let a new device straight in');
    [...devs.values()][1].status = 'revoked';
    const denied = await call('/api/auth/student/roster/claim', { joinCode: 'ROS-TER', studentId: 'stu_1', deviceId: 'e'.repeat(32) });
    assertEq(denied.status, 403, 'A removed device is turned away');

    // A picked-name session renews for 7 days (not the usual 30) and remembers its device, so removing the device signs it out
    const sessionUpdate = sessionUpdates[0];
    assertEq(sessionUpdate[1], 7 * 24 * 60 * 60 * 1000, 'Roster sessions carry their own 7-day renewal');
    assert(typeof sessionUpdate[2] === 'string' && sessionUpdate[2].length > 20, 'Roster sessions are tied to the device');

    // Someone with the Class Code sending made-up device IDs: the name's waiting list stays capped, and a real
    // new device still gets in line instead of being locked out
    cls.join_mode = 'approval';
    const waitingFor = id => [...devs.values()].filter(d => d.student_id === id && d.status === 'pending').length;
    for (let i = 0; i < 8; i++) {
      await call('/api/auth/student/roster/claim', { joinCode: 'ROS-TER', studentId: 'stu_1', deviceId: `f${i}`.padEnd(32, 'x') });
    }
    assertEq(waitingFor('stu_1'), 5, 'A name never has more than 5 devices waiting');
    const real = await (await call('/api/auth/student/roster/claim', { joinCode: 'ROS-TER', studentId: 'stu_1', deviceId: 'real'.padEnd(32, 'x') })).json();
    assert(real.ok && real.pending, 'A real new device still gets in line when the waiting list is full');
    // ...and one connection can only start so many new waiting devices per hour for a class
    let lastStatus = 200;
    for (let i = 0; i < 130 && lastStatus === 200; i++) {
      lastStatus = (await call('/api/auth/student/roster/claim', { joinCode: 'ROS-TER', studentId: 'stu_1', deviceId: `g${i}`.padEnd(32, 'x') })).status;
    }
    assertEq(lastStatus, 429, 'One connection is stopped after too many new devices');
  }

  // --- Class order: a teacher saves their own order; only their own classes count
  {
    const writes = [];
    const mine = ['cls_a', 'cls_b', 'cls_c'];
    const env = {
      DB: {
        prepare(sql) {
          let p = [];
          const stmt = {
            bind(...a) { p = a; return stmt; },
            async all() { return { results: mine.map(id => ({ id })) }; },
            _run() { writes.push({ sql, p }); },
          };
          return stmt;
        },
        async batch(list) { for (const s of list) s._run(); },
      },
      APP_ORIGINS: '*',
    };
    const put = ids => classesMod.handleReorderClasses(
      new Request('https://x.test/api/classes/order', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids }) }),
      env, { teacher: { id: 't1' } });
    const ok = await put(['cls_c', 'cls_a', 'cls_b']);
    assertEq(ok.status, 200, 'Saving a class order works');
    assertEq(writes.map(w => `${w.p[1]}=${w.p[0]}`).join(','), 'cls_c=0,cls_a=1,cls_b=2', 'Each class gets its place in the order');
    assert(writes.every(w => w.p[2] === 't1'), 'Every update is limited to this teacher');
    writes.length = 0;
    assertEq((await put(['cls_a', 'cls_zzz'])).status, 404, 'Another teacher\'s class can not be ordered');
    assertEq((await put(['cls_a', 'cls_a'])).status, 400, 'The same class twice is refused');
    assertEq((await put([])).status, 400, 'An empty order is refused');
    assertEq(writes.length, 0, 'A refused order writes nothing');
  }

  // --- Student order: saved per class; only students of that class count
  {
    const so = await import('../tools/hw-worker/src/student-order.js');
    const writes = [];
    const inClass = ['stu_a', 'stu_b', 'stu_c'];
    const env = {
      DB: {
        prepare(sql) {
          let p = [];
          const stmt = {
            bind(...a) { p = a; return stmt; },
            async first() { return { id: 'cls_1', teacher_id: 't1' }; },
            async all() { return { results: inClass.map(id => ({ id })) }; },
            _run() { writes.push({ sql, p }); },
          };
          return stmt;
        },
        async batch(list) { for (const s of list) s._run(); },
      },
      APP_ORIGINS: '*',
    };
    const put = ids => so.handleReorderStudents(
      new Request('https://x.test/api/classes/cls_1/students/order', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids }) }),
      env, { teacher: { id: 't1' } }, 'cls_1');
    assertEq((await put(['stu_c', 'stu_a', 'stu_b'])).status, 200, 'Saving a student order works');
    assertEq(writes.map(w => `${w.p[1]}=${w.p[0]}`).join(','), 'stu_c=0,stu_a=1,stu_b=2', 'Each student gets a place');
    assert(writes.every(w => w.p[2] === 'cls_1'), 'Every update is limited to this class');
    writes.length = 0;
    assertEq((await put(['stu_a', 'stu_other'])).status, 404, 'A student from another class can not be ordered');
    assertEq((await put(['stu_a', 'stu_a'])).status, 400, 'The same student twice is refused');
    assertEq(writes.length, 0, 'A refused order writes nothing');
  }

  // --- Game hours: what a teacher may save, and what students get back
  {
    const gh = await import('../tools/hw-worker/src/game-hours.js');
    assertEq(gh.cleanGameHours(null).value, null, 'No game hours means any time');
    assertEq(gh.cleanGameHours({ mode: 'always' }).value, null, 'Any time is stored as nothing');
    assertEq(gh.cleanGameHours({ mode: 'off' }).value, '{"mode":"off"}', 'Off is stored');
    const ok = gh.cleanGameHours({ mode: 'times', days: [5, 1, 1, 9], from: '15:00', to: '08:00', tz: 'America/Chicago' });
    assert(ok.ok, 'Set times are accepted');
    assertEq(ok.value, '{"mode":"times","days":[1,5],"from":"15:00","to":"08:00","tz":"America/Chicago"}', 'Days are cleaned and sorted');
    assert(!gh.cleanGameHours({ mode: 'times', days: [], from: '08:00', to: '09:00' }).ok, 'Set times need a day');
    assert(!gh.cleanGameHours({ mode: 'times', days: [1], from: '8am', to: '09:00' }).ok, 'Times must be HH:MM');
    assert(!gh.cleanGameHours({ mode: 'later' }).ok, 'Unknown modes are refused');
    assert(!gh.cleanGameHours('off').ok, 'A bare string is refused');
    assertEq(gh.cleanGameHours({ mode: 'times', days: [1], from: '08:00', to: '09:00', tz: '<x>' }).value.includes('tz'), false, 'A bad time zone is dropped');
    assertEq(gh.publicGameHours(null), null, 'Students get null for any time');
    assertEq(gh.publicGameHours('{"mode":"off"}').mode, 'off', 'Students get the stored hours');
    assertEq(gh.publicGameHours('not json'), null, 'Broken stored hours fall back to any time');
  }

  // --- Delete My Account and the yearly purge (the SQL itself runs on real SQLite in hw-account-test.py)
  {
    const acct = await import('../tools/hw-worker/src/account.js');
    const DAY = 24 * 60 * 60 * 1000;
    const NOW = 1_800_000_000_000;
    const makeAcctEnv = ({ teachers = [], listed = {}, failBatch = false } = {}) => {
      const log = { sql: [], deletedKeys: [], batches: 0 };
      const rowsBy = {
        'SELECT id FROM classes WHERE teacher_id = ?': [{ id: 'cls_1' }],
        'SELECT score_r2_key AS k FROM assignments': [{ k: 'scores/tch_1/a1/s.mxl' }],
        'SELECT p.score_r2_key AS k FROM practice_tracks': [{ k: 'practice/cls_1/p1.xml' }],
        'SELECT s.audio_r2_key AS k FROM submissions': [{ k: 'audio/cls_1/a1/stu/sub1.webm' }],
      };
      const DB = {
        prepare(sql) {
          const q = sql.replace(/\s+/g, ' ').trim();
          let p = [];
          const stmt = {
            bind(...a) { p = a; return stmt; },
            async first() { return teachers.find(t => t.id === p[0]) || null; },
            async all() {
              if (q.startsWith('SELECT * FROM teachers WHERE plan_status IN')) return { results: teachers };
              const hit = Object.keys(rowsBy).find(k => q.startsWith(k));
              return { results: hit ? rowsBy[hit] : [] };
            },
            async run() { log.sql.push({ q, p }); return { meta: { changes: 1 } }; },
          };
          return stmt;
        },
      };
      const BUCKET = {
        async list({ prefix }) { return { objects: (listed[prefix] || []).map(key => ({ key })), truncated: false }; },
        async delete(k) {
          if (Array.isArray(k)) { log.batches++; if (failBatch) throw new Error('batch down'); log.deletedKeys.push(...k); }
          else log.deletedKeys.push(k);
        },
      };
      return { env: { DB, BUCKET, APP_ORIGINS: '*', __now: () => NOW }, log };
    };
    const del = (env, teacherId, body) => acct.handleDeleteTeacherAccount(
      new Request('https://hw.example.com/api/teacher/account', { method: 'DELETE', body: JSON.stringify(body) }),
      env, { teacher: { id: teacherId } });
    const teacher = { id: 'tch_1', email: 't@school.edu', plan_status: 'trialing', trial_ends_at: NOW + DAY, updated_at: NOW };

    // Confirmation is required, and nothing is deleted without it.
    {
      const { env, log } = makeAcctEnv({ teachers: [teacher] });
      const r = await del(env, 'tch_1', { confirm: 'yes' });
      assertEq(r.status, 400, 'Account delete without the typed word is refused');
      assertEq((await r.json()).code, 'CONFIRM_REQUIRED', 'It says confirmation is needed');
      assertEq(log.sql.length + log.deletedKeys.length, 0, 'Nothing is deleted without confirmation');
    }
    // Confirmed: every file (from D1 and from folder listings, without repeats) and then the teacher row.
    {
      const { env, log } = makeAcctEnv({
        teachers: [teacher],
        listed: { 'audio/cls_1/': ['audio/cls_1/a1/stu/sub1.webm', 'audio/cls_1/orphan.webm'], 'scores/tch_1/': ['scores/tch_1/old.mxl'] },
      });
      const r = await del(env, 'tch_1', { confirm: 'DELETE' });
      assertEq(r.status, 200, 'Confirmed account delete succeeds');
      const body = await r.json();
      assertEq(body.deletedR2Objects, 5, 'All five files are reported deleted');
      assertEq(JSON.stringify([...log.deletedKeys].sort()), JSON.stringify([
        'audio/cls_1/a1/stu/sub1.webm', 'audio/cls_1/orphan.webm', 'practice/cls_1/p1.xml', 'scores/tch_1/a1/s.mxl', 'scores/tch_1/old.mxl',
      ]), 'Deletes D1-listed files and leftover files in the teacher’s folders, each once');
      assertEq(log.batches, 1, 'Files go in one batch call');
      const deletes = log.sql.map(s => s.q);
      assert(deletes[deletes.length - 1].startsWith('DELETE FROM teachers WHERE id = ?'), 'The teacher row is deleted last');
      assert(deletes.some(q => q.startsWith('DELETE FROM auth_codes WHERE email = ?')), 'Pending sign-in codes are removed');
      assert(deletes.some(q => q.startsWith('DELETE FROM beta_redemptions')), 'Beta code links are removed');
    }
    // If the batch call fails, files are retried one by one.
    {
      const { env, log } = makeAcctEnv({ teachers: [teacher], failBatch: true });
      const n = await acct.deleteR2KeysBatched(env, ['a', 'b']);
      assertEq(n, 2, 'A failed batch falls back to single deletes');
      assertEq(JSON.stringify(log.deletedKeys), '["a","b"]', 'Each file is still deleted');
    }
    // A paid subscription that can't be cancelled blocks the delete, and nothing is removed.
    {
      const paid = { ...teacher, plan_status: 'active', stripe_subscription_id: 'sub_123' };
      const { env, log } = makeAcctEnv({ teachers: [paid] });
      const prevFetch = globalThis.fetch;
      globalThis.fetch = async () => ({ ok: false, status: 500 });
      env.STRIPE_SECRET_KEY = 'sk_test_x';
      const r = await del(env, 'tch_1', { confirm: 'DELETE' });
      assertEq(r.status, 409, 'An active subscription Stripe won’t cancel blocks deletion');
      assertEq(log.sql.length + log.deletedKeys.length, 0, 'Nothing is deleted while billing is still on');
      let called = '';
      globalThis.fetch = async (url, opts) => { called = `${opts.method} ${url}`; return { ok: true, status: 200 }; };
      const ok = await del(env, 'tch_1', { confirm: 'DELETE' });
      assertEq(ok.status, 200, 'A cancellable subscription is cancelled and the account deleted');
      assertEq(called, 'DELETE https://api.stripe.com/v1/subscriptions/sub_123', 'Stripe is asked to cancel the subscription');
      globalThis.fetch = prevFetch;
    }
    // Yearly purge: the code double-checks whatever the SELECT returns.
    {
      const old = NOW - 366 * DAY;
      const rows = [
        { id: 't_old', email: 'o@s.edu', plan_status: 'expired', trial_ends_at: old, updated_at: old },
        { id: 't_recent', email: 'r@s.edu', plan_status: 'expired', trial_ends_at: NOW - 100 * DAY, updated_at: old },
        { id: 't_live_po', email: 'p@s.edu', plan_status: 'po_active', trial_ends_at: old, plan_ends_at: NOW + DAY, updated_at: old },
        { id: 't_touched', email: 't@s.edu', plan_status: 'expired', trial_ends_at: old, updated_at: NOW - DAY },
      ];
      const { env, log } = makeAcctEnv({ teachers: rows });
      const res = await acct.purgeLapsedTeachers(env, NOW);
      assertEq(res.teachersDeleted, 1, 'Only the teacher whose plan ended over a year ago is deleted');
      const gone = log.sql.filter(s => s.q.startsWith('DELETE FROM teachers')).map(s => s.p[0]);
      assertEq(JSON.stringify(gone), '["t_old"]', 'The purge deletes exactly that teacher');
      assertEq(acct.planEndedAt({ trial_ends_at: 5, plan_ends_at: 9, grace_ends_at: null }), 9, 'Plan end is the latest of trial, plan and grace');
      // Skipped rows don't use up the run: rows are fetched beyond the delete cap, but at most 5 go per day.
      const many = Array.from({ length: 7 }, (_, i) => ({ id: `t_m${i}`, email: `m${i}@s.edu`, plan_status: 'expired', trial_ends_at: old, updated_at: old }));
      const m = makeAcctEnv({ teachers: [rows[1], rows[2], ...many] });
      const capped = await acct.purgeLapsedTeachers(m.env, NOW);
      assertEq(capped.teachersDeleted, 5, 'At most 5 accounts are deleted per day, even past skipped rows');
    }
  }

  // --- Student activity tracking (POST /api/student/activity & GET /api/classes/:classId/activity)
  {
    const actMod = await import('../tools/hw-worker/src/activity.js');
    assert(typeof actMod.handleStudentActivityPing === 'function', 'activity.js exports handleStudentActivityPing');
    assert(typeof actMod.handleClassActivity === 'function', 'activity.js exports handleClassActivity');
    assert(actMod.VALID_TOOLS instanceof Set && actMod.VALID_TOOLS.size === 8, 'activity.js exports 8 VALID_TOOLS');

    const guestMod = await import('../tools/hw-worker/src/guest.js');
    const DAY = utilMod.DAY_MS;
    let fakeNow = 1_800_000_000_000;
    const pepper = 'act-test-pepper';
    const envCrypto = { SESSION_PEPPER: pepper };

    const tokT1 = 'act_teacher_1';
    const tokT2 = 'act_teacher_2';
    const tokS1 = 'act_stu_1';
    const tokS2 = 'act_stu_2';
    const tokTestStu = 'act_stu_test';
    const hashes = {};
    for (const t of [tokT1, tokT2, tokS1, tokS2, tokTestStu]) {
      hashes[t] = await cryptoMod.hashSessionToken(t, envCrypto);
    }

    const teachers = [
      { id: 'tch_1', email: 't1@school.edu', plan_status: 'active', trial_ends_at: fakeNow + DAY },
      { id: 'tch_2', email: 't2@school.edu', plan_status: 'active', trial_ends_at: fakeNow + DAY },
    ];
    const teacherSessions = [
      { id: 'ts_1', teacher_id: 'tch_1', token_hash: hashes[tokT1], ephemeral: 0, expires_at: fakeNow + DAY, revoked_at: null },
      { id: 'ts_2', teacher_id: 'tch_2', token_hash: hashes[tokT2], ephemeral: 0, expires_at: fakeNow + DAY, revoked_at: null },
    ];
    const classes = [
      { id: 'cls_1', teacher_id: 'tch_1', name: 'Wind Ensemble', join_code: 'WND-234', archived_at: null, guest_seat_cap: 40, game_hours: null },
    ];
    const students = [
      { id: 'stu_1', class_id: 'cls_1', display_name: 'Alice', part: 'Flute', is_test: 0, archived_at: null },
      { id: 'stu_2', class_id: 'cls_1', display_name: 'Bob', part: 'Trumpet', is_test: 0, archived_at: null },
      { id: 'stu_3', class_id: 'cls_1', display_name: 'Cara', part: 'Clarinet', is_test: 0, archived_at: null },
      { id: 'stu_test', class_id: 'cls_1', display_name: 'Test Student', part: '', is_test: 1, archived_at: null },
    ];
    const studentSessions = [
      { id: 'ss_1', student_id: 'stu_1', class_id: 'cls_1', token_hash: hashes[tokS1], auth_method: 'code', expires_at: fakeNow + DAY, revoked_at: null },
      { id: 'ss_2', student_id: 'stu_2', class_id: 'cls_1', token_hash: hashes[tokS2], auth_method: 'code', expires_at: fakeNow + DAY, revoked_at: null },
      { id: 'ss_t', student_id: 'stu_test', class_id: 'cls_1', token_hash: hashes[tokTestStu], auth_method: 'code', expires_at: fakeNow + DAY, revoked_at: null },
    ];
    const activityRows = [];

    const db = {
      prepare(sql) {
        const q = sql.replace(/\s+/g, ' ').trim();
        let p = [];
        const stmt = {
          bind(...a) { p = a; return stmt; },
          async first() {
            if (q.includes('FROM teacher_sessions s JOIN teachers t')) {
              const s = teacherSessions.find(x => x.token_hash === p[0] && !x.revoked_at && x.expires_at > p[1]);
              if (!s) return null;
              const t = teachers.find(x => x.id === s.teacher_id);
              return t ? { ...t, session_id: s.id, ephemeral: s.ephemeral, expires_at: s.expires_at } : null;
            }
            if (q.includes('FROM student_sessions ss JOIN students st')) {
              const s = studentSessions.find(x => x.token_hash === p[0] && !x.revoked_at && x.expires_at > p[1]);
              if (!s) return null;
              const st = students.find(x => x.id === s.student_id);
              const cls = classes.find(c => c.id === s.class_id);
              if (!st || !cls) return null;
              return {
                session_id: s.id, auth_method: s.auth_method, expires_at: s.expires_at,
                student_id: st.id, class_id: st.class_id, display_name: st.display_name,
                part: st.part, google_sub: null, student_archived: st.archived_at,
                class_name: cls.name, join_code: cls.join_code, teacher_id: cls.teacher_id,
                class_archived: cls.archived_at, game_hours: cls.game_hours,
              };
            }
            if (q.startsWith('SELECT * FROM classes WHERE id = ? AND archived_at IS NULL')) {
              return classes.find(c => c.id === p[0] && !c.archived_at) || null;
            }
            if (q.startsWith('SELECT * FROM classes WHERE id = ? AND teacher_id = ?')) {
              return classes.find(c => c.id === p[0] && c.teacher_id === p[1]) || null;
            }
            if (q.includes('FROM student_activity WHERE id = ? AND class_id = ? AND student_id IS NULL AND is_guest = 1')) {
              const [id, cid, tool, cutoff] = p;
              return activityRows.find(r => r.id === id && r.class_id === cid && r.student_id === null && r.is_guest === 1 && r.tool === tool && r.last_seen_at >= cutoff) || null;
            }
            if (q.includes('FROM student_activity WHERE id = ? AND class_id = ? AND student_id = ? AND is_guest = 0')) {
              const [id, cid, sid, tool, cutoff] = p;
              return activityRows.find(r => r.id === id && r.class_id === cid && r.student_id === sid && r.is_guest === 0 && r.tool === tool && r.last_seen_at >= cutoff) || null;
            }
            return null;
          },
          async all() {
            if (q.startsWith('SELECT id, display_name FROM students WHERE class_id = ?')) {
              return {
                results: students
                  .filter(s => s.class_id === p[0] && s.archived_at === null && s.is_test === 0)
                  .sort((a, b) => a.display_name.toLowerCase().localeCompare(b.display_name.toLowerCase())),
              };
            }
            if (q.includes('FROM student_activity WHERE class_id = ? AND last_seen_at >= ?')) {
              return {
                results: activityRows
                  .filter(r => r.class_id === p[0] && r.last_seen_at >= p[1])
                  .sort((a, b) => b.last_seen_at - a.last_seen_at),
              };
            }
            return { results: [] };
          },
          async run() {
            if (q.startsWith('INSERT INTO student_activity')) {
              const [id, class_id, student_id, is_guest, tool, detail, started_at, last_seen_at, duration_sec] = p;
              activityRows.push({ id, class_id, student_id, is_guest, tool, detail, started_at, last_seen_at, duration_sec, opens: 1 });
            } else if (q.startsWith('UPDATE student_activity')) {
              const [last_seen_at, deltaSec, maxDur, isOpen, detail, id] = p;
              const row = activityRows.find(r => r.id === id);
              if (row) {
                row.last_seen_at = last_seen_at;
                row.duration_sec = Math.min(row.duration_sec + deltaSec, maxDur);
                row.opens += isOpen;
                row.detail = detail;
              }
            }
            return { meta: { changes: 1 } };
          },
        };
        return stmt;
      },
    };

    const env = { DB: db, SESSION_PEPPER: pepper, APP_ORIGINS: '*', __now: () => fakeNow };
    const call = (method, path, token, json) => {
      const headers = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      if (json !== undefined) headers['content-type'] = 'application/json';
      return indexMod.default.fetch(
        new Request(`https://hw.example.com${path}`, { method, headers, body: json !== undefined ? JSON.stringify(json) : undefined }),
        env,
        {}
      );
    };

    // Auth & tool validation
    assertEq((await call('POST', '/api/student/activity', null, { tool: 'band_scales' })).status, 401, 'Activity ping requires auth');
    assertEq((await call('POST', '/api/student/activity', tokS1, { tool: 'bad_tool' })).status, 400, 'Activity ping rejects unknown tool');

    // First student ping inserts new act_ row, trims detail to 80 chars, clamps deltaSec to 0..180
    const longDetail = 'A'.repeat(95);
    const p1 = await call('POST', '/api/student/activity', tokS1, { tool: 'band_scales', detail: longDetail, deltaSec: 999, isOpen: true });
    assertEq(p1.status, 200, 'Signed-in student activity ping succeeds');
    const b1 = await p1.json();
    assert(b1.ok && typeof b1.sessionId === 'string' && b1.sessionId.startsWith('act_'), 'Returns generated act_ sessionId');
    assertEq(activityRows.length, 1, 'Creates 1 activity row');
    assertEq(activityRows[0].detail.length, 80, 'Trims detail to max 80 chars');
    assertEq(activityRows[0].duration_sec, 60, 'A first ping can claim at most 60s (and never more than 180)');
    assertEq(activityRows[0].opens, 1, 'Initial row starts with opens=1');

    // Heartbeat within 30 min merges into same sessionId; keeps existing detail when new detail empty; does not increment opens unless isOpen=true
    fakeNow += 60 * 1000;
    const p2 = await call('POST', '/api/student/activity', tokS1, { sessionId: b1.sessionId, tool: 'band_scales', detail: '', deltaSec: 60 });
    assertEq(p2.status, 200, 'Heartbeat ping merges cleanly');
    assertEq((await p2.json()).sessionId, b1.sessionId, 'Returns same sessionId within 30 min');
    assertEq(activityRows.length, 1, 'Still 1 activity row after heartbeat');
    assertEq(activityRows[0].duration_sec, 120, 'Accumulates durationSec');
    assertEq(activityRows[0].opens, 1, 'Does not increment opens when isOpen is false');
    assertEq(activityRows[0].detail.length, 80, 'Preserves existing detail when ping detail is empty');

    // Re-open within 30 min increments opens and updates non-empty detail; caps duration at 14400
    activityRows[0].duration_sec = 14350;
    activityRows[0].started_at -= 4 * 3600 * 1000;   // pretend it began long ago, so the time-since-start limit isn't the one tested
    fakeNow += 120 * 1000;
    const p3 = await call('POST', '/api/student/activity', tokS1, { sessionId: b1.sessionId, tool: 'band_scales', detail: 'Concert Bb', deltaSec: 120, isOpen: true });
    assertEq((await p3.json()).sessionId, b1.sessionId, 'Merges re-open within 30 min');
    assertEq(activityRows[0].opens, 2, 'Increments opens when isOpen=true');
    assertEq(activityRows[0].duration_sec, 14400, 'Caps session duration at 14400s');
    assertEq(activityRows[0].detail, 'Concert Bb', 'Updates detail when non-empty');

    // A burst of pings in the same second can't collect the 10s slack over and over, and doesn't count as many opens
    const rb = await (await call('POST', '/api/student/activity', tokS1, { tool: 'vocab_games', deltaSec: 0, isOpen: true })).json();
    for (let i = 0; i < 25; i++) await call('POST', '/api/student/activity', tokS1, { sessionId: rb.sessionId, tool: 'vocab_games', deltaSec: 180, isOpen: true });
    const burst = activityRows.find(r => r.id === rb.sessionId);
    assert(burst.duration_sec <= 70, `Rapid pings stay within one slack plus the first-ping allowance (got ${burst.duration_sec}s)`);
    assertEq(burst.opens, 1, 'A burst of open pings counts as one open');
    activityRows.splice(activityRows.indexOf(burst), 1);   // keep the totals below about the earlier rows only
    assertEq(actMod.limitDelta({ claimedSec: 180, lastSeenAt: 1_000_000_000, now: 1_000_100_000, usedTodaySec: 0, roomSec: 3 }), 3, 'limitDelta respects the room left in the session');

    // Ping with another student's sessionId, different tool, or >30 min gap starts a new row
    const pOther = await call('POST', '/api/student/activity', tokS2, { sessionId: b1.sessionId, tool: 'band_scales', deltaSec: -5 });
    assert((await pOther.json()).sessionId !== b1.sessionId, 'Cannot merge into another student sessionId');
    assertEq(activityRows.find(r => r.student_id === 'stu_2').duration_sec, 0, 'Clamps negative deltaSec to 0');

    fakeNow += 31 * 60 * 1000;
    const pStale = await call('POST', '/api/student/activity', tokS1, { sessionId: b1.sessionId, tool: 'band_scales', detail: 'Concert F', deltaSec: 45, isOpen: true });
    assert((await pStale.json()).sessionId !== b1.sessionId, 'Starts new sessionId after 30 min gap');

    // Test Student activity is recorded (so Test Student can ping) and later excluded from teacher stats
    const pTest = await call('POST', '/api/student/activity', tokTestStu, { tool: 'worksheet', detail: 'Test WS', deltaSec: 60, isOpen: true });
    assertEq(pTest.status, 200, 'Test Student ping succeeds');

    // Guest token ping & merge
    const guestTok = await guestMod.signGuestToken(env, { classId: 'cls_1', joinCode: 'WND-234', devHash: 'dev_1', expiresAt: fakeNow + DAY });
    const g1 = await call('POST', '/api/student/activity', guestTok, { tool: 'vocab_games', detail: 'Dynamics', deltaSec: 50, isOpen: true });
    assertEq(g1.status, 200, 'Guest token activity ping succeeds');
    const gb1 = await g1.json();
    fakeNow += 40 * 1000;
    const g2 = await call('POST', '/api/student/activity', guestTok, { sessionId: gb1.sessionId, tool: 'vocab_games', deltaSec: 40 });
    assertEq((await g2.json()).sessionId, gb1.sessionId, 'Guest heartbeat merges into same sessionId');

    // Teacher activity query auth & isolation
    assertEq((await call('GET', '/api/classes/cls_1/activity', tokS1)).status, 401, 'Student cannot view class activity');
    assertEq((await call('GET', '/api/classes/cls_1/activity', tokT2)).status, 404, 'Other teacher cannot view class activity');

    // Teacher activity aggregation + days clamping + is_test=1 exclusion
    const resAct = await call('GET', '/api/classes/cls_1/activity?days=999', tokT1);
    assertEq(resAct.status, 200, 'Owning teacher fetches class activity');
    const actBody = await resAct.json();
    assertEq(actBody.ok, true, 'Activity response ok=true');
    assertEq(actBody.classId, 'cls_1', 'Activity response classId');
    assertEq(actBody.windowDays, 90, 'Clamps days to max 90');
    assertEq(actBody.summary.rosterCount, 3, 'Excludes Test Student from rosterCount');
    assertEq(actBody.summary.activeStudentCount, 2, 'Counts active non-test students');
    assertEq(actBody.summary.inactiveStudentCount, 1, 'Counts inactive non-test students');
    assertEq(actBody.summary.guestOpens, 1, 'Tracks guestOpens');
    assertEq(actBody.summary.guestDurationSec, 90, 'Tracks guestDurationSec');
    assertEq(actBody.summary.totalOpens, 5, 'Excludes Test Student from totalOpens (3 Alice + 1 Bob + 1 Guest)');
    assertEq(actBody.summary.totalDurationSec, 14400 + 45 + 0 + 90, 'Excludes Test Student from totalDurationSec');
    assertEq(actBody.summary.topTool, 'band_scales', 'Computes topTool');
    assertEq(actBody.activeNow.length, 1, 'Only Alice is within 5-minute activeNow window (Bob was >31m ago, guest & test excluded)');
    assertEq(actBody.activeNow[0].studentId, 'stu_1', 'activeNow reports Alice');
    assertEq(actBody.activeNow[0].detail, 'Concert F', 'activeNow includes latest detail');
    assertEq(actBody.byStudent.length, 3, 'byStudent includes all 3 non-test roster students');
    const cara = actBody.byStudent.find(s => s.studentId === 'stu_3');
    assertEq(cara.totalOpens, 0, 'Inactive student Cara has totalOpens=0');
    assertEq(cara.lastSeenAt, null, 'Inactive student Cara has lastSeenAt=null');
    assertEq(actBody.byTool.length, 8, 'byTool includes all 8 tools');
    const vocabTool = actBody.byTool.find(t => t.tool === 'vocab_games');
    assertEq(vocabTool.guestOpens, 1, 'byTool tracks guestOpens per tool');
    assertEq(vocabTool.uniqueStudents, 0, 'byTool does not count guests in uniqueStudents');

    const resDayClamp = await call('GET', '/api/classes/cls_1/activity?days=0', tokT1);
    assertEq((await resDayClamp.json()).windowDays, 1, 'Clamps days=0 to min 1');

    // Active-time limits: 180s clamp, no more than the time really passed since the last ping, 60 minutes a day
    const T = 1_800_000_000_000;
    assertEq(actMod.limitDelta({ claimedSec: 500, lastSeenAt: T - 600_000, now: T, usedTodaySec: 0 }), 180, 'limitDelta keeps the 180s clamp');
    assertEq(actMod.limitDelta({ claimedSec: 120, lastSeenAt: T - 20_000, now: T, usedTodaySec: 0 }), 30, 'limitDelta cannot exceed time since last ping (+10s slack)');
    assertEq(actMod.limitDelta({ claimedSec: 120, lastSeenAt: 0, now: T, usedTodaySec: 0 }), 60, 'limitDelta caps a first ping at 60s');
    assertEq(actMod.limitDelta({ claimedSec: 100, lastSeenAt: T - 600_000, now: T, usedTodaySec: 3550 }), 50, 'limitDelta stops at the 60-minute daily cap');
    assertEq(actMod.limitDelta({ claimedSec: 100, lastSeenAt: T - 600_000, now: T, usedTodaySec: 3600 }), 0, 'limitDelta adds nothing once the day is full');
    assertEq(actMod.limitDelta({ claimedSec: -5, lastSeenAt: T, now: T, usedTodaySec: 0 }), 0, 'limitDelta ignores negative claims');

    // Progress sync: best of both per field, stale devices never win
    const progMod = await import('../tools/hw-worker/src/progress.js');
    const rr = progMod.mergeProgress('rhythm_rush',
      { savedAt: 200, skin: 'gold', coopPortals: 400, stars: { w1: 3, w2: 1 }, bestByCat: { a: { score: 900 } } },
      { savedAt: 100, skin: 'classic', coopPortals: 342, stars: { w1: 1, w3: 2 }, bestByCat: { a: { score: 500 }, b: { score: 70 } } });
    assertEq(rr.skin, 'gold', 'Merge: the newer settings win over a stale device');
    assertEq(rr.stars.w1, 3, 'Merge: best stars per world');
    assertEq(rr.stars.w3, 2, 'Merge: stars from the other device are kept');
    assertEq(rr.bestByCat.a.score, 900, 'Merge: best score per category');
    assertEq(rr.bestByCat.b.score, 70, 'Merge: categories from either side are kept');
    assertEq(rr.coopPortals, 400, 'Merge: higher count wins');
    const lv = progMod.mergeProgress('sight_reading', { level: 3, unlocks: ['a'], savedAt: 5 }, { level: 2, unlocks: ['b'], savedAt: 9 });
    assertEq(lv.level, 3, 'Merge: higher level wins');
    assertEq(lv.unlocks.join(','), 'a,b', 'Merge: unlocks are unioned');
    assert(progMod.PROGRESS_KINDS.has('rhythm_rush') && progMod.PROGRESS_KINDS.has('sight_reading') && progMod.PROGRESS_KINDS.size === 2, 'Progress kinds allowlist');

    // Made-up keys, odd values, a null level and a far-future clock must not corrupt or freeze the merge
    const odd = progMod.mergeProgress('rhythm_rush',
      { savedAt: 100, stars: { constructor: 2 }, bestByCat: { toString: { score: 5 } } },
      { savedAt: 200, stars: { constructor: 3, w1: '2', w2: { x: 1 }, w3: 'lots' }, bestByCat: { toString: { score: 9 }, bad: 7 } }, 1000);
    assertEq(odd.stars.constructor, 3, 'A key named like an object method merges like any other');
    assertEq(odd.stars.w1, 2, 'A star count sent as text is turned into a number');
    assert(!('w2' in odd.stars) && !('w3' in odd.stars), 'Stars that are not numbers are dropped');
    assertEq(odd.bestByCat.toString.score, 9, 'Best run still picked for a method-like key');
    assert(!('bad' in odd.bestByCat), 'A best run that is not an object is dropped');
    const noLevel = progMod.mergeProgress('sight_reading', { level: 4, savedAt: 1 }, { level: null, savedAt: 2 });
    assertEq(noLevel.level, 4, 'A null level does not become 0 or erase a real one');
    const future = progMod.mergeProgress('sight_reading', { skin: 'real', savedAt: 5000 }, { skin: 'fake', savedAt: 9e15 }, 6000);
    assert(future.savedAt <= 6000 + 5 * 60 * 1000, 'A savedAt far in the future is capped near the server clock');
    assertEq(progMod.mergeProgress('sight_reading', future, { skin: 'later', savedAt: 700000 }, 700000).skin, 'later', 'So a later honest save still wins after a bad clock');
  }

  // --- Roster devices: waiting ones are listed first; a read-only teacher can't approve or change the join mode
  {
    const rosterMod2 = await import('../tools/hw-worker/src/roster-join.js');
    const seen = [];
    const db = { prepare(sql) { const q = sql.replace(/\s+/g, ' ').trim(); seen.push(q); let p = []; const st = { bind(...a) { p = a; return st; }, async first() { return { id: 'cls_d', teacher_id: 't', join_mode: 'approval' }; }, async all() { return { results: [] }; }, async run() { return { meta: { changes: 1 } }; } }; return st; } };
    const envD = { DB: db, APP_ORIGINS: '*' };
    const req = (body) => new Request('https://hw.example.com/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
    await rosterMod2.handleListDevices(req(), envD, { teacher: { id: 't', plan_status: 'active' } }, 'cls_d');
    const listSql = seen.find(q => q.includes('FROM student_devices d'));
    assert(/ORDER BY CASE d\.status WHEN 'pending' THEN 0 ELSE 1 END/.test(listSql), 'Waiting devices are listed before approved ones, so they are never cut off by the 400 limit');
    const ro = { teacher: { id: 't', plan_status: 'expired', trial_ends_at: 1 } };
    assertEq((await rosterMod2.handleSetJoinMode(req({ joinMode: 'open' }), envD, ro, 'cls_d')).status, 402, 'A read-only teacher cannot change the join mode');
    assertEq((await rosterMod2.handleDecideDevice(req({ studentId: 's', deviceKey: 'a'.repeat(16), action: 'approve' }), envD, ro, 'cls_d')).status, 402, 'A read-only teacher cannot approve a device');
  }

  // --- Activity: the 60-minute day follows the class's own midnight, not UTC
  {
    const actMod2 = await import('../tools/hw-worker/src/activity.js');
    const envTz = tz => ({ DB: { prepare() { return { bind() { return { first: async () => ({ timezone: tz }) }; } }; } } });
    const t = Date.parse('2026-03-04T03:00:00Z');   // 7pm on March 3 in Los Angeles
    assertEq(new Date(await actMod2.dayStartFor(envTz('America/Los_Angeles'), 'c', t)).toISOString(), '2026-03-03T08:00:00.000Z', 'A Pacific class\'s day began at 8am UTC, not at UTC midnight');
    assertEq(new Date(await actMod2.dayStartFor(envTz('Not/AZone'), 'c', t)).toISOString(), '2026-03-03T06:00:00.000Z', 'A bad time zone falls back to the default (Chicago)');
  }

  // --- Student names on the public roster picker, and re-signing in after being archived
  {
    const rosterMod = await import('../tools/hw-worker/src/roster-join.js');
    assertEq(rosterMod.shortName('Maya Rivera'), 'Maya R.', 'shortName: first name and last initial');
    assertEq(rosterMod.shortName('Rivera, Maya'), 'Maya R.', 'shortName flips "Last, First" so no full last name is shown');
    assertEq(rosterMod.shortName('  '), 'Student', 'shortName: an empty name is just Student');
    assertEq(rosterMod.shortName('Cher'), 'Cher', 'shortName: a single name stays as it is');
    const lbMod = await import('../tools/hw-worker/src/leaderboard.js');
    assertEq(JSON.stringify(lbMod.boardNames(['Maya Rivera', 'Maya Ross', 'Sam Lee'])), JSON.stringify(['Maya R.', 'Maya R. (2)', 'Sam L.']), 'boardNames: two "Maya R." are told apart by a number, never more of the last name');
    assertEq(JSON.stringify(lbMod.boardNames(['Maya Rivera', 'Rivera, Maya'])), JSON.stringify(['Maya R.', 'Maya R. (2)']), 'boardNames: identical names get a number');

    const authMod = await import('../tools/hw-worker/src/auth.js');
    const ran = [];
    const env = { DB: { prepare(sql) { const q = sql.replace(/\s+/g, ' ').trim(); return { bind(...p) { return { async run() { ran.push({ q, p }); return { meta: { changes: 1 } }; } }; } }; } } };
    await authMod.releaseArchivedGoogleSub(env, 'cls_1', 'sub_9');
    assert(ran.length === 1 && /SET google_sub = NULL/.test(ran[0].q) && /archived_at IS NOT NULL/.test(ran[0].q) && ran[0].p.join() === 'cls_1,sub_9',
      'An archived student lets go of their Google account (only archived rows) so signing back in does not hit UNIQUE(class_id, google_sub)');
  }

  // --- Worksheets shared between teachers by a code (ws-share.js): a copy of the worksheet only, never anything about people
  {
    const sh = await import('../tools/hw-worker/src/ws-share.js');
    const code = sh.newCode();
    assert(/^[A-HJ-NP-Z2-9]{8}$/.test(code), `share codes are 8 letters and digits without 0/O/1/I (${code})`);
    assertEq(sh.normalizeCode(' abcd-efgh '), 'ABCDEFGH', 'a typed code ignores case, spaces and the dash');
    assertEq(sh.normalizeCode('ABCD-EFG0'), '', 'a code with a 0 is not a code');
    assertEq(sh.normalizeCode('ABC'), '', 'a short code is not a code');
    assertEq(sh.showCode('ABCDEFGH'), 'ABCD-EFGH', 'codes are shown in two halves');
    assertEq(JSON.stringify(sh.cleanShareSettings({ perStudent: false, maxAttempts: 3, showAnswers: 'marks', latePolicy: 'lock', gradePolicy: 'last', dueAt: 123, classId: 'c1' })),
      JSON.stringify({ perStudent: false, maxAttempts: 3, showAnswers: 'marks', latePolicy: 'lock', gradePolicy: 'last' }), 'shared settings keep only the worksheet rules (no due date, no class)');
    assertEq(JSON.stringify(sh.cleanShareSettings({ showAnswers: 'sure', maxAttempts: 500 })), '{}', 'unknown settings are dropped');

    const rows = [], teacher = { id: 't1', plan_status: 'active', plan_ends_at: null };
    const env = { DB: { prepare(sql) {
      const q = sql.replace(/\s+/g, ' ').trim();
      const run = p => {
        if (/^SELECT COUNT/.test(q)) return { n: rows.filter(r => r.teacher_id === p[0] && r.expires_at > p[1]).length };
        if (/^INSERT INTO shared_worksheets/.test(q)) { if (rows.some(r => r.code === p[0])) return { meta: { changes: 0 } }; rows.push({ code: p[0], teacher_id: p[1], title: p[2], payload_json: p[3], created_at: p[4], expires_at: p[5], copies: 0 }); return { meta: { changes: 1 } }; }
        if (/^SELECT payload_json/.test(q)) return rows.find(r => r.code === p[0]) || null;
        if (/^UPDATE shared_worksheets SET copies/.test(q)) { rows.find(r => r.code === p[0]).copies++; return { meta: { changes: 1 } }; }
        if (/^DELETE FROM shared_worksheets/.test(q)) { const i = rows.findIndex(r => r.code === p[0] && r.teacher_id === p[1]); if (i >= 0) rows.splice(i, 1); return { meta: { changes: i >= 0 ? 1 : 0 } }; }
        if (/^SELECT code, title/.test(q)) return { results: rows.filter(r => r.teacher_id === p[0] && r.expires_at > p[1]) };
        return null;   // the rate limiter: no row yet, and its writes go nowhere
      };
      return { bind: (...p) => ({ first: async () => run(p), all: async () => run(p), run: async () => run(p) || { meta: { changes: 1 } } }) };
    } } };
    const req = body => new Request('https://x.test/api/teacher/worksheet-shares', { method: 'POST', body: JSON.stringify(body) });
    const sheet = { v: 1, gv: 3, blocks: [{ id: 'b1', type: 'gen', gen: 'cadences', points: 1, opts: { count: 4 } }] };
    const auth = { teacher };

    let r = await sh.handleCreateShare(req({ title: '  Cadences  ', instructions: 'Do all', sheet, settings: { maxAttempts: 2, dueAt: 5 } }), env, auth);
    const made = await r.json();
    assert(r.status === 201 && /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(made.code), 'a worksheet can be shared and gets a code');
    assert(rows.length === 1 && !/t1|teacher/i.test(rows[0].payload_json), 'the stored copy holds no teacher information');
    assertEq((await (await sh.handleCreateShare(req({ title: '', sheet }), env, auth)).json()).code, 'INVALID_TITLE', 'a share needs a name');
    assertEq((await (await sh.handleCreateShare(req({ title: 'x', sheet: { blocks: [] } }), env, auth)).json()).code, 'INVALID_WORKSHEET', 'an empty worksheet cannot be shared');

    r = await sh.handleGetShare(new Request('https://x.test/'), env, { teacher: { id: 't2', plan_status: 'active' } }, made.code.toLowerCase());
    const got = (await r.json()).share;
    assert(r.status === 200 && got.title === 'Cadences' && got.sheet.gv === 3 && got.settings.maxAttempts === 2 && !('dueAt' in got.settings), 'a colleague adds it by code, with its version and suggested settings but no due date');
    assertEq(rows[0].copies, 1, 'adding it counts one copy');
    r = await sh.handleGetShare(new Request('https://x.test/'), env, auth, 'ZZZZ-ZZZZ');
    assert(r.status === 404, 'a wrong code is not found');
    rows[0].expires_at = 1;
    r = await sh.handleGetShare(new Request('https://x.test/'), env, auth, made.code);
    assert(r.status === 404, 'an expired share stops working');
    rows[0].expires_at = Date.now() + 1e9;
    r = await sh.handleStopShare(new Request('https://x.test/', { method: 'DELETE' }), env, { teacher: { id: 't2' } }, made.code);
    assert(r.status === 404 && rows.length === 1, 'only the teacher who shared it can stop it');
    r = await sh.handleStopShare(new Request('https://x.test/', { method: 'DELETE' }), env, auth, made.code);
    assert(r.status === 200 && rows.length === 0, 'the owner can stop sharing');
    for (let i = 0; i < sh.MAX_ACTIVE_SHARES; i++) rows.push({ code: 'C' + i, teacher_id: 't1', title: 'x', payload_json: '{}', created_at: 1, expires_at: Date.now() + 1e9, copies: 0 });
    r = await sh.handleCreateShare(req({ title: 'One more', sheet }), env, auth);
    assert(r.status === 409, `a teacher can share up to ${sh.MAX_ACTIVE_SHARES} worksheets at once`);
  }

  // --- Fail-closed SESSION_PEPPER, throttled session last_seen_at, and atomic rate-limit SQL
  {
    assertEq(cryptoMod.getPepper({ SESSION_PEPPER: 'abc' }), 'abc', 'getPepper returns configured SESSION_PEPPER');
    assertEq(cryptoMod.getPepper({ DEV_MODE: 'true' }), 'rehearsal-hw-dev-pepper', 'getPepper allows dev fallback in DEV_MODE');
    let threw = false;
    try { cryptoMod.getPepper({}); } catch { threw = true; }
    assert(threw, 'getPepper throws when SESSION_PEPPER is missing and DEV_MODE is not true');

    const pepper = 'touch-test-pepper';
    const tok = 'rt_touch_1';
    const tokHash = await cryptoMod.hashSessionToken(tok, { SESSION_PEPPER: pepper });
    const stuTok = 'rs_touch_1';
    const stuTokHash = await cryptoMod.hashSessionToken(stuTok, { SESSION_PEPPER: pepper });
    let tLastSeen = 1_000_000;
    let sLastSeen = 1_000_000;
    let nowVal = 1_060_000; // +1 min (< 5 min)
    const updates = [];
    const envTouch = {
      SESSION_PEPPER: pepper,
      __now: () => nowVal,
      DB: {
        prepare(sql) {
          const q = sql.replace(/\s+/g, ' ').trim();
          let p = [];
          const st = {
            bind(...a) { p = a; return st; },
            async first() {
              if (q.includes('FROM teacher_sessions s JOIN teachers t') && p[0] === tokHash) {
                return { id: 'tch_1', session_id: 'ts_1', ephemeral: 0, expires_at: nowVal + 1e6, session_last_seen_at: tLastSeen };
              }
              if (q.includes('FROM student_sessions ss JOIN students st') && p[0] === stuTokHash) {
                return { session_id: 'ss_1', auth_method: 'code', expires_at: nowVal + 1e6, session_last_seen_at: sLastSeen, student_id: 'stu_1', class_id: 'cls_1', display_name: 'Pat', student_archived: null, class_archived: null };
              }
              return null;
            },
            async run() {
              updates.push(q);
              if (q.startsWith('UPDATE teacher_sessions')) tLastSeen = p[0];
              if (q.startsWith('UPDATE student_sessions')) sLastSeen = p[0];
              return { meta: { changes: 1 } };
            },
          };
          return st;
        },
      },
    };
    const tReq = new Request('https://hw.example.com/api/classes', { headers: { authorization: `Bearer ${tok}` } });
    const sReq = new Request('https://hw.example.com/api/student/me', { headers: { authorization: `Bearer ${stuTok}` } });
    await authMod.requireTeacher(tReq, envTouch);
    await authMod.requireStudent(sReq, envTouch);
    assertEq(updates.length, 0, 'Fresh sessions within 5 minutes skip last_seen_at D1 writes');

    nowVal = 1_000_000 + 5 * 60 * 1000; // >= 5 min
    await authMod.requireTeacher(tReq, envTouch);
    await authMod.requireStudent(sReq, envTouch);
    assertEq(updates.length, 2, 'Stale sessions (>= 5 minutes) refresh last_seen_at in D1');
    assert(updates[0].startsWith('UPDATE teacher_sessions') && updates[1].startsWith('UPDATE student_sessions'), 'Both teacher and student sessions refreshed when stale');

    const rlQueries = [];
    const envRl = {
      __now: () => 50_000,
      DB: {
        prepare(sql) {
          const q = sql.replace(/\s+/g, ' ').trim();
          return {
            bind(...a) {
              return {
                async first() { return null; },
                async run() { rlQueries.push({ q, a }); return { meta: { changes: 1 } }; },
              };
            },
          };
        },
      },
    };
    await rateLimitMod.checkRateLimit(envRl, 'k1', 5, 60_000);
    await rateLimitMod.recordRateFailure(envRl, 'k1', 60_000);
    assertEq(rlQueries.length, 2, 'rate-limit checkRateLimit and recordRateFailure execute UPSERTs');
    assert(/ON CONFLICT\(key\) DO UPDATE SET count = CASE WHEN/.test(rlQueries[0].q), 'checkRateLimit uses atomic conditional increment');
    assert(/ON CONFLICT\(key\) DO UPDATE SET count = CASE WHEN[\s\S]*blocked_until = CASE/.test(rlQueries[1].q), 'recordRateFailure uses atomic conditional increment and block');
  }

  // --- Gradebook marks (marks.js): Excused / Absent / a typed-in score, what the average counts, and who may set them
  {
    const mk = await import('../tools/hw-worker/src/marks.js');
    const subsMod = await import('../tools/hw-worker/src/submissions.js');
    const row = (mark, score_pct = null, note = '') => ({ mark, score_pct, note, updated_at: 1 });
    assertEq(mk.averageOf([{ score: 80 }, { score: 60, mark: 'excused' }, { score: null, mark: 'absent' }, { score: null }]), 80,
      'Excused and not-yet-made-up Absent cells stay out of the average');
    assertEq(mk.averageOf([mk.markCell({ score: 40 }, row('score', 90)), { score: 70 }]), 80, 'A typed-in score replaces the turned-in one');
    assertEq(mk.averageOf([mk.markCell({ score: 75 }, row('absent'))]), 75, 'Absent work that was made up counts');
    assertEq(mk.averageOf([{ score: null, mark: 'excused' }]), null, 'Nothing to count gives no average');
    assertEq([mk.csvScore(90, row('excused')), mk.csvScore(null, row('absent')), mk.csvScore(70, row('absent')),
      mk.csvScore(null, row('score', 85)), mk.csvScore(null, undefined), mk.csvScore(64, undefined)],
      ['EX', 'AB', 70, 85, '', 64], 'CSV shows EX, AB until made up, and typed-in scores');

    // A fake class: one student, one recording assignment, one worksheet id; marks live in `saved`.
    const saved = new Map();
    const runs = [];
    const batches = [];   // recorded only: the SQL itself is checked on real SQLite in hw-schema-test.py
    const env = { __now: () => 5000, DB: { async batch(list) { batches.push(list); return []; }, prepare(sql) {
      const q = sql.replace(/\s+/g, ' ').trim();
      let p = [];
      const st = {
        get q() { return q; },
        get p() { return p; },
        bind(...a) { p = a; return st; },
        async first() {
          if (q.startsWith('SELECT * FROM classes')) return p[0] === 'cls_m' && p[1] === 'tch_m' ? { id: 'cls_m', name: 'Band', join_code: 'X' } : null;
          if (q.includes('FROM students')) return p[0] === 'stu_m' && p[1] === 'cls_m' ? { id: 'stu_m' } : null;
          if (q.includes('FROM assignments')) return ['asg_m', 'asg_2'].includes(p[0]) && p[1] === 'cls_m' ? { id: p[0] } : null;
          if (q.includes('FROM worksheet_assignments')) return p[0] === 'ws_m' && p[1] === 'cls_m' ? { id: 'ws_m' } : null;
          if (q.startsWith('SELECT note FROM grade_marks')) return saved.get(p[1]) || null;
          return null;
        },
        async all() {
          if (q.startsWith('SELECT id FROM students')) return { results: JSON.parse(p[1]).filter(id => ['stu_m', 'stu_n'].includes(id)).map(id => ({ id })) };
          if (q.includes('FROM students')) return { results: [{ id: 'stu_m', display_name: 'Pat', email: null, part: '' }, { id: 'stu_n', display_name: 'Sam', email: null, part: '' }] };
          if (q.includes('FROM assignments')) return { results: [{ id: 'asg_m', title: 'Scale', type: 'sight', grade_policy: 'best', due_at: 1, created_at: 1 }, { id: 'asg_2', title: 'Etude', type: 'sight', grade_policy: 'best', due_at: 2, created_at: 2 }] };
          if (q.includes('FROM submissions')) return { results: [
            { id: 's1', assignment_id: 'asg_m', student_id: 'stu_m', attempt_num: 1, overall_pct: 40, submitted_at: 10 },
            { id: 's2', assignment_id: 'asg_2', student_id: 'stu_m', attempt_num: 1, overall_pct: 70, submitted_at: 11 },
            { id: 's3', assignment_id: 'asg_m', student_id: 'stu_n', attempt_num: 1, overall_pct: 60, submitted_at: 12 },
          ] };
          if (q.includes('FROM grade_marks')) return { results: [...saved.entries()].map(([item_id, r]) => ({ student_id: 'stu_m', item_id, ...r })) };
          return { results: [] };
        },
        async run() {
          runs.push(q);
          if (q.startsWith('INSERT INTO grade_marks')) {
            const keep = saved.get(p[2])?.note ?? '';
            saved.set(p[2], { mark: p[4], score_pct: p[5], note: p[8] ? p[6] : keep, updated_at: p[7] });
          }
          if (q.startsWith('DELETE FROM grade_marks')) saved.delete(p[1]);
          return { meta: { changes: 1 } };
        },
      };
      return st;
    } } };
    const auth = { teacher: { id: 'tch_m', plan_status: 'active', plan_ends_at: 10 ** 13 } };
    const put = async (body, cls = 'cls_m', who = auth) => {
      const r = await mk.handleSetMark(new Request(`https://hw.example.com/api/classes/${cls}/marks`, { method: 'PUT', body: JSON.stringify(body) }), env, who, cls);
      return { status: r.status, data: JSON.parse(await r.text()) };
    };

    let r = await put({ studentId: 'stu_m', itemId: 'asg_m', mark: 'absent', note: 'Field trip' });
    assertEq([r.status, r.data.mark.mark, r.data.mark.note], [200, 'absent', 'Field trip'], 'Absent saves with a private note');
    r = await put({ studentId: 'stu_m', itemId: 'asg_m', mark: 'score', scorePct: 92 });
    assertEq([r.status, r.data.mark.scorePct, r.data.mark.note], [200, 92, 'Field trip'], 'Changing to a typed-in score keeps the note');
    r = await put({ studentId: 'stu_m', itemId: 'ws_m', mark: 'excused' });
    assertEq(r.status, 200, 'Worksheets take marks too');
    assert(runs.some(q => q.startsWith('INSERT INTO grade_marks') && q.includes('ON CONFLICT(student_id, item_id)')), 'Saving a mark again updates the one row');

    assertEq((await put({ studentId: 'stu_m', itemId: 'asg_m', mark: 'late' })).data.code, 'INVALID_MARK', 'Unknown marks are refused');
    for (const bad of [undefined, '', 101, -1, 85.5, 'abc', true, ' ', [50], '1e2']) {
      assertEq((await put({ studentId: 'stu_m', itemId: 'asg_m', mark: 'score', scorePct: bad })).data.code, 'INVALID_SCORE', `A typed-in score of ${JSON.stringify(bad)} is refused`);
    }
    assertEq((await put({ studentId: 'stu_other', itemId: 'asg_m', mark: 'excused' })).status, 404, 'A student from another class cannot be marked');
    assertEq((await put({ studentId: 'stu_m', itemId: 'asg_other', mark: 'excused' })).status, 404, 'Homework from another class cannot be marked');
    assertEq((await put({ studentId: 'stu_m', itemId: 'asg_m', mark: 'excused' }, 'cls_m', { teacher: { id: 'tch_other', plan_status: 'active', plan_ends_at: 10 ** 13 } })).status, 404,
      'Another teacher cannot mark this class');
    assertEq((await put({ studentId: 'stu_m', itemId: 'asg_m', mark: 'excused' }, 'cls_m', { teacher: { id: 'tch_m', plan_status: 'canceled' } })).status, 402,
      'A read-only plan cannot add marks');
    assertEq([...saved.keys()].sort(), ['asg_m', 'ws_m'], 'Refused requests changed nothing');

    // Many at once: one statement, checked the same way, and only students in the class.
    const before = runs.length;
    const many = { itemId: 'ws_many', studentIds: ['stu_m'], mark: 'excused' };
    assertEq((await put(many)).data.code, 'ASSIGNMENT_NOT_FOUND', 'Marking many needs homework from this class');
    assertEq((await put({ ...many, itemId: 'asg_m', studentIds: [] })).data.code, 'INVALID_STUDENTS', 'An empty list is refused');
    assertEq((await put({ ...many, itemId: 'asg_m', studentIds: ['stu_other'] })).data.code, 'STUDENTS_NOT_FOUND', 'Students from other classes cannot be marked');
    assertEq((await put({ ...many, itemId: 'asg_m', mark: 'score', scorePct: 300 })).data.code, 'INVALID_SCORE', 'A bad score is refused for many too');
    assertEq((await put({ ...many, itemId: 'asg_m' }, 'cls_m', { teacher: { id: 'tch_other', plan_status: 'active', plan_ends_at: 10 ** 13 } })).status, 404, 'Another teacher cannot mark many');
    // Each with their own mark (in-class scores): the same checks, and one bad row refuses the whole list.
    const each = entries => put({ itemId: 'asg_m', entries });
    assertEq((await each([])).data.code, 'INVALID_STUDENTS', 'An empty list of scores is refused');
    assertEq((await each('stu_m')).data.code, 'INVALID_STUDENTS', 'Scores must be a list');
    assertEq((await each([{ studentId: 'stu_n', mark: 'excused' }, { studentId: 'stu_m', mark: 'score', scorePct: 101 }])).data.code, 'INVALID_SCORE', 'One bad score refuses the list');
    assertEq((await each([null, { studentId: 'stu_m', mark: 'late' }])).data.code, 'INVALID_MARK', 'One unknown mark refuses the list');
    assertEq(runs.length, before, 'Refused lists changed nothing');
    r = await each([{ studentId: 'stu_m', mark: 'score', scorePct: 90 }, { studentId: 'stu_n', mark: null }, { studentId: 'stu_other', mark: 'excused' }]);
    assertEq([r.status, r.data.count, batches.length], [200, 2, 1], 'Scores and clears go in one batch, skipping students from other classes');
    assertEq(JSON.parse(batches[0].find(b => b.q.startsWith('INSERT')).p.at(-1)), [{ studentId: 'stu_m', mark: 'score', scorePct: 90 }], 'Only real scores are written');
    assertEq(JSON.parse(batches[0].find(b => b.q.startsWith('DELETE')).p.at(-1)), ['stu_n'], 'A blank clears that student only');

    // The gradebook: Pat has 40 on Scale (typed-in 92 replaces it) and 70 on Etude; Sam has 60 on Scale only.
    const gb = async () => JSON.parse(await (await subsMod.handleGetGradebook(new Request('https://hw.example.com/api/classes/cls_m/gradebook'), env, auth, 'cls_m')).text());
    let g = await gb();
    let pat = g.students.find(s => s.id === 'stu_m');
    assertEq([pat.cells.asg_m.mark, pat.cells.asg_m.score, pat.cells.asg_m.status, pat.cells.asg_m.markNote], ['score', 92, 'graded', 'Field trip'],
      'The gradebook cell shows the typed-in score, the turned-in status and the private note');
    assertEq(pat.averagePct, 81, 'The average uses the typed-in score (92 and 70)');
    assertEq(g.students.find(s => s.id === 'stu_n').averagePct, 60, "Another student's average is untouched");

    await put({ studentId: 'stu_m', itemId: 'asg_2', mark: 'excused' });
    pat = (await gb()).students.find(s => s.id === 'stu_m');
    assertEq([pat.cells.asg_2.mark, pat.cells.asg_2.score, pat.averagePct], ['excused', 70, 92], 'Excused work keeps its score on view but leaves the average');

    r = await put({ studentId: 'stu_m', itemId: 'asg_m', mark: null });
    assertEq([r.status, r.data.mark], [200, null], 'Clear mark removes it');
    pat = (await gb()).students.find(s => s.id === 'stu_m');
    assertEq([pat.cells.asg_m.mark, pat.cells.asg_m.score, pat.averagePct], [undefined, 40, 40], 'A cleared cell goes back to the turned-in score');

    const csv = await (await subsMod.handleExportGradebookCsv(new Request('https://hw.example.com/api/classes/cls_m/gradebook.csv'), env, auth, 'cls_m')).text();
    const patLine = csv.split('\r\n').find(l => l.startsWith('Pat'));
    assertEq(patLine, 'Pat,,,40,EX,40', 'The CSV shows EX and leaves it out of the average');
  }

  // --- Recipients (recipients.js): work for chosen parts or students stays with them; late recordings are marked
  {
    const rc = await import('../tools/hw-worker/src/recipients.js');
    const am = await import('../tools/hw-worker/src/assignments.js');
    const subsMod = await import('../tools/hw-worker/src/submissions.js');
    const cfgOf = c => am.sanitizeAssignmentConfig('sight', 'practice', c);
    assertEq(cfgOf({ targetGroup: 'parts', targetParts: [' Trumpet ', 'trumpet', 'Horn', 5], targetStudents: ['x'] }).config.targetParts, ['trumpet', 'Horn'], 'Parts are tidied and repeats dropped');
    assertEq(cfgOf({ targetGroup: 'parts', targetParts: ['Horn'], targetStudents: ['x'] }).config.targetStudents, undefined, 'A leftover student list is dropped');
    assertEq([cfgOf({ targetGroup: 'parts' }).ok, cfgOf({ targetGroup: 'students', targetStudents: [] }).ok, cfgOf({ targetGroup: 'percussion' }).ok, cfgOf({}).ok],
      [false, false, true, true], 'An empty list is refused; the older choices still save');
    const kid = (student_id, part, is_test = 0) => ({ student_id, part, is_test, class_id: 'c1' });
    const parts = { targetGroup: 'parts', targetParts: ['Trumpet'] }, kids = { targetGroup: 'students', targetStudents: ['s1'] };
    assertEq([rc.isRecipient(parts, kid('s1', 'TRUMPET ')), rc.isRecipient(parts, kid('s1', 'Flute')), rc.isRecipient(parts, kid('s1', '')), rc.isRecipient(parts, kid('t', '', 1))],
      [true, false, false, true], 'Parts match by name; the Test Student sees everything');
    assertEq([rc.isRecipient(kids, kid('s1', '')), rc.isRecipient(kids, kid('s2', '')), rc.isRecipient({ targetGroup: 'percussion' }, kid('s2', 'Flute')), rc.isRecipient({}, kid('s2', ''))],
      [true, false, true, true], 'Chosen students only; older choices are left to the student page');

    const rows = [
      { id: 'a_all', title: 'All', type: 'sight', mode: 'practice', class_id: 'c1', published: 1, config_json: '{}', due_at: 100, created_at: 1 },
      { id: 'a_kids', title: 'Kids', type: 'sight', mode: 'practice', class_id: 'c1', published: 1, config_json: JSON.stringify(kids), due_at: 100, created_at: 2 },
      { id: 'a_kept', title: 'Kept', type: 'sight', mode: 'practice', class_id: 'c1', published: 1, config_json: JSON.stringify(kids), due_at: null, created_at: 3 },
    ];
    const takes = [
      { id: 'k1', assignment_id: 'a_kept', student_id: 's2', attempt_num: 1, overall_pct: 50, submitted_at: 50, teacher_comment: '' },
      { id: 'k2', assignment_id: 'a_all', student_id: 's2', attempt_num: 1, overall_pct: 60, submitted_at: 101, teacher_comment: 'Nice' },
      { id: 'k3', assignment_id: 'a_all', student_id: 's1', attempt_num: 1, overall_pct: 60, submitted_at: 99, teacher_comment: '' },
      { id: 'k4', assignment_id: 'a_all', student_id: 's1', attempt_num: 2, overall_pct: 90, submitted_at: 150, teacher_comment: '' },
    ];
    const env = { __now: () => 5000, DB: { prepare(sql) {
      const q = sql.replace(/\s+/g, ' ').trim();
      let p = [];
      const st = {
        bind(...a) { p = a; return st; },
        async first() {
          if (q.startsWith('SELECT * FROM classes')) return { id: 'c1', name: 'Band', join_code: 'X' };
          if (q.includes('FROM assignments')) return rows.find(r => r.id === p[0]) || null;
          if (q.startsWith('SELECT 1 AS n FROM submissions')) return takes.some(t => t.assignment_id === p[0] && t.student_id === p[1]) ? { n: 1 } : null;
          return null;
        },
        async all() {
          if (q.startsWith('SELECT id FROM students')) return { results: [{ id: 's1' }, { id: 's2' }] };
          if (q.includes('FROM students')) return { results: [{ id: 's1', display_name: 'Ann', part: 'Trumpet' }, { id: 's2', display_name: 'Ben', part: 'Flute' }] };
          if (q.includes('FROM assignments')) return { results: rows };
          if (q.includes('FROM submissions')) return { results: q.includes('student_id = ?') ? takes.filter(t => p.includes(t.student_id)) : takes };
          return { results: [] };
        },
      };
      return st;
    } } };
    const list = async s => JSON.parse(await (await am.handleStudentListAssignments(new Request('https://hw.example.com/x'), env, { student: s })).text()).assignments;
    const get = async (s, id) => (await am.handleStudentGetAssignment(new Request('https://hw.example.com/x'), env, { student: s }, id)).status;
    const forAnn = await list(kid('s1', 'Trumpet')), forBen = await list(kid('s2', 'Flute'));
    assertEq(forAnn.map(a => a.id), ['a_all', 'a_kids', 'a_kept'], 'A chosen student sees their work');
    assertEq(forBen.map(a => a.id), ['a_all', 'a_kept'], 'Others do not, except work they already did');
    assert(!JSON.stringify([forAnn, forBen]).includes('targetStudents'), 'Students never receive the list of who was chosen');
    assertEq([await get(kid('s1', ''), 'a_kids'), await get(kid('s2', ''), 'a_kids'), await get(kid('s2', ''), 'a_kept')], [200, 404, 200], 'Opening it directly follows the same rule');
    assertEq((await subsMod.handleStartAttempt(new Request('https://hw.example.com/x', { method: 'POST', body: '{}' }), env, { student: kid('s2', '') }, 'a_kids')).status, 404, 'Nor can they start a try');
    assertEq((await rc.keepClassStudents(env, { targetGroup: 'students', targetStudents: ['s1', 'other'] }, 'c1')).config.targetStudents, ['s1'], 'Students from another class are dropped');
    assert(!!(await rc.keepClassStudents(env, { targetGroup: 'students', targetStudents: ['other'] }, 'c1')).error, 'A list with nobody in the class is refused');

    // An app from before this feature saves "everyone": the private list stays unless a newer app changes it.
    assertEq(rc.keepOldAppRecipients({ targetGroup: 'all', bpm: 90 }, kids, false), { targetGroup: 'students', bpm: 90, targetParts: undefined, targetStudents: ['s1'] }, 'An older app cannot open private work to the class');
    assertEq(rc.keepOldAppRecipients({ targetGroup: 'all' }, kids, true).targetGroup, 'all', 'A newer app can');
    assertEq(rc.keepOldAppRecipients({ targetGroup: 'winds' }, { targetGroup: 'all' }, false).targetGroup, 'winds', 'Ordinary edits from older apps are untouched');

    const auth = { teacher: { id: 't1', plan_status: 'active', plan_ends_at: 10 ** 13 } };
    const g = JSON.parse(await (await subsMod.handleGetGradebook(new Request('https://hw.example.com/x'), env, auth, 'c1')).text());
    const late = id => g.students.find(s => s.id === id).cells.a_all.late;
    assertEq([late('s1'), late('s2')], [false, true], 'Late goes by the first try');
    const csv = await (await subsMod.handleExportGradebookCsv(new Request('https://hw.example.com/x?assignmentId=a_all'), env, auth, 'c1')).text();
    assert(csv.includes('Late. Nice'), 'The one-assignment CSV says Late beside the comment');
  }

  // ---------- In-class grades (in-class.js): a column with nothing to turn in, never published to students
  {
    const am = await import('../tools/hw-worker/src/assignments.js');
    const db = new Map();
    const COLS = ['id', 'class_id', 'teacher_id', 'title', 'instructions', 'type', 'mode', 'config_json', 'due_at', 'max_attempts', 'grade_policy', 'published', 'created_at', 'updated_at'];
    const env = { __now: () => 5000, DB: { prepare(sql) {
      const q = sql.replace(/\s+/g, ' ').trim();
      let p = [];
      const st = {
        bind(...a) { p = a; return st; },
        async first() { return q.includes('FROM classes') ? { id: 'c1' } : db.get(p[0]) || null; },
        async all() { return { results: [] }; },
        async run() {
          if (q.startsWith('INSERT INTO assignments')) db.set(p[0], Object.fromEntries(COLS.map((c, i) => [c, p[i]])));
          if (q.startsWith('UPDATE assignments')) q.match(/SET (.*) WHERE/)[1].split(', ').forEach((c, i) => { db.get(p.at(-2))[c.split(' ')[0]] = p[i]; });
          return {};
        },
      };
      return st;
    } } };
    const auth = { teacher: { id: 't1', plan_status: 'active', plan_ends_at: 10 ** 13 } };
    const send = async (fn, id, body) => JSON.parse(await (await fn(new Request('https://hw.example.com/x', { method: 'POST', body: JSON.stringify(body) }), env, auth, id)).text());
    const make = body => send(am.handleCreateAssignment, 'c1', { title: 'Playing test', type: 'audio', published: true, ...body });
    const edit = (id, body) => send(am.handleUpdateAssignment, id, body);

    let a = (await make({ config: { inClass: { points: 20, extra: 1 } } })).assignment;
    assertEq([a.published, a.config.inClass], [false, { points: 20 }], 'An in-class grade is never published, even when asked');
    assertEq((await edit(a.id, { published: true })).assignment.published, false, 'Nor can it be published later');
    a = (await edit(a.id, { title: 'Scales', config: { targetGroup: 'all' } })).assignment;
    assertEq([a.title, a.config.inClass], ['Scales', { points: 20 }], 'An edit that leaves it out keeps it an in-class grade');
    a = (await edit(a.id, { config: null, published: true })).assignment;
    assertEq([a.published, a.config.inClass], [false, { points: 20 }], 'Nor does an empty config undo it');
    assertEq((await edit(a.id, { config: { inClass: { points: 25 } } })).assignment.config.inClass, { points: 25 }, 'Its points can change');
    for (const points of [0, 101, 2.5, 'x', undefined]) assertEq((await make({ config: { inClass: { points } } })).code, 'INVALID_CONFIG', `Out of ${points} is refused`);
    assertEq((await make({ type: 'sight', config: { inClass: { points: 5 } } })).code, 'INVALID_CONFIG', 'Sight reading cannot be an in-class grade');
    const hw = (await make({ config: {} })).assignment;
    assertEq([hw.published, 'inClass' in hw.config], [true, false], 'Ordinary homework is unchanged');
    const same = (await edit(hw.id, { config: { inClass: { points: 5 } }, published: true })).assignment;
    assertEq([same.published, 'inClass' in same.config], [true, false], 'Homework never turns into an in-class grade');

    // Each student gets their own results in a separate list, never the teacher's note or who else it was for.
    const { studentInClass } = await import('../tools/hw-worker/src/in-class.js');
    const ic = (id, config) => ({ id, title: id, due_at: 9000, config_json: JSON.stringify(config) });
    const rows = [ic('test', { inClass: { points: 20 }, targetStudents: ['s1', 's9'] }), ic('blank', { inClass: { points: 5 } }), ic('draft', { note: '"inClass":{' })];
    const marksOf = { s1: [{ item_id: 'test', mark: 'score', score_pct: 90, note: 'private' }, { item_id: 'draft', mark: 'excused' }], s2: [{ item_id: 'test', mark: 'absent', score_pct: null }], s3: [] };
    let broken = false;
    const kidEnv = { __now: () => 5000, DB: { prepare(sql) {
      let p = [];
      const st = { bind(...a) { p = a; return st; }, async all() {
        if (sql.includes('FROM grade_marks')) return { results: marksOf[p[0]] };
        if (sql.includes('published = 0')) { if (broken) throw new Error('down'); return { results: rows }; }
        return { results: [] };
      } };
      return st;
    } } };
    const home = async id => JSON.parse(await (await am.handleStudentListAssignments(new Request('https://hw.example.com/x'), kidEnv, { student: { student_id: id, class_id: 'c1' } })).text());
    const mine = await home('s1');
    assertEq([mine.assignments, mine.inClassGrades], [[], [{ id: 'test', title: 'test', date: 9000, points: 20, mark: 'score', markScorePct: 90 }]], 'A student gets their own in-class score, apart from homework; blanks and drafts stay out');
    assertEq((await home('s2')).inClassGrades.map(g => [g.mark, g.markScorePct]), [['absent', null]], 'Another student gets only theirs');
    assertEq([(await home('s3')).inClassGrades, await studentInClass(kidEnv, 'c1', new Map())], [[], []], 'Nothing graded, nothing listed');
    broken = true;
    assertEq([(await home('s1')).ok, (await home('s1')).inClassGrades], [true, []], 'Trouble reading them never blocks the homework list');
  }

  // ---------- Unsubmit & Reassign (worksheets + regular assignments)
  {
    const wsMod = await import('../tools/hw-worker/src/worksheets.js');
    const subsMod = await import('../tools/hw-worker/src/submissions.js');
    const deletedAudio = [];
    const queries = [];
    const env = {
      BUCKET: { delete: async k => { deletedAudio.push(k); } },
      DB: {
        prepare(sql) {
          return {
            bind(...args) {
              return {
                async first() {
                  queries.push({ op: 'first', sql, args });
                  if (sql.includes('FROM worksheet_assignments WHERE id = ? AND teacher_id = ?')) {
                    return args[0] === 'ws_u' && args[1] === 'tch_u' ? { id: 'ws_u', class_id: 'cls_u', teacher_id: 'tch_u' } : null;
                  }
                  if (sql.includes('FROM students WHERE id = ? AND class_id = ?')) {
                    return args[0] === 'stu_u' && args[1] === 'cls_u' ? { id: 'stu_u', class_id: 'cls_u' } : null;
                  }
                  if (sql.includes('SELECT id FROM worksheet_submissions WHERE id = ? AND assignment_id = ?')) {
                    return args[0] === 'wss_1' && args[1] === 'ws_u' ? { id: 'wss_1' } : null;
                  }
                  if (sql.includes('FROM submissions s') && sql.includes('JOIN classes c')) {
                    return args[0] === 'sub_u1' && args[1] === 'tch_u'
                      ? { id: 'sub_u1', assignment_id: 'asg_u', student_id: 'stu_u', attempt_num: 1, attempt_start_id: 'att_u1', audio_r2_key: 'aud_1', teacher_id: 'tch_u' }
                      : null;
                  }
                  if (sql.includes('FROM assignments WHERE id = ? AND teacher_id = ?')) {
                    return args[0] === 'asg_u' && args[1] === 'tch_u' ? { id: 'asg_u', class_id: 'cls_u', teacher_id: 'tch_u' } : null;
                  }
                  return null;
                },
                async all() {
                  queries.push({ op: 'all', sql, args });
                  if (sql.includes('SELECT id, audio_r2_key FROM submissions WHERE assignment_id = ? AND student_id = ?')) {
                    return { results: [{ id: 'sub_u1', audio_r2_key: 'aud_1' }, { id: 'sub_u2', audio_r2_key: null }] };
                  }
                  return { results: [] };
                },
                async run() {
                  queries.push({ op: 'run', sql, args });
                  return { meta: { changes: 2 } };
                },
              };
            },
          };
        },
      },
    };
    const auth = { teacher: { id: 'tch_u', plan_status: 'active', plan_ends_at: 10 ** 13 } };
    const req = () => new Request('https://hw.example.com/api/test', { method: 'DELETE' });

    // Worksheet reassign (all tries for student)
    let r = await wsMod.handleDeleteWorksheetStudentSubmissions(req(), env, auth, 'ws_u', 'stu_u');
    assertEq(r.status, 200, 'Reassigning worksheet for a student returns 200');
    assert(queries.some(q => q.op === 'run' && q.sql.includes('DELETE FROM worksheet_submissions WHERE assignment_id = ? AND student_id = ?')), 'Deletes all worksheet tries for student');
    r = await wsMod.handleDeleteWorksheetStudentSubmissions(req(), env, auth, 'ws_u', 'stu_other');
    assertEq(r.status, 404, 'Reassigning worksheet for student not in class returns 404');

    // Worksheet single-try unsubmit
    r = await wsMod.handleDeleteWorksheetSubmission(req(), env, auth, 'ws_u', 'wss_1');
    assertEq(r.status, 200, 'Deleting a single worksheet try returns 200');
    r = await wsMod.handleDeleteWorksheetSubmission(req(), env, auth, 'ws_u', 'wss_missing');
    assertEq(r.status, 404, 'Deleting a missing worksheet try returns 404');

    // Regular assignment single-try unsubmit clears attempt_starts too
    queries.length = 0; deletedAudio.length = 0;
    r = await subsMod.handleDeleteSubmission(req(), env, auth, 'sub_u1');
    assertEq(r.status, 200, 'Deleting a single assignment submission returns 200');
    assertEq(deletedAudio, ['aud_1'], 'Single submission delete cleans up R2 audio');
    assert(queries.some(q => q.op === 'run' && q.sql.includes('DELETE FROM attempt_starts WHERE id = ?') && q.args[0] === 'att_u1'), 'Single submission delete cleans up attempt_starts');

    // Regular assignment reassign (all tries for student)
    queries.length = 0; deletedAudio.length = 0;
    r = await subsMod.handleDeleteAssignmentStudentSubmissions(req(), env, auth, 'asg_u', 'stu_u');
    assertEq(r.status, 200, 'Reassigning regular assignment for a student returns 200');
    assertEq(deletedAudio, ['aud_1'], 'Reassigning assignment cleans up R2 audio for all tries');
    assert(queries.some(q => q.op === 'run' && q.sql.includes('DELETE FROM submissions WHERE assignment_id = ? AND student_id = ?')), 'Deletes all submissions for student');
    assert(queries.some(q => q.op === 'run' && q.sql.includes('DELETE FROM attempt_starts WHERE assignment_id = ? AND student_id = ?')), 'Deletes all attempt_starts for student');
  }

  console.log(`hw-worker-unit: ALL ${passed} assertions passed (${failed} failed)`);
}

await main();
