// Node-only tesseract.js worker entry that loads the same WebAssembly core as the app (SIMD, LSTM-only).
// tesseract.js 7 picks the "relaxed SIMD" core in recent Node, which lacks the float dot product that
// tessdata_best models need ("missing function DotProductSSE"); the app's worker always uses simd-lstm.
'use strict';
const Module = require('node:module');
const orig = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) { return orig.call(this, req.replace(/tesseract-core-relaxedsimd(-lstm)?$/, 'tesseract-core-simd$1'), ...rest); };
require('tesseract.js/src/worker-script/node/index.js');
