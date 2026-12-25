// Node sessions for vision/senocr.js (benchmark / tests / the app's native OCR host): onnxruntime-node (CPU).
// open(dir) finds senocr_vision*/senocr_embed*/senocr_decoder*.onnx + senocr.json in a folder; open(null, {files})
// takes the paths by role (vision, embedding, decoder, meta) as an installed module lists them.
'use strict';
const fs = require('node:fs'), path = require('node:path');
async function open(dir, { threads = 4, ort = null, files = null } = {}) {
  ort = ort || require('onnxruntime-node');
  const find = n => path.join(dir, fs.readdirSync(dir).find(x => x.startsWith('senocr_' + n) && x.endsWith('.onnx')));
  const F = files || { vision: find('vision'), embedding: find('embed'), decoder: find('decoder'), meta: path.join(dir, 'senocr.json') };
  const meta = JSON.parse(fs.readFileSync(F.meta, 'utf8'));
  if (meta.format !== 't17.senocr/1') throw new Error('senocr.json: định dạng không hỗ trợ ' + meta.format);
  const so = { executionProviders: ['cpu'], graphOptimizationLevel: 'all', intraOpNumThreads: threads };
  const V = await ort.InferenceSession.create(F.vision, so), E = await ort.InferenceSession.create(F.embedding, so), D = await ort.InferenceSession.create(F.decoder, so);
  const S = require('../../vision/senocr.js');
  return { sess: S.sessions(ort, V, E, D, meta), meta, close: async () => { await V.release(); await E.release(); await D.release(); } };
}
module.exports = { open };
