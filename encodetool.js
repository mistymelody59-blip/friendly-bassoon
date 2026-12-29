/* DiffLens: Text <-> Binary / Base64 / Hex (UTF-8) */
(function () {
  'use strict';
  const T = window.DiffLensTools, App = window.DiffLensApp;
  if (!T) return;

  /* ---------- conversion ---------- */
  const NAMES = { binary: 'Binary', base64: 'Base64', hex: 'Hex' };

  function encode(text, fmt, o) {
    const bytes = new TextEncoder().encode(text);
    if (fmt === 'base64') {
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      s = btoa(s);
      return o.urlsafe ? s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : s;
    }
    const radix = fmt === 'binary' ? 2 : 16, width = fmt === 'binary' ? 8 : 2;
    return Array.from(bytes, (b) => b.toString(radix).padStart(width, '0')).join(o.spaces ? ' ' : '');
  }

  /* binary and hex: accept spaced, unspaced, comma separated and prefixed input */
  function parseDigits(input, fmt) {
    const bin = fmt === 'binary', width = bin ? 8 : 2;
    const groups = input.replace(bin ? /0b/gi : /0x|\\x|%/gi, ' ').split(/[\s,;:-]+/).filter(Boolean);
    if (!groups.every((g) => (bin ? /^[01]+$/ : /^[0-9a-f]+$/i).test(g))) {
      throw new Error(bin ? 'Binary can only contain 0 and 1.' : 'Hex can only contain 0–9 and A–F.');
    }
    // separate short bytes (e.g. 7-bit ASCII) are padded; 4-bit nibbles and long runs are joined
    const perByte = groups.length > 1 && groups.every((g) => g.length <= width) && !(bin && groups.every((g) => g.length === 4));
    const all = perByte ? groups.map((g) => g.padStart(width, '0')).join('') : groups.join('');
    if (all.length % width) throw new Error(NAMES[fmt] + ' looks incomplete: the number of digits must be a multiple of ' + width + '.');
    const bytes = new Uint8Array(all.length / width);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(all.substr(i * width, width), bin ? 2 : 16);
    return bytes;
  }

  function parseBase64(input) {
    let s = input.trim().replace(/^data:[^,]*;base64,/i, '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
    if (!/^[A-Za-z0-9+/]*$/.test(s)) throw new Error('This text contains characters that are not valid Base64.');
    if (s.length % 4 === 1) throw new Error('Base64 looks incomplete: part of it may be missing.');
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  }

  function decode(input, fmt) {
    const bytes = fmt === 'base64' ? parseBase64(input) : parseDigits(input, fmt);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch (_) { throw new Error('The input decoded, but the result is not UTF-8 text (it may be an image or other file).'); }
  }

  /* ---------- panel ---------- */
  const el = document.createElement('div');
  el.dataset.tool = 'encode';
  el.innerHTML =
    '<div class="t-head"><div><h2>Text ⇄ Binary, Base64, Hex</h2><p>Convert text to code and back. Uses UTF-8, so Khmer and emoji work. Nothing leaves your browser.</p></div>' +
    '<div class="t-opts"><div class="t-seg" role="group" aria-label="Direction"><button data-dir="enc">Text → Code</button><button data-dir="dec">Code → Text</button></div>' +
    '<div class="t-seg" role="group" aria-label="Format"><button data-fmt="binary">Binary</button><button data-fmt="base64">Base64</button><button data-fmt="hex">Hex</button></div>' +
    '<label data-r="spaces"><input type="checkbox"> Space between bytes</label><label data-r="urlsafe"><input type="checkbox"> URL-safe</label></div></div>' +
    '<div class="t-cols">' +
    '<section class="t-col"><header><h3 data-r="ih"></h3><button data-a="open">Open file…</button><button data-a="clear">Clear</button><input type="file" hidden></header>' +
    '<div class="banner" hidden role="alert"><span></span></div><textarea class="enc-box" data-r="in" spellcheck="false" aria-label="Input"></textarea></section>' +
    '<section class="t-col"><header><h3 data-r="oh"></h3><button class="primary" data-a="copy">Copy</button><button data-a="download">Download</button><button data-a="swap" title="Move the result to the input and reverse the direction">⇄ Swap</button>' +
    '<span class="grp">Send to Compare <button data-a="toL">Left</button><button data-a="toR">Right</button></span></header>' +
    '<textarea class="enc-box" data-r="out" readonly spellcheck="false" aria-label="Result" placeholder="The result appears here."></textarea></section></div>' +
    '<div class="t-status"><span class="chip">Waiting for input</span><span data-r="info"></span></div>';

  const q = (s) => el.querySelector(s);
  const inp = q('[data-r=in]'), out = q('[data-r=out]'), file = q('input[type=file]');
  const o = {
    dir: T.store.get('encode.dir', 'enc'),
    fmt: T.store.get('encode.fmt', 'binary'),
    spaces: T.store.get('encode.spaces', true),
    urlsafe: T.store.get('encode.urlsafe', false),
  };
  const set = (k, v) => { o[k] = v; T.store.set('encode.' + k, v); render(); };

  function run() {
    let result = '', error = '';
    if (inp.value) {
      try { result = o.dir === 'enc' ? encode(inp.value, o.fmt, o) : decode(inp.value, o.fmt); }
      catch (e) { error = e.message; }
    }
    out.value = result;
    q('.banner').hidden = !error;
    q('.banner span').textContent = error;
    ['copy', 'download', 'swap', 'toL', 'toR'].forEach((a) => (q('[data-a=' + a + ']').disabled = !result));
    q('.chip').className = 'chip' + (error ? ' bad' : result ? ' ok' : '');
    q('.chip').textContent = error ? 'Cannot convert' : result ? '✓ Converted' : 'Waiting for input';
    q('[data-r=info]').textContent = result ? inp.value.length.toLocaleString() + ' → ' + result.length.toLocaleString() + ' characters' : '';
  }

  function render() {
    const enc = o.dir === 'enc';
    el.querySelectorAll('[data-dir]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.dir === o.dir));
    el.querySelectorAll('[data-fmt]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.fmt === o.fmt));
    q('[data-r=spaces]').hidden = !enc || o.fmt === 'base64';
    q('[data-r=urlsafe]').hidden = !enc || o.fmt !== 'base64';
    q('[data-r=ih]').textContent = enc ? 'Text' : NAMES[o.fmt];
    q('[data-r=oh]').textContent = enc ? NAMES[o.fmt] : 'Text';
    inp.placeholder = enc ? 'Type or paste text here…' : 'Paste ' + NAMES[o.fmt] + ' here…';
    run();
  }

  el.querySelectorAll('[data-dir]').forEach((b) => (b.onclick = () => set('dir', b.dataset.dir)));
  el.querySelectorAll('[data-fmt]').forEach((b) => (b.onclick = () => set('fmt', b.dataset.fmt)));
  ['spaces', 'urlsafe'].forEach((k) => {
    const c = q('[data-r=' + k + '] input');
    c.checked = o[k];
    c.onchange = () => set(k, c.checked);
  });

  let timer = 0;
  inp.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 200); });
  q('[data-a=clear]').onclick = () => { inp.value = ''; run(); inp.focus(); };
  q('[data-a=open]').onclick = () => file.click();
  file.onchange = () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) { App.toast('Please choose a text file under 2 MB.'); return; }
    f.text().then((t) => { inp.value = t; run(); });
  };
  q('[data-a=swap]').onclick = () => { inp.value = out.value; set('dir', o.dir === 'enc' ? 'dec' : 'enc'); };
  q('[data-a=copy]').onclick = async () => {
    try { await navigator.clipboard.writeText(out.value); App.toast('Copied to clipboard'); }
    catch (_) { out.select(); App.toast('Copy failed. Press Ctrl+C to copy the selected text.'); }
  };
  const outName = () => (o.dir === 'enc' ? o.fmt : 'decoded') + '.txt';
  q('[data-a=download]').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([out.value], { type: 'text/plain;charset=utf-8' }));
    a.download = outName();
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  };
  ['L', 'R'].forEach((side) => (q('[data-a=to' + side + ']').onclick = () => {
    App.loadText(side, out.value, outName());
    location.hash = 'compare';
  }));

  render();
  T.register('encode', 'Text ⇄ Binary', el);
  window.DiffLensEncode = { encode, decode };
})();
