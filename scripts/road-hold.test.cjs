'use strict';
// 路闪的「等时段」：早几场去联盟，时段真的开始了才离开，到点后先打掉多出来的场次
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const DIR = path.join(__dirname, '..', '蛛-pokecatch助手缝合版');
const src = name => fs.readFileSync(path.join(DIR, name), 'utf8');
const K = 1000, HOUR = 3600000;

// 每场估 12 秒；from 之后才遇得到
function game({left, from, patch = [4, 6], league = false, now = Date.now()}) {
  const saved = {spiderRoadPlanV1: {hold: true, fallback: 'skip', far: 'none'}, spiderRoadPicksV1: null}, calls = [];
  const live = {account: 'a', wildN: K - left, now, stock: {}, buffMinutes: 60, league, chapter: 9, busy: null, met: null};
  const row = wait => ({id: 7, name: '杰尼龟', p: 1, pf: 1, fam: 7, chapter: '章', route: '路', berryKeys: [], capture: {status: 'success'}, patch, startAt: patch[0] + 1, wait, from: wait ? from : now, until: from + HOUR, late: false});
  const c = {console, Date, Math, setTimeout, clearTimeout, document: {hidden: false, getElementById: () => null, body: null, addEventListener() {}}, SpiderWish: {KEYS: {road: 'w'}, clean: () => [], label: () => '', match: () => false, TIER_RANK: {}},
    SpiderRoadEnabled: () => true, chrome: {storage: {local: {get: async () => saved, set: async x => Object.assign(saved, x), remove: async () => {}}, onChanged: {addListener() {}}}, runtime: {getManifest: () => ({version_name: 't'})}},
    PCTLive: {now: live, pace: 12000, revision: 'r', grindBook: {scope: '', stats: {}}, places: {}, timeKey: at => Math.floor(at / HOUR * 2), refresh: async () => live, points: async () => [{k: K, at: now + left * 12000, starf: ''}],
      async info(entry, {full, atNow} = {}) { const at = atNow ? now : now + left * 12000; return {rows: at >= from ? [row(false)] : full ? [row(true)] : [], far: false}; },
      async call(cmd, data) { calls.push([cmd, data]); return cmd === 'steer' ? c.steer || {state: 'stay', left} : cmd === 'grounds' ? [{ch: 0, firstThree: true, name: '灰'}, {ch: 5, name: '丁'}] : cmd === 'caught' ? {recent: []} : {state: 'entered', place: '联盟', wildN: live.wildN}; }}};
  c.window = c.globalThis = c; vm.createContext(c);
  for (const name of ['plan.js', 'auto.js']) vm.runInContext(src('road-shiny/tracking/' + name), c, {filename: name});
  return {c, calls, live, async plan() { await c.PCTPlan.ready; await c.PCTPlan.update(false, true); await c.PCTPlan.pick(K, {id: 7, name: '杰尼龟'}); return (await c.PCTPlan.update(false, true))[0]; }};
}

test('早三场去联盟：草丛够长就停在还能直接进草丛的地方', () => {
  const {c} = game({left: 9, from: Date.now() + 60000}), {holdLeft} = c.PCTPlan;
  assert.equal(holdLeft([4, 6]), 7); assert.equal(holdLeft([4, 4]), 7); assert.equal(holdLeft([1, 10]), 4); assert.equal(holdLeft([4, 7]), 6);
});
test('估计打到时已经是那个时段，可现在还没到：照样去联盟等，不提前出发', async () => {
  const {c, calls, plan} = game({left: 7, from: Date.now() + 30000}), entry = await plan();
  assert.equal(entry.choice.id, 7); assert.ok(entry.choice.hold, '要等'); assert.equal(entry.choice.hold.left, 7);
  await c.PCTAuto.tick(); assert.deepEqual(calls.map(x => x[0]).filter(x => !['caught', 'shield'].includes(x)), ['park']);
});
test('时段已经开始就不等，直接去', async () => {
  const {c, calls, plan} = game({left: 5, from: Date.now() - 5000}), entry = await plan();
  assert.ok(!entry.choice.hold); await c.PCTAuto.tick(); assert.ok(calls.some(x => x[0] === 'steer')); assert.ok(!calls.some(x => x[0] === 'park'));
});
test('在联盟里到点了还差几场：去别的图打掉，不在联盟里干等', async () => {
  const at = game({left: 7, from: Date.now() - 5000, league: true}); await at.plan();
  at.c.steer = {state: 'wait', left: 7, wait: 3}; await at.c.PCTAuto.tick();
  const grind = at.calls.find(x => x[0] === 'grind'); assert.ok(grind); assert.equal(grind[1].ch, 5); assert.equal(grind[1].returnAt, at.live.wildN + 3);
  const road = game({left: 7, from: Date.now() - 5000}); await road.plan();
  road.c.steer = {state: 'wait', left: 7, wait: 3}; await road.c.PCTAuto.tick(); assert.ok(!road.calls.some(x => x[0] === 'grind'));
});
test('手选的、愿望单指名的那一场先说好护着；没有就不护', async () => {
  const a = game({left: 40, from: Date.now() - 5000}); await a.plan(); await a.c.PCTAuto.tick();
  const told = a.calls.filter(x => x[0] === 'shield'); assert.equal(told.length, 1); assert.deepEqual([told[0][1].k, told[0][1].name], [K, '杰尼龟']);
  await a.c.PCTAuto.tick(); assert.equal(a.calls.filter(x => x[0] === 'shield').length, 1, '没变就不再说');
  const b = game({left: 40, from: Date.now() - 5000}); await b.c.PCTPlan.ready; await b.c.PCTAuto.tick(); assert.ok(!b.calls.some(x => x[0] === 'shield' && x[1].k));
});
// 游戏侧：离开一阵再回来
function away({gap, left = 60, shiny = false, league = false, hidden = false, zone = null, saved = null, unlocked = 20, pace = 3000}) {
  const local = saved ? {spiderRoadGuard: JSON.stringify(saved)} : {}, told = [], went = [], ticks = [], now = Date.now();
  const CHAPTERS = [{name: '灰', steps: []}, {name: '四天王', steps: [], league: true}], S = {trainer: {id: 1, since: 2}, mons: [], dex: {}, wildN: K - left, lastTick: now - gap, adv: {chapter: league ? 1 : 0, nodes: [], zone, unlocked, battle: shiny ? {kind: 'wild', enemies: [{id: 9, shiny: true}]} : null}};
  const ns = {Game: {S, time: () => Date.now(), now: () => Date.now(), DEX: {}}, STORY: {CHAPTERS, REGIONS: [], regionOf: () => ({key: 'kanto', open: true})}, CONFIG: {}, CatchUp: {held: false}, TabLock: {mine: () => true}, Adventure: {simulating: false}};
  const doc = Object.assign(new EventTarget(), {hidden}), c = {console, Date, Math, setInterval: fn => ticks.push(fn), setTimeout, clearTimeout, CustomEvent, document: doc, location: {origin: ''}, localStorage: {getItem: k => local[k] ?? null, setItem: (k, v) => { local[k] = v; }, removeItem: k => { delete local[k]; }}, SpiderGo: {chapter: (_, ch) => { went.push(ch); S.adv.chapter = ch; }}};
  c.window = c.globalThis = c; c.__SPIDER_ROAD_NS__ = ns; c.__SPIDER_ROAD_GAME__ = () => ns.Game; vm.createContext(c);
  doc.addEventListener('spider-road-sheltered', event => told.push(JSON.parse(event.detail)));
  vm.runInContext(src('road-shiny/tracking/road-live.js'), c);
  if (!saved) { const reply = c.PCTravMain.command({cmd: 'shield', account: '2:1', k: K, pace, name: '呱呱泡蛙'}); assert.ok(reply.ok, reply.text); }
  return {went, told, local, S, back() { doc.hidden = false; doc.dispatchEvent(new Event('visibilitychange')); }, tick: () => ticks.forEach(fn => fn())};
}
test('切走二十分钟回来会打过要抓的那一场：补打之前先去联盟；离得还远、只切走一会儿的不动', () => {
  const a = away({gap: 20 * 60000}); a.back(); assert.deepEqual(a.went, [1]); assert.equal(a.told[0].k, K); assert.equal(a.told[0].name, '呱呱泡蛙'); a.back(); assert.equal(a.went.length, 1);
  const far = away({gap: 20 * 60000, left: 900}); far.back(); assert.equal(far.went.length, 0);
  const short = away({gap: 9000}); short.back(); assert.equal(short.went.length, 0);
});
test('正在打异色、在神兽区、已经在联盟、页面还藏着、没有联盟可去：都不动', () => {
  for (const more of [{shiny: true}, {zone: {id: 150}}, {league: true}, {unlocked: 0}]) { const w = away({gap: 20 * 60000, ...more}); w.back(); assert.equal(w.went.length, 0, JSON.stringify(more)); }
  const w = away({gap: 20 * 60000, hidden: true}); w.tick(); assert.equal(w.went.length, 0);
});
test('关了网页再打开也护着；换了存档、隔了半天的不管', () => {
  const old = more => ({account: '2:1', k: K, pace: 3000, name: '呱呱泡蛙', at: Date.now(), ...more}), run = saved => { const w = away({gap: 20 * 60000, saved}); w.tick(); return w.went.length; };
  assert.equal(run(old()), 1); assert.equal(run(old({account: '9:9'})), 0); assert.equal(run(old({at: Date.now() - 13 * HOUR})), 0);
});
