/* DiffLens: lightweight PL/SQL IDE (package spec + body) */
(function () {
  'use strict';
  const T = window.DiffLensTools, App = window.DiffLensApp;
  const KW = new Set(('ACCESSIBLE ALL AND AS ASC AUTHID BEGIN BETWEEN BODY BULK BY CASE CLOSE COLLECT COMMIT CONSTANT CREATE CURRENT_USER CURSOR DECLARE DEFAULT DEFINER DELETE DESC DETERMINISTIC DISTINCT ELSE ELSIF END EXCEPTION EXECUTE EXIT FETCH FOR FORALL FROM FUNCTION GROUP HAVING IF IMMEDIATE IN INDEX INSERT INTO IS JOIN LIKE LOOP NOCOPY NOT NULL OF ON OPEN OR ORDER OTHERS OUT PACKAGE PIPELINED PRAGMA PROCEDURE RAISE RECORD REPLACE RETURN ROLLBACK ROWTYPE SELECT SET SUBTYPE TABLE THEN TRIGGER TYPE UNION UPDATE VALUES WHEN WHERE WHILE WITH NUMBER VARCHAR2 CHAR DATE BOOLEAN INTEGER PLS_INTEGER CLOB BLOB TIMESTAMP').split(' '));

  function scan(src) {
    const re = /(--.*)|(\/\*[\s\S]*?(?:\*\/|$))|(n?q'(?:\[[\s\S]*?\]'|\{[\s\S]*?\}'|\([\s\S]*?\)'|<[\s\S]*?>'|(\S)[\s\S]*?\4')|'(?:[^']|'')*'?)|("[^"\n]*"?)|([A-Za-z_$][\w$#]*)|(\d+(?:\.\d+)?)|(:=|=>|\S)/gi;
    const out = [];
    let m;
    while ((m = re.exec(src))) {
      const type = m[1] || m[2] ? 'com' : m[3] ? 'str' : m[5] ? 'id' : m[6] ? 'word' : m[7] ? 'num' : 'sym';
      out.push({ type, v: m[0], u: m[0].toUpperCase(), pos: m.index });
    }
    return out;
  }

  /* returns { subs: [...], problems: [...] } for one source */
  function analyze(src) {
    const all = scan(src), subs = [], problems = [], stack = [], parens = [];
    const line = (p) => src.slice(0, p).split('\n').length;
    const add = (level, pos, msg) => problems.push({ level, pos, line: line(pos), msg });
    for (const t of all) {
      if (t.v.startsWith('/*') && !(t.v.length > 3 && t.v.endsWith('*/'))) add('error', t.pos, 'Comment is not closed.');
      if (t.type === 'str' && !(t.v.length > 1 && t.v.endsWith("'"))) add('error', t.pos, 'String is not closed.');
    }
    const k = all.filter((t) => t.type !== 'com');
    if (k.slice(0, 12).some((t) => t.u === 'WRAPPED')) {
      add('info', 0, 'This code is wrapped. Unwrap it in the PL/SQL tab first.');
      return { subs, problems };
    }
    const U = (i) => (k[i] && k[i].type === 'word' ? k[i].u : k[i] ? k[i].v : '');
    const name = (t) => (t ? t.v.replace(/"/g, '').toUpperCase() : '');
    /* index of IS / AS / ; that ends a header starting at i */
    const headerEnd = (i) => {
      let d = 0;
      for (; i < k.length; i++) {
        const u = U(i);
        if (u === '(') d++; else if (u === ')') d--;
        else if (!d && (u === 'IS' || u === 'AS' || u === ';')) break;
      }
      return i;
    };
    const signature = (from, to) => k.slice(from, to).map((t) => t.u).join(' ')
      .replace(/ (:=|DEFAULT) ('[^']*'|[^,()]|\([^()]*\))+/g, '')
      .replace(/\b(IN(?! OUT)|DETERMINISTIC|PIPELINED|RESULT_CACHE|PARALLEL_ENABLE)\b/g, '')
      .replace(/\s+/g, ' ').trim();
    let pending = null;
    for (let i = 0; i < k.length; i++) {
      const u = U(i), prev = U(i - 1);
      if (u === '(') parens.push(k[i].pos);
      else if (u === ')') { if (!parens.pop() && parens.length === 0) add('error', k[i].pos, 'Extra closing parenthesis.'); }
      if (k[i].type !== 'word' || prev === '.') continue;
      if (u === 'PACKAGE' && prev !== 'END') {
        let j = U(i + 1) === 'BODY' ? i + 2 : i + 1;
        if (U(j + 1) === '.') j += 2;
        pending = { at: headerEnd(j), name: name(k[j]) };
      } else if ((u === 'PROCEDURE' || u === 'FUNCTION') && prev !== 'END' && k[i + 1]) {
        const e = headerEnd(i + 2), def = U(e) === 'IS' || U(e) === 'AS';
        subs.push({ kind: u === 'FUNCTION' ? 'fn' : 'pr', name: name(k[i + 1]), label: k[i + 1].v, def, sig: signature(i + 2, e), pos: k[i].pos, line: line(k[i].pos) });
        if (def && !/^(LANGUAGE|EXTERNAL)$/.test(U(e + 1))) pending = { at: e, name: name(k[i + 1]) };
      }
      if (pending && i === pending.at) { stack.push({ type: 'HEAD', name: pending.name, pos: k[i].pos }); pending = null; }
      else if (u === 'BEGIN') {
        const top = stack[stack.length - 1];
        if (top && top.type === 'HEAD') top.type = 'BEGIN';
        else stack.push({ type: 'BEGIN', pos: k[i].pos });
      } else if ((u === 'IF' || u === 'LOOP' || u === 'CASE') && prev !== 'END') stack.push({ type: u, pos: k[i].pos });
      else if (u === 'END') {
        const top = stack.pop(), next = U(i + 1);
        const want = /^(IF|LOOP|CASE)$/.test(next) ? next : '';
        if (!top) add('error', k[i].pos, 'END without a matching block.');
        else if (want && top.type !== want) add('error', k[i].pos, 'END ' + want + ' closes a ' + (top.type === 'HEAD' ? 'declaration' : top.type) + ' opened on line ' + line(top.pos) + '.');
        else if (!want && /^(IF|LOOP)$/.test(top.type)) add('error', k[i].pos, top.type + ' on line ' + line(top.pos) + ' needs END ' + top.type + '.');
        else if (!want && top.name && U(i + 2) === ';' && name(k[i + 1]) !== top.name) add('warn', k[i].pos, 'END name does not match ' + top.name + '.');
      }
      if (u === 'WHEN' && U(i + 1) === 'OTHERS' && U(i + 3) === 'NULL') add('warn', k[i].pos, 'WHEN OTHERS THEN NULL hides errors.');
      if (u === 'SELECT' && U(i + 1) === '*') add('info', k[i].pos, 'SELECT * can break when a table changes.');
      if (u === 'COMMIT') add('info', k[i].pos, 'COMMIT inside code: check the caller expects it.');
    }
    stack.forEach((s) => add('error', s.pos, (s.type === 'HEAD' ? s.name : s.type) + ' is never closed with END.'));
    parens.forEach((p) => add('error', p, 'Parenthesis is not closed.'));
    return { subs, problems };
  }

  /* spec vs body */
  function crossCheck(spec, body) {
    const out = [];
    for (const s of spec.subs) {
      const same = body.subs.filter((b) => b.def && b.name === s.name && b.kind === s.kind);
      if (!same.length) out.push({ level: 'error', side: 'spec', pos: s.pos, line: s.line, msg: s.label + ' is in the spec but not in the body.' });
      else if (!same.some((b) => b.sig === s.sig)) out.push({ level: 'warn', side: 'body', pos: same[0].pos, line: same[0].line, msg: s.label + ': parameters or return type differ from the spec.' });
    }
    return out;
  }
  window.DiffLensIDE = { analyze, crossCheck };
  if (!T) return;

  /* ---------- panel ---------- */
  const SAMPLE = {
    spec: 'CREATE OR REPLACE PACKAGE emp_pkg AS\n  PROCEDURE raise_salary(p_id IN NUMBER, p_pct IN NUMBER DEFAULT 5);\n  FUNCTION get_salary(p_id NUMBER) RETURN NUMBER;\n  PROCEDURE remove_emp(p_id NUMBER);\nEND emp_pkg;\n/\n',
    body: 'CREATE OR REPLACE PACKAGE BODY emp_pkg AS\n\n  PROCEDURE raise_salary(p_id IN NUMBER, p_pct IN NUMBER DEFAULT 5) IS\n  BEGIN\n    UPDATE employees SET salary = salary * (1 + p_pct / 100)\n     WHERE employee_id = p_id;\n  END raise_salary;\n\n  FUNCTION get_salary(p_id NUMBER) RETURN NUMBER IS\n    v_sal NUMBER;\n  BEGIN\n    SELECT salary INTO v_sal FROM employees WHERE employee_id = p_id;\n    RETURN v_sal;\n  EXCEPTION\n    WHEN OTHERS THEN NULL;\n  END get_salary;\n\nEND emp_pkg;\n/\n',
  };
  const el = document.createElement('div');
  el.dataset.tool = 'ide';
  el.innerHTML =
    '<div class="t-head"><div><h2>PL/SQL IDE</h2><p>Read and edit a package spec and body. Checks are a quick guide, not an Oracle compile.</p></div>' +
    '<div class="ide-bar"><div class="t-seg"><button data-side="spec">Spec</button><button data-side="body">Body</button></div>' +
    '<button class="t-btn" data-a="open">Open files…</button><button class="t-btn" data-a="sample">Sample</button><button class="t-btn" data-a="save">Download</button><button class="t-btn" data-a="clear">Clear</button>' +
    '<input type="file" multiple accept=".sql,.pks,.pkb,.pls,.txt" hidden></div></div>' +
    '<div class="ide"><aside><h3>Outline</h3><div data-r="outline"></div><h3>Problems</h3><div data-r="problems"></div></aside>' +
    '<div class="ide-ed"><pre class="ide-nums" aria-hidden="true"></pre><div class="ide-code"><pre aria-hidden="true"></pre><textarea spellcheck="false" wrap="off" aria-label="PL/SQL source"></textarea></div></div></div>';
  const q = (s) => el.querySelector(s);
  const ta = q('textarea'), hi = q('.ide-code pre'), nums = q('.ide-nums'), file = q('input[type=file]');
  let code = { spec: '', body: '' }, side = 'spec', timer = 0;
  try { Object.assign(code, JSON.parse(localStorage.getItem('difflens-ide') || '{}')); } catch (_) {}

  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  function paint() {
    const src = ta.value;
    let html = '', at = 0;
    for (const t of scan(src)) {
      const c = t.type === 'word' ? (KW.has(t.u) ? 'kw' : '') : t.type === 'sym' || t.type === 'id' ? '' : t.type;
      html += esc(src.slice(at, t.pos)) + (c ? '<span class="h-' + c + '">' + esc(t.v) + '</span>' : esc(t.v));
      at = t.pos + t.v.length;
    }
    hi.innerHTML = html + esc(src.slice(at)) + '\n';
    nums.textContent = src.split('\n').map((_, i) => i + 1).join('\n');
    sync();
  }
  function sync() { hi.scrollTop = nums.scrollTop = ta.scrollTop; hi.scrollLeft = ta.scrollLeft; }

  function item(box, text, cls, target, pos) {
    const b = document.createElement('button');
    b.textContent = text; b.className = cls;
    b.onclick = () => {
      show(target);
      ta.focus(); ta.setSelectionRange(pos, pos);
      ta.scrollTop = Math.max(0, (ta.value.slice(0, pos).split('\n').length - 4) * 20);
      sync();
    };
    box.appendChild(b);
  }
  function inspect() {
    const res = { spec: analyze(code.spec), body: analyze(code.body) };
    const outline = q('[data-r=outline]'), probs = q('[data-r=problems]');
    outline.textContent = probs.textContent = '';
    for (const s of res[side].subs) {
      const priv = side === 'body' && code.spec && !res.spec.subs.some((x) => x.name === s.name);
      item(outline, (s.kind === 'fn' ? 'ƒ ' : 'P ') + s.label + (priv ? ' (private)' : '') + (side === 'body' && !s.def ? ' (declared)' : ''), '', side, s.pos);
    }
    const list = ['spec', 'body'].flatMap((n) => res[n].problems.map((p) => ({ ...p, side: n })))
      .concat(code.spec && code.body ? crossCheck(res.spec, res.body) : []);
    for (const p of list) item(probs, (p.side === 'spec' ? 'Spec' : 'Body') + ' line ' + p.line + ': ' + p.msg, 'p-' + p.level, p.side, p.pos);
    if (!outline.firstChild) outline.textContent = 'No procedures or functions yet.';
    if (!probs.firstChild) probs.textContent = code.spec || code.body ? 'No problems found.' : 'Open or paste code to check it.';
  }
  function save() { try { localStorage.setItem('difflens-ide', JSON.stringify(code)); } catch (_) {} }
  function show(n) {
    if (n !== side) { side = n; ta.value = code[n]; ta.scrollTop = ta.scrollLeft = 0; }
    el.querySelectorAll('[data-side]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.side === side));
    ta.placeholder = 'Paste the package ' + side + ' here, or open a file…';
    paint(); inspect();
  }
  function edited() {
    code[side] = ta.value; paint();
    clearTimeout(timer); timer = setTimeout(() => { inspect(); save(); }, 300);
  }
  ta.addEventListener('input', edited);
  ta.addEventListener('scroll', sync);
  ta.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.shiftKey) return; // Shift+Tab still leaves the editor
    e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); edited();
  });
  el.querySelectorAll('[data-side]').forEach((b) => (b.onclick = () => show(b.dataset.side)));
  const replaceAll = (next) => { code = next; ta.value = code[side]; show(side); save(); };
  const hasCode = () => code.spec || code.body;
  q('[data-a=sample]').onclick = () => { if (hasCode()) App.toast('Clear the editor first, so your code is not replaced.'); else replaceAll({ ...SAMPLE }); };
  q('[data-a=clear]').onclick = () => replaceAll({ spec: '', body: '' });
  q('[data-a=open]').onclick = () => file.click();
  file.onchange = async () => {
    const files = Array.from(file.files); file.value = '';
    for (const f of files) {
      if (f.size > 1024 * 1024) { App.toast(f.name + ' is larger than 1 MB.'); continue; }
      const text = (await f.text()).replace(/\r\n?/g, '\n');
      // a single file can hold both spec and body
      const at = text.search(/^[ \t]*(create\s+(or\s+replace\s+)?((non)?editionable\s+)?)?package\s+body\b/im);
      if (at > 0 && /\bpackage\b/i.test(text.slice(0, at))) { code.spec = text.slice(0, at); code.body = text.slice(at); side = 'spec'; }
      else { side = at >= 0 || /\.pkb$/i.test(f.name) ? 'body' : 'spec'; code[side] = text; }
    }
    ta.value = code[side]; show(side); save();
  };
  q('[data-a=save]').onclick = () => {
    if (!ta.value) { App.toast('Nothing to download yet.'); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ta.value], { type: 'text/plain;charset=utf-8' }));
    a.download = side === 'spec' ? 'package_spec.pks' : 'package_body.pkb';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  };
  ta.value = code.spec;
  show('spec');
  T.register('ide', 'PL/SQL IDE', el, sync);
})();
