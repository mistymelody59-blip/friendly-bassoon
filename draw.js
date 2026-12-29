/* DiffLens: simple drawing board */
(function () {
  'use strict';
  const T = window.DiffLensTools, App = window.DiffLensApp;
  if (!T) return;

  const TOOLS = [['select', 'Select', 'V'], ['hand', 'Hand', 'H'], ['rect', 'Rectangle', 'R'], ['diamond', 'Diamond', 'D'], ['ellipse', 'Ellipse', 'O'], ['arrow', 'Arrow', 'A'], ['line', 'Line', 'L'], ['pen', 'Pencil', 'P'], ['text', 'Text', 'T'], ['erase', 'Eraser', 'E']];
  const COLORS = ['ink', '#e03131', '#2f9e44', '#1971c2', '#f08c00'];
  const el = document.createElement('div');
  el.dataset.tool = 'draw';
  el.innerHTML =
    '<div class="d-bar"><div class="t-seg d-tools">' + TOOLS.map((t) => '<button data-t="' + t[0] + '" title="' + t[1] + ' (' + t[2] + ')">' + t[1] + '</button>').join('') + '</div>' +
    '<span>' + COLORS.map((c) => '<button class="d-color" data-c="' + c + '" style="background:' + (c === 'ink' ? 'var(--ink)' : c) + '" aria-label="Color ' + c + '"></button>').join('') + '</span>' +
    '<label>Fill <select data-s="f"><option value="">None</option><option value="#ffc9c9">Red</option><option value="#b2f2bb">Green</option><option value="#a5d8ff">Blue</option><option value="#ffec99">Yellow</option></select></label>' +
    '<label>Width <select data-s="sw"><option value="1">Thin</option><option value="2" selected>Medium</option><option value="4">Bold</option></select></label>' +
    '<label>Style <select data-s="r"><option value="1">Sketchy</option><option value="0">Clean</option></select></label>' +
    '<button class="t-btn" data-a="dup" title="Ctrl+D">Duplicate</button><button class="t-btn" data-a="front" title="]">To front</button><button class="t-btn" data-a="back" title="[">To back</button>' +
    '<button class="t-btn" data-a="zout" aria-label="Zoom out">−</button><button class="t-btn" data-a="zreset" title="Reset zoom">100%</button><button class="t-btn" data-a="zin" aria-label="Zoom in">+</button>' +
    '<button class="t-btn" data-a="undo">Undo</button><button class="t-btn" data-a="redo">Redo</button><button class="t-btn" data-a="del">Delete</button><button class="t-btn" data-a="clear">Clear</button>' +
    '<button class="t-btn" data-a="png">Export PNG</button><button class="t-btn" data-a="save">Save .excalidraw</button><button class="t-btn" data-a="open">Open file</button><input type="file" accept=".excalidraw,.json" hidden></div>' +
    '<div class="d-wrap"><canvas aria-label="Drawing board"></canvas><textarea hidden aria-label="Text to add"></textarea></div>';

  const q = (s) => el.querySelector(s);
  const cv = q('canvas'), cx = cv.getContext('2d'), wrap = q('.d-wrap'), txt = q('textarea'), file = q('input');
  let shapes = [], undo = [], redo = [], tool = 'rect', color = 'ink', sel = null, drag = null, textAt = null;
  const view = { x: 0, y: 0, z: 1 };
  const style = { f: '', sw: 2, r: 1 };
  const newSeed = () => 1 + Math.floor(Math.random() * 2e9);

  /* a shape is {type, c, x, y, w, h} plus pts (pen) or text */
  const valid = (s) => s && TOOLS.some((t) => t[0] === s.type) && [s.x, s.y, s.w, s.h].every(Number.isFinite) && (s.type !== 'pen' || Array.isArray(s.pts)) && (s.type !== 'text' || typeof s.text === 'string');
  try { shapes = JSON.parse(localStorage.getItem('difflens-draw') || '[]').filter(valid); } catch (_) {}
  const save = () => { try { localStorage.setItem('difflens-draw', JSON.stringify(shapes)); } catch (_) { App.toast('Could not save in this browser. Use Save file.'); } };
  const snapshot = () => { undo.push(JSON.stringify(shapes)); if (undo.length > 100) undo.shift(); redo = []; };

  function bounds(s) {
    if (s.type === 'pen') {
      const xs = s.pts.map((p) => p[0] + s.x), ys = s.pts.map((p) => p[1] + s.y);
      const x = Math.min(...xs), y = Math.min(...ys);
      return [x, y, Math.max(...xs) - x, Math.max(...ys) - y];
    }
    return [Math.min(s.x, s.x + s.w), Math.min(s.y, s.y + s.h), Math.abs(s.w), Math.abs(s.h)];
  }
  function paint(c, s, ink) {
    const { x, y, w, h } = s;
    c.strokeStyle = c.fillStyle = s.c === 'ink' ? ink : s.c;
    c.lineWidth = 2; c.lineCap = c.lineJoin = 'round';
    if (s.type === 'text') {
      c.font = '20px system-ui, sans-serif'; c.textBaseline = 'top';
      s.text.split('\n').forEach((l, i) => c.fillText(l, x, y + i * 26));
      return;
    }
    const rc = window.rough.canvas(c.canvas), r = s.r ?? 1;
    const o = { seed: s.seed || 1, roughness: r, disableMultiStroke: !r, stroke: c.strokeStyle, strokeWidth: s.sw || 2, preserveVertices: true };
    if (s.f) Object.assign(o, { fill: s.f, fillStyle: r ? 'hachure' : 'solid', hachureGap: 6, fillWeight: 1.5 });
    if (s.type === 'rect') rc.rectangle(x, y, w, h, o);
    else if (s.type === 'ellipse') rc.ellipse(x + w / 2, y + h / 2, Math.abs(w), Math.abs(h), o);
    else if (s.type === 'diamond') rc.polygon([[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]], o);
    else if (s.type === 'pen') { c.lineWidth = s.sw || 2; c.beginPath(); s.pts.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](x + p[0], y + p[1])); c.stroke(); }
    else {
      rc.line(x, y, x + w, y + h, o);
      if (s.type === 'arrow') {
        const a = Math.atan2(h, w);
        for (const d of [-0.5, 0.5]) rc.line(x + w, y + h, x + w - 14 * Math.cos(a + d), y + h - 14 * Math.sin(a + d), o);
      }
    }
  }
  const handles = (s) => {
    if (s.type === 'text') return [];
    if (s.type === 'line' || s.type === 'arrow') return [[s.x, s.y], [s.x + s.w, s.y + s.h]];
    const [x, y, w, h] = bounds(s);
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  };
  function render() {
    const r = wrap.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    if (!r.width) return;
    cv.width = r.width * d; cv.height = r.height * d;
    cx.setTransform(d * view.z, 0, 0, d * view.z, d * view.x, d * view.y);
    const ink = getComputedStyle(el).color;
    shapes.forEach((s) => paint(cx, s, ink));
    if (sel) { const b = bounds(sel); cx.setLineDash([5, 4]); cx.lineWidth = 1; cx.strokeStyle = '#0f766e'; cx.strokeRect(b[0] - 6, b[1] - 6, b[2] + 12, b[3] + 12); cx.setLineDash([]); cx.fillStyle = '#0f766e'; handles(sel).forEach((p) => cx.fillRect(p[0] - 5 / view.z, p[1] - 5 / view.z, 10 / view.z, 10 / view.z)); }
    q('[data-a=zreset]').textContent = Math.round(view.z * 100) + '%';
  }
  const point = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left - view.x) / view.z, (e.clientY - r.top - view.y) / view.z]; };
  const hit = (p) => [...shapes].reverse().find((s) => {
    if (s.type === 'line' || s.type === 'arrow') {
      const t = Math.max(0, Math.min(1, ((p[0] - s.x) * s.w + (p[1] - s.y) * s.h) / (s.w * s.w + s.h * s.h || 1)));
      return Math.hypot(p[0] - s.x - t * s.w, p[1] - s.y - t * s.h) <= 8 / view.z;
    }
    const [x, y, w, h] = bounds(s); return p[0] >= x - 8 && p[0] <= x + w + 8 && p[1] >= y - 8 && p[1] <= y + h + 8; });
  function setTool(t) {
    commitText(); tool = t; sel = null;
    el.querySelectorAll('[data-t]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.t === t));
    cv.style.cursor = t === 'hand' ? 'grab' : t === 'select' ? 'default' : 'crosshair';
    render();
  }
  function commitText() {
    if (!textAt) return;
    const text = txt.value.trimEnd(), at = textAt;
    textAt = null; txt.hidden = true; txt.value = '';
    if (!text) return;
    snapshot();
    cx.font = '20px system-ui, sans-serif';
    const lines = text.split('\n');
    shapes.push({ seed: newSeed(), type: 'text', c: color, x: at[0], y: at[1], w: Math.max(...lines.map((l) => cx.measureText(l).width)), h: lines.length * 26, text });
    save(); render();
  }

  cv.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (textAt) { commitText(); return; }
    const p = point(e);
    cv.setPointerCapture(e.pointerId);
    if (tool === 'hand' || e.button === 1) drag = { pan: [e.clientX - view.x, e.clientY - view.y] };
    else if (tool === 'select') {
      const hs = sel ? handles(sel) : [], i = hs.findIndex((h) => Math.hypot(h[0] - p[0], h[1] - p[1]) <= 9 / view.z);
      if (i >= 0) drag = { size: true, anchor: hs[(i + (hs.length === 2 ? 1 : 2)) % hs.length], first: i === 0 && hs.length === 2, from: JSON.parse(JSON.stringify(sel)), box: bounds(sel), grab: hs[i], before: JSON.stringify(shapes) };
      else { sel = hit(p) || null; if (sel) drag = { move: p, before: JSON.stringify(shapes) }; }
    }
    else if (tool === 'erase') { drag = { erase: true }; eraseAt(p); }
    else if (tool === 'text') {
      textAt = p; txt.hidden = false;
      txt.style.left = p[0] * view.z + view.x + 'px'; txt.style.top = p[1] * view.z + view.y + 'px';
      txt.focus();
    } else {
      snapshot();
      const s = { type: tool, c: color, x: p[0], y: p[1], w: 0, h: 0, ...style, seed: newSeed() };
      if (tool === 'pen') s.pts = [[0, 0]];
      shapes.push(s); drag = { draw: s };
    }
    render();
  });
  function eraseAt(p) { const s = hit(p); if (s) { snapshot(); shapes.splice(shapes.indexOf(s), 1); } }
  cv.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const p = point(e);
    if (drag.pan) { view.x = e.clientX - drag.pan[0]; view.y = e.clientY - drag.pan[1]; }
    else if (drag.erase) eraseAt(p);
    else if (drag.size) {
      const [ax, ay] = drag.anchor, o = drag.from;
      drag.moved = true;
      if (sel.type === 'pen') {
        const [bx, by, bw, bh] = drag.box;
        const kx = bw ? (p[0] - ax) / (drag.grab[0] - ax) : 1, ky = bh ? (p[1] - ay) / (drag.grab[1] - ay) : 1;
        sel.x = ax + (o.x - ax) * kx; sel.y = ay + (o.y - ay) * ky;
        sel.pts = o.pts.map((v) => [v[0] * kx, v[1] * ky]);
      } else if (drag.first) Object.assign(sel, { x: p[0], y: p[1], w: ax - p[0], h: ay - p[1] });
      else Object.assign(sel, { x: ax, y: ay, w: p[0] - ax, h: p[1] - ay });
    }
    else if (drag.move) { sel.x += p[0] - drag.move[0]; sel.y += p[1] - drag.move[1]; drag.move = p; drag.moved = true; }
    else {
      const s = drag.draw;
      if (s.type === 'pen') s.pts.push([p[0] - s.x, p[1] - s.y]);
      else {
        s.w = p[0] - s.x; s.h = p[1] - s.y;
        if (e.shiftKey && s.type !== 'line' && s.type !== 'arrow') { const m = Math.max(Math.abs(s.w), Math.abs(s.h)); s.w = m * Math.sign(s.w || 1); s.h = m * Math.sign(s.h || 1); }
        else if (e.shiftKey) { const a = Math.round(Math.atan2(s.h, s.w) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(s.w, s.h); s.w = len * Math.cos(a); s.h = len * Math.sin(a); }
      }
    }
    render();
  });
  const end = () => {
    if (!drag) return;
    if (drag.moved) { undo.push(drag.before); redo = []; }
    const s = drag.draw;
    // a click without dragging leaves nothing behind
    if (s && s.type !== 'pen' && Math.abs(s.w) < 3 && Math.abs(s.h) < 3) { shapes.pop(); undo.pop(); }
    drag = null; save(); render();
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', (e) => {
    e.preventDefault(); commitText();
    if (e.ctrlKey || e.metaKey) {
      const p = point(e), z = Math.min(4, Math.max(0.2, view.z * Math.exp(-e.deltaY / 300)));
      view.x += p[0] * (view.z - z); view.y += p[1] * (view.z - z); view.z = z;
    } else { view.x -= e.deltaX; view.y -= e.deltaY; }
    render();
  }, { passive: false });
  txt.addEventListener('blur', commitText);
  txt.addEventListener('keydown', (e) => { if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); commitText(); } });

  function step(from, to) {
    if (!from.length) return;
    to.push(JSON.stringify(shapes)); shapes = JSON.parse(from.pop()); sel = null; save(); render();
  }
  function remove() { if (!sel) return; snapshot(); shapes.splice(shapes.indexOf(sel), 1); sel = null; save(); render(); }
  function download(href, name) { const a = document.createElement('a'); a.href = href; a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
  const on = (a, fn) => (q('[data-a=' + a + ']').onclick = () => { commitText(); fn(); });
  on('undo', () => step(undo, redo));
  on('redo', () => step(redo, undo));
  on('del', remove);
  on('clear', () => { if (!shapes.length) return; snapshot(); shapes = []; sel = null; save(); render(); App.toast('Board cleared. Undo brings it back.'); });
  on('png', () => {
    if (!shapes.length) { App.toast('Draw something first.'); return; }
    const b = shapes.map(bounds), x = Math.min(...b.map((v) => v[0])) - 24, y = Math.min(...b.map((v) => v[1])) - 24;
    const w = Math.max(...b.map((v) => v[0] + v[2])) + 24 - x, h = Math.max(...b.map((v) => v[1] + v[3])) + 24 - y;
    const out = document.createElement('canvas'), k = Math.min(2, 8000 / Math.max(w, h));
    out.width = w * k; out.height = h * k;
    const c = out.getContext('2d');
    c.fillStyle = '#fff'; c.fillRect(0, 0, out.width, out.height);
    c.scale(k, k); c.translate(-x, -y);
    shapes.forEach((s) => paint(c, s, '#1c2128'));
    download(out.toDataURL('image/png'), 'drawing.png');
  });
  const KIND = { rect: 'rectangle', pen: 'freedraw' };
  const toEx = (s, i) => {
    const [, , w, h] = bounds(s);
    const e = { id: 'dl' + i + '-' + s.seed, type: KIND[s.type] || s.type, x: s.x, y: s.y, width: w, height: h, strokeColor: s.c === 'ink' ? '#1e1e1e' : s.c, backgroundColor: s.f || 'transparent', strokeWidth: s.sw || 2, roughness: s.r ?? 1, seed: s.seed || 1 };
    if (s.type === 'line' || s.type === 'arrow') e.points = [[0, 0], [s.w, s.h]];
    if (s.type === 'arrow') e.endArrowhead = 'arrow';
    if (s.type === 'pen') e.points = s.pts;
    if (s.type === 'text') Object.assign(e, { text: s.text, originalText: s.text, fontSize: 20, fontFamily: 2 });
    return e;
  };
  const fromEx = (e) => {
    const type = e.type === 'rectangle' ? 'rect' : e.type === 'freedraw' ? 'pen' : e.type;
    const s = { type, c: !e.strokeColor || e.strokeColor === '#1e1e1e' ? 'ink' : e.strokeColor, f: e.backgroundColor === 'transparent' ? '' : e.backgroundColor, sw: e.strokeWidth, r: e.roughness ? 1 : 0, seed: e.seed, x: e.x, y: e.y, w: e.width, h: e.height };
    if (type === 'text') s.text = e.text;
    if (e.points) {
      if (type === 'pen' || e.points.length > 2) Object.assign(s, { type: 'pen', pts: e.points });
      else [s.w, s.h] = e.points[1];
    }
    return s;
  };
  on('save', () => download('data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify({ type: 'excalidraw', version: 2, source: 'DiffLens', elements: shapes.map(toEx), appState: {}, files: {} })), 'drawing.excalidraw'));
  on('open', () => file.click());
  file.onchange = async () => {
    const f = file.files[0]; file.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const all = Array.isArray(data) ? data : data.elements.filter((e) => !e.isDeleted).map(fromEx);
      const next = all.filter(valid);
      if (all.length && !next.length) throw new Error();
      snapshot(); shapes = next; sel = null; view.x = view.y = 0; view.z = 1; save(); render();
      if (next.length < all.length) App.toast((all.length - next.length) + ' unsupported item(s) were skipped.');
    } catch (_) { App.toast('That file could not be read as a drawing.'); }
  };
  function duplicate() {
    if (!sel) return;
    snapshot(); sel = { ...JSON.parse(JSON.stringify(sel)), x: sel.x + 16, y: sel.y + 16, seed: newSeed() }; shapes.push(sel); save(); render();
  }
  function order(front) {
    if (!sel) return;
    snapshot(); shapes.splice(shapes.indexOf(sel), 1); shapes[front ? 'push' : 'unshift'](sel); save(); render();
  }
  function zoom(z) {
    const cxm = cv.clientWidth / 2, cym = cv.clientHeight / 2, n = Math.min(4, Math.max(0.2, z));
    view.x = cxm - (cxm - view.x) * n / view.z; view.y = cym - (cym - view.y) * n / view.z; view.z = n; render();
  }
  on('dup', duplicate); on('front', () => order(true)); on('back', () => order(false));
  on('zin', () => zoom(view.z * 1.2)); on('zout', () => zoom(view.z / 1.2));
  on('zreset', () => { view.x = view.y = 0; view.z = 1; render(); });
  el.querySelectorAll('[data-s]').forEach((c) => (c.onchange = () => {
    const k = c.dataset.s;
    style[k] = k === 'f' ? c.value : +c.value;
    if (sel) { snapshot(); sel[k] = style[k]; save(); render(); }
    c.blur();
  }));
  el.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => setTool(b.dataset.t)));
  const colors = el.querySelectorAll('[data-c]');
  const setColor = (c) => { color = c; colors.forEach((b) => b.setAttribute('aria-pressed', b.dataset.c === c)); if (sel) { snapshot(); sel.c = c; save(); render(); } };
  colors.forEach((b) => (b.onclick = () => setColor(b.dataset.c)));
  document.addEventListener('keydown', (e) => {
    if (!el.classList.contains('active') || /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) return;
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (k === 'z') { e.preventDefault(); e.shiftKey ? step(redo, undo) : step(undo, redo); }
      else if (k === 'd') { e.preventDefault(); duplicate(); }
      else if (k === 'y') { e.preventDefault(); step(redo, undo); }
    } else if (k === 'delete' || k === 'backspace') { e.preventDefault(); remove(); }
    else if (k === ']' || k === '[') order(k === ']');
    else { const t = TOOLS.find((x) => x[2].toLowerCase() === k); if (t) setTool(t[0]); }
  });
  new ResizeObserver(render).observe(wrap);
  new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  setColor('ink'); setTool('rect');
  T.register('draw', 'Draw', el, () => requestAnimationFrame(render));
})();
