'use strict';
// 锁住来垫球的那只：扫荡只拿它垫、绝不抓；不到时段锁也留着；「锁住最快的来垫」锁对了、不换掉玩家自己锁的
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const DIR = path.join(__dirname, '..', '蛛-pokecatch助手缝合版');
const LEGEND = 3 / 255;

function world(prefs = {}, rows = {}) {
  const saved = {spiderPadV1: {v: 2, raid: false, swap: false, ...prefs}, spiderPadPaceV1: {account: 'a', at: 1, rows}}, calls = [], local = {};
  const game = {n: 100, lows: [[110, .005], [120, .005], [130, .005]], gone: false, targets: []};
  const c = {console, setTimeout, clearTimeout, setInterval() {}, Date, CustomEvent, location: {origin: ''}, localStorage: {getItem: k => local[k] ?? null, setItem: (k, v) => { local[k] = v; }, removeItem: k => { delete local[k]; }},
    document: Object.assign(new EventTarget(), {hidden: false, getElementById: () => null}), SpiderSave: {read: () => ({bossN: game.n})},
    chrome: {storage: {local: {get: async () => saved, set: async value => { Object.assign(saved, value); }}, onChanged: {addListener() {}}}},
    SpiderMain: async (op, options = {}) => {
      calls.push([op, options]);
      if (op === 'pad-solo') return {account: 'a', n: game.n, lows: game.lows, kinds: Object.fromEntries(['raid', 'mega', 'arceus', 'chroma', 'legend', 'roam'].map(type => [type, {p: type === 'legend' ? LEGEND : type === 'roam' ? .04 : .01}])), boost: 1, fruits: [], now: 0, targets: structuredClone(game.targets), here: '', capture: true, room: true, stop: '', gone: !!options.pick && game.gone};
      return {ok: true};
    }};
  c.globalThis = c.window = c; vm.createContext(c);
  for (const file of ['pad-plan.js', 'pad-tasks.js']) vm.runInContext(fs.readFileSync(path.join(DIR, file), 'utf8'), c);
  return {c, game, calls, saved, local, ask: (op, more = {}) => c.SpiderPad.handle({op, ...more}).then(value => JSON.parse(JSON.stringify(value)))};
}
const boss = (id, type, more) => ({key: type === 'raid' ? 'raid:' + id : 'zone:' + id + ':' + ({legend: 0, chroma: 6, mega: 7, arceus: 0}[type]), type, zone: type === 'raid' ? 0 : id, foe: id, name: '第' + id, shiny: type === 'chroma', p: type === 'legend' ? LEGEND : .01, tries: 0, from: 250, step: type === 'legend' ? .001 : 0, ...more});
const row = (foe, cost) => ({foe, cost, lent: true, friends: 4});
const FOUR = [boss(1, 'legend'), boss(2, 'chroma'), boss(3, 'raid', {sure: 100}), boss(4, 'legend')];
const TIMES = {'zone:1:0': row(1, 60), 'zone:2:6': row(2, 40), 'raid:3': row(3, 20), 'zone:4:0': row(4, 80)};
const all = {wanted: ['zone:1:0', 'zone:2:6', 'zone:4:0']};

test('自己锁的那只：勾选了也不抓，也不会被解锁；最快的时候拿它垫', async () => {
  const w = world({pick: {key: 'zone:2:6', foe: 2, name: '第2'}}, {...TIMES, 'raid:3': row(3, 90)}); w.game.targets = FOUR;
  const view = await w.ask('plan', all);
  assert.ok(!view.plan.hits.some(hit => hit.key === 'zone:2:6')); assert.ok(!view.wanted.includes('zone:2:6')); assert.equal(view.plan.hits.length, 2);
  assert.equal(view.plan.now.kind, 'pad'); assert.equal(view.plan.now.key, 'zone:2:6'); assert.equal(view.lock.key, 'zone:2:6'); assert.equal(view.lock.zone, 2);
  assert.equal(w.saved.spiderPadV1.pick.key, 'zone:2:6');
});
test('自己锁的不是最快：照样不抓、不换锁，垫的时候用更快的', async () => {
  const w = world({keep: true, pick: {key: 'zone:4:0', foe: 4, name: '第4'}}, TIMES); w.game.targets = FOUR;
  const view = await w.ask('plan', {wanted: ['zone:1:0', 'zone:4:0']});
  assert.deepEqual(view.plan.hits.map(hit => hit.key), ['zone:1:0']); assert.equal(view.plan.now.key, 'raid:3'); assert.equal(view.lock.key, 'zone:4:0');
});
test('别的都抓完了，锁着的还在', async () => {
  const w = world({pick: {key: 'zone:2:6', foe: 2, name: '第2'}}, TIMES); w.game.targets = [FOUR[1]];
  const view = await w.ask('plan', all);
  assert.deepEqual(view.wanted, []); assert.equal(view.plan.now, null); assert.equal(w.c.SpiderPad.prefs.pick.key, 'zone:2:6');
});
test('现在没开放：锁留着，扫荡列表照样锁；真抓到了才放开', async () => {
  const w = world({pick: {key: 'zone:1:0', foe: 1, name: '第1'}}, TIMES); w.game.targets = FOUR.slice(1);
  const solo = await w.ask('solo'), view = await w.ask('plan', all);
  assert.equal(solo.gone, null); assert.equal(solo.away.key, 'zone:1:0'); assert.equal(solo.away.type, 'legend'); assert.equal(view.lock.zone, 1); assert.equal(view.lock.away, true);
  assert.equal(w.c.SpiderPad.prefs.pick.key, 'zone:1:0'); assert.match(w.c.SpiderPad.denies('zone:1:0'), /锁住/);
  w.game.gone = true;
  assert.equal((await w.ask('solo')).gone.key, 'zone:1:0'); await w.ask('plan', all); assert.equal(w.c.SpiderPad.prefs.pick, null);
});
test('锁住最快的来垫：每只都算过才锁，锁能一直留着的，不锁团闪；锁上以后更快的来了也不换', async () => {
  const {'zone:4:0': late, ...some} = TIMES, w = world({keep: true}, some); w.game.targets = FOUR;
  assert.equal((await w.ask('plan', all)).lock, null);
  await w.ask('pace-save', {account: 'a', rows: {'zone:4:0': late}});
  const view = await w.ask('plan', all);
  assert.equal(view.lock.key, 'zone:2:6'); assert.equal(view.prefs.pick.key, 'zone:2:6'); assert.equal(w.local.spiderPadLock, 'zone:2:6'); assert.ok(!view.wanted.includes('zone:2:6'));
  await w.ask('pace-save', {account: 'a', rows: {'zone:1:0': row(1, 5)}});
  assert.equal((await w.ask('plan', all)).lock.key, 'zone:2:6');
  // 关掉就解锁，重新排进要抓的里面
  await w.ask('set', {patch: {keep: false, pick: null}});
  const free = await w.ask('plan', all); assert.equal(free.lock, null); assert.ok(free.wanted.includes('zone:2:6')); assert.equal(w.local.spiderPadLock, undefined);
  // 再打开：重新挑现在最快的
  await w.ask('set', {patch: {keep: true}}); assert.equal((await w.ask('plan', all)).lock.key, 'zone:1:0');
});
test('没开这个开关、或者选的是反复打，就不自动锁', async () => {
  for (const prefs of [{}, {keep: true, method: 'direct'}]) { const w = world(prefs, TIMES); w.game.targets = FOUR; assert.equal((await w.ask('plan', all)).lock, null); }
});
test('自动换成更快的：两页都会换，原来那只放开；关着不换，快一点点不换，没开放的按上次算的比', async () => {
  const slow = {key: 'zone:4:0', foe: 4, name: '第4'}, make = (more, times = TIMES, list = FOUR) => { const w = world({pick: slow, swap: true, ...more}, times); w.game.targets = list; return w; };
  for (const [op, options] of [['plan', all], ['solo', {}]]) {
    const w = make(), view = await w.ask(op, options); assert.equal(view.prefs.pick.key, 'zone:2:6', op); assert.equal(w.local.spiderPadLock, 'zone:2:6');
    const next = await w.ask('plan', all); assert.ok(next.wanted.includes('zone:4:0')); assert.ok(!next.wanted.includes('zone:2:6'));
  }
  assert.equal((await make({swap: false}).ask('plan', all)).lock.key, 'zone:4:0');
  const near = {...TIMES, 'zone:1:0': row(1, 90), 'zone:2:6': row(2, 78)}; assert.equal((await make({}, near).ask('plan', all)).lock.key, 'zone:4:0');
  assert.equal((await make({}, TIMES, FOUR.slice(0, 3)).ask('solo')).prefs.pick.key, 'zone:2:6');
  // 锁着的没算过时间，不知道谁快，不换
  const {'zone:4:0': none, ...some} = TIMES; assert.equal((await make({}, some).ask('plan', all)).lock.key, 'zone:4:0');
});
test('自动换成更快的：正在垫步时不换，停了再换；正要抓的那只不会被换成锁着', async () => {
  const w = world({pick: {key: 'zone:4:0', foe: 4, name: '第4'}, swap: true}, TIMES); w.game.targets = FOUR; await w.ask('solo-on', {k: 110});
  assert.equal((await w.ask('solo')).prefs.pick.key, 'zone:4:0'); assert.equal((await w.ask('plan', all)).lock.key, 'zone:4:0');
  await w.ask('solo-off'); await w.ask('guard', {key: 'zone:2:6', until: 110, kind: 'hit'}); assert.equal((await w.ask('plan', all)).lock.key, 'zone:1:0');
});
test('优先用团闪垫：哪怕不是最快也先用它，锁着的不解开；会抓到团闪的那一球换锁着的来', async () => {
  const slow = {...TIMES, 'raid:3': row(3, 95)}, pick = {key: 'zone:2:6', foe: 2, name: '第2'}, w = world({raid: true, pick}, slow); w.game.targets = FOUR;
  const view = await w.ask('plan', all); assert.equal(view.plan.now.key, 'raid:3'); assert.deepEqual(view.leads, ['raid:3']); assert.equal(view.lock.key, 'zone:2:6'); assert.ok(!view.wanted.includes('raid:3'));
  const solo = await w.ask('solo'); assert.equal(solo.leads[0].key, 'raid:3'); assert.equal(solo.way.key, 'raid:3'); assert.equal(solo.pad.key, 'zone:2:6'); assert.equal(solo.prefs.pick.key, 'zone:2:6');
  // 关着就照最快的来
  const off = world({pick}, slow); off.game.targets = FOUR; assert.equal((await off.ask('plan', all)).plan.now.key, 'zone:2:6'); assert.equal((await off.ask('solo')).leads.length, 0);
});
test('优先用团闪垫：团闪抓完了、打不过、还没算过，都换回锁着的；没选别的也能只用团闪垫', async () => {
  const pick = {key: 'zone:2:6', foe: 2, name: '第2'}, first = async (rows, list = FOUR, more = {}) => { const w = world({raid: true, pick, ...more}, rows); w.game.targets = list; return w.ask('solo'); };
  assert.equal((await first(TIMES, FOUR.filter(one => one.type !== 'raid'))).way.key, 'zone:2:6');
  assert.equal((await first({...TIMES, 'raid:3': {foe: 3, bad: '打不过'}})).way.key, 'zone:2:6');
  const {'raid:3': none, ...rest} = TIMES, fresh = await first(rest); assert.equal(fresh.leadNew, 'raid:3'); assert.equal(fresh.leads.length, 0); assert.equal(fresh.way.key, 'zone:2:6');
  const alone = await first(TIMES, FOUR, {pick: null}); assert.equal(alone.pad, null); assert.equal(alone.way.key, 'raid:3');
});
test('抛得太多、每球机会涨过 5% 的不拿来锁', async () => {
  const w = world({keep: true}, {...TIMES, 'zone:1:0': row(1, 10)}); w.game.targets = [boss(1, 'legend', {tries: 400}), ...FOUR.slice(1)];
  assert.equal((await w.ask('plan', all)).lock.key, 'zone:2:6');
});
test('锁着的只有扫荡在垫、还没到那一球时能打，别的时候一律拦下', async () => {
  const w = world({pick: {key: 'zone:2:6', foe: 2, name: '第2'}}, TIMES); w.game.targets = FOUR; await w.ask('plan', all);
  const {denies, lending} = w.c.SpiderPad;
  assert.match(denies('zone:2:6'), /锁住/);
  await w.ask('guard', {key: 'zone:2:6', until: 109, kind: 'pad'}); assert.equal(denies('zone:2:6'), ''); assert.equal(lending('zone:1:0'), false);
  w.game.n = 109; assert.match(denies('zone:2:6'), /锁住/); w.game.n = 100;
  await w.ask('guard', {key: 'zone:2:6', until: 110, kind: 'hit'}); assert.match(denies('zone:2:6'), /锁住/);
  await w.ask('guard', {}); assert.match(denies('zone:2:6'), /锁住/);
});
test('页面在后台时闯进锁着的那场：没人能答弹窗，直接退出来', async () => {
  const w = world({pick: {key: 'zone:2:6', foe: 2, name: '第2'}}, TIMES); await w.ask('read'); w.c.document.hidden = true;
  const enter = async key => { w.calls.length = 0; w.c.document.dispatchEvent(new CustomEvent('spider-pad-enter', {detail: JSON.stringify({key})})); await new Promise(r => setTimeout(r, 5)); return w.calls.map(x => x[0]); };
  assert.deepEqual(await enter('zone:2:6'), ['pad-leave']); assert.deepEqual(await enter('zone:1:0'), []);
});
test('没打算抓团闪：垫到 150 球保底也照抛，白得一只；锁着它、或者大师球要留给团闪，就不抛那一球', async () => {
  const near = FOUR.map(one => one.type === 'raid' ? {...one, sure: 3} : one), solo = async prefs => { const w = world({raid: true, pick: {key: 'zone:2:6', foe: 2, name: '第2'}, ...prefs}, TIMES); w.game.targets = near; return w; };
  const w = await solo({}); assert.deepEqual([(await w.ask('plan', all)).plan.now.key, (await w.ask('plan', all)).plan.now.until], ['raid:3', 109]); assert.ok(!(await w.ask('plan', all)).wanted.includes('raid:3'));
  const other = await (await solo({goals: ['legend']})).ask('solo'); assert.deepEqual([other.way.key, other.way.until], ['raid:3', 109]);
  const same = await (await solo({goals: ['raid']})).ask('solo'); assert.deepEqual([same.way.key, same.way.until], ['raid:3', 102]);
  const held = await (await solo({pick: {key: 'raid:3', foe: 3, name: '第3'}})).ask('plan', all); assert.equal(held.plan.now.until, 102);
});
test('一键日常：没锁垫步的那只，团闪照常打；锁了才留着；自己关了就不留', async () => {
  const raid = {end: 9e6, now: 1000}, keeps = async prefs => { const w = world({raid: null, ...prefs}); await w.ask('read'); return w.c.SpiderPad.keepsRaid(raid); }, pick = {key: 'zone:2:6', foe: 2, name: '第2'};
  assert.equal(await keeps({}), false); assert.equal(await keeps({pick}), true); assert.equal(await keeps({pick, raid: false}), false); assert.equal(await keeps({raid: true}), true);
});
test('优先用阿尔宙斯垫：开着才用，比锁着的快才用；没算过先算；战斗任务里开着它时会中的那球就给它', async () => {
  const pick = {key: 'zone:2:6', foe: 2, name: '第2'}, end = Date.now() + 864e5, list = [...FOUR.slice(0, 2), boss(493, 'arceus', {end})], times = {...TIMES, 'zone:493:0': row(493, 25)};
  const make = async (more, rows = times, uses = false) => { const w = world({pick, ...more}, rows); w.game.targets = list; w.game.lows = [[103, .005], [400, .005], [900, .005]]; w.c.SpiderTasks = {on: true, uses: () => uses}; return {w, solo: await w.ask('solo'), plan: await w.ask('plan', {wanted: ['zone:1:0']})}; };
  const off = await make({}); assert.equal(off.solo.leads.length, 0); assert.equal(off.solo.way.key, 'zone:2:6'); assert.equal(off.plan.plan.now.key, 'zone:2:6'); assert.ok(off.plan.all.find(x => x.key === 'zone:493:0').idle);
  const on = await make({arceus: true}); assert.equal(on.solo.leads[0].key, 'zone:493:0'); assert.equal(on.solo.way.key, 'zone:493:0'); assert.equal(on.plan.plan.now.key, 'zone:493:0'); assert.equal(on.w.saved.spiderPadV1.pick.key, 'zone:2:6');
  const slow = await make({arceus: true}, {...times, 'zone:493:0': row(493, 90)}); assert.equal(slow.solo.leads.length, 0); assert.equal(slow.solo.way.key, 'zone:2:6');
  const {'zone:493:0': none, ...rest} = times, fresh = await make({arceus: true}, rest); assert.equal(fresh.solo.leadNew, 'zone:493:0'); assert.equal(fresh.solo.leads.length, 0);
  const task = await make({arceus: true}, times, true); assert.equal(task.solo.leads[0].key, 'zone:493:0'); assert.equal(task.solo.pads.find(x => x.key === 'zone:493:0').take, true); assert.ok(!on.solo.pads.find(x => x.key === 'zone:493:0').take);
});
test('团闪借助战默认都开：以前按总览的「不借」关上的打开一次，以后按玩家自己改的记', async () => {
  const start = async pad => { const w = world(); w.saved.spiderPadV1 = pad; w.c.SpiderPad; await new Promise(resolve => setTimeout(resolve, 5)); const {lend, sweepLend, lendSet} = (await w.ask('read')).prefs; return [lend, sweepLend, lendSet]; };
  assert.deepEqual(await start({v: 2, lend: false, sweepLend: false}), [true, true, true]); assert.deepEqual(await start({v: 2, lend: false, sweepLend: true, lendSet: true}), [false, true, true]);
});
test('团闪按借好友算的和按不借算的分开：和开关对不上就当没算过；没人可借会写出来', async () => {
  const mark = more => ({...TIMES, 'raid:3': {...row(3, 20), ...more}}), known = async (prefs, more) => { const w = world({raid: true, lendSet: true, ...prefs}, mark(more)); w.game.targets = FOUR; const view = await w.ask('solo'); return [view.pads.find(one => one.key === 'raid:3').known, view.says[0] || '']; };
  assert.deepEqual(await known({}, {lent: true, friends: 4}), [true, '']); assert.equal((await known({}, {lent: undefined}))[0], false); assert.equal((await known({lend: false}, {lent: true, friends: 4}))[0], false); assert.deepEqual(await known({lend: false}, {lent: false, friends: 0}), [true, '']);
  assert.match((await known({}, {lent: true, friends: 0}))[1], /没有好友的精灵可借了/); assert.match((await known({}, {lent: true, friends: 2}))[1], /只借得到 2 只/);
});
test('优先用的团闪、阿尔宙斯自动排最上面：没算过时间的也算；没有的写明为什么', async () => {
  const w = world({raid: true, arceus: true}); w.game.targets = FOUR; let view = await w.ask('solo'); assert.deepEqual(view.auto, ['raid:3']); assert.equal(view.leadNew, 'raid:3'); assert.ok(view.says.length === 1 && /^阿尔宙斯：/.test(view.says[0]));
  w.game.targets = FOUR.filter(one => one.type !== 'raid'); view = await w.ask('solo'); assert.deepEqual(view.auto, []); assert.equal(view.says.length, 2);
  const off = world({raid: false}); off.game.targets = FOUR; view = await off.ask('solo'); assert.deepEqual(view.auto, []); assert.deepEqual(view.says, []);
  const sweep = world({raid: true}, TIMES); sweep.game.targets = FOUR; assert.deepEqual((await sweep.ask('plan', all)).auto, ['raid:3']);
});
test('已经有的团闪：对它抛到保底也照抛，不用让；勾了「每日团闪」也一样', async () => {
  const mine = {...boss(3, 'raid', {sure: 5}), own: true}, w = world({raid: true, goals: ['raid']}, TIMES); w.game.targets = [mine, boss(1, 'legend')]; const view = await w.ask('solo'); assert.equal(view.pads.find(one => one.key === 'raid:3').sure, 0);
});
test('团闪开关没动过的人：第一次用团闪来垫球才打开，一键日常从这时起留着它', async () => {
  const w = world({raid: null}); w.c.setTimeout = () => 0; w.c.document.createElement = () => ({style: {}, setAttribute() {}, remove() {}}); await w.ask('solo-on', {k: 110, raid: false}); assert.equal(w.saved.spiderPadV1.raid, null); await w.ask('solo-on', {k: 110, raid: true}); assert.equal(w.saved.spiderPadV1.raid, true);
  const off = world({raid: false}); await off.ask('solo-on', {k: 110, raid: true}); assert.equal(off.saved.spiderPadV1.raid, false);
});
