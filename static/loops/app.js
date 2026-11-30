(function () {
  'use strict';
  const L = window.Loops;
  const $ = (id) => document.getElementById(id);
  const src = $('src'), gutter = $('gutter'), title = $('title'), loopsBox = $('loops');
  const STORE = 'loops:text';
  let fig = null;
  let timer = null;

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => t.classList.remove('show'), 2600);
  }
  function save(text) { try { localStorage.setItem(STORE, text); } catch (e) { /* private mode */ } }
  function load() { try { return localStorage.getItem(STORE); } catch (e) { return null; } }

  function paintGutter(errors) {
    const n = src.value.split('\n').length;
    const bad = new Set((errors || []).map((e) => e.line));
    let html = '';
    for (let i = 1; i <= n; i++) html += (bad.has(i) ? '<span class="bad">' + i + '</span>' : i) + '\n';
    gutter.innerHTML = html;
    gutter.scrollTop = src.scrollTop;
  }
  src.addEventListener('scroll', () => { gutter.scrollTop = src.scrollTop; });

  function describeLoops(r) {
    loopsBox.textContent = '';
    if (!r || !r.loops || r.errors.length) return;
    const loops = r.loops.filter((x) => !x.internal);
    if (!loops.length) { loopsBox.textContent = 'No feedback loops yet. A loop forms when a stock affects one of its own flows.'; return; }
    const p = document.createElement('div');
    p.textContent = loops.length + (loops.length === 1 ? ' feedback loop' : ' feedback loops') + ' found';
    loopsBox.appendChild(p);
    const ul = document.createElement('ul');
    loops.slice(0, 12).forEach((Lp) => {
      const li = document.createElement('li');
      li.className = Lp.type;
      const b = document.createElement('b');
      b.textContent = Lp.id;
      li.appendChild(b);
      li.appendChild(document.createTextNode(' ' + (Lp.label ? Lp.label + ': ' : '') + Lp.display.map(L.engine.niceName).join(' → ') + ' → back'));
      ul.appendChild(li);
    });
    loopsBox.appendChild(ul);
    if (loops.length > 12) {
      const more = document.createElement('div');
      more.textContent = 'and ' + (loops.length - 12) + ' longer loops';
      loopsBox.appendChild(more);
    }
  }

  function onResult(r) {
    paintGutter(r.errors);
    title.textContent = r.model && r.model.title ? r.model.title : '';
    describeLoops(r);
  }

  // write `at` lines back into the text after a drag
  function writeLayout(layout) {
    const lines = src.value.replace(/\s+$/, '').split('\n').filter((l) => !/^\s*at\s+\S+\s+-?[\d.]+\s+-?[\d.]+\s*$/i.test(l));
    while (lines.length && /^\s*#\s*layout\b/i.test(lines[lines.length - 1])) lines.pop();
    while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
    const keys = Object.keys(layout);
    const body = keys.map((k) => 'at ' + k + ' ' + Math.round(layout[k].x) + ' ' + Math.round(layout[k].y));
    const text = lines.join('\n') + '\n\n# Layout\n' + body.join('\n') + '\n';
    const top = src.scrollTop;
    src.value = text;
    src.scrollTop = top;
    fig.layoutOverride = null;
    fig.setText(text, true);
    save(text);
  }

  function setModel(text, opts) {
    src.value = text;
    save(text);
    if (!fig) {
      fig = L.figure($('fig'), text, { editable: true, onResult, onLayout: writeLayout });
      L.current = fig;
    } else {
      fig.layoutOverride = null;
      fig._autoKey = null;
      fig.setText(text);
    }
    if (opts && opts.sweep) (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => fig.sweep(2200));
  }

  src.addEventListener('input', () => {
    paintGutter(fig && fig.result ? fig.result.errors : []);
    clearTimeout(timer);
    timer = setTimeout(() => {
      save(src.value);
      fig.setText(src.value, true);
    }, 220);
  });
  src.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      const s = src.selectionStart;
      src.setRangeText('  ', s, src.selectionEnd, 'end');
      src.dispatchEvent(new Event('input'));
    }
  });

  // examples
  const sel = $('example');
  const none = document.createElement('option');
  none.value = ''; none.textContent = 'Choose one';
  sel.appendChild(none);
  L.examples.forEach((ex) => {
    const o = document.createElement('option');
    o.value = ex.id; o.textContent = ex.name;
    sel.appendChild(o);
  });
  sel.addEventListener('change', () => {
    const ex = L.examples.find((e) => e.id === sel.value);
    if (ex) { setModel(ex.text, { sweep: true }); history.replaceState(null, '', location.pathname); }
  });
  $('new').addEventListener('click', () => { sel.value = ''; setModel(L.blank); });
  $('tidy').addEventListener('click', () => {
    const lines = src.value.split('\n').filter((l) => !/^\s*at\s+/i.test(l) && !/^\s*#\s*layout\b/i.test(l));
    setModel(lines.join('\n').replace(/\n{3,}/g, '\n\n'));
    toast('Laid out again. Drag anything to pin it.');
  });

  // sharing and export
  async function copy(text, msg) {
    try { await navigator.clipboard.writeText(text); toast(msg); }
    catch (e) { window.prompt('Copy this:', text); }
  }
  $('share').addEventListener('click', async () => {
    const code = await L.encode(src.value);
    history.replaceState(null, '', '#m=' + code);
    copy(location.href, 'Share link copied');
  });
  $('post').addEventListener('click', () => {
    const t = fig && fig.result && fig.result.model ? fig.result.model.title : '';
    const sc = '{{< loops caption="' + (t ? t + '. ' : '') + 'Drag across the chart to see which loop drives the system at each moment." >}}\n' + src.value.replace(/\s+$/, '') + '\n{{< /loops >}}\n';
    copy(sc, 'Shortcode copied. Paste it into a post.');
  });
  function fileName(ext) {
    const t = (fig && fig.result && fig.result.model && fig.result.model.title) || 'loops';
    return t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.' + ext;
  }
  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  $('svg').addEventListener('click', async () => {
    if (!fig || fig.result.errors.length) return toast('Fix the errors first');
    download(new Blob([await fig.toSVG({ title: true })], { type: 'image/svg+xml' }), fileName('svg'));
  });
  $('png').addEventListener('click', async () => {
    if (!fig || fig.result.errors.length) return toast('Fix the errors first');
    download(await fig.toPNG(2, { title: true }), fileName('png'));
  });

  // drafting with Claude
  const dlg = $('draft');
  $('claude').addEventListener('click', () => { if (dlg.showModal) dlg.showModal(); });
  $('cancel').addEventListener('click', () => dlg.close());
  $('copyprompt').addEventListener('click', () => {
    const d = $('describe').value.trim();
    if (!d) { $('describe').focus(); return; }
    const prompt = 'Write a system dynamics model of the system below in the "Loops" model language, and reply with only the model text.\n\n' +
      L.reference + '\n\nGuidance:\n- Use stocks for things that accumulate; flows change stocks; auxiliaries hold intermediate effects.\n' +
      '- Give every constant a sensible slider range with "in low to high".\n- Use smooth(…) where information or perception arrives late.\n' +
      '- Name the two to four loops that matter with loop "…": lines.\n- Pick time units and a horizon long enough to show the behaviour.\n- Leave out "at" lines; the tool lays out the diagram.\n\n' +
      'Here is an example model:\n\n' + L.examples[0].text.replace(/\n# Layout[\s\S]*$/, '\n') + '\nSystem to model:\n' + d + '\n';
    copy(prompt, 'Prompt copied. Paste the model Claude writes into the editor.');
    dlg.close();
  });

  $('ref').textContent = L.reference;

  // start: share link, then the last model, then the first example
  (async () => {
    let text = null;
    const m = /#m=([A-Za-z0-9_-]+)/.exec(location.hash);
    if (m) { try { text = await L.decode(m[1]); } catch (e) { toast('That share link could not be read'); } }
    if (!text) text = load();
    const first = !text;
    if (!text) { text = L.examples[0].text; sel.value = L.examples[0].id; }
    setModel(text, { sweep: first || !!m });
  })();
})();
