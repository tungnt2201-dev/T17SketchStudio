// Builds a third-party .t17model pack from a manifest and a folder of model files.
//   node scripts/make-pack.cjs --manifest my-module.json --files ./weights [--license LICENSE.txt] [--attribution NOTICE.txt] --out my-module.t17model
// The pack is validated with the same rules the app applies on install (no code, known runtime, SHA-256...).
'use strict';
const fs = require('node:fs'), path = require('node:path');
const P = require('../electron/vision/pack.cjs');
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const mf = arg('--manifest'), dir = arg('--files'), out = arg('--out');
if (!mf || !dir || !out) { console.error('usage: --manifest <json> --files <dir> --out <file.t17model> [--license f] [--attribution f]'); process.exit(2); }
const manifest = JSON.parse(fs.readFileSync(mf, 'utf8')); delete manifest.models; delete manifest.assets; delete manifest.sha256;
const walk = (d, pre = '') => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name), pre + e.name + '/') : [{ path: pre + e.name, data: fs.readFileSync(path.join(d, e.name)) }]);
const files = walk(dir);
const buf = P.buildPack({ manifest, files, license: arg('--license') ? fs.readFileSync(arg('--license'), 'utf8') : '', attribution: arg('--attribution') ? fs.readFileSync(arg('--attribution'), 'utf8') : '' });
const pk = P.openPack(buf, { appVersion: require('../package.json').version, platform: 'win-x64' }); // same checks as the app
fs.writeFileSync(out, buf);
console.log('OK', out, (buf.length / 1048576).toFixed(2), 'MB ·', pk.manifest.id, pk.manifest.version, '·', pk.files.size, 'files · trust:', pk.trust.level);
