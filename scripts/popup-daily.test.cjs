// 获得精灵的弹窗要自己点掉；方块首领被窗口挡住时要写明原因，窗口一关就接着打
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = name => fs.readFileSync(path.resolve(__dirname, '../蛛-pokecatch助手缝合版', name), 'utf8').replace(/\r\n/g, '\n');

test('游戏八种语言里「继续」和「太棒了！」的写法都认得', () => {
  const source = read('farm.js'), start = source.indexOf('const obtainedLabels='), end = source.indexOf(';', start);
  const labels = vm.runInNewContext(source.slice(start, end).replace('const obtainedLabels=', '')), known = text => labels.has(text.trim().toLowerCase().replace(/\s*[!！]+$/, ''));
  for (const text of ['Super !', 'Awesome!', 'Super!', '¡Genial!', 'やった！', '좋아!', '太棒了！', 'Continuer', 'Continue', 'Continuar', 'Weiter', 'つづける', '계속', '继续', '繼續']) assert.ok(known(text), text);
  for (const text of ['确认', '购买', '进化', '重新加载', '打开蛋', '重新抽取', 'OK']) assert.ok(!known(text), text);
});

function daily({hidden = false, box = null, playing = false} = {}) {
  let runs = 0, page = 'raid';
  const go = {disabled: false, getClientRects: () => [1], click() { runs++; }}, document = new EventTarget();
  Object.assign(document, {hidden, querySelector: selector => selector === '#modal-root.open' ? box : /data-bb-go/.test(selector) ? go : null});
  const boss = {today: () => ({day: 'd', boss: 1, taste: 'atk', type: 'fire'}), why: () => runs < 2 ? null : 'played', runsToday: () => runs, perDay: () => 2, picked: () => [], best: () => 0, run: () => null};
  const ns = {Game: {S: {mons: [], eventTeams: {}, trainer: {id: 1, since: 1}}}, CandyRun: boss, BlocBoss: boss, Adventure: {state: {}}, App: {get current() { return page; }},
    Screens: {bloc: {playing: () => playing}, raid: {page: () => 'bloc', open() { page = 'raid'; }}}};
  const c = {document, CustomEvent: class extends Event { constructor(type, {detail}) { super(type); this.detail = detail; } }, setInterval() {}, localStorage: {getItem: () => null, setItem() {}, removeItem() {}}, console};
  c.window = c; c.__SPIDER_ROAD_NS__ = ns;
  vm.runInNewContext(read('daily-main.js'), c);
  return (op, late) => { let reply; document.addEventListener('spider-daily-result', event => { reply = JSON.parse(event.detail); }, {once: true}); document.dispatchEvent(new c.CustomEvent('spider-daily-request', {detail: JSON.stringify({id: 1, op, late})})); return reply; };
}
test('方块首领开不了打时说清楚在等什么', () => {
  const window = {querySelector: () => ({textContent: ' 毒刺水母  '})};
  assert.deepEqual(daily({box: window})('bloc'), {id: 1, busy: true, why: '游戏里开着窗口「毒刺水母」'});
  assert.match(daily({playing: true})('bloc').why, /动画/);
  assert.match(daily({hidden: true})('bloc').why, /没有显示/);
});
test('页面一直看不见时，等够以后照样开打，不让当天这一次作废', () => {
  assert.equal(daily({hidden: true})('bloc', true).ok, true);
  assert.equal(daily()('bloc').ok, true);
});
test('窗口开着时先不配队；挡满半分钟才写日志，关掉以后写明等了多久', () => {
  const source = read('task-queue.js'), cut = (a, b) => source.slice(source.indexOf(a), source.indexOf(b, source.indexOf(a)));
  assert.ok(source.indexOf('const shut = openWindow();') < source.indexOf("await simTeam('bloc');"));
  let now = 1e6; const said = [];
  const c = {Date: {now: () => now}, Math, log: text => said.push(text), dailyState: {bloc: {runs: 1}}};
  vm.runInNewContext(cut("let blocWhy = ''", '  // 开着窗口就开不了打') + ';this.waits=blocWaits;this.free=blocFree;', c);
  c.waits('开着窗口'); assert.equal(said.length, 0);
  now += 31000; c.waits('开着窗口'); c.waits('开着窗口'); assert.deepEqual(said, ['方块首领等着打第 2 次：开着窗口']);
  now += 120000; c.waits('开着窗口'); c.free(); assert.match(said[1], /等了 3 分钟/);
  now += 1; c.free(); assert.equal(said.length, 2);
});
