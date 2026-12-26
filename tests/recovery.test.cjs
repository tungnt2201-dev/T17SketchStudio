// Crash recovery store: what survives a crash, what is cleaned up, and that running sessions are left alone.
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { RecoveryStore, STALE_MS } = require('../electron/recovery.cjs');
const root = () => fs.mkdtempSync(path.join(os.tmpdir(), 't17-rec-'));
const doc = (o = {}) => JSON.stringify(Object.assign({ name: 'Ảnh cưới', images: [{ name: 'a.jpg' }], recovery: { path: 'C:\\x.t17proj' } }, o));
const bytes = s => new TextEncoder().encode(s);

test('work of a crashed session is listed and loads back byte for byte', () => {
  const r = root(), a = new RecoveryStore(r, { pid: 111, pidRuns: () => false });
  a.save({ doc: doc(), files: [{ name: '3-img1', data: bytes('one') }], keep: ['3-img1'] });
  a.save({ doc: doc({ name: 'Mới hơn' }), files: [], keep: ['3-img1'] }); // photos are not sent again
  const b = new RecoveryStore(r, { pid: 222, pidRuns: () => false }), l = b.list();
  assert.equal(l.length, 1); assert.equal(l[0].name, 'Mới hơn'); assert.deepEqual(l[0].images, ['a.jpg']); assert.equal(l[0].path, 'C:\\x.t17proj');
  const x = b.load(l[0].id); assert.equal(new TextDecoder().decode(x.files[0].data), 'one');
  b.drop(l[0].id); assert.equal(b.list().length, 0);
});

test('a running session is neither listed nor dropped; a reused pid does not hide a crash', () => {
  const r = root(), a = new RecoveryStore(r, { pid: 111 }), b = new RecoveryStore(r, { pid: 222, pidRuns: () => true });
  a.save({ doc: doc(), files: [], keep: [] });
  assert.equal(b.list().length, 0); b.drop(a.own); assert(fs.existsSync(a.dir()));
  const old = new Date(Date.now() - STALE_MS - 1000); fs.utimesSync(path.join(a.dir(), 'alive'), old, old);
  assert.equal(b.list().length, 1);
});

test('clear removes the session; unused photos go away; missing ones are asked for', () => {
  const r = root(), a = new RecoveryStore(r, { pid: 111 });
  assert.deepEqual(a.save({ doc: doc(), files: [], keep: ['p1'] }).missing, ['p1']);
  assert(!fs.existsSync(path.join(a.dir(), 'project.json')));
  a.save({ doc: doc(), files: [{ name: 'p1', data: bytes('1') }, { name: 'p2', data: bytes('2') }], keep: ['p1', 'p2'] });
  a.save({ doc: doc(), files: [], keep: ['p2'] }); assert.deepEqual(fs.readdirSync(path.join(a.dir(), 'files')), ['p2']);
  a.clear(); assert(!fs.existsSync(a.dir()));
});

test('after the page crashed inside a running app its folder counts as crashed', () => {
  const r = root(), a = new RecoveryStore(r, { pid: 111 }); a.save({ doc: doc(), files: [], keep: [] });
  assert.equal(a.list().length, 0); a.rotate(); assert.equal(a.list().length, 1);
});

test('names cannot leave the folder; broken folders are removed', () => {
  const r = root(), a = new RecoveryStore(r, { pid: 111, pidRuns: () => false });
  for (const n of ['../x', 'a/b', '..', '', 'C:\\x']) assert.throws(() => a.save({ doc: doc(), files: [{ name: n, data: bytes('x') }], keep: [] }));
  assert.throws(() => a.load('../..'));
  fs.mkdirSync(path.join(r, '5-5')); fs.writeFileSync(path.join(r, '5-5', 'project.json'), '{half');
  assert.equal(a.list().length, 0); assert(!fs.existsSync(path.join(r, '5-5')));
});
