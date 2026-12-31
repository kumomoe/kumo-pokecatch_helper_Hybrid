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
  assert.deepEqual(plain(clean()), {method: 'pad', keep: ['mega', 'raid', 'chroma', 'legend'], off: [], swaps: {}, warn: true, raid: false, goals: ['raid'], k: 0, pick: null, there: 0, fit: []});
  assert.deepEqual(plain(clean({method: 'x', keep: ['legend', 'legend', '乱'], off: [1, 'a'], swaps: {a: 'b', 5: 'c'}, warn: false, raid: true})), {method: 'pad', keep: ['legend'], off: ['a'], swaps: {5: 'c'}, warn: false, raid: true, goals: ['raid'], k: 0, pick: null, there: 0, fit: []});
});

/* ---------- 「垫球」页 ---------- */
const {table, goalK, fitOf, names, route, GOALS} = c.SpiderPadPlan;
const kinds = {raid: {p: .01, boost: 1}, mega: {p: .01}, arceus: {p: .01}, chroma: {p: .01}, legend: {p: legend, boost: 1}, roam: {p: .04, boost: 1}};

test('K 值表：每个号写明哪几类能中，吃着果才中的另外标', () => {
  const rows = plain(table([[101, .03], [105, .011], [110, .005], [120, .08], [130, .015]], {...kinds, legend: {p: legend, boost: 1.5}}));
  assert.deepEqual(rows.map(row => row.k), [101, 105, 110, 130]);
  assert.deepEqual(rows[1].types, ['legend', 'roam']); assert.equal(rows[2].types.length, 6);
  assert.deepEqual(rows[3], {k: 130, types: ['roam'], fruit: ['legend']});
  // 没点过、点的已经过了、点的那号这一类不中：都用最近的一号
  assert.equal(goalK(rows, 100, {goals: ['raid'], k: 0}), 110); assert.equal(goalK(rows, 100, {goals: ['legend'], k: 110}), 110);
  assert.equal(goalK(rows, 100, {goals: ['raid'], k: 105}), 110); assert.equal(goalK(rows, 110, {goals: ['raid'], k: 110}), 0);
});

test('垫到前一球就停，途中会抓到自己的那一球换别的代垫', () => {
  const pad = one('fast', 'legend', legend, 0), subs = [one('mega', 'mega', .01, 0), one('mid', 'legend', legend, 0)], lows = [[105, .011], [110, .005]];
  const at = n => plain(route({n, lows, pad, subs, k: 110}));
  assert.deepEqual(at(100), {breaks: [{k: 105, key: 'mega'}], balls: 9, kind: 'pad', key: 'fast', until: 104});
  assert.equal(at(104).kind, 'sub'); assert.equal(at(104).key, 'mega'); assert.equal(at(104).until, 105);
  assert.equal(at(105).until, 109); assert.equal(at(109).kind, 'there'); assert.equal(at(110).kind, 'past');
});

test('谁抛都会中的那一球，停在它前面；没有能代垫的也停', () => {
  const pad = one('fast', 'legend', legend, 0), lows = [[105, .005], [110, .005]];
  const far = plain(route({n: 100, lows, pad, subs: [one('mega', 'mega', .01, 0)], k: 110}));
  assert.equal(far.until, 104); assert.deepEqual(far.breaks, [{k: 105, key: ''}]);
  assert.equal(route({n: 104, lows, pad, subs: [], k: 110}).kind, 'stop'); assert.equal(route({n: 100, lows, pad: null, subs: [], k: 110}).kind, 'gone');
});

test('团闪快到保底时不会垫过头：保底那一球当作会中', () => {
  const raid = one('raid', 'raid', .01, 0, {sure: 3, boost: 1}), way = plain(route({n: 100, lows: [[110, .005]], pad: raid, subs: [one('mega', 'mega', .01, 0)], k: 110}));
  assert.equal(way.until, 102); assert.equal(way.breaks[0].k, 103); assert.equal(way.breaks[0].key, 'mega');
});

test('大师球可以留给几类：哪一类先会中就停在哪一球前面', () => {
  const rows = plain(table([[101, .03], [105, .011], [110, .005], [120, .013]], {...kinds, legend: {p: legend, boost: 1.5}}));
  assert.equal(goalK(rows, 100, {goals: ['raid', 'legend'], k: 0}), 105); assert.equal(goalK(rows, 100, {goals: ['raid', 'roam'], k: 0}), 101);
  assert.equal(goalK(rows, 100, {goals: [], k: 110}), 0);
  // 那一球只有真会中的才算留给它：105 团闪不会中
  assert.deepEqual(plain(fitOf(rows, 105, ['raid', 'legend'])), {types: ['legend'], fruit: false});
  assert.deepEqual(plain(fitOf(rows, 110, ['raid', 'legend'])).types, ['raid', 'legend']);
  // 要吃着果才中的：不自动选，自己点了就算
  assert.equal(goalK(rows, 110, {goals: ['legend'], k: 0}), 0); assert.equal(goalK(rows, 110, {goals: ['legend'], k: 120}), 120);
  assert.deepEqual(plain(fitOf(rows, 120, ['legend'])), {types: ['legend'], fruit: true}); assert.equal(names(['raid', 'mega']), '每日团闪、Mega 团');
});

test('设置：留给谁可以勾几类也可以都不勾，垫的只能选一只，早一版存的一类接得上', () => {
  const value = clean({goals: ['roam', 'raid', '乱'], k: 4956.7, pick: {key: 'zone:382:0', foe: 382, name: '盖欧卡'}});
  assert.deepEqual(plain(value.goals), ['raid', 'roam']); assert.equal(value.k, 4956); assert.equal(value.pick.key, 'zone:382:0');
  assert.deepEqual(plain(clean({goals: []}).goals), []); assert.deepEqual(plain(clean({goal: 'chroma'}).goals), ['chroma']);
  assert.equal(clean({pick: {key: 5}}).pick, null); assert.equal(Object.keys(GOALS).length, 6);
});
