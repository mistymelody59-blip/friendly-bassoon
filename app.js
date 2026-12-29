(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const ROW_H = 20, BUFFER = 12;

  const state = {
    L: [], R: [],
    mode: 'edit',          // 'edit' | 'compare'
    view: 'all',           // 'all' | 'diffs' | 'same'
    result: null,
    display: [],           // rows currently shown
    blockStart: [],        // block id -> index in display (or -1)
    cur: -1,               // current block id
    loadMs: 0,
  };

  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

  function lineHtml(text, ranges) {
    if (!ranges || !ranges.length) return esc(text);
    const chars = Array.from(text);
    let out = '', pos = 0;
    for (const [a, b] of ranges) {
      out += esc(chars.slice(pos, a).join(''));
      out += '<mark>' + esc(chars.slice(a, b).join('')) + '</mark>';
      pos = b;
    }
    return out + esc(chars.slice(pos).join(''));
  }

  /* ---------- compare ---------- */
  function options() {
    return { whitespace: $('ws').value, ignoreCase: $('ic').checked };
  }

  function runCompare(keepCur) {
    const t0 = performance.now();
    state.result = DiffCore.compare(state.L, state.R, options());
    state.loadMs = performance.now() - t0;
    const nb = state.result.blocks.length;
    if (!keepCur || state.cur >= nb) state.cur = -1;
    buildDisplay();
    updateStatus();
    renderPanes(true);
    renderOverview();
  }

  function buildDisplay() {
    const rows = state.result.rows;
    const v = state.view;
    state.display = v === 'all' ? rows : rows.filter((r) => (v === 'same') === (r.kind === 'same'));
    state.blockStart = new Array(state.result.blocks.length).fill(-1);
    for (let i = 0; i < state.display.length; i++) {
      const b = state.display[i].block;
      if (b >= 0 && state.blockStart[b] < 0) state.blockStart[b] = i;
    }
    // In "Same" view blocks have no rows; map to nearest following row for navigation
    let maxLen = 0;
    for (const r of state.display) {
      if (r.li >= 0) maxLen = Math.max(maxLen, state.L[r.li].length);
      if (r.ri >= 0) maxLen = Math.max(maxLen, state.R[r.ri].length);
    }
    const w = 'calc(' + (maxLen + 4) + 'ch + 64px)';
    for (const s of ['L', 'R']) {
      $('inner' + s).style.height = state.display.length * ROW_H + 'px';
      $('inner' + s).style.minWidth = w;
    }
    const empty = $('empty');
    if (!state.display.length) {
      empty.classList.add('show');
      $('emptyMsg').textContent = state.view === 'diffs'
        ? 'No differences — both sides match.'
        : state.view === 'same' ? 'No matching lines.' : 'Nothing to compare yet.';
    } else empty.classList.remove('show');
  }

  /* ---------- rendering (windowed) ---------- */
  function renderPanes(reset) {
    for (const s of ['L', 'R']) renderSide(s);
    renderGutter();
    updateViewport();
  }

  /* gutter: per-section copy arrows */
  function renderGutter() {
    const pane = $('paneL'), g = $('gslice');
    const top = pane.scrollTop, h = pane.clientHeight || 400;
    const start = Math.max(0, Math.floor(top / ROW_H) - BUFFER);
    const end = Math.min(state.display.length, Math.ceil((top + h) / ROW_H) + BUFFER);
    let html = '';
    for (let i = start; i < end; i++) {
      const r = state.display[i];
      if (r.block < 0 || state.blockStart[r.block] !== i) continue;
      html += '<div class="gb' + (r.block === state.cur ? ' cur' : '') + '" style="top:' + i * ROW_H +
        'px"><button data-b="' + r.block + '" data-d="L" title="Copy right → left" aria-label="Copy section right to left">‹</button>' +
        '<button data-b="' + r.block + '" data-d="R" title="Copy left → right" aria-label="Copy section left to right">›</button></div>';
    }
    g.innerHTML = html;
    g.style.transform = 'translateY(' + -top + 'px)';
  }
  $('gslice').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    state.cur = +btn.dataset.b;
    copyBlock(btn.dataset.d === 'R' ? 'R' : 'L');
  });

  function renderSide(side) {
    const pane = $('pane' + side), slice = $('slice' + side);
    const top = pane.scrollTop, h = pane.clientHeight || 400;
    const start = Math.max(0, Math.floor(top / ROW_H) - BUFFER);
    const end = Math.min(state.display.length, Math.ceil((top + h) / ROW_H) + BUFFER);
    const isL = side === 'L';
    const lines = isL ? state.L : state.R;
    let html = '';
    for (let i = start; i < end; i++) {
      const r = state.display[i];
      const idx = isL ? r.li : r.ri;
      const ranges = isL ? r.lr : r.rr;
      let cls = 'row';
      if (r.kind === 'diff') cls += ' diff';
      else if (r.kind === 'left') cls += isL ? ' left' : ' pad';
      else if (r.kind === 'right') cls += isL ? ' pad' : ' right';
      if (r.block >= 0 && r.block === state.cur) cls += ' cur';
      const has = idx >= 0;
      html += '<div class="' + cls + '" data-i="' + i + '"><span class="ln">' + (has ? idx + 1 : '') +
        '</span><span class="tx">' + (has ? lineHtml(lines[idx], ranges) : '') + '</span></div>';
    }
    slice.style.top = start * ROW_H + 'px';
    slice.innerHTML = html;
  }

  /* ---------- scroll sync ---------- */
  let syncing = false;
  function onScroll(from) {
    return () => {
      if (syncing) return;
      syncing = true;
      const a = $('pane' + from), b = $('pane' + (from === 'L' ? 'R' : 'L'));
      b.scrollTop = a.scrollTop; b.scrollLeft = a.scrollLeft;
      requestAnimationFrame(() => { syncing = false; });
      renderPanes();
    };
  }
  $('paneL').addEventListener('scroll', onScroll('L'));
  $('paneR').addEventListener('scroll', onScroll('R'));
  window.addEventListener('resize', () => { if (state.mode === 'compare') { renderPanes(); renderOverview(); } });

  /* ---------- overview strip ---------- */
  function renderOverview() {
    const ov = $('overview');
    ov.querySelectorAll('b').forEach((n) => n.remove());
    if (!state.result || !state.display.length || state.view === 'same') return;
    const total = state.display.length;
    const H = ov.clientHeight;
    const frag = document.createDocumentFragment();
    for (const b of state.result.blocks) {
      const s = state.blockStart[b.id];
      if (s < 0) continue;
      let e = s;
      while (e < total && state.display[e].block === b.id) e++;
      const el = document.createElement('b');
      const kinds = state.display.slice(s, e).map((r) => r.kind);
      el.className = kinds.includes('diff') ? 'diff' : kinds.includes('left') && !kinds.includes('right') ? 'left' : kinds.includes('right') && !kinds.includes('left') ? 'right' : 'diff';
      el.dataset.b = b.id;
      el.style.top = (s / total) * H + 'px';
      el.style.height = Math.max(3, ((e - s) / total) * H) + 'px';
      frag.appendChild(el);
    }
    ov.appendChild(frag);
    markOverviewCurrent();
  }
  function markOverviewCurrent() {
    $('overview').querySelectorAll('b').forEach((n) => n.classList.toggle('cur', +n.dataset.b === state.cur));
  }
  function updateViewport() {
    const pane = $('paneL'), total = state.display.length * ROW_H;
    const vp = $('vp'), H = $('overview').clientHeight;
    if (!total) { vp.style.display = 'none'; return; }
    vp.style.display = '';
    vp.style.top = (pane.scrollTop / total) * H + 'px';
    vp.style.height = Math.max(6, (pane.clientHeight / total) * H) + 'px';
  }
  $('overview').addEventListener('click', (e) => {
    if (!state.display.length) return;
    const t = e.target.closest('b');
    if (t) { goToBlock(+t.dataset.b); return; }
    const r = e.currentTarget.getBoundingClientRect();
    const idx = Math.floor(((e.clientY - r.top) / r.height) * state.display.length);
    scrollToRow(idx, true);
  });

  /* ---------- navigation ---------- */
  function scrollToRow(i, center) {
    const pane = $('paneL');
    const y = i * ROW_H;
    pane.scrollTop = center ? Math.max(0, y - pane.clientHeight / 2 + ROW_H) : y;
    renderPanes();
  }
  function goToBlock(id) {
    if (id < 0 || !state.result || id >= state.result.blocks.length) return;
    state.cur = id;
    let s = state.blockStart[id];
    if (s < 0) { // Same view: land near where the block would be
      const rb = state.result.blocks[id];
      s = state.display.findIndex((r) => r.li >= rb.ls && r.li >= 0);
      if (s < 0) s = state.display.length - 1;
    }
    scrollToRow(Math.max(0, s), true);
    updateStatus();
    markOverviewCurrent();
  }
  function step(dir) {
    if (state.mode !== 'compare' || !state.result) return;
    const n = state.result.blocks.length;
    if (!n) return;
    let id = state.cur < 0 ? (dir > 0 ? 0 : n - 1) : state.cur + dir;
    if (id >= n) id = 0;
    if (id < 0) id = n - 1;
    goToBlock(id);
  }

  /* click a row to select its block */
  document.querySelector('.panes').addEventListener('click', (e) => {
    if (state.mode !== 'compare') return;
    const row = e.target.closest('.row');
    if (!row) return;
    const r = state.display[+row.dataset.i];
    if (r && r.block >= 0) {
      state.cur = r.block;
      renderPanes(); updateStatus(); markOverviewCurrent();
    }
  });

  /* ---------- copy blocks ---------- */
  function copyBlock(dir) {
    if (state.mode !== 'compare' || state.cur < 0) { flash('Select a section first: click a highlighted line or press Next.'); return; }
    const b = state.result.blocks[state.cur];
    if (dir === 'R') state.R.splice(b.rs, b.re - b.rs, ...state.L.slice(b.ls, b.le));
    else state.L.splice(b.ls, b.le - b.ls, ...state.R.slice(b.rs, b.re));
    toast(dir === 'R' ? 'Copied section to the right' : 'Copied section to the left');
    const keep = state.cur;
    runCompare(true);
    const n = state.result.blocks.length;
    state.cur = n ? Math.min(keep, n - 1) : -1;
    if (state.cur >= 0) goToBlock(state.cur); else { renderPanes(); updateStatus(); }
  }

  /* ---------- status ---------- */
  function updateStatus() {
    const res = state.result;
    $('sView').innerHTML = '<strong>' + { all: 'All', diffs: 'Diffs', same: 'Same' }[state.view] + '</strong> view';
    if (!res) return;
    let ch = 0, lo = 0, ro = 0;
    for (const r of res.rows) { if (r.kind === 'diff') ch++; else if (r.kind === 'left') lo++; else if (r.kind === 'right') ro++; }
    $('sChanged').textContent = ch; $('sLeft').textContent = lo; $('sRight').textContent = ro;
    $('sSame').textContent = res.stats.same;
    $('cAll').textContent = res.rows.length.toLocaleString();
    $('cDiffs').textContent = (ch + lo + ro).toLocaleString();
    $('cSame').textContent = res.stats.same.toLocaleString();
    updateMeta();
    const n = res.blocks.length;
    $('sSection').textContent = n ? (state.cur >= 0 ? 'Section ' + (state.cur + 1) + ' of ' + n : n + ' section' + (n === 1 ? '' : 's')) : 'Files are identical';
    $('sTime').textContent = 'Compared in ' + state.loadMs.toFixed(0) + ' ms';
    $('copyR').disabled = $('copyL').disabled = !n;
    $('prev').disabled = $('next').disabled = !n;
  }
  let toastT;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('show'), 2400);
  }
  const flash = toast;

  function fmtMeta(lines) {
    const chars = lines.reduce((n, l) => n + l.length + 1, 0);
    return lines.length.toLocaleString() + ' lines · ' + (chars < 1024 ? chars + ' B' : (chars / 1024).toFixed(1) + ' KB');
  }
  function updateMeta() {
    if (state.mode === 'edit') {
      $('metaL').textContent = fmtMeta(DiffCore.splitLines($('edL').value));
      $('metaR').textContent = fmtMeta(DiffCore.splitLines($('edR').value));
    } else {
      $('metaL').textContent = fmtMeta(state.L);
      $('metaR').textContent = fmtMeta(state.R);
    }
  }
  $('edL').addEventListener('input', updateMeta);
  $('edR').addEventListener('input', updateMeta);

  /* ---------- modes & views ---------- */
  function readEditors() {
    state.L = DiffCore.splitLines($('edL').value);
    state.R = DiffCore.splitLines($('edR').value);
  }
  function writeEditors() {
    $('edL').value = state.L.join('\n');
    $('edR').value = state.R.join('\n');
  }
  function setMode(m) {
    if (m === state.mode) return;
    if (m === 'compare') {
      readEditors();
      state.mode = 'compare';
      document.body.classList.remove('editing');
      syncModeButtons();
      runCompare(false);
      $('paneL').scrollTop = $('paneR').scrollTop = 0;
      renderPanes(); renderOverview();
    } else {
      writeEditors();
      state.mode = 'edit';
      document.body.classList.add('editing');
      syncModeButtons();
      $('empty').classList.remove('show');
      $('edL').focus();
    }
  }
  function syncModeButtons() {
    $('mEdit').setAttribute('aria-pressed', state.mode === 'edit');
    $('mCompare').setAttribute('aria-pressed', state.mode === 'compare');
  }
  function setView(v) {
    state.view = v;
    for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', b.dataset.view === v);
    if (state.mode !== 'compare') { setMode('compare'); return; }
    buildDisplay();
    $('paneL').scrollTop = $('paneR').scrollTop = 0;
    renderPanes(); renderOverview(); updateStatus();
    if (state.cur >= 0) goToBlock(state.cur);
  }

  /* ---------- files ---------- */
  function loadFile(side, file) {
    if (!file) return;
    const rd = new FileReader();
    rd.onload = () => {
      const text = String(rd.result);
      $('name' + side).value = file.name;
      if (state.mode === 'edit') $('ed' + side).value = text;
      else { state['' + side] = DiffCore.splitLines(text); runCompare(false); }
      if (state.mode === 'edit') {
        const other = side === 'L' ? 'R' : 'L';
        if ($('ed' + other).value.trim() !== '') setMode('compare');
      }
    };
    rd.readAsText(file);
  }
  function save(side) {
    if (state.mode === 'edit') readEditors();
    const text = state[side].join('\n') + '\n';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    a.download = $('name' + side).value || (side === 'L' ? 'left.txt' : 'right.txt');
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function clearSide(side) {
    state[side] = []; $('ed' + side).value = '';
    if (state.mode === 'compare') runCompare(false);
  }

  for (const s of ['L', 'R']) {
    $('open' + s).onclick = () => $('file' + s).click();
    $('file' + s).onchange = (e) => { loadFile(s, e.target.files[0]); e.target.value = ''; };
    $('save' + s).onclick = () => save(s);
    $('clear' + s).onclick = () => clearSide(s);
    const pane = $('pane' + s);
    pane.addEventListener('dragover', (e) => { e.preventDefault(); pane.classList.add('drop'); });
    pane.addEventListener('dragleave', () => pane.classList.remove('drop'));
    pane.addEventListener('drop', (e) => {
      e.preventDefault(); pane.classList.remove('drop');
      loadFile(s, e.dataTransfer.files[0]);
    });
  }

  /* ---------- wiring ---------- */
  $('mEdit').onclick = () => setMode('edit');
  $('mCompare').onclick = () => setMode('compare');
  for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => setView(b.dataset.view);
  $('next').onclick = () => step(1);
  $('prev').onclick = () => step(-1);
  $('copyR').onclick = () => copyBlock('R');
  $('copyL').onclick = () => copyBlock('L');
  $('swap').onclick = () => {
    if (state.mode === 'edit') { const t = $('edL').value; $('edL').value = $('edR').value; $('edR').value = t; }
    else { [state.L, state.R] = [state.R, state.L]; runCompare(false); }
    const n = $('nameL').value; $('nameL').value = $('nameR').value; $('nameR').value = n;
  };
  $('reload').onclick = () => { if (state.mode === 'edit') setMode('compare'); else { runCompare(true); } };
  $('ws').onchange = $('ic').onchange = () => {
    try { localStorage.setItem('difflens-opts', JSON.stringify({ ws: $('ws').value, ic: $('ic').checked })); } catch (_) {}
    if (state.mode === 'compare') runCompare(false);
  };
  try {
    const o = JSON.parse(localStorage.getItem('difflens-opts') || 'null');
    if (o) { $('ws').value = o.ws || 'none'; $('ic').checked = !!o.ic; }
  } catch (_) {}

  document.addEventListener('keydown', (e) => {
    if (document.body.classList.contains('tools-mode')) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target.tagName || ''));
    if (e.key === 'F7') { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
    else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); setMode(state.mode === 'edit' ? 'compare' : 'edit'); }
    else if (state.mode === 'compare' && e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); step(e.key === 'ArrowDown' ? 1 : -1); }
    else if (state.mode === 'compare' && e.altKey && e.key === 'ArrowRight') { e.preventDefault(); copyBlock('R'); }
    else if (state.mode === 'compare' && e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); copyBlock('L'); }
    else if (e.key === 'Escape') $('help').classList.remove('show');
    else if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === '1') setView('all');
      else if (e.key === '2') setView('diffs');
      else if (e.key === '3') setView('same');
      else if (e.key === '?') $('help').classList.toggle('show');
    }
  });
  $('helpBtn').onclick = (e) => { e.stopPropagation(); $('help').classList.toggle('show'); };
  document.addEventListener('click', (e) => { if (!e.target.closest('#help')) $('help').classList.remove('show'); });

  /* theme */
  $('theme').onclick = () => {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('difflens-theme', root.dataset.theme); } catch (_) {}
  };
  try { const t = localStorage.getItem('difflens-theme'); if (t) document.documentElement.dataset.theme = t; } catch (_) {}
  if (!document.documentElement.dataset.theme) document.documentElement.dataset.theme = 'dark'; // terminal look by default

  /* sample data so the first visit is instantly useful */
  $('edL').value = [
    'function greet(name) {',
    '  console.log("Hello, " + name);',
    '  return true;',
    '}',
    '',
    'const users = ["ann", "bob", "cy"];',
    'users.forEach(greet);',
    '// end of file',
  ].join('\n');
  $('edR').value = [
    'function greet(name, punctuation) {',
    '  console.log("Hello, " + name + punctuation);',
    '  return true;',
    '}',
    '',
    '// users to greet',
    'const users = ["ann", "bob", "cy", "di"];',
    'users.forEach((u) => greet(u, "!"));',
  ].join('\n');
  syncModeButtons();
  updateStatus();
  updateMeta();

  window.DiffLensApp = {
    state, lineHtml, toast, options,
    refresh() { if (state.mode === 'compare') { renderPanes(); renderOverview(); } },
    loadText(side, text, name) {
      $('name' + side).value = name || (side === 'L' ? 'left.txt' : 'right.txt');
      if (state.mode === 'edit') $('ed' + side).value = text;
      else { state[side] = DiffCore.splitLines(text); runCompare(false); }
      updateMeta();
    },
    ensureCompared() { if (state.mode !== 'compare') setMode('compare'); return state; },
    names: () => [$('nameL').value || 'Left', $('nameR').value || 'Right'],
  };
})();
