'use strict';
// 导出日志：每个设置都归到一个功能，以前的记录按内容归好，好友和连接地址不带出去
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', '蛛-pokecatch助手缝合版', name), 'utf8');
const c = {}; c.globalThis = c; vm.createContext(c); vm.runInContext(read('log-map.js'), c);
const M = c.SpiderLogMap;

test('功能不重名；导航里的每一页都有对应的日志；设置名单里的每一项都归到某个功能', () => {
  const names = M.ITEMS.map(item => item.name); assert.equal(new Set(names).size, names.length); assert.equal(new Set(M.ITEMS.map(item => item.key)).size, names.length);
  const pages = {home: 'home', mega: 'mega', loop: 'loop', quest: 'quest', rotom: 'rotom', ten: 'mine', slots: 'mine', manual: 'mine', elite: 'elite', pad: 'pad', sweep: 'sweep', limit: 'boss', story: 'story', ban: 'ban', egg: 'pen', road: 'road', dex: 'dex', special: 'special', candy: 'candy', train: 'team', craft: 'craft', pokeblock: 'pokeblock', sell: 'sell', casino: 'casino', filter: 'filter', coyote: 'coyote', help: 'panel', update: 'update', settings: 'keep'};
  const shown = [...read('shell.js').split('const FIXED')[0].matchAll(/\['([a-z]+)', '[^']+', '[a-z]+'(?:, '[^']*')?\]/g)].map(x => x[1]);
  assert.ok(shown.length > 25); for (const page of shown) assert.ok(M.at(pages[page]), page);
  const keys = [...read('settings-file.js').matchAll(/(?<=[\s'`])[poa*]:([A-Za-z0-9]+)/g)].map(x => x[1]); assert.ok(keys.length > 100);
  for (const key of keys) assert.ok(M.PRIVATE.test(key) || M.ITEMS.some(item => item.set?.test(key)), key);
});
test('好友名单、郊狼脚本、存档副本不导出；会自己变的不当成改设置', () => {
  for (const key of ['spiderFriendPinnedUids', 'spiderFriendGiftV1', 'spiderCoyoteScript', 'spiderActivityLogV1', 'spiderSettingsBefore', 'mineTenDayPlan']) assert.ok(M.PRIVATE.test(key), key);
  for (const key of ['spiderPadPaceV1', 'spiderEggKeepRunV1', 'megaFloatingRect', 'spiderRoadLogV1']) assert.equal(M.settingOwner(key), '', key);
  assert.equal(M.settingOwner('spiderEggKeepV1'), 'pen'); assert.equal(M.settingOwner('spiderBerryKeepV1'), 'berry'); assert.equal(M.settingOwner('spiderRefreshResume'), 'keep');
});
test('改了什么只写变的那几样；没变就不记', () => {
  assert.equal(M.changed({on: true, keep: 5, account: 'a'}, {on: false, keep: 5, account: 'b'}), 'on true → false'); assert.equal(M.changed(undefined, undefined), ''); assert.equal(M.changed({a: 1}, {a: 1}), '');
  assert.equal(M.changed(undefined, true), '默认 → true'); assert.equal(M.changed({on: true}, undefined), '{"on":true} → 默认');
});
test('请求算到对的功能：扫荡在跑时的配队算扫荡；以前只分大类的记录按内容归', () => {
  const of = (request, sweeping) => M.ownerOf(request, sweeping);
  assert.equal(of({type: 'mega-elite-apply'}), 'elite'); assert.equal(of({type: 'mega-elite-apply'}, true), 'sweep'); assert.equal(of({type: 'mega-loop-start', mode: 'rotom'}), 'rotom'); assert.equal(of({type: 'mega-tasks', op: 'back', key: 'egg'}), 'pen');
  assert.equal(of({type: 'mega-egg-wish-now'}), 'eggs'); assert.equal(of({type: 'mega-queue-start'}), 'mega'); assert.equal(of({type: 'mega-log-export'}), '');
  const old = (key, text) => M.oldOwner(key, text);
  assert.equal(old('home', '垫球：锁住了最快的盖欧卡'), 'pad'); assert.equal(old('home', '战斗任务：给传说超级团体战配队'), 'boss'); assert.equal(old('home', '战斗任务：已全部停止'), 'tasks'); assert.equal(old('home', '断线重连'), 'keep');
  assert.equal(old('egg', '孵蛋托管 蛋下好了'), 'pen'); assert.equal(old('egg', '自动练级 练满'), 'penTrain'); assert.equal(old('egg', '队伍练级 换上'), 'team'); assert.equal(old('mine', '派出'), 'mine'); assert.equal(old('没有这个', ''), 'panel');
});
