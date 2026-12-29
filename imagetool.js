/* DiffLens: Image <-> Base64 tool */
(function () {
  'use strict';
  const T = window.DiffLensTools, App = window.DiffLensApp;
  if (!T) return;

  const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp', 'image/svg+xml': 'svg', 'image/x-icon': 'ico', 'image/avif': 'avif' };
  const LABEL = { png: 'PNG', jpg: 'JPEG', gif: 'GIF', webp: 'WebP', bmp: 'BMP', svg: 'SVG', ico: 'ICO', avif: 'AVIF' };
  const fmtBytes = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB');

  /* ---------- helpers ---------- */
  function sniff(b) {
    const h = (i, ...v) => v.every((x, k) => b[i + k] === x);
    if (h(0, 0x89, 0x50, 0x4e, 0x47)) return 'image/png';
    if (h(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
    if (h(0, 0x47, 0x49, 0x46, 0x38)) return 'image/gif';
    if (h(0, 0x52, 0x49, 0x46, 0x46) && h(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
    if (h(0, 0x42, 0x4d)) return 'image/bmp';
    if (h(0, 0x00, 0x00, 0x01, 0x00)) return 'image/x-icon';
    if (h(4, 0x66, 0x74, 0x79, 0x70) && /avi[fs]/.test(String.fromCharCode(b[8], b[9], b[10], b[11]))) return 'image/avif';
    const head = new TextDecoder().decode(b.subarray(0, 300)).trimStart().toLowerCase();
    if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'image/svg+xml';
    return null;
  }

  function parseBase64(input) {
    let s = input.trim();
    if (!s) return { empty: true };
    // pull a data URI out of surrounding code such as <img src="..."> or url(...)
    const embedded = /data:[a-z0-9.+/-]+(?:;[a-z0-9=.+-]+)*;base64,[A-Za-z0-9+/=_\s-]+/i.exec(s);
    if (embedded) s = embedded[0];
    let declared = null;
    const m = /^data:([^;,]*)((?:;[^;,]*)*?),/i.exec(s);
    if (m) {
      declared = (m[1] || '').toLowerCase() || null;
      const isB64 = /;base64$/i.test(m[2]);
      s = s.slice(m[0].length);
      if (!isB64) { // plain/percent-encoded data (common for SVG)
        let text;
        try { text = decodeURIComponent(s); } catch (_) { text = s; }
        return finish(new TextEncoder().encode(text), declared);
      }
    }
    s = s.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
    if (!/^[A-Za-z0-9+/]+$/.test(s)) return { error: 'This text contains characters that are not valid Base64.' };
    if (s.length % 4 === 1) return { error: 'The Base64 text looks incomplete (its length is not valid). Part of it may be missing.' };
    s += '='.repeat((4 - (s.length % 4)) % 4);
    let bin;
    try { bin = atob(s); } catch (_) { return { error: 'This text could not be decoded as Base64.' }; }
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return finish(bytes, declared);

    function finish(bytes, declared) {
      const mime = sniff(bytes) || (declared && declared.startsWith('image/') ? declared : null);
      if (!mime) {
        const first = Array.from(bytes.subarray(0, 8)).map((x) => x.toString(16).padStart(2, '0')).join(' ');
        return { error: 'The Base64 decoded fine, but the data does not look like an image (first bytes: ' + first + ').' };
      }
      return { bytes, mime };
    }
  }

  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    App.toast('Saved ' + name);
  }
  async function copyText(t, ok) {
    try { await navigator.clipboard.writeText(t); App.toast(ok || 'Copied to clipboard'); }
    catch (_) { App.toast('Copy failed. Select the text and press Ctrl+C.'); }
  }
  function measure(url) {
    return new Promise((res) => {
      const im = new Image();
      im.onload = () => res({ w: im.naturalWidth, h: im.naturalHeight });
      im.onerror = () => res(null);
      im.src = url;
    });
  }

  /* ---------- markup ---------- */
  const el = document.createElement('div');
  el.dataset.tool = 'image';
  el.innerHTML =
    '<div class="t-head"><div><h2>Image ⇄ Base64</h2><p>Turn an image into Base64 text, or turn Base64 back into a picture. Nothing leaves your browser.</p></div></div>' +
    '<div class="t-cols">' +

    '<section class="t-col" data-side="enc"><header><h3>Image → Base64</h3>' +
    '<button data-a="pick">Choose image…</button><button data-a="eclear">Clear</button><input type="file" accept="image/*" hidden></header>' +
    '<div class="dz" tabindex="0" role="button" aria-label="Choose or drop an image"><div class="dz-empty"><strong>Drop an image here</strong><span>click to choose, or paste with Ctrl+V</span></div><img class="dz-img" alt="Selected image" hidden></div>' +
    '<div class="img-meta" data-r="emeta"></div>' +
    '<header><h3>Output</h3><select data-r="fmt" aria-label="Output format">' +
    '<option value="uri">Data URI</option><option value="raw">Base64 only</option><option value="img">HTML &lt;img&gt;</option><option value="css">CSS background</option><option value="md">Markdown image</option></select>' +
    '<button class="primary" data-a="ecopy" disabled>Copy</button><button data-a="edl" disabled>Download .txt</button></header>' +
    '<textarea class="img-out" readonly spellcheck="false" placeholder="The Base64 text appears here."></textarea></section>' +

    '<section class="t-col" data-side="dec"><header><h3>Base64 → Image</h3>' +
    '<button data-a="paste">Paste</button><button data-a="dclear">Clear</button></header>' +
    '<textarea class="img-in" spellcheck="false" placeholder="Paste Base64 or a data URI here (data:image/png;base64,…). Quotes, url(…) and <img> tags are fine too."></textarea>' +
    '<div class="banner" hidden role="alert"><span></span></div>' +
    '<div class="pv" aria-live="polite"><div class="pv-empty">The picture appears here</div><img class="pv-img" alt="Decoded image" hidden></div>' +
    '<div class="img-meta" data-r="dmeta"></div>' +
    '<header><button class="primary" data-a="ddl" disabled>Download image</button><button data-a="duri" disabled>Copy data URI</button></header></section>' +
    '</div>' +
    '<div class="t-status"><span class="chip" data-r="chip">Waiting for an image or Base64</span><span class="t-note">Large images make long text: Base64 is about 33% bigger than the file.</span></div>';

  const q = (s) => el.querySelector(s);
  const enc = { file: null, b64: '', mime: '', dims: null };
  const dec = { blob: null, mime: '', url: '', bytes: null };

  /* ---------- Image -> Base64 ---------- */
  const fmtSel = q('[data-r=fmt]');
  fmtSel.value = T.store.get('image.fmt', 'uri');
  const out = q('.img-out');

  function buildOutput() {
    if (!enc.b64) { out.value = ''; return; }
    const uri = 'data:' + enc.mime + ';base64,' + enc.b64;
    const f = fmtSel.value;
    out.value = f === 'raw' ? enc.b64
      : f === 'img' ? '<img src="' + uri + '" alt="">'
      : f === 'css' ? 'background-image: url("' + uri + '");'
      : f === 'md' ? '![image](' + uri + ')'
      : uri;
  }
  fmtSel.onchange = () => { T.store.set('image.fmt', fmtSel.value); buildOutput(); };

  function setEncButtons(on) { q('[data-a=ecopy]').disabled = q('[data-a=edl]').disabled = !on; }
  function status(text, cls) { const c = q('[data-r=chip]'); c.textContent = text; c.className = 'chip' + (cls ? ' ' + cls : ''); }

  function encodeFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type) && !/\.(png|jpe?g|gif|webp|bmp|svg|ico|avif)$/i.test(file.name || '')) {
      App.toast('That file is not an image.');
      return;
    }
    if (file.size > 20 * 1024 * 1024) { App.toast('Please choose an image under 20 MB.'); return; }
    const rd = new FileReader();
    rd.onload = async () => {
      const res = String(rd.result);
      const comma = res.indexOf(',');
      enc.b64 = res.slice(comma + 1);
      enc.file = file;
      let mime = res.slice(5, res.indexOf(';'));
      if (!mime.startsWith('image/')) mime = file.type || 'image/png';
      enc.mime = mime;
      const img = q('.dz-img');
      img.src = res; img.hidden = false;
      q('.dz-empty').hidden = true;
      q('.dz').classList.add('has');
      enc.dims = await measure(res);
      const ext = EXT[mime] ? LABEL[EXT[mime]] : mime;
      const grown = Math.round((enc.b64.length / file.size - 1) * 100);
      q('[data-r=emeta]').textContent = (file.name || 'Pasted image') + ' · ' + ext + (enc.dims ? ' · ' + enc.dims.w + '×' + enc.dims.h : '') + ' · ' + fmtBytes(file.size) + ' → ' + fmtBytes(enc.b64.length) + ' as Base64 (+' + grown + '%)';
      buildOutput();
      setEncButtons(true);
      status('✓ Image converted', 'ok');
    };
    rd.onerror = () => App.toast('Could not read that file.');
    rd.readAsDataURL(file);
  }
  function clearEnc() {
    enc.b64 = ''; enc.file = null;
    q('.dz-img').hidden = true; q('.dz-img').removeAttribute('src');
    q('.dz-empty').hidden = false; q('.dz').classList.remove('has');
    q('[data-r=emeta]').textContent = '';
    out.value = ''; setEncButtons(false);
    status('Waiting for an image or Base64');
  }

  const file = q('input[type=file]');
  const dz = q('.dz');
  q('[data-a=pick]').onclick = () => file.click();
  dz.onclick = () => file.click();
  dz.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } };
  file.onchange = () => { encodeFile(file.files[0]); file.value = ''; };
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drop'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('drop'));
  dz.addEventListener('drop', (e) => { e.preventDefault(); dz.classList.remove('drop'); encodeFile(e.dataTransfer.files[0]); });
  q('[data-a=eclear]').onclick = clearEnc;
  q('[data-a=ecopy]').onclick = () => copyText(out.value, 'Base64 copied');
  q('[data-a=edl]').onclick = () => {
    const base = enc.file && enc.file.name ? enc.file.name.replace(/\.[^.]+$/, '') : 'image';
    download(new Blob([out.value], { type: 'text/plain;charset=utf-8' }), base + '-base64.txt');
  };
  // paste an image from the clipboard (only while this tab is open and no text box is focused)
  document.addEventListener('paste', (e) => {
    if (!el.classList.contains('active') || /^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName)) return;
    const it = Array.from(e.clipboardData.items).find((i) => i.type.startsWith('image/'));
    if (it) { e.preventDefault(); encodeFile(it.getAsFile()); }
  });

  /* ---------- Base64 -> Image ---------- */
  const inp = q('.img-in');
  let timer = 0;
  function showError(msg) {
    const b = q('.banner');
    b.hidden = !msg; b.querySelector('span').textContent = msg || '';
  }
  function resetPreview() {
    if (dec.url) URL.revokeObjectURL(dec.url);
    dec.url = ''; dec.blob = null;
    q('.pv-img').hidden = true; q('.pv-img').removeAttribute('src');
    q('.pv-empty').hidden = false;
    q('[data-r=dmeta]').textContent = '';
    q('[data-a=ddl]').disabled = q('[data-a=duri]').disabled = true;
  }
  async function decode() {
    const r = parseBase64(inp.value);
    resetPreview();
    if (r.empty) { showError(''); status('Waiting for an image or Base64'); return; }
    if (r.error) { showError(r.error); status('Cannot read Base64', 'bad'); return; }
    const blob = new Blob([r.bytes], { type: r.mime });
    const url = URL.createObjectURL(blob);
    const dims = await measure(url);
    if (!dims) { URL.revokeObjectURL(url); showError('The data was decoded, but the browser could not display it as ' + r.mime.replace('image/', '').toUpperCase() + '. It may be damaged or cut short.'); status('Cannot display image', 'bad'); return; }
    showError('');
    dec.blob = blob; dec.mime = r.mime; dec.url = url; dec.bytes = r.bytes;
    const img = q('.pv-img');
    img.src = url; img.hidden = false; q('.pv-empty').hidden = true;
    const ext = EXT[r.mime] || r.mime.split('/')[1];
    q('[data-r=dmeta]').textContent = (LABEL[ext] || ext.toUpperCase()) + ' · ' + dims.w + '×' + dims.h + ' · ' + fmtBytes(r.bytes.length);
    q('[data-a=ddl]').disabled = q('[data-a=duri]').disabled = false;
    status('✓ Image decoded', 'ok');
  }
  inp.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(decode, 250); });
  inp.addEventListener('paste', () => setTimeout(decode, 0));
  q('[data-a=dclear]').onclick = () => { inp.value = ''; decode(); inp.focus(); };
  q('[data-a=paste]').onclick = async () => {
    try { inp.value = await navigator.clipboard.readText(); decode(); }
    catch (_) { App.toast('Your browser blocked clipboard access. Click the box and press Ctrl+V.'); inp.focus(); }
  };
  q('[data-a=ddl]').onclick = () => download(dec.blob, 'image.' + (EXT[dec.mime] || 'img'));
  q('[data-a=duri]').onclick = () => {
    let s = '';
    const b = dec.bytes;
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    copyText('data:' + dec.mime + ';base64,' + btoa(s), 'Data URI copied');
  };
  const pv = q('.pv');
  pv.addEventListener('dragover', (e) => { e.preventDefault(); });

  T.register('image', 'Image ⇄ Base64', el, () => { if (!inp.value && !enc.b64) status('Waiting for an image or Base64'); });
  window.DiffLensImage = { parseBase64, sniff };
})();
