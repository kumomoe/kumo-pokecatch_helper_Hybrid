'use strict';
// 垫球抓：会中的球给谁、用谁垫、垫到第几球
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', '蛛-pokecatch助手缝合版', name), 'utf8');
const c = {}; c.globalThis = c; vm.createContext(c); vm.runInContext(read('pad-plan.js'), c);
const {plan, clean, chance} = c.SpiderPadPlan;
const one = (key, type, p, ms, more) => ({key, type, name: key, foe: 1, p, ms, ...more});
// 第 i 球要多大的机会才中，没写的都不会中
const needs = (map, n = 60) => Array.from({length: n}, (_, i) => map[i + 1] ?? .9);
const legend = 3 / 255;
const world = () => [one('fast', 'legend', legend, 6000), one('mid', 'legend', legend, 9000), one('slow', 'legend', legend, 20000), one('mega', 'mega', .01, 30000), one('raid', 'raid', .01, 11000, {sure: 150, boost: 1})];
const plain = value => JSON.parse(JSON.stringify(value));

test('会中的球按次序留：Mega 先；普通的先抓慢的，最快的留到最后', () => {
  const view = plan({n: 100, need: needs({4: .005, 9: .0111, 20: .004, 30: .004, 40: .011}), targets: world()}, clean());
  assert.deepEqual(plain(view.hits.map(x => [x.i, x.k, x.key])), [[4, 104, 'mega'], [9, 109, 'slow'], [20, 120, 'raid'], [30, 130, 'mid'], [40, 140, 'fast']]);
  assert.equal(view.hits[1].only, 'legend'); assert.deepEqual(plain(view.hits[1].alts), ['fast', 'mid', 'slow']);
  assert.deepEqual(plain(view.now), {kind: 'pad', key: 'fast', until: 103}); assert.equal(view.fastest.key, 'fast');
  const next = plan({n: 103, need: needs({1: .005}), targets: world()}, clean());
  assert.deepEqual(plain(next.now), {kind: 'hit', key: 'mega', until: 104});
});
test('垫的那只自己会中的球要让开：换成这一球不会中的去垫', () => {
  // 第 1 球只有普通神兽会中，又没点亮普通神兽：用团闪或 Mega 垫过去，里面选快的
  const prefs = clean({keep: ['mega']});
  const view = plan({n: 0, need: needs({1: .011, 6: .003}), targets: world()}, prefs);
  assert.deepEqual(plain(view.now), {kind: 'pad', key: 'raid', until: 5}); assert.equal(view.hits[0].key, 'mega');
  // 谁抛都会中、又都不想要：让给最慢的，快的留着
  const all = plan({n: 0, need: needs({1: .001}), targets: world().filter(x => x.type === 'legend')}, clean({keep: ['mega']}));
  assert.deepEqual(plain(all.now), {kind: 'spare', key: 'slow', until: 1});
});
test('玩家指定、关掉的、打不过的、只能当目标的、还没量过快慢的', () => {
  const need = needs({5: .004, 12: .004}), at = (prefs, targets = world(), skip) => plan({n: 10, need, targets}, clean(prefs), skip);
  assert.equal(at({swaps: {15: 'fast'}}).hits[0].key, 'fast'); assert.equal(at({swaps: {15: 'fast'}}).hits[0].swapped, true);
  assert.equal(at({off: ['fast']}).now.key, 'mid'); assert.equal(at({off: ['fast']}).fastest.key, 'mid');
  assert.equal(at({}, world(), ['fast']).now.key, 'mid'); assert.equal(at({}, world(), ['mega']).hits[0].key, 'raid');
  const roam = plan({n: 0, need: needs({3: .03}), targets: [...world(), one('roam', 'roam', .04, 0, {pad: false})]}, clean({keep: ['roam']}));
  assert.equal(roam.hits[0].key, 'roam'); assert.ok(!roam.pads.some(x => x.key === 'roam')); assert.equal(roam.now.key, 'fast');
  const fresh = [...world(), one('new', 'legend', legend, 0)];
  assert.deepEqual(plain(plan({n: 0, need: needs({20: .004}), targets: fresh}, clean()).now), {kind: 'pad', key: 'new', until: 2, probe: true});
  assert.equal(plan({n: 0, need: needs({4: .004}), targets: fresh}, clean()).now.key, 'fast');
  assert.equal(plan({n: 0, need: needs({}), targets: []}, clean()).now, null);
});
test('蔓莓果和保底会让机会变大，垫球时要算进去；团闪到保底那球必中', () => {
  const berry = plan({n: 0, need: needs({3: .014, 9: .004}), targets: [one('fast', 'legend', legend, 6000, {boost: 1.5}), one('mega', 'mega', .01, 9000)]}, clean());
  assert.equal(berry.now.until, 2);
  const pity = {p: legend, tries: 260, from: 250, step: .001};
  assert.ok(Math.abs(chance(pity, 1) - (legend + .011)) < 1e-9); assert.ok(Math.abs(chance(pity, 5) - (legend + .015)) < 1e-9);
  assert.equal(chance({p: .01, sure: 3}, 2), .01); assert.equal(chance({p: .01, sure: 3}, 3), 1);
});
test('坏掉的设置读成默认的', () => {
  assert.deepEqual(plain(clean()), {method: 'pad', keep: ['mega', 'raid', 'chroma', 'legend'], off: [], swaps: {}, warn: true, raid: false});
  assert.deepEqual(plain(clean({method: 'x', keep: ['legend', 'legend', '乱'], off: [1, 'a'], swaps: {a: 'b', 5: 'c'}, warn: false, raid: true})), {method: 'pad', keep: ['legend'], off: ['a'], swaps: {5: 'c'}, warn: false, raid: true});
});
