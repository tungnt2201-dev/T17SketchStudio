// HW100 helpers for the Node scripts: source pin, CSV writer, and the metrics of vision/ocr-metrics.js.
'use strict';
const M = require('../../vision/ocr-metrics.js');
const SOURCE = {
  name: 'Cinnamon AI Marathon 2018 — Vietnamese handwritten address dataset (labels.json by the dataset authors)',
  mirror: 'https://github.com/hungpham13/Vietnamese-HTR', commit: 'a7e3137fb07290084bc3f83291c70574f9b360fd',
  raw: 'https://raw.githubusercontent.com/hungpham13/Vietnamese-HTR/a7e3137fb07290084bc3f83291c70574f9b360fd/',
  original: 'Cinnamon AI (cinnamon.is), released to participants of the Cinnamon AI Marathon 2018; also linked from github.com/TomHuynhSG/Vietnamese-Handwriting-Recognition-OCR (1838 images)',
  license: 'not stated by Cinnamon; mirror repository is MIT but that covers its code. Research / benchmark use only, do not redistribute the images'
};
function toCsv(rows) { const cols = Object.keys(rows[0]); const q = v => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return '\ufeff' + cols.join(',') + '\n' + rows.map(r => cols.map(c => q(r[c])).join(',')).join('\n') + '\n'; }
module.exports = Object.assign({ SOURCE, toCsv }, M);
