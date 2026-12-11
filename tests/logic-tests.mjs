// Aaroh sync-logic tests. They lift the real cloud-sync code out of the page
// and run it against a pretend cloud, so nothing real is ever touched.
//
//   node logic-tests.mjs ../index.html
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { readPage, inlineScripts, extractBlock } from './lib.mjs';

const html = readPage(process.argv[2] || '../index.html');
const all = inlineScripts(html).join('\n');
const SB = extractBlock(all, 'var _sb = {', { trailing: ';' });
const CLOUD_LOAD = extractBlock(all, 'function _cloudLoad(){');
const CLOUD_EDITS = extractBlock(all, 'function applyCloudEdits(map){');
const PREVIEW = extractBlock(all, 'var AAROH_PREVIEW = (function(){', { trailing: ')();' });
const LIVE = extractBlock(all, 'var AAROH_LIVE = {', { trailing: ';' });

const CLOUD_URL = 'https://cloud.test';

// A pretend Supabase: rows live in `cloud`; every request is logged.
function makeWorld({ preview = false, cloud = {}, local = {}, failPage = -1 } = {}) {
  const store = { ...local };
  const calls = [];
  const rendered = [];
  const localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  let page = 0;
  const fetch = async (url, opts = {}) => {
    const method = opts.method || 'GET';
    calls.push({ method, url, body: opts.body });
    if (method === 'GET') {
      if (page++ === failPage) return { ok: false, status: 500, json: async () => ({ message: 'boom' }) };
      const u = new URL(url);
      const limit = Number(u.searchParams.get('limit'));
      const offset = Number(u.searchParams.get('offset'));
      const rows = Object.keys(cloud).sort().map((k) => ({ data_key: k, data_value: cloud[k] }));
      return { ok: true, status: 200, json: async () => rows.slice(offset, offset + limit) };
    }
    if (method === 'POST' || method === 'PATCH') {
      const b = JSON.parse(opts.body);
      if (b.data_key) cloud[b.data_key] = b.data_value;
      return { ok: true, status: 201, json: async () => ({}) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };
  const ctx = {
    console: { log() {}, warn() {}, error() {} },
    fetch, localStorage, JSON, Object, Array, Promise, Date, Error, String, Number, encodeURIComponent,
    setTimeout: (fn, ms) => (ms >= 1000 ? 0 : setTimeout(fn, ms)),
    AbortSignal: { timeout: () => undefined },
    AAROH_CONFIG: { supabaseUrl: CLOUD_URL, supabaseKey: 'test-key', userId: 'test-user', configured: true },
    AAROH_PREVIEW: preview,
    getLS: (k) => localStorage.getItem(k),
  };
  for (const f of ['loadPris', 'loadFUs', 'loadWis', 'loadOrgT', 'loadColleges', 'renderDashTop3',
    'renderDashFollowUps', 'renderDashLibrary', 'netLoad', 'renderHospitals', 'renderColleges', 'renderFUs', 'showToast']) {
    ctx[f] = () => rendered.push(f);
  }
  vm.createContext(ctx);
  vm.runInContext(SB + '\n' + CLOUD_EDITS + '\n' + CLOUD_LOAD + '\nthis._sb=_sb;this._cloudLoad=_cloudLoad;this.applyCloudEdits=applyCloudEdits;', ctx);
  Object.assign(ctx._sb, { url: CLOUD_URL, key: 'test-key', ready: true });
  const writes = () => calls.filter((c) => c.method === 'POST' || c.method === 'PATCH');
  return { ctx, sb: ctx._sb, store, cloud, calls, writes, rendered };
}

const list = (n) => JSON.stringify(Array.from({ length: n }, (_, i) => ({ name: 'College ' + (i + 1) })));
const tick = () => new Promise((r) => setTimeout(r, 300));

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('Nothing goes to the cloud before the cloud has been read once', async () => {
  const w = makeWorld();
  await w.sb.set('aaroh_priorities', '[{"demo":true}]');
  assert.equal(w.writes().length, 0, 'a write went out before the first read');
  w.sb.flush();
  await tick();
  assert.equal(w.writes().length, 1, 'the queued write should go out after the first read');
});

test('A preview copy never writes to the cloud, even after the first read', async () => {
  const w = makeWorld({ preview: true });
  w.sb.flush();
  await w.sb.set('aaroh_edu', list(3));
  await w.sb.set('aaroh_followups', '[]');
  await tick();
  assert.equal(w.writes().length, 0, 'the preview copy wrote to the cloud');
});

test('A preview copy loads real cloud data without writing anything back', async () => {
  const w = makeWorld({ preview: true, cloud: { aaroh_edu: list(42) }, local: { aaroh_edu: list(52) } });
  await w.ctx._cloudLoad();
  await tick();
  assert.equal(w.writes().length, 0, 'the preview copy pushed its device copy up');
});

test('Reading more than 1,000 rows reads every page', async () => {
  const cloud = {};
  for (let i = 0; i < 1234; i++) cloud['aaroh_k' + String(i).padStart(4, '0')] = '"v' + i + '"';
  const w = makeWorld({ cloud });
  const map = await w.sb.getAll();
  assert.equal(Object.keys(map).length, 1234, 'some rows were dropped');
});

test('If one page of the read fails, the whole read counts as failed (no half lists)', async () => {
  const cloud = {};
  for (let i = 0; i < 1234; i++) cloud['aaroh_k' + String(i).padStart(4, '0')] = '"v' + i + '"';
  const w = makeWorld({ cloud, failPage: 1 });
  const map = await w.sb.getAll();
  assert.equal(Object.keys(map).length, 0, 'a partial read was returned');
});

test('A deliberate cloud edit replaces an older, longer copy on the device (42 vs 52 colleges)', async () => {
  const w = makeWorld({
    cloud: { aaroh_edu: list(42), aaroh_cloud_edit: JSON.stringify({ stamp: 'edit-1', keys: ['aaroh_edu'] }) },
    local: { aaroh_edu: list(52) },
  });
  await w.ctx._cloudLoad();
  await tick();
  assert.equal(JSON.parse(w.store.aaroh_edu).length, 42, 'the device kept the old list');
  assert.equal(JSON.parse(w.cloud.aaroh_edu).length, 42, 'the old list was pushed back to the cloud');
});

test('Each cloud edit is applied once per device', async () => {
  const w = makeWorld();
  const map = { aaroh_edu: list(42), aaroh_cloud_edit: JSON.stringify({ stamp: 's1', keys: ['aaroh_edu'] }) };
  assert.deepEqual([...w.ctx.applyCloudEdits(map)], ['aaroh_edu']);
  w.store.aaroh_edu = list(43);
  assert.deepEqual([...w.ctx.applyCloudEdits(map)], [], 'the same edit was applied twice');
  assert.equal(JSON.parse(w.store.aaroh_edu).length, 43);
});

test('Demo data queued before the first read is dropped when the cloud has real data', async () => {
  const w = makeWorld({ cloud: { aaroh_priorities: '[{"real":1},{"real":2}]' } });
  w.sb.set('aaroh_priorities', '[{"demo":true}]');
  await w.ctx._cloudLoad();
  await tick();
  assert.equal(w.cloud.aaroh_priorities, '[{"real":1},{"real":2}]', 'demo data overwrote the real data');
});

test('An old device copy with more but shorter entries does not beat the cloud', async () => {
  const cloudList = JSON.stringify([{ name: 'A', notes: 'x'.repeat(500) }, { name: 'B', notes: 'y'.repeat(500) }]);
  const w = makeWorld({ cloud: { aaroh_followups: cloudList }, local: { aaroh_followups: '[{"a":1},{"b":2},{"c":3}]' } });
  await w.ctx._cloudLoad();
  await tick();
  assert.equal(w.cloud.aaroh_followups, cloudList, 'the shorter device copy replaced the cloud copy');
  assert.equal(w.store.aaroh_followups, cloudList);
});

test('Only the live address counts as live; every other copy is a preview', () => {
  const check = (href) => {
    const u = new URL(href);
    const ctx = { location: { protocol: u.protocol, hostname: u.hostname, pathname: u.pathname } };
    vm.createContext(ctx);
    vm.runInContext(LIVE + '\n' + PREVIEW + '\nthis.p=AAROH_PREVIEW;', ctx);
    return ctx.p;
  };
  assert.equal(check('https://pratikshahomecare-hc.github.io/aaroh-os/'), false);
  assert.equal(check('https://pratikshahomecare-hc.github.io/aaroh-os/index.html'), false);
  assert.equal(check('https://raw.githack.com/pratikshahomecare-hc/aaroh-os/abc123/index.html'), true);
  assert.equal(check('http://localhost:8000/index.html'), true);
  assert.equal(check('file:///Users/p/Desktop/index.html'), true);
  assert.equal(check('https://pratikshahomecare-hc.github.io/other-site/'), true);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + (e.message || e)); }
}
console.log(failed ? '\nFAILED: ' + failed + ' of ' + tests.length + ' tests' : '\nPASSED: all ' + tests.length + ' sync tests');
process.exit(failed ? 1 : 0);
