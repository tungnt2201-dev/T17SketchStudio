// T17 native OCR host: runs in an Electron utility process (its own OS process, no window, no network use).
// It loads onnxruntime-node from the installed, hash-verified runtime module 't17.runtime.onnx-native' and the
// SenOCR-Vi model files from 't17.handwriting-vl' (paths come from the main process, never from the page), then
// reads a page with the same line finder as every other engine (vision/ocr-pipeline.js + vision/senocr.js).
// Messages (parentPort): {type:'load', job, runtimeDir, files, key, threads} · {type:'run', job, image:{width,height,data}, options}
// Replies: {type:'ok'|'error'|'progress', job, ...}. Cancel = the main process kills this process.
'use strict';
const path = require('node:path'), os = require('node:os');
const Pipe = require('../../vision/ocr-pipeline.js'), Sen = require('../../vision/senocr.js');
const Loader = require('./senocr-node.cjs');
const port = process.parentPort;
let ort = null, ortDir = null, model = null, threads = 1;

function runtime(dir) {
  if (ort && ortDir === dir) return ort;
  // the runtime pack keeps the npm layout: files/node_modules/onnxruntime-node (+ onnxruntime-common next to it)
  ort = require(path.join(dir, 'node_modules', 'onnxruntime-node')); ortDir = dir;
  ort.env.logLevel = 'error';
  return ort;
}
async function load(m) {
  if (model && model.key === m.key) return false;
  if (model) { await model.s.close(); model = null; }
  const o = runtime(m.runtimeDir);
  threads = Math.max(1, Math.min(m.threads || 4, (os.availableParallelism ? os.availableParallelism() : os.cpus().length) - 1 || 1));
  const s = await Loader.open(null, { ort: o, threads, files: m.files });
  model = { key: m.key, s }; return true;
}
async function run(m) {
  if (!model) throw new Error('Model chưa được nạp');
  const o = m.options || {}, im = m.image;
  const data = im.data instanceof Uint8ClampedArray ? im.data : new Uint8ClampedArray(im.data.buffer || im.data, im.data.byteOffset || 0, im.width * im.height * 4);
  const eng = Sen.engine(model.s.sess, model.s.meta);
  const r = await Pipe.recognizePage({ width: im.width, height: im.height, data }, eng, {
    layout: 'lines', target: 48, mask: false, languages: ['vie'], correct: false,
    minConfidence: o.minConfidence == null ? .05 : o.minConfidence, minLineConf: o.minLineConf == null ? .35 : o.minLineConf,
    onLine: (i, n) => port.postMessage({ type: 'progress', job: m.job, done: i, total: n })
  });
  return { detections: r.detections, meta: { lines: r.lines, layout: r.layout, size: r.size, threads, engine: 'senocr', pipeline: Pipe.VERSION, recogniser: Sen.VERSION } };
}
port.on('message', async ev => {
  const m = ev.data, t0 = Date.now();
  try {
    if (m.type === 'load') { const fresh = await load(m); port.postMessage({ type: 'ok', job: m.job, ms: Date.now() - t0, cached: !fresh, delegate: 'CPU (native, ' + threads + ' luồng)' }); return; }
    if (m.type === 'run') { const r = await run(m); port.postMessage({ type: 'ok', job: m.job, detections: r.detections, meta: r.meta, ms: Date.now() - t0, delegate: 'CPU (native, ' + threads + ' luồng)' }); return; }
    throw new Error('Unknown message ' + m.type);
  } catch (e) { port.postMessage({ type: 'error', job: m.job, error: String(e && e.message || e) }); }
});
