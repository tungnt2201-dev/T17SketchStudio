// Real-model tests (no mocks): Tesseract OCR with the actual Core packs (Vietnamese + English + digits),
// run from the installed module folders exactly as the app stores them. Face Vision needs a browser
// runtime (WebAssembly + OffscreenCanvas) and is covered by scripts/vision-smoke.cjs in Electron.
// Skipped until `npm run packs` has built the packs (CI does this before npm test).
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const catalog = require('../electron/vision/catalog.cjs');
const { VisionManager } = require('../electron/vision/manager.cjs');
const PACKS = path.join(__dirname, '..', '.cache', 'packs');
const pack = id => path.join(PACKS, id + '-' + catalog.get(id).version + '.t17model');
const have = ['t17.runtime.tesseract', 't17.ocr-lang.vie', 't17.ocr-lang.eng', 't17.text-vision'].every(id => fs.existsSync(pack(id)));
let T = null; try { T = require('tesseract.js'); } catch (e) { /* devDependency missing */ }
const skip = !have ? 'run `npm run packs` first' : !T ? 'tesseract.js not installed' : false;
const FX = f => path.join(__dirname, 'fixtures', f);
const norm = s => s.normalize('NFC').replace(/\s+/g, ' ').trim();

let worker = null, langDir = null;
test.before(async () => {
  if (skip) return;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 't17ocr-'));
  const m = new VisionManager({ root, appVersion: '0.5.0' });
  for (const id of ['t17.runtime.tesseract', 't17.ocr-lang.vie', 't17.ocr-lang.eng', 't17.text-vision']) m.installPack(fs.readFileSync(pack(id)));
  langDir = path.dirname(m.resolveLanguage('vie.traineddata').path);
  fs.copyFileSync(m.resolveLanguage('eng.traineddata').path, path.join(langDir, 'eng.traineddata')); // tesseract reads one langPath
  worker = await T.createWorker(['vie', 'eng'], 1, { langPath: langDir, gzip: false, cacheMethod: 'none' });
});
test.after(async () => { if (worker) await worker.terminate(); });

test('OCR reads Vietnamese with diacritics, English and digits offline', { skip }, async () => {
  const r = await worker.recognize(FX('text-vi.png'));
  const t = norm(r.data.text);
  for (const want of ['Phở bò Hà Nội ngon tuyệt', 'Đường Nguyễn Huệ, Quận 1', 'SALE 50%', '129.000đ', 'AB-2045X', '0912 345 678']) assert(t.includes(want), 'missing "' + want + '" in: ' + t);
  assert(r.data.confidence > 80, 'confidence ' + r.data.confidence);
});

test('Numbers Only whitelist keeps dates, measures and codes', { skip }, async () => {
  await worker.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '0123456789.,:/-+%°×xX₫đ$€ ' });
  const r = await worker.recognize(FX('numbers-vi.png'));
  await worker.setParameters({ tessedit_pageseg_mode: '3', tessedit_char_whitelist: '' });
  const t = norm(r.data.text);
  for (const want of ['19/12/2026', '1,75', '23', '7741']) assert(t.includes(want), 'missing ' + want + ' in: ' + t);
});

test('an image without text returns a valid empty result', { skip }, async () => {
  const r = await worker.recognize(FX('no-text.png'), {}, { blocks: true });
  const words = (r.data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines.flatMap(l => l.words))).filter(w => w.confidence >= 45 && /[\p{L}\p{N}]/u.test(w.text));
  assert.equal(words.length, 0, 'unexpected words: ' + words.map(w => w.text).join(' '));
});
