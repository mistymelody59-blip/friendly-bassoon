/* DiffLens: API document template */
(function () {
  'use strict';
  const T = window.DiffLensTools, App = window.DiffLensApp;
  const ok = (data) => ({ responseCode: 0, responseMessage: 'Success', errorCode: null, data });
  const ep = (name, path, description, body, data, auth = true) => ({ name, method: 'POST', path, auth, description, fields: Object.keys(body).map((k) => [k, typeof body[k], 'Yes', 'Describe ' + k]), request: body, response: ok(data) });
  const TEMPLATE = {
    title: 'My Open API', version: '1.0', baseUrl: 'https://api.example.com',
    overview: 'This document describes the endpoints, status codes, and request and response samples.',
    errors: [[1, 'Transaction not found'], [5, 'Invalid email address'], [6, 'Unauthorized']],
    endpoints: [
      ep('Request token', '/v1/request_token', 'Register and receive a verification code by email.', { email: 'dev@example.com', organization: 'Example Co', project: 'Shop' }, null, false),
      ep('Verify token', '/v1/verify', 'Exchange the emailed code for an access token.', { code: '123456' }, { token: '<access_token>' }, false),
      ep('Renew token', '/v1/renew_token', 'Renew an expired access token.', { email: 'dev@example.com' }, { token: '<access_token>' }, false),
      ep('Check transaction by MD5', '/v1/check_transaction_by_md5', 'Check a transaction status using its MD5 hash.', { md5: 'd60f3db96913029a2af979a1662c1e72' }, { amount: 1.0, currency: 'USD' }),
    ],
  };
  const valid = (d) => d && typeof d.title === 'string' && Array.isArray(d.errors) && d.errors.every(Array.isArray) && Array.isArray(d.endpoints) && d.endpoints.every((e) => e && e.name && e.method && e.path && Array.isArray(e.fields) && e.fields.every(Array.isArray));
  const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const json = (v) => JSON.stringify(v, null, 2);
  const table = (head, rows) => '<table><tr>' + head.map((h) => '<th>' + h + '</th>').join('') + '</tr>' + rows.map((r) => '<tr>' + r.map((c) => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</table>';
  const block = (title, text) => '<h4>' + title + '</h4><div class="ad-code"><button data-copy>Copy</button><pre>' + esc(text) + '</pre></div>';
  const curl = (d, e) => {
    const q = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";
    return 'curl -X ' + e.method + ' ' + q(d.baseUrl + e.path) + " \\\n  -H 'Content-Type: application/json'" + (e.auth ? " \\\n  -H 'Authorization: Bearer <token>'" : '') + (e.request ? ' \\\n  -d ' + q(JSON.stringify(e.request)) : '');
  };
  const body = (d) =>
    '<h1>' + esc(d.title) + ' <small>v' + esc(d.version) + '</small></h1><p>' + esc(d.overview) + '</p>' +
    '<h2 id="ad-all">Overall API</h2>' + table(['No', 'Name', 'Method', 'URL'], d.endpoints.map((e, i) => [i + 1, e.name, e.method, '{{baseUrl}}' + e.path])) +
    '<h2 id="ad-err">Error codes</h2>' + table(['Code', 'Meaning'], d.errors) +
    d.endpoints.map((e, i) => '<h2 id="ad-' + i + '">' + (i + 1) + '. ' + esc(e.name) + '</h2><p><b class="ad-m">' + esc(e.method) + '</b> <code>' + esc(d.baseUrl + e.path) + '</code></p><p>' + esc(e.description) + '</p>' +
      table(['Field', 'Type', 'Required', 'Description'], e.fields) + block('cURL', curl(d, e)) + (e.request ? block('Request', json(e.request)) : '') + block('Response', json(e.response))).join('');

  const el = document.createElement('div');
  el.dataset.tool = 'apidoc';
  el.innerHTML = '<div class="ad-bar"><input type="search" placeholder="Filter endpoints" aria-label="Filter endpoints"><button class="t-btn" data-a="edit">Edit source</button><button class="t-btn" data-a="open">Import JSON</button><button class="t-btn" data-a="json">Save JSON</button><button class="t-btn" data-a="html">Export HTML</button><button class="t-btn" data-a="reset">Reset template</button><input type="file" accept=".json" hidden></div>' +
    '<div class="banner" hidden role="alert"><span></span></div><div class="ad"><nav></nav><textarea hidden spellcheck="false" aria-label="Document source (JSON)"></textarea><article></article></div>';
  const q = (s) => el.querySelector(s);
  const src = q('textarea'), view = q('article'), nav = q('nav'), search = q('[type=search]'), file = q('[type=file]');
  let doc = TEMPLATE, saved = null;
  try { saved = localStorage.getItem('difflens-apidoc'); } catch (_) {}
  const fail = (m) => { q('.banner').hidden = !m; q('.banner span').textContent = m; };
  function render() {
    view.innerHTML = body(doc);
    nav.textContent = '';
    const f = search.value.toLowerCase();
    [['all', 'Overall API'], ['err', 'Error codes'], ...doc.endpoints.map((e, i) => [i, e.method + ' ' + e.name])]
      .filter(([, n]) => n.toLowerCase().includes(f)).forEach(([id, n]) => {
        const b = document.createElement('button');
        b.textContent = n;
        b.onclick = () => view.querySelector('#ad-' + id).scrollIntoView();
        nav.appendChild(b);
      });
  }
  function apply(text) {
    try {
      const d = JSON.parse(text);
      if (!valid(d)) throw new Error('needs title, errors[] and endpoints[] with name, method, path and fields[].');
      doc = d; render(); fail('');
      try { localStorage.setItem('difflens-apidoc', text); } catch (_) {}
      return true;
    } catch (e) { fail('Preview not updated: ' + e.message); return false; }
  }
  function download(text, name, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }
  const on = (a, fn) => (q('[data-a=' + a + ']').onclick = fn);
  on('edit', () => { src.hidden = !src.hidden; if (!src.hidden) src.value = json(doc); else fail(''); el.classList.toggle('editing-doc', !src.hidden); });
  on('open', () => file.click());
  file.onchange = async () => { const f = file.files[0]; file.value = ''; if (f && apply(await f.text())) src.value = json(doc); };
  on('json', () => download(json(doc), 'api-document.json', 'application/json'));
  on('html', () => download('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>' + esc(doc.title) + '</title><style>body{font:15px/1.6 system-ui;max-width:860px;margin:auto;padding:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:6px 10px;text-align:left}pre{background:#1e1e1e;color:#d8e0d8;padding:14px;border-radius:8px;overflow:auto}button{display:none}</style>' + body(doc), 'api-document.html', 'text/html'));
  on('reset', () => { if (q('[data-a=reset]').textContent !== 'Click again to reset') { q('[data-a=reset]').textContent = 'Click again to reset'; setTimeout(() => (q('[data-a=reset]').textContent = 'Reset template'), 3000); return; } apply(json(TEMPLATE)); src.value = json(doc); });
  let timer = 0;
  src.oninput = () => { clearTimeout(timer); timer = setTimeout(() => apply(src.value), 400); };
  search.oninput = render;
  view.onclick = async (e) => {
    if (!e.target.matches('[data-copy]')) return;
    try { await navigator.clipboard.writeText(e.target.nextSibling.textContent); App.toast('Copied to clipboard'); } catch (_) { App.toast('Copy failed. Select the text and press Ctrl+C.'); }
  };
  if (!saved || !apply(saved)) render();
  T.register('apidoc', 'API Docs', el);
})();
