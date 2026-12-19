// T17 Image Harvester — find image URLs and links in HTML and CSS (no DOM, no dependencies).
// Covers <img src/srcset>, lazy-loading attributes (data-src, data-srcset, data-lazy...),
// <picture><source>, <noscript> fallbacks, og:image / twitter:image, icons, video posters,
// SVG <image>, inline style="background-image:url()", <style> blocks, linked stylesheets
// (returned for the crawler to fetch), links to image files, and image URLs inside inline scripts.
'use strict';

const IMAGE_EXT = /\.(jpe?g|jfif|pjpeg|png|apng|gif|webp|avif|svg|bmp|ico|tiff?|heic|heif)(?:$|[?#])/i;
const LAZY_ATTRS = ['data-src', 'data-original', 'data-lazy', 'data-lazy-src', 'data-url', 'data-image', 'data-img', 'data-full', 'data-full-src', 'data-large', 'data-large-file', 'data-orig-file', 'data-hi-res', 'data-zoom-image', 'data-bg', 'data-background', 'data-background-image', 'data-echo', 'data-flickity-lazyload', 'lazy-src', 'original'];
const LAZY_SRCSET = ['data-srcset', 'data-lazy-srcset', 'lazy-srcset'];

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
function decodeEntities(s) {
  if (!s || s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);?/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    const v = ENT[e.toLowerCase()];
    return v !== undefined ? v : m;
  });
}

function parseAttrs(src) {
  const out = Object.create(null);
  const re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(src))) {
    const k = m[1].toLowerCase();
    if (k in out) continue;
    const v = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : '';
    out[k] = decodeEntities(v);
  }
  return out;
}

/** HTML srcset parser (spec-like): returns [{url, w, x}] */
function parseSrcset(s) {
  const out = [];
  if (!s) return out;
  let i = 0;
  const n = s.length;
  while (i < n) {
    while (i < n && /[\s,]/.test(s[i])) i++;
    if (i >= n) break;
    let j = i;
    while (j < n && !/\s/.test(s[j])) j++;
    let url = s.slice(i, j), desc = '';
    i = j;
    if (/,+$/.test(url)) { url = url.replace(/,+$/, ''); }
    else {
      let depth = 0, k = i;
      while (k < n) { const c = s[k]; if (c === '(') depth++; else if (c === ')') depth--; else if (c === ',' && depth <= 0) break; k++; }
      desc = s.slice(i, k).trim();
      i = k + 1;
    }
    if (!url) continue;
    const w = /(\d+)w/.exec(desc), x = /([\d.]+)x/.exec(desc);
    out.push({ url, w: w ? +w[1] : 0, x: x ? +x[1] : (w ? 0 : 1) });
  }
  return out;
}

function pickSrcset(list, mode) {
  if (!list.length) return [];
  if (mode === 'all') return list.map(c => c.url);
  let best = list[0];
  for (const c of list) if ((c.w || c.x * 1000) > (best.w || best.x * 1000)) best = c;
  return [best.url];
}

function cssUrls(css) {
  const images = [], imports = [];
  if (!css) return { images, imports };
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const imp = /@import\s+(?:url\(\s*)?(["']?)([^"')\s;]+)\1\s*\)?/gi;
  let m;
  while ((m = imp.exec(clean))) imports.push(m[2]);
  const withoutImports = clean.replace(/@import[^;]*;/gi, '');
  const re = /url\(\s*(["']?)(.*?)\1\s*\)/gi;
  while ((m = re.exec(withoutImports))) { const u = m[2].trim(); if (u && !/^#/.test(u)) images.push(u); }
  const set = /image-set\(([^)]*)\)/gi;
  while ((m = set.exec(withoutImports))) {
    const q = /(["'])([^"']+)\1/g; let k;
    while ((k = q.exec(m[1]))) images.push(k[2]);
  }
  // drop fonts and other non-image urls inside @font-face
  const fonts = new Set();
  const ff = /@font-face\s*{[^}]*}/gi;
  while ((m = ff.exec(withoutImports))) { const r = /url\(\s*(["']?)(.*?)\1\s*\)/gi; let k; while ((k = r.exec(m[0]))) fonts.add(k[2].trim()); }
  return { images: images.filter(u => !fonts.has(u)), imports };
}

function resolve(u, base) {
  if (!u) return null;
  u = u.trim();
  if (!u || u.startsWith('javascript:') || u.startsWith('mailto:') || u.startsWith('tel:') || u.startsWith('about:') || u.startsWith('blob:')) return null;
  if (u.startsWith('data:')) return /^data:image\//i.test(u) ? u : null;
  try { const x = new URL(u, base); if (x.protocol !== 'http:' && x.protocol !== 'https:') return null; x.hash = ''; return x.href; } catch (e) { return null; }
}

function collapse(t) { return t.replace(/\s+/g, ' ').trim(); }

/**
 * extractHtml(html, pageUrl, opts) -> {title, images:[{url, alt, title, context, via}], links:[], stylesheets:[], frames:[]}
 * opts.srcset: 'largest' (default) | 'all'
 */
function extractHtml(html, pageUrl, opts) {
  opts = opts || {};
  html = String(html || '');
  const srcsetMode = opts.srcset || 'largest';
  let base = pageUrl;
  const images = [], links = [], stylesheets = [], frames = [];
  const textParts = []; let textLen = 0;
  let title = '', inTitle = false, lastHeading = '', headingOpen = null, headingBuf = '';
  const pending = []; // images waiting for following text context
  const addText = t => {
    t = collapse(decodeEntities(t));
    if (!t) return;
    textParts.push(t); textLen += t.length + 1;
    if (inTitle) title += t;
    if (headingOpen) headingBuf += ' ' + t;
  };
  const recentText = () => { let s = ''; for (let i = textParts.length - 1; i >= 0 && s.length < 160; i--) s = textParts[i] + ' ' + s; return s.slice(-160).trim(); };
  const pushImg = (raw, a, via) => {
    const url = resolve(raw, base);
    if (!url) return;
    const it = { url, alt: collapse(a.alt || ''), title: collapse(a.title || a['aria-label'] || ''), context: '', via, _before: recentText(), _heading: lastHeading, _at: textLen };
    if (a.width && /^\d+$/.test(a.width)) it.htmlWidth = +a.width;
    if (a.height && /^\d+$/.test(a.height)) it.htmlHeight = +a.height;
    images.push(it); pending.push(it);
  };
  const pushStyle = (style, via) => { for (const u of cssUrls(style).images) pushImg(u, {}, via); };

  const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)|</g;
  let m;
  while ((m = re.exec(html))) {
    if (m[4] !== undefined) { addText(m[4]); continue; }
    if (!m[2]) continue;
    const close = m[1] === '/', tag = m[2].toLowerCase();
    if (close) {
      if (tag === 'title') inTitle = false;
      if (headingOpen === tag) { lastHeading = collapse(headingBuf).slice(0, 140); headingOpen = null; }
      continue;
    }
    const a = parseAttrs(m[3] || '');
    if (tag === 'script' || tag === 'style' || tag === 'textarea' || tag === 'template') {
      const endRe = new RegExp('</' + tag + '\\s*>', 'ig'); endRe.lastIndex = re.lastIndex;
      const e = endRe.exec(html);
      const body = html.slice(re.lastIndex, e ? e.index : html.length);
      re.lastIndex = e ? endRe.lastIndex : html.length;
      if (tag === 'style') pushStyle(body, 'css');
      else if (tag === 'script' && opts.scanScripts !== false) {
        const type = (a.type || '').toLowerCase();
        if (!a.src && (!type || /javascript|json|module/.test(type))) {
          const text = body.length > 2e6 ? body.slice(0, 2e6) : body;
          const sr = /(?:https?:)?\/\/[^\s"'<>()\\]+?\.(?:jpe?g|png|gif|webp|avif|svg)(?:\?[^\s"'<>()\\]*)?(?=["'\s)\\]|$)/gi;
          const unescaped = text.replace(/\\\//g, '/');
          let k; let count = 0;
          while ((k = sr.exec(unescaped)) && count < 500) { pushImg(k[0], {}, 'script'); count++; }
        }
      }
      continue;
    }
    if (tag === 'base' && a.href) { const b = resolve(a.href, pageUrl); if (b) base = b; continue; }
    if (tag === 'title') { inTitle = true; continue; }
    if (/^h[1-6]$/.test(tag)) { headingOpen = tag; headingBuf = ''; }
    if (a.style && /url\(/i.test(a.style)) pushStyle(a.style, 'inline-style');
    for (const k of ['data-bg', 'data-background', 'data-background-image']) if (a[k] && /url\(/i.test(a[k])) { pushStyle(a[k], 'lazy'); delete a[k]; }
    switch (tag) {
      case 'img': case 'amp-img': {
        const ss = a.srcset ? parseSrcset(a.srcset) : [];
        const lazySs = LAZY_SRCSET.map(k => a[k]).filter(Boolean).flatMap(parseSrcset);
        const lazy = LAZY_ATTRS.map(k => a[k]).filter(Boolean);
        const placeholder = v => /^data:/i.test(v) && v.length < 600; // 1x1 gifs and blurred stubs used by lazy loaders
        const urls = new Set();
        for (const u of pickSrcset(lazySs.length ? lazySs : ss, srcsetMode)) urls.add(u);
        for (const u of lazy) if (!placeholder(u)) urls.add(u);
        if (a.src && !placeholder(a.src) && (!urls.size || srcsetMode === 'all')) urls.add(a.src);
        for (const u of urls) pushImg(u, a, ss.length || lazySs.length ? 'srcset' : lazy.length ? 'lazy' : 'img');
        break;
      }
      case 'source': {
        const ss = parseSrcset(a.srcset || a['data-srcset'] || '');
        for (const u of pickSrcset(ss, srcsetMode)) pushImg(u, a, 'picture');
        if (a.src && /^image\//i.test(a.type || '')) pushImg(a.src, a, 'picture');
        break;
      }
      case 'image': pushImg(a.href || a['xlink:href'], a, 'svg'); break;
      case 'video': if (a.poster) pushImg(a.poster, a, 'poster'); break;
      case 'input': if ((a.type || '').toLowerCase() === 'image' && a.src) pushImg(a.src, a, 'img'); break;
      case 'meta': {
        const p = (a.property || a.name || a.itemprop || '').toLowerCase();
        if (/^(og:image(:url|:secure_url)?|twitter:image(:src)?|image|thumbnail|msapplication-tileimage)$/.test(p) && a.content) pushImg(a.content, { alt: 'meta ' + p }, 'meta');
        break;
      }
      case 'link': {
        const rel = (a.rel || '').toLowerCase(), href = a.href;
        if (!href) break;
        if (/\bstylesheet\b/.test(rel)) { const u = resolve(href, base); if (u && !u.startsWith('data:')) stylesheets.push(u); }
        else if (/\b(icon|apple-touch-icon|image_src|mask-icon)\b/.test(rel) || (/\bpreload\b/.test(rel) && (a.as || '').toLowerCase() === 'image')) {
          if (a.imagesrcset) for (const u of pickSrcset(parseSrcset(a.imagesrcset), srcsetMode)) pushImg(u, a, 'link');
          pushImg(href, a, 'link');
        }
        break;
      }
      case 'a': case 'area': {
        const u = resolve(a.href, base);
        if (!u || u.startsWith('data:')) break;
        if (IMAGE_EXT.test(new URL(u).pathname + '?')) pushImg(u, { alt: a.title || '', title: a.title }, 'link-to-image');
        else if (!a.download && !/\bnofollow\b/i.test(a.rel || '')) links.push(u);
        break;
      }
      case 'iframe': case 'frame': { const u = resolve(a.src, base); if (u && !u.startsWith('data:')) frames.push(u); break; }
      default: break;
    }
  }
  // context = heading + text before + text after each image (for keyword filters)
  const full = textParts.join(' ');
  for (const it of pending) {
    const after = full.slice(it._at, it._at + 160);
    it.context = collapse([it._heading, it._before, after].filter(Boolean).join(' · ')).slice(0, 420);
    delete it._before; delete it._heading; delete it._at;
  }
  return { title: collapse(title).slice(0, 200), images: dedupeByUrl(images), links: [...new Set(links)], stylesheets: [...new Set(stylesheets)], frames: [...new Set(frames)] };
}

function dedupeByUrl(list) {
  const seen = new Map();
  for (const it of list) {
    const prev = seen.get(it.url);
    if (!prev) { seen.set(it.url, it); continue; }
    if (!prev.alt && it.alt) prev.alt = it.alt;
    if (!prev.title && it.title) prev.title = it.title;
  }
  return [...seen.values()];
}

function extractCss(css, cssUrl) {
  const r = cssUrls(css);
  return {
    images: [...new Set(r.images.map(u => resolve(u, cssUrl)).filter(Boolean))].map(url => ({ url, alt: '', title: '', context: '', via: 'stylesheet' })),
    imports: [...new Set(r.imports.map(u => resolve(u, cssUrl)).filter(u => u && !u.startsWith('data:')))]
  };
}

/** Parse a TXT or CSV list of URLs: one per line, or any cell that looks like a URL. */
function parseUrlList(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const cells = t.split(/[,;\t]/).map(c => c.trim().replace(/^"|"$/g, '').trim());
    for (const c of cells) {
      if (/^https?:\/\//i.test(c)) out.push(c);
      else if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/|$)/i.test(c) && !/\s/.test(c)) out.push('https://' + c);
    }
  }
  return [...new Set(out)];
}

module.exports = { extractHtml, extractCss, parseSrcset, parseUrlList, decodeEntities, IMAGE_EXT };
