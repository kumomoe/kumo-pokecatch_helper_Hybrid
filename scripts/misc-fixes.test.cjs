'use strict';
// 1.1.4 以后的一批小毛病：交换清单不拿留着的、跳过只算一对、宝石、卖化石、好友、备份、日志、更新
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const dir = path.join(__dirname, '..', '蛛-pokecatch助手缝合版'), read = name => fs.readFileSync(path.join(dir, name), 'utf8'), plain = value => JSON.parse(JSON.stringify(value));
const room = (files, more = {}) => { const c = {console, structuredClone, setTimeout, clearTimeout, setInterval() {}, clearInterval() {}, crypto: globalThis.crypto, Date, URL, ...more}; c.window = c.self = c.globalThis = c; vm.createContext(c); for (const f of files) vm.runInContext(read(f), c, {filename: f}); return c; };
const storage = (saved = {}) => ({local: {get: async keys => Object.fromEntries([].concat(keys).filter(key => key in saved).map(key => [key, saved[key]])), set: async items => { Object.assign(saved, items); }, remove: async () => {}}, onChanged: {addListener() {}}});

/* ---------- 自动交换清单 ---------- */
const trade = (() => { const c = room(['trade-auto-model.js'], {chrome: {storage: storage()}, document: {}, SpiderTradeLink: {}}); vm.runInContext(read('trade-auto-list.js'), c); return c; })(), M = trade.SpiderTradeAutoModel, L = trade.SpiderTradeList;
test('临时换下的、只练这几只的、扫荡换下的都算留着，按条件不会拿', () => {
  L.load({spiderFarmTeam: {'1:2': {account: '1:2', team: ['a'], steps: [['z']]}}, spiderSweepTeam: {'1:2': {account: '1:2', sides: {all: {team: ['b'], applied: ['y']}}}}, spiderTrainPicksV1: {account: '2:1', uids: ['c']}, mineManualExcludedUids: ['d']});
  const flags = uid => plain(L.withKept({uid, flags: []}).flags); assert.deepEqual(['a', 'b', 'c', 'd', 'e', 'z', 'y'].map(flags), [['kept'], ['kept'], ['train'], ['kept'], [], [], []]);
  L.load({spiderFarmTeam: {account: '1:2', team: ['q']}}); assert.deepEqual(flags('q'), ['kept']); assert.deepEqual(flags('a'), []);
  const rule = {shiny: true, tiers: [], reg: '', type: '', low: 0, high: 100, higher: true}, mon = flag => ({uid: 'x', species: 1, level: 50, rank: 0, shiny: true, tier: 0, flags: flag ? [flag] : [], higher: true});
  for (const flag of ['kept', 'train', 'gem', 'grow', 'team']) { assert.equal(M.giveHit(rule, mon(flag)), false, flag); assert.ok(M.flagText([flag]), flag); } assert.equal(M.giveHit(rule, mon('only')), true); assert.equal(M.giveHit(rule, mon()), true);
});
test('同一条条件：名字换了次序、空着的写没写都算同一条；反方向的不算', () => {
  const rule = {shiny: false, tiers: [0], reg: '', type: '', low: 0, high: 100}; assert.equal(M.sameRule(rule, {high: 100, low: 0, reg: '', shiny: false, tiers: [0], type: ''}), true); assert.equal(M.sameRule(rule, {...rule, higher: false}), true);
  assert.equal(M.sameRule(rule, {...rule, lower: true}), false); assert.equal(M.sameRule({...rule, higher: true}, {...rule, lower: true}), false); assert.equal(M.sameRule(rule, {...rule, high: 50}), false); assert.equal(M.sameRule(rule, {...rule, tiers: [1]}), false);
});
test('跳过只跳过这一对：同一个目标换别的精灵再试，都跳过了才算跳过', () => {
  const give = (uid, strength) => ({uid, name: uid, species: uid.charCodeAt(0), where: 'here', shiny: false, tier: 0, flags: [], locked: '', fee: 100, money: 1e6, left: 1, strength, level: 5, twins: []});
  const desk = {gives: [give('a', 1), give('b', 2)], goals: [{id: 7, shiny: false, tier: 0, name: '七', open: true, out: false}], pairs: {'a>7': {checked: true, dup: false, demand: 1}, 'b>7': {checked: true, dup: false, demand: 1}}};
  const source = read('trade-auto-model.js'), c = room([]); vm.runInContext(source.replace(/\.\.\.outlook\(item\.pair, context\.rule, context\.speeds, context\.now\)/, 'odds: 1'), c);
  const run = skipped => c.SpiderTradeAutoModel.choosePair(desk, {give: [{uid: 'a', ok: []}, {uid: 'b', ok: []}], want: [{id: 7, shiny: false}]}, {rule: {}, speeds: {}, now: 0, issues: {normal: '', shiny: ''}, room: 1e9, skipped: new Set(skipped)});
  assert.equal(run([]).pick.give.uid, 'a'); assert.equal(run(['a>n7']).pick.give.uid, 'b'); const none = run(['a>n7', 'b>n7']); assert.equal(none.pick, null); assert.deepEqual(plain(none.stops), ['skip']);
});
test('提示里的名字和输入框一样', () => { for (const f of ['trade-auto.js', 'trade-auto-model.js', 'panel.html']) assert.doesNotMatch(read(f), /最多可损失手续费|最多花费手续费/, f); });
test('留着进化：只有一只、上面还没点亮的才算；富余一只就不算', () => {
  const kids = {1: [2], 2: [3], 3: []}, lit = new Set([1, 2]), mons = [{uid: 'a', id: 2, shiny: true}], out = [];
  const Game = {S: {}, famPlaces: () => [1, 2, 3], familyKids: id => kids[id], candyFamily: () => 1, ownedMons: () => mons, tradingMons: () => out, shinyGot: id => lit.has(id)};
  const c = room([], {document: {body: null, addEventListener() {}, querySelectorAll: () => []}, localStorage: {getItem: () => null}, setTimeout() {}}); vm.runInContext(read('trade-keep.js'), c);
  const which = () => { const grows = c.SpiderTradeKeep.grower({Game}); return mons.filter(mon => grows(mon)).map(mon => mon.uid).join(''); };
  assert.equal(which(), 'a'); mons.push({uid: 'b', id: 1, shiny: true}); assert.equal(which(), '');
  // 另一只正挂着交换，不能指望它
  out.push(mons.pop()); assert.equal(which(), 'a'); mons.push({uid: 'c', id: 2, shiny: true}); assert.equal(which(), ''); lit.add(3); mons.length = 1; assert.equal(which(), ''); assert.equal(c.SpiderTradeKeep.grower({Game})({uid: 'n', id: 2}), false);
});

/* ---------- 备份、宝石、化石 ---------- */
test('备份数精灵时，地下、培育屋、挂着交换的都算上，同一只只算一次', async () => {
  const sent = [], ids = (from, n) => Array.from({length: n}, (_, i) => ({uid: 'm' + (from + i)}));
  const save = {trainer: {id: 1, since: 2}, mons: ids(0, 10), under: {slots: [{mons: ids(10, 6)}, {}]}, pension: {mons: [{mon: {uid: 'm16'}}, {mon: {uid: 'm3'}}]}, worldOuts: [{mon: {uid: 'm17'}}], tradeOut: {mon: {uid: 'm18'}}, mktOut: null};
  const c = room(['save-backup.js'], {chrome: {storage: storage(), runtime: {sendMessage: async m => { sent.push(m.info.mons); return {saved: true}; }}}, localStorage: {getItem: () => 'x' + sent.length}, SpiderSave: {parse: () => save}, SpiderLog: {note() {}}});
  await c.SpiderBackupNow(); assert.equal(sent.at(-1), 19); save.under = save.pension = save.worldOuts = save.tradeOut = undefined; await c.SpiderBackupNow(); assert.equal(sent.at(-1), 10);
});
test('宝石页：同一种能不能合只问游戏一次', () => {
  let asked = 0; const ops = {}, c = room([], {document: {getElementById: () => null}, setTimeout() {}, localStorage: {getItem: () => null, setItem() {}}}); vm.runInContext(read('gem-plan.js'), c); c.SpiderMainOps = {add: more => Object.assign(ops, more), ready: () => null, blocked: () => ''}; vm.runInContext(read('gem-main.js'), c);
  const mons = Array.from({length: 50}, (_, i) => ({uid: 'u' + i, id: 1, level: 5})), ns = {Game: {S: {mons, trainer: {id: 1, since: 2}, under: {gems: {'fire:0': 9}}}, DEX: {1: {name: '一', types: ['fire']}}, ownedMons: () => mons, rankOf: () => 0, isLegend: () => false}, Underground: {fuseCost: () => { asked++; return 3; }, fuseTo: key => key.replace('0', '1'), gemKeys: () => ['fire:2']}, EVOLUTIONS: {}, CONFIG: {MAX_LEVEL: 100, UNDERGROUND: {RANK_MAX: 5, RANK_STAT: 1}}};
  const data = ops['gem-list']({}, ns); assert.equal(data.mons.length, 50); assert.deepEqual(plain(data.fusable), ['fire:0', 'fire:1']); assert.equal(asked, 2);
});
test('卖道具：游戏不收的化石跳过，不当成失败', () => {
  const ops = {}, items = {fossil: 5, stone: 3}, Game = {S: {money: 0, trainer: {id: 1, since: 2}}, itemCount: id => items[id] || 0, sellPrice: id => id === 'fossil' ? 0 : 10, sell(id, n) { const got = n * this.sellPrice(id); if (got) { items[id] -= n; this.S.money += got; } return got; }};
  const c = room([], {}); c.SpiderMainOps = {add: more => Object.assign(ops, more), blocked: () => ''}; vm.runInContext(read('bag-main.js'), c);
  const sell = id => plain(ops['sell-item']({id, qty: null, keep: 0, account: JSON.stringify([1, 2])}, {Game, App: {refresh() {}}})); assert.deepEqual(sell('fossil'), {sold: 0, got: 0, have: 5, refused: true}); assert.deepEqual(sell('stone'), {sold: 3, got: 30, have: 0}); assert.equal(items.fossil, 5);
});
test('晶洞：很老的存档没有「多久没出石头」时，和游戏算得一样', () => { assert.match(read('geode-next.js'), /\? 0 : n;/); assert.match(read('geode-next.js'), /超级晶洞请等通关卡洛斯再开/); });

/* ---------- 日志 ---------- */
test('改设置记在对的那一份；插件自己记的「正在做什么」不算改设置', () => {
  const c = room(['log-map.js']), F = c.SpiderLogMap; const owner = {spiderPadV1: 'pad', spiderTaskQueueV1: 'tasks', spiderMineAuto: 'mineAuto', spiderMineUseTeam: 'mineAuto', mineManualReservedTeam: 'mine', megaFloatingLocked: 'panel', spiderPadPaceV1: '', megaFloatingRect: ''};
  for (const [key, name] of Object.entries(owner)) assert.equal(F.settingOwner(key), name, key);
  assert.equal(F.changed({on: true, doing: 'mega', account: 'a'}, {on: true, doing: 'loop', account: 'b'}), ''); assert.equal(F.changed({on: true, doing: 'mega'}, {on: false, doing: ''}), 'on true → false');
});
test('刷新后：新存的记录不再重分，老版存的照旧按内容归', async () => {
  const load = async old => { const saved = {spiderActivityLogV1: old}, c = room([], {chrome: {storage: storage(saved), runtime: {id: 'x', getManifest: () => ({version: '1'})}}, document: {addEventListener() {}}, addEventListener() {}, location: {}, performance: {timeOrigin: 0}, localStorage: {getItem: () => null}}); vm.runInContext(read('log-map.js'), c); vm.runInContext(read('activity-log.js'), c); await new Promise(resolve => setTimeout(resolve, 5)); return (await c.SpiderLog.exportLog('counts')).counts; };
  const log = {daily: [{at: 1, text: '给糖果工厂配队'}], home: [{at: 2, text: '今日待办 看了一次'}]}; const now = await load({v: 2, log, errors: []}), old = await load({log, errors: []});
  assert.equal(now.daily, 1); assert.equal(now.home, 1); assert.equal(now.tasks, undefined); assert.equal(old.tasks, 1); assert.equal(old.daily, undefined);
});

/* ---------- 更新 ---------- */
test('更新源给的比现在旧：不当成可以装的，留着之前查到的；给新的照常', async () => {
  const check = async (give, had = {}) => {
    const saved = {spiderUpdateStateV1: had}, get = (keys, cb) => cb(Object.fromEntries([].concat(keys).filter(key => key in saved).map(key => [key, saved[key]]))), quiet = {addListener() {}}, heard = [];
    const c = room(['update-mirrors.js'], {chrome: {runtime: {getManifest: () => ({version: '101.1.4', version_name: '1.1.4'}), onInstalled: quiet, onStartup: quiet, onMessage: {addListener: f => heard.push(f)}}, storage: {local: {get, set: (items, cb) => { Object.assign(saved, items); cb?.(); }, remove: async () => {}}}, alarms: {get() {}, onAlarm: quiet}, tabs: {onRemoved: quiet}}, AbortController, TextEncoder, TextDecoder, atob});
    c.SpiderUpdateMirrors.fetchUpdateManifest = async () => ({ref: 'v' + give, mirror: {id: 'm', label: '镜像', base: ''}, manifest: {version: give, tag: 'v' + give, zipPath: 'releases/x.zip', sha256: 'f'}}); c.SpiderUpdateMirrors.buildUrl = () => '';
    vm.runInContext(read('background.js').replace(/^if \(typeof importScripts.*$/m, ''), c); return new Promise(resolve => heard[0]({type: 'spider-update-check', force: true}, {}, reply => resolve(plain(reply.state))));
  };
  const old = await check('101.0.17'); assert.equal(old.status, 'stale'); assert.equal(old.stale, '101.0.17'); assert.equal(old.latest, undefined); assert.equal(old.zipPath, undefined);
  const same = await check('101.1.4'); assert.equal(same.status, 'latest'); assert.equal(same.latest, '101.1.4'); const fresh = await check('101.1.5'); assert.equal(fresh.status, 'new');
  const kept = await check('101.0.17', {status: 'new', latest: '101.1.5', tag: 'v101.1.5', zipPath: 'releases/y.zip'}); assert.equal(kept.status, 'new'); assert.equal(kept.latest, '101.1.5');
});

// 原来的安装页，只有网络、文件夹和页面元素是假的
async function installer({give, now = '101.1.4', search = '', running = true, state = {}}) {
  const els = {}, el = id => els[id] ||= {id, textContent: '', style: {}, children: [], append(...x) { this.children.push(...x); }, replaceChildren(...x) { this.children = x; }}, wrote = []; let mark = '';
  const info = {version: give, tag: 'v' + give, zipPath: 'releases/x.zip', sha256: 'f', changelog: []}, answer = {latest: give, ...info, ...state};
  const files = {'manifest.json': JSON.stringify({name: '蛛-重构版', version: now})}, handle = {name: '蛛-甲', removeEntry: async () => {}, getFileHandle: async name => ({getFile: async () => ({text: async () => files[name]}), createWritable: async () => ({write: async x => { mark = x; }, close: async () => {}})})};
  const c = room(['update-mirrors.js'], {location: {search}, URLSearchParams, document: {getElementById: el, createElement: () => ({})}, showDirectoryPicker() {}, fetch: async () => ({text: async () => running ? mark : ''}), AbortController, TextEncoder, TextDecoder, atob,
    chrome: {runtime: {getManifest: () => ({version: now}), getURL: x => x, sendMessage: (msg, cb) => cb({state: answer})}, tabs: {query: async () => []}}});
  c.SpiderUpdateMirrors.fetchUpdateManifest = async () => ({manifest: info, mirror: {label: '镜像'}}); c.SpiderUpdateMirrors.downloadZipWithMirrors = async () => ({buffer: new ArrayBuffer(8)});
  c.SpiderInstaller = {idbGet: async () => handle, idbSet: async () => true, queryPerm: async () => 'granted', requestPerm: async () => 'granted', openPackage: async () => ({manifest: {name: '蛛-重构版', version: give}}), writePackage: async () => { wrote.push(give); }};
  vm.runInContext(read('updater.js'), c); const wait = () => new Promise(resolve => setTimeout(resolve, 15)); await wait(); return {go: el('go'), say: el('say'), wrote, press: async () => { el('go').onclick(); await wait(); }};
}
test('安装页：更新源给的比现在旧就不给装；从更新记录退回旧版照常', async () => {
  const old = await installer({give: '101.0.17'}); assert.match(old.say.textContent, /更新源还没同步/); assert.equal(old.go.textContent, '再查一次'); await old.press(); assert.deepEqual(old.wrote, []);
  const stale = await installer({give: '', state: {latest: undefined, stale: '101.0.17'}}); assert.match(stale.say.textContent, /更新源还没同步，给的是 1\.0\.17/);
  const back = await installer({give: '101.0.17', search: '?rollback=v101.0.17'}); assert.equal(back.go.textContent, '退回 1.0.17'); await back.press(); assert.deepEqual(back.wrote, ['101.0.17']);
  const same = await installer({give: '101.1.4'}); assert.equal(same.go.textContent, '重新安装 1.1.4'); await same.press(); assert.deepEqual(same.wrote, ['101.1.4']);
});
test('安装页：选错文件夹先停下问，再点一次才写', async () => {
  const page = await installer({give: '101.1.5', running: false}); assert.equal(page.go.textContent, '更新到 1.1.5'); await page.press(); assert.deepEqual(page.wrote, []); assert.equal(page.go.textContent, '仍然写到这里'); assert.match(page.say.textContent, /还没有写入/);
  await page.press(); assert.deepEqual(page.wrote, ['101.1.5']); const right = await installer({give: '101.1.5'}); await right.press(); assert.deepEqual(right.wrote, ['101.1.5']); assert.equal(right.go.textContent, '装好了');
});
