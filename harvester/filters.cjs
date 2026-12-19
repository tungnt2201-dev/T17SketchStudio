// T17 Image Harvester — image filters.
// Criteria (each one only counts when the user set it):
//   size in pixels (width / height / aspect ratio), file size (KB), file type, include keywords.
// combine 'and' = every active criterion must pass, 'or' = at least one must pass.
// Exclude keywords and duplicates always reject, whatever the combine mode.
'use strict';
const { TYPES } = require('./config.cjs');

/** lower-case, strip Vietnamese / other diacritics, so "ha noi" matches "Hà Nội" */
function fold(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase();
}

function terms(s) {
  return String(s || '').split(/[,\n;]/).map(t => fold(t).trim()).filter(Boolean);
}

function fileNameOf(url) {
  if (!url || url.startsWith('data:')) return '';
  try { const p = new URL(url).pathname; return decodeURIComponent(p.slice(p.lastIndexOf('/') + 1)); } catch (e) { return ''; }
}

function haystack(img, fields) {
  const parts = [];
  for (const f of fields) {
    if (f === 'url') parts.push(img.url && img.url.startsWith('data:') ? '' : img.url);
    else if (f === 'filename') parts.push(fileNameOf(img.url));
    else if (f === 'alt') parts.push(img.alt);
    else if (f === 'title') parts.push(img.title, img.pageTitle);
    else if (f === 'context') parts.push(img.context);
  }
  return fold(parts.filter(Boolean).join(' \u0001 '));
}

function urlType(url) {
  const m = /\.([a-z0-9]{2,5})(?:$|[?#])/i.exec(fileNameOf(url) ? new URL(url).pathname : '');
  if (!m) return null;
  const e = m[1].toLowerCase();
  return ({ jpeg: 'jpg', jpe: 'jpg', jfif: 'jpg', pjpeg: 'jpg', apng: 'png', tiff: 'tif', heif: 'heic' })[e] || (TYPES.includes(e) ? e : null);
}

/**
 * Evaluate filters on one image. img: {url, alt, title, pageTitle, context, width, height, bytes, ext, duplicateOf}
 * Fields that are still unknown (not downloaded yet) are treated as "unknown" -> pass=null.
 * Returns {pass:boolean|null, reasons:[string]}  (null = cannot decide yet)
 */
function evaluate(img, f) {
  const reasons = [];
  const kwFields = f.fields && f.fields.length ? f.fields : ['url', 'filename', 'alt', 'title', 'context'];
  const text = haystack(img, kwFields);
  const ex = terms(f.exclude).find(t => text.includes(t));
  if (ex) return { pass: false, reasons: ['Chứa từ khóa loại trừ "' + ex + '"'] };
  if (f.dedupe && img.duplicateOf) return { pass: false, reasons: ['Trùng nội dung với ảnh khác'] };

  const results = [];
  const known = img.width > 0 && img.height > 0;
  const dimActive = f.minWidth || f.maxWidth || f.minHeight || f.maxHeight || f.minRatio || f.maxRatio;
  if (dimActive) {
    if (!known) results.push(img.fetched ? false : null);
    else {
      const r = img.width / img.height;
      const why = [];
      if (f.minWidth && img.width < f.minWidth) why.push('rộng < ' + f.minWidth);
      if (f.maxWidth && img.width > f.maxWidth) why.push('rộng > ' + f.maxWidth);
      if (f.minHeight && img.height < f.minHeight) why.push('cao < ' + f.minHeight);
      if (f.maxHeight && img.height > f.maxHeight) why.push('cao > ' + f.maxHeight);
      if (f.minRatio && r < f.minRatio) why.push('tỷ lệ < ' + f.minRatio);
      if (f.maxRatio && r > f.maxRatio) why.push('tỷ lệ > ' + f.maxRatio);
      results.push(!why.length);
      if (why.length) reasons.push('Kích thước: ' + why.join(', '));
    }
  }
  const sizeActive = f.minKB || f.maxKB;
  if (sizeActive) {
    if (!img.bytes) results.push(null);
    else {
      const kb = img.bytes / 1024, why = [];
      if (f.minKB && kb < f.minKB) why.push('< ' + f.minKB + ' KB');
      if (f.maxKB && kb > f.maxKB) why.push('> ' + f.maxKB + ' KB');
      results.push(!why.length);
      if (why.length) reasons.push('Dung lượng ' + why.join(', '));
    }
  }
  const types = f.types || TYPES;
  if (types.length < TYPES.length) {
    const t = img.ext || urlType(img.url);
    if (!t) results.push(null);
    else { const ok = types.includes(t); results.push(ok); if (!ok) reasons.push('Định dạng ' + t.toUpperCase() + ' không được chọn'); }
  }
  const inc = terms(f.include);
  if (inc.length) {
    const hits = inc.filter(t => text.includes(t));
    const ok = f.includeMode === 'all' ? hits.length === inc.length : hits.length > 0;
    results.push(ok);
    if (!ok) reasons.push('Không chứa từ khóa: ' + inc.filter(t => !hits.includes(t)).join(', '));
  }
  if (!results.length) return { pass: true, reasons };
  if (f.combine === 'or') {
    if (results.includes(true)) return { pass: true, reasons: [] };
    return { pass: results.includes(null) ? null : false, reasons };
  }
  if (results.includes(false)) return { pass: false, reasons };
  return { pass: results.includes(null) ? null : true, reasons };
}

/** Before fetching: true unless the image is already known to fail (saves bandwidth). */
function worthFetching(img, f) {
  return evaluate(img, f).pass !== false;
}

module.exports = { evaluate, worthFetching, fold, terms, fileNameOf, urlType };
