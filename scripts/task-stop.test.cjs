'use strict';
// 战斗任务：按了停就真停（配队时、刷新后、打护盾时都算）；临时的小原因很快再试；一起排着的刷新后还在；人在联盟里不干耗
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const DIR = path.join(__dirname, '..', '蛛-pokecatch助手缝合版'), read = name => fs.readFileSync(path.join(DIR, name), 'utf8').replace(/\r\n/g, '\n');
const settle = async (n = 12) => { for (let i = 0; i < n; i++) await new Promise(resolve => setImmediate(resolve)); };

function world({config = {}, session = {}, refresh = false, place = '', candy = '', raid = null, adv = {}} = {}) {
  const ticks = [], listeners = [], notes = [], calls = [], clock = {now: 1.8e12}, saved = {spiderTaskQueueV1: {on: true, use: {daily: true}, daily: {bloc: false, candy: true, raid: true}, ...config}, spiderRefreshResume: refresh};
  const daily = {ready: true, owner: true, day: 'd1', place, free: !place, candy: {why: candy, text: '', runs: 0, perDay: 2, floor: 3, team: 6}, bloc: {why: 'played', runs: 2, perDay: 2}}, team = {raid: {running: false, ready: false, done: true, ...raid}}, save = {trainer: {id: 1, since: 2}, adv};
  class Clock extends Date { static now() { return clock.now; } }
  const doc = new EventTarget(); doc.querySelector = () => null;
  doc.addEventListener('spider-daily-request', event => { const {id, op} = JSON.parse(event.detail); calls.push(op); const reply = {id, ok: true, state: daily}; if (op === 'candy') daily.candy.why = 'running'; setImmediate(() => doc.dispatchEvent(new CustomEvent('spider-daily-result', {detail: JSON.stringify(reply)}))); });
  // 里面的等待都不真等：时间往前拨
  const c = {console, Date: Clock, CustomEvent, document: doc, setInterval: (fn, ms) => ticks.push({fn, ms, next: 0}), clearInterval() {}, setTimeout: (fn, ms) => ms === 4000 ? 0 : setImmediate(() => { clock.now += ms; fn(); }), clearTimeout() {}, sessionStorage: {getItem: k => session[k] ?? null, setItem: (k, v) => { session[k] = v; }, removeItem: k => { delete session[k]; }},
    chrome: {storage: {local: {get: async () => saved, set: async value => { Object.assign(saved, value); }}, onChanged: {addListener: fn => listeners.push(fn)}}}, SpiderLog: {note: (_, text) => notes.push(text)}, SpiderSave: {read: () => save}, SpiderTaskHooks: {},
    SpiderSimTeam: async () => { calls.push('sim'); await c.midway?.(); }, SpiderPanelWake: () => calls.push('wake'), MegaMineRequest: request => { calls.push(request.type); save.adv = {}; daily.place = ''; daily.free = true; },
    SpiderDailyRaid: {state: () => team.raid, refresh: async () => {}, start: async () => { calls.push('raid'); team.raid = {running: true}; return {}; }, leave: async () => { calls.push('raid-leave'); team.raid = {ready: true}; }}};
  c.globalThis = c.window = c; vm.createContext(c);
  const solo = (key, more = {}) => { const s = {running: false, ready: true, done: false, ...more}; c.SpiderTaskHooks[key] = {state: () => ({...s}), start: () => { calls.push(key); s.running = true; return {}; }, pause: async () => { calls.push(key + '-pause'); s.running = false; }, s}; return s; };
  const run = async seconds => { for (let i = 0; i < seconds; i++) { clock.now += 1000; for (const tick of ticks) if (tick.ms >= 1000 && clock.now >= tick.next) { tick.next = clock.now + tick.ms; tick.fn(); } await settle(); } };
  return {c, calls, notes, daily, team, save, session, solo, run, clock, saved, listeners, load: async () => { vm.runInContext(read('task-queue.js'), c); await settle(); }, ask: request => c.SpiderTasks.handle(request)};
}
test('自己在打精英联盟：不反复配队，写明等什么，让别的任务先做；打完就开工厂', async () => {
  const w = world({config: {use: {daily: true, loop: true}}, place: '精英联盟', adv: {league: {reg: 'kanto'}}}); const loop = w.solo('loop', {ready: false}); await w.load(); await w.run(30);
  assert.ok(!w.calls.includes('sim')); assert.match(w.ask({}).tasks.find(x => x.key === 'daily').note, /您正在打精英联盟，打完再开/); loop.ready = true; await w.run(5); assert.ok(w.calls.includes('loop'));
  w.daily.place = ''; w.daily.free = true; await w.run(200); assert.ok(w.calls.includes('candy'));
});
test('扫荡把人留在联盟里、轮到日常：先替玩家退出来，再开工厂', async () => {
  const w = world({config: {order: ['daily', 'titan'], use: {daily: false, titan: true}}}); const s = w.solo('titan'); await w.load(); await w.run(10); assert.ok(w.calls.includes('titan'));
  w.save.adv = {league: {reg: 'kanto'}, battle: {enemies: [{uid: 'a'}]}}; w.daily.place = '精英联盟'; w.daily.free = false;
  w.ask({op: 'set', config: {use: {daily: true, titan: true}}}); await w.run(200);
  assert.ok(w.calls.indexOf('titan-pause') > 0); assert.ok(w.calls.indexOf('mega-elite-leave-catch') > w.calls.indexOf('titan-pause')); assert.ok(w.calls.indexOf('candy') > w.calls.indexOf('mega-elite-leave-catch')); void s;
});
test('列表开着，刷新后糖果工厂还在打：按停止算数，第二趟不再开；点「现在就打」马上取消', async () => {
  const w = world({config: {doing: 'daily'}, candy: 'running'}); await w.load(); w.ask({op: 'daily', on: false}); await w.run(20);
  w.daily.candy.why = ''; w.daily.candy.runs = 1; await w.run(120); assert.ok(!w.calls.includes('candy')); assert.match(w.ask({}).tasks.find(x => x.key === 'daily').note, /您停了它/); assert.equal(w.ask({}).dailyHeld, true);
  w.ask({op: 'daily', on: true}); await w.run(30); assert.ok(w.calls.includes('candy'));
});
test('临时的小原因只等半分钟；点灭再点亮马上再试', async () => {
  const w = world({config: {use: {daily: true}, daily: {bloc: false, candy: false, raid: true}}, raid: {ready: true, done: false}}); let fail = '等待日常战斗结算'; const start = w.c.SpiderDailyRaid.start; w.c.SpiderDailyRaid.start = async () => fail ? {error: fail} : start(); await w.load(); await w.run(5);
  assert.match(w.ask({}).tasks[0].note, /等一会儿再试/); fail = ''; await w.run(45); assert.ok(w.calls.includes('raid'));
  const x = world({config: {daily: {bloc: false, candy: false, raid: true}}, raid: {ready: true, done: false}}); let bad = '队伍里没有能上的'; const go = x.c.SpiderDailyRaid.start; x.c.SpiderDailyRaid.start = async () => bad ? {error: bad} : go(); await x.load(); await x.run(5); bad = ''; await x.run(300); assert.ok(!x.calls.includes('raid')); assert.equal(x.ask({}).dailyHeld, true);
  x.ask({op: 'set', config: {daily: {bloc: false, candy: false, raid: false}}}); x.ask({op: 'set', config: {daily: {bloc: false, candy: false, raid: true}}}); await x.run(20); assert.ok(x.calls.includes('raid'));
});
test('先单独开着两件，再开、再关列表：旧的不会自己又开了', async () => {
  const w = world({config: {on: false, use: {}}, candy: 'played'}); const loop = w.solo('loop', {running: true}); const mega = w.solo('mega', {running: true}); await w.load(); await w.run(8);
  w.ask({op: 'set', config: {on: true, use: {}}}); loop.running = mega.running = false; await w.run(5); w.ask({op: 'set', config: {on: false}}); w.calls.length = 0; await w.run(40);
  assert.ok(!w.calls.includes('loop') && !w.calls.includes('mega'));
});
test('一起排着的几件：开着「刷新网页后接着做」时，让开的那件刷新后还接得回来；没开就不接', async () => {
  const session = {}, a = world({config: {on: false, use: {}}, candy: 'played', session}); a.solo('loop', {running: true}); a.solo('mega', {running: true}); await a.load(); await a.run(8); assert.match(session.spiderTogether, /loop/);
  const go = async refresh => { const b = world({config: {on: false, use: {}}, candy: 'played', session: {...session}, refresh}); b.solo('mega', {done: true, ready: false}); b.solo('loop'); await b.load(); await b.run(30); return b.calls.includes('loop'); };
  assert.equal(await go(true), true); assert.equal(await go(false), false);
});
test('借着好友打团闪：路闪快到了也不换走，打完才去；没借好友的、等到了时段的照旧换', async () => {
  const go = async (friend, timed) => { const w = world({config: {order: ['road', 'daily'], use: {daily: true, road: true}, daily: {bloc: false, candy: false, raid: true}}, candy: 'played', raid: {running: true}}); w.save.raids = {allies: [{uid: friend ? 'rl-f-1' : 'rl-t-1'}]}; w.solo('road', {on: true, auto: true, urgent: true, timed}); await w.load(); await w.run(200); return w.calls.includes('raid-leave'); };
  assert.equal(await go(true, false), false); assert.equal(await go(false, false), true); assert.equal(await go(true, true), true);
});
test('列表里点亮着扫荡、面板没开过：在后台替玩家打开；没点亮就不开', async () => {
  const w = world({config: {use: {sweep: true}}}); await w.load(); await w.run(5); assert.equal(w.calls.filter(x => x === 'wake').length, 1);
  const x = world({config: {use: {daily: true}}, candy: 'played'}); await x.load(); await x.run(5); assert.ok(!x.calls.includes('wake'));
});

/* ---------- 首领 ---------- */
function bosses({wants = {}, on = true, uses = {}, session = {}} = {}) {
  const calls = [], ticks = [], state = {raid: {reg: 'kanto', id: 59, name: '风速狗', end: 1, tried: 0, pity: 9}, titan: {id: 150, tier: 2, name: '超梦', foe: 150}, arceus: {at: 1, phase: 'shield', pct: .5, left: 3, quick: true}};
  const c = {console, Date, Intl, setTimeout: (fn, ms) => ms >= 30000 ? 0 : setImmediate(fn), clearTimeout() {}, setInterval: fn => ticks.push(fn), sessionStorage: {getItem: k => session[k] ?? null, setItem: (k, v) => { session[k] = v; }, removeItem: k => { delete session[k]; }}, localStorage: {getItem: () => null, setItem() {}, removeItem() {}},
    chrome: {storage: {local: {get: async () => ({})}}}, SpiderTaskHooks: {}, SpiderSave: {read: () => ({adv: {}})}, SpiderPanelAlive: () => true, SpiderTasks: {get on() { return on; }, uses: key => !!uses[key], wants: key => wants[key] !== false},
    SpiderMain: async op => { calls.push(op); if (op === 'boss-state') return state; if (op === 'boss-hit') { await c.midway?.(); return {dmg: 1, left: 2, wait: 0}; } return {ok: true}; }, SpiderFriendRaid: {auto: async () => { calls.push('team'); await c.midway?.(); return {ok: true, hearts: 4, friends: 0}; }}};
  c.globalThis = c.window = c; vm.createContext(c); vm.runInContext(read('boss-tasks.js'), c);
  return {c, calls, state, wants, session, ticks, hooks: c.SpiderTaskHooks};
}
test('正在配队时按停止：每日团闪、传说超级团体战都不再进去；没停的照常进', async () => {
  for (const [kind, want] of [['raid', 'daily'], ['titan', 'titan']]) for (const halt of [true, false]) {
    const wants = {}, w = bosses({wants}); await w.c.SpiderDailyRaid.refresh(); w.c.midway = () => { if (halt) wants[want] = false; };
    if (kind === 'titan') { const timer = setInterval(() => { const job = w.c.SpiderBossPrep.take(); if (job) { if (halt) wants.titan = false; w.c.SpiderBossPrep.done(job.id, {win: .9}); } }, 1); await w.hooks.titan.start(); clearInterval(timer); } else await w.c.SpiderDailyRaid.start();
    assert.equal(w.calls.includes('boss-go'), !halt, kind);
  }
});
test('打护盾：第一击后点灭或停止，后面的不打', async () => {
  const wants = {}, w = bosses({wants}); await w.c.SpiderDailyRaid.refresh(); w.c.midway = () => { wants.arceus = false; }; await w.hooks.arceus.quick(); assert.equal(w.calls.filter(x => x === 'boss-hit').length, 1);
});
test('宝石属性：列表开着、点亮了阿尔宙斯、自己选过，才替他领', async () => {
  const got = async (more, gem) => { const w = bosses(more); w.state.arceus = {...w.state.arceus, picks: [{}], gem}; for (const tick of w.ticks) tick(); await settle(); return w.calls.includes('boss-gems'); };
  assert.equal(await got({uses: {arceus: true}}, 'fire'), true); assert.equal(await got({uses: {arceus: true}, on: false}, 'fire'), false); assert.equal(await got({uses: {arceus: true}}, ''), false); assert.equal(await got({}, 'fire'), false);
});
test('自己开的那场，刷新后还认得：连输照样会停', async () => {
  const session = {}, a = bosses({session}); await a.c.SpiderDailyRaid.refresh(); await a.c.SpiderDailyRaid.start(); assert.match(session.spiderBossOurs, /raid/);
  const lose = async session => { const b = bosses({session}); b.state.raid = {...b.state.raid, running: true, lost: 5}; for (const tick of b.ticks) tick(); await settle(); return b.calls.includes('boss-leave'); };
  assert.equal(await lose({...session}), true); assert.equal(await lose({}), false);
});
