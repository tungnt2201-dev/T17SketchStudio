// Local test website for the Image Harvester tests and the Electron smoke test.
'use strict';
const http = require('node:http');
const zlib = require('node:zlib');

/* ---------- synthetic image files ---------- */
function crc32(buf) { let c, crc = ~0; for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return ~crc >>> 0; }
function png(w, h, seed) {
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const stride = w * 3 + 1, raw = Buffer.alloc(stride * h), sd = seed || 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * stride + 1 + x * 3; raw[o] = (x * 255 / w + sd * 40) & 255; raw[o + 1] = (y * 255 / h) & 255; raw[o + 2] = (sd * 70 + ((x >> 4) + (y >> 4)) % 2 * 90) & 255; }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function jpeg(w, h, pad) {
  const sof = Buffer.from([0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]), sof, Buffer.alloc(pad || 100, 7), Buffer.from([0xff, 0xd9])]);
}
const gif = (w, h) => Buffer.concat([Buffer.from('GIF89a'), Buffer.from([w & 255, w >> 8, h & 255, h >> 8, 0, 0, 0]), Buffer.from([0x3b])]);

/* ---------- local test website ---------- */
function site() {
  const big = png(1200, 800, 1), small = png(40, 40, 2), wide = jpeg(1600, 400, 3000), logo = gif(120, 60), dup = png(1200, 800, 1);
  const files = {
    '/robots.txt': ['text/plain', 'User-agent: *\nDisallow: /private/\n'],
    '/': ['text/html', `<html><head><title>Du lịch Hà Nội</title><link rel="stylesheet" href="/s/site.css"></head><body>
      <h1>Hồ Gươm mùa thu</h1><img src="/img/hanoi/ho-guom.png" alt="Hồ Gươm buổi sáng">
      <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-src="/img/lazy/pho.jpg" alt="Phở bò">
      <img srcset="/img/s-400.png 400w, /img/s-1200.png 1200w" src="/img/s-400.png" alt="responsive">
      <img src="/img/icon.png" alt="icon"><img src="/img/copy.png" alt="bản sao">
      <img src="/notimage.png" alt="fake"><img src="/private/secret.png" alt="private">
      <a href="/page2.html">tiếp</a><a href="/private/p.html">private</a><a href="https://other.example/x.html">external</a>
      <a href="/img/full/large.jpg">ảnh lớn</a><img src="/img/real/app-icon.png" alt="biểu tượng ứng dụng"></body></html>`],
    '/page2.html': ['text/html', '<html><head><title>Trang 2</title></head><body><img src="/img/page2/logo.gif" alt="logo"><a href="/page3.html">3</a></body></html>'],
    '/js.html': ['text/html', '<html><head><title>JS gallery</title></head><body><div id="g"></div><script>setTimeout(function(){var i=document.createElement("img");i.src="/img/js/"+"dynamic.png";i.alt="ảnh tạo bằng JavaScript";document.getElementById("g").appendChild(i);document.body.style.backgroundImage="url(/img/js/bg"+".png)"},200)</script></body></html>'],
    '/img/js/dynamic.png': ['image/png', png(640, 480, 3)],
    '/img/js/bg.png': ['image/png', png(800, 600, 4)],
    '/page3.html': ['text/html', '<html><body><img src="/img/page3/deep.png" alt="deep"></body></html>'],
    '/s/site.css': ['text/css', '.hero{background-image:url("../img/css/hero.jpg")}'],
    '/img/hanoi/ho-guom.png': ['image/png', big],
    '/img/lazy/pho.jpg': ['image/jpeg', wide],
    '/img/s-1200.png': ['image/png', png(1200, 600, 5)],
    '/img/s-400.png': ['image/png', png(400, 200, 5)],
    '/img/icon.png': ['image/png', small],
    '/img/copy.png': ['image/png', dup],
    '/notimage.png': ['image/png', Buffer.from('<html>not an image</html>')],
    '/private/secret.png': ['image/png', big],
    '/img/page2/logo.gif': ['image/gif', logo],
    '/img/page3/deep.png': ['image/png', png(300, 300, 9)],
    '/img/css/hero.jpg': ['image/jpeg', jpeg(1920, 1080, 500)],
    '/img/full/large.jpg': ['image/jpeg', jpeg(2400, 1600, 800)],
    '/img/real/app-icon.png': ['image/png', require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'assets', 'icon.png'))]
  };
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    const f = files[req.url.split('?')[0]];
    if (req.url === '/redirect-private') { res.writeHead(302, { Location: 'http://10.0.0.1/' }); return res.end(); }
    if (!f) { res.writeHead(404); return res.end('nope'); }
    res.writeHead(200, { 'Content-Type': f[0] }); res.end(f[1]);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, base: 'http://127.0.0.1:' + server.address().port, hits })));
}
module.exports = { site, png, jpeg, gif };
