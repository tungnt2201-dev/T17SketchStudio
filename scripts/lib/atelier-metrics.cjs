// T17 Art Atelier — quality metrics shared by tests/atelier.test.cjs and scripts/atelier-report.cjs.
// All metrics compare a painting with the ORIGINAL photo inside a region mask (Float32Array 0..1, same size):
//   ssim       mean structural similarity of luminance over 8 px windows (1 = same structure)
//   gradCorr   correlation of gradient magnitudes (are the photo's edges where the painting has edges?)
//   diff       mean absolute RGB difference between two renders (0..255), e.g. Classic vs Semantic outside regions
'use strict';
function lum(img) { const N = img.width * img.height, L = new Float32Array(N); for (let i = 0, k = 0; i < N; i++, k += 4) L[i] = .2126 * img.data[k] + .7152 * img.data[k + 1] + .0722 * img.data[k + 2]; return L; }
function grad(L, w, h) { const g = new Float32Array(w * h); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; g[i] = Math.hypot(L[i + 1] - L[i - 1], L[i + w] - L[i - w]); } return g; }
function ssim(a, b, mask, win) {
  const w = a.width, h = a.height, A = lum(a), B = lum(b), s = win || 8, C1 = (0.01 * 255) ** 2, C2 = (0.03 * 255) ** 2; let sum = 0, wsum = 0;
  for (let y0 = 0; y0 + s <= h; y0 += s / 2) for (let x0 = 0; x0 + s <= w; x0 += s / 2) {
    let m = 0, ma = 0, mb = 0, n = 0;
    for (let y = y0; y < y0 + s; y++) for (let x = x0; x < x0 + s; x++) { const i = y * w + x; m += mask ? mask[i] : 1; ma += A[i]; mb += B[i]; n++; }
    const wt = m / n; if (wt < .5) continue; ma /= n; mb /= n; let va = 0, vb = 0, cov = 0;
    for (let y = y0; y < y0 + s; y++) for (let x = x0; x < x0 + s; x++) { const i = y * w + x, da = A[i] - ma, db = B[i] - mb; va += da * da; vb += db * db; cov += da * db; }
    va /= n - 1; vb /= n - 1; cov /= n - 1;
    sum += wt * ((2 * ma * mb + C1) * (2 * cov + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2)); wsum += wt;
  }
  return wsum ? sum / wsum : NaN;
}
function gradCorr(a, b, mask) {
  const w = a.width, h = a.height, ga = grad(lum(a), w, h), gb = grad(lum(b), w, h); let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let i = 0; i < ga.length; i++) { const m = mask ? mask[i] : 1; if (m < .5) continue; n++; sa += ga[i]; sb += gb[i]; saa += ga[i] * ga[i]; sbb += gb[i] * gb[i]; sab += ga[i] * gb[i]; }
  if (n < 10) return NaN; const ca = saa / n - (sa / n) ** 2, cb = sbb / n - (sb / n) ** 2, cab = sab / n - (sa / n) * (sb / n);
  return cab / Math.sqrt(Math.max(1e-9, ca * cb));
}
function diff(a, b, mask) { let s = 0, n = 0; for (let i = 0, k = 0; k < a.data.length; i++, k += 4) { const m = mask ? mask[i] : 1; if (m < .5) continue; n++; s += (Math.abs(a.data[k] - b.data[k]) + Math.abs(a.data[k + 1] - b.data[k + 1]) + Math.abs(a.data[k + 2] - b.data[k + 2])) / 3; } return n ? s / n : NaN; }
function coverage(mask) { let s = 0; for (let i = 0; i < mask.length; i++) if (mask[i] >= .5) s++; return s / mask.length; }
/* Union of the region map layers of the given classes, as a mask (0..1). */
function classMask(map, classes) { const N = map.w * map.h, m = new Float32Array(N); for (const L of map.layers) if (classes.includes(L.cls)) for (let i = 0; i < N; i++) if (L.alpha[i] * L.weight > m[i]) m[i] = L.alpha[i] * L.weight; return m; }
function invert(mask, grow) { const m = new Float32Array(mask.length); for (let i = 0; i < m.length; i++) m[i] = mask[i] > (grow == null ? .02 : grow) ? 0 : 1; return m; }
module.exports = { lum, ssim, gradCorr, diff, coverage, classMask, invert };
