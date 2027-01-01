'use strict';
// 导入设置：先停下在跑的，再写；被旧状态盖回去就重写；会自己跑的导入后都关着
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', '蛛-pokecatch助手缝合版', name), 'utf8');
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
function browser(saved) {
  const heard = [], tell = changes => { for (const f of heard) f(changes, 'local'); };
  const local = {
    get: async keys => keys == null ? structuredClone(saved) : Object.fromEntries([].concat(typeof keys === 'object' && !Array.isArray(keys) ? Object.keys(keys) : keys).filter(key => key in saved).map(key => [key, structuredClone(saved[key])])),
    // 和浏览器一样：没变的不通知，删掉的只有旧值
    set: async items => { const changes = {}; for (const [key, value] of Object.entries(items)) { if (same(saved[key], value)) continue; changes[key] = {oldValue: saved[key], newValue: structuredClone(value)}; saved[key] = structuredClone(value); } if (Object.keys(changes).length) tell(changes); },
    remove: async keys => { const changes = {}; for (const key of [].concat(keys)) if (key in saved) { changes[key] = {oldValue: saved[key]}; delete saved[key]; } if (Object.keys(changes).length) tell(changes); },
  };
  const c = {console, structuredClone, setTimeout: (f, ms) => setTimeout(f, ms / 40), clearTimeout, setInterval() {}, clearInterval() {}, Date, TextEncoder, crypto: globalThis.crypto, localStorage: {getItem: () => null, setItem() {}, removeItem() {}}, chrome: {storage: {local, onChanged: {addListener: f => heard.push(f)}}, runtime: {getManifest: () => ({version: '1'})}}, document: {hidden: false, querySelector: () => null}, addEventListener() {}};
  c.window = c.globalThis = c; vm.createContext(c);
  return {c, saved, heard, local};
}
const send = async (type, data) => type === 'mega-prefs' && data.op === 'read' ? {trainer: null, items: {}} : {ok: true};
const file = (F, set, plain = []) => F.read(JSON.stringify({kind: 'spider-settings', format: 1, version: 'x', at: 1, account: '', set, plain}));
const names = found => Array.from(found.groups, x => x.name);

test('在跑的先停：停下时它把旧设置写回来，最后留下的仍是文件里的', async () => {
  const {c, saved, heard, local} = browser({spiderEggKeepV1: {on: true, wish: true, keep: 5}, spiderTaskQueueV1: {on: true}}), order = [];
  // 一个慢半拍的功能：听到停就把自己记着的旧设置存回去；导入以后又存了一次
  let mine = {on: true, wish: true, keep: 5}, late = 0;
  heard.push(changes => { if (changes.spiderStopAllTasksAt) { order.push('停'); setTimeout(() => void local.set({spiderEggKeepV1: {...mine, on: false}}), 5); } if (changes.spiderEggKeepV1?.newValue?.keep === 9 && !late++) { order.push('写'); setTimeout(() => void local.set({spiderEggKeepV1: mine}), 4); } });
  vm.runInContext(read('settings-file.js'), c); const F = c.SpiderSettingsFile, found = file(F, {spiderEggKeepV1: {on: true, wish: true, keep: 9}}, ['spiderTaskQueueV1']);
  const done = await F.apply(send, found, names(found));
  assert.deepEqual(order, ['停', '写']); assert.equal(saved.spiderEggKeepV1.keep, 9); assert.equal(saved.spiderEggKeepV1.on, false); assert.equal(saved.spiderEggKeepV1.wish, false); assert.ok(!('spiderTaskQueueV1' in saved));
  assert.equal(done.fought, 1); assert.equal(done.stopped, true); assert.deepEqual(Array.from(done.rested), ['孵蛋托管和每天自动许愿', '战斗任务']);
});
test('只换外观和页面时，不去停正在跑的', async () => {
  const {c, saved} = browser({}); vm.runInContext(read('settings-file.js'), c);
  const F = c.SpiderSettingsFile, found = file(F, {spiderPcFilterEnabled: true}), done = await F.apply(send, found, names(found));
  assert.equal(done.stopped, false); assert.ok(!('spiderStopAllTasksAt' in saved)); assert.equal(saved.spiderPcFilterEnabled, true);
});
test('设置被整个删掉时，正在跑的也跟着停，不拿旧的写回去', async () => {
  const {c, saved, local} = browser({spiderBerryKeepV1: {on: true, keys: ['razz-berry'], keep: 5}}); c.SpiderMain = async () => null; c.SpiderLog = {note() {}};
  vm.runInContext(read('berry-keep.js'), c); await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(c.SpiderTaskHooks.berry.state().on, true); await local.remove('spiderBerryKeepV1'); assert.equal(c.SpiderTaskHooks.berry.state().on, false); assert.ok(!('spiderBerryKeepV1' in saved));
});
test('停下时关掉的都说出来，没勾选导入的也算；路闪手选的目标留着', async () => {
  const {c, saved, heard, local} = browser({spiderBerryKeepV1: {on: true}, spiderRoadPicksV1: {600: {id: 1}}});
  heard.push(changes => { if (changes.spiderStopAllTasksAt) { void local.set({spiderBerryKeepV1: {on: false}}); void local.remove('spiderRoadPicksV1'); } });
  vm.runInContext(read('settings-file.js'), c); const F = c.SpiderSettingsFile, found = file(F, {spiderPokeblockAutoSelect: true}, ['spiderBerryKeepV1']), wanted = names(found).filter(name => name === '培养和背包');
  const done = await F.apply(send, found, wanted);
  assert.deepEqual(Array.from(done.rested), ['树果保持']); assert.deepEqual(saved.spiderRoadPicksV1, {600: {id: 1}}); assert.equal(saved.spiderBerryKeepV1.on, false); assert.equal(saved.spiderPokeblockAutoSelect, true);
});
test('垫球的锁、目标 K、留着的球、吃什么果不导出；导入时也留着这个账号自己的，老文件里带的不认', async () => {
  const own = {k: 77, there: 78, pick: {key: 'zone:1:7'}, fit: ['raid'], eats: {raid: 2}}, {c, saved} = browser({spiderPadV1: {v: 2, method: 'direct', raid: true, ...own}}); vm.runInContext(read('settings-file.js'), c);
  const F = c.SpiderSettingsFile, {data} = await F.build(send); assert.deepEqual(JSON.parse(JSON.stringify(data.set.spiderPadV1)), {v: 2, method: 'direct', raid: true});
  const other = file(F, {spiderPadV1: {v: 2, method: 'pad', raid: false, k: 5, pick: {key: 'zone:9:7'}}}); await F.apply(send, other, names(other)); assert.deepEqual(saved.spiderPadV1, {v: 2, method: 'pad', raid: false, ...own});
  const plain = file(F, {}, ['spiderPadV1']); await F.apply(send, plain, names(plain)); assert.deepEqual(saved.spiderPadV1, {v: 2, ...own});
});
test('存过以后名字换了次序的，不当成被旧设置盖回去；带上「先打哪只」「宝石选什么」，内容不对的不收', async () => {
  const {c, saved, local} = browser({}), get = local.get; local.get = async keys => { const out = await get(keys), turn = v => Array.isArray(v) ? v.map(turn) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, turn(v[k])])) : v; return turn(out); };
  vm.runInContext(read('settings-file.js'), c); const F = c.SpiderSettingsFile, wrote = [], page = async (type, data) => data?.op === 'read' ? {trainer: null, items: {spiderTitanOrder: '[250,249]', spiderArceusGem: '"fire"'}} : data?.op === 'write' ? wrote.push(data.items) : null;
  const {data} = await F.build(page); assert.equal(data.set.spiderTitanOrder, '[250,249]'); assert.equal(data.set.spiderArceusGem, '"fire"');
  const found = F.read(JSON.stringify({...data, set: {...data.set, spiderBerryKeepV1: {on: false, keys: ['a'], keep: 5}}})), done = await F.apply(page, found, names(found)); assert.equal(done.fought, 0); assert.equal(wrote[0].spiderTitanOrder, '[250,249]'); assert.ok(saved.spiderBerryKeepV1);
  const bad = F.read(JSON.stringify({...data, set: {spiderTitanOrder: '{"a":1}', spiderArceusGem: '[1]'}})); assert.deepEqual(Array.from(bad.bad).sort(), ['spiderArceusGem', 'spiderTitanOrder']);
});
