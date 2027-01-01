const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', '蛛-pokecatch助手缝合版', 'online-count.js'), 'utf8');
const A = 'http://218.11.5.249:10816/online', B = 'http://111.62.156.213:10813/online';
function make(answer, store = {}, version = '1.1.7') {
  const sent = [], box = { now: 1e12 }; let hear;
  const chrome = { runtime: { getManifest: () => ({ version_name: version }), onMessage: { addListener: f => { hear = f; } } },
    storage: { local: { get: async keys => Object.fromEntries(keys.filter(k => k in store).map(k => [k, store[k]])), set: async data => { Object.assign(store, JSON.parse(JSON.stringify(data))); } } } };
  const fetch = async (url, options) => { sent.push({ url, ...JSON.parse(options.body || '{}') }); const data = await answer(url, sent.length); if (data === null) throw Error('断了'); return { ok: !data.bad, json: async () => data }; };
  vm.runInNewContext(src, { chrome, fetch, AbortController, setTimeout, clearTimeout, crypto: globalThis.crypto, Uint8Array, Date: { now: () => box.now } });
  return { sent, store, go: async (later = 0) => { box.now += later; hear({ type: 'spider-online' }); hear({ type: 'spider-online' }); await new Promise(r => setTimeout(r, 15)); return store.spiderOnlineNow; }, hear };
}
test('只发随机编号和版本号；几个标签页一起叫也只报一次，不到 4 分钟不重复报', async () => {
  const t = make(() => ({ all: 9, ver: 4 })), now = await t.go();
  assert.deepEqual(Object.keys(t.sent[0]).sort(), ['id', 'url', 'v']); assert.match(t.sent[0].id, /^[0-9a-f]{32}$/); assert.equal(t.sent[0].v, '1.1.7'); assert.equal(t.sent[0].url, A);
  assert.deepEqual([now.all, now.ver, now.at], [9, 4, 1e12]); await t.go(100000); assert.equal(t.sent.length, 1); await t.go(140000); assert.equal(t.sent.length, 2); assert.equal(t.sent[1].id, t.sent[0].id);
});
test('一条线不通就换另一条，下次先走通的那条；都不通时留着上次问到的时间，面板到点自己不显示', async () => {
  let down = [A]; const t = make(url => down.includes(url) ? null : { all: 3, ver: 3 }); await t.go(); assert.deepEqual(t.sent.map(x => x.url), [A, B]);
  await t.go(240000); assert.deepEqual(t.sent.slice(2).map(x => x.url), [B]); const good = t.store.spiderOnlineNow.at; down = [A, B]; const now = await t.go(240000); assert.equal(now.at, good); assert.equal(now.all, 3); assert.equal(t.sent.length, 5);
});
test('更新后马上报新版本；回来的东西不像人数就不认', async () => {
  const store = { spiderOnlineId: 'a'.repeat(32), spiderOnlineNow: { v: '1.1.6', tried: 1e12 - 1000, at: 1e12 - 1000, all: 50, ver: 40 } };
  for (const bad of [{ all: '<b>9</b>', ver: 1 }, { all: 2, ver: 5 }, { all: -1, ver: -1 }, {}, { bad: 1, all: 2, ver: 1 }]) { const t = make(() => bad, structuredClone(store)), now = await t.go(); assert.equal(t.sent[0].id, 'a'.repeat(32)); assert.equal(t.sent.length, 2); assert.equal(now.at, 0); }
});
test('别的消息不理会', async () => { const t = make(() => ({ all: 1, ver: 1 })); t.hear({ type: 'x' }); t.hear(null); await new Promise(r => setTimeout(r, 10)); assert.equal(t.sent.length, 0); });
const row = (step, n) => ({ from: 1800000000, step, n }), good = () => ({ all: 9, other: 1, versions: { '1.1.7': 5, '1.1.6': 3 }, day: row(600, [1, null, 3]), week: row(3600, [1, 2]), month: row(14400, [1, 2]) });
const look = t => new Promise(done => assert.equal(t.hear({ type: 'spider-online-stats' }, null, done), true));
test('四段的版本号只报前三段', async () => { const t = make(() => ({ all: 1, ver: 1 }), {}, '1.1.7.3'); await t.go(); assert.equal(t.sent[0].v, '1.1.7'); });
test('小窗的数据：只在打开时取，一条线不通换另一条；形状不对、夹带别的东西都不认', async () => {
  let t = make(url => url.startsWith('http://218') ? null : good()), got = await look(t); assert.equal(got.ok, true); assert.equal(got.data.versions['1.1.7'], 5); assert.deepEqual(t.sent.map(x => x.url), [A + '/stats', B + '/stats']); assert.equal(t.sent[0].id, undefined);
  for (const spoil of [d => { d.versions['<img>'] = 1; }, d => { d.versions['1.1.7'] = '5'; }, d => { d.day.n = Array(9999).fill(1); }, d => { d.week.n[0] = '<b>'; }, d => { delete d.month; }, d => { d.day.step = 0; }, d => { d.all = -1; }]) { const d = good(); spoil(d); assert.equal((await look(make(() => d))).ok, false); }
});
