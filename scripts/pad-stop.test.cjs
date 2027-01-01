'use strict';
// 停在必中的前一球：换谁垫、改吃果、路上碰到谁都不能把这一球用掉；表里写的必中要说清是哪一只；扫荡不在了就不再当成正在垫球
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const DIR = path.join(__dirname, '..', '蛛-pokecatch助手缝合版'), read = name => fs.readFileSync(path.join(DIR, name), 'utf8').replace(/\r\n/g, '\n'), LEGEND = 3 / 255;
const plain = value => JSON.parse(JSON.stringify(value));

/* ---------- 游戏侧 ---------- */
function game({n = 99, local = {}, hidden = false, mega = null} = {}) {
  const ops = {}, ticks = [], told = [], left = [];
  const S = {trainer: {id: 1, since: 2}, mons: [], dex: {}, elite: mega ? {[mega.id]: {mc: {tries: mega.tries}}} : {}, bossN: n, lastTick: Date.now(), buffs: {}, adv: {}, legTries: {}};
  const state = {event: null, zone: null, capture: {on: true}, battle: null, paused: false}, room = {has: true}, kin = new Set();
  const ns = {Game: {S, DEX: {20: {name: '拉达'}, 243: {name: '雷公'}, 460: {name: '暴雪王'}}, time: () => Date.now(), save() {}, hasRoom: () => room.has, isDup: () => false, overRoom: () => false, ownsHere: id => id === 460, fitsFamily: foe => kin.has(foe.id), fixedRoll: () => .9, buffMult: () => 1, itemCount: () => 0},
    Adventure: {state, leaveZone() { left.push(S.bossN); state.zone = null; }, leaveEvent() { left.push(S.bossN); state.event = null; }}, TabLock: {mine: () => true}, CatchUp: {},
    CONFIG: {ELITE: {CHROMA: {CATCH: .01}}, LEGENDARY_CAPTURE_RATE: 3, MEGA_RAID: {PITY: {FROM: 250, STEP: .001}}, LEGEND_PITY: {FROM: 250, STEP: .001}, RAID: {CATCH: .01, PITY: 150}, WORLDBOSS: {CATCH: .01}, ROAMING: {CATCH: .04}, BUFF_BERRIES: {}},
    LegendZones: {LIST: [], ZONES: [], ROAM_ZONES: [], get: id => ({id}), state: () => 'done', eliteFoe: () => 0},
    MegaRaid: mega && {on: () => true, unlocked: () => true, closed: () => false, bosses: () => [mega.id], why: () => '', nextStep: () => 7, odds: () => .01 + Math.max(0, mega.tries - 249) * .001}};
  const doc = Object.assign(new EventTarget(), {hidden});
  const c = {console, Date, CustomEvent, document: doc, setInterval: fn => ticks.push(fn), setTimeout, localStorage: {getItem: k => local[k] ?? null, setItem: (k, v) => { local[k] = String(v); }, removeItem: k => { delete local[k]; }}};
  c.window = c; c.SpiderMainOps = {add: list => Object.assign(ops, list), ready: () => ns, blocked: () => ''}; vm.createContext(c);
  doc.addEventListener('spider-pad-parked', event => told.push(JSON.parse(event.detail)));
  vm.runInContext(read('pad-main.js'), c);
  return {S, state, told, left, kin, local, room, tick: () => ticks.forEach(fn => fn()), call: (op, options = {}) => plain(ops[op](options, ns)), doc,
    meet: (id, more = {}) => { state.paused = false; state.battle = {kind: 'wild', enemies: [{id, uid: 'f' + Math.random()}], ...more}; ticks.forEach(fn => fn()); return state.paused; }};
}
test('停在必中的前一球：路上碰到游走神兽也停；本来就留给它的不停；电脑满了抛不了球，也不停', () => {
  const w = game(); w.call('pad-park', {k: 100, types: ['raid']});
  assert.equal(w.meet(20), false); assert.equal(w.meet(243, {roam: 243}), true); assert.deepEqual(w.told.at(-1), {name: '雷公', foe: 243, shiny: false, k: 100});
  w.state.battle = null; w.state.paused = false; w.room.has = false; assert.equal(w.meet(243, {roam: 243}), false); w.room.has = true;
  w.call('pad-park', {k: 100, types: ['roam']}); assert.equal(w.meet(243, {roam: 243}), false);
  w.call('pad-park', {k: 0}); assert.equal(w.meet(243, {roam: 243}), false);
});
test('停住以后：自己已经有一只、同家族还有空位的定点，游戏照样抛球，也要停', () => {
  const w = game(); w.state.capture.target = 'new'; w.call('pad-park', {k: 100, types: ['raid']});
  assert.equal(w.meet(460, {kind: 'static'}), false); w.kin.add(460); assert.equal(w.meet(460, {kind: 'static'}), true);
});
test('切走页面：Mega 团、神兽先退出来；开着「最小化保持在线」的留着接着打', () => {
  const run = local => { const w = game({n: 90, local}); w.state.zone = {id: 150, chroma: 1}; w.call('pad-guard', {key: w.call('pad-here').here, until: 99, ms: 1000, steps: 40}); w.doc.hidden = true; w.doc.dispatchEvent(new Event('visibilitychange')); w.tick(); return [w.left.length, w.call('pad-here').hidden]; };
  assert.deepEqual(run({}), [1, true]); assert.deepEqual(run({spiderKeepVisible: '1'}), [0, false]);
});
test('Mega 团抛满 250 球后机会会涨：从最开始的机会算起，带上已经抛的球数', () => {
  const one = game({mega: {id: 150, tries: 300}}).call('pad-state').targets.find(x => x.type === 'mega');
  assert.equal(one.p, .01); assert.equal(one.tries, 300);
  const c = {}; c.window = c.globalThis = c; vm.createContext(c); vm.runInContext(read('pad-plan.js'), c);
  // 第 301 球：游戏算 1% + 51 × 0.1%
  assert.ok(Math.abs(c.SpiderPadPlan.chance(one, 1) - .061) < 1e-9); assert.ok(Math.abs(c.SpiderPadPlan.chance(one, 10) - .07) < 1e-9);
});

/* ---------- 插件侧 ---------- */
function world(prefs = {}, {rows = {}, targets = [], lows = [[110, .005], [120, .03]], n = 100} = {}) {
  const saved = {spiderPadV1: {v: 2, raid: false, swap: false, ...prefs}, spiderPadPaceV1: {account: 'a', at: 1, rows}}, calls = [], ticks = [], game = {n, targets}, flag = {sweep: false};
  const c = {console, setTimeout: (fn, ms) => ms > 5000 ? 0 : setTimeout(fn, ms), clearTimeout, setInterval: fn => ticks.push(fn), Date, CustomEvent, location: {origin: ''}, localStorage: {getItem: () => null, setItem() {}, removeItem() {}}, AudioContext: class { constructor() { throw Error('没有声音'); } },
    document: Object.assign(new EventTarget(), {hidden: false, body: null, getElementById: () => null, createElement: () => ({style: {}, setAttribute() {}, remove() {}})}), SpiderSave: {read: () => ({bossN: game.n})}, SpiderSweepRunning: () => flag.sweep,
    chrome: {storage: {local: {get: async () => saved, set: async value => { Object.assign(saved, value); }}, onChanged: {addListener() {}}}},
    SpiderMain: async (op, options = {}) => { calls.push([op, plain(options)]); if (op === 'pad-solo') return {account: 'a', n: game.n, lows, kinds: Object.fromEntries(['raid', 'mega', 'arceus', 'chroma', 'legend', 'roam'].map(type => [type, {p: type === 'legend' ? LEGEND : type === 'roam' ? .04 : .01}])), boost: 1, fruits: [], why: {}, gone: false, now: Date.now(), targets: game.targets, here: '', guard: null, capture: true, room: true, stop: ''}; return {ok: true}; }};
  c.globalThis = c.window = c; vm.createContext(c);
  for (const file of ['pad-plan.js', 'pad-tasks.js']) vm.runInContext(read(file), c);
  return {c, calls, saved, game, flag, tick: () => ticks.forEach(fn => fn()), ask: (op, more = {}) => c.SpiderPad.handle({op, ...more}).then(value => value && plain(value))};
}
const boss = (id, type, more) => ({key: type === 'raid' ? 'raid:' + id : 'zone:' + id + ':' + ({legend: 0, chroma: 6}[type]), type, zone: type === 'raid' ? 0 : id, foe: id, name: '第' + id, shiny: type !== 'legend', p: type === 'legend' ? LEGEND : .01, tries: 0, ...more});
test('普通神兽那一类只有抛得多的那只会中：表里写出是哪只，停着时只放它进去', async () => {
  const w = world({goals: ['legend']}, {targets: [boss(1, 'legend', {tries: 300, from: 250, step: .001}), boss(2, 'legend')]}), view = await w.ask('solo');
  assert.deepEqual(view.rows.find(row => row.k === 110).who, undefined); assert.deepEqual(view.rows.find(row => row.k === 120).who, {legend: [{key: 'zone:1:0', name: '第1'}]});
  await w.ask('set', {patch: {k: 120}}); const at = await w.ask('solo'); assert.equal(at.k, 120); assert.equal(at.fit.text, '普通神兽里的第1');
  w.game.n = 119; await w.ask('arrive', {text: '到了', k: 120, fit: at.fit.types, who: at.fit.who, eats: {}});
  assert.equal(w.c.SpiderPad.denies('zone:1:0'), ''); assert.match(w.c.SpiderPad.denies('zone:2:0'), /只有您抛得多的那只会中/);
});
test('锁着来垫的那只抛得再多，也不让表里多出它自己才会中的球', async () => {
  const w = world({goals: ['legend'], pick: {key: 'zone:1:0', foe: 1, name: '第1'}}, {targets: [boss(1, 'legend', {tries: 300, from: 250, step: .001}), boss(2, 'legend')]});
  assert.deepEqual((await w.ask('solo')).rows.map(row => row.k), [110]);
});
test('大师球留给团闪、又拿团闪来垫：保底那一球列进表里；没拿它垫就不列', async () => {
  const raid = boss(3, 'raid', {sure: 6}), rows = {'raid:3': {foe: 3, cost: 20, lent: true, friends: 4}}, on = await world({goals: ['raid'], raid: true, lendSet: true}, {targets: [raid], rows}).ask('solo');
  const row = on.rows.find(x => x.k === 106); assert.equal(row.sure, true); assert.deepEqual(row.types, ['raid']); assert.equal(on.k, 106); assert.match(on.fit.text, /到保底了/);
  const off = await world({goals: ['raid'], raid: false, lendSet: true}, {targets: [raid], rows}).ask('solo'); assert.ok(!off.rows.some(x => x.k === 106));
});
test('停着时改吃不吃果：停着的那一球还在，路上照样拦', async () => {
  const w = world({goals: ['raid'], there: 101, fit: ['raid'], eats: {raid: 1.2}}); await w.ask('read'); w.calls.length = 0;
  await w.ask('set', {patch: {eat: false}}); assert.deepEqual(w.calls.find(([op]) => op === 'pad-park')[1], {k: 101, eats: {}, types: ['raid']});
  const page = read('pad-page.js'); assert.ok(!/swap: false \}, there: 0/.test(page), '换一只来垫不能把停着的那一球放掉');
});
test('小弹窗关了、中途断了：几秒后不再当成正在垫球，别的任务照常打', async () => {
  const w = world({goals: ['raid']}); await w.ask('solo-on', {k: 110}); assert.match(w.c.SpiderPad.holds('titan', {zone: 9, tier: 0}), /正在垫球/);
  w.flag.sweep = true; for (let i = 0; i < 9; i++) w.tick(); assert.match(w.c.SpiderPad.holds('titan', {zone: 9, tier: 0}), /正在垫球/);
  w.flag.sweep = false; for (let i = 0; i < 6; i++) w.tick(); assert.equal(w.c.SpiderPad.holds('titan', {zone: 9, tier: 0}), '');
});
test('代垫的不选打不过的、已经跳过的', async () => {
  const rows = {'zone:1:6': {foe: 1, cost: 10}, 'zone:2:6': {foe: 2, cost: 20, lost: .9}, 'zone:4:0': {foe: 4, cost: 30}}, targets = [boss(1, 'chroma'), boss(2, 'chroma', {p: .004}), boss(4, 'legend', {p: .004})];
  const w = world({goals: ['legend'], k: 120, pick: {key: 'zone:1:6', foe: 1, name: '第1'}}, {rows, targets, lows: [[110, .005], [120, .003]]}), view = await w.ask('solo');
  assert.deepEqual(view.way.breaks, [{k: 110, key: 'zone:4:0'}]); assert.deepEqual((await w.ask('solo', {skip: ['zone:4:0']})).way.breaks, [{k: 110, key: ''}]);
});
test('好几只都抛得机会涨了：差不多的合在一起算，很快就排出来', () => {
  const c = {}; c.window = c.globalThis = c; vm.createContext(c); vm.runInContext(read('pad-plan.js'), c);
  const targets = Array.from({length: 24}, (_, i) => boss(i + 1, 'legend', {tries: 260 + i * 7, from: 250, step: .001, secs: 60 + i})), lows = Array.from({length: 60}, (_, i) => [110 + i * 20, .004 + i % 7 * .012]), at = Date.now();
  const out = c.SpiderPadPlan.best({n: 100, lows, targets, wanted: new Set(targets.map(one => one.key))});
  assert.ok(Date.now() - at < 1500, '用了 ' + (Date.now() - at) + ' 毫秒'); assert.ok(out.hits.length >= 20);
  for (const hit of out.hits) { const one = targets.find(x => x.key === hit.key), low = lows.find(([k]) => k === hit.k)[1]; assert.ok(low < c.SpiderPadPlan.chance(one), '排给它的球它真的会中'); }
});
