/* T17 OCR Benchmark Lab: open a labelled OCR dataset (folder with manifest.jsonl + images, e.g. HW100), run the
   app's own OCR engines on it (Tesseract / VietOCR modules from the AI Module Manager, optional Smart Scan first),
   see picture, ground truth, reading and the errors side by side, and export a report (Markdown / CSV / JSON).
   Results of scripts/hw100/bench.cjs (results.json) can be opened too, to browse runs made outside the app.
   Everything stays on this computer: files are read with the browser file picker, nothing is uploaded.
   Uses window.T17OcrMetrics (vision/ocr-metrics.js), window.T17VisionEngine, window.T17Scan, window.T17Keys. */
(function () {
  'use strict';
  const M = () => window.T17OcrMetrics;
  const ENGINES = { tesseract: { label: 'Tesseract (chữ in)', module: 't17.text-vision', options: { mode: 'all', languages: ['vie', 'eng'] } },
    vietocr: { label: 'VietOCR (chữ viết tay)', module: 't17.handwriting-vi', options: { correct: true } } };
  const L = { samples: [], runs: [], cur: -1, filter: 'all', sort: 'id', sel: null, busy: false, stop: false, urls: [] };
  let root = null;
  const $ = s => root.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const pct = v => (100 * (v || 0)).toFixed(1) + '%';

  /* ---------- dataset / results loading ---------- */
  async function openFolder(files) {
    const list = [...files], by = new Map(list.map(f => [(f.webkitRelativePath || f.name).split('/').slice(1).join('/') || f.name, f]));
    const man = list.find(f => /(^|\/)manifest\.jsonl$/.test(f.webkitRelativePath || f.name));
    for (const u of L.urls) URL.revokeObjectURL(u); L.urls = [];
    let rows;
    if (man) rows = (await man.text()).split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l));
    else { // a plain folder: NAME.png + NAME.gt.txt (or labels/NAME.txt)
      rows = []; for (const f of list) { if (!/\.(png|jpe?g|webp)$/i.test(f.name)) continue; const b = f.name.replace(/\.[^.]+$/, '');
        const t = list.find(x => x.name === b + '.gt.txt' || x.name === b + '.txt' && /labels\//.test(x.webkitRelativePath || '')); if (t) rows.push({ id: b, split: 'all', ground_truth: (await t.text()).trim(), _img: f }); }
    }
    L.samples = rows.map(r => { const f = r._img || by.get(r.image_path) || list.find(x => (x.webkitRelativePath || '').endsWith('/' + r.image_path));
      const url = f ? URL.createObjectURL(f) : null; if (url) L.urls.push(url);
      return { id: r.id, split: r.split || 'all', gt: M().nfc(r.ground_truth || ''), file: f || null, url, meta: r }; }).filter(s => s.gt);
    const missing = L.samples.filter(s => !s.file).length;
    status(L.samples.length + ' mẫu' + (missing ? ' · ' + missing + ' mẫu thiếu ảnh (chỉ xem được chữ)' : '') + ' · ' + splitText());
    // runs from another dataset no longer match
    L.runs = L.runs.filter(r => r.rows.some(x => L.samples.some(s => s.id === x.id))); render();
  }
  function splitText() { const c = {}; for (const s of L.samples) c[s.split] = (c[s.split] || 0) + 1; return Object.entries(c).map(([k, v]) => k + ' ' + v).join(' · '); }
  async function openResults(file) {
    const o = JSON.parse(await file.text()); if (!o.configs) throw new Error('không phải tệp kết quả của scripts/hw100/bench.cjs');
    for (const [name, c] of Object.entries(o.configs)) addRun({ name: name + ' (bench)', engine: name, scan: !!(c.cfg && c.cfg.scan), when: o.generated, cpu: o.cpu, msPerImage: c.msPerImage, peakRssMB: c.peakRssMB,
      rows: c.rows.map(r => ({ id: r.id, split: r.split, hyp: r.hyp, ms: r.ms })) });
    if (!L.samples.length) L.samples = o.configs[Object.keys(o.configs)[0]].rows.map(r => ({ id: r.id, split: r.split, gt: null, url: null }));
    status('Đã mở ' + Object.keys(o.configs).length + ' lần chạy từ ' + file.name + (L.samples.some(s => s.gt == null) ? ' · mở thư mục bộ dữ liệu để thấy ảnh và đáp án' : ''));
    render();
  }
  function addRun(run) { L.runs.push(run); L.cur = L.runs.length - 1; }
  // score a run against the loaded ground truth (runs keep only the readings)
  function scored(run) {
    const gt = new Map(L.samples.map(s => [s.id, s])); const rows = [];
    for (const r of run.rows) { const s = gt.get(r.id); if (!s || s.gt == null) continue; rows.push(Object.assign({ id: r.id, split: s.split, hyp: r.hyp, ms: r.ms }, M().score(r.hyp, s.gt))); }
    const by = k => M().sum(rows.filter(r => k === 'all' || r.split === k));
    return { rows, all: by('all'), dev: by('dev'), test: by('test') };
  }

  /* ---------- running the app's engines ---------- */
  async function loadImage(s) { const bmp = await createImageBitmap(s.file); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0); bmp.close && bmp.close(); return c; }
  function smartScan(c) { const S = window.T17Scan; const x = c.getContext('2d'), im = x.getImageData(0, 0, c.width, c.height);
    const r = S.processPage({ width: im.width, height: im.height, data: im.data }, Object.assign(S.defaultJob('handwriting'), { autoCrop: false }), { limit: Math.min(2400, Math.round(Math.max(c.width, c.height) * 1.2)) });
    const o = document.createElement('canvas'); o.width = r.image.width; o.height = r.image.height; o.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(r.image.data), r.image.width, r.image.height), 0, 0); return o; }
  async function run() {
    const V = window.T17VisionEngine; if (!V || !V.available) { status('Chạy OCR cần bản desktop có module OCR đã cài (AI Module Manager). Vẫn có thể mở tệp kết quả của scripts/hw100/bench.cjs.'); return; }
    const eid = $('[data-ol=engine]').value, E = ENGINES[eid], scan = $('[data-ol=scan]').checked, only = $('[data-ol=runsplit]').value;
    const todo = L.samples.filter(s => s.file && (only === 'all' || s.split === only)); if (!todo.length) { status('Chưa có ảnh: mở thư mục bộ dữ liệu trước'); return; }
    if (V.host && V.host.plan) { const p = await V.host.plan(E.module).catch(() => null); if (!p || !p.ok) { status('Module ' + E.label + ' chưa cài hoặc chưa bật (Cài đặt → AI Module Manager)'); return; } }
    L.busy = true; L.stop = false; buttons();
    const runObj = { name: E.label + (scan ? ' + Smart Scan' : '') + ' · ' + new Date().toLocaleTimeString(), engine: eid, scan, when: new Date().toISOString(), rows: [] }; addRun(runObj);
    const t0 = performance.now();
    try {
      for (const [i, s] of todo.entries()) {
        if (L.stop) break; status(E.label + ' · ' + (i + 1) + '/' + todo.length + ' · ' + s.id);
        let c = await loadImage(s); if (scan) c = smartScan(c);
        const t1 = performance.now(); const out = await V.run(E.module, c, { imageKey: 'ocrlab:' + s.id + ':' + (scan ? 's' : 'o') + ':' + s.gt.length, options: E.options });
        runObj.rows.push({ id: s.id, split: s.split, hyp: out.detections.filter(d => d.text).map(d => d.text).join(' '), ms: Math.round(performance.now() - t1) });
        if (i % 5 === 4) render();
      }
      runObj.msPerImage = Math.round(runObj.rows.reduce((a, r) => a + r.ms, 0) / Math.max(1, runObj.rows.length));
      status((L.stop ? 'Đã dừng sau ' : 'Xong ') + runObj.rows.length + ' ảnh trong ' + ((performance.now() - t0) / 1000).toFixed(0) + ' giây');
    } catch (e) { status('Lỗi OCR: ' + (e && e.message || e)); }
    finally { L.busy = false; buttons(); render(); }
  }

  /* ---------- report ---------- */
  function summaryRows() { return L.runs.map(r => Object.assign({ run: r }, scored(r))); }
  function markdown() {
    const S = summaryRows(); let s = '# T17 OCR Benchmark Lab — báo cáo\n\nTạo lúc ' + new Date().toLocaleString() + ' · ' + L.samples.length + ' mẫu (' + splitText() + ').\n';
    s += 'CER / WER: tỷ lệ lỗi ký tự / từ (khoảng cách sửa ÷ độ dài đáp án; càng thấp càng tốt). Lỗi dấu: trong các chữ cái đọc đúng mặt chữ, tỷ lệ sai dấu thanh (huyền, sắc, hỏi, ngã, nặng) hoặc dấu mũ/móc (â ê ô ơ ư ă đ).\n\n';
    s += '| Lần chạy | Tập | Mẫu | CER | WER | CER bỏ dấu | Lỗi dấu | sai thanh | sai mũ/móc | Dòng đúng hết | ms/ảnh |\n|---|---|---|---|---|---|---|---|---|---|---|\n';
    for (const x of S) for (const k of ['all', 'dev', 'test']) { const a = x[k]; if (!a.n) continue;
      s += '| ' + x.run.name + ' | ' + k + ' | ' + a.n + ' | ' + pct(a.cer) + ' | ' + pct(a.wer) + ' | ' + pct(a.letters) + ' | ' + pct(a.markErr) + ' | ' + pct(a.toneErr) + ' | ' + pct(a.shapeErr) + ' | ' + pct(a.lineAcc) + ' | ' + (x.run.msPerImage || '—') + ' |\n'; }
    const cur = S[L.cur]; if (cur) { s += '\n## Dòng sai nhiều nhất · ' + cur.run.name + '\n\n| Mẫu | Tập | CER | Đáp án | OCR |\n|---|---|---|---|---|\n';
      const gt = new Map(L.samples.map(x => [x.id, x.gt]));
      for (const r of cur.rows.slice().sort((a, b) => b.cerE / b.chars - a.cerE / a.chars).slice(0, 15)) s += '| ' + r.id + ' | ' + r.split + ' | ' + pct(r.cerE / r.chars) + ' | ' + gt.get(r.id).replace(/\|/g, '\\|') + ' | ' + r.hyp.replace(/\|/g, '\\|') + ' |\n'; }
    return s;
  }
  function csv() { const out = [['run', 'id', 'split', 'ground_truth', 'ocr', 'cer', 'wer', 'mark_errors', 'ms']]; const gt = new Map(L.samples.map(x => [x.id, x.gt]));
    for (const x of summaryRows()) for (const r of x.rows) out.push([x.run.name, r.id, r.split, gt.get(r.id), r.hyp, (r.cerE / r.chars).toFixed(4), (r.werE / r.words).toFixed(4), r.markE, r.ms]);
    return '\ufeff' + out.map(r => r.map(v => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n') + '\n'; }
  function save(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
  function exportAs(kind) { if (!L.runs.length) { status('Chưa có lần chạy nào để xuất'); return; } const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    if (kind === 'md') save('T17-OCR-benchmark-' + stamp + '.md', markdown(), 'text/markdown');
    else if (kind === 'csv') save('T17-OCR-benchmark-' + stamp + '.csv', csv(), 'text/csv');
    else save('T17-OCR-benchmark-' + stamp + '.json', JSON.stringify({ type: 't17-ocr-benchmark', version: 1, samples: L.samples.map(s => ({ id: s.id, split: s.split, ground_truth: s.gt })), runs: L.runs }, null, 1), 'application/json');
    status('Đã xuất ' + kind.toUpperCase()); }

  /* ---------- UI ---------- */
  function diffHTML(hyp, gt) { // reading with errors: red = wrong letter, orange = wrong mark only, struck = extra, ▾ = missing
    const P = M().parts; let h = '';
    for (const s of M().align([...M().norm(hyp)], [...M().norm(gt)])) {
      if (s.op === '=') h += esc(s.h);
      else if (s.op === 'S') h += '<b class="' + (P(s.h).base.toLowerCase() === P(s.g).base.toLowerCase() ? 'ol-mark' : 'ol-sub') + '" title="đúng: ' + esc(s.g) + '">' + esc(s.h) + '</b>';
      else if (s.op === 'I') h += '<s class="ol-ins" title="thừa">' + esc(s.h) + '</s>';
      else h += '<i class="ol-del" title="thiếu: ' + esc(s.g) + '">' + (s.g === ' ' ? '␣' : esc(s.g)) + '</i>';
    }
    return h;
  }
  function card(label, a) { return '<div class="ol-card"><h4>' + label + ' <small>' + a.n + ' mẫu</small></h4><div class="ol-kpis">' +
    [['CER', a.cer], ['WER', a.wer], ['Lỗi dấu', a.markErr], ['Dòng đúng hết', a.lineAcc]].map(([k, v]) => '<div><b>' + pct(v) + '</b><span>' + k + '</span></div>').join('') + '</div>' +
    '<p>CER bỏ dấu ' + pct(a.letters) + ' · sai thanh ' + pct(a.toneErr) + ' · sai mũ/móc ' + pct(a.shapeErr) + '</p></div>'; }
  function render() {
    if (!root || root.hidden) return;
    const runSel = $('[data-ol=run]'); runSel.innerHTML = L.runs.length ? L.runs.map((r, i) => '<option value="' + i + '"' + (i === L.cur ? ' selected' : '') + '>' + esc(r.name) + '</option>').join('') : '<option>— chưa có lần chạy —</option>';
    const S = L.runs.map(scored), cur = S[L.cur];
    $('.ol-cards').innerHTML = cur && cur.rows.length ? ['all', 'dev', 'test'].filter(k => cur[k].n).map(k => card(k === 'all' ? 'Tất cả' : k === 'dev' ? 'Dev' : 'Test', cur[k])).join('') +
      (L.runs[L.cur].msPerImage ? '<div class="ol-card"><h4>Tốc độ</h4><div class="ol-kpis"><div><b>' + L.runs[L.cur].msPerImage + '</b><span>ms / ảnh</span></div>' + (L.runs[L.cur].peakRssMB ? '<div><b>' + L.runs[L.cur].peakRssMB + '</b><span>MB RAM (đỉnh)</span></div>' : '') + '</div></div>' : '')
      : '<p class="ol-empty">Mở thư mục bộ dữ liệu (có <code>manifest.jsonl</code>, ví dụ HW100) rồi bấm <b>Chạy OCR</b>, hoặc mở tệp kết quả <code>results.json</code>.</p>';
    $('.ol-compare').innerHTML = S.length > 1 ? '<table><tr><th>Lần chạy</th><th>CER</th><th>WER</th><th>Lỗi dấu</th><th>CER test</th><th>ms/ảnh</th></tr>' +
      S.map((x, i) => '<tr data-run="' + i + '"' + (i === L.cur ? ' class="on"' : '') + '><td>' + esc(L.runs[i].name) + '</td><td>' + pct(x.all.cer) + '</td><td>' + pct(x.all.wer) + '</td><td>' + pct(x.all.markErr) + '</td><td>' + (x.test.n ? pct(x.test.cer) : '—') + '</td><td>' + (L.runs[i].msPerImage || '—') + '</td></tr>').join('') + '</table>' : '';
    const res = cur ? new Map(cur.rows.map(r => [r.id, r])) : new Map();
    let list = L.samples.filter(s => L.filter === 'all' || s.split === L.filter || L.filter === 'marks' && res.get(s.id) && res.get(s.id).markE > 0 || L.filter === 'wrong' && res.get(s.id) && !res.get(s.id).exact);
    if (L.sort === 'cer') list = list.slice().sort((a, b) => { const x = res.get(a.id), y = res.get(b.id); return (y ? y.cerE / y.chars : -1) - (x ? x.cerE / x.chars : -1); });
    $('.ol-rows').innerHTML = list.map(s => { const r = res.get(s.id);
      return '<div class="ol-row' + (L.sel === s.id ? ' on' : '') + '" data-id="' + esc(s.id) + '"><div class="ol-id">' + esc(s.id) + '<small>' + esc(s.split) + '</small>' + (r ? '<em class="' + (r.cerE / r.chars > .3 ? 'bad' : r.cerE ? 'mid' : 'ok') + '">CER ' + pct(r.cerE / r.chars) + '</em>' : '') + '</div>' +
        '<div class="ol-body">' + (s.url ? '<img loading="lazy" src="' + s.url + '" alt="">' : '') + '<div class="ol-gt"><span>Đáp án</span>' + (s.gt == null ? '<i>(mở thư mục bộ dữ liệu)</i>' : esc(s.gt)) + '</div>' +
        (r ? '<div class="ol-hyp"><span>OCR</span>' + diffHTML(r.hyp, s.gt) + '</div>' : '') + '</div></div>'; }).join('');
    buttons();
  }
  function buttons() { if (!root) return; $('[data-ol=run-ocr]').disabled = L.busy || !L.samples.some(s => s.file); $('[data-ol=stop]').hidden = !L.busy; for (const b of root.querySelectorAll('[data-ol^=export]')) b.disabled = !L.runs.length; }
  function status(t) { if (root) $('.ol-status').textContent = t; }
  function build() {
    root = document.createElement('div'); root.id = 'ocrLab'; root.className = 'ol-root'; root.hidden = true; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'OCR Benchmark Lab');
    root.innerHTML = '<div class="ol-win"><header><h2>OCR Benchmark Lab</h2><span class="ol-status"></span><button class="ol-x" data-ol="close" title="Đóng (Esc)">✕</button></header>' +
      '<div class="ol-bar"><label class="ol-btn">Mở thư mục bộ dữ liệu…<input type="file" data-ol="folder" webkitdirectory multiple hidden></label>' +
      '<label class="ol-btn">Mở kết quả (.json)…<input type="file" data-ol="results" accept=".json" hidden></label><span class="ol-sep"></span>' +
      '<select data-ol="engine">' + Object.entries(ENGINES).map(([k, e]) => '<option value="' + k + '">' + e.label + '</option>').join('') + '</select>' +
      '<label><input type="checkbox" data-ol="scan"> Smart Scan (Viết tay) trước</label><select data-ol="runsplit"><option value="all">Tất cả mẫu</option><option value="dev">Chỉ dev</option><option value="test">Chỉ test</option></select>' +
      '<button class="ol-btn pri" data-ol="run-ocr">Chạy OCR</button><button class="ol-btn" data-ol="stop" hidden>Dừng</button><span class="ol-sep"></span>' +
      '<button class="ol-btn" data-ol="export-md">Xuất báo cáo .md</button><button class="ol-btn" data-ol="export-csv">CSV</button><button class="ol-btn" data-ol="export-json">JSON</button></div>' +
      '<div class="ol-top"><label>Lần chạy <select data-ol="run"></select></label><div class="ol-cards"></div><div class="ol-compare"></div></div>' +
      '<div class="ol-filter"><label>Xem <select data-ol="filter"><option value="all">Tất cả</option><option value="dev">Dev</option><option value="test">Test</option><option value="wrong">Dòng có lỗi</option><option value="marks">Dòng sai dấu</option></select></label>' +
      '<label>Sắp xếp <select data-ol="sort"><option value="id">Theo mã</option><option value="cer">CER cao trước</option></select></label>' +
      '<span class="ol-legend"><b class="ol-sub">sai chữ</b> <b class="ol-mark">sai dấu</b> <s class="ol-ins">thừa</s> <i class="ol-del">thiếu</i></span></div><div class="ol-rows"></div></div>';
    document.body.append(root);
    root.addEventListener('change', async e => { const t = e.target, k = t.dataset.ol;
      try { if (k === 'folder' && t.files.length) await openFolder(t.files); else if (k === 'results' && t.files[0]) await openResults(t.files[0]);
        else if (k === 'run') { L.cur = +t.value; render(); } else if (k === 'filter') { L.filter = t.value; render(); } else if (k === 'sort') { L.sort = t.value; render(); } }
      catch (err) { status('Không mở được: ' + (err && err.message || err)); } if (t.type === 'file') t.value = ''; });
    root.addEventListener('click', e => { const b = e.target.closest('[data-ol],[data-run],.ol-row'); if (!b) return;
      if (b.dataset.run) { L.cur = +b.dataset.run; render(); return; }
      if (b.classList.contains('ol-row')) { L.sel = b.dataset.id; for (const x of root.querySelectorAll('.ol-row.on')) x.classList.remove('on'); b.classList.add('on'); return; }
      const k = b.dataset.ol; if (k === 'close') close(); else if (k === 'run-ocr') run(); else if (k === 'stop') { L.stop = true; status('Đang dừng…'); } else if (k && k.startsWith('export-')) exportAs(k.slice(7)); });
  }
  function open() { if (!root) build(); root.hidden = false; render(); if (!L.samples.length) status('Bộ HW100: chạy node scripts/hw100/fetch.cjs (xem docs/HW100_BENCHMARK.md) rồi mở thư mục .cache/hw100/HW100'); }
  function close() { if (root) root.hidden = true; }
  function init() {
    document.addEventListener('click', e => { const b = e.target.closest('[data-act="ocrlab:open"]'); if (b) open(); });
    const K = window.T17Keys; if (!K) return;
    K.scope('ocrlab', { label: 'OCR Benchmark Lab', exclusive: true, active: () => !!root && !root.hidden });
    K.registerAll([
      { id: 'ocrlab.open', label: 'OCR Benchmark Lab…', group: 'OCR', keys: ['Ctrl+Alt+B'], act: 'ocrlab:open', run: open },
      { id: 'ocrlab.close', label: 'Đóng OCR Benchmark Lab', group: 'OCR', scope: 'ocrlab', keys: ['Escape'], input: true, override: true, run: close }
    ]);
  }
  window.T17OcrLab = { init, open, close, openFolder, openResults, addRun, scored, markdown, csv, state: L };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
