(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
  };

  const state = { seq: 0, ctrl: null, result: null, text: '', batch: [], filter: 'all', sort: 'orig', query: '', liveTimer: null };

  const VERDICT_WORD = { fake: 'Likely fake', genuine: 'Likely genuine', uncertain: "Can't tell" };
  const VERDICT_PILL = { fake: 'Fake', genuine: 'Genuine', uncertain: "Can't tell" };
  const CONF_WORD = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' };

  const SAMPLES = {
    detailed: "Bought these headphones three weeks ago for my commute. Noise cancelling is decent on the train but doesn't block out voices completely. Battery lasts about 26 hours, which matches what they advertise. The ear cups get a bit warm after an hour or so. Worth it at this price, though I'd wait for a sale.",
    short: "Works fine. Charger got hot once though.",
    hype: "BEST PRODUCT EVER!!! Amazing quality, perfect in every way, I LOVE IT!!! Highly recommend to everyone, five stars!!!",
    bot: "This blender exceeds all expectations. The quality is outstanding, the design is sleek and modern, and it performs flawlessly in every situation. I would highly recommend it to anyone looking for a reliable and high-quality kitchen appliance.",
    promo: "Great phone case! Visit www.cheap-deals-store.com for 50% off, use code SAVE50 today. Fast shipping, five stars.",
  };

  /* ---------- helpers ---------- */
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => t.classList.remove('show'), 2600);
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function pct(p) { return Math.round(p * 100); }

  function countTo(node, to) {
    const from = Number(node.textContent) || 0;
    if (reduceMotion) { node.textContent = to; return; }
    const t0 = performance.now(), dur = 650;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      node.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /* ---------- theme ---------- */
  $('#themeBtn').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    LS.set('ri.theme', next);
  });

  /* ---------- tabs ---------- */
  function showTab(name) {
    $$('.tab').forEach((b) => {
      const on = b.dataset.tab === name;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    $$('.tabpanel').forEach((p) => { p.hidden = p.id !== 'tab-' + name; });
    if (name === 'history') renderHistory();
    history.replaceState(null, '', '#' + name);
  }
  $$('.tab').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
  $('.tabs').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const tabs = $$('.tab');
    const i = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
    const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    n.focus(); showTab(n.dataset.tab);
  });

  /* ---------- live writing signals (computed in the browser as you type) ---------- */
  const SUPER = new Set(['best', 'perfect', 'amazing', 'awesome', 'excellent', 'incredible', 'outstanding', 'fantastic', 'wonderful', 'flawless', 'flawlessly', 'unbelievable', 'greatest', 'superb', 'phenomenal', 'brilliant', 'stunning', 'exceptional', 'unmatched', 'ultimate']);
  const STOCK = ['highly recommend', 'must buy', 'must have', 'must-have', 'best ever', 'five stars', '5 stars', 'love it', 'exceeds all', 'exceeded my expectations', 'buy it now', 'do not hesitate', "don't hesitate", 'hands down', 'worth every penny', 'will buy again', 'great product', 'great quality'];

  const METERS = [
    { id: 'exclaim', label: 'Exclamation marks', max: 5, good: false, val: (s) => s.exclaim, show: (s) => String(s.exclaim) },
    { id: 'caps', label: 'Capital letters', max: 0.4, good: false, val: (s) => s.caps, show: (s) => Math.round(s.caps * 100) + '%' },
    { id: 'super', label: 'Superlatives', max: 5, good: false, val: (s) => s.sup, show: (s) => String(s.sup) },
    { id: 'stock', label: 'Stock phrases', max: 3, good: false, val: (s) => s.stock, show: (s) => String(s.stock) },
    { id: 'variety', label: 'Word variety', max: 1, good: true, val: (s) => s.variety, show: (s) => (s.words ? Math.round(s.variety * 100) + '%' : '0%') },
  ];

  function liveStats(text) {
    const words = text.match(/[A-Za-z0-9']+/g) || [];
    const letters = (text.match(/[A-Za-z]/g) || []).length;
    const upper = (text.match(/[A-Z]/g) || []).length;
    const lower = words.map((w) => w.toLowerCase());
    const low = text.toLowerCase();
    return {
      words: words.length,
      exclaim: (text.match(/!/g) || []).length,
      caps: letters ? upper / letters : 0,
      sup: lower.filter((w) => SUPER.has(w)).length,
      stock: STOCK.filter((p) => low.includes(p)).length,
      variety: words.length ? new Set(lower).size / words.length : 0,
    };
  }

  function buildMeters() {
    const wrap = $('#signals');
    METERS.forEach((m) => {
      const box = el('div');
      const top = el('div', 'sig-top');
      top.append(el('span', null, m.label));
      const b = el('b', null, '0'); b.id = 'sig-v-' + m.id;
      top.append(b);
      const meter = el('div', 'meter');
      meter.setAttribute('role', 'presentation');
      const i = el('i', m.good ? 'good' : ''); i.id = 'sig-b-' + m.id;
      meter.append(i); box.append(top, meter); wrap.append(box);
    });
  }

  const input = $('#reviewInput');
  function updateLive() {
    const s = liveStats(input.value);
    $('#wordCount').textContent = s.words;
    $('#charCount').textContent = input.value.length;
    METERS.forEach((m) => {
      $('#sig-v-' + m.id).textContent = m.show(s);
      $('#sig-b-' + m.id).style.width = Math.min(100, (m.val(s) / m.max) * 100) + '%';
    });
  }

  input.addEventListener('input', () => {
    updateLive();
    if ($('#liveToggle').checked) {
      clearTimeout(state.liveTimer);
      if (liveStats(input.value).words >= 3) state.liveTimer = setTimeout(() => inspect({ silent: true }), 600);
    }
  });
  input.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); inspect(); }
  });

  /* ---------- examples ---------- */
  function setText(t, run) {
    input.value = t; updateLive();
    if (run) inspect();
  }
  $$('[data-sample]').forEach((b) => b.addEventListener('click', () => setText(SAMPLES[b.dataset.sample], true)));
  $('#shuffleBtn').addEventListener('click', () => {
    const keys = Object.keys(SAMPLES);
    setText(SAMPLES[keys[Math.floor(Math.random() * keys.length)]], true);
  });
  $('#clearBtn').addEventListener('click', () => {
    input.value = ''; updateLive(); input.focus();
    state.result = null;
    $('#verdict').dataset.state = 'empty';
    $('#verdictEmpty').hidden = false; $('#verdictBody').hidden = true;
    $('#sheetSection').hidden = true; $('#findings').hidden = true;
  });
  $('#whatifBtn').addEventListener('click', () => {
    input.focus(); input.setSelectionRange(input.value.length, input.value.length);
    $('#liveToggle').checked = true;
    toast('Live mode on. Edit the text and the score updates.');
  });

  /* ---------- inspect ---------- */
  $('#inspectBtn').addEventListener('click', () => inspect());

  async function inspect({ silent = false } = {}) {
    const text = input.value.trim();
    if (!text) { toast('Paste a review first.'); input.focus(); return; }
    const mine = ++state.seq;
    if (state.ctrl) state.ctrl.abort();
    state.ctrl = new AbortController();
    const btn = $('#inspectBtn');
    btn.setAttribute('aria-busy', 'true'); btn.textContent = 'Inspecting…';
    try {
      const res = await fetch('/api/predict', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }), signal: state.ctrl.signal,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'The server could not inspect this review.');
      if (mine !== state.seq) return;
      state.result = data; state.text = text;
      renderResult(data);
      if (!silent) addHistory(text, data);
    } catch (err) {
      if (err.name === 'AbortError') return;
      const offline = err instanceof TypeError;
      toast(offline ? 'Cannot reach the server. Is app.py still running?' : err.message);
    } finally {
      if (mine === state.seq) { btn.removeAttribute('aria-busy'); btn.textContent = 'Inspect review'; }
    }
  }

  function renderResult(r) {
    const v = $('#verdict');
    v.dataset.state = r.label;
    $('#verdictEmpty').hidden = true; $('#verdictBody').hidden = false;
    $('#verdictWord').textContent = VERDICT_WORD[r.label];
    $('#verdictConf').textContent = CONF_WORD[r.confidence];
    const p = pct(r.probability_fake);
    countTo($('#pctNum'), p);
    $('#pctLabel').textContent = 'chance this review is fake or spam';
    requestAnimationFrame(() => { $('#scaleMarker').style.left = (r.probability_fake * 100) + '%'; });
    $('#stWords').textContent = r.stats.words;
    $('#stEase').textContent = r.stats.reading_ease;
    $('#stFlags').textContent = r.flags.filter((f) => f.severity !== 'good').length;
    renderAnnotated();
    renderFlags(r.flags);
    renderDrivers(r);
    $('#sheetSection').hidden = false; $('#findings').hidden = false;
  }

  /* ---------- annotated review ---------- */
  function renderAnnotated() {
    const r = state.result; if (!r) return;
    const box = $('#annotated'); box.textContent = '';
    const thr = Number($('#sensitivity').value) / 100;
    let i = 0;
    r.tokens.forEach((tk) => {
      const a = Math.abs(tk.w);
      if (a <= thr || a === 0) { box.append(document.createTextNode(tk.t)); return; }
      const m = el('mark', 'm ' + (tk.w > 0 ? 'fake' : 'real'), tk.t);
      m.style.setProperty('--a', String(Math.min(1, a)));
      m.style.setProperty('--i', String(Math.min(i++, 40)));
      m.tabIndex = 0;
      const msg = `"${tk.t}" pushes toward ${tk.w > 0 ? 'fake' : 'genuine'} (strength ${Math.round(a * 100)}%)`;
      m.dataset.msg = msg; m.title = msg;
      box.append(m);
    });
  }
  $('#sensitivity').addEventListener('input', renderAnnotated);
  const caption = $('#markCaption');
  const defaultCaption = caption.textContent;
  $('#annotated').addEventListener('mouseover', (e) => { if (e.target.dataset && e.target.dataset.msg) caption.textContent = e.target.dataset.msg; });
  $('#annotated').addEventListener('focusin', (e) => { if (e.target.dataset && e.target.dataset.msg) caption.textContent = e.target.dataset.msg; });
  $('#annotated').addEventListener('mouseleave', () => { caption.textContent = defaultCaption; });

  /* ---------- flags and drivers ---------- */
  function renderFlags(flags) {
    const ul = $('#flagList'); ul.textContent = '';
    if (!flags.length) { ul.append(el('li', 'none', 'Nothing stood out.')); return; }
    flags.forEach((f) => {
      const li = el('li');
      li.append(el('i', 'dot ' + f.severity));
      const d = el('div');
      d.append(el('b', null, f.title), el('span', null, f.detail));
      li.append(d); ul.append(li);
    });
  }

  function driverRow(name, effect, max) {
    const row = el('div', 'drv');
    row.append(el('span', 'drv-name', name));
    const track = el('div', 'drv-track');
    const l = el('div', 'l'), rr = el('div', 'r');
    const bar = el('i'); bar.style.width = '0%';
    (effect < 0 ? l : rr).append(bar);
    track.append(l, rr); row.append(track);
    requestAnimationFrame(() => { bar.style.width = Math.max(4, (Math.abs(effect) / max) * 100) + '%'; });
    return row;
  }

  function renderDrivers(r) {
    const box = $('#drivers'); box.textContent = '';
    const words = [...r.top_fake_words.slice(0, 4).map((w) => ({ n: w.word, e: w.score })),
                   ...r.top_genuine_words.slice(0, 4).map((w) => ({ n: w.word, e: w.score }))]
      .sort((a, b) => b.e - a.e);
    const style = r.style_signals.slice(0, 5).map((s) => ({ n: s.label, e: s.effect }));
    const maxW = Math.max(0.0001, ...words.map((w) => Math.abs(w.e)));
    const maxS = Math.max(0.0001, ...style.map((w) => Math.abs(w.e)));
    const axis = () => { const a = el('div', 'drv-axis'); a.append(el('span', null, 'toward genuine'), el('span', null, 'toward fake')); return a; };
    if (words.length) {
      const g = el('div', 'drv-group'); g.append(el('p', 'drv-title', 'Words'), axis());
      words.forEach((w) => g.append(driverRow(w.n, w.e, maxW)));
      box.append(g);
    }
    if (style.length) {
      const g = el('div', 'drv-group'); g.append(el('p', 'drv-title', 'Writing style'), axis());
      style.forEach((w) => g.append(driverRow(w.n, w.e, maxS)));
      box.append(g);
    }
    if (!words.length && !style.length) box.append(el('p', 'none', 'Not enough text to explain the score.'));
  }

  /* ---------- copy report ---------- */
  $('#copyBtn').addEventListener('click', async () => {
    const r = state.result; if (!r) return;
    const lines = [
      'Review Inspector report',
      `Verdict: ${VERDICT_WORD[r.label]} (${pct(r.probability_fake)}% fake, ${CONF_WORD[r.confidence].toLowerCase()})`,
      'Review: ' + state.text, '',
      'Flags:', ...(r.flags.length ? r.flags.map((f) => `- [${f.severity}] ${f.title}: ${f.detail}`) : ['- none']),
    ].join('\n');
    try { await navigator.clipboard.writeText(lines); toast('Report copied.'); }
    catch {
      const ta = el('textarea'); ta.value = lines; document.body.append(ta); ta.select();
      try { document.execCommand('copy'); toast('Report copied.'); } catch { toast('Copy failed. Select the text manually.'); }
      ta.remove();
    }
  });

  /* ---------- history ---------- */
  const getHist = () => LS.get('ri.history', []);
  function addHistory(text, r) {
    let h = getHist();
    h = h.filter((x) => x.text !== text);
    h.unshift({ id: Date.now(), ts: Date.now(), text, label: r.label, p: r.probability_fake });
    LS.set('ri.history', h.slice(0, 50));
    updateHistCount();
  }
  function updateHistCount() {
    const n = getHist().length, c = $('#historyCount');
    c.textContent = n; c.hidden = n === 0;
  }
  function renderHistory() {
    const h = getHist(), ul = $('#historyList'); ul.textContent = '';
    $('#historyEmpty').hidden = h.length > 0;
    h.forEach((x) => {
      const li = el('li');
      li.append(el('span', 'pill ' + x.label, VERDICT_PILL[x.label] + ' ' + pct(x.p) + '%'));
      const mid = el('div');
      const snip = el('div', 'snip', x.text); snip.title = x.text;
      const time = el('time', null, new Date(x.ts).toLocaleString());
      mid.append(snip, time);
      const acts = el('div', 'row-actions');
      const open = el('button', 'btn small', 'Open'); open.type = 'button';
      open.addEventListener('click', () => { showTab('inspect'); setText(x.text, true); });
      const del = el('button', 'btn small danger', 'Remove'); del.type = 'button';
      del.addEventListener('click', () => { LS.set('ri.history', getHist().filter((y) => y.id !== x.id)); updateHistCount(); renderHistory(); });
      acts.append(open, del); li.append(mid, acts); ul.append(li);
    });
  }
  $('#histClear').addEventListener('click', () => {
    if (!getHist().length) return;
    if (confirm('Remove all saved reviews from this browser?')) { LS.set('ri.history', []); updateHistCount(); renderHistory(); }
  });
  function download(name, text, type) {
    const a = el('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  $('#histExport').addEventListener('click', () => {
    if (!getHist().length) { toast('No history to export yet.'); return; }
    download('review-history.json', JSON.stringify(getHist(), null, 2), 'application/json');
  });

  /* ---------- batch ---------- */
  function parseCSV(text) {
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') q = false;
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); cell = ''; rows.push(row); row = [];
      } else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((x) => x.trim()));
  }

  function reviewsFromFile(name, text) {
    if (!/\.csv$/i.test(name)) return text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    const rows = parseCSV(text); if (!rows.length) return [];
    const header = rows[0].map((h) => h.trim().toLowerCase());
    let col = header.findIndex((h) => ['review', 'review_text', 'text', 'text_', 'content', 'comment', 'body'].includes(h));
    if (col === -1) { col = 0; return rows.map((r) => (r[col] || '').trim()).filter(Boolean); }
    return rows.slice(1).map((r) => (r[col] || '').trim()).filter(Boolean);
  }

  function loadFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const list = reviewsFromFile(file.name, String(reader.result));
      if (!list.length) { toast('No reviews found in that file.'); return; }
      $('#batchInput').value = list.map((s) => s.replace(/\s+/g, ' ')).join('\n');
      toast(`Loaded ${list.length} reviews from ${file.name}.`);
    };
    reader.onerror = () => toast('Could not read that file.');
    reader.readAsText(file);
  }
  $('#batchFile').addEventListener('change', (e) => { loadFile(e.target.files[0]); e.target.value = ''; });
  const dz = $('#dropzone');
  ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('drag'); }));
  dz.addEventListener('drop', (e) => loadFile(e.dataTransfer.files[0]));

  $('#batchExample').addEventListener('click', () => {
    $('#batchInput').value = Object.values(SAMPLES).join('\n');
  });

  $('#batchRun').addEventListener('click', async () => {
    const texts = $('#batchInput').value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (!texts.length) { toast('Add at least one review, one per line.'); return; }
    const btn = $('#batchRun'); btn.textContent = 'Checking…'; btn.setAttribute('aria-busy', 'true');
    try {
      const res = await fetch('/api/batch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texts }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Batch check failed.');
      state.batch = data.results; state.filter = 'all'; state.query = ''; state.sort = 'orig';
      $('#batchSearch').value = ''; $('#batchSort').value = 'orig';
      $$('#batchFilters .chip').forEach((c) => c.classList.toggle('active', c.dataset.filter === 'all'));
      $('#batchResults').hidden = false;
      renderBatch();
      if (data.truncated) toast('Only the first 500 reviews were checked.');
    } catch (err) {
      toast(err instanceof TypeError ? 'Cannot reach the server. Is app.py still running?' : err.message);
    } finally { btn.textContent = 'Check reviews'; btn.removeAttribute('aria-busy'); }
  });

  function renderBatch() {
    const all = state.batch;
    const count = (k) => all.filter((r) => r.label === k).length;
    const n = all.length || 1;
    const sum = $('#batchSummary'); sum.textContent = '';
    const seg = el('div', 'seg'); seg.setAttribute('role', 'img');
    seg.setAttribute('aria-label', `${count('fake')} fake, ${count('uncertain')} uncertain, ${count('genuine')} genuine`);
    [['s-fake', 'fake'], ['s-unc', 'uncertain'], ['s-real', 'genuine']].forEach(([c, k]) => {
      const i = el('i', c); i.style.width = (count(k) / n * 100) + '%'; seg.append(i);
    });
    const txt = el('div', 'seg-text');
    txt.append(el('span', null, `${all.length} reviews checked`),
      el('span', null, `${count('fake')} likely fake`),
      el('span', null, `${count('uncertain')} can't tell`),
      el('span', null, `${count('genuine')} likely genuine`));
    sum.append(seg, txt);

    let rows = all.map((r, i) => ({ ...r, i }));
    if (state.filter !== 'all') rows = rows.filter((r) => r.label === state.filter);
    if (state.query) rows = rows.filter((r) => r.text.toLowerCase().includes(state.query));
    if (state.sort === 'desc') rows.sort((a, b) => b.probability_fake - a.probability_fake);
    if (state.sort === 'asc') rows.sort((a, b) => a.probability_fake - b.probability_fake);

    const body = $('#batchBody'); body.textContent = '';
    rows.forEach((r) => {
      const tr = el('tr'); tr.tabIndex = 0; tr.title = 'Open in Inspect';
      tr.append(el('td', null, String(r.i + 1)));
      const td = el('td', 'txt'); const cl = el('div', 'clamp', r.text); cl.title = r.text; td.append(cl); tr.append(td);
      const v = el('td'); v.append(el('span', 'pill ' + r.label, VERDICT_PILL[r.label])); tr.append(v);
      tr.append(el('td', 'score-cell', pct(r.probability_fake) + '%'));
      const open = () => { showTab('inspect'); setText(r.text, true); window.scrollTo({ top: 0 }); };
      tr.addEventListener('click', open);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
      body.append(tr);
    });
    $('#batchEmpty').hidden = rows.length > 0;
  }

  $('#batchFilters').addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    state.filter = b.dataset.filter;
    $$('#batchFilters .chip').forEach((c) => c.classList.toggle('active', c === b));
    renderBatch();
  });
  $('#batchSearch').addEventListener('input', (e) => { state.query = e.target.value.trim().toLowerCase(); renderBatch(); });
  $('#batchSort').addEventListener('change', (e) => { state.sort = e.target.value; renderBatch(); });
  $('#batchExport').addEventListener('click', () => {
    if (!state.batch.length) return;
    const esc = (s) => '"' + String(s).replace(/"/g, '""') + '"';
    const csv = ['review,verdict,fake_probability', ...state.batch.map((r) => [esc(r.text), r.label, r.probability_fake].join(','))].join('\n');
    download('review-results.csv', csv, 'text/csv');
  });

  /* ---------- model info ---------- */
  fetch('/api/model-info').then((r) => r.json()).then((m) => {
    const demo = m.source === 'synthetic-demo';
    $('#demoBanner').hidden = !demo;
    const parts = [m.model || 'Model'];
    if (m.f1 != null) parts.push(`F1 ${m.f1} on ${m.n_test} held-out reviews`);
    parts.push(demo ? 'trained on synthetic demo data' : 'data: ' + m.source);
    $('#modelInfo').textContent = parts.join(' | ');
  }).catch(() => { $('#modelInfo').textContent = 'Model details unavailable.'; });

  /* ---------- init ---------- */
  buildMeters(); updateLive(); updateHistCount();
  const initial = location.hash.replace('#', '');
  if (['inspect', 'batch', 'history'].includes(initial)) showTab(initial);
})();
