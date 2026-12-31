'use strict';
// 限时 Mega 战：雾莲果只能把同一场雨续一小时，续完要关一小时
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const c = {console, Date, localStorage: {getItem: () => null}}; c.window = c.globalThis = c; vm.createContext(c);
for (const name of ['source-data.js', 'mega-guide.js', 'rules.js', 'model.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '蛛-pokecatch助手缝合版', name), 'utf8'), c);
const M = c.MegaModel, HOUR = 3600000, base = 500000, rule = c.MegaSources.raids.find(x => x.when === 'storm');
const save = (roam) => ({adv: {unlocked: 101}, mega: {}, roam: {at: {}}, buffs: roam ? {roam} : {}});
const open = (slot, roam) => M.raidOpen(rule, save(roam), slot);
const find = test => { for (let slot = base; slot < base + 4000; slot++) if (test(slot)) return slot; throw Error('没找到这样的时段'); };
const eaten = slot => ({key: 'rowap-berry', at: slot * HOUR + 600000, until: slot * HOUR + 3000000});

test('开着时吃一个，下一小时还开着；没吃就关', () => {
  const slot = find(x => open(x) && !open(x + 1) && !open(x + 2));
  assert.equal(open(slot + 1, eaten(slot)), true); assert.equal(open(slot + 2, eaten(slot)), false);
  assert.equal(M.raidCloses(rule, save(), slot), (slot + 1) * HOUR); assert.equal(M.raidCloses(rule, save(eaten(slot)), slot), (slot + 2) * HOUR);
  assert.equal(M.raidCanExtend(rule, save(), slot), true); assert.equal(M.raidCanExtend(rule, save(eaten(slot)), slot), false);
});
test('续出来的那小时后面，就算本来又要开，也得先关一小时', () => {
  const slot = find(x => open(x) && !open(x + 1) && open(x + 2));
  assert.equal(open(slot + 1, eaten(slot)), true); assert.equal(open(slot + 2, eaten(slot)), false);
  const long = {key: 'rowap-berry', at: slot * HOUR + 600000, until: (slot + 5) * HOUR};
  assert.equal(open(slot + 1, long), true); assert.equal(open(slot + 2, long), false);
  assert.ok(M.nextRaid(rule, save(eaten(slot)), slot + 1) >= (slot + 3) * HOUR);
});
test('下一小时本来就开着的，不用吃', () => { const rain = c.MegaSources.raids.find(x => x.when === 'rain'), slot = find(x => M.raidOpen(rain, save(), x) && M.raidOpen(rain, save(), x + 1)); assert.equal(M.raidCanExtend(rain, save(), slot), false); });
