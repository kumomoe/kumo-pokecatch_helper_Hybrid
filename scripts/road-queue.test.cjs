'use strict';
// 路闪和别的任务轮着来：远处垫步不抢、全部停止后还能再开、手选不变全自动、等时段时让出来；全自动为愿望单等时段；刷取那几处
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const DIR = process.env.ROAD_DIR || path.join(__dirname, '..', '蛛-pokecatch助手缝合版');
const src = name => fs.readFileSync(path.join(DIR, name), 'utf8').replace(/\r\n/g, '\n');
const HOUR = 3600000;

/* ---------- 真的任务列表 + 真的路闪调度，游戏和计划是假的 ---------- */
function world({use = null, settings = {}, points = [], picks = false, mega = true} = {}) {
  let clock = Date.UTC(2027, 0, 1, 3);
  const calls = [], listeners = [], farm = {running: false}, sweep = {running: false, ready: false};
  const saved = use ? {spiderTaskQueueV1: {on: true, account: '1:a', use}} : {};
  const c = {console, Intl, CustomEvent, Math, setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms || 0, 2)), clearTimeout, setInterval() {}, clearInterval() {}, Date: class extends Date { static now() { return clock; } },
    document: Object.assign(new EventTarget(), {querySelector: () => null, hidden: false, getElementById: () => null, body: null}), localStorage: {getItem: () => null, setItem() {}, removeItem() {}}, addEventListener() {},
    SpiderSave: {read: () => ({trainer: {id: 'a', since: 1}, adv: {}})}, SpiderBossPrep: {take: () => null, done() {}}, SpiderPad: {holds: () => '', keepsRaid: () => false}, SpiderDailyRaid: {state: () => ({}), leave() {}},
    chrome: {runtime: {getManifest: () => ({version_name: 't'})}, storage: {local: {get: async () => saved, set: async value => Object.assign(saved, value)}, onChanged: {addListener: fn => listeners.push(fn)}}}};
  c.window = c.globalThis = c; c.sessionStorage = c.localStorage; vm.createContext(c);
  let auto = 0, hasPicks = picks;
  const live = {account: 'a', wildN: 1000, now: clock, chapter: 3, league: false, busy: '', met: null, stock: {}, grindScope: 's'};
  Object.assign(c, {SpiderRoadEnabled: () => true, SpiderRoadStart() { auto++; c.PCTAuto.auto = true; }, SpiderRoadOff() { c.PCTAuto.auto = false; },
    PCTLive: {now: live, pace: 12000, time: () => clock, grindBook: {scope: 's', stats: {}}, places: {}, refresh: async () => live, call: async (cmd, data) => { calls.push([cmd, data]);
      if (cmd === 'park') { live.league = true; return {state: 'entered', place: '联盟'}; }
      return cmd === 'grounds' ? [{ch: 0, firstThree: true, name: '灰'}] : cmd === 'grind' ? {state: 'stay'} : cmd === 'caught' ? {recent: []} : {state: 'stay', left: 1}; }},
    PCTPlan: {settings: {fallback: 'new', far: 'none', turn: true, hold: true, ahead: 0, ...settings}, wishes: [], list: points, pickVersion: 0, set turning(on) { this.turn = on; }, hasPicks: () => hasPicks, update: async () => c.PCTPlan.list, tidy() {}, turned() {}, savePace: async () => {}, drop() {}, avoid() {}}});
  c.SpiderTaskHooks = {mega: {name: 'Mega 石', state: () => ({running: farm.running, ready: mega, note: ''}), async start() { farm.running = true; calls.push(['刷石']); }, pause: async () => { farm.running = false; calls.push(['刷石让开']); }}};
  vm.runInContext(src('road-shiny/tracking/auto.js'), c);
  vm.runInContext(src('task-queue.js').replace('  let sweepState =', '  globalThis.test={step, get now(){return {on:config.on,together,current,use:config.use};}};\n  let sweepState ='), c);
  const report = () => { const {cmd} = c.SpiderTasks.handle({op: 'sweep', state: {done: false, note: '', ...sweep}}); if (cmd) { calls.push(['扫荡 ' + cmd]); sweep.running = cmd === 'start'; } };
  c.setInterval = fn => setInterval(() => { report(); fn(); }, 1); c.clearInterval = clearInterval;
  const run = async seconds => { for (let i = 0; i < seconds; i++) { clock += 1000; live.now = clock; report(); await c.PCTAuto.tick(); await c.test.step(); await new Promise(resolve => setImmediate(resolve)); } };
  return {c, calls, farm, sweep, live, run, road: c.SpiderTaskHooks.road, now: () => clock, started: () => auto, forget() { hasPicks = false; c.PCTPlan.list = c.PCTPlan.list.filter(x => !x.pick); },
    set: config => c.SpiderTasks.handle({op: 'set', config}), stopAll() { c.PCTAuto.auto = false; for (const fn of listeners) fn({spiderStopAllTasksAt: {newValue: clock}}, 'local'); }, names: () => calls.map(x => x[0])};
}
const far = (by, k = 4000) => ({k, choice: {id: 7, name: '杰尼龟', by, ids: [7]}});

test('什么都抓＋去最快的图垫步，再刷石：不来回换，石头一直刷', async () => {
  const w = world({settings: {fallback: 'any', far: 'farm'}, points: [far('turn')]});
  w.c.PCTAuto.auto = true; await w.run(3);
  assert.ok(w.c.SpiderTasks.join('mega')); w.farm.running = false;
  // 让出战斗时，轮着抓的会改写成顺便抓；两种写法都不该把战斗抢回去
  for (let i = 0; i < 60; i++) { w.c.PCTPlan.list = [far(w.c.PCTPlan.turn ? 'turn' : 'fallback')]; await w.run(2); }
  assert.equal(w.names().filter(x => x === '刷石').length, 1, w.names().join()); assert.equal(w.farm.running, true); assert.ok(!w.names().includes('刷石让开'));
  // 列表里也一样：路闪排在上面，可它只是顺便垫步
  const list = world({use: {road: true, mega: true}, settings: {fallback: 'any', far: 'farm'}, points: [far('fallback')]});
  await list.run(200); assert.equal(list.farm.running, true); assert.ok(!list.names().includes('刷石让开'), list.names().join());
});
test('愿望单的还远：刷石先做，快到了才换过去', async () => {
  const w = world({settings: {far: 'farm'}, points: [far('wish')]}); w.c.PCTAuto.auto = true; await w.run(3);
  w.c.SpiderTasks.join('mega'); await w.run(60); assert.equal(w.farm.running, true);
  assert.match(w.c.PCTAuto.note, /先让「Mega 石」打，快到异色时自动换过来，还差 3000 场/);
  w.live.wildN = 3990; await w.run(5); assert.equal(w.farm.running, false); assert.equal(w.road.state().running, true);
});
test('只点亮路闪垫步、别的都没得做：照样垫步', async () => {
  const w = world({use: {road: true, mega: true}, mega: false, settings: {fallback: 'any', far: 'farm'}, points: [far('turn')]});
  await w.run(10); assert.equal(w.road.state().running, true); assert.ok(w.names().includes('grind'));
});
test('一起开过以后按全部停止，或单独关掉路闪，再开不会一直待命', async () => {
  for (const how of ['stop', 'off']) {
    const w = world({points: [far('wish')]}); w.c.PCTAuto.auto = true; await w.run(2); w.farm.running = true; await w.run(5);
    assert.match(w.c.PCTAuto.note, /先让/);
    if (how === 'stop') w.stopAll(); else { w.c.PCTAuto.auto = false; await w.run(1); w.c.SpiderTasks.halted(['mega']); }
    w.farm.running = false; await w.run(3); w.c.PCTAuto.auto = true; await w.run(3);
    assert.equal(w.c.PCTAuto.note, '还有 3000 场，快到时出发', how);
  }
});
test('只手选一只：开战斗任务不点亮路闪，到了照样去抓，抓完不变成全自动', async () => {
  const pick = {k: 1100, pick: {id: 7, name: '杰尼龟'}, choice: {id: 7, name: '杰尼龟', by: 'pick', ids: [7]}};
  const w = world({use: {mega: true}, points: [pick], picks: true}); await w.run(5);
  assert.equal(w.c.test.now.use.road, false); assert.equal(w.farm.running, true);
  w.live.wildN = 1090; await w.run(5); assert.equal(w.road.state().running, true); assert.equal(w.farm.running, false);
  w.live.wildN = 1101; w.forget(); await w.run(5);
  assert.equal(w.farm.running, true); assert.equal(w.c.PCTAuto.auto, false); assert.equal(w.started(), 0);
});
test('点亮路闪时正好有手选：抓完接着排；列表关掉，全自动跟着关，自己开的留着', async () => {
  const w = world({use: {road: true}, points: [far('pick', 1100)], picks: true}); await w.run(3); assert.equal(w.c.PCTAuto.auto, true);
  w.set({on: false}); assert.equal(w.c.PCTAuto.auto, false);
  const own = world({use: {road: true}}); await own.run(3); own.c.PCTAuto.claim(true); own.set({on: false}); assert.equal(own.c.PCTAuto.auto, true);
  // 列表开着时自己关掉全自动，不会马上又被打开；点灭再点亮才开
  const shut = world({use: {road: true, mega: true}}); await shut.run(3); shut.c.PCTAuto.claim(false); shut.c.PCTAuto.auto = false; await shut.run(10); assert.equal(shut.c.PCTAuto.auto, false);
  shut.set({use: {mega: true}}); await shut.run(2); shut.set({use: {road: true, mega: true}}); await shut.run(3); assert.equal(shut.c.PCTAuto.auto, true);
});
test('手选的要等时段：停在联盟后让扫荡先做，刷石不动，快到点换回来', async () => {
  const w = world({use: {road: true, mega: true, sweep: true}}); w.sweep.ready = true; w.live.wildN = 993;
  const from = w.now() + 20 * 60000; w.c.PCTPlan.list = [{k: 1000, pick: {id: 7, name: '杰尼龟'}, choice: {id: 7, name: '杰尼龟', by: 'pick', ids: [7], hold: {from, until: from + HOUR, left: 7}}}];
  await w.run(20); assert.ok(w.names().includes('park')); assert.equal(w.road.state().rest, from);
  await w.run(40); assert.equal(w.sweep.running, true); assert.match(w.c.PCTAuto.note, /先让「一键扫荡」打，等到 .* 再去抓杰尼龟/);
  // 扫荡打完一处回到普通路线：马上停回联盟，那一场不被用掉
  const parks = w.names().filter(x => x === 'park').length; w.live.league = false; await w.run(3); assert.equal(w.names().filter(x => x === 'park').length, parks + 1);
  assert.match(w.c.SpiderTasks.join('mega') || '', /战斗任务开着/); assert.ok(!w.names().includes('刷石'), '打野怪的不能动');
  while (w.now() < from - 60000) await w.run(10);
  assert.equal(w.sweep.running, false); assert.equal(w.road.state().urgent, true); assert.equal(w.road.state().running, true); assert.ok(!w.names().includes('刷石'));
});
test('手选的那只打完就清掉文字', async () => {
  const w = world({picks: true}); w.live.met = {k: 1000, id: 7, name: '小拉达'}; await w.run(1); assert.equal(w.c.PCTAuto.note, '正在打异色小拉达');
  w.live.met = null; w.live.wildN = 1001; w.forget(); await w.run(1); assert.equal(w.c.PCTAuto.note, '');
});

/* ---------- 计划：愿望单、等时段、按存档分开 ---------- */
// at(point, {full, atNow}) 返回那时遇得到的；等时段的带 wait、from
function planner({settings = {}, wishes = [], saved = {}, points, rows, now = Date.UTC(2027, 0, 1, 3)}) {
  const store = {spiderRoadPlanV1: {hold: true, fallback: 'skip', far: 'none', ...settings}, spiderRoadWishV1: wishes, ...saved}, asked = [];
  const live = {account: 'a', wildN: points[0].k - 20, now, stock: {}, chapter: 3};
  const c = {console, Date, Math, setTimeout, clearTimeout, chrome: {storage: {local: {get: async () => store, set: async x => Object.assign(store, x)}, onChanged: {addListener() {}}}},
    PCTLive: {now: live, pace: 12000, revision: '1:1', timeKey: at => Math.floor(at / HOUR * 2), points: async () => points, call: async () => [], async info(point, opt = {}) { if (opt.full) asked.push(point.k); return {rows: rows(point, opt).map(row => ({pf: row.p, route: '路', chapter: '章', berryKeys: [], capture: {status: 'success'}, patch: [4, 6], startAt: 5, reg: 'johto', placeReg: 'johto', tier: 'rare', types: [], ...row})), far: false}; }}};
  c.window = c.globalThis = c; vm.createContext(c);
  for (const name of ['wishlist.js', 'road-shiny/tracking/plan.js']) vm.runInContext(src(name), c, {filename: name});
  return {c, store, live, asked, plan: async () => { await c.PCTPlan.ready; c.PCTLive.revision += '1'; return c.PCTPlan.update(true, false); }};
}
const T = Date.UTC(2027, 0, 1, 12), CROC = {t: 'fam', id: 158, fam: 158, name: '小锯鳄'};
const croc = (from, more = {}) => ({id: 158, fam: 158, name: '小锯鳄', p: 0.74, pf: 1, wait: true, from, ...more});
const spot = (left, k = 1000) => ({k, at: T + left * 12000, starf: ''});

test('等时段开着：愿望单里指名的要等才有，全自动也去等；到场就有的优先', async () => {
  const other = {id: 4, fam: 4, name: '小火龙', p: 1, collected: true};
  const w = planner({wishes: [CROC], now: T, points: [spot(20)], settings: {fallback: 'any'}, rows: (point, {full}) => full ? [other, croc(T + 2 * HOUR)] : [other]});
  const [entry] = await w.plan();
  assert.equal(entry.choice.name, '小锯鳄'); assert.equal(entry.choice.by, 'wish'); assert.equal(entry.choice.hold.from, T + 2 * HOUR); assert.equal(entry.choice.hold.left, 7);
  // 愿望单里另一只到场就有：先抓它，不等
  const both = planner({wishes: [CROC, {t: 'fam', id: 4, fam: 4, name: '小火龙'}], now: T, points: [spot(20)], rows: (point, {full}) => full ? [other, croc(T + HOUR)] : [other]});
  const [now] = await both.plan(); assert.equal(now.choice.name, '小火龙'); assert.ok(!now.choice.hold);
});
test('设置关着、整类的规则、超过 12 小时、还很远的，都不等', async () => {
  const other = {id: 4, fam: 4, name: '小火龙', p: 1, collected: true}, hours = h => (point, {full}) => full ? [other, croc(T + h * HOUR)] : [other];
  for (const [name, opt] of [['关着', {settings: {hold: false, fallback: 'any'}}], ['整类', {wishes: [{t: 'rule', need: 'dex'}]}], ['太久', {rows: hours(13)}], ['还远', {points: [spot(200)], far: true}]]) {
    const w = planner({wishes: [CROC], now: T, points: [spot(20)], settings: {fallback: 'any'}, rows: hours(2), ...opt}); if (opt.far) w.live.wildN = 800;
    const [entry] = await w.plan(); assert.ok(!entry.choice?.hold, name); assert.equal(entry.choice?.name, '小火龙', name); if (name !== '太久') assert.equal(w.asked.length, 0, name + '：不去算一整天');
  }
});
test('等的工夫里后面还有一场到场就能抓同一家族：不等', async () => {
  const rows = (point, {full}) => point.k === 1100 ? [croc(0, {wait: false})] : full ? [croc(T + 2 * HOUR)] : [];
  const w = planner({wishes: [CROC], now: T, points: [spot(20), spot(300, 1100)], rows}); const list = await w.plan();
  assert.ok(!list[0].choice); assert.equal(list[1].choice.name, '小锯鳄');
  // 后面那一场要等到时段开始以后才到：还是在这一场等
  const late = planner({wishes: [CROC], now: T, points: [spot(20), spot(900, 1100)], rows}); assert.ok((await late.plan())[0].choice.hold);
});
test('到场时估着刚好有，可时段还没开始：先去等，不提前出发', async () => {
  const w = planner({wishes: [CROC], now: T - 60000, points: [{k: 1000, at: T + 60000, starf: ''}], rows: (point, {atNow}) => atNow ? [croc(T)] : [croc(0, {wait: false})]});
  const [entry] = await w.plan(); assert.equal(entry.choice.hold.from, T);
});
test('手选和收着的手选按存档分开，旧格式照样认', async () => {
  const w = planner({points: [spot(20)], now: T, saved: {spiderRoadPicksV1: {account: 'a', picks: {1000: {id: 158, name: '小锯鳄'}}}}, rows: () => [croc(0, {wait: false}), {id: 4, fam: 4, name: '小火龙', p: 1}]});
  assert.equal((await w.plan())[0].pick.id, 158);
  w.live.account = 'b'; assert.ok(!(await w.plan())[0].pick);
  await w.c.PCTPlan.pick(1000, {id: 4, name: '小火龙'}); assert.equal(w.store.spiderRoadPicksV1.account, 'b'); assert.equal(w.store.spiderRoadPicksV1.others.a[1000].id, 158);
  w.live.account = 'a'; assert.equal((await w.plan())[0].pick.id, 158);
});
test('只看不用换图的选好以后，走到别的章就按别的路线去抓', async () => {
  const here = {id: 158, fam: 158, name: '小锯鳄', p: 1, placeCh: 3}, far = {...here, placeCh: 9, route: '远处'};
  const w = planner({points: [spot(20)], now: T, saved: {spiderRoadPicksV1: {account: 'a', picks: {1000: {id: 158, name: '小锯鳄', placeCh: 3}}}}, rows: () => w.live.chapter === 3 ? [{...far, hereOption: {...here, chapter: '章', berryKeys: [], capture: {status: 'success'}, patch: [1, 3]}}] : [far]});
  assert.equal((await w.plan())[0].choice.lockCh, 3);
  w.live.chapter = 4; const [entry] = await w.plan(); assert.equal(entry.choice.route, '远处'); assert.equal(entry.choice.lockCh, null);
});
test('按地区图鉴加的愿望：看属于哪个图鉴，不看在哪里遇到；旧的愿望照旧', () => {
  const c = {chrome: {storage: {local: {get: async () => ({})}, onChanged: {addListener() {}}}}}; c.window = c.globalThis = c; vm.createContext(c); vm.runInContext(src('wishlist.js'), c);
  const W = c.SpiderWish, [home, old] = W.clean([{t: 'rule', need: 'entry', reg: 'johto', home: true}, {t: 'rule', need: 'dex', reg: 'johto'}]);
  const cyndaquil = {id: 155, fam: 155, reg: 'johto', placeReg: 'kanto'}, rattata = {id: 19, fam: 19, reg: 'kanto', placeReg: 'johto'};
  assert.equal(W.match(home, cyndaquil), true); assert.equal(W.match(home, rattata), false); assert.equal(W.match(old, cyndaquil), false); assert.equal(W.match(old, rattata), true);
  assert.equal(W.match(home, {...cyndaquil, entryCollected: true}), false); assert.equal(W.label(home), '城都图鉴未收集'); assert.notEqual(W.keyOf(home), W.keyOf({...home, home: false}));
});

/* ---------- 刷取 ---------- */
function part(file, start, end) { const text = src(file), a = text.indexOf(start), b = text.indexOf(end, a + 1); assert.ok(a >= 0 && b > a, file + ' ' + start); return text.slice(a, b); }
test('限时战连输 5 场才算打不过，赢一场重新数；换了一场开门也重新数', () => {
  const c = {D: {raids: [{key: 'x'}]}, M: {raidCloses: () => 5000}, R: {hour: 3600000}, job: {key: 'x'}, Date: {now: () => c.at}, at: 1000}; vm.createContext(c);
  vm.runInContext(part('farm.js', 'let raidTally=null;', 'function battleJob('), c);
  const go = (tries, wins) => c.countRaid({adv: {zone: {tries}}, stats: {wins}});
  go(1, 10); for (let i = 2; i <= 5; i++) go(i, 10); assert.equal(c.countRaid({adv: {zone: {tries: 5}}, stats: {wins: 10}}).lost, 4);
  // 让开又回来，场数从头数，输的照记
  go(1, 10); assert.equal(go(2, 10).lost, 5); assert.equal(go(2, 10).won, false);
  const win = go(3, 11); assert.equal(win.lost, 0); assert.equal(win.won, true);
  c.at = 6000; assert.equal(go(1, 11).won, false);
});
test('没拿到石头就退出来的，不把清单里的版本换掉', () => {
  const c = {queueTargets: [{key: 'x', variant: 'shiny'}], spotCycle: null, job: {queued: true, key: 'x', variant: 'shiny'}, missing: () => true, targetId: t => t.key + t.variant, R: {canQueue: () => true}, preemptReturn: null, saveMegaQueue() {}, stop() {}, stopQueue() {}, chrome: {}}; vm.createContext(c);
  vm.runInContext(part('farm.js', 'function completeJob(', 'function raidKeyOf('), c);
  c.completeJob({}, '关门了', false); assert.equal(c.queueTargets[0].variant, 'shiny'); c.completeJob({}, '拿到了'); assert.equal(c.queueTargets[0].variant, 'normal');
});
test('没通关卡洛斯联盟：限时战带来的天气不算；只在白天出的写明要白天', () => {
  const c = {Date, localStorage: {getItem: () => null}, document: {scripts: []}}; c.window = c.globalThis = c; vm.createContext(c);
  for (const name of ['mega.js', 'source-data.js', 'mega-guide.js', 'rules.js', 'model.js']) vm.runInContext(src(name), c, {filename: name});
  const {MegaModel: M, MegaSources: D} = c, chapter = D.chapters[55], step = chapter.steps.find(s => s.n === 'Route 217'), raid = D.raids.find(r => r.key === 'abomasite'), at0 = Date.UTC(2027, 0, 1);
  const save = done => ({adv: {unlocked: done ? 101 : 90, badges: done ? ['Maître Kalos'] : []}, mega: {}, roam: {at: {}}, buffs: {}});
  const hours = [...Array(800).keys()].map(h => at0 + h * HOUR), open = hours.filter(at => M.raidOpen(raid, save(true), at / HOUR));
  assert.ok(open.length > 5); assert.ok(open.every(at => M.weatherAt(chapter, step, save(true), at) === 'blizzard'));
  // 没通关时由自然天气决定，不会每次开门都是暴风雪；自然的暴风雪也不再降成小雪
  assert.ok(open.some(at => M.weatherAt(chapter, step, save(false), at) !== 'blizzard'));
  assert.ok(hours.some(at => M.weatherAt(chapter, step, save(false), at) === 'blizzard' && M.weatherAt(chapter, step, save(true), at) === 'snow'));
  const night = new Date(2027, 0, 2, 22).getTime(), noon = new Date(2027, 0, 2, 12).getTime();
  for (const key of ['venusaurite', 'sceptilite']) { assert.equal(M.decide(save(true), key, night, {}, 'normal').reason, '目标地点需要 白天', key); assert.equal(M.decide(save(true), key, noon, {}, 'normal').ready, true, key); }
});
