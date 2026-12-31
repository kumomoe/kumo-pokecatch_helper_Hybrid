'use strict';
// 刷石中点了「开始垫步」：垫到位以后回去接着刷石，不能自己把一键扫荡开起来，把必中的那一球用掉
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const file = process.env.PAD_QUEUE_FILE || path.join(__dirname, '..', '蛛-pokecatch助手缝合版', 'task-queue.js');

function world({list = null, held = ''} = {}) {
  let clock = 1e12;
  const mega = {running: true}, calls = [], saved = list ? {spiderTaskQueueV1: {on: true, account: '1:a', use: list}} : {};
  const c = {console, Intl, CustomEvent, setTimeout, clearTimeout, setInterval() {}, clearInterval() {}, Date: class extends Date { static now() { return clock; } },
    document: Object.assign(new EventTarget(), {querySelector: () => null}), localStorage: {getItem: () => null, setItem() {}, removeItem() {}}, addEventListener() {},
    SpiderSave: {read: () => ({trainer: {id: 'a', since: 1}, adv: {}})}, SpiderBossPrep: {take: () => null, done() {}}, SpiderPad: {holds: kind => kind === 'sweep' ? held : '', keepsRaid: () => false},
    chrome: {storage: {local: {get: async () => saved, set: async () => {}}, onChanged: {addListener() {}}}}};
  c.window = c.globalThis = c; c.sessionStorage = c.localStorage; vm.createContext(c);
  c.SpiderTaskHooks = {mega: {name: 'Mega 石', state: () => ({running: mega.running, ready: true, note: ''}), start() { calls.push('开刷石'); mega.running = true; }, pause: async () => { calls.push('刷石让开'); mega.running = false; }}};
  const code = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  assert.ok(code.includes('  let sweepState ='));
  vm.runInContext(code.replace('  let sweepState =', '  globalThis.test={step, get now(){return {on:config.on,together,current,use:config.use.sweep};}};\n  let sweepState ='), c);
  const sweep = {running: false, ready: true, done: false, pad: false, note: ''};
  const report = () => { const {cmd} = c.SpiderTasks.handle({op: 'sweep', state: {...sweep}}); if (cmd) calls.push('面板收到 ' + cmd); if (cmd === 'start') Object.assign(sweep, {running: true}); if (cmd === 'pause') sweep.running = false; };
  const run = async (seconds, each = () => {}) => { for (let i = 0; i < seconds; i++) { clock += 1000; report(); each(); await c.test.step(); await new Promise(resolve => setImmediate(resolve)); } };
  return {c, calls, sweep, mega, run, join: pad => c.SpiderTasks.handle({op: 'join', key: 'sweep', pad}).wait};
}
async function padOnce(w) {
  await w.run(5);
  w.sweep.pad = true;
  assert.ok(w.join(true), '正在刷石，应该排队');
  await w.run(20); assert.equal(w.sweep.running, true, '垫球开始了'); assert.equal(w.mega.running, false);
  // 垫到位：面板报告停了，扫荡那边还有能抓的（ready）
  Object.assign(w.sweep, {running: false, pad: false}); w.calls.length = 0;
  await w.run(400);
}

test('没开战斗任务：垫完回去刷石，扫荡不会自己开', async () => {
  const w = world(); await padOnce(w);
  assert.equal(w.mega.running, true); assert.equal(w.sweep.running, false); assert.ok(!w.calls.includes('面板收到 start'), w.calls.join());
});
test('战斗任务开着、没点亮扫荡：不替玩家点亮，垫完接着列表里的', async () => {
  const w = world({list: {mega: true}}); await padOnce(w);
  assert.equal(w.c.test.now.on, true);
  assert.equal(w.c.test.now.use, false); assert.equal(w.mega.running, true); assert.equal(w.sweep.running, false);
});
test('扫荡本来就点亮着：停在必中的前一球时也不开，留的那一球用掉以后才照常排', async () => {
  const w = world({list: {mega: false, sweep: true}, held: '下一球 K 4956 必中，留给每日团闪'});
  w.mega.running = false; await w.run(60);
  assert.equal(w.sweep.running, false); assert.match(w.c.SpiderTaskHooks.sweep.state().note, /必中/);
  const free = world({list: {mega: false, sweep: true}}); free.mega.running = false; await free.run(60);
  assert.equal(free.c.test.now.on, true); assert.equal(free.sweep.running, true);
});
