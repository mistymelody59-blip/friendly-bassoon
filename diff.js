/* DiffLens core: Myers diff + line pairing + intra-line highlighting */
(function (root) {
  function myers(a, b, eq) {
    const N = a.length, M = b.length, max = N + M;
    if (max === 0) return [];
    const off = max + 1;
    const v = new Int32Array(2 * max + 3);
    const trace = [];
    for (let d = 0; d <= max; d++) {
      trace.push(v.slice());
      for (let k = -d; k <= d; k += 2) {
        let x;
        if (k === -d || (k !== d && v[k - 1 + off] < v[k + 1 + off])) x = v[k + 1 + off];
        else x = v[k - 1 + off] + 1;
        let y = x - k;
        while (x < N && y < M && eq(a[x], b[y])) { x++; y++; }
        v[k + off] = x;
        if (x >= N && y >= M) return backtrack(trace, N, M, off);
      }
    }
    return [];
  }

  function backtrack(trace, N, M, off) {
    const ops = [];
    let x = N, y = M;
    for (let d = trace.length - 1; d >= 0; d--) {
      const v = trace[d];
      const k = x - y;
      const prevk = (k === -d || (k !== d && v[k - 1 + off] < v[k + 1 + off])) ? k + 1 : k - 1;
      const prevx = v[prevk + off];
      const prevy = prevx - prevk;
      while (x > prevx && y > prevy) { ops.push({ t: '=', i: x - 1, j: y - 1 }); x--; y--; }
      if (d > 0) {
        if (x === prevx) ops.push({ t: '+', j: y - 1 });
        else ops.push({ t: '-', i: x - 1 });
      }
      x = prevx; y = prevy;
    }
    return ops.reverse();
  }

  // Diff with common prefix/suffix trimmed first (big speed-up for similar files)
  function diffSeq(a, b, eq) {
    let s = 0;
    while (s < a.length && s < b.length && eq(a[s], b[s])) s++;
    let ea = a.length, eb = b.length;
    while (ea > s && eb > s && eq(a[ea - 1], b[eb - 1])) { ea--; eb--; }
    const ops = [];
    for (let k = 0; k < s; k++) ops.push({ t: '=', i: k, j: k });
    const mid = myers(a.slice(s, ea), b.slice(s, eb), eq);
    for (const o of mid) {
      if (o.t === '=') ops.push({ t: '=', i: o.i + s, j: o.j + s });
      else if (o.t === '-') ops.push({ t: '-', i: o.i + s });
      else ops.push({ t: '+', j: o.j + s });
    }
    const la = a.length - ea;
    for (let k = 0; k < la; k++) ops.push({ t: '=', i: ea + k, j: eb + k });
    return ops;
  }

  function splitLines(text) {
    if (text === '') return [];
    const lines = text.split(/\r\n|\r|\n/);
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    return lines;
  }

  function makeNorm(opts) {
    const ws = opts.whitespace || 'none';
    const ic = !!opts.ignoreCase;
    return (s) => {
      if (ws === 'trim') s = s.trim();
      else if (ws === 'all') s = s.replace(/\s+/g, '');
      return ic ? s.toLowerCase() : s;
    };
  }

  function mergeRanges(flags) {
    const out = [];
    let start = -1;
    for (let i = 0; i <= flags.length; i++) {
      if (i < flags.length && flags[i]) { if (start < 0) start = i; }
      else if (start >= 0) { out.push([start, i]); start = -1; }
    }
    return out;
  }

  function charRanges(a, b, opts) {
    if (a.length > 1500 || b.length > 1500) return [[[0, a.length]], [[0, b.length]]];
    const ic = !!(opts && opts.ignoreCase);
    const ca = Array.from(ic ? a.toLowerCase() : a);
    const cb = Array.from(ic ? b.toLowerCase() : b);
    const ops = diffSeq(ca, cb, (x, y) => x === y);
    const fa = new Array(ca.length).fill(true);
    const fb = new Array(cb.length).fill(true);
    for (const o of ops) if (o.t === '=') { fa[o.i] = false; fb[o.j] = false; }
    return [mergeRanges(fa), mergeRanges(fb)];
  }

  /**
   * compare(leftLines, rightLines, opts) ->
   *  { rows, blocks, stats }
   *  row: { kind: 'same'|'diff'|'left'|'right', li, ri, lr, rr, block }
   *  block: { id, rowStart, rowEnd, ls, le, rs, re }   (end indexes exclusive)
   */
  function compare(L, R, opts) {
    opts = opts || {};
    const norm = makeNorm(opts);
    const nl = L.map(norm), nr = R.map(norm);
    const ops = diffSeq(nl, nr, (x, y) => x === y);
    const rows = [], blocks = [];
    let p = 0;
    while (p < ops.length) {
      if (ops[p].t === '=') {
        rows.push({ kind: 'same', li: ops[p].i, ri: ops[p].j, lr: null, rr: null, block: -1 });
        p++;
        continue;
      }
      const dels = [], ins = [];
      while (p < ops.length && ops[p].t !== '=') {
        if (ops[p].t === '-') dels.push(ops[p].i); else ins.push(ops[p].j);
        p++;
      }
      const id = blocks.length;
      const rowStart = rows.length;
      const pair = Math.min(dels.length, ins.length);
      for (let k = 0; k < pair; k++) {
        const [lr, rr] = charRanges(L[dels[k]], R[ins[k]], opts);
        rows.push({ kind: 'diff', li: dels[k], ri: ins[k], lr, rr, block: id });
      }
      for (let k = pair; k < dels.length; k++)
        rows.push({ kind: 'left', li: dels[k], ri: -1, lr: null, rr: null, block: id });
      for (let k = pair; k < ins.length; k++)
        rows.push({ kind: 'right', li: -1, ri: ins[k], lr: null, rr: null, block: id });
      // Insertion points for copy operations
      let ls, le, rs, re;
      if (dels.length) { ls = dels[0]; le = dels[dels.length - 1] + 1; }
      if (ins.length) { rs = ins[0]; re = ins[ins.length - 1] + 1; }
      const prev = ops[p - dels.length - ins.length - 1];
      const nextOp = ops[p];
      if (ls === undefined) { ls = le = prev ? prev.i + 1 : (nextOp ? nextOp.i : L.length); if (!prev && !nextOp) ls = le = 0; }
      if (rs === undefined) { rs = re = prev ? prev.j + 1 : (nextOp ? nextOp.j : R.length); if (!prev && !nextOp) rs = re = 0; }
      blocks.push({ id, rowStart, rowEnd: rows.length, ls, le, rs, re });
    }
    const same = rows.filter(r => r.kind === 'same').length;
    return { rows, blocks, stats: { same, diffBlocks: blocks.length, diffRows: rows.length - same } };
  }

  const api = { compare, splitLines, diffSeq };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DiffCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
