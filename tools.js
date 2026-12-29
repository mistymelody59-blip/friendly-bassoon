/* DiffLens tools UI: JSON beautifier, XML beautifier, PL/SQL unwrap */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const App = window.DiffLensApp, F = window.Formatters;
  const root = $('tools');
  const MODES = ['compare', 'json', 'xml', 'plsql', 'image', 'encode', 'ide', 'draw', 'apidoc', 'notes'];

  /* ---------- persisted options ---------- */
  const store = (() => {
    let o = {};
    try { o = JSON.parse(localStorage.getItem('difflens-tools') || '{}'); } catch (_) {}
    return {
      get: (k, d) => (k in o ? o[k] : d),
      set: (k, v) => { o[k] = v; try { localStorage.setItem('difflens-tools', JSON.stringify(o)); } catch (_) {} },
    };
  })();

  const indentOf = (v) => (v === 'tab' ? '\t' : ' '.repeat(+v || 2));
  const fmtBytes = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
  const countLines = (s) => (s === '' ? 0 : s.split('\n').length);

  /* ---------- tool definitions ---------- */
  const SAMPLE_JSON = '{"name":"DiffLens","version":3,"tags":["diff","json","xml"],"author":{"name":"You","active":true},"id":12345678901234567890,"price":19.90}';
  const SAMPLE_XML = '<?xml version="1.0" encoding="UTF-8"?><catalog><book id="b1"><title>Compare Everything</title><price currency="USD">19.90</price><tags><tag>diff</tag><tag>xml</tag></tags></book><book id="b2"/><!-- more books soon --></catalog>';

  const TOOLS = {
    json: {
      title: 'JSON Beautifier',
      blurb: 'Format, validate or minify JSON instantly. Numbers and key order are kept exactly as written.',
      placeholder: 'Paste JSON here, drop a .json file, or click Sample…',
      sample: SAMPLE_JSON,
      modes: true, indent: true, sort: true,
      out: { name: 'formatted', ext: 'json', mime: 'application/json' },
      ok: 'Valid JSON',
      run(src, o) {
        try {
          const ast = F.json.parse(src);
          return { text: F.json.stringify(ast, { indent: indentOf(o.indent), sort: o.sort, minify: o.mode === 'minify' }), label: 'Valid JSON' };
        } catch (e) { return { error: e.message, pos: e.pos }; }
      },
    },
    xml: {
      title: 'XML Beautifier',
      blurb: 'Validate and re-indent XML, or minify it. Comments, CDATA and declarations are preserved.',
      placeholder: 'Paste XML here, drop an .xml file, or click Sample…',
      sample: SAMPLE_XML,
      modes: true, indent: true,
      out: { name: 'formatted', ext: 'xml', mime: 'application/xml' },
      run(src, o) {
        const doc = new DOMParser().parseFromString(src, 'application/xml');
        const pe = doc.getElementsByTagName('parsererror')[0];
        if (pe) {
          const t = pe.textContent || '';
          let line, col, msg;
          let m = /error on line (\d+) at column (\d+):\s*([^\n]*)/i.exec(t);
          if (m) { line = +m[1]; col = +m[2]; msg = m[3]; }
          else if ((m = /Line Number (\d+), Column (\d+)/i.exec(t))) { line = +m[1]; col = +m[2]; msg = (t.split('\n')[0] || 'Not well-formed').replace(/^XML Parsing Error:\s*/i, ''); }
          else msg = t.split('\n')[0] || 'Not well-formed XML';
          let pos;
          if (line) { const ls = src.split('\n'); pos = ls.slice(0, line - 1).reduce((a, l) => a + l.length + 1, 0) + Math.max(0, (col || 1) - 1); }
          return { error: 'Not well-formed XML: ' + msg.replace(/Below is a rendering.*$/is, '').trim() + (line ? ' (line ' + line + ', column ' + col + ')' : ''), pos };
        }
        return { text: F.xml.format(src, { indent: indentOf(o.indent), minify: o.mode === 'minify' }), label: 'Well-formed XML' };
      },
    },
    plsql: {
      title: 'PL/SQL Wrap & Unwrap',
      dir: true, lower: true,
      blurb: '',
      placeholder: '',
      out: { name: 'unwrapped', ext: 'sql', mime: 'text/plain' },
      variants: {
        unwrap: {
          title: 'PL/SQL Unwrap',
          blurb: 'Paste Oracle wrapped code (10g and later) to recover readable source. Several wrapped blocks in one paste work too.',
          placeholder: 'Paste wrapped code, for example:\nCREATE OR REPLACE PACKAGE BODY my_pkg wrapped\na000000\n…\n\nor drop a .plb / .sql file here.',
          note: 'Only unwrap code you own or are allowed to access.',
        },
        wrap: {
          title: 'PL/SQL Wrap',
          blurb: 'Turn readable PL/SQL into wrapped code so the source is hidden in the database. Packages, procedures, functions and types are wrapped; everything else is left as it is.',
          placeholder: 'Paste PL/SQL source, for example:\nCREATE OR REPLACE PACKAGE BODY my_pkg AS\n  …\nEND my_pkg;\n/\n\nor drop a .sql file here.',
          note: 'Wrapping hides code. It is not encryption.',
          caution: "Experimental: this follows the published wrapped-code layout, but it has not been tested against an Oracle server. Compile the result in a development database first. For production, use Oracle's own wrap utility or DBMS_DDL.",
        },
      },
      async run(src, o) {
        if (o.dir === 'wrap') {
          const r = await F.plsql.wrap(src, { stripComments: o.strip });
          if (!r.units && !r.errors.length) return { error: "Nothing to wrap. Paste a CREATE statement for a package, package body, procedure, function or type. Triggers and other objects can't be wrapped." };
          if (!r.units) return { error: r.errors.join('\n') };
          const back = await F.plsql.unwrap(r.text, {});
          const checked = back.units === r.units && !back.errors.length;
          return { text: r.text, label: 'Wrapped ' + r.units + ' block' + (r.units === 1 ? '' : 's') + (checked ? ' · self-check passed' : ''), warn: r.errors.length ? r.errors.join('\n') : '' };
        }
        const r = await F.plsql.unwrap(src, { lowercase: o.lower });
        if (!r.units && !r.errors.length) return { error: "No wrapped code found. Look for a line such as 'CREATE OR REPLACE PACKAGE BODY name wrapped'." };
        if (!r.units) return { error: r.errors.join('\n') };
        return { text: r.text, label: 'Unwrapped ' + r.units + ' block' + (r.units === 1 ? '' : 's'), warn: r.errors.length ? r.errors.join('\n') : '' };
      },
    },
  };

  /* ---------- editor component (textarea with optional line-number gutter) ---------- */
  function makeEditor(host, readonly, placeholder) {
    host.classList.add('ed');
    host.innerHTML = '<pre class="lnc" aria-hidden="true"></pre><textarea spellcheck="false" autocomplete="off"></textarea>';
    const gut = host.querySelector('.lnc'), ta = host.querySelector('textarea');
    ta.readOnly = !!readonly;
    if (placeholder) ta.placeholder = placeholder;
    if (readonly) ta.setAttribute('aria-label', 'Result');
    let last = 0;
    const api = {
      el: ta, host,
      refreshGutter() {
        const n = Math.min(countLines(ta.value) || 1, 300000);
        if (n !== last) { let s = ''; for (let k = 1; k <= n; k++) s += (k > 1 ? '\n' : '') + k; gut.textContent = s; last = n; }
        gut.scrollTop = ta.scrollTop;
      },
      set(v) { ta.value = v; api.refreshGutter(); },
    };
    ta.addEventListener('scroll', () => { gut.scrollTop = ta.scrollTop; });
    ta.addEventListener('input', api.refreshGutter);
    return api;
  }

  /* ---------- build panels ---------- */
  const panels = {};
  function build(id) {
    const t = TOOLS[id];
    const s = {
      id, t,
      opts: {
        mode: store.get(id + '.mode', 'beautify'),
        indent: store.get(id + '.indent', '2'),
        sort: store.get(id + '.sort', false),
        lower: store.get(id + '.lower', false),
        strip: store.get(id + '.strip', true),
        dir: store.get(id + '.dir', 'unwrap'),
      },
      result: '', token: 0, timer: 0,
    };
    const el = document.createElement('div');
    el.className = 'tool';
    el.dataset.tool = id;
    el.innerHTML =
      '<div class="t-head"><div><h2>' + t.title + '</h2><p>' + t.blurb + '</p></div><div class="t-opts">' +
      (t.dir ? '<div class="t-seg" role="group" aria-label="Direction"><button data-dir="unwrap">Unwrap</button><button data-dir="wrap">Wrap</button></div>' : '') +
      (t.modes ? '<div class="t-seg" role="group" aria-label="Mode"><button data-mode="beautify">Beautify</button><button data-mode="minify">Minify</button></div>' : '') +
      (t.indent ? '<label>Indent <select data-opt="indent"><option value="2">2 spaces</option><option value="4">4 spaces</option><option value="tab">Tab</option></select></label>' : '') +
      (t.sort ? '<label><input type="checkbox" data-opt="sort"> Sort keys</label>' : '') +
      (t.lower ? '<label data-for="unwrap"><input type="checkbox" data-opt="lower"> Lowercase code (keeps \'strings\')</label>' : '') +
      (t.dir ? '<label data-for="wrap"><input type="checkbox" data-opt="strip"> Remove comments</label>' : '') +
      '<label><input type="checkbox" data-opt="nums"> Line numbers</label></div></div>' +
      (t.dir ? '<div class="banner warn t-caution" hidden><span></span></div>' : '') +
      '<div class="t-cols">' +
      '<section class="t-col"><header><h3>Input</h3>' +
      '<button data-a="open">Open file…</button>' + (t.sample ? '<button data-a="sample">Sample</button>' : '') + '<button data-a="clear">Clear</button>' +
      '<input type="file" hidden></header><div class="banner" hidden role="alert"><span></span><button data-a="goto">Go to error</button></div><div class="ed-in"></div></section>' +
      '<section class="t-col"><header><h3>Result</h3>' +
      '<button class="primary" data-a="copy" disabled>Copy</button><button data-a="download" disabled>Download</button>' +
      '<span class="grp">Send to Compare <button data-a="toL" disabled title="Put the result in the left pane">Left</button><button data-a="toR" disabled title="Put the result in the right pane">Right</button></span>' +
      '</header><div class="banner warn" hidden><span></span></div><div class="ed-out"></div></section></div>' +
      '<div class="t-status"><span class="chip">Waiting for input</span><span class="t-info"></span>' + ((t.note || t.variants) ? '<span class="t-note">' + (t.note || '') + '</span>' : '') + '</div>';
    root.appendChild(el);

    s.el = el;
    s.inp = makeEditor(el.querySelector('.ed-in'), false, t.placeholder);
    s.out = makeEditor(el.querySelector('.ed-out'), true);
        s.warn = el.querySelector('.t-col .banner.warn');
    s.chip = el.querySelector('.chip');
    s.info = el.querySelector('.t-info');
    s.file = el.querySelector('input[type=file]');
    panels[id] = s;

    /* options */
    const setPressed = () => el.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === s.opts.mode));
    setPressed();
    el.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => { s.opts.mode = b.dataset.mode; store.set(id + '.mode', s.opts.mode); setPressed(); run(s, true); }));
    const setDir = () => el.querySelectorAll('[data-dir]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.dir === s.opts.dir));
    el.querySelectorAll('[data-dir]').forEach((b) => (b.onclick = () => {
      s.opts.dir = b.dataset.dir; store.set(id + '.dir', s.opts.dir); setDir(); applyVariant(s); run(s, true);
    }));
    el.querySelectorAll('[data-opt]').forEach((c) => {
      const k = c.dataset.opt;
      if (k === 'nums') return;
      if (c.type === 'checkbox') c.checked = !!s.opts[k]; else c.value = s.opts[k];
      c.onchange = () => { s.opts[k] = c.type === 'checkbox' ? c.checked : c.value; store.set(id + '.' + k, s.opts[k]); run(s, true); };
    });

    /* input events */
    s.inp.el.addEventListener('input', () => run(s));
    s.inp.el.addEventListener('paste', () => setTimeout(() => run(s, true), 0));
    el.querySelector('[data-a=open]').onclick = () => s.file.click();
    s.file.onchange = () => { if (s.file.files[0]) loadFile(s, s.file.files[0]); s.file.value = ''; };
    const sampleBtn = el.querySelector('[data-a=sample]');
    if (sampleBtn) sampleBtn.onclick = () => { s.inp.set(t.sample); run(s, true); s.inp.el.focus(); };
    el.querySelector('[data-a=clear]').onclick = () => { s.inp.set(''); run(s, true); s.inp.el.focus(); };
    el.querySelector('[data-a=goto]').onclick = () => gotoError(s);
    const host = s.inp.host;
    host.addEventListener('dragover', (e) => { e.preventDefault(); host.classList.add('drop'); });
    host.addEventListener('dragleave', () => host.classList.remove('drop'));
    host.addEventListener('drop', (e) => { e.preventDefault(); host.classList.remove('drop'); if (e.dataTransfer.files[0]) loadFile(s, e.dataTransfer.files[0]); });

    /* output actions */
    el.querySelector('[data-a=copy]').onclick = () => copy(s);
    el.querySelector('[data-a=download]').onclick = () => download(s);
    el.querySelector('[data-a=toL]').onclick = () => sendToCompare(s, 'L');
    el.querySelector('[data-a=toR]').onclick = () => sendToCompare(s, 'R');
    setDir();
    applyVariant(s);
    applyNums();
    return s;
  }

  /* tools with two directions (PL/SQL) swap their texts when the direction changes */
  function applyVariant(s) {
    const t = s.t;
    if (!t.variants) return;
    const v = t.variants[s.opts.dir];
    const el = s.el;
    el.querySelector('h2').textContent = v.title;
    el.querySelector('.t-head p').textContent = v.blurb;
    s.inp.el.placeholder = v.placeholder;
    const note = el.querySelector('.t-note');
    if (note) note.textContent = v.note || '';
    const c = el.querySelector('.t-caution');
    if (c) { c.hidden = !v.caution; c.querySelector('span').textContent = v.caution || ''; }
    el.querySelectorAll('[data-for]').forEach((l) => { l.hidden = l.dataset.for !== s.opts.dir; });
  }

  /* line numbers are shared across tools */
  function applyNums() {
    const on = store.get('nums', true);
    for (const id in panels) {
      const s = panels[id];
      if (s.custom) continue;
      s.inp.host.classList.toggle('nonums', !on);
      s.out.host.classList.toggle('nonums', !on);
      const cb = s.el.querySelector('[data-opt=nums]');
      if (cb) cb.checked = on;
    }
  }

  /* ---------- run ---------- */
  function run(s, now) {
    clearTimeout(s.timer);
    s.timer = setTimeout(() => exec(s), now ? 0 : 220);
  }
  async function exec(s) {
    const src = s.inp.el.value;
    const tok = ++s.token;
    s.inp.refreshGutter();
    if (!src.trim()) { show(s, { empty: true }); return; }
    let r;
    try { r = await s.t.run(src, s.opts); } catch (e) { r = { error: 'Unexpected problem: ' + (e && e.message ? e.message : e) }; }
    if (tok !== s.token) return; // a newer run superseded this one
    r.srcLen = src.length;
    show(s, r);
  }

  function show(s, r) {
    const hasOut = !!r.text;
    s.err = r.error ? r : null;
    s.result = hasOut ? r.text : '';
    s.out.set(s.result);
    const banner = s.el.querySelector('.t-col .banner:not(.warn)');
    banner.hidden = !r.error;
    banner.querySelector('span').textContent = r.error || '';
    banner.querySelector('button').hidden = r.pos === undefined;
    s.inp.host.classList.toggle('bad', !!r.error);
    s.warn.hidden = !r.warn;
    s.warn.querySelector('span').textContent = r.warn ? 'Some blocks could not be ' + (s.opts.dir === 'wrap' ? 'wrapped' : 'unwrapped') + ':\n' + r.warn : '';
    for (const a of ['copy', 'download', 'toL', 'toR']) s.el.querySelector('[data-a=' + a + ']').disabled = !hasOut;
    if (r.empty) { s.chip.className = 'chip'; s.chip.textContent = 'Waiting for input'; s.info.textContent = ''; }
    else if (r.error) { s.chip.className = 'chip bad'; s.chip.textContent = s.id === 'plsql' ? (s.opts.dir === 'wrap' ? 'Cannot wrap' : 'Cannot unwrap') : 'Invalid ' + s.id.toUpperCase(); s.info.textContent = ''; }
    else {
      s.chip.className = 'chip ok'; s.chip.textContent = '✓ ' + r.label;
      s.info.textContent = countLines(r.text).toLocaleString() + ' lines · ' + fmtBytes(new Blob([r.text]).size) +
        (s.id !== 'plsql' ? ' (input ' + fmtBytes(new Blob([s.inp.el.value]).size) + ')' : '');
    }
  }

  function gotoError(s) {
    if (!s.err || s.err.pos === undefined) return;
    const ta = s.inp.el;
    ta.focus();
    ta.setSelectionRange(s.err.pos, Math.min(ta.value.length, s.err.pos + 1));
    const line = ta.value.slice(0, s.err.pos).split('\n').length;
    ta.scrollTop = Math.max(0, (line - 4) * 20);
    s.inp.refreshGutter();
  }

  /* ---------- actions ---------- */
  function loadFile(s, file) {
    if (file.size > 25 * 1024 * 1024) { App.toast('That file is larger than 25 MB.'); return; }
    const rd = new FileReader();
    rd.onload = () => { s.inp.set(String(rd.result)); s.fileName = file.name; run(s, true); };
    rd.readAsText(file);
  }
  async function copy(s) {
    try { await navigator.clipboard.writeText(s.result); App.toast('Copied to clipboard'); }
    catch (_) {
      s.out.el.select();
      try { document.execCommand('copy'); App.toast('Copied to clipboard'); } catch (e) { App.toast('Copy failed. Select the result and press Ctrl+C.'); }
    }
  }
  function outName(s) {
    const o = s.t.out;
    if (s.id === 'plsql') {
      const stem = s.fileName ? s.fileName.replace(/\.[^.]+$/, '') : '';
      return s.opts.dir === 'wrap' ? (stem ? stem + '-wrapped' : 'wrapped') + '.plb' : (stem ? stem + '-unwrapped' : 'unwrapped') + '.sql';
    }
    return (s.opts.mode === 'minify' ? 'minified' : o.name) + '.' + o.ext;
  }
  function download(s) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([s.result], { type: s.t.out.mime + ';charset=utf-8' }));
    a.download = outName(s);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    App.toast('Saved ' + a.download);
  }
  function sendToCompare(s, side) {
    App.loadText(side, s.result, outName(s));
    go('compare');
    App.toast('Result placed in the ' + (side === 'L' ? 'left' : 'right') + ' pane');
  }

  /* ---------- routing between Compare and tools ---------- */
  function go(mode, fromHash) {
    if (!MODES.includes(mode)) mode = 'compare';
    document.body.classList.toggle('tools-mode', mode !== 'compare');
    document.querySelectorAll('.modes button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === mode));
    for (const id in panels) panels[id].el.classList.toggle('active', id === mode);
    if (mode === 'compare') { document.title = 'DiffLens – Text Compare'; App.refresh(); }
    else {
      const s = panels[mode];
      if (!s) { go('compare', fromHash); return; }
      document.title = (s.custom ? s.title : TOOLS[mode].title) + ' – DiffLens';
      if (s.custom) { if (s.onShow) s.onShow(); }
      else {
        s.inp.refreshGutter(); s.out.refreshGutter();
        if (!s.inp.el.value) s.inp.el.focus();
      }
    }
    if (!fromHash && location.hash.slice(1) !== mode) history.pushState(null, '', '#' + mode);
  }
  document.querySelectorAll('.modes button').forEach((b) => (b.onclick = () => go(b.dataset.mode)));
  window.addEventListener('hashchange', () => go(location.hash.slice(1) || 'compare', true));

  /* extra tabs that bring their own panel (see imagetool.js) */
  window.DiffLensTools = {
    register(id, title, el, onShow) {
      el.classList.add('tool');
      root.appendChild(el);
      panels[id] = { el, custom: true, title, onShow };
      if (location.hash.slice(1) === id) go(id, true);
    },
    store,
  };

  /* ---------- init ---------- */
  Object.keys(TOOLS).forEach(build);
  root.addEventListener('change', (e) => {
    if (e.target.dataset && e.target.dataset.opt === 'nums') { store.set('nums', e.target.checked); applyNums(); }
  });
  go(location.hash.slice(1) || 'compare', true);
})();
