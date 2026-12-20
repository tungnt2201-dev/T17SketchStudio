/* T17 OCR metrics (Vietnamese): CER, WER, letters-only CER and diacritic errors (tone / hat marks), plus a
   character alignment for highlighting. Used by the OCR Benchmark Lab (window.T17OcrMetrics) and by
   scripts/hw100/bench.cjs in Node. Plain JS, no dependencies. */
(function (root) {
  'use strict';
  const nfc = s => String(s == null ? '' : s).normalize('NFC');
  const norm = s => nfc(s).replace(/[–—−]/g, '-').replace(/\s+/g, ' ').trim();
  const TONE = /[\u0300\u0301\u0303\u0309\u0323]/u, SHAPE = /[\u0302\u0306\u031b]/u;
  const parts = ch => { const d = ch.normalize('NFD'); const base = d[0] === 'đ' ? 'd' : d[0] === 'Đ' ? 'D' : d[0]; const marks = d.slice(1);
    return { base, tone: [...marks].filter(m => TONE.test(m)).join(''), shape: [...marks].filter(m => SHAPE.test(m)).join('') + (ch === 'đ' || ch === 'Đ' ? 'đ' : '') }; };
  const hasMark = ch => { const p = parts(ch); return !!(p.tone || p.shape); };
  const strip = s => [...s].map(c => parts(c).base).join('');
  function lev(a, b) { const n = a.length, m = b.length; if (!n) return m; if (!m) return n; let p = new Uint32Array(m + 1), c = new Uint32Array(m + 1); for (let j = 0; j <= m; j++) p[j] = j;
    for (let i = 1; i <= n; i++) { c[0] = i; for (let j = 1; j <= m; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); [p, c] = [c, p]; } return p[m]; }
  // edit script (for highlighting): list of {op:'='|'S'|'I'|'D', h, g}
  function align(a, b, eq) { eq = eq || ((x, y) => x === y); const n = a.length, m = b.length, D = []; for (let i = 0; i <= n; i++) { D.push(new Uint32Array(m + 1)); D[i][0] = i; } for (let j = 0; j <= m; j++) D[0][j] = j;
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (eq(a[i - 1], b[j - 1]) ? 0 : 1));
    const out = []; let i = n, j = m;
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && D[i][j] === D[i - 1][j - 1] + (eq(a[i - 1], b[j - 1]) ? 0 : 1)) { out.push({ op: eq(a[i - 1], b[j - 1]) ? '=' : 'S', h: a[i - 1], g: b[j - 1] }); i--; j--; }
      else if (i > 0 && D[i][j] === D[i - 1][j] + 1) { out.push({ op: 'I', h: a[i - 1], g: '' }); i--; }
      else { out.push({ op: 'D', h: '', g: b[j - 1] }); j--; }
    }
    return out.reverse();
  }
  // score(hyp, gt): CER / WER counts + diacritics. Diacritics are judged on letters whose base letter was read
  // right (alignment on letters without marks): a tone error = wrong / missing / extra tone mark (huyền sắc ngã hỏi
  // nặng), a shape error = wrong â ê ô ơ ư ă đ. markRef = such letters where the truth or the reading carries a mark.
  function score(hyp, gt) {
    const H = norm(hyp), G = norm(gt), hc = [...H], gc = [...G], hw = H.split(' ').filter(Boolean), gw = G.split(' ').filter(Boolean);
    const r = { chars: gc.length, cerE: lev(hc, gc), words: gw.length, werE: lev(hw, gw), baseE: lev([...strip(H)], [...strip(G)]), markRef: 0, markE: 0, toneE: 0, shapeE: 0, gtMarked: 0, exact: H === G ? 1 : 0 };
    for (const c of gc) if (hasMark(c)) r.gtMarked++;
    for (const s of align(hc, gc, (x, y) => parts(x).base.toLowerCase() === parts(y).base.toLowerCase())) {
      if (s.op !== '=') continue; const a = parts(s.h), b = parts(s.g);
      if (!(a.tone || a.shape || b.tone || b.shape)) continue;
      r.markRef++; const t = a.tone !== b.tone, sh = a.shape !== b.shape; if (t) r.toneE++; if (sh) r.shapeE++; if (t || sh) r.markE++;
    }
    return r;
  }
  function sum(rows) { const a = { n: 0, chars: 0, cerE: 0, words: 0, werE: 0, baseE: 0, markRef: 0, markE: 0, toneE: 0, shapeE: 0, gtMarked: 0, exact: 0 };
    for (const r of rows) { a.n++; for (const k of Object.keys(a)) if (k !== 'n') a[k] += r[k] || 0; }
    a.cer = a.chars ? a.cerE / a.chars : 0; a.wer = a.words ? a.werE / a.words : 0; a.letters = a.chars ? a.baseE / a.chars : 0;
    a.markErr = a.markRef ? a.markE / a.markRef : 0; a.toneErr = a.markRef ? a.toneE / a.markRef : 0; a.shapeErr = a.markRef ? a.shapeE / a.markRef : 0; a.lineAcc = a.n ? a.exact / a.n : 0;
    return a; }
  const api = { VERSION: '1.0.0', nfc, norm, parts, hasMark, strip, lev, align, score, sum };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.T17OcrMetrics = api;
})(typeof self !== 'undefined' ? self : this);
