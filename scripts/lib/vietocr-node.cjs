// Node session for vision/vietocr.js (benchmark / tests): onnxruntime-web's Node build, same WASM kernels as the app.
'use strict';
const fs = require('node:fs'), path = require('node:path');
async function open(dir, { threads = 1 } = {}) {
  const ort = require('onnxruntime-web'); ort.env.wasm.numThreads = threads;
  const f = n => fs.readdirSync(dir).find(x => x.includes(n) && x.endsWith('.onnx'));
  const vocab = JSON.parse(fs.readFileSync(path.join(dir, 'vocab.json'), 'utf8'));
  const E = await ort.InferenceSession.create(path.join(dir, f('enc'))), D = await ort.InferenceSession.create(path.join(dir, f('dec')));
  const sess = {
    async encode(data, W) { const r = await E.run({ img: new ort.Tensor('float32', data, [1, 3, vocab.height || 32, W]) }); return r[E.outputNames[0]]; },
    async step(seq, mem) { const r = await D.run({ tgt: new ort.Tensor('int64', BigInt64Array.from(seq, BigInt), [seq.length, 1]), memory: mem }); return r[D.outputNames[0]].data; },
    release(t) { t && t.dispose && t.dispose(); }
  };
  return { sess, vocab, close: async () => { await E.release(); await D.release(); } };
}
module.exports = { open };
