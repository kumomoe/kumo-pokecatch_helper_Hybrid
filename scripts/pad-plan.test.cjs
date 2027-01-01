'use strict';
// 垫球：K 值表、垫到第几球停、几只一起抓怎么排最快
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const c = {}; c.globalThis = c; vm.createContext(c);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '蛛-pokecatch助手缝合版', 'pad-plan.js'), 'utf8'), c);
const {clean, chance, risk, table, goalK, fitOf, names, route, best, GOALS} = c.SpiderPadPlan;
const plain = value => JSON.parse(JSON.stringify(value));
const legend = 3 / 255, SELF = 240000;
const one = (key, type, p, secs, more) => ({key, type, name: key, foe: 1, p, secs, cost: secs / 1000, ...['raid', 'legend', 'roam'].includes(type) ? {boost: 1} : {}, ...more});
const roam = (key, more) => one(key, 'roam', .04, 0, {pad: false, ...more});
const kinds = {raid: {p: .01, fruit: 1}, mega: {p: .01}, arceus: {p: .01}, chroma: {p: .01}, legend: {p: legend, fruit: 1}, roam: {p: .04, fruit: 1}};
const order = result => plain(result.hits.map(hit => [hit.key, hit.k]));

test('K 值表：每个号写明哪几类能中，要吃果才中的另外标', () => {
  const rows = plain(table([[101, .03], [105, .011], [110, .005], [120, .08], [130, .015]], {...kinds, legend: {p: legend, fruit: 1.5}}));
  assert.deepEqual(rows.map(row => row.k), [101, 105, 110, 130]);
  assert.deepEqual(rows[1].types, ['legend', 'roam']); assert.equal(rows[2].types.length, 6);
  assert.deepEqual([rows[3].types, rows[3].fruit], [['roam'], ['legend']]);
  // 没点过、点的已经过了、点的那号这一类不中：都用最近的一号
  assert.equal(goalK(rows, 100, {goals: ['raid'], k: 0}), 110); assert.equal(goalK(rows, 100, {goals: ['legend'], k: 110}), 110);
  assert.equal(goalK(rows, 100, {goals: ['raid'], k: 105}), 110); assert.equal(goalK(rows, 110, {goals: ['raid'], k: 110}), 0);
});
test('大师球可以留给几类；自动吃果开着时，要吃果的那一球也算数', () => {
  const rows = plain(table([[101, .03], [105, .011], [110, .005], [120, .013]], {...kinds, legend: {p: legend, fruit: 1.5}}));
  assert.equal(goalK(rows, 100, {goals: ['raid', 'legend'], k: 0}), 105); assert.equal(goalK(rows, 100, {goals: ['raid', 'roam'], k: 0}), 101); assert.equal(goalK(rows, 100, {goals: [], k: 110}), 0);
  // 那一球只有真会中的才算留给它：105 团闪不会中
  assert.deepEqual(plain(fitOf(rows, 105, ['raid', 'legend'], true)), {types: ['legend'], fruit: []});
  assert.equal(goalK(rows, 110, {goals: ['legend'], k: 0, eat: false}), 0); assert.equal(goalK(rows, 110, {goals: ['legend'], k: 120, eat: false}), 120); assert.equal(goalK(rows, 110, {goals: ['legend'], k: 0, eat: true}), 120);
  assert.deepEqual(plain(fitOf(rows, 120, ['legend', 'roam'], true)), {types: ['legend', 'roam'], fruit: ['legend']}); assert.deepEqual(plain(fitOf(rows, 120, ['legend', 'roam'], false)), {types: ['roam'], fruit: []});
  assert.equal(names(['raid', 'mega']), '每日团闪、Mega 团');
});
test('垫到前一球就停，途中会抓到自己的那一球换别的代垫', () => {
  const pad = one('fast', 'legend', legend, 1), subs = [one('mega', 'mega', .01, 1), one('mid', 'legend', legend, 1)], lows = [[105, .011], [110, .005]];
  const at = n => plain(route({n, lows, pad, subs, k: 110}));
  assert.deepEqual(at(100), {breaks: [{k: 105, key: 'mega'}], balls: 9, led: [], time: 9, kind: 'pad', key: 'fast', until: 104});
  assert.equal(at(104).kind, 'sub'); assert.equal(at(104).key, 'mega'); assert.equal(at(105).until, 109); assert.equal(at(109).kind, 'there'); assert.equal(at(110).kind, 'past');
  const far = plain(route({n: 100, lows: [[105, .005], [110, .005]], pad, subs, k: 110}));
  assert.equal(far.until, 104); assert.deepEqual(far.breaks, [{k: 105, key: ''}]);
  assert.equal(route({n: 104, lows: [[105, .005]], pad, subs: [], k: 110}).kind, 'stop'); assert.equal(route({n: 100, lows, pad: null, subs: [], k: 110}).kind, 'gone');
});
test('团闪快到保底时不会垫过头：保底那一球当作会中', () => {
  const raid = one('raid', 'raid', .01, 1, {sure: 3}), way = plain(route({n: 100, lows: [[110, .005]], pad: raid, subs: [one('mega', 'mega', .01, 1)], k: 110}));
  assert.equal(way.until, 102); assert.equal(way.breaks[0].k, 103); assert.equal(chance(raid, 3), 1);
});

test('优先用团闪垫：会抓到团闪的球换锁着的，快到保底也换；一共多久按各自的时间加', () => {
  const lead = one('团闪', 'raid', .01, 20000, {sure: 6}), pad = one('锁着', 'legend', legend, 40000), sub = one('替', 'mega', .005, 60000), at = n => plain(route({n, lows: [[103, .009], [120, .005]], pad, leads: [{...lead, sure: 6 - (n - 100)}], subs: [sub], k: 120}));
  const way = at(100); assert.deepEqual([way.key, way.until, way.kind], ['团闪', 102, 'pad']);
  // 103 球团闪和锁着的都会中，换第三只；第 6 次对团闪抛必中，之前就换锁着的
  assert.deepEqual(way.breaks, [{k: 103, key: '替'}]); assert.deepEqual(way.led, [{key: '团闪', balls: 5}]); assert.equal(way.time, 5 * 20000 + 60000 + 13 * 40000);
  const only = plain(route({n: 100, lows: [[105, .011], [110, .005]], pad, leads: [{...lead, sure: 90}], subs: [], k: 110})); assert.deepEqual(only.led, [{key: '团闪', balls: 9}]); assert.deepEqual(only.breaks, []);
  const turn = plain(route({n: 104, lows: [[105, .009], [110, .005]], pad: one('锁着', 'legend', .001, 40000), leads: [{...lead, sure: 90}], subs: [], k: 110})); assert.deepEqual([turn.key, turn.until, turn.kind], ['锁着', 105, 'pad']);
});
test('只有游走能中的那一球先给游走，什么都能中的留给别的', () => {
  // 玩家举的例子：第 100 球只能抓游走，第 200 球什么都能中
  const targets = [one('鸟', 'legend', legend, 60000), roam('雷公'), one('垫', 'legend', legend, 40000)], lows = [[100, .03], [200, .005]];
  const result = best({n: 0, lows, targets, wanted: new Set(['鸟', '雷公'])});
  assert.deepEqual(order(result), [['雷公', 100], ['鸟', 200]]);
  assert.deepEqual(plain(result.now), {kind: 'pad', key: '垫', until: 99, next: '雷公'});
  assert.equal(result.total, 99 * 40000 + SELF + 99 * 40000 + 60000);
  assert.equal(best({n: 99, lows, targets, wanted: new Set(['鸟', '雷公'])}).now.kind, 'hit');
});
test('机会一样的先抓慢的，最快的留到最后接着垫；没勾选的只拿来垫，绝不去抓', () => {
  const targets = [one('快', 'chroma', .01, 30000), one('中', 'chroma', .01, 50000), one('慢', 'mega', .01, 90000)], lows = [[50, .005], [100, .005], [150, .005]];
  assert.deepEqual(order(best({n: 0, lows, targets, wanted: new Set(['快', '中', '慢'])})), [['慢', 50], ['中', 100], ['快', 150]]);
  const some = best({n: 0, lows: [[10, .011], ...lows], targets: [...targets, one('更快', 'legend', legend, 20000)], wanted: new Set(['中'])});
  assert.deepEqual(order(some), [['中', 50]]); assert.deepEqual(plain(some.now), {kind: 'pad', key: '更快', until: 9, next: '中'});
  // 第 10 球会抓到没勾的那只，换一只不会中的代垫
  const swap = best({n: 9, lows: [[10, .011], ...lows], targets: [...targets, one('更快', 'legend', legend, 20000)], wanted: new Set(['中'])});
  assert.deepEqual(plain(swap.now), {kind: 'pad', key: '快', until: 49, next: '中'});
});
test('自动吃果：早一点会中的那球吃上果子去抓；关着就不算', () => {
  const targets = [one('鸟', 'legend', legend, 60000), one('垫', 'mega', .01, 40000)], lows = [[30, .014], [80, .005]], input = {n: 0, lows, targets, wanted: new Set(['鸟'])};
  const ate = best({...input, fruit: 1.5}); assert.deepEqual(order(ate), [['鸟', 30]]); assert.ok(ate.hits[0].fruit > 1 && ate.hits[0].fruit < 1.25);
  assert.deepEqual(order(best(input)), [['鸟', 80]]); assert.equal(best(input).hits[0].fruit, 0);
});
test('随机局面和把所有次序都试一遍的结果一样短', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, P = {mega: .01, chroma: .01, raid: .01, legend, roam: .04};
  for (let turn = 0; turn < 600; turn++) {
    const targets = Array.from({length: 4 + Math.floor(rnd() * 4)}, (_, i) => { const type = Object.keys(P)[Math.floor(rnd() * 5)]; return type === 'roam' ? roam('t' + i) : one('t' + i, type, P[type], rnd() < .1 ? 0 : 20000 + Math.floor(rnd() * 90000)); });
    const wanted = new Set(targets.filter(() => rnd() < .6).slice(0, 4).map(x => x.key)), fruit = [1, 1.25, 1.5][Math.floor(rnd() * 3)], lows = [];
    for (let i = 0, k = 0; i < 9; i++) lows.push([k += 1 + Math.floor(rnd() * 40), [.004, .008, .0108, .0135, .017, .03][Math.floor(rnd() * 6)]]);
    if (!wanted.size) continue;
    const reach = x => chance(x) * (x.boost ? Math.max(x.boost, fruit) : 1), pads = targets.filter(x => x.pad !== false && x.secs > 0);
    let shortest = Infinity;
    (function go(i, at, caught, time) {
      if (caught.size === wanted.size) { shortest = Math.min(shortest, time); return; }
      if (i === lows.length) return;
      const [k, low] = lows[i], free = pads.filter(x => !caught.has(x.key)), base = time + (k - at - 1) * (free.length ? Math.min(...free.map(x => x.secs)) : SELF), can = targets.filter(x => wanted.has(x.key) && !caught.has(x.key) && low < reach(x)), safe = free.filter(x => low >= risk(x));
      for (const x of can) go(i + 1, k, new Set([...caught, x.key]), base + (x.secs || SELF));
      if (safe.length || !can.length) go(i + 1, k, caught, base + (safe.length ? Math.min(...safe.map(x => x.secs)) : SELF));
    })(0, 0, new Set(), 0);
    if (shortest < Infinity) assert.ok(Math.abs(best({n: 0, lows, targets, wanted, fruit}).total - shortest) < 1, '第 ' + turn + ' 局');
  }
});

test('坏掉的设置读成默认的；早一版存的一类接得上；开关默认开', () => {
  const base = {method: 'pad', v: 2, raid: null, goals: ['raid'], k: 0, pick: null, keep: false, swap: true, there: 0, fit: [], only: {}, eats: {}, ding: true, eat: true, arceus: false, lend: true, sweepLend: true, lendSet: false, noRoam: true};
  const sort = value => Object.fromEntries(Object.entries(plain(value)).sort()); assert.deepEqual(sort(clean()), sort(base)); assert.deepEqual(sort(clean({method: 'x', goals: '乱', eats: {乱: 2, raid: 9}, pick: {key: 5}})), sort(base));
  const value = clean({method: 'direct', goals: ['roam', 'raid', '乱'], k: 4956.7, pick: {key: 'zone:382:0', foe: 382, name: '盖欧卡'}, eats: {raid: 1.2}, ding: false, eat: false});
  assert.deepEqual(plain(value.goals), ['raid', 'roam']); assert.equal(value.k, 4956); assert.equal(value.pick.key, 'zone:382:0'); assert.equal(value.eats.raid, 1.2); assert.equal(value.ding, false); assert.equal(value.eat, false); assert.equal(value.method, 'direct');
  assert.deepEqual(plain(clean({goals: []}).goals), []); assert.deepEqual(plain(clean({goal: 'chroma'}).goals), ['chroma']); assert.equal(Object.keys(GOALS).length, 6);
});
test('团闪借助战：垫球页和一键扫荡各管各的', () => {
  assert.deepEqual([clean({lend: false}).lend, clean({lend: false}).sweepLend], [false, true]); assert.deepEqual([clean({sweepLend: false}).lend, clean({sweepLend: false}).sweepLend], [true, false]);
});
test('团闪和自动换默认开；没动过时，锁了一只来垫，一键日常才把团闪留着', () => {
  const {raidFirst, raidKept} = c.SpiderPadPlan, pick = {key: 'zone:382:0', foe: 382, name: '盖欧卡'}, look = value => { const now = clean(value); return [raidFirst(now), raidKept(now), now.swap]; };
  assert.deepEqual(look(), [true, false, true]); assert.deepEqual(look({v: 2, pick}), [true, true, true]);
  // 自己动过开关的，两边都照他选的
  assert.deepEqual(look({v: 2, raid: false, pick, swap: false}), [false, false, false]); assert.deepEqual(look({v: 2, raid: true}), [true, true, true]);
});
test('早一版存的：团闪开着的照旧开；已经锁着一只的，自动换不会被悄悄打开；读一次再存不会变', () => {
  const pick = {key: 'zone:382:0', foe: 382, name: '盖欧卡'}, look = value => { const now = clean(value), again = clean(plain(now)); assert.deepEqual(plain(again), plain(now)); return [now.raid, now.swap]; };
  assert.deepEqual(look({raid: true, swap: false}), [true, true]); assert.deepEqual(look({raid: false, swap: false}), [null, true]);
  assert.deepEqual(look({raid: false, swap: false, pick}), [null, false]); assert.deepEqual(look({raid: false, pick}), [null, false]); assert.deepEqual(look({swap: true, pick}), [null, true]);
});
test('用阿尔宙斯垫：会抓到它的那一球换别的代垫；错过就赶不上下一次的，让它抓到', () => {
  const {lastChance, risk} = c.SpiderPadPlan, HOUR = 3600000, god = one('阿尔宙斯', 'arceus', .01, 36000, {end: 24 * HOUR}), pad = one('锁着', 'legend', .001, 60000), lows = [[105, .009], [400, .008], [420, .02]];
  // 第 400 球还赶得上：约 3.6 小时
  assert.equal(lastChance(god, {n: 100, lows, now: 0}), false); assert.equal(lastChance(god, {n: 100, lows, now: 20 * HOUR}), true);
  assert.equal(lastChance(god, {n: 100, lows: [[105, .009]], now: 0}), true); assert.equal(lastChance({...god, end: 0}, {n: 100, lows, now: 0}), true);
  const way = leads => plain(route({n: 100, lows, pad, leads, subs: [], k: 110}));
  assert.deepEqual(way([god]).breaks, []); assert.equal(way([god]).until, 104); assert.equal(plain(route({n: 104, lows, pad, leads: [god], subs: [], k: 110})).key, '锁着');
  assert.equal(risk({...god, take: true}), 0); assert.equal(way([{...god, take: true}]).until, 109);
  // 扫荡：快的先垫，标了一定要用的团闪仍排在前
  const raid = one('团闪', 'raid', .01, 50000, {first: true}), hit = one('要抓', 'legend', legend, 90000), go = targets => plain(best({n: 100, lows: [[200, .005]], targets, wanted: new Set(['要抓'])})).now.key;
  assert.equal(go([god, raid, hit]), '团闪'); assert.equal(go([{...god, first: true}, raid, hit]), '阿尔宙斯'); assert.equal(go([god, pad, hit]), '阿尔宙斯');
});
test('K 值表收起只有游走会中的行：别的也会中的照列；目标里选了游走、或者自己点中的那一行照列', () => {
  const {shown} = c.SpiderPadPlan, rows = [{k: 1, types: ['roam'], fruit: []}, {k: 2, types: [], fruit: ['roam']}, {k: 3, types: ['roam'], fruit: ['legend']}, {k: 4, types: ['raid', 'roam'], fruit: []}], ks = (prefs, k) => shown(rows, clean(prefs), k).map(row => row.k);
  assert.deepEqual(ks({}), [3, 4]); assert.deepEqual(ks({noRoam: false}), [1, 2, 3, 4]); assert.deepEqual(ks({goals: ['roam']}), [1, 2, 3, 4]); assert.deepEqual(ks({}, 1), [1, 3, 4]);
});
