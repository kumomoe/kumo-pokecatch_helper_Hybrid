'use strict';
// 垫球：到第几球停要存起来，刷新、崩溃过照样停；一轮垫球只借一波好友，中途不丢；两处开关各管各的；地下的起始层没选上不能当成选上了
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const DIR = path.join(__dirname, '..', '蛛-pokecatch助手缝合版'), read = name => fs.readFileSync(path.join(DIR, name), 'utf8').replace(/\r\n/g, '\n');

// 游戏侧：一个正在打团闪的存档。local 传进来就像刷新后还留着的存储
function game({local = {}, n = 134, fight = true, gap = 0, hidden = false} = {}) {
  const ops = {}, ticks = [], told = [], left = [], now = Date.now();
  const S = {trainer: {id: 1, since: 2}, mons: [], bossN: n, lastTick: now - gap, buffs: {}};
  const state = {event: fight ? {raid: true, id: 59, reg: 'kanto'} : null, zone: null, capture: {}, battle: null};
  const ns = {Game: {S, DEX: {59: {name: '风速狗'}}, time: () => Date.now(), save() {}}, Adventure: {state, leaveEvent() { state.event = null; left.push(S.bossN); }, leaveZone() {}}, CONFIG: {}, TabLock: {mine: () => true}, CatchUp: {held: false}};
  const doc = Object.assign(new EventTarget(), {hidden});
  const c = {console, Date, CustomEvent, document: doc, setInterval: fn => ticks.push(fn), localStorage: {getItem: k => local[k] ?? null, setItem: (k, v) => { local[k] = String(v); }, removeItem: k => { delete local[k]; }}};
  c.window = c; c.SpiderMainOps = {add: list => Object.assign(ops, list), ready: () => ns, blocked: () => ''}; vm.createContext(c);
  doc.addEventListener('spider-pad-kept', event => told.push(JSON.parse(event.detail)));
  vm.runInContext(read('pad-main.js'), c);
  return {S, ns, state, local, told, left, doc, tick: () => ticks.forEach(fn => fn()), guard: options => ops['pad-guard'](options, ns), here: () => ops['pad-here']({}, ns),
    hide: on => { doc.hidden = on; doc.dispatchEvent(new Event('visibilitychange')); }, away: ms => { S.lastTick = Date.now() - ms; }};
}
test('到第几球停存一份：网页没了再打开，照样到那一球退出来，并说一声', () => {
  const a = game(); a.guard({key: 'raid:59', until: 137}); a.tick();
  const b = game({local: a.local, n: 135}); b.tick(); assert.equal(b.left.length, 0); assert.equal(b.here().guard.left, true);
  b.S.bossN = 137; b.tick(); assert.deepEqual(b.left, [137]); assert.equal(b.told[0].n, 137); assert.equal(b.told[0].late, false); assert.equal(b.local.spiderPadGuard, undefined);
  // 停过一次就不再拦：玩家再进去是自己要打
  b.state.event = {raid: true, id: 59, reg: 'kanto'}; b.tick(); assert.equal(b.left.length, 1);
});
test('刷新后人不在里面，玩家自己又进去打，也到那一球停', () => {
  const a = game(); a.guard({key: 'raid:59', until: 137});
  const b = game({local: a.local, fight: false}); b.tick(); b.state.event = {raid: true, id: 59, reg: 'kanto'}; b.S.bossN = 136; b.tick(); assert.equal(b.left.length, 0);
  b.S.bossN = 137; b.tick(); assert.deepEqual(b.left, [137]);
});
test('关了一阵才回来：不等游戏一口气补打，先退出来；记着的那一球还在', () => {
  const a = game(); a.guard({key: 'raid:59', until: 137});
  const b = game({local: a.local, n: 135, gap: 40 * 60000}); b.tick(); assert.deepEqual(b.left, [135]); assert.equal(b.told[0].late, true); assert.ok(b.local.spiderPadGuard);
});
test('换了存档、过期、已经过了那一球、打的是别的：都不管', () => {
  const a = game(); a.guard({key: 'raid:59', until: 137}); const saved = JSON.parse(a.local.spiderPadGuard), run = (change, more) => { const g = game({local: {spiderPadGuard: JSON.stringify({...saved, ...change})}, n: 137, ...more}); g.tick(); return g.left.length; };
  assert.equal(run({}), 1); assert.equal(run({who: '9:9'}), 0); assert.equal(run({at: Date.now() - 7 * 3600000}), 0); assert.equal(run({until: 130}), 0); assert.equal(run({key: 'zone:150:6'}), 0);
});
test('正在垫的时候还是老样子：到了就走，不另外提示；正常停下就把存的清掉', () => {
  const a = game({n: 136}); a.guard({key: 'raid:59', until: 137}); a.tick(); a.S.bossN = 137; a.tick(); a.tick();
  assert.deepEqual(a.left, [137]); assert.equal(a.told.length, 0); assert.equal(a.here().guard.hit, true); a.guard({}); assert.equal(a.local.spiderPadGuard, undefined);
});

// 内容脚本：团闪开打前向谁借
function bosses({had = false, room = 4, saved = null, clock = null, prefs = {lend: true, sweepLend: true}} = {}) {
  const asked = [], went = [], own = [], paced = [], told = [], session = {}, local = {};
  const raid = {reg: 'kanto', id: 59, name: '风速狗', end: 5, pity: 100, tried: 0};
  const c = {console, Date: clock || Date, Intl, setTimeout, clearTimeout, setInterval() {}, sessionStorage: {getItem: k => session[k] ?? null, setItem: (k, v) => { session[k] = v; }, removeItem: k => { delete session[k]; }},
    chrome: {storage: {local: {get: async () => ({})}}}, SpiderPad: {prefs, remind: text => told.push(text), holds: () => '', keepsRaid: () => false}, SpiderFriendRaid: {auto: async options => { asked.push(options.borrow); return options.borrow === 'none' ? {ok: true, hearts: 0, friends: 0, fill: 4} : {ok: true, hearts: 1, friends: room - 1, fill: 4 - room}; },
      pick: async options => { asked.push('算' + options.borrow); return {team: {own: [{uid: 'a'}, {uid: 'b'}], allies: [{uid: 'rl-f-x-0'}]}, count: {hearts: 1, friends: 3, fill: 0, note: ''}}; }}, SpiderTrueRate: {handle: async ({options}) => { paced.push(options.target); return {balls: 3, steps: 90, lost: 0}; }},
    SpiderSave: {read: () => saved}, localStorage: {getItem: k => local[k] ?? null, setItem: (k, v) => { local[k] = v; }},
    SpiderMain: async (op, options) => { if (op === 'boss-state') return {raid: had ? {done: true, why: '异色您已经有了'} : raid, raidPad: raid, now: Date.now()}; if (op === 'boss-go') { went.push(options.borrow); own.push(!!options.own); return {ok: true}; } return {left: true}; }};
  c.globalThis = c; vm.createContext(c); vm.runInContext(read('boss-tasks.js'), c);
  return {raid, asked, went, own, paced, told, session, pace: options => c.SpiderDailyRaid.pace(options), ask: async request => { await c.SpiderDailyRaid.refresh(); return c.SpiderDailyRaid.handle(request); }, daily: async options => { await c.SpiderDailyRaid.refresh(); return c.SpiderDailyRaid.start(options); }, state: who => c.SpiderDailyRaid.state(who)};
}
test('每次进场都重新借；一会儿一进出的，连着借 3 次以后先不借，每半小时多 1 次', async () => {
  let now = 1.8e12; class Clock extends Date { constructor(...a) { a.length ? super(...a) : super(now); } static now() { return now; } }
  const b = bosses({clock: Clock}), go = async () => { await b.ask({op: 'start', solo: true}); return b.asked.at(-1); };
  assert.deepEqual([await go(), await go(), await go(), await go()], ['hearts', 'hearts', 'hearts', 'none']); assert.match(b.told.at(-1), /进出风速狗太勤.*30 分钟后/);
  now += 31 * 60000; assert.equal(await go(), 'hearts'); assert.equal(await go(), 'none'); now += 3 * 3600000; assert.deepEqual([await go(), await go(), await go(), await go()], ['hearts', 'hearts', 'hearts', 'none']);
  // 换了一只重新算
  b.raid.id = 60; assert.equal(await go(), 'hearts');
});
test('没人可借、借不满会提醒；一键日常只记日志不弹', async () => {
  const some = bosses({room: 2}); await some.ask({op: 'start', solo: true}); assert.match(some.told[0], /只借到 2 只/); const full = bosses(); await full.ask({op: 'start', solo: true}); assert.equal(full.told.length, 1); assert.match(full.told[0], /借到 4 只好友.*中途退出/);
  const none = bosses({room: 0}); none.asked.length = 0; await none.ask({op: 'start'}); assert.match(none.told[0] || '', /借/); const day = bosses({room: 2}); await day.daily({borrow: 'hearts'}); assert.equal(day.told.length, 0);
});
test('算打一球要多久：先照真的去借、配好队再算；开关关着就按不借算；正在打的用场上那几只', async () => {
  const b = bosses({saved: {mons: [], adv: {}}}); const got = await b.pace({reg: 'kanto', foe: 59, lend: true, ms: 1}); assert.deepEqual(b.asked, ['算hearts']); assert.equal(got.friends, 4); assert.equal(got.lent, true); assert.equal(b.paced[0].own.join(), 'a,b'); assert.equal(b.paced[0].allies.length, 1);
  await b.pace({reg: 'kanto', foe: 59, lend: false, ms: 1}); assert.equal(b.asked[1], '算none');
  const on = bosses({saved: {mons: [{uid: 'a'}], adv: {event: {raid: true, reg: 'kanto'}}, eventTeams: {'raid:kanto': ['a', '没了']}, raids: {allies: [{uid: 'rl-f-x-0'}, {uid: 'bot-1'}]}}}); const live = await on.pace({reg: 'kanto', foe: 59, lend: true, ms: 1}); assert.equal(on.asked.length, 0); assert.equal(live.friends, 1); assert.equal(on.paced[0].own.join(), 'a');
});
test('团闪借助战的开关：垫球页、一键扫荡、一键日常各管各的', async () => {
  const page = bosses({prefs: {lend: false, sweepLend: true}}); await page.ask({op: 'start', solo: true}); await page.ask({op: 'start', solo: false}); await page.daily({borrow: 'hearts'}); assert.deepEqual(page.asked, ['none', 'hearts', 'hearts']);
  const sweep = bosses({prefs: {lend: true, sweepLend: false}}); await sweep.ask({op: 'start', solo: true}); await sweep.ask({op: 'start', solo: false}); await sweep.daily({borrow: 'none'}); assert.deepEqual(sweep.asked, ['hearts', 'none', 'none']);
});
test('垫球时一直占着今天的团闪：说一声就重新算两分钟，一键日常不会当成是自己在打', async () => {
  const b = bosses(); await b.ask({op: 'start', solo: true}); b.raid.running = true; await b.ask({op: 'keep'});
  b.session.spiderRaidBySweep = String(Date.now() - 119000); assert.equal(b.state('daily').running, undefined);
  b.session.spiderRaidBySweep = String(Date.now() - 121000); assert.equal(b.state('daily').running, true);
  await b.ask({op: 'keep'}); assert.equal(b.state('daily').running, undefined);
  const loop = read('elite-panel.js'), fight = loop.slice(loop.indexOf('async function padFight'), loop.indexOf('「垫球」页：只用选的那只')); assert.ok(/while\(!autoGoStop\)\{\s*await keepRaid\(\);/.test(fight) && fight.includes("{op:'keep'}"));
});

test('扫荡、垫球在打阿尔宙斯时，不算战斗任务里的阿尔宙斯在做，也不会被它退出来', async () => {
  let owns = false, lefts = 0; const c = {console, Date, Intl, setTimeout: fn => fn(), clearTimeout() {}, setInterval() {}, sessionStorage: {getItem: () => null}, chrome: {storage: {local: {get: async () => ({})}}}, SpiderSweepOwnsZone: id => owns && id === 493,
    SpiderMain: async op => op === 'boss-state' ? {arceus: {running: true, tier: 0, tries: 3, end: Date.now() + 3600000}, now: Date.now()} : (op === 'boss-leave' && lefts++, {left: true})};
  c.globalThis = c; vm.createContext(c); vm.runInContext(read('boss-tasks.js'), c); await c.SpiderDailyRaid.refresh();
  const {arceus} = c.SpiderTaskHooks; assert.equal(arceus.state().running, true); owns = true; assert.equal(arceus.state().running, undefined); assert.equal(arceus.state().ready, undefined);
  await arceus.pause(); assert.equal(lefts, 0); owns = false; await arceus.pause(); assert.equal(lefts, 1);
});

// 地下：记着的起始层
function floors({saved = {}, screen = null, theme = 'crystal'} = {}) {
  const source = read('mine-engine.js'), part = source.slice(source.indexOf('  const UG_FROM_WANT'), source.indexOf('  // Picks a bay\'s start floor through')), pick = source.slice(source.indexOf('  function ugPickFrom'), source.indexOf("  // Puts a bay's planned team in it")), sync = source.slice(source.indexOf('  // 把记着的起始层选上'), source.indexOf('  // ---- Mining record'));
  const heard = {}, team = ['a', 'b', 'c'], bay = {bay: 0, slot: null, prog: null, next: theme}, page = {screen};
  const c = {console, setInterval() {}, trainerKey: () => '2:1', nativeReady: () => true, Event: class { constructor(type) { this.type = type; } },
    store: {get: (k, or) => saved[k] ?? or, set: (k, v) => { saved[k] = JSON.parse(JSON.stringify(v)); }}, ugState: () => ({}), ugStarts: () => [1, 25, 50, 75, 100, 150], ugBays: () => [bay], ugTeamOf: () => team,
    localStorage: {getItem: () => JSON.stringify(saved.game || {0: 150})},
    document: {querySelector: () => page.screen && {options: [1, 25, 50, 75, 100, 150].map(value => ({value})), set value(v) { this.v = v; }, dispatchEvent() { saved.game = {0: Number(this.v)}; }}, addEventListener: (type, fn) => { heard[type] = fn; }}};
  vm.createContext(c);
  vm.runInContext(part + `function ugFromOf(st,bay){return JSON.parse(localStorage.getItem('pc-ug-from'))[bay]||1}\n` + pick + sync + 'this.api={ugWantFrom,ugFromSync,ugApplied,ugWants};', c);
  return {...c.api, saved, team, bay, page, from: () => (saved.game || {0: 150})[0], go: () => heard.click({target: {closest: () => ({disabled: false, dataset: {ugGo: '0'}})}}), change: () => heard.change({isTrusted: true, target: {closest: () => ({dataset: {ugFrom: '0'}})}})};
}
test('起始层没选上就不说选上了；刷新后还记着，点出发的那一下先选好', () => {
  const a = floors(); a.ugWantFrom({}, a.bay, 75, a.team); assert.equal(a.from(), 150); assert.match(a.ugApplied(0), /到时会自动选成 F75/);
  const b = floors({saved: a.saved, screen: true}); b.go(); assert.equal(b.from(), 75); assert.match(b.ugApplied(0), /已应用队伍和起始层/); assert.equal(b.ugWants().size, 0);
});
test('画面开着就当场选上；队伍换了、派出去了、主题变了、玩家自己改过的就不再动', () => {
  const on = floors({screen: true}); on.ugWantFrom({}, on.bay, 75, on.team); assert.equal(on.from(), 75); assert.match(on.ugApplied(0), /已应用队伍和起始层/);
  for (const spoil of [w => { w.team[0] = 'x'; }, w => { w.bay.slot = {}; }, w => { w.bay.next = 'lush'; }, w => w.change()]) { const w = floors(); w.ugWantFrom({}, w.bay, 75, w.team); spoil(w); w.page.screen = true; w.ugFromSync(); assert.equal(w.from(), 150); assert.equal(w.ugWants().size, 0); }
});
test('已经有的团闪：垫球、扫荡照样拿来打；一键日常不打', async () => {
  const b = bosses({had: true}); await b.ask({op: 'start', solo: true}); await b.ask({op: 'start'}); assert.deepEqual(b.own, [true, true]); assert.equal(b.asked.length, 2);
  assert.equal(b.state('daily').done, true); await b.daily({borrow: 'best'}); assert.deepEqual(b.own, [true, true, false]); assert.equal(b.asked.length, 2);
});

// 游戏侧的名单：哪些能拿来垫、能去抓
function pool({shiny = {}, stage = {}, raids = [], dup = [], phase = 'rest'} = {}) {
  const ops = {}, zones = {150: {id: 150}, 243: {id: 243}, 641: {id: 641}}, now = Date.now();
  const S = {trainer: {id: 1, since: 2}, mons: [], bossN: 100, lastTick: now, buffs: {}, adv: {}, dex: shiny, legTries: {}};
  const L = {ZONES: [zones[150]], ROAM_ZONES: [zones[243], zones[641]], get: id => zones[id], state: () => 'done', chromaStage: id => stage[id] || 0, eliteFoe: z => z.id === 641 ? 64101 : z.id, foe: z => z.id, histOf: () => []};
  const Raids = {regions: () => raids.map(([key]) => ({key})), unlocked: () => true, ready: () => true, bossOn: key => raids.find(one => one[0] === key)?.[1], done: key => !!raids.find(one => one[0] === key)?.[2], pity: () => 0, nextDay: () => now + 1e7};
  const WorldBoss = {state: () => ({phase, next: Date.parse('2027-01-02T01:00:00+08:00')}), open: () => true, catchable: () => phase === 'capture', caught: () => false};
  const ns = {Game: {S, DEX: new Proxy({}, {get: (_, id) => ({name: '第' + String(id)})}), time: () => now, isDup: ({id}) => dup.includes(id), fixedRoll: () => 1}, Adventure: {state: {capture: {}}}, LegendZones: L, Raids, WorldBoss, Roaming: {free: () => false}, MegaRaid: null, TabLock: {mine: () => true}, CatchUp: {held: false},
    CONFIG: {LEGEND_PITY: {}, LEGENDARY_CAPTURE_RATE: 3, RAID: {CATCH: .01, PITY: 150}, WORLDBOSS: {CATCH: .01}, ROAMING: {CATCH: .04}}};
  const c = {console, Date, CustomEvent, document: Object.assign(new EventTarget(), {hidden: false}), setInterval() {}, localStorage: {getItem: () => null, setItem() {}, removeItem() {}}};
  c.window = c; c.SpiderMainOps = {add: list => Object.assign(ops, list), ready: () => ns, blocked: () => ''}; vm.createContext(c); vm.runInContext(read('pad-main.js'), c);
  return JSON.parse(JSON.stringify(ops['pad-solo']({}, ns)));
}
test('游走神兽的第 6 阶也在名单里；有了异色的、还没打到的不在', () => {
  const keys = pool({stage: {150: 2, 243: 2, 641: 2}, shiny: {64101: {shiny: true}}}).targets.map(one => one.key); assert.deepEqual(keys, ['zone:150:6', 'zone:243:6']);
  assert.deepEqual(pool({stage: {243: 1}}).targets, []); assert.equal(pool({stage: {641: 2}}).targets[0].foe, 64101);
});
test('团闪：已经有的也能拿来垫，还没有的优先；今天抓过的不算，并说明原因', () => {
  const only = pool({raids: [['kanto', 101]], dup: [101]}).targets[0]; assert.equal(only.key, 'raid:101'); assert.equal(only.own, true);
  const both = pool({raids: [['kanto', 101], ['johto', 102]], dup: [101]}).targets[0]; assert.equal(both.key, 'raid:102'); assert.equal(both.own, undefined);
  const gone = pool({raids: [['kanto', 101, true]]}); assert.equal(gone.targets.length, 0); assert.equal(gone.why.raid, '今天的已经抓到了'); assert.match(gone.why.arceus, /开放/);
});

test('团闪切走、刷新都留在里面，借来的好友不丢；只有回来会补打过头的才先退出来', () => {
  // 一球 20 秒，还差 10 球：切走半分钟、回来，都不动
  const a = game({n: 127}); a.guard({key: 'raid:59', until: 137, ms: 20000}); a.hide(true); assert.equal(a.left.length, 0); a.away(30000); a.hide(false); a.tick(); assert.equal(a.left.length, 0);
  // 离开 5 分钟，回来会一口气补十几球：先退出来
  a.hide(true); a.away(300000); a.hide(false); assert.deepEqual(a.left, [127]); assert.equal(a.here().guard.away, true);
  // 刷新一下很快，接着打；关了网页很久的才退
  const b = game({n: 127}); b.guard({key: 'raid:59', until: 137, ms: 20000}); const c = game({local: b.local, n: 127, gap: 6000}); c.tick(); assert.equal(c.left.length, 0);
  assert.equal(a.told.at(-1).back, true);
  // 知道打一球要几步：按游戏补打的节奏算。20 步一球是 22.4 秒，离开 150 秒最多 10 球，还差 11 球就留着，还差 10 球就退
  const gone = (n, more) => { const g = game({n}); g.guard({key: 'raid:59', until: 137, ms: 9000, steps: 20, ...more}); g.hide(true); g.away(150000); g.hide(false); return g.left.length; };
  assert.equal(gone(126), 0); assert.equal(gone(127), 1); assert.equal(gone(136, {stay: true}), 0);
  // 神兽那些没有借来的好友，还是一切走就退
  const d = game({n: 127, fight: false}); d.state.zone = {id: 150, chroma: true}; const key = d.here().here; d.guard({key, until: 137, ms: 20000}); let out = 0; d.ns.Adventure.leaveZone = () => { out++; }; d.hide(true); assert.equal(out, 1);
});
test('垫完一轮把那一次还回去：一轮接一轮的不会被当成进出太勤', async () => {
  let now = 1.8e12; class Clock extends Date { constructor(...a) { a.length ? super(...a) : super(now); } static now() { return now; } }
  const b = bosses({clock: Clock}), go = async done => { await b.ask({op: 'start', solo: true}); if (done) await b.ask({op: 'round'}); return b.asked.at(-1); };
  for (let i = 0; i < 8; i++) { assert.equal(await go(true), 'hearts'); now += 600000; }
  assert.deepEqual([await go(), await go(), await go(), await go()], ['hearts', 'hearts', 'hearts', 'none']);
});
