// T17 Image Harvester — configuration schema: defaults, validation and clamping.
// Imported JSON is never trusted: every field is re-typed and clamped here.
'use strict';

const TYPES = ['jpg', 'png', 'gif', 'webp', 'avif', 'svg', 'bmp', 'ico', 'tif', 'heic'];
const SCOPES = ['page', 'folder', 'domain', 'subdomains'];
const NAMING = ['original', 'yymmdd', 'yymmdd_hhmm', 'yymmdd_hhmmss'];
const SEPARATORS = ['_', '-', '.', ' ', ''];
const FIELDS = ['url', 'filename', 'alt', 'title', 'context'];

function defaults() {
  return {
    version: 1,
    sources: { urls: [], depth: 1, scope: 'domain', maxPages: 200, renderJs: false, includeCss: true, srcset: 'largest', imageHosts: 'any', followFrames: true },
    filters: {
      combine: 'and',
      minWidth: 0, maxWidth: 0, minHeight: 0, maxHeight: 0, minRatio: 0, maxRatio: 0,
      minKB: 0, maxKB: 0,
      types: TYPES.slice(),
      include: '', includeMode: 'any', exclude: '', fields: FIELDS.slice(),
      dedupe: true
    },
    download: { root: '', mode: 'structure', naming: 'original', timestamp: true, separator: '_', prefix: '', suffix: '', collision: 'counter', writeMetadata: true },
    limits: { concurrency: 4, perHostDelayMs: 800, timeoutSec: 20, maxImageMB: 25, maxPageMB: 5, maxImages: 3000, maxTotalMB: 4000, retries: 2 }
  };
}

const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const int = (v, lo, hi, d) => Math.round(num(v, lo, hi, d));
const pick = (v, list, d) => list.includes(v) ? v : d;
const str = (v, max, d) => typeof v === 'string' ? v.slice(0, max) : d;
const bool = (v, d) => typeof v === 'boolean' ? v : d;
const cleanAffix = s => s.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').slice(0, 40);

function normalize(input) {
  const d = defaults();
  const c = input && typeof input === 'object' ? input : {};
  const s = c.sources || {}, f = c.filters || {}, w = c.download || {}, l = c.limits || {};
  const urls = Array.isArray(s.urls) ? s.urls.filter(u => typeof u === 'string').map(u => u.trim()).filter(Boolean).slice(0, 1000) : [];
  return {
    version: 1,
    sources: {
      urls: [...new Set(urls)].map(u => u.slice(0, 4096)),
      depth: int(s.depth, 0, 50, d.sources.depth),
      scope: pick(s.scope, SCOPES, d.sources.scope),
      maxPages: int(s.maxPages, 1, 100000, d.sources.maxPages),
      renderJs: bool(s.renderJs, d.sources.renderJs),
      includeCss: bool(s.includeCss, d.sources.includeCss),
      srcset: pick(s.srcset, ['largest', 'all'], d.sources.srcset),
      imageHosts: pick(s.imageHosts, ['any', 'scope'], d.sources.imageHosts),
      followFrames: bool(s.followFrames, d.sources.followFrames)
    },
    filters: {
      combine: pick(f.combine, ['and', 'or'], d.filters.combine),
      minWidth: int(f.minWidth, 0, 100000, 0), maxWidth: int(f.maxWidth, 0, 100000, 0),
      minHeight: int(f.minHeight, 0, 100000, 0), maxHeight: int(f.maxHeight, 0, 100000, 0),
      minRatio: num(f.minRatio, 0, 100, 0), maxRatio: num(f.maxRatio, 0, 100, 0),
      minKB: num(f.minKB, 0, 1e7, 0), maxKB: num(f.maxKB, 0, 1e7, 0),
      types: Array.isArray(f.types) ? [...new Set(f.types.filter(t => TYPES.includes(t)))] : d.filters.types,
      include: str(f.include, 2000, ''), includeMode: pick(f.includeMode, ['any', 'all'], 'any'), exclude: str(f.exclude, 2000, ''),
      fields: Array.isArray(f.fields) ? f.fields.filter(x => FIELDS.includes(x)) : d.filters.fields,
      dedupe: bool(f.dedupe, true)
    },
    download: {
      root: str(w.root, 1024, ''),
      mode: pick(w.mode, ['structure', 'flat'], 'structure'),
      naming: pick(w.naming, NAMING, 'original'),
      timestamp: bool(w.timestamp, true),
      separator: pick(w.separator, SEPARATORS, '_'),
      prefix: cleanAffix(str(w.prefix, 100, '')), suffix: cleanAffix(str(w.suffix, 100, '')),
      collision: pick(w.collision, ['counter', 'hash'], 'counter'),
      writeMetadata: bool(w.writeMetadata, true)
    },
    limits: {
      concurrency: int(l.concurrency, 1, 16, d.limits.concurrency),
      perHostDelayMs: int(l.perHostDelayMs, 200, 60000, d.limits.perHostDelayMs),
      timeoutSec: int(l.timeoutSec, 3, 120, d.limits.timeoutSec),
      maxImageMB: num(l.maxImageMB, 0.1, 200, d.limits.maxImageMB),
      maxPageMB: num(l.maxPageMB, 0.1, 50, d.limits.maxPageMB),
      maxImages: int(l.maxImages, 1, 100000, d.limits.maxImages),
      maxTotalMB: num(l.maxTotalMB, 1, 100000, d.limits.maxTotalMB),
      retries: int(l.retries, 0, 5, d.limits.retries)
    }
  };
}

module.exports = { defaults, normalize, TYPES, SCOPES, NAMING, SEPARATORS, FIELDS };
