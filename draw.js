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
    '<button class="t-btn" data-a="undo">Undo</button><button class="t-btn" data-a="redo">Redo</button><button class="t-btn" data-a="del">Delete</button><button class="t-btn" data-a="clear">Clear</button>' +
    '<button class="t-btn" data-a="png">Export PNG</button><button class="t-btn" data-a="save">Save file</button><button class="t-btn" data-a="open">Open file</button><input type="file" accept=".json" hidden></div>' +
    '<div class="d-wrap"><canvas aria-label="Drawing board"></canvas><textarea hidden aria-label="Text to add"></textarea></div>';

  const q = (s) => el.querySelector(s);
  const cv = q('canvas'), cx = cv.getContext('2d'), wrap = q('.d-wrap'), txt = q('textarea'), file = q('input');
  let shapes = [], undo = [], redo = [], tool = 'rect', color = 'ink', sel = null, drag = null, textAt = null;
  const view = { x: 0, y: 0, z: 1 };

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
    c.beginPath();
    if (s.type === 'rect') c.rect(x, y, w, h);
    else if (s.type === 'ellipse') c.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, 2 * Math.PI);
    else if (s.type === 'diamond') { c.moveTo(x + w / 2, y); c.lineTo(x + w, y + h / 2); c.lineTo(x + w / 2, y + h); c.lineTo(x, y + h / 2); c.closePath(); }
    else if (s.type === 'pen') s.pts.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](x + p[0], y + p[1]));
    else {
      c.moveTo(x, y); c.lineTo(x + w, y + h);
      if (s.type === 'arrow') {
        const a = Math.atan2(h, w);
        for (const d of [-0.5, 0.5]) { c.moveTo(x + w, y + h); c.lineTo(x + w - 14 * Math.cos(a + d), y + h - 14 * Math.sin(a + d)); }
      }
    }
    c.stroke();
  }
  function render() {
    const r = wrap.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    if (!r.width) return;
    cv.width = r.width * d; cv.height = r.height * d;
    cx.setTransform(d * view.z, 0, 0, d * view.z, d * view.x, d * view.y);
    const ink = getComputedStyle(el).color;
    shapes.forEach((s) => paint(cx, s, ink));
    if (sel) { const b = bounds(sel); cx.setLineDash([5, 4]); cx.lineWidth = 1; cx.strokeStyle = '#0f766e'; cx.strokeRect(b[0] - 6, b[1] - 6, b[2] + 12, b[3] + 12); cx.setLineDash([]); }
  }
  const point = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left - view.x) / view.z, (e.clientY - r.top - view.y) / view.z]; };
  const hit = (p) => [...shapes].reverse().find((s) => { const [x, y, w, h] = bounds(s); return p[0] >= x - 8 && p[0] <= x + w + 8 && p[1] >= y - 8 && p[1] <= y + h + 8; });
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
    shapes.push({ type: 'text', c: color, x: at[0], y: at[1], w: Math.max(...lines.map((l) => cx.measureText(l).width)), h: lines.length * 26, text });
    save(); render();
  }

  cv.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (textAt) { commitText(); return; }
    const p = point(e);
    cv.setPointerCapture(e.pointerId);
    if (tool === 'hand' || e.button === 1) drag = { pan: [e.clientX - view.x, e.clientY - view.y] };
    else if (tool === 'select') { sel = hit(p) || null; if (sel) drag = { move: p, before: JSON.stringify(shapes) }; }
    else if (tool === 'erase') { drag = { erase: true }; eraseAt(p); }
    else if (tool === 'text') {
      textAt = p; txt.hidden = false;
      txt.style.left = p[0] * view.z + view.x + 'px'; txt.style.top = p[1] * view.z + view.y + 'px';
      txt.focus();
    } else {
      snapshot();
      const s = { type: tool, c: color, x: p[0], y: p[1], w: 0, h: 0 };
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
    else if (drag.move) { sel.x += p[0] - drag.move[0]; sel.y += p[1] - drag.move[1]; drag.move = p; drag.moved = true; }
    else {
      const s = drag.draw;
      if (s.type === 'pen') s.pts.push([p[0] - s.x, p[1] - s.y]);
      else { s.w = p[0] - s.x; s.h = p[1] - s.y; }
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
  on('save', () => download('data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(shapes)), 'drawing.json'));
  on('open', () => file.click());
  file.onchange = async () => {
    const f = file.files[0]; file.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!Array.isArray(data) || !data.every(valid)) throw new Error();
      snapshot(); shapes = data; sel = null; save(); render();
    } catch (_) { App.toast('That file is not a drawing saved from this board.'); }
  };
  el.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => setTool(b.dataset.t)));
  const colors = el.querySelectorAll('[data-c]');
  const setColor = (c) => { color = c; colors.forEach((b) => b.setAttribute('aria-pressed', b.dataset.c === c)); if (sel) { snapshot(); sel.c = c; save(); render(); } };
  colors.forEach((b) => (b.onclick = () => setColor(b.dataset.c)));
  document.addEventListener('keydown', (e) => {
    if (!el.classList.contains('active') || /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) return;
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (k === 'z') { e.preventDefault(); e.shiftKey ? step(redo, undo) : step(undo, redo); }
      else if (k === 'y') { e.preventDefault(); step(redo, undo); }
    } else if (k === 'delete' || k === 'backspace') { e.preventDefault(); remove(); }
    else { const t = TOOLS.find((x) => x[2].toLowerCase() === k); if (t) setTool(t[0]); }
  });
  new ResizeObserver(render).observe(wrap);
  new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  setColor('ink'); setTool('rect');
  T.register('draw', 'Draw', el, () => requestAnimationFrame(render));
})();
