// Tests for the T17 Image Harvester core (plain Node: local HTTP test site, temp folders).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const policy = require('../harvester/net-policy.cjs');
const { fetchUrl } = require('../harvester/fetcher.cjs');
const { extractHtml, extractCss, parseSrcset, parseUrlList } = require('../harvester/extract.cjs');
const { compileRobots } = require('../harvester/robots.cjs');
const { probeImage } = require('../harvester/probe.cjs');
const filters = require('../harvester/filters.cjs');
const naming = require('../harvester/naming.cjs');
const config = require('../harvester/config.cjs');
const { HarvestJob, inScope } = require('../harvester/job.cjs');
const { SessionStore } = require('../harvester/store.cjs');

const { site, png, jpeg, gif } = require('./harvester-site.cjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 't17h-'));
const TEST = { allowPrivate: true };
function fastCfg(over) {
  const c = config.defaults();
  c.limits.perHostDelayMs = 200; c.limits.concurrency = 4; c.limits.retries = 0;
  return config.normalize(Object.assign(c, over || {}));
}

/* ---------- security ---------- */
test('SSRF guard blocks private, loopback, metadata and odd schemes', () => {
  for (const u of ['http://127.0.0.1/', 'http://[::1]/', 'http://2130706433/', 'http://0x7f.1/', 'http://10.1.2.3/', 'http://169.254.169.254/', 'http://192.168.0.1/', 'http://[::ffff:127.0.0.1]/', 'http://[fd00::1]/', 'http://localhost:8080/', 'http://printer.local/', 'file:///C:/Windows/win.ini', 'ftp://example.com/', 'javascript:alert(1)', 'https://u:p@example.com/', 'http://example.com:22/'])
    assert.equal(policy.checkUrl(u).ok, false, u);
  for (const u of ['https://example.com/a.jpg', 'http://8.8.8.8/', 'https://sub.example.co.uk:8443/x', 'http://[2606:4700:4700::1111]/'])
    assert.equal(policy.checkUrl(u).ok, true, u);
  assert.equal(policy.ipAllowed('100.64.1.1'), false);
  assert.equal(policy.ipAllowed('93.184.216.34'), true);
});

test('fetcher refuses a redirect into a private network and enforces size limits', async () => {
  const s = await site();
  try {
    // loopback allowed for the test site only, so the redirect hop itself must be what gets blocked
    await assert.rejects(fetchUrl(s.base + '/redirect-private', { policy: { allowLoopback: true }, timeoutMs: 3000 }), /nội bộ|riêng tư/);
    await assert.rejects(fetchUrl(s.base + '/redirect-private', { policy: {} }), /nội bộ|riêng tư/);
    await assert.rejects(fetchUrl(s.base + '/img/hanoi/ho-guom.png', { policy: TEST, maxBytes: 1000 }), /giới hạn/);
    const r = await fetchUrl(s.base + '/img/icon.png', { policy: TEST });
    assert.equal(r.status, 200);
  } finally { s.server.close(); }
});

test('path safety: invalid characters, reserved names, traversal, long paths', () => {
  assert.equal(naming.sanitizeSegment('a<b>:c"d|e?f*g'), 'a_b__c_d_e_f_g');
  assert.equal(naming.sanitizeSegment('CON'), '_CON');
  assert.equal(naming.sanitizeSegment('nul.txt'), '_nul.txt');
  assert.equal(naming.sanitizeSegment('..'), '_');
  assert.equal(naming.sanitizeSegment('name. . '), 'name');
  const segs = naming.structureSegments('https://ex.com/a/%2e%2e/../b/..%2fc/x.jpg');
  assert(!segs.some(s => s === '..' || s.includes('/') || s.includes('\\')), segs.join('|'));
  const root = path.resolve('/tmp/root');
  const deep = 'https://example.com/' + Array.from({ length: 40 }, (_, i) => 'folder-number-' + i).join('/') + '/img.jpg';
  const dir = naming.targetDir(root, deep, 'structure', 20);
  assert(dir.length + 20 < naming.MAX_PATH, 'shortened: ' + dir.length);
  assert(naming.isInside(root, dir));
  assert.equal(naming.isInside(root, path.join(root, '..', 'x')), false);
});

/* ---------- parsing ---------- */
test('extract finds img, lazy, srcset, picture, css, og:image, links and context', () => {
  const html = `<title>T</title><meta property="og:image" content="/og.jpg"><style>.a{background:url('bg.png')}</style>
   <h2>Phố cổ</h2><img src="data:image/gif;base64,R0l" data-src="lazy.jpg" alt="A">
   <picture><source srcset="p-1x.webp 1x, p-2x.webp 2x"><img src="p.jpg"></picture>
   <div style="background-image:url(&quot;div.png&quot;)"></div><a href="big.JPG">x</a><a href="next.html#a">n</a>
   <noscript><img src="ns.png"></noscript><script>var u="https:\\/\\/cdn.ex.com\\/s.webp"</script>`;
  const r = extractHtml(html, 'https://ex.com/d/');
  const urls = r.images.map(i => i.url);
  for (const u of ['https://ex.com/og.jpg', 'https://ex.com/d/bg.png', 'https://ex.com/d/lazy.jpg', 'https://ex.com/d/p-2x.webp', 'https://ex.com/d/div.png', 'https://ex.com/d/big.JPG', 'https://ex.com/d/ns.png', 'https://cdn.ex.com/s.webp'])
    assert(urls.includes(u), 'missing ' + u + ' in ' + urls.join(', '));
  assert(!urls.some(u => u.startsWith('data:image/gif')), 'lazy placeholder skipped');
  assert.deepEqual(r.links, ['https://ex.com/d/next.html']);
  assert.match(r.images.find(i => i.url.endsWith('lazy.jpg')).context, /Phố cổ/);
  assert.deepEqual(parseSrcset('a.jpg 1x,b.jpg 2x').map(c => c.url), ['a.jpg', 'b.jpg']);
  assert.deepEqual(parseSrcset('img.jpg?w=1,2 400w, c.jpg 800w').map(c => c.w), [400, 800]);
  const css = extractCss('@import "x.css"; .a{background:url(a.png)} @font-face{src:url(f.woff2)} .b{background-image:image-set("b.webp" 1x)}', 'https://ex.com/s/m.css');
  assert.deepEqual(css.images.map(i => i.url).sort(), ['https://ex.com/s/a.png', 'https://ex.com/s/b.webp']);
  assert.deepEqual(css.imports, ['https://ex.com/s/x.css']);
});

test('URL list import from TXT and CSV', () => {
  const list = parseUrlList('# comment\nhttps://a.com/x\n\n"name","url"\n"Hà Nội","https://b.vn/travel/"\nc.org/page;https://a.com/x\n');
  assert.deepEqual(list, ['https://a.com/x', 'https://b.vn/travel/', 'https://c.org/page']);
});

test('robots.txt rules: longest match, allow wins ties, wildcards, own agent group', () => {
  const r = compileRobots('User-agent: *\nDisallow: /private/\nAllow: /private/ok\nDisallow: /*.php$\nCrawl-delay: 2\n\nUser-agent: OtherBot\nDisallow: /');
  assert.equal(r.allowed('/'), true);
  assert.equal(r.allowed('/private/x'), false);
  assert.equal(r.allowed('/private/ok.png'), true);
  assert.equal(r.allowed('/a/b.php'), false);
  assert.equal(r.allowed('/a/b.php?x'), true);
  assert.equal(r.delay, 2);
  assert.equal(compileRobots('User-agent: T17ImageHarvester\nDisallow: /\nUser-agent: *\nAllow: /').allowed('/x'), false);
});

test('probe identifies formats from bytes and rejects fakes', () => {
  assert.deepEqual(pickWH(probeImage(png(321, 123))), ['png', 321, 123]);
  assert.deepEqual(pickWH(probeImage(jpeg(640, 480))), ['jpg', 640, 480]);
  assert.deepEqual(pickWH(probeImage(gif(10, 20))), ['gif', 10, 20]);
  assert.deepEqual(pickWH(probeImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 150"></svg>'))), ['svg', 300, 150]);
  const webp = Buffer.alloc(30); webp.write('RIFF', 0); webp.write('WEBPVP8X', 8); webp.writeUIntLE(799, 24, 3); webp.writeUIntLE(599, 27, 3);
  assert.deepEqual(pickWH(probeImage(webp)), ['webp', 800, 600]);
  assert.equal(probeImage(Buffer.from('<!doctype html><html><body>404</body></html>')), null);
  assert.equal(probeImage(Buffer.from('MZ\x90\x00 executable payload here')), null);
});
const pickWH = i => [i.ext, i.width, i.height];

/* ---------- filters ---------- */
test('filters: size, bytes, type, keywords (accent-insensitive), AND / OR, exclude veto', () => {
  const im = { url: 'https://ex.com/travel/ha-noi/ho-guom.jpg', alt: 'Hồ Gươm buổi sáng', title: '', context: 'Du lịch', width: 1200, height: 800, bytes: 300 * 1024, ext: 'jpg', fetched: true };
  const base = config.normalize({}).filters;
  const f = o => Object.assign({}, base, o);
  assert.equal(filters.evaluate(im, f({})).pass, true);
  assert.equal(filters.evaluate(im, f({ minWidth: 1500 })).pass, false);
  assert.equal(filters.evaluate(im, f({ minWidth: 800, maxRatio: 1.6, minRatio: 1.4 })).pass, true);
  assert.equal(filters.evaluate(im, f({ minKB: 500 })).pass, false);
  assert.equal(filters.evaluate(im, f({ types: ['png'] })).pass, false);
  assert.equal(filters.evaluate(im, f({ include: 'ho guom' })).pass, true, 'accent-insensitive');
  assert.equal(filters.evaluate(im, f({ include: 'ho guom, pho', includeMode: 'all' })).pass, false);
  assert.equal(filters.evaluate(im, f({ minWidth: 5000, include: 'buoi sang', combine: 'or' })).pass, true);
  assert.equal(filters.evaluate(im, f({ minWidth: 5000, include: 'buoi sang', combine: 'and' })).pass, false);
  assert.equal(filters.evaluate(im, f({ exclude: 'ha-noi', combine: 'or', include: 'guom' })).pass, false);
  assert.equal(filters.evaluate(im, f({ include: 'travel', fields: ['alt'] })).pass, false, 'only searches chosen fields');
  assert.equal(filters.evaluate(Object.assign({}, im, { duplicateOf: 'x' }), f({})).pass, false);
  const unknown = { url: 'https://ex.com/a', alt: '' };
  assert.equal(filters.evaluate(unknown, f({ minWidth: 100 })).pass, null, 'undecided before download');
});

/* ---------- naming ---------- */
test('file names: original, YYMMDD, YYMMDD_HHMM, YYMMDD_HHMMSS, prefix/suffix, separators', () => {
  const date = new Date(2026, 11, 19, 18, 30, 25); // local time
  const url = 'https://example.com/travel/hanoi/image01.jpg';
  const n = o => naming.fileName({ url, ext: 'jpg', date }, Object.assign({ naming: 'original', timestamp: true, separator: '_', prefix: '', suffix: '' }, o));
  assert.equal(n({}), 'image01.jpg');
  assert.equal(n({ naming: 'yymmdd' }), 'image01_261219.jpg');
  assert.equal(n({ naming: 'yymmdd_hhmm' }), 'image01_261219_1830.jpg');
  assert.equal(n({ naming: 'yymmdd_hhmmss' }), 'image01_261219_183025.jpg');
  assert.equal(n({ naming: 'yymmdd_hhmmss', timestamp: false }), 'image01.jpg');
  assert.equal(n({ naming: 'yymmdd_hhmm', separator: '-', prefix: 'T17-', suffix: '-hn' }), 'T17-image01-hn-261219-1830.jpg');
  assert.equal(naming.fileName({ url: 'https://ex.com/photo.JPEG', ext: 'jpg', date }, { naming: 'original' }), 'photo.JPEG', 'keeps original extension');
  assert.equal(naming.fileName({ url: 'https://ex.com/get.php?id=4', ext: 'png', date }, { naming: 'original' }), 'get.png', 'real type when URL has none');
  assert.equal(naming.fileName({ url: 'https://ex.com/', ext: 'webp', date }, { naming: 'original' }), 'ex.com.webp');
});

test('writeUnique never overwrites: counter, hash, identical content detection', async () => {
  const root = tmp(), dir = path.join(root, 'x');
  const a = await naming.writeUnique(root, dir, 'img_261219_1830.jpg', Buffer.from('one'));
  const b = await naming.writeUnique(root, dir, 'img_261219_1830.jpg', Buffer.from('two'));
  const c = await naming.writeUnique(root, dir, 'img_261219_1830.jpg', Buffer.from('three'));
  assert.deepEqual([a, b, c].map(r => path.basename(r.path)), ['img_261219_1830.jpg', 'img_261219_1830_2.jpg', 'img_261219_1830_3.jpg']);
  const same = await naming.writeUnique(root, dir, 'img_261219_1830.jpg', Buffer.from('two'));
  assert.equal(same.existed, true);
  assert.equal(path.basename(same.path), 'img_261219_1830_2.jpg');
  const h = await naming.writeUnique(root, dir, 'img_261219_1830.jpg', Buffer.from('four'), { collision: 'hash' });
  assert.match(path.basename(h.path), /^img_261219_1830_[0-9a-f]{8}\.jpg$/);
  assert.equal(fs.readFileSync(a.path, 'utf8'), 'one');
  await assert.rejects(naming.writeUnique(root, path.join(root, '..'), 'x.jpg', Buffer.from('x')), /ngoài/);
});

test('config import is validated and clamped', () => {
  const c = config.normalize({ sources: { urls: ['https://a.com', 5, 'https://a.com'], depth: 999, scope: 'evil' }, limits: { concurrency: 1000, timeoutSec: -1 }, download: { prefix: '../../x', mode: 'flat' }, filters: { types: ['jpg', 'exe'] } });
  assert.deepEqual(c.sources.urls, ['https://a.com']);
  assert.equal(c.sources.depth, 50);
  assert.equal(c.sources.scope, 'domain');
  assert.equal(c.limits.concurrency, 16);
  assert.equal(c.limits.timeoutSec, 3);
  assert.equal(c.download.prefix, '....x');
  assert.deepEqual(c.filters.types, ['jpg']);
});

test('crawl scope: same page, same folder, same domain, subdomains', () => {
  const root = 'https://www.ex.com/travel/index.html';
  assert.equal(inScope('https://www.ex.com/travel/index.html#x', root, 'page'), true);
  assert.equal(inScope('https://www.ex.com/travel/a.html', root, 'page'), false);
  assert.equal(inScope('https://ex.com/travel/hanoi/a.html', root, 'folder'), true);
  assert.equal(inScope('https://ex.com/food/a.html', root, 'folder'), false);
  assert.equal(inScope('https://ex.com/food/a.html', root, 'domain'), true);
  assert.equal(inScope('https://img.ex.com/a.html', root, 'domain'), false);
  assert.equal(inScope('https://img.ex.com/a.html', root, 'subdomains'), true);
  assert.equal(inScope('https://notex.com/a.html', root, 'subdomains'), false);
});

/* ---------- end to end ---------- */
async function scanSite(over) {
  const s = await site();
  const cfg = fastCfg(Object.assign({ sources: Object.assign({ urls: [s.base + '/'], depth: 1, scope: 'domain' }, over && over.sources) }, over && over.rest));
  const job = new HarvestJob(cfg, { cacheDir: tmp(), policy: TEST });
  await job.start();
  return { s, job };
}

test('end-to-end scan: depth, robots.txt, css, lazy, srcset, dedupe, invalid files', async () => {
  const { s, job } = await scanSite();
  try {
    const by = p => job.images.find(i => i.url.endsWith(p));
    assert.equal(job.status, 'done');
    assert.ok(by('/img/hanoi/ho-guom.png').status === 'ready');
    assert.equal(by('/img/hanoi/ho-guom.png').width, 1200);
    assert.ok(by('/img/lazy/pho.jpg'), 'lazy image found');
    assert.ok(by('/img/s-1200.png') && !by('/img/s-400.png'), 'largest srcset candidate only');
    assert.ok(by('/img/css/hero.jpg'), 'css background found');
    assert.ok(by('/img/page2/logo.gif'), 'depth 1 page crawled');
    assert.equal(by('/img/page3/deep.png'), undefined, 'depth 2 not crawled');
    assert.equal(by('/img/full/large.jpg').width, 2400, 'linked full-size image');
    assert.equal(by('/notimage.png').status, 'error');
    assert.equal(by('/private/secret.png').status, 'skipped', 'robots.txt respected for images');
    assert.ok(!s.hits.includes('/private/p.html'), 'robots.txt respected for pages');
    assert.ok(!s.hits.includes('/private/secret.png'));
    assert.equal(by('/img/copy.png').duplicateOf, by('/img/hanoi/ho-guom.png').id, 'duplicate by hash');
    assert.ok(!job.pages.some(p => p.url.includes('other.example')), 'external pages not crawled');
  } finally { s.server.close(); }
});

test('end-to-end download: structure mode, flat mode with timestamps, metadata, no overwrite', async () => {
  const { s, job } = await scanSite();
  try {
    job.setFilters(Object.assign({}, job.config.filters, { minWidth: 500 }));
    const matched = job.images.filter(i => job.match(i).pass === true).map(i => i.url.replace(s.base, ''));
    assert.ok(!matched.includes('/img/icon.png') && !matched.includes('/img/copy.png'), matched.join(','));
    const rootA = tmp();
    job.setDownload({ root: rootA, mode: 'structure', naming: 'original' });
    await job.download('matched');
    const host = '127.0.0.1_' + new URL(s.base).port;
    assert.ok(fs.existsSync(path.join(rootA, host, 'img', 'hanoi', 'ho-guom.png')));
    assert.ok(fs.existsSync(path.join(rootA, host, 'img', 'css', 'hero.jpg')));
    const meta = fs.readFileSync(path.join(rootA, 't17-harvester-metadata.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(meta.length, matched.length);
    assert.ok(meta.every(m => m.sha256 && m.source && m.width && m.bytes && m.savedAt && m.file));

    const rootB = tmp();
    job.deps.now = () => new Date(2026, 11, 19, 18, 30, 25);
    job.setDownload({ root: rootB, mode: 'flat', naming: 'yymmdd_hhmm' });
    await job.download('matched');
    const files = fs.readdirSync(rootB).filter(f => !f.endsWith('.jsonl')).sort();
    assert.ok(files.includes('ho-guom_261219_1830.png'), files.join(','));
    assert.equal(files.length, matched.length);
    // a second identical download into the same folder recognises existing files instead of duplicating
    for (const im of job.images) if (im.download) im.download.status = 'error';
    await job.download('matched');
    assert.equal(fs.readdirSync(rootB).filter(f => !f.endsWith('.jsonl')).length, matched.length);
  } finally { s.server.close(); }
});

test('pause, resume, stop and session persistence', async () => {
  const s = await site();
  try {
    const cacheDir = tmp(), store = new SessionStore(tmp());
    const job = new HarvestJob(fastCfg({ sources: { urls: [s.base + '/'], depth: 2, scope: 'domain' } }), { cacheDir, policy: TEST });
    const run = job.start();
    await new Promise(r => setTimeout(r, 250));
    job.pause();
    await run;
    assert.equal(job.status, 'paused');
    const partial = job.images.filter(i => i.status === 'ready').length;
    await store.save(job);
    // "restart the app": load the saved session and continue
    const saved = await store.load(job.id);
    const again = new HarvestJob(null, { cacheDir, policy: TEST }, saved);
    assert.equal(again.status, 'paused');
    await again.resume();
    assert.equal(again.status, 'done');
    assert.ok(again.images.filter(i => i.status === 'ready').length >= partial);
    assert.ok(again.images.some(i => i.url.endsWith('/img/page3/deep.png')), 'depth 2 reached after resume');
    const list = await store.list();
    assert.equal(list[0].id, job.id);
    // interrupted sessions (app closed while running) are resumable
    const crashed = new HarvestJob(null, { cacheDir, policy: TEST }, Object.assign(again.toJSON(), { status: 'running' }));
    assert.equal(crashed.status, 'interrupted');
    // stop aborts and leaves the job resumable
    const j2 = new HarvestJob(fastCfg({ sources: { urls: [s.base + '/'], depth: 2 } }), { cacheDir: tmp(), policy: TEST });
    const r2 = j2.start(); await new Promise(r => setTimeout(r, 150)); j2.stop(); await r2;
    assert.equal(j2.status, 'stopped');
    // retry puts errors back in the queue
    const errs = again.images.filter(i => i.status === 'error').length;
    assert.ok(errs >= 1);
    await again.retry();
    assert.equal(again.images.filter(i => i.status === 'error').length, errs, 'permanent errors stay errors after a retry');
  } finally { s.server.close(); }
});
