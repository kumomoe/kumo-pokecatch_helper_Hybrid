'use strict';
// 地下排班：走不到传说时按总收获挑起始层；别的存档的方案不收；全自动没算出来不关，限时按一天算
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname, '..', '蛛-pokecatch助手缝合版', 'mine-engine.js'), 'utf8').replace(/\r\n/g, '\n');
const cut = (from, to) => { const i = src.indexOf(from), j = src.indexOf(to, i); assert.ok(i >= 0 && j > i, from); return src.slice(i, j); };
const load = (code, out, more = {}) => { const c = {Date, Math, JSON, Map, Set, Number, Array, Object, ...more}; vm.createContext(c); vm.runInContext(code + `\n;globalThis.out={${out}};`, c); return Object.assign(c, c.out); };
const score = cut('  const ugScoreOpt = ', '  const ugTripDetail = '), run = (start, depth, rewards, duration = 6e5) => ({start, depth, passed: depth >= start, supreme: rewards[0], legend: rewards[1], rewards, duration});

test('起始层：走不到传说的按总收获挑，不再从最高处走两步就回来；有传说的照旧', () => {
  const {ugScoreOpt} = load(score, 'ugScoreOpt'), best = list => list.reduce((a, b) => ugScoreOpt(b) > ugScoreOpt(a) ? b : a).start;
  const low = run(1, 53, [0, 0, 0, 1, 2, 3, 0, 10, 11, 38940]), top = run(75, 75, [0, 0, 0, 0, 0, 0, 0, 0, 0, 1530]);
  assert.equal(best([low, run(50, 59, [0, 0, 0, 1, 0, 2, 0, 4, 2, 12420]), top]), 1);
  // 有一颗传说的总比没有的好，传说一样多时还是从高处出发
  const rich = run(1, 99, [0, 0, 9, 20, 30, 40, 9, 90, 90, 9e5]);
  assert.equal(best([rich, run(75, 101, [0, 1, 0, 0, 0, 0, 0, 0, 0, 1]), run(25, 101, [0, 1, 5, 5, 5, 5, 0, 9, 9, 9e4])]), 75);
  assert.ok(ugScoreOpt({start: 1, depth: 50, passed: true, supreme: 0, legend: 0}) > ugScoreOpt({start: 75, depth: 76, passed: true, supreme: 0, legend: 0}));
  assert.ok(ugScoreOpt(run(75, 60, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0])) < ugScoreOpt(top));
});
test('十次排班：空手的起始层记下少拿几成，只在补找那一遍里去掉；有传说的队伍不受影响', () => {
  const {ugMarkWaste, ugCutOptions, ugQuickest} = load(score + cut('  function ugCutOptions(', '  async function ugRunSearch(') + cut('  function ugQuickest(', '  // 菜单只列值得选的方案'), 'ugMarkWaste,ugCutOptions,ugQuickest');
  const weak = [run(75, 76, [0, 0, 0, 0, 0, 1, 0, 1, 0, 3660], 1e5), run(1, 59, [0, 0, 0, 0, 0, 0, 0, 11, 17, 43530], 2e6)], strong = [run(150, 180, [0, 2, 0, 0, 0, 0, 0, 0, 0, 1], 1e6), run(1, 180, [0, 2, 9, 9, 9, 9, 9, 9, 9, 9e5], 9e6)];
  const list = [...weak.map(result => ({teamKey: 'a', result})), ...strong.map(result => ({teamKey: 'b', result}))]; list[1].more = true;
  const options = ugMarkWaste(new Map([[1, new Map([['x', list]])]])), starts = how => Array.from(ugCutOptions(options, how).get(1).get('x'), o => o.teamKey + o.result.start);
  assert.ok(list[0].waste > .8); assert.deepEqual([list[1].waste, list[2].waste, list[3].waste], [undefined, undefined, undefined]);
  assert.deepEqual(starts({}), ['a75', 'b150', 'b1']); assert.deepEqual(starts({rich: true}), ['a1', 'b150', 'b1']);
  assert.equal(ugQuickest(weak, weak[1]).start, 1); assert.equal(ugQuickest(strong, strong[1]).start, 150);
});
test('导入排班：别的存档的不收、队员大多不在的也不收，自己的方案一个字不动', () => {
  const code = cut('  function importSavedSchedule(', '  function ugSavePlan('), kept = {ten: '{"mine":1}'}, steps = uids => [{runN: 3, uids}];
  const make = () => load(code, 'importSavedSchedule', {owner: '我:1', nativeReady: () => true, NS: {Game: {S: {mons: [{uid: 'a'}, {uid: 'b'}, {uid: 'c'}]}}}, UG_SAVED_TEN_KEY: 'ten', UG_SAVED_PLAN_KEY: 'plan', ugResults: {}, ugIsLent: uid => uid.startsWith('f:'), ugState: () => ({day: 'D', U: {n: 3}, slots: []}),
    ugLoadSavedPlan: () => ({plan: {}}), localStorage: {getItem: k => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; }, removeItem: k => { delete kept[k]; }}});
  const text = (who, list, day = 'D') => JSON.stringify({format: 'spider-ug-schedule-v1', kind: 'ten', payload: {who, day, plan: {ten: true, steps: list}}}), take = (...args) => make().importSavedSchedule(true, text(...args), {});
  for (const [who, list] of [['别人:1', steps(['a', 'b', 'c'])], [undefined, steps(['x', 'y', 'a'])], ['我:1', steps(['x', 'y', 'z'])]]) { const reply = take(who, list); assert.equal(reply.ok, false); assert.match(reply.error, /方案没动/); assert.equal(kept.ten, '{"mine":1}'); }
  // 已经派过的趟次里的人不在也没关系；借来的不算
  assert.equal(take('我:1', [{runN: 1, uids: ['x', 'y', 'z']}, ...steps(['a', 'b', 'f:1:q'])]).ok, true); assert.match(kept.ten, /"who":"我:1"/);
});
test('全自动：没算出来的隔 30 秒、2 分钟、10 分钟再试，不关；游戏连着两次不让派才关', () => {
  const said = [], stopped = [], auto = {fails: 0, soft: 0, planned: new Set()};
  const c = load(cut('  const UG_AUTO_PAUSE=', '  const ugAuto={').replace('const UG_AUTO_PAUSE', 'var UG_AUTO_PAUSE') + cut('  function ugAutoFail(', '  // 限时按一天的总时间算'), 'ugAutoFail', {ugAuto: auto, ugAutoLog() {}, ugAutoSay: text => said.push(text), ugAutoStop: text => stopped.push(text)});
  const waits = []; for (let i = 0; i < 5; i++) { const t = Date.now(); c.ugAutoFail('没有算出方案'); waits.push(Math.round((auto.retryAt - t) / 1000)); }
  assert.deepEqual(waits, [30, 120, 600, 600, 600]); assert.deepEqual(stopped, []); assert.match(said[1], /2 分钟后再试一次/);
  c.ugAutoFail('不让派', true); assert.deepEqual(stopped, []); c.ugAutoFail('不让派', true); assert.equal(stopped.length, 1);
});
test('全自动限时：从当天第一次排班算起，刷新、重排都不重新计时；换了一天或换了存档才重来', () => {
  const box = {}, clock = {now: 1e12}, H = 36e5;
  const open = (owner = '我', scope = {pace: 'limit', hours: 6}) => load(cut("  const UG_AUTO_DAY_KEY=", '  function ugAutoSpent('), 'ugAutoSince,ugAutoUntil', {owner, ugAuto: {scope}, ugNow: () => clock.now, localStorage: {getItem: k => box[k] ?? null, setItem: (k, v) => { box[k] = v; }}});
  const day = {day: 'D1'}, first = open(); assert.equal(first.ugAutoUntil(day), 0); assert.equal(first.ugAutoUntil(day, true), 1e12 + 6 * H);
  clock.now += 4 * H; assert.equal(first.ugAutoUntil(day, true), 1e12 + 6 * H); assert.equal(open().ugAutoUntil(day, true), 1e12 + 6 * H);
  assert.equal(open('我', {pace: 'limit', hours: 9}).ugAutoUntil(day), 1e12 + 9 * H); assert.equal(open('我', {pace: 'best', hours: 0}).ugAutoUntil(day), 0);
  assert.equal(open().ugAutoUntil({day: 'D2'}, true), clock.now + 6 * H); assert.equal(open('别人').ugAutoUntil({day: 'D2'}), 0);
});
test('刺刺耳：双胞胎第二只占掉的号跳过，辅助位上的异色百变怪算进机会', () => {
  const rolls = {two: k => k === 10 ? .1 : .9, egg: (k, t) => t === 2 ? [11, 13].includes(k) ? .001 : .9 : .07};
  const spiky = (mons, lift) => load(cut('  let spikyMemo=null;', '  let coyoteRaid'), 'spikyPichu', {trainerKey: () => 'x', NS: {UI: {itemName: () => '靛莓果'}, CONFIG: {PENSION: {SPIKY_PICHU: {rate: .01, parents: [25], form: 17201}, SHINY_PARENT_RATE: 1 / 16, SHINY_BERRY_MULT: 2, SUPPORTS: {hatch: {two: [20]}}}},
    Game: {S: {pension: {laid: 10, eggs: [], mons}}, fixedRoll: (kind, k, t) => rolls[kind](k, t), supportKey: id => id === 113 ? 'hatch' : 'eggs', supportRank: () => 0, pensionDitto: () => lift > 1, support: () => lift}}}).spikyPichu();
  assert.deepEqual([spiky([], 1).next, spiky([], 1).shiny], [2, undefined]); assert.equal(spiky([{sup: true, mon: {id: 113}}], 1).next, 4); assert.equal(spiky([], 1.2).shiny, 2);
});
