/* DiffLens formatters: JSON (number-safe), XML (tolerant text-based), PL/SQL unwrap */
(function (root) {
  'use strict';

  /* =========================== JSON =========================== */
  function parseJSON(src) {
    const n = src.length;
    let i = src.charCodeAt(0) === 0xfeff ? 1 : 0;

    function fail(msg, pos) {
      pos = pos === undefined ? i : pos;
      let line = 1, col = 1;
      for (let k = 0; k < pos && k < n; k++) { if (src[k] === '\n') { line++; col = 1; } else col++; }
      const e = new Error(msg + ' (line ' + line + ', column ' + col + ')');
      e.pos = pos; e.line = line; e.col = col; e.short = msg;
      throw e;
    }
    const near = () => (i >= n ? 'end of input' : "'" + src[i] + "'");
    function ws() {
      while (i < n) { const c = src.charCodeAt(i); if (c === 32 || c === 9 || c === 10 || c === 13) i++; else break; }
    }
    function str() {
      const start = i;
      i++;
      while (i < n) {
        const c = src[i];
        if (c === '"') { i++; return src.slice(start, i); }
        if (c === '\\') {
          const e = src[i + 1];
          if (e === 'u') {
            if (!/^[0-9a-fA-F]{4}$/.test(src.slice(i + 2, i + 6))) fail('Invalid \\u escape in string', i);
            i += 6; continue;
          }
          if (!e || '"\\/bfnrt'.indexOf(e) < 0) fail('Invalid escape sequence in string', i);
          i += 2; continue;
        }
        if (c.charCodeAt(0) < 0x20) fail('Unescaped line break or control character in string', i);
        i++;
      }
      fail('String is missing its closing double quote', start);
    }
    const NUM = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
    function value(depth) {
      if (depth > 1500) fail('Nesting is too deep');
      ws();
      if (i >= n) fail('Unexpected end of input');
      const c = src[i];
      if (c === '{') {
        i++;
        const items = [];
        ws();
        if (src[i] === '}') { i++; return { t: 'o', v: items }; }
        for (;;) {
          ws();
          if (src[i] === '}' ) fail("Unexpected '}' (is there a trailing comma?)");
          if (src[i] !== '"') fail(src[i] === "'" ? 'Property names must use double quotes' : 'Expected a property name in double quotes but found ' + near());
          const k = str();
          ws();
          if (src[i] !== ':') fail("Expected ':' after the property name but found " + near());
          i++;
          items.push([k, value(depth + 1)]);
          ws();
          if (src[i] === ',') { i++; continue; }
          if (src[i] === '}') { i++; return { t: 'o', v: items }; }
          fail("Expected ',' or '}' but found " + near());
        }
      }
      if (c === '[') {
        i++;
        const items = [];
        ws();
        if (src[i] === ']') { i++; return { t: 'a', v: items }; }
        for (;;) {
          ws();
          if (src[i] === ']') fail("Unexpected ']' (is there a trailing comma?)");
          items.push(value(depth + 1));
          ws();
          if (src[i] === ',') { i++; continue; }
          if (src[i] === ']') { i++; return { t: 'a', v: items }; }
          fail("Expected ',' or ']' but found " + near());
        }
      }
      if (c === '"') return { t: 's', raw: str() };
      if (c === "'") fail('Strings must use double quotes, not single quotes');
      if (c === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) fail('Comments are not allowed in JSON');
      if (c === '-' || (c >= '0' && c <= '9')) {
        NUM.lastIndex = i;
        const m = NUM.exec(src);
        if (!m) fail('Invalid number');
        i += m[0].length;
        return { t: 'n', raw: m[0] };
      }
      for (const lit of ['true', 'false', 'null']) {
        if (src.startsWith(lit, i)) { i += lit.length; return { t: 'l', raw: lit }; }
      }
      fail('Unexpected ' + near());
    }

    const v = value(0);
    ws();
    if (i < n) fail('Unexpected ' + near() + ' after the end of the JSON value');
    return v;
  }

  function stringifyJSON(ast, o) {
    o = o || {};
    const indent = o.minify ? '' : (o.indent === undefined ? '  ' : o.indent);
    const colon = o.minify ? ':' : ': ';
    const out = [];
    const nl = (lvl) => (o.minify ? '' : '\n' + indent.repeat(lvl));
    function w(node, lvl) {
      if (node.t === 's' || node.t === 'n' || node.t === 'l') { out.push(node.raw); return; }
      if (node.t === 'a') {
        if (!node.v.length) { out.push('[]'); return; }
        out.push('[');
        node.v.forEach((x, k) => { out.push((k ? ',' : '') + nl(lvl + 1)); w(x, lvl + 1); });
        out.push(nl(lvl) + ']');
        return;
      }
      let items = node.v;
      if (!items.length) { out.push('{}'); return; }
      if (o.sort) {
        items = items.map((p) => ({ p, k: JSON.parse(p[0]) }));
        items.sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0));
        items = items.map((x) => x.p);
      }
      out.push('{');
      items.forEach((p, k) => { out.push((k ? ',' : '') + nl(lvl + 1) + p[0] + colon); w(p[1], lvl + 1); });
      out.push(nl(lvl) + '}');
    }
    w(ast, 0);
    return out.join('');
  }

  /* =========================== XML =========================== */
  const XML_TOKEN = /(<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<![A-Za-z][^>[]*(?:\[[\s\S]*?\][^>]*)?>|<\/?(?:[^>"']|"[^"]*"|'[^']*')+>)/;

  function formatXML(src, o) {
    o = o || {};
    const indent = o.indent === undefined ? '  ' : o.indent;
    const parts = src.replace(/^\uFEFF/, '').split(XML_TOKEN);
    const items = [];
    parts.forEach((p, k) => {
      if (k % 2 === 0) {
        const m = p.replace(/\s+/g, ' ');
        const t = m.trim();
        if (t) items.push({ k: 'text', s: t, m });
        return;
      }
      let kind = 'other';
      if (p[1] === '/') kind = 'close';
      else if (p[1] !== '!' && p[1] !== '?') kind = /\/>$/.test(p) ? 'self' : 'open';
      const m = /^<\/?([^\s>/]+)/.exec(p);
      items.push({ k: kind, s: p, name: m ? m[1] : '' });
    });

    if (o.minify) return items.map((x) => (x.k === 'text' ? x.m : x.s)).join('');

    const lines = [];
    let lvl = 0;
    const pad = () => indent.repeat(lvl);
    for (let k = 0; k < items.length; k++) {
      const it = items[k];
      if (it.k === 'open') {
        const a = items[k + 1], b = items[k + 2];
        if (a && a.k === 'text' && b && b.k === 'close' && b.name === it.name) { lines.push(pad() + it.s + a.s + b.s); k += 2; continue; }
        if (a && a.k === 'close' && a.name === it.name) { lines.push(pad() + it.s + a.s); k += 1; continue; }
        lines.push(pad() + it.s);
        lvl++;
      } else if (it.k === 'close') {
        lvl = Math.max(0, lvl - 1);
        lines.push(pad() + it.s);
      } else lines.push(pad() + it.s);
    }
    return lines.join('\n');
  }

  /* =========================== PL/SQL unwrap =========================== */
  // Byte substitution table used by Oracle's wrap utility (10g and later).
  const TABLE = [
    0x3d, 0x65, 0x85, 0xb3, 0x18, 0xdb, 0xe2, 0x87, 0xf1, 0x52, 0xab, 0x63, 0x4b, 0xb5, 0xa0, 0x5f,
    0x7d, 0x68, 0x7b, 0x9b, 0x24, 0xc2, 0x28, 0x67, 0x8a, 0xde, 0xa4, 0x26, 0x1e, 0x03, 0xeb, 0x17,
    0x6f, 0x34, 0x3e, 0x7a, 0x3f, 0xd2, 0xa9, 0x6a, 0x0f, 0xe9, 0x35, 0x56, 0x1f, 0xb1, 0x4d, 0x10,
    0x78, 0xd9, 0x75, 0xf6, 0xbc, 0x41, 0x04, 0x81, 0x61, 0x06, 0xf9, 0xad, 0xd6, 0xd5, 0x29, 0x7e,
    0x86, 0x9e, 0x79, 0xe5, 0x05, 0xba, 0x84, 0xcc, 0x6e, 0x27, 0x8e, 0xb0, 0x5d, 0xa8, 0xf3, 0x9f,
    0xd0, 0xa2, 0x71, 0xb8, 0x58, 0xdd, 0x2c, 0x38, 0x99, 0x4c, 0x48, 0x07, 0x55, 0xe4, 0x53, 0x8c,
    0x46, 0xb6, 0x2d, 0xa5, 0xaf, 0x32, 0x22, 0x40, 0xdc, 0x50, 0xc3, 0xa1, 0x25, 0x8b, 0x9c, 0x16,
    0x60, 0x5c, 0xcf, 0xfd, 0x0c, 0x98, 0x1c, 0xd4, 0x37, 0x6d, 0x3c, 0x3a, 0x30, 0xe8, 0x6c, 0x31,
    0x47, 0xf5, 0x33, 0xda, 0x43, 0xc8, 0xe3, 0x5e, 0x19, 0x94, 0xec, 0xe6, 0xa3, 0x95, 0x14, 0xe0,
    0x9d, 0x64, 0xfa, 0x59, 0x15, 0xc5, 0x2f, 0xca, 0xbb, 0x0b, 0xdf, 0xf2, 0x97, 0xbf, 0x0a, 0x76,
    0xb4, 0x49, 0x44, 0x5a, 0x1d, 0xf0, 0x00, 0x96, 0x21, 0x80, 0x7f, 0x1a, 0x82, 0x39, 0x4f, 0xc1,
    0xa7, 0xd7, 0x0d, 0xd1, 0xd8, 0xff, 0x13, 0x93, 0x70, 0xee, 0x5b, 0xef, 0xbe, 0x09, 0xb9, 0x77,
    0x72, 0xe7, 0xb2, 0x54, 0xb7, 0x2a, 0xc7, 0x73, 0x90, 0x66, 0x20, 0x0e, 0x51, 0xed, 0xf8, 0x7c,
    0x8f, 0x2e, 0xf4, 0x12, 0xc6, 0x2b, 0x83, 0xcd, 0xac, 0xcb, 0x3b, 0xc4, 0x4e, 0xc0, 0x69, 0x36,
    0x62, 0x02, 0xae, 0x88, 0xfc, 0xaa, 0x42, 0x08, 0xa6, 0x45, 0x57, 0xd3, 0x9a, 0xbd, 0xe1, 0x23,
    0x8d, 0x92, 0x4a, 0x11, 0x89, 0x74, 0x6b, 0x91, 0xfb, 0xfe, 0xc9, 0x01, 0xea, 0x1b, 0xf7, 0xce,
  ];
  const INVERSE = new Array(256);
  TABLE.forEach((v, k) => { INVERSE[v] = k; });
  const tableOk = TABLE.length === 256 && new Set(TABLE).size === 256;

  const HEADER = /^(\s*(?:create\s+(?:or\s+replace\s+)?(?:(?:non)?editionable\s+)?)?)(package\s+body|package|procedure|function|type\s+body|type|trigger)\s+(.+?)\s+wrapped\s*$/i;

  function b64decode(s) {
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error('The wrapped body contains characters that are not valid base64.');
    if (typeof atob === 'function') {
      const bin = atob(s);
      const u = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k);
      return u;
    }
    return new Uint8Array(Buffer.from(s, 'base64'));
  }

  async function inflate(u8) {
    const ds = new DecompressionStream('deflate');
    const w = ds.writable.getWriter();
    w.write(u8).catch(() => {});
    w.close().catch(() => {});
    return new Uint8Array(await new Response(ds.readable).arrayBuffer());
  }

  async function decodeUnit(bodyLines) {
    const pairAt = bodyLines.findIndex((l) => /^[0-9a-f]+\s+[0-9a-f]+\s*$/i.test(l));
    if (pairAt < 0) throw new Error('This block does not look like Oracle 10g+ wrapped code (the header lines were not found).');
    const b64 = bodyLines.slice(pairAt + 1).map((l) => l.trim()).join('');
    if (!b64) throw new Error('The wrapped body is empty.');
    const bytes = b64decode(b64);
    if (bytes.length <= 21) throw new Error('The wrapped body is too short to contain code.');
    const data = bytes.subarray(20);
    let lastErr;
    for (const map of [TABLE, INVERSE]) {
      try {
        const mapped = new Uint8Array(data.length);
        for (let k = 0; k < data.length; k++) mapped[k] = map[data[k]];
        const raw = await inflate(mapped);
        return new TextDecoder('utf-8').decode(raw).replace(/\0+$/, '');
      } catch (e) { lastErr = e; }
    }
    throw new Error('Could not decompress this block. It may be truncated, edited, or wrapped by an unsupported version. (' + (lastErr && lastErr.message ? lastErr.message : 'decode error') + ')');
  }

  function lowerOutsideLiterals(s) {
    let out = '', i = 0;
    const n = s.length;
    while (i < n) {
      const c = s[i];
      if ((c === 'q' || c === 'Q') && s[i + 1] === "'" && i + 2 < n && (i === 0 || !/[A-Za-z0-9_$#]/.test(s[i - 1])) && !/\s/.test(s[i + 2])) {
        const open = s[i + 2];
        const close = ({ '[': ']', '{': '}', '(': ')', '<': '>' })[open] || open;
        const end = s.indexOf(close + "'", i + 3);
        if (end >= 0) { out += s.slice(i, end + 2); i = end + 2; continue; }
      }
      if (c === "'") {
        let j = i + 1;
        while (j < n) { if (s[j] === "'") { if (s[j + 1] === "'") { j += 2; continue; } break; } j++; }
        out += s.slice(i, j + 1); i = j + 1; continue;
      }
      if (c === '"') { let j = s.indexOf('"', i + 1); if (j < 0) j = n - 1; out += s.slice(i, j + 1); i = j + 1; continue; }
      if (c === '-' && s[i + 1] === '-') { let j = s.indexOf('\n', i); if (j < 0) j = n; out += s.slice(i, j); i = j; continue; }
      if (c === '/' && s[i + 1] === '*') { let j = s.indexOf('*/', i + 2); j = j < 0 ? n : j + 2; out += s.slice(i, j); i = j; continue; }
      out += c.toLowerCase(); i++;
    }
    return out;
  }

  async function unwrapPlsql(text, o) {
    o = o || {};
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    const errors = [];
    let units = 0;
    for (let i = 0; i < lines.length;) {
      const m = HEADER.exec(lines[i]);
      if (!m) { out.push(lines[i]); i++; continue; }
      let j = i + 1;
      while (j < lines.length && lines[j].trim() !== '/' && !HEADER.test(lines[j])) j++;
      const body = lines.slice(i + 1, j).filter((l) => l.trim() !== '');
      const label = m[2].replace(/\s+/g, ' ').toUpperCase() + ' ' + m[3];
      try {
        let src = await decodeUnit(body);
        src = src.replace(/^\s+/, '');
        const kind = m[2].replace(/\s+/g, '\\s+');
        const startsWithKind = new RegExp('^' + kind + '\\b', 'i').test(src);
        const full = startsWithKind ? m[1] + src : m[1] + m[2].toUpperCase() + ' ' + m[3] + '\n' + src;
        out.push(o.lowercase ? lowerOutsideLiterals(full) : full);
        units++;
      } catch (e) {
        errors.push(label + ': ' + e.message);
        out.push(lines[i]);
        body.forEach((l) => out.push(l));
      }
      i = j;
    }
    return { text: out.join('\n'), units, errors };
  }


  /* ---------- PL/SQL wrap (experimental: reverse of unwrap) ---------- */
  function sha1(bytes) {
    const rotl = (x, n) => ((x << n) | (x >>> (32 - n))) >>> 0;
    const len = bytes.length;
    const total = (((len + 8) >> 6) + 1) << 6;
    const m = new Uint8Array(total);
    m.set(bytes);
    m[len] = 0x80;
    const dv = new DataView(m.buffer);
    dv.setUint32(total - 8, Math.floor((len * 8) / 4294967296));
    dv.setUint32(total - 4, (len * 8) >>> 0);
    let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
    const w = new Uint32Array(80);
    for (let off = 0; off < total; off += 64) {
      for (let t = 0; t < 16; t++) w[t] = dv.getUint32(off + t * 4);
      for (let t = 16; t < 80; t++) w[t] = rotl(w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16], 1);
      let a = h0, b = h1, c = h2, d = h3, e = h4;
      for (let t = 0; t < 80; t++) {
        let f, k;
        if (t < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
        else if (t < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
        else if (t < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
        else { f = b ^ c ^ d; k = 0xca62c1d6; }
        const tmp = (rotl(a, 5) + f + e + k + w[t]) >>> 0;
        e = d; d = c; c = rotl(b, 30); b = a; a = tmp;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
    }
    const out = new Uint8Array(20), ov = new DataView(out.buffer);
    [h0, h1, h2, h3, h4].forEach((v, i) => ov.setUint32(i * 4, v));
    return out;
  }

  async function deflate(u8) {
    const cs = new CompressionStream('deflate');
    const w = cs.writable.getWriter();
    w.write(u8).catch(() => {});
    w.close().catch(() => {});
    return new Uint8Array(await new Response(cs.readable).arrayBuffer());
  }

  function b64encode(u8) {
    let bin = '';
    for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return typeof btoa === 'function' ? btoa(bin) : Buffer.from(u8).toString('base64');
  }

  /* Remove -- and block comments but keep strings, quoted names, q'[..]' literals and optimizer hints. */
  function stripComments(s) {
    let out = '', i = 0;
    const n = s.length;
    while (i < n) {
      const c = s[i];
      if ((c === 'q' || c === 'Q') && s[i + 1] === "'" && i + 2 < n && (i === 0 || !/[A-Za-z0-9_$#]/.test(s[i - 1])) && !/\s/.test(s[i + 2])) {
        const open = s[i + 2];
        const close = ({ '[': ']', '{': '}', '(': ')', '<': '>' })[open] || open;
        const end = s.indexOf(close + "'", i + 3);
        if (end >= 0) { out += s.slice(i, end + 2); i = end + 2; continue; }
      }
      if (c === "'") {
        let j = i + 1;
        while (j < n) { if (s[j] === "'") { if (s[j + 1] === "'") { j += 2; continue; } break; } j++; }
        out += s.slice(i, j + 1); i = j + 1; continue;
      }
      if (c === '"') { let j = s.indexOf('"', i + 1); if (j < 0) j = n - 1; out += s.slice(i, j + 1); i = j + 1; continue; }
      const lineStart = out.lastIndexOf('\n') + 1;
      if (c === '-' && s[i + 1] === '-' && s[i + 2] !== '+') {
        let j = s.indexOf('\n', i); if (j < 0) j = n;
        if (out.slice(lineStart).trim() === '') { out = out.slice(0, lineStart); i = Math.min(n, j + 1); }
        else { out = out.replace(/[ \t]+$/, ''); i = j; }
        continue;
      }
      if (c === '/' && s[i + 1] === '*' && s[i + 2] !== '+') {
        let e = s.indexOf('*/', i + 2); e = e < 0 ? n : e + 2;
        let nl = s.indexOf('\n', e); if (nl < 0) nl = n;
        if (out.slice(lineStart).trim() === '' && s.slice(e, nl).trim() === '') { out = out.slice(0, lineStart); i = Math.min(n, nl + 1); }
        else { i = e; if (/\s$/.test(out) && /^\s/.test(s.slice(e))) i++; }
        continue;
      }
      out += c; i++;
    }
    return out;
  }

  const WRAP_START = /^(\s*create\s+(?:or\s+replace\s+)?(?:(?:non)?editionable\s+)?)(package\s+body|package|procedure|function|type\s+body|type)\s+((?:"[^"]+"|[\w$#]+)(?:\s*\.\s*(?:"[^"]+"|[\w$#]+))?)/i;
  const hex = (n) => n.toString(16);

  async function wrapUnit(unitText) {
    const m = WRAP_START.exec(unitText);
    const prefix = m[1].replace(/^\s+/, '');
    const kind = m[2].replace(/\s+/g, ' ').toUpperCase();
    const name = m[3].replace(/\s+/g, '');
    const payload = unitText.slice(m[1].length).replace(/\s+$/, '');
    const raw = new TextEncoder().encode(payload + '\n\0');
    const enc = (await deflate(raw)).map((b) => INVERSE[b]);
    const body = new Uint8Array(20 + enc.length);
    body.set(sha1(enc), 0);
    body.set(enc, 20);
    const b64 = b64encode(body).match(/.{1,64}/g).join('\n');
    return [prefix + kind + ' ' + name + ' wrapped', 'a000000', 'b2'].concat(Array(15).fill('abcd'), ['7', hex(raw.length) + ' ' + hex(body.length), b64]).join('\n');
  }

  async function wrapPlsql(text, o) {
    o = o || {};
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    const out = [], errors = [], skipped = [];
    let units = 0;
    for (let i = 0; i < lines.length;) {
      const line = lines[i];
      const m = WRAP_START.exec(line);
      if (!m || /\bwrapped\s*$/i.test(line)) { out.push(line); i++; continue; }
      let j = i + 1;
      while (j < lines.length && lines[j].trim() !== '/' && !/^create\b/i.test(lines[j])) j++;
      let unit = lines.slice(i, j).join('\n');
      const label = m[2].replace(/\s+/g, ' ').toUpperCase() + ' ' + m[3];
      try {
        if (o.stripComments) unit = stripComments(unit);
        out.push(await wrapUnit(unit));
        units++;
      } catch (e) {
        errors.push(label + ': ' + e.message);
        lines.slice(i, j).forEach((l) => out.push(l));
      }
      i = j;
    }
    // things that were left as-is on purpose (triggers, views, anonymous blocks ...)
    if (!units && !errors.length) skipped.push('none');
    return { text: out.join('\n'), units, errors };
  }

  const api = {
    json: { parse: parseJSON, stringify: stringifyJSON },
    xml: { format: formatXML },
    plsql: { unwrap: unwrapPlsql, wrap: wrapPlsql, stripComments, sha1, tableOk, TABLE, INVERSE, lowerOutsideLiterals },
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Formatters = api;
})(typeof window !== 'undefined' ? window : globalThis);
