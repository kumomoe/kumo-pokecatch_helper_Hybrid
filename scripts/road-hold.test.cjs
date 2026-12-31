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
  const c = {console, Date, Math, setTimeout, clearTimeout, document: {hidden: false, getElementById: () => null, body: null}, SpiderWish: {KEYS: {road: 'w'}, clean: () => [], label: () => '', match: () => false, TIER_RANK: {}},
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
  await c.PCTAuto.tick(); assert.deepEqual(calls.map(x => x[0]).filter(x => x !== 'caught'), ['park']);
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
