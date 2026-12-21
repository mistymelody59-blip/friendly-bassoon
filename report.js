/* DiffLens report generator: side-by-side, summary, interleaved, patch, statistics (HTML or plain text) */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const App = window.DiffLensApp;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const CTX = 3;

  function cfg() {
    return {
      layout: $('rLayout').value,
      fmt: document.querySelector('input[name=rFmt]:checked').value,
      show: $('rShow').value,
      ctx: $('rCtx').checked,
      nums: $('rNums').checked,
      wrap: $('rWrap').checked,
      hl: $('rHl').value,
      title: $('rTitle').value.trim() || 'Text Compare',
    };
  }

  /* choose which rows to include; null marks a gap between non-adjacent groups */
  function selectRows(rows, c) {
    let keep;
    if (c.show === 'all') keep = rows.map(() => true);
    else if (c.show === 'same') keep = rows.map((r) => r.kind === 'same');
    else {
      keep = rows.map((r) => r.kind !== 'same');
      if (c.ctx) {
        const base = keep.slice();
        base.forEach((v, i) => { if (v) for (let d = -CTX; d <= CTX; d++) if (rows[i + d]) keep[i + d] = true; });
      }
    }
    const out = [];
    let last = -2;
    rows.forEach((r, i) => {
      if (!keep[i]) return;
      if (last >= 0 && i !== last + 1) out.push(null);
      else if (last === -2 && i > 0 && c.show !== 'all') out.push(null);
      out.push(r);
      last = i;
    });
    if (last >= 0 && last < rows.length - 1 && c.show !== 'all') out.push(null);
    return out;
  }

  function info(st, c) {
    const [nl, nr] = App.names();
    const o = App.options();
    const ws = { none: 'compared', trim: 'leading/trailing ignored', all: 'all ignored' }[o.whitespace];
    return {
      nl, nr, when: new Date().toLocaleString(),
      optLine: 'Whitespace: ' + ws + ' · Case: ' + (o.ignoreCase ? 'ignored' : 'compared'),
      left: st.L.length, right: st.R.length,
    };
  }

  function counts(st) {
    let changed = 0, lo = 0, ro = 0;
    for (const r of st.result.rows) { if (r.kind === 'diff') changed++; else if (r.kind === 'left') lo++; else if (r.kind === 'right') ro++; }
    return { changed, lo, ro, same: st.result.stats.same, sections: st.result.blocks.length };
  }

  /* ---------- unified patch ---------- */
  function patchText(st, nl, nr) {
    const rows = st.result.rows, ops = [];
    let i = 0;
    while (i < rows.length) {
      const r = rows[i];
      if (r.kind === 'same') { ops.push({ t: ' ', s: st.L[r.li] }); i++; continue; }
      const b = r.block, dels = [], ins = [];
      while (i < rows.length && rows[i].block === b) {
        if (rows[i].li >= 0) dels.push(st.L[rows[i].li]);
        if (rows[i].ri >= 0) ins.push(st.R[rows[i].ri]);
        i++;
      }
      dels.forEach((s) => ops.push({ t: '-', s }));
      ins.forEach((s) => ops.push({ t: '+', s }));
    }
    const n = ops.length, keep = new Array(n).fill(false);
    ops.forEach((o, k) => { if (o.t !== ' ') for (let d = -CTX; d <= CTX; d++) if (k + d >= 0 && k + d < n) keep[k + d] = true; });
    const lnL = [], lnR = [];
    let l = 1, r2 = 1;
    ops.forEach((o) => { lnL.push(l); lnR.push(r2); if (o.t !== '+') l++; if (o.t !== '-') r2++; });
    const out = ['--- ' + nl, '+++ ' + nr];
    let k = 0, any = false;
    while (k < n) {
      if (!keep[k]) { k++; continue; }
      let e = k;
      while (e < n && keep[e]) e++;
      const seg = ops.slice(k, e);
      const cl = seg.filter((o) => o.t !== '+').length, cr = seg.filter((o) => o.t !== '-').length;
      const a = cl ? lnL[k] : lnL[k] - 1, b = cr ? lnR[k] : lnR[k] - 1;
      out.push('@@ -' + a + ',' + cl + ' +' + b + ',' + cr + ' @@');
      seg.forEach((o) => out.push(o.t + o.s));
      any = true;
      k = e;
    }
    if (!any) out.push('(files are identical)');
    return out.join('\n');
  }

  /* ---------- plain text ---------- */
  function buildText(st, c) {
    const inf = info(st, c), ct = counts(st);
    const head = [c.title, '='.repeat(Math.max(8, c.title.length)), 'Left : ' + inf.nl + ' (' + inf.left + ' lines)', 'Right: ' + inf.nr + ' (' + inf.right + ' lines)', inf.optLine, 'Created: ' + inf.when, ''];
    if (c.layout === 'patch') return patchText(st, inf.nl, inf.nr) + '\n';
    if (c.layout === 'stats') {
      return head.concat([
        'Left lines        : ' + inf.left, 'Right lines       : ' + inf.right, 'Matching lines    : ' + ct.same,
        'Changed lines     : ' + ct.changed, 'Left-only lines   : ' + ct.lo, 'Right-only lines  : ' + ct.ro, 'Difference sections: ' + ct.sections,
      ]).join('\n') + '\n';
    }
    if (c.layout === 'summary') {
      const lines = head.concat([ct.sections ? ct.sections + ' difference section(s):' : 'The files are identical.', '']);
      st.result.blocks.forEach((b, i) => {
        const L = b.le > b.ls ? 'left ' + (b.ls + 1) + (b.le - b.ls > 1 ? '-' + b.le : '') : 'left (none)';
        const R = b.re > b.rs ? 'right ' + (b.rs + 1) + (b.re - b.rs > 1 ? '-' + b.re : '') : 'right (none)';
        lines.push('#' + (i + 1) + '  ' + L + '  |  ' + R);
      });
      return lines.join('\n') + '\n';
    }
    const rows = selectRows(st.result.rows, c);
    if (c.layout === 'inter') {
      const out = head.slice();
      rows.forEach((r) => {
        if (!r) { out.push('  ...'); return; }
        if (r.kind === 'same') out.push('  ' + st.L[r.li]);
        else { if (r.li >= 0) out.push('- ' + st.L[r.li]); if (r.ri >= 0) out.push('+ ' + st.R[r.ri]); }
      });
      return out.join('\n') + '\n';
    }
    // side-by-side
    const w = Math.min(70, Math.max(10, ...st.L.map((x) => x.length)));
    const out = head.slice();
    const num = (n) => (c.nums ? String(n >= 0 ? n + 1 : '').padStart(5) + ' ' : '');
    rows.forEach((r) => {
      if (!r) { out.push('  ...'); return; }
      const lt = r.li >= 0 ? st.L[r.li] : '', rt = r.ri >= 0 ? st.R[r.ri] : '';
      const m = r.kind === 'same' ? ' ' : r.kind === 'diff' ? '|' : r.kind === 'left' ? '<' : '>';
      out.push(num(r.li) + lt.padEnd(w) + ' ' + m + ' ' + num(r.ri) + rt);
    });
    return out.join('\n') + '\n';
  }

  /* ---------- HTML ---------- */
  function css(c) {
    const color = c.hl === 'color';
    return [
      'body{font:14px/1.45 system-ui,"Segoe UI",Roboto,sans-serif;margin:24px;color:#1c2128;background:#fff}',
      'h1{font-size:20px;margin:0 0 4px}.meta{color:#667085;font-size:12.5px;margin:0 0 18px}.meta b{color:#1c2128}',
      'table{border-collapse:collapse;width:100%;font:13px/1.45 ui-monospace,Consolas,Menlo,monospace}',
      'td{vertical-align:top;padding:0 8px;border:0}',
      'td.ln{width:3.8em;text-align:right;color:#8a93a1;background:#f0f1f4;user-select:none;padding-right:8px}',
      'td.t{width:50%;white-space:' + (c.wrap ? 'pre-wrap;word-break:break-word' : 'pre') + '}',
      'table.one td.t{width:auto}',
      'tr.pad td.t{background:repeating-linear-gradient(45deg,transparent 0 4px,#e6e6e6 4px 5px),repeating-linear-gradient(-45deg,transparent 0 4px,#e6e6e6 4px 5px)}',
      'tr.gap td{text-align:center;color:#8a93a1;background:#f7f7f9;font-size:12px}',
      color
        ? 'tr.d td.t,tr.l td.t.has,tr.r td.t.has,.del,.ins{background:#ffdcdc;color:#c40000}mark{background:#ff9d9d;color:#8a0000;font-weight:700}'
        : 'tr.d td.t,tr.l td.t.has,tr.r td.t.has,.del,.ins{font-weight:700}mark{background:none;text-decoration:underline}',
      '.il{white-space:' + (c.wrap ? 'pre-wrap' : 'pre') + ';font:13px/1.45 ui-monospace,Consolas,monospace}.il div{padding:0 8px}.il .s{color:#667085}',
      'pre.patch{font:13px/1.45 ui-monospace,Consolas,monospace;white-space:pre-wrap}',
      '.stat{border-collapse:collapse;font:14px system-ui}.stat td{padding:5px 18px 5px 0;border-bottom:1px solid #eceef2}.stat td:last-child{text-align:right;font-weight:600}',
      '.sec td{padding:4px 14px 4px 0;border-bottom:1px solid #eceef2;font:13px system-ui}',
      '@media print{body{margin:10mm}td.ln{background:none}}',
    ].join('\n');
  }

  function buildHtml(st, c) {
    const inf = info(st, c), ct = counts(st);
    const head = '<h1>' + esc(c.title) + '</h1><p class="meta"><b>Left:</b> ' + esc(inf.nl) + ' (' + inf.left + ' lines)<br><b>Right:</b> ' + esc(inf.nr) + ' (' + inf.right + ' lines)<br>' + esc(inf.optLine) + ' · Created ' + esc(inf.when) + ' with DiffLens</p>';
    let body = '';
    const num = (n) => (c.nums ? '<td class="ln">' + (n >= 0 ? n + 1 : '') + '</td>' : '');
    const span = c.nums ? 4 : 2;

    if (c.layout === 'patch') {
      body = '<pre class="patch">' + esc(patchText(st, inf.nl, inf.nr)) + '</pre>';
    } else if (c.layout === 'stats') {
      const rows = [['Left lines', inf.left], ['Right lines', inf.right], ['Matching lines', ct.same], ['Changed lines', ct.changed], ['Left-only lines', ct.lo], ['Right-only lines', ct.ro], ['Difference sections', ct.sections]];
      body = '<table class="stat">' + rows.map((r) => '<tr><td>' + r[0] + '</td><td>' + r[1].toLocaleString() + '</td></tr>').join('') + '</table>';
    } else if (c.layout === 'summary') {
      body = '<p>' + (ct.sections ? '<b>' + ct.sections + '</b> difference section' + (ct.sections === 1 ? '' : 's') + ' found.' : 'The files are identical.') + '</p>';
      if (ct.sections) {
        body += '<table class="sec" style="width:auto"><tr style="color:#667085"><td>#</td><td>Left lines</td><td>Right lines</td><td>Type</td></tr>';
        st.result.blocks.forEach((b, i) => {
          const rg = (s, e) => (e > s ? (s + 1) + (e - s > 1 ? '–' + e : '') : '—');
          const type = b.le > b.ls && b.re > b.rs ? 'Changed' : b.le > b.ls ? 'Left only' : 'Right only';
          body += '<tr class="sec"><td>' + (i + 1) + '</td><td>' + rg(b.ls, b.le) + '</td><td>' + rg(b.rs, b.re) + '</td><td>' + type + '</td></tr>';
        });
        body += '</table>';
      }
    } else if (c.layout === 'inter') {
      const rows = selectRows(st.result.rows, c);
      body = '<div class="il">' + rows.map((r) => {
        if (!r) return '<div class="s">…</div>';
        if (r.kind === 'same') return '<div><span class="s">  </span>' + esc(st.L[r.li]) + '</div>';
        let h = '';
        if (r.li >= 0) h += '<div class="del">- ' + (r.kind === 'diff' ? App.lineHtml(st.L[r.li], r.lr) : esc(st.L[r.li])) + '</div>';
        if (r.ri >= 0) h += '<div class="ins">+ ' + (r.kind === 'diff' ? App.lineHtml(st.R[r.ri], r.rr) : esc(st.R[r.ri])) + '</div>';
        return h;
      }).join('') + '</div>';
    } else {
      const rows = selectRows(st.result.rows, c);
      body = '<table>' + '<colgroup>' + (c.nums ? '<col style="width:3.8em">' : '') + '<col>' + (c.nums ? '<col style="width:3.8em">' : '') + '<col></colgroup>' +
        rows.map((r) => {
          if (!r) return '<tr class="gap"><td colspan="' + span + '">· · ·</td></tr>';
          const cls = r.kind === 'same' ? 's' : r.kind === 'diff' ? 'd' : r.kind === 'left' ? 'l' : 'r';
          const lt = r.li >= 0 ? (r.kind === 'diff' ? App.lineHtml(st.L[r.li], r.lr) : esc(st.L[r.li])) : '';
          const rt = r.ri >= 0 ? (r.kind === 'diff' ? App.lineHtml(st.R[r.ri], r.rr) : esc(st.R[r.ri])) : '';
          return '<tr class="' + cls + '">' + num(r.li) + '<td class="t' + (r.li >= 0 ? ' has' : ' pad-cell') + '">' + lt + '</td>' +
            num(r.ri) + '<td class="t' + (r.ri >= 0 ? ' has' : ' pad-cell') + '">' + rt + '</td></tr>';
        }).join('') + '</table>';
    }
    const extra = '.pad-cell{background:repeating-linear-gradient(45deg,transparent 0 4px,#e6e6e6 4px 5px),repeating-linear-gradient(-45deg,transparent 0 4px,#e6e6e6 4px 5px)}';
    return '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(c.title) + '</title>\n<style>\n' + css(c) + '\n' + extra + '\n</style></head><body>\n' + head + body + '\n</body></html>\n';
  }

  /* ---------- actions ---------- */
  function generate() {
    const st = App.ensureCompared();
    const c = cfg();
    const text = c.fmt === 'html' && c.layout !== 'none' ? buildHtml(st, c) : buildText(st, c);
    return { text, c, mime: c.fmt === 'html' ? 'text/html;charset=utf-8' : 'text/plain;charset=utf-8', ext: c.fmt === 'html' ? '.html' : (c.layout === 'patch' ? '.patch' : '.txt') };
  }
  function fileName(c, ext) {
    const base = c.title.replace(/[^\p{L}\p{N} ._-]+/gu, '').trim().replace(/\s+/g, '-') || 'text-compare';
    return base + ext;
  }
  function save() {
    const g = generate();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([g.text], { type: g.mime }));
    a.download = fileName(g.c, g.ext);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    App.toast('Saved ' + a.download);
  }
  function view() {
    const g = generate();
    const url = URL.createObjectURL(new Blob([g.text], { type: g.mime }));
    const w = window.open(url, '_blank');
    if (!w) App.toast('Pop-up blocked. Allow pop-ups for this site, or use Save As.');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  async function copy() {
    const g = generate();
    try { await navigator.clipboard.writeText(g.text); App.toast('Report copied to clipboard'); }
    catch (_) {
      const t = document.createElement('textarea'); t.value = g.text; document.body.appendChild(t); t.select();
      try { document.execCommand('copy'); App.toast('Report copied to clipboard'); } catch (e) { App.toast('Copy failed'); }
      t.remove();
    }
  }

  function open() { App.ensureCompared(); $('reportModal').classList.add('show'); $('rLayout').focus(); }
  function close() { $('reportModal').classList.remove('show'); }
  $('report').onclick = open;
  $('rClose').onclick = $('rClose2').onclick = close;
  $('reportModal').addEventListener('mousedown', (e) => { if (e.target === $('reportModal')) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  $('rSave').onclick = save;
  $('rView').onclick = view;
  $('rCopy').onclick = copy;
  $('rLayout').addEventListener('change', () => {
    const patch = $('rLayout').value === 'patch', stats = ['stats', 'summary'].includes($('rLayout').value);
    for (const id of ['rShow', 'rCtx', 'rNums']) $(id).disabled = patch || stats;
  });

  window.DiffLensReport = { buildHtml, buildText, patchText, selectRows };
})();
