'use strict';
// 树果保持：自填 1～8 小时。每颗 1 小时、最多存 8 小时，剩到少一小时才补，不白费；每吃一颗前看「至少留」和开关
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const DIR = path.join(__dirname, '..', '蛛-pokecatch助手缝合版'), MIN = 60000;

async function world(set, {have = 100, left = 0} = {}) {
  const ticks = [], notes = [], bag = {have, left, waste: 0, eaten: 0}, saved = {spiderBerryKeepV1: {on: true, keys: ['a'], keep: 5, account: 'A', ...set}}; let hook = () => {};
  const c = {console, setInterval: fn => ticks.push(fn), SpiderLog: {note: (_, text) => notes.push(text)}, chrome: {storage: {local: {get: async () => saved, set: async value => { Object.assign(saved, value); }}, onChanged: {addListener() {}}}},
    SpiderMain: async (op, {keep} = {}) => {
      if (op === 'berries') return {account: 'A', owner: true, list: [{key: 'a', name: '甲', have: bag.have, left: bag.left, busy: 0}]};
      if (bag.have <= keep) return {short: true};
      if (bag.left > 475 * MIN) return {ate: false};
      bag.have--; bag.eaten++; const next = Math.min(480 * MIN, bag.left + 60 * MIN); bag.waste += 60 * MIN - (next - bag.left); bag.left = next; hook(c); return {ate: true, have: bag.have, left: bag.left};
    }};
  c.globalThis = c; vm.createContext(c); vm.runInContext(fs.readFileSync(path.join(DIR, 'berry-keep.js'), 'utf8'), c);
  const settle = async () => { for (let i = 0; i < 30; i++) await new Promise(resolve => setImmediate(resolve)); }; await settle();
  return {c, bag, notes, saved, note: () => c.SpiderTaskHooks.berry.state().note, on: fn => { hook = fn; }, pass: async minutes => { bag.left = Math.max(0, bag.left - minutes * MIN); ticks[0](); await settle(); }};
}
test('填几小时就保持几小时，两天里一颗也不白费；填 1 和以前一样', async () => {
  for (const hours of [1, 2, 3, 5, 8]) {
    const w = await world({hours}); assert.equal(w.bag.left, hours * 60 * MIN); let low = Infinity;
    for (let t = 0; t < 2880; t++) { await w.pass(1); low = Math.min(low, w.bag.left); }
    assert.equal(w.bag.waste, 0, hours + ' 小时'); assert.ok(low >= (hours > 1 ? (hours - 1) * 60 - 1 : 5) * MIN, hours + ' 小时，最少剩 ' + low / MIN); assert.ok(w.bag.eaten <= 48 + hours + 1, hours + ' 小时吃了 ' + w.bag.eaten);
  }
});
test('至少留几个说到做到；吃到一半关掉就停；没填过、乱填的按 1 小时', async () => {
  const few = await world({hours: 8}, {have: 8}); assert.equal(few.bag.have, 5); assert.equal(few.bag.left, 180 * MIN); assert.match(few.note(), /7～8 小时/); assert.match(few.notes[0], /补了 3 个「甲」，还剩 5 个/);
  const off = await world({hours: 1}); off.bag.left = 0; off.on(c => { if (off.bag.eaten === 3) void c.SpiderBerryKeep.save({on: false, keys: ['a'], keep: 5}); }); void off.c.SpiderBerryKeep.save({on: true, keys: ['a'], keep: 5, hours: 8}); await off.pass(0); assert.ok(off.bag.eaten < 8, '吃了 ' + off.bag.eaten);
  for (const hours of [undefined, 'x', 0, -3]) assert.equal((await world({hours})).bag.eaten, 1); assert.equal((await world({hours: 99})).bag.left, 480 * MIN);
});
