/* DiffLens Notes: sections > pages, rich text, checklists, tables, pictures, search, backup */
(function () {
  'use strict';
  const T = window.DiffLensTools, App = window.DiffLensApp;
  if (!T) return;

  const COLORS = ['#0f766e', '#2563eb', '#9333ea', '#db2777', '#ea580c', '#ca8a04', '#16a34a', '#475569'];
  const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const EMPTY = '<p><br></p>';

  /* =============== storage: IndexedDB with localStorage fallback =============== */
  const storage = (() => {
    const NAME = 'difflens-notes', KEY = 'db';
    let dbp = null;
    function open() {
      if (dbp) return dbp;
      dbp = new Promise((res, rej) => {
        if (!window.indexedDB) return rej(new Error('IndexedDB unavailable'));
        const r = indexedDB.open(NAME, 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
        r.onblocked = () => rej(new Error('blocked'));
      });
      return dbp;
    }
    async function load() {
      try {
        const d = await open();
        return await new Promise((res, rej) => {
          const q = d.transaction('kv').objectStore('kv').get(KEY);
          q.onsuccess = () => res(q.result || null);
          q.onerror = () => rej(q.error);
        });
      } catch (_) {
        try { return JSON.parse(localStorage.getItem(NAME) || 'null'); } catch (e) { return null; }
      }
    }
    async function save(obj) {
      try {
        const d = await open();
        await new Promise((res, rej) => {
          const tx = d.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(obj, KEY);
          tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
        });
      } catch (_) {
        localStorage.setItem(NAME, JSON.stringify(obj)); // throws when full; caller shows the problem
      }
    }
    return { load, save };
  })();

  /* =============== sanitizer (allow-list) for pasted / imported HTML =============== */
  const ALLOWED = new Set(['P', 'DIV', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'H1', 'H2', 'H3', 'H4', 'UL', 'OL', 'LI', 'A', 'IMG', 'PRE', 'CODE', 'BLOCKQUOTE', 'HR', 'SPAN', 'MARK', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'SUB', 'SUP']);
  const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'TITLE', 'HEAD', 'FORM', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA', 'SVG', 'MATH', 'NOSCRIPT', 'TEMPLATE', 'AUDIO', 'VIDEO', 'CANVAS']);
  function clean(node) {
    for (const ch of Array.from(node.childNodes)) {
      if (ch.nodeType === 3) continue;
      if (ch.nodeType !== 1) { ch.remove(); continue; }
      const tag = ch.tagName;
      if (DROP.has(tag)) { ch.remove(); continue; }
      if (!ALLOWED.has(tag)) { clean(ch); ch.replaceWith(...Array.from(ch.childNodes)); continue; }
      for (const a of Array.from(ch.attributes)) {
        const n = a.name.toLowerCase();
        let keep = false;
        if (tag === 'A' && n === 'href') keep = /^(https?:|mailto:|#)/i.test(a.value.trim());
        else if (tag === 'IMG' && n === 'src') keep = /^data:image\/(png|jpe?g|gif|webp|bmp);base64,[A-Za-z0-9+/=]+$/i.test(a.value);
        else if (n === 'alt' || n === 'colspan' || n === 'rowspan') keep = true;
        else if (n === 'class') {
          const cls = a.value.split(/\s+/).filter((c) => c === 'todo' || c === 'done');
          if (cls.length) { ch.setAttribute('class', cls.join(' ')); keep = true; }
        }
        if (!keep) ch.removeAttribute(a.name);
      }
      if (tag === 'A') { ch.setAttribute('target', '_blank'); ch.setAttribute('rel', 'noopener noreferrer'); }
      if (tag === 'IMG' && !ch.getAttribute('src')) { ch.remove(); continue; }
      clean(ch);
    }
  }
  function sanitize(html) {
    const doc = new DOMParser().parseFromString('<!doctype html><body>' + html, 'text/html');
    clean(doc.body);
    return doc.body.innerHTML;
  }

  /* =============== state =============== */
  let db = null;            // { sections: [{id,name,color,pages:[{id,title,html,text,created,updated}]}], sel:{s,p} }
  let saveTimer = 0, dirty = false, query = '', lastDeleted = null, snackTimer = 0;

  const newPage = (title, html) => ({ id: uid(), title: title || '', html: html || EMPTY, text: '', created: Date.now(), updated: Date.now() });
  const newSection = (name, i) => ({ id: uid(), name, color: COLORS[(i || 0) % COLORS.length], pages: [] });

  function welcomeDb() {
    const s = newSection('My notes', 0);
    const p = newPage('Welcome to Notes',
      '<h1>Welcome to Notes</h1><p>Everything you write here is saved automatically in this browser.</p>' +
      '<ul class="todo"><li class="done">Open the Notes tab</li><li>Add a page with <b>+ Page</b></li>' +
      '<li>Start a line with <code>- </code>, <code>1. </code>, <code>[] </code>, <code>&gt; </code> or <code># </code> to format it quickly</li>' +
      '<li>Paste or drop a picture right into the page</li></ul>' +
      '<p>Use <b>Backup</b> at the top to download a copy of all your notes.</p>');
    p.text = 'Welcome to Notes';
    s.pages.push(p);
    return { sections: [s], sel: { s: s.id, p: p.id } };
  }
  const sec = () => db.sections.find((x) => x.id === db.sel.s) || db.sections[0];
  const page = () => { const s = sec(); return s ? s.pages.find((x) => x.id === db.sel.p) || null : null; };
  function ensureSel() {
    if (!db.sections.length) db.sections.push(newSection('My notes', 0));
    const s = sec();
    db.sel.s = s.id;
    if (!s.pages.some((p) => p.id === db.sel.p)) db.sel.p = s.pages.length ? sortedPages(s)[0].id : null;
  }
  const sortedPages = (s) => s.pages.slice().sort((a, b) => b.updated - a.updated);

  /* =============== markup =============== */
  const el = document.createElement('div');
  el.dataset.tool = 'notes';
  el.innerHTML =
    '<div class="t-head"><div><h2>Notes</h2><p>Sections and pages with checklists, tables and pictures. Saved automatically on this device.</p></div>' +
    '<div class="t-opts"><input type="search" class="nt-search" placeholder="Search all notes…" aria-label="Search all notes">' +
    '<button class="t-btn" data-a="backup" title="Download all notes as a file">Backup</button>' +
    '<button class="t-btn" data-a="restore" title="Add notes from a backup file">Restore</button><input type="file" accept=".json,application/json" hidden class="nt-restore"></div></div>' +
    '<div class="nt">' +
    '<aside class="nt-secs" aria-label="Sections"><div class="nt-secs-list"></div><button class="nt-add" data-a="addsec">+ Section</button></aside>' +
    '<aside class="nt-pages" aria-label="Pages"><div class="nt-pages-h"><strong class="nt-secname"></strong><button class="nt-addpage" data-a="addpage">+ Page</button></div><div class="nt-pages-list"></div></aside>' +
    '<main class="nt-main">' +
    '<div class="nt-empty" hidden><p>No page selected.</p><button class="nt-addpage" data-a="addpage">+ New page</button></div>' +
    '<div class="nt-editor">' +
    '<div class="nt-ph"><input class="nt-title" placeholder="Untitled page" aria-label="Page title" maxlength="200">' +
    '<div class="nt-actions"><button class="t-btn" data-a="dup" title="Duplicate this page">Duplicate</button>' +
    '<select class="nt-move" aria-label="Move page to another section"><option value="">Move to…</option></select>' +
    '<button class="t-btn" data-a="export" title="Download this page as an HTML file">Export</button>' +
    '<button class="t-btn danger" data-a="delpage" title="Delete this page">Delete</button></div></div>' +
    '<div class="nt-meta"></div>' +
    '<div class="nt-tools" role="toolbar" aria-label="Formatting">' +
    '<select data-cmd="block" aria-label="Text style"><option value="p">Normal</option><option value="h1">Heading 1</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option></select>' +
    '<span class="sp"></span>' +
    '<button data-cmd="bold" title="Bold (Ctrl+B)"><b>B</b></button><button data-cmd="italic" title="Italic (Ctrl+I)"><i>I</i></button>' +
    '<button data-cmd="underline" title="Underline (Ctrl+U)"><u>U</u></button><button data-cmd="strikeThrough" title="Strikethrough"><s>S</s></button>' +
    '<button data-cmd="mark" title="Highlight (Ctrl+Shift+H)"><span class="hl">A</span></button><span class="sp"></span>' +
    '<button data-cmd="insertUnorderedList" title="Bulleted list">• List</button><button data-cmd="insertOrderedList" title="Numbered list">1. List</button>' +
    '<button data-cmd="todo" title="Checklist">☑ To-do</button><button data-cmd="quote" title="Quote">❝</button><button data-cmd="code" title="Code block">{ }</button><span class="sp"></span>' +
    '<button data-cmd="link" title="Link (Ctrl+K)">Link</button><button data-cmd="table" title="Insert table">Table</button>' +
    '<button data-cmd="image" title="Insert picture">Picture</button><button data-cmd="hr" title="Divider line">―</button>' +
    '<button data-cmd="clear" title="Clear formatting">Clear</button><input type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/bmp" hidden class="nt-img"></div>' +
    '<div class="nt-body" contenteditable="true" spellcheck="true" role="textbox" aria-multiline="true" aria-label="Page content"></div>' +
    '</div></main></div>' +
    '<div class="t-status"><span class="chip ok nt-chip">Saved</span><span class="t-info"></span><span class="t-note">Stored on this device only. Use Backup to keep a copy.</span></div>' +
    '<div class="nt-snack" hidden role="status"><span></span><button>Undo</button></div>';

  const q = (s) => el.querySelector(s);
  const qa = (s) => Array.from(el.querySelectorAll(s));
  const body = q('.nt-body'), titleIn = q('.nt-title'), meta = q('.nt-meta'), chip = q('.nt-chip'), info = q('.t-info');

  /* =============== rendering =============== */
  const fmtDate = (t) => {
    const d = new Date(t), now = new Date();
    return d.toDateString() === now.toDateString() ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  };
  const snippet = (p) => (p.text || '').replace(/\s+/g, ' ').trim().slice(0, 80);

  function renderSections() {
    const list = q('.nt-secs-list');
    list.innerHTML = '';
    db.sections.forEach((s) => {
      const b = document.createElement('div');
      b.className = 'nt-sec' + (s.id === db.sel.s ? ' on' : '');
      b.style.setProperty('--c', s.color);
      b.innerHTML = '<button class="nt-sec-b" data-id="' + s.id + '"><i></i><span>' + esc(s.name) + '</span><em>' + s.pages.length + '</em></button><button class="nt-sec-m" data-id="' + s.id + '" aria-label="Section options for ' + esc(s.name) + '">⋯</button>';
      list.appendChild(b);
    });
  }

  function renderPages() {
    const list = q('.nt-pages-list');
    const s = sec();
    q('.nt-secname').textContent = query ? 'Search results' : s.name;
    let items;
    if (query) {
      const k = query.toLowerCase();
      items = [];
      db.sections.forEach((sx) => sx.pages.forEach((p) => { if ((p.title + ' ' + p.text).toLowerCase().includes(k)) items.push({ p, sx }); }));
      items.sort((a, b) => b.p.updated - a.p.updated);
    } else items = sortedPages(s).map((p) => ({ p, sx: s }));
    if (!items.length) { list.innerHTML = '<div class="nt-none">' + (query ? 'No notes match “' + esc(query) + '”.' : 'No pages yet. Add one with + Page.') + '</div>'; return; }
    list.innerHTML = items.map(({ p, sx }) =>
      '<button class="nt-page' + (p.id === db.sel.p ? ' on' : '') + '" data-s="' + sx.id + '" data-p="' + p.id + '">' +
      '<strong>' + esc(p.title || 'Untitled page') + '</strong><span>' + (esc(snippet(p)) || '<i>No text</i>') + '</span>' +
      '<small>' + (query ? '<b style="color:' + sx.color + '">' + esc(sx.name) + '</b> · ' : '') + fmtDate(p.updated) + '</small></button>').join('');
  }

  function renderMoveList() {
    const s = sec();
    const mv = q('.nt-move');
    mv.innerHTML = '<option value="">Move to…</option>' + db.sections.filter((x) => x.id !== s.id).map((x) => '<option value="' + x.id + '">' + esc(x.name) + '</option>').join('');
    mv.disabled = db.sections.length < 2;
  }

  function renderEditor() {
    const p = page();
    q('.nt-editor').hidden = !p;
    q('.nt-empty').hidden = !!p;
    if (!p) { info.textContent = ''; return; }
    titleIn.value = p.title;
    body.innerHTML = p.html || EMPTY;
    renderMeta();
    renderMoveList();
    updateCount();
  }
  function renderMeta() {
    const p = page();
    if (p) meta.textContent = 'Created ' + new Date(p.created).toLocaleString() + ' · Edited ' + new Date(p.updated).toLocaleString();
  }
  function updateCount() {
    const words = (body.innerText.trim().match(/\S+/g) || []).length;
    const pages = db.sections.reduce((n, s) => n + s.pages.length, 0);
    info.textContent = words.toLocaleString() + ' word' + (words === 1 ? '' : 's') + ' on this page · ' + pages + ' page' + (pages === 1 ? '' : 's') + ' in ' + db.sections.length + ' section' + (db.sections.length === 1 ? '' : 's');
  }
  function renderAll() { ensureSel(); renderSections(); renderPages(); renderEditor(); }

  /* =============== saving =============== */
  function setChip(text, cls) { chip.textContent = text; chip.className = 'chip ' + cls + ' nt-chip'; }
  function schedule() {
    dirty = true;
    setChip('Saving…', '');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persist, 500);
  }
  async function persist() {
    clearTimeout(saveTimer);
    if (!dirty) return;
    dirty = false;
    try { await storage.save(db); setChip('Saved', 'ok'); }
    catch (e) { dirty = true; setChip('Not saved', 'bad'); App.toast('Could not save: the browser storage is full or blocked. Use Backup to keep a copy.'); }
  }
  function touch(p) {
    p.updated = Date.now();
    p.html = body.innerHTML;
    p.text = body.innerText.slice(0, 20000);
    schedule();
  }
  window.addEventListener('pagehide', () => { if (dirty) persist(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && dirty) persist(); });

  /* =============== snackbar with undo =============== */
  function snack(msg, undo) {
    const s = q('.nt-snack');
    s.querySelector('span').textContent = msg;
    s.hidden = false;
    lastDeleted = undo;
    clearTimeout(snackTimer);
    snackTimer = setTimeout(() => { s.hidden = true; lastDeleted = null; }, 7000);
  }
  q('.nt-snack button').onclick = () => {
    if (lastDeleted) lastDeleted();
    lastDeleted = null; q('.nt-snack').hidden = true;
  };

  /* =============== actions: sections & pages =============== */
  function addSection() {
    const name = (prompt('Section name', '') || '').trim();
    if (!name) return;
    const s = newSection(name.slice(0, 60), db.sections.length);
    db.sections.push(s);
    db.sel = { s: s.id, p: null };
    addPage(true);
  }
  function addPage(silent) {
    const s = sec();
    const p = newPage('', EMPTY);
    s.pages.push(p);
    db.sel.s = s.id; db.sel.p = p.id;
    query = ''; q('.nt-search').value = '';
    renderSections(); renderPages(); renderEditor();
    schedule();
    titleIn.focus();
    if (!silent) App.toast('New page added');
  }
  function selectPage(sid, pid) {
    flushEditor();
    db.sel = { s: sid, p: pid };
    renderSections(); renderPages(); renderEditor();
    schedule();
  }
  function flushEditor() { const p = page(); if (p && p.html !== body.innerHTML) touch(p); }

  function deletePage() {
    const s = sec(), p = page();
    if (!p) return;
    const idx = s.pages.indexOf(p);
    s.pages.splice(idx, 1);
    db.sel.p = null;
    ensureSel();
    renderSections(); renderPages(); renderEditor();
    schedule();
    snack('Page deleted', () => { s.pages.splice(idx, 0, p); db.sel = { s: s.id, p: p.id }; renderAll(); schedule(); });
  }
  function dupPage() {
    flushEditor();
    const s = sec(), p = page();
    if (!p) return;
    const c = Object.assign({}, p, { id: uid(), title: (p.title || 'Untitled page') + ' (copy)', created: Date.now(), updated: Date.now() });
    s.pages.push(c);
    db.sel.p = c.id;
    renderSections(); renderPages(); renderEditor(); schedule();
  }
  function movePage(toId) {
    flushEditor();
    const from = sec(), p = page(), to = db.sections.find((x) => x.id === toId);
    if (!p || !to) return;
    from.pages.splice(from.pages.indexOf(p), 1);
    to.pages.push(p);
    db.sel = { s: to.id, p: p.id };
    renderAll(); schedule();
    App.toast('Moved to “' + to.name + '”');
  }
  function deleteSection(id) {
    const idx = db.sections.findIndex((x) => x.id === id);
    const s = db.sections[idx];
    flushEditor();
    db.sections.splice(idx, 1);
    const prevSel = Object.assign({}, db.sel);
    db.sel = { s: (db.sections[Math.max(0, idx - 1)] || {}).id, p: null };
    ensureSel(); renderAll(); schedule();
    snack('Section “' + s.name + '” deleted', () => { db.sections.splice(idx, 0, s); db.sel = prevSel; renderAll(); schedule(); });
  }
  function exportPage() {
    flushEditor();
    const p = page();
    if (!p) return;
    const html = '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(p.title || 'Untitled page') + '</title>\n' +
      '<style>body{font:16px/1.65 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 18px;color:#1c2128}img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid #cfd4dc;padding:6px 10px}pre{background:#f3f4f6;padding:10px;border-radius:6px;overflow:auto}blockquote{border-left:4px solid #cfd4dc;margin-left:0;padding-left:14px;color:#555}mark{background:#fde68a}ul.todo{list-style:none;padding-left:0}ul.todo li:before{content:"☐ "}ul.todo li.done:before{content:"☑ "}ul.todo li.done{color:#777;text-decoration:line-through}</style></head><body>\n<h1>' +
      esc(p.title || 'Untitled page') + '</h1>\n' + sanitize(p.html) + '\n</body></html>\n';
    download(new Blob([html], { type: 'text/html;charset=utf-8' }), (p.title || 'note').replace(/[^\p{L}\p{N} ._-]+/gu, '').trim().replace(/\s+/g, '-') + '.html');
  }
  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name || 'note.html';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    App.toast('Saved ' + a.download);
  }
  function backup() {
    flushEditor();
    const data = { app: 'difflens-notes', version: 1, exported: new Date().toISOString(), sections: db.sections };
    download(new Blob([JSON.stringify(data)], { type: 'application/json' }), 'difflens-notes-' + new Date().toISOString().slice(0, 10) + '.json');
  }
  function restore(file) {
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const d = JSON.parse(String(rd.result));
        if (!d || d.app !== 'difflens-notes' || !Array.isArray(d.sections)) throw new Error('not a notes backup');
        let ns = 0, np = 0;
        d.sections.forEach((s) => {
          const sx = newSection(String(s.name || 'Imported').slice(0, 60), db.sections.length);
          if (/^#[0-9a-f]{6}$/i.test(s.color || '')) sx.color = s.color;
          (Array.isArray(s.pages) ? s.pages : []).forEach((p) => {
            const px = newPage(String(p.title || '').slice(0, 200), sanitize(String(p.html || EMPTY)));
            px.created = +p.created || Date.now(); px.updated = +p.updated || Date.now();
            px.text = String(p.text || '').slice(0, 20000);
            sx.pages.push(px); np++;
          });
          db.sections.push(sx); ns++;
        });
        renderAll(); schedule();
        App.toast('Restored ' + ns + ' section' + (ns === 1 ? '' : 's') + ' and ' + np + ' page' + (np === 1 ? '' : 's'));
      } catch (e) { App.toast('That file is not a DiffLens notes backup.'); }
    };
    rd.readAsText(file);
  }

  /* =============== section menu =============== */
  let menu = null;
  function closeMenu() { if (menu) { menu.remove(); menu = null; } }
  function openMenu(btn, id) {
    closeMenu();
    const s = db.sections.find((x) => x.id === id);
    menu = document.createElement('div');
    menu.className = 'nt-menu';
    menu.innerHTML = '<button data-m="rename">Rename…</button><div class="sw">' + COLORS.map((c) => '<button data-m="color" data-c="' + c + '" style="background:' + c + '" aria-label="Color ' + c + '"' + (c === s.color ? ' class="on"' : '') + '></button>').join('') + '</div><button data-m="del" class="danger">Delete section</button>';
    el.appendChild(menu);
    const r = btn.getBoundingClientRect(), er = el.getBoundingClientRect();
    menu.style.left = Math.min(r.left - er.left, er.width - 200) + 'px';
    menu.style.top = (r.bottom - er.top + 4) + 'px';
    menu.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.m === 'rename') {
        const n = (prompt('Section name', s.name) || '').trim();
        if (n) { s.name = n.slice(0, 60); renderAll(); schedule(); }
      } else if (b.dataset.m === 'color') { s.color = b.dataset.c; renderSections(); renderPages(); schedule(); }
      else if (b.dataset.m === 'del') deleteSection(id);
      closeMenu();
    };
  }
  document.addEventListener('mousedown', (e) => { if (menu && !e.target.closest('.nt-menu') && !e.target.closest('.nt-sec-m')) closeMenu(); });

  /* =============== editor commands =============== */
  const inBody = () => { const s = getSelection(); return s.rangeCount && body.contains(s.anchorNode); };
  const closest = (n, sel) => { while (n && n !== body) { if (n.nodeType === 1 && n.matches(sel)) return n; n = n.parentNode; } return null; };
  function exec(cmd, val) { body.focus(); document.execCommand(cmd, false, val); }

  function toggleMark() {
    if (!inBody()) return;
    const sel = getSelection(), r = sel.getRangeAt(0);
    const m = closest(r.commonAncestorContainer, 'mark');
    if (m) { const nr = document.createRange(); nr.selectNode(m); sel.removeAllRanges(); sel.addRange(nr); document.execCommand('insertHTML', false, m.innerHTML); return; }
    if (r.collapsed) return;
    const d = document.createElement('div');
    d.appendChild(r.cloneContents());
    document.execCommand('insertHTML', false, '<mark>' + d.innerHTML + '</mark>');
  }
  function toggleTodo() {
    body.focus();
    let li = closest(getSelection().anchorNode, 'li');
    if (!li) { document.execCommand('insertUnorderedList'); li = closest(getSelection().anchorNode, 'li'); }
    const ul = li && li.parentNode;
    if (ul && ul.nodeName === 'UL') ul.classList.toggle('todo');
    if (ul && !ul.classList.contains('todo')) ul.querySelectorAll('li.done').forEach((x) => x.classList.remove('done'));
  }
  function makeLink() {
    if (!inBody()) body.focus();
    const sel = getSelection();
    const existing = closest(sel.anchorNode, 'a');
    let url = prompt('Link address', existing ? existing.getAttribute('href') : 'https://');
    if (url === null) return;
    url = url.trim();
    if (!url) { document.execCommand('unlink'); return; }
    if (!/^(https?:|mailto:)/i.test(url)) url = 'https://' + url.replace(/^\/+/, '');
    if (sel.isCollapsed && !existing) document.execCommand('insertHTML', false, '<a href="' + esc(url) + '">' + esc(url) + '</a>');
    else document.execCommand('createLink', false, url);
  }
  function insertTable() {
    const row = '<tr><td><br></td><td><br></td><td><br></td></tr>';
    exec('insertHTML', '<table data-new="1"><tbody>' + row + row + row + '</tbody></table><p><br></p>');
    const t = body.querySelector('table[data-new]');
    if (t) { t.removeAttribute('data-new'); focusCell(t.querySelector('td')); }
  }
  function cmd(name, val) {
    body.focus();
    switch (name) {
      case 'mark': toggleMark(); break;
      case 'todo': toggleTodo(); break;
      case 'quote': exec('formatBlock', closest(getSelection().anchorNode, 'blockquote') ? 'P' : 'BLOCKQUOTE'); break;
      case 'code': exec('formatBlock', closest(getSelection().anchorNode, 'pre') ? 'P' : 'PRE'); break;
      case 'link': makeLink(); break;
      case 'table': insertTable(); break;
      case 'hr': exec('insertHorizontalRule'); break;
      case 'image': q('.nt-img').click(); break;
      case 'clear': exec('removeFormat'); exec('formatBlock', 'P'); break;
      case 'block': exec('formatBlock', val.toUpperCase()); break;
      default: exec(name);
    }
    refreshToolbar();
  }
  qa('.nt-tools [data-cmd]').forEach((b) => {
    if (b.tagName === 'SELECT') b.onchange = () => cmd('block', b.value);
    else { b.onmousedown = (e) => e.preventDefault(); b.onclick = () => cmd(b.dataset.cmd); }
  });
  function refreshToolbar() {
    if (!inBody()) return;
    ['bold', 'italic', 'underline', 'strikeThrough', 'insertUnorderedList', 'insertOrderedList'].forEach((c) => {
      const b = q('.nt-tools [data-cmd=' + c + ']');
      let on = false;
      try { on = document.queryCommandState(c); } catch (_) {}
      b.classList.toggle('on', on);
    });
    q('.nt-tools [data-cmd=mark]').classList.toggle('on', !!closest(getSelection().anchorNode, 'mark'));
    q('.nt-tools [data-cmd=todo]').classList.toggle('on', !!closest(getSelection().anchorNode, 'ul.todo'));
    const li = closest(getSelection().anchorNode, 'ul.todo');
    if (li) q('.nt-tools [data-cmd=insertUnorderedList]').classList.remove('on');
    let v = '';
    try { v = (document.queryCommandValue('formatBlock') || '').toLowerCase().replace(/[<>]/g, ''); } catch (_) {}
    q('.nt-tools select').value = ['h1', 'h2', 'h3'].includes(v) ? v : 'p';
  }
  document.addEventListener('selectionchange', refreshToolbar);

  /* ---- markdown-style shortcuts when pressing Space at the start of a line ---- */
  function placeCaret(node, atEnd) {
    const r = document.createRange();
    r.selectNodeContents(node); r.collapse(!atEnd);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  }
  // swap a whole block for new HTML (avoids the browser merging neighbouring lists) and put the caret inside it
  function replaceBlock(b, html) {
    const r = document.createRange();
    r.selectNode(b);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    document.execCommand('insertHTML', false, html);
    const n = body.querySelector('[data-new]');
    if (n) { n.removeAttribute('data-new'); placeCaret(n.querySelector('li, p') || n, false); }
  }
  function markdownShortcut(e) {
    const sel = getSelection();
    if (!sel.rangeCount || !sel.isCollapsed) return false;
    const r = sel.getRangeAt(0);
    let b = r.startContainer;
    while (b && b !== body && !/^(P|DIV|H1|H2|H3|LI|BLOCKQUOTE)$/.test(b.nodeName)) b = b.parentNode;
    if (!b || b === body) return false;
    const pre = document.createRange();
    pre.selectNodeContents(b); pre.setEnd(r.startContainer, r.startOffset);
    const t = pre.toString();
    if (b.textContent !== t) return false; // only when the marker is the whole line so far
    const inLi = b.nodeName === 'LI';
    let action = null;
    if (!inLi) {
      if (/^#{1,3}$/.test(t)) action = () => { b.innerHTML = '<br>'; placeCaret(b); document.execCommand('formatBlock', false, 'H' + t.length); };
      else if (t === '-' || t === '*') action = () => replaceBlock(b, '<ul data-new="1"><li><br></li></ul>');
      else if (t === '1.') action = () => replaceBlock(b, '<ol data-new="1"><li><br></li></ol>');
      else if (t === '>') action = () => replaceBlock(b, '<blockquote data-new="1"><p><br></p></blockquote>');
      else if (t === '[]' || t === '[ ]') action = () => replaceBlock(b, '<ul class="todo" data-new="1"><li><br></li></ul>');
    } else if ((t === '[]' || t === '[ ]') && b.parentNode.nodeName === 'UL') {
      action = () => { b.innerHTML = '<br>'; placeCaret(b); b.parentNode.classList.add('todo'); };
    }
    if (!action) return false;
    e.preventDefault();
    action();
    return true;
  }

  body.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === ' ' && !mod && !e.altKey && markdownShortcut(e)) { schedule(); return; }
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); cmd('link'); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'h') { e.preventDefault(); cmd('mark'); return; }
    if (e.key === 'Tab' && !mod) {
      const n = getSelection().anchorNode;
      const cell = closest(n, 'td,th');
      if (cell) {
        e.preventDefault();
        const cells = Array.from(cell.closest('table').querySelectorAll('td,th'));
        let i = cells.indexOf(cell) + (e.shiftKey ? -1 : 1);
        if (i >= cells.length) {
          const row = cell.parentNode, nr = row.cloneNode(true);
          nr.querySelectorAll('td,th').forEach((c) => { c.innerHTML = '<br>'; });
          row.parentNode.insertBefore(nr, row.nextSibling);
          i = cells.length;
          const all = Array.from(cell.closest('table').querySelectorAll('td,th'));
          focusCell(all[i]);
        } else if (i >= 0) focusCell(cells[i]);
      } else if (closest(n, 'li')) { e.preventDefault(); document.execCommand(e.shiftKey ? 'outdent' : 'indent'); }
    }
  });
  function focusCell(c) { const r = document.createRange(); r.selectNodeContents(c); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }

  body.addEventListener('input', (e) => {
    const p = page();
    if (!p) return;
    if (body.innerHTML === '' || body.innerHTML === '<br>') body.innerHTML = EMPTY;
    if (e.inputType === 'insertParagraph') {
      const li = closest(getSelection().anchorNode, 'li');
      if (li && li.classList.contains('done')) li.classList.remove('done');
    }
    touch(p);
    updateCount();
    renderPagesSoft(p);
  });
  // update just the current list entry while typing (keeps the list from jumping)
  function renderPagesSoft(p) {
    const b = q('.nt-page.on');
    if (!b) return;
    const t = b.querySelector('strong'), s = b.querySelector('span');
    t.textContent = p.title || 'Untitled page';
    s.innerHTML = esc(snippet(p)) || '<i>No text</i>';
  }
  titleIn.addEventListener('input', () => { const p = page(); if (!p) return; p.title = titleIn.value; p.updated = Date.now(); schedule(); renderPagesSoft(p); });
  titleIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); body.focus(); } });
  body.addEventListener('blur', () => { const p = page(); if (p && p.html !== body.innerHTML) touch(p); renderPages(); });

  /* checklist: click the box area to tick */
  body.addEventListener('mousedown', (e) => {
    const li = e.target.closest && e.target.closest('ul.todo > li');
    if (!li || !body.contains(li)) return;
    if (e.clientX - li.getBoundingClientRect().left < 28 && e.target === li) {
      e.preventDefault();
      li.classList.toggle('done');
      const p = page(); if (p) touch(p);
    }
  });
  body.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a');
    if (a && (e.ctrlKey || e.metaKey)) { window.open(a.href, '_blank', 'noopener'); }
  });

  /* pictures: paste, drop, picker */
  function readImage(file) {
    return new Promise((res) => {
      const fr = new FileReader();
      const plain = () => { fr.onload = () => res(fr.result); fr.readAsDataURL(file); };
      if (file.type === 'image/gif' || file.size < 250 * 1024) return plain();
      const url = URL.createObjectURL(file), im = new Image();
      im.onload = () => {
        const sc = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(im.naturalWidth * sc)); c.height = Math.max(1, Math.round(im.naturalHeight * sc));
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        let out = c.toDataURL('image/webp', 0.85);
        if (!out.startsWith('data:image/webp')) out = c.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.86);
        res(out);
      };
      im.onerror = () => { URL.revokeObjectURL(url); plain(); };
      im.src = url;
    });
  }
  async function insertImage(file) {
    if (!file || !/^image\/(png|jpe?g|gif|webp|bmp)$/.test(file.type)) { App.toast('Only PNG, JPEG, GIF, WebP and BMP pictures can be added.'); return; }
    if (file.size > 15 * 1024 * 1024) { App.toast('Please use a picture under 15 MB.'); return; }
    const url = await readImage(file);
    body.focus();
    document.execCommand('insertImage', false, url);
  }
  q('.nt-img').onchange = (e) => { if (e.target.files[0]) insertImage(e.target.files[0]); e.target.value = ''; };
  body.addEventListener('paste', (e) => {
    const cd = e.clipboardData;
    const imgItem = Array.from(cd.items).find((i) => i.type.startsWith('image/'));
    e.preventDefault();
    if (imgItem && !cd.getData('text/html')) { insertImage(imgItem.getAsFile()); return; }
    const html = cd.getData('text/html');
    if (html) document.execCommand('insertHTML', false, sanitize(html));
    else if (imgItem) insertImage(imgItem.getAsFile());
    else document.execCommand('insertText', false, cd.getData('text/plain'));
  });
  body.addEventListener('dragover', (e) => e.preventDefault());
  body.addEventListener('drop', (e) => {
    e.preventDefault();
    let r = null;
    if (document.caretRangeFromPoint) r = document.caretRangeFromPoint(e.clientX, e.clientY);
    else if (document.caretPositionFromPoint) { const pos = document.caretPositionFromPoint(e.clientX, e.clientY); if (pos) { r = document.createRange(); r.setStart(pos.offsetNode, pos.offset); r.collapse(true); } }
    if (r) { const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
    const f = e.dataTransfer.files[0];
    if (f) insertImage(f);
    else { const t = e.dataTransfer.getData('text/plain'); if (t) document.execCommand('insertText', false, t); }
  });

  /* =============== wiring =============== */
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button, .nt-page');
    if (!b) return;
    if (b.classList.contains('nt-sec-b')) { flushEditor(); db.sel = { s: b.dataset.id, p: null }; query = ''; q('.nt-search').value = ''; ensureSel(); renderAll(); schedule(); return; }
    if (b.classList.contains('nt-sec-m')) { openMenu(b, b.dataset.id); return; }
    if (b.classList.contains('nt-page')) { selectPage(b.dataset.s, b.dataset.p); return; }
    switch (b.dataset.a) {
      case 'addsec': addSection(); break;
      case 'addpage': addPage(); break;
      case 'dup': dupPage(); break;
      case 'delpage': deletePage(); break;
      case 'export': exportPage(); break;
      case 'backup': backup(); break;
      case 'restore': q('.nt-restore').click(); break;
    }
  });
  q('.nt-restore').onchange = (e) => { if (e.target.files[0]) restore(e.target.files[0]); e.target.value = ''; };
  q('.nt-move').onchange = (e) => { if (e.target.value) movePage(e.target.value); };
  const search = q('.nt-search');
  search.addEventListener('input', () => { query = search.value.trim(); renderPages(); });
  search.addEventListener('keydown', (e) => { if (e.key === 'Escape') { search.value = ''; query = ''; renderPages(); } });

  /* =============== start =============== */
  T.register('notes', 'Notes', el, () => { if (db) { renderAll(); } });
  (async () => {
    let d = null;
    try { d = await storage.load(); } catch (_) {}
    if (d && Array.isArray(d.sections) && d.sections.length) {
      d.sections.forEach((s) => (s.pages || (s.pages = [])).forEach((p) => { p.html = sanitize(p.html || EMPTY); }));
      db = d; db.sel = db.sel || {};
    } else { db = welcomeDb(); dirty = true; persist(); }
    renderAll();
    window.DiffLensNotes = { sanitize, get db() { return db; } };
  })();
})();
